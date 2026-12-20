// SPDX-License-Identifier: MPL-2.0

/**
 * A ordem dos apps em toda lista do site e do Ekfrase Desktop (pedido do Alcy, 20/12/2026): primeiro os disponíveis, depois
 * os que ainda virão; dentro de cada grupo, pelo nome, em ordem alfabética (sem diferença de acento nem de maiúscula).
 */
export function emOrdemDosApps<T>(itens: readonly T[], nome: (x: T) => string, disponivel: (x: T) => boolean = () => true, idioma = 'pt-BR'): T[] {
  const c = new Intl.Collator(idioma, { sensitivity: 'base' });
  return [...itens].sort((a, b) => Number(disponivel(b)) - Number(disponivel(a)) || c.compare(nome(a), nome(b)));
}
