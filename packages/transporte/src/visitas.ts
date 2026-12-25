// SPDX-License-Identifier: MPL-2.0

/**
 * AS VISITAS E O PASSEIO (AP-7b): os espaços que não estão na tela (os outros mundos do Maker, as outras histórias do Writer)
 * também precisam levar e trazer o que mudou. Cada um é VISITADO, um por vez: ligar, ficar em dia com a nuvem, desligar.
 *
 * O que ligar e o que conta como "em dia" é de cada app, que passa a sua visita ao `Visitas`. Daqui são:
 * - A FILA: uma visita por vez, na ordem dos pedidos. Pedir de novo um espaço que ainda espera a vez junta os dois pedidos.
 * - PARAR NO MEIO: `parar(id)` tira o espaço da fila, interrompe a visita dele que está andando (a pessoa abriu aquele mundo) e
 *   espera ela acabar.
 * - O PASSEIO: percorrer todos, de tanto em tanto tempo ou quando pedido, nunca dois ao mesmo tempo.
 * - O ANUNCIADO: o índice da pessoa conta que um espaço acabou ou voltou, e o fim ou a volta ainda não subiu. A visita se
 *   repete, com esperas que crescem, até chegar; depois disso fica para o passeio.
 * - A ESPERA "em dia" (`ficarEmDia`): perguntar de tanto em tanto até o prazo.
 */

/** `subir`: a nuvem tem tudo o que este aparelho tem. `baixar`: este aparelho tem tudo o que a nuvem tem. */
export type Sentido = 'subir' | 'baixar';

export const NOS_DOIS_SENTIDOS: readonly Sentido[] = ['subir', 'baixar'];

/** Quanto esperar antes de cada nova visita ao espaço de que o índice anunciou algo que ainda não chegou (ms). */
export const ESPERAS_DO_ANUNCIADO: readonly number[] = [3_000, 10_000, 30_000];

/**
 * A resposta a "este aparelho e a nuvem estão iguais?". `nunca`: o que falta não vai chegar (é de um aparelho revogado).
 */
export type EmDia = 'sim' | 'nao' | 'sem-resposta' | 'nunca';

export interface OpcoesDoFicarEmDia {
  /** Pergunta uma vez. Só o `nao` faz perguntar de novo: qualquer outra resposta acaba a espera. */
  readonly conferir: () => Promise<EmDia>;
  /** Antes de cada pergunta (gravar o que está na memória, o ciclo decidir o que chegou). */
  readonly antes?: () => Promise<unknown>;
  /** Quanto esperar no máximo (ms). Pergunta sempre pelo menos uma vez. */
  readonly espera: number;
  /** De quanto em quanto tempo perguntar de novo (ms; 500). */
  readonly cada?: number | undefined;
  /** Desistir (o app fechou). */
  readonly parar?: (() => boolean) | undefined;
  /** Desistir na hora, também no meio da espera. */
  readonly sinal?: AbortSignal | undefined;
}

/** Espera ficar em dia, perguntando de tanto em tanto; `false` = não ficou. */
export async function ficarEmDia(o: OpcoesDoFicarEmDia): Promise<boolean> {
  const fim = Date.now() + o.espera;
  const desistir = () => o.sinal?.aborted === true || o.parar?.() === true;
  for (;;) {
    if (desistir()) return false;
    if (o.antes) {
      await o.antes();
      if (desistir()) return false;
    }
    const r = await o.conferir();
    if (r !== 'nao') return r === 'sim';
    if (desistir() || Date.now() >= fim) return false;
    await dormir(o.cada ?? 500, o.sinal);
  }
}

function dormir(ms: number, sinal: AbortSignal | undefined): Promise<void> {
  return new Promise((r) => {
    const acordar = () => {
      clearTimeout(relogio);
      sinal?.removeEventListener('abort', acordar);
      r();
    };
    const relogio = setTimeout(acordar, ms);
    sinal?.addEventListener('abort', acordar, { once: true });
  });
}

export interface OpcoesDasVisitas {
  /** Uma visita: ligar o espaço, ficar em dia, desligar. Devolve se ficou em dia; o `sinal` manda parar no meio. */
  readonly visitar: (id: string, sentidos: readonly Sentido[], sinal: AbortSignal) => Promise<boolean>;
  /** Uma volta por todos os espaços que não estão na tela. O app escolhe quais e em que ordem. */
  readonly passeio: (sinal: AbortSignal) => Promise<void>;
  /** O passeio acabou (o `passeando` já é falso). */
  readonly aoAcabarOPasseio?: () => void;
  /** Quanto a fila parada espera antes de começar (ms; 0): o que a pessoa muda em seguida vai na mesma visita. */
  readonly demora?: number;
}

interface Pedido {
  readonly id: string;
  readonly sentidos: Set<Sentido>;
  readonly fim: Promise<boolean>;
  readonly acabar: (emDia: boolean) => void;
}

interface Anunciado {
  /** O que o índice anunciou ainda vale e ainda não chegou? */
  readonly falta: () => boolean;
  vez: number;
  relogio: ReturnType<typeof setTimeout> | null;
}

export class Visitas {
  readonly #o: OpcoesDasVisitas;
  readonly #pedidos = new Map<string, Pedido>();
  readonly #anunciados = new Map<string, Anunciado>();
  readonly #relogios = new Set<ReturnType<typeof setTimeout>>();
  readonly #aoFechar = new AbortController();
  #agora: { readonly id: string; readonly parar: AbortController; readonly fim: Promise<boolean> } | null = null;
  #andando: Promise<void> | null = null;
  #vaiAndar = false;
  #passeando: Promise<void> | null = null;
  #deTantoEmTanto = false;

  constructor(o: OpcoesDasVisitas) {
    this.#o = o;
  }

