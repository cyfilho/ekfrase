// SPDX-License-Identifier: MPL-2.0
/**
 * O MANIFESTO DO SITE (XP, docs/ARQUITETURA.md §13.6): a lista com o SHA-256 de cada arquivo do ekfrase.com.
 *
 * A cada publicação, o `publicar-local.ts` grava o manifesto em `manifesto.json` (na raiz do site), assina com a
 * chave minisign da Ekfrase (`manifesto.json.minisig`) e guarda uma cópia no repositório público (ramo
 * `publicacoes`). Quem monta o site a partir do público chega à mesma lista de `arquivos` (a montagem é
 * reproduzível), e o `conferir-site.ts` baixa o site e refaz os hashes.
 *
 *   node scripts/manifesto-site.ts <pasta>                → mostra o manifesto da pasta (sem assinar)
 *   node scripts/manifesto-site.ts <pasta> --comparar <manifesto.json>   → diz o que difere
 */
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

/** O manifesto e a assinatura dele não entram na própria lista. */
export const FORA_DO_MANIFESTO = new Set(['manifesto.json', 'manifesto.json.minisig']);

export interface ManifestoSite {
  /** Versão do formato. */
  versao: 1;
  site: string;
  /** O commit do código (no privado; o público guarda o mesmo em `.ekfrase-fonte`). */
  fonte: string;
  /** Quando foi publicado (ISO 8601, UTC). */
  data: string;
  /**
   * O texto do `.htaccess` da raiz (desde 19/12/2026; as publicações antigas não têm). O Apache não o entrega, então
   * vai aqui, assinado: o `conferir-site` tira dele os cabeçalhos de segurança e as rotas limpas que confere. O
   * SHA-256 dele tem de ser o de `arquivos['.htaccess']`.
   */
  htaccess?: string;
  /** Caminho (com "/", relativo à raiz do site) → SHA-256 em hexadecimal; em ordem alfabética. */
  arquivos: Record<string, string>;
}

/** O SHA-256 de cada arquivo da pasta, em ordem (caminhos com "/"). */
export function hashesDaPasta(pasta: string): Record<string, string> {
  const lista: string[] = [];
  const andar = (dir: string, prefixo: string) => {
    for (const n of readdirSync(dir)) {
      if (n === '.git') continue;
      const f = join(dir, n);
      const rel = prefixo + n;
      if (statSync(f).isDirectory()) andar(f, `${rel}/`);
      else if (!FORA_DO_MANIFESTO.has(rel)) lista.push(rel);
    }
  };
  andar(pasta, '');
  lista.sort();
  const out: Record<string, string> = {};
  for (const rel of lista) out[rel] = createHash('sha256').update(readFileSync(join(pasta, ...rel.split('/')))).digest('hex');
  return out;
}

/** O texto do manifesto (JSON com 2 espaços e quebra no fim): o que se assina e se publica. */
export function textoDoManifesto(m: ManifestoSite): string {
  const arquivos: Record<string, string> = {};
  for (const k of Object.keys(m.arquivos).sort()) arquivos[k] = m.arquivos[k]!;
  const extra = m.htaccess === undefined ? {} : { htaccess: m.htaccess };
  return `${JSON.stringify({ versao: m.versao, site: m.site, fonte: m.fonte, data: m.data, ...extra, arquivos }, null, 2)}\n`;
}

export function lerManifesto(texto: string): ManifestoSite {
  const m = JSON.parse(texto) as ManifestoSite;
  if (m.versao !== 1 || typeof m.arquivos !== 'object' || m.arquivos === null) throw new Error('manifesto em formato desconhecido');
  if (m.htaccess !== undefined && typeof m.htaccess !== 'string') throw new Error('manifesto: htaccess inválido');
  for (const [k, v] of Object.entries(m.arquivos)) {
    if (!/^[0-9a-f]{64}$/.test(v) || k.startsWith('/') || k.split('/').includes('..')) throw new Error(`manifesto: linha inválida (${k})`);
  }
  return m;
}

/**
 * Os arquivos que o navegador consegue baixar (e conferir de fora). O servidor (`api/`) e os `.htaccess` o Apache
 * não entrega; esses só se conferem pela montagem (o mesmo código no público dá os mesmos bytes).
 */
export const doNavegador = (caminho: string): boolean => !caminho.startsWith('api/') && !caminho.split('/').some((p) => p === '.htaccess');

export interface Diferencas {
  /** Estão nos dois, com bytes diferentes. */
  diferentes: string[];
  /** Só no esperado (faltam no outro). */
  faltam: string[];
  /** Só no outro (sobram). */
  sobram: string[];
}

export function comparar(esperado: Record<string, string>, outro: Record<string, string>): Diferencas {
  const d: Diferencas = { diferentes: [], faltam: [], sobram: [] };
  for (const [k, v] of Object.entries(esperado)) {
    if (!(k in outro)) d.faltam.push(k);
    else if (outro[k] !== v) d.diferentes.push(k);
  }
  for (const k of Object.keys(outro)) if (!(k in esperado)) d.sobram.push(k);
  return d;
}

export const semDiferencas = (d: Diferencas): boolean => d.diferentes.length + d.faltam.length + d.sobram.length === 0;

export function mostrarDiferencas(d: Diferencas): string {
  const l: string[] = [];
  for (const k of d.diferentes) l.push(`  diferente: ${k}`);
  for (const k of d.faltam) l.push(`  falta:     ${k}`);
  for (const k of d.sobram) l.push(`  sobra:     ${k}`);
  return l.join('\n');
}

// rodado direto
if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  const pasta = process.argv[2];
  if (!pasta) {
    console.error('uso: node scripts/manifesto-site.ts <pasta> [--comparar <manifesto.json>]');
    process.exit(2);
  }
  const hashes = hashesDaPasta(pasta);
  const i = process.argv.indexOf('--comparar');
  if (i < 0) {
    console.log(JSON.stringify(hashes, null, 2));
  } else {
    const m = lerManifesto(readFileSync(process.argv[i + 1]!, 'utf8'));
    const d = comparar(m.arquivos, hashes);
    if (semDiferencas(d)) console.log(`Iguais: ${Object.keys(hashes).length} arquivos.`);
    else {
      console.log(`Diferem:\n${mostrarDiferencas(d)}`);
      process.exit(1);
    }
  }
}
