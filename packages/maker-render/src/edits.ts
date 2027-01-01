// SPDX-License-Identifier: MPL-2.0

/**
 * Camadas pintadas à mão com os pincéis (DEC-048).
 *
 * Pintura (bioma, árvores, construções): uma edição na célula de nível L vale para toda a
 * descendência (§4). O pixel pertence à célula se o seu ancestral naquele nível for ela — o pai
 * "de verdade", de contorno irregular —, e a edição mais fina vence a do ancestral.
 *
 * Relevo (montanha, colina): cada célula pintada vira uma elevação suave centrada nela, com altura
 * proporcional ao tamanho da célula. As elevações se SOMAM:
 * com raio de 1,25 × o espaçamento do nível, células vizinhas formam uma cordilheira contínua; um bloco de quatro ou mais soma no meio e vira
 * uma montanha maior. Pintar de longe faz serras de quilômetros; de perto, morros de dezenas de metros.
 *
 * Apagar o que o gerador fez (DEC-067) também é uma edição: `trees: none`, `building: none` e o relevo `flat`, que
 * aplaina com a mesma borda suave das elevações. Um aplainado vale contra o gerado e contra as elevações de células
 * maiores que a dele; as do mesmo tamanho ou menores, pintadas por cima, continuam de pé.
 */

import { MAX_LEVEL, cellAt, cellCenter, cellKey, parent, spacing, type Cell, type Point } from '@ekfrase/maker-core';
import type { BiomeId } from '@ekfrase/maker-gen';

export type PaintProp = 'biome' | 'trees' | 'building';
export type TreeKind = 'broadleaf' | 'conifer';
export type ReliefKind = 'mountain' | 'hill';
/** O valor de `trees` e `building` que apaga. */
export const NONE = 'none';
/** O valor de `relief` que aplaina. */
export const FLAT = 'flat';

export interface PaintEdit {
  readonly level: number;
  readonly q: number;
  readonly r: number;
  readonly prop: PaintProp;
  readonly value: string;
}

export interface ReliefEdit {
  readonly level: number;
  readonly q: number;
  readonly r: number;
  readonly kind: ReliefKind | typeof FLAT;
}

export interface Painted {
  biome?: BiomeId;
  trees?: TreeKind | typeof NONE;
  building?: string;
}

export interface Bump {
  readonly x: number;
  readonly y: number;
  readonly level: number;
  /** Raio de influência (m). */
  readonly radius: number;
  /** Altura no centro (m). */
  readonly height: number;
  readonly kind: ReliefKind;
  /** Quantas elevações do mesmo tipo encostam nesta (para o símbolo crescer num maciço); para de contar em 4. */
  neighbors: number;
}

export interface ReliefAt {
  /** Altura somada (m). */
  readonly h: number;
  /** Amplitude extra de cristas e ravinas (m). */
  readonly rugged: number;
  /** Quanto o relevo gerado foi aplainado aqui (0 a 1). */
  readonly flat: number;
}

export interface BoxLookup {
  readonly paint: ((p: Point) => Painted | null) | null;
  readonly relief: ((p: Point) => ReliefAt) | null;
  readonly bumps: readonly Bump[];
}

/** Folga do contorno irregular além do centro (o pai "de verdade" passa um pouco do hexágono). */
const REACH = 0.85;
/** Raio de uma elevação ou de um aplainado, em espaçamentos do nível. */
const RAIO = 1.25;
/** Vizinhas que bastam para o símbolo crescer (o desenho não olha além disso). */
const VIZINHAS = 4;

/** Altura de uma elevação pintada no nível com espaçamento `s` (m). */
export function bumpHeight(kind: ReliefKind, s: number): number {
  return kind === 'mountain' ? Math.min(3400, Math.max(25, s * 0.32)) : Math.min(700, Math.max(6, s * 0.09));
}

interface Ponto {
  readonly x: number;
  readonly y: number;
}

/** Os pontos de um nível numa grade de quadros do tamanho do raio: achar os que alcançam um lugar olha só 9 quadros. */
class Quadros<T extends Ponto> {
  private readonly m = new Map<number, T[]>();
  constructor(
    readonly level: number,
    readonly raio: number,
  ) {}

