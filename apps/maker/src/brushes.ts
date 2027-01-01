// SPDX-License-Identifier: MPL-2.0

/**
 * Catálogo de pincéis (DEC-048). Cada pincel pinta uma camada das células da grade no nível ativo:
 * de longe as células são grandes (regiões inteiras), de perto são pequenas (detalhes). A pintura
 * vale para a célula e toda a descendência (§4); a mais fina vence.
 * `maxLevel` limita pincéis que só fazem sentido de perto (ex.: construções).
 * Pincel novo = uma entrada aqui + o desenho correspondente em `@ekfrase/maker-render` + a miniatura.
 */

import { BIOMES, type BiomeId } from '@ekfrase/maker-gen';
import { FLAT, NONE, type PaintEdit, type PaintProp, type ReliefEdit } from '@ekfrase/maker-render';
import { BIOME_KEYS } from './i18n';

/** Camada que o pincel pinta; `relief` vira elevação somável (montanha, colina). */
export type BrushLayer = PaintProp | 'relief';

export type BrushGroup = 'biome' | 'vegetation' | 'relief' | 'building';

export interface Brush {
  readonly id: string;
  readonly layer: BrushLayer;
  readonly value: string;
  /** Chave de tradução do nome. */
  readonly nameKey: string;
  /** A ferramenta em que o pincel aparece. */
  readonly group: BrushGroup;
  /** Nível mais grosso em que o pincel funciona (células maiores não fazem sentido). */
  readonly maxLevel?: number;
  /** A miniatura do botão, desenhada pelo próprio mapa (`tools/previa/pinceis.previa.ts`). */
  readonly img: string;
}

const IMAGENS = import.meta.glob<string>('./img/pinceis/*.png', { eager: true, import: 'default', query: '?url' });
const miniatura = (nome: string): string => IMAGENS[`./img/pinceis/${nome}.png`]!;

/** A miniatura de um bioma (também na legenda). */
export const miniaturaDoBioma = (b: BiomeId): string => miniatura(b);

export const BRUSHES: readonly Brush[] = Object.freeze([
  ...BIOMES.map((b): Brush => ({ id: `biome:${b}`, layer: 'biome', value: b, nameKey: BIOME_KEYS[b], group: 'biome', img: miniatura(b) })),
  { id: 'trees:broadleaf', layer: 'trees', value: 'broadleaf', nameKey: 'brush.broadleaf', group: 'vegetation', img: miniatura('broadleaf') },
  { id: 'trees:conifer', layer: 'trees', value: 'conifer', nameKey: 'brush.conifer', group: 'vegetation', img: miniatura('conifer') },
  { id: 'relief:mountain', layer: 'relief', value: 'mountain', nameKey: 'brush.mountain', group: 'relief', img: miniatura('mountain') },
  { id: 'relief:hill', layer: 'relief', value: 'hill', nameKey: 'brush.hill', group: 'relief', img: miniatura('hill') },
  { id: 'building:house', layer: 'building', value: 'house', nameKey: 'brush.house', group: 'building', maxLevel: 5, img: miniatura('house') },
]);

export function brushAvailable(b: Brush, level: number): boolean {
  return b.maxLevel === undefined || level <= b.maxLevel;
}

/** Valores válidos por camada (o documento aceita qualquer texto; o desenho só entende estes). */
const VALID: Readonly<Record<BrushLayer, readonly string[]>> = {
  biome: BIOMES,
  trees: ['broadleaf', 'conifer', NONE],
  building: ['house', NONE],
  relief: ['mountain', 'hill', FLAT],
};

/** Lê as camadas pintadas do documento no formato que o desenho entende. */
export function layersOf(editsOf: (prop: string) => { cell: { level: number; q: number; r: number }; value: unknown }[]): {
  paint: PaintEdit[];
  relief: ReliefEdit[];
} {
  const paint: PaintEdit[] = [];
  for (const prop of ['biome', 'trees', 'building'] as const) {
    for (const { cell: c, value } of editsOf(prop)) {
      if (typeof value === 'string' && VALID[prop].includes(value)) paint.push({ level: c.level, q: c.q, r: c.r, prop, value });
    }
  }
  const relief: ReliefEdit[] = [];
  for (const { cell: c, value } of editsOf('relief')) {
    if (typeof value === 'string' && VALID.relief.includes(value)) relief.push({ level: c.level, q: c.q, r: c.r, kind: value as ReliefEdit['kind'] });
  }
  return { paint, relief };
}
