// SPDX-License-Identifier: MPL-2.0

/**
 * O MAPA DO CASTELO POR DENTRO (pedido do Alcy, 20/11: o mapa dos terrenos fica lá fora, na placa dos jardins; no
 * Grande Hall, o mapa é o do interior, e cresce junto com o castelo). A planta vista de cima, a tinta sépia e aquarela no
 * mesmo pergaminho do mapa dos terrenos (`papel` e `moldura` de `mapa-arte.ts`):
 * - no meio, o GRANDE HALL: a colunata, o tapete em cruz, a escadaria imperial no fundo (com o mapa no patamar, onde
 *   está quem olha), as lareiras nos cantos e a entrada embaixo, com os degraus para os terrenos;
 * - dos lados, as ALAS do oeste e do leste: um corredor com uma porta por app, da cor dele, e a porta em obras no fim;
 * - no fundo, a SALA DOS RETRATOS (um quadro por app; o do app em obras, coberto), a TORRE da escadaria (redonda, com a
 *   escada em caracol e as portas dos apps dela) e a ALA DO FUNDO; área em obras leva hachuras e a parede tracejada.
 * Tudo sai dos dados (`DadosDaPlanta`, montados no `mapa.tsx` a partir de `lugares.json`): app novo = uma porta a mais
 * (o corredor alonga e o papel alarga), área nova = mais uma sala no lugar do `onde` dela. Sem versão de noite: é um
 * desenho. `montarPlanta` diz onde fica cada peça (as caixas que se tocam e os rótulos); `desenharPlanta` pinta.
 */
import { PAPEL, TINTA, moldura, papel } from './mapa-arte';
import { Buf, h, luz, mistura, rgb, type RGB } from './pixels';

export interface AppDaPlanta {
  readonly id: string;
  readonly cor: string;
  readonly aberta: boolean;
}

export interface AreaDaPlanta {
  readonly id: string;
  readonly onde: 'oeste' | 'leste' | 'escada' | 'fundo';
  readonly cor: string;
  readonly aberta: boolean;
  readonly apps: readonly AppDaPlanta[];
}

export interface DadosDaPlanta {
  readonly areas: readonly AreaDaPlanta[];
  /** Os retratos, na ordem da Sala dos Retratos (todos os apps do castelo). */
  readonly retratos: readonly AppDaPlanta[];
}

type Caixa = readonly [number, number, number, number];

/** Uma peça que se toca: `hall`, `retratos`, `area:<id>` ou `app:<id>` (a porta de um app). */
export interface PecaDaPlanta {
  readonly id: string;
  readonly caixa: Caixa;
  /** O meio do rótulo (só o hall, os retratos e as áreas têm; as portas, só a caixa e a lista embaixo). */
  readonly rotulo?: readonly [number, number];
}

interface Ret {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}
interface Porta {
  app: AppDaPlanta | null;
  x: number;
  y: number;
}
interface Ala extends Ret {
  area: AreaDaPlanta;
  portas: Porta[];
}

export interface Planta {
  readonly w: number;
  readonly h: number;
  readonly pecas: readonly PecaDaPlanta[];
  /** As medidas que o desenho usa (as mesmas das caixas). */
  readonly geo: {
    hall: Ret;
    alas: Ala[];
    torre: (Ala & { cx: number; cy: number; r: number }) | null;
    retratos: Ret & { portaX: number; quadros: { app: AppDaPlanta; x: number }[] };
    rosa: { x: number; y: number };
  };
}

const M = 20;
const HALL = { w: 112, h: 80 };
/** O passo das portas no corredor. */
const PASSO = 16;
const CORREDOR = 24;
const FUNDO = { y: 26, h: 34 };
/** O comprimento do corredor de uma ala com `n` apps (mais a porta em obras no fim). */
const comprimento = (n: number) => 14 + (n + 1) * PASSO;
const portasDe = (a: AreaDaPlanta): (AppDaPlanta | null)[] => [...a.apps, null];

