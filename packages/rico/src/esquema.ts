// SPDX-License-Identifier: MPL-2.0

/**
 * O ESQUEMA DO TEXTO RICO DAS NOTAS (N1; `docs/notas/PLANO.md` §11.2, DEC-P091). ProseMirror, sem tela: o núcleo o usa para
 * ler e gravar a nota `formato: 2` (o `Y.XmlFragment` `rico`, no formato do `y-prosemirror`), e a tela (N2) monta o editor
 * em cima dele. Desde a W1 (18/12/2026, `docs/writer/PLANO.md` §16.2) mora no pacote comum `@ekfrase/rico`: é também o
 * esquema da cena rica do Writer (`esquemaRico` é o mesmo esquema).
 *
 * - Blocos: `paragrafo` (Corpo), `titulo` (`nivel` 1 a 3: Título, Cabeçalho, Subtítulo), `fixo` (Largura fixa: um bloco de
 *   código, sem destaque de linguagem; o `info` só guarda o que vinha depois das crases), `lista` (`tipo` `marcadores` |
 *   `tracos` | `numerada`, e o `inicio` da numerada) com `item` e `caixa` (`feita`), `tabela` (`linha`, `cabeca` e `celula`,
 *   com o `tableRole` do `prosemirror-tables`; a célula só com texto de uma linha), `citacao` e `regua`.
 * - Marcas: `negrito`, `italico`, `sublinhado`, `riscado`, `codigo` e `link`.
 * - **Regra:** nada entra aqui sem uma forma em Markdown (`markdown.ts`). O `colspan`, o `rowspan` e o `colwidth` das células
 *   existem só porque o `prosemirror-tables` os pede; a tela não junta células, e o Markdown as escreve uma a uma.
 *
 * O que vem de fora (o `Y.XmlFragment` de outro aparelho, o `rico` de um `.ekfr`) passa por `docDeJson`: o que não serve ao
 * esquema não vira exceção; o texto fica, em parágrafos simples.
 */
import { Node as No, Schema, type AttributeSpec, type DOMOutputSpec, type MarkSpec, type NodeSpec } from 'prosemirror-model';

export type { No };

export const TIPOS_DE_LISTA = ['marcadores', 'tracos', 'numerada'] as const;
export type TipoDeLista = (typeof TIPOS_DE_LISTA)[number];
export const ALINHAMENTOS = ['esquerda', 'centro', 'direita'] as const;
export type AlinhamentoDaCelula = (typeof ALINHAMENTOS)[number] | null;
/** O maior número de começo de uma lista numerada (o do Markdown: nove algarismos). */
export const INICIO_MAX = 999_999_999;

const umDe =
  (lista: readonly unknown[], nome: string) =>
  (v: unknown): void => {
    if (!lista.includes(v)) throw new RangeError(nome);
  };
const inteiro =
  (min: number, max: number, nome: string) =>
  (v: unknown): void => {
    if (typeof v !== 'number' || !Number.isInteger(v) || v < min || v > max) throw new RangeError(nome);
  };
/** O endereço de um link: sem controle, e o esquema (se houver) só os que não rodam nada. */
export function linkSeguro(href: unknown): href is string {
  if (typeof href !== 'string' || href.length === 0 || href.length > 2048 || /[\u0000-\u001f\u007f]/.test(href)) return false;
  const esq = /^([a-z][a-z0-9+.-]*):/i.exec(href);
  return !esq || ['http', 'https', 'mailto', 'tel'].includes(esq[1]!.toLowerCase());
}

const ATRIBUTOS_DA_CELULA: Record<string, AttributeSpec> = {
  colspan: { default: 1, validate: inteiro(1, 1, 'colspan') },
  rowspan: { default: 1, validate: inteiro(1, 1, 'rowspan') },
  colwidth: { default: null },
  alinhamento: { default: null, validate: umDe([...ALINHAMENTOS, null], 'alinhamento') },
};
const estiloDaCelula = (n: No): Record<string, string> => {
  const a = n.attrs['alinhamento'] as AlinhamentoDaCelula;
  return a ? { style: `text-align: ${a === 'esquerda' ? 'left' : a === 'centro' ? 'center' : 'right'}` } : {};
};
const alinhamentoDoDom = (el: HTMLElement): AlinhamentoDaCelula => {
  const a = el.style?.textAlign;
  return a === 'left' ? 'esquerda' : a === 'center' ? 'centro' : a === 'right' ? 'direita' : null;
};

