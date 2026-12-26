// SPDX-License-Identifier: MPL-2.0
/**
 * O que a bateria comum faz direto no banco está no SQL do MariaDB. Aqui ele vira o do SQLite, só no que ela usa: `NOW()`,
 * `x ± INTERVAL n UNIDADE`, `LPAD(n, 4, '0')`, `REPEAT('A', n)` e as tabelas de números (`seq_1_to_100`). Função nova na bateria que o SQLite não tenha dá erro na hora, nunca um resultado calado.
 */
import { DatabaseSync } from 'node:sqlite';

export function paraSqlite(q: string): string {
  return q
    .replace(/(NOW\(\)|\b[a-z_]+(?:\.[a-z_]+)?)\s*([-+])\s*INTERVAL\s+(\d+)\s+(SECOND|MINUTE|HOUR|DAY)\b/g, (_, de: string, sinal: string, n: string, unidade: string) => {
      return `datetime(${de === 'NOW()' ? `'now'` : de}, '${sinal}${n} ${unidade.toLowerCase()}s')`;
    })
    .replace(/\bNOW\(\)/g, `datetime('now')`)
    .replace(/\bLPAD\(([\w.]+), (\d+), '0'\)/g, `printf('%0$2d', $1)`)
    .replace(/\bREPEAT\('(\w)', (\d+)\)/g, `printf('%.$2c', '$1')`)
    .replace(/\bseq_(\d+)_to_(\d+)\b/g, '(WITH RECURSIVE n(seq) AS (SELECT $1 UNION ALL SELECT seq + 1 FROM n WHERE seq < $2) SELECT seq FROM n)');
}

/** Uma consulta no arquivo do servidor, com ele ligado; responde como o `mysql -N` (colunas com tabulação). */
export function sqlNoServidor(arquivo: string, q: string): string {
  if (/;\s*\S/.test(q)) throw new Error(`um comando por vez (o SQLite só faria o primeiro): ${q}`);
  const db = new DatabaseSync(arquivo, { timeout: 5000 });
  try {
    const linhas = db.prepare(paraSqlite(q)).all();
    return linhas.map((l) => Object.values(l).map((v) => (v === null ? 'NULL' : String(v))).join('\t')).join('\n');
  } finally {
    db.close();
  }
}
