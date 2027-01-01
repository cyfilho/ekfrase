// SPDX-License-Identifier: MPL-2.0

/**
 * O chão num ponto: o terreno gerado mais o que a pessoa pintou e apagou. É a única conta disso: as duas visões e o
 * "O que há aqui" do editor leem daqui, para o mapa e as palavras nunca discordarem.
 */

import type { Point } from '@ekfrase/maker-core';
import type { BiomeId, TerrainSample } from '@ekfrase/maker-gen';
import type { BoxLookup, TreeKind } from './edits';

export interface Solo {
  biome: BiomeId;
  /** Altitude em metros; no mar, negativa. */
  e: number;
  tmp: number;
  moist: number;
  /** Cristas e ravinas a mais, do relevo pintado (m). */
  rugged: number;
  /** Mata pintada; `none` = a mata foi apagada. */
  trees: TreeKind | 'none' | null;
  building: boolean;
  /** A pessoa pintou ou apagou algo aqui. */
  pintado: boolean;
}

/** O relevo apagado vira terra baixa: as ondulações continuam, rasas (4500 m viram uns 190). */
const baixa = (e: number): number => (e <= 60 ? e : 60 + (e - 60) * 0.03);

export function soloEm(s: TerrainSample, box: Pick<BoxLookup, 'paint' | 'relief'> | null, p: Point): Solo {
  const o: Solo = { biome: s.biome, e: s.elevationM, tmp: s.temperatureC, moist: s.moisture, rugged: 0, trees: null, building: false, pintado: false };
  if (box?.relief) {
    const r = box.relief(p);
    if (r.flat > 0 && o.e > 0) {
      o.pintado = true;
      const e = o.e + (baixa(o.e) - o.e) * r.flat;
      o.tmp += (6.5 * (o.e - e)) / 1000; // sem a montanha, sem o frio dela
      o.e = e;
      if (o.biome === 'tundra' && o.tmp >= -2) o.biome = 'plain';
    }
    if (r.h > 0) {
      o.pintado = true;
      o.e += r.h;
      o.rugged = r.rugged;
      if (o.biome === 'ocean' && o.e > 2) o.biome = o.tmp < -2 ? 'tundra' : 'plain'; // montanha no mar = ilha
    }
  }
  const t = box?.paint?.(p);
  if (t) {
    o.pintado = true;
    if (t.biome) {
      o.biome = t.biome;
      // Pintar terra no mar ergue o chão; pintar água na terra abre um lago.
      o.e = t.biome === 'ocean' ? Math.min(o.e, -25) : Math.max(o.e, 3);
    }
    if (t.trees) o.trees = t.trees;
    if (t.building) o.building = true;
  }
  if (o.trees === 'none' && o.biome === 'forest') o.biome = 'plain'; // a mata apagada deixa o campo
  o.e = o.biome === 'ocean' ? Math.min(o.e, -0.5) : Math.max(o.e, 0.5);
  return o;
}
