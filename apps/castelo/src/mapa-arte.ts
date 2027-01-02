// SPDX-License-Identifier: MPL-2.0

/**
 * O DESENHO DO MAPA DO CASTELO (A2-6c, pedido do Alcy em 20/11): o pergaminho que o `mapa.tsx` abre (a última fala do
 * zelador, o mapa do patamar do Grande Hall, a placa dos jardins). Pintado por código no estilo do quadro do Grande
 * Hall (`paisagem()` em `grande-hall.ts`) e arrumado como `terrenos.png` (só referência, fora do Git): visto do alto,
 * em 3/4, a luz de cima à esquerda, a tinta de aquarela deixando o papel aparecer (`pinta`).
 * - O papel: o pergaminho com a borda gasta e queimada, as manchas e a moldura de mapa (duas linhas de tinta e a faixa
 *   xadrez entre elas); a rosa dos ventos com a flor-de-lis no norte (nenhuma letra: o texto é do HTML).
 * - O castelo, maior que a escala (como nos mapas antigos), com as partes onde ficam as áreas: na frente o Grande Hall
 *   (a rosácea, a porta, a escadaria) entre as duas torres de telha, a ala do oeste e a do leste com as torres de
 *   ardósia nas pontas; atrás, a Sala dos Retratos (à esquerda), a torre do meio (a escadaria sobe a ela) e a ala do
 *   fundo (à direita, em obras: andaimes e guindaste). Cada parte leva o estandarte da cor dela (`CoresDoMapa`).
 * - Os terrenos: a muralha com as torres dos cantos e o portão (só a grade de ferro), a estufa (oeste), o anfiteatro
 *   (leste), o adro, a avenida, a praça do chafariz, os dois jardins de sebes e canteiros, os pomares; fora, a mata
 *   (copas que se cobrem, pinheiros e toques de outono), o trigal com os fardos, o lago com os juncos, a estrada e, a
 *   leste, o portão lateral, o rio, a ponte quebrada e a Aldeia.
 * Sem versão de noite (pedido do Alcy, 20/11): o mapa é um desenho, igual a qualquer hora. Este é o mapa dos TERRENOS (a
 * placa dos jardins); o do castelo por dentro, no Grande Hall, é o `mapa-dentro.ts`, no mesmo pergaminho (`papel`, `moldura`).
 * Onde fica cada lugar (as caixas que se tocam e o ponto do rótulo): `LUGARES_DO_MAPA`; o `mapa.tsx` monta por cima.
 */
import { OURO, PEDRA, TELHA, VERDE_AZUL } from './castelo-fora';
import { C, tonDe } from './cores';
import { tom } from './grande-hall';
import { Buf, h, luz, manchas, mistura, rgb, ruido, type RGB } from './pixels';

/** O tamanho do desenho, em pixels de arte (a tela amplia por inteiro). */
export const MAPA_W = 320;
export const MAPA_H = 200;

/** Os lugares do desenho: as partes do castelo (pelo `onde` das áreas), os jardins e as construções dos terrenos. */
export type LugarDoMapa = 'castelo' | 'retratos' | 'oeste' | 'leste' | 'escada' | 'fundo' | 'jardins' | 'estufa' | 'anfiteatro' | 'alem-do-rio';

type Caixa = readonly [number, number, number, number];

/**
 * Onde fica cada lugar: as caixas que se tocam ([x, y, w, h], em pixels de arte; as da frente vêm depois e ganham
 * onde se cobrem) e o meio do rótulo.
 */
export const LUGARES_DO_MAPA: Readonly<Record<LugarDoMapa, { caixas: readonly Caixa[]; rotulo: readonly [number, number] }>> = {
  retratos: { caixas: [[90, 34, 34, 32]], rotulo: [101, 39] },
  fundo: { caixas: [[144, 30, 38, 36]], rotulo: [166, 50] },
  escada: { caixas: [[124, 13, 21, 41]], rotulo: [163, 20] },
  oeste: { caixas: [[78, 60, 32, 39], [80, 42, 12, 18]], rotulo: [99, 90] },
  leste: { caixas: [[159, 60, 32, 39], [177, 42, 12, 18]], rotulo: [169, 90] },
  castelo: { caixas: [[108, 52, 53, 50], [107, 28, 14, 24], [148, 28, 14, 24]], rotulo: [134, 106] },
  jardins: { caixas: [[38, 109, 193, 33]], rotulo: [134, 136] },
  estufa: { caixas: [[32, 58, 49, 38]], rotulo: [57, 97] },
  anfiteatro: { caixas: [[188, 58, 49, 38]], rotulo: [212, 97] },
  'alem-do-rio': { caixas: [[256, 70, 52, 60]], rotulo: [292, 134] },
};

/** As cores dos estandartes de cada parte (as das áreas e dos apps, vindas dos dados). */
export type CoresDoMapa = Partial<Record<LugarDoMapa, string>>;

// ---------------------------------------------------------------------------------------------------------------
// As medidas e as cores
// ---------------------------------------------------------------------------------------------------------------

const W = MAPA_W;
const H = MAPA_H;
/** A pintura, dentro da moldura. */
const P = { x0: 12, y0: 12, x1: 308, y1: 188 };
/** As linhas da muralha (dentro = entre elas) e o eixo do portão e do castelo (a coluna do meio). */
const MURO = { o: 22, l: 246, n: 30, s: 146 };
const EIXO = 134;
/** O pé da fachada da frente do castelo e o da fileira de trás. */
const BASE = 96;
const FUNDO = 66;
const ALDEIA = { x: 292, y: 100, rx: 15, ry: 26 };
const LAGO = { x: 196, y: 172, rx: 25, ry: 10 };
const TRIGAL = { x0: 46, y0: 162, x1: 103, y1: 183 };
const ROSA = { x: 30.5, y: 176.5, r: 11 };
const rioX = (y: number): number => 268 + Math.sin(y * 0.045 + 0.6) * 3.5 + (y - 100) * 0.02;

const pal = (...c: string[]): RGB[] => c.map(rgb);
export const PAPEL = pal('#3e2812', '#6e4e2a', '#9c7a48', '#c2a068', '#d9bd88', '#e8d3a4', '#f4e6c2');
export const TINTA = rgb('#3b2416');
/** O papel que aparece por baixo da tinta (a aquarela). */
const AGUADA = rgb('#e8d3a4');
const GRAMA = pal('#2e4418', '#3c5820', '#4c6c28', '#5e8030', '#74963c', '#8eaa52');
/** O chão da mata, entre as copas (a sombra). */
const MATA = pal('#14200d', '#1b2c12', '#243a18', '#2f4a1e');
const PRADO = pal('#3a5520', '#4a6a26', '#5c8030', '#70943a', '#88a84a', '#a2bc62');
const TERRA = pal('#6a4a2a', '#8a6838', '#a88650', '#c4a46c', '#dcc08a');
const LAJE = pal('#5a4630', '#7e6646', '#9e8460', '#b89e78', '#cfb892', '#e2d0ac');
const ARDOSIA = pal('#16171a', '#2c2e33', '#43464c', '#5e6168', '#7c8087', '#a4a6a6');
const VIDRO = pal('#24505a', '#3a7680', '#5c9aa2', '#8cc2c2', '#c4e6e0', '#eef8f2');
const OUTONO = pal('#4a2a10', '#7a4416', '#a8601c', '#d08a2c', '#e8b44a');
const MADEIRA = pal('#2a1408', '#4a2a14', '#6e4422', '#946234', '#b8844e');
const PALHA = pal('#6a4a18', '#9a7228', '#c49a3c', '#e2c260', '#f2dc8a');
const CAL = pal('#7a6a52', '#a8967a', '#cfc0a2', '#e8dcc0', '#f6eedc');
const VAO = rgb('#1c120a');
const FERRO = rgb('#3a3c44');
const FRUTA = rgb('#c8402a');
const ACESA = rgb('#ffd27a');

const pertoDe = (hex: string | undefined, falta: string): RGB[] => {
  const c = rgb(hex ?? falta);
  return [luz(c, -0.55), luz(c, -0.28), c, luz(c, 0.22), luz(c, 0.45)];
};

// ---------------------------------------------------------------------------------------------------------------
// Pincel
// ---------------------------------------------------------------------------------------------------------------

const naPintura = (x: number, y: number): boolean => x >= P.x0 && x < P.x1 && y >= P.y0 && y < P.y1;

/** Tinta de aquarela: só dentro da moldura, e o papel aparece um pouco por baixo. */
function pinta(b: Buf, x: number, y: number, c: RGB, a = 1): void {
  if (naPintura(x, y)) b.px(x, y, mistura(c, AGUADA, 0.1), a);
}

/** Os pontos de luz da noite (janelas, lampiões): somados no fim, por cima de tudo. */
let luzes: [number, number, number][] = [];

