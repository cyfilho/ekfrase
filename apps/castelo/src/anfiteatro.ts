// SPDX-License-Identifier: MPL-2.0

/**
 * O ANFITEATRO dos terrenos (A2-10, lado a lado com `anfiteatro.png`; o lugar é o de `terrenos.png`): a casa do Tutti
 * (os corais), no pé de 9 × 7 ladrilhos de `TERRENOS.anfiteatro`, aberto para o sul.
 *
 * É o único desenho dos terrenos feito como um VOLUME: uma planta de alturas (`altura(X, D)`, em pixels de arte: X para
 * o leste, D para o fundo, o meio do palco em 0) vista na 3/4 do jogo (1 de fundo sobe `Q` px na tela; 1 de altura,
 * 1 px), coluna a coluna, da frente para o fundo: o que está na frente tampa o que está atrás, e cada degrau mostra o
 * espelho (a face de pé, `topo` 0) e o assento (o tampo, `topo` 1). As arquibancadas são anéis em superelipse (o de
 * dentro é o palco, uma elipse; os de fora se achatam em cima, como os da referência), seis, de `HZ` px cada, cortados
 * na frente (`DCORTE`), onde viram as paredes dos lados. A escada do meio sobe meio degrau por vez.
 *
 * De trás para a frente: o muro do fundo (as flores plantadas em cima, os dois tocos de pilar no alto da escada), os
 * pedestais dos cantos com as lanternas, as seis arquibancadas e a escada, o palco de tábuas com o rebordo de pedra e o
 * degrau, os dois pilares grandes (o estandarte do castelo com a flor-de-lis, a coluna canelada quebrada em cima), os
 * pedestais das lanternas da frente e as duas urnas floridas. No palco: a harpa dourada, a estante com o livro aberto
 * e o banco de veludo vermelho. Hera por toda a pedra. As lanternas ficam acesas de dia também (como as do castelo); à
 * noite brilham (`fogo.ts`) e iluminam o palco. Em obras (o Tutti ainda não abriu), o cavalete listrado no degrau.
 */
import { C, tonDe } from './cores';
import { estandarte } from './castelo-fora';
import { acender } from './fogo';
import type { Objeto } from './mundo';
import type { Pincel } from './objetos';
import { Buf, h, manchas, mistura, rgb, ruido, type RGB } from './pixels';

const T = 16;
const cores = (...hex: string[]): RGB[] => hex.map(rgb);
/** A pedra do anfiteatro: arenito mais apagado que o do castelo (sombra funda … a quina com luz). */
const PEDRA = cores('#2c2218', '#4d3827', '#6e5236', '#8e663e', '#ad7d4b', '#c99a5a', '#e2b46a', '#f6d79c');
/** As tábuas do palco. */
const TABUA = cores('#3a1c08', '#743c13', '#9a531c', '#b86b25', '#d88127', '#ef9f34', '#f9c26a');
const OURO = cores('#2f1708', '#6f3107', '#b46918', '#df911c', '#f6ce4c', '#fff2a8');
const NOGUEIRA = cores('#281209', '#4e2a10', '#6c3f19', '#a96225', '#d59b46');
const VELUDO = cores('#3e0c06', '#7b2514', '#a8321a', '#c8482a', '#e46a44');
const BRONZE = cores('#1a1208', '#2e2010', '#4a3216', '#76481e', '#a8742e');
const VIDRO = cores('#8a4a12', '#b06b20', '#e0a031', '#f5cf5a', '#fbeea0', '#fffbe0');
const HERA = cores('#12280c', '#1f4a12', '#336a18', '#4f8a1e', '#7aae2c', '#a8cc44');
const MUSGO = rgb('#5a6a24');
const FLORES = cores('#f8f4e8', '#ee8cb4', '#d8342a', '#f08a2e', '#f4cc3e', '#a87ed8', '#e85a8a');
const PAPEL = cores('#8a6a3a', '#d8c08a', '#f4e6b8', '#fffbe6');

// --------------------------------------------------------------------------------------------- a planta de alturas

/** Quanto 1 de fundo sobe na tela. */
const Q = 0.5;
/** A largura do desenho (o pé de 9 ladrilhos e 8 px para cada lado: os pilares saem um pouco); o meio fica entre 79 e 80. */
const LARG = 160;
const ALTO = 115;
/** A fileira da tela do chão no meio do palco (D = 0). */
const CHAO = 89;
/** A altura do palco e de cada degrau da arquibancada. */
const ZS = 6;
const HZ = 4.5;
/** Quantas arquibancadas (a de cima é o passeio, junto do muro). */
const NT = 6;
/** Na frente disto as arquibancadas acabam (as paredes dos lados olham para o sul). */
const DCORTE = -12;

interface Anel {
  readonly rx: number;
  readonly rd: number;
  readonly n: number;
}
/** O anel `k` (pode ser quebrado: entre duas bordas): o 0 é a borda do palco; o k inteiro, a borda de fora da arquibancada k. */
const anelEm = (k: number): Anel => ({ rx: 44.5 + k * 2.4, rd: 36 + k * 7.66, n: 2 + k / NT });
const ANEIS: readonly Anel[] = Array.from({ length: NT + 1 }, (_, k) => anelEm(k));
/** Onde um ponto da arquibancada `j` fica entre a borda de dentro (0) e a de fora (1). */
function fracaoNoAssento(j: number, X: number, D: number): number {
  let a = j - 1;
  let b = j;
  for (let it = 0; it < 9; it++) {
    const m = (a + b) / 2;
    const r = anelEm(m);
    if (Math.pow(Math.abs(X) / r.rx, r.n) + Math.pow(Math.abs(D) / r.rd, r.n) > 1) a = m;
    else b = m;
  }
  return (a + b) / 2 - (j - 1);
}
const FORA = ANEIS[NT]!;
const ANEL_MURO: Anel = { rx: FORA.rx + 2.5, rd: FORA.rd + 6, n: 3 };
const ANEL_PARAPEITO: Anel = { rx: FORA.rx + 1.6, rd: FORA.rd + 3, n: 3 };
/** Os dois degraus da frente do palco (o de baixo, mais estreito). */
const ANEL_DEGRAU: Anel = { rx: ANEIS[0]!.rx + 2.5, rd: ANEIS[0]!.rd + 5, n: 2 };
const ANEL_DEGRAU2: Anel = { rx: ANEIS[0]!.rx + 5, rd: ANEIS[0]!.rd + 10, n: 2 };
const dentroDe = (a: Anel, X: number, D: number) => Math.pow(Math.abs(X) / a.rx, a.n) + Math.pow(Math.abs(D) / a.rd, a.n) <= 1;
/** O ângulo da superelipse de um ponto (0 no leste, π/2 no fundo, π no oeste). */
const angulo = (a: Anel, X: number, D: number) =>
  Math.atan2(Math.sign(D) * Math.pow(Math.abs(D) / a.rd, a.n / 2), Math.sign(X) * Math.pow(Math.abs(X) / a.rx, a.n / 2));

