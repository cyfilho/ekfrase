// SPDX-License-Identifier: MPL-2.0

/**
 * OS OBJETOS DA PRAÇA DO CHAFARIZ E DO ADRO (A2-7), desenhados lado a lado com `praca-do-chafariz.png` e
 * `patio-e-adro.png` (só referências, fora do Git). O chão (as lajes, as pedras em anéis, o meio-fio, os pombos) é do
 * `piso.ts`. Luz sempre de cima à esquerda; cada peça ganha o contorno escuro e a sombra no chão.
 * - `chafariz`: a bacia octogonal de pedra clara (os painéis lavrados nas faces, os blocos nos cantos da borda), a água
 *   funda com vitórias-régias, o pé, a bacia grande e a pequena, as cortinas de água caindo de cada uma e o jato em
 *   cima; a água anda (as gotas descendo, os anéis abrindo onde caem; parada com menos movimento).
 * - `lampiao`: o poste de ferro preto (a base em degraus, os anéis, a lanterna de vidro âmbar com o chapéu e o
 *   pináculo); à noite o vidro acende, o chão em volta e o ar brilham.
 * - `bancoDaPraca`: tábuas de madeira avermelhada com as cabeceiras de ferro em voluta; 2 × 1 é de frente (o encosto
 *   atrás), 1 × 2 é de lado, virado para o eixo da praça (o encosto do lado de fora).
 * - `floreira`: a urna de pedra (o pedestal, o pé, a taça canelada, a borda) com o monte de flores.
 * - `mastro`: a coluna de pedra clara no pedestal, os anéis e o pináculo dourados, o braço e o estandarte verde-azulado
 *   com a flor-de-lis (o do castelo), pendurado para o lado do eixo.
 * - `jardineira`: o canteiro alto de pedra (3 × 1) com as três bolas de buxo e as flores na frente.
 */
import { T } from './chao';
import { OURO, estandarte } from './castelo-fora';
import { C, tonDe } from './cores';
import type { Objeto } from './mundo';
import type { Animacao, Pincel } from './objetos';
import { acender } from './fogo';
import { Buf, h, mistura, rgb, type RGB } from './pixels';

const cores = (...hex: string[]): RGB[] => hex.map(rgb);
/** O calcário claro das urnas, do chafariz e do mastro (sombra funda … brilho). */
const CALCARIO = cores('#4a3826', '#6c563c', '#917a58', '#b39c76', '#cfbb92', '#e5d6b0', '#f4ead0');
/** O arenito claro do chafariz, das urnas e dos pedestais (as referências: #f0c078, #e4b46c, #906030). */
export const ARENITO = cores('#3e2814', '#6a4826', '#94683a', '#b88850', '#d6a666', '#eac080', '#f6d8a2');
export const AGUA = cores('#07223a', '#0b3456', '#114872', '#1a5f8e', '#2b7aa8', '#4f9cc4', '#8ccae0', '#e2f5f6');
const FERRO = cores('#08090c', '#15161b', '#23252c', '#363941', '#51555f', '#767b86');
const VIDRO_DIA = cores('#9a5a1a', '#d89030', '#f2b848', '#fbd878', '#fff2c0');
const VIDRO_NOITE = cores('#c86c1a', '#f2a42a', '#fdd056', '#ffe896', '#fff8d8');
const MADEIRA = cores('#2c0d04', '#4c1906', '#6c280c', '#8c3a14', '#aa5420', '#c47134');
const BUXO = cores('#14300f', '#1f4718', '#2e6222', '#43802e', '#62a03c', '#8cc256');
const FLORES = cores('#d8402a', '#e98fb0', '#f4f1e4', '#a77fd6', '#f2d04a', '#f07a3a', '#c8325a');

function novo(p: Pincel, w: number, hh: number): Buf {
  return new Buf(w, hh, p.noite, p.luar);
}

function por(p: Pincel, b: Buf, x: number, y: number, base: number, contorno: RGB | null = C.tinta): void {
  if (contorno) b.contorno(contorno);
  p.sprites.push({ x, y, base, buf: b });
}

const cssDe = (c: RGB) => `rgb(${c[0] | 0},${c[1] | 0},${c[2] | 0})`;

// ---------------------------------------------------------------------------------------------------------------
// O chafariz
// ---------------------------------------------------------------------------------------------------------------

/** O octógono visto de 3/4 (u, v de -1 a 1): ≤ 1 = dentro. */
const octo = (u: number, v: number) => Math.max(Math.abs(u), Math.abs(v), (Math.abs(u) + Math.abs(v)) * 0.74);
/** Onde a face da frente do octógono cruza a coluna `u` (em unidades de v). */
const frenteDe = (u: number) => (Math.abs(u) <= 0.351 ? 1 : Math.max(0, 1.351 - Math.abs(u)));

/** Um monte de flores (folhas e flores miúdas) dentro da elipse (cx, cy, rx, ry). */
function moita(b: Buf, cx: number, cy: number, rx: number, ry: number, s: number, folhas: readonly RGB[] = C.folha[1]!): void {
  for (let y = Math.floor(cy - ry); y <= cy + ry; y++) {
    for (let x = Math.floor(cx - rx); x <= cx + rx; x++) {
      const dx = (x + 0.5 - cx) / rx;
      const dy = (y + 0.5 - cy) / ry;
      const d = dx * dx + dy * dy;
      // a borda recortada em tufos
      if (d > 1 - (h(x, y, s) > 0.7 ? 0.25 : 0)) continue;
      const v = 2.6 - (dx + dy) * 1.2 + (h(x, y, s + 1) - 0.5) * 1.4 - (d > 0.7 ? 0.6 : 0);
      b.px(x, y, tonDe(folhas, v));
    }
  }
  // as flores: cruzinhas de 1 px com o miolo, mais nos lados que dão para a luz
  for (let k = 0; k < Math.round(rx * ry * 0.5); k++) {
    const a = h(k, s, 701) * Math.PI * 2;
    const r = Math.sqrt(h(k, s, 702)) * 0.85;
    const x = Math.round(cx + Math.cos(a) * r * rx);
    const y = Math.round(cy + Math.sin(a) * r * ry);
    const cor = FLORES[Math.floor(h(k, s, 703) * FLORES.length)]!;
    b.px(x, y, mistura(cor, rgb('#ffffff'), 0.25));
    if (h(k, s, 704) > 0.4) {
      b.px(x + 1, y, cor);
      b.px(x, y + 1, mistura(cor, C.tinta, 0.3));
    }
  }
}

