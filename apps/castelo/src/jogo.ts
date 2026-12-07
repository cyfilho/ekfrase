// SPDX-License-Identifier: MPL-2.0

/**
 * O passeio: só a pessoa anda (DEC-P005). Teclado (setas ou WASD; Enter ou espaço para usar) ou
 * toque/clique no destino: o caminho é achado sozinho. Cenas: o pátio do castelo e o interior de
 * cada torre aberta (DEC-P040). Na frente de cada torre há um TAPETE com o nome dela, no chão (a
 * pessoa passa por cima). Pisar na porta de saída de um interior volta ao pátio. Objetos e pessoas
 * são desenhados pela linha do pé: quem está mais embaixo fica na frente (dá para passar atrás de
 * uma árvore ou de uma torre).
 */
import { T, desenharCenario, type Cenario } from './arte';
import { desenharChamas } from './fogo';
import { LUAR_DENTRO } from './chao';
import { PORTA_CASTELO, QUADROS_DA_PORTA, portaAbrindo } from './castelo-fora';
import { CENAS, TIPOS_DE_ASSENTO, altura, assentoEm, assentosDe, caminho, ladrilho, largura, livre, maisPerto, naEscada, objetoEm, type Assento, type Cena, type Objeto, type Ponto } from './mundo';
import { ANFITRIA, BIBLIOTECARIA, GUARDIA, PE_X, PE_Y, QH, QW, VIAJANTE, ZELADOR, quadros, quadrosSentado, sombraDaPessoa, type Direcao, type Roupa } from './pessoas';
import type { Figura } from './arte';

/**
 * Qual dos 6 quadros de `pessoas.ts` desenhar. Andando: o ciclo 1-2-3-4 (com `prefers-reduced-motion`, só 1-0-3-0:
 * as pernas, sem o corpo subir e descer). Parado: respira (0 e, por um instante, 5, ombros e cabeça 1 px acima),
 * cada pessoa no seu ritmo (`fase`); com `prefers-reduced-motion`, fica no 0.
 */
export function quadroDaPessoa(parado: boolean, passo: number, t: number, movimento: boolean, fase = 0): number {
  if (!parado) {
    const k = Math.floor(passo) % 4;
    return movimento ? 1 + k : k % 2 === 0 ? (k === 0 ? 1 : 3) : 0;
  }
  if (!movimento) return 0;
  // um respiro a cada 2,4 s: 1,6 s com o peito baixo, 0,8 s com ele cheio
  return (t + fase) % 2.4 > 1.6 ? 5 : 0;
}

/** Quem é a guia de cada cena: a anfitriã no hall de um app, a bibliotecária, o zelador no Grande Hall, a Guardiã no pátio. */
export function roupaDaGuia(c: Cena): Roupa {
  if (c.tipo === 'hall') return ANFITRIA;
  if (c.id === 'biblioteca') return BIBLIOTECARIA;
  if (c.tipo === 'castelo') return ZELADOR;
  return GUARDIA;
}

/** Para onde cada direção anda: 0 baixo, 1 esquerda, 2 direita, 3 cima. */
const DELTA: Readonly<Record<Direcao, readonly [number, number]>> = { 0: [0, 1], 1: [-1, 0], 2: [1, 0], 3: [0, -1] };

/** Onde a pessoa estava no modo jogo (neste aparelho). */
export interface Onde {
  cena: string;
  x: number;
  y: number;
}
const CHAVE_ONDE = 'ekfrase.jogo.onde';

/** A última fileira do pátio é a saída do castelo: quem pisa nela sai. Nunca vale como "onde parou". */
function naBordaDeSaida(c: Cena, y: number): boolean {
  return c.tipo === 'patio' && y >= altura(c) - 1;
}

/**
 * Os níveis de zoom (A2-6b), em px de tela por px de arte: do de sempre (`base`: 2 no celular, 3 em tela larga, vezes a
 * densidade da tela) descendo de 1 em 1 (o pixel continua nítido) até o primeiro em que a cena inteira cabe (`cabe`);
 * se nem 1 cabe (celular pequeno, cena grande), o último é o `cabe` exato (aí o pixel deixa de ser inteiro).
 */
export function niveisDeZoom(base: number, cabe: number): number[] {
  const n = [base];
  while (n[n.length - 1]! > cabe && n[n.length - 1]! > 1) n.push(n[n.length - 1]! - 1);
  if (n[n.length - 1]! > cabe) n.push(cabe);
  return n;
}

/** Quantos níveis a pessoa afastou (0 = o de sempre), gravado neste aparelho; vale em todas as cenas. */
const CHAVE_ZOOM = 'ekfrase.jogo.zoom';
function zoomGravado(): number {
  try {
    const n = Number(localStorage.getItem(CHAVE_ZOOM) ?? 0);
    return Number.isInteger(n) && n > 0 ? Math.min(n, 12) : 0;
  } catch {
    return 0;
  }
}

export function ondeEstava(): Onde | null {
  try {
    const o = JSON.parse(localStorage.getItem(CHAVE_ONDE) ?? 'null') as Onde | null;
    return o && typeof o.cena === 'string' && Number.isInteger(o.x) && Number.isInteger(o.y) && CENAS[o.cena] && livre(CENAS[o.cena]!, o.x, o.y) && !naBordaDeSaida(CENAS[o.cena]!, o.y) ? o : null;
  } catch {
    return null;
  }
}

const ouvintesPref = new Set<(d: { onde?: Onde | null; zoom?: number }) => void>();
/** Ouve mudanças nas preferências do jogo (`onde` e `zoom`) para sincronizar no documento `pessoal`. */
export function aoMudarPreferenciaDoJogo(f: (d: { onde?: Onde | null; zoom?: number }) => void): () => void {
  ouvintesPref.add(f);
  return () => void ouvintesPref.delete(f);
}

/** Grava `onde` no `localStorage` sem notificar o núcleo (usado ao aplicar mudanças vindas de outro aparelho). */
export function gravarOndeLocal(o: Onde | null): void {
  try {
    if (o) localStorage.setItem(CHAVE_ONDE, JSON.stringify(o));
    else localStorage.removeItem(CHAVE_ONDE);
  } catch {
    // sem armazenamento: vale até fechar
  }
}

