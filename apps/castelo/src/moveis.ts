// SPDX-License-Identifier: MPL-2.0

/**
 * Os móveis dos interiores (salão do cartógrafo do Maker, sala de aula do Vernákula, escritório do Writer). Mesma regra do
 * pátio: cada um tem altura, contorno e sombra; os que ficam na parede do fundo sobem por ela.
 */
import { C, tonDe } from './cores';
import { T } from './chao';
import type { Objeto } from './mundo';
import { barril, caixote, type Pincel } from './objetos';
import { acender, vela as velaAcesa } from './fogo';
import { Buf, h, luz, manchas, mistura, rampa, rgb, ruido, type RGB } from './pixels';

const PAPEL = rampa('#e9dcb8', 0.7);
const MAR = rgb('#7fb0c0');

function novo(p: Pincel, w: number, hh: number): Buf {
  return new Buf(w, hh, p.noite, p.luar);
}

function por(p: Pincel, b: Buf, x: number, y: number, base: number, contorno = true): void {
  if (contorno) b.contorno(C.tinta);
  p.sprites.push({ x, y, base, buf: b });
}

const pe = (o: Objeto) => (o.y + o.h) * T - 1;

/** Tampo de madeira com borda grossa e face da frente; devolve onde o tampo começa. */
function mesaBase(b: Buf, x: number, y: number, w: number, hTampo: number, hFace: number, pernas: number[], escura = false, perna = hFace + 6): void {
  const m = escura ? rampa('#5e3a22') : C.madeira;
  for (const px of pernas) {
    b.ret(px, y + hTampo, 3, perna, m[1]!);
    b.ret(px + 2, y + hTampo, 1, perna, m[0]!);
  }
  for (let yy = 0; yy < hTampo; yy++) for (let xx = 0; xx < w; xx++) b.px(x + xx, y + yy, tonDe(m, 2.6 + (ruido(xx, yy * 4, 6, 300) - 0.5) * 0.8 + (yy === 0 ? 0.9 : 0)));
  b.ret(x, y + hTampo, w, hFace, m[1]!);
  b.ret(x, y + hTampo + hFace - 1, w, 1, m[0]!);
}

/** Pergaminho com um mapa pequeno: mar, terra com relevo, matas, um rio e a rosa dos ventos. */
function mapinha(b: Buf, x0: number, y0: number, w: number, hh: number, s: number): void {
  for (let y = 0; y < hh; y++) {
    for (let x = 0; x < w; x++) {
      const borda = x === 0 || y === 0 || x === w - 1 || y === hh - 1;
      const terra = manchas(x * 3 + s * 50, y * 3, 34, s) - Math.hypot((x - w / 2) / w, (y - hh / 2) / hh) * 0.55 > 0.2;
      let cor: RGB = terra ? PAPEL[3]! : mistura(MAR, PAPEL[3]!, 0.25);
      if (terra) {
        const alt = manchas(x * 3 + 90, y * 3, 18, s + 1);
        if (alt > 0.7) cor = rgb('#a88a6a');
        else if (alt < 0.32) cor = rgb('#8fae6a');
        const costa = manchas((x + 1) * 3 + s * 50, y * 3, 34, s) - Math.hypot((x + 1 - w / 2) / w, (y - hh / 2) / hh) * 0.55 <= 0.2 || manchas(x * 3 + s * 50, (y + 1) * 3, 34, s) - Math.hypot((x - w / 2) / w, (y + 1 - hh / 2) / hh) * 0.55 <= 0.2;
        if (costa) cor = rgb('#5a4630');
      }
      if (borda) cor = PAPEL[1]!;
      b.px(x0 + x, y0 + y, cor);
    }
  }
  // montanhas (^) e matas (pontos)
  for (let k = 0; k < Math.floor(w / 5); k++) {
    const x = x0 + 3 + Math.floor(h(k, s, 301) * (w - 6));
    const y = y0 + 3 + Math.floor(h(k, s, 302) * (hh - 6));
    const i = (y * b.w + x) * 4;
    const terra = b.d[i]! > 150 && b.d[i + 2]! < 150;
    if (!terra) continue;
    if (k % 2) {
      b.px(x, y, rgb('#5a4630'));
      b.px(x - 1, y + 1, rgb('#5a4630'));
      b.px(x + 1, y + 1, rgb('#7a6448'));
    } else b.px(x, y, rgb('#4d7a3a'));
  }
  // rosa dos ventos no canto
  const rx = x0 + w - 6;
  const ry = y0 + 5;
  b.px(rx, ry - 3, rgb('#9b3442'));
  b.px(rx, ry - 2, rgb('#9b3442'));
  b.ret(rx - 2, ry, 5, 1, rgb('#5a4630'));
  b.ret(rx, ry - 1, 1, 4, rgb('#5a4630'));
}

/** A vela de mesa no castiçal: apagada de dia, acesa à noite (FB-0039, `fogo.ts`). */
function vela(b: Buf, _p: Pincel, x: number, y: number): void {
  b.ret(x, y, 2, 4, rgb('#efe6cf'));
  b.ret(x + 1, y, 1, 4, rgb('#cfc3a4'));
  b.ret(x - 1, y + 4, 4, 1, rgb('#b8913a'));
  velaAcesa(b, x, y, true);
  b.brilho(x + 0.5, y, 20, C.luzQuente, 0.45);
}

