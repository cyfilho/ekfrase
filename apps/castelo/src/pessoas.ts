// SPDX-License-Identifier: MPL-2.0

/**
 * As pessoas do passeio (A2-5, 20/11: desenhadas lado a lado com `personagens-*.png`): RPG de 16 bits, quadro de
 * 32 × 48 pixels de arte e o boneco ocupando-o quase todo (~44 de altura; a cabeça grande, 20 da copa ao queixo),
 * olhos grandes com brilho, cabelo em mechas com fios claros, roupa com textura de pano e dobras, traço escuro por
 * fora e entre as partes, luz de cima à esquerda.
 *
 * Como se pinta: um `Pintor` guarda, ponto a ponto, a parte (cabeça, braço…), o material (a rampa de 5 tons, da
 * sombra funda ao brilho, a sombra puxando para o violeta e a luz para o amarelo) e o tom que a luz dá à forma
 * (esfera, cilindro ou plano). No fim: os tons arredondados com a textura do pano, o traço que a parte de cima faz
 * no que fica embaixo dela e o contorno por fora, quase preto, da cor da parte. O lado esquerdo é o direito
 * espelhado, mas a luz é calculada depois do espelho (continua vindo da esquerda).
 *
 * Quatro direções (0 baixo, 1 esquerda, 2 direita, 3 cima) × SEIS quadros: 0 parado; 1 a 4 o passo (1 e 3 as pernas
 * abertas; 2 e 4 cruzando, o corpo 1 px acima e um pé no ar), os braços ao contrário das pernas e a capa
 * acompanhando; 5 o respirar (o tronco e a cabeça 1 px acima). O jogo, com `prefers-reduced-motion`, não usa os
 * quadros 2, 4 e 5. Desenhados uma vez por tema.
 *
 * Quem: o viajante (capuz e capa, luvas, lenço e bolsa; ou o personagem da conta), a Guardiã do Portão (elmo,
 * tabardo e lança), a anfitriã do hall de cada app, a bibliotecária (coque, óculos, avental e os livros no colo) e o
 * zelador do Grande Hall (boina, barba grisalha, avental de couro e a vassoura).
 */
import { C } from './cores';
import { Buf, h, luz, mistura, rgb, ruido, type RGB } from './pixels';

export type Direcao = 0 | 1 | 2 | 3; // baixo, esquerda, direita, cima

export interface Roupa {
  cabelo: string;
  pele: string;
  roupa: string;
  calca: string;
  capa?: string;
  guarda?: boolean;
  /** Vestido comprido: as pernas não aparecem, só os sapatos. */
  vestido?: boolean;
  /** O personagem de cada pessoa (DEC-P050): penteado, chapéu, barba e óculos. */
  penteado?: 'curto' | 'longo' | 'coque' | 'cacheado' | 'raspado';
  chapeu?: 'nenhum' | 'capuz' | 'bruxo' | 'boina';
  barba?: boolean;
  oculos?: boolean;
  /** A bolsa a tiracolo (o viajante). */
  bolsa?: boolean;
  /** O avental (a bibliotecária: de pano; o zelador: de couro). */
  avental?: string;
  /** A cor do chapéu; sem ela, a da capa (ou a da roupa). */
  chapeuCor?: string;
  /** As luvas de couro (o viajante). */
  luvas?: string;
  /** O lenço no pescoço (o viajante). */
  lenco?: string;
  /** As mangas arregaçadas: o antebraço de fora (o zelador). */
  arregacado?: boolean;
  /** O que leva nas mãos. */
  leva?: 'vassoura' | 'livros';
}

/** As escolhas da conta (o que a ponte guarda) viram a roupa do viajante; o que faltar é o padrão. */
export function roupaDoAvatar(a: {
  pele?: string;
  cabelo?: string;
  roupa?: string;
  calca?: string;
  capa?: string;
  penteado?: Roupa['penteado'];
  chapeu?: Roupa['chapeu'];
  traje?: 'tunica' | 'vestido';
  barba?: boolean;
  oculos?: boolean;
} | null): Roupa {
  if (!a) return VIAJANTE;
  return {
    pele: a.pele ?? VIAJANTE.pele,
    cabelo: a.cabelo ?? VIAJANTE.cabelo,
    roupa: a.roupa ?? VIAJANTE.roupa,
    calca: a.calca ?? VIAJANTE.calca,
    ...(a.capa ? { capa: a.capa } : {}),
    ...(a.traje === 'vestido' ? { vestido: true } : {}),
    penteado: a.penteado ?? 'curto',
    chapeu: a.chapeu ?? 'nenhum',
    ...(a.barba ? { barba: true } : {}),
    ...(a.oculos ? { oculos: true } : {}),
    bolsa: true,
  };
}

/** O viajante de `personagens-user.png`: capuz e capa verde-mar, túnica com friso dourado, luvas, lenço azul. */
export const VIAJANTE: Roupa = { cabelo: '#94541f', pele: '#f3c48c', roupa: '#33604c', calca: '#283f3c', capa: '#2a6656', chapeu: 'capuz', bolsa: true, luvas: '#7a4a22', lenco: '#3f7a94' };
export const GUARDIA: Roupa = { cabelo: '#c9a24a', pele: '#c98e66', roupa: '#9b3442', calca: '#3a3440', guarda: true, penteado: 'longo' };
/** A bibliotecária de `personagens-bibliotecária.png`: coque, óculos redondos, vestido verde, avental creme e os livros. */
export const BIBLIOTECARIA: Roupa = { cabelo: '#6a3820', pele: '#ecb88e', roupa: '#2c4636', calca: '#2a2a28', vestido: true, penteado: 'coque', oculos: true, avental: '#ddd0ac', leva: 'livros' };
export const ANFITRIA: Roupa = { cabelo: '#2e1c16', pele: '#a8714c', roupa: '#3f7577', calca: '#2c3a3a', vestido: true, penteado: 'longo', avental: '#e4d8bc' };
/** O zelador do Grande Hall (`personagens-zelador-03.png`): boina, barba grisalha, camisa arregaçada, avental de couro, vassoura. */
export const ZELADOR: Roupa = { cabelo: '#7a6e60', pele: '#dba57e', roupa: '#e2d5b4', calca: '#3e3b36', barba: true, chapeu: 'boina', chapeuCor: '#7c4e2c', avental: '#6e4629', arregacado: true, leva: 'vassoura' };

/** Tamanho do quadro e o ponto do pé (no meio, embaixo). */
export const QW = 32;
export const QH = 48;
export const PE_X = 16;
export const PE_Y = 46;
/** Quadros por direção: o parado, os quatro do passo e o respirar. */
export const QUADROS = 6;

/**
 * Os quadros SENTADOS (X7-4): [direção][0 parado, 1 respirando]. O mesmo quadro de 32 × 48 e o pé em (16, 46): de frente, o
 * tronco e a cabeça descem `SENTA` px, o colo (a barra da túnica sobre as coxas), os joelhos, as botas um pouco abertas e
 * as mãos juntas no colo; de costas, o corpo acaba no assento (as pernas somem embaixo da mesa); de lado, a coxa na
 * horizontal, a canela na vertical, a mão de perto na coxa. Nenhuma referência tem gente sentada: segue as de pé.
 */
export function quadrosSentado(r: Roupa, noite: boolean, luar = 1): HTMLCanvasElement[][] {
  const out: HTMLCanvasElement[][] = [];
  for (let d = 0; d < 4; d++) out.push([0, 5].map((q) => desenhar(r, d as Direcao, q, noite, luar, true).tela()));
  return out;
}

/** Um quadro sentado pintado (sem virar canvas: os testes e a conferência usam). */
export function pintarSentado(r: Roupa, dir: Direcao, q: number, noite = false, luar = 1): Buf {
  return desenhar(r, dir, q, noite, luar, true);
}

/** Quanto o tronco e a cabeça descem sentados. */
const SENTA = 6;

/** Os quadros de uma pessoa: [direção][quadro]. */
export function quadros(r: Roupa, noite: boolean, luar = 1): HTMLCanvasElement[][] {
  const out: HTMLCanvasElement[][] = [];
  for (let d = 0; d < 4; d++) {
    const linha: HTMLCanvasElement[] = [];
    for (let q = 0; q < QUADROS; q++) linha.push(desenhar(r, d as Direcao, q, noite, luar).tela());
    out.push(linha);
  }
  return out;
}

const sombras = new Map<boolean, HTMLCanvasElement>();
/** A sombra no chão, embaixo dos pés: um oval de pixels de 22 × 5, mais escuro no miolo (o meio cai no pé). */
export function sombraDaPessoa(noite: boolean): HTMLCanvasElement {
  const pronta = sombras.get(noite);
  if (pronta) return pronta;
  const s = document.createElement('canvas');
  s.width = 22;
  s.height = 5;
  const g = s.getContext('2d')!;
  const cor = noite ? '4,4,12' : '40,28,20';
  const forca = noite ? 1.3 : 1;
  ([[6, 0.2], [9, 0.27], [11, 0.3], [9, 0.27], [6, 0.2]] as const).forEach(([m, a], y) => {
    g.fillStyle = `rgba(${cor},${a * forca})`;
    g.fillRect(11 - m, y, m * 2, 1);
  });
  g.fillStyle = `rgba(${cor},${0.12 * forca})`;
  g.fillRect(5, 1, 12, 3);
  sombras.set(noite, s);
  return s;
}

// ---------------------------------------------------------------------------------------------------------------
// O pintor
// ---------------------------------------------------------------------------------------------------------------

/** Cinco tons: sombra funda, sombra, meio, luz, brilho. */
type Rampa = readonly [RGB, RGB, RGB, RGB, RGB];
type Forma = 'esfera' | 'cilindro' | 'plano';
interface Tinta {
  r: Rampa;
  /** O tom do meio da forma (0 a 4; 2 = a cor dada). */
  luz?: number;
  forma?: Forma;
  /** A textura do pano (manchas de 2 px): quanto o tom varia. */
  pano?: number;
  /** Os fios do cabelo (riscas verticais): quanto o tom varia. */
  fios?: number;
}
type Fileira = readonly [number, number, number]; // y, x0, x1 (x1 fora)

// a sombra puxa para o azul-noite e a luz para o dourado (as referências: verde-mar com brilho amarelado)
const FUNDO = rgb('#0b1022');
const PENUMBRA = rgb('#1e2546');
const SOL = rgb('#ffd98a');
function rampa(hex: string): Rampa {
  const c = rgb(hex);
  return [mistura(c, FUNDO, 0.66), mistura(c, PENUMBRA, 0.36), c, mistura(c, SOL, 0.3), mistura(c, SOL, 0.56)];
}
function rampaPele(hex: string): Rampa {
  const c = rgb(hex);
  const lum = (0.299 * c[0] + 0.587 * c[1] + 0.114 * c[2]) / 255;
  const escura = Math.max(0, Math.min(1, (0.78 - lum) / 0.54));
  const quente = mistura(c, rgb('#7d4b31'), 0.32 * escura);
  const r0 = mistura(mistura(c, rgb('#6a2418'), 0.52), mistura(quente, rgb('#2a120b'), 0.45), escura);
  const r1 = mistura(mistura(c, rgb('#d0683a'), 0.32), mistura(quente, rgb('#3c1d12'), 0.22), escura);
  const r2 = mistura(c, quente, escura);
  const r3 = mistura(mistura(c, rgb('#fff2cc'), 0.32), mistura(quente, rgb('#d49464'), 0.44), escura);
  const r4 = mistura(mistura(c, rgb('#fff8e4'), 0.6), mistura(quente, rgb('#edb483'), 0.62), escura);
  return [r0, r1, r2, r3, r4];
}

/** O tom que a luz (de cima à esquerda) dá a um ponto da forma; nx e ny vão de -1 a 1 dentro da caixa dela. */
function tomDaLuz(t: Tinta, nx: number, ny: number): number {
  const base = t.luz ?? 2.2;
  const forma = t.forma ?? 'cilindro';
  if (forma === 'esfera') {
    const d = Math.hypot(nx, ny);
    return base - 0.85 * nx - 0.75 * ny - Math.max(0, d - 0.8) * 2.2 + (d < 0.5 && nx < 0.1 && ny < 0.1 ? 0.35 : 0);
  }
  if (forma === 'cilindro') return base - 1.3 * nx - 0.35 * ny - Math.max(0, nx - 0.5) * 1.8 + (nx < -0.3 && nx > -0.8 ? 0.35 : 0);
  return base - 0.2 * ny;
}

class Pintor {
  private readonly rp: (Rampa | null)[] = new Array<Rampa | null>(QW * QH).fill(null);
  private readonly fixa: (RGB | null)[] = new Array<RGB | null>(QW * QH).fill(null);
  private readonly tt = new Float32Array(QW * QH);
  private readonly pano = new Float32Array(QW * QH);
  private readonly fios = new Float32Array(QW * QH);
  private readonly pt = new Int16Array(QW * QH).fill(-1);
  private readonly zz = new Int32Array(QW * QH);
  private readonly tracos: boolean[] = [];
  private readonly nomes = new Map<string, number>();
  private z = 0;
  /** Desenha espelhado (a esquerda = a direita virada); a luz é calculada depois do espelho. */
  espelho = false;
  /** Quanto descer o que se pinta (o tronco e a cabeça sobem 1 px no meio do passo e no respirar). */
  dy = 0;

  private parte(nome: string, traco: boolean): number {
    let id = this.nomes.get(nome);
    if (id === undefined) {
      id = this.tracos.length;
      this.nomes.set(nome, id);
      this.tracos.push(traco);
    }
    return id;
  }

