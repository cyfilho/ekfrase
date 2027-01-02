// SPDX-License-Identifier: MPL-2.0

/**
 * O CASTELO CENTRAL (DEC-P073; o plano é `docs/castelo/CASTELO-CENTRAL.md`). As cenas em ladrilhos, montadas a partir
 * de `lugares.json` (`castelo.areas`, `terrenos.construcoes` e o estado de cada app em `torres`). A1 fez a planta; a A2
 * (19–20/11) a ampliou com o Alcy (Grande Hall de 40 × 28, retratos de 3 × 4, rio de 4) e a pôs no jogo:
 *
 * - `patio` (os terrenos; o endereço `/#/patio` de sempre): o castelo da logo no eixo do portão, a estufa (oeste) e o
 *   anfiteatro (leste), os jardins com o chafariz e a placa do mapa, o portão lateral a leste, o rio e a ponte quebrada.
 * - `castelo` (o Grande Hall, `/#/castelo`): a escadaria nobre, a galeria, o mapa, a colunata, as passagens das áreas
 *   (pelo `onde` de cada uma), a porta da Sala dos Retratos, o morador que explica o castelo.
 * - `castelo-<área>` (`/#/castelo/<área>`): um corredor com uma porta por app (na ordem dos dados) e uma porta a mais
 *   em obras: app novo = o corredor alonga, e nada de fora muda. A saída do hall de cada app volta à porta dele aqui.
 * - `castelo-retratos` (`/#/castelo/retratos`): um retrato grande por app (o de app em obras, coberto por um pano),
 *   cada um um atalho ao hall dele.
 *
 * Este arquivo só depende dos TIPOS de `mundo.ts` (que monta `CENAS` a partir daqui): nada de ciclo na carga.
 */
import dados from './lugares.json';
import type { Cena, Estado, Estilo, Objeto, Ponto, TipoObjeto } from './mundo';
import { ruido } from './pixels';

type Onde = 'oeste' | 'leste' | 'escada' | 'fundo';

export interface Area {
  readonly id: string;
  readonly onde: Onde;
  readonly estandarte: string;
  readonly chao: 'q' | 't';
  readonly estado: Estado;
  readonly apps: readonly string[];
}

export interface Construcao {
  readonly id: string;
  readonly apps: readonly string[];
  readonly estado: Estado;
}

interface AppDados {
  readonly id: string;
  readonly estado: string;
  readonly bandeira: string;
}
/** Os apps que existem (`torres`) e os lugares que são só decoração (`fechadas`: sempre 'obras', sem nome na tela). */
const APPS: readonly AppDados[] = [...dados.torres, ...dados.fechadas.lugares.map((l) => ({ ...l, estado: 'obras' }))];

/**
 * Apps que já têm o "passeio do app" (DEC-P040): a porta do corredor leva ao HALL (`<id>-hall`: o balcão de baixar o
 * app, a anfitriã que explica, a porta da sala) e dali à SALA (`<id>`, pede login; a da Biblioteca é livre).
 */
export const INTERIORES_COM_CENA: readonly string[] = ['maker', 'vernakula', 'writer', 'notas', 'biblioteca'];
export const hallDe = (app: string) => `${app}-hall`;

export const estadoDoApp = (app: string): Estado => (APPS.find((t) => t.id === app)?.estado === 'aberta' ? 'aberta' : 'obras');
export const corDoApp = (app: string): string => APPS.find((t) => t.id === app)?.bandeira ?? '#6a645b';

export const AREAS: readonly Area[] = dados.castelo.areas.map((a) => ({
  id: a.id,
  onde: a.onde as Onde,
  estandarte: a.estandarte,
  chao: a.chao === 't' ? ('t' as const) : ('q' as const),
  // fechada nos dados, ou sem nenhum app aberto (a escada da torre)
  estado: ('estado' in a && a.estado === 'obras') || !a.apps.some((x) => estadoDoApp(x) === 'aberta') ? ('obras' as const) : ('aberta' as const),
  apps: a.apps,
}));

export const CONSTRUCOES: readonly Construcao[] = dados.terrenos.construcoes.map((c) => ({
  id: c.id,
  apps: c.apps,
  estado: estadoDoApp(c.apps[0] ?? ''),
}));

/** Todos os apps, na ordem do castelo: os das áreas e depois os dos terrenos (a ordem dos retratos). */
export const APPS_DO_CASTELO: readonly string[] = [...AREAS.flatMap((a) => a.apps), ...CONSTRUCOES.flatMap((c) => c.apps)];

export const cenaDaArea = (area: string) => `castelo-${area}`;
export const areaDoApp = (app: string): Area | undefined => AREAS.find((a) => a.apps.includes(app));
export const construcaoDoApp = (app: string): Construcao | undefined => CONSTRUCOES.find((c) => c.apps.includes(app));

/** Aonde leva a porta de um app: o hall dele (quando tem passeio) ou nada (em obras, ou sem hall ainda). */
function destinoDoApp(app: string): { cena: string } | null {
  if (estadoDoApp(app) !== 'aberta' || !INTERIORES_COM_CENA.includes(app)) return null;
  return { cena: hallDe(app) };
}

function bloco(id: string, x: number, y: number, w: number, hh: number, cor: string, alto: number, resto: Partial<Objeto> = {}): Objeto {
  return { id, tipo: 'bloco', x, y, w, h: hh, bloco: { cor, alto }, ...resto };
}

function enfeite(id: string, tipo: TipoObjeto, x: number, y: number, w = 1, hh = 1, resto: Partial<Objeto> = {}): Objeto {
  return { id, tipo, x, y, w, h: hh, ...resto };
}

// ---------------------------------------------------------------- os terrenos

