// SPDX-License-Identifier: MPL-2.0

/**
 * A LIGAÇÃO AO VIVO do app com o Servidor Ekfrase (X13-5; `docs/protocolo/transporte/README.md` §4.1 e §5.11): um fio cifrado por
 * página, que todos os caminhos `servidor` dela dividem. Por ele vão os pedidos `docs/*`, e por ele o servidor avisa na hora o
 * que mudou e quem está presente.
 *
 * - Abre no primeiro uso, fecha no último e, se cai, volta sozinha com esperas que crescem.
 * - Na primeira vez usa o XX e guarda a chave do servidor; nas outras, o IK. Se o IK não abre, tenta o XX uma vez, que confere a
 *   chave antes de mostrar a deste aparelho. Uma chave diferente da guardada não passa (`servidor-mudou`).
 * - Quem pede com ela fechada, ou no meio de uma queda, recebe `null` e segue por outro caminho: os pedidos `docs/*` podem ser
 *   repetidos.
 */
import { doBase64url, paraBase64url } from '@ekfrase/identidade';
import { sha256 } from '@noble/hashes/sha2.js';
import { bytesToHex, hexToBytes } from '@noble/hashes/utils.js';
import { FioCifrado, type Soquete, type TemposDoFio } from './fio.ts';
import type { ParX25519 } from './noise.ts';
import type { Lembranca, RespostaDaPonte } from './ponte.ts';
import { ESPACOS_OUVIDOS, escreverRecado, lerRecado, type MetodoDoPedido } from './recados.ts';

export type SituacaoDaLigacao =
  | 'aberta'
  /** ainda não abriu, ou caiu e vai tentar de novo */
  | 'fechada'
  /** quem respondeu não tem a chave que este aparelho guardou deste servidor */
  | 'servidor-mudou'
  /** o servidor não reconheceu este aparelho */
  | 'recusada';

export interface OpcoesDaLigacaoAoVivo {
  /** A chave do servidor, quando já se sabe qual é (o descritor de um servidor da rede; X13-8). Só ela vale, e nada fica guardado aqui. */
  readonly servidor?: Uint8Array;
  /** O servidor não reconheceu este aparelho: apresentá-lo (`entrarNaRede`). `true` = agora ele o conhece, e a ligação tenta de novo já. */
  readonly apresentar?: () => Promise<boolean>;
  /** Abre um soquete até o fio do servidor; lança se não há como. */
  abrir(): Soquete;
  /** O endereço deste aparelho (hex). */
  readonly eu: string;
  /** O par X25519 deste aparelho. */
  readonly chave: ParX25519;
  /** Onde a chave do servidor fica guardada. */
  readonly lembranca: Lembranca;
  /** Vale tentar agora (há conta e internet)? Se não, espera o `acordar`. */
  readonly podeTentar?: () => boolean;
  /** Chamado de tempos em tempos com a ligação aberta: tudo vai pelo fio, e a sessão do HTTP cairia por falta de uso. */
  readonly manterASessao?: () => void;
  /** Quanto espera antes de cada nova tentativa (ms); a última se repete. */
  readonly esperas?: readonly number[];
  readonly tempos?: Partial<TemposDoFio>;
}

/** O que um uso quer saber. */
export interface OuvinteDaLigacao {
  /** Há o que ler neste espaço. */
  mudou(espaco: string): void;
  presenca(espaco: string, envelope: Uint8Array): void;
  /** A lista de membros do espaço mudou no servidor (também para quem acabou de sair dela). */
  lista(espaco: string): void;
  /** A situação mudou. */
  aoMudar(): void;
}

export interface UsoDaLigacao {
  /** Passa a ouvir um espaço, também um que o servidor ainda não conhece. */
  ouvir(espaco: string): void;
  soltar(): void;
}

const ESPERAS: readonly number[] = [1000, 2000, 5000, 10_000, 30_000, 60_000, 300_000];
/** Depois de uma recusa, tentar logo não adianta. */
const ESPERA_DA_RECUSA = 300_000;
/** Uma ligação que durou menos que isto conta como tentativa que falhou. */
const FIRMOU = 60_000;
/** Um pedido sem resposta, sem nada chegando nem saindo por este tempo: o fio morreu calado. */
const SEM_RESPOSTA = 20_000;
const SESSAO = 30 * 60_000;
/** A maior resposta: uma página de `docs/mudancas` (4 MiB em base64url), com folga. */
const RESPOSTA_MAXIMA = 32 * 1024 * 1024;

/** O endereço do servidor: o mesmo corte de SHA-256 dos aparelhos, sobre a única chave dele. */
export const enderecoDoServidor = (chave: Uint8Array): string => bytesToHex(sha256(chave).subarray(0, 16));

