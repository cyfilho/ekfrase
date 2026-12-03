// SPDX-License-Identifier: MPL-2.0

/**
 * As salas do CASTELO CENTRAL por dentro (A2; DEC-P073), toda por código (DEC-P007), desenhadas lado a lado com as
 * referências do Alcy (`portal-ekfrase/referencias/castelo-central/`; só inspiração, nada delas entra no Git):
 *
 * - `decorarSalao` pinta, por cima do chão comum (`chaoInterior`), a parede do fundo e o piso de cada sala: o GRANDE
 *   HALL (em `grande-hall.ts`, A2-3); o CORREDOR de uma ala (A2-4, `corredor-das-alas-01/02.png`: a cantaria morna
 *   com a cornija de dentículos, as tochas grandes com a poça de luz, os estandartes da cor da ala, o assoalho castanho
 *   ou as lajes polidas, os feixes de luz, o tapete em T de damasco, a teia no canto, o parapeito de baixo) e a SALA
 *   DOS RETRATOS (A2-4, `sala-dos-retratos.png`: o lambri escuro, as pilastras com o capitel de pedra, os estandartes
 *   azul-petróleo, as arandelas de três velas, o cordão de veludo nos pilares dourados, as lajes de arenito com musgo,
 *   o tapete roxo com as flores-de-lis, o parapeito de madeira com os degraus).
 * - `moveisDoCastelo` desenha os objetos: as portas (A2-4, de `portas-dos-apps.png`: 48 × 80, pilastras com pináculos,
 *   o pano da cor do app com o escudo e o símbolo, o arco de aduelas, a porta dupla com ferragens, degraus; em obras,
 *   tábuas, musgo e a faixa listrada; a dos Retratos, dourada), a passagem dos lados do Grande Hall (o arco aberto da
 *   mesma folha, deitado na parede), os retratos (`retratos.png`: a moldura lavrada com as pedras e a pintura de cada
 *   app; em obras, o pano), as urnas pequenas de flores; e manda ao `grande-hall.ts` o mapa, as colunas, os lustres,
 *   as armaduras, os candelabros, as urnas grandes e os bancos de veludo.
 */
import { C, tonDe } from './cores';
import { T } from './chao';
import {
  armadura,
  bancoVeludo,
  barra,
  candelabro,
  cantaria,
  coluna,
  estandarte,
  laje,
  lados,
  lareiraGrande,
  lustre,
  mapa,
  parapeito,
  pintarGrandeHall,
  TINTAS,
  tom,
  urna,
  veludo,
} from './grande-hall';
import { meiosDepoisDasPortas } from './central';
import { altura, ladrilho, largura, type Cena, type Objeto } from './mundo';
import type { Pincel } from './objetos';
import { acender, vela } from './fogo';
import { Buf, h, luz, mistura, rampa, rgb, ruido, type RGB } from './pixels';

const { PEDRA, CREME, OURO: OU, RUBI, ACO, PETROLEO } = TINTAS;
const paleta = (...c: string[]): RGB[] => c.map(rgb);
const OURO = rampa('#d9a441');
const VITRAL = ['#c0392b', '#2e6fb0', '#e0b030', '#3f9a5a', '#8e4fb0', '#d9673a'].map(rgb);
/** As tábuas do assoalho dos corredores: o castanho fundo da referência. */
const TABUA = paleta('#1c0c05', '#2e170a', '#43210e', '#592c13', '#6e3818', '#84461e', '#9c5826', '#b46c30');
/** O lambri escuro da Sala dos Retratos. */
const LAMBRI = paleta('#120804', '#1e0f07', '#2c170b', '#3b2010', '#4c2a15', '#5e361b', '#744424', '#8c552e');
/** O veludo roxo do tapete da Sala dos Retratos. */
const AMETISTA = paleta('#16081e', '#22102e', '#30183f', '#3e2052', '#4c2a64', '#5c3478', '#70448e');
/** O arenito claro do chão da Sala dos Retratos (bege, menos laranja que o do salão). */
const ARENITO = paleta('#2e1c0e', '#4c301c', '#6c482a', '#8c623a', '#a87c4c', '#c0945c', '#d4aa70', '#e4c088', '#f0d4a2');
const MUSGO = paleta('#1e2a10', '#2e4016', '#42581c', '#5a7424');

/** Um arco ogival (o contorno de cima dos vitrais e das portas): está dentro do vão? */
function dentroDoArco(x: number, y: number, w: number, alturaArco: number): boolean {
  if (y >= alturaArco) return x >= 0 && x < w;
  const meio = (w - 1) / 2;
  const dy = (alturaArco - y) / alturaArco;
  return Math.abs(x - meio) <= meio * Math.sqrt(Math.max(0, 1 - dy * dy));
}

/** Uma flor-de-lis dourada (o enfeite do escudo das portas), com o pé em (x, y). */
function florDeLis(b: Buf, x: number, y: number): void {
  const o = OURO;
  for (const [dx, dy, t] of [
    [0, -8, 4], [0, -7, 3], [-1, -6, 3], [0, -6, 3], [1, -6, 2], [0, -5, 3], [0, -4, 3],
    [-3, -6, 3], [-3, -5, 2], [-2, -4, 3], [-1, -3, 2], [3, -6, 2], [3, -5, 2], [2, -4, 2], [1, -3, 2],
    [-2, -2, 3], [-1, -2, 3], [0, -2, 3], [1, -2, 2], [2, -2, 2], [0, -1, 2], [-1, 0, 2], [1, 0, 1],
  ] as const) b.px(x + dx, y + dy, o[t]!);
}

/** A flor-de-lis miúda (5 × 6) dos tapetes e dos estandartes estreitos. */
const LIS_MIUDA = ['..#..', '.###.', '#.#.#', '#####', '..#..', '.#.#.'];
const naLis = (x: number, y: number) => LIS_MIUDA[y]?.[x] === '#';

export function decorarSalao(b: Buf, cena: Cena): void {
  const tipo = cena.estilo?.salao;
  if (tipo === 'hall') pintarGrandeHall(b, cena);
  else if (tipo === 'corredor') corredor(b, cena);
  else if (tipo === 'retratos') retratos(b, cena);
}

/** O chão da sala (sem parede nem saída). */
const noChao = (cena: Cena, X: number, Y: number) => {
  const l = ladrilho(cena, X >> 4, Y >> 4);
  return l !== 'W' && l !== 'e';
};

// ---------------------------------------------------------------- o tapete em T (corredores e retratos)

interface Ret {
  x0: number;
  x1: number;
  y0: number;
  y1: number;
}

/** O tapete em T, lido da planta (em px): a faixa (as fileiras largas) e a passadeira que desce dela até a saída. */
function tapeteDaPlanta(cena: Cena): { faixa: Ret; passadeira: Ret } | null {
  const L = largura(cena);
  const A = altura(cena);
  const linhas: number[][] = [];
  for (let y = 0; y < A; y++) {
    const xs: number[] = [];
    for (let x = 0; x < L; x++) if (ladrilho(cena, x, y) === 'r') xs.push(x);
    linhas.push(xs);
  }
  const largas = linhas.map((xs, y) => (xs.length > 4 ? y : -1)).filter((y) => y >= 0);
  if (!largas.length) return null;
  const fy0 = largas[0]!;
  const fy1 = largas[largas.length - 1]! + 1;
  const fx = linhas[fy0]!;
  const baixo = linhas[fy1] ?? [];
  return {
    faixa: { x0: fx[0]! * T, x1: (fx[fx.length - 1]! + 1) * T, y0: fy0 * T, y1: fy1 * T },
    passadeira: { x0: (baixo[0] ?? 0) * T, x1: ((baixo[baixo.length - 1] ?? -1) + 1) * T, y0: fy0 * T, y1: A * T },
  };
}

/**
 * O tapete em T: a barra dourada (a do Grande Hall) que dobra em esquadria onde a passadeira sai da faixa, e o miolo de
 * veludo com o desenho repetido: o damasco vermelho (o desenho mais claro, numa treliça) ou as flores-de-lis douradas.
 */
function tapeteT(b: Buf, cena: Cena, ru: readonly RGB[], v0: number, desenho: 'damasco' | 'lis'): void {
  const t = tapeteDaPlanta(cena);
  if (!t) return;
  const { faixa: f, passadeira: p } = t;
  const meio = (f.y0 + f.y1) / 2;
  for (let Y = f.y0; Y < p.y1; Y++) {
    for (let X = f.x0; X < f.x1; X++) {
      if (ladrilho(cena, X >> 4, Y >> 4) !== 'r') continue;
      const lado = Math.min(X - f.x0, f.x1 - 1 - X);
      const dh = Y < f.y1 ? Math.min(lado, Y - f.y0, f.y1 - 1 - Y) : -1;
      const dv = X >= p.x0 && X < p.x1 && Y >= meio ? Math.min(X - p.x0, p.x1 - 1 - X) : -1;
      const d = Math.max(dh, dv);
      const ao = d === dv || d === lado ? Y : X;
      const borda = barra(d, ao, X, Y, v0, ru);
      if (borda) {
        b.px(X, Y, borda);
        continue;
      }
      // o miolo: um desenho a cada 12 × 10 px, as fileiras desencontradas
      const fila = Math.floor((Y - f.y0) / 10);
      const mx = (((X - f.x0 + (fila % 2) * 6) % 12) + 12) % 12;
      const my = (Y - f.y0) % 10;
      const lis = mx >= 3 && mx < 8 && my >= 2 && my < 8 && naLis(mx - 3, my - 2);
      let c = veludo(X, Y, v0, ru);
      if (desenho === 'damasco') {
        if (lis) c = veludo(X, Y, v0 + 1.2, ru);
        else if ((X - f.x0 + Y) % 12 === 0 || (X - f.x0 - Y + 1200) % 12 === 0) c = veludo(X, Y, v0 - 0.7, ru);
      } else if (lis) c = mistura(c, OU[3]!, 0.6);
      b.px(X, Y, c);
    }
  }
}

// ---------------------------------------------------------------- o corredor de uma ala

/** O assoalho castanho: tábuas de 6 px de 28 a 52 de comprido, os veios, as juntas escuras e os pregos. */
function assoalho(X: number, Y: number): RGB {
  const fila = Math.floor(Y / 6);
  const iy = Y - fila * 6;
  const comp = 28 + Math.floor(h(fila, 4, 711) * 4) * 8;
  const off = Math.floor(h(fila, 3, 710) * comp);
  const k = Math.floor((X + off) / comp);
  const ix = (X + off) % comp;
  if (iy === 5) return tom(TABUA, 0.9, X, Y, 0.4);
  if (ix === 0) return TABUA[1]!;
  if ((ix === 3 || ix === comp - 3) && iy === 2) return TABUA[1]!;
  let v = 3.7 + (h(k, fila, 712) - 0.5) * 1.6 + (ruido(X * 0.25, Y * 2, 3, 713) - 0.5) * 1;
  if (iy === 0) v += 0.9;
  if (ix === 1) v += 0.5;
  if (Math.abs(Math.sin(X * 0.11 + h(k, fila, 714) * 6 + iy * 0.9)) < 0.09) v -= 0.9; // os veios
  return tom(TABUA, v, X, Y);
}

/** A parede do corredor: o tampo e a cornija com os dentículos, o friso, a cantaria (mais escura em cima) e o rodapé. */
function paredeDoCorredor(X: number, Y: number, F: number): RGB {
  if (Y === 0) return PEDRA[1]!;
  if (Y < 4) return tom(PEDRA, Y === 1 ? 7.4 : 6.4 - (Y - 2) * 0.6, X, Y);
  if (Y === 4) return PEDRA[2]!;
  if (Y < 9) {
    const k = X % 6;
    if (k >= 4) return tom(PEDRA, 1.6, X, Y, 0.4);
    return tom(PEDRA, (Y === 5 ? 6.6 : 5.4) - (k === 3 ? 1 : 0) + (k === 0 ? 0.5 : 0), X, Y);
  }
  if (Y === 9) return PEDRA[1]!;
  if (Y < 12) return tom(PEDRA, Y === 10 ? 6.2 : 4.6, X, Y);
  if (Y === 12) return PEDRA[1]!;
  if (Y >= F - 5) {
    const j = Y - (F - 5);
    return tom(PEDRA, j === 0 ? 7 : j === 4 ? 1.4 : 5.2 - j * 0.4, X, Y);
  }
  return cantaria(X, Y + 1, 3.4 + ((Y - 13) / (F - 18)) * 1.2 - (Y < 16 ? 0.7 : 0));
}