export function gravarZoomLocal(z: number): void {
  try {
    if (z > 0) localStorage.setItem(CHAVE_ZOOM, String(z));
    else localStorage.removeItem(CHAVE_ZOOM);
  } catch {
    // sem armazenamento: vale até fechar
  }
}

export function gravarOnde(o: Onde | null): void {
  gravarOndeLocal(o);
  for (const f of ouvintesPref) f({ onde: o });
}

/**
 * O objeto cujo DESENHO está no ladrilho (x, y), acima do pé dele: o telhado de uma torre (4 ladrilhos), a estante
 * (2), a estufa (2), a placa e o anfiteatro (1) e o castelo dos terrenos, cujas cinco torres sobem até a fileira 2
 * (`castelo-fora.ts`; vale a partir da 1).
 */
export function objetoPeloDesenho(c: Cena, x: number, y: number): Objeto | undefined {
  const acima = (o: Objeto) =>
    o.tipo === 'castelo' ? o.y - 1 : o.tipo === 'torre' ? 4 : o.tipo === 'estante' || o.tipo === 'estufa' ? 2 : o.tipo === 'placa' || o.tipo === 'anfiteatro' ? 1 : 0;
  return c.objetos.find((o) => o.acesso && acima(o) > 0 && x >= o.x && x < o.x + o.w && y >= o.y - acima(o) && y < o.y);
}

export type Encontro ={ tipo: 'objeto'; objeto: Objeto } | { tipo: 'guia' };
/** O que fazer ao chegar: abrir a conversa, ou sentar (X7-4). */
type AoChegar = Encontro | { tipo: 'sentar'; assento: Assento };

/** As teclas que não são do jogo: as de um campo, de um botão, do editor (CodeMirror) ou de dentro da janela do Notas. */
const FORA_DO_JOGO = 'input, select, textarea, button, a, [contenteditable], .janela-notas';

/** O tempo do deslize do ladrilho ao assento (s). */
const TEMPO_DE_SENTAR = 0.18;

const VELOCIDADE = 8; // ladrilhos por segundo (FB-0034: era 5,5, devagar demais)
/** Quanto tempo a porta do castelo leva para abrir (s). */
const TEMPO_DA_PORTA = 0.45;

export class Jogo {
  private ctx: CanvasRenderingContext2D;
  private cena: Cena;
  private cenario!: Cenario;
  private viajante!: HTMLCanvasElement[][];
  private guardia!: HTMLCanvasElement[][];
  private escala = 2;
  private pos: Ponto;
  private vx: number;
  private vy: number;
  private dir: Direcao = 3;
  private rota: Ponto[] = [];
  private aoChegar: AoChegar | null = null;
  private teclas = new Set<string>();
  private passo = 0;
  private ultimo = 0;
  private parado = true;
  private quadro = 0;
  private escuro: boolean;
  /** Tapetes (id da torre) que alguma figura cobre: calculado uma vez por cenário. */
  private cobertos = new Set<string>();
  /** O personagem de quem joga (o avatar da conta Ekfrase; sem conta, o viajante). */
  private roupa: Roupa = VIAJANTE;
  /** Quantos níveis afastado (0 = o de sempre; `niveisDeZoom`). */
  private afastado = zoomGravado();
  /** Os dedos na tela (o gesto de pinça) e a distância entre eles quando o nível mudou por último. */
  private dedos = new Map<number, { x: number; y: number }>();
  private pinca = 0;
  private roda = 0;
  /** A porta do castelo: 0 fechada … 1 aberta (abre quando a pessoa pisa na escadaria) e os quadros dela, já pintados. */
  private abertura = 0;
  private quadrosDaPorta = new Map<number, HTMLCanvasElement>();
  /** X7-4: o lugar em que a pessoa está sentada, o deslize até ele (0 → 1) e os quadros sentados (4 direções × 2). */
  private sentado: Assento | null = null;
  private deslize = 1;
  private sentadoQ: HTMLCanvasElement[][] = [];
  /** O pedaço do móvel que volta por cima de quem senta (o encosto da cadeira), achado ao sentar. */
  private figuraDaFrente: Figura | null = null;
  /** Quanto da tela a janela do Notas cobre (px de tela, à direita no PC e embaixo no celular): a pessoa fica no resto. */
  private margemTela = { direita: 0, embaixo: 0 };
  /** O toque com a pessoa sentada: só levanta ao soltar o dedo (dois dedos são a pinça, não um passo). */
  private toqueSentado: { id: number; x: number; y: number } | null = null;
  /** X7-4: a casca abre a janela do Notas (sentou, ou a tecla N) e a fecha quando a pessoa levanta. */
  aoNotas: ((sentado: boolean) => void) | null = null;
  aoLevantar: (() => void) | null = null;

  constructor(
    private tela: HTMLCanvasElement,
    escuro: boolean,
    cena: string,
    chegada: Ponto | null,
    private encontrou: (e: Encontro | null) => void,
    /** O nome de cada torre no idioma atual (tapetes: texto de verdade, não pixel art). */
    private nomeDe: (id: string) => string,
    /** Avisa a casca quando a pessoa sai de um interior (para trocar o endereço da página). */
    private trocouCena: (cena: string, entrou?: boolean) => void,
    /** O texto da placa de um objeto (as estantes da Biblioteca: a classe da CDD; as portas do hall dela), ou null. */
    private placaDe: (o: Objeto) => string | null = () => null,
  ) {
    this.ctx = tela.getContext('2d')!;
    this.escuro = escuro;
    this.cena = CENAS[cena] ?? CENAS['patio']!;
    this.pos = { ...(chegada ?? this.cena.inicio) };
    this.vx = this.pos.x;
    this.vy = this.pos.y;
    this.redesenhar();
    tela.addEventListener('pointerdown', this.tocar);
    tela.addEventListener('pointermove', this.arrastar);
    addEventListener('pointerup', this.soltarDedo);
    addEventListener('pointercancel', this.soltarDedo);
    tela.addEventListener('wheel', this.rodinha, { passive: false });
    addEventListener('keydown', this.tecla);
    addEventListener('keyup', this.solta);
    this.quadro = requestAnimationFrame(this.laco);
  }

