// SPDX-License-Identifier: MPL-2.0

/**
 * O GRANDE HALL do castelo central (A2-3; DEC-P073), todo por código (DEC-P007), desenhado lado a lado com as
 * referências do Alcy (`portal-ekfrase/referencias/castelo-central/grande-hal-01.png` e `-02.png`; só inspiração,
 * nada delas entra no Git). A planta está em `central.ts` (`GRANDE_HALL`); aqui só o desenho.
 *
 * - `pintarGrandeHall` pinta o salão inteiro por cima do chão comum: a parede do fundo (11 ladrilhos de face: os
 *   vitrais em lanceta, a rosácea, os estandartes e as tapeçarias; a galeria com a balaustrada e a cornija; embaixo
 *   dela a arcada, com os vestíbulos das portas, as colunas, os estandartes e as arandelas), a escadaria imperial (o
 *   lance do meio com a passadeira, o patamar e os dois braços que sobem à galeria; em obras, o cordão de veludo), o
 *   piso de lajes polidas com os medalhões embutidos e o reflexo dos vitrais, o tapete em cruz com a rosa dos ventos,
 *   as paredes dos lados (vistas de cima) e o parapeito de baixo, com os degraus da saída.
 * - Os objetos do salão (sprites): o mapa (o quadro do castelo, de moldura dourada), as colunas, os lustres, as
 *   armaduras, os candelabros, as urnas (pinheirinho ou flores) e os bancos de veludo. As colunas, os lustres e os
 *   candelabros servem também às outras salas do castelo (`salao.ts` despacha).
 */
import { C } from './cores';
import { T } from './chao';
import { GRANDE_HALL } from './central';
import { altura, ladrilho, largura, type Cena, type Objeto } from './mundo';
import type { Pincel } from './objetos';
import { acender, vela } from './fogo';
import { Buf, h, luz, mistura, rgb, ruido, type RGB } from './pixels';

const pal = (...c: string[]): RGB[] => c.map(rgb);
// As rampas saíram das cores medidas na referência (tudo puxa para o laranja morno da luz das velas e dos vitrais).
/** Arenito das paredes (sombra funda → brilho). */
const PEDRA = pal('#2a170c', '#45250f', '#633714', '#82491a', '#a05e24', '#bc7a34', '#d49748', '#e8b664', '#f6d690');
/** As lajes polidas do piso. */
const PISO = pal('#3a2010', '#5a3418', '#7a4a22', '#94602e', '#ab723d', '#bf843f', '#d39a52', '#e6b064', '#f6ca80');
/** Mármore creme (colunas, balaústres, degraus). */
const CREME = pal('#3a1e10', '#653818', '#8a5428', '#ae7038', '#cc8c4c', '#e0a660', '#f0c482', '#fbe2b2');
const OURO = pal('#3a1404', '#6e2a06', '#98480c', '#c4741a', '#e8a830', '#f8d860', '#fff2a8');
/** O veludo vermelho (tapete, bancos, tapeçarias). */
const RUBI = pal('#3a0806', '#5e0e0a', '#7e1410', '#9c1c12', '#b42416', '#c82e1a', '#de4a26');
const PETROLEO = pal('#0a2026', '#103640', '#184c58', '#226472', '#307c8a', '#4c9aa6');
const ACO = pal('#1c1a20', '#34343e', '#545660', '#787c86', '#9ea2aa', '#c8ccd0', '#f0f0ec');
const VIDROS = pal('#b8322a', '#2c64b0', '#e0ae2a', '#3a9656', '#8a48b0', '#d8662e', '#46a6d8', '#6a4ac0');
const CHUMBO = rgb('#1c1620');
const VELA = rgb('#f6efd8');
/** As rampas que as portas e os corredores (`salao.ts`) usam também: a mesma luz morna. */
export const TINTAS = { PEDRA, PISO, CREME, OURO, RUBI, ACO, PETROLEO } as const;

// ---------------------------------------------------------------- a geometria do salão (em pixels de arte)

const G = GRANDE_HALL;
const W = G.L * T;
const FUNDO = G.fundo * T; // onde a parede encontra o piso
const BAIXO_DO_SALAO = (G.A - 1) * T; // o parapeito de baixo
const MEIO = W / 2;
const GAL = 58; // o corrimão da galeria
const FAIXA = GAL + 22; // a cornija da galeria
const SOB = FAIXA + 10; // a parede embaixo da galeria começa aqui
const PAT = G.lance.y * T; // o patamar (96)
const LANCE = { x0: 276, x1: 364, topo: PAT + T }; // o lance do meio (anda-se de 288 a 352)
/** O braço esquerdo: o corrimão sai do patamar (x `baixo`, altura PAT) e chega à galeria (x `alto`, altura GAL). */
const BRACO = { alto: 198, baixo: 262 };
const JANELAS = [96, 196, W - 196, W - 96];
const TAPETE = { x0: G.tapete.x * T, x1: (G.tapete.x + G.tapete.w) * T, y0: G.lado.y * T, y1: (G.lado.y + 2) * T };
const PASSADEIRA = { x0: MEIO - 20, x1: MEIO + 20 }; // a passadeira da escada

// ---------------------------------------------------------------- utilidades

const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
/** O tom `v` da rampa, pontilhado em 4 × 4 (passa de um tom ao outro sem faixa, como na pixel art à mão). */
export function tom(r: readonly RGB[], v: number, x: number, y: number, d = 0.85): RGB {
  const b = (BAYER[((y & 3) << 2) | (x & 3)]! + 0.5) / 16 - 0.5;
  return r[Math.max(0, Math.min(r.length - 1, Math.round(v + b * d)))]!;
}

/** Cantaria de arenito: fiadas de 7 px, blocos de 12 a 16, a junta escura embaixo e à direita, a aresta clara em cima. */
export function cantaria(X: number, Y: number, v0: number): RGB {
  const fila = Math.floor(Y / 7);
  const larg = 12 + Math.floor(h(fila, 0, 701) * 3) * 2;
  const off = Math.floor(h(fila, 1, 702) * larg);
  const bx = Math.floor((X + off) / larg);
  const ix = (X + off) % larg;
  const iy = Y - fila * 7;
  if (iy === 6 || ix === larg - 1) return tom(PEDRA, v0 - 2.3, X, Y, 0.5);
  let v = v0 + (h(bx, fila, 703) - 0.5) * 1.3 + (ruido(X, Y, 4, 704) - 0.5) * 0.8;
  if (iy === 0 || ix === 0) v += 0.9;
  else if (iy === 5) v -= 0.4;
  return tom(PEDRA, v, X, Y);
}

/** Um arco ogival (o das lancetas): (x, y) dentro do vão de largura `w`, com a ponta em y = 0? */
function naLanceta(x: number, y: number, w: number): boolean {
  if (x < 0 || x >= w || y < 0) return false;
  const arco = Math.round(w * 0.86);
  if (y >= arco) return true;
  const r = w - 0.5;
  return Math.hypot(x + 0.5 - w, y + 0.5 - arco) <= r && Math.hypot(x + 0.5, y + 0.5 - arco) <= r;
}

/** A flor-de-lis (9 × 12), em ouro: o lado esquerdo mais claro. */
const LIS = [
  '....#....',
  '...###...',
  '...###...',
  '.#.###.#.',
  '##.###.##',
  '#..###..#',
  '##.###.##',
  '.#######.',
  '#########',
  '...###...',
  '..#.#.#..',
  '.##.#.##.',
];
export function florDeLis(b: Buf, cx: number, y0: number): void {
  LIS.forEach((linha, y) =>
    [...linha].forEach((ch, x) => {
      if (ch !== '#') return;
      b.px(cx - 4 + x, y0 + y, OURO[y === 8 ? 4 : x < 4 ? 5 : x === 4 ? 4 : 3]!);
    }),
  );
}

/** Um estandarte comprido: a vara dourada, o pano com as dobras, a barra dourada, a flor-de-lis e a franja em V. */
export function estandarte(b: Buf, cx: number, y0: number, w: number, alto: number, cor: readonly RGB[]): void {
  const x0 = Math.round(cx - w / 2);
  b.ret(x0 - 3, y0, w + 6, 2, OURO[3]!);
  b.ret(x0 - 3, y0, w + 6, 1, OURO[5]!);
  for (const fx of [x0 - 4, x0 + w + 3]) {
    b.px(fx, y0, OURO[5]!);
    b.px(fx, y0 + 1, OURO[2]!);
  }
  const ponta = Math.round(w * 0.45);
  for (let y = 2; y < alto; y++) {
    for (let x = 0; x < w; x++) {
      const meio = Math.abs(x + 0.5 - w / 2);
      if (y >= alto - ponta && meio < y - (alto - ponta)) continue; // o corte em V
      const borda = x === 0 || x === w - 1;
      const barra = x === 1 || x === w - 2;
      let v = 3 + Math.sin((x / w) * Math.PI * 3) * 0.5 - (x / w) * 1.2 + (y < 6 ? 0.4 : 0);
      if (borda) v = 0.8;
      const c = barra ? OURO[y % 3 === 0 ? 4 : 3]! : tom(cor, v, cx + x, y0 + y);
      b.px(x0 + x, y0 + y, c);
    }
  }
  florDeLis(b, Math.round(cx - 0.5), y0 + Math.round(alto * 0.36));
  // a franja dourada, seguindo o V
  for (let x = 1; x < w - 1; x++) {
    const meio = Math.abs(x + 0.5 - w / 2);
    const y = alto - ponta + Math.floor(meio) - 1;
    if (meio >= ponta - 1) continue;
    b.px(x0 + x, y0 + y + 1, OURO[x % 2 ? 5 : 3]!);
    b.px(x0 + x, y0 + y + 2, OURO[2]!);
  }
}

/** A tapeçaria vermelha dos cantos, com a barra dourada e a flor-de-lis grande. */
function tapecaria(b: Buf, cx: number, y0: number, w: number, alto: number): void {
  const x0 = Math.round(cx - w / 2);
  b.ret(x0 - 3, y0, w + 6, 2, OURO[3]!);
  b.ret(x0 - 3, y0, w + 6, 1, OURO[5]!);
  for (let y = 2; y < alto; y++) {
    for (let x = 0; x < w; x++) {
      const d = Math.min(x, w - 1 - x, alto - 1 - y, y - 2);
      let c: RGB;
      if (d === 0) c = RUBI[1]!;
      else if (d === 2 || d === 3) c = OURO[(x + y) % 4 === 0 ? 5 : 3]!;
      else c = tom(RUBI, 3.4 + Math.sin((x / w) * Math.PI * 4) * 0.45 - (x / w) * 0.9 + (ruido(x, y, 3, 720) - 0.5) * 0.6, x, y);
      b.px(x0 + x, y0 + y, c);
    }
  }
  // a flor-de-lis no meio, em dobro
  LIS.forEach((linha, y) =>
    [...linha].forEach((ch, x) => {
      if (ch !== '#') return;
      const c = OURO[y === 8 ? 4 : x < 4 ? 5 : 3]!;
      b.ret(Math.round(cx) - 9 + x * 2, y0 + 10 + y * 2, 2, 2, c);
    }),
  );
  for (let x = 0; x < w; x += 2) b.ret(x0 + x, y0 + alto, 1, 3, OURO[x % 4 ? 4 : 2]!);
}

/** A arandela de parede: a chapa dourada, o copinho e a vela (acesa à noite: `fogo.ts`); a luz em volta. */
export function arandela(b: Buf, x: number, y: number): void {
  b.elipse(x + 0.5, y + 9, 3, 6, OURO[2]!);
  b.elipse(x, y + 8, 2, 4, OURO[4]!);
  b.ret(x - 3, y + 5, 7, 2, OURO[3]!);
  b.ret(x - 3, y + 5, 7, 1, OURO[5]!);
  b.ret(x - 1, y - 1, 3, 6, VELA, 1, true);
  b.px(x - 1, y - 1, rgb('#d8ccb0'), 1, true);
  vela(b, x, y - 1);
  b.brilho(x + 0.5, y + 2, 36, C.luzQuente, 0.55);
  b.brilho(x + 0.5, y - 2, 16, C.luzQuente, 0.18);
}

