// SPDX-License-Identifier: MPL-2.0

/**
 * A ENTRADA (a imagem do alto de ekfrase.com; PI-1, 02/12/2026), toda por código (DEC-P007): o PORTÃO NOVO da muralha
 * dos terrenos (o `portal` de `muralha.ts`, com as peças de `castelo-fora.ts`) visto de frente por quem chega pela
 * estrada, comparado lado a lado com `portao-e-muralha.png` (só referência, fora do Git). Luz de cima à esquerda.
 * - A muralha de arenito com as ameias de ponta a ponta (a face e os merlões são os de `chao.ts`, com as mesmas pedras
 *   em volta do portão), as torres dos cantos (`torreao`), os estandartes, as lanternas, a hera e as moitas ao pé.
 * - O portão ABERTO: a grade erguida, as duas folhas de madeira abertas para dentro e, pelo arco, a passagem (vista com
 *   um ponto de fuga na altura dos olhos de quem chega) e, no fim dela, a praça com a fonte, cuja água anda.
 * - Por cima da muralha, as copas do jardim e, ao longe, o castelo da logo (`casteloFora` em meio tamanho, na bruma);
 *   atrás, as serras e o céu; na frente, a estrada de terra com as pedrinhas, a grama, as moitas e as árvores.
 * - Dia = tema claro (o sol, nuvens que andam, passarinhos); noite = tema escuro (estrelas que piscam, a lua, de vez em
 *   quando uma estrela cadente, as lanternas e as janelas acesas, vaga-lumes).
 *
 * O quadro tem `ENTRADA_A` pixels de arte de altura e a largura que a tela pede, com o meio do portão no meio: no
 * celular cabe o portão inteiro, em tela larga a muralha inteira (`escalaDaEntrada`: 2 ou 3 px de tela por pixel de
 * arte). O que fica parado é desenhado uma vez, em duas camadas (`fundo` e `frente`, transparentes onde se vê o que está
 * atrás); a cada quadro, só o céu, a água da fonte e as luzes (`ligarEntrada`, que para com a página escondida ou o
 * quadro fora da tela; com `prefers-reduced-motion`, um quadro parado).
 */
import { C, tonDe } from './cores';
import { T, blocoDaFace, flor, pedrinha, tufo } from './chao';
import { MADEIRA, casteloFora, estandarte, hera, lanterna, moita } from './castelo-fora';
import { desenharChamas, type Chama } from './fogo';
import { FOLHAGEM, cipreste } from './jardim';
import type { Objeto, TipoObjeto } from './mundo';
import { portal, torreao } from './muralha';
import { arvore, pinheiro, placa, type Pincel } from './objetos';
import { AGUA, ARENITO } from './praca';
import { Buf, h, luz, manchas, mistura, noturna, rgb, ruido, type RGB } from './pixels';

/** A altura do quadro, em pixels de arte (a largura muda com a tela). */
export const ENTRADA_A = 208;

/** O chão da muralha e do portão (a fileira de baixo da face é `G - 1`). */
const G = 158;
/** A face da muralha (3 ladrilhos, como a do sul nos terrenos). */
const FACE = 48;
/** Do meio do portão ao meio de cada torre do canto. */
const MURO = 236;
/** O x do meio do portão nos terrenos (`portal` em (27, sul), 11 de largura): as pedras da face são as de lá. */
const EIXO_JOGO = 520;
/** A fileira do chão da muralha do sul nos terrenos ((sul + 4) × 16). */
const CHAO_JOGO = 656;
/** O arco do portão (`PORTAO` em `muralha.ts`): o raio do vão e onde ele começa a curvar. */
const RAIO = 24;
const MOLA = 34;
/** A passagem: a altura dos olhos de quem chega (o ponto de fuga), o quanto a distância encolhe e o comprimento. */
const OLHO = 30;
const PROF = 100;
const FUNDO = 54;
const escalaEm = (d: number) => 1 / (1 + d / PROF);
const S_FUNDO = escalaEm(FUNDO);
/** As folhas da porta: o quanto estão abertas (radianos a partir de fechadas) e onde ficam as dobradiças. */
const GIRO = (76 * Math.PI) / 180;
const DOBRADICA = 1;

const cores = (...hex: string[]): RGB[] => hex.map(rgb);
const SERRA_LONGE = cores('#8ea6bf', '#a3b7cb', '#bccbd9');
const SERRA_PERTO = cores('#5f7f86', '#6f8f8e', '#82a097');
const NEVE = rgb('#eef3f6');
const NUVEM_DIA = cores('#9db2c9', '#bccddf', '#dde8f2', '#ffffff');
const NUVEM_NOITE = cores('#121a33', '#19223f', '#212c4c', '#2b3759');
const AVE = rgb('#2f3040');
const SEBE = C.sebe;
/** A terra batida da estrada, mais quente que a dos terrenos (a referência: #c99a5a, #a8743c). */
const ESTRADA = cores('#6a4220', '#8c5a2c', '#ad7640', '#c69156', '#d9aa6c', '#e8c48a');
/** A grama da frente: mais viva e com mais contraste que a do pátio (a referência). */
const GRAMA = cores('#2c561c', '#3d6c22', '#50842a', '#649c32', '#7eb43c', '#9cc850');
const FLORES_DA_FRENTE = cores('#f4f1e4', '#f2d04a', '#d8402a', '#a77fd6', '#e98fb0', '#f07a3a');
/** Rampas complementares às de `FOLHAGEM` para dar variedade de espécies entre as copas do primeiro plano (D3). */
const COPA_BOSQUE = cores('#0d1f13', '#16311d', '#214627', '#2f5f33', '#417940', '#59954e', '#77b260', '#9fd078');
const COPA_OLIVA = cores('#18260b', '#263a11', '#375119', '#4c6b22', '#65872c', '#82a338', '#a2bf4a', '#c4da68');
const RAMPAS_DE_COPA: readonly (readonly RGB[])[] = [FOLHAGEM, COPA_BOSQUE, COPA_OLIVA, FOLHAGEM];
/** Paletas de flores por espécie: cada moita florida do primeiro plano leva uma só espécie (como nos canteiros). */
const ESPECIES_DE_FLOR: readonly (readonly [RGB, RGB])[] = [
  [rgb('#d8402a'), rgb('#f4f1e4')], // roseira vermelha com toque branco
  [rgb('#f4f1e4'), rgb('#f2d04a')], // flores brancas do campo com miolo amarelo
  [rgb('#a77fd6'), rgb('#e6d4fa')], // lavanda silvestre
  [rgb('#f2d04a'), rgb('#f07a3a')], // botões dourados
];

// ---------------------------------------------------------------------------------------------------------------
// Ferramentas
// ---------------------------------------------------------------------------------------------------------------

/** Cola um desenho pronto em outro `Buf` (copia os bytes: a cor já passou pela noite ao ser pintada). */
function colar(dst: Buf, src: Buf, x0: number, y0: number): void {
  x0 = Math.round(x0);
  y0 = Math.round(y0);
  const d = dst.d;
  const s = src.d;
  for (let y = 0; y < src.hgt; y++) {
    const Y = y0 + y;
    if (Y < 0 || Y >= dst.hgt) continue;
    for (let x = 0; x < src.w; x++) {
      const X = x0 + x;
      if (X < 0 || X >= dst.w) continue;
      const i = (y * src.w + x) * 4;
      const a = s[i + 3]!;
      if (!a) continue;
      const j = (Y * dst.w + X) * 4;
      if (a === 255 || d[j + 3] === 0) {
        d[j] = s[i]!;
        d[j + 1] = s[i + 1]!;
        d[j + 2] = s[i + 2]!;
        d[j + 3] = Math.max(a, d[j + 3]!);
        continue;
      }
      const f = a / 255;
      d[j] = d[j]! + (s[i]! - d[j]!) * f;
      d[j + 1] = d[j + 1]! + (s[i + 1]! - d[j + 1]!) * f;
      d[j + 2] = d[j + 2]! + (s[i + 2]! - d[j + 2]!) * f;
    }
  }
}

/** Um pincel só para pegar os desenhos das peças do jogo (o chão dele não é usado). */
function pincel(noite: boolean): Pincel {
  return { chao: new Buf(1, 1, noite, 1), noite, luar: 1, sprites: [] };
}

function objeto(tipo: TipoObjeto, x: number, y: number, w: number, hh: number, id: string = tipo): Objeto {
  return { id, tipo, x, y, w, h: hh };
}

/** Cola os desenhos do pincel, de trás para a frente (pela linha do pé), deslocados de (dx, dy). */
function colarTodos(dst: Buf, p: Pincel, dx = 0, dy = 0): void {
  for (const s of [...p.sprites].sort((a, b) => a.base - b.base)) colar(dst, s.buf, s.x + dx, s.y + dy);
}

/** Metade do tamanho (média de 2 × 2, a borda nítida), com a bruma da distância por cima. */
function aoLonge(src: Buf, bruma: RGB, forca: number): Buf {
  const w = Math.ceil(src.w / 2);
  const hh = Math.ceil(src.hgt / 2);
  const b = new Buf(w, hh, src.noite, 1);
  const s = src.d;
  for (let y = 0; y < hh; y++) {
    for (let x = 0; x < w; x++) {
      let r = 0;
      let g = 0;
      let bl = 0;
      let a = 0;
      for (let k = 0; k < 4; k++) {
        const X = x * 2 + (k & 1);
        const Y = y * 2 + (k >> 1);
        if (X >= src.w || Y >= src.hgt) continue;
        const i = (Y * src.w + X) * 4;
        const al = s[i + 3]!;
        r += s[i]! * al;
        g += s[i + 1]! * al;
        bl += s[i + 2]! * al;
        a += al;
      }
      if (a < 2 * 255) continue;
      const c = mistura([r / a, g / a, bl / a], bruma, forca);
      const j = (y * w + x) * 4;
      b.d[j] = c[0];
      b.d[j + 1] = c[1];
      b.d[j + 2] = c[2];
      b.d[j + 3] = 255;
    }
  }
  return b;
}

/** A cor de céu de cada altura (de dia: azul no alto, claro na linha das serras; de noite: o azul-noite). */
function corDoCeu(y: number, noite: boolean): RGB {
  const t = Math.min(1, Math.max(0, y / (G - 40)));
  if (noite) return mistura(rgb('#060b1f'), rgb('#1d2a55'), t * t * 0.9 + t * 0.1);
  return t < 0.55 ? mistura(rgb('#5d9cd4'), rgb('#93c3e6'), t / 0.55) : mistura(rgb('#93c3e6'), rgb('#e2efe9'), (t - 0.55) / 0.45);
}

// ---------------------------------------------------------------------------------------------------------------
// O fundo: as serras, o castelo da logo, as copas do jardim e a praça vista pelo arco
// ---------------------------------------------------------------------------------------------------------------

