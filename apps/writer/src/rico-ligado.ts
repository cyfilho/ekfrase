// SPDX-License-Identifier: MPL-2.0

/**
 * O TEXTO RICO LIGADO OU NÃO (`docs/writer/PLANO.md` §16.9). Com ele, a cena nova nasce rica, a de antes é convertida (W2) e
 * a cena rica abre na folha rica (W3, W4). **Desde a W5 (19/12/2026) está ligado em todo lugar**: no site, no computador e no
 * Writer OS, ao mesmo tempo (resposta 4 do Alcy, DEC-P093). As duas saídas que sobram:
 * - no `npm run dev` (o `npm run writer`), `?rico=0` desliga neste navegador (fica lembrado; `?rico=1` volta): é como o
 *   `apps/writer/conferir/colaboracao.ts --formato=1` confere a folha de antes no núcleo;
 * - um build feito com `VITE_WRITER_RICO=0` sai sem o rico (a saída de emergência: nenhum app publicado usa).
 * A cena rica que já existe continua rica sem o rico ligado (o núcleo só deixa de criar e de converter).
 */
const CHAVE = 'ekfrase.writer.rico';

export function ricoLigado(): boolean {
  if (import.meta.env['VITE_WRITER_RICO'] === '0') return false;
  if (!import.meta.env.DEV) return true;
  try {
    const pedido = new URLSearchParams(location.search).get('rico');
    if (pedido === '0' || pedido === '1') localStorage.setItem(CHAVE, pedido);
    return localStorage.getItem(CHAVE) !== '0';
  } catch {
    return true;
  }
}