export function mesaMapa(p: Pincel, o: Objeto): void {
  const W = o.w * T;
  // FB-0003: as pernas vão até o pé do desenho (antes acabavam 9 px acima e a mesa parecia flutuar)
  const H = 2 + 30 + 12;
  const b = novo(p, W, H);
  mesaBase(b, 0, 2, W, 30, 6, [3, W - 6, W / 2 - 2], true);
  mapinha(b, 6, 5, W - 12, 24, 3);
  // ferramentas: compasso, tinteiro, pena, alfinetes, velas
  b.linha(W - 22, 8, W - 16, 20, rgb('#b8913a'));
  b.linha(W - 22, 8, W - 26, 20, rgb('#d8b85a'));
  b.ret(10, 22, 4, 4, rgb('#1d2433'));
  b.px(11, 22, rgb('#5a6a8a'));
  b.linha(13, 21, 19, 14, rgb('#f4f1e4'));
  for (const [x, y] of [[30, 12], [44, 18], [58, 10]] as const) {
    b.px(x, y, rgb('#d9534f'));
    b.px(x, y + 1, rgb('#6b2a2a'));
  }
  vela(b, p, 3, 2);
  vela(b, p, W - 5, 2);
  por(p, b, o.x * T, pe(o) - (H - 1), pe(o));
  // a sombra fica embaixo do tampo, colada nas pernas (luz de cima à esquerda: puxa um pouco para a direita)
  p.chao.sombra(o.x * T + W / 2 + 3, pe(o) - 3, W / 2 + 1, 5, 0.32);
  for (const px of [3, W - 6, W / 2 - 2]) p.chao.sombra(o.x * T + px + 2, pe(o) - 1, 3, 1.5, 0.3);
  p.chao.brilho(o.x * T + W / 2, o.y * T + 20, 70, C.luzQuente, 0.3);
}

export function globo(p: Pincel, o: Objeto): void {
  const b = novo(p, 32, 40);
  const cx = 16;
  const yb = 38;
  // pé de três pernas
  b.linha(cx, yb - 12, cx - 9, yb, C.madeira[1]!);
  b.linha(cx, yb - 12, cx + 9, yb, C.madeira[0]!);
  b.ret(cx - 1, yb - 14, 2, 14, C.madeira[2]!);
  // esfera com continentes e luz
  const r = 11;
  const gy = yb - 26;
  for (let y = -r; y <= r; y++) {
    for (let x = -r; x <= r; x++) {
      const d = Math.hypot(x, y) / r;
      if (d > 1) continue;
      const nz = Math.sqrt(1 - d * d);
      const lu = (-x / r) * 0.5 + (-y / r) * 0.5 + nz * 0.6;
      const terra = manchas(x * 4 + 40, y * 4, 22, 310) > 0.55;
      const base: RGB = terra ? rgb('#8fae6a') : rgb('#4f8fbf');
      b.px(cx + x, gy + y, luz(base, (lu - 0.5) * 0.7));
    }
  }
  b.px(cx - 5, gy - 5, rgb('#f4f9ff'));
  // meridiano de latão
  for (let a = -2.3; a <= 2.3; a += 0.05) b.px(cx + Math.round(Math.sin(a) * (r + 2)), gy - Math.round(Math.cos(a) * (r + 2)), a < 0 ? rgb('#e2c46a') : rgb('#a8822e'));
  por(p, b, o.x * T, pe(o) - yb, pe(o));
  p.chao.sombra(o.x * T + 20, pe(o) - 2, 11, 3.5, 0.28);
}

export function lunetaTripe(p: Pincel, o: Objeto): void {
  const b = novo(p, 32, 44);
  const yb = 42;
  const cx = 14;
  b.linha(cx, yb - 20, cx - 9, yb, C.madeira[2]!);
  b.linha(cx, yb - 20, cx + 8, yb, C.madeira[1]!);
  b.linha(cx, yb - 20, cx + 1, yb - 2, C.madeira[0]!);
  const lat = rampa('#b8913a');
  for (let k = 0; k < 22; k++) {
    const x = cx - 8 + k;
    const y = yb - 16 - Math.round(k * 0.95);
    const larg = 3 - Math.floor(k / 9);
    for (let d = 0; d < larg; d++) b.px(x, y + d, d === 0 ? lat[4]! : d === larg - 1 ? lat[1]! : lat[2]!);
    if (k % 7 === 0) b.px(x, y + larg, lat[0]!);
  }
  b.ret(cx + 13, yb - 39, 3, 3, rgb('#cfe6f2'));
  por(p, b, o.x * T, pe(o) - yb, pe(o));
  p.chao.sombra(o.x * T + 18, pe(o) - 2, 10, 3, 0.25);
}

/** Mapa grande emoldurado, pendurado na parede do fundo. */
export function quadro(p: Pincel, o: Objeto): void {
  const W = o.w * T;
  const H = o.h * T - 4;
  const b = novo(p, W, H + 6);
  // cordão
  b.linha(W / 2, 0, 10, 6, C.madeira[0]!);
  b.linha(W / 2, 0, W - 10, 6, C.madeira[0]!);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const d = Math.min(x, y, W - 1 - x, H - 1 - y);
      if (d < 4) b.px(x, y + 5, tonDe(rampa('#7a4a28'), d === 0 ? 0.3 : d === 1 ? 3.6 : d === 3 ? 1 : 2.4));
    }
  }
  mapinha(b, 4, 9, W - 8, H - 8, 7);
  por(p, b, o.x * T, o.y * T - 2, pe(o) - 8);
}

