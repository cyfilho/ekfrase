// SPDX-License-Identifier: MPL-2.0

/**
 * O EDITOR RICO DA NOTA (N2; `docs/notas/PLANO.md` §11.2 e §11.3, DEC-P091): ProseMirror (MIT) sobre o esquema das notas
 * (`../rico/esquema.ts`), o que se vê é o que se tem.
 *
 * - **Quatro jeitos de ligar (`ModoDoEditor`):** `y`, a nota rica no núcleo (o `y-prosemirror` liga o editor ao
 *   `Y.XmlFragment` `rico`; o desfazer é o dele, que só desfaz o que esta pessoa fez); `markdown`, a nota de antes que ainda
 *   não converteu (sem internet, a conversão espera: o editor é o rico, e o que se escreve volta ao `Y.Text` em Markdown);
 *   `leitura` (quem não escreve, ou a nota com algo que este esquema não conhece: o leitor do `y-prosemirror` apagaria isso
 *   do documento, então o editor mostra o nosso `lerRico` e refaz a cada mudança); e `trancada` (sem o Yjs: o documento vem
 *   decifrado e volta pelo `aoMudar`).
 * - **Os comandos** da barra e do painel Aa (`estilo`, `marca`, `lista`, `caixas`, `recuar`, `avancar`, a tabela) e
 *   `estadoDe` (o que o painel mostra ligado).
 * - **Os atalhos** (§11.3): Ctrl+B, Ctrl+I, Ctrl+U, Ctrl+Shift+X, Ctrl+Alt+1 a 3, Ctrl+Alt+0, Ctrl+Alt+M,
 *   Ctrl+Shift+7/8/9, Ctrl+L, Ctrl+Enter (marca a caixinha); **o jeito do Markdown ao digitar** (`# `, `- `, `* `, `1. `,
 *   `[] `, `> `, três crases, `**x**`, `*x*`, `_x_`, `~~x~~`, `` `x` ``; Backspace logo depois desfaz a troca).
 * - **As tabelas** (`prosemirror-tables`): Tab passa de célula, Enter desce e na última linha cria outra; as células só
 *   com uma linha (o Markdown da tabela). **As caixinhas:** a caixa de verdade, um toque marca; a feita fica riscada.
 * - **Tab** fora da tabela e da lista sai do texto (nada prende o teclado aqui dentro).
 * - Colar texto puro lê o Markdown (`markdownParaRico`); copiar dá o Markdown como texto puro.
 */
import type { T } from '@ekfrase/interface/tipos.ts';
import type { Documento } from '@ekfrase/sincronia';
import { baseKeymap, chainCommands, exitCode, setBlockType, toggleMark } from 'prosemirror-commands';
import { gapCursor } from 'prosemirror-gapcursor';
import { history, redo as refazerComum, undo as desfazerComum } from 'prosemirror-history';
import { InputRule, inputRules, textblockTypeInputRule, undoInputRule, wrappingInputRule } from 'prosemirror-inputrules';
import { keymap } from 'prosemirror-keymap';
import { Fragment, Slice, type MarkType, type Node as No, type ResolvedPos } from 'prosemirror-model';
import { liftListItem, sinkListItem, splitListItem, wrapInList } from 'prosemirror-schema-list';
import { EditorState, Plugin, Selection, TextSelection, type Command, type Transaction } from 'prosemirror-state';
import { addColumnAfter, addRowAfter, deleteColumn, deleteRow, deleteTable, goToNextCell, isInTable, selectedRect, tableEditing } from 'prosemirror-tables';
import { Decoration, DecorationSet, EditorView, type NodeView } from 'prosemirror-view';
import { initProseMirrorDoc, redoCommand, undoCommand, ySyncPlugin, ySyncPluginKey, yUndoPlugin } from 'y-prosemirror';
import { esquemaDasNotas as s, type AlinhamentoDaCelula, type TipoDeLista } from '../rico/esquema.ts';
import { markdownParaRico, ricoParaMarkdown } from '../rico/markdown.ts';
import { mudarTexto, ricoDe } from '../caderno.ts';
import { formatoDoY, ricoServe } from '../rico/nota.ts';
import { TEXTO_MAX } from '../texto.ts';

// ---------- o que a seleção tem (o painel Aa) ----------

