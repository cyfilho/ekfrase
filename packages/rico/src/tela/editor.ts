// SPDX-License-Identifier: MPL-2.0

/**
 * O EDITOR RICO (com tela) COMUM DO NOTAS E DO WRITER (W1, 18/12/2026; `docs/writer/PLANO.md` §16.2). Nasceu como o editor
 * da nota (N2; `docs/notas/PLANO.md` §11.2 e §11.3, DEC-P091) e veio para cá sem mudar: ProseMirror (MIT) sobre o esquema
 * comum (`../esquema.ts`), o que se vê é o que se tem.
 *
 * - **`criarEditorRico(opções)`** é configurável: o modo, os atalhos, as regras de digitação, os plugins a mais, as vistas dos
 *   nós, os atributos (a classe, o rótulo), como ler o documento e gravar o Markdown de volta e o limite vêm de quem chama.
 *   O Notas monta o seu em `packages/notas/src/tela/rico.ts`; a folha do Writer monta a dela na W3.
 * - **Quatro jeitos de ligar (`ModoDoEditor`):** `y`, o texto rico no núcleo (o `y-prosemirror` liga o editor ao
 *   `Y.XmlFragment` `rico`; o desfazer é o dele, que só desfaz o que esta pessoa fez); `markdown`, o texto de antes que ainda
 *   não converteu (o editor é o rico, e o que se escreve volta ao `Y.Text` em Markdown por `gravarMarkdown`); `leitura` (quem
 *   não escreve, ou o texto com algo que este esquema não conhece: o leitor do `y-prosemirror` apagaria isso do documento,
 *   então o editor mostra o que `ler` devolve e refaz a cada mudança); e `trancada` (sem o Yjs: o documento vem de fora e
 *   volta pelo `aoMudar`). `modoDe` escolhe o modo pelo documento.
 * - **O só leitura navegável pelo teclado** (W4, a folha do Writer; `navegavel`): no modo `leitura` o editor continua
 *   editável para o navegador (há cursor, Shift+Setas seleciona, dá para copiar), e `soLeituraNavegavel` recusa toda mudança no
 *   texto que venha desta pessoa; o que chega de fora entra. Sem `navegavel` (o Notas), o só leitura é o `editable: false`. A
 *   mudança que chega no modo `leitura` troca só o pedaço que mudou (`trocarPelaDiferenca`): a seleção de quem lê fica.
 * - **Os comandos** da barra e do painel Aa (`estilo`, `marca`, `lista`, `caixas`, `recuar`, `avancar`, a tabela) e
 *   `estadoDe` (o que o painel mostra ligado); as peças dos atalhos (`enterNoItem`, `sairDoFixo`, `enterNaTabela`,
 *   `recuarDeDentro`, `marcarCaixa`); **o jeito do Markdown ao digitar** (`regrasDoMarkdown`: `# `, `- `, `* `, `1. `, `[] `,
 *   `> `, três crases, `**x**`, `*x*`, `_x_`, `~~x~~`, `` `x` ``).
 * - **As peças da tela:** a caixinha de verdade (`vistaDaCaixa`), a tabela numa caixa que rola de lado (`vistaDaTabela`), a
 *   dica do texto vazio (`dica`). Colar texto puro lê o Markdown (`markdownParaRico`); copiar dá o Markdown como texto puro.
 */
