// SPDX-License-Identifier: MPL-2.0

/**
 * O FIO CIFRADO (`docs/protocolo/transporte/README.md` §4.1): um `CanalBruto` sobre qualquer coisa que leve mensagens
 * inteiras e na ordem (o WebSocket do Servidor Ekfrase na X13; o canal de dados do WebRTC na X15). A cifra é o Noise
 * (`noise.ts`) com as chaves X25519 dos aparelhos: XX na primeira vez, IK quando quem começa já conhece a chave do outro.
 *
 * - A primeira mensagem de quem começa: `versão (1) = 1 ‖ padrão (1): 1 = XX, 2 = IK ‖ a primeira mensagem do Noise`.
 *   Os dois bytes entram também no prólogo: trocá-los no caminho derruba o aperto de mão.
 * - Quem começa apresenta o endereço do aparelho (16 bytes), cifrado, na mensagem que leva a chave fixa dele. Quem
 *   responde confere os dois (`conferir`) e diz quem é; sem isso, o fio fecha.
 * - Quem escreve a última mensagem do aperto só dá o fio por aberto depois da primeira mensagem de conversa do outro, que a
 *   manda (vazia) assim que o aceita. No XX, é como o aparelho sabe que o servidor o reconheceu; no IK, é o que protege quem
 *   responde: a primeira mensagem pode ser uma cópia mandada de novo por outra pessoa, e a cópia não chega a conversar.
 * - Depois, cada mensagem do Noise leva `continua (1) ‖ parte` (1 = vem mais; 0 = a última): a mensagem de quem usa pode
 *   ser maior que os 65535 bytes do Noise. A vazia é o "estou aqui", que não sai daqui de dentro.
 *
 * Qualquer byte errado fecha o fio, e a conversa recomeça com chaves novas.
 */
import { concatBytes, utf8ToBytes } from '@noble/hashes/utils.js';
import { ApertoDeMao, MENSAGEM_DO_NOISE, SOBRA_DO_NOISE, type CifraDoNoise, type PadraoDoNoise, type ParX25519 } from './noise.ts';
import type { CanalBruto, OutroLado } from './par.ts';

/** O que leva as mensagens do fio: cada `mandar` chega inteiro do outro lado, na ordem. */
export interface Soquete {
  mandar(bytes: Uint8Array): void;
  /** Quantos bytes ainda esperam para sair deste lado. */
  esperando(): number;
  /** Chama na hora se já estiver aberto. */
  aoAbrir(f: () => void): void;
  aoChegar(f: (bytes: Uint8Array) => void): void;
  /** Uma vez só, também quando ele nem chegou a abrir. */
  aoFechar(f: (codigo: number) => void): void;
  fechar(codigo: number): void;
}

/** Por que o fio fechou. */
export type FimDoFio =
  /** este lado fechou */
  | 'fechado'
  /** a ligação caiu, ou nem abriu */
  | 'caiu'
  /** o outro lado não reconheceu este aparelho */
  | 'recusado'
  /** `conferir` não aceitou quem está do outro lado */
  | 'desconhecido'
  /** o outro lado tem ligações demais */
  | 'cheio'
  /** uma mensagem que não abre ou fora do formato */
  | 'formato'
  /** o aperto de mão ou o "estou aqui" demoraram */
  | 'demorou';

/** Os códigos com que o fio fecha o WebSocket. */
export const CODIGOS_DO_FIO = { normal: 1000, formato: 4400, recusado: 4401, demorou: 4408, cheio: 4429 } as const;
const FIM_DO_CODIGO: ReadonlyMap<number, FimDoFio> = new Map([
  [CODIGOS_DO_FIO.formato, 'formato'],
  [CODIGOS_DO_FIO.recusado, 'recusado'],
  [CODIGOS_DO_FIO.demorou, 'demorou'],
  [CODIGOS_DO_FIO.cheio, 'cheio'],
]);
const CODIGO_DO_FIM: Readonly<Record<FimDoFio, number>> = {
  fechado: CODIGOS_DO_FIO.normal,
  caiu: CODIGOS_DO_FIO.normal,
  recusado: CODIGOS_DO_FIO.recusado,
  desconhecido: CODIGOS_DO_FIO.recusado,
  cheio: CODIGOS_DO_FIO.cheio,
  formato: CODIGOS_DO_FIO.formato,
  demorou: CODIGOS_DO_FIO.demorou,
};

export const VERSAO_DO_FIO = 1;
const PADROES: Readonly<Record<number, PadraoDoNoise>> = { 1: 'XX', 2: 'IK' };
const NUMERO_DO_PADRAO: Readonly<Record<PadraoDoNoise, number>> = { XX: 1, IK: 2 };
/** O texto que cabe numa mensagem do Noise, sem o byte de "continua". */
const PARTE = MENSAGEM_DO_NOISE - SOBRA_DO_NOISE - 1;
/** As mensagens do aperto de mão são pequenas: nada maior que isto se lê antes de saber quem é. */
const APERTO_MAXIMO = 1024;
const VAZIA = new Uint8Array(0);