  private redesenhar(): void {
    this.cenario = desenharCenario(this.cena, this.escuro);
    this.cobertos = new Set(this.cena.objetos.filter((o) => o.tipo === 'torre' && o.acesso && this.tapeteCoberto(o)).map((o) => o.id));
    const luar = this.cena.id === 'patio' ? 1 : LUAR_DENTRO;
    this.viajante = quadros(this.roupa, this.escuro, luar);
    this.sentadoQ = quadrosSentado(this.roupa, this.escuro, luar);
    this.guardia = quadros(roupaDaGuia(this.cena), this.escuro, luar);
    this.quadrosDaPorta.clear();
    this.figuraDaFrente = this.sentado ? this.acharFrente(this.sentado) : null;
  }

  /** Veste o personagem da conta (ou volta ao viajante, com null). */
  trocarRoupa(r: Roupa | null): void {
    const nova = r ?? VIAJANTE;
    if (JSON.stringify(nova) === JSON.stringify(this.roupa)) return;
    this.roupa = nova;
    const luar = this.cena.id === 'patio' ? 1 : LUAR_DENTRO;
    this.viajante = quadros(nova, this.escuro, luar);
    this.sentadoQ = quadrosSentado(nova, this.escuro, luar);
  }

  parar(): void {
    this.guardar();
    cancelAnimationFrame(this.quadro);
    this.tela.removeEventListener('pointerdown', this.tocar);
    this.tela.removeEventListener('pointermove', this.arrastar);
    removeEventListener('pointerup', this.soltarDedo);
    removeEventListener('pointercancel', this.soltarDedo);
    this.tela.removeEventListener('wheel', this.rodinha);
    removeEventListener('keydown', this.tecla);
    removeEventListener('keyup', this.solta);
  }

  trocarTema(escuro: boolean): void {
    if (escuro === this.escuro) return;
    this.escuro = escuro;
    this.redesenhar();
  }

  /** Muda de cena (entrar numa torre, sair dela). */
  irParaCena(id: string, chegada: Ponto | null): void {
    const c = CENAS[id];
    if (!c || c === this.cena) return;
    this.levantar();
    this.cena = c;
    this.pos = { ...(chegada ?? c.inicio) };
    this.vx = this.pos.x;
    this.vy = this.pos.y;
    this.rota = [];
    this.aoChegar = null;
    this.abertura = 0;
    this.dir = id === 'patio' ? 0 : 3;
    this.redesenhar();
    this.encontrou(null);
    this.guardar();
  }

  /**
   * A cena mudou de forma (a Biblioteca cresceu ou encolheu com o acervo): redesenha e, se o ladrilho
   * onde a pessoa está deixou de ser chão, ela volta à entrada da sala.
   */
  recarregarCena(id: string): void {
    const c = CENAS[id];
    if (!c || this.cena.id !== id) return;
    this.levantar();
    this.cena = c;
    if (!livre(c, this.pos.x, this.pos.y)) {
      this.pos = { ...c.inicio };
      this.vx = this.pos.x;
      this.vy = this.pos.y;
    }
    this.rota = [];
    this.redesenhar();
  }

  /** Guarda onde a pessoa está (cena e ladrilho): ao ligar o modo jogo de novo, ela volta para cá. */
  private guardar(): void {
    // na borda do pátio a pessoa está saindo do castelo: guardar isso a faria sair de novo ao voltar
    if (naBordaDeSaida(this.cena, this.pos.y)) return gravarOnde(null);
    // na escadaria do castelo: guarda o pé dela (voltar na soleira o faria entrar sozinho na hora)
    const e = this.escadaAqui();
    if (e?.acesso) return gravarOnde({ cena: this.cena.id, ...e.acesso });
    gravarOnde({ cena: this.cena.id, x: this.pos.x, y: this.pos.y });
  }

  /** Põe a pessoa num ladrilho na hora (só para conferir a arte em desenvolvimento). */
  posicionar(p: Ponto, dir: Direcao = 0): void {
    this.levantar();
    this.pos = { ...p };
    this.vx = p.x;
    this.vy = p.y;
    this.rota = [];
    this.dir = dir;
  }

  /**
   * Senta (X7-4): a pessoa vai do ladrilho de acesso ao assento num deslize curto, troca para o quadro sentado e a casca
   * abre a janela do Notas (`aoNotas`). Os NPCs não sentam (A3).
   */
  sentar(a: Assento): void {
    this.rota = [];
    this.aoChegar = null;
    this.teclas.clear();
    this.pos = { ...a.acesso };
    this.vx = a.acesso.x;
    this.vy = a.acesso.y;
    this.parado = true;
    this.sentado = a;
    this.dir = a.dir;
    this.deslize = this.movimento ? 0 : 1;
    this.figuraDaFrente = this.acharFrente(a);
    this.encontrou(null);
    this.guardar();
    this.aoNotas?.(true);
  }

  /** Levanta (uma seta, um toque fora do banco, a janela que fechou): volta ao ladrilho de acesso, em pé. */
  levantar(): void {
    const a = this.sentado;
    if (!a) return;
    this.sentado = null;
    this.figuraDaFrente = null;
    this.toqueSentado = null;
    this.pos = { ...a.acesso };
    this.vx = a.acesso.x;
    this.vy = a.acesso.y;
    this.guardar();
    this.aoLevantar?.();
  }

  /** Está sentada? (a casca diz "Levantar" ou "Fechar" na janela) */
  get estaSentado(): boolean {
    return this.sentado !== null;
  }

  /** Quanto da tela a janela do Notas cobre (px de tela): a câmera põe a pessoa no resto. */
  margem(m: { direita: number; embaixo: number }): void {
    this.margemTela = { direita: Math.max(0, m.direita), embaixo: Math.max(0, m.embaixo) };
  }

  /** A figura do móvel que tem o pedaço que volta por cima de quem senta (o encosto da cadeira da mesa de leitura). */
  private acharFrente(a: Assento): Figura | null {
    const f = a.frente;
    if (!f || !this.cenario) return null;
    let melhor: Figura | null = null;
    for (const g of this.cenario.figuras) {
      if (g.base > a.base || g.x > f.x || g.y > f.y || g.x + g.w < f.x + f.w || g.y + g.h < f.y + f.h) continue;
      if (!melhor || g.base >= melhor.base) melhor = g;
    }
    return melhor;
  }

