// SPDX-License-Identifier: MPL-2.0

/**
 * Camada de dados do Grimório Ekfrase (livro-app subordinado em `apps/biblioteca`),
 * validação, atualização incremental via `.ekfr`/`.json` (IndexedDB), volumes A5 (I–X)
 * e exportação dos 4 Markdowns canônicos por obra.
 */
import { identificar, lerEkfr, podeAbrir } from '@ekfrase/arquivo';
import { acervo } from '@ekfrase/interface';

export interface ProgressoColecao {
  readonly obras_concluidas: number;
  readonly obras_planejadas: number;
  readonly percentual_obras: number;
  readonly total_feiticos: number;
  readonly total_versos: number;
  readonly total_notas: number;
  readonly total_lexico: number;
}

export interface LoteResumo {
  readonly lote: string;
  readonly titulo: string;
  readonly total_obras: number;
  readonly obras_concluidas: number;
}

export interface CategoriaResumo {
  readonly nome: string;
  readonly total: number;
}

export interface ObraResumo {
  readonly slug: string;
  readonly titulo_pt: string;
  readonly titulo_original: string;
  readonly autor: string;
  readonly autor_datas: string;
  readonly ano_edicao: string;
  readonly edicao_base: string;
  readonly dominio_publico: string;
  readonly idioma_original: string;
  readonly codigo_idioma: string;
  readonly escrita_nao_latina: boolean;
  readonly sistema_fonetico: string;
  readonly lote: string;
  readonly lote_titulo: string;
  readonly status: 'concluida';
  readonly total_feiticos: number;
  readonly encantamentos_bilingues: number;
  readonly procedimentos_rituais: number;
  readonly total_versos: number;
  readonly total_notas: number;
  readonly total_lexico: number;
  readonly qa_valid: boolean;
  readonly qa_erros: number;
  readonly qa_avisos: number;
  readonly qa_glifos_faltantes: number;
  readonly categorias: readonly string[];
}

export interface FeiticoResumo {
  readonly id: string;
  readonly obra_slug: string;
  readonly obra_titulo: string;
  readonly codigo_obra: string;
  readonly titulo_pt: string;
  readonly titulo_original: string;
  readonly categoria: string;
  readonly tags: readonly string[];
  readonly entidades: readonly string[];
  readonly materiais: readonly string[];
  readonly possui_encantamento: boolean;
  readonly tipo_encantamento: string;
  readonly idioma: string;
  readonly versos_count: number;
  readonly notas_count: number;
  readonly preview_original: string;
  readonly preview_traducao: string;
  readonly busca: string;
}

export interface Catalogo {
  readonly schema_version: string;
  readonly projeto: string;
  readonly gerado_em: string;
  readonly licenca_textos: string;
  readonly licenca_codigo: string;
  readonly progresso: ProgressoColecao;
  readonly lotes: readonly LoteResumo[];
  readonly categorias: readonly CategoriaResumo[];
  readonly obras: readonly ObraResumo[];
  readonly planejadas: readonly unknown[];
  readonly indice_feiticos: readonly FeiticoResumo[];
}

export interface VolumeGrimorio {
  readonly numero: number;
  readonly romano: string;
  readonly id: string;
  readonly titulo: string;
  readonly subtitulo: string;
  readonly periodo: string;
  readonly paginas_a5: number;
  readonly obras_count: number;
  readonly feiticos_count: number;
  readonly versos_count: number;
  readonly descricao: string;
  readonly arquivos: Readonly<Record<string, string>>;
}

export interface FonteFeitico {
  readonly autor: string;
  readonly obra: string;
  readonly edicao_ou_manuscrito: string;
  readonly localizacao: string;
}

export interface Verso {
  readonly n?: number;
  readonly stanza_start?: boolean;
  readonly lingua?: string;
  readonly original: string;
  readonly transliteracao?: string;
  readonly ipa?: string;
  readonly traducao_pt: string;
}

export interface NotaRodape {
  readonly id: string;
  readonly tipo?: string;
  readonly texto: string;
}