/** As serras ao longe (azuladas, com neve nos picos) e as de perto, mais verdes. */
function serras(b: Buf, CX: number): void {
  for (let x = 0; x < b.w; x++) {
    const X = x - CX + 4096;
    const longe = 64 + Math.round(ruido(X, 0, 74, 21) * 30 + ruido(X, 0, 17, 22) * 8);
    const perto = 92 + Math.round(ruido(X, 0, 52, 23) * 16 + ruido(X, 0, 12, 24) * 4);
    // a encosta da esquerda pega luz (o declive pelo ruído)
    const naLuz = ruido(X + 3, 0, 74, 21) * 30 < ruido(X, 0, 74, 21) * 30 - 0.4;
    for (let y = longe; y < G; y++) {
      const fundo = y - longe;
      let c = tonDe(SERRA_LONGE, 1.6 - fundo / 18 + (ruido(X, y, 9, 25) - 0.5) * 0.8);
      if (naLuz) c = luz(c, 0.12);
      if (fundo < 3 && longe < 74) c = NEVE;
      else if (fundo < 6 && longe < 70 && h(X, y, 26) > 0.4) c = mistura(NEVE, c, 0.4);
      b.px(x, y, c);
    }
    for (let y = perto; y < G; y++) b.px(x, y, tonDe(SERRA_PERTO, 2 - (y - perto) / 9 + (ruido(X, y, 7, 27) - 0.5) * 0.9));
  }
}

/** O castelo ao longe já desenhado, de dia e de noite (não muda com a largura: ~45 ms para desenhar). */
const castelosProntos = new Map<boolean, { buf: Buf; meio: number; chao: number }>();

/** O castelo da logo ao longe: o desenho dos terrenos (`casteloFora`) em meio tamanho, na bruma, atrás do portão. */
function casteloAoLonge(b: Buf, CX: number, noite: boolean): void {
  const pronto = castelosProntos.get(noite) ?? desenharCasteloAoLonge(noite);
  if (!pronto) return;
  castelosProntos.set(noite, pronto);
  colar(b, pronto.buf, CX - Math.round(pronto.meio / 2), G - 24 - Math.round(pronto.chao / 2));
}

function desenharCasteloAoLonge(noite: boolean): { buf: Buf; meio: number; chao: number } | null {
  const p = pincel(noite);
  // na fileira 6, o desenho cabe inteiro (as bandeirolas sobem até a fileira 2 do desenho)
  casteloFora(p, objeto('castelo', 0, 6, 25, 12));
  const s = p.sprites[0];
  if (!s) return null;
  const pe = (6 + 12) * T;
  // o meio da fachada e o chão dela, no desenho
  return { buf: aoLonge(s.buf, noite ? noturna(rgb('#7088b8')) : rgb('#c3d6e6'), noite ? 0.24 : 0.36), meio: 200 - s.x, chao: pe - s.y };
}

/** As copas do jardim que aparecem por cima da muralha: ciprestes, árvores redondas e pinheiros, de ponta a ponta. */
function copasDoJardim(b: Buf, CX: number, noite: boolean): void {
  const p = pincel(noite);
  for (let dx = -MURO - 6, k = 0; dx <= MURO + 6; k++) {
    const r = h(k, 1, 300);
    const pe = G - 12 - Math.floor(h(k, 2, 300) * 14);
    const x = CX + dx;
    if (x < -30 || x > b.w + 30) {
      dx += 13 + Math.floor(h(k, 6, 300) * 10);
      continue; // fora do quadro
    }
    if (r < 0.45) cipreste(p, objeto('cipreste', (x - 8) / T, (pe - T + 1) / T, 1, 1, h(k, 3, 300) < 0.7 ? 'cipreste-alto' : 'cipreste'));
    else if (r < 0.88) arvore(p, x, pe, 14 + Math.floor(h(k, 4, 300) * 7), 300 + k);
    else pinheiro(p, x, pe, 50 + Math.floor(h(k, 5, 300) * 16), 300 + k);
    dx += 13 + Math.floor(h(k, 6, 300) * 10);
  }
  colarTodos(b, p);
}

/** As medidas da fonte da praça vista pelo arco (pixels de arte acima do chão `G`, a partir do eixo). */
const FONTE = { pe: 14, borda: 18, bacia: 25, pequena: 29, jato: 36, meia: 10 } as const;

/** O que a água da fonte precisa para andar (em pixels da cena). */
interface AguaDaFonte {
  cortinas: [number, number, number, number][];
  quedas: [number, number][];
  jato: [number, number, number];
  brilhos: [number, number][];
}

/**
 * A praça do pátio central, vista pelo arco do portão (só aparece pela abertura do fim da passagem): o calçamento em
 * anéis em volta da fonte, os dois lampiões, a sebe com flores, os ciprestes e as árvores do jardim atrás; e a fonte
 * como o chafariz de `praca.ts`, em ponto pequeno (a bacia octogonal de arenito com as pilastras e os painéis, a água,
 * o pé, a bacia grande, a pequena, o pináculo e o jato).
 */
function praca(b: Buf, CX: number, noite: boolean): AguaDaFonte {
  const A = ARENITO;
  const Y = (a: number) => G - a; // a fileira da altura a (a = 1: a de baixo)
  const L = 19;
  // 1. o chão da praça (os anéis de pedra em volta da fonte) e o fundo: a sebe e as árvores do jardim
  for (let a = 1; a <= 50; a++) {
    for (let x = -L; x < L; x++) {
      const dx = x + 0.5;
      let c: RGB;
      if (a <= 19) {
        const anel = Math.hypot(dx, (a - 17) * 4.4);
        const i = Math.floor(anel / 3.2);
        const ang = Math.atan2((a - 17) * 4.4, dx);
        const junta = anel - i * 3.2 < 0.9 || Math.abs(Math.sin(ang * (6 + i * 2))) < 0.12;
        c = junta ? A[1]! : tonDe(A, 3.3 - (19 - a) * 0.03 + (h(i, Math.floor(ang * 5), 310) - 0.5) * 0.9 - (dx > 0 ? 0.25 : 0));
      } else if (a <= 22) {
        // a sebe baixa com flores
        c = tonDe(SEBE, 2.7 - (a - 20) * 0.4 + (ruido(x + 40, a, 2, 311) - 0.5) * 1.4);
        if (a >= 21 && h(x, a, 312) > 0.78) c = C.flores[Math.floor(h(x, a, 313) * C.flores.length)]!;
      } else {
        // a massa das copas do jardim, em tufos com luz em cima à esquerda
        const tf = ruido(x + 60, a * 1.2, 3.2, 314);
        let v = 2.2 + (tf - 0.5) * 3.2 + (a - 36) * 0.03 - dx * 0.02;
        if (h(x, a, 315) > 0.9) v += 1;
        c = tonDe(C.folha[(Math.abs(x) >> 3) % 2 ? 0 : 1]!, v);
      }
      b.px(CX + x, Y(a), c);
    }
  }
  // os dois ciprestes do fundo, dos lados
  for (const lado of [-1, 1]) {
    const cx = CX + lado * 11;
    for (let a = 21; a <= 44; a++) {
      const t = (44 - a) / 23;
      const meia = 4 * Math.pow(t, 0.7) + 0.4;
      for (let x = Math.floor(cx - meia); x < Math.ceil(cx + meia); x++) {
        const u = (x + 0.5 - cx) / meia;
        b.px(x, Y(a), tonDe(C.pinho, 2.8 - u * 1.4 - (((44 - a) % 4) / 4) * 0.8 + (h(x, a, 316) - 0.5)));
      }
    }
  }
  // 2. os lampiões da praça (acesos de dia também, como o `lampiao`)
  for (const lado of [-1, 1]) {
    const x = CX + lado * 14;
    for (let a = 13; a <= 24; a++) b.px(x, Y(a), C.ferro[a < 15 ? 0 : 1]!);
    b.ret(x - 1, Y(14), 3, 1, C.ferro[0]!);
    b.ret(x - 1, Y(28), 3, 1, C.ferro[0]!);
    b.ret(x - 1, Y(27), 3, 3, rgb('#ffd879'), 1, true);
    b.px(x, Y(26), rgb('#fff4c0'), 1, true);
    b.px(x, Y(29), C.ferro[2]!);
    b.brilho(x + 0.5, Y(26), noite ? 15 : 8, C.luzQuente, noite ? 0.55 : 0.18, true);
  }
  b.sombra(CX + 3, Y(FONTE.pe) + 1, FONTE.meia + 3, 2.2, 0.35);
  // 3. a fonte: a face da bacia (as três faces da frente, com as pilastras e os painéis; as dos lados fogem um pouco)
  const M = FONTE.meia;
  const sobeEm = (ad: number) => (ad > 3.5 ? (ad - 3.5) * 0.22 : 0);
  for (let x = -M; x < M; x++) {
    const dx = x + 0.5;
    const ad = Math.abs(dx);
    const sobe = sobeEm(ad);
    const pe = Math.round(FONTE.pe + sobe);
    const topo = Math.round(FONTE.borda - 1 + sobe);
    const face = dx < -3.5 ? 4.3 : dx > 3.5 ? 2.6 : 3.5;
    const pilastra = Math.abs(ad - 3.5) < 0.6 || ad > M - 1;
    for (let a = pe; a <= topo; a++) {
      let v = face + (h(x, a, 320) - 0.5) * 0.4;
      if (pilastra) v += 0.7;
      else if (a > pe && a < topo) v -= 0.7; // o painel rebaixado
      if (a === topo) v += 1.1;
      if (a === pe) v -= 0.9;
      b.px(CX + x, Y(a), tonDe(A, v));
    }
  }
  // o alto da borda (a beira da frente, a água e a beira do fundo) e os cubos dos cantos
  for (let x = -M + 1; x < M - 1; x++) {
    const sobe = sobeEm(Math.abs(x + 0.5));
    const a0 = Math.round(FONTE.borda + sobe);
    b.px(CX + x, Y(a0), tonDe(A, 5.4 - (x >= 0 ? 0.6 : 0)));
    const fundo = Math.round(FONTE.borda + 3 - sobe * 0.5);
    for (let a = a0 + 1; a < fundo; a++) b.px(CX + x, Y(a), tonDe(AGUA, 4.2 + (a - a0) * 0.6 + (h(x, a, 321) > 0.86 ? 1.6 : 0)));
    b.px(CX + x, Y(Math.max(a0 + 1, fundo)), tonDe(A, 3.8));
  }
  for (const x of [-M, -4, 3, M - 2]) {
    const a = Math.round(FONTE.borda + sobeEm(Math.abs(x + 1))) + 1;
    b.ret(CX + x, Y(a), 2, 1, A[6]!);
    b.ret(CX + x, Y(a - 1), 2, 1, tonDe(A, x < 0 ? 4.6 : 3.4));
  }
  // o pé, a bacia grande, a coluna, a bacia pequena e o pináculo
  const anel = (r: number, a: number, base = 4) => {
    for (let x = -Math.ceil(r); x < Math.ceil(r); x++) b.px(CX + x, Y(a), tonDe(A, base - ((x + 0.5) / r) * 1.6));
  };
  anel(2.2, FONTE.borda + 2, 4.6);
  for (let a = FONTE.borda + 3; a <= FONTE.bacia - 3; a++) anel(a < FONTE.borda + 4 ? 1.2 : 1.6, a);
  for (let a = FONTE.bacia - 2; a <= FONTE.bacia; a++) anel(3 + (a - (FONTE.bacia - 2)) * 1.4, a, a === FONTE.bacia ? 5.2 : a === FONTE.bacia - 1 ? 3.4 : 4);
  for (let x = -5; x < 5; x++) b.px(CX + x, Y(FONTE.bacia + 1), tonDe(AGUA, 5 + (h(x, 1, 322) > 0.7 ? 1.5 : 0)));
  b.px(CX - 6, Y(FONTE.bacia + 1), A[5]!);
  b.px(CX + 5, Y(FONTE.bacia + 1), A[3]!);
  for (let a = FONTE.bacia + 2; a <= FONTE.pequena - 2; a++) anel(1, a, 4.2);
  anel(2, FONTE.pequena - 1, 3.8);
  anel(3, FONTE.pequena, 5);
  for (let x = -2; x < 2; x++) b.px(CX + x, Y(FONTE.pequena + 1), tonDe(AGUA, 5.6));
  anel(1, FONTE.pequena + 2, 4.6);
  b.px(CX, Y(FONTE.pequena + 3), A[6]!);
  // a água parada: as cortinas (meio transparentes) e o jato; a que anda é `aguaDaFonte`
  const agua: AguaDaFonte = { cortinas: [], quedas: [], jato: [CX, Y(FONTE.pequena + 4), Y(FONTE.jato)], brilhos: [] };
  const cair = (x: number, a0: number, a1: number, sai: number) => {
    agua.cortinas.push([CX + x, Y(a0), Y(a1), sai]);
    for (let a = a0; a >= a1; a--) {
      const k = (a0 - a) / Math.max(1, a0 - a1);
      b.px(CX + x + Math.round(sai * Math.sqrt(k)), Y(a), AGUA[7]!, 0.55);
    }
  };
  for (const x of [-5, -3, 2, 4]) {
    cair(x, FONTE.bacia, FONTE.borda + 2, Math.sign(x + 0.5));
    agua.quedas.push([CX + x + Math.sign(x + 0.5), Y(FONTE.borda + 2)]);
  }
  for (const x of [-2, 1]) cair(x, FONTE.pequena, FONTE.bacia + 1, Math.sign(x + 0.5));
  for (let a = FONTE.pequena + 4; a <= FONTE.jato; a++) b.px(CX, Y(a), AGUA[7]!, 0.7);
  for (let k = 0; k < 8; k++) agua.brilhos.push([CX + Math.round((h(k, 1, 323) - 0.5) * 15), Y(FONTE.borda + 1 + Math.floor(h(k, 2, 323) * 2))]);
  return agua;
}