/** O tamanho dos terrenos e onde fica cada coisa (os testes, o chão e o Grande Hall usam). */
export const TERRENOS = {
  L: 64,
  /** A2-7: 4 fileiras a mais entre o castelo e a muralha do sul (o adro, a faixa, a praça e a avenida da referência). */
  A: 56,
  /** O castelo: 25 × 12 de base (a proporção da referência), no eixo do portão (o meio é a coluna 32, como o do portão de 5 de vão, 30–34). */
  castelo: { x: 20, y: 7, w: 25, h: 12 },
  portaDoCastelo: { x: 32, y: 19 },
  /**
   * A escadaria (A2-6b): os degraus de `escada()` em `castelo-fora.ts` ocupam as fileiras 17 e 18 (do patamar na
   * soleira da porta, a 34 px do chão, até o pé), nas colunas 31–33 (a porta, de 32 px, centrada na coluna 32).
   */
  escadaDoCastelo: { x: 31, y: 17, w: 3, h: 2 },
  estufa: { x: 10, y: 11, w: 9, h: 7 },
  /** A2-10: 9 × 7, o espelho da estufa (o desenho, de 160 × 110 px, sai 8 px para cada lado). */
  anfiteatro: { x: 46, y: 11, w: 9, h: 7 },
  /**
   * A2-7 (lado a lado com `patio-e-adro.png`, `praca-do-chafariz.png` e `terrenos.png`): o ADRO na frente da escadaria
   * (lajes de arenito, com os gramados dos lados), a FAIXA que vai da estufa ao anfiteatro (e ao portão lateral), a
   * PRAÇA do chafariz (a elipse de pedras em anéis, no eixo; `piso.ts`) e a AVENIDA da praça ao portão.
   */
  adro: { x: 22, y: 19, w: 21, h: 2 },
  faixa: { x: 13, y: 21, w: 39, h: 3 },
  praca: { x: 25, y: 24, w: 15, h: 11 },
  avenida: { x: 30, y: 35, w: 5, h: 2 },
  /**
   * A muralha (A2-6, lado a lado com `portao-e-muralha.png`): a fileira de cima de cada uma. Ao norte, 3 de espessura
   * (o adarve e 2 de face); ao sul, 4 (o adarve e 3 de face: a altura da referência). O portão tem 3 de vão (31–33),
   * como no `terrenos.png`; a casa de guarda e as duas torres ocupam as colunas 27–37 (`portal` em `muralha.ts`).
   */
  muralha: { norte: 3, sul: 37, oeste: 6, leste: 56 },
  portao: { x: 31, w: 3 },
  /** O portão lateral (leste, na ponta da faixa), a estrada e o rio (4 de largura) com a ponte quebrada. */
  lateral: { y: 21 },
  rio: { x: 59, w: 4 },
} as const;

/**
 * A elipse da praça do chafariz (A2-7), em ladrilhos: o meio no eixo do portão (a coluna 32 e a fileira do meio da
 * praça), 7 ladrilhos para cada lado e 5,5 para cima e para baixo (vista de 3/4, como a bacia do chafariz). `piso.ts`
 * pinta as pedras em anéis com a mesma conta, em pixels.
 */
export function elipseDaPraca() {
  const p = TERRENOS.praca;
  return { cx: p.x + p.w / 2, cy: p.y + p.h / 2, rx: p.w / 2 - 0.5, ry: p.h / 2 };
}
export function dentroDaPraca(x: number, y: number): boolean {
  const e = elipseDaPraca();
  return ((x - e.cx) / e.rx) ** 2 + ((y - e.cy) / e.ry) ** 2 <= 1;
}

/**
 * A2-8, os jardins (lado a lado com `jardins.png`): o do oeste em `JARDIM`; o do leste é o espelho no eixo do portão
 * (a coluna x vira 64 − x). A planta, uma letra por ladrilho: h = a sebe baixa de buxo (aberta em cima, sob o arco de
 * rosas, e embaixo), j = os caminhos de saibro, g = grama; os canteiros (no chão, `k`, sólidos): L = lavanda,
 * R = rosas vermelhas, M = flores mistas, N = rosas e lavanda, B = a bordadura baixa ao pé da sebe. A coluna 0 dá
 * para o oeste (a muralha); a 13, para a praça. Os enfeites (a árvore do meio, os ciprestes, o bebedouro…) estão em
 * `terrenos()`; `jardim.ts` desenha tudo.
 */
export const JARDIM = { x: 10, y: 25, w: 14, h: 11 } as const;
export const PLANTA_DO_JARDIM: readonly string[] = [
  'hhhhhhjjhhhhhh',
  'hgLLLLjjRRRRgh',
  'hgLLLLjjRRRRgh',
  'hjjjjjjjjjjjjh',
  'hjjMMjjjjNNjjh',
  'hjjMMjjjjNNjjh',
  'hjjMMjjjjNNjjh',
  'hjjMMjjjjNNjjh',
  'hjjjjjjjjjjjjh',
  'hgBBBBjjBBBBgh',
  'hhhhhhjjhhhhhh',
];

/**
 * Os enfeites da praça que ficam nos cantos, fora da elipse (A2-7; o lado do oeste): os lampiões, as urnas e o banco
 * de frente. Os cantos em volta deles viram canteiros floridos (`cantosDaPraca`).
 */
const NOS_CANTOS = { postes: [[27, 25], [25, 30]], urnas: [[29, 24], [27, 33]], bancos: [[25, 26]] } as const;

/**
 * A2-8, os canteiros floridos entre o jardim do oeste e a praça (`praca-do-chafariz.png`; o leste é o espelho): a
 * coluna entre a sebe e a praça e os cantos do quadrado da praça que a elipse não cobre, menos os ladrilhos dos
 * enfeites. `jardim.ts` pinta as flores até o anel de lancis (pixel a pixel).
 */