/** Onde fica cada peça da planta (o desenho e as caixas que se tocam usam as mesmas medidas). */
export function montarPlanta(d: DadosDaPlanta): Planta {
  const de = (onde: AreaDaPlanta['onde']) => d.areas.find((a) => a.onde === onde);
  const oeste = de('oeste');
  const leste = de('leste');
  const lado = Math.max(oeste ? comprimento(oeste.apps.length) : 0, leste ? comprimento(leste.apps.length) : 0, 60);
  const W = 2 * (M + lado) + HALL.w;
  const hall: Ret = { x0: M + lado, y0: FUNDO.y + FUNDO.h + 12, x1: M + lado + HALL.w, y1: FUNDO.y + FUNDO.h + 12 + HALL.h };
  const H = hall.y1 + 30;
  const cy = Math.round(hall.y0 + HALL.h * 0.52);
  const alas: Ala[] = [];
  if (oeste) {
    const L = comprimento(oeste.apps.length);
    alas.push({ area: oeste, x0: hall.x0 - L, x1: hall.x0, y0: cy - CORREDOR / 2, y1: cy + CORREDOR / 2, portas: portasDe(oeste).map((app, k) => ({ app, x: hall.x0 - 14 - k * PASSO - 8, y: cy - CORREDOR / 2 })) });
  }
  if (leste) {
    const L = comprimento(leste.apps.length);
    alas.push({ area: leste, x0: hall.x1, x1: hall.x1 + L, y0: cy - CORREDOR / 2, y1: cy + CORREDOR / 2, portas: portasDe(leste).map((app, k) => ({ app, x: hall.x1 + 14 + k * PASSO, y: cy - CORREDOR / 2 })) });
  }
  // a ala do fundo: um corredor atrás do hall, à direita, entrando pela porta do fundo
  const fundo = de('fundo');
  const portaFundo = Math.round(hall.x0 + HALL.w * 0.8);
  if (fundo) {
    const L = comprimento(fundo.apps.length);
    const x0 = portaFundo - 12;
    alas.push({ area: fundo, x0, x1: x0 + L, y0: FUNDO.y + 4, y1: FUNDO.y + 4 + CORREDOR, portas: portasDe(fundo).map((app, k) => ({ app, x: x0 + 14 + k * PASSO, y: FUNDO.y + 4 })) });
  }
  // a torre da escadaria, no fundo, no meio (as portas no arco de cima)
  const escada = de('escada');
  let torre: Planta['geo']['torre'] = null;
  if (escada) {
    const r = 17;
    const tcx = (hall.x0 + hall.x1) / 2;
    const tcy = FUNDO.y + FUNDO.h / 2;
    const ps = portasDe(escada);
    torre = {
      area: escada,
      cx: tcx,
      cy: tcy,
      r,
      x0: tcx - r,
      x1: tcx + r,
      y0: tcy - r,
      y1: tcy + r,
      portas: ps.map((app, k) => {
        const a = Math.PI * (1.18 + (0.64 * (k + 0.5)) / ps.length);
        return { app, x: Math.round(tcx + Math.cos(a) * (r - 1) - 4), y: Math.round(tcy + Math.sin(a) * (r - 1) - 2) };
      }),
    };
  }
  // a Sala dos Retratos: atrás do hall, à esquerda, um quadro por app (alarga para a esquerda)
  const portaX = Math.round(hall.x0 + HALL.w * 0.19);
  const larg = Math.max(44, 14 + d.retratos.length * 9);
  const rx1 = portaX + 14;
  const retratos = { x0: rx1 - larg, x1: rx1, y0: FUNDO.y, y1: FUNDO.y + FUNDO.h, portaX, quadros: d.retratos.map((app, k) => ({ app, x: rx1 - larg + 8 + k * 9 })) };

  const pecas: PecaDaPlanta[] = [
    { id: 'hall', caixa: [hall.x0, hall.y0, HALL.w, HALL.h], rotulo: [(hall.x0 + hall.x1) / 2, hall.y0 + HALL.h * 0.8] },
    { id: 'retratos', caixa: [retratos.x0, retratos.y0, larg, FUNDO.h], rotulo: [(retratos.x0 + retratos.x1) / 2, retratos.y0 + FUNDO.h * 0.62] },
    ...alas.map((a): PecaDaPlanta => ({ id: `area:${a.area.id}`, caixa: [a.x0, a.y0, a.x1 - a.x0, a.y1 - a.y0], rotulo: [(a.x0 + a.x1) / 2, a.y0 + CORREDOR * 0.66] })),
    ...(torre ? [{ id: `area:${torre.area.id}`, caixa: [torre.x0, torre.y0, 2 * torre.r, 2 * torre.r] as Caixa, rotulo: [torre.cx, torre.cy + 3] as const }] : []),
    ...[...alas, ...(torre ? [torre] : [])].flatMap((a) => a.portas.filter((p) => p.app).map((p): PecaDaPlanta => ({ id: `app:${p.app!.id}`, caixa: [p.x - 3, p.y - 4, 14, 10] }))),
  ];
  // a rosa dos ventos no canto de baixo do lado do corredor mais curto
  const curtoOeste = (oeste ? comprimento(oeste.apps.length) : 0) <= (leste ? comprimento(leste.apps.length) : 0);
  const rosa = { x: curtoOeste ? M + 18 : W - M - 18, y: H - 36 };
  return { w: W, h: H, pecas, geo: { hall, alas, torre, retratos, rosa } };
}