export type Estilo = 'titulo1' | 'titulo2' | 'titulo3' | 'corpo' | 'fixo';
export const ESTILOS: readonly Estilo[] = ['titulo1', 'titulo2', 'titulo3', 'corpo', 'fixo'];
export type Marca = 'negrito' | 'italico' | 'sublinhado' | 'riscado';
export const MARCAS: readonly Marca[] = ['negrito', 'italico', 'sublinhado', 'riscado'];

export interface EstadoDaSelecao {
  /** O estilo do bloco do cursor (`null`: numa célula, ou a seleção pega blocos de estilos diferentes). */
  readonly estilo: Estilo | null;
  readonly marcas: ReadonlySet<Marca>;
  /** O tipo da lista em que o cursor está (a mais de dentro). */
  readonly lista: TipoDeLista | null;
  /** O cursor está num item com caixinha? */
  readonly caixa: boolean;
  readonly naTabela: boolean;
  readonly podeRecuar: boolean;
  readonly podeAvancar: boolean;
}

function estiloDoBloco(n: No): Estilo | null {
  if (n.type === s.nodes['paragrafo']) return 'corpo';
  if (n.type === s.nodes['fixo']) return 'fixo';
  if (n.type === s.nodes['titulo']) return `titulo${n.attrs['nivel'] as 1 | 2 | 3}`;
  return null;
}

/** O item (com ou sem caixinha) mais de dentro em volta de `$p`, com a profundidade dele. */
function itemEm($p: ResolvedPos): { readonly no: No; readonly fundo: number } | null {
  for (let d = $p.depth; d > 0; d--) {
    const n = $p.node(d);
    if (n.type === s.nodes['item'] || n.type === s.nodes['caixa']) return { no: n, fundo: d };
  }
  return null;
}

export function estadoDe(state: EditorState): EstadoDaSelecao {
  const { $from, $to, empty, from, to } = state.selection;
  let estilo: Estilo | null = estiloDoBloco($from.parent);
  if (!empty)
    state.doc.nodesBetween(from, to, (n) => {
      if (!n.isTextblock) return true;
      if (estiloDoBloco(n) !== estilo) estilo = null;
      return false;
    });
  const marcas = new Set<Marca>();
  for (const m of MARCAS) {
    const tipo = s.marks[m]!;
    const tem = empty ? Boolean(tipo.isInSet(state.storedMarks ?? $from.marks())) : state.doc.rangeHasMark(from, to, tipo);
    if (tem) marcas.add(m);
  }
  const item = itemEm($from);
  const lista = item ? ($from.node(item.fundo - 1).attrs['tipo'] as TipoDeLista) : null;
  const mesmoItem = item && itemEm($to)?.fundo === item.fundo;
  return {
    estilo,
    marcas,
    lista,
    caixa: item?.no.type === s.nodes['caixa'],
    naTabela: isInTable(state),
    podeRecuar: Boolean(item && mesmoItem && liftListItem(item.no.type)(state)),
    podeAvancar: Boolean(item && mesmoItem && sinkListItem(item.no.type)(state)),
  };
}

// ---------- os comandos ----------

/**
 * O estilo do bloco; com `alternar` (os atalhos), o mesmo de novo volta ao Corpo. Na lista, o item sai dela antes de virar
 * título ou largura fixa.
 */
export function estilo(e: Estilo, alternar = true): Command {
  return (state, dispatch) => {
    const atual = estadoDe(state).estilo;
    const alvo = alternar && atual === e && e !== 'corpo' ? 'corpo' : e;
    const [tipo, attrs] = alvo === 'corpo' ? [s.nodes['paragrafo']!, null] : alvo === 'fixo' ? [s.nodes['fixo']!, null] : [s.nodes['titulo']!, { nivel: Number(alvo.slice(-1)) }];
    if (setBlockType(tipo, attrs)(state, dispatch)) return true;
    if (alvo === 'corpo') return false;
    // no item da lista, o primeiro bloco tem de ser um parágrafo: tira o item da lista (até o fim) e então muda
    let st = state;
    const tr = state.tr;
    for (let i = 0; i < 8; i++) {
      const item = itemEm(st.selection.$from);
      if (!item || !liftListItem(item.no.type)(st, (t) => t.steps.forEach((p) => tr.step(p)))) break;
      st = state.apply(tr);
    }
    if (st === state) return false;
    let ok = false;
    setBlockType(tipo, attrs)(st, (t) => {
      ok = true;
      t.steps.forEach((p) => tr.step(p));
    });
    if (!ok) return false;
    dispatch?.(tr.scrollIntoView());
    return true;
  };
}

