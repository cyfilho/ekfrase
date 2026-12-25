// SPDX-License-Identifier: AGPL-3.0-or-later

/**
 * O código do servidor (DEC-P101): só cria conta quem o tem. Quem cuida do servidor o recebe, passa a quem quiser e pode
 * trocar; as contas que já existem não mudam. O alfabeto não tem letra que se confunda (I, L, O, 0, 1).
 */
import { randomInt } from 'node:crypto';
import type { Banco } from './banco.ts';
import { doServidor, mesmoTexto } from './segredo.ts';

const ALFABETO = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const TAMANHO = 8;

const sortearCodigo = (): string => Array.from({ length: TAMANHO }, () => ALFABETO[randomInt(ALFABETO.length)]!).join('');

/** Como a pessoa digitou ("kq7m 3xpa", "KQ7M-3XPA") vira "KQ7M3XPA". */
export const normalizarCodigo = (t: string): string => t.toUpperCase().replace(/[^A-Z0-9]/g, '');

const guardado = (b: Banco): string => doServidor(b, 'codigo', sortearCodigo);
const mostrar = (c: string): string => `${c.slice(0, 4)}-${c.slice(4)}`;

/** O código para mostrar e passar adiante: dois blocos ("KQ7M-3XPA"). */
export const codigoDoServidor = (b: Banco): string => mostrar(guardado(b));

/** Sorteia outro: o de antes deixa de criar contas na hora. */
export function trocarCodigo(b: Banco): string {
  const novo = sortearCodigo();
  b.executar(`INSERT INTO id_servidor (nome, valor) VALUES ('codigo', ?) ON CONFLICT (nome) DO UPDATE SET valor = excluded.valor`, novo);
  return mostrar(novo);
}

export const conferirCodigo = (b: Banco, digitado: string): boolean => mesmoTexto(normalizarCodigo(digitado), guardado(b));