// ---------------------------------------------------------------------------------------------------------------
// O desenho
// ---------------------------------------------------------------------------------------------------------------

const PAREDE = rgb('#4a2e1a');
const OURO = rgb('#d49a28');
const VERMELHO = rgb('#a8321e');
const OBRAS = rgb('#8a8070');

/** Tinta de aquarela por cima do papel (o papel aparece um pouco). */
function pinta(b: Buf, x: number, y: number, c: RGB, a = 1): void {
  if (x >= 12 && y >= 12 && x < b.w - 12 && y < b.hgt - 12) b.px(x, y, mistura(c, PAPEL[5]!, 0.1), a);
}

/** O chão de uma sala: a aguada da cor, mais clara no meio, com as manchas da aquarela; em obras, hachuras. */
function chao(b: Buf, r: Ret, cor: RGB, obras: boolean, forca = 0.42): void {
  for (let y = r.y0; y < r.y1; y++) {
    for (let x = r.x0; x < r.x1; x++) {
      const v = (h(x >> 2, y >> 2, 950) - 0.5) * 0.12;
      pinta(b, x, y, luz(cor, 0.25 + v), forca);
      if (obras && (x + y) % 5 === 0) pinta(b, x, y, OBRAS, 0.55);
    }
  }
}

/** As paredes de uma sala: 3 px de pedra (a linha de fora de tinta, as fiadas), com os vãos; tracejadas em obras. */
function paredes(b: Buf, r: Ret, vaos: readonly Ret[], obras: boolean): void {
  const noVao = (x: number, y: number) => vaos.some((v) => x >= v.x0 && x < v.x1 && y >= v.y0 && y < v.y1);
  for (let y = r.y0 - 3; y < r.y1 + 3; y++) {
    for (let x = r.x0 - 3; x < r.x1 + 3; x++) {
      if (x >= r.x0 && x < r.x1 && y >= r.y0 && y < r.y1) continue;
      if (noVao(x, y)) continue;
      const ao = y < r.y0 || y >= r.y1 ? x : y;
      if (obras && Math.floor(ao / 4) % 2 === 1) continue;
      const borda = x === r.x0 - 3 || x === r.x1 + 2 || y === r.y0 - 3 || y === r.y1 + 2;
      pinta(b, x, y, borda ? TINTA : ao % 6 === 0 ? TINTA : mistura(PAREDE, PAPEL[2]!, 0.15));
    }
  }
}

/** Uma porta de app na parede de cima: o vão com a folha da cor dele e o arco que ela abre; a em obras, cinza com o X. */
function porta(b: Buf, p: Porta, paraBaixo = true): void {
  const cor = p.app ? rgb(p.app.cor) : OBRAS;
  const fechada = !p.app || !p.app.aberta;
  for (let y = p.y - 3; y < p.y; y++) for (let x = p.x; x < p.x + 8; x++) pinta(b, x, y, x === p.x || x === p.x + 7 || y === p.y - 3 ? TINTA : y === p.y - 2 ? luz(cor, 0.2) : cor);
  if (fechada) {
    for (let k = 0; k < 6; k++) {
      pinta(b, p.x + 1 + k, p.y - 3 + Math.round(k * 0.4), TINTA, 0.8);
      pinta(b, p.x + 6 - k, p.y - 3 + Math.round(k * 0.4), TINTA, 0.8);
    }
    return;
  }
  // o arco da folha aberta (o desenho de planta) e a soleira
  const s = paraBaixo ? 1 : -1;
  for (let a = 0; a <= 8; a++) {
    const t = (a / 8) * (Math.PI / 2);
    pinta(b, Math.round(p.x + Math.cos(t) * 6), Math.round(p.y + s * Math.sin(t) * 6), TINTA, 0.5);
  }
  for (let k = 0; k < 6; k++) pinta(b, p.x, p.y + s * k, cor, 0.9);
}

