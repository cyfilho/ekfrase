// SPDX-License-Identifier: MPL-2.0

/**
 * O EDITOR DA NOTA: o da folha do Writer (CodeMirror 6, MIT; o Markdown leve com os símbolos que somem fora da linha do
 * cursor), mais o que é só do Notas:
 * - **as caixinhas** (`- [ ]`, `- [x]`): uma caixa de verdade, que se marca com um toque; a linha feita fica riscada;
 * - **as tabelas** (GFM, `tabela.ts`): fora da linha do cursor, a tabela vira uma GRADE que se edita célula a célula
 *   (linha e coluna novas, apagar, alinhar); "Editar como texto" põe o cursor nela e mostra o Markdown;
 * - **o Yjs**: com `ytext`, cada tecla vira uma mudança no `Y.Text` da nota (só o pedaço que mudou), e o que chega de
 *   outro aparelho ou de outra aba entra no editor sem mexer no cursor de quem escreve.
 * Tab sai do texto (não vira tabulação): nada prende o teclado aqui dentro.
 */
import type { T } from '@ekfrase/interface/tipos.ts';
import type { Documento, Y } from '@ekfrase/sincronia';
import { defaultKeymap, history, historyKeymap } from '@codemirror/commands';
import { markdown, markdownLanguage } from '@codemirror/lang-markdown';
import { syntaxTree } from '@codemirror/language';
import { Annotation, EditorSelection, EditorState, Prec, RangeSetBuilder, StateField, type Range, type Transaction } from '@codemirror/state';
import { Decoration, EditorView, ViewPlugin, WidgetType, keymap, placeholder, type DecorationSet, type ViewUpdate } from '@codemirror/view';
import { acharTabelas, comAlinhamento, comCelula, comColuna, comLinha, escreverTabela, novaTabela, semColuna, semLinha, type Alinhamento, type Tabela, type TabelaNoTexto } from '../tabela.ts';
import { TEXTO_MAX } from '../texto.ts';
import { caixaEm, deltaParaMudancas, type PedacoDoDelta } from './puro.ts';

/** As trocas que vêm de fora (o Yjs): essas não voltam ao Yjs. */
const deFora = Annotation.define<boolean>();

// ---------- os símbolos que somem, as caixinhas ----------

const esconder = Decoration.replace({});
const italico = Decoration.mark({ class: 'cm-italico' });
const negrito = Decoration.mark({ class: 'cm-negrito' });
const riscado = Decoration.mark({ class: 'cm-riscado' });

class Caixa extends WidgetType {
  constructor(
    readonly marcada: boolean,
    readonly rotulo: string,
  ) {
    super();
  }
  override eq(o: Caixa): boolean {
    return o.marcada === this.marcada && o.rotulo === this.rotulo;
  }
  toDOM(view: EditorView): HTMLElement {
    const b = document.createElement('input');
    b.type = 'checkbox';
    b.className = 'nt-caixa';
    b.checked = this.marcada;
    b.disabled = view.state.readOnly;
    b.setAttribute('aria-label', this.rotulo);
    b.addEventListener('mousedown', (e) => e.preventDefault());
    b.addEventListener('click', (e) => {
      e.preventDefault();
      if (view.state.readOnly) return;
      const pos = posDe(view, b);
      if (pos === null) return;
      const c = caixaEm(view.state.sliceDoc(pos, pos + 3), 0);
      if (!c) return;
      view.dispatch({ changes: { from: pos + c.troca.from, to: pos + c.troca.to!, insert: c.troca.insert! }, userEvent: 'input' });
    });
    return b;
  }
  override ignoreEvent(): boolean {
    return true;
  }
}

function linhasDoCursor(view: EditorView): Set<number> {
  const linhas = new Set<number>();
  if (!view.hasFocus) return linhas;
  const { doc, selection } = view.state;
  for (const r of selection.ranges) for (let n = doc.lineAt(r.from).number; n <= doc.lineAt(r.to).number; n++) linhas.add(n);
  return linhas;
}

