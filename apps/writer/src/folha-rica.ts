// SPDX-License-Identifier: MPL-2.0

/**
 * A FOLHA RICA (W3, `docs/writer/PLANO.md` §16.4): a folha da cena rica (formato 2) com o editor rico comum
 * (`criarEditorRico` de `@ekfrase/rico/tela`, o mesmo do Notas), com as peças da folha:
 *
 * - **o travessão** (`--` vira `—`; Backspace logo depois desfaz) e **a quebra de cena** (Enter numa linha só com `***`,
 *   `---` ou `___`, ou o Aa): a `regua`, que aparece centrada como no manuscrito;
 * - **as regras do Markdown ao digitar** sem título, bloco fixo, caixinha nem código (resposta 2 do Alcy: tudo é Corpo); a
 *   linha que começa com `- ` vira lista (resposta 1: o diálogo é o travessão);
 * - **os atalhos do Writer:** Ctrl+E itálico (o Ctrl+I é a ideia rápida), Ctrl+Enter cena nova, Tab sai do texto (dentro de
 *   uma lista, avança o item); Ctrl+B, Ctrl+U, Ctrl+Shift+X, Ctrl+Alt+0 (Corpo), Ctrl+Shift+7/8/9 (as listas), Ctrl+] e
 *   Ctrl+[ como no Notas. Sem Ctrl+Alt+1 a 3 (não há títulos na folha);
 * - **os modos máquina de escrever e foco** (`modosDaFolha`): a linha do cursor no meio da tela e o bloco atual em destaque;
 * - **o desfazer** do `y-prosemirror` (só o que esta pessoa fez).
 *
 * A folha a dois (W4): **o só leitura navegável pelo teclado** (o comentador, o leitor, quem saiu: o modo `leitura` com
 * `navegavel`, em que há cursor, Shift+Setas seleciona e nada que a pessoa faça muda o texto), **os cursores dos coautores**
 * e **os destaques dos comentários e das sugestões** (`folha-rica-junto.ts`), e a seleção para comentar e sugerir
 * (`selecao()`: as posições do ProseMirror e o trecho visível, as que o `ancorarTrecho` do núcleo recebe na cena rica).
 * Este arquivo só é carregado quando a cena é rica (o `Escrever.tsx` o importa sob demanda), para a folha de antes não levar
 * o ProseMirror.
 */
import { lerRico, ricoParaMarkdown, textoEntre, textoPlano, type No } from '@ekfrase/rico';
import {
  alternarCitacao,
  avancar,
  corpo,
  criarEditorRico,
  dica,
  enterNoItem,
  estadoDe,
  inserirRegua,
  lista,
  marca,
  modoDe,
  naCitacao,
  recuar,
  recuarDeDentro,
  regrasDoMarkdown,
  reguaAoEnter,
  type EditorRico,
  type EstadoDaSelecao,
} from '@ekfrase/rico/tela';
import type { Documento } from '@ekfrase/sincronia';
import { contarPalavras, MAX_TEXTO_CENA } from '@ekfrase/writer-nucleo';
import { mudarTexto } from '@ekfrase/writer-nucleo/nucleo';
import { chainCommands } from 'prosemirror-commands';
import { gapCursor } from 'prosemirror-gapcursor';
import { InputRule, undoInputRule } from 'prosemirror-inputrules';
import { Plugin, PluginKey, TextSelection, type Command, type EditorState } from 'prosemirror-state';
import { Decoration, DecorationSet, type EditorView } from 'prosemirror-view';
import type { DestaqueDeComentario, PresencaDaFolha } from './editor.ts';
import { cursoresNaFolhaRica, destaquesNaFolhaRica } from './folha-rica-junto.ts';

/** O que o painel Aa, o menu de seleção e a paleta pedem à folha (pelo nome: quem pede não carrega o ProseMirror). */
export type AcaoDaFolha = 'corpo' | 'citacao' | 'quebra' | 'negrito' | 'italico' | 'sublinhado' | 'riscado' | 'marcadores' | 'tracos' | 'numerada' | 'recuar' | 'avancar';