/** A rosa dos ventos pequena: quatro pontas de duas cores e a ponta do norte vermelha. */
function rosa(b: Buf, cx: number, cy: number): void {
  const r = 10;
  for (let y = cy - r - 2; y <= cy + r + 2; y++) {
    for (let x = cx - r - 2; x <= cx + r + 2; x++) {
      const dx = x + 0.5 - cx;
      const dy = y + 0.5 - cy;
      const d = Math.hypot(dx, dy);
      if (Math.abs(d - r) < 0.6) pinta(b, x, y, TINTA, 0.7);
      for (let i = 0; i < 4; i++) {
        const fi = -Math.PI / 2 + (i * Math.PI) / 2;
        const ao = dx * Math.cos(fi) + dy * Math.sin(fi);
        const ladoP = -dx * Math.sin(fi) + dy * Math.cos(fi);
        if (ao > 0 && ao < r && Math.abs(ladoP) < 2.6 * (1 - ao / r) + 0.3) pinta(b, x, y, ladoP > 0 ? (i === 0 ? VERMELHO : TINTA) : i === 0 ? OURO : PAPEL[6]!);
      }
      if (d < 1.4) pinta(b, x, y, OURO);
    }
  }
}

/** O Grande Hall: o piso, o tapete em cruz, a colunata, a escadaria com o patamar, as lareiras e a entrada. */
function grandeHall(b: Buf, g: Planta['geo']): void {
  const { hall } = g;
  const w = hall.x1 - hall.x0;
  const hh = hall.y1 - hall.y0;
  const cx = (hall.x0 + hall.x1) / 2;
  chao(b, hall, rgb('#e2b860'), false, 0.38);
  // o piso em xadrez bem leve
  for (let y = hall.y0; y < hall.y1; y++) for (let x = hall.x0; x < hall.x1; x++) if ((Math.floor((x - hall.x0) / 8) + Math.floor((y - hall.y0) / 8)) % 2 === 0) pinta(b, x, y, PAPEL[3]!, 0.18);
  // o tapete em cruz: da entrada à escadaria, e de uma passagem à outra
  const cy = Math.round(hall.y0 + hh * 0.52);
  const tap = (x0: number, y0: number, x1: number, y1: number) => {
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) pinta(b, x, y, x === x0 || x === x1 - 1 || y === y0 || y === y1 - 1 ? OURO : VERMELHO, 0.75);
  };
  tap(Math.round(cx - 7), hall.y0 + 22, Math.round(cx + 7), hall.y1);
  tap(hall.x0, cy - 5, hall.x1, cy + 5);
  // a colunata: duas fileiras de três colunas (o fuste redondo com a luz em cima à esquerda)
  for (const fx of [0.28, 0.72]) {
    for (const fy of [0.4, 0.62, 0.84]) {
      const x0 = Math.round(hall.x0 + w * fx);
      const y0 = Math.round(hall.y0 + hh * fy);
      for (let y = -3; y <= 3; y++) {
        for (let x = -3; x <= 3; x++) {
          const d = Math.hypot(x, y);
          if (d > 3.2) continue;
          pinta(b, x0 + x, y0 + y, d > 2.4 ? TINTA : x + y < -1 ? PAPEL[6]! : PAPEL[2]!);
        }
      }
    }
  }
  // a escadaria imperial: o lance do meio e o patamar, e os dois braços que sobem para os lados (os degraus em linhas)
  const lance = { x0: Math.round(cx - 9), x1: Math.round(cx + 9), y0: hall.y0 + 8, y1: hall.y0 + 22 };
  for (let y = lance.y0; y < lance.y1; y++) for (let x = lance.x0; x < lance.x1; x++) pinta(b, x, y, (y - lance.y0) % 2 === 0 && y > lance.y0 + 4 ? PAREDE : PAPEL[5]!, 0.85);
  for (const s of [-1, 1]) {
    for (let k = 0; k < 14; k++) {
      const x = Math.round(cx + s * (10 + k));
      for (let y = hall.y0; y < hall.y0 + 7; y++) pinta(b, x, y, k % 2 === 0 ? PAREDE : PAPEL[5]!, 0.8);
    }
  }
  for (let x = lance.x0; x < lance.x1; x++) pinta(b, x, lance.y0, TINTA, 0.8);
  // o mapa no patamar e a estrela de quem está olhando ("você está aqui")
  for (let x = Math.round(cx - 3); x < cx + 3; x++) pinta(b, x, lance.y0 + 1, OURO);
  for (const [x, y] of [[0, -2], [-1, -1], [0, -1], [1, -1], [-2, 0], [-1, 0], [0, 0], [1, 0], [2, 0], [-1, 1], [1, 1]] as const) pinta(b, Math.round(cx) + x, lance.y0 + 4 + y, VERMELHO);
  // as lareiras nos cantos do fundo
  for (const x0 of [hall.x0 + 4, hall.x1 - 14]) {
    for (let y = hall.y0; y < hall.y0 + 4; y++) for (let x = x0; x < x0 + 10; x++) pinta(b, x, y, y === hall.y0 + 3 || x === x0 || x === x0 + 9 ? TINTA : PAPEL[1]!);
    for (const [x, y] of [[4, 1], [5, 1], [4, 2], [5, 0]] as const) pinta(b, x0 + x, hall.y0 + y, rgb('#e8902a'));
  }
  // a entrada: os degraus para fora e a seta para os terrenos
  for (let k = 0; k < 4; k++) for (let x = Math.round(cx - 8 - k); x < cx + 8 + k; x++) pinta(b, x, hall.y1 + 3 + k * 2, TINTA, 0.55);
  for (let k = 0; k < 5; k++) for (let x = -k; x <= k; x++) pinta(b, Math.round(cx) + x, hall.y1 + 18 - k, TINTA, 0.8);
}

