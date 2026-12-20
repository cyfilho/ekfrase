// SPDX-License-Identifier: MPL-2.0

/**
 * O PACOTE DO APP e o CATÁLOGO DOS APPS (ARQUITETURA §11.3, §11.4 e §11.8, etapa X12-1; especificação §10).
 * - O pacote é um `.ekfr` (`packages/arquivo`) com `app: 'motor'` e `tipo: 'app'`: o manifesto do app (`app.json`, o mesmo
 *   `ekfrase.app.json`), a lista dos arquivos da build web com o SHA-256 de cada um (`arquivos.json`) e os arquivos em
 *   `web/`. Quem instala confere tudo: nenhum arquivo a mais ou a menos, nenhum mexido, nenhum caminho que saia da pasta.
 * - O catálogo dos apps (`catalogo-apps.json` + `.minisig`, a chave da Ekfrase) diz a versão, a `apiVersion` e o SHA-256 de
 *   cada pacote. Fica separado do catálogo dos plugins (`catalogo.ts`), que não muda.
 * - Aqui não se abre o ZIP (o `packages/motor` não depende do `fflate`): quem lê o arquivo usa o `lerEkfr` do
 *   `@ekfrase/arquivo` e passa o envelope e as entradas ao `conferirPacoteApp`; quem monta usa o `entradasDoPacoteApp` e o
 *   `gravarEkfr`. Sem tela, sem Electron: serve ao Motor desktop, aos scripts e aos testes.
 */
import { sha256 } from '@noble/hashes/sha2.js';
import { bytesToHex } from '@noble/hashes/utils.js';
import { conferirLacre, type ChaveMinisign } from './catalogo.ts';
import { lerManifestoApp, type ManifestoApp } from './manifesto.ts';
import { apiAceita, ID_APP, VERSAO } from './nomes.ts';

/** O envelope do pacote (os campos do `ekfr.json` além de `ekfr`). */
export const APP_DO_PACOTE = 'motor';
export const TIPO_DO_PACOTE = 'app';
export const FORMATO_DO_PACOTE = '1.0.0';

/** Os tetos do pacote: quem lê passa os dois primeiros ao `lerEkfr` (antes de descompactar tudo). */
export const PACOTE_TETO_TOTAL = 256 * 1024 * 1024;
export const PACOTE_TETO_ARQUIVOS = 4096;
/**
 * Os tetos para o `lerEkfr` (que conta todas as entradas do ZIP: `mimetype`, `ekfr.json`, `app.json`, `arquivos.json`,
 * `preview.png` e os arquivos; e os bytes delas, com a folga das listas).
 */
export const PACOTE_TETOS_DO_ZIP = { total: PACOTE_TETO_TOTAL + 8 * 1024 * 1024, arquivos: PACOTE_TETO_ARQUIVOS + 5 } as const;
const CAMINHO_MAXIMO = 240;
const PROFUNDIDADE_MAXIMA = 16;

/** Um pedaço de caminho: letras, números e `._@~+-`; nunca vazio, nunca começando com ponto (nem `.`, `..` ou oculto). */
const PEDACO = /^[A-Za-z0-9_@~+-][A-Za-z0-9._@~+-]{0,99}$/;
/** Os nomes de aparelho do Windows (com ou sem extensão): gravar `CON` ou `nul.js` não cria arquivo nenhum lá. */
const RESERVADO_NO_WINDOWS = /^(con|prn|aux|nul|com[0-9]|lpt[0-9])(\.|$)/i;

/**
 * O caminho de um arquivo da build, como vai no `arquivos.json` e depois de `web/`: relativo, com `/`, sem `\`, sem pedaço
 * vazio, sem `.`/`..`, sem oculto, sem ponto no fim e sem nome de aparelho do Windows. O Motor grava cada um dentro da pasta
 * da versão; um caminho que passe nisto não sai dela. Dois caminhos que só mudam nas maiúsculas são recusados na lista (no
 * Windows e no macOS seriam o mesmo arquivo).
 */