  /** Vai até um lugar (usado também pela lista de lugares: "levar até lá"). */
  irPara(alvo: Ponto, encontro: AoChegar | null): void {
    // o castelo dos terrenos não conversa: a pessoa sobe a escadaria até a soleira e entra sozinha (A2-6b)
    const o = encontro?.tipo === 'objeto' ? encontro.objeto : undefined;
    if (o?.escada && o.cena) {
      alvo = { x: o.acesso?.x ?? o.escada.x, y: o.escada.y };
      encontro = null;
    }
    if (alvo.x === this.pos.x && alvo.y === this.pos.y) {
      if (encontro?.tipo === 'sentar') this.sentar(encontro.assento);
      else this.encontrou(encontro);
      return;
    }
    const rota = caminho(this.cena, this.pos, alvo);
    if (rota.length === 0) return;
    this.rota = rota;
    this.aoChegar = encontro;
    this.encontrou(null);
  }

  private tocar = (ev: PointerEvent): void => {
    // o primeiro dedo de um toque novo: esquece algum que ficou para trás (solto fora da tela)
    if (ev.isPrimary) this.dedos.clear();
    this.dedos.set(ev.pointerId, { x: ev.clientX, y: ev.clientY });
    if (this.dedos.size >= 2) {
      // o segundo dedo: é a pinça (zoom), não um passo; o caminho do primeiro dedo também para
      this.pinca = this.distanciaDosDedos();
      this.rota = [];
      this.aoChegar = null;
      this.toqueSentado = null;
      return;
    }
    // sentada, a pessoa só levanta quando o dedo sai sem ter virado pinça (`soltarDedo`)
    if (this.sentado) {
      this.toqueSentado = { id: ev.pointerId, x: ev.clientX, y: ev.clientY };
      return;
    }
    this.tocarEm(ev.clientX, ev.clientY);
  };

  /** O toque num ponto da tela: vai até lá (o objeto, a guia, o banco para sentar, o chão). */
  private tocarEm(cx: number, cy: number): void {
    const r = this.tela.getBoundingClientRect();
    const cam = this.camera();
    const dpr = devicePixelRatio || 1;
    const ax = ((cx - r.left) * dpr) / this.escala + cam.x * T;
    const ay = ((cy - r.top) * dpr) / this.escala + cam.y * T;
    const x = Math.floor(ax / T);
    const y = Math.floor(ay / T);
    const o = objetoEm(this.cena, x, y) ?? this.objetoPeloDesenho(x, y) ?? this.assentoPeloDesenho(ax, ay);
    if (this.sentado) {
      // tocar no próprio banco não levanta; noutro lugar, levanta e vai
      if (o?.id === this.sentado.objeto) return;
      this.levantar();
    }
    if (o?.acesso) return this.irPara(o.acesso, { tipo: 'objeto', objeto: o });
    if (o && TIPOS_DE_ASSENTO.includes(o.tipo)) {
      // um banco, uma carteira, a mesa de leitura: o lugar mais perto do toque
      const lugares = assentosDe(this.cena, o);
      const a = lugares.sort((p, q) => Math.hypot(p.x - ax, p.y - 16 - ay) - Math.hypot(q.x - ax, q.y - 16 - ay))[0];
      if (a) return this.irPara(a.acesso, { tipo: 'sentar', assento: a });
    }
    const g = this.cena.guia;
    if (g && x === g.x && (y === g.y || y === g.y - 1)) {
      const perto = maisPerto(this.cena, g, this.pos);
      if (perto) this.irPara(perto, { tipo: 'guia' });
      return;
    }
    if (livre(this.cena, x, y)) this.irPara({ x, y }, null);
    else {
      const perto = maisPerto(this.cena, { x, y }, this.pos);
      if (perto) this.irPara(perto, null);
    }
  }

  /** O móvel de sentar cujo desenho sobe acima do pé (o encosto do banco, o tampo da carteira) no ponto (px de arte). */
  private assentoPeloDesenho(ax: number, ay: number): Objeto | undefined {
    return this.cena.objetos.find((o) => TIPOS_DE_ASSENTO.includes(o.tipo) && !o.acesso && ax >= o.x * T && ax < (o.x + o.w) * T && ay >= o.y * T - 12 && ay < o.y * T);
  }

  private distanciaDosDedos(): number {
    const [a, b] = [...this.dedos.values()];
    return a && b ? Math.hypot(a.x - b.x, a.y - b.y) : 0;
  }

  /** A pinça: abrir os dedos aproxima, fechar afasta (um nível a cada 30% de diferença). */
  private arrastar = (ev: PointerEvent): void => {
    if (!this.dedos.has(ev.pointerId)) return;
    this.dedos.set(ev.pointerId, { x: ev.clientX, y: ev.clientY });
    if (this.dedos.size < 2 || !this.pinca) return;
    const d = this.distanciaDosDedos();
    if (d > this.pinca * 1.3) {
      this.zoom(1);
      this.pinca = d;
    } else if (d < this.pinca / 1.3) {
      this.zoom(-1);
      this.pinca = d;
    }
  };

  private soltarDedo = (ev: PointerEvent): void => {
    this.dedos.delete(ev.pointerId);
    if (this.dedos.size < 2) this.pinca = 0;
    const t = this.toqueSentado;
    if (t && t.id === ev.pointerId) {
      this.toqueSentado = null;
      if (Math.hypot(ev.clientX - t.x, ev.clientY - t.y) < 12) this.tocarEm(t.x, t.y);
    }
  };

  /** A rodinha do mouse (e a pinça do touchpad, que chega como rodinha com Ctrl): para baixo afasta. */
  private rodinha = (ev: WheelEvent): void => {
    ev.preventDefault();
    this.roda += ev.deltaY;
    if (Math.abs(this.roda) < 80) return;
    this.zoom(this.roda > 0 ? -1 : 1);
    this.roda = 0;
  };

  /** Os níveis de zoom desta cena nesta tela (`niveisDeZoom`). */
  private niveis(): number[] {
    const dpr = devicePixelRatio || 1;
    const base = Math.max(1, Math.round((this.tela.clientWidth >= 900 ? 3 : 2) * dpr));
    const w = Math.round(this.tela.clientWidth * dpr);
    const hh = Math.round(this.tela.clientHeight * dpr);
    if (!w || !hh) return [base];
    return niveisDeZoom(base, Math.min(w / (largura(this.cena) * T), hh / (altura(this.cena) * T)));
  }