/** A água da fonte andando (como a do chafariz de `praca.ts`, em ponto pequeno): as gotas, os respingos e o jato. */
function aguaDaFonte(agua: AguaDaFonte, noite: boolean): (c: CanvasRenderingContext2D, t: number) => void {
  const css = (c: RGB) => `rgb(${c[0] | 0},${c[1] | 0},${c[2] | 0})`;
  const branca = css(noite ? [180, 204, 240] : [255, 255, 255]);
  const clara = css(noite ? [120, 150, 205] : AGUA[6]!);
  return (c, t) => {
    // as cortinas: dois pulsos descendo e o brilho que corre
    for (const [i, [x, y0, y1, sai]] of agua.cortinas.entries()) {
      const alto = Math.max(1, y1 - y0);
      for (let g = 0; g < 2; g++) {
        const f = (t * 1.6 + g / 2 + i * 0.37) % 1;
        c.fillStyle = branca;
        c.globalAlpha = 0.95;
        c.fillRect(x + Math.round(sai * Math.sqrt(f)), Math.round(y0 + f * alto), 1, 1);
      }
    }
    // onde cai: o respingo e o anel que abre
    c.fillStyle = clara;
    for (const [i, [x, y]] of agua.quedas.entries()) {
      const f = (t * 1.1 + i * 0.31) % 1;
      c.globalAlpha = (1 - f) * 0.9;
      const r = Math.round(1 + f * 2.5);
      c.fillRect(x - r, y, 1, 1);
      c.fillRect(x + r, y, 1, 1);
      c.fillStyle = branca;
      const g = (t * 2.3 + i * 0.47) % 1;
      c.globalAlpha = 1 - g;
      c.fillRect(x + (i % 2 ? 1 : -1), Math.round(y - 3 * g * (1 - g) * 4), 1, 1);
      c.fillStyle = clara;
    }
    // o jato: os pulsos subindo e a coroa de gotas caindo dos dois lados
    const [jx, pe, topo] = agua.jato;
    c.fillStyle = branca;
    for (let g = 0; g < 2; g++) {
      const f = (t * 1.9 + g / 2) % 1;
      c.globalAlpha = 0.95;
      c.fillRect(jx, Math.round(pe - f * (pe - topo)), 1, 1);
    }
    for (const lado of [-1, 1]) {
      for (let g = 0; g < 3; g++) {
        const f = (t * 1.2 + g / 3 + (lado > 0 ? 0.17 : 0)) % 1;
        c.fillStyle = f < 0.5 ? branca : clara;
        c.globalAlpha = 1 - f * 0.5;
        c.fillRect(Math.round(jx + lado * (1 + f * 4)), Math.round(topo - 1 * f + 6 * f * f), 1, 1);
      }
    }
    // as cintilas na água da bacia
    c.fillStyle = branca;
    for (const [k, [x, y]] of agua.brilhos.entries()) {
      const f = (t * 0.7 + k * 0.173) % 1;
      if (f > 0.25) continue;
      c.globalAlpha = 1 - f * 4;
      c.fillRect(x, y, 1, 1);
    }
    c.globalAlpha = 1;
  };
}

// ---------------------------------------------------------------------------------------------------------------
// A frente: a muralha, o chão, a passagem com as folhas abertas, o portão, as torres dos cantos e as árvores
// ---------------------------------------------------------------------------------------------------------------

/**
 * A face da muralha e as ameias, como as da muralha do sul nos terrenos (`muralha()` de `chao.ts`): a cornija, os
 * blocos, o embasamento com musgo, os escorridos da chuva; os merlões de 8 e os vãos de 5 (pelo vão se vê o que está
 * atrás: aqui fica transparente).
 */
function muralha(b: Buf, CX: number): void {
  const A = C.arenito;
  for (let x = Math.max(0, CX - MURO); x < Math.min(b.w, CX + MURO); x++) {
    const dx = x - CX;
    if (dx > -51 && dx < 52) continue; // a casa de guarda cobre
    const X = dx + EIXO_JOGO;
    for (let y = G - FACE - 12; y < G; y++) {
      const Yj = y - G + CHAO_JOGO;
      let c: RGB | null = null;
      if (y >= G - FACE) {
        const yF = y - (G - FACE);
        const pe = FACE - yF;
        if (yF === 0) c = A[5]!;
        else if (yF === 1) c = A[4]!;
        else if (yF === 2) c = A[1]!;
        else if (pe <= 4) {
          c = pe === 4 ? A[4]! : tonDe(A, 2.5 - (4 - pe) * 0.35 + (h(X >> 3, 1, 67) - 0.5) * 0.6);
          if (pe < 4 && manchas(X, Yj, 8, 68) > 0.68) c = mistura(c, C.musgo[0]!, 0.5);
        } else {
          c = blocoDaFace(X, yF - 3, 3.95 - (yF / FACE) * 1.2);
          if (pe < 10 && manchas(X, Yj, 7, 61) > 0.72) c = mistura(c, C.musgo[1]!, 0.5);
          if (ruido(X, 0, 3, 69) > 0.8 && yF < FACE * 0.55) c = mistura(c, A[1]!, 0.22);
        }
      } else {
        const k = (X + 3) % 13;
        const merlao = k < 8;
        const d = G - FACE - 1 - y;
        if (merlao && d < 8) c = k === 0 ? A[5]! : k === 7 ? A[1]! : k === 6 ? A[3]! : blocoDaFace(X, 6 - d + 1, 4.3);
        else if (merlao && d < 10) c = d === 9 ? A[6]! : A[5]!;
        else if (merlao && d === 10) c = A[1]!;
        else if (!merlao && d < 2) c = d === 1 ? A[5]! : A[3]!;
        else if (!merlao && d === 2) c = A[1]!;
      }
      if (c) b.px(x, y, c);
    }
  }
}

/** Os estandartes, as lanternas e a hera da face da muralha (como `enfeitarMuralha`), longe do portão. */
function enfeitar(b: Buf, CX: number): Chama[] {
  const luzes: Chama[] = [];
  const topo = G - FACE;
  const ocupados: number[] = [];
  for (const dx of [-196, -118, 118, 196]) {
    estandarte(b, CX + dx - 5, topo + 4, 10, 30);
    ocupados.push(dx);
  }
  for (const dx of [-157, 157]) {
    lanterna(b, CX + dx, topo + 3, dx < 0 ? -1 : 1);
    luzes.push({ x: CX + dx, y: topo + 15, tipo: 'luz', w: 0, hh: 0, fase: h(dx, 1, 330), luz: b.noite ? 0.32 : 0.12, raio: 26 });
    ocupados.push(dx);
  }
  for (let dx = -MURO + 18; dx < MURO - 18; dx += T) {
    if (Math.abs(dx) < 92 || ocupados.some((o) => Math.abs(o - dx) < 12)) continue;
    const r = h(dx, 7, 720);
    const X = CX + dx + Math.floor(h(dx, 8, 721) * 10);
    if (r < 0.32) hera(b, X, topo + 3, topo + 8 + Math.floor(h(dx, 9, 722) * (FACE - 14)), 730 + dx, false);
    else if (r < 0.55) hera(b, X, G - 10 - Math.floor(h(dx, 10, 723) * (FACE - 16)), G - 1, 740 + dx, true);
  }
  return luzes;
}

/** A meia largura da estrada `dy` pixels abaixo do chão da muralha (alarga em perspectiva para quem vem). */
const meiaDaEstrada = (dy: number) =>
  dy <= 50 ? 24 + dy * 0.6 : 54 + (dy - 50) * 0.48 + Math.sin((dy - 50) * 0.045) * 2.2;

/** Uma pedra de beira de estrada com volume (luz em cima à esquerda, sombra no chão e toque de musgo). */
function pedraDaBeira(b: Buf, x: number, y: number, rx: number, ry: number, s: number): void {
  b.sombra(x + rx * 0.3, y + ry * 0.55, rx * 1.15, ry * 0.65, 0.28);
  for (let dy = -Math.ceil(ry); dy <= Math.ceil(ry); dy++) {
    for (let dx = -Math.ceil(rx); dx <= Math.ceil(rx); dx++) {
      const u = dx / rx;
      const v = dy / ry;
      const d2 = u * u + v * v;
      const rr = 0.86 + ruido(x + dx + s, y + dy, 2, s + 1) * 0.26;
      if (d2 > rr * rr) continue;
      const nz = Math.sqrt(Math.max(0, 1 - Math.min(1, d2)));
      let tom = 2.2 + (-u * 0.6 - v * 0.72 + nz * 0.45) * 2.1 + (h(x + dx, y + dy, s + 2) - 0.5) * 0.7;
      if (d2 > 0.68 * rr * rr && (u > 0.2 || v > 0.3)) tom -= 1.1;
      let cor = tonDe(C.pedra, tom);
      if (v > -0.1 && u < 0.35 && h(x + dx, y + dy, s + 3) > 0.62) cor = mistura(cor, C.musgo[1]!, 0.48);
      b.px(Math.round(x + dx), Math.round(y + dy), cor);
    }
  }
}

