// SPDX-License-Identifier: MPL-2.0

/**
 * O que a borracha apaga. Ela passa pelas células do tamanho que o zoom mostra: apaga a pintura de cada uma e toda a
 * pintura mais fina que está dentro dela. A feita de mais longe (células maiores) não sai em parte: a pessoa afasta o mapa.
 */
import { cellKey, parent, type Cell } from '@ekfrase/maker-core';

export interface Pintura<P extends string> {
  readonly cell: Cell;
  readonly prop: P;
}

/** As pinturas de `todas` que ficam nas células `passou` (chaves de `cellKey`, todas do nível `level`). */
export function dentroDaBorracha<P extends string>(todas: Iterable<Pintura<P>>, passou: ReadonlySet<string>, level: number): Pintura<P>[] {
  const saem: Pintura<P>[] = [];
  for (const e of todas) {
    if (e.cell.level > level) continue;
    let c = e.cell;
    while (c.level < level) c = parent(c);
    if (passou.has(cellKey(c))) saem.push(e);
  }
  return saem;
}
