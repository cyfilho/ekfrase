// SPDX-License-Identifier: MPL-2.0

/**
 * A ESTUFA dos terrenos (A2-9, lado a lado com `estufa.png`; o lugar é o de `terrenos.png`): a casa de vidro dos
 * simuladores de vida (o Aqy e os que vierem), no pé de 9 × 7 ladrilhos de `TERRENOS.estufa`.
 *
 * A planta é octogonal: a frente e os dois cantos chanfrados, que recuam (sobem `RECUO` px na ponta: a vista de 3/4).
 * De baixo para cima: o embasamento de pedra clara com o rufo, a faixa baixa de vidro (os vasos de barro lá dentro), a
 * travessa, a parede alta de vidro (por ela se vê o lado de dentro: o piso de lajes, a mureta com a floreira, o
 * terrário na mesa, o laguinho das carpas, as roseiras, as trepadeiras penduradas), a cornija, o telhado de vidro em
 * dois lances (as folhagens grandes e a flor roxa lá dentro, o céu refletido) e a lanterna: o tambor com janelinhas, a
 * cúpula de gomos e o pináculo dourado. Na frente, o pórtico: o degrau, as pilastras, a porta dupla (vidraças em cima,
 * almofadas embaixo, as maçanetas douradas), o entablamento e o frontão com o leque lavrado. A armação é creme (a da
 * referência). Moitas floridas ao pé.
 *
 * À noite, as três lanternas de dentro acendem (`fogo.ts`, `luz`, que respira) e a porta brilha. Em obras (o app da
 * estufa ainda não abriu), o cavalete listrado fica na frente da porta (o mesmo aviso da porta fechada da Biblioteca).
 */
import { C, tonDe } from './cores';
import { acender } from './fogo';
import type { Objeto } from './mundo';
import type { Pincel } from './objetos';
import { Buf, h, luz, manchas, mistura, rgb, type RGB } from './pixels';

const T = 16;
const cores = (...hex: string[]): RGB[] => hex.map(rgb);
/** A armação de ferro pintada de creme: contorno … brilho. */
const CREME = cores('#4a3a26', '#7e6a4c', '#a8946e', '#cbb890', '#e2d4b0', '#f2e9d2', '#fffaf0');
/** O embasamento, o degrau e a mureta de dentro: pedra clara e morna. */
const PEDRA = cores('#4a3522', '#74583a', '#9a7c54', '#b8986a', '#cdb184', '#e0c8a0', '#f0e0bc');
const FOLHAS = cores('#0f2a10', '#183d14', '#24561a', '#347020', '#4a8c28', '#66a832', '#8cc440', '#b4dc5c');
/** O céu que o vidro reflete (de dia; à noite o luar do `Buf` o escurece). */
const CEU = cores('#6c95a8', '#8fb4c4', '#b4d2dc', '#d6eaee', '#f0f8f8');
/** O vidro da cúpula: azul-esverdeado, mais fundo que o das paredes. */
const VIDRO_CUPULA = cores('#244e58', '#3a7280', '#5a98a2', '#8ec2c6', '#c8eaea');
const AGUA = cores('#0e3d5e', '#1a5f8e', '#2b7aa8', '#4f9cc4', '#8ccae0', '#e2f5f6');
const OURO = cores('#4e300c', '#8a5c18', '#c48e2a', '#e8b84a', '#f8de86', '#fff6cc');
const MADEIRA = cores('#3a1e0c', '#5e3416', '#84502a', '#a8703c', '#c8904e');
const BARRO = cores('#5a2414', '#8a3c20', '#b45a32', '#d47c4a', '#ec9e6a');
const ROXA = cores('#4a2a7a', '#7048a8', '#9c74d0', '#c4a2ee', '#e2cef8');
const BRANCO = rgb('#ffffff');
const FLOR = {
  vermelha: rgb('#d8342a'),
  rosa: rgb('#ee8cb4'),
  branca: rgb('#f8f4e8'),
  lilas: rgb('#a87ed8'),
  amarela: rgb('#f4cc3e'),
  laranja: rgb('#f08a2e'),
};
const AMBAR = rgb('#d9a441');

/** A largura do prédio (o pé de 9 ladrilhos): x de 0 a 143, o meio em 71,5 (o meio do ladrilho da porta). */
const LARG = 144;
/** Onde a frente começa e acaba (os cantos chanfrados ficam de fora: 0–19 e 124–143). */
const FE = 20;
const FD = 123;
/** Quanto o pé dos cantos chanfrados sobe na ponta (recuam; no beiral, nada: a cornija corre reta). */
const RECUO = 5;
/** As alturas, em px acima do chão (na frente). */
const ALT = {
  rufo: 14,
  vidroBaixo: 16,
  travessa: 36,
  vidroAlto: 39,
  cornija: 71,
  beiral: 75,
  /**
   * O telhado, como a referência o desenha: na frente, os caibros (que vão para o fundo) ficam de pé, como a fachada
   * continuando para cima, com as duas travessas e a borda de cima (`cimo`); nos cantos, os panos inclinados sobem
   * da ponta (até o `ombro`) e vão em diagonal até a quina de cima.
   */
  travessa1: 95,
  travessa2: 112,
  cimo: 128,
  ombro: 114,
  tambor: 112,
  cupula: 122.5,
  topoDaCupula: 139,
  pinaculo: 149,
} as const;

