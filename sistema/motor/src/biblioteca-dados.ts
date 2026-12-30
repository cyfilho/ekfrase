// SPDX-License-Identifier: MPL-2.0

/**
 * GERENCIADOR OFFLINE DA BIBLIOTECA NO MOTOR DESKTOP (sem Electron, testável no Vitest).
 *
 * - O pacote `.ekfr` da Biblioteca chega sem nenhum livro baixado, só com o catálogo leve.
 * - Ao baixar o primeiro livro (ou todos), o Motor cria a pasta «Biblioteca Ekfrase» no local
 *   escolhido pela pessoa.
 * - Os arquivos legíveis (EPUB, PDF, DOCX, TXT, MD e volumes A5) ficam salvos SEM criptografia em
 *   `Biblioteca Ekfrase/<Nome do Livro>/`, prontos para abrir tanto pelo app quanto direto na pasta.
 * - Os arquivos internos do leitor (JSONs de capítulos, imagens locais do EPUB, dados dos livros-app)
 *   ficam em `Biblioteca Ekfrase/.leitor/` e o índice em `Biblioteca Ekfrase/.biblioteca-ekfrase.json`.
 * - Cada arquivo baixado tem o caminho conferido (sem traversal) e o SHA-256 validado antes de entrar
 *   na pasta definitiva.
 * - Ao atualizar livros cuja `versaoHash` mudou na nuvem, a pessoa escolhe quais livros atualizar e
 *   se quer substituir a versão antiga (`substituir`) ou manter a antiga junto (`manter-antiga`,
 *   guardada em `Biblioteca Ekfrase/<Livro>/Versões anteriores/<data>/`).
 */
import { createHash, randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, readFile, readdir, rename, rm, rmdir, stat, writeFile } from 'node:fs/promises';
import { basename, dirname, extname, join, relative, resolve, sep } from 'node:path';
import { TIPOS } from '../../writer-os/casca/src/motor/servir.ts';
import { CANAIS_BIBLIOTECA } from './castelo.ts';

export { CANAIS_BIBLIOTECA };
export const BIBLIOTECA = 'biblioteca';
export const NOME_PASTA_BIBLIOTECA = 'Biblioteca Ekfrase';
const MANIFESTO_LOCAL = '.biblioteca-ekfrase.json';
const PASTA_LEITOR = '.leitor';
const PASTA_VERSOES_ANTIGAS = 'Versões anteriores';
const FORMATOS_ORDENADOS = ['epub', 'pdf', 'docx', 'txt', 'md'] as const;
const FORMATOS_PERMITIDOS = new Set<string>(FORMATOS_ORDENADOS);
const CAMINHO_ACERVO_OK = /^[a-zA-Z0-9][a-zA-Z0-9._/-]{0,240}$/;
const SHA256_OK = /^[0-9a-f]{64}$/;
const ID_LIVRO_OK = /^[a-z0-9][a-z0-9-]{0,120}$/;

export type ModoAtualizacaoLivro = 'substituir' | 'manter-antiga';

export interface SelecaoArquivosLivro {
  /** Incluir os arquivos internos de leitura no aplicativo (capítulos JSON, imagens, dados de livro-app). */
  readonly leitor?: boolean;
  /** Formatos legíveis a baixar na pasta do livro (ex.: `['md']`, `['epub', 'pdf', 'txt', 'md']`). */
  readonly formatos?: readonly string[];
}

export interface ArquivoPacoteLivro {
  readonly caminho: string;
  readonly bytes: number;
  readonly sha256: string;
  readonly salvarComo?: string;
}

export interface LivroCatalogoMotor {
  readonly id: string;
  readonly titulo: string;
  readonly arquivos?: Readonly<Record<string, string>>;
  readonly versaoHash?: string;
  readonly tamanhoTotal?: number;
  readonly pacoteOffline?: readonly ArquivoPacoteLivro[];
  readonly [k: string]: unknown;
}

export interface RegistroArquivoLocal {
  readonly sha256: string;
  readonly bytes: number;
  /** Caminho relativo a `Biblioteca Ekfrase/` (em `/`). */
  readonly localRel: string;
  readonly legivel: boolean;
}

export interface RegistroLivroLocal {
  readonly id: string;
  readonly titulo: string;
  readonly pastaLivro: string;
  readonly versaoHash: string;
  readonly baixadoEm: string;
  readonly formatos: readonly string[];
  readonly arquivos: Readonly<Record<string, RegistroArquivoLocal>>;
}

interface ManifestoPastaLocal {
  readonly versao: 1;
  readonly livros: Record<string, RegistroLivroLocal>;
}

interface ConfigBibliotecaMotor {
  pasta: string | null;
  catalogoNuvem: LivroCatalogoMotor[] | null;
  atualizadoEm: string | null;
}

export interface LivroBaixadoResumo {
  readonly id: string;
  readonly titulo: string;
  readonly pastaLivro: string;
  readonly versaoHash: string;
  readonly baixadoEm: string;
  /** Formatos legíveis cujos arquivos existem no disco neste momento. */
  readonly formatos: readonly string[];
  /** Formatos que tinham sido baixados, mas cujos arquivos foram removidos ou movidos da pasta. */
  readonly formatosAusentes: readonly string[];
  /** Todos os arquivos internos de leitura no aplicativo existem no disco? */
  readonly leitorPresente: boolean;
  /** O leitor interno tinha sido baixado, mas algum arquivo sumiu do disco? */
  readonly leitorAusente: boolean;
  /** Verdadeiro se algum arquivo já baixado deste livro não foi encontrado no disco. */
  readonly temAusentes: boolean;
}

export interface LivroAusenteNoDisco {
  readonly id: string;
  readonly titulo: string;
  readonly formatosAusentes: readonly string[];
  readonly leitorAusente: boolean;
}

