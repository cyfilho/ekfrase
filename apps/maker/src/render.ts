// SPDX-License-Identifier: MPL-2.0

/**
 * Desenho da grade em Canvas 2D. Só lê dados do núcleo (porta aberta 5): nada aqui altera o mundo.
 * Cores e fontes vêm de variáveis CSS (`style.css`), para o tema ficar num lugar só.
 */

import {
  axialAt,
  cell,
  cellCenter,
  cellVertices,
  spacing,
  type Cell,
  type Point,
} from '@ekfrase/maker-core';
import { BIOMES, type BiomeId } from '@ekfrase/maker-gen';
import { screenToWorld, type Camera } from './view';

export interface Theme {
  readonly paper: string;
  readonly grid: string;
  readonly accent: string;
  readonly hover: string;
  readonly erase: string;
  readonly vignette: string;
  readonly grain: number;
  readonly fontDisplay: string;
  /** A cor de cada bioma na prévia da pincelada. */
  readonly biomes: Readonly<Record<BiomeId, string>>;
  /** X6b: as cores dos cursores dos outros (a de quem não mandou cor é a primeira) e a da letra em cima delas. */
  readonly cursors: readonly string[];
  readonly cursorInk: string;
  readonly fontUi: string;
}

export function readTheme(el: Element): Theme {
  const css = getComputedStyle(el);
  const v = (name: string): string => css.getPropertyValue(name).trim();
  return {
    paper: v('--papel'),
    grid: v('--grid'),
    accent: v('--destaque'),
    hover: v('--hover'),
    erase: v('--erase'),
    vignette: v('--vignette'),
    grain: Number(v('--grain')) || 0,
    fontDisplay: v('--fonte-titulo'),
    biomes: Object.fromEntries(BIOMES.map((b) => [b, v(`--biome-${b}`)])) as Record<BiomeId, string>,
    cursors: [0, 1, 2, 3, 4, 5].map((i) => v(`--cursor-${i}`)),
    cursorInk: v('--cursor-ink'),
    fontUi: v('--fonte-texto'),
  };
}

/** O que a camada de ladrilhos oferece ao desenho (ver `tiles.ts`). */
export interface TileSource {
  draw(ctx: CanvasRenderingContext2D, cam: Camera, w: number, h: number, dpr: number): void;
}

/** Pincelada em andamento: células tocadas e o bioma (null = borracha). */
export interface StrokePreview {
  readonly cells: readonly Cell[];
  readonly biome: BiomeId | null;
}

export interface Scene {
  readonly camera: Camera;
  readonly width: number;
  readonly height: number;
  readonly level: number;
  /** O hexágono que o pincel vai pintar, sob o mouse; null com as outras ferramentas. */
  readonly hover: Cell | null;
  /** Mapa em pixel art; null quando não há gerador. */
  readonly tiles: TileSource | null;
  /** A grade do nível ativo, quando a pessoa liga. */
  readonly grid: boolean;
  /** O ponto em que a pessoa clicou para ver o que há (o alfinete). */
  readonly pin: Point | null;
  readonly stroke: StrokePreview | null;
  /** Nomes de lugares (entidades "label") e o selecionado. */
  readonly labels: readonly PlaceLabel[];
  readonly selectedLabel: string | null;
  /** X6b: onde está o mouse de cada pessoa que está no mundo agora (no espaço do mundo). */
  readonly cursors: readonly OtherCursor[];
}

/** O cursor de outra pessoa: o ponto no mundo, o nome e a cor (já pela regra `paraATela`; `null` = a cor padrão). */
export interface OtherCursor {
  readonly x: number;
  readonly y: number;
  readonly nome: string;
  readonly cor: string | null;
}

export interface DrawStats {
  /** Caixas dos nomes desenhados (para clicar e selecionar). */
  readonly labelBoxes: readonly LabelBox[];
}

