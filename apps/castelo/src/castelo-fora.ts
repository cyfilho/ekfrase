// SPDX-License-Identifier: MPL-2.0

/**
 * O CASTELO DA LOGO por fora (A2; DEC-P073), todo por código (DEC-P007). A fachada segue a referência do Alcy
 * (`castelo-por-fora.png`, só inspiração, fora do Git; medida nela e conferida lado a lado com
 * `conferir/lado-a-lado.mjs`): as CINCO TORRES REDONDAS da logo (a do meio a maior; duas altas com telhado cor de
 * telha e bandeirola laranja; duas nas pontas com telhado de ardósia e bandeirola verde-azulada), cada uma com o
 * plinto, as cintas, as janelas góticas (acesas), o estandarte com a flor-de-lis, a coroa de ameias com mísulas e o
 * cone de telhas; as torrinhas entre elas, as muralhas com ameias, a casa da porta (parapeito, brasão, arco de aduelas,
 * porta de tábuas com ferragens e argolas, as lanternas) e a escadaria com os pedestais; a hera em fios, as moitas e as
 * flores ao pé. Atrás, como nos terrenos (`terrenos.png`), o telhado do salão e a muralha do fundo (o castelo tem corpo:
 * nada do chão aparece entre as torres). Pedra cor de arenito, luz de cima à esquerda.
 *
 * Por fora o castelo nunca muda (DEC-P073): app novo entra por dentro. Base de 25 × 12 ladrilhos (`TERRENOS.castelo`);
 * as medidas abaixo são em pixels de arte, `Y(a)` = a altura `a` acima do chão da fachada; as bandeirolas sobem até a
 * fileira 2 da cena.
 */
import { C, tonDe } from './cores';
import { T } from './chao';
import type { Objeto } from './mundo';
import type { Pincel } from './objetos';
import { Buf, h, mistura, rgb, ruido, type RGB } from './pixels';

const cores = (...hex: string[]): RGB[] => hex.map(rgb);
/** O arenito do castelo (e da muralha dos terrenos: `C.arenito`). */
export const PEDRA = C.arenito as RGB[];
export const TELHA = cores('#3a140c', '#7c2410', '#ac3618', '#d4542a', '#ec7436', '#f89a50');
const ARDOSIA = cores('#16171a', '#2c2e33', '#43464c', '#5e6168', '#7c8087', '#a4a6a6');
export const PETROLEO = cores('#123c3a', '#1c544f', '#286c64', '#3a8676', '#5aa490');
export const OURO = cores('#5a3c0c', '#9a6c1c', '#d49a28', '#f0c040', '#fbe08a');
export const HERA = cores('#1a2e10', '#2a4a18', '#3e6a22', '#58902e', '#7cb03c');
export const MADEIRA = cores('#2a1006', '#4a1e0c', '#6a2e10', '#86401a', '#a85c2a');
const VIDRO_DIA = cores('#5a2408', '#b05a10', '#e8901e', '#f8c03c', '#ffe890');
const VIDRO_NOITE = cores('#7a3a10', '#c86c1a', '#f5a722', '#fcd050', '#fff0a0');
const LARANJA = cores('#7a2410', '#c4461c', '#ec6a2a', '#f89a54');
export const VERDE_AZUL = cores('#123e40', '#1d6662', '#2c9088', '#5cbcae');
const OLIVA = cores('#22340e', '#344c16', '#4a6620', '#64822a', '#86a034', '#a8b844');
const FLORES = cores('#d8402a', '#f06030', '#f4f0e2', '#f2d04a', '#e8e0f0');
/** O escuro de dentro: o vão das ameias, das seteiras, entre as mísulas. */
export const VAO = rgb('#140a04');

/** A flor-de-lis (7 × 9). */
const LIS = ['...#...', '..###..', '..###..', '#..#..#', '##.#.##', '.#####.', '...#...', '..###..', '.#...#.'];

/** As fiadas de um corpo redondo visto um pouco de cima descem no meio (`c` pixels). */
export const curva = (u: number, c: number): number => Math.round(c * Math.sqrt(Math.max(0, 1 - u * u)));

/** Um bloco de pedra: a junta escura (ix ou iy = 0), a quina de cima e a da esquerda com luz, as lascas. */
export function bloco(ix: number, iy: number, larg: number, alto: number, v: number, bx: number, by: number, s: number): RGB {
  if (ix === 0 || iy === 0) return tonDe(PEDRA, Math.min(1.6, v - 2));
  let t = v + (h(bx, by, s) - 0.5) * 1.5;
  if (iy === 1) t += 0.6;
  else if (iy === alto - 1) t -= 0.55;
  if (ix === 1) t += 0.4;
  else if (ix === larg - 1) t -= 0.45;
  if (h(bx * 13 + ix, by * 7 + iy, s + 1) > 0.95) t -= 1.1;
  return tonDe(PEDRA, t);
}

/** A parede plana: fiadas de 5 px, blocos de 8 a 10 (`v` = o tom da luz: 0 sombra funda … 6 brilho). */
export function pedraPlana(X: number, Y: number, v: number, s = 610): RGB {
  const fila = Math.floor(Y / 5);
  const larg = 8 + Math.floor(h(fila, 0, s) * 3);
  const xx = X + Math.floor(h(fila, 1, s) * larg);
  return bloco(xx % larg, Y % 5, larg, 5, v, Math.floor(xx / larg), fila, s);
}

function parede(b: Buf, x0: number, x1: number, y0: number, y1: number, v: number, s: number): void {
  for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) b.px(x, y, pedraPlana(x, y, v, s));
}