/** Uma janela: escura de dia, acesa à noite (luz própria). */
function janela(b: Buf, x: number, y: number, raio = 4): void {
  if (!naPintura(x, y)) return;
  if (b.noite) {
    b.px(x, y, ACESA, 1, true);
    if (raio > 0) luzes.push([x + 0.5, y + 0.5, raio]);
  } else pinta(b, x, y, VAO);
}

/** Desenha numa folha à parte, contorna de tinta e cola por cima (cada peça com o seu traço, como os sprites). */
function peca(b: Buf, desenho: (k: Buf) => void): void {
  const k = new Buf(W, H, b.noite, b.luar);
  desenho(k);
  k.contorno(TINTA);
  for (let i = 0; i < k.d.length; i += 4) {
    if (!k.d[i + 3]) continue;
    const p = i / 4;
    if (!naPintura(p % W, Math.floor(p / W))) continue;
    b.d[i] = k.d[i]!;
    b.d[i + 1] = k.d[i + 1]!;
    b.d[i + 2] = k.d[i + 2]!;
    b.d[i + 3] = 255;
  }
}

// ---------------------------------------------------------------------------------------------------------------
// O papel e a moldura
// ---------------------------------------------------------------------------------------------------------------

/** O pergaminho: manchas, fibras, a borda gasta (irregular) e queimada (de qualquer tamanho: o do castelo por dentro alarga). */
export function papel(b: Buf): void {
  const W = b.w;
  const H = b.hgt;
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const borda = Math.min(x, y, W - 1 - x, H - 1 - y) + (ruido(x, y, 5, 901) - 0.5) * 3.2 + (h(x, y, 902) - 0.5) * 0.8;
      if (borda < 0.6) continue;
      let v = 4.7 + (manchas(x, y, 40, 903) - 0.5) * 1.2 + (ruido(x, y, 2, 904) - 0.5) * 0.5;
      if (borda < 6) v -= (6 - borda) * 0.5;
      b.px(x, y, tom(PAPEL, v, x, y, 0.7));
    }
  }
}

/** A moldura do mapa: a linha de fora e a de dentro, de tinta, e a faixa xadrez entre elas, com os cantos cheios. */
export function moldura(b: Buf): void {
  const W = b.w;
  const H = b.hgt;
  const fora = 7;
  const dentro = 11;
  for (let y = fora; y <= H - 1 - fora; y++) {
    for (let x = fora; x <= W - 1 - fora; x++) {
      const d = Math.min(x - fora, y - fora, W - 1 - fora - x, H - 1 - fora - y);
      if (d > dentro - fora) continue;
      if (d === 0 || d === dentro - fora) {
        b.px(x, y, TINTA, 0.9);
        continue;
      }
      const canto = (x < dentro || x > W - 1 - dentro) && (y < dentro || y > H - 1 - dentro);
      const ao = y - fora === d || H - 1 - fora - y === d ? x : y;
      const casa = Math.floor((ao - dentro) / 8);
      if (canto || casa % 2 === 0) b.px(x, y, canto && d === 2 && (x === fora + 2 || x === W - 3 - fora) ? PAPEL[5]! : PAPEL[1]!, 0.9);
    }
  }
}

// ---------------------------------------------------------------------------------------------------------------
// O chão, a água e os campos
// ---------------------------------------------------------------------------------------------------------------

const dentroDosMuros = (x: number, y: number): boolean => x > MURO.o && x < MURO.l && y > MURO.n && y < MURO.s;

/** O chão: o prado de fora (verde-oliva) e o gramado de dentro (mais vivo), com tufos e florzinhas. */
function chao(b: Buf): void {
  for (let y = P.y0; y < P.y1; y++) {
    for (let x = P.x0; x < P.x1; x++) {
      if (haMata(x, y)) {
        pinta(b, x, y, tom(MATA, 1.6 + (ruido(x, y, 3, 915) - 0.5) * 2, x, y, 0.8));
        continue;
      }
      const r = dentroDosMuros(x, y) ? PRADO : GRAMA;
      let v = 3 + (manchas(x, y, 16, 910) - 0.5) * 1.8 + (ruido(x, y, 3, 911) - 0.5) * 0.5;
      const t = h(x, y, 912);
      if (t > 0.965) v -= 1.2;
      else if (t < 0.03) v += 1.2;
      pinta(b, x, y, tom(r, v, x, y, 0.8));
      if (t > 0.997) pinta(b, x, y, C.flores[Math.floor(h(x, y, 913) * 6)]!);
    }
  }
}

/** O rio a leste: a água correndo para o sul, os riscos de espuma, as margens de terra e as pedras. */
function rio(b: Buf): void {
  for (let y = P.y0; y < P.y1; y++) {
    const cx = rioX(y);
    for (let x = Math.floor(cx - 8); x <= Math.ceil(cx + 8); x++) {
      const d = Math.abs(x + 0.5 - cx) - (ruido(x, y, 4, 920) - 0.5) * 1.4;
      if (d > 7) continue;
      if (d > 5.2) {
        pinta(b, x, y, tom(TERRA, d > 6.2 ? 2.2 : 1.4, x, y));
        continue;
      }
      let v = 1.7 + (5.2 - d) * 0.16 + (ruido(x, y * 0.4, 3, 921) - 0.5) * 0.9;
      if (((x * 2 + y) % 11 === 0 && h(x, y, 922) > 0.55) || (d > 4.4 && x < cx)) v += 1.6;
      pinta(b, x, y, tom(C.agua, v, x, y, 0.3));
    }
    if (h(y, 1, 923) > 0.92) pinta(b, Math.round(cx + (h(y, 2, 924) - 0.5) * 6), y, LAJE[2]!);
  }
}

/** O lago ao sul de fora: margem de terra e pedras, a água com reflexos, nenúfares, juncos e taboas nas pontas. */
function lago(b: Buf): void {
  const dentro = (x: number, y: number, m = 0) =>
    ((x + 0.5 - LAGO.x) / (LAGO.rx + m)) ** 2 + ((y + 0.5 - LAGO.y) / (LAGO.ry + m)) ** 2 + (ruido(x, y, 6, 930) - 0.5) * 0.5 < 1;
  for (let y = LAGO.y - LAGO.ry - 4; y <= LAGO.y + LAGO.ry + 4; y++) {
    for (let x = LAGO.x - LAGO.rx - 4; x <= LAGO.x + LAGO.rx + 4; x++) {
      if (dentro(x, y)) {
        const borda = !dentro(x, y - 1) || !dentro(x - 1, y);
        let v = 2.6 + ((y - LAGO.y) / LAGO.ry) * 0.5 + (ruido(x, y, 3, 931) - 0.5) * 0.7;
        if (borda) v = 0.6;
        else if ((x + y * 3) % 11 === 0 && h(x, y, 932) > 0.5) v += 1.5;
        pinta(b, x, y, tom(C.agua, v, x, y, 0.6));
      } else if (dentro(x, y, 1.6)) {
        pinta(b, x, y, h(x, y, 933) > 0.72 ? LAJE[3]! : tom(TERRA, 2.4, x, y));
      }
    }
  }
  for (let k = 0; k < 7; k++) {
    const x = Math.round(LAGO.x - 14 + h(k, 1, 934) * 28);
    const y = Math.round(LAGO.y - 4 + h(k, 2, 935) * 8);
    pinta(b, x, y, C.sebe[3]!);
    pinta(b, x + 1, y, C.sebe[2]!);
    if (k % 3 === 0) pinta(b, x, y - 1, C.flores[3]!);
  }
  for (const [x0, lado] of [[LAGO.x - LAGO.rx + 2, -1], [LAGO.x + LAGO.rx - 3, 1]] as const) {
    for (let k = 0; k < 6; k++) {
      const x = x0 + lado * (k % 3) + k;
      const alto = 3 + Math.floor(h(k, x0, 936) * 3);
      for (let yy = 0; yy < alto; yy++) pinta(b, x, LAGO.y - 2 + yy - alto, yy === 0 ? C.sebe[4]! : C.sebe[2]!);
      if (k % 2) pinta(b, x, LAGO.y - 3 - alto, MADEIRA[2]!);
    }
  }
}

/** O trigal cercado ao sul de fora: as espigas em listras, a cerca de mourões e os dois fardos de feno. */
function trigal(b: Buf): void {
  const { x0, y0, x1, y1 } = TRIGAL;
  for (let y = y0; y < y1; y++) {
    for (let x = x0; x < x1; x++) {
      let v = 2.6 + (ruido(x, y, 5, 940) - 0.5) * 1.2 + ((x + Math.floor(y / 2)) % 3 === 0 ? -0.9 : 0.3) - (y > y1 - 3 ? 0.6 : 0);
      if (h(x, y, 941) > 0.93) v += 1.2;
      pinta(b, x, y, tom(C.trigo, v, x, y, 0.7));
    }
  }
  for (let x = x0 - 1; x <= x1; x++) {
    for (const y of [y0 - 1, y1]) {
      pinta(b, x, y, (x - x0) % 4 === 0 ? MADEIRA[1]! : MADEIRA[3]!);
      if ((x - x0) % 4 === 0) pinta(b, x, y - 1, MADEIRA[2]!);
    }
  }
  for (let y = y0 - 1; y <= y1; y++) for (const x of [x0 - 1, x1]) pinta(b, x, y, (y - y0) % 4 === 0 ? MADEIRA[1]! : MADEIRA[3]!);
  for (const [fx, fy] of [[x0 + 12, y1 - 7], [x1 - 14, y0 + 6]] as const) {
    for (let y = fy - 2; y <= fy + 2; y++) {
      for (let x = fx - 3; x <= fx + 3; x++) {
        const d = Math.hypot((x + 0.5 - fx - 0.5) / 3.4, (y + 0.5 - fy - 0.5) / 2.6);
        if (d <= 1) pinta(b, x, y, tonDe(PALHA, 3.2 - (x - fx) * 0.35 - (y - fy) * 0.3 - (d > 0.8 ? 1.2 : 0)));
      }
    }
    pinta(b, fx + 3, fy + 3, PALHA[0]!);
  }
}