export function escrivaninha(p: Pincel, o: Objeto): void {
  const W = o.w * T;
  const H = o.h * T + 8;
  const b = novo(p, W, H);
  mesaBase(b, 2, 4, W - 4, 16, 8, [4, W - 9], false, H - 20);
  // gavetas
  for (const gx of [8, W - 22]) {
    b.ret(gx, 21, 14, 6, C.madeira[2]!);
    b.ret(gx + 6, 23, 2, 1, rgb('#e2c46a'));
  }
  // livro aberto, rolos, pena, vela
  b.ret(12, 7, 18, 9, PAPEL[3]!);
  b.ret(20, 7, 1, 9, PAPEL[0]!);
  for (let k = 0; k < 4; k++) {
    b.ret(13, 9 + k * 2, 6, 1, PAPEL[1]!);
    b.ret(22, 9 + k * 2, 6, 1, PAPEL[1]!);
  }
  for (let k = 0; k < 3; k++) {
    b.ret(36 + k * 5, 6 + (k & 1), 4, 9, rgb('#efe2c0'));
    b.ret(36 + k * 5, 6 + (k & 1), 4, 1, rgb('#c9a24a'));
  }
  b.linha(30, 14, 34, 5, rgb('#f4f1e4'));
  b.ret(W - 12, 9, 4, 5, rgb('#1d2433'));
  vela(b, p, 6, 4);
  // cadeira na frente, de costas para nós
  const cx = W / 2 - 6;
  b.ret(cx, H - 12, 12, 10, C.madeira[2]!);
  b.ret(cx + 1, H - 11, 10, 4, rgb('#7a2a32'));
  b.ret(cx, H - 2, 2, 2, C.madeira[0]!);
  b.ret(cx + 10, H - 2, 2, 2, C.madeira[0]!);
  por(p, b, o.x * T, pe(o) - (H - 1), pe(o));
  p.chao.sombra(o.x * T + W / 2 + 6, pe(o) - 2, W / 2, 5, 0.28);
}

/** Estante alta encostada na parede: sobe dois ladrilhos pela parede. */
export function estante(p: Pincel, o: Objeto): void {
  const W = o.w * T;
  const H = T + 34;
  const b = novo(p, W, H);
  const m = rampa('#6a4228');
  b.ret(0, 0, W, H, m[1]!);
  b.ret(0, 0, W, 3, m[3]!);
  b.ret(0, 3, 2, H - 3, m[2]!);
  b.ret(W - 2, 3, 2, H - 3, m[0]!);
  const cores = ['#8f3a52', '#2f6f8f', '#c9a24a', '#5d6b2f', '#6b4a2b', '#4a3f73', '#b85a3a', '#e8dcc0'].map(rgb);
  for (let prat = 0; prat < 4; prat++) {
    const y = 4 + prat * 12;
    b.ret(2, y, W - 4, 10, m[0]!);
    let x = 3;
    let k = 0;
    while (x < W - 4) {
      const larg = 2 + Math.floor(h(o.x * 9 + prat, k, 320) * 2);
      const alt = 6 + Math.floor(h(o.x * 9 + prat, k, 321) * 4);
      const cor = cores[Math.floor(h(o.x * 9 + prat, k, 322) * cores.length)]!;
      if (h(o.x + prat, k, 323) > 0.88 && x < W - 8) {
        // livro deitado ou um vidrinho
        b.ret(x, y + 7, 5, 3, cor);
        b.ret(x, y + 7, 5, 1, luz(cor, 0.3));
        x += 6;
      } else {
        b.ret(x, y + 10 - alt, larg, alt, cor);
        b.ret(x, y + 10 - alt, 1, alt, luz(cor, 0.25));
        b.px(x, y + 12 - alt, luz(cor, -0.4));
        x += larg;
      }
      k++;
    }
    b.ret(1, y + 10, W - 2, 2, m[3]!);
  }
  por(p, b, o.x * T, pe(o) - (H - 1), pe(o));
}

export function bau(p: Pincel, o: Objeto): void {
  const b = novo(p, 18, 16);
  const yb = 14;
  b.ret(1, 3, 16, 12, C.madeira[2]!);
  b.ret(1, 3, 16, 5, C.madeira[3]!);
  b.ret(1, 8, 16, 1, C.tinta);
  for (const x of [3, 13]) b.ret(x, 3, 2, 12, C.ferro[1]!);
  b.ret(8, 7, 3, 4, rgb('#e2c46a'));
  b.px(9, 9, C.tinta);
  por(p, b, o.x * T - 1, pe(o) - yb, pe(o));
  p.chao.sombra(o.x * T + 10, pe(o) - 1, 9, 2.5, 0.28);
}

export function vaso(p: Pincel, o: Objeto): void {
  const b = novo(p, 20, 30);
  const yb = 28;
  const cx = 10;
  for (let y = yb - 9; y <= yb; y++) {
    const m = 4 + (yb - y) * 0.25;
    for (let x = Math.floor(-m); x <= Math.ceil(m); x++) b.px(cx + x, y, tonDe(rampa('#b0603a'), 2.6 - x * 0.3 - (y === yb - 9 ? -1 : 0)));
  }
  // folhas longas em leque
  for (let k = 0; k < 9; k++) {
    const a = -Math.PI / 2 + (k - 4) * 0.33;
    const comp = 10 + h(o.x, k, 330) * 6;
    for (let r = 0; r < comp; r++) {
      const x = cx + Math.cos(a) * r;
      const y = yb - 10 + Math.sin(a) * r + (r * r) / 40;
      b.px(x, y, tonDe(C.folha[0]!, 1.5 + (k < 4 ? 1 : 0) + r / comp));
      b.px(x + 1, y, tonDe(C.folha[0]!, 1 + r / comp));
    }
  }
  por(p, b, o.x * T - 2, pe(o) - yb, pe(o));
  p.chao.sombra(o.x * T + 10, pe(o) - 1, 6, 2, 0.28);
}

// ---------- sala de aula ----------

