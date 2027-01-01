// SPDX-License-Identifier: MPL-2.0

/**
 * O que há num ponto do mundo, do jeito que o mapa o mostra: o terreno gerado mais o que foi pintado e apagado. A conta é a
 * do próprio desenho (`soloEm`, em `packages/maker-render/src/mundo.ts`).
 */
import type { Point } from '@ekfrase/maker-core';
import type { BiomeId, TerrainSample } from '@ekfrase/maker-gen';
import { soloEm, type EditIndex } from '@ekfrase/maker-render';

export interface Lugar {
  readonly biome: BiomeId;
  /** Altitude em metros; no mar, negativa. */
  readonly elevationM: number;
  readonly temperatureC: number;
  readonly moisture: number;
  /** Alguém pintou ou apagou terreno, mata, relevo ou casas aqui. */
  readonly pintado: boolean;
}

export function noLugar(s: TerrainSample, edits: EditIndex | null, p: Point, level: number): Lugar {
  const o = soloEm(s, edits && edits.size > 0 ? edits.forBox(p.x, p.y, p.x, p.y, level) : null, p);
  return { biome: o.biome, elevationM: o.e, temperatureC: o.tmp, moisture: o.moist, pintado: o.pintado };
}
