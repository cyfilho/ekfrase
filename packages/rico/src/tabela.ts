// SPDX-License-Identifier: MPL-2.0

/**
 * AS TABELAS DAS NOTAS (P4, DEC-P083): as do Markdown (GFM), no próprio texto da nota. O texto continua um `Y.Text` só
 * (duas pessoas, no futuro, escrevem na mesma tabela sem trocar o formato); a tela mostra a grade e muda célula a
 * célula por estas funções, que devolvem sempre uma tabela NOVA (nunca mexem na que receberam).
 *
 * - Lê: a linha do cabeçalho, a separadora (`|---|:--:|--:|`) e as do corpo; a barra escapada (`\|`) é texto da célula.
 * - Escreve: sempre com as barras das pontas e as colunas alinhadas (o texto fica legível também fora da grade).
 */

export type Alinhamento = 'esquerda' | 'centro' | 'direita' | null;

export interface Tabela {
  readonly cabecalho: readonly string[];
  readonly alinhamento: readonly Alinhamento[];
  readonly linhas: readonly (readonly string[])[];
}

/** Uma tabela achada no texto: de onde a onde (em caracteres, sem a quebra de linha do fim). */
export interface TabelaNoTexto {
  readonly de: number;
  readonly ate: number;
  readonly tabela: Tabela;
}

/** No máximo (uma tabela maior que isso continua texto). */
export const COLUNAS_MAX = 20;
export const LINHAS_MAX = 500;

const SEPARADORA = /^\s*:?-+:?\s*$/;

/** As células de uma linha (sem as barras das pontas; `\|` vira `|`); `null` se a linha não tem barra. */
function celulas(linha: string): string[] | null {
  let s = linha.trim();
  if (!s.includes('|')) return null;
  if (s.startsWith('|')) s = s.slice(1);
  if (s.endsWith('|') && !s.endsWith('\\|')) s = s.slice(0, -1);
  return s.split(/(?<!\\)\|/).map((c) => c.trim().replace(/\\\|/g, '|'));
}

function alinhamentoDe(c: string): Alinhamento {
  const s = c.trim();
  const esq = s.startsWith(':');
  const dir = s.endsWith(':');
  return esq && dir ? 'centro' : dir ? 'direita' : esq ? 'esquerda' : null;
}

/** Lê as linhas de uma tabela (o cabeçalho, a separadora e o corpo); `null` se não for uma. */
export function lerTabela(linhas: readonly string[]): Tabela | null {
  if (linhas.length < 2) return null;
  const cab = celulas(linhas[0]!);
  const sep = celulas(linhas[1]!);
  if (!cab || !sep || cab.length !== sep.length || cab.length > COLUNAS_MAX || !sep.every((c) => SEPARADORA.test(c))) return null;
  const n = cab.length;
  const corpo: string[][] = [];
  for (const l of linhas.slice(2, 2 + LINHAS_MAX)) {
    const c = celulas(l);
    if (!c) break;
    corpo.push(Array.from({ length: n }, (_, j) => c[j] ?? ''));
  }
  return { cabecalho: cab, alinhamento: sep.map(alinhamentoDe), linhas: corpo };
}

/** As tabelas do texto, na ordem. */
export function acharTabelas(texto: string): TabelaNoTexto[] {
  const saida: TabelaNoTexto[] = [];
  const linhas = texto.split('\n');
  const inicio: number[] = [];
  let pos = 0;
  for (const l of linhas) {
    inicio.push(pos);
    pos += l.length + 1;
  }
  let i = 0;
  while (i < linhas.length - 1) {
    const cab = celulas(linhas[i]!);
    const sep = celulas(linhas[i + 1]!);
    if (cab && sep && cab.length === sep.length && cab.length <= COLUNAS_MAX && sep.every((c) => SEPARADORA.test(c))) {
      let fim = i + 2;
      while (fim < linhas.length && fim - i - 2 < LINHAS_MAX && linhas[fim]!.trim() !== '' && celulas(linhas[fim]!)) fim++;
      const tabela = lerTabela(linhas.slice(i, fim).map((l) => l.replace(/\r$/, '')));
      if (tabela) {
        const ultima = linhas[fim - 1]!;
        saida.push({ de: inicio[i]!, ate: inicio[fim - 1]! + ultima.length - (ultima.endsWith('\r') ? 1 : 0), tabela });
        i = fim;
        continue;
      }
    }
    i++;
  }
  return saida;
}

const largura = (s: string) => [...s].length;
const escapar = (s: string) => s.replace(/\r?\n/g, ' ').replace(/\|/g, '\\|').trim();