export function cantosDaPraca(): [number, number][] {
  const p = TERRENOS.praca;
  const J = JARDIM;
  const ocupado = new Set<string>([
    ...NOS_CANTOS.postes.map(([x, y]) => `${x},${y}`),
    ...NOS_CANTOS.urnas.map(([x, y]) => `${x},${y}`),
    ...NOS_CANTOS.bancos.flatMap(([x, y]) => [`${x},${y}`, `${x + 1},${y}`]),
  ]);
  const r: [number, number][] = [];
  for (let y = J.y; y < J.y + J.h; y++) r.push([J.x + J.w, y]);
  for (let y = p.y; y < p.y + p.h; y++) {
    for (let x = p.x; x < 32; x++) if (!dentroDaPraca(x + 0.5, y + 0.5) && !ocupado.has(`${x},${y}`)) r.push([x, y]);
  }
  return r;
}

/** O canteiro do ladrilho (a letra de `PLANTA_DO_JARDIM`, espelhada no jardim do leste; `P` = os cantos da praça). */
export function tipoDoCanteiro(x: number, y: number): string {
  const J = JARDIM;
  const ry = y - J.y;
  const rx = x < 32 ? x - J.x : TERRENOS.L - x - J.x;
  const l = ry >= 0 && ry < J.h && rx >= 0 && rx < J.w ? PLANTA_DO_JARDIM[ry]![rx]! : '';
  return 'LRMNB'.includes(l) && l !== '' ? l : 'P';
}

/**
 * Terrenos: F = floresta, g/b = grama, c = terra batida, p = calçamento, m = muralha, o = portão, h = sebe,
 * k = canteiro, j = saibro (os caminhos dos jardins), a = árvore, l = água (o rio e o lago), w = trigal, x = cerca
 * (as letras de `mundo.ts`).
 */
function montarTerrenos(): string[] {
  const { L, A } = TERRENOS;
  const m: string[][] = Array.from({ length: A }, () => Array<string>(L).fill('g'));
  const por = (x: number, y: number, c: string) => {
    if (x >= 0 && y >= 0 && x < L && y < A) m[y]![x] = c;
  };
  const ret = (x: number, y: number, w: number, hh: number, c: string) => {
    for (let yy = y; yy < y + hh; yy++) for (let xx = x; xx < x + w; xx++) por(xx, yy, c);
  };
  const ly = TERRENOS.lateral.y;
  for (let y = 0; y < A; y++) for (let x = 0; x < L; x++) if (ruido(x * 16, y * 16, 70, 5) > 0.66) por(x, y, 'b');
  // a floresta em volta (a estrada sai pelo sul; a outra, pelo leste)
  for (let y = 0; y < A; y++) {
    for (let x = 0; x < L; x++) {
      const norte = y < 2 + Math.floor(ruido(x * 16, 0, 60, 11) * 2.6);
      const oeste = x < 2 + Math.floor(ruido(0, y * 16, 60, 12) * 2.6);
      const leste = x >= L - 2 - Math.floor(ruido(0, y * 16, 60, 13) * 2.6) && (y < ly - 1 || y > ly + 3);
      const sul = y >= A - 2 - Math.floor(ruido(x * 16, 0, 60, 14) * 2) && (x < 30 || x > 34);
      if (norte || oeste || leste || sul) por(x, y, 'F');
    }
  }
  // a muralha (colunas 6–57, fileiras 3–40: a do sul tem o adarve na 37 e 3 de face; 2 de espessura nos lados) e o
  // miolo, com a grama de novo
  const sul = TERRENOS.muralha.sul;
  ret(6, 3, 52, sul + 4 - 3, 'm');
  for (let y = 6; y < sul; y++) for (let x = 8; x < 56; x++) por(x, y, ruido(x * 16, y * 16, 70, 5) > 0.7 ? 'b' : 'g');
  // o castelo (o desenho cobre; as 3 fileiras do fundo ficam de grama, que aparece por cima da muralha entre as
  // torres, como o céu da referência)
  const c = TERRENOS.castelo;
  ret(c.x, c.y + 3, c.w, c.h - 3, 'p');
  // A2-7: o adro na frente da escadaria, a faixa das construções (com os ramais à estufa e ao anfiteatro), a praça do
  // chafariz (só os ladrilhos com o meio dentro da elipse: o resto é o gramado em volta) e a avenida ao portão
  const { adro, faixa, praca, avenida } = TERRENOS;
  ret(adro.x, adro.y, adro.w, adro.h, 'p');
  ret(faixa.x, faixa.y, faixa.w, faixa.h, 'p');
  // A2-9: o caminho da estufa é de saibro, com a borda de seixos (`estufa.png`)
  ret(13, 18, 3, faixa.y - 18, 'j');
  // A2-10: o do anfiteatro também (a terra com as pedras dos lados de `anfiteatro.png`)
  ret(49, 18, 3, faixa.y - 18, 'j');
  for (let y = praca.y; y < praca.y + praca.h; y++) for (let x = praca.x; x < praca.x + praca.w; x++) if (dentroDaPraca(x + 0.5, y + 0.5)) por(x, y, 'p');
  ret(avenida.x, praca.y + praca.h - 1, avenida.w, avenida.y + avenida.h - (praca.y + praca.h - 1), 'p');
  // o caminho ao portão lateral (a ponta da faixa)
  ret(faixa.x + faixa.w, ly, 56 - faixa.x - faixa.w, 3, 'p');
  // A2-8, os jardins (`jardins.png`): o do oeste pela PLANTA_DO_JARDIM e o do leste espelhado no eixo; a grama
  // florida em cima (o arco de rosas e os ciprestes) e os canteiros floridos entre cada jardim e a praça
  const J = JARDIM;
  for (let x = J.x; x < J.x + J.w; x++) {
    por(x, J.y - 1, 'b');
    por(L - x, J.y - 1, 'b');
  }
  for (let ry = 0; ry < J.h; ry++) {
    for (let rx = 0; rx < J.w; rx++) {
      const l = PLANTA_DO_JARDIM[ry]![rx]!;
      const c = l === 'h' || l === 'j' || l === 'g' ? l : 'k';
      por(J.x + rx, J.y + ry, c);
      por(L - J.x - rx, J.y + ry, c);
    }
  }
  for (const [x, y] of cantosDaPraca()) {
    por(x, y, 'k');
    por(L - x, y, 'k');
  }
  // atrás do castelo: um pomar (A2-9: a árvore da coluna 14 foi para a 17, para não nascer do pináculo da estufa)
  for (const [x, y] of [[11, 7], [17, 8], [46, 7], [50, 6], [53, 8], [9, 20], [55, 19]] as const) por(x, y, 'a');
  // os portões: o principal (sul, 3 de vão, 4 de fundo) e o lateral (leste, 3)
  ret(31, sul, 3, 4, 'o');
  ret(56, ly, 2, 3, 'o');
  // fora (S = a 1ª fileira depois da face da muralha do sul): a estrada do sul com dois ramais (trigal e lago)
  const S = sul + 4;
  ret(31, S, 3, A - S, 'c');
  ret(30, S, 5, 2, 'c');
  ret(17, S + 1, 13, 1, 'c');
  ret(35, S + 1, 8, 1, 'c');
  ret(10, S + 2, 14, 6, 'x');
  ret(11, S + 3, 12, 4, 'w');
  for (let y = S + 2; y < S + 12; y++) for (let x = 38; x < 53; x++) if (((x - 45) / 6.4) ** 2 + ((y - S - 6.6) / 3.4) ** 2 <= 1) por(x, y, 'l');
  // a leste: a estrada do leste, o rio de norte a sul (4 de largura) e a ponte (quebrada: o bloco por cima da água)
  ret(58, ly - 2, 1, 7, 'g');
  ret(58, ly, 1, 3, 'c');
  ret(TERRENOS.rio.x, 0, TERRENOS.rio.w, A, 'l');
  ret(TERRENOS.rio.x + TERRENOS.rio.w, ly, L - TERRENOS.rio.x - TERRENOS.rio.w, 3, 'c');
  // árvores soltas fora da muralha
  for (const [x, y] of [[4, 9], [3, 18], [4, 28], [4, 36], [4, 44], [27, S + 5], [36, S + 10], [56, S + 3], [57, S + 7]] as const) por(x, y, 'a');
  return m.map((l) => l.join(''));
}