  /** Uma forma dada por fileiras [y, x0, x1), sombreada pela caixa que a contém. */
  fileiras(f: readonly Fileira[], t: Tinta, nome: string, traco = true): void {
    const p = this.parte(nome, traco);
    this.z++;
    const sp: [number, number, number][] = [];
    for (const [y, a0, b0] of f) {
      const a = Math.round(a0);
      const b = Math.round(b0);
      if (b <= a) continue;
      const yy = Math.round(y + this.dy);
      sp.push(this.espelho ? [yy, QW - b, QW - a] : [yy, a, b]);
    }
    if (!sp.length) return;
    let x0 = Infinity;
    let x1 = -Infinity;
    let y0 = Infinity;
    let y1 = -Infinity;
    for (const [y, a, b] of sp) {
      x0 = Math.min(x0, a);
      x1 = Math.max(x1, b);
      y0 = Math.min(y0, y);
      y1 = Math.max(y1, y + 1);
    }
    const cx = (x0 + x1) / 2;
    const cy = (y0 + y1) / 2;
    const rx = Math.max(1, (x1 - x0) / 2);
    const ry = Math.max(1, (y1 - y0) / 2);
    for (const [y, a, b] of sp) {
      if (y < 0 || y >= QH) continue;
      for (let x = Math.max(0, a); x < Math.min(QW, b); x++) {
        const i = y * QW + x;
        this.rp[i] = t.r;
        this.fixa[i] = null;
        this.tt[i] = tomDaLuz(t, (x + 0.5 - cx) / rx, (y + 0.5 - cy) / ry);
        this.pano[i] = t.pano ?? 0;
        this.fios[i] = t.fios ?? 0;
        this.pt[i] = p;
        this.zz[i] = this.z;
      }
    }
  }

  ret(x: number, y: number, w: number, hh: number, t: Tinta, nome: string, traco = true): void {
    const f: Fileira[] = [];
    for (let k = 0; k < hh; k++) f.push([y + k, x, x + w]);
    this.fileiras(f, t, nome, traco);
  }

  elipse(cx: number, cy: number, rx: number, ry: number, t: Tinta, nome: string, traco = true, corte = Infinity): void {
    const f: Fileira[] = [];
    for (let y = Math.floor(cy - ry); y < Math.min(corte, Math.ceil(cy + ry)); y++) {
      const v = (y + 0.5 - cy) / ry;
      if (Math.abs(v) >= 1) continue;
      const w = rx * Math.sqrt(1 - v * v);
      f.push([y, Math.ceil(cx - w - 0.5), Math.ceil(cx + w - 0.5)]);
    }
    this.fileiras(f, t, nome, traco);
  }

  /** Polígono (pontos em pixels de arte; vale o centro de cada pixel). */
  poligono(pts: readonly (readonly [number, number])[], t: Tinta, nome: string, traco = true): void {
    let ya = Infinity;
    let yb = -Infinity;
    for (const [, y] of pts) {
      ya = Math.min(ya, y);
      yb = Math.max(yb, y);
    }
    const f: Fileira[] = [];
    for (let y = Math.floor(ya); y < Math.ceil(yb); y++) {
      const yc = y + 0.5;
      const xs: number[] = [];
      for (let k = 0; k < pts.length; k++) {
        const [x0, y0] = pts[k]!;
        const [x1, y1] = pts[(k + 1) % pts.length]!;
        if ((y0 <= yc && yc < y1) || (y1 <= yc && yc < y0)) xs.push(x0 + ((yc - y0) * (x1 - x0)) / (y1 - y0));
      }
      xs.sort((a, b) => a - b);
      for (let k = 0; k + 1 < xs.length; k += 2) f.push([y, Math.ceil(xs[k]! - 0.5), Math.ceil(xs[k + 1]! - 0.5)]);
    }
    this.fileiras(f, t, nome, traco);
  }

  /** Uma risca de largura 1 (cabo, alça, corrente). */
  linha(x0: number, y0: number, x1: number, y1: number, t: Tinta, nome: string, traco = true): void {
    const n = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0), 1);
    const f: Fileira[] = [];
    for (let k = 0; k <= n; k++) {
      const x = Math.round(x0 + ((x1 - x0) * k) / n);
      f.push([Math.round(y0 + ((y1 - y0) * k) / n), x, x + 1]);
    }
    this.fileiras(f, t, nome, traco);
  }

  private indice(x0: number, y0: number): number {
    const x = this.espelho ? QW - 1 - Math.round(x0) : Math.round(x0);
    const y = Math.round(y0 + this.dy);
    return x < 0 || y < 0 || x >= QW || y >= QH ? -1 : y * QW + x;
  }

  /** Pontos de cor fixa (olho, brilho, fivela), numa parte sem traço. */
  cor(pts: readonly (readonly [number, number])[], c: RGB, nome = 'detalhe'): void {
    const p = this.parte(nome, false);
    this.z++;
    for (const [x, y] of pts) {
      const i = this.indice(x, y);
      if (i < 0) continue;
      this.fixa[i] = c;
      this.pt[i] = p;
      this.zz[i] = this.z;
    }
  }

  /** Muda o tom do que já está pintado (dobra, vinco, sombra de contato); só onde há tinta. */
  tom(pts: readonly (readonly [number, number])[], dt: number): void {
    for (const [x, y] of pts) {
      const i = this.indice(x, y);
      if (i >= 0 && this.rp[i] && !this.fixa[i]) this.tt[i] = this.tt[i]! + dt;
    }
  }

  vinco(x0: number, y0: number, x1: number, y1: number, dt: number): void {
    const n = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0), 1);
    const pts: [number, number][] = [];
    for (let k = 0; k <= n; k++) pts.push([Math.round(x0 + ((x1 - x0) * k) / n), Math.round(y0 + ((y1 - y0) * k) / n)]);
    this.tom(pts, dt);
  }

  private opaco(i: number): boolean {
    return this.rp[i] !== null || this.fixa[i] !== null;
  }

  /** Passa tudo ao Buf: tons com a textura, o traço entre as partes e o contorno por fora. */
  pintar(b: Buf): void {
    const viz = [-1, 1, -QW, QW];
    const vizinho = (i: number, x: number, d: number): number => {
      if ((d === -1 && x === 0) || (d === 1 && x === QW - 1)) return -1;
      const j = i + d;
      return j < 0 || j >= QW * QH ? -1 : j;
    };
    for (let y = 0; y < QH; y++) {
      for (let x = 0; x < QW; x++) {
        const i = y * QW + x;
        const f = this.fixa[i];
        const r = this.rp[i];
        if (f) {
          b.px(x, y, f);
          continue;
        }
        if (!r) continue;
        const t = this.tt[i]! + (ruido(x, y, 2, 5) - 0.5) * 2 * this.pano[i]! + (h(x, 0, 9) - 0.5) * this.fios[i]!;
        let c = r[Math.max(0, Math.min(4, Math.round(t)))]!;
        // o traço: a parte de cima (pintada depois, com traço) risca de escuro o que fica embaixo dela
        for (const d of viz) {
          const j = vizinho(i, x, d);
          if (j < 0) continue;
          const pj = this.pt[j]!;
          if (pj >= 0 && pj !== this.pt[i] && this.zz[j]! > this.zz[i]! && this.tracos[pj]) {
            c = mistura(r[0], C.tinta, 0.3);
            break;
          }
        }
        b.px(x, y, c);
      }
    }
    // o contorno por fora: quase preto, puxando para a cor da parte ao lado
    for (let y = 0; y < QH; y++) {
      for (let x = 0; x < QW; x++) {
        const i = y * QW + x;
        if (this.opaco(i)) continue;
        for (const d of viz) {
          const j = vizinho(i, x, d);
          if (j < 0 || !this.opaco(j)) continue;
          const base = this.rp[j] && !this.fixa[j] ? this.rp[j]![0] : luz(this.fixa[j]!, -0.6);
          b.px(x, y, mistura(base, C.tinta, 0.72));
          break;
        }
      }
    }
  }
}

// ---------------------------------------------------------------------------------------------------------------
// Os materiais e a pose
// ---------------------------------------------------------------------------------------------------------------

const BOTA = '#6a4222';
const COURO = '#7c4b2a';
const OURO = '#d9a640';
const MALHA = '#8d93a0';
const ACO = '#9aa1ae';
const PALHA = '#d6a44a';
const MADEIRA = '#7a5232';
const OLHO = rgb('#1e1210');
const OLHO_CLARO = rgb('#5a3b28');
const SCLERA = rgb('#f2e8d8');
const BRANCO = rgb('#fffaf0');

interface Mat {
  pele: Tinta;
  cabelo: Tinta;
  roupa: Tinta;
  calca: Tinta;
  capa: Tinta | null;
  bota: Tinta;
  couro: Tinta;
  ouro: Tinta;
  luvas: Tinta | null;
  lenco: Tinta | null;
  avental: Tinta | null;
  chapeu: Tinta;
  malha: Tinta;
  aco: Tinta;
  boca: RGB;
  rubor: RGB;
}

function materiais(r: Roupa): Mat {
  const pele = rgb(r.pele);
  const lum = (0.299 * pele[0] + 0.587 * pele[1] + 0.114 * pele[2]) / 255;
  const escura = Math.max(0, Math.min(1, (0.75 - lum) / 0.52));
  return {
    pele: { r: rampaPele(r.pele), forma: 'esfera', luz: 2.35 },
    cabelo: { r: rampa(r.cabelo), forma: 'esfera', fios: 1.2, luz: 2.3 },
    roupa: { r: rampa(r.roupa), pano: 0.3, luz: 2.1 },
    calca: { r: rampa(r.calca), pano: 0.3, luz: 1.9 },
    capa: r.capa ? { r: rampa(r.capa), pano: 0.32, luz: 2 } : null,
    bota: { r: rampa(BOTA), luz: 2.2 },
    couro: { r: rampa(COURO), luz: 2.2 },
    ouro: { r: rampa(OURO), luz: 2.7, forma: 'plano' },
    luvas: r.luvas ? { r: rampa(r.luvas), luz: 2.3 } : null,
    lenco: r.lenco ? { r: rampa(r.lenco), luz: 2.3 } : null,
    avental: r.avental ? { r: rampa(r.avental), pano: 0.3, luz: 2.3 } : null,
    chapeu: { r: rampa(r.chapeuCor ?? r.capa ?? r.roupa), forma: 'esfera', pano: 0.3, luz: 2.4 },
    malha: { r: rampa(MALHA), pano: 0.7, luz: 2.2 },
    aco: { r: rampa(ACO), forma: 'esfera', luz: 2.2 },
    boca: mistura(mistura(luz(pele, -0.45), rgb('#a0303a'), 0.45), mistura(pele, rgb('#c46858'), 0.56), escura),
    rubor: mistura(mistura(pele, rgb('#e86a6a'), 0.35), mistura(pele, rgb('#c45c48'), 0.36), escura),
  };
}

interface Pose {
  /** O tronco e a cabeça: 0 ou -1 (no meio do passo e no respirar). */
  sobe: number;
  /** De frente e de costas: a sola de cada pé da imagem [esquerdo, direito] (+1 mais perto, -1 no ar). */
  pe: readonly [number, number];
  /** De frente e de costas: o balanço de cada braço da imagem (+1 à frente, -1 atrás). */
  braco: readonly [number, number];
  /** De lado: o pé de perto e o de longe (x à frente, quanto sobe). */
  perto: { x: number; ar: number };
  longe: { x: number; ar: number };
  /** De lado: o braço de perto (+1 à frente, -1 atrás). */
  bal: number;
  anda: boolean;
  /** Sentada (X7-4): o tronco e a cabeça descem `SENTA`; as pernas, os braços e a capa mudam. */
  senta?: boolean;
}

function poseDe(q: number): Pose {
  switch (q) {
    case 1:
      return { sobe: 0, pe: [1, -2], braco: [-1, 1], perto: { x: 4, ar: 0 }, longe: { x: -4, ar: 1 }, bal: -1, anda: true };
    case 2:
      return { sobe: -1, pe: [0, -1], braco: [0, 0], perto: { x: 0, ar: 0 }, longe: { x: 0, ar: 3 }, bal: 0, anda: true };
    case 3:
      return { sobe: 0, pe: [-2, 1], braco: [1, -1], perto: { x: -4, ar: 1 }, longe: { x: 4, ar: 0 }, bal: 1, anda: true };
    case 4:
      return { sobe: -1, pe: [-1, 0], braco: [0, 0], perto: { x: 0, ar: 3 }, longe: { x: 0, ar: 0 }, bal: 0, anda: true };
    case 5:
      return { sobe: -1, pe: [0, 0], braco: [0, 0], perto: { x: 2, ar: 0 }, longe: { x: -2.5, ar: 0 }, bal: 0, anda: false };
    default:
      return { sobe: 0, pe: [0, 0], braco: [0, 0], perto: { x: 2, ar: 0 }, longe: { x: -2.5, ar: 0 }, bal: 0, anda: false };
  }
}

/** Um quadro pintado (sem virar canvas: os testes usam). */
export function pintarPessoa(r: Roupa, dir: Direcao, q: number, noite = false, luar = 1): Buf {
  return desenhar(r, dir, q, noite, luar);
}

function desenhar(r: Roupa, dir: Direcao, q: number, noite: boolean, luar: number, senta = false): Buf {
  const P = new Pintor();
  const m = materiais(r);
  // sentada, nada se leva nas mãos (a vassoura, os livros, a lança ficam de fora) e as pernas não andam
  if (senta) {
    const { leva, ...sem } = r;
    void leva;
    r = sem;
  }
  const po: Pose = senta ? { ...poseDe(q === 5 ? 5 : 0), senta: true } : poseDe(q);
  if (dir === 0) frente(P, r, m, po, q);
  else if (dir === 3) costas(P, r, m, po, q);
  else {
    P.espelho = dir === 1;
    lado(P, r, m, po, q);
  }
  const b = new Buf(QW, QH, noite, luar);
  P.pintar(b);
  return b;
}