const subir = (x: number, a: number) => {
  const r = x < FE ? (FE - x) / FE : x > FD ? (x - FD) / (LARG - 1 - FD) : 0;
  return r * RECUO * Math.max(0, 1 - a / ALT.beiral);
};
/** O canto: -1 o da esquerda (pega luz), 1 o da direita (na sombra), 0 a frente. */
const canto = (x: number) => (x < FE - 1 ? -1 : x > FD + 1 ? 1 : 0);

/**
 * Os montantes da parede (e da frente do telhado): o tom do creme de cada coluna (−1 = vidro). Os cantos têm 3 px
 * (19–21 e 122–124); os outros, 2 (o da luz e o da sombra). A frente tem 10 vãos de 8–9 px, simétricos no meio (71–72
 * é o montante do meio, atrás da porta); cada canto chanfrado, 2.
 */
const PARES: readonly (readonly [number, number])[] = [[0, 1], [10, 11], [30, 31], [40, 41], [50, 51], [61, 62], [71, 72], [81, 82], [92, 93], [102, 103], [112, 113], [132, 133], [142, 143]];
const MONTANTE: readonly number[] = (() => {
  const m = Array<number>(LARG).fill(-1);
  for (const [a, b] of PARES) {
    m[a] = 5;
    m[b] = 3;
  }
  for (const c of [FE, FD]) {
    m[c - 1] = 6;
    m[c] = 5;
    m[c + 1] = 3;
  }
  return m;
})();

// --------------------------------------------------------------------------------------------- o lado de dentro

/**
 * A luz nas folhas: o tufo (a mancha do ruído) que sobe para baixo e para a direita está virado para a luz, que vem
 * do alto à esquerda; o que desce, na sombra. Dá volume às folhagens, em vez de pontos claros soltos.
 */
function folhaNaLuz(x: number, a: number, m: number, escala: number, ka: number, s: number): number {
  const antes = manchas(x - 1.5, (a + 1.5) * ka, escala, s);
  return Math.max(-1.2, Math.min(1.8, (m - antes) * 26));
}

/** As folhagens de dentro (vistas pelo vidro), com as flores e os vãos claros do vidro do fundo. */
function folhagem(x: number, a: number, s: number): RGB {
  const m = manchas(x, a * 1.25, 8, s);
  const f = h(x >> 1, a >> 1, s + 1);
  if (a > 60 && m < 0.24) return mistura(CEU[2]!, FOLHAS[5]!, 0.45);
  let t = 1.7 + (m - 0.5) * 6 + (f - 0.5) * 1.2 + (a > 60 ? 0.4 : 0) + folhaNaLuz(x, a, m, 8, 1.25, s);
  if (h(x, a, s + 2) > 0.93) t += 1.4;
  const fl = h(x >> 1, a >> 1, s + 5);
  if (m > 0.52 && fl > 0.87) {
    if (x > 88 && x < FD) return fl > 0.94 ? FLOR.rosa : FLOR.vermelha;
    if (x < 30) return fl > 0.94 ? FLOR.branca : FLOR.lilas;
    if (x > FD) return fl > 0.93 ? FLOR.branca : FLOR.rosa;
    return fl > 0.95 ? FLOR.amarela : FLOR.branca;
  }
  return tonDe(FOLHAS, t);
}

/** A faixa baixa: um vaso de barro em cada meia vidraça e as folhas por cima. */
function vasos(x: number, a: number): RGB {
  const k = Math.round((x - 6.5) / 13);
  const cx = k * 13 + 6.5 + (h(k, 0, 34) - 0.5) * 4;
  const dx = x + 0.5 - cx;
  const meia = a < 21 ? 1.6 + (a - 17) * 0.3 : 2.8;
  if (a >= 17 && a <= 21 && Math.abs(dx) <= meia) return tonDe(BARRO, a === 21 ? 3 : dx < -0.5 ? 2 : dx > 1 ? 0.6 : 1.4);
  // a moita do vaso: um tufo redondo de folhas
  const r = Math.hypot(dx / 4.2, (a - 27 - (k % 2) * 2) / 6.5);
  if (r < 1 && a > 21) {
    const t = 3.8 - r * 1.6 - dx * 0.3 + (h(x, a, 31) - 0.5) * 1.6;
    if (h(x >> 1, a >> 1, 32 + k) > 0.88) return [FLOR.rosa, FLOR.branca, FLOR.lilas, FLOR.amarela][k & 3]!;
    return tonDe(FOLHAS, t);
  }
  return tonDe(FOLHAS, 0.9 + (manchas(x, a, 6, 33) - 0.5) * 2.6 + (h(x, a, 35) > 0.9 ? 1.2 : 0));
}

