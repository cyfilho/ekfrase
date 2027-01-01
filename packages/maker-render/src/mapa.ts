// SPDX-License-Identifier: MPL-2.0

/**
 * VISÃO MAPA (DEC-068): um mapa de fantasia pintado, separado da Satélite (pixel.ts). Só os DADOS do mundo são comuns
 * (gerador e pinturas, por `soloEm`); cor, textura e desenhos são daqui.
 *
 * Como o zoom funciona: todo desenho é PRESO AO MUNDO, em grades que dobram de tamanho de um nível para o outro.
 * - Montanhas: a do nível k ocupa `SERRA_LARGURA / 2^k` metros. Ao aproximar, ela cresce até uns 300 px e então dá lugar
 *   à cadeia de que é feita; o cume maior dessa cadeia é ela mesma (mesmo lugar, mesma forma), porque a posição e a forma
 *   de uma célula são as de uma das suas quatro filhas (`herdeira`).
 * - Matas: um ruído em oitavas do mundo diz onde há mata. De longe só contam as manchas grandes; ao aproximar entram as
 *   clareiras e os bosques, sem mudar as grandes. A mata é sempre um maciço de copas. De z = 0 para dentro, as árvores têm
 *   o tamanho de verdade e são as mesmas em todo zoom.
 * - O chão de perto (capim, flores, pedras, moitas) usa as mesmas grades que dobram.
 */

import type { BiomeId } from '@ekfrase/maker-gen';
import { hex, ramp, rampAt } from './color';
import type { BoxLookup } from './edits';
import { pintarRelevo, type NeveDoRelevo, type TomDoRelevo } from './mapa-relevo';
import { capim, casa, copa, flores, juncos, pinheiro, seixo, type TomDaMata } from './mapa-verde';
import { soloEm } from './mundo';
import { gradPx, hashPx } from './noise';
import type { Pintura } from './pintura';
import type { TileInput } from './pixel';
import { TILE_SIZE, metersPerPixel, sampleLevelFor } from './tiles';

const OCEAN = 0;
const TUNDRA = 1;
const DESERT = 2;
const PLAIN = 3;
const FOREST = 4;
const SWAMP = 5;
const CODE: Readonly<Record<BiomeId, number>> = { ocean: OCEAN, tundra: TUNDRA, desert: DESERT, plain: PLAIN, forest: FOREST, swamp: SWAMP };

const MATA_NENHUMA = 0;
const MATA_FOLHA = 1;
const MATA_PINHO = 2;
const MATA_APAGADA = 3;

/** Malha grossa (px): costa e cores dos biomas. A margem cobre o brilho do mar e a mistura das cores. */
const Q = 4;
const MARGEM = 56;
const BRILHO = 50;
/** Abaixo desta altitude (m) é a beira da água, onde nada se desenha. */
const CHAO = 0.05;
/** Margem da grade fina. */
const GM = 2;

/** Montanhas: a grade do nível 0 e a largura média de uma montanha dele, em metros. */
const SERRA_CELULA = 40_000;
const SERRA_LARGURA = 72_000;
/** O zoom em que as do nível 0 estão no maior tamanho (281 px), e o primeiro em que o mundo inteiro cabe na tela. */
const SERRA_Z = 8;
const MUNDO_Z = 12;
/** A partir daqui, a pedra tem menos de 600 m: é rochedo, e não montanha. */
const ROCHEDO = 7;
const NIVEL_FINO = 16;
const FORMAS = 14;
const PORTES = [0.66, 0.86, 1.08, 1.36] as const;

// ---------- cores ----------
const C = {
  seco: hex('#ccb668'),
  campo: hex('#b5b853'),
  umido: hex('#90ad49'),
  mata: hex('#6d8638'),
  deserto: hex('#e6ba6c'),
  tundra: hex('#bdbd9e'),
  neve: hex('#e8edef'),
  brejo: hex('#7e9058'),
  alto: hex('#b08e62'),
  rocha: hex('#9b7763'),
  rochaDeserto: hex('#c98f4f'),
  rochaFria: hex('#a9b0b0'),
  vila: hex('#c7a374'),
  praia: hex('#e3cc8e'),
  terra: hex('#a87848'),
  sombra: hex('#35301c'),
  sobMata: hex('#26361a'),
  tinta: hex('#33210f'),
  charco: hex('#4b726a'),
  luz: hex('#fff3cf'),
  espuma: hex('#e6f5ee'),
};
const MAR = ramp('#234b60', '#2c5b70', '#3a7083', '#4f8896', '#73a8ae');
const BRILHO_DO_MAR = hex('#c5e3dd');

interface Px {
  e: number;
  tmp: number;
  moist: number;
  b: number;
  trees: number;
  building: number;
}

interface Serra {
  /** O pé, em metros. */
  readonly x: number;
  readonly y: number;
  /** Largura em metros. */
  readonly w: number;
  readonly tipo: 'pico' | 'colina' | 'rocha';
  readonly tom: TomDoRelevo;
  readonly neve: NeveDoRelevo;
  readonly forma: number;
}

interface Carimbo {
  readonly s: Pintura;
  readonly x: number;
  readonly y: number;
  /** Quem tem a ordem maior fica na frente. */
  readonly ordem: number;
}

