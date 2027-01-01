// SPDX-License-Identifier: MPL-2.0

/** O mundo vazio (`ocean@1.0.0`): só mar, e bit a bit igual para sempre. NUNCA atualizar os números gravados. */
import { describe, expect, it } from 'vitest';
import { EMPTY_GENERATOR, findGenerator, ocean_1_0_0 } from '../src';

const mundo = (seed: string) => ocean_1_0_0.create({ seed, extentKm: { ns: 1200, ew: 1600 }, s0M: 1, params: {} });

describe('o mundo vazio', () => {
  it('é mar em todo lugar e em todo nível, sem raso que pareça terra', () => {
    for (const seed of ['ekfrase', 'alpes', 'x']) {
      const s = mundo(seed);
      for (let i = 0; i < 1500; i++) {
        const a = s.sample({ x: ((i * 7919) % 1600) * 1000 - 800000, y: ((i * 104729) % 1200) * 1000 - 600000 }, i % 17);
        expect(a.water && a.biome === 'ocean').toBe(true);
        expect(a.elevationM).toBeLessThanOrEqual(-300);
        expect(a.elevationM).toBeGreaterThanOrEqual(-1400);
      }
    }
  });

  it('está registrado e é o do botão', () => {
    expect(findGenerator('org.ekfrase.generator.ocean', '1.0.0')).toBe(EMPTY_GENERATOR);
  });

  it('reproduz exatamente os valores gravados', () => {
    const s = mundo('ekfrase');
    expect([[0, 0, 0], [123456.5, -98765.25, 5], [610000, -330000, 10]].map(([x, y, l]) => s.sample({ x: x!, y: y! }, l!))).toMatchInlineSnapshot(`
      [
        {
          "biome": "ocean",
          "elevationM": -588.9329861577634,
          "moisture": 0.49296752821353024,
          "temperatureC": 17.126526515560478,
          "water": true,
        },
        {
          "biome": "ocean",
          "elevationM": -592.8763540311693,
          "moisture": 0.23896014428227716,
          "temperatureC": 15.806253877371212,
          "water": true,
        },
        {
          "biome": "ocean",
          "elevationM": -719.1626096603264,
          "moisture": 0.012740495239758537,
          "temperatureC": 12.895918142281808,
          "water": true,
        },
      ]
    `);
  });
});