  /**
   * Aproxima (+1) ou afasta (-1) um nível: afastar até caber a cena inteira; aproximar até o de sempre. O nível fica
   * gravado neste aparelho e vale nas outras cenas. Devolve se mudou.
   */
  zoom(d: number): boolean {
    const max = this.niveis().length - 1;
    const atual = Math.min(this.afastado, max);
    const novo = Math.min(max, Math.max(0, atual - Math.sign(d)));
    this.afastado = novo;
    gravarZoomLocal(novo);
    if (novo !== atual) for (const f of ouvintesPref) f({ zoom: novo });
    return novo !== atual;
  }

  /** Dá para aproximar ou afastar mais daqui? */
  podeZoom(): { mais: boolean; menos: boolean } {
    const max = this.niveis().length - 1;
    const atual = Math.min(this.afastado, max);
    return { mais: atual > 0, menos: atual < max };
  }

  /** A escadaria (de um objeto da cena) em que a pessoa está, se estiver numa. */
  private escadaAqui(): Objeto | undefined {
    return this.cena.objetos.find((o) => naEscada(o, this.pos.x, this.pos.y));
  }

  /** Tocar no desenho acima do pé (o telhado de uma torre, as torres do castelo) também vale como tocar no objeto. */
  private objetoPeloDesenho(x: number, y: number): Objeto | undefined {
    return objetoPeloDesenho(this.cena, x, y);
  }

  private tecla = (ev: KeyboardEvent): void => {
    // o editor do Notas é `contenteditable`: sem isto, o W/A/S/D andaria e o preventDefault comeria a escrita
    if ((ev.target as HTMLElement | null)?.closest?.(FORA_DO_JOGO)) return;
    const k = ev.key.toLowerCase();
    if (['arrowup', 'arrowdown', 'arrowleft', 'arrowright', 'w', 'a', 's', 'd'].includes(k)) {
      ev.preventDefault();
      // sentada, uma seta levanta (e, segurando, anda)
      this.levantar();
      this.teclas.add(k);
      this.rota = [];
    } else if (k === 'n' && !ev.ctrlKey && !ev.altKey && !ev.metaKey && !document.querySelector('.dialogo')) {
      // N: a janela do Notas (sentada ou em pé)
      if (!this.aoNotas) return;
      ev.preventDefault();
      this.aoNotas(Boolean(this.sentado));
    } else if (k === '+' || k === '=' || k === '-' || k === '_') {
      // + aproxima, - afasta (o = e o _ são as mesmas teclas sem Shift e com ele)
      ev.preventDefault();
      this.zoom(k === '+' || k === '=' ? 1 : -1);
    } else if (k === 'enter' || k === ' ') {
      // com uma conversa aberta, o Enter é dela (aperta o botão principal)
      if (document.querySelector('.dialogo')) return;
      const e = this.encontroAqui();
      if (e) {
        ev.preventDefault();
        this.encontrou(e);
        return;
      }
      // na frente de um banco (ou de uma carteira): senta
      const a = !this.sentado && this.parado ? assentoEm(this.cena, this.pos) : undefined;
      if (a) {
        ev.preventDefault();
        this.sentar(a);
      }
    }
  };

  private solta = (ev: KeyboardEvent): void => {
    this.teclas.delete(ev.key.toLowerCase());
  };

  /**
   * O que a pessoa pode usar de onde está: o objeto cujo acesso é aqui, ou o objeto largo (a porta
   * grande, uma torre, uma mesa) que está bem na frente dela, na mesma fileira do acesso; ou a guia ao lado.
   */
  private encontroAqui(): Encontro | null {
    const o = this.cena.objetos.find((x) => x.acesso && x.acesso.x === this.pos.x && x.acesso.y === this.pos.y);
    if (o) return { tipo: 'objeto', objeto: o };
    const [dx, dy] = DELTA[this.dir];
    const f = objetoEm(this.cena, this.pos.x + dx, this.pos.y + dy);
    // FB-0035: a passagem (2 de altura) se usa das duas fileiras dela, de lado
    const dasFileiras = f?.papel === 'area' && dx !== 0 && this.pos.y >= f.y && this.pos.y < f.y + f.h;
    if (f?.acesso && (f.acesso.y === this.pos.y || dasFileiras)) return { tipo: 'objeto', objeto: f };
    const g = this.cena.guia;
    if (g && Math.abs(this.pos.x - g.x) + Math.abs(this.pos.y - g.y) === 1) return { tipo: 'guia' };
    return null;
  }

  /**
   * A câmera (em ladrilhos): a pessoa no meio do que está à vista. Com a janela do Notas aberta (`margem`), o "à vista" é
   * o que ela não cobre: a pessoa fica à esquerda dela (PC) ou acima (celular); a cena pode passar da borda por baixo da janela.
   */
  private camera(): Ponto {
    const vw = this.tela.width / this.escala / T;
    const vh = this.tela.height / this.escala / T;
    const k = (devicePixelRatio || 1) / this.escala / T;
    const uw = Math.max(1, vw - this.margemTela.direita * k);
    const uh = Math.max(1, vh - this.margemTela.embaixo * k);
    const L = largura(this.cena);
    const A = altura(this.cena);
    // sentada, o meio é o do quadro sentado (o mesmo ponto do corpo que o de pé: 6 px acima do pé)
    const a = this.sentado;
    const tx = a ? a.x / T : this.vx + 0.5;
    const ty = a ? (a.y - 6) / T : this.vy + 0.5;
    const cx = Math.min(Math.max(tx - uw / 2, 0), Math.max(0, L - uw));
    const cy = Math.min(Math.max(ty - uh / 2, 0), Math.max(0, A - uh));
    return { x: L < uw ? (L - uw) / 2 : cx, y: A < uh ? (A - uh) / 2 : cy };
  }

  private laco = (agora: number): void => {
    const dt = Math.min(0.05, (agora - (this.ultimo || agora)) / 1000);
    this.ultimo = agora;
    this.mover(dt);
    this.desenhar();
    this.quadro = requestAnimationFrame(this.laco);
  };

