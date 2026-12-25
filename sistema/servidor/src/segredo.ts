// SPDX-License-Identifier: AGPL-3.0-or-later

/** Os segredos deste servidor: o que ele sorteia para si, e como guarda a chave de entrar de cada conta. */
import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import type { Banco } from './banco.ts';

export const sha256 = (t: string): string => createHash('sha256').update(t).digest('hex');
export const sortear = (bytes: number): string => randomBytes(bytes).toString('hex');

/** Compara sem que o tempo diga onde os textos diferem. */
export const mesmoTexto = (a: string, b: string): boolean => timingSafeEqual(createHash('sha256').update(a).digest(), createHash('sha256').update(b).digest());

/**
 * A chave de entrar já é a saída do Argon2id no aparelho, com 32 bytes: um SHA-256 com sal basta aqui. Quem roubasse o
 * banco testaria senhas pelo cofre, que está ao lado e custa um Argon2id por tentativa.
 */
export function guardarEntrar(entrar: string): string {
  const sal = sortear(16);
  return `s1$${sal}$${sha256(`${sal}|${entrar}`)}`;
}

/** O que se compara quando a conta não existe: o tempo é o mesmo, e nenhuma chave confere. */
export const ENTRAR_DE_NINGUEM = `s1$${'0'.repeat(32)}$${'0'.repeat(64)}`;

export function conferirEntrar(entrar: string, guardado: string): boolean {
  const [versao, sal, hash] = guardado.split('$');
  return versao === 's1' && sal !== undefined && hash !== undefined && mesmoTexto(sha256(`${sal}|${entrar}`), hash);
}

/** Um valor deste servidor (tabela `id_servidor`), sorteado na primeira vez. */
export function doServidor(b: Banco, nome: string, sortearValor: () => string): string {
  b.executar('INSERT OR IGNORE INTO id_servidor (nome, valor) VALUES (?, ?)', nome, sortearValor());
  return String(b.valor('SELECT valor FROM id_servidor WHERE nome = ?', nome));
}

/** O sal falso de um e-mail sem conta: sempre o mesmo, tirado do e-mail com um segredo do servidor. */
export function salFalso(b: Banco, email: string): Uint8Array {
  const segredo = doServidor(b, 'parametros', () => sortear(32));
  return new Uint8Array(createHmac('sha256', segredo).update(`sal|${email}`).digest().subarray(0, 16));
}