export interface PlaceLabel {
  readonly id: string;
  /** Posição no mundo (m). */
  readonly x: number;
  readonly y: number;
  readonly name: string;
  readonly category: string;
  /** Nível ativo quando o nome foi criado: define a faixa de zoom em que aparece. */
  readonly level: number;
}

export interface LabelBox {
  readonly id: string;
  readonly x0: number;
  readonly y0: number;
  readonly x1: number;
  readonly y1: number;
}

/** Estilo de letra por tipo de lugar, como nos mapas: água em itálico azul, relevo em maiúsculas espaçadas. */
const LABEL_STYLE: Readonly<Record<string, { size: number; italic: boolean; upper: boolean; weight: number; spacing: number; color: string }>> = {
  region: { size: 28, italic: false, upper: true, weight: 700, spacing: 0.22, color: '#2b2a33' },
  sea: { size: 25, italic: true, upper: false, weight: 600, spacing: 0.08, color: '#16395c' },
  lake: { size: 19, italic: true, upper: false, weight: 600, spacing: 0.04, color: '#1b4a70' },
  river: { size: 16, italic: true, upper: false, weight: 600, spacing: 0.04, color: '#1b4a70' },
  forest: { size: 19, italic: true, upper: false, weight: 600, spacing: 0.04, color: '#1c3a1d' },
  mountain: { size: 15, italic: false, upper: true, weight: 700, spacing: 0.1, color: '#3b2b20' },
  range: { size: 20, italic: false, upper: true, weight: 700, spacing: 0.28, color: '#3b2b20' },
  city: { size: 20, italic: false, upper: false, weight: 700, spacing: 0.02, color: '#2b2a33' },
  building: { size: 15, italic: false, upper: false, weight: 700, spacing: 0, color: '#2b2a33' },
};

/** O nome só aparece na faixa de zoom em que foi criado: até 3 níveis mais perto e 3 mais longe. */
const LABEL_REACH = 3;

const MAX_CELLS = 20000;

/** Hash inteiro (só para a textura do papel). */
function hash2(x: number, y: number): number {
  let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

function makePaper(size: number): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d')!;
  const img = g.createImageData(size, size);
  const cellSize = 16;
  const n = size / cellSize;
  const lattice = (i: number, j: number): number => hash2(((i % n) + n) % n, ((j % n) + n) % n);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      // Manchas suaves (ruído de valor que se repete sem emenda) + grão fino + fibras horizontais.
      const fx = x / cellSize;
      const fy = y / cellSize;
      const i = Math.floor(fx);
      const j = Math.floor(fy);
      const u = fx - i;
      const w = fy - j;
      const su = u * u * (3 - 2 * u);
      const sw = w * w * (3 - 2 * w);
      const a = lattice(i, j) + (lattice(i + 1, j) - lattice(i, j)) * su;
      const b = lattice(i, j + 1) + (lattice(i + 1, j + 1) - lattice(i, j + 1)) * su;
      const blot = a + (b - a) * sw;
      const grain = hash2(x, y);
      const fibre = hash2(Math.floor(x / 7), y) > 0.985 ? 0.5 : 0;
      const value = (blot - 0.5) * 0.9 + (grain - 0.5) * 0.6 + fibre;
      const k = (y * size + x) * 4;
      const shade = value < 0 ? 0 : 255;
      img.data[k] = shade;
      img.data[k + 1] = shade;
      img.data[k + 2] = shade;
      img.data[k + 3] = Math.min(255, Math.abs(value) * 90);
    }
  }
  g.putImageData(img, 0, 0);
  return c;
}

export class Renderer {
  private readonly ctx: CanvasRenderingContext2D;
  private readonly paper: HTMLCanvasElement;
  private dpr = 1;
  /** Mundo → tela do quadro atual (seno e cosseno calculados uma vez por quadro). */
  private toScreen: (p: Point) => Point = (p) => p;
  /** Cantos de um hexágono de cada nível em volta da origem (iguais para todas as células do nível). */
  private readonly cornerOffsets = new Map<number, Point[]>();