/** As ameias de uma muralha reta (merlões de 6, vãos de 3: o que está atrás aparece no vão) e o rufo embaixo. */
function ameias(b: Buf, x0: number, x1: number, y: number, v: number, s: number): void {
  for (let x = x0; x < x1; x++) {
    const k = (x - x0) % 9;
    if (k < 6) {
      for (let yy = 0; yy < 6; yy++) {
        let c = pedraPlana(x, y + yy, v, s);
        if (yy === 0) c = tonDe(PEDRA, v + 1.4);
        else if (k === 0) c = tonDe(PEDRA, v + 0.8);
        else if (k === 5) c = tonDe(PEDRA, v - 1.3);
        b.px(x, y + yy, c);
      }
    }
    b.px(x, y + 6, tonDe(PEDRA, v + 1.2));
    b.px(x, y + 7, tonDe(PEDRA, v - 1.6));
  }
}

/** O corpo redondo: fiadas que curvam, blocos pelo ângulo (estreitam nas bordas), a luz da esquerda. */
export function cilindro(b: Buf, cx: number, r: number, y0: number, y1: number, o: { fila?: number; larg?: number; luz?: number; s?: number } = {}): void {
  const fila = o.fila ?? 5;
  const larg = o.larg ?? 8;
  const base = o.luz ?? 3.9;
  const s = o.s ?? 620;
  const nB = Math.max(3, Math.round((Math.PI * r) / larg));
  for (let x = -r; x <= r; x++) {
    const u = x / (r + 0.5);
    const cos = Math.sqrt(1 - u * u);
    const d = curva(u, r * 0.1);
    const ang = Math.asin(u) / Math.PI + 0.5;
    const lu = base - u * 1.9 - u * u * 0.7;
    const jt = Math.min(0.5, 1 / Math.max(1, (Math.PI * r * cos) / nB));
    for (let y = y0 + d; y < y1 + d; y++) {
      const yy = y - d - y0;
      const fy = Math.floor(yy / fila);
      const pos = ang * nB + (fy % 2) * 0.5;
      const col = Math.floor(pos);
      const fr = pos - col;
      const ix = fr < jt ? 0 : Math.max(1, Math.min(larg - 1, Math.round(fr * larg)));
      let c = bloco(ix, yy % fila, larg, fila, lu, col, fy, s);
      if (Math.abs(u) > 0.94) c = mistura(c, PEDRA[0]!, 0.4);
      b.px(cx + x, y, c);
    }
  }
}

/** A cinta (friso de pedra clara) em volta de um corpo redondo, com a sombra embaixo. */
export function cinta(b: Buf, cx: number, r: number, y: number): void {
  const rr = r + 1;
  const nB = Math.max(3, Math.round((Math.PI * rr) / 10));
  for (let x = -rr; x <= rr; x++) {
    const u = x / (rr + 0.5);
    const cos = Math.sqrt(1 - u * u);
    const d = curva(u, r * 0.1);
    const lu = -u * 1.5 - u * u * 0.6;
    const pos = (Math.asin(u) / Math.PI + 0.5) * nB;
    const junta = pos - Math.floor(pos) < Math.min(0.5, 1 / Math.max(1, (Math.PI * rr * cos) / nB)) ? 1.6 : 0;
    b.px(cx + x, y + d, tonDe(PEDRA, 5.3 + lu - junta));
    b.px(cx + x, y + d + 1, tonDe(PEDRA, 4.1 + lu - junta));
    b.px(cx + x, y + d + 2, tonDe(PEDRA, 0.8));
  }
}

/** A coroa de uma torre (16 px): merlões com os vãos escuros, a faixa de blocos e as mísulas com os buracos. */
export function coroa(b: Buf, cx: number, rc: number, y0: number): void {
  const nM = Math.max(5, Math.round((Math.PI * rc) / 9));
  for (let x = -rc; x <= rc; x++) {
    const u = x / (rc + 0.5);
    const cos = Math.sqrt(1 - u * u);
    const d = curva(u, rc * 0.1);
    const ang = Math.asin(u) / Math.PI + 0.5;
    const lu = -u * 1.6 - u * u * 0.5;
    const pm = ang * nM;
    const fm = pm - Math.floor(pm);
    const pb = ang * nM * 1.5 + 0.3;
    const juntaB = pb - Math.floor(pb) < Math.min(0.5, 1 / Math.max(1, (Math.PI * rc * cos) / (nM * 1.5)));
    const pc = ang * nM * 2 + 0.25;
    const fc = pc - Math.floor(pc);
    for (let yy = 0; yy < 16; yy++) {
      let c: RGB;
      if (yy < 6) {
        if (fm > 0.62) c = VAO;
        else c = tonDe(PEDRA, 4.5 + lu + (yy === 1 ? 0.9 : 0) + (fm < 0.1 ? 0.5 : fm > 0.52 ? -1.1 : 0));
      } else if (yy < 11) {
        c = bloco(juntaB ? 0 : 2, yy - 6, 8, 5, 4.3 + lu, Math.floor(pb), 1, 655);
      } else if (fc < 0.5 - (yy - 11) * 0.07 && yy < 15) {
        c = tonDe(PEDRA, 3.9 + lu - (yy - 11) * 0.4 + (fc < 0.12 ? 0.6 : 0));
      } else {
        c = tonDe(PEDRA, yy === 15 ? 0.3 : 0.9 + lu * 0.3);
      }
      if (Math.abs(u) > 0.93) c = mistura(c, PEDRA[0]!, 0.45);
      b.px(cx + x, y0 + yy + d, c);
    }
  }
}

