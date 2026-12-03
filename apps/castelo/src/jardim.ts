// SPDX-License-Identifier: MPL-2.0

/**
 * Os jardins dos terrenos (A2-8), lado a lado com `jardins.png` (e os cantos da praça com `praca-do-chafariz.png`).
 * A planta é a `PLANTA_DO_JARDIM` de `central.ts` (o jardim do oeste; o do leste é o espelho).
 * - O chão (o `chao.ts` chama): `mascaraDaSebe` + `sebes` (a sebe baixa de buxo, recuada da borda do ladrilho como a
 *   fina da referência: o tampo de folhinhas claro, a face da frente mais escura e o contorno), `saibro` (os caminhos
 *   com a borda de seixos) e `canteiros` (a borda de pedra clara, a terra e as flores planta por planta: lavanda,
 *   rosas, as mistas, a bordadura e os amores-perfeitos dos cantos da praça, que vão até o anel de lancis).
 * - Os objetos (o `arte.ts` chama): `arvoreDoJardim` (a árvore grande, de cachos de folhas, com a roda de flores no
 *   pé), `cipreste`, `bolaDeBuxo`, `bebedouro`, `bancoDePedra`, `arcoDeRosas` e `quadroDoMapa` (o quadro de avisos
 *   com telhadinho: a placa `papel: 'mapa'`).
 */
import { C, tonDe } from './cores';
import { JARDIM, TERRENOS, tipoDoCanteiro } from './central';
import { ladrilho, largura, altura, type Cena, type Objeto } from './mundo';
import type { Pincel } from './objetos';
import { naPraca } from './piso';
import { buxo } from './praca';
import { Buf, h, manchas, mistura, rgb, ruido, type RGB } from './pixels';

const T = 16;
const cores = (...hex: string[]): RGB[] => hex.map(rgb);
const SEBE = cores('#10260c', '#193a11', '#245419', '#336f20', '#478c28', '#62a632', '#86c244', '#acd96a');
const CIPRESTE = cores('#0b2210', '#123617', '#1c4f1f', '#286a29', '#378535', '#4fa044', '#76bc5c');
export const FOLHAGEM = cores('#11280d', '#1b3e12', '#295917', '#3a751d', '#519424', '#6cae2c', '#90c83a', '#b6de56', '#d8f08a');
const TRONCO = cores('#24130a', '#3d230f', '#573415', '#714620', '#8c5b2c', '#a8743c');
const CALCARIO = cores('#4a3e30', '#6e604c', '#948468', '#b6a684', '#d2c4a2', '#e8dcbe', '#f6eedc');
const SAIBRO = cores('#76583a', '#94744c', '#b08e60', '#c6a674', '#d6ba88', '#e4cc9e', '#f0e0bc');
const SEIXO = cores('#4a4236', '#6a6050', '#8c826c', '#ada28a', '#c8bea6', '#e0d8c4');
const AGUA = cores('#0b3456', '#1a5f8e', '#2b7aa8', '#4f9cc4', '#8ccae0', '#e2f5f6');
const MADEIRA = cores('#26130a', '#3e200e', '#5a3216', '#764520', '#925a2c', '#ac723c', '#c68c50');
const PAPEL = cores('#8a7448', '#b29c6c', '#d4c08e', '#e8d8aa', '#f4ead0');
const FOLHA = cores('#13290d', '#1f4115', '#2e5b1d', '#427826', '#5c9630', '#7cb240');
const LAVANDA = cores('#2e1a52', '#46297a', '#6440a2', '#8862c4', '#ac8ade', '#d0b6f2');
const VERMELHA = cores('#4e0a10', '#7c161c', '#b02a28', '#da4a40', '#f47c6c', '#ffb0a0');
const ROSADA = cores('#6a2440', '#9c4066', '#d0709a', '#ec9cbc', '#f8c6da', '#fde6ee');
const FLORES = {
  branca: rgb('#f6f2e6'),
  amarela: rgb('#f4cc3e'),
  laranja: rgb('#f0802e'),
  vermelha: rgb('#d83a2c'),
  rosa: rgb('#ec8cb0'),
  lilas: rgb('#a880d8'),
  azul: rgb('#6c8ee0'),
  roxa: rgb('#7a3ca8'),
};

function novo(p: Pincel, w: number, hh: number): Buf {
  return new Buf(w, hh, p.noite, p.luar);
}
function por(p: Pincel, b: Buf, x: number, y: number, base: number, contorno: RGB | null = C.tinta): void {
  if (contorno) b.contorno(contorno);
  p.sprites.push({ x, y, base, buf: b });
}

// ---------------------------------------------------------------------------------------------------------------
// A sebe
// ---------------------------------------------------------------------------------------------------------------

/**
 * Os pixels de sebe da cena (1 = sebe). Cada ladrilho `h` tem o miolo (colunas 3–12, fileiras 2–13) e um braço até a
 * borda de cada lado em que a sebe continua: a sebe fica fina (10 px na vertical, 12 na horizontal) e as quinas, em L.
 */
