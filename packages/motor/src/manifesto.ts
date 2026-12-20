// SPDX-License-Identifier: MPL-2.0

/**
 * OS MANIFESTOS (ARQUITETURA §8.2 e §8.3; especificação §2): o `ekfrase.app.json` de cada app e o manifesto de cada
 * plugin. Lidos com rigor: campo a mais, campo do tipo errado ou valor fora da regra = recusado, com o porquê.
 */
import { ACAO, apiAceita, donoDaAcao, ehServicoDoNucleo, ID_APP, ID_PLUGIN, TIPO, VERSAO } from './nomes.ts';
import { lerPermissao } from './permissoes.ts';

export type TipoDePlugin = 'dados' | 'logica' | 'tela';
export const TIPOS_DE_PLUGIN: readonly TipoDePlugin[] = ['dados', 'logica', 'tela'];

export interface Encaixe {
  /** `temas`, `falas`, `exportadores`: o nome dentro do app (o encaixe inteiro é `<app>.<id>`). */
  readonly id: string;
  readonly tipo: TipoDePlugin;
  /** Só nos encaixes de dados: o esquema que confere o `dados.json` (ver `dados.ts`). */
  readonly esquema?: string;
}

export interface ManifestoApp {
  readonly v: 1;
  readonly id: string;
  /** A chave de texto do nome (`<app>.nome`): o nome vem dos idiomas. */
  readonly nome: string;
  readonly versao: string;
  readonly apiVersion: number;
  /** Os tipos de dado de que o app é dono (um dono por tipo, no Motor inteiro). */
  readonly donoDe: readonly string[];
  /** As ações que o app atende (todas começam com `<id>.`). */
  readonly oferece: readonly string[];
  /** Os eventos que o app manda (todos começam com `<id>.`). */
  readonly emite: readonly string[];
  /** As permissões que o app usa (os pedidos a outros apps e os eventos que ouve). */
  readonly pede: readonly string[];
  /** Os tipos `.ekfr` que o app abre. */
  readonly ekfr: readonly string[];
  /** O lugar no castelo (o id do lugar em `apps/castelo/src/lugares.json`); `null` = sem torre. */
  readonly castelo: string | null;
  readonly encaixes: readonly Encaixe[];
}

export interface ManifestoPlugin {
  readonly v: 1;
  readonly id: string;
  /** O nome e a descrição vêm escritos (um plugin de fora não tem chave nos idiomas); até 80 e 400 letras. */
  readonly nome: string;
  readonly descricao: string;
  readonly versao: string;
  readonly apiVersion: number;
  readonly tipo: TipoDePlugin;
  /** `<app>.<encaixe>` (ex.: `castelo.falas`). */
  readonly encaixe: string;
  /** `ekfrase` (o catálogo oficial) ou o endereço da pessoa que assina (32 letras hex). */
  readonly autor: string;
  readonly permissoes: readonly string[];
  /** Cada arquivo do pacote e o SHA-256 dele (hex). */
  readonly arquivos: Readonly<Record<string, string>>;
  /** Só nos de lógica e de tela: o arquivo que a caixa roda. */
  readonly entrada: string | null;
}

export type Leitura<T> = { ok: true; valor: T } | { ok: false; erro: string; onde: string };

// sem "parameter properties": o Node roda o `scripts/pacote-app.ts` direto, só tirando os tipos (X12-1)
class Recusa extends Error {
  readonly erro: string;
  readonly onde: string;
  constructor(erro: string, onde: string) {
    super(`${erro} em ${onde}`);
    this.erro = erro;
    this.onde = onde;
  }
}

const recusar = (erro: string, onde: string): never => {
  throw new Recusa(erro, onde);
};

function objeto(x: unknown, onde: string, campos: readonly string[], opcionais: readonly string[] = []): Record<string, unknown> {
  if (x === null || typeof x !== 'object' || Array.isArray(x)) recusar('formato', onde);
  const o = x as Record<string, unknown>;
  for (const k of Object.keys(o)) if (!campos.includes(k) && !opcionais.includes(k)) recusar('campo-a-mais', `${onde}.${k}`);
  for (const k of campos) if (!(k in o)) recusar('campo-faltando', `${onde}.${k}`);
  return o;
}

function texto(x: unknown, onde: string, regra: RegExp | number): string {
  if (typeof x !== 'string') return recusar('formato', onde);
  if (typeof regra === 'number' ? x.length < 1 || x.length > regra : !regra.test(x)) recusar('valor', onde);
  return x;
}

function lista<T>(x: unknown, onde: string, max: number, item: (y: unknown, onde: string) => T): T[] {
  if (!Array.isArray(x)) return recusar('formato', onde);
  if (x.length > max) recusar('demais', onde);
  const saida = x.map((y, i) => item(y, `${onde}[${i}]`));
  const vistos = new Set(saida.map((s) => JSON.stringify(s)));
  if (vistos.size !== saida.length) recusar('repetido', onde);
  return saida;
}

function permissao(x: unknown, onde: string): string {
  if (lerPermissao(x) === null) recusar('permissao', onde);
  return x as string;
}

function api(x: unknown, onde: string): number {
  if (!apiAceita(x)) recusar('api-version', onde);
  return x as number;
}

function lendo<T>(f: () => T): Leitura<T> {
  try {
    return { ok: true, valor: f() };
  } catch (e) {
    if (e instanceof Recusa) return { ok: false, erro: e.erro, onde: e.onde };
    throw e;
  }
}