/** O cone de telhas: fiadas de 4 px que curvam, as telhas convergindo para a ponta, o beiral escuro. */
export function cone(b: Buf, cx: number, meia: number, yBase: number, alto: number, tel: RGB[], s: number): void {
  const nT = Math.max(4, Math.round((Math.PI * meia) / 8));
  const passos = alto * 2;
  for (let k = 0; k <= passos; k++) {
    const t = k / passos;
    const mk = meia * Math.pow(1 - t, 1.12);
    const sy = k / 2;
    const fila = Math.floor(sy / 5);
    const iy = Math.floor(sy) % 5;
    for (let x = Math.floor(-mk); x <= Math.ceil(mk); x++) {
      const u = mk > 0.6 ? x / (mk + 0.5) : 0;
      if (Math.abs(u) >= 1) continue;
      const cos = Math.sqrt(1 - u * u);
      const y = Math.round(yBase - sy + meia * 0.1 * (1 - t) * cos);
      const pos = (Math.asin(u) / Math.PI + 0.5) * nT + (fila % 2) * 0.5;
      const col = Math.floor(pos);
      const larg = (Math.PI * mk * cos) / nT;
      let v = 3.2 - u * 1.7 - u * u * 0.4 + (h(col, fila, s) - 0.5) * 0.9 + t * 0.4;
      if (iy === 0) v -= 1.7;
      else if (iy === 4) v += 0.8;
      else if (iy === 3) v += 0.3;
      if (larg > 2.2 && pos - col < 1 / larg) v -= 1.4;
      else if (larg > 3 && pos - col < 2 / larg) v += 0.4;
      if (Math.abs(u) > 0.9) v -= 0.8;
      if (k < 2) v = 0.5;
      b.px(cx + x, y, tonDe(tel, v));
    }
  }
}

/** O mastro com a bola dourada e a bandeirola de rabo partido, ondulando ao vento. */
export function bandeirola(b: Buf, x: number, y0: number, y1: number, cor: RGB[], comp: number): void {
  for (let y = y0 + 2; y <= y1; y++) b.px(x, y, OURO[1]!);
  b.elipse(x + 0.5, y0 + 1, 1.7, 1.7, OURO[2]!);
  b.px(x, y0, OURO[4]!);
  b.elipse(x + 0.5, y1 - 1, 1.6, 1.4, OURO[1]!);
  b.px(x, y1 - 2, OURO[3]!);
  for (let k = 0; k < comp; k++) {
    const alto = Math.max(3, Math.round(8 - (k * 5) / comp));
    const onda = Math.round(Math.sin(k * 0.3 + 0.3) * 1.2 + k * 0.06);
    const topo = y0 + 3 + onda + Math.floor((8 - alto) / 2);
    const sombra = Math.cos(k * 0.3 + 0.3) < -0.45 ? 1 : 0;
    for (let yy = 0; yy < alto; yy++) {
      if (k >= comp - 3 && alto >= 3 && yy > 0 && yy < alto - 1) continue;
      const i = (yy === 0 ? 3 : yy === alto - 1 ? 1 : 2) - sombra;
      b.px(x + 1 + k, topo + yy, cor[Math.max(0, i)]!);
    }
  }
}

/** A janela gótica (arco quebrado), com o caixilho claro, o peitoril, o vidro âmbar e a treliça; acesa à noite. */
export function janela(b: Buf, x: number, y: number, w: number, hh: number): void {
  const m = (w - 1) / 2;
  const dentro = (xx: number, yy: number) => xx >= 0 && xx < w && yy >= 0 && yy < hh && Math.abs(xx - m) <= yy;
  const vid = b.noite ? VIDRO_NOITE : VIDRO_DIA;
  for (let yy = -2; yy <= hh; yy++) {
    for (let xx = -2; xx <= w + 1; xx++) {
      if (dentro(xx, yy)) {
        let i = 4.3 - (yy / hh) * 2.4;
        if (xx === Math.round(m) || yy === Math.round(hh * 0.55)) i = 0.5;
        else if (xx === 0 || xx === w - 1) i -= 0.9;
        b.px(x + xx, y + yy, tonDe(vid, i), 1, b.noite);
        continue;
      }
      let perto = 0;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) if (dentro(xx + dx, yy + dy)) perto++;
      if (perto) b.px(x + xx, y + yy, tonDe(PEDRA, xx < m ? 6 : 5));
      else if (yy < hh && (xx === -2 || xx === w + 1 || dentro(xx, yy + 2))) b.px(x + xx, y + yy, PEDRA[2]!);
    }
  }
  b.ret(x - 2, y + hh, w + 4, 1, PEDRA[5]!);
  b.ret(x - 2, y + hh + 1, w + 4, 1, PEDRA[1]!);
  b.brilho(x + m + 0.5, y + hh / 2, 15, C.luzQuente, 0.3);
}

/** A seteira ou a janelinha das torrinhas: o vão escuro com o caixilho claro (acesa à noite). */
export function seteira(b: Buf, x: number, y: number, w: number, hh: number): void {
  b.ret(x - 1, y - 1, w + 2, hh + 2, PEDRA[5]!);
  b.ret(x, y, w, hh, b.noite ? rgb('#f5b040') : VAO, 1, b.noite);
  b.px(x - 1, y - 1, PEDRA[3]!);
  b.px(x + w, y - 1, PEDRA[3]!);
  b.ret(x - 1, y + hh + 1, w + 2, 1, PEDRA[1]!);
  b.brilho(x + w / 2, y + hh / 2, 8, C.luzQuente, 0.25);
}

function lis(b: Buf, cx: number, cy: number, claro: RGB, escuro: RGB, sombra?: RGB): void {
  LIS.forEach((linha, yy) => {
    for (let xx = 0; xx < 7; xx++) {
      if (linha[xx] !== '#') continue;
      if (sombra && linha[xx + 1] !== '#') b.px(cx - 2 + xx, cy - 4 + yy, sombra);
      b.px(cx - 3 + xx, cy - 4 + yy, xx < 3 ? claro : escuro);
    }
  });
}

/** O estandarte azul-petróleo na vara dourada, com a ponta embaixo e a flor-de-lis. */
export function estandarte(b: Buf, x: number, y: number, w: number, hh: number): void {
  const m = (w - 1) / 2;
  b.ret(x - 2, y, w + 4, 1, OURO[3]!);
  b.ret(x - 2, y + 1, w + 4, 1, OURO[1]!);
  b.ret(x - 3, y, 1, 2, OURO[4]!);
  b.ret(x + w + 2, y, 1, 2, OURO[2]!);
  for (let xx = 0; xx < w; xx++) {
    const fundo = hh - Math.round((5 * Math.abs(xx - m)) / m);
    for (let yy = 2; yy <= fundo; yy++) {
      let c = xx < 3 ? PETROLEO[3]! : xx >= w - 2 ? PETROLEO[1]! : PETROLEO[2]!;
      if (xx === 0 || xx === w - 1 || yy === fundo) c = yy === fundo ? OURO[2]! : OURO[1]!;
      else if (yy === 2) c = PETROLEO[0]!;
      b.px(x + xx, y + yy, c);
    }
  }
  lis(b, x + Math.round(m), y + Math.round(hh * 0.45), OURO[4]!, OURO[2]!, PETROLEO[0]!);
}