/** Um tufo de capim mais próximo de quem chega (lâminas que abrem em leque, claras na ponta). */
function capimPerto(b: Buf, x: number, y: number, alto: number, s: number): void {
  const laminas = 3 + ( alto >= 4 ? 2 : 0 );
  for (let i = 0; i < laminas; i++) {
    const incl = (i - (laminas - 1) / 2) * 0.75 + (h(i, s, 348) - 0.5) * 0.35;
    const hL = Math.max(2, Math.round(alto * (0.72 + h(i, s, 349) * 0.38)));
    for (let a = 0; a < hL; a++) {
      const t = a / Math.max(1, hL - 1);
      const px = Math.round(x + incl * t * 1.4);
      const py = y - a;
      b.px(px, py, tonDe(GRAMA, 1.3 + t * 3.1 - (incl > 0.3 ? 0.5 : 0)));
    }
  }
}

/** Uma florzinha de 3 × 3 no primeiro plano (pétalas iluminadas em cima à esquerda e miolo). */
function florPerto(b: Buf, x: number, y: number, cor: RGB): void {
  const clara = mistura(cor, rgb('#ffffff'), 0.38);
  const sombra = mistura(cor, C.tintaVerde, 0.35);
  b.px(x, y + 1, GRAMA[1]!);
  b.px(x - 1, y, clara);
  b.px(x, y - 1, clara);
  b.px(x + 1, y, cor);
  b.px(x, y + 1, sombra);
  b.px(x, y, rgb('#f6e47a'));
}

/**
 * O chão da frente: a grama (como a dos terrenos) e a estrada de terra que chega ao arco, alargando para quem vem
 * (as bordas irregulares, os sulcos das rodas, o meio mais claro), a soleira de pedra do portão e, em telas mais altas
 * (o Ekfrase Desktop, D3), o caminho estendido em perspectiva com seixos, pedras musgosas e tufos de capim.
 */
function chao(b: Buf, CX: number): void {
  for (let y = G; y < b.hgt; y++) {
    const dy = y - G;
    const meia = meiaDaEstrada(dy);
    const amp = 5 + Math.max(0, dy - 46) * 0.035;
    // ondulação larga das margens para a beira de grama avançar em curvas suaves sobre a terra batida
    const curvaEsq = dy > 36 ? (ruido(dy, 1, 16, 348) - 0.5) * Math.min(11, (dy - 36) * 0.11) : 0;
    const curvaDir = dy > 36 ? (ruido(dy, 2, 16, 349) - 0.5) * Math.min(11, (dy - 36) * 0.11) : 0;
    // profundidade com perspectiva: perto do portão encolhe na vertical (y * 2); mais perto de quem chega, abre
    const py = dy <= 50 ? y * 2 : (G + 50) * 2 + (dy - 50) * (2 - Math.min(1.05, (dy - 50) / 165));
    const pyG = dy <= 50 ? y * 1.6 : (G + 50) * 1.6 + (dy - 50) * (1.6 - Math.min(0.8, (dy - 50) / 170));
    const esq = -meia + curvaEsq - (ruido(dy, 1, 3 + dy * 0.015, 340) - 0.5) * amp;
    const dir = meia + curvaDir + (ruido(dy, 2, 3 + dy * 0.015, 341) - 0.5) * amp;
    for (let x = 0; x < b.w; x++) {
      const dx = x - CX;
      const X = dx + 4096;
      let c: RGB;
      if (dx > esq && dx < dir) {
        const u = dx / meia;
        let v = 2.4 + (manchas(X, py, 14, 33) - 0.5) * 1.6 + (h(X, y, 34) - 0.5) * 0.8;
        const pesoFrente = Math.min(1, Math.max(0, (dy - 36) / 34));
        if (pesoFrente > 0) v += (ruido(X * 0.6, py * 0.5, 9, 36) - 0.5) * 0.62 * pesoFrente;
        const largSulco = 0.06 + Math.min(0.085, dy * 0.00075);
        const distSulco = Math.abs(u) - 0.42;
        if (Math.abs(distSulco) < largSulco) {
          v -= 0.72 * (1 - (Math.abs(distSulco) / largSulco) * 0.35); // os sulcos das rodas
        } else if (pesoFrente > 0 && Math.abs(distSulco - largSulco * 1.2) < 0.035) {
          v += 0.28 * pesoFrente; // a borda do sulco iluminada pela esquerda
        } else if (Math.abs(u) < 0.22) {
          v += 0.35;
        }
        const dEsq = dx - esq;
        const dDir = dir - dx;
        const beira = 2 + Math.max(0, dy - 50) * 0.02;
        if (dEsq < beira || dDir < beira) v -= 0.95;
        else if (pesoFrente > 0 && (dEsq < beira * 2.1 || dDir < beira * 2.1)) v -= 0.35 * pesoFrente;
        // luz de cima à esquerda: a mata alta da esquerda projeta uma penumbra rendada suave na margem esquerda
        if (pesoFrente > 0 && dEsq < 14 * pesoFrente) v -= (1 - dEsq / (14 * pesoFrente)) * 0.38 * pesoFrente;
        if (dy < 3) v -= 0.5; // a sombra da soleira
        c = tonDe(ESTRADA, v + 0.5);
      } else {
        let v = 2.5 + (manchas(X, pyG, 34, 31) - 0.5) * 3.4 + (h(X, y, 32) - 0.5) * 1.3;
        if (ruido(X, pyG * 1.25, 5, 35) > 0.72) v -= 0.9; // as moitinhas escuras
        if (dy < 6) v -= (6 - dy) * 0.2;
        c = tonDe(GRAMA, v);
      }
      b.px(x, y, c);
    }
  }
  // a soleira do portão: as lajes que saem do arco
  for (let x = -27; x < 27; x++) {
    b.px(CX + x, G, tonDe(C.arenito, 5 - (x > 0 ? 0.5 : 0)));
    b.px(CX + x, G + 1, tonDe(C.arenito, (x + 27) % 9 === 0 ? 1.5 : 3.4));
    b.px(CX + x, G + 2, C.arenito[1]!);
  }
  // as pedrinhas da estrada, as pedras das bordas, os tufos e as flores da grama (na faixa original até ENTRADA_A)
  const fimTopo = Math.min(b.hgt, ENTRADA_A);
  for (let k = 0; k < b.w * 1.5; k++) {
    const x = Math.floor(h(k, 1, 342) * b.w);
    const y = G + 4 + Math.floor(h(k, 2, 342) * (fimTopo - G - 6));
    const dx = x - CX;
    const meia = meiaDaEstrada(y - G);
    const naEstrada = Math.abs(dx) < meia - 2;
    const r = h(k, 3, 342);
    if (naEstrada) {
      if (r < 0.16) pedrinha(b, x, y);
    } else if (Math.abs(Math.abs(dx) - meia) < 7 && r < 0.25) {
      // uma pedra maior na beira
      b.elipse(x, y, 3, 2, C.pedra[2]!);
      b.elipse(x - 0.7, y - 0.6, 2, 1.2, C.pedra[4]!);
      b.px(x + 2, y + 1, C.pedra[0]!);
    } else if (r < 0.5) tufo(b, x, y, h(k, 4, 342));
    else if (r < 0.62) flor(b, x, y, FLORES_DA_FRENTE[Math.floor(h(k, 5, 342) * FLORES_DA_FRENTE.length)]!);
    else if (r < 0.68) {
      // um tufo de florzinhas miúdas
      const cor = FLORES_DA_FRENTE[Math.floor(h(k, 6, 342) * FLORES_DA_FRENTE.length)]!;
      for (let j = 0; j < 5; j++) b.px(x + Math.floor(h(k, j, 346) * 6) - 3, y + Math.floor(h(k, j, 347) * 3) - 1, cor);
    }
  }
  // na parte estendida (Desktop, abaixo de ENTRADA_A): seixos esparsos na estrada, pedras musgosas em pequenos grupos nas
  // margens, capim mais alto e florzinhas em perspectiva
  if (b.hgt > ENTRADA_A) {
    // pedras e florzinhas ao pé da placa da estrada (como em `portao-e-muralha.png`)
    pedraDaBeira(b, CX + 50, G + 31, 3.6, 2.2, 501);
    pedraDaBeira(b, CX + 61, G + 32, 2.6, 1.7, 502);
    florPerto(b, CX + 64, G + 29, FLORES_DA_FRENTE[2]!);
    florPerto(b, CX + 48, G + 28, FLORES_DA_FRENTE[0]!);

    const altExt = b.hgt - (ENTRADA_A - 6);
    const qtd = Math.round(b.w * 1.65 * (altExt / 50));
    const itens: { y: number; fn: () => void }[] = [];
    for (let k = 0; k < qtd; k++) {
      const x = Math.floor(h(k, 1, 510) * b.w);
      const y = ENTRADA_A - 6 + Math.floor(h(k, 2, 510) * altExt);
      if (y >= b.hgt - 1) continue;
      const dy = y - G;
      const esc = 1 + Math.min(1.05, (dy - 45) / 125);
      const dx = x - CX;
      const meia = meiaDaEstrada(dy);
      const curva = dy > 36 ? (ruido(dy, dx < 0 ? 1 : 2, 16, dx < 0 ? 348 : 349) - 0.5) * Math.min(11, (dy - 36) * 0.11) : 0;
      const beiraLocal = meia + (dx < 0 ? -curva : curva);
      const distBeira = Math.abs(dx) - beiraLocal;
      const r = h(k, 3, 510);
      if (distBeira < -4) {
        if (r < 0.072) {
          itens.push({
            y,
            fn: () => {
              if (h(k, 4, 510) < 0.62) pedrinha(b, x, y);
              else {
                const rx = 1.55 * esc;
                const ry = 0.9 * esc;
                b.elipse(x + 0.4, y + 0.5, rx, ry, ESTRADA[0]!);
                b.elipse(x, y, rx, ry, mistura(C.pedra[2]!, ESTRADA[2]!, 0.38));
                b.elipse(x - rx * 0.25, y - ry * 0.25, rx * 0.55, ry * 0.55, mistura(C.pedra[4]!, ESTRADA[4]!, 0.32));
              }
            },
          });
        }
      } else if (Math.abs(distBeira) < 7 * esc && r < 0.095) {
        const rx = (2.5 + h(k, 5, 510) * 2.3) * esc;
        const ry = rx * (0.58 + h(k, 6, 510) * 0.14);
        itens.push({
          y,
          fn: () => {
            pedraDaBeira(b, x, y, rx, ry, 520 + k);
            if (h(k, 11, 510) > 0.45) pedraDaBeira(b, x + (dx < 0 ? 1 : -1) * rx * 0.95, y + 1.2, rx * 0.55, ry * 0.55, 620 + k);
          },
        });
      } else if (distBeira >= -1) {
        if (r < 0.54) {
          const alto = Math.round((2.2 + h(k, 7, 510) * 1.8) * esc);
          itens.push({ y, fn: () => capimPerto(b, x, y, alto, 530 + k) });
        } else if (r < 0.66) {
          const cor = FLORES_DA_FRENTE[Math.floor(h(k, 8, 510) * FLORES_DA_FRENTE.length)]!;
          itens.push({ y, fn: () => (esc > 1.3 && h(k, 9, 510) > 0.38 ? florPerto(b, x, y, cor) : flor(b, x, y, cor)) });
        } else if (r < 0.72) {
          const cor = FLORES_DA_FRENTE[Math.floor(h(k, 10, 510) * FLORES_DA_FRENTE.length)]!;
          itens.push({
            y,
            fn: () => {
              for (let j = 0; j < 6; j++) {
                const fx = x + Math.round((h(k, j, 511) - 0.5) * 7 * esc);
                const fy = y + Math.round((h(k, j, 512) - 0.5) * 3.5 * esc);
                b.px(fx, fy, cor);
              }
            },
          });
        }
      }
    }
    itens.sort((a, c) => a.y - c.y);
    for (const it of itens) it.fn();
  }
  // os tufos que invadem a beira da estrada
  for (let y = G + 4; y < b.hgt - 1; y += 2) {
    const dy = y - G;
    const meia = meiaDaEstrada(dy);
    for (const lado of [-1, 1]) {
      if (h(y, lado + 5, 343) > 0.38) {
        const curva = dy > 36 ? (ruido(dy, lado < 0 ? 1 : 2, 16, lado < 0 ? 348 : 349) - 0.5) * Math.min(11, (dy - 36) * 0.11) : 0;
        const beiraLocal = meia + (lado < 0 ? -curva : curva);
        const bx = CX + lado * Math.round(beiraLocal + (h(y, lado, 344) - 0.55) * (dy > 50 ? 6.5 : 4));
        if (y < ENTRADA_A) tufo(b, bx, y, h(y, lado, 345));
        else capimPerto(b, bx, y, Math.round(2.5 + Math.min(2.5, (dy - 50) / 55)), 550 + y * 3 + lado);
      }
    }
  }
}