/** Uma ala (corredor): o chão da cor dela, a passadeira no meio e as portas na parede de cima. */
function ala(b: Buf, a: Ala, vaos: Ret[]): void {
  const cor = rgb(a.area.cor);
  const obras = !a.area.aberta;
  chao(b, a, cor, obras);
  const meio = (a.y0 + a.y1) / 2;
  if (!obras) for (let y = Math.round(meio + 1); y < meio + 6; y++) for (let x = a.x0 + 2; x < a.x1 - 2; x++) pinta(b, x, y, luz(cor, -0.15), 0.55);
  paredes(b, a, vaos, obras);
  for (const p of a.portas) porta(b, p);
}

/** A torre da escadaria: a parede redonda, a escada em caracol no meio (os degraus em raios) e as portas no arco de cima. */
function torre(b: Buf, t: NonNullable<Planta['geo']['torre']>): void {
  const cor = rgb(t.area.cor);
  const obras = !t.area.aberta;
  for (let y = t.y0 - 3; y <= t.y1 + 3; y++) {
    for (let x = t.x0 - 3; x <= t.x1 + 3; x++) {
      const dx = x + 0.5 - t.cx;
      const dy = y + 0.5 - t.cy;
      const d = Math.hypot(dx, dy);
      const ang = Math.atan2(dy, dx);
      if (d < t.r) {
        pinta(b, x, y, luz(cor, 0.25), 0.42);
        if (obras && (x + y) % 5 === 0 && d > 10) pinta(b, x, y, OBRAS, 0.5);
        // a escada em caracol: o pilar no meio e os degraus em raios
        if (d < 2.2) pinta(b, x, y, TINTA, 0.85);
        else if (d < 10 && Math.abs(Math.sin(ang * 5)) < 0.16) pinta(b, x, y, PAREDE, 0.75);
        else if (Math.abs(d - 10) < 0.5) pinta(b, x, y, PAREDE, 0.6);
      } else if (d < t.r + 3) {
        // a parede (a passagem embaixo, que desce ao hall, fica aberta; em obras, tracejada)
        if (dy > t.r - 4 && Math.abs(dx) < 5) continue;
        if (obras && Math.floor(((ang + Math.PI) * t.r) / 4) % 2 === 1) continue;
        pinta(b, x, y, d > t.r + 2 ? TINTA : mistura(PAREDE, PAPEL[2]!, 0.15));
      }
    }
  }
  for (const p of t.portas) porta(b, { ...p, y: p.y + 3 }, true);
}

