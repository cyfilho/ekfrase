// SPDX-License-Identifier: MPL-2.0
/**
 * Gera toda a arte da interface por código (DEC-P007) e grava os PNG:
 *   node scripts/arte/gerar.mjs
 *
 * - Ekfrase: o castelo de 5 torres (uma grande no centro, duas de cada lado),
 *   como o logo em aquarela, e um ícone simples com as mesmas 5 torres.
 * - Vernákula: o livro aberto em "V" com o castelo, o sol, o rio e o dragão,
 *   versão pixel art do logo do Vernákula.
 * - Maker: o mapa em pergaminho, enrolado dos dois lados, com a ilha (mata,
 *   serra nevada, rio), a rota tracejada até o X e a rosa dos ventos.
 * - Writer: a folha de papel marfim com o canto dobrado e a pena azul-noite.
 * - Notas: o bloco de capa verde-oliva com o arame, as caixinhas e o lápis amarelo.
 * - Cantoneiras de metal da "folha de papel" e o horizonte do fundo (máscaras).
 *
 * Luz vinda do alto à esquerda; contorno automático; fundo transparente.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Arte, mistura, ruido } from './pixel.mjs';

const RAIZ = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const NUCLEO = join(RAIZ, 'packages', 'nucleo', 'estilo', 'img');
const VK = join(RAIZ, 'apps', 'vernakula');
const MK = join(RAIZ, 'apps', 'maker');

function gravar(pasta, nome, dados) {
  mkdirSync(pasta, { recursive: true });
  writeFileSync(join(pasta, nome), dados);
  console.log(`  ${join(pasta, nome).slice(RAIZ.length + 1)}`);
}

/** Cone de telhado: metade da direita na sombra. */
function cone(arte, x0, x1, base, apice, claro, escuro) {
  const meio = (x0 + x1 + 1) / 2;
  arte.poligono(
    [
      [x0, base + 1],
      [x1 + 1, base + 1],
      [meio, apice],
    ],
    (x) => (x + 0.5 > meio ? escuro : claro),
  );
  return meio;
}

function bandeira(arte, xPoste, yTopo, cor, tinta) {
  for (let i = 0; i < 3; i++) arte.pinta(xPoste, yTopo - i, tinta);
  arte.ret(xPoste + 1, yTopo - 2, xPoste + 3, yTopo - 2, cor);
  arte.ret(xPoste + 1, yTopo - 1, xPoste + 2, yTopo - 1, cor);
}

// ---------------------------------------------------------------- Ekfrase
const E = {
  tinta: '#3b2416',
  janela: '#5a3a24',
  telha: '#c4592c',
  telhaS: '#8f3a1b',
  ardosia: '#4d5961',
  ardosiaS: '#323b41',
  bandeiraL: '#e8743b',
  bandeiraT: '#4f8a8b',
};
/** Parede do castelo: arenito à esquerda, pêssego no meio, verde-azulado à direita (como a aquarela). */
function parede(x, largura, sombra = false) {
  const t = x / (largura - 1);
  const c = t < 0.5 ? mistura('#f4dcaa', '#eab27a', t / 0.5) : mistura('#eab27a', '#86b5ae', (t - 0.5) / 0.5);
  return sombra ? mistura(c, '#5a3a24', 0.3) : c;
}

/** Torre com ameias, corpo sombreado à direita, telhado cônico e bandeira. */
function torre(arte, L, x0, x1, topo, base, apice, roof, flag, simples = false) {
  const corpo = (x) => parede(x, L, x >= x1 - (simples ? 0 : 1));
  arte.ret(x0, topo, x1, base, corpo);
  if (simples) {
    // ícone pequeno: sem capitel, telhado do tamanho do corpo (as torres não se encostam)
    cone(arte, x0, x1, topo - 1, apice, roof[0], roof[1]);
    return;
  }
  arte.ret(x0 - 1, topo - 2, x1 + 1, topo - 1, corpo); // capitel
  for (let x = x0 - 1; x <= x1 + 1; x += 2) arte.pinta(x, topo - 3, corpo); // ameias
  const meio = cone(arte, x0 - 1, x1 + 1, topo - 4, apice, roof[0], roof[1]);
  if (flag) bandeira(arte, Math.floor(meio - 0.5), apice - 1, flag, E.tinta);
}

function castelo(L, A, t) {
  const a = new Arte(L, A);
  const base = A - 3;
  // casas e muralhas entre as torres (desenhadas antes, ficam atrás)
  if (t.simples) a.ret(4, base - 8, L - 5, base, (x) => parede(x, L, false));
  for (const [x0, x1, topo] of t.casas) {
    a.ret(x0, topo, x1, base, (x) => parede(x, L, x === x1));
    cone(a, x0, x1, topo - 1, topo - 1 - Math.ceil((x1 - x0 + 1) / 2), E.telha, E.telhaS);
  }
  for (const tw of t.torres) torre(a, L, tw.x0, tw.x1, tw.topo, base, tw.apice, tw.roof ?? [E.telha, E.telhaS], tw.flag, t.simples);
  for (const [x, y] of t.janelas) {
    a.pinta(x, y, E.janela);
    a.pinta(x, y + 1, E.janela);
  }
  a.contorno(E.tinta);
  return a;
}