export function lousa(p: Pincel, o: Objeto): void {
  const W = o.w * T;
  const H = o.h * T - 2;
  const b = novo(p, W, H + 4);
  const verde = rampa('#2f4f3a', 0.6);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const d = Math.min(x, y, W - 1 - x, H - 1 - y);
      if (d < 3) b.px(x, y + 2, tonDe(C.madeira, d === 0 ? 0.4 : d === 1 ? 3.4 : 2));
      else b.px(x, y + 2, tonDe(verde, 2 + (manchas(x, y, 10, 340) - 0.5) * 0.8));
    }
  }
  // "escrita" de giz: rabiscos em linhas (sem letras de verdade), um sol e uma casinha
  const giz = rgb('#eceadf');
  for (let linha = 0; linha < 3; linha++) {
    let x = 8;
    const y = 8 + linha * 6;
    while (x < W * 0.62) {
      const larg = 3 + Math.floor(h(x, linha, 341) * 9);
      for (let k = 0; k < larg; k++) b.px(x + k, y + 2 + Math.round(Math.sin((x + k) * 1.3) * 1), giz, 0.85);
      x += larg + 3;
    }
  }
  const sx = Math.floor(W * 0.78);
  b.elipse(sx, 12, 3.5, 3.5, rgb('#f2d04a'), 0.9);
  for (let k = 0; k < 8; k++) b.px(sx + Math.round(Math.cos(k * 0.785) * 6), 12 + Math.round(Math.sin(k * 0.785) * 6), rgb('#f2d04a'), 0.9);
  const hx = Math.floor(W * 0.88);
  b.linha(hx - 6, 18, hx, 12, giz, 0.85);
  b.linha(hx, 12, hx + 6, 18, giz, 0.85);
  b.ret(hx - 5, 18, 11, 1, giz, 0.85);
  b.ret(hx - 5, 18, 1, 7, giz, 0.85);
  b.ret(hx + 5, 18, 1, 7, giz, 0.85);
  b.ret(hx - 5, 25, 11, 1, giz, 0.85);
  // aparador com giz e apagador
  b.ret(2, H, W - 4, 3, C.madeira[3]!);
  b.ret(2, H + 3, W - 4, 1, C.madeira[0]!);
  for (const [x, c] of [[20, '#f4f1e4'], [26, '#f2d04a'], [31, '#e98fb0']] as const) b.ret(x, H, 4, 1, rgb(c));
  b.ret(W - 30, H - 2, 9, 3, rgb('#6b4a2b'));
  b.ret(W - 30, H, 9, 1, rgb('#d8d0c0'));
  por(p, b, o.x * T, o.y * T + 2, pe(o) - 8);
}

export function mesaProfessor(p: Pincel, o: Objeto): void {
  const W = o.w * T;
  const b = novo(p, W, 28);
  mesaBase(b, 0, 2, W, 12, 10, [], false);
  // gaveteiro de frente
  b.ret(4, 15, W - 8, 8, C.madeira[2]!);
  b.ret(W / 2 - 1, 18, 3, 1, rgb('#e2c46a'));
  // pilha de livros, maçã, papéis
  const lv = ['#8f3a52', '#2f6f8f', '#c9a24a'].map(rgb);
  lv.forEach((c, k) => {
    b.ret(4 - k, 4 - k * 3 + 6, 12, 3, c);
    b.ret(4 - k, 4 - k * 3 + 6, 12, 1, luz(c, 0.3));
  });
  b.elipse(W - 10, 7, 2.6, 2.4, rgb('#d9534f'));
  b.px(W - 11, 6, rgb('#f2a0a0'));
  b.px(W - 10, 4, C.folha[0]![2]!);
  b.ret(20, 4, 12, 8, PAPEL[3]!);
  b.ret(22, 6, 8, 1, PAPEL[1]!);
  b.ret(22, 8, 6, 1, PAPEL[1]!);
  por(p, b, o.x * T, pe(o) - 27, pe(o));
  p.chao.sombra(o.x * T + W / 2 + 6, pe(o) - 1, W / 2, 4, 0.28);
}

export function carteira(p: Pincel, o: Objeto): void {
  const W = o.w * T;
  const b = novo(p, W, 26);
  // tampo e pés
  b.ret(2, 2, W - 4, 9, C.madeiraClara[3]!);
  b.ret(2, 2, W - 4, 1, C.madeiraClara[4]!);
  b.ret(2, 11, W - 4, 2, C.madeiraClara[1]!);
  for (const x of [3, W - 6]) b.ret(x, 13, 2, 5, C.ferro[1]!);
  // caderno e lápis
  b.ret(8, 4, 9, 6, PAPEL[4]!);
  b.ret(12, 4, 1, 6, PAPEL[1]!);
  b.linha(19, 9, 24, 5, rgb('#f2d04a'));
  // cadeira atrás (embaixo, do nosso lado)
  b.ret(9, 17, 14, 4, C.madeira[2]!);
  b.ret(9, 21, 14, 2, C.madeira[1]!);
  b.ret(10, 23, 2, 3, C.ferro[1]!);
  b.ret(20, 23, 2, 3, C.ferro[1]!);
  por(p, b, o.x * T, pe(o) - 21, pe(o) + 4);
  p.chao.sombra(o.x * T + W / 2 + 4, pe(o) + 2, W / 2 - 2, 3.5, 0.25);
}

export function armario(p: Pincel, o: Objeto): void {
  const W = o.w * T;
  const H = T + 34;
  const b = novo(p, W, H);
  const m = rampa('#7a4e2c');
  b.ret(0, 0, W, 4, m[3]!);
  b.ret(1, 4, W - 2, H - 4, m[2]!);
  for (const x of [3, W / 2 + 1]) {
    b.ret(x, 7, W / 2 - 4, H - 14, m[1]!);
    b.ret(x + 1, 8, W / 2 - 6, H - 16, m[2]!);
    b.ret(x + 1, 8, 1, H - 16, m[3]!);
  }
  b.px(W / 2 - 2, H / 2, rgb('#e2c46a'));
  b.px(W / 2 + 2, H / 2, rgb('#e2c46a'));
  b.ret(1, H - 5, W - 2, 5, m[0]!);
  por(p, b, o.x * T, pe(o) - (H - 1), pe(o));
  p.chao.sombra(o.x * T + W / 2 + 4, pe(o) - 1, W / 2, 3, 0.28);
}