function terrenos(): Cena {
  const c = TERRENOS.castelo;
  const ly = TERRENOS.lateral.y;
  const sul = TERRENOS.muralha.sul;
  /** A 1ª fileira de fora, depois da face da muralha do sul. */
  const S = sul + 4;
  /** O enfeite do lado do oeste e o par dele, espelhado no eixo (a coluna x de largura w vira 65 − x − w). */
  const comPar = (lista: readonly (readonly [number, number])[], w: number): [number, number][] =>
    lista.flatMap(([x, y]): [number, number][] => [[x, y], [65 - x - w, y]]);
  /** Um enfeite dos jardins, em ladrilhos da planta do jardim do oeste; sai o dele e o do jardim do leste. */
  const noJardim = (id: string, tipo: TipoObjeto, rx: number, ry: number, w = 1, hh = 1): Objeto[] => {
    const x = JARDIM.x + rx;
    return [enfeite(`${id}-oeste`, tipo, x, JARDIM.y + ry, w, hh), enfeite(`${id}-leste`, tipo, 65 - x - w, JARDIM.y + ry, w, hh)];
  };
  /** Uma construção dos terrenos: o desenho dela (`tipo`) ou, enquanto não tem, o bloco coberto pela lona. */
  const construcao = (id: string, r: { x: number; y: number; w: number; h: number }, alto: number, tipo?: TipoObjeto): Objeto => {
    const k = CONSTRUCOES.find((x) => x.id === id)!;
    const resto = { papel: 'construcao' as const, acesso: { x: r.x + Math.floor(r.w / 2), y: r.y + r.h }, app: k.apps[0]!, estado: k.estado };
    return tipo ? enfeite(id, tipo, r.x, r.y, r.w, r.h, resto) : bloco(id, r.x, r.y, r.w, r.h, corDoApp(k.apps[0] ?? ''), alto, resto);
  };
  const objetos: Objeto[] = [
    // o castelo da logo: por fora nunca muda; a porta leva ao Grande Hall
    // (A2-6b) a escadaria é chão: sobe-se nela, a porta abre e, na soleira (a fileira de cima), entra-se sozinho
    enfeite('castelo', 'castelo', c.x, c.y, c.w, c.h, { papel: 'castelo', acesso: { ...TERRENOS.portaDoCastelo }, cena: 'castelo', escada: { ...TERRENOS.escadaDoCastelo } }),
    // A2-9: a estufa desenhada (`estufa.ts`, lado a lado com `estufa.png`)
    construcao('estufa', TERRENOS.estufa, 0, 'estufa'),
    // as duas urnas floridas nos pedestais, dos lados do caminho, na frente do pórtico
    ...([[12, 18], [16, 18]] as const).map(([x, y], k) => enfeite(`urna-estufa-${k}`, 'floreira', x, y)),
    // A2-10: o anfiteatro desenhado (`anfiteatro.ts`, lado a lado com `anfiteatro.png`); a lona saiu
    construcao('anfiteatro', TERRENOS.anfiteatro, 0, 'anfiteatro'),
    // a ponte quebrada: as tábuas por cima do rio; a placa na cabeceira explica
    bloco('ponte', TERRENOS.rio.x, ly, TERRENOS.rio.w, 3, '#7a5a3a', 0, { app: 'aldeia', estado: CONSTRUCOES.find((x) => x.id === 'alem-do-rio')!.estado }),
    enfeite('placa-ponte', 'placa', 58, ly - 1, 1, 1, { acesso: { x: 58, y: ly }, papel: 'ponte', app: 'aldeia' }),
    // a placa com o mapa dos terrenos, na grama entre a faixa e o jardim do oeste (A2-8: o quadro de avisos com
    // telhadinho de `jardins.png`, `quadroDoMapa` em `jardim.ts`)
    enfeite('placa-mapa', 'placa', 24, 24, 1, 1, { acesso: { x: 24, y: 23 }, papel: 'mapa' }),
    ...([[6, 4], [56, 4], [6, sul + 2], [56, sul + 2]] as const).map(([x, y], k) => enfeite(`torreao-${k}`, 'torreao', x, y, 2, 2)),
    // a casa de guarda e as duas torres do portão (um desenho só; h 0: não tapa a passagem)
    enfeite('portal', 'portal', 27, sul, 11, 0),
    // A2-7, o adro (`patio-e-adro.png`): as urnas floridas ao pé da escadaria, os mastros com os estandartes, os
    // lampiões nos cantos do adro, as jardineiras com as três bolas de buxo nos gramados e os bancos da faixa
    ...([[30, 19], [34, 19]] as const).map(([x, y], k) => enfeite(`urna-adro-${k}`, 'floreira', x, y)),
    ...([[26, 20], [38, 20]] as const).map(([x, y], k) => enfeite(`mastro-${k}`, 'mastro', x, y)),
    ...([[22, 20], [42, 20]] as const).map(([x, y], k) => enfeite(`lampiao-adro-${k}`, 'poste', x, y)),
    ...([[17, 19], [45, 19]] as const).map(([x, y], k) => enfeite(`jardineira-${k}`, 'jardineira', x, y, 3, 1)),
    ...([[19, 21], [44, 21]] as const).map(([x, y], k) => enfeite(`banco-faixa-${k}`, 'banco', x, y, 2, 1)),
    // A2-7, a praça (`praca-do-chafariz.png`): o chafariz no meio da elipse, os bancos de lado virados para ele, os de
    // frente no gramado de cima, os quatro lampiões e as urnas floridas na boca de cima e nas diagonais de baixo (a
    // avenida do sul já tem as torres do portão)
    enfeite('fonte', 'fonte', 30, 28, 5, 3),
    ...([[26, 28], [38, 28]] as const).map(([x, y], k) => enfeite(`banco-lado-${k}`, 'banco', x, y, 1, 2)),
    ...comPar(NOS_CANTOS.bancos, 2).map(([x, y], k) => enfeite(`banco-praca-${k}`, 'banco', x, y, 2, 1)),
    ...comPar(NOS_CANTOS.postes, 1).map(([x, y], k) => enfeite(`poste-${k}`, 'poste', x, y)),
    ...comPar(NOS_CANTOS.urnas, 1).map(([x, y], k) => enfeite(`urna-praca-${k}`, 'floreira', x, y)),
    // A2-8, os jardins (`jardins.png`; `jardim.ts`): em cada um, o arco de rosas na abertura de cima, a árvore grande
    // no meio (com a roda de flores no pé), o banco de pedra embaixo dela, o bebedouro de pássaros do lado de fora, os
    // ciprestes nos cantos e em cima e as bolas de buxo embaixo
    ...noJardim('arco', 'arco', 5, 0, 4, 0),
    ...noJardim('arvore-jardim', 'arvore-jardim', 5, 5, 4, 2),
    ...noJardim('banco-arvore', 'banco-pedra', 6, 7, 2),
    // (os dois bancos de pedra de fora da sebe, embaixo, saíram: tapavam a entrada dos jardins; pedido do Alcy, 20/11)
    ...noJardim('bebedouro', 'bebedouro', 1, 5),
    ...noJardim('cipreste-0', 'cipreste', 1, 1),
    ...noJardim('cipreste-1', 'cipreste', 12, 1),
    ...noJardim('cipreste-2', 'cipreste', 1, 7),
    ...noJardim('cipreste-3', 'cipreste', 12, 7),
    ...noJardim('cipreste-alto-0', 'cipreste', 3, -1),
    ...noJardim('cipreste-alto-1', 'cipreste', 10, -1),
    ...noJardim('buxo-0', 'buxo', 1, 9),
    ...noJardim('buxo-1', 'buxo', 12, 9),
    // a placa da estrada (a lista de Lugares, para quem não quer andar)
    // (FB-0043: lida pela frente, de baixo: a placa olha para quem vem da estrada, não para quem sai do portão)
    enfeite('placa', 'placa', 30, S + 4, 1, 1, { acesso: { x: 30, y: S + 5 }, papel: 'lugares' }),
    enfeite('poco', 'poco', 36, S + 4, 2, 2),
    enfeite('feno-1', 'feno', 7, S + 3),
    enfeite('barril-1', 'barril', 9, 33),
    enfeite('caixote-1', 'caixote', 55, 34),
  ];
  return {
    id: 'patio',
    tipo: 'patio',
    planta: montarTerrenos(),
    objetos,
    guia: { x: 29, y: S + 2 },
    inicio: { x: 32, y: S + 7 },
    muralha: {
      // na face de dentro da muralha do norte (fora do castelo) e na de fora da do sul (`enfeitarMuralha`, muralha.ts);
      // as lanternas do portão são da casa de guarda
      estandartes: [
        ...[10, 14, 18, 46, 50, 54].map((x) => ({ x, y: TERRENOS.muralha.norte + 1 })),
        ...[12, 20, 44, 52].map((x) => ({ x, y: TERRENOS.muralha.sul + 1 })),
      ],
      tochas: [12, 16, 48, 52].map((x) => ({ x, y: TERRENOS.muralha.norte + 1 })),
      portao: TERRENOS.muralha.sul,
    },
  };
}