/** Uma tocha de parede: a chapa e o braço de ferro, o cesto dourado, a chama alta (que se mexe: `fogo.ts`) e a poça de luz morna na pedra. */
function tocha(b: Buf, x: number, y: number): void {
  // a chapa de ferro na parede, o braço com o anel e o cesto dourado
  b.ret(x - 2, y + 9, 5, 7, ACO[0]!);
  b.ret(x - 1, y + 10, 3, 5, ACO[2]!);
  b.px(x - 1, y + 10, ACO[4]!);
  b.ret(x, y + 5, 1, 5, ACO[1]!);
  b.ret(x - 1, y + 6, 1, 3, ACO[3]!);
  b.ret(x - 4, y, 9, 1, OU[6]!);
  b.ret(x - 4, y + 1, 9, 1, OU[4]!);
  b.ret(x - 3, y + 2, 7, 1, OU[3]!);
  b.ret(x - 2, y + 3, 5, 1, OU[2]!);
  b.ret(x - 1, y + 4, 3, 1, OU[1]!);
  b.px(x - 3, y + 2, OU[5]!);
  acender(b, x, y - 1, 'tocha');
  b.brilho(x + 0.5, y - 4, 46, C.luzQuente, 0.34, true);
  b.brilho(x + 0.5, y - 5, 15, C.luzQuente, 0.36, true);
  b.brilho(x + 0.5, y, 74, C.luzQuente, 0.24);
}

/** A teia num canto de cima: os raios e os fios em volta (o castelo é velho). */
function teia(b: Buf, cx: number, cy: number): void {
  const fio = rgb('#efe8da');
  for (const a of [0, 0.4, 0.8, 1.2, 1.57]) for (let r = 0; r < 22; r++) b.px(cx - Math.cos(a) * r, cy + Math.sin(a) * r * 0.9, fio, 0.5);
  for (const r of [6, 11, 16, 20]) {
    for (let k = 0; k <= 22; k++) {
      const a = (k / 22) * 1.57;
      b.px(cx - Math.cos(a) * r, cy + Math.sin(a) * r * 0.9 + Math.sin(k * 1.4) * 0.6, fio, 0.4);
    }
  }
}

function corredor(b: Buf, cena: Cena): void {
  const L = largura(cena);
  const A = altura(cena);
  const W = L * T;
  const F = (cena.estilo!.fundo ?? 5) * T;
  // 1. o chão: o assoalho castanho (ou as lajes polidas, nas alas de pedra), com a sombra da parede
  for (let Y = F; Y < (A - 1) * T; Y++) {
    for (let X = T; X < W - T; X++) if (noChao(cena, X, Y)) b.px(X, Y, cena.estilo!.chao === 'q' ? laje(X, Y) : assoalho(X, Y));
  }
  for (let Y = F; Y < F + 8; Y++) for (let X = T; X < W - T; X++) b.tom(X, Y, -0.3 * (1 - (Y - F) / 8));
  // 2. o tapete em T, de damasco vermelho
  tapeteT(b, cena, RUBI, 3.4, 'damasco');
  // 3. de dia, os feixes de luz de uma janela que não se vê, à esquerda (a referência 1)
  if (!b.noite) {
    for (let Y = F + 6; Y < (A - 1) * T; Y++) {
      for (let X = T; X < W * 0.42; X++) {
        const k = (((X - (Y - F) * 0.8) % 46) + 46) % 46;
        if (k >= 12) continue;
        b.px(X, Y, rgb('#ffdc96'), 0.15 * (1 - X / (W * 0.42)) * (k < 2 || k > 9 ? 0.5 : 1));
      }
    }
  }
  // 4. a parede do fundo
  for (let Y = 0; Y < F; Y++) for (let X = T; X < W - T; X++) b.px(X, Y, paredeDoCorredor(X, Y, F));
  // 5. os estandartes da cor da ala (entre as portas e nas pontas) e, depois, as tochas dos dois lados de cada um
  const cor = [-0.74, -0.62, -0.48, -0.34, -0.2, -0.06, 0.1].map((k) => luz(rgb(cena.cor ?? '#2a6b78'), k));
  const portas = cena.objetos.filter((o) => o.tipo === 'porta').map((o) => o.x);
  const meios = [1.5, ...portas.slice(0, -1).map((x, i) => (x + 2 + portas[i + 1]!) / 2), ...meiosDepoisDasPortas(portas[portas.length - 1] ?? 0, L), L - 1.5];
  for (const m of meios) {
    for (const lado of [-1, 1]) {
      const tx = m * T + lado * 14;
      if (tx < T + 4 || tx > W - T - 4) continue;
      tocha(b, tx, 38);
      b.brilho(tx + 0.5, F + 12, 44, C.luzQuente, 0.16, true); // a luz dela no chão
    }
  }
  for (const m of meios) estandarte(b, m * T, 14, 16, 46, cor);
  // 6. a teia no canto, as paredes dos lados e o parapeito de baixo
  teia(b, W - T - 1, 13);
  lados(b, cena);
  parapeito(b, cena, { face: 'pedra', tapete: RUBI });
}

// ---------------------------------------------------------------- a Sala dos Retratos

/** As lajes de arenito claro (18 × 9), com o musgo nas juntas e umas trincas. */
function lajeado(X: number, Y: number): RGB {
  const fila = Math.floor(Y / 9);
  const off = fila % 2 ? 9 : 0;
  const ix = (X + off) % 18;
  const iy = Y - fila * 9;
  const bx = Math.floor((X + off) / 18);
  if (ix === 0 || iy === 8) {
    if (h(bx, fila, 567) > 0.72 && ruido(X, Y, 2, 568) > 0.45) return tonDe(MUSGO, 1 + ruido(X, Y, 1, 569) * 2.5);
    return tom(ARENITO, 2.4, X, Y, 0.4);
  }
  let v = 4.6 + (h(bx, fila, 560) - 0.5) * 1.2 + (ruido(X, Y, 5, 561) - 0.5) * 0.7;
  if (iy === 0 || ix === 1) v += 0.7;
  else if (iy === 7 || ix === 17) v -= 0.6;
  if (h(bx, fila, 570) > 0.85 && Math.abs(ix - 9 - (iy - 4) * 0.8) < 0.6) v -= 1.6; // uma trinca
  return tom(ARENITO, v, X, Y);
}

/** O lambri: a viga de cima com o filete dourado, as tábuas em pé (mais escuras em cima) e o rodapé de painéis. */
function lambri(X: number, Y: number, F: number): RGB {
  if (Y < 2) return LAMBRI[Y === 0 ? 0 : 3]!;
  if (Y < 6) return tom(LAMBRI, Y === 2 ? 6.6 : 5 - (Y - 3) * 0.6, X, Y);
  if (Y === 6) return OU[(X & 3) === 0 ? 4 : 2]!;
  if (Y === 7) return LAMBRI[0]!;
  if (Y >= F - 14) {
    const j = Y - (F - 14);
    if (j === 0) return OU[4]!;
    if (j === 1) return OU[2]!;
    if (j >= 12) return LAMBRI[j === 12 ? 2 : 0]!;
    const ix = X % 24;
    const v = ix === 0 || j === 2 || j === 11 ? 1.2 : ix === 1 || j === 3 ? 5.4 : 3.6 + (ruido(X * 0.4, Y, 3, 563) - 0.5) * 0.6;
    return tom(LAMBRI, v, X, Y);
  }
  const ix = X % 9;
  let v = 3.1 + (h(Math.floor(X / 9), 0, 564) - 0.5) * 0.8 + (ruido(X * 0.6, Y * 0.08, 3, 565) - 0.5) * 1.1;
  if (ix === 0) v = 1;
  else if (ix === 1) v += 0.8;
  v -= Math.max(0, (30 - Y) / 30) * 0.9;
  return tom(LAMBRI, v, X, Y);
}

/** O estandarte estreito azul-petróleo das pilastras: a vara dourada, o pano mais claro embaixo, duas flores-de-lis. */
function flamulaDeLis(b: Buf, x0: number, y0: number, w: number, alto: number): void {
  b.ret(x0 - 1, y0, w + 2, 1, OU[5]!);
  b.ret(x0 - 1, y0 + 1, w + 2, 1, OU[2]!);
  for (let y = 2; y < alto; y++) {
    for (let x = 0; x < w; x++) {
      const ponta = y - (alto - 4);
      if (ponta > 0 && Math.abs(x + 0.5 - w / 2) < ponta) continue;
      const borda = x === 0 || x === w - 1;
      const v = 1.4 + (y / alto) * 2.6 - (x / w) * 0.8 + Math.sin(x * 1.4) * 0.3;
      b.px(x0 + x, y0 + y, borda ? OU[x === 0 ? 4 : 2]! : tom(PETROLEO, v, x0 + x, y0 + y, 0.7));
    }
  }
  for (const ly of [y0 + 5, y0 + 16]) {
    for (let y = 0; y < 6; y++) for (let x = 0; x < 5; x++) if (naLis(x, y)) b.px(x0 + Math.floor(w / 2) - 2 + x, ly + y, OU[x < 2 ? 5 : 4]!);
  }
  b.px(x0 + Math.floor(w / 2), y0 + alto, OU[4]!);
}

/** A arandela de três velas: a chapa dourada, os braços, os copinhos, as velas e a luz em volta. */
function arandelaTripla(b: Buf, cx: number, y: number): void {
  b.elipse(cx + 0.5, y + 9, 2.5, 4.5, OU[2]!);
  b.elipse(cx, y + 8, 1.5, 3, OU[5]!);
  b.ret(cx - 5, y + 5, 11, 1, OU[4]!);
  b.ret(cx - 5, y + 6, 11, 1, OU[2]!);
  for (const [dx, alto] of [[-4, 6], [0, 8], [4, 6]] as const) {
    b.ret(cx + dx - 1, y + 4, 3, 1, OU[3]!);
    b.ret(cx + dx, y + 4 - alto, 2, alto, rgb('#f6efd8'), 1, true);
    b.px(cx + dx + 1, y + 4 - alto, rgb('#d8ccb0'), 1, true);
    vela(b, cx + dx, y + 4 - alto, true);
  }
  b.brilho(cx + 0.5, y - 2, 30, C.luzQuente, 0.24);
  b.brilho(cx + 0.5, y, 46, C.luzQuente, 0.5);
}

/** A pilastra entre dois retratos: o fuste de madeira, o capitel de pedra creme, o estandarte, a arandela e o painel. */
function pilastraDosRetratos(b: Buf, x0: number, F: number): void {
  for (let Y = 12; Y < F - 14; Y++) {
    for (let x = 0; x < 12; x++) {
      const v = x === 0 || x === 11 ? 0.8 : x === 1 ? 6 : x === 10 ? 2 : 4.2 - x * 0.14;
      b.px(x0 + x, Y, tom(LAMBRI, v + (ruido(x0 + x, Y * 0.1, 2, 566) - 0.5) * 0.5, x0 + x, Y));
    }
  }
  for (let Y = 2; Y < 13; Y++) {
    for (let x = -2; x < 14; x++) {
      const j = Y - 2;
      if (j > 4 && (x < 0 || x > 11)) continue;
      let v = j === 0 ? 7.2 : j === 1 ? 6.2 : j === 4 ? 2.2 : j === 5 ? 6 : j === 10 ? 1.8 : 4.8;
      if (x === -2 || x === 13 || x === 11) v -= 1.4;
      else if (x <= 0 && j > 1) v += 0.5;
      b.px(x0 + x, Y, tom(CREME, v, x0 + x, Y));
    }
  }
  flamulaDeLis(b, x0 + 2, 14, 8, 30);
  arandelaTripla(b, x0 + 6, 52);
  for (let Y = F - 32; Y < F - 18; Y++) {
    for (let x = 2; x < 10; x++) {
      const borda = x === 2 || Y === F - 32;
      const luzB = x === 9 || Y === F - 19;
      b.px(x0 + x, Y, tom(LAMBRI, borda ? 1.4 : luzB ? 5.6 : 3.4, x0 + x, Y));
    }
  }
}

