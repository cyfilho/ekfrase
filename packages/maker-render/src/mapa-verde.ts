// SPDX-License-Identifier: MPL-2.0

/**
 * O que nasce e o que se constrói na visão Mapa: copas, pinheiros, moitas, capim, flores, pedras, juncos, dunas e casas.
 * Cada desenho sai no tamanho em que aparece (de uma copa de 3 px, no mapa do mundo, a uma árvore de 90 px com folhas e
 * tronco, no zoom máximo). A luz vem da esquerda e do alto, como nas montanhas.
 */

import { hex, ramp, rampAt, type Ramp } from './color';
import { gradPx, hashPx, rng } from './noise';
import { memoPintura, type Pintura } from './pintura';

export type TomDaMata = 'verde' | 'oliva' | 'escuro' | 'outono' | 'neve';

const FOLHA: Readonly<Record<TomDaMata, Ramp>> = {
  verde: ramp('#15230f', '#243d18', '#385a20', '#54792a', '#7a9d38', '#a3c050', '#cfdf84'),
  oliva: ramp('#1f2410', '#363d17', '#515a1f', '#717b2a', '#959c3a', '#b9bb55', '#dcd888'),
  escuro: ramp('#0f1f14', '#1a3420', '#294d2b', '#3d6937', '#598748', '#80a861', '#b0cc8d'),
  outono: ramp('#2c180c', '#522b11', '#814616', '#ad661f', '#cf8b31', '#e6b052', '#f6d588'),
  neve: ramp('#1f2c33', '#3a4d55', '#5f757c', '#8ea3a8', '#bccbcd', '#e0e9ea', '#ffffff'),
};
const AGULHA: Readonly<Record<TomDaMata, Ramp>> = {
  verde: ramp('#0e1c12', '#183020', '#254630', '#366040', '#4d7c50', '#6f9c66'),
  oliva: ramp('#151d10', '#243219', '#374a22', '#4e642d', '#69803b', '#8da057'),
  escuro: ramp('#0b1716', '#132924', '#1e3d34', '#2d5546', '#427059', '#659177'),
  outono: ramp('#1c1c10', '#323218', '#4d4d22', '#6b692e', '#8c873d', '#b0a85a'),
  neve: ramp('#16262b', '#27414a', '#45626b', '#7f99a1', '#c3d2d7', '#ffffff'),
};
const TRONCO = ramp('#22140d', '#3d2617', '#5d3c24', '#815736', '#a5774e');
const SEIXO = ramp('#2f2e30', '#4d4c4d', '#6f6d6b', '#93908b', '#b6b2a9', '#d9d5ca');
const TINTA = hex('#1c150f');

const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);

/** Tela com transparência, com o dobro dos pontos nos desenhos pequenos (o traço fica macio). */
class Tela {
  readonly cor: Float32Array;
  constructor(
    readonly w: number,
    readonly h: number,
    readonly ss: number,
  ) {
    this.cor = new Float32Array(w * ss * h * ss * 4);
  }
  /** Pinta por cima. (x, y) em pixels finos. */
  por(x: number, y: number, c: number, a = 1): void {
    const W = this.w * this.ss;
    if (x < 0 || y < 0 || x >= W || y >= this.h * this.ss || a <= 0) return;
    const p = (y * W + x) * 4;
    const o = this.cor;
    const fica = o[p + 3]! * (1 - a);
    const t = a + fica;
    o[p] = (((c >> 16) & 255) * a + o[p]! * fica) / t;
    o[p + 1] = (((c >> 8) & 255) * a + o[p + 1]! * fica) / t;
    o[p + 2] = ((c & 255) * a + o[p + 2]! * fica) / t;
    o[p + 3] = t;
  }
  pintura(ax: number, ay: number): Pintura {
    const { w, h, ss, cor } = this;
    const px = new Uint8ClampedArray(w * h * 4);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        let r = 0;
        let g = 0;
        let b = 0;
        let a = 0;
        for (let j = 0; j < ss; j++) {
          for (let i = 0; i < ss; i++) {
            const p = ((y * ss + j) * w * ss + x * ss + i) * 4;
            const f = cor[p + 3]!;
            r += cor[p]! * f;
            g += cor[p + 1]! * f;
            b += cor[p + 2]! * f;
            a += f;
          }
        }
        if (a <= 0) continue;
        const q = (y * w + x) * 4;
        px[q] = r / a;
        px[q + 1] = g / a;
        px[q + 2] = b / a;
        px[q + 3] = (a / (ss * ss)) * 255;
      }
    }
    return { w, h, ax, ay, px };
  }
}