export function mascaraDaSebe(cena: Cena): Uint8Array {
  const L = largura(cena);
  const A = altura(cena);
  const W = L * T;
  const m = new Uint8Array(W * A * T);
  for (let ty = 0; ty < A; ty++) {
    for (let tx = 0; tx < L; tx++) {
      if (ladrilho(cena, tx, ty) !== 'h') continue;
      const viz = (dx: number, dy: number) => ladrilho(cena, tx + dx, ty + dy) === 'h';
      const marca = (x0: number, y0: number, x1: number, y1: number) => {
        for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) m[(ty * T + y) * W + tx * T + x] = 1;
      };
      marca(3, 2, 12, 13);
      if (viz(-1, 0)) marca(0, 2, 2, 13);
      if (viz(1, 0)) marca(13, 2, 15, 13);
      if (viz(0, -1)) marca(3, 0, 12, 1);
      if (viz(0, 1)) marca(3, 14, 12, 15);
    }
  }
  return m;
}

/** Pinta as sebes: o tampo de folhinhas (luz em cima à esquerda), a face da frente (5 px) e o contorno escuro. */
export function sebes(b: Buf, cena: Cena, m: Uint8Array): void {
  const W = largura(cena) * T;
  const H = altura(cena) * T;
  const e = (X: number, Y: number) => X >= 0 && Y >= 0 && X < W && Y < H && m[Y * W + X] === 1;
  for (let Y = 0; Y < H; Y++) {
    for (let X = 0; X < W; X++) {
      if (!e(X, Y)) continue;
      // quantos pixels de sebe há embaixo (a face são os 5 últimos)
      let baixo = 0;
      while (baixo < 6 && e(X, Y + baixo + 1)) baixo++;
      const face = baixo < 5;
      const folha = ruido(X, Y, 2.4, 820);
      const pinta = h(X, Y, 821);
      let v: number;
      if (face) {
        const fy = 4 - baixo;
        v = 2.5 - fy * 0.28 + (folha - 0.5) * 1.3 + (h(X, Y >> 1, 822) - 0.5) * 0.8;
        if (fy === 0) v -= 0.7;
      } else {
        v = 4.4 + (folha - 0.5) * 2 + (pinta > 0.86 ? 1 : pinta < 0.12 ? -1.1 : 0);
        if (!e(X, Y - 1) || !e(X, Y - 2)) v += 0.8;
        if (!e(X - 1, Y) || !e(X - 2, Y)) v += 0.5;
        if (!e(X + 1, Y) || !e(X + 2, Y)) v -= 0.7;
      }
      let cor = tonDe(SEBE, v);
      if (!e(X - 1, Y) || !e(X + 1, Y) || !e(X, Y - 1) || !e(X, Y + 1)) cor = C.tintaVerde;
      b.px(X, Y, cor);
    }
  }
}

// ---------------------------------------------------------------------------------------------------------------
// O saibro dos caminhos
// ---------------------------------------------------------------------------------------------------------------

/**
 * O saibro claro com grãos e pedrinhas; a borda (`perto` ≤ 2 do que não é caminho) é uma fileira de seixos
 * arredondados, de 3 px ao longo (`aoLongo`), com a junta escura entre eles.
 */
export function saibro(X: number, Y: number, perto: number, aoLongo: number): RGB {
  if (perto <= 2) {
    const k = Math.floor(aoLongo / 3);
    if (aoLongo % 3 === 0) return SEIXO[1]!;
    const v = (perto === 2 ? 4 : 2.9) + (h(k, Math.floor(X / 40) + Math.floor(Y / 40), 830) - 0.5) * 1.1;
    return tonDe(SEIXO, v);
  }
  let v = 2.9 + (manchas(X, Y, 18, 832) - 0.5) * 1.2 + (h(X, Y, 833) - 0.5) * 0.9 - (perto === 3 ? 0.5 : 0);
  const g = h(X, Y, 834);
  if (g > 0.95) v += 1.6;
  else if (g < 0.05) v -= 1.6;
  if (h(X >> 1, Y >> 1, 835) > 0.985) return SEIXO[4]!;
  return tonDe(SAIBRO, v);
}

// ---------------------------------------------------------------------------------------------------------------
// Os canteiros
// ---------------------------------------------------------------------------------------------------------------

/** O pixel é de canteiro? Os `k` (menos o que a elipse da praça cobre) e os cantos dos ladrilhos `p` da praça fora dela. */
function ehCanteiro(cena: Cena, X: number, Y: number): boolean {
  const tx = Math.floor(X / T);
  const ty = Math.floor(Y / T);
  const l = ladrilho(cena, tx, ty);
  if (l === 'k') return !naPraca(X, Y);
  if (l !== 'p') return false;
  const pr = TERRENOS.praca;
  const av = TERRENOS.avenida;
  if (tx < pr.x || tx >= pr.x + pr.w || ty < pr.y || ty >= pr.y + pr.h) return false;
  if (tx >= av.x && tx < av.x + av.w) return false;
  return !naPraca(X, Y);
}

/**
 * Os canteiros dos jardins e dos cantos da praça: a borda de blocos de pedra clara do lado que dá para a grama, o
 * saibro ou a sebe (do lado da praça, o anel de lancis já é a borda), a terra escura e, por cima, as plantas, de cima
 * para baixo (a de baixo cobre a de cima).
 */