// ---------------------------------------------------------------- dentro do castelo

/** Uma sala de pedra: parede do fundo de `fundo` ladrilhos (a face que se vê), paredes dos lados, a saída embaixo no meio. */
function sala(chao: 'q' | 't', tapetes: readonly (readonly [number, number, number, number])[], L: number, A: number, fundo: number): string[] {
  const m: string[][] = Array.from({ length: A }, (_, y) => Array.from({ length: L }, (_, x) => (y < fundo || x === 0 || x === L - 1 || y === A - 1 ? 'W' : chao)));
  for (const [x, y, w, hh] of tapetes) for (let yy = y; yy < y + hh; yy++) for (let xx = x; xx < x + w; xx++) m[yy]![xx] = 'r';
  m[A - 1]![L / 2 - 1] = 'e';
  m[A - 1]![L / 2] = 'e';
  return m.map((l) => l.join(''));
}

/**
 * O Grande Hall (40 × 28; proposta aceita pelo Alcy em 20/11; a arte, A2-3, lado a lado com `grande-hal-01/02.png`).
 * A parede do fundo tem 11 ladrilhos de face (a proporção da referência): em cima os vitrais, a rosácea e os
 * estandartes; no meio a galeria do 1º andar (a balaustrada); embaixo dela a arcada, com as duas portas em vestíbulo
 * (a Sala dos Retratos e a do fundo) e as lareiras nos cantos. No meio, a escadaria imperial: o LANCE do meio e o
 * PATAMAR são chão (sobe-se a pé); do patamar usa-se o MAPA, pendurado acima dele, e saem os dois BRAÇOS, que sobem
 * à galeria (a Ala da Vida). No chão, o tapete em cruz e a colunata dos dois lados (`grande-hall.ts` desenha).
 */