  constructor(private readonly canvas: HTMLCanvasElement) {
    this.ctx = canvas.getContext('2d')!;
    this.paper = makePaper(256);
  }

  resize(width: number, height: number, dpr: number): void {
    this.dpr = dpr;
    this.canvas.width = Math.max(1, Math.round(width * dpr));
    this.canvas.height = Math.max(1, Math.round(height * dpr));
  }

  draw(scene: Scene, theme: Theme): DrawStats {
    const { ctx } = this;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    const { camera, width: w, height: h } = scene;
    const cos = Math.cos(camera.rotation);
    const sin = Math.sin(camera.rotation);
    this.toScreen = (p) => {
      const dx = p.x - camera.cx;
      const dy = p.y - camera.cy;
      return { x: w / 2 + (dx * cos + dy * sin) * camera.scale, y: h / 2 + (dy * cos - dx * sin) * camera.scale };
    };
    this.drawPaper(scene, theme);

    if (scene.tiles) {
      scene.tiles.draw(ctx, camera, w, h, this.dpr);
      ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    }
    if (scene.grid) this.strokeCells(scene, this.visibleCells(scene, scene.level), theme.grid, 1);
    if (scene.stroke) this.drawStroke(theme, scene.stroke);
    if (scene.hover) this.drawBrush(scene, theme, scene.hover);
    this.drawVignette(scene, theme);
    const labelBoxes = this.drawLabels(scene, theme);
    if (scene.pin) this.drawPin(theme, scene.pin);
    this.drawCursors(scene, theme);
    return { labelBoxes };
  }

  /** O alcance do pincel: claro com contorno escuro, para ler sobre qualquer terreno. */
  private drawBrush(scene: Scene, theme: Theme, c: Cell): void {
    this.strokeCells(scene, [c], 'rgba(16, 32, 31, 0.55)', 5);
    this.strokeCells(scene, [c], theme.hover, 2.5);
  }

