// SPDX-License-Identifier: MPL-2.0

/**
 * Tipos, fábrica de registros, migração legada de `localStorage` e exportação/importação `.ekfr`
 * do Livro das Sombras (persistido e sincronizado pelo núcleo Yjs em `sombras-nucleo.ts`).
 */
import { gravarEkfr, identificar, lerEkfr, nomeDeArquivo, podeAbrir } from '@ekfrase/arquivo';
import { bytesToHex, randomBytes } from '@noble/hashes/utils.js';
import { chaveCaderno, formatarFonte, type CadernoItem, type Feitico, type ObraCompleta } from './dados.ts';
import { encantamentoEmTexto, limparReferenciasFase } from './formatadorRitual.ts';

export type FeiticoSalvo = CadernoItem;

export interface OrigemGrimorio {
  readonly obraSlug: string;
  readonly obraTitulo: string;
  readonly feiticoId: string;
}

export interface FeiticoPessoal {
  readonly id: string;
  readonly titulo: string;
  readonly tituloOriginal: string;
  readonly categoria: string;
  readonly momentoRitual: string;
  readonly fonte: string;
  readonly origemGrimorio?: OrigemGrimorio | null;
  readonly entidades: readonly string[];
  readonly tags: readonly string[];
  readonly materiaisTexto: string;
  readonly passosTexto: string;
  readonly encantamentoTexto: string;
  readonly notasPessoais: string;
  readonly criadoEm: string;
  readonly atualizadoEm: string;
}

export interface LivroSombras {
  readonly salvos: Record<string, FeiticoSalvo>;
  readonly proprios: readonly FeiticoPessoal[];
}

const LS_SOMBRAS = 'ekfrase.grimorio.livro_sombras.v1';
const LS_CADERNO_ANTIGO = 'ekfrase.grimorio.caderno.v1';
const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

