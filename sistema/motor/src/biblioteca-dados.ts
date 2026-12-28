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
import { mkdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import { basename, dirname, extname, join, relative, resolve, sep } from 'node:path';
import { TIPOS } from '../../writer-os/casca/src/motor/servir.ts';
import { CANAIS_BIBLIOTECA } from './castelo.ts';

export { CANAIS_BIBLIOTECA };
export const BIBLIOTECA = 'biblioteca';
export const NOME_PASTA_BIBLIOTECA = 'Biblioteca Ekfrase';
const MANIFESTO_LOCAL = '.biblioteca-ekfrase.json';
const PASTA_LEITOR = '.leitor';
const PASTA_VERSOES_ANTIGAS = 'Versões anteriores';
const FORMATOS_PERMITIDOS = new Set(['epub', 'pdf', 'docx', 'txt', 'md']);
const CAMINHO_ACERVO_OK = /^[a-zA-Z0-9][a-zA-Z0-9._/-]{0,240}$/;
const SHA256_OK = /^[0-9a-f]{64}$/;
const ID_LIVRO_OK = /^[a-z0-9][a-z0-9-]{0,120}$/;

export type ModoAtualizacaoLivro = 'substituir' | 'manter-antiga';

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
  readonly formatos: readonly string[];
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

/** Confere se um `salvarComo` relativo (ex.: `Poética.epub` ou `Volumes A5/Vol. 01.pdf`) fica estritamente dentro da pasta do livro. */
export function caminhoLegivelSeguro(rel: unknown): rel is string {
  if (typeof rel !== 'string' || rel.length === 0 || rel.length > 220) return false;
  if (rel.includes('\\') || rel.includes('\0') || rel.startsWith('/') || rel.endsWith('/')) return false;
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
}

export class BibliotecaNoMotor {
  readonly #arquivoConfig: string;
  readonly #catalogoEmbutido: () => string | null;
  readonly #buscarNaNuvem: (caminhoRelativo: string) => Promise<Uint8Array | null>;
  #config: ConfigBibliotecaMotor = { pasta: null, catalogoNuvem: null, atualizadoEm: null };
  #carregado = false;

  constructor(o: OpcoesBibliotecaNoMotor) {
    this.#arquivoConfig = o.arquivoConfig;
    this.#catalogoEmbutido = o.catalogoEmbutido;
    this.#buscarNaNuvem = o.buscarNaNuvem;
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

  /** Estado local: pasta escolhida, livros já baixados e lista de livros com versão mais nova na nuvem. */
  async estadoLocal(): Promise<EstadoBibliotecaDesktop> {
    const cfg = await this.#carregarConfig();
    const catalogo = await this.#lerCatalogoAtual();
    const manifesto = cfg.pasta && existsSync(cfg.pasta) ? await this.#lerManifestoPasta(cfg.pasta) : { versao: 1 as const, livros: {} };

    const baixados: LivroBaixadoResumo[] = [];
    const atualizacoes: AtualizacaoDeLivro[] = [];
    const porId = new Map(catalogo.map((l) => [l.id, l]));

    for (const reg of Object.values(manifesto.livros)) {
      baixados.push({
        id: reg.id,
        titulo: reg.titulo,
        pastaLivro: reg.pastaLivro,
        versaoHash: reg.versaoHash,
        baixadoEm: reg.baixadoEm,
        formatos: reg.formatos,
      });
      const nuvem = porId.get(reg.id);
      if (nuvem && typeof nuvem.versaoHash === 'string' && nuvem.versaoHash && nuvem.versaoHash !== reg.versaoHash) {
        atualizacoes.push({
          id: reg.id,
          titulo: nuvem.titulo,
          versaoLocal: reg.versaoHash,
          versaoNuvem: nuvem.versaoHash,
          tamanhoTotal: typeof nuvem.tamanhoTotal === 'number' ? nuvem.tamanhoTotal : 0,
        });
      }
    }

    baixados.sort((a, b) => a.titulo.localeCompare(b.titulo, 'pt-BR'));
    atualizacoes.sort((a, b) => a.titulo.localeCompare(b.titulo, 'pt-BR'));

    return {
      transporte: 'nuvem',
      pasta: cfg.pasta,
      atualizadoEm: cfg.atualizadoEm,
      baixados,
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
   * Baixa um ou mais livros para `Biblioteca Ekfrase/<Livro>/` (sem criptografia), conferindo SHA-256 e bytes de
   * cada arquivo. Se o livro já existia localmente:
   * - `substituir`: substitui pelos arquivos novos e remove arquivos obsoletos da edição anterior.
   * - `manter-antiga`: move os arquivos legíveis antigos para `<Livro>/Versões anteriores/<data>/` antes de gravar os novos.
   */
  async baixarLivros(
    idsBrutos: readonly string[],
    modo: ModoAtualizacaoLivro = 'substituir',
    aoAndar?: (a: AndamentoDownloadDesktop) => void,
  ): Promise<ResultadoDownload> {
    const cfg = await this.#carregarConfig();
    if (!cfg.pasta) return { ok: false, baixados: [], erro: 'sem-pasta', estado: await this.estadoLocal() };
    const pastaRaiz = cfg.pasta;
    await mkdir(pastaRaiz, { recursive: true });

    const ids = [...new Set(idsBrutos.filter((x) => typeof x === 'string' && ID_LIVRO_OK.test(x)))];
    if (ids.length === 0) return { ok: true, baixados: [], estado: await this.estadoLocal() };

    const catalogo = await this.#lerCatalogoAtual();
    const porId = new Map(catalogo.map((l) => [l.id, l]));
    const manifesto = await this.#lerManifestoPasta(pastaRaiz);

    const alvos = ids.map((id) => porId.get(id)).filter((l): l is LivroCatalogoMotor => Boolean(l));
    if (alvos.length === 0) return { ok: false, baixados: [], erro: 'livro-nao-encontrado', estado: await this.estadoLocal() };

    const totalArquivos = alvos.reduce((s, l) => s + (l.pacoteOffline?.length ?? 0), 0);
    let feitos = 0;
    const concluidos: string[] = [];

    for (const livro of alvos) {
      const lista = livro.pacoteOffline ?? [];
      if (lista.length === 0) continue;

      const pastaLivro = nomePastaLivroSeguro(livro.titulo, livro.id);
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

        // todos os arquivos deste livro foram baixados e conferidos por SHA-256: aplica na pasta definitiva
        const anterior = manifesto.livros[livro.id];
        if (anterior) {
          if (modo === 'manter-antiga') {
            const dirBackup = join(pastaRaiz, anterior.pastaLivro, PASTA_VERSOES_ANTIGAS, carimboPasta());
            for (const regArq of Object.values(anterior.arquivos)) {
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
            for (const regArq of Object.values(anterior.arquivos)) {
              if (novosRel.has(regArq.localRel)) continue;
              const velhoAbs = join(pastaRaiz, ...regArq.localRel.split('/'));
              if (dentroDe(pastaRaiz, velhoAbs)) await rm(velhoAbs, { force: true }).catch(() => undefined);
            }
          }
        }

        const mapaArquivos: Record<string, RegistroArquivoLocal> = {};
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

        const formatos = Object.keys(livro.arquivos ?? {}).filter((f) => FORMATOS_PERMITIDOS.has(f));
        manifesto.livros[livro.id] = {
          id: livro.id,
          titulo: livro.titulo,
          pastaLivro,
          versaoHash: typeof livro.versaoHash === 'string' ? livro.versaoHash : '',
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

    aoAndar?.({ id: alvos[alvos.length - 1]!.id, titulo: alvos[alvos.length - 1]!.titulo, feitos, total: Math.max(1, totalArquivos), fase: 'concluido' });
    return { ok: true, baixados: concluidos, estado: await this.estadoLocal() };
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
    if (!item || !item.legivel) return null;

    const abs = join(cfg.pasta, ...item.localRel.split('/'));
    if (!dentroDe(cfg.pasta, abs) || !existsSync(abs)) return null;
    return abs;
  }
}
