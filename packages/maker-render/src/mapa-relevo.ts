// SPDX-License-Identifier: MPL-2.0

/**
 * As montanhas, colinas e rochedos da visão Mapa. Cada um é uma ESCULTURA de verdade (um relevo de altura, com crista,
 * contrafortes e ravinas) vista de frente e um pouco de cima, e só então pintada: a luz vem da esquerda, a sombra puxa
 * para o violeta, a pena marca as quebras e a silhueta. O desenho sai no tamanho em que aparece, e a mesma `variante`
 * dá a mesma montanha em qualquer tamanho: maior, ela só mostra mais.
 */

import { hex, rampAt, ramp, type Ramp } from './color';
import { gradPx, hashPx, rng } from './noise';
import { memoPintura, type Pintura } from './pintura';

export type TomDoRelevo = 'rosado' | 'deserto' | 'frio';
export type TipoDoRelevo = 'pico' | 'colina' | 'rocha';

const ROCHA: Readonly<Record<TomDoRelevo, Ramp>> = {
  rosado: ramp('#2a1d24', '#43323a', '#5f4a4c', '#86655a', '#ae866f', '#cfa98d', '#ead0b4', '#faecd6'),
  deserto: ramp('#3b2013', '#5f351c', '#85502a', '#ab6f3b', '#cb9150', '#e2b06d', '#f1cd93', '#fbe6bd'),
  frio: ramp('#232a35', '#3a4450', '#55606b', '#737e86', '#939ca0', '#b4babb', '#d3d7d6', '#eef0ee'),
};
const MORRO: Readonly<Record<TomDoRelevo, Ramp>> = {
  rosado: ramp('#3d3019', '#5b4a26', '#776435', '#928046', '#ab9a59', '#c2b26f', '#d5c789', '#e6dca8'),
  deserto: ramp('#6b431f', '#8f6230', '#b08245', '#c99c58', '#dcb36c', '#eac886', '#f4dba4', '#fbebc6'),
  frio: ramp('#4a5358', '#667074', '#828c8d', '#9da6a5', '#b6bdba', '#ced3cf', '#e2e6e2', '#f4f6f3'),
};
const PEDRA = ramp('#26262a', '#3e3e42', '#58585b', '#747472', '#918f89', '#aeaba2', '#c9c6bb', '#e3e1d6');
const NEVE = ramp('#6d7f9c', '#8b9db8', '#a9bbd2', '#c6d5e5', '#dfe9f2', '#f2f7fa', '#ffffff');
const SOMBRA_DA_NEVE = hex('#4c5c7c');
const TINTA = hex('#24171a');
const TINTA_MORRO = hex('#4b3a1e');