const ACOES: Readonly<Record<AcaoDaFolha, Command>> = {
  corpo,
  citacao: alternarCitacao,
  quebra: inserirRegua,
  negrito: marca('negrito'),
  italico: marca('italico'),
  sublinhado: marca('sublinhado'),
  riscado: marca('riscado'),
  marcadores: lista('marcadores'),
  tracos: lista('tracos'),
  numerada: lista('numerada'),
  recuar,
  avancar,
};

/** O que a seleção tem, para o painel Aa e o menu (o `EstadoDaSelecao` comum e a citação). */
export type EstadoDaFolha = EstadoDaSelecao & { readonly citacao: boolean };

/** `--` vira travessão na hora (no bloco de código, que só vem de fora, não: o `inputRules` não roda lá). */
const travessao = new InputRule(/--$/, '—');

// ---------- os modos máquina de escrever e foco ----------

interface Modos {
  readonly maquina: boolean;
  readonly foco: boolean;
}

const chaveDosModos = new PluginKey<Modos>('folha-modos');

/** O bloco de texto do cursor, para o modo foco (a régua e as células não acendem nada). */
function blocoAtual(state: EditorState): Decoration | null {
  const { $head } = state.selection;
  if (!$head.parent.isTextblock || $head.depth < 1) return null;
  return Decoration.node($head.before(), $head.after(), { class: 'fl-atual' });
}

/** Centra a linha do cursor na área que rola (o modo máquina de escrever). */
function centrar(view: EditorView, rolagem: HTMLElement): void {
  if (!view.hasFocus()) return;
  let c: { top: number; bottom: number };
  try {
    c = view.coordsAtPos(view.state.selection.head);
  } catch {
    return;
  }
  const caixa = rolagem.getBoundingClientRect();
  const meio = caixa.top + rolagem.clientHeight / 2;
  const delta = (c.top + c.bottom) / 2 - meio;
  if (Math.abs(delta) > 2) rolagem.scrollTop += delta;
}

/**
 * O Esc é da página (mostrar e esconder o topo, `atalho: 'Escape'` no `Escrever.tsx`). O ProseMirror marca todo Esc como
 * tratado (`preventDefault`), e o despachante do `App.tsx` pula tecla tratada: este plugin tira o Esc do ProseMirror (fora
 * de uma composição do teclado, em que o Esc é do IME).
 */
const escDaPagina = new Plugin({
  props: {
    handleDOMEvents: {
      keydown: (_v, e) => e.key === 'Escape' && !e.isComposing,
    },
  },
});

function modosDaFolha(inicial: Modos, rolagem: HTMLElement): Plugin<Modos> {
  return new Plugin<Modos>({
    key: chaveDosModos,
    state: {
      init: () => inicial,
      apply: (tr, v) => (tr.getMeta(chaveDosModos) as Modos | undefined) ?? v,
    },
    props: {
      attributes: (state): Record<string, string> => {
        const m = chaveDosModos.getState(state);
        const classes = [m?.maquina ? 'modo-maquina' : '', m?.foco ? 'modo-foco' : ''].filter(Boolean).join(' ');
        return classes ? { class: classes } : {};
      },
      decorations: (state) => {
        if (!chaveDosModos.getState(state)?.foco) return null;
        const d = blocoAtual(state);
        return d ? DecorationSet.create(state.doc, [d]) : null;
      },
    },
    view: () => {
      let quadro = 0;
      return {
        update(view, antes) {
          const m = chaveDosModos.getState(view.state);
          if (!m?.maquina) return;
          const mudou = !view.state.doc.eq(antes.doc) || !view.state.selection.eq(antes.selection) || chaveDosModos.getState(antes)?.maquina !== true;
          if (!mudou || quadro) return;
          // depois de o ProseMirror pôr o cursor à vista (o scrollIntoView dele): então centra
          quadro = requestAnimationFrame(() => {
            quadro = 0;
            centrar(view, rolagem);
          });
        },
        destroy() {
          if (quadro) cancelAnimationFrame(quadro);
        },
      };
    },
  });
}

