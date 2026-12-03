// SPDX-License-Identifier: MPL-2.0
/**
 * CONFERIR O SITE (XP, docs/ARQUITETURA.md §13.6): o ekfrase.com entrega o código que está no repositório público?
 *
 *   npm run conferir-site                         → baixa o manifesto assinado e cada arquivo do site, refaz os hashes
 *   npm run conferir-site -- --montagem publicacao   → também compara com o site montado aqui (`npm run publicar`)
 *   npm run conferir-site -- --site=https://…     → outro endereço (ex.: um portal próprio com o manifesto dele)
 *   npm run conferir-site -- --sem-livros         → pula os livros da Biblioteca (os arquivos grandes)
 *   npm run conferir-site -- --manifesto <arq> --montagem publicacao
 *                                                 → sem baixar nada: um manifesto guardado (com o `<arq>.minisig` ao
 *                                                   lado, ex. do ramo `publicacoes` do público) contra a montagem (o CI)
 *
 * Três passos: (1) a assinatura do `manifesto.json` com a chave pública da Ekfrase (a mesma do lacre dos apps,
 * `packages/atualizacoes/src/chave.ts`); (2) o SHA-256 de cada arquivo que o navegador recebe, contra o manifesto;
 * (3) com `--montagem`, o manifesto contra o site montado do código (todos os arquivos, também os do servidor, que
 * não se baixam). Sai com erro se qualquer coisa não bater.
 */
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { CHAVE_EKFRASE, conferirAssinatura, hashesDeBytes, lerChavePublica } from '../packages/atualizacoes/src/index.ts';
import { comparar, doNavegador, hashesDaPasta, lerManifesto, mostrarDiferencas, semDiferencas, type Diferencas, type ManifestoSite } from './manifesto-site.ts';

export const SITE = 'https://ekfrase.com';

/** O comentário de confiança da assinatura (vai dentro da parte assinada). */
export const comentarioDoManifesto = (m: Pick<ManifestoSite, 'site' | 'fonte' | 'data'>): string => `${m.site} manifesto ${m.fonte} ${m.data}`;

/** Os livros da Biblioteca (os arquivos grandes; `--sem-livros` pula). */
export const ehLivro = (caminho: string): boolean => caminho.startsWith('biblioteca/acervo/') && !caminho.endsWith('.json');

export interface Relatorio {
  assinatura: 'ok' | 'falhou';
  manifesto?: ManifestoSite;
  /** Os arquivos baixados e conferidos. */
  conferidos: number;
  /** Os do servidor (`api/`, `.htaccess`): não se baixam, só a montagem confere. */
  doServidor: number;
  /** Baixados com bytes diferentes do manifesto. */
  diferentes: string[];
  /** Não deu para baixar (com o código HTTP). */
  falharam: string[];
  /** Com `montagem`: o manifesto contra o site montado do código. */
  montagem?: Diferencas;
}

export const relatorioOk = (r: Relatorio): boolean =>
  r.assinatura === 'ok' && r.diferentes.length === 0 && r.falharam.length === 0 && (r.montagem === undefined || semDiferencas(r.montagem));

export interface Opcoes {
  site?: string;
  /** A chave pública (texto do `.pub`); padrão, a da Ekfrase. */
  chave?: string;
  /** A pasta do site montado do código, para comparar. */
  montagem?: string | undefined;
  semLivros?: boolean;
  /** Um manifesto guardado (e o `.minisig` ao lado), em vez de baixar do site; nada se baixa. */
  manifesto?: string | undefined;
  aoConferir?: (feitos: number, total: number) => void;
}

const urlDe = (site: string, caminho: string) => `${site.replace(/\/+$/, '')}/${caminho.split('/').map(encodeURIComponent).join('/')}`;

async function baixar(url: string): Promise<Uint8Array> {
  const r = await fetch(url, { cache: 'no-store', redirect: 'error' });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return new Uint8Array(await r.arrayBuffer());
}