export function caminhoLimpo(c: unknown): c is string {
  if (typeof c !== 'string' || c.length === 0 || c.length > CAMINHO_MAXIMO) return false;
  const pedacos = c.split('/');
  if (pedacos.length > PROFUNDIDADE_MAXIMA) return false;
  return pedacos.every((p) => PEDACO.test(p) && !p.endsWith('.') && !RESERVADO_NO_WINDOWS.test(p));
}

/** Os campos do envelope do pacote de um app (para o `gravarEkfr`). */
export function envelopeDoPacote(m: ManifestoApp): { app: string; tipo: string; formato: string; gravadoPor: string; titulo: string } {
  return { app: APP_DO_PACOTE, tipo: TIPO_DO_PACOTE, formato: FORMATO_DO_PACOTE, gravadoPor: `motor-pacote@${m.versao}`, titulo: `${m.id}@${m.versao}` };
}

export type RecusaDoPacote =
  /** o envelope não é de um pacote de app (outro `app`, outro `tipo`) */
  | 'nao-e-pacote'
  /** o formato do pacote é de uma versão maior mais nova que este Motor */
  | 'formato-novo'
  /** falta `app.json` ou ele não é um manifesto de app válido */
  | 'manifesto'
  /** a `apiVersion` do app não é a que este Motor atende (a atual ou a anterior) */
  | 'api'
  /** falta `arquivos.json` ou ele está estragado (caminho sujo, SHA-256 malformado, repetido) */
  | 'lista'
  /** a build não tem `index.html` na raiz */
  | 'sem-index'
  /** entrada fora de `app.json`, `arquivos.json`, `preview.png` e `web/` */
  | 'entrada-estranha'
  | 'arquivo-faltando'
  | 'arquivo-a-mais'
  | 'arquivo-mexido'
  /** mais arquivos ou mais bytes que os tetos */
  | 'grande';

export type ConferenciaDoPacote =
  | { readonly ok: true; readonly manifesto: ManifestoApp; readonly arquivos: ReadonlyMap<string, Uint8Array>; readonly sha256: Readonly<Record<string, string>> }
  | { readonly ok: false; readonly motivo: RecusaDoPacote; readonly onde?: string };

const utf8 = new TextEncoder();
const lerUtf8 = (b: Uint8Array): string => new TextDecoder('utf-8', { fatal: true }).decode(b);
const hex = (b: Uint8Array): string => bytesToHex(sha256(b));
const SHA = /^[0-9a-f]{64}$/;
/** Objeto sem protótipo: um caminho chamado `__proto__` ou `constructor` é só mais um nome. */
const semProto = <T>(): Record<string, T> => Object.create(null) as Record<string, T>;

/** JSON em ordem de chaves e com uma linha no fim: o mesmo pacote dá os mesmos bytes. */
function jsonEstavel(x: unknown): Uint8Array {
  const ordenar = (v: unknown): unknown => {
    if (Array.isArray(v)) return v.map(ordenar);
    if (v && typeof v === 'object') {
      const o: Record<string, unknown> = Object.create(null) as Record<string, unknown>;
      for (const k of Object.keys(v as Record<string, unknown>).sort()) o[k] = ordenar((v as Record<string, unknown>)[k]);
      return o;
    }
    return v;
  };
  return utf8.encode(`${JSON.stringify(ordenar(x), null, 2)}\n`);
}

/**
 * As entradas do pacote de um app (para o `gravarEkfr(envelopeDoPacote(m), entradas)`): o manifesto conferido, a lista dos
 * arquivos com o SHA-256 e cada arquivo em `web/`. Lança se o manifesto, um caminho ou os tetos não servem: o pacote que
 * sai daqui é sempre um que o `conferirPacoteApp` aceita.
 */
