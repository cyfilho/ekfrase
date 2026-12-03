// SPDX-License-Identifier: MPL-2.0

/**
 * O fogo que se mexe (C2: FB-0035, FB-0039, FB-0040). Quem desenha uma vela, uma tocha ou uma lareira não pinta mais a
 * chama no próprio `Buf`: chama `vela()`/`acender()`, que guardam a chama em `Buf.fogo`, e o jogo a desenha a cada quadro
 * por cima (as do chão logo depois do chão, as de um sprite logo depois dele; `arte.ts` liga as duas coisas).
 *
 * - **Velas** (candelabros, lustres, arandelas, as velas das mesas): apagadas de dia (só o pavio), acesas à noite com a
 *   chama desenhada (o contorno laranja, o amarelo e o miolo quase branco), que balança e às vezes encolhe, e uma luz
 *   pequena em volta que pisca de leve.
 * - **Tochas e lareiras**: acesas sempre. O fogo é um campo de ruído que sobe e se repete a cada volta (sem emenda),
 *   com as línguas que se soltam em cima e, na lareira, as fagulhas.
 * - Cada desenho é pintado uma vez (por tipo, tamanho e quadro) e guardado; por quadro, só `drawImage`.
 * - Com `prefers-reduced-motion` o jogo passa o tempo 0: cada chama fica parada num quadro (cada uma no seu, pela fase).
 */
import { C } from './cores';
import { h, rgb, type Buf, type RGB } from './pixels';

/** `luz` = só a luz em volta, sem chama (a lanterna do lampião, FB-0040). */
export type TipoDeChama = 'vela' | 'vela-p' | 'tocha' | 'lareira' | 'luz';

export interface Chama {
  /** A coluna do meio da chama (na lareira, a primeira coluna do fogo), em pixels de arte do `Buf` em que foi acesa. */
  x: number;
  /** A fileira de baixo da chama. */
  y: number;
  tipo: TipoDeChama;
  /** Só a lareira: a largura e a altura máxima do fogo. */
  w: number;
  hh: number;
  /** Entre 0 e 1: cada chama começa num ponto da volta (não piscam juntas). */
  fase: number;
  /** A força da luz em volta (0 = sem luz). */
  luz: number;
  /** O raio da luz, quando não é o do tipo. */
  raio?: number;
}

/** As cores do fogo: r o vermelho das pontas, o o laranja de fora, y o amarelo, Y o claro, W o miolo quase branco. */
const FOGO: Record<string, RGB> = { r: rgb('#b8361a'), o: C.chama[2]!, y: C.chama[1]!, Y: C.chama[0]!, W: rgb('#fffbe8') };
const PAVIO = rgb('#3a2a20');

/** Quadros por volta e quadros por segundo de cada tipo. */
const VOLTA: Record<TipoDeChama, [number, number]> = { vela: [8, 7], 'vela-p': [8, 7], tocha: [8, 11], lareira: [10, 11], luz: [1, 1] };

// ---------------------------------------------------------------- acender

/** Guarda uma chama no `Buf` (para o jogo desenhar a cada quadro). */
export function acender(b: Buf, x: number, y: number, tipo: TipoDeChama, w = 0, hh = 0, luz?: number, raio?: number): void {
  const fase = h(Math.round(x), Math.round(y), 900 + w);
  const forca = luz ?? (tipo === 'lareira' ? (b.noite ? 0.42 : 0.24) : tipo === 'tocha' ? (b.noite ? 0.36 : 0.16) : 0.3);
  (b.fogo ??= []).push({ x: Math.round(x), y: Math.round(y), tipo, w, hh, fase, luz: forca, ...(raio ? { raio } : {}) });
}

/**
 * Uma vela (FB-0039): o pavio, sempre; à noite, a chama acesa logo acima dele. `x` é a coluna do pavio e `topo` a
 * primeira fileira da cera. `pequena` = a chama das velas finas (2 de largura).
 */
export function vela(b: Buf, x: number, topo: number, pequena = false): void {
  b.px(x, topo - 1, PAVIO);
  if (b.noite) acender(b, x, topo - 2, pequena ? 'vela-p' : 'vela');
}

// ---------------------------------------------------------------- os desenhos