export interface AtualizacaoDeLivro {
  readonly id: string;
  readonly titulo: string;
  readonly versaoLocal: string;
  readonly versaoNuvem: string;
  readonly tamanhoTotal: number;
}

export interface EstadoBibliotecaDesktop {
  readonly transporte: 'nuvem' | 'p2p';
  readonly pasta: string | null;
  readonly atualizadoEm: string | null;
  readonly baixados: readonly LivroBaixadoResumo[];
  readonly ausentesNoDisco: readonly LivroAusenteNoDisco[];
  readonly atualizacoes: readonly AtualizacaoDeLivro[];
}

export interface AndamentoDownloadDesktop {
  readonly id: string;
  readonly titulo: string;
  readonly feitos: number;
  readonly total: number;
  readonly fase: 'baixando' | 'concluido' | 'erro';
}

export interface ResultadoSincronia {
  readonly ok: boolean;
  readonly catalogo?: readonly LivroCatalogoMotor[];
  readonly estado?: EstadoBibliotecaDesktop;
  readonly erro?: string;
}

export interface ResultadoDownload {
  readonly ok: boolean;
  readonly baixados: readonly string[];
  readonly estado?: EstadoBibliotecaDesktop;
  readonly erro?: string;
}

export interface ResultadoExclusao {
  readonly ok: boolean;
  readonly excluidos: number;
  readonly estado?: EstadoBibliotecaDesktop;
  readonly erro?: string;
}

/** A extensão de um caminho, sem o ponto e em minúsculas (`''` se não tiver). */
const extensaoDe = (caminho: string): string => extname(caminho).slice(1).toLowerCase();

/** Extrai o formato legível (`epub`, `pdf`, `docx`, `txt`, `md`) de um item do pacote offline, ou `null` para arquivos do leitor. */
export function formatoDeArquivoPacote(arq: Pick<ArquivoPacoteLivro, 'salvarComo'>): string | null {
  if (typeof arq.salvarComo !== 'string' || !caminhoLegivelSeguro(arq.salvarComo)) return null;
  return extensaoDe(arq.salvarComo);
}

function formatoDeRegistroLocal(item: RegistroArquivoLocal): string | null {
  if (!item.legivel) return null;
  const ext = extensaoDe(item.localRel);
  return FORMATOS_PERMITIDOS.has(ext) ? ext : null;
}

/** As partes de um livro que se baixam e se excluem: cada formato e o leitor. */
const PARTE_LEITOR = 'leitor';
const parteDoPacote = (arq: Pick<ArquivoPacoteLivro, 'salvarComo'>): string => formatoDeArquivoPacote(arq) ?? PARTE_LEITOR;
const parteDoRegistro = (item: RegistroArquivoLocal): string => formatoDeRegistroLocal(item) ?? PARTE_LEITOR;

/** Sanitiza a seleção granular vinda do IPC/renderer (`{ [livroId]: { leitor?, formatos? } }`). */
export function sanitizarSelecao(raw: unknown): Record<string, SelecaoArquivosLivro> | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const out: Record<string, SelecaoArquivosLivro> = {};
  let temAlgum = false;
  for (const [id, val] of Object.entries(raw as Record<string, unknown>)) {
    if (!ID_LIVRO_OK.test(id) || !val || typeof val !== 'object' || Array.isArray(val)) continue;
    const obj = val as Record<string, unknown>;
    const leitor = typeof obj['leitor'] === 'boolean' ? obj['leitor'] : undefined;
    const formatos = Array.isArray(obj['formatos'])
      ? [...new Set(obj['formatos'].filter((f): f is string => typeof f === 'string' && FORMATOS_PERMITIDOS.has(f)))]
      : undefined;
    if (leitor !== undefined || formatos !== undefined) {
      out[id] = { ...(leitor !== undefined ? { leitor } : {}), ...(formatos !== undefined ? { formatos } : {}) };
      temAlgum = true;
    }
  }
  return temAlgum ? out : undefined;
}

/** Confere se um caminho relativo do acervo é seguro (sem `..`, sem barra inicial, sem barra invertida). */
export function caminhoAcervoSeguro(c: unknown): c is string {
  if (typeof c !== 'string' || !CAMINHO_ACERVO_OK.test(c)) return false;
  if (c.includes('..') || c.includes('\\') || c.startsWith('/') || c.endsWith('/')) return false;
  return c.split('/').every((seg) => seg.length > 0 && seg !== '.' && seg !== '..');
}