export function entradasDoPacoteApp(manifesto: unknown, web: Readonly<Record<string, Uint8Array>>): Record<string, Uint8Array> {
  const m = lerManifestoApp(manifesto);
  if (!m.ok) throw new Error(`manifesto do app recusado: ${m.erro} em ${m.onde}`);
  const caminhos = Object.keys(web).sort();
  if (caminhos.length > PACOTE_TETO_ARQUIVOS) throw new Error('arquivos demais para um pacote');
  if (!caminhos.includes('index.html')) throw new Error('a build não tem index.html na raiz');
  let total = 0;
  const lista = semProto<string>();
  const entradas = semProto<Uint8Array>();
  const semCaixa = new Set<string>();
  for (const c of caminhos) {
    if (!caminhoLimpo(c)) throw new Error(`caminho que não cabe num pacote: ${c}`);
    if (semCaixa.has(c.toLowerCase())) throw new Error(`dois caminhos que só mudam nas maiúsculas: ${c}`);
    semCaixa.add(c.toLowerCase());
    const b = web[c] as Uint8Array;
    total += b.length;
    lista[c] = hex(b);
  }
  if (total > PACOTE_TETO_TOTAL) throw new Error('bytes demais para um pacote');
  entradas['app.json'] = jsonEstavel(m.valor);
  entradas['arquivos.json'] = jsonEstavel({ v: 1, arquivos: lista });
  for (const c of caminhos) entradas[`web/${c}`] = web[c] as Uint8Array;
  return entradas;
}

function lerJson(b: Uint8Array | undefined): unknown {
  if (!b) return undefined;
  try {
    return JSON.parse(lerUtf8(b));
  } catch {
    return undefined;
  }
}

function lerLista(x: unknown): Record<string, string> | null {
  if (!x || typeof x !== 'object' || Array.isArray(x)) return null;
  const o = x as Record<string, unknown>;
  if (Object.keys(o).sort().join() !== 'arquivos,v' || o['v'] !== 1) return null;
  const a = o['arquivos'];
  if (!a || typeof a !== 'object' || Array.isArray(a)) return null;
  const lista = semProto<string>();
  const entradas = Object.entries(a as Record<string, unknown>);
  if (entradas.length === 0 || entradas.length > PACOTE_TETO_ARQUIVOS) return null;
  const semCaixa = new Set<string>();
  for (const [c, h] of entradas) {
    if (!caminhoLimpo(c) || typeof h !== 'string' || !SHA.test(h)) return null;
    if (semCaixa.has(c.toLowerCase())) return null;
    semCaixa.add(c.toLowerCase());
    lista[c] = h;
  }
  return lista;
}

/**
 * Confere um pacote de app já aberto (o envelope e as entradas do `lerEkfr`). Só com `ok: true` o Motor grava alguma coisa
 * no disco, e grava só os arquivos de `arquivos` (cada caminho já limpo), nada mais. Nunca lança.
 */