  private static chave = (i: number, j: number): number => i * 67108864 + j;

  por(it: T): void {
    const k = Quadros.chave(Math.floor(it.x / this.raio), Math.floor(it.y / this.raio));
    const l = this.m.get(k);
    if (l) l.push(it);
    else this.m.set(k, [it]);
  }

  /** Chama `f` para quem está a até `r` de (x, y), mais alguns de fora; `f` devolve true para parar. */
  perto(x: number, y: number, r: number, f: (it: T) => boolean | void): void {
    const i0 = Math.floor((x - r) / this.raio);
    const i1 = Math.floor((x + r) / this.raio);
    const j0 = Math.floor((y - r) / this.raio);
    const j1 = Math.floor((y + r) / this.raio);
    if ((i1 - i0 + 1) * (j1 - j0 + 1) > this.m.size) {
      for (const l of this.m.values()) for (const it of l) if (f(it)) return;
      return;
    }
    for (let j = j0; j <= j1; j++) {
      for (let i = i0; i <= i1; i++) {
        const l = this.m.get(Quadros.chave(i, j));
        if (l) for (const it of l) if (f(it)) return;
      }
    }
  }
}

/** Separa por nível, do mais fino para o mais grosso. */
function porNivel<T extends Ponto & { readonly level: number }>(itens: readonly T[], s0M: number): Quadros<T>[] {
  const niveis = new Map<number, Quadros<T>>();
  for (const it of itens) {
    let q = niveis.get(it.level);
    if (!q) niveis.set(it.level, (q = new Quadros<T>(it.level, spacing(it.level, s0M) * RAIO)));
    q.por(it);
  }
  return [...niveis.values()].sort((a, b) => a.level - b.level);
}

export class EditIndex {
  private readonly paints: { edit: PaintEdit; x: number; y: number; reach: number }[];
  private readonly keys = new Map<string, Map<PaintProp, string>>();
  private readonly bumpsAll: Bump[];
  private readonly flatsAll: (Ponto & { level: number; radius: number })[];
  private readonly bumpsPor: Quadros<Bump>[];
  private readonly flatsPor: Quadros<Ponto & { level: number; radius: number }>[];

  constructor(
    paint: readonly PaintEdit[],
    relief: readonly ReliefEdit[],
    private readonly s0M: number,
  ) {
    this.paints = paint.map((edit) => {
      const c = cellCenter(edit as Cell, s0M);
      const key = cellKey(edit as Cell);
      let props = this.keys.get(key);
      if (!props) this.keys.set(key, (props = new Map()));
      props.set(edit.prop, edit.value);
      return { edit, x: c.x, y: c.y, reach: spacing(edit.level, s0M) * REACH };
    });
    this.bumpsAll = [];
    this.flatsAll = [];
    for (const e of relief) {
      const c = cellCenter(e as Cell, s0M);
      const s = spacing(e.level, s0M);
      const onde = { x: c.x, y: c.y, level: e.level, radius: s * RAIO };
      if (e.kind === FLAT) this.flatsAll.push(onde);
      else this.bumpsAll.push({ ...onde, height: bumpHeight(e.kind, s), kind: e.kind, neighbors: 0 });
    }
    this.bumpsPor = porNivel(this.bumpsAll, s0M);
    this.flatsPor = porNivel(this.flatsAll, s0M);
    for (const a of this.bumpsAll) {
      for (const q of this.bumpsPor) {
        if (a.neighbors >= VIZINHAS) break;
        const r = Math.max(a.radius, q.raio);
        q.perto(a.x, a.y, r, (b) => {
          if (a !== b && a.kind === b.kind && Math.hypot(a.x - b.x, a.y - b.y) < r) a.neighbors++;
          return a.neighbors >= VIZINHAS;
        });
      }
    }
  }

  get size(): number {
    return this.paints.length + this.bumpsAll.length + this.flatsAll.length;
  }