export const GRANDE_HALL = {
  L: 40,
  A: 28,
  fundo: 11,
  inicio: { x: 19, y: 26 },
  /** O lance do meio (fileiras 7–10) e o patamar (fileira 6): chão, no meio da parede. */
  lance: { x: 18, y: 6, w: 4, h: 5 },
  /** O mapa, acima do patamar; usa-se do patamar. */
  mapa: { x: 18, y: 2, w: 4, h: 4 },
  /** Os dois braços da escadaria, do patamar à galeria (o esquerdo e o direito). */
  bracos: [
    { x: 13, y: 3, w: 5, h: 4 },
    { x: 22, y: 3, w: 5, h: 4 },
  ],
  retratos: { x: 7, y: 8, w: 2, h: 3 },
  fundoPorta: { x: 31, y: 8, w: 2, h: 3 },
  /** As passagens dos lados: na parede, as fileiras 14 e 15 (o tapete atravessado chega nelas). */
  lado: { y: 14 },
  /** O tapete do meio: da escadaria à saída. */
  tapete: { x: 18, w: 4 },
  colunas: { x: [12, 27], y: [13, 19, 25] },
} as const;

/** Onde a pessoa fica para usar a passagem de cada `onde` (e onde chega quando volta da área). */
export function acessoDaPassagem(onde: Onde): Ponto {
  const G = GRANDE_HALL;
  if (onde === 'oeste') return { x: 1, y: G.lado.y };
  if (onde === 'leste') return { x: G.L - 2, y: G.lado.y };
  // a escada: a ponta esquerda do patamar, ao pé do braço esquerdo (o direito usa a outra ponta)
  if (onde === 'escada') return { x: G.lance.x, y: G.lance.y };
  return { x: G.fundoPorta.x, y: G.fundoPorta.y + G.fundoPorta.h };
}

function passagens(a: Area): Objeto[] {
  const G = GRANDE_HALL;
  const leva = a.estado === 'aberta' ? { cena: cenaDaArea(a.id) } : {};
  const resto: Partial<Objeto> = { papel: 'area', area: a.id, acesso: acessoDaPassagem(a.onde), estado: a.estado, bandeira: a.estandarte, ...leva };
  if (a.onde === 'oeste') return [enfeite(`area-${a.id}`, 'passagem', 0, G.lado.y, 1, 2, resto)];
  if (a.onde === 'leste') return [enfeite(`area-${a.id}`, 'passagem', G.L - 1, G.lado.y, 1, 2, resto)];
  if (a.onde === 'escada') {
    // os dois braços levam à mesma área; cada um se usa da sua ponta do patamar
    const [e, d] = G.bracos;
    return [
      enfeite(`area-${a.id}`, 'escadaria', e.x, e.y, e.w, e.h, resto),
      enfeite(`area-${a.id}-2`, 'escadaria', d.x, d.y, d.w, d.h, { ...resto, acesso: { x: G.lance.x + G.lance.w - 1, y: G.lance.y } }),
    ];
  }
  return [enfeite(`area-${a.id}`, 'porta', G.fundoPorta.x, G.fundoPorta.y, G.fundoPorta.w, G.fundoPorta.h, resto)];
}

/** O estilo das salas do castelo: `salao` escolhe o desenho do chão e das paredes (`salao.ts`). */
const ESTILO_HALL: Estilo = { chao: 'q', parede: 'pedra', janelas: [], tapete: ['#8f1f22', '#d9a441', '#5a1214'], fundo: GRANDE_HALL.fundo, salao: 'hall' };