export function canteiros(b: Buf, cena: Cena): void {
  const W = largura(cena) * T;
  const J = JARDIM;
  const X0 = J.x * T;
  const X1 = (TERRENOS.L - J.x) * T;
  const Y0 = (J.y - 1) * T;
  const Y1 = (J.y + J.h) * T;
  // 0 = fora, 1 = borda, 2 = terra
  const cls = new Uint8Array(W * altura(cena) * T);
  const fora = (X: number, Y: number) => !ehCanteiro(cena, X, Y) && !naPraca(X, Y);
  for (let Y = Y0; Y < Y1; Y++) {
    for (let X = X0; X < X1; X++) {
      if (!ehCanteiro(cena, X, Y)) continue;
      let cor: RGB | null = null;
      // a borda: embaixo (3 px: o tampo e a face), à direita, à esquerda e em cima (2 px)
      const dist = (dx: number, dy: number, max: number) => {
        for (let d = 1; d <= max; d++) if (fora(X + dx * d, Y + dy * d)) return d;
        return 0;
      };
      const dB = dist(0, 1, 3);
      const dD = dist(1, 0, 2);
      const dE = dist(-1, 0, 2);
      const dC = dist(0, -1, 2);
      const bloco = (ao: number) => h(Math.floor(ao / 6), Math.floor((X + Y) / 97), 840) - 0.5;
      if (dB) {
        const junta = X % 6 === 0;
        cor = tonDe(CALCARIO, (dB === 3 ? 5.4 : dB === 2 ? 3.4 : 2.4) + bloco(X) * 0.7 - (junta && dB < 3 ? 1.2 : 0));
      } else if (dD) cor = tonDe(CALCARIO, (dD === 1 ? 2.6 : 4.2) + bloco(Y) * 0.6 - (Y % 6 === 0 ? 1 : 0));
      else if (dE) cor = tonDe(CALCARIO, (dE === 1 ? 3.8 : 5.2) + bloco(Y) * 0.6 - (Y % 6 === 0 ? 1 : 0));
      else if (dC) cor = tonDe(CALCARIO, (dC === 1 ? 3.6 : 5) + bloco(X) * 0.6 - (X % 6 === 0 ? 1 : 0));
      cls[Y * W + X] = cor ? 1 : 2;
      b.px(X, Y, cor ?? C.soloCanteiro[h(X, Y, 841) > 0.7 ? 1 : 0]!);
    }
  }
  // as plantas: uma a cada 3 px (com um tremor), de cima para baixo
  const pode = (X: number, Y: number, borda = false) => {
    if (X < 0 || Y < 0 || X >= W) return false;
    const c = cls[Y * W + X];
    return c === 2 || (borda && c === 1);
  };
  for (let gy = Y0; gy < Y1; gy += 3) {
    for (let gx = X0; gx < X1; gx += 3) {
      const X = gx + Math.floor(h(gx, gy, 850) * 2);
      const Y = gy + Math.floor(h(gx, gy, 851) * 2);
      if (!pode(X, Y)) continue;
      planta(b, X, Y, tipoDoCanteiro(Math.floor(X / T), Math.floor(Y / T)), gx * 7 + gy * 13, pode);
    }
  }
}

type Pode = (X: number, Y: number, borda?: boolean) => boolean;

/** Um tufo de folhas (luz em cima à esquerda). */
function tufo(b: Buf, X: number, Y: number, rx: number, ry: number, s: number, pode: Pode, folhas: readonly RGB[] = FOLHA): void {
  for (let y = Math.floor(Y - ry); y <= Y + ry; y++) {
    for (let x = Math.floor(X - rx); x <= X + rx; x++) {
      const dx = (x + 0.5 - X) / rx;
      const dy = (y + 0.5 - Y) / ry;
      const d = dx * dx + dy * dy;
      if (d > 1 || !pode(x, y, true)) continue;
      b.px(x, y, tonDe(folhas, 2.6 - (dx + dy) * 1.2 + (h(x, y, s) - 0.5) * 1.2 - (d > 0.6 ? 0.5 : 0)));
    }
  }
}

/** Uma flor de 3 × 3: as pétalas (as de cima na luz, as de baixo na sombra) e o miolo. */
function florzinha(b: Buf, X: number, Y: number, cor: RGB, pode: Pode, miolo?: RGB): void {
  const clara = mistura(cor, rgb('#ffffff'), 0.4);
  const escura = mistura(cor, C.tinta, 0.35);
  const pts: [number, number, RGB][] = [
    [-1, -1, mistura(cor, rgb('#ffffff'), 0.2)],
    [0, -1, clara],
    [1, -1, cor],
    [-1, 0, clara],
    [1, 0, cor],
    [-1, 1, cor],
    [0, 1, escura],
    [1, 1, escura],
    [0, 0, miolo ?? mistura(cor, rgb('#ffffff'), 0.15)],
  ];
  for (const [dx, dy, c] of pts) if (pode(X + dx, Y + dy, true)) b.px(X + dx, Y + dy, c);
}

/** A rosa aberta, de 4 × 4: o miolo claro enrolado e as pétalas em volta (`r` = a rampa da cor). */
function rosa(b: Buf, X: number, Y: number, r: readonly RGB[], pode: Pode): void {
  const pts: [number, number, number][] = [
    [0, -1, 3],
    [1, -1, 4],
    [-1, 0, 3],
    [0, 0, 5],
    [1, 0, 4],
    [2, 0, 2],
    [-1, 1, 2],
    [0, 1, 3],
    [1, 1, 2],
    [2, 1, 1],
    [0, 2, 1],
    [1, 2, 1],
  ];
  for (const [dx, dy, v] of pts) if (pode(X + dx, Y + dy, true)) b.px(X + dx, Y + dy, r[v]!);
}

