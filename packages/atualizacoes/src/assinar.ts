// SPDX-License-Identifier: MPL-2.0

/**
 * ASSINAR no formato minisign (o "pré-hash", `ED`), sem o programa minisign: o que o CI faz com `minisign -S`,
 * feito com o `crypto` do Node. Usado pelo `scripts/publicar-local.ts` para assinar o manifesto do site (XP).
 * A chave secreta NUNCA entra no Git: o arquivo fica em `~/.ekfrase-dev/` (e no segredo do CI do público).
 *
 * Só a chave secreta sem senha (a de `minisign -G -W`, a que o CI usa): 2 bytes "Ed", 2 do kdf (zero = sem
 * senha), 2 "B2", 32 de sal, 8 + 8 dos limites do kdf, e então 8 do id + 64 da chave + 32 da soma BLAKE2b-256.
 */
import { createPrivateKey, createPublicKey, sign } from 'node:crypto';
import { hashesDeBytes } from './minisign.ts';

export interface ChaveSecreta {
  /** Os 8 bytes do id, como vão no arquivo. */
  idBytes: Buffer;
  /** O id em texto (hexadecimal, como o minisign mostra). */
  id: string;
  assinar(dados: Uint8Array): Buffer;
}

export function lerChaveSecreta(texto: string): ChaveSecreta {
  const l = texto
    .split(/\r?\n/)
    .map((x) => x.trim())
    .filter((x) => x && !x.startsWith('untrusted comment:'));
  const b = Buffer.from(l[0] ?? '', 'base64');
  if (b.length !== 158 || b.subarray(0, 2).toString('latin1') !== 'Ed' || b.subarray(4, 6).toString('latin1') !== 'B2') throw new Error('chave secreta minisign inválida');
  if (b.readUInt16BE(2) !== 0) throw new Error('a chave secreta tem senha: use uma sem senha (minisign -G -W), como a do CI');
  const idBytes = b.subarray(54, 62);
  const sk = b.subarray(62, 126);
  // A soma BLAKE2b-256 do fim (b[126..158]) muda de uma versão do minisign para outra; a conferência que vale é a
  // de baixo: a metade pública da chave tem de sair da semente (quem usa ainda confere contra a chave pública esperada).
  // só a semente (PKCS#8): com a metade pública junto (JWK com `x`), o Node do Linux recusa a chave estragada com a
  // mensagem dele antes da nossa conferência logo abaixo
  const chave = createPrivateKey({
    key: Buffer.concat([Buffer.from('302e020100300506032b657004220420', 'hex'), sk.subarray(0, 32)]),
    format: 'der',
    type: 'pkcs8',
  });
  const publica = Buffer.from(createPublicKey(chave).export({ format: 'jwk' }).x ?? '', 'base64url');
  if (!publica.equals(sk.subarray(32))) throw new Error('chave secreta minisign corrompida');
  return {
    idBytes: Buffer.from(idBytes),
    id: Buffer.from(idBytes).reverse().toString('hex').toUpperCase(),
    assinar: (dados) => sign(null, dados, chave),
  };
}

/** A assinatura (o texto do `.minisig`) de `dados`, com o comentário de confiança (uma linha só). */
export function assinarMinisign(chave: ChaveSecreta, dados: Uint8Array, comentario: string): string {
  if (/[\r\n]/.test(comentario)) throw new Error('o comentário de confiança é uma linha só');
  const sig = chave.assinar(hashesDeBytes(dados).blake2b);
  const global = chave.assinar(Buffer.concat([sig, Buffer.from(comentario, 'utf8')]));
  return [
    `untrusted comment: signature from minisign secret key ${chave.id}`,
    Buffer.concat([Buffer.from('ED', 'latin1'), chave.idBytes, sig]).toString('base64'),
    `trusted comment: ${comentario}`,
    global.toString('base64'),
    '',
  ].join('\n');
}