/** Liga ou desliga uma marca na seleção (ou no que se vai escrever). */
export const marca = (m: Marca): Command => toggleMark(s.marks[m]!);

/** Faz dos blocos da seleção uma lista do `tipo`; na lista do mesmo tipo, tira; na de outro tipo, troca o tipo. */
export function lista(tipo: TipoDeLista): Command {
  return (state, dispatch) => {
    const item = itemEm(state.selection.$from);
    if (item) {
      const pos = state.selection.$from.before(item.fundo - 1);
      const l = state.doc.nodeAt(pos)!;
      if (l.attrs['tipo'] === tipo) return tirarDaLista(state, dispatch);
      dispatch?.(state.tr.setNodeMarkup(pos, undefined, { ...l.attrs, tipo }).scrollIntoView());
      return true;
    }
    return wrapInList(s.nodes['lista']!, { tipo })(state, dispatch);
  };
}

/** Tira da lista os itens da seleção, até o fim (viram parágrafos). */
const tirarDaLista: Command = (state, dispatch) => {
  const tr = state.tr;
  let st = state;
  for (let i = 0; i < 8; i++) {
    const item = itemEm(st.selection.$from);
    if (!item || !liftListItem(item.no.type)(st, (t) => t.steps.forEach((p) => tr.step(p)))) break;
    st = state.apply(tr);
  }
  if (st === state) return false;
  dispatch?.(tr.scrollIntoView());
  return true;
};

/**
 * As caixinhas (Ctrl+L): os itens da seleção viram caixinhas (ou, se já são todos, voltam a itens comuns); fora da lista,
 * os blocos viram uma lista de caixinhas.
 */
export const caixas: Command = (state, dispatch) => {
  const { from, to, $from } = state.selection;
  if (!itemEm($from)) {
    const feito: { tr?: Transaction } = {};
    if (!wrapInList(s.nodes['lista']!, { tipo: 'tracos' })(state, (t) => (feito.tr = t))) return false;
    if (!dispatch) return true;
    const t = feito.tr!;
    const st = state.apply(t);
    t.doc.nodesBetween(st.selection.from, st.selection.to, (n, pos) => {
      if (n.type === s.nodes['item']) t.setNodeMarkup(pos, s.nodes['caixa'], { feita: false });
      return n.type !== s.nodes['item'];
    });
    dispatch?.(t.scrollIntoView());
    return true;
  }
  const itens: Array<{ readonly pos: number; readonly no: No }> = [];
  state.doc.nodesBetween(from, to, (n, pos) => {
    if (n.type === s.nodes['item'] || n.type === s.nodes['caixa']) itens.push({ pos, no: n });
    return true;
  });
  // só os de dentro (o item que contém a lista de outro não conta)
  const dentro = itens.filter((i) => !itens.some((j) => j !== i && j.pos > i.pos && j.pos < i.pos + i.no.nodeSize));
  const todas = dentro.every((i) => i.no.type === s.nodes['caixa']);
  if (dispatch) {
    const tr = state.tr;
    for (const i of dentro) tr.setNodeMarkup(i.pos, todas ? s.nodes['item'] : s.nodes['caixa'], todas ? null : { feita: i.no.type === s.nodes['caixa'] ? i.no.attrs['feita'] : false });
    dispatch(tr.scrollIntoView());
  }
  return true;
};

/** Marca ou desmarca a caixinha do cursor (Ctrl+Enter). */
export const marcarCaixa: Command = (state, dispatch) => {
  const item = itemEm(state.selection.$from);
  if (!item || item.no.type !== s.nodes['caixa']) return false;
  dispatch?.(state.tr.setNodeMarkup(state.selection.$from.before(item.fundo), undefined, { feita: !item.no.attrs['feita'] }));
  return true;
};

