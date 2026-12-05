// SPDX-License-Identifier: MPL-2.0
// o import.meta.glob das fichas dos livros: os testes também compilam este arquivo, sem os tipos do Vite
/// <reference types="vite/client" />

/**
 * O mundo do passeio: CENAS (o pátio do castelo e o interior de cada torre aberta). Cada cena tem
 * uma planta (ladrilhos), objetos (torres, mesas, lousa, chafariz, bancos…), talvez uma guia, o ponto
 * de chegada e as saídas. Aqui ficam também o que é chão, o caminho mais curto (busca em largura) e
 * o acesso de cada objeto (o ladrilho onde a pessoa fica para usá-lo).
 */
import { CLASSES_CDD, classesComLivros } from '@ekfrase/interface/acervo.ts';
import { CENAS_CENTRAIS, INTERIORES_COM_CENA, estadoDoApp, hallDe, portaDoApp } from './central';
import dados from './lugares.json';

export { INTERIORES_COM_CENA, hallDe };
/** Apps cuja sala é aberta a todos e não tem hall (a cena tem o id do app). Hoje, nenhum. */
export const SALAS_LIVRES: readonly string[] = [];

export type Estado = 'aberta' | 'obras';
export interface Ponto {
  x: number;
  y: number;
}

export type TipoObjeto =
  // pátio
  | 'torre'
  | 'torreao'
  | 'portal'
  | 'fonte'
  | 'poste'
  | 'banco'
  | 'poco'
  | 'barril'
  | 'caixote'
  | 'feno'
  | 'placa'
  | 'arbusto'
  // a praça do chafariz e o adro (A2-7, `praca.ts`): a urna de pedra florida, o mastro com o estandarte e a jardineira
  // com as três bolas de buxo (3 × 1)
  | 'floreira'
  | 'mastro'
  | 'jardineira'
  // os jardins (A2-8, `jardim.ts`): a árvore grande do meio, o cipreste, a bola de buxo, o bebedouro de pássaros, o
  // banco de pedra e o arco de rosas (h 0: não tapa a abertura da sebe)
  | 'arvore-jardim'
  | 'cipreste'
  | 'buxo'
  | 'bebedouro'
  | 'banco-pedra'
  | 'arco'
  // a estufa dos simuladores de vida (A2-9, `estufa.ts`: a casa de vidro com a cúpula e o pórtico)
  | 'estufa'
  // o anfiteatro do Tutti (A2-10, `anfiteatro.ts`: as arquibancadas, o palco, os pilares com os estandartes)
  | 'anfiteatro'
  // interiores
  | 'mesa-mapa'
  | 'globo'
  | 'luneta'
  | 'quadro'
  | 'escrivaninha'
  | 'estante'
  | 'lousa'
  | 'mesa'
  | 'carteira'
  | 'armario'
  | 'relogio'
  | 'bau'
  | 'vaso'
  | 'lareira'
  | 'poltrona'
  | 'mesinha'
  | 'cavalete'
  | 'aviso'
  | 'cortica'
  | 'manuscritos'
  // hall
  | 'portao'
  | 'balcao'
  // o castelo central (DEC-P073): o castelo por fora, o mapa, a escadaria, as portas e passagens, os retratos, a
  // colunata, os lustres, as armaduras, os candelabros, as urnas, os bancos de veludo e a lareira grande do Grande
  // Hall (`salao.ts`, `grande-hall.ts`, `castelo-fora.ts`); e os blocos provisórios das construções dos terrenos (a A3 desenha)
  | 'castelo'
  | 'mapa'
  | 'escadaria'
  | 'porta'
  | 'passagem'
  | 'retrato'
  | 'coluna'
  | 'lustre'
  | 'armadura'
  | 'candelabro'
  | 'urna'
  | 'banco-veludo'
  | 'lareira-grande'
  | 'bloco';
// (onde dá para sentar: `assentosDe`, no fim deste arquivo)