function planta(b: Buf, X: number, Y: number, tipo: string, s: number, pode: Pode): void {
  const r = h(s, 1, 860);
  switch (tipo) {
    case 'L': {
      // a lavanda: a touceira cinza-esverdeada e a espiga roxa (mais clara na ponta, botões dos lados)
      tufo(b, X, Y + 1, 1.8, 1.2, s, pode, FOLHA);
      const alto = 5 + Math.floor(r * 4);
      for (let i = 0; i < alto; i++) {
        const y = Y - i;
        if (!pode(X, y, true)) break;
        b.px(X, y, tonDe(LAVANDA, 1 + (i / alto) * 4 + (h(X, y, 861) - 0.5) * 0.6));
        if (i > 1 && i % 2 === 0 && pode(X + 1, y, true)) b.px(X + 1, y, tonDe(LAVANDA, 1.2 + (i / alto) * 2.5));
        if (i > 2 && i % 2 === 1 && pode(X - 1, y, true)) b.px(X - 1, y, tonDe(LAVANDA, 2 + (i / alto) * 2.5));
      }
      return;
    }
    case 'R':
    case 'N': {
      // as rosas: a moita escura e uma rosa (vermelha; no N, rosada, e às vezes uma espiga de lavanda)
      if (tipo === 'N' && r < 0.35) return planta(b, X, Y, 'L', s + 1, pode);
      tufo(b, X, Y, 3.2, 2.4, s, pode);
      if (r < 0.55) rosa(b, X - 1 + (h(s, 2, 862) > 0.5 ? 1 : 0), Y - 2, tipo === 'R' ? (r < 0.12 ? ROSADA : VERMELHA) : r < 0.45 ? ROSADA : VERMELHA, pode);
      return;
    }
    case 'M': {
      // as mistas: vermelhas, laranjas, amarelas e brancas
      tufo(b, X, Y, 3, 2.2, s, pode);
      const cor = [FLORES.vermelha, FLORES.laranja, FLORES.amarela, FLORES.vermelha, FLORES.branca][Math.floor(r * 5)]!;
      if (r < 0.6) florzinha(b, X, Y - 1, cor, pode, r < 0.3 ? rgb('#5a2a10') : FLORES.amarela);
      return;
    }
    case 'B': {
      // a bordadura baixa: almofadas claras com florzinhas brancas, rosas e amarelas
      tufo(b, X, Y, 2.2, 1.4, s, pode, FOLHA.slice(1));
      const cor = [FLORES.branca, FLORES.branca, FLORES.rosa, FLORES.amarela, FLORES.lilas][Math.floor(r * 5)]!;
      for (const [dx, dy] of [[0, -1], [h(s, 3, 863) > 0.5 ? 2 : -2, 0]] as const) if (pode(X + dx, Y + dy, true)) b.px(X + dx, Y + dy, cor);
      return;
    }
    default: {
      // os cantos da praça: amores-perfeitos de muitas cores, com o miolo escuro, sobre folhas claras
      tufo(b, X, Y, 3, 2.2, s, pode, FOLHA.slice(1));
      const cor = [FLORES.roxa, FLORES.laranja, FLORES.vermelha, FLORES.amarela, FLORES.rosa, FLORES.lilas, FLORES.branca][Math.floor(r * 7)]!;
      if (r < 0.62) florzinha(b, X, Y - 1, cor, pode, cor === FLORES.amarela ? rgb('#7a3a10') : FLORES.amarela);
    }
  }
}

// ---------------------------------------------------------------------------------------------------------------
// A árvore do meio
// ---------------------------------------------------------------------------------------------------------------

/** A roda de flores no pé da árvore (no chão): o anel de seixos claros e as flores miúdas de muitas cores. */
function rodaDeFlores(b: Buf, cx: number, cy: number, rx: number, ry: number, s: number): void {
  for (let y = Math.floor(cy - ry - 1); y <= cy + ry + 1; y++) {
    for (let x = Math.floor(cx - rx - 1); x <= cx + rx + 1; x++) {
      const dx = (x + 0.5 - cx) / rx;
      const dy = (y + 0.5 - cy) / ry;
      const d = Math.sqrt(dx * dx + dy * dy);
      if (d > 1) continue;
      if (d > 0.84) {
        const a = Math.atan2(dy, dx);
        const seg = ((a + Math.PI) / (Math.PI * 2)) * 46;
        const f = seg - Math.floor(seg);
        const v = f < 0.22 ? 1.4 : 4.4 + (h(Math.floor(seg), s, 870) - 0.5) * 1.2 - (dy > 0 ? 0.7 : 0) + (d < 0.9 ? 0.6 : 0);
        b.px(x, y, tonDe(SEIXO, v));
      } else {
        b.px(x, y, tonDe(FOLHA, 2.4 + (h(x, y, s + 1) - 0.5) * 1.6 - (dx + dy) * 0.4));
      }
    }
  }
  const lista = [FLORES.branca, FLORES.rosa, FLORES.vermelha, FLORES.amarela, FLORES.azul, FLORES.branca, FLORES.laranja];
  for (let k = 0; k < 64; k++) {
    const a = h(k, s, 871) * Math.PI * 2;
    const r = 0.3 + Math.sqrt(h(k, s, 872)) * 0.48;
    const x = Math.round(cx + Math.cos(a) * r * rx);
    const y = Math.round(cy + Math.sin(a) * r * ry);
    const cor = lista[Math.floor(h(k, s, 873) * lista.length)]!;
    b.px(x, y, mistura(cor, rgb('#ffffff'), 0.2));
    b.px(x + 1, y, cor);
    if (h(k, s, 874) > 0.5) b.px(x, y + 1, mistura(cor, C.tinta, 0.3));
  }
}