const logoEkfrase = castelo(64, 48, {
  casas: [
    [11, 13, 33],
    [21, 26, 29],
    [37, 42, 29],
    [50, 52, 33],
  ],
  torres: [
    { x0: 4, x1: 10, topo: 27, apice: 15, flag: E.bandeiraT },
    { x0: 14, x1: 20, topo: 19, apice: 5, flag: E.bandeiraL },
    { x0: 27, x1: 36, topo: 14, apice: 2, flag: E.bandeiraL },
    { x0: 43, x1: 49, topo: 19, apice: 5, flag: E.bandeiraL },
    { x0: 53, x1: 59, topo: 27, apice: 15, flag: E.bandeiraT, roof: [E.ardosia, E.ardosiaS] },
  ],
  janelas: [
    [7, 31], [7, 37], [17, 23], [17, 30], [17, 37], [31, 18], [32, 18], [31, 25], [32, 25],
    [31, 32], [32, 32], [46, 23], [46, 30], [46, 37], [56, 31], [56, 37], [23, 33], [40, 33],
  ],
});

const iconeEkfrase = castelo(32, 32, {
  simples: true,
  casas: [],
  torres: [
    { x0: 1, x1: 4, topo: 17, apice: 11 },
    { x0: 7, x1: 10, topo: 11, apice: 4 },
    { x0: 13, x1: 18, topo: 8, apice: 0 },
    { x0: 21, x1: 24, topo: 11, apice: 4 },
    { x0: 27, x1: 30, topo: 17, apice: 11, roof: [E.ardosia, E.ardosiaS] },
  ],
  janelas: [
    [15, 12], [16, 12], [15, 19], [16, 19], [8, 15], [23, 15], [2, 21], [29, 21],
  ],
});

// ---------------------------------------------------------------- Vernákula
const V = {
  tinta: '#0b1f26',
  petroleo: '#12333d',
  petroleoE: '#0d2730',
  petroleoM: '#1f4b57',
  petroleoC: '#2f6b78',
  ouro: '#d9a441',
  ouroC: '#f2c972',
  ouroE: '#a8772a',
  creme: '#f6ead0',
  cremeS: '#d9c49b',
  rio: '#b4e0e8',
  rioE: '#6fb2c1',
  verde: '#4f7d55',
  verdeE: '#335c45',
  rocha: '#c2a066',
  nuvem: '#f6dca4',
};
const mx = (pts) => pts.map(([x, y]) => [64 - x, y]); // espelho para formas contínuas

function logoVernakula() {
  const a = new Arte(64, 64);
  // sol e nuvens
  a.circulo(32, 23, 16, (x, y) => (x + y < 48 ? V.ouroC : V.ouro));
  for (const [x0, x1, y] of [[4, 14, 27], [7, 12, 26], [47, 59, 21], [50, 56, 20], [45, 55, 31]]) a.ret(x0, y, x1, y, V.nuvem);
  // morro com a encosta de pedra à direita
  a.poligono([[13, 40], [22, 31], [32, 27], [42, 31], [51, 40]], (x) => (x > 34 && x < 44 ? V.rocha : V.petroleoM));
  // castelo: muralha, duas torres de cada lado, a torre grande no centro
  const escuro = (x0, x1) => (x) => (x === x0 ? V.petroleoM : x >= x1 ? V.petroleoE : V.petroleo);
  a.ret(20, 28, 43, 33, V.petroleo);
  for (let x = 20; x <= 43; x += 2) a.pinta(x, 27, V.petroleo);
  const torreV = (x0, x1, topo, apice) => {
    a.ret(x0, topo, x1, 33, escuro(x0, x1));
    a.ret(x0 - 1, topo - 1, x1 + 1, topo - 1, V.petroleo);
    return cone(a, x0 - 1, x1 + 1, topo - 2, apice, V.petroleoM, V.petroleo);
  };
  torreV(18, 20, 23, 17);
  torreV(43, 45, 23, 17);
  torreV(24, 26, 17, 10);
  torreV(37, 39, 17, 10);
  const meio = torreV(30, 33, 10, 3);
  bandeira(a, Math.floor(meio - 0.5), 2, V.petroleoC, V.petroleo);
  for (const [x, y] of [[31, 14], [32, 14], [31, 20], [32, 20], [25, 21], [38, 21], [19, 27], [44, 27], [28, 30], [35, 30]]) a.pinta(x, y, V.ouroC);
  // vale dentro do livro, com o rio serpenteando
  a.poligono([[16, 38], [48, 38], [32, 57]], (x, y) =>
    y < 41 ? V.petroleoC : ruido(x, y) > 0.72 ? V.verdeE : V.verde,
  );
  const rio = [[32, 55], [30, 52], [34, 49], [29, 46], [33, 43], [30, 40], [32, 38]];
  for (let i = 0; i < rio.length - 1; i++) {
    a.linha(rio[i][0], rio[i][1], rio[i + 1][0], rio[i + 1][1], V.rio);
    a.linha(rio[i][0] + 1, rio[i][1], rio[i + 1][0] + 1, rio[i + 1][1], V.rioE);
  }
  // páginas (camadas de folhas em listras diagonais) e capas com filete dourado
  const paginaE = [[5, 33], [13, 30], [17, 36], [32, 55], [32, 60]];
  a.poligono(paginaE, (x, y) => (((x - y) % 3) + 3) % 3 === 0 ? V.cremeS : V.creme);
  a.poligono(mx(paginaE), (x, y) => ((x + y) % 3 === 0 ? V.cremeS : V.creme));
  const capaE = [[0, 36], [5, 33], [32, 60], [32, 64], [27, 64]];
  a.poligono(capaE, V.petroleo);
  a.poligono(mx(capaE), V.petroleo);
  a.linha(2, 37, 27, 62, V.ouro);
  a.linha(61, 37, 36, 62, V.ouro);
  // escudo com a estrela
  a.poligono([[27, 54], [37, 54], [37, 60], [32, 64], [27, 60]], V.ouro);
  a.poligono([[28, 55], [36, 55], [36, 59.5], [32, 63], [28, 59.5]], V.petroleo);
  for (const [x, y] of [[32, 56], [31, 58], [32, 58], [33, 58], [32, 60], [32, 57], [32, 59]]) a.pinta(x, y, V.ouroC);
  // o dragão
  a.poligono([[9, 15], [12, 9], [14, 14]], V.petroleoC);
  a.linha(5, 17, 15, 14, V.petroleoC);
  a.pinta(16, 13, V.petroleoC);
  a.contorno(V.tinta);
  return a;
}
const vernakula = logoVernakula();