interface Torre {
  /** Do meio da fachada. */
  dx: number;
  r: number;
  /** As alturas (acima do chão): o beiral do cone, a ponta, o alto do mastro. */
  beiral: number;
  ponta: number;
  mastro: number;
  telhado: RGB[];
  bandeira: RGB[];
  comp: number;
  /** [dx da janela, alto dela]; o estandarte (alto do topo) e as cintas. */
  janelas: [number, number][];
  estandarte: number;
  cintas: number[];
}

function torre(b: Buf, cx: number, Y: (a: number) => number, t: Torre): void {
  const x = cx + t.dx;
  const s = 620 + t.dx;
  cilindro(b, x, t.r, Y(t.beiral - 16), Y(44), { s });
  cilindro(b, x, t.r + 2, Y(44), Y(21), { fila: 6, larg: 10, luz: 3.3, s: s + 1 });
  cinta(b, x, t.r + 2, Y(46));
  for (const c of t.cintas) cinta(b, x, t.r, Y(c));
  for (const [jx, ja] of t.janelas) {
    const borda = Math.abs(jx / t.r) > 0.6;
    const w = borda ? 5 : 7;
    janela(b, x + jx - (w - 1) / 2, Y(ja) + curva(jx / t.r, t.r * 0.1), w, 16);
  }
  estandarte(b, x - 5, Y(t.estandarte) + curva(0, t.r * 0.1), 10, 32);
  coroa(b, x, t.r + 4, Y(t.beiral));
  cone(b, x, t.r + 6, Y(t.beiral), t.ponta - t.beiral, t.telhado, s + 2);
  bandeirola(b, x, Y(t.mastro), Y(t.ponta), t.bandeira, t.comp);
}

/** A torrinha: o corpo fino, o anel, as janelinhas, a seteira e o cone pontudo de telha. */
function torrinha(b: Buf, cx: number, r: number, ponta: number, base: number, pe: number, s: number): void {
  cilindro(b, cx, r, base, pe, { larg: 6, s });
  for (let x = -r - 1; x <= r + 1; x++) {
    const u = x / (r + 1.5);
    const d = curva(u, r * 0.1);
    b.px(cx + x, base + d, tonDe(PEDRA, 5 - u * 1.6));
    b.px(cx + x, base + d + 1, tonDe(PEDRA, 3.8 - u * 1.6));
    b.px(cx + x, base + d + 2, tonDe(PEDRA, 0.8));
  }
  for (const jx of r >= 7 ? [-3, 2] : [0]) seteira(b, cx + jx, base + 6, r >= 7 ? 2 : 1, 4);
  if (pe - base > 50) seteira(b, cx, base + 32, 1, 6);
  cone(b, cx, r + 3, base + 1, base + 1 - ponta, TELHA, s + 1);
  b.ret(cx, ponta - 3, 1, 3, OURO[2]!);
  b.px(cx, ponta - 4, OURO[4]!);
}

/** O brasão de pedra na casa da porta, com a flor-de-lis em relevo. */
function escudo(b: Buf, cx: number, y0: number): void {
  for (let yy = 0; yy < 21; yy++) {
    const meia = yy < 11 ? 9 : Math.round(9 * Math.sqrt(Math.max(0, 1 - ((yy - 10) / 10.5) ** 2)));
    for (let xx = -meia; xx <= meia; xx++) {
      if (yy === 0 && Math.abs(xx) === 9) continue;
      let v = xx < 0 ? 4.6 : 4;
      if (Math.abs(xx) >= meia - 1 || yy === 1) v = xx < 0 ? 5.8 : 4.9;
      if (Math.abs(xx) === meia || yy === 0) v = 1;
      b.px(cx + xx, y0 + yy, tonDe(PEDRA, v));
    }
  }
  lis(b, cx, y0 + 10, PEDRA[6]!, PEDRA[5]!, PEDRA[2]!);
}

/** A porta: o arco de aduelas (a chave no alto), as ombreiras, as tábuas, as ferragens e as argolas. */
function porta(b: Buf, cx: number, mola: number, soleira: number): void {
  const raio = 16;
  const aro = 7;
  for (let y = mola - raio - aro - 1; y < soleira; y++) {
    for (let x = -raio - aro - 1; x < raio + aro + 1; x++) {
      const fx = x + 0.5;
      const acima = y < mola;
      const dist = acima ? Math.hypot(fx, y + 0.5 - mola) : Math.abs(fx);
      if (dist >= raio + aro + 1) continue;
      let c: RGB;
      if (dist >= raio + aro) c = PEDRA[1]!;
      else if (dist >= raio) {
        if (acima) {
          const fi = (Math.atan2(mola - y - 0.5, fx) / Math.PI) * 11;
          const i = Math.floor(fi);
          let v = (i % 2 ? 4.8 : 5.4) + (h(i, 3, 670) - 0.5) * 0.5 - (fx > 0 ? 0.5 : 0);
          if (i === 5) v += 0.5;
          if (dist > raio + aro - 1.2) v -= 0.9;
          c = fi - i < 0.1 || dist < raio + 0.8 ? PEDRA[1]! : tonDe(PEDRA, v);
        } else {
          const fila = Math.floor((y - mola) / 6);
          const v = 5 - (fx > 0 ? 0.6 : 0) + (h(fila, fx > 0 ? 1 : 0, 671) - 0.5) * 0.6;
          c = (y - mola) % 6 === 0 || dist < raio + 0.8 ? PEDRA[1]! : tonDe(PEDRA, v);
        }
      } else if (dist > raio - 2) c = MADEIRA[0]!;
      else {
        const tab = Math.floor((fx + 16) / 4);
        const ix = Math.floor(fx + 16) % 4;
        let v = 2.4 + (h(tab, 0, 672) - 0.5) * 0.8 + (ruido(x * 0.5, y * 3, 3, 673) - 0.5) * 0.9 + (fx < 0 ? 0.3 : -0.2);
        if (ix === 0) v = 0.6;
        if (Math.abs(fx) < 1) v = 0;
        c = tonDe(MADEIRA, v);
      }
      b.px(cx + x, y, c);
    }
  }
  // as ferragens (duas cintas em cada folha, com os cravos) e as argolas
  for (const fy of [mola + 6, soleira - 12]) {
    for (let x = -raio + 2; x < raio - 2; x++) {
      if (Math.abs(x + 0.5) < 1.5) continue;
      b.px(cx + x, fy, x % 5 === 0 ? C.ferro[4]! : C.ferro[2]!);
      b.px(cx + x, fy + 1, C.ferro[0]!);
    }
  }
  for (const ax of [cx - 5, cx + 4]) {
    b.ret(ax, soleira - 21, 2, 2, C.ferro[1]!);
    for (let yy = -3; yy <= 3; yy++) {
      for (let xx = -3; xx <= 3; xx++) {
        const d = Math.hypot(xx, yy);
        if (d > 1.4 && d < 2.6) b.px(ax + 0.5 + xx, soleira - 16 + yy, yy < 0 && xx < 1 ? C.ferro[4]! : C.ferro[2]!);
      }
    }
  }
  b.ret(cx - raio - 2, soleira - 1, raio * 2 + 4, 1, PEDRA[5]!);
}

