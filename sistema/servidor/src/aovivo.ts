// SPDX-License-Identifier: AGPL-3.0-or-later

/**
 * AO VIVO (X13-5; `docs/protocolo/transporte/` §4.1 e §5.11): os aparelhos com o fio cifrado aberto em `GET fio`. Por ele vão os
 * mesmos pedidos dos documentos, e o servidor avisa na hora quem tem o que ler.
 *
 * QUEM ENTRA é o aparelho, pela chave dele, provada no aperto de mão: não há cookie, CSRF nem `Origin` para conferir, porque
 * nenhum navegador manda a chave sozinho. O aparelho tem de estar numa conta, sem revogação nem "tirar", ser da pessoa de agora e
 * ter entrado depois da última troca de senha (`sessao_versao`): o que derruba uma sessão derruba o fio. Isso se confere ao abrir, a
 * cada pedido, a cada aviso e depois de tudo o que mexe em conta e chaves (`rever`).
 *
 * O BALCÃO (X13-8; `GET rede/entrar`): o mesmo aperto de mão para o aparelho que este servidor ainda não conhece. Por ele passa um pedido só, o
 * `POST rede/entrar` (`rede.ts`), e o fio fecha. É por aqui, e não pelo HTTP, para o código do servidor não andar à vista na rede da casa.
 */
import type { IncomingMessage } from 'node:http';
import type { Socket } from 'node:net';
import { doBase64url, paraBase64url } from '@ekfrase/identidade';
import { escreverRecado, FioCifrado, lerRecado, novoParX25519, type ParX25519, type Recado, type TemposDoFio } from '@ekfrase/transporte';
import { acharEspaco, podeVer } from './acesso.ts';
import type { Banco } from './banco.ts';
import type { Corpo } from './http.ts';
import { doServidor } from './segredo.ts';
import { chaveDoSoquete, SoqueteDoServidor } from './soquete.ts';

/** Quem faz um pedido: a sessão do HTTP ou o aparelho do outro lado do fio. */
export interface QuemPede {
  contaId(): number | null;
  readonly aparelho: string | null;
  /** A conta desta sessão passou a outro servidor, neste endereço (X13-9). */
  mudouPara?(): string | null;
}

/** O que uma rota conta a quem está ao vivo. Quem mandou não recebe de volta. */
export interface Avisar {
  /** Há o que ler nestes documentos do espaço. */
  mudou(espaco: string, docs: Iterable<string>): void;
  /** Uma presença que acabou de chegar. */
  presenca(espaco: string, doc: string, aparelho: string, envelope: Uint8Array): void;
  /** A lista de membros do espaço mudou; `antes` são as contas que estavam nela, para quem saiu também saber. */
  lista(espaco: string, antes: ReadonlySet<number>): void;
}

/** O aparelho que chegou ao balcão, provado pelo aperto de mão: o endereço que ele diz ter e a chave X25519 que usou. */
export interface NoBalcao {
  readonly aparelho: string;
  /** Em base64url, como no certificado. */
  readonly cifrar: string;
}

/** O que o servidor faz com um pedido do fio; `depois` roda com a resposta já mandada. */
export type Atender = (o: { readonly quem: QuemPede; readonly metodo: string; readonly rota: string; readonly corpo: Corpo; readonly ip: string; readonly avisar: Avisar }) => {
  readonly status: number;
  readonly corpo: Corpo;
  depois(): void;
};

/** O que o balcão faz com o pedido de quem chegou. */
export type AtenderNoBalcao = (o: { readonly quem: NoBalcao; readonly corpo: Corpo; readonly ip: string }) => { readonly status: number; readonly corpo: Corpo };

/** O maior pedido: o do `docs/enviar` (8 MiB) com o que o embrulha. */
const PEDIDO_MAXIMO = 8 * 1024 * 1024 + 4096;
/** O maior pedido do balcão: os certificados e as revogações de uma pessoa. */
const BALCAO_MAXIMO = 512 * 1024;
/** Quanto o balcão espera pelo pedido depois do aperto de mão. */
const BALCAO_ESPERA = 10_000;
/** Os fios de um aparelho: um por página aberta. Passando disto, sai o mais antigo. */
const FIOS_POR_APARELHO = 16;
/** Os que ainda estão no aperto de mão, ao todo e por endereço. */
const APERTOS = 256;
const APERTOS_POR_IP = 64;
/** Os que um endereço abre por minuto (cada aperto custa uns 4 ms). */
const POR_MINUTO = 600;
/** Com isto esperando para sair, a presença se perde (vem outra logo) e o "mudou" espera. */
const FILA_CHEIA = 256 * 1024;