/**
 * A passagem debaixo da casa de guarda, vista pelo arco (só o vão do arco; o fim dela fica transparente e por ele se vê
 * a praça do `fundo`): o chão de lajes (com o sol entrando de viés, de dia), as paredes de cantaria na sombra, a
 * abóbada escura e a beira clara do arco do fim. Um ponto de fuga na altura dos olhos de quem chega (`OLHO`).
 */
function passagem(b: Buf, CX: number, noite: boolean): void {
  const P = C.arenito;
  const rF = RAIO * S_FUNDO;
  const molaF = OLHO + (MOLA - OLHO) * S_FUNDO;
  const chaoF = OLHO * (1 - S_FUNDO);
  const noFim = (dx: number, a: number) => a >= chaoF && (a > molaF ? Math.hypot(dx, a - molaF) : Math.abs(dx)) < rF;
  for (let a = 1; a <= 50; a++) {
    const y = G - a;
    for (let x = -RAIO; x < RAIO; x++) {
      const dx = x + 0.5;
      // o vão do portão, como o `portal` o recorta
      if ((a > MOLA ? Math.hypot(dx, a - MOLA) : Math.abs(dx)) >= RAIO) continue;
      const ac = a - 0.5;
      if (noFim(dx, ac)) {
        // a beira do arco do fim, clara (a luz da praça)
        if (!noFim(dx, ac - 1) || !noFim(dx + (dx < 0 ? -1 : 1), ac) || !noFim(dx, ac + 1)) b.px(CX + x, y, tonDe(P, noite ? 2.4 : 3.6));
        continue;
      }
      let c: RGB;
      const sC = (OLHO - ac) / OLHO;
      if (ac < OLHO && sC >= S_FUNDO && Math.abs(dx / sC) <= RAIO) {
        // o chão: lajes em fiadas que fogem para o fundo
        const d = PROF * (1 / sC - 1);
        const x3 = dx / sC;
        const sA = (OLHO - ac - 1) / OLHO;
        const dA = PROF * (1 / Math.max(0.05, sA) - 1);
        const fila = Math.floor(d / 15);
        const larg = (x: number) => Math.floor((x + (fila % 2) * 8) / 16);
        const junta = Math.floor(dA / 15) !== fila || larg(x3) !== larg((dx + 1) / sC);
        let v = 3.7 - (d / FUNDO) * 0.5 + (h(fila, larg(x3), 350) - 0.5) * 0.6;
        if (!noite && x3 > -RAIO + 6 + d * 0.5) v += 0.9; // o sol entrando de viés
        if (d > FUNDO - 8) v += 0.3;
        c = junta ? tonDe(P, v - 1.1) : tonDe(P, v);
      } else {
        const s = Math.abs(dx) / RAIO;
        const aw = OLHO + (ac - OLHO) / Math.max(0.05, s);
        if (s >= S_FUNDO && aw <= MOLA) {
          // as paredes: blocos em fiadas de 6, que encolhem para o fundo
          const d = PROF * (1 / s - 1);
          const sV = (Math.abs(dx) + 1) / RAIO;
          const dV = PROF * (1 / sV - 1);
          const awA = OLHO + (ac + 1 - OLHO) / s;
          const fila = Math.floor(aw / 6);
          const bloco = Math.floor((d + (fila % 2) * 5) / 10);
          const junta = Math.floor(awA / 6) !== fila || Math.floor((dV + (fila % 2) * 5) / 10) !== bloco;
          let v = (dx < 0 ? 2.1 : 2.6) - (d / FUNDO) * 0.5 + (h(bloco, fila, 351) - 0.5) * 0.6;
          if (d > FUNDO - 7) v += 0.5;
          c = junta ? tonDe(P, v - 1.2) : tonDe(P, v);
        } else c = tonDe(P, 0.9 + (h(x, a, 352) > 0.8 ? 0.5 : 0)); // a abóbada
      }
      b.px(CX + x, y, c);
    }
  }
  // as duas folhas da porta, abertas para dentro (presas nas ombreiras), por cima da passagem
  for (const lado of [-1, 1]) folha(b, CX, lado);
}

/**
 * Uma folha da porta aberta para dentro: tábuas de madeira em pé com as juntas, duas cintas de ferro com os cravos, a
 * argola, a borda solta mais escura (a grossura); o alto em arco, como o do vão (a grade erguida cobre a ponta).
 */
function folha(b: Buf, CX: number, lado: number): void {
  // a folha, ponto a ponto (u de 0 na dobradiça a 1 na ponta solta): onde cai na tela e em que escala
  const N = 240;
  const tab: { X: number; s: number }[] = [];
  for (let k = 0; k <= N; k++) {
    const u = k / N;
    const x3 = -RAIO + RAIO * u * Math.cos(GIRO);
    const d = DOBRADICA + RAIO * u * Math.sin(GIRO);
    const s = escalaEm(d);
    tab.push({ X: x3 * s, s });
  }
  const X0 = tab[0]!.X;
  const X1 = tab[N]!.X;
  const uDe = (X: number) => {
    let k = 0;
    while (k < N && tab[k + 1]!.X < X) k++;
    const a = tab[k]!;
    const c = tab[Math.min(N, k + 1)]!;
    const f = c.X > a.X ? Math.min(1, Math.max(0, (X - a.X) / (c.X - a.X))) : 0;
    return { u: (k + f) / N, s: a.s + (c.s - a.s) * f };
  };
  const tabuas = 5;
  const base = lado < 0 ? 1.9 : 2.6;
  const M = C.madeira;
  for (let x = Math.floor(X0); x < Math.ceil(X1); x++) {
    const X = x + 0.5;
    if (X < X0 || X > X1) continue;
    const { u, s } = uDe(X);
    const { u: uD } = uDe(Math.min(X1, X + 1));
    const junta = Math.floor(u * tabuas) !== Math.floor(uD * tabuas) && uD < 0.999;
    const alto = MOLA + Math.sqrt(Math.max(0, RAIO * RAIO - (RAIO * (1 - u)) ** 2));
    const solta = u > 0.93;
    for (let a = 1; a <= 46; a++) {
      const aL = OLHO + (a - 0.5 - OLHO) / s;
      if (aL < 0 || aL > alto) continue;
      let v = base + (ruido(u * 40, aL * 0.7, 2, 360 + lado) - 0.5) * 0.9 - (aL / 58) * 0.5;
      if (junta) v = 0.6;
      if (solta) v = 0.2;
      let c = tonDe(M, v);
      // as cintas de ferro (com os cravos) e a argola
      const cinta = (aL >= 7 && aL < 9.2) || (aL >= 25 && aL < 27.2);
      if (cinta && !solta) {
        const cravo = Math.abs(((u * tabuas) % 1) - 0.5) < 0.18 && Math.abs(aL - Math.floor(aL) - 0.5) < 0.6;
        c = cravo ? C.ferro[4]! : aL % 1 < 0.6 ? C.ferro[2]! : C.ferro[0]!;
      }
      if (Math.abs(u - 0.78) < 0.08 && aL > 15 && aL < 19) c = aL > 16 && aL < 18 && Math.abs(u - 0.78) < 0.04 ? tonDe(M, v - 0.6) : C.ferro[3]!;
      if (aL < 1.2) c = MADEIRA[0]!;
      b.px(CX + (lado < 0 ? x : -x - 1), G - a, c);
    }
  }
}

/** O portão (`portal` de `muralha.ts`, o mesmo do jogo) com a sombra das torres no chão; devolve as luzes dele. */
function portao(b: Buf, CX: number, noite: boolean): Chama[] {
  const p = pincel(noite);
  portal(p, objeto('portal', 0, 0, 11, 0));
  const s = p.sprites[0]!;
  // a luz das lanternas na passagem e na estrada (o desenho do portão já tem a dele)
  for (const lado of [-1, 1]) b.brilho(CX + lado * 39 + 0.5, G - 42, noite ? 34 : 24, C.luzQuente, noite ? 0.45 : 0.12, true);
  if (noite) {
    b.brilho(CX, G + 8, 44, C.luzQuente, 0.28);
    if (b.hgt > ENTRADA_A) b.brilho(CX, G + 26, 72, C.luzQuente, 0.13);
  }
  for (const lado of [-1, 1]) b.sombra(CX + lado * 64 + 8, G + 4, 22, 5, 0.3);
  // o desenho tem 11 ladrilhos (o meio em 88) e o chão na fileira (0 + 4) × 16
  colar(b, s.buf, CX - 88 + s.x, G - 4 * T + s.y);
  return [-1, 1].map((lado) => ({ x: CX + lado * 39, y: G - 42, tipo: 'luz' as const, w: 0, hh: 0, fase: h(lado, 2, 331), luz: noite ? 0.34 : 0.14, raio: 30 }));
}

/** As torres dos cantos (`torreao`), nas pontas da muralha. */
function torresDosCantos(b: Buf, CX: number, noite: boolean): void {
  for (const lado of [-1, 1]) {
    const p = pincel(noite);
    torreao(p, objeto('torreao', 0, 0, 2, 2, `torreao-${lado}`));
    const s = p.sprites[0]!;
    const x = CX + lado * MURO;
    b.sombra(x + 8, G + 4, 21, 5, 0.3);
    colar(b, s.buf, x - T + s.x, G - 2 * T + s.y);
  }
}

/** As moitas ao pé da muralha, por fora (algumas com flores), longe do portão. */
function moitas(b: Buf, CX: number): void {
  for (let dx = -MURO + 16; dx < MURO - 16; dx += 8 + Math.floor(h(dx, 1, 370) * 8)) {
    if (Math.abs(dx) < 36) continue;
    const perto = Math.abs(dx) < 106;
    moita(b, CX + dx, G + 3 + Math.floor(h(dx, 2, 726) * 3), (perto ? 7 : 5) + Math.floor(h(dx, 3, 726) * 5), Math.abs(dx) + (dx < 0 ? 1 : 0), h(dx, 4, 727) < 0.6);
  }

}

