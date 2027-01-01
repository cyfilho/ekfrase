// SPDX-License-Identifier: MPL-2.0

/**
 * O que a borracha e os pincéis gravam (DEC-067).
 *
 * A borracha apaga o que se vê, pintado ou sorteado: tira a pintura de cada célula por onde passou e das mais finas dentro
 * dela e, para esconder o que o gerador fez, grava o apagado no lugar (`trees: none`, `building: none`, `relief: flat`; a terra
 * vira mar). "Mapa original" é o contrário: tira a pintura e os apagados, e o sorteado volta.
 */
import { cellKey, parent, type Cell } from '@ekfrase/maker-core';
import type { Command } from '@ekfrase/maker-doc';
import { FLAT, NONE } from '@ekfrase/maker-render';
import type { BrushLayer } from './brushes';

/** O que a borracha apaga. */
export type Alvo = 'all' | 'trees' | 'relief' | 'building' | 'land' | 'original';

export interface Pintura<P extends string> {
  readonly cell: Cell;
  readonly prop: P;
}

/** O que se lê do documento (o `DocStore` serve). */
export interface Edicoes {
  editsOf(prop: string): { readonly cell: Cell; readonly value: unknown }[];
  getEdit(c: Cell, prop: string): unknown;
  effectiveEdit(c: Cell, prop: string): { readonly value: unknown; readonly from: Cell } | undefined;
}

const CAMADAS: readonly BrushLayer[] = ['biome', 'relief', 'trees', 'building'];
/** As camadas que cada escolha mexe. */
export const CAMADAS_DO_ALVO: Readonly<Record<Alvo, readonly BrushLayer[]>> = {
  all: ['relief', 'trees', 'building'],
  trees: ['trees'],
  relief: ['relief'],
  building: ['building'],
  land: CAMADAS,
  original: CAMADAS,
};

/** As pinturas de `todas` que ficam nas células `passou` (chaves de `cellKey`, todas do nível `level`). */
export function dentroDaBorracha<T extends { readonly cell: Cell }>(todas: Iterable<T>, passou: ReadonlySet<string>, level: number): T[] {
  const saem: T[] = [];
  for (const e of todas) {
    if (e.cell.level > level) continue;
    let c = e.cell;
    while (c.level < level) c = parent(c);
    if (passou.has(cellKey(c))) saem.push(e);
  }
  return saem;
}

const por = (cell: Cell, prop: BrushLayer, value: string): Command => ({ type: 'edit.set', cell, prop, value });
const tirar = (cell: Cell, prop: BrushLayer): Command => ({ type: 'edit.clear', cell, prop });

/** O que a borracha grava ao passar pelas células `novas` (do nível `level`). Vazio = não havia nada para apagar. */
export function comandosDaBorracha(doc: Edicoes, novas: readonly Cell[], level: number, alvo: Alvo): Command[] {
  const passou = new Set(novas.map(cellKey));
  const out: Command[] = [];
  const dentro = (prop: BrushLayer) => dentroDaBorracha(doc.editsOf(prop), passou, level);
  /** Grava `value` em cada célula e limpa o que havia de mais fino; o que já está assim fica quieto. */
  const cobrir = (prop: BrushLayer, value: string, precisa: (c: Cell) => boolean = () => true): void => {
    for (const e of dentro(prop)) if (e.cell.level < level || (e.value !== value && !precisa(e.cell))) out.push(tirar(e.cell, prop));
    for (const c of novas) if (precisa(c) && doc.getEdit(c, prop) !== value) out.push(por(c, prop, value));
  };
  /** Há, feita de mais longe, uma pintura desta camada que ainda aparece aqui? */
  const deMaisLonge = (c: Cell, prop: BrushLayer): boolean => {
    const e = c.level < 16 ? doc.effectiveEdit(parent(c), prop) : undefined;
    return e !== undefined && e.value !== NONE;
  };

  if (alvo === 'original') {
    for (const prop of CAMADAS) for (const e of dentro(prop)) out.push(tirar(e.cell, prop));
    return out;
  }
  if (alvo === 'land') {
    for (const prop of ['relief', 'trees', 'building'] as const) for (const e of dentro(prop)) out.push(tirar(e.cell, prop));
    cobrir('biome', 'ocean');
    return out;
  }
  if (alvo === 'all' || alvo === 'trees') {
    cobrir('trees', NONE);
    // um terreno pintado mais fino que a borracha mostraria a mata dele: o apagado vai também em cada um
    for (const e of dentro('biome')) if (e.cell.level < level) out.push(por(e.cell, 'trees', NONE));
  }
  if (alvo === 'all' || alvo === 'relief') cobrir('relief', FLAT);
  // o sorteio não faz casas: só há o que apagar onde alguém pintou
  if (alvo === 'all' || alvo === 'building') cobrir('building', NONE, (c) => deMaisLonge(c, 'building'));
  return out;
}

/**
 * O que um pincel grava nas células `novas`: a pintura e, onde a borracha passou antes, o fim do apagado. O último gesto
 * vale: um terreno pintado cobre também os mais finos que estavam dentro da célula.
 */
export function comandosDoPincel(doc: Edicoes, novas: readonly Cell[], level: number, layer: BrushLayer, value: string): Command[] {
  const passou = new Set(novas.map(cellKey));
  const out: Command[] = [];
  const dentro = (prop: BrushLayer) => dentroDaBorracha(doc.editsOf(prop), passou, level);
  for (const c of novas) {
    if (doc.getEdit(c, layer) !== value) out.push(por(c, layer, value));
    // erguer um monte onde o mar foi pintado (ou a terra, apagada) traz a terra junto
    if (layer === 'relief' && doc.effectiveEdit(c, 'biome')?.value === 'ocean') out.push(por(c, 'biome', 'plain'));
  }
  if (layer === 'biome') {
    for (const e of dentro('biome')) if (e.cell.level < level) out.push(tirar(e.cell, 'biome'));
    for (const e of dentro('trees')) if (e.value === NONE) out.push(tirar(e.cell, 'trees'));
  } else {
    const apagado = layer === 'relief' ? FLAT : NONE;
    for (const e of dentro(layer)) if (e.cell.level < level && e.value === apagado) out.push(tirar(e.cell, layer));
    if (layer === 'relief') for (const e of dentro('biome')) if (e.cell.level < level && e.value === 'ocean') out.push(tirar(e.cell, 'biome'));
  }
  return out;
}
