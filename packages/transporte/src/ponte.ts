// SPDX-License-Identifier: MPL-2.0

/**
 * O CAMINHO `ponte` (§7.2, §7.4, §7.5): a nuvem da Hostinger por consultas curtas às rotas `docs/*`. A ponte é uma
 * caixa postal cega: guarda os envelopes cifrados e os repassa. Só a aba líder liga este caminho (o `Sincronizador`
 * cuida disso): as outras abas recebem pelo canal do aparelho.
 *
 * - Ao abrir um espaço (e sempre que a ligação volta), a troca "o que eu tenho": `docs/fronteira` diz o que o servidor
 *   tem; o aparelho manda o que falta lá e, se o servidor tem o que falta aqui, lê tudo de novo desde o começo.
 * - Depois, `docs/mudancas` a cada 2 s quando há mais alguém no espaço (a presença) e a cada 20 s sozinho.
 * - A mudança maior que o pedaço do servidor (1 MiB) não vai por `docs/enviar`: quem faz base (o dono, o editor) manda
 *   uma BASE nova, em pedaços, que a cobre; quem não faz (o escritor, o comentador) manda a própria atualização em
 *   pedaços pela mesma rota (`tipo: 'atualizacao'`, RA-1/M3, ponte 0.23.0). O aparelho que não tem um pedaço da cadeia
 *   coberto por uma base do servidor baixa a base; a atualização grande desce em pedaços no lugar dela em `docs/mudancas`.
 *   A que a nuvem recusa (o servidor de antes, a cota) vira o aviso `naoSubiram` do progresso, em vez do silêncio.
 * - O que ela recusa porque o documento ACABOU (`fim`, `definitivo`, `apagado`; AP-1) não sobe de novo a cada volta, mas
 *   também não conta como enviado: sai pelo `aoRecusar`, e o ciclo de vida decide (`docs/protocolo/ciclo/` §8). Se o fim
 *   que barrou não está aqui, as mudanças são lidas de novo; se nem assim ele chega, a mudança entra em `naoSubiram`.
 * - A ponte 0.25.0 conta as 48 h da lixeira (AP-2): diz `ciclo: 1`, e os fins que ficaram definitivos saem pelo `aoDefinitivo`.
 * - AO VIVO (X13-5): com um Servidor Ekfrase que tem o fio, o app passa a `aoVivo` (`ao-vivo.ts`), e este é o caminho `servidor`. Os
 *   mesmos pedidos vão pelo fio (sem ele, pelo `pedir`), e as consultas curtas param: só se lê o espaço que o servidor avisou que
 *   mudou, e todos de 5 em 5 minutos, por garantia. A presença sai e chega na hora.
 * - UM SERVIDOR DA REDE AO LADO DA NUVEM (X13-8): com a `rede` (o endereço dele), este é o caminho `rede`, só pelo fio. Quem decide o
 *   que acabou segue sendo a nuvem. Ele também leva e traz a lista de membros, porque aquele servidor só sabe dela pelos aparelhos.
 */
import { ehEnvelopeDeVolta, ehEnvelopeDoCiclo, idDoEnvelope, lerEnvelope } from '@ekfrase/sincronia';
import { doBase64url, paraBase64url } from '@ekfrase/identidade';
import { faltaAqui, intervalosDe, intervalosDoServidor, RESUMO_VAZIO, resumoDeIntervalos, temNoResumo, type Intervalo, type Resumo, type ResumoDaNuvem, type ResumoDoDoc } from './troca.ts';
import type { LigacaoAoVivo, SituacaoDaLigacao, UsoDaLigacao } from './ao-vivo.ts';
import { REDE, type CaminhoDaNuvem } from './caminhos.ts';
import { lerListaDoEspaco, pontaDaLista } from './lista.ts';
import { Avisos, desligado, ligado, SEM_LIMITE, type Capacidade, type Chegada, type Definitivo, type Fonte, type Limite, type PorqueDoTransporte, type Recusa, type Transporte } from './transporte.ts';

/** A resposta da ponte: `{ok: true, …}` ou `{ok: false, erro}`. */
export type RespostaDaPonte = { ok: true; [k: string]: unknown } | { ok: false; erro: string; [k: string]: unknown };
/** Pede à ponte (o `pedir` do `packages/interface`, com a sessão e o CSRF). Falha de rede: `{ok: false, erro: 'rede'}` ou exceção. */
export type PedirAPonte = (metodo: 'GET' | 'POST', rota: string, corpo?: unknown) => Promise<RespostaDaPonte>;

/** Onde o caminho guarda o cursor de cada espaço (o `localStorage` no navegador; a memória nos testes). */
export interface Lembranca {
  ler(chave: string): string | null;
  gravar(chave: string, valor: string): void;
}

export function lembrancaNaMemoria(): Lembranca {
  const m = new Map<string, string>();
  return { ler: (c) => m.get(c) ?? null, gravar: (c, v) => void m.set(c, v) };
}

export interface ProgressoDaPonte {
  readonly enviando: number;
  readonly recebendo: number;
  readonly ultimaVez: number | null;
  /**
   * As mudanças grandes deste aparelho que a nuvem não aceitou (RA-1/M3: o servidor de antes da 0.23.0, a cota, a
   * recusa): continuam guardadas aqui, e o app avisa ("uma mudança grande não subiu"). Volta a zero quando o espaço é
   * aberto de novo (elas são tentadas outra vez) ou quando uma base deste aparelho as cobre.
   */
  readonly naoSubiram: number;
}

export interface OpcoesDaPonte {
  readonly pedir: PedirAPonte;
  /** O endereço DESTE aparelho (a própria presença não conta como "mais alguém"). */
  readonly eu: string;
  /** Há uma conta? (Sem conta, o caminho nem tenta.) */
  readonly temConta: () => boolean;
  /** Há internet? (`navigator.onLine`; sem, nem tenta.) */
  readonly online?: () => boolean;
  readonly lembranca?: Lembranca;
  /** De quanto em quanto tempo olha as mudanças (ms). */
  readonly acompanhado?: number;
  readonly sozinho?: number;
  /** Quanto espera depois de um erro antes de tentar de novo (ms). */
  readonly depoisDoErro?: number;
  /**
   * O aparelho é da própria pessoa? (R2e A4: quem recebe prefere a base de um aparelho seu: ela desce e entra antes das
   * dos outros.) Sem isto, só este aparelho conta como da pessoa.
   */
  readonly daPessoa?: (aparelho: string) => boolean;
  /** A ligação ao vivo com um Servidor Ekfrase (X13-5). Com ela, este é o caminho `servidor`. */
  readonly aoVivo?: LigacaoAoVivo;
  /** Quem responde é um Servidor Ekfrase, mesmo sem o ao vivo: o caminho se chama `servidor`. */
  readonly servidor?: boolean;
  /**
   * O endereço de um servidor da rede da pessoa (X13-8). Com ele, este é o caminho `rede`, ao lado da nuvem: tudo vai pelo `aoVivo`, que é
   * obrigatório, e o que fica lembrado é só desse servidor.
   */
  readonly rede?: string;
  /** Avisa quando envelopes estão subindo/descendo ou quando uma volta termina (FB-0054). */
  readonly aoProgredir?: (p: ProgressoDaPonte) => void;
}

/** Ao vivo, de quanto em quanto tempo cada espaço é lido mesmo sem aviso. */
const CONFERENCIA = 5 * 60_000;
/** Quanto a presença de um espaço espera pela seguinte: nas consultas curtas e ao vivo. */
const PRESENCA_CURTA = 5000;
const PRESENCA_AO_VIVO = 200;

