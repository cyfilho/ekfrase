// SPDX-License-Identifier: MPL-2.0

/**
 * O chão das cenas, pixel a pixel. Pátio: cada pixel sabe que solo é (grama, terra, pedra, muralha,
 * mata, trigo, água); entre solos macios a fronteira é irregular (ruído), como no desenho à mão.
 * Depois vêm os detalhes (tufos, flores, pedrinhas, lajes, ameias, sebes, canteiros) e as sombras ao
 * pé das paredes. Interiores: parede do fundo alta com janelas e lambri, chão de lajes ou tábuas,
 * tapetes com barra e franja, faixas de luz das janelas.
 */
import { C, tonDe } from './cores';
import { altura, ladrilho, largura, type Cena } from './mundo';
import { TERRENOS } from './central';
import { lajeDoAdro, meioFio, naPraca, pedraDaPraca, pombos } from './piso';
import { canteiros, mascaraDaSebe, saibro, sebes } from './jardim';
import { vela } from './fogo';
import { Buf, h, luz, manchas, mistura, rgb, ruido, type RGB } from './pixels';

export const T = 16;
/** Dentro de casa o luar pesa menos: as velas e lareiras deixam tudo mais quente. */
export const LUAR_DENTRO = 0.5;

const GRAMA = 0;
const TERRA = 1;
const CALCADA = 2;
const MURO = 3;
const MATA = 4;
const TRIGO = 5;
const AGUA = 6;
const PORTAO = 7;
/** O saibro dos caminhos dos jardins (A2-8, `j`). */
const SAIBRO = 8;
const MACIO = [true, true, false, false, true, true, true, false, false];

function soloDe(l: string): number {
  switch (l) {
    case 'c':
      return TERRA;
    case 'p':
      return CALCADA;
    case 'o':
      return PORTAO;
    case 'm':
      return MURO;
    case 'F':
      return MATA;
    case 'w':
      return TRIGO;
    case 'l':
      return AGUA;
    case 'j':
      return SAIBRO;
    default:
      return GRAMA;
  }
}