/**
 * A porta do castelo (A2-6b), em pixels de arte: o raio do arco, a mola (onde o arco começa) e a soleira, em altura
 * acima do chão da fachada. `casteloFora` a desenha fechada; `portaAbrindo` dá os quadros dela abrindo.
 */
export const PORTA_CASTELO = { raio: 16, mola: 63, soleira: 34 } as const;

/** Quantos quadros a porta leva para abrir (o último = aberta). */
export const QUADROS_DA_PORTA = 4;

/**
 * Um quadro da porta do castelo abrindo (A2-6b): as duas folhas giram para DENTRO, presas nas ombreiras (cada uma
 * fica mais estreita e mais escura, longe da luz), e entre elas aparece o Grande Hall aceso (a luz quente do fundo, o
 * piso e o tapete vermelho vindo até a porta). `quadro` de 1 a `QUADROS_DA_PORTA`. Só o miolo do arco (o vão de
 * dentro do caixilho); o jogo o põe por cima do castelo, em `(meio da porta − raio, pé − mola − raio)` da cena.
 */
export function portaAbrindo(noite: boolean, luar: number, quadro: number): Buf {
  const { raio, mola: ma, soleira: sa } = PORTA_CASTELO;
  const H = ma + raio - sa;
  const mola = raio; // em coordenadas do quadro: o topo do arco é a fileira 0
  const b = new Buf(raio * 2, H, noite, luar);
  const vao = raio - 2;
  const giro = (Math.min(quadro, QUADROS_DA_PORTA) / QUADROS_DA_PORTA) * 1.35; // até ~77°: a folha quase de perfil
  const larg = Math.max(1, Math.round(vao * Math.cos(giro)));
  const sombra = Math.sin(giro) * 1.4;
  const FUNDO = cores('#3a1c0e', '#6a3818', '#a8642c', '#d89a48', '#f6cc78');
  const TAPETE = cores('#4a1018', '#7a2030', '#9b3442', '#c0505a');
  for (let y = 0; y < H; y++) {
    for (let x = -raio; x < raio; x++) {
      const fx = x + 0.5;
      const dist = y < mola ? Math.hypot(fx, y + 0.5 - mola) : Math.abs(fx);
      if (dist >= vao) continue;
      // a folha da esquerda (presa em −vao) e a da direita (presa em +vao), vistas de frente enquanto giram
      const naEsq = fx < -vao + larg;
      const naDir = fx > vao - larg;
      if (naEsq || naDir) {
        const u = naEsq ? (fx + vao) / larg : (vao - fx) / larg; // 0 na dobradiça, 1 na ponta solta
        const fo = naEsq ? -vao + u * vao : vao - u * vao; // onde esse pedaço estava com a porta fechada
        const tab = Math.floor((fo + 16) / 4);
        let v = 2.4 + (h(tab, 0, 672) - 0.5) * 0.8 + (ruido(fo * 0.5, y * 3, 3, 673) - 0.5) * 0.9 + (naEsq ? 0.3 : -0.2) - sombra;
        if (Math.floor(fo + 16) % 4 === 0) v = 0.6;
        if (u > 1 - 1 / larg) v = 0.2; // a ponta solta: a grossura da folha
        let c = tonDe(MADEIRA, v);
        // as ferragens acompanham a folha
        if (y === mola + 6 || y === H - 12) c = C.ferro[2]!;
        else if (y === mola + 7 || y === H - 11) c = C.ferro[0]!;
        b.px(x + raio, y, c);
        continue;
      }
      // o Grande Hall lá dentro, aceso (luz própria: de noite também)
      const t = y / H;
      let cor: RGB;
      if (y >= H - 9) {
        const meia = 3 + (y - (H - 9)) * 0.55;
        cor = Math.abs(fx) < meia ? tonDe(TAPETE, 2 + (Math.abs(fx) < 1 ? 1 : 0) - (H - y) * 0.08) : tonDe(FUNDO, 3 + (h(x, y, 674) - 0.5) * 0.6);
      } else {
        // o fundo: escuro no alto, a luz quente do salão no meio (o vão de uma porta lá longe)
        let v = 0.6 + t * 3.2;
        if (Math.abs(fx) < 4 && y > mola - 4) v += 1;
        cor = tonDe(FUNDO, v + (h(x >> 1, y >> 1, 675) - 0.5) * 0.4);
      }
      b.px(x + raio, y, cor, 1, true);
    }
  }
  return b;
}

