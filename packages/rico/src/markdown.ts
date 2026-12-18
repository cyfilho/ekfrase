// SPDX-License-Identifier: MPL-2.0

/**
 * O MARKDOWN DE IDA E VOLTA DAS NOTAS RICAS (N1; `docs/notas/PLANO.md` §11.5). Sem tela. `ricoParaMarkdown(doc)` e
 * `markdownParaRico(texto)`: do rico ao Markdown e de volta, **sem perda** para tudo do esquema (`esquema.ts`). Desde a W1
 * (18/12/2026) no pacote comum `@ekfrase/rico`: é por aqui que a cena rica do Writer fala Markdown para fora.
 *
 * **Uma linha, um bloco.** As notas de antes (formato 1) foram escritas e vistas linha a linha (a folha mostra cada linha
 * como uma linha), e é assim que elas se leem aqui: `Lista\nqueijo` são dois parágrafos (no CommonMark seriam um só, e o
 * título mudaria); uma linha vazia é um parágrafo vazio (o espaço que a pessoa deixou fica); um bloco nunca "engole" a linha
 * de baixo sem o recuo (nada da "continuação preguiçosa" do CommonMark). Por isso os blocos são lidos e escritos aqui, e só
 * o que fica dentro da linha é do `markdown-it` (ler) e do `prosemirror-markdown` (escrever, com os escapes).
 *
 * As escolhas (§11.5): Título/Cabeçalho/Subtítulo = `#`/`##`/`###` (o `####` a `######` das notas antigas vira `###`);
 * Largura fixa = três crases (ou mais, se o texto tiver crases no começo de uma linha); a lista com traços = `- `, com
 * marcadores = `* ` (o `+ ` lido vira marcadores), numerada = `1. ` (o `1)` lido também); a caixinha = `- [ ]`/`- [x]`;
 * negrito `**`, itálico `*`, riscado `~~`, trecho fixo com crase, **sublinhado `<u>…</u>`** (a única marca em HTML; o resto
 * do HTML continua texto), link `[texto](endereço)` ou `<endereço>`; a tabela é a do GFM (`tabela.ts`, as colunas alinhadas);
 * a citação `> `; a régua `---`. Duas listas iguais, duas citações ou uma tabela e uma linha com `|` coladas levam entre elas a
 * linha `<!-- -->` (o jeito do CommonMark de separar; fica invisível fora daqui).
 *
 * Limites conhecidos (o texto não se perde; muda um espaço ou uma marca): a marca que começa ou termina em espaço (o
 * espaço sai da marca), o negrito ou itálico que abre colado a uma palavra com pontuação (o Markdown pede um espaço, que o
 * `prosemirror-markdown` põe), as pontas de um trecho fixo com espaço dos dois lados, a célula com espaço nas pontas.
 */
import MarkdownIt from 'markdown-it';
import { Fragment, Mark, type MarkType } from 'prosemirror-model';
import { defaultMarkdownSerializer, MarkdownSerializer, type MarkdownSerializerState } from 'prosemirror-markdown';
import { escreverTabela, lerTabela, LINHAS_MAX, type Alinhamento } from './tabela.ts';
import { esquemaDasNotas as s, INICIO_MAX, linkSeguro, type AlinhamentoDaCelula, type No, type TipoDeLista } from './esquema.ts';

// ---------- dentro da linha: ler ----------

const md = new MarkdownIt('default', { html: false, linkify: false, typographer: false });
// o endereço fica como foi escrito (o `markdown-it` codificaria: "ação" viraria "a%C3%A7%C3%A3o"), e só os que o esquema aceita
md.normalizeLink = (u: string) => u;
md.normalizeLinkText = (u: string) => u;
md.validateLink = (u: string) => linkSeguro(u);
// o sublinhado: só `<u>` e `</u>` (o resto do HTML continua texto)
md.inline.ruler.before('emphasis', 'sublinhado', (estado, silencio) => {
  const abre = estado.src.startsWith('<u>', estado.pos);
  const fecha = !abre && estado.src.startsWith('</u>', estado.pos);
  if (!abre && !fecha) return false;
  if (!silencio) estado.push(abre ? 'u_open' : 'u_close', 'u', abre ? 1 : -1).markup = abre ? '<u>' : '</u>';
  estado.pos += abre ? 3 : 4;
  return true;
});