/** As estradas de fora: a do portão para o sul (com os ramos do trigal e do lago) e a do portão lateral até a Aldeia. */
function estradas(b: Buf): void {
  const terra = (x: number, y: number) => pinta(b, x, y, tom(TERRA, 3 + (ruido(x, y, 3, 950) - 0.5) * 1.2 + (h(x, y, 951) > 0.94 ? -1 : 0), x, y, 0.6));
  for (let y = MURO.s + 10; y < P.y1; y++) {
    const m = 5 + (ruido(0, y, 5, 952) - 0.5) * 1.6 + (y < MURO.s + 15 ? 1.5 : 0);
    for (let x = Math.round(EIXO + 0.5 - m); x < Math.round(EIXO + 0.5 + m); x++) terra(x, y);
  }
  for (let x = TRIGAL.x1 + 1; x < LAGO.x - LAGO.rx + 2; x++) {
    const m = 2.4 + (ruido(x, 0, 5, 953) - 0.5) * 1.2;
    for (let y = Math.round(169.5 - m); y < Math.round(169.5 + m); y++) terra(x, y);
  }
  // a estrada lateral: do portão do leste até o rio; e do outro lado, da ponte até a Aldeia
  for (let x = MURO.l + 4; x < ALDEIA.x + 2; x++) {
    if (Math.abs(x + 0.5 - rioX(101)) < 6.5) continue;
    const m = 2.6 + (ruido(x, 1, 5, 954) - 0.5) * 1;
    for (let y = Math.round(102.5 - m); y < Math.round(102.5 + m); y++) terra(x, y);
  }
  // a clareira da Aldeia
  for (let y = ALDEIA.y - ALDEIA.ry; y <= ALDEIA.y + ALDEIA.ry; y++) {
    for (let x = ALDEIA.x - ALDEIA.rx; x <= ALDEIA.x + ALDEIA.rx; x++) {
      const d = ((x - ALDEIA.x) / ALDEIA.rx) ** 2 + ((y - ALDEIA.y) / ALDEIA.ry) ** 2 + (ruido(x, y, 5, 955) - 0.5) * 0.4;
      if (d < 0.45) terra(x, y);
    }
  }
}

// ---------------------------------------------------------------------------------------------------------------
// Dentro dos muros: o adro, a avenida, a praça do chafariz, os jardins
// ---------------------------------------------------------------------------------------------------------------

/** Uma laje do calçamento (fiadas de 3, pedras de 4 e 5, a junta escura). */
function laje(x: number, y: number, v0: number): RGB {
  const fila = Math.floor(y / 3);
  const larg = 4 + (fila % 2);
  const xx = x + (fila % 2) * 2;
  const junta = y % 3 === 2 || xx % larg === 0;
  const v = v0 + (h(Math.floor(xx / larg), fila, 914) - 0.5) * 1.1 - (junta ? 1.2 : 0);
  return tom(LAJE, v, x, y, 0.6);
}

/** O calçamento: o adro na frente da escadaria, o caminho atravessado (estufa ↔ anfiteatro), a avenida e a praça. */
function calcamento(b: Buf): void {
  const pav = (x: number, y: number): boolean => {
    if (y >= 98 && y < 109 && x >= 98 && x < 171) return true;
    if (y >= 101 && y < 106 && x >= 40 && x < 229) return true;
    if (x >= 129 && x < 140 && y >= 98 && y < MURO.s) return true;
    if (Math.hypot(x + 0.5 - EIXO - 0.5, (y + 0.5 - 124) * 1.2) < 11) return true;
    if (y >= 92 && y < 101 && (Math.abs(x - 56) <= 2 || Math.abs(x - 212) <= 2)) return true;
    return false;
  };
  for (let y = 90; y < MURO.s; y++) {
    for (let x = 36; x < 232; x++) {
      if (!pav(x, y)) continue;
      const borda = !pav(x, y + 1) || !pav(x + 1, y);
      const topo = !pav(x, y - 1) || !pav(x - 1, y);
      pinta(b, x, y, borda ? LAJE[1]! : topo ? LAJE[4]! : laje(x, y, 2.9));
    }
  }
}

/** Uma sebe aparada: verde-escuro, a luz em cima, a sombra embaixo e no chão. */
function sebe(b: Buf, x0: number, y0: number, w: number, hh: number): void {
  for (let y = y0; y < y0 + hh; y++) {
    for (let x = x0; x < x0 + w; x++) {
      const v = 2.4 + (y === y0 ? 1.3 : 0) - (y === y0 + hh - 1 ? 1 : 0) + (x === x0 ? 0.4 : 0) + (ruido(x, y, 1.5, 960) - 0.5) * 1;
      pinta(b, x, y, tom(C.sebe, v, x, y, 0.6));
    }
  }
  for (let x = x0 + 1; x <= x0 + w; x++) if (naPintura(x, y0 + hh)) b.tom(x, y0 + hh, -0.25);
}

/** Um jardim formal: a sebe da volta (aberta para a avenida e para o caminho), os quatro canteiros, a estátua e os ciprestes. */
function jardim(b: Buf, x0: number, x1: number, lado: number): void {
  const y0 = 111;
  const y1 = 141;
  const mx = Math.round((x0 + x1) / 2);
  const my = Math.round((y0 + y1) / 2);
  for (let y = y0; y < y1; y++) {
    for (let x = x0; x < x1; x++) {
      const saibro = Math.abs(x - mx) <= 2 || Math.abs(y - my) <= 1 || x < x0 + 4 || x >= x1 - 4 || y < y0 + 4 || y >= y1 - 3;
      pinta(b, x, y, saibro ? tom(TERRA, 3.2 + (h(x, y, 961) - 0.5) * 0.8, x, y) : tom(PRADO, 2.6 + (ruido(x, y, 2, 963) - 0.5), x, y));
    }
  }
  // a sebe da volta, com a entrada no meio de cada lado
  sebe(b, x0, y0, mx - 3 - x0, 2);
  sebe(b, mx + 3, y0, x1 - mx - 3, 2);
  sebe(b, x0, y1 - 2, mx - 3 - x0, 2);
  sebe(b, mx + 3, y1 - 2, x1 - mx - 3, 2);
  sebe(b, x0, y0 + 2, 2, my - 2 - y0 - 2);
  sebe(b, x0, my + 2, 2, y1 - 2 - my - 2);
  sebe(b, x1 - 2, y0 + 2, 2, my - 2 - y0 - 2);
  sebe(b, x1 - 2, my + 2, 2, y1 - 2 - my - 2);
  // os quatro canteiros de flores, cada um com a sua cerquinha de buxo
  const flores = [C.flores[5]!, C.flores[1]!, C.flores[3]!, C.flores[5]!];
  let k = 0;
  for (const [cx0, cx1] of [[x0 + 5, mx - 4], [mx + 5, x1 - 4]] as const) {
    for (const [cy0, cy1] of [[y0 + 5, my - 2], [my + 3, y1 - 4]] as const) {
      const cor = flores[(k + (lado > 0 ? 1 : 0)) % 4]!;
      for (let y = cy0; y < cy1; y++) {
        for (let x = cx0; x < cx1; x++) {
          const borda = y === cy0 || y === cy1 - 1 || x === cx0 || x === cx1 - 1;
          if (borda) pinta(b, x, y, y === cy0 ? C.sebe[3]! : C.sebe[2]!);
          else if (h(x, y, 962 + k) > 0.66) pinta(b, x, y, (x + y) % 3 === 0 ? luz(cor, 0.1) : luz(cor, -0.25));
          else pinta(b, x, y, (x + y) % 2 ? C.sebe[1]! : C.sebe[2]!);
        }
      }
      k++;
    }
  }
  // a estátua no meio (o pedestal e a figura) e os quatro ciprestes
  pinta(b, mx - 1, my + 1, LAJE[4]!);
  pinta(b, mx, my + 1, LAJE[3]!);
  pinta(b, mx + 1, my + 1, LAJE[2]!);
  for (let y = my - 3; y <= my; y++) pinta(b, mx, y, y === my - 3 ? LAJE[5]! : LAJE[4]!);
  pinta(b, mx + 1, my - 2, LAJE[2]!);
  for (const [cx, cy] of [[x0 + 3, y0 + 3], [x1 - 4, y0 + 3], [x0 + 3, y1 - 5], [x1 - 4, y1 - 5]] as const) {
    for (let y = cy - 4; y <= cy + 1; y++) {
      const meia = y === cy - 4 ? 0 : 1;
      for (let x = cx - meia; x <= cx + meia; x++) pinta(b, x, y, x < cx ? C.pinho[3]! : x > cx ? C.pinho[1]! : C.pinho[2]!);
    }
    if (naPintura(cx + 1, cy + 2)) b.tom(cx + 1, cy + 2, -0.3);
  }
}