export async function conferirSite(o: Opcoes = {}): Promise<Relatorio> {
  const site = o.site ?? SITE;
  const r: Relatorio = { assinatura: 'falhou', conferidos: 0, doServidor: 0, diferentes: [], falharam: [] };
  const bytes = o.manifesto ? new Uint8Array(readFileSync(o.manifesto)) : await baixar(urlDe(site, 'manifesto.json'));
  const assinatura = o.manifesto ? readFileSync(`${o.manifesto}.minisig`, 'utf8') : new TextDecoder().decode(await baixar(urlDe(site, 'manifesto.json.minisig')));
  const c = conferirAssinatura(lerChavePublica(o.chave ?? CHAVE_EKFRASE), assinatura, hashesDeBytes(bytes).blake2b);
  if (!c.ok) return r;
  const m = lerManifesto(new TextDecoder().decode(bytes));
  // o comentário (assinado) amarra a data e a fonte do manifesto: não dá para trocar um manifesto velho de lugar
  if (c.comentario !== comentarioDoManifesto(m)) return r;
  r.assinatura = 'ok';
  r.manifesto = m;

  const fila = Object.keys(m.arquivos).filter((k) => {
    if (o.manifesto) return false; // só a montagem
    if (!doNavegador(k)) {
      r.doServidor++;
      return false;
    }
    return !(o.semLivros && ehLivro(k));
  });
  let feitos = 0;
  const total = fila.length;
  const trabalhar = async () => {
    for (let k = fila.shift(); k !== undefined; k = fila.shift()) {
      try {
        const h = createHash('sha256').update(await baixar(urlDe(site, k))).digest('hex');
        if (h === m.arquivos[k]) r.conferidos++;
        else r.diferentes.push(k);
      } catch (e) {
        r.falharam.push(`${k} (${(e as Error).message})`);
      }
      o.aoConferir?.(++feitos, total);
    }
  };
  await Promise.all(Array.from({ length: 8 }, trabalhar));
  r.diferentes.sort();
  r.falharam.sort();
  if (o.montagem) r.montagem = comparar(m.arquivos, hashesDaPasta(o.montagem));
  return r;
}

async function principal(): Promise<void> {
  const args = process.argv.slice(2);
  const valor = (n: string) => {
    const igual = args.find((a) => a.startsWith(`${n}=`));
    if (igual) return igual.slice(n.length + 1);
    const i = args.indexOf(n);
    return i >= 0 ? args[i + 1] : undefined;
  };
  const site = valor('--site') ?? SITE;
  const manifesto = valor('--manifesto');
  console.log(manifesto ? `Conferindo o manifesto ${manifesto} …` : `Conferindo ${site} …`);
  const r = await conferirSite({ site, manifesto, montagem: valor('--montagem'), semLivros: args.includes('--sem-livros') });
  if (r.assinatura !== 'ok') {
    console.log('FALHOU: a assinatura do manifesto.json não confere com a chave da Ekfrase.');
    process.exit(1);
  }
  const m = r.manifesto!;
  console.log(`Assinatura: confere (chave da Ekfrase). Publicado em ${m.data}, do código ${m.fonte}.`);
  if (!manifesto) console.log(`Arquivos do navegador: ${r.conferidos} conferidos; do servidor (só a montagem confere): ${r.doServidor}.`);
  for (const k of r.diferentes) console.log(`  DIFERENTE do manifesto: ${k}`);
  for (const k of r.falharam) console.log(`  não baixou: ${k}`);
  if (r.montagem) {
    if (semDiferencas(r.montagem)) console.log(`Montagem: o site montado do código dá os mesmos ${Object.keys(m.arquivos).length} arquivos.`);
    else console.log(`Montagem: o site montado do código é diferente do manifesto:\n${mostrarDiferencas(r.montagem)}`);
  } else {
    console.log(`Para conferir também o código: no commit do público com .ekfrase-fonte = ${m.fonte}, npm ci && npm run publicar && npm run conferir-site -- --montagem publicacao`);
  }
  if (!relatorioOk(r)) {
    console.log('FALHOU.');
    process.exit(1);
  }
  console.log('Tudo confere.');
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) await principal();