/** Sombra no chão, para a direita e para baixo. */
function sombra(t: Tela, cx: number, cy: number, rx: number, ry: number, forca: number): void {
  for (let y = Math.floor(cy - ry); y <= cy + ry; y++) {
    for (let x = Math.floor(cx - rx); x <= cx + rx; x++) {
      const d = ((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2;
      if (d < 1) t.por(x, y, TINTA, forca * Math.min(1, (1 - d) * 1.8));
    }
  }
}

/** Uma copa redonda de raio `r`, feita de cachos de folhas. */
export function copa(r: number, variante: number, tom: TomDaMata): Pintura {
  const raio = Math.max(2, Math.round(r));
  return memoPintura(`copa${raio}|${variante}|${tom}`, () => {
    if (raio >= 16) return copaDePerto(raio, variante, tom);
    const ss = raio <= 24 ? 2 : 1;
    const R = raio * ss;
    const s = rng(4100 + variante * 977);
    const w = Math.ceil(raio * 2.7) + 3;
    const grande = raio >= 9;
    const tronco = Math.round(raio * (grande ? 0.55 : 0.25));
    const h = Math.ceil(raio * 2.15) + tronco + 3 + Math.ceil(raio * 0.24);
    const t = new Tela(w, h, ss);
    const cx = (raio * 1.18 + 1) * ss;
    const cy = (raio * 1.08 + 1) * ss;
    const pe = cy + R * 0.9 + tronco * ss * 0.75;
    sombra(t, cx + R * 0.35, pe - R * 0.12, R * 1.05, R * 0.36, 0.5);
    if (grande) {
      // tronco com raízes, mais claro à esquerda
      const lt = Math.max(1.2, R * 0.13);
      for (let y = Math.floor(cy + R * 0.3); y <= pe; y++) {
        const p = (y - cy) / (pe - cy);
        const l = lt * (0.85 + Math.pow(clamp(p, 0, 1), 5) * 1.3);
        for (let x = Math.floor(cx - l); x <= cx + l; x++) {
          const u = (x - cx) / l;
          t.por(x, y, rampAt(TRONCO, 2.5 - u * 1.9 + (hashPx(x, Math.floor(y / (3 * ss)), 41) - 0.5) * 1.2), Math.abs(u) > 0.82 ? 0.9 : 1);
        }
      }
    }
    // os cachos: esferas de folhas, as de baixo primeiro
    const n = raio < 4 ? 4 : raio < 9 ? 7 : raio < 20 ? 13 : 24;
    const cachos: { x: number; y: number; r: number }[] = [{ x: 0, y: 0, r: R * 0.72 }];
    for (let i = 0; i < n; i++) {
      const a = (i / n) * 6.2832 + s() * 0.7;
      const d = R * (i % 3 === 2 ? 0.34 : 0.6) * (0.85 + s() * 0.3);
      cachos.push({ x: Math.cos(a) * d * 1.06, y: Math.sin(a) * d * 0.92, r: R * (raio < 9 ? 0.46 : 0.36) * (0.8 + s() * 0.45) });
    }
    const folhas = FOLHA[tom];
    const W = w * ss;
    const H = h * ss;
    const luz = new Float32Array(W * H).fill(-9);
    const folha = Math.max(1.4, R * 0.1);
    for (let y = 0; y < Math.min(H, cy + R * 1.2); y++) {
      for (let x = 0; x < W; x++) {
        const gx = x + (gradPx(x + 50, y, folha * 2.2, 510 + variante) - 0.5) * folha * 2.4;
        const gy = y + (gradPx(x, y + 50, folha * 2.2, 511 + variante) - 0.5) * folha * 2.4;
        let z = -1;
        let l = -9;
        for (const c of cachos) {
          const dx = (gx - cx - c.x) / c.r;
          const dy = (gy - cy - c.y) / c.r;
          const d = dx * dx + dy * dy;
          if (d >= 1) continue;
          const alto = Math.sqrt(1 - d);
          const zz = alto * c.r - (c.y + R) * 0.12;
          if (zz > z) {
            z = zz;
            l = -dx * 0.5 - dy * 0.62 + alto * 0.35;
          }
        }
        if (l > -9) luz[y * W + x] = l - ((x - cx) / R) * 0.22 - ((y - cy) / R) * 0.42;
      }
    }
    const tem = (x: number, y: number) => x >= 0 && y >= 0 && x < W && y < H && luz[y * W + x]! > -9;
    const traco = raio < 5 ? 1 : Math.max(1, Math.round(ss * (raio < 14 ? 0.9 : 1.2)));
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        const l = luz[y * W + x]!;
        if (l <= -9) continue;
        let v = 2.55 + l * 2.7 + (hashPx(x, y, 512 + variante) - 0.5) * 0.9;
        if (raio >= 12) v += (gradPx(x, y, folha * 1.5, 513) - 0.5) * 3.2; // as folhas
        if (!tem(x - traco, y) || !tem(x + traco, y) || !tem(x, y - traco) || !tem(x, y + traco)) v = Math.min(v, x - cx + (y - cy) < -R * 0.5 ? 1.4 : 0.1);
        t.por(x, y, rampAt(folhas, clamp(v, 0, 6)));
      }
    }
    return t.pintura(Math.round(cx / ss), Math.min(h - 1, Math.round(pe / ss)));
  });
}