/** O cordão de veludo: os pilares dourados (a base, o fuste, o anel e a bola) e a corda vermelha caída entre eles. */
function cordao(b: Buf, xs: readonly number[], pe: number): void {
  for (let k = 0; k + 1 < xs.length; k++) {
    const a = xs[k]!;
    const c = xs[k + 1]!;
    for (let x = a + 2; x < c - 1; x++) {
      const y = pe - 13 + Math.sin(((x - a) / (c - a)) * Math.PI) * 7;
      b.px(x, y, rgb('#d0505a'));
      b.px(x, y + 1, rgb('#9a2430'));
      b.px(x, y + 2, rgb('#4e0c14'));
    }
  }
  for (const x of xs) {
    b.sombra(x + 1.5, pe, 5, 1.6, 0.3);
    b.elipse(x + 0.5, pe - 0.5, 4, 1.6, OU[1]!);
    b.elipse(x + 0.5, pe - 1, 3.4, 1.3, OU[4]!);
    b.ret(x - 1, pe - 16, 3, 15, OU[3]!);
    b.ret(x - 1, pe - 16, 1, 15, OU[5]!);
    b.ret(x + 1, pe - 16, 1, 15, OU[1]!);
    b.elipse(x + 0.5, pe - 13, 2.6, 1.3, OU[4]!);
    b.elipse(x + 0.5, pe - 18, 2.7, 2.7, OU[3]!);
    b.px(x - 1, pe - 19, OU[6]!);
    b.px(x, pe - 20, OU[5]!);
  }
}

function retratos(b: Buf, cena: Cena): void {
  const L = largura(cena);
  const A = altura(cena);
  const W = L * T;
  const F = (cena.estilo!.fundo ?? 6) * T;
  // 1. o chão de lajes, com a sombra da parede; 2. o tapete roxo com as flores-de-lis
  for (let Y = F; Y < (A - 1) * T; Y++) for (let X = T; X < W - T; X++) if (noChao(cena, X, Y)) b.px(X, Y, lajeado(X, Y));
  for (let Y = F; Y < F + 10; Y++) for (let X = T; X < W - T; X++) b.tom(X, Y, -0.34 * (1 - (Y - F) / 10));
  for (let Y = F; Y < (A - 1) * T; Y++) {
    for (let X = T; X < W - T; X++) {
      const borda = Math.min(X - T, W - T - 1 - X) / (W * 0.18);
      if (borda < 1) b.tom(X, Y, -0.22 * (1 - borda));
    }
  }
  tapeteT(b, cena, AMETISTA, 3.6, 'lis');
  // 3. o lambri e, entre os retratos, as pilastras
  for (let Y = 0; Y < F; Y++) for (let X = T; X < W - T; X++) b.px(X, Y, lambri(X, Y, F));
  const molduras = cena.objetos.filter((o) => o.tipo === 'retrato').map((o) => o.x);
  const vaos = molduras.length ? [molduras[0]! - 1, ...molduras.map((x) => x + 3)] : [];
  for (const v of vaos) pilastraDosRetratos(b, v * T + 2, F);
  // 4. o cordão de veludo na frente dos retratos, de pilastra a pilastra
  cordao(b, vaos.map((v) => v * T + 8), F + 4);
  // 5. as paredes dos lados e o parapeito de madeira, com os degraus e a passadeira descendo
  lados(b, cena);
  parapeito(b, cena, { face: 'madeira', tapete: AMETISTA });
}

// ---------------------------------------------------------------- os objetos

const pe = (o: Objeto) => (o.y + o.h) * T - 1;

function guardar(p: Pincel, b: Buf, x: number, y: number, base: number, contorno = true): void {
  if (contorno) b.contorno(C.tinta);
  p.sprites.push({ x, y, base, buf: b });
}

/** Desenha um objeto do castelo central; devolve false se não for dele. */
export function moveisDoCastelo(p: Pincel, o: Objeto): boolean {
  switch (o.tipo) {
    case 'porta':
      porta(p, o);
      return true;
    case 'passagem':
      passagem(p, o);
      return true;
    case 'retrato':
      retrato(p, o);
      return true;
    case 'mapa':
      mapa(p, o);
      return true;
    case 'coluna':
      coluna(p, o);
      return true;
    case 'lustre':
      lustre(p, o, o.id.includes('pequeno') ? 0.66 : 1);
      return true;
    case 'armadura':
      armadura(p, o);
      return true;
    case 'candelabro':
      candelabro(p, o);
      return true;
    case 'urna':
      if (o.id.startsWith('flores')) urnaPequena(p, o);
      else urna(p, o);
      return true;
    case 'banco-veludo':
      bancoVeludo(p, o);
      return true;
    case 'lareira-grande':
      lareiraGrande(p, o);
      return true;
    case 'escadaria':
      return true; // pintada com o salão (`grande-hall.ts`)
    default:
      return false;
  }
}

/** As flores de cada urna pequena (pelo id: `flores-branca-…`, `flores-lilas-…`, `flores-vermelha-…`): pétala, miolo, a outra. */
const FLORES: Readonly<Record<string, readonly RGB[]>> = {
  branca: paleta('#fbf8ee', '#f2d860', '#e2dccb'),
  lilas: paleta('#b98ad8', '#f0e2f8', '#7e52ae'),
  vermelha: paleta('#dc3c3a', '#fbf4e6', '#f0786a'),
};

/** A urna pequena de pedra (os corredores e a Sala dos Retratos): o pé, a taça com os gomos e a moita com as flores. */
function urnaPequena(p: Pincel, o: Objeto): void {
  const Wu = 24;
  const Hu = 38;
  const b = new Buf(Wu, Hu, p.noite, p.luar);
  const yb = Hu - 1;
  const cx = 11.5;
  const flor = FLORES[o.id.split('-')[1] ?? ''] ?? FLORES['vermelha']!;
  // o pé
  for (let y = yb - 6; y <= yb; y++) {
    const j = y - (yb - 6);
    const hw = j < 3 ? 3 : 5.5;
    for (let x = Math.ceil(cx - hw); x <= Math.floor(cx + hw); x++) {
      const u = (x - cx) / hw;
      b.px(x, y, tom(CREME, j === 3 ? 6.8 : y === yb ? 1.6 : 5 - u * 1.6, x, y));
    }
  }
  // a taça: a borda, a barriga que afina para baixo, os gomos
  for (let y = yb - 17; y < yb - 6; y++) {
    const j = y - (yb - 17);
    const hw = j < 2 ? 9 : 8.2 - (j - 2) * 0.62;
    for (let x = Math.ceil(cx - hw); x <= Math.floor(cx + hw); x++) {
      const u = (x - cx) / hw;
      const gomo = j >= 3 && Math.round(x - cx) % 3 === 0;
      b.px(x, y, tom(CREME, j === 0 ? 7 : j === 1 ? 3 : 5.6 - u * 1.9 - (gomo ? 1.1 : 0) - (j > 7 ? 0.6 : 0), x, y));
    }
  }
  // a moita: o verde redondo com a luz da esquerda, e as flores em cachos
  const topo = yb - 17;
  const verde = paleta('#163018', '#224a22', '#326228', '#467c34', '#62983e', '#84b452');
  const cy = topo - 6;
  const dentro = (x: number, y: number) => Math.hypot((x + 0.5 - cx) / 11, (y + 0.5 - cy) / 8.5) + (ruido(x, y, 3, 836) - 0.5) * 0.28 <= 1;
  for (let y = cy - 10; y <= topo + 1; y++) {
    for (let x = 0; x < Wu; x++) {
      if (!dentro(x, y)) continue;
      const v = 3.2 - (x - cx) / 7 - (y - cy) / 7 + (h(x >> 1, y >> 1, 837) > 0.62 ? -1 : 0);
      b.px(x, y, tom(verde, v, x, y));
    }
  }
  for (let gy = -3; gy <= 2; gy++) {
    for (let gx = -3; gx <= 3; gx++) {
      const fx = Math.round(cx + gx * 3.4 + (h(gx, gy, 838) - 0.5) * 2);
      const fy = Math.round(cy + gy * 3.1 + (h(gx, gy, 839) - 0.5) * 2);
      if (!dentro(fx - 1, fy) || !dentro(fx + 1, fy) || !dentro(fx, fy - 1) || !dentro(fx, fy + 1)) continue;
      if (h(gx, gy, 841) < 0.42) continue;
      const outra = h(gx, gy, 840) > 0.7;
      const c = outra ? flor[2]! : flor[0]!;
      for (const [dx, dy] of [[0, -1], [-1, 0], [1, 0], [0, 1]] as const) b.px(fx + dx, fy + dy, c);
      b.px(fx, fy, flor[1]!);
      b.px(fx + 1, fy + 1, luz(c, -0.35));
    }
  }
  guardar(p, b, o.x * T + o.w * 8 - Math.round(cx), pe(o) - yb, pe(o));
  p.chao.sombra(o.x * T + o.w * 8 + 1, pe(o), 8, 2.5, 0.3);
}

/** O símbolo de cada app no brasão (8 × 8, em ouro claro). */
const SIMBOLOS: Readonly<Record<string, readonly string[]>> = {
  biblioteca: ['        ', '##    ##', '# #  # #', '#  ##  #', '#  ##  #', '#  ##  #', '########', '        '],
  writer: ['      ##', '     ###', '    ### ', '   ###  ', '  ###   ', ' ##     ', '#       ', '        '],
  notas: ['######  ', '#    #  ', '# ## # #', '#    ## ', '# ## #  ', '#    #  ', '######  ', '        '],
  vernakula: ['#####   ', '#   #   ', '##### ##', ' #  #  #', '    ####', '      # ', '        ', '        '],
  maker: ['   #    ', '   #    ', '  ###   ', '#######', '  ###   ', '   #    ', '   #    ', '        '],
  persis: ['   #    ', '  ###   ', '   #    ', '  ###   ', '  ###   ', '  ###   ', ' #####  ', '        '],
  aqy: ['        ', '  ####  ', ' ###### #', '########', ' ###### #', '  ####  ', '        ', '        '],
  tutti: ['    ### ', '    # # ', '    #  #', '    #   ', '  ###   ', ' ####   ', '  ##    ', '        '],
  aldeia: ['   #    ', '  ###   ', ' #####  ', '#######', ' # # #  ', ' #   #  ', ' #####  ', '        '],
  retratos: ['########', '#      #', '# #### #', '# #  # #', '# #### #', '#      #', '########', '        '],
};

// ---------------------------------------------------------------- as portas (A2-4: `portas-dos-apps.png`)

/** A madeira das portas (o castanho avermelhado da referência) e a dourada, entalhada, da Sala dos Retratos. */
const MADEIRA_PORTA = paleta('#140c09', '#341c10', '#4d240c', '#5b3011', '#703d13', '#935e23', '#b07a34');
/** A pedra das portas, medida na referência: menos laranja que a do salão, e muita junta escura. */
const PEDRA_PORTA = paleta('#150a07', '#31190e', '#432819', '#56321c', '#805533', '#a26938', '#bb8149', '#ce9755', '#edcb7e');
const MADEIRA_OURO = paleta('#3a1c08', '#62340e', '#8a5016', '#b06e20', '#cc8a2c', '#e4a83e', '#f6c860');
const HERA = paleta('#16280e', '#284414', '#3c6018', '#58801e', '#7ca22c');
const CREME_SIMBOLO = rgb('#f6e8c4');

/**
 * A porta tem sempre 48 × 80 px de arte, o vão de 2 ladrilhos no meio (x 8 a 40) e o chão em y = 80: o arco da
 * porta com centro em (24, 44), raio 12 por dentro e 17 por fora; a madeira de 24 × 40 (x 12 a 36, y 32 a 72);
 * a capela de pedra com o pano da cor do app em cima (centro em (24, 24), raio 21); as pilastras dos lados com os
 * pináculos dourados; os degraus embaixo. A placa do nome (`jogo.ts`) fica em y = 35, logo abaixo do arco.
 */
const PT = { W: 48, H: 80, cx: 24, arcoY: 44, rDentro: 12, rFora: 17, capelaY: 24, soleira: 72 } as const;