/** Um objeto da cena. `tipo` escolhe o desenho; `w`×`h` ladrilhos sólidos a partir de (x, y). */
export interface Objeto {
  readonly id: string;
  readonly tipo: TipoObjeto;
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
  /** Onde a pessoa fica para usar (sem acesso = só decoração). */
  readonly acesso?: Ponto;
  /** Abre um endereço (uma tela de um app) ou leva a outra cena. */
  readonly endereco?: string;
  readonly cena?: string;
  /**
   * O hall: o balcão de baixar o app, ou a porta das salas (pede login; a da Biblioteca é livre e a do
   * Books está em obras: `estado`). A Biblioteca: a estante de uma classe da CDD (`classe`) e o
   * balcão da bibliotecária (a busca). O pátio: a placa da estrada abre a lista de Lugares (FB-0015).
   */
  readonly papel?: 'baixar' | 'salas' | 'estante' | 'bibliotecaria' | 'lugares' | Papel;
  /** A classe da CDD da estante ("800"; DEC-P058). */
  readonly classe?: string;
  /**
   * O hall da Biblioteca tem duas portas: `biblioteca` (o acervo) e `books` (o Ekfrase Books). Os
   * textos são `castelo.porta.<porta>.nome/.texto/.entrar`; o nome vai numa placa pregada na porta.
   */
  readonly porta?: 'biblioteca' | 'books';
  readonly estado?: Estado;
  readonly forma?: 'redonda' | 'quadrada';
  readonly cobertura?: 'cone' | 'piramide' | 'cupula';
  readonly telhado?: string;
  readonly bandeira?: string;
  /** Onde a pessoa chega na `cena` (sem ele, no `inicio` dela). O castelo central tem várias portas por cena. */
  readonly chegada?: Ponto;
  /** O app (a porta de um corredor, um retrato, uma construção dos terrenos) ou a área (a passagem do Grande Hall). */
  readonly app?: string;
  readonly area?: string;
  /** O bloco provisório (A1): a cor e quantos ladrilhos sobe (0 = chapado na parede: porta, retrato, mapa). */
  readonly bloco?: { readonly cor: string; readonly alto: number };
  /**
   * A escadaria do castelo dos terrenos (A2-6b): os ladrilhos DENTRO do objeto que são chão (sobe-se neles). A fileira
   * de cima é a SOLEIRA: chegando lá, com a porta aberta, a pessoa entra sozinha na `cena` (`jogo.ts`).
   */
  readonly escada?: { readonly x: number; readonly y: number; readonly w: number; readonly h: number };
}

/** O ladrilho está na escadaria do objeto (chão que se anda, dentro dele)? */
export function naEscada(o: Objeto, x: number, y: number): boolean {
  const e = o.escada;
  return !!e && x >= e.x && x < e.x + e.w && y >= e.y && y < e.y + e.h;
}

/** Os papéis do castelo central (DEC-P073). */
export type Papel = 'castelo' | 'construcao' | 'ponte' | 'mapa' | 'area' | 'porta-app' | 'retrato' | 'retratos' | 'placa-area';

/** Como o interior é desenhado. */
export interface Estilo {
  /** 'q' = lajes de pedra, 't' = tábuas. */
  readonly chao: 'q' | 't';
  readonly parede: 'pedra' | 'reboco';
  /** Coluna da esquerda de cada janela (2 ladrilhos de largura) na parede do fundo. */
  readonly janelas: readonly number[];
  /** Cores do tapete: fundo, barra, desenho. */
  readonly tapete: readonly [string, string, string];
  /** Quantos ladrilhos tem a face da parede do fundo (3 se faltar; o Grande Hall e os retratos têm 6). */
  readonly fundo?: number;
  /** As salas do castelo central têm desenho próprio (`salao.ts`). */
  readonly salao?: 'hall' | 'corredor' | 'retratos';
}

export interface Cena {
  readonly id: string;
  /** O pátio, o hall de uma torre ou as salas dela. */
  readonly tipo: 'patio' | 'hall' | 'salas' | 'castelo';
  /** De que app é (hall e salas). */
  readonly app?: string;
  readonly planta: readonly string[];
  readonly objetos: readonly Objeto[];
  readonly guia?: Ponto;
  readonly inicio: Ponto;
  /** Para onde levam os ladrilhos de saída ('e'): cena e ponto de chegada lá. */
  readonly saida?: { cena: string; chegada: Ponto };
  /** Cor da bandeira da torre (interiores). */
  readonly cor?: string;
  readonly estilo?: Estilo;
  /** Sala aberta a todos, sem hall nem login (a Biblioteca: o hall é a própria sala). */
  readonly livre?: boolean;
  /** O corredor de uma área do castelo (`castelo-<área>`). */
  readonly area?: string;
  /** Os terrenos: onde vão os estandartes e as tochas da muralha (ladrilhos) e a fileira do portão. */
  readonly muralha?: { readonly estandartes: readonly Ponto[]; readonly tochas: readonly Ponto[]; readonly portao: number };
}

/**
 * Pátio: F = floresta, g = grama, b = grama florida, c = terra batida, p = calçamento, m = muralha,
 * o = portão (chão), h = sebe, k = canteiro, a = árvore, l = lago, w = trigal, x = cerca.
 * Interiores: W = parede, q = lajes, t = tábuas, r = tapete, e = saída (pisar = sair).
 */
export const SOLIDOS = 'FmhkalwxW';

/** Uma sala: parede do fundo com 3 ladrilhos de altura, paredes dos lados, porta embaixo no meio. */
function montarSala(chao: 'q' | 't', tapetes: readonly (readonly [number, number, number, number])[], L = 30, A = 20): string[] {
  const m: string[][] = Array.from({ length: A }, (_, y) =>
    Array.from({ length: L }, (_, x) => (y < 3 || x === 0 || x === L - 1 || y === A - 1 ? 'W' : chao)),
  );
  for (const [x, y, w, hh] of tapetes) for (let yy = y; yy < y + hh; yy++) for (let xx = x; xx < x + w; xx++) m[yy]![xx] = 'r';
  m[A - 1]![L / 2 - 1] = 'e';
  m[A - 1]![L / 2] = 'e';
  return m.map((l) => l.join(''));
}