/** A face de pedra de uma bacia/coluna redonda (cilindro): luz à esquerda. */
function tomRedondo(u: number, base: number): number {
  return base - u * 1.6 + (u < -0.7 ? -0.8 : 0) + (u > 0.85 ? -0.6 : 0);
}

export function chafariz(p: Pincel, o: Objeto): void {
  const W = 86;
  const H = 110;
  const b = novo(p, W, H);
  const cx = 43;
  const rx = 40;
  const ry = 21;
  const gy = H - 23; // o meio do octógono no chão
  const MURO = 13; // a altura da borda
  const ry0 = gy - MURO; // o meio do octógono no alto da borda
  const nivel = ry0 + 3; // o meio da água

  // 1. a face de fora da bacia (as três faces da frente, com os painéis lavrados e as pilastras nos cantos)
  for (let x = cx - rx; x <= cx + rx; x++) {
    const u = (x + 0.5 - cx) / rx;
    if (Math.abs(u) > 1) continue;
    const fv = frenteDe(u);
    const yTopo = Math.round(ry0 + fv * ry);
    const yPe = Math.round(gy + fv * ry);
    const faceDir = u > 0.351;
    const faceEsq = u < -0.351;
    // a posição dentro da face (para os painéis) e as pilastras dos cantos
    const ini = faceEsq ? -1 : faceDir ? 0.351 : -0.351;
    const fim = faceEsq ? -0.351 : faceDir ? 1 : 0.351;
    const px0 = cx + ini * rx;
    const px1 = cx + fim * rx;
    const pilastra = x - px0 < 3 || px1 - x < 2;
    const base = faceEsq ? 4.3 : faceDir ? 2.6 : 3.5;
    for (let y = yTopo; y <= yPe; y++) {
      const fy = y - yTopo;
      let v = base + (h(x >> 2, y >> 1, 720) - 0.5) * 0.5;
      if (pilastra) v += 0.6;
      else if (fy >= 2 && fy <= MURO - 2 && x - px0 >= 5 && px1 - x >= 4) {
        // o painel rebaixado: a borda de cima e a da esquerda na sombra, as de baixo e da direita com luz
        const dentro = fy > 2 && fy < MURO - 2 && x - px0 > 5 && px1 - x > 4;
        if (!dentro) v += fy === 2 || x - px0 === 5 ? -1.7 : 0.9;
        else {
          v -= 0.85;
          // a voluta lavrada no meio do painel
          const mx = (px0 + px1) / 2;
          const dxm = x + 0.5 - mx;
          const dym = fy - (MURO - 1) / 2;
          if (Math.abs(Math.hypot(Math.abs(dxm) - 3, dym) - 1.6) < 0.6 && Math.abs(dxm) < 6) v -= 1.5;
          else if (Math.abs(dym) < 0.6 && Math.abs(dxm) < 1.5) v -= 1.5;
          else if (Math.abs(Math.hypot(Math.abs(dxm) - 3, dym) - 1.6) < 1.3 && Math.abs(dxm) < 6 && dym < 0) v += 0.8;
        }
      }
      if (fy === 0) v += 1.2; // a quina da borda
      if (yPe - y <= 1) v -= 0.9; // o pé, na sombra
      if (yPe - y <= 2 && h(x, y, 721) > 0.8) {
        b.px(x, y, C.musgo[h(x, y, 722) > 0.5 ? 1 : 0]!);
        continue;
      }
      b.px(x, y, tonDe(ARENITO, v));
    }
  }
  // 2. o alto da borda, a parede de dentro e a água
  const plantas: [number, number, number][] = [
    [cx - 27, nivel + 6, 3.6],
    [cx + 27, nivel + 4, 3],
    [cx - 19, nivel + 13, 3],
    [cx + 23, nivel + 12, 3.4],
  ];
  for (let y = ry0 - ry - 1; y <= ry0 + ry + 1; y++) {
    for (let x = cx - rx; x <= cx + rx; x++) {
      const u = (x + 0.5 - cx) / rx;
      const vr = (y + 0.5 - ry0) / ry;
      const n = octo(u, vr);
      if (n > 1) continue;
      if (n > 0.8) {
        // a borda: lajes claras (as juntas nos cantos), a beira de fora mais escura na frente
        const ang = Math.atan2(vr, u);
        const junta = Math.abs(Math.sin(ang * 8)) < 0.07;
        let v = 5.2 - (u + vr) * 0.5 + (h(x >> 1, y, 723) - 0.5) * 0.5;
        if (n > 0.97 && vr > 0) v -= 1.4;
        if (n < 0.83) v -= 1.6; // a beira de dentro, na sombra
        b.px(x, y, junta ? tonDe(ARENITO, 2.4) : tonDe(ARENITO, v));
        continue;
      }
      const nw = octo(u, (y + 0.5 - nivel) / ry);
      if (nw > 0.79) {
        // a parede de dentro (o fundo da bacia, do lado de lá)
        b.px(x, y, tonDe(ARENITO, 1.6 + (h(x, y >> 1, 724) - 0.5) * 0.6));
        continue;
      }
      // a água: funda no fundo, clara na frente, as ondinhas e os brilhos
      const vw = (y + 0.5 - nivel) / ry;
      let v = 3.1 + vw * 1.8 + (Math.sin(x * 0.9 + y * 2.3) > 0.85 ? 1.3 : 0) + (h(x, y, 725) - 0.5) * 0.6;
      if (nw > 0.72) v -= 1.2;
      let c = tonDe(AGUA, v);
      if (h(x, y, 726) > 0.985) c = AGUA[7]!;
      for (const [px, py, r] of plantas) {
        const d = Math.hypot((x + 0.5 - px) / r, (y + 0.5 - py) / (r * 0.6));
        // a vitória-régia: o disco verde com o corte de um lado
        if (d < 1 && !(x > px && Math.abs(y + 0.5 - py) < 0.7)) c = d < 0.45 ? rgb('#7cb03c') : d < 0.8 ? rgb('#5a9030') : rgb('#3c6a22');
      }
      b.px(x, y, c);
    }
  }
  // os blocos dos cantos da borda (os oito vértices), um pouco acima dela
  for (const [u, v] of [[-0.351, -1], [0.351, -1], [-1, -0.351], [1, -0.351], [-1, 0.351], [1, 0.351], [-0.351, 1], [0.351, 1]] as const) {
    const x = Math.round(cx + u * (rx - 3.5));
    const y = Math.round(ry0 + v * (ry - 2.5));
    // o cubo de pedra que sobe acima da borda: o tampo claro e a face (mais escura do lado da sombra)
    b.ret(x - 3, y - 6, 7, 3, tonDe(ARENITO, 5.4));
    b.ret(x - 3, y - 6, 7, 1, ARENITO[6]!);
    b.ret(x - 3, y - 3, 7, 4, tonDe(ARENITO, u > 0.2 ? 2.8 : u < -0.2 ? 4.1 : 3.5));
    b.ret(x - 3, y - 3, 1, 4, tonDe(ARENITO, 4.6));
    b.ret(x + 3, y - 3, 1, 4, ARENITO[1]!);
  }

  // 3. o pé no meio da água, a bacia grande, a coluna de cima, a bacia pequena e o pináculo
  const yB1 = ry0 - 22;
  const yB2 = yB1 - 18;
  const coluna = (r: number, y0: number, y1: number, base = 4) => {
    for (let y = y0; y <= y1; y++) for (let x = -r; x <= r; x++) b.px(cx + x, y, tonDe(ARENITO, tomRedondo((x + 0.5) / (r + 0.5), base) + ((y + Math.floor(x * 0.3)) % 5 === 0 ? -0.4 : 0)));
  };
  // o pé: a base moldurada que sai da água, o fuste e o colarinho embaixo da bacia
  for (const [rr, y] of [[11, nivel + 1], [10, nivel], [8, nivel - 1]] as const) {
    for (let x = -rr; x <= rr; x++) b.px(cx + x, y, tonDe(ARENITO, tomRedondo(x / rr, y === nivel ? 4.8 : 3.4)));
  }
  // o balaústre: grosso embaixo, afinando para o colarinho
  for (let y = yB1 + 8; y <= nivel - 2; y++) {
    const f = (y - (yB1 + 8)) / Math.max(1, nivel - 2 - (yB1 + 8));
    const r = Math.round(4 + 4 * Math.sin(f * Math.PI * 0.85));
    for (let x = -r; x <= r; x++) b.px(cx + x, y, tonDe(ARENITO, tomRedondo((x + 0.5) / (r + 0.5), 4) + (y % 4 === 0 ? -0.5 : 0)));
  }
  coluna(7, yB1 + 7, yB1 + 9, 3.6);
  const bacia = (cy: number, R: number, ryB: number, fundo: number, s: number) => {
    // o bojo por baixo da borda (cilindro que afina)
    for (let x = -R; x <= R; x++) {
      const u = (x + 0.5) / (R + 0.5);
      const fr = Math.sqrt(Math.max(0, 1 - u * u));
      const y0 = Math.round(cy + fr * ryB);
      const y1 = Math.round(cy + fr * ryB + fundo * Math.pow(fr, 0.6));
      for (let y = y0; y <= y1; y++) b.px(cx + x, y, tonDe(ARENITO, tomRedondo(u, 4) - (y - y0) * 0.12 + (y === y0 ? 0.9 : 0) + (y === y0 + 2 || y === y0 + 4 ? -0.8 : 0)));
    }
    // a borda (o anel claro) e a água dentro
    for (let y = Math.floor(cy - ryB); y <= cy + ryB; y++) {
      for (let x = -R; x <= R; x++) {
        const d = ((x + 0.5) / (R + 0.5)) ** 2 + ((y + 0.5 - cy) / ryB) ** 2;
        if (d > 1) continue;
        const di = ((x + 0.5) / (R - 1.5)) ** 2 + ((y + 0.5 - cy) / (ryB - 1.4)) ** 2;
        if (di > 1) b.px(cx + x, y, tonDe(ARENITO, 5.4 - (x / R) * 1.2 - (y > cy ? 0.6 : 0)));
        else b.px(cx + x, y, tonDe(AGUA, 4.6 + ((y + 0.5 - cy) / ryB) * 1.2 + (h(x, y, s) > 0.9 ? 1.6 : 0) - (di > 0.75 && y < cy ? 1.4 : 0)));
      }
    }
  };
  bacia(yB1, 24, 7.5, 7, 727);
  coluna(3, yB2 + 4, yB1 - 1);
  coluna(4, yB2 + 4, yB2 + 6, 3.6);
  bacia(yB2, 11, 3.6, 4, 728);
  coluna(2, yB2 - 6, yB2 - 1, 4.2);
  b.elipse(cx, yB2 - 7, 3, 2.4, ARENITO[5]!);
  b.px(cx - 1, yB2 - 8, ARENITO[6]!);
  b.contorno(C.tinta);

  // 4. a água caindo (sem contorno): as cortinas da bacia pequena na grande e da grande na de baixo, e o jato
  const cortinas: Cortina[] = [];
  const cair = (x: number, y0: number, y1: number, a: number, sai: number) => {
    cortinas.push([x, y0, y1, sai]);
    for (let y = y0; y <= y1; y++) {
      const k = (y - y0) / Math.max(1, y1 - y0);
      const xx = Math.round(x + sai * Math.sqrt(k) * 2);
      b.px(xx, y, AGUA[7]!, a);
      b.px(xx - sai, y, h(xx, y, 729) > 0.5 ? AGUA[7]! : AGUA[6]!, a * 0.8);
      if (h(xx, y, 730) > 0.6) b.px(xx + sai, y, AGUA[5]!, a * 0.5);
    }
  };
  const quedas: [number, number, number][] = [];
  for (const dx of [-8, -3, 3, 8]) {
    const y0 = Math.round(yB2 + Math.sqrt(1 - (dx / 11) ** 2) * 3.6 + 4);
    cair(cx + dx, y0, yB1 - 1 + Math.round(Math.sqrt(1 - (dx / 24) ** 2) * 2), 0.85, Math.sign(dx));
  }
  for (const dx of [-21, -13, -5, 5, 13, 21]) {
    const fr = Math.sqrt(1 - (dx / 24) ** 2);
    const y0 = Math.round(yB1 + fr * 7.5 + 7 * Math.pow(fr, 0.6));
    const y1 = nivel + 6 + Math.round(fr * 4);
    cair(cx + dx, y0, y1, 0.9, Math.sign(dx));
    quedas.push([cx + dx + Math.sign(dx) * 2, y1, y1 - y0]);
    // a espuma onde cai
    for (const [ex, ey] of [[-1, 0], [1, 0], [0, 1], [-2, 1], [2, 1]] as const) b.px(cx + dx + Math.sign(dx) * 2 + ex, y1 + ey, AGUA[7]!, 0.7);
  }
  // o jato: sobe do pináculo e abre em coroa
  for (let y = yB2 - 20; y < yB2 - 8; y++) b.px(cx, y, AGUA[7]!, 0.95);
  for (let k = 0; k < 9; k++) {
    for (const s of [-1, 1]) b.px(cx + s * Math.round(1 + k * 0.7), yB2 - 20 + Math.round(k * k * 0.12), AGUA[6]!, 0.85);
  }

  const X = o.x * T + (o.w * T) / 2 - cx;
  const Y = (o.y + o.h) * T - H;
  p.chao.sombra(o.x * T + (o.w * T) / 2 + 8, (o.y + o.h) * T - 12, rx + 4, ry - 6, 0.28);
  por(p, b, X, Y, (o.y + o.h) * T - 1, null);
  const ox = X + cx;
  const espelhos: [number, number][] = [];
  for (let k = 0; k < 14; k++) {
    const a = h(k, 1, 731) * Math.PI * 2;
    const r = 0.35 + h(k, 2, 731) * 0.5;
    espelhos.push([Math.round(Math.cos(a) * r * 20), Math.round(yB1 + Math.sin(a) * r * 5.5)]);
  }
  // (A2-8) as medidas do desenho passam para x da cena: antes, as gotas e os anéis iam para o x do desenho, fora da vista
  p.sprites[p.sprites.length - 1]!.anim = aguaQueCai(
    ox,
    Y,
    {
      cortinas: cortinas.map(([x, ya, yb, sai]): Cortina => [X + x, ya, yb, sai]),
      quedas: quedas.map(([x, yb, alto]): [number, number, number] => [X + x, yb, alto]),
      jato: [yB2 - 20, yB2 - 8],
      espelhos,
    },
    p.noite,
  );
}