  private mover(dt: number): void {
    if (this.sentado) {
      // sentada: só o deslize até o assento (as teclas de andar levantam antes, em `tecla`)
      this.deslize = Math.min(1, this.deslize + dt / TEMPO_DE_SENTAR);
      this.abertura = 0;
      return;
    }
    // a porta do castelo abre quando a pessoa pisa na escadaria e fecha quando ela desce (sem animar, com menos movimento)
    const subindo = this.escadaAqui();
    const alvo = subindo?.cena ? 1 : 0;
    if (!this.movimento) this.abertura = alvo;
    else if (this.abertura !== alvo) this.abertura = Math.min(1, Math.max(0, this.abertura + (alvo ? 1 : -1) * (dt / TEMPO_DA_PORTA)));
    const chegou = Math.abs(this.vx - this.pos.x) < 1e-3 && Math.abs(this.vy - this.pos.y) < 1e-3;
    if (chegou) {
      // desceu a estrada até a borda do mapa: sai do castelo (volta à página inicial do Ekfrase)
      if (this.cena.tipo === 'patio' && this.pos.y >= altura(this.cena) - 1) {
        this.rota = [];
        this.teclas.clear();
        this.trocouCena('');
        return;
      }
      // pisou na saída de um interior: volta ao pátio, na frente da torre
      if (ladrilho(this.cena, this.pos.x, this.pos.y) === 'e' && this.cena.saida) {
        const s = this.cena.saida;
        this.irParaCena(s.cena, s.chegada);
        this.trocouCena(s.cena);
        return;
      }
      // chegou à soleira com a porta aberta: entra sozinho (sem conversa)
      if (subindo?.cena && subindo.escada && this.pos.y === subindo.escada.y && this.abertura >= 1 && !this.rota.length) {
        const destino = subindo.cena;
        this.teclas.clear();
        this.irParaCena(destino, subindo.chegada ?? null);
        this.trocouCena(destino, true);
        return;
      }
      let prox: Ponto | undefined;
      if (this.rota.length) prox = this.rota.shift();
      else {
        const k = this.teclas;
        const d = k.has('arrowup') || k.has('w') ? [0, -1] : k.has('arrowdown') || k.has('s') ? [0, 1] : k.has('arrowleft') || k.has('a') ? [-1, 0] : k.has('arrowright') || k.has('d') ? [1, 0] : null;
        if (d) {
          this.dir = d[1] === 1 ? 0 : d[0] === -1 ? 1 : d[0] === 1 ? 2 : 3;
          const q = { x: this.pos.x + d[0]!, y: this.pos.y + d[1]! };
          if (livre(this.cena, q.x, q.y)) prox = q;
          else {
            const e = this.encontroAqui();
            if (e) this.encontrou(e); // empurrar o objeto (porta, mesa, lousa) abre a conversa
          }
        }
      }
      if (prox) {
        // FB-0041: quem se afasta fecha a mensagem aberta (em todo lugar)
        if (this.parado) this.encontrou(null);
        this.dir = prox.y > this.pos.y ? 0 : prox.x < this.pos.x ? 1 : prox.x > this.pos.x ? 2 : 3;
        this.pos = prox;
        this.parado = false;
      } else if (!this.parado) {
        this.parado = true;
        this.guardar();
        if (this.aoChegar) {
          const e = this.aoChegar;
          this.aoChegar = null;
          if (e.tipo === 'sentar') this.sentar(e.assento);
          else {
            if (e.tipo === 'objeto') this.dir = 3;
            this.encontrou(e);
          }
        }
      }
    }
    const passo = VELOCIDADE * dt;
    const dx = this.pos.x - this.vx;
    const dy = this.pos.y - this.vy;
    this.vx += Math.sign(dx) * Math.min(Math.abs(dx), passo);
    this.vy += Math.sign(dy) * Math.min(Math.abs(dy), passo);
    if (!this.parado) this.passo += dt * 14;
  }