const escuro = (t: Tinta, d: number): Tinta => ({ ...t, luz: (t.luz ?? 2.2) - d });
const penteado = (r: Roupa) => r.penteado ?? (r.vestido ? 'coque' : 'curto');
const chapeuDe = (r: Roupa) => (r.guarda ? 'nenhum' : (r.chapeu ?? 'nenhum'));
/** O cabelo que cai nas costas (comprido, cacheado ou a trança da Guardiã). */
const comprido = (r: Roupa) => (penteado(r) === 'longo' || penteado(r) === 'cacheado') && chapeuDe(r) !== 'capuz';
/** A capa do capuz: a capa, ou a roupa se não houver capa. */
const capaDoCapuz = (m: Mat): Tinta => m.capa ?? m.roupa;

// ---------------------------------------------------------------------------------------------------------------
// De frente (0)
// ---------------------------------------------------------------------------------------------------------------

function frente(P: Pintor, r: Roupa, m: Mat, po: Pose, q: number): void {
  // sentada, tudo do quadril para cima desce `SENTA` (o `u` continua sendo o respirar)
  const S = po.senta ? SENTA : 0;
  const u = po.sobe;
  const chapeu = chapeuDe(r);
  // o que fica atrás de tudo: o cabelo comprido e a capa pendendo dos ombros
  P.dy = u + S;
  if (comprido(r)) {
    const fundo = penteado(r) === 'longo' ? 32 : 26;
    P.poligono([[8, 12], [24, 12], [25, fundo], [7, fundo]], escuro(m.cabelo, 0.5), 'cabelo-tras');
  }
  if (r.guarda) P.ret(13, 18, 6, 14, escuro(m.cabelo, 0.3), 'tranca');
  if (m.capa && po.senta) {
    // sentada, a capa cai dos ombros e se assenta no banco, dos dois lados do quadril
    P.poligono([[8, 23], [24, 23], [27.5, 33], [28, 35.5 - u], [25, 36.5 - u], [7, 36.5 - u], [4, 35.5 - u], [4.5, 33]], escuro(m.capa, 0.7), 'capa-tras');
    P.vinco(5, 30, 5, 35 - u, 0.8);
    P.vinco(27, 30, 27, 35 - u, -0.6);
  } else if (m.capa) {
    P.poligono([[8, 23], [24, 23], [28.5, 39 - u], [24.5, 40 - u], [7.5, 40 - u], [3.5, 39 - u]], escuro(m.capa, 0.7), 'capa-tras');
    P.vinco(5, 33, 4, 38 - u, 0.8);
    P.vinco(27, 33, 28, 38 - u, -0.6);
  }

  // as pernas, as botas (ou os sapatos sob a saia)
  P.dy = 0;
  if (po.senta) pernasSentadas(P, r, m);
  else pernasFrente(P, r, m, po, false);

  // o tronco
  P.dy = u + S;
  tronco(P, r, m, po, false, u);

  // os braços (com o que leva)
  bracosFrente(P, r, m, po, false, q);

  // o manto sobre os ombros (o capuz desce até aqui)
  if (m.capa || chapeu === 'capuz') {
    const c = capaDoCapuz(m);
    P.poligono([[9.5, 21], [22.5, 21], [25.5, 23.5], [24, 25.5], [16, 27], [8, 25.5], [6.5, 23.5]], c, 'manto');
    P.vinco(9, 23, 12, 25, -0.8);
    P.vinco(23, 23, 20, 25, -0.8);
  }
  // o lenço e o fecho dourado do manto, com a corrente em V
  if (m.lenco) {
    P.poligono([[11, 21], [21, 21], [20, 24], [16, 25], [12, 24]], m.lenco, 'lenco');
    P.vinco(13, 23, 15, 24, -0.8);
  }
  if (m.capa && !r.guarda) {
    P.linha(11, 25, 15, 28, m.ouro, 'corrente', false);
    P.linha(21, 25, 17, 28, m.ouro, 'corrente', false);
    P.cor([[15, 28], [16, 28], [15, 29], [16, 29]], rgb('#f2d27a'));
  }

  // a cabeça
  P.dy = u + S;
  cabecaFrente(P, r, m, chapeu);
}

/**
 * As pernas sentada, de frente (X7-4): as coxas vistas de cima ficam sob a barra da túnica (o `tronco` com `senta`); daqui
 * saem os joelhos e as canelas com as botas até o chão, um pouco abertas. Vestido: só os sapatos sob a saia.
 */
function pernasSentadas(P: Pintor, r: Roupa, m: Mat): void {
  for (const k of [0, 1] as const) {
    const x0 = k === 0 ? 8.5 : 18.5;
    const bota = k === 1 ? escuro(m.bota, 0.25) : m.bota;
    if (r.vestido) {
      P.fileiras([[43, x0 + 0.5, x0 + 4.5], [44, x0, x0 + 5], [45, x0, x0 + 5], [46, x0 + 0.5, x0 + 4.5]], bota, 'sapato' + k);
      P.vinco(x0, 46, x0 + 5, 46, -1.2);
      continue;
    }
    // o joelho: a ponta da coxa, redonda, saindo da barra
    const xj = k === 0 ? 9 : 17;
    P.fileiras([[38, xj + 0.5, xj + 5.5], [39, xj, xj + 6], [40, xj, xj + 6], [41, xj, xj + 6], [42, xj + 0.5, xj + 5.5]], { ...(k === 1 ? escuro(m.calca, 0.3) : m.calca), forma: 'esfera', luz: 2.4 }, 'joelho' + k);
    // a bota de cano alto até o joelho: o cano com a dobra clara, a bota e a sola
    P.fileiras(
      [
        [42, x0 - 0.5, x0 + 5.5],
        [43, x0, x0 + 5],
        [44, x0, x0 + 5],
        [45, x0 - 0.5, x0 + 5.5],
        [46, x0, x0 + 5],
      ],
      bota,
      'bota' + k,
    );
    P.tom([[x0, 42], [x0 + 1, 42], [x0 + 2, 42], [x0 + 3, 42], [x0 + 4, 42]], 1);
    P.tom([[x0, 46], [x0 + 1, 46], [x0 + 2, 46], [x0 + 3, 46], [x0 + 4, 46]], -1.3);
    P.tom([[x0 + 1, 43], [x0 + 1, 44]], 0.8);
  }
}

/** As pernas e as botas de frente ou de costas (vestido: só os sapatos). */
function pernasFrente(P: Pintor, r: Roupa, m: Mat, po: Pose, cost: boolean): void {
  for (const k of [0, 1] as const) {
    const sola = 46 + po.pe[k];
    const x0 = (k === 0 ? 10 : 17) + (po.pe[k] > 0 ? (k === 0 ? -0.5 : 0.5) : 0);
    const bota = k === 1 ? escuro(m.bota, 0.25) : m.bota;
    if (r.vestido) {
      P.fileiras([[sola - 4, x0 + 0.5, x0 + 4.5], [sola - 3, x0 + 0.5, x0 + 4.5], [sola - 2, x0, x0 + 5], [sola - 1, x0, x0 + 5], [sola, x0 + 0.5, x0 + 4.5]], bota, 'sapato' + k);
      P.vinco(x0 + 1, sola - 2, x0 + 1, sola - 1, 0.9);
      P.vinco(x0, sola, x0 + 5, sola, -1.2);
      continue;
    }
    P.ret(x0 + 0.5, 36, 4, sola - 5 - 36, k === 1 ? escuro(m.calca, 0.3) : m.calca, 'perna' + k);
    // o cano com a dobra clara, a bota e a sola
    P.fileiras(
      [
        [sola - 5, x0 - 0.5, x0 + 5.5],
        [sola - 4, x0, x0 + 5],
        [sola - 3, x0, x0 + 5],
        [sola - 2, x0, x0 + 5],
        [sola - 1, x0 - (cost ? 0 : 0.5), x0 + 5 + (cost ? 0 : 0.5)],
        [sola, x0, x0 + 5],
      ],
      bota,
      'bota' + k,
    );
    P.tom([[x0, sola - 5], [x0 + 1, sola - 5], [x0 + 2, sola - 5], [x0 + 3, sola - 5], [x0 + 4, sola - 5]], 1);
    P.tom([[x0, sola], [x0 + 1, sola], [x0 + 2, sola], [x0 + 3, sola], [x0 + 4, sola]], -1.3);
    P.tom([[x0 + 1, sola - 3], [x0 + 1, sola - 2]], 0.8);
  }
}

/** O tronco (túnica, vestido ou tabardo), o cinto, o avental e a bolsa; de frente ou de costas. */
function tronco(P: Pintor, r: Roupa, m: Mat, po: Pose, cost: boolean, u: number): void {
  // sentada: a túnica (a saia) acaba no colo, sobre as coxas; de costas, no assento
  const fim = po.senta ? (r.vestido && !cost ? 38 - u : cost ? 34 - u : 33 - u) : 0;
  if (r.vestido) {
    // o corpete e a saia (a barra fica no chão; balança para o pé da frente)
    const dx = po.anda ? (po.pe[1] - po.pe[0]) * 0.5 : 0;
    P.poligono([[10, 22], [22, 22], [22.5, 31], [9.5, 31]], m.roupa, 'tronco');
    if (po.senta) {
      // a saia no colo: abre dos quadris aos joelhos e cai um pouco na frente
      P.poligono([[9.5, 30], [22.5, 30], [24.5, 34], [25, fim], [7, fim], [7.5, 34]], m.roupa, 'saia');
      for (const x of [11, 15, 19]) P.vinco(x, 33, x + (x < 16 ? -1 : 1), fim - 1, x < 16 ? 0.7 : -0.9);
      P.vinco(7, fim - 1, 25, fim - 1, -0.8);
    } else {
      P.poligono([[9.5, 30], [22.5, 30], [25 + dx, 42 - u], [7 + dx, 42 - u]], m.roupa, 'saia');
      for (const x of [11, 14, 18, 21]) P.vinco(x, 33, x + Math.round(dx), 40 - u, x < 16 ? 0.7 : -0.9);
      P.vinco(7 + Math.round(dx), 41 - u, 25 + Math.round(dx), 41 - u, -0.8);
    }
    if (m.avental) {
      if (!cost) {
        P.poligono([[11.5, 31], [20.5, 31], [21.5 + dx, (po.senta ? fim - 1 : 40 - u)], [10.5 + dx, (po.senta ? fim - 1 : 40 - u)]], m.avental, 'avental');
        P.poligono([[12.5, 23], [19.5, 23], [19.5, 31], [12.5, 31]], m.avental, 'peitilho');
        P.vinco(14, 33, 14 + Math.round(dx), 39 - u, -0.7);
        P.vinco(18, 33, 18 + Math.round(dx), 39 - u, -0.7);
        if (r.leva === 'livros') {
          P.linha(11, 22, 21, 32, m.couro, 'alca-bolsa');
          P.fileiras([[32, 20.5, 24.5], [33, 20, 25], [34, 20, 25], [35, 20, 25], [36, 20.5, 24.5]], { ...m.couro, forma: 'esfera' }, 'bolsinha');
          P.fileiras([[32, 20.5, 24.5], [33, 20, 25]], escuro(m.couro, -0.5), 'aba');
        }
      } else {
        // o laço do avental nas costas, com as pontas caindo
        P.ret(9.5, 30, 13, 1.5, m.avental, 'fita');
        P.linha(15, 32, 13, po.senta ? fim : 38, m.avental, 'pontas');
        P.linha(17, 32, 19, po.senta ? fim : 38, m.avental, 'pontas');
        P.elipse(13.2, 30.5, 2.6, 1.8, { ...m.avental, forma: 'esfera' }, 'laco');
        P.elipse(18.8, 30.5, 2.6, 1.8, { ...m.avental, forma: 'esfera' }, 'laco2');
        P.tom([[13, 30], [19, 30]], -1.4);
        P.fileiras([[29, 15, 17], [30, 15, 17], [31, 15, 17]], m.avental, 'no');
        if (r.leva === 'livros') {
          P.linha(21, 22, 11, 32, m.couro, 'alca-bolsa');
          P.fileiras([[32, 7.5, 11.5], [33, 7, 12], [34, 7, 12], [35, 7, 12], [36, 7.5, 11.5]], { ...m.couro, forma: 'esfera' }, 'bolsinha');
        }
      }
    }
    P.ret(9.5, 30, 13, 2, r.guarda ? m.ouro : escuro(m.roupa, 0.9), 'faixa');
    return;
  }
  if (r.guarda) {
    // a cota de malha e o tabardo vermelho com o losango e a barra dourada
    const pe = po.senta ? fim : 38;
    P.poligono([[10, 22], [22, 22], [23.5, pe], [8.5, pe]], m.malha, 'tronco');
    P.poligono([[11, 22], [21, 22], [21.5, pe + 1], [10.5, pe + 1]], m.roupa, 'tabardo');
    P.ret(10.5, pe, 11, 1, m.ouro, 'tabardo');
    P.vinco(16, 32, 16, pe, -0.8);
    if (!cost) {
      const losango: [number, number][] = [];
      for (let y = 24; y < 32; y++) for (let x = 12; x < 20; x++) if (Math.abs(x + 0.5 - 16) + Math.abs(y + 0.5 - 28) <= 4) losango.push([x, y]);
      P.cor(losango, rgb('#e2bf63'), 'losango');
      P.cor([[15, 27], [16, 27], [15, 28], [16, 28]], rgb('#9b3442'), 'losango');
    }
    P.ret(9.5, 32, 13, 2, m.couro, 'cinto');
    return;
  }
  // a túnica: alarga nos quadris, a barra com friso dourado, a abertura no meio
  if (po.senta) {
    // sentada: a aba da túnica deita no colo (de frente, as coxas por baixo, mais largas; de costas, o assento)
    if (cost) P.poligono([[10, 22], [22, 22], [22.5, 30], [23, 32], [25, fim - 1], [24.5, fim], [7.5, fim], [7, fim - 1], [9, 32], [9.5, 30]], m.roupa, 'tronco');
    // de frente, a barra cai um pouco entre as coxas
    else P.poligono([[10, 22], [22, 22], [22.5, 30], [23, 32], [24.5, fim - 1], [24, fim], [17, fim], [16, fim + 1], [15, fim], [8, fim], [7.5, fim - 1], [9, 32], [9.5, 30]], m.roupa, 'tronco');
    if (!cost) {
      P.vinco(16, 33, 16, fim - 1, -1.6);
      P.vinco(15, 33, 15, fim - 1, 0.6);
      P.vinco(10, 33, 9, fim - 1, -0.7);
      P.vinco(22, 33, 23, fim - 1, -0.7);
    } else {
      P.vinco(13, 25, 12, 30, -0.6);
      P.vinco(19, 25, 20, 30, -0.6);
      P.vinco(8, fim - 1, 24, fim - 1, -0.9);
    }
    P.fileiras(cost ? [[fim, 7.5, 24.5]] : [[fim, 8, 15], [fim + 1, 15, 17], [fim, 17, 24]], m.ouro, 'friso', false);
    if (!cost) P.fileiras([[33, 15, 16]], m.ouro, 'friso', false);
  } else {
    P.poligono([[10, 22], [22, 22], [22.5, 30], [22, 32], [24, 38], [8, 38], [10, 32], [9.5, 30]], m.roupa, 'tronco');
    if (!cost) {
      P.vinco(16, 33, 16, 37, -1.6);
      P.vinco(15, 34, 15, 37, 0.6);
      P.vinco(12, 34, 11, 37, -0.7);
      P.vinco(20, 34, 21, 37, -0.7);
    } else {
      P.vinco(13, 25, 12, 30, -0.6);
      P.vinco(19, 25, 20, 30, -0.6);
    }
    P.fileiras([[37, 8, 24]], m.ouro, 'friso', false);
    if (!cost) P.fileiras([[33, 15, 16], [34, 15, 16], [35, 15, 16], [36, 15, 16]], m.ouro, 'friso', false);
  }
  // o avental de couro (o zelador): do peito ao joelho; de costas, as alças cruzadas
  if (m.avental) {
    const fa = po.senta ? fim : 40;
    if (!cost) {
      P.poligono([[11.5, 25], [20.5, 25], [21, 31], [22.5, fa], [9.5, fa], [11, 31]], m.avental, 'avental');
      P.linha(11.5, 22, 11.5, 25, m.avental, 'alca');
      P.linha(20.5, 22, 20.5, 25, m.avental, 'alca');
      P.ret(13, 33, 6, 3, escuro(m.avental, 0.4), 'bolso');
      P.vinco(13, 33, 18, 33, 0.8);
      P.vinco(16, 34, 16, 39, -0.8);
    } else {
      P.linha(11, 22, 20, 31, m.avental, 'alca');
      P.linha(21, 22, 12, 31, m.avental, 'alca');
      P.poligono([[9, 31], [23, 31], [23.5, fa], [8.5, fa]], escuro(m.avental, 0.3), 'avental');
    }
  }
  // o cinto com a fivela dourada
  P.ret(9.5, 30, 13, 2, m.couro, 'cinto');
  P.vinco(10, 30, 22, 30, 0.8);
  if (!cost) {
    P.fileiras([[29, 14, 18], [30, 14, 18], [31, 14, 18], [32, 14, 18]], m.ouro, 'fivela');
    P.cor([[15, 30], [16, 30], [15, 31], [16, 31]], luz(rgb(COURO), -0.4), 'fivela-meio');
    P.cor([[14, 29]], rgb('#fff0b0'));
  }
  // um pano verde pendurado no cinto (o zelador)
  if (r.arregacado) P.poligono([[19.5, 31], [22.5, 31], [23, po.senta ? fim : 37], [21, po.senta ? fim : 38], [19.5, po.senta ? fim : 36]], { r: rampa('#4f7f78'), pano: 0.5 }, 'pano');
}