/** A chama das velas de 3 de largura: 6 fileiras, de cima para baixo. */
const VELA_G = [
  ['.o.', '.y.', 'oYo', 'yWy', 'yWy', '.y.'],
  ['..o', '.oy', '.yY', 'yWy', 'yWy', '.y.'],
  ['...', '.o.', 'oYo', 'yWy', 'yWy', '.y.'],
  ['o..', 'yo.', 'Yy.', 'yWy', 'yWy', '.y.'],
  ['.o.', '.o.', '.y.', 'oYo', 'yWy', '.y.'],
];
/** A ordem dos quadros na volta (balança, encolhe, estica). */
const ORDEM_G = [0, 1, 0, 2, 3, 0, 4, 2];
/** A chama das velas finas: 4 fileiras. */
const VELA_P = [
  ['.o.', '.y.', 'oYo', '.W.'],
  ['..o', '.y.', 'oYo', '.W.'],
  ['...', '.o.', 'oYo', '.W.'],
  ['o..', '.y.', 'oYo', '.W.'],
  ['.o.', '.o.', '.Y.', '.W.'],
];

/** Ruído suave que se repete na vertical a cada `L` (para o fogo subir sem emenda). */
function ruidoQueSobe(x: number, y: number, L: number, s: number): number {
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const tx = x - x0;
  const ty = y - y0;
  const sx = tx * tx * (3 - 2 * tx);
  const sy = ty * ty * (3 - 2 * ty);
  const m = (v: number) => ((v % L) + L) % L;
  const a = h(x0, m(y0), s);
  const b = h(x0 + 1, m(y0), s);
  const c = h(x0, m(y0 + 1), s);
  const d = h(x0 + 1, m(y0 + 1), s);
  return a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy;
}

/**
 * O fogo da tocha (gota, 7 × 12) ou da lareira (larga): cada pixel acende se a forma (alta no meio, baixa nas pontas)
 * mais o ruído que sobe passar de zero; a cor vem de quanto passou (o miolo branco embaixo, o vermelho nas pontas).
 * Devolve as fileiras de cima para baixo.
 */
function fogueira(w: number, H: number, k: number, N: number, larga: boolean): string[] {
  const L = 4;
  const sobe = (k / N) * L;
  const alto = Math.ceil(H * 1.25);
  const linhas: string[] = [];
  for (let j = alto - 1; j >= 0; j--) {
    let linha = '';
    for (let x = 0; x < w; x++) {
      const u = (x + 0.5 - w / 2) / (w / 2);
      const env = larga ? Math.max(0, 1 - u * u * 0.8) * (0.86 + 0.14 * Math.cos(u * 7)) : Math.max(0, 1 - Math.abs(u) ** 1.4);
      const t = j / H;
      const forma = env - t * (larga ? 1 : 1.05) - (larga ? 0 : Math.abs(u) * t * 0.6);
      const n = ruidoQueSobe(x * (larga ? 0.42 : 0.6), j * 0.34 - sobe, L, larga ? 910 : 911) - 0.5;
      // o contorno segue o ruído inteiro (as línguas); a cor, quase só a forma (o degradê sem buracos no meio)
      const F = forma + n * (0.35 + t * 0.9);
      if (F <= 0) {
        linha += '.';
        continue;
      }
      const G = Math.min(F * 1.7, forma + n * 0.22);
      const miolo = Math.abs(u) < (larga ? 0.42 : 0.35) && t < 0.32;
      // o vermelho só nas pontas soltas do alto (embaixo, a borda é laranja)
      linha += G > 0.6 && miolo ? 'W' : G > 0.4 ? 'Y' : G > 0.2 ? 'y' : G > 0.02 || t < 0.75 ? 'o' : 'r';
    }
    linhas.push(linha);
  }
  if (larga) {
    // as fagulhas: três pontinhos que sobem acima do fogo, cada um no seu ponto da volta
    for (let i = 0; i < 3; i++) {
      const f = (k / N + i * 0.37) % 1;
      const y = alto - 1 - Math.floor(H * 0.55 + f * (alto - H * 0.55));
      const x = Math.round(w * (0.25 + 0.25 * i) + Math.sin(f * 6 + i) * 2);
      if (y < 0 || x < 0 || x >= w || linhas[y]![x] !== '.') continue;
      linhas[y] = linhas[y]!.slice(0, x) + (f < 0.5 ? 'y' : 'o') + linhas[y]!.slice(x + 1);
    }
  }
  return linhas;
}

interface Quadro {
  img: HTMLCanvasElement;
  /** O canto de cima à esquerda em relação ao ponto da chama. */
  dx: number;
  dy: number;
}

const quadros = new Map<string, Quadro>();

function pintar(linhas: readonly string[], dx: number): Quadro {
  const w = linhas[0]!.length;
  const hh = linhas.length;
  const img = document.createElement('canvas');
  img.width = w;
  img.height = hh;
  const ctx = img.getContext('2d')!;
  const dados = ctx.createImageData(w, hh);
  linhas.forEach((linha, y) =>
    [...linha].forEach((ch, x) => {
      const c = FOGO[ch];
      if (!c) return;
      const i = (y * w + x) * 4;
      dados.data[i] = c[0];
      dados.data[i + 1] = c[1];
      dados.data[i + 2] = c[2];
      dados.data[i + 3] = 255;
    }),
  );
  ctx.putImageData(dados, 0, 0);
  return { img, dx, dy: -(hh - 1) };
}

