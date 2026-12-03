// SPDX-License-Identifier: MPL-2.0

/**
 * A LISTA DE MEMBROS DE UM ESPAÇO (X6b; `docs/ARQUITETURA.md` §6.3; especificação `docs/protocolo/membros/README.md`).
 *
 * Um registro que só cresce: cada ENTRADA é um JSON canônico assinado por um aparelho (contexto `membros-espaco`), com o
 * certificado dele dentro (quem confere não precisa perguntar a ninguém de quem é o aparelho), numerada (`n` = 1, 2, 3…)
 * e presa à anterior pelo SHA-256 (`anterior`). O servidor guarda em ordem e recusa a que não continua a última; quem lê
 * confere tudo de novo, porque o servidor não tem como forjar uma entrada (não tem a chave de aparelho nenhum).
 *
 * As ações: `dono` (a primeira: quem é o dono, o sal do espaço e a época de agora), `convite` (um link: o papel, o
 * SHA-256 do segredo do link e a validade), `cancela` (o convite que não vale mais), `aceita` (quem tem o link entra: o
 * segredo e as chaves que o link trouxe, refechadas para a caixa da própria pessoa), `papel` (o dono muda o papel de um
 * membro ou completa as chaves dele), `sai` (o dono tira alguém e abre uma época nova, entregue só a quem fica) e `epoca`
 * (uma época nova sem ninguém sair: o dono revogou um aparelho dele).
 *
 * As chaves: o dono não recebe entrega nenhuma (refaz as do espaço pelas gerações dele, `chaveDoDono`); os membros
 * recebem cada época numa caixa para a chave de caixa deles (identidade §9), contexto `chave-doc:<doc>:<época>`. Só valem
 * as entregas feitas pelo dono ou pela própria pessoa (as do `aceita`).
 *
 * O `PorteiroDoEspaco` lê a lista no lugar do `PorteiroSimples`, com a mesma interface.
 */
import {
  abrirCaixaComSegredo,
  assinar,
  bytesCanonicos,
  chaveDaPessoa,
  chaveDeDocumento,
  chaveDoDono,
  Chaveiro,
  conferirAssinatura,
  conferirCertificado,
  conferirDeclaracaoDeCaixa,
  doBase64url,
  enderecoDe,
  entregarChave,
  EPOCAS_POR_GERACAO,
  geracaoDaEpoca,
  paraBase64url,
  publicasDoJson,
  type ChaveDeDocumento,
  type ChavesPublicas,
  type ChavesPublicasJson,
  type Identidade,
} from '@ekfrase/identidade';
import { sha256 } from '@noble/hashes/sha2.js';
import { concatBytes, hexToBytes, randomBytes, utf8ToBytes } from '@noble/hashes/utils.js';
import { PorteiroSimples, type AparelhoDoPorteiro, type ConflitoDeAparelho, type Papel, type Porteiro } from './porteiro.ts';

export const CONTEXTO_MEMBROS = 'membros-espaco';
export const VERSAO_DOS_MEMBROS = 1;
export const ACOES_DE_MEMBROS = ['dono', 'convite', 'cancela', 'aceita', 'papel', 'sai', 'epoca'] as const;
export type AcaoDeMembros = (typeof ACOES_DE_MEMBROS)[number];
/** Os papéis que um convite dá e que o dono pode pôr (o dono é um só). */
export const PAPEIS_DE_CONVITE: readonly Papel[] = ['editor', 'leitor'];
/** Tetos (os mesmos da ponte): entradas por espaço, entregas por entrada, bytes de uma entrada. */
export const ENTRADAS_MAXIMO = 1000;
export const ENTREGAS_MAXIMO = 200;
export const ENTRADA_BYTES = 64 * 1024;
const CAIXA_MAXIMA = 256;

/** Uma chave de época entregue a uma pessoa: a caixa para a chave de caixa da geração `geracao` dela. */
export interface Entrega {
  /** O endereço da pessoa que recebe. */
  readonly para: string;
  readonly epoca: number;
  readonly geracao: number;
  /** base64url da caixa (identidade §5, contexto `chave-doc:<doc>:<época>`). */
  readonly caixa: string;
}