/**
 * As formas de usar de um app (a página do modo normal e as de baixar), de `lugares.json`: o balcão do
 * hall e o botão do modo jogo leem daqui. Padrão de todo app: um endereço para cada forma que já existe.
 */
export function formasDe(app: string): { inicio?: string; computador?: string; pendrive?: string } {
  const t = (dados.torres as readonly { id: string; inicio?: string; computador?: string; pendrive?: string }[]).find((x) => x.id === app);
  return t ? { ...(t.inicio ? { inicio: t.inicio } : {}), ...(t.computador ? { computador: t.computador } : {}), ...(t.pendrive ? { pendrive: t.pendrive } : {}) } : {};
}

export const TORRES: readonly Objeto[] = dados.torres.map((t) => ({
  id: t.id,
  tipo: 'torre' as const,
  x: t.x,
  y: t.y,
  w: 3,
  h: 3,
  acesso: { x: t.x + 1, y: t.y + 3 },
  estado: t.estado === 'aberta' ? ('aberta' as const) : ('obras' as const),
  // torre aberta com interior pronto leva à cena dela; sem interior, direto ao app
  ...(t.estado === 'aberta'
    ? INTERIORES_COM_CENA.includes(t.id)
      ? { cena: hallDe(t.id) }
      : SALAS_LIVRES.includes(t.id)
        ? { cena: t.id }
        : { endereco: t.endereco }
    : {}),
  forma: t.forma === 'quadrada' ? ('quadrada' as const) : ('redonda' as const),
  cobertura: t.cobertura === 'piramide' ? ('piramide' as const) : t.cobertura === 'cupula' ? ('cupula' as const) : ('cone' as const),
  telhado: t.telhado,
  bandeira: t.bandeira,
}));

/** Enfeites (sólidos, sem conversa). */
function enfeite(id: string, tipo: TipoObjeto, x: number, y: number, w = 1, hh = 1): Objeto {
  return { id, tipo, x, y, w, h: hh };
}

/** A saída do hall de um app: a porta dele no corredor da área (castelo central); sem área, o pátio. */
function saidaDoHall(app: string): { cena: string; chegada: Ponto } {
  return portaDoApp(app) ?? { cena: 'patio', chegada: { x: 32, y: 19 } };
}

/** As salas de um app (30 × 20): a saída leva de volta ao hall, na frente da porta grande. */
function interior(id: string, estilo: Estilo, tapetes: readonly (readonly [number, number, number, number])[], objetos: Objeto[]): Cena {
  const torre = dados.torres.find((t) => t.id === id)!;
  return {
    id,
    tipo: 'salas',
    app: id,
    planta: montarSala(estilo.chao, tapetes),
    objetos,
    inicio: { x: 14, y: 17 },
    saida: { cena: hallDe(id), chegada: { ...HALL_PORTA } },
    cor: torre.bandeira,
    estilo,
  };
}

/** No hall (22 × 14): onde fica a pessoa para usar a porta grande das salas. */
const HALL_PORTA: Ponto = { x: 10, y: 3 };

/**
 * O hall de uma torre: a porta grande no fundo (as salas, com login), o balcão à esquerda (baixar o
 * app), a anfitriã à direita (explica o app), tapete do portal à porta, bancos e vasos. A saída leva
 * ao pátio, na frente da torre.
 */
function hall(id: string, estilo: Estilo): Cena {
  const torre = dados.torres.find((t) => t.id === id)!;
  const L = 22;
  const A = 14;
  return {
    id: hallDe(id),
    tipo: 'hall',
    app: id,
    planta: montarSala(estilo.chao, [[10, 4, 2, 9]], L, A),
    objetos: [
      { id: 'portao', tipo: 'portao', x: 9, y: 1, w: 4, h: 2, acesso: { ...HALL_PORTA }, cena: id, papel: 'salas', bandeira: torre.bandeira },
      { id: 'balcao', tipo: 'balcao', x: 3, y: 6, w: 4, h: 1, acesso: { x: 4, y: 7 }, papel: 'baixar', bandeira: torre.bandeira },
      enfeite('vaso-1', 'vaso', 1, 3),
      enfeite('vaso-2', 'vaso', 20, 3),
      enfeite('vaso-3', 'vaso', 1, 12),
      enfeite('vaso-4', 'vaso', 20, 12),
      enfeite('estante-1', 'estante', 6, 3, 2),
      enfeite('estante-2', 'estante', 14, 3, 2),
      enfeite('banco-1', 'banco', 2, 10, 2, 1),
      enfeite('banco-2', 'banco', 18, 10, 2, 1),
      enfeite('bau', 'bau', 1, 7),
    ],
    guia: { x: 16, y: 7 },
    inicio: { x: L / 2 - 1, y: A - 2 },
    saida: saidaDoHall(id),
    cor: torre.bandeira,
    estilo: { ...estilo, janelas: [2, 18] },
  };
}

