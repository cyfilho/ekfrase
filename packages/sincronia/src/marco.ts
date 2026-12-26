// SPDX-License-Identifier: MPL-2.0

/**
 * O MARCO DA SAÍDA (X13-6; `docs/protocolo/membros/README.md` §8): até onde ia a cadeia de cada aparelho de quem saiu do
 * espaço ou ficou de fora de um capítulo fechado. Quem saiu ainda tem as chaves das épocas de antes e poderia escrever numa
 * delas para sempre: o que passa do marco é recusado, venha por onde vier.
 *
 * O marco é uma tabela que o dono ou um administrador assina na lista de membros (a ação `marco`). Cada linha é
 * `[documento, aparelho, seq, prova]`, e o que não está na tabela vale zero. O documento vai pelo resumo dele
 * (`docNoMarco`): a lista inteira chega a todo membro, e o nome de um documento de capítulo fechado diria de que capítulo é.
 */
import { enderecoValido, paraBase64url } from '@ekfrase/identidade';
import { sha256 } from '@noble/hashes/sha2.js';
import { utf8ToBytes } from '@noble/hashes/utils.js';
import { provaDe, type TipoDeEnvelope } from './envelope.ts';

/** O maior número de linhas de um marco e o maior `seq` numa delas (o mesmo teto do transporte). */
export const LINHAS_NO_MARCO = 8192;
export const SEQ_NO_MARCO = 2 ** 24;
/** A entrada `marco` pode ser maior do que as outras (`ENTRADA_BYTES`). */
export const ENTRADA_COM_MARCO_BYTES = 1024 * 1024;

export type LinhaDoMarco = readonly [doc: string, aparelho: string, seq: number, prova: string];

/** Até onde vale a cadeia de um aparelho num documento. `seq` 0 = nada dela vale. */
export interface Limite {
  readonly seq: number;
  /** A prova (`provaDe`) do envelope `seq`; '' com `seq` 0. */
  readonly prova: string;
}

/** O marco pronto para consultar: `<documento>:<aparelho>` → até onde. */
export type TabelaDoMarco = ReadonlyMap<string, Limite>;

const DOC_NO_MARCO = /^[A-Za-z0-9_-]{22}$/;
const PROVA = /^[0-9a-f]{16}$/;
const NADA: Limite = { seq: 0, prova: '' };

/** Um documento dentro do marco: base64url dos 16 primeiros bytes de `SHA-256("ekfrase-marco:" + espaço + ":" + doc)`. */
export const docNoMarco = (espaco: string, doc: string): string => paraBase64url(sha256(utf8ToBytes(`ekfrase-marco:${espaco}:${doc}`)).subarray(0, 16));

const chave = (doc: string, aparelho: string): string => `${doc}:${aparelho}`;

/** As linhas de um marco, se a forma confere (em ordem, sem repetir); senão `null`. */
export function lerMarco(x: unknown): readonly LinhaDoMarco[] | null {
  if (!Array.isArray(x) || x.length > LINHAS_NO_MARCO) return null;
  let antes = '';
  for (const l of x as unknown[]) {
    if (!Array.isArray(l) || l.length !== 4) return null;
    const [doc, aparelho, seq, prova] = l as unknown[];
    if (typeof doc !== 'string' || !DOC_NO_MARCO.test(doc) || typeof aparelho !== 'string' || !enderecoValido(aparelho)) return null;
    if (typeof seq !== 'number' || !Number.isSafeInteger(seq) || seq < 1 || seq > SEQ_NO_MARCO || typeof prova !== 'string' || !PROVA.test(prova)) return null;
    const k = chave(doc, aparelho);
    if (k <= antes) return null;
    antes = k;
  }
  return x as unknown as readonly LinhaDoMarco[];
}

/** A cadeia de um aparelho num documento: o último envelope dela que se conhece. */
export interface FimDeCadeia {
  readonly doc: string;
  readonly aparelho: string;
  readonly seq: number;
  readonly id: string;
}

/**
 * Em ordem, e no máximo `LINHAS_NO_MARCO`: ficam as cadeias mais longas. Quem enchesse o espaço de documentos antes de sair não
 * impede que o marco dele seja assinado.
 */
function emOrdem(linhas: ReadonlyMap<string, LinhaDoMarco>): LinhaDoMarco[] {
  let l = [...linhas];
  if (l.length > LINHAS_NO_MARCO) l = l.sort(([a, x], [b, y]) => y[2] - x[2] || (a < b ? -1 : 1)).slice(0, LINHAS_NO_MARCO);
  return l.sort(([a], [b]) => (a < b ? -1 : 1)).map(([, x]) => x);
}

/** As linhas de um marco a partir das cadeias (se uma vem duas vezes, vale a que vai mais longe). */
export function montarMarco(espaco: string, cadeias: Iterable<FimDeCadeia>): LinhaDoMarco[] {
  const linhas = new Map<string, LinhaDoMarco>();
  for (const c of cadeias) {
    // o que passa do teto não cabe numa linha: fica de fora, e com isso não vale
    if (c.seq < 1 || c.seq > SEQ_NO_MARCO) continue;
    const doc = docNoMarco(espaco, c.doc);
    const k = chave(doc, c.aparelho);
    if ((linhas.get(k)?.[2] ?? 0) < c.seq) linhas.set(k, [doc, c.aparelho, c.seq, provaDe(c.id)]);
  }
  return emOrdem(linhas);
}

/** Junta dois marcos linha a linha, com o que vai mais longe. */
export function juntarMarcos(a: readonly LinhaDoMarco[], b: readonly LinhaDoMarco[]): LinhaDoMarco[] {
  const linhas = new Map<string, LinhaDoMarco>();
  for (const l of [...a, ...b]) {
    const k = chave(l[0], l[1]);
    if ((linhas.get(k)?.[2] ?? 0) < l[2]) linhas.set(k, l);
  }
  return emOrdem(linhas);
}

export const tabelaDoMarco = (linhas: readonly LinhaDoMarco[]): TabelaDoMarco => new Map(linhas.map(([doc, aparelho, seq, prova]) => [chave(doc, aparelho), { seq, prova }]));

export const limiteNoMarco = (t: TabelaDoMarco, espaco: string, doc: string, aparelho: string): Limite => t.get(chave(docNoMarco(espaco, doc), aparelho)) ?? NADA;

/**
 * O envelope passa do limite? Passa o de `seq` maior, o que diz ser o último e não é aquele, e toda presença (ela é de agora, e
 * a pessoa já não está).
 */
export const passaDoLimite = (l: Limite, e: { readonly tipo: TipoDeEnvelope; readonly seq: number; readonly id: string }): boolean =>
  e.tipo === 'presenca' || e.seq > l.seq || (e.seq === l.seq && provaDe(e.id) !== l.prova);