type Ficha = NonNullable<ReturnType<typeof md.parseInline>[number]['children']>[number];

const MARCA_DA_FICHA: Record<string, MarkType> = {
  strong_open: s.marks['negrito']!,
  em_open: s.marks['italico']!,
  s_open: s.marks['riscado']!,
  u_open: s.marks['sublinhado']!,
};
const FECHA: Record<string, string> = { strong_close: 'strong_open', em_close: 'em_open', s_close: 's_open', u_close: 'u_open' };

/** O que vai dentro de uma linha (o Markdown de uma linha), em nós de texto com as marcas. */
function lerLinha(linha: string): No[] {
  if (!linha) return [];
  const fichas: Ficha[] = md.parseInline(linha, {})[0]?.children ?? [];
  // o `<u>` sem `</u>` (e o contrário) é texto
  const casadas = new Set<number>();
  const abertas: number[] = [];
  fichas.forEach((f, i) => {
    if (f.type === 'u_open') abertas.push(i);
    else if (f.type === 'u_close' && abertas.length) {
      casadas.add(abertas.pop()!);
      casadas.add(i);
    }
  });
  const saida: No[] = [];
  let marcas: readonly Mark[] = Mark.none;
  const texto = (t: string, extra?: Mark) => {
    if (t) saida.push(s.text(t, extra ? extra.addToSet(marcas) : marcas));
  };
  fichas.forEach((f, i) => {
    if ((f.type === 'u_open' || f.type === 'u_close') && !casadas.has(i)) return texto(f.markup);
    const m = MARCA_DA_FICHA[f.type];
    if (m) return void (marcas = m.create().addToSet(marcas));
    const fechada = FECHA[f.type];
    if (fechada) return void (marcas = MARCA_DA_FICHA[fechada]!.removeFromSet(marcas));
    switch (f.type) {
      case 'code_inline':
        return texto(f.content, s.marks['codigo']!.create());
      case 'link_open': {
        const href = f.attrGet('href');
        if (linkSeguro(href)) marcas = s.marks['link']!.create({ href, title: f.attrGet('title') || null }).addToSet(marcas);
        return;
      }
      case 'link_close':
        return void (marcas = s.marks['link']!.removeFromSet(marcas));
      case 'image':
        // não há imagem no esquema: fica o texto que foi escrito
        return texto(`![${f.content}](${f.attrGet('src') ?? ''})`);
      case 'softbreak':
      case 'hardbreak':
        return texto(' ');
      default:
        return texto(f.content);
    }
  });
  return Fragment.fromArray(saida).content as No[];
}

// ---------- dentro da linha: escrever ----------

/** O endereço do link no Markdown (entre `<` e `>` se tiver espaço ou sinais que o cortariam). */
function destino(href: string): string {
  return /[\s<>]/.test(href) ? `<${href.replace(/[<>\\]/g, '\\$&')}>` : href.replace(/[()\\]/g, '\\$&');
}

