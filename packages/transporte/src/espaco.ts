// SPDX-License-Identifier: MPL-2.0

/**
 * O NOME DO ESPAÇO preso à pessoa (especificação §5.1; R2e M1). O nome anda em claro (no pacote, no par), e quem o visse
 * podia criá-lo antes na ponte, com outra conta: aquele espaço nunca mais sincronizava pela nuvem. Agora o nome vem da
 * pessoa e de um sal sorteado:
 *
 *   nome = b64u(SHA-256("ekfrase-espaco" ‖ os 16 bytes do endereço da pessoa ‖ os 16 bytes do sal))   (43 letras)
 *
 * O primeiro envio leva o `sal`, e a ponte refaz a conta com a pessoa da conta (senão, `espaco-alheio`). O app guarda o
 * sal junto com o nome do espaço: sem ele, um espaço que ainda não nasceu no servidor não nasce.
 */
import { doBase64url, paraBase64url } from '@ekfrase/identidade';
import { sha256 } from '@noble/hashes/sha2.js';
import { concatBytes, hexToBytes, randomBytes, utf8ToBytes } from '@noble/hashes/utils.js';

/** Um espaço: o nome e o sal que o fez. */
export interface Espaco {
  readonly nome: string;
  readonly sal: string;
}

const ROTULO = utf8ToBytes('ekfrase-espaco');
const ENDERECO = /^[0-9a-f]{32}$/;

/** O nome do espaço da `pessoa` (o endereço, 32 letras hex) com o `sal` (16 bytes em base64url). Errado: `null`. */
export function nomeDoEspaco(pessoa: string, sal: string): string | null {
  if (!ENDERECO.test(pessoa)) return null;
  const s = salValido(sal) ? doBase64url(sal) : null;
  if (!s) return null;
  return paraBase64url(sha256(concatBytes(ROTULO, hexToBytes(pessoa), s)));
}

/** Um espaço novo da pessoa (o sal sorteado). */
export function novoEspaco(pessoa: string): Espaco {
  const sal = paraBase64url(randomBytes(16));
  const nome = nomeDoEspaco(pessoa, sal);
  if (!nome) throw new RangeError('endereço de pessoa inválido');
  return { nome, sal };
}

/** O nome bate com a pessoa e o sal? */
export function espacoDaPessoa(pessoa: string, e: Espaco): boolean {
  return nomeDoEspaco(pessoa, e.sal) === e.nome;
}

function salValido(sal: unknown): sal is string {
  return typeof sal === 'string' && /^[A-Za-z0-9_-]{22}$/.test(sal);
}
