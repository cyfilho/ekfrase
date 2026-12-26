// SPDX-License-Identifier: AGPL-3.0-or-later

/**
 * O banco: um arquivo SQLite, pelo `node:sqlite` (sem módulo nativo para instalar). Um processo só escreve nele. As
 * consultas são síncronas de propósito: uma rota roda inteira sem outra no meio, e por isso conferir e gravar na mesma
 * rota não corre risco de corrida.
 */
import { chmodSync, mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { DatabaseSync, type SQLInputValue, type SQLOutputValue, type StatementSync } from 'node:sqlite';
import { MIGRACOES } from './migracoes.ts';

export type Linha = Readonly<Record<string, SQLOutputValue>>;

/** As datas saem como na ponte, no horário de Brasília: é assim que o app as lê. */
export const DE_BRASILIA = (coluna: string): string => `datetime(${coluna}, '-3 hours') AS ${coluna}`;

/** O arquivo foi gravado por um servidor mais novo: abrir com este poderia estragar os dados. */
export class BancoMaisNovo extends Error {
  constructor(doArquivo: number, conhecida: number) {
    super(`o banco é da versão ${doArquivo} e este servidor conhece até a ${conhecida}`);
    this.name = 'BancoMaisNovo';
  }
}

export class Banco {
  private readonly db: DatabaseSync;
  private readonly preparadas = new Map<string, StatementSync>();

  constructor(arquivo: string, migracoes: readonly string[] = MIGRACOES) {
    mkdirSync(dirname(arquivo), { recursive: true, mode: 0o700 });
    this.db = new DatabaseSync(arquivo);
    try {
      chmodSync(arquivo, 0o600); // só quem roda o servidor lê (no Windows, vale a permissão da pasta)
      this.db.exec('PRAGMA busy_timeout = 5000; PRAGMA journal_mode = WAL; PRAGMA synchronous = FULL; PRAGMA foreign_keys = ON;');
      this.migrar(migracoes);
    } catch (e) {
      this.db.close();
      throw e;
    }
  }

  /** Aplica os passos que faltam, cada um inteiro ou nada. */
  private migrar(migracoes: readonly string[]): void {
    const feitas = Number(this.linha('PRAGMA user_version')?.['user_version'] ?? 0);
    if (feitas > migracoes.length) throw new BancoMaisNovo(feitas, migracoes.length);
    for (let n = feitas; n < migracoes.length; n++) {
      this.transacao(() => this.db.exec(`${migracoes[n]!}\nPRAGMA user_version = ${n + 1};`));
    }
  }

  private preparar(sql: string): StatementSync {
    let s = this.preparadas.get(sql);
    if (!s) this.preparadas.set(sql, (s = this.db.prepare(sql)));
    return s;
  }

  /** Grava; devolve quantas linhas mudaram e o último id. Os valores entram sempre por `?`. */
  executar(sql: string, ...p: SQLInputValue[]): { readonly mudou: number; readonly id: number } {
    const r = this.preparar(sql).run(...p);
    return { mudou: Number(r.changes), id: Number(r.lastInsertRowid) };
  }

  linha(sql: string, ...p: SQLInputValue[]): Linha | null {
    return this.preparar(sql).get(...p) ?? null;
  }

  linhas(sql: string, ...p: SQLInputValue[]): Linha[] {
    return this.preparar(sql).all(...p);
  }

  /** A primeira coluna da primeira linha, ou `null`. */
  valor(sql: string, ...p: SQLInputValue[]): SQLOutputValue {
    const l = this.linha(sql, ...p);
    return l ? (Object.values(l)[0] ?? null) : null;
  }

  get emTransacao(): boolean {
    return this.db.isTransaction;
  }

  /** Tudo ou nada. Dentro de outra, desfaz só a sua parte (um `SAVEPOINT`). */
  transacao<T>(fazer: () => T): T {
    const dentro = this.db.isTransaction;
    this.db.exec(dentro ? 'SAVEPOINT parte' : 'BEGIN IMMEDIATE');
    try {
      const r = fazer();
      this.db.exec(dentro ? 'RELEASE parte' : 'COMMIT');
      return r;
    } catch (e) {
      // (um erro grave, como o disco cheio, já desfez a transação inteira)
      if (this.db.isTransaction) this.db.exec(dentro ? 'ROLLBACK TO parte; RELEASE parte' : 'ROLLBACK');
      throw e;
    }
  }

  /**
   * A transação do que vale segundos (a presença): entra sem esperar o disco. Numa queda de luz ela se perde, e o resto do banco
   * continua inteiro. Ao vivo são até 5 por segundo de cada pessoa, e a espera de cada uma pararia o servidor.
   */
  transacaoPassageira<T>(fazer: () => T): T {
    if (this.db.isTransaction) return this.transacao(fazer);
    this.db.exec('PRAGMA synchronous = NORMAL');
    try {
      return this.transacao(fazer);
    } finally {
      this.db.exec('PRAGMA synchronous = FULL');
    }
  }

  fechar(): void {
    this.preparadas.clear();
    this.db.close();
  }
}