function decorar(view: EditorView, rotuloDaCaixa: string): DecorationSet {
  const { state } = view;
  const ativas = linhasDoCursor(view);
  const decos: Range<Decoration>[] = [];
  for (const { from, to } of view.visibleRanges) {
    syntaxTree(state).iterate({
      from,
      to,
      enter: (no) => {
        const nome = no.name;
        // as tabelas são da grade (o campo `tabelas`): nada de enfeite por dentro delas
        if (nome === 'Table') return false;
        const linha = state.doc.lineAt(no.from);
        if (nome === 'Emphasis') decos.push(italico.range(no.from, no.to));
        else if (nome === 'StrongEmphasis') decos.push(negrito.range(no.from, no.to));
        else if (nome === 'Strikethrough') decos.push(riscado.range(no.from, no.to));
        const titulo = /^ATXHeading(\d)$/.exec(nome);
        if (titulo) decos.push(Decoration.line({ class: `cm-titulo cm-titulo-${titulo[1]}` }).range(linha.from));
        if (nome === 'Blockquote') {
          for (let n = linha.number; n <= state.doc.lineAt(no.to).number; n++) decos.push(Decoration.line({ class: 'cm-citacao' }).range(state.doc.line(n).from));
        }
        if (nome === 'TaskMarker') {
          const marcada = state.sliceDoc(no.from + 1, no.from + 2) !== ' ';
          decos.push(Decoration.line({ class: marcada ? 'nt-tarefa nt-feita' : 'nt-tarefa' }).range(linha.from));
          decos.push(Decoration.replace({ widget: new Caixa(marcada, rotuloDaCaixa) }).range(no.from, no.to));
          return;
        }
        if (nome === 'ListMark' && /^ \[[ xX]\]/.test(state.sliceDoc(no.to, no.to + 4))) {
          // o "- " antes da caixinha some fora da linha do cursor
          if (!ativas.has(linha.number)) decos.push(esconder.range(no.from, no.to + 1));
          return;
        }
        if (nome === 'EmphasisMark' || nome === 'HeaderMark' || nome === 'QuoteMark' || nome === 'StrikethroughMark') {
          if (ativas.has(linha.number)) return;
          let fim = no.to;
          if ((nome === 'HeaderMark' || nome === 'QuoteMark') && state.sliceDoc(fim, fim + 1) === ' ') fim += 1;
          if (fim > no.from) decos.push(esconder.range(no.from, fim));
        }
      },
    });
  }
  return Decoration.set(decos, true);
}

function marcas(rotuloDaCaixa: string) {
  return ViewPlugin.fromClass(
    class {
      decorations: DecorationSet;
      constructor(view: EditorView) {
        this.decorations = decorar(view, rotuloDaCaixa);
      }
      update(u: ViewUpdate) {
        if (u.docChanged || u.selectionSet || u.viewportChanged || u.focusChanged || syntaxTree(u.startState) !== syntaxTree(u.state)) this.decorations = decorar(u.view, rotuloDaCaixa);
      }
    },
    { decorations: (v) => v.decorations },
  );
}

// ---------- a grade das tabelas ----------

/** Onde o elemento está no texto (`null` se ele já saiu do editor: a grade foi refeita). */
function posDe(view: EditorView, el: Node): number | null {
  if (!el.isConnected || !view.dom.contains(el)) return null;
  try {
    return view.posAtDOM(el);
  } catch {
    return null;
  }
}

/** A tabela do texto que começa (ou está) em `pos`. */
function tabelaEm(state: EditorState, pos: number | null): TabelaNoTexto | null {
  if (pos === null) return null;
  const todas = acharTabelas(state.doc.toString());
  return todas.find((a) => a.de === pos) ?? todas.find((a) => a.de <= pos && pos <= a.ate) ?? null;
}

const PROXIMO: Record<string, Alinhamento> = { null: 'esquerda', esquerda: 'centro', centro: 'direita', direita: null };

class Grade extends WidgetType {
  readonly chave: string;
  constructor(
    readonly tabela: Tabela,
    readonly t: T,
  ) {
    super();
    this.chave = JSON.stringify(tabela);
  }
  override eq(o: Grade): boolean {
    return o.chave === this.chave;
  }
  override get estimatedHeight(): number {
    return (this.tabela.linhas.length + 2) * 40 + 48;
  }
  override ignoreEvent(): boolean {
    return true;
  }