// ---------------------------------------------------------------- o salão

export function pintarGrandeHall(b: Buf, cena: Cena): void {
  piso(b, cena);
  for (const [cx, rx] of [[100, 46], [250, 30]] as const) {
    medalhao(b, cx, 318, rx, rx === 46 ? 40 : 30);
    medalhao(b, W - cx, 318, rx, rx === 46 ? 40 : 30);
  }
  tapete(b, cena);
  reflexos(b, cena);
  paredeDoFundo(b);
  escadaria(b, cena);
  lados(b, cena);
  parapeito(b, cena);
}

/** Uma laje polida (12 px): cada uma com o seu tom, os veios, a aresta clara em cima e à esquerda. */
export function laje(X: number, Y: number): RGB {
  const L = 12;
  const tx = Math.floor(X / L);
  const ty = Math.floor(Y / L);
  const ix = X - tx * L;
  const iy = Y - ty * L;
  const quente = h(tx, ty, 615);
  if (ix === 0 || iy === 0) return tom(PISO, 2.2 + quente * 0.6, X, Y, 0.4);
  // cada laje com o seu tom (umas escuras, outras claras), os veios e o brilho do polimento no canto de cima
  let v = 4.4 + (h(tx, ty, 612) - 0.5) * 2.6 + (ruido(X, Y, 5, 613) - 0.5) * 0.9;
  if (Math.abs(Math.sin((X * 0.7 + Y) * 0.2 + ruido(X, Y, 9, 614) * 7)) < 0.07) v -= 1;
  if (ix === 1 || iy === 1) v += 0.9;
  else if (ix === L - 1 || iy === L - 1) v -= 0.7;
  if (ix + iy < 7 && ix > 1 && iy > 1 && h(tx, ty, 616) > 0.5) v += 0.7;
  return tom(PISO, v, X, Y);
}

function piso(b: Buf, cena: Cena): void {
  for (let Y = FUNDO; Y < BAIXO_DO_SALAO; Y++) {
    for (let X = T; X < W - T; X++) {
      const l = ladrilho(cena, X >> 4, Y >> 4);
      if (l === 'W' || l === 'e') continue;
      b.px(X, Y, laje(X, Y));
    }
  }
}

/**
 * Um medalhão embutido no piso (a referência 1): a moldura quadrada de mosaico (quadradinhos escuros com pontos de
 * ouro, entre dois filetes dourados) e, dentro, o losango com a estrela de oito pontas.
 */
function medalhao(b: Buf, cx: number, cy: number, rx: number, ry: number): void {
  for (let y = -ry; y <= ry; y++) {
    for (let x = -rx; x <= rx; x++) {
      const X = cx + x;
      const Y = cy + y;
      const d = Math.min(rx - Math.abs(x), ry - Math.abs(y));
      let c: RGB | null = null;
      if (d === 0 || d === 7) c = OURO[x < 0 || y < 0 ? 4 : 3]!;
      else if (d < 7) {
        const ao = d === rx - Math.abs(x) ? Y : X;
        const q = Math.floor((ao + 400) / 4) % 2;
        c = d === 1 || d === 6 ? PISO[2]! : q ? tom(PISO, 2.6, X, Y) : (ao & 3) === 1 && (d === 3 || d === 4) ? OURO[5]! : tom(PISO, 5.4, X, Y);
      } else {
        const u = Math.abs(x) / (rx - 8);
        const v = Math.abs(y) / (ry - 8);
        const los = u + v;
        if (Math.abs(los - 0.95) < 0.035) c = OURO[4]!;
        else if (los < 0.95) {
          const ang = Math.atan2(y / (ry - 8), x / (rx - 8));
          const r = Math.hypot(u, v);
          const p4 = Math.abs(Math.cos(2 * ang)) ** 6;
          const p8 = Math.abs(Math.sin(2 * ang)) ** 8;
          if (r < 0.1) c = OURO[2]!;
          else if (r < 0.7 * (0.16 + 0.84 * p4)) c = OURO[(x >= 0) !== (y >= 0) ? 5 : 3]!;
          else if (r < 0.42 * (0.2 + 0.8 * p8)) c = OURO[(x >= 0) !== (y >= 0) ? 3 : 4]!;
          else if (Math.abs(r - 0.78) < 0.04) c = OURO[2]!;
          else c = tom(PISO, 4.8 + (h(X >> 3, Y >> 3, 640) - 0.5) * 0.8 - r * 0.8, X, Y);
        } else c = tom(PISO, 2.8 + (h((X + 2) >> 3, (Y + 2) >> 3, 641) - 0.5) * 0.9, X, Y);
      }
      b.px(X, Y, c);
    }
  }
}

/** O veludo de um tapete: a textura funda do pelo. */
export function veludo(X: number, Y: number, v0: number, r: readonly RGB[] = RUBI): RGB {
  return tom(r, v0 + (ruido(X, Y, 3, 650) - 0.5) * 1.1 + (ruido(X, Y, 11, 651) - 0.5) * 0.6, X, Y);
}

/** A barra de um tapete, a `d` px da borda (`ao` corre ao longo dela): filete escuro, barra dourada com o desenho, filete. */
export function barra(d: number, ao: number, X: number, Y: number, v0: number, r: readonly RGB[] = RUBI): RGB | null {
  if (d === 0) return r[0]!;
  if (d === 1 || d === 4) return OURO[2]!;
  if (d === 2 || d === 3) return OURO[((ao >> 1) + d) % 3 === 0 ? 3 : 5]!;
  if (d === 5) return r[1]!;
  if (d === 8) return (ao & 1) === 0 ? OURO[3]! : veludo(X, Y, v0, r);
  return null;
}

function tapete(b: Buf, cena: Cena): void {
  for (let Y = FUNDO; Y < BAIXO_DO_SALAO; Y++) {
    for (let X = T; X < W - T; X++) {
      if (ladrilho(cena, X >> 4, Y >> 4) !== 'r') continue;
      const dv = X >= TAPETE.x0 && X < TAPETE.x1 ? Math.min(X - TAPETE.x0, TAPETE.x1 - 1 - X) : -1;
      const dh = Y >= TAPETE.y0 && Y < TAPETE.y1 ? Math.min(Y - TAPETE.y0, TAPETE.y1 - 1 - Y) : -1;
      const d = Math.max(dv, dh);
      // no cruzamento, a barra que conta é a do braço que segue (a outra some)
      const ao = d === dv ? Y : X;
      b.px(X, Y, barra(d, ao, X, Y, 3.4) ?? veludo(X, Y, 3.4));
    }
  }
  // um pequeno desenho no meio do pelo: losangos dourados espaçados ao longo de cada braço
  for (let Y = FUNDO + 12; Y < BAIXO_DO_SALAO - 4; Y += 22) losanguinho(b, MEIO, Y);
  for (let X = 40; X < W - 40; X += 26) if (Math.abs(X - MEIO) > 46) losanguinho(b, X, (TAPETE.y0 + TAPETE.y1) / 2);
  rosaDosVentos(b, MEIO, (TAPETE.y0 + TAPETE.y1) / 2, 27);
  // os tapetes que saem das portas para o salão
  for (const d of [G.retratos, G.fundoPorta]) {
    const cx = d.x * T + d.w * 8;
    for (let Y = FUNDO; Y < FUNDO + 14; Y++) {
      for (let X = cx - 17; X < cx + 17; X++) {
        const dd = Math.min(X - (cx - 17), cx + 16 - X, FUNDO + 13 - Y);
        b.px(X, Y, barra(dd, dd === FUNDO + 13 - Y ? X : Y, X, Y, 3.1) ?? veludo(X, Y, 3.1));
      }
    }
  }
}

function losanguinho(b: Buf, cx: number, cy: number): void {
  for (let y = -3; y <= 3; y++) for (let x = -3; x <= 3; x++) if (Math.abs(x) + Math.abs(y) <= 3) b.px(cx + x, cy + y, OURO[Math.abs(x) + Math.abs(y) === 3 ? 3 : x + y < 0 ? 5 : 4]!);
  b.px(cx, cy, RUBI[2]!);
}

/** A rosa dos ventos no cruzamento do tapete: dois aros dourados, as quatro pontas grandes e as quatro pequenas. */
function rosaDosVentos(b: Buf, cx: number, cy: number, r: number): void {
  for (let y = -r - 1; y <= r + 1; y++) {
    for (let x = -r - 1; x <= r + 1; x++) {
      const d = Math.hypot(x, y);
      if (d > r + 1) continue;
      const ang = Math.atan2(y, x);
      const p4 = Math.abs(Math.cos(2 * ang)) ** 10;
      const p8 = Math.abs(Math.sin(2 * ang)) ** 10;
      // o lado de cada ponta: metade clara, metade escura (a luz de cima e da esquerda)
      const lado = Math.sin(4 * ang) > 0;
      let c: RGB | null = null;
      if (Math.abs(d - r) < 0.9) c = OURO[4]!;
      else if (Math.abs(d - r + 3) < 0.6) c = OURO[2]!;
      else if (d < (r - 2) * (0.12 + 0.88 * p4)) c = OURO[lado ? 5 : 3]!;
      else if (d < (r - 9) * (0.15 + 0.85 * p8)) c = OURO[lado ? 4 : 2]!;
      else if (Math.abs(d - r * 0.42) < 0.6) c = OURO[3]!;
      if (c) b.px(cx + x, cy + y, c);
    }
  }
  b.elipse(cx, cy, 2.5, 2.5, OURO[6]!);
}

/** O brilho do piso polido: o reflexo dos vitrais perto da parede e as manchas coloridas da luz que entra por eles. */
function reflexos(b: Buf, cena: Cena): void {
  const forte = b.noite ? 0.12 : 0.5;
  for (let Y = FUNDO; Y < BAIXO_DO_SALAO; Y++) {
    for (let X = T; X < W - T; X++) {
      const l = ladrilho(cena, X >> 4, Y >> 4);
      if (l === 'W' || l === 'e' || l === 'r') continue;
      const t = (Y - FUNDO) / 80;
      // o reflexo das lancetas, logo abaixo de cada uma, apagando para a frente
      for (const cx of JANELAS) {
        const dx = Math.abs(X - cx);
        if (dx > 11 || t >= 1) continue;
        const k = Math.floor(h(X >> 2, (Y - FUNDO) >> 2, 790) * VIDROS.length);
        b.px(X, Y, luz(VIDROS[k]!, 0.25), forte * (1 - t) ** 1.6 * (1 - dx / 12));
      }
    }
  }
  // os reflexos coloridos da luz dos vitrais no piso polido: riscos em pé, como na referência (dos lados, perto das
  // paredes, e no meio, entre as colunas)
  const zonas = [[20, FUNDO + 6, 128, 150], [W - 148, FUNDO + 6, 128, 150], [140, 290, 100, 120], [W - 240, 290, 100, 120]] as const;
  for (const [zx, zy, zw, zh] of zonas) {
    for (let X = zx; X < zx + zw; X++) {
      const s = Math.floor(X / 5);
      if (h(s, zy, 794) < 0.4) continue;
      const k = Math.floor(h(s, 1, 795) * VIDROS.length);
      const y0 = zy + h(s, 2, 796) * zh * 0.55;
      const len = 10 + h(s, 3, 797) * zh * 0.28;
      const borda = Math.min(1, (X - zx) / 20, (zx + zw - X) / 20);
      const miolo = X % 5 === 1 || X % 5 === 2;
      for (let Y = Math.round(y0); Y < y0 + len; Y++) {
        const l = ladrilho(cena, X >> 4, Y >> 4);
        if (l === 'W' || l === 'e' || l === 'r') continue;
        const t = (Y - y0) / len;
        b.px(X, Y, luz(VIDROS[k]!, miolo ? 0.6 : 0.4), Math.sin(t * Math.PI) * borda * (b.noite ? 0.1 : miolo ? 0.6 : 0.4));
      }
    }
  }
  // o brilho do piso polido: a luz morna das janelas, mais forte perto da parede e dos lados
  if (!b.noite) {
    for (const cx of JANELAS) b.brilho(cx, FUNDO + 28, 70, rgb('#ffc070'), 0.32, true);
    for (const [x, y] of [[60, 300], [W - 60, 300], [MEIO, 330]] as const) b.brilho(x, y, 120, rgb('#ffb060'), 0.14, true);
  } else {
    // à noite, a luz das velas e das lareiras esquenta o salão inteiro
    for (const [x, y, r] of [[152, 240, 200], [W - 152, 240, 200], [MEIO, 300, 260], [40, 200, 110], [W - 40, 200, 110]] as const) b.brilho(x, y, r, C.luzQuente, 0.3);
  }
  // a sombra no pé da parede do fundo
  for (let Y = FUNDO; Y < FUNDO + 7; Y++) for (let X = T; X < W - T; X++) b.tom(X, Y, -0.22 * (1 - (Y - FUNDO) / 7));
}