/** Um topo de pinheiro escuro entre as copas folhosas do primeiro plano (quebra a repetição de copas redondas). */
function pontaDePinheiro(dst: Buf, cx: number, base: number, alt: number, s: number): void {
  const larg = Math.round(alt * 0.68);
  const w = larg + 8;
  const hh = alt + 6;
  const b = new Buf(w, hh, dst.noite, 1);
  const ox = w / 2;
  const andares = 4;
  for (let k = 0; k < andares; k++) {
    const y0 = 2 + ((hh - 6) * k) / (andares + 0.5);
    const y1 = 2 + ((hh - 6) * (k + 1.55)) / (andares + 0.5);
    const meiaMax = (larg / 2) * (0.36 + (0.64 * (k + 1)) / andares);
    for (let y = Math.floor(y0); y <= Math.ceil(y1); y++) {
      const t = (y - y0) / Math.max(1, y1 - y0);
      const serra = (y % 3) * 0.65;
      const meia = meiaMax * t + (t > 0.68 ? serra : 0);
      for (let x = Math.floor(ox - meia); x <= Math.ceil(ox + meia); x++) {
        const f = (x - ox) / Math.max(1, meia);
        let v = 2.35 - f * 1.45 - t * 0.85 + (h(x, y, s + 6) - 0.5) * 0.65;
        if (t > 0.86) v -= 0.85;
        b.px(x, y, tonDe(C.pinho, v));
      }
    }
  }
  b.contorno(C.tintaVerde);
  dst.sombra(cx + larg * 0.14, base - 3, larg * 0.55, 7, 0.22);
  colar(dst, b, Math.round(cx - ox), Math.round(base - hh + 2));
}

/** As árvores: a mata depois das torres dos cantos e as da frente, nas bordas (de trás para a frente). */
function arvores(b: Buf, CX: number, noite: boolean): void {
  const p = pincel(noite);
  const borda = MURO + 26;
  const max = Math.ceil(b.w / 2) + 64;
  // a mata, atrás e dos lados (a partir da torre do canto; nunca na frente dos torreões)
  for (const lado of [-1, 1]) {
    for (let d = borda - 14, k = 0; d < max; k++) {
      const pe = G - 6 + Math.floor(h(k, lado, 380) * 18);
      if (h(k, lado + 2, 380) < 0.4) pinheiro(p, CX + lado * d, pe, 44 + Math.floor(h(k, 3, 380) * 22), 380 + k * 2 + lado);
      else arvore(p, CX + lado * d, pe, 15 + Math.floor(h(k, 4, 380) * 8), 380 + k * 2 + lado);
      d += 12 + Math.floor(h(k, 5, 380) * 10);
    }
  }
  // a placa da estrada, à direita (como na referência; a do jogo, perto da Guardiã)
  placa(p, objeto('placa', (CX + 56 - 8) / T, (G + 30 + 1 - T) / T, 1, 1));
  colarTodos(b, p);
  // a frente de tudo: as moitas floridas perto da estrada (as dos cantos são a borda do que o celular mostra) e as
  // copas grandes nas bordas, de folhas miúdas (o tronco fica abaixo do quadro)
  type ItemFrente =
    | { tipo: 'copa'; dx: number; y: number; rx: number; ry: number; flores: number; especie?: readonly [RGB, RGB]; rampa: readonly RGB[]; sombra: boolean; sem: number }
    | { tipo: 'pinho'; dx: number; y: number; alt: number; sem: number };
  const perto: ItemFrente[] = [];
  let idxBase = 0;
  const basicas: [number, number, number, number, number][] = [];
  for (const lado of [-1, 1]) {
    basicas.push([lado * 80, ENTRADA_A - 3, 15, 11, 4], [lado * 124, G + 30, 11, 8, 3], [lado * 150, ENTRADA_A - 10, 14, 10, 4]);
    basicas.push([lado * 82, G + 20, 9, 6, 3]);
    for (let d = 200, k = 0; d < max; k++) {
      const R = 28 + Math.floor(h(k, 2, 381) * 10);
      basicas.push([lado * d, ENTRADA_A + 4 - Math.floor(h(k, lado, 381) * 12), R, R * 0.85, 0]);
      d += 34 + Math.floor(h(k, 3, 381) * 16);
    }
  }
  basicas.sort((a, c) => a[1] - c[1]);
  for (const [dx, y, rx, ry, flores] of basicas) {
    perto.push({ tipo: 'copa', dx, y, rx, ry, flores, rampa: FOLHAGEM, sombra: b.hgt > ENTRADA_A, sem: 470 + idxBase * 7 + (dx < 0 ? 3 : 0) });
    idxBase++;
  }

  // D3: no Ekfrase Desktop (b.hgt > ENTRADA_A), a vegetação dos dois lados continua em camadas densas e variadas
  // (folhosas grandes e médias, pontas de pinheiros escuros e moitas de uma espécie de flor cada) até cobrir os cantos
  if (b.hgt > ENTRADA_A) {
    let fila = 0;
    for (let yFila = ENTRADA_A + 14; yFila <= b.hgt + 34; yFila += 17, fila++) {
      const dy = Math.min(yFila - G, b.hgt - G + 14);
      const meia = meiaDaEstrada(Math.min(dy, b.hgt - G));
      // curva suave da clareira: larga perto da muralha, fechando aos poucos em torno do caminho
      const tFecha = Math.min(1, Math.max(0, (dy - 46) / 96));
      const fecha = tFecha * tFecha * (3 - 2 * tFecha);
      const dMata = Math.round(198 * (1 - fecha) + (meia + 34) * fecha);
      for (const lado of [-1, 1]) {
        const sLado = lado < 0 ? 0 : 1;
        const esp = ESPECIES_DE_FLOR[(fila + sLado * 2) % ESPECIES_DE_FLOR.length]!;
        // moitas floridas na faixa de gramado entre a estrada e a borda das árvores
        const dArbusto = Math.round(meia + 16 + h(fila, sLado, 580) * 11);
        if (dArbusto < dMata - 8) {
          const rxA = 12 + Math.floor(h(fila, sLado + 2, 581) * 7);
          const ryA = Math.round(rxA * (0.7 + h(fila, sLado + 3, 581) * 0.1));
          const yA = yFila - 7 + Math.round((h(fila, sLado + 4, 582) - 0.5) * 7);
          const rampaA = RAMPAS_DE_COPA[Math.floor(h(fila, sLado + 6, 583) * RAMPAS_DE_COPA.length)]!;
          perto.push({
            tipo: 'copa',
            dx: lado * dArbusto,
            y: yA,
            rx: rxA,
            ry: ryA,
            flores: h(fila, sLado + 8, 584) < 0.72 ? 2 : 0,
            especie: esp,
            rampa: rampaA,
            sombra: true,
            sem: 800 + fila * 31 + sLado * 13,
          });
          if (dMata - dArbusto > 34) {
            const rxB = 16 + Math.floor(h(fila, sLado + 12, 585) * 8);
            const espB = ESPECIES_DE_FLOR[(fila + sLado + 1) % ESPECIES_DE_FLOR.length]!;
            perto.push({
              tipo: 'copa',
              dx: lado * Math.round((dArbusto + dMata) * 0.52 + (h(fila, sLado + 13, 585) - 0.5) * 8),
              y: yFila - 2 + Math.round((h(fila, sLado + 14, 586) - 0.5) * 7),
              rx: rxB,
              ry: Math.round(rxB * 0.76),
              flores: h(fila, sLado + 16, 587) < 0.5 ? 2 : 0,
              especie: espB,
              rampa: RAMPAS_DE_COPA[(fila + sLado + 1) % RAMPAS_DE_COPA.length]!,
              sombra: true,
              sem: 950 + fila * 29 + sLado * 17,
            });
          }
        } else if (yFila <= b.hgt + 12) {
          const rxM = 14 + Math.floor(h(fila, sLado + 18, 588) * 6);
          perto.push({
            tipo: 'copa',
            dx: lado * Math.round(meia + rxM * 0.88 + 4 + h(fila, sLado + 20, 589) * 5),
            y: yFila - 3,
            rx: rxM,
            ry: Math.round(rxM * 0.72),
            flores: h(fila, sLado + 22, 590) < 0.65 ? 2 : 0,
            especie: esp,
            rampa: RAMPAS_DE_COPA[(fila + sLado) % RAMPAS_DE_COPA.length]!,
            sombra: true,
            sem: 1100 + fila * 23 + sLado * 11,
          });
        }
        // o tapete denso de copas grandes e médias (sem buracos nos cantos) + pontas de pinheiro nas bordas externas
        const recuo = (fila % 2) * 12 + Math.floor(h(fila, sLado, 591) * 7);
        for (let d = dMata + recuo - 10, k = 0; d < max; k++) {
          const escCopa = 1 + Math.min(0.26, (dy - 50) / 260);
          // alterna copas largas e copas médias/altas para silhueta natural de bosque
          const porte = h(fila * 19 + k, sLado + 1, 592);
          const R = Math.round((porte < 0.3 ? 21 + porte * 20 : 28 + Math.floor(porte * 14)) * escCopa);
          const propY = 0.73 + h(fila * 19 + k, sLado + 10, 596) * 0.19;
          const yC = yFila + Math.round((h(fila * 19 + k, sLado + 4, 593) - 0.5) * 10);
          const rampa = RAMPAS_DE_COPA[Math.floor(h(fila * 19 + k, sLado + 6, 594) * RAMPAS_DE_COPA.length)]!;
          perto.push({
            tipo: 'copa',
            dx: lado * d,
            y: yC,
            rx: R,
            ry: Math.round(R * propY),
            flores: 0,
            rampa,
            sombra: true,
            sem: 1300 + fila * 97 + k * 13 + sLado * 5,
          });
          // logo abaixo do bosque dos torreões, despontam alguns pinheiros altos de vários andares entre as folhosas
          if (d > MURO + 10 && fila <= 1 && h(fila * 19 + k, sLado + 14, 598) < 0.28) {
            perto.push({
              tipo: 'pinho',
              dx: lado * (d + 12),
              y: yC + 4,
              alt: Math.round((48 + h(fila * 19 + k, sLado + 15, 598) * 14) * escCopa),
              sem: 1900 + fila * 43 + k * 7 + sLado,
            });
          }
          d += Math.round((23 + Math.floor(h(fila * 19 + k, sLado + 12, 597) * 10)) * escCopa);
        }
      }
    }
  }
  perto.sort((a, c) => a.y - c.y);
  for (const item of perto) {
    if (item.tipo === 'pinho') pontaDePinheiro(b, CX + item.dx, item.y, item.alt, item.sem);
    else copa(b, CX + item.dx, item.y - item.ry * 0.4, item.rx, item.ry, item.sem, item.flores, item.rampa, item.sombra, item.especie);
  }
}

/**
 * Uma copa de folhas miúdas (como a da árvore grande do jardim, `arvoreDoJardim`): cachos numa grade torta dentro da
 * elipse, cada um com luz e sombra, a copa inteira mais clara em cima à esquerda, as folhinhas de brilho, os vãos
 * escuros e, se `flores`, as florzinhas por cima; com o contorno verde-escuro.
 */