/** A copa de perto: tronco, galhos e cachos pintados folha por folha. */
function copaDePerto(raio: number, variante: number, tom: TomDaMata): Pintura {
  const ss = raio <= 36 ? 2 : 1;
  const R = raio * ss;
  const s = rng(4100 + variante * 977);
  const tronco = Math.round(raio * 0.5);
  const w = Math.ceil(raio * 2.8) + 4;
  const h = Math.ceil(raio * 2.45) + tronco + 4;
  const t = new Tela(w, h, ss);
  const cx = (raio * 1.24 + 1) * ss;
  const cy = (raio * 1.14 + 1) * ss;
  const pe = cy + R * 0.95 + tronco * ss * 0.75;
  sombra(t, cx + R * 0.35, pe - R * 0.1, R * 1.1, R * 0.34, 0.5);
  const lt = R * 0.1;
  for (let y = Math.floor(cy + R * 0.2); y <= pe; y++) {
    const p = clamp((y - cy) / (pe - cy), 0, 1);
    const l = lt * (0.85 + Math.pow(p, 7) * 1.5);
    for (let x = Math.floor(cx - l); x <= cx + l; x++) {
      const u = (x - cx) / l;
      t.por(x, y, rampAt(TRONCO, 2.5 - u * 1.9 + (gradPx(x * 3, y, R * 0.12, 41) - 0.5) * 3.2));
    }
  }
  // os cachos, do fundo para a frente: a coroa de trás, a de baixo e, por cima, os do meio e do alto
  const cachos: { x: number; y: number; r: number }[] = [];
  for (const [n, d, c] of [[15, 0.78, 0.27], [12, 0.55, 0.3], [8, 0.3, 0.31], [3, 0.12, 0.3]] as const) {
    const giro = s() * 6.28;
    const volta = Array.from({ length: n }, (_, i) => {
      const a = giro + (i / n) * 6.2832 + (s() - 0.5) * 0.35;
      const longe = R * d * (0.88 + s() * 0.24);
      return { x: Math.cos(a) * longe * 1.05, y: Math.sin(a) * longe * 0.9 - R * (0.8 - d) * 0.16, r: R * c * (0.8 + s() * 0.4) };
    });
    cachos.push(...volta.sort((a, b) => b.y - a.y));
  }
  const folhas = FOLHA[tom];
  const f = clamp(R * 0.04, 1.5, 9); // meia folha
  for (const c of cachos) {
    // por baixo, a sombra do cacho; por cima, as folhas, mais claras no alto e à esquerda
    const fundo = 1.15 - (c.x / R) * 0.5 - (c.y / R) * 0.6;
    for (let y = -c.r; y <= c.r; y++) {
      for (let x = -c.r; x <= c.r; x++) {
        const d = Math.sqrt(x * x + y * y) / c.r;
        // (a beira é recortada; no meio nem se pergunta)
        if (d < 0.7 || (d < 1.25 && d + (gradPx(x + 90, y + 90, f * 3, 515 + variante) - 0.5) * 0.5 < 0.97)) t.por(Math.round(cx + c.x + x), Math.round(cy + c.y + y), rampAt(folhas, clamp(fundo - (y / c.r) * 0.7, 0, 6)));
      }
    }
    const n = Math.round(Math.pow(c.r / f, 2) * 1.5);
    for (let i = 0; i < n; i++) {
      const a = s() * 6.2832;
      const d = Math.sqrt((i + 0.5) / n) * 1.04;
      const lx = Math.cos(a) * d;
      const ly = Math.sin(a) * d;
      const alto = Math.sqrt(Math.max(0, 1 - d * d));
      const luz = -lx * 0.55 - ly * 0.75 + alto * 0.4;
      if (luz < -0.45 && s() < 0.75) continue;
      const v = 2.35 + luz * 2.1 - (c.x / R) * 0.65 - (c.y / R) * 1.05 + (s() - 0.5) * 1.3;
      const x0 = cx + c.x + lx * c.r;
      const y0 = cy + c.y + ly * c.r;
      // a folha: uma lasca inclinada para fora, com a ponta mais clara
      const g = a + (s() - 0.5) * 1.6;
      const ca = Math.cos(g);
      const sa = Math.sin(g);
      for (let y = Math.floor(-f); y <= f; y++) {
        for (let x = Math.floor(-f); x <= f; x++) {
          const q = (x * ca + y * sa) / f;
          const k = (-x * sa + y * ca) / (f * 0.56);
          if (q * q + k * k < 1) t.por(Math.round(x0 + x), Math.round(y0 + y), rampAt(folhas, clamp(v + q * 0.5 - (k > 0.1 ? 0.45 : 0), 0, 6)));
        }
      }
    }
  }
  // o contorno a pena, por fora das folhas
  const W = w * ss;
  const H = h * ss;
  const cheio = (x: number, y: number) => x >= 0 && y >= 0 && x < W && y < H && t.cor[(y * W + x) * 4 + 3]! > 0.9;
  const risca: [number, number][] = [];
  for (let y = 0; y < cy + R * 1.15; y++) for (let x = 0; x < W; x++) if (cheio(x, y) && (!cheio(x - 1, y) || !cheio(x + 1, y) || !cheio(x, y - 1) || !cheio(x, y + 1))) risca.push([x, y]);
  for (const [x, y] of risca) t.por(x, y, TINTA, 0.7);
  return t.pintura(Math.round(cx / ss), Math.round(pe / ss));
}

