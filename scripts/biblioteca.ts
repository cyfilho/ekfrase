// SPDX-License-Identifier: MPL-2.0
/**
 * Monta o ACERVO da Biblioteca do Ekfrase (DEC-P049) a partir da pasta `biblioteca/`:
 * cada pasta com um .epub (ou um `livro.json` com `colecao`) é um livro (pode ficar dentro da pasta do
 * autor: `ARISTÓTELES/Poética`), com a ficha `livro.json` e os arquivos (.epub, .pdf, .docx, .txt, .md).
 * A Administração da Biblioteca (`apps/biblioteca-admin`) usa as mesmas funções daqui.
 *
 *   node scripts/biblioteca.ts          → gera apps/biblioteca/public/acervo/ (o build e o `dev` já rodam)
 *   node scripts/biblioteca.ts --pdf    → (Windows, com o Word) gera o .pdf de cada livro a partir do
 *                                         .docx, na própria pasta do livro (o PDF vai para o Git)
 *
 * Saída (fora do Git): `catalogo.json` (a lista para as estantes, a busca, a bibliotecária e o download
 * sob demanda do Desktop) e, por livro, `<id>/livro.json` (ficha + sumário) e `<id>/NN.json` (um capítulo:
 * título e HTML já limpo), mais as ilustrações internas do EPUB (`<id>/img/*`), os arquivos para baixar
 * com nomes simples (`<id>.epub`, `<id>.pdf`, `<id>.docx`, `<id>.txt`, `<id>.md`) e os acervos dos livros-app
 * subordinados (`mil-noites/`, `grimorio/`). O HTML do EPUB passa por uma lista FECHADA de marcas, classes
 * e atributos: nada de script, estilo solto ou link para fora.
 */
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFileSync, cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { basename, extname, join, posix, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { inflateRawSync } from 'node:zlib';
import { ACERVO, CDD_VALIDO, FORMATOS, SIMBOLOS_CAPA, type ArquivoOfflineDoLivro, type ColecaoLivro } from '../packages/interface/src/acervo.ts';
import { RAIZ } from './raiz.ts';

const ORIGEM = join(RAIZ, 'biblioteca');
const SAIDA = join(RAIZ, 'apps', 'biblioteca', 'public', 'acervo');
export const ORIGEM_ACERVO = ORIGEM;
export const SIMBOLOS = SIMBOLOS_CAPA;
export { FORMATOS };
export type Formato = (typeof FORMATOS)[number];

const COLECOES: readonly ColecaoLivro[] = ['mil-e-uma-noites', 'grimorio'];

export interface Ficha {
  id: string;
  titulo: string;
  subtitulo?: string;
  autor: string;
  ano?: number;
  titulo_original?: string;
  traducao?: string;
  editora?: string;
  ano_traducao?: number;
  idioma: string;
  idioma_original?: string;
  /** O número na Classificação Decimal de Dewey (DEC-P058), ex.: "808.2". */
  cdd: string;
  generos: string[];
  licenca: string;
  descricao: string;
  capa: { fundo: string; detalhe: string; simbolo: string };
  colecao?: ColecaoLivro;
  capitulos?: number;
  palavras?: number;
}

// ---------- zip (só ler: o EPUB é um zip) ----------

/** Os arquivos de um zip: nome → conteúdo. Lê o diretório central (guardado ou deflate). */
export function lerZip(buf: Buffer): Map<string, Buffer> {
  let fim = buf.length - 22;
  while (fim >= 0 && buf.readUInt32LE(fim) !== 0x06054b50) fim--;
  if (fim < 0) throw new Error('não é um zip');
  const total = buf.readUInt16LE(fim + 10);
  let p = buf.readUInt32LE(fim + 16);
  const out = new Map<string, Buffer>();
  for (let i = 0; i < total; i++) {
    if (buf.readUInt32LE(p) !== 0x02014b50) throw new Error('zip estragado');
    const metodo = buf.readUInt16LE(p + 10);
    const tam = buf.readUInt32LE(p + 20);
    const nl = buf.readUInt16LE(p + 28);
    const el = buf.readUInt16LE(p + 30);
    const cl = buf.readUInt16LE(p + 32);
    const local = buf.readUInt32LE(p + 42);
    const nome = buf.subarray(p + 46, p + 46 + nl).toString('utf8');
    const ini = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28);
    const dados = buf.subarray(ini, ini + tam);
    out.set(nome, metodo === 0 ? Buffer.from(dados) : inflateRawSync(dados));
    p += 46 + nl + el + cl;
  }
  return out;
}