  toDOM(view: EditorView): HTMLElement {
    const t = this.t;
    const tab = this.tabela;
    const so = view.state.readOnly;
    const caixa = document.createElement('div');
    caixa.className = 'nt-grade';
    caixa.contentEditable = 'false';
    caixa.setAttribute('role', 'group');
    caixa.setAttribute('aria-label', t('notas.tabela.rotulo'));

    /** Muda a tabela no texto; depois, o foco vai à célula `foco` da grade nova. */
    const mudar = (f: (x: Tabela) => Tabela, foco?: { l: number; c: number } | null) => {
      if (view.state.readOnly) return;
      const a = tabelaEm(view.state, posDe(view, caixa));
      if (!a) return;
      const nova = f(a.tabela);
      const md = escreverTabela(nova);
      if (md !== view.state.sliceDoc(a.de, a.ate)) view.dispatch({ changes: { from: a.de, to: a.ate, insert: md }, userEvent: 'input' });
      if (!foco) return;
      requestAnimationFrame(() => {
        for (const g of view.dom.querySelectorAll<HTMLElement>('.nt-grade')) {
          if (posDe(view, g) !== a.de) continue;
          g.querySelector<HTMLInputElement>(`input[data-l="${foco.l}"][data-c="${foco.c}"]`)?.focus();
        }
      });
    };
    const botao = (classe: string, rotulo: string, f: () => void) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = `nt-grade-botao ${classe}`;
      b.title = rotulo;
      b.setAttribute('aria-label', rotulo);
      b.disabled = so;
      b.addEventListener('click', f);
      return b;
    };
    const celula = (l: number, c: number, valor: string) => {
      const i = document.createElement('input');
      i.value = valor;
      i.dataset['l'] = String(l);
      i.dataset['c'] = String(c);
      i.readOnly = so;
      i.setAttribute('aria-label', l < 0 ? t('notas.tabela.cabecalho', { coluna: c + 1 }) : t('notas.tabela.celula', { linha: l + 1, coluna: c + 1 }));
      const al = tab.alinhamento[c];
      if (al) i.style.textAlign = al === 'esquerda' ? 'left' : al === 'centro' ? 'center' : 'right';
      const gravar = (foco: { l: number; c: number } | null) => {
        if (i.value === valor) return false;
        mudar((x) => comCelula(x, l, c, i.value.replace(/\n/g, ' ')), foco);
        return true;
      };
      i.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          // Enter desce uma linha; na última, nasce uma linha nova
          const abaixo = l + 1;
          if (abaixo >= tab.linhas.length) mudar((x) => comLinha(comCelula(x, l, c, i.value)), { l: abaixo, c });
          else if (!gravar({ l: abaixo, c })) caixa.querySelector<HTMLInputElement>(`input[data-l="${abaixo}"][data-c="${c}"]`)?.focus();
        } else if (e.key === 'Escape') {
          i.value = valor;
          i.blur();
        }
      });
      i.addEventListener('focusout', (e) => {
        const para = e.relatedTarget instanceof HTMLInputElement && caixa.contains(e.relatedTarget) ? e.relatedTarget : null;
        gravar(para ? { l: Number(para.dataset['l']), c: Number(para.dataset['c']) } : null);
      });
      return i;
    };

    const rolagem = document.createElement('div');
    rolagem.className = 'nt-grade-rolagem';
    const tabela = document.createElement('table');
    // a linha das colunas: alinhar e apagar
    const ferramentas = document.createElement('tr');
    ferramentas.className = 'nt-grade-colunas';
    tab.cabecalho.forEach((_, c) => {
      const td = document.createElement('td');
      const al = tab.alinhamento[c] ?? null;
      td.append(
        botao(`nt-alinhar nt-alinhar-${al ?? 'nenhum'}`, t('notas.tabela.alinhar', { coluna: c + 1 }), () => mudar((x) => comAlinhamento(x, c, PROXIMO[String(al)] ?? null))),
        botao('nt-apagar', t('notas.tabela.apagar-coluna', { coluna: c + 1 }), () => mudar((x) => (x.cabecalho.length > 1 ? semColuna(x, c) : x))),
      );
      ferramentas.append(td);
    });
    ferramentas.append(document.createElement('td'));
    const cabeca = document.createElement('thead');
    const tr0 = document.createElement('tr');
    tab.cabecalho.forEach((v, c) => {
      const th = document.createElement('th');
      th.append(celula(-1, c, v));
      tr0.append(th);
    });
    tr0.append(document.createElement('th'));
    cabeca.append(ferramentas, tr0);
    const corpo = document.createElement('tbody');
    tab.linhas.forEach((linha, l) => {
      const tr = document.createElement('tr');
      linha.forEach((v, c) => {
        const td = document.createElement('td');
        td.append(celula(l, c, v));
        tr.append(td);
      });
      const fim = document.createElement('td');
      fim.append(botao('nt-apagar', t('notas.tabela.apagar-linha', { linha: l + 1 }), () => mudar((x) => semLinha(x, l))));
      tr.append(fim);
      corpo.append(tr);
    });
    tabela.append(cabeca, corpo);
    rolagem.append(tabela);

    const acoes = document.createElement('div');
    acoes.className = 'nt-grade-acoes';
    const texto = (rotulo: string, f: () => void) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'ekf-botao';
      b.textContent = rotulo;
      b.disabled = so && rotulo !== t('notas.tabela.como-texto');
      b.addEventListener('click', f);
      return b;
    };
    acoes.append(
      texto(t('notas.tabela.linha-nova'), () => mudar((x) => comLinha(x), { l: tab.linhas.length, c: 0 })),
      texto(t('notas.tabela.coluna-nova'), () => mudar((x) => comColuna(x), { l: -1, c: tab.cabecalho.length })),
      texto(t('notas.tabela.como-texto'), () => {
        const a = tabelaEm(view.state, posDe(view, caixa));
        if (!a) return;
        view.dispatch({ selection: { anchor: a.de }, scrollIntoView: true });
        view.focus();
      }),
    );
    caixa.append(rolagem, acoes);
    return caixa;
  }
}