/** O chafariz no meio da praça: a bacia de pedra clara, a água, o pilar e o repuxo. */
function chafariz(b: Buf): void {
  const cx = EIXO + 0.5;
  const cy = 124;
  for (let y = cy - 6; y <= cy + 6; y++) {
    for (let x = cx - 8; x <= cx + 8; x++) {
      const d = Math.hypot((x + 0.5 - cx) / 6.5, (y + 0.5 - cy) / 4.6);
      if (d > 1) continue;
      if (d > 0.74) pinta(b, x, y, y + 0.5 < cy - 1 ? LAJE[5]! : x + 0.5 > cx + 3 ? LAJE[2]! : LAJE[4]!);
      else pinta(b, x, y, tom(C.agua, 3 + (y < cy ? -0.6 : 0.4) + ((x + y) % 4 === 0 ? 1 : 0), x, y));
    }
  }
  for (let y = cy - 3; y <= cy; y++) pinta(b, EIXO, y, y === cy - 3 ? LAJE[5]! : LAJE[3]!);
  for (const [x, y] of [[EIXO, cy - 5], [EIXO - 1, cy - 4], [EIXO + 1, cy - 4]] as const) pinta(b, x, y, C.agua[5]!);
  if (naPintura(EIXO + 2, cy + 5)) b.tom(EIXO + 2, cy + 5, -0.3);
}

/** Os postes de lampião da avenida e os bancos de pedra em volta da praça. */
function postesEBancos(b: Buf): void {
  for (const y of [112, 134]) {
    for (const x of [EIXO - 7, EIXO + 7]) {
      for (let yy = y - 3; yy <= y; yy++) pinta(b, x, yy, FERRO);
      if (b.noite) janela(b, x, y - 4, 9);
      else pinta(b, x, y - 4, rgb('#f0d68a'));
      if (naPintura(x + 1, y + 1)) b.tom(x + 1, y + 1, -0.25);
    }
  }
  for (const [x, y] of [[EIXO - 13, 118], [EIXO + 11, 118], [EIXO - 13, 129], [EIXO + 11, 129]] as const) {
    for (let k = 0; k < 3; k++) {
      pinta(b, x + k, y, LAJE[5]!);
      pinta(b, x + k, y + 1, LAJE[2]!);
    }
  }
}

// ---------------------------------------------------------------------------------------------------------------
// As árvores
// ---------------------------------------------------------------------------------------------------------------

interface Arvore {
  x: number;
  y: number;
  r: number;
  tipo: 'folha' | 'pinho' | 'outono' | 'fruta';
  f: number;
}

/** Uma copa redonda de cachos: a luz no alto à esquerda, a sombra embaixo à direita, a borda escura e a sombra no chão. */
function copa(b: Buf, cx: number, cy: number, r: number, f: readonly RGB[], frutas: boolean): void {
  const s = Math.floor(cx * 7 + cy * 13);
  for (let y = Math.floor(cy); y <= Math.ceil(cy + r + 2); y++) {
    for (let x = Math.floor(cx - r + 1); x <= Math.ceil(cx + r + 2); x++) {
      const d = Math.hypot((x + 0.5 - cx - 1.5) / r, (y + 0.5 - cy - r * 0.6) / (r * 0.55));
      if (d < 1 && naPintura(x, y)) b.tom(x, y, -0.22);
    }
  }
  for (let y = Math.floor(cy - r - 1); y <= Math.ceil(cy + r + 1); y++) {
    for (let x = Math.floor(cx - r - 1); x <= Math.ceil(cx + r + 1); x++) {
      const dx = x + 0.5 - cx;
      const dy = y + 0.5 - cy;
      const rr = r + (ruido(x * 3, y * 3, 4, s) - 0.5) * 1.4;
      const d = Math.hypot(dx, dy * 1.08) / rr;
      if (d > 1) continue;
      if (d > 0.84) {
        pinta(b, x, y, dx + dy > -r * 0.4 ? f[0]! : f[1]!);
        continue;
      }
      const cacho = ruido(x, y, 1.6, s + 3);
      const v = 1.9 - (dx / r) * 0.9 - (dy / r) * 1.2 + (cacho - 0.5) * 1.6;
      pinta(b, x, y, tom(f, v, x, y, 0.8));
    }
  }
  if (frutas) {
    for (let k = 0; k < 4; k++) {
      pinta(b, Math.round(cx + (h(s, k, 1) - 0.5) * r * 1.3), Math.round(cy + (h(s, k, 2) - 0.5) * r * 1.2), FRUTA);
    }
  }
}

/** Um pinheiro escuro em três andares de galhos, a luz da esquerda. */
function pinheiro(b: Buf, cx: number, cy: number, r: number): void {
  const topo = cy - r * 1.7;
  const pe = cy + r * 0.7;
  for (let y = Math.floor(cy); y <= Math.ceil(pe + 2); y++) {
    for (let x = Math.floor(cx - r + 1); x <= Math.ceil(cx + r + 2); x++) {
      const d = Math.hypot((x + 0.5 - cx - 1.5) / (r * 0.9), (y + 0.5 - pe) / (r * 0.4));
      if (d < 1 && naPintura(x, y)) b.tom(x, y, -0.22);
    }
  }
  for (let y = Math.floor(topo); y <= Math.ceil(pe); y++) {
    const t = (y + 0.5 - topo) / (pe - topo);
    const andar = (t * 3) % 1;
    const meia = r * (0.2 + 0.8 * t) * (0.62 + 0.38 * andar);
    for (let x = Math.floor(cx - meia); x <= Math.ceil(cx + meia); x++) {
      const u = (x + 0.5 - cx) / Math.max(0.6, meia);
      if (Math.abs(u) > 1) continue;
      if (Math.abs(u) > 0.78 || y === Math.ceil(pe)) {
        pinta(b, x, y, C.pinho[0]!);
        continue;
      }
      pinta(b, x, y, tom(C.pinho, 2.6 - u * 1.4 - (andar < 0.3 ? 0.9 : 0) + (h(x, y, 970) - 0.5) * 0.6, x, y, 0.6));
    }
  }
}

function arvore(b: Buf, a: Arvore): void {
  if (a.tipo === 'pinho') pinheiro(b, a.x, a.y, a.r);
  else copa(b, a.x, a.y, a.r, a.tipo === 'outono' ? OUTONO : C.folha[a.f]!, a.tipo === 'fruta');
}

/** Onde há mata: fora dos muros e da beirada deles, longe do rio, da Aldeia, das estradas, do trigal, do lago e da rosa. */
function haMata(x: number, y: number): boolean {
  if (x > MURO.o - 9 && x < MURO.l + 9 && y > MURO.n - 8 && y < MURO.s + 16) return false;
  if (Math.abs(x - rioX(y)) < 10) return false;
  if (((x - ALDEIA.x) / (ALDEIA.rx + 4)) ** 2 + ((y - ALDEIA.y) / (ALDEIA.ry + 4)) ** 2 < 1) return false;
  if (y > 93 && y < 112 && x > MURO.l && x < ALDEIA.x) return false;
  if (Math.hypot(x - ROSA.x, y - ROSA.y) < ROSA.r + 6) return false;
  if (y > MURO.s + 10) {
    if (x > TRIGAL.x0 - 7 && x < TRIGAL.x1 + 6 && y > TRIGAL.y0 - 7 && y < TRIGAL.y1 + 5) return false;
    if (((x - LAGO.x) / (LAGO.rx + 7)) ** 2 + ((y - LAGO.y) / (LAGO.ry + 7)) ** 2 < 1) return false;
    if (Math.abs(x - EIXO) < 12) return false;
    if (y > 162 && y < 178 && x > TRIGAL.x1 && x < LAGO.x) return false;
  }
  return true;
}