function quadro(ch: Chama, k: number): Quadro {
  const chave = `${ch.tipo}:${ch.w}:${ch.hh}:${k}`;
  let q = quadros.get(chave);
  if (!q) {
    const N = VOLTA[ch.tipo][0];
    if (ch.tipo === 'vela') q = pintar(VELA_G[ORDEM_G[k]!]!, -1);
    else if (ch.tipo === 'vela-p') q = pintar(VELA_P[ORDEM_G[k]!]!, -1);
    else if (ch.tipo === 'tocha') q = pintar(fogueira(7, 11, k, N, false), -3);
    else q = pintar(fogueira(ch.w, ch.hh, k, N, true), 0);
    quadros.set(chave, q);
  }
  return q;
}

const halos = new Map<number, HTMLCanvasElement>();

/** A luz em volta da chama, de pixels (o mesmo grão do cenário), quente e mais forte no meio. */
function halo(R: number): HTMLCanvasElement {
  let img = halos.get(R);
  if (img) return img;
  img = document.createElement('canvas');
  img.width = img.height = R * 2 + 1;
  const ctx = img.getContext('2d')!;
  const dados = ctx.createImageData(R * 2 + 1, R * 2 + 1);
  const c = C.luzQuente;
  for (let y = -R; y <= R; y++) {
    for (let x = -R; x <= R; x++) {
      const r = Math.hypot(x, y * 1.15) / R;
      if (r >= 1) continue;
      const i = ((y + R) * (R * 2 + 1) + x + R) * 4;
      dados.data[i] = c[0];
      dados.data[i + 1] = c[1];
      dados.data[i + 2] = c[2];
      dados.data[i + 3] = Math.round((1 - r) * (1 - r) * 255);
    }
  }
  ctx.putImageData(dados, 0, 0);
  halos.set(R, img);
  return img;
}

/** O raio da luz de cada tipo e o ponto dela acima da base da chama. */
function luzDe(ch: Chama): [number, number] {
  if (ch.raio) return [ch.raio, 0];
  if (ch.tipo === 'lareira') return [Math.round(ch.w * 0.75), Math.round(ch.hh * 0.4)];
  if (ch.tipo === 'tocha') return [16, 4];
  return ch.tipo === 'vela' ? [8, 3] : [6, 2];
}

// ---------------------------------------------------------------- por quadro

/**
 * Desenha as chamas (já no sistema de pixels da cena, com o `Buf` delas em `ox`, `oy`). `segundos` = 0 para quem pediu
 * menos movimento. `vista` = a janela visível, para pular o que está fora.
 */
export function desenharChamas(
  c: CanvasRenderingContext2D,
  lista: readonly Chama[],
  ox: number,
  oy: number,
  segundos: number,
  vista?: { x: number; y: number; w: number; h: number },
): void {
  if (!lista.length) return;
  const luzes: [Chama, number, number, number][] = [];
  for (const ch of lista) {
    const x = ox + ch.x;
    const y = oy + ch.y;
    if (vista && (x < vista.x - 40 || y < vista.y - 40 || x > vista.x + vista.w + 40 || y > vista.y + vista.h + 60)) continue;
    if (ch.tipo !== 'luz') {
      const [N, qps] = VOLTA[ch.tipo];
      const k = Math.floor(segundos * qps + ch.fase * N) % N;
      const q = quadro(ch, k);
      c.drawImage(q.img, x + q.dx, y + q.dy);
    }
    if (ch.luz > 0) {
      // a luz respira com o fogo (duas ondas fora de passo, sem bater no mesmo ritmo)
      const pisca = segundos ? 0.82 + 0.1 * Math.sin(segundos * 9.1 + ch.fase * 40) + 0.08 * Math.sin(segundos * 23.3 + ch.fase * 17) : 0.9;
      luzes.push([ch, x, y, ch.luz * pisca]);
    }
  }
  if (!luzes.length) return;
  c.save();
  c.globalCompositeOperation = 'lighter';
  for (const [ch, x, y, a] of luzes) {
    const [R, sobe] = luzDe(ch);
    c.globalAlpha = Math.min(1, a);
    const cx = ch.tipo === 'lareira' ? x + Math.floor(ch.w / 2) : x;
    c.drawImage(halo(R), cx - R, y - sobe - R);
  }
  c.restore();
}