/** O chão do pátio. */
export function chaoPatio(cena: Cena, noite: boolean): Buf {
  const L = largura(cena);
  const A = altura(cena);
  const W = L * T;
  const H = A * T;
  const b = new Buf(W, H, noite);
  // 1. que solo é cada pixel (fronteira irregular entre solos macios)
  const K = new Uint8Array(W * H);
  const solo = (tx: number, ty: number) => soloDe(ladrilho(cena, tx, ty));
  // os terrenos do castelo central (o pátio): a praça e a avenida (A2-7)
  const terrenos = cena.id === 'patio' && L === TERRENOS.L;
  const pr = TERRENOS.praca;
  const av = TERRENOS.avenida;
  for (let Y = 0; Y < H; Y++) {
    for (let X = 0; X < W; X++) {
      const tx = Math.floor(X / T);
      const ty = Math.floor(Y / T);
      let k = solo(tx, ty);
      // A2-7: a praça do chafariz é uma elipse (pixel a pixel), com as bocas retas das duas avenidas
      if (terrenos && tx >= pr.x && tx < pr.x + pr.w && ty >= pr.y && ty < pr.y + pr.h && (k === CALCADA || k === GRAMA)) {
        const boca = tx >= av.x && tx < av.x + av.w && (ty === pr.y || ty === pr.y + pr.h - 1);
        k = naPraca(X, Y) || (boca && k === CALCADA) ? CALCADA : GRAMA;
      }
      if (MACIO[k]) {
        const jx = (ruido(X, Y, 7, 21) - 0.5) * 9;
        const jy = (ruido(X, Y, 7, 22) - 0.5) * 9;
        const k2 = solo(Math.floor((X + jx) / T), Math.floor((Y + jy) / T));
        if (MACIO[k2]) k = k2;
      }
      K[Y * W + X] = k;
    }
  }
  const k = (X: number, Y: number) => (X < 0 || Y < 0 || X >= W || Y >= H ? MATA : K[Y * W + X]!);
  /** Distância (até `max`) do pixel ao solo diferente mais perto. */
  const borda = (X: number, Y: number, max: number, igual: (s: number) => boolean): number => {
    for (let r = 1; r <= max; r++) {
      for (let d = -r; d <= r; d++) {
        if (!igual(k(X + d, Y - r)) || !igual(k(X + d, Y + r)) || !igual(k(X - r, Y + d)) || !igual(k(X + r, Y + d))) return r;
      }
    }
    return max + 1;
  };

  const centroX = W / 2;
  const centroY = (6 + 30) * T * 0.5;
  // 2. a cor de base de cada pixel
  for (let Y = 0; Y < H; Y++) {
    for (let X = 0; X < W; X++) {
      const s = K[Y * W + X]!;
      const tx = Math.floor(X / T);
      const ty = Math.floor(Y / T);
      const x = X - tx * T;
      const y = Y - ty * T;
      let cor: RGB;
      if (s === GRAMA) {
        const perto = borda(X, Y, 2, (q) => q === GRAMA || q === MATA);
        const v = 2.3 + (manchas(X, Y, 46, 31) - 0.5) * 3 + (h(X, Y, 32) - 0.5) * 1.1;
        cor = tonDe(C.grama, v);
        // margem do lago: lama e areia
        if (perto <= 2 && borda(X, Y, 2, (q) => q !== AGUA) <= 2) cor = perto === 1 ? C.areia[0]! : C.areia[1]!;
      } else if (s === TERRA) {
        const perto = borda(X, Y, 2, (q) => q === TERRA || q === PORTAO || q === CALCADA);
        const v = 2.2 + (manchas(X, Y, 20, 33) - 0.5) * 2.2 + (h(X, Y, 34) - 0.5) * 0.9;
        cor = tonDe(C.terra, perto === 1 ? 0.6 : perto === 2 ? v - 0.9 : v);
      } else if (s === CALCADA) {
        if (terrenos) {
          // A2-7: as lajes de arenito do adro e das avenidas, as pedras em anéis da praça e o meio-fio (`piso.ts`)
          const praca = naPraca(X, Y);
          cor = praca ? pedraDaPraca(X, Y) : lajeDoAdro(X, Y);
          if (!praca) {
            const perto = borda(X, Y, 3, (q) => q === CALCADA || q === PORTAO || q === MURO);
            if (perto <= 3) {
              const deitada = k(X, Y - perto) !== CALCADA || k(X, Y + perto) !== CALCADA;
              cor = meioFio(perto, deitada ? X : Y, X, Y);
            }
          }
        } else {
          cor = pedraRedonda(X, Y);
          // meio-fio onde o calçamento encontra a grama
          const perto = borda(X, Y, 2, (q) => q === CALCADA || q === PORTAO || q === MURO);
          if (perto === 1) cor = C.pedra[1]!;
          else if (perto === 2) cor = luz(C.pedra[4]!, (h(X >> 2, Y >> 2, 35) - 0.5) * 0.15);
        }
      } else if (s === PORTAO) {
        // a passagem do portão: lajes mornas, na sombra da abóbada (mais escuro para dentro)
        const fundo = Math.max(0, Math.min(1, 1 - (Y - (cena.muralha?.portao ?? 28) * T) / (4 * T)));
        cor = luz(mistura(lajeIrregular(X, Y), rgb('#a8804f'), 0.6), -0.04 - fundo * 0.3);
      } else if (s === MURO) {
        cor = muralha(cena, X, Y, tx, ty, x, y, centroX, centroY);
      } else if (s === MATA) {
        const v = 1.4 + (manchas(X, Y, 18, 37) - 0.5) * 2 + (h(X, Y, 38) - 0.5);
        cor = tonDe(C.mata, v);
        if (h(X, Y, 39) > 0.985) cor = C.terra[2]!;
      } else if (s === TRIGO) {
        cor = trigo(X, Y, k);
      } else if (s === SAIBRO) {
        // A2-8: o saibro dos jardins, com a fileira de seixos onde acaba (`jardim.ts`)
        const perto = borda(X, Y, 3, (q) => q === SAIBRO);
        const deitada = k(X, Y - perto) !== SAIBRO || k(X, Y + perto) !== SAIBRO;
        cor = saibro(X, Y, perto, deitada ? X : Y);
      } else {
        cor = agua(X, Y, borda(X, Y, 6, (q) => q === AGUA));
      }
      b.px(X, Y, cor);
    }
  }

  // 3. detalhes do chão: tufos, flores, pedrinhas
  for (let cy = 0; cy < H; cy += 5) {
    for (let cx = 0; cx < W; cx += 5) {
      const X = cx + Math.floor(h(cx, cy, 40) * 5);
      const Y = cy + Math.floor(h(cx, cy, 41) * 5);
      const s = k(X, Y);
      const r = h(cx, cy, 42);
      if (s === GRAMA && k(X, Y + 2) === GRAMA && k(X - 1, Y) === GRAMA && k(X + 1, Y) === GRAMA) {
        const florida = ladrilho(cena, Math.floor(X / T), Math.floor(Y / T)) === 'b';
        if (r < (florida ? 0.42 : 0.05)) flor(b, X, Y, C.flores[Math.floor(h(cx, cy, 43) * C.flores.length)]!);
        else if (r < 0.62) tufo(b, X, Y, h(cx, cy, 44));
        else if (r > 0.985) pedrinha(b, X, Y);
      } else if (s === TERRA && r < 0.18) pedrinha(b, X, Y);
      else if (s === MATA && r < 0.25) tufo(b, X, Y, 0.1);
    }
  }
  // tufos de grama invadindo a borda da trilha
  for (let Y = 1; Y < H - 1; Y++) {
    for (let X = 1; X < W - 1; X++) {
      if (K[Y * W + X] !== TERRA || h(X, Y, 45) > 0.3) continue;
      if (k(X, Y - 1) === GRAMA) b.px(X, Y, C.grama[3]!);
      else if (k(X - 1, Y) === GRAMA || k(X + 1, Y) === GRAMA) b.px(X, Y, C.grama[2]!);
    }
  }
  // água: brilhos, ondinhas, juncos e vitórias-régias
  for (let cy = 0; cy < H; cy += 6) {
    for (let cx = 0; cx < W; cx += 9) {
      const X = cx + Math.floor(h(cx, cy, 46) * 9);
      const Y = cy + Math.floor(h(cx, cy, 47) * 6);
      if (k(X, Y) !== AGUA) continue;
      const d = borda(X, Y, 4, (q) => q === AGUA);
      const r = h(cx, cy, 48);
      if (d >= 3 && r < 0.5) b.ret(X, Y, 2 + Math.floor(r * 6), 1, C.agua[4]!, 0.8);
      else if (d >= 3 && r < 0.62) vitoriaRegia(b, X, Y, r);
      else if (d <= 2 && r > 0.6) junco(b, X, Y);
    }
  }

  // os pontos da água que se mexem a cada quadro (FB-0012), longe da margem
  const pontos: number[] = [];
  for (let Y = 0; Y < H; Y += 2) {
    for (let X = 0; X < W; X += 2) {
      if (K[Y * W + X] !== AGUA || h(X, Y, 510) > 0.11) continue;
      if (borda(X, Y, 4, (q) => q === AGUA) < 4) continue;
      pontos.push(X, Y, h(X, Y, 511) * Math.PI * 2);
    }
  }
  b.agua = pontos;

  // 4. sebes e canteiros (A2-8, nos terrenos: a sebe fina e os canteiros floridos de `jardim.ts`)
  const mascara = terrenos ? mascaraDaSebe(cena) : null;
  if (mascara) {
    sebes(b, cena, mascara);
    canteiros(b, cena);
  } else {
    for (let ty = 0; ty < A; ty++) {
      for (let tx = 0; tx < L; tx++) {
        const l = ladrilho(cena, tx, ty);
        if (l === 'h') sebe(b, cena, tx, ty);
        else if (l === 'k') canteiro(b, cena, tx, ty);
      }
    }
  }

  // 5. sombra ao pé das paredes e das sebes (luz de cima à esquerda); nos terrenos, a sebe pelo pixel
  const alto = (X: number, Y: number) => {
    const l = ladrilho(cena, Math.floor(X / T), Math.floor(Y / T));
    if (mascara) return l === 'm' || (X >= 0 && Y >= 0 && X < W && Y < H && mascara[Y * W + X] === 1);
    return l === 'm' || l === 'h' || l === 'k';
  };
  for (let Y = 0; Y < H; Y++) {
    for (let X = 0; X < W; X++) {
      if (alto(X, Y)) continue;
      let f = 0;
      for (let d = 1; d <= 4; d++) if (alto(X, Y - d)) f = Math.max(f, 0.3 - d * 0.06);
      for (let d = 1; d <= 3; d++) if (alto(X - d, Y)) f = Math.max(f, 0.2 - d * 0.05);
      if (f > 0) b.tom(X, Y, -f);
    }
  }

  // 6. A2-7: a sombrinha que o meio-fio deita na grama (embaixo e à direita dele) e os pombos da praça
  if (terrenos) {
    for (let Y = 1; Y < H; Y++) {
      for (let X = 1; X < W; X++) {
        if (K[Y * W + X] !== GRAMA) continue;
        if (K[(Y - 1) * W + X] === CALCADA) b.tom(X, Y, -0.16);
        else if (K[Y * W + X - 1] === CALCADA) b.tom(X, Y, -0.1);
      }
    }
    pombos(b);
  }

  // 7. os estandartes, as lanternas e a hera da muralha: `enfeitarMuralha` (muralha.ts), chamada pelo `arte.ts`
  return b;
}