export interface Feitico {
  readonly id: string;
  readonly codigo_obra?: string;
  readonly titulo_pt: string;
  readonly titulo_original?: string;
  readonly categoria_principal: string;
  readonly tags_secundarias?: readonly string[];
  readonly entidades_invocadas?: readonly string[];
  readonly materiais_e_ervas?: readonly string[];
  readonly momento_ritual?: string;
  readonly possui_encantamento: boolean;
  readonly tipo_encantamento?: string;
  readonly idioma_encantamento?: string;
  readonly fonte: FonteFeitico;
  readonly instrucao_execucao_original?: string;
  readonly instrucao_execucao_pt?: string;
  readonly versos?: readonly Verso[];
  readonly notas?: readonly NotaRodape[];
}

export interface EntradaLexico {
  readonly termo: string;
  readonly lingua: string;
  readonly ipa: string;
  readonly ocorrencias: number;
  readonly exemplo_id: string;
  readonly exemplo_verso: string;
}

export interface ObraMetaCompleta {
  readonly slug: string;
  readonly titulo_pt: string;
  readonly titulo_original: string;
  readonly autor: string;
  readonly autor_datas?: string;
  readonly ano_edicao?: string;
  readonly edicao_base: string;
  readonly dominio_publico?: string;
  readonly idioma_original: string;
  readonly codigo_idioma?: string;
  readonly escrita_nao_latina?: boolean;
  readonly sistema_fonetico?: string;
  readonly guia_pronuncia?: readonly string[];
  readonly nota_editorial?: string;
  readonly lote?: string;
  readonly lote_titulo?: string;
}

export interface ObraCompleta {
  readonly schema_version: string;
  readonly obra: ObraMetaCompleta;
  readonly metricas: {
    readonly total_feiticos: number;
    readonly encantamentos_bilingues: number;
    readonly procedimentos_rituais: number;
    readonly total_versos: number;
    readonly total_notas: number;
    readonly total_lexico: number;
    readonly qa_valid: boolean;
    readonly qa_erros: number;
    readonly qa_avisos: number;
    readonly qa_glifos_faltantes: number;
  };
  readonly feiticos: readonly Feitico[];
  readonly lexico: readonly EntradaLexico[];
}

export interface CadernoItem {
  readonly chave: string;
  readonly obraSlug: string;
  readonly obraTitulo: string;
  readonly feiticoId: string;
  readonly feiticoTitulo: string;
  readonly favorito: boolean;
  readonly nota: string;
  readonly atualizadoEm: string;
}

export interface EstadoAcervo {
  readonly catalogo: Catalogo;
  readonly origem: 'embutido' | 'local';
}

function eObjeto(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function validarCatalogo(raw: unknown): Catalogo | null {
  if (!eObjeto(raw)) return null;
  if (typeof raw['schema_version'] !== 'string' || typeof raw['gerado_em'] !== 'string') return null;
  if (!eObjeto(raw['progresso'])) return null;
  if (!Array.isArray(raw['obras']) || !Array.isArray(raw['indice_feiticos'])) return null;
  return raw as unknown as Catalogo;
}

function validarObraCompleta(raw: unknown): ObraCompleta | null {
  if (!eObjeto(raw)) return null;
  if (!eObjeto(raw['obra']) || !Array.isArray(raw['feiticos'])) return null;
  return raw as unknown as ObraCompleta;
}

const IDB_NOME = 'ekfrase-grimorio-acervo';
const IDB_VERSAO = 1;
const IDB_STORE = 'pacote';
const CHAVE_CATALOGO = 'catalogo';
const PREFIXO_OBRA = 'obra:';

interface PacoteLocalMemoria {
  catalogo: Catalogo;
  obras: Map<string, ObraCompleta>;
}

let memoriaLocal: PacoteLocalMemoria | null = null;
const cacheObrasWeb = new Map<string, ObraCompleta>();
let cacheVolumes: readonly VolumeGrimorio[] | null = null;
const ouvintesAcervo = new Set<() => void>();

export const ACERVO_BASE = `${acervo.ACERVO}grimorio/`;

function abrirIdb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  return new Promise((resolve) => {
    const req = indexedDB.open(IDB_NOME, IDB_VERSAO);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(IDB_STORE)) db.createObjectStore(IDB_STORE);
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => resolve(null);
  });
}