function copa(
  dst: Buf,
  cx: number,
  cy: number,
  RX: number,
  RY: number,
  s: number,
  flores = 0,
  folhas: readonly RGB[] = FOLHAGEM,
  sombra = false,
  especie?: readonly [RGB, RGB],
): void {
  const W = Math.ceil(RX * 2 + 10);
  const H = Math.ceil(RY * 2 + 10);
  const b = new Buf(W, H, dst.noite, 1);
  const ox = W / 2;
  const oy = H / 2;
  const r0 = Math.max(4.5, Math.min(11, Math.min(RX, RY) * 0.55));
  const passo = r0 * 1.05;
  const cachos: { x: number; y: number; r: number }[] = [];
  for (let j = -6; j <= 6; j++) {
    for (let i = -8; i <= 8; i++) {
      const x = ox + i * passo + (j & 1) * passo * 0.5 + (h(i, j, s + 5) - 0.5) * passo * 0.5;
      const y = oy + j * passo * 0.9 + (h(i, j, s + 6) - 0.5) * passo * 0.4;
      const gx = (x - ox) / Math.max(1, RX - r0 * 0.8);
      const gy = (y - oy) / Math.max(1, RY - r0 * 0.8);
      if (gx * gx + gy * gy > 1.05) continue;
      cachos.push({ x, y, r: r0 * (0.9 + h(i, j, s + 7) * 0.3) });
    }
  }
  cachos.sort((a, c) => a.y - c.y);
  for (const c of cachos) {
    for (let y = Math.max(0, Math.floor(c.y - c.r * 1.15)); y <= Math.min(H - 1, Math.ceil(c.y + c.r * 1.15)); y++) {
      for (let x = Math.max(0, Math.floor(c.x - c.r * 1.15)); x <= Math.min(W - 1, Math.ceil(c.x + c.r * 1.15)); x++) {
        const dx = (x + 0.5 - c.x) / c.r;
        const dy = (y + 0.5 - c.y) / c.r;
        const d2 = dx * dx + dy * dy;
        const rr = 0.84 + ruido(x + s, y, 2.2, s + 8) * 0.3;
        if (d2 > rr * rr) continue;
        const nz = Math.sqrt(Math.max(0, 1 - Math.min(1, d2)));
        const local = -dx * 0.55 - dy * 0.7 + nz * 0.5;
        const glob = -((x - ox) / RX) * 0.7 - ((y - oy) / RY) * 0.9;
        const f = h(x, y, s + 9);
        let v = 3.1 + local * 2.2 + glob * 1.3 + (ruido(x, y, 1.6, s + 10) - 0.5) * 1.6;
        if (f > 0.84 && local > 0.1) v += 1.3;
        else if (f < 0.1) v -= 1.2;
        if (d2 > 0.55 * rr * rr) v -= 1.2;
        b.px(x, y, tonDe(folhas, v));
      }
    }
  }
  for (const c of cachos) {
    for (let k = 0; k < 4; k++) {
      const x = Math.round(c.x - c.r * 0.45 + h(k, c.x, s + 11) * c.r * 0.6);
      const y = Math.round(c.y - c.r * 0.55 + h(k, c.y, s + 12) * c.r * 0.5);
      if (b.opaco(x, y) && b.opaco(x + 1, y + 1)) {
        b.px(x, y, folhas[7]!);
        b.px(x + 1, y, folhas[6]!);
      }
    }
  }
  if (especie && flores > 0) {
    // moita de espécie única (D3): cachinhos de flores 2×2 / 3×2 na parte iluminada da copa
    const qtd = Math.round(flores * Math.sqrt(RX) * 2.2);
    for (let k = 0; k < qtd; k++) {
      const x = Math.round(ox + (h(k, 1, s + 13) - 0.58) * RX * 1.45);
      const y = Math.round(oy + (h(k, 2, s + 13) - 0.62) * RY * 1.35);
      if (!b.opaco(x, y) || !b.opaco(x + 1, y + 1) || !b.opaco(x - 1, y)) continue;
      const baseCor = h(k, 3, s + 13) < 0.78 ? especie[0] : especie[1];
      const clara = mistura(baseCor, rgb('#ffffff'), 0.35);
      const escura = mistura(baseCor, C.tintaVerde, 0.3);
      b.px(x - 1, y, clara);
      b.px(x, y - 1, clara);
      b.px(x, y, baseCor);
      if (h(k, 4, s + 13) > 0.35) b.px(x + 1, y, escura);
    }
  } else {
    for (let k = 0; k < flores * RX; k++) {
      const x = Math.round(ox + (h(k, 1, s + 13) - 0.6) * RX * 1.6);
      const y = Math.round(oy + (h(k, 2, s + 13) - 0.6) * RY * 1.5);
      if (!b.opaco(x, y) || !b.opaco(x + 1, y + 1)) continue;
      const cor = FLORES_DA_FRENTE[Math.floor(h(k, 3, s + 13) * FLORES_DA_FRENTE.length)]!;
      b.px(x, y, cor);
      if (h(k, 4, s + 13) > 0.5) b.px(x + 1, y, mistura(cor, C.tinta, 0.25));
    }
  }
  b.contorno(C.tintaVerde);
  if (sombra) dst.sombra(cx + RX * 0.16, cy + RY * 0.68, RX * 0.94, Math.min(14, RY * 0.42), 0.24);
  colar(dst, b, cx - ox, cy - oy);
}

// ---------------------------------------------------------------------------------------------------------------
// O céu (a cada quadro) e os vaga-lumes
// ---------------------------------------------------------------------------------------------------------------

interface Nuvem {
  img: HTMLCanvasElement;
  x: number;
  y: number;
  v: number;
}

/** Uma nuvem de pixels: os tufos redondos com a base reta, clara em cima à esquerda (sem contorno). */
function nuvem(noite: boolean, w: number, hh: number, s: number): HTMLCanvasElement {
  const b = new Buf(w, hh, false, 1);
  const tom = noite ? NUVEM_NOITE : NUVEM_DIA;
  const tufos: [number, number, number][] = [];
  const n = 3 + Math.floor(w / 14);
  for (let k = 0; k < n; k++) {
    const t = (k + 0.5) / n;
    const r = (hh * 0.42) * (0.7 + Math.sin(t * Math.PI) * 0.55) * (0.85 + h(k, s, 400) * 0.3);
    tufos.push([w * (0.1 + t * 0.8), hh - 2 - r * 0.8, r]);
  }
  for (let y = 0; y < hh; y++) {
    for (let x = 0; x < w; x++) {
      let dentro = false;
      let v = 0;
      for (const [cx, cy, r] of tufos) {
        const dx = (x + 0.5 - cx) / r;
        const dy = (y + 0.5 - cy) / r;
        if (dx * dx + dy * dy > 1 || y > hh - 2) continue;
        dentro = true;
        v = Math.max(v, 2 - dx * 0.8 - dy * 1.3);
      }
      if (!dentro) continue;
      b.px(x, y, tonDe(tom, v + (y > hh - 4 ? -1 : 0)), 1, true);
    }
  }
  return b.tela();
}

/** O céu: o degradê, o sol ou a lua; as nuvens que andam, os passarinhos; as estrelas que piscam e a cadente. */
function montarCeu(noite: boolean, W: number, CX: number): (c: CanvasRenderingContext2D, t: number) => void {
  const b = new Buf(W, G, false, 1);
  for (let y = 0; y < G; y++) {
    const cor = corDoCeu(y, noite);
    for (let x = 0; x < W; x++) b.px(x, y, cor, 1, true);
  }
  if (noite) {
    // a lua crescente com o resto do disco apagado e o halo
    const [lx, ly] = [CX + 72, 13];
    b.brilho(lx, ly, 34, rgb('#3b4c86'), 0.55, true);
    for (let y = -7; y <= 7; y++) {
      for (let x = -7; x <= 7; x++) {
        if (Math.hypot(x + 0.5, y + 0.5) > 6.6) continue;
        const sombra = Math.hypot(x + 0.5 - 3.2, y + 0.5 + 1.6) < 5.8;
        const mar = h(x + 9, y + 9, 410) > 0.8 || Math.hypot(x + 2.5, y - 1.5) < 1.6;
        b.px(lx + x, ly + y, sombra ? rgb('#27325c') : mar ? rgb('#d9cfae') : rgb('#f6eccb'), 1, true);
      }
    }
  } else {
    const [sx, sy] = [CX - 74, 14];
    b.brilho(sx, sy, 46, rgb('#fff1c0'), 0.45, true);
    b.elipse(sx, sy, 6.5, 6.5, rgb('#fff7da'), 1, true);
    b.elipse(sx - 1, sy - 1, 4, 4, rgb('#fffdf2'), 1, true);
  }
  const fundo = b.tela();
  // as nuvens: umas maiores e mais lentas (mais longe), em alturas diferentes
  const nuvens: Nuvem[] = [];
  const quantas = Math.max(4, Math.round(W / (noite ? 160 : 95)));
  for (let k = 0; k < quantas; k++) {
    const w = 26 + Math.floor(h(k, 1, 420) * 46);
    const hh = 9 + Math.floor(h(k, 2, 420) * 9);
    nuvens.push({ img: nuvem(noite, w, hh, k), x: h(k, 3, 420) * (W + 80), y: 3 + Math.floor(h(k, 4, 420) * 62), v: (noite ? 0.8 : 1.6) + h(k, 5, 420) * 2.4 });
  }
  // as estrelas: as fixas e as que piscam (um bom pedaço delas)
  const estrelas: [number, number, number, number, number][] = [];
  if (noite) {
    for (let k = 0; k < W * 0.55; k++) {
      estrelas.push([Math.floor(h(k, 1, 430) * W), Math.floor(Math.pow(h(k, 2, 430), 1.4) * 110), 0.35 + h(k, 3, 430) * 0.65, h(k, 4, 430) < 0.45 ? 1.5 + h(k, 5, 430) * 3 : 0, h(k, 6, 430) * 7]);
    }
  }
  const brilhantes = noite ? Math.max(3, Math.round(W / 120)) : 0;
  return (c, t) => {
    c.drawImage(fundo, 0, 0);
    if (noite) {
      c.fillStyle = '#fff6dc';
      for (const [k, [x, y, a, pisca, fase]] of estrelas.entries()) {
        const f = pisca && t ? 0.55 + 0.45 * Math.sin(t * pisca + fase) : 1;
        c.globalAlpha = Math.max(0, a * f);
        c.fillRect(x, y, 1, 1);
        if (k < brilhantes) {
          c.globalAlpha *= 0.5;
          c.fillRect(x - 1, y, 3, 1);
          c.fillRect(x, y - 1, 1, 3);
        }
      }
      // a estrela cadente: de vez em quando (a cada ~9 s, em hora e lugar sorteados), por menos de um segundo
      if (t) {
        const volta = Math.floor(t / 9);
        const f = (t - volta * 9 - h(volta, 1, 440) * 5) / 0.8;
        if (f >= 0 && f <= 1) {
          const x0 = CX + (h(volta, 2, 440) - 0.5) * W * 0.8;
          const y0 = 6 + h(volta, 3, 440) * 34;
          const lado = h(volta, 4, 440) < 0.5 ? -1 : 1;
          const x = x0 + lado * f * 70;
          const y = y0 + f * 28;
          for (let k = 0; k < 12; k++) {
            c.globalAlpha = (1 - k / 12) * (1 - f * 0.6);
            c.fillRect(Math.round(x - lado * k * 2.5), Math.round(y - k), 1, 1);
          }
        }
      }
      c.globalAlpha = 1;
    }
    const largo = W + 120;
    for (const n of nuvens) {
      const x = ((((n.x + n.v * t) % largo) + largo) % largo) - 90;
      c.globalAlpha = noite ? 0.8 : 1;
      c.drawImage(n.img, Math.round(x), n.y);
    }
    c.globalAlpha = 1;
    if (!noite) {
      // os passarinhos: um bando que atravessa o céu a cada ~16 s, batendo as asas
      c.fillStyle = `rgb(${AVE.join(',')})`;
      const volta = Math.floor(t / 16);
      const f = (t - volta * 16) / 13;
      const lado = h(volta, 1, 450) < 0.5 ? -1 : 1;
      const yb = 14 + h(volta, 2, 450) * 36;
      const bando = 3 + Math.floor(h(volta, 3, 450) * 3);
      for (let k = 0; k < bando; k++) {
        const fx = lado > 0 ? -20 + f * (W + 40) : W + 20 - f * (W + 40);
        const x = Math.round(fx - lado * (k * 7 + (k % 2) * 3));
        const y = Math.round(yb + (k % 2) * 4 + k * 1.5 + Math.sin(t * 2 + k) * 1.5);
        const asa = Math.floor(t * 7 + k * 1.7) % 2;
        c.fillRect(x, y, 1, 1);
        if (asa) {
          c.fillRect(x - 1, y - 1, 1, 1);
          c.fillRect(x + 1, y - 1, 1, 1);
          c.fillRect(x - 2, y - 1, 1, 1);
          c.fillRect(x + 2, y - 1, 1, 1);
        } else {
          c.fillRect(x - 1, y, 1, 1);
          c.fillRect(x + 1, y, 1, 1);
          c.fillRect(x - 2, y + 1, 1, 1);
          c.fillRect(x + 2, y + 1, 1, 1);
        }
      }
    }
  };
}