/** A lanterna da parede: o braço de ferro, o chapéu, o vidro aceso (de dia também, como na referência) e a luz. */
export function lanterna(b: Buf, x: number, y: number, lado: number): void {
  // o braço sai da parede (do lado da porta) e segura a lanterna por cima
  b.ret(lado < 0 ? x + 1 : x - 4, y, 4, 1, C.ferro[1]!);
  b.ret(x, y, 1, 3, C.ferro[1]!);
  b.elipse(x + 0.5, y + 3, 1.2, 1, C.ferro[3]!);
  b.ret(x - 2, y + 4, 5, 1, C.ferro[2]!);
  b.ret(x - 3, y + 5, 7, 1, C.ferro[1]!);
  b.ret(x - 4, y + 6, 9, 1, C.ferro[0]!);
  for (let yy = 7; yy < 18; yy++) {
    for (let xx = -4; xx <= 4; xx++) {
      const meio = yy >= 9 && yy <= 15 ? 4 : 3;
      if (Math.abs(xx) > meio) continue;
      if (Math.abs(xx) === meio) b.px(x + xx, y + yy, xx < 0 ? C.ferro[3]! : C.ferro[0]!);
      else if (xx === 0) b.px(x, y + yy, rgb('#c06010'), 1, true);
      else b.px(x + xx, y + yy, mistura(rgb('#fff4b0'), rgb('#e88a18'), (Math.abs(xx) / 3) * 0.55 + ((yy - 7) / 11) * 0.45), 1, true);
    }
  }
  b.ret(x - 3, y + 12, 7, 1, C.ferro[1]!);
  b.ret(x - 3, y + 18, 7, 1, C.ferro[0]!);
  b.ret(x - 2, y + 19, 5, 1, C.ferro[1]!);
  b.px(x, y + 20, C.ferro[2]!);
  b.brilho(x + 0.5, y + 12, b.noite ? 40 : 30, C.luzQuente, b.noite ? 0.65 : 0.32, true);
}

/** A escadaria: o patamar na soleira e seis degraus que alargam em direção a quem chega. */
function escada(b: Buf, cx: number, y0: number, y1: number): void {
  const n = 6;
  const alto = (y1 - y0) / n;
  for (let k = 0; k < n; k++) {
    const ya = Math.round(y0 + k * alto);
    const yb = Math.round(y0 + (k + 1) * alto);
    const meia = Math.round(22 + k * 3.6);
    for (let y = ya; y < yb; y++) {
      for (let x = -meia; x < meia; x++) {
        const iy = y - ya;
        const X = cx + x;
        let v: number;
        if (iy < 2) v = 5.4 - iy * 0.5 + (h(Math.floor((X + k * 5) / 11), k, 690) - 0.5) * 0.7;
        else {
          v = 3.7 - (iy - 2) * 0.45;
          if ((X + k * 7) % 11 === 0) v = 1.4;
        }
        if (iy === yb - ya - 1) v -= 0.8;
        if (x === -meia || x === meia - 1) v = 1.2;
        b.px(X, y, tonDe(PEDRA, v));
      }
    }
    // o murete dos lados, em degraus: o rufo claro em cima, a face de dentro na sombra
    for (const d of [-1, 1]) {
      for (let y = ya - 4; y < yb; y++) {
        for (let j = 0; j < 5; j++) {
          const X = d < 0 ? cx - meia - 1 - j : cx + meia + j;
          const v = y === ya - 4 ? 5.8 : y === ya - 3 ? 4.6 : j === 0 ? 2.2 : 3.9 - (d > 0 ? 0.5 : 0);
          b.px(X, y, j === 0 || y <= ya - 3 ? tonDe(PEDRA, v) : pedraPlana(X, y, v, 695));
        }
      }
    }
  }
}

/** Um tufo de folhas de hera (luz de cima à esquerda), só por cima da pedra. */
export function folhas(b: Buf, x: number, y: number, s: number): void {
  const grande = h(x, y, s) > 0.5;
  const pts: (readonly [number, number, number])[] = [[0, 0, 3], [1, 0, 2], [-1, 0, 2], [0, 1, 1], [1, 1, 1], [0, -1, 4]];
  if (grande) pts.push([-1, 1, 1], [2, 0, 1], [-1, -1, 3], [1, -1, 2]);
  for (const [dx, dy, i] of pts) if (b.opaco(x + dx, y + dy)) b.px(x + dx, y + dy, HERA[i]!);
}

/**
 * A hera: o talo que serpenteia e os tufos de folhas, mais cheios onde ela nasce. `sobe` = do chão para cima (nasce
 * em `y1`); senão pende do alto de uma muralha (nasce em `y0`).
 */
export function hera(b: Buf, x: number, y0: number, y1: number, s: number, sobe = true): void {
  let xx = x;
  const n = Math.max(1, y1 - y0);
  for (let k = 0; k < n; k++) {
    const y = sobe ? y1 - k : y0 + k;
    if (h(k, s, 700) < 0.3) xx = Math.max(x - 3, Math.min(x + 3, xx + (h(k, s, 701) < 0.5 ? -1 : 1)));
    if (!b.opaco(xx, y)) continue;
    b.px(xx, y, HERA[1]!);
    const perto = 1 - k / n;
    if (h(k, s, 702) < 0.25 + perto * 0.5) {
      const lado = h(k, s, 703) < 0.5 ? -1 : 1;
      folhas(b, xx + lado * (1 + Math.floor(h(k, s, 704) * (1 + perto * 3))), y, s + k);
    }
    // um ramo de lado, de vez em quando
    if (h(k, s, 705) < 0.05 && perto > 0.3) {
      const lado = h(k, s, 706) < 0.5 ? -1 : 1;
      for (let j = 1; j < 6; j++) {
        const rx = xx + lado * j;
        const ry = y - (sobe ? Math.floor(j / 2) : -Math.floor(j / 2));
        if (b.opaco(rx, ry)) b.px(rx, ry, HERA[1]!);
        if (j % 2 === 0) folhas(b, rx, ry - 1, s + j);
      }
    }
  }
}