const CAMINHO = /^(?!.*\.\.)[a-z0-9][a-z0-9._/-]{0,119}$/;
const SHA256 = /^[0-9a-f]{64}$/;
const ENDERECO = /^[0-9a-f]{32}$/;

export function lerManifestoApp(x: unknown): Leitura<ManifestoApp> {
  return lendo(() => {
    const o = objeto(x, '$', ['v', 'id', 'nome', 'versao', 'apiVersion', 'donoDe', 'oferece', 'emite', 'pede', 'ekfr', 'castelo', 'encaixes']);
    if (o['v'] !== 1) recusar('versao-do-formato', '$.v');
    const id = texto(o['id'], '$.id', ID_APP);
    if (ehServicoDoNucleo(id)) recusar('valor', '$.id');
    const nome = texto(o['nome'], '$.nome', /^[a-z][a-z0-9-]*(\.[a-z0-9-]+)+$/);
    const deste = (y: unknown, onde: string): string => {
      const a = texto(y, onde, ACAO);
      if (donoDaAcao(a) !== id) recusar('acao-de-outro', onde);
      return a;
    };
    const encaixes = lista(o['encaixes'], '$.encaixes', 32, (y, onde) => {
      const e = objeto(y, onde, ['id', 'tipo'], ['esquema']);
      const tipo = texto(e['tipo'], `${onde}.tipo`, /^(dados|logica|tela)$/) as TipoDePlugin;
      const enc: Encaixe = { id: texto(e['id'], `${onde}.id`, TIPO), tipo };
      if (tipo === 'dados' && !('esquema' in e)) recusar('campo-faltando', `${onde}.esquema`);
      if (tipo === 'dados') return { ...enc, esquema: texto(e['esquema'], `${onde}.esquema`, TIPO) };
      if ('esquema' in e) recusar('campo-a-mais', `${onde}.esquema`);
      return enc;
    });
    if (new Set(encaixes.map((e) => e.id)).size !== encaixes.length) recusar('repetido', '$.encaixes');
    const castelo = o['castelo'] === null ? null : texto(o['castelo'], '$.castelo', TIPO);
    return {
      v: 1,
      id,
      nome,
      versao: texto(o['versao'], '$.versao', VERSAO),
      apiVersion: api(o['apiVersion'], '$.apiVersion'),
      donoDe: lista(o['donoDe'], '$.donoDe', 64, (y, onde) => texto(y, onde, TIPO)),
      oferece: lista(o['oferece'], '$.oferece', 256, deste),
      emite: lista(o['emite'], '$.emite', 256, deste),
      pede: lista(o['pede'], '$.pede', 256, permissao),
      ekfr: lista(o['ekfr'], '$.ekfr', 32, (y, onde) => texto(y, onde, TIPO)),
      castelo,
      encaixes,
    };
  });
}

export function lerManifestoPlugin(x: unknown): Leitura<ManifestoPlugin> {
  return lendo(() => {
    const o = objeto(x, '$', ['v', 'id', 'nome', 'descricao', 'versao', 'apiVersion', 'tipo', 'encaixe', 'autor', 'permissoes', 'arquivos', 'entrada']);
    if (o['v'] !== 1) recusar('versao-do-formato', '$.v');
    const tipo = texto(o['tipo'], '$.tipo', /^(dados|logica|tela)$/) as TipoDePlugin;
    const arqs = objeto(o['arquivos'], '$.arquivos', [], Object.keys((o['arquivos'] as object) ?? {}));
    const nomes = Object.keys(arqs);
    if (nomes.length < 1 || nomes.length > 64) recusar('demais', '$.arquivos');
    const arquivos: Record<string, string> = {};
    for (const n of nomes.sort()) {
      if (!CAMINHO.test(n)) recusar('valor', `$.arquivos.${n}`);
      arquivos[n] = texto(arqs[n], `$.arquivos.${n}`, SHA256);
    }
    const permissoes = lista(o['permissoes'], '$.permissoes', 64, permissao);
    let entrada: string | null = null;
    if (tipo === 'dados') {
      if (o['entrada'] !== null) recusar('valor', '$.entrada');
      if (!('dados.json' in arquivos)) recusar('campo-faltando', '$.arquivos.dados.json');
    } else {
      entrada = texto(o['entrada'], '$.entrada', CAMINHO);
      if (!(entrada in arquivos) || !entrada.endsWith('.js')) recusar('valor', '$.entrada');
    }
    return {
      v: 1,
      id: texto(o['id'], '$.id', ID_PLUGIN),
      nome: texto(o['nome'], '$.nome', 80),
      descricao: texto(o['descricao'], '$.descricao', 400),
      versao: texto(o['versao'], '$.versao', VERSAO),
      apiVersion: api(o['apiVersion'], '$.apiVersion'),
      tipo,
      encaixe: texto(o['encaixe'], '$.encaixe', /^[a-z][a-z0-9-]{1,31}\.[a-z][a-z0-9-]{0,31}$/),
      autor: o['autor'] === 'ekfrase' ? 'ekfrase' : texto(o['autor'], '$.autor', ENDERECO),
      permissoes,
      arquivos,
      entrada,
    };
  });
}

/** O encaixe que o plugin pede existe no app e é do mesmo tipo? */
export function encaixeDoPlugin(apps: readonly ManifestoApp[], plugin: ManifestoPlugin): Encaixe | null {
  const [app, id] = plugin.encaixe.split('.');
  const e = apps.find((a) => a.id === app)?.encaixes.find((x) => x.id === id);
  return e && e.tipo === plugin.tipo ? e : null;
}