const dArco = (x: number, y: number) => Math.hypot(x + 0.5 - PT.cx, y + 0.5 - PT.arcoY);
const dCapela = (x: number, y: number) => Math.hypot(x + 0.5 - PT.cx, y + 0.5 - PT.capelaY);
/** A madeira da porta (dentro do arco e entre as ombreiras)? */
const naMadeira = (x: number, y: number) => y < PT.soleira && x >= 12 && x < 36 && (y >= PT.arcoY || dArco(x, y) < PT.rDentro);

/** A cor do pano que tinge a pedra da porta que se está desenhando (na referência, a pedra puxa para o pano). */
let matiz: RGB = [0, 0, 0];
const pedraDaPorta = (v: number, x: number, y: number): RGB => mistura(tom(PEDRA_PORTA, v, x, y, 0.5), matiz, 0.16);

/** Um bloco de pedra lavrada: a aresta clara em cima e à esquerda, a junta escura embaixo e à direita. */
function bloco(b: Buf, x0: number, y0: number, w: number, hh: number, v: number, semente: number): void {
  const v0 = v + (h(x0 + semente, y0, 590) - 0.5) * 0.9;
  for (let y = 0; y < hh; y++) {
    for (let x = 0; x < w; x++) {
      let t = v0 + (ruido(x0 + x, y0 + y, 3, 591) - 0.5) * 0.5;
      if (y === hh - 1 || x === w - 1) t = v - 3.6;
      else if (y === 0 || x === 0) t += 1.2;
      b.px(x0 + x, y0 + y, pedraDaPorta(t, x0 + x, y0 + y));
    }
  }
}

/** A pilastra de um lado: fiadas de 6, um bloco inteiro alternando com dois. */
function pilastraDaPorta(b: Buf, x0: number, y0: number, y1: number, v: number): void {
  for (let y = y0, k = 0; y < y1; y += 6, k++) {
    const hh = Math.min(6, y1 - y);
    if (k % 2 === 0) bloco(b, x0, y, 9, hh, v, k);
    else {
      bloco(b, x0, y, 4, hh, v - 0.4, k + 20);
      bloco(b, x0 + 4, y, 5, hh, v - 0.1, k + 40);
    }
  }
}

/** O pináculo dourado em cima da pilastra: a base, a bola e a ponta. */
function pinaculo(b: Buf, cx: number, y: number): void {
  b.ret(cx - 2, y - 2, 5, 2, OU[3]!);
  b.ret(cx - 2, y - 2, 5, 1, OU[5]!);
  b.elipse(cx + 0.5, y - 5, 2.6, 2.6, OU[3]!);
  b.px(cx - 1, y - 6, OU[6]!);
  b.px(cx, y - 6, OU[5]!);
  b.px(cx - 1, y - 5, OU[5]!);
  b.px(cx + 1, y - 4, OU[1]!);
  b.px(cx + 2, y - 5, OU[2]!);
  b.ret(cx, y - 10, 1, 3, OU[4]!);
  b.px(cx, y - 11, OU[6]!);
}

/** A rampa do pano a partir da cor do app (o índice 4 é a própria cor). */
const pano = (cor: RGB): RGB[] => [-0.62, -0.45, -0.28, -0.12, 0, 0.14, 0.28].map((k) => luz(cor, k));

/** O estandarte estreito pendurado na pilastra: a borda dourada, as dobras, a ponta em V com a borla. */
function flamula(b: Buf, x0: number, y0: number, alto: number, tons: readonly RGB[]): void {
  const w = 5;
  b.ret(x0 - 1, y0, w + 2, 1, OU[5]!);
  b.ret(x0 - 1, y0 + 1, w + 2, 1, OU[2]!);
  for (let y = 2; y < alto; y++) {
    for (let x = 0; x < w; x++) {
      const ponta = y - (alto - 3);
      if (ponta > 0 && Math.abs(x - 2) < ponta) continue;
      const borda = x === 0 || x === w - 1;
      const c = borda ? OU[x === 0 ? 4 : 2]! : tom(tons, 4.4 - (x - 1) * 0.6 + (y < 5 ? -0.8 : 0), x0 + x, y0 + y, 0.6);
      b.px(x0 + x, y0 + y, c);
    }
  }
  // um losango dourado no meio e a borla na ponta
  const m = y0 + Math.round(alto * 0.42);
  b.px(x0 + 2, m - 1, OU[5]!);
  b.px(x0 + 1, m, OU[4]!);
  b.px(x0 + 3, m, OU[3]!);
  b.px(x0 + 2, m + 1, OU[3]!);
  b.px(x0 + 2, y0 + alto, OU[4]!);
  b.px(x0 + 2, y0 + alto + 1, OU[2]!);
}

/** O escudo (16 × 19) com a borda dourada, o campo da cor do app e o símbolo em creme. */
function escudo(b: Buf, cx: number, y0: number, cor: RGB, simbolo: string | null, lis: boolean): void {
  const meia = (yy: number) => (yy < 9 ? 8 : 8 * Math.sqrt(Math.max(0, 1 - ((yy - 8) / 11) ** 2)));
  const dentro = (x: number, yy: number) => yy >= 0 && yy < 19 && Math.abs(x + 0.5) <= meia(yy);
  for (let yy = 0; yy < 19; yy++) {
    for (let x = -8; x < 8; x++) {
      if (!dentro(x, yy)) continue;
      let c: RGB;
      if (!(dentro(x - 1, yy) && dentro(x + 1, yy) && dentro(x, yy - 1) && dentro(x, yy + 2))) c = yy === 0 ? OU[6]! : x < 0 ? OU[5]! : yy > 12 ? OU[3]! : OU[4]!;
      else if (!(dentro(x - 2, yy) && dentro(x + 2, yy) && dentro(x, yy - 2) && dentro(x, yy + 3))) c = x < 0 && yy < 12 ? OU[3]! : OU[1]!;
      else c = luz(cor, (x < 0 ? 0.12 : -0.1) + (yy < 7 ? 0.08 : 0) - (yy > 13 ? 0.1 : 0));
      b.px(cx + x, y0 + yy, c);
    }
  }
  const s = simbolo ? SIMBOLOS[simbolo] : null;
  if (s) {
    const em = (x: number, y: number) => s[y]?.[x] === '#';
    for (let y = 0; y < 8; y++) {
      for (let x = 0; x < 8; x++) {
        if (em(x, y)) b.px(cx - 4 + x, y0 + 4 + y, CREME_SIMBOLO);
        else if (em(x - 1, y - 1)) b.px(cx - 4 + x, y0 + 4 + y, luz(cor, -0.55));
      }
    }
  } else if (lis) florDeLis(b, cx, y0 + 13);
}

/** As tiras de ferro de uma folha, saindo da borda de fora, com os cravos e a ponta de lança. */
function tira(b: Buf, y: number, esquerda: boolean): void {
  const dir = esquerda ? 1 : -1;
  const x0 = esquerda ? 12 : 35;
  for (let k = 0; k < 9; k++) {
    const x = x0 + k * dir;
    if (!naMadeira(x, y)) continue;
    b.px(x, y, ACO[1]!);
    b.px(x, y + 1, ACO[0]!);
    if (k % 3 === 1) b.px(x, y, ACO[3]!);
  }
  const xp = x0 + 9 * dir;
  b.px(xp, y - 1, ACO[1]!);
  b.px(xp, y, ACO[2]!);
  b.px(xp, y + 1, ACO[0]!);
  b.px(xp, y + 2, ACO[0]!);
  b.px(xp + dir, y, ACO[1]!);
  b.px(xp + dir, y + 1, ACO[0]!);
}

/** A argola de bater (5 × 5) presa na placa. */
function argola(b: Buf, cx: number, cy: number, metal: readonly RGB[]): void {
  b.ret(cx - 1, cy - 4, 2, 2, metal[1]!);
  for (const [x, y] of [[-1, -2], [0, -2], [-2, -1], [1, -1], [-2, 0], [1, 0], [-1, 1], [0, 1]] as const) {
    b.px(cx + x, cy + y, x < 0 && y < 0 ? metal[3]! : metal[0]!);
  }
  b.px(cx - 2, cy - 2, metal[1]!);
  b.px(cx + 1, cy - 2, metal[1]!);
  b.px(cx - 2, cy + 1, metal[0]!);
  b.px(cx + 1, cy + 1, metal[0]!);
}

/**
 * Uma porta dos apps (`portas-dos-apps.png`): as pilastras com pináculos, a capela de pedra com o pano da cor do app
 * e o escudo com o símbolo, as flâmulas, o arco de aduelas com a chave, a porta dupla de tábuas com as tiras de ferro
 * e as argolas, os degraus e a hera. Em obras: o pano cinza, o escudo liso, as tábuas pregadas, a faixa listrada e o
 * musgo. A da Sala dos Retratos: a madeira dourada entalhada e o pano azul-petróleo.
 */