// ---------------------------------------------------------------- Maker
const M = {
  papel: '#ecdcb2',
  papelC: '#f7ecd0',
  papelS: '#cdb47c',
  rolo: '#c49a5a',
  roloC: '#e2c084',
  roloE: '#8a6634',
  mar: '#8cc0cc',
  marE: '#6aa2b4',
  marC: '#b8dde0',
  terra: '#9cbc62',
  terraC: '#bcd47c',
  mata: '#4f7a3a',
  mataC: '#6a9a48',
  serra: '#8a6a4a',
  serraE: '#5e4630',
  neve: '#f6f2e6',
  rio: '#4f93b8',
  rota: '#b3362a',
  ouro: '#e9c46a',
  ouroE: '#b8913a',
  teal: '#17707a',
  tealC: '#3fa2a8',
  tinta: '#2b2224',
};

function logoMaker() {
  const a = new Arte(64, 64);
  // o pergaminho: a folha, com a borda de baixo e da direita na sombra
  a.ret(10, 13, 53, 51, (x, y) => (y >= 50 || x >= 52 ? M.papelS : y <= 14 ? M.papelC : M.papel));
  // o mar dentro da moldura, com ondinhas
  a.ret(13, 16, 50, 48, (x, y) => (x === 13 || y === 16 ? M.marE : (x * 3 + y * 5) % 11 === 0 && y % 4 === 0 ? M.marC : M.mar));
  // a ilha (luz de cima à esquerda) com a praia clara na borda
  const ilha = [[16, 31], [19, 23], [27, 19], [36, 21], [43, 26], [46, 33], [42, 41], [32, 46], [22, 44], [17, 38]];
  a.poligono(ilha, M.terraC);
  a.poligono(ilha.map(([x, y]) => [x + (x < 31 ? 1 : -1), y + (y < 32 ? 1 : -1)]), (x, y) => (x + y > 66 ? M.terra : ruido(x, y, 3) > 0.8 ? M.terraC : M.terra));
  // mata em tufos
  for (const [x, y, r] of [[23, 37, 3], [28, 40, 2.5], [20, 33, 2], [38, 37, 2.5]]) a.circulo(x, y, r, (px, py) => (px + py < x + y - 1 ? M.mataC : M.mata));
  // a serra nevada
  for (const [x0, xm, x1, base, topo] of [[25, 29, 33, 31, 23], [31, 35, 40, 31, 21]]) {
    a.poligono([[x0, base], [xm, topo], [x1, base]], (x) => (x > xm ? M.serraE : M.serra));
    a.poligono([[xm - 2, topo + 3], [xm, topo], [xm + 2, topo + 3]], M.neve);
  }
  // o rio, da serra ao mar
  a.linha(35, 31, 37, 36, M.rio);
  a.linha(37, 36, 41, 42, M.rio);
  // a rota tracejada até o X
  const rota = [[18, 41], [21, 40], [24, 43], [28, 44], [31, 42]];
  for (const [x, y] of rota) a.pinta(x, y, M.rota);
  a.linha(32, 42, 34, 44, M.rota);
  a.linha(34, 42, 32, 44, M.rota);
  // os rolos dos dois lados (cilindros com luz à esquerda)
  for (const x0 of [5, 52]) {
    a.ret(x0, 11, x0 + 6, 53, (x) => (x === x0 ? M.roloC : x >= x0 + 5 ? M.roloE : M.rolo));
    a.ret(x0 + 1, 10, x0 + 5, 10, M.roloC);
    a.ret(x0 + 1, 54, x0 + 5, 54, M.roloE);
    a.ret(x0 + 2, 8, x0 + 4, 9, M.ouroE);
    a.ret(x0 + 2, 55, x0 + 4, 56, M.ouroE);
  }
  // a rosa dos ventos no canto de cima, por cima do mapa
  const cx = 48;
  const cy = 15;
  a.circulo(cx, cy, 8, M.teal);
  a.circulo(cx, cy, 6.5, M.papelC);
  a.poligono([[cx, cy - 10], [cx + 2, cy], [cx - 2, cy]], (x) => (x < cx ? M.ouro : M.ouroE)); // norte
  a.poligono([[cx, cy + 10], [cx + 2, cy], [cx - 2, cy]], (x) => (x < cx ? M.tealC : M.teal));
  a.poligono([[cx - 10, cy], [cx, cy - 2], [cx, cy + 2]], (x, y) => (y < cy ? M.tealC : M.teal));
  a.poligono([[cx + 10, cy], [cx, cy - 2], [cx, cy + 2]], (x, y) => (y < cy ? M.tealC : M.teal));
  a.pinta(cx, cy, M.rota);
  a.pinta(cx, cy - 9, M.rota);
  a.contorno(M.tinta);
  return a;
}
const maker = logoMaker();