/** Uma cortina de água: o x de cima, o y de cima e o de baixo, e o lado para onde sai (−1, 1). */
type Cortina = [number, number, number, number];

/**
 * A água do chafariz andando (FB-0011; refeita na A2-8, pedido do Alcy: "a animação está praticamente
 * inexistente"): em cada uma das 10 cortinas, os pulsos de água descendo (com o rastro) e os brilhos que correm; os
 * respingos pulando e os dois anéis abrindo onde a água cai; o jato com os pulsos subindo e a coroa de gotas caindo em
 * arco dos dois lados; e as cintilas na água da bacia. Em pixels de arte da cena: `cx` é o eixo e os x de `agua` já
 * são da cena; os y de `agua` são do desenho, que começa em `y0`.
 */
function aguaQueCai(
  cx: number,
  y0: number,
  agua: { cortinas: readonly Cortina[]; quedas: readonly [number, number, number][]; jato: readonly [number, number]; espelhos: readonly [number, number][] },
  noite: boolean,
): Animacao {
  const branca = cssDe(noite ? [190, 214, 245] : [255, 255, 255]);
  const clara = cssDe(noite ? [150, 182, 230] : AGUA[7]!);
  const media = cssDe(noite ? [92, 124, 190] : AGUA[6]!);
  const ponto = (c: CanvasRenderingContext2D, x: number, y: number, w = 1, hh = 1) => c.fillRect(Math.round(x), Math.round(y), w, hh);
  return (c, t) => {
    // as cortinas: 3 pulsos descendo (2 px e o rastro) e os brilhos que correm por ela
    for (const [i, [x, ya, yb, sai]] of agua.cortinas.entries()) {
      const alto = Math.max(1, yb - ya);
      const xDe = (k: number) => x + sai * Math.sqrt(k) * 2;
      for (let g = 0; g < 3; g++) {
        const f = (t * 1.7 + g / 3 + i * 0.37) % 1;
        c.fillStyle = branca;
        c.globalAlpha = 0.95;
        ponto(c, xDe(f), y0 + ya + f * alto, 1, 2);
        c.fillStyle = media;
        c.globalAlpha = 0.7;
        ponto(c, xDe(Math.max(0, f - 0.12)), y0 + ya + Math.max(0, f - 0.12) * alto);
      }
      c.fillStyle = clara;
      c.globalAlpha = 0.65;
      const passo = Math.floor(t * 14);
      for (let y = ya; y <= yb; y++) if ((y * 7 + passo + i * 3) % 5 === 0) ponto(c, xDe((y - ya) / alto) - sai, y0 + y);
    }
    // onde cai: os respingos pulando e os dois anéis
    for (const [i, [x, yb]] of agua.quedas.entries()) {
      const lado = Math.sign(x - cx) || 1;
      c.fillStyle = branca;
      for (let g = 0; g < 2; g++) {
        const f = (t * 2.2 + i * 0.31 + g * 0.5) % 1;
        c.globalAlpha = 1 - f * 0.6;
        ponto(c, x + lado * (1 + f * 3) + (g ? -2 : 0), y0 + yb - 4 * f * (1 - f) * 4);
      }
      c.fillStyle = media;
      for (let g = 0; g < 2; g++) {
        const f = (t * 0.9 + i * 0.29 + g * 0.5) % 1;
        const r = 1.5 + f * 6;
        c.globalAlpha = (1 - f) * 0.85;
        for (let k = 0; k < 14; k++) {
          const a = (k / 14) * Math.PI * 2;
          ponto(c, x + Math.cos(a) * r, y0 + yb + 1 + Math.sin(a) * r * 0.45);
        }
      }
    }
    // o jato: os pulsos subindo e a coroa de gotas caindo em arco
    const [topo, pe] = agua.jato;
    c.fillStyle = branca;
    for (let g = 0; g < 3; g++) {
      const f = (t * 2 + g / 3) % 1;
      c.globalAlpha = 0.95;
      ponto(c, cx, y0 + pe - f * (pe - topo), 1, 2);
    }
    for (const lado of [-1, 1]) {
      for (let g = 0; g < 4; g++) {
        const f = (t * 1.3 + g / 4 + (lado > 0 ? 0.12 : 0)) % 1;
        c.fillStyle = f < 0.5 ? branca : clara;
        c.globalAlpha = 1 - f * 0.5;
        ponto(c, cx + lado * (1 + f * 8), y0 + topo - 3 * f + 13 * f * f);
      }
    }
    // as cintilas na bacia grande
    c.fillStyle = branca;
    for (const [k, [dx, y]] of agua.espelhos.entries()) {
      const f = (t * 0.8 + k * 0.173) % 1;
      if (f > 0.3) continue;
      c.globalAlpha = 1 - f * 3;
      ponto(c, cx + dx, y0 + y, f < 0.15 ? 2 : 1, 1);
    }
    c.globalAlpha = 1;
  };
}