export function relogio(p: Pincel, o: Objeto): void {
  const b = novo(p, 16, 30);
  const m = rampa('#6a4228');
  b.ret(3, 12, 10, 16, m[2]!);
  b.ret(5, 15, 6, 10, m[0]!);
  b.ret(7, 15, 2, 7, rgb('#b8913a'));
  b.elipse(8, 23, 2, 2, rgb('#e2c46a'));
  b.elipse(8, 8, 7, 7, m[1]!);
  b.elipse(8, 8, 5.5, 5.5, rgb('#f4ecd8'));
  por(p, b, o.x * T, o.y * T + 2, pe(o) - 8);
  // FB-0037: os ponteiros mostram a hora de verdade (a do aparelho), a cada quadro; vale também com menos movimento
  const cx = o.x * T + 8;
  const cy = o.y * T + 2 + 8;
  p.sprites[p.sprites.length - 1]!.anim = (c) => {
    const agora = new Date();
    const min = agora.getMinutes() + agora.getSeconds() / 60;
    const hora = (agora.getHours() % 12) + min / 60;
    const ponteiro = (fracao: number, comp: number, cor: string) => {
      const a = fracao * Math.PI * 2;
      c.fillStyle = cor;
      for (let r = 0; r <= comp; r++) c.fillRect(Math.round(cx + Math.sin(a) * r), Math.round(cy - Math.cos(a) * r), 1, 1);
    };
    ponteiro(min / 60, 4, '#2a1a10');
    ponteiro(hora / 12, 2.6, '#2a1a10');
    c.fillStyle = '#b8913a';
    c.fillRect(cx, cy, 1, 1);
  };
}

// ---------- salão do cartógrafo: lareira e cantinho de leitura ----------

/** Lareira de pedra na parede do fundo (o pé ocupa a primeira fileira do chão), fogo aceso. */
export function lareira(p: Pincel, o: Objeto): void {
  const W = o.w * T + 6;
  const H = T + 34;
  const b = novo(p, W, H);
  const yb = H - 1;
  // moldura de pedra clara
  for (let y = 4; y <= yb; y++) {
    for (let x = 0; x < W; x++) {
      const fila = Math.floor(y / 5);
      const ix = (x + (fila & 1 ? 4 : 0)) % 8;
      let v = 3.4 + h(Math.floor((x + (fila & 1 ? 4 : 0)) / 8), fila, 350) * 1 - (x > W - 4 ? 1.4 : 0);
      if (y % 5 === 0 || ix === 0) v = 1.6;
      b.px(x, y, tonDe(C.pedra, v));
    }
  }
  // cornija (prateleira de madeira) com velas e um vasinho
  b.ret(-0, 4, W, 4, C.madeira[3]!);
  b.ret(0, 8, W, 1, C.madeira[0]!);
  vela(b, p, 5, 0);
  vela(b, p, W - 7, 0);
  b.ret(W / 2 - 3, 0, 6, 4, rgb('#2f6f8f'));
  b.ret(W / 2 - 2, 0, 1, 4, rgb('#6fb0cf'));
  // boca em arco, escura, com lenha e chamas
  const bx = 8;
  const bw = W - 16;
  const by = 14;
  for (let y = by; y < yb - 3; y++) {
    for (let x = bx; x < bx + bw; x++) {
      const arco = y < by + 6 && Math.hypot(x - (bx + bw / 2 - 0.5), (y - (by + 6)) * 1.6) > bw / 2;
      if (arco) continue;
      b.px(x, y, mistura(rgb('#120c10'), rgb('#3a1a10'), (y - by) / (yb - by)));
    }
  }
  b.ret(bx + 3, yb - 7, bw - 6, 3, C.madeira[1]!);
  b.ret(bx + 5, yb - 9, bw - 10, 2, C.madeira[2]!);
  // o fogo que se mexe (FB-0035, `fogo.ts`)
  acender(b, bx + 4, yb - 9, 'lareira', bw - 8, 12);
  // lajes do pé da lareira
  b.ret(0, yb - 3, W, 4, C.pedra[4]!);
  b.ret(0, yb, W, 1, C.pedra[1]!);
  por(p, b, o.x * T - 3, pe(o) - yb, pe(o));
  p.chao.brilho(o.x * T + W / 2, pe(o) + 6, 70, C.luzQuente, 0.35, true);
  p.chao.brilho(o.x * T + W / 2, pe(o) + 6, 110, C.luzQuente, 0.3);
}

/** Poltrona de veludo, de costas para nós (virada para a lareira). */
export function poltrona(p: Pincel, o: Objeto): void {
  const b = novo(p, 18, 22);
  const veludo = rampa('#7a2a32');
  for (let y = 0; y < 20; y++) {
    for (let x = 0; x < 18; x++) {
      const encosto = y < 13 && Math.hypot((x - 8.5) / 7, (y - 7) / 7) <= 1;
      const braco = y >= 8 && y < 18 && (x < 3 || x > 14);
      const assento = y >= 12 && y < 18 && x >= 2 && x <= 15;
      if (!encosto && !braco && !assento) continue;
      let v = 2.4 - (x - 8.5) * 0.09 - (y > 15 ? 0.8 : 0);
      if (braco) v = 3 - (x > 14 ? 1.2 : 0);
      if (encosto && (x + y) % 5 === 0 && y > 2 && y < 11) v -= 0.6; // capitonê
      b.px(x, y, tonDe(veludo, v));
    }
  }
  b.ret(3, 18, 2, 3, C.madeira[0]!);
  b.ret(13, 18, 2, 3, C.madeira[0]!);
  por(p, b, o.x * T - 1, pe(o) - 21, pe(o));
  p.chao.sombra(o.x * T + 10, pe(o) - 1, 9, 3, 0.3);
}

