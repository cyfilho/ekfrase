// SPDX-License-Identifier: MPL-2.0

/**
 * O EDITOR da folha de escrever: CodeMirror 6 (MIT, DEC-P062) com Markdown leve.
 * - Os símbolos (`*`, `**`, `#`, `>`) somem fora das linhas onde está o cursor: o texto aparece
 *   formatado, como num editor comum, e o Markdown continua lá.
 * - `--` vira travessão (—) na hora.
 * - Modo máquina de escrever: a linha atual fica no meio da tela.
 * - Modo foco: o parágrafo atual em destaque, o resto apagado.
 * - Ctrl+B negrito, Ctrl+E itálico (o Ctrl+I é a ideia rápida, PLANO §2.1), Ctrl+Enter nova cena.
 * - Tab sai do texto (não vira tabulação): nada prende o teclado aqui dentro.
 * - X9-3 (§15.3): `cursoresRemotos` próprio sobre `doc.presenca` (R2e B4: classes `--cursor-0..5` sem cor em `style`,
 *   nome da lista assinada, etiqueta que aparece ao mover/tocar/focar sem depender de `:hover`) e modo só leitura via
 *   `EditorState.readOnly.of(true)` + `aria-readonly="true"` (sem `editable: false`, 100% navegável por teclado).
 */
import { defaultKeymap, history, historyKeymap } from '@codemirror/commands';
import { markdown } from '@codemirror/lang-markdown';
import { syntaxTree } from '@codemirror/language';
import { Annotation, Compartment, EditorSelection, EditorState, Prec, StateEffect, type Range } from '@codemirror/state';
import { Decoration, EditorView, ViewPlugin, WidgetType, keymap, placeholder, type DecorationSet, type ViewUpdate } from '@codemirror/view';
import { Y } from '@ekfrase/sincronia';
import { resolverAncora } from '@ekfrase/writer-nucleo/nucleo';
import { yCollab, ySyncAnnotation, yUndoManagerKeymap } from 'y-codemirror.next';

/** Marca as trocas que vêm de fora (a nuvem): essas não voltam como "a pessoa digitou". */
const deFora = Annotation.define<boolean>();

// ---------- os símbolos que somem ----------

const esconder = Decoration.replace({});
const italico = Decoration.mark({ class: 'cm-italico' });
const negrito = Decoration.mark({ class: 'cm-negrito' });

function linhasDoCursor(view: EditorView): Set<number> {
  const linhas = new Set<number>();
  if (!view.hasFocus) return linhas;
  const { doc, selection } = view.state;
  for (const r of selection.ranges) {
    for (let n = doc.lineAt(r.from).number; n <= doc.lineAt(r.to).number; n++) linhas.add(n);
  }
  return linhas;
}