// ---------------------------------------------------------------------------------------------------------------
// O lampião
// ---------------------------------------------------------------------------------------------------------------

export function lampiao(p: Pincel, o: Objeto): void {
  const W = 19;
  const H = 66;
  const b = novo(p, W, H);
  const cx = 9;
  const yb = H - 2;
  const ferro = (x: number, y: number, w: number, hh: number, v: number) => {
    for (let yy = y; yy < y + hh; yy++) for (let xx = x; xx < x + w; xx++) b.px(xx, yy, tonDe(FERRO, v + (xx === x ? 1.3 : xx === x + w - 1 ? -0.8 : 0) + (yy === y ? 0.9 : 0)));
  };
  // a base em degraus, o sino e o colarinho
  ferro(cx - 6, yb - 2, 13, 3, 2);
  ferro(cx - 5, yb - 5, 11, 3, 2.3);
  ferro(cx - 4, yb - 7, 9, 2, 2.6);
  ferro(cx - 3, yb - 11, 7, 4, 2.4);
  ferro(cx - 2, yb - 14, 5, 3, 2.6);
  // o fuste com os anéis
  ferro(cx - 1, 22, 3, yb - 36, 2.2);
  for (const y of [yb - 26, 34]) ferro(cx - 2, y, 5, 2, 2.9);
  // o suporte da lanterna (a taça de ferro)
  ferro(cx - 4, 20, 9, 2, 2.6);
  ferro(cx - 2, 18, 5, 2, 3);
  // a lanterna: o vidro âmbar no caixilho (aceso de dia também, como na referência), a chama no meio
  const vidro = p.noite ? VIDRO_NOITE : VIDRO_DIA;
  // à noite (FB-0040) a lanterna é a coisa mais clara da praça: o vidro clareia para o meio quase branco, e o
  // caixilho, a aba do chapéu e o colarinho pegam a luz de dentro (cor quente, sem o luar)
  const aceso = (c: RGB, f: number) => mistura(c, C.luzQuente, f);
  for (let y = 6; y <= 18; y++) {
    const r = y < 8 ? 5 : y > 16 ? 5 : 6;
    for (let x = -r; x <= r; x++) {
      const caixilho = Math.abs(x) === r || x === 0 || y === 6 || y === 18;
      if (caixilho) {
        if (p.noite) b.px(cx + x, y, aceso(FERRO[x < 0 ? 3 : 1]!, x === 0 ? 0.55 : 0.32), 1, true);
        else b.px(cx + x, y, tonDe(FERRO, x < 0 ? 3.2 : 1.6));
        continue;
      }
      const meio = Math.hypot(x * 0.75, (y - 12) * 0.6);
      const v = (p.noite ? 4.9 - meio * 0.5 : 4 - meio * 0.42) - (x > 0 ? 0.45 : 0) + (x === -r + 1 ? 0.7 : 0);
      b.px(cx + x, y, tonDe(vidro, v), 1, p.noite);
    }
  }
  for (const [x, y] of [[-1, 11], [1, 12], [-1, 12], [1, 11]] as const) b.px(cx + x, y, vidro[4]!, 1, p.noite);
  if (p.noite) for (const [x, y] of [[-1, 10], [1, 10], [-2, 12], [2, 12], [-1, 13], [1, 13]] as const) b.px(cx + x, y, vidro[4]!, 1, true);
  // os frisos de latão
  b.ret(cx - 5, 18, 11, 1, OURO[1]!);
  b.ret(cx - 5, 6, 11, 1, OURO[2]!);
  b.px(cx - 5, 6, OURO[3]!);
  // o chapéu em cúpula com a aba, o pináculo e a bolinha
  ferro(cx - 7, 5, 15, 1, 2.4);
  ferro(cx - 6, 4, 13, 1, 2.8);
  ferro(cx - 5, 3, 11, 1, 3.1);
  ferro(cx - 3, 2, 7, 1, 3.3);
  ferro(cx - 1, 1, 3, 1, 3.5);
  b.px(cx, 0, FERRO[5]!);
  if (p.noite) {
    // a luz de dentro na aba do chapéu (por baixo), no colarinho e no alto do fuste
    for (let x = -6; x <= 6; x++) b.px(cx + x, 5, aceso(FERRO[2]!, 0.5 - Math.abs(x) * 0.05), 1, true);
    for (let x = -4; x <= 4; x++) b.px(cx + x, 19, aceso(FERRO[3]!, 0.4), 1, true);
    for (let y = 20; y < 26; y++) b.px(cx - 1, y, aceso(FERRO[3]!, 0.3 - (y - 20) * 0.05), 1, true);
  }
  const X = o.x * T + 8 - cx;
  const Y = o.y * T + T - 1 - yb;
  // à noite a lanterna brilha no ar (FB-0014, FB-0040): o halo quente somado por cima dela e do que está em volta,
  // respirando de leve como a chama (`fogo.ts`)
  if (p.noite) acender(b, cx, 12, 'luz', 0, 0, 0.75, 26);
  por(p, b, X, Y, o.y * T + T - 1);
  p.chao.sombra(o.x * T + 13, o.y * T + T - 3, 8, 2.4, 0.3);
  p.chao.brilho(o.x * T + 8, o.y * T + T - 4, 52, C.luzQuente, 0.55);
}