function porta(p: Pincel, o: Objeto): void {
  const obras = o.estado === 'obras';
  const retratos = o.papel === 'retratos';
  const cor = rgb(obras ? '#46525a' : retratos ? '#2a6b78' : (o.bandeira ?? '#6a645b'));
  const tons = pano(cor);
  const b = new Buf(PT.W, PT.H, p.noite, p.luar);
  matiz = cor;
  const { cx, arcoY, rDentro, rFora, capelaY, soleira } = PT;

  // 1. o pano atrás do escudo: dentro da capela, até o arco da porta (a barra dourada segue o arco)
  for (let y = 4; y < arcoY + 2; y++) {
    for (let x = 6; x < 42; x++) {
      const dentro = y < capelaY ? dCapela(x, y) < 17.5 : x >= 9 && x < 39;
      const d = dArco(x, y);
      if (!dentro || d < rFora + 0.3) continue;
      if (d < rFora + 1.2) {
        b.px(x, y, x < cx ? OU[4]! : OU[3]!);
        continue;
      }
      let v = 3.3 + Math.sin((x - cx) * 0.8) * 1 + ((cx - x) / 24) * 0.6;
      if (y < capelaY) v += Math.sin(dCapela(x, y) * 1.1) * 0.4 - (y < 10 ? 1 : 0);
      b.px(x, y, tom(tons, v, x, y, 0.7));
    }
  }

  // 2. o arco de aduelas (7 pedras; a do meio é a chave) e as ombreiras de blocos
  for (let y = arcoY - rFora - 1; y < arcoY; y++) {
    for (let x = cx - rFora - 1; x <= cx + rFora; x++) {
      const d = dArco(x, y);
      if (d < rDentro || d >= rFora + 0.3) continue;
      const ang = Math.atan2(y + 0.5 - arcoY, x + 0.5 - cx);
      const seg = (ang + Math.PI) / (Math.PI / 7);
      const k = Math.max(0, Math.min(6, Math.floor(seg)));
      const frac = seg - Math.floor(seg);
      const junta = Math.min(frac, 1 - frac) * (Math.PI / 7) * d < 0.75;
      let v = 6.2 - ((x + 0.5 - cx) / d) * 0.8 + (h(k, 7, 592) - 0.5) * 0.8 + (ruido(x, y, 3, 593) - 0.5) * 0.35;
      if (k === 3) v += 0.7;
      if (frac < 0.2) v += 0.9; // a aresta acesa de cada aduela
      if (d >= rFora - 0.8) v -= 1;
      else if (d < rDentro + 1.2) v -= 1.6; // a face de baixo do arco, na sombra
      b.px(x, y, junta ? pedraDaPorta(1.4, x, y) : pedraDaPorta(v, x, y));
    }
  }
  for (let y = arcoY, k = 0; y < soleira; y += 7, k++) {
    const hh = Math.min(7, soleira - y);
    bloco(b, k % 2 ? 6 : 7, y, k % 2 ? 6 : 5, hh, 6.2, 600 + k);
    bloco(b, 36, y, k % 2 ? 6 : 5, hh, 5.6, 620 + k);
  }

  // 3. a madeira: duas folhas de tábuas de 4, a fresta no meio, a sombra do arco em cima e da ombreira à esquerda
  const madeira = retratos ? MADEIRA_OURO : MADEIRA_PORTA;
  for (let y = arcoY - rDentro; y < soleira; y++) {
    for (let x = 12; x < 36; x++) {
      if (!naMadeira(x, y)) continue;
      const ix = x - 12;
      let v = (retratos ? 3.9 : 3.3) + (ix < 12 ? 0.25 : -0.2) + (ruido(x * 0.7, y * 0.12, 3, 594) - 0.5) * 1.4;
      if (ix % 4 === 0) v -= 1.8;
      else if (ix % 4 === 1) v += 0.8;
      if (ix === 11) v = 1;
      if (ix === 12) v = 0.4;
      const fundoDoArco = y < arcoY ? rDentro - dArco(x, y) : 99;
      if (fundoDoArco < 2.5) v -= 1.8;
      if (ix < 2) v -= 1.1;
      if (y < arcoY - 6 && fundoDoArco < 4.5) v -= 0.5;
      b.px(x, y, tom(madeira, v, x, y, 0.6));
    }
  }
  if (retratos) {
    // os entalhes: duas almofadas em cada folha, filete dourado aceso em cima e à esquerda
    for (const [x0, x1] of [[14, 22], [26, 34]] as const) {
      for (const [y0, y1] of [[38, 53], [56, 69]] as const) {
        for (let x = x0; x < x1; x++) {
          for (let y = y0; y < y1; y++) {
            if (!naMadeira(x, y)) continue;
            const borda = x === x0 || y === y0 ? OU[5]! : x === x1 - 1 || y === y1 - 1 ? OU[1]! : null;
            if (borda) b.px(x, y, borda);
            else if ((x + y) % 5 === 0 && y > y0 + 2 && y < y1 - 2 && x > x0 + 1 && x < x1 - 2) b.px(x, y, OU[4]!);
          }
        }
      }
    }
    argola(b, cx, 55, OU);
  } else {
    for (const y of [39, 49, 65]) {
      tira(b, y, true);
      tira(b, y, false);
    }
    argola(b, cx - 2, 57, ACO);
    argola(b, cx + 2, 57, ACO);
  }

  // 4. as pilastras, os pedestais e a capela de pedra por cima do pano
  pilastraDaPorta(b, 0, 16, 60, 6.2);
  pilastraDaPorta(b, 39, 16, 60, 5.6);
  for (const x0 of [0, 39]) {
    b.ret(x0 - 1, 14, 11, 1, pedraDaPorta(7, x0, 14));
    b.ret(x0 - 1, 15, 11, 1, pedraDaPorta(3, x0, 15));
    bloco(b, x0 === 0 ? 0 : 38, 60, 10, 7, x0 === 0 ? 6.6 : 6, 640);
    bloco(b, x0 === 0 ? 0 : 38, 67, 10, 6, x0 === 0 ? 6.2 : 5.6, 650);
  }
  for (let y = 2; y < capelaY; y++) {
    for (let x = 2; x < 46; x++) {
      const d = dCapela(x, y);
      if (d < 17.5 || d >= 21.4) continue;
      const ang = Math.atan2(y + 0.5 - capelaY, x + 0.5 - cx);
      const seg = (ang + Math.PI) / (Math.PI / 9);
      const frac = seg - Math.floor(seg);
      const junta = Math.min(frac, 1 - frac) * (Math.PI / 9) * d < 0.75;
      let v = 6.2 - ((x + 0.5 - cx) / d) * 0.8 + (h(Math.floor(seg), 9, 595) - 0.5) * 0.8 + (ruido(x, y, 3, 596) - 0.5) * 0.35;
      if (frac < 0.2) v += 0.9;
      if (d >= 20.5) v -= 1.2;
      else if (d < 18.4) v -= 1.4;
      b.px(x, y, junta ? pedraDaPorta(1.6, x, y) : pedraDaPorta(v, x, y));
    }
  }
  bloco(b, cx - 2, 2, 5, 4, 7, 660); // a chave da capela

  // 5. as flâmulas da cor do app nas pilastras e os pináculos
  flamula(b, 5, 16, 29, tons);
  flamula(b, 38, 16, 29, tons);
  pinaculo(b, 4, 14);
  pinaculo(b, 43, 14);

  // 6. os degraus da soleira (o de cima mais estreito) e a hera nos pés das pilastras
  for (const [y0, x0, x1, alto] of [[soleira, 6, 42, 3], [soleira + 3, 2, 46, 5]] as const) {
    for (let x = x0, k = 0; x < x1; k++) {
      const w = Math.min(x1 - x, 8 + Math.floor(h(k, y0, 597) * 5));
      for (let y = 0; y < alto; y++) {
        for (let xx = 0; xx < w; xx++) {
          const X = x + xx;
          const Y = y0 + y;
          let v = y === 0 ? 7.8 : y === 1 ? 7 : 5.4 - (y - 2) * 0.3;
          v += (h(k, y0, 598) - 0.5) * 0.8 + (ruido(X, Y, 3, 599) - 0.5) * 0.6;
          if (xx === w - 1) v = y < 2 ? 4.6 : 2.2;
          if (y === alto - 1) v = 2;
          b.px(X, Y, pedraDaPorta(v, X, Y));
        }
      }
      x += w;
    }
  }
  const verde = obras ? 0.36 : 0.5;
  for (const [hx, hy, rx, ry] of [[2, 70, 4, 7], [45, 70, 4, 7], [8, 73, 3, 3], [40, 74, 3, 2]] as const) {
    for (let y = hy - ry; y <= hy + ry; y++) {
      for (let x = hx - rx; x <= hx + rx; x++) {
        const dd = ((x - hx) / rx) ** 2 + ((y - hy) / ry) ** 2;
        if (dd > 1 || ruido(x, y, 2, 601) < verde + dd * 0.3) continue;
        b.px(x, y, tonDe(HERA, 1.5 + ruido(x, y, 1.5, 602) * 3 - (x > hx ? 0.5 : 0)));
      }
    }
  }

  // 7. o escudo em cima do arco
  escudo(b, cx, 6, obras ? rgb('#5a5650') : cor, obras ? null : retratos ? 'retratos' : (o.app ?? null), !obras);

  if (obras) {
    // o musgo na pedra, as tábuas pregadas por cima da porta e a faixa listrada na frente
    for (let y = 2; y < soleira; y++) {
      for (let x = 0; x < PT.W; x++) {
        if (!b.opaco(x, y) || naMadeira(x, y)) continue;
        if (ruido(x, y, 3, 603) > 0.74) b.px(x, y, tonDe(HERA, 1 + ruido(x, y, 1, 604) * 2.5), 0.7);
      }
    }
    const tabua = (xa: number, ya: number, xb: number, yb: number) => {
      const n = Math.max(Math.abs(xb - xa), Math.abs(yb - ya));
      for (let k = 0; k <= n; k++) {
        const x = Math.round(xa + ((xb - xa) * k) / n);
        const y = Math.round(ya + ((yb - ya) * k) / n);
        for (let e = -2; e <= 2; e++) b.px(x, y + e, tonDe(C.madeiraClara, e === -2 ? 4 : e === 2 ? 0.6 : 2.6 - (k % 9 === 0 ? 0.8 : 0)));
      }
      for (const t of [0.12, 0.88]) b.px(Math.round(xa + (xb - xa) * t), Math.round(ya + (yb - ya) * t), ACO[5]!);
    };
    tabua(9, 36, 39, 64);
    tabua(9, 62, 39, 38);
    tabua(10, 48, 38, 50);
    b.ret(7, 63, 34, 5, rgb('#e0b030'));
    for (let x = 7; x < 41; x++) for (let y = 63; y < 68; y++) if (((x + y) >> 2) % 2 === 0) b.px(x, y, rgb('#22160f'));
    b.ret(7, 63, 34, 1, rgb('#f4d060'));
    for (const lx of [9, 37]) {
      b.ret(lx, 68, 2, 11, tonDe(C.madeiraClara, 2));
      b.ret(lx - 2, 78, 6, 2, tonDe(C.madeiraClara, 1));
    }
  }
  guardar(p, b, o.x * T - 8, (o.y + o.h) * T - PT.H, pe(o));
  if (!obras) p.chao.brilho(o.x * T + o.w * 8, (o.y + o.h) * T + 4, 30, C.luzQuente, 0.18);
}

/**
 * A passagem numa parede do lado do Grande Hall: o arco aberto de `portas-dos-apps.png`, deitado na parede (a volta
 * fica para fora, como se vê de cima; as pilastras entram no salão): a volta de aduelas com a chave e o musgo, o vão
 * com o tapete que entra e escurece, as duas pilastras de blocos com a faixa da cor da ala e o pináculo dourado; em
 * obras, as tábuas e a faixa listrada.
 */
function passagem(p: Pincel, o: Objeto): void {
  const esquerda = o.x === 0;
  const Wp = T + 13;
  const Hp = o.h * T + 22;
  const b = new Buf(Wp, Hp, p.noite, p.luar);
  const cor = rgb(o.bandeira ?? '#6a645b');
  const obras = o.estado === 'obras';
  // desenha-se o da esquerda (x = 0 lá fora, x = 16 a face de dentro da parede); o da direita é o espelho
  const P = (x: number, y: number, c: RGB) => b.px(esquerda ? x : Wp - 1 - x, y, c);
  const y0 = 11;
  const y1 = 11 + o.h * T;
  const cy = (y0 + y1) / 2;
  const cx = 19;
  const rx = 13;
  const ry = (y1 - y0) / 2;
  const elipse = (x: number, y: number, ex: number, ey: number) => ((x + 0.5 - cx) / ex) ** 2 + ((y + 0.5 - cy) / ey) ** 2;
  const vao = (x: number, y: number) => y >= y0 && y < y1 && (x >= cx || elipse(x, y, rx, ry) <= 1);
  // 1. o vão: o tapete atravessado entra e escurece até o fundo do arco
  for (let y = y0; y < y1; y++) {
    for (let x = 0; x < Wp; x++) {
      if (!vao(x, y)) continue;
      const d = Math.min(y - y0, y1 - 1 - y);
      const c = barra(d, x, x, y, 3.2) ?? veludo(x, y, 3.2);
      P(x, y, mistura(rgb('#0a0507'), c, 0.08 + Math.max(0, Math.min(1, (x - 5) / 18)) * 0.92));
    }
  }
  // 2. a volta de aduelas (a chave no meio, lá fora), com a aresta clara e o musgo
  for (let y = y0 - 8; y < y1 + 8; y++) {
    for (let x = 0; x < cx; x++) {
      if (vao(x, y) || elipse(x, y, rx + 7, ry + 7) > 1) continue;
      const ang = Math.atan2(y + 0.5 - cy, x + 0.5 - cx);
      const seg = (ang + Math.PI * 1.5) / (Math.PI / 9);
      const frac = seg - Math.floor(seg);
      const k = Math.floor(seg);
      let v = 5.8 - (y - cy) / 30 + (h(k, 3, 605) - 0.5) * 0.9;
      if (Math.abs(ang - Math.PI) < 0.18 || Math.abs(ang + Math.PI) < 0.18) v += 0.8; // a chave
      if (frac < 0.16) v = 2;
      else if (elipse(x, y, rx + 7, ry + 7) > 0.84) v -= 1.3;
      else if (elipse(x, y, rx + 1.5, ry + 1.5) < 1) v -= 1.6;
      P(x, y, tom(PEDRA, v, x, y, 0.5));
      if (h(x, y, 606) > 0.88) P(x, y, tonDe(MUSGO, 2 + h(x, y, 607)));
    }
  }
  // 3. as pilastras, que entram no salão: blocos com musgo, a faixa da cor da ala junto do vão e o pináculo na ponta
  for (const [ya, yb, faixa] of [[y0 - 10, y0, y0 - 4], [y1, y1 + 10, y1]] as const) {
    for (let y = ya; y < yb; y++) {
      for (let x = cx - 4; x < Wp; x++) {
        const bx = Math.floor((x - cx + 4) / 7);
        let v = 5.4 + (h(bx, ya, 608) - 0.5) * 1 + (ruido(x, y, 3, 609) - 0.5) * 0.5;
        if (y === ya || (x - cx + 4) % 7 === 0) v += 1.2;
        if (y === yb - 1 || (x - cx + 4) % 7 === 6) v = 2;
        P(x, y, tom(PEDRA, v, x, y, 0.5));
        if (ruido(x, y, 2, 610) > 0.8) P(x, y, tonDe(MUSGO, 1.5 + h(x, y, 611) * 2));
      }
    }
    for (let x = cx - 2; x < Wp - 4; x++) {
      for (let k = 0; k < 4; k++) P(x, faixa + k, k === 0 || k === 3 ? OU[k === 0 ? 5 : 2]! : luz(cor, (x % 4 === 0 ? 0.2 : 0) - (k === 2 ? 0.25 : 0)));
    }
    const py = (ya + yb) / 2;
    const px = esquerda ? Wp - 3 : 2;
    b.elipse(px + 0.5, py, 2.4, 2.4, OU[3]!);
    b.px(px - (esquerda ? 1 : -1), py - 1, OU[6]!);
  }
  if (obras) {
    // as tábuas pregadas no vão e a faixa listrada na frente
    for (const tx of [cx - 6, cx + 1, cx + 8]) {
      for (let y = y0 - 2; y < y1 + 2; y++) {
        for (let e = 0; e < 4; e++) P(tx + e + Math.round((y - cy) * 0.15), y, tonDe(C.madeiraClara, e === 0 ? 4 : e === 3 ? 0.6 : 2.6));
      }
    }
    for (let y = y0 + 2; y < y1 - 2; y++) for (let x = Wp - 5; x < Wp - 1; x++) P(x, y, ((x + y) >> 2) % 2 ? rgb('#e0b030') : rgb('#22160f'));
  }
  guardar(p, b, o.x * T - (esquerda ? 0 : 13), o.y * T - 11, o.y * T + 2);
}