async function lerIdb<T>(chave: string): Promise<T | null> {
  const db = await abrirIdb();
  if (!db) return null;
  return new Promise((resolve) => {
    const tx = db.transaction(IDB_STORE, 'readonly');
    const req = tx.objectStore(IDB_STORE).get(chave);
    req.onsuccess = () => resolve((req.result as T | undefined) ?? null);
    req.onerror = () => resolve(null);
  });
}

async function gravarPacoteIdb(catalogo: Catalogo, obras: Record<string, ObraCompleta>): Promise<void> {
  const db = await abrirIdb();
  if (!db) return;
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(IDB_STORE, 'readwrite');
    const st = tx.objectStore(IDB_STORE);
    st.clear();
    st.put(catalogo, CHAVE_CATALOGO);
    for (const [slug, doc] of Object.entries(obras)) st.put(doc, `${PREFIXO_OBRA}${slug}`);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('idb'));
  });
}

async function limparPacoteIdb(): Promise<void> {
  const db = await abrirIdb();
  if (!db) return;
  await new Promise<void>((resolve) => {
    const tx = db.transaction(IDB_STORE, 'readwrite');
    tx.objectStore(IDB_STORE).clear();
    tx.oncomplete = () => resolve();
    tx.onerror = () => resolve();
  });
}

function notificarAcervo(): void {
  for (const fn of ouvintesAcervo) fn();
}

export function aoMudarAcervo(fn: () => void): () => void {
  ouvintesAcervo.add(fn);
  return () => ouvintesAcervo.delete(fn);
}

export async function carregarCatalogo(): Promise<EstadoAcervo> {
  if (memoriaLocal) return { catalogo: memoriaLocal.catalogo, origem: 'local' };
  const salvo = validarCatalogo(await lerIdb<unknown>(CHAVE_CATALOGO));
  if (salvo) {
    memoriaLocal = { catalogo: salvo, obras: new Map() };
    return { catalogo: salvo, origem: 'local' };
  }
  const resp = await fetch(`${ACERVO_BASE}catalogo.json`, { cache: 'no-cache' });
  if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
  const parsed = validarCatalogo(await resp.json());
  if (!parsed) throw new Error('catalogo-invalido');
  return { catalogo: parsed, origem: 'embutido' };
}

export async function carregarVolumes(): Promise<readonly VolumeGrimorio[]> {
  if (cacheVolumes) return cacheVolumes;
  try {
    const resp = await fetch(`${ACERVO_BASE}volumes.json`, { cache: 'no-cache' });
    if (!resp.ok) return [];
    const data = (await resp.json()) as { volumes?: VolumeGrimorio[] };
    if (!Array.isArray(data.volumes)) return [];
    cacheVolumes = data.volumes;
    return cacheVolumes;
  } catch {
    return [];
  }
}

export async function carregarObra(slug: string): Promise<ObraCompleta | null> {
  if (!/^[a-z0-9_-]+$/i.test(slug)) return null;
  if (memoriaLocal) {
    const emMem = memoriaLocal.obras.get(slug);
    if (emMem) return emMem;
    const emIdb = validarObraCompleta(await lerIdb<unknown>(`${PREFIXO_OBRA}${slug}`));
    if (emIdb) {
      memoriaLocal.obras.set(slug, emIdb);
      return emIdb;
    }
    return null;
  }
  const cached = cacheObrasWeb.get(slug);
  if (cached) return cached;
  const resp = await fetch(`${ACERVO_BASE}obras/${encodeURIComponent(slug)}.json`, { cache: 'no-cache' });
  if (!resp.ok) return null;
  const parsed = validarObraCompleta(await resp.json());
  if (!parsed) return null;
  cacheObrasWeb.set(slug, parsed);
  return parsed;
}

export type ResultadoImportacaoAcervo =
  | { readonly ok: true; readonly obras: number; readonly feiticos: number; readonly data: string }
  | { readonly ok: false; readonly motivo: string };