/** Um galho grosso de (x0, y0) a (x1, y1), com a luz do lado esquerdo. */
function galho(b: Buf, x0: number, y0: number, x1: number, y1: number, r0: number, r1: number): void {
  const n = Math.ceil(Math.hypot(x1 - x0, y1 - y0) * 1.5);
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    const x = x0 + (x1 - x0) * t;
    const y = y0 + (y1 - y0) * t;
    const r = r0 + (r1 - r0) * t;
    for (let xx = Math.floor(x - r); xx <= x + r; xx++) {
      const f = (xx + 0.5 - (x - r)) / (2 * r);
      b.px(xx, Math.round(y), tonDe(TRONCO, 4.3 - f * 3.4 + (h(xx, Math.round(y) >> 2, 875) > 0.8 ? -0.7 : 0)));
    }
  }
}

/**
 * A árvore grande do meio do jardim (4 × 2: o pé dela e a roda de flores): o tronco grosso com as raízes e os dois
 * galhos, a copa de ~84 × 72 px feita de cachos de folhas (cada um com luz e sombra, a copa inteira mais clara em
 * cima à esquerda, folhinhas de brilho e os vãos escuros entre os cachos), como a de `jardins.png`.
 */
export function arvoreDoJardim(p: Pincel, o: Objeto): void {
  const cx = (o.x + o.w / 2) * T;
  const pe = (o.y + o.h) * T - 8;
  const s = o.x * 31 + o.y * 7;
  rodaDeFlores(p.chao, cx, pe - 2, 30, 12, s);
  p.chao.sombra(cx + 16, pe - 1, 34, 11, 0.26);
  const W = 100;
  const H = 120;
  const b = novo(p, W, H);
  const ox = W / 2;
  const yb = H - 3;
  // o tronco (da base até o meio da copa) e as raízes
  for (let y = yb - 46; y <= yb; y++) {
    const t = (y - (yb - 46)) / 46;
    const meia = 4 + t * 2.6 + (y > yb - 5 ? (y - (yb - 5)) * 1.7 : 0);
    for (let x = Math.floor(ox - meia); x <= Math.ceil(ox + meia); x++) {
      const f = (x + 0.5 - (ox - meia)) / (2 * meia);
      const casca = h(x, y >> 2, s + 3) > 0.78 ? -0.8 : (x * 3 + (y >> 3)) % 5 === 0 ? -0.4 : 0;
      b.px(x, y, tonDe(TRONCO, 4.3 - f * 3.6 + casca));
    }
  }
  galho(b, ox - 2, yb - 30, ox - 17, yb - 58, 3, 1.6);
  galho(b, ox + 2, yb - 32, ox + 18, yb - 55, 3, 1.6);
  galho(b, ox, yb - 40, ox + 2, yb - 66, 2.6, 1.4);
  // a copa: cachos numa grade torta dentro da elipse; o de baixo (mais perto) cobre o de cima
  const ccx = ox - 1;
  const ccy = yb - 62;
  const RX = 44;
  const RY = 37;
  const cachos: { x: number; y: number; r: number }[] = [];
  for (let j = -2; j <= 2; j++) {
    for (let i = -3; i <= 3; i++) {
      const x = ccx + i * 13.5 + (j & 1) * 6.5 + (h(i, j, s + 5) - 0.5) * 7;
      const y = ccy + j * 13 + (h(i, j, s + 6) - 0.5) * 6;
      const gx = (x - ccx) / (RX - 11);
      const gy = (y - ccy) / (RY - 10);
      if (gx * gx + gy * gy > 1.1) continue;
      cachos.push({ x, y, r: 12.5 + h(i, j, s + 7) * 3.5 });
    }
  }
  cachos.sort((a, c) => c.y - a.y);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      for (const c of cachos) {
        const dx = (x + 0.5 - c.x) / c.r;
        const dy = (y + 0.5 - c.y) / c.r;
        const d2 = dx * dx + dy * dy;
        const rr = 0.84 + ruido(x + s, y, 2.2, s + 8) * 0.3;
        if (d2 > rr * rr) continue;
        const nz = Math.sqrt(Math.max(0, 1 - Math.min(1, d2)));
        const local = -dx * 0.55 - dy * 0.7 + nz * 0.5;
        const glob = -((x - ccx) / RX) * 0.7 - ((y - ccy) / RY) * 0.9;
        const f = h(x, y, s + 9);
        // as folhas: manchinhas de 2–3 px (o ruído fino), claras na luz e escuras na sombra de cada cacho
        let v = 3.6 + local * 2.2 + glob * 1.3 + (ruido(x, y, 1.6, s + 10) - 0.5) * 1.6;
        if (f > 0.84 && local > 0.1) v += 1.3;
        else if (f < 0.1) v -= 1.2;
        if (d2 > 0.55 * rr * rr) v -= 1.2;
        b.px(x, y, tonDe(FOLHAGEM, v));
        break;
      }
    }
  }
  // as folhinhas de brilho (em cima à esquerda de cada cacho) e os vãos escuros (embaixo à direita)
  for (const c of cachos) {
    for (let k = 0; k < 5; k++) {
      const x = Math.round(c.x - c.r * 0.45 + h(k, c.x, s + 11) * c.r * 0.6);
      const y = Math.round(c.y - c.r * 0.55 + h(k, c.y, s + 12) * c.r * 0.5);
      if (b.opaco(x, y) && b.opaco(x + 1, y + 1)) {
        b.px(x, y, FOLHAGEM[7]!);
        b.px(x + 1, y, FOLHAGEM[6]!);
        if (k < 2) b.px(x, y - 1, FOLHAGEM[8]!);
      }
    }
    const x = Math.round(c.x + c.r * 0.55);
    const y = Math.round(c.y + c.r * 0.6);
    if (b.opaco(x, y) && b.opaco(x - 1, y)) {
      b.px(x, y, FOLHAGEM[1]!);
      b.px(x - 1, y, FOLHAGEM[2]!);
    }
  }
  por(p, b, Math.round(cx - ox), pe - yb, pe, C.tintaVerde);
}