// ---------------------------------------------------------------- Biblioteca
const B = {
  capa: '#2f5d50',
  capaC: '#4a8270',
  capaE: '#1d3d33',
  pagina: '#f4ead2',
  paginaS: '#ddcba2',
  paginaE: '#bfa978',
  linha: '#a8956a',
  fita: '#9b3442',
  fitaE: '#6e2230',
  ouro: '#e0c172',
  ouroE: '#b8913a',
  tinta: '#1b1a1f',
};

/** O livro aberto (capa verde, páginas em leque, o marcador vermelho) com a lua e as estrelas em cima. */
function logoBiblioteca() {
  const a = new Arte(64, 64);
  // a capa por baixo, um pouco maior que as páginas
  a.poligono([[3, 30], [31, 36], [33, 36], [61, 30], [61, 55], [33, 61], [31, 61], [3, 55]], (x, y) => (y > 56 ? B.capaE : x < 8 ? B.capaC : B.capa));
  // as duas páginas, curvas no meio (luz à esquerda; a da direita mais sombreada)
  for (let x = 6; x <= 58; x++) {
    const meio = Math.abs(x - 32);
    const topo = 29 + Math.round(5 - (meio / 26) * 6 + Math.sin((meio / 26) * Math.PI) * 1.5);
    const base = 54 + Math.round(4 - (meio / 26) * 4);
    for (let y = topo; y <= base; y++) {
      let c = x < 32 ? B.pagina : B.paginaS;
      if (meio < 2) c = B.paginaE;
      else if (y >= base - 1) c = B.paginaE;
      a.pinta(x, y, c);
    }
    // linhas de texto
    if (meio > 3 && meio < 23) for (let y = topo + 4; y < base - 3; y += 3) if ((x + y) % 9 !== 0) a.pinta(x, y, B.linha);
  }
  // as folhas soltas da beira (o leque)
  a.linha(6, 33, 6, 54, B.paginaE);
  a.linha(58, 33, 58, 54, B.paginaE);
  // o marcador saindo por baixo
  a.ret(40, 55, 42, 62, B.fita);
  a.ret(42, 55, 42, 62, B.fitaE);
  a.pinta(40, 63, B.fita);
  a.pinta(42, 63, B.fitaE);
  // a lua crescente e as estrelas
  a.circulo(32, 14, 10, (x) => (x < 30 ? B.ouro : B.ouroE));
  a.circulo(37, 11, 9, null);
  for (const [x, y] of [[15, 9], [50, 6], [53, 18], [12, 21]]) {
    a.pinta(x, y, B.ouro);
    a.pinta(x - 1, y, B.ouroE);
    a.pinta(x + 1, y, B.ouroE);
    a.pinta(x, y - 1, B.ouroE);
    a.pinta(x, y + 1, B.ouroE);
  }
  a.contorno(B.tinta);
  return a;
}

// ---------------------------------------------------------------- Writer
export const W = {
  papel: '#f6efdc',
  papelS: '#e2d4b0',
  papelE: '#c9b78a',
  linha: '#8a7a5c',
  noite: '#1b2440',
  noiteC: '#33406b',
  pena: '#fbf6e9',
  penaS: '#cdbd95',
  sepia: '#a4703a',
  sepiaE: '#7a4a21',
  tinta: '#11162a',
};

