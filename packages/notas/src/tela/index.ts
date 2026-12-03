// SPDX-License-Identifier: MPL-2.0

/**
 * As telas do Notas (`@ekfrase/notas/tela`, X7-2): o app `ekfrase.com/notas/` usa; desde a X7-3, o Writer; na X7-4, a janela
 * do castelo. Separadas do núcleo (`@ekfrase/notas`) para o núcleo não puxar o Preact nem o CodeMirror.
 */
import './notas.css';

export { TelaDasNotas, esperarAsNotas, type AcoesDaNota, type PedidoDeIdeia, type PropsDasNotas, type Vista } from './Notas.tsx';
export { FormDaSenha, JanelaDaSenha, type ModoDaSenha } from './Tranca.tsx';
export { alternar, alternarCaixas, alternarTitulo, criarEditor, inserirTabela, type EditorDaNota, type OpcoesDoEditor } from './editor.ts';
export { baixar, importarArquivos, type Importados } from './arquivos.ts';
export { IconeLampada, IconeNotaNova } from './icones.tsx';
export { caixaEm, deltaParaMudancas, horaCurta, nomeDeArquivo, paraIdeia } from './puro.ts';