/** O item vai para dentro do de cima (avançar) ou para fora (recuar). */
export const avancar: Command = (state, dispatch) => {
  const item = itemEm(state.selection.$from);
  return item ? sinkListItem(item.no.type)(state, dispatch) : false;
};
export const recuar: Command = (state, dispatch) => {
  const item = itemEm(state.selection.$from);
  // o recuar no primeiro nível tira da lista: no Tab de volta isso é o Shift+Tab, então só pelo botão
  return item ? liftListItem(item.no.type)(state, dispatch) : false;
};
/** Shift+Tab só recua o item que está dentro de outro (no primeiro nível, sai do texto, como o Tab). */
const recuarDeDentro: Command = (state, dispatch) => {
  const item = itemEm(state.selection.$from);
  if (!item || !itemEm(state.doc.resolve(state.selection.$from.before(item.fundo)))) return false;
  return liftListItem(item.no.type)(state, dispatch);
};

/** Enter no item: um item novo do mesmo tipo (a caixinha nova vem desmarcada); no item vazio, sai da lista. */
const enterNoItem: Command = (state, dispatch) => {
  const item = itemEm(state.selection.$from);
  if (!item) return false;
  return splitListItem(item.no.type, item.no.type === s.nodes['caixa'] ? { feita: false } : undefined)(state, dispatch);
};

/** Enter duas vezes no fim do bloco de largura fixa sai dele (a linha vazia some). */
const sairDoFixo: Command = (state, dispatch) => {
  const { $head, empty } = state.selection;
  if (!empty || $head.parent.type !== s.nodes['fixo'] || $head.parentOffset !== $head.parent.content.size || !$head.parent.textContent.endsWith('\n')) return false;
  if (!dispatch) return true;
  const tr = state.tr.delete($head.pos - 1, $head.pos);
  return exitCode(state.apply(tr), (t) => {
    t.steps.forEach((p) => tr.step(p));
    tr.setSelection(t.selection.map(tr.doc, tr.mapping.slice(tr.steps.length)));
    dispatch(tr.scrollIntoView());
  });
};

// ---------- a tabela ----------

/** Uma tabela nova (o cabeçalho e duas linhas, duas colunas) depois do bloco do cursor; o cursor na primeira célula. */
export const inserirTabela: Command = (state, dispatch) => {
  if (isInTable(state)) return false;
  const { $from } = state.selection;
  if (!$from.parent.isTextblock) return false;
  const celulas = (tipo: string) => s.node('linha', null, [s.node(tipo), s.node(tipo)]);
  const tabela = s.node('tabela', null, [celulas('cabeca'), celulas('celula'), celulas('celula')]);
  if (!dispatch) return true;
  const tr = state.tr;
  const vazio = $from.parent.content.size === 0 && $from.parent.type === s.nodes['paragrafo'];
  let em: number;
  if (vazio) {
    em = $from.before();
    tr.replaceWith(em, $from.after(), [tabela, s.node('paragrafo')]);
  } else {
    em = $from.after();
    const ultimo = $from.index($from.depth - 1) === $from.node($from.depth - 1).childCount - 1;
    tr.insert(em, ultimo ? [tabela, s.node('paragrafo')] : [tabela]);
  }
  tr.setSelection(TextSelection.near(tr.doc.resolve(em + 3)));
  dispatch(tr.scrollIntoView());
  return true;
};

/** Enter na célula: desce à de baixo; na última linha, uma linha nova. */
const enterNaTabela: Command = (state, dispatch) => {
  if (!isInTable(state) || !(state.selection instanceof TextSelection)) return false;
  if (!dispatch) return true;
  const r = selectedRect(state);
  let tr = state.tr;
  let st = state;
  if (r.top + 1 >= r.map.height) {
    addRowAfter(state, (t) => (tr = t));
    st = state.apply(tr);
  }
  const r2 = selectedRect(st);
  const pos = r2.tableStart + r2.map.map[(r.top + 1) * r2.map.width + r.left]!;
  tr.setSelection(TextSelection.near(tr.doc.resolve(pos + 1)));
  dispatch(tr.scrollIntoView());
  return true;
};

