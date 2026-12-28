// SPDX-License-Identifier: MPL-2.0

/**
 * Dados e motor de composição de camadas de As Mil e Uma Noites dentro da Biblioteca do Ekfrase.
 * Suporta carregamento ao vivo do servidor (`/biblioteca/acervo/mil-noites/`) e atualização
 * instantânea via pacote `.ekfr` (`biblioteca/colecao-mil-noites`) ou `.json` persistido em IndexedDB.
 */
import { acervo } from '@ekfrase/interface';

export type Camada = 'semantica' | 'poetica' | 'arabe';
export type SerieDownload = 'semantica' | 'poetica';
export type ModoLeitura = 'puro' | 'comparar';

export const CAMADAS: readonly Camada[] = ['semantica', 'poetica', 'arabe'];
export const SERIES_DOWNLOAD: readonly SerieDownload[] = ['semantica', 'poetica'];
export const FORMATOS_DOWNLOAD = ['epub', 'pdf', 'docx', 'txt', 'md'] as const;

export type MapaDownloadsMn = Record<string, Record<string, string>>;

export interface VersoMn {
  ar_sadr: string;
  ar_ajuz: string;
  transliteracao?: string;
  semantica: string;
  poetica: string;
}

export interface SegmentoMn {
  id: string;
  noite: number;
  tipo: 'prosa' | 'saj' | 'poema' | 'formula_noite';
  ref_calcuta?: string;
  arabe?: string;
  semantica?: string;
  poetica?: string;
  metro_arabe?: string;
  rima_arabe?: string;
  metro_pt?: string;
  versos?: VersoMn[];
}

export interface ContoMn {
  slug: string;
  codigo: string;
  tomo: number;
  lote: string;
  ordem_global: number;
  titulo_pt: string;
  titulo_ar: string;
  transliteracao_titulo?: string;
  noites: number[];
  nivel_encaixe: number;
  conto_pai: string | null;
  narrador: string;
  ouvinte: string;
  fonte_base: string;
  colacao_bulaq?: string;
  ciclo: string;
  temas: string[];
  personagens: string[];
  lugares: string[];
  resumo_pt: string;
  segmentos: SegmentoMn[];
  notas: Record<string, string>;
  aparato_colacao?: string[];
  downloads?: MapaDownloadsMn;
}

export interface ResumoContoMn {
  slug: string;
  book_id: string;
  codigo: string;
  tomo: number;
  lote: string;
  ordem_global: number;
  titulo_pt: string;
  titulo_ar: string;
  transliteracao_titulo?: string;
  noites: number[];
  nivel_encaixe: number;
  conto_pai: string | null;
  narrador: string;
  ouvinte: string;
  ciclo: string;
  temas: string[];
  personagens: string[];
  lugares: string[];
  resumo_pt: string;
  fonte_base: string;
  colacao_bulaq?: string;
  segmentos_count: number;
  poemas_count: number;
  notas_count: number;
  palavras: number;
  downloads?: MapaDownloadsMn;
}

export interface TomoMn {
  numero: number;
  romano: string;
  titulo: string;
  noites: string;
  noite_inicio: number;
  noite_fim: number;
  fonte_calcuta: string;
  resumo: string;
  contos_disponiveis: string[];
  lotes_concluidos?: number;
  lotes_totais?: number;
  completo?: boolean;
  downloads: MapaDownloadsMn;
}

export interface PoemaDiwanMn {
  id: string;
  conto_slug: string;
  book_id: string;
  conto_titulo: string;
  noite: number;
  metro_arabe: string;
  rima_arabe: string;
  metro_pt?: string;
  versos: VersoMn[];
}

export interface AtlasItemMn {
  nome: string;
  contos: string[];
}

export interface CatalogoMn {
  schema_version: string;
  atualizado_em: string;
  obra: string;
  fonte_principal: string;
  colacao: string;
  apendice: string;
  estatisticas: {
    contos_disponiveis: number;
    noites_disponiveis: number;
    tem_prologo: boolean;
    total_noites: number;
    poemas: number;
    versos: number;
    notas: number;
    palavras: number;
    lotes_concluidos: number;
    total_lotes: number;
  };
  tomos: TomoMn[];
  contos: ResumoContoMn[];
  noites_mapa: Record<string, Array<{ slug: string; book_id: string; titulo_pt: string }>>;
  diwan: PoemaDiwanMn[];
  atlas: {
    personagens: AtlasItemMn[];
    lugares: AtlasItemMn[];
    temas: AtlasItemMn[];
  };
}