export interface EntradaDeMembros {
  readonly v: 1;
  readonly espaco: string;
  readonly n: number;
  /** O id da entrada `n − 1` ('' na primeira). */
  readonly anterior: string;
  readonly quando: number;
  /** O certificado do aparelho que assina. */
  readonly certificado: unknown;
  readonly acao: AcaoDeMembros;
  readonly pessoa: ChavesPublicasJson | null;
  readonly papel: Papel | null;
  readonly sal: string | null;
  readonly epoca: number | null;
  readonly codigo: string | null;
  readonly ate: number | null;
  readonly alvo: number | null;
  readonly segredo: string | null;
  readonly chaves: readonly Entrega[];
  readonly assinatura: string;
}

const CAMPOS = ['v', 'espaco', 'n', 'anterior', 'quando', 'certificado', 'acao', 'pessoa', 'papel', 'sal', 'epoca', 'codigo', 'ate', 'alvo', 'segredo', 'chaves', 'assinatura'] as const;
const CAMPOS_DA_ENTREGA = ['para', 'epoca', 'geracao', 'caixa'] as const;

/** O que se preenche para montar uma entrada (o resto vem `null`/vazio). */
export type CamposDaEntrada = Partial<Pick<EntradaDeMembros, 'pessoa' | 'papel' | 'sal' | 'epoca' | 'codigo' | 'ate' | 'alvo' | 'segredo' | 'chaves'>>;

export type ErroDosMembros =
  /** o objeto não tem a forma da entrada */
  | 'formato'
  /** o certificado do aparelho não confere */
  | 'certificado'
  | 'assinatura'
  /** outro espaço, outro número ou outro `anterior` (não continua a última) */
  | 'ordem'
  /** quem assinou não pode esta ação */
  | 'quem'
  /** a ação não cabe agora (o convite usado, a época que não cresce, quem não é membro…) */
  | 'regra';

export interface MembroDoEspaco {
  readonly endereco: string;
  readonly publicas: ChavesPublicas;
  readonly papel: Papel;
  /** A entrada que fez a pessoa membro (ou mudou o papel por último). */
  readonly n: number;
}

export interface ConviteDoEspaco {
  readonly n: number;
  readonly papel: Papel;
  readonly codigo: string;
  readonly ate: number;
  /** O endereço de quem entrou com ele, ou `null`. */
  readonly usado: string | null;
  readonly cancelado: boolean;
}

/** O estado da lista depois de conferida. */
export interface EstadoDosMembros {
  readonly espaco: string;
  readonly dono: { readonly endereco: string; readonly publicas: ChavesPublicas };
  readonly sal: string;
  readonly membros: ReadonlyMap<string, MembroDoEspaco>;
  /** Quem saiu: o papel que tinha e a época que nasceu na saída (o que escreveu antes dela continua valendo). */
  readonly saidas: ReadonlyMap<string, { readonly papel: Papel; readonly epoca: number; readonly publicas: ChavesPublicas }>;
  /** As épocas do espaço, em ordem: a de quando o dono compartilhou e as que nasceram depois. */
  readonly epocas: readonly number[];
  readonly atual: number;
  readonly convites: ReadonlyMap<number, ConviteDoEspaco>;
  /** As entregas que valem (do dono, ou da própria pessoa). */
  readonly entregas: readonly Entrega[];
  readonly ultimo: { readonly n: number; readonly id: string };
}

export type RegistroLido = { readonly ok: true; readonly estado: EstadoDosMembros | null } | { readonly ok: false; readonly erro: ErroDosMembros; readonly n: number };

// ---------- ajudantes ----------

const ehObjeto = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x);
const inteiro = (x: unknown, min: number, max: number): x is number => typeof x === 'number' && Number.isSafeInteger(x) && x >= min && x <= max;
const ENDERECO = /^[0-9a-f]{32}$/;
const NOME_DO_ESPACO = /^[A-Za-z0-9_-]{8,64}$/;
const DOC = /^[A-Za-z0-9._-]{1,128}$/;

function b64uCom(x: unknown, n: number): Uint8Array | null {
  if (typeof x !== 'string') return null;
  const b = doBase64url(x);
  return b && b.length === n ? b : null;
}