function decorarTabelas(state: EditorState, t: T): DecorationSet {
  const texto = state.doc.toString();
  if (!texto.includes('|')) return Decoration.none;
  const sel = state.selection.main;
  const b = new RangeSetBuilder<Decoration>();
  for (const a of acharTabelas(texto)) {
    // o cursor na tabela: ela fica em texto (o Markdown), para editar à mão
    if (sel.from <= a.ate && sel.to >= a.de) continue;
    b.add(a.de, a.ate, Decoration.replace({ widget: new Grade(a.tabela, t), block: true }));
  }
  return b.finish();
}

function tabelas(t: T) {
  return StateField.define<DecorationSet>({
    create: (s) => decorarTabelas(s, t),
    update: (d, tr) => (tr.docChanged || tr.selection ? decorarTabelas(tr.state, t) : d),
    provide: (f) => EditorView.decorations.from(f),
  });
}

// ---------- os comandos da barra ----------

/** Põe ou tira a marca (`**`, `*`) em volta de cada seleção. */
export function alternar(view: EditorView, marca: string): boolean {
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
  view.focus();
  return true;
}

/** Faz da linha do cursor um título (ou tira). */
export function alternarTitulo(view: EditorView): boolean {
  const { state } = view;
  if (state.readOnly) return false;
  const linha = state.doc.lineAt(state.selection.main.head);
  const m = /^#{1,6} /.exec(linha.text);
  view.dispatch({ changes: m ? { from: linha.from, to: linha.from + m[0].length } : { from: linha.from, insert: '# ' }, userEvent: 'input' });
  view.focus();
  return true;
}

/** Faz das linhas da seleção uma lista de caixinhas (ou tira as caixinhas). */
export function alternarCaixas(view: EditorView): boolean {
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
  view.focus();
  return true;
}

/** Uma tabela nova (2 × 2) numa linha só dela, depois do cursor; o cursor fica na linha de baixo. */
export function inserirTabela(view: EditorView): boolean {
  const { state } = view;
  if (state.readOnly) return false;
  const linha = state.doc.lineAt(state.selection.main.head);
  const md = escreverTabela(novaTabela(2, 2));
  const antes = linha.text.trim() === '' ? '' : '\n\n';
  const depois = linha.to === state.doc.length ? '\n\n' : '\n';
  const em = linha.text.trim() === '' ? linha.from : linha.to;
  view.dispatch({
    changes: { from: em, to: linha.text.trim() === '' ? linha.to : em, insert: antes + md + depois },
    selection: { anchor: em + antes.length + md.length + depois.length },
    userEvent: 'input',
    scrollIntoView: true,
  });
  view.focus();
  return true;
}

// ---------- o tema (as cores vêm dos tokens) ----------

const tema = EditorView.theme({
  '&': { color: 'var(--tinta)', backgroundColor: 'transparent', height: '100%' },
  '&.cm-focused': { outline: 'none' },
  '.cm-scroller': { fontFamily: 'var(--fonte-texto)', lineHeight: '1.7', overflowX: 'hidden' },
  '.cm-content': { caretColor: 'var(--destaque)', padding: '1rem 0 30vh', maxWidth: '44rem', margin: '0 auto', whiteSpace: 'pre-wrap' },
  '.cm-line': { padding: '0 1rem' },
  '.cm-cursor': { borderLeftColor: 'var(--destaque)', borderLeftWidth: '2px' },
  '&.cm-focused .cm-selectionBackground, .cm-selectionBackground, ::selection': { backgroundColor: 'var(--frio-claro)' },
  '.cm-placeholder': { color: 'var(--tinta-suave)', fontStyle: 'italic' },
});

// ---------- montar ----------