function eObjeto(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function novoUuid4(): string {
  const b = randomBytes(16);
  b[6] = (b[6]! & 0x0f) | 0x40;
  b[8] = (b[8]! & 0x3f) | 0x80;
  const h = bytesToHex(b);
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

function limparMarkdownSimples(s: string): string {
  return s.replace(/\[\^[^\]]+\]/g, '').replace(/\*\*([^*]+)\*\*/g, '$1').replace(/\*([^*]+)\*/g, '$1').trim();
}

export function sanitizarSalvos(raw: unknown): Record<string, FeiticoSalvo> {
  if (!eObjeto(raw)) return {};
  const limpo: Record<string, FeiticoSalvo> = {};
  for (const [k, v] of Object.entries(raw)) {
    if (
      eObjeto(v) &&
      typeof v['obraSlug'] === 'string' &&
      typeof v['feiticoId'] === 'string' &&
      typeof v['favorito'] === 'boolean' &&
      typeof v['nota'] === 'string'
    ) {
      const chave = chaveCaderno(v['obraSlug'], v['feiticoId']);
      limpo[chave] = {
        chave: k || chave,
        obraSlug: v['obraSlug'],
        obraTitulo: typeof v['obraTitulo'] === 'string' ? v['obraTitulo'] : v['obraSlug'],
        feiticoId: v['feiticoId'],
        feiticoTitulo: typeof v['feiticoTitulo'] === 'string' ? v['feiticoTitulo'] : v['feiticoId'],
        favorito: v['favorito'],
        nota: v['nota'],
        atualizadoEm: typeof v['atualizadoEm'] === 'string' ? v['atualizadoEm'] : new Date().toISOString(),
      };
    }
  }
  return limpo;
}

export function sanitizarProprio(raw: unknown): FeiticoPessoal | null {
  if (!eObjeto(raw)) return null;
  if (typeof raw['titulo'] !== 'string') return null;
  const idBruto = typeof raw['id'] === 'string' ? raw['id'] : '';
  const orig =
    eObjeto(raw['origemGrimorio']) &&
    typeof raw['origemGrimorio']['obraSlug'] === 'string' &&
    typeof raw['origemGrimorio']['feiticoId'] === 'string'
      ? {
          obraSlug: raw['origemGrimorio']['obraSlug'],
          obraTitulo:
            typeof raw['origemGrimorio']['obraTitulo'] === 'string'
              ? raw['origemGrimorio']['obraTitulo']
              : raw['origemGrimorio']['obraSlug'],
          feiticoId: raw['origemGrimorio']['feiticoId'],
        }
      : null;

  const listaTexto = (v: unknown): string[] =>
    Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string' && x.trim() !== '').map((x) => x.trim()) : [];

  const agora = new Date().toISOString();
  return {
    id: UUID_V4.test(idBruto) ? idBruto : novoUuid4(),
    titulo: raw['titulo'],
    tituloOriginal: typeof raw['tituloOriginal'] === 'string' ? raw['tituloOriginal'] : '',
    categoria: typeof raw['categoria'] === 'string' ? raw['categoria'] : '',
    momentoRitual: typeof raw['momentoRitual'] === 'string' ? raw['momentoRitual'] : '',
    fonte: typeof raw['fonte'] === 'string' ? raw['fonte'] : '',
    origemGrimorio: orig,
    entidades: listaTexto(raw['entidades']),
    tags: listaTexto(raw['tags']),
    materiaisTexto: typeof raw['materiaisTexto'] === 'string' ? raw['materiaisTexto'] : '',
    passosTexto: typeof raw['passosTexto'] === 'string' ? raw['passosTexto'] : '',
    encantamentoTexto: typeof raw['encantamentoTexto'] === 'string' ? raw['encantamentoTexto'] : '',
    notasPessoais: typeof raw['notasPessoais'] === 'string' ? raw['notasPessoais'] : '',
    criadoEm: typeof raw['criadoEm'] === 'string' ? raw['criadoEm'] : agora,
    atualizadoEm: typeof raw['atualizadoEm'] === 'string' ? raw['atualizadoEm'] : agora,
  };
}

/** Lê dados legados do `localStorage` para migração única ao núcleo Yjs; devolve `null` se não houver. */
export function lerLivroSombrasLegado(): LivroSombras | null {
  try {
    const bruto = localStorage.getItem(LS_SOMBRAS);
    if (bruto) {
      const parsed: unknown = JSON.parse(bruto);
      if (eObjeto(parsed)) {
        const salvos = sanitizarSalvos(parsed['salvos']);
        const proprios = Array.isArray(parsed['proprios'])
          ? parsed['proprios'].map(sanitizarProprio).filter((x): x is FeiticoPessoal => x !== null)
          : [];
        return { salvos, proprios };
      }
    }
    const antigo = localStorage.getItem(LS_CADERNO_ANTIGO);
    if (antigo) {
      const parsedAntigo: unknown = JSON.parse(antigo);
      return { salvos: sanitizarSalvos(parsedAntigo), proprios: [] };
    }
  } catch {
    // armazenamento indisponível
  }
  return null;
}

export function limparLivroSombrasLegado(): void {
  try {
    localStorage.removeItem(LS_SOMBRAS);
    localStorage.removeItem(LS_CADERNO_ANTIGO);
  } catch {
    // armazenamento indisponível
  }
}

export function criarFeiticoVazio(): FeiticoPessoal {
  const agora = new Date().toISOString();
  return {
    id: novoUuid4(),
    titulo: '',
    tituloOriginal: '',
    categoria: '',
    momentoRitual: '',
    fonte: '',
    origemGrimorio: null,
    entidades: [],
    tags: [],
    materiaisTexto: '',
    passosTexto: '',
    encantamentoTexto: '',
    notasPessoais: '',
    criadoEm: agora,
    atualizadoEm: agora,
  };
}

export function duplicarDoGrimorio(obra: ObraCompleta, feitico: Feitico, notaExistente?: string): FeiticoPessoal {
  const agora = new Date().toISOString();
  const bilingue = Boolean(feitico.possui_encantamento && feitico.tipo_encantamento !== 'portugues_direto');
  const passosBrutos = limparMarkdownSimples(limparReferenciasFase(feitico.instrucao_execucao_pt ?? ''));
  const passosTexto = passosBrutos
    ? passosBrutos
        .split(/\n\n+/)
        .map((p) => p.replace(/\s*\n\s*/g, ' ').trim())
        .filter(Boolean)
        .join('\n')
    : '';

  const materiaisTexto = (feitico.materiais_e_ervas ?? []).map((m) => m.trim()).filter(Boolean).join('\n');
  const encantamentoTexto = feitico.possui_encantamento ? encantamentoEmTexto(feitico.versos, bilingue) : '';

  return {
    id: novoUuid4(),
    titulo: feitico.titulo_pt,
    tituloOriginal: feitico.titulo_original ?? '',
    categoria: feitico.categoria_principal || '',
    momentoRitual: feitico.momento_ritual ?? '',
    fonte: limparMarkdownSimples(formatarFonte(feitico.fonte)),
    origemGrimorio: {
      obraSlug: obra.obra.slug,
      obraTitulo: obra.obra.titulo_pt,
      feiticoId: feitico.id,
    },
    entidades: [...(feitico.entidades_invocadas ?? [])],
    tags: [...(feitico.tags_secundarias ?? [])],
    materiaisTexto,
    passosTexto,
    encantamentoTexto,
    notasPessoais: notaExistente?.trim() ?? '',
    criadoEm: agora,
    atualizadoEm: agora,
  };
}

export function duplicarProprio(f: FeiticoPessoal, sufixo: string): FeiticoPessoal {
  const agora = new Date().toISOString();
  return {
    ...f,
    id: novoUuid4(),
    titulo: `${f.titulo} (${sufixo})`.slice(0, 160),
    entidades: [...f.entidades],
    tags: [...f.tags],
    criadoEm: agora,
    atualizadoEm: agora,
  };
}

export function exportarLivroSombrasEkfr(livro: LivroSombras): { readonly nome: string; readonly bytes: Uint8Array } {
  const agora = new Date().toISOString();
  const payload = {
    schema_version: '1.1.0',
    exportado_em: agora,
    salvos: Object.values(livro.salvos),
    proprios: livro.proprios,
  };
  const bytes = gravarEkfr(
    {
      app: 'biblioteca',
      tipo: 'livro-das-sombras',
      formato: '1.0.0',
      gravadoPor: 'biblioteca-web@0.2.0',
      titulo: 'Livro das Sombras (Grimório Ekfrase)',
      criado: agora,
      modificado: agora,
    },
    {
      'livro-das-sombras.json': new TextEncoder().encode(JSON.stringify(payload, null, 2)),
    },
  );
  return { nome: nomeDeArquivo('Livro das Sombras Grimório Ekfrase', 'livro-das-sombras'), bytes };
}

export type ResultadoImportacaoSombras =
  | { readonly ok: true; readonly salvos: number; readonly proprios: number; readonly livro: LivroSombras }
  | { readonly ok: false; readonly erro: 'outro-app'; readonly app: string }
  | { readonly ok: false; readonly erro: 'formato'; readonly detalhe: string };

export function lerLivroSombrasEkfr(bytes: Uint8Array): ResultadoImportacaoSombras {
  const id = identificar(bytes);
  if (!id.ok) return { ok: false, erro: 'formato', detalhe: id.erro };
  const ehNovo = id.envelope.app === 'biblioteca' && id.envelope.tipo === 'livro-das-sombras';
  const ehLegado = id.envelope.app === 'grimorio' && id.envelope.tipo === 'caderno';
  if (!ehNovo && !ehLegado) {
    const v = podeAbrir('biblioteca', id.envelope);
    if (!v.abre && v.motivo === 'outro-app') return { ok: false, erro: 'outro-app', app: v.app.id };
    return { ok: false, erro: 'formato', detalhe: `${id.envelope.app}/${id.envelope.tipo}` };
  }

  const arq = lerEkfr(bytes);
  const dec = new TextDecoder();
  const novoSalvos: Record<string, FeiticoSalvo> = {};
  const proprios: FeiticoPessoal[] = [];

  const rawNovo = arq.arquivos['livro-das-sombras.json'];
  const rawAntigo = arq.arquivos['caderno.json'];

  if (rawNovo) {
    let parsed: unknown;
    try {
      parsed = JSON.parse(dec.decode(rawNovo));
    } catch {
      return { ok: false, erro: 'formato', detalhe: 'json' };
    }
    if (!eObjeto(parsed)) return { ok: false, erro: 'formato', detalhe: 'estrutura' };
    if (Array.isArray(parsed['salvos'])) {
      for (const it of parsed['salvos']) {
        if (eObjeto(it) && typeof it['obraSlug'] === 'string' && typeof it['feiticoId'] === 'string') {
          const k = chaveCaderno(it['obraSlug'], it['feiticoId']);
          novoSalvos[k] = {
            chave: k,
            obraSlug: it['obraSlug'],
            obraTitulo: typeof it['obraTitulo'] === 'string' ? it['obraTitulo'] : it['obraSlug'],
            feiticoId: it['feiticoId'],
            feiticoTitulo: typeof it['feiticoTitulo'] === 'string' ? it['feiticoTitulo'] : it['feiticoId'],
            favorito: Boolean(it['favorito']),
            nota: typeof it['nota'] === 'string' ? it['nota'] : '',
            atualizadoEm: typeof it['atualizadoEm'] === 'string' ? it['atualizadoEm'] : new Date().toISOString(),
          };
        }
      }
    }
    if (Array.isArray(parsed['proprios'])) {
      for (const raw of parsed['proprios']) {
        const p = sanitizarProprio(raw);
        if (p) proprios.push(p);
      }
    }
  } else if (rawAntigo) {
    let parsed: unknown;
    try {
      parsed = JSON.parse(dec.decode(rawAntigo));
    } catch {
      return { ok: false, erro: 'formato', detalhe: 'json' };
    }
    if (!eObjeto(parsed) || !Array.isArray(parsed['itens'])) return { ok: false, erro: 'formato', detalhe: 'itens' };
    for (const it of parsed['itens']) {
      if (eObjeto(it) && typeof it['obraSlug'] === 'string' && typeof it['feiticoId'] === 'string') {
        const k = chaveCaderno(it['obraSlug'], it['feiticoId']);
        novoSalvos[k] = {
          chave: k,
          obraSlug: it['obraSlug'],
          obraTitulo: typeof it['obraTitulo'] === 'string' ? it['obraTitulo'] : it['obraSlug'],
          feiticoId: it['feiticoId'],
          feiticoTitulo: typeof it['feiticoTitulo'] === 'string' ? it['feiticoTitulo'] : it['feiticoId'],
          favorito: Boolean(it['favorito']),
          nota: typeof it['nota'] === 'string' ? it['nota'] : '',
          atualizadoEm: typeof it['atualizadoEm'] === 'string' ? it['atualizadoEm'] : new Date().toISOString(),
        };
      }
    }
  } else {
    return { ok: false, erro: 'formato', detalhe: 'vazio' };
  }

  return {
    ok: true,
    salvos: Object.keys(novoSalvos).length,
    proprios: proprios.length,
    livro: { salvos: novoSalvos, proprios },
  };
}