function soEstes(o: Record<string, unknown>, campos: readonly string[]): boolean {
  const k = Object.keys(o);
  return k.length === campos.length && campos.every((c) => Object.prototype.hasOwnProperty.call(o, c));
}

/** O nome do espaço da pessoa com o sal (o mesmo do transporte §5.1). */
export function nomeDoEspacoDe(pessoa: string, sal: string): string | null {
  const s = b64uCom(sal, 16);
  if (!ENDERECO.test(pessoa) || !s) return null;
  return paraBase64url(sha256(concatBytes(utf8ToBytes('ekfrase-espaco'), hexToBytes(pessoa), s)));
}

/** O id de uma entrada: b64u(SHA-256 do JSON canônico da entrada inteira, com a assinatura). */
export function idDaEntrada(e: EntradaDeMembros): string {
  return paraBase64url(sha256(bytesCanonicos(e as never)));
}

function corpoDe(e: Omit<EntradaDeMembros, 'assinatura'> | EntradaDeMembros): Uint8Array {
  const { assinatura: _, ...corpo } = e as EntradaDeMembros;
  return bytesCanonicos(corpo as never);
}

/** O SHA-256 do segredo do link (o `codigo` do convite). */
export function codigoDoSegredo(segredo: Uint8Array): string {
  return paraBase64url(sha256(segredo));
}

// ---------- montar ----------

export interface Assinante {
  /** O par do aparelho que assina. */
  readonly identidade: Identidade;
  /** O certificado dele (a pessoa o apresentou). */
  readonly certificado: unknown;
}

/**
 * Monta e assina a entrada seguinte (`depois` = a última da lista, ou `null` para a primeira). Os campos que a ação não
 * usa vão `null` (ou a lista vazia).
 */
export function montarEntrada(quem: Assinante, espaco: string, depois: { readonly n: number; readonly id: string } | null, acao: AcaoDeMembros, campos: CamposDaEntrada = {}, quando: number = Date.now()): EntradaDeMembros {
  const corpo: Omit<EntradaDeMembros, 'assinatura'> = {
    v: VERSAO_DOS_MEMBROS,
    espaco,
    n: depois ? depois.n + 1 : 1,
    anterior: depois ? depois.id : '',
    quando,
    certificado: quem.certificado,
    acao,
    pessoa: campos.pessoa ?? null,
    papel: campos.papel ?? null,
    sal: campos.sal ?? null,
    epoca: campos.epoca ?? null,
    codigo: campos.codigo ?? null,
    ate: campos.ate ?? null,
    alvo: campos.alvo ?? null,
    segredo: campos.segredo ?? null,
    chaves: campos.chaves ?? [],
  };
  return { ...corpo, assinatura: paraBase64url(assinar(quem.identidade, CONTEXTO_MEMBROS, corpoDe(corpo))) };
}

/** Entrega a chave de uma época para a pessoa da declaração de caixa (conferida aqui); `null` se a declaração não vale. */
export function entregarEpoca(chave: ChaveDeDocumento, declaracao: unknown): Entrega | null {
  const d = conferirDeclaracaoDeCaixa(declaracao);
  if (!d) return null;
  return { para: d.pessoa, epoca: chave.epoca, geracao: d.geracao, caixa: paraBase64url(entregarChave(chave, d.cifrar)) };
}

/** Entrega uma chave para a própria pessoa (o `aceita`): a caixa para a pública da geração `g` dela. */
export function entregarParaMim(chave: ChaveDeDocumento, pessoa: string, geracao: number, publicaDaGeracao: Uint8Array): Entrega {
  return { para: pessoa, epoca: chave.epoca, geracao, caixa: paraBase64url(entregarChave(chave, publicaDaGeracao)) };
}

// ---------- conferir ----------

type Lida = { readonly ok: true; readonly e: EntradaDeMembros; readonly autor: string; readonly autorPublicas: ChavesPublicas } | { readonly ok: false; readonly erro: ErroDosMembros };