// ---------------------------------------------------------------------------------------------------------------
// O banco
// ---------------------------------------------------------------------------------------------------------------

/** A cabeceira de ferro com a voluta do braço, vista de frente (x = o meio dela). */
function cabeceira(b: Buf, x: number, yTopo: number, yPe: number): void {
  for (let y = yTopo; y <= yPe; y++) b.px(x, y, FERRO[2]!);
  // a voluta do braço (um caracol de 3 × 3) e o pé que se abre
  for (const [dx, dy, v] of [[-1, 0, 3], [0, -1, 4], [1, -1, 3], [2, 0, 2], [1, 1, 2], [-1, 1, 2]] as const) b.px(x + dx, yTopo + 4 + dy, FERRO[v]!);
  b.px(x - 1, yPe, FERRO[3]!);
  b.px(x + 1, yPe, FERRO[1]!);
}

export function bancoDaPraca(p: Pincel, o: Objeto): void {
  if (o.h > o.w) return bancoDeLado(p, o);
  const W = 34;
  const H = 26;
  const b = novo(p, W, H);
  const yb = H - 2;
  // o encosto: duas tábuas entre os montantes de ferro
  for (const [y, v] of [[2, 3.6], [6, 3.2]] as const) {
    b.ret(3, y, W - 6, 3, tonDe(MADEIRA, v));
    b.ret(3, y, W - 6, 1, tonDe(MADEIRA, v + 1));
    b.ret(3, y + 2, W - 6, 1, tonDe(MADEIRA, v - 1.2));
  }
  for (const x of [5, 16, W - 7]) b.ret(x, 9, 2, 3, FERRO[2]!);
  // o assento: três tábuas vistas de cima (a da frente mais clara), as frestas escuras
  for (const [k, v] of [[0, 3.4], [1, 3.9], [2, 4.4]] as const) {
    const y = 12 + k * 3;
    b.ret(2, y, W - 4, 2, tonDe(MADEIRA, v));
    b.ret(2, y, 2, 2, tonDe(MADEIRA, v + 0.8));
    b.ret(2, y + 2, W - 4, 1, MADEIRA[1]!);
  }
  b.ret(2, 20, W - 4, 1, MADEIRA[2]!);
  // as cabeceiras de ferro nas pontas (do encosto ao chão)
  cabeceira(b, 2, 1, yb);
  cabeceira(b, W - 3, 1, yb);
  // as pernas de trás, na sombra do assento
  b.ret(5, 21, 1, yb - 21, FERRO[1]!);
  b.ret(W - 6, 21, 1, yb - 21, FERRO[1]!);
  p.chao.sombra(o.x * T + 18, o.y * T + T - 3, 17, 3.4, 0.3);
  // o banco cabe no próprio ladrilho (FB-0004): o encosto não invade o de cima
  por(p, b, o.x * T - 1, o.y * T + T + 1 - H, o.y * T + T - 1);
}