/** A folha de papel marfim com o canto dobrado, as linhas já escritas e a pena azul-noite por cima. */
export function logoWriter() {
  const a = new Arte(64, 64);
  // a folha (luz do alto à esquerda: sombra na direita e embaixo)
  a.ret(7, 9, 45, 60, (x, y) => (y > 57 ? W.papelE : x > 42 ? W.papelS : W.papel));
  // o canto dobrado
  a.poligono([[36, 8], [47, 8], [47, 20]], null);
  a.poligono([[36, 9], [36, 20], [46, 20]], W.papelE);
  // as linhas escritas (a última ainda pela metade)
  for (let y = 17; y <= 47; y += 5) a.ret(12, y, y === 17 ? 30 : y % 2 ? 38 : 34, y, W.linha);
  a.ret(12, 52, 20, 52, W.noite);
  // a pena: as barbas azul-noite, a haste clara e o bico sépia com a gota de tinta
  a.poligono([[31, 45], [37, 26], [47, 11], [58, 3], [61, 6], [56, 19], [46, 33], [36, 47]], (x, y) => (x + y > 62 ? W.noite : W.noiteC));
  for (const [x, y] of [[41, 27], [46, 21], [51, 15], [45, 30], [50, 24], [55, 17]]) a.pinta(x, y, W.tinta);
  a.linha(25, 52, 58, 6, W.pena);
  a.linha(26, 52, 59, 6, W.penaS);
  a.poligono([[22, 57], [26, 49], [30, 53]], W.sepia);
  a.linha(23, 56, 28, 52, W.sepiaE);
  a.ret(21, 58, 22, 59, W.noite);
  a.contorno(W.tinta);
  return a;
}

// ---------------------------------------------------------------- Notas
export const N = {
  papel: '#fffaea',
  papelS: '#ece2bd',
  papelE: '#cdbf8e',
  capa: '#5d6b2f',
  capaC: '#7a8a43',
  capaE: '#3e4a1d',
  arame: '#c9c3b0',
  arameE: '#7d7766',
  linha: '#9a8f6a',
  caixa: '#3b3a2a',
  certo: '#5d6b2f',
  lapis: '#e2b93b',
  lapisE: '#b88d1e',
  madeira: '#e8c99a',
  grafite: '#2f2d1f',
  borracha: '#d07a8c',
  tinta: '#1e1c12',
};

/** O bloco de notas de capa verde-oliva com o arame em cima, três linhas com caixinhas (uma marcada) e o lápis amarelo. */
export function logoNotas() {
  const a = new Arte(64, 64);
  // a capa por trás, aparecendo embaixo e à direita
  a.ret(9, 12, 50, 60, (x, y) => (y > 57 ? N.capaE : x > 47 ? N.capaE : N.capa));
  // a folha (luz do alto à esquerda)
  a.ret(7, 10, 47, 57, (x, y) => (y > 54 ? N.papelE : x > 44 ? N.papelS : N.papel));
  // o arame: as argolas no alto
  for (let x = 11; x <= 43; x += 6) {
    a.ret(x, 5, x + 2, 13, N.arame);
    a.ret(x + 2, 6, x + 2, 13, N.arameE);
    a.ret(x, 12, x + 2, 13, N.arameE);
  }
  // as três linhas com caixinha (a primeira marcada)
  for (const [i, y] of [[0, 21], [1, 32], [2, 43]]) {
    a.ret(12, y, 18, y + 6, N.caixa);
    a.ret(13, y + 1, 17, y + 5, N.papel);
    if (i === 0) {
      a.linha(13, y + 3, 15, y + 5, N.certo);
      a.linha(15, y + 5, 19, y - 1, N.certo);
      a.linha(14, y + 3, 15, y + 4, N.certo);
    }
    a.ret(22, y + 3, i === 2 ? 32 : 40, y + 3, N.linha);
  }
  // o lápis na diagonal, por cima da folha
  a.poligono([[33, 56], [55, 22], [60, 25], [38, 59]], (x, y) => (x * 3 + y * 2 > 205 ? N.lapisE : N.lapis));
  a.poligono([[55, 22], [57, 19], [62, 22], [60, 25]], N.borracha);
  a.poligono([[33, 56], [38, 59], [31, 62]], N.madeira);
  a.ret(31, 61, 32, 62, N.grafite);
  a.contorno(N.tinta);
  return a;
}

// ---------------------------------------------------------------- cantoneiras e horizonte
function cantoneira() {
  const c = { lat: '#b8954f', latC: '#ecd08f', latE: '#6e5426', rebite: '#3d2f17' };
  const a = new Arte(14, 14);
  a.poligono([[0, 0], [14, 0], [12, 3], [3, 3], [3, 12], [0, 14]], (x, y) => (y === 0 || x === 0 ? c.latC : c.lat));
  a.linha(3, 9, 9, 3, c.lat);
  a.linha(4, 9, 9, 4, c.latE);
  a.linha(3, 3, 11, 3, c.latE);
  a.linha(3, 4, 3, 11, c.latE);
  for (const [x, y] of [[1, 1], [10, 1], [1, 10]]) a.pinta(x, y, c.rebite);
  a.contorno('#2e2210');
  return a;
}