interface Ligacao {
  readonly fio: FioCifrado;
  readonly soquete: SoqueteDoServidor;
  readonly ip: string;
  quem: { readonly aparelho: string; readonly pessoa: string; readonly conta: number } | null;
  /** Só no balcão: `null` até o aperto de mão acabar. */
  readonly balcao: { quem: NoBalcao | null; atendido: boolean } | null;
  ouvindo: ReadonlySet<string>;
  /** Os espaços com aviso por mandar. */
  readonly mudou: Set<string>;
}

/** O par X25519 do servidor, sorteado na primeira vez. O app o aprende na primeira ligação e o reconhece nas outras. */
export function chaveDoServidor(b: Banco): ParX25519 {
  const par = novoParX25519();
  const [segredo, publica] = doServidor(b, 'fio', () => `${paraBase64url(par.segredo)}.${paraBase64url(par.publica)}`)
    .split('.')
    .map((t) => doBase64url(t));
  if (segredo?.length !== 32 || publica?.length !== 32) throw new Error('a chave do fio não se lê no banco');
  return { segredo, publica };
}

const hexDe = (b: Uint8Array): string => Buffer.from(b.buffer, b.byteOffset, b.byteLength).toString('hex');

export class AoVivo {
  readonly #b: Banco;
  readonly #atender: Atender;
  readonly #noBalcao: AtenderNoBalcao;
  readonly #aoErrar: (e: unknown) => void;
  readonly #chave: ParX25519;
  readonly #tempos: Partial<TemposDoFio>;
  /** Na ordem em que abriram. */
  readonly #ligacoes = new Set<Ligacao>();
  #minuto = 0;
  readonly #porIp = new Map<string, number>();
  #relogio: ReturnType<typeof setTimeout> | null = null;

  constructor(o: { readonly b: Banco; readonly chave: ParX25519; readonly atender: Atender; readonly noBalcao: AtenderNoBalcao; readonly aoErrar: (e: unknown) => void; readonly tempos?: Partial<TemposDoFio> }) {
    this.#b = o.b;
    this.#atender = o.atender;
    this.#noBalcao = o.noBalcao;
    this.#aoErrar = o.aoErrar;
    this.#tempos = o.tempos ?? {};
    this.#chave = o.chave;
  }