// ---------- montar ----------

export interface OpcoesDaFolhaRica {
  /** Onde o editor mora; é também a área que rola (o `main.folha`). */
  readonly pai: HTMLElement;
  readonly doc: Documento;
  readonly somenteLeitura: boolean;
  readonly maquina: boolean;
  readonly foco: boolean;
  readonly rotulo: string;
  readonly dica: string;
  /** A pessoa escreveu aqui (o documento ProseMirror de agora: o Markdown sai dele só quando precisa). */
  readonly aoMudar: (doc: No) => void;
  /** O texto mudou por fora (a nuvem, outra aba): só as palavras na tela. */
  readonly aoChegar: (doc: No) => void;
  /** A seleção ou o documento mudaram (o menu de seleção, o painel Aa). */
  readonly aoEstado: () => void;
  /** O texto perdeu o foco (grava o que falta). */
  readonly aoSair: () => void;
  readonly aoIdeia: () => void;
  readonly aoNovaCena: () => void;
  /** W4: os cursores de quem está na cena (a história compartilhada). */
  readonly presenca?: PresencaDaFolha;
  /** W4: mostrar os cursores dos outros (a escolha da pessoa, `prefs.cursores`). */
  readonly cursores: boolean;
  /** W4: abrir o fio ao clicar num trecho destacado. */
  readonly aoAbrirComentario?: (id: string) => void;
}

/** A seleção para comentar ou sugerir: as posições do ProseMirror (as do `ancorarTrecho` na cena rica) e o texto visível. */
export interface SelecaoDaFolha {
  readonly de: number;
  readonly ate: number;
  readonly trecho: string;
  readonly vazia: boolean;
}

export interface FolhaRica {
  readonly view: EditorView;
  /** Só lê (quem não escreve, ou a cena tem algo de uma versão mais nova)? */
  readonly soLeitura: boolean;
  modos(m: Modos): void;
  /** Faz uma ação (o Aa, o menu de seleção, a paleta) e volta o foco ao texto. */
  fazer(a: AcaoDaFolha): boolean;
  /** O que a seleção tem (o painel Aa e o menu). */
  estado(): EstadoDaFolha;
  /** Seleciona um trecho (as posições do ProseMirror) e centra na tela. */
  irPara(de: number, ate: number): void;
  /** W4: a seleção de agora (comentar, sugerir). */
  selecao(): SelecaoDaFolha;
  /** W4: os destaques dos fios abertos (vazio para o leitor). */
  destaques(lista: readonly DestaqueDeComentario[], ativo: string | null): void;
  /** W4: mostrar ou não os cursores dos outros. */
  cursores(ligado: boolean): void;
  /**
   * W4: o papel mudou. Quem escrevia e passa a só ler fica no mesmo editor (o só leitura navegável liga ali); `false` quando
   * precisa montar de novo (voltar a escrever numa folha que abriu só lendo, sem o `y-prosemirror`).
   */
  somenteLeitura(sim: boolean): boolean;
  destruir(): void;
}

/** O Markdown de um documento da folha (o rascunho de emergência e o "em que se baseou"). */
export const markdownDe = (doc: No): string => ricoParaMarkdown(doc);

/** As palavras do texto visível (como o núcleo conta na cena rica, W1). */
export const palavrasDe = (doc: No): number => contarPalavras(textoPlano(doc));

/** O maior documento da folha: o do `.md` com folga, porque o texto rico pesa um pouco mais (§16.6). */
const LIMITE = Math.floor(MAX_TEXTO_CENA * 0.85);