  get #fechada(): boolean {
    return this.#aoFechar.signal.aborted;
  }

  /** Quantos espaços esperam a vez (sem contar o que está sendo visitado). */
  get pendentes(): number {
    return this.#pedidos.size;
  }

  get passeando(): boolean {
    return this.#passeando !== null;
  }

  /** Põe um espaço na fila. Devolve se ele ficou em dia, quando a visita acabar (nunca lança). */
  visitar(id: string, sentidos: readonly Sentido[] = NOS_DOIS_SENTIDOS): Promise<boolean> {
    if (this.#fechada) return Promise.resolve(false);
    let p = this.#pedidos.get(id);
    if (!p) {
      let acabar: (emDia: boolean) => void = () => undefined;
      const fim = new Promise<boolean>((r) => (acabar = r));
      p = { id, sentidos: new Set(), fim, acabar };
      this.#pedidos.set(id, p);
    }
    for (const s of sentidos) p.sentidos.add(s);
    this.#comecar();
    return p.fim;
  }

  /**
   * Tira da fila o pedido deste espaço e, se a visita que está andando é a dele, manda parar e espera ela acabar. Quando isto
   * volta, nada daqui mexe no espaço: quem chama pode abri-lo na tela ou tirá-lo do aparelho.
   */
  async parar(id: string): Promise<void> {
    for (;;) {
      const p = this.#pedidos.get(id);
      this.#pedidos.delete(id);
      p?.acabar(false);
      if (p?.sentidos.has('baixar')) this.#conferirOAnunciado(id);
      const v = this.#agora;
      if (v?.id !== id) return;
      v.parar.abort();
      // enquanto ela acaba, pode chegar outro pedido do mesmo espaço
      await v.fim;
    }
  }

  /**
   * O índice da pessoa anunciou algo que está no espaço `id` e ainda não chegou aqui: visita agora e, enquanto `falta()`, de
   * novo depois de cada espera de `ESPERAS_DO_ANUNCIADO`. Um anúncio novo do mesmo espaço toma o lugar do anterior.
   */
  esperarOAnunciado(id: string, falta: () => boolean): void {
    if (this.#fechada) return;
    const antes = this.#anunciados.get(id);
    if (antes?.relogio) clearTimeout(antes.relogio);
    this.#anunciados.set(id, { falta, vez: 0, relogio: null });
    void this.visitar(id);
  }

  /** O passeio agora. Se um já está andando, é ele. */
  passear(): Promise<void> {
    if (this.#fechada) return Promise.resolve();
    this.#passeando ??= (async () => {
      try {
        await this.#o.passeio(this.#aoFechar.signal);
      } finally {
        this.#passeando = null;
        this.#o.aoAcabarOPasseio?.();
      }
    })();
    return this.#passeando;
  }

  /** O passeio de tanto em tanto tempo (ms, contados do fim de um ao começo do outro), o primeiro daqui a `antes`. Uma vez só. */
  passearACada(cada: number, antes = 0): void {
    if (!(cada > 0) || this.#deTantoEmTanto) return;
    this.#deTantoEmTanto = true;
    const vez = () =>
      void this.passear()
        .catch(() => undefined)
        .then(() => this.#daquiA(cada, vez));
    if (antes > 0) this.#daquiA(antes, vez);
    else vez();
  }

  /** Para tudo e espera a visita e o passeio que estavam andando. Quem esperava a vez recebe `false`. */
  async fechar(): Promise<void> {
    this.#aoFechar.abort();
    for (const r of this.#relogios) clearTimeout(r);
    this.#relogios.clear();
    for (const a of this.#anunciados.values()) if (a.relogio) clearTimeout(a.relogio);
    this.#anunciados.clear();
    this.#agora?.parar.abort();
    for (const p of this.#pedidos.values()) p.acabar(false);
    this.#pedidos.clear();
    await Promise.all([this.#andando, this.#passeando].map((p) => p?.catch(() => undefined)));
  }

  // ---------- por dentro ----------

  #daquiA(ms: number, f: () => void): void {
    if (this.#fechada) return;
    const r = setTimeout(() => {
      this.#relogios.delete(r);
      f();
    }, ms);
    this.#relogios.add(r);
  }

  /** Faz a fila andar, se está parada. */
  #comecar(): void {
    if (this.#andando || this.#vaiAndar) return;
    const andar = () => {
      this.#vaiAndar = false;
      this.#andando = this.#andar();
    };
    const demora = this.#o.demora ?? 0;
    if (demora > 0) {
      this.#vaiAndar = true;
      this.#daquiA(demora, andar);
    } else andar();
  }

  async #andar(): Promise<void> {
    // quem pediu acaba o que está fazendo antes de a visita começar
    await Promise.resolve();
    for (let [p] = this.#pedidos.values(); p; [p] = this.#pedidos.values()) {
      this.#pedidos.delete(p.id);
      const parar = new AbortController();
      this.#agora = { id: p.id, parar, fim: p.fim };
      const emDia = await this.#o.visitar(p.id, [...p.sentidos], parar.signal).catch(() => false);
      this.#agora = null;
      p.acabar(emDia);
      if (p.sentidos.has('baixar')) this.#conferirOAnunciado(p.id);
    }
    // sem nada entre a última olhada na fila e isto: o próximo pedido faz a fila andar de novo
    this.#andando = null;
  }

  #conferirOAnunciado(id: string): void {
    const a = this.#anunciados.get(id);
    if (!a || a.relogio) return;
    const espera = ESPERAS_DO_ANUNCIADO[a.vez++];
    if (this.#fechada || espera === undefined || !a.falta()) {
      this.#anunciados.delete(id);
      return;
    }
    a.relogio = setTimeout(() => {
      a.relogio = null;
      void this.visitar(id);
    }, espera);
  }
}