/** O laguinho das carpas (à direita): a borda de pedras, a água, as carpas e as folhas de nenúfar. */
function lago(x: number, a: number): RGB | null {
  const dx = (x + 0.5 - 107) / 15;
  const da = (a + 0.5 - 47.5) / 8;
  const d = Math.hypot(dx, da) + (manchas(x * 2, a * 2, 14, 71) - 0.5) * 0.28;
  if (d > 1.12) return null;
  if (d > 0.9) return tonDe(PEDRA, 4.2 + (da < 0 ? -1.3 : 0.4) - dx * 0.6 + (h(x >> 1, a, 72) > 0.7 ? -0.8 : 0));
  // a água: mais clara para o fundo, com as ondinhas
  let c = tonDe(AGUA, 1.3 + (da + 1) * 0.55 + (h(x >> 2, a, 73) > 0.86 ? 1.8 : 0));
  for (const [kx, ka, dir] of [[100, 46, 1], [110, 50, -1], [114, 44, 1]] as const) {
    const u = (x - kx) * dir;
    if (a === ka && u >= -2 && u <= 2) c = u === 2 ? BRANCO : u === -2 ? luz(FLOR.laranja, -0.3) : u === 0 ? BRANCO : FLOR.laranja;
    if (a === ka + 1 && (u === 0 || u === 1)) c = luz(FLOR.laranja, 0.2);
  }
  for (const [nx, na] of [[96, 49], [117, 47], [105, 42]] as const) {
    const n = Math.hypot((x + 0.5 - nx) / 2.4, (a + 0.5 - na) / 1.3);
    if (n < 1 && !(x === nx && a > na)) c = tonDe(FOLHAS, a > na - 0.5 ? 6 : 4);
  }
  return c;
}

/** O terrário de vidro na mesinha de madeira (à esquerda). */
function terrario(x: number, a: number): RGB | null {
  if (a >= 44 && a <= 46 && x >= 28 && x <= 53) return tonDe(MADEIRA, a === 46 ? 4 : a === 45 ? 3 : 1);
  if (a >= 39 && a < 44 && (x === 33 || x === 34 || x === 47 || x === 48)) return tonDe(MADEIRA, x === 33 || x === 47 ? 3 : 1);
  const dx = (x + 0.5 - 41) / 8.5;
  const da = (a + 0.5 - 55) / 8.5;
  const d = Math.hypot(dx, da);
  if (d > 1 || a < 47 || a > 61) return null;
  // a boca: a borda de cima, aberta
  if (a >= 60) return Math.abs(dx) < 0.72 ? (a === 61 ? CEU[4]! : CEU[1]!) : null;
  if (d > 0.84) return dx < -0.25 || da > 0.35 ? CEU[4]! : CEU[0]!;
  // o brilho do vidro, em arco no alto à esquerda
  if (Math.abs(Math.hypot(dx + 0.1, da) - 0.62) < 0.09 && dx < -0.15 && da > -0.2) return BRANCO;
  if (a < 50) return tonDe(PEDRA, 2.8 + (h(x, a, 41) - 0.5) * 3.4);
  if (a < 51) return MADEIRA[0]!;
  const planta = Math.abs(x - 37 - ((a - 51) >> 1)) < 1 || Math.abs(x - 44 + ((a - 51) >> 2)) < 1 || (a < 54 && h(x, a, 42) > 0.35);
  if (a < 58 && planta) return tonDe(FOLHAS, 4.5 + (a - 51) * 0.35);
  return mistura(folhagem(x, a, 11), CEU[3]!, 0.3);
}

/** O piso de lajes em perspectiva (as fileiras afinam para o fundo), a mureta do fundo e a floreira em cima dela. */
function piso(x: number, a: number): RGB | null {
  // o piso vai afinando para o fundo (um trapézio), entre as plantas dos dois lados
  const meia = 26 - (a - 39) * 0.55;
  if (Math.abs(x + 0.5 - 71.5) > meia || a > 64) return null;
  if (a >= 60) {
    // a mureta do fundo e a floreira de madeira em cima dela
    if (a >= 63) return tonDe(MADEIRA, a === 64 ? 3 : 1.6);
    return tonDe(PEDRA, a === 62 ? 4.4 : 2.6 + ((x + (a === 60 ? 3 : 0)) % 6 === 0 ? -1 : 0));
  }
  const filas = [39, 46, 51, 55, 58, 60];
  let f = 0;
  while (f < filas.length - 2 && a >= filas[f + 1]!) f++;
  if (a === filas[f + 1]! - 1) return PEDRA[1]!;
  const esc = 12 - f * 1.6;
  const u = (x + 0.5 - 71.5) / esc + (f % 2) * 0.5;
  if (Math.abs(u - Math.round(u)) * esc < 0.55) return PEDRA[1]!;
  return tonDe(PEDRA, 3.8 - f * 0.25 + (h(Math.floor(u), f, 81) - 0.5) * 1.1);
}

/** As trepadeiras que pendem do alto da parede, junto dos montantes: [x, comprimento]. */
const TREPADEIRAS: readonly (readonly [number, number])[] = [[6, 10], [35, 15], [61, 8], [87, 12], [113, 17], [137, 9]];
function trepadeira(x: number, a: number): RGB | null {
  for (const [vx, n] of TREPADEIRAS) {
    if (a < ALT.cornija - n || a >= ALT.cornija) continue;
    const cx = vx + Math.round(Math.sin(a * 0.7 + vx) * 0.8);
    if (x === cx) return FOLHAS[5]!;
    if (a % 3 === 0 && x === cx + (a % 6 === 0 ? 1 : -1)) return FOLHAS[7]!;
  }
  return null;
}