  private desenhar(): void {
    const c = this.ctx;
    const dpr = devicePixelRatio || 1;
    const w = Math.round(this.tela.clientWidth * dpr);
    const h = Math.round(this.tela.clientHeight * dpr);
    if (this.tela.width !== w || this.tela.height !== h) {
      this.tela.width = w;
      this.tela.height = h;
    }
    // pixel de arte = 2 px de tela no celular (ladrilho de 32 px, DEC-P006) e 3 px em telas largas; afastado, os
    // níveis de `niveisDeZoom` (inteiros enquanto der)
    const niveis = this.niveis();
    this.escala = niveis[Math.min(this.afastado, niveis.length - 1)]!;
    c.imageSmoothingEnabled = false;
    c.fillStyle = this.cena.id === 'patio' ? (this.escuro ? '#0d1a14' : '#2a4220') : this.escuro ? '#0f0c14' : '#2a2230';
    c.fillRect(0, 0, w, h);
    const cam = this.camera();
    const ox = Math.round(cam.x * T);
    const oy = Math.round(cam.y * T);
    const mundo = () => {
      c.save();
      c.scale(this.escala, this.escala);
      c.translate(-ox, -oy);
    };
    mundo();
    c.drawImage(this.cenario.chao, 0, 0);
    this.lago(c, performance.now() / 1000, ox, oy, w / this.escala, h / this.escala);
    // as chamas da parede (arandelas, tochas), que se mexem a cada quadro (C2)
    desenharChamas(c, this.cenario.fogo, 0, 0, this.movimento ? performance.now() / 1000 : 0, { x: ox, y: oy, w: w / this.escala, h: h / this.escala });
    c.restore();
    // tapetes no chão (antes das pessoas: elas passam por cima)
    this.tapetes(cam, false);
    mundo();
    const vw = w / this.escala;
    const vh = h / this.escala;
    // a sombra de pixels embaixo dos pés (A2-5: o oval das referências, mais largo que o corpo)
    const sombra = sombraDaPessoa(this.escuro);
    const pessoas: { base: number; desenhar: () => void }[] = [];
    const pessoa = (q: HTMLCanvasElement, px: number, py: number) => {
      c.drawImage(sombra, Math.round(px - sombra.width / 2), Math.round(py - sombra.height / 2));
      c.drawImage(q, Math.round(px - PE_X), Math.round(py - PE_Y));
    };
    const agora = performance.now() / 1000;
    const q = quadroDaPessoa(this.parado, this.passo, agora, this.movimento);
    const s = this.sentado;
    // sentada: do ladrilho ao assento num deslize (o pé do quadro sentado vai ao ponto do assento)
    const ease = s ? 1 - (1 - this.deslize) ** 2 : 1;
    const px = s ? this.vx * T + 8 + (s.x - this.vx * T - 8) * ease : this.vx * T + 8;
    const py = s ? this.vy * T + 14 + (s.y - this.vy * T - 14) * ease : this.vy * T + 14;
    const eu = s ? this.sentadoQ[s.dir]![q === 5 ? 1 : 0]! : this.viajante[this.dir]![q]!;
    // na escadaria do castelo a pessoa fica NA FRENTE dele (o pé do castelo é mais embaixo), com a porta entre os dois
    const castelo = s ? undefined : (this.escadaAqui() ?? this.cena.objetos.find((o) => naEscada(o, Math.round(this.vx), Math.floor(this.vy))));
    const baseDela = s ? s.base : castelo ? (castelo.y + castelo.h) * T - 1 + 0.5 : this.vy * T + T - 1 + 0.5;
    const frente = s?.frente && this.figuraDaFrente;
    pessoas.push({
      base: baseDela,
      desenhar: () => {
        pessoa(eu, px, py);
        if (!frente || !s?.frente) return;
        // o encosto da cadeira volta por cima das costas
        c.save();
        c.beginPath();
        c.rect(s.frente.x, s.frente.y, s.frente.w, s.frente.h);
        c.clip();
        c.drawImage(frente.img, frente.x, frente.y);
        c.restore();
      },
    });
    const quadroDaPorta = Math.ceil(this.abertura * QUADROS_DA_PORTA - 1e-6);
    if (quadroDaPorta > 0) {
      for (const o of this.cena.objetos) {
        if (!o.escada || !o.cena) continue;
        const img = this.portaNoQuadro(quadroDaPorta);
        const x = o.x * T + (o.w * T) / 2 - PORTA_CASTELO.raio;
        const y = (o.y + o.h) * T - PORTA_CASTELO.mola - PORTA_CASTELO.raio;
        pessoas.push({ base: (o.y + o.h) * T - 1 + 0.25, desenhar: () => c.drawImage(img, x, y) });
      }
    }
    const g = this.cena.guia;
    if (g) {
      // a guardiã olha para quem chega perto
      const dg: Direcao = Math.abs(this.vx - g.x) + Math.abs(this.vy - g.y) > 4 ? 0 : this.vx < g.x - 0.5 ? 1 : this.vx > g.x + 0.5 ? 2 : this.vy < g.y ? 3 : 0;
      const qg = quadroDaPessoa(true, 0, agora, this.movimento, 1.1);
      pessoas.push({ base: g.y * T + T - 1 + 0.5, desenhar: () => pessoa(this.guardia[dg]![qg]!, g.x * T + 8, g.y * T + 14) });
    }
    pessoas.sort((a, b) => a.base - b.base);
    let i = 0;
    for (const f of this.cenario.figuras) {
      while (i < pessoas.length && pessoas[i]!.base < f.base) pessoas[i++]!.desenhar();
      if (f.x > ox + vw || f.y > oy + vh || f.x + f.w < ox || f.y + f.h < oy) continue;
      c.drawImage(f.img, f.x, f.y);
      f.anim?.(c, this.movimento ? performance.now() / 1000 : 0);
    }
    while (i < pessoas.length) pessoas[i++]!.desenhar();
    c.restore();
    // o nome de cada tapete vai por cima de tudo (nada o cobre); a pessoa que encosta no nome, por cima dele
    if (this.tapetes(cam, true, { x: px - PE_X, y: py - PE_Y, w: QW, h: QH })) {
      mundo();
      pessoa(eu, px, py);
      c.restore();
    }
    this.placas(cam);
    mundo();
    if (g) {
      // balão "!" sobre a guia, chamando para conversar
      const bx = g.x * T + 5;
      const by = g.y * T - 32;
      c.fillStyle = this.escuro ? '#f3d27a' : '#fbf3e2';
      c.fillRect(bx, by, 7, 9);
      c.fillStyle = '#22160f';
      c.fillRect(bx + 3, by + 2, 1, 4);
      c.fillRect(bx + 3, by + 7, 1, 1);
      c.strokeStyle = '#22160f';
      c.lineWidth = 1;
      c.strokeRect(bx - 0.5, by - 0.5, 8, 10);
    }
    c.restore();
  }

  /** Um quadro da porta do castelo abrindo (pintado uma vez por tema). */
  private portaNoQuadro(k: number): HTMLCanvasElement {
    let img = this.quadrosDaPorta.get(k);
    if (!img) {
      img = portaAbrindo(this.escuro, 1, k).tela();
      this.quadrosDaPorta.set(k, img);
    }
    return img;
  }

  /**
   * FB-0012: a água do lago se mexe. Cada ponto é uma ondinha clara que vai e volta devagar e às vezes
   * cintila; só os pontos que estão na tela. Quem pediu menos movimento ao aparelho vê a água parada.
   */
  private lago(c: CanvasRenderingContext2D, t: number, ox: number, oy: number, vw: number, vh: number): void {
    const pts = this.cenario.agua;
    if (!pts.length || !this.movimento) return;
    const noite = this.cenario.noite;
    c.fillStyle = noite ? '#8fa6d8' : '#e3f4f8';
    for (let i = 0; i < pts.length; i += 3) {
      const x = pts[i]!;
      const y = pts[i + 1]!;
      if (x < ox - 4 || y < oy - 2 || x > ox + vw + 4 || y > oy + vh + 2) continue;
      const f = pts[i + 2]!;
      const dx = Math.round(Math.sin(t * 0.8 + f) * 2);
      const a = 0.5 + 0.5 * Math.sin(t * 1.5 + f * 3);
      c.globalAlpha = a * (noite ? 0.35 : 0.5);
      c.fillRect(x + dx, y, 3, 1);
      const brilho = Math.sin(t * 2.1 + f * 7);
      if (brilho > 0.94) {
        c.globalAlpha = (brilho - 0.94) / 0.06;
        c.fillRect(x + dx + 1, y - 1, 1, 1);
        c.fillRect(x + dx, y, 3, 1);
      }
    }
    c.globalAlpha = 1;
  }

  private menosMovimento = matchMedia('(prefers-reduced-motion: reduce)');
  /** Animações ligadas (o aparelho não pediu menos movimento). */
  private get movimento(): boolean {
    return !this.menosMovimento.matches;
  }