export function conferirPacoteApp(envelope: unknown, entradas: Readonly<Record<string, Uint8Array>>): ConferenciaDoPacote {
  try {
    const e = envelope as Record<string, unknown> | null;
    if (!e || typeof e !== 'object' || e['app'] !== APP_DO_PACOTE || e['tipo'] !== TIPO_DO_PACOTE) return { ok: false, motivo: 'nao-e-pacote' };
    const formato = typeof e['formato'] === 'string' ? /^(\d+)\.\d+\.\d+$/.exec(e['formato']) : null;
    if (!formato) return { ok: false, motivo: 'nao-e-pacote' };
    if (Number(formato[1]) > 1) return { ok: false, motivo: 'formato-novo' };
    const nomes = Object.keys(entradas);
    if (nomes.length > PACOTE_TETO_ARQUIVOS + 3) return { ok: false, motivo: 'grande' };
    const m = lerManifestoApp(lerJson(entradas['app.json']));
    if (!m.ok) return { ok: false, motivo: 'manifesto', onde: m.onde };
    if (!apiAceita(m.valor.apiVersion)) return { ok: false, motivo: 'api' };
    const lista = lerLista(lerJson(entradas['arquivos.json']));
    if (!lista) return { ok: false, motivo: 'lista' };
    if (!Object.hasOwn(lista, 'index.html')) return { ok: false, motivo: 'sem-index' };
    const arquivos = new Map<string, Uint8Array>();
    let total = 0;
    for (const n of nomes) {
      if (n === 'app.json' || n === 'arquivos.json' || n === 'preview.png') continue;
      if (!n.startsWith('web/')) return { ok: false, motivo: 'entrada-estranha', onde: n };
      const c = n.slice(4);
      if (!Object.hasOwn(lista, c)) return { ok: false, motivo: 'arquivo-a-mais', onde: c };
      const b = entradas[n] as Uint8Array;
      total += b.length;
      if (total > PACOTE_TETO_TOTAL) return { ok: false, motivo: 'grande' };
      if (hex(b) !== lista[c]) return { ok: false, motivo: 'arquivo-mexido', onde: c };
      arquivos.set(c, b);
    }
    for (const c of Object.keys(lista)) if (!arquivos.has(c)) return { ok: false, motivo: 'arquivo-faltando', onde: c };
    return { ok: true, manifesto: m.valor, arquivos, sha256: lista };
  } catch {
    return { ok: false, motivo: 'nao-e-pacote' };
  }
}

// ---------- o catálogo dos apps ----------

export interface AppDoCatalogo {
  readonly id: string;
  readonly versao: string;
  readonly apiVersion: number;
  /** O SHA-256 (hex) do arquivo `.ekfr` do pacote inteiro. */
  readonly sha256: string;
  /** O tamanho do pacote em bytes (para a tela dizer quanto vai baixar e o download parar no teto). */
  readonly tamanho: number;
}

export interface CatalogoDosApps {
  readonly v: 1;
  /** `AAAA-MM-DD`: um catálogo mais velho que o guardado não substitui o novo. */
  readonly emitido: string;
  readonly apps: readonly AppDoCatalogo[];
}

export type ConferenciaDoCatalogoDosApps =
  | { readonly ok: true; readonly catalogo: CatalogoDosApps }
  | { readonly ok: false; readonly motivo: 'formato' | 'antiga' | 'outra-chave' | 'assinatura' | 'conteudo' | 'mais-velho' };

const TETO_DO_CATALOGO = 1024 * 1024;

function lerCatalogoDosApps(x: unknown): CatalogoDosApps | null {
  if (!x || typeof x !== 'object' || Array.isArray(x)) return null;
  const o = x as Record<string, unknown>;
  if (Object.keys(o).sort().join() !== 'apps,emitido,v' || o['v'] !== 1) return null;
  if (typeof o['emitido'] !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(o['emitido']) || !Array.isArray(o['apps'])) return null;
  const vistos = new Set<string>();
  const apps: AppDoCatalogo[] = [];
  for (const p of o['apps'] as unknown[]) {
    if (!p || typeof p !== 'object' || Array.isArray(p)) return null;
    const i = p as Record<string, unknown>;
    if (Object.keys(i).sort().join() !== 'apiVersion,id,sha256,tamanho,versao') return null;
    const ok =
      typeof i['id'] === 'string' &&
      ID_APP.test(i['id']) &&
      typeof i['versao'] === 'string' &&
      VERSAO.test(i['versao']) &&
      Number.isInteger(i['apiVersion']) &&
      (i['apiVersion'] as number) >= 1 &&
      (i['apiVersion'] as number) <= 1000 &&
      typeof i['sha256'] === 'string' &&
      SHA.test(i['sha256']) &&
      Number.isInteger(i['tamanho']) &&
      (i['tamanho'] as number) > 0 &&
      (i['tamanho'] as number) <= PACOTE_TETO_TOTAL;
    if (!ok) return null;
    const chave = `${i['id']}@${i['versao']}`;
    if (vistos.has(chave)) return null;
    vistos.add(chave);
    apps.push({ id: i['id'] as string, versao: i['versao'] as string, apiVersion: i['apiVersion'] as number, sha256: i['sha256'] as string, tamanho: i['tamanho'] as number });
  }
  return { v: 1, emitido: o['emitido'], apps };
}

