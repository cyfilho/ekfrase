// SPDX-License-Identifier: MPL-2.0
/**
 * CONFERIR O SITE (XP, docs/ARQUITETURA.md §13.6): o ekfrase.com entrega o código que está no repositório público?
 *
 *   npm run conferir-site                         → baixa o manifesto assinado e cada arquivo do site, refaz os hashes
 *   npm run conferir-site -- --montagem publicacao   → também compara com o site montado aqui (`npm run publicar`)
 *   npm run conferir-site -- --site=https://…     → outro endereço (ex.: um portal próprio com o manifesto dele)
 *   npm run conferir-site -- --sem-livros         → pula os livros da Biblioteca (os arquivos grandes)
 *   npm run conferir-site -- --sem-registro       → não pergunta ao GitHub se esta é a publicação mais recente
 *   npm run conferir-site -- --manifesto <arq> --montagem publicacao
 *                                                 → sem baixar nada: um manifesto guardado (com o `<arq>.minisig` ao
 *                                                   lado, ex. do ramo `publicacoes` do público) contra a montagem (o CI)
 *
 * Os passos: (1) a assinatura do `manifesto.json` com a chave pública da Ekfrase (a mesma do lacre dos apps,
 * `packages/atualizacoes/src/chave.ts`); (2) o manifesto servido tem de ser o último do registro público (o ramo
 * `publicacoes` de cyfilho/ekfrase): uma publicação antiga, mesmo assinada, não passa; (3) o SHA-256 de cada arquivo
 * que o navegador recebe, contra o manifesto, baixado duas vezes: como um navegador comum e como esta ferramenta (se
 * o servidor entrega coisas diferentes conforme quem pede, acusa); (4) os cabeçalhos de segurança de cada resposta
 * (a CSP e os outros que o `.htaccess` põe) e as rotas limpas (`/conta`, `/writer/app/…`), que têm de dar o
 * `index.html` certo; o `.htaccess` vem dentro do manifesto assinado (19/12/2026); (5) com `--montagem`, o manifesto
 * contra o site montado do código (todos os arquivos, também os do servidor, que não se baixam). Sai com erro se
 * qualquer coisa não bater.
 *
 * O que nenhum passo pega (a página /conferir diz o mesmo): um servidor invadido que reconhece quem confere por
 * outro sinal (o endereço de IP, a hora) e só a esse entrega o original; os arquivos do servidor (`api/`), que nunca
 * chegam ao navegador; e uma página nova fora da lista e fora das rotas.
 */
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { CHAVE_EKFRASE, conferirAssinatura, hashesDeBytes, lerChavePublica } from '../packages/atualizacoes/src/index.ts';
import { comparar, doNavegador, hashesDaPasta, lerManifesto, mostrarDiferencas, semDiferencas, type Diferencas, type ManifestoSite } from './manifesto-site.ts';

export const SITE = 'https://ekfrase.com';
/** O repositório com o registro das publicações (ramo `publicacoes`). */
export const REGISTRO = 'cyfilho/ekfrase';
/** Quanto tempo uma publicação nova pode ainda não aparecer de um lado (o site ou o registro) sem ser falha. */
export const MINUTOS_DE_PUBLICACAO = 15;

/** O comentário de confiança da assinatura (vai dentro da parte assinada). */
export const comentarioDoManifesto = (m: Pick<ManifestoSite, 'site' | 'fonte' | 'data'>): string => `${m.site} manifesto ${m.fonte} ${m.data}`;

/** O nome do manifesto no registro: `publicacoes/<nome>.json` (o mesmo do `publicar-local.ts`). */
export const nomeNoRegistro = (m: Pick<ManifestoSite, 'fonte' | 'data'>): string => `${m.data.slice(0, 10)}-${m.fonte.slice(0, 7)}`;

