// SPDX-License-Identifier: AGPL-3.0-or-later

/**
 * O marco da saída (`docs/protocolo/membros/` §8; o mesmo do `ponte/src/Marco.php`): até onde ia a cadeia de cada aparelho de quem
 * saiu do espaço ou perdeu um capítulo fechado. Quem decide o que passa dele é o `@ekfrase/sincronia`. Aqui fica o que é do banco:
 * dizer a quem assina um marco o que este servidor tem a mais, e tirar o que passa do marco que vale.
 */
import { contaNoMarco, docNoMarco, faltaMarco, limiteDe, LINHAS_NO_MARCO, provaDe, SEQ_NO_MARCO, type EstadoDosMembros, type LinhaDoMarco } from '@ekfrase/sincronia';
import type { Banco } from './banco.ts';
import type { Ciclo } from './ciclo.ts';

interface Cadeia {
  readonly doc: string;
  readonly aparelho: string;
  readonly pessoa: string;
  /** O maior `seq` até o teto de uma linha do marco; 0 = todos passam dele. */
  readonly seq: number;
}

/** As cadeias do espaço, de aparelhos que este servidor sabe de quem são. */
function cadeias(b: Banco, espaco: number): Cadeia[] {
  const linhas = b.linhas(
    `SELECT t.doc, t.aparelho, a.pessoa, MAX(CASE WHEN t.aseq <= ${SEQ_NO_MARCO} THEN t.aseq ELSE 0 END) AS seq
       FROM (SELECT doc, aparelho, aseq FROM doc_envelopes WHERE espaco_id = ?1 UNION ALL SELECT doc, aparelho, aseq FROM doc_bases WHERE espaco_id = ?1) t
       JOIN id_aparelhos a ON a.endereco = t.aparelho GROUP BY t.doc, t.aparelho, a.pessoa`,
    espaco,
  );
  return linhas.map((l) => ({ doc: String(l['doc']), aparelho: String(l['aparelho']), pessoa: String(l['pessoa']), seq: Number(l['seq']) }));
}

/**
 * O que este servidor tem além de um marco novo, nas cadeias que ele conta (`estado` é o da lista antes dele). Quem o assinou ainda
 * não viu isso, e assinado assim o marco apagaria o que a pessoa escreveu antes de sair. Um marco que já leva o máximo de linhas
 * entra como está, senão quem enchesse o espaço antes de sair impediria para sempre que fosse assinado.
 */
export function faltaNoMarco(b: Banco, espaco: number, estado: EstadoDosMembros, marco: readonly LinhaDoMarco[]): LinhaDoMarco[] {
  if (marco.length >= LINHAS_NO_MARCO) return [];
  const falta = faltaMarco(estado);
  const tem = new Map(marco.map(([doc, aparelho, seq]) => [`${doc}:${aparelho}`, seq]));
  const mais = new Map<string, LinhaDoMarco>();
  for (const c of cadeias(b, espaco)) {
    if (c.seq === 0 || !contaNoMarco(estado, falta, c.pessoa, c.doc)) continue;
    const doc = docNoMarco(estado.espaco, c.doc);
    const chave = `${doc}:${c.aparelho}`;
    if (c.seq <= (tem.get(chave) ?? 0)) continue;
    const id = b.valor(
      `SELECT id FROM doc_envelopes WHERE espaco_id = ?1 AND doc = ?2 AND aparelho = ?3 AND aseq = ?4
       UNION SELECT id FROM doc_bases WHERE espaco_id = ?1 AND doc = ?2 AND aparelho = ?3 AND aseq = ?4 LIMIT 1`,
      espaco,
      c.doc,
      c.aparelho,
      c.seq,
    );
    mais.set(chave, [doc, c.aparelho, c.seq, provaDe(String(id))]);
  }
  const linhas = [...mais];
  if (linhas.length > LINHAS_NO_MARCO) linhas.sort(([a, x], [c, y]) => y[2] - x[2] || (a < c ? -1 : 1)).length = LINHAS_NO_MARCO;
  return linhas.sort(([a], [c]) => (a < c ? -1 : 1)).map(([, l]) => l);
}

/** Tira do servidor o que passa dos marcos que valem na lista (`estado`). Devolve os documentos em que algo saiu. */
export function tirarOQuePassa(b: Banco, espaco: number, estado: EstadoDosMembros, ciclo: Ciclo): string[] {
  const docs = new Set<string>();
  for (const c of cadeias(b, espaco)) {
    const limite = limiteDe(estado, c.pessoa, c.aparelho, c.doc);
    if (limite && ciclo.tirarAlem(c.doc, c.aparelho, limite)) docs.add(c.doc);
  }
  return [...docs];
}