/** A pedra de cada retrato (a referência: âmbar, ametista, safira, esmeralda). */
const GEMAS: Readonly<Record<string, string>> = {
  biblioteca: '#e8a030',
  writer: '#a060d0',
  notas: '#e2b93b',
  vernakula: '#3a7ad8',
  maker: '#3a7ad8',
  persis: '#a060d0',
  aqy: '#e8a030',
  tutti: '#3a7ad8',
  aldeia: '#38a860',
};

/** A pedra lapidada em losango (a faceta de cima acesa), no engaste dourado. */
function gema(b: Buf, cx: number, cy: number, cor: RGB): void {
  b.elipse(cx + 0.5, cy + 0.5, 4.6, 3.6, OU[1]!);
  b.elipse(cx + 0.5, cy + 0.2, 4, 3, OU[4]!);
  for (let y = -3; y <= 3; y++) {
    for (let x = -3; x <= 3; x++) {
      const d = Math.abs(x) + Math.abs(y);
      if (d > 3) continue;
      const c = d === 3 ? luz(cor, -0.55) : y < 0 && x <= 0 ? luz(cor, 0.45) : y < 0 ? luz(cor, 0.12) : x < 0 ? luz(cor, -0.12) : luz(cor, -0.32);
      b.px(cx + x, cy + y, c);
    }
  }
  b.px(cx - 1, cy - 1, rgb('#ffffff'), 0.9, true);
}

/** Um canto lavrado da moldura: a folha enrolada que sai para fora (`dx`, `dy` = para onde). */
function cantoDaMoldura(b: Buf, x: number, y: number, dx: number, dy: number): void {
  b.elipse(x + 0.5, y + 0.5, 3.6, 3.6, OU[2]!);
  b.elipse(x + 0.5 - dx * 0.6, y + 0.5 - dy * 0.6, 2.6, 2.6, OU[4]!);
  b.px(x - dx, y - dy, OU[6]!);
  b.px(x, y, OU[1]!);
  b.px(x + dx, y, OU[2]!);
  for (const [ax, ay] of [[dx * 4, -dy], [-dx, dy * 4], [dx * 4, 0], [0, dy * 4]] as const) b.px(x + ax, y + ay, OU[3]!);
}

/**
 * A moldura lavrada (`retratos.png`): seis filetes (o contorno, a aresta acesa, a meia-cana, as contas, o filete e o
 * lábio escuro que encosta na pintura), os cantos de folha enrolada, o cartucho com a pedra em cima e embaixo e os
 * botões no meio dos lados. A luz vem de cima à esquerda.
 */
function moldura(b: Buf, W: number, H: number, m: number, cor: RGB): void {
  const w = W - 2 * m;
  const hh = H - 2 * m;
  for (let y = 0; y < hh; y++) {
    for (let x = 0; x < w; x++) {
      const d = Math.min(x, y, w - 1 - x, hh - 1 - y);
      if (d >= 6) continue;
      const ao = d === x || d === w - 1 - x ? y : x;
      const claro = x === d || y === d;
      const v = [1.2, claro ? 6 : 4.2, claro ? 4.6 : 3, ao % 3 === 0 ? 6 : claro ? 3.6 : 2.4, claro ? 4.8 : 3.4, 0.6][d]!;
      b.px(m + x, m + y, tom(OU, v, m + x, m + y, 0.5));
    }
  }
  for (const [cx, cy, dx, dy] of [
    [m + 2, m + 2, -1, -1],
    [W - m - 3, m + 2, 1, -1],
    [m + 2, H - m - 3, -1, 1],
    [W - m - 3, H - m - 3, 1, 1],
  ] as const) cantoDaMoldura(b, cx, cy, dx, dy);
  const meio = Math.floor(W / 2);
  for (const cy of [m + 1, H - m - 2]) {
    for (const s of [-1, 1]) {
      b.elipse(meio + s * 6.5 + 0.5, cy + 0.5, 2.6, 1.9, OU[3]!);
      b.px(meio + s * 6, cy - 1, OU[6]!);
      b.px(meio + s * 9, cy, OU[2]!);
    }
    gema(b, meio, cy, cor);
  }
  for (const cx of [m + 1, W - m - 2]) {
    b.elipse(cx + 0.5, H / 2, 2.4, 3.8, OU[3]!);
    b.px(cx, H / 2 - 2, OU[6]!);
    b.px(cx, H / 2 + 2, OU[1]!);
  }
}

/** O pano jogado por cima de um retrato em obras: preso nos dois alfinetes de cima, as dobras e a barra ondulada. */
function lencol(b: Buf, x0: number, y0: number, w: number, hh: number): void {
  const L = paleta('#6e6250', '#968a70', '#b8ab8c', '#d4c8a8', '#e8dec2', '#f6f0dc');
  for (let y = 0; y < hh; y++) {
    for (let x = -1; x <= w; x++) {
      const u = (x + 0.5) / w;
      const caido = Math.sin(u * Math.PI) * 3.5; // a beirada de cima cai entre os alfinetes
      const fim = hh * 0.9 - Math.abs(Math.sin(u * Math.PI * 4.5)) * 3 - Math.abs(u - 0.5) * 2;
      if (y < caido || y > fim) continue;
      // as dobras: retas embaixo, puxadas para os alfinetes em cima
      const puxa = Math.max(0, 1 - y / (hh * 0.55));
      const xu = u + (u < 0.5 ? -1 : 1) * puxa * 0.16 * Math.sin(u * Math.PI);
      let v = 2.8 + Math.sin(xu * Math.PI * 7 + y * 0.025) * 1.2;
      if (y < caido + 2) v += 0.7;
      if (y > fim - 2) v -= 1;
      if (x <= 0 || x >= w - 1) v -= 0.9;
      b.px(x0 + x, y0 + y, tom(L, v, x0 + x, y0 + y, 0.7));
    }
  }
  for (const ax of [x0, x0 + w - 1]) {
    b.elipse(ax + 0.5, y0 + 1.5, 1.8, 1.8, OU[3]!);
    b.px(ax, y0 + 1, OU[6]!);
  }
}

/**
 * A pintura de cada app no retrato (`retratos.png`; a cara do app, sem gente famosa nem letra), em `w` × `hh` a partir
 * de (x0, y0): a Biblioteca (as estantes, a poltrona, o livro aberto, a esfera armilar), o Writer (a pena no tinteiro,
 * a vela, o pergaminho), o Vernákula (o globo e os balões de fala), o Maker (o mapa, a rosa dos ventos e a bússola), o
 * Persis (a vela no castiçal, a janela, o diário), o Aqy (o aquário com os peixes), o Tutti (o coral sob o vitral) e
 * a Aldeia (as casas, a ponte de pedra e o rio). No fim, o verniz: as beiradas mais escuras.
 */