// ---------- HTML limpo ----------

const MARCAS = new Set([
  'p', 'div', 'h1', 'h2', 'h3', 'h4', 'em', 'i', 'strong', 'b', 'sup', 'sub', 'a', 'hr', 'blockquote', 'br', 'span', 'ol', 'ul', 'li', 'small',
  'table', 'thead', 'tbody', 'tr', 'th', 'td', 'figure', 'figcaption', 'img',
]);
const SEM_CONTEUDO = new Set(['script', 'style', 'svg', 'head', 'title', 'image', 'object', 'iframe', 'math']);
const VAZIAS = new Set(['hr', 'br', 'img']);
const CLASSES = new Set([
  'prose', 'prose-first', 'prose-indent', 'quote-verse', 'sec-title', 'stanza', 'stanza-leland', 'stanza-v1', 'stanza-v2', 'stanza-it',
  'fn-ref', 'poem-card', 'poem-banner', 'notes-box', 'layer-heading', 'lh-v1', 'lh-v2', 'lh-notes', 'lh-leland', 'lh-it', 'ornament',
  'ch-title', 'ch-num', 'ch-sub', 'ch-subsub', 'fn-sep', 'footnotes', 'epigraph', 'epi-attr', 'title-page', 'title-subsub',
  // versões lado a lado (a Poética e As Mil e Uma Noites): a tabela de duas colunas e o aparato crítico
  'parallel-table', 'col-left', 'col-right', 'apparatus-box',
  // árabe RTL, Saj' e metros poéticos (As Mil e Uma Noites)
  'arabic-text', 'saj-block', 'bayt', 'hemistich', 'meter-badge', 'night-divider',
  // pranchas ilustradas (A Chave Ilustrada do Tarô)
  'illustration', 'plate-img',
]);