/** Um pinheiro com `h` pixels de altura. */
export function pinheiro(h: number, variante: number, tom: TomDaMata): Pintura {
  const alto = Math.max(5, Math.round(h));
  return memoPintura(`pinho${alto}|${variante}|${tom}`, () => {
    if (alto >= 50) return pinheiroDePerto(alto, variante, tom);
    const ss = alto <= 60 ? 2 : 1;
    const A = alto * ss;
    const s = rng(7300 + variante * 613);
    const meia = A * (0.25 + s() * 0.07);
    const w = Math.ceil((meia * 2.9) / ss) + 3;
    const tronco = Math.max(1, Math.round(alto * 0.09));
    const H = alto + tronco + 3 + Math.ceil((meia * 0.3) / ss);
    const t = new Tela(w, H, ss);
    const cx = (meia + ss * 1.5) | 0;
    const base = A + ss;
    sombra(t, cx + meia * 0.55, base + tronco * ss * 0.3, meia * 1.15, Math.max(ss, meia * 0.34), 0.5);
    for (let y = Math.floor(A * 0.8); y < base + tronco * ss; y++) for (let x = -Math.round(A * 0.022); x <= Math.round(A * 0.022); x++) t.por(cx + x, y, rampAt(TRONCO, 1.5 - x * 0.5));
    const andares = alto < 9 ? 2 : alto < 18 ? 3 : alto < 40 ? 5 : 8;
    const cores = AGULHA[tom];
    const dentro = (x: number, y: number): number => {
      if (y < ss || y >= base) return -1;
      const p = (y - ss) / (A - 1);
      const q = p * andares;
      const f = q - Math.floor(q);
      const ponta = (Math.floor(q) + 0.35 + f * 0.9) / andares;
      const franja = (hashPx(Math.floor((x - cx) / Math.max(1, A * 0.03)), Math.floor(q), 620 + variante) - 0.5) * 0.3;
      const l = meia * clamp(ponta, 0.03, 1) * (0.62 + 0.38 * f + franja * f);
      return Math.abs(x - cx) <= l ? f : -1;
    };
    for (let y = 0; y < base; y++) {
      for (let x = 0; x < w * ss; x++) {
        const f = dentro(x, y);
        if (f < 0) continue;
        const u = (x - cx) / meia;
        let v = 2.5 - u * 1.9 - (1 - f) * 1.5 + (hashPx(x, y, 621) - 0.5) * 0.9 + 0.5;
        if (tom === 'neve') v += f < 0.45 ? 1.8 : -1.2;
        if (alto >= 24) v += (gradPx(x * 1.6, y, A * 0.05, 622) - 0.5) * 2.4;
        const q = alto < 12 ? 1 : ss;
        if (dentro(x - q, y) < 0 || dentro(x + q, y) < 0 || dentro(x, y - q) < 0) v = Math.min(v, u < -0.1 ? 1 : 0);
        t.por(x, y, rampAt(cores, clamp(v, 0, 5)));
      }
    }
    return t.pintura(Math.round(cx / ss), Math.round(base / ss) + tronco - 1);
  });
}