/** As árvores da mata (copas que se encostam e se cobrem; manchas de pinheiros e de outono) e as dos pomares. */
function arvores(): Arvore[] {
  const lista: Arvore[] = [];
  for (let gy = 0; gy <= 45; gy++) {
    for (let gx = 0; gx <= 72; gx++) {
      const x = gx * 4.5 + (gy % 2) * 2.25 + (h(gx, gy, 980) - 0.5) * 3;
      const y = gy * 4.5 + (h(gx, gy, 981) - 0.5) * 3;
      if (x < P.x0 - 4 || x > P.x1 + 4 || y < P.y0 - 2 || y > P.y1 + 6 || !haMata(x, y)) continue;
      // ao sul de fora, a mata é mais rala entre os campos
      if (y > MURO.s + 10 && x > TRIGAL.x0 - 8 && x < LAGO.x + LAGO.rx + 10 && h(gx, gy, 982) < 0.35) continue;
      const pinhos = ruido(x, y, 22, 983) > 0.6;
      const t = h(gx, gy, 984);
      lista.push({
        x,
        y,
        r: (pinhos ? 3.8 : 3.7) + h(gx, gy, 985) * 1.8,
        tipo: pinhos && t > 0.15 ? 'pinho' : t < 0.07 ? 'outono' : 'folha',
        f: Math.min(3, Math.floor(ruido(x, y, 26, 986) * 4)),
      });
    }
  }
  // os pomares atrás da estufa e do anfiteatro, e algumas árvores junto aos muros, por dentro
  for (const x0 of [30, 186]) {
    for (let k = 0; k < 4; k++) {
      for (let j = 0; j < 2; j++) lista.push({ x: x0 + 7 + k * 13 + (j % 2) * 6, y: 41 + j * 9, r: 3.2, tipo: 'fruta', f: 1 });
    }
  }
  for (const [x, y] of [[29, 70], [30, 96], [28, 128], [239, 70], [238, 96], [240, 128]] as const) lista.push({ x, y, r: 3.4, tipo: 'folha', f: 0 });
  return lista.sort((a, c) => a.y - c.y);
}

// ---------------------------------------------------------------------------------------------------------------
// A muralha e as torres
// ---------------------------------------------------------------------------------------------------------------

/** Arenito em fiadas de 2 (blocos de 4, a junta escura), com a luz `v`. */
function pedra(x: number, y: number, v: number, s = 990): RGB {
  const fila = y >> 1;
  const xx = x + (fila % 2) * 2;
  const junta = y % 2 === 1 && xx % 4 === 0 ? -0.8 : y % 2 === 1 ? -0.25 : 0;
  return tonDe(PEDRA, v + junta + (h(xx >> 2, fila, s) - 0.5) * 0.5);
}

interface Torre {
  x: number;
  base: number;
  topo: number;
  r: number;
  cone: number;
  telha: RGB[];
  flamula?: RGB[] | null;
  janelas?: number[];
}

/** Uma torre redonda pequena: o corpo de fiadas com a sombra à direita, a coroa de ameias, o cone de telha e a flâmula. */
function torre(b: Buf, t: Torre): void {
  const { x: cx, base, topo, r } = t;
  for (let x = -r; x <= r; x++) {
    const u = x / (r + 0.5);
    const cos = Math.sqrt(1 - u * u);
    const desce = Math.round(cos * r * 0.22);
    const lu = 4.2 - u * 1.9 - u * u * 0.8;
    for (let y = topo; y < base + desce; y++) {
      let c = pedra(cx * 3 + Math.round(Math.asin(u) * r * 1.6), y, lu, 991);
      if (Math.abs(u) > 0.9) c = mistura(c, PEDRA[0]!, 0.35);
      pinta(b, cx + x, y, c);
    }
  }
  for (const y of t.janelas ?? []) {
    janela(b, cx - 1, y);
    janela(b, cx - 1, y + 1);
  }
  // a coroa: um pouco mais larga, os merlões com os vãos escuros e a sombra embaixo
  const rc = r + 1;
  for (let x = -rc; x <= rc; x++) {
    const u = x / (rc + 0.5);
    const lu = 4.6 - u * 1.8;
    const desce = Math.round(Math.sqrt(1 - u * u) * rc * 0.22);
    for (let yy = 0; yy < 4; yy++) {
      const y = topo - 4 + yy + desce;
      let c: RGB;
      if (yy === 0) c = (x + rc) % 3 === 2 ? VAO : tonDe(PEDRA, lu + 1);
      else if (yy === 3) c = PEDRA[1]!;
      else c = tonDe(PEDRA, lu - (yy === 2 ? 0.4 : 0));
      pinta(b, cx + x, y, c);
    }
  }
  // o cone de telha (nasce de dentro da coroa), com as fiadas e a luz da esquerda
  const yb = topo - 3;
  for (let k = 0; k <= t.cone; k++) {
    const meia = (r + 1.5) * Math.pow(1 - k / t.cone, 1.05);
    const y = yb - k;
    for (let x = Math.floor(-meia); x <= Math.ceil(meia); x++) {
      const u = meia > 0.6 ? x / (meia + 0.5) : 0;
      if (Math.abs(u) >= 1) continue;
      const v = 3.3 - u * 1.8 + (k % 2 === 0 ? -0.6 : 0.2) + (k === 0 ? -1.6 : 0) + (h(x, k, cx) - 0.5) * 0.5;
      pinta(b, cx + x, y, tonDe(t.telha, v));
    }
  }
  if (t.flamula) {
    const ponta = yb - t.cone;
    for (let y = ponta - 5; y < ponta; y++) pinta(b, cx, y, OURO[2]!);
    pinta(b, cx, ponta - 6, OURO[4]!);
    for (let k = 0; k < 4; k++) {
      const onda = k === 2 ? 1 : 0;
      pinta(b, cx + 1 + k, ponta - 5 + onda, t.flamula[3]!);
      if (k < 3) pinta(b, cx + 1 + k, ponta - 4 + onda, t.flamula[1]!);
    }
  }
}

/** A muralha de trás: a do norte (o adarve, a face de dentro, as ameias do lado de fora) e as dos lados, e as torres do norte. */
function muralhaDoFundo(b: Buf): void {
  peca(b, (k) => {
    for (let x = MURO.o - 2; x < MURO.l + 3; x++) {
      if ((x - MURO.o) % 3 !== 2) for (const y of [MURO.n - 4, MURO.n - 3]) pinta(k, x, y, y === MURO.n - 4 ? PEDRA[5]! : PEDRA[3]!);
      for (let y = MURO.n - 2; y <= MURO.n; y++) pinta(k, x, y, tonDe(PEDRA, 5.2 - (y === MURO.n ? 0.6 : 0) + (h(x >> 2, y, 992) - 0.5) * 0.6));
      for (let y = MURO.n + 1; y <= MURO.n + 6; y++) pinta(k, x, y, y === MURO.n + 6 ? PEDRA[2]! : pedra(x, y, 4.4));
    }
    for (const dx of [74, 94]) for (const lado of [-1, 1]) estandarte(k, EIXO + lado * dx - 2, MURO.n + 1, 4, 5, pertoDe('#286c64', '#286c64'));
    // os lados: o adarve de 4, as ameias do lado de fora (a luz da esquerda: a do oeste clara, a do leste na sombra)
    for (const [x0, fora] of [[MURO.o - 2, -1], [MURO.l - 3, 1]] as const) {
      for (let y = MURO.n - 2; y < MURO.s + 2; y++) {
        for (let i = 0; i < 6; i++) {
          const x = x0 + i;
          const borda = fora < 0 ? i === 0 : i === 5;
          const dentro = fora < 0 ? i === 5 : i === 0;
          let c: RGB;
          if (borda) c = (y - MURO.n) % 3 === 2 ? PEDRA[1]! : PEDRA[fora < 0 ? 6 : 4]!;
          else if (dentro) c = fora < 0 ? PEDRA[2]! : PEDRA[5]!;
          else c = tonDe(PEDRA, 5 - (fora > 0 ? 0.6 : 0) + (h(x, y >> 2, 993) - 0.5) * 0.6);
          pinta(k, x, y, c);
        }
      }
    }
  });
  for (const x of [MURO.o + 1, MURO.l - 1]) {
    peca(b, (k) => torre(k, { x, base: MURO.n + 8, topo: MURO.n - 6, r: 6, cone: 10, telha: TELHA, flamula: VERDE_AZUL, janelas: [MURO.n + 1] }));
  }
}

