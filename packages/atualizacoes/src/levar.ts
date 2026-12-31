// SPDX-License-Identifier: MPL-2.0

/**
 * LEVAR AS ATUALIZAÇÕES A UMA MÍDIA (docs/ATUALIZACOES.md §9; pedidos do Alcy em 30/12/2026): o Ekfrase Desktop e o Writer
 * OS gravam em `<mídia>/Ekfrase-Atualizacoes/<tag>/` a última versão estável do que a pessoa escolheu.
 *
 * Os ITENS são o que se escolhe: o Writer OS (a atualização de quem já o tem), a imagem completa dele (a que o Gravador grava
 * num pendrive; M3), o Desktop, o Writer antigo e o Gravador (um por sistema) e cada app do Desktop (`app-<id>`). A escolha mora na própria mídia (`escolha.json`): ela vale em qualquer computador onde a mídia for ligada, e
 * uma mídia de antes, sem o arquivo, segue recebendo só o Writer OS. O castelo é a tela inicial do Desktop, e vai junto com
 * qualquer item dele.
 *
 * Nada fica pronto na mídia sem o lacre e o SHA-256 conferidos aqui, e quem lê confere tudo de novo. Os instaladores são o caso
 * à parte: num computador sem o Desktop, quem os abre é a pessoa, com dois cliques, e ninguém mais confere. Por isso o que já
 * estava na mídia com o nome e o tamanho certos só vale depois de lido inteiro.
 */