// ---------------------------------------------------------------------------------------------------------------
// Ciprestes, buxo, bebedouro, bancos, o arco e o quadro do mapa
// ---------------------------------------------------------------------------------------------------------------

/** O cipreste podado em cone: camadas de folhas (cada uma mais larga embaixo e com a sombra debaixo), luz à esquerda. */
export function cipreste(p: Pincel, o: Objeto): void {
  const alto = o.id.includes('alto');
  const W = alto ? 26 : 22;
  const H = alto ? 58 : 46;
  const b = novo(p, W, H);
  const cx = W / 2;
  const yb = H - 2;
  const topo = 1;
  const fim = yb - 4;
  const s = o.x * 13 + o.y * 7;
  b.ret(Math.floor(cx) - 1, yb - 5, 3, 6, TRONCO[2]!);
  b.ret(Math.floor(cx) - 1, yb - 5, 1, 6, TRONCO[3]!);
  const larg = W / 2 - 1.5;
  for (let y = topo; y <= fim; y++) {
    const t = (y - topo) / (fim - topo);
    const f = ((y - topo) % 6) / 6;
    let meia = larg * Math.pow(t, 0.8) * (0.84 + 0.16 * f) + 0.6;
    if (t > 0.9) meia *= 1 - (t - 0.9) * 2.6;
    for (let x = Math.floor(cx - meia); x < Math.ceil(cx + meia); x++) {
      const u = (x + 0.5 - cx) / Math.max(1, meia);
      if (Math.abs(u) > 1) continue;
      let v = 3.4 - u * 1.8 - f * 1.2 + (ruido(x, y, 2, s) - 0.5) * 1.1;
      const g = h(x, y, s + 1);
      if (g > 0.86 && u < 0.3) v += 0.9;
      else if (g < 0.1) v -= 0.8;
      if (f > 0.8) v -= 0.6;
      b.px(x, y, tonDe(CIPRESTE, v));
    }
  }
  p.chao.sombra(o.x * T + 12, o.y * T + T - 3, W / 2.6, 3, 0.3);
  por(p, b, Math.round(o.x * T + 8 - cx), o.y * T + T - 1 - yb, o.y * T + T - 1, C.tintaVerde);
}

/** A bola de buxo podada (a mesma das jardineiras do adro, maior). */
export function bolaDeBuxo(p: Pincel, o: Objeto): void {
  const W = 26;
  const H = 26;
  const b = novo(p, W, H);
  buxo(b, 13, 13, 10, o.x * 5 + o.y);
  p.chao.sombra(o.x * T + 11, o.y * T + T - 3, 10, 3.4, 0.3);
  por(p, b, o.x * T + 8 - 13, o.y * T + T - 2 - 23, o.y * T + T - 1, C.tintaVerde);
}

/** O tom de uma peça redonda de pedra (luz à esquerda). */
const redondo = (u: number, base: number) => base - u * 1.7 + (u < -0.7 ? -0.6 : 0) + (u > 0.85 ? -0.6 : 0);

/** O bebedouro de pássaros: o pé de pedra clara (plinto, balaústre), a taça rasa com a água e um fiozinho de água. */
export function bebedouro(p: Pincel, o: Objeto): void {
  const W = 26;
  const H = 34;
  const b = novo(p, W, H);
  const cx = 13;
  const yb = H - 2;
  // o plinto
  for (let y = yb - 3; y <= yb; y++) {
    for (let x = cx - 7; x <= cx + 6; x++) b.px(x, y, tonDe(CALCARIO, y === yb - 3 ? 5.6 : redondo((x - cx + 0.5) / 7, 3.8) - (y === yb ? 1.2 : 0)));
  }
  // o balaústre
  for (let y = yb - 16; y < yb - 3; y++) {
    const t = (y - (yb - 16)) / 13;
    const r = 2 + Math.sin(t * Math.PI) * 2;
    for (let x = -Math.ceil(r); x <= Math.ceil(r); x++) b.px(cx + x, y, tonDe(CALCARIO, redondo((x + 0.5) / (r + 0.5), 4.4)));
  }
  // a taça por baixo
  for (let y = yb - 21; y < yb - 16; y++) {
    const r = 11 - (y - (yb - 21)) * 1.8;
    for (let x = -Math.ceil(r); x <= Math.ceil(r); x++) b.px(cx + x, y, tonDe(CALCARIO, redondo((x + 0.5) / (r + 0.5), 4) - (y - (yb - 21)) * 0.2));
  }
  // a borda e a água
  const cy = yb - 22;
  for (let y = cy - 5; y <= cy + 4; y++) {
    for (let x = cx - 12; x <= cx + 12; x++) {
      const dx = (x + 0.5 - cx) / 11.5;
      const dy = (y + 0.5 - cy) / 4;
      const d = Math.sqrt(dx * dx + dy * dy);
      if (d > 1) continue;
      if (d > 0.74) b.px(x, y, tonDe(CALCARIO, 5.4 - dx * 0.8 - dy * 1.4));
      else b.px(x, y, tonDe(AGUA, 2.6 - dy * 1.2 + dx * 0.4 + (h(x, y, 880) > 0.9 ? 1.6 : 0)));
    }
  }
  // o anel da onda e o fiozinho de água
  for (let a = 0; a < 24; a++) {
    const t = (a / 24) * Math.PI * 2;
    b.px(Math.round(cx + Math.cos(t) * 4.5), Math.round(cy + Math.sin(t) * 1.6), AGUA[4]!);
  }
  for (let y = cy - 6; y < cy; y++) b.px(cx, y, AGUA[y < cy - 4 ? 5 : 4]!);
  b.px(cx - 2, cy - 5, AGUA[4]!);
  b.px(cx + 2, cy - 4, AGUA[4]!);
  p.chao.sombra(o.x * T + 11, o.y * T + T - 3, 8, 2.6, 0.3);
  por(p, b, o.x * T + 8 - cx, o.y * T + T + 1 - H, o.y * T + T - 1);
}