const clamp = (v: number, lo: number, hi: number) => (v < lo ? lo : v > hi ? hi : v);
const suave = (a: number, b: number, v: number) => {
  const t = clamp((v - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};

/** Quanta neve: o frio cobre a montanha; a altura, só o cume. */
const neveEm = (e: number, tmp: number): NeveDoRelevo => (tmp < -6 ? 2 : e > 2900 ? 1 : 0);

/** As oitavas da mata, em metros. */
const MATA_OITAVAS: readonly number[] = [110_000, 46_000, 19_000, 8_000, 3_300, 1_400, 580, 240, 100, 42];

export function renderMapTile(input: TileInput): Uint8ClampedArray {
  const S = input.size ?? TILE_SIZE;
  const z = input.z;
  const m = metersPerPixel(z);
  const level = sampleLevelFor(z + 1, input.s0M);
  const left = input.tx * S;
  const top = input.ty * S;
  const alcance = (460 * m + SERRA_CELULA) | 0;
  const box: BoxLookup | null = input.edits
    ? input.edits.forBox(left * m - alcance, top * m - alcance, (left + S) * m + alcance, (top + S) * m + alcance, level)
    : null;

  const treme = (px: number, py: number, sal: number) => (gradPx(px, py, 64, sal + 6 + z) - 0.5) * 11 + (gradPx(px, py, 32, sal + 5 + z) - 0.5) * 9 + (gradPx(px, py, 16, sal + 4 + z) - 0.5) * 6 + (gradPx(px, py, 8, sal + 3 + z) - 0.5) * 3;

  // ---------- o mundo, amostrado a cada 2 pixels (nós globais) ----------
  const nodes = new Map<number, Px>();
  function node(ci: number, cj: number): Px {
    const key = ci * 67108864 + cj;
    const hit = nodes.get(key);
    if (hit) return hit;
    // o traço da mão: a costa e as divisas tremem uns poucos pixels, nunca longe do lugar certo
    const px = 2 * ci + 1;
    const py = 2 * cj + 1;
    const p = { x: (px + treme(px, py, 0x2a0)) * m, y: (py + treme(px, py, 0x2b0)) * m };
    const o = soloEm(input.sampler.sample(p, level), box, p);
    const trees = o.trees === null ? MATA_NENHUMA : o.trees === 'none' ? MATA_APAGADA : o.trees === 'conifer' ? MATA_PINHO : MATA_FOLHA;
    const n: Px = { e: o.e, tmp: o.tmp, moist: o.moist, b: CODE[o.biome], trees, building: o.building ? 1 : 0 };
    nodes.set(key, n);
    return n;
  }
  /** O chão num pixel: altitude e clima interpolados; bioma e pintura do nó mais perto, com a divisa tremida. */
  function em(gx: number, gy: number): Px {
    const u = (gx - 0.5) / 2;
    const v = (gy - 0.5) / 2;
    const ci = Math.floor(u);
    const cj = Math.floor(v);
    const fx = u - ci;
    const fy = v - cj;
    const a = node(ci, cj);
    const b = node(ci + 1, cj);
    const c = node(ci, cj + 1);
    const d = node(ci + 1, cj + 1);
    const wa = (1 - fx) * (1 - fy);
    const wb = fx * (1 - fy);
    const wc = (1 - fx) * fy;
    const wd = fx * fy;
    const e = a.e * wa + b.e * wb + c.e * wc + d.e * wd;
    const tmp = a.tmp * wa + b.tmp * wb + c.tmp * wc + d.tmp * wd;
    const moist = a.moist * wa + b.moist * wb + c.moist * wc + d.moist * wd;
    if (e < 0) return { e, tmp, moist, b: OCEAN, trees: MATA_NENHUMA, building: 0 };
    let dom = a;
    let peso = a.b === OCEAN ? -1 : wa;
    if (b.b !== OCEAN && wb > peso) ((dom = b), (peso = wb));
    if (c.b !== OCEAN && wc > peso) ((dom = c), (peso = wc));
    if (d.b !== OCEAN && wd > peso) dom = d;
    return { e, tmp, moist, b: dom.b === OCEAN ? PLAIN : dom.b, trees: dom.trees, building: dom.building };
  }

  // ---------- a mata: quanto ela passa do limite (> 0 = há mata) ----------
  function mata(gx: number, gy: number, f: Px): number {
    if (f.e < CHAO || f.building || f.trees === MATA_APAGADA) return -1;
    if (f.trees) return 0.3;
    if (f.b === DESERT) return -1;
    const x = gx * m;
    const y = gy * m;
    let soma = 0;
    let total = 0;
    let amp = 1;
    for (let k = 0; k < MATA_OITAVAS.length; k++) {
      const onda = MATA_OITAVAS[k]!;
      const ve = suave(9, 22, onda / m); // mancha menor que umas árvores não se desenha
      if (ve <= 0) break;
      soma += (gradPx(x, y, onda, 0x400 + k) - 0.5) * amp * ve;
      total += amp;
      amp *= 0.74;
    }
    const v = total > 0 ? soma / Math.sqrt(total) : 0;
    const altura = suave(2700, 3500, f.e); // acima disto, só pedra e neve
    let limite: number;
    if (f.b === FOREST) limite = -0.2;
    else if (f.b === SWAMP) limite = 0.03;
    else if (f.b === TUNDRA) limite = f.tmp < -10 ? 1 : 0.1;
    else limite = 0.15 - clamp((f.moist - 0.4) * 0.35, -0.05, 0.1);
    // entre as montanhas, os pinheirais
    const serra = suave(850, 1250, f.e);
    if (f.b !== FOREST) limite += (-0.02 - limite) * serra;
    else limite += (-0.1 - limite) * serra;
    return v - limite - altura * 0.6;
  }

  // ---------- a malha grossa: cor do chão, distância à costa e mata ----------
  const a0 = Math.floor((left - MARGEM) / Q);
  const b0 = Math.floor((top - MARGEM) / Q);
  const N = Math.ceil((S + 2 * MARGEM) / Q) + 2;
  const alt = new Float32Array(N * N);
  const corR = new Float32Array(N * N);
  const corG = new Float32Array(N * N);
  const corB = new Float32Array(N * N);
  const pesoT = new Float32Array(N * N);
  const temMata = new Float32Array(N * N);
  const pedra = new Float32Array(N * N);
  const deGrama = new Float32Array(N * N);
  const areia = new Float32Array(N * N);
  const charco = new Float32Array(N * N);
  for (let j = 0; j < N; j++) {
    for (let i = 0; i < N; i++) {
      const f = node((a0 + i) * 2, (b0 + j) * 2);
      const k = j * N + i;
      alt[k] = f.b === OCEAN ? Math.min(f.e, -0.5) : Math.max(f.e, 0.5);
      if (f.b === OCEAN) {
        temMata[k] = -0.1;
        continue;
      }
      let c: number;
      if (f.b === DESERT) c = C.deserto;
      else if (f.b === SWAMP) c = C.brejo;
      else if (f.b === TUNDRA) c = mix(C.tundra, C.neve, suave(-3, -9, f.tmp));
      else {
        c = f.moist < 0.5 ? mix(C.seco, C.campo, suave(0.22, 0.5, f.moist)) : mix(C.campo, C.umido, suave(0.5, 0.75, f.moist));
        if (f.b === FOREST) c = mix(c, C.mata, 0.6);
        c = mix(c, C.neve, suave(-4, -10, f.tmp) * 0.8);
      }
      const serra = suave(800, 1900, f.e);
      c = mix(c, f.b === DESERT ? C.rochaDeserto : f.tmp < -5 ? C.rochaFria : f.e > 1500 ? C.rocha : C.alto, serra * 0.72);
      if (f.building) c = mix(c, C.vila, 0.7);
      corR[k] = (c >> 16) & 255;
      corG[k] = (c >> 8) & 255;
      corB[k] = c & 255;
      pesoT[k] = 1;
      pedra[k] = suave(1100, 2000, f.e);
      areia[k] = f.b === DESERT ? 1 - pedra[k]! : 0;
      charco[k] = f.b === SWAMP ? 1 : 0;
      deGrama[k] = f.b === DESERT ? 0 : f.b === TUNDRA ? 0.45 : 1 - pedra[k]! * 0.75;
      // de perto, a serra tem prados entre as pedras
      if (z <= 4 && f.b !== DESERT && f.tmp > -5 && pedra[k]! > 0) {
        const X = 4 * (a0 + i) * m;
        const Y = 4 * (b0 + j) * m;
        const prado = suave(0.47, 0.57, gradPx(X, Y, 420, 0x2c0) * 0.6 + gradPx(X, Y, 120, 0x2c1) * 0.4 + clamp((2400 - f.e) / 9000, -0.08, 0.1)) * suave(4.5, 2, z);
        pedra[k] = pedra[k]! * (1 - prado);
        deGrama[k] = Math.max(deGrama[k]!, prado);
        const verde = mix(c, C.umido, prado * 0.62);
        corR[k] = (verde >> 16) & 255;
        corG[k] = (verde >> 8) & 255;
        corB[k] = verde & 255;
      }
      temMata[k] = clamp(mata(4 * (a0 + i) + 1, 4 * (b0 + j) + 1, f), -0.1, 0.1);
    }
  }
  borrar([temMata, areia, charco], N, 2);
  // as cores dos biomas se misturam como tinta ainda molhada (só entre terras: o mar não entra)
  borrar([corR, corG, corB, pesoT], N, 3);
  // os pontos da costa entre dois nós da malha, e a distância a eles
  const costa: number[] = [];
  for (let j = 0; j < N; j++) {
    for (let i = 0; i < N; i++) {
      const e = alt[j * N + i]!;
      if (i + 1 < N) {
        const d = alt[j * N + i + 1]!;
        if (e < 0 !== d < 0) costa.push(i + e / (e - d), j);
      }
      if (j + 1 < N) {
        const d = alt[(j + 1) * N + i]!;
        if (e < 0 !== d < 0) costa.push(i, j + e / (e - d));
      }
    }
  }
  const dist = new Float32Array(N * N);
  const teto = BRILHO / Q;
  for (let j = 0; j < N; j++) {
    for (let i = 0; i < N; i++) {
      let d2 = teto * teto;
      for (let k = 0; k < costa.length; k += 2) {
        const dx = costa[k]! - i;
        const dy = costa[k + 1]! - j;
        const q = dx * dx + dy * dy;
        if (q < d2) d2 = q;
      }
      dist[j * N + i] = Math.sqrt(d2) * Q;
    }
  }
  const naMalha = (campo: Float32Array, gx: number, gy: number): number => {
    const u = clamp((gx - 1) / Q - a0, 0, N - 1.001);
    const v = clamp((gy - 1) / Q - b0, 0, N - 1.001);
    const i = Math.floor(u);
    const j = Math.floor(v);
    const fx = u - i;
    const fy = v - j;
    const k = j * N + i;
    return (campo[k]! * (1 - fx) + campo[k + 1]! * fx) * (1 - fy) + (campo[k + N]! * (1 - fx) + campo[k + N + 1]! * fx) * fy;
  };

  // ---------- 1. o chão e o mar ----------
  const G = S + 2 * GM;
  const fina = new Float32Array(G * G);
  for (let j = 0; j < G; j++) for (let i = 0; i < G; i++) fina[j * G + i] = altura(left - GM + i, top - GM + j);
  function altura(gx: number, gy: number): number {
    const u = (gx - 0.5) / 2;
    const v = (gy - 0.5) / 2;
    const ci = Math.floor(u);
    const cj = Math.floor(v);
    const fx = u - ci;
    const fy = v - cj;
    return (node(ci, cj).e * (1 - fx) + node(ci + 1, cj).e * fx) * (1 - fy) + (node(ci, cj + 1).e * (1 - fx) + node(ci + 1, cj + 1).e * fx) * fy;
  }
  /** Uma oitava da textura, com 2^j pixels: a mesma do mundo em todo zoom (o sal anda junto com o zoom). */
  const oitava = (gx: number, gy: number, j: number, sal: number) => gradPx(gx, gy, 2 ** j, sal + j + z) - 0.5;
  /** As dunas: cristas sinuosas em quatro tamanhos, cada um preso ao mundo (ao aproximar, a mesma duna cresce). */
  const dunas = (gx: number, gy: number): number => {
    let soma = 0;
    for (const [j, forca] of [[4, 0.3], [5, 0.75], [6, 0.85], [7, 0.5]] as const) {
      const onda = 2 ** j;
      const sal = 0x2c8 + (j + z) * 3;
      const campo = suave(0.4, 0.62, gradPx(gx, gy, onda * 5, sal)); // há campos de dunas e areia lisa
      if (campo <= 0) continue;
      const u = (gy + gx * 0.32) / onda + (gradPx(gx, gy, onda * 2.6, sal + 1) - 0.5) * 3.4 + (gradPx(gx, gy, onda * 0.9, sal + 2) - 0.5) * 0.5;
      const f = u - Math.floor(u);
      // sobe devagar para a luz e cai de uma vez para a sombra
      soma += campo * forca * (f < 0.66 ? 0.11 * suave(0, 0.62, f) : -0.2 * suave(0.66, 0.72, f) * suave(1, 0.74, f));
    }
    return soma;
  };
  const cor = new Float32Array(S * S * 3);
  const perto = suave(3.5, 0, z); // textura do chão que só se vê de perto
  for (let y = 0; y < S; y++) {
    for (let x = 0; x < S; x++) {
      const gx = left + x;
      const gy = top + y;
      const k = (y + GM) * G + x + GM;
      const e = fina[k]!;
      const d = naMalha(dist, gx, gy);
      const g5 = oitava(gx, gy, 5, 0x200);
      const g7 = oitava(gx, gy, 7, 0x200);
      const g4 = oitava(gx, gy, 4, 0x200);
      let r: number;
      let g: number;
      let b: number;
      if (e < 0) {
        // mar: fundo escuro, nuvens de tinta e o brilho largo que abraça a costa
        const g8 = oitava(gx, gy, 8, 0x200);
        const t = 2.3 - clamp(-e / 1600, 0, 1) * 1.5 + g8 * 2.4 + g7 * 1.7 + g5 * 0.8 + g4 * 0.35;
        let c = rampAt(MAR, clamp(t, 0, 4));
        const beira = d + g5 * 12 + g4 * 5;
        c = mix(c, BRILHO_DO_MAR, Math.pow(clamp(1 - beira / BRILHO, 0, 1), 1.7) * 0.82);
        // dois fios claros que acompanham a praia
        for (const [onde, forca] of [[4.5, 0.55], [9.5, 0.3]] as const) {
          const q = Math.abs(d + g4 * 2.5 - onde);
          if (q < 0.9) c = mix(c, C.espuma, forca * (1 - q / 0.9));
        }
        r = (c >> 16) & 255;
        g = (c >> 8) & 255;
        b = c & 255;
      } else {
        // a divisa dos biomas ondula com a textura
        const wx = gx + g5 * 16 + g4 * 7;
        const wy = gy + oitava(gx, gy, 5, 0x240) * 16;
        const w = Math.max(0.02, naMalha(pesoT, wx, wy));
        r = naMalha(corR, wx, wy) / w;
        g = naMalha(corG, wx, wy) / w;
        b = naMalha(corB, wx, wy) / w;
        const rocha = naMalha(pedra, wx, wy);
        const grama = naMalha(deGrama, wx, wy);
        const duna = naMalha(areia, wx, wy);
        const agua = naMalha(charco, wx, wy);
        // pinceladas largas: claro e escuro, e o verde que puxa para o dourado
        const g6 = oitava(gx, gy, 6, 0x200);
        const g3 = oitava(gx, gy, 3, 0x200);
        const claro = 1 + g7 * 0.24 + g6 * 0.22 + g5 * 0.16 + g4 * 0.12 + g3 * 0.09;
        const quente = (g6 * 0.6 + oitava(gx, gy, 7, 0x240)) * 34 * (1 - rocha * 0.75);
        r = r * claro + quente * 0.75;
        g = g * claro + quente * 0.15;
        b = b * claro - quente * 0.55;
        // areia: dunas em ondas, com a face do sol e a da sombra
        if (duna > 0.02) {
          const f = 1 + dunas(gx, gy) * duna;
          r *= f;
          g *= f;
          b *= f;
        }
        // brejo: poças entre as moitas
        if (agua > 0.02) {
          const poca = oitava(gx, gy, 6, 0x2d0) * 1.2 + oitava(gx, gy, 5, 0x2d0) * 0.8 + oitava(gx, gy, 4, 0x2d0) * 0.5;
          const t = suave(0.15, 0.24, poca) * agua * 0.8;
          const borda = suave(0.06, 0.15, poca) * suave(0.24, 0.15, poca) * agua * 0.3;
          const fundo = suave(0.2, 0.5, poca);
          r += (98 - fundo * 34 - r) * t;
          g += (142 - fundo * 30 - g) * t;
          b += (130 - fundo * 16 - b) * t;
          r *= 1 - borda;
          g *= 1 - borda;
          b *= 1 - borda;
        }
        // pedra: quebras com luz e sombra
        if (rocha > 0.02) {
          // (o ponto é torcido antes, para as quebras não se alinharem)
          const qx = gx + g6 * 22 + g5 * 12;
          const qy = gy + oitava(gx, gy, 6, 0x250) * 22;
          const rugas = (dx: number) => oitava(qx + dx, qy + dx, 6, 0x260) * 1.3 + Math.abs(oitava(qx + dx, qy + dx, 5, 0x260)) * 0.8 + oitava(qx + dx, qy + dx, 4, 0x260) * 0.5 + oitava(qx + dx, qy + dx, 3, 0x260) * 0.38;
          const q = (rugas(-1.5) - rugas(1.5)) * clamp(0.75 + g7 * 2.2, 0.3, 1.2);
          const fenda = z <= 3 ? suave(0.035, 0, Math.abs(oitava(qx, qy, 7, 0x270))) * suave(0, 0.12, g6) : 0;
          const f = 1 - clamp(q * 0.95, -0.3, 0.36) * rocha - fenda * 0.4 * rocha;
          r *= f;
          g *= f;
          b *= f * (q > 0 ? 1.03 : 1);
        }
        if (perto > 0 && grama > 0) {
          // capim: fios em pé, mais altos onde o campo é mais verde
          const fio = gradPx(gx * 2.3, gy * 0.75, 5, 0x280) - 0.5 + (hashPx(gx, gy >> 1, 0x281) - 0.5) * 0.3;
          const q = fio * 0.42 * perto * grama;
          r *= 1 + q;
          g *= 1 + q * 0.9;
          b *= 1 + q * 0.6;
        }
        if (z <= 2) {
          // terra batida, em trilhas e manchas presas ao mundo
          const X = gx * m;
          const Y = gy * m;
          const trilha = 1 - Math.abs(2 * gradPx(X, Y, 90, 0x290) - 1) * 9;
          const mancha = (gradPx(X, Y, 34, 0x291) - 0.66) * 7;
          const t = clamp(Math.max(trilha - gradPx(X, Y, 30, 0x292) * 1.3 + 0.2, mancha * 0.55) + g4 * 1.4 + g3 * 0.8, 0, 1) * suave(2.5, 0.5, z) * (1 - rocha) * (grama > 0.2 ? 0.8 : 0) * (1 - agua);
          if (t > 0) {
            const sombraDaTerra = 1 + (g3 + g4) * 0.35 + (hashPx(gx, gy, 0x293) - 0.5) * 0.09;
            r += (158 * sombraDaTerra - r) * t;
            g += (126 * sombraDaTerra - g) * t;
            b += (80 * sombraDaTerra - b) * t;
          }
        }
        // o chão da mata, escuro, com a sombra que ela joga para a direita
        const mt = naMalha(temMata, gx - 1, gy - 1);
        const sm = naMalha(temMata, gx - 5, gy - 5);
        const esc = Math.max(suave(-0.02, 0.05, mt) * (z > 0 ? 0.85 : 0.6), suave(0, 0.06, sm) * 0.3);
        if (esc > 0) {
          r += (38 - r) * esc;
          g += (54 - g) * esc;
          b += (26 - b) * esc;
        }
        // a praia, e a borda da terra mais escura
        const praia = suave(9, 2, d + g4 * 5) * 0.55;
        r += (227 - r) * praia;
        g += (204 - g) * praia;
        b += (142 - b) * praia;
      }
      // a linha da costa, a pena
      const molhado = e < 0;
      const vizinho = (q: number) => fina[k + q]! < 0 !== molhado;
      if (!molhado && (vizinho(1) || vizinho(-1) || vizinho(G) || vizinho(-G))) {
        r += (51 - r) * 0.85;
        g += (33 - g) * 0.85;
        b += (15 - b) * 0.85;
      } else if (molhado && (vizinho(G) || vizinho(-G) || vizinho(1) || vizinho(-1))) {
        r += (51 - r) * 0.3;
        g += (33 - g) * 0.3;
        b += (15 - b) * 0.3;
      }
      const grao = 1 + (hashPx(gx, gy, 0x173) - 0.5) * 0.045;
      const q = (y * S + x) * 3;
      cor[q] = r * grao;
      cor[q + 1] = g * grao;
      cor[q + 2] = b * grao;
    }
  }

  // ---------- 2. os desenhos ----------
  const carimbos: Carimbo[] = [];
  const por = (s: Pintura, x: number, y: number, ordem = y) => {
    if (x - s.ax + s.w <= left || x - s.ax >= left + S || y - s.ay + s.h <= top || y - s.ay >= top + S) return;
    carimbos.push({ s, x, y, ordem });
  };
  /** O desenho pode tocar o ladrilho? Pergunta-se antes de pintar, que é a parte cara. As medidas têm folga. */
  const toca = (x: number, y: number, meia: number, acima: number, abaixo: number) => x + meia > left - 2 && x - meia < left + S + 2 && y + abaixo > top - 2 && y - acima < top + S + 2;
  /** Percorre uma grade de `passo` pixels presa ao mundo; `folgaX` e `folgaBaixo` são o que o desenho vaza. */
  const grade = (passo: number, sal: number, folgaX: number, folgaBaixo: number, faz: (gx: number, gy: number, i: number, j: number) => void) => {
    for (let j = Math.floor((top - folgaX) / passo) - 1; j <= Math.floor((top + S + folgaBaixo) / passo); j++) {
      for (let i = Math.floor((left - folgaX) / passo) - 1; i <= Math.floor((left + S + folgaX) / passo); i++) {
        faz(Math.floor((i + hashPx(i, j, sal)) * passo), Math.floor((j + hashPx(i, j, sal + 1)) * passo), i, j);
      }
    }
  };

  // ---- montanhas, colinas e rochedos
  // elas perguntam longe do ladrilho: a busca aqui é no mundo inteiro
  const tudo = input.edits && input.edits.size > 0 ? input.edits.everywhere(0) : null;
  const serras = new Map<string, Serra | null>();
  const kMin = z <= MUNDO_Z ? Math.max(0, SERRA_Z - z) : MUNDO_Z - z;
  function serraEm(k: number, i: number, j: number): Serra | null {
    const chave = `${k}|${i}|${j}`;
    const ja = serras.get(chave);
    if (ja !== undefined) return ja;
    const s = nascer(k, i, j);
    serras.set(chave, s);
    return s;
  }
  function nascer(k: number, i: number, j: number): Serra | null {
    const h = herdeira(k, i, j);
    const ponto = { x: h.x, y: h.y };
    const celula = SERRA_CELULA / 2 ** k;
    const aqui = soloEm(input.sampler.sample(ponto, sampleLevelFor(Math.log2(celula / 8), input.s0M)), tudo, ponto);
    if (aqui.e < 700 || aqui.building) return null;
    // as serras correm em cadeias: um fio sorteado, comprido, ergue uns cumes e abre vales entre eles
    const fio = 1 - Math.abs(2 * gradPx(h.x, h.y, 190_000, 0x2f0) - 1) * 3.2;
    const alto = aqui.e + clamp(fio, -0.9, 1) * 760;
    const tom: TomDoRelevo = aqui.biome === 'desert' ? 'deserto' : aqui.tmp < -4 ? 'frio' : 'rosado';
    const neve = neveEm(aqui.e, aqui.tmp);
    if (k >= ROCHEDO && alto < 1900 + (k - ROCHEDO) * 900) {
      // (nas terras mais altas ainda há cumes: a montanha vira pedras aos poucos)
      if (alto < 1300 || h.sorte > 0.3) return null;
      return { x: h.x, y: h.y, w: (SERRA_LARGURA / 2 ** k) * (0.32 + h.porte * 0.3), tipo: 'rocha', tom, neve: 0, forma: h.forma };
    }
    if (alto >= 1350) {
      if (h.sorte > (k >= ROCHEDO ? 0.6 : 0.93)) return null;
      const porte = PORTES[clamp(Math.floor((alto - 1350) / 800 + h.porte * 1.8), 0, 3)]!;
      return { x: h.x, y: h.y, w: (SERRA_LARGURA / 2 ** k) * porte, tipo: 'pico', tom, neve, forma: h.forma };
    }
    if (alto < 800 || h.sorte > 0.62) return null;
    return { x: h.x, y: h.y, w: (SERRA_LARGURA / 2 ** k) * PORTES[h.porte < 0.5 ? 0 : 1], tipo: 'colina', tom, neve: 0, forma: h.forma };
  }
  /** Uma montanha menor no corpo de uma maior não aparece. */
  function encoberta(k: number, s: Serra): boolean {
    for (let kk = Math.max(kMin, k - 2); kk < k; kk++) {
      const cc = SERRA_CELULA / 2 ** kk;
      const ci = Math.floor(s.x / cc);
      const cj = Math.floor(s.y / cc);
      for (let dj = -1; dj <= 2; dj++) {
        for (let di = -2; di <= 2; di++) {
          const g = serraEm(kk, ci + di, cj + dj);
          if (!g) continue;
          const dx = Math.abs(s.x - g.x) / g.w;
          const dy = (s.y - g.y) / g.w;
          if (dx < 0.46 && dy > -0.5 && dy < 0.16) return true;
        }
      }
    }
    return false;
  }
  for (let k = kMin; k <= Math.min(kMin + 2, NIVEL_FINO); k++) {
    const celula = SERRA_CELULA / 2 ** k;
    const maior = (SERRA_LARGURA / 2 ** k) * PORTES[3];
    if (maior / m < 9) break;
    for (let j = Math.floor((top * m - maior * 0.25) / celula); j <= Math.floor(((top + S) * m + maior * 0.95) / celula); j++) {
      for (let i = Math.floor((left * m - maior * 0.55) / celula); i <= Math.floor(((left + S) * m + maior * 0.55) / celula); i++) {
        const s = serraEm(k, i, j);
        if (!s || (k > kMin && (hashPx(i, j, 0x2e0 + k) > (s.tipo === 'colina' ? 0.5 : 0.8) || encoberta(k, s)))) continue;
        const w = s.w / m;
        if (w < 7) continue;
        const y = Math.round(s.y / m);
        if (!toca(s.x / m, y, w * 0.53, w * 0.98, w * 0.22)) continue;
        por(pintarRelevo(s.tipo, w, s.forma, s.tom, s.neve), Math.round(s.x / m), y, s.tipo === 'rocha' ? y + w * 0.14 : y - w * 0.1); // a mata sobe no pé da serra; na pedra, o capim fica atrás
      }
    }
  }
  // As pintadas à mão: no lugar e no tamanho em que foram pintadas.
  for (const b of box?.bumps ?? []) {
    const w = (b.radius * 2 * (1.15 + Math.min(b.neighbors, 4) * 0.12)) / m;
    if (w < 7 || w > 420) continue;
    const s = soloEm(input.sampler.sample({ x: b.x, y: b.y }, level), tudo, { x: b.x, y: b.y });
    const tom: TomDoRelevo = s.biome === 'desert' ? 'deserto' : s.tmp < -4 ? 'frio' : 'rosado';
    const forma = Math.floor(hashPx(Math.round(b.x), Math.round(b.y), 0x330) * FORMAS);
    const pico = b.kind === 'mountain';
    const y = Math.round((b.y + b.radius * 0.3) / m);
    if (!toca(b.x / m, y, w * 0.53, w * 0.98, w * 0.22)) continue;
    por(pintarRelevo(pico ? 'pico' : 'colina', w, forma, tom, pico ? neveEm(Math.max(s.e, b.height), s.tmp) : 0), Math.round(b.x / m), y, y - w * 0.1);
  }

  // ---- a mata
  const real = z <= 0;
  const r = real ? 4.6 / m : z >= 11 ? 3 : z >= 8 ? 4 : 5;
  const passoDaMata = real ? 6 / m : r + 1;
  const formas = r > 200 ? 2 : r > 60 ? 4 : 9; // as enormes custam caro, e nunca se veem muitas juntas
  grade(passoDaMata, 0x183, r * 2, r * 4.2 + 3, (gx, gy, i, j) => {
    if (!toca(gx, gy, r * 2.1 + 3, r * 3.9 + 4, r * 0.7 + 3)) return;
    const f = em(gx, gy);
    if (f.e < CHAO) return;
    if (real && hashPx(i, j, 0x185) > 0.9) return;
    const quanto = mata(gx, gy, f);
    if (quanto <= 0) return;
    if (z > -3 && (altura(gx + 3, gy) < 0 || altura(gx - 3, gy) < 0 || altura(gx, gy + 3) < 0)) return; // não na linha da costa
    const sorte = hashPx(i, j, 0x186);
    const frio = f.tmp + (sorte - 0.5) * 2.4;
    const pinho = f.trees === MATA_PINHO || (f.trees !== MATA_FOLHA && (frio < 4 || f.e + (sorte - 0.5) * 300 > 1050));
    const mancha = gradPx(gx * m, gy * m, real ? 90 : 120 * m, 0x188) * 0.55 + gradPx(gx * m, gy * m, real ? 34 : 38 * m, 0x18e) * 0.45 + (sorte - 0.5) * 0.24;
    const tom: TomDaMata = f.tmp < -6 ? 'neve' : hashPx(i, j, 0x189) < (real ? 0.05 : 0.012) ? 'outono' : mancha < 0.44 ? 'escuro' : mancha > 0.56 ? 'oliva' : 'verde';
    const porte = 0.85 + hashPx(i, j, 0x18a) * 0.35;
    por(pinho ? pinheiro(degrau(r * 2.9 * porte), Math.floor(sorte * Math.min(5, formas)), tom) : copa(degrau(r * porte), Math.floor(sorte * formas), tom), gx, gy);
  });

  // ---- vilas
  const larguraDaCasa = real ? Math.min(230, 11 / m) : z >= 8 ? 7 : z >= 4 ? 9 : 11;
  grade(real ? 17 / m : larguraDaCasa * 1.35, 0x187, larguraDaCasa, larguraDaCasa * 1.3, (gx, gy, i, j) => {
    const f = em(gx, gy);
    if (!f.building || f.e < CHAO || hashPx(i, j, 0x18b) > 0.78) return;
    por(casa(degrau(larguraDaCasa * (0.85 + hashPx(i, j, 0x18c) * 0.35)), Math.floor(hashPx(i, j, 0x18d) * 7)), gx, gy);
  });

  // ---- o chão miúdo: uma grade de 16 px em todo zoom; de perto, também as maiores, que cresceram dela
  for (let c = 4; c <= 9; c++) {
    const passo = 2 ** c;
    const metros = passo * m;
    if (c > 4 && metros > 16) break;
    const n = c + z; // a identidade da grade no mundo
    grade(passo, 0x500 + n * 4, passo, passo, (gx, gy, i, j) => {
      if (!toca(gx, gy, passo * 0.9 + 4, passo * 0.9 + 4, passo * 0.5 + 4)) return;
      const f = em(gx, gy);
      if (f.e < CHAO || (f.building && (!real || metros > 4))) return; // na vila, só o mato baixo
      const sorte = hashPx(i, j, 0x502 + n * 4);
      const forma = Math.floor(hashPx(i, j, 0x503 + n * 4) * 8);
      miudo(f, gx, gy, metros, sorte, forma);
    });
  }
  function miudo(f: Px, gx: number, gy: number, metros: number, sorte: number, forma: number): void {
    const naMata = mata(gx, gy, f) > 0;
    if (!real) {
      if (naMata) return;
      if (f.b === DESERT && f.e < 1300) {
        if (sorte < 0.03) por(seixo(3 + (forma & 3), forma), gx, gy);
        else if (sorte > 0.95) por(capim(4, forma, true), gx, gy);
      } else if (f.b === SWAMP) {
        if (sorte < 0.55) por(juncos(5 + (forma & 1), forma), gx, gy);
      } else if (f.e < 1500 && sorte < 0.2) por(capim(4 + (forma & 1), forma, f.moist < 0.4 || f.b === TUNDRA), gx, gy);
      else if (sorte > 0.985 && f.e < 2400) por(copa(r, forma, 'verde'), gx, gy);
      return;
    }
    // de perto, cada coisa tem o tamanho de verdade
    const px = (tamanho: number) => tamanho / m;
    const seco = f.b === DESERT || f.b === TUNDRA || f.moist < 0.38;
    const pedregoso = f.b === TUNDRA || f.b === DESERT || f.e > 1300;
    if (metros >= 8) {
      if (sorte < (pedregoso ? 0.16 : 0.05)) por(seixo(degrau(Math.min(260, px(0.7 + forma * 0.2))), forma), gx, gy);
      else if (sorte > 0.84 && !seco) por(copa(degrau(Math.min(150, Math.max(2, px(0.7 + forma * 0.11)))), forma, forma % 3 === 0 ? 'oliva' : 'verde'), gx, gy);
      return;
    }
    if (f.b === SWAMP && sorte < 0.35) return por(juncos(degrau(px(metros >= 4 ? 1.5 : 1)), forma), gx, gy);
    const canteiro = gradPx(gx * m, gy * m, 9, 0x50a) * 0.6 + gradPx(gx * m, gy * m, 31, 0x50c) * 0.4;
    if (metros >= 2) {
      // (o tufo nasce com uns 5 pixels e cresce com o zoom)
      if (sorte < (pedregoso ? 0.24 : 0.07)) por(seixo(degrau(px(0.16 + forma * 0.05)), forma), gx, gy);
      else if (!seco && !naMata && canteiro > 0.54 && sorte > 0.5) por(flores(degrau(px(metros * (0.2 + (forma & 3) * 0.02))), Math.floor(gradPx(gx * m, gy * m, 14, 0x50b) * 9.99) + (forma & 1)), gx, gy);
      else if (sorte < (f.b === DESERT ? 0.33 : pedregoso ? 0.62 : 0.92)) por(capim(degrau(px(metros * (0.27 + forma * 0.015))), forma, seco), gx, gy);
      return;
    }
    if (sorte < (pedregoso ? 0.28 : 0.07)) por(seixo(degrau(px(0.06 + forma * 0.018)), forma), gx, gy);
    else if (!seco && !naMata && canteiro > 0.54 && sorte > 0.45) por(flores(degrau(px(0.28 + (forma & 3) * 0.03)), Math.floor(gradPx(gx * m, gy * m, 14, 0x50b) * 9.99) + (forma & 1)), gx, gy);
    else if (sorte < (f.b === DESERT ? 0.3 : 0.8)) por(capim(degrau(px(0.3 + forma * 0.03)), forma, seco), gx, gy);
  }

  // ---------- 3. de trás para a frente ----------
  carimbos.sort((a, b) => a.ordem - b.ordem || a.x - b.x || a.s.w - b.s.w);
  for (const { s, x: cx, y: cy } of carimbos) {
    const x0 = cx - s.ax - left;
    const y0 = cy - s.ay - top;
    for (let y = Math.max(0, -y0); y < s.h && y + y0 < S; y++) {
      for (let x = Math.max(0, -x0); x < s.w && x + x0 < S; x++) {
        const p = (y * s.w + x) * 4;
        const a = s.px[p + 3]! / 255;
        if (a === 0) continue;
        const q = ((y + y0) * S + x + x0) * 3;
        cor[q] = cor[q]! + (s.px[p]! - cor[q]!) * a;
        cor[q + 1] = cor[q + 1]! + (s.px[p + 1]! - cor[q + 1]!) * a;
        cor[q + 2] = cor[q + 2]! + (s.px[p + 2]! - cor[q + 2]!) * a;
      }
    }
  }

  const out = new Uint8ClampedArray(S * S * 4);
  for (let p = 0; p < S * S; p++) {
    out[p * 4] = cor[p * 3]!;
    out[p * 4 + 1] = cor[p * 3 + 1]!;
    out[p * 4 + 2] = cor[p * 3 + 2]!;
    out[p * 4 + 3] = 255;
  }
  return out;
}

/** Poucos tamanhos por desenho: o cache vale mais, e a diferença não se vê. */
function degrau(v: number): number {
  return v <= 12 ? Math.round(v) : v <= 40 ? Math.round(v / 3) * 3 : v <= 90 ? Math.round(v / 10) * 10 : v <= 200 ? Math.round(v / 25) * 25 : Math.round(v / 60) * 60;
}

interface Herdeira {
  readonly x: number;
  readonly y: number;
  readonly forma: number;
  readonly porte: number;
  readonly sorte: number;
}
const herdeiras = new Map<string, Herdeira>();
/** O lugar e a forma da montanha de uma célula: os de uma das quatro filhas dela, e assim por diante até a mais fina. */
function herdeira(k: number, i: number, j: number): Herdeira {
  const chave = `${k}|${i}|${j}`;
  const ja = herdeiras.get(chave);
  if (ja) return ja;
  let a = i;
  let b = j;
  let n = k;
  while (n < NIVEL_FINO) {
    const q = Math.floor(hashPx(a, b, 0x300 + n) * 4);
    a = 2 * a + (q & 1);
    b = 2 * b + (q >> 1);
    n++;
  }
  const c = SERRA_CELULA / 2 ** NIVEL_FINO;
  const h: Herdeira = {
    x: (a + 0.5) * c,
    y: (b + 0.5) * c,
    forma: Math.floor(hashPx(a, b, 0x2d0) * FORMAS),
    porte: hashPx(a, b, 0x2d1),
    sorte: hashPx(a, b, 0x2d2),
  };
  if (herdeiras.size > 60_000) herdeiras.clear();
  herdeiras.set(chave, h);
  return h;
}

/** Média em duas direções, três passadas curtas (quase um borrão de pincel). */
function borrar(campos: readonly Float32Array[], N: number, raio: number): void {
  const linha = new Float32Array(N);
  for (const c of campos) {
    for (let vez = 0; vez < 2; vez++) {
      for (const [passo, salto] of [[1, N], [N, 1]] as const) {
        for (let l = 0; l < N; l++) {
          const ini = l * salto;
          for (let i = 0; i < N; i++) {
            let s = 0;
            for (let d = -raio + 1; d < raio; d++) s += c[ini + clamp(i + d, 0, N - 1) * passo]!;
            linha[i] = s / (2 * raio - 1);
          }
          for (let i = 0; i < N; i++) c[ini + i * passo] = linha[i]!;
        }
      }
    }
  }
}

function mix(a: number, b: number, t: number): number {
  if (t <= 0) return a;
  const r = ((a >> 16) & 255) + (((b >> 16) & 255) - ((a >> 16) & 255)) * t;
  const g = ((a >> 8) & 255) + (((b >> 8) & 255) - ((a >> 8) & 255)) * t;
  const c = (a & 255) + ((b & 255) - (a & 255)) * t;
  return ((r & 255) << 16) | ((g & 255) << 8) | (c & 255);
}
