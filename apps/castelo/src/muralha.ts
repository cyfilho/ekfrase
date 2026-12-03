// SPDX-License-Identifier: MPL-2.0

/**
 * A MURALHA DOS TERRENOS e o PORTÃO (A2-6), desenhados lado a lado com a referência do Alcy `portao-e-muralha.png`
 * (o lugar no mapa por `terrenos.png`; só inspiração, fora do Git). Arenito como o castelo (`C.arenito` e as peças
 * de `castelo-fora.ts`), luz de cima à esquerda.
 * - O chão (`chao.ts`, `muralha()`) pinta a face (3 ladrilhos ao sul, 2 ao norte), o adarve e as ameias; aqui
 *   `enfeitarMuralha` põe por cima da face os estandartes, as lanternas, a hera e as moitas ao pé.
 * - `portal`: a casa de guarda (mais alta que a muralha, com ameias e mísulas, o arco de aduelas, a grade levadiça
 *   erguida e as lanternas; sem porta de madeira, só a grade de ferro) entre as duas torres redondas (coroa de
 *   ameias, cone de telha, bandeirola, janela acesa, estandarte com a flor-de-lis, hera). Um desenho só: o vão é
 *   transparente, e por ele se vê a passagem (o chão `o`) e quem passa nela.
 * - `torreao`: as torres dos cantos, do mesmo jeito, menores e sem estandarte.
 * As medidas são em pixels de arte; `a` = a altura acima do chão da face da muralha.
 */
import { C, tonDe } from './cores';
import { T } from './chao';
import { PEDRA, TELHA, VERDE_AZUL, bandeirola, cilindro, cinta, coroa, cone, estandarte, hera, janela, lanterna, moita, pedraPlana, seteira } from './castelo-fora';
import type { Cena, Objeto } from './mundo';
import type { Pincel } from './objetos';
import { Buf, h, rgb, type RGB } from './pixels';

function novo(p: Pincel, w: number, hh: number): Buf {
  return new Buf(w, hh, p.noite, p.luar);
}

/** As medidas do portão (a casa de guarda e as torres), em pixels de arte acima do chão. */
const PORTAO = {
  /** A casa de guarda: metade da largura (à esquerda; à direita, +1), o alto das ameias. */
  casa: 51,
  topo: 85,
  /** O arco: onde começa a curvar, o raio do vão (3 ladrilhos de largura) e as aduelas. */
  mola: 34,
  raio: 24,
  aro: 7,
  /** As torres: a distância do meio, o raio do corpo, o alto da coroa, o cone e o mastro. */
  torre: { dx: 64, r: 16, alto: 94, telhado: 24, mastro: 13 },
} as const;

interface TorreRedonda {
  r: number;
  alto: number;
  telhado: number;
  mastro: number;
  estandarte: boolean;
  s: number;
}

/**
 * Uma torre redonda da muralha: o plinto mais largo com a cinta, o corpo de fiadas que curvam, a hera que sobe do pé,
 * a janela gótica acesa (ou a seteira), o estandarte, o cone de telha que nasce de dentro da coroa de ameias e a
 * bandeirola verde-azulada. `G` = a linha do chão no desenho (o plinto desce 5 px à frente dela).
 */
function torreRedonda(b: Buf, x: number, G: number, t: TorreRedonda): void {
  const Y = (a: number) => G - a;
  const { r, alto, s } = t;
  cilindro(b, x, r + 2, Y(11), G + 3, { fila: 6, larg: 10, luz: 3.3, s: s + 1 });
  cinta(b, x, r + 2, Y(13));
  cilindro(b, x, r, Y(alto - 16), Y(11), { s });
  hera(b, x - r + 3, Y(alto - 34), G + 2, s + 5, true);
  hera(b, x + r - 4, Y(Math.round(alto * 0.45)), G + 2, s + 6, true);
  if (t.estandarte) {
    janela(b, x - 3, Y(alto - 22) + 2, 7, 13);
    estandarte(b, x - 5, Y(56) + 2, 10, 30);
  } else {
    janela(b, x - 2, Y(alto - 24) + 2, 5, 10);
    seteira(b, x - 1, Y(Math.round(alto * 0.45)) + 2, 2, 7);
  }
  cone(b, x, r + 2, Y(alto - 3), t.telhado + 3, TELHA, s + 2);
  coroa(b, x, r + 4, Y(alto));
  bandeirola(b, x, Y(alto + t.telhado + t.mastro), Y(alto + t.telhado), VERDE_AZUL, 10);
}