  get quantas(): number {
    let n = 0;
    for (const l of this.#ligacoes) if (!l.balcao && l.fio.aberto()) n++;
    return n;
  }

  /** Um pedido de WebSocket em `GET fio` ou, com `balcao`, em `GET rede/entrar`. */
  aceitar(req: IncomingMessage, socket: Socket, resto: Buffer, balcao = false): void {
    socket.on('error', () => socket.destroy());
    const recusar = (linha: string, extra: string) => {
      socket.write(`HTTP/1.1 ${linha}\r\nConnection: close\r\nContent-Length: 0\r\n${extra}\r\n`);
      socket.destroySoon();
    };
    const aceite = chaveDoSoquete(req);
    if (!aceite) return recusar('426 Upgrade Required', 'Sec-WebSocket-Version: 13\r\n');
    const ip = socket.remoteAddress ?? '';
    if (!this.#cabe(ip)) return recusar('429 Too Many Requests', 'Retry-After: 60\r\n');
    socket.setTimeout(0);
    socket.setNoDelay(true);
    const soquete = new SoqueteDoServidor(socket, aceite, resto);
    let l: Ligacao | null = null;
    const fio = new FioCifrado({
      soquete,
      comeca: false,
      chave: this.#chave,
      maximo: balcao ? BALCAO_MAXIMO : PEDIDO_MAXIMO,
      tempos: this.#tempos,
      conferir: (chave, apresentou) => {
        if (l?.balcao) {
          l.balcao.quem = { aparelho: hexDe(apresentou), cifrar: paraBase64url(chave) };
          return { aparelho: l.balcao.quem.aparelho, pessoa: '' };
        }
        const quem = this.#seguro(() => this.#quemE(hexDe(apresentou), chave)) ?? null;
        if (l) l.quem = quem;
        return quem;
      },
    });
    l = { fio, soquete, ip, quem: null, balcao: balcao ? { quem: null, atendido: false } : null, ouvindo: new Set(), mudou: new Set() };
    this.#ligacoes.add(l);
    const ligacao = l;
    fio.aoMudar((aberto) => {
      if (aberto) this.#abriu(ligacao);
      else this.#ligacoes.delete(ligacao);
    });
    fio.aoChegar((bytes) => void this.#seguro(() => this.#chegou(ligacao, bytes)));
  }

  /** Os avisos de um pedido; `menos` é o fio por onde ele veio. */
  avisar(menos: Ligacao | null = null): Avisar {
    return {
      mudou: (espaco, docs) => this.#mudou(espaco, [...docs], menos),
      presenca: (espaco, doc, aparelho, envelope) => this.#presenca(espaco, doc, aparelho, envelope),
      lista: (espaco, antes) => this.#lista(espaco, antes, menos),
    };
  }

  /** Fecha o fio de quem já não pode estar aqui. */
  rever(): void {
    for (const l of [...this.#ligacoes]) if (l.quem && this.#contaDe(l) === null) l.fio.fechar('recusado');
  }

  fechar(): void {
    if (this.#relogio) clearTimeout(this.#relogio);
    for (const l of [...this.#ligacoes]) {
      l.fio.fechar();
      l.soquete.cortar();
    }
    this.#ligacoes.clear();
  }

  // ---------- por dentro ----------

  /** Um erro nosso não derruba o servidor nem os outros fios. */
  #seguro<T>(f: () => T): T | undefined {
    try {
      return f();
    } catch (e) {
      this.#aoErrar(e);
      return undefined;
    }
  }

  #cabe(ip: string): boolean {
    const minuto = Math.floor(Date.now() / 60_000);
    if (minuto !== this.#minuto) {
      this.#minuto = minuto;
      this.#porIp.clear();
    }
    const n = (this.#porIp.get(ip) ?? 0) + 1;
    this.#porIp.set(ip, n);
    if (n > POR_MINUTO) return false;
    let apertos = 0;
    let daqui = 0;
    for (const l of this.#ligacoes) {
      if (l.fio.aberto() && !l.balcao) continue;
      apertos++;
      if (l.ip === ip) daqui++;
    }
    return apertos < APERTOS && daqui < APERTOS_POR_IP;
  }

  /** O aparelho com este endereço, se ele pode estar aqui agora. */
  #linhaDo(aparelho: string) {
    return this.#b.linha(
      `SELECT a.conta_id, a.pessoa, a.certificado FROM id_aparelhos a JOIN contas c ON c.id = a.conta_id JOIN id_pessoas p ON p.conta_id = c.id AND p.endereco = a.pessoa
        WHERE a.endereco = ? AND a.revogado_em IS NULL AND a.tirado_em IS NULL AND a.sessao_versao = c.sessao_versao AND c.exclusao_pedida_em IS NULL`,
      aparelho,
    );
  }

  #quemE(aparelho: string, chave: Uint8Array): Ligacao['quem'] {
    const l = this.#linhaDo(aparelho);
    if (!l) return null;
    // o certificado já foi conferido quando o aparelho entrou na conta: dele sai a chave que tem de ser a do fio
    const certificado = JSON.parse(String(l['certificado'])) as { readonly aparelho: { readonly cifrar: string } };
    return certificado.aparelho.cifrar === paraBase64url(chave) ? { aparelho, pessoa: String(l['pessoa']), conta: Number(l['conta_id']) } : null;
  }

  /** A conta do aparelho deste fio, se ele ainda pode estar aqui. */
  #contaDe({ quem }: Ligacao): number | null {
    const l = quem && this.#linhaDo(quem.aparelho);
    return l && Number(l['conta_id']) === quem.conta ? quem.conta : null;
  }

  #abriu(l: Ligacao): void {
    if (l.balcao) return void setTimeout(() => l.fio.fechar('demorou'), BALCAO_ESPERA).unref();
    const dele = [...this.#ligacoes].filter((x) => x.fio.aberto() && x.quem?.aparelho === l.quem?.aparelho);
    for (const x of dele.slice(0, Math.max(0, dele.length - FIOS_POR_APARELHO))) x.fio.fechar('cheio');
  }

  #chegou(l: Ligacao, bytes: Uint8Array): void {
    const r = lerRecado(bytes);
    if (l.balcao) return this.#chegouNoBalcao(l, l.balcao, r);
    if (r?.tipo === 'ouvir') l.ouvindo = new Set(r.espacos);
    if (r?.tipo !== 'pedido') return;
    const quem: QuemPede = { contaId: () => this.#contaDe(l), aparelho: l.quem?.aparelho ?? null };
    const corpo = typeof r.corpo === 'object' && r.corpo !== null && !Array.isArray(r.corpo) ? (r.corpo as Corpo) : {};
    const resposta = this.#atender({ quem, metodo: r.metodo, rota: r.rota, corpo, ip: l.ip, avisar: this.avisar(l) });
    this.#mandar(l, { tipo: 'resposta', n: r.n, status: resposta.status, corpo: resposta.corpo });
    resposta.depois();
    if (resposta.corpo['erro'] === 'login') l.fio.fechar('recusado');
  }

  /** Um pedido só, e o fio fecha: quem entrou volta pelo `GET fio`, que agora o reconhece. */
  #chegouNoBalcao(l: Ligacao, balcao: NonNullable<Ligacao['balcao']>, r: Recado | null): void {
    if (balcao.atendido || !balcao.quem || r?.tipo !== 'pedido') return;
    balcao.atendido = true;
    const corpo = typeof r.corpo === 'object' && r.corpo !== null && !Array.isArray(r.corpo) ? (r.corpo as Corpo) : {};
    const resposta = r.metodo === 'POST' && r.rota === 'rede/entrar' ? this.#noBalcao({ quem: balcao.quem, corpo, ip: l.ip }) : { status: 404, corpo: { ok: false, erro: 'rota' } };
    this.#mandar(l, { tipo: 'resposta', n: r.n, status: resposta.status, corpo: resposta.corpo });
    // quem pediu fecha ao ler a resposta; o que não fecha sai daqui a pouco
    setTimeout(() => l.fio.fechar(), 1000).unref();
  }

  #mandar(l: Ligacao, r: Recado): void {
    l.fio.mandar(escreverRecado(r));
  }

