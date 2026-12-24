// SPDX-License-Identifier: MPL-2.0

/**
 * As telas do Notas (`@ekfrase/notas/tela`, X7-2): o app `ekfrase.com/notas/` usa; desde a X7-3, o Writer; na X7-4, a janela
 * do castelo. Separadas do núcleo (`@ekfrase/notas`) para o núcleo não puxar o Preact nem a tela do ProseMirror (N2).
 */
import './notas.css';

export { TelaDasNotas, esperarAsNotas, type AcoesDaNota, type PedidoDeIdeia, type PropsDasNotas } from './Notas.tsx';
export { FormDaSenha, JanelaDaSenha, type ModoDaSenha } from './Tranca.tsx';
export {
  avancar,
  caixas,
  criarEditorRico,
  estadoDe,
  estilo,
  inserirTabela,
  lista,
  marca,
  marcarCaixa,
  markdownDoTrecho,
  recuar,
  type EditorRico,
  type EstadoDaSelecao,
  type Estilo,
  type ModoDoEditor,
  type OpcoesDoEditorRico,
} from './rico.ts';
export { baixar, importarArquivos, type Importados } from './arquivos.ts';
export { IconeLampada, IconeNotaNova } from './icones.tsx';
export { caminhoDaVista, deltaParaMudancas, horaCurta, nomeDeArquivo, paraIdeia, vistaDoCaminho, type Vista } from './puro.ts';
