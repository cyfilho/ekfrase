// SPDX-License-Identifier: MPL-2.0

/**
 * Ouve um estado que mora fora da tela sem perder o que mudou antes de começar a ouvir. O efeito de um componente só roda depois do desenho, e
 * numa janela escondida isso demora: o que mudasse nesse meio-tempo nunca chegava à tela. Foi assim que um app aberto pelo Desktop sem internet
 * ficava "carregando" para sempre (M1d, 01/01/2027): a resposta da conta vinha em poucos milissegundos.
 *
 * `visto` é o que o componente desenhou. Uso: `useEffect(() => ouvirDesde(visto, ler, aoMudar, () => setV((n) => n + 1)), [])`.
 */
export function ouvirDesde<E>(visto: E, ler: () => E, ouvir: (f: () => void) => () => void, mudou: () => void): () => void {
  const parar = ouvir(mudou);
  if (!Object.is(ler(), visto)) mudou();
  return parar;
}
