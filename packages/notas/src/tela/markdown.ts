// SPDX-License-Identifier: MPL-2.0

/**
 * O EDITOR EM MARKDOWN (N3, o botão Markdown; `docs/notas/PLANO.md` §11.3 e §11.7d): o CodeMirror 6 (MIT) com o Markdown
 * da nota, **sem esconder os símbolos** (como o editor de posts do Reddit): os títulos em negrito, os símbolos em tom suave,
 * tudo à vista. O que se escreve volta ao documento rico a cada pausa (600 ms), pelo `VinculoDoMarkdown` (`vinculo.ts`),
 * que também traz o que chega de outro aparelho ou de outra aba sem mexer no cursor nem apagar o que ainda não foi gravado.
 * Ctrl+B e Ctrl+I põem ou tiram `**` e `*` em volta da seleção; Ctrl+L, as caixinhas. Tab sai do texto (nada prende o
 * teclado aqui dentro).
 */
import type { T } from '@ekfrase/interface/tipos.ts';
import { defaultKeymap, history, historyKeymap } from '@codemirror/commands';
import { markdown, markdownLanguage } from '@codemirror/lang-markdown';
import { syntaxTree } from '@codemirror/language';
import { Annotation, EditorSelection, EditorState, Prec, Transaction, type Range } from '@codemirror/state';
import { Decoration, EditorView, ViewPlugin, keymap, placeholder, type DecorationSet, type ViewUpdate } from '@codemirror/view';
import { TEXTO_MAX } from '../texto.ts';
import { VinculoDoMarkdown, type FonteDoMarkdown } from './vinculo.ts';

/** As trocas que vêm de fora (a nota mudou em outro lugar): não contam como digitação. */
const deFora = Annotation.define<boolean>();

/** A pausa antes de gravar (ms). */
export const PAUSA_DO_MARKDOWN = 600;

// ---------- o que se vê (nada some) ----------

const SIMBOLOS = new Set(['EmphasisMark', 'HeaderMark', 'QuoteMark', 'StrikethroughMark', 'ListMark', 'TaskMarker', 'CodeMark', 'LinkMark', 'URL', 'TableDelimiter', 'HorizontalRule', 'Escape', 'CodeInfo']);
const simbolo = Decoration.mark({ class: 'nt-md-simbolo' });
const italico = Decoration.mark({ class: 'nt-md-italico' });
const negrito = Decoration.mark({ class: 'nt-md-negrito' });
const riscado = Decoration.mark({ class: 'nt-md-riscado' });
const codigo = Decoration.mark({ class: 'nt-md-codigo' });

function decorar(view: EditorView): DecorationSet {
  const { state } = view;
  const decos: Range<Decoration>[] = [];
  for (const { from, to } of view.visibleRanges) {
    syntaxTree(state).iterate({
      from,
      to,
      enter: (no) => {
        const nome = no.name;
        if (no.from === no.to) return;
        if (nome === 'Emphasis') decos.push(italico.range(no.from, no.to));
        else if (nome === 'StrongEmphasis') decos.push(negrito.range(no.from, no.to));
        else if (nome === 'Strikethrough') decos.push(riscado.range(no.from, no.to));
        else if (nome === 'InlineCode') decos.push(codigo.range(no.from, no.to));
        else if (SIMBOLOS.has(nome)) decos.push(simbolo.range(no.from, no.to));
        const titulo = /^(?:ATX|Setext)Heading(\d)$/.exec(nome);
        if (titulo) decos.push(Decoration.line({ class: `nt-md-titulo nt-md-titulo-${titulo[1]}` }).range(state.doc.lineAt(no.from).from));
        if (nome === 'Blockquote' || nome === 'FencedCode') {
          const classe = nome === 'Blockquote' ? 'nt-md-citacao' : 'nt-md-fixo';
          for (let n = state.doc.lineAt(no.from).number; n <= state.doc.lineAt(no.to).number; n++) decos.push(Decoration.line({ class: classe }).range(state.doc.line(n).from));
        }
      },
    });
  }
  return Decoration.set(decos, true);
}

const marcas = ViewPlugin.fromClass(
  class {
    decorations: DecorationSet;
    constructor(view: EditorView) {
      this.decorations = decorar(view);
    }
    update(u: ViewUpdate) {
      if (u.docChanged || u.viewportChanged || syntaxTree(u.startState) !== syntaxTree(u.state)) this.decorations = decorar(u.view);
    }
  },
  { decorations: (v) => v.decorations },
);

// ---------- os atalhos ----------

/** Põe ou tira a marca (`**`, `*`) em volta de cada seleção. */
function alternar(view: EditorView, marca: string): boolean {
  const { state } = view;
  if (state.readOnly) return false;
  const n = marca.length;
  view.dispatch(
    state.changeByRange((r) => {
      if (state.sliceDoc(r.from - n, r.from) === marca && state.sliceDoc(r.to, r.to + n) === marca) {
        return { changes: [{ from: r.from - n, to: r.from }, { from: r.to, to: r.to + n }], range: EditorSelection.range(r.from - n, r.to - n) };
      }
      return { changes: [{ from: r.from, insert: marca }, { from: r.to, insert: marca }], range: EditorSelection.range(r.from + n, r.to + n) };
    }),
    { userEvent: 'input' },
  );
  return true;
}