/** Lajes grandes e irregulares do salão: células de pedra de tons quentes, junta escura, chanfro de luz. */
function lajeIrregular(X: number, Y: number): RGB {
  const CW = 17;
  const CH = 13;
  const cy = Math.floor(Y / CH);
  let d1 = 1e9;
  let d2 = 1e9;
  let best = 0;
  let bdx = 0;
  let bdy = 0;
  for (let j = cy - 1; j <= cy + 1; j++) {
    const cx = Math.floor(X / CW);
    for (let i = cx - 1; i <= cx + 1; i++) {
      const px = (i + 0.15 + h(i, j, 140) * 0.7) * CW;
      const py = (j + 0.15 + h(i, j, 141) * 0.7) * CH;
      const dx = (X + 0.5 - px) / CW;
      const dy = (Y + 0.5 - py) / CH;
      const d = Math.abs(dx) + Math.abs(dy) * 1.1 + Math.hypot(dx, dy) * 0.6;
      if (d < d1) {
        d2 = d1;
        d1 = d;
        best = i * 7919 + j;
        bdx = dx;
        bdy = dy;
      } else if (d < d2) d2 = d;
    }
  }
  const junta = d2 - d1;
  if (junta < 0.07) return rgb('#3e362e');
  const base = 1.6 + h(best, 0, 142) * 1.4 + (manchas(X, Y, 20, 143) - 0.5) * 0.7;
  let v = base + (h(X, Y, 144) - 0.5) * 0.4;
  if (junta < 0.16) v += bdx + bdy < 0 ? 0.9 : -0.6; // chanfro: luz em cima à esquerda
  return mistura(tonDe(C.pedra, v), rgb('#9a8264'), 0.22);
}

/** Calçamento de pedras arredondadas (células irregulares, luz em cima à esquerda, junta escura). */
function pedraRedonda(X: number, Y: number): RGB {
  const CW = 7;
  const CH = 5;
  const fy = Y / CH;
  const cy = Math.floor(fy);
  let d1 = 1e9;
  let d2 = 1e9;
  let best = 0;
  let bdx = 0;
  let bdy = 0;
  for (let j = cy - 1; j <= cy + 1; j++) {
    const off = (j & 1) * 0.5;
    const cx = Math.floor(X / CW - off);
    for (let i = cx - 1; i <= cx + 1; i++) {
      const px = (i + off + 0.2 + h(i, j, 50) * 0.6) * CW;
      const py = (j + 0.2 + h(i, j, 51) * 0.6) * CH;
      const dx = (X + 0.5 - px) / CW;
      const dy = (Y + 0.5 - py) / CH;
      const d = dx * dx + dy * dy;
      if (d < d1) {
        d2 = d1;
        d1 = d;
        best = i * 7919 + j;
        bdx = dx;
        bdy = dy;
      } else if (d < d2) d2 = d;
    }
  }
  if (Math.sqrt(d2) - Math.sqrt(d1) < 0.13) return h(X, Y, 52) > 0.9 ? C.musgo[0]! : C.pedra[0]!;
  const base = 2 + h(best, 0, 53) * 1.8;
  const sombra = -(bdx + bdy) * 1.6;
  return tonDe(C.pedra, base + sombra + (h(X, Y, 54) - 0.5) * 0.4);
}

/** Quantos ladrilhos de muralha seguidos há a partir de (tx, ty), para cima (`dy` = -1) ou para baixo (até `max`). */
function seguidos(cena: Cena, tx: number, ty: number, dy: number, max: number): number {
  let n = 0;
  while (n < max && ladrilho(cena, tx, ty + dy * (n + 1)) === 'm') n++;
  return n;
}