/** O banco de lado (1 × 2), virado para o eixo da praça: o encosto do lado de fora. */
function bancoDeLado(p: Pincel, o: Objeto): void {
  const W = 20;
  const H = 42;
  const b = novo(p, W, H);
  const viradoAoLeste = o.x * T + 8 < 32.5 * T;
  // desenhado virado ao leste (encosto à esquerda); para o oeste, espelhado no fim
  const yb = H - 2;
  // o encosto: as tábuas em pé do lado de fora (a face de cima clara, a de dentro na sombra)
  for (let y = 4; y <= 31; y++) {
    b.px(2, y, tonDe(MADEIRA, 3.6));
    b.px(3, y, tonDe(MADEIRA, 4.4));
    b.px(4, y, tonDe(MADEIRA, 2.6));
    b.px(5, y, tonDe(MADEIRA, 1.4));
  }
  // o assento: as tábuas compridas vistas de cima, as frestas
  for (const [x, v] of [[7, 4.2], [10, 3.8], [13, 3.3]] as const) {
    b.ret(x, 8, 2, 25, tonDe(MADEIRA, v));
    b.ret(x, 8, 2, 1, tonDe(MADEIRA, v + 1));
    b.ret(x + 2, 8, 1, 25, MADEIRA[1]!);
  }
  b.ret(7, 33, 9, 1, MADEIRA[2]!);
  // as cabeceiras de ferro: o braço em cima e embaixo (com a voluta), os pés na frente
  for (const y of [6, 32]) {
    b.ret(2, y, 15, 2, FERRO[2]!);
    b.ret(2, y, 15, 1, FERRO[3]!);
    b.px(16, y + 2, FERRO[3]!);
    b.px(17, y + 1, FERRO[2]!);
  }
  b.ret(3, 34, 1, yb - 34, FERRO[2]!);
  b.ret(15, 34, 1, yb - 34, FERRO[2]!);
  b.px(3, yb, FERRO[3]!);
  b.px(15, yb, FERRO[1]!);
  let fim = b;
  if (!viradoAoLeste) {
    fim = novo(p, W, H);
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        const i = (y * W + x) * 4;
        if (b.d[i + 3]! > 0) {
          const j = (y * W + (W - 1 - x)) * 4;
          fim.d.set(b.d.subarray(i, i + 4), j);
        }
      }
    }
  }
  p.chao.sombra(o.x * T + 10, (o.y + 2) * T - 8, 9, 13, 0.28);
  por(p, fim, o.x * T + 8 - W / 2, (o.y + 2) * T + 1 - H, (o.y + 2) * T - 1);
}