/** Faz das linhas da seleção uma lista de caixinhas (ou tira as caixinhas). */
function alternarCaixas(view: EditorView): boolean {
  const { state } = view;
  if (state.readOnly) return false;
  const de = state.doc.lineAt(state.selection.main.from).number;
  const ate = state.doc.lineAt(state.selection.main.to).number;
  const linhas = Array.from({ length: ate - de + 1 }, (_, i) => state.doc.line(de + i));
  const todas = linhas.every((l) => /^\s*[-*+] \[[ xX]\] /.test(l.text));
  const changes = linhas.map((l) => {
    if (todas) {
      const m = /^(\s*)[-*+] \[[ xX]\] /.exec(l.text)!;
      return { from: l.from + m[1]!.length, to: l.from + m[0].length };
    }
    const lista = /^(\s*)[-*+] (?!\[)/.exec(l.text);
    return lista ? { from: l.from + lista[0].length, insert: '[ ] ' } : { from: l.from, insert: '- [ ] ' };
  });
  view.dispatch({ changes, userEvent: 'input' });
  return true;
}

// ---------- montar ----------

export interface OpcoesDoEditorMarkdown {
  readonly pai: HTMLElement;
  readonly t: T;
  readonly fonte: FonteDoMarkdown;
  /** Avisa quando a nota muda por fora (devolve como parar de ouvir). Sem isto, só o que se escreve aqui. */
  readonly ouvir?: (aoMudar: () => void) => () => void;
  readonly somenteLeitura?: boolean;
  /** O texto mudou (`daqui`: esta pessoa, aqui; senão, chegou de fora). */
  readonly aoMudar?: (daqui: boolean) => void;
}

export interface EditorMarkdown {
  readonly view: EditorView;
  /** O Markdown que está no editor (como a pessoa escreveu). */
  texto(): string;
  /** O Markdown selecionado (vazio sem seleção). */
  selecionado(): string;
  /** Grava agora o que falta (o que chegou de fora entra antes). */
  gravar(): void;
  destruir(): void;
}

export function criarEditorMarkdown(o: OpcoesDoEditorMarkdown): EditorMarkdown {
  const vinculo = new VinculoDoMarkdown(o.fonte);
  const so = o.somenteLeitura === true;
  let pausa: ReturnType<typeof setTimeout> | null = null;
  let gravando = false;
  let vivo = true;

  /** O que chegou de fora entra no editor (sem voltar à nota e sem entrar no desfazer). */
  const trazer = () => {
    if (!vivo) return;
    const m = vinculo.chegou();
    if (m) view.dispatch({ changes: m, annotations: [deFora.of(true), Transaction.addToHistory.of(false)] });
  };

  const gravar = () => {
    if (pausa) clearTimeout(pausa);
    pausa = null;
    if (!vivo || so) return;
    trazer();
    gravando = true;
    try {
      vinculo.gravar(view.state.doc.toString());
    } catch {
      // grande demais, ou a nota fechou: fica pendente, e a próxima pausa tenta de novo
    } finally {
      gravando = false;
    }
  };

  const view = new EditorView({
    parent: o.pai,
    state: EditorState.create({
      doc: vinculo.inicial,
      selection: { anchor: vinculo.inicial.length },
      extensions: [
        Prec.high(
          keymap.of([
            { key: 'Mod-b', run: (v) => alternar(v, '**'), preventDefault: true },
            { key: 'Mod-i', run: (v) => alternar(v, '*'), preventDefault: true },
            { key: 'Mod-l', run: alternarCaixas, preventDefault: true },
          ]),
        ),
        history(),
        keymap.of([...historyKeymap, ...defaultKeymap]),
        markdown({ base: markdownLanguage }),
        EditorView.lineWrapping,
        EditorState.readOnly.of(so),
        EditorView.editable.of(!so),
        // a nota não passa de 1 milhão de caracteres (`TEXTO_MAX`)
        EditorState.transactionFilter.of((tr) => (tr.docChanged && !tr.annotation(deFora) && tr.newDoc.length > TEXTO_MAX && tr.newDoc.length > tr.startState.doc.length ? [] : tr)),
        marcas,
        placeholder(o.t('notas.editor.dica')),
        EditorView.editorAttributes.of({ class: 'nt-md' }),
        EditorView.contentAttributes.of({
          'aria-label': o.t('notas.editor.rotulo-markdown'),
          'aria-multiline': 'true',
          'aria-readonly': String(so),
          'data-teste': 'nota-markdown',
          spellcheck: 'true',
          autocapitalize: 'sentences',
        }),
        EditorView.updateListener.of((u) => {
          if (!u.docChanged) return;
          let daqui = false;
          for (const tr of u.transactions) {
            if (!tr.docChanged || tr.annotation(deFora)) continue;
            vinculo.local(tr.changes);
            daqui = true;
          }
          if (daqui && !so) {
            if (pausa) clearTimeout(pausa);
            pausa = setTimeout(gravar, PAUSA_DO_MARKDOWN);
          }
          o.aoMudar?.(daqui);
        }),
      ],
    }),
  });

  // o que chega de fora: no próximo quadro (várias mudanças seguidas viram uma leitura só)
  let quadro = 0;
  const parar = o.ouvir?.(() => {
    if (gravando || quadro || !vivo) return;
    quadro = requestAnimationFrame(() => {
      quadro = 0;
      trazer();
    });
  });

  // a aba saiu de vista (fechar, trocar de app no celular): grava já, sem esperar a pausa
  const aoSumir = (e: Event) => {
    if (pausa && (e.type === 'pagehide' || document.visibilityState === 'hidden')) gravar();
  };
  document.addEventListener('visibilitychange', aoSumir);
  window.addEventListener('pagehide', aoSumir);

  return {
    view,
    texto: () => view.state.doc.toString(),
    selecionado: () => {
      const { from, to } = view.state.selection.main;
      return view.state.sliceDoc(from, to);
    },
    gravar,
    destruir() {
      gravar();
      vivo = false;
      document.removeEventListener('visibilitychange', aoSumir);
      window.removeEventListener('pagehide', aoSumir);
      parar?.();
      if (quadro) cancelAnimationFrame(quadro);
      view.destroy();
    },
  };
}