const ERROS_QUE_DESLIGAM: Readonly<Record<string, Exclude<PorqueDoTransporte, 'ligado'>>> = {
  rede: 'sem-internet',
  login: 'sem-conta',
  rota: 'servidor-antigo',
  sem_sodium: 'sem-sodium',
  antiga: 'sem-conta',
  'sem-ligacao': 'sem-ligacao',
};
/** No servidor da rede, o que não é defeito: o dono do espaço não o usa, ou este aparelho lê e não escreve ali. */
const NAO_E_DALI: ReadonlySet<string> = new Set(['espaco', 'espaco-alheio', 'sem-permissao']);
/** Os erros que passam sozinhos (a volta seguinte tenta de novo). Numa mudança grande, os outros são recusa (RA-1/M3). */
const ERROS_DE_PASSAGEM: ReadonlySet<string> = new Set(['devagar', 'servidor', 'csrf']);
/** Por que o caminho `rede`, que só tem o fio, está sem ele. */
const PORQUE_SEM_O_FIO: Readonly<Partial<Record<SituacaoDaLigacao, Exclude<PorqueDoTransporte, 'ligado'>>>> = { 'servidor-mudou': 'servidor-mudou', recusada: 'aparelho-recusado' };
/** As recusas do ciclo de vida: o documento acabou. (`apagado` é a da ponte de antes, sem um fim assinado.) */
const MOTIVOS_DO_CICLO: readonly unknown[] = ['fim', 'definitivo', 'apagado'] satisfies Array<Recusa['motivo']>;
const ehMotivoDoCiclo = (x: unknown): x is Recusa['motivo'] => MOTIVOS_DO_CICLO.includes(x);

class ErroDaPonte extends Error {
  readonly codigo: string;
  constructor(codigo: string) {
    super(`ponte: ${codigo}`);
    this.codigo = codigo;
  }
}

interface BaseQueFalta {
  readonly id: string;
  readonly seq: number;
  readonly b: Uint8Array;
}

interface FronteiraDoServidor {
  readonly docs: Array<{
    readonly doc: string;
    readonly aparelhos: Array<{ readonly aparelho: string; readonly ate: number; readonly n: number; readonly podou?: number; readonly seqs?: number[] }>;
    /** As bases que valem no servidor: uma por aparelho (a de agora de cada um). */
    readonly bases: ReadonlyArray<{ readonly id: string; readonly aparelho: string; readonly seq: number; readonly tamanho: number; readonly partes: number }>;
    /** Os fins do documento que passaram das 48 h (AP-2). */
    readonly definitivo?: readonly unknown[];
  }>;
  readonly ciclo?: unknown;
  /** O servidor tem o `docs/podar` (X13-7). */
  readonly poda?: unknown;
  readonly pedaco: number;
  readonly envelopes_por_pedido: number;
  readonly bytes_por_pedido: number;
}

/**
 * O que o servidor tem, no formato da troca (§2), sempre por intervalos (R2e A3): um `ate` de 2³² − 1 custa o mesmo que
 * um de 5. A entrada que não fecha ou passa do teto (`NUMEROS_POR_APARELHO`) fica de fora: o servidor "não tem" nada
 * daquele aparelho, e este manda tudo dele de novo (o repetido não faz mal).
 */
export function resumoDoServidor(f: FronteiraDoServidor): Resumo {
  const docs: Record<string, ResumoDoDoc> = {};
  for (const d of Array.isArray(f.docs) ? f.docs : []) {
    if (!ehObjeto(d) || typeof d.doc !== 'string' || !DOC.test(d.doc) || !Array.isArray(d.aparelhos) || d.aparelhos.length > 10_000) continue;
    const tem = new Map<string, readonly Intervalo[]>();
    const ultimos = new Map<string, number>();
    for (const a of d.aparelhos) {
      if (!ehObjeto(a) || typeof a.aparelho !== 'string' || !ENDERECO.test(a.aparelho) || tem.has(a.aparelho)) continue;
      const i = intervalosDoServidor(a);
      if (!i) continue;
      tem.set(a.aparelho, i);
      ultimos.set(a.aparelho, a.ate);
    }
    docs[d.doc] = resumoDeIntervalos(tem, ultimos);
  }
  return { v: 1, docs };
}

/**
 * O que a nuvem tem de um espaço (`docs/fronteira`, em páginas), para o app saber se já baixou tudo (RA-5/S1) ou se a
 * nuvem já tem um documento (RA-5/S2). O espaço que ainda não existe lá = vazio; sem resposta = `null`.
 */
export async function nuvemDoEspaco(pedir: PedirAPonte, espaco: string): Promise<ResumoDaNuvem | null> {
  const q = encodeURIComponent(espaco);
  const docs: Array<FronteiraDoServidor['docs'][number]> = [];
  let depois = '';
  for (let pagina = 0; pagina < 1000; pagina++) {
    const r = await pedir('GET', `docs/fronteira?espaco=${q}${depois ? `&depois=${encodeURIComponent(depois)}` : ''}`).catch(() => null);
    if (!r) return null;
    if (!r.ok) return r.erro === 'espaco' ? RESUMO_VAZIO : null;
    if (Array.isArray(r['docs'])) docs.push(...(r['docs'] as Array<FronteiraDoServidor['docs'][number]>));
    const proximo = typeof r['depois'] === 'string' ? r['depois'] : '';
    if (r['mais'] !== true || !proximo || proximo <= depois) break;
    depois = proximo;
  }
  const bases: Record<string, Array<{ aparelho: string; seq: number }>> = {};
  for (const d of docs) {
    if (!ehObjeto(d) || !Array.isArray(d.bases)) continue;
    bases[d.doc] = d.bases.filter((b) => ehObjeto(b) && typeof b.aparelho === 'string' && Number.isSafeInteger(b.seq)).map((b) => ({ aparelho: b.aparelho, seq: b.seq }));
  }
  return { ...resumoDoServidor({ docs, pedaco: 0, envelopes_por_pedido: 0, bytes_por_pedido: 0 }), bases };
}

const ENDERECO = /^[0-9a-f]{32}$/;
const DOC = /^[A-Za-z0-9._-]{1,128}$/;
const ID = /^[A-Za-z0-9_-]{43}$/;
const ehObjeto = <T>(x: T): x is T & object => typeof x === 'object' && x !== null && !Array.isArray(x);
/** Uma base vem em no máximo tantas partes (§5.6); a inteira não passa do maior envelope. */
const PARTES_MAXIMAS = 64;

/** Um envelope que a nuvem recusou porque o documento acabou; `fim` é o id que ela disse (de fora: ainda não conferido). */
interface Recusado {
  readonly b: Uint8Array;
  readonly motivo: Recusa['motivo'];
  readonly fim?: unknown;
}
type BasePedida = 'subiu' | 'recusada' | Omit<Recusado, 'b'> | null;

interface EspacoAberto {
  readonly fonte: Fonte;
  /** O sal do nome (§5.1): vai em `docs/enviar` e `docs/base`, para o espaço nascer no servidor. */
  readonly sal?: string;
  precisaTroca: boolean;
  /** Os ids que o servidor já disse ter (para não mandar de novo). */
  readonly mandados: Set<string>;
  /**
   * Os ids que o servidor recusou porque o documento acabou (AP-1): não sobem de novo até o espaço ser aberto outra vez ou
   * o documento voltar (`trocarDeNovo`).
   */
  readonly recusados: Set<string>;
  /**
   * Os documentos em que já se pediu uma base por causa de uma mudança grande, nesta ida (`#baseQueCobre`): `subiu`, a
   * base deste aparelho a cobre; `recusada`; o motivo do ciclo, se o documento acabou; `null`, este aparelho não faz base
   * (e a mudança sobe ela mesma, RA-1/M3).
   */
  readonly basesPedidas: Map<string, Promise<BasePedida>>;
  /** As mudanças grandes que a nuvem recusou (id → documento; RA-1/M3): não sobem de novo até o espaço ser aberto outra vez. */
  readonly naoSubiram: Map<string, string>;
  /**
   * Os fins que barraram envelopes daqui e que este aparelho não tem (id do fim → o que ele barrou): as mudanças são lidas
   * de novo desde o começo (`pedir`), e depois disso o que continua sem fim conta como não enviado.
   */
  readonly semFim: Map<string, { readonly doc: string; readonly ids: Set<string>; passo: 'pedir' | 'esperar' | 'faltou' }>;
  /** Os documentos com uma base deste aparelho no servidor que ainda não podou tudo o que cobre (X13-7). */
  readonly podar: Set<string>;
  acompanhado: boolean;
  /** No servidor da rede: a lista de membros pode ser outra lá. */
  verLista: boolean;
  /** O servidor da rede não tem este espaço, ou não o mostra a esta pessoa. */
  fora: boolean;
  /** E não o recebe dela: o dono não usa aquele servidor. */
  alheio: boolean;
  /** Há o que ler (ao vivo, o servidor avisa; nas consultas curtas, olha-se sempre). */
  olhar: boolean;
  /** Ao vivo, a presença dos outros chega sozinha; pergunta-se por ela só ao abrir e quando a ligação volta. */
  verPresenca: boolean;
  lidoEm: number;
  relogioDaPresenca: ReturnType<typeof setTimeout> | null;
  /** A presença que espera para ir (a última de cada documento). */
  readonly presencas: Map<string, Uint8Array>;
  ultimaPresenca: number;
}

