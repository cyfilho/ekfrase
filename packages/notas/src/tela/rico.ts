// SPDX-License-Identifier: MPL-2.0

/**
 * O EDITOR RICO DA NOTA (N2; `docs/notas/PLANO.md` §11.2 e §11.3, DEC-P091). Desde a W1 (18/12/2026; `docs/writer/PLANO.md`
 * §16.2) o editor é o do pacote comum `@ekfrase/rico/tela` (o `criarEditorRico` configurável, que nasceu aqui); este
 * arquivo guarda só as escolhas do Notas, as mesmas de antes (nada muda para quem usa):
 *
 * - **o modo** pelo documento e pelo caderno (`modoDe`: `y`, `markdown`, `leitura` ou `trancada`);
 * - **os atalhos** (§11.3): Ctrl+B, Ctrl+I, Ctrl+U, Ctrl+Shift+X, Ctrl+Alt+1 a 3, Ctrl+Alt+0, Ctrl+Alt+M, Ctrl+Shift+7/8/9,
 *   Ctrl+L, Ctrl+Enter (marca a caixinha), Ctrl+] e Ctrl+[; Tab e Shift+Tab na tabela e na lista (fora delas, saem do
 *   texto); Enter na tabela, no bloco fixo e no item; Backspace logo depois de uma regra desfaz a troca;
 * - **o jeito do Markdown ao digitar** (`regrasDoMarkdown`), a tabela (`prosemirror-tables`), o cursor entre blocos, a dica
 *   da nota vazia, a caixinha e a tabela (as classes `nt-`), o limite de `TEXTO_MAX` e os textos `notas.*`;
 * - **ler e gravar** pelo caderno (`ricoDe` e `mudarTexto`).
 */
import type { T } from '@ekfrase/interface/tipos.ts';
import type { No } from '@ekfrase/rico';
import {
  avancar,
  caixas,
  criarEditorRico as criarEditorComum,
  dica,
  enterNaTabela,
  enterNoItem,
  estilo,
  lista,
  marca,
  marcarCaixa,
  modoDe,
  recuar,
  recuarDeDentro,
  regrasDoMarkdown,
  sairDoFixo,
  vistaDaCaixa,
  vistaDaTabela,
  type EditorRico as EditorComum,
} from '@ekfrase/rico/tela';
import type { Documento } from '@ekfrase/sincronia';
import { chainCommands, exitCode } from 'prosemirror-commands';
import { gapCursor } from 'prosemirror-gapcursor';
import { undoInputRule } from 'prosemirror-inputrules';
import { goToNextCell, tableEditing } from 'prosemirror-tables';
import { mudarTexto, ricoDe } from '../caderno.ts';
import { TEXTO_MAX } from '../texto.ts';

export {
  alinhamentoDe,
  alinhar,
  avancar,
  caixas,
  estadoDe,
  estilo,
  ESTILOS,
  inserirTabela,
  lista,
  marca,
  MARCAS,
  marcarCaixa,
  markdownDoTrecho,
  modoDe,
  recuar,
  tabela,
  type EstadoDaSelecao,
  type Estilo,
  type Marca,
  type ModoDoEditor,
} from '@ekfrase/rico/tela';

export interface OpcoesDoEditorRico {
  readonly pai: HTMLElement;
  readonly t: T;
  /** A nota no núcleo. Sem isto, a trancada: começa em `inicial`. */
  readonly doc?: Documento;
  /** O caderno diz que a nota é rica (o conteúdo pode ainda não ter chegado ao documento). */
  readonly rica?: boolean;
  /** O documento da trancada (decifrado). */
  readonly inicial?: No;
  readonly somenteLeitura?: boolean;
  /** O documento mudou (`daqui`: esta pessoa, aqui; senão, chegou de fora). */
  readonly aoMudar?: (daqui: boolean) => void;
  /** A seleção ou o documento mudaram (o painel Aa se redesenha). */
  readonly aoEstado?: () => void;
}

export interface EditorRico extends EditorComum {
  /** O editor só lê porque a nota tem algo de uma versão mais nova do Notas? */
  readonly maisNova: boolean;
}

export function criarEditorRico(o: OpcoesDoEditorRico): EditorRico {
  const { modo, maisNova } = modoDe(o);
  const editor = criarEditorComum({
    pai: o.pai,
    modo,
    ...(o.doc ? { doc: o.doc } : {}),
    ...(o.inicial ? { inicial: o.inicial } : {}),
    ...(o.somenteLeitura !== undefined ? { somenteLeitura: o.somenteLeitura } : {}),
    ler: ricoDe,
    gravarMarkdown: mudarTexto,
    limite: TEXTO_MAX,
    atalhos: ({ desfazer, refazer }) => ({
      'Mod-z': desfazer,
      'Mod-y': refazer,
      'Mod-Shift-z': refazer,
      'Mod-b': marca('negrito'),
      'Mod-i': marca('italico'),
      'Mod-u': marca('sublinhado'),
      'Mod-Shift-x': marca('riscado'),
      'Mod-Alt-1': estilo('titulo1'),
      'Mod-Alt-2': estilo('titulo2'),
      'Mod-Alt-3': estilo('titulo3'),
      'Mod-Alt-0': estilo('corpo'),
      'Mod-Alt-m': estilo('fixo'),
      'Mod-Shift-7': lista('numerada'),
      'Mod-Shift-8': lista('marcadores'),
      'Mod-Shift-9': lista('tracos'),
      'Mod-l': caixas,
      'Mod-Enter': chainCommands(exitCode, marcarCaixa),
      'Mod-]': avancar,
      'Mod-[': recuar,
      Tab: chainCommands(goToNextCell(1), avancar),
      'Shift-Tab': chainCommands(goToNextCell(-1), recuarDeDentro),
      Enter: chainCommands(enterNaTabela, sairDoFixo, enterNoItem),
      Backspace: undoInputRule,
    }),
    regras: regrasDoMarkdown(),
    plugins: [tableEditing({ allowTableNodeSelection: false }), gapCursor(), dica(o.t('notas.editor.dica'), 'nt-vazio')],
    vistas: { caixa: vistaDaCaixa(o.t('notas.editor.caixa'), 'nt-'), tabela: vistaDaTabela(o.t('notas.tabela.rotulo'), 'nt-') },
    atributos: {
      class: 'nt-rico',
      role: 'textbox',
      'aria-multiline': 'true',
      'aria-label': o.t('notas.editor.rotulo'),
      'data-teste': 'nota-editor',
      spellcheck: 'true',
      autocapitalize: 'sentences',
    },
    ...(o.aoMudar ? { aoMudar: o.aoMudar } : {}),
    ...(o.aoEstado ? { aoEstado: o.aoEstado } : {}),
  });
  return { ...editor, maisNova };
}