/** Os livros da Biblioteca (os arquivos grandes; `--sem-livros` pula). */
export const ehLivro = (caminho: string): boolean => caminho.startsWith('biblioteca/acervo/') && !caminho.endsWith('.json');

// ---------------------------------------------------------------------------------------------------------------
// O que o .htaccess manda: os cabeçalhos de segurança e as rotas limpas

export interface RegraDeCabecalhos {
  /** Vale para os caminhos que começam assim ("/" = todos). A última que vale ganha. */
  prefixo: string;
  /** Nome em minúsculas → valor exato. */
  valores: Record<string, string>;
}

export interface RegrasDoSite {
  cabecalhos: RegraDeCabecalhos[];
  /** Rota limpa (com "/") → o arquivo que ela tem de entregar. */
  rotas: Record<string, string>;
}

/**
 * Lê do `.htaccess` da raiz os cabeçalhos que o Apache põe em toda resposta (`Header always set`, os de segurança) e
 * as rotas limpas que caem num `index.html`. Estrito de propósito: uma forma nova de `Header` ou de `<If>` faz
 * falhar aqui (e no `publicar-local`, antes de assinar), para o conferir nunca deixar de olhar um cabeçalho em
 * silêncio. Os `Header set` (sem `always`) são o Cache-Control, que depende do tipo de arquivo, e ficam de fora.
 */
export function regrasDoHtaccess(texto: string): RegrasDoSite {
  const geral: Record<string, string> = {};
  const porPrefixo = new Map<string, Record<string, string>>();
  const rotas: Record<string, string> = { '/': 'index.html' };
  const pilha: { tipo: string; prefixo?: string }[] = [];
  for (const [i, cru] of texto.split(/\r?\n/).entries()) {
    const l = cru.trim();
    if (!l || l.startsWith('#')) continue;
    const erro = (o: string) => new Error(`.htaccess, linha ${i + 1}: ${o} (${l})`);
    const abre = /^<(\w+)\s*(.*)>$/.exec(l);
    if (abre && !l.startsWith('</')) {
      const [, tipo, arg] = abre as unknown as [string, string, string];
      if (tipo === 'If') {
        const m = /^"%\{REQUEST_URI\} =~ m#\^(\/[^#]*)#"$/.exec(arg);
        if (!m) throw erro('condição que o conferir não entende');
        pilha.push({ tipo, prefixo: m[1]! });
      } else if (tipo === 'IfModule' || tipo === 'FilesMatch') pilha.push({ tipo });
      else throw erro('bloco que o conferir não entende');
      continue;
    }
    if (l.startsWith('</')) {
      if (!pilha.pop()) throw erro('bloco fechado sem abrir');
      continue;
    }
    if (/^Header\s/i.test(l)) {
      const h = /^Header\s+always\s+set\s+([A-Za-z-]+)\s+"([^"]*)"$/.exec(l);
      if (!h) {
        if (/^Header\s+set\s+Cache-Control\s+"[^"]*"$/.test(l)) continue;
        throw erro('cabeçalho que o conferir não entende');
      }
      const nome = h[1]!.toLowerCase();
      const topo = pilha.at(-1);
      if (!topo || (topo.tipo === 'IfModule' && pilha.length === 1)) geral[nome] = h[2]!;
      else if (topo.tipo === 'If' && pilha.every((b, j) => (j === pilha.length - 1 ? true : b.tipo === 'IfModule'))) {
        const v = porPrefixo.get(topo.prefixo!) ?? {};
        v[nome] = h[2]!;
        porPrefixo.set(topo.prefixo!, v);
      } else throw erro('cabeçalho de segurança num lugar que o conferir não entende');
      continue;
    }
    // as rotas limpas: ^(conta|sobre|…)(/.*)?$ /index.html  e  ^writer/ /writer/index.html
    const grupo = /^RewriteRule \^\(([a-z|-]+)\)\(\/\.\*\)\?\$ \/(\S+) \[L\]$/.exec(l);
    if (grupo) {
      for (const p of grupo[1]!.split('|')) rotas[`/${p}`] = grupo[2]!;
      continue;
    }
    const app = /^RewriteRule \^([a-z-]+)\/ \/(\S+) \[L\]$/.exec(l);
    if (app) {
      rotas[`/${app[1]}/`] = app[2]!;
      rotas[`/${app[1]}/app/conferir`] = app[2]!;
    }
  }
  if (pilha.length) throw new Error('.htaccess: bloco aberto sem fechar');
  return { cabecalhos: [{ prefixo: '/', valores: geral }, ...[...porPrefixo].map(([prefixo, valores]) => ({ prefixo, valores }))], rotas };
}

