// SPDX-License-Identifier: MPL-2.0

/**
 * O Writer no núcleo (X8; `docs/writer/PLANO.md` §14): `@ekfrase/writer-nucleo/nucleo`. Fica numa entrada à parte para o
 * processo principal da casca (que importa `@ekfrase/writer-nucleo`) não levar o Yjs junto.
 */
export { EscritaNoNucleo, ErroDoNucleo, idDeDocumento, type CodigoDoNucleo, type DependenciasDoWriter, type DiagnosticoDoNucleo, type Lido, type ResultadoDeAplicar } from './escrita-nucleo.ts';
export {
  camposDoItem,
  entidadeDoItem,
  HLC_ZERO,
  marcaDoTexto,
  mudarTexto,
  textoDe,
  TIPO_CENA,
  TIPO_ESTANTE,
  TIPO_HISTORIA,
  TIPO_IDEIAS_SOLTAS,
  versoesDoItem,
} from './itens.ts';
export { lerNucleo, type FonteDoLeitor, type LeituraDaEscrita } from './leitor.ts';
export { levarMetaEDias, LocalNaMemoria, type LocalDoAparelho } from './local.ts';
export {
  conferir,
  conferirParaLimpar,
  ESPERAS_POR_TRAS,
  levarParaAConta,
  migrar,
  passosDoV1,
  porCima,
  proximaEsperaPorTras,
  type Arbitro,
  type Comeco,
  type EstadoNaPonte,
  type MotivoSemRede,
  type OpcoesDaMigracao,
  type PassosV1,
  type ResultadoDaMigracao,
  type ResultadoDoPorCima,
} from './migracao.ts';