/** Colinas com árvores, que se repetem lado a lado sem emenda (período = largura). */
function colinas() {
  const L = 200;
  const a = new Arte(L, 30);
  for (let x = 0; x < L; x++) {
    const f = (k, fase) => Math.sin((2 * Math.PI * k * x) / L + fase);
    const h = Math.round(16 + 4 * f(2, 0.3) + 2.5 * f(5, 1.7) + 1.2 * f(11, 2.1));
    a.ret(x, h, x, 29, '#000000');
    if (ruido(x, 3) > 0.86) for (let i = 0; i < 4; i++) a.ret(x - i + 1, h - 4 + i, x + i - 1, h - 4 + i, '#000000');
  }
  return a;
}

function silhuetaCastelo() {
  const s = castelo(64, 48, {
    casas: [[11, 13, 33], [21, 26, 29], [37, 42, 29], [50, 52, 33]],
    torres: [
      { x0: 4, x1: 10, topo: 27, apice: 15 },
      { x0: 14, x1: 20, topo: 19, apice: 5 },
      { x0: 27, x1: 36, topo: 14, apice: 2 },
      { x0: 43, x1: 49, topo: 19, apice: 5 },
      { x0: 53, x1: 59, topo: 27, apice: 15 },
    ],
    janelas: [],
  });
  const a = new Arte(80, 56);
  for (let y = 0; y < 48; y++) for (let x = 0; x < 64; x++) if (s.ler(x, y)) a.pinta(x + 8, y, '#000000');
  a.poligono([[0, 56], [6, 47], [40, 42], [74, 47], [80, 56]], '#000000');
  return a;
}

// rodado direto (node scripts/arte/gerar.mjs) grava tudo; importado (scripts/arte/writer-os.mjs), só empresta os desenhos
if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
console.log('Gravando a arte:');
gravar(NUCLEO, 'ekfrase-logo.png', logoEkfrase.png(4));
gravar(NUCLEO, 'ekfrase-icone.png', iconeEkfrase.png(4));
const canto = cantoneira();
gravar(NUCLEO, 'canto-se.png', canto.png(4));
gravar(NUCLEO, 'canto-sd.png', canto.espelhada().png(4));
gravar(NUCLEO, 'canto-ie.png', canto.virada().png(4));
gravar(NUCLEO, 'canto-id.png', canto.espelhada().virada().png(4));
gravar(NUCLEO, 'horizonte-colinas.png', colinas().png(3));
gravar(NUCLEO, 'horizonte-castelo.png', silhuetaCastelo().png(3));
gravar(join(VK, 'src', 'img'), 'logo-vernakula.png', vernakula.png(4));
gravar(join(VK, 'public', 'icones'), 'icone-64.png', vernakula.png(1, { margem: 0 }));
gravar(join(MK, 'src', 'img'), 'logo-maker.png', maker.png(4));
gravar(join(MK, 'public'), 'icone-64.png', maker.png(1, { margem: 0 }));
const biblioteca = logoBiblioteca();
const BI = join(RAIZ, 'apps', 'biblioteca');
gravar(join(BI, 'src', 'img'), 'logo-biblioteca.png', biblioteca.png(4));
gravar(join(BI, 'public'), 'icone-64.png', biblioteca.png(1, { margem: 0 }));
const writer = logoWriter();
const WR = join(RAIZ, 'apps', 'writer');
gravar(join(WR, 'src', 'img'), 'logo-writer.png', writer.png(4));
gravar(join(WR, 'public'), 'icone-64.png', writer.png(1, { margem: 0 }));
const notas = logoNotas();
const NO = join(RAIZ, 'apps', 'notas');
gravar(join(NO, 'src', 'img'), 'logo-notas.png', notas.png(4));
gravar(join(NO, 'public'), 'icone-64.png', notas.png(1, { margem: 0 }));
for (const t of [192, 512]) {
  // Ícone de instalar no celular: precisa de fundo (o Android recorta as bordas), com folga.
  gravar(join(VK, 'public', 'icones'), `icone-${t}.png`, vernakula.png(t / 96, { fundo: V.petroleoE, lado: 96 }));
}
// Instalar no celular (DEC-P092, docs/APP-NO-CELULAR.md): todo app publicado tem o 180 (iPhone), o 192 e o 512, com o
// fundo da cor do app (a mesma do appNoCelular no vite.config.ts) e a folga que o Android recorta.
const ICONES_DO_CELULAR = [
  [WR, writer, W.noite, 96],
  [NO, notas, N.caixa, 96],
  [MK, maker, '#1f4b57', 96],
  [BI, biblioteca, B.capaE, 96],
  [join(RAIZ, 'apps', 'castelo'), iconeEkfrase, E.tinta, 64],
];
for (const [pasta, arte, fundo, lado] of ICONES_DO_CELULAR) {
  for (const t of [180, 192, 512]) gravar(join(pasta, 'public', 'icones'), `icone-${t}.png`, arte.png(t / lado, { fundo, lado }));
}