/** Mesinha redonda com vela, xícara e um livro. */
export function mesinha(p: Pincel, o: Objeto): void {
  const b = novo(p, 18, 24);
  b.ret(8, 10, 2, 11, C.madeira[1]!);
  b.ret(4, 20, 10, 2, C.madeira[1]!);
  b.elipse(9, 9, 8, 4, C.madeira[3]!);
  b.elipse(9, 9.5, 7, 3, C.madeira[2]!);
  b.ret(3, 7, 6, 3, rgb('#2f6f8f'));
  b.ret(3, 7, 6, 1, rgb('#6fb0cf'));
  b.ret(11, 7, 3, 2, rgb('#f4f1e4'));
  b.px(14, 7, rgb('#f4f1e4'));
  vela(b, p, 8, 2);
  por(p, b, o.x * T - 1, pe(o) - 22, pe(o));
  p.chao.sombra(o.x * T + 10, pe(o) - 1, 7, 2.5, 0.28);
}

/** Cavalete com um mapa em andamento (o Maker desenha mundos). */
export function cavalete(p: Pincel, o: Objeto): void {
  const b = novo(p, 24, 40);
  const yb = 38;
  b.linha(6, yb, 11, 2, C.madeira[2]!);
  b.linha(18, yb, 13, 2, C.madeira[1]!);
  b.linha(12, 6, 12, yb - 2, C.madeira[0]!);
  b.ret(3, 26, 18, 2, C.madeira[3]!);
  // a tela com um mapa pela metade
  mapinha(b, 4, 6, 16, 19, 11);
  for (let y = 6; y < 25; y++) for (let x = 14; x < 20; x++) if (h(x, y, 352) > 0.3) b.px(x, y, PAPEL[3]!);
  b.linha(15, 24, 21, 30, rgb('#f4f1e4'));
  por(p, b, o.x * T - 4, pe(o) - yb, pe(o));
  p.chao.sombra(o.x * T + 12, pe(o) - 1, 8, 2.5, 0.25);
}

/** Quadro de cortiça na parede (o escritório do Writer): fichas de ideia presas com alfinete e um fio vermelho. */
export function cortica(p: Pincel, o: Objeto): void {
  const W = o.w * T;
  const H = o.h * T - 4;
  const b = novo(p, W, H + 6);
  b.linha(W / 2, 0, 10, 6, C.madeira[0]!);
  b.linha(W / 2, 0, W - 10, 6, C.madeira[0]!);
  const cortica = rampa('#b98a55');
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const d = Math.min(x, y, W - 1 - x, H - 1 - y);
      if (d < 3) b.px(x, y + 5, tonDe(rampa('#6a4228'), d === 0 ? 0.3 : d === 1 ? 3.4 : 1.8));
      else b.px(x, y + 5, tonDe(cortica, 2.2 + (h(x, y, 330) - 0.5) * 1.6 + (ruido(x, y, 5, 331) - 0.5) * 0.8));
    }
  }
  // as fichas: marfim com linhas; algumas coloridas (sépia, azul-noite); cada uma com o alfinete
  const fichas: [number, number, number, number, string][] = [
    [6, 9, 16, 11, '#f4ead2'],
    [25, 7, 14, 10, '#e6c98a'],
    [42, 10, 16, 11, '#f4ead2'],
    [61, 7, 13, 9, '#dfe5f0'],
    [76, 11, 14, 11, '#f4ead2'],
    [13, 22, 15, 9, '#f4ead2'],
    [33, 21, 14, 10, '#f6d6c8'],
    [52, 23, 16, 8, '#e6c98a'],
    [72, 24, 14, 7, '#f4ead2'],
  ];
  const alfinetes: [number, number][] = [];
  fichas.forEach(([x, y, w, hh, cor], k) => {
    if (x + w > W - 3 || y + hh > H + 2) return;
    const c = rgb(cor);
    b.ret(x + 1, y + 1, w, hh, luz(c, -0.45));
    b.ret(x, y, w, hh, c);
    for (let l = 3; l < hh - 1; l += 2) b.ret(x + 2, y + l, w - 4 - ((l + k) % 3) * 2, 1, luz(c, -0.3));
    const pino = k % 3 === 0 ? rgb('#a8433a') : k % 3 === 1 ? rgb('#2f4a7a') : rgb('#c99a3a');
    b.px(x + (w >> 1), y + 1, pino);
    b.px(x + (w >> 1), y, luz(pino, 0.4));
    alfinetes.push([x + (w >> 1), y + 1]);
  });
  // o fio vermelho que liga três ideias
  const fio = rgb('#9b3442');
  for (const [a, c] of [[0, 2], [2, 6], [6, 8]] as const) {
    const pa = alfinetes[a];
    const pc = alfinetes[c];
    if (pa && pc) b.linha(pa[0], pa[1], pc[0], pc[1], fio);
  }
  por(p, b, o.x * T, o.y * T - 2, pe(o) - 8);
}