  /** O alfinete do lugar clicado, com a ponta no ponto. */
  private drawPin(theme: Theme, at: Point): void {
    const { ctx } = this;
    const p = this.toScreen(at);
    ctx.save();
    ctx.translate(p.x, p.y);
    ctx.beginPath();
    ctx.ellipse(0, 0, 6, 2.5, 0, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(0, 0, 0, 0.35)';
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(-9, -17);
    ctx.arc(0, -22, 10.5, Math.PI * 0.85, Math.PI * 0.15);
    ctx.closePath();
    ctx.lineJoin = 'round';
    ctx.lineWidth = 4;
    ctx.strokeStyle = theme.paper;
    ctx.stroke();
    ctx.fillStyle = theme.accent;
    ctx.fill();
    ctx.beginPath();
    ctx.arc(0, -22, 4, 0, Math.PI * 2);
    ctx.fillStyle = theme.paper;
    ctx.fill();
    ctx.restore();
  }

  /** Os cursores dos outros (X6b): uma seta da cor da pessoa e o nome numa etiqueta. */
  private drawCursors(scene: Scene, theme: Theme): void {
    if (scene.cursors.length === 0) return;
    const { ctx } = this;
    ctx.save();
    ctx.font = `600 12px ${theme.fontUi}`;
    ctx.textBaseline = 'middle';
    ctx.lineJoin = 'round';
    for (const c of scene.cursors) {
      const p = this.toScreen({ x: c.x, y: c.y });
      if (p.x < -20 || p.y < -20 || p.x > scene.width + 20 || p.y > scene.height + 20) continue;
      const cor = c.cor ?? theme.cursors[0] ?? theme.accent;
      ctx.beginPath();
      ctx.moveTo(p.x, p.y);
      ctx.lineTo(p.x, p.y + 17);
      ctx.lineTo(p.x + 4.5, p.y + 12.5);
      ctx.lineTo(p.x + 11.5, p.y + 12);
      ctx.closePath();
      ctx.lineWidth = 2;
      ctx.strokeStyle = theme.cursorInk;
      ctx.stroke();
      ctx.fillStyle = cor;
      ctx.fill();
      if (!c.nome) continue;
      const w = ctx.measureText(c.nome).width + 10;
      const x = p.x + 10;
      const y = p.y + 16;
      ctx.fillStyle = cor;
      ctx.beginPath();
      ctx.roundRect(x, y, w, 18, 4);
      ctx.fill();
      ctx.fillStyle = theme.cursorInk;
      ctx.fillText(c.nome, x + 5, y + 9.5);
    }
    ctx.restore();
  }

  /**
   * Nomes de lugares. Cada nome aparece na faixa de zoom em que foi criado (de 3 níveis mais perto
   * a 3 mais longe), crescendo quando se afasta, como num mapa de verdade; halo da cor do papel.
   */
  private drawLabels(scene: Scene, theme: Theme): LabelBox[] {
    const { ctx } = this;
    const boxes: LabelBox[] = [];
    ctx.save();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (const l of scene.labels) {
      const d = l.level - scene.level;
      if (Math.abs(d) > LABEL_REACH) continue;
      const st = LABEL_STYLE[l.category] ?? LABEL_STYLE['region']!;
      const size = st.size * Math.min(2, Math.max(0.75, 1 + d * 0.22));
      const p = this.toScreen({ x: l.x, y: l.y });
      if (p.x < -400 || p.y < -100 || p.x > scene.width + 400 || p.y > scene.height + 100) continue;
      const text = st.upper ? l.name.toLocaleUpperCase() : l.name;
      ctx.font = `${st.italic ? 'italic ' : ''}${st.weight} ${size.toFixed(1)}px ${theme.fontDisplay}`;
      (ctx as CanvasRenderingContext2D & { letterSpacing?: string }).letterSpacing = `${(st.spacing * size).toFixed(1)}px`;
      // Contraste sobre qualquer terreno (mata escura, mar, neve) e nos dois temas: halo claro fixo,
      // largo e com brilho suave por fora, e tinta escura por cima (como os rótulos dos mapas impressos).
      ctx.globalAlpha = Math.abs(d) === LABEL_REACH ? 0.8 : 1;
      ctx.lineJoin = 'round';
      ctx.shadowColor = 'rgba(250, 245, 232, 0.9)';
      ctx.shadowBlur = Math.max(4, size * 0.45);
      ctx.lineWidth = Math.max(4, size * 0.42);
      ctx.strokeStyle = 'rgba(250, 245, 232, 0.94)';
      ctx.strokeText(text, p.x, p.y);
      ctx.shadowBlur = 0;
      ctx.shadowColor = 'transparent';
      ctx.fillStyle = st.color;
      ctx.fillText(text, p.x, p.y);
      const w = ctx.measureText(text).width;
      const box = { id: l.id, x0: p.x - w / 2 - 4, y0: p.y - size * 0.7, x1: p.x + w / 2 + 4, y1: p.y + size * 0.7 };
      if (l.id === scene.selectedLabel) {
        ctx.globalAlpha = 1;
        ctx.setLineDash([4, 3]);
        ctx.lineWidth = 1.5;
        ctx.strokeStyle = theme.accent;
        ctx.strokeRect(box.x0, box.y0, box.x1 - box.x0, box.y1 - box.y0);
        ctx.setLineDash([]);
      }
      boxes.push(box);
    }
    ctx.restore();
    return boxes;
  }

  private drawPaper(scene: Scene, theme: Theme): void {
    const { ctx } = this;
    ctx.fillStyle = theme.paper;
    ctx.fillRect(0, 0, scene.width, scene.height);
    const pattern = ctx.createPattern(this.paper, 'repeat');
    if (pattern && theme.grain > 0) {
      ctx.globalAlpha = theme.grain;
      ctx.fillStyle = pattern;
      ctx.fillRect(0, 0, scene.width, scene.height);
      ctx.globalAlpha = 1;
    }
  }

  private drawVignette(scene: Scene, theme: Theme): void {
    const { ctx } = this;
    const r = Math.hypot(scene.width, scene.height) / 2;
    const g = ctx.createRadialGradient(scene.width / 2, scene.height / 2, r * 0.55, scene.width / 2, scene.height / 2, r);
    g.addColorStop(0, 'transparent');
    g.addColorStop(1, theme.vignette);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, scene.width, scene.height);
  }

