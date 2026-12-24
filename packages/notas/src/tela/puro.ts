// SPDX-License-Identifier: MPL-2.0

/**
 * As contas das telas que não precisam do navegador (testadas em `test/tela.test.ts`): a mudança do `Y.Text` em mudanças de
 * um editor de texto (o botão Markdown, N3), a hora curta da lista, o nome do arquivo exportado e o que vira ideia.
 */
import { tituloDe } from '../texto.ts';

/**
 * "Virar ideia" (P3): o título e o texto da ideia, da nota inteira ou só do trecho selecionado. O título é o da nota (ou
 * do trecho: a primeira linha com algo); o texto é o resto, sem a linha do título quando ela abre o texto.
 */
export function paraIdeia(texto: string, trecho = ''): { titulo: string; texto: string } {
  const base = trecho.trim() ? trecho : texto;
  const titulo = tituloDe(base);
  const limpo = base.trim();
  const fim = limpo.indexOf('\n');
  const primeira = fim < 0 ? limpo : limpo.slice(0, fim);
  const resto = titulo && tituloDe(primeira) === titulo ? (fim < 0 ? '' : limpo.slice(fim + 1)) : limpo;
  return { titulo, texto: resto.trim() };
}

/**
 * O que a tela mostra. Na lista, `pasta` diz qual: o id de uma pasta, `todas` ou `sem` (as sem pasta). Sem `pasta` é o
 * começo: no celular e na janela estreita, a coluna das pastas; no computador, as pastas com todas as notas ao lado.
 */
export type Vista =
  | { readonly tela: 'lista'; readonly pasta?: string }
  | { readonly tela: 'nota'; readonly id: string }
  | { readonly tela: 'lixeira' };

/** As colunas que a pessoa recolheu no computador (a da lista leva a das pastas junto). */
export interface Recolhidas {
  readonly pastas: boolean;
  readonly lista: boolean;
}

/** O que fica guardado no aparelho (`''`, `pastas`, `lista` ou `pastas,lista`); o que não se entende vale como nada recolhido. */
export function lerRecolhidas(guardado: string | null): Recolhidas {
  const partes = (guardado ?? '').split(',');
  return { pastas: partes.includes('pastas'), lista: partes.includes('lista') };
}

export const escreverRecolhidas = (r: Recolhidas): string => [r.pastas ? 'pastas' : '', r.lista ? 'lista' : ''].filter(Boolean).join(',');

const UUID4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

/** A vista no endereço do app, depois do `/app`: `''`, `pasta/<id|todas|sem>`, `<id da nota>` ou `lixeira`. */
export function caminhoDaVista(v: Vista): string {
  if (v.tela === 'nota') return v.id;
  if (v.tela === 'lixeira') return 'lixeira';
  return v.pasta ? `pasta/${v.pasta}` : '';
}

/** O contrário de `caminhoDaVista`; o que não é um endereço das notas vira o começo. */
export function vistaDoCaminho(caminho: string): Vista {
  const [a = '', b = ''] = caminho.split('/');
  if (a === 'lixeira') return { tela: 'lixeira' };
  if (a === 'pasta' && (b === 'todas' || b === 'sem' || UUID4.test(b))) return { tela: 'lista', pasta: b };
  if (UUID4.test(a)) return { tela: 'nota', id: a };
  return { tela: 'lista' };
}

/** Um pedaço do `delta` do `Y.Text` (o que chegou de outro aparelho ou de outra aba). */
export type PedacoDoDelta = { readonly retain?: number; readonly insert?: unknown; readonly delete?: number };

/** Uma mudança do CodeMirror (todas em relação ao texto de antes, como o `dispatch` quer). */
export interface Mudanca {
  readonly from: number;
  readonly to?: number;
  readonly insert?: string;
}

/** O `delta` do `Y.Text` nas mudanças do CodeMirror (as posições contam no texto de antes). */
export function deltaParaMudancas(delta: readonly PedacoDoDelta[]): Mudanca[] {
  const saida: Mudanca[] = [];
  let pos = 0;
  for (const d of delta) {
    if (typeof d.retain === 'number') pos += d.retain;
    else if (typeof d.insert === 'string') saida.push({ from: pos, insert: d.insert });
    else if (typeof d.delete === 'number') {
      saida.push({ from: pos, to: pos + d.delete });
      pos += d.delete;
    }
  }
  return saida;
}

/** O máximo de linhas × linhas que a comparação por linhas olha; acima disso, o meio que difere vai inteiro. */
const COMPARAR_MAX = 1_000_000;

/** O texto em linhas, cada uma com o `\n` do fim (a última pode não ter). */
function emLinhas(s: string): string[] {
  const saida: string[] = [];
  let de = 0;
  for (let i = s.indexOf('\n'); i >= 0; i = s.indexOf('\n', de)) {
    saida.push(s.slice(de, i + 1));
    de = i + 1;
  }
  if (de < s.length) saida.push(s.slice(de));
  return saida;
}

