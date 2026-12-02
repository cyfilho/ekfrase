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
 * O chaveiro de um documento só da pessoa, com uma época para cada geração que este aparelho tem (a atual é a da geração
 * mais nova). Sem geração nenhuma, vazio (o documento abre e não manda nada: `sem-chave`).
 */
export function chaveiroDaPessoa(doc: string, geracoes: ReadonlyMap<number, Uint8Array>): Chaveiro {
  const c = new Chaveiro(doc);
  for (const [g, segredo] of geracoes) if (Number.isSafeInteger(g) && g >= 1 && g <= GERACAO_MAXIMA && segredo.length === 32) c.guardar(chaveDaPessoa(segredo, doc, g - 1));
  return c;
}