import { lstatSync, mkdirSync, readdirSync, readFileSync, renameSync, rmdirSync, rmSync, statfsSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { RE_NOME_AVISO } from './aviso.ts';
import { baixarArquivo, baixarTexto, ErroBaixar, type Buscar, type OpcoesBaixar } from './baixar.ts';
import type { GuardaDeChaves } from './confianca.ts';
import { conferirManifesto, ErroManifesto, nomeDoManifesto, nomeDoManifestoApp } from './manifesto.ts';
import { apagarNaMidia, descerAoDisco, ehPastaComum, PASTA_NA_MIDIA, TAG_NA_MIDIA, tamanhoNaMidia } from './midia.ts';
import { conferirComAlguma, hashesDoArquivo, lerSha256, sha256DoArquivo } from './minisign.ts';
import { arquivoDe, lancamentos, type Lancamento } from './releases.ts';
import { maisNova } from './versoes.ts';

interface Programa {
  prefixo: string;
  app: string;
  /** O nome no comentário do lacre. */
  nome: string;
  /** O arquivo do manifesto que interessa; `null` = todos (o Writer OS). */
  papel: 'windows' | 'linux' | null;
}
const DESKTOP = { prefixo: 'motor-v', app: 'ekfrase-motor', nome: 'Ekfrase' };
const GRAVADOR = { prefixo: 'writer-os-v', app: 'ekfrase-gravador', nome: 'Ekfrase Gravador' };
const WRITER = { prefixo: 'writer-v', app: 'ekfrase-writer', nome: 'Ekfrase Writer' };
const PROGRAMAS: Readonly<Record<string, Programa>> = {
  'writer-os': { prefixo: 'writer-os-v', app: 'ekfrase-writer-os', nome: 'Ekfrase Writer OS', papel: null },
  'desktop-windows': { ...DESKTOP, papel: 'windows' },
  'desktop-linux': { ...DESKTOP, papel: 'linux' },
  'gravador-windows': { ...GRAVADOR, papel: 'windows' },
  'gravador-linux': { ...GRAVADOR, papel: 'linux' },
  'writer-windows': { ...WRITER, papel: 'windows' },
  'writer-linux': { ...WRITER, papel: 'linux' },
};
const PREFIXOS = [...new Set(Object.values(PROGRAMAS).map((p) => p.prefixo))];
const APP = /^app-([a-z][a-z0-9-]{1,31})$/;
const CATALOGO = 'catalogo-apps.json';

export const ITEM_WRITER_OS = 'writer-os';
/** A imagem completa (`.img.xz`), com o lacre dela, para o Gravador criar um Writer OS sem baixar nada. */
export const ITEM_IMAGEM = 'writer-os-imagem';
const IMAGEM = /^ekfrase-writer-os-[\w.-]+\.img\.xz$/;
/** O castelo, a tela inicial do Desktop: não se escolhe, vai com qualquer item do Desktop. */
export const ITEM_CASTELO = 'app-castelo';
export const ehItemDaMidia = (x: unknown): x is string => typeof x === 'string' && (Object.hasOwn(PROGRAMAS, x) || x === ITEM_IMAGEM || APP.test(x));
const prefixoDoItem = (item: string): string => (item === ITEM_IMAGEM ? PROGRAMAS[ITEM_WRITER_OS]! : PROGRAMAS[item])?.prefixo ?? DESKTOP.prefixo;

// ---------- a escolha da pessoa ----------

const ESCOLHA = 'escolha.json';

/** Os itens que servem, sem repetir (o que vier de fora, da página ou da mídia, passa por aqui). */
export const itensValidos = (x: unknown): string[] => (Array.isArray(x) ? [...new Set((x as unknown[]).slice(0, 100).filter(ehItemDaMidia))].filter((i) => i !== ITEM_CASTELO) : []);

/** O que a pessoa escolheu para esta mídia; sem o arquivo (ou com ele estragado), só o Writer OS. */
export function lerEscolha(raiz: string): string[] {
  const f = join(raiz, PASTA_NA_MIDIA, ESCOLHA);
  const tamanho = tamanhoNaMidia(f);
  if (tamanho === null || tamanho > 8192) return [ITEM_WRITER_OS];
  try {
    const itens = itensValidos((JSON.parse(readFileSync(f, 'utf8')) as { itens?: unknown } | null)?.itens);
    return itens.length ? itens : [ITEM_WRITER_OS];
  } catch {
    return [ITEM_WRITER_OS];
  }
}

/** Cria a pasta (a marca de que a pessoa escolheu a mídia) e guarda nela o que vai. */
export function gravarEscolha(raiz: string, itens: readonly string[]): void {
  const base = join(raiz, PASTA_NA_MIDIA);
  mkdirSync(base, { recursive: true });
  if (!ehPastaComum(base)) throw new Error('não é uma pasta comum');
  const f = join(base, ESCOLHA);
  apagarNaMidia(f);
  writeFileSync(f, `${JSON.stringify({ v: 1, itens: itensValidos(itens) })}\n`, { flag: 'wx' });
  descerAoDisco(f);
}

// ---------- o que há para levar ----------

/** Um app do catálogo assinado do Desktop (o `AppDoCatalogo` do `@ekfrase/motor`). */
export interface AppParaLevar {
  id: string;
  versao: string;
  tamanho: number;
  sha256: string;
}

export interface OrigemParaLevar {
  buscar: Buscar;
  guarda: GuardaDeChaves;
  api?: string;
  /** Confere o lacre do catálogo dos apps e devolve a lista, ou `null`. Sem isto, os apps não entram. */
  conferirApps?: (catalogo: string, lacre: string) => readonly AppParaLevar[] | null;
}

interface Arquivo {
  nome: string;
  url: string;
  tamanho: number;
  sha256: string;
  /** Um programa que a pessoa abre à mão no outro computador, ou a imagem, que ela pode gravar com o Rufus: se confere sempre, também com `rapido`. */
  seAbre: boolean;
  /** A imagem não está num manifesto: o lacre é dela mesma, e se confere depois de baixar. */
  lacre?: { texto: string; comentario: string };
}
/** Um item no lançamento de onde ele vem: os textos assinados (já conferidos) e os arquivos que eles prometem. */
interface Colhido {
  item: string;
  versao: string;
  l: Lancamento;
  textos: { nome: string; texto: string }[];
  arquivos: Arquivo[];
}

/** O que está em um lugar só para uma ida: a lista dos lançamentos e cada texto pequeno se pedem uma vez. */
class Colheita {
  readonly #o: OrigemParaLevar;
  readonly #listas = new Map<string, Promise<Lancamento[]>>();
  readonly #textos = new Map<string, Promise<string>>();
  readonly #chaves = new Map<string, Promise<number>>();
  #resposta: Promise<Response> | null = null;

  constructor(o: OrigemParaLevar) {
    this.#o = o;
  }

  lista(prefixo: string): Promise<Lancamento[]> {
    let p = this.#listas.get(prefixo);
    if (!p) {
      // os três prefixos leem a mesma lista: um pedido só ao GitHub
      const uma: Buscar = async (url, init) => (await (this.#resposta ??= this.#o.buscar(url, init))).clone();
      p = lancamentos(uma, { prefixo, canal: 'estavel', ...(this.#o.api ? { api: this.#o.api } : {}) });
      this.#listas.set(prefixo, p);
    }
    return p;
  }

  texto(url: string, maximo: number): Promise<string> {
    let p = this.#textos.get(url);
    if (!p) this.#textos.set(url, (p = baixarTexto(this.#o.buscar, url, { maximo })));
    return p;
  }

  /** Os avisos de chave nova do lançamento entram antes de conferir. */
  #avisos(l: Lancamento): Promise<number> {
    let g = this.#chaves.get(l.tag);
    if (!g) this.#chaves.set(l.tag, (g = this.#o.guarda.doLancamento(l, this.#o.buscar)));
    return g;
  }

  /** O texto e o lacre dele, ou `null` se o lançamento não traz os dois. */
  async #par(l: Lancamento, nome: string): Promise<{ texto: string; lacre: string } | null> {
    const [a, s] = [arquivoDe(l, nome), arquivoDe(l, `${nome}.minisig`)];
    if (!a || !s) return null;
    await this.#avisos(l);
    return { texto: await this.texto(a.url, 1 << 20), lacre: await this.texto(s.url, 4096) };
  }

  /** A imagem completa mais nova. O `.sha256` e o lacre vão junto na mídia, porque é por eles que o Gravador a confere. */
  async #imagem(): Promise<Colhido | null> {
    for (const l of await this.lista(prefixoDoItem(ITEM_IMAGEM))) {
      const img = l.arquivos.find((a) => IMAGEM.test(a.nome));
      const [s, m] = img ? [arquivoDe(l, `${img.nome}.sha256`), arquivoDe(l, `${img.nome}.minisig`)] : [];
      if (!img || !s || !m) continue;
      const [soma, lacre] = [await this.texto(s.url, 4096), await this.texto(m.url, 4096)];
      const sha256 = lerSha256(soma);
      if (!sha256) throw new ErroManifesto('formato', s.nome);
      await this.#avisos(l);
      const arquivo: Arquivo = { nome: img.nome, url: img.url, tamanho: img.tamanho, sha256, seAbre: true, lacre: { texto: lacre, comentario: `Ekfrase Writer OS ${l.versao}` } };
      return { item: ITEM_IMAGEM, versao: l.versao, l, textos: [{ nome: s.nome, texto: soma }, { nome: m.nome, texto: lacre }], arquivos: [arquivo] };
    }
    return null;
  }

  /** O item na versão mais nova que o traz, conferido; `null` = nenhum lançamento o traz. */
  async item(item: string): Promise<Colhido | null> {
    if (item === ITEM_IMAGEM) return this.#imagem();
    const p = PROGRAMAS[item];
    if (!p) return (await this.apps()).find((x) => x.item === item) ?? null;
    for (const l of await this.lista(p.prefixo)) {
      const c: Colhido = { item, versao: l.versao, l, textos: [], arquivos: [] };
      // o Writer OS vai inteiro: a imagem e o pacote só do app (quem recebe escolhe)
      for (const tipo of p.papel === null ? (['atualizacao', 'app'] as const) : (['atualizacao'] as const)) {
        const nome = tipo === 'app' ? nomeDoManifestoApp(p.app, l.versao) : nomeDoManifesto(p.app, l.versao);
        const par = await this.#par(l, nome);
        if (!par) continue;
        const m = conferirManifesto(par.texto, par.lacre, { chaves: this.#o.guarda.chaves(), app: p.app, nome: p.nome, versao: l.versao, tipo });
        const meus = m.arquivos.filter((a) => p.papel === null || a.papel === p.papel);
        if (!meus.length) continue;
        c.textos.push({ nome, texto: par.texto }, { nome: `${nome}.minisig`, texto: par.lacre });
        for (const a of meus) {
          const url = arquivoDe(l, a.nome)?.url;
          if (!url) throw new ErroManifesto('formato', `falta ${a.nome} no Release`);
          c.arquivos.push({ nome: a.nome, url, tamanho: a.tamanho, sha256: a.sha256, seAbre: p.papel !== null });
        }
      }
      if (c.arquivos.length) return c;
    }
    return null;
  }

  /** Cada app do catálogo mais novo, na maior versão que o lançamento traz. */
  async apps(): Promise<Colhido[]> {
    if (!this.#o.conferirApps) return [];
    for (const l of await this.lista(DESKTOP.prefixo)) {
      const par = await this.#par(l, CATALOGO);
      if (!par) continue;
      const lista = this.#o.conferirApps(par.texto, par.lacre);
      if (!lista) throw new ErroManifesto('lacre', CATALOGO);
      const textos = [{ nome: CATALOGO, texto: par.texto }, { nome: `${CATALOGO}.minisig`, texto: par.lacre }];
      const porId = new Map<string, Colhido>();
      for (const a of lista) {
        const nome = `${a.id}-${a.versao}.ekfr`;
        const url = arquivoDe(l, nome)?.url;
        const antes = porId.get(a.id);
        if (!url || !APP.test(`app-${a.id}`) || (antes && !maisNova(a.versao, antes.versao))) continue;
        porId.set(a.id, { item: `app-${a.id}`, versao: a.versao, l, textos, arquivos: [{ nome, url, tamanho: a.tamanho, sha256: a.sha256, seAbre: false }] });
      }
      return [...porId.values()];
    }
    return [];
  }
}

export interface OpcaoDaMidia {
  item: string;
  versao: string;
  /** Quanto ocupa na mídia, em bytes. */
  tamanho: number;
}

/** Tudo o que dá para levar agora, com o tamanho de cada item. Um item que não confere fica de fora. */
export async function opcoesDaMidia(o: OrigemParaLevar): Promise<OpcaoDaMidia[]> {
  const c = new Colheita(o);
  await c.lista(DESKTOP.prefixo); // sem internet, o erro é este
  const semOQueFalhou = <T>(p: Promise<T>, vazio: T): Promise<T> => p.catch(() => vazio);
  const programas = await Promise.all([ITEM_WRITER_OS, ITEM_IMAGEM, ...Object.keys(PROGRAMAS).slice(1)].map((i) => semOQueFalhou(c.item(i), null)));
  return [...programas, ...(await semOQueFalhou(c.apps(), []))].flatMap((x) => (x ? [{ item: x.item, versao: x.versao, tamanho: x.arquivos.reduce((n, a) => n + a.tamanho, 0) }] : []));
}

// ---------- levar ----------

export interface LevarParaAMidia extends OrigemParaLevar {
  /** A raiz da mídia (`E:\`, `/media/…`). */
  raiz: string;
  /** O que vai. O que está na mídia dos mesmos programas e não está aqui sai dela. */
  itens: readonly string[];
  /** Só estes prefixos de tag (o Writer OS só cuida do `writer-os-v`); o resto da mídia fica como está. */
  prefixos?: readonly string[];
  /** O que está indo agora e quanto já foi do total (de todos os arquivos). */
  aoAndar?: (agora: ItemLevado, feito: number, total: number) => void;
  /** O que já está na mídia só tem os nomes e os tamanhos olhados, sem ler tudo de novo (quem recebe confere o lacre), menos os instaladores. */
  rapido?: boolean;
  /** O que já foi lido inteiro nesta ligação da mídia, para não ler de novo a cada busca. Só na memória, e some com ela. */
  conferidos?: Set<string>;
  /** Parar no meio (a mídia saiu): o que já veio fica no `.parte` e continua na próxima vez. */
  sinal?: AbortSignal;
  /** Há algo para gravar: o primeiro item que vai. */
  aoComecar?: (primeiro: ItemLevado) => void;
  /** Como baixar um arquivo grande (o Writer OS baixa num processo à parte). */
  baixar?: (url: string, destino: string, o: OpcoesBaixar) => Promise<void>;
}

export interface ItemLevado {
  item: string;
  versao: string;
}

/** As pastas de versões de um prefixo numa mídia, menos as `ficam` (as inacabadas também). */
function tirarVersoes(base: string, prefixo: string, ficam: ReadonlySet<string>): void {
  for (const x of readdirSync(base)) {
    const tag = x.replace(/\.parte$/, '');
    if (!TAG_NA_MIDIA.test(tag) || !tag.startsWith(prefixo) || ficam.has(tag)) continue;
    try {
      apagarNaMidia(join(base, x));
    } catch {
      // aberta em outro programa, ou com algo que não é nosso: fica
    }
  }
}

/** Tira da mídia as atualizações e a pasta, se não sobrar nada nela. `false` = a pasta ficou. */
export function tirarDaMidia(raiz: string): boolean {
  const base = join(raiz, PASTA_NA_MIDIA);
  if (!ehPastaComum(base)) return true;
  for (const p of PREFIXOS) tirarVersoes(base, p, new Set());
  try {
    apagarNaMidia(join(base, ESCOLHA));
    rmdirSync(base);
    return true;
  } catch {
    return false;
  }
}

/** O que vai em uma pasta de versão. */
interface Pasta {
  l: Lancamento;
  textos: Map<string, string>;
  arquivos: Map<string, Arquivo & { de: ItemLevado }>;
}

const textoNaMidia = (f: string): string | null => {
  const t = tamanhoNaMidia(f);
  return t === null || t > 1 << 20 ? null : readFileSync(f, 'utf8');
};

/**
 * Leva os `itens` à mídia, na última versão estável. A pasta de uma versão nova só ganha o nome da tag no fim; numa que já
 * está lá, cada manifesto entra depois dos arquivos dele. O que não foi escolhido e as versões de antes saem por último.
 */
export async function levarParaAMidia(o: LevarParaAMidia): Promise<{ jaEstava: boolean; levados: ItemLevado[] }> {
  const colheita = new Colheita(o);
  const prefixos = o.prefixos ?? PREFIXOS;
  const pedidos = itensValidos(o.itens).filter((i) => prefixos.includes(prefixoDoItem(i)));
  if (o.conferirApps && pedidos.some((i) => prefixoDoItem(i) === DESKTOP.prefixo)) pedidos.push(ITEM_CASTELO);
  const colhidos: Colhido[] = [];
  for (const i of pedidos) {
    const c = await colheita.item(i);
    if (c) colhidos.push(c);
  }
  if (!colhidos.length) throw new ErroBaixar('sem-rede', 'nenhum lançamento');
  const levados = colhidos.map(({ item, versao }) => ({ item, versao }));

  const pastas = new Map<string, Pasta>();
  for (const c of colhidos) {
    let p = pastas.get(c.l.tag);
    if (!p) pastas.set(c.l.tag, (p = { l: c.l, textos: new Map(), arquivos: new Map() }));
    for (const t of c.textos) p.textos.set(t.nome, t.texto);
    for (const a of c.arquivos) p.arquivos.set(a.nome, { ...a, de: { item: c.item, versao: c.versao } });
  }
  // os avisos de chave nova vão sempre: quem está sem internet também precisa aprender a chave
  for (const p of pastas.values()) for (const a of p.l.arquivos) if (RE_NOME_AVISO.test(a.nome.replace(/\.minisig$/, ''))) p.textos.set(a.nome, await colheita.texto(a.url, 65536));

  const base = join(o.raiz, PASTA_NA_MIDIA);
  const conferidos = o.conferidos ?? new Set<string>();
  const marca = (a: Arquivo, f: string): string => `${a.nome}\0${a.sha256}\0${lstatSync(f).mtimeMs}`;
  /** O arquivo inteiro, lido: o SHA-256 e, na imagem, o lacre dela com a versão certa. */
  const ehOCerto = async (a: Arquivo, f: string): Promise<boolean> => {
    if (!a.lacre) return (await sha256DoArquivo(f)) === a.sha256;
    const h = await hashesDoArquivo(f);
    const r = conferirComAlguma(o.guarda.chaves(), a.lacre.texto, h.blake2b);
    return h.sha256 === a.sha256 && r.ok && r.comentario === a.lacre.comentario;
  };
  /** O arquivo que está na mídia é o do manifesto? */
  const confere = async (a: Arquivo, f: string): Promise<boolean> => {
    if (tamanhoNaMidia(f) !== a.tamanho) return false;
    if (o.rapido && !a.seAbre) return true;
    const m = marca(a, f);
    if (conferidos.has(m)) return true;
    if (!(await ehOCerto(a, f))) return false;
    conferidos.add(m);
    return true;
  };
  const inteira = async (tag: string, p: Pasta): Promise<boolean> => {
    const pasta = join(base, tag);
    if (!ehPastaComum(pasta) || ![...p.textos].every(([nome, texto]) => textoNaMidia(join(pasta, nome)) === texto)) return false;
    for (const a of p.arquivos.values()) if (!(await confere(a, join(pasta, a.nome)))) return false;
    return true;
  };
  /** A mídia pode ter vindo de qualquer lugar, e ser trocada no meio: um link no caminho levaria a outra pasta deste computador. */
  const soPastasComuns = (...caminhos: string[]) => {
    for (const p of [base, ...caminhos]) if (!ehPastaComum(p)) throw new ErroManifesto('formato', `${p} não é uma pasta comum`);
  };
  const arrumar = () => {
    soPastasComuns(...[...pastas.keys()].map((tag) => join(base, tag)));
    for (const x of prefixos) tirarVersoes(base, x, new Set(pastas.keys()));
    // na pasta que fica, o que a pessoa deixou de escolher
    for (const [tag, p] of pastas) {
      apagarNaMidia(join(base, `${tag}.parte`));
      for (const nome of readdirSync(join(base, tag))) if (!p.arquivos.has(nome) && !p.textos.has(nome)) apagarNaMidia(join(base, tag, nome));
    }
  };
  let jaEstava = ehPastaComum(base);
  for (const [tag, p] of pastas) jaEstava &&= await inteira(tag, p);
  if (o.rapido && jaEstava) {
    arrumar();
    return { jaEstava, levados };
  }

  const parar = () => {
    if (o.sinal?.aborted) throw new ErroBaixar('cancelado');
  };
  parar();
  o.aoComecar?.(levados[0]!);
  // onde cada pasta é gravada: a versão que já está lá se completa no lugar, a nova nasce com outro nome
  const obra = new Map([...pastas.keys()].map((tag) => [tag, ehPastaComum(join(base, tag)) ? join(base, tag) : join(base, `${tag}.parte`)]));
  for (const p of [base, ...obra.values()]) {
    mkdirSync(p, { recursive: true });
    soPastasComuns(p);
  }
  const tudo = [...pastas].flatMap(([tag, p]) => [...p.arquivos.values()].map((a) => ({ a, f: join(obra.get(tag)!, a.nome) })));
  // uma mídia pequena não tem lugar para duas versões: a de antes sai primeiro
  const livre = () => {
    const f = statfsSync(o.raiz);
    return f.bavail * f.bsize;
  };
  const falta = tudo.reduce((n, { a, f }) => n + Math.max(0, a.tamanho - (tamanhoNaMidia(f) ?? tamanhoNaMidia(`${f}.parte`) ?? 0)), 0);
  if (falta > livre()) for (const x of prefixos) tirarVersoes(base, x, new Set(pastas.keys()));
  if (falta > livre()) throw new ErroBaixar('sem-espaco', `faltam ${falta - livre()} bytes`);

  const total = tudo.reduce((n, { a }) => n + a.tamanho, 0);
  const baixar = o.baixar ?? ((url: string, destino: string, op: OpcoesBaixar) => baixarArquivo(o.buscar, url, destino, op));
  let prontos = 0;
  for (const { a, f } of tudo) {
    parar();
    soPastasComuns(dirname(f));
    if (!(await confere(a, f))) {
      apagarNaMidia(f);
      if (tamanhoNaMidia(`${f}.parte`) === null) apagarNaMidia(`${f}.parte`);
      const antes = prontos;
      await baixar(a.url, f, { tamanho: a.tamanho, gravarACada: 16 << 20, sinal: o.sinal, aoBaixar: (feito) => o.aoAndar?.(a.de, antes + feito, total) });
      if (!(await ehOCerto(a, f))) {
        rmSync(f, { force: true });
        throw new ErroManifesto('lacre', a.nome);
      }
      conferidos.add(marca(a, f));
    }
    prontos += a.tamanho;
  }
  for (const [tag, p] of pastas) {
    const pasta = obra.get(tag)!;
    soPastasComuns(pasta);
    for (const [nome, texto] of p.textos) {
      const f = join(pasta, nome);
      if (textoNaMidia(f) === texto) continue;
      apagarNaMidia(f);
      writeFileSync(f, texto, { flag: 'wx' });
      descerAoDisco(f);
    }
  }
  parar();
  for (const [tag] of pastas) {
    const [de, para] = [obra.get(tag)!, join(base, tag)];
    descerAoDisco(de, true);
    if (de !== para) renameSync(de, para);
  }
  descerAoDisco(base, true);
  arrumar();
  return { jaEstava, levados };
}
