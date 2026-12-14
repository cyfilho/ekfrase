// SPDX-License-Identifier: MPL-2.0

/**
 * Os detalhes técnicos que o app anexa ao fim do feedback (RA-6/M4): cabem no
 * limite da mensagem (5000) e, quando não cabem inteiros, ficam as ÚLTIMAS
 * linhas inteiras, nunca um pedaço de linha. Sem tela: o `Feedback.tsx` usa e o
 * teste confere.
 */

export const MAX_MENSAGEM = 5000;
const SEPARADOR = '\n\n---\n';
const CORTADO = '…\n';

/** A mensagem com os detalhes ao fim, sem passar de `max`. Sem espaço para uma linha inteira, vai só a mensagem. */
export function juntarDetalhes(mensagem: string, detalhes: string, max = MAX_MENSAGEM): string {
  const d = detalhes.trim();
  if (!d) return mensagem;
  const livre = max - mensagem.length - SEPARADOR.length;
  if (d.length <= livre) return mensagem + SEPARADOR + d;
  const cabe = livre - CORTADO.length;
  if (cabe <= 0) return mensagem;
  const fim = d.slice(-cabe);
  // o pedaço começa no meio de uma linha, a não ser que o caractere de antes seja a quebra
  let inicio = 0;
  if (d[d.length - cabe - 1] !== '\n') {
    const quebra = fim.indexOf('\n');
    if (quebra < 0) return mensagem;
    inicio = quebra + 1;
  }
  const linhas = fim.slice(inicio);
  return linhas ? mensagem + SEPARADOR + CORTADO + linhas : mensagem;
}