function grandeHall(): Cena {
  const G = GRANDE_HALL;
  // as placas das alas, ao lado da passagem de cada uma, um pouco abaixo do tapete atravessado
  const placaDe = (a: Area): Objeto | null => {
    if (a.onde !== 'oeste' && a.onde !== 'leste') return null;
    const x = a.onde === 'oeste' ? 1 : G.L - 2;
    return enfeite(`placa-${a.id}`, 'placa', x, G.lado.y + 3, 1, 1, { acesso: { x: a.onde === 'oeste' ? x + 1 : x - 1, y: G.lado.y + 3 }, papel: 'placa-area', area: a.id });
  };
  const colunas = G.colunas.x.flatMap((x) => G.colunas.y.map((y) => enfeite(`coluna-${x}-${y}`, 'coluna', x, y)));
  // o par de cada enfeite do lado esquerdo, no lado direito (o salão é simétrico em torno do meio)
  const par = (id: string, tipo: TipoObjeto, x: number, y: number, w = 1): Objeto[] => [enfeite(`${id}-1`, tipo, x, y, w), enfeite(`${id}-2`, tipo, G.L - x - w, y, w)];
  const planta = sala('q', [[G.tapete.x, G.fundo, G.tapete.w, G.A - 1 - G.fundo], [1, G.lado.y, G.L - 2, 2]], G.L, G.A, G.fundo);
  // o lance do meio e o patamar são chão, no meio da parede
  const L = G.lance;
  for (let y = L.y; y < L.y + L.h; y++) planta[y] = planta[y]!.slice(0, L.x) + 'q'.repeat(L.w) + planta[y]!.slice(L.x + L.w);
  return {
    id: 'castelo',
    tipo: 'castelo',
    // o tapete vermelho da escadaria à saída e o atravessado, de uma passagem à outra
    planta,
    objetos: [
      // o mapa do castelo, pendurado acima do patamar: usar = o mapa em tela cheia
      enfeite('mapa', 'mapa', G.mapa.x, G.mapa.y, G.mapa.w, G.mapa.h, { papel: 'mapa', acesso: { x: L.x + 1, y: L.y } }),
      ...AREAS.flatMap(passagens),
      ...AREAS.map(placaDe).filter((o): o is Objeto => o !== null),
      enfeite('porta-retratos', 'porta', G.retratos.x, G.retratos.y, G.retratos.w, G.retratos.h, {
        papel: 'retratos',
        acesso: { x: G.retratos.x, y: G.retratos.y + G.retratos.h },
        cena: 'castelo-retratos',
        bandeira: '#5a3a7a',
      }),
      ...colunas,
      ...par('lareira', 'lareira-grande', 1, G.fundo, 3),
      // as armaduras dos dois lados de cada porta, e as dos cantos de baixo
      ...par('armadura', 'armadura', 5, G.fundo),
      ...par('armadura-porta', 'armadura', 10, G.fundo),
      // as urnas: com o pinheirinho, ao lado da escadaria; com flores, entre os bancos e ao pé do tapete
      ...par('urna-escada', 'urna', 15, G.fundo),
      ...par('urna-bancos', 'urna', 5, 22),
      ...par('urna-tapete', 'urna', 16, G.A - 3),
      ...par('candelabro', 'candelabro', 17, 20),
      ...par('banco', 'banco-veludo', 2, 22, 3),
      ...par('banco-dentro', 'banco-veludo', 7, 22, 3),
      // os dois lustres, pendurados na frente da galeria (sem pé no chão)
      enfeite('lustre-1', 'lustre', 9, 4, 0, 0),
      enfeite('lustre-2', 'lustre', G.L - 10, 4, 0, 0),
    ],
    // o morador que explica o castelo, perto da entrada
    guia: { x: 14, y: 24 },
    inicio: { ...G.inicio },
    saida: { cena: 'patio', chegada: { ...TERRENOS.portaDoCastelo } },
    cor: '#d9a441',
    estilo: ESTILO_HALL,
  };
}

/** Os corredores das áreas: 13 de altura, a parede do fundo com 5 de face (a porta da referência é alta); a pessoa entra embaixo, no meio. */
const ALTURA_DA_AREA = 13;
const FUNDO_DA_AREA = 5;
const PASSO_DA_PORTA = 6;

/** A largura do corredor: uma porta a cada 6 ladrilhos (os apps e a de obras), nunca menos que 20. Par (a saída no meio). */
export function larguraDaArea(apps: number): number {
  const L = Math.max(20, 4 + PASSO_DA_PORTA * (apps + 1));
  return L + (L % 2);
}

/**
 * A parede que sobra depois da porta de obras (o corredor tem no mínimo 20 de largura): um estandarte (`salao.ts`) e
 * uma urna a cada 6 ladrilhos, como entre as portas. Devolve o meio de cada um, em ladrilhos.
 */
export function meiosDepoisDasPortas(xObras: number, L: number): number[] {
  const m: number[] = [];
  for (let x = xObras + PASSO_DA_PORTA; x <= L - 4; x += PASSO_DA_PORTA) m.push(x);
  return m;
}

/** A porta de um app no corredor da área dele: x da esquerda (2 de largura). */
const xDaPorta = (i: number) => 3 + PASSO_DA_PORTA * i;

function corredor(a: Area): Cena {
  const L = larguraDaArea(a.apps.length);
  const A = ALTURA_DA_AREA;
  const F = FUNDO_DA_AREA;
  const portas: Objeto[] = a.apps.map((app, i) => {
    const x = xDaPorta(i);
    const leva = destinoDoApp(app);
    return enfeite(`porta-${app}`, 'porta', x, 1, 2, F - 1, {
      papel: 'porta-app',
      app,
      acesso: { x, y: F },
      estado: leva ? 'aberta' : 'obras',
      bandeira: corDoApp(app),
      ...(leva ?? {}),
    });
  });
  const xObras = xDaPorta(a.apps.length);
  return {
    id: cenaDaArea(a.id),
    tipo: 'castelo',
    area: a.id,
    planta: sala(a.chao, [[2, F + 2, L - 4, 2], [L / 2 - 1, F + 4, 2, A - F - 5]], L, A, F),
    objetos: [
      ...portas,
      // a porta a mais: o corredor cresce por aqui quando entra um app
      enfeite('porta-obras', 'porta', xObras, 1, 2, F - 1, { papel: 'porta-app', acesso: { x: xObras, y: F }, estado: 'obras', bandeira: '#6a645b' }),
      // as urnas de flores brancas ao pé da parede: entre as portas (2 de largura, debaixo do estandarte) e nas pontas
      ...a.apps.map((_, i) => enfeite(`flores-branca-${i}`, 'urna', xDaPorta(i) + 3, F, 2, 1)),
      ...meiosDepoisDasPortas(xObras, L).map((m, k) => enfeite(`flores-branca-depois-${k}`, 'urna', m - 1, F, 2, 1)),
      enfeite('flores-branca-a', 'urna', 1, F),
      enfeite('flores-branca-b', 'urna', L - 2, F),
      // os bancos de almofada azul-petróleo e as urnas de flores vermelhas nos cantos de baixo
      enfeite('banco-1', 'banco-veludo', 2, A - 3, 2, 1, { bandeira: '#2a6a72' }),
      enfeite('banco-2', 'banco-veludo', L - 4, A - 3, 2, 1, { bandeira: '#2a6a72' }),
      enfeite('flores-vermelha-1', 'urna', 1, A - 2),
      enfeite('flores-vermelha-2', 'urna', L - 2, A - 2),
    ],
    inicio: { x: L / 2 - 1, y: A - 2 },
    saida: { cena: 'castelo', chegada: acessoDaPassagem(a.onde) },
    cor: a.estandarte,
    estilo: { chao: a.chao, parede: 'pedra', janelas: [], tapete: ['#8f1f22', '#d9a441', '#5a1214'], fundo: F, salao: 'corredor' },
  };
}