/** Uma moita redonda em tufos (luz de cima à esquerda), às vezes com flores. */
export function moita(b: Buf, x: number, y: number, r: number, s: number, flores: boolean): void {
  const f = C.folha[s % 3]!;
  for (let yy = -r; yy <= Math.ceil(r * 0.4); yy++) {
    for (let xx = -r - 1; xx <= r + 1; xx++) {
      const d = Math.hypot(xx / (r + 1), yy / r);
      const lim = 1.05 - ruido(x + xx, y + yy, 2.5, s) * 0.32;
      if (d > lim) continue;
      // tufos redondos: cada um com a luz em cima à esquerda; a borda e o pé no escuro
      const tufo = ruido(x + xx, y + yy, 2.2, s + 3);
      let v = 2.1 - (yy / r) * 1.6 - (xx / r) * 0.8 + (tufo - 0.5) * 3;
      if (d > lim - 0.12 || yy > r * 0.25) v = Math.min(v, 0.6);
      b.px(x + xx, y + yy, tonDe(f, v));
    }
  }
  if (!flores) return;
  const cor = FLORES[s % FLORES.length]!;
  for (let k = 0; k < 3 + r; k++) {
    const fx = x + Math.round((h(k, s, 710) - 0.5) * r * 1.6);
    const fy = y - Math.round(h(k, s, 711) * r * 0.9);
    if (b.opaco(fx, fy)) b.px(fx, fy, cor);
  }
}