export async function importarAtualizacaoAcervo(bytes: Uint8Array, nome: string): Promise<ResultadoImportacaoAcervo> {
  const dec = new TextDecoder();
  let catalogo: Catalogo | null = null;
  const obras: Record<string, ObraCompleta> = {};

  if (nome.toLowerCase().endsWith('.json')) {
    let parsed: unknown;
    try {
      parsed = JSON.parse(dec.decode(bytes));
    } catch {
      return { ok: false, motivo: 'json' };
    }
    if (!eObjeto(parsed)) return { ok: false, motivo: 'tipo' };
    const appOk = parsed['app'] === 'biblioteca' || parsed['app'] === 'grimorio';
    const tipoOk = parsed['tipo'] === 'grimorio-acervo' || parsed['tipo'] === 'acervo';
    if (!appOk || !tipoOk) return { ok: false, motivo: 'tipo' };
    catalogo = validarCatalogo(parsed['catalogo']);
    if (!catalogo || !eObjeto(parsed['obras'])) return { ok: false, motivo: 'catalogo' };
    for (const [slug, doc] of Object.entries(parsed['obras'])) {
      const ok = validarObraCompleta(doc);
      if (ok) obras[slug] = ok;
    }
  } else {
    const id = identificar(bytes);
    if (!id.ok) return { ok: false, motivo: id.erro };
    const ehNovo = id.envelope.app === 'biblioteca' && id.envelope.tipo === 'grimorio-acervo';
    const ehLegado = id.envelope.app === 'grimorio' && id.envelope.tipo === 'acervo';
    if (!ehNovo && !ehLegado) {
      const ver = podeAbrir('biblioteca', id.envelope);
      if (!ver.abre && ver.motivo === 'outro-app') return { ok: false, motivo: ver.app.id };
      return { ok: false, motivo: `${id.envelope.app}/${id.envelope.tipo}` };
    }
    const arq = lerEkfr(bytes);
    const catBytes = arq.arquivos['catalogo.json'];
    if (!catBytes) return { ok: false, motivo: 'catalogo.json' };
    try {
      catalogo = validarCatalogo(JSON.parse(dec.decode(catBytes)));
    } catch {
      return { ok: false, motivo: 'catalogo.json' };
    }
    if (!catalogo) return { ok: false, motivo: 'catalogo.json' };
    for (const [caminho, conteudo] of Object.entries(arq.arquivos)) {
      const m = /^obras\/([a-z0-9_-]+)\.json$/i.exec(caminho);
      if (!m) continue;
      try {
        const doc = validarObraCompleta(JSON.parse(dec.decode(conteudo)));
        if (doc) obras[m[1]!] = doc;
      } catch {
        return { ok: false, motivo: caminho };
      }
    }
  }

  await gravarPacoteIdb(catalogo, obras);
  memoriaLocal = { catalogo, obras: new Map(Object.entries(obras)) };
  cacheObrasWeb.clear();
  notificarAcervo();
  return {
    ok: true,
    obras: catalogo.progresso.obras_concluidas,
    feiticos: catalogo.progresso.total_feiticos,
    data: catalogo.gerado_em,
  };
}

export async function restaurarAcervoEmbutido(): Promise<void> {
  await limparPacoteIdb();
  memoriaLocal = null;
  cacheObrasWeb.clear();
  notificarAcervo();
}

export function chaveCaderno(obraSlug: string, feiticoId: string): string {
  return `${obraSlug}::${feiticoId}`;
}