function lerEntrega(x: unknown): Entrega | null {
  if (!ehObjeto(x) || !soEstes(x, CAMPOS_DA_ENTREGA)) return null;
  if (typeof x['para'] !== 'string' || !ENDERECO.test(x['para']) || !inteiro(x['epoca'], 0, 0xffffffff) || !inteiro(x['geracao'], 1, 1_000_000)) return null;
  const c = x['caixa'];
  if (typeof c !== 'string' || c.length > CAIXA_MAXIMA || !doBase64url(c)) return null;
  return { para: x['para'], epoca: x['epoca'], geracao: x['geracao'], caixa: c };
}

/** Confere a forma, o certificado e a assinatura de uma entrada (sem olhar a lista). Nunca lança. */
export function lerEntrada(x: unknown): Lida {
  try {
    if (!ehObjeto(x) || !soEstes(x, CAMPOS) || x['v'] !== VERSAO_DOS_MEMBROS) return { ok: false, erro: 'formato' };
    const acao = x['acao'];
    if (typeof acao !== 'string' || !(ACOES_DE_MEMBROS as readonly string[]).includes(acao)) return { ok: false, erro: 'formato' };
    if (typeof x['espaco'] !== 'string' || !NOME_DO_ESPACO.test(x['espaco']) || !inteiro(x['n'], 1, ENTRADAS_MAXIMO) || !inteiro(x['quando'], 0, Number.MAX_SAFE_INTEGER)) return { ok: false, erro: 'formato' };
    if (typeof x['anterior'] !== 'string' || (x['n'] === 1 ? x['anterior'] !== '' : !b64uCom(x['anterior'], 32))) return { ok: false, erro: 'formato' };
    const pessoa = x['pessoa'] === null ? null : publicasDoJson(x['pessoa']);
    if (x['pessoa'] !== null && !pessoa) return { ok: false, erro: 'formato' };
    const papel = x['papel'];
    if (papel !== null && !['dono', 'editor', 'leitor'].includes(papel as string)) return { ok: false, erro: 'formato' };
    if (x['sal'] !== null && !b64uCom(x['sal'], 16)) return { ok: false, erro: 'formato' };
    if (x['epoca'] !== null && (!inteiro(x['epoca'], 0, 0xffffffff) || geracaoDaEpoca(x['epoca']) === null)) return { ok: false, erro: 'formato' };
    if (x['codigo'] !== null && !b64uCom(x['codigo'], 32)) return { ok: false, erro: 'formato' };
    if (x['segredo'] !== null && !b64uCom(x['segredo'], 32)) return { ok: false, erro: 'formato' };
    if (x['ate'] !== null && !inteiro(x['ate'], 0, Number.MAX_SAFE_INTEGER)) return { ok: false, erro: 'formato' };
    if (x['alvo'] !== null && !inteiro(x['alvo'], 1, ENTRADAS_MAXIMO)) return { ok: false, erro: 'formato' };
    const lista = x['chaves'];
    if (!Array.isArray(lista) || lista.length > ENTREGAS_MAXIMO) return { ok: false, erro: 'formato' };
    const chaves: Entrega[] = [];
    for (const c of lista) {
      const l = lerEntrega(c);
      if (!l) return { ok: false, erro: 'formato' };
      chaves.push(l);
    }
    const assinatura = b64uCom(x['assinatura'], 64);
    if (!assinatura) return { ok: false, erro: 'formato' };
    // os campos de cada ação (os outros, nulos)
    const usa: Record<AcaoDeMembros, readonly string[]> = {
      dono: ['pessoa', 'papel', 'sal', 'epoca'],
      convite: ['papel', 'codigo', 'ate'],
      cancela: ['alvo'],
      aceita: ['pessoa', 'papel', 'alvo', 'segredo', 'chaves'],
      papel: ['pessoa', 'papel', 'chaves'],
      sai: ['pessoa', 'epoca', 'chaves'],
      epoca: ['epoca', 'chaves'],
    };
    const campos = usa[acao as AcaoDeMembros];
    for (const c of ['pessoa', 'papel', 'sal', 'epoca', 'codigo', 'ate', 'alvo', 'segredo'] as const) {
      if (campos.includes(c) !== (x[c] !== null)) return { ok: false, erro: 'formato' };
    }
    if (!campos.includes('chaves') && chaves.length > 0) return { ok: false, erro: 'formato' };
    if ((acao === 'dono') !== (x['n'] === 1)) return { ok: false, erro: 'formato' };
    if (acao === 'dono' && papel !== 'dono') return { ok: false, erro: 'formato' };
    if (acao !== 'dono' && papel === 'dono') return { ok: false, erro: 'formato' };
    const cert = conferirCertificado(x['certificado']);
    if (!cert.ok) return { ok: false, erro: 'certificado' };
    const e = { ...(x as unknown as EntradaDeMembros), chaves };
    let corpo: Uint8Array;
    try {
      corpo = corpoDe(e);
    } catch {
      return { ok: false, erro: 'formato' };
    }
    if (corpo.length > ENTRADA_BYTES) return { ok: false, erro: 'formato' };
    if (!conferirAssinatura(cert.publicas.assinar, CONTEXTO_MEMBROS, corpo, assinatura)) return { ok: false, erro: 'assinatura' };
    return { ok: true, e, autor: cert.pessoa, autorPublicas: cert.publicas };
  } catch {
    return { ok: false, erro: 'formato' };
  }
}