/**
 * O ícone do arquivo `.ekfr` (D2c, pedido do Alcy em 20/12/2026): a folha de papel com o canto dobrado, o castelo da marca
 * no meio (três torres, as cores do ícone) e a faixa laranja da bandeira embaixo. 32 × 32 de arte; o `.ico` do Windows
 * leva 32, 64, 128 e 256, e o Linux o PNG de 256.
 */
function iconeDoArquivo() {
  const a = new Arte(32, 32);
  const papel = (x, y) => mistura('#fbf3e2', '#e9d8b4', Math.min(1, (x - 5) / 30 + (y - 1) / 60));
  const DOBRA = 7;
  a.poligono(
    [
      [5, 1],
      [27 - DOBRA, 1],
      [27, 1 + DOBRA],
      [27, 31],
      [5, 31],
    ],
    papel,
  );
  // o canto dobrado: o verso do papel, mais escuro, com a sombra embaixo
  a.poligono(
    [
      [27 - DOBRA, 1],
      [27 - DOBRA, 1 + DOBRA],
      [27, 1 + DOBRA],
    ],
    '#d6bf92',
  );
  a.linha(27 - DOBRA + 1, 2 + DOBRA, 26, 2 + DOBRA, '#e0cca4');
  // a faixa da bandeira embaixo
  a.ret(5, 25, 26, 28, (x) => (x > 22 ? '#c4592c' : E.bandeiraL));
  // o castelo: três torres, com folga de 1 em volta para o contorno
  const c = castelo(20, 17, {
    simples: true,
    casas: [],
    torres: [
      { x0: 1, x1: 4, topo: 8, apice: 4 },
      { x0: 7, x1: 12, topo: 4, apice: 0 },
      { x0: 15, x1: 18, topo: 8, apice: 4, roof: [E.ardosia, E.ardosiaS] },
    ],
    janelas: [
      [9, 7], [10, 7], [9, 10], [10, 10], [2, 10], [16, 10],
    ],
  });
  a.colar(c, 6, 6);
  a.contorno(E.tinta);
  return a;
}
const arquivo = iconeDoArquivo();
const MOTOR_BUILD = join(RAIZ, 'sistema', 'motor', 'build');
gravar(MOTOR_BUILD, 'ekfr.ico', arquivo.ico([1, 2, 4, 8]));
gravar(MOTOR_BUILD, 'ekfr.png', arquivo.png(8));

// D4 (pedido do Alcy em 23/12/2026): um atalho para cada app no Ekfrase Desktop, com o ícone do app (o mesmo desenho e o
// mesmo fundo do ícone do celular). O `.ico` vai no atalho e na barra de tarefas do Windows; o PNG de 256, na janela e no
// `.desktop` do Linux. O instalador os leva em `resources/icones` (o `extraResources` do electron-builder.yml).
const ICONES_DOS_ATALHOS = { writer: [writer, W.noite, 96], notas: [notas, N.caixa, 96], maker: [maker, '#1f4b57', 96], biblioteca: [biblioteca, B.capaE, 96] };
for (const [id, [arte, fundo, lado]] of Object.entries(ICONES_DOS_ATALHOS)) {
  gravar(join(MOTOR_BUILD, 'icones'), `${id}.ico`, arte.ico([32, 48, 64, 96, 128, 256].map((t) => t / lado), { fundo, lado }));
  gravar(join(MOTOR_BUILD, 'icones'), `${id}.png`, arte.png(256 / lado, { fundo, lado }));
}

// D4: o instalador com a cara do Ekfrase (o NSIS assistido): a faixa da esquerda das páginas de boas-vindas e do fim
// (164 × 314, BMP), a do desinstalador (de noite), o cabeçalho das outras páginas (150 × 57) e o ícone dos dois.
const instalador = faixaDoInstalador(false);
gravar(MOTOR_BUILD, 'installerSidebar.bmp', instalador.bmp(2, E.tinta));
gravar(MOTOR_BUILD, 'uninstallerSidebar.bmp', faixaDoInstalador(true).bmp(2, E.tinta));
gravar(MOTOR_BUILD, 'installerHeader.bmp', cabecalhoDoInstalador().bmp(1, '#ffffff'));
const iconeDoInstalador = iconeEkfrase.ico([1, 1.5, 2, 4, 8], { fundo: E.tinta, lado: 32 });
gravar(MOTOR_BUILD, 'installerIcon.ico', iconeDoInstalador);
gravar(MOTOR_BUILD, 'uninstallerIcon.ico', iconeDoInstalador);
}