/** A Sala dos Retratos: um retrato de 3 × 4 a cada 4 ladrilhos, na parede do fundo (6 de face). */
const ALTURA_DOS_RETRATOS = 14;
const FUNDO_DOS_RETRATOS = 6;
export function larguraDosRetratos(apps: number): number {
  const L = Math.max(20, 4 + 4 * apps);
  return L + (L % 2);
}

function salaDosRetratos(): Cena {
  const n = APPS_DO_CASTELO.length;
  const L = larguraDosRetratos(n);
  const A = ALTURA_DOS_RETRATOS;
  const F = FUNDO_DOS_RETRATOS;
  const x0 = Math.floor((L - 4 * n) / 2) + 1;
  const retratos = APPS_DO_CASTELO.map((app, i): Objeto => {
    const x = x0 + 4 * i;
    const leva = destinoDoApp(app);
    return enfeite(`retrato-${app}`, 'retrato', x, 1, 3, 4, {
      papel: 'retrato',
      app,
      acesso: { x: x + 1, y: F },
      estado: leva ? 'aberta' : 'obras',
      bandeira: corDoApp(app),
      ...(leva ?? {}),
    });
  });
  return {
    id: 'castelo-retratos',
    tipo: 'castelo',
    planta: sala('t', [[2, F + 2, L - 4, 3], [L / 2 - 1, F + 5, 2, A - F - 6]], L, A, F),
    objetos: [
      ...retratos,
      // os três bancos de veludo vermelho na beira de baixo do tapete, virados para os retratos
      enfeite('banco-1', 'banco-veludo', 4, F + 4, 4, 1),
      enfeite('banco-2', 'banco-veludo', L / 2 - 2, F + 4, 4, 1),
      enfeite('banco-3', 'banco-veludo', L - 8, F + 4, 4, 1),
      // as urnas de flores lilases: nas pontas da parede e dos dois lados dos degraus da saída
      enfeite('flores-lilas-1', 'urna', 1, F),
      enfeite('flores-lilas-2', 'urna', L - 2, F),
      enfeite('flores-lilas-3', 'urna', L / 2 - 3, A - 2),
      enfeite('flores-lilas-4', 'urna', L / 2 + 2, A - 2),
      // os dois lustres menores (passa-se por baixo deles)
      enfeite('lustre-pequeno-1', 'lustre', Math.round(L * 0.3), F + 2, 0, 0),
      enfeite('lustre-pequeno-2', 'lustre', Math.round(L * 0.7), F + 2, 0, 0),
    ],
    inicio: { x: L / 2 - 1, y: A - 2 },
    saida: { cena: 'castelo', chegada: { x: GRANDE_HALL.retratos.x, y: GRANDE_HALL.retratos.y + GRANDE_HALL.retratos.h } },
    cor: '#5a3a7a',
    estilo: { chao: 't', parede: 'pedra', janelas: [], tapete: ['#3d1f5c', '#d9a441', '#24123a'], fundo: F, salao: 'retratos' },
  };
}

function montar(): Record<string, Cena> {
  const cenas: Record<string, Cena> = { patio: terrenos(), castelo: grandeHall() };
  for (const a of AREAS) if (a.estado === 'aberta') cenas[cenaDaArea(a.id)] = corredor(a);
  cenas['castelo-retratos'] = salaDosRetratos();
  return cenas;
}

/** As cenas do castelo central: os terrenos (`patio`), o Grande Hall, os corredores das áreas e a Sala dos Retratos. */
export const CENAS_CENTRAIS: Readonly<Record<string, Cena>> = montar();

/** A porta de um app no corredor da área dele: para onde volta quem sai do hall do app. */
export function portaDoApp(app: string): { cena: string; chegada: Ponto } | null {
  const a = areaDoApp(app);
  if (!a || a.estado !== 'aberta') return null;
  return { cena: cenaDaArea(a.id), chegada: { x: xDaPorta(a.apps.indexOf(app)), y: FUNDO_DA_AREA } };
}

/**
 * Onde fica um app nos terrenos (a lista de Lugares, "levar até lá"): a porta do castelo, para os apps de dentro, ou
 * a construção dele (a estufa, o anfiteatro, a placa da ponte).
 */
export function noPatio(app: string): Objeto | undefined {
  const p = CENAS_CENTRAIS['patio']!;
  const k = construcaoDoApp(app);
  if (!k) return p.objetos.find((o) => o.papel === 'castelo');
  return p.objetos.find((o) => o.id === k.id && o.acesso) ?? p.objetos.find((o) => o.papel === 'ponte' && o.app === app);
}
