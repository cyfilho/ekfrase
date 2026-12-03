// SPDX-License-Identifier: MPL-2.0

export {
  CORES,
  DIAS_NA_LIXEIRA,
  ErroDasNotas,
  mudarTexto,
  NotasNoNucleo,
  textoDe,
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
export { casa, PREVIA_MAX, previaDe, semAcento, TEXTO_MAX, TITULO_MAX, tituloDe } from './texto.ts';
export { abrirTranca, cifrarNota, criarTranca, decifrarNota, trocarSenhaDaTranca } from './tranca.ts';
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
