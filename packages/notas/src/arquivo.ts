// SPDX-License-Identifier: MPL-2.0

/**
 * O `.ekfr` DAS NOTAS (X7-1b; `docs/formato-ekfr.md` §7, `docs/notas/PLANO.md` §6 e §11.6): app `notas`, tipo `notas`,
 * formato 1.2.0 (N4), com a entrada `notas.json`:
 *
 * ```json
 * { "pastas": [{ "nome": "Aulas", "ordem": 1 }],
 *   "notas": [{ "texto": "# Compras\n- [ ] pão", "rico": { "type": "doc", "content": [ … ] }, "pasta": "Aulas",
 *               "fixada": true, "cor": "amarelo", "criada": "2026-12-03T10:00:00.000Z", "mudou": "2026-12-03T10:05:00.000Z" }] }
 * ```
 *
 * O 1.1.0 (N1): a nota rica leva também o `rico` (o JSON do ProseMirror, conferido contra o esquema ao ler; o que não serve
 * fica de fora e vale o `texto`), e **continua levando o `texto`** (o Markdown): o app que só conhece o 1.0.0 abre pelo
 * `texto` (o campo novo é ignorado).
 *
 * O 1.2.0 (N4): a pasta pode levar a `cor` (as mesmas das notas). Quem lê o 1.0.0 ou o 1.1.0 a ignora.
 *
 * Sem ids (quem abre cria notas novas) e sem nada cifrado: a nota trancada só sai em claro, quando a pessoa pede com a
 * tranca aberta (a tela avisa). O título é a primeira linha do texto (como na lista); `pasta` é o NOME da pasta (`null` =
 * sem pasta). Tudo função pura: mesmos dados = mesmos bytes. O que vem de fora e não serve vira `null`, nunca exceção.
 */
import { gravarEkfr, lerEkfr, type ArquivoEkfr } from '@ekfrase/arquivo/ekfr';
import { strFromU8, strToU8 } from 'fflate';
import { docDeJson, ricoParaMarkdown, textoPlano, type JsonDoRico } from '@ekfrase/rico';
import { TEXTO_MAX } from './texto.ts';

export const APP_NOTAS = 'notas';
export const TIPO_EKFR_NOTAS = 'notas';
/** A versão do formato do tipo `notas` (maior 1). */
export const FORMATO_NOTAS = '1.2.0';
export const GRAVADO_POR_NOTAS = 'notas-web@0.2.0';
/** A entrada do ZIP com as notas. */
export const ENTRADA_NOTAS = 'notas.json';
/** No máximo, num arquivo: as notas (as de um espaço inteiro), as pastas e o tamanho descompactado. */
export const NOTAS_POR_ARQUIVO = 5000;
export const PASTAS_POR_ARQUIVO = 500;
export const BYTES_POR_ARQUIVO = 256 * 1024 * 1024;
const NOME_DA_PASTA_MAX = 100;
const CORES_DO_ARQUIVO = ['amarelo', 'verde', 'azul', 'rosa', 'roxo', 'cinza'] as const;

export interface NotaNoArquivo {
  /** O Markdown (sempre; a nota rica também, para quem só lê o 1.0.0). */
  readonly texto: string;
  /** A nota rica (1.1.0): o JSON do ProseMirror, já conferido contra o esquema. */
  readonly rico?: JsonDoRico;
  readonly pasta: string | null;
  readonly fixada: boolean;
  readonly cor: (typeof CORES_DO_ARQUIVO)[number] | null;
  /** ms desde 1970 (no arquivo, ISO 8601 em UTC); `null` = não disse. */
  readonly criada: number | null;
  readonly mudou: number | null;
}

export interface PastaNoArquivo {
  readonly nome: string;
  readonly ordem: number;
  /** A cor da pasta (1.2.0); sem o campo = sem cor. */
  readonly cor?: (typeof CORES_DO_ARQUIVO)[number];
}

export interface NotasNoArquivo {
  readonly pastas: readonly PastaNoArquivo[];
  readonly notas: readonly NotaNoArquivo[];
}

const iso = (ms: number | null): string | undefined => (ms !== null && Number.isFinite(ms) ? new Date(ms).toISOString() : undefined);