import type { Documento } from '@ekfrase/sincronia';
import { baseKeymap, exitCode, setBlockType, toggleMark, wrapIn } from 'prosemirror-commands';
import { history, redo as refazerComum, undo as desfazerComum } from 'prosemirror-history';
import { InputRule, inputRules, textblockTypeInputRule, wrappingInputRule } from 'prosemirror-inputrules';
import { keymap } from 'prosemirror-keymap';
import { Fragment, Slice, type MarkType, type Node as No, type ResolvedPos } from 'prosemirror-model';
import { liftListItem, sinkListItem, splitListItem, wrapInList } from 'prosemirror-schema-list';
import { EditorState, Plugin, PluginKey, Selection, TextSelection, type Command, type Transaction } from 'prosemirror-state';
import { liftTarget } from 'prosemirror-transform';
import { addColumnAfter, addRowAfter, deleteColumn, deleteRow, deleteTable, isInTable, selectedRect } from 'prosemirror-tables';
import { Decoration, DecorationSet, EditorView, type NodeView, type NodeViewConstructor } from 'prosemirror-view';
import { initProseMirrorDoc, redoCommand, undoCommand, ySyncPlugin, ySyncPluginKey, yUndoPlugin } from 'y-prosemirror';
import { esquemaDasNotas as s, type AlinhamentoDaCelula, type TipoDeLista } from '../esquema.ts';
import { markdownParaRico, ricoParaMarkdown } from '../markdown.ts';
import { formatoDoY, ricoServe } from '../yjs.ts';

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
export const recuarDeDentro: Command = (state, dispatch) => {
  const item = itemEm(state.selection.$from);
  if (!item || !itemEm(state.doc.resolve(state.selection.$from.before(item.fundo)))) return false;
  return liftListItem(item.no.type)(state, dispatch);
};

/** Enter no item: um item novo do mesmo tipo (a caixinha nova vem desmarcada); no item vazio, sai da lista. */
export const enterNoItem: Command = (state, dispatch) => {
  const item = itemEm(state.selection.$from);
  if (!item) return false;
  return splitListItem(item.no.type, item.no.type === s.nodes['caixa'] ? { feita: false } : undefined)(state, dispatch);
};

