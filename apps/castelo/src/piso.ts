// SPDX-License-Identifier: MPL-2.0

/**
 * O PISO DO ADRO E DA PRAÇA DO CHAFARIZ (A2-7), desenhado lado a lado com `patio-e-adro.png` e `praca-do-chafariz.png`
 * (só referências, fora do Git). O `chao.ts` chama, pixel a pixel, nos ladrilhos de calçamento (`p`) dos terrenos:
 * - `lajeDoAdro`: lajes retangulares de arenito em fiadas desencontradas (o adro, a faixa e as avenidas): tons mornos
 *   de pedra a pedra, a junta castanha (às vezes com musgo), o chanfro de luz em cima à esquerda, a sombra embaixo à
 *   direita, uma rachadura aqui e ali e as manchas largas do desgaste;
 * - `pedraDaPraca`: dentro da elipse da praça, as pedras miúdas em anéis em volta do chafariz (cada uma com a luz do
 *   seu lado), e o anel de lancis claros na borda;
 * - `meioFio`: o lancil onde as lajes encontram a grama (a pedra clara e a junta funda do lado da grama);
 * - `pombos`: os pombos da praça (de dia; à noite estão dormindo).
 * A elipse é a mesma da planta (`elipseDaPraca` em `central.ts`), em pixels.
 */
import { elipseDaPraca } from './central';
import { tonDe } from './cores';
import { Buf, h, manchas, mistura, rgb, type RGB } from './pixels';

const T = 16;

/** O arenito das lajes (sombra funda … brilho), medido nas referências (#cc9c6c, #d8a86c, #e4b46c). */
export const LAJE = ['#4e3420', '#7a5534', '#a2764a', '#c0915e', '#d4a46c', '#e3b67c', '#f0cb94', '#f8deb0'].map(rgb);
const JUNTA = rgb('#7a5636');
/** A junta das pedras miúdas da praça: mais clara (terra e areia entre as pedras), às vezes funda. */
const JUNTA_CLARA = rgb('#9a724a');
const JUNTA_FUNDA = rgb('#4c301c');
const MUSGO = [rgb('#5a6a2a'), rgb('#6f8434')];

/** A elipse da praça em pixels de arte. */
function elipse() {
  const e = elipseDaPraca();
  return { cx: e.cx * T, cy: e.cy * T, rx: e.rx * T, ry: e.ry * T };
}
const E = elipse();

/** O pixel está dentro da praça redonda? */
export function naPraca(X: number, Y: number): boolean {
  return ((X + 0.5 - E.cx) / E.rx) ** 2 + ((Y + 0.5 - E.cy) / E.ry) ** 2 <= 1;
}

const FIADA = 8;
const PASSO = 15;

/**
 * As lajes do adro e das avenidas, como em `patio-e-adro.png`: as fiadas vão de duas em duas (16 px); em cada dupla, uma
 * laje grande ocupa as duas, ou há duas lajes uma sobre a outra (a de baixo às vezes partida em duas), de 11 a 19 px
 * de largura, desencontradas de uma dupla para a outra.
 */
export function lajeDoAdro(X: number, Y: number): RGB {
  const J = Math.floor(Y / (2 * FIADA));
  const ly2 = Y - J * 2 * FIADA;
  const xx = X + Math.floor(h(J, 3, 600) * PASSO);
  const borda = (i: number) => i * PASSO + Math.floor((h(i, J, 601) - 0.5) * 8);
  let i = Math.floor(xx / PASSO);
  if (xx < borda(i)) i--;
  else if (xx >= borda(i + 1)) i++;
  const x0 = borda(i);
  let sw = borda(i + 1) - x0;
  let lx = xx - x0;
  let ly = ly2;
  let alto = 2 * FIADA;
  let chave = i * 7;
  if (h(i, J, 603) >= 0.38) {
    alto = FIADA;
    if (ly2 >= FIADA) {
      ly = ly2 - FIADA;
      chave += 2;
      if (h(i, J, 608) > 0.45) {
        const corte = Math.floor(sw * (0.35 + h(i, J, 609) * 0.3));
        if (lx >= corte) {
          lx -= corte;
          sw -= corte;
          chave += 1;
        } else sw = corte;
      }
    }
  }
  if (ly === 0 || lx === 0) return h(X, Y, 602) > 0.9 ? MUSGO[h(X, Y, 607) > 0.5 ? 1 : 0]! : JUNTA;
  const s = h(chave, J, 610);
  let v = 3.6 + (s - 0.5) * 1.8 + (manchas(X, Y, 30, 604) - 0.5) * 1.1 + (h(X, Y, 605) - 0.5) * 0.5;
  if (ly === 1 || lx === 1) v += 1;
  else if (ly === alto - 1 || lx === sw - 1) v -= 0.8;
  // uma rachadura em diagonal em algumas lajes
  if (s > 0.86 && ly > 1 && ly < alto - 1 && Math.abs(lx - sw * 0.35 - (ly - 3) * 1.3) < 0.55) return mistura(tonDe(LAJE, v - 1.6), JUNTA, 0.5);
  if (h(X, Y, 606) > 0.975) v -= 1.1;
  return tonDe(LAJE, v);
}

const ANEL = 7;
const LANCIL = 5;