export class TransportePonte implements Transporte {
  readonly id: CaminhoDaNuvem | typeof REDE;
  /** O maior pedaço (e a maior atualização) que o servidor recebe; ele diz na `docs/fronteira`. */
  #pedaco = 1024 * 1024;
  #porPedido = 200;
  #bytesPorPedido = 4 * 1024 * 1024;
  readonly #o: OpcoesDaPonte;
  readonly #lembranca: Lembranca;
  readonly #avisos: Avisos;
  readonly #espacos = new Map<string, EspacoAberto>();
  #fechado = false;
  #relogio: ReturnType<typeof setTimeout> | null = null;
  #rodando: Promise<void> | null = null;
  #acordar: (() => void) | null = null;
  readonly #aoTerminarVolta: Array<() => void> = [];
  readonly #subindo = new Set<string>();
  /** As bases já baixadas, por espaço (aceitas ou recusadas: não descem de novo; R2e B1). */
  readonly #basesVistas = new Map<string, Set<string>>();
  #enviando = 0;
  #recebendo = 0;
  #ultimaVez: number | null = null;
  #uso: UsoDaLigacao | null = null;

  constructor(o: OpcoesDaPonte) {
    this.#o = o;
    if (o.rede && !o.aoVivo) throw new Error('o caminho da rede precisa do fio');
    this.id = o.rede ? REDE : o.aoVivo || o.servidor ? 'servidor' : 'ponte';
    this.#lembranca = o.lembranca ?? lembrancaNaMemoria();
    this.#avisos = new Avisos(this.#antes() ?? ligado);
  }