/** Enter duas vezes no fim do bloco de largura fixa sai dele (a linha vazia some). */
export const sairDoFixo: Command = (state, dispatch) => {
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
export const enterNaTabela: Command = (state, dispatch) => {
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

/** O que as regras do Markdown ao digitar deixam de fora (a folha do Writer não cria título, bloco fixo, caixinha nem código). */
export interface OpcoesDasRegras {
  readonly titulos?: boolean;
  readonly fixo?: boolean;
  readonly caixas?: boolean;
  readonly codigo?: boolean;
}

/**
 * As regras do Markdown ao digitar (as do Notas, §11.3 de lá): o título, o bloco fixo, as listas, a caixinha, a citação e as
 * marcas. Sem opções, todas (o Notas); a folha do Writer (W3) tira o título, o bloco fixo, a caixinha e o código.
 */
export function regrasDoMarkdown(o: OpcoesDasRegras = {}): InputRule[] {
  const l = s.nodes['lista']!;
  const com = <T,>(sim: boolean | undefined, r: T): T[] => (sim === false ? [] : [r]);
  return [
    ...com(o.titulos, textblockTypeInputRule(/^(#{1,3})\s$/, s.nodes['titulo']!, (m) => ({ nivel: m[1]!.length }))),
    ...com(o.fixo, textblockTypeInputRule(/^```$/, s.nodes['fixo']!)),
    wrappingInputRule(/^\s*([-])\s$/, l, { tipo: 'tracos' }, mesmaLista('tracos')),
    wrappingInputRule(/^\s*([*+])\s$/, l, { tipo: 'marcadores' }, mesmaLista('marcadores')),
    wrappingInputRule(
      /^(\d{1,9})[.)]\s$/,
      l,
      (m) => ({ tipo: 'numerada', inicio: Number(m[1]) }),
      (m, n) => n.attrs['tipo'] === 'numerada' && n.childCount + (n.attrs['inicio'] as number) === Number(m[1]),
    ),
    ...com(o.caixas, regraDaCaixa),
    wrappingInputRule(/^\s*>\s$/, s.nodes['citacao']!),
    regraDeMarca(/(^|[^*])\*\*([^*\s](?:[^*]*[^*\s])?)\*\*$/, s.marks['negrito']!),
    regraDeMarca(/(^|[^*])\*([^*\s](?:[^*]*[^*\s])?)\*$/, s.marks['italico']!),
    regraDeMarca(/(^|[^_\p{L}\p{N}])_([^_\s](?:[^_]*[^_\s])?)_$/u, s.marks['italico']!),
    regraDeMarca(/(^|[^~])~~([^~\s](?:[^~]*[^~\s])?)~~$/, s.marks['riscado']!),
    ...com(o.codigo, regraDeMarca(/(^|[^`])`([^`\s](?:[^`]*[^`\s])?)`$/, s.marks['codigo']!)),
  ];
}

// ---------- a citação e a quebra de cena (a folha do Writer, W3) ----------

/** A profundidade da citação mais de fora em volta da seleção (0: fora de citação). */
function fundoDaCitacao($p: ResolvedPos): number {
  for (let d = 1; d <= $p.depth; d++) if ($p.node(d).type === s.nodes['citacao']) return d;
  return 0;
}

/** O cursor está numa citação? */
export const naCitacao = (state: EditorState): boolean => fundoDaCitacao(state.selection.$from) > 0;

/** Tira da citação os blocos da seleção (tudo o que ela tinha volta ao nível de fora). */
const tirarDaCitacao: Command = (state, dispatch) => {
  const { $from, $to } = state.selection;
  const d = fundoDaCitacao($from);
  if (!d) return false;
  const range = $from.blockRange($to, (n) => n.type === s.nodes['citacao']);
  const alvo = range ? liftTarget(range) : null;
  if (!range || alvo === null) return false;
  dispatch?.(state.tr.lift(range, alvo).scrollIntoView());
  return true;
};

/** A citação: os blocos da seleção entram numa (ou saem dela, se já estão). */
export const alternarCitacao: Command = (state, dispatch) => (naCitacao(state) ? tirarDaCitacao(state, dispatch) : wrapIn(s.nodes['citacao']!)(state, dispatch));

/** O Corpo da folha: fora da citação (se estava) e o bloco como parágrafo (um título que veio de fora volta a ser texto). */
export const corpo: Command = (state, dispatch) => {
  let st = state;
  const tr = state.tr;
  if (naCitacao(st) && tirarDaCitacao(st, (t) => t.steps.forEach((p) => tr.step(p)))) st = state.apply(tr);
  estilo('corpo', false)(st, (t) => {
    t.steps.forEach((p) => tr.step(p));
    st = state.apply(tr);
  });
  if (!tr.docChanged) return estadoDe(state).estilo === 'corpo';
  dispatch?.(tr.scrollIntoView());
  return true;
};

/**
 * A quebra de cena (a `regua`, `---` no Markdown) depois do bloco do cursor; o bloco vazio dá lugar a ela. Sempre há um
 * parágrafo depois, onde o cursor fica (continuar escrevendo a cena seguinte).
 */
export const inserirRegua: Command = (state, dispatch) => {
  const { $from } = state.selection;
  if (!$from.parent.isTextblock || $from.parent.type.spec.code || isInTable(state)) return false;
  if (!dispatch) return true;
  const tr = state.tr;
  const vazio = $from.parent.type === s.nodes['paragrafo'] && $from.parent.content.size === 0;
  const em = vazio ? $from.before() : $from.after();
  const depois = tr.doc.resolve(vazio ? $from.after() : em).nodeAfter;
  const pedacos = depois && depois.type === s.nodes['paragrafo'] ? [s.node('regua')] : [s.node('regua'), s.node('paragrafo')];
  if (vazio) tr.replaceWith(em, $from.after(), pedacos);
  else tr.insert(em, pedacos);
  tr.setSelection(TextSelection.near(tr.doc.resolve(em + 1 + 1)));
  dispatch(tr.scrollIntoView());
  return true;
};

/** O texto de uma linha que vira quebra de cena ao apertar Enter: `***`, `* * *`, `___`, `---` (ou `—-`, depois do travessão). */
const LINHA_DE_QUEBRA = /^(?:(?:\*\s*){3,}|(?:_\s*){3,}|(?:-\s*){3,}|—-+)$/;

/** Enter numa linha que é só `***` (ou `---`, `___`), no primeiro nível: a linha vira a quebra de cena. */
export const reguaAoEnter: Command = (state, dispatch) => {
  const { $from, empty } = state.selection;
  if (!empty || $from.depth !== 1 || $from.parent.type !== s.nodes['paragrafo'] || !LINHA_DE_QUEBRA.test($from.parent.textContent.trim())) return false;
  if (!dispatch) return true;
  const em = $from.before();
  const fim = $from.after();
  const depois = state.doc.resolve(fim).nodeAfter;
  const pedacos = depois && depois.type === s.nodes['paragrafo'] && depois.content.size === 0 ? [s.node('regua')] : [s.node('regua'), s.node('paragrafo')];
  const tr = state.tr.replaceWith(em, fim, pedacos);
  tr.setSelection(TextSelection.near(tr.doc.resolve(em + 2)));
  dispatch(tr.scrollIntoView());
  return true;
};

// ---------- as peças da tela ----------

/** A caixinha: a caixa de verdade (um toque marca), e o texto ao lado. As classes levam o `prefixo` de quem chama. */
class VistaDaCaixa implements NodeView {
  readonly dom: HTMLLIElement;
  readonly contentDOM: HTMLDivElement;
  readonly #caixa: HTMLInputElement;
  #no: No;

  constructor(no: No, view: EditorView, getPos: () => number | undefined, rotulo: string, prefixo: string) {
    this.#no = no;
    this.dom = document.createElement('li');
    this.dom.className = `${prefixo}caixinha`;
    const lado = document.createElement('span');
    lado.className = `${prefixo}caixa-lado`;
    lado.contentEditable = 'false';
    this.#caixa = document.createElement('input');
    this.#caixa.type = 'checkbox';
    this.#caixa.className = `${prefixo}caixa`;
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
    this.contentDOM.className = `${prefixo}caixa-texto`;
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

/** A vista da caixinha (`caixa`), com o rótulo dela e o prefixo das classes (`nt-` no Notas). */
export function vistaDaCaixa(rotulo: string, prefixo: string): NodeViewConstructor {
  return (no, v, getPos) => new VistaDaCaixa(no, v, getPos, rotulo, prefixo);
}

/** A tabela numa caixa que rola de lado (no celular, a tabela larga não empurra a página). */
class VistaDaTabela implements NodeView {
  readonly dom: HTMLDivElement;
  readonly contentDOM: HTMLTableSectionElement;
  constructor(rotulo: string, prefixo: string) {
    this.dom = document.createElement('div');
    this.dom.className = `${prefixo}tabela`;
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

/** A vista da tabela (`tabela`), com o rótulo dela e o prefixo da classe. */
export function vistaDaTabela(rotulo: string, prefixo: string): NodeViewConstructor {
  return () => new VistaDaTabela(rotulo, prefixo);
}

/** A dica do texto vazio (um parágrafo só, sem nada): a `classe` e o `data-dica` no parágrafo. */
export function dica(texto: string, classe: string): Plugin {
  return new Plugin({
    props: {
      decorations(state) {
        const d = state.doc;
        const p = d.firstChild;
        if (d.childCount !== 1 || !p || p.type !== s.nodes['paragrafo'] || p.content.size !== 0) return null;
        return DecorationSet.create(d, [Decoration.node(0, p.nodeSize, { class: classe, 'data-dica': texto })]);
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
export function colarTexto(texto: string, $ctx: ResolvedPos): Slice {
  if ($ctx.parent.type.spec.code) return texto ? new Slice(Fragment.from(s.text(texto)), 0, 0) : Slice.empty;
  if ($ctx.parent.type.spec.tableRole) {
    const linha = texto.replace(/\r?\n/g, ' ');
    return linha ? new Slice(Fragment.from(s.text(linha)), 0, 0) : Slice.empty;
  }
  return Slice.maxOpen(markdownParaRico(texto).content);
}

// ---------- o só leitura navegável (W4) ----------

/**
 * O só leitura que deixa navegar (W4, `docs/writer/PLANO.md` §16.4): toda transação que muda o texto é recusada, menos a
 * que chega do Yjs (o `y-prosemirror`) ou de fora (`DE_FORA`: o documento relido no modo `leitura`). A seleção anda. As
 * entradas do navegador que mexeriam no texto (digitar, colar, soltar, recortar) nem chegam a virar transação; o que
 * escapar (uma composição do teclado do celular) vira uma transação recusada, e o ProseMirror redesenha o que o navegador
 * mudou.
 *
 * Liga e desliga sem montar o editor de novo (`ligarSoLeitura`): quem escrevia e passou a só ler (o papel mudou) continua no
 * mesmo editor, com o mesmo cursor; `lendo(state)` diz se está ligado.
 */
export function soLeituraNavegavel(ligado = true): Plugin<boolean> {
  const engolir = (v: EditorView, e: Event): boolean => {
    if (!lendo(v.state)) return false;
    if (e.cancelable) e.preventDefault();
    return true;
  };
  return new Plugin<boolean>({
    key: chaveDaLeitura,
    state: {
      init: () => ligado,
      apply: (tr, v) => (tr.getMeta(chaveDaLeitura) as boolean | undefined) ?? v,
    },
    filterTransaction: (tr, state) => !tr.docChanged || veioDeFora(tr) || !lendo(state),
    props: {
      handleTextInput: (v) => lendo(v.state),
      handlePaste: (v) => lendo(v.state),
      handleDrop: (v) => lendo(v.state),
      handleDOMEvents: { beforeinput: engolir, cut: engolir, dragstart: engolir },
    },
  });
}

const chaveDaLeitura = new PluginKey<boolean>('so-leitura-navegavel');

/** O só leitura navegável está ligado neste estado? */
export const lendo = (state: EditorState): boolean => chaveDaLeitura.getState(state) === true;

/** A transação que liga ou desliga o só leitura navegável. */
export const ligarSoLeitura = (state: EditorState, ligado: boolean): Transaction => state.tr.setMeta(chaveDaLeitura, ligado).setMeta('addToHistory', false);

/**
 * A transação que leva o documento de `state` a `novo` trocando só o pedaço que difere (o começo e o fim iguais ficam), para
 * a seleção e os enfeites seguirem pelo mapeamento. `null` se nada mudou. Se a troca do meio não der o mesmo documento (um
 * pedaço que não se encaixa), troca tudo.
 */
export function trocarPelaDiferenca(state: EditorState, novo: No): Transaction | null {
  const velho = state.doc;
  const inicio = velho.content.findDiffStart(novo.content);
  if (inicio === null) return null;
  const tr = state.tr;
  try {
    const fim = velho.content.findDiffEnd(novo.content);
    if (!fim) throw new Error('sem fim');
    let { a: fimA, b: fimB } = fim;
    // o começo e o fim iguais se cruzam (uma letra repetida): recua o fim
    const sobra = inicio - Math.min(fimA, fimB);
    if (sobra > 0) {
      fimA += sobra;
      fimB += sobra;
    }
    tr.replace(inicio, fimA, novo.slice(inicio, fimB));
    if (!tr.doc.eq(novo)) throw new Error('não deu o mesmo');
  } catch {
    const todo = state.tr.replaceWith(0, velho.content.size, novo.content);
    const cabe = Math.min(state.selection.head, todo.doc.content.size);
    return todo.setSelection(Selection.near(todo.doc.resolve(cabe)));
  }
  return tr;
}

// ---------- montar ----------

/**
 * Como o editor está ligado: `y` (o texto rico no núcleo, pelo `y-prosemirror`), `markdown` (o texto de antes que ainda não
 * converteu: o editor é rico, e o que se escreve volta ao `Y.Text` como Markdown até a conversão), `leitura` (quem não
 * escreve, ou o texto com algo de uma versão mais nova) e `trancada` (sem o Yjs).
 */
export type ModoDoEditor = 'y' | 'markdown' | 'leitura' | 'trancada';

/** O que o `modoDe` olha: o documento, se quem o lista já sabe que é rico (o conteúdo pode não ter chegado) e se só lê. */
export interface DocDoEditor {
  /** O documento no núcleo. Sem ele, a trancada. */
  readonly doc?: Documento;
  /** Quem lista (o caderno, o item da cena) já diz que o texto é rico. */
  readonly rica?: boolean;
  readonly somenteLeitura?: boolean;
}

/** Como o texto abre (o mesmo para o editor em Markdown do Notas, N3: `leitura` lá também só lê). */
export function modoDe(o: DocDoEditor): { readonly modo: ModoDoEditor; readonly maisNova: boolean } {
  if (!o.doc) return { modo: 'trancada', maisNova: false };
  const rica = o.rica === true || formatoDoY(o.doc.y) === 2;
  const maisNova = rica && !ricoServe(o.doc.y);
  if (o.somenteLeitura || maisNova || !o.doc.podeEscrever) return { modo: 'leitura', maisNova };
  return { modo: rica ? 'y' : 'markdown', maisNova: false };
}

export interface OpcoesDoEditorRico {
  readonly pai: HTMLElement;
  /** Como ligar (o `modoDe` diz o de um documento). */
  readonly modo: ModoDoEditor;
  /** O documento no núcleo (os modos `y`, `markdown` e `leitura`). */
  readonly doc?: Documento;
  /** O documento de começo sem o núcleo (a trancada). */
  readonly inicial?: No;
  /** Na trancada: só ler. */
  readonly somenteLeitura?: boolean;
  /** O documento rico lido do núcleo (os modos `markdown` e `leitura`; o Notas usa o `ricoDe`). */
  readonly ler: (doc: Documento) => No;
  /** Grava o Markdown de volta no documento (o modo `markdown`; o Notas usa o `mudarTexto`). */
  readonly gravarMarkdown: (doc: Documento, texto: string) => void;
  /** O maior tamanho do documento (o `content.size`, que conta um pouco a mais que o texto). */
  readonly limite: number;
  /** Os atalhos; o desfazer e o refazer do modo vêm prontos (no modo `y`, os do `y-prosemirror`). */
  readonly atalhos: (c: { readonly desfazer: Command; readonly refazer: Command }) => Readonly<Record<string, Command>>;
  /** As regras de digitação (o `regrasDoMarkdown()`, ou outras). */
  readonly regras: readonly InputRule[];
  /** Os plugins a mais, depois dos atalhos (a tabela, o cursor entre blocos, a dica…). */
  readonly plugins?: readonly Plugin[];
  /** As vistas dos nós (a caixinha, a tabela). */
  readonly vistas?: Readonly<Record<string, NodeViewConstructor>>;
  /**
   * W4: no só leitura (o modo `leitura`, ou a trancada que só lê), deixar navegar pelo teclado e selecionar
   * (`soLeituraNavegavel`) em vez do `editable: false`. O Writer usa (o comentador seleciona para comentar); o Notas não.
   */
  readonly navegavel?: boolean;
  /** Os atributos do elemento que se edita (a classe, o `role`, o rótulo…); o `aria-readonly` é posto aqui. */
  readonly atributos: Readonly<Record<string, string>>;
  /** O documento mudou (`daqui`: esta pessoa, aqui; senão, chegou de fora). */
  readonly aoMudar?: (daqui: boolean) => void;
  /** A seleção ou o documento mudaram (o painel Aa se redesenha). */
  readonly aoEstado?: () => void;
}

export interface EditorRico {
  readonly view: EditorView;
  readonly modo: ModoDoEditor;
  /** Roda um comando no editor (e devolve o foco a ele). */
  rodar(c: Command): boolean;
  /** Grava agora o que falta (o modo `markdown`). */
  gravar(): void;
  /**
   * W4: liga ou desliga o só leitura navegável sem montar de novo (só com `navegavel`). Devolve `false` quando não dá: sem
   * `navegavel`, ou para voltar a escrever num editor que abriu no modo `leitura` (sem o `y-prosemirror`: monte de novo).
   */
  somenteLeitura(sim: boolean): boolean;
  destruir(): void;
}

/** A mudança que veio de fora (o documento refeito do Yjs): não volta a ele nem conta como digitação. */
export const DE_FORA = 'ekfrase:de-fora';

/** A transação chegou de fora (W4): do Yjs pelo `y-prosemirror`, ou o documento relido no modo `leitura` (`DE_FORA`). */
export const veioDeFora = (tr: Transaction): boolean => tr.getMeta(ySyncPluginKey) !== undefined || tr.getMeta(DE_FORA) === true;

export function criarEditorRico(o: OpcoesDoEditorRico): EditorRico {
  const { modo } = o;
  const doc = o.doc ?? null;
  const fragmento = doc ? doc.y.getXmlFragment('rico') : null;
  const inicio = modo === 'y' ? initProseMirrorDoc(fragmento!, s) : null;
  // o texto rico cujo conteúdo ainda não chegou abre com um parágrafo vazio (o que se escrever junta com o que chegar)
  const docInicial = inicio ? (s.topNodeType.createAndFill(null, inicio.doc.content) ?? s.node('doc', null, [s.node('paragrafo')])) : doc ? o.ler(doc) : (o.inicial ?? s.node('doc', null, [s.node('paragrafo')]));
  const soLeitura = modo === 'leitura' || (modo === 'trancada' && o.somenteLeitura === true);
  const navegavel = soLeitura && o.navegavel === true;

  // só lendo, o desfazer não roda (o do `y-prosemirror` mexe no Yjs direto, por fora das transações)
  const desfazer: Command = (st, d, v) => (lendo(st) ? true : (modo === 'y' ? undoCommand : desfazerComum)(st, d, v));
  const refazer: Command = (st, d, v) => (lendo(st) ? true : (modo === 'y' ? redoCommand : refazerComum)(st, d, v));

  /** O texto não passa do `limite` (o tamanho do documento conta um pouco a mais que o texto: segura antes). */
  const limite = new Plugin({
    filterTransaction: (tr, state) =>
      !tr.docChanged || tr.getMeta(ySyncPluginKey) !== undefined || tr.getMeta(DE_FORA) === true || tr.doc.content.size <= o.limite || tr.doc.content.size <= state.doc.content.size,
  });

  const plugins: Plugin[] = [
    ...(modo === 'y' ? [ySyncPlugin(fragmento!, { mapping: inicio!.mapping }), yUndoPlugin({ protectedNodes: new Set(['paragrafo']) })] : [history()]),
    inputRules({ rules: [...o.regras] }),
    keymap({ ...o.atalhos({ desfazer, refazer }) }),
    keymap(baseKeymap),
    ...(o.plugins ?? []),
    limite,
    // com `navegavel`, o só leitura fica sempre à mão (desligado para quem escreve), para ligar sem montar de novo
    ...(o.navegavel === true ? [soLeituraNavegavel(soLeitura)] : []),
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
      o.gravarMarkdown(doc, ricoParaMarkdown(view.state.doc));
    } catch {
      // grande demais, ou o documento fechou: fica o que já estava
    } finally {
      gravando = false;
    }
  };

  const view: EditorView = new EditorView(o.pai, {
    state: EditorState.create({ doc: docInicial, plugins, selection: Selection.atEnd(docInicial) }),
    editable: () => !soLeitura || navegavel,
    // navegável só lendo: o teclado do celular não abre ao tocar no texto
    attributes: (st) => {
      const so = soLeitura && !navegavel ? true : lendo(st);
      return { ...o.atributos, 'aria-readonly': String(so), ...(so && o.navegavel === true ? { inputmode: 'none' } : {}) };
    },
    nodeViews: { ...(o.vistas ?? {}) },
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

  // sem o `y-prosemirror` (só lendo, ou o texto de antes): refaz o documento a cada mudança que chega, no próximo quadro
  let parar: (() => void) | null = null;
  if (doc && modo !== 'y') {
    let quadro = 0;
    const ouvir = () => {
      if (gravando || quadro) return;
      quadro = requestAnimationFrame(() => {
        quadro = 0;
        if (pausa) gravar();
        const novo = o.ler(doc);
        // só o pedaço que mudou: a seleção de quem lê (e os enfeites: cursores, comentários) segue o mapeamento
        const tr = trocarPelaDiferenca(view.state, novo);
        if (!tr) return;
        view.dispatch(tr.setMeta(DE_FORA, true).setMeta('addToHistory', false));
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
    rodar(c) {
      if (soLeitura || lendo(view.state)) return false;
      const ok = c(view.state, view.dispatch, view);
      view.focus();
      return ok;
    },
    gravar,
    somenteLeitura(sim) {
      if (o.navegavel !== true || (!sim && soLeitura)) return false;
      if (lendo(view.state) !== sim) view.dispatch(ligarSoLeitura(view.state, sim));
      return true;
    },
    destruir() {
      gravar();
      parar?.();
      view.destroy();
    },
  };
}