/** As pedras em anéis da praça (e o anel de lancis na borda). */
export function pedraDaPraca(X: number, Y: number): RGB {
  const u = X + 0.5 - E.cx;
  const w = (Y + 0.5 - E.cy) * (E.rx / E.ry);
  const r = Math.hypot(u, w);
  const ang = Math.atan2(w, u);
  const t = (ang + Math.PI) / (2 * Math.PI);
  // o anel de lancis: pedras compridas e claras, a junta funda na borda de fora
  if (r > E.rx - LANCIL) {
    const n = Math.round((2 * Math.PI * E.rx) / 12);
    const a = t * n;
    const fa = (a - Math.floor(a)) * ((2 * Math.PI * E.rx) / n);
    const fora = E.rx - r;
    if (fora < 1) return JUNTA_FUNDA;
    if (fa < 1) return JUNTA;
    // a face de cima do lancil, mais clara do lado da luz (em cima à esquerda da praça)
    const lado = -(Math.cos(ang) + Math.sin(ang)) * 0.5;
    return tonDe(LAJE, 5.2 + lado * 0.8 + (fora < 2 ? -0.9 : fora > 3.6 ? 0.6 : 0) + (h(Math.floor(a), 7, 611) - 0.5) * 0.8);
  }
  const anel = Math.floor(r / ANEL);
  const lr = r - anel * ANEL;
  const rm = (anel + 0.5) * ANEL;
  const n = Math.max(6, Math.round((2 * Math.PI * rm) / 8.5));
  const desvio = h(anel, 0, 610);
  const a = (t + desvio) * n;
  const k = Math.floor(a);
  const arco = (2 * Math.PI * rm) / n;
  const fa = (a - k) * arco;
  // a junta (e os cantos arredondados de cada pedra), com grama nascendo nos anéis de fora
  const canto = (lr < 1.9 || lr > ANEL - 0.9) && (fa < 1.9 || fa > arco - 0.9);
  if (lr < 1 || fa < 1 || canto) {
    const g = h(X, Y, 612);
    return anel >= 11 && g > 0.8 ? MUSGO[g > 0.92 ? 1 : 0]! : g > 0.97 ? MUSGO[0]! : g > 0.55 ? JUNTA : JUNTA_CLARA;
  }
  // a luz de cada pedra: o lado de cima à esquerda dela mais claro, o de baixo à direita mais escuro
  const angC = ((k + 0.5) / n - desvio) * 2 * Math.PI - Math.PI;
  const dx = X + 0.5 - (E.cx + Math.cos(angC) * rm);
  const dy = Y + 0.5 - (E.cy + Math.sin(angC) * rm * (E.ry / E.rx));
  let v = 4 + (h(anel * 131 + k, 1, 613) - 0.5) * 1.7 + (manchas(X, Y, 24, 614) - 0.5) * 0.9 - (dx / 3.6 + dy / 2.6) * 1.05;
  if (h(X, Y, 615) > 0.97) v -= 1;
  return tonDe(LAJE, v);
}

/**
 * O meio-fio onde o calçamento encontra a grama: `d` = a distância (1 a 3) do pixel à grama; `aoLongo` = a coordenada
 * ao longo da borda (para as juntas entre os lancis).
 */
export function meioFio(d: number, aoLongo: number, X: number, Y: number): RGB {
  if (d === 1) return JUNTA_FUNDA;
  if (aoLongo % 11 === 0) return JUNTA;
  return tonDe(LAJE, (d === 2 ? 5.6 : 4.9) + (h(Math.floor(aoLongo / 11), X > Y ? 1 : 2, 620) - 0.5) * 0.7);
}

/** Um pombo de 9 × 6 px parado no chão (`vira` = espelhado: olhando para a direita): o peito claro, a asa com as duas listras, o pescoço furta-cor. */
const POMBO = [
  '..hhh....',
  '.hHenn...',
  'bhpppaaa.',
  '..ppaAaAt',
  '..paaaaTt',
  '...ff.f..',
];
function pombo(b: Buf, x: number, y: number, vira: boolean, s: number): void {
  const cor: Record<string, RGB> = {
    h: rgb('#8a909c'),
    H: rgb('#b4bac4'),
    e: rgb('#1c1a18'),
    n: rgb(h(s, 1, 621) > 0.5 ? '#5d8a7a' : '#7a6a92'),
    b: rgb('#2a2420'),
    p: rgb('#c4cad2'),
    a: rgb('#8e94a0'),
    A: rgb('#4a4e58'),
    t: rgb('#3a3e48'),
    T: rgb('#5a5e68'),
    f: rgb('#d07060'),
  };
  b.sombra(x + 5, y + 6, 5, 1.5, 0.32);
  POMBO.forEach((linha, dy) => {
    for (let dx = 0; dx < linha.length; dx++) {
      const c = cor[linha[dx]!];
      if (c) b.px(vira ? x + 8 - dx : x + dx, y + dy, c);
    }
  });
}

/** Os pombos da praça (de dia), em pixels de arte da cena: [x, y, espelhado]. */
export function pombos(b: Buf): void {
  if (b.noite) return;
  for (const [x, y, vira] of [
    [E.cx - 24, E.cy - 62, false],
    [E.cx + 52, E.cy - 20, true],
    [E.cx - 70, E.cy + 30, false],
    [E.cx + 22, E.cy + 58, true],
  ] as const) {
    pombo(b, Math.round(x), Math.round(y), vira, x + y);
  }
}
