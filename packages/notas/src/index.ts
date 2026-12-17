// SPDX-License-Identifier: MPL-2.0

export {
  CORES,
  DIAS_DO_VETOR,
  DIAS_NA_LIXEIRA,
  ErroDasNotas,
  formatoDe,
  mudarRico,
  mudarTexto,
  NotasNoNucleo,
  ricoDe,
  textoDe,
  textoPlanoDe,
  TIPO_CADERNO,
  TIPO_NOTA,
  uuid4,
  type Cor,
  type Dependencias,
  type NotaNoCaderno,
  type Pasta,
} from './caderno.ts';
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
export {
  ALINHAMENTOS,
  docDeJson,
  docDeLinhas,
  docVazio,
  esquemaDasNotas,
  INICIO_MAX,
  linkSeguro,
  textoPlano,
  TIPOS_DE_LISTA,
  type AlinhamentoDaCelula,
  type JsonDoRico,
  type No,
  type TipoDeLista,
} from './rico/esquema.ts';
export { markdownParaRico, ricoParaMarkdown } from './rico/markdown.ts';
export { FORMATO_RICO, formatoDoY, gravarRico, lerRico } from './rico/nota.ts';
export { casa, PREVIA_MAX, previaDe, previaDoPlano, semAcento, TEXTO_MAX, TITULO_MAX, tituloDe, tituloDoPlano } from './texto.ts';
export { abrirTranca, cifrarNota, cifrarNotaRica, criarTranca, decifrarConteudo, decifrarNota, trocarSenhaDaTranca, type ConteudoTrancado } from './tranca.ts';
export {
  APP_NOTAS,
  BYTES_POR_ARQUIVO,
  ENTRADA_NOTAS,
  FORMATO_NOTAS,
  GRAVADO_POR_NOTAS,
  lerNotasDoEkfr,
  NOTAS_POR_ARQUIVO,
  notasParaEkfr,
  PASTAS_POR_ARQUIVO,
  TIPO_EKFR_NOTAS,
  type NotaNoArquivo,
  type NotasNoArquivo,
  type PastaNoArquivo,
} from './arquivo.ts';
