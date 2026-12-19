// SPDX-License-Identifier: MPL-2.0

/**
 * O TEXTO RICO LIGADO OU NÃO (W3, `docs/writer/PLANO.md` §16.9): a cena nova nasce rica, a de antes é convertida (W2) e a
 * folha rica aparece só com `rico: true` no núcleo. Até a W5 (que liga no site, no computador e no Writer OS ao mesmo
 * tempo), ele fica ligado só:
 * - no `npm run dev` (o `npm run writer`), a não ser que a pessoa abra com `?rico=0` (fica lembrado; `?rico=1` volta);
 * - no build feito com `VITE_WRITER_RICO=1` (o `npm run teclado` faz um assim para o roteiro da folha rica).
 * No build do site, as duas condições viram `false` e o caminho sai do pacote.
 */
const CHAVE = 'ekfrase.writer.rico';

export function ricoLigado(): boolean {
  if (import.meta.env['VITE_WRITER_RICO'] === '1') return true;
  if (!import.meta.env.DEV) return false;
  try {
    const pedido = new URLSearchParams(location.search).get('rico');
    if (pedido === '0' || pedido === '1') localStorage.setItem(CHAVE, pedido);
    return localStorage.getItem(CHAVE) !== '0';
  } catch {
    return true;
  }
}