/** O banco de pedra clara sem encosto: o tampo grosso de cantos redondos e os dois pés com a voluta. */
export function bancoDePedra(p: Pincel, o: Objeto): void {
  const W = o.w * T + 2;
  const H = 22;
  const b = novo(p, W, H);
  const yb = H - 2;
  // o tampo, visto de cima, e a face da frente
  for (let y = 5; y <= 13; y++) {
    for (let x = 1; x < W - 1; x++) {
      if ((y === 5 || y === 13) && (x === 1 || x === W - 2)) continue;
      let v: number;
      if (y <= 10) v = (y === 5 ? 6 : 5.1) - (y - 6) * 0.12 + (x < 4 ? 0.4 : 0) - (x > W - 5 ? 0.7 : 0);
      else v = 3.4 - (y - 11) * 0.5 - (x > W - 5 ? 0.5 : 0);
      b.px(x, y, tonDe(CALCARIO, v + (h(x, y, 885) - 0.5) * 0.35));
    }
  }
  // os pés com a voluta
  for (const x0 of [4, W - 11]) {
    for (let y = 14; y <= yb; y++) {
      for (let x = x0; x < x0 + 7; x++) {
        let v = 3.8 - (x - x0) * 0.25 - (y === yb ? 1 : 0);
        const dx = x + 0.5 - (x0 + 3.5);
        const dy = y + 0.5 - 17;
        const d = Math.hypot(dx, dy);
        if (d > 1.4 && d < 2.6 && !(dx > 0 && dy < 0)) v -= 1.4;
        b.px(x, y, tonDe(CALCARIO, v));
      }
    }
  }
  p.chao.sombra(o.x * T + W / 2 + 3, o.y * T + T - 3, W / 2, 3, 0.28);
  por(p, b, o.x * T - 1, o.y * T + T + 1 - H, o.y * T + T - 1);
}

/**
 * O arco de rosas na abertura de cima da sebe (4 × 0: não tapa a passagem): os dois pés e o meio-círculo de madeira
 * cobertos de folhas, com rosas cor-de-rosa e brancas, como o de `jardins.png`. Passa-se por baixo dele.
 */
export function arcoDeRosas(p: Pincel, o: Objeto): void {
  const cxc = (o.x + o.w / 2) * T;
  const W = 62;
  const H = 66;
  const b = novo(p, W, H);
  const ox = W / 2;
  const yb = H - 3;
  const yArco = yb - 32;
  const dentro = 16;
  const fora = 27;
  const s = o.x * 17;
  const naArmacao = (x: number, y: number): number => {
    // a distância (0–1) do lado de dentro para o de fora da armação; -1 = fora dela
    const tremor = (ruido(x, y, 2.4, s) - 0.5) * 3;
    if (y >= yArco) {
      const dx = Math.abs(x + 0.5 - ox);
      return dx >= dentro && dx <= fora + tremor ? (dx - dentro) / (fora - dentro) : -1;
    }
    const d = Math.hypot(x + 0.5 - ox, (y + 0.5 - yArco) * 1.05);
    return d >= dentro && d <= fora + tremor ? (d - dentro) / (fora - dentro) : -1;
  };
  for (let y = 0; y <= yb; y++) {
    for (let x = 0; x < W; x++) {
      const t = naArmacao(x, y);
      if (t < 0) continue;
      // a madeira aparece na beirada de dentro; o resto são folhas (mais claras em cima à esquerda)
      if (t < 0.14 && h(x, y >> 1, s + 1) > 0.35) {
        b.px(x, y, tonDe(MADEIRA, 3.6 - (x > ox ? 1 : 0)));
        continue;
      }
      const lado = (x - ox) / fora;
      const v = 3.2 - lado * 0.9 - (y / H) * 0.8 + (t - 0.5) * -0.6 + (ruido(x, y, 2, s + 2) - 0.5) * 1.4 + (h(x, y, s + 3) > 0.88 ? 1 : 0);
      b.px(x, y, tonDe(FOLHA, v));
    }
  }
  // as rosas pela armação toda
  const pode: Pode = (x, y) => b.opaco(x, y);
  for (let k = 0; k < 64; k++) {
    const u = h(k, s, 890);
    let x: number;
    let y: number;
    const meio = (dentro + fora) / 2 + (h(k, s, 891) - 0.5) * 6;
    if (u < 0.5) {
      const a = Math.PI + u * 2 * Math.PI;
      x = Math.round(ox + Math.cos(a) * meio);
      y = Math.round(yArco + (Math.sin(a) * meio) / 1.05);
    } else {
      const lado = u < 0.75 ? -1 : 1;
      x = Math.round(ox + lado * meio);
      y = Math.round(yArco + h(k, s, 892) * (yb - yArco - 3));
    }
    const r = h(k, s, 893);
    rosa(b, x, y, r < 0.62 ? ROSADA : r < 0.85 ? cores('#7a6a60', '#b0a090', '#e0d6cc', '#f0eae2', '#f8f4ee', '#ffffff') : VERMELHA, pode);
  }
  por(p, b, Math.round(cxc - ox), o.y * T + 14 - yb, o.y * T + 14, C.tintaVerde);
}

