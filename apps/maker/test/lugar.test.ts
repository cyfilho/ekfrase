// SPDX-License-Identifier: MPL-2.0

import { cellAt, cellCenter, cellKey, parent, type Cell } from '@ekfrase/maker-core';
import type { TerrainSample } from '@ekfrase/maker-gen';
import { EditIndex } from '@ekfrase/maker-render';
import { describe, expect, it } from 'vitest';
import { dentroDaBorracha } from '../src/borracha';
import { caminhoDoIcone } from '../src/icones';
import { noLugar } from '../src/lugar';

const terra: TerrainSample = { elevationM: 120, temperatureC: 18, moisture: 0.5, water: false, biome: 'plain' };
const mar: TerrainSample = { elevationM: -400, temperatureC: 18, moisture: 0.5, water: true, biome: 'ocean' };
const p = { x: 1000, y: -2000 };
const aqui = (level: number): Cell => cellAt(level, p);
const camada = (c: Cell, prop: 'biome' | 'trees', value: string) => new EditIndex([{ level: c.level, q: c.q, r: c.r, prop, value }], [], 1);

describe('o que há num lugar', () => {
  it('sem pintura, é o terreno gerado', () => {
    expect(noLugar(terra, null, p, 3)).toEqual({ biome: 'plain', elevationM: 120, temperatureC: 18, moisture: 0.5, pintado: false });
    expect(noLugar(mar, null, p, 3).elevationM).toBe(-400);
  });

  it('terra pintada no mar ergue o chão, e água na terra o afunda, como no desenho', () => {
    expect(noLugar(mar, camada(aqui(6), 'biome', 'desert'), p, 3)).toMatchObject({ biome: 'desert', elevationM: 3, pintado: true });
    expect(noLugar(terra, camada(aqui(6), 'biome', 'ocean'), p, 3)).toMatchObject({ biome: 'ocean', elevationM: -25, pintado: true });
  });

  it('a montanha pintada soma na altitude e, no mar, vira ilha', () => {
    const c = aqui(9);
    const indice = new EditIndex([], [{ level: c.level, q: c.q, r: c.r, kind: 'mountain' }], 1);
    const centro = cellCenter(c);
    expect(noLugar(terra, indice, centro, 5).elevationM).toBeGreaterThan(1500);
    expect(noLugar(mar, indice, centro, 5)).toMatchObject({ biome: 'plain', pintado: true });
  });

  it('pintura longe dali não conta', () => {
    expect(noLugar(terra, camada(cellAt(4, { x: 900_000, y: 0 }), 'biome', 'ocean'), p, 3).pintado).toBe(false);
  });
});

describe('a borracha', () => {
  const fina = aqui(2);
  const media = parent(parent(fina));
  const grossa = parent(media);
  const fora = cellAt(4, { x: 900_000, y: 0 });
  const todas = [fina, media, grossa, fora].map((cell) => ({ cell, prop: 'biome' as const }));

  it('apaga a célula e a pintura mais fina dentro dela, e deixa a mais grossa e a de fora', () => {
    const saem = dentroDaBorracha(todas, new Set([cellKey(media)]), media.level);
    expect(saem.map((e) => cellKey(e.cell)).sort()).toEqual([cellKey(fina), cellKey(media)].sort());
  });

  it('sem passar por lugar nenhum, não apaga nada', () => {
    expect(dentroDaBorracha(todas, new Set(), 4)).toEqual([]);
  });
});

it('o ícone vira um caminho com uma faixa por sequência de pixels', () => {
  expect(caminhoDoIcone('menos')).toBe('M1 5h10v1h-10zM1 6h10v1h-10z');
  expect(caminhoDoIcone('nao-existe')).toBe('');
});
