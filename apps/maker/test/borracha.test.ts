// SPDX-License-Identifier: MPL-2.0

import { cellAt, cellCenter, children, parent, type Cell } from '@ekfrase/maker-core';
import { DocStore, type Command } from '@ekfrase/maker-doc';
import { basic_1_0_0, type TerrainSample } from '@ekfrase/maker-gen';
import { EditIndex, TILE_SIZE, renderTile, soloEm, type TileStyle } from '@ekfrase/maker-render';
import { describe, expect, it } from 'vitest';
import { comandosDaBorracha, comandosDoPincel, type Alvo } from '../src/borracha';
import { layersOf, type BrushLayer } from '../src/brushes';
import { blankWorld } from '../src/document';

const mata: TerrainSample = { elevationM: 120, temperatureC: 18, moisture: 0.6, water: false, biome: 'forest' };
const serra: TerrainSample = { elevationM: 3200, temperatureC: -6, moisture: 0.4, water: false, biome: 'tundra' };
const mar: TerrainSample = { elevationM: -700, temperatureC: 18, moisture: 0.5, water: true, biome: 'ocean' };

const media = cellAt(6, { x: 1000, y: -2000 });
const fina = children(children(media)[0]!)[0]!;
const grossa = parent(parent(media));

/** Um mundo de teste: os gestos vão pelo documento de verdade e a leitura é a do desenho. */
function mundo() {
  const doc = DocStore.create(blankWorld('teste'));
  const aplicar = (cs: Command[]) => doc.applyAll(cs);
  return {
    doc,
    pincel: (c: Cell, layer: BrushLayer, value: string) => aplicar(comandosDoPincel(doc, [c], c.level, layer, value)),
    borracha: (c: Cell, alvo: Alvo) => aplicar(comandosDaBorracha(doc, [c], c.level, alvo)),
    em: (c: Cell, s: TerrainSample) => {
      const l = layersOf((prop) => doc.editsOf(prop));
      const p = cellCenter(c);
      return soloEm(s, new EditIndex(l.paint, l.relief, 1).forBox(p.x, p.y, p.x, p.y, 0), p);
    },
  };
}

describe('a borracha no que foi sorteado (DEC-067)', () => {
  it('derruba a mata e deixa o campo', () => {
    const m = mundo();
    m.borracha(media, 'trees');
    expect(m.em(media, mata)).toMatchObject({ biome: 'plain', trees: 'none', e: 120, pintado: true });
    expect(m.em(fina, mata).biome).toBe('plain');
  });

  it('aplaina a montanha, e o frio dela vai junto', () => {
    const m = mundo();
    m.borracha(media, 'relief');
    const s = m.em(media, serra);
    expect(s.e).toBeLessThan(200);
    expect(s.tmp).toBeGreaterThan(10);
    expect(s.biome).toBe('plain');
    expect(m.em(media, mar).e).toBe(-700); // no mar não há o que aplainar
  });

  it('a terra vira mar, com o que havia em cima', () => {
    const m = mundo();
    m.pincel(fina, 'building', 'house');
    m.pincel(fina, 'relief', 'mountain');
    m.borracha(media, 'land');
    expect(m.em(fina, mata)).toMatchObject({ biome: 'ocean', building: false });
    expect(m.doc.editCount()).toBe(1);
  });

  it('"Voltar ao original" desfaz o pintado e o apagado', () => {
    const m = mundo();
    for (const alvo of ['all', 'land'] as const) m.borracha(media, alvo);
    m.pincel(fina, 'biome', 'desert');
    m.borracha(media, 'original');
    expect(m.doc.editCount()).toBe(0);
    expect(m.em(media, mata)).toMatchObject({ biome: 'forest', pintado: false });
  });

  it('apaga também o que foi pintado de mais longe e de mais perto', () => {
    const m = mundo();
    m.pincel(grossa, 'trees', 'conifer');
    m.pincel(grossa, 'building', 'house');
    m.pincel(fina, 'biome', 'forest');
    m.pincel(grossa, 'relief', 'mountain');
    m.borracha(media, 'all');
    expect(m.em(media, mata)).toMatchObject({ trees: 'none', building: false });
    expect(m.em(fina, mata)).toMatchObject({ biome: 'plain', trees: 'none' });
    expect(m.em(media, mata).e).toBeLessThan(200);
    // fora da borracha, a pintura grossa continua
    expect(m.em(children(grossa)[3]!, mata)).toMatchObject({ trees: 'conifer', building: true });
  });

  it('sem casas pintadas, apagar casas não grava nada', () => {
    const m = mundo();
    m.borracha(media, 'building');
    expect(m.doc.editCount()).toBe(0);
  });
});

describe('pintar por cima do apagado', () => {
  it.each([['mais perto', fina], ['no mesmo tamanho', media], ['mais longe', grossa]] as const)('%s, o último gesto vale', (_n, c) => {
    const m = mundo();
    m.borracha(media, 'trees');
    m.pincel(c, 'biome', 'forest');
    expect(m.em(fina, mata)).toMatchObject({ biome: 'forest', trees: null });

    const n = mundo();
    n.borracha(media, 'land');
    n.pincel(c, 'biome', 'desert');
    expect(n.em(c === fina ? fina : media, mata).biome).toBe('desert');

    const r = mundo();
    r.borracha(media, 'relief');
    r.pincel(c, 'relief', 'mountain');
    expect(r.em(c, mata).e).toBeGreaterThan(80); // só aplainado, seriam 62 m
  });

  it('um monte no mar que a borracha fez traz a terra junto', () => {
    const m = mundo();
    m.borracha(media, 'land');
    m.pincel(media, 'relief', 'mountain');
    expect(m.em(media, mata).biome).not.toBe('ocean');
  });
});

describe('o desenho do apagado', () => {
  const sampler = basic_1_0_0.create({ seed: 'alpes', extentKm: { ns: 1200, ew: 1600 }, s0M: 1, params: {} });
  it.each(['map', 'satellite'] as TileStyle[])('visão %s: muda, e os ladrilhos vizinhos continuam sem emenda', (style) => {
    const z = 9;
    const S = TILE_SIZE;
    const tx = -3;
    const ty = 0;
    const centro = { x: (2 * tx + 1) * S * 2 ** z, y: (2 * ty + 0.5) * S * 2 ** z };
    const doc = DocStore.create(blankWorld('teste'));
    const c = cellAt(11, centro);
    doc.applyAll(comandosDaBorracha(doc, [c], c.level, 'all'));
    const l = layersOf((prop) => doc.editsOf(prop));
    const base = { sampler, s0M: 1, z, style, edits: new EditIndex(l.paint, l.relief, 1) };
    const esq = renderTile({ ...base, tx: 2 * tx, ty: 2 * ty });
    const dir = renderTile({ ...base, tx: 2 * tx + 1, ty: 2 * ty });
    const juntos = renderTile({ ...base, tx, ty, size: 2 * S });
    for (let y = 0; y < S; y++) {
      expect(juntos.subarray(y * 2 * S * 4, (y * 2 * S + S) * 4)).toEqual(esq.subarray(y * S * 4, (y + 1) * S * 4));
      expect(juntos.subarray((y * 2 * S + S) * 4, (y + 1) * 2 * S * 4)).toEqual(dir.subarray(y * S * 4, (y + 1) * S * 4));
    }
    expect(renderTile({ ...base, edits: null, tx: 2 * tx, ty: 2 * ty })).not.toEqual(esq);
  });
});