/** O pinheiro de perto: o tronco e os galhos que caem, um a um, com as agulhas penduradas neles. */
function pinheiroDePerto(alto: number, variante: number, tom: TomDaMata): Pintura {
  const ss = alto <= 110 ? 2 : 1;
  const A = alto * ss;
  const s = rng(7300 + variante * 613);
  const meia = A * (0.25 + s() * 0.07);
  const w = Math.ceil((meia * 2.9) / ss) + 4;
  const tronco = Math.round(alto * 0.07);
  const t = new Tela(w, alto + tronco + 4 + Math.ceil((meia * 0.22) / ss), ss);
  const W = w * ss;
  const cx = Math.round(meia + ss * 2);
  const base = A + ss;
  const pe = base + tronco * ss;
  sombra(t, cx + meia * 0.5, pe - meia * 0.1, meia * 1.15, meia * 0.3, 0.5);
  for (let y = Math.floor(A * 0.06); y < pe; y++) {
    const l = A * (0.004 + 0.02 * (y / pe)) * (1 + Math.pow(y / pe, 14) * 0.7);
    for (let x = Math.floor(-l); x <= l; x++) t.por(cx + x, y, rampAt(TRONCO, 2.1 - (x / l) * 1.7 + (hashPx(x, y >> 2, 40) - 0.5) * 1.2));
  }
  const cores = AGULHA[tom];
  const agulha = Math.max(2.5, A * 0.024);
  const andares = Math.round(clamp(alto / 9, 11, 26));
  // de baixo para cima: o andar de cima cai sobre o de baixo
  for (let n = andares; n >= 0; n--) {
    const p = (n + 0.15) / (andares + 0.15);
    const y0 = ss * 2 + A * 0.03 + p * A * 0.84;
    const raio = meia * (0.07 + 0.93 * Math.pow(p, 0.86)) * (0.86 + s() * 0.2);
    const galhos = 7 + Math.round(p * 8);
    for (let i = 0; i < galhos; i++) {
      // de fora para o meio: os da frente ficam por cima
      const lado = i % 2 ? 1 : -1;
      const giro = clamp(1 - i / (galhos - 1) + (s() - 0.5) * 0.14, 0, 1); // 1 = de lado, 0 = de frente
      const dx = lado * raio * giro * (0.9 + s() * 0.2);
      const cai = raio * (0.2 + (1 - giro) * 0.34 + s() * 0.1) + A * 0.02;
      const passos = Math.max(4, Math.ceil(Math.hypot(dx, cai) / (agulha * 0.3)));
      for (let k = 0; k <= passos; k++) {
        const q = k / passos;
        const px = cx + dx * q;
        const py = y0 + cai * Math.pow(q, 1.5) - raio * 0.05 * Math.sin(q * 3.14);
        const larga = agulha * (1.25 - q * 0.6);
        const claro = 1.35 - (px - cx) / meia * 1.25 + q * 1.5 + (1 - giro) * 0.45;
        for (let a = 0; a < 3; a++) {
          const vx = lado * giro * 0.55 + (s() - 0.5) * 1.3;
          const c = larga * (0.7 + s() * 0.6);
          const tomDaAgulha = claro + (s() - 0.5) * 1.1;
          const fim = Math.ceil(c);
          for (let d = 0; d <= fim; d++) {
            const r = d / fim;
            let v = tomDaAgulha - r * 0.9;
            if (tom === 'neve') v += r < 0.45 ? 1.7 : -0.6;
            const x = Math.round(px + vx * d * 0.75);
            if (x >= 0 && x < W) t.por(x, Math.round(py + d * 0.8), rampAt(cores, clamp(v, 0, 5)));
          }
        }
      }
    }
  }
  return t.pintura(Math.round(cx / ss), Math.round(pe / ss) - 1);
}

/** Um tufo de capim com `h` pixels de altura: lâminas que se abrem em leque. */
export function capim(h: number, variante: number, seco: boolean): Pintura {
  const alto = Math.max(3, Math.round(h));
  return memoPintura(`capim${alto}|${variante}|${seco ? 1 : 0}`, () => {
    const ss = 2;
    const s = rng(8800 + variante * 331);
    const w = Math.ceil(alto * 1.7) + 2;
    const t = new Tela(w, alto + 2, ss);
    const A = alto * ss;
    const cx = (w * ss) / 2;
    const cores = seco ? ramp('#5d4a1f', '#8d742f', '#b89c47', '#dcc672', '#f2e3a4') : ramp('#22401a', '#3b6424', '#5d8a30', '#8ab145', '#bcd673');
    sombra(t, cx + ss, A, A * 0.42, Math.max(ss, A * 0.13), 0.35);
    const n = alto < 6 ? 5 : alto < 16 ? 9 : 17;
    for (let i = 0; i < n; i++) {
      const abre = ((i + 0.5) / n - 0.5) * 2;
      const tam = A * (0.55 + s() * 0.45) * (1 - Math.abs(abre) * 0.35);
      const x0 = cx + abre * A * 0.16;
      const curva = abre * A * 0.55 + (s() - 0.5) * A * 0.2;
      const claro = 0.8 + s() * 2.4 - abre * 0.5;
      const grosso = Math.max(0.5, A * 0.028);
      for (let k = 0; k <= tam; k += 0.5) {
        const p = k / tam;
        const l = grosso * (1 - p);
        const x = x0 + curva * p * p;
        for (let d = -l; d <= l; d += 0.7) t.por(Math.round(x + d), Math.round(A - k + Math.abs(curva) * p * p * 0.25), rampAt(cores, clamp(claro * (0.45 + 0.75 * p), 0, 4)));
      }
    }
    return t.pintura(Math.round(cx / ss), alto);
  });
}

const PETALAS: readonly (readonly [number, number])[] = [
  [hex('#5d6fd6'), hex('#9fb0ff')],
  [hex('#e7c33c'), hex('#fff0a0')],
  [hex('#e9e6ee'), hex('#ffffff')],
  [hex('#d9698a'), hex('#ffb4c6')],
  [hex('#9a5fc4'), hex('#d3a4f2')],
];