/** A muralha da frente: a do sul (as ameias, o adarve e a face alta), a casa de guarda com o arco e a grade, e as torres. */
function muralhaDaFrente(b: Buf): void {
  const S = MURO.s;
  peca(b, (k) => {
    for (let x = MURO.o - 2; x < MURO.l + 3; x++) {
      for (let y = S - 5; y <= S - 3; y++) pinta(k, x, y, tonDe(PEDRA, 5 - (y === S - 3 ? 0.8 : 0) + (h(x >> 2, y, 994) - 0.5) * 0.6));
      const merlao = (x - MURO.o) % 4 !== 3;
      for (let y = S - 2; y < S; y++) pinta(k, x, y, merlao ? (y === S - 2 ? PEDRA[6]! : PEDRA[4]!) : PEDRA[1]!);
      for (let y = S; y < S + 11; y++) pinta(k, x, y, y === S ? PEDRA[2]! : y === S + 10 ? PEDRA[1]! : pedra(x, y, 4.3 - (y - S) * 0.04));
    }
    // a casa de guarda, mais alta, com as ameias e o arco: dentro, a grade de ferro erguida e a passagem escura
    const x0 = EIXO - 10;
    const x1 = EIXO + 11;
    for (let x = x0; x < x1; x++) {
      for (let y = S - 12; y < S + 11; y++) {
        const dx = x + 0.5 - EIXO - 0.5;
        const arco = y >= S - 1 && (y >= S + 3 || Math.hypot(dx, y + 0.5 - (S + 3)) < 5.2);
        const aro = !arco && y >= S - 2 && (y >= S + 3 ? Math.abs(dx) < 6.2 : Math.hypot(dx, y + 0.5 - (S + 3)) < 6.4);
        let c: RGB;
        if (y < S - 10) c = (x - x0) % 3 === 2 ? VAO : y === S - 12 ? PEDRA[6]! : PEDRA[4]!;
        else if (y === S - 10) c = PEDRA[1]!;
        else if (arco) {
          const grade = y < S + 5 && ((x - EIXO + 20) % 2 === 0 || y % 2 === 0);
          c = grade ? (y === S + 4 && (x - EIXO) % 2 === 0 ? FERRO : luz(FERRO, 0.15)) : y >= S + 9 ? LAJE[1]! : VAO;
        } else if (aro) c = dx < 0 ? PEDRA[6]! : PEDRA[4]!;
        else c = pedra(x, y, 4.5 - (dx > 7 ? 0.5 : 0), 995);
        pinta(k, x, y, c);
      }
    }
    // o estandarte azul-petróleo em cima do arco e os da face da muralha, de 20 em 20
    const petroleo = pertoDe('#286c64', '#286c64');
    estandarte(k, EIXO - 2, S - 8, 5, 5, petroleo);
    for (const dx of [34, 54, 74, 94]) for (const lado of [-1, 1]) estandarte(k, EIXO + lado * dx - 2, S + 1, 4, 7, petroleo);
  });
  for (const x of [MURO.o + 1, MURO.l - 1]) {
    peca(b, (k) => torre(k, { x, base: S + 12, topo: S - 6, r: 6, cone: 10, telha: TELHA, flamula: VERDE_AZUL, janelas: [S + 1] }));
  }
  for (const lado of [-1, 1]) {
    peca(b, (k) => torre(k, { x: EIXO + lado * 13, base: S + 12, topo: S - 10, r: 4, cone: 8, telha: TELHA, flamula: VERDE_AZUL, janelas: [S - 4] }));
  }
  // as moitas floridas ao pé da muralha, por fora
  for (let x = MURO.o + 8; x < MURO.l - 6; x += 7) {
    if (Math.abs(x - EIXO) < 20) continue;
    copa(b, x + (h(x, 1, 996) - 0.5) * 3, S + 14, 2.2, C.folha[1]!, false);
    if (h(x, 2, 997) > 0.5) pinta(b, x, S + 13, C.flores[h(x, 3, 998) > 0.5 ? 5 : 3]!);
  }
}

/** O portão lateral do leste: a torrinha quadrada com o telhado de telha e o arco por onde sai a estrada. */
function portaoLateral(b: Buf): void {
  peca(b, (k) => {
    const x0 = MURO.l - 5;
    const x1 = MURO.l + 6;
    for (let y = 92; y < 108; y++) {
      for (let x = x0; x < x1; x++) {
        let c: RGB;
        if (y < 98) {
          // o telhado de quatro águas visto do alto
          const meio = Math.abs(x + 0.5 - (x0 + x1) / 2);
          c = tonDe(TELHA, 3.4 - (x > (x0 + x1) / 2 ? 1.2 : 0) + (y - 92) * 0.1 - (meio > 4 ? 0.6 : 0) - ((y + x) % 3 === 0 ? 0.5 : 0));
        } else if (y === 98) c = TELHA[1]!;
        else if (x >= x1 - 3 && y >= 100 && y < 106) c = VAO;
        else c = pedra(x, y, 4.2);
        pinta(k, x, y, c);
      }
    }
  });
}

// ---------------------------------------------------------------------------------------------------------------
// As construções dos terrenos
// ---------------------------------------------------------------------------------------------------------------

/** A estufa (a oeste): a base de pedra, as paredes e o telhado de vidro com a armação escura e as plantas lá dentro. */
function estufa(b: Buf): void {
  const x0 = 34;
  const x1 = 79;
  const xm = 56;
  peca(b, (k) => {
    for (let y = 60; y < 92; y++) {
      for (let x = x0; x < x1; x++) {
        const transepto = Math.abs(x - xm) <= 6;
        const topo = transepto ? 62 : 66;
        if (y < topo) continue;
        const planta = ruido(x, y, 2.5, 1000);
        const verde = tom(C.folha[1]!, 1.5 + planta * 2.5, x, y);
        let c: RGB;
        if (y >= 89) c = y === 89 ? LAJE[4]! : LAJE[1]!;
        else if (y >= 79) {
          // a parede de vidro: os montantes e a travessa escuros, o vidro com as plantas atrás e o reflexo
          const montante = (x - x0) % 4 === 0 || y === 84 || x === x1 - 1 || (transepto && Math.abs(x - xm) === 6);
          const reflexo = (x - y + 200) % 9 < 2;
          c = montante ? VIDRO[1]! : mistura(tonDe(VIDRO, reflexo ? 4.6 : 3.4), verde, planta > 0.45 ? 0.45 : 0.2);
        } else {
          // o telhado de vidro, de cima: a cumeeira clara, a armação em grade, mais claro do lado da luz
          const cume = transepto ? x === xm : y === 72;
          const grade = (x - x0) % 4 === 0 || (y - topo) % 3 === 0;
          const v = 3.4 + (y < 72 && !transepto ? 0.5 : -0.2) + ((x - y + 200) % 11 < 2 ? 1.1 : 0);
          c = cume ? VIDRO[4]! : grade ? VIDRO[1]! : mistura(tonDe(VIDRO, v), verde, planta > 0.5 ? 0.35 : 0.12);
        }
        pinta(k, x, y, c);
      }
    }
    // a porta do transepto (escura, de folha dupla) e o pináculo dourado
    for (let y = 84; y < 89; y++) for (let x = xm - 2; x <= xm + 2; x++) pinta(k, x, y, x === xm ? VIDRO[1]! : y === 84 ? VIDRO[1]! : VAO);
    pinta(k, xm, 61, VIDRO[5]!);
    pinta(k, xm, 60, OURO[3]!);
  });
  if (b.noite) for (const x of [44, 56, 68]) luzes.push([x, 82, 6]);
}

/** O anfiteatro (a leste): a arcada em ruína no fundo, as arquibancadas em meia-lua abertas para o sul e o palco de terra. */
function anfiteatro(b: Buf): void {
  const cx = 212.5;
  const cy = 88;
  const rx = 23;
  const ry = 15;
  peca(b, (k) => {
    // as arquibancadas: cada degrau com o assento claro, o espelho mais escuro e a junta
    for (let y = cy - ry; y <= cy + 1; y++) {
      for (let x = Math.floor(cx - rx); x <= Math.ceil(cx + rx); x++) {
        const dx = (x + 0.5 - cx) / rx;
        const dy = (y + 0.5 - cy) / ry;
        const d = Math.hypot(dx, Math.min(0, dy));
        if (d > 1 || Math.abs(dx) > 1) continue;
        let c: RGB;
        if (d < 0.34) c = tom(TERRA, 3.3 + (h(x, y, 1010) - 0.5) * 0.8, x, y);
        else {
          const anel = (d - 0.34) / 0.11;
          const f = anel - Math.floor(anel);
          const v = f < 0.5 ? 5.1 : f < 0.85 ? 3.6 : 2;
          c = tonDe(PEDRA, v - dx * 0.7 + (h(Math.floor(anel), x >> 2, 1011) - 0.5) * 0.5);
        }
        if (y >= cy) c = y === cy ? PEDRA[5]! : PEDRA[2]!;
        pinta(k, x, y, c);
      }
    }
    // a arcada do fundo: o muro de pé sobre a borda de cima, com os arcos escuros, quebrado em dois lugares
    for (let x = Math.floor(cx - rx); x <= Math.ceil(cx + rx); x++) {
      const u = (x + 0.5 - cx) / rx;
      if (Math.abs(u) > 0.97) continue;
      const yb = Math.round(cy - ry * Math.sqrt(1 - u * u));
      const ruina = Math.abs(u + 0.62) < 0.1 || Math.abs(u - 0.48) < 0.08;
      const alto = ruina ? 3 : 8;
      const i = (x - Math.floor(cx - rx)) % 5;
      for (let yy = 0; yy < alto; yy++) {
        const y = yb - yy;
        let c: RGB;
        if (yy === alto - 1) c = ruina ? PEDRA[3]! : PEDRA[6]!;
        else if (!ruina && i >= 1 && i <= 3 && yy >= 1 && yy <= 5 && !(yy === 5 && i !== 2)) c = VAO;
        else c = tonDe(PEDRA, 4.4 - u * 1.4 - (yy === 0 ? 1 : 0));
        pinta(k, x, y, c);
      }
    }
  });
}