const decodificar = (s: string) => s.replace(/&#x([0-9a-f]+);/gi, (_, h: string) => String.fromCodePoint(parseInt(h, 16))).replace(/&#(\d+);/g, (_, d: string) => String.fromCodePoint(Number(d)));
const escaparAttr = (s: string) => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/**
 * O miolo (<body>) de um capítulo, só com o que o leitor sabe mostrar.
 * `resolverImagem`, quando presente, converte um `src` relativo de imagem que existe dentro do EPUB
 * para o caminho local `/biblioteca/acervo/<id>/img/<nome>`; qualquer `<img>` externa ou desconhecida é descartada.
 */
export function limparHtml(xhtml: string, resolverImagem?: (src: string) => string | null): string {
  const corpo = /<body[^>]*>([\s\S]*)<\/body>/i.exec(xhtml)?.[1] ?? '';
  let out = '';
  let pulando = 0;
  const pilha: string[] = [];
  const re = /<!--[\s\S]*?-->|<(\/?)([a-zA-Z][\w:-]*)([^>]*?)(\/?)>|([^<]+)/g;
  for (let m = re.exec(corpo); m; m = re.exec(corpo)) {
    const [, fecha, nomeBruto, attrs = '', auto, texto] = m;
    if (texto !== undefined) {
      if (!pulando) out += decodificar(texto).replace(/&(?!(amp|lt|gt|quot|#\d+|#x[0-9a-f]+);)/gi, '&amp;').replace(/</g, '&lt;');
      continue;
    }
    if (!nomeBruto) continue;
    const nome = nomeBruto.toLowerCase().replace(/^.*:/, '');
    if (SEM_CONTEUDO.has(nome)) {
      if (auto) continue;
      pulando += fecha ? -1 : 1;
      pulando = Math.max(0, pulando);
      continue;
    }
    if (pulando || !MARCAS.has(nome)) continue;
    if (fecha) {
      if (VAZIAS.has(nome)) continue;
      if (pilha.lastIndexOf(nome) >= 0) {
        while (pilha.length) {
          const t = pilha.pop()!;
          out += `</${t}>`;
          if (t === nome) break;
        }
      }
      continue;
    }
    if (nome === 'img') {
      if (!resolverImagem) continue;
      const srcBruto = /\bsrc\s*=\s*"([^"]+)"/.exec(attrs)?.[1] ?? '';
      const resolvido = srcBruto ? resolverImagem(srcBruto) : null;
      if (!resolvido) continue;
      const altBruto = decodificar(/\balt\s*=\s*"([^"]*)"/.exec(attrs)?.[1] ?? '').trim();
      out += `<img class="plate-img" src="${escaparAttr(resolvido)}" alt="${escaparAttr(altBruto)}" loading="lazy">`;
      continue;
    }
    const a: string[] = [];
    const cls = /\bclass\s*=\s*"([^"]*)"/.exec(attrs)?.[1]?.split(/\s+/).filter((c) => CLASSES.has(c)) ?? [];
    const estilo = /\bstyle\s*=\s*"([^"]*)"/.exec(attrs)?.[1] ?? '';
    if (/text-align\s*:\s*center/.test(estilo)) cls.push('centro');
    if (/font-style\s*:\s*italic/.test(estilo)) cls.push('italico');
    if (cls.length) a.push(`class="${cls.join(' ')}"`);
    const id = /\bid\s*=\s*"([A-Za-z][\w-]{0,60})"/.exec(attrs)?.[1];
    if (id) a.push(`id="${id}"`);
    if (nome === 'td' || nome === 'th') {
      const col = /\bcolspan\s*=\s*"([1-9])"/.exec(attrs)?.[1];
      if (col) a.push(`colspan="${col}"`);
    }
    const lang = /\b(?:xml:)?lang\s*=\s*"([a-zA-Z]{2,3}(?:-[a-zA-Z]{2,4})?)"/.exec(attrs)?.[1];
    if (lang) a.push(`lang="${lang}"`);
    const dir = /\bdir\s*=\s*"(rtl|ltr)"/i.exec(attrs)?.[1];
    if (dir) a.push(`dir="${dir.toLowerCase()}"`);
    if (nome === 'a') {
      const href = /\bhref\s*=\s*"([^"]*)"/.exec(attrs)?.[1] ?? '';
      const ancora = /#([A-Za-z][\w-]{0,60})$/.exec(href)?.[1];
      if (ancora) a.push(`href="#${ancora}"`);
    }
    out += `<${nome}${a.length ? ' ' + a.join(' ') : ''}>`;
    if (VAZIAS.has(nome)) continue;
    if (auto) out += `</${nome}>`;
    else pilha.push(nome);
  }
  while (pilha.length) out += `</${pilha.pop()}>`;
  return out.replace(/\n{3,}/g, '\n\n').trim();
}

const semMarcas = (html: string) => html.replace(/<[^>]+>/g, ' ').replace(/&[a-z#0-9]+;/gi, ' ');

// ---------- o EPUB ----------

/** O que o próprio EPUB diz de si (para preencher a ficha de um livro novo). */
export interface Metadados {
  titulo: string;
  autor: string;
  idioma: string;
  descricao: string;
  editora: string;
  licenca: string;
}

export function metadadosEpub(buf: Buffer): Metadados {
  const zip = lerZip(buf);
  const opfCaminho = /full-path="([^"]+)"/.exec(zip.get('META-INF/container.xml')?.toString('utf8') ?? '')?.[1] ?? '';
  const opf = zip.get(opfCaminho)?.toString('utf8') ?? '';
  const dc = (n: string) => {
    const bruto = opf.split(`<dc:${n}`)[1]?.split(`</dc:${n}>`)[0]?.replace(/^[^>]*>/, '') ?? '';
    return decodificar(semMarcas(bruto)).replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();
  };
  const direitos = dc('rights');
  return {
    titulo: dc('title'),
    autor: dc('creator'),
    idioma: dc('language') || 'pt-BR',
    descricao: dc('description'),
    editora: dc('publisher'),
    licenca: /CC BY-SA 4\.0/i.test(direitos) ? 'CC BY-SA 4.0' : /CC BY-NC 4\.0/i.test(direitos) ? 'CC BY-NC 4.0' : (direitos.split(' — ')[0] ?? ''),
  };
}

export interface Capitulo {
  titulo: string;
  html: string;
}

const EXT_IMAGEM = new Set(['.png', '.jpg', '.jpeg', '.webp']);

export interface OpcoesLerEpub {
  /** Prefixo público das imagens extraídas (ex.: `/biblioteca/acervo/a-chave-ilustrada-do-taro/img/`). */
  prefixoImagens?: string;
  /** Recebe os bytes de cada imagem referenciada pelos capítulos mantidos. */
  imagens?: Map<string, Buffer>;
}