/** Estante de manuscritos (o escritório do Writer): pilhas de folhas amarradas com fita e rolos. */
export function manuscritos(p: Pincel, o: Objeto): void {
  const W = o.w * T;
  const H = T + 34;
  const b = novo(p, W, H);
  const m = rampa('#5e3a22');
  b.ret(0, 0, W, H, m[1]!);
  b.ret(0, 0, W, 3, m[3]!);
  b.ret(0, 3, 2, H - 3, m[2]!);
  b.ret(W - 2, 3, 2, H - 3, m[0]!);
  const fitas = ['#a8433a', '#2f4a7a', '#c99a3a', '#2f5548'].map(rgb);
  for (let prat = 0; prat < 4; prat++) {
    const y = 4 + prat * 12;
    b.ret(2, y, W - 4, 10, m[0]!);
    let x = 4;
    let k = 0;
    while (x < W - 10) {
      const larg = 9 + Math.floor(h(o.x * 7 + prat, k, 340) * 5);
      if (h(o.x + prat, k, 341) > 0.7) {
        // rolos de papel deitados
        for (let r = 0; r < 2; r++) {
          b.ret(x, y + 6 - r * 3, larg, 3, PAPEL[3]!);
          b.ret(x, y + 6 - r * 3, larg, 1, PAPEL[4] ?? PAPEL[3]!);
          b.ret(x, y + 8 - r * 3, larg, 1, PAPEL[1]!);
          b.ret(x + larg - 2, y + 6 - r * 3, 2, 3, PAPEL[0]!);
        }
      } else {
        // a pilha de folhas, com a fita amarrada
        const alt = 5 + Math.floor(h(o.x * 7 + prat, k, 342) * 4);
        for (let f = 0; f < alt; f++) b.ret(x + ((f * 3 + k) % 2), y + 10 - alt + f, larg - 1, 1, f % 2 ? PAPEL[2]! : PAPEL[3]!);
        const fita = fitas[(prat + k) % fitas.length]!;
        b.ret(x + (larg >> 1), y + 10 - alt, 1, alt, fita);
        b.px(x + (larg >> 1) - 1, y + 10 - alt, luz(fita, 0.3));
        b.px(x + (larg >> 1) + 1, y + 10 - alt, luz(fita, 0.3));
      }
      x += larg + 2;
      k++;
    }
    b.ret(1, y + 10, W - 2, 2, m[3]!);
  }
  por(p, b, o.x * T, pe(o) - (H - 1), pe(o));
}

/** O aviso de madeira num pé (a Biblioteca: explica que as estantes crescem com o acervo). FB-0021. */
export function aviso(p: Pincel, o: Objeto): void {
  const b = novo(p, 22, 34);
  const yb = 32;
  // o pé e a base
  b.ret(10, 16, 3, yb - 16, C.madeira[2]!);
  b.ret(12, 16, 1, yb - 16, C.madeira[1]!);
  b.ret(6, yb - 2, 11, 3, C.madeira[1]!);
  // a moldura e o papel com linhas escritas
  b.ret(1, 1, 20, 17, C.madeira[2]!);
  b.ret(1, 1, 20, 1, C.madeira[3]!);
  b.ret(3, 3, 16, 13, PAPEL[3]!);
  for (let k = 0; k < 5; k++) b.ret(5, 5 + k * 2, k === 0 ? 8 : 12 - (k % 2) * 3, 1, k === 0 ? rgb('#7a2a32') : PAPEL[0]!);
  por(p, b, o.x * T - 3, pe(o) - yb, pe(o));
  p.chao.sombra(o.x * T + 10, pe(o) - 1, 6, 2, 0.25);
}

/**
 * A porta grande do hall, na parede do fundo: arco de aduelas com a pedra-chave, duas folhas de
 * tábuas com ferragens e argolas, o escudo da torre em cima e lanternas dos lados. Leva às salas.
 * Em obras (`estado`), tábuas pregadas em X, um cavalete listrado na frente e as lanternas apagadas.
 */
export function portao(p: Pincel, o: Objeto): void {
  const W = o.w * T;
  const H = 46;
  const b = novo(p, W + 16, H);
  const cor = rgb(o.bandeira ?? '#d9a441');
  const x0 = 8;
  const meia = W / 2;
  const yArco = 20;
  for (let y = 0; y < H; y++) {
    for (let x = -6; x < W + 6; x++) {
      const dx = x + 0.5 - meia;
      const dentro = y >= yArco ? Math.abs(dx) < meia - 6 : Math.hypot(dx, (y - yArco) * 1.15) < meia - 6;
      const pedra = y >= yArco ? Math.abs(dx) < meia + 1 : Math.hypot(dx, (y - yArco) * 1.15) < meia + 1;
      if (!pedra) continue;
      if (dentro) {
        // as duas folhas: tábuas verticais, ferragens, a fresta do meio
        const tabua = Math.floor((x + 40) / 5);
        let v = 2.4 + h(tabua, 1, 610) * 0.8 - ((x + 40) % 5 === 0 ? 1.2 : 0) - (dx > 0 ? 0.35 : 0);
        if (Math.abs(dx) < 1) v = 0.2;
        const faixa = y === yArco - 4 || y === yArco + 8 || y === H - 8;
        if (faixa) v = 0.6;
        b.px(x0 + x, y, tonDe(C.madeira, v));
        if (faixa && (x + 40) % 6 === 2) b.px(x0 + x, y, C.ferro[3]!);
      } else {
        const ang = Math.floor(Math.atan2((y - yArco) * 1.15, dx) * 6);
        const v = 4.4 - (ang & 1) * 1 - (dx > 0 ? 1.2 : 0) - (y >= yArco && Math.floor(y / 5) & 1 ? 0.5 : 0);
        b.px(x0 + x, y, tonDe(C.pedra, v));
      }
    }
  }
  // pedra-chave e o escudo da torre
  b.ret(x0 + meia - 3, 0, 6, 5, C.pedra[5]!);
  b.ret(x0 + meia - 3, 4, 6, 1, C.pedra[1]!);
  for (let y = 0; y < 11; y++) {
    const w = y < 6 ? 10 : 10 - (y - 5) * 2;
    if (w <= 0) continue;
    b.ret(x0 + meia - w / 2, 8 + y, w, 1, y === 0 ? luz(cor, 0.3) : cor);
  }
  b.ret(x0 + meia - 1, 10, 2, 5, rgb('#f6ecd6'));
  // argolas
  for (const ax of [meia - 5, meia + 3]) {
    b.elipse(x0 + ax + 1, yArco + 16, 2.2, 2.4, rgb('#c9a24a'));
    b.px(x0 + ax + 1, yArco + 16, tonDe(C.madeira, 1.5));
  }
  // fechada (a outra porta do hall da Biblioteca, só decoração): tábuas pregadas em X e o cavalete listrado
  const obras = o.estado === 'obras';
  if (obras) {
    const tabua = (xa: number, ya: number, xb: number, yb: number) => {
      for (let k = 0; k < 4; k++) b.linha(x0 + xa, ya + k, x0 + xb, yb + k, tonDe(C.madeiraClara, k === 0 ? 3.6 : k === 3 ? 1.2 : 2.6));
      for (const [px, py] of [[xa + 2, ya + 1], [xb - 3, yb + 1]] as const) b.px(x0 + px, py + 1, C.ferro[1]!);
    };
    tabua(9, 6, W - 9, H - 14);
    tabua(W - 9, 6, 9, H - 14);
    const yc = H - 10;
    for (let x = 1; x < W - 1; x++) {
      const listra = Math.floor((x + 40) / 5) & 1 ? rgb('#c43c2c') : rgb('#efe6cf');
      b.ret(x0 + x, yc, 1, 4, listra);
      b.px(x0 + x, yc, luz(listra, 0.25));
      b.px(x0 + x, yc + 3, luz(listra, -0.3));
    }
    for (const lx of [4, W - 6]) {
      b.linha(x0 + lx, yc + 4, x0 + lx - 3, H - 1, C.madeira[1]!);
      b.linha(x0 + lx + 1, yc + 4, x0 + lx + 4, H - 1, C.madeira[2]!);
    }
  }
  // lanternas (apagadas na porta em obras)
  for (const lx of [0, W + 12]) {
    b.ret(lx, 18, 4, 7, p.noite && !obras ? C.chama[1]! : mistura(C.vidroDia, C.ferro[2]!, 0.4), 1, p.noite && !obras);
    b.ret(lx, 17, 4, 1, C.ferro[0]!);
    b.ret(lx + 1, 16, 2, 1, C.ferro[1]!);
    b.ret(lx, 25, 4, 1, C.ferro[0]!);
    b.ret(lx + 1, 26, 2, 3, C.ferro[0]!);
    if (!obras) b.brilho(lx + 2, 22, 26, C.luzQuente, 0.55);
  }
  por(p, b, o.x * T - x0, pe(o) - (H - 1), pe(o));
  if (!obras) p.chao.brilho(o.x * T + W / 2, (o.y + o.h) * T + 6, 50, C.luzQuente, 0.3);
}