/**
 * O hall da Biblioteca (26 × 14; DEC-P058): como o dos outros apps (balcão com nuvem, computador e
 * código; a anfitriã que explica), mas com DUAS portas no fundo: à esquerda a Ekfrase Biblioteca (o
 * acervo, aberto a todos, sem login) e à direita o Ekfrase Books (o app pessoal de livros; em obras
 * até existir). Cada porta tem uma placa com o nome; o tapete sai da entrada e se abre para as duas.
 */
function hallBiblioteca(estilo: Estilo): Cena {
  const torre = dados.torres.find((t) => t.id === 'biblioteca')!;
  const L = 26;
  const A = 14;
  return {
    id: hallDe('biblioteca'),
    tipo: 'hall',
    app: 'biblioteca',
    planta: montarSala(estilo.chao, [[12, 6, 2, 7], [6, 4, 14, 2]], L, A),
    objetos: [
      { id: 'porta-biblioteca', tipo: 'portao', x: 5, y: 1, w: 4, h: 2, acesso: { ...BIBLIOTECA_PORTA }, cena: 'biblioteca', papel: 'salas', porta: 'biblioteca', bandeira: torre.bandeira },
      { id: 'porta-books', tipo: 'portao', x: 17, y: 1, w: 4, h: 2, acesso: { x: 18, y: 3 }, papel: 'salas', porta: 'books', estado: 'obras', bandeira: '#c9a24a' },
      { id: 'balcao', tipo: 'balcao', x: 3, y: 8, w: 4, h: 1, acesso: { x: 4, y: 9 }, papel: 'baixar', bandeira: torre.bandeira },
      enfeite('estante-1', 'estante', 10, 3, 2),
      enfeite('estante-2', 'estante', 14, 3, 2),
      enfeite('vaso-1', 'vaso', 1, 3),
      enfeite('vaso-2', 'vaso', 24, 3),
      enfeite('vaso-3', 'vaso', 1, 12),
      enfeite('vaso-4', 'vaso', 24, 12),
      enfeite('banco-1', 'banco', 2, 11, 2, 1),
      enfeite('banco-2', 'banco', 22, 11, 2, 1),
      enfeite('bau', 'bau', 1, 8),
      enfeite('globo', 'globo', 22, 6, 2, 2),
    ],
    guia: { x: 20, y: 9 },
    inicio: { x: L / 2 - 1, y: A - 2 },
    saida: saidaDoHall('biblioteca'),
    cor: torre.bandeira,
    estilo: { ...estilo, janelas: [2, 22] },
  };
}

/** No hall da Biblioteca: onde fica a pessoa para usar a porta do acervo (e onde chega ao sair dele). */
const BIBLIOTECA_PORTA: Ponto = { x: 6, y: 3 };

const ESTILO_MAKER: Estilo = { chao: 'q', parede: 'pedra', janelas: [6, 19], tapete: ['#7a2a32', '#d9a441', '#3d1a24'] };
const ESTILO_VERNAKULA: Estilo = { chao: 't', parede: 'reboco', janelas: [6, 23], tapete: ['#2f4f7a', '#e8d9b0', '#1d3354'] };
const ESTILO_WRITER: Estilo = { chao: 't', parede: 'reboco', janelas: [13, 20], tapete: ['#1b2440', '#e6c98a', '#7a4a21'] };
const ESTILO_NOTAS: Estilo = { chao: 't', parede: 'reboco', janelas: [6, 22], tapete: ['#3e4a1d', '#e2b93b', '#2f2d1f'] };
const ESTILO_BIBLIOTECA: Estilo = { chao: 't', parede: 'pedra', janelas: [14], tapete: ['#2f5d50', '#e0c172', '#173a31'] };

/**
 * A Ekfrase Biblioteca, o acervo (sem login; entra-se pelo hall). FB-0021 e DEC-P058: uma estante por
 * classe da CDD que TEM livros no acervo, e o prédio cresce com elas — cada estante (4 ladrilhos)
 * alarga a sala, sem mudar nada à mão. As estantes ficam na parede do fundo, metade de cada lado do
 * relógio (com a placa da classe; usar uma mostra os livros dela, por gênero); perto delas, o AVISO
 * que explica isso. A bibliotecária fica ao lado do balcão (busca no acervo); mesas de leitura e um
 * canto com poltronas. A saída leva ao hall, na frente da porta da Biblioteca. A sala já nasce com as
 * classes do acervo da montagem (`CLASSES_DO_ACERVO`); o catálogo do site, quando chega, confere
 * (`atualizarBiblioteca`).
 */