// ---------------------------------------------------------------- a parede do fundo

function paredeDoFundo(b: Buf): void {
  for (let Y = 0; Y < FUNDO; Y++) {
    // em cima, a sombra do teto alto; embaixo da galeria, a sombra dela, clareando para baixo
    const v0 = Y < 10 ? 2.2 + Y * 0.16 : Y < SOB ? 3.7 : 2.4 + ((Y - SOB) / (FUNDO - SOB)) * 1.6;
    for (let X = T; X < W - T; X++) b.px(X, Y, cantaria(X, Y, v0));
  }
  // ---- o andar de cima: pilastras, vitrais, rosácea, estandartes, tapeçarias ----
  for (const px of [52, 146, 250]) for (const x of [px, W - px]) pilastra(b, x, 0, GAL);
  JANELAS.forEach((cx, i) => lanceta(b, cx, 3, 22, GAL - 6, 760 + i));
  rosacea(b, MEIO, 16, 28);
  for (const x of [229, W - 229]) estandarte(b, x, 6, 18, 48, PETROLEO);
  for (const x of [32, W - 32]) tapecaria(b, x, 8, 26, 44);
  // ---- a galeria: a balaustrada e a cornija, dos dois lados (os braços da escada chegam nelas) ----
  galeria(b, T, BRACO.alto + 6);
  galeria(b, W - BRACO.alto - 6, W - T);
  // ---- embaixo da galeria ----
  for (const d of [G.retratos, G.fundoPorta]) vestibulo(b, d.x * T + d.w * 8);
  for (const x of [190, W - 190]) colunaEmbutida(b, x, SOB, FUNDO);
  for (const x of [31, W - 31]) estandarte(b, x, SOB + 6, 14, 32, PETROLEO);
  for (const x of [214, W - 214]) estandarte(b, x, SOB + 14, 14, 38, PETROLEO);
  for (const d of [G.retratos, G.fundoPorta]) {
    const cx = d.x * T + d.w * 8;
    arandela(b, cx - 40, SOB + 22);
    arandela(b, cx + 40, SOB + 22);
  }
  // a luz morna das arandelas e dos lustres na pedra (de dia também: a referência é toda dourada)
  if (!b.noite) {
    for (const d of [G.retratos, G.fundoPorta]) for (const dx of [-40, 40]) b.brilho(d.x * T + d.w * 8 + dx, SOB + 24, 34, rgb('#ff9a40'), 0.3, true);
    for (const x of [152, W - 152]) b.brilho(x, 70, 80, rgb('#ffa850'), 0.22, true);
  }
  // ---- o rodapé: a fiada de pedra grande onde a parede encontra o piso ----
  for (let X = T; X < W - T; X++) {
    if (X >= LANCE.x0 - 2 && X < LANCE.x1 + 2) continue;
    b.px(X, FUNDO - 6, tom(PEDRA, 6.4, X, FUNDO - 6));
    for (let Y = FUNDO - 5; Y < FUNDO - 1; Y++) b.px(X, Y, (X + 6) % 24 === 0 ? PEDRA[2]! : tom(PEDRA, 4.3 + (h((X + 6) / 24, 0, 705) - 0.5), X, Y));
    b.px(X, FUNDO - 1, PEDRA[1]!);
  }
}

/** Uma pilastra do andar de cima (entre os vitrais): o fuste com a luz da esquerda e o capitel dourado. */
function pilastra(b: Buf, cx: number, y0: number, y1: number): void {
  for (let y = y0; y < y1; y++) {
    for (let x = -5; x <= 5; x++) {
      const v = x === -5 ? 2.4 : x === 5 ? 1.6 : 5.4 - (x + 5) * 0.22;
      b.px(cx + x, y, tom(CREME, v + (ruido(cx + x, y, 5, 706) - 0.5) * 0.4, cx + x, y));
    }
  }
  b.ret(cx - 7, y0 + 2, 15, 3, OURO[3]!);
  b.ret(cx - 7, y0 + 2, 15, 1, OURO[5]!);
  b.ret(cx - 6, y0 + 5, 13, 1, OURO[1]!);
}

/** Uma lanceta: o vão ogival com a moldura de pedra, o vidro colorido em losangos de chumbo, o mainel, a travessa e o peitoril. */
function lanceta(b: Buf, cx: number, y0: number, w: number, y1: number, s: number): void {
  const x0 = Math.round(cx - w / 2);
  for (let y = -3; y < y1 - y0 + 1; y++) {
    for (let x = -3; x < w + 3; x++) {
      if (!naLanceta(x + 3, y + 3, w + 6)) continue;
      const X = x0 + x;
      const Y = y0 + y;
      const vidro = naLanceta(x, y, w) && Y < y1;
      if (!vidro) {
        b.px(X, Y, tom(CREME, x < w / 2 ? 6 : 3.4, X, Y));
        continue;
      }
      const u = x - y * 0.5;
      const v = x + y * 0.5;
      const mainel = x === Math.floor(w / 2) || x === Math.floor(w / 2) - 1;
      const chumbo = ((u % 5) + 5) % 5 === 0 || ((v % 5) + 5) % 5 === 0 || Y === y0 + 24;
      if (mainel) {
        b.px(X, Y, tom(CREME, x === Math.floor(w / 2) - 1 ? 5.4 : 3, X, Y));
        continue;
      }
      if (chumbo) {
        b.px(X, Y, CHUMBO);
        continue;
      }
      const k = Math.floor(h(Math.floor(u / 5), Math.floor(v / 5), s) * VIDROS.length);
      // o vidro: mais claro em cima (o céu atrás) e do lado de onde vem a luz
      b.px(X, Y, luz(VIDROS[k]!, b.noite ? -0.25 : 0.3 - (Y - y0) / (y1 - y0) / 3 + (x < w / 2 ? 0.08 : 0)));
    }
  }
  // o óculo na ponta do arco
  b.elipse(cx, y0 + 9, 3, 3, CHUMBO);
  b.elipse(cx, y0 + 9, 2, 2, luz(VIDROS[2]!, b.noite ? -0.2 : 0.35));
  // o peitoril
  b.ret(x0 - 4, y1 + 1, w + 8, 2, CREME[6]!);
  b.ret(x0 - 4, y1 + 3, w + 8, 1, CREME[1]!);
}

/** A rosácea: o vitral redondo do meio, em doze pétalas, com o aro de pedra (a parte de baixo fica atrás do mapa). */
function rosacea(b: Buf, cx: number, cy: number, r: number): void {
  for (let y = -r - 5; y <= r + 5; y++) {
    for (let x = -r - 5; x <= r + 5; x++) {
      const d = Math.hypot(x, y);
      if (d > r + 5) continue;
      const X = cx + x;
      const Y = cy + y;
      if (Y < 0) continue;
      if (d > r) {
        const bloco = Math.floor(((Math.atan2(y, x) + Math.PI) / (2 * Math.PI)) * 24);
        b.px(X, Y, d > r + 4 ? PEDRA[2]! : tom(CREME, (x + y < 0 ? 5.6 : 3.4) - (bloco % 2) * 0.5, X, Y));
        continue;
      }
      const ang = Math.atan2(y, x);
      const fr = ((ang + Math.PI) / (2 * Math.PI)) * 12;
      const setor = Math.floor(fr);
      const raio = Math.abs(fr - setor - 0.5) > 0.44;
      let c: RGB;
      if (raio && d > r * 0.3) c = CHUMBO;
      else if (Math.abs(d - r * 0.3) < 0.8 || Math.abs(d - r * 0.66) < 0.8 || Math.abs(d - r + 0.5) < 0.7) c = CHUMBO;
      else if (d < r * 0.3) c = d < r * 0.14 ? OURO[5]! : VIDROS[setor % 2 ? 4 : 1]!;
      else if (d < r * 0.66) c = VIDROS[[1, 7, 6, 4][setor % 4]!]!;
      else {
        // as pétalas de fora: o miolo claro, a ponta mais escura
        const p = Math.abs(fr - setor - 0.5);
        c = p < 0.18 ? VIDROS[2]! : VIDROS[setor % 3 === 0 ? 0 : setor % 3 === 1 ? 4 : 1]!;
      }
      b.px(X, Y, c === CHUMBO ? c : luz(c, b.noite ? -0.25 : 0.25 - (y + r) / (2 * r) / 4));
    }
  }
}

/** Um balaústre (12 px de alto) em (cx, y0): capitel, pescoço, a barriga do vaso e a base; a luz da esquerda. */
function balaustre(b: Buf, cx: number, y0: number, alto = 12): void {
  for (let y = 0; y < alto; y++) {
    const t = y / (alto - 1);
    const hw = t < 0.1 ? 2 : t < 0.28 ? 1 : t < 0.68 ? 2.4 : t < 0.82 ? 1.2 : 2;
    for (let x = -Math.round(hw); x <= Math.round(hw); x++) {
      const v = x < 0 ? 6.4 : x === 0 ? 5.4 : x === Math.round(hw) ? 2.6 : 4;
      b.px(cx + x, y0 + y, tom(CREME, v, cx + x, y0 + y, 0.5));
    }
  }
}

