// SPDX-License-Identifier: MPL-2.0

/**
 * Ferramentas de pixel art por código (DEC-P007): cores, ruído fixo e um quadro de pixels (`Buf`)
 * que escreve direto na memória da imagem (rápido: o cenário inteiro tem centenas de milhares de
 * pixels). À noite (tema escuro) cada cor passa por uma "luz de lua" na hora de pintar, menos as que
 * emitem luz (janelas acesas, chamas), e os brilhos são somados por cima.
 */
import type { Chama } from './fogo';

export type RGB = readonly [number, number, number];

export function rgb(hex: string): RGB {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

export function mistura(a: RGB, b: RGB, t: number): RGB {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
}

const CLARO: RGB = [255, 248, 226];
const ESCURO: RGB = [22, 16, 34];

/** Clareia (f > 0, para a luz quente) ou escurece (f < 0, para a sombra fria). */
export function luz(c: RGB, f: number): RGB {
  return f >= 0 ? mistura(c, CLARO, f) : mistura(c, ESCURO, -f);
}

/** Uma rampa de tons a partir da cor do meio: [sombra funda, sombra, meio, luz, brilho]. */
export function rampa(hex: string, forca = 1): RGB[] {
  const c = rgb(hex);
  return [luz(c, -0.55 * forca), luz(c, -0.28 * forca), c, luz(c, 0.22 * forca), luz(c, 0.45 * forca)];
}

/** Ruído fixo por ponto, entre 0 e 1 (o mesmo desenho a cada carga). */
export function h(x: number, y: number, s: number): number {
  let n = Math.imul(x | 0, 374761393) ^ Math.imul(y | 0, 668265263) ^ Math.imul(s | 0, 2246822519);
  n = Math.imul(n ^ (n >>> 13), 1274126177);
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
}

/** Ruído suave (interpolado), entre 0 e 1, com manchas do tamanho de `escala` pixels. */
export function ruido(x: number, y: number, escala: number, s: number): number {
  const fx = x / escala;
  const fy = y / escala;
  const x0 = Math.floor(fx);
  const y0 = Math.floor(fy);
  const tx = fx - x0;
  const ty = fy - y0;
  const sx = tx * tx * (3 - 2 * tx);
  const sy = ty * ty * (3 - 2 * ty);
  const a = h(x0, y0, s);
  const b = h(x0 + 1, y0, s);
  const c = h(x0, y0 + 1, s);
  const d = h(x0 + 1, y0 + 1, s);
  return a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy;
}

/** Duas oitavas de ruído (manchas grandes com borda irregular). */
export function manchas(x: number, y: number, escala: number, s: number): number {
  return ruido(x, y, escala, s) * 0.68 + ruido(x, y, escala / 3, s + 7) * 0.32;
}

/** A cor vista à noite: luar azulado e mais escuro. */
export function noturna(c: RGB): RGB {
  return [c[0] * 0.3 + 8, c[1] * 0.38 + 12, c[2] * 0.58 + 34];
}

export class Buf {
  readonly d: Uint8ClampedArray;
  /** Só o chão do pátio: pontos da água que se mexem (x, y, fase), para a animação do lago. */
  agua?: number[];
  /** As chamas acesas neste desenho (`fogo.ts`): o jogo as desenha a cada quadro, por cima. */
  fogo?: Chama[];
  constructor(
    readonly w: number,
    readonly hgt: number,
    readonly noite: boolean,
    /** Quanto o luar pesa à noite (1 = lá fora; menos dentro de casa, onde há velas). */
    readonly luar = 1,
  ) {
    this.d = new Uint8ClampedArray(w * hgt * 4);
  }

  dentro(x: number, y: number): boolean {
    return x >= 0 && y >= 0 && x < this.w && y < this.hgt;
  }

  /** Pinta um pixel. `a` < 1 mistura com o que já está; `emite` = luz própria (não escurece à noite). */
  px(x: number, y: number, c: RGB, a = 1, emite = false): void {
    x |= 0;
    y |= 0;
    if (x < 0 || y < 0 || x >= this.w || y >= this.hgt) return;
    const cor = this.noite && !emite ? (this.luar >= 1 ? noturna(c) : mistura(c, noturna(c), this.luar)) : c;
    const i = (y * this.w + x) * 4;
    const d = this.d;
    if (a >= 1 || d[i + 3] === 0) {
      d[i] = cor[0];
      d[i + 1] = cor[1];
      d[i + 2] = cor[2];
      d[i + 3] = a >= 1 ? 255 : Math.max(d[i + 3]!, a * 255);
      return;
    }
    d[i] = d[i]! + (cor[0] - d[i]!) * a;
    d[i + 1] = d[i + 1]! + (cor[1] - d[i + 1]!) * a;
    d[i + 2] = d[i + 2]! + (cor[2] - d[i + 2]!) * a;
  }

  ret(x: number, y: number, w: number, hh: number, c: RGB, a = 1, emite = false): void {
    for (let yy = y; yy < y + hh; yy++) for (let xx = x; xx < x + w; xx++) this.px(xx, yy, c, a, emite);
  }

  /** Escurece (f < 0) ou clareia (f > 0) o que já está pintado, sem trocar a cor. */
  tom(x: number, y: number, f: number): void {
    x |= 0;
    y |= 0;
    if (!this.dentro(x, y)) return;
    const i = (y * this.w + x) * 4;
    if (this.d[i + 3] === 0) return;
    const c = luz([this.d[i]!, this.d[i + 1]!, this.d[i + 2]!], f);
    this.d[i] = c[0];
    this.d[i + 1] = c[1];
    this.d[i + 2] = c[2];
  }

  elipse(cx: number, cy: number, rx: number, ry: number, c: RGB, a = 1, emite = false): void {
    for (let y = Math.floor(cy - ry); y <= Math.ceil(cy + ry); y++) {
      for (let x = Math.floor(cx - rx); x <= Math.ceil(cx + rx); x++) {
        const dx = (x + 0.5 - cx) / rx;
        const dy = (y + 0.5 - cy) / ry;
        if (dx * dx + dy * dy <= 1) this.px(x, y, c, a, emite);
      }
    }
  }

  /** Sombra no chão: elipse que escurece o que está embaixo, mais forte no meio. */
  sombra(cx: number, cy: number, rx: number, ry: number, forca = 0.35): void {
    for (let y = Math.floor(cy - ry); y <= Math.ceil(cy + ry); y++) {
      for (let x = Math.floor(cx - rx); x <= Math.ceil(cx + rx); x++) {
        const dx = (x + 0.5 - cx) / rx;
        const dy = (y + 0.5 - cy) / ry;
        const d = dx * dx + dy * dy;
        if (d <= 1) this.tom(x, y, -forca * (d < 0.6 ? 1 : 1.6 - d));
      }
    }
  }

  linha(x0: number, y0: number, x1: number, y1: number, c: RGB, a = 1, emite = false): void {
    const n = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0), 1);
    for (let k = 0; k <= n; k++) this.px(Math.round(x0 + ((x1 - x0) * k) / n), Math.round(y0 + ((y1 - y0) * k) / n), c, a, emite);
  }

  opaco(x: number, y: number): boolean {
    return this.dentro(x, y) && this.d[(y * this.w + x) * 4 + 3]! > 0;
  }

  /** Contorno escuro em volta de tudo o que foi pintado (o traço das figuras de RPG). */
  contorno(c: RGB): void {
    const marcar: number[] = [];
    for (let y = 0; y < this.hgt; y++) {
      for (let x = 0; x < this.w; x++) {
        if (this.opaco(x, y)) continue;
        if (this.opaco(x - 1, y) || this.opaco(x + 1, y) || this.opaco(x, y - 1) || this.opaco(x, y + 1)) marcar.push(x, y);
      }
    }
    for (let k = 0; k < marcar.length; k += 2) this.px(marcar[k]!, marcar[k + 1]!, c);
  }

  /** Luz somada (lampião, janela, vela): brilho quente que cai com a distância. Só à noite, salvo `sempre`. */
  brilho(cx: number, cy: number, raio: number, c: RGB, forca = 0.6, sempre = false): void {
    if (!this.noite && !sempre) return;
    const d = this.d;
    for (let y = Math.floor(cy - raio); y <= Math.ceil(cy + raio); y++) {
      for (let x = Math.floor(cx - raio); x <= Math.ceil(cx + raio); x++) {
        if (!this.dentro(x, y)) continue;
        const r = Math.hypot(x + 0.5 - cx, (y + 0.5 - cy) * 1.25) / raio;
        if (r >= 1) continue;
        const i = (y * this.w + x) * 4;
        if (d[i + 3] === 0) continue;
        const f = (1 - r) * (1 - r) * forca;
        d[i] = d[i]! + c[0] * f;
        d[i + 1] = d[i + 1]! + c[1] * f;
        d[i + 2] = d[i + 2]! + c[2] * f;
      }
    }
  }

  tela(): HTMLCanvasElement {
    const t = document.createElement('canvas');
    t.width = this.w;
    t.height = this.hgt;
    const ctx = t.getContext('2d')!;
    const img = ctx.createImageData(this.w, this.hgt);
    img.data.set(this.d);
    ctx.putImageData(img, 0, 0);
    return t;
  }
}