const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);
const suave = (a: number, b: number, v: number) => {
  const t = clamp((v - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};

interface Cume {
  readonly u: number;
  readonly v: number;
  /** Altura (1 = a do cume principal) e raio do cone. */
  readonly h: number;
  readonly r: number;
  /** Contrafortes: o ângulo de início e o sal do sorteio. */
  readonly giro: number;
  readonly sal: number;
}

/** Os cumes do maciço: o principal e os vizinhos, ao longo de uma crista. */
function cumesDe(variante: number, tipo: TipoDoRelevo): Cume[] {
  const r = rng(90000 + variante * 7919);
  const cumes: Cume[] = [{ u: (r() - 0.5) * 0.22, v: -0.1, h: 1, r: 0.86, giro: r() * 6.28, sal: variante * 31 }];
  if (tipo === 'rocha') {
    cumes.push({ u: (r() < 0.5 ? -1 : 1) * (0.3 + r() * 0.2), v: 0.2, h: 0.5 + r() * 0.2, r: 0.45, giro: r() * 6.28, sal: variante * 31 + 1 });
    return cumes;
  }
  const n = tipo === 'pico' ? 4 : 2;
  const queda = (r() - 0.5) * 0.7; // a crista desce para a frente de um dos lados
  for (let i = 0; i < n; i++) {
    const lado = i % 2 === 0 ? -1 : 1;
    const longe = i < 2 ? 0.3 + r() * 0.16 : 0.5 + r() * 0.12;
    const h = (i < 2 ? 0.5 + r() * 0.24 : 0.28 + r() * 0.16) * (tipo === 'colina' ? 1.15 : 1);
    cumes.push({ u: cumes[0]!.u + lado * longe, v: clamp(lado * longe * queda + (r() - 0.35) * 0.35, -0.5, 0.45), h, r: Math.min(h * 0.82 + 0.06, 1.02 - Math.abs(lado * longe)), giro: r() * 6.28, sal: variante * 31 + 2 + i });
  }
  return cumes;
}

/** Um contraforte (crista que desce): 1 no fio, 0 no fundo da ravina, com largura e força sorteadas. */
function fio(t: number, sal: number): number {
  const i = Math.floor(t);
  const f = t - i;
  const meio = 0.5 + (hashPx(i, 7, sal) - 0.5) * 0.45;
  const s = f < meio ? f / meio : (1 - f) / (1 - meio);
  return s * (0.55 + 0.45 * hashPx(i, 9, sal));
}

function escultura(cumes: readonly Cume[], tipo: TipoDoRelevo, oitavas: number, sal: number): (u: number, v: number) => number {
  const TAU = Math.PI * 2;
  return (u, v) => {
    // o terreno torce o desenho: nenhuma encosta é reta
    const tu = u + (gradPx(u + 9, v + 9, 0.45, sal) - 0.5) * 0.26;
    const tv = v + (gradPx(u + 9, v + 9, 0.45, sal + 1) - 0.5) * 0.26;
    let alto = 0;
    for (const c of cumes) {
      const du = (tu - c.u) / c.r;
      const dv = (tv - c.v) / c.r;
      const d = Math.sqrt(du * du + dv * dv);
      if (d >= 1) continue;
      let h: number;
      if (tipo === 'colina') {
        h = (1 - d * d) * (1 - d * d * 0.25);
        const a = (Math.atan2(dv, du) + c.giro) / TAU;
        h -= 0.1 * d * (1 - fio(a * 7 + d * 0.6 + 20, c.sal)) * (1 - d);
      } else if (tipo === 'rocha') {
        // um bloco: topo largo e lascas retas
        h = Math.min(1, 1.55 * Math.pow(1 - d, 0.55)) * (0.82 + 0.18 * (1 - d));
        const a = (Math.atan2(dv, du) + c.giro) / TAU + 1;
        h -= 0.34 * d * (1 - fio((a % 1) * 5 + 20, c.sal));
        h -= 0.16 * d * (1 - fio((a % 1) * 9 + d * 2 + 40, c.sal + 1));
      } else {
        h = Math.pow(1 - d, 1.12);
        const a = (Math.atan2(dv, du) + c.giro) / TAU + 1;
        // os contrafortes se dividem ao descer: 5 no alto, depois 11, depois 23
        const t1 = fio((a % 1) * 5 + (gradPx(d * 2 + 3, a * 3, 1, c.sal) - 0.5) * 0.7 * d + 20, c.sal);
        const t2 = fio((a % 1) * 11 + (gradPx(d * 4 + 3, a * 5, 1, c.sal + 1) - 0.5) * 1.1 * d + 40, c.sal + 1);
        h += 0.62 * d * (1 - d) * (t1 * 1.5 - 0.72);
        h += 0.17 * d * (1 - d) * (t2 * 1.4 - 0.6);
        if (oitavas > 2) h += 0.05 * d * (1 - d) * (fio((a % 1) * 23 + d * 1.5 + 60, c.sal + 2) - 0.5);
      }
      h *= c.h;
      if (h > alto) alto = h;
    }
    // nada encosta na borda do papel: a encosta acaba antes dela
    alto *= suave(0.995, 0.84, Math.abs(u)) * suave(1, 0.86, Math.abs(v));
    if (alto <= 0) return 0;
    // as quebras da rocha
    if (tipo !== 'colina') {
      let amp = 0.05;
      let onda = 0.3;
      let q = 0;
      for (let k = 0; k < oitavas; k++) {
        const g = gradPx(tu + 7 + k, tv * 1.3 + 7, onda, sal + 11 + k);
        q += (0.5 - Math.abs(2 * g - 1)) * amp;
        amp *= 0.55;
        onda *= 0.5;
      }
      alto += q * suave(0, 0.18, alto);
    }
    return alto;
  };
}

/** Nenhuma, só o cume branco, ou a montanha quase toda. */
export type NeveDoRelevo = 0 | 1 | 2;

/** O relevo pintado, com `w` pixels de largura. */
export function pintarRelevo(tipo: TipoDoRelevo, w: number, variante: number, tom: TomDoRelevo, neve: NeveDoRelevo): Pintura {
  const largura = Math.max(6, Math.round(w));
  return memoPintura(`${tipo}${largura}|${variante}|${tom}|${neve}`, () => esculpir(tipo, largura, variante, tom, neve));
}

function esculpir(tipo: TipoDoRelevo, largura: number, variante: number, tom: TomDoRelevo, neve: NeveDoRelevo): Pintura {
  const ss = largura <= 170 ? 2 : 1; // os pequenos são pintados com o dobro dos pontos e reduzidos
  const W = largura * ss;
  const r = rng(123 + variante * 101);
  const altura = (tipo === 'pico' ? 0.5 + r() * 0.17 : tipo === 'colina' ? 0.2 + r() * 0.08 : 0.3 + r() * 0.2) * W;
  const fundo = W * (tipo === 'colina' ? 0.15 : 0.17); // meia profundidade na tela
  const folga = 2 * ss;
  const H = Math.ceil(altura * 1.12 + fundo * 2) + folga * 2;
  const pe = folga + altura * 1.12 + fundo; // a linha do meio da base
  const oitavas = largura < 24 ? 1 : largura < 60 ? 2 : largura < 130 ? 3 : largura < 240 ? 4 : 5;
  const forma = escultura(cumesDe(variante, tipo), tipo, oitavas, 5000 + variante * 13);

  // ---- 1. o relevo de altura
  const nu = W;
  const nv = Math.ceil(W * 0.62);
  const z = new Float32Array(nu * nv);
  // (nos grandes, um ponto a cada dois: a conta é a parte cara, e entre eles a encosta é lisa)
  const passo = W >= 110 ? 2 : 1;
  const mu = Math.ceil((nu - 1) / passo) + 1;
  const mv = Math.ceil((nv - 1) / passo) + 1;
  const g = new Float32Array(mu * mv);
  for (let j = 0; j < mv; j++) {
    const v = ((j * passo) / (nv - 1)) * 2 - 1;
    for (let i = 0; i < mu; i++) g[j * mu + i] = forma(((i * passo) / (nu - 1)) * 2 - 1, v);
  }
  for (let j = 0; j < nv; j++) {
    const b = Math.min(mv - 2, Math.floor(j / passo));
    const fj = j / passo - b;
    for (let i = 0; i < nu; i++) {
      const a = Math.min(mu - 2, Math.floor(i / passo));
      const fi = i / passo - a;
      const q = b * mu + a;
      z[j * nu + i] = (g[q]! * (1 - fi) + g[q + 1]! * fi) * (1 - fj) + (g[q + mu]! * (1 - fi) + g[q + mu + 1]! * fi) * fj;
    }
  }

  // ---- 2. da frente para trás: cada coluna enche a tela até onde ainda não há nada
  const tinta = new Float32Array(W * H).fill(-1); // a luz em cada pixel (−1 = vazio)
  const longe = new Float32Array(W * H).fill(-9);
  const alturaDe = new Float32Array(W * H);
  const branco = new Float32Array(W * H);
  const tracos = new Float32Array(W * H); // a pena no fundo das ravinas
  const escV = W / (nv - 1); // pixels de chão por passo de profundidade
  const morro = tipo === 'colina';
  // duas luzes: a dos planos grandes (o que o pincel largo pinta) e a das quebras (o pincel fino)
  const largo = Math.max(1, Math.round(W * 0.022));
  const medio = Math.max(1, Math.round(W * 0.009));
  const em = (i: number, j: number) => z[clamp(j, 0, nv - 1) * nu + clamp(i, 0, nu - 1)]!;
  const luzDe = (i: number, j: number, q: number): number => {
    const nx = ((em(i - q, j) - em(i + q, j)) * altura) / (2 * q);
    const ny = ((em(i, j - q) - em(i, j + q)) * altura) / (2 * q * escV);
    return (nx * -0.92 + ny * 0.14 + 0.56) / Math.sqrt(nx * nx + ny * ny + 1);
  };
  for (let i = 0; i < nu; i++) {
    let horizonte = H;
    let luzAntes = 0;
    let pena = 0;
    let brancoAntes = 0;
    for (let j = nv - 1; j >= 0; j--) {
      const a = z[j * nu + i]!;
      if (a <= 0.012) continue;
      const v = (j / (nv - 1)) * 2 - 1;
      const y = Math.round(pe + v * fundo - a * altura);
      if (y >= horizonte) continue;
      const curva = ((em(i - medio, j) + em(i + medio, j) + em(i, j - medio) + em(i, j + medio) - 4 * a) * altura) / medio;
      const luz = luzDe(i, j, largo) * 0.72 + luzDe(i, j, 1) * 0.28 - clamp(curva * (morro ? 0.12 : 0.1), -0.16, 0.1);
      const risco = morro ? 0 : suave(0.75, 1.9, curva) * (0.8 - 0.35 * suave(120, 300, largura));
      const nv01 = neve ? suave(neve === 2 ? 0.3 : 0.58, neve === 2 ? 0.5 : 0.74, a + (gradPx(i, j, 11 * ss, 77 + variante) - 0.5) * 0.34 - curva * 0.05) : 0;
      const alto = Math.max(0, y);
      const baixo = horizonte === H ? Math.min(H, y + 1) : horizonte; // abaixo do pé não há nada
      const vao = horizonte === H ? 0 : horizonte - y;
      for (let yy = alto; yy < baixo; yy++) {
        const p = yy * W + i;
        // entre um ponto e o seguinte, o tom passa aos poucos
        const f = vao > 1 ? (yy - y) / vao : 0;
        const liga = f * (vao < altura * 0.12 ? 1 : 0);
        tinta[p] = luz + (luzAntes - luz) * liga;
        tracos[p] = risco + (pena - risco) * liga;
        longe[p] = v;
        alturaDe[p] = a;
        branco[p] = nv01 + (brancoAntes - nv01) * liga;
      }
      luzAntes = luz;
      pena = risco;
      brancoAntes = nv01;
      horizonte = y;
    }
  }

  // ---- 3. a pintura
  const rochas = tipo === 'rocha' ? PEDRA : morro ? MORRO[tom] : ROCHA[tom];
  const caneta = morro ? TINTA_MORRO : TINTA;
  const fino = largura < 26;
  const cor = new Float32Array(W * H * 4);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const p = y * W + x;
      const luz = tinta[p]!;
      if (luz < -0.9 && longe[p]! < -5) continue;
      const a = alturaDe[p]!;
      const grao = (hashPx(x, y, 0x5c1) - 0.5) * 0.25 + (gradPx(x, y, 7 * ss, 0x5c2) - 0.5) * 1.3;
      let t = morro ? 1.4 + clamp(luz, -0.2, 1) * 4.6 + grao * 0.7 : 1.1 + Math.pow(clamp(luz, 0, 1.15), 1.1) * 5.3 + (a - 0.4) * 1.3 + grao * 0.8;
      if (!morro) t = clamp(t, 0.35, 7);
      let c = rampAt(rochas, t);
      if (branco[p]! > 0) c = mistura(c, rampAt(NEVE, 0.4 + clamp(luz, 0, 1) * 5.8), branco[p]!);
      if (tracos[p]! > 0) c = mistura(c, branco[p]! > 0.5 ? SOMBRA_DA_NEVE : caneta, tracos[p]! * (0.3 + 0.5 * suave(0, 0.3, a)));
      // a silhueta a pena, e a de cada cume contra o que está atrás dele
      const q = p - W;
      const acima = y > 0 ? longe[q]! : -9;
      const esq = x > 0 ? longe[p - 1]! : -9;
      const dir = x < W - 1 ? longe[p + 1]! : -9;
      const corte = morro ? 0.3 : 0.16;
      const degrau = Math.max(longe[p]! - acima, longe[p]! - esq, longe[p]! - dir);
      if (a > 0.06 && degrau > corte) c = mistura(c, caneta, clamp((degrau - corte) * 5, 0, morro ? 0.7 : fino ? 0.75 : 0.95));
      // o pé some no chão, sem linha
      const some = tipo === 'rocha' ? 1 : suave(0.04, morro ? 0.2 : 0.17, a + (gradPx(x, y, 6 * ss, 0x5c3) - 0.5) * 0.07);
      cor[p * 4] = (c >> 16) & 255;
      cor[p * 4 + 1] = (c >> 8) & 255;
      cor[p * 4 + 2] = c & 255;
      cor[p * 4 + 3] = some;
    }
  }
  if (tipo === 'rocha') {
    // a sombra que a pedra joga no chão, para a direita
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        const p = (y * W + x) * 4;
        if (cor[p + 3]! > 0) continue;
        const dx = (x - W * 0.56) / (W * 0.46);
        const dy = (y - pe - fundo * 0.3) / (fundo * 0.85);
        const s = suave(1, 0.55, Math.sqrt(dx * dx + dy * dy));
        if (s <= 0) continue;
        cor[p] = 34;
        cor[p + 1] = 32;
        cor[p + 2] = 20;
        cor[p + 3] = s * 0.5;
      }
    }
  }
  return reduzir(cor, W, H, ss, W / 2, pe);
}

function mistura(a: number, b: number, t: number): number {
  const r = ((a >> 16) & 255) + (((b >> 16) & 255) - ((a >> 16) & 255)) * t;
  const g = ((a >> 8) & 255) + (((b >> 8) & 255) - ((a >> 8) & 255)) * t;
  const c = (a & 255) + ((b & 255) - (a & 255)) * t;
  return ((r & 255) << 16) | ((g & 255) << 8) | (c & 255);
}

function reduzir(cor: Float32Array, W: number, H: number, ss: number, ax: number, ay: number): Pintura {
  const w = Math.ceil(W / ss);
  const h = Math.ceil(H / ss);
  const px = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let r = 0;
      let g = 0;
      let b = 0;
      let a = 0;
      for (let j = 0; j < ss; j++) {
        for (let i = 0; i < ss; i++) {
          const p = ((y * ss + j) * W + x * ss + i) * 4;
          if (y * ss + j >= H || x * ss + i >= W) continue;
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
  return { w, h, ax: Math.round(ax / ss), ay: Math.round(ay / ss), px };
}