/** A mudança de `velho` para `novo` sem o começo e o fim iguais (vazia se são iguais). */
function aparar(velho: string, novo: string, em: number): Mudanca | null {
  if (velho === novo) return null;
  const max = Math.min(velho.length, novo.length);
  let i = 0;
  while (i < max && velho.charCodeAt(i) === novo.charCodeAt(i)) i++;
  let j = 0;
  while (j < max - i && velho.charCodeAt(velho.length - 1 - j) === novo.charCodeAt(novo.length - 1 - j)) j++;
  const ate = velho.length - j;
  const insert = novo.slice(i, novo.length - j);
  return { from: em + i, ...(ate > i ? { to: em + ate } : {}), ...(insert ? { insert } : {}) };
}

/**
 * As mudanças que levam o texto `a` ao `b` (o botão Markdown, N3: o que chegou de outro aparelho entra no editor só onde
 * mudou, e o cursor de quem escreve fica onde estava). Primeiro corta o começo e o fim iguais; o meio é comparado linha a
 * linha (a maior sequência comum) e, em cada trecho que difere, letra a letra pelas pontas. As posições contam em `a`, em
 * ordem e sem se cruzar.
 */
export function diferencas(a: string, b: string): Mudanca[] {
  if (a === b) return [];
  const max = Math.min(a.length, b.length);
  let i = 0;
  while (i < max && a.charCodeAt(i) === b.charCodeAt(i)) i++;
  let j = 0;
  while (j < max - i && a.charCodeAt(a.length - 1 - j) === b.charCodeAt(b.length - 1 - j)) j++;
  // volta ao começo da linha: a comparação por linhas acha as linhas inteiras
  while (i > 0 && a.charCodeAt(i - 1) !== 10) i--;
  const la = emLinhas(a.slice(i, a.length - j));
  const lb = emLinhas(b.slice(i, b.length - j));
  const n = la.length;
  const m = lb.length;
  if (n * m > COMPARAR_MAX || n === 0 || m === 0) {
    const uma = aparar(a.slice(i, a.length - j), b.slice(i, b.length - j), i);
    return uma ? [uma] : [];
  }
  // a maior sequência comum de linhas, de trás para a frente
  const larg = m + 1;
  const comum = new Uint32Array((n + 1) * larg);
  for (let x = n - 1; x >= 0; x--)
    for (let y = m - 1; y >= 0; y--) comum[x * larg + y] = la[x] === lb[y] ? comum[(x + 1) * larg + y + 1]! + 1 : Math.max(comum[(x + 1) * larg + y]!, comum[x * larg + y + 1]!);
  const saida: Mudanca[] = [];
  let pos = i;
  let tira = '';
  let poe = '';
  let inicio = i;
  const fechar = () => {
    const mu = aparar(tira, poe, inicio);
    if (mu) saida.push(mu);
    tira = '';
    poe = '';
  };
  let x = 0;
  let y = 0;
  while (x < n || y < m) {
    if (x < n && y < m && la[x] === lb[y]) {
      fechar();
      pos += la[x]!.length;
      inicio = pos;
      x++;
      y++;
    } else if (y >= m || (x < n && comum[(x + 1) * larg + y]! >= comum[x * larg + y + 1]!)) {
      if (!tira && !poe) inicio = pos;
      tira += la[x]!;
      pos += la[x]!.length;
      x++;
    } else {
      if (!tira && !poe) inicio = pos;
      poe += lb[y]!;
      y++;
    }
  }
  fechar();
  return saida;
}

/** O nome do arquivo exportado (sem as letras que os sistemas recusam), com a extensão; vazio vira `padrao`. */
export function nomeDeArquivo(titulo: string, extensao: string, padrao: string): string {
  const limpo = titulo
    .replace(/[\\/:*?"<>|\u0000-\u001f]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 80);
  return `${limpo || padrao}.${extensao}`;
}

/** A hora da lista: só a hora se for de hoje, o dia e o mês se for deste ano, a data inteira se não. */
export function horaCurta(ms: number, idioma: string, agora = Date.now()): string {
  if (!ms) return '';
  const d = new Date(ms);
  const h = new Date(agora);
  try {
    if (d.toDateString() === h.toDateString()) return d.toLocaleTimeString(idioma, { hour: '2-digit', minute: '2-digit' });
    if (d.getFullYear() === h.getFullYear()) return d.toLocaleDateString(idioma, { day: 'numeric', month: 'short' });
    return d.toLocaleDateString(idioma, { day: 'numeric', month: 'short', year: 'numeric' });
  } catch {
    return d.toISOString().slice(0, 10);
  }
}