export class LigacaoAoVivo {
  readonly #o: OpcoesDaLigacaoAoVivo;
  readonly #usos = new Map<OuvinteDaLigacao, Set<string>>();
  readonly #pendentes = new Map<number, (r: RespostaDaPonte | null) => void>();
  #fio: FioCifrado | null = null;
  #soquete: Soquete | null = null;
  #situacao: SituacaoDaLigacao = 'fechada';
  #n = 0;
  #tentativa = 0;
  #semIK = false;
  /** Este aparelho já se apresentou desde a última vez em que o fio abriu. */
  #apresentou = false;
  /** Quando o fio de agora abriu, e a última vez em que algo andou por ele. */
  #abriuEm = 0;
  #andou = 0;
  #sessaoEm = 0;
  #proxima: ReturnType<typeof setTimeout> | null = null;
  #vigia: ReturnType<typeof setInterval> | null = null;

  constructor(o: OpcoesDaLigacaoAoVivo) {
    this.#o = o;
  }

  situacao(): SituacaoDaLigacao {
    return this.#situacao;
  }

  aberta(): boolean {
    return this.#situacao === 'aberta';
  }

  usar(ouvinte: OuvinteDaLigacao): UsoDaLigacao {
    const espacos = new Set<string>();
    this.#usos.set(ouvinte, espacos);
    if (!this.#fio && !this.#proxima) this.#tentar();
    return {
      ouvir: (espaco) => {
        if (espacos.has(espaco)) return;
        espacos.add(espaco);
        this.#dizerOQueOuve();
      },
      soltar: () => {
        if (!this.#usos.delete(ouvinte)) return;
        if (this.#usos.size === 0) this.#desligar();
        else if (espacos.size > 0) this.#dizerOQueOuve();
      },
    };
  }

  /** A resposta do servidor; `null` = o pedido não foi, ou não se sabe se chegou. */
  pedir(metodo: MetodoDoPedido, rota: string, corpo?: unknown): Promise<RespostaDaPonte | null> {
    const fio = this.#fio;
    if (!fio?.aberto()) return Promise.resolve(null);
    return new Promise((ok) => {
      const n = ++this.#n;
      if (this.#pendentes.size === 0) this.#andou = Date.now();
      this.#pendentes.set(n, ok);
      fio.mandar(escreverRecado({ tipo: 'pedido', n, metodo, rota, ...(corpo === undefined ? {} : { corpo }) }));
    });
  }

  /** A internet voltou, a aba voltou à vista ou a conta entrou: tenta já. */
  acordar(): void {
    if (this.#fio || this.#usos.size === 0) return;
    this.#tentativa = 0;
    this.#tentar();
  }

  // ---------- por dentro ----------

  #chaveNaLembranca(): string {
    return `ekfrase.docs.fio:${this.#o.eu}`;
  }

  /** A chave deste servidor que este aparelho já viu. */
  #guardada(): Uint8Array | null {
    if (this.#o.servidor) return this.#o.servidor;
    const b = doBase64url(this.#o.lembranca.ler(this.#chaveNaLembranca()) ?? '');
    return b?.length === 32 ? b : null;
  }

  #tentar(): void {
    if (this.#proxima) clearTimeout(this.#proxima);
    this.#proxima = null;
    if (this.#fio || this.#usos.size === 0) return;
    if (this.#o.podeTentar && !this.#o.podeTentar()) return this.#mudar('fechada');
    const guardada = this.#guardada();
    const comIK = guardada !== null && !this.#semIK;
    this.#semIK = false;
    let soquete: Soquete;
    try {
      soquete = this.#o.abrir();
    } catch {
      return this.#depois();
    }
    const fio = new FioCifrado({
      soquete,
      comeca: true,
      chave: this.#o.chave,
      apresentar: hexToBytes(this.#o.eu),
      ...(comIK ? { doOutro: guardada } : {}),
      conferir: (chave) => (guardada === null || paraBase64url(chave) === paraBase64url(guardada) ? { aparelho: enderecoDoServidor(chave), pessoa: '' } : null),
      maximo: RESPOSTA_MAXIMA,
      ...(this.#o.tempos ? { tempos: this.#o.tempos } : {}),
    });
    this.#fio = fio;
    this.#soquete = soquete;
    this.#abriuEm = 0;
    fio.aoChegar((b) => this.#chegou(b));
    fio.aoMudar((aberto) => {
      if (this.#fio !== fio) return;
      if (aberto) this.#abriu(fio);
      else this.#caiu(fio, comIK);
    });
  }

  #abriu(fio: FioCifrado): void {
    this.#abriuEm = this.#andou = this.#sessaoEm = Date.now();
    this.#apresentou = false;
    const chave = fio.chaveDoOutro();
    if (chave && !this.#guardada()) this.#o.lembranca.gravar(this.#chaveNaLembranca(), paraBase64url(chave));
    this.#vigia = setInterval(() => this.#vigiar(), 5000);
    // antes de qualquer leitura: o que mudar durante ela já tem de virar aviso
    this.#dizerOQueOuve();
    this.#mudar('aberta');
  }

  #caiu(fio: FioCifrado, eraIK: boolean): void {
    this.#largar();
    const fim = fio.fim();
    if (this.#abriuEm > 0 && Date.now() - this.#abriuEm >= FIRMOU) this.#tentativa = 0;
    if (eraIK && this.#abriuEm === 0 && fim === 'formato') {
      // o servidor não abriu a mensagem feita para a chave guardada: o XX diz qual é a dele agora
      this.#semIK = true;
      this.#proxima = setTimeout(() => this.#tentar(), 0);
      return;
    }
    if (fim === 'desconhecido' || fim === 'recusado' || fim === 'cheio') this.#depois(ESPERA_DA_RECUSA);
    else this.#depois();
    if (fim === 'recusado') this.#apresentarSe();
    this.#mudar(fim === 'desconhecido' ? 'servidor-mudou' : fim === 'recusado' ? 'recusada' : 'fechada');
  }

  /** Uma vez por recusa: o servidor que recusa quem acabou de se apresentar espera a hora dele. */
  #apresentarSe(): void {
    if (!this.#o.apresentar) return;
    this.#apresentou = !this.#apresentou;
    if (!this.#apresentou) return;
    void this.#o.apresentar().then(
      (ok) => ok && this.acordar(),
      () => undefined,
    );
  }

  /** O fio de agora acabou: quem esperava resposta segue por outro caminho. */
  #largar(): void {
    this.#fio = null;
    this.#soquete = null;
    if (this.#vigia) clearInterval(this.#vigia);
    this.#vigia = null;
    const pendentes = [...this.#pendentes.values()];
    this.#pendentes.clear();
    for (const f of pendentes) f(null);
  }

  #depois(espera?: number): void {
    const esperas = this.#o.esperas ?? ESPERAS;
    const base = espera ?? esperas[Math.min(this.#tentativa++, esperas.length - 1)] ?? 60_000;
    // com sorteio: quando o servidor reinicia, os aparelhos não voltam todos no mesmo instante
    this.#proxima = setTimeout(() => this.#tentar(), base * (0.75 + Math.random() / 2));
  }

  #desligar(): void {
    if (this.#proxima) clearTimeout(this.#proxima);
    this.#proxima = null;
    this.#tentativa = 0;
    const fio = this.#fio;
    this.#largar();
    fio?.fechar();
    this.#situacao = 'fechada';
  }

  #mudar(s: SituacaoDaLigacao): void {
    if (s === this.#situacao) return;
    this.#situacao = s;
    for (const u of [...this.#usos.keys()]) u.aoMudar();
  }

  #vigiar(): void {
    const agora = Date.now();
    if (this.#pendentes.size === 0 || (this.#soquete?.esperando() ?? 0) > 0) this.#andou = agora;
    if (agora - this.#andou > SEM_RESPOSTA) return this.#fio?.fechar('demorou');
    if (agora - this.#sessaoEm >= SESSAO) {
      this.#sessaoEm = agora;
      this.#o.manterASessao?.();
    }
  }

  #dizerOQueOuve(): void {
    const fio = this.#fio;
    if (!fio?.aberto()) return;
    // (do que passa do teto não vem aviso: fica a leitura de tempos em tempos)
    const espacos = [...new Set([...this.#usos.values()].flatMap((s) => [...s]))].slice(-ESPACOS_OUVIDOS);
    fio.mandar(escreverRecado({ tipo: 'ouvir', espacos }));
  }

  #chegou(bytes: Uint8Array): void {
    this.#andou = Date.now();
    const r = lerRecado(bytes);
    if (r?.tipo === 'resposta') {
      const f = this.#pendentes.get(r.n);
      this.#pendentes.delete(r.n);
      f?.(typeof r.corpo['ok'] === 'boolean' ? (r.corpo as RespostaDaPonte) : null);
    } else if (r?.tipo === 'mudou') for (const u of this.#quemOuve(r.espaco)) u.mudou(r.espaco);
    else if (r?.tipo === 'lista') for (const u of this.#quemOuve(r.espaco)) u.lista(r.espaco);
    else if (r?.tipo === 'presenca') {
      const b = doBase64url(r.b);
      if (b) for (const u of this.#quemOuve(r.espaco)) u.presenca(r.espaco, b);
    }
  }

  #quemOuve(espaco: string): OuvinteDaLigacao[] {
    return [...this.#usos].filter(([, espacos]) => espacos.has(espaco)).map(([u]) => u);
  }
}