/** Os cabeçalhos que a resposta de um caminho ("/…") tem de trazer. */
export function cabecalhosEsperados(regras: RegrasDoSite, caminho: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const r of regras.cabecalhos) if (caminho.startsWith(r.prefixo)) Object.assign(out, r.valores);
  return out;
}

// ---------------------------------------------------------------------------------------------------------------
// O registro público das publicações

export interface Registro {
  /** A publicação mais recente: os bytes do manifesto e quando entrou no registro (ISO 8601). */
  ultima(): Promise<{ bytes: Uint8Array; quando: string }>;
  /** O manifesto registrado com este nome (`2026-12-19-d82fa9a`), ou `undefined` se não há. */
  buscar(nome: string): Promise<Uint8Array | undefined>;
}

/** O registro no GitHub (o ramo `publicacoes`). `GITHUB_TOKEN`, se houver, evita o limite de pedidos sem conta. */
export function registroDoGitHub(repo = REGISTRO, token = process.env['GITHUB_TOKEN']): Registro {
  const cabecalhos = { accept: 'application/vnd.github+json', 'user-agent': 'ekfrase-conferir-site', ...(token ? { authorization: `Bearer ${token}` } : {}) };
  let commit = 'publicacoes';
  const bruto = async (ref: string, caminho: string): Promise<Uint8Array | undefined> => {
    const r = await fetch(`https://raw.githubusercontent.com/${repo}/${ref}/${caminho}`, { cache: 'no-store' });
    if (r.status === 404) return undefined;
    if (!r.ok) throw new Error(`GitHub: HTTP ${r.status}`);
    return new Uint8Array(await r.arrayBuffer());
  };
  return {
    async ultima() {
      const r = await fetch(`https://api.github.com/repos/${repo}/commits/publicacoes`, { headers: cabecalhos, cache: 'no-store' });
      if (!r.ok) throw new Error(`GitHub: HTTP ${r.status}`);
      const c = (await r.json()) as { sha: string; commit: { committer: { date: string } }; files?: { filename: string }[] };
      const arq = c.files?.find((f) => /^publicacoes\/[^/]+\.json$/.test(f.filename));
      if (!arq) throw new Error('o último commit do registro não traz um manifesto');
      commit = c.sha;
      const bytes = await bruto(c.sha, arq.filename);
      if (!bytes) throw new Error(`o registro não tem ${arq.filename}`);
      return { bytes, quando: c.commit.committer.date };
    },
    buscar: (nome) => bruto(commit, `publicacoes/${nome}.json`),
  };
}

export interface SituacaoDoRegistro {
  /**
   * `ultima`: o site serve a publicação mais recente. `publicando`: uma publicação de menos de 15 minutos ainda não
   * chegou a um dos lados (aviso, não falha). `antiga`: o site serve uma publicação que o registro já passou.
   * `fora`: o manifesto servido não está no registro. `erro`: não deu para ler o registro. `nao-conferido`: pulado.
   */
  situacao: 'ultima' | 'publicando' | 'antiga' | 'fora' | 'erro' | 'nao-conferido';
  detalhe?: string;
}

const iguais = (a: Uint8Array, b: Uint8Array) => a.length === b.length && a.every((x, i) => x === b[i]);