  /** Quem ouve o espaço e pode ver algum destes documentos. */
  *#quemVe(espaco: string, docs: readonly string[]): Generator<Ligacao> {
    for (const l of [...this.#ligacoes]) {
      if (!l.ouvindo.has(espaco) || !l.fio.aberto()) continue;
      const conta = this.#contaDe(l);
      if (conta === null) {
        l.fio.fechar('recusado');
        continue;
      }
      const esp = acharEspaco(this.#b, espaco, conta);
      // (o aviso de um capítulo fechado diria a quem não o vê que alguém escreve nele)
      if (esp && docs.some((d) => podeVer(esp, d))) yield l;
    }
  }

  #mudou(espaco: string, docs: readonly string[], menos: Ligacao | null): void {
    for (const l of this.#quemVe(espaco, docs)) {
      if (l === menos) continue;
      l.mudou.add(espaco);
      this.#soltar(l);
    }
  }

  #lista(espaco: string, antes: ReadonlySet<number>, menos: Ligacao | null): void {
    for (const l of [...this.#ligacoes]) {
      if (l === menos || !l.ouvindo.has(espaco) || !l.fio.aberto()) continue;
      const conta = this.#contaDe(l);
      if (conta !== null && (antes.has(conta) || acharEspaco(this.#b, espaco, conta))) this.#mandar(l, { tipo: 'lista', espaco });
    }
  }

  /** Os "mudou" que esperam: um por espaço, seja quanto for o que mudou. */
  #soltar(l: Ligacao): void {
    if (l.fio.esperando() > FILA_CHEIA) {
      this.#relogio ??= setTimeout(() => {
        this.#relogio = null;
        for (const x of [...this.#ligacoes]) if (x.mudou.size > 0) this.#soltar(x);
      }, 200);
      return;
    }
    for (const espaco of l.mudou) this.#mandar(l, { tipo: 'mudou', espaco });
    l.mudou.clear();
  }

  #presenca(espaco: string, doc: string, aparelho: string, envelope: Uint8Array): void {
    const b = paraBase64url(envelope);
    for (const l of this.#quemVe(espaco, [doc])) if (l.quem?.aparelho !== aparelho && l.fio.esperando() <= FILA_CHEIA) this.#mandar(l, { tipo: 'presenca', espaco, b });
  }
}