/** A galeria do 1º andar, de x0 a x1: o corrimão, os balaústres, a base, os pilares com os pomos e a cornija. */
function galeria(b: Buf, x0: number, x1: number): void {
  for (let X = x0; X < x1; X++) {
    // atrás dos balaústres, o piso da galeria na sombra
    for (let Y = GAL + 4; Y < GAL + 18; Y++) b.tom(X, Y, -0.32);
    b.px(X, GAL, CREME[7]!);
    b.px(X, GAL + 1, CREME[6]!);
    b.px(X, GAL + 2, tom(CREME, 5.2, X, GAL + 2));
    b.px(X, GAL + 3, CREME[2]!);
    b.px(X, GAL + 18, CREME[6]!);
    b.px(X, GAL + 19, tom(CREME, 4.6, X, GAL + 19));
    b.px(X, GAL + 20, tom(CREME, 4.2, X, GAL + 20));
    b.px(X, GAL + 21, CREME[1]!);
    // a cornija: o filete dourado, a faixa com os dentículos, a sombra embaixo
    b.px(X, FAIXA, OURO[4]!);
    b.px(X, FAIXA + 1, OURO[2]!);
    for (let Y = FAIXA + 2; Y < FAIXA + 7; Y++) b.px(X, Y, Y >= FAIXA + 4 && X % 4 < 2 ? CREME[2]! : tom(CREME, 5 - (Y - FAIXA - 2) * 0.3, X, Y));
    b.px(X, FAIXA + 7, OURO[3]!);
    b.px(X, FAIXA + 8, PEDRA[1]!);
    b.px(X, FAIXA + 9, PEDRA[2]!);
  }
  for (let X = x0 + 5; X < x1 - 4; X += 7) balaustre(b, X, GAL + 5);
  // os pilares: nas pontas e no meio; nas pontas de dentro, a urna com o pinheirinho (a referência 1)
  const pilares = [x0, Math.round((x0 + x1) / 2) - 5, x1 - 11].filter((x) => x >= T || x0 > T);
  for (const px of pilares) {
    for (let Y = GAL - 6; Y < GAL + 22; Y++) {
      for (let x = 0; x < 11; x++) {
        const tampa = Y < GAL - 3;
        const v = tampa ? (Y === GAL - 6 ? 7 : 6) : x === 0 ? 6.2 : x >= 9 ? 2.6 : 4.8;
        b.px(px + x, Y, tom(CREME, v, px + x, Y, 0.5));
      }
    }
    b.ret(px + 2, GAL + 1, 7, 15, CREME[3]!);
    b.ret(px + 3, GAL + 2, 5, 13, CREME[5]!);
    b.elipse(px + 5.5, GAL - 10, 3.5, 3.5, OURO[3]!);
    b.elipse(px + 5, GAL - 11, 2, 2, OURO[5]!);
    b.px(px + 5, GAL - 14, OURO[5]!);
  }
}

/** A coluna embutida que segura a galeria: capitel dourado, fuste de mármore, base dourada e plinto. */
function colunaEmbutida(b: Buf, cx: number, y0: number, y1: number): void {
  for (let y = y0; y < y1; y++) {
    const capitel = y < y0 + 7;
    const base = y >= y1 - 12;
    const hw = capitel ? 9 - Math.floor((y - y0) / 2) : base ? (y >= y1 - 8 ? 9 : 8) : 6;
    for (let x = -hw; x <= hw; x++) {
      const u = x / hw;
      let c: RGB;
      if (capitel) c = OURO[(x + y) % 3 === 0 ? 2 : u < 0 ? 5 : 3]!;
      else if (base && y < y1 - 8) c = OURO[y === y1 - 11 ? 5 : u < 0 ? 4 : 2]!;
      else if (base) c = tom(CREME, y === y1 - 8 ? 6.6 : u < -0.6 ? 6 : u > 0.6 ? 3 : 4.8, cx + x, y);
      else {
        let v = 5.8 - u * 1.8 - u * u * 1.6;
        if (Math.abs(Math.sin((y + x * 3) * 0.13 + ruido(cx + x, y, 6, 707) * 4)) < 0.06) v -= 1;
        c = tom(CREME, v, cx + x, y);
      }
      b.px(cx + x, y, c);
    }
  }
}

/** O vestíbulo de uma porta (a referência): o arco de aduelas com a pedra-chave e, dentro, o fundo na sombra. */
function vestibulo(b: Buf, cx: number): void {
  const R = 30;
  const r = 24;
  const ys = SOB + 32;
  for (let Y = ys - R - 1; Y < FUNDO; Y++) {
    for (let X = cx - R; X <= cx + R; X++) {
      const dx = X - cx + 0.5;
      const dy = Y < ys ? ys - Y : 0;
      const d = Y < ys ? Math.hypot(dx, dy) : Math.abs(dx);
      if (d > R) continue;
      if (d <= r) {
        // o fundo do vestíbulo: escuro em cima, e as paredes de dentro (a da esquerda recebe a luz)
        let v = 1.2 + ((Y - (ys - r)) / (FUNDO - ys + r)) * 1.6;
        if (dx < -r + 6) v += 1.2;
        else if (dx > r - 5) v -= 0.4;
        b.px(X, Y, tom(PEDRA, v, X, Y));
        continue;
      }
      // as aduelas (no arco) e as ombreiras (embaixo), em blocos com junta
      const a = Y < ys ? Math.atan2(dy, dx) : 0;
      const junta = Y < ys ? Math.abs(((a / Math.PI) * 11) % 1) < 0.12 : (Y - ys) % 9 === 0;
      const v = (dx < 0 ? 6.4 : 4.2) - (d - r) * 0.15;
      b.px(X, Y, junta ? PEDRA[3]! : tom(PEDRA, v, X, Y));
    }
  }
  // a pedra-chave, com o escudinho
  b.ret(cx - 4, ys - R - 3, 9, 10, tom(PEDRA, 7, cx, ys - R));
  b.ret(cx - 4, ys - R - 3, 9, 1, PEDRA[8]!);
  b.ret(cx + 4, ys - R - 2, 1, 9, PEDRA[3]!);
  b.ret(cx - 2, ys - R, 5, 4, OURO[3]!);
  b.px(cx, ys - R + 4, OURO[3]!);
}

// ---------------------------------------------------------------- a escadaria

/** O corrimão de um braço, em x (o esquerdo; o direito é o espelho). */
const corrimao = (x: number) => GAL + ((x - BRACO.alto) * (PAT - GAL)) / (BRACO.baixo - BRACO.alto);

function escadaria(b: Buf, cena: Cena): void {
  const obras = cena.objetos.some((o) => o.tipo === 'escadaria' && o.estado === 'obras');
  for (const lado of [-1, 1] as const) braco(b, lado, obras);
  patamar(b);
  lance(b);
  // os pedestais: no pé do lance (os grandes) e no patamar (onde os braços começam)
  for (const lado of [-1, 1] as const) {
    pedestal(b, MEIO + lado * 52, 144, 26, FUNDO + 3, 7);
    pedestal(b, MEIO + lado * 62, PAT - 12, 16, PAT + 6, 5);
  }
}

/** Um braço da escada: o corrimão inclinado, os balaústres, a viga de pedra e a sombra embaixo dela. */
function braco(b: Buf, lado: -1 | 1, obras: boolean): void {
  const px = (k: number) => (lado < 0 ? k : W - 1 - k);
  // embaixo do braço, a parede na sombra dele
  for (let k = BRACO.alto; k <= BRACO.baixo + 4; k++) {
    const y0 = Math.round(corrimao(k));
    for (let Y = y0 + 30; Y < y0 + 40 && Y < FUNDO; Y++) b.tom(px(k), Y, -0.3 * (1 - (Y - y0 - 30) / 10));
  }
  for (let k = BRACO.alto; k <= BRACO.baixo; k++) {
    const X = px(k);
    const y0 = Math.round(corrimao(k));
    // os degraus aparecem atrás dos balaústres: piso claro, espelho escuro
    for (let Y = y0 + 4; Y < y0 + 16; Y++) {
      const degrau = (Y - y0 + Math.floor((k - BRACO.alto) * 0.6)) % 4;
      b.px(X, Y, tom(CREME, degrau === 0 ? 5.6 : degrau === 3 ? 2.2 : 3.4, X, Y));
    }
    b.px(X, y0, CREME[7]!);
    b.px(X, y0 + 1, CREME[6]!);
    b.px(X, y0 + 2, tom(CREME, 5.2, X, y0 + 2));
    b.px(X, y0 + 3, CREME[2]!);
    // a viga: a face lateral da escada, em blocos inclinados
    for (let Y = y0 + 16; Y < y0 + 27; Y++) {
      const j = Y - y0 - 16;
      const junta = (k - BRACO.alto + j) % 18 === 0;
      const v = j === 0 ? 6.6 : j === 10 ? 1.8 : junta ? 2.6 : 5 - j * 0.12;
      b.px(X, Y, tom(CREME, v, X, Y));
    }
    for (let Y = y0 + 27; Y < y0 + 30; Y++) b.px(X, Y, PEDRA[1 + Y - y0 - 27]!);
  }
  for (let k = BRACO.alto + 4; k < BRACO.baixo - 2; k += 7) {
    const y0 = Math.round(corrimao(k));
    balaustre(b, px(k), y0 + 4, 12);
  }
  // em obras (a Ala da Vida ainda fechada): o cordão de veludo atravessado no começo do braço, entre dois postes
  if (obras) {
    const k0 = BRACO.baixo - 18;
    const k1 = BRACO.baixo - 4;
    for (let k = k0; k <= k1; k++) {
      const t = (k - k0) / (k1 - k0);
      const y = Math.round(corrimao(k)) - 4 + Math.round(Math.sin(t * Math.PI) * 4);
      b.px(px(k), y, RUBI[4]!);
      b.px(px(k), y + 1, RUBI[2]!);
    }
    for (const k of [k0, k1]) {
      const y = Math.round(corrimao(k));
      b.ret(px(k), y - 12, 1, 12, OURO[4]!);
      b.ret(px(k) + 1, y - 12, 1, 12, OURO[2]!);
      b.px(px(k), y - 13, OURO[6]!);
    }
  }
}

/** O patamar: lajes claras e a passadeira que o atravessa até a parede do mapa. */
function patamar(b: Buf): void {
  for (let Y = PAT; Y < LANCE.topo; Y++) {
    for (let X = MEIO - 64; X < MEIO + 64; X++) {
      const j = Y - PAT;
      let c: RGB = tom(CREME, j === 0 ? 2 : j === 1 ? 6.4 : 5.2 - j * 0.06 + (X % 16 === 0 ? -1.6 : 0) + (h(X >> 4, 0, 708) - 0.5) * 0.8, X, Y);
      if (X >= PASSADEIRA.x0 && X < PASSADEIRA.x1 && j > 1) {
        const d = Math.min(X - PASSADEIRA.x0, PASSADEIRA.x1 - 1 - X);
        c = d < 3 ? OURO[d === 1 ? 5 : 3]! : veludo(X, Y, 3.6);
      }
      b.px(X, Y, c);
    }
  }
}

/** O lance do meio: onze degraus de mármore, a passadeira com a barra dourada e as varetas, e os parapeitos. */
function lance(b: Buf): void {
  const passos = 11;
  const alto = (FUNDO - LANCE.topo) / passos;
  for (let i = 0; i < passos; i++) {
    const ya = Math.round(LANCE.topo + i * alto);
    const yb = Math.round(LANCE.topo + (i + 1) * alto);
    for (let Y = ya; Y < yb; Y++) {
      const j = Y - ya;
      const fim = yb - ya - 1;
      for (let X = LANCE.x0; X < LANCE.x1; X++) {
        const canto = X < LANCE.x0 + 5 || X >= LANCE.x1 - 5 ? -0.7 : 0;
        let c: RGB = tom(CREME, (j === 0 ? 7 : j < 3 ? 5.8 : j === fim ? 1.6 : 3.8 - (j - 3) * 0.4) + canto, X, Y);
        if (X >= PASSADEIRA.x0 && X < PASSADEIRA.x1) {
          const d = Math.min(X - PASSADEIRA.x0, PASSADEIRA.x1 - 1 - X);
          if (j === fim) c = OURO[4]!; // a vareta de latão no pé de cada degrau
          else if (d < 3) c = OURO[j < 3 ? (d === 1 ? 5 : 4) : 2]!;
          else c = veludo(X, Y, j < 3 ? 4.4 : 2.6 - (j - 3) * 0.3);
        }
        b.px(X, Y, c);
      }
    }
  }
  // os parapeitos dos lados: maciços, com a capa de cima e a face de dentro (a da direita recebe a luz)
  for (const lado of [-1, 1] as const) {
    const x0 = lado < 0 ? LANCE.x0 - 10 : LANCE.x1;
    for (let Y = PAT + 2; Y < FUNDO; Y++) {
      for (let x = 0; x < 10; x++) {
        const fora = lado < 0 ? x < 2 : x > 7;
        const capa = lado < 0 ? x >= 2 && x < 6 : x >= 4 && x < 8;
        const v = fora ? (lado < 0 ? 5.6 : 2.6) : capa ? (x === (lado < 0 ? 2 : 4) ? 7 : 6.2) : lado < 0 ? 3.2 : 4.8;
        const junta = (Y - PAT) % 12 === 0 && !capa;
        b.px(x0 + x, Y, junta ? CREME[2]! : tom(CREME, v, x0 + x, Y));
      }
    }
  }
}