async function situacaoNoRegistro(registro: Registro, bytes: Uint8Array, m: ManifestoSite, agora: number): Promise<SituacaoDoRegistro> {
  try {
    const ult = await registro.ultima();
    if (iguais(ult.bytes, bytes)) return { situacao: 'ultima' };
    const mu = lerManifesto(new TextDecoder().decode(ult.bytes));
    const recente = (iso: string) => agora - Date.parse(iso) < MINUTOS_DE_PUBLICACAO * 60_000;
    const registrado = await registro.buscar(nomeNoRegistro(m));
    if (registrado && iguais(registrado, bytes)) {
      if (recente(ult.quando)) return { situacao: 'publicando', detalhe: `o site ainda não pegou a publicação de ${mu.data}` };
      return { situacao: 'antiga', detalhe: `o registro já tem a publicação de ${mu.data}` };
    }
    if (Date.parse(m.data) > Date.parse(mu.data) && recente(m.data)) return { situacao: 'publicando', detalhe: 'a publicação ainda não entrou no registro' };
    return { situacao: 'fora', detalhe: `a mais recente do registro é a de ${mu.data}` };
  } catch (e) {
    return { situacao: 'erro', detalhe: (e as Error).message };
  }
}

// ---------------------------------------------------------------------------------------------------------------
// Baixar: como um navegador comum e como esta ferramenta

const NAVEGADOR = {
  'user-agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  'accept-language': 'pt-BR,pt;q=0.9,en-US;q=0.8,en;q=0.7',
  'accept-encoding': 'gzip, deflate, br',
};

/** Os cabeçalhos que um Chrome mandaria por este arquivo (a página, ou um script/estilo/imagem pedido por ela). */
export function cabecalhosDeNavegador(site: string, caminho: string): Record<string, string> {
  const pagina = caminho === '' || caminho.endsWith('/') || caminho.endsWith('.html') || !/\.[a-z0-9]+$/i.test(caminho);
  if (pagina) {
    return {
      ...NAVEGADOR,
      accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8',
      'sec-fetch-dest': 'document',
      'sec-fetch-mode': 'navigate',
      'sec-fetch-site': 'none',
      'sec-fetch-user': '?1',
      'upgrade-insecure-requests': '1',
    };
  }
  const ext = caminho.slice(caminho.lastIndexOf('.') + 1).toLowerCase();
  const destino = ext === 'js' ? 'script' : ext === 'css' ? 'style' : /^(png|webp|jpe?g|gif|svg|ico|avif)$/.test(ext) ? 'image' : /^woff2?$/.test(ext) ? 'font' : 'empty';
  return {
    ...NAVEGADOR,
    accept: destino === 'image' ? 'image/avif,image/webp,image/apng,image/svg+xml,image/*,*/*;q=0.8' : destino === 'style' ? 'text/css,*/*;q=0.1' : '*/*',
    referer: `${site.replace(/\/+$/, '')}/`,
    'sec-fetch-dest': destino,
    'sec-fetch-mode': destino === 'font' || destino === 'empty' ? 'cors' : 'no-cors',
    'sec-fetch-site': 'same-origin',
  };
}

const FERRAMENTA = { 'user-agent': 'ekfrase-conferir-site' };

const urlDe = (site: string, caminho: string) => `${site.replace(/\/+$/, '')}/${caminho.split('/').map(encodeURIComponent).join('/')}`;

/**
 * As esperas antes de tentar de novo quando a REDE falha (a conexão não abre, cai ou demora): de vez em quando a
 * Hostinger não responde a um computador do GitHub, e o CI caía na primeira conexão (18 e 19/12/2026). Só a rede se
 * tenta de novo: um arquivo que chega diferente, um HTTP de erro ou um redirecionamento falham na hora.
 */
export const ESPERAS_DE_REDE = [5_000, 20_000, 60_000];