const nos: Record<string, NodeSpec> = {
  doc: { content: 'bloco+' },
  paragrafo: { group: 'bloco', content: 'inline*', parseDOM: [{ tag: 'p' }], toDOM: (): DOMOutputSpec => ['p', 0] },
  titulo: {
    group: 'bloco',
    content: 'inline*',
    defining: true,
    attrs: { nivel: { default: 1, validate: inteiro(1, 3, 'nivel') } },
    parseDOM: [1, 2, 3, 4, 5, 6].map((n) => ({ tag: `h${n}`, attrs: { nivel: Math.min(n, 3) } })),
    toDOM: (n): DOMOutputSpec => [`h${n.attrs['nivel'] as number}`, 0],
  },
  fixo: {
    group: 'bloco',
    content: 'text*',
    marks: '',
    code: true,
    defining: true,
    attrs: { info: { default: '', validate: 'string' } },
    parseDOM: [{ tag: 'pre', preserveWhitespace: 'full' }],
    toDOM: (): DOMOutputSpec => ['pre', ['code', 0]],
  },
  citacao: { group: 'bloco', content: 'bloco+', defining: true, parseDOM: [{ tag: 'blockquote' }], toDOM: (): DOMOutputSpec => ['blockquote', 0] },
  regua: { group: 'bloco', parseDOM: [{ tag: 'hr' }], toDOM: (): DOMOutputSpec => ['hr'] },
  lista: {
    group: 'bloco',
    content: '(item | caixa)+',
    attrs: {
      tipo: { default: 'tracos', validate: umDe(TIPOS_DE_LISTA, 'tipo') },
      inicio: { default: 1, validate: inteiro(0, INICIO_MAX, 'inicio') },
    },
    parseDOM: [
      { tag: 'ol', getAttrs: (el) => ({ tipo: 'numerada', inicio: Math.min(INICIO_MAX, Math.max(0, Number((el as HTMLElement).getAttribute('start') ?? 1) || 1)) }) },
      { tag: 'ul', getAttrs: (el) => ({ tipo: (el as HTMLElement).getAttribute('data-tipo') === 'marcadores' ? 'marcadores' : 'tracos' }) },
    ],
    toDOM: (n): DOMOutputSpec =>
      n.attrs['tipo'] === 'numerada' ? ['ol', { start: String(n.attrs['inicio']), 'data-tipo': 'numerada' }, 0] : ['ul', { 'data-tipo': n.attrs['tipo'] as string }, 0],
  },
  item: { content: 'paragrafo bloco*', defining: true, parseDOM: [{ tag: 'li', priority: 40 }], toDOM: (): DOMOutputSpec => ['li', 0] },
  caixa: {
    content: 'paragrafo bloco*',
    defining: true,
    attrs: { feita: { default: false, validate: 'boolean' } },
    parseDOM: [{ tag: 'li[data-caixa]', priority: 60, getAttrs: (el) => ({ feita: (el as HTMLElement).getAttribute('data-caixa') === 'feita' }) }],
    toDOM: (n): DOMOutputSpec => ['li', { 'data-caixa': n.attrs['feita'] ? 'feita' : 'aberta' }, 0],
  },
  tabela: { group: 'bloco', content: 'linha+', tableRole: 'table', isolating: true, parseDOM: [{ tag: 'table' }], toDOM: (): DOMOutputSpec => ['table', ['tbody', 0]] },
  linha: { content: '(cabeca | celula)+', tableRole: 'row', parseDOM: [{ tag: 'tr' }], toDOM: (): DOMOutputSpec => ['tr', 0] },
  cabeca: {
    content: 'inline*',
    tableRole: 'header_cell',
    isolating: true,
    attrs: ATRIBUTOS_DA_CELULA,
    parseDOM: [{ tag: 'th', getAttrs: (el) => ({ alinhamento: alinhamentoDoDom(el as HTMLElement) }) }],
    toDOM: (n): DOMOutputSpec => ['th', estiloDaCelula(n), 0],
  },
  celula: {
    content: 'inline*',
    tableRole: 'cell',
    isolating: true,
    attrs: ATRIBUTOS_DA_CELULA,
    parseDOM: [{ tag: 'td', getAttrs: (el) => ({ alinhamento: alinhamentoDoDom(el as HTMLElement) }) }],
    toDOM: (n): DOMOutputSpec => ['td', estiloDaCelula(n), 0],
  },
  text: { group: 'inline' },
};

