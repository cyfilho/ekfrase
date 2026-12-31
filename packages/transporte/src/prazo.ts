// SPDX-License-Identifier: MPL-2.0

/**
 * O PRAZO DE UM PEDIDO AO SERVIDOR (M1c, 31/12/2026). O `fetch` espera para sempre: uma ligação que morre sem avisar deixava a tela parada,
 * sem erro. Aqui o que conta é o silêncio, nunca a duração: o relógio recomeça a cada pedaço que chega, e o envio ganha tempo pelo tamanho,
 * porque o `fetch` não conta quanto já foi. Um envio grande numa internet lenta não é cortado enquanto passar de `ENVIO_MINIMO`.
 *
 * Quem usa: o `ponte.ts` do `packages/interface`, o `transporte.ts` do Writer e, no computador, a `Rede` do processo principal, que repassa
 * a resposta aos pedaços para a página também ver que ela anda.
 */

/** Sem nada chegar por este tempo, o pedido falha como falha uma rede que caiu. */
export const SEM_RESPOSTA = 45_000;
/** Bytes por segundo: abaixo disto um envio não termina mesmo (16 kbit/s). */
export const ENVIO_MINIMO = 2048;

export const prazoDoPedido = (bytesDoCorpo: number, semResposta = SEM_RESPOSTA): number => semResposta + Math.ceil(bytesDoCorpo / ENVIO_MINIMO) * 1000;

export class PrazoVencido extends Error {
  constructor() {
    super('o servidor não respondeu');
  }
}

/** O tamanho do que vai no corpo. Do formulário, os arquivos e os textos (as bordas não pesam). */
export function tamanhoDoCorpo(corpo: unknown): number {
  if (typeof corpo === 'string') return corpo.length;
  if (corpo instanceof ArrayBuffer || ArrayBuffer.isView(corpo)) return corpo.byteLength;
  if (typeof FormData === 'undefined' || !(corpo instanceof FormData)) return 0;
  let n = 0;
  corpo.forEach((v) => (n += typeof v === 'string' ? v.length : v.size));
  return n;
}

/**
 * Faz `f` com o relógio ligado. `f` passa o `sinal` ao `fetch` e chama `andou()` quando algo chega. Vencido, o pedido é abandonado e isto
 * lança `PrazoVencido`, mesmo que o `fetch` não obedeça ao sinal.
 */
export async function comPrazo<T>(bytesDoCorpo: number, f: (sinal: AbortSignal, andou: () => void) => Promise<T>, semResposta = SEM_RESPOSTA): Promise<T> {
  const parar = new AbortController();
  let relogio: ReturnType<typeof setTimeout> | undefined;
  try {
    return await new Promise<T>((resolver, recusar) => {
      const armar = (ms: number): void => {
        clearTimeout(relogio);
        relogio = setTimeout(() => {
          parar.abort();
          recusar(new PrazoVencido());
        }, ms);
      };
      armar(prazoDoPedido(bytesDoCorpo, semResposta));
      f(parar.signal, () => !parar.signal.aborted && armar(semResposta)).then(resolver, recusar);
    });
  } finally {
    clearTimeout(relogio);
  }
}

type ComCorpo = Pick<Response, 'json'> & { readonly body?: Response['body'] };

/** O JSON de uma resposta, lido aos pedaços. Lança `SyntaxError` se não for JSON, e o erro da rede se ela cair no meio. */
export async function lerJson(r: ComCorpo, andou: () => void): Promise<unknown> {
  const leitor = r.body?.getReader();
  if (!leitor) return r.json();
  const texto = new TextDecoder();
  let tudo = '';
  for (;;) {
    const { done, value } = await leitor.read();
    if (done) return JSON.parse(tudo + texto.decode()) as unknown;
    andou();
    tudo += texto.decode(value, { stream: true });
  }
}

/** Os bytes de uma resposta, lidos aos pedaços. */
export async function lerBytes(r: Response, andou: () => void): Promise<Uint8Array<ArrayBuffer>> {
  const leitor = r.body?.getReader();
  if (!leitor) return new Uint8Array(await r.arrayBuffer());
  const pedacos: Uint8Array[] = [];
  let n = 0;
  for (;;) {
    const { done, value } = await leitor.read();
    if (done) break;
    andou();
    pedacos.push(value);
    n += value.length;
  }
  const tudo = new Uint8Array(n);
  let em = 0;
  for (const p of pedacos) {
    tudo.set(p, em);
    em += p.length;
  }
  return tudo;
}

/**
 * O corpo de uma resposta que se repassa a outro (o processo principal do computador → a página), com o mesmo prazo por silêncio. O relógio só
 * anda enquanto se espera o servidor: quem lê devagar não faz o pedido vencer.
 */
export function corpoComPrazo(corpo: ReadableStream<Uint8Array>, abandonar: () => void, semResposta = SEM_RESPOSTA): ReadableStream<Uint8Array> {
  const leitor = corpo.getReader();
  return new ReadableStream<Uint8Array>({
    async pull(c) {
      let relogio: ReturnType<typeof setTimeout> | undefined;
      try {
        const venceu = new Promise<never>((_r, recusar) => (relogio = setTimeout(() => recusar(new PrazoVencido()), semResposta)));
        const { done, value } = await Promise.race([leitor.read(), venceu]);
        if (done) c.close();
        else c.enqueue(value);
      } catch (e) {
        abandonar();
        c.error(e);
      } finally {
        clearTimeout(relogio);
      }
    },
    async cancel(motivo) {
      abandonar();
      await leitor.cancel(motivo).catch(() => undefined);
    },
  });
}
