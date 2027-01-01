// SPDX-License-Identifier: MPL-2.0

/**
 * O que há num ponto do mundo, do jeito que o mapa o mostra: o terreno gerado mais o que foi pintado. As contas são as
 * mesmas do desenho (`node` em `packages/maker-render/src/pixel.ts`): relevo soma, terra pintada no mar ergue o chão e
 * água pintada na terra o afunda.
 */
import type { Point } from '@ekfrase/maker-core';
import type { BiomeId, TerrainSample } from '@ekfrase/maker-gen';
import type { EditIndex } from '@ekfrase/maker-render';

export interface Lugar {
  readonly biome: BiomeId;
  /** Altitude em metros; no mar, negativa. */
  readonly elevationM: number;
  readonly temperatureC: number;
  readonly moisture: number;
  /** Alguém pintou terreno, mata, relevo ou casas aqui. */
  readonly pintado: boolean;
}

export function noLugar(s: TerrainSample, edits: EditIndex | null, p: Point, level: number): Lugar {
  const caixa = edits && edits.size > 0 ? edits.forBox(p.x, p.y, p.x, p.y, level) : null;
  let biome = s.biome;
  let e = s.elevationM;
  let pintado = false;
  const altura = caixa?.relief?.(p).h ?? 0;
  if (altura > 0) {
    pintado = true;
    e += altura;
    if (biome === 'ocean' && e > 2) biome = s.temperatureC < -2 ? 'tundra' : 'plain';
  }
  const tinta = caixa?.paint?.(p) ?? null;
  if (tinta) {
    pintado = true;
    if (tinta.biome) {
      biome = tinta.biome;
      e = biome === 'ocean' ? Math.min(e, -25) : Math.max(e, 3);
    }
  }
  e = biome === 'ocean' ? Math.min(e, -0.5) : Math.max(e, 0.5);
  return { biome, elevationM: e, temperatureC: s.temperatureC, moisture: s.moisture, pintado };
}