  progresso(): ProgressoDaPonte {
    let naoSubiram = 0;
    for (const e of this.#espacos.values()) naoSubiram += e.naoSubiram.size;
    return { enviando: this.#enviando, recebendo: this.#recebendo, ultimaVez: this.#ultimaVez, naoSubiram };
  }

  #avisarProgresso(): void {
    this.#o.aoProgredir?.(this.progresso());
  }

  /** Leva tudo: a atualização maior que o pedaço do servidor vai em pedaços (numa base nova que a cobre, ou ela mesma). */
  readonly limite: Limite = SEM_LIMITE;

  capacidade(): Capacidade {
    const antes = this.#antes();
    return antes ?? this.#avisos.capacidade;
  }

  aoMudar(f: (c: Capacidade) => void): () => void {
    return this.#avisos.aoMudar(f);
  }

  aoReceber(f: (c: Chegada) => void): () => void {
    return this.#avisos.aoReceber(f);
  }

  abrir(espaco: string, fonte: Fonte, sal?: string): Promise<void> {
    // ao reabrir o espaço com chave/escopo novo (X9), bases antes recusadas por `sem-chave` podem voltar a descer
    this.#basesVistas.delete(espaco);
    // e as mudanças grandes que a nuvem recusou sobem de novo (o papel ou o servidor podem ter mudado: RA-1/M3)
    const recusadas = this.#espacos.get(espaco)?.naoSubiram.size ?? 0;
    this.#calarPresenca(this.#espacos.get(espaco));
    this.#espacos.set(espaco, {
      fonte,
      ...(sal ? { sal } : {}),
      precisaTroca: true,
      mandados: new Set(),
      recusados: new Set(),
      basesPedidas: new Map(),
      naoSubiram: new Map(),
      semFim: new Map(),
      podar: new Set(),
      acompanhado: false,
      verLista: true,
      fora: false,
      alheio: false,
      olhar: true,
      verPresenca: true,
      lidoEm: 0,
      relogioDaPresenca: null,
      presencas: new Map(),
      ultimaPresenca: 0,
    });
    this.#ouvirAoVivo(espaco);
    if (recusadas > 0) this.#avisarProgresso();
    return this.#rodarAgora();
  }

  async enviar(espaco: string, envelopes: readonly Uint8Array[]): Promise<void> {
    const e = this.#espacos.get(espaco);
    if (!e) return;
    if (e.alheio || this.#antes()) return this.ficouParaTras(espaco);
    try {
      await this.#mandar(espaco, e, envelopes);
      // o espaço acabou de nascer lá: a lista de membros vai atrás
      if (e.fora) {
        e.fora = false;
        this.listaMudou(espaco);
      }
    } catch (x) {
      if (!this.#naoEDali(e, x)) this.#falhou(e, x);
    }
  }

  /** A internet pode cair e voltar entre duas voltas, sem que nenhuma a veja fora: quem escreveu nesse meio avisa por aqui. */
  ficouParaTras(espaco: string): void {
    const e = this.#espacos.get(espaco);
    if (e) e.precisaTroca = true;
  }

  presenca(espaco: string, envelope: Uint8Array): void {
    const e = this.#espacos.get(espaco);
    const env = lerEnvelope(envelope);
    if (!e || !env || env.tipo !== 'presenca') return;
    e.presencas.set(env.doc, envelope);
    const vivo = this.#vivo();
    const falta = e.ultimaPresenca + (vivo ? PRESENCA_AO_VIVO : PRESENCA_CURTA) - Date.now();
    // (a presença é descartável: quem cuida da falha é a próxima volta)
    const ir = () => void this.#mandarPresencas(espaco, e).catch(() => undefined);
    if (falta <= 0) ir();
    // nas consultas curtas, o resto espera a próxima volta; ao vivo, ela pode demorar
    else if (vivo) {
      e.relogioDaPresenca ??= setTimeout(() => {
        e.relogioDaPresenca = null;
        ir();
      }, falta);
    }
  }

  /** A lista daqui mudou: o servidor da rede só fica sabendo por este aparelho. À nuvem, quem conta é o app. */
  listaMudou(espaco: string): void {
    const e = this.#espacos.get(espaco);
    if (!e || !this.#o.rede) return;
    e.verLista = e.olhar = true;
    this.#acordar?.();
  }

  aoRecusar(f: (r: Recusa) => void): () => void {
    return this.#avisos.aoRecusar(f);
  }

  aoDefinitivo(f: (d: Definitivo) => void): () => void {
    return this.#avisos.aoDefinitivo(f);
  }

  /**
   * A nuvem conta as 48 h (a ponte 0.25.0 em diante)? Fica lembrado, por aparelho, para valer também sem internet: quem abre o app
   * sem rede não sabe se está com a conta (`temConta`), e o aparelho que só troca por uma mídia nunca sabe. Sem conta não há este caminho.
   */
  contaAsHoras(): boolean {
    return !this.#o.rede && this.#lembranca.ler(this.#chaveDoCiclo()) === '1';
  }

  soubeDaNuvem(): void {
    this.#soubeDoCiclo(true);
  }

  /** O servidor tem o `docs/podar`? Fica lembrado, como o `contaAsHoras`. */
  sabePodar(): boolean {
    return (!!this.#o.rede || this.#o.temConta()) && this.#lembranca.ler(this.#chaveDaPoda()) === '1';
  }

  /** O espaço recomeça como se tivesse sido aberto agora: nada do que foi recusado (aqui ou lá) fica lembrado. */
  trocarDeNovo(espaco: string): void {
    const e = this.#espacos.get(espaco);
    if (e && !this.#fechado) void this.abrir(espaco, e.fonte, e.sal);
  }

  /** Olha agora (o app voltou a ficar à vista, a internet voltou). */
  acordar(): void {
    this.#acordar?.();
  }

  async fechar(): Promise<void> {
    this.#fechado = true;
    if (this.#relogio) clearTimeout(this.#relogio);
    for (const e of this.#espacos.values()) this.#calarPresenca(e);
    this.#uso?.soltar();
    this.#uso = null;
    this.#acordar?.();
    await this.#rodando?.catch(() => undefined);
    this.#avisos.mudar(desligado('fechado'));
    this.#avisos.limpar();
    // quem soma o progresso dos caminhos (o Writer) deixa de contar as recusas deste: elas sobem de novo quando o espaço
    // for aberto outra vez, por outro caminho (RA-1/M3)
    const recusas = [...this.#espacos.values()].some((e) => e.naoSubiram.size > 0);
    this.#espacos.clear();
    if (recusas) this.#avisarProgresso();
  }

  // ---------- por dentro ----------

  /** O que impede de tentar, antes de qualquer pedido. */
  #antes(): Capacidade | null {
    if (this.#fechado) return desligado('fechado');
    if (this.#o.rede) return this.#o.aoVivo!.aberta() ? null : desligado(PORQUE_SEM_O_FIO[this.#o.aoVivo!.situacao()] ?? 'sem-ligacao');
    if (this.#o.online && !this.#o.online()) return desligado('sem-internet');
    if (!this.#o.temConta()) return desligado('sem-conta');
    return null;
  }

  async #pedir(metodo: 'GET' | 'POST', rota: string, corpo?: unknown): Promise<Record<string, unknown>> {
    let r: RespostaDaPonte;
    try {
      const vivo = this.#vivo() ? await this.#o.aoVivo!.pedir(metodo, rota, corpo) : null;
      // o fio que caiu no meio, ou que não reconhece mais este aparelho: quem responde é o HTTP
      if (this.#o.rede) r = vivo ?? { ok: false, erro: 'sem-ligacao' };
      else r = vivo && (vivo.ok || vivo.erro !== 'login') ? vivo : await this.#o.pedir(metodo, rota, corpo);
    } catch {
      throw new ErroDaPonte('rede');
    }
    if (!r.ok) throw new ErroDaPonte(String(r.erro));
    return r;
  }

  // ---------- ao vivo ----------

  #vivo(): boolean {
    return this.#uso !== null && this.#o.aoVivo?.aberta() === true;
  }

  #ouvirAoVivo(espaco: string): void {
    this.#uso ??=
      this.#o.aoVivo?.usar({
        mudou: (qual) => {
          const e = this.#espacos.get(qual);
          if (!e) return;
          e.olhar = true;
          // o espaço nasceu lá: o que há aqui ainda não foi
          if (e.fora) e.precisaTroca = e.verLista = true;
          this.#acordar?.();
        },
        lista: (qual) => {
          const e = this.#espacos.get(qual);
          if (!e) return;
          if (!this.#o.rede) return e.fonte.nuvemMudouALista?.(qual);
          // quem entrou na lista agora tinha o texto recusado lá
          e.verLista = e.precisaTroca = true;
          this.#acordar?.();
        },
        presenca: (qual, b) => {
          const e = this.#espacos.get(qual);
          if (!e || lerEnvelope(b)?.tipo !== 'presenca') return;
          e.acompanhado = true;
          this.#avisos.chegou({ de: this.id, espaco: qual, envelopes: [b] });
        },
        // abriu: o que mudou antes do primeiro aviso ainda não se leu; caiu: as consultas curtas recomeçam já
        aoMudar: () => {
          for (const e of this.#espacos.values()) e.olhar = e.verPresenca = true;
          this.#acordar?.();
        },
      }) ?? null;
    this.#uso?.ouvir(espaco);
  }

  #calarPresenca(e: EspacoAberto | undefined): void {
    if (e?.relogioDaPresenca) clearTimeout(e.relogioDaPresenca);
    if (e) e.relogioDaPresenca = null;
  }

  /** O porquê de quando está tudo certo. */
  #comoEsta(): Capacidade {
    if (this.#o.rede && this.#espacos.size > 0 && [...this.#espacos.values()].every((e) => e.alheio)) return desligado('nao-e-dali');
    switch (this.#o.aoVivo?.situacao()) {
      case 'aberta':
        return { disponivel: true, porque: 'ao-vivo' };
      case 'servidor-mudou':
        return { disponivel: true, porque: 'servidor-mudou' };
      case 'recusada':
        return { disponivel: true, porque: 'aparelho-recusado' };
      default:
        return ligado;
    }
  }

  /** O servidor da rede não cuida deste espaço (ou não aceita isto desta pessoa): nada a avisar. */
  #naoEDali(e: EspacoAberto, x: unknown): boolean {
    if (!this.#o.rede || !(x instanceof ErroDaPonte) || !NAO_E_DALI.has(x.codigo)) return false;
    if (x.codigo !== 'sem-permissao') e.fora = true;
    if (x.codigo === 'espaco-alheio') e.alheio = true;
    return true;
  }

  #falhou(e: EspacoAberto | null, x: unknown): void {
    const codigo = x instanceof ErroDaPonte ? x.codigo : 'erro';
    this.#avisos.mudar(desligado(ERROS_QUE_DESLIGAM[codigo] ?? 'erro'));
    if (e) e.precisaTroca = true;
    else for (const esp of this.#espacos.values()) esp.precisaTroca = true;
  }

  /** Resolve quando a próxima volta inteira terminar (a troca e a leitura feitas). */
  #proximaVolta(): Promise<void> {
    return new Promise((r) => this.#aoTerminarVolta.push(r));
  }

  #rodarAgora(): Promise<void> {
    const pronto = this.#proximaVolta();
    if (this.#rodando) this.#acordar?.();
    else this.#rodando = this.#volta().finally(() => (this.#rodando = null));
    return pronto;
  }

  async #volta(): Promise<void> {
    while (!this.#fechado) {
      const curta = this.#o.acompanhado ?? 2000;
      let espera = this.#o.sozinho ?? 20_000;
      let deNovo = false;
      const antes = this.#antes();
      if (antes) {
        this.#avisos.mudar(antes);
        for (const e of this.#espacos.values()) e.precisaTroca = true;
      } else {
        let falhou = false;
        // (com um fim por encontrar, a pessoa espera para saber se o que ela escreveu subiu)
        const procuraFim = (e: EspacoAberto) => [...e.semFim.values()].some((x) => x.passo !== 'faltou');
        for (const [espaco, e] of this.#espacos) {
          try {
            const trocou = e.precisaTroca;
            if (this.#o.rede) await this.#trocarNaRede(espaco, e);
            else if (trocou) await this.#trocar(espaco, e);
            const conferir = Date.now() - e.lidoEm >= CONFERENCIA;
            if (conferir || trocou) e.verPresenca = true;
            if (!this.#vivo() || trocou || e.olhar || conferir || procuraFim(e)) await this.#ler(espaco, e);
            await this.#mandarPresencas(espaco, e);
            await this.#podar(espaco, e);
            if (e.acompanhado || procuraFim(e)) espera = Math.min(espera, curta);
          } catch (x) {
            falhou = true;
            this.#falhou(e, x);
          }
        }
        if (!falhou) {
          this.#avisos.mudar(this.#comoEsta());
          this.#ultimaVez = Date.now();
          this.#avisarProgresso();
          if (this.#vivo()) {
            const todos = [...this.#espacos.values()];
            espera = todos.some(procuraFim) ? curta : CONFERENCIA;
            // o aviso que chegou enquanto se lia
            deNovo = todos.some((e) => e.olhar || e.precisaTroca || this.#podeAgora(e));
          }
        } else espera = this.#o.depoisDoErro ?? 10_000;
      }
      for (const f of this.#aoTerminarVolta.splice(0)) f();
      if (this.#fechado) break;
      if (deNovo) continue;
      await new Promise<void>((resolve) => {
        this.#acordar = () => {
          this.#acordar = null;
          if (this.#relogio) clearTimeout(this.#relogio);
          this.#relogio = null;
          resolve();
        };
        this.#relogio = setTimeout(() => this.#acordar?.(), espera);
      });
    }
    for (const f of this.#aoTerminarVolta.splice(0)) f();
  }

  /**
   * A volta de um espaço no servidor da rede: a lista de membros, a troca e, se o espaço nasceu nela, a lista outra vez. Com a lista nova, o
   * servidor passa a aceitar o que recusou antes, e a troca é refeita.
   */
  async #trocarNaRede(espaco: string, e: EspacoAberto): Promise<void> {
    if (e.verLista && (await this.#acertarLista(espaco, e))) e.precisaTroca = true;
    if (!e.precisaTroca) return;
    e.alheio = false;
    for (let vez = 0; vez < 2; vez++) {
      try {
        await this.#trocar(espaco, e);
      } catch (x) {
        if (!this.#naoEDali(e, x)) throw x;
        return;
      }
      if (!e.fora || !(await this.#acertarLista(espaco, e))) return;
    }
  }

  /**
   * As duas listas de membros, a daqui e a do servidor da rede, ficam iguais: a que falta aqui vai ao app, e a que falta lá sobe inteira.
   * Diz se a de lá mudou. O servidor confere tudo de novo, e pode ficar com a dele.
   */
  async #acertarLista(espaco: string, e: EspacoAberto): Promise<boolean> {
    e.verLista = false;
    try {
      const r = await this.#pedir('GET', `docs/membros?espaco=${encodeURIComponent(espaco)}`);
      e.fora = false;
      if (!e.fonte.lista) return false;
      const dela = lerListaDoEspaco({ v: 1, desde: 0, registro: r['registro'], aparelhos: r['aparelhos'], declaracoes: r['declaracoes'] });
      const ponta = pontaDaLista(dela);
      const antes = await e.fonte.lista(espaco);
      if (dela && ponta.id !== pontaDaLista(antes).id) await e.fonte.chegouLista?.(espaco, dela);
      const minha = await e.fonte.lista(espaco);
      if (!minha || pontaDaLista(minha).id === ponta.id) return false;
      return (await this.#pedir('POST', 'docs/membros', { espaco, registro: minha.registro }))['ficou'] === 'nova';
    } catch (x) {
      if (!(x instanceof ErroDaPonte) || Object.hasOwn(ERROS_QUE_DESLIGAM, x.codigo)) throw x;
      if (x.codigo === 'espaco') e.fora = true;
      // (passa sozinho: fica para a próxima vez em que houver o que olhar)
      else if (ERROS_DE_PASSAGEM.has(x.codigo)) e.verLista = true;
      return false;
    }
  }

  /** A troca "o que eu tenho" com o servidor. */
  async #trocar(espaco: string, e: EspacoAberto): Promise<void> {
    // no começo, e não no fim: o que ficar para trás durante a troca pede outra (a que falha também: `#falhou`)
    e.precisaTroca = false;
    const f = await this.#fronteiraELimites(espaco);
    const servidor = f ? resumoDoServidor(f) : RESUMO_VAZIO;
    if (!f && this.#o.rede) e.fora = true;
    const meu = await e.fonte.resumo(espaco);
    const conhecidos = new Set([...Object.keys(meu.docs), ...(await e.fonte.documentos(espaco))]);
    // o servidor tem o que falta aqui (de um documento que este aparelho conhece, mesmo vazio): lê tudo de novo desde o começo
    if (Object.entries(servidor.docs).some(([doc, r]) => conhecidos.has(doc) && faltaAqui(meu.docs[doc], r))) this.#lembranca.gravar(this.#chaveDoCursor(espaco), '0');
    // as bases do servidor que cobrem o que falta aqui
    for (const d of f?.docs ?? []) {
      if (!conhecidos.has(d.doc)) continue;
      for (const b of this.#primeiroAsDaPessoa(Array.isArray(d.bases) ? d.bases : [])) {
        if (!ehObjeto(b) || typeof b.aparelho !== 'string' || typeof b.seq !== 'number') continue;
        if (!temNoResumo(meu.docs[d.doc], b.aparelho, b.seq)) await this.#baixarEmPedacos(espaco, d.doc, b.id, b.partes);
      }
    }
    this.#anotarPodas(f, e);
    // tudo o que falta lá (sem limite de tamanho: o que passa do pedaço vai em pedaços em #mandar)
    const falta = await e.fonte.faltaNoOutro(espaco, servidor, { maxEnvelope: Number.MAX_SAFE_INTEGER, presenca: false, bases: true });
    const bases = this.#basesQueFaltam(f, falta, servidor);
    // a mudança grande que uma dessas bases cobre espera por ela: no `#mandar`, faria outra base (`#mandarGrande`)
    const cobertas: Array<{ readonly b: Uint8Array; readonly base: string }> = [];
    const resto: Uint8Array[] = [];
    for (const b of falta) {
      const env = lerEnvelope(b);
      if (!env || env.tipo === 'base') continue;
      const base = bases.get(`${env.doc}:${env.aparelho}`);
      if (base && env.tipo === 'atualizacao' && b.length > this.#pedaco && env.aparelho === this.#o.eu && env.seq < base.seq) cobertas.push({ b, base: base.id });
      else resto.push(b);
    }
    await this.#mandar(espaco, e, resto);
    if (bases.size > 0) {
      // o espaço acabou de nascer: só agora o servidor diz o tamanho do pedaço
      if (!f) await this.#fronteiraELimites(espaco);
      for (const base of bases.values()) await this.#mandarBaseQueFalta(espaco, e, base);
      await this.#mandar(espaco, e, cobertas.filter((x) => e.recusados.has(x.base)).map((x) => x.b));
    }
    for (const d of f?.docs ?? []) if (ehObjeto(d) && Array.isArray(d.definitivo)) for (const fim of d.definitivo) this.#definitivo(espaco, d.doc, fim);
  }

  /**
   * As bases deste aparelho que a nuvem não tem, porque foram feitas sem ela (sem internet, ou antes de o espaço se ligar): o
   * `aoSair` só as leva na hora em que nascem. De cada documento, a mais nova: o servidor guarda uma por aparelho.
   *
   * E as dos outros aparelhos, quando a nuvem não tem o que elas cobrem (X13-8): o autor a mandou a outro servidor, que podou o resto, e
   * só com ela o texto dele fica inteiro neste.
   */
  #basesQueFaltam(f: FronteiraDoServidor | null, falta: readonly Uint8Array[], la: Resumo): Map<string, BaseQueFalta> {
    const novas = new Map<string, BaseQueFalta>();
    for (const b of falta) {
      const env = lerEnvelope(b);
      if (env?.tipo !== 'base' || env.seq <= (novas.get(`${env.doc}:${env.aparelho}`)?.seq ?? 0)) continue;
      const tem = intervalosDe(la.docs[env.doc], env.aparelho)[0];
      if (env.aparelho !== this.#o.eu && tem?.[0] === 1 && tem[1] >= env.seq - 1) continue;
      novas.set(`${env.doc}:${env.aparelho}`, { id: env.id, seq: env.seq, b });
    }
    for (const d of f?.docs ?? []) {
      if (!ehObjeto(d) || !Array.isArray(d.bases)) continue;
      for (const x of d.bases) if (ehObjeto(x) && x.seq >= (novas.get(`${d.doc}:${x.aparelho}`)?.seq ?? Infinity)) novas.delete(`${d.doc}:${x.aparelho}`);
    }
    return novas;
  }

  /** Sobe uma delas. A recusada não derruba a troca, e não volta até o espaço ser aberto de novo. */
  async #mandarBaseQueFalta(espaco: string, e: EspacoAberto, { id, b }: BaseQueFalta): Promise<void> {
    try {
      const r = await this.#mandarEmPedacos(espaco, e, b, id, 'base');
      if (r?.['completa'] === true && !e.mandados.has(id)) e.recusados.add(id);
    } catch (x) {
      if (!(x instanceof ErroDaPonte) || Object.hasOwn(ERROS_QUE_DESLIGAM, x.codigo) || ERROS_DE_PASSAGEM.has(x.codigo)) throw x;
      // (o espaço que ainda não é de lá: ela sobe quando ele for)
      if (this.#o.rede && x.codigo.startsWith('espaco')) throw x;
      e.recusados.add(id);
    }
  }

  /** A `docs/fronteira`, com os limites do servidor já guardados; `null` = o espaço ainda não existe lá (nasce no primeiro envio). */
  async #fronteiraELimites(espaco: string): Promise<FronteiraDoServidor | null> {
    try {
      const f = await this.#fronteira(espaco);
      this.#pedaco = f.pedaco;
      this.#porPedido = f.envelopes_por_pedido;
      this.#bytesPorPedido = f.bytes_por_pedido;
      this.#soubeDoCiclo(f.ciclo === 1);
      this.#lembrar(this.#chaveDaPoda(), f.poda === 1);
      return f;
    } catch (x) {
      if (!(x instanceof ErroDaPonte && x.codigo === 'espaco')) throw x;
      return null;
    }
  }

  /** A `docs/fronteira` inteira: ela vem em páginas por documento (`depois=`, `mais`; §5.5), e o app pede a seguinte. */
  async #fronteira(espaco: string): Promise<FronteiraDoServidor> {
    const q = encodeURIComponent(espaco);
    const docs: FronteiraDoServidor['docs'][number][] = [];
    let depois = '';
    for (let pagina = 0; ; pagina++) {
      const f = (await this.#pedir('GET', `docs/fronteira?espaco=${q}${depois ? `&depois=${encodeURIComponent(depois)}` : ''}`)) as unknown as FronteiraDoServidor & { mais?: unknown; depois?: unknown };
      docs.push(...(Array.isArray(f.docs) ? f.docs : []));
      // o servidor que não anda (ou não pagina) não prende a troca
      const proximo = typeof f.depois === 'string' ? f.depois : '';
      if (f.mais !== true || !proximo || proximo <= depois || pagina >= 1000) return { ...f, docs };
      depois = proximo;
    }
  }

  /**
   * Baixa em pedaços, por `docs/base`, uma base que cobre o que falta aqui (R2e B1) ou uma atualização grande que falta
   * aqui (RA-1/M3): no máximo 64 partes, o envelope inteiro até o maior envelope, e o SHA-256 conferido com o `id` antes
   * de entregar. Cada uma é baixada uma vez por espaço: se o `Documento` a recusa (o aparelho que a fez foi revogado,
   * falta a chave), ela não vem de novo a cada troca. Só a falha de rede tenta de novo.
   */
  async #baixarEmPedacos(espaco: string, doc: string, id: unknown, partes: unknown): Promise<void> {
    if (typeof id !== 'string' || !ID.test(id) || typeof partes !== 'number' || !Number.isSafeInteger(partes) || partes < 1 || partes > PARTES_MAXIMAS) return;
    let vistas = this.#basesVistas.get(espaco);
    if (!vistas) this.#basesVistas.set(espaco, (vistas = new Set()));
    if (vistas.has(id)) return;
    const pedacos: Uint8Array[] = [];
    let total = 0;
    this.#recebendo++;
    this.#avisarProgresso();
    try {
      for (let p = 0; p < partes; p++) {
        // a falha de rede sobe (e a base é tentada de novo); o resto conta como vista
        const r = await this.#pedir('GET', `docs/base?espaco=${encodeURIComponent(espaco)}&doc=${encodeURIComponent(doc)}&id=${encodeURIComponent(id)}&parte=${p}`);
        const b = typeof r['b'] === 'string' ? doBase64url(r['b']) : null;
        total += b?.length ?? 0;
        if (!b || total > SEM_LIMITE.maxEnvelope) {
          vistas.add(id);
          return;
        }
        pedacos.push(b);
      }
      vistas.add(id);
      const inteiro = new Uint8Array(total);
      let o = 0;
      for (const b of pedacos) {
        inteiro.set(b, o);
        o += b.length;
      }
      if (idDoEnvelope(inteiro) !== id) return;
      this.#avisos.chegou({ de: this.id, espaco, envelopes: [inteiro] });
    } finally {
      this.#recebendo = Math.max(0, this.#recebendo - 1);
      this.#avisarProgresso();
    }
  }

  /** As bases dos aparelhos da própria pessoa primeiro (R2e A4), na ordem em que vieram. */
  #primeiroAsDaPessoa<B>(bases: readonly B[]): B[] {
    const daPessoa = (b: B) => {
      const a = ehObjeto(b) ? (b as { aparelho?: unknown }).aparelho : undefined;
      return typeof a === 'string' && (a === this.#o.eu || this.#o.daPessoa?.(a) === true);
    };
    return [...bases.filter(daPessoa), ...bases.filter((b) => !daPessoa(b))];
  }

  #chaveDoCursor(espaco: string): string {
    return `ekfrase.docs.cursor:${this.#o.eu}:${espaco}${this.#deQualServidor()}`;
  }

  #chaveDoCiclo(): string {
    return `ekfrase.docs.ciclo:${this.#o.eu}`;
  }

  #chaveDaPoda(): string {
    return `ekfrase.docs.poda:${this.#o.eu}${this.#deQualServidor()}`;
  }

  /** O que se lembra de um servidor da rede não vale para outro. A nuvem segue com as chaves de sempre. */
  #deQualServidor(): string {
    return this.#o.rede ? `:${this.#o.rede}` : '';
  }

  #soubeDoCiclo(conta: boolean): void {
    if (!this.#o.rede) this.#lembrar(this.#chaveDoCiclo(), conta);
  }

  #lembrar(chave: string, sim: boolean): void {
    const agora = sim ? '1' : '0';
    if (this.#lembranca.ler(chave) !== agora) this.#lembranca.gravar(chave, agora);
  }

  // ---------- a poda (X13-7) ----------

  /** As bases deste aparelho que o servidor já tem e que cobrem mais do que ele podou. */
  #anotarPodas(f: FronteiraDoServidor | null, e: EspacoAberto): void {
    for (const d of f?.docs ?? []) {
      if (!ehObjeto(d) || typeof d.doc !== 'string' || !Array.isArray(d.bases) || !Array.isArray(d.aparelhos)) continue;
      const base = d.bases.find((b) => ehObjeto(b) && b.aparelho === this.#o.eu);
      const podou = d.aparelhos.find((a) => ehObjeto(a) && a.aparelho === this.#o.eu)?.podou ?? 0;
      if (base && base.seq - 1 > podou) e.podar.add(d.doc);
    }
  }

  /**
   * Pede ao servidor para apagar as mudanças deste aparelho que a base dele, já guardada lá, cobre. Quem diz o que sai é este
   * aparelho, pelo que tem aqui. O pedido recusado (a base já é outra, falta um envelope lá) fica para a próxima troca.
   */
  async #podar(espaco: string, e: EspacoAberto): Promise<void> {
    if (!this.#podeAgora(e) || !e.fonte.poda) return;
    for (const doc of [...e.podar]) {
      e.podar.delete(doc);
      const p = await e.fonte.poda(espaco, doc, this.#o.eu);
      if (!p) continue;
      try {
        await this.#pedir('POST', 'docs/podar', { espaco, doc, base: p.base, sai: p.sai });
      } catch (x) {
        if (!(x instanceof ErroDaPonte) || Object.hasOwn(ERROS_QUE_DESLIGAM, x.codigo) || ERROS_DE_PASSAGEM.has(x.codigo)) throw x;
      }
    }
  }

  /** Há o que podar, e o servidor sabe. */
  #podeAgora(e: EspacoAberto): boolean {
    return e.podar.size > 0 && !!e.fonte.poda && this.sabePodar();
  }

  #definitivo(espaco: string, doc: unknown, fim: unknown): void {
    // só a nuvem diz que as 48 h passaram: o servidor da rede pode ter recebido o fim noutra hora, e a volta nunca
    if (this.#o.rede) return;
    if (typeof doc === 'string' && DOC.test(doc) && typeof fim === 'string' && ID.test(fim)) this.#avisos.definitivo({ espaco, doc, fim });
  }

  /** Um passo por volta com cada fim que falta aqui: ler tudo de novo, dar tempo de ele entrar e, sem ele, avisar a pessoa. */
  async #procurarFins(espaco: string, e: EspacoAberto): Promise<void> {
    let deNovo = false;
    for (const [fim, x] of e.semFim) {
      if (await e.fonte.temFim?.(espaco, x.doc, fim)) {
        e.semFim.delete(fim);
        let saiu = false;
        for (const id of x.ids) if (e.naoSubiram.delete(id)) saiu = true;
        if (saiu) this.#avisarProgresso();
      } else if (x.passo === 'pedir') {
        x.passo = 'esperar';
        deNovo = true;
      } else {
        x.passo = 'faltou';
        for (const id of x.ids) this.#naoSubiu(e, id, x.doc);
      }
    }
    if (deNovo) this.#lembranca.gravar(this.#chaveDoCursor(espaco), '0');
  }

  async #ler(espaco: string, e: EspacoAberto): Promise<void> {
    // antes de pedir: o aviso que chegar durante a leitura vale para a próxima
    e.olhar = false;
    e.lidoEm = Date.now();
    await this.#procurarFins(espaco, e);
    const q = encodeURIComponent(espaco);
    this.#recebendo++;
    this.#avisarProgresso();
    try {
      for (let volta = 0; volta < 100; volta++) {
        const desde = Number(this.#lembranca.ler(this.#chaveDoCursor(espaco)) ?? '0') || 0;
        let r: Record<string, unknown>;
        try {
          r = await this.#pedir('GET', `docs/mudancas?espaco=${q}&desde=${desde}`);
        } catch (x) {
          if (x instanceof ErroDaPonte && x.codigo === 'espaco') return;
          throw x;
        }
        const lista = Array.isArray(r['envelopes']) ? (r['envelopes'] as Array<{ b?: unknown; doc?: unknown; id?: unknown; aparelho?: unknown; aseq?: unknown; partes?: unknown }>) : [];
        let envelopes: Uint8Array[] = [];
        let aqui: Resumo | null = null;
        for (const x of lista) {
          const b = typeof x.b === 'string' ? doBase64url(x.b) : null;
          if (b) {
            const env = lerEnvelope(b);
            if (env) e.mandados.add(env.id);
            envelopes.push(b);
            continue;
          }
          // a atualização grande (RA-1/M3) vem sem `b`: desce em pedaços, no lugar dela, depois das que vieram antes
          if (typeof x.b === 'string' || typeof x.doc !== 'string' || typeof x.id !== 'string' || typeof x.aparelho !== 'string' || typeof x.aseq !== 'number' || e.mandados.has(x.id)) continue;
          aqui ??= await e.fonte.resumo(espaco);
          if (temNoResumo(aqui.docs[x.doc], x.aparelho, x.aseq)) continue;
          this.#avisos.chegou({ de: this.id, espaco, envelopes });
          envelopes = [];
          await this.#baixarEmPedacos(espaco, x.doc, x.id, x.partes);
          e.mandados.add(x.id);
        }
        this.#avisos.chegou({ de: this.id, espaco, envelopes });
        if (Array.isArray(r['definitivos'])) {
          this.#soubeDoCiclo(true);
          for (const x of r['definitivos'] as unknown[]) if (ehObjeto(x)) this.#definitivo(espaco, (x as { doc?: unknown }).doc, (x as { fim?: unknown }).fim);
        }
        // uma base nova que cobre o que falta aqui (a mudança grande de outro aparelho)
        const bases = Array.isArray(r['bases']) ? (r['bases'] as Array<{ doc?: unknown; id?: unknown; aparelho?: unknown; seq?: unknown; partes?: unknown }>) : [];
        if (bases.length > 0) {
          const meu = await e.fonte.resumo(espaco);
          for (const x of this.#primeiroAsDaPessoa(bases)) {
            if (typeof x.doc !== 'string' || typeof x.id !== 'string' || typeof x.aparelho !== 'string' || typeof x.seq !== 'number' || typeof x.partes !== 'number' || x.aparelho === this.#o.eu) continue;
            if (!temNoResumo(meu.docs[x.doc], x.aparelho, x.seq)) await this.#baixarEmPedacos(espaco, x.doc, x.id, x.partes);
          }
        }
        if (typeof r['cursor'] === 'number') this.#lembranca.gravar(this.#chaveDoCursor(espaco), String(r['cursor']));
        if (r['mais'] !== true) break;
      }
    } finally {
      this.#recebendo = Math.max(0, this.#recebendo - 1);
      this.#avisarProgresso();
    }
    // a presença dos outros
    if (this.#vivo() && !e.verPresenca) return;
    e.verPresenca = false; // (a falha pede a troca de novo, e ela volta a perguntar)
    try {
      const p = await this.#pedir('GET', `docs/presenca?espaco=${q}`);
      const lista = Array.isArray(p['presenca']) ? (p['presenca'] as Array<{ aparelho?: unknown; b?: unknown }>) : [];
      const outros = lista.filter((x) => x.aparelho !== this.#o.eu);
      e.acompanhado = outros.length > 0;
      const envs = outros.map((x) => (typeof x.b === 'string' ? doBase64url(x.b) : null)).filter((b): b is Uint8Array => b !== null);
      this.#avisos.chegou({ de: this.id, espaco, envelopes: envs });
    } catch (x) {
      if (!(x instanceof ErroDaPonte && x.codigo === 'espaco')) throw x;
    }
  }

  async #mandar(espaco: string, e: EspacoAberto, envelopes: readonly Uint8Array[]): Promise<void> {
    // a volta vai antes, num lote dela: a mudança que ela libera seria recusada com `fim` (AP-1); depois o fim e o ciente,
    // também à parte: com a cota cheia, o lote que só leva o ciclo ainda passa (AP-2)
    for (const antes of [ehEnvelopeDeVolta, ehEnvelopeDoCiclo]) {
      const resto = envelopes.filter((b) => !antes(b));
      if (resto.length === 0 || resto.length === envelopes.length) continue;
      await this.#mandar(espaco, e, envelopes.filter(antes));
      return this.#mandar(espaco, e, resto);
    }
    try {
      const pequenos: Uint8Array[] = [];
      for (const b of envelopes) {
        const env = lerEnvelope(b);
        if (!env || e.mandados.has(env.id) || e.recusados.has(env.id)) continue;
        if (env.tipo === 'presenca') {
          e.presencas.set(env.doc, b);
          continue;
        }
        if (env.tipo === 'base') {
          await this.#mandarEmPedacos(espaco, e, b, env.id, 'base');
          continue;
        }
        if (b.length > this.#pedaco) {
          if (env.tipo === 'fim') await this.#mandarInteiro(espaco, e, b, env.id, env.doc, 'fim');
          else await this.#mandarGrande(espaco, e, b, env.id, env.doc);
          continue;
        }
        pequenos.push(b);
      }
      let lote: Uint8Array[] = [];
      let soma = 0;
      const ir = async () => {
        if (lote.length === 0) return;
        const quantos = lote.length;
        this.#enviando += quantos;
        this.#avisarProgresso();
        try {
          const r = await this.#pedir('POST', 'docs/enviar', { espaco, ...(e.sal ? { sal: e.sal } : {}), envelopes: lote.map((b) => paraBase64url(b)) });
          const resultados = Array.isArray(r['resultados']) ? (r['resultados'] as Array<{ r?: unknown; id?: unknown; motivo?: unknown; fim?: unknown; definitivo?: unknown }>) : [];
          const acabaram: Recusado[] = [];
          resultados.forEach((x, i) => {
            const b = lote[i];
            if ((x.r === 'aceito' || x.r === 'repetido') && typeof x.id === 'string') {
              e.mandados.add(x.id);
              if (b && x.definitivo === true) this.#definitivo(espaco, lerEnvelope(b)?.doc, x.id);
            } else if (b && x.r === 'recusado' && ehMotivoDoCiclo(x.motivo)) acabaram.push({ b, motivo: x.motivo, fim: x.fim });
          });
          await this.#recusados(espaco, e, acabaram);
        } finally {
          this.#enviando = Math.max(0, this.#enviando - quantos);
          this.#avisarProgresso();
        }
        lote = [];
        soma = 0;
      };
      for (const b of pequenos) {
        if (lote.length >= this.#porPedido || soma + b.length > this.#bytesPorPedido) await ir();
        lote.push(b);
        soma += b.length;
      }
      await ir();
    } finally {
      // também na falha: a promessa recusada de uma base não pode prender a próxima ida
      e.basesPedidas.clear();
    }
  }

  /** O servidor recusou porque o documento acabou: não sobe de novo, e quem cuida do ciclo fica sabendo, por documento. */
  async #recusados(espaco: string, e: EspacoAberto, lista: readonly Recusado[]): Promise<void> {
    const porDoc = new Map<string, { doc: string; motivo: Recusa['motivo']; fim?: string; envelopes: Uint8Array[] }>();
    for (const { b, motivo, fim: dito } of lista) {
      const env = lerEnvelope(b);
      if (!env || e.recusados.has(env.id)) continue;
      e.recusados.add(env.id);
      const fim = motivo === 'fim' && typeof dito === 'string' && ID.test(dito) ? dito : null;
      const chave = `${motivo}:${fim ?? ''}:${env.doc}`;
      const x = porDoc.get(chave) ?? { doc: env.doc, motivo, ...(fim ? { fim } : {}), envelopes: [] };
      x.envelopes.push(b);
      porDoc.set(chave, x);
      if (!fim || (await e.fonte.temFim?.(espaco, env.doc, fim))) continue;
      const falta = e.semFim.get(fim) ?? { doc: env.doc, ids: new Set<string>(), passo: 'pedir' as const };
      falta.ids.add(env.id);
      e.semFim.set(fim, falta);
    }
    for (const x of porDoc.values()) if (!this.#o.rede || x.motivo === 'fim') this.#avisos.recusou({ de: this.id, espaco, ...x });
  }

  /**
   * A mudança maior que o pedaço do servidor. Quem faz base (o dono, o editor; R2e A4) manda uma base nova que a cobre,
   * uma vez por documento a cada ida; quem não faz (o escritor, o comentador: `fazerBase` dá `null`) manda a própria
   * atualização em pedaços, com `tipo: 'atualizacao'` (RA-1/M3, ponte 0.23.0). A que a nuvem recusa (o servidor de antes
   * responde `sem-permissao` 403; a cota; a recusa no último pedaço) fica em `naoSubiram`, o aviso do progresso, e não
   * sobe de novo até o espaço ser aberto outra vez. A falha que passa (a rede, o `devagar`) sobe: a volta tenta de novo.
   */
  async #mandarGrande(espaco: string, e: EspacoAberto, b: Uint8Array, id: string, doc: string): Promise<void> {
    let base = e.basesPedidas.get(doc);
    if (!base) e.basesPedidas.set(doc, (base = this.#baseQueCobre(espaco, e, doc)));
    const feita = await base;
    if (feita === 'recusada') return this.#naoSubiu(e, id, doc);
    if (typeof feita === 'object' && feita) return this.#recusados(espaco, e, [{ b, ...feita }]);
    if (feita === 'subiu') return;
    return this.#mandarInteiro(espaco, e, b, id, doc, 'atualizacao');
  }

  /** Sobe o próprio envelope em pedaços; a recusa fica em `naoSubiram` (o fim de um espaço grande também passa por aqui). */
  async #mandarInteiro(espaco: string, e: EspacoAberto, b: Uint8Array, id: string, doc: string, tipo: 'atualizacao' | 'fim'): Promise<void> {
    if (e.naoSubiram.has(id)) return;
    let r: Record<string, unknown> | null;
    try {
      r = await this.#mandarEmPedacos(espaco, e, b, id, tipo);
    } catch (x) {
      if (!(x instanceof ErroDaPonte) || Object.hasOwn(ERROS_QUE_DESLIGAM, x.codigo) || ERROS_DE_PASSAGEM.has(x.codigo)) throw x;
      return this.#naoSubiu(e, id, doc);
    }
    // `null`: já subiu, ou está subindo por outra ida; sem `completa`, a próxima troca manda de novo
    if (r?.['completa'] === true && !e.mandados.has(id) && !e.recusados.has(id)) this.#naoSubiu(e, id, doc);
  }

  /**
   * A base nova do documento, que cobre a mudança grande: `subiu`; `recusada` (a nuvem não a aceitou); o motivo do ciclo
   * (o documento acabou: nem a base nem a mudança sobem); ou `null`, quando este aparelho não faz base. A base aceita cobre também as mudanças grandes do documento que a nuvem tinha recusado.
   */
  async #baseQueCobre(espaco: string, e: EspacoAberto, doc: string): Promise<BasePedida> {
    const base = await e.fonte.fazerBase(espaco, doc);
    const lida = base ? lerEnvelope(base) : null;
    if (!base || !lida) return null;
    const r = await this.#mandarEmPedacos(espaco, e, base, lida.id, 'base');
    if (e.recusados.has(lida.id)) return { motivo: ehMotivoDoCiclo(r?.['motivo']) ? r['motivo'] : 'fim', fim: r?.['fim'] };
    if (!e.mandados.has(lida.id)) return r?.['completa'] === true ? 'recusada' : 'subiu';
    let saiu = false;
    for (const [id, d] of e.naoSubiram) if (d === doc && e.naoSubiram.delete(id)) saiu = true;
    if (saiu) this.#avisarProgresso();
    return 'subiu';
  }

  #naoSubiu(e: EspacoAberto, id: string, doc: string): void {
    if (e.naoSubiram.has(id)) return;
    e.naoSubiram.set(id, doc);
    this.#avisarProgresso();
  }

  /**
   * Sobe um envelope em pedaços por `docs/base`: uma base, ou a atualização grande de quem não faz base (RA-1/M3). A
   * resposta do último pedaço; `null` quando ele já subiu ou já está subindo por outra ida.
   */
  async #mandarEmPedacos(espaco: string, e: EspacoAberto, b: Uint8Array, id: string, tipo: 'base' | 'atualizacao' | 'fim'): Promise<Record<string, unknown> | null> {
    // a base feita aqui sai também pelo `aoSair` do documento: uma subida só
    if (e.mandados.has(id) || e.recusados.has(id) || this.#subindo.has(id)) return null;
    this.#subindo.add(id);
    try {
      return await this.#subirEmPedacos(espaco, e, b, id, tipo);
    } finally {
      this.#subindo.delete(id);
    }
  }

  async #subirEmPedacos(espaco: string, e: EspacoAberto, b: Uint8Array, id: string, tipo: 'base' | 'atualizacao' | 'fim'): Promise<Record<string, unknown> | null> {
    const tamanho = this.#pedaco;
    const partes = Math.max(1, Math.ceil(b.length / tamanho));
    let ultima: Record<string, unknown> | null = null;
    this.#enviando++;
    this.#avisarProgresso();
    try {
      for (let p = 0; p < partes; p++) {
        // a base vai sem `tipo`, como antes da 0.23.0
        ultima = await this.#pedir('POST', 'docs/base', { espaco, ...(e.sal ? { sal: e.sal } : {}), ...(tipo === 'base' ? {} : { tipo }), id, parte: p, partes, b: paraBase64url(b.subarray(p * tamanho, (p + 1) * tamanho)) });
        if (ultima['completa'] !== true) continue;
        if (ultima['r'] === 'aceito' || ultima['r'] === 'repetido') {
          e.mandados.add(id);
          const env = tipo === 'base' ? lerEnvelope(b) : null;
          if (env?.aparelho === this.#o.eu) {
            e.podar.add(env.doc);
            // (ao vivo, a próxima volta podia demorar minutos)
            if (this.#podeAgora(e)) this.#acordar?.();
          }
        } else if (ehMotivoDoCiclo(ultima['motivo'])) await this.#recusados(espaco, e, [{ b, motivo: ultima['motivo'], fim: ultima['fim'] }]);
      }
    } finally {
      this.#enviando = Math.max(0, this.#enviando - 1);
      this.#avisarProgresso();
    }
    return ultima;
  }

  async #mandarPresencas(espaco: string, e: EspacoAberto): Promise<void> {
    if (e.presencas.size === 0) return;
    const lista = [...e.presencas.values()];
    e.presencas.clear();
    e.ultimaPresenca = Date.now();
    for (const b of lista) {
      try {
        await this.#pedir('POST', 'docs/presenca', { espaco, envelope: paraBase64url(b) });
      } catch (x) {
        // a presença é descartável; só a falta de rede ou de conta desliga
        if (x instanceof ErroDaPonte && ERROS_QUE_DESLIGAM[x.codigo]) throw x;
      }
    }
  }
}