/** Um bloco da face da muralha (fiadas de 6 px, blocos de 10 a 14): a junta escura, as quinas de cima e da esquerda com luz. */
export function blocoDaFace(X: number, yF: number, v: number): RGB {
  const A = C.arenito;
  const fila = Math.floor(yF / 7);
  // blocos de 11 a 18, cada fiada desencontrada; de vez em quando um bloco curto
  const larg = 11 + Math.floor(h(fila, 0, 64) * 8);
  const xx = X + Math.floor(h(fila, 1, 64) * larg);
  const bx = Math.floor(xx / larg);
  const curto = h(bx, fila, 60) > 0.75;
  const ix = curto ? xx % Math.ceil(larg / 2) : xx % larg;
  const lb = curto ? Math.ceil(larg / 2) : larg;
  const iy = yF % 7;
  if (iy === 0 || ix === 0) return h(bx * 3 + ix, fila, 63) > 0.55 ? A[2]! : A[1]!;
  let t = v + (h(bx * 2 + (curto && xx % larg >= lb ? 1 : 0), fila, 65) - 0.5) * 1.9 + (h(X, yF, 59) - 0.5) * 0.8;
  if (iy === 1) t += 0.8;
  else if (iy === 6) t -= 0.7;
  if (ix === 1) t += 0.5;
  else if (ix === lb - 1) t -= 0.6;
  if (h(bx * 13 + ix, fila * 7 + iy, 66) > 0.94) t -= 1.2;
  return tonDe(A, t);
}

/**
 * A muralha (A2-6, arenito como o castelo; `muralha.ts` põe os enfeites e desenha o portão e as torres). Cada coluna
 * de ladrilhos `m` tem embaixo a FACE (até 3 ladrilhos: 3 na muralha do sul, 2 na do norte), com a cornija, os blocos
 * e o embasamento com musgo; em cima o ADARVE, com as ameias na borda de fora (merlões de 8, vãos de 5) e a borda de
 * dentro. As muralhas dos lados são vistas de cima (as ameias do lado de fora).
 */
function muralha(cena: Cena, X: number, Y: number, tx: number, ty: number, x: number, y: number, cx: number, cy: number): RGB {
  const A = C.arenito;
  const abaixo = seguidos(cena, tx, ty, 1, 3);
  const F = Math.min(3, abaixo + seguidos(cena, tx, ty, -1, 3));
  if (abaixo < F) {
    const alto = F * T;
    const yF = (F - 1 - abaixo) * T + y;
    if (yF === 0) return A[5]!; // a cornija
    if (yF === 1) return A[4]!;
    if (yF === 2) return A[1]!;
    const pe = alto - yF;
    if (pe <= 4) {
      if (pe === 4) return A[4]!;
      const c = tonDe(A, 2.5 - (4 - pe) * 0.35 + (h(X >> 3, 1, 67) - 0.5) * 0.6);
      return manchas(X, Y, 8, 68) > 0.68 ? mistura(c, C.musgo[0]!, 0.5) : c;
    }
    let c = blocoDaFace(X, yF - 3, 3.95 - (yF / alto) * 1.2);
    if (pe < 10 && manchas(X, Y, 7, 61) > 0.72) c = mistura(c, C.musgo[1]!, 0.5);
    if (ruido(X, 0, 3, 69) > 0.8 && yF < alto * 0.55) c = mistura(c, A[1]!, 0.22); // escorridos da chuva
    return c;
  }
  // o adarve: lajes claras com as juntas
  const vertical = ladrilho(cena, tx - 1, ty) !== 'm' || ladrilho(cena, tx + 1, ty) !== 'm' ? ladrilho(cena, tx, ty - 1) === 'm' && ladrilho(cena, tx, ty + 1) === 'm' : false;
  const fora = vertical ? (X < cx ? ladrilho(cena, tx - 1, ty) !== 'm' : ladrilho(cena, tx + 1, ty) !== 'm') : Y < cy ? ladrilho(cena, tx, ty - 1) !== 'm' : true;
  if (vertical) {
    // vistas de cima: o adarve de lajes (mais escuro que o alto dos merlões), os merlões em relevo na borda de fora
    // (o alto claro, a quina de cima e a de fora com luz, a sombra que deitam embaixo e para dentro) e o parapeito
    // baixo na borda de dentro
    const lajeV = X % 9 === 0 || Y % 7 === 0 ? A[2]! : tonDe(A, 3.5 + h(Math.floor(X / 9), Math.floor(Y / 7), 62) * 1.1 + (h(X, Y, 58) - 0.5) * 0.5);
    const ao = (Y + 3) % 14;
    const merlao = ao < 9;
    if (fora) {
      const d = X < cx ? x : T - 1 - x;
      if (d === 0) return A[1]!;
      if (d < 6) {
        if (!merlao) return d === 5 ? A[1]! : A[2]!;
        if (ao === 8 || d === 5) return A[1]!;
        return ao === 0 || d === 1 ? A[6]! : tonDe(A, 5 - (h(X >> 2, Y >> 2, 57) > 0.7 ? 0.6 : 0));
      }
      if (d === 6 && (ao === 9 || merlao)) return mistura(lajeV, A[1]!, 0.5); // a sombra do merlão no adarve
      return lajeV;
    }
    const d = X < cx ? T - 1 - x : x;
    return d === 0 ? A[1]! : d === 1 ? A[3]! : d === 2 ? A[6]! : d === 3 ? A[5]! : d === 4 ? A[2]! : lajeV;
  }
  // as muralhas do norte e do sul (A2-6): as ameias em cima da face, recortadas contra o que está atrás (a grama
  // do pátio ou da mata, como na referência: pelo vão dos merlões se vê o jardim)
  const k = (X + 3) % 13;
  const merlao = k < 8;
  const d = T - 1 - y;
  if (merlao && d < 8) return k === 0 ? A[5]! : k === 7 ? A[1]! : k === 6 ? A[3]! : blocoDaFace(X, 6 - d + 1, 4.3);
  if (merlao && d < 10) return d === 9 ? A[6]! : A[5]!;
  if (merlao && d === 10) return A[1]!;
  if (!merlao && d < 2) return d === 1 ? A[5]! : A[3]!; // o peitoril do vão
  if (!merlao && d === 2) return A[1]!;
  const g = tonDe(C.grama, 2.3 + (manchas(X, Y, 46, 31) - 0.5) * 3 + (h(X, Y, 32) - 0.5) * 1.1 - (d < 6 ? 1.2 : 0.4));
  return d === 11 && merlao ? mistura(g, C.tinta, 0.4) : g;
}