/** Os vaga-lumes da noite: andam devagar sobre a grama e ao pé da muralha, acendendo e apagando. */
function vagalumes(W: number, CX: number, H: number): (c: CanvasRenderingContext2D, t: number) => void {
  const lista: [number, number, number][] = [];
  const quantos = Math.round((W / 22) * ((H - G + 14) / (ENTRADA_A - G + 14)));
  for (let k = 0; k < quantos; k++) {
    const x = Math.floor(h(k, 1, 460) * W);
    const y = G - 14 + Math.floor(h(k, 2, 460) * (H - G + 8));
    const livre = H > ENTRADA_A ? meiaDaEstrada(Math.max(0, y - G)) + 4 : 30;
    if (Math.abs(x - CX) < livre) continue;
    lista.push([x, y, h(k, 3, 460) * 20]);
  }
  return (c, t) => {
    c.save();
    c.globalCompositeOperation = 'lighter';
    for (const [x0, y0, f] of lista) {
      const a = Math.pow(Math.max(0, Math.sin(t * 1.3 + f)), 2);
      if (t && a < 0.05) continue;
      const x = Math.round(x0 + Math.sin(t * 0.6 + f) * 6);
      const y = Math.round(y0 + Math.sin(t * 0.9 + f * 1.7) * 3);
      c.globalAlpha = t ? a : 0.8;
      c.fillStyle = 'rgba(200,230,90,0.35)';
      c.fillRect(x - 1, y - 1, 3, 3);
      c.fillStyle = '#f8f6a8';
      c.fillRect(x, y, 1, 1);
    }
    c.restore();
  };
}

// ---------------------------------------------------------------------------------------------------------------
// Montar e animar
// ---------------------------------------------------------------------------------------------------------------

export interface QuadroDaEntrada {
  readonly w: number;
  readonly h: number;
  /** Desenha o quadro do instante `t` (segundos; 0 = o quadro parado de quem pede menos movimento). */
  desenhar(c: CanvasRenderingContext2D, t: number): void;
}

/** Monta a entrada para uma largura (e altura, no Desktop) em pixels de arte; o meio do portão fica no meio. */
export function montarEntrada(noite: boolean, largura: number, altura: number = ENTRADA_A): QuadroDaEntrada {
  const W = Math.max(180, Math.ceil(largura / 2) * 2);
  const H = Math.max(ENTRADA_A, Math.ceil(altura));
  const CX = W / 2;
  // o fundo: as serras, o castelo ao longe, as copas do jardim e a praça (que só aparece pelo arco)
  const fundo = new Buf(W, H, noite, 1);
  serras(fundo, CX);
  casteloAoLonge(fundo, CX, noite);
  copasDoJardim(fundo, CX, noite);
  const agua = praca(fundo, CX, noite);
  const luzesDaPraca: Chama[] = [-1, 1].map((lado) => ({ x: CX + lado * 14, y: G - 26, tipo: 'luz', w: 0, hh: 0, fase: h(lado, 3, 332), luz: noite ? 0.3 : 0.08, raio: 9 }));
  // a frente: a muralha, o chão, a passagem com as folhas abertas, o portão, as torres dos cantos, as moitas e as árvores
  const frente = new Buf(W, H, noite, 1);
  muralha(frente, CX);
  const luzes = enfeitar(frente, CX);
  chao(frente, CX);
  passagem(frente, CX, noite);
  luzes.push(...portao(frente, CX, noite));
  torresDosCantos(frente, CX, noite);
  moitas(frente, CX);
  arvores(frente, CX, noite);
  const ceu = montarCeu(noite, W, CX);
  const fonte = aguaDaFonte(agua, noite);
  const luzinhas = noite ? vagalumes(W, CX, H) : null;
  const telaFundo = fundo.tela();
  const telaFrente = frente.tela();
  return {
    w: W,
    h: H,
    desenhar(c, t) {
      c.imageSmoothingEnabled = false;
      ceu(c, t);
      c.drawImage(telaFundo, 0, 0);
      fonte(c, t);
      desenharChamas(c, luzesDaPraca, 0, 0, t);
      c.drawImage(telaFrente, 0, 0);
      desenharChamas(c, luzes, 0, 0, t);
      luzinhas?.(c, t);
    },
  };
}

/** Quantos px de tela por pixel de arte: 2 (o portão inteiro em 360 px); mais só em telas grandes e altas. */
export function escalaDaEntrada(larguraCss: number, alturaJanela: number): number {
  let s = Math.max(2, Math.floor(larguraCss / 560));
  while (s > 2 && s * ENTRADA_A > alturaJanela * 0.62) s--;
  return s;
}

/**
 * Escala da entrada em tela cheia no Ekfrase Desktop (D3): cabe a muralha inteira na largura (>= 560 px de arte) e
 * sobra pelo menos ~300 px de arte na altura (o castelo + o caminho e a vegetação em volta da caixa de entrada).
 */
export function escalaDaEntradaDesktop(larguraCss: number, alturaCaixa: number): number {
  let s = Math.max(2, Math.floor(larguraCss / 560));
  while (s > 2 && s * 300 > alturaCaixa) s--;
  return s;
}

/** A medida do custo, para os roteiros de conferência (só no servidor de desenvolvimento). */
export interface MedidaDaEntrada {
  /** A média de ms por quadro (só o desenho), os quadros medidos, o tempo de montar e a largura/escala. */
  ms: number;
  quadros: number;
  montar: number;
  w: number;
  h: number;
  escala: number;
}

/**
 * Liga a entrada num `<canvas>` dentro de `caixa`: monta na largura (e na altura, com `telaCheia` no Desktop) da caixa
 * (de novo se ela mudar), anima a ~30 quadros por segundo e para com a página escondida ou o quadro fora da tela; com
 * `prefers-reduced-motion`, um quadro parado. Devolve o desligar.
 */
export function ligarEntrada(
  caixa: HTMLElement,
  tela: HTMLCanvasElement,
  noite: boolean,
  aoMedir?: (m: MedidaDaEntrada) => void,
  telaCheia = false,
): () => void {
  const quieto = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
  const ctx = tela.getContext('2d');
  if (!ctx) return () => undefined;
  let cena: QuadroDaEntrada | null = null;
  let escala = 2;
  const t0 = performance.now();
  const medida: MedidaDaEntrada = { ms: 0, quadros: 0, montar: 0, w: 0, h: ENTRADA_A, escala: 2 };
  let soma = 0;
  const desenhar = (agora: number) => {
    if (!cena) return;
    const ini = performance.now();
    cena.desenhar(ctx, quieto ? 0 : (agora - t0) / 1000);
    soma += performance.now() - ini;
    medida.quadros++;
    medida.ms = soma / medida.quadros;
    aoMedir?.(medida);
  };
  const montar = () => {
    const css = caixa.clientWidth || window.innerWidth;
    const cssA = caixa.clientHeight || window.innerHeight;
    const s = telaCheia ? escalaDaEntradaDesktop(css, cssA) : escalaDaEntrada(css, window.innerHeight);
    const w = Math.ceil(css / s / 2) * 2 + 2;
    const hh = telaCheia ? Math.max(ENTRADA_A, Math.ceil(cssA / s) + 1) : ENTRADA_A;
    if (cena && cena.w === w && cena.h === hh && s === escala) return;
    escala = s;
    const ini = performance.now();
    cena = montarEntrada(noite, w, hh);
    medida.montar = performance.now() - ini;
    medida.w = cena.w;
    medida.h = cena.h;
    medida.escala = s;
    tela.width = cena.w;
    tela.height = cena.h;
    tela.style.width = `${cena.w * s}px`;
    tela.style.height = `${cena.h * s}px`;
    desenhar(performance.now());
  };
  let visivel = !document.hidden;
  let naTela = true;
  let pedido = 0;
  let ultimo = 0;
  const laco = (agora: number) => {
    pedido = 0;
    if (!visivel || !naTela) return;
    if (agora - ultimo >= 32) {
      ultimo = agora;
      desenhar(agora);
    }
    pedido = requestAnimationFrame(laco);
  };
  const seguir = () => {
    if (!quieto && !pedido && visivel && naTela) pedido = requestAnimationFrame(laco);
  };
  const aoEsconder = () => {
    visivel = !document.hidden;
    seguir();
  };
  document.addEventListener('visibilitychange', aoEsconder);
  const olho = typeof IntersectionObserver === 'function' ? new IntersectionObserver(([e]) => {
    naTela = e?.isIntersecting ?? true;
    seguir();
  }) : null;
  olho?.observe(tela);
  let espera = 0;
  const tamanho = typeof ResizeObserver === 'function' ? new ResizeObserver(() => {
    clearTimeout(espera);
    espera = window.setTimeout(montar, 150);
  }) : null;
  tamanho?.observe(caixa);
  montar();
  seguir();
  return () => {
    cancelAnimationFrame(pedido);
    pedido = 0;
    clearTimeout(espera);
    document.removeEventListener('visibilitychange', aoEsconder);
    olho?.disconnect();
    tamanho?.disconnect();
  };
}