export interface PacoteMn {
  catalogo: CatalogoMn;
  contos: Record<string, ContoMn>;
}

export interface PreferenciasLeituraMn {
  modo: ModoLeitura;
  camada: Camada;
  esquerda: Camada;
  direita: Camada;
}

const CHAVE_PREF = 'mil_noites.leitura';
const DB_NAME = 'ekfrase-mil-noites';
const STORE_NAME = 'pacote';
const KEY_PACOTE = 'atual';

export function lerPrefMn(): PreferenciasLeituraMn {
  try {
    const raw = JSON.parse(localStorage.getItem(CHAVE_PREF) ?? 'null') as Partial<PreferenciasLeituraMn> | null;
    const ok = (c: unknown): c is Camada => typeof c === 'string' && (CAMADAS as readonly string[]).includes(c);
    return {
      modo: raw?.modo === 'comparar' ? 'comparar' : 'puro',
      camada: ok(raw?.camada) ? raw.camada : 'semantica',
      esquerda: ok(raw?.esquerda) ? raw.esquerda : 'arabe',
      direita: ok(raw?.direita) ? raw.direita : 'semantica',
    };
  } catch {
    return { modo: 'puro', camada: 'semantica', esquerda: 'arabe', direita: 'semantica' };
  }
}

export function gravarPrefMn(pref: PreferenciasLeituraMn): void {
  try {
    localStorage.setItem(CHAVE_PREF, JSON.stringify(pref));
  } catch {
    // sem armazenamento local
  }
}

function abrirDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      if (!req.result.objectStoreNames.contains(STORE_NAME)) req.result.createObjectStore(STORE_NAME);
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function lerPacoteLocal(): Promise<PacoteMn | null> {
  try {
    const db = await abrirDb();
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).get(KEY_PACOTE);
      req.onsuccess = () => resolve((req.result as PacoteMn | undefined) ?? null);
      req.onerror = () => reject(req.error);
    });
  } catch {
    return null;
  }
}

export async function salvarPacoteLocal(pacote: PacoteMn): Promise<void> {
  const db = await abrirDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).put(pacote, KEY_PACOTE);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function limparPacoteLocal(): Promise<void> {
  const db = await abrirDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).delete(KEY_PACOTE);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export function validarPacoteMn(raw: unknown): PacoteMn | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Partial<PacoteMn>;
  if (!obj.catalogo || typeof obj.catalogo !== 'object' || !Array.isArray(obj.catalogo.contos)) return null;
  if (!obj.contos || typeof obj.contos !== 'object') return null;
  return obj as PacoteMn;
}

export async function carregarCatalogoMn(): Promise<{ catalogo: CatalogoMn | null; origemLocal: boolean }> {
  const local = await lerPacoteLocal();
  if (local) return { catalogo: local.catalogo, origemLocal: true };
  try {
    const r = await fetch(`${acervo.ACERVO}mil-noites/catalogo_mn.json`, { cache: 'no-store' });
    if (!r.ok) return { catalogo: null, origemLocal: false };
    const c = (await r.json()) as CatalogoMn;
    return { catalogo: c, origemLocal: false };
  } catch {
    return { catalogo: null, origemLocal: false };
  }
}

export async function carregarContoMn(slug: string): Promise<ContoMn | null> {
  const local = await lerPacoteLocal();
  if (local?.contos[slug]) return local.contos[slug]!;
  try {
    const r = await fetch(`${acervo.ACERVO}mil-noites/contos/${encodeURIComponent(slug)}.json`, { cache: 'no-store' });
    if (!r.ok) return null;
    return (await r.json()) as ContoMn;
  } catch {
    return null;
  }
}

// ---------- Renderização HTML sanitizada para o Leitor Nativo (Leitor.tsx) ----------

const FN_RE = /\{\{fn:([a-zA-Z0-9_-]+)\}\}/g;

