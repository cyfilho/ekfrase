// SPDX-License-Identifier: MPL-2.0

/**
 * EXPORTAR `.docx` no formato de MANUSCRITO PADRÃO: Times New Roman 12, espaço duplo, recuo na
 * primeira linha, cada capítulo numa página nova, `#` centrado entre as cenas.
 *
 * Desde a W5 (19/12/2026, `docs/writer/PLANO.md` §16.2) o texto de cada cena é lido pela ESTRUTURA do texto rico
 * (`markdownParaRico`, o mesmo leitor da cena rica, "uma linha, um bloco"), não mais linha a linha: o negrito, o itálico, o
 * sublinhado e o riscado viram os de verdade; o título (que vem de fora: a folha não cria) fica centrado e em negrito; a
 * citação fica recuada; as listas levam o traço, o marcador ou o número com o recuo pendurado; a largura fixa sai em Courier
 * New; a quebra de cena (`---`, `***`) vira o `#` centrado; a tabela vira uma tabela do Word; o link, um link de verdade. As
 * linhas vazias não viram parágrafo (no manuscrito, o espaço entre parágrafos é o recuo), como antes. Vale para as cenas dos
 * dois formatos: as duas chegam aqui em Markdown (`HistoriaCompleta`).
 *
 * O arquivo é montado à mão (OOXML mínimo: 5 entradas num ZIP), sem biblioteca: é pequeno, abre no
 * Word, no LibreOffice e no Google Docs, e mesmos dados = mesmos bytes.
 */
import { markdownParaRico, type No } from '@ekfrase/rico';
import { strToU8, zipSync } from 'fflate';
import type { HistoriaCompleta } from './dominio.ts';

export const TIPO_DOCX = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';

const DATA_ZIP = new Date(2026, 0, 1, 0, 0, 0);

/** Um pedaço de texto com a formatação dele (uma "corrida" do Word). */
export interface Corrida {
  texto: string;
  negrito: boolean;
  italico: boolean;
  sublinhado: boolean;
  riscado: boolean;
  /** O trecho fixo (a crase do Markdown): Courier New. */
  codigo: boolean;
  /** O endereço do link, ou `null`. */
  link: string | null;
}