/** O código do erro de rede por trás de um `fetch failed` (ETIMEDOUT, ECONNRESET…), ou `undefined` se não é de rede. */
export function erroDeRede(e: unknown): string | undefined {
  const causa = (e as { cause?: unknown }).cause as { code?: unknown; errors?: { code?: unknown }[] } | undefined;
  const codigo = causa?.code ?? causa?.errors?.find((x) => typeof x.code === 'string')?.code;
  return typeof codigo === 'string' && /^(E[A-Z]+|UND_ERR_[A-Z_]+)$/.test(codigo) ? codigo : undefined;
}

async function baixar(url: string, cabecalhos: Record<string, string> = FERRAMENTA, esperas = ESPERAS_DE_REDE): Promise<{ bytes: Uint8Array; cabecalhos: Headers }> {
  for (let i = 0; ; i++) {
    let r: Response;
    let bytes: Uint8Array;
    try {
      r = await fetch(url, { cache: 'no-store', redirect: 'error', headers: cabecalhos });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      bytes = new Uint8Array(await r.arrayBuffer());
    } catch (e) {
      const rede = erroDeRede(e);
      if (!rede) throw e;
      if (i >= esperas.length) throw new Error(`rede: ${rede}`);
      await new Promise((ok) => setTimeout(ok, esperas[i]));
      continue;
    }
    return { bytes, cabecalhos: r.headers };
  }
}

const sha256 = (b: Uint8Array) => createHash('sha256').update(b).digest('hex');

// ---------------------------------------------------------------------------------------------------------------

export interface Relatorio {
  assinatura: 'ok' | 'falhou';
  manifesto?: ManifestoSite;
  /** O manifesto servido contra o registro público. */
  registro: SituacaoDoRegistro;
  /**
   * O `.htaccess` dentro do manifesto: `ok`; `sem` (publicação de antes de 19/12/2026: cabeçalhos e rotas não se
   * conferem); `nao-bate` (o texto não tem o SHA-256 da lista); `nao-entendi` (uma regra nova que o conferir não lê).
   */
  regras: 'ok' | 'sem' | 'nao-bate' | 'nao-entendi';
  regrasErro?: string;
  /** Os arquivos baixados e conferidos. */
  conferidos: number;
  /** Os do servidor (`api/`, `.htaccess`): não se baixam, só a montagem confere. */
  doServidor: number;
  /** Baixados com bytes diferentes do manifesto. */
  diferentes: string[];
  /** Os que vieram com bytes diferentes para o navegador e para esta ferramenta. */
  dependeDeQuem: string[];
  /** Os cabeçalhos de segurança que faltaram ou vieram diferentes ("caminho: nome"). */
  cabecalhos: string[];
  /** As rotas limpas conferidas, e as que não deram o `index.html` certo. */
  rotas: { conferidas: number; diferentes: string[] };
  /** Não deu para baixar (com o código HTTP). */
  falharam: string[];
  /** Com `montagem`: o manifesto contra o site montado do código. */
  montagem?: Diferencas;
}

export const relatorioOk = (r: Relatorio): boolean =>
  r.assinatura === 'ok' &&
  (r.registro.situacao === 'ultima' || r.registro.situacao === 'publicando' || r.registro.situacao === 'nao-conferido') &&
  (r.regras === 'ok' || r.regras === 'sem') &&
  r.diferentes.length + r.dependeDeQuem.length + r.cabecalhos.length + r.rotas.diferentes.length + r.falharam.length === 0 &&
  (r.montagem === undefined || semDiferencas(r.montagem));

export interface Opcoes {
  site?: string;
  /** A chave pública (texto do `.pub`); padrão, a da Ekfrase. */
  chave?: string;
  /** A pasta do site montado do código, para comparar. */
  montagem?: string | undefined;
  semLivros?: boolean;
  /** Um manifesto guardado (e o `.minisig` ao lado), em vez de baixar do site; nada se baixa. */
  manifesto?: string | undefined;
  /** O registro das publicações; `false` pula. Padrão: o do GitHub, só para o ekfrase.com. */
  registro?: Registro | false;
  /** O relógio (testes). */
  agora?: () => number;
  aoConferir?: (feitos: number, total: number) => void;
}

