// SPDX-License-Identifier: MPL-2.0

/**
 * OS RECADOS entre o app e o Servidor Ekfrase, dentro do fio cifrado (`docs/protocolo/transporte/README.md` §5.11): o
 * primeiro byte é o tipo, e o resto é JSON em UTF-8. Os pedidos e as respostas têm os mesmos corpos do HTTP (§5), e o
 * resto é o que o HTTP não faz: o servidor falar primeiro. Um tipo que não se conhece é ignorado, dos dois lados.
 */
import { concatBytes, utf8ToBytes } from '@noble/hashes/utils.js';

export type MetodoDoPedido = 'GET' | 'POST';

export type Recado =
  /** app → servidor. `n` volta na resposta; `rota` leva a busca (`docs/mudancas?espaco=…`). */
  | { readonly tipo: 'pedido'; readonly n: number; readonly metodo: MetodoDoPedido; readonly rota: string; readonly corpo?: unknown }
  /** servidor → app: o status e o corpo que o HTTP daria (`{ok: true, …}` ou `{ok: false, erro}`). */
  | { readonly tipo: 'resposta'; readonly n: number; readonly status: number; readonly corpo: Readonly<Record<string, unknown>> }
  /** app → servidor: a lista inteira dos espaços de que este fio quer aviso (a de antes deixa de valer). */
  | { readonly tipo: 'ouvir'; readonly espacos: readonly string[] }
  /** servidor → app: há o que ler em `docs/mudancas`. */
  | { readonly tipo: 'mudou'; readonly espaco: string }
  /** servidor → app: um aviso de presença que acabou de chegar (o envelope, em base64url). */
  | { readonly tipo: 'presenca'; readonly espaco: string; readonly b: string }
  /** servidor → app: a lista de membros do espaço mudou (também para quem acabou de sair dela). */
  | { readonly tipo: 'lista'; readonly espaco: string };

const NUMERO: Readonly<Record<Recado['tipo'], number>> = { pedido: 1, resposta: 2, ouvir: 3, mudou: 4, presenca: 5, lista: 6 };
const ESPACO = /^[A-Za-z0-9_-]{1,64}$/;
/** Quantos espaços um fio ouve. */
export const ESPACOS_OUVIDOS = 1000;

export function escreverRecado({ tipo, ...resto }: Recado): Uint8Array {
  return concatBytes(new Uint8Array([NUMERO[tipo]]), utf8ToBytes(JSON.stringify(resto)));
}

const ehObjeto = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x);
const ehNumero = (x: unknown): x is number => typeof x === 'number' && Number.isSafeInteger(x) && x >= 0;
const ehEspaco = (x: unknown): x is string => typeof x === 'string' && ESPACO.test(x);

/** O recado de fora; `null` = estragado, ou de um tipo que este lado não conhece. */
export function lerRecado(bytes: Uint8Array): Recado | null {
  let j: unknown;
  try {
    j = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes.subarray(1)));
  } catch {
    return null;
  }
  if (!ehObjeto(j)) return null;
  const { n, metodo, rota, corpo, status, espacos, espaco, b } = j;
  switch (bytes[0]) {
    case NUMERO.pedido:
      return ehNumero(n) && (metodo === 'GET' || metodo === 'POST') && typeof rota === 'string' ? { tipo: 'pedido', n, metodo, rota, ...(corpo === undefined ? {} : { corpo }) } : null;
    case NUMERO.resposta:
      return ehNumero(n) && ehNumero(status) && ehObjeto(corpo) ? { tipo: 'resposta', n, status, corpo } : null;
    case NUMERO.ouvir:
      return Array.isArray(espacos) && espacos.length <= ESPACOS_OUVIDOS && espacos.every(ehEspaco) ? { tipo: 'ouvir', espacos } : null;
    case NUMERO.mudou:
      return ehEspaco(espaco) ? { tipo: 'mudou', espaco } : null;
    case NUMERO.presenca:
      return ehEspaco(espaco) && typeof b === 'string' ? { tipo: 'presenca', espaco, b } : null;
    case NUMERO.lista:
      return ehEspaco(espaco) ? { tipo: 'lista', espaco } : null;
    default:
      return null;
  }
}