function separadora(a: Alinhamento, w: number): string {
  const n = Math.max(3, w);
  if (a === 'centro') return ':' + '-'.repeat(Math.max(1, n - 2)) + ':';
  if (a === 'direita') return '-'.repeat(n - 1) + ':';
  if (a === 'esquerda') return ':' + '-'.repeat(n - 1);
  return '-'.repeat(n);
}

/** A tabela em Markdown, com as colunas alinhadas (sem quebra de linha no fim). */
export function escreverTabela(t: Tabela): string {
  const n = t.cabecalho.length;
  const todas = [t.cabecalho, ...t.linhas].map((l) => Array.from({ length: n }, (_, j) => escapar(l[j] ?? '')));
  const w = Array.from({ length: n }, (_, j) => Math.max(3, ...todas.map((l) => largura(l[j]!))));
  const linha = (l: readonly string[]) => '| ' + l.map((c, j) => c + ' '.repeat(w[j]! - largura(c))).join(' | ') + ' |';
  const sep = '| ' + w.map((x, j) => separadora(t.alinhamento[j] ?? null, x)).join(' | ') + ' |';
  return [linha(todas[0]!), sep, ...todas.slice(1).map(linha)].join('\n');
}

/** Uma tabela vazia (o cabeçalho e as células em branco). */
export function novaTabela(colunas = 2, linhas = 2): Tabela {
  const c = Math.min(COLUNAS_MAX, Math.max(1, Math.floor(colunas)));
  const l = Math.min(LINHAS_MAX, Math.max(0, Math.floor(linhas)));
  return {
    cabecalho: Array.from({ length: c }, () => ''),
    alinhamento: Array.from({ length: c }, () => null),
    linhas: Array.from({ length: l }, () => Array.from({ length: c }, () => '')),
  };
}

/** Uma linha em branco na posição `em` (0 = a primeira do corpo; além do fim = no fim). */
export function comLinha(t: Tabela, em = t.linhas.length): Tabela {
  if (t.linhas.length >= LINHAS_MAX) return t;
  const i = Math.min(Math.max(0, em), t.linhas.length);
  const nova = t.cabecalho.map(() => '');
  return { ...t, linhas: [...t.linhas.slice(0, i), nova, ...t.linhas.slice(i)] };
}

export function semLinha(t: Tabela, i: number): Tabela {
  if (i < 0 || i >= t.linhas.length) return t;
  return { ...t, linhas: t.linhas.filter((_, k) => k !== i) };
}

/** Uma coluna em branco na posição `em` (além do fim = no fim). */
export function comColuna(t: Tabela, em = t.cabecalho.length): Tabela {
  if (t.cabecalho.length >= COLUNAS_MAX) return t;
  const j = Math.min(Math.max(0, em), t.cabecalho.length);
  const por = <T>(l: readonly T[], v: T) => [...l.slice(0, j), v, ...l.slice(j)];
  return { cabecalho: por(t.cabecalho, ''), alinhamento: por(t.alinhamento, null), linhas: t.linhas.map((l) => por(l, '')) };
}

/** Tira a coluna `j` (a última coluna não sai). */
export function semColuna(t: Tabela, j: number): Tabela {
  if (t.cabecalho.length <= 1 || j < 0 || j >= t.cabecalho.length) return t;
  const sem = <T>(l: readonly T[]) => l.filter((_, k) => k !== j);
  return { cabecalho: sem(t.cabecalho), alinhamento: sem(t.alinhamento), linhas: t.linhas.map(sem) };
}

/** Muda uma célula (`linha` −1 = o cabeçalho). Quebras de linha viram espaço. */
export function comCelula(t: Tabela, linha: number, coluna: number, valor: string): Tabela {
  if (coluna < 0 || coluna >= t.cabecalho.length || linha < -1 || linha >= t.linhas.length) return t;
  const v = valor.replace(/\r?\n/g, ' ');
  const troca = (l: readonly string[]) => l.map((c, k) => (k === coluna ? v : c));
  if (linha === -1) return { ...t, cabecalho: troca(t.cabecalho) };
  return { ...t, linhas: t.linhas.map((l, k) => (k === linha ? troca(l) : l)) };
}

export function comAlinhamento(t: Tabela, coluna: number, a: Alinhamento): Tabela {
  if (coluna < 0 || coluna >= t.cabecalho.length) return t;
  return { ...t, alinhamento: t.alinhamento.map((x, k) => (k === coluna ? a : x)) };
}

/** O texto com a tabela achada trocada pela nova (a mudança mínima é do `Y.Text`, que quem chama faz pela diferença). */
export function trocarTabela(texto: string, achada: TabelaNoTexto, nova: Tabela): string {
  return texto.slice(0, achada.de) + escreverTabela(nova) + texto.slice(achada.ate);
}