interface EstadoMutavel {
  espaco: string;
  dono: { endereco: string; publicas: ChavesPublicas };
  sal: string;
  membros: Map<string, MembroDoEspaco>;
  saidas: Map<string, { papel: Papel; epoca: number; publicas: ChavesPublicas }>;
  epocas: number[];
  convites: Map<number, ConviteDoEspaco>;
  entregas: Entrega[];
  ultimo: { n: number; id: string };
}

const atualDe = (s: { epocas: readonly number[] }) => s.epocas[s.epocas.length - 1] as number;

/**
 * Aplica uma entrada já lida ao estado (as regras da especificação §3), ou diz por que não cabe. `estado` `null` = a lista
 * vazia (só cabe a `dono`).
 */
function aplicar(s: EstadoMutavel | null, l: Extract<Lida, { ok: true }>, espaco: string): EstadoMutavel | ErroDosMembros {
  const { e, autor } = l;
  if (e.espaco !== espaco) return 'ordem';
  if (!s) {
    if (e.n !== 1 || e.anterior !== '') return 'ordem';
    const pessoa = publicasDoJson(e.pessoa) as ChavesPublicas;
    const endereco = enderecoDe(pessoa);
    if (endereco !== autor) return 'quem';
    if (nomeDoEspacoDe(endereco, e.sal as string) !== espaco) return 'regra';
    return {
      espaco,
      dono: { endereco, publicas: pessoa },
      sal: e.sal as string,
      membros: new Map(),
      saidas: new Map(),
      epocas: [e.epoca as number],
      convites: new Map(),
      entregas: [],
      ultimo: { n: 1, id: idDaEntrada(e) },
    };
  }
  if (e.n !== s.ultimo.n + 1 || e.anterior !== s.ultimo.id) return 'ordem';
  const doDono = autor === s.dono.endereco;
  const pessoa = e.pessoa ? (publicasDoJson(e.pessoa) as ChavesPublicas) : null;
  const alvoDe = pessoa ? enderecoDe(pessoa) : null;
  const atual = atualDe(s);
  const chavesPara = (podem: (para: string) => boolean, epoca?: number) => e.chaves.every((c) => podem(c.para) && (epoca === undefined || c.epoca === epoca));
  const ultimo = { n: e.n, id: idDaEntrada(e) };
  switch (e.acao) {
    case 'dono':
      return 'ordem';
    case 'convite': {
      if (!doDono) return 'quem';
      if (!PAPEIS_DE_CONVITE.includes(e.papel as Papel)) return 'regra';
      s.convites.set(e.n, { n: e.n, papel: e.papel as Papel, codigo: e.codigo as string, ate: e.ate as number, usado: null, cancelado: false });
      break;
    }
    case 'cancela': {
      if (!doDono) return 'quem';
      const c = s.convites.get(e.alvo as number);
      if (!c || c.usado || c.cancelado) return 'regra';
      s.convites.set(c.n, { ...c, cancelado: true });
      break;
    }
    case 'aceita': {
      const c = s.convites.get(e.alvo as number);
      if (!c || c.usado || c.cancelado || e.quando > c.ate) return 'regra';
      if (codigoDoSegredo(b64uCom(e.segredo, 32) as Uint8Array) !== c.codigo) return 'regra';
      if (alvoDe !== autor) return 'quem';
      if (alvoDe === s.dono.endereco || s.membros.has(alvoDe) || e.papel !== c.papel) return 'regra';
      if (!chavesPara((p) => p === alvoDe)) return 'regra';
      s.convites.set(c.n, { ...c, usado: alvoDe });
      s.membros.set(alvoDe, { endereco: alvoDe, publicas: pessoa as ChavesPublicas, papel: c.papel, n: e.n });
      s.entregas.push(...e.chaves);
      break;
    }
    case 'papel': {
      if (!doDono) return 'quem';
      const m = alvoDe ? s.membros.get(alvoDe) : undefined;
      if (!m || !PAPEIS_DE_CONVITE.includes(e.papel as Papel) || !chavesPara((p) => p === alvoDe)) return 'regra';
      s.membros.set(m.endereco, { ...m, papel: e.papel as Papel, n: e.n });
      s.entregas.push(...e.chaves);
      break;
    }
    case 'sai': {
      if (!doDono) return 'quem';
      const m = alvoDe ? s.membros.get(alvoDe) : undefined;
      if (!m || (e.epoca as number) <= atual) return 'regra';
      if (!chavesPara((p) => p !== m.endereco && s.membros.has(p), e.epoca as number)) return 'regra';
      s.membros.delete(m.endereco);
      s.saidas.set(m.endereco, { papel: m.papel, epoca: e.epoca as number, publicas: m.publicas });
      s.epocas.push(e.epoca as number);
      s.entregas.push(...e.chaves);
      break;
    }
    case 'epoca': {
      if (!doDono) return 'quem';
      if ((e.epoca as number) <= atual || !chavesPara((p) => s.membros.has(p), e.epoca as number)) return 'regra';
      s.epocas.push(e.epoca as number);
      s.entregas.push(...e.chaves);
      break;
    }
  }
  s.ultimo = ultimo;
  return s;
}