const xml = (t: string): string =>
  t
    // caracteres que o XML 1.0 não aceita
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f￾￿]/g, '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
const atributo = (t: string): string => xml(t).replace(/"/g, '&quot;');

const FIXA = '<w:rFonts w:ascii="Courier New" w:hAnsi="Courier New" w:eastAsia="Courier New" w:cs="Courier New"/>';

/** As corridas de um bloco de texto (parágrafo, título, célula), na ordem, juntando as que têm a mesma formatação. */
export function corridasDe(bloco: No): Corrida[] {
  const saida: Corrida[] = [];
  bloco.forEach((n) => {
    if (!n.isText || !n.text) return;
    const tem = (nome: string) => n.marks.some((m) => m.type.name === nome);
    const link = n.marks.find((m) => m.type.name === 'link');
    const c: Corrida = {
      texto: n.text,
      negrito: tem('negrito'),
      italico: tem('italico'),
      sublinhado: tem('sublinhado'),
      riscado: tem('riscado'),
      codigo: tem('codigo'),
      link: link ? String(link.attrs['href']) : null,
    };
    const u = saida.at(-1);
    if (u && u.negrito === c.negrito && u.italico === c.italico && u.sublinhado === c.sublinhado && u.riscado === c.riscado && u.codigo === c.codigo && u.link === c.link) u.texto += c.texto;
    else saida.push(c);
  });
  return saida;
}

/** As corridas sem o espaço do começo e do fim do bloco (como o `trim` de cada linha de antes). */
function aparadas(cs: Corrida[]): Corrida[] {
  const r = cs.map((c) => ({ ...c }));
  if (r.length) r[0]!.texto = r[0]!.texto.replace(/^\s+/, '');
  if (r.length) r.at(-1)!.texto = r.at(-1)!.texto.replace(/\s+$/, '');
  return r.filter((c) => c.texto !== '');
}

/** Os links do documento: cada endereço ganha um `rId` (o `rId1` é o dos estilos). */
class Links {
  readonly lista: string[] = [];
  id(href: string): string {
    let i = this.lista.indexOf(href);
    if (i < 0) i = this.lista.push(href) - 1;
    return `rId${i + 2}`;
  }
}

function corrida(c: Corrida, forcarNegrito: boolean, fixa: boolean): string {
  const negrito = c.negrito || forcarNegrito;
  // a ordem do `w:rPr` é a do esquema do OOXML: as fontes, o negrito, o itálico, o riscado, o sublinhado
  const rpr = `${c.codigo || fixa ? FIXA : ''}${negrito ? '<w:b/>' : ''}${c.italico ? '<w:i/>' : ''}${c.riscado ? '<w:strike/>' : ''}${c.sublinhado ? '<w:u w:val="single"/>' : ''}`;
  return `<w:r>${rpr ? `<w:rPr>${rpr}</w:rPr>` : ''}<w:t xml:space="preserve">${xml(c.texto)}</w:t></w:r>`;
}

function corridas(cs: readonly Corrida[], links: Links, forcarNegrito = false, fixa = false): string {
  let saida = '';
  for (let i = 0; i < cs.length; ) {
    const href = cs[i]!.link;
    if (href === null) {
      saida += corrida(cs[i]!, forcarNegrito, fixa);
      i++;
      continue;
    }
    // as corridas seguidas do mesmo link vão num `w:hyperlink` só
    let dentro = '';
    for (; i < cs.length && cs[i]!.link === href; i++) dentro += corrida(cs[i]!, forcarNegrito, fixa);
    saida += `<w:hyperlink r:id="${links.id(href)}">${dentro}</w:hyperlink>`;
  }
  return saida;
}

interface Forma {
  centro?: boolean;
  direita?: boolean;
  paginaNova?: boolean;
  negrito?: boolean;
  /** Sem o recuo da primeira linha. */
  semRecuo?: boolean;
  /** O recuo da esquerda e da direita, em vigésimos de ponto (720 = 1,27 cm). */
  esquerda?: number;
  direitaRecuo?: number;
  /** O recuo pendurado (o marcador da lista fica à esquerda do texto). */
  pendurado?: number;
  /** Espaço simples (as células da tabela). */
  simples?: boolean;
  /** Courier New (a largura fixa). */
  fixa?: boolean;
}

function propriedades(e: Forma): string {
  const esquerda = e.esquerda ?? 0;
  const direita = e.direitaRecuo ?? 0;
  let ind = '';
  if (e.pendurado) ind = `<w:ind w:left="${esquerda}"${direita ? ` w:right="${direita}"` : ''} w:hanging="${e.pendurado}"/>`;
  else if (esquerda || direita || e.centro || e.semRecuo) ind = `<w:ind${esquerda ? ` w:left="${esquerda}"` : ''}${direita ? ` w:right="${direita}"` : ''} w:firstLine="0"/>`;
  // a ordem do `w:pPr` é a do esquema do OOXML: a página nova, o espaço, o recuo, o alinhamento
  const ppr = `${e.paginaNova ? '<w:pageBreakBefore/>' : ''}${e.simples ? '<w:spacing w:line="240" w:lineRule="auto"/>' : ''}${ind}${e.centro ? '<w:jc w:val="center"/>' : e.direita ? '<w:jc w:val="right"/>' : ''}`;
  return ppr ? `<w:pPr>${ppr}</w:pPr>` : '';
}

const paragrafo = (conteudo: string, e: Forma = {}): string => `<w:p>${propriedades(e)}${conteudo}</w:p>`;
/** Uma corrida sem formatação nenhuma (o `#`, o marcador da lista, o título da história). */
const corridaSimples = (texto: string, negrito = false, fixa = false): string =>
  corrida({ texto, negrito: false, italico: false, sublinhado: false, riscado: false, codigo: false, link: null }, negrito, fixa);
const simples = (texto: string, e: Forma = {}): string => paragrafo(corridaSimples(texto, Boolean(e.negrito)), e);
const quebraDeCena = (): string => simples('#', { centro: true });

/** A largura do texto na folha A4 com as margens de 2,54 cm, em vigésimos de ponto. */
const LARGURA = 11906 - 2 * 1440;
const RECUO = 720;
const PENDURADO = 360;
const BORDA = 'w:val="single" w:sz="4" w:space="0" w:color="auto"';

/** O que vai descendo pelos blocos: os recuos de agora e a página nova que o primeiro parágrafo ainda deve. */
interface Contexto {
  esquerda: number;
  direita: number;
  /** Os links do documento (para os `rId`). */
  links: Links;
  /** O primeiro parágrafo que sair abre a página (as cenas soltas, depois da folha de rosto). */
  pagina: { nova: boolean };
}

function paginaDe(ctx: Contexto): boolean {
  const nova = ctx.pagina.nova;
  ctx.pagina.nova = false;
  return nova;
}

/** Os blocos de um nó (o documento, uma citação, um item) em parágrafos e tabelas do Word. */
function blocos(pai: No, ctx: Contexto, saida: string[]): void {
  pai.forEach((b) => bloco(b, ctx, saida));
}

function bloco(b: No, ctx: Contexto, saida: string[]): void {
  const recuos = { esquerda: ctx.esquerda, direitaRecuo: ctx.direita };
  const dentro = ctx.esquerda > 0 || ctx.direita > 0;
  switch (b.type.name) {
    case 'paragrafo': {
      const cs = aparadas(corridasDe(b));
      if (!cs.length) return;
      saida.push(paragrafo(corridas(cs, ctx.links), { ...recuos, semRecuo: dentro, paginaNova: paginaDe(ctx) }));
      return;
    }
    case 'titulo': {
      const cs = aparadas(corridasDe(b));
      if (!cs.length) return;
      saida.push(paragrafo(corridas(cs, ctx.links, true), { centro: true, paginaNova: paginaDe(ctx) }));
      return;
    }
    case 'regua':
      saida.push(paragrafo(corridaSimples('#'), { centro: true, paginaNova: paginaDe(ctx) }));
      return;
    case 'citacao':
      blocos(b, { ...ctx, esquerda: ctx.esquerda + RECUO, direita: ctx.direita + RECUO }, saida);
      return;
    case 'fixo': {
      const linhas = b.textContent.replace(/\r\n?/g, '\n').split('\n');
      while (linhas.length && linhas.at(-1) === '') linhas.pop();
      for (const l of linhas) saida.push(paragrafo(l ? corridaSimples(l, false, true) : '', { ...recuos, semRecuo: true, paginaNova: paginaDe(ctx) }));
      return;
    }
    case 'lista': {
      const tipo = String(b.attrs['tipo']);
      const inicio = Number(b.attrs['inicio']) || 0;
      let n = 0;
      b.forEach((item) => {
        const numero = inicio + n++;
        const marca = item.type.name === 'caixa' ? (item.attrs['feita'] ? '☒' : '☐') : tipo === 'numerada' ? `${numero}.` : tipo === 'marcadores' ? '•' : '–';
        const esquerda = ctx.esquerda + RECUO;
        let primeiro = true;
        item.forEach((filho) => {
          if (primeiro && filho.type.name === 'paragrafo') {
            primeiro = false;
            const cs = aparadas(corridasDe(filho));
            const marcaXml = `${corridaSimples(marca)}<w:r><w:tab/></w:r>`;
            saida.push(paragrafo(marcaXml + corridas(cs, ctx.links), { esquerda, direitaRecuo: ctx.direita, pendurado: PENDURADO, paginaNova: paginaDe(ctx) }));
            return;
          }
          bloco(filho, { ...ctx, esquerda }, saida);
        });
      });
      return;
    }
    case 'tabela': {
      // a tabela não abre página: um parágrafo vazio leva a página nova antes dela
      if (paginaDe(ctx)) saida.push(paragrafo('', { paginaNova: true }));
      const linhas: No[][] = [];
      b.forEach((linha) => {
        const celulas: No[] = [];
        linha.forEach((c) => celulas.push(c));
        linhas.push(celulas);
      });
      const colunas = Math.max(1, ...linhas.map((l) => l.length));
      const largura = Math.floor((LARGURA - ctx.esquerda - ctx.direita) / colunas);
      const grade = `<w:tblGrid>${`<w:gridCol w:w="${largura}"/>`.repeat(colunas)}</w:tblGrid>`;
      const bordas = `<w:tblBorders><w:top ${BORDA}/><w:left ${BORDA}/><w:bottom ${BORDA}/><w:right ${BORDA}/><w:insideH ${BORDA}/><w:insideV ${BORDA}/></w:tblBorders>`;
      const recuoDaTabela = ctx.esquerda ? `<w:tblInd w:w="${ctx.esquerda}" w:type="dxa"/>` : '';
      const tr = linhas
        .map((celulas) => {
          const tcs = [...celulas, ...Array<No | null>(colunas - celulas.length).fill(null)].map((c) => {
            const al = c?.attrs['alinhamento'];
            const cs = c ? aparadas(corridasDe(c)) : [];
            const p = paragrafo(corridas(cs, ctx.links, c?.type.name === 'cabeca'), { simples: true, semRecuo: true, centro: al === 'centro', direita: al === 'direita' });
            return `<w:tc><w:tcPr><w:tcW w:w="${largura}" w:type="dxa"/></w:tcPr>${p}</w:tc>`;
          });
          return `<w:tr>${tcs.join('')}</w:tr>`;
        })
        .join('');
      // a margem de dentro das células (a de sempre do Word; sem ela, o texto encosta na borda)
      const margens = '<w:tblCellMar><w:left w:w="108" w:type="dxa"/><w:right w:w="108" w:type="dxa"/></w:tblCellMar>';
      // a ordem do `w:tblPr` é a do esquema do OOXML: a largura, o recuo, as bordas, as margens
      saida.push(`<w:tbl><w:tblPr><w:tblW w:w="0" w:type="auto"/>${recuoDaTabela}${bordas}${margens}</w:tblPr>${grade}${tr}</w:tbl>`);
      return;
    }
    default: {
      // um bloco que o esquema tiver depois e este código não conhecer: o texto, num parágrafo
      const t = b.textContent.trim();
      if (t) saida.push(simples(t, { ...recuos, semRecuo: dentro, paginaNova: paginaDe(ctx) }));
    }
  }
}

/** O texto de uma cena (Markdown, dos dois formatos) em parágrafos e tabelas do Word, pela estrutura do texto rico. */
function cenaEmXml(md: string, links: Links, paginaNova: boolean): string[] {
  const saida: string[] = [];
  blocos(markdownParaRico(md), { esquerda: 0, direita: 0, links, pagina: { nova: paginaNova } }, saida);
  return saida;
}

const TIPOS = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/></Types>`;

const RELS = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>`;

/** As relações do documento: os estilos e um link para fora por endereço. */
function relsDoDocumento(links: readonly string[]): string {
  const deLinks = links
    .map((href, i) => `<Relationship Id="rId${i + 2}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink" Target="${atributo(href)}" TargetMode="External"/>`)
    .join('');
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>${deLinks}</Relationships>`;
}

/** Times New Roman 12 (24 meios-pontos), espaço duplo (480), recuo de 1,27 cm (720) na primeira linha. */
const ESTILOS = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Times New Roman" w:hAnsi="Times New Roman" w:eastAsia="Times New Roman" w:cs="Times New Roman"/><w:sz w:val="24"/><w:szCs w:val="24"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:before="0" w:after="0" w:line="480" w:lineRule="auto"/><w:ind w:firstLine="720"/></w:pPr></w:pPrDefault></w:docDefaults><w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/></w:style></w:styles>`;

/** O `word/document.xml` do manuscrito e os links que ele usa. */
function montar(h: HistoriaCompleta): { documento: string; links: readonly string[] } {
  const links = new Links();
  const corpo: string[] = [];
  corpo.push(simples(h.historia.titulo, { centro: true, negrito: true }));
  if (h.historia.subtitulo.trim()) corpo.push(simples(h.historia.subtitulo, { centro: true }));

  const cenas = (lista: readonly { texto: string }[], abre: string | null): void => {
    // as cenas soltas: a primeira abre a página depois da folha de rosto
    let primeira = abre === null;
    let teveCena = false;
    if (abre !== null) corpo.push(abre);
    for (const cena of lista) {
      const ps = cenaEmXml(cena.texto, links, primeira);
      if (!ps.length) continue;
      if (teveCena) corpo.push(quebraDeCena());
      primeira = false;
      corpo.push(...ps);
      teveCena = true;
    }
  };
  cenas(h.soltas, null);
  for (const { capitulo, cenas: lista } of h.capitulos) cenas(lista, simples(capitulo.titulo, { centro: true, negrito: true, paginaNova: true }));
  // o Word quer um parágrafo depois da última tabela do documento
  if (corpo.at(-1)?.startsWith('<w:tbl>')) corpo.push('<w:p/>');

  // A4, margens de 2,54 cm
  const secao = '<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440" w:header="708" w:footer="708" w:gutter="0"/></w:sectPr>';
  const documento = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><w:body>${corpo.join('')}${secao}</w:body></w:document>`;
  return { documento, links: links.lista };
}

/** O `word/document.xml` do manuscrito. */
export function documentoXml(h: HistoriaCompleta): string {
  return montar(h).documento;
}

/** A história como `.docx` de manuscrito padrão. */
export function exportarDocx(h: HistoriaCompleta): Uint8Array {
  const { documento, links } = montar(h);
  return zipSync(
    {
      '[Content_Types].xml': strToU8(TIPOS),
      '_rels/.rels': strToU8(RELS),
      'word/document.xml': strToU8(documento),
      'word/styles.xml': strToU8(ESTILOS),
      'word/_rels/document.xml.rels': strToU8(relsDoDocumento(links)),
    },
    { level: 6, mtime: DATA_ZIP },
  );
}
