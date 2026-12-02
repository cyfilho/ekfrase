// SPDX-License-Identifier: MPL-2.0

/**
 * AS ABAS DO MESMO APARELHO (ARQUITETURA §6.7). Todas as abas e todos os apps de `ekfrase.com` ficam no mesmo endereço
 * e no mesmo armazém.
 *
 * - O CANAL (`BroadcastChannel`): o envelope que uma aba grava chega às outras na hora, e cada uma o aplica no seu
 *   `Documento` (a mudança feita no Writer aparece no Notas aberto ao lado).
 * - O LÍDER (`navigator.locks`): uma aba ganha a trava e cuida da rede por todas (a X4 liga o transporte só nela);
 *   quando ela fecha, a trava passa sozinha a outra. Não depende do `SharedWorker`, que nem todo celular tem.
 *   Sem `navigator.locks` (navegador antigo), cada aba é líder de si mesma: funciona, só consulta a rede mais vezes.
 */

/** O que passa de uma aba a outra. */
export interface MensagemDeAba {
  readonly doc: string;
  readonly envelope: Uint8Array;
}

export interface CanalDeAbas {
  postar(m: MensagemDeAba): void;
  aoReceber(f: (m: MensagemDeAba) => void): () => void;
  fechar(): void;
}

const ehMensagem = (x: unknown): x is MensagemDeAba =>
  typeof x === 'object' && x !== null && typeof (x as MensagemDeAba).doc === 'string' && (x as MensagemDeAba).envelope instanceof Uint8Array;

/** O nome do canal e da trava de uma pessoa. */
export const nomeDasAbas = (pessoa: string): string => `ekfrase-docs:${pessoa}`;

/** O canal entre as abas pelo `BroadcastChannel`; `null` se o navegador não tem (então cada aba vive sozinha). */
export function canalDoNavegador(nome: string): CanalDeAbas | null {
  const BC = (globalThis as { BroadcastChannel?: typeof BroadcastChannel }).BroadcastChannel;
  if (!BC) return null;
  const c = new BC(nome);
  const ouvintes = new Set<(m: MensagemDeAba) => void>();
  c.onmessage = (ev: MessageEvent) => {
    // de outra origem não chega (é o mesmo endereço), mas o formato se confere assim mesmo
    if (ehMensagem(ev.data)) for (const f of ouvintes) f(ev.data);
  };
  return {
    postar: (m) => c.postMessage(m),
    aoReceber: (f) => (ouvintes.add(f), () => void ouvintes.delete(f)),
    fechar: () => (ouvintes.clear(), c.close()),
  };
}

/** O pedaço do `navigator.locks` que o líder usa. */
export interface Travas {
  request(nome: string, opcoes: { mode: 'exclusive'; signal?: AbortSignal }, f: () => Promise<void>): Promise<unknown>;
}

const travasDoNavegador = (): Travas | null => (globalThis as { navigator?: { locks?: Travas } }).navigator?.locks ?? null;

/** Uma aba que quer ser a líder do aparelho. */
export class Lider {
  #lider = false;
  #soltar: (() => void) | null = null;
  readonly #parar = new AbortController();
  readonly #ouvintes = new Set<(lider: boolean) => void>();
  /** `true` = sem `navigator.locks`: esta aba é líder de si mesma. */
  readonly sozinha: boolean;

  constructor(nome: string, travas: Travas | null = travasDoNavegador()) {
    this.sozinha = travas === null;
    if (!travas) {
      this.#lider = true;
      return;
    }
    travas
      .request(nome, { mode: 'exclusive', signal: this.#parar.signal }, () => {
        if (this.#parar.signal.aborted) return Promise.resolve();
        this.#mudar(true);
        return new Promise<void>((resolve) => (this.#soltar = resolve));
      })
      .catch(() => undefined); // soltou antes de ganhar (AbortError)
  }

  get ehLider(): boolean {
    return this.#lider;
  }

  /** Chamado a cada mudança (ganhou ou soltou). */
  aoMudar(f: (lider: boolean) => void): () => void {
    this.#ouvintes.add(f);
    return () => void this.#ouvintes.delete(f);
  }

  /** Resolve quando esta aba for a líder. */
  quandoLider(): Promise<void> {
    if (this.#lider) return Promise.resolve();
    return new Promise((resolve) => {
      const tirar = this.aoMudar((l) => {
        if (l) {
          tirar();
          resolve();
        }
      });
    });
  }

  /** Solta a trava (a aba vai fechar): outra aba assume. Depois disto, esta não volta a pedir. */
  soltar(): void {
    this.#parar.abort();
    const s = this.#soltar;
    this.#soltar = null;
    if (this.#lider && !this.sozinha) this.#mudar(false);
    s?.();
  }

  #mudar(lider: boolean): void {
    this.#lider = lider;
    for (const f of this.#ouvintes) f(lider);
  }
}
