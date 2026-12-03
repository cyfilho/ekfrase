// SPDX-License-Identifier: MPL-2.0

/** O texto de uma ideia (sem tela: o banco de ideias, a ideia rápida e o Correio usam, X7-3). */

/**
 * As "letras" de um texto como a pessoa vê: um emoji (mesmo os de várias partes, como 👩‍💻 ou
 * 👍🏽) é uma letra só. Cortar por unidade UTF-16 deixava meio emoji solto no título.
 */
export function letras(texto: string): string[] {
  if (typeof Intl !== 'undefined' && typeof Intl.Segmenter === 'function') return [...new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(texto)].map((s) => s.segment);
  return Array.from(texto);
}

/** A primeira linha vira o título (até 80 letras); o resto, o texto. */
export function dividirIdeia(bruto: string): { titulo: string; texto: string } {
  const limpo = bruto.trim();
  const [primeira = '', ...resto] = limpo.split('\n');
  const ls = letras(primeira);
  if (ls.length <= 80) return { titulo: primeira.trim(), texto: resto.join('\n').trim() };
  return { titulo: `${ls.slice(0, 77).join('').trimEnd()}…`, texto: limpo };
}