/** Os braços de frente (ou de costas): manga, luva ou antebraço, mão; o que leva nas mãos. */
function bracosFrente(P: Pintor, r: Roupa, m: Mat, po: Pose, cost: boolean, q: number): void {
  const manga = r.guarda ? m.malha : m.roupa;
  const mao = m.luvas ?? m.pele;
  if (po.senta) return bracosSentada(P, r, m, cost);
  const segura = !cost ? r.leva : undefined;
  if (segura === 'livros') {
    // os braços descem dos ombros e dobram para segurar a pilha por baixo
    P.poligono([[6.5, 23], [11, 23], [11, 27], [12, 30], [9.5, 32.5], [6, 29.5]], manga, 'manga0');
    P.elipse(8.7, 24.5, 2.4, 2, manga, 'manga0');
    P.poligono([[21, 23], [25.5, 23], [26, 29.5], [22.5, 32.5], [20, 30], [21, 27]], escuro(manga, 0.35), 'manga1');
    P.elipse(23.3, 24.5, 2.4, 2, escuro(manga, 0.35), 'manga1');
    // a pilha: quatro livros de lombada colorida, a faixa dourada, as folhas creme na ponta, desalinhados
    for (const [y, alto, dx, cor] of [[24, 2, 0.5, '#8a5a2a'], [26, 2, -0.5, '#5a6a2a'], [28, 2, 0.5, '#2c4a78'], [30, 3, 0, '#7e2e26']] as const) {
      const f: Fileira[] = [];
      for (let k = 0; k < alto; k++) f.push([y + k, 10 + dx, 22 + dx]);
      P.fileiras(f, { r: rampa(cor), luz: 2.3, forma: 'plano' }, 'livro' + y);
      P.fileiras(f.map(([yy]) => [yy, 19.5 + dx, 22 + dx] as const), { r: rampa('#efe4c4'), luz: 2.4, forma: 'plano' }, 'folhas' + y, false);
      P.cor([[Math.round(13 + dx), y], [Math.round(14 + dx), y]], rgb('#e2bf63'));
    }
    // as mãos dos lados da pilha
    P.fileiras([[29, 8.5, 11.5], [30, 8.5, 11.5], [31, 9, 11]], { ...m.pele, forma: 'esfera' }, 'mao0');
    P.fileiras([[29, 20.5, 23.5], [30, 20.5, 23.5], [31, 21, 23]], { ...escuro(m.pele, 0.3), forma: 'esfera' }, 'mao1');
    return;
  }
  for (const k of [0, 1] as const) {
    let vis = po.braco[k] * (cost ? -1 : 1); // +1: a mão desce (vem para perto)
    if (segura === 'vassoura' && k === 0) vis = 0;
    if (r.guarda && !cost && k === 1) {
      // o braço da lança: a mão segura a haste
      P.poligono([[21.5, 23], [25.5, 23], [27, 31], [24, 31]], escuro(manga, 0.35), 'manga1');
      continue;
    }
    const xo = k === 0 ? 5.5 : 22;
    const dentro = vis > 0 ? (k === 0 ? 1 : -1) : 0;
    const xm = xo + dentro;
    const ym = 34 + vis;
    const tom = k === 1 ? 0.35 : 0;
    if (segura === 'vassoura') {
      // as duas mãos no cabo, na frente do corpo (a de cá no peito; a de lá cruza até a barriga)
      const hx = k === 0 ? 9 : 10;
      const hy = k === 0 ? 27 : 32;
      P.poligono([[xo + 0.5, 23], [xo + 4.5, 23], [xo + 4.5, 26], [hx + 4.5, hy], [hx + 1, hy + 2.5], [xo, 28]], escuro(manga, tom), 'manga' + k);
      P.elipse(xo + 2.5, 24.5, 2.5, 2, escuro(manga, tom - 0.2), 'manga' + k);
      if (r.arregacado) {
        P.ret(xo, 27, 4.5, 1.5, escuro(manga, tom - 0.6), 'dobra' + k);
        P.poligono([[xo + 0.5, 28.5], [xo + 4.5, 28], [hx + 4.5, hy], [hx + 1, hy + 2.5]], escuro(m.pele, tom), 'antebraco' + k);
      }
      continue;
    }
    P.poligono([[xo + 0.5, 23], [xo + 4.5, 23], [xm + 4.5, ym], [xm, ym]], escuro(manga, tom), 'manga' + k);
    P.elipse(xo + 2.5, 24.5, 2.5, 2, escuro(manga, tom - 0.2), 'manga' + k);
    if (r.arregacado) {
      P.poligono([[xo + 0.3, 28], [xo + 4.2, 28], [xm + 4.5, ym], [xm, ym]], escuro(m.pele, tom), 'antebraco' + k);
      P.ret(xo, 27, 4.5, 1.5, escuro(manga, tom - 0.6), 'dobra' + k);
    } else if (m.luvas) {
      // o cano da luva, mais largo, com a dobra clara
      P.fileiras([[ym - 4, xm - 0.5, xm + 5], [ym - 3, xm, xm + 4.5], [ym - 2, xm, xm + 4.5], [ym - 1, xm, xm + 4.5]], escuro(m.luvas, tom), 'luva' + k);
      P.vinco(xm, ym - 4, xm + 4, ym - 4, 1.2);
    }
    // o punho fechado, redondo, com a linha dos dedos
    const fora = k === 0 ? -0.5 : 0.5;
    P.fileiras([[ym, xm - 0.5 + fora, xm + 4.5 + fora], [ym + 1, xm - 0.5 + fora, xm + 4.5 + fora], [ym + 2, xm + 0.5 + fora, xm + 3.5 + fora]], { ...escuro(mao, tom), forma: 'esfera' }, 'mao' + k);
    P.vinco(xm + (k === 0 ? 1 : 0), ym + 1, xm + (k === 0 ? 4 : 3), ym + 1, -0.6);
  }
  if (segura === 'vassoura') vassouraFrente(P, m, q);
  if (r.guarda && !cost) lancaFrente(P, m);
}

/**
 * Os braços sentada (X7-4). De frente: descem dos ombros e dobram para dentro, as duas mãos juntas no colo. De costas: só
 * os braços até o cotovelo (as mãos, na frente, ficam escondidas pelo corpo).
 */
function bracosSentada(P: Pintor, r: Roupa, m: Mat, cost: boolean): void {
  const manga = r.guarda ? m.malha : m.roupa;
  const mao = m.luvas ?? m.pele;
  const espelho = (pts: readonly (readonly [number, number])[]) => pts.map(([x, y]) => [QW - x, y] as const);
  for (const k of [0, 1] as const) {
    const tom = k === 1 ? 0.35 : 0;
    const lado = (pts: readonly (readonly [number, number])[]) => (k === 0 ? pts : espelho(pts));
    if (cost) {
      P.poligono(lado([[6, 23], [10.5, 23], [10.5, 29], [9.5, 31], [6.5, 31], [5, 28]]), escuro(manga, tom), 'manga' + k);
      P.elipse(k === 0 ? 8 : 24, 24.5, 2.5, 2, escuro(manga, tom - 0.2), 'manga' + k);
      if (r.arregacado) P.ret(k === 0 ? 5.5 : 21.5, 27, 5, 1.5, escuro(manga, tom - 0.6), 'dobra' + k);
      continue;
    }
    // o braço: do ombro ao cotovelo, do lado do corpo, e o antebraço deitado para o meio do colo
    P.poligono(lado([[6.5, 23], [10.5, 23], [11, 27.5], [14.5, 30], [13.5, 32.5], [8.5, 31], [5.5, 28]]), escuro(manga, tom), 'manga' + k);
    P.elipse(k === 0 ? 8.5 : 23.5, 24.5, 2.5, 2, escuro(manga, tom - 0.2), 'manga' + k);
    P.vinco(k === 0 ? 7 : 25, 28, k === 0 ? 10 : 22, 30, -0.7);
    if (r.arregacado) {
      P.poligono(lado([[7.5, 28.5], [11, 28], [14.5, 30], [13.5, 32.5], [9, 31]]), escuro(m.pele, tom), 'antebraco' + k);
      P.ret(k === 0 ? 5.5 : 21.5, 27, 5, 1.5, escuro(manga, tom - 0.6), 'dobra' + k);
    } else if (m.luvas) {
      // o cano da luva, mais largo, com a dobra clara
      P.poligono(lado([[11, 29], [14.5, 30], [13.5, 32.5], [10.5, 31.5]]), escuro(m.luvas, tom), 'luva' + k);
    }
  }
  // as mãos juntas no colo: a da direita da imagem por cima da outra
  P.fileiras([[31, 12, 16.5], [32, 11.5, 16.5], [33, 12, 16]], { ...mao, forma: 'esfera' }, 'mao0');
  P.fileiras([[31, 15.5, 20], [32, 15.5, 20.5], [33, 16, 20]], { ...escuro(mao, 0.3), forma: 'esfera' }, 'mao1');
  P.vinco(16, 31, 16, 33, -0.7);
}