/** Alinha a coluna do cursor (todas as células dela: o Markdown da tabela guarda o alinhamento por coluna). */
export function alinhar(a: AlinhamentoDaCelula): Command {
  return (state, dispatch) => {
    if (!isInTable(state)) return false;
    if (!dispatch) return true;
    const r = selectedRect(state);
    const tr = state.tr;
    for (let l = 0; l < r.map.height; l++) {
      const pos = r.tableStart + r.map.map[l * r.map.width + r.left]!;
      const c = tr.doc.nodeAt(pos);
      if (c) tr.setNodeMarkup(pos, undefined, { ...c.attrs, alinhamento: a });
    }
    dispatch(tr);
    return true;
  };
}

/** O alinhamento da coluna do cursor (o da célula de cima). */
export function alinhamentoDe(state: EditorState): AlinhamentoDaCelula {
  if (!isInTable(state)) return null;
  const r = selectedRect(state);
  return (state.doc.nodeAt(r.tableStart + r.map.map[r.left]!)?.attrs['alinhamento'] as AlinhamentoDaCelula) ?? null;
}

/** A coluna nova, com o alinhamento nulo; a linha nova; apagar (a última linha ou coluna apaga a tabela). */
export const tabela = {
  linhaNova: addRowAfter,
  colunaNova: addColumnAfter,
  apagarLinha: ((state, dispatch) => (selectedRect(state).map.height > 1 ? deleteRow(state, dispatch) : deleteTable(state, dispatch))) as Command,
  apagarColuna: ((state, dispatch) => (selectedRect(state).map.width > 1 ? deleteColumn(state, dispatch) : deleteTable(state, dispatch))) as Command,
  apagar: deleteTable,
} as const;

// ---------- o Markdown ao digitar ----------

function regraDeMarca(re: RegExp, tipo: MarkType): InputRule {
  return new InputRule(re, (state, m, start, end) => {
    const antes = m[1] ?? '';
    const dentro = m[2] ?? '';
    const de = start + antes.length;
    const $de = state.doc.resolve(de);
    if (!$de.parent.type.allowsMarkType(tipo)) return null;
    const marcas = tipo.create().addToSet($de.marks());
    const tr = state.tr.replaceWith(de, end, s.text(dentro, marcas));
    tr.removeStoredMark(tipo);
    return tr;
  });
}

/** `[] `, `[ ] ` ou `[x] ` no começo da linha: a caixinha (no item, ele vira caixinha; fora, uma lista de caixinhas). */
const regraDaCaixa = new InputRule(/^\[( |x|X)?\]\s$/, (state, m, start, end) => {
  const feita = (m[1] ?? '').toLowerCase() === 'x';
  const tr = state.tr.delete(start, end);
  const $p = tr.doc.resolve(start);
  const item = itemEm($p);
  if (item && $p.index(item.fundo) === 0) {
    tr.setNodeMarkup($p.before(item.fundo), s.nodes['caixa'], { feita });
    return tr;
  }
  const st = state.apply(tr);
  const feito: { tr?: Transaction } = {};
  if (!wrapInList(s.nodes['lista']!, { tipo: 'tracos' })(st, (t) => (feito.tr = t)) || !feito.tr) return null;
  feito.tr.steps.forEach((p) => tr.step(p));
  const $n = tr.doc.resolve(tr.mapping.map(start));
  const novo = itemEm($n);
  if (novo) tr.setNodeMarkup($n.before(novo.fundo), s.nodes['caixa'], { feita });
  return tr;
});

const mesmaLista = (tipo: TipoDeLista) => (_m: RegExpMatchArray, n: No) => n.attrs['tipo'] === tipo;