/**
 * Confere o catálogo dos apps: primeiro o lacre (a chave da Ekfrase), depois o conteúdo, estrito. `jaTenho` = a data do
 * catálogo guardado; um mais velho é recusado (ninguém volta o catálogo para antes de uma versão retirada).
 */
export function conferirCatalogoDosApps(bytes: Uint8Array, minisig: string, chave: ChaveMinisign, jaTenho?: string): ConferenciaDoCatalogoDosApps {
  if (bytes.length > TETO_DO_CATALOGO) return { ok: false, motivo: 'conteudo' };
  const lacre = conferirLacre(chave, minisig, bytes);
  if (!lacre.ok) return { ok: false, motivo: lacre.motivo };
  let x: unknown;
  try {
    x = JSON.parse(lerUtf8(bytes));
  } catch {
    return { ok: false, motivo: 'conteudo' };
  }
  const catalogo = lerCatalogoDosApps(x);
  if (!catalogo) return { ok: false, motivo: 'conteudo' };
  if (jaTenho !== undefined && catalogo.emitido < jaTenho) return { ok: false, motivo: 'mais-velho' };
  return { ok: true, catalogo };
}

export type ConferenciaDoPacoteNoCatalogo =
  | { readonly ok: true; readonly item: AppDoCatalogo }
  | { readonly ok: false; readonly motivo: 'fora-do-catalogo' | 'pacote-mexido' | 'manifesto-diferente' };

/**
 * O arquivo baixado é o que o catálogo diz? Antes de abrir o ZIP: o SHA-256 do arquivo inteiro e o tamanho. Depois de
 * conferir o pacote (`conferirPacoteApp`), passe o manifesto: id, versão e `apiVersion` têm de ser os do item.
 */
export function conferirPacoteNoCatalogo(catalogo: CatalogoDosApps, id: string, versao: string, pacote: Uint8Array, manifesto?: ManifestoApp): ConferenciaDoPacoteNoCatalogo {
  const item = catalogo.apps.find((a) => a.id === id && a.versao === versao);
  if (!item) return { ok: false, motivo: 'fora-do-catalogo' };
  if (pacote.length !== item.tamanho || hex(pacote) !== item.sha256) return { ok: false, motivo: 'pacote-mexido' };
  if (manifesto && (manifesto.id !== item.id || manifesto.versao !== item.versao || manifesto.apiVersion !== item.apiVersion)) return { ok: false, motivo: 'manifesto-diferente' };
  return { ok: true, item };
}

/** Compara duas versões `x.y.z` (as do `VERSAO`): negativo se `a` é mais velha. */
export function compararVersoes(a: string, b: string): number {
  const pa = a.split('.').map(Number);
  const pb = b.split('.').map(Number);
  for (let i = 0; i < 3; i++) {
    const d = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (d !== 0) return d;
  }
  return 0;
}

/**
 * A versão do catálogo para instalar ou atualizar um app: a mais nova que este Motor atende (`apiAceita`), mais nova que a
 * instalada (nunca para trás) e fora das que já falharam ao abrir aqui (`naoTentar`, a volta atrás da X12-4). `null` = nada.
 */
export function escolherVersao(catalogo: CatalogoDosApps, id: string, instalada: string | null, naoTentar: ReadonlySet<string> = new Set()): AppDoCatalogo | null {
  let melhor: AppDoCatalogo | null = null;
  for (const a of catalogo.apps) {
    if (a.id !== id || !apiAceita(a.apiVersion) || naoTentar.has(a.versao)) continue;
    if (instalada !== null && compararVersoes(a.versao, instalada) <= 0) continue;
    if (!melhor || compararVersoes(a.versao, melhor.versao) > 0) melhor = a;
  }
  return melhor;
}