/** O que se vê pela parede de vidro (x do prédio, a = altura na frente). */
function dentroDaParede(x: number, a: number): RGB {
  if (a < ALT.travessa) return vasos(x, a);
  return trepadeira(x, a) ?? lago(x, a) ?? terrario(x, a) ?? piso(x, a) ?? folhagem(x, a, 11);
}

/** A flor roxa grande lá dentro, vista pelo primeiro lance do telhado (à esquerda). */
function florRoxa(x: number, a: number): RGB | null {
  const dx = x + 0.5 - 35.5;
  const da = a + 0.5 - 90;
  const r = Math.hypot(dx, da);
  if (r > 5.2) return null;
  if (r < 1.5) return FLOR.amarela;
  const ang = Math.atan2(da, dx);
  const k = Math.round((ang - 0.3) / (Math.PI / 3));
  const fora = Math.abs(ang - 0.3 - k * (Math.PI / 3)) * r;
  if (fora > 1.4) return null;
  return tonDe(ROXA, 1.4 + (r / 5.2) * 2.6 + (dx < 0 ? 0.6 : 0));
}

/** O que se vê pelo telhado: as folhagens grandes que sobem lá de dentro e, entre elas, o vidro do fundo. */
function dentroDoTelhado(x: number, a: number): { cor: RGB; perto: boolean } {
  const fl = florRoxa(x, a);
  if (fl) return { cor: fl, perto: true };
  const m = manchas(x * 0.9, a * 1.15, 12, 21);
  const sobe = (a - ALT.beiral) / (ALT.cimo - ALT.beiral);
  if (m - sobe * 0.42 > 0.3) {
    const borda = m - sobe * 0.42 < 0.34 ? -1 : 0;
    const t = 2.2 + (m - 0.5) * 5 + (h(x >> 1, a >> 1, 22) - 0.5) * 1.2 + folhaNaLuz(x * 0.9, a, m, 12, 1.15, 21) + borda + (h(x, a, 24) > 0.93 ? 1.4 : 0);
    return { cor: tonDe(FOLHAS, t), perto: true };
  }
  return { cor: mistura(tonDe(CEU, 1.6 + sobe * 1.2), FOLHAS[4]!, 0.18), perto: false };
}

// --------------------------------------------------------------------------------------------- o vidro

/** As faixas de luz em diagonal ("/") no vidro, em pixels do desenho. */
function reflexo(c: RGB, sx: number, sy: number, forca: number): RGB {
  const k = sx + sy;
  const faixa = Math.floor(k / 31);
  if (h(faixa, 3, 91) < 0.4) return c;
  const r = k - faixa * 31;
  if (r < 2) return mistura(c, BRANCO, 0.5 * forca);
  if (r === 3 || r === 4) return mistura(c, BRANCO, 0.22 * forca);
  return c;
}

type Pt = readonly [number, number];
function noPoligono(pts: readonly Pt[], x: number, y: number): boolean {
  let dentro = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const [xi, yi] = pts[i]!;
    const [xj, yj] = pts[j]!;
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) dentro = !dentro;
  }
  return dentro;
}

// --------------------------------------------------------------------------------------------- o desenho