function trigo(X: number, Y: number, k: (x: number, y: number) => number): RGB {
  // vento passando no trigal (faixas largas e suaves) + colmos de 1 pixel com espigas desencontradas
  const onda = (ruido(X + Y * 0.6, Y, 22, 70) - 0.5) * 1.6;
  let v = 2.3 + onda;
  if ((X & 1) === 1) v -= 0.55;
  const espiga = (Y + Math.floor(h(X, 1, 72) * 9)) % 9;
  if (espiga === 0) v += 1.5;
  else if (espiga === 1 || espiga === 2) v += 0.9;
  else if (espiga === 3) v -= 0.8;
  v += (h(X, Y, 73) - 0.5) * 0.4;
  // borda de baixo do trigal: o lado dos colmos
  if (k(X, Y + 1) !== TRIGO || k(X, Y + 2) !== TRIGO) v -= 1.3;
  if (k(X, Y - 1) !== TRIGO) v += 0.8;
  return tonDe(C.trigo, v);
}

function agua(X: number, Y: number, d: number): RGB {
  // espuma da margem: fina e interrompida
  if (d === 1) return ruido(X, Y, 3, 74) > 0.35 ? C.agua[5]! : C.agua[4]!;
  if (d === 2) return ruido(X, Y, 4, 78) > 0.5 ? C.agua[4]! : C.agua[3]!;
  const v = 3.2 - d * 0.42 + (manchas(X, Y, 24, 75) - 0.5) * 0.8;
  const onda = Math.sin((X * 0.35 + Y * 1.4 + ruido(X, Y, 12, 76) * 8) * 0.9) > 0.93;
  return tonDe(C.agua, onda ? v + 1.2 : v);
}

export function tufo(b: Buf, X: number, Y: number, r: number): void {
  const escuro = C.grama[0]!;
  const claro = r > 0.5 ? C.grama[5]! : C.grama[4]!;
  b.px(X - 1, Y + 1, escuro);
  b.px(X, Y + 1, escuro);
  b.px(X + 1, Y + 1, escuro);
  b.px(X - 1, Y, claro);
  b.px(X + 1, Y - 1, claro);
  b.px(X, Y, C.grama[3]!);
  if (r > 0.3) b.px(X + 2, Y, claro);
  if (r > 0.7) b.px(X - 2, Y - 1, claro);
}

export function flor(b: Buf, X: number, Y: number, cor: RGB): void {
  b.px(X, Y + 2, C.grama[0]!);
  b.px(X, Y + 1, C.grama[1]!);
  b.px(X - 1, Y, cor);
  b.px(X + 1, Y, cor);
  b.px(X, Y - 1, luz(cor, 0.3));
  b.px(X, Y, C.flores[1] === cor ? C.flores[0]! : C.flores[1]!);
}

export function pedrinha(b: Buf, X: number, Y: number): void {
  b.px(X, Y, C.pedra[4]!);
  b.px(X + 1, Y, C.pedra[3]!);
  b.px(X, Y + 1, C.pedra[2]!);
  b.px(X + 1, Y + 1, C.pedra[1]!);
  b.px(X + 2, Y + 1, C.terra[0]!, 0.5);
}

function vitoriaRegia(b: Buf, X: number, Y: number, r: number): void {
  b.elipse(X, Y, 3, 2, rgb('#4f8f3a'));
  b.px(X + 1, Y - 1, rgb('#7fb85a'));
  b.px(X + 2, Y, C.agua[2]!);
  b.px(X + 3, Y, C.agua[2]!);
  if (r > 0.57) {
    b.px(X - 1, Y - 1, rgb('#f2b5c4'));
    b.px(X, Y - 1, rgb('#fbe3ea'));
  }
}

function junco(b: Buf, X: number, Y: number): void {
  for (let k = 0; k < 4; k++) {
    const x = X + k * 2 - 3;
    const alt = 4 + Math.floor(h(X + k, Y, 77) * 4);
    b.linha(x, Y, x + (k % 2), Y - alt, k % 2 ? rgb('#4d7a30') : rgb('#3a5f24'));
    if (k === 1) b.ret(x + 1, Y - alt - 2, 1, 2, rgb('#6b4228'));
  }
}

/** Sebe podada: tampo de folhas claro, face da frente mais escura, contorno onde acaba. */
function sebe(b: Buf, cena: Cena, tx: number, ty: number): void {
  const x0 = tx * T;
  const y0 = ty * T;
  const viz = (dx: number, dy: number) => ladrilho(cena, tx + dx, ty + dy) === 'h';
  const frente = !viz(0, 1);
  const topoAte = frente ? 10 : T;
  for (let y = 0; y < T; y++) {
    for (let x = 0; x < T; x++) {
      const X = x0 + x;
      const Y = y0 + y;
      const folha = ruido(X, Y, 3, 80);
      let v: number;
      if (y < topoAte) v = 2.4 + (folha - 0.5) * 2.2 - (y < 2 && !viz(0, -1) ? -0.6 : 0);
      else v = 1.1 + (folha - 0.5) * 1.6 - (y - topoAte) * 0.15;
      let cor = tonDe(C.sebe, v);
      if ((x === 0 && !viz(-1, 0)) || (x === T - 1 && !viz(1, 0)) || (y === 0 && !viz(0, -1)) || (y === T - 1 && frente)) cor = C.tintaVerde;
      else if (y === topoAte && frente) cor = C.sebe[0]!;
      b.px(X, Y, cor);
    }
  }
  if (h(tx, ty, 81) > 0.5) for (let k = 0; k < 3; k++) b.px(x0 + 3 + Math.floor(h(tx, ty, 82 + k) * 10), y0 + 2 + Math.floor(h(tx, ty, 85 + k) * 6), C.flores[0]!);
}