/** Um pedestal quadrado com o painel rebaixado e o pomo dourado em cima: da altura y0 ao pé em y1. */
function pedestal(b: Buf, cx: number, y0: number, w: number, y1: number, rPomo: number): void {
  const x0 = Math.round(cx - w / 2);
  for (let Y = y0; Y < y1; Y++) {
    for (let x = 0; x < w; x++) {
      const X = x0 + x;
      const j = Y - y0;
      let v: number;
      if (j < 4) v = j === 0 ? 7 : j === 3 ? 2.4 : 6;
      else if (Y >= y1 - 4) v = Y === y1 - 4 ? 6.2 : Y === y1 - 1 ? 1.4 : 4.4;
      else {
        const painel = x >= 4 && x < w - 4 && j >= 7 && Y < y1 - 7;
        const fio = painel && (x === 4 || j === 7);
        const luzFio = painel && (x === w - 5 || Y === y1 - 8);
        v = fio ? 2.6 : luzFio ? 6.4 : painel ? 4.6 : x === 0 ? 6.4 : x >= w - 2 ? 2.8 : 5.2;
      }
      b.px(X, Y, tom(CREME, v, X, Y));
    }
  }
  // o pomo dourado, com o colar e a ponta
  const yp = y0 - rPomo;
  b.ret(Math.round(cx) - rPomo + 2, y0 - 2, 2 * rPomo - 3, 2, OURO[2]!);
  b.elipse(cx, yp, rPomo, rPomo, OURO[3]!);
  b.elipse(cx - rPomo * 0.25, yp - rPomo * 0.2, rPomo * 0.65, rPomo * 0.65, OURO[4]!);
  b.elipse(cx - rPomo * 0.35, yp - rPomo * 0.4, rPomo * 0.3, rPomo * 0.3, OURO[6]!);
  b.px(Math.round(cx - 0.5), yp - rPomo - 1, OURO[5]!);
  b.px(Math.round(cx - 0.5), yp - rPomo - 2, OURO[3]!);
}

// ---------------------------------------------------------------- os lados e embaixo

/**
 * As paredes dos lados, vistas de cima: o tampo escuro e a face de dentro (a da direita recebe a luz). Vale para
 * toda sala do castelo (os corredores e a Sala dos Retratos também: `salao.ts`).
 */
export function lados(b: Buf, cena: Cena): void {
  const W = largura(cena) * T;
  const FUNDO = (cena.estilo?.fundo ?? 4) * T;
  const BAIXO_DO_SALAO = (altura(cena) - 1) * T;
  const L = largura(cena);
  for (let Y = 0; Y < altura(cena) * T; Y++) {
    for (let x = 0; x < T; x++) {
      for (const lado of [-1, 1] as const) {
        const X = lado < 0 ? x : W - 1 - x;
        let c: RGB;
        if (Y < FUNDO) c = cantaria(X, Y, 2.6 - (x < 4 ? 0.8 : 0));
        else if (x < 9) c = tom(PEDRA, 0.9 + (ruido(X, Y, 6, 709) - 0.5) * 0.8 + (x === 8 ? 2.6 : 0), X, Y);
        else {
          const fila = Math.floor(Y / 8);
          const junta = Y % 8 === 0 || (x === 12 && fila % 2 === 0);
          c = junta ? PEDRA[2]! : tom(PEDRA, (lado < 0 ? 3.2 : 5) + (x - 9) * (lado < 0 ? -0.15 : 0.1), X, Y);
        }
        b.px(X, Y, c);
      }
    }
  }
  // a sombra das paredes dos lados no piso
  for (let Y = FUNDO; Y < BAIXO_DO_SALAO; Y++) {
    for (let x = 0; x < 6; x++) {
      if (ladrilho(cena, 1, Y >> 4) !== 'W') b.tom(T + x, Y, -0.2 * (1 - x / 6));
      if (ladrilho(cena, L - 2, Y >> 4) !== 'W') b.tom(W - T - 1 - x, Y, -0.1 * (1 - x / 6));
    }
  }
}

/** Como é o parapeito de baixo de cada sala: a face (pedra ou o lambri de madeira), o veludo da passadeira, os pinheiros lá fora. */
export interface Parapeito {
  face?: 'pedra' | 'madeira';
  tapete?: readonly RGB[];
  pinheiros?: boolean;
}

const MADEIRA_ESCURA = pal('#140a06', '#24120a', '#361c0e', '#4a2814', '#5e341a', '#764422', '#8e562c');

/** O parapeito de baixo (a frente do salão, vista de cima) e os degraus da saída, com o tapete descendo. */
export function parapeito(b: Buf, cena: Cena, opc: Parapeito = { pinheiros: true }): void {
  const W = largura(cena) * T;
  const MEIO = W / 2;
  const Y0 = (altura(cena) - 1) * T;
  const ru = opc.tapete ?? RUBI;
  for (let Y = Y0; Y < Y0 + T; Y++) {
    for (let X = T; X < W - T; X++) {
      const j = Y - Y0;
      if (ladrilho(cena, X >> 4, Y >> 4) === 'e') {
        // os degraus da saída: três, cada vez mais escuros
        const passo = Math.floor(j / 5.4);
        const k = j - Math.round(passo * 5.4);
        const d = Math.min(X - (MEIO - 16), MEIO + 15 - X);
        let c: RGB = tom(CREME, (k === 0 ? 6.4 : k < 2 ? 5 : 3) - passo * 1.1, X, Y);
        if (d >= 2) c = d < 5 ? OURO[k < 2 ? 4 : 2]! : veludo(X, Y, (k < 2 ? 4 : 2.6) - passo * 0.6, ru);
        b.px(X, Y, c);
        continue;
      }
      const v = j === 0 ? 7 : j < 3 ? 6 : j === 3 ? 2.4 : 0;
      if (opc.face === 'madeira' && !v) {
        // o lambri escuro da frente: tábuas em pé, o friso dourado e a sombra embaixo
        const ix = X % 7;
        const t = ix === 0 ? 0.6 : ix === 1 ? 4.4 : 3 + (ruido(X * 0.5, Y * 0.1, 3, 848) - 0.5) * 1.2 - (j - 4) * 0.12;
        b.px(X, Y, j === 5 ? OURO[(X & 3) === 0 ? 4 : 2]! : tom(MADEIRA_ESCURA, t, X, Y));
        continue;
      }
      b.px(X, Y, v ? tom(PEDRA, v, X, Y) : cantaria(X, Y + 3, 4.2 - (j - 4) * 0.12));
    }
  }
  if (!opc.pinheiros) return; // nas outras salas, a passadeira desce reto, sem as cabeceiras
  // lá fora, na frente do parapeito: as pontas dos pinheiros (a referência 1)
  const verde = pal('#0e2412', '#183a1a', '#245224', '#346c2e', '#4c883a', '#6ea64a');
  for (let k = 0; k < 15; k++) {
    const px = 36 + k * 41 + Math.round(h(k, 0, 845) * 10);
    if (Math.abs(px - MEIO) < 40) continue;
    const alto = 9 + Math.round(h(k, 1, 846) * 4);
    for (let y = 0; y < alto; y++) {
      const hw = (y / alto) * 7 + (y % 4 === 3 ? 1 : 0);
      for (let x = Math.ceil(-hw); x <= Math.floor(hw); x++) {
        const Y = Y0 + T - alto + y;
        b.px(px + x, Y, tom(verde, 3.4 - (x / Math.max(1, hw)) * 1.5 - (y % 4 === 3 ? 0.9 : 0) + (h(px + x, Y, 847) - 0.5), px + x, Y));
      }
    }
  }
  cabeceiras(b, MEIO, Y0);
}

/** As cabeceiras da abertura da saída, com o pomo. */
function cabeceiras(b: Buf, MEIO: number, Y0: number): void {
  for (const cx of [MEIO - 20, MEIO + 19]) {
    b.ret(cx - 3, Y0 - 3, 7, T + 3, CREME[5]!);
    b.ret(cx - 3, Y0 - 3, 7, 1, CREME[7]!);
    b.ret(cx + 2, Y0 - 2, 2, T + 2, CREME[2]!);
    b.elipse(cx + 0.5, Y0 - 6, 3, 3, OURO[4]!);
    b.px(cx - 1, Y0 - 7, OURO[6]!);
  }
}

// ---------------------------------------------------------------- os objetos do salão

const pe = (o: Objeto) => (o.y + o.h) * T - 1;

function guardar(p: Pincel, b: Buf, x: number, y: number, base: number, contorno = true): void {
  if (contorno) b.contorno(C.tinta);
  p.sprites.push({ x, y, base, buf: b });
}

/**
 * O mapa do castelo: o quadro de moldura dourada lavrada (as contas, os cantos com rosetas, o cartucho em cima) e a
 * pintura vista do alto: os campos, a mata, o rio e o lago, o fosso, a muralha com as torres e o castelo da logo.
 */
export function mapa(p: Pincel, o: Objeto): void {
  const Wq = 106;
  const Hq = 70;
  const b = new Buf(Wq, Hq, p.noite, p.luar);
  const m = 3; // a margem (rosetas e cartucho saem da moldura)
  const f = 7; // a grossura da moldura
  paisagem(b, m + f, m + f, Wq - 2 * (m + f), Hq - 2 * (m + f));
  for (let y = m; y < Hq - m; y++) {
    for (let x = m; x < Wq - m; x++) {
      const d = Math.min(x - m, y - m, Wq - m - 1 - x, Hq - m - 1 - y);
      if (d >= f) continue;
      const ao = d === x - m || d === Wq - m - 1 - x ? y : x;
      const luzDoLado = x - m === d || y - m === d ? 1 : -1;
      const v = [1, 4.6, 3.4, (ao + d) % 3 === 0 ? 6 : 3.6, 4.4, 2.4, 0.4][d]! + luzDoLado * 0.5;
      b.px(x, y, tom(OURO, v, x, y, 0.5));
    }
  }
  for (const [cx, cy] of [[m + 3, m + 3], [Wq - m - 4, m + 3], [m + 3, Hq - m - 4], [Wq - m - 4, Hq - m - 4]] as const) {
    b.elipse(cx + 0.5, cy + 0.5, 4.5, 4.5, OURO[2]!);
    b.elipse(cx + 0.5, cy + 0.5, 3.4, 3.4, OURO[4]!);
    b.elipse(cx, cy, 1.6, 1.6, OURO[6]!);
  }
  // o cartucho em cima, no meio
  b.elipse(Wq / 2, m + 2, 9, 4.5, OURO[3]!);
  b.elipse(Wq / 2 - 0.5, m + 1.5, 7, 3, OURO[5]!);
  b.ret(Wq / 2 - 3, m + 1, 6, 2, OURO[2]!);
  b.contorno(C.tinta);
  const x0 = Math.round(MEIO - Wq / 2);
  guardar(p, b, x0, pe(o) - Hq - 1, pe(o), false);
}