/**
 * A faixa da esquerda do instalador (D4): 82 × 157 de arte (2 px de tela cada, 164 × 314). O castelo da logo no alto de
 * uma colina, a estrada de terra que sobe até o portão e o céu do fim da tarde (o desinstalador: de noite, com a lua).
 * Luz do alto à esquerda, como toda a arte do Ekfrase.
 */
export function faixaDoInstalador(noite) {
  const L = 82;
  const A = 157;
  const a = new Arte(L, A);
  const HORIZONTE = 104;
  // o céu em faixas, com o pontilhado de Bayer na passagem de uma para a outra (pixel art, sem degradê liso)
  const ceu = noite ? ['#0f1a28', '#16263a', '#1f3550', '#2c4766', '#3b5a78'] : ['#1f3347', '#36506a', '#6f7f93', '#c99a7f', '#f2b880'];
  const bayer = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
  const corDoCeu = (x, y) => {
    const t = (Math.min(y, HORIZONTE) / HORIZONTE) * (ceu.length - 1);
    const i = Math.min(ceu.length - 2, Math.floor(t));
    return (t - i) * 16 > bayer[(y % 4) * 4 + (x % 4)] ? ceu[i + 1] : ceu[i];
  };
  a.ret(0, 0, L - 1, HORIZONTE, corDoCeu);
  // as estrelas (mais de noite) e o astro: o sol baixo atrás das colinas, ou a lua crescente no alto
  for (let y = 2; y < (noite ? 70 : 34); y++)
    for (let x = 1; x < L - 1; x++) if (ruido(x, y, 31) > (noite ? 0.985 : 0.993)) a.pinta(x, y, noite && ruido(x, y, 5) > 0.5 ? '#fff4d6' : '#d8e2ef');
  if (noite) {
    a.circulo(63, 22, 6.5, '#f4ecd4');
    a.circulo(60, 22, 2, '#e2d6b6');
    a.circulo(66.5, 19.5, 5.5, corDoCeu);
  }
  // as serras ao longe, azuladas
  for (let x = 0; x < L; x++) {
    const h = Math.round(HORIZONTE - 10 + 4 * Math.sin(x / 9 + 1.3) + 2 * Math.sin(x / 4.1));
    a.ret(x, h, x, A - 1, noite ? '#22364c' : '#5f6f80');
  }
  // a colina do castelo e o campo em volta
  const grama = noite ? ['#26402f', '#1c3125', '#142419'] : ['#6c9a5c', '#4f7d55', '#335c45'];
  for (let x = 0; x < L; x++) {
    const topo = Math.round(HORIZONTE - 2 + 0.012 * (x - 41) * (x - 41));
    for (let y = topo; y < A; y++) {
      const fundo = (y - topo) / (A - topo);
      const c = fundo < 0.25 ? grama[0] : fundo < 0.6 ? grama[1] : grama[2];
      a.pinta(x, y, ruido(x, y, 3) > 0.9 ? grama[Math.min(2, (fundo < 0.6 ? 1 : 2))] : c);
    }
  }
  // a estrada de terra, larga embaixo e estreita no portão (a perspectiva), com as pedrinhas
  const terra = noite ? ['#6d5a40', '#54442f'] : ['#d8b47a', '#b98f58'];
  const PORTA = 112;
  for (let y = PORTA; y < A; y++) {
    const t = (y - PORTA) / (A - PORTA);
    const meio = 41 + Math.round(6 * Math.sin(t * 2.4) * t);
    const meia = 2 + Math.round(t * t * 22);
    for (let x = meio - meia; x <= meio + meia; x++) a.pinta(x, y, x > meio + meia * 0.4 ? terra[1] : terra[0]);
    if (ruido(meio, y, 9) > 0.7) a.pinta(meio - meia + Math.floor(ruido(y, meio) * meia * 2), y, terra[1]);
  }
  // moitas e flores no campo (as cores da bandeira do Ekfrase)
  for (let y = PORTA + 8; y < A - 2; y++)
    for (let x = 1; x < L - 1; x++) {
      if (a.ler(x, y) === terra[0] || a.ler(x, y) === terra[1]) continue;
      const r = ruido(x, y, 17);
      if (r > 0.985) a.pinta(x, y, noite ? '#9fb3c8' : E.bandeiraL);
      else if (r > 0.975) a.pinta(x, y, noite ? '#7d8fa3' : '#f4dcaa');
    }
  // o castelo da logo, de pé sobre a colina
  a.colar(logoEkfrase, 9, PORTA - 46);
  if (noite) {
    // de noite, as janelas acesas
    for (let y = PORTA - 46; y < PORTA; y++) for (let x = 9; x < 73; x++) if (a.ler(x, y) === E.janela) a.pinta(x, y, '#f2c972');
  }
  return a;
}

/** O cabeçalho das páginas do meio do instalador (D4): 150 × 57, o castelo da logo à direita, no fundo branco do NSIS. */
export function cabecalhoDoInstalador() {
  const a = new Arte(150, 57);
  a.colar(logoEkfrase, 150 - 64 - 8, 5);
  return a;
}