/**
 * O que se vê no vão do arco: a grade levadiça erguida no alto (com o escuro da abóbada atrás), ou nada. Sem as folhas
 * de madeira (pedido do Alcy, A2-6c: só a grade de ferro).
 */
function noVao(dx: number, a: number): RGB | null {
  const { raio } = PORTAO;
  const gx = (((Math.floor(dx + raio) - 2) % 5) + 5) % 5;
  if (a >= 45) {
    if (gx === 0) return C.ferro[3]!;
    if (gx === 1) return C.ferro[1]!;
    if ((a - 45) % 5 === 0) return C.ferro[2]!;
    return rgb('#1e150e');
  }
  if (a >= 42 && gx <= 1) return a === 42 ? C.ferro[0]! : C.ferro[2]!;
  return null;
}

/**
 * O portão: a casa de guarda com o arco (3 ladrilhos de vão) e as duas torres redondas na frente dela, um desenho só.
 * `o.x`/`o.w` = os ladrilhos que ele ocupa; o chão da face é o pé da fileira `o.y + 3` (a muralha do sul tem 4 de
 * espessura: o adarve e 3 de face). Fica por cima de quem passa embaixo; pelo vão se vê a passagem.
 */
export function portal(p: Pincel, o: Objeto): void {
  const W = o.w * T;
  const tt = PORTAO.torre;
  const G = tt.alto + tt.telhado + tt.mastro + 4;
  const b = novo(p, W, G + 8);
  const cx = W / 2;
  const { casa, topo, mola, raio, aro } = PORTAO;
  const x0 = Math.round(cx - casa);
  const x1 = Math.round(cx + casa + 1);
  const s = 760;
  for (let y = G - topo; y < G; y++) {
    const a = G - y;
    for (let x = x0; x < x1; x++) {
      const dx = x + 0.5 - cx;
      let c: RGB | null;
      if (a > topo - 7) {
        // as ameias: merlões de 7 e vãos de 5 (no vão aparece o que está atrás)
        const k = (x - x0) % 12;
        if (k >= 7) continue;
        c = a === topo ? PEDRA[6]! : a === topo - 1 ? PEDRA[5]! : k === 0 ? PEDRA[5]! : k === 6 ? PEDRA[2]! : pedraPlana(x, y, 4.3, s);
      } else if (a > topo - 11) {
        c = a === topo - 7 ? PEDRA[5]! : pedraPlana(x, y, 4.4, s + 1);
      } else if (a > topo - 15) {
        // a cornija debaixo do parapeito: a fiada que sai da parede, clara em cima, com a sombra embaixo
        const yy = topo - 11 - a;
        c = yy === 0 ? PEDRA[6]! : yy === 1 ? PEDRA[5]! : yy === 2 ? PEDRA[3]! : PEDRA[1]!;
      } else {
        const acima = a > mola;
        const dist = acima ? Math.hypot(dx, a - mola) : Math.abs(dx);
        if (dist < raio) {
          c = noVao(dx, a);
          if (!c) continue;
        } else if (dist < raio + aro) {
          if (acima) {
            // as aduelas, com a chave no alto
            const fi = (Math.atan2(a - mola, dx) / Math.PI) * 13;
            const i = Math.floor(fi);
            let v = (i % 2 ? 4.7 : 5.3) + (h(i, 3, 771) - 0.5) * 0.5 - (dx > 0 ? 0.5 : 0);
            if (i === 6) v += 0.6;
            if (dist > raio + aro - 1.2) v -= 1;
            c = fi - i < 0.1 || dist < raio + 0.8 ? PEDRA[1]! : tonDe(PEDRA, v);
          } else {
            // as ombreiras: blocos altos, em fiadas de 6
            const v = 5 - (dx > 0 ? 0.6 : 0) + (h(Math.floor(a / 6), dx > 0 ? 1 : 0, 772) - 0.5) * 0.6;
            c = a % 6 === 0 || dist < raio + 0.8 ? PEDRA[1]! : tonDe(PEDRA, v);
          }
        } else if (a <= 4) {
          c = a === 4 ? PEDRA[5]! : tonDe(PEDRA, 2.6 + (h(x >> 3, a, 773) - 0.5) * 0.6);
        } else {
          c = pedraPlana(x, y, 4.1 - Math.max(0, 14 - a) * 0.05 - (dx > casa - 6 ? 0.5 : 0), s + 2);
        }
      }
      b.px(x, y, c);
    }
  }
  // a hera da casa de guarda (sobe nas quinas do arco e pende do parapeito)
  hera(b, Math.round(cx - raio - aro - 4), G - 46, G - 1, s + 3, true);
  hera(b, Math.round(cx + raio + aro + 5), G - 30, G - 1, s + 4, true);
  hera(b, Math.round(cx - 34), G - topo + 16, G - topo + 30, s + 5, false);
  hera(b, Math.round(cx + 30), G - topo + 16, G - topo + 26, s + 6, false);
  // as lanternas dos dois lados do arco
  lanterna(b, Math.round(cx - 39), G - 54, -1);
  lanterna(b, Math.round(cx + 39), G - 54, 1);
  // as torres, na frente da casa de guarda
  for (const lado of [-1, 1]) torreRedonda(b, Math.round(cx + lado * tt.dx), G, { ...tt, estandarte: true, s: 780 + lado });
  b.contorno(C.tinta);
  const chaoY = (o.y + 4) * T;
  p.sprites.push({ x: o.x * T, y: chaoY - G, base: chaoY + 5, buf: b });
  for (const lado of [-1, 1]) p.chao.sombra(o.x * T + cx + lado * tt.dx + 8, chaoY + 4, tt.r + 6, 5, 0.3);
}