function vassouraFrente(P: Pintor, m: Mat, q: number): void {
  const bal = [0, -2, -1, 2, 1, 0][q] ?? 0;
  const dy = P.dy;
  P.dy = 0;
  P.poligono([[8 + bal, 39], [14 + bal, 39], [16 + bal, 46], [5 + bal, 46]], { r: rampa(PALHA), pano: 0.6, luz: 2.4 }, 'palha');
  for (const x of [7, 9, 11, 13]) P.vinco(x + bal, 41, x + bal + (x < 11 ? -1 : 1), 45, -0.9);
  P.ret(8 + bal, 39, 6, 1, { r: rampa('#5a3a24'), luz: 2 }, 'amarra');
  P.dy = dy;
  P.linha(10, 20, 11 + bal, 39 - dy, { r: rampa(MADEIRA), luz: 2.6 }, 'cabo');
  P.linha(11, 20, 12 + bal, 39 - dy, { r: rampa(MADEIRA), luz: 1.6 }, 'cabo');
  // as mãos por cima do cabo: uma no peito, a outra na barriga
  P.fileiras([[27, 8.5, 13], [28, 8.5, 13.5], [29, 9, 13]], { ...m.pele, forma: 'esfera' }, 'mao0');
  P.fileiras([[32, 9.5, 14.5], [33, 9.5, 14.5], [34, 10, 14]], { ...escuro(m.pele, 0.3), forma: 'esfera' }, 'mao1');
  P.vinco(10, 28, 12, 28, -0.6);
  P.vinco(11, 33, 13, 33, -0.6);
}

function lancaFrente(P: Pintor, m: Mat): void {
  const dy = P.dy;
  P.dy = 0;
  P.linha(26, 6, 26, 46, { r: rampa('#6b4a2b'), luz: 2.6 }, 'haste');
  P.linha(27, 6, 27, 46, { r: rampa('#6b4a2b'), luz: 1.5 }, 'haste');
  P.poligono([[26.5, 0], [28.5, 4], [27.5, 6.5], [25.5, 6.5], [24.5, 4]], { r: rampa(ACO), luz: 2.8, forma: 'plano' }, 'ponta');
  P.ret(25, 7, 4, 2, { r: rampa('#9b3442'), luz: 2.3 }, 'fita');
  P.dy = dy;
  P.fileiras([[31, 24, 28.5], [32, 24, 28.5], [33, 24.5, 28]], escuro(m.pele, 0.3), 'mao-lanca');
}

/** A cabeça de frente: o capuz ou o cabelo de trás, o rosto, a franja, os olhos, a barba, os óculos e o chapéu. */
function cabecaFrente(P: Pintor, r: Roupa, m: Mat, chapeu: string): void {
  const pent = penteado(r);
  if (chapeu === 'capuz') {
    const c = capaDoCapuz(m);
    P.poligono([[6.5, 12], [25.5, 12], [24.5, 23], [7.5, 23]], c, 'capuz');
    P.elipse(16, 12.5, 9.8, 9.6, { ...c, forma: 'esfera', luz: 2.4 }, 'capuz');
    P.poligono([[14, 3.5], [16, 2], [18, 3.5]], { ...c, luz: 2.6 }, 'capuz');
    P.elipse(16, 16, 7.2, 8.2, escuro(c, 1.8), 'capuz-dentro', false);
    P.vinco(16, 2, 16, 6, -0.8);
    P.vinco(10, 5, 8, 10, 1);
    P.vinco(22, 6, 24, 12, -0.8);
  } else if (r.guarda) {
    // o elmo fica por cima; atrás dele, nada
  } else if (chapeu === 'bruxo' || chapeu === 'boina') {
    // sob o chapéu de bruxo ou boina: só a moldura baixa atrás das orelhas (nada vaza para cima da aba)
    P.fileiras(
      [[10, 8, 24], [11, 8, 24], [12, 7.5, 24.5], [13, 7.5, 24.5], [14, 7.5, 24.5], [15, 8, 24], [16, 8, 24], [17, 8.5, 23.5], [18, 9, 23]],
      m.cabelo,
      'cabelo',
    );
    if (pent === 'cacheado') for (const [x, y] of [[8, 13.5], [8, 16.5], [24, 13.5], [24, 16.5]] as const) P.elipse(x, y, 2.3, 2.3, m.cabelo, 'cabelo');
  } else if (pent !== 'raspado') {
    // o casco do cabelo, atrás do rosto
    P.elipse(16, 11.8, 9, 8.6, m.cabelo, 'cabelo');
    if (pent === 'cacheado') for (const [x, y] of [[7.5, 10], [8, 15], [24.5, 10], [24, 15], [11, 4.5], [16, 3.5], [21, 4.5]] as const) P.elipse(x, y, 2.6, 2.6, m.cabelo, 'cabelo');
    if (pent === 'coque') {
      P.elipse(16, 3.5, 4.4, 3.4, m.cabelo, 'coque');
      P.vinco(14, 2, 18, 5, -0.8);
    }
  }
  // o rosto
  P.fileiras(
    [
      [9, 12, 20],
      [10, 11, 21],
      [11, 10, 22],
      [12, 10, 22],
      [13, 10, 22],
      [14, 10, 22],
      [15, 10, 22],
      [16, 10, 22],
      [17, 10, 22],
      [18, 10, 22],
      [19, 10.5, 21.5],
      [20, 11, 21],
      [21, 12, 20],
      [22, 13.5, 18.5],
    ],
    m.pele,
    'rosto',
  );
  // a franja (mechas pontudas varridas para um lado) e as mechas do lado do rosto
  if (chapeu === 'capuz') {
    P.fileiras(
      [
        [8, 10, 22],
        [9, 9.5, 22.5],
        [10, 9.5, 22.5],
        [11, 9.5, 22.5],
        [12, 9.5, 15],
        [12, 16, 22.5],
        [13, 9.5, 14],
        [13, 17, 19],
        [13, 20, 22.5],
        [14, 9.5, 12],
        [14, 13, 14],
        [14, 21, 22.5],
        [15, 9.5, 11],
        [15, 21, 22.5],
        [16, 9.5, 11],
        [16, 21, 22.5],
        [17, 9.5, 10.5],
        [17, 21.5, 22.5],
      ],
      m.cabelo,
      'franja',
    );
    P.vinco(13, 8, 10, 11, 1.3);
    P.vinco(17, 8, 16, 11, 1);
    P.vinco(20, 9, 21, 12, -0.6);
  } else if (!r.guarda && pent !== 'raspado' && chapeu !== 'nenhum') {
    // sob a boina ou o chapéu: só o cabelo dos lados, sobre as orelhas
    P.fileiras([[10, 8.5, 11], [11, 8.5, 10.5], [12, 8.5, 10.5], [13, 8.5, 10.5], [14, 8.5, 10], [15, 8.5, 10], [10, 21, 23.5], [11, 21.5, 23.5], [12, 21.5, 23.5], [13, 21.5, 23.5], [14, 22, 23.5], [15, 22, 23.5]], m.cabelo, 'mecha');
    if (comprido(r)) P.fileiras([[16, 8, 10], [17, 8, 10], [18, 8, 10], [19, 8, 9.5], [16, 22, 24], [17, 22, 24], [18, 22, 24], [19, 22.5, 24]], m.cabelo, 'mecha');
  } else if (!r.guarda && pent === 'coque') {
    // puxado para o coque: risca no meio, a testa à mostra, uma mecha solta de cada lado
    P.fileiras(
      [
        [6, 9, 23],
        [7, 8.5, 23.5],
        [8, 8.5, 15.5],
        [8, 16.5, 23.5],
        [9, 8.5, 14],
        [9, 18, 23.5],
        [10, 8.5, 12],
        [10, 20, 23.5],
        [11, 8.5, 11],
        [11, 21, 23.5],
        [12, 8.5, 10.5],
        [12, 21.5, 23.5],
      ],
      m.cabelo,
      'franja',
    );
    P.fileiras([[13, 9, 10.5], [14, 9, 10.5], [15, 9, 10], [16, 9, 10], [17, 9.5, 10.5], [18, 9.5, 10.5], [13, 21.5, 23], [14, 21.5, 23], [15, 22, 23], [16, 22, 23], [17, 21.5, 22.5], [18, 21.5, 22.5]], m.cabelo, 'mecha');
    P.vinco(13, 6, 10, 10, 1.2);
    P.vinco(19, 6, 21, 9, -0.5);
  } else if (!r.guarda && (chapeu === 'bruxo' || chapeu === 'boina') && pent !== 'raspado') {
    P.fileiras(
      [[10, 6.5, 22.5], [11, 6.5, 23], [12, 6.5, 23], [13, 6.5, 22.5], [14, 7, 22], [15, 7, 21], [16, 7.5, 20]],
      m.cabelo,
      'cabelo',
    );
    if (pent === 'cacheado') for (const [x, y] of [[7, 13], [7, 16]] as const) P.elipse(x, y, 2.3, 2.3, m.cabelo, 'cabelo');
  } else if (!r.guarda && pent !== 'raspado') {
    P.fileiras(
      [
        [6, 9, 23],
        [7, 8, 24],
        [8, 8, 24],
        [9, 8, 24],
        [10, 8, 13],
        [10, 14, 24],
        [11, 8, 12],
        [11, 15, 19],
        [11, 20, 24],
        [12, 8, 11],
        [12, 16, 18],
        [12, 21, 24],
        [13, 8, 10],
        [13, 22, 24],
      ],
      m.cabelo,
      'franja',
    );
    const desce = pent === 'longo' || pent === 'cacheado' ? 22 : 19;
    const f: Fileira[] = [];
    for (let y = 14; y < desce; y++) f.push([y, 8, 10 - (y > desce - 3 ? 1 : 0)], [y, 22 + (y > desce - 3 ? 1 : 0), 24]);
    P.fileiras(f, m.cabelo, 'mecha');
    P.vinco(12, 7, 9, 10, 1.2);
    P.vinco(17, 7, 16, 10, 0.9);
  } else if (pent === 'raspado' && !r.guarda) {
    P.fileiras([[5, 11, 21], [6, 9, 23], [7, 8.5, 23.5], [8, 8.5, 23.5], [9, 9, 23]], escuro(m.cabelo, 0.6), 'raspado');
  }
  P.vinco(11, 14, 21, 14, chapeu === 'capuz' ? -1 : -0.6);
  P.vinco(10, 15, 10, 19, -0.5);
  olhosFrente(P, r, m);
  if (r.barba) {
    P.fileiras(
      [
        [16, 8.5, 10],
        [16, 22, 23.5],
        [17, 8.5, 10.5],
        [17, 21.5, 23.5],
        [18, 9, 11],
        [18, 21, 23],
        [19, 9, 12],
        [19, 20, 23],
        [20, 9.5, 22.5],
        [21, 10, 22],
        [22, 10.5, 21.5],
        [23, 11.5, 20.5],
        [24, 13, 19],
      ],
      m.cabelo,
      'barba',
    );
    P.fileiras([[19, 12.5, 19.5]], escuro(m.cabelo, -0.3), 'bigode');
    P.cor([[15, 21], [16, 21]], luz(m.boca, -0.3));
    P.vinco(16, 22, 16, 23, -0.8);
  }
  if (r.guarda) elmoFrente(P, m);
  else if (chapeu === 'boina') {
    P.elipse(16, 6.5, 9.6, 4.6, m.chapeu, 'boina');
    P.fileiras([[9, 9, 23], [10, 9.5, 22.5]], escuro(m.chapeu, 0.9), 'aba');
    P.vinco(10, 6, 22, 6, -0.5);
    P.cor([[15, 2], [16, 2]], luz(m.chapeu.r[2], 0.3));
  } else if (chapeu === 'bruxo') {
    const c: Tinta = { r: rampa('#3a2f5c'), pano: 0.3 };
    P.poligono([[9.5, 9.5], [22.5, 9.5], [18.5, 4.5], [17.5, 2], [20.5, 1], [15.5, 1], [13, 4.5]], c, 'chapeu');
    P.elipse(16, 10.2, 12.8, 2.0, escuro(c, 0.35), 'aba');
    P.fileiras([[8, 10, 22], [9, 9.5, 22.5]], m.ouro, 'fita');
    P.cor([[15, 8], [16, 8], [15, 9], [16, 9]], rgb('#fff0b0'));
    P.vinco(13.5, 6.5, 16, 2, 0.8);
  }
}

function olhosFrente(P: Pintor, r: Roupa, m: Mat): void {
  // olhos grandes: cílio em cima, sclera discreta no canto, íris com brilho e boca legível em qualquer pele
  const irisBaixo = mistura(OLHO_CLARO, m.pele.r[1], 0.4);
  const palpebra = mistura(SCLERA, m.pele.r[2], 0.55);
  for (const [a, b, c] of [[11, 12, 13], [20, 19, 18]] as const) {
    P.cor([[a, 15], [b, 15], [c, 15]], OLHO);
    P.cor([[a, 16], [c, 16], [b, 17], [c, 17]], OLHO);
    P.cor([[a, 17]], SCLERA);
    P.cor([[b, 16]], BRANCO);
    P.cor([[a, 18]], palpebra);
    P.cor([[b, 18], [c, 18]], irisBaixo);
  }
  P.cor([[11, 19], [20, 19]], m.rubor);
  P.tom([[15, 16], [15, 17], [16, 17]], 0.55);
  P.tom([[16, 19]], -0.6);
  if (!r.barba) P.cor([[15, 21], [16, 21]], m.boca);
  if (r.oculos) {
    const aro = rgb('#3a2a20');
    const anel = (x0: number): [number, number][] => [
      [x0 + 1, 14], [x0 + 2, 14], [x0 + 3, 14], [x0, 15], [x0 + 4, 15], [x0, 16], [x0 + 4, 16], [x0, 17], [x0 + 4, 17], [x0 + 1, 18], [x0 + 2, 18], [x0 + 3, 18],
    ];
    P.cor([...anel(9), ...anel(18), [14, 16], [15, 15], [16, 15], [17, 16]], aro, 'oculos');
    P.cor([[11, 15], [20, 15]], rgb('#f4f0e6'));
  }
}