export function criarFolhaRica(o: OpcoesDaFolhaRica): FolhaRica {
  const { modo } = modoDe({ doc: o.doc, rica: true, somenteLeitura: o.somenteLeitura });
  const cursores = o.presenca ? cursoresNaFolhaRica(o.doc, o.presenca, o.cursores) : null;
  const destaques = destaquesNaFolhaRica(o.doc, o.aoAbrirComentario);
  const novaCena: Command = () => {
    if (editor.modo !== 'y') return false;
    o.aoNovaCena();
    return true;
  };
  const editor: EditorRico = criarEditorRico({
    pai: o.pai,
    modo,
    doc: o.doc,
    ler: (d) => lerRico(d.y),
    gravarMarkdown: (d, texto) => mudarTexto(d, texto),
    limite: LIMITE,
    // o comentador e o leitor andam pelo texto e selecionam com o teclado (W4)
    navegavel: true,
    atalhos: ({ desfazer, refazer }) => ({
      'Mod-z': desfazer,
      'Mod-y': refazer,
      'Mod-Shift-z': refazer,
      'Mod-b': marca('negrito'),
      'Mod-e': marca('italico'),
      'Mod-u': marca('sublinhado'),
      'Mod-Shift-x': marca('riscado'),
      'Mod-i': () => (o.aoIdeia(), true),
      'Mod-Alt-0': corpo,
      'Mod-Shift-7': lista('numerada'),
      'Mod-Shift-8': lista('marcadores'),
      'Mod-Shift-9': lista('tracos'),
      'Mod-]': avancar,
      'Mod-[': recuar,
      'Mod-Enter': novaCena,
      // fora da lista, o Tab não é pego: o navegador leva o foco adiante (nada prende o teclado no texto)
      Tab: avancar,
      'Shift-Tab': recuarDeDentro,
      Enter: chainCommands(reguaAoEnter, enterNoItem),
      Backspace: undoInputRule,
    }),
    regras: [travessao, ...regrasDoMarkdown({ titulos: false, fixo: false, caixas: false, codigo: false })],
    plugins: [escDaPagina, gapCursor(), dica(o.dica, 'fl-vazio'), modosDaFolha({ maquina: o.maquina, foco: o.foco }, o.pai), destaques.plugin, ...(cursores ? [cursores.plugin] : [])],
    atributos: {
      class: 'fl-rico',
      role: 'textbox',
      'aria-multiline': 'true',
      'aria-label': o.rotulo,
      'data-teste': 'editor',
      spellcheck: 'true',
      autocapitalize: 'sentences',
    },
    aoMudar: (daqui) => (daqui ? o.aoMudar(editor.view.state.doc) : o.aoChegar(editor.view.state.doc)),
    aoEstado: () => o.aoEstado(),
  });
  const view = editor.view;
  const sair = () => {
    o.aoSair();
    o.aoEstado();
  };
  view.dom.addEventListener('blur', sair);
  const soLeitura = editor.modo === 'leitura';

  return {
    view,
    soLeitura,
    modos(m) {
      view.dispatch(view.state.tr.setMeta(chaveDosModos, m).setMeta('addToHistory', false));
    },
    fazer: (a) => editor.rodar(ACOES[a]),
    estado: () => ({ ...estadoDe(view.state), citacao: naCitacao(view.state) }),
    irPara(de, ate) {
      const limite = view.state.doc.content.size;
      const a = Math.max(0, Math.min(limite, de));
      const b = Math.max(a, Math.min(limite, ate));
      try {
        view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, a, b)).scrollIntoView());
      } catch {
        return;
      }
      view.focus();
      requestAnimationFrame(() => centrar(view, o.pai));
    },
    selecao() {
      const { from, to, empty } = view.state.selection;
      return { de: from, ate: to, trecho: textoEntre(view.state.doc, from, to), vazia: empty };
    },
    destaques: (lista, ativo) => destaques.mostrar(view, lista, ativo),
    cursores: (ligado) => cursores?.ligar(view, ligado),
    somenteLeitura: (sim) => editor.somenteLeitura(sim),
    destruir() {
      view.dom.removeEventListener('blur', sair);
      editor.destruir();
    },
  };
}