/** O prólogo do Noise: o que os dois lados têm de ter igual. */
export const prologoDoFio = (padrao: PadraoDoNoise): Uint8Array => concatBytes(utf8ToBytes('ekfrase/fio'), new Uint8Array([0, VERSAO_DO_FIO, NUMERO_DO_PADRAO[padrao]]));

export interface TemposDoFio {
  /** O aperto de mão inteiro (ms). */
  readonly aperto: number;
  /** Sem mandar nada por este tempo, vai um "estou aqui". */
  readonly vivo: number;
  /** Sem ouvir nada por este tempo, o fio fecha. */
  readonly calado: number;
}
export const TEMPOS_DO_FIO: TemposDoFio = { aperto: 10_000, vivo: 25_000, calado: 70_000 };

export interface OpcoesDoFio {
  readonly soquete: Soquete;
  /** Este lado começa? */
  readonly comeca: boolean;
  /** O par X25519 deste lado (o do aparelho ou o do servidor). */
  readonly chave: ParX25519;
  /** O endereço deste aparelho (16 bytes); só quem começa apresenta. */
  readonly apresentar?: Uint8Array;
  /** A chave do outro lado, se já se conhece: o fio usa o IK. */
  readonly doOutro?: Uint8Array;
  /** Quem é o dono desta chave (e, para quem responde, do endereço apresentado)? `null` = o fio fecha. */
  conferir(chave: Uint8Array, apresentou: Uint8Array): OutroLado | null;
  /** A maior mensagem que se aceita inteira. */
  readonly maximo: number;
  readonly tempos?: Partial<TemposDoFio>;
  /** Só para os casos congelados. */
  readonly passageira?: ParX25519;
}

export class FioCifrado implements CanalBruto {
  readonly #o: OpcoesDoFio;
  readonly #tempos: TemposDoFio;
  #padrao: PadraoDoNoise;
  #aperto: ApertoDeMao | null = null;
  #mandar: CifraDoNoise | null = null;
  #receber: CifraDoNoise | null = null;
  #quem: OutroLado | null = null;
  #aberto = false;
  #fim: FimDoFio | null = null;
  #partes: Uint8Array[] = [];
  #soma = 0;
  #mandou = Date.now();
  #ouviu = Date.now();
  readonly #nasceu = Date.now();
  readonly #relogio: ReturnType<typeof setInterval>;
  readonly #aoChegar = new Set<(b: Uint8Array) => void>();
  readonly #aoMudar = new Set<(a: boolean) => void>();

