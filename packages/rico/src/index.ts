// SPDX-License-Identifier: MPL-2.0

/**
 * `@ekfrase/rico`: o texto rico comum do Notas e do Writer, sem tela (W1, 18/12/2026; `docs/writer/PLANO.md` §16.2). O
 * esquema ProseMirror, o Markdown de ida e volta sem perda, a leitura e a gravação do `Y.XmlFragment` `rico`, as tabelas do
 * Markdown e as posições no fragmento. Roda também no processo principal da casca (o espelho `.md`). O editor (com tela)
 * está em `@ekfrase/rico/tela`.
 */
export {
  ALINHAMENTOS,
  docDeJson,
  docDeLinhas,
  docVazio,
  esquemaDasNotas,
  esquemaRico,
  INICIO_MAX,
  linkSeguro,
  textoPlano,
  TIPOS_DE_LISTA,
  type AlinhamentoDaCelula,
  type JsonDoRico,
  type No,
  type TipoDeLista,
} from './esquema.ts';
export { markdownParaRico, ricoParaMarkdown } from './markdown.ts';
export { FORMATO_RICO, formatoDoY, gravarRico, lerRico, ricoServe } from './yjs.ts';
export { acharTrechoPerto, intervaloNoDoc, medirPosicoes, posicaoAbsoluta, posicaoRelativa, textoEntre, trocarTrecho, type PosicoesDoRico } from './posicoes.ts';
export { limparMarkdown, recolocarDoMarkdown } from './conversao.ts';
export {
  acharTabelas,
  comAlinhamento,
  comCelula,
  comColuna,
  comLinha,
  COLUNAS_MAX,
  escreverTabela,
  lerTabela,
  LINHAS_MAX,
  novaTabela,
  semColuna,
  semLinha,
  trocarTabela,
  type Alinhamento,
  type Tabela,
  type TabelaNoTexto,
} from './tabela.ts';