  /** Busca só com as edições que podem tocar a caixa. */
  forBox(x0: number, y0: number, x1: number, y1: number, startLevel: number): BoxLookup {
    const toca = (b: Ponto & { radius: number }) => b.x + b.radius >= x0 && b.x - b.radius <= x1 && b.y + b.radius >= y0 && b.y - b.radius <= y1;
    const perto = this.bumpsAll.filter(toca);
    const aplainado = this.flatsAll.some(toca);
    return {
      paint: this.paintFor(x0, y0, x1, y1, startLevel),
      relief: perto.length > 0 || aplainado ? this.relief : null,
      // o símbolo de uma elevação aplainada depois não aparece
      bumps: aplainado ? perto.filter((b) => this.aplainado(b, b.level) < 0.5) : perto,
    };
  }

  /** O mundo inteiro, sem caixa: para quem pergunta longe do ladrilho (as montanhas da visão Mapa). */
  everywhere(startLevel: number): BoxLookup {
    return this.forBox(-Infinity, -Infinity, Infinity, Infinity, startLevel);
  }

  private paintFor(x0: number, y0: number, x1: number, y1: number, startLevel: number): BoxLookup['paint'] {
    const levels = new Set<number>();
    let minLevel = MAX_LEVEL;
    let maxLevel = 0;
    for (const it of this.paints) {
      if (it.x + it.reach < x0 || it.x - it.reach > x1 || it.y + it.reach < y0 || it.y - it.reach > y1) continue;
      levels.add(it.edit.level);
      if (it.edit.level < minLevel) minLevel = it.edit.level;
      if (it.edit.level > maxLevel) maxLevel = it.edit.level;
    }
    if (levels.size === 0) return null;
    const keys = this.keys;
    const base = Math.min(startLevel, minLevel);
    const s0 = this.s0M;
    return (p) => {
      let c = cellAt(base, p, s0);
      let out: Painted | null = null;
      let biomaEm = -1;
      let matas = false;
      for (;;) {
        if (levels.has(c.level)) {
          const props = keys.get(cellKey(c));
          if (props) {
            // a mais fina vence: só preenche o que ainda não foi definido por um descendente
            out ??= {};
            if (out.biome === undefined && props.has('biome')) {
              out.biome = props.get('biome') as BiomeId;
              biomaEm = c.level;
            }
            const arvores = props.get('trees');
            if (!matas && arvores !== undefined) {
              matas = true;
              // um terreno pintado mais fino que o apagado veio depois dele: a mata desse terreno aparece
              if (arvores !== NONE || biomaEm < 0 || biomaEm === c.level) out.trees = arvores as TreeKind;
            }
            if (out.building === undefined && props.has('building')) out.building = props.get('building')!;
          }
        }
        if (c.level >= maxLevel) break;
        c = parent(c);
      }
      if (out?.building === NONE) delete out.building;
      return out;
    };
  }

  /** Quanto os aplainados de nível menor que `abaixoDe` cobrem o ponto (0 a 1). */
  private aplainado(p: Point, abaixoDe: number): number {
    let soma = 0;
    for (const q of this.flatsPor) {
      if (q.level >= abaixoDe || soma >= 1) break;
      const r2 = q.raio * q.raio;
      q.perto(p.x, p.y, q.raio, (b) => {
        const t2 = ((p.x - b.x) ** 2 + (p.y - b.y) ** 2) / r2;
        if (t2 < 1) soma += (1 - t2) * (1 - t2);
      });
    }
    const t = Math.min(1, soma);
    return t * t * (3 - 2 * t);
  }

  private readonly relief = (p: Point): ReliefAt => {
    let h = 0;
    let rugged = 0;
    const flat = this.flatsPor.length > 0 ? this.aplainado(p, Infinity) : 0;
    for (const q of this.bumpsPor) {
      const resta = flat > 0 ? 1 - this.aplainado(p, q.level) : 1;
      if (resta <= 0) break; // os níveis seguintes são mais grossos ainda
      q.perto(p.x, p.y, q.raio, (b) => {
        const dx = p.x - b.x;
        const dy = p.y - b.y;
        const t2 = (dx * dx + dy * dy) / (b.radius * b.radius);
        if (t2 >= 1) return;
        const f = (1 - t2) * (1 - t2) * resta;
        h += b.height * f;
        rugged += b.height * f * (b.kind === 'mountain' ? 0.5 : 0.12);
      });
    }
    return { h, rugged, flat };
  };
}