/** O link escrito como `<endereço>`: o texto é o próprio endereço, sem título, e o endereço cabe num link automático. */
function linkAutomatico(m: Mark, pai: No, i: number): boolean {
  const href = m.attrs['href'] as string;
  if (m.attrs['title'] || !/^[A-Za-z][A-Za-z0-9+.-]{1,31}:[^\s<>\\`]*$/.test(href)) return false;
  const c = pai.child(i);
  if (!c.isText || c.text !== href || c.marks.length !== 1) return false;
  return i === pai.childCount - 1 || !m.isInSet(pai.child(i + 1).marks);
}

type EstadoComLink = MarkdownSerializerState & { inAutolink?: boolean | undefined };

const escritor = new MarkdownSerializer(
  {
    doc: (e, n) => e.renderContent(n),
    paragrafo: (e, n) => e.renderInline(n),
    text: (e, n) => e.text(n.text ?? '', !(e as EstadoComLink).inAutolink),
  },
  {
    negrito: { open: '**', close: '**', mixable: true, expelEnclosingWhitespace: true },
    italico: { open: '*', close: '*', mixable: true, expelEnclosingWhitespace: true },
    riscado: { open: '~~', close: '~~', mixable: true, expelEnclosingWhitespace: true },
    sublinhado: { open: '<u>', close: '</u>', mixable: true },
    codigo: defaultMarkdownSerializer.marks['code']!,
    link: {
      open: (e, m, pai, i) => ((e as EstadoComLink).inAutolink = linkAutomatico(m, pai, i)) ? '<' : '[',
      close: (e, m) => {
        const auto = (e as EstadoComLink).inAutolink;
        (e as EstadoComLink).inAutolink = undefined;
        const titulo = m.attrs['title'] ? ` "${String(m.attrs['title']).replace(/[\\"]/g, '\\$&')}"` : '';
        return auto ? '>' : `](${destino(m.attrs['href'] as string)}${titulo})`;
      },
    },
  },
  // o `<` que abriria um HTML ou um link automático e o `&` que abriria uma entidade
  { escapeExtraCharacters: /<(?=[A-Za-z/!?])|&(?=#?[A-Za-z0-9]+;)/g, strict: true },
);

/** O Markdown do que vai dentro de um bloco de texto (sem quebra de linha). */
function escreverLinha(bloco: No): string {
  if (bloco.childCount === 0) return '';
  const doc = s.node('doc', null, [s.node('paragrafo', null, bloco.content)]);
  return escritor.serialize(doc).replace(/\r?\n/g, ' ');
}

/** O espaço da ponta que a leitura cortaria vira entidade (`&#32;`, `&#9;`). */
function protegerPontas(t: string): string {
  const ent = (c: string) => (c === '\t' ? '&#9;' : '&#32;');
  let r = t;
  if (/^[ \t]/.test(r)) r = ent(r[0]!) + r.slice(1);
  if (/[ \t]$/.test(r)) r = r.slice(0, -1) + ent(r.at(-1)!);
  return r;
}

// ---------- os blocos ----------

const SEPARADOR = '<!-- -->';
const E_SEPARADOR = /^ {0,3}<!--\s*-->\s*$/;
const CERCA = /^( {0,3})(`{3,}|~{3,})(.*)$/;
const TITULO = /^ {0,3}(#{1,6})(?:[ \t](.*))?$/;
const REGUA = /^ {0,3}(?:(?:\*[ \t]*){3,}|(?:-[ \t]*){3,}|(?:_[ \t]*){3,})$/;
const CITACAO = /^ {0,3}>( ?)(.*)$/;
const ITEM = /^( {0,3})([-*+]|(\d{1,9})[.)])(?:([ \t]+)(.*))?$/;
const CAIXA = /^\[([ xX])\](?:[ \t]+(.*))?$/;
const vazia = (l: string) => /^ *$/.test(l);
const recuo = (l: string) => /^ */.exec(l)![0].length;

/** Os tabs do começo da linha viram espaços (até a próxima coluna múltipla de 4), para medir o recuo. */
function expandirRecuo(l: string): string {
  const m = /^[ \t]+/.exec(l);
  if (!m || !m[0].includes('\t')) return l;
  let col = 0;
  for (const c of m[0]) col = c === '\t' ? col + 4 - (col % 4) : col + 1;
  return ' '.repeat(col) + l.slice(m[0].length);
}

function classeDe(m: RegExpExecArray): TipoDeLista {
  return m[3] !== undefined ? 'numerada' : m[2] === '-' ? 'tracos' : 'marcadores';
}

const paragrafo = (linha: string) => s.node('paragrafo', null, lerLinha(linha));

/** Os blocos de um trecho de linhas (o documento, o que está dentro de um item ou de uma citação). */
function lerBlocos(linhas: readonly string[]): No[] {
  const saida: No[] = [];
  let i = 0;
  while (i < linhas.length) {
    const l = linhas[i]!;
    if (vazia(l)) {
      saida.push(s.node('paragrafo'));
      i++;
      continue;
    }
    if (E_SEPARADOR.test(l)) {
      i++;
      continue;
    }
    const cerca = CERCA.exec(l);
    if (cerca && !(cerca[2]![0] === '`' && cerca[3]!.includes('`'))) {
      const [, recuoDaCerca, abre] = cerca;
      const fim = new RegExp(`^ {0,3}${abre![0] === '`' ? '`' : '~'}{${abre!.length},}[ \\t]*$`);
      const dentro: string[] = [];
      i++;
      while (i < linhas.length && !fim.test(linhas[i]!)) {
        const c = linhas[i]!;
        dentro.push(c.slice(Math.min(recuo(c), recuoDaCerca!.length)));
        i++;
      }
      i++; // a cerca que fecha (ou o fim do texto)
      const texto = dentro.join('\n');
      saida.push(s.node('fixo', { info: cerca[3]!.trim() }, texto ? [s.text(texto)] : []));
      continue;
    }
    const titulo = TITULO.exec(l);
    if (titulo) {
      const nivel = Math.min(3, titulo[1]!.length);
      const conteudo = (titulo[2] ?? '').replace(/(?:^|[ \t]+)#+[ \t]*$/, '').trim();
      saida.push(s.node('titulo', { nivel }, lerLinha(conteudo)));
      i++;
      continue;
    }
    if (REGUA.test(l)) {
      saida.push(s.node('regua'));
      i++;
      continue;
    }
    if (CITACAO.test(l)) {
      const dentro: string[] = [];
      for (let m: RegExpExecArray | null; i < linhas.length && (m = CITACAO.exec(linhas[i]!)); i++) dentro.push(m[2]!);
      const filhos = lerBlocos(dentro);
      saida.push(s.node('citacao', null, filhos.length ? filhos : [s.node('paragrafo')]));
      continue;
    }
    if (ITEM.test(l)) {
      const [lista, depois] = lerLista(linhas, i);
      saida.push(lista);
      i = depois;
      continue;
    }
    if (l.includes('|') && i + 1 < linhas.length) {
      const t = lerTabela(linhas.slice(i, i + 2 + LINHAS_MAX));
      if (t) {
        saida.push(tabelaDe(t.cabecalho, t.alinhamento, t.linhas));
        i += 2 + t.linhas.length;
        continue;
      }
    }
    saida.push(paragrafo(l));
    i++;
  }
  return saida;
}

const ALINHAMENTO_DA_TABELA: Record<string, AlinhamentoDaCelula> = { esquerda: 'esquerda', centro: 'centro', direita: 'direita' };

function tabelaDe(cabecalho: readonly string[], alinhamento: readonly Alinhamento[], linhas: readonly (readonly string[])[]): No {
  const celula = (tipo: 'cabeca' | 'celula', texto: string, j: number) =>
    s.node(tipo, { alinhamento: ALINHAMENTO_DA_TABELA[alinhamento[j] ?? ''] ?? null }, lerLinha(texto));
  return s.node('tabela', null, [
    s.node('linha', null, cabecalho.map((c, j) => celula('cabeca', c, j))),
    ...linhas.map((l) => s.node('linha', null, l.map((c, j) => celula('celula', c, j)))),
  ]);
}

/** Uma lista a partir da linha `i` (os itens da mesma classe, com o que está recuado dentro de cada um). */
function lerLista(linhas: readonly string[], i: number): [No, number] {
  const primeiro = ITEM.exec(linhas[i]!)!;
  const tipo = classeDe(primeiro);
  const inicio = tipo === 'numerada' ? Math.min(INICIO_MAX, Number(primeiro[3])) : 1;
  const itens: No[] = [];
  while (i < linhas.length) {
    const l = linhas[i]!;
    const m = ITEM.exec(l);
    if (!m || classeDe(m) !== tipo || REGUA.test(l)) break;
    const largura = m[1]!.length + m[2]!.length;
    const espacos = m[4] ?? '';
    const resto = m[5] ?? '';
    let w: number;
    let primeira: string;
    if (resto === '') [w, primeira] = [largura + 1, ''];
    else if (espacos.length > 4) [w, primeira] = [largura + 1, espacos.slice(1) + resto];
    else [w, primeira] = [largura + espacos.length, resto];
    i++;
    const dentro: string[] = [];
    while (i < linhas.length) {
      const c = linhas[i]!;
      if (vazia(c)) {
        if (c.length >= w) {
          // o recuo que sobra conta para o item de dentro (a linha "vazia" do item recuado)
          dentro.push(c.slice(w));
          i++;
          continue;
        }
        let k = i;
        while (k < linhas.length && vazia(linhas[k]!)) k++;
        if (k < linhas.length && recuo(linhas[k]!) >= w) {
          for (; i < k; i++) dentro.push('');
          continue;
        }
        break;
      }
      if (recuo(c) < w) break;
      dentro.push(c.slice(w));
      i++;
    }
    const caixa = CAIXA.exec(primeira);
    const filhos = [paragrafo(caixa ? (caixa[2] ?? '') : primeira), ...lerBlocos(dentro)];
    itens.push(caixa ? s.node('caixa', { feita: caixa[1] !== ' ' }, filhos) : s.node('item', null, filhos));
  }
  return [s.node('lista', { tipo, inicio }, itens), i];
}

/** O Markdown (as linhas) do parágrafo que começa uma linha: escapado se ele se leria como outro bloco. */
function linhaDeParagrafo(p: No): string {
  let l = escreverLinha(p);
  if (l !== '' && /^[ \t]*$/.test(l)) return protegerPontas(l);
  if (/^ *\t/.test(l)) l = l.replace(/^[ \t]+/, (ws) => ws.replace(/\t/g, '&#9;'));
  if (!(E_SEPARADOR.test(l) || CERCA.test(l) || TITULO.test(l) || REGUA.test(l) || CITACAO.test(l) || ITEM.test(l))) return l;
  const ws = /^ */.exec(l)![0].length;
  const num = /^\d{1,9}(?=[.)])/.exec(l.slice(ws));
  return num ? l.slice(0, ws + num[0].length) + '\\' + l.slice(ws + num[0].length) : l.slice(0, ws) + '\\' + l.slice(ws);
}

const marcador = (tipo: TipoDeLista, n: number) => (tipo === 'numerada' ? `${n}.` : tipo === 'tracos' ? '-' : '*');

function escreverLista(lista: No): string[] {
  const tipo = lista.attrs['tipo'] as TipoDeLista;
  const inicio = lista.attrs['inicio'] as number;
  const saida: string[] = [];
  lista.forEach((item, _, k) => {
    const m = marcador(tipo, inicio + k);
    const w = m.length + 1;
    const caixa = item.type.name === 'caixa' ? (item.attrs['feita'] ? '[x]' : '[ ]') : '';
    let texto = escreverLinha(item.firstChild!);
    // o espaço logo depois do marcador mudaria o recuo do item
    if (/^[ \t]/.test(texto)) texto = (texto[0] === '\t' ? '&#9;' : '&#32;') + texto.slice(1);
    saida.push([m, caixa, texto].filter(Boolean).join(' '));
    const resto: No[] = [];
    item.forEach((f, __, j) => {
      if (j > 0) resto.push(f);
    });
    for (const l of escreverBlocos(resto)) saida.push(l === '' ? ' '.repeat(w) : ' '.repeat(w) + l);
  });
  return saida;
}

function escreverFixo(n: No): string[] {
  const texto = n.textContent;
  let maior = 0;
  for (const l of texto.split('\n')) maior = Math.max(maior, /^ {0,3}(`*)/.exec(l)![1]!.length);
  const cerca = '`'.repeat(Math.max(3, maior + 1));
  const info = String(n.attrs['info'] ?? '').replace(/[`\r\n]/g, '');
  return [cerca + info, ...(texto ? texto.split('\n') : []), cerca];
}

function escreverTabela_(t: No): string[] {
  const linhas: string[][] = [];
  const alinhamento: Alinhamento[] = [];
  t.forEach((linha, _, i) => {
    const celulas: string[] = [];
    linha.forEach((c) => {
      celulas.push(protegerPontas(escreverLinha(c)));
      if (i === 0) alinhamento.push((c.attrs['alinhamento'] as AlinhamentoDaCelula) ?? null);
    });
    linhas.push(celulas);
  });
  return escreverTabela({ cabecalho: linhas[0] ?? [''], alinhamento, linhas: linhas.slice(1) }).split('\n');
}

function escreverBloco(b: No): string[] {
  switch (b.type.name) {
    case 'paragrafo':
      return [linhaDeParagrafo(b)];
    case 'titulo': {
      let t = protegerPontas(escreverLinha(b));
      t = t.replace(/(^|[ \t])(#+)$/, '$1\\$2');
      return ['#'.repeat(b.attrs['nivel'] as number) + (t ? ` ${t}` : '')];
    }
    case 'fixo':
      return escreverFixo(b);
    case 'regua':
      return ['---'];
    case 'citacao': {
      const filhos: No[] = [];
      b.forEach((f) => filhos.push(f));
      return escreverBlocos(filhos).map((l) => (l === '' ? '>' : `> ${l}`));
    }
    case 'lista':
      return escreverLista(b);
    case 'tabela':
      return escreverTabela_(b);
    default:
      // nada fora do esquema chega aqui (o `docDeJson` confere); se chegar, o texto fica
      return [linhaDeParagrafo(s.node('paragrafo', null, b.isTextblock ? b.content : [s.text(b.textContent || ' ')]))];
  }
}

/** As linhas de uma sequência de blocos, com o `<!-- -->` onde um bloco engoliria o seguinte. */
function escreverBlocos(blocos: readonly No[]): string[] {
  const saida: string[] = [];
  /** Há uma lista antes, separada daqui só por parágrafos vazios (a linha recuada entraria nela)? */
  let listaAntes = false;
  let anterior: No | null = null;
  let ultimaDoAnterior = '';
  for (const b of blocos) {
    const linhas = escreverBloco(b);
    const primeira = linhas[0] ?? '';
    if (anterior && precisaSeparar(anterior, ultimaDoAnterior, b, primeira, listaAntes)) saida.push(SEPARADOR);
    saida.push(...linhas);
    if (b.type.name === 'lista') listaAntes = true;
    else if (!(b.type.name === 'paragrafo' && b.childCount === 0)) listaAntes = false;
    anterior = b;
    ultimaDoAnterior = linhas.at(-1) ?? '';
  }
  return saida;
}

function precisaSeparar(a: No, ultima: string, b: No, primeira: string, listaAntes: boolean): boolean {
  const ta = a.type.name;
  const tb = b.type.name;
  if (ta === 'lista' && tb === 'lista' && a.attrs['tipo'] === b.attrs['tipo']) return true;
  if (ta === 'citacao' && tb === 'citacao') return true;
  if (ta === 'tabela' && primeira.includes('|')) return true;
  if (ta === 'paragrafo' && ultima.includes('|') && primeira.includes('|') && lerTabela([ultima, primeira]) !== null) return true;
  if (listaAntes && tb === 'paragrafo' && /^[ \t]/.test(primeira)) return true;
  return false;
}

// ---------- a entrada ----------

/** O documento rico de um texto em Markdown (as notas de antes, o `.md` importado, o botão Markdown). */
export function markdownParaRico(texto: string): No {
  const linhas = texto.replace(/\r\n?/g, '\n').split('\n').map(expandirRecuo);
  const blocos = lerBlocos(linhas);
  return s.node('doc', null, blocos.length ? blocos : [s.node('paragrafo')]);
}

/** O Markdown do documento rico (o `.md`, o `.ekfr`, virar ideia, o botão Markdown). */
export function ricoParaMarkdown(doc: No): string {
  const blocos: No[] = [];
  doc.forEach((b) => blocos.push(b));
  return escreverBlocos(blocos).join('\n');
}