/**
 * O quadro do mapa dos terrenos (a placa `papel: 'mapa'`): o quadro de avisos de madeira com telhadinho de tabuinhas,
 * os dois pés e, no quadro, o mapa preso com tachinhas (a mata, o rio, o castelo e o ponto de "você está aqui") e um
 * bilhete, como o de `jardins.png`.
 */
export function quadroDoMapa(p: Pincel, o: Objeto): void {
  const W = 34;
  const H = 48;
  const b = novo(p, W, H);
  const cx = 17;
  const yb = H - 2;
  // os pés
  for (const x0 of [5, W - 8]) {
    for (let y = 14; y <= yb; y++) {
      b.px(x0, y, MADEIRA[5]!);
      b.px(x0 + 1, y, MADEIRA[4]!);
      b.px(x0 + 2, y, MADEIRA[2]!);
    }
  }
  // a moldura e o fundo de cortiça
  for (let y = 15; y <= 36; y++) {
    for (let x = 3; x <= W - 4; x++) {
      const borda = y < 17 || y > 34 || x < 5 || x > W - 6;
      b.px(x, y, borda ? tonDe(MADEIRA, (y < 17 || x < 5 ? 4.6 : 3) + (h(x >> 2, y, 895) - 0.5) * 0.6) : tonDe(MADEIRA, 3.6 + (h(x, y, 896) - 0.5) * 1));
    }
  }
  // o mapa (um papel claro com a mata, o rio, o castelo e o ponto vermelho)
  for (let y = 18; y <= 32; y++) {
    for (let x = 9; x <= W - 7; x++) {
      let c = tonDe(PAPEL, 3.4 + (h(x, y, 897) - 0.5) * 0.6 - (y === 32 ? 1 : 0));
      if ((y < 21 || x < 11) && h(x, y, 898) > 0.35) c = mistura(c, rgb('#5f8a3e'), 0.55);
      if (Math.abs(x - (W - 10) - Math.sin(y * 0.7)) < 0.8) c = rgb('#4f86b4');
      b.px(x, y, c);
    }
  }
  b.ret(15, 24, 5, 3, rgb('#c89a5a'));
  b.ret(15, 24, 5, 1, rgb('#e6c086'));
  b.px(15, 23, rgb('#b04030'));
  b.px(19, 23, rgb('#b04030'));
  b.px(17, 22, rgb('#b04030'));
  b.ret(16, 29, 2, 2, rgb('#d83a2c'));
  b.px(16, 29, rgb('#ff8a70'));
  // o bilhete à esquerda e as tachinhas
  b.ret(5, 20, 4, 6, PAPEL[4]!);
  b.ret(5, 21, 3, 1, PAPEL[1]!);
  b.ret(5, 23, 3, 1, PAPEL[1]!);
  for (const [x, y] of [[10, 18], [W - 8, 18], [10, 32], [W - 8, 32], [6, 20]] as const) b.px(x, y, rgb('#c03a2a'));
  // a travessa de baixo
  b.ret(4, 37, W - 8, 2, MADEIRA[3]!);
  b.ret(4, 37, W - 8, 1, MADEIRA[4]!);
  // o telhadinho de tabuinhas (a cumeeira em cima, o beiral largo embaixo)
  for (let y = 3; y <= 14; y++) {
    const t = (y - 3) / 11;
    const meia = 8 + t * 8.5;
    const fileira = Math.floor((y - 3) / 3);
    for (let x = Math.floor(cx - meia); x < Math.ceil(cx + meia); x++) {
      const tabua = Math.floor((x + (fileira & 1) * 2) / 4);
      let v = 3.6 - ((y - 3) % 3) * 0.5 + (h(tabua, fileira, 899) - 0.5) * 0.9 - (x > cx ? 0.5 : 0);
      if ((x + (fileira & 1) * 2) % 4 === 0) v -= 1;
      if (y === 14) v = 1.4;
      b.px(x, y, tonDe(MADEIRA, v));
    }
  }
  b.ret(cx - 8, 2, 16, 1, MADEIRA[5]!);
  p.chao.sombra(o.x * T + 12, o.y * T + T - 3, 11, 3, 0.3);
  por(p, b, o.x * T + 8 - cx, o.y * T + T + 1 - H, o.y * T + T - 1);
}