export function casteloFora(p: Pincel, o: Objeto): void {
  const W0 = o.w * T;
  const ox = 8;
  const W = W0 + ox * 2;
  const pe = (o.y + o.h) * T;
  const H = pe - T + 8;
  const b = new Buf(W, H, p.noite, p.luar);
  const gy = H - 9;
  const cx = ox + W0 / 2;
  const Y = (a: number) => gy - a;
  const x0 = ox;
  const x1 = ox + W0;

  // ---- o canteiro ao pé (a grama e o meio-fio de pedra): as torres pisam nele ----
  for (let y = Y(24); y < gy; y++) {
    for (let x = x0; x < x1; x++) {
      const meio = y >= gy - 2 ? pedraPlana(x, y + 3, 3.6, 691) : tonDe(OLIVA, 0.6 + ruido(x, y, 4, 692) * 2.6 + (h(x, y, 693) > 0.84 ? 1.3 : 0));
      b.px(x, y, meio);
    }
  }

  // ---- atrás: o telhado do salão (como nos terrenos), de quatro águas, entre as torres das pontas ----
  const rTopo = Y(184);
  const rBeiral = Y(145);
  for (let y = rTopo; y < rBeiral; y++) {
    const t = (y - rTopo) / (rBeiral - rTopo);
    const a = Math.round(cx - 104 - t * 48);
    const z = Math.round(cx + 104 + t * 48);
    const fila = Math.floor((y - rTopo) / 4);
    const iy = (y - rTopo) % 4;
    for (let x = a; x < z; x++) {
      const tx = x + (fila % 2) * 4;
      let v = 3.1 + (h(Math.floor(tx / 8), fila, 602) - 0.5) * 0.9 + (x < cx ? 0.3 : -0.2);
      if (iy === 3) v -= 1.5;
      else if (iy === 0) v += 0.6;
      if (tx % 8 === 0) v -= 1.1;
      if (x - a < 2) v = 4.7 - (x - a);
      if (z - x <= 2) v = 1.4;
      if (y - rTopo < 2) v = y === rTopo ? 5 : 1;
      b.px(x, y, tonDe(TELHA, v));
    }
  }

  // ---- a muralha de trás, que liga as torres (mais escura: está atrás), e a sombra que cada torre deita nela,
  // à direita (a luz vem da esquerda) ----
  parede(b, x0, x1, Y(140), Y(21), 2.7, 603);
  ameias(b, x0, x1, Y(148), 3, 604);
  for (const [dx, r] of [[0, 33], [-85, 28], [85, 28], [-164, 25], [164, 25]] as const) {
    for (let y = Y(148); y < Y(21); y++) for (let x = cx + dx + r - 2; x < cx + dx + r + 9; x++) b.tom(x, y, -0.22);
  }

  // ---- a torre do meio (atrás da casa da porta) e as duas torrinhas em cima da muralha ----
  torre(b, cx, Y, {
    dx: 0, r: 33, beiral: 206, ponta: 248, mastro: 269, telhado: TELHA, bandeira: LARANJA, comp: 26,
    janelas: [[-26, 176], [-16, 176], [16, 176], [26, 176], [-16, 137], [0, 137], [16, 137]], estandarte: 182, cintas: [145],
  });
  for (const d of [-1, 1]) torrinha(b, cx + d * 39, 8, Y(166), Y(140), Y(100), 720 + d);

  // ---- as duas torres altas ----
  for (const d of [-1, 1]) {
    torre(b, cx, Y, {
      dx: d * 85, r: 28, beiral: 185, ponta: 226, mastro: 245, telhado: TELHA, bandeira: LARANJA, comp: 23,
      janelas: [[-16, 155], [16, 155], [0, 116], [0, 80]], estandarte: 160, cintas: [125, 88],
    });
  }

  // ---- as muralhas da frente (entre as torres altas e as das pontas), com a janelinha ----
  for (const d of [-1, 1]) {
    const a = d < 0 ? cx - 141 : cx + 112;
    parede(b, a, a + 29, Y(110), Y(21), 3.5, 605 + d);
    ameias(b, a, a + 29, Y(116), 4, 607 + d);
    janela(b, cx + d * 128 - 2, Y(82), 5, 13);
  }
  for (const d of [-1, 1]) torrinha(b, cx + d * 115, 8, Y(118), Y(92), Y(21), 730 + d);

  // ---- as meias torrinhas das beiradas e as duas torres das pontas ----
  for (const d of [-1, 1]) torrinha(b, cx + d * 195, 6, Y(125), Y(103), Y(21), 740 + d);
  for (const d of [-1, 1]) {
    torre(b, cx, Y, {
      dx: d * 164, r: 25, beiral: 147, ponta: 188, mastro: 204, telhado: ARDOSIA, bandeira: VERDE_AZUL, comp: 21,
      janelas: [[-15, 121], [15, 121], [0, 80]], estandarte: 125, cintas: [91],
    });
  }

  // ---- a casa da porta: o parapeito com ameias, a cornija com mísulas, o brasão, a porta, as lanternas ----
  const gx0 = cx - 36;
  const gx1 = cx + 36;
  for (let y = Y(110); y < Y(21); y++) for (let x = gx0; x < gx1; x++) b.px(x, y, pedraPlana(x, y, 4.1 - ((x - cx) / 36) * 0.5, 680));
  ameias(b, gx0, gx1, Y(117), 4.3, 681);
  for (let x = gx0 - 1; x <= gx1; x++) {
    const lu = -((x - cx) / 36) * 0.4;
    b.px(x, Y(104), tonDe(PEDRA, 6 + lu));
    b.px(x, Y(103), tonDe(PEDRA, 4.6 + lu));
    for (let yy = 0; yy < 4; yy++) b.px(x, Y(102) + yy, (x - gx0) % 6 < 3 - (yy === 3 ? 1 : 0) ? tonDe(PEDRA, 4.2 + lu - yy * 0.4) : tonDe(PEDRA, 0.9));
    b.px(x, Y(98), tonDe(PEDRA, 1.2));
  }
  escudo(b, cx, Y(113));
  porta(b, cx, Y(PORTA_CASTELO.mola), Y(PORTA_CASTELO.soleira));
  for (const d of [-1, 1]) lanterna(b, cx + d * 28, Y(78), d);

  // ---- as torrinhas que ladeiam a porta, os pedestais (com o rufo claro e a face da sombra) e a escadaria ----
  for (const d of [-1, 1]) torrinha(b, cx + d * 46, 8, Y(118), Y(92), Y(21), 750 + d);
  for (const d of [-1, 1]) {
    const a = d < 0 ? cx - 58 : cx + 34;
    parede(b, a, a + 24, Y(36), Y(6), 4.5, 685 + d);
    for (let y = Y(36); y < Y(6); y++) b.px(d < 0 ? a + 23 : a, y, tonDe(PEDRA, 2.2));
    for (let x = a - 1; x <= a + 24; x++) {
      b.px(x, Y(38), tonDe(PEDRA, 6));
      b.px(x, Y(37), tonDe(PEDRA, 4.6));
      b.px(x, Y(36), tonDe(PEDRA, 1.4));
    }
  }
  escada(b, cx, Y(PORTA_CASTELO.soleira), gy);

  // ---- a hera: sobe do chão nas quinas (onde a muralha encontra as torres) e pende dos parapeitos ----
  const sobe: [number, number][] = [
    [-189, 96], [-141, 120], [-112, 128], [-104, 70], [-60, 100], [-36, 86], [-152, 44], [-76, 46], [-200, 54],
    [188, 88], [140, 112], [113, 124], [58, 106], [37, 94], [156, 48], [80, 42], [126, 40], [199, 50],
  ];
  sobe.forEach(([dx, a], k) => hera(b, cx + dx, Y(a), Y(20), 760 + k));
  const pende: [number, number, number][] = [
    [-128, 116, 96], [-48, 148, 132], [-30, 116, 100], [30, 116, 98], [52, 148, 130], [126, 116, 100],
    [-148, 147, 130], [150, 147, 128],
  ];
  pende.forEach(([dx, a, z], k) => hera(b, cx + dx, Y(a), Y(z), 800 + k, false));

  // ---- as moitas grandes ao pé (cobrem o pé das torres), as flores, as pedrinhas; uma moita em cada pedestal ----
  for (let x = x0 + 7, k = 0; x < x1 - 5; x += 12 + Math.floor(h(k, 0, 770) * 8), k++) {
    if (Math.abs(x - cx) < 68) continue;
    moita(b, x, Y(6 + Math.floor(h(k, 1, 770) * 10)), 8 + Math.floor(h(k, 2, 770) * 6), 771 + k, h(k, 3, 770) > 0.3);
  }
  for (const d of [-1, 1]) {
    moita(b, cx + d * 46, Y(41), 6, 790 + d, true);
    moita(b, cx + d * 62, Y(8), 8, 792 + d, true);
  }
  // canteiros de flores entre as moitas
  for (let k = 0; k < 70; k++) {
    const x = x0 + 4 + Math.floor(h(k, 0, 785) * (W0 - 8));
    if (Math.abs(x - cx) < 44) continue;
    const y = Y(2 + Math.floor(h(k, 1, 785) * 10));
    const cor = FLORES[Math.floor(h(k, 2, 785) * FLORES.length)]!;
    b.px(x, y, cor);
    if (h(k, 3, 785) > 0.5) b.px(x + 1, y - 1, cor);
    b.px(x, y + 1, HERA[2]!);
  }
  for (let k = 0; k < 8; k++) {
    const x = x0 + 10 + Math.floor(h(k, 0, 780) * (W0 - 20));
    if (Math.abs(x - cx) < 60) continue;
    const y = Y(3 + Math.floor(h(k, 1, 780) * 4));
    b.elipse(x, y, 3, 2, C.pedra[2]!);
    b.elipse(x - 0.6, y - 0.6, 1.8, 1.1, C.pedra[4]!);
  }

  b.contorno(C.tinta);
  p.sprites.push({ x: o.x * T - ox, y: pe - gy, base: pe - 1, buf: b });
  // a sombra do castelo no adro e a luz das lanternas
  p.chao.sombra(o.x * T + W0 / 2 + 10, pe + 2, W0 / 2, 7, 0.28);
  p.chao.brilho(o.x * T + W0 / 2, pe + 10, 60, C.luzQuente, 0.4);
}
