// SPDX-License-Identifier: MPL-2.0

/**
 * O `BancoSQL` do `@ekfrase/sincronia` (`armazem-sql.ts`) sobre o banco cifrado do computador (`banco.ts`): é o que deixa
 * os documentos do núcleo (X7-3: as notas do Notas) morarem no mesmo SQLCipher dos textos, num arquivo por pessoa. Uma
 * conexão, uma transação por vez (as outras esperam na fila); dentro de uma, `executar` e `consultar` são dela. Parte do
 * Motor: não sabe nada do Writer.
 */
import type { BancoSQL, LinhaSQL, ValorSQL } from '@ekfrase/sincronia';
import type { Banco } from './banco.ts';

/** O `better-sqlite3` quer `Buffer` (um `Uint8Array` comum vira texto). */
const conv = (p: readonly ValorSQL[]) => p.map((v) => (v instanceof Uint8Array && !Buffer.isBuffer(v) ? Buffer.from(v.buffer, v.byteOffset, v.byteLength) : v));

/** O que volta do banco: os `Buffer` viram `Uint8Array` simples (atravessam o IPC sem surpresa). */
function linha(l: Record<string, unknown>): LinhaSQL {
  const saida: Record<string, ValorSQL> = {};
  for (const [k, v] of Object.entries(l)) saida[k] = Buffer.isBuffer(v) ? new Uint8Array(v) : typeof v === 'bigint' ? Number(v) : (v as ValorSQL);
  return saida;
}

export function bancoSQL(db: Banco): BancoSQL {
  let fila: Promise<unknown> = Promise.resolve();
  return {
    executar: async (sql, p = []) => void db.prepare(sql).run(...conv(p)),
    consultar: async (sql, p = []) => (db.prepare(sql).all(...conv(p)) as Array<Record<string, unknown>>).map(linha),
    transacao: <T>(f: () => Promise<T>) => {
      const vez = fila.then(async () => {
        db.exec('BEGIN IMMEDIATE');
        try {
          const r = await f();
          db.exec('COMMIT');
          return r;
        } catch (e) {
          if (db.inTransaction) db.exec('ROLLBACK');
          throw e;
        }
      });
      fila = vez.catch(() => undefined);
      return vez;
    },
  };
}