/**
 * O comprimento do arco NA TELA de cada anel, a partir do meio do fundo (positivo para o oeste): as juntas das pedras
 * ficam a passos iguais de pixel, nos lados (onde o anel desce quase de pé) como no fundo.
 */
const ARCOS = new Map<Anel, Float32Array>();
const PASSOS_DO_ARCO = 1024;
function arcoNaTela(a: Anel, X: number, D: number): number {
  let t = ARCOS.get(a);
  if (!t) {
    t = new Float32Array(PASSOS_DO_ARCO + 1);
    const ponto = (f: number): [number, number] => {
      const c = Math.cos(f);
      const s = Math.sin(f);
      return [a.rx * Math.sign(c) * Math.pow(Math.abs(c), 2 / a.n), -Q * a.rd * Math.sign(s) * Math.pow(Math.abs(s), 2 / a.n)];
    };
    let [px0, py0] = ponto(-Math.PI / 2);
    let soma = 0;
    for (let k = 1; k <= PASSOS_DO_ARCO; k++) {
      const [x1, y1] = ponto(-Math.PI / 2 + (2 * Math.PI * k) / PASSOS_DO_ARCO);
      soma += Math.hypot(x1 - px0, y1 - py0);
      t[k] = soma;
      px0 = x1;
      py0 = y1;
    }
    ARCOS.set(a, t);
  }
  // de −π/2 (o sul, pelo leste) a 3π/2 (o sul, pelo oeste): sem emenda nos lados
  const ind = (f: number) => {
    const g = f < -Math.PI / 2 ? f + 2 * Math.PI : f;
    return t![Math.max(0, Math.min(PASSOS_DO_ARCO, Math.round(((g + Math.PI / 2) / (2 * Math.PI)) * PASSOS_DO_ARCO)))]!;
  };
  return ind(angulo(a, X, D)) - ind(Math.PI / 2);
}

const NADA = 0;
const PALCO = 1;
const ASSENTO = 2;
const ESCADA = 3;
const MURO = 4;
const PILAR = 5;
const COLUNA = 6;
const POSTE = 7;
const URNA = 8;
const CANTO = 9;
const DEGRAU = 10;
const TOCO = 11;

/** A parte da planta (a de cima) e a arquibancada dela, devolvidas por `altura`. */
let MAT = NADA;
let NIVEL = 0;

/** O pilar grande: o pé (|X|, D), a altura e o meio da coluna quebrada. */
const PIL = { x0: 58, x1: 78, d0: -30, d1: -20, z: 59, cx: 68, cd: -25.5, rx: 7, rd: 4 } as const;

/** O alto da quina quebrada de uma coluna (ou de um toco): recortado, mais alto no fundo à esquerda. */
function quebra(dx: number, dd: number, base: number, s: number, forca = 1): number {
  const a = Math.atan2(dd, dx);
  return base + forca * (1.6 * Math.cos(3 * a + s) + 1.1 * Math.cos(5 * a + s * 2) + (h(Math.round(a * 3), s, 801) - 0.5) * 2.4) + dd * 0.25 - dx * 0.8;
}

function altura(X: number, D: number): number {
  const ax = Math.abs(X);
  let z = 0;
  MAT = NADA;
  NIVEL = 0;
  const por = (zz: number, m: number, n = 0) => {
    if (zz > z) {
      z = zz;
      MAT = m;
      NIVEL = n;
    }
  };
  let k = -1;
  for (let i = 0; i <= NT; i++) {
    if (dentroDe(ANEIS[i]!, X, D)) {
      k = i;
      break;
    }
  }
  if (k === 0) por(ZS, PALCO);
  else if (k > 0 && D >= DCORTE) {
    if (ax < 6) {
      // a escada: dois degraus em cada arquibancada
      const a = ANEIS[k - 1]!.rd;
      const f = (D - a) / (ANEIS[k]!.rd - a);
      por(ZS + (k - 1 + (f < 0.5 ? 0.5 : 1)) * HZ, ESCADA, k);
    } else por(ZS + k * HZ, ASSENTO, k);
  } else if (k < 0 && D >= DCORTE) {
    // o muro alto só no fundo, entre os pedestais dos cantos; nos lados, o parapeito baixo e fino (como na referência)
    if (ax < 46 && dentroDe(ANEL_MURO, X, D)) por(ZS + NT * HZ + 11, MURO);
    else if (dentroDe(ANEL_PARAPEITO, X, D)) por(ZS + NT * HZ + 2, MURO);
  }
  if (k < 0 && D < 0) {
    if (ax < 31 && dentroDe(ANEL_DEGRAU, X, D)) por(4, DEGRAU);
    else if (ax < 20 && dentroDe(ANEL_DEGRAU2, X, D)) por(2, DEGRAU);
  }
  // o pilar grande e a coluna quebrada em cima dele
  if (ax >= PIL.x0 && ax < PIL.x1 && D >= PIL.d0 && D <= PIL.d1) {
    por(PIL.z, PILAR);
    const dx = (ax - PIL.cx) / PIL.rx;
    const dd = (D - PIL.cd) / PIL.rd;
    if (dx * dx + dd * dd <= 1) por(quebra(dx * (X < 0 ? 1 : -1), dd, 77, X < 0 ? 1 : 2.3, 0.35), COLUNA);
  }
  // os pedestais das lanternas da frente, as urnas e os pedestais dos cantos do fundo
  if (ax >= 43 && ax < PIL.x0 && D >= -32 && D <= -24) por(22, POSTE);
  if (ax >= 31 && ax < 42 && D >= -38 && D <= -31) por(14, URNA);
  // (em cima do muro baixo dos lados: só a parte de cima aparece, como na referência)
  if (ax >= 44 && ax < 56 && D >= 58 && D <= 65) por(48, CANTO);
  // os dois tocos de pilar no alto da escada, em cima do muro
  if (ax >= 10 && ax < 16.5 && D >= FORA.rd - 2 && D <= FORA.rd + 6) por(quebra((ax - 13.25) / 3.25, (D - FORA.rd - 2) / 4, 48, X < 0 ? 4 : 5.5, 0.7), TOCO);
  return z;
}