export function montarBiblioteca(classes: readonly string[]): Cena {
  const torre = dados.torres.find((t) => t.id === 'biblioteca')!;
  const n = classes.length;
  const esquerda = Math.ceil(n / 2);
  // largura: as estantes (o lado mais cheio vale para os dois: a porta fica no meio), o vão do meio
  // (relógio e aviso) e as paredes; nunca menor que o hall
  const L = Math.max(22, 6 + 8 * esquerda);
  const A = 20;
  const meio = L / 2;
  const estantes = classes.map((classe, i): Objeto => {
    const x = i < esquerda ? meio - 2 - 4 * (esquerda - i) : meio + 2 + 4 * (i - esquerda);
    return { id: `estante-${classe}`, tipo: 'estante', x, y: 3, w: 4, h: 1, acesso: { x: x + 1, y: 4 }, papel: 'estante', classe };
  });
  return {
    id: 'biblioteca',
    tipo: 'salas',
    app: 'biblioteca',
    livre: true,
    planta: montarSala('t', [[meio - 1, 11, 2, 8], [5, 5, L - 10, 2]], L, A),
    objetos: [
      ...estantes,
      { id: 'aviso', tipo: 'aviso', x: meio - 1, y: 3, w: 1, h: 1, acesso: { x: meio - 1, y: 4 }, endereco: '/biblioteca/app' },
      { id: 'balcao', tipo: 'balcao', x: meio - 4, y: 9, w: 4, h: 1, acesso: { x: meio - 3, y: 10 }, papel: 'bibliotecaria', bandeira: torre.bandeira },
      enfeite('escrivaninha-1', 'escrivaninha', 3, 10, 4, 2),
      enfeite('escrivaninha-2', 'escrivaninha', L - 7, 10, 4, 2),
      enfeite('mesa-1', 'mesa', 4, 14, 3, 1),
      enfeite('mesa-2', 'mesa', L - 7, 14, 3, 1),
      enfeite('poltrona-1', 'poltrona', meio + 3, 16),
      enfeite('mesinha', 'mesinha', meio + 4, 16),
      enfeite('poltrona-2', 'poltrona', meio + 5, 16),
      enfeite('globo', 'globo', L - 4, 17, 2, 2),
      enfeite('relogio', 'relogio', meio - 2, 0, 1, 2),
      enfeite('vaso-1', 'vaso', 1, 17),
      enfeite('vaso-2', 'vaso', L - 2, 6),
      enfeite('vaso-3', 'vaso', 1, 6),
      enfeite('bau', 'bau', meio - 6, 17),
    ],
    guia: { x: meio, y: 9 },
    inicio: { x: meio - 1, y: A - 3 },
    saida: { cena: hallDe('biblioteca'), chegada: { ...BIBLIOTECA_PORTA } },
    cor: torre.bandeira,
    estilo: { ...ESTILO_BIBLIOTECA, janelas: [meio - 1] },
  };
}

/** Um objeto que se usa: abre uma tela do app. */
function usavel(id: string, tipo: TipoObjeto, x: number, y: number, w: number, hh: number, acesso: Ponto, endereco: string): Objeto {
  return { id, tipo, x, y, w, h: hh, acesso, endereco };
}

/**
 * As classes da CDD com livros no acervo de `biblioteca/` na hora da montagem (só o campo `cdd` de cada
 * livro.json entra no código). Assim a sala da Biblioteca nasce com as estantes certas, sem esperar o
 * catálogo, e continua certa se ele não chegar (antes, ficavam as 10 classes vazias).
 */
export const CLASSES_DO_ACERVO: readonly string[] = classesComLivros(
  Object.values(import.meta.glob<string>('../../../biblioteca/**/livro.json', { eager: true, import: 'cdd' })).map((cdd) => ({ cdd })),
);