export function baixarArquivo(nome: string, conteudo: string | Uint8Array, mime: string): void {
  const parte: BlobPart =
    typeof conteudo === 'string'
      ? conteudo
      : conteudo.buffer instanceof ArrayBuffer
        ? conteudo.buffer.slice(conteudo.byteOffset, conteudo.byteOffset + conteudo.byteLength)
        : new Uint8Array(conteudo);
  const blob = new Blob([parte], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = nome;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function formatarFonte(f: FonteFeitico): string {
  return [f.autor, f.obra ? `*${f.obra}*` : '', f.edicao_ou_manuscrito, f.localizacao].filter(Boolean).join(' · ');
}

function escaparCelula(s: string): string {
  return s.trim().replace(/\|/g, '\\|').replace(/\r?\n/g, '<br/>');
}

export type ModoMarkdown = '01_original' | '02_fonetica' | '03_traducao' | '04_bilingue';

export function gerarMarkdownObra(doc: ObraCompleta, modo: ModoMarkdown): string {
  const { obra, feiticos } = doc;
  const out: string[] = [
    '---',
    `slug: "${obra.slug}"`,
    `documento: "${modo}"`,
    `titulo_pt: "${obra.titulo_pt.replace(/"/g, '\\"')}"`,
    `titulo_original: "${obra.titulo_original.replace(/"/g, '\\"')}"`,
    `autor: "${obra.autor.replace(/"/g, '\\"')}"`,
    `idioma_original: "${obra.idioma_original.replace(/"/g, '\\"')}"`,
    `total_feiticos: ${feiticos.length}`,
    'projeto: "Grimório Ekfrase"',
    'editora: "Editora Ekfrase"',
    'traducao: "Tradução elaborada com inteligência artificial de ponta, sob concepção, direção editorial e engenharia de prompts de Alcy Filho (Editora Ekfrase)"',
    'licenca: "CC BY-SA 4.0"',
    '---',
    '',
  ];

  if (modo === '01_original') {
    out.push(`# ${obra.titulo_original}: Texto Original Extraído`, '');
    for (const f of feiticos) {
      out.push(`## [${f.id}] ${f.titulo_original ?? f.titulo_pt}`, '');
      out.push(`- **Fonte:** ${formatarFonte(f.fonte)}`, '');
      if (f.instrucao_execucao_original) out.push(f.instrucao_execucao_original.trim(), '');
      if (f.possui_encantamento && f.versos?.length) {
        f.versos.forEach((v, i) => out.push(`${i + 1}. ${v.original.trim()}`));
        out.push('');
      }
    }
    return out.join('\n');
  }

  if (modo === '02_fonetica') {
    out.push(`# ${obra.titulo_pt}: Transcrição Fonética (AFI/IPA)`, '');
    for (const f of feiticos) {
      out.push(`## [${f.id}] ${f.titulo_pt}`, '');
      if (f.possui_encantamento && f.versos?.length) {
        f.versos.forEach((v, i) => {
          out.push(`${i + 1}. **${v.original.trim()}**  `);
          if (v.ipa) out.push(`   \`${v.ipa.trim()}\``);
        });
        out.push('');
      }
    }
    return out.join('\n');
  }

  const notasTodas: NotaRodape[] = [];
  if (modo === '03_traducao') {
    out.push(`# ${obra.titulo_pt}: Tradução Direta Semântica (PT-BR)`, '');
    for (const f of feiticos) {
      out.push(`## [${f.id}] ${f.titulo_pt}`, '');
      out.push(`- **Fonte:** ${formatarFonte(f.fonte)}`, '');
      if (f.instrucao_execucao_pt) out.push(f.instrucao_execucao_pt.trim(), '');
      if (f.possui_encantamento && f.versos?.length) {
        f.versos.forEach((v, i) => out.push(`${i + 1}. ${v.traducao_pt.trim()}`));
        out.push('');
      }
      if (f.notas?.length) notasTodas.push(...f.notas);
    }
  } else {
    out.push(`# ${obra.titulo_pt}: Edição Bilíngue com Transcrição Fonética`, '');
    for (const f of feiticos) {
      out.push(`## [${f.id}] ${f.titulo_pt} (*${f.titulo_original ?? f.titulo_pt}*)`, '');
      out.push(`- **Fonte:** ${formatarFonte(f.fonte)}`, '');
      if (f.instrucao_execucao_pt) out.push(`**Instrução de Execução:** ${f.instrucao_execucao_pt.trim()}`, '');
      if (f.possui_encantamento && f.versos?.length) {
        out.push('| Original e Transcrição Fonética (AFI/IPA) | Tradução Direta Semântica (Português) |');
        out.push('| :--- | :--- |');
        for (const v of f.versos) {
          let esq = `**${escaparCelula(v.original)}**`;
          if (v.transliteracao) esq += `<br/>*${escaparCelula(v.transliteracao)}*`;
          if (v.ipa) esq += `<br/>\`${v.ipa.trim().replace(/\|/g, '')}\``;
          out.push(`| ${esq} | ${escaparCelula(v.traducao_pt)} |`);
        }
        out.push('');
      }
      if (f.notas?.length) notasTodas.push(...f.notas);
    }
  }

  if (notasTodas.length) {
    out.push('## Notas de Rodapé', '');
    const vistas = new Set<string>();
    for (const n of notasTodas) {
      if (vistas.has(n.id)) continue;
      vistas.add(n.id);
      out.push(`[^${n.id}]: **[${n.tipo ?? 'N.T.'}]:** ${n.texto.trim()}`);
    }
  }
  return out.join('\n');
}