// --------------------------------------------------------------------------------------------- o desenho

export function anfiteatro(p: Pincel, o: Objeto): void {
  const M = 2;
  const MT = 5;
  const W = LARG + 2 * M;
  const H = ALTO + MT + 2;
  const b = new Buf(W, H, p.noite, p.luar);
  const noite = p.noite;
  const px = (x: number, y: number, c: RGB, emite = false) => b.px(x + M, y + MT, c, 1, emite);

  // ---- 1. a planta vista coluna a coluna, da frente para o fundo
  const N = LARG * ALTO;
  const mat = new Uint8Array(N);
  const nivel = new Uint8Array(N);
  const topo = new Uint8Array(N);
  const fundo = new Float32Array(N);
  const alt = new Float32Array(N);
  for (let x = 0; x < LARG; x++) {
    const X = x + 0.5 - LARG / 2;
    let ymin = ALTO;
    for (let D = -44; D <= 94; D += 0.25) {
      const z = altura(X, D);
      const ys = CHAO - Q * D - z;
      const y0 = Math.max(0, Math.ceil(ys - 0.5));
      for (let y = y0; y < ymin; y++) {
        const i = y * LARG + x;
        const zp = CHAO - Q * D - (y + 0.5);
        mat[i] = MAT;
        nivel[i] = NIVEL;
        fundo[i] = D;
        alt[i] = Math.min(z, zp);
        topo[i] = z - zp < 0.6 ? 1 : 0;
      }
      if (y0 < ymin) ymin = y0;
    }
  }
  const Xde = (x: number) => x + 0.5 - LARG / 2;
  const em = (x: number, y: number) => (x >= 0 && y >= 0 && x < LARG && y < ALTO ? y * LARG + x : -1);
  const mesma = (i: number, j: number) => j >= 0 && mat[j] === mat[i] && nivel[j] === nivel[i] && topo[j] === topo[i];
  const pedra = (m: number) => m !== NADA && m !== PALCO;

  /** A pedra de cada parte: o bloco (a junta é onde ele muda) e o tom. */
  const chaveDoBloco = (i: number, x: number): number => {
    const X = Xde(x);
    const D = fundo[i]!;
    const z = alt[i]!;
    const m = mat[i]!;
    const n = nivel[i]!;
    if (m === ASSENTO) {
      // o assento e o espelho da arquibancada n ficam no anel n − 1: blocos de 10 px no assento e de 7 no espelho
      const s = arcoNaTela(ANEIS[n - 1]!, X, D);
      if (topo[i]) return Math.floor(s / 10 + (n % 2) * 0.5);
      const c = z - (ZS + (n - 1) * HZ) < HZ / 2 ? 0 : 1;
      return c * 1000 + Math.floor(s / 7 + c * 0.5 + n * 0.3);
    }
    if (m === ESCADA) return topo[i] ? (x < 80 ? 0 : 1) + Math.floor(D / 3.83) * 2 : Math.floor((z - ZS) / (HZ / 2)) * 2 + (x < 80 ? 0 : 1);
    if (m === MURO) {
      const s = arcoNaTela(FORA, X, D);
      if (topo[i]) return Math.floor(s / 9);
      const c = Math.floor((z - ZS - NT * HZ) / 3.7);
      return c * 1000 + Math.floor(s / 8 + c * 0.5);
    }
    if (m === PALCO) return topo[i] ? -1 : Math.floor(z / 2) * 1000 + Math.floor(arcoNaTela(ANEIS[0]!, X, D) / 8 + (Math.floor(z / 2) % 2) * 0.5);
    if (m === DEGRAU) return (topo[i] ? 0 : 500) + Math.floor(arcoNaTela(ANEL_DEGRAU, X, D) / 9 + (topo[i] ? 0 : 0.5));
    if (m === COLUNA) return topo[i] ? 0 : Math.floor((z - PIL.z) / 7);
    // os prismas: fiadas de pedra na face da frente, os blocos desencontrados
    const f = m === PILAR ? 5.5 : 4;
    if (topo[i]) return Math.floor((X + 80) / (m === PILAR ? 8 : 7));
    const c = Math.floor(z / f);
    return c * 1000 + Math.floor((X + 80 + (c % 2) * (m === PILAR ? 5 : 3.5)) / (m === PILAR ? 9 : 7));
  };
  const chaves = new Int32Array(N);
  for (let y = 0; y < ALTO; y++) for (let x = 0; x < LARG; x++) {
    const i = y * LARG + x;
    if (mat[i]) chaves[i] = chaveDoBloco(i, x);
  }

  /** Um tom da pedra com o bloco, o salpicado e o musgo. */
  const corDaPedra = (v: number, x: number, y: number, k: number, s: number, salpico = 1): RGB => {
    let c = tonDe(PEDRA, v + (h(k, s, 811) - 0.5) * 0.9 * salpico + (h(x >> 1, y >> 1, s + 1) - 0.5) * 0.55 * salpico);
    if (manchas(x, y, 8, s + 2) > 0.76) c = mistura(c, MUSGO, 0.3);
    return c;
  };

  // ---- 2. as cores
  for (let y = 0; y < ALTO; y++) {
    for (let x = 0; x < LARG; x++) {
      const i = y * LARG + x;
      const m = mat[i]!;
      if (m === NADA) continue;
      const X = Xde(x);
      const D = fundo[i]!;
      const z = alt[i]!;
      const cima = em(x, y - 1);
      const baixo = em(x, y + 1);
      const esq = em(x - 1, y);
      const k = chaves[i]!;
      const junta = (esq >= 0 && mesma(i, esq) && chaves[esq] !== k) || (cima >= 0 && mesma(i, cima) && chaves[cima] !== k);
      /** A luz vem da esquerda: o que olha para o oeste (a metade do leste) pega mais. */
      const lado = X / 56;
      const embaixoOutro = baixo < 0 || !mesma(i, baixo);
      const emCimaOutro = cima < 0 || !mesma(i, cima);
      let c: RGB;
      if (m === PALCO) {
        if (!topo[i]) {
          // o rebordo de pedra do palco: três fiadas, a de cima na sombra da borda das tábuas
          const v = emCimaOutro ? 1.4 : 4 + (Math.floor(z / 2) % 2) * 0.7;
          c = junta && !emCimaOutro ? PEDRA[1]! : corDaPedra(v - (embaixoOutro ? 0.8 : 0), x, y, k, 820);
        } else {
          // as tábuas: correm de leste a oeste, 4 px cada, as emendas desencontradas
          const r = Math.sqrt((X / ANEIS[0]!.rx) ** 2 + (D / ANEIS[0]!.rd) ** 2);
          const pl = Math.floor((D + 44) / 8);
          const L = 26 + Math.floor(h(pl, 0, 831) * 12);
          const bj = Math.floor((X + 80 + h(pl, 1, 831) * L) / L);
          const plCima = cima >= 0 && mat[cima] === PALCO && topo[cima] ? Math.floor((fundo[cima]! + 44) / 8) : pl;
          const bjEsq = Math.floor((X - 1 + 80 + h(pl, 1, 831) * L) / L);
          let v = 3 + (h(pl, bj, 832) - 0.5) * 1.3 + (ruido(X * 0.35, D * 2.2, 3, 833) - 0.5) * 1.1;
          if (plCima !== pl) v = 1;
          else if (bjEsq !== bj) v = 1.3;
          else if (cima >= 0 && mat[cima] === PALCO && topo[cima] && Math.floor((fundo[em(x, y - 2) >= 0 ? em(x, y - 2) : cima]! + 44) / 8) !== pl) v += 0.9;
          if (D > 0 && r > 0.95) v = Math.min(v, 1.8);
          if (D <= 0 && r > 0.955) v = embaixoOutro ? 5.2 : 2;
          c = tonDe(TABUA, v);
        }
      } else if (m === ASSENTO || m === ESCADA) {
        const escada = m === ESCADA;
        // o vizinho do lado do meio e o de fora: nos lados, onde o anel desce quase de pé, o bico do assento e a
        // sombra do fundo dele ficam de lado
        const proMeio = em(x < LARG / 2 ? x + 1 : x - 1, y);
        const praFora = em(x < LARG / 2 ? x - 1 : x + 1, y);
        if (topo[i] && !escada) {
          // nos lados, onde o anel desce quase de pé, a vista de 3/4 não mostra o espelho (ele olha para o meio): a
          // parte de dentro do assento faz as vezes dele (como na referência, que tem perspectiva); depois, o bico claro
          const n = nivel[i]!;
          const t = fracaoNoAssento(n, X, D);
          const lateral = Math.max(0, Math.min(1, (Math.abs(Math.cos(angulo(ANEIS[n - 1]!, X, D))) - 0.3) / 0.5));
          const espelho = 0.42 * lateral;
          let v = 5.1 + lado * 0.25;
          let bico = false;
          if (t < espelho) v = (t < espelho * 0.45 ? 2.2 : 2.9) + lado * 0.45;
          else if (t < espelho + 0.24 || embaixoOutro) {
            v = 7;
            bico = true;
          } else if (t > 0.86 || emCimaOutro || (praFora >= 0 && !mesma(i, praFora) && mat[praFora] !== ESCADA)) v = 3.9;
          c = junta && !bico ? PEDRA[3]! : corDaPedra(v, x, y, k, 841 + n, bico ? 0.4 : 0.8);
          if (proMeio >= 0 && mat[proMeio] === ESCADA) c = tonDe(PEDRA, 3);
        } else if (topo[i]) {
          let v = 5.6 + lado * 0.25;
          if (embaixoOutro) v = 7;
          else if (emCimaOutro) v = 3.9;
          c = junta && !embaixoOutro ? PEDRA[3]! : corDaPedra(v, x, y, k, 840, embaixoOutro ? 0.4 : 0.8);
        } else {
          // o espelho: a fileira de cima na sombra do bico, as duas fiadas (a de cima um pouco mais clara)
          const fiada = escada ? 1 : alt[i]! - (ZS + (nivel[i]! - 1) * HZ) < HZ / 2 ? 0 : 1;
          let v = (escada ? 2.6 : 2.2 + fiada * 0.6) + lado * 0.45;
          if (emCimaOutro) v = 1.1;
          else if (embaixoOutro) v -= 0.5;
          c = junta ? PEDRA[1]! : corDaPedra(v, x, y, k, escada ? 842 : 843 + nivel[i]!, 0.5);
        }
        // as bordas da escada: a linha escura dos dois lados
        if (escada && (Math.abs(X) > 5.2 || (esq >= 0 && mat[esq] !== ESCADA) || (em(x + 1, y) >= 0 && mat[em(x + 1, y)] !== ESCADA))) c = tonDe(PEDRA, topo[i] ? 2.4 : 1);
      } else if (m === MURO) {
        if (topo[i]) c = corDaPedra(emCimaOutro ? 6.6 : 5.4, x, y, k, 850);
        else {
          let v = 3.3 + lado * 0.3;
          if (emCimaOutro) v = 6;
          else if (cima >= 0 && mat[cima] === MURO && topo[cima]) v = 1.8;
          c = junta ? PEDRA[1]! : corDaPedra(v, x, y, k, 851);
        }
      } else if (m === COLUNA) {
        // a coluna canelada: o tom pela curva, as caneluras, os tambores
        const ax = Math.abs(X);
        const u = Math.max(-1, Math.min(1, ((X < 0 ? -ax : ax) - (X < 0 ? -PIL.cx : PIL.cx)) / PIL.rx));
        if (topo[i]) c = corDaPedra(emCimaOutro ? 7 : 6 - u * 0.6, x, y, 0, 860);
        else {
          const fl = ((Math.asin(u) / Math.PI) * 9 + 20) % 1;
          let v = 4.7 - u * 1.9 - u * u * 0.5;
          if (fl < 0.22) v -= 1.5;
          else if (fl > 0.55 && fl < 0.8) v += 0.5;
          if (junta) v = 1.8;
          if (Math.abs(u) > 0.92) v -= 1;
          c = corDaPedra(v, x, y, k, 861);
        }
      } else {
        // os prismas de pedra: o pilar, os pedestais, as urnas, os tocos e o degrau
        const prisma = m !== DEGRAU;
        if (topo[i]) c = corDaPedra(emCimaOutro ? 6.8 : embaixoOutro ? 6.4 : 5.6, x, y, k, 870 + m);
        else {
          // o tom da face: a luz da esquerda escurece a direita de cada peça
          let lx = 0;
          for (let d = 1; d < 30 && prisma; d++) {
            const j = em(x - d, y);
            if (j < 0 || mat[j] !== m || topo[j]) {
              lx = d;
              break;
            }
          }
          let rx = 0;
          for (let d = 1; d < 30 && prisma; d++) {
            const j = em(x + d, y);
            if (j < 0 || mat[j] !== m || topo[j]) {
              rx = d;
              break;
            }
          }
          let v = 3.9 + (prisma ? ((rx - lx) / Math.max(4, rx + lx)) * 0.9 : 0);
          if (lx === 1) v += 1;
          if (rx === 1) v -= 1.1;
          if (emCimaOutro) v = 6.2;
          // as molduras do pilar: a cornija em cima e o rodapé embaixo
          if (m === PILAR) {
            const zt = PIL.z - z;
            if (zt < 1) v = 6.5;
            else if (zt < 2) v = 2.2;
            else if (zt < 4) v = 5.2;
            else if (zt < 5) v = 1.6;
            else if (z < 1) v = 2;
            else if (z < 4) v = 5;
            else if (z < 5) v = 2;
          }
          // a cornija dos pedestais: o friso claro e a sombra embaixo dele
          if ((m === POSTE || m === URNA || m === CANTO) && z > (m === URNA ? 11 : m === POSTE ? 19 : 43)) v = z > (m === URNA ? 12.5 : m === POSTE ? 20.5 : 44.5) ? 6.3 : 2;
          c = junta && v > 2.5 && v < 6 ? PEDRA[1]! : corDaPedra(v, x, y, k, 880 + m);
        }
      }
      px(x, y, c);
    }
  }

  // o traço escuro em volta das peças da frente (pilares, colunas, pedestais, urnas, tocos) sobre o que fica atrás
  const PECAS = [PILAR, COLUNA, POSTE, URNA, CANTO, TOCO];
  for (let y = 0; y < ALTO; y++) {
    for (let x = 0; x < LARG; x++) {
      const m = mat[y * LARG + x]!;
      if (m === NADA || PECAS.includes(m)) continue;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
        const j = em(x + dx, y + dy);
        if (j >= 0 && PECAS.includes(mat[j]!)) {
          px(x, y, C.tinta);
          break;
        }
      }
    }
  }

  // ---- 3. a hera e as flores na pedra
  const naPedra = (x: number, y: number) => {
    const i = em(x, y);
    return i >= 0 && pedra(mat[i]!);
  };
  const folha = (x: number, y: number, v: number) => {
    if (naPedra(x, y)) px(x, y, tonDe(HERA, v));
  };
  /** Um tufo de folhas (luz no alto à esquerda). */
  const tufo = (x: number, y: number, s: number) => {
    const grande = h(x, y, s) > 0.45;
    const pts: (readonly [number, number, number])[] = [[0, 0, 3], [1, 0, 2], [-1, 0, 4], [0, 1, 1], [0, -1, 4], [1, 1, 1]];
    if (grande) pts.push([-1, -1, 5], [2, 0, 2], [-1, 1, 2], [1, -1, 3], [2, 1, 1]);
    for (const [dx, dy, v] of pts) folha(x + dx, y + dy, v);
  };
  /** Um ramo de hera que pende (ou sobe), com as folhas. */
  const ramo = (x: number, y0: number, n: number, s: number, desce = true) => {
    let xx = x;
    for (let k = 0; k < n; k++) {
      const y = desce ? y0 + k : y0 - k;
      if (h(k, s, 890) < 0.3) xx += h(k, s, 891) < 0.5 ? -1 : 1;
      folha(xx, y, 1);
      if (h(k, s, 892) < 0.55) tufo(xx + (h(k, s, 893) < 0.5 ? -1 : 1), y, s + k);
    }
  };
  // ao longo da escada, dos dois lados
  for (let j = 1; j < NT; j++) {
    for (const lado of [-1, 1]) {
      const s = j * 7 + (lado > 0 ? 3 : 0);
      if (h(j, s, 900) < 0.42) continue;
      const x = lado < 0 ? 73 - Math.floor(h(j, s, 901) * 4) : 86 + Math.floor(h(j, s, 901) * 4);
      const y = Math.round(CHAO - Q * (ANEIS[j]!.rd - 2) - ZS - j * HZ) - 1;
      ramo(x, y, 4 + Math.floor(h(j, s, 902) * 6), s);
    }
  }
  // tufos soltos pelas arquibancadas, os muros e os pilares
  for (let y = 4; y < ALTO - 6; y += 3) {
    for (let x = 1; x < LARG - 1; x += 4) {
      const xx = x + Math.floor(h(x, y, 910) * 4);
      const yy = y + Math.floor(h(x, y, 911) * 3);
      if (!naPedra(xx, yy)) continue;
      const m = mat[em(xx, yy)]!;
      // mais nos lados que no meio (a referência deixa o meio das arquibancadas limpo)
      const nosLados = Math.min(1, Math.abs(Xde(xx)) / 50);
      const chance = m === ASSENTO ? 0.04 + nosLados * 0.1 : m === PILAR || m === COLUNA ? 0.1 : m === MURO ? 0.16 : 0.06;
      if (manchas(xx, yy, 14, 912) * h(xx, yy, 913) > 1 - chance * 2.2) tufo(xx, yy, xx * 3 + yy);
    }
  }
  // a hera que sobe pelos pilares (no canto de dentro) e envolve o pé da coluna
  for (const [x, s] of [[20, 1], [139, 2], [3, 3], [156, 4]] as const) ramo(x, 103, 18 + (s % 2) * 16, s * 11, false);
  for (const x of [11, 148]) for (let k = 0; k < 7; k++) tufo(x + k * 2 - 6 + (k % 2), 44 + (k % 3), x + k);
  // a hera que cai do capitel pela frente e pelos cantos dos pilares, e a dos pedestais e das urnas
  for (const [x, n, s] of [[4, 14, 21], [18, 9, 22], [141, 12, 23], [155, 16, 24]] as const) ramo(x, 50, n, s);
  for (const [x, y, s] of [[24, 90, 31], [36, 96, 32], [123, 94, 33], [135, 88, 34], [39, 100, 35], [120, 101, 36], [26, 20, 37], [133, 22, 38]] as const) tufo(x, y, s);

  // as flores plantadas em cima do muro do fundo (dos lados dos tocos)
  for (let x = 0; x < LARG; x++) {
    const ax = Math.abs(Xde(x));
    if (ax < 19 || ax > 44) continue;
    let yt = -1;
    for (let y = 0; y < ALTO; y++) {
      const i = y * LARG + x;
      if (mat[i] === MURO) {
        yt = y;
        break;
      }
      if (mat[i]) break;
    }
    if (yt < 0) continue;
    const pontas = Math.min(ax - 19, 44 - ax);
    const alto = Math.round(Math.min(2 + pontas * 0.6, 3 + manchas(x, 0, 5, 920) * 3));
    for (let y = yt - alto; y <= yt + 1; y++) {
      const t = (y - (yt - alto)) / (alto + 1);
      const fl = h(x, y, 921);
      let c = tonDe(HERA, 4 - t * 2.6 + (h(x >> 1, y, 922) - 0.5) * 1.6);
      if (t < 0.8 && fl > 0.45) c = FLORES[Math.floor(h(x >> 1, y, 923) * FLORES.length)]!;
      px(x, y, c);
    }
    // os ramos que caem pela face do muro
    if (h(x, 0, 924) > 0.86) ramo(x, yt + 2, 3 + Math.floor(h(x, 0, 925) * 5), x);
  }

  // ---- 4. o capitel dos pilares (mais largo que o corpo, as volutas nos cantos), o rodapé e os estandartes
  const capitel = (x0: number, x1: number) => {
    const yTopo = Math.round(CHAO - Q * PIL.d1 - PIL.z);
    const yFrente = Math.round(CHAO - Q * PIL.d0 - PIL.z);
    for (let y = yTopo; y <= yFrente + 4; y++) {
      for (let x = x0; x <= x1; x++) {
        const i = em(x, y);
        // não pinta por cima da coluna (que fica no meio do tampo)
        if (i >= 0 && mat[i] === COLUNA) continue;
        let v: number;
        if (y < yFrente) v = 5.6 + (x === x0 ? 0.8 : x === x1 ? -1 : 0) + (y === yTopo ? 0.6 : 0);
        else v = [6.6, 5.2, 3.4, 1.4, 4.4][y - yFrente]! + (x === x0 ? 0.6 : x === x1 ? -1.2 : 0);
        const junta = y < yFrente && (x - x0) % 8 === 0 && x !== x0;
        px(x, y, junta ? PEDRA[3]! : corDaPedra(v, x, y, Math.floor((x - x0) / 8), 960, 0.5));
      }
    }
    // as volutas: um caracol em cada canto, embaixo da cornija
    for (const [vx, d] of [[x0 + 1, 1], [x1 - 1, -1]] as const) {
      for (const [dx, dy, v] of [[0, 0, 5.6], [d, 0, 4.6], [d, 1, 3], [0, 2, 3.4], [-d, 1, 5], [0, 1, 1.4]] as const) px(vx + dx, yFrente + 4 + dy, tonDe(PEDRA, v));
    }
    // o rodapé: um friso mais largo no pé
    for (let x = x0 + 1; x <= x1 - 1; x++) {
      px(x, 100, tonDe(PEDRA, x === x0 + 1 ? 6.4 : 5.6));
      px(x, 101, tonDe(PEDRA, 2));
    }
  };
  capitel(0, 23);
  capitel(LARG - 24, LARG - 1);
  for (const ex of [7, LARG - 7 - 9]) estandarte(b, ex + M, 54 + MT, 9, 23);

  // ---- 5. as lanternas (nos pedestais da frente e nos dos cantos do fundo)
  const lanterna = (cx: number, yb: number) => {
    const fe = (x: number, y: number, v: number) => px(cx + x, yb + y, tonDe(BRONZE, v));
    // o pé, o fundo e a aba de baixo
    for (let x = -2; x <= 2; x++) fe(x, 0, 2 - (x > 0 ? 1 : 0));
    for (let x = -4; x <= 4; x++) fe(x, -1, x < -2 ? 3 : 1.6);
    for (let x = -5; x <= 5; x++) fe(x, -2, x < -3 ? 3.4 : 2.2);
    // o corpo: três vidraças (a do meio de frente), os montantes de bronze
    for (let y = -7; y <= -3; y++) {
      for (let x = -4; x <= 4; x++) {
        const ax = Math.abs(x);
        if (ax === 4) fe(x, y, x < 0 ? 3 : 1);
        else if (ax === 2) fe(x, y, x < 0 ? 3.6 : 2);
        else {
          const meio = ax < 2;
          const v = meio ? 4.6 - Math.abs(y + 5) * 0.7 - (x > 0 ? 0.3 : 0) : 2.3 - (x > 0 ? 0.6 : 0) - Math.abs(y + 5) * 0.3;
          px(cx + x, yb + y, tonDe(VIDRO, v + (noite ? 0.8 : 0)), true);
        }
      }
    }
    px(cx, yb - 5, VIDRO[5]!, true);
    // a aba, o telhado em pirâmide e o pináculo
    for (let x = -5; x <= 5; x++) fe(x, -8, x < -3 ? 3.6 : 1.4);
    for (let x = -4; x <= 4; x++) fe(x, -9, x < -1 ? 3.4 : 2.2);
    for (let x = -3; x <= 3; x++) fe(x, -10, x < 0 ? 3.2 : 2);
    for (let x = -1; x <= 1; x++) fe(x, -11, x < 0 ? 4 : 2.2);
    px(cx, yb - 12, OURO[3]!);
    px(cx, yb - 13, OURO[4]!);
    if (noite) {
      for (let x = -5; x <= 5; x++) px(cx + x, yb - 8, mistura(BRONZE[2]!, C.luzQuente, 0.45), true);
      acender(b, cx + M, yb - 5 + MT, 'luz', 0, 0, 0.5, 20);
    }
    b.brilho(cx + M + 0.5, yb - 5 + MT, noite ? 20 : 12, C.luzQuente, noite ? 0.4 : 0.22, true);
  };
  for (const cx of [30, LARG - 1 - 30]) {
    lanterna(cx, 80);
    lanterna(cx, 11);
  }

  // ---- 6. as urnas floridas (montes de flores em cima das duas urnas)
  for (const cx of [43.5, LARG - 43.5]) {
    const cy = 90;
    for (let y = cy - 9; y <= cy + 1; y++) {
      for (let x = Math.floor(cx - 8); x <= Math.ceil(cx + 8); x++) {
        const dx = (x + 0.5 - cx) / 6.6;
        const dy = (y + 0.5 - cy) / 8.5;
        const d = dx * dx + dy * dy + (h(x, y, 930) - 0.5) * 0.22;
        if (d > 1 || y > cy + 1) continue;
        const fl = h(x, y, 931);
        const v = 4.2 - (dy + 1) * 1.4 - dx * 0.8 + (h(x >> 1, y >> 1, 932) - 0.5) * 1.6;
        px(x, y, fl > 0.6 && dy < 0.6 ? FLORES[Math.floor(h(x, y, 933) * FLORES.length)]! : tonDe(HERA, v));
      }
    }
  }

  // ---- 7. no palco: a harpa, a estante com o livro e o banco
  /** Desenha uma peça num quadro à parte, com o contorno dela, e cola no palco. */
  const peca = (w: number, hh: number, x0: number, y0: number, pintar: (q: Buf) => void) => {
    const q = new Buf(w + 2, hh + 2, noite, p.luar);
    pintar(q);
    q.contorno(C.tinta);
    for (let y = 0; y < q.hgt; y++) {
      for (let x = 0; x < q.w; x++) {
        const j = (y * q.w + x) * 4;
        if (!q.d[j + 3]) continue;
        const bx = x0 - 1 + x + M;
        const by = y0 - 1 + y + MT;
        if (!b.dentro(bx, by)) continue;
        b.d.set(q.d.subarray(j, j + 4), (by * W + bx) * 4);
      }
    }
  };
  /** A sombra de uma peça no palco (escurece as tábuas embaixo dela). */
  const sombraNoPalco = (cx: number, cy: number, rx: number, ry: number) => {
    for (let y = Math.floor(cy - ry); y <= cy + ry; y++) {
      for (let x = Math.floor(cx - rx); x <= cx + rx; x++) {
        const d = ((x + 0.5 - cx) / rx) ** 2 + ((y + 0.5 - cy) / ry) ** 2;
        const i = em(x, y);
        if (d <= 1 && i >= 0 && mat[i] === PALCO) b.tom(x + M, y + MT, -0.35 * (d < 0.5 ? 1 : 1.5 - d));
      }
    }
  };
  sombraNoPalco(60, 81, 9, 2.4);
  sombraNoPalco(81, 83, 5, 1.6);
  sombraNoPalco(107, 83, 16, 2.6);
  // a harpa: a caixa de ressonância inclinada à esquerda, o pescoço curvo com a voluta, a coluna à direita, as cordas
  peca(17, 27, 49, 55, (q) => {
    const P = (x: number, y: number, v: number) => q.px(x + 1, y + 1, tonDe(OURO, v));
    // o arco de cima (o pescoço), da caixa (à esquerda) até a coluna, e os dois braços que se fecham na base
    const pescoco = (x: number) => 1 + 5.5 * ((x - 8) / 7) ** 2;
    const caixa = (y: number) => 1 + (y - 7) * 0.33;
    const coluna = (y: number) => 15 - (y - 6) * 0.31;
    // as cordas (atrás de tudo): de pé, do pescoço até onde um braço as encontra
    for (let x = 4; x <= 12; x += 2) {
      const pe = Math.min(22, 7 + (x - 1) / 0.33, 6 + (15 - x) / 0.31);
      for (let y = Math.ceil(pescoco(x)) + 2; y <= pe; y++) q.px(x + 1, y + 1, (y + x) % 5 === 0 ? OURO[5]! : rgb('#c09868'));
    }
    for (let y = 6; y <= 22; y++) {
      // a caixa de ressonância: 3 px (4 embaixo), a luz no lado de fora
      const xc = Math.round(caixa(y));
      const larg = y > 15 ? 4 : 3;
      for (let k = 0; k < larg; k++) P(xc + k, y, k === 0 ? 4.8 : k === larg - 1 ? 1.6 : 3.4);
      // a coluna: 2 px
      const xr = Math.round(coluna(y));
      P(xr, y, 4.2);
      P(xr + 1, y, 1.8);
    }
    for (let x = 1; x <= 15; x++) {
      const yc = Math.round(pescoco(x));
      P(x, yc, 4.9);
      P(x, yc + 1, 3.2);
      if (x > 2 && x < 14) P(x, yc + 2, 1.6);
    }
    // a voluta no alto à esquerda e a cabeça da coluna
    for (const [x, y, v] of [[0, 6, 3.6], [0, 7, 3.4], [1, 8, 2.6], [2, 8, 3], [2, 7, 1.2], [1, 6, 4.6], [-1, 7, 2.4]] as const) P(x + 1, y, v);
    for (const [x, y, v] of [[14, 4, 4.6], [15, 4, 3.6], [16, 5, 2.4], [16, 6, 1.8]] as const) P(x, y, v);
    // a base com os pés em voluta
    for (let x = 2; x <= 14; x++) {
      P(x, 23, x < 4 || x > 12 ? 3.4 : 4.6);
      P(x, 24, x < 4 || x > 12 ? 1.8 : 3);
    }
    for (const [x, y, v] of [[2, 25, 2.4], [3, 25, 3], [13, 25, 2.4], [14, 25, 2], [1, 24, 2.6], [15, 24, 1.8], [6, 22, 3.6], [11, 22, 2.4]] as const) P(x, y, v);
  });
  // a estante: o livro aberto no apoio, o pé e os três pés
  peca(11, 15, 75, 68, (q) => {
    const P = (x: number, y: number, c: RGB) => q.px(x + 1, y + 1, c);
    for (let x = 0; x <= 10; x++) {
      const meio = x === 5;
      const arco = x === 0 || x === 10 ? 1 : 0;
      for (let y = arco; y <= 4; y++) {
        let c = PAPEL[x < 5 ? 2 : 3]!;
        if (meio) c = PAPEL[0]!;
        else if (y === 4 || x === 0 || x === 10) c = PAPEL[1]!;
        else if ((y === 1 || y === 3) && x % 4 !== 0 && x !== 4 && x !== 6) c = mistura(PAPEL[0]!, PAPEL[2]!, 0.35);
        P(x, y, c);
      }
    }
    for (let x = 0; x <= 10; x++) P(x, 5, tonDe(NOGUEIRA, x < 5 ? 3 : 2));
    for (let y = 6; y <= 12; y++) {
      P(5, y, tonDe(NOGUEIRA, 3));
      P(6, y, tonDe(NOGUEIRA, 1));
    }
    for (const [x, y] of [[4, 12], [3, 13], [2, 14], [7, 12], [8, 13], [9, 14], [5, 13], [6, 13]] as const) P(x, y, tonDe(NOGUEIRA, x < 5 ? 3 : 1.5));
  });
  // o banco: o encosto com os balaústres e os pináculos dourados, o assento de veludo, os braços e os pés
  peca(30, 23, 91, 60, (q) => {
    const P = (x: number, y: number, c: RGB) => q.px(x + 1, y + 1, c);
    const Nv = (x: number, y: number, v: number) => P(x, y, tonDe(NOGUEIRA, v));
    // o encosto: os balaústres entre os trilhos
    for (let x = 2; x <= 27; x++) {
      const sec = x < 10 ? 0 : x < 19 ? 1 : 2;
      const arco = Math.round(Math.sin((((x - [2, 10, 19][sec]!) / 8) * Math.PI)) * 1.2);
      Nv(x, 3 - arco, 4);
      Nv(x, 4 - arco, 3);
      Nv(x, 5 - arco, 1.6);
      for (let y = 6 - arco; y <= 9; y++) {
        if ((x - [2, 10, 19][sec]!) % 2 === 1) Nv(x, y, y === 6 - arco ? 3.4 : 2.6);
        else P(x, y, (y + x) % 3 === 0 ? VELUDO[0]! : NOGUEIRA[0]!);
      }
      Nv(x, 10, 3.6);
    }
    // os montantes com os pináculos (os das pontas descem até o chão)
    for (const [x, ponta] of [[1, true], [10, false], [19, false], [28, true]] as const) {
      for (let y = 2; y <= (ponta ? 21 : 10); y++) {
        Nv(x, y, 3.8);
        Nv(x + 1, y, 1.8);
      }
      P(x, 1, OURO[3]!);
      P(x + 1, 1, OURO[2]!);
      P(x, 0, OURO[4]!);
      P(x + 1, 0, OURO[3]!);
    }
    // o assento: duas almofadas de veludo com o debrum dourado
    for (let y = 11; y <= 15; y++) {
      for (let x = 2; x <= 27; x++) {
        let v = y === 11 ? 4 : y === 12 ? 3.4 : y === 15 ? 1.4 : 2.4;
        if (x === 14 || x === 15) v = y === 11 ? 3 : 1.2;
        if (x === 2 || x === 27) v -= 0.8;
        P(x, y, tonDe(VELUDO, v));
      }
    }
    for (let x = 2; x <= 27; x++) P(x, 16, x === 14 || x === 15 ? OURO[1]! : OURO[x < 14 ? 3 : 2]!);
    // os braços em voluta e a frente de madeira
    for (const x0 of [0, 26]) {
      for (let x = x0; x <= x0 + 3; x++) {
        Nv(x, 8, 4.2);
        Nv(x, 9, 3);
      }
      Nv(x0 + (x0 ? 3 : 0), 10, 2);
    }
    for (let x = 1; x <= 28; x++) {
      Nv(x, 17, 3.6);
      Nv(x, 18, 2.4);
      Nv(x, 19, 1.2);
    }
    for (const x of [2, 14, 27]) for (let y = 20; y <= 21; y++) Nv(x, y, x === 27 ? 1.6 : 3);
  });

  // ---- 8. as moitas ao pé dos pilares
  for (const [mx, my, r, s] of [[3, 104, 5, 1], [LARG - 4, 104, 5, 2], [21, 106, 3.4, 3], [LARG - 22, 106, 3.4, 4]] as const) {
    for (let y = Math.floor(my - r * 1.2); y <= my + 1; y++) {
      for (let x = Math.floor(mx - r - 1); x <= Math.ceil(mx + r + 1); x++) {
        const d = Math.hypot((x + 0.5 - mx) / r, (y + 0.5 - my) / (r * 1.1)) + (h(x, y, 940 + s) - 0.5) * 0.3;
        if (d > 1 || y > my + 1) continue;
        const fl = h(x, y, 945 + s);
        const v = 4.4 - d * 1.8 - (x + 0.5 - mx) * 0.2 + (y - my) * -0.1 + (h(x >> 1, y >> 1, 950 + s) - 0.5) * 1.4;
        px(x, y, fl > 0.92 && d < 0.8 ? FLORES[s % FLORES.length]! : tonDe(HERA, v));
      }
    }
  }

  // ---- 9. em obras: o cavalete listrado no degrau
  if (o.estado === 'obras') {
    for (const lx of [62, LARG - 63]) {
      b.linha(lx - 2 + M, 112 + MT, lx + M, 99 + MT, tonDe(C.madeira, 2));
      b.linha(lx + 2 + M, 112 + MT, lx + M, 99 + MT, tonDe(C.madeira, 1));
    }
    for (let y = 101; y <= 104; y++) {
      for (let x = 58; x <= LARG - 59; x++) {
        const borda = y === 101 || y === 104;
        px(x, y, borda ? C.tinta : ((x - y) >> 2) % 2 === 0 ? rgb('#d9a441') : C.tinta);
      }
    }
  }

  // ---- 10. à noite, a luz das lanternas no palco
  if (noite) {
    for (const cx of [30, LARG - 1 - 30]) b.brilho(cx + M + 0.5, 82 + MT, 34, C.luzQuente, 0.26);
  }

  b.contorno(C.tinta);
  const base = (o.y + o.h) * T - 1;
  const meio = o.x * T + (o.w * T) / 2;
  // o pé do degrau de baixo (a fileira 112 do desenho) fica na última fileira do pé do objeto
  p.chao.sombra(meio + 6, base - 4, 84, 7, 0.26);
  if (noite) for (const dx of [-50, 50]) p.chao.brilho(meio + dx, base - 2, 40, C.luzQuente, 0.4);
  p.sprites.push({ x: meio - LARG / 2 - M, y: base - 1 - 112 - MT, base, buf: b });
}