function elmoFrente(P: Pintor, m: Mat): void {
  P.elipse(16, 2.5, 2.4, 3, { r: rampa('#b23a48'), forma: 'esfera', luz: 2.4 }, 'pluma');
  P.elipse(16, 11, 8.8, 7.5, m.aco, 'elmo', true, 11);
  P.fileiras([[10, 7, 25], [11, 7, 25]], escuro(m.aco, -0.1), 'aba-elmo');
  P.fileiras([[13, 6.5, 9.5], [14, 6.5, 9.5], [15, 7, 9.5], [16, 7, 9.5], [17, 7.5, 9.5], [13, 22.5, 25.5], [14, 22.5, 25.5], [15, 22.5, 25], [16, 22.5, 25], [17, 22.5, 24.5]], escuro(m.aco, 0.3), 'jugular');
  P.ret(15, 11, 2, 6, escuro(m.aco, 0.1), 'nasal');
  P.vinco(10, 5, 13, 3, 1.2);
}

// ---------------------------------------------------------------------------------------------------------------
// De costas (3)
// ---------------------------------------------------------------------------------------------------------------

function costas(P: Pintor, r: Roupa, m: Mat, po: Pose, q: number): void {
  // sentada (X7-4): o corpo acaba no assento (as pernas ficam na frente, escondidas pelo corpo e embaixo da mesa)
  const S = po.senta ? SENTA : 0;
  const u = po.sobe;
  const chapeu = chapeuDe(r);
  P.dy = 0;
  if (!po.senta) pernasFrente(P, r, m, { ...po, pe: [po.pe[0], po.pe[1]] }, true);
  P.dy = u + S;
  tronco(P, r, m, po, true, u);
  bracosFrente(P, r, m, po, true, q);
  // a capa cobrindo as costas, com dobras, e a barra balançando
  if (m.capa && po.senta) {
    // sentada, a capa cai reta até o assento e abre um pouco nele
    P.poligono([[10, 22], [22, 22], [22.5, 31], [25.5, 34.5 - u], [25, 35 - u], [7, 35 - u], [6.5, 34.5 - u], [9.5, 31]], m.capa, 'capa');
    for (const [x, d] of [[11, 0.8], [14, -0.9], [18, -0.9], [21, -1]] as const) P.vinco(x, 27, x + (x < 16 ? -1 : 1), 34 - u, d);
    P.vinco(8, 34 - u, 24, 34 - u, -0.8);
  } else if (m.capa) {
    const dx = po.anda ? (po.pe[0] - po.pe[1]) * 0.5 : 0;
    P.poligono([[10, 22], [22, 22], [22, 31], [24.5 + dx, 39 - u], [7.5 + dx, 39 - u], [10, 31]], m.capa, 'capa');
    for (const [x, d] of [[11, 0.8], [14, -0.9], [18, -0.9], [21, -1]] as const) P.vinco(x, 27, x + Math.round(dx) + (x < 16 ? -1 : 1), 38 - u, d);
    P.vinco(7 + Math.round(dx), 38 - u, 25 + Math.round(dx), 38 - u, -0.8);
  }
  // a bolsa no quadril esquerdo, com a alça cruzando as costas (sentada, ela pousa no assento, ao lado)
  if (r.bolsa && !r.vestido) {
    P.linha(22, 21, 11, 31, m.couro, 'alca-bolsa');
    if (po.senta) P.dy = u + S - 2;
    P.fileiras([[31, 5.5, 11.5], [32, 4.5, 12.5], [33, 4, 12.5], [34, 4, 12.5], [35, 4, 12.5], [36, 4.5, 12], [37, 5.5, 11]], { ...m.couro, forma: 'esfera' }, 'bolsa');
    P.fileiras([[31, 5.5, 11.5], [32, 4.5, 12.5], [33, 5, 12]], escuro(m.couro, -0.5), 'aba');
    P.cor([[8, 34]], rgb('#e2c46a'));
    P.dy = u + S;
  }
  if (r.leva === 'vassoura') {
    const bal = [0, 2, 1, -2, -1, 0][q] ?? 0;
    P.dy = 0;
    P.poligono([[22 + bal, 39], [26 + bal, 39], [28 + bal, 46], [20 + bal, 46]], { r: rampa(PALHA), pano: 0.6, luz: 2.2 }, 'palha');
    P.linha(24, 22 + u, 24 + bal, 39, { r: rampa(MADEIRA), luz: 2.2 }, 'cabo');
    P.dy = u;
  }
  if (r.leva === 'livros') P.fileiras([[27, 24.5, 26], [28, 24.5, 26], [29, 24.5, 26]], { r: rampa('#5a3a2a'), luz: 1.8 }, 'livros');
  if (r.guarda && !po.senta) {
    P.dy = 0;
    P.linha(5, 6, 5, 46, { r: rampa('#6b4a2b'), luz: 2.2 }, 'haste');
    P.poligono([[5.5, 0], [7.5, 4], [6.5, 6.5], [4.5, 6.5], [3.5, 4]], { r: rampa(ACO), luz: 2.8, forma: 'plano' }, 'ponta');
    P.dy = u + S;
  }
  // a cabeça de costas
  if (chapeu === 'capuz') {
    const c = capaDoCapuz(m);
    P.poligono([[8, 17], [24, 17], [25, 25.5], [16, 30], [7, 25.5]], c, 'capuz-cai');
    P.vinco(10, 24, 16, 30, -0.9);
    P.vinco(22, 24, 16, 30, -0.9);
    P.vinco(7, 22, 8, 26, 0.9);
    P.elipse(16, 12.5, 9.8, 9.8, { ...c, forma: 'esfera', luz: 2.4 }, 'capuz');
    P.poligono([[14, 3.5], [16, 2], [18, 3.5]], { ...c, luz: 2.6 }, 'capuz');
    P.vinco(16, 1, 16, 20, -1);
    P.vinco(12, 5, 9, 14, 1);
    P.vinco(20, 7, 23, 16, -0.8);
    return;
  }
  const pent = penteado(r);
  if (r.guarda) {
    P.ret(13.5, 16, 5, 18, m.cabelo, 'tranca');
    for (let y = 18; y < 33; y += 3) P.vinco(14, y, 17, y + 1, -1);
    P.elipse(16, 2.5, 2.4, 3, { r: rampa('#b23a48'), forma: 'esfera', luz: 2.2 }, 'pluma');
    P.elipse(16, 10.5, 9.6, 8.5, m.aco, 'elmo', true, 13);
    P.poligono([[7, 12], [25, 12], [24, 19], [8, 19]], escuro(m.aco, 0.3), 'nuca');
    return;
  }
  if (pent === 'raspado') P.elipse(16, 12, 8.6, 9, escuro(m.cabelo, 0.7), 'cabelo');
  else if (chapeu !== 'nenhum') {
    // sob a boina ou o chapéu: o cabelo da nuca, e o pescoço embaixo
    P.ret(12, 16, 8, 7, escuro(m.pele, 0.4), 'pescoco');
    if (comprido(r)) P.poligono([[8, 14], [24, 14], [25, pent === 'longo' ? 32 : 26], [7, pent === 'longo' ? 32 : 26]], m.cabelo, 'cabelo-tras');
    P.fileiras([[10, 8, 24], [11, 8, 24], [12, 8, 24], [13, 8.5, 23.5], [14, 9, 23], [15, 9.5, 12.5], [15, 14, 18], [15, 19.5, 22.5], [16, 10, 12], [16, 15, 17], [16, 20, 22]], m.cabelo, 'cabelo');
    for (const x of [11, 14, 18, 21]) P.vinco(x, 12, x + (x < 16 ? -1 : 1), 15, -0.7);
  } else {
    if (comprido(r)) P.poligono([[8, 14], [24, 14], [25, pent === 'longo' ? 32 : 26], [7, pent === 'longo' ? 32 : 26]], m.cabelo, 'cabelo-tras');
    if (pent === 'coque') P.ret(12, 17, 8, 5, escuro(m.pele, 0.4), 'pescoco');
    P.elipse(16, 11.5, 9, pent === 'coque' ? 8 : 9.6, m.cabelo, 'cabelo');
    if (pent !== 'coque') P.fileiras([[20, 10, 22], [21, 11, 21]], m.cabelo, 'cabelo');
    for (const x of [12, 15, 18, 21]) P.vinco(x, pent === 'coque' ? 17 : 6, 16 + (x - 16) * 0.4, pent === 'coque' ? 8 : 19, pent === 'coque' ? 0.9 : -0.7);
    if (pent === 'cacheado') for (const [x, y] of [[8, 9], [24, 9], [9, 16], [23, 16], [16, 3.5]] as const) P.elipse(x, y, 2.8, 2.8, m.cabelo, 'cabelo');
    if (pent === 'coque') {
      P.elipse(16, 6, 4.8, 4.2, m.cabelo, 'coque');
      P.vinco(13, 5, 19, 7, -0.9);
      P.vinco(14, 3, 17, 4, 1);
    }
  }
  if (chapeu === 'boina') {
    P.elipse(16, 7.5, 10, 5.4, m.chapeu, 'boina');
    P.vinco(8, 11, 24, 11, -0.8);
    P.cor([[15, 2], [16, 2]], luz(m.chapeu.r[2], 0.3));
  } else if (chapeu === 'bruxo') {
    const c: Tinta = { r: rampa('#3a2f5c'), pano: 0.3 };
    P.poligono([[9.5, 9.5], [22.5, 9.5], [19, 4.5], [16.5, 1], [11.5, 1], [14.5, 2.5], [13.5, 5]], c, 'chapeu');
    P.elipse(16, 10.2, 12.8, 2.0, escuro(c, 0.35), 'aba');
    P.fileiras([[8, 10, 22], [9, 9.5, 22.5]], m.ouro, 'fita');
    P.vinco(16, 2, 19, 7, -0.7);
  }
}

// ---------------------------------------------------------------------------------------------------------------
// De lado (2, olhando para a direita; o 1 é o espelho)
// ---------------------------------------------------------------------------------------------------------------