export function lerEpub(buf: Buffer, opcoes: OpcoesLerEpub = {}): Capitulo[] {
  const zip = lerZip(buf);
  const txt = (n: string) => zip.get(n)?.toString('utf8') ?? '';
  const opfCaminho = /full-path="([^"]+)"/.exec(txt('META-INF/container.xml'))?.[1] ?? '';
  const opf = txt(opfCaminho);
  const pasta = opfCaminho.includes('/') ? opfCaminho.slice(0, opfCaminho.lastIndexOf('/') + 1) : '';
  const itens = new Map<string, string>();
  for (const m of opf.matchAll(/<item\b[^>]*>/g)) {
    const id = /\bid="([^"]+)"/.exec(m[0])?.[1];
    const href = /\bhref="([^"]+)"/.exec(m[0])?.[1];
    if (id && href) itens.set(id, href);
  }
  // títulos do sumário (nav.xhtml), por arquivo
  const navHref = [...opf.matchAll(/<item\b[^>]*properties="nav"[^>]*>/g)].map((m) => /\bhref="([^"]+)"/.exec(m[0])?.[1])[0];
  const titulos = new Map<string, string>();
  if (navHref) {
    const nav = txt(pasta + navHref);
    for (const m of nav.matchAll(/<a[^>]*href="([^"#]+)[^"]*"[^>]*>([\s\S]*?)<\/a>/g)) titulos.set(basename(m[1]!), decodificar(semMarcas(m[2]!)).replace(/\s+/g, ' ').trim());
  }
  const caps: Capitulo[] = [];
  for (const m of opf.matchAll(/<itemref\b[^>]*idref="([^"]+)"/g)) {
    const href = itens.get(m[1]!);
    if (!href) continue;
    const capCaminho = pasta + href;
    const capPasta = capCaminho.includes('/') ? capCaminho.slice(0, capCaminho.lastIndexOf('/')) : '';
    const imgsDoCap = new Map<string, Buffer>();
    const resolver = opcoes.prefixoImagens
      ? (src: string): string | null => {
          if (/^[a-z][a-z0-9+.-]*:/i.test(src) || src.startsWith('//')) return null;
          const semHash = src.split('#')[0]?.split('?')[0] ?? '';
          if (!semHash) return null;
          const interno = posix.normalize(capPasta ? `${capPasta}/${semHash}` : semHash);
          if (interno.startsWith('../') || interno.startsWith('/')) return null;
          const ext = extname(interno).toLowerCase();
          if (!EXT_IMAGEM.has(ext)) return null;
          const bytes = zip.get(interno);
          if (!bytes) return null;
          const nomeLimpo = posix.basename(interno).replace(/[^A-Za-z0-9._-]/g, '_');
          if (!nomeLimpo || nomeLimpo.startsWith('.')) return null;
          imgsDoCap.set(nomeLimpo, bytes);
          return `${opcoes.prefixoImagens}${nomeLimpo}`;
        }
      : undefined;
    const html = limparHtml(txt(capCaminho), resolver);
    if (semMarcas(html).trim().length < 20) continue; // a capa (só imagem) fica de fora: a Biblioteca desenha a dela
    if (opcoes.imagens) for (const [k, v] of imgsDoCap) opcoes.imagens.set(k, v);
    caps.push({ titulo: titulos.get(basename(href)) ?? `${caps.length + 1}`, html });
  }
  return caps;
}

// ---------- PDF pelo Word (só no computador do Alcy) ----------