// ---------------------------------------------------------------------------------------------------------------
// A urna florida, o mastro e a jardineira
// ---------------------------------------------------------------------------------------------------------------

/** O pedestal quadrado de pedra clara (o tampo, a face com o painel e a moldura do pé). */
function pedestal(b: Buf, x0: number, x1: number, yTopo: number, yPe: number): void {
  for (let y = yTopo; y <= yPe; y++) {
    for (let x = x0; x <= x1; x++) {
      const fy = y - yTopo;
      let v = fy < 2 ? 5.6 - fy * 0.6 : 3.6 - (x - x0 > x1 - x ? 0.5 : 0);
      if (x === x0 && fy >= 2) v += 0.9;
      if (x === x1) v -= 0.9;
      if (fy >= 2 && y < yPe - 1 && (y === yTopo + 3 || x === x0 + 2 || x === x1 - 2) && x >= x0 + 2 && x <= x1 - 2 && y >= yTopo + 3) v -= 0.8;
      if (y >= yPe - 1) v = y === yPe ? 2.6 : 4.4;
      b.px(x, y, tonDe(ARENITO, v + (h(x, y, 740) - 0.5) * 0.4));
    }
  }
  b.ret(x0 - 1, yPe - 1, 1, 2, ARENITO[3]!);
  b.ret(x1 + 1, yPe - 1, 1, 2, ARENITO[2]!);
}

export function floreira(p: Pincel, o: Objeto): void {
  const W = 24;
  const H = 40;
  const b = novo(p, W, H);
  const cx = 12;
  const yb = H - 2;
  pedestal(b, cx - 6, cx + 6, yb - 8, yb);
  // o pé
  for (let y = yb - 12; y < yb - 8; y++) {
    const r = y === yb - 9 ? 4 : 2.5;
    for (let x = -Math.ceil(r); x <= Math.ceil(r); x++) b.px(cx + x, y, tonDe(ARENITO, tomRedondo(x / (r + 0.5), 4.2)));
  }
  // a taça canelada (larga em cima, afinando para o pé)
  const yT = yb - 24;
  for (let y = yT; y < yb - 12; y++) {
    const f = (y - yT) / (yb - 12 - yT);
    const r = 8.5 - 5 * Math.pow(f, 1.4);
    for (let x = -Math.ceil(r); x <= Math.ceil(r); x++) {
      const u = (x + 0.5) / (r + 0.5);
      if (Math.abs(u) > 1.05) continue;
      const canelura = f > 0.25 && (x + 20) % 3 === 0;
      b.px(cx + x, y, tonDe(ARENITO, tomRedondo(u, 4.4) - (canelura ? 0.8 : 0) - f * 0.4));
    }
  }
  // a borda da taça
  for (let x = -10; x <= 10; x++) {
    b.px(cx + x, yT - 1, tonDe(ARENITO, 5.6 - x * 0.08));
    b.px(cx + x, yT, tonDe(ARENITO, tomRedondo(x / 10.5, 4.6)));
    b.px(cx + x, yT + 1, tonDe(ARENITO, 2.4));
  }
  // as flores
  moita(b, cx, yT - 6, 11, 8, o.x * 7 + o.y * 13);
  p.chao.sombra(o.x * T + 11, o.y * T + T - 3, 8, 2.6, 0.3);
  por(p, b, o.x * T + 8 - cx, o.y * T + T + 1 - H, o.y * T + T - 1);
}