const cenas: Record<string, Cena> = {
  // o castelo central: os terrenos (`patio`), o Grande Hall, os corredores das áreas e a Sala dos Retratos
  ...CENAS_CENTRAIS,
  'maker-hall': hall('maker', ESTILO_MAKER),
  'vernakula-hall': hall('vernakula', ESTILO_VERNAKULA),
  'writer-hall': hall('writer', ESTILO_WRITER),
  'notas-hall': hall('notas', ESTILO_NOTAS),
  'biblioteca-hall': hallBiblioteca(ESTILO_BIBLIOTECA),
  biblioteca: montarBiblioteca(CLASSES_DO_ACERVO),
  // o salão do cartógrafo
  maker: interior(
    'maker',
    ESTILO_MAKER,
    [[9, 6, 12, 8], [14, 15, 2, 4], [21, 4, 5, 2]],
    [
      usavel('mesa-mapa', 'mesa-mapa', 12, 8, 6, 3, { x: 14, y: 11 }, '/maker/app'),
      usavel('globo', 'globo', 4, 8, 2, 2, { x: 4, y: 10 }, '/maker/app/novo'),
      usavel('quadro', 'quadro', 10, 1, 8, 2, { x: 13, y: 3 }, '/maker/app/mapa'),
      usavel('luneta', 'luneta', 7, 4, 2, 2, { x: 7, y: 6 }, '/maker/app/satelite'),
      usavel('escrivaninha', 'escrivaninha', 22, 12, 4, 2, { x: 23, y: 14 }, '/maker/app/editar'),
      enfeite('estante-1', 'estante', 1, 3, 2),
      enfeite('estante-2', 'estante', 3, 3, 2),
      enfeite('estante-3', 'estante', 26, 3, 2),
      enfeite('lareira', 'lareira', 22, 3, 3),
      enfeite('poltrona-1', 'poltrona', 21, 5),
      enfeite('poltrona-2', 'poltrona', 25, 5),
      enfeite('mesinha', 'mesinha', 23, 6),
      enfeite('cavalete', 'cavalete', 5, 14),
      enfeite('mesinha-2', 'mesinha', 7, 16),
      enfeite('bau', 'bau', 1, 16),
      enfeite('barril', 'barril', 2, 17),
      enfeite('vaso-1', 'vaso', 28, 3),
      enfeite('vaso-2', 'vaso', 1, 12),
      enfeite('vaso-3', 'vaso', 28, 17),
      enfeite('caixote', 'caixote', 27, 16),
    ],
  ),
  // a sala de aula
  vernakula: interior(
    'vernakula',
    ESTILO_VERNAKULA,
    [[9, 4, 12, 3], [14, 17, 2, 2]],
    [
      usavel('lousa', 'lousa', 9, 1, 12, 2, { x: 14, y: 3 }, '/vernakula/app'),
      usavel('mesa-prof', 'mesa', 21, 5, 3, 1, { x: 22, y: 4 }, '/vernakula/app/textos'),
      usavel('armario', 'armario', 26, 3, 2, 1, { x: 26, y: 4 }, '/vernakula/app/conta'),
      ...[3, 6, 9, 18, 21, 24].flatMap((x) => [9, 12, 15].map((y) => enfeite(`carteira-${x}-${y}`, 'carteira', x, y, 2, 1))),
      enfeite('estante-1', 'estante', 1, 3, 2),
      enfeite('estante-2', 'estante', 3, 3, 2),
      enfeite('relogio', 'relogio', 21, 0, 1, 2),
      enfeite('globo', 'globo', 1, 7, 2, 2),
      enfeite('vaso-1', 'vaso', 28, 3),
      enfeite('vaso-2', 'vaso', 1, 17),
      enfeite('vaso-3', 'vaso', 28, 17),
      enfeite('bau', 'bau', 28, 10),
    ],
  ),
  // o escritório do escritor: a escrivaninha no meio (a estante de histórias), o quadro de cortiça
  // (as ideias) e a estante de manuscritos (exportar e importar); lareira e poltronas para ler
  writer: interior(
    'writer',
    ESTILO_WRITER,
    [[10, 7, 10, 6], [14, 14, 2, 5]],
    [
      usavel('escrivaninha', 'escrivaninha', 13, 9, 4, 2, { x: 14, y: 11 }, '/writer/app'),
      usavel('cortica', 'cortica', 5, 1, 6, 2, { x: 7, y: 3 }, '/writer/app/ideias'),
      usavel('manuscritos', 'manuscritos', 22, 3, 4, 1, { x: 23, y: 4 }, '/writer/app/arquivos'),
      enfeite('relogio', 'relogio', 11, 0, 1, 2),
      enfeite('lareira', 'lareira', 16, 3, 3),
      enfeite('poltrona-1', 'poltrona', 15, 5),
      enfeite('poltrona-2', 'poltrona', 19, 5),
      enfeite('mesinha', 'mesinha', 17, 6),
      enfeite('estante-1', 'estante', 1, 3, 2),
      enfeite('estante-2', 'estante', 26, 3, 2),
      enfeite('cavalete', 'cavalete', 4, 13),
      enfeite('mesa', 'mesa', 22, 12, 3, 1),
      enfeite('bau', 'bau', 1, 16),
      enfeite('vaso-1', 'vaso', 28, 3),
      enfeite('vaso-2', 'vaso', 1, 11),
      enfeite('vaso-3', 'vaso', 28, 17),
      enfeite('caixote', 'caixote', 27, 16),
    ],
  ),
  // a sala do Notas (X7-2), ao lado do escritório do Writer: a escrivaninha (as notas), o baú (a lixeira), bancos e
  // carteiras para sentar e anotar (o sentar é a X7-4), estantes e a lareira
  notas: interior(
    'notas',
    ESTILO_NOTAS,
    [[9, 7, 12, 6], [14, 14, 2, 5]],
    [
      usavel('escrivaninha', 'escrivaninha', 13, 8, 4, 2, { x: 14, y: 10 }, '/notas/app'),
      usavel('bau', 'bau', 25, 15, 1, 1, { x: 25, y: 16 }, '/notas/app/lixeira'),
      enfeite('relogio', 'relogio', 14, 0, 1, 2),
      enfeite('lareira', 'lareira', 22, 3, 3),
      enfeite('poltrona-1', 'poltrona', 21, 5),
      enfeite('poltrona-2', 'poltrona', 25, 5),
      enfeite('mesinha', 'mesinha', 23, 6),
      enfeite('estante-1', 'estante', 1, 3, 2),
      enfeite('estante-2', 'estante', 3, 3, 2),
      enfeite('estante-3', 'estante', 8, 3, 2),
      ...[3, 6, 21, 24].map((x) => enfeite(`carteira-${x}`, 'carteira', x, 11, 2, 1)),
      enfeite('banco-1', 'banco', 3, 16, 2, 1),
      enfeite('banco-2', 'banco', 6, 16, 2, 1),
      enfeite('vaso-1', 'vaso', 28, 3),
      enfeite('vaso-2', 'vaso', 1, 12),
      enfeite('vaso-3', 'vaso', 28, 17),
      enfeite('caixote', 'caixote', 27, 16),
    ],
  ),
};
// Um app que voltou para obras (o Vernákula, 05/12/2026, docs/REDE.md §8) perde o hall e a sala: a porta fica barrada também
// por /#/<app>. Os desenhos ficam aqui para quando ele voltar.
for (const app of INTERIORES_COM_CENA) {
  if (estadoDoApp(app) === 'aberta') continue;
  delete cenas[`${app}-hall`];
  delete cenas[app];
}