export function estufa(p: Pincel, o: Objeto): void {
  const M = 3;
  const W = LARG + 2 * M;
  const H = ALT.pinaculo + 4 + 9;
  const b = new Buf(W, H, p.noite, p.luar);
  /** A fileira do chão (a de baixo do embasamento, na frente). */
  const gy = H - 6;
  const X = (x: number) => x + M;
  /** A fileira de um ponto da parede (os cantos sobem). */
  const Y = (x: number, a: number) => Math.round(gy - a - subir(x, a));
  /** A fileira de um ponto de altura absoluta (o telhado, o pórtico: a subida já está nos pontos). */
  const Ya = (a: number) => Math.round(gy - a);
  const noite = p.noite;
  const forcaDoReflexo = noite ? 0.35 : 1;

  // ---- o telhado: a frente (de pé, como a referência a desenha) e os dois panos inclinados dos cantos
  const E = ALT.beiral;
  const Ci = ALT.cimo;
  const Om = ALT.ombro;
  /** A inclinação da borda de cima dos cantos (da ponta, no ombro, até a quina de cima). */
  const diag = (Ci - Om) / (FE - 5);
  const panos: { pts: Pt[]; ceu: number; tom: number }[] = [
    { pts: [[0, E], [FE - 1, E], [FE - 1, Ci - 1], [5, Om]], ceu: 0.34, tom: 0.12 },
    { pts: [[FE - 1, E], [FD + 2, E], [FD + 2, Ci + 1], [FE - 1, Ci + 1]], ceu: 0.12, tom: 0 },
    { pts: [[LARG, E], [FD + 2, E], [FD + 2, Ci - 1], [LARG - 5, Om]], ceu: 0.2, tom: -0.3 },
  ];
  for (let a = E; a <= Ci + 1; a++) {
    for (let x = 0; x < LARG; x++) {
      const pano = panos.find((q) => noPoligono(q.pts, x + 0.5, a + 0.5));
      if (!pano) continue;
      const sobe = (a - E) / (Ci - E);
      const d = dentroDoTelhado(x, a);
      // o céu refletido: azul-esverdeado, mais forte para o alto (o vidro fica mais deitado)
      const ceu = tonDe(CEU, 1.8 + sobe * 1.6);
      let c = mistura(d.cor, ceu, pano.ceu + sobe * 0.2 + (d.perto ? 0 : 0.1));
      c = luz(c, pano.tom);
      b.px(X(x), Ya(a), reflexo(c, X(x), Ya(a), forcaDoReflexo));
    }
  }
  // os pixels da armação do telhado (a linha escura do vidro não os escurece onde uma barra cruza a outra)
  const armacao = new Uint8Array(W * H);
  const pintar = (x: number, y: number, c: RGB) => {
    b.px(x, y, c);
    if (b.dentro(x, y)) armacao[y * W + x] = 1;
  };
  const escurecer = (x: number, y: number, f: number) => {
    if (b.dentro(x, y) && !armacao[y * W + x]) b.tom(x, y, f);
  };
  /** Uma barra da armação de (xa, aa) a (xb, ab), de 2 px: o lado da luz e o da sombra, e a linha escura no vidro. */
  const barra = (xa: number, aa: number, xb: number, ab: number, claro = 5, escuro = 3) => {
    const deitada = Math.abs(xb - xa) > Math.abs(ab - aa);
    const n = Math.max(Math.abs(xb - xa), Math.abs(ab - aa), 1) * 2;
    for (let k = 0; k <= n; k++) {
      const x = xa + ((xb - xa) * k) / n;
      const y = Ya(aa + ((ab - aa) * k) / n);
      // a linha escura dos dois lados da barra, no vidro (o contorno da armação, como o da referência)
      const [dx, dy] = deitada ? [0, 1] : [1, 0];
      const xx = X(deitada ? Math.round(x) : Math.floor(x));
      pintar(xx, y, CREME[claro]!);
      pintar(xx + dx, y + dy, CREME[escuro]!);
      escurecer(xx - dx, y - dy, -0.3);
      escurecer(xx + 2 * dx, y + 2 * dy, -0.4);
    }
  };
  // a frente: as duas travessas, os caibros de pé sobre os montantes da parede e a borda de cima
  barra(FE - 1, ALT.travessa1, FD + 1, ALT.travessa1, 5, 3);
  barra(FE - 1, ALT.travessa2, FD + 1, ALT.travessa2, 5, 3);
  for (const [xm] of PARES) if (xm > FE && xm < FD) barra(xm, E, xm, Ci, 5, 3);
  // os cantos: as barras em diagonal (paralelas à borda de cima), a do meio de pé, a borda de fora e a de cima
  for (const a0 of [85, 95, 105]) {
    const xo = ((a0 - E) / (Om - E)) * 5;
    const a1 = a0 + (FE - 1 - xo) * diag;
    barra(xo, a0, FE - 1, a1, 5, 3);
    barra(LARG - 2 - xo, a0, FD, a1, 4, 2);
  }
  barra(10, E, 10, Om + 5 * diag, 5, 3);
  barra(LARG - 12, E, LARG - 12, Om + 5 * diag, 4, 2);
  barra(0, E, 5, Om, 6, 4);
  barra(LARG - 2, E, LARG - 7, Om, 4, 2);
  barra(5, Om, FE, Ci, 6, 4);
  barra(LARG - 7, Om, FD, Ci, 4, 2);
  barra(FE + 1, Ci, FD - 1, Ci, 6, 4);
  // os dois montantes dos cantos, de 3 px, sobem até a borda de cima
  for (let a = E; a <= Ci; a++) {
    for (const [x, t] of [[FE - 1, 6], [FE, 5], [FE + 1, 3], [FD - 1, 5], [FD, 4], [FD + 1, 2]] as const) pintar(X(x), Ya(a), CREME[t]!);
  }

  // ---- as paredes de vidro (os cantos sobem: a vista de 3/4)
  for (let x = 0; x < LARG; x++) {
    const lado = canto(x);
    const sombra = lado === 1 ? -0.9 : lado === -1 ? 0.35 : 0;
    const mont = MONTANTE[x]!;
    for (let a = 0; a < E; a++) {
      const y = Y(x, a);
      let c: RGB;
      if (a < ALT.rufo) {
        // o embasamento: duas fiadas de pedra, as juntas desencontradas
        const fiada = a < 7 ? 0 : 1;
        const junta = a === 6 || a === 13 || (x + fiada * 6) % 12 === 0;
        const pedra = Math.floor((x + fiada * 6) / 12);
        c = junta ? tonDe(PEDRA, 1.6 + sombra) : tonDe(PEDRA, 3.3 + sombra + (a === 5 || a === 12 ? 0.7 : 0) + (h(pedra, fiada, 61) - 0.5) * 0.9 + (h(x, a, 62) > 0.9 ? -0.5 : 0));
      } else if (a < ALT.vidroBaixo) {
        c = tonDe(PEDRA, (a === ALT.rufo ? 3 : 6) + sombra);
      } else if (a >= ALT.cornija) {
        c = CREME[[1, 3, 5, 6][a - ALT.cornija]! + (lado === 1 ? -1 : 0)]!;
      } else if (a >= ALT.travessa && a < ALT.vidroAlto) {
        c = CREME[[2, 4, 5][a - ALT.travessa]! + (lado === 1 ? -1 : 0)]!;
      } else if (mont >= 0) {
        c = tonDe(CREME, mont + (lado === 1 ? -1.2 : 0));
      } else {
        // o vidro: o lado de dentro, um pouco do céu, a linha escura junto da armação e as faixas de luz
        let v = mistura(dentroDaParede(x, a), CEU[3]!, lado === -1 ? 0.2 : lado === 1 ? 0.08 : 0.1);
        if (lado === 1) v = luz(v, -0.2);
        const junto = (MONTANTE[x - 1] ?? -1) >= 0 || (MONTANTE[x + 1] ?? -1) >= 0;
        if (junto) v = luz(v, -0.4);
        if (a === ALT.cornija - 1 || a === ALT.travessa - 1 || a === ALT.vidroBaixo || a === ALT.vidroAlto) v = luz(v, -0.4);
        // as mãos-francesas no alto de cada vão (os arquinhos): 3 px junto do montante, 1 px no seguinte
        if (a >= ALT.cornija - 3) {
          const perto = (k: number) => ((MONTANTE[x + k] ?? -1) >= 0 ? 3 : (MONTANTE[x + 2 * k] ?? -1) >= 0 ? 1 : 0);
          const e = perto(-1);
          const d = perto(1);
          if (a >= ALT.cornija - Math.max(e, d)) v = CREME[e >= d ? 4 : 3]!;
        }
        c = reflexo(v, X(x), y, forcaDoReflexo * (lado === -1 ? 1 : 0.7));
      }
      b.px(X(x), y, c);
    }
  }

  // ---- as lanternas de dentro, penduradas (acesas à noite)
  for (const x of [35, 108]) {
    for (let a = 66; a < ALT.cornija; a++) b.px(X(x), Ya(a), C.ferro[1]!);
    b.ret(X(x - 1), Ya(66), 3, 1, C.ferro[1]!);
    b.ret(X(x - 1), Ya(65), 3, 3, noite ? C.vidroNoite : rgb('#e8c070'), 1, noite);
    b.px(X(x), Ya(62), C.ferro[1]!);
    if (noite) {
      b.brilho(X(x), Ya(64), 34, C.luzQuente, 0.55);
      acender(b, X(x), Ya(63), 'luz', 0, 0, 0.3);
    }
  }

  // ---- a lanterna do telhado: o tambor, a cornija, a cúpula de gomos e o pináculo
  const cx = 71.5;
  const subirTambor = (x: number) => (x < 60 ? ((60 - x) / 6) * 2 : x > 83 ? ((x - 83) / 6) * 2 : 0);
  for (let x = 54; x <= 89; x++) {
    const lado = x < 60 ? -1 : x > 83 ? 1 : 0;
    for (let a = ALT.tambor; a < 120; a++) {
      const y = Math.round(gy - a - subirTambor(x));
      // a fileira de janelinhas (2 px de vidro, 1 de montante), simétrica no meio
      const naJanela = a >= 115 && a <= 118 && x >= 55 && x <= 88 && Math.abs(x + 0.5 - cx) % 3 > 0.6 && x !== 59 && x !== 60 && x !== 83 && x !== 84;
      let c: RGB;
      if (a === ALT.tambor) c = CREME[1]!;
      else if (naJanela) {
        const quina = a === 118 && Math.abs(x + 0.5 - cx) % 3 < 1.6;
        c = noite ? mistura(C.vidroNoite, rgb('#a0602a'), 0.35) : quina ? CEU[2]! : mistura(rgb('#1e3a3a'), FOLHAS[2]!, 0.35);
        if (noite) {
          b.px(X(x), y, c, 1, true);
          continue;
        }
      } else c = tonDe(CREME, (lado < 0 ? 5 : lado > 0 ? 2.6 : 4) + (a === 113 ? -1 : 0));
      b.px(X(x), y, c);
    }
  }
  for (let x = 52; x <= 91; x++) {
    const s = subirTambor(Math.max(54, Math.min(89, x)));
    for (let a = 120; a <= 122; a++) b.px(X(x), Math.round(gy - a - s), CREME[[2, 5, 6][a - 120]! + (x > 83 ? -1 : 0)]!);
  }
  const R = 21;
  const altC = ALT.topoDaCupula - ALT.cupula;
  for (let a = Math.ceil(ALT.cupula); a <= ALT.topoDaCupula; a++) {
    const t = (a - ALT.cupula) / altC;
    const w = R * Math.pow(Math.max(0, 1 - Math.pow(t, 1.8)), 0.5);
    for (let x = Math.floor(cx - w); x <= Math.ceil(cx + w); x++) {
      const u = (x + 0.5 - cx) / Math.max(w, 0.5);
      if (Math.abs(u) > 1) continue;
      const phi = Math.asin(u);
      let gomo = false;
      let junto = false;
      for (let k = -4; k <= 4; k++) {
        const d = Math.abs(phi - (k * Math.PI) / 8) * w;
        if (d < 0.75) gomo = true;
        else if (d < 1.6) junto = true;
      }
      const anel = a === 130 || a === 137;
      let c: RGB;
      if (gomo || anel || w < 3.2) c = CREME[u < -0.1 ? 5 : u > 0.35 ? 3 : 4]!;
      else {
        c = mistura(tonDe(VIDRO_CUPULA, 1.8 - u * 1.4 + t * 1.3), FOLHAS[3]!, 0.3 * (1 - t));
        if (Math.abs(phi) > 1.15) c = luz(c, -0.2);
        if (junto || a === 131 || a === 138) c = luz(c, -0.28);
        // o brilho grande, no alto à esquerda
        if (Math.hypot((u + 0.45) / 0.22, (t - 0.55) / 0.2) < 1) c = mistura(c, BRANCO, 0.55);
        c = reflexo(c, X(x), Ya(a), forcaDoReflexo * 0.6);
      }
      b.px(X(x), Ya(a), c);
    }
  }
  // o pináculo dourado: o colar, a bola e a ponta
  b.ret(X(69), Ya(ALT.topoDaCupula + 1), 6, 2, OURO[2]!);
  b.ret(X(69), Ya(ALT.topoDaCupula + 1), 2, 1, OURO[4]!);
  const pa = ALT.topoDaCupula + 5;
  for (let a = pa - 3; a <= pa + 3; a++) {
    for (let x = 68; x <= 75; x++) {
      const d = Math.hypot((x + 0.5 - cx) / 2.8, (a + 0.5 - pa) / 2.8);
      if (d <= 1) b.px(X(x), Ya(a), tonDe(OURO, 4.2 - d * 1.6 - (x + 0.5 - cx) * 0.45 + (a - pa) * 0.25));
    }
  }
  for (let a = pa + 3; a <= ALT.pinaculo; a++) b.px(X(71), Ya(a), OURO[a >= ALT.pinaculo - 1 ? 5 : 3]!);
  b.px(X(72), Ya(pa + 3), OURO[2]!);
  if (!noite) b.px(X(70), Ya(pa + 1), OURO[5]!);

  // ---- o pórtico: o degrau, as pilastras, a porta dupla, o entablamento e o frontão
  for (let x = 53; x <= 90; x++) {
    b.px(X(x), Ya(2), PEDRA[x < 56 ? 6 : 5]!);
    b.px(X(x), Ya(1), tonDe(PEDRA, 3 + (x % 9 === 0 ? -1.2 : 0)));
    b.px(X(x), Ya(0), PEDRA[2]!);
  }
  const pilastra = (x0: number) => {
    for (let a = 3; a <= 36; a++) {
      const larga = a <= 5 || a >= 34;
      for (let x = x0 - (larga ? 1 : 0); x <= x0 + 4 + (larga ? 1 : 0); x++) {
        const i = x - x0;
        const t = a === 5 || a === 34 ? 6 : i <= 0 ? 6 : i === 1 ? 5 : i === 2 ? (larga ? 4 : 3) : i === 3 ? 4 : 2;
        b.px(X(x), Ya(a), CREME[t]!);
      }
    }
  };
  pilastra(55);
  pilastra(84);
  // a porta: o batente escuro, as duas folhas (vidraças em cima, almofada embaixo; uma é o espelho da outra) e as
  // maçanetas. `j` conta da borda de fora de cada folha (0) até a do meio (9).
  for (let a = 3; a <= 35; a++) {
    for (let x = 60; x <= 83; x++) {
      let c: RGB;
      if (x === 60 || x === 83 || a === 35) c = CREME[1]!;
      else if (x === 71) c = CREME[3]!;
      else if (x === 72) c = CREME[1]!;
      else {
        const j = x < 72 ? x - 61 : 82 - x;
        const vid = a >= 19 && a <= 32 && j >= 2 && j <= 8;
        const alm = a >= 7 && a <= 15 && j >= 2 && j <= 8;
        const esq = x === 63 || x === 74;
        const dir = x === 69 || x === 80;
        if (vid) {
          if (j === 5 || a === 23 || a === 28) c = CREME[5]!;
          else if (noite) {
            b.px(X(x), Ya(a), mistura(C.vidroNoite, rgb('#b8702c'), 0.3 + (a === 32 ? 0.2 : 0)), 1, true);
            continue;
          } else {
            const quina = (esq || x === 66 || x === 77) && (a === 32 || a === 27 || a === 22);
            c = quina ? CEU[3]! : mistura(rgb('#2e4c48'), FOLHAS[3]!, h(x, a, 51) * 0.4);
          }
        } else if (alm) {
          c = a === 7 || dir ? CREME[3]! : a === 15 || esq ? CREME[6]! : CREME[4]!;
        } else c = CREME[x < 72 ? 5 : 4]!;
      }
      b.px(X(x), Ya(a), c);
    }
  }
  b.ret(X(69), Ya(18), 1, 2, OURO[4]!);
  b.px(X(69), Ya(17), OURO[1]!);
  b.ret(X(74), Ya(18), 1, 2, OURO[3]!);
  b.px(X(74), Ya(17), OURO[1]!);
  // o entablamento
  for (let x = 52; x <= 91; x++) {
    b.px(X(x), Ya(36), CREME[1]!);
    b.px(X(x), Ya(37), CREME[x > 86 ? 3 : 4]!);
    b.px(X(x), Ya(38), CREME[5]!);
    b.px(X(x), Ya(39), CREME[2]!);
  }
  // o frontão: o tímpano escuro com o leque lavrado, a cimalha clara (a da esquerda pega luz)
  const fa = 40;
  const fTopo = 55;
  const meiaBase = 20.5;
  for (let a = fa; a <= fTopo; a++) {
    const meia = meiaBase * (1 - (a - fa) / (fTopo - fa));
    for (let x = Math.floor(cx - meia); x <= Math.ceil(cx + meia); x++) {
      const dx = x + 0.5 - cx;
      if (Math.abs(dx) > meia + 0.5) continue;
      const borda = meia - Math.abs(dx);
      let c: RGB;
      if (borda < 1.5) c = dx < 0 ? rgb('#f6f4ec') : rgb('#c6c2b6');
      else if (borda < 3 || a <= fa + 1) c = dx < 0 ? CREME[5]! : CREME[3]!;
      else {
        c = rgb('#3a3128');
        // o leque: os raios e o arco, e o miolo
        const r = Math.hypot(dx, (a + 0.5 - (fa + 2)) * 1.25);
        const ang = Math.atan2(a + 0.5 - (fa + 2), dx);
        if (r < 2.2) c = CREME[5]!;
        else if (r < 7.5 && Math.abs(ang - Math.round(ang / (Math.PI / 6)) * (Math.PI / 6)) * r < 0.6) c = CREME[4]!;
        else if (Math.abs(r - 7.5) < 0.6) c = CREME[4]!;
        // as volutas dos lados
        for (const vx of [cx - 11, cx + 11]) {
          const rv = Math.hypot(x + 0.5 - vx, a + 0.5 - (fa + 3.5));
          if (Math.abs(rv - 1.8) < 0.5 && !(a + 0.5 < fa + 3.5 && (x + 0.5 - vx) * (vx < cx ? 1 : -1) > 0)) c = CREME[3]!;
        }
      }
      b.px(X(x), Ya(a), c);
    }
  }
  // os pináculos das pontas do pórtico
  for (const px of [52, 91]) {
    b.ret(X(px), Ya(43), 1, 3, CREME[px < 71 ? 5 : 3]!);
    b.px(X(px), Ya(44), OURO[3]!);
    b.px(X(px), Ya(45), OURO[4]!);
  }

  // ---- as moitas floridas ao pé do embasamento (fora da frente do pórtico)
  for (const [mx, r, s] of [[3, 5, 1], [14, 4, 2], [26, 4.5, 3], [45, 4, 4], [98, 4, 5], [117, 4.5, 6], [129, 4, 7], [140, 5, 8]] as const) {
    // o pé da moita: o chão do canto sobe
    const ab = subir(mx, 0) - 1;
    for (let a = Math.floor(ab); a <= ab + r * 1.3; a++) {
      for (let x = Math.floor(mx - r - 1); x <= Math.ceil(mx + r + 1); x++) {
        const d = Math.hypot((x + 0.5 - mx) / r, (a + 0.5 - ab) / (r * 1.25));
        const borda = d + (h(x, a, 70 + s) - 0.5) * 0.25;
        if (borda > 1 || a < ab) continue;
        const t = 4.6 - d * 1.8 - (x + 0.5 - mx) * 0.22 + (a - ab) * 0.12 + (h(x >> 1, a >> 1, 75 + s) - 0.5) * 1.4;
        const fl = h(x, a, 80 + s);
        const c = fl > 0.93 && d < 0.85 ? [FLOR.branca, FLOR.rosa, FLOR.lilas][s % 3]! : tonDe(FOLHAS, t);
        b.px(X(x), Ya(a), c);
      }
    }
  }

  // ---- em obras: o cavalete listrado na frente da porta
  if (o.estado === 'obras') {
    for (const lx of [59, 84]) {
      b.linha(X(lx - 2), Ya(0), X(lx), Ya(12), tonDe(C.madeira, 2));
      b.linha(X(lx + 2), Ya(0), X(lx), Ya(12), tonDe(C.madeira, 1));
    }
    for (let a = 8; a <= 11; a++) {
      for (let x = 56; x <= 87; x++) {
        const borda = a === 8 || a === 11;
        b.px(X(x), Ya(a), borda ? C.tinta : ((x - a) >> 2) % 2 === 0 ? AMBAR : C.tinta);
      }
    }
  }

  const base = (o.y + o.h) * T - 1;
  p.chao.sombra(o.x * T + LARG / 2 + 10, base - 1, LARG / 2 + 2, 8, 0.32);
  b.contorno(C.tinta);
  p.sprites.push({ x: o.x * T - M, y: base - gy, base, buf: b });
}