/** A torre de canto da muralha (2 × 2 ladrilhos): redonda, de arenito, com o cone de telha e a bandeirola. */
export function torreao(p: Pincel, o: Objeto): void {
  const W = 48;
  const t: TorreRedonda = { r: 15, alto: 70, telhado: 20, mastro: 12, estandarte: false, s: 790 + o.x + o.y };
  const G = t.alto + t.telhado + t.mastro + 4;
  const b = novo(p, W, G + 8);
  torreRedonda(b, W / 2, G, t);
  b.contorno(C.tinta);
  const chaoY = (o.y + 2) * T;
  const cx = o.x * T + (o.w * T) / 2;
  p.sprites.push({ x: cx - W / 2, y: chaoY - G, base: chaoY + 5, buf: b });
  p.chao.sombra(cx + 8, chaoY + 4, t.r + 6, 5, 0.3);
}

/**
 * Por cima da face da muralha (no chão): os estandartes e as lanternas (as posições vêm de `Cena.muralha`), a hera que
 * pende do alto e a que sobe do pé, e as moitas floridas ao pé da muralha do sul, por fora. Longe do portão.
 */
export function enfeitarMuralha(b: Buf, cena: Cena, portao: { x0: number; x1: number }, faces: { norte: number; sul: number }): void {
  const m = cena.muralha;
  if (!m) return;
  for (const q of m.estandartes) estandarte(b, q.x * T + 3, q.y * T + 4, 10, q.y === faces.sul ? 30 : 22);
  for (const q of m.tochas) lanterna(b, q.x * T + 8, q.y * T + 3, -1);
  const livre = (tx: number) => tx < portao.x0 - 1 || tx > portao.x1 + 1;
  const ocupado = new Set([...m.estandartes, ...m.tochas].map((q) => `${q.x},${q.y}`));
  for (const [fy, alto] of [[faces.norte, 2], [faces.sul, 3]] as const) {
    for (let tx = 9; tx < 55; tx++) {
      if (!livre(tx) || ocupado.has(`${tx},${fy}`)) continue;
      const r = h(tx, fy, 720);
      const X = tx * T + 3 + Math.floor(h(tx, fy, 721) * 10);
      const y0 = fy * T + 3;
      const pe = (fy + alto) * T - 1;
      if (r < 0.3) hera(b, X, y0, y0 + 8 + Math.floor(h(tx, fy, 722) * (alto * T - 14)), 730 + tx, false);
      else if (r < 0.5) hera(b, X, pe - 10 - Math.floor(h(tx, fy, 723) * (alto * T - 16)), pe, 740 + tx, true);
    }
  }
  // moitas ao pé da muralha do sul, por fora (algumas com flores)
  const pe = (faces.sul + 3) * T;
  for (let tx = 9; tx < 55; tx++) {
    if (!livre(tx) || h(tx, 1, 724) > 0.85) continue;
    moita(b, tx * T + 2 + Math.floor(h(tx, 2, 725) * 12), pe + 4, 5 + Math.floor(h(tx, 3, 726) * 4), tx, h(tx, 4, 727) < 0.5);
  }
}