export const CENAS: Readonly<Record<string, Cena>> = cenas;

/**
 * O catálogo chegou: a Biblioteca passa a ter só as estantes das classes da CDD com livros (na ordem
 * da CDD; `classesComLivros` do acervo). Devolve se a sala mudou.
 */
export function atualizarBiblioteca(comLivros: readonly string[]): boolean {
  const cats = CLASSES_CDD.filter((c) => comLivros.includes(c));
  const atual = cenas['biblioteca']!.objetos.filter((o) => o.papel === 'estante').map((o) => o.classe);
  if (!cats.length || cats.join() === atual.join()) return false;
  cenas['biblioteca'] = montarBiblioteca(cats);
  return true;
}

// ---------- consultas, sempre sobre uma cena ----------

export const largura = (c: Cena): number => c.planta[0]!.length;
export const altura = (c: Cena): number => c.planta.length;

export function ladrilho(c: Cena, x: number, y: number): string {
  return c.planta[y]?.[x] ?? (c.tipo === 'patio' ? 'F' : 'W');
}

/** O objeto que ocupa o ladrilho (a escadaria do castelo não ocupa: é chão). */
export function objetoEm(c: Cena, x: number, y: number): Objeto | undefined {
  return c.objetos.find((o) => x >= o.x && x < o.x + o.w && y >= o.y && y < o.y + o.h && !naEscada(o, x, y));
}

export function livre(c: Cena, x: number, y: number): boolean {
  if (x < 0 || y < 0 || x >= largura(c) || y >= altura(c)) return false;
  if (SOLIDOS.includes(ladrilho(c, x, y))) return false;
  if (objetoEm(c, x, y)) return false;
  return !(c.guia && x === c.guia.x && y === c.guia.y);
}

/** Caminho (lista de ladrilhos, sem o de partida) até o destino, ou [] se não houver. */
export function caminho(c: Cena, de: Ponto, para: Ponto): Ponto[] {
  if (!livre(c, para.x, para.y)) return [];
  const L = largura(c);
  const chave = (p: Ponto) => p.y * L + p.x;
  const veio = new Map<number, number>([[chave(de), -1]]);
  const fila: Ponto[] = [de];
  for (let i = 0; i < fila.length; i++) {
    const p = fila[i]!;
    if (p.x === para.x && p.y === para.y) break;
    for (const [dx, dy] of [[0, -1], [1, 0], [0, 1], [-1, 0]] as const) {
      const q = { x: p.x + dx, y: p.y + dy };
      if (!livre(c, q.x, q.y) || veio.has(chave(q))) continue;
      veio.set(chave(q), chave(p));
      fila.push(q);
    }
  }
  if (!veio.has(chave(para))) return [];
  const rota: Ponto[] = [];
  for (let k = chave(para); k !== chave(de); k = veio.get(k)!) rota.unshift({ x: k % L, y: Math.floor(k / L) });
  return rota;
}

// ---------- os assentos (X7-4: sentar abre a janela do Notas; `docs/notas/PLANO.md` §10.5) ----------

/** Para onde a pessoa sentada olha: 0 para nós, 1 para a esquerda, 2 para a direita, 3 de costas (para a mesa, a lousa). */
export type Olhar = 0 | 1 | 2 | 3;

/** Um lugar para sentar num móvel. */
export interface Assento {
  /** O id do móvel na cena. */
  readonly objeto: string;
  /** O ladrilho de onde a pessoa senta e para onde levanta (chão livre). */
  readonly acesso: Ponto;
  /** Onde vai o pé do quadro sentado (`PE_X`, `PE_Y` de `pessoas.ts`), em pixels de arte da cena. */
  readonly x: number;
  readonly y: number;
  readonly dir: Olhar;
  /** A linha do pé na ordem do desenho: a pessoa vem logo depois do móvel (e antes do que está na frente dele). */
  readonly base: number;
  /** O pedaço do desenho do móvel que volta por cima da pessoa (o encosto da cadeira da mesa de leitura). */
  readonly frente?: { readonly x: number; readonly y: number; readonly w: number; readonly h: number };
}