  /**
   * O tapete de cada torre: no chão, na frente da porta, com o nome bordado (letra de verdade, na
   * resolução da tela) e a barra na cor da torre. Primeiro o tecido (no chão, antes de tudo). Depois,
   * com `nomes`, SÓ a faixa do nome é redesenhada por cima das figuras: um banco ou uma árvore podem
   * passar por cima da borda do tapete, mas nunca tampam o nome. Devolve se a pessoa (`quem`, em
   * pixels de arte) encosta num desses nomes: aí ela é desenhada de novo, por cima.
   */
  private tapetes(cam: Ponto, nomes: boolean, quem?: { x: number; y: number; w: number; h: number }): boolean {
    if (this.cena.id !== 'patio') return false;
    let encosta = false;
    const c = this.ctx;
    const dpr = devicePixelRatio || 1;
    const e = this.escala / dpr;
    c.save();
    c.scale(dpr, dpr);
    for (const o of this.cena.objetos) {
      if (!o.acesso || o.tipo !== 'torre') continue;
      if (nomes && !this.cobertos.has(o.id)) continue;
      const x = ((o.acesso.x - 1) * T - cam.x * T) * e + 3 * e;
      const y = (o.acesso.y * T - cam.y * T) * e + 2 * e;
      const w = 3 * T * e - 6 * e;
      const h = T * e - 4 * e;
      const nome = this.nomeDe(o.id);
      const tam = Math.max(11, Math.min(h * 0.78, (w / Math.max(6, nome.length)) * 2));
      c.font = `700 ${tam}px 'Cormorant Garamond', Georgia, serif`;
      c.textAlign = 'center';
      c.textBaseline = 'middle';
      c.save();
      if (nomes) {
        // só a faixa do nome (a largura do texto, a altura das letras)
        const m = c.measureText(nome);
        const lw = Math.min(w - e * 4, m.width) + e * 3;
        const fx = x + (w - lw) / 2;
        const fy = y + h / 2 + 1 - m.actualBoundingBoxAscent - e;
        const fh = m.actualBoundingBoxAscent + m.actualBoundingBoxDescent + e * 2;
        c.beginPath();
        c.rect(fx, fy, lw, fh);
        c.clip();
        if (quem) {
          const qx0 = (quem.x - cam.x * T) * e;
          const qy0 = (quem.y - cam.y * T) * e;
          if (qx0 < fx + lw && qx0 + quem.w * e > fx && qy0 < fy + fh && qy0 + quem.h * e > fy) encosta = true;
        }
      }
      c.fillStyle = o.estado === 'aberta' ? (this.escuro ? '#5a222c' : '#9b3442') : this.escuro ? '#3e2e28' : '#9c6c40';
      c.fillRect(x, y, w, h);
      c.strokeStyle = o.bandeira ?? '#d9a441';
      c.lineWidth = Math.max(2, e);
      c.strokeRect(x + e * 1.5, y + e * 1.5, w - e * 3, h - e * 3);
      if (!nomes) {
        // franjas nas pontas
        c.fillStyle = this.escuro ? '#8f6f3a' : '#e3d5b4';
        for (let k = 0; k < h; k += e * 2) {
          c.fillRect(x - e * 2, y + k, e * 2, e);
          c.fillRect(x + w, y + k, e * 2, e);
        }
      }
      c.fillStyle = '#f8eedb';
      if (nomes || !this.cobertos.has(o.id)) c.fillText(nome, x + w / 2, y + h / 2 + 1, w - e * 4);
      c.restore();
    }
    c.restore();
    return encosta;
  }

  /**
   * As placas de madeira com letra de verdade (na resolução da tela) sobre os objetos que têm nome:
   * as estantes da Biblioteca dizem a classe da CDD (na parede, acima do móvel) e as portas do hall
   * da Biblioteca, o nome do app (pregada na porta, logo abaixo do arco). Nada as cobre.
   */
  private placas(cam: Ponto): void {
    const c = this.ctx;
    const dpr = devicePixelRatio || 1;
    const e = this.escala / dpr;
    c.save();
    c.scale(dpr, dpr);
    for (const o of this.cena.objetos) {
      const texto = this.placaDe(o);
      if (!texto) continue;
      const x0 = (o.x * T + 5 - cam.x * T) * e;
      // portas (o portão do hall da Biblioteca, as do castelo): pregada na porta, logo abaixo do arco (a porta do
      // castelo tem 80 px de arte, o arco por dentro em 32: `PT` em `salao.ts`)
      const y = (o.y * T + (o.tipo === 'portao' ? 7 : o.tipo === 'porta' ? o.h * T - 45 : -46) - cam.y * T) * e;
      const w0 = (o.w * T - 10) * e;
      const h = 11 * e;
      // o nome nunca se espreme (pedido do Alcy, 20/11: "Sala dos Retratos", "Ala Nova"): a letra diminui um pouco e,
      // se ainda não couber, a placa alarga para os dois lados, centrada na porta
      let fonte = Math.max(10, h * 0.62);
      c.font = `700 ${fonte}px 'Cormorant Garamond', Georgia, serif`;
      let largura = c.measureText(texto).width;
      const folga = e * 6;
      if (largura > w0 - folga) {
        fonte = Math.max(fonte * 0.85, (fonte * (w0 - folga)) / largura);
        c.font = `700 ${fonte}px 'Cormorant Garamond', Georgia, serif`;
        largura = c.measureText(texto).width;
      }
      const w = Math.max(w0, largura + folga);
      const x = x0 - (w - w0) / 2;
      c.fillStyle = this.escuro ? '#3a2616' : '#6a4228';
      c.fillRect(x, y, w, h);
      c.fillStyle = this.escuro ? '#2a1a0e' : '#4a2c18';
      c.fillRect(x, y + h - e, w, e);
      c.strokeStyle = this.escuro ? '#a8874a' : '#e0c172';
      c.lineWidth = Math.max(1, e * 0.7);
      c.strokeRect(x + e, y + e, w - 2 * e, h - 2 * e);
      c.fillStyle = '#f8eedb';
      c.textAlign = 'center';
      c.textBaseline = 'middle';
      c.fillText(texto, x + w / 2, y + h / 2 + 1);
    }
    c.restore();
  }

  /** Alguma figura (árvore, torre) passa por cima deste tapete? Só então ele é redesenhado por cima. */
  private tapeteCoberto(o: { acesso?: Ponto }): boolean {
    const a = o.acesso!;
    const x0 = (a.x - 1) * T;
    const y0 = a.y * T;
    return this.cenario.figuras.some((f) => f.base > y0 + T && f.x < x0 + 3 * T && f.x + f.w > x0 && f.y < y0 + T && f.y + f.h > y0);
  }
}