/**
 * Confere a lista inteira (as entradas em ordem) do espaço. Vazia: `{ok: true, estado: null}` (o espaço é só do dono, como
 * na X6, parte 1). Uma entrada que não confere para tudo: `{ok: false, erro, n}` (quem lê não usa uma lista com buraco).
 */
export function lerRegistro(espaco: string, entradas: readonly unknown[]): RegistroLido {
  if (!NOME_DO_ESPACO.test(espaco) || entradas.length > ENTRADAS_MAXIMO) return { ok: false, erro: 'formato', n: 0 };
  let s: EstadoMutavel | null = null;
  for (let i = 0; i < entradas.length; i++) {
    const l = lerEntrada(entradas[i]);
    if (!l.ok) return { ok: false, erro: l.erro, n: i + 1 };
    const r = aplicar(s, l, espaco);
    if (typeof r === 'string') return { ok: false, erro: r, n: i + 1 };
    s = r;
  }
  return { ok: true, estado: s ? congelar(s) : null };
}

/** A entrada nova cabe no fim da lista? (o que o servidor confere antes de guardar) */
export function cabeNoRegistro(estado: EstadoDosMembros | null, espaco: string, entrada: unknown): { readonly ok: true; readonly estado: EstadoDosMembros; readonly autor: string } | { readonly ok: false; readonly erro: ErroDosMembros } {
  const l = lerEntrada(entrada);
  if (!l.ok) return l;
  const r = aplicar(estado ? descongelar(estado) : null, l, espaco);
  return typeof r === 'string' ? { ok: false, erro: r } : { ok: true, estado: congelar(r), autor: l.autor };
}

function congelar(s: EstadoMutavel): EstadoDosMembros {
  return { ...s, membros: new Map(s.membros), saidas: new Map(s.saidas), epocas: [...s.epocas], convites: new Map(s.convites), entregas: [...s.entregas], atual: atualDe(s) };
}