/** Uma torre redonda pintada no mapa: o corpo claro com a sombra à direita, a janelinha e o telhado em cone. */
function torreDoMapa(b: Buf, cx: number, pe: number, w: number, alto: number, telhado: string): void {
  const x0 = Math.round(cx - w / 2);
  for (let y = pe - alto; y < pe; y++) for (let x = 0; x < w; x++) b.px(x0 + x, y, rgb(x === 0 ? '#fff6e0' : x >= w - 2 ? '#c8ac80' : '#f0dcb4'));
  b.ret(x0, pe - alto, w, 1, rgb('#d8c09a'));
  if (alto > 7) b.ret(x0 + Math.floor(w / 2), pe - alto + 3, 1, 2, rgb('#3a2418'));
  const tc = rampaSimples(telhado);
  const ponta = Math.round(w * 1.1) + 1;
  for (let k = 0; k < ponta; k++) {
    const hw = ((w + 2) / 2) * (k / ponta);
    for (let x = Math.ceil(cx - hw - 0.5); x <= Math.floor(cx + hw - 0.5); x++) b.px(x, pe - alto - ponta + k, x < cx - 0.5 ? tc[2]! : tc[1]!);
  }
  b.px(Math.round(cx - 0.5), pe - alto - ponta - 1, tc[2]!);
}
const rampaSimples = (hex: string): RGB[] => [luz(rgb(hex), -0.35), rgb(hex), luz(rgb(hex), 0.3)];

/** A pintura do mapa: o castelo central grande no meio, a muralha, o fosso, o rio, os campos e a mata, à moda de um quadro antigo. */
function paisagem(b: Buf, x0: number, y0: number, w: number, hh: number): void {
  const cx = w / 2;
  const verdes = pal('#24401c', '#33582a', '#467034', '#5c883c', '#76a048', '#96b85a');
  const azul = pal('#1a4272', '#28609c', '#3e80bc', '#78b4dc');
  const rio = (y: number) => w - 12 + Math.sin(y * 0.2) * 3 - (y / hh) * 8;
  // a muralha: uma elipse achatada (a vista do alto, em perspectiva), com o pátio dentro
  const my = hh * 0.62;
  const ex = (x: number, y: number) => Math.hypot((x - cx) / 41, (y - my) / 16);
  for (let y = 0; y < hh; y++) {
    for (let x = 0; x < w; x++) {
      let c: RGB = tom(verdes, 3.6 + (ruido(x, y, 5, 820) - 0.5) * 2 + (ruido(x, y, 2, 821) - 0.5) * 0.8 - (y < 12 ? 0.6 : 0), x, y);
      // a mata: copas redondas nas beiradas e nos morros do fundo
      const mata = ruido(x, y, 7, 822) + (Math.min(x, w - x) < 9 || y < 9 ? 0.25 : 0);
      if (mata > 0.68) c = tom(verdes, (h(x >> 1, y >> 1, 823) > 0.5 ? 1 : 2) + ((x + y) % 3 === 0 ? 1.4 : 0), x, y);
      // o rio à direita e o lago de baixo
      const dr = Math.abs(x - rio(y));
      if (dr < 3) c = azul[dr < 1.2 ? 3 : 2]!;
      if (((x - cx) / 30) ** 2 + ((y - hh - 2) / 7) ** 2 < 1) c = azul[((x * 3 + y) & 7) === 0 ? 3 : 2]!;
      // o fosso, a muralha e o pátio de dentro
      const e = ex(x, y);
      if (e < 1.12 && e >= 1.02) c = azul[1]!;
      else if (e < 1.02 && e >= 0.9) c = y < my ? rgb('#f4e6c4') : rgb('#bfa47a');
      else if (e < 0.9) {
        // dentro dos muros: os jardins verdes e os caminhos de terra
        const caminho = Math.abs(x - cx) < 2 || Math.abs(e - 0.6) < 0.06;
        c = caminho ? rgb('#d8bc8a') : tom(verdes, 4 + (ruido(x, y, 3, 824) - 0.5) * 1.4, x, y);
      }
      b.px(x0 + x, y0 + y, c);
    }
  }
  // a estrada que sai do portão e a ponte sobre o fosso
  for (let y = Math.round(my + 14); y < hh; y++) b.ret(x0 + Math.round(cx) - 2, y0 + y, 4, 1, rgb(y < my + 17 ? '#8a6a48' : '#dcc08c'));
  // as casinhas de telhado vermelho dentro dos muros, dos lados do castelo
  for (let k = 0; k < 16; k++) {
    const lado = k % 2 ? 1 : -1;
    const hx = Math.round(cx + lado * (16 + h(k, 0, 825) * 14));
    const hy = Math.round(my - 8 + h(k, 1, 826) * 16);
    if (ex(hx, hy) > 0.82) continue;
    b.ret(x0 + hx, y0 + hy, 4, 2, rgb('#b8462c'));
    b.ret(x0 + hx, y0 + hy, 2, 1, rgb('#e0704a'));
    b.ret(x0 + hx, y0 + hy + 2, 4, 2, rgb('#eadcbc'));
    b.px(x0 + hx + 3, y0 + hy + 2, rgb('#b89c74'));
  }
  // as torres da muralha (as de trás antes)
  const torres = Array.from({ length: 10 }, (_, k) => (k / 10) * Math.PI * 2 + 0.31).sort((a, c) => Math.sin(a) - Math.sin(c));
  for (const a of torres) torreDoMapa(b, x0 + cx + Math.cos(a) * 40, y0 + my + Math.sin(a) * 15.5 + 2, 4, 6, '#c04a30');
  // o castelo da logo, grande, no meio: o corpo com as ameias e o portão, e as cinco torres (a do meio a mais alta)
  const pe = y0 + Math.round(my) + 6;
  b.ret(x0 + cx - 20, pe - 12, 40, 12, rgb('#f0dcb4'));
  b.ret(x0 + cx - 20, pe - 12, 40, 1, rgb('#fff6e0'));
  b.ret(x0 + cx - 20, pe - 3, 40, 3, rgb('#b8986c'));
  for (let x = -20; x < 20; x += 3) b.px(x0 + cx + x, pe - 13, rgb('#f0dcb4'));
  for (const wx of [-12, -6, 5, 11]) b.ret(x0 + cx + wx, pe - 9, 1, 2, rgb('#4a2c1a'));
  b.ret(x0 + cx - 3, pe - 7, 6, 7, rgb('#4a2c1a'));
  b.ret(x0 + cx - 2, pe - 8, 4, 1, rgb('#4a2c1a'));
  for (const [tx, th, tw, cor] of [[-19, 13, 6, '#3e5a78'], [19, 13, 6, '#3e5a78'], [-10, 17, 7, '#c04a30'], [10, 17, 7, '#c04a30'], [0, 22, 8, '#c04a30']] as const) {
    torreDoMapa(b, x0 + cx + tx, pe - 5, tw, th, cor);
  }
  // o verniz velho: as beiradas mais escuras e amareladas
  for (let y = 0; y < hh; y++) {
    for (let x = 0; x < w; x++) {
      const borda = Math.min(x, y, w - 1 - x, hh - 1 - y);
      if (borda < 4) b.tom(x0 + x, y0 + y, -0.12 * (4 - borda));
      b.px(x0 + x, y0 + y, rgb('#c89a40'), 0.08);
    }
  }
}

/** Uma coluna de mármore: o plinto com o painel, a base dourada, o fuste com os veios, o capitel coríntio e o ábaco. */
export function coluna(p: Pincel, o: Objeto): void {
  const Wc = 24;
  const Hc = 88;
  const b = new Buf(Wc, Hc, p.noite, p.luar);
  const yb = Hc - 1;
  const cx = 11.5;
  // o plinto: o tampo e a face com o painel rebaixado
  for (let y = yb - 15; y <= yb; y++) {
    for (let x = 1; x < 23; x++) {
      let v: number;
      if (y <= yb - 13) v = y === yb - 15 ? 7 : 6;
      else if (y === yb) v = 1.6;
      else {
        const painel = x >= 4 && x < 20 && y >= yb - 10 && y <= yb - 3;
        const sombra = painel && (x === 4 || y === yb - 10);
        const luzP = painel && (x === 19 || y === yb - 3);
        v = sombra ? 2.8 : luzP ? 6.2 : painel ? 4.6 : x < 3 ? 6 : x > 20 ? 3 : 5.2;
      }
      b.px(x, y, tom(CREME, v, x, y));
    }
  }
  // a base dourada (dois toros)
  for (let y = yb - 20; y < yb - 15; y++) {
    const hw = y === yb - 20 || y === yb - 18 ? 8 : 9;
    for (let x = Math.ceil(cx - hw); x <= Math.floor(cx + hw); x++) b.px(x, y, OURO[y === yb - 19 || y === yb - 16 ? (x < cx ? 6 : 4) : x < cx ? 4 : 2]!);
  }
  // o fuste, redondo (a luz da esquerda: o brilho no primeiro terço), com os veios castanhos
  for (let y = 21; y < yb - 20; y++) {
    for (let x = 5; x < 19; x++) {
      const u = (x - cx) / 7;
      let v = 5.9 - u * 2.4 - u * u * 1.6 + (Math.abs(u + 0.45) < 0.15 ? 1.2 : 0);
      if (Math.abs(Math.sin((y + x * 2.6) * 0.11 + ruido(x, y, 7, 600) * 5)) < 0.08) v -= 1.6;
      b.px(x, y, tom(CREME, v, x, y));
    }
  }
  b.ret(5, 19, 14, 2, OURO[3]!);
  b.ret(5, 19, 7, 1, OURO[5]!);
  // o capitel coríntio: duas fileiras de folhas de acanto (a de cima entre as de baixo), as volutas nos cantos
  for (let y = 8; y < 19; y++) {
    const hw = 7 + (19 - y) * 0.42;
    const fila = y >= 13 ? 0 : 1;
    const ly = fila === 0 ? (y - 13) / 5 : (y - 8) / 4; // 0 na ponta da folha, 1 no pé
    for (let x = Math.ceil(cx - hw); x <= Math.floor(cx + hw); x++) {
      const per = 5;
      const lx = ((((x - cx + (fila ? 2.5 : 0)) % per) + per) % per) - per / 2;
      const meia = 2.5 * (0.35 + 0.65 * ly);
      const lado = x > cx ? -1.2 : 0;
      const c = Math.abs(lx) < meia ? OURO[Math.max(1, Math.min(6, Math.round(5.2 - Math.abs(lx) * 0.9 + (1 - ly) * 0.8 + lado)))]! : OURO[fila ? 2 : 1]!;
      b.px(x, y, c);
    }
  }
  for (const [vx, d] of [[2, 1], [21, -1]] as const) {
    b.elipse(vx + 0.5, 9.5, 2.5, 2.5, OURO[d > 0 ? 5 : 3]!);
    b.elipse(vx + 0.5 + d * 0.5, 9.5, 1.2, 1.2, OURO[1]!);
  }
  // o ábaco
  for (let y = 2; y < 8; y++) for (let x = 0; x < 24; x++) b.px(x, y, tom(CREME, y === 2 ? 7.2 : y === 7 ? 2 : x < 2 ? 6.4 : x > 21 ? 3 : 5.4, x, y));
  guardar(p, b, o.x * T + 8 - 12, pe(o) - yb, pe(o));
  p.chao.sombra(o.x * T + 11, pe(o), 14, 4, 0.34);
}

/**
 * O lustre dourado, pendurado do teto por uma corrente: dois aros de velas (o de cima menor), os braços em S, a haste
 * com as bolas e o pingente; o corpo fica em (x·16 + 8, y·16 + 8). Sempre por cima (passa-se por baixo dele).
 */