function pintura(b: Buf, app: string, x0: number, y0: number, w: number, hh: number, corApp: RGB): void {
  const P = (x: number, y: number, c: RGB, a = 1) => {
    if (x >= 0 && y >= 0 && x < w && y < hh) b.px(x0 + x, y0 + y, c, a);
  };
  const R = (x: number, y: number, ww: number, h2: number, c: RGB) => {
    for (let yy = Math.round(y); yy < Math.round(y + h2); yy++) for (let xx = Math.round(x); xx < Math.round(x + ww); xx++) P(xx, yy, c);
  };
  const E = (cx: number, cy: number, rx: number, ry: number, f: (x: number, y: number, u: number, v: number) => RGB | null) => {
    for (let y = Math.floor(cy - ry); y <= Math.ceil(cy + ry); y++) {
      for (let x = Math.floor(cx - rx); x <= Math.ceil(cx + rx); x++) {
        const u = (x + 0.5 - cx) / rx;
        const v = (y + 0.5 - cy) / ry;
        if (u * u + v * v > 1) continue;
        const c = f(x, y, u, v);
        if (c) P(x, y, c);
      }
    }
  };
  const fundo = (r: readonly RGB[], v0: number, v1: number) => {
    for (let y = 0; y < hh; y++) for (let x = 0; x < w; x++) P(x, y, tom(r, v0 + (v1 - v0) * (y / hh) + (ruido(x, y, 4, 580) - 0.5) * 0.6, x0 + x, y0 + y, 0.7));
  };
  /** As cortinas dos dois lados, amarradas, e a sanefa de cima com a franja dourada. */
  const cortinas = (cor: RGB, larg: number, ate: number, sanefa = true) => {
    const r = pano(cor);
    for (let y = 0; y < ate; y++) {
      const t = y / ate;
      const lw = larg * (t < 0.62 ? 1 - t * 0.5 : 0.69 + (t - 0.62) * 0.8);
      for (let x = 0; x < lw; x++) {
        const v = 4 + Math.sin(x * 1.7 + 0.4) * 1.2 - (x / larg) * 0.5 - (x > lw - 1.5 ? 1.4 : 0);
        P(x, y, tom(r, v, x, y, 0.6));
        P(w - 1 - x, y, tom(r, v - 0.7, w - 1 - x, y, 0.6));
      }
    }
    const ya = Math.round(ate * 0.62);
    R(0, ya, Math.round(larg * 0.7), 1, OU[5]!);
    R(w - Math.round(larg * 0.7), ya, Math.round(larg * 0.7), 1, OU[3]!);
    if (!sanefa) return;
    for (let x = 0; x < w; x++) {
      const fim = 3 + Math.round(Math.abs(Math.sin(x * 0.42)) * 2);
      for (let y = 0; y < fim; y++) P(x, y, tom(r, y === fim - 1 ? 2.4 : 4.6 - y * 0.4, x, y, 0.5));
      P(x, fim, OU[x % 3 ? 3 : 5]!);
    }
  };
  const livroAberto = (cx: number, y: number, larg: number, capa: RGB) => {
    R(cx - larg / 2 - 1, y + 4, larg + 2, 2, capa);
    for (let k = 0; k < 2; k++) {
      for (let yy = 0; yy < 5; yy++) {
        for (let xx = 0; xx < larg / 2; xx++) {
          const x = k ? cx + xx : cx - 1 - xx;
          const curva = Math.round(Math.sin((xx / (larg / 2)) * Math.PI) * -1);
          P(x, y + yy + curva, mistura(rgb('#f6ecd0'), rgb('#c8b088'), xx === 0 ? 0.7 : yy === 4 ? 0.45 : 0.08));
          if (yy > 0 && yy < 4 && xx > 1 && xx < larg / 2 - 1 && yy % 2 === 0) P(x, y + yy + curva, rgb('#a89878'));
        }
      }
    }
  };
  const vela = (x: number, y: number, alto: number) => {
    R(x, y, 3, alto, rgb('#f4ecd4'));
    R(x + 2, y, 1, alto, rgb('#cbb994'));
    P(x + 1, y - 1, C.chama[1]!);
    P(x + 1, y - 2, C.chama[0]!);
    P(x + 1, y - 3, C.chama[0]!);
    P(x + 1, y - 4, C.chama[2]!);
    for (let yy = -9; yy < 6; yy++) for (let xx = -8; xx < 9; xx++) {
      const d = Math.hypot(xx, yy * 1.2) / 9;
      if (d < 1 && !(xx >= 0 && xx < 3 && yy >= 0)) P(x + 1 + xx, y - 3 + yy, rgb('#ffd27a'), (1 - d) * 0.35);
    }
  };
  const madeira = paleta('#1e1008', '#341c0e', '#4c2a14', '#64381c', '#7e4a26', '#9a6034');
  const mesa = (y: number, xa = 0, xb = w) => {
    for (let yy = y; yy < hh; yy++) for (let x = xa; x < xb; x++) P(x, yy, tom(madeira, yy === y ? 5 : yy === y + 1 ? 4 : 2.6 - ((yy - y) / (hh - y)) * 1.2 + ((x >> 2) % 2) * 0.3, x, yy));
  };
  switch (app) {
    case 'biblioteca': {
      fundo(madeira, 1.6, 1);
      // as estantes até o alto, com os livros de cada cor, e a coluna dourada no meio
      for (let s = 0; s < 4; s++) {
        const ys = 10 + s * 8;
        R(4, ys, w - 8, 1, madeira[4]!);
        for (let x = 5; x < w - 5; ) {
          const lw = 1 + Math.floor(h(x, s, 581) * 2);
          const alto = 5 + Math.floor(h(x, s, 582) * 2);
          const c = luz(VITRAL[Math.floor(h(x, s, 583) * VITRAL.length)]!, -0.25 + h(x, s, 584) * 0.3);
          R(x, ys - alto, lw, alto, c);
          P(x, ys - alto, luz(c, 0.3));
          x += lw + (h(x, s, 585) > 0.8 ? 1 : 0);
        }
      }
      R(w / 2 - 1, 2, 2, 38, OU[3]!);
      R(w / 2 - 1, 2, 1, 38, OU[5]!);
      // a poltrona vermelha à esquerda
      E(9, 30, 5, 5, (x, y, u) => tom(RUBI, 4 - u * 1.5 - (y > 30 ? 0.5 : 0), x, y));
      R(4, 32, 11, 7, RUBI[3]!);
      R(4, 32, 11, 1, RUBI[5]!);
      R(3, 31, 2, 7, RUBI[2]!);
      R(14, 31, 2, 7, RUBI[1]!);
      R(5, 39, 1, 3, OU[3]!);
      R(13, 39, 1, 3, OU[3]!);
      // a esfera armilar dourada à direita
      E(w - 9, 31, 5, 5, (_x, _y, u, v) => (Math.abs(u * u + v * v - 0.82) < 0.2 || Math.abs(u) < 0.14 || Math.abs(v - u * 0.5) < 0.12 ? OU[u < 0 ? 5 : 3]! : null));
      R(w - 10, 36, 2, 5, OU[2]!);
      R(w - 12, 41, 6, 1, OU[4]!);
      // a mesa com o livro aberto e o tapete vermelho embaixo
      mesa(42, 6, w - 4);
      livroAberto(w / 2, 37, 14, RUBI[2]!);
      for (let y = hh - 5; y < hh; y++) for (let x = 0; x < w; x++) P(x, y, tom(RUBI, 2.6 + ((x + y) % 4 === 0 ? 1 : 0), x, y));
      cortinas(rgb('#a8221a'), 6, 44);
      break;
    }
    case 'writer': {
      fundo(madeira, 2.4, 1.4);
      for (let x = 3; x < w; x += 7) R(x, 0, 1, 38, madeira[1]!);
      mesa(39);
      // o pergaminho na mesa, com as linhas
      R(14, 40, 18, 6, rgb('#efe0bc'));
      R(13, 40, 2, 6, rgb('#c8b088'));
      R(31, 40, 2, 6, rgb('#c8b088'));
      for (let k = 0; k < 2; k++) R(16, 42 + k * 2, 13, 1, rgb('#8a7a5a'));
      // os livros empilhados à direita
      for (const [y, c] of [[33, '#6a2a1a'], [36, '#2e4a6a'], [30, '#3a5a2a']] as const) R(w - 12, y, 10, 3, rgb(c));
      // o tinteiro e a pena grande saindo dele
      E(10, 35, 4, 3.5, (_x, _y, u, v) => (u < -0.3 && v < -0.2 ? rgb('#5a5a6a') : rgb('#16141c')));
      R(8, 30, 4, 2, rgb('#2a2830'));
      for (let t = 0; t <= 1; t += 0.012) {
        const x = 11 + t * 15;
        const y = 31 - t * 27;
        const meia = Math.pow(Math.sin(Math.min(1, t * 1.15) * Math.PI), 0.7) * (t > 0.12 ? 4.2 : 0);
        for (let k = -Math.ceil(meia); k <= Math.ceil(meia * 0.6); k++) {
          const c = k === 0 ? rgb('#c8c0b0') : Math.abs(k) % 2 ? rgb('#f6f2e8') : rgb('#dcd4c4');
          P(Math.round(x + k * 0.86), Math.round(y + k * 0.5), c);
        }
      }
      // a vela no castiçal de latão, acesa
      R(w - 10, 37, 7, 2, OU[3]!);
      vela(w - 8, 24, 13);
      cortinas(rgb('#6a3a1c'), 5, 34);
      break;
    }
    case 'notas': {
      // o Notas: o bloco de capa verde-oliva com o arame, as caixinhas (a primeira marcada) e o lápis amarelo na mesa
      fundo(madeira, 2.2, 1.2);
      mesa(42);
      R(10, 20, 24, 24, rgb('#3e4a1d'));
      R(8, 18, 24, 24, rgb('#fffaea'));
      R(29, 18, 3, 24, rgb('#ece2bd'));
      R(8, 40, 24, 2, rgb('#cdbf8e'));
      for (let x = 10; x < 30; x += 4) {
        R(x, 15, 2, 5, rgb('#c9c3b0'));
        R(x + 1, 16, 1, 4, rgb('#7d7766'));
      }
      for (let k = 0; k < 3; k++) {
        const y = 23 + k * 6;
        R(11, y, 4, 4, rgb('#3b3a2a'));
        R(12, y + 1, 2, 2, rgb('#fffaea'));
        R(17, y + 2, k === 2 ? 7 : 11, 1, rgb('#9a8f6a'));
      }
      P(12, 25, rgb('#5d6b2f'));
      P(13, 26, rgb('#5d6b2f'));
      P(14, 25, rgb('#5d6b2f'));
      P(15, 24, rgb('#5d6b2f'));
      // o lápis deitado na mesa, na diagonal
      for (let t = 0; t <= 1; t += 0.02) {
        const x = Math.round(14 + t * 20);
        const y = Math.round(50 - t * 6);
        const c = t < 0.08 ? rgb('#2f2d1f') : t < 0.18 ? rgb('#e8c99a') : t > 0.9 ? rgb('#d07a8c') : rgb('#e2b93b');
        P(x, y, c);
        P(x, y + 1, t >= 0.18 && t <= 0.9 ? rgb('#b88d1e') : c);
      }
      cortinas(rgb('#5d6b2f'), 5, 34);
      break;
    }
    case 'vernakula': {
      const ouro = pano(rgb('#c89020'));
      for (let y = 0; y < hh; y++) for (let x = 0; x < w; x++) P(x, y, tom(ouro, 3.4 + Math.sin(x * 0.9) * 0.9 - y / hh, x, y, 0.6));
      // o globo no pé dourado: o mar, os continentes, a luz da esquerda e o meridiano
      E(17, 29, 10, 10, (x, y, u, v) => {
        const terra = ruido(x * 1.3 + 40, y * 1.3, 4, 582) > 0.56;
        const l = -u * 0.3 - v * 0.25 - (u * u + v * v) * 0.25;
        return luz(terra ? rgb('#4a9a4a') : rgb('#2a64b0'), l);
      });
      for (let k = 0; k < 40; k++) {
        const a = -1.2 + (k / 40) * 2.6;
        P(17 + Math.cos(a) * 11.5, 29 + Math.sin(a) * 11.5, OU[k % 3 ? 3 : 5]!);
      }
      R(16, 40, 3, 6, OU[3]!);
      R(11, 46, 13, 2, OU[4]!);
      R(11, 48, 13, 1, OU[1]!);
      mesa(49);
      // os balões de fala, com as linhas de letra miúda
      for (const [bx, by, bw, bh2] of [[2, 4, 12, 7], [w - 15, 4, 13, 7], [w - 12, 22, 11, 6], [2, 38, 11, 6], [4, 17, 7, 4]] as const) {
        R(bx + 1, by, bw - 2, bh2, rgb('#f8f2e2'));
        R(bx, by + 1, bw, bh2 - 2, rgb('#f8f2e2'));
        R(bx + 1, by + bh2 - 1, bw - 2, 1, rgb('#cfc4a6'));
        P(bx + 2, by + bh2, rgb('#f8f2e2'));
        P(bx + 1, by + bh2 + 1, rgb('#cfc4a6'));
        for (let k = 0; k < Math.floor((bh2 - 2) / 2); k++) R(bx + 2, by + 2 + k * 2, bw - 4 - k * 2, 1, rgb('#8a8070'));
      }
      cortinas(rgb('#2e6a3a'), 3, 14, false);
      break;
    }
    case 'maker': {
      fundo(madeira, 2.8, 2);
      // o mapa grande: o pergaminho, as terras, o caminho tracejado e o canto enrolado
      for (let y = 5; y < 41; y++) {
        for (let x = 2; x < w - 2; x++) {
          const borda = Math.min(x - 2, y - 5, w - 3 - x, 40 - y);
          let c = mistura(rgb('#f0dcaa'), rgb('#c8a46a'), ruido(x, y, 6, 583) * 0.6 + (borda < 2 ? 0.4 : 0));
          const terra = ruido(x * 0.9, y * 0.9, 6, 584);
          if (terra > 0.6) c = mistura(rgb('#9aa86a'), rgb('#7a8a4a'), (terra - 0.6) * 3);
          else if (terra > 0.57) c = rgb('#6a5a30');
          P(x, y, c);
        }
      }
      for (let k = 0; k < 24; k += 2) P(7 + k, 32 - Math.round(Math.sin(k * 0.3) * 6), rgb('#b0302a'));
      R(2, 37, 4, 4, rgb('#a88a5a'));
      // a rosa dos ventos
      for (let k = -5; k <= 5; k++) {
        P(w - 10 + k, 13, rgb('#5a4020'));
        P(w - 10, 13 + k, rgb('#5a4020'));
        if (Math.abs(k) < 4) {
          P(w - 10 + k, 13 + k, rgb('#8a6a3a'));
          P(w - 10 + k, 13 - k, rgb('#8a6a3a'));
        }
      }
      P(w - 10, 7, rgb('#b0302a'));
      // a mesa, o rolo de pergaminho e o livro vermelho
      mesa(46);
      R(2, 42, 13, 4, rgb('#ecd8a8'));
      R(2, 42, 13, 1, rgb('#fbf0d0'));
      R(2, 42, 1, 4, rgb('#a88a5a'));
      R(14, 42, 1, 4, rgb('#a88a5a'));
      R(13, 47, 11, 4, rgb('#8a2a1e'));
      R(13, 47, 11, 1, rgb('#b8463a'));
      // a bússola de latão, aberta
      E(w - 10, 44, 8, 8, (_x, _y, u, v) => {
        const r = Math.hypot(u, v);
        if (r > 0.78) return OU[u + v < 0 ? 5 : 2]!;
        return luz(rgb('#3a6a4a'), -u * 0.2 - v * 0.2 + (Math.abs(r - 0.5) < 0.06 ? 0.4 : 0));
      });
      for (let k = 0; k < 6; k++) {
        P(w - 10 + Math.round(k * 0.7), 44 - k, rgb('#d83a2a'));
        P(w - 10 - Math.round(k * 0.7), 44 + k, rgb('#f2ecdc'));
      }
      P(w - 10, 44, OU[5]!);
      R(w - 11, 35, 3, 2, OU[3]!);
      break;
    }
    case 'persis': {
      const roxo = pano(rgb('#5a3480'));
      fundo(roxo, 1.6, 0.6);
      // a janela de vitral em losangos, com a moldura de pedra
      for (let y = 3; y < 26; y++) {
        for (let x = 17; x < w - 4; x++) {
          if (!dentroDoArco(x - 17, y - 3, w - 21, 8)) continue;
          const borda = !dentroDoArco(x - 18, y - 4, w - 23, 8) || y === 25;
          const chumbo = (x + y) % 5 === 0 || (x - y + 100) % 5 === 0;
          P(x, y, borda ? rgb('#8a7a9a') : chumbo ? rgb('#1a1428') : mistura(rgb('#2a4a8a'), rgb('#7aa6e0'), 1 - y / 26 + (x < 24 ? 0.15 : 0)));
        }
      }
      // os livros empilhados com a pena, e a mesa de pano roxo
      for (const [y, c] of [[32, '#2e5a4a'], [35, '#8a2a3a'], [38, '#3a4a7a']] as const) R(w - 15, y, 12, 3, rgb(c));
      for (let k = 0; k < 10; k++) P(w - 6 + Math.round(k * 0.4), 31 - k, rgb('#e8e0d0'));
      for (let y = 43; y < hh; y++) for (let x = 0; x < w; x++) P(x, y, tom(roxo, y === 43 ? 5.4 : 3.4 - (y - 43) / 8 + ((x >> 1) % 2) * 0.4, x, y));
      livroAberto(w / 2 + 2, 40, 16, rgb('#4a2a6a'));
      // o castiçal de ouro e a vela alta, acesa
      R(8, 43, 9, 2, OU[4]!);
      R(11, 30, 3, 13, OU[3]!);
      R(11, 30, 1, 13, OU[5]!);
      R(9, 28, 7, 2, OU[4]!);
      vela(11, 13, 15);
      cortinas(rgb('#6a3a90'), 6, 48);
      break;
    }
    case 'aqy': {
      fundo(PETROLEO, 1.6, 0.6);
      R(0, hh - 9, w, 9, madeira[3]!);
      R(0, hh - 9, w, 1, madeira[5]!);
      // o aquário de vidro: a boca com a borda, a água que escurece embaixo, as plantas, as pedras, os peixes
      const ax0 = 4;
      const ax1 = w - 4;
      const ay0 = 11;
      const ay1 = hh - 9;
      for (let y = ay0 - 3; y < ay1; y++) {
        for (let x = ax0; x < ax1; x++) {
          const canto = Math.min(x - ax0, ax1 - 1 - x);
          if (y >= ay1 - 3 && canto < 3 - (ay1 - 1 - y)) continue;
          if (y < ay0 && (x < ax0 + 4 || x >= ax1 - 4)) continue;
          if (y < ay0) {
            P(x, y, y === ay0 - 3 ? rgb('#e8f8fc') : rgb('#9ad2e0'));
            continue;
          }
          let c = mistura(rgb('#8ad8e8'), rgb('#1a4e86'), (y - ay0) / (ay1 - ay0));
          if (canto === 0) c = rgb('#d8f4fa');
          else if (canto === 1 && x < w / 2) c = mistura(c, rgb('#ffffff'), 0.45);
          P(x, y, c);
        }
      }
      for (const [px, alto] of [[8, 16], [11, 11], [w - 9, 18], [w - 12, 9]] as const) {
        for (let k = 0; k < alto; k++) P(px + Math.round(Math.sin(k * 0.5) * 1.2), ay1 - 3 - k, k % 3 ? rgb('#3a9a4a') : rgb('#6ac05a'));
      }
      for (let x = ax0 + 2; x < ax1 - 2; x++) {
        P(x, ay1 - 3, h(x, 1, 586) > 0.5 ? rgb('#c8b890') : rgb('#8a7a6a'));
        P(x, ay1 - 2, h(x, 2, 586) > 0.5 ? rgb('#a89878') : rgb('#6a5a4a'));
      }
      E(w / 2 + 2, ay1 - 5, 4, 2.6, (_x, _y, u) => luz(rgb('#7a7a82'), -u * 0.3));
      for (const [fx, fy, d] of [[12, 22, 1], [w - 13, 28, -1], [16, 34, 1]] as const) {
        E(fx, fy, 3.6, 2.2, (_x, _y, u, v) => (v < -0.2 && u * d < 0.3 ? rgb('#f8b050') : rgb('#f07a2a')));
        for (let k = 0; k < 3; k++) {
          P(fx - d * (4 + k), fy - k, rgb('#e8602a'));
          P(fx - d * (4 + k), fy + k, rgb('#e8602a'));
        }
        P(fx + d * 2, fy - 1, rgb('#1a1010'));
      }
      for (const [bx, by] of [[14, 18], [15, 15], [w - 11, 22]] as const) P(bx, by, rgb('#e0f8ff'));
      cortinas(rgb('#1e6a72'), 4, 30);
      break;
    }
    case 'tutti': {
      const vinho = pano(rgb('#6a1a2a'));
      fundo(vinho, 2, 1);
      // o vitral gótico do fundo, com a moldura de pedra
      for (let y = 2; y < 30; y++) {
        for (let x = 9; x < w - 9; x++) {
          if (!dentroDoArco(x - 9, y - 2, w - 18, 12)) continue;
          const borda = !dentroDoArco(x - 10, y - 3, w - 20, 12);
          const chumbo = x === Math.floor(w / 2) || y % 6 === 0 || (y < 14 && Math.abs(x - w / 2) === 5);
          const vidro = mistura(rgb('#e88ab8'), rgb('#8a5ac8'), ruido(x, y, 3, 587));
          P(x, y, borda ? rgb('#c8a8a0') : chumbo ? rgb('#2a1a2a') : luz(vidro, 0.1 - y / 60));
        }
      }
      // os três cantores de capuz, com os livros abertos
      for (const cx of [8, w / 2, w - 8]) {
        for (let y = 24; y < 48; y++) {
          const meia = y < 30 ? Math.sqrt(Math.max(0, 9 - (y - 28) ** 2)) * 1.2 : 3.6 + (y - 30) * 0.12;
          for (let x = Math.floor(cx - meia); x <= Math.ceil(cx + meia); x++) P(x, y, tom(pano(rgb('#5a2a7a')), 4 - (x - cx) / 3 + (y > 44 ? -0.6 : 0), x, y));
        }
        E(cx, 29, 1.8, 2.2, () => rgb('#f1d0b0'));
        R(cx - 3, 34, 6, 3, rgb('#f6efdc'));
        R(cx, 34, 1, 3, rgb('#b8a888'));
      }
      // as velas nas pontas e os degraus vermelhos
      for (const vx of [1, w - 4]) {
        R(vx, 30, 3, 18, OU[2]!);
        vela(vx, 23, 7);
      }
      for (let y = 48; y < hh; y++) for (let x = 0; x < w; x++) P(x, y, tom(RUBI, (y - 48) % 4 === 0 ? 5.4 : 3.4, x, y));
      cortinas(rgb('#b02a2a'), 5, 46);
      break;
    }
    case 'aldeia': {
      // o céu com as nuvens, os morros, a torre da igreja, as casas, o rio, a ponte e as flores
      for (let y = 0; y < 26; y++) for (let x = 0; x < w; x++) P(x, y, mistura(rgb('#4a9ad8'), rgb('#cfe8f4'), y / 26));
      for (const [nx, ny, nr] of [[9, 6, 4], [14, 5, 3], [w - 10, 9, 3.5]] as const) E(nx, ny, nr * 1.4, nr * 0.7, (_x, _y, _u, v) => (v < 0 ? rgb('#ffffff') : rgb('#dce8f0')));
      const verdes = paleta('#1e4a22', '#2e6a2a', '#4a8a34', '#6aa840', '#8cc458');
      for (let x = 0; x < w; x++) {
        const morro = 22 + Math.sin(x * 0.18) * 3;
        for (let y = Math.floor(morro); y < hh; y++) P(x, y, tom(verdes, 3.4 - (y - morro) / 14 + (ruido(x, y, 3, 588) - 0.5) * 0.8, x, y));
      }
      R(w / 2 + 6, 8, 4, 16, rgb('#c8bca8'));
      R(w / 2 + 9, 8, 1, 16, rgb('#968a78'));
      for (let k = 0; k < 6; k++) R(w / 2 + 8 - k * 0.4, 2 + k, 1 + k * 0.8, 1, rgb('#6a4a3a'));
      for (const [cx, cy, cw] of [[3, 20, 12], [w - 16, 22, 13]] as const) {
        R(cx, cy + 5, cw, 9, rgb('#f0e4c8'));
        for (let k = 0; k < cw; k += 4) R(cx + k, cy + 5, 1, 9, rgb('#5a3a24'));
        R(cx, cy + 9, cw, 1, rgb('#5a3a24'));
        for (let k = 0; k < 6; k++) R(cx - 1 + k, cy + 5 - k, cw + 2 - k * 2, 1, k % 2 ? rgb('#8a4a2a') : rgb('#a85a32'));
        R(cx + 2, cy + 10, 2, 2, rgb('#3a5a7a'));
        R(cx + cw - 4, cy + 10, 2, 2, rgb('#3a5a7a'));
      }
      for (let y = 38; y < 47; y++) {
        for (let x = 0; x < w; x++) {
          const meio = 42 + Math.sin(x * 0.2) * 1.5;
          if (Math.abs(y - meio) < 3.5) P(x, y, h(x, y, 589) > 0.9 ? rgb('#e8f6fc') : mistura(rgb('#3a86c8'), rgb('#6ab4e0'), (y - 38) / 9));
        }
      }
      for (let y = 34; y < 44; y++) {
        for (let x = 7; x < w - 7; x++) {
          const arco = Math.hypot((x + 0.5 - w / 2) / 8, (y + 0.5 - 44) / 7) < 1;
          if (arco && y > 37) continue;
          const pedra = (x % 4 === 0 && y > 36) || y === 36;
          P(x, y, pedra ? rgb('#8a7a64') : tom(PEDRA, 6 - (y - 34) * 0.15, x, y));
        }
      }
      for (let y = 47; y < hh; y++) {
        for (let x = 0; x < w; x++) {
          const f = h(x, y, 590);
          P(x, y, f > 0.82 ? rgb(['#e84a4a', '#f4d050', '#f8f4ec', '#e88ac8'][Math.floor(f * 40) % 4]!) : tom(verdes, 2.4 + (ruido(x, y, 2, 591) - 0.5), x, y));
        }
      }
      cortinas(rgb('#2e7a34'), 4, 22);
      break;
    }
    default: {
      const r = pano(corApp);
      fundo(r, 4, 2.4);
      E(w / 2, hh / 2, 8, 8, (x, y, u) => tom(r, 5 - u, x, y));
    }
  }
  // o verniz velho: as beiradas mais escuras e um véu morno
  for (let y = 0; y < hh; y++) {
    for (let x = 0; x < w; x++) {
      const borda = Math.min(x, y, w - 1 - x, hh - 1 - y);
      if (borda < 3) b.tom(x0 + x, y0 + y, -0.12 * (3 - borda));
      b.px(x0 + x, y0 + y, rgb('#c89a40'), 0.07);
    }
  }
}

/** Um retrato enorme (3 × 4): a moldura lavrada com as pedras e a pintura do app; em obras, coberto por um pano. */
function retrato(p: Pincel, o: Objeto): void {
  const W = o.w * T + 8;
  const H = o.h * T + 10;
  const b = new Buf(W, H, p.noite, p.luar);
  const m = 3;
  const app = o.app ?? '';
  const x0 = m + 6;
  const y0 = m + 6;
  if (o.estado === 'obras') {
    for (let y = y0; y < H - y0; y++) for (let x = x0; x < W - x0; x++) b.px(x, y, tom(LAMBRI, 1.6 - (y - y0) / 40, x, y));
    lencol(b, x0, y0, W - 2 * x0, H - 2 * y0);
  } else pintura(b, app, x0, y0, W - 2 * x0, H - 2 * y0, rgb(o.bandeira ?? '#6a645b'));
  moldura(b, W, H, m, rgb(GEMAS[app] ?? '#3a7ad8'));
  guardar(p, b, o.x * T - 4, o.y * T - 5, pe(o));
}