export async function conferirSite(o: Opcoes = {}): Promise<Relatorio> {
  const site = o.site ?? SITE;
  const r: Relatorio = {
    assinatura: 'falhou',
    registro: { situacao: 'nao-conferido' },
    regras: 'sem',
    conferidos: 0,
    doServidor: 0,
    diferentes: [],
    dependeDeQuem: [],
    cabecalhos: [],
    rotas: { conferidas: 0, diferentes: [] },
    falharam: [],
  };
  const bytes = o.manifesto ? new Uint8Array(readFileSync(o.manifesto)) : (await baixar(urlDe(site, 'manifesto.json'))).bytes;
  const assinatura = o.manifesto ? readFileSync(`${o.manifesto}.minisig`, 'utf8') : new TextDecoder().decode((await baixar(urlDe(site, 'manifesto.json.minisig'))).bytes);
  const c = conferirAssinatura(lerChavePublica(o.chave ?? CHAVE_EKFRASE), assinatura, hashesDeBytes(bytes).blake2b);
  if (!c.ok) return r;
  const m = lerManifesto(new TextDecoder().decode(bytes));
  // o comentário (assinado) amarra a data e a fonte do manifesto: não dá para trocar um manifesto velho de lugar
  if (c.comentario !== comentarioDoManifesto(m)) return r;
  r.assinatura = 'ok';
  r.manifesto = m;

  // o .htaccess que veio no manifesto: tem de ser o da lista, e o conferir tem de entender cada regra dele
  let regras: RegrasDoSite | undefined;
  if (m.htaccess !== undefined) {
    if (sha256(new TextEncoder().encode(m.htaccess)) !== m.arquivos['.htaccess']) r.regras = 'nao-bate';
    else {
      try {
        regras = regrasDoHtaccess(m.htaccess);
        r.regras = 'ok';
      } catch (e) {
        r.regras = 'nao-entendi';
        r.regrasErro = (e as Error).message;
      }
    }
  }

  if (!o.manifesto) {
    const registro = o.registro ?? (site.replace(/\/+$/, '') === SITE ? registroDoGitHub() : false);
    if (registro) r.registro = await situacaoNoRegistro(registro, bytes, m, (o.agora ?? Date.now)());
  }

  const confereCabecalhos = (caminho: string, h: Headers) => {
    if (!regras) return;
    for (const [nome, valor] of Object.entries(cabecalhosEsperados(regras, caminho))) {
      const veio = h.get(nome);
      if (veio !== valor) r.cabecalhos.push(`${caminho}: ${nome}${veio === null ? ' (faltou)' : ' (diferente)'}`);
    }
  };

  // as tarefas: cada arquivo do navegador e cada rota limpa
  type Tarefa = { caminho: string; arquivo: string; rota: boolean };
  const fila: Tarefa[] = [];
  if (!o.manifesto) {
    for (const k of Object.keys(m.arquivos)) {
      if (!doNavegador(k)) r.doServidor++;
      else if (!(o.semLivros && ehLivro(k))) fila.push({ caminho: k, arquivo: k, rota: false });
    }
    for (const [rota, arquivo] of Object.entries(regras?.rotas ?? {})) fila.push({ caminho: rota.slice(1), arquivo, rota: true });
  }
  let feitos = 0;
  const total = fila.length;
  const trabalhar = async () => {
    for (let t = fila.shift(); t !== undefined; t = fila.shift()) {
      try {
        const nav = await baixar(urlDe(site, t.caminho), cabecalhosDeNavegador(site, t.caminho));
        const h = sha256(nav.bytes);
        const certo = h === m.arquivos[t.arquivo];
        if (t.rota) (certo ? r.rotas.conferidas++ : r.rotas.diferentes.push(`/${t.caminho}`));
        else if (certo) r.conferidos++;
        else r.diferentes.push(t.caminho);
        confereCabecalhos(`/${t.caminho}`, nav.cabecalhos);
        // de novo, como esta ferramenta: o servidor que escolhe a quem mentir pelo jeito do pedido aparece aqui
        if (!ehLivro(t.arquivo) && sha256((await baixar(urlDe(site, t.caminho))).bytes) !== h) r.dependeDeQuem.push(`/${t.caminho}`);
      } catch (e) {
        r.falharam.push(`${t.rota ? '/' : ''}${t.caminho} (${(e as Error).message})`);
      }
      o.aoConferir?.(++feitos, total);
    }
  };
  await Promise.all(Array.from({ length: 8 }, trabalhar));
  for (const l of [r.diferentes, r.dependeDeQuem, r.cabecalhos, r.rotas.diferentes, r.falharam]) l.sort();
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
  const r = await conferirSite({
    site,
    manifesto,
    montagem: valor('--montagem'),
    semLivros: args.includes('--sem-livros'),
    ...(args.includes('--sem-registro') ? { registro: false as const } : {}),
  }).catch((e: unknown) => {
    // o manifesto não veio: sem ele não há o que conferir
    console.log(`FALHOU: não deu para baixar o manifesto.json do site (${(e as Error).message}).`);
    process.exit(1);
  });
  if (r.assinatura !== 'ok') {
    console.log('FALHOU: a assinatura do manifesto.json não confere com a chave da Ekfrase.');
    process.exit(1);
  }
  const m = r.manifesto!;
  console.log(`Assinatura: confere (chave da Ekfrase). Publicado em ${m.data}, do código ${m.fonte}.`);
  const reg = r.registro;
  const detalhe = reg.detalhe ? ` (${reg.detalhe})` : '';
  if (reg.situacao === 'ultima') console.log(`Registro: é a publicação mais recente de https://github.com/${REGISTRO}/tree/publicacoes/publicacoes.`);
  else if (reg.situacao === 'publicando') console.log(`Registro: AVISO, publicação em andamento${detalhe}. Rode de novo em alguns minutos.`);
  else if (reg.situacao === 'antiga') console.log(`Registro: FALHOU, o site serve uma publicação antiga${detalhe}.`);
  else if (reg.situacao === 'fora') console.log(`Registro: FALHOU, o manifesto do site não está no registro público${detalhe}.`);
  else if (reg.situacao === 'erro') console.log(`Registro: FALHOU, não deu para ler o registro${detalhe}.`);
  else if (!manifesto) console.log('Registro: não conferido.');
  if (r.regras === 'sem') console.log('Cabeçalhos e rotas: não conferidos (esta publicação é de antes de o .htaccess ir no manifesto).');
  else if (r.regras === 'nao-bate') console.log('FALHOU: o .htaccess dentro do manifesto não é o da lista de arquivos.');
  else if (r.regras === 'nao-entendi') console.log(`FALHOU: ${r.regrasErro}`);
  if (!manifesto) {
    console.log(`Arquivos do navegador: ${r.conferidos} conferidos (como navegador e como ferramenta); do servidor (só a montagem confere): ${r.doServidor}.`);
    if (r.regras === 'ok') console.log(`Rotas limpas: ${r.rotas.conferidas} conferidas. Cabeçalhos de segurança: conferidos em cada resposta.`);
  }
  for (const k of r.diferentes) console.log(`  DIFERENTE do manifesto: ${k}`);
  for (const k of r.rotas.diferentes) console.log(`  ROTA com outro conteúdo: ${k}`);
  for (const k of r.dependeDeQuem) console.log(`  MUDA conforme quem pede (navegador × ferramenta): ${k}`);
  for (const k of r.cabecalhos) console.log(`  CABEÇALHO: ${k}`);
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