function regras(): Plugin {
  const l = s.nodes['lista']!;
  return inputRules({
    rules: [
      textblockTypeInputRule(/^(#{1,3})\s$/, s.nodes['titulo']!, (m) => ({ nivel: m[1]!.length })),
      textblockTypeInputRule(/^```$/, s.nodes['fixo']!),
      wrappingInputRule(/^\s*([-])\s$/, l, { tipo: 'tracos' }, mesmaLista('tracos')),
      wrappingInputRule(/^\s*([*+])\s$/, l, { tipo: 'marcadores' }, mesmaLista('marcadores')),
      wrappingInputRule(
        /^(\d{1,9})[.)]\s$/,
        l,
        (m) => ({ tipo: 'numerada', inicio: Number(m[1]) }),
        (m, n) => n.attrs['tipo'] === 'numerada' && n.childCount + (n.attrs['inicio'] as number) === Number(m[1]),
      ),
      regraDaCaixa,
      wrappingInputRule(/^\s*>\s$/, s.nodes['citacao']!),
      regraDeMarca(/(^|[^*])\*\*([^*\s](?:[^*]*[^*\s])?)\*\*$/, s.marks['negrito']!),
      regraDeMarca(/(^|[^*])\*([^*\s](?:[^*]*[^*\s])?)\*$/, s.marks['italico']!),
      regraDeMarca(/(^|[^_\p{L}\p{N}])_([^_\s](?:[^_]*[^_\s])?)_$/u, s.marks['italico']!),
      regraDeMarca(/(^|[^~])~~([^~\s](?:[^~]*[^~\s])?)~~$/, s.marks['riscado']!),
      regraDeMarca(/(^|[^`])`([^`\s](?:[^`]*[^`\s])?)`$/, s.marks['codigo']!),
    ],
  });
}

// ---------- as peças da tela ----------

/** A caixinha: a caixa de verdade (um toque marca), e o texto ao lado. */
class VistaDaCaixa implements NodeView {
  readonly dom: HTMLLIElement;
  readonly contentDOM: HTMLDivElement;
  readonly #caixa: HTMLInputElement;
  #no: No;

  constructor(no: No, view: EditorView, getPos: () => number | undefined, rotulo: string) {
    this.#no = no;
    this.dom = document.createElement('li');
    this.dom.className = 'nt-caixinha';
    const lado = document.createElement('span');
    lado.className = 'nt-caixa-lado';
    lado.contentEditable = 'false';
    this.#caixa = document.createElement('input');
    this.#caixa.type = 'checkbox';
    this.#caixa.className = 'nt-caixa';
    this.#caixa.tabIndex = -1;
    this.#caixa.setAttribute('aria-label', rotulo);
    this.#caixa.addEventListener('mousedown', (e) => e.preventDefault());
    this.#caixa.addEventListener('change', () => {
      const pos = getPos();
      if (pos === undefined || !view.editable) {
        this.#caixa.checked = this.#no.attrs['feita'] === true;
        return;
      }
      view.dispatch(view.state.tr.setNodeMarkup(pos, undefined, { feita: this.#caixa.checked }));
    });
    lado.append(this.#caixa);
    this.contentDOM = document.createElement('div');
    this.contentDOM.className = 'nt-caixa-texto';
    this.dom.append(lado, this.contentDOM);
    this.#pintar(view);
  }

  #pintar(view?: EditorView): void {
    const feita = this.#no.attrs['feita'] === true;
    this.#caixa.checked = feita;
    if (view) this.#caixa.disabled = !view.editable;
    this.dom.dataset['caixa'] = feita ? 'feita' : 'aberta';
  }

  update(no: No): boolean {
    if (no.type !== this.#no.type) return false;
    this.#no = no;
    this.#pintar();
    return true;
  }

  stopEvent(e: Event): boolean {
    return e.target === this.#caixa;
  }

  ignoreMutation(m: MutationRecord | { type: 'selection'; target: Node }): boolean {
    if (m.type === 'selection') return false;
    return !this.contentDOM.contains(m.target) || (m.type === 'attributes' && m.target === this.dom);
  }
}

/** A tabela numa caixa que rola de lado (no celular, a tabela larga não empurra a página). */
class VistaDaTabela implements NodeView {
  readonly dom: HTMLDivElement;
  readonly contentDOM: HTMLTableSectionElement;
  constructor(rotulo: string) {
    this.dom = document.createElement('div');
    this.dom.className = 'nt-tabela';
    const t = document.createElement('table');
    t.setAttribute('aria-label', rotulo);
    this.contentDOM = document.createElement('tbody');
    t.append(this.contentDOM);
    this.dom.append(t);
  }
  ignoreMutation(m: MutationRecord | { type: 'selection'; target: Node }): boolean {
    return m.type === 'attributes' && (m.target === this.dom || m.target === this.dom.firstChild);
  }
}

/** A dica da nota vazia. */
function dica(texto: string): Plugin {
  return new Plugin({
    props: {
      decorations(state) {
        const d = state.doc;
        const p = d.firstChild;
        if (d.childCount !== 1 || !p || p.type !== s.nodes['paragrafo'] || p.content.size !== 0) return null;
        return DecorationSet.create(d, [Decoration.node(0, p.nodeSize, { class: 'nt-vazio', 'data-dica': texto })]);
      },
    },
  });
}

/** O Markdown de um pedaço do documento (copiar, virar ideia); o que não fecha um documento vai como texto. */
export function markdownDoTrecho(slice: Slice): string {
  try {
    return ricoParaMarkdown(s.topNodeType.createChecked(null, slice.content));
  } catch {
    return slice.content.textBetween(0, slice.content.size, '\n', ' ');
  }
}

/** O texto puro colado: no bloco fixo, como veio; na célula, numa linha; no resto, lido como Markdown. */
function colarTexto(texto: string, $ctx: ResolvedPos): Slice {
  if ($ctx.parent.type.spec.code) return texto ? new Slice(Fragment.from(s.text(texto)), 0, 0) : Slice.empty;
  if ($ctx.parent.type.spec.tableRole) {
    const linha = texto.replace(/\r?\n/g, ' ');
    return linha ? new Slice(Fragment.from(s.text(linha)), 0, 0) : Slice.empty;
  }
  return Slice.maxOpen(markdownParaRico(texto).content);
}


// ---------- montar ----------

/**
 * Como o editor está ligado: `y` (a nota rica no núcleo, pelo `y-prosemirror`), `markdown` (a nota de antes que ainda não
 * converteu, sem internet: o editor é rico, e o que se escreve volta ao `Y.Text` como Markdown até a conversão),
 * `leitura` (quem não escreve, ou a nota com algo de uma versão mais nova) e `trancada` (sem o Yjs).
 */
export type ModoDoEditor = 'y' | 'markdown' | 'leitura' | 'trancada';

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

export interface EditorRico {
  readonly view: EditorView;
  readonly modo: ModoDoEditor;
  /** O editor só lê porque a nota tem algo de uma versão mais nova do Notas? */
  readonly maisNova: boolean;
  /** Roda um comando no editor (e devolve o foco a ele). */
  rodar(c: Command): boolean;
  /** Grava agora o que falta (o modo `markdown`). */
  gravar(): void;
  destruir(): void;
}

/** A mudança que veio de fora (o documento refeito do Yjs): não volta a ele nem conta como digitação. */
const DE_FORA = 'ekfrase:de-fora';

/** Como a nota abre (o mesmo para o editor em Markdown, N3: `leitura` lá também só lê). */
export function modoDe(o: Pick<OpcoesDoEditorRico, 'doc' | 'rica' | 'somenteLeitura'>): { readonly modo: ModoDoEditor; readonly maisNova: boolean } {
  if (!o.doc) return { modo: 'trancada', maisNova: false };
  const rica = o.rica === true || formatoDoY(o.doc.y) === 2;
  const maisNova = rica && !ricoServe(o.doc.y);
  if (o.somenteLeitura || maisNova || !o.doc.podeEscrever) return { modo: 'leitura', maisNova };
  return { modo: rica ? 'y' : 'markdown', maisNova: false };
}

export function criarEditorRico(o: OpcoesDoEditorRico): EditorRico {
  const { modo, maisNova } = modoDe(o);
  const doc = o.doc ?? null;
  const fragmento = doc ? doc.y.getXmlFragment('rico') : null;
  const inicio = modo === 'y' ? initProseMirrorDoc(fragmento!, s) : null;
  // a nota rica cujo conteúdo ainda não chegou abre com um parágrafo vazio (o que se escrever junta com o que chegar)
  const docInicial = inicio ? (s.topNodeType.createAndFill(null, inicio.doc.content) ?? s.node('doc', null, [s.node('paragrafo')])) : doc ? ricoDe(doc) : (o.inicial ?? s.node('doc', null, [s.node('paragrafo')]));
  const soLeitura = modo === 'leitura' || (modo === 'trancada' && o.somenteLeitura === true);

  const desfazer: Command = modo === 'y' ? undoCommand : desfazerComum;
  const refazer: Command = modo === 'y' ? redoCommand : refazerComum;
  const teclas = keymap({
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
  });

  /** A nota não passa de `TEXTO_MAX` (o tamanho do documento conta um pouco a mais que o texto: segura antes). */
  const limite = new Plugin({
    filterTransaction: (tr, state) =>
      !tr.docChanged || tr.getMeta(ySyncPluginKey) !== undefined || tr.getMeta(DE_FORA) === true || tr.doc.content.size <= TEXTO_MAX || tr.doc.content.size <= state.doc.content.size,
  });

  const plugins: Plugin[] = [
    ...(modo === 'y' ? [ySyncPlugin(fragmento!, { mapping: inicio!.mapping }), yUndoPlugin({ protectedNodes: new Set(['paragrafo']) })] : [history()]),
    regras(),
    teclas,
    keymap(baseKeymap),
    tableEditing({ allowTableNodeSelection: false }),
    gapCursor(),
    dica(o.t('notas.editor.dica')),
    limite,
  ];

  // o modo `markdown`: o que se escreve volta ao `Y.Text` numa pausa curta
  let pausa: ReturnType<typeof setTimeout> | null = null;
  let gravando = false;
  const gravar = () => {
    if (pausa) clearTimeout(pausa);
    pausa = null;
    if (modo !== 'markdown' || !doc) return;
    gravando = true;
    try {
      mudarTexto(doc, ricoParaMarkdown(view.state.doc));
    } catch {
      // grande demais, ou o documento fechou: fica o que já estava
    } finally {
      gravando = false;
    }
  };

  const rotuloDaCaixa = o.t('notas.editor.caixa');
  const rotuloDaTabela = o.t('notas.tabela.rotulo');
  const view: EditorView = new EditorView(o.pai, {
    state: EditorState.create({ doc: docInicial, plugins, selection: Selection.atEnd(docInicial) }),
    editable: () => !soLeitura,
    attributes: {
      class: 'nt-rico',
      role: 'textbox',
      'aria-multiline': 'true',
      'aria-label': o.t('notas.editor.rotulo'),
      'aria-readonly': String(soLeitura),
      'data-teste': 'nota-editor',
      spellcheck: 'true',
      autocapitalize: 'sentences',
    },
    nodeViews: {
      caixa: (no, v, getPos) => new VistaDaCaixa(no, v, getPos, rotuloDaCaixa),
      tabela: () => new VistaDaTabela(rotuloDaTabela),
    },
    clipboardTextParser: (texto, $ctx) => colarTexto(texto, $ctx),
    clipboardTextSerializer: (slice) => markdownDoTrecho(slice),
    dispatchTransaction(tr) {
      view.updateState(view.state.apply(tr));
      if (tr.docChanged) {
        const sync = tr.getMeta(ySyncPluginKey) as { isChangeOrigin?: boolean } | undefined;
        const daqui = sync?.isChangeOrigin !== true && tr.getMeta(DE_FORA) !== true;
        if (daqui && modo === 'markdown') {
          if (pausa) clearTimeout(pausa);
          pausa = setTimeout(gravar, 400);
        }
        o.aoMudar?.(daqui);
      }
      o.aoEstado?.();
    },
  });

  // sem o `y-prosemirror` (só lendo, ou a nota de antes): refaz o documento a cada mudança que chega, no próximo quadro
  let parar: (() => void) | null = null;
  if (doc && modo !== 'y') {
    let quadro = 0;
    const ouvir = () => {
      if (gravando || quadro) return;
      quadro = requestAnimationFrame(() => {
        quadro = 0;
        if (pausa) gravar();
        const novo = ricoDe(doc);
        if (novo.eq(view.state.doc)) return;
        const tr = view.state.tr.replaceWith(0, view.state.doc.content.size, novo.content);
        tr.setMeta(DE_FORA, true).setMeta('addToHistory', false);
        const cabe = Math.min(view.state.selection.head, tr.doc.content.size);
        tr.setSelection(Selection.near(tr.doc.resolve(cabe)));
        view.dispatch(tr);
      });
    };
    doc.y.on('update', ouvir);
    parar = () => {
      doc.y.off('update', ouvir);
      if (quadro) cancelAnimationFrame(quadro);
    };
  }

  return {
    view,
    modo,
    maisNova,
    rodar(c) {
      if (soLeitura) return false;
      const ok = c(view.state, view.dispatch, view);
      view.focus();
      return ok;
    },
    gravar,
    destruir() {
      gravar();
      parar?.();
      view.destroy();
    },
  };
}