  private visibleCells(scene: Scene, level: number): Cell[] {
    const margin = spacing(level) * scene.camera.scale;
    const { width: w, height: h, camera } = scene;
    const corners = [
      { x: -margin, y: -margin },
      { x: w + margin, y: -margin },
      { x: -margin, y: h + margin },
      { x: w + margin, y: h + margin },
    ].map((p) => axialAt(level, screenToWorld(camera, w, h, p)));
    const qMin = Math.floor(Math.min(...corners.map((c) => c.q))) - 1;
    const qMax = Math.ceil(Math.max(...corners.map((c) => c.q))) + 1;
    const rMin = Math.floor(Math.min(...corners.map((c) => c.r))) - 1;
    const rMax = Math.ceil(Math.max(...corners.map((c) => c.r))) + 1;
    if ((qMax - qMin + 1) * (rMax - rMin + 1) > MAX_CELLS * 4) return [];
    const out: Cell[] = [];
    for (let r = rMin; r <= rMax; r++) {
      for (let q = qMin; q <= qMax; q++) {
        const c = cell(level, q, r);
        const s = this.toScreen(cellCenter(c));
        if (s.x > -margin && s.x < w + margin && s.y > -margin && s.y < h + margin) out.push(c);
      }
    }
    return out.length > MAX_CELLS ? out.slice(0, MAX_CELLS) : out;
  }

  /** Cantos da célula na tela: centro + cantos do hexágono do nível em volta da origem. */
  private corners(c: Cell): Point[] {
    let offsets = this.cornerOffsets.get(c.level);
    if (!offsets) {
      offsets = cellVertices(cell(c.level, 0, 0));
      this.cornerOffsets.set(c.level, offsets);
    }
    const center = cellCenter(c);
    return offsets.map((o) => this.toScreen({ x: center.x + o.x, y: center.y + o.y }));
  }

  private hexPath(_scene: Scene | null, c: Cell, path: Path2D = new Path2D()): Path2D {
    const pts = this.corners(c);
    path.moveTo(pts[0]!.x, pts[0]!.y);
    for (let i = 1; i < 6; i++) path.lineTo(pts[i]!.x, pts[i]!.y);
    path.closePath();
    return path;
  }

  /** Prévia da pincelada até os ladrilhos novos chegarem: células na cor do bioma (ou tracejadas, na borracha). */
  private drawStroke(theme: Theme, stroke: StrokePreview): void {
    const path = new Path2D();
    for (const c of stroke.cells) this.hexPath(null, c, path);
    const { ctx } = this;
    ctx.save();
    if (stroke.biome) {
      ctx.globalAlpha = 0.62;
      ctx.fillStyle = theme.biomes[stroke.biome];
      ctx.fill(path);
      ctx.globalAlpha = 0.9;
      ctx.strokeStyle = theme.paper;
      ctx.lineWidth = 1.2;
      ctx.stroke(path);
    } else {
      ctx.setLineDash([5, 4]);
      ctx.strokeStyle = theme.erase;
      ctx.lineWidth = 2;
      ctx.stroke(path);
    }
    ctx.restore();
  }

  private strokeCells(scene: Scene, cells: readonly Cell[], color: string, width: number): void {
    const path = new Path2D();
    for (const c of cells) this.hexPath(scene, c, path);
    const { ctx } = this;
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.lineJoin = 'round';
    ctx.stroke(path);
  }
}