function descongelar(s: EstadoDosMembros): EstadoMutavel {
  return { espaco: s.espaco, dono: s.dono, sal: s.sal, membros: new Map(s.membros), saidas: new Map(s.saidas), epocas: [...s.epocas], convites: new Map(s.convites), entregas: [...s.entregas], ultimo: s.ultimo };
}

// ---------- o papel e as chaves ----------

/** O papel da pessoa no espaço (o dono, um membro; `null` = não é). Com a `epoca`, quem saiu vale antes da saída. */
export function papelNoEspaco(estado: EstadoDosMembros, pessoa: string, epoca?: number): Papel | null {
  if (pessoa === estado.dono.endereco) return 'dono';
  const m = estado.membros.get(pessoa);
  if (m) return m.papel;
  const s = estado.saidas.get(pessoa);
  return s && epoca !== undefined && epoca < s.epoca ? s.papel : null;
}

/**
 * As chaves de um documento do espaço para a pessoa `eu`, com as gerações da chave de caixa dela:
 * - sem lista (o espaço só do dono, X6 parte 1): a época de cada geração (identidade §14);
 * - o dono: as épocas do §14 até a de quando compartilhou e as que nasceram depois (`chaveDoDono`);
 * - um membro: as entregas para ele (do dono ou dele mesmo) que abrem, e as `extras` (as que o link trouxe).
 */
export function chaveiroDoEspaco(doc: string, estado: EstadoDosMembros | null, eu: string, geracoes: ReadonlyMap<number, Uint8Array>, extras: readonly ChaveDeDocumento[] = []): Chaveiro {
  const c = new Chaveiro(doc);
  preencherChaveiro(c, estado, eu, geracoes, extras);
  return c;
}

/** Põe no chaveiro (o mesmo objeto que o documento já usa) as chaves que faltam: a lista mudou, chegou uma geração. */
export function preencherChaveiro(c: Chaveiro, estado: EstadoDosMembros | null, eu: string, geracoes: ReadonlyMap<number, Uint8Array>, extras: readonly ChaveDeDocumento[] = []): void {
  const doc = c.doc;
  for (const k of extras) if (k.doc === doc && c.daEpoca(k.epoca) === undefined) c.guardar(k);
  if (!estado || estado.dono.endereco === eu) {
    const inicial = estado ? (estado.epocas[0] as number) : Number.MAX_SAFE_INTEGER;
    for (const [g, segredo] of geracoes) {
      if (!inteiro(g, 1, 1_000_000) || segredo.length !== 32 || g - 1 > inicial || g - 1 >= EPOCAS_POR_GERACAO) continue;
      if (c.daEpoca(g - 1) === undefined) c.guardar(chaveDaPessoa(segredo, doc, g - 1));
    }
    for (const e of estado?.epocas ?? []) {
      if (e < EPOCAS_POR_GERACAO || c.daEpoca(e) !== undefined) continue;
      const segredo = geracoes.get(geracaoDaEpoca(e) as number);
      if (segredo) c.guardar(chaveDoDono(segredo, doc, e));
    }
    return;
  }
  for (const en of estado.entregas) {
    if (en.para !== eu || c.daEpoca(en.epoca) !== undefined) continue;
    const segredo = geracoes.get(en.geracao);
    const caixa = doBase64url(en.caixa);
    if (!segredo || !caixa) continue;
    const k = abrirCaixaComSegredo(segredo, `chave-doc:${doc}:${en.epoca}`, caixa);
    if (k && k.length === 32) c.guardar(chaveDeDocumento(doc, en.epoca, k));
  }
}

/** Os membros a quem falta a chave da época de agora (o dono completa com uma entrada `papel`). */
export function membrosSemAChave(estado: EstadoDosMembros): MembroDoEspaco[] {
  const tem = new Set(estado.entregas.filter((x) => x.epoca === estado.atual).map((x) => x.para));
  return [...estado.membros.values()].filter((m) => !tem.has(m.endereco));
}

// ---------- o link do convite ----------

/** O que vai depois do `#` do link (o navegador nunca manda ao servidor): o espaço, o convite, o segredo e as chaves. */
export interface LinkDoConvite {
  readonly espaco: string;
  readonly n: number;
  readonly segredo: Uint8Array;
  /** O documento das chaves (no Maker, o mundo). */
  readonly doc: string;
  readonly chaves: readonly ChaveDeDocumento[];
}