/** Um pé de flores com `h` pixels de altura. */
export function flores(h: number, variante: number): Pintura {
  const alto = Math.max(4, Math.round(h));
  return memoPintura(`flor${alto}|${variante}`, () => {
    const ss = 2;
    const s = rng(9900 + variante * 127);
    const A = alto * ss;
    const w = Math.ceil(alto * 1.3) + 2;
    const t = new Tela(w, alto + 2, ss);
    const cx = (w * ss) / 2;
    const [cor, brilho] = PETALAS[variante % PETALAS.length]!;
    const n = alto < 8 ? 3 : 6;
    for (let i = 0; i < n; i++) {
      const x1 = cx + ((i + 0.5) / n - 0.5) * A * 0.95;
      const y1 = A * (0.15 + s() * 0.4);
      for (let p = 0; p <= 1; p += 0.5 / A) t.por(Math.round(cx + (x1 - cx) * p * p), Math.round(A + (y1 - A) * p), rampAt(FOLHA.verde, 2 + p * 2));
      const r = Math.max(0.9, A * 0.085);
      for (let y = -r * 1.3; y <= r * 1.3; y++) for (let x = -r * 1.3; x <= r * 1.3; x++) if (x * x + y * y <= r * r * 1.3) t.por(Math.round(x1 + x), Math.round(y1 + y), x + y < 0 ? brilho : cor);
      if (r > 2) for (let y = -1; y <= 1; y++) for (let x = -1; x <= 1; x++) t.por(Math.round(x1) + x, Math.round(y1) + y, hex('#f3c64a'));
    }
    return t.pintura(Math.round(cx / ss), alto);
  });
}

/** Uma pedra lisa com `w` pixels de largura; às vezes com musgo. */
export function seixo(w: number, variante: number): Pintura {
  const larg = Math.max(2, Math.round(w));
  return memoPintura(`seixo${larg}|${variante}`, () => {
    const ss = larg <= 50 ? 2 : 1;
    const s = rng(6600 + variante * 271);
    const R = (larg * ss) / 2;
    const achata = 0.55 + s() * 0.25;
    const t = new Tela(larg + 6 + Math.round(larg * 0.25), Math.ceil(larg * achata) + 5, ss);
    const cx = R + 2 * ss;
    const cy = R * achata + 2 * ss;
    const musgo = s() < 0.3;
    sombra(t, cx + R * 0.3, cy + R * achata * 0.6, R * 1.05, R * achata * 0.55, 0.5);
    const forma = (x: number, y: number) => {
      const dx = (x - cx) / R;
      const dy = (y - cy) / (R * achata);
      return Math.sqrt(dx * dx + dy * dy) + (gradPx(x + 30, y + 30, R * 0.9, 66 + variante) - 0.5) * 0.42;
    };
    for (let y = 0; y < t.h * ss; y++) {
      for (let x = 0; x < t.w * ss; x++) {
        const d = forma(x, y);
        if (d > 0.98) continue;
        const dx = (x - cx) / R;
        const dy = (y - cy) / (R * achata);
        let v = 2.7 - dx * 1.2 - dy * 2.1 + (gradPx(x, y, R * 0.45, 67 + variante) - 0.5) * 2.2 + (hashPx(x, y, 68) - 0.5) * 0.6;
        if (d > 0.98 - 1.3 / R) v = Math.min(v, 0.2);
        const c = musgo && dy < 0.1 && gradPx(x, y, R * 0.6, 69 + variante) > 0.52 && larg > 7 ? rampAt(FOLHA.verde, clamp(v + 0.3, 1, 5)) : rampAt(SEIXO, clamp(v, 0, 5));
        t.por(x, y, c);
      }
    }
    return t.pintura(Math.round(cx / ss), Math.round((cy + R * achata * 0.8) / ss));
  });
}

/** Juncos do brejo, com a poça. */
export function juncos(h: number, variante: number): Pintura {
  const alto = Math.max(4, Math.round(h));
  return memoPintura(`junco${alto}|${variante}`, () => {
    const ss = 2;
    const s = rng(3500 + variante * 89);
    const A = alto * ss;
    const w = Math.ceil(alto * 1.9) + 2;
    const t = new Tela(w, alto + Math.ceil(alto * 0.3) + 2, ss);
    const cx = (w * ss) / 2;
    const agua = hex('#4f7f7c');
    for (let y = -A * 0.2; y <= A * 0.2; y++) for (let x = -A * 0.85; x <= A * 0.85; x++) if ((x / (A * 0.85)) ** 2 + (y / (A * 0.2)) ** 2 < 1) t.por(Math.round(cx + x), Math.round(A + y), y < -A * 0.06 ? hex('#8fb9ad') : agua, 0.8);
    const n = alto < 8 ? 4 : 9;
    for (let i = 0; i < n; i++) {
      const x0 = cx + ((i + 0.5) / n - 0.5) * A * 1.05;
      const tam = A * (0.55 + s() * 0.45);
      const pende = (s() - 0.5) * A * 0.3;
      for (let k = 0; k <= tam; k += 0.5) {
        const p = k / tam;
        const x = Math.round(x0 + pende * p * p);
        t.por(x, Math.round(A - k), rampAt(FOLHA.escuro, 1 + p * 3));
        if (i % 2 === 0 && p > 0.72 && p < 0.95) for (let d = -Math.ceil(A * 0.025); d <= Math.ceil(A * 0.025); d++) t.por(x + d, Math.round(A - k), hex('#6b3f1e'));
      }
    }
    return t.pintura(Math.round(cx / ss), alto);
  });
}

