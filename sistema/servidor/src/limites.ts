// SPDX-License-Identifier: AGPL-3.0-or-later

/**
 * Os limites de tentativa. Cada um tem uma chave que é um SHA-256 (o banco não guarda o e-mail nem o IP de quem errou) e
 * uma janela que anda: ninguém fica bloqueado de vez.
 */
import type { Banco } from './banco.ts';
import { Recusa } from './http.ts';
import { sha256 } from './segredo.ts';

export interface Limite {
  readonly chave: string;
  readonly maximo: number;
  readonly minutos: number;
}

/** Os mesmos números da ponte. */
export const limiteDeEntrar = (email: string, ip: string): Limite => ({ chave: sha256(`${email}|${ip}`), maximo: 6, minutos: 15 });
export const limiteDaConta = (email: string): Limite => ({ chave: sha256(`entrar-conta|${email}`), maximo: 20, minutos: 60 });
/** Na ponte são 5 contas por hora. Aqui quem cria já tem o código, e uma turma inteira pode usar o mesmo computador. */
export const limiteDeCriar = (ip: string): Limite => ({ chave: sha256(`criar|${ip}`), maximo: 40, minutos: 60 });
export const limiteDoCodigo = (ip: string): Limite => ({ chave: sha256(`codigo|${ip}`), maximo: 10, minutos: 60 });
export const limiteDaSenhaAtual = (conta: number): Limite => ({ chave: sha256(`conta|${conta}`), maximo: 6, minutos: 15 });
/** Conta cada pedido, certo ou errado: ninguém usa o servidor para encher caixas de e-mail. */
export const limiteDeEsqueci = (ip: string): Limite => ({ chave: sha256(`esqueci|${ip}`), maximo: 6, minutos: 15 });
export const limiteDosLinks = (ip: string): Limite => ({ chave: sha256(`cadastro|${ip}`), maximo: 20, minutos: 15 });
/** O kit tem 128 bits e ninguém o adivinha; o limite é para não fazer do servidor um lugar de testar e-mails. */
export const limiteDoKit = (ip: string): Limite => ({ chave: sha256(`kit|${ip}`), maximo: 10, minutos: 15 });

/** Trazer uma lista de membros inteira faz o servidor conferir muitas assinaturas. */
export const limiteDaLista = (conta: number): Limite => ({ chave: sha256(`lista|${conta}`), maximo: 30, minutos: 60 });

/** Cada chegada ao balcão da rede faz o servidor conferir assinaturas. */
export const limiteDaRede = (ip: string): Limite => ({ chave: sha256(`rede|${ip}`), maximo: 600, minutos: 60 });

export function exigirLimite(b: Banco, l: Limite): void {
  const n = Number(b.valor(`SELECT COUNT(*) FROM tentativas_entrada WHERE chave = ? AND em > datetime('now', ?)`, l.chave, `-${l.minutos} minutes`));
  if (n >= l.maximo) throw new Recusa('bloqueado', 429, { minutos: l.minutos });
}

export function anotar(b: Banco, ...limites: readonly Limite[]): void {
  b.executar(`DELETE FROM tentativas_entrada WHERE em < datetime('now', '-1 day')`);
  for (const l of limites) b.executar(`INSERT INTO tentativas_entrada (chave, em) VALUES (?, datetime('now'))`, l.chave);
}

export function esquecerTentativas(b: Banco, ...limites: readonly Limite[]): void {
  for (const l of limites) b.executar('DELETE FROM tentativas_entrada WHERE chave = ?', l.chave);
}