export function lustre(p: Pincel, o: Objeto, s = 1): void {
  // `s` < 1: o lustre menor (a Sala dos Retratos); os aros, a haste e as velas encolhem juntos
  const Wl = Math.round(106 * s);
  const cx = Wl / 2;
  const cy = o.y * T + 8;
  const Hl = cy + Math.round(42 * s);
  const b = new Buf(Wl, Hl, p.noite, p.luar);
  const grosso = s < 0.8 ? 3 : 5; // a grossura do aro
  // a corrente, de elos alternados
  for (let y = 0; y < cy - 30 * s; y++) {
    const elo = y % 6 < 3;
    b.px(cx - 1, y, OURO[elo ? 4 : 2]!);
    b.px(cx, y, OURO[elo ? 2 : 4]!);
  }
  const velas: [number, number, number][] = [];
  const aro = (yc: number, rx: number, ry: number, n: number, frente: boolean, fase: number) => {
    for (let k = 0; k < 240; k++) {
      const a = (k / 240) * Math.PI * 2;
      if (Math.sin(a) > 0 !== frente) continue;
      const x = cx + Math.cos(a) * rx;
      const y = yc + Math.sin(a) * ry;
      const v = frente ? 5 - Math.cos(a) * 0.8 : 2.6;
      const tons = frente ? [6, Math.round(v), 4, 3, 1] : [3, Math.round(v), 2, 1, 0];
      for (let g = 0; g < grosso; g++) b.px(x, y - 1 + g, OURO[tons[grosso === 5 ? g : [0, 1, 4][g]!]!]!);
      // as contas do aro, e o friso de folhas embaixo dele na frente
      if (frente && k % 12 === 0) b.elipse(x, y + 1, 1.6 * s, 1.6 * s, OURO[5]!);
      if (frente && k % 8 < 4) b.px(x, y + grosso - 1, OURO[3]!);
    }
    for (let k = 0; k < n; k++) {
      const a = (k / n) * Math.PI * 2 + fase;
      if (Math.sin(a) > 0 !== frente) continue;
      velas.push([Math.round(cx + Math.cos(a) * rx), Math.round(yc + Math.sin(a) * ry), Math.sin(a)]);
    }
  };
  const braco = (x1: number, y1: number, atras: boolean) => {
    // o braço em S da haste até o copinho
    const x0 = cx;
    const y0 = cy + 2 * s;
    for (let t = 0; t <= 1; t += 0.03) {
      const x = x0 + (x1 - x0) * t;
      const y = y0 + (y1 - y0) * t + Math.sin(t * Math.PI) * 6 * s;
      b.px(x, y, OURO[atras ? 2 : 4]!);
      b.px(x, y + 1, OURO[atras ? 1 : 2]!);
    }
  };
  const nGrande = s < 0.8 ? 10 : 12;
  const nPequeno = s < 0.8 ? 6 : 8;
  // atrás: as metades de trás dos aros, com os braços e as velas de lá
  aro(cy + 6 * s, 46 * s, 9 * s, nGrande, false, 0.26);
  aro(cy - 12 * s, 26 * s, 5 * s, nPequeno, false, 0.39);
  for (const [x, y] of velas) braco(x, y, true);
  const atras = velas.splice(0);
  // a haste: bolas e vasos de ouro, da coroa ao pingente
  b.elipse(cx, cy - 30 * s, 7 * s, 2.5 * s, OURO[3]!);
  b.elipse(cx, cy - 31 * s, 5 * s, 1.5 * s, OURO[5]!);
  for (const [y, r] of [[-26, 2.5], [-21, 3.5], [-14, 2.5], [-6, 5], [3, 6], [11, 4], [17, 3]] as const) {
    const rr = Math.max(1.2, r * s);
    b.elipse(cx, cy + y * s, rr, rr * 0.9, OURO[3]!);
    b.elipse(cx - rr * 0.35, cy + y * s - rr * 0.3, rr * 0.55, rr * 0.5, OURO[5]!);
  }
  b.ret(cx - 1, cy - 28 * s, 2, 46 * s, OURO[3]!);
  for (let y = cy + 20 * s; y < cy + 34 * s; y++) {
    const hw = Math.max(0.5, (2.5 - (y - cy - 20 * s) * (0.18 / s)) * Math.min(1, s * 1.3));
    b.ret(Math.round(cx - hw), y, Math.max(1, Math.round(hw * 2)), 1, OURO[(Math.round(y) & 1) === 0 ? 4 : 2]!);
  }
  // frente: as metades da frente dos aros, os braços e as velas
  aro(cy - 12 * s, 26 * s, 5 * s, nPequeno, true, 0.39);
  aro(cy + 6 * s, 46 * s, 9 * s, nGrande, true, 0.26);
  for (const [x, y] of velas) braco(x, y, false);
  // os pingentes embaixo do aro grande
  for (let k = 0; k < 16; k++) {
    const a = (k / 16) * Math.PI * 2 + 0.2;
    if (Math.sin(a) < 0) continue;
    const x = Math.round(cx + Math.cos(a) * 42 * s);
    const y = Math.round(cy + 6 * s + Math.sin(a) * 8 * s) + Math.round(5 * s);
    b.px(x, y, OURO[4]!);
    b.px(x, y + 1, OURO[2]!);
    if (s >= 0.8) b.ret(x, y + 2, 1, 2, OURO[5]!);
  }
  // as velas: de trás para a frente (copinho, vela, a chama); as do lustre menor, de 2 × 6
  const vw = s < 0.8 ? 2 : 3;
  const vh = s < 0.8 ? 6 : 9;
  for (const [x, y, sn] of [...atras, ...velas].sort((u, v) => u[2] - v[2])) {
    b.elipse(x + 0.5, y, 3.5 * s + 0.5, 1.8 * s + 0.3, OURO[sn > 0 ? 5 : 2]!);
    b.ret(x - 1, y - vh, vw, vh, VELA, 1, true);
    b.ret(x - 1 + vw - 1, y - vh, 1, vh, rgb('#d8c4a0'), 1, true);
  }
  b.contorno(C.tinta);
  // o pavio e a chama (acesa só à noite), depois do contorno: a chama não leva traço
  for (const [x, y] of [...atras, ...velas].sort((u, v) => u[2] - v[2])) vela(b, vw > 2 ? x : x - 1, y - vh, vw < 3);
  const X = o.x * T + 8;
  // a luz das velas na parede atrás e no piso
  p.chao.brilho(X, cy, 120 * s, C.luzQuente, 0.5);
  for (const [x, y] of [...atras, ...velas]) p.chao.brilho(X - cx + x, y - vh, 9 * s + 2, C.luzQuente, 0.6);
  // o lustre menor pende mais baixo: a sombra dele cai no tapete, embaixo e um pouco à direita
  if (s < 1) p.chao.sombra(X + 8, cy + 50 * s, 34 * s, 9 * s, 0.22);
  p.sprites.push({ x: X - cx, y: 0, base: 1e6, buf: b });
}

/** Uma armadura no pedestal: elmo com a viseira, ombreiras, couraça com o brilho, saiote, pernas e a espada na frente. */
export function armadura(p: Pincel, o: Objeto): void {
  const Wa = 22;
  const Ha = 50;
  const b = new Buf(Wa, Ha, p.noite, p.luar);
  const yb = Ha - 1;
  // o aço: o contraste forte do metal polido (o brilho quase branco, a sombra quase preta)
  const aco = (x: number, y: number, v: number) => b.px(x, y, tom(ACO, (v - 3.4) * 1.5 + 2, x, y, 0.5));
  // o pedestal
  for (let y = yb - 8; y <= yb; y++) for (let x = 2; x < 20; x++) b.px(x, y, tom(CREME, y === yb - 8 ? 7 : y === yb - 7 ? 6 : y === yb ? 1.6 : x === 2 ? 5.8 : x > 17 ? 3 : (x === 5 || x === 16) && y > yb - 6 && y < yb - 1 ? 3.2 : 4.8, x, y));
  // as pernas (escarpes, grevas, joelheiras, coxotes)
  for (const [x0, lado] of [[6, -1], [12, 1]] as const) {
    for (let y = yb - 21; y < yb - 8; y++) {
      for (let x = 0; x < 4; x++) {
        const v = (lado < 0 ? 4.6 : 3.4) + (x === 0 ? 1.2 : x === 3 ? -1.4 : 0) + (y === yb - 15 || y === yb - 14 ? 1 : 0);
        aco(x0 + x, y, v);
      }
    }
    b.ret(x0 - 1, yb - 10, 6, 2, ACO[lado < 0 ? 4 : 3]!);
    b.px(x0 + 1, yb - 15, OURO[4]!);
  }
  // o saiote de lâminas
  for (let y = yb - 26; y < yb - 20; y++) for (let x = 5; x < 17; x++) aco(x, y, (y - (yb - 26)) % 2 === 0 ? 5.4 - (x - 5) * 0.25 : 2.6);
  // a couraça, redonda, com a aresta do meio e o brilho
  for (let y = yb - 37; y < yb - 26; y++) {
    for (let x = 5; x < 17; x++) {
      const u = (x - 10.5) / 6;
      if (y < yb - 35 && Math.abs(u) > 0.8) continue;
      let v = 4.6 - u * 1.8 - u * u * 1.2;
      if (x === 8 || x === 9) v = 6.4;
      if (x === 11) v -= 0.8;
      aco(x, y, v);
    }
  }
  b.ret(5, yb - 27, 12, 1, rgb('#7a2a32'));
  b.px(10, yb - 27, OURO[4]!);
  // as ombreiras e os braços, com as manoplas na guarda da espada
  for (const [cx, lado] of [[4.5, -1], [16.5, 1]] as const) {
    b.elipse(cx, yb - 35, 3.5, 3, ACO[lado < 0 ? 5 : 3]!);
    b.ret(Math.round(cx) - (lado < 0 ? 3 : 0), yb - 34, 3, 1, ACO[1]!);
    for (let y = yb - 33; y < yb - 24; y++) for (let x = 0; x < 3; x++) aco(Math.round(cx) - 1 + x + (lado < 0 ? 0 : -1), y, (lado < 0 ? 5 : 3) - x * 0.8);
  }
  b.ret(8, yb - 24, 6, 3, ACO[4]!);
  // a espada: o pomo, o punho, a guarda e a lâmina até o pé
  b.px(10, yb - 26, OURO[5]!);
  b.ret(10, yb - 25, 2, 2, rgb('#3a2418'));
  b.ret(7, yb - 23, 8, 1, OURO[4]!);
  b.ret(10, yb - 22, 2, 13, ACO[6]!);
  b.ret(11, yb - 22, 1, 13, ACO[3]!);
  // o elmo (a viseira com as frestas) e a crista vermelha
  for (let y = yb - 46; y < yb - 37; y++) {
    for (let x = 7; x < 15; x++) {
      const u = (x - 10.5) / 4;
      if (y < yb - 44 && Math.abs(u) > 0.7) continue;
      aco(x, y, 4.8 - u * 1.8 + (x === 9 ? 1 : 0));
    }
  }
  b.ret(7, yb - 42, 8, 1, ACO[0]!);
  b.ret(8, yb - 40, 6, 1, ACO[1]!);
  b.ret(10, yb - 49, 2, 4, rgb('#9b3442'));
  b.px(10, yb - 49, rgb('#c8505a'));
  guardar(p, b, o.x * T + 8 - 11, pe(o) - yb, pe(o));
  p.chao.sombra(o.x * T + 9, pe(o), 10, 3, 0.3);
}