export function mastro(p: Pincel, o: Objeto): void {
  const W = 34;
  const H = 74;
  const b = novo(p, W, H);
  const paraDireita = o.x * T + 8 < 32.5 * T;
  const cx = paraDireita ? 8 : W - 9;
  const yb = H - 2;
  pedestal(b, cx - 6, cx + 6, yb - 9, yb);
  // a coluna de pedra clara, com os anéis dourados
  for (let y = 12; y < yb - 9; y++) {
    for (let x = -2; x <= 2; x++) b.px(cx + x, y, tonDe(CALCARIO, 5.4 - x * 0.75 + (x === -2 ? -0.6 : 0)));
  }
  for (const y of [yb - 12, 14, 34]) {
    for (let x = -3; x <= 3; x++) {
      b.px(cx + x, y, OURO[x < 0 ? 4 : x === 0 ? 3 : 2]!);
      b.px(cx + x, y + 1, OURO[x < 0 ? 2 : 1]!);
    }
  }
  // o pináculo: a bola dourada e a ponta
  b.elipse(cx, 8, 3, 3, OURO[2]!);
  b.elipse(cx - 0.6, 7.4, 2, 2, OURO[3]!);
  b.px(cx - 1, 6, OURO[4]!);
  b.ret(cx, 2, 1, 3, OURO[3]!);
  b.px(cx, 1, OURO[4]!);
  b.ret(cx - 1, 11, 3, 1, OURO[1]!);
  // o braço dourado e o estandarte (o do castelo), pendurado para o lado do eixo
  const bw = 13;
  const bx = paraDireita ? cx + 6 : cx - 6 - bw;
  b.ret(paraDireita ? cx + 2 : bx - 2, 17, bw + 6, 1, OURO[3]!);
  b.ret(paraDireita ? cx + 2 : bx - 2, 18, bw + 6, 1, OURO[1]!);
  b.elipse(paraDireita ? bx + bw + 3 : bx - 3, 17.5, 1.6, 1.6, OURO[3]!);
  estandarte(b, bx, 17, bw, 34);
  p.chao.sombra(o.x * T + 12, o.y * T + T - 3, 9, 2.6, 0.3);
  por(p, b, o.x * T + 8 - cx, o.y * T + T + 1 - H, o.y * T + T - 1);
}

/** Uma bola de buxo podada: a esfera de folhinhas com a luz em cima à esquerda. */
export function buxo(b: Buf, cx: number, cy: number, r: number, s: number): void {
  for (let y = Math.floor(cy - r - 1); y <= cy + r + 1; y++) {
    for (let x = Math.floor(cx - r - 1); x <= cx + r + 1; x++) {
      const dx = (x + 0.5 - cx) / r;
      const dy = (y + 0.5 - cy) / r;
      const d = dx * dx + dy * dy;
      if (d > 1 + (h(x, y, s) > 0.6 ? 0.12 : -0.05)) continue;
      // as folhinhas: pontos claros e escuros soltos sobre a luz da esfera
      const f = h(x, y, s + 1);
      let v = 3.1 - (dx + dy) * 1.3 - (d > 0.75 ? 0.7 : 0) + (f > 0.8 ? 0.9 : f < 0.18 ? -0.9 : 0);
      if (dx < -0.2 && dy < -0.2 && f > 0.55) v += 0.6;
      b.px(x, y, tonDe(BUXO, v));
    }
  }
}

export function jardineira(p: Pincel, o: Objeto): void {
  const W = o.w * T + 2;
  const H = 34;
  const b = novo(p, W, H);
  const yb = H - 2;
  const yTopo = yb - 12;
  // a caixa de pedra: o tampo claro, a face em blocos, a moldura do pé
  for (let y = yTopo; y <= yb; y++) {
    for (let x = 0; x < W; x++) {
      const fy = y - yTopo;
      let v: number;
      if (fy < 2) v = 5.6 - fy * 0.7;
      else if (y >= yb - 1) v = y === yb ? 2.4 : 4.2;
      else {
        const fiada = fy < 7 ? 0 : 1;
        const bx = Math.floor((x + fiada * 6) / 12);
        const junta = (x + fiada * 6) % 12 === 0 || fy === 7;
        v = junta ? 2 : 3.7 + (h(bx, fiada, 741) - 0.5) * 0.8 + (fy === 2 || fy === 8 ? 0.6 : 0);
      }
      if (x === 0) v += 0.7;
      if (x === W - 1) v -= 1;
      b.px(x, y, tonDe(ARENITO, v + (h(x, y, 742) - 0.5) * 0.3));
    }
  }
  // a terra e as flores na beirada da frente
  b.ret(2, yTopo - 1, W - 4, 2, C.soloCanteiro[0]!);
  // as três bolas de buxo
  const n = o.w;
  for (let k = 0; k < n; k++) buxo(b, (k + 0.5) * T + 1, yTopo - 8, 7.5, o.x * 17 + k * 5);
  for (let k = 0; k < W / 3; k++) {
    const x = 2 + Math.floor(h(k, o.x, 743) * (W - 4));
    const y = yTopo - 1 + Math.floor(h(k, o.x, 744) * 2);
    const cor = FLORES[Math.floor(h(k, o.x, 745) * FLORES.length)]!;
    b.px(x, y, cor);
    b.px(x, y - 1, C.folha[1]![3]!);
  }
  p.chao.sombra(o.x * T + W / 2 + 4, o.y * T + T - 3, W / 2 + 1, 3, 0.28);
  por(p, b, o.x * T - 1, o.y * T + T + 1 - H, o.y * T + T - 1);
}