  constructor(o: OpcoesDoFio) {
    this.#o = o;
    this.#tempos = { ...TEMPOS_DO_FIO, ...o.tempos };
    this.#padrao = o.doOutro ? 'IK' : 'XX';
    const menor = Math.min(this.#tempos.aperto, this.#tempos.vivo, this.#tempos.calado);
    this.#relogio = setInterval(() => this.#olhar(), Math.max(10, Math.min(5000, menor / 2)));
    o.soquete.aoFechar((codigo) => this.#acabar(FIM_DO_CODIGO.get(codigo) ?? 'caiu', false));
    o.soquete.aoChegar((b) => this.#chegou(b));
    if (o.comeca) o.soquete.aoAbrir(() => this.#comecar());
  }

  aberto(): boolean {
    return this.#aberto;
  }

  outro(): OutroLado | null {
    return this.#aberto ? this.#quem : null;
  }

  /** A chave fixa do outro lado, já provada (para lembrar dela). */
  chaveDoOutro(): Uint8Array | null {
    return this.#aberto ? (this.#aperto?.doOutro ?? null) : null;
  }

  /** Por que fechou; `null` enquanto não fechou. */
  fim(): FimDoFio | null {
    return this.#fim;
  }

  /** O padrão do aperto (de quem responde, só depois da primeira mensagem). */
  padrao(): PadraoDoNoise {
    return this.#padrao;
  }

  esperando(): number {
    return this.#o.soquete.esperando();
  }

  aoChegar(f: (b: Uint8Array) => void): () => void {
    this.#aoChegar.add(f);
    return () => void this.#aoChegar.delete(f);
  }

  aoMudar(f: (a: boolean) => void): () => void {
    this.#aoMudar.add(f);
    return () => void this.#aoMudar.delete(f);
  }

  /** Com o fio fechado, nada sai. */
  mandar(bytes: Uint8Array): void {
    if (this.#aberto) this.#cifrar(bytes);
  }

  fechar(fim: FimDoFio = 'fechado'): void {
    this.#acabar(fim, true);
  }

  // ---------- por dentro ----------

  #cifrar(bytes: Uint8Array): void {
    let i = 0;
    do {
      const parte = bytes.subarray(i, i + PARTE);
      i += parte.length;
      const texto = new Uint8Array(1 + parte.length);
      texto[0] = i < bytes.length ? 1 : 0;
      texto.set(parte, 1);
      this.#o.soquete.mandar(this.#mandar!.cifrar(texto));
    } while (i < bytes.length);
    this.#mandou = Date.now();
  }

  #novoAperto(): ApertoDeMao {
    const { comeca, chave, doOutro, passageira } = this.#o;
    return new ApertoDeMao({ padrao: this.#padrao, comeca, prologo: prologoDoFio(this.#padrao), fixa: chave, ...(doOutro ? { doOutro } : {}), ...(passageira ? { passageira } : {}) });
  }

  #comecar(): void {
    if (this.#fim) return;
    this.#aperto = this.#novoAperto();
    // no IK, a primeira mensagem já leva a chave deste aparelho, cifrada para a do outro lado
    const m = this.#aperto.escrever(this.#padrao === 'IK' ? (this.#o.apresentar ?? VAZIA) : VAZIA);
    this.#o.soquete.mandar(concatBytes(new Uint8Array([VERSAO_DO_FIO, NUMERO_DO_PADRAO[this.#padrao]]), m));
  }

  #chegou(bytes: Uint8Array): void {
    if (this.#fim) return;
    let inteira: Uint8Array | null = null;
    try {
      if (this.#receber) inteira = this.#ler(bytes);
      else if (!this.#apertar(bytes)) return;
    } catch {
      // o Noise não abriu, ou veio fora do formato: não há como seguir com estas chaves
      return this.#acabar('formato', true);
    }
    // (daqui em diante, o erro é de quem ouve: não derruba o fio)
    if (!this.#aberto) this.#abriu();
    if (inteira && inteira.length > 0) for (const f of [...this.#aoChegar]) f(inteira);
    // a aba escondida quase não tem relógio: o "estou aqui" dela responde ao do outro lado
    this.#estouAqui();
  }

  /** Uma mensagem do aperto de mão; `true` = com ela, o fio pode abrir. */
  #apertar(bytes: Uint8Array): boolean {
    if (bytes.length > APERTO_MAXIMO) throw new Error('grande');
    let m = bytes;
    if (!this.#aperto) {
      const padrao = this.#o.comeca ? undefined : PADROES[bytes[1] ?? 0];
      if (bytes[0] !== VERSAO_DO_FIO || !padrao) throw new Error('versao');
      this.#padrao = padrao;
      this.#aperto = this.#novoAperto();
      m = bytes.subarray(2);
    }
    const aperto = this.#aperto;
    const carga = aperto.ler(m);
    if (!this.#quem && aperto.doOutro) {
      // quem começa confere antes de mostrar a própria chave (a terceira mensagem do XX)
      this.#quem = this.#o.conferir(aperto.doOutro, carga);
      if (!this.#quem) {
        this.#acabar('desconhecido', true);
        return false;
      }
    }
    const escrevo = aperto.minhaVez;
    if (escrevo) this.#o.soquete.mandar(aperto.escrever(this.#o.comeca ? (this.#o.apresentar ?? VAZIA) : VAZIA));
    if (!aperto.pronto) return false;
    const { mandar, receber } = aperto.separar();
    this.#mandar = mandar;
    this.#receber = receber;
    // quem escreveu a última espera a primeira de conversa do outro
    if (escrevo) return false;
    this.#cifrar(VAZIA);
    return true;
  }

  #abriu(): void {
    this.#aberto = true;
    this.#ouviu = Date.now();
    for (const f of [...this.#aoMudar]) f(true);
  }

  /** Uma mensagem da conversa; `null` = faltam partes dela. */
  #ler(cifrado: Uint8Array): Uint8Array | null {
    const texto = this.#receber!.decifrar(cifrado);
    this.#ouviu = Date.now();
    const continua = texto[0];
    const parte = texto.subarray(1);
    if (continua !== 0 && (continua !== 1 || parte.length === 0)) throw new Error('formato');
    this.#soma += parte.length;
    if (this.#soma > this.#o.maximo) throw new Error('grande');
    if (continua === 1) {
      this.#partes.push(parte);
      return null;
    }
    const inteira = this.#partes.length > 0 ? concatBytes(...this.#partes, parte) : parte;
    this.#partes = [];
    this.#soma = 0;
    return inteira;
  }

  #estouAqui(): void {
    if (this.#aberto && Date.now() - this.#mandou >= this.#tempos.vivo) this.#cifrar(VAZIA);
  }

  #olhar(): void {
    const agora = Date.now();
    if (this.#aberto ? agora - this.#ouviu > this.#tempos.calado : agora - this.#nasceu > this.#tempos.aperto) return this.#acabar('demorou', true);
    this.#estouAqui();
  }

  #acabar(fim: FimDoFio, fecharOSoquete: boolean): void {
    if (this.#fim) return;
    this.#fim = fim;
    this.#aberto = false;
    clearInterval(this.#relogio);
    this.#partes = [];
    this.#mandar?.apagar();
    this.#receber?.apagar();
    if (fecharOSoquete) this.#o.soquete.fechar(CODIGO_DO_FIM[fim]);
    for (const f of [...this.#aoMudar]) f(false);
    this.#aoChegar.clear();
    this.#aoMudar.clear();
  }
}