interface MedidasDaCasa {
  readonly x0: number;
  readonly y0: number;
  readonly W: number;
  readonly parede: number;
  readonly telhado: number;
  readonly empena: number;
  readonly pe: number;
  readonly cores: Ramp;
  readonly variante: number;
}

/** O que só se vê de perto: as telhas uma a uma, as vigas, a janela com vidro e folhas, a porta de tábuas e a chaminé. */
function casaDePerto(t: Tela, { x0, y0, W, parede, telhado, empena, pe, cores, variante }: MedidasDaCasa): void {
  const caixa = (xa: number, ya: number, xb: number, yb: number, c: (x: number, y: number) => number, a = 1) => {
    for (let y = Math.round(ya); y < Math.round(yb); y++) for (let x = Math.round(xa); x < Math.round(xb); x++) t.por(x, y, c(x, y), a);
  };
  const grao = (x: number, y: number) => (hashPx(x, y, 81) - 0.5) * 0.7;
  const viga = (x: number, y: number) => rampAt(TRONCO, 1.5 + grao(x >> 1, y));
  const meio = x0 + empena / 2;
  const g = Math.max(1, W * 0.022); // a espessura da madeira
  const topo = y0 + telhado;
  // as telhas: fileiras de peças arredondadas, mais escuras embaixo
  const fila = telhado / 8;
  const peca = W / 15;
  for (let y = 0; y < telhado; y++) {
    const p = y / telhado;
    const n = Math.floor(y / fila);
    const dentro = y / fila - n;
    for (let x = Math.ceil(meio + (empena / 2 + 1) * p); x <= x0 + W - (1 - p) * empena * 0.12; x++) {
      const u = x / peca + (n % 2) * 0.5 - p * 1.4;
      const q = u - Math.floor(u);
      const fresta = dentro > 0.84 || (q < 0.1 && dentro > 0.3) ? 1.3 : 0;
      t.por(x, y0 + y, rampAt(cores, clamp(3 - p * 0.7 + (0.5 - Math.abs(q - 0.45)) * 0.9 - fresta + (hashPx(Math.floor(u), n, 82 + variante) - 0.5) * 1.3 + grao(x, y) * 0.5, 0, 4)));
    }
  }
  // a sombra do beiral na parede
  caixa(x0 + empena, topo, x0 + W, topo + parede * 0.16, () => TINTA, 0.35);
  // as vigas da frente e dos cantos, e o alicerce de pedra
  caixa(x0, topo - g, x0 + empena, topo + g * 0.6, viga);
  for (const x of [x0, x0 + empena - g, x0 + W - g]) caixa(x, topo, x + g, pe, viga);
  for (let k = 0; k < telhado * 0.45; k++) t.por(Math.round(meio), Math.round(topo - k), viga(0, k));
  caixa(x0, pe - parede * 0.13, x0 + W, pe, (x, y) => rampAt(SEIXO, 2.3 + (hashPx(Math.floor(x / (g * 2.4)), Math.floor(y / (g * 1.6)), 83) - 0.5) * 2 + grao(x, y)));
  // a porta de tábuas, com o degrau
  const pa = x0 + empena * 0.34;
  const pb = x0 + empena * 0.68;
  const altoDaPorta = pe - parede * 0.76;
  caixa(pa - g, altoDaPorta - g, pb + g, pe, viga);
  caixa(pa, altoDaPorta, pb, pe, (x, y) => rampAt(TRONCO, 2.9 + grao(x >> 2, y) - (Math.round(x - pa) % Math.max(3, Math.round(g * 1.8)) === 0 ? 1.6 : 0)));
  t.por(Math.round(pb - g), Math.round(pe - parede * 0.36), hex('#e8c65a'));
  caixa(pa - g * 1.5, pe - g, pb + g * 1.5, pe + g * 0.5, () => rampAt(SEIXO, 3.6));
  // as janelas: uma ou duas, com o vidro em cruz e as folhas abertas
  const claras = variante % 3 === 0 ? [0.57, 0.8] : [0.68];
  for (const onde of claras) {
    const l = W * 0.055;
    const c = x0 + W * onde + l;
    const ya = pe - parede * 0.72;
    const yb = pe - parede * 0.32;
    const folha = variante % 2 ? hex('#3f6b58') : hex('#4b6688');
    caixa(c - l * 2, ya, c + l * 2, yb, (_x, y) => (Math.round(y - ya) % Math.max(3, Math.round(g * 1.4)) === 0 ? TINTA : folha), 0.9);
    caixa(c - l - g * 0.6, ya - g * 0.6, c + l + g * 0.6, yb + g * 0.6, viga);
    caixa(c - l, ya, c + l, yb, (x, y) => (x - c + (y - ya) < l * 0.4 ? hex('#a9cbd6') : hex('#3f5a70')));
    caixa(c - g * 0.3, ya, c + Math.max(1, g * 0.3), yb, viga);
    caixa(c - l, (ya + yb) / 2, c + l, (ya + yb) / 2 + Math.max(1, g * 0.5), viga);
  }
  // a chaminé
  const ch = x0 + W * (0.74 + (variante % 3) * 0.05);
  const yc = y0 + telhado * 0.36;
  caixa(ch, yc - telhado * 0.3, ch + W * 0.075, yc, (x, y) => rampAt(SEIXO, 2.7 - ((x - ch) / W) * 16 + (hashPx(Math.floor(x / (g * 1.5)), Math.floor(y / g), 84) - 0.5) * 1.6));
  caixa(ch - g * 0.5, yc - telhado * 0.34, ch + W * 0.075 + g * 0.5, yc - telhado * 0.27, () => rampAt(SEIXO, 1));
}

