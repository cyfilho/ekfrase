// SPDX-License-Identifier: MPL-2.0

/**
 * Gerador `org.ekfrase.generator.ocean@1.0.0`: o mundo vazio, só com oceano (DEC-067). Tudo o que tem terra vem da
 * pintura da pessoa. O clima (a temperatura pela latitude e a umidade) é o do `basic@1.0.0`, sem o frio da altitude,
 * para a neve e os pinheiros continuarem fazendo sentido no que ela desenhar.
 *
 * CONGELADO (porta aberta 3, DEC-010), como o basic: mundo salvo depende dele bit a bit. Mudança = versão nova ao lado.
 */

import type { Cell, Point } from '@ekfrase/maker-core';
import { cellCenter } from '@ekfrase/maker-core';
import { basic_1_0_0 } from './basic-1.0.0';
import type { TerrainGenerator, TerrainSample, WorldInput, WorldSampler } from './types';

const ID = 'org.ekfrase.generator.ocean';
const VERSION = '1.0.0';

function create(world: WorldInput): WorldSampler {
  const clima = basic_1_0_0.create({ ...world, params: {} });
  const sample = (p: Point, level: number): TerrainSample => {
    const s = clima.sample(p, level);
    const alto = s.elevationM > 0 ? s.elevationM : 0;
    const fundo = s.elevationM < 0 ? -s.elevationM : 0;
    // de 300 a 1400 m de fundo, contínuo: mais raso onde o basic teria terra alta
    const elevationM = -(600 + fundo * 0.2 - alto * (300 / 4500));
    return { elevationM, temperatureC: s.temperatureC + (6.5 * alto) / 1000, moisture: s.moisture, water: true, biome: 'ocean' };
  };
  return { generator: `${ID}@${VERSION}`, sample, sampleCell: (c: Cell) => sample(cellCenter(c, world.s0M), c.level) };
}

export const ocean_1_0_0: TerrainGenerator = Object.freeze({
  id: ID,
  version: VERSION,
  biomes: Object.freeze(['ocean'] as const),
  defaults: Object.freeze({}),
  create,
});