/**
 * O balcão do hall: tampo largo, painéis na frente; em cima, os pacotes do app para levar (caixas com
 * a fita da cor da torre), rolos de pergaminho, tinteiro e uma vela. É onde se baixa o app.
 */
export function balcao(p: Pincel, o: Objeto): void {
  const W = o.w * T;
  const b = novo(p, W, 34);
  const cor = rgb(o.bandeira ?? '#d9a441');
  mesaBase(b, 0, 10, W, 10, 14, [], true);
  // painéis da frente
  for (let k = 0; k < 4; k++) {
    const px = 3 + k * ((W - 6) / 4);
    b.ret(px, 22, (W - 6) / 4 - 3, 9, rampa('#5e3a22')[2]!);
    b.ret(px, 22, (W - 6) / 4 - 3, 1, rampa('#5e3a22')[3]!);
  }
  // pacotes do app, empilhados
  for (const [x, y, w, hh] of [[6, 2, 12, 9], [8, -4, 9, 7], [20, 4, 10, 7]] as const) {
    b.ret(x, y + 4, w, hh, PAPEL[2]!);
    b.ret(x, y + 4, w, 1, PAPEL[4]!);
    b.ret(x + w - 1, y + 5, 1, hh - 1, PAPEL[0]!);
    b.ret(x + Math.floor(w / 2) - 1, y + 4, 2, hh, cor);
    b.ret(x, y + 4 + Math.floor(hh / 2), w, 1, cor);
  }
  // rolos de pergaminho
  for (const [x, y] of [[36, 10], [38, 7]] as const) {
    b.ret(x, y + 4, 12, 3, PAPEL[3]!);
    b.ret(x, y + 6, 12, 1, PAPEL[1]!);
    b.px(x - 1, y + 5, PAPEL[1]!);
    b.px(x + 12, y + 5, PAPEL[1]!);
  }
  b.ret(W - 12, 9, 4, 4, rgb('#1d2433'));
  b.linha(W - 9, 8, W - 4, 2, rgb('#f4f1e4'));
  vela(b, p, W - 4, 6);
  por(p, b, o.x * T, pe(o) - 33, pe(o));
  p.chao.sombra(o.x * T + W / 2 + 6, pe(o) - 1, W / 2 + 2, 4, 0.3);
}

/** Despacha o desenho de cada móvel. */
export function movel(p: Pincel, o: Objeto, cena: string): void {
  switch (o.tipo) {
    case 'mesa-mapa':
      return mesaMapa(p, o);
    case 'globo':
      return globo(p, o);
    case 'luneta':
      return lunetaTripe(p, o);
    case 'quadro':
      return quadro(p, o);
    case 'escrivaninha':
      return escrivaninha(p, o);
    case 'estante':
      return estante(p, o);
    case 'bau':
      return bau(p, o);
    case 'vaso':
      return vaso(p, o);
    case 'barril':
      return barril(p, o, cena === 'maker');
    case 'caixote':
      return caixote(p, o);
    case 'lousa':
      return lousa(p, o);
    case 'mesa':
      return mesaProfessor(p, o);
    case 'carteira':
      return carteira(p, o);
    case 'armario':
      return armario(p, o);
    case 'relogio':
      return relogio(p, o);
    case 'lareira':
      return lareira(p, o);
    case 'poltrona':
      return poltrona(p, o);
    case 'mesinha':
      return mesinha(p, o);
    case 'cavalete':
      return cavalete(p, o);
    case 'portao':
      return portao(p, o);
    case 'balcao':
      return balcao(p, o);
    case 'aviso':
      return aviso(p, o);
    case 'cortica':
      return cortica(p, o);
    case 'manuscritos':
      return manuscritos(p, o);
    default:
      return;
  }
}