const TELHA = ramp('#4c1d14', '#7a3120', '#a8492c', '#cd6b3e', '#e79660');
const REBOCO = ramp('#5a4632', '#8c7355', '#c0a67e', '#e2cda2', '#f6e8c6');

/** Uma casa com `w` pixels de largura: telhado de duas águas, parede clara, porta e janela. */
export function casa(w: number, variante: number): Pintura {
  const larg = Math.max(5, Math.round(w));
  return memoPintura(`casa${larg}|${variante}`, () => {
    const ss = larg <= 60 ? 2 : 1;
    const s = rng(7100 + variante * 419);
    const W = larg * ss;
    const parede = W * (0.3 + s() * 0.1);
    const telhado = W * (0.4 + s() * 0.12);
    const empena = W * (0.36 + s() * 0.08); // a frente da casa; o resto é a água do telhado
    const t = new Tela(larg + 4 + Math.round(larg * 0.2), Math.ceil((parede + telhado) / ss) + 4, ss);
    const x0 = 2 * ss;
    const y0 = 2 * ss;
    const chao = y0 + telhado + parede;
    sombra(t, x0 + W * 0.62, chao, W * 0.6, W * 0.12, 0.5);
    const palha = variante % 4 === 3;
    const cores = palha ? ramp('#5d451b', '#8d6c2c', '#bd963f', '#deba5f', '#f3dc92') : TELHA;
    for (let y = Math.floor(y0 + telhado * 0.7); y < chao; y++) for (let x = x0; x < x0 + W; x++) if (x < x0 + empena || y > y0 + telhado) t.por(x, y, rampAt(REBOCO, (x < x0 + empena ? 3.3 : 2) + (hashPx(x, y, 71) - 0.5) * 0.5));
    for (let y = 0; y <= telhado; y++) {
      const p = y / telhado;
      const meio = x0 + empena / 2;
      // a empena (triângulo da frente)
      for (let x = Math.floor(meio - (empena / 2) * p); x <= meio + (empena / 2) * p; x++) t.por(x, y0 + y, rampAt(REBOCO, 3.1));
      // a água do telhado, com as fileiras de telha
      for (let x = Math.floor(meio + (empena / 2 + ss) * p - 1); x <= x0 + W - (1 - p) * empena * 0.12; x++) {
        const fila = Math.floor(y / Math.max(1.5, telhado / 6));
        t.por(x, y0 + y, rampAt(cores, clamp(3.1 - p * 1.1 + (fila % 2) * 0.5 + (hashPx(Math.floor(x / Math.max(1, W / 22)), fila, 72 + variante) - 0.5) * 1.1, 0, 4)));
      }
      for (const lado of [-1, 1]) for (let d = 0; d < Math.max(1, ss * larg * 0.045); d++) t.por(Math.round(meio + lado * ((empena / 2) * p + d)), y0 + y, rampAt(cores, lado < 0 ? 2.6 : 0.7));
    }
    const pe = Math.round(chao);
    if (larg >= 9) {
      for (let y = Math.round(pe - parede * 0.7); y < pe; y++) for (let x = Math.round(x0 + empena * 0.38); x < x0 + empena * 0.64; x++) t.por(x, y, hex('#4a2d1a'));
      for (let y = Math.round(pe - parede * 0.68); y < pe - parede * 0.32; y++) for (let x = Math.round(x0 + W * 0.62); x < x0 + W * 0.74; x++) t.por(x, y, hex('#3a4a5c'));
    }
    if (larg >= 30) casaDePerto(t, { x0, y0, W, parede, telhado, empena, pe, cores, variante });
    // contorno a pena
    const Wt = t.w * ss;
    const cheio = (x: number, y: number) => x >= 0 && y >= 0 && x < Wt && y < t.h * ss && t.cor[(y * Wt + x) * 4 + 3]! > 0.9;
    const risca: [number, number][] = [];
    for (let y = 0; y < t.h * ss; y++) for (let x = 0; x < Wt; x++) if (cheio(x, y) && (!cheio(x - 1, y) || !cheio(x + 1, y) || !cheio(x, y - 1) || !cheio(x, y + 1))) risca.push([x, y]);
    for (const [x, y] of risca) t.por(x, y, TINTA, 0.85);
    return t.pintura(Math.round((x0 + W / 2) / ss), Math.round(pe / ss));
  });
}
