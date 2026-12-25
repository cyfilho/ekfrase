// SPDX-License-Identifier: MPL-2.0
/**
 * O que a bateria comum faz direto no banco está no SQL do MariaDB. Aqui ele vira o do SQLite, só no que ela usa: `NOW()` e
 * `x ± INTERVAL n UNIDADE`. Função nova na bateria que o SQLite não tenha dá erro na hora, nunca um resultado calado.
 */
import { DatabaseSync } from 'node:sqlite';

export function paraSqlite(q: string): string {
  return q
    .replace(/(NOW\(\)|\b[a-z_]+(?:\.[a-z_]+)?)\s*([-+])\s*INTERVAL\s+(\d+)\s+(SECOND|MINUTE|HOUR|DAY)\b/g, (_, de: string, sinal: string, n: string, unidade: string) => {
      return `datetime(${de === 'NOW()' ? `'now'` : de}, '${sinal}${n} ${unidade.toLowerCase()}s')`;
    })
    .replace(/\bNOW\(\)/g, `datetime('now')`);
}

/** Uma consulta no arquivo do servidor, com ele ligado; responde como o `mysql -N` (colunas com tabulação). */
export function sqlNoServidor(arquivo: string, q: string): string {
  const db = new DatabaseSync(arquivo, { timeout: 5000 });
  try {
    const linhas = db.prepare(paraSqlite(q)).all();
    return linhas.map((l) => Object.values(l).map((v) => (v === null ? 'NULL' : String(v))).join('\t')).join('\n');
  } finally {
    db.close();
  }
}