const marcas: Record<string, MarkSpec> = {
  negrito: { parseDOM: [{ tag: 'strong' }, { tag: 'b' }], toDOM: (): DOMOutputSpec => ['strong', 0] },
  italico: { parseDOM: [{ tag: 'em' }, { tag: 'i' }], toDOM: (): DOMOutputSpec => ['em', 0] },
  sublinhado: { parseDOM: [{ tag: 'u' }], toDOM: (): DOMOutputSpec => ['u', 0] },
  riscado: { parseDOM: [{ tag: 's' }, { tag: 'del' }, { tag: 'strike' }], toDOM: (): DOMOutputSpec => ['s', 0] },
  codigo: { parseDOM: [{ tag: 'code' }], toDOM: (): DOMOutputSpec => ['code', 0] },
  link: {
    attrs: {
      href: {
        validate: (v: unknown) => {
          if (!linkSeguro(v)) throw new RangeError('href');
        },
      },
      title: { default: null },
    },
    inclusive: false,
    parseDOM: [{ tag: 'a[href]', getAttrs: (el) => (linkSeguro((el as HTMLElement).getAttribute('href')) ? { href: (el as HTMLElement).getAttribute('href'), title: (el as HTMLElement).getAttribute('title') } : false) }],
    toDOM: (m): DOMOutputSpec => ['a', { href: m.attrs['href'] as string, ...(m.attrs['title'] ? { title: m.attrs['title'] as string } : {}), rel: 'noopener noreferrer nofollow' }, 0],
  },
};

/** O esquema das notas ricas. */
export const esquemaDasNotas = new Schema({ nodes: nos, marks: marcas });
/** O mesmo esquema, pelo nome do pacote comum (a nota rica e a cena rica do Writer). */
export const esquemaRico = esquemaDasNotas;

/** A nota vazia: um parágrafo sem nada (o que a nota nova guarda, para dois aparelhos não criarem dois). */
export function docVazio(): No {
  return esquemaDasNotas.node('doc', null, [esquemaDasNotas.node('paragrafo')]);
}

/** O documento em JSON (o do ProseMirror). */
export type JsonDoRico = { readonly type: string; readonly [k: string]: unknown };

/**
 * O documento a partir do JSON do ProseMirror, conferido contra o esquema (o conteúdo, as marcas e os atributos). O que
 * não serve não vira exceção: com `estrito`, `null`; sem ele, o texto que der para tirar, em parágrafos simples (nada se
 * perde para quem lê, mesmo de um esquema mais novo).
 */
export function docDeJson(json: unknown, o: { readonly estrito?: boolean } = {}): No | null {
  try {
    const doc = No.fromJSON(esquemaDasNotas, json);
    if (doc.type !== esquemaDasNotas.topNodeType) throw new RangeError('doc');
    doc.check();
    return doc;
  } catch {
    if (o.estrito) return null;
    const linhas: string[] = [];
    textoDoJson(json, linhas, 0);
    return docDeLinhas(linhas);
  }
}

/** Um documento só de parágrafos, um por linha. */
export function docDeLinhas(linhas: readonly string[]): No {
  const s = esquemaDasNotas;
  const ps = linhas.map((l) => s.node('paragrafo', null, l ? [s.text(l)] : []));
  return s.node('doc', null, ps.length ? ps : [s.node('paragrafo')]);
}

/** O texto de um JSON qualquer: uma linha por nó que tem texto direto (para não perder nada do que não serve). */
function textoDoJson(json: unknown, linhas: string[], fundo: number): void {
  if (fundo > 64 || typeof json !== 'object' || json === null) return;
  const o = json as Record<string, unknown>;
  const filhos = Array.isArray(o['content']) ? (o['content'] as unknown[]) : [];
  if (filhos.some((f) => typeof f === 'object' && f !== null && typeof (f as Record<string, unknown>)['text'] === 'string')) {
    linhas.push(
      filhos
        .map((f) => (typeof f === 'object' && f !== null && typeof (f as Record<string, unknown>)['text'] === 'string' ? ((f as Record<string, unknown>)['text'] as string) : ''))
        .join('')
        .replace(/\r?\n/g, ' '),
    );
    return;
  }
  for (const f of filhos) textoDoJson(f, linhas, fundo + 1);
}

/**
 * O texto corrido do documento: uma linha por bloco de texto (o parágrafo, o título, o item, a linha do bloco fixo); a
 * linha da tabela é uma linha, as células separadas por espaço. O título, a prévia e a busca saem daqui (`texto.ts`).
 */
export function textoPlano(doc: No): string {
  const linhas: string[] = [];
  doc.descendants((n) => {
    if (n.type.spec.tableRole === 'row') {
      const celulas: string[] = [];
      n.forEach((c) => celulas.push(c.textContent.trim()));
      linhas.push(celulas.filter(Boolean).join(' '));
      return false;
    }
    if (n.isTextblock) {
      linhas.push(...n.textContent.split('\n'));
      return false;
    }
    return true;
  });
  return linhas.join('\n');
}