/** A ponte quebrada sobre o rio: as tábuas, o corrimão de postes, o vão no meio com as pontas lascadas. */
function ponte(b: Buf): void {
  const cx = rioX(101);
  peca(b, (k) => {
    for (let x = Math.round(cx - 8); x <= Math.round(cx + 8); x++) {
      const meio = x + 0.5 - cx;
      for (let y = 99; y <= 105; y++) {
        const lasca = Math.abs(meio) < 1.6 + (h(x, y, 1020) > 0.5 ? 1 : 0) + (y % 2);
        if (lasca && y > 99 && y < 105) continue;
        if (lasca) continue;
        const corrimao = y === 99 || y === 105;
        const c = corrimao ? (x % 3 === 0 ? MADEIRA[1]! : MADEIRA[3]!) : tonDe(MADEIRA, (x % 2 === 0 ? 2.6 : 3.4) + (h(x, y, 1021) - 0.5) * 0.8);
        pinta(k, x, y, c);
      }
    }
  });
  for (let x = Math.round(cx - 7); x <= Math.round(cx + 7); x++) if (naPintura(x, 106)) b.tom(x, 106, -0.3);
}

/** A Aldeia, além do rio: as casinhas de telhado vermelho e de palha, a fonte de pedra no meio. */
function aldeia(b: Buf): void {
  const casas: [number, number, RGB[]][] = [
    [283, 84, TELHA],
    [297, 88, PALHA],
    [285, 112, PALHA],
    [298, 114, TELHA],
    [291, 76, TELHA],
  ];
  peca(b, (k) => {
    for (const [x0, y0, teto] of casas) {
      for (let y = y0; y < y0 + 9; y++) {
        for (let x = x0; x < x0 + 9; x++) {
          let c: RGB;
          if (y < y0 + 5) {
            const cume = y === y0;
            c = tonDe(teto, cume ? 4.5 : 3.2 - (x > x0 + 5 ? 0.9 : 0) - ((y - y0) % 2 === 0 ? 0.5 : 0));
          } else if (y === y0 + 5) c = teto[1]!;
          else if (x === x0 + 2 && y > y0 + 5) c = MADEIRA[1]!;
          else if (x === x0 + 6 && y === y0 + 7) c = VAO;
          else c = tonDe(CAL, 3.4 - (x > x0 + 6 ? 0.8 : 0));
          pinta(k, x, y, c);
        }
      }
    }
    for (const [x, y] of [[291, 99], [292, 99], [291, 100], [292, 100]] as const) pinta(k, x, y, x === 291 && y === 99 ? C.agua[3]! : LAJE[4]!);
  });
  for (const [x0, y0] of casas) janela(b, x0 + 6, y0 + 7, 6);
}

// ---------------------------------------------------------------------------------------------------------------
// O castelo
// ---------------------------------------------------------------------------------------------------------------

/** Uma fachada de arenito: fiadas de 2, a luz da esquerda, o friso claro em cima, a sombra no pé e as janelas em arco. */
function fachada(b: Buf, x0: number, x1: number, topo: number, base: number, janelas: number[], passo = 5): void {
  for (let y = topo; y < base; y++) {
    for (let x = x0; x < x1; x++) {
      const v = 4.4 - ((x - x0) / (x1 - x0)) * 0.7 - (y > base - 3 ? 0.6 : 0);
      pinta(b, x, y, y === topo ? PEDRA[6]! : y === base - 1 ? PEDRA[1]! : pedra(x, y, v));
    }
  }
  for (const yj of janelas) {
    for (let x = x0 + 3; x + 1 < x1 - 2; x += passo) {
      janela(b, x, yj);
      janela(b, x, yj + 1);
      pinta(b, x + 1, yj + 1, b.noite ? ACESA : VAO);
      pinta(b, x - 1, yj + 2, PEDRA[6]!);
      pinta(b, x, yj + 2, PEDRA[6]!);
      pinta(b, x + 1, yj + 2, PEDRA[5]!);
    }
  }
}

/** Um telhado de quatro águas visto do alto: a água da frente (trapézio) com as fiadas de telha, as pontas na luz e na sombra. */
function telhado(b: Buf, x0: number, x1: number, base: number, alto: number, recuo: number, telha: RGB[]): void {
  for (let k = 0; k < alto; k++) {
    const y = base - 1 - k;
    const l = Math.round(x0 + (recuo * k) / alto);
    const r = Math.round(x1 - (recuo * k) / alto);
    for (let x = l; x < r; x++) {
      const pontaE = x - l < recuo * (1 - k / alto) * 0.9;
      const pontaD = r - 1 - x < recuo * (1 - k / alto) * 0.9;
      let v = 3.2 + (k % 2 === 0 ? -0.5 : 0.2) + (h(x >> 1, k, 1030) - 0.5) * 0.5;
      if ((x + (Math.floor(k / 2) % 2) * 2) % 4 === 0 && !pontaE && !pontaD) v -= 0.4;
      if (pontaE) v += 0.9;
      if (pontaD) v -= 1.2;
      if (k === 0) v = 0.8;
      if (k === alto - 1) v += 0.9;
      pinta(b, x, y, tonDe(telha, v));
    }
  }
}

/** Um estandarte pendurado: a vara dourada, o pano da cor com a ponta embaixo e o botão de ouro no meio. */
function estandarte(b: Buf, x: number, y: number, w: number, hh: number, cor: RGB[]): void {
  for (let xx = -1; xx <= w; xx++) pinta(b, x + xx, y, xx < 0 || xx === w ? OURO[4]! : OURO[2]!);
  const m = (w - 1) / 2;
  for (let xx = 0; xx < w; xx++) {
    const fundo = hh - Math.round(Math.abs(xx - m) * (2 / Math.max(1, m)));
    for (let yy = 1; yy <= fundo; yy++) {
      let c = xx === 0 ? cor[3]! : xx === w - 1 ? cor[1]! : cor[2]!;
      if (yy === fundo) c = OURO[2]!;
      else if (yy === 1) c = cor[0]!;
      pinta(b, x + xx, y + yy, c);
    }
  }
  pinta(b, x + Math.round(m), y + Math.round(hh * 0.45), OURO[4]!);
  if (w >= 5) pinta(b, x + Math.round(m), y + Math.round(hh * 0.45) + 1, OURO[2]!);
}

/** A rosácea do Grande Hall: o aro de pedra e os vidros coloridos em oito pétalas (acesa à noite). */
function rosacea(b: Buf, cx: number, cy: number, r: number): void {
  const vidros = pal('#3a6ab0', '#b03a3a', '#e8b040', '#3a8a5a');
  for (let y = Math.floor(cy - r - 1); y <= Math.ceil(cy + r + 1); y++) {
    for (let x = Math.floor(cx - r - 1); x <= Math.ceil(cx + r + 1); x++) {
      const dx = x + 0.5 - cx;
      const dy = y + 0.5 - cy;
      const d = Math.hypot(dx, dy);
      if (d > r + 1) continue;
      if (d > r - 0.6) {
        pinta(b, x, y, dx + dy < 0 ? PEDRA[6]! : PEDRA[3]!);
        continue;
      }
      const ang = Math.floor(((Math.atan2(dy, dx) + Math.PI) / (Math.PI * 2)) * 8);
      const c = d < 1.2 ? OURO[4]! : vidros[ang % 4]!;
      if (b.noite) b.px(x, y, luz(c, 0.25), 1, true);
      else pinta(b, x, y, luz(c, -0.1));
    }
  }
  if (b.noite) luzes.push([cx, cy, 7]);
}

/** As cores dos estandartes, com as de sempre quando os dados não trazem. */
function coresDe(cores: CoresDoMapa) {
  return {
    hall: pertoDe(cores.castelo, '#d9a441'),
    retratos: pertoDe(cores.retratos, '#8a6aa8'),
    oeste: pertoDe(cores.oeste, '#3d6b5c'),
    leste: pertoDe(cores.leste, '#9a4430'),
    escada: pertoDe(cores.escada, '#4a3f73'),
    fundo: pertoDe(cores.fundo, '#6a645b'),
  };
}

/** A Sala dos Retratos (atrás, à esquerda): a galeria de janelas altas e o telhado de ardósia. */
function salaDosRetratos(b: Buf, cor: RGB[]): void {
  peca(b, (k) => {
    telhado(k, 92, 124, 47, 10, 5, ARDOSIA);
    fachada(k, 92, 124, 47, FUNDO, []);
    for (let x = 95; x < 122; x += 4) for (let y = 50; y < 56; y++) janela(k, x, y, y === 52 ? 4 : 0);
    estandarte(k, 106, 49, 5, 9, cor);
  });
}

