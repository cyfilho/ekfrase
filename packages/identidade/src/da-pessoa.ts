// SPDX-License-Identifier: MPL-2.0

/**
 * O QUE É SÓ DA PESSOA (X6; especificação §14): o que todos os aparelhos dela têm de achar sozinhos, sem combinar nada
 * por servidor nenhum, e que ninguém de fora consegue refazer. Sai das GERAÇÕES DA CHAVE DE CAIXA (§9), que todo
 * aparelho da pessoa guarda (e o kit refaz):
 *
 * - **o documento-índice de um app** (ex.: a lista dos mundos do Maker, com as chaves deles): o id, o sal do espaço e
 *   as chaves por época saem da geração. Assim o aparelho novo acha a lista na nuvem sem perguntar a ninguém;
 * - **a chave de um documento só da pessoa**, por época: a época `e` usa a geração `e + 1`. Revogar um aparelho faz
 *   nascer a geração seguinte (§9), e com ela a época seguinte: o aparelho revogado não lê o que vier depois.
 *
 * `HKDF-SHA256(ikm = segredo da geração, sal = utf8("ekfrase/da-pessoa/v1"), info = utf8(<uso> + ":" + <nome>), n)`.
 * O segredo da geração é o de um X25519 (a caixa); o `sal` e o `info` separam os usos.
 */
import { hkdf } from '@noble/hashes/hkdf.js';
import { sha256 } from '@noble/hashes/sha2.js';
import { bytesToHex } from '@noble/hashes/utils.js';
import { paraBase64url, utf8ToBytes } from './bytes.ts';
import { chaveDeDocumento, Chaveiro } from './documento.ts';
import { GERACAO_MAXIMA } from './geracoes.ts';

const SAL = utf8ToBytes('ekfrase/da-pessoa/v1');
const NOME = /^[a-z0-9][a-z0-9.-]{0,63}$/;

function derivar(segredo: Uint8Array, uso: string, nome: string, n: number): Uint8Array {
  if (segredo.length !== 32) throw new RangeError('o segredo de uma geração tem 32 bytes');
  if (!NOME.test(nome) && uso !== 'chave') throw new RangeError(`nome inválido: "${nome}"`);
  return hkdf(sha256, segredo, SAL, utf8ToBytes(`${uso}:${nome}`), n);
}

/** Os 16 bytes como um UUID versão 4 (a forma dos ids sorteados dos documentos: o servidor não os distingue). */
function comoUuid(b: Uint8Array): string {
  const x = Uint8Array.from(b.subarray(0, 16));
  x[6] = ((x[6] as number) & 0x0f) | 0x40;
  x[8] = ((x[8] as number) & 0x3f) | 0x80;
  const h = bytesToHex(x);
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

/**
 * O índice de um app (`nome` = o id do app, `maker`): o id do documento e o sal do espaço dele, tirados da geração 1
 * (que todo aparelho da pessoa tem e que nunca muda). O nome do espaço é o `nomeDoEspaco(pessoa, sal)` do transporte.
 */
export function indiceDaPessoa(geracao1: Uint8Array, nome: string): { readonly doc: string; readonly sal: string } {
  return { doc: comoUuid(derivar(geracao1, 'indice', nome, 16)), sal: paraBase64url(derivar(geracao1, 'espaco', nome, 16)) };
}

/** A chave de um documento só da pessoa na época `epoca`, com o segredo da geração `epoca + 1`. */
export function chaveDaPessoa(segredoDaGeracao: Uint8Array, doc: string, epoca: number) {
  if (!Number.isSafeInteger(epoca) || epoca < 0 || epoca >= GERACAO_MAXIMA) throw new RangeError(`época inválida: ${epoca}`);
  return chaveDeDocumento(doc, epoca, derivar(segredoDaGeracao, 'chave', doc, 32));
}

/**
 * AS ÉPOCAS DE UM DOCUMENTO COMPARTILHADO (X6b; especificação §14.1). Quando o dono tira alguém (ou revoga um aparelho
 * dele), nasce uma época nova com número `≥ 2²⁰`: `época = g × 2²⁰ + k`, em que `g` é a geração da chave de caixa do
 * dono que faz a chave dela e `k` conta as épocas nascidas na mesma geração. A chave é
 * `derivar(segredo da geração g, "chave", doc + ":" + época, 32)`: todo aparelho do dono a refaz sozinho, e dois aparelhos
 * dele que abrem a mesma época ao mesmo tempo chegam à mesma chave. As épocas abaixo de 2²⁰ são as do §14 (época = g − 1).
 */
export const EPOCAS_POR_GERACAO = 2 ** 20;
/** A maior geração que ainda faz época compartilhada (a época cabe em 4 bytes). */
export const GERACAO_MAXIMA_COMPARTILHADA = 4095;

/** A geração do dono que faz a chave da época (`null` = época inválida). */
export function geracaoDaEpoca(epoca: number): number | null {
  if (!Number.isSafeInteger(epoca) || epoca < 0 || epoca > 0xffffffff) return null;
  if (epoca < EPOCAS_POR_GERACAO) return epoca + 1 <= GERACAO_MAXIMA ? epoca + 1 : null;
  const g = Math.floor(epoca / EPOCAS_POR_GERACAO);
  return g <= GERACAO_MAXIMA_COMPARTILHADA ? g : null;
}

/** A chave do dono para a época, com o segredo da geração dela (`geracaoDaEpoca`). */
export function chaveDoDono(segredoDaGeracao: Uint8Array, doc: string, epoca: number) {
  const g = geracaoDaEpoca(epoca);
  if (g === null) throw new RangeError(`época inválida: ${epoca}`);
  if (epoca < EPOCAS_POR_GERACAO) return chaveDaPessoa(segredoDaGeracao, doc, epoca);
  return chaveDeDocumento(doc, epoca, derivar(segredoDaGeracao, 'chave', `${doc}:${epoca}`, 32));
}

/**
 * O número da época que nasce depois de `atual`, feita com a geração `g` (a mais nova do aparelho):
 * `max(g × 2²⁰, atual + 1)`. `null` quando esse número precisaria de uma geração que o aparelho ainda não tem (outro
 * aparelho do dono já abriu uma época numa geração mais nova) ou passaria do teto.
 */
export function epocaSeguinte(atual: number, g: number): number | null {
  if (!Number.isSafeInteger(g) || g < 1 || g > GERACAO_MAXIMA_COMPARTILHADA) return null;
  const e = Math.max(g * EPOCAS_POR_GERACAO, atual + 1);
  return geracaoDaEpoca(e) === g ? e : null;
}

/**
 * O chaveiro de um documento só da pessoa, com uma época para cada geração que este aparelho tem (a atual é a da geração
 * mais nova). Sem geração nenhuma, vazio (o documento abre e não manda nada: `sem-chave`).
 */
export function chaveiroDaPessoa(doc: string, geracoes: ReadonlyMap<number, Uint8Array>): Chaveiro {
  const c = new Chaveiro(doc);
  for (const [g, segredo] of geracoes) if (Number.isSafeInteger(g) && g >= 1 && g <= GERACAO_MAXIMA && segredo.length === 32) c.guardar(chaveDaPessoa(segredo, doc, g - 1));
  return c;
}