/** A Sala dos Retratos: o chão lilás e um quadro por app na parede do fundo (o do app em obras, coberto). */
function salaDosRetratos(b: Buf, r: Planta['geo']['retratos'], vaos: Ret[]): void {
  chao(b, r, rgb('#8a6aa8'), false);
  paredes(b, r, vaos, false);
  for (const q of r.quadros) {
    const cor = rgb(q.app.cor);
    for (let y = r.y0 + 3; y < r.y0 + 11; y++) {
      for (let x = q.x; x < q.x + 6; x++) {
        const moldura = x === q.x || x === q.x + 5 || y === r.y0 + 3 || y === r.y0 + 10;
        pinta(b, x, y, moldura ? OURO : q.app.aberta ? cor : (x + y) % 2 === 0 ? OBRAS : PAPEL[2]!);
      }
    }
  }
}

/** A planta inteira, no pergaminho (sem noite: é um desenho). */
export function desenharPlanta(pl: Planta): Buf {
  const b = new Buf(pl.w, pl.h, false, 1);
  papel(b);
  moldura(b);
  const g = pl.geo;
  const { hall } = g;
  const cy = Math.round(hall.y0 + (hall.y1 - hall.y0) * 0.52);
  // as passagens entre as salas (os vãos nas paredes, e o corredorzinho até as salas do fundo)
  const fundoAla = g.alas.find((a) => a.area.onde === 'fundo');
  const vaosHall: Ret[] = [
    { x0: hall.x0 - 3, x1: hall.x0, y0: cy - 9, y1: cy + 9 },
    { x0: hall.x1, x1: hall.x1 + 3, y0: cy - 9, y1: cy + 9 },
    { x0: Math.round((hall.x0 + hall.x1) / 2 - 8), x1: Math.round((hall.x0 + hall.x1) / 2 + 8), y0: hall.y1, y1: hall.y1 + 3 },
    { x0: g.retratos.portaX - 3, x1: g.retratos.portaX + 4, y0: hall.y0 - 3, y1: hall.y0 },
    ...(fundoAla ? [{ x0: fundoAla.x0 + 9, x1: fundoAla.x0 + 16, y0: hall.y0 - 3, y1: hall.y0 }] : []),
    ...(g.torre ? [{ x0: Math.round(g.torre.cx - 5), x1: Math.round(g.torre.cx + 5), y0: hall.y0 - 3, y1: hall.y0 }] : []),
  ];
  const passagem = (x0: number, x1: number, y0: number, y1: number, degraus: boolean) => {
    for (let y = y0; y < y1; y++) {
      for (let x = x0 - 2; x < x1 + 2; x++) {
        if (x < x0 || x >= x1) pinta(b, x, y, TINTA, 0.8);
        else pinta(b, x, y, degraus && y % 2 === 0 ? PAREDE : PAPEL[5]!, 0.7);
      }
    }
  };
  passagem(g.retratos.portaX - 3, g.retratos.portaX + 4, g.retratos.y1 + 3, hall.y0 - 3, false);
  if (fundoAla) passagem(fundoAla.x0 + 9, fundoAla.x0 + 16, fundoAla.y1 + 3, hall.y0 - 3, false);
  if (g.torre) passagem(Math.round(g.torre.cx - 5), Math.round(g.torre.cx + 5), Math.round(g.torre.cy + g.torre.r), hall.y0 - 3, true);
  grandeHall(b, g);
  paredes(b, hall, vaosHall, false);
  for (const a of g.alas) {
    const doHall = a.area.onde === 'oeste' ? [{ x0: a.x1, x1: a.x1 + 3, y0: a.y0, y1: a.y1 }] : a.area.onde === 'leste' ? [{ x0: a.x0 - 3, x1: a.x0, y0: a.y0, y1: a.y1 }] : [{ x0: a.x0 + 9, x1: a.x0 + 16, y0: a.y1, y1: a.y1 + 3 }];
    ala(b, a, doHall);
  }
  if (g.torre) torre(b, g.torre);
  salaDosRetratos(b, g.retratos, [{ x0: g.retratos.portaX - 3, x1: g.retratos.portaX + 4, y0: g.retratos.y1, y1: g.retratos.y1 + 3 }]);
  rosa(b, g.rosa.x, g.rosa.y);
  return b;
}