function decorar(view: EditorView): DecorationSet {
  const { state } = view;
  const ativas = linhasDoCursor(view);
  const decos: Range<Decoration>[] = [];
  for (const { from, to } of view.visibleRanges) {
    syntaxTree(state).iterate({
      from,
      to,
      enter: (no) => {
        const nome = no.name;
        if (nome === 'Emphasis') decos.push(italico.range(no.from, no.to));
        else if (nome === 'StrongEmphasis') decos.push(negrito.range(no.from, no.to));
        const titulo = /^ATXHeading(\d)$/.exec(nome);
        if (titulo) decos.push(Decoration.line({ class: `cm-titulo cm-titulo-${titulo[1]}` }).range(state.doc.lineAt(no.from).from));
        if (nome === 'Blockquote') {
          for (let n = state.doc.lineAt(no.from).number; n <= state.doc.lineAt(no.to).number; n++) decos.push(Decoration.line({ class: 'cm-citacao' }).range(state.doc.line(n).from));
        }
        if (nome === 'EmphasisMark' || nome === 'HeaderMark' || nome === 'QuoteMark') {
          if (ativas.has(state.doc.lineAt(no.from).number)) return;
          let fim = no.to;
          // "# Título" e "> citação": o espaço depois do símbolo some junto
          if (nome !== 'EmphasisMark' && state.doc.sliceString(fim, fim + 1) === ' ') fim += 1;
          if (fim > no.from) decos.push(esconder.range(no.from, fim));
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
      if (u.docChanged || u.selectionSet || u.viewportChanged || u.focusChanged || syntaxTree(u.startState) !== syntaxTree(u.state)) this.decorations = decorar(u.view);
    }
  },
  { decorations: (v) => v.decorations },
);

// ---------- o modo foco: o parágrafo atual ----------

const atual = Decoration.line({ class: 'cm-paragrafo-atual' });

function paragrafo(view: EditorView): DecorationSet {
  const { doc, selection } = view.state;
  const linha = doc.lineAt(selection.main.head);
  let a = linha.number;
  let b = linha.number;
  if (linha.text.trim() !== '') {
    while (a > 1 && doc.line(a - 1).text.trim() !== '') a -= 1;
    while (b < doc.lines && doc.line(b + 1).text.trim() !== '') b += 1;
  }
  const decos: Range<Decoration>[] = [];
  for (let n = a; n <= b; n++) decos.push(atual.range(doc.line(n).from));
  return Decoration.set(decos);
}

const destaqueDoParagrafo = ViewPlugin.fromClass(
  class {
    decorations: DecorationSet;
    constructor(view: EditorView) {
      this.decorations = paragrafo(view);
    }
    update(u: ViewUpdate) {
      if (u.docChanged || u.selectionSet) this.decorations = paragrafo(u.view);
    }
  },
  { decorations: (v) => v.decorations },
);

const modoFoco = [destaqueDoParagrafo, EditorView.editorAttributes.of({ class: 'modo-foco' })];

// ---------- o modo máquina de escrever ----------

const modoMaquina = [
  EditorView.editorAttributes.of({ class: 'modo-maquina' }),
  EditorState.transactionExtender.of((tr) => (tr.docChanged || tr.selection ? { effects: EditorView.scrollIntoView(tr.newSelection.main.head, { y: 'center' }) } : null)),
];

// ---------- o modo só leitura acessível por teclado (sem editable: false) ----------

const modoSomenteLeitura = [EditorState.readOnly.of(true), EditorView.contentAttributes.of({ 'aria-readonly': 'true' })];

// ---------- o travessão e a formatação ----------

const travessao = EditorView.inputHandler.of((view, from, to, texto) => {
  if (view.state.readOnly) return false;
  if (texto !== '-' || from < 1 || view.state.sliceDoc(from - 1, from) !== '-') return false;
  view.dispatch({ changes: { from: from - 1, to, insert: '—' }, selection: { anchor: from }, userEvent: 'input.type' });
  return true;
});

/** Põe ou tira a marca (`**`, `*`) em volta de cada seleção. */
export function alternar(view: EditorView, marca: string): boolean {
  if (view.state.readOnly) return false;
  const { state } = view;
  const n = marca.length;
  view.dispatch(
    state.changeByRange((r) => {
      if (state.sliceDoc(r.from - n, r.from) === marca && state.sliceDoc(r.to, r.to + n) === marca) {
        return {
          changes: [
            { from: r.from - n, to: r.from },
            { from: r.to, to: r.to + n },
          ],
          range: EditorSelection.range(r.from - n, r.to - n),
        };
      }
      return {
        changes: [
          { from: r.from, insert: marca },
          { from: r.to, insert: marca },
        ],
        range: EditorSelection.range(r.from + n, r.to + n),
      };
    }),
    { userEvent: 'input' },
  );
  view.focus();
  return true;
}

/** Faz da linha do cursor um título (ou tira o título). */
export function alternarTitulo(view: EditorView): boolean {
  if (view.state.readOnly) return false;
  const { state } = view;
  const linha = state.doc.lineAt(state.selection.main.head);
  const m = /^#{1,6} /.exec(linha.text);
  view.dispatch({ changes: m ? { from: linha.from, to: linha.from + m[0].length } : { from: linha.from, insert: '# ' }, userEvent: 'input' });
  view.focus();
  return true;
}

// ---------- os cursores remotos seguros (R2e B4) ----------

export interface CursorRemoto {
  readonly id: string;
  readonly nome: string;
  readonly corIndice: number;
  /** Em que folha o cursor está: 1, a de antes (o `Y.Text`); 2, a rica (W4: o `Y.XmlFragment` `rico`). */
  readonly formato: 1 | 2;
  readonly anchor: unknown;
  readonly head: unknown;
}

export interface PresencaDaFolha {
  publicar(cursor: { readonly formato?: 2; readonly anchor: unknown; readonly head: unknown } | null): void;
  outros(): CursorRemoto[];
  aoMudar(f: () => void): () => void;
}

const atualizarCursores = StateEffect.define<null>();

class WidgetCursorRemoto extends WidgetType {
  readonly nome: string;
  readonly corIndice: number;
  readonly visivel: boolean;

  constructor(nome: string, corIndice: number, visivel: boolean) {
    super();
    this.nome = nome;
    this.corIndice = corIndice;
    this.visivel = visivel;
  }

  override eq(outro: WidgetCursorRemoto): boolean {
    return this.nome === outro.nome && this.corIndice === outro.corIndice && this.visivel === outro.visivel;
  }

  toDOM(): HTMLElement {
    const raiz = document.createElement('span');
    raiz.className = `cm-cursor-remoto cm-cursor-${this.corIndice}`;
    raiz.setAttribute('data-teste', 'cursor-remoto');
    raiz.tabIndex = -1;

    const barra = document.createElement('span');
    barra.className = 'cm-cursor-barra';
    barra.setAttribute('aria-hidden', 'true');

    const etiqueta = document.createElement('span');
    etiqueta.className = `cm-cursor-etiqueta${this.visivel ? ' visivel' : ''}`;
    etiqueta.setAttribute('data-teste', 'cursor-etiqueta');
    // R2e B4: só textContent (nunca HTML nem style com cor/nome da rede)
    etiqueta.textContent = this.nome;

    const mostrar = () => etiqueta.classList.add('visivel');
    raiz.addEventListener('pointerdown', mostrar);
    raiz.addEventListener('focus', mostrar);

    raiz.append(barra, etiqueta);
    return raiz;
  }

  override ignoreEvent(): boolean {
    return false;
  }
}

function resolverPosicao(ytexto: Y.Text, raw: unknown, limite: number): number | null {
  if (!raw || typeof raw !== 'object' || !ytexto.doc) return null;
  try {
    const rel = Y.createRelativePositionFromJSON(raw);
    const abs = Y.createAbsolutePositionFromRelativePosition(rel, ytexto.doc);
    if (!abs || abs.type !== ytexto) return null;
    return Math.max(0, Math.min(limite, abs.index));
  } catch {
    return null;
  }
}

function cursoresRemotos(ytexto: Y.Text, presenca: PresencaDaFolha) {
  return ViewPlugin.fromClass(
    class {
      decorations: DecorationSet;
      #vivo = true;
      #ultimoEnvio = 0;
      #pendenteEnvio: ReturnType<typeof setTimeout> | null = null;
      #batida: ReturnType<typeof setInterval>;
      #limparEtiquetas: ReturnType<typeof setTimeout> | null = null;
      #ultimaPosicao = new Map<string, { chave: string; ate: number }>();
      #pararPresenca: () => void;

      constructor(readonly view: EditorView) {
        this.decorations = this.#montar(view);
        this.#pararPresenca = presenca.aoMudar(() => {
          if (!this.#vivo) return;
          queueMicrotask(() => {
            if (this.#vivo) this.view.dispatch({ effects: atualizarCursores.of(null) });
          });
        });
        this.#batida = setInterval(() => {
          if (this.#vivo && this.view.hasFocus) this.#enviarAgora();
        }, 15_000);
        if (view.hasFocus) this.#agendarEnvio();
      }

      update(u: ViewUpdate) {
        if (u.selectionSet || u.focusChanged || u.docChanged) {
          if (u.view.hasFocus) this.#agendarEnvio();
          else if (u.focusChanged) {
            if (this.#pendenteEnvio) clearTimeout(this.#pendenteEnvio);
            this.#pendenteEnvio = null;
            presenca.publicar(null);
          }
        }
        if (u.docChanged || u.transactions.some((tr) => tr.effects.some((e) => e.is(atualizarCursores)))) {
          this.decorations = this.#montar(u.view);
        }
      }

      #agendarEnvio() {
        const falta = 200 - (Date.now() - this.#ultimoEnvio);
        if (falta <= 0) {
          this.#enviarAgora();
          return;
        }
        if (this.#pendenteEnvio) return;
        this.#pendenteEnvio = setTimeout(() => {
          this.#pendenteEnvio = null;
          if (this.#vivo && this.view.hasFocus) this.#enviarAgora();
        }, falta);
      }

      #enviarAgora() {
        this.#ultimoEnvio = Date.now();
        const r = this.view.state.selection.main;
        const tam = ytexto.length;
        const a = Math.max(0, Math.min(tam, r.anchor));
        const h = Math.max(0, Math.min(tam, r.head));
        presenca.publicar({
          anchor: Y.relativePositionToJSON(Y.createRelativePositionFromTypeIndex(ytexto, a)),
          head: Y.relativePositionToJSON(Y.createRelativePositionFromTypeIndex(ytexto, h)),
        });
      }

      #montar(view: EditorView): DecorationSet {
        const agora = Date.now();
        const limite = view.state.doc.length;
        const decos: Range<Decoration>[] = [];
        const vistos = new Set<string>();
        let proximoVencimento = 0;

        for (const c of presenca.outros()) {
          // o cursor da folha rica (W4) não é deste texto
          if (c.formato !== 1) continue;
          const anchor = resolverPosicao(ytexto, c.anchor, limite);
          const head = resolverPosicao(ytexto, c.head, limite);
          if (anchor === null || head === null) continue;
          vistos.add(c.id);
          const chave = `${anchor}:${head}`;
          const prev = this.#ultimaPosicao.get(c.id);
          let ate = prev?.ate ?? 0;
          if (!prev || prev.chave !== chave) {
            ate = agora + 3000;
            this.#ultimaPosicao.set(c.id, { chave, ate });
          }
          const visivel = ate > agora;
          if (visivel && (proximoVencimento === 0 || ate < proximoVencimento)) proximoVencimento = ate;

          const indice = Math.max(0, Math.min(5, Math.floor(c.corIndice)));
          if (anchor !== head) {
            const de = Math.min(anchor, head);
            const para = Math.max(anchor, head);
            decos.push(Decoration.mark({ class: `cm-selecao-remota cm-selecao-${indice}`, attributes: { 'data-teste': 'selecao-remota' } }).range(de, para));
          }
          decos.push(Decoration.widget({ widget: new WidgetCursorRemoto(c.nome, indice, visivel), side: 1 }).range(head));
        }

        for (const k of this.#ultimaPosicao.keys()) if (!vistos.has(k)) this.#ultimaPosicao.delete(k);

        if (this.#limparEtiquetas) {
          clearTimeout(this.#limparEtiquetas);
          this.#limparEtiquetas = null;
        }
        if (proximoVencimento > agora) {
          this.#limparEtiquetas = setTimeout(() => {
            this.#limparEtiquetas = null;
            if (this.#vivo) this.view.dispatch({ effects: atualizarCursores.of(null) });
          }, proximoVencimento - agora + 30);
        }

        return Decoration.set(decos, true);
      }

      destroy() {
        this.#vivo = false;
        this.#pararPresenca();
        clearInterval(this.#batida);
        if (this.#pendenteEnvio) clearTimeout(this.#pendenteEnvio);
        if (this.#limparEtiquetas) clearTimeout(this.#limparEtiquetas);
        presenca.publicar(null);
      }
    },
    { decorations: (v) => v.decorations },
  );
}

// ---------- destaques de comentários e sugestões ancorados (X9-4) ----------

export interface DestaqueDeComentario {
  readonly id: string;
  readonly tipo: 'comentario' | 'sugestao';
  readonly de: string;
  readonly ate: string;
  readonly trecho: string;
}

const atualizarDestaques = StateEffect.define<{
  readonly lista: readonly DestaqueDeComentario[];
  readonly ativo: string | null;
}>();

function destaquesDeComentarios(ytexto: Y.Text, aoAbrir?: (id: string) => void) {
  let lista: readonly DestaqueDeComentario[] = [];
  let ativo: string | null = null;

  const montar = (view: EditorView): DecorationSet => {
    const docY = ytexto.doc;
    if (!docY || lista.length === 0) return Decoration.none;
    const limite = view.state.doc.length;
    const decos: Range<Decoration>[] = [];
    for (const d of lista) {
      const pos = resolverAncora(docY, d);
      if (!pos || pos.apagado) continue;
      const from = Math.max(0, Math.min(limite, pos.de));
      const to = Math.max(0, Math.min(limite, pos.ate));
      if (from >= to) continue;
      const base = d.tipo === 'sugestao' ? 'cm-sugestao' : 'cm-comentario';
      const classe = d.id === ativo ? `${base} cm-comentario-ativo` : base;
      decos.push(
        Decoration.mark({
          class: classe,
          attributes: {
            'data-fio': d.id,
            'data-teste': d.tipo === 'sugestao' ? 'destaque-sugestao' : 'destaque-comentario',
          },
        }).range(from, to),
      );
    }
    return Decoration.set(decos, true);
  };

  return [
    ViewPlugin.fromClass(
      class {
        decorations: DecorationSet;
        #vivo = true;
        #desligarY: () => void;

        constructor(readonly view: EditorView) {
          this.decorations = montar(view);
          const aoMudarY = () => {
            if (!this.#vivo || lista.length === 0) return;
            queueMicrotask(() => {
              if (this.#vivo) this.view.dispatch({ effects: atualizarDestaques.of({ lista, ativo }) });
            });
          };
          ytexto.observe(aoMudarY);
          this.#desligarY = () => ytexto.unobserve(aoMudarY);
        }

        update(u: ViewUpdate) {
          let mudou = u.docChanged;
          for (const tr of u.transactions) {
            for (const e of tr.effects) {
              if (e.is(atualizarDestaques)) {
                lista = e.value.lista;
                ativo = e.value.ativo;
                mudou = true;
              }
            }
          }
          if (mudou) this.decorations = montar(u.view);
        }

        destroy() {
          this.#vivo = false;
          this.#desligarY();
        }
      },
      { decorations: (v) => v.decorations },
    ),
    EditorView.domEventHandlers({
      click: (event, view) => {
        if (!aoAbrir || !view.state.selection.main.empty) return false;
        const alvo = (event.target as HTMLElement | null)?.closest?.('[data-fio]');
        const id = alvo?.getAttribute('data-fio');
        if (id) aoAbrir(id);
        return false;
      },
    }),
  ];
}

// ---------- o tema (as cores vêm dos tokens) ----------

const tema = EditorView.theme({
  '&': { color: 'var(--tinta)', backgroundColor: 'transparent', height: '100%' },
  '&.cm-focused': { outline: 'none' },
  '.cm-scroller': { fontFamily: 'var(--fonte-texto)', lineHeight: '1.75', overflowX: 'hidden' },
  '.cm-content': { caretColor: 'var(--destaque)', padding: '2rem 0 40vh', maxWidth: '40rem', margin: '0 auto', whiteSpace: 'pre-wrap' },
  '.cm-line': { padding: '0 1.25rem' },
  '.cm-cursor': { borderLeftColor: 'var(--destaque)', borderLeftWidth: '2px' },
  '&.cm-focused .cm-selectionBackground, .cm-selectionBackground, ::selection': { backgroundColor: 'var(--frio-claro)' },
  '.cm-placeholder': { color: 'var(--tinta-suave)', fontStyle: 'italic' },
});

// ---------- montar ----------

export interface OpcoesEditor {
  pai: HTMLElement;
  texto: string;
  rotulo: string;
  dica: string;
  maquina: boolean;
  foco: boolean;
  somenteLeitura?: boolean;
  cursores?: boolean;
  aoMudar: (texto: string) => void;
  aoSair: () => void;
  aoSelecionar: (view: EditorView) => void;
  aoIdeia: () => void;
  aoNovaCena: () => void;
  /**
   * No núcleo (X8-2, `docs/writer/PLANO.md` §14.3): a folha ligada direto ao texto da cena no Yjs (`y-codemirror.next`;
   * cada tecla vai ao `Y.Text`) e o desfazer do Yjs, que desfaz só o que esta pessoa escreveu aqui.
   */
  yjs?: { texto: Y.Text; desfazer: Y.UndoManager };
  /** X9-3: cursores e seleções remotos sobre `doc.presenca`. */
  presenca?: PresencaDaFolha;
  /** X9-4: abrir o fio ao clicar num trecho destacado. */
  aoAbrirComentario?: (id: string) => void;
  /** O texto mudou por fora (a nuvem, outra aba; no núcleo): só as palavras na tela. */
  aoChegar?: (texto: string) => void;
}

export interface Editor {
  view: EditorView;
  modos(m: { maquina: boolean; foco: boolean; somenteLeitura?: boolean; cursores?: boolean }): void;
  /** Atualiza os destaques de comentários e sugestões abertos (vazio para leitor). */
  destaques(lista: readonly DestaqueDeComentario[], ativo: string | null): void;
  /** Seleciona um trecho e centraliza na tela. */
  irPara(de: number, ate: number): void;
  /** Troca o texto inteiro (veio da nuvem, ou voltou uma versão): não conta como digitação. */
  trocarTexto(texto: string): void;
  destruir(): void;
}

export function criarEditor(o: OpcoesEditor): Editor {
  const compMaquina = new Compartment();
  const compFoco = new Compartment();
  const compLeitura = new Compartment();
  const compCursores = new Compartment();
  const extensaoCursores = (ativo: boolean) => (ativo && o.yjs && o.presenca ? cursoresRemotos(o.yjs.texto, o.presenca) : []);

  const view = new EditorView({
    parent: o.pai,
    state: EditorState.create({
      doc: o.texto,
      extensions: [
        Prec.high(
          keymap.of([
            { key: 'Mod-b', run: (v) => alternar(v, '**'), preventDefault: true },
            { key: 'Mod-e', run: (v) => alternar(v, '*'), preventDefault: true },
            { key: 'Mod-i', run: () => (o.aoIdeia(), true), preventDefault: true },
            { key: 'Mod-Enter', run: (v) => (v.state.readOnly ? false : (o.aoNovaCena(), true)), preventDefault: true },
          ]),
        ),
        ...(o.yjs ? [yCollab(o.yjs.texto, null, { undoManager: o.yjs.desfazer }), keymap.of([...yUndoManagerKeymap, ...defaultKeymap])] : [history(), keymap.of([...historyKeymap, ...defaultKeymap])]),
        markdown(),
        EditorView.lineWrapping,
        travessao,
        marcas,
        tema,
        placeholder(o.dica),
        compMaquina.of(o.maquina ? modoMaquina : []),
        compFoco.of(o.foco ? modoFoco : []),
        compLeitura.of(o.somenteLeitura ? modoSomenteLeitura : []),
        compCursores.of(extensaoCursores(o.cursores !== false)),
        ...(o.yjs ? [destaquesDeComentarios(o.yjs.texto, o.aoAbrirComentario)] : []),
        EditorView.contentAttributes.of({ 'aria-label': o.rotulo, 'aria-multiline': 'true', 'data-teste': 'editor', spellcheck: 'true', autocapitalize: 'sentences' }),
        EditorView.updateListener.of((u) => {
          if (u.docChanged) {
            // o que chegou do Yjs (a nuvem, outra aba) não é a pessoa digitando aqui
            if (u.transactions.some((tr) => tr.annotation(deFora) || tr.annotation(ySyncAnnotation))) o.aoChegar?.(u.state.doc.toString());
            else o.aoMudar(u.state.doc.toString());
          }
          if (u.selectionSet || u.focusChanged || u.docChanged) o.aoSelecionar(u.view);
        }),
        EditorView.domEventHandlers({
          blur: () => {
            o.aoSair();
            return false;
          },
        }),
      ],
    }),
  });
  return {
    view,
    modos(m) {
      const effects = [compMaquina.reconfigure(m.maquina ? modoMaquina : []), compFoco.reconfigure(m.foco ? modoFoco : [])];
      if (m.somenteLeitura !== undefined) effects.push(compLeitura.reconfigure(m.somenteLeitura ? modoSomenteLeitura : []));
      if (m.cursores !== undefined) effects.push(compCursores.reconfigure(extensaoCursores(m.cursores)));
      view.dispatch({ effects });
    },
    destaques(lista, ativo) {
      view.dispatch({ effects: atualizarDestaques.of({ lista, ativo }) });
    },
    irPara(de, ate) {
      const limite = view.state.doc.length;
      const a = Math.max(0, Math.min(limite, de));
      const b = Math.max(a, Math.min(limite, ate));
      view.dispatch({
        selection: EditorSelection.range(a, b),
        effects: EditorView.scrollIntoView(a, { y: 'center' }),
      });
      view.focus();
    },
    trocarTexto(texto) {
      if (texto === view.state.doc.toString()) return;
      const fim = Math.min(view.state.selection.main.head, texto.length);
      view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: texto }, selection: { anchor: fim }, annotations: deFora.of(true) });
    },
    destruir() {
      view.destroy();
    },
  };
}