/** Transforma um título de livro em um nome de pasta legível e seguro no Windows/Linux/macOS. */
export function nomePastaLivroSeguro(titulo: string, fallbackId: string): string {
  const limpo = titulo
    .replace(/[<>:"/\\|?*\x00-\x1f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/\.+$/g, '')
    .slice(0, 96);
  if (!limpo || limpo === '.' || limpo === '..' || /^(con|prn|aux|nul|com\d|lpt\d)$/i.test(limpo)) {
    return fallbackId;
  }
  return limpo;
}

/**
 * Confere se um `salvarComo` relativo (ex.: `Poética.epub` ou `Volumes A5/Vol. 01.pdf`) fica estritamente dentro da pasta do
 * livro e é de um formato de leitura. O catálogo vem do servidor escolhido: sem conferir a extensão, um catálogo hostil gravaria
 * um programa na pasta e «Abrir PDF» o executaria.
 */
export function caminhoLegivelSeguro(rel: unknown): rel is string {
  if (typeof rel !== 'string' || rel.length === 0 || rel.length > 220) return false;
  if (rel.includes('\\') || rel.includes('\0') || rel.startsWith('/') || rel.endsWith('/')) return false;
  if (!FORMATOS_PERMITIDOS.has(extensaoDe(rel))) return false;
  const partes = rel.split('/');
  return partes.every((seg) => {
    if (!seg || seg === '.' || seg === '..') return false;
    if (/[<>:"|?*\x00-\x1f]/.test(seg)) return false;
    return true;
  });
}

/** Garante que `alvo` fica estritamente dentro de `raiz` (proteção contra path traversal). */
export function dentroDe(raiz: string, alvo: string): boolean {
  const r = resolve(raiz);
  const a = resolve(alvo);
  if (a === r) return false;
  const rel = relative(r, a);
  return rel.length > 0 && !rel.startsWith('..') && !rel.includes(`..${sep}`) && !rel.startsWith(sep);
}

/** Resolve o caminho definitivo da pasta «Biblioteca Ekfrase» a partir do local escolhido pela pessoa. */
export function resolverPastaBiblioteca(pastaEscolhida: string): string {
  const abs = resolve(pastaEscolhida);
  if (basename(abs).toLowerCase() === NOME_PASTA_BIBLIOTECA.toLowerCase()) return abs;
  return join(abs, NOME_PASTA_BIBLIOTECA);
}

/** Valida a estrutura de um `catalogo.json` (`{ livros: [...] }`, ou lista pura no config interno). */
export function validarCatalogoMotor(raw: unknown): LivroCatalogoMotor[] | null {
  let lista: unknown;
  if (Array.isArray(raw)) {
    lista = raw;
  } else if (raw && typeof raw === 'object' && Array.isArray((raw as { livros?: unknown }).livros)) {
    lista = (raw as { livros: unknown[] }).livros;
  } else {
    return null;
  }
  const saida: LivroCatalogoMotor[] = [];
  for (const item of lista as unknown[]) {
    if (!item || typeof item !== 'object') return null;
    const l = item as Record<string, unknown>;
    if (typeof l['id'] !== 'string' || !ID_LIVRO_OK.test(l['id'])) return null;
    if (typeof l['titulo'] !== 'string' || !l['titulo'].trim()) return null;
    if (l['pacoteOffline'] !== undefined) {
      if (!Array.isArray(l['pacoteOffline'])) return null;
      for (const arq of l['pacoteOffline']) {
        if (!arq || typeof arq !== 'object') return null;
        const a = arq as Record<string, unknown>;
        if (!caminhoAcervoSeguro(a['caminho'])) return null;
        if (typeof a['bytes'] !== 'number' || !Number.isInteger(a['bytes']) || a['bytes'] < 0) return null;
        if (typeof a['sha256'] !== 'string' || !SHA256_OK.test(a['sha256'])) return null;
        if (a['salvarComo'] !== undefined && !caminhoLegivelSeguro(a['salvarComo'])) return null;
      }
    }
    saida.push(item as LivroCatalogoMotor);
  }
  return saida;
}

function carimboPasta(agora = new Date()): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${agora.getFullYear()}-${p(agora.getMonth() + 1)}-${p(agora.getDate())}_${p(agora.getHours())}-${p(agora.getMinutes())}-${p(agora.getSeconds())}`;
}

async function gravarJsonAtomico(arquivo: string, dado: unknown): Promise<void> {
  await mkdir(dirname(arquivo), { recursive: true });
  const tmp = `${arquivo}.${randomUUID()}.tmp`;
  await writeFile(tmp, `${JSON.stringify(dado, null, 2)}\n`, 'utf8');
  await rename(tmp, arquivo);
}

export interface OpcoesBibliotecaNoMotor {
  /** Arquivo de configuração no Motor (`<userData>/motor/biblioteca.json`). */
  readonly arquivoConfig: string;
  /** Caminho do `catalogo.json` leve que veio no pacote instalado da Biblioteca (fallback offline). */
  readonly catalogoEmbutido: () => string | null;
  /** Busca um arquivo do acervo na nuvem escolhida (ex.: `catalogo.json` ou `aradia/01.json`). */
  readonly buscarNaNuvem: (caminhoRelativo: string) => Promise<Uint8Array | null>;
  /** Tira um arquivo do disco (os testes simulam o arquivo aberto em outro programa). */
  readonly removerArquivo?: (caminho: string) => Promise<void>;
}

export class BibliotecaNoMotor {
  readonly #arquivoConfig: string;
  readonly #catalogoEmbutido: () => string | null;
  readonly #buscarNaNuvem: (caminhoRelativo: string) => Promise<Uint8Array | null>;
  readonly #removerArquivo: (caminho: string) => Promise<void>;
  #config: ConfigBibliotecaMotor = { pasta: null, catalogoNuvem: null, atualizadoEm: null };
  #carregado = false;

  constructor(o: OpcoesBibliotecaNoMotor) {
    this.#arquivoConfig = o.arquivoConfig;
    this.#catalogoEmbutido = o.catalogoEmbutido;
    this.#buscarNaNuvem = o.buscarNaNuvem;
    this.#removerArquivo = o.removerArquivo ?? ((c) => rm(c, { force: true }));
  }

  async #carregarConfig(): Promise<ConfigBibliotecaMotor> {
    if (this.#carregado) return this.#config;
    this.#carregado = true;
    try {
      const bruto = JSON.parse(await readFile(this.#arquivoConfig, 'utf8')) as Partial<ConfigBibliotecaMotor>;
      this.#config = {
        pasta: typeof bruto.pasta === 'string' && bruto.pasta.trim() ? resolve(bruto.pasta) : null,
        catalogoNuvem: validarCatalogoMotor(bruto.catalogoNuvem) ?? null,
        atualizadoEm: typeof bruto.atualizadoEm === 'string' ? bruto.atualizadoEm : null,
      };
    } catch {
      this.#config = { pasta: null, catalogoNuvem: null, atualizadoEm: null };
    }
    return this.#config;
  }

  async #salvarConfig(): Promise<void> {
    await gravarJsonAtomico(this.#arquivoConfig, this.#config);
  }

  async #lerCatalogoAtual(): Promise<LivroCatalogoMotor[]> {
    const cfg = await this.#carregarConfig();
    if (cfg.catalogoNuvem) return cfg.catalogoNuvem;
    const embutido = this.#catalogoEmbutido();
    if (embutido && existsSync(embutido)) {
      try {
        const lido = validarCatalogoMotor(JSON.parse(await readFile(embutido, 'utf8')));
        if (lido) return lido;
      } catch {
        // segue vazio
      }
    }
    return [];
  }

  async #lerManifestoPasta(pasta: string): Promise<ManifestoPastaLocal> {
    try {
      const bruto = JSON.parse(await readFile(join(pasta, MANIFESTO_LOCAL), 'utf8')) as Partial<ManifestoPastaLocal>;
      if (bruto.versao === 1 && bruto.livros && typeof bruto.livros === 'object') {
        return { versao: 1, livros: { ...bruto.livros } };
      }
    } catch {
      // pasta recém-criada ou sem manifesto ainda
    }
    return { versao: 1, livros: {} };
  }

  async #salvarManifestoPasta(pasta: string, manifesto: ManifestoPastaLocal): Promise<void> {
    await gravarJsonAtomico(join(pasta, MANIFESTO_LOCAL), manifesto);
  }

  /** Limpa o cache de catálogo da nuvem (usado quando a pessoa troca o servidor do Desktop). */
  async limparCatalogoNuvem(): Promise<void> {
    await this.#carregarConfig();
    this.#config.catalogoNuvem = null;
    this.#config.atualizadoEm = null;
    await this.#salvarConfig();
  }

  /** Define e cria a pasta «Biblioteca Ekfrase» dentro do local escolhido pela pessoa. */
  async definirPasta(pastaEscolhida: string): Promise<{ ok: boolean; pasta: string | null; estado: EstadoBibliotecaDesktop }> {
    await this.#carregarConfig();
    const destino = resolverPastaBiblioteca(pastaEscolhida);
    await mkdir(destino, { recursive: true });
    this.#config.pasta = destino;
    await this.#salvarConfig();
    return { ok: true, pasta: destino, estado: await this.estadoLocal() };
  }

  async #arquivoNoDisco(pastaRaiz: string, localRel: string): Promise<boolean> {
    const abs = join(pastaRaiz, ...localRel.split('/'));
    if (!dentroDe(pastaRaiz, abs)) return false;
    try {
      const st = await stat(abs);
      return st.isFile();
    } catch {
      return false;
    }
  }

  async #inspecionarLivroNoDisco(
    pastaRaiz: string,
    reg: RegistroLivroLocal,
    nuvem: LivroCatalogoMotor | undefined,
  ): Promise<{
    formatos: string[];
    formatosAusentes: string[];
    leitorPresente: boolean;
    leitorAusente: boolean;
    /** As partes com algum arquivo no disco, mesmo incompletas (`leitor` ou um formato). */
    partesNoDisco: Set<string>;
  }> {
    let leitorNoManifesto = 0;
    let leitorNoDisco = 0;
    const fmtNoManifesto = new Map<string, number>();
    const fmtNoDisco = new Map<string, number>();

    for (const item of Object.values(reg.arquivos)) {
      const existe = await this.#arquivoNoDisco(pastaRaiz, item.localRel);
      const fmt = formatoDeRegistroLocal(item);
      if (fmt) {
        fmtNoManifesto.set(fmt, (fmtNoManifesto.get(fmt) ?? 0) + 1);
        if (existe) fmtNoDisco.set(fmt, (fmtNoDisco.get(fmt) ?? 0) + 1);
      } else if (!item.legivel) {
        leitorNoManifesto += 1;
        if (existe) leitorNoDisco += 1;
      }
    }

    const mesmaVersao = Boolean(nuvem && typeof nuvem.versaoHash === 'string' && nuvem.versaoHash === reg.versaoHash && nuvem.pacoteOffline);
    const leitorEsperados = mesmaVersao ? (nuvem!.pacoteOffline ?? []).filter((a) => formatoDeArquivoPacote(a) === null).length : 0;
    const fmtEsperados = new Map<string, number>();
    if (mesmaVersao) {
      for (const a of nuvem!.pacoteOffline ?? []) {
        const f = formatoDeArquivoPacote(a);
        if (f) fmtEsperados.set(f, (fmtEsperados.get(f) ?? 0) + 1);
      }
    }

    const leitorPresente = leitorNoManifesto > 0 && leitorNoDisco === leitorNoManifesto && (leitorEsperados === 0 || leitorNoDisco >= leitorEsperados);
    const leitorAusente = leitorNoManifesto > 0 && !leitorPresente;

    const formatos: string[] = [];
    const formatosAusentes: string[] = [];
    for (const f of FORMATOS_ORDENADOS) {
      const man = fmtNoManifesto.get(f) ?? 0;
      if (man === 0) continue;
      const disc = fmtNoDisco.get(f) ?? 0;
      const esp = fmtEsperados.get(f) ?? 0;
      if (disc === man && (esp === 0 || disc >= esp)) formatos.push(f);
      else formatosAusentes.push(f);
    }

    const partesNoDisco = new Set<string>(fmtNoDisco.keys());
    if (leitorNoDisco > 0) partesNoDisco.add(PARTE_LEITOR);
    return { formatos, formatosAusentes, leitorPresente, leitorAusente, partesNoDisco };
  }

  /** Estado local: pasta escolhida, livros conferidos no disco, arquivos ausentes e atualizações na nuvem. */
  async estadoLocal(): Promise<EstadoBibliotecaDesktop> {
    const cfg = await this.#carregarConfig();
    const catalogo = await this.#lerCatalogoAtual();
    const pastaExiste = Boolean(cfg.pasta && existsSync(cfg.pasta));
    const manifesto = cfg.pasta && pastaExiste ? await this.#lerManifestoPasta(cfg.pasta) : { versao: 1 as const, livros: {} };

    const baixados: LivroBaixadoResumo[] = [];
    const ausentesNoDisco: LivroAusenteNoDisco[] = [];
    const atualizacoes: AtualizacaoDeLivro[] = [];
    const porId = new Map(catalogo.map((l) => [l.id, l]));

    if (cfg.pasta && pastaExiste) {
      for (const reg of Object.values(manifesto.livros)) {
        const nuvem = porId.get(reg.id);
        const insp = await this.#inspecionarLivroNoDisco(cfg.pasta, reg, nuvem);
        const temAlgum = insp.leitorPresente || insp.formatos.length > 0;
        const temAusentes = insp.leitorAusente || insp.formatosAusentes.length > 0;

        if (temAlgum) {
          baixados.push({
            id: reg.id,
            titulo: reg.titulo,
            pastaLivro: reg.pastaLivro,
            versaoHash: reg.versaoHash,
            baixadoEm: reg.baixadoEm,
            formatos: insp.formatos,
            formatosAusentes: insp.formatosAusentes,
            leitorPresente: insp.leitorPresente,
            leitorAusente: insp.leitorAusente,
            temAusentes,
          });
          if (nuvem && typeof nuvem.versaoHash === 'string' && nuvem.versaoHash && nuvem.versaoHash !== reg.versaoHash) {
            const listaNuvem = nuvem.pacoteOffline ?? [];
            const tamanhoSelecionado = listaNuvem
              .filter((a) => insp.partesNoDisco.has(parteDoPacote(a)))
              .reduce((s, a) => s + a.bytes, 0);
            atualizacoes.push({
              id: reg.id,
              titulo: nuvem.titulo,
              versaoLocal: reg.versaoHash,
              versaoNuvem: nuvem.versaoHash,
              tamanhoTotal: tamanhoSelecionado > 0 ? tamanhoSelecionado : (typeof nuvem.tamanhoTotal === 'number' ? nuvem.tamanhoTotal : 0),
            });
          }
        } else if (temAusentes) {
          ausentesNoDisco.push({
            id: reg.id,
            titulo: reg.titulo,
            formatosAusentes: insp.formatosAusentes,
            leitorAusente: insp.leitorAusente,
          });
        }
      }
    }

    baixados.sort((a, b) => a.titulo.localeCompare(b.titulo, 'pt-BR'));
    ausentesNoDisco.sort((a, b) => a.titulo.localeCompare(b.titulo, 'pt-BR'));
    atualizacoes.sort((a, b) => a.titulo.localeCompare(b.titulo, 'pt-BR'));

    return {
      transporte: 'nuvem',
      pasta: cfg.pasta,
      atualizadoEm: cfg.atualizadoEm,
      baixados,
      ausentesNoDisco,
      atualizacoes,
    };
  }

  /** Consulta o `catalogo.json` mais recente na nuvem escolhida e recalcula se algum livro baixado tem atualização. */
  async sincronizarCatalogo(): Promise<ResultadoSincronia> {
    await this.#carregarConfig();
    const bytes = await this.#buscarNaNuvem('catalogo.json');
    if (!bytes) return { ok: false, erro: 'rede', estado: await this.estadoLocal() };
    let parsed: unknown;
    try {
      parsed = JSON.parse(new TextDecoder().decode(bytes));
    } catch {
      return { ok: false, erro: 'json', estado: await this.estadoLocal() };
    }
    const validado = validarCatalogoMotor(parsed);
    if (!validado) return { ok: false, erro: 'catalogo', estado: await this.estadoLocal() };
    this.#config.catalogoNuvem = validado;
    this.#config.atualizadoEm = new Date().toISOString();
    await this.#salvarConfig();
    return { ok: true, catalogo: validado, estado: await this.estadoLocal() };
  }

  /**
   * Baixa um ou mais livros (ou apenas os arquivos/formatos escolhidos em `selecaoPorLivro`) para
   * `Biblioteca Ekfrase/<Livro>/` (sem criptografia), conferindo SHA-256 e bytes de cada arquivo.
   *
   * - Se o livro já existia na **mesma edição** (`versaoHash` igual), preserva no disco e no manifesto os
   *   demais arquivos já presentes (permitindo adicionar formatos ou restaurar arquivos apagados na pasta).
   * - Se a edição mudou na nuvem (`versaoHash` diferente), só as partes baixadas agora (cada formato, o leitor) são trocadas.
   *   As outras ficam como estão, e o livro continua com atualização pendente até elas virem também. Nas partes trocadas:
   *   - `substituir`: substitui pelos arquivos novos e remove arquivos obsoletos da edição anterior.
   *   - `manter-antiga`: move os arquivos legíveis antigos para `<Livro>/Versões anteriores/<data>/` antes de gravar os novos.
   */
  async baixarLivros(
    idsBrutos: readonly string[],
    modo: ModoAtualizacaoLivro = 'substituir',
    aoAndar?: (a: AndamentoDownloadDesktop) => void,
    selecaoPorLivro?: Readonly<Record<string, SelecaoArquivosLivro>>,
  ): Promise<ResultadoDownload> {
    const cfg = await this.#carregarConfig();
    if (!cfg.pasta) return { ok: false, baixados: [], erro: 'sem-pasta', estado: await this.estadoLocal() };
    const pastaRaiz = cfg.pasta;
    await mkdir(pastaRaiz, { recursive: true });

    const ids = [...new Set(idsBrutos.filter((x) => typeof x === 'string' && ID_LIVRO_OK.test(x)))];
    if (ids.length === 0) return { ok: true, baixados: [], estado: await this.estadoLocal() };

    const selecaoLimpa = sanitizarSelecao(selecaoPorLivro);
    const catalogo = await this.#lerCatalogoAtual();
    const porId = new Map(catalogo.map((l) => [l.id, l]));
    const manifesto = await this.#lerManifestoPasta(pastaRaiz);

    const alvos = ids.map((id) => porId.get(id)).filter((l): l is LivroCatalogoMotor => Boolean(l));
    if (alvos.length === 0) return { ok: false, baixados: [], erro: 'livro-nao-encontrado', estado: await this.estadoLocal() };

    const planos: Array<{ livro: LivroCatalogoMotor; lista: ArquivoPacoteLivro[]; anterior: RegistroLivroLocal | undefined; escolhido: boolean }> = [];
    for (const livro of alvos) {
      const todos = livro.pacoteOffline ?? [];
      if (todos.length === 0) continue;
      const anterior = manifesto.livros[livro.id];
      const sel = selecaoLimpa?.[livro.id];

      let lista: ArquivoPacoteLivro[];
      if (sel) {
        const incluirLeitor = sel.leitor === true;
        const fmts = new Set(sel.formatos ?? []);
        lista = todos.filter((arq) => {
          const f = formatoDeArquivoPacote(arq);
          return f ? fmts.has(f) : incluirLeitor;
        });
      } else if (anterior && anterior.versaoHash !== livro.versaoHash) {
        // atualização pela janela de atualizações sem seleção explícita: preserva o que o usuário mantinha no disco
        const insp = await this.#inspecionarLivroNoDisco(pastaRaiz, anterior, undefined);
        lista = insp.partesNoDisco.size > 0 ? todos.filter((arq) => insp.partesNoDisco.has(parteDoPacote(arq))) : [...todos];
      } else {
        lista = [...todos];
      }

      if (lista.length > 0) planos.push({ livro, lista, anterior, escolhido: Boolean(sel) });
    }

    if (planos.length === 0) return { ok: true, baixados: [], estado: await this.estadoLocal() };

    const totalArquivos = planos.reduce((s, p) => s + p.lista.length, 0);
    let feitos = 0;
    const concluidos: string[] = [];

    for (const { livro, lista, anterior, escolhido } of planos) {
      const mesmaVersao = Boolean(anterior && anterior.versaoHash === livro.versaoHash);
      const partesBaixadas = new Set(lista.map(parteDoPacote));
      // de outra edição, o que a pessoa não escolheu agora fica: com o registro, mesmo do que sumiu do disco (segue como ausente)
      const mantidos = anterior && !mesmaVersao && escolhido ? Object.entries(anterior.arquivos).filter(([, r]) => !partesBaixadas.has(parteDoRegistro(r))) : [];
      const pendente = mantidos.length > 0 && !this.#mesmosDaEdicao(mantidos, livro);
      // enquanto houver arquivo de antes, o livro segue na mesma pasta (o título pode ter mudado)
      const pastaLivro = mantidos.length > 0 && anterior ? anterior.pastaLivro : nomePastaLivroSeguro(livro.titulo, livro.id);
      const dirLivro = join(pastaRaiz, pastaLivro);
      if (!dentroDe(pastaRaiz, dirLivro)) {
        return { ok: false, baixados: concluidos, erro: 'caminho-invalido', estado: await this.estadoLocal() };
      }

      const dirTmp = join(pastaRaiz, `.tmp-${randomUUID()}`);
      await mkdir(dirTmp, { recursive: true });
      const preparados: Array<{ arq: ArquivoPacoteLivro; tmpCaminho: string; destinoRel: string; destinoAbs: string; legivel: boolean }> = [];

      try {
        for (const arq of lista) {
          aoAndar?.({ id: livro.id, titulo: livro.titulo, feitos, total: Math.max(1, totalArquivos), fase: 'baixando' });
          if (!caminhoAcervoSeguro(arq.caminho) || !SHA256_OK.test(arq.sha256)) {
            throw new Error(`manifesto-invalido:${arq.caminho}`);
          }
          const bytes = await this.#buscarNaNuvem(arq.caminho);
          if (!bytes) throw new Error(`rede:${arq.caminho}`);
          if (bytes.length !== arq.bytes) throw new Error(`tamanho:${arq.caminho}`);
          const hash = createHash('sha256').update(bytes).digest('hex');
          if (hash !== arq.sha256) throw new Error(`integridade:${arq.caminho}`);

          const legivel = typeof arq.salvarComo === 'string' && caminhoLegivelSeguro(arq.salvarComo);
          const destinoRel = legivel ? `${pastaLivro}/${arq.salvarComo}` : `${PASTA_LEITOR}/${arq.caminho}`;
          const destinoAbs = join(pastaRaiz, ...destinoRel.split('/'));
          if (!dentroDe(pastaRaiz, destinoAbs)) throw new Error(`caminho-fora:${destinoRel}`);

          const tmpCaminho = join(dirTmp, `${preparados.length}.bin`);
          await writeFile(tmpCaminho, bytes);
          preparados.push({ arq, tmpCaminho, destinoRel, destinoAbs, legivel });
          feitos += 1;
          aoAndar?.({ id: livro.id, titulo: livro.titulo, feitos, total: Math.max(1, totalArquivos), fase: 'baixando' });
        }

        // todos os arquivos selecionados deste livro foram baixados e conferidos por SHA-256: aplica na pasta definitiva
        const mapaArquivos: Record<string, RegistroArquivoLocal> = Object.fromEntries(mantidos);
        const trocados = anterior ? Object.values(anterior.arquivos).filter((r) => !escolhido || partesBaixadas.has(parteDoRegistro(r))) : [];

        if (anterior && mesmaVersao) {
          // download aditivo / restauração: preserva no manifesto tudo o que já existe no disco
          for (const [cam, regArq] of Object.entries(anterior.arquivos)) {
            if (await this.#arquivoNoDisco(pastaRaiz, regArq.localRel)) {
              mapaArquivos[cam] = regArq;
            }
          }
        } else if (anterior) {
          if (modo === 'manter-antiga') {
            const dirBackup = join(pastaRaiz, anterior.pastaLivro, PASTA_VERSOES_ANTIGAS, carimboPasta());
            for (const regArq of trocados) {
              if (!regArq.legivel) continue;
              const origemAbs = join(pastaRaiz, ...regArq.localRel.split('/'));
              if (!dentroDe(pastaRaiz, origemAbs) || !existsSync(origemAbs)) continue;
              const relNaPastaLivro = relative(join(pastaRaiz, anterior.pastaLivro), origemAbs);
              const alvoBackup = join(dirBackup, relNaPastaLivro);
              if (!dentroDe(pastaRaiz, alvoBackup)) continue;
              await mkdir(dirname(alvoBackup), { recursive: true });
              await rename(origemAbs, alvoBackup);
            }
          } else {
            const novosRel = new Set(preparados.map((p) => p.destinoRel));
            for (const regArq of trocados) {
              if (novosRel.has(regArq.localRel)) continue;
              const velhoAbs = join(pastaRaiz, ...regArq.localRel.split('/'));
              if (dentroDe(pastaRaiz, velhoAbs)) await rm(velhoAbs, { force: true }).catch(() => undefined);
            }
          }
        }

        for (const p of preparados) {
          await mkdir(dirname(p.destinoAbs), { recursive: true });
          await rename(p.tmpCaminho, p.destinoAbs);
          mapaArquivos[p.arq.caminho] = {
            sha256: p.arq.sha256,
            bytes: p.arq.bytes,
            localRel: p.destinoRel,
            legivel: p.legivel,
          };
        }

        const formatosSet = new Set<string>();
        for (const item of Object.values(mapaArquivos)) {
          const f = formatoDeRegistroLocal(item);
          if (f) formatosSet.add(f);
        }
        const formatos = FORMATOS_ORDENADOS.filter((f) => formatosSet.has(f));

        manifesto.livros[livro.id] = {
          id: livro.id,
          titulo: livro.titulo,
          pastaLivro,
          // a edição de antes enquanto houver arquivo dela: é o que mantém o aviso de atualização
          versaoHash: pendente && anterior ? anterior.versaoHash : typeof livro.versaoHash === 'string' ? livro.versaoHash : '',
          baixadoEm: new Date().toISOString(),
          formatos,
          arquivos: mapaArquivos,
        };
        await this.#salvarManifestoPasta(pastaRaiz, manifesto);
        concluidos.push(livro.id);
      } catch (e) {
        aoAndar?.({ id: livro.id, titulo: livro.titulo, feitos, total: Math.max(1, totalArquivos), fase: 'erro' });
        return {
          ok: false,
          baixados: concluidos,
          erro: e instanceof Error ? e.message : String(e),
          estado: await this.estadoLocal(),
        };
      } finally {
        await rm(dirTmp, { recursive: true, force: true }).catch(() => undefined);
      }
    }

    const ultimo = planos[planos.length - 1]!.livro;
    aoAndar?.({ id: ultimo.id, titulo: ultimo.titulo, feitos, total: Math.max(1, totalArquivos), fase: 'concluido' });
    return { ok: true, baixados: concluidos, estado: await this.estadoLocal() };
  }

  /** Os arquivos que ficaram da edição anterior são, parte por parte, os mesmos da edição da nuvem? */
  #mesmosDaEdicao(mantidos: ReadonlyArray<readonly [string, RegistroArquivoLocal]>, livro: LivroCatalogoMotor): boolean {
    const partes = new Set(mantidos.map(([, r]) => parteDoRegistro(r)));
    const daNuvem = new Map((livro.pacoteOffline ?? []).filter((a) => partes.has(parteDoPacote(a))).map((a) => [a.caminho, a.sha256]));
    return daNuvem.size === mantidos.length && mantidos.every(([cam, r]) => daNuvem.get(cam) === r.sha256);
  }

  async #limparPastasVaziasAte(pastaRaiz: string, dirInicial: string): Promise<void> {
    let atual = resolve(dirInicial);
    const limite = resolve(pastaRaiz);
    while (atual !== limite && dentroDe(limite, atual)) {
      try {
        const itens = await readdir(atual);
        if (itens.length > 0) break;
        await rmdir(atual);
        atual = dirname(atual);
      } catch {
        break;
      }
    }
  }

  /**
   * Exclui da pasta local apenas os arquivos selecionados de um livro (ex.: só o DOCX, ou o leitor interno),
   * removendo-os do disco e do manifesto local para que voltem a aparecer como disponíveis para download. O que não saiu do disco
   * (aberto em outro programa) continua no manifesto, não conta em `excluidos` e a resposta é o erro `em-uso`.
   */
  async excluirArquivos(livroId: string, selecaoBruta: SelecaoArquivosLivro): Promise<ResultadoExclusao> {
    if (!ID_LIVRO_OK.test(livroId)) return { ok: false, excluidos: 0, erro: 'livro-invalido', estado: await this.estadoLocal() };
    const cfg = await this.#carregarConfig();
    if (!cfg.pasta || !existsSync(cfg.pasta)) return { ok: true, excluidos: 0, estado: await this.estadoLocal() };
    const pastaRaiz = cfg.pasta;

    const limpa = sanitizarSelecao({ [livroId]: selecaoBruta })?.[livroId];
    const removerLeitor = limpa?.leitor === true;
    const fmtsRemover = new Set(limpa?.formatos ?? []);
    if (!removerLeitor && fmtsRemover.size === 0) {
      return { ok: true, excluidos: 0, estado: await this.estadoLocal() };
    }

    const manifesto = await this.#lerManifestoPasta(pastaRaiz);
    const reg = manifesto.livros[livroId];
    if (!reg) return { ok: true, excluidos: 0, estado: await this.estadoLocal() };

    const novosArquivos: Record<string, RegistroArquivoLocal> = {};
    let excluidos = 0;
    let ficaram = 0;
    const pastasVerificar = new Set<string>();

    for (const [cam, item] of Object.entries(reg.arquivos)) {
      const fmt = formatoDeRegistroLocal(item);
      const deveExcluir = (fmt !== null && fmtsRemover.has(fmt)) || (!item.legivel && removerLeitor);
      if (deveExcluir) {
        const abs = join(pastaRaiz, ...item.localRel.split('/'));
        if (await this.#arquivoNoDisco(pastaRaiz, item.localRel)) {
          await this.#removerArquivo(abs).catch(() => undefined);
          if (await this.#arquivoNoDisco(pastaRaiz, item.localRel)) {
            novosArquivos[cam] = item;
            ficaram += 1;
            continue;
          }
        }
        if (dentroDe(pastaRaiz, abs)) pastasVerificar.add(dirname(abs));
        excluidos += 1;
      } else {
        novosArquivos[cam] = item;
      }
    }

    for (const dir of pastasVerificar) {
      await this.#limparPastasVaziasAte(pastaRaiz, dir);
    }

    if (Object.keys(novosArquivos).length === 0) {
      delete manifesto.livros[livroId];
    } else {
      const formatosSet = new Set<string>();
      for (const item of Object.values(novosArquivos)) {
        const f = formatoDeRegistroLocal(item);
        if (f) formatosSet.add(f);
      }
      // saiu o que ainda era da edição de antes: o que ficou já é o da nuvem, e não há mais o que atualizar
      const nuvem = (await this.#lerCatalogoAtual()).find((l) => l.id === livroId);
      const emDia = nuvem && typeof nuvem.versaoHash === 'string' && this.#mesmosDaEdicao(Object.entries(novosArquivos), nuvem);
      manifesto.livros[livroId] = {
        ...reg,
        ...(emDia ? { versaoHash: nuvem.versaoHash as string } : {}),
        formatos: FORMATOS_ORDENADOS.filter((f) => formatosSet.has(f)),
        arquivos: novosArquivos,
      };
    }

    await this.#salvarManifestoPasta(pastaRaiz, manifesto);
    return { ok: ficaram === 0, excluidos, ...(ficaram > 0 ? { erro: 'em-uso' } : {}), estado: await this.estadoLocal() };
  }

  /**
   * Serve `app://biblioteca/biblioteca/acervo/<rel>` no Desktop:
   * - `catalogo.json`: catálogo da nuvem em cache (ou o leve que veio no pacote).
   * - qualquer outro arquivo: só o que já foi baixado na pasta «Biblioteca Ekfrase» (nunca sai da pasta).
   */
  async servirAcervo(caminhoRelativo: string): Promise<{ corpo: Uint8Array; tipo: string } | null> {
    const limpo = caminhoRelativo.replace(/^\/+/, '');
    if (!caminhoAcervoSeguro(limpo)) return null;

    if (limpo === 'catalogo.json') {
      const cfg = await this.#carregarConfig();
      if (cfg.catalogoNuvem) {
        return { corpo: new TextEncoder().encode(JSON.stringify({ livros: cfg.catalogoNuvem })), tipo: TIPOS['.json']! };
      }
      const embutido = this.#catalogoEmbutido();
      if (embutido && existsSync(embutido)) {
        return { corpo: new Uint8Array(await readFile(embutido)), tipo: TIPOS['.json']! };
      }
      return null;
    }

    const cfg = await this.#carregarConfig();
    if (!cfg.pasta || !existsSync(cfg.pasta)) return null;
    const manifesto = await this.#lerManifestoPasta(cfg.pasta);

    for (const reg of Object.values(manifesto.livros)) {
      const item = reg.arquivos[limpo];
      if (!item) continue;
      const abs = join(cfg.pasta, ...item.localRel.split('/'));
      if (!dentroDe(cfg.pasta, abs)) return null;
      try {
        const st = await stat(abs);
        if (!st.isFile()) return null;
        const tipo = TIPOS[extname(abs).toLowerCase()] ?? 'application/octet-stream';
        return { corpo: new Uint8Array(await readFile(abs)), tipo };
      } catch {
        return null;
      }
    }
    return null;
  }

  /** Devolve o caminho seguro da pasta «Biblioteca Ekfrase» (ou da pasta de um livro específico) para abrir no sistema. */
  async resolverPastaParaAbrir(livroId?: string): Promise<string | null> {
    const cfg = await this.#carregarConfig();
    if (!cfg.pasta || !existsSync(cfg.pasta)) return null;
    if (!livroId) return cfg.pasta;
    if (!ID_LIVRO_OK.test(livroId)) return null;
    const manifesto = await this.#lerManifestoPasta(cfg.pasta);
    const reg = manifesto.livros[livroId];
    if (!reg) return cfg.pasta;
    const abs = join(cfg.pasta, reg.pastaLivro);
    if (!dentroDe(cfg.pasta, abs) || !existsSync(abs)) return cfg.pasta;
    return abs;
  }

  /** Devolve o caminho seguro de um arquivo legível baixado (EPUB/PDF/DOCX/TXT/MD) para abrir no sistema. */
  async resolverArquivoParaAbrir(livroId: string, formato: string): Promise<string | null> {
    if (!ID_LIVRO_OK.test(livroId) || !FORMATOS_PERMITIDOS.has(formato)) return null;
    const cfg = await this.#carregarConfig();
    if (!cfg.pasta || !existsSync(cfg.pasta)) return null;
    const catalogo = await this.#lerCatalogoAtual();
    const livro = catalogo.find((l) => l.id === livroId);
    const caminhoAcervo = livro?.arquivos?.[formato];
    if (!caminhoAcervo || !caminhoAcervoSeguro(caminhoAcervo)) return null;

    const manifesto = await this.#lerManifestoPasta(cfg.pasta);
    const reg = manifesto.livros[livroId];
    const item = reg?.arquivos[caminhoAcervo];
    // o tipo se confere de novo aqui: o catálogo e o manifesto da pasta podem apontar um arquivo de outro formato
    if (!item || formatoDeRegistroLocal(item) !== formato) return null;

    const abs = join(cfg.pasta, ...item.localRel.split('/'));
    if (!dentroDe(cfg.pasta, abs) || !existsSync(abs)) return null;
    return abs;
  }
}