function esc(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function semFn(s: string): string {
  return s.replace(FN_RE, '').replace(/\s{2,}/g, ' ').trim();
}

function mdInline(s: string): string {
  return esc(s)
    .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
    .replace(/\*(.+?)\*/g, '<em>$1</em>');
}

function formatarComNotas(texto: string, camada: Camada, fnOrdem: string[], permitirNotas: boolean): string {
  if (camada === 'arabe') return esc(texto).replace(/\n/g, '<br/>');
  if (!permitirNotas || camada !== 'semantica') return mdInline(semFn(texto)).replace(/\n/g, '<br/>');
  const html = mdInline(texto).replace(/\n/g, '<br/>');
  return html.replace(FN_RE, (_, fid: string) => {
    let idx = fnOrdem.indexOf(fid);
    if (idx < 0) {
      fnOrdem.push(fid);
      idx = fnOrdem.length - 1;
    }
    const n = idx + 1;
    return `<sup><a class="fn-ref" href="#fn-${n}" id="fnref-${n}">[${n}]</a></sup>`;
  });
}

function textoSegmento(seg: SegmentoMn, camada: Camada): string {
  if (camada === 'arabe') return seg.arabe ?? '';
  if (camada === 'poetica') return seg.poetica ?? '';
  return seg.semantica ?? '';
}

function textoVerso(v: VersoMn, camada: Camada): string {
  if (camada === 'arabe') return `${v.ar_sadr} ✦ ${v.ar_ajuz}`;
  if (camada === 'poetica') return v.poetica;
  return v.semantica;
}

export function renderizarContoPuro(conto: ContoMn, camada: Camada): string {
  const out: string[] = [];
  const fnOrdem: string[] = [];
  const rtl = camada === 'arabe';

  if (rtl) {
    out.push(`<h1 class="ch-title arabic-text" dir="rtl" lang="ar">${esc(conto.titulo_ar)}</h1>`);
    out.push(`<p class="ch-sub">${esc(conto.titulo_pt)}</p>`);
  } else {
    out.push(`<h1 class="ch-title">${esc(conto.titulo_pt)}</h1>`);
    if (conto.transliteracao_titulo) out.push(`<p class="ch-sub">${esc(conto.transliteracao_titulo)}</p>`);
  }

  let noiteAtual: number | null = null;
  for (const seg of conto.segmentos) {
    if (seg.noite !== noiteAtual && seg.noite > 0) {
      noiteAtual = seg.noite;
      out.push(`<h2 class="sec-title night-divider">Noite ${noiteAtual}</h2>`);
    }
    if (seg.tipo === 'poema' && seg.versos) {
      out.push('<div class="poem-card">');
      if (seg.metro_arabe) {
        const extra = camada === 'poetica' && seg.metro_pt ? ` · ${seg.metro_pt}` : '';
        out.push(`<p class="poem-banner"><span class="meter-badge">${esc(seg.metro_arabe + extra)}</span></p>`);
      }
      for (const v of seg.versos) {
        if (rtl) {
          out.push(`<p class="stanza arabic-text bayt" dir="rtl" lang="ar"><span class="hemistich">${esc(v.ar_sadr)}</span> ✦ <span class="hemistich">${esc(v.ar_ajuz)}</span></p>`);
        } else {
          out.push(`<p class="stanza">${formatarComNotas(textoVerso(v, camada), camada, fnOrdem, true)}</p>`);
        }
      }
      out.push('</div>');
    } else if (seg.tipo === 'saj') {
      const cls = rtl ? 'prose saj-block arabic-text' : 'prose saj-block';
      const dir = rtl ? ' dir="rtl" lang="ar"' : '';
      out.push(`<p class="${cls}"${dir}>${formatarComNotas(textoSegmento(seg, camada), camada, fnOrdem, true)}</p>`);
    } else if (seg.tipo === 'formula_noite') {
      const cls = rtl ? 'prose-indent arabic-text' : 'prose-indent';
      const dir = rtl ? ' dir="rtl" lang="ar"' : '';
      out.push(`<p class="${cls}"${dir}><em>${formatarComNotas(textoSegmento(seg, camada), camada, fnOrdem, true)}</em></p>`);
    } else {
      const cls = rtl ? 'prose arabic-text' : 'prose';
      const dir = rtl ? ' dir="rtl" lang="ar"' : '';
      out.push(`<p class="${cls}"${dir}>${formatarComNotas(textoSegmento(seg, camada), camada, fnOrdem, true)}</p>`);
    }
  }

  if (camada === 'semantica' && conto.aparato_colacao && conto.aparato_colacao.length > 0) {
    out.push('<div class="apparatus-box"><h3>Aparato de Colação (Calcutá II × Bulaq)</h3><ul>');
    for (const item of conto.aparato_colacao) out.push(`<li>${mdInline(item)}</li>`);
    out.push('</ul></div>');
  }

  if (camada === 'semantica' && fnOrdem.length > 0) {
    out.push('<hr class="fn-sep"/><div class="footnotes"><ol>');
    fnOrdem.forEach((fid, i) => {
      const n = i + 1;
      out.push(`<li id="fn-${n}">${mdInline(conto.notas[fid] ?? '')} <a href="#fnref-${n}">↩</a></li>`);
    });
    out.push('</ol></div>');
  }
  return out.join('\n');
}

export function renderizarContoComparado(
  conto: ContoMn,
  esquerda: Camada,
  direita: Camada,
  rotulos: Record<Camada, string>,
): string {
  const out: string[] = [];
  const fnOrdem: string[] = [];
  const notasNaEsq = esquerda === 'semantica';
  const notasNaDir = direita === 'semantica' && !notasNaEsq;

  out.push(`<h1 class="ch-title">${esc(conto.titulo_pt)}</h1>`);
  out.push(`<p class="ch-sub">${esc(rotulos[esquerda])} × ${esc(rotulos[direita])}</p>`);

  out.push('<table class="parallel-table"><thead><tr>');
  out.push(`<th class="col-left">${esc(rotulos[esquerda])}</th>`);
  out.push(`<th class="col-right">${esc(rotulos[direita])}</th>`);
  out.push('</tr></thead><tbody>');

  for (const seg of conto.segmentos) {
    if (seg.tipo === 'poema' && seg.versos) {
      if (seg.metro_arabe) {
        out.push(`<tr><td colspan="2"><span class="meter-badge">${esc(seg.metro_arabe)}</span></td></tr>`);
      }
      for (const v of seg.versos) {
        const attrL = esquerda === 'arabe' ? ' dir="rtl" lang="ar"' : '';
        const attrR = direita === 'arabe' ? ' dir="rtl" lang="ar"' : '';
        const clsL = esquerda === 'arabe' ? 'col-left arabic-text bayt' : 'col-left stanza';
        const clsR = direita === 'arabe' ? 'col-right arabic-text bayt' : 'col-right stanza';
        const txtL = formatarComNotas(textoVerso(v, esquerda), esquerda, fnOrdem, notasNaEsq);
        const txtR = formatarComNotas(textoVerso(v, direita), direita, fnOrdem, notasNaDir);
        out.push(`<tr><td class="${clsL}"${attrL}>${txtL}</td><td class="${clsR}"${attrR}>${txtR}</td></tr>`);
      }
    } else {
      const attrL = esquerda === 'arabe' ? ' dir="rtl" lang="ar"' : '';
      const attrR = direita === 'arabe' ? ' dir="rtl" lang="ar"' : '';
      const sajCls = seg.tipo === 'saj' ? ' saj-block' : '';
      const clsL = (esquerda === 'arabe' ? 'col-left arabic-text' : 'col-left') + sajCls;
      const clsR = (direita === 'arabe' ? 'col-right arabic-text' : 'col-right') + sajCls;
      const txtL = formatarComNotas(textoSegmento(seg, esquerda), esquerda, fnOrdem, notasNaEsq);
      const txtR = formatarComNotas(textoSegmento(seg, direita), direita, fnOrdem, notasNaDir);
      out.push(`<tr><td class="${clsL}"${attrL}>${txtL}</td><td class="${clsR}"${attrR}>${txtR}</td></tr>`);
    }
  }
  out.push('</tbody></table>');

  if ((esquerda === 'semantica' || direita === 'semantica') && conto.aparato_colacao && conto.aparato_colacao.length > 0) {
    out.push('<div class="apparatus-box"><h3>Aparato de Colação (Calcutá II × Bulaq)</h3><ul>');
    for (const item of conto.aparato_colacao) out.push(`<li>${mdInline(item)}</li>`);
    out.push('</ul></div>');
  }

  if (fnOrdem.length > 0) {
    out.push('<hr class="fn-sep"/><div class="footnotes"><ol>');
    fnOrdem.forEach((fid, i) => {
      const n = i + 1;
      out.push(`<li id="fn-${n}">${mdInline(conto.notas[fid] ?? '')} <a href="#fnref-${n}">↩</a></li>`);
    });
    out.push('</ol></div>');
  }
  return out.join('\n');
}