/** O candelabro de pé, de ouro, com cinco velas (três em cima, duas nos braços). */
export function candelabro(p: Pincel, o: Objeto): void {
  const Wc = 22;
  const Hc = 52;
  const b = new Buf(Wc, Hc, p.noite, p.luar);
  const yb = Hc - 1;
  const cx = 11;
  // o pé de três garras, a haste com os nós
  b.ret(cx - 6, yb - 1, 13, 2, OURO[2]!);
  b.ret(cx - 6, yb - 1, 6, 1, OURO[4]!);
  b.elipse(cx + 0.5, yb - 3, 4, 2, OURO[3]!);
  b.ret(cx, 16, 2, yb - 18, OURO[3]!);
  b.ret(cx, 16, 1, yb - 18, OURO[5]!);
  for (const [y, r] of [[yb - 12, 2.6], [yb - 24, 2], [20, 2.4]] as const) {
    b.elipse(cx + 1, y, r, r * 0.8, OURO[3]!);
    b.px(cx, y - 1, OURO[6]!);
  }
  // os braços e os copinhos
  const pontas: [number, number][] = [[cx - 8, 13], [cx - 4, 9], [cx + 1, 6], [cx + 6, 9], [cx + 10, 13]];
  for (const [x, y] of pontas) {
    b.linha(cx + 1, 20, x, y + 2, OURO[3]!);
    b.elipse(x + 0.5, y + 1, 2.5, 1.2, OURO[4]!);
    b.ret(x - 1, y - 6, 3, 6, VELA, 1, true);
    b.ret(x + 1, y - 6, 1, 6, rgb('#d8ccb0'), 1, true);
  }
  // o pavio e a chama depois do contorno (a chama não leva traço; desenhada por cima, ela pode passar da borda)
  b.contorno(C.tinta);
  for (const [x, y] of pontas) vela(b, x, y - 6);
  guardar(p, b, o.x * T + 8 - cx, pe(o) - yb, pe(o), false);
  const X = o.x * T + 8;
  p.chao.brilho(X, o.y * T - 14, 60, C.luzQuente, 0.5);
  p.chao.sombra(X + 1, pe(o), 6, 2, 0.28);
}

/** Uma urna de pedra num pedestal: com o pinheirinho podado (ao lado da escadaria) ou com flores (no salão). */
export function urna(p: Pincel, o: Objeto): void {
  const Wu = 26;
  const Hu = 52;
  const b = new Buf(Wu, Hu, p.noite, p.luar);
  const yb = Hu - 1;
  const cx = 12.5;
  // o pedestal
  for (let y = yb - 12; y <= yb; y++) {
    for (let x = 5; x < 21; x++) {
      const j = y - (yb - 12);
      const painel = x >= 8 && x < 18 && j >= 4 && j < 10;
      const v = j === 0 ? 7 : j === 1 ? 6 : y === yb ? 1.6 : painel ? (x === 8 || j === 4 ? 2.8 : 4.4) : x === 5 ? 6 : x > 18 ? 3 : 5.2;
      b.px(x, y, tom(CREME, v, x, y));
    }
  }
  // a urna: o pé, a barriga com os gomos e a borda
  for (let y = yb - 25; y < yb - 12; y++) {
    const j = y - (yb - 25);
    const hw = j < 2 ? 10 : j < 9 ? 9 - (j - 2) * 0.75 : j < 11 ? 2.5 : 4.5;
    for (let x = Math.ceil(cx - hw); x <= Math.floor(cx + hw); x++) {
      const u = (x - cx) / hw;
      const gomo = j >= 2 && j < 9 && Math.round(x - cx) % 3 === 0;
      const v = j === 0 ? 7 : j === 1 ? 3 : 5.6 - u * 1.8 - (gomo ? 1.2 : 0);
      b.px(x, y, tom(CREME, v, x, y));
    }
  }
  const topo = yb - 25;
  if (o.id.startsWith('urna-escada')) {
    // o pinheirinho podado: andares que se abrem embaixo, a ponta em cima
    const verde = pal('#142e18', '#1e4422', '#2a5c2c', '#3c7636', '#549242', '#78b052', '#a2cc6a');
    for (let y = 1; y < topo + 1; y++) {
      const t = y / topo;
      const j = (y + 3) % 7;
      const hw = (1 + t * 9.5) * (0.62 + 0.38 * (j / 6));
      for (let x = Math.ceil(cx - hw); x <= Math.floor(cx + hw); x++) {
        const u = (x - cx) / Math.max(1, hw);
        let v = 3.8 - u * 1.6 + (h(x, y, 830) - 0.5) * 1.4;
        if (j === 6) v -= 1.4;
        else if (j === 0) v += 0.8;
        b.px(x, y, tom(verde, v, x, y));
      }
    }
    b.px(Math.round(cx - 0.5), 0, rgb('#a2cc6a'));
  } else {
    // a moita de flores vermelhas e brancas
    const verde = pal('#1c3a1a', '#2a5224', '#3a6a2e', '#4e843a', '#6aa048');
    for (let y = topo - 18; y < topo + 1; y++) {
      for (let x = 1; x < Wu - 1; x++) {
        const d = Math.hypot((x - cx) / 11, (y - (topo - 8)) / 9.5) + (ruido(x, y, 3, 831) - 0.5) * 0.3;
        if (d > 1) continue;
        const c = tom(verde, 3.4 - (x - cx) / 6 - (y - (topo - 8)) / 6 - (h(x >> 1, y >> 1, 832) > 0.6 ? 1 : 0), x, y);
        b.px(x, y, c);
        const f = h(x, y, 833);
        if (d < 0.9 && f > 0.86) b.px(x, y, f > 0.95 ? rgb('#f4f0e6') : f > 0.9 ? rgb('#d83a3a') : rgb('#f07060'));
      }
    }
  }
  guardar(p, b, o.x * T + 8 - Math.round(cx), pe(o) - yb, pe(o));
  p.chao.sombra(o.x * T + 9, pe(o), 9, 3, 0.3);
}

/** A lareira grande do salão, de arenito: o peito da chaminé, a cornija com o friso dourado, as ombreiras e o fogo alto. */
export function lareiraGrande(p: Pincel, o: Objeto): void {
  const Wl = o.w * T + 8;
  const Hl = 58;
  const b = new Buf(Wl, Hl, p.noite, p.luar);
  const yb = Hl - 1;
  const cx = Wl / 2;
  // o peito da chaminé, em cantaria
  for (let y = 0; y < 14; y++) for (let x = 6; x < Wl - 6; x++) b.px(x, y, cantaria(x + o.x * 7, y + 3, x < 9 ? 5.6 : x > Wl - 10 ? 3.2 : 4.6));
  // a cornija: o tampo, o friso dourado e a sombra embaixo
  for (let x = 0; x < Wl; x++) {
    b.px(x, 14, CREME[7]!);
    b.px(x, 15, CREME[6]!);
    b.px(x, 16, OURO[x % 3 === 0 ? 2 : 4]!);
    b.px(x, 17, OURO[2]!);
    b.px(x, 18, tom(CREME, 4.6, x, 18));
    b.px(x, 19, CREME[1]!);
  }
  // as ombreiras, com o painel
  for (const [x0, lado] of [[2, -1], [Wl - 11, 1]] as const) {
    for (let y = 20; y < yb - 3; y++) {
      for (let x = 0; x < 9; x++) {
        const painel = x >= 2 && x < 7 && y >= 24 && y < yb - 7;
        const v = painel ? (x === 2 || y === 24 ? 3 : 5) : x === 0 ? 6.4 : x === 8 ? 2.6 : lado < 0 ? 5.6 : 4.6;
        b.px(x0 + x, y, tom(CREME, v, x0 + x, y));
      }
    }
  }
  // a boca em arco, escura, com os tijolos do fundo
  const bx0 = 11;
  const bx1 = Wl - 11;
  const hw = (bx1 - bx0) / 2;
  for (let y = 20; y < yb - 3; y++) {
    for (let x = bx0; x < bx1; x++) {
      const dx = x + 0.5 - cx;
      if (y < 27 && Math.hypot(dx, (27 - y) * 1.2) > hw) {
        b.px(x, y, tom(CREME, 4.8, x, y));
        continue;
      }
      const tijolo = (y % 4 === 0 || (x + (Math.floor(y / 4) % 2) * 3) % 6 === 0) && y > 27;
      b.px(x, y, mistura(rgb('#140806'), rgb(tijolo ? '#2a1008' : '#4a1c0c'), (y - 20) / (yb - 23)));
    }
  }
  // a lenha, as brasas e o fogo alto, que se mexe (`fogo.ts`, FB-0035)
  // as achas na frente, de casca escura com a ponta clara, e as brasas entre elas
  for (const [x0, w, y0] of [[bx0 + 3, 12, yb - 7], [bx1 - 15, 12, yb - 7], [cx - 8, 16, yb - 6]] as const) {
    // (a lenha é iluminada pelo fogo: não pega o luar)
    for (let x = x0; x < x0 + w; x++) {
      b.px(x, y0, rgb('#a0602a'), 1, true);
      b.px(x, y0 + 1, h(x, y0, 842) > 0.7 ? rgb('#ff9a3a') : rgb('#5a2e14'), 1, true);
      b.px(x, y0 + 2, rgb('#2a140a'), 1, true);
    }
    b.ret(x0, y0, 1, 3, rgb('#8a6038'), 1, true);
    b.ret(x0 + w - 1, y0, 1, 3, rgb('#8a6038'), 1, true);
  }
  for (let x = bx0 + 4; x < bx1 - 4; x++) if (h(x, 0, 841) > 0.55) b.px(x, yb - 4, rgb(h(x, 1, 841) > 0.5 ? '#ffd060' : '#ff7a2a'), 1, true);
  acender(b, bx0 + 4, yb - 8, 'lareira', bx1 - bx0 - 8, 15);
  // o pé de pedra, mais largo
  b.ret(0, yb - 3, Wl, 3, CREME[5]!);
  b.ret(0, yb - 3, Wl, 1, CREME[7]!);
  b.ret(0, yb, Wl, 1, CREME[1]!);
  guardar(p, b, o.x * T - 4, pe(o) - yb, pe(o));
  const X = o.x * T - 4 + cx;
  p.chao.brilho(X, pe(o) + 6, 90, C.luzQuente, 0.3, true);
  p.chao.brilho(X, pe(o), 150, C.luzQuente, 0.5);
}

/** O banco de veludo: os pés e os postes de madeira escura com os pomos dourados, a almofada vermelha com os botões. */
export function bancoVeludo(p: Pincel, o: Objeto): void {
  const Wb = o.w * T + 2;
  const Hb = 26;
  const b = new Buf(Wb, Hb, p.noite, p.luar);
  const yb = Hb - 1;
  const madeira = pal('#1e1008', '#341c0e', '#4c2a14', '#64381c', '#7e4a26');
  const almofada = o.bandeira ? [-0.7, -0.55, -0.4, -0.22, -0.08, 0.06, 0.22].map((k) => luz(rgb(o.bandeira!), k)) : RUBI;
  // os pés
  for (const x of [3, Wb - 6, Math.round(Wb / 2) - 1]) b.ret(x, yb - 8, 3, 9, madeira[1]!);
  // a travessa do assento e a almofada
  for (let y = yb - 12; y < yb - 7; y++) for (let x = 2; x < Wb - 2; x++) b.px(x, y, madeira[y === yb - 12 ? 4 : y === yb - 8 ? 0 : 2]!);
  for (let y = yb - 20; y < yb - 12; y++) {
    for (let x = 4; x < Wb - 4; x++) {
      const j = y - (yb - 20);
      let c = tom(almofada, (j < 2 ? 5.4 : 4) - j * 0.18 - (x - 4) / (Wb - 8) * 0.8 + (ruido(x, y, 3, 834) - 0.5) * 0.7, x, y);
      if (j === 0 || j === 7) c = OURO[j === 0 ? 4 : 2]!;
      else if (j === 4 && (x - 4) % 8 === 4) c = almofada[1]!;
      else if ((j === 3 || j === 5) && ((x - 4) % 8 === 3 || (x - 4) % 8 === 5)) c = almofada[2]!; // o capitonê
      b.px(x, y, c);
    }
  }
  // os postes das pontas com os pomos
  for (const x of [1, Wb - 4]) {
    for (let y = yb - 22; y < yb - 6; y++) for (let k = 0; k < 3; k++) b.px(x + k, y, madeira[k === 0 ? 4 : k === 1 ? 3 : 1]!);
    b.elipse(x + 1.5, yb - 23, 2, 2, OURO[3]!);
    b.px(x + 1, yb - 24, OURO[6]!);
  }
  guardar(p, b, o.x * T - 1, pe(o) - yb, pe(o));
  p.chao.sombra(o.x * T + o.w * 8, pe(o) - 1, o.w * 8, 3, 0.3);
}