/** Um segredo novo para um convite (32 bytes sorteados) e o código que vai na lista. */
export function novoSegredoDeConvite(): { readonly segredo: Uint8Array; readonly codigo: string } {
  const segredo = randomBytes(32);
  return { segredo, codigo: codigoDoSegredo(segredo) };
}

/** `<espaço>~<n>~<segredo>~<doc>~<época>.<chave>,<época>.<chave>…` (especificação §4). */
export function escreverLink(l: LinkDoConvite): string {
  const chaves = l.chaves.map((k) => `${k.epoca}.${paraBase64url(k.chave)}`).join(',');
  return `${l.espaco}~${l.n}~${paraBase64url(l.segredo)}~${l.doc}~${chaves}`;
}

/** Lê o que veio depois do `#`; `null` se não é um convite. Nunca lança. */
export function lerLink(texto: string): LinkDoConvite | null {
  const t = texto.startsWith('#') ? texto.slice(1) : texto;
  const p = t.split('~');
  if (p.length !== 5) return null;
  const [espaco, n, segredo, doc, chaves] = p as [string, string, string, string, string];
  if (!NOME_DO_ESPACO.test(espaco) || !/^[1-9]\d{0,3}$/.test(n) || !DOC.test(doc)) return null;
  const s = b64uCom(segredo, 32);
  if (!s) return null;
  const lista: ChaveDeDocumento[] = [];
  for (const item of chaves === '' ? [] : chaves.split(',')) {
    const [e, k] = item.split('.');
    if (!e || !/^\d{1,10}$/.test(e) || geracaoDaEpoca(Number(e)) === null) return null;
    const b = b64uCom(k, 32);
    if (!b) return null;
    lista.push(chaveDeDocumento(doc, Number(e), b));
  }
  if (lista.length === 0 || lista.length > 64) return null;
  return { espaco, n: Number(n), segredo: s, doc, chaves: lista };
}

// ---------- o porteiro ----------

/**
 * O PORTEIRO DO ESPAÇO: o `Porteiro` que lê a lista de membros (X6b). Os aparelhos chegam como no `PorteiroSimples` (os
 * certificados e as revogações, conferidos lá), mas só valem os das pessoas da lista: o dono, os membros e quem saiu (o
 * que escreveu antes de sair). Sem lista (`usarLista(null)`), o espaço é só da `pessoa` dona, como na X6, parte 1.
 */
export class PorteiroDoEspaco implements Porteiro {
  readonly #aparelhos = new PorteiroSimples();
  readonly #dono: string;
  #estado: EstadoDosMembros | null = null;

  /** `dono` = o endereço da pessoa dona do espaço (sem lista, a única que vale). */
  constructor(dono: string) {
    this.#dono = dono;
  }

  get estado(): EstadoDosMembros | null {
    return this.#estado;
  }

  /** A lista conferida (`lerRegistro`); `null` = sem lista. */
  usarLista(estado: EstadoDosMembros | null): void {
    if (estado && estado.dono.endereco !== this.#dono) return;
    this.#estado = estado;
  }

  apresentar(certificado: unknown): boolean {
    return this.#aparelhos.apresentar(certificado);
  }

  revogar(revogacao: unknown): boolean {
    return this.#aparelhos.revogar(revogacao);
  }

  conflitos(): readonly ConflitoDeAparelho[] {
    return this.#aparelhos.conflitos();
  }

  #conhece(pessoa: string): boolean {
    const s = this.#estado;
    return pessoa === this.#dono || (!!s && (s.membros.has(pessoa) || s.saidas.has(pessoa)));
  }

  aparelho(endereco: string): AparelhoDoPorteiro {
    const a = this.#aparelhos.aparelho(endereco);
    if (a.ok && !this.#conhece(a.pessoa)) return { ok: false, erro: 'desconhecido' };
    return a;
  }

  papel(pessoa: string, _doc: string, epoca?: number): Papel | null {
    if (!this.#estado) return pessoa === this.#dono ? 'dono' : null;
    return papelNoEspaco(this.#estado, pessoa, epoca);
  }
}