/** Canteiro: borda de pedra, terra escura e touceiras de flores de uma cor. */
function canteiro(b: Buf, cena: Cena, tx: number, ty: number): void {
  const x0 = tx * T;
  const y0 = ty * T;
  const viz = (dx: number, dy: number) => ladrilho(cena, tx + dx, ty + dy) === 'k';
  const cor = C.flores[[1, 3, 4, 5, 0, 2][Math.floor(h(tx >> 1, ty, 90) * 6)]!]!;
  for (let y = 0; y < T; y++) {
    for (let x = 0; x < T; x++) {
      const bE = x < 2 && !viz(-1, 0);
      const bD = x > T - 3 && !viz(1, 0);
      const bC = y < 2 && !viz(0, -1);
      const bB = y > T - 4 && !viz(0, 1);
      let c: RGB;
      if (bE || bD || bC || bB) {
        const pedra = Math.floor((bE || bD ? y : x) / 4);
        c = tonDe(C.pedra, 3 + h(pedra, tx * 3 + ty, 91) * 1.5 - (bB && y === T - 1 ? 2.5 : 0) - (bD && x === T - 1 ? 1.5 : 0));
        if ((bE || bD ? y : x) % 4 === 0) c = C.pedra[1]!;
        if (bB && y === T - 3) c = C.pedra[5]!;
      } else c = C.soloCanteiro[h(x0 + x, y0 + y, 92) > 0.7 ? 1 : 0]!;
      b.px(x0 + x, y0 + y, c);
    }
  }
  // touceiras: folhas e flores
  for (let k = 0; k < 7; k++) {
    const X = x0 + 3 + Math.floor(h(tx, ty, 100 + k) * 9);
    const Y = y0 + 3 + Math.floor(h(tx, ty, 110 + k) * 7);
    b.elipse(X + 0.5, Y + 1.5, 2.2, 1.6, C.folha[0]![1]!);
    b.px(X - 1, Y, C.folha[0]![3]!);
    b.px(X, Y, cor);
    b.px(X + 1, Y, luz(cor, -0.2));
    b.px(X, Y - 1, luz(cor, 0.35));
    b.px(X + 1, Y + 1, cor);
  }
}

function estandarte(b: Buf, x: number, y: number, cor: RGB): void {
  b.ret(x - 1, y, 10, 1, C.madeira[1]!);
  for (let yy = 1; yy < 15; yy++) {
    for (let xx = 0; xx < 8; xx++) {
      const corte = yy > 11 && Math.abs(xx - 3.5) < yy - 11;
      if (corte) continue;
      const borda = xx === 0 || xx === 7;
      b.px(x + xx, y + yy, borda ? luz(cor, -0.4) : xx < 3 ? luz(cor, 0.12) : cor);
    }
  }
  // emblema: losango dourado
  for (const [dx, dy] of [[3, 5], [4, 5], [2, 6], [5, 6], [3, 7], [4, 7], [3, 6], [4, 6]] as const) b.px(x + dx, y + dy, dx === 3 && dy === 5 ? rgb('#f6dd8a') : rgb('#d9a441'));
}

/** A arandela das salas: o braço de ferro, o copinho e a vela (apagada de dia, acesa à noite: FB-0039, `fogo.ts`). */
function arandela(b: Buf, x: number, y: number): void {
  b.ret(x, y + 4, 1, 2, C.ferro[0]!);
  b.ret(x - 1, y + 3, 3, 1, C.ferro[1]!);
  b.ret(x, y + 1, 1, 2, rgb('#efe6cf'));
  vela(b, x, y + 1, true);
  b.brilho(x + 0.5, y + 2, 26, C.luzQuente, 0.45);
}

// ---------- interiores ----------

