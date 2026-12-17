// SPDX-License-Identifier: MPL-2.0

/**
 * O TEXTO DE UMA NOTA (Markdown leve, como a folha do Writer): o título (a primeira linha com algo), a prévia (o
 * começo do resto) e a busca que ignora acentos e maiúsculas. Sem tela.
 */

/** O tamanho máximo do texto de uma nota (caracteres). */
export const TEXTO_MAX = 1_000_000;
export const TITULO_MAX = 200;
export const PREVIA_MAX = 160;

/** Tira o que é só marcação do começo da linha (`#`, `-`, `*`, `>`, `1.`, `- [ ]`) e as bordas de tabela. */
function limparLinha(linha: string): string {
  let s = linha.trim();
  s = s.replace(/^#{1,6}\s+/, '');
  s = s.replace(/^>\s*/, '');
  s = s.replace(/^(?:[-*+]|\d{1,9}[.)])\s+/, '');
  s = s.replace(/^\[[ xX]\]\s+/, '');
  if (/^\|.*\|$/.test(s)) {
    // a linha separadora da tabela (|---|:--:|) não conta; as outras viram as células separadas por espaço
    if (/^\|[\s:|-]+\|$/.test(s)) return '';
    s = s
      .slice(1, -1)
      .split(/(?<!\\)\|/)
      .map((c) => c.trim())
      .filter(Boolean)
      .join(' ');
  }
  s = s.replace(/\*\*|__|~~|`/g, '');
  return s.replace(/\s+/g, ' ').trim();
}

/** As linhas com algo, já sem a marcação. */
function linhasComAlgo(texto: string): string[] {
  const saida: string[] = [];
  for (const l of texto.split(/\r?\n/)) {
    const s = limparLinha(l);
    if (s) saida.push(s);
  }
  return saida;
}

const juntarEspacos = (l: string) => l.replace(/\s+/g, ' ').trim();

/**
 * O título da nota rica (N1): a primeira linha com algo do texto corrido (`textoPlano`, uma linha por bloco), com as
 * mesmas regras do `tituloDe` (os espaços juntos, até `TITULO_MAX`), mas sem tirar marcação (ali não há).
 */
export function tituloDoPlano(plano: string): string {
  for (const l of plano.split('\n')) {
    const s = juntarEspacos(l);
    if (s) return s.slice(0, TITULO_MAX);
  }
  return '';
}

/** A prévia da nota rica: as linhas com algo depois do título, juntas por espaço, até `PREVIA_MAX`. */
export function previaDoPlano(plano: string): string {
  const linhas = plano
    .slice(0, 4 * PREVIA_MAX + TITULO_MAX * 4)
    .split('\n')
    .map(juntarEspacos)
    .filter(Boolean);
  return linhas.slice(1).join(' ').slice(0, PREVIA_MAX);
}

/** O título: a primeira linha com algo (sem a marcação), até `TITULO_MAX`. Vazio se a nota está vazia. */
export function tituloDe(texto: string): string {
  const i = texto.search(/\S/);
  if (i < 0) return '';
  const fim = texto.indexOf('\n', i);
  const primeira = limparLinha(fim < 0 ? texto.slice(i) : texto.slice(i, fim));
  if (primeira) return primeira.slice(0, TITULO_MAX);
  return (linhasComAlgo(texto)[0] ?? '').slice(0, TITULO_MAX);
}

/** A prévia: as linhas depois do título, juntas por espaço, até `PREVIA_MAX`. */
export function previaDe(texto: string): string {
  const linhas = linhasComAlgo(texto.slice(0, 4 * PREVIA_MAX + TITULO_MAX * 4));
  return linhas.slice(1).join(' ').slice(0, PREVIA_MAX);
}

/** Minúsculas, sem acentos (NFD sem as marcas) e com os espaços juntos: "Ação  É" → "acao e". */
export function semAcento(s: string): string {
  return s
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

/** Toda palavra da busca aparece em algum dos textos? (sem acento; busca vazia casa com tudo). */
export function casa(busca: string, ...textos: readonly string[]): boolean {
  const palavras = semAcento(busca).split(' ').filter(Boolean);
  if (palavras.length === 0) return true;
  const onde = semAcento(textos.join(' '));
  return palavras.every((p) => onde.includes(p));
}