/** Gera o PDF a partir do .docx pelo Word (só no Windows, com o Word instalado). */
export function gerarPdf(docx: string, pdf: string): boolean {
  const esc = (s: string) => s.replace(/'/g, "''");
  const ps = [
    "$ErrorActionPreference = 'Stop'",
    '$w = New-Object -ComObject Word.Application',
    '$w.Visible = $false',
    '$w.DisplayAlerts = 0',
    'try {',
    `  $d = $w.Documents.Open('${esc(docx)}', $false, $true)`,
    `  $d.SaveAs([ref] '${esc(pdf)}', [ref] 17)`,
    '  $d.Close([ref] 0)',
    '} finally { $w.Quit() }',
  ].join('\n');
  // O Word às vezes cai no meio (RPC indisponível) em livros grandes: tenta até 3 vezes.
  for (let tentativa = 1; tentativa <= 3; tentativa++) {
    const r = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', ps], { encoding: 'utf8' });
    if (r.status === 0 && existsSync(pdf)) return true;
    console.error(`PDF: tentativa ${tentativa} falhou${tentativa < 3 ? ', tentando de novo' : ''}`);
  }
  return false;
}

// ---------- montar ----------

/** Os problemas da ficha (vazio = tudo certo). */
export function problemasDaFicha(f: Partial<Ficha>): string[] {
  const p: string[] = [];
  if (!f.id || !/^[a-z0-9][a-z0-9-]{0,79}$/.test(f.id)) p.push('id fora do formato (letras minúsculas, números e hífen)');
  const ehTraducao = Boolean(f.titulo_original || f.idioma_original);
  if (!f.titulo || !f.autor || (ehTraducao && !f.traducao) || !f.descricao || !f.licenca) {
    p.push('faltam titulo, autor, descricao, licenca (ou traducao, em obras traduzidas)');
  }
  if (typeof f.cdd !== 'string' || !CDD_VALIDO.test(f.cdd)) p.push('cdd: o número da Classificação Decimal de Dewey (três algarismos e, se houver, o ponto: 808.2)');
  if (!Array.isArray(f.generos) || f.generos.some((g) => !/^[a-z0-9-]+$/.test(g))) p.push('generos: lista de ids (minúsculas e hífen)');
  if (!f.capa || !SIMBOLOS.includes(f.capa.simbolo) || !/^#[0-9a-f]{6}$/i.test(f.capa.fundo) || !/^#[0-9a-f]{6}$/i.test(f.capa.detalhe)) {
    p.push(`capa: fundo e detalhe em #rrggbb; simbolo: ${SIMBOLOS.join(', ')}`);
  }
  if (f.colecao !== undefined && !(COLECOES as readonly string[]).includes(f.colecao)) {
    p.push(`colecao desconhecida: ${String(f.colecao)}`);
  }
  return p;
}

function conferirFicha(f: Ficha, pasta: string): void {
  const p = problemasDaFicha(f);
  if (p.length) throw new Error(`biblioteca/${pasta}/livro.json: ${p.join('; ')}`);
}

/**
 * As pastas de livros (caminho relativo a `biblioteca/`, com "/"): toda pasta que tem um .epub ou
 * um livro.json. Pasta sem nenhum dos dois (a do autor) é procurada por dentro.
 */
export function pastasDeLivros(origem = ORIGEM): string[] {
  const out: string[] = [];
  const andar = (rel: string) => {
    const dir = join(origem, rel);
    const nomes = readdirSync(dir);
    if (rel && nomes.some((n) => n === 'livro.json' || n.toLowerCase().endsWith('.epub'))) {
      out.push(rel);
      return;
    }
    for (const n of nomes.sort()) if (!n.startsWith('.') && statSync(join(dir, n)).isDirectory()) andar(rel ? `${rel}/${n}` : n);
  };
  if (existsSync(origem)) andar('');
  return out;
}

/** O arquivo de cada formato numa pasta de livro (o primeiro com a extensão). */
export function arquivosDoLivro(dir: string): Partial<Record<Formato, string>> {
  const nomes = readdirSync(dir);
  const out: Partial<Record<Formato, string>> = {};
  for (const f of FORMATOS) {
    const n = nomes.find((x) => x.toLowerCase().endsWith(`.${f}`));
    if (n) out[f] = n;
  }
  return out;
}

const sha256Hex = (buf: Buffer | string) => createHash('sha256').update(buf).digest('hex');

const nomeSeguro = (s: string) => s.replace(/[<>:"/\\|?*\u0000-\u001f]/g, '').replace(/\s+/g, ' ').trim();

/** Lista determinística de todos os arquivos dentro de `pastaRaiz` (caminhos relativos com "/"). */
function listarArquivosRelativos(pastaRaiz: string): string[] {
  const out: string[] = [];
  const andar = (dir: string, pref: string) => {
    for (const n of readdirSync(dir).sort()) {
      if (n.startsWith('.')) continue;
      const abs = join(dir, n);
      const rel = pref ? `${pref}/${n}` : n;
      if (statSync(abs).isDirectory()) andar(abs, rel);
      else out.push(rel);
    }
  };
  if (existsSync(pastaRaiz)) andar(pastaRaiz, '');
  return out;
}

function resumirPacoteOffline(itens: readonly ArquivoOfflineDoLivro[]): { versaoHash: string; tamanhoTotal: number } {
  const ordenados = [...itens].sort((a, b) => (a.caminho < b.caminho ? -1 : a.caminho > b.caminho ? 1 : 0));
  const assinatura = ordenados.map((i) => `${i.caminho}:${i.sha256}:${i.bytes}`).join('\n');
  const tamanhoTotal = ordenados.reduce((acc, i) => acc + i.bytes, 0);
  return { versaoHash: sha256Hex(assinatura), tamanhoTotal };
}

function salvarComoDeColecao(colecao: ColecaoLivro, relDentroDaColecao: string): string | undefined {
  const ext = extname(relDentroDaColecao).toLowerCase();
  const ehDocumentoLegivel = ext === '.epub' || ext === '.pdf' || ext === '.docx' || ext === '.txt' || ext === '.md';
  if (!ehDocumentoLegivel) return undefined;
  if (colecao === 'grimorio' && relDentroDaColecao.startsWith('volumes/')) {
    // ex.: volumes/vol-01/grimorio-ekfrase-vol-01.pdf → Volumes A5/vol-01/grimorio-ekfrase-vol-01.pdf
    return `Volumes A5/${relDentroDaColecao.slice('volumes/'.length)}`;
  }
  if (colecao === 'mil-e-uma-noites' && relDentroDaColecao.startsWith('downloads/')) {
    // ex.: downloads/contos/000_prologo.../semantica/x.pdf → Contos e Tomos/...
    return relDentroDaColecao.slice('downloads/'.length);
  }
  return undefined;
}

export function montar(opcoes: { pdf?: boolean } = {}): { livros: number } {
  rmSync(SAIDA, { recursive: true, force: true });
  mkdirSync(SAIDA, { recursive: true });
  const catalogo: object[] = [];
  const ids = new Set<string>();
  for (const pasta of pastasDeLivros()) {
    const dir = join(ORIGEM, pasta);
    if (!existsSync(join(dir, 'livro.json'))) {
      console.warn(`biblioteca/${pasta}: sem livro.json (pulado)`);
      continue;
    }
    const ficha = JSON.parse(readFileSync(join(dir, 'livro.json'), 'utf8')) as Ficha & { comentario?: string };
    delete ficha.comentario;
    conferirFicha(ficha, pasta);
    if (ids.has(ficha.id)) throw new Error(`biblioteca/${pasta}/livro.json: o id "${ficha.id}" já é de outro livro`);
    ids.add(ficha.id);

    // Livros-app subordinados (As Mil e Uma Noites e Grimório Ekfrase)
    if (ficha.colecao) {
      const subPasta = ficha.colecao === 'mil-e-uma-noites' ? 'mil-noites' : 'grimorio';
      const origemColecao = join(dir, 'colecao');
      if (!existsSync(origemColecao)) throw new Error(`biblioteca/${pasta}: falta a pasta colecao/`);
      const destinoColecao = join(SAIDA, subPasta);
      cpSync(origemColecao, destinoColecao, { recursive: true });

      const saidaLivro = join(SAIDA, ficha.id);
      mkdirSync(saidaLivro, { recursive: true });
      const arquivos: Record<string, string> = {};
      // Para o Grimório Ekfrase, expomos também o Volume I ou pacote se houver; os 10 volumes ficam dentro do livro-app e na pasta offline
      const entradaBase = {
        ...ficha,
        arquivos,
        capitulos: ficha.capitulos ?? 1,
        palavras: ficha.palavras ?? 1,
      };
      const livroJsonBytes = Buffer.from(JSON.stringify({ ...entradaBase, sumario: [] }), 'utf8');
      writeFileSync(join(saidaLivro, 'livro.json'), livroJsonBytes);

      const pacoteOffline: ArquivoOfflineDoLivro[] = [
        { caminho: `${ficha.id}/livro.json`, sha256: sha256Hex(livroJsonBytes), bytes: livroJsonBytes.length },
      ];
      for (const rel of listarArquivosRelativos(destinoColecao)) {
        const buf = readFileSync(join(destinoColecao, ...rel.split('/')));
        const salvarComo = salvarComoDeColecao(ficha.colecao, rel);
        pacoteOffline.push({
          caminho: `${subPasta}/${rel}`,
          sha256: sha256Hex(buf),
          bytes: buf.length,
          ...(salvarComo ? { salvarComo } : {}),
        });
      }
      const { versaoHash, tamanhoTotal } = resumirPacoteOffline(pacoteOffline);
      catalogo.push({ ...entradaBase, versaoHash, tamanhoTotal, pacoteOffline });
      continue;
    }

    const achar = (ext: string) => readdirSync(dir).find((n) => n.toLowerCase().endsWith(ext));
    const epub = achar('.epub');
    if (!epub) throw new Error(`biblioteca/${pasta}: falta o .epub`);
    const docx = achar('.docx');
    let pdf = achar('.pdf');
    if (opcoes.pdf && docx && !pdf) {
      const destino = join(dir, docx.replace(/\.docx$/i, '.pdf'));
      console.log(`PDF de ${docx}…`);
      if (gerarPdf(join(dir, docx), destino)) pdf = basename(destino);
    }
    const imagens = new Map<string, Buffer>();
    const caps = lerEpub(readFileSync(join(dir, epub)), {
      prefixoImagens: `${ACERVO}${ficha.id}/img/`,
      imagens,
    });
    const saida = join(SAIDA, ficha.id);
    mkdirSync(saida, { recursive: true });

    const pacoteOffline: ArquivoOfflineDoLivro[] = [];

    if (imagens.size > 0) {
      const pastaImg = join(saida, 'img');
      mkdirSync(pastaImg, { recursive: true });
      for (const [nomeImg, bytesImg] of [...imagens.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
        writeFileSync(join(pastaImg, nomeImg), bytesImg);
        pacoteOffline.push({
          caminho: `${ficha.id}/img/${nomeImg}`,
          sha256: sha256Hex(bytesImg),
          bytes: bytesImg.length,
        });
      }
    }

    let palavras = 0;
    caps.forEach((c, i) => {
      palavras += semMarcas(c.html).split(/\s+/).filter(Boolean).length;
      const nomeCap = `${String(i + 1).padStart(2, '0')}.json`;
      const bytesCap = Buffer.from(JSON.stringify(c), 'utf8');
      writeFileSync(join(saida, nomeCap), bytesCap);
      pacoteOffline.push({
        caminho: `${ficha.id}/${nomeCap}`,
        sha256: sha256Hex(bytesCap),
        bytes: bytesCap.length,
      });
    });

    const arquivos: Record<string, string> = {};
    const baseLegivel = nomeSeguro(`${ficha.titulo} - ${ficha.autor}`) || ficha.id;
    for (const [ext, nome] of [
      ['epub', epub],
      ['pdf', pdf],
      ['docx', docx],
      ['txt', achar('.txt')],
      ['md', achar('.md')],
    ] as const) {
      if (!nome) continue;
      const origemArq = join(dir, nome);
      const destinoArq = join(saida, `${ficha.id}.${ext}`);
      copyFileSync(origemArq, destinoArq);
      const rel = `${ficha.id}/${ficha.id}.${ext}`;
      arquivos[ext] = rel;
      const buf = readFileSync(destinoArq);
      pacoteOffline.push({
        caminho: rel,
        sha256: sha256Hex(buf),
        bytes: buf.length,
        salvarComo: `${baseLegivel}.${ext}`,
      });
    }

    const entradaBase = { ...ficha, arquivos, capitulos: caps.length, palavras };
    const livroJsonBytes = Buffer.from(JSON.stringify({ ...entradaBase, sumario: caps.map((c) => c.titulo) }), 'utf8');
    writeFileSync(join(saida, 'livro.json'), livroJsonBytes);
    pacoteOffline.push({
      caminho: `${ficha.id}/livro.json`,
      sha256: sha256Hex(livroJsonBytes),
      bytes: livroJsonBytes.length,
    });

    const { versaoHash, tamanhoTotal } = resumirPacoteOffline(pacoteOffline);
    catalogo.push({ ...entradaBase, versaoHash, tamanhoTotal, pacoteOffline });
  }
  writeFileSync(join(SAIDA, 'catalogo.json'), JSON.stringify({ livros: catalogo }));
  return { livros: catalogo.length };
}

// rodado direto (não importado por um teste)
if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  const r = montar({ pdf: process.argv.includes('--pdf') });
  console.log(`acervo: ${r.livros} livro(s) em apps/biblioteca/public/acervo/`);
}