/** A ala do fundo (atrás, à direita), em obras: as paredes pela metade, os andaimes, o guindaste e as pedras no chão. */
function alaEmObras(b: Buf, cor: RGB[]): void {
  peca(b, (k) => {
    const x0 = 145;
    const x1 = 177;
    for (let x = x0; x < x1; x++) {
      const topo = 50 + Math.round(h(x >> 1, 0, 1040) * 5) + (x > 165 ? 3 : 0);
      for (let y = topo; y < FUNDO; y++) pinta(k, x, y, y === topo ? PEDRA[5]! : pedra(x, y, 4.6 - (x - x0) * 0.02));
    }
    // os andaimes: os paus de pé, as tábuas e as diagonais
    for (let x = x0 + 1; x < x1; x += 7) for (let y = 42; y < FUNDO; y++) pinta(k, x, y, MADEIRA[3]!);
    for (const y of [45, 53]) {
      for (let x = x0; x < x1; x++) {
        pinta(k, x, y, MADEIRA[4]!);
        pinta(k, x, y + 1, MADEIRA[1]!);
      }
    }
    for (let i = 0; i < 7; i++) pinta(k, x0 + 2 + i, 46 + i, MADEIRA[2]!);
    // o guindaste de madeira com a corda e a pedra pendurada
    const gx = x1 + 1;
    for (let y = 30; y < FUNDO; y++) pinta(k, gx, y, y % 4 === 0 ? MADEIRA[1]! : MADEIRA[3]!);
    for (let x = gx - 13; x <= gx + 3; x++) pinta(k, x, 31, x === gx ? MADEIRA[4]! : MADEIRA[3]!);
    for (let y = 32; y < 39; y++) pinta(k, gx - 11, y, MADEIRA[1]!);
    for (let y = 39; y < 41; y++) for (let x = gx - 13; x < gx - 9; x++) pinta(k, x, y, y === 39 ? PEDRA[5]! : PEDRA[3]!);
    for (let y = 32; y < 34; y++) for (let x = gx + 2; x < gx + 4; x++) pinta(k, x, y, PEDRA[2]!);
    estandarte(k, x0 + 9, 46, 4, 6, cor);
  });
}

/** O castelo inteiro, de trás para a frente, cada parte com o estandarte da sua área. */
function castelo(b: Buf, cores: CoresDoMapa): void {
  const c = coresDe(cores);
  // atrás: a Sala dos Retratos, a ala em obras e a torre do meio (a mais alta: a escadaria sobe a ela)
  salaDosRetratos(b, c.retratos);
  alaEmObras(b, c.fundo);
  peca(b, (k) => {
    torre(k, { x: EIXO, base: FUNDO, topo: 37, r: 8, cone: 16, telha: TELHA, flamula: c.escada, janelas: [39] });
    estandarte(k, EIXO - 3, 43, 7, 10, c.escada);
  });
  // a frente: as duas alas, com as janelas e o estandarte de cada área
  for (const [x0, x1, cor] of [[90, 113, c.oeste], [156, 179, c.leste]] as const) {
    peca(b, (k) => {
      telhado(k, x0, x1, 74, 10, 5, TELHA);
      fachada(k, x0, x1, 74, BASE, [78, 87]);
      estandarte(k, Math.round((x0 + x1) / 2) - 3, 76, 6, 12, cor);
    });
  }
  // o Grande Hall: o telhado alto, as ameias, a rosácea, os estandartes, a porta em arco e a escadaria
  peca(b, (k) => {
    telhado(k, 116, 153, 70, 16, 8, TELHA);
    fachada(k, 116, 153, 70, BASE, []);
    for (let x = 116; x < 153; x++) if ((x - 116) % 3 !== 2) for (const y of [68, 69]) pinta(k, x, y, y === 68 ? PEDRA[6]! : PEDRA[4]!);
    rosacea(k, EIXO + 0.5, 77.5, 4.6);
    for (const x of [119, 146]) estandarte(k, x, 72, 5, 11, c.hall);
    for (let y = 84; y < BASE; y++) {
      for (let x = EIXO - 5; x <= EIXO + 5; x++) {
        const dx = x - EIXO;
        const d = y < 88 ? Math.hypot(dx, y + 0.5 - 88) : Math.abs(dx);
        if (d > 5.4) continue;
        if (d > 4.2) pinta(k, x, y, dx < 0 ? PEDRA[6]! : PEDRA[4]!);
        else pinta(k, x, y, dx === 0 ? MADEIRA[0]! : (x + y) % 4 === 0 ? OURO[2]! : tonDe(MADEIRA, dx < 0 ? 3 : 2.2));
      }
    }
    for (const x of [EIXO - 7, EIXO + 7]) {
      pinta(k, x, 87, FERRO);
      janela(k, x, 88, 8);
    }
    for (let s = 0; s < 5; s++) {
      for (let x = EIXO - 6 - s * 2; x <= EIXO + 6 + s * 2; x++) pinta(k, x, BASE + s, s % 2 === 0 ? (x < EIXO ? PEDRA[6]! : PEDRA[5]!) : PEDRA[2]!);
    }
  });
  // as torres da frente: as duas de telha do lado do Grande Hall e as duas de ardósia nas pontas
  for (const lado of [-1, 1]) {
    peca(b, (k) => torre(k, { x: EIXO + lado * 48, base: BASE + 1, topo: 60, r: 5, cone: 11, telha: ARDOSIA, flamula: lado < 0 ? c.oeste : c.leste, janelas: [64, 80] }));
  }
  for (const lado of [-1, 1]) {
    peca(b, (k) => torre(k, { x: EIXO + lado * 20, base: BASE + 1, topo: 52, r: 6, cone: 14, telha: TELHA, flamula: c.hall, janelas: [56, 70, 84] }));
  }
}

// ---------------------------------------------------------------------------------------------------------------
// A rosa dos ventos e a luz de vela
// ---------------------------------------------------------------------------------------------------------------

const LIS = ['..#..', '.###.', '#.#.#', '#####', '..#..', '.###.'];

/** A rosa dos ventos num disco de papel: oito pontas de duas cores, o botão de ouro e a flor-de-lis no norte. */
function rosaDosVentos(b: Buf): void {
  const { x: cx, y: cy, r } = ROSA;
  const pontas: [number, number, number, RGB, RGB][] = [];
  for (let i = 0; i < 4; i++) pontas.push([Math.PI / 4 + (i * Math.PI) / 2, r * 0.62, 1.8, PAPEL[1]!, PAPEL[4]!]);
  for (let i = 0; i < 4; i++) pontas.push([-Math.PI / 2 + (i * Math.PI) / 2, r, 2.6, i === 0 ? rgb('#a8321e') : TINTA, i === 0 ? OURO[3]! : PAPEL[6]!]);
  for (let y = Math.floor(cy - r - 4); y <= Math.ceil(cy + r + 4); y++) {
    for (let x = Math.floor(cx - r - 4); x <= Math.ceil(cx + r + 4); x++) {
      const dx = x + 0.5 - cx;
      const dy = y + 0.5 - cy;
      const d = Math.hypot(dx, dy);
      if (d > r + 3.2) continue;
      let c: RGB = d > r + 2.2 ? TINTA : d > r + 1.4 ? PAPEL[6]! : d > r + 0.7 ? PAPEL[2]! : tom(PAPEL, 5.2, x, y, 0.5);
      for (const [fi, L, bw, escura, clara] of pontas) {
        const ao = dx * Math.cos(fi) + dy * Math.sin(fi);
        const lado = -dx * Math.sin(fi) + dy * Math.cos(fi);
        if (ao > 0 && ao < L && Math.abs(lado) < bw * (1 - ao / L) + 0.3) c = lado > 0 ? escura : clara;
      }
      if (d < 1.6) c = OURO[3]!;
      if (d < 0.8) c = OURO[1]!;
      pinta(b, x, y, c);
    }
  }
  LIS.forEach((linha, yy) => {
    for (let xx = 0; xx < 5; xx++) if (linha[xx] === '#') pinta(b, Math.floor(cx) - 2 + xx, Math.floor(cy - r - 10) + yy, xx < 2 ? rgb('#c0402a') : rgb('#8a2a18'));
  });
}

// ---------------------------------------------------------------------------------------------------------------

/** O mapa dos terrenos inteiro (sem noite: é um desenho). */
export function desenharMapa(cores: CoresDoMapa = {}): Buf {
  luzes = [];
  const b = new Buf(W, H, false, 1);
  papel(b);
  moldura(b);
  chao(b);
  rio(b);
  lago(b);
  trigal(b);
  estradas(b);
  calcamento(b);
  jardim(b, 40, 121, -1);
  jardim(b, 148, 229, 1);
  chafariz(b);
  postesEBancos(b);
  const todas = arvores();
  for (const a of todas) if (a.y < MURO.s) arvore(b, a);
  muralhaDoFundo(b);
  estufa(b);
  anfiteatro(b);
  castelo(b, cores);
  portaoLateral(b);
  muralhaDaFrente(b);
  for (const a of todas) if (a.y >= MURO.s) arvore(b, a);
  ponte(b);
  aldeia(b);
  rosaDosVentos(b);
  return b;
}