function lado(P: Pintor, r: Roupa, m: Mat, po: Pose, q: number): void {
  // sentada (X7-4): o tronco e a cabeça descem `SENTA`; a coxa vai na horizontal e a canela desce até o chão
  const S = po.senta ? SENTA : 0;
  const u = po.sobe;
  const chapeu = chapeuDe(r);
  const vento = po.anda ? (q % 2 ? 3 : 2) : 0;
  // atrás de tudo: a capa esvoaçando, o cabelo comprido
  P.dy = u + S;
  if (m.capa && po.senta) {
    // sentada, a capa desce pelas costas e pousa no assento, atrás do quadril
    P.poligono([[16, 20], [10, 22], [7.5, 29], [6, 34.5 - u], [7, 35.5 - u], [13, 35.5 - u], [15, 33]], escuro(m.capa, 0.3), 'capa-tras');
    P.vinco(10, 27, 8, 34 - u, -0.9);
  } else if (m.capa) {
    P.poligono([[16, 20], [10, 22], [7 - vento, 29], [4 - vento, 38 - u], [6 - vento, 40 - u], [12, 40 - u], [15, 38]], escuro(m.capa, 0.3), 'capa-tras');
    P.vinco(10 - vento, 27, 7 - vento, 38 - u, -0.9);
    P.vinco(8 - vento, 28, 6 - vento, 33, 1);
  }
  if (comprido(r)) P.poligono([[8, 12], [14, 12], [15, penteado(r) === 'longo' ? 31 : 25], [8, penteado(r) === 'longo' ? 31 : 25]], escuro(m.cabelo, 0.3), 'cabelo-tras');
  if (r.guarda) {
    P.ret(9, 16, 5, 17, escuro(m.cabelo, 0.2), 'tranca');
    for (let y = 18; y < 32; y += 3) P.vinco(9, y, 12, y + 1, -1);
  }
  // o braço de longe (atrás do corpo; aparece quando balança)
  const manga = r.guarda ? m.malha : m.roupa;
  const mao = m.luvas ?? m.pele;
  if (!r.leva && po.bal !== 0) {
    const hx = 14.5 - po.bal * 3;
    P.poligono([[14, 23], [18, 23], [hx + 4, 34], [hx, 34]], escuro(manga, 0.8), 'braco-longe');
    P.fileiras([[34, hx - 0.5, hx + 4], [35, hx - 0.5, hx + 4], [36, hx, hx + 3.5]], escuro(mao, 0.8), 'mao-longe');
  }
  // as pernas: a de longe, mais escura, e a de perto
  P.dy = 0;
  if (po.senta) pernasDeLado(P, r, m);
  else if (r.vestido) {
    for (const [pe, k] of [[po.longe, 1], [po.perto, 0]] as const) {
      const sola = 46 - pe.ar;
      const x0 = 14 + Math.round(pe.x * 0.75);
      P.fileiras([[sola - 4, x0 + 0.5, x0 + 4.5], [sola - 3, x0 + 0.5, x0 + 4.5], [sola - 2, x0 + 0.5, x0 + 5.5], [sola - 1, x0, x0 + 6.5], [sola, x0, x0 + 6.5]], k ? escuro(m.bota, 0.4) : m.bota, 'sapato' + k);
      P.vinco(x0, sola, x0 + 6, sola, -1.2);
    }
  } else {
    perna(P, m, po.longe, true);
    perna(P, m, po.perto, false);
  }
  // o tronco
  P.dy = u + S;
  // sentada: onde a roupa acaba (no colo, sobre a coxa)
  const fim = 34 - u;
  if (r.vestido && po.senta) {
    // a saia no colo: do quadril ao joelho, e caindo um pouco à frente da canela
    P.poligono([[12, 22], [20, 22], [20.5, 31], [11.5, 31]], m.roupa, 'tronco');
    P.poligono([[11.5, 30], [20.5, 30], [25.5, 31.5], [26.5, 34], [26, 38 - u], [21, 38 - u], [20, fim], [9.5, fim]], m.roupa, 'saia');
    P.vinco(13, 32, 11, fim - 1, -0.8);
    P.vinco(21, 32, 24, 36 - u, -0.8);
    if (m.avental) P.poligono([[17.5, 23], [20.5, 23], [20.5, 30.5], [25, 32], [25.5, 35 - u], [18, fim]], m.avental, 'avental');
    P.ret(11.5, 30, 9, 2, escuro(m.roupa, 0.9), 'faixa');
  } else if (r.vestido) {
    const dx = q === 1 || q === 3 ? 1 : 0;
    P.poligono([[12, 22], [20, 22], [20.5, 31], [11.5, 31]], m.roupa, 'tronco');
    P.poligono([[11.5, 30], [20.5, 30], [23.5 + dx, 42 - u], [9 - dx, 42 - u]], m.roupa, 'saia');
    for (const x of [13, 17, 20]) P.vinco(x, 33, x + (x > 16 ? 1 : -1), 40 - u, -0.8);
    P.vinco(9, 41 - u, 23, 41 - u, -0.8);
    if (m.avental) {
      P.poligono([[17.5, 23], [20.5, 23], [20.5, 31], [22.5 + dx, 40 - u], [16.5, 40 - u], [17.5, 31]], m.avental, 'avental');
      P.vinco(19, 33, 20 + dx, 39 - u, -0.7);
      if (r.leva === 'livros') {
        P.linha(19, 22, 14, 32, m.couro, 'alca-bolsa');
        P.fileiras([[32, 12.5, 16.5], [33, 12, 17], [34, 12, 17], [35, 12, 17], [36, 12.5, 16.5]], { ...m.couro, forma: 'esfera' }, 'bolsinha');
        P.fileiras([[32, 12.5, 16.5], [33, 12, 17]], escuro(m.couro, -0.5), 'aba');
      }
    }
    P.ret(11.5, 30, 9, 2, r.guarda ? m.ouro : escuro(m.roupa, 0.9), 'faixa');
  } else if (r.guarda) {
    const pe = po.senta ? fim : 38;
    P.poligono([[12, 22], [20, 22], [21, pe], [11, pe]], m.malha, 'tronco');
    P.poligono([[13, 22], [20, 22], [20.5, pe + 1], [12.5, pe + 1]], m.roupa, 'tabardo');
    P.ret(12.5, pe, 8, 1, m.ouro, 'tabardo');
    P.ret(11.5, 32, 9.5, 2, m.couro, 'cinto');
  } else if (po.senta) {
    // a túnica: a aba de trás no assento, a da frente deitada sobre a coxa
    P.poligono([[12, 22], [20, 22], [20.5, 30], [21, 32], [20.5, fim], [10.5, fim], [11, 32], [11, 30]], m.roupa, 'tronco');
    P.vinco(18, 33, 19, fim - 1, -0.8);
    P.vinco(13, 33, 12, fim - 1, -0.6);
    P.fileiras([[fim, 10.5, 20.5]], m.ouro, 'friso', false);
    if (m.avental) {
      P.poligono([[17, 25], [20.5, 25], [21, 31], [21.5, fim], [16, fim], [16.5, 31]], m.avental, 'avental');
      P.linha(17, 22, 17, 25, m.avental, 'alca');
      P.linha(13, 22, 17, 25, escuro(m.avental, 0.5), 'alca');
    }
    P.ret(11, 30, 10, 2, m.couro, 'cinto');
    P.vinco(11, 30, 20, 30, 0.8);
    P.fileiras([[30, 19.5, 21.5], [31, 19.5, 21.5]], m.ouro, 'fivela');
  } else {
    P.poligono([[12, 22], [20, 22], [20.5, 30], [20, 32], [22, 38], [10, 38], [11.5, 32], [11, 30]], m.roupa, 'tronco');
    P.vinco(18, 33, 20, 37, -0.8);
    P.vinco(13, 33, 12, 37, -0.6);
    P.fileiras([[37, 10, 22]], m.ouro, 'friso', false);
    if (m.avental) {
      P.poligono([[17, 25], [20.5, 25], [21, 31], [22.5, 40], [16, 40], [16.5, 31]], m.avental, 'avental');
      P.linha(17, 22, 17, 25, m.avental, 'alca');
      P.linha(13, 22, 17, 25, escuro(m.avental, 0.5), 'alca');
    }
    P.ret(11, 30, 10, 2, m.couro, 'cinto');
    P.vinco(11, 30, 20, 30, 0.8);
    P.fileiras([[30, 19.5, 21.5], [31, 19.5, 21.5]], m.ouro, 'fivela');
    if (r.arregacado) P.poligono([[10.5, 31], [13, 31], [13, 37], [11, 38], [10, 36]], { r: rampa('#4f7f78'), pano: 0.5 }, 'pano');
  }
  // a bolsa no quadril de trás, a alça cruzando o peito (sentada, ela pousa no assento, atrás)
  if (r.bolsa && !r.vestido) {
    P.linha(19, 22, 11, 32, m.couro, 'alca-bolsa');
    if (po.senta) P.dy = u + S - 4;
    P.fileiras([[32, 5.5, 11.5], [33, 4.5, 12], [34, 4, 12], [35, 4, 12], [36, 4, 12], [37, 4, 12], [38, 4.5, 11.5], [39, 5.5, 10.5]], { ...m.couro, forma: 'esfera' }, 'bolsa');
    P.fileiras([[32, 5.5, 11.5], [33, 4.5, 12], [34, 5, 12]], escuro(m.couro, -0.5), 'aba');
    P.cor([[8, 35]], rgb('#e2c46a'));
    P.dy = u + S;
  }
  // o braço de perto, com o que leva
  if (po.senta) {
    // o braço desce do ombro e a mão pousa na coxa, à frente
    P.poligono([[13.5, 22.5], [18.5, 22.5], [19, 27], [21.5, 30], [21, 32.5], [17, 31.5], [14.5, 28.5]], manga, 'braco');
    P.vinco(16, 27, 18, 30, -0.7);
    if (r.arregacado) {
      P.poligono([[15, 28.5], [18.5, 27.5], [21.5, 30], [21, 32.5], [17, 31.5]], m.pele, 'antebraco');
      P.ret(13.5, 27, 5, 1.5, escuro(manga, -0.6), 'dobra');
    } else if (m.luvas) P.poligono([[18, 28.5], [21.5, 30], [21, 32.5], [17.5, 31.5]], m.luvas, 'luva');
    P.fileiras([[31, 19.5, 23], [32, 19.5, 23.5], [33, 20, 23]], { ...mao, forma: 'esfera' }, 'mao');
    P.vinco(20.5, 32, 22.5, 32, -0.6);
  } else if (r.leva === 'livros') {
    P.poligono([[13.5, 22.5], [18.5, 22.5], [19, 29], [16, 31], [14, 28]], manga, 'manga');
    for (const [y, alto, dx, cor] of [[24, 2, 0.5, '#8a5a2a'], [26, 2, -0.5, '#5a6a2a'], [28, 2, 0.5, '#2c4a78'], [30, 3, 0, '#7e2e26']] as const) {
      const f: Fileira[] = [];
      for (let k = 0; k < alto; k++) f.push([y + k, 18.5 + dx, 26 + dx]);
      P.fileiras(f, { r: rampa(cor), luz: 2.3, forma: 'plano' }, 'livro' + y);
      P.fileiras(f.map(([yy]) => [yy, 24 + dx, 26 + dx] as const), { r: rampa('#efe4c4'), luz: 2.4, forma: 'plano' }, 'folhas' + y, false);
    }
    P.poligono([[15, 29], [19, 29.5], [25, 31.5], [25, 34], [17, 34], [15, 32]], escuro(manga, -0.1), 'antebraco');
    P.fileiras([[30, 24.5, 27.5], [31, 24.5, 28], [32, 25, 27.5]], { ...m.pele, forma: 'esfera' }, 'mao');
  } else if (r.leva === 'vassoura') {
    const bal = [0, 2, 1, -2, -1, 0][q] ?? 0;
    P.dy = 0;
    P.poligono([[20 + bal, 39], [24 + bal, 39], [27 + bal, 46], [18 + bal, 46]], { r: rampa(PALHA), pano: 0.6, luz: 2.4 }, 'palha');
    for (const x of [20, 22, 24]) P.vinco(x + bal, 41, x + bal + (x - 21), 45, -0.9);
    P.ret(20 + bal, 39, 4, 1, { r: rampa('#5a3a24'), luz: 2 }, 'amarra');
    P.dy = u;
    P.linha(21, 17, 22 + bal, 39 - u, { r: rampa(MADEIRA), luz: 2.4 }, 'cabo');
    P.poligono([[14, 23], [18, 23], [21.5, 27], [19.5, 30], [14.5, 28]], manga, 'manga');
    if (r.arregacado) P.poligono([[16.5, 26], [18.5, 25], [21.5, 27], [19.5, 30]], m.pele, 'antebraco');
    P.fileiras([[25, 20, 23.5], [26, 20, 24], [27, 20.5, 23.5]], m.pele, 'mao');
    P.fileiras([[30, 21, 24.5], [31, 21, 25], [32, 21.5, 24.5]], escuro(m.pele, 0.2), 'mao2');
  } else {
    const hx = 15 + po.bal * 3;
    const hy = 34 - Math.abs(po.bal);
    P.poligono([[13.5, 22.5], [18.5, 22.5], [hx + 4, hy], [hx, hy]], manga, 'braco');
    if (r.arregacado) {
      P.poligono([[14, 28], [18, 28], [hx + 4, hy], [hx, hy]], m.pele, 'antebraco');
      P.ret(13.5, 27, 5, 1.5, escuro(manga, -0.6), 'dobra');
    } else if (m.luvas) {
      P.fileiras([[hy - 4, hx - 0.5, hx + 4.5], [hy - 3, hx - 0.5, hx + 4.5], [hy - 2, hx, hx + 4], [hy - 1, hx, hx + 4]], m.luvas, 'luva');
      P.vinco(Math.round(hx), hy - 4, Math.round(hx) + 4, hy - 4, 1.2);
    }
    P.fileiras([[hy, hx - 0.5, hx + 4.5], [hy + 1, hx - 0.5, hx + 4.5], [hy + 2, hx, hx + 4]], mao, 'mao');
    P.vinco(Math.round(hx) + 1, hy + 1, Math.round(hx) + 3, hy + 1, -0.6);
  }
  if (r.guarda && !po.senta) {
    P.dy = 0;
    P.linha(23, 6, 23, 46, { r: rampa('#6b4a2b'), luz: 2.6 }, 'haste');
    P.poligono([[23.5, 0], [25.5, 4], [24.5, 6.5], [22.5, 6.5], [21.5, 4]], { r: rampa(ACO), luz: 2.8, forma: 'plano' }, 'ponta');
    P.ret(22, 7, 3, 2, { r: rampa('#9b3442'), luz: 2.3 }, 'fita');
    P.dy = u;
    P.fileiras([[28, 21, 25], [29, 21, 25], [30, 21.5, 24.5]], m.pele, 'mao-lanca');
  }
  // o manto sobre o ombro
  if (m.capa || chapeu === 'capuz') {
    const c = capaDoCapuz(m);
    P.poligono([[11, 20.5], [19.5, 20.5], [21, 23.5], [20.5, 27], [16, 28], [11, 27], [9.5, 24]], c, 'manto');
    P.vinco(17, 24, 19, 27, -0.9);
    P.vinco(12, 23, 11, 26, 1);
  }
  if (m.lenco) P.poligono([[15, 21], [21, 21], [21.5, 23.5], [16, 24]], m.lenco, 'lenco');
  // a cabeça
  cabecaLado(P, r, m, chapeu);
}

/**
 * As pernas sentada, de lado (X7-4; olhando para a direita): a coxa na horizontal, do quadril ao joelho, e a canela na
 * vertical até o pé no chão; a de longe, mais escura, um pouco atrás. Vestido: só os sapatos sob a saia.
 */
function pernasDeLado(P: Pintor, r: Roupa, m: Mat): void {
  for (const longe of [true, false]) {
    const dx = longe ? -1.5 : 0;
    const bota = longe ? escuro(m.bota, 0.45) : m.bota;
    const nome = longe ? 'perna-longe' : 'perna';
    if (r.vestido) {
      P.fileiras([[43, 20.5 + dx, 25 + dx], [44, 20.5 + dx, 25.5 + dx], [45, 20 + dx, 26.5 + dx], [46, 20 + dx, 26.5 + dx]], bota, 'sapato' + nome);
      P.vinco(20 + dx, 46, 26 + dx, 46, -1.2);
      continue;
    }
    const calca = longe ? escuro(m.calca, 0.45) : m.calca;
    // a coxa (o quadril atrás, o joelho redondo na frente)
    const em = longe ? -1 : 0;
    P.poligono([[11.5, 36 + em], [22.5 + dx, 36 + em], [25 + dx, 37 + em], [26 + dx, 39.5], [25.5 + dx, 41.5], [20 + dx, 41.5], [11.5, 41.5]], { ...calca, forma: 'cilindro' }, nome);
    P.vinco(13, 37 + em, 22 + dx, 37 + em, 0.7);
    // a canela coberta pela bota de cano alto, com a dobra clara, e o pé à frente
    const x0 = 20.5 + dx;
    P.fileiras(
      [
        [41, x0 - 0.5, x0 + 5.5],
        [42, x0, x0 + 5],
        [43, x0, x0 + 5],
        [44, x0, x0 + 5.5],
        [45, x0, x0 + 7],
        [46, x0, x0 + 7],
      ],
      bota,
      'bota-' + nome,
    );
    P.tom([[Math.round(x0), 41], [Math.round(x0) + 1, 41], [Math.round(x0) + 2, 41], [Math.round(x0) + 3, 41], [Math.round(x0) + 4, 41]], 1);
    P.vinco(Math.round(x0) + 1, 46, Math.round(x0) + 6, 46, -1.3);
    P.tom([[Math.round(x0) + 5, 44]], 1);
  }
}