export interface OpcoesDoEditor {
  readonly pai: HTMLElement;
  readonly t: T;
  readonly texto: string;
  readonly somenteLeitura?: boolean;
  /** O texto mudou (a pessoa digitou, ou chegou do Yjs). */
  readonly aoMudar?: (texto: string, daqui: boolean) => void;
  /** A nota no núcleo: o editor escreve no `Y.Text` e recebe o que muda nele. */
  readonly yjs?: { readonly doc: Documento; readonly texto: Y.Text };
}

export interface EditorDaNota {
  readonly view: EditorView;
  /** Troca o texto inteiro (a trancada aberta de novo): não conta como digitação. */
  trocarTexto(texto: string): void;
  destruir(): void;
}

/** O cursor ao abrir: no fim, ou no começo se o fim estiver numa tabela (ela abre como grade). */
function cursorInicial(texto: string): number {
  const fim = texto.length;
  return acharTabelas(texto).some((a) => a.de <= fim && fim <= a.ate) ? 0 : fim;
}

export function criarEditor(o: OpcoesDoEditor): EditorDaNota {
  let aplicando = false;
  const yjs = o.yjs;
  const view = new EditorView({
    parent: o.pai,
    state: EditorState.create({
      doc: o.texto,
      selection: { anchor: cursorInicial(o.texto) },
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
        EditorState.readOnly.of(Boolean(o.somenteLeitura)),
        EditorView.editable.of(!o.somenteLeitura),
        // a nota não passa de 1 milhão de caracteres (`TEXTO_MAX`)
        EditorState.transactionFilter.of((tr: Transaction) => (tr.docChanged && tr.newDoc.length > TEXTO_MAX && tr.newDoc.length > tr.startState.doc.length ? [] : tr)),
        marcas(o.t('notas.editor.caixa')),
        tabelas(o.t),
        tema,
        placeholder(o.t('notas.editor.dica')),
        EditorView.contentAttributes.of({ 'aria-label': o.t('notas.editor.rotulo'), 'aria-multiline': 'true', 'data-teste': 'nota-editor', spellcheck: 'true', autocapitalize: 'sentences' }),
        EditorView.updateListener.of((u) => {
          if (!u.docChanged) return;
          const daqui = !u.transactions.some((tr) => tr.annotation(deFora));
          if (daqui && yjs) {
            // cada mudança vai ao Y.Text, na ordem, com as posições acertadas pelas de antes
            aplicando = true;
            try {
              yjs.doc.mudar(() => {
                for (const tr of u.transactions) {
                  if (!tr.docChanged || tr.annotation(deFora)) continue;
                  let ajuste = 0;
                  tr.changes.iterChanges((de, ate, _a, _b, inserido) => {
                    const n = ate - de;
                    if (n > 0) yjs.texto.delete(de + ajuste, n);
                    const s = inserido.toString();
                    if (s) yjs.texto.insert(de + ajuste, s);
                    ajuste += s.length - n;
                  });
                }
              });
            } finally {
              aplicando = false;
            }
          }
          o.aoMudar?.(u.state.doc.toString(), daqui);
        }),
      ],
    }),
  });

  const trocarTexto = (texto: string) => {
    const agora = view.state.doc.toString();
    if (texto === agora) return;
    // só o pedaço do meio que difere (o cursor fica onde estava, se dá)
    let i = 0;
    const max = Math.min(agora.length, texto.length);
    while (i < max && agora.charCodeAt(i) === texto.charCodeAt(i)) i++;
    let j = 0;
    while (j < max - i && agora.charCodeAt(agora.length - 1 - j) === texto.charCodeAt(texto.length - 1 - j)) j++;
    view.dispatch({ changes: { from: i, to: agora.length - j, insert: texto.slice(i, texto.length - j) }, annotations: deFora.of(true) });
  };

  let desligarY: (() => void) | null = null;
  if (yjs) {
    const ouvir = (ev: Y.YTextEvent) => {
      if (aplicando) return;
      const mudancas = deltaParaMudancas(ev.delta as PedacoDoDelta[]);
      if (mudancas.length) {
        try {
          view.dispatch({ changes: mudancas, annotations: deFora.of(true) });
        } catch {
          // fora de compasso (não devia): o texto inteiro do Yjs
        }
      }
      if (view.state.doc.length !== yjs.texto.length) trocarTexto(yjs.texto.toString());
    };
    yjs.texto.observe(ouvir);
    desligarY = () => yjs.texto.unobserve(ouvir);
    // o que mudou entre ler o texto e ligar
    trocarTexto(yjs.texto.toString());
  }

  return {
    view,
    trocarTexto,
    destruir() {
      desligarY?.();
      view.destroy();
    },
  };
}