/** O chão e as paredes de um interior. */
export function chaoInterior(cena: Cena, noite: boolean): Buf {
  const L = largura(cena);
  const A = altura(cena);
  const W = L * T;
  const H = A * T;
  const b = new Buf(W, H, noite, LUAR_DENTRO);
  const e = cena.estilo!;
  const tapCores = e.tapete.map(rgb);
  const regioes = regioesDeTapete(cena);
  const pedra = e.parede === 'pedra';
  const paredeR = pedra ? C.muro : [rgb('#8e7a5c'), rgb('#a8926e'), rgb('#c2ad86'), rgb('#d8c6a0'), rgb('#e9dbb8'), rgb('#f4ead0')];
  const lambri = pedra ? C.madeira : [rgb('#2f4a3a'), rgb('#3e5f4a'), rgb('#4f765b'), rgb('#6a9273'), rgb('#86ad8c')];
  // a face da parede do fundo: 3 ladrilhos (as salas dos apps) ou mais (o Grande Hall e a Sala dos Retratos)
  const F = e.fundo ?? 3;
  for (let Y = 0; Y < H; Y++) {
    for (let X = 0; X < W; X++) {
      const tx = Math.floor(X / T);
      const ty = Math.floor(Y / T);
      const x = X - tx * T;
      const y = Y - ty * T;
      const l = ladrilho(cena, tx, ty);
      let cor: RGB;
      if (l === 'W') {
        // face (a parede do fundo, F ladrilhos) ou tampo (paredes dos lados e de baixo, vistas de cima)
        const face = ty < F && tx > 0 && tx < L - 1;
        if (face) {
          if (Y < 4) cor = Y === 3 ? C.tinta : tonDe(paredeR, 1);
          else if (Y < (F - 1) * T + 2) {
            // parede: blocos de pedra ou reboco com manchas
            if (pedra) {
              const fila = Math.floor((Y - 4) / 7);
              const off = fila & 1 ? 6 : 0;
              const ix = (X + off) % 12;
              const iy = (Y - 4) % 7;
              cor = iy === 0 || ix === 0 ? C.muro[1]! : tonDe(C.muro, 3 + h(Math.floor((X + off) / 12), fila, 120) * 1.2 + (iy === 1 ? 0.6 : 0) - (iy === 6 ? 0.5 : 0));
            } else cor = tonDe(paredeR, 3 + (manchas(X, Y, 14, 121) - 0.5) * 1.2 + (h(X, Y, 122) - 0.5) * 0.4);
            if (Y < 7) cor = luz(cor, -0.25 + (Y - 4) * 0.06); // sombra da cornija
          } else {
            // lambri de madeira: painéis com moldura, rodapé escuro
            const yy = Y - ((F - 1) * T + 2);
            const painel = X % 24;
            if (yy === 0) cor = lambri[4] ?? lambri[3]!;
            else if (yy === 1) cor = lambri[2]!;
            else if (yy >= T - 4) cor = yy === T - 1 ? C.tinta : lambri[0]!;
            else if (painel === 0 || painel === 23) cor = lambri[1]!;
            else if (yy === 3 || yy === T - 6) cor = painel < 2 ? lambri[1]! : lambri[3]!;
            else cor = tonDe(lambri, 2 + (painel === 1 ? 1 : 0) - (painel === 22 ? 1 : 0));
          }
        } else {
          // tampo da parede (visto de cima): escuro, com borda de pedra do lado do chão
          const chaoE = ladrilho(cena, tx + 1, ty) !== 'W';
          const chaoD = ladrilho(cena, tx - 1, ty) !== 'W';
          const chaoC = ladrilho(cena, tx, ty - 1) !== 'W' && ty > F - 1;
          cor = rgb('#2a2230');
          if ((chaoE && x >= T - 4) || (chaoD && x < 4) || (chaoC && y < 4)) {
            const d = chaoE ? T - 1 - x : chaoD ? x : y;
            cor = d === 0 ? C.tinta : tonDe(paredeR, 1.5 + d * 0.5);
          }
        }
      } else if (l === 'e') {
        // vão da porta: soleira e o escuro do corredor
        cor = y < 3 ? C.madeira[3]! : y < 5 ? C.madeira[1]! : mistura(rgb('#1a1420'), C.madeira[0]!, (T - y) / 30);
        if (x === 0 && ladrilho(cena, tx - 1, ty) === 'W') cor = C.tinta;
        if (x === T - 1 && ladrilho(cena, tx + 1, ty) === 'W') cor = C.tinta;
      } else if (l === 'r') {
        cor = tapete(cena, X, Y, regioes, tapCores);
      } else if (e.chao === 'q') {
        cor = lajeIrregular(X, Y);
      } else {
        // tábuas de 6 px e comprimentos diferentes; cada uma com o seu tom, veio comprido e nós
        const tabua = Math.floor(Y / 6);
        const comp = 32 + Math.floor(h(tabua, 2, 134) * 4) * 8;
        const off = Math.floor(h(tabua, 0, 125) * comp);
        const peca = Math.floor((X + off) / comp);
        const emenda = (X + off) % comp === 0;
        const iy = Y % 6;
        const tomT = h(peca, tabua, 126);
        let v = 1.7 + tomT * 1.6 + (ruido(X * 0.25, Y * 3, 3, 127 + tabua) - 0.5) * 1.1;
        if (iy === 0 || emenda) v = 0.1;
        else if (iy === 1) v += 0.55;
        else if (iy === 5) v -= 0.35;
        const no = Math.hypot(((X + off) % comp) - 12 - tomT * 10, (iy - 3) * 1.6);
        if (h(peca, tabua, 135) > 0.7 && no < 1.6) v = 0.5;
        cor = tonDe(C.madeiraClara, v);
      }
      b.px(X, Y, cor);
    }
  }
  // janelas na parede do fundo
  for (const jx of e.janelas) janela(b, jx * T, noite);
  // sombra ao pé da parede do fundo e das laterais
  for (let Y = F * T; Y < H; Y++) {
    for (let X = 0; X < W; X++) {
      if (ladrilho(cena, Math.floor(X / T), Math.floor(Y / T)) === 'W') continue;
      let f = 0;
      const dy = Y - F * T;
      if (dy < 6) f = 0.35 - dy * 0.055;
      for (let d = 1; d <= 4; d++) if (ladrilho(cena, Math.floor((X - d) / T), Math.floor(Y / T)) === 'W') f = Math.max(f, 0.3 - d * 0.07);
      for (let d = 1; d <= 4; d++) if (ladrilho(cena, Math.floor((X + d) / T), Math.floor(Y / T)) === 'W') f = Math.max(f, 0.18 - d * 0.04);
      if (f > 0) b.tom(X, Y, -f);
    }
  }
  // faixas de luz das janelas no chão (sol de dia, luar à noite)
  for (const jx of e.janelas) {
    const x0 = jx * T + 4;
    for (let Y = 3 * T; Y < 3 * T + 70; Y++) {
      const t = (Y - 3 * T) / 70;
      const desl = Math.round((Y - 3 * T) * 0.45);
      for (let X = x0 + desl; X < x0 + desl + 24; X++) {
        const l = ladrilho(cena, Math.floor(X / T), Math.floor(Y / T));
        if (l === 'W') continue;
        b.tom(X, Y, (noite ? 0.08 : 0.16) * (1 - t));
      }
    }
  }
  // à noite, o lustre sobre cada tapete enche a sala de luz de vela
  for (const r of regioes) b.brilho(((r.x0 + r.x1 + 1) / 2) * T, ((r.y0 + r.y1 + 1) / 2) * T, Math.max(r.x1 - r.x0 + 1, r.y1 - r.y0 + 1) * T * 0.9, C.luzQuente, 0.32);
  // estandartes da torre na parede
  if (cena.cor) for (const tx of [5, L - 6]) estandarte(b, tx * T + 4, 4 + 2, rgb(cena.cor));
  // arandelas com vela entre as janelas
  for (const jx of e.janelas) {
    arandela(b, jx * T - 6, T + 4);
    arandela(b, jx * T + 2 * T + 5, T + 4);
  }
  return b;
}