function perna(P: Pintor, m: Mat, pe: { x: number; ar: number }, longe: boolean): void {
  const sola = 46 - pe.ar;
  const x0 = 13.5 + pe.x;
  const nome = longe ? 'perna-longe' : 'perna';
  const calca = longe ? escuro(m.calca, 0.45) : m.calca;
  P.poligono([[13, 35], [18.5, 35], [x0 + 5, sola - 4.5], [x0 + 0.5, sola - 4.5]], calca, nome);
  const bota = longe ? escuro(m.bota, 0.45) : m.bota;
  P.fileiras(
    [
      [sola - 5, x0, x0 + 5.5],
      [sola - 4, x0 + 0.5, x0 + 5],
      [sola - 3, x0 + 0.5, x0 + 5],
      [sola - 2, x0 + 0.5, x0 + 6],
      [sola - 1, x0 + 0.5, x0 + 7],
      [sola, x0 + 0.5, x0 + 7],
    ],
    bota,
    'bota-' + nome,
  );
  P.tom([[Math.round(x0), sola - 5], [Math.round(x0) + 1, sola - 5], [Math.round(x0) + 2, sola - 5], [Math.round(x0) + 3, sola - 5], [Math.round(x0) + 4, sola - 5]], 1);
  P.vinco(Math.round(x0) + 1, sola, Math.round(x0) + 6, sola, -1.3);
  P.tom([[Math.round(x0) + 5, sola - 2]], 1);
}

/** A cabeça de lado (olhando para a direita): perfil, orelha, olho grande, franja e o que vai em cima. */
function cabecaLado(P: Pintor, r: Roupa, m: Mat, chapeu: string): void {
  const pent = penteado(r);
  if (chapeu === 'capuz') {
    const c = capaDoCapuz(m);
    P.poligono([[8, 5], [3, 15], [4.5, 23], [12, 23], [11, 12]], escuro(c, 0.4), 'capuz-ponta');
    P.elipse(14, 12, 9.6, 9.8, { ...c, forma: 'esfera', luz: 2.5 }, 'capuz');
    P.poligono([[9.5, 4], [12, 0.5], [15, 2.5]], { ...c, luz: 2.6 }, 'capuz');
    P.poligono([[15, 8], [22, 8], [23.5, 11], [23.5, 22.5], [14.5, 22.5]], escuro(c, 1.8), 'capuz-dentro', false);
    P.vinco(9, 5, 7, 12, 1);
    P.vinco(11, 15, 11, 21, -0.9);
    P.vinco(6, 16, 5, 21, -0.7);
  } else if (!r.guarda && (chapeu === 'bruxo' || chapeu === 'boina') && pent !== 'raspado') {
    P.fileiras(
      [[10, 6.5, 22.5], [11, 6.5, 23], [12, 6.5, 23], [13, 6.5, 22.5], [14, 7, 22], [15, 7, 21], [16, 7.5, 20]],
      m.cabelo,
      'cabelo',
    );
    if (pent === 'cacheado') for (const [x, y] of [[7, 13], [7, 16]] as const) P.elipse(x, y, 2.3, 2.3, m.cabelo, 'cabelo');
  } else if (!r.guarda && pent !== 'raspado') {
    P.elipse(14.6, 11.8, 9, 8.6, m.cabelo, 'cabelo');
    if (pent === 'coque') {
      P.elipse(10.5, 4.5, 4.4, 3.6, m.cabelo, 'coque');
      P.vinco(8, 4, 13, 5, -0.8);
    }
    if (pent === 'cacheado') for (const [x, y] of [[6.5, 10], [7, 15], [10, 4.5], [16, 3.5], [21.5, 5]] as const) P.elipse(x, y, 2.6, 2.6, m.cabelo, 'cabelo');
  }
  // o rosto de perfil (A2-6c): a testa reta, o NARIZ uma pontinha de 1 px logo abaixo do olho (o contorno em volta faz
  // o "<" da ponta; antes eram 4 fileiras arredondadas na altura do olho, um calombo), e daí a cara volta em diagonal
  // até o queixo pequeno. Quem tem barba (o zelador, mais velho) tem o nariz maior: a ponta desce em 2 fileiras.
  // No capuz, mais fundo: a nuca fica na sombra dele.
  const tras = chapeu === 'capuz' ? 2 : 0;
  const grande = !!r.barba;
  P.fileiras(
    [
      [9, 15 + tras, 22],
      [10, 14 + tras, 23],
      [11, 14 + tras, 23],
      [12, 14 + tras, 23],
      [13, 14 + tras, 23],
      [14, 14 + tras, 23],
      [15, 14 + tras, 23],
      [16, 14 + tras, 23],
      [17, 14 + tras, grande ? 24 : 23],
      [18, 14 + tras, grande ? 25 : 24],
      [19, 14.5 + tras, 23],
      [20, 15 + tras, 23],
      [21, 15.5 + tras, 22],
      [22, 17 + tras, 21],
    ],
    m.pele,
    'rosto',
  );
  // a luz na ponta do nariz e a sombra embaixo dela (a narina)
  P.tom(grande ? [[23, 17]] : [[23, 18]], grande ? 0.3 : 0.5);
  P.tom(grande ? [[22, 19], [23, 18]] : [[22, 19]], -0.7);
  // a orelha
  if (chapeu !== 'capuz' && !r.guarda) {
    P.fileiras([[15, 14, 16.5], [16, 13.5, 17], [17, 13.5, 17], [18, 14, 16.5]], m.pele, 'orelha');
    P.tom([[15, 16], [15, 17]], -1);
  }
  // o cabelo por cima: a nuca, a franja em mechas e a costeleta
  if (chapeu === 'capuz') {
    P.fileiras(
      [[8, 15.5, 22], [9, 15.5, 23], [10, 16, 23.5], [11, 16, 20], [11, 21, 23.5], [12, 16, 19.5], [12, 22, 23.5], [13, 16, 18], [14, 16, 18], [15, 16, 18], [16, 16, 17.5], [17, 16, 17.5]],
      m.cabelo,
      'franja',
    );
    P.vinco(17, 8, 19, 10, 1.2);
  } else if (!r.guarda && pent !== 'raspado' && chapeu !== 'nenhum') {
    // sob a boina ou o chapéu: a nuca e a costeleta
    const nuca = pent === 'longo' || pent === 'cacheado' ? 24 : 19;
    const f: Fileira[] = [];
    for (let y = 10; y < nuca; y++) f.push([y, 6.5 + (y > nuca - 3 ? 1 : 0), 13.5 - (y > 16 ? 1 : 0)]);
    P.fileiras(f, m.cabelo, 'franja');
    P.vinco(9, 11, 9, 17, -0.7);
    P.vinco(11, 11, 12, 16, 0.8);
  } else if (!r.guarda && pent === 'coque') {
    // puxado para o coque: a testa à mostra, uma mecha solta na frente da orelha
    P.fileiras([[6, 9, 21], [7, 7.5, 22.5], [8, 7, 23], [9, 6.5, 22], [10, 6.5, 18], [11, 6.5, 15.5], [12, 6.5, 14], [13, 6.5, 13.5], [14, 6.5, 13.5], [15, 6.5, 13.5], [16, 7, 13.5], [17, 7.5, 13], [18, 8.5, 12.5]], m.cabelo, 'franja');
    P.fileiras([[12, 15, 16.5], [13, 15, 16.5], [14, 15, 16.5], [15, 15.5, 16.5], [16, 15.5, 16.5], [17, 15.5, 16.5]], m.cabelo, 'mecha');
    P.vinco(9, 8, 17, 8, 1.1);
    P.vinco(8, 10, 12, 16, -0.6);
  } else if (!r.guarda && (chapeu === 'bruxo' || chapeu === 'boina') && pent !== 'raspado') {
    P.fileiras(
      [[10, 6.5, 22.5], [11, 6.5, 23], [12, 6.5, 23], [13, 6.5, 22.5], [14, 7, 22], [15, 7, 21], [16, 7.5, 20]],
      m.cabelo,
      'cabelo',
    );
    if (pent === 'cacheado') for (const [x, y] of [[7, 13], [7, 16]] as const) P.elipse(x, y, 2.3, 2.3, m.cabelo, 'cabelo');
  } else if (!r.guarda && pent !== 'raspado') {
    const nuca = pent === 'longo' || pent === 'cacheado' ? 24 : 20;
    const f: Fileira[] = [[6, 9, 21], [7, 7.5, 23], [8, 7, 23.5], [9, 6.5, 23.5], [10, 6.5, 15], [10, 16, 23.5], [11, 6.5, 14], [11, 17.5, 20.5], [11, 21, 23.5], [12, 6.5, 13.5], [12, 19, 20], [12, 22, 23.5], [13, 6.5, 13.5], [13, 22.5, 23.5]];
    for (let y = 14; y < nuca; y++) f.push([y, 6.5 + (y > nuca - 4 ? y - nuca + 4 : 0), 13.5 - (y > 18 ? 1 : 0)]);
    f.push([13, 15, 16.5], [14, 15, 16.5]);
    P.fileiras(f, m.cabelo, 'franja');
    P.vinco(10, 8, 13, 7, 1.2);
    P.vinco(9, 12, 9, 17, -0.7);
  } else if (pent === 'raspado' && !r.guarda) {
    P.fileiras([[5, 10, 19], [6, 8, 21], [7, 7, 22], [8, 6.5, 22.5], [9, 6.5, 14], [10, 6.5, 14], [11, 7, 13.5], [12, 7.5, 13]], escuro(m.cabelo, 0.6), 'raspado');
  }
  // o olho grande, a sobrancelha, o rubor e a boca
  const irisBaixo = mistura(OLHO_CLARO, m.pele.r[1], 0.4);
  P.cor([[19, 15], [20, 15], [21, 15]], OLHO);
  P.cor([[19, 16], [19, 17], [20, 17], [21, 16]], OLHO);
  P.cor([[21, 17]], SCLERA);
  P.cor([[20, 16]], BRANCO);
  P.cor([[19, 18], [20, 18]], irisBaixo);
  P.cor([[21, 18]], mistura(SCLERA, m.pele.r[2], 0.55));
  P.cor([[21, 19]], m.rubor);
  if (!r.barba) P.cor([[22, 20]], m.boca);
  if (r.barba) {
    // a barba e o bigode ficam atrás da ponta do nariz
    P.fileiras([[16, 15, 16.5], [17, 15, 17], [18, 15, 18], [19, 15, 23], [20, 15.5, 23], [21, 15.5, 23], [22, 16, 23], [23, 16.5, 22], [24, 17.5, 21]], m.cabelo, 'barba');
    P.fileiras([[19, 20.5, 23]], escuro(m.cabelo, -0.3), 'bigode');
  }
  if (r.oculos) {
    const aro = rgb('#3a2a20');
    P.cor([[18, 14], [19, 14], [20, 14], [21, 14], [17, 15], [22, 15], [17, 16], [22, 16], [17, 17], [22, 17], [18, 18], [19, 18], [20, 18], [21, 18], [16, 15], [15, 15]], aro, 'oculos');
    P.cor([[21, 16]], rgb('#f4f0e6'));
  }
  if (r.guarda) {
    P.elipse(13, 2.5, 4, 2.6, { r: rampa('#b23a48'), forma: 'esfera', luz: 2.4 }, 'pluma');
    P.elipse(15, 10.5, 9.6, 8, m.aco, 'elmo', true, 12);
    P.fileiras([[11, 5.5, 24.5], [12, 5.5, 24.5]], escuro(m.aco, -0.2), 'aba-elmo');
    P.poligono([[5.5, 12], [12, 12], [12.5, 19], [6, 18]], escuro(m.aco, 0.3), 'nuca');
    P.fileiras([[13, 18, 20], [14, 18, 20], [15, 18, 19.5]], escuro(m.aco, 0.3), 'jugular');
  } else if (chapeu === 'boina') {
    P.elipse(14.4, 6.5, 9.6, 4.6, m.chapeu, 'boina');
    P.fileiras([[9, 17, 25], [10, 18, 25.5]], escuro(m.chapeu, 0.9), 'aba');
    P.cor([[13, 2], [14, 2]], luz(m.chapeu.r[2], 0.3));
  } else if (chapeu === 'bruxo') {
    const c: Tinta = { r: rampa('#3a2f5c'), pano: 0.3 };
    P.poligono([[8.5, 9.5], [21.5, 9.5], [17.5, 5], [14.5, 2], [9, 1], [12, 3], [11, 5.5]], c, 'chapeu');
    P.elipse(15, 10.2, 12.8, 2.0, escuro(c, 0.35), 'aba');
    P.fileiras([[8, 9, 21], [9, 8.5, 21.5]], m.ouro, 'fita');
    P.cor([[19, 8], [20, 8], [19, 9], [20, 9]], rgb('#fff0b0'));
  }
}