/** As notas (e as pastas que elas usam) num `.ekfr` do tipo `notas`. `titulo`: o nome do arquivo para as listas. */
export function notasParaEkfr(dados: NotasNoArquivo, opcoes: { readonly titulo?: string; readonly agora?: number } = {}): Uint8Array {
  const json = {
    pastas: dados.pastas.map((p) => ({ nome: p.nome, ordem: p.ordem, ...(p.cor ? { cor: p.cor } : {}) })),
    notas: dados.notas.map((n) => ({
      texto: n.texto,
      ...(n.rico ? { rico: n.rico } : {}),
      pasta: n.pasta,
      fixada: n.fixada,
      cor: n.cor,
      ...(iso(n.criada) ? { criada: iso(n.criada) } : {}),
      ...(iso(n.mudou) ? { mudou: iso(n.mudou) } : {}),
    })),
  };
  const titulo = opcoes.titulo?.replace(/\s+/g, ' ').trim().slice(0, 200);
  const modificado = iso(opcoes.agora ?? null);
  return gravarEkfr(
    {
      app: APP_NOTAS,
      tipo: TIPO_EKFR_NOTAS,
      formato: FORMATO_NOTAS,
      gravadoPor: GRAVADO_POR_NOTAS,
      ...(titulo ? { titulo } : {}),
      ...(modificado ? { modificado } : {}),
    },
    { [ENTRADA_NOTAS]: strToU8(`${JSON.stringify(json, null, 2)}\n`) },
  );
}

const corDoArquivo = (v: unknown): NotaNoArquivo['cor'] => ((CORES_DO_ARQUIVO as readonly unknown[]).includes(v) ? (v as NotaNoArquivo['cor']) : null);

const quando = (v: unknown): number | null => {
  if (typeof v !== 'string' || v.length > 40) return null;
  const ms = Date.parse(v);
  return Number.isFinite(ms) ? ms : null;
};

/**
 * Lê um `.ekfr` do tipo `notas` (maior 1). `null` = não é um arquivo de notas que este formato entende (outro app, outro
 * tipo, um maior mais novo, o `notas.json` estragado ou grande demais). As notas e as pastas que não servem ficam de
 * fora; a pasta que a nota cita e que não veio na lista entra nela.
 */
export function lerNotasDoEkfr(bytes: Uint8Array): NotasNoArquivo | null {
  let a: ArquivoEkfr;
  try {
    a = lerEkfr(bytes, { total: BYTES_POR_ARQUIVO, arquivos: 8 });
  } catch {
    return null;
  }
  const e = a.envelope;
  if (e.app !== APP_NOTAS || e.tipo !== TIPO_EKFR_NOTAS || !/^1\.\d+\.\d+$/.test(e.formato)) return null;
  const bruto = a.arquivos[ENTRADA_NOTAS];
  if (!bruto) return null;
  let o: unknown;
  try {
    o = JSON.parse(strFromU8(bruto));
  } catch {
    return null;
  }
  if (typeof o !== 'object' || o === null || Array.isArray(o)) return null;
  const r = o as Record<string, unknown>;
  if (!Array.isArray(r['notas'])) return null;
  const nomeDaPasta = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v.trim().slice(0, NOME_DA_PASTA_MAX) : null);

  const pastas: PastaNoArquivo[] = [];
  const vistas = new Set<string>();
  for (const p of Array.isArray(r['pastas']) ? r['pastas'] : []) {
    if (pastas.length >= PASTAS_POR_ARQUIVO) break;
    const x = typeof p === 'object' && p !== null ? (p as Record<string, unknown>) : null;
    const nome = nomeDaPasta(x?.['nome']);
    if (!nome || vistas.has(nome)) continue;
    vistas.add(nome);
    const ordem = typeof x!['ordem'] === 'number' && Number.isFinite(x!['ordem']) ? (x!['ordem'] as number) : pastas.length + 1;
    const cor = corDoArquivo(x!['cor']);
    pastas.push({ nome, ordem, ...(cor ? { cor } : {}) });
  }

  const notas: NotaNoArquivo[] = [];
  for (const n of r['notas'] as unknown[]) {
    if (notas.length >= NOTAS_POR_ARQUIVO) break;
    const x = typeof n === 'object' && n !== null ? (n as Record<string, unknown>) : null;
    if (!x) continue;
    // o `rico` que não serve ao esquema (ou grande demais) fica de fora, e vale o `texto`
    const doc = x['rico'] !== undefined ? docDeJson(x['rico'], { estrito: true }) : null;
    const rico = doc && textoPlano(doc).length <= TEXTO_MAX ? doc : null;
    const texto = typeof x['texto'] === 'string' ? x['texto'] : rico ? ricoParaMarkdown(rico) : null;
    if (texto === null || texto.length > TEXTO_MAX) continue;
    let pasta = nomeDaPasta(x['pasta']);
    if (pasta && !vistas.has(pasta)) {
      if (pastas.length < PASTAS_POR_ARQUIVO) {
        vistas.add(pasta);
        pastas.push({ nome: pasta, ordem: pastas.length + 1 });
      } else pasta = null;
    }
    const cor = corDoArquivo(x['cor']);
    notas.push({ texto, ...(rico ? { rico: rico.toJSON() as JsonDoRico } : {}), pasta, fixada: x['fixada'] === true, cor, criada: quando(x['criada']), mudou: quando(x['mudou']) });
  }
  return { pastas, notas };
}