function janela(b: Buf, x0: number, noite: boolean): void {
  const y0 = 8;
  const w = 2 * T;
  const hh = 2 * T - 6;
  for (let y = 0; y < hh; y++) {
    for (let x = 0; x < w; x++) {
      const arco = y < 8 && Math.hypot(x - w / 2 + 0.5, (y - 8) * 2) > w / 2;
      if (arco) continue;
      const borda = x < 3 || x >= w - 3 || y >= hh - 3 || (y < 10 && Math.hypot(x - w / 2 + 0.5, (y - 8) * 2) > w / 2 - 3);
      let cor: RGB;
      if (borda) cor = tonDe(C.pedra, 4 - (x >= w - 3 ? 2 : 0) - (y >= hh - 3 ? 1.5 : 0));
      else if (x === w / 2 || x === w / 2 - 1 || y === Math.floor(hh / 2)) cor = C.ferro[1]!;
      else {
        // céu: azul de dia; noite com estrelas
        const t = y / hh;
        cor = noite ? mistura(rgb('#1d2b55'), rgb('#3a4f86'), t) : mistura(rgb('#8ec3e6'), rgb('#d9eef7'), t);
        if (noite && h(x0 + x, y, 130) > 0.95) cor = rgb('#f6f0c8');
        if (!noite && x - y * 0.6 > 4 && x - y * 0.6 < 8) cor = luz(cor, 0.35);
      }
      b.px(x0 + x, y0 + y, cor, 1, !borda);
    }
  }
  // peitoril
  b.ret(x0 - 2, y0 + hh, w + 4, 2, C.pedra[5]!);
  b.ret(x0 - 2, y0 + hh + 2, w + 4, 1, C.pedra[1]!);
}

export interface Regiao {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

/** Os retângulos de tapete (ladrilhos 'r' ligados). */
export function regioesDeTapete(cena: Cena): Regiao[] {
  const vistos = new Set<string>();
  const out: Regiao[] = [];
  for (let y = 0; y < altura(cena); y++) {
    for (let x = 0; x < largura(cena); x++) {
      if (ladrilho(cena, x, y) !== 'r' || vistos.has(`${x},${y}`)) continue;
      const r = { x0: x, y0: y, x1: x, y1: y };
      const pilha = [[x, y]];
      while (pilha.length) {
        const [a, c] = pilha.pop()!;
        if (vistos.has(`${a},${c}`) || ladrilho(cena, a!, c!) !== 'r') continue;
        vistos.add(`${a},${c}`);
        r.x0 = Math.min(r.x0, a!);
        r.y0 = Math.min(r.y0, c!);
        r.x1 = Math.max(r.x1, a!);
        r.y1 = Math.max(r.y1, c!);
        pilha.push([a! + 1, c!], [a! - 1, c!], [a!, c! + 1], [a!, c! - 1]);
      }
      out.push(r);
    }
  }
  return out;
}

export function tapete(cena: Cena, X: number, Y: number, regioes: Regiao[], [fundo, barra, desenho]: RGB[]): RGB {
  const tx = Math.floor(X / T);
  const ty = Math.floor(Y / T);
  const r = regioes.find((q) => tx >= q.x0 && tx <= q.x1 && ty >= q.y0 && ty <= q.y1)!;
  const x = X - r.x0 * T;
  const y = Y - r.y0 * T;
  const w = (r.x1 - r.x0 + 1) * T;
  const hh = (r.y1 - r.y0 + 1) * T;
  // FB-0022: a borda segue o contorno de verdade do tapete (em T, em L…), não a caixa em volta dele:
  // cada lado do ladrilho que não tem tapete ao lado é borda; cada canto "para dentro" também.
  const ex = X - tx * T;
  const ey = Y - ty * T;
  const tem = (a: number, c: number): boolean => ladrilho(cena, tx + a, ty + c) === 'r';
  let dh = 99; // distância à borda de cima ou de baixo (onde vai a franja)
  let dv = 99; // distância à borda da esquerda ou da direita
  if (!tem(0, -1)) dh = Math.min(dh, ey);
  if (!tem(0, 1)) dh = Math.min(dh, T - 1 - ey);
  if (!tem(-1, 0)) dv = Math.min(dv, ex);
  if (!tem(1, 0)) dv = Math.min(dv, T - 1 - ex);
  let dc = 99; // cantos para dentro: o vizinho da diagonal não tem tapete
  for (const [a, c] of [[-1, -1], [1, -1], [-1, 1], [1, 1]] as const) {
    if (tem(a, 0) && tem(0, c) && !tem(a, c)) dc = Math.min(dc, Math.max(a < 0 ? ex : T - 1 - ex, c < 0 ? ey : T - 1 - ey));
  }
  const d = Math.min(dh, dv, dc);
  // franja nas pontas de cima e de baixo
  if (dh < 2 && dh <= dv && dv > 1 && dc > 1) return X % 2 ? luz(barra!, 0.2) : luz(barra!, -0.25);
  if (d < 2) return d === 0 ? luz(fundo!, -0.5) : luz(barra!, -0.3);
  if (d < 6) return d === 2 || d === 5 ? luz(barra!, -0.15) : (x + y) % 4 < 2 ? barra! : luz(barra!, 0.2);
  if (d === 6) return luz(fundo!, -0.35);
  // campo: losangos repetidos e um medalhão no meio
  const cx = Math.abs(x - w / 2);
  const cy = Math.abs(y - hh / 2);
  const med = cx / (w * 0.2) + cy / (hh * 0.3);
  if (med < 1 && hh <= 5 * T) return med > 0.92 ? luz(barra!, -0.2) : med < 0.25 ? luz(barra!, -0.1) : (Math.floor(cx / 3) + Math.floor(cy / 3)) % 2 ? luz(desenho!, 0.12) : desenho!;
  const lx = (x - 6) % 12;
  const ly = (y - 6) % 12;
  const los = Math.abs(lx - 6) + Math.abs(ly - 6);
  if (los === 4) return luz(desenho!, 0.25);
  if (los < 2) return luz(barra!, -0.1);
  return luz(fundo!, (h(X, Y, 131) - 0.5) * 0.12);
}