/** Os tipos em que se senta (a `mesa` do professor e a `poltrona` ficam de fora; a escrivaninha só sem `acesso`). */
export const TIPOS_DE_ASSENTO: readonly TipoObjeto[] = ['banco', 'banco-pedra', 'banco-veludo', 'carteira', 'escrivaninha'];

const TA = 16; // o ladrilho, em pixels de arte (o `T` de `chao.ts`; aqui sem puxar o desenho)
/** A linha do pé de um ladrilho (a base de quem está nele). */
const baseDoLadrilho = (y: number): number => y * TA + TA - 1 + 0.5;

/**
 * Os lugares de um móvel (medidos nos desenhos: `banco` em `objetos.ts` e `bancoDaPraca` em `praca.ts`, `bancoDePedra` em
 * `jardim.ts`, `bancoVeludo` em `grande-hall.ts`, `carteira` e `escrivaninha` em `moveis.ts`); só os que têm o `acesso`
 * em chão livre. Os bancos: um lugar por ladrilho, de frente; o de lado (1 × 2) olha para o eixo da praça. A carteira:
 * um lugar, de costas, na cadeira embaixo do tampo. A mesa de leitura (a escrivaninha sem `acesso`): a cadeira de costas,
 * com o encosto por cima da pessoa (`frente`).
 */
export function assentosDe(c: Cena, o: Objeto): Assento[] {
  const pe = (o.y + o.h) * TA - 1;
  const lugares: Assento[] = [];
  const lugar = (a: Omit<Assento, 'objeto' | 'base'> & { base?: number }) => {
    if (livre(c, a.acesso.x, a.acesso.y)) lugares.push({ ...a, objeto: o.id, base: Math.max(a.base ?? 0, baseDoLadrilho(a.acesso.y)) });
  };
  const deFrente = (y: number) => {
    for (let k = 0; k < o.w; k++) lugar({ acesso: { x: o.x + k, y: o.y + o.h }, x: o.x * TA + 8 + 16 * k, y, dir: 0 });
  };
  switch (o.tipo) {
    case 'banco':
      if (c.tipo === 'patio' && o.h > o.w) {
        // o banco de lado da praça (20 × 42 px, o assento nas tábuas de x 7 a 15), virado para o eixo (coluna 32,5)
        const leste = o.x * TA + 8 < 32.5 * TA;
        for (let k = 0; k < o.h; k++) {
          lugar({ acesso: { x: o.x + (leste ? 1 : -1), y: o.y + k }, x: o.x * TA + (leste ? 10 : 6), y: o.y * TA + 13 + 13 * k, dir: leste ? 2 : 1, base: (o.y + o.h) * TA - 1 + 0.5 });
        }
      } else deFrente(c.tipo === 'patio' ? o.y * TA + 13 : o.y * TA + 16);
      break;
    case 'banco-pedra':
      deFrente(o.y * TA + 13);
      break;
    case 'banco-veludo':
      deFrente(pe - 3);
      break;
    case 'carteira':
      lugar({ acesso: { x: o.x, y: o.y + 1 }, x: o.x * TA + 16, y: pe + 1, dir: 3 });
      break;
    case 'escrivaninha': {
      if (o.acesso) break;
      // a cadeira de costas para nós: as últimas 12 linhas do desenho, de x W/2 − 6 a W/2 + 6
      const meio = o.x * TA + (o.w * TA) / 2;
      const frente = { x: meio - 6, y: pe - 11, w: 12, h: 12 };
      for (const ax of [o.x + o.w / 2 - 1, o.x + o.w / 2]) {
        if (lugares.length) break;
        lugar({ acesso: { x: Math.floor(ax), y: o.y + o.h }, x: meio, y: pe - 1, dir: 3, frente });
      }
      break;
    }
  }
  return lugares;
}

/** Todos os lugares de uma cena (os testes e o toque). */
export function assentosDaCena(c: Cena): Assento[] {
  return c.objetos.filter((o) => TIPOS_DE_ASSENTO.includes(o.tipo)).flatMap((o) => assentosDe(c, o));
}

/** O lugar cujo acesso é este ladrilho (Enter ou Espaço na frente do banco). */
export function assentoEm(c: Cena, p: Ponto): Assento | undefined {
  return assentosDaCena(c).find((a) => a.acesso.x === p.x && a.acesso.y === p.y);
}

/** O ladrilho livre mais perto de um ponto (para tocar num lugar sólido: árvore, muralha, a guia). */
export function maisPerto(c: Cena, alvo: Ponto, de: Ponto): Ponto | undefined {
  let melhor: Ponto | undefined;
  let dist = Infinity;
  for (let r = 1; r <= 3 && !melhor; r++) {
    for (let dy = -r; dy <= r; dy++) {
      for (let dx = -r; dx <= r; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
        const q = { x: alvo.x + dx, y: alvo.y + dy };
        if (!livre(c, q.x, q.y)) continue;
        const d = Math.abs(q.x - de.x) + Math.abs(q.y - de.y) + (Math.abs(dx) + Math.abs(dy)) * 4;
        if (d < dist) {
          dist = d;
          melhor = q;
        }
      }
    }
  }
  return melhor;
}
