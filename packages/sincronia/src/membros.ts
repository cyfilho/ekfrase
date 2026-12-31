// SPDX-License-Identifier: MPL-2.0

/**
 * A LISTA DE MEMBROS DE UM ESPAÇO (X6b, v1; X9, v2; `docs/ARQUITETURA.md` §6.3; `docs/protocolo/membros/README.md`).
 *
 * Um registro que só cresce: cada ENTRADA é um JSON canônico assinado por um aparelho (contexto `membros-espaco`), com o
 * certificado dele dentro (quem confere não precisa perguntar a ninguém de quem é o aparelho), numerada (`n` = 1, 2, 3…)
 * e presa à anterior pelo SHA-256 (`anterior`). O servidor guarda em ordem e recusa a que não continua a última; quem lê
 * confere tudo de novo, porque o servidor não tem como forjar uma entrada (não tem a chave de aparelho nenhum).
 *
 * - **v: 1 (Maker, X6b):** um documento por espaço (`mundo`), 2 papéis de convite (`editor`, `leitor`), entregas por
 *   documento (`chave-doc:<doc>:<época>`), 7 ações (`dono`, `convite`, `cancela`, `aceita`, `papel`, `sai`, `epoca`).
 * - **v: 2 (Writer, X9):** vários documentos e escopos (`capa`, `plan`, `cap:<tag>`, `*`), 4 papéis de convite (`editor`,
 *   `escritor`, `comentador`, `leitor`), entregas por escopo (`chave-escopo:<espaco>:<escopo>:<época>`) com árvore HKDF
 *   (`K_abertos` → `K_capa`/`K_plan`/`K_cap` e `K_cap_fechado` → `K_doc`), mais as ações `escopo` (fechar/abrir capítulo)
 *   e `sair` (o próprio membro sai).
 * - **v: 2 com o campo `arvore` (B7, 23/12/2026; README §6.7):** o administrador (`admin`), as épocas que ele sorteia e
 *   entrega também ao dono, o escopo `caps` (todos os capítulos abertos, também os que vierem) e a árvore 2 das chaves
 *   (`K_caps` entre `K_abertos` e `K_cap`). A entrada sem o campo é a da X9-1, que não muda um byte; depois da primeira
 *   entrada com o campo, toda entrada da lista o tem.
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
  fecharCaixa,
  geracaoDaEpoca,
  paraBase64url,
  publicasDoJson,
  type ChaveDeDocumento,
  type ChavesPublicas,
  type ChavesPublicasJson,
  type Identidade,
} from '@ekfrase/identidade';
import { hkdf } from '@noble/hashes/hkdf.js';
import { sha256 } from '@noble/hashes/sha2.js';
import { concatBytes, hexToBytes, randomBytes, utf8ToBytes } from '@noble/hashes/utils.js';
import { ENTRADA_COM_MARCO_BYTES, lerMarco, limiteNoMarco, tabelaDoMarco, type Limite, type LinhaDoMarco, type TabelaDoMarco } from './marco.ts';
import { PAPEIS_QUE_ESCREVEM, PorteiroSimples, type AparelhoDoPorteiro, type ConflitoDeAparelho, type Papel, type Porteiro } from './porteiro.ts';

export const CONTEXTO_MEMBROS = 'membros-espaco';
export const VERSAO_DOS_MEMBROS = 1;
export const VERSAO_DOS_MEMBROS_V2 = 2;
export const ACOES_DE_MEMBROS_V1 = ['dono', 'convite', 'cancela', 'aceita', 'papel', 'sai', 'epoca', 'marco', 'guarda'] as const;
export type AcaoDeMembrosV1 = (typeof ACOES_DE_MEMBROS_V1)[number];
export const ACOES_DE_MEMBROS = ['dono', 'convite', 'cancela', 'aceita', 'papel', 'sai', 'epoca', 'escopo', 'sair', 'marco', 'guarda'] as const;
export type AcaoDeMembros = (typeof ACOES_DE_MEMBROS)[number];
/** Os papéis de convite da v1 (Maker). */
export const PAPEIS_DE_CONVITE: readonly Papel[] = ['editor', 'leitor'];
/** Os papéis de convite da v2 na entrada sem `arvore` (Writer X9-1). */
export const PAPEIS_DE_CONVITE_X9: readonly Papel[] = ['editor', 'escritor', 'comentador', 'leitor'];
/**
 * Os papéis de convite da v2 na entrada com `arvore` (B7): o `admin` entra e o `editor` sai (o que já existe continua
 * lido e vale como `escritor`; README §6.7).
 */
export const PAPEIS_DE_CONVITE_V2: readonly Papel[] = ['admin', 'escritor', 'comentador', 'leitor'];
/** As ações que abrem uma época: na entrada com `arvore`, o campo vale `2` nelas e `null` nas outras. */
export const ACOES_QUE_ABREM_EPOCA: readonly AcaoDeMembros[] = ['dono', 'sai', 'epoca', 'escopo'];
/** Tetos (os mesmos da ponte): entradas por espaço, entregas por entrada, escopos por entrada, bytes de uma entrada. */
export const ENTRADAS_MAXIMO = 1000;
export const ENTREGAS_MAXIMO = 200;
export const ESCOPOS_MAXIMO = 100;
export const ENTRADA_BYTES = 64 * 1024;
/** Quantos nós guardam um espaço ao mesmo tempo (X13-7). */
export const GUARDAS_MAXIMO = 20;
const CAIXA_MAXIMA = 256;

const SAL_DA_PESSOA = utf8ToBytes('ekfrase/da-pessoa/v1');
const SAL_DO_ESCOPO = utf8ToBytes('ekfrase/escopo/v1');
const SAL_DO_DOC_ESCOPO = utf8ToBytes('ekfrase/chave-doc-escopo/v1');

/** Uma chave de época entregue a uma pessoa: a caixa para a chave de caixa da geração `geracao` dela. */
export interface Entrega {
  /** O endereço da pessoa que recebe. */
  readonly para: string;
  readonly epoca: number;
  readonly geracao: number;
  /** base64url da caixa (identidade §5). */
  readonly caixa: string;
  /** Na `v: 2`, o escopo da chave entregue (`abertos`, `capa`, `plan`, `cap:<tag>` e, com `arvore`, `caps`). */
  readonly escopo?: string;
}

export interface EntregaV2 extends Entrega {
  readonly escopo: string;
}

/**
 * X13-7 (README §10): o nó que o dono autoriza a guardar e repassar o espaço. Ele não é membro: nunca recebe chave, e nada do que
 * assine vale como escrita.
 */
export interface GuardaDoEspaco {
  /** O endereço do nó (o do descritor dele, `docs/protocolo/nos/`). */
  readonly no: string;
  /** `true` = passa a guardar; `false` = deixa de guardar. */
  readonly vale: boolean;
}

export interface EntradaDeMembrosV1 {
  readonly v: 1;
  readonly espaco: string;
  readonly n: number;
  /** O id da entrada `n − 1` ('' na primeira). */
  readonly anterior: string;
  readonly quando: number;
  /** O certificado do aparelho que assina. */
  readonly certificado: unknown;
  readonly acao: AcaoDeMembrosV1;
  readonly pessoa: ChavesPublicasJson | null;
  readonly papel: Papel | null;
  readonly sal: string | null;
  readonly epoca: number | null;
  readonly codigo: string | null;
  readonly ate: number | null;
  readonly alvo: number | null;
  readonly segredo: string | null;
  readonly chaves: readonly Entrega[];
  /** Só na ação `marco` (X13-6), e nela sempre: as linhas da tabela. */
  readonly marco?: readonly LinhaDoMarco[];
  /** Só na ação `guarda` (X13-7), e nela sempre: que nó passa a guardar o espaço, ou deixa de guardar. */
  readonly guarda?: GuardaDoEspaco;
  readonly assinatura: string;
}

export interface EntradaDeMembrosV2 {
  readonly v: 2;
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
  readonly escopos: readonly string[] | null;
  readonly escopo: string | null;
  readonly fechado: boolean | null;
  readonly sal: string | null;
  readonly epoca: number | null;
  readonly codigo: string | null;
  readonly ate: number | null;
  readonly alvo: number | null;
  readonly segredo: string | null;
  readonly chaves: readonly EntregaV2[];
  /**
   * B7: ausente na entrada da X9-1 (as épocas dela são da árvore 1). Presente, vale `2` nas ações que abrem época
   * (`ACOES_QUE_ABREM_EPOCA`, a época é da árvore 2) e `null` nas outras.
   */
  readonly arvore?: 2 | null;
  /** Só na ação `marco` (X13-6), e nela sempre: as linhas da tabela. */
  readonly marco?: readonly LinhaDoMarco[];
  /** Só na ação `guarda` (X13-7), e nela sempre: que nó passa a guardar o espaço, ou deixa de guardar. */
  readonly guarda?: GuardaDoEspaco;
  readonly assinatura: string;
}

export type EntradaDeMembros = EntradaDeMembrosV1 | EntradaDeMembrosV2;

const CAMPOS_V1 = ['v', 'espaco', 'n', 'anterior', 'quando', 'certificado', 'acao', 'pessoa', 'papel', 'sal', 'epoca', 'codigo', 'ate', 'alvo', 'segredo', 'chaves', 'assinatura'] as const;
const CAMPOS_V2 = [
  'v',
  'espaco',
  'n',
  'anterior',
  'quando',
  'certificado',
  'acao',
  'pessoa',
  'papel',
  'escopos',
  'escopo',
  'fechado',
  'sal',
  'epoca',
  'codigo',
  'ate',
  'alvo',
  'segredo',
  'chaves',
  'assinatura',
] as const;
/** A entrada `v: 2` com a árvore (B7): os 20 da X9-1 e o `arvore`. */
const CAMPOS_V2_ARVORE = [...CAMPOS_V2, 'arvore'] as const;
/** A entrada `marco` (X13-6): os da `v: 1`, ou os da `v: 2` com a árvore, e a tabela. */
const CAMPOS_V1_MARCO = [...CAMPOS_V1, 'marco'] as const;
const CAMPOS_V2_MARCO = [...CAMPOS_V2_ARVORE, 'marco'] as const;
/** A entrada `guarda` (X13-7), do mesmo jeito. */
const CAMPOS_V1_GUARDA = [...CAMPOS_V1, 'guarda'] as const;
const CAMPOS_V2_GUARDA = [...CAMPOS_V2_ARVORE, 'guarda'] as const;
const CAMPOS_DA_ENTREGA_V1 = ['para', 'epoca', 'geracao', 'caixa'] as const;
const CAMPOS_DA_ENTREGA_V2 = ['para', 'escopo', 'epoca', 'geracao', 'caixa'] as const;

/** O que se preenche para montar uma entrada (o resto vem `null`/vazio). */
export type CamposDaEntrada = Partial<
  Pick<EntradaDeMembrosV2, 'pessoa' | 'papel' | 'escopos' | 'escopo' | 'fechado' | 'sal' | 'epoca' | 'codigo' | 'ate' | 'alvo' | 'segredo' | 'arvore' | 'marco' | 'guarda'>
> & {
  readonly v?: 1 | 2;
  readonly chaves?: readonly Entrega[];
};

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
  /** Na `v: 2`, os escopos do membro; na `v: 1`, `null`. */
  readonly escopos: readonly string[] | null;
  /** A entrada que fez a pessoa membro (ou mudou o papel por último). */
  readonly n: number;
}

export interface ConviteDoEspaco {
  readonly n: number;
  /** O endereço de quem fez o convite (o dono ou um administrador). */
  readonly autor: string;
  readonly papel: Papel;
  readonly escopos: readonly string[] | null;
  readonly codigo: string;
  readonly ate: number;
  /** O endereço de quem entrou com ele, ou `null`. */
  readonly usado: string | null;
  readonly cancelado: boolean;
}

export interface SaidaDoEspaco {
  readonly papel: Papel;
  readonly escopos: readonly string[] | null;
  readonly epoca: number;
  readonly publicas: ChavesPublicas;
  /** Até onde ia a cadeia de cada aparelho dela (X13-6); `null` = quem cuida da lista ainda não assinou o marco. */
  readonly marco: TabelaDoMarco | null;
}

/** O estado da lista depois de conferida. */
export interface EstadoDosMembros {
  readonly versao: 1 | 2;
  readonly espaco: string;
  readonly dono: { readonly endereco: string; readonly publicas: ChavesPublicas };
  readonly sal: string;
  readonly membros: ReadonlyMap<string, MembroDoEspaco>;
  /** Quem saiu (fica aqui também depois de voltar): o que escreveu antes da saída continua valendo, até o marco dela. */
  readonly saidas: ReadonlyMap<string, SaidaDoEspaco>;
  /** Os capítulos fechados que já têm marco (X13-6): até onde ia a cadeia de cada um que escrevia neles. */
  readonly marcosDeCapitulo: ReadonlyMap<string, TabelaDoMarco>;
  /** Os nós que guardam o espaço agora (X13-7): não são membros. */
  readonly guardas: ReadonlySet<string>;
  /** Quem já foi administrador, coautor ou editor em algum momento, mesmo que o papel tenha mudado ou a pessoa tenha saído. */
  readonly jaEscreveram: ReadonlySet<string>;
  /** As épocas do espaço, em ordem: a de quando o dono compartilhou e as que nasceram depois. */
  readonly epocas: readonly number[];
  /** As épocas globais (dono, sai, epoca — exclui rotações isoladas de `escopo`). */
  readonly epocasGlobais: readonly number[];
  /** Tags `cap:<tag>` atualmente marcadas como fechadas (`v: 2`). */
  readonly fechados: ReadonlySet<string>;
  /** Histórico de épocas por escopo `cap:<tag>` alterado por `escopo` (ou global enquanto fechado). */
  readonly epocasDeEscopo: ReadonlyMap<string, readonly { readonly epoca: number; readonly fechado: boolean }[]>;
  readonly atual: number;
  readonly convites: ReadonlyMap<number, ConviteDoEspaco>;
  /** As entregas que valem (do dono, de um administrador ativo na entrada que as traz, ou da própria pessoa). */
  readonly entregas: readonly Entrega[];
  readonly ultimo: { readonly n: number; readonly id: string };
  /** B7: a lista já tem entradas com o campo `arvore` (daí em diante, todas têm). */
  readonly comArvore: boolean;
  /** B7: as épocas da árvore 2 (abertas por uma entrada com `arvore: 2`); as outras são da árvore 1. */
  readonly epocasArvore2: ReadonlySet<number>;
  /**
   * B7: as épocas SORTEADAS, abertas por um administrador: a chave não sai do segredo do dono, e o dono a recebe numa
   * entrega como qualquer membro (`preencherChaveiro`).
   */
  readonly epocasSorteadas: ReadonlySet<number>;
}

export type RegistroLido = { readonly ok: true; readonly estado: EstadoDosMembros | null } | { readonly ok: false; readonly erro: ErroDosMembros; readonly n: number };

// ---------- ajudantes ----------

const ehObjeto = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x);
const inteiro = (x: unknown, min: number, max: number): x is number => typeof x === 'number' && Number.isSafeInteger(x) && x >= min && x <= max;
const ENDERECO = /^[0-9a-f]{32}$/;
const NOME_DO_ESPACO = /^[A-Za-z0-9_-]{8,64}$/;
const DOC = /^[A-Za-z0-9._-]{1,128}$/;
/** A tag de um capítulo: 16 letras hex minúsculas (8 bytes; RA-1/B3: nunca `p`, que é o planejamento em `c.p.<uuid>`). */
export const TAG_DE_CAPITULO = /^[0-9a-f]{16}$/;
const ESCOPO_CAP = /^cap:[0-9a-f]{16}$/;
/** Os escopos de um membro na entrada sem `arvore` (RA-1/B4): só `*`, `capa`, `plan` e `cap:<tag>`. */
const ESCOPO_DE_MEMBRO_X9 = /^(?:\*|capa|plan|cap:[0-9a-f]{16})$/;
/** Os escopos de um membro na entrada com `arvore` (B7): também `caps`. */
const ESCOPO_DE_MEMBRO = /^(?:\*|capa|plan|caps|cap:[0-9a-f]{16})$/;
/** Os escopos de uma chave entregue na entrada sem `arvore`: `abertos`, `capa`, `plan` e `cap:<tag>`. */
const ESCOPO_DE_CHAVE_X9 = /^(?:abertos|capa|plan|cap:[0-9a-f]{16})$/;
/** Os escopos de uma chave na entrada com `arvore` e no link (B7): também `caps`. */
const ESCOPO_DE_CHAVE = /^(?:abertos|capa|plan|caps|cap:[0-9a-f]{16})$/;
const TAG_CAP = TAG_DE_CAPITULO;

function escopoDeChaveValido(x: unknown, comArvore = true): x is string {
  return typeof x === 'string' && (comArvore ? ESCOPO_DE_CHAVE : ESCOPO_DE_CHAVE_X9).test(x);
}

function escoposValidos(x: unknown, comArvore: boolean): x is readonly string[] {
  if (!Array.isArray(x) || x.length < 1 || x.length > ESCOPOS_MAXIMO) return false;
  const regra = comArvore ? ESCOPO_DE_MEMBRO : ESCOPO_DE_MEMBRO_X9;
  const vistos = new Set<string>();
  for (const s of x) {
    if (typeof s !== 'string' || !regra.test(s) || vistos.has(s)) return false;
    vistos.add(s);
  }
  return true;
}

function escoposIguais(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((x, i) => x === b[i]);
}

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

function corpoDe(e: Omit<EntradaDeMembrosV1, 'assinatura'> | Omit<EntradaDeMembrosV2, 'assinatura'> | EntradaDeMembros): Uint8Array {
  const { assinatura: _, ...corpo } = e as EntradaDeMembros;
  return bytesCanonicos(corpo as never);
}

/** O SHA-256 do segredo do link (o `codigo` do convite). */
export function codigoDoSegredo(segredo: Uint8Array): string {
  return paraBase64url(sha256(segredo));
}

// ---------- escopos e árvore HKDF (X9) ----------

/**
 * O escopo ao qual pertence um documento (`docs/writer/PLANO.md` §15.2).
 * - `p.<uuid>` / `c.p.<uuid>` → `'plan'`
 * - `k.<tag>.<uuid>` / `c.<tag>.<uuid>` → `'cap:<tag>'`
 * - `<uuid>` / `c.<docHistoria>` → `'capa'`
 * - prefixo malformado (`k.`, `p.`, `c.`) → `null`.
 */
export function escopoDoDoc(doc: string): string | null {
  if (!DOC.test(doc)) return null;
  if (doc.startsWith('p.')) return doc.length > 2 ? 'plan' : null;
  if (doc.startsWith('c.p.')) return doc.length > 4 ? 'plan' : null;
  if (doc.startsWith('k.')) {
    const m = /^k\.([0-9a-f]{16})\.[A-Za-z0-9._-]+$/.exec(doc);
    return m ? `cap:${m[1]}` : null;
  }
  if (doc.startsWith('c.')) {
    const m = /^c\.([0-9a-f]{16})\.[A-Za-z0-9._-]+$/.exec(doc);
    if (m) return `cap:${m[1]}`;
    return /^c\.[A-Za-z0-9_-]+$/.test(doc) ? 'capa' : null;
  }
  return 'capa';
}

export function ehDocDeComentario(doc: string): boolean {
  return doc.startsWith('c.');
}

/**
 * O membro com `escopos` pode ver/acessar o `escopo` dado, considerando os capítulos `fechados`? `*` dá a capa, o
 * planejamento e todo capítulo aberto; `caps` (B7) dá todo capítulo aberto, também os que vierem; `cap:<tag>` explícito
 * dá o capítulo mesmo fechado. O administrador, que vê tudo, não passa por aqui (`podeVerDoc`, `papelNoDoc`).
 */
export function temAcessoAoEscopo(escopo: string, escopos: readonly string[], fechados: ReadonlySet<string>): boolean {
  if (escopos.includes(escopo)) return true;
  const capAberto = escopo.startsWith('cap:') && !fechados.has(escopo);
  if (escopos.includes('caps') && capAberto) return true;
  if (!escopos.includes('*')) return false;
  if (escopo === 'capa' || escopo === 'plan' || escopo === 'caps') return true;
  return capAberto;
}

/** Quem tem este papel e estes escopos vê o capítulo fechado `tag` (o administrador vê todos)? */
const veFechado = (m: { readonly papel: Papel; readonly escopos: readonly string[] | null }, tag: string): boolean => m.papel === 'admin' || (m.escopos?.includes(tag) ?? false);

/** O membro com `(papel, escopos)` pode ler o documento `doc`? O dono e o administrador (B7) leem todos. */
export function podeVerDoc(doc: string, papel: Papel | null, escopos: readonly string[] | null, fechados: ReadonlySet<string>): boolean {
  if (papel === null) return false;
  if (papel === 'dono' || escopos === null) return true;
  const escopo = escopoDoDoc(doc);
  if (escopo === null) return false;
  return papel === 'admin' || temAcessoAoEscopo(escopo, escopos, fechados);
}

/**
 * O membro com `(papel, escopos)` pode gravar atualizações no documento `doc`? Na `v: 2` (com `escopos`), o documento
 * `historia` (a capa sem `c.`: a ficha e o esqueleto dos capítulos) é só do dono e do administrador (B7): o escritor (o
 * Coautor) e o `editor` antigo, com qualquer escopo, só leem ali.
 */
export function podeEscreverDoc(doc: string, papel: Papel | null, escopos: readonly string[] | null, fechados: ReadonlySet<string>): boolean {
  if (!podeVerDoc(doc, papel, escopos, fechados)) return false;
  if (papel === 'dono' || papel === 'admin') return true;
  if (papel === 'leitor') return false;
  if (papel === 'comentador') return ehDocDeComentario(doc);
  if (escopos !== null && escopoDoDoc(doc) === 'capa' && !ehDocDeComentario(doc)) return false;
  return papel === 'editor' || papel === 'escritor';
}

export interface ChaveDeEscopo {
  readonly espaco: string;
  readonly escopo: string;
  readonly epoca: number;
  readonly chave: Uint8Array;
}

/** `K_abertos(e) = HKDF(segredo_g, "ekfrase/da-pessoa/v1", "espaco:" + espaco + ":abertos:" + e, 32)` (época >= 2²⁰). */
export function chaveAbertos(segredoDaGeracao: Uint8Array, espaco: string, epoca: number): Uint8Array {
  if (segredoDaGeracao.length !== 32) throw new RangeError('o segredo de uma geração tem 32 bytes');
  if (!NOME_DO_ESPACO.test(espaco)) throw new RangeError(`espaço inválido: "${espaco}"`);
  if (!inteiro(epoca, EPOCAS_POR_GERACAO, 0xffffffff) || geracaoDaEpoca(epoca) === null) throw new RangeError(`época compartilhada inválida: ${epoca}`);
  return hkdf(sha256, segredoDaGeracao, SAL_DA_PESSOA, utf8ToBytes(`espaco:${espaco}:abertos:${epoca}`), 32);
}

/** A árvore das chaves de uma época: 1 (X9-1) ou 2 (B7, com `K_caps`). */
export type Arvore = 1 | 2;

/**
 * Deriva `K_capa`, `K_plan` ou `K_cap(tag)` a partir de `K_abertos(e)`; na árvore 2 (B7), também `K_caps`, e o
 * capítulo sai de `K_caps`: `K_cap(tag, e) = HKDF(K_caps(e), "ekfrase/escopo/v1", "cap:" + tag)`.
 */
export function derivarDoEscopoAberto(kAbertos: Uint8Array, escopo: string, arvore: Arvore = 1): Uint8Array {
  if (kAbertos.length !== 32) throw new RangeError('K_abertos tem 32 bytes');
  if (escopo === 'capa' || escopo === 'plan') return hkdf(sha256, kAbertos, SAL_DO_ESCOPO, utf8ToBytes(escopo), 32);
  if (escopo === 'caps') {
    if (arvore !== 2) throw new RangeError('o escopo caps só existe na árvore 2');
    return hkdf(sha256, kAbertos, SAL_DO_ESCOPO, utf8ToBytes('caps'), 32);
  }
  if (!ESCOPO_CAP.test(escopo)) throw new RangeError(`escopo aberto inválido: "${escopo}"`);
  if (arvore === 2) return derivarDeCaps(hkdf(sha256, kAbertos, SAL_DO_ESCOPO, utf8ToBytes('caps'), 32), escopo);
  return hkdf(sha256, kAbertos, SAL_DO_ESCOPO, utf8ToBytes(escopo), 32);
}

/** Na árvore 2 (B7): `K_cap(tag, e) = HKDF(K_caps(e), "ekfrase/escopo/v1", "cap:" + tag)`. */
export function derivarDeCaps(kCaps: Uint8Array, escopo: string): Uint8Array {
  if (kCaps.length !== 32) throw new RangeError('K_caps tem 32 bytes');
  if (!ESCOPO_CAP.test(escopo)) throw new RangeError(`escopo de capítulo inválido: "${escopo}"`);
  return hkdf(sha256, kCaps, SAL_DO_ESCOPO, utf8ToBytes(escopo), 32);
}

/**
 * A chave do escopo `escopo` a partir de uma chave em mãos `de` da mesma época (B7; o que o membro e o administrador
 * fazem): a própria, ou derivada de `abertos` (capa, plan, caps na árvore 2, capítulo aberto) ou de `caps` (capítulo
 * aberto, árvore 2). `null` se não dá: outra época, outro espaço, ou um capítulo `fechado` (a chave dele não sai das abertas).
 */
export function derivarChaveDeEscopo(de: ChaveDeEscopo, escopo: string, arvore: Arvore, fechado = false): Uint8Array | null {
  if (de.escopo === escopo) return de.chave;
  if (fechado) return null;
  if (de.escopo === 'abertos') {
    if (escopo === 'abertos' || (escopo === 'caps' && arvore !== 2) || !escopoDeChaveValido(escopo)) return null;
    return derivarDoEscopoAberto(de.chave, escopo, arvore);
  }
  if (de.escopo === 'caps' && arvore === 2 && ESCOPO_CAP.test(escopo)) return derivarDeCaps(de.chave, escopo);
  return null;
}

/**
 * Sorteia a chave de um escopo numa época aberta por um administrador (B7, README §6.7): ele não tem o segredo do dono.
 * Numa época global, `abertos` e cada capítulo fechado; numa entrada `escopo`, o capítulo.
 */
export function sortearChaveDeEscopo(espaco: string, escopo: string, epoca: number): ChaveDeEscopo {
  if (!NOME_DO_ESPACO.test(espaco)) throw new RangeError(`espaço inválido: "${espaco}"`);
  if (escopo !== 'abertos' && !ESCOPO_CAP.test(escopo)) throw new RangeError(`só abertos ou um capítulo é sorteado: "${escopo}"`);
  if (!inteiro(epoca, EPOCAS_POR_GERACAO, 0xffffffff) || geracaoDaEpoca(epoca) === null) throw new RangeError(`época compartilhada inválida: ${epoca}`);
  return { espaco, escopo, epoca, chave: randomBytes(32) };
}

/** `K_cap_fechado(tag, e) = HKDF(segredo_g, "ekfrase/da-pessoa/v1", "espaco:" + espaco + ":cap:" + tag + ":" + e, 32)`. */
export function chaveDeCapituloFechado(segredoDaGeracao: Uint8Array, espaco: string, tag: string, epoca: number): Uint8Array {
  if (segredoDaGeracao.length !== 32) throw new RangeError('o segredo de uma geração tem 32 bytes');
  if (!NOME_DO_ESPACO.test(espaco)) throw new RangeError(`espaço inválido: "${espaco}"`);
  const limpa = tag.startsWith('cap:') ? tag.slice(4) : tag;
  if (!TAG_CAP.test(limpa)) throw new RangeError(`tag inválida: "${tag}"`);
  if (!inteiro(epoca, EPOCAS_POR_GERACAO, 0xffffffff) || geracaoDaEpoca(epoca) === null) throw new RangeError(`época compartilhada inválida: ${epoca}`);
  return hkdf(sha256, segredoDaGeracao, SAL_DA_PESSOA, utf8ToBytes(`espaco:${espaco}:cap:${limpa}:${epoca}`), 32);
}

/**
 * A chave de escopo do dono (`abertos`, `capa`, `plan`, `cap:<tag>` aberto ou fechado e, na árvore 2, `caps`) para a
 * época `epoca >= 2²⁰` que ele abriu (a sorteada por um administrador chega numa entrega).
 */
export function chaveDeEscopoDoDono(segredoDaGeracao: Uint8Array, espaco: string, escopo: string, epoca: number, fechado = false, arvore: Arvore = 1): ChaveDeEscopo {
  if (!escopoDeChaveValido(escopo, arvore === 2)) throw new RangeError(`escopo inválido: "${escopo}"`);
  if (fechado) {
    if (!ESCOPO_CAP.test(escopo)) throw new RangeError(`só capítulo pode ser fechado: "${escopo}"`);
    return { espaco, escopo, epoca, chave: chaveDeCapituloFechado(segredoDaGeracao, espaco, escopo, epoca) };
  }
  const kAbertos = chaveAbertos(segredoDaGeracao, espaco, epoca);
  if (escopo === 'abertos') return { espaco, escopo, epoca, chave: kAbertos };
  return { espaco, escopo, epoca, chave: derivarDoEscopoAberto(kAbertos, escopo, arvore) };
}

/** `K_doc(doc, e) = HKDF(K_escopo(e), "ekfrase/chave-doc-escopo/v1", doc + ":" + e, 32)`. */
export function chaveDoDocNoEscopo(kEscopo: Uint8Array, doc: string, epoca: number): ChaveDeDocumento {
  if (kEscopo.length !== 32) throw new RangeError('K_escopo tem 32 bytes');
  if (!DOC.test(doc)) throw new RangeError(`doc inválido: "${doc}"`);
  if (!inteiro(epoca, EPOCAS_POR_GERACAO, 0xffffffff)) throw new RangeError(`época inválida: ${epoca}`);
  return chaveDeDocumento(doc, epoca, hkdf(sha256, kEscopo, SAL_DO_DOC_ESCOPO, utf8ToBytes(`${doc}:${epoca}`), 32));
}

export function contextoDaEntregaDeEscopo(espaco: string, escopo: string, epoca: number): string {
  return `chave-escopo:${espaco}:${escopo}:${epoca}`;
}

/** Entrega a chave de um escopo (`v: 2`) para a pessoa da declaração de caixa; `null` se a declaração não vale. */
export function entregarEscopo(chave: ChaveDeEscopo, declaracao: unknown): EntregaV2 | null {
  const d = conferirDeclaracaoDeCaixa(declaracao);
  if (!d) return null;
  const ctx = contextoDaEntregaDeEscopo(chave.espaco, chave.escopo, chave.epoca);
  return { para: d.pessoa, escopo: chave.escopo, epoca: chave.epoca, geracao: d.geracao, caixa: paraBase64url(fecharCaixa(d.cifrar, ctx, chave.chave)) };
}

/** Entrega a chave de um escopo (`v: 2`) para a própria pessoa (no `aceita`). */
export function entregarEscopoParaMim(chave: ChaveDeEscopo, pessoa: string, geracao: number, publicaDaGeracao: Uint8Array): EntregaV2 {
  const ctx = contextoDaEntregaDeEscopo(chave.espaco, chave.escopo, chave.epoca);
  return { para: pessoa, escopo: chave.escopo, epoca: chave.epoca, geracao, caixa: paraBase64url(fecharCaixa(publicaDaGeracao, ctx, chave.chave)) };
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
 * usa vão `null` (ou a lista vazia). Com `campos.v === 2` (ou `montarEntradaV2`), monta uma entrada `v: 2`.
 */
export function montarEntrada(
  quem: Assinante,
  espaco: string,
  depois: { readonly n: number; readonly id: string } | null,
  acao: AcaoDeMembros,
  campos: CamposDaEntrada = {},
  quando: number = Date.now(),
): EntradaDeMembros {
  const base = {
    espaco,
    n: depois ? depois.n + 1 : 1,
    anterior: depois ? depois.id : '',
    quando,
    certificado: quem.certificado,
    pessoa: campos.pessoa ?? null,
    papel: campos.papel ?? null,
    sal: campos.sal ?? null,
    epoca: campos.epoca ?? null,
    codigo: campos.codigo ?? null,
    ate: campos.ate ?? null,
    alvo: campos.alvo ?? null,
    segredo: campos.segredo ?? null,
  };
  if (campos.v === 2) {
    const corpo: Omit<EntradaDeMembrosV2, 'assinatura'> = {
      v: 2,
      ...base,
      acao,
      escopos: campos.escopos ?? null,
      escopo: campos.escopo ?? null,
      fechado: campos.fechado ?? null,
      chaves: (campos.chaves ?? []) as readonly EntregaV2[],
      // B7: sem `arvore` nos campos, a entrada da X9-1 (20 campos, os casos congelados não mudam)
      ...(campos.arvore !== undefined ? { arvore: campos.arvore } : {}),
      ...(campos.marco !== undefined ? { marco: campos.marco } : {}),
      ...(campos.guarda !== undefined ? { guarda: campos.guarda } : {}),
    };
    return { ...corpo, assinatura: paraBase64url(assinar(quem.identidade, CONTEXTO_MEMBROS, corpoDe(corpo))) };
  }
  const corpo: Omit<EntradaDeMembrosV1, 'assinatura'> = {
    v: 1,
    ...base,
    acao: acao as AcaoDeMembrosV1,
    chaves: campos.chaves ?? [],
    ...(campos.marco !== undefined ? { marco: campos.marco } : {}),
    ...(campos.guarda !== undefined ? { guarda: campos.guarda } : {}),
  };
  return { ...corpo, assinatura: paraBase64url(assinar(quem.identidade, CONTEXTO_MEMBROS, corpoDe(corpo))) };
}

/** Atalho tipado para montar uma entrada `v: 2`. */
export function montarEntradaV2(
  quem: Assinante,
  espaco: string,
  depois: { readonly n: number; readonly id: string } | null,
  acao: AcaoDeMembros,
  campos: Omit<CamposDaEntrada, 'v'> = {},
  quando: number = Date.now(),
): EntradaDeMembrosV2 {
  return montarEntrada(quem, espaco, depois, acao, { ...campos, v: 2 }, quando) as EntradaDeMembrosV2;
}

/**
 * Monta uma entrada `v: 2` com o campo `arvore` (B7; é o que o app novo escreve sempre): `2` nas ações que abrem época,
 * `null` nas outras.
 */
export function montarEntradaComArvore(
  quem: Assinante,
  espaco: string,
  depois: { readonly n: number; readonly id: string } | null,
  acao: AcaoDeMembros,
  campos: Omit<CamposDaEntrada, 'v' | 'arvore'> = {},
  quando: number = Date.now(),
): EntradaDeMembrosV2 {
  return montarEntradaV2(quem, espaco, depois, acao, { ...campos, arvore: ACOES_QUE_ABREM_EPOCA.includes(acao) ? 2 : null }, quando);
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

/** Uma entrada lida, com quem a assinou, ou o erro dela. */
export type Lida = { readonly ok: true; readonly e: EntradaDeMembros; readonly autor: string; readonly autorPublicas: ChavesPublicas } | { readonly ok: false; readonly erro: ErroDosMembros };

function lerEntrega(x: unknown, versao: 1 | 2, comArvore: boolean): Entrega | null {
  const campos = versao === 2 ? CAMPOS_DA_ENTREGA_V2 : CAMPOS_DA_ENTREGA_V1;
  if (!ehObjeto(x) || !soEstes(x, campos)) return null;
  const minEpoca = versao === 2 ? EPOCAS_POR_GERACAO : 0;
  if (typeof x['para'] !== 'string' || !ENDERECO.test(x['para']) || !inteiro(x['epoca'], minEpoca, 0xffffffff) || geracaoDaEpoca(x['epoca']) === null || !inteiro(x['geracao'], 1, 1_000_000)) return null;
  if (versao === 2 && !escopoDeChaveValido(x['escopo'], comArvore)) return null;
  const c = x['caixa'];
  if (typeof c !== 'string' || c.length > CAIXA_MAXIMA || !doBase64url(c)) return null;
  return versao === 2 ? { para: x['para'], escopo: x['escopo'] as string, epoca: x['epoca'], geracao: x['geracao'], caixa: c } : { para: x['para'], epoca: x['epoca'], geracao: x['geracao'], caixa: c };
}

const USA_V1: Record<AcaoDeMembrosV1, readonly string[]> = {
  dono: ['pessoa', 'papel', 'sal', 'epoca'],
  convite: ['papel', 'codigo', 'ate'],
  cancela: ['alvo'],
  aceita: ['pessoa', 'papel', 'alvo', 'segredo', 'chaves'],
  papel: ['pessoa', 'papel', 'chaves'],
  sai: ['pessoa', 'epoca', 'chaves'],
  epoca: ['epoca', 'chaves'],
  marco: [],
  guarda: [],
};

const USA_V2: Record<AcaoDeMembros, readonly string[]> = {
  dono: ['pessoa', 'papel', 'sal', 'epoca'],
  convite: ['papel', 'escopos', 'codigo', 'ate'],
  cancela: ['alvo'],
  aceita: ['pessoa', 'papel', 'escopos', 'alvo', 'segredo', 'chaves'],
  papel: ['pessoa', 'papel', 'escopos', 'chaves'],
  sai: ['pessoa', 'epoca', 'chaves'],
  sair: ['pessoa'],
  epoca: ['epoca', 'chaves'],
  escopo: ['escopo', 'fechado', 'epoca', 'chaves'],
  marco: [],
  guarda: [],
};

/** Confere a forma, o certificado e a assinatura de uma entrada (sem olhar a lista). Nunca lança. */
export const lerEntrada = (x: unknown): Lida => ler(x, true);

function guardaValida(x: unknown): x is GuardaDoEspaco {
  return ehObjeto(x) && soEstes(x, ['no', 'vale']) && typeof x['no'] === 'string' && ENDERECO.test(x['no']) && typeof x['vale'] === 'boolean';
}

/** De quem é o certificado, sem conferir as assinaturas dele. */
function certificadoSemConferir(c: unknown): { readonly pessoa: string; readonly publicas: ChavesPublicas } | null {
  const pessoa = ehObjeto(c) ? publicasDoJson(c['pessoa']) : null;
  const publicas = ehObjeto(c) ? publicasDoJson(c['aparelho']) : null;
  return pessoa && publicas ? { pessoa: enderecoDe(pessoa), publicas } : null;
}

function ler(x: unknown, conferir: boolean): Lida {
  try {
    if (!ehObjeto(x)) return { ok: false, erro: 'formato' };
    const v = x['v'];
    if (v !== 1 && v !== 2) return { ok: false, erro: 'formato' };
    // B7: a entrada `v: 2` tem os 20 campos da X9-1 ou esses e o `arvore`
    const comArvore = v === 2 && Object.prototype.hasOwnProperty.call(x, 'arvore');
    const acao = x['acao'];
    const comMarco = acao === 'marco';
    const comGuarda = acao === 'guarda';
    if ((comMarco || comGuarda) && v === 2 && !comArvore) return { ok: false, erro: 'formato' };
    const nomes: readonly string[] =
      v === 1
        ? comMarco ? CAMPOS_V1_MARCO : comGuarda ? CAMPOS_V1_GUARDA : CAMPOS_V1
        : comMarco ? CAMPOS_V2_MARCO : comGuarda ? CAMPOS_V2_GUARDA : comArvore ? CAMPOS_V2_ARVORE : CAMPOS_V2;
    if (!soEstes(x, nomes)) return { ok: false, erro: 'formato' };
    if (comMarco && !lerMarco(x['marco'])) return { ok: false, erro: 'formato' };
    if (comGuarda && !guardaValida(x['guarda'])) return { ok: false, erro: 'formato' };
    const acoes = v === 2 ? (ACOES_DE_MEMBROS as readonly string[]) : (ACOES_DE_MEMBROS_V1 as readonly string[]);
    if (typeof acao !== 'string' || !acoes.includes(acao)) return { ok: false, erro: 'formato' };
    if (comArvore && x['arvore'] !== ((ACOES_QUE_ABREM_EPOCA as readonly string[]).includes(acao) ? 2 : null)) return { ok: false, erro: 'formato' };
    if (typeof x['espaco'] !== 'string' || !NOME_DO_ESPACO.test(x['espaco']) || !inteiro(x['n'], 1, ENTRADAS_MAXIMO) || !inteiro(x['quando'], 0, Number.MAX_SAFE_INTEGER)) return { ok: false, erro: 'formato' };
    if (typeof x['anterior'] !== 'string' || (x['n'] === 1 ? x['anterior'] !== '' : !b64uCom(x['anterior'], 32))) return { ok: false, erro: 'formato' };
    const pessoa = x['pessoa'] === null ? null : publicasDoJson(x['pessoa']);
    if (x['pessoa'] !== null && !pessoa) return { ok: false, erro: 'formato' };
    const papel = x['papel'];
    const papeisValidos =
      v === 1 ? ['dono', 'editor', 'leitor'] : comArvore ? ['dono', 'admin', 'editor', 'escritor', 'comentador', 'leitor'] : ['dono', 'editor', 'escritor', 'comentador', 'leitor'];
    if (papel !== null && !papeisValidos.includes(papel as string)) return { ok: false, erro: 'formato' };
    if (v === 2) {
      if (x['escopos'] !== null && !escoposValidos(x['escopos'], comArvore)) return { ok: false, erro: 'formato' };
      if (x['escopo'] !== null && (typeof x['escopo'] !== 'string' || !ESCOPO_CAP.test(x['escopo']))) return { ok: false, erro: 'formato' };
      if (x['fechado'] !== null && typeof x['fechado'] !== 'boolean') return { ok: false, erro: 'formato' };
    }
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
      const l = lerEntrega(c, v, comArvore);
      if (!l) return { ok: false, erro: 'formato' };
      chaves.push(l);
    }
    const assinatura = b64uCom(x['assinatura'], 64);
    if (!assinatura) return { ok: false, erro: 'formato' };
    const campos = v === 2 ? USA_V2[acao as AcaoDeMembros] : USA_V1[acao as AcaoDeMembrosV1];
    const opcionais =
      v === 2
        ? (['pessoa', 'papel', 'escopos', 'escopo', 'fechado', 'sal', 'epoca', 'codigo', 'ate', 'alvo', 'segredo'] as const)
        : (['pessoa', 'papel', 'sal', 'epoca', 'codigo', 'ate', 'alvo', 'segredo'] as const);
    for (const c of opcionais) {
      if (campos.includes(c) !== (x[c] !== null)) return { ok: false, erro: 'formato' };
    }
    if (!campos.includes('chaves') && chaves.length > 0) return { ok: false, erro: 'formato' };
    if ((acao === 'dono') !== (x['n'] === 1)) return { ok: false, erro: 'formato' };
    if (acao === 'dono' && papel !== 'dono') return { ok: false, erro: 'formato' };
    if (acao !== 'dono' && papel === 'dono') return { ok: false, erro: 'formato' };
    const conferido = conferir ? conferirCertificado(x['certificado']) : null;
    const cert = conferido ? (conferido.ok ? conferido : null) : certificadoSemConferir(x['certificado']);
    if (!cert) return { ok: false, erro: 'certificado' };
    const e = { ...(x as unknown as EntradaDeMembros), chaves } as EntradaDeMembros;
    let corpo: Uint8Array;
    try {
      corpo = corpoDe(e);
    } catch {
      return { ok: false, erro: 'formato' };
    }
    if (corpo.length > (comMarco ? ENTRADA_COM_MARCO_BYTES : ENTRADA_BYTES)) return { ok: false, erro: 'formato' };
    if (conferir && !conferirAssinatura(cert.publicas.assinar, CONTEXTO_MEMBROS, corpo, assinatura)) return { ok: false, erro: 'assinatura' };
    return { ok: true, e, autor: cert.pessoa, autorPublicas: cert.publicas };
  } catch {
    return { ok: false, erro: 'formato' };
  }
}

interface EstadoMutavel {
  versao: 1 | 2;
  espaco: string;
  dono: { endereco: string; publicas: ChavesPublicas };
  sal: string;
  membros: Map<string, MembroDoEspaco>;
  saidas: Map<string, SaidaDoEspaco>;
  marcosDeCapitulo: Map<string, TabelaDoMarco>;
  guardas: Set<string>;
  jaEscreveram: Set<string>;
  epocas: number[];
  epocasGlobais: number[];
  fechados: Set<string>;
  epocasDeEscopo: Map<string, Array<{ epoca: number; fechado: boolean }>>;
  convites: Map<number, ConviteDoEspaco>;
  entregas: Entrega[];
  ultimo: { n: number; id: string };
  comArvore: boolean;
  epocasArvore2: Set<number>;
  epocasSorteadas: Set<number>;
}

const atualDe = (s: { epocas: readonly number[] }) => s.epocas[s.epocas.length - 1] as number;
const ultimaGlobalDe = (s: { epocasGlobais: readonly number[]; epocas: readonly number[] }) => s.epocasGlobais[s.epocasGlobais.length - 1] ?? atualDe(s);

/**
 * O membro `m` (papel e escopos) pode receber a chave do escopo `escopoDaChave`, com os capítulos `fechados`? O
 * administrador (B7) recebe todas, também as dos capítulos fechados; `abertos` é de quem tem `*`; `caps`, de quem tem
 * `*` ou `caps`.
 */
function podeReceberChave(escopoDaChave: string, m: { readonly papel: Papel; readonly escopos: readonly string[] | null }, fechados: ReadonlySet<string>): boolean {
  if (!m.escopos) return false;
  if (m.papel === 'admin') return true;
  if (escopoDaChave === 'abertos') return m.escopos.includes('*');
  return temAcessoAoEscopo(escopoDaChave, m.escopos, fechados);
}

/** A árvore das chaves da época `epoca` do espaço (B7): 2 se a entrada que a abriu tinha `arvore: 2`. */
export function arvoreDaEpoca(estado: Pick<EstadoDosMembros, 'epocasArvore2'>, epoca: number): Arvore {
  return estado.epocasArvore2.has(epoca) ? 2 : 1;
}

/** A pessoa cuida da lista (B7: o dono ou um administrador ativo)? */
export function cuidaDaLista(estado: EstadoDosMembros, pessoa: string): boolean {
  return pessoa === estado.dono.endereco || (estado.versao === 2 && estado.membros.get(pessoa)?.papel === 'admin');
}

function registrarFechadosNaEpoca(s: EstadoMutavel, epoca: number): void {
  for (const tag of s.fechados) {
    const h = s.epocasDeEscopo.get(tag) ?? [];
    h.push({ epoca, fechado: true });
    s.epocasDeEscopo.set(tag, h);
  }
}

/**
 * Aplica uma entrada já lida ao estado (as regras da especificação §3, §6.2 e §6.7), ou diz por que não cabe. `estado`
 * `null` = a lista vazia (só cabe a `dono`).
 */
function aplicar(s: EstadoMutavel | null, l: Extract<Lida, { ok: true }>, espaco: string): EstadoMutavel | ErroDosMembros {
  const { e, autor } = l;
  const comArvore = e.v === 2 && e.arvore !== undefined;
  if (e.espaco !== espaco) return 'ordem';
  if (!s) {
    if (e.n !== 1 || e.anterior !== '') return 'ordem';
    const pessoa = publicasDoJson(e.pessoa) as ChavesPublicas;
    const endereco = enderecoDe(pessoa);
    if (endereco !== autor) return 'quem';
    if (nomeDoEspacoDe(endereco, e.sal as string) !== espaco) return 'regra';
    if (e.v === 2 && (e.epoca as number) < EPOCAS_POR_GERACAO) return 'regra';
    return {
      versao: e.v,
      espaco,
      dono: { endereco, publicas: pessoa },
      sal: e.sal as string,
      membros: new Map(),
      saidas: new Map(),
      marcosDeCapitulo: new Map(),
      guardas: new Set(),
      jaEscreveram: new Set(),
      epocas: [e.epoca as number],
      epocasGlobais: [e.epoca as number],
      fechados: new Set(),
      epocasDeEscopo: new Map(),
      convites: new Map(),
      entregas: [],
      ultimo: { n: 1, id: idDaEntrada(e) },
      comArvore,
      epocasArvore2: new Set(comArvore ? [e.epoca as number] : []),
      epocasSorteadas: new Set(),
    };
  }
  if (e.n !== s.ultimo.n + 1 || e.anterior !== s.ultimo.id) return 'ordem';
  if (e.v !== s.versao) return 'regra';
  // B7: depois da primeira entrada com `arvore`, toda entrada da lista o tem
  if (s.comArvore && !comArvore) return 'regra';
  const doDono = autor === s.dono.endereco;
  // B7: o administrador ativo cuida da lista como o dono, menos do dono e dos outros administradores
  const doAdmin = !doDono && s.versao === 2 && s.membros.get(autor)?.papel === 'admin';
  const cuida = doDono || doAdmin;
  const pessoa = e.pessoa ? (publicasDoJson(e.pessoa) as ChavesPublicas) : null;
  const alvoDe = pessoa ? enderecoDe(pessoa) : null;
  const atual = atualDe(s);
  const papeisDeConvite = e.v === 1 ? PAPEIS_DE_CONVITE : comArvore ? PAPEIS_DE_CONVITE_V2 : PAPEIS_DE_CONVITE_X9;
  const chavesPara = (podem: (para: string, ch: Entrega) => boolean, epoca?: number) =>
    e.chaves.every((c) => podem(c.para, c) && (epoca === undefined || c.epoca === epoca));
  // B7: a chave `caps` só existe numa época global da árvore 2 (a que esta entrada abre, ou uma de antes)
  const abreGlobal = e.acao === 'sai' || e.acao === 'epoca';
  const capsNaEpoca = (ep: number) => (s.epocasGlobais.includes(ep) && s.epocasArvore2.has(ep)) || (comArvore && abreGlobal && ep === e.epoca);
  if (e.v === 2 && e.chaves.some((c) => (c as EntregaV2).escopo === 'caps' && !capsNaEpoca(c.epoca))) return 'regra';
  // B7: fora das entradas que abrem época, uma entrega só cita uma época que já existe para o escopo dela. Uma época
  // futura ficaria como a de agora no aparelho de quem recebe, e um administrador removido leria o que viesse depois.
  const existeNoEscopo = (c: Entrega) =>
    s.epocasGlobais.includes(c.epoca) || (s.epocasDeEscopo.get((c as EntregaV2).escopo) ?? []).some((h) => h.epoca === c.epoca);
  if (comArvore && !ACOES_QUE_ABREM_EPOCA.includes(e.acao) && !e.chaves.every(existeNoEscopo)) return 'regra';
  /** Os escopos de quem entra ou muda cabem? (B7: o administrador só com `['*']`; o `caps` só com a época global da árvore 2) */
  const escoposCabem = (papel: Papel, escopos: readonly string[]) => {
    if (papel === 'admin' && !(escopos.length === 1 && escopos[0] === '*')) return false;
    return !escopos.includes('caps') || arvoreDaEpoca(s, ultimaGlobalDe(s)) === 2;
  };
  /**
   * B7: numa época sorteada, cada chave sorteada (`abertos` e as dos fechados, ou a do capítulo) vai também ao dono e ao
   * administrador que assina: a entrega a ele é o que mostra ao `rotacoesPendentes` que ele tem a chave, se for rebaixado.
   */
  const entregaAoDonoEAQuemAssina = (escopos: readonly string[]) =>
    [s.dono.endereco, autor].every((para) =>
      escopos.every((esc) => e.chaves.some((c) => c.para === para && (c as EntregaV2).escopo === esc && c.epoca === e.epoca)),
    );
  /** Quem recebe uma chave da época nova (`v: 2`): o dono, só na época sorteada; um membro que pode (`fora` = quem sai). */
  const recebeNaEpoca = (p: string, ch: Entrega, fechados: ReadonlySet<string>, fora?: string) => {
    if (p === s.dono.endereco) return doAdmin;
    if (p === fora) return false;
    const m = s.membros.get(p);
    return !!m && podeReceberChave((ch as EntregaV2).escopo, m, fechados);
  };
  const abrirEpoca = (epoca: number, global: boolean) => {
    s.epocas.push(epoca);
    if (global) s.epocasGlobais.push(epoca);
    if (comArvore) s.epocasArvore2.add(epoca);
    if (doAdmin) s.epocasSorteadas.add(epoca);
  };
  const ultimo = { n: e.n, id: idDaEntrada(e) };
  /**
   * B7-3: quem deixa de ser administrador (tirado, rebaixado ou por conta própria) leva junto os convites abertos que fez.
   * Sem isto, ele guardava um link feito por ele, voltava com o papel que quisesse e recebia as chaves novas.
   */
  const cairConvitesDe = (quem: string) => {
    for (const c of [...s.convites.values()]) if (c.autor === quem && !c.usado && !c.cancelado) s.convites.set(c.n, { ...c, cancelado: true });
  };
  /** Quem sai fica sem marco até a entrada `marco` seguinte. */
  const registrarSaida = (m: MembroDoEspaco, epoca: number) =>
    s.saidas.set(m.endereco, { papel: m.papel, escopos: m.escopos, epoca, publicas: m.publicas, marco: null });
  switch (e.acao) {
    case 'dono':
      return 'ordem';
    case 'convite': {
      if (!cuida) return 'quem';
      if (e.papel === 'admin' && !doDono) return 'quem';
      if (!papeisDeConvite.includes(e.papel as Papel)) return 'regra';
      if (e.v === 2 && !escoposCabem(e.papel as Papel, e.escopos as readonly string[])) return 'regra';
      s.convites.set(e.n, {
        n: e.n,
        autor,
        papel: e.papel as Papel,
        escopos: e.v === 2 ? [...(e.escopos as readonly string[])] : null,
        codigo: e.codigo as string,
        ate: e.ate as number,
        usado: null,
        cancelado: false,
      });
      break;
    }
    case 'cancela': {
      if (!cuida) return 'quem';
      const c = s.convites.get(e.alvo as number);
      if (!c || c.usado || c.cancelado) return 'regra';
      if (c.papel === 'admin' && !doDono) return 'quem';
      s.convites.set(c.n, { ...c, cancelado: true });
      break;
    }
    case 'aceita': {
      const c = s.convites.get(e.alvo as number);
      if (!c || c.usado || c.cancelado || e.quando > c.ate) return 'regra';
      if (codigoDoSegredo(b64uCom(e.segredo, 32) as Uint8Array) !== c.codigo) return 'regra';
      if (alvoDe !== autor) return 'quem';
      if (alvoDe === s.dono.endereco || s.membros.has(alvoDe) || e.papel !== c.papel) return 'regra';
      // X13-7: quem guarda sem ler não vira quem lê com a mesma chave
      if (s.guardas.has(alvoDe)) return 'regra';
      if (e.v === 2) {
        const escopos = e.escopos as readonly string[];
        if (!c.escopos || !escoposIguais(escopos, c.escopos)) return 'regra';
        if (!escoposCabem(c.papel, escopos)) return 'regra';
        const quem = { papel: c.papel, escopos };
        if (!chavesPara((p, ch) => p === alvoDe && podeReceberChave((ch as EntregaV2).escopo, quem, s.fechados))) return 'regra';
      } else if (!chavesPara((p) => p === alvoDe)) {
        return 'regra';
      }
      s.convites.set(c.n, { ...c, usado: alvoDe });
      s.membros.set(alvoDe, {
        endereco: alvoDe,
        publicas: pessoa as ChavesPublicas,
        papel: c.papel,
        escopos: e.v === 2 ? [...(e.escopos as readonly string[])] : null,
        n: e.n,
      });
      s.entregas.push(...e.chaves);
      break;
    }
    case 'papel': {
      if (!cuida) return 'quem';
      const m = alvoDe ? s.membros.get(alvoDe) : undefined;
      if (!m) return 'regra';
      const novo = e.papel as Papel;
      if (e.v === 2) {
        const escopos = e.escopos as readonly string[];
        const igual = novo === m.papel && m.escopos !== null && escoposIguais(escopos, m.escopos);
        // B7: só o dono faz, muda ou rebaixa um administrador; outro administrador só completa as chaves dele (nada muda)
        if (!doDono && (m.papel === 'admin' || novo === 'admin') && !(igual && novo === 'admin')) return 'quem';
        // B7: o `editor` antigo fica como está (a entrada só completa as chaves); um `editor` novo não entra
        if (!papeisDeConvite.includes(novo) && !(comArvore && novo === 'editor' && igual)) return 'regra';
        if (!escoposCabem(novo, escopos)) return 'regra';
        const quem = { papel: novo, escopos };
        if (!chavesPara((p, ch) => p === alvoDe && podeReceberChave((ch as EntregaV2).escopo, quem, s.fechados))) return 'regra';
        // X13-6: o marco de um capítulo fechado não conta o que escreveu depois quem tinha acesso a ele; quem o perde agora pede outro
        for (const tag of [...s.marcosDeCapitulo.keys()]) if (veFechado(m, tag) && !veFechado(quem, tag)) s.marcosDeCapitulo.delete(tag);
        s.membros.set(m.endereco, { ...m, papel: novo, escopos: [...escopos], n: e.n });
        if (m.papel === 'admin' && novo !== 'admin') cairConvitesDe(m.endereco);
      } else {
        if (!papeisDeConvite.includes(novo)) return 'regra';
        if (!chavesPara((p) => p === alvoDe)) return 'regra';
        s.membros.set(m.endereco, { ...m, papel: novo, n: e.n });
      }
      s.entregas.push(...e.chaves);
      break;
    }
    case 'sai': {
      if (!cuida) return 'quem';
      const m = alvoDe ? s.membros.get(alvoDe) : undefined;
      if (!m) return 'regra';
      if (m.papel === 'admin' && !doDono) return 'quem';
      if ((e.epoca as number) <= atual) return 'regra';
      if (e.v === 2) {
        if (!chavesPara((p, ch) => recebeNaEpoca(p, ch, s.fechados, m.endereco), e.epoca as number)) return 'regra';
        if (doAdmin && !entregaAoDonoEAQuemAssina(['abertos', ...s.fechados])) return 'regra';
      } else if (!chavesPara((p) => p !== m.endereco && s.membros.has(p), e.epoca as number)) {
        return 'regra';
      }
      s.membros.delete(m.endereco);
      cairConvitesDe(m.endereco);
      registrarSaida(m, e.epoca as number);
      abrirEpoca(e.epoca as number, true);
      if (e.v === 2) registrarFechadosNaEpoca(s, e.epoca as number);
      s.entregas.push(...e.chaves);
      break;
    }
    case 'sair': {
      if (alvoDe !== autor) return 'quem';
      const m = alvoDe ? s.membros.get(alvoDe) : undefined;
      if (!m || alvoDe === s.dono.endereco) return 'regra';
      s.membros.delete(m.endereco);
      cairConvitesDe(m.endereco);
      registrarSaida(m, atual + 1);
      break;
    }
    case 'epoca': {
      if (!cuida) return 'quem';
      if ((e.epoca as number) <= atual) return 'regra';
      if (e.v === 2) {
        if (!chavesPara((p, ch) => recebeNaEpoca(p, ch, s.fechados), e.epoca as number)) return 'regra';
        if (doAdmin && !entregaAoDonoEAQuemAssina(['abertos', ...s.fechados])) return 'regra';
      } else if (!chavesPara((p) => s.membros.has(p), e.epoca as number)) {
        return 'regra';
      }
      abrirEpoca(e.epoca as number, true);
      if (e.v === 2) registrarFechadosNaEpoca(s, e.epoca as number);
      s.entregas.push(...e.chaves);
      break;
    }
    case 'escopo': {
      if (!cuida) return 'quem';
      if (e.v !== 2 || (e.epoca as number) <= atual) return 'regra';
      const tag = e.escopo as string;
      const fechado = e.fechado as boolean;
      const depois = new Set(s.fechados);
      if (fechado) depois.add(tag);
      else depois.delete(tag);
      if (!chavesPara((p, ch) => (ch as EntregaV2).escopo === tag && recebeNaEpoca(p, ch, depois), e.epoca as number)) return 'regra';
      if (doAdmin && !entregaAoDonoEAQuemAssina([tag])) return 'regra';
      s.fechados = depois;
      // aberto, o marco dele acaba; fechado de novo sem ter aberto, o de antes continua certo
      if (!fechado) s.marcosDeCapitulo.delete(tag);
      abrirEpoca(e.epoca as number, false);
      const h = s.epocasDeEscopo.get(tag) ?? [];
      h.push({ epoca: e.epoca as number, fechado });
      s.epocasDeEscopo.set(tag, h);
      s.entregas.push(...e.chaves);
      break;
    }
    case 'marco': {
      if (!cuida) return 'quem';
      const falta = faltaMarco(s);
      if (falta.pessoas.length === 0 && falta.capitulos.length === 0) return 'regra';
      const tabela = tabelaDoMarco(e.marco ?? []);
      for (const p of falta.pessoas) s.saidas.set(p, { ...(s.saidas.get(p) as SaidaDoEspaco), marco: tabela });
      for (const tag of falta.capitulos) s.marcosDeCapitulo.set(tag, tabela);
      break;
    }
    case 'guarda': {
      // X13-7: só o dono diz quem guarda o que é dele. O nó não é membro, e a chave de ninguém muda
      if (!doDono) return 'quem';
      const { no, vale } = e.guarda as GuardaDoEspaco;
      if (s.guardas.has(no) === vale) return 'regra';
      if (vale && (no === s.dono.endereco || s.membros.has(no) || s.guardas.size >= GUARDAS_MAXIMO)) return 'regra';
      if (vale) s.guardas.add(no);
      else s.guardas.delete(no);
      break;
    }
  }
  if ((e.acao === 'aceita' || e.acao === 'papel') && alvoDe && PAPEIS_QUE_ESCREVEM.has(e.papel as Papel)) s.jaEscreveram.add(alvoDe);
  if (comArvore) s.comArvore = true;
  s.ultimo = ultimo;
  return s;
}

/**
 * Confere a lista inteira (as entradas em ordem) do espaço. Vazia: `{ok: true, estado: null}` (o espaço é só do dono, como
 * na X6, parte 1). Uma entrada que não confere para tudo: `{ok: false, erro, n}` (quem lê não usa uma lista com buraco).
 */
export const lerRegistro = (espaco: string, entradas: readonly unknown[]): RegistroLido => lerLista(espaco, entradas, true);

/**
 * A mesma leitura, sem refazer as assinaturas: só para o SERVIDOR reler o que ele mesmo conferiu ao guardar (uma lista de 1000
 * entradas levaria uns 15 s). O aparelho nunca usa esta: para ele o servidor não é de confiança.
 */
export const relerRegistroGuardado = (espaco: string, entradas: readonly unknown[]): RegistroLido => lerLista(espaco, entradas, false);

function lerLista(espaco: string, entradas: readonly unknown[], conferir: boolean): RegistroLido {
  if (!NOME_DO_ESPACO.test(espaco) || entradas.length > ENTRADAS_MAXIMO) return { ok: false, erro: 'formato', n: 0 };
  let s: EstadoMutavel | null = null;
  for (let i = 0; i < entradas.length; i++) {
    const l = ler(entradas[i], conferir);
    if (!l.ok) return { ok: false, erro: l.erro, n: i + 1 };
    const r = aplicar(s, l, espaco);
    if (typeof r === 'string') return { ok: false, erro: r, n: i + 1 };
    s = r;
  }
  return { ok: true, estado: s ? congelar(s) : null };
}

/** A entrada nova cabe no fim da lista? (o que o servidor confere antes de guardar) */
export function cabeNoRegistro(estado: EstadoDosMembros | null, espaco: string, entrada: unknown): { readonly ok: true; readonly estado: EstadoDosMembros; readonly autor: string } | { readonly ok: false; readonly erro: ErroDosMembros } {
  return cabeALida(estado, espaco, lerEntrada(entrada));
}

/** O mesmo, com a entrada que o `lerEntrada` já leu. */
export function cabeALida(estado: EstadoDosMembros | null, espaco: string, l: Lida): ReturnType<typeof cabeNoRegistro> {
  if (!l.ok) return l;
  const r = aplicar(estado ? descongelar(estado) : null, l, espaco);
  return typeof r === 'string' ? { ok: false, erro: r } : { ok: true, estado: congelar(r), autor: l.autor };
}

function congelar(s: EstadoMutavel): EstadoDosMembros {
  const epocasDeEscopo = new Map<string, readonly { readonly epoca: number; readonly fechado: boolean }[]>();
  for (const [k, v] of s.epocasDeEscopo) epocasDeEscopo.set(k, v.map((x) => ({ ...x })));
  return {
    versao: s.versao,
    espaco: s.espaco,
    dono: s.dono,
    sal: s.sal,
    membros: new Map(s.membros),
    saidas: new Map(s.saidas),
    marcosDeCapitulo: new Map(s.marcosDeCapitulo),
    guardas: new Set(s.guardas),
    jaEscreveram: new Set(s.jaEscreveram),
    epocas: [...s.epocas],
    epocasGlobais: [...s.epocasGlobais],
    fechados: new Set(s.fechados),
    epocasDeEscopo,
    convites: new Map(s.convites),
    entregas: [...s.entregas],
    ultimo: s.ultimo,
    atual: atualDe(s),
    comArvore: s.comArvore,
    epocasArvore2: new Set(s.epocasArvore2),
    epocasSorteadas: new Set(s.epocasSorteadas),
  };
}

function descongelar(s: EstadoDosMembros): EstadoMutavel {
  const epocasDeEscopo = new Map<string, Array<{ epoca: number; fechado: boolean }>>();
  for (const [k, v] of s.epocasDeEscopo) epocasDeEscopo.set(k, v.map((x) => ({ ...x })));
  return {
    versao: s.versao,
    espaco: s.espaco,
    dono: s.dono,
    sal: s.sal,
    membros: new Map(s.membros),
    saidas: new Map(s.saidas),
    marcosDeCapitulo: new Map(s.marcosDeCapitulo),
    guardas: new Set(s.guardas),
    jaEscreveram: new Set(s.jaEscreveram),
    epocas: [...s.epocas],
    epocasGlobais: [...s.epocasGlobais],
    fechados: new Set(s.fechados),
    epocasDeEscopo,
    convites: new Map(s.convites),
    entregas: [...s.entregas],
    ultimo: s.ultimo,
    comArvore: s.comArvore,
    epocasArvore2: new Set(s.epocasArvore2),
    epocasSorteadas: new Set(s.epocasSorteadas),
  };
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

function fechadoNaEpoca(estado: EstadoDosMembros, escopo: string, epoca?: number): boolean {
  if (epoca === undefined) return estado.fechados.has(escopo);
  const hist = estado.epocasDeEscopo.get(escopo);
  if (!hist) return false;
  let fechado = false;
  for (const h of hist) {
    if (h.epoca <= epoca) fechado = h.fechado;
    else break;
  }
  return fechado;
}

/**
 * O papel da pessoa num documento específico (`PorteiroDoEspaco` na `v: 2` e na `v: 1`):
 * - na `v: 1`, delega para `papelNoEspaco`;
 * - na `v: 2`, confere o escopo do documento na época do envelope; o administrador (B7) é `'admin'` em todo documento
 *   válido, também nos capítulos fechados;
 * - o `editor` antigo da `v: 2` vale como `'escritor'` (B7: o editor deixou de existir no Writer, e o Coautor não faz base);
 * - o `escritor` (e o `editor` antigo), com qualquer escopo, é `'leitor'` no `historia` (a capa sem `c.`: a ficha e o
 *   esqueleto dos capítulos), que só o dono e o administrador escrevem (B7);
 * - o `comentador` só é `comentador` nos documentos `c.*` (comentários e conversa); nos de texto (capa, planejamento,
 *   capítulo, cena) é `'leitor'`, para que nem um app que abra o texto com `PAPEIS_QUE_COMENTAM` deixe ele escrever (RA-1/B5).
 */
export function papelNoDoc(estado: EstadoDosMembros, pessoa: string, doc: string, epoca?: number): Papel | null {
  if (estado.versao === 1) return papelNoEspaco(estado, pessoa, epoca);
  if (pessoa === estado.dono.endereco) return 'dono';
  const m = estado.membros.get(pessoa);
  const s = !m && epoca !== undefined ? estado.saidas.get(pessoa) : undefined;
  const ativo = m ?? (s && epoca !== undefined && epoca < s.epoca ? s : undefined);
  if (!ativo || !ativo.escopos) return null;
  const escopo = escopoDoDoc(doc);
  if (escopo === null) return null;
  if (ativo.papel === 'admin') return 'admin';
  const fechados = fechadoNaEpoca(estado, escopo, epoca) ? new Set([escopo]) : new Set<string>();
  if (!temAcessoAoEscopo(escopo, ativo.escopos, fechados)) return null;
  if (ativo.papel === 'comentador' && !ehDocDeComentario(doc)) return 'leitor';
  const papel: Papel = ativo.papel === 'editor' ? 'escritor' : ativo.papel;
  if (papel === 'escritor' && escopo === 'capa' && !ehDocDeComentario(doc)) return 'leitor';
  return papel;
}

// ---------- o marco da saída (X13-6) ----------

/** Quem está fora e os capítulos fechados que ainda não têm marco (em ordem): o que a próxima entrada `marco` cobre. */
export function faltaMarco(estado: Pick<EstadoDosMembros, 'membros' | 'saidas' | 'fechados' | 'marcosDeCapitulo'>): { readonly pessoas: readonly string[]; readonly capitulos: readonly string[] } {
  return {
    pessoas: [...estado.saidas].filter(([p, x]) => !x.marco && !estado.membros.has(p)).map(([p]) => p).sort(),
    capitulos: [...estado.fechados].filter((tag) => !estado.marcosDeCapitulo.has(tag)).sort(),
  };
}

/**
 * As cadeias que a próxima entrada `marco` tem de contar? As de quem saiu sem marco, em todo documento, e, nos documentos de um
 * capítulo fechado sem marco, as de todos menos o dono (quem hoje tem acesso a ele pode perdê-lo depois).
 */
export function contaNoMarco(estado: EstadoDosMembros, falta: ReturnType<typeof faltaMarco>, pessoa: string, doc: string): boolean {
  if (pessoa === estado.dono.endereco) return false;
  if (falta.pessoas.includes(pessoa)) return true;
  const escopo = estado.versao === 2 ? escopoDoDoc(doc) : null;
  return escopo !== null && falta.capitulos.includes(escopo);
}

/**
 * Até onde vale o que um aparelho desta pessoa escreveu no documento; `null` = não há limite. Há limite só para quem está fora
 * agora: quem saiu do espaço, e quem é membro mas não tem acesso ao capítulo fechado. Quem volta (um convite novo, o capítulo
 * reaberto, o acesso dado por nome) escreve de novo sem limite, porque voltou a ser de confiança.
 */
export function limiteDe(estado: EstadoDosMembros, pessoa: string, aparelho: string, doc: string): Limite | null {
  if (pessoa === estado.dono.endereco) return null;
  const m = estado.membros.get(pessoa);
  const saida = m ? undefined : estado.saidas.get(pessoa);
  let tabela: TabelaDoMarco | null | undefined = saida?.marco;
  if (!tabela && estado.versao === 2) {
    const escopo = escopoDoDoc(doc);
    const quem = m ?? saida;
    const doCapitulo = escopo === null ? undefined : estado.marcosDeCapitulo.get(escopo);
    if (doCapitulo && quem && !veFechado(quem, escopo as string)) tabela = doCapitulo;
  }
  return tabela ? limiteNoMarco(tabela, estado.espaco, doc, aparelho) : null;
}

/** A época atual usada para cifrar documentos de um escopo (`abertos`, `capa`, `plan` e `caps`: a global). */
export function epocaAtualDoEscopo(estado: EstadoDosMembros, escopo: string): number {
  const global = estado.epocasGlobais[estado.epocasGlobais.length - 1] ?? estado.atual;
  if (estado.versao === 1 || escopo === 'abertos' || escopo === 'capa' || escopo === 'plan' || escopo === 'caps') return global;
  const hist = estado.epocasDeEscopo.get(escopo);
  const ult = hist?.[hist.length - 1]?.epoca ?? 0;
  return Math.max(global, ult);
}

/**
 * Há ex-membro que saiu por conta própria (`sair`) e ainda não teve época **global** nova aberta pelo dono? Compara com
 * `epocasGlobais`, não com `atual`: uma entrada `escopo` (fechar ou abrir um capítulo) passa o `atual` sem trocar o
 * `K_abertos` que quem saiu ainda guarda (RA-1/M2).
 */
export function precisaNovaEpoca(estado: EstadoDosMembros): boolean {
  const global = estado.epocasGlobais[estado.epocasGlobais.length - 1] ?? estado.atual;
  for (const s of estado.saidas.values()) {
    if (s.epoca > global) return true;
  }
  return false;
}

/** O que falta trocar de chave para que ninguém guarde a chave de agora de um escopo que não é mais seu (RA-1/M1). */
export interface RotacoesPendentes {
  /**
   * Pede uma época global nova (`epoca`): alguém saiu por conta própria (`precisaNovaEpoca`) ou um membro ainda tem a
   * chave de agora de `abertos`, `capa`, `plan` ou de um capítulo aberto que perdeu (tirar o `*` ou um capítulo aberto).
   * A época global troca também as chaves dos capítulos fechados.
   */
  readonly global: boolean;
  /** Os capítulos fechados (`cap:<tag>`, em ordem) que pedem uma entrada `escopo` com `fechado: true` e época nova; vazio com `global`. */
  readonly fechados: readonly string[];
}

/**
 * Compara as chaves entregues a cada membro com os escopos que ele tem agora (RA-1/M1). Uma entrega da época vigente do
 * seu escopo que o membro não poderia mais receber (`papel` com menos escopos) é uma chave que ainda decifra o que for
 * escrito depois: pede troca. Na `v: 1` só vale a saída por conta própria.
 */
export function rotacoesPendentes(estado: EstadoDosMembros): RotacoesPendentes {
  let global = precisaNovaEpoca(estado);
  const fechados = new Set<string>();
  if (estado.versao === 2) {
    for (const en of estado.entregas) {
      if (!en.escopo) continue;
      const m = estado.membros.get(en.para);
      if (!m || !m.escopos) continue;
      if (en.epoca < epocaAtualDoEscopo(estado, en.escopo)) continue;
      if (podeReceberChave(en.escopo, m, estado.fechados)) continue;
      if (estado.fechados.has(en.escopo)) fechados.add(en.escopo);
      else global = true;
    }
  }
  return { global, fechados: global ? [] : [...fechados].sort() };
}

/** Uma chave de escopo que um membro precisa ter: o escopo, a época de agora dele e se é um capítulo fechado. */
export interface EscopoPedido {
  readonly escopo: string;
  readonly epoca: number;
  readonly fechado: boolean;
}

/**
 * As chaves de agora que alguém com este papel e estes escopos precisa ter (`v: 2`), sem olhar o que já foi entregue. Quem
 * tem `*` (e o administrador, B7) pede `abertos`; quem tem `caps` pede `caps`; os dois pedem ainda o capítulo reaberto depois
 * da última época global. O administrador pede também cada capítulo fechado; os outros, só os fechados que têm por nome.
 */
export function escoposPedidos(estado: EstadoDosMembros, m: { readonly papel: Papel; readonly escopos: readonly string[] | null }): EscopoPedido[] {
  if (estado.versao === 1 || !m.escopos) return [];
  const eGlobal = epocaAtualDoEscopo(estado, 'abertos');
  const admin = m.papel === 'admin';
  const reqs: Array<{ escopo: string; epoca: number; fechado: boolean }> = [];
  const pedir = (escopo: string, epoca: number, fechado: boolean) => {
    if (!reqs.some((r) => r.escopo === escopo && r.epoca === epoca)) reqs.push({ escopo, epoca, fechado });
  };
  if (admin || m.escopos.includes('*')) {
    pedir('abertos', eGlobal, false);
    for (const [tag, hist] of estado.epocasDeEscopo) {
      const ult = hist[hist.length - 1];
      if (!ult) continue;
      if (ult.fechado) {
        if (admin || m.escopos.includes(tag)) pedir(tag, Math.max(eGlobal, ult.epoca), true);
      } else if (ult.epoca > eGlobal) {
        pedir(tag, ult.epoca, false);
      }
    }
  } else {
    const comCaps = m.escopos.includes('caps');
    for (const s of m.escopos) {
      if (s === 'capa' || s === 'plan' || s === 'caps') {
        pedir(s, eGlobal, false);
      } else if (ESCOPO_CAP.test(s)) {
        const fechado = estado.fechados.has(s);
        const epoca = epocaAtualDoEscopo(estado, s);
        // com `caps`, o capítulo aberto da época global sai da chave de `caps`
        if (fechado || !comCaps || epoca > eGlobal) pedir(s, epoca, fechado);
      }
    }
    if (comCaps) {
      for (const [tag, hist] of estado.epocasDeEscopo) {
        const ult = hist[hist.length - 1];
        if (ult && !ult.fechado && ult.epoca > eGlobal) pedir(tag, ult.epoca, false);
      }
    }
  }
  return reqs;
}

/** Os escopos/épocas que faltam ser entregues a um membro `v: 2` (ex.: entrou por link antigo ou houve rotação). */
export function escoposFaltando(estado: EstadoDosMembros, pessoa: string): EscopoPedido[] {
  const m = estado.membros.get(pessoa);
  if (!m) return [];
  return escoposPedidos(estado, m).filter((r) => !estado.entregas.some((en) => en.para === pessoa && en.escopo === r.escopo && en.epoca === r.epoca));
}

/**
 * As chaves de um documento do espaço para a pessoa `eu`, com as gerações da chave de caixa dela:
 * - sem lista (o espaço só do dono, X6 parte 1): a época de cada geração (identidade §14);
 * - o dono: na `v: 1`, `chaveDoDono`; na `v: 2`, as gerações pessoais anteriores + árvore HKDF por escopo;
 * - um membro: na `v: 1`, as entregas `chave-doc`; na `v: 2`, as entregas `chave-escopo` (e `K_abertos` → `K_escopo`) → `K_doc`.
 */
export function chaveiroDoEspaco(
  doc: string,
  estado: EstadoDosMembros | null,
  eu: string,
  geracoes: ReadonlyMap<number, Uint8Array>,
  extras: readonly ChaveDeDocumento[] = [],
  extrasDeEscopo: readonly ChaveDeEscopo[] = [],
): Chaveiro {
  const c = new Chaveiro(doc);
  preencherChaveiro(c, estado, eu, geracoes, extras, extrasDeEscopo);
  return c;
}

/** Põe no chaveiro (o mesmo objeto que o documento já usa) as chaves que faltam: a lista mudou, chegou uma geração. */
export function preencherChaveiro(
  c: Chaveiro,
  estado: EstadoDosMembros | null,
  eu: string,
  geracoes: ReadonlyMap<number, Uint8Array>,
  extras: readonly ChaveDeDocumento[] = [],
  extrasDeEscopo: readonly ChaveDeEscopo[] = [],
): void {
  const doc = c.doc;
  for (const k of extras) if (k.doc === doc && c.daEpoca(k.epoca) === undefined) c.guardar(k);
  if (!estado || estado.versao === 1) {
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
    return;
  }

  // v: 2
  const escopo = escopoDoDoc(doc);
  if (!escopo) return;
  if (estado.dono.endereco === eu) {
    const inicial = estado.epocas[0] as number;
    for (const [g, segredo] of geracoes) {
      if (!inteiro(g, 1, 1_000_000) || segredo.length !== 32 || g - 1 >= inicial || g - 1 >= EPOCAS_POR_GERACAO) continue;
      if (c.daEpoca(g - 1) === undefined) c.guardar(chaveDaPessoa(segredo, doc, g - 1));
    }
    // a época sorteada por um administrador (B7) não sai do segredo do dono: a chave dela chega numa entrega, abaixo
    const doDono = (e: number) => e >= EPOCAS_POR_GERACAO && !estado.epocasSorteadas.has(e) && c.daEpoca(e) === undefined;
    if (escopo === 'capa' || escopo === 'plan') {
      for (const e of estado.epocasGlobais) {
        if (!doDono(e)) continue;
        const segredo = geracoes.get(geracaoDaEpoca(e) as number);
        if (!segredo) continue;
        const kEscopo = chaveDeEscopoDoDono(segredo, estado.espaco, escopo, e, false, arvoreDaEpoca(estado, e));
        c.guardar(chaveDoDocNoEscopo(kEscopo.chave, doc, e));
      }
    } else if (escopo.startsWith('cap:')) {
      const hist = estado.epocasDeEscopo.get(escopo) ?? [];
      const cobertas = new Set<number>();
      for (const h of hist) {
        cobertas.add(h.epoca);
        if (!doDono(h.epoca)) continue;
        const segredo = geracoes.get(geracaoDaEpoca(h.epoca) as number);
        if (!segredo) continue;
        const kEscopo = chaveDeEscopoDoDono(segredo, estado.espaco, escopo, h.epoca, h.fechado, arvoreDaEpoca(estado, h.epoca));
        c.guardar(chaveDoDocNoEscopo(kEscopo.chave, doc, h.epoca));
      }
      for (const e of estado.epocasGlobais) {
        if (cobertas.has(e) || !doDono(e)) continue;
        const segredo = geracoes.get(geracaoDaEpoca(e) as number);
        if (!segredo) continue;
        const kEscopo = chaveDeEscopoDoDono(segredo, estado.espaco, escopo, e, false, arvoreDaEpoca(estado, e));
        c.guardar(chaveDoDocNoEscopo(kEscopo.chave, doc, e));
      }
    }
    if (estado.epocasSorteadas.size === 0) return;
  }

  const chavesDeEscopo: ChaveDeEscopo[] = extrasDeEscopo.filter((k) => k.espaco === estado.espaco);
  for (const en of estado.entregas) {
    if (en.para !== eu || !en.escopo) continue;
    const segredo = geracoes.get(en.geracao);
    const caixa = doBase64url(en.caixa);
    if (!segredo || !caixa) continue;
    const k = abrirCaixaComSegredo(segredo, contextoDaEntregaDeEscopo(estado.espaco, en.escopo, en.epoca), caixa);
    if (k && k.length === 32) chavesDeEscopo.push({ espaco: estado.espaco, escopo: en.escopo, epoca: en.epoca, chave: k });
  }
  // guarda primeiro as chaves específicas do escopo e depois deriva de `caps` (B7, árvore 2) e de `abertos`
  for (const k of chavesDeEscopo) {
    if (k.escopo !== escopo || c.daEpoca(k.epoca) !== undefined) continue;
    c.guardar(chaveDoDocNoEscopo(k.chave, doc, k.epoca));
  }
  const hist = escopo.startsWith('cap:') ? estado.epocasDeEscopo.get(escopo) : undefined;
  const fechadoEm = (epoca: number) => !!hist?.some((h) => h.epoca === epoca && h.fechado);
  for (const de of ['caps', 'abertos']) {
    for (const k of chavesDeEscopo) {
      if (k.escopo !== de || c.daEpoca(k.epoca) !== undefined || fechadoEm(k.epoca)) continue;
      const kEscopo = derivarChaveDeEscopo(k, escopo, arvoreDaEpoca(estado, k.epoca));
      if (kEscopo) c.guardar(chaveDoDocNoEscopo(kEscopo, doc, k.epoca));
    }
  }
}

/** Os membros a quem falta a chave da época de agora (o dono completa com uma entrada `papel` ou `escopo`). */
export function membrosSemAChave(estado: EstadoDosMembros): MembroDoEspaco[] {
  if (estado.versao === 2) {
    return [...estado.membros.values()].filter((m) => escoposFaltando(estado, m.endereco).length > 0);
  }
  const tem = new Set(estado.entregas.filter((x) => x.epoca === estado.atual).map((x) => x.para));
  return [...estado.membros.values()].filter((m) => !tem.has(m.endereco));
}

// ---------- o link do convite ----------

/** O que vai depois do `#` do link (v1, Maker): o espaço, o convite, o segredo e as chaves do documento. */
export interface LinkDoConvite {
  readonly espaco: string;
  readonly n: number;
  readonly segredo: Uint8Array;
  /** O documento das chaves (no Maker, o mundo). */
  readonly doc: string;
  readonly chaves: readonly ChaveDeDocumento[];
}

/** O que vai depois do `#` do link (v2, Writer X9): o espaço, o convite, o segredo, o doc da história e as chaves de escopo. */
export interface LinkDoConviteV2 {
  readonly espaco: string;
  readonly n: number;
  readonly segredo: Uint8Array;
  readonly doc: string;
  readonly chaves: readonly ChaveDeEscopo[];
}

/** Um segredo novo para um convite (32 bytes sorteados) e o código que vai na lista. */
export function novoSegredoDeConvite(): { readonly segredo: Uint8Array; readonly codigo: string } {
  const segredo = randomBytes(32);
  return { segredo, codigo: codigoDoSegredo(segredo) };
}

/** `<espaço>~<n>~<segredo>~<doc>~<época>.<chave>,<época>.<chave>…` (especificação §5, v1). */
export function escreverLink(l: LinkDoConvite): string {
  const chaves = l.chaves.map((k) => `${k.epoca}.${paraBase64url(k.chave)}`).join(',');
  return `${l.espaco}~${l.n}~${paraBase64url(l.segredo)}~${l.doc}~${chaves}`;
}

/** `2~<espaço>~<n>~<segredo>~<doc>~<escopo>.<época>.<chave>,…` (especificação §5.1, v2). */
export function escreverLinkV2(l: LinkDoConviteV2): string {
  const chaves = l.chaves.map((k) => `${k.escopo}.${k.epoca}.${paraBase64url(k.chave)}`).join(',');
  return `2~${l.espaco}~${l.n}~${paraBase64url(l.segredo)}~${l.doc}~${chaves}`;
}

/** Lê o que veio depois do `#` (v1); `null` se não é um convite. Nunca lança. */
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

/** Lê o que veio depois do `#` (v2); `null` se não é um convite v2. Nunca lança. */
export function lerLinkV2(texto: string): LinkDoConviteV2 | null {
  const t = texto.startsWith('#') ? texto.slice(1) : texto;
  const p = t.split('~');
  if (p.length !== 6 || p[0] !== '2') return null;
  const [, espaco, n, segredo, doc, chaves] = p as [string, string, string, string, string, string];
  if (!NOME_DO_ESPACO.test(espaco) || !/^[1-9]\d{0,3}$/.test(n) || !DOC.test(doc)) return null;
  const s = b64uCom(segredo, 32);
  if (!s) return null;
  const lista: ChaveDeEscopo[] = [];
  for (const item of chaves === '' ? [] : chaves.split(',')) {
    const partes = item.split('.');
    if (partes.length !== 3) return null;
    const [escopo, e, k] = partes as [string, string, string];
    if (!escopoDeChaveValido(escopo) || !/^\d{1,10}$/.test(e)) return null;
    const epoca = Number(e);
    if (!inteiro(epoca, EPOCAS_POR_GERACAO, 0xffffffff) || geracaoDaEpoca(epoca) === null) return null;
    const b = b64uCom(k, 32);
    if (!b) return null;
    lista.push({ espaco, escopo, epoca, chave: b });
  }
  if (lista.length === 0 || lista.length > 64) return null;
  return { espaco, n: Number(n), segredo: s, doc, chaves: lista };
}

// ---------- a chave do documento reservado do ciclo (AP-1) ----------

/**
 * As chaves do `_espaco.<nome>` num espaço cuja lista é `v: 1` (o mundo do Maker): ali o membro só recebe a chave do
 * documento único, então a do reservado sai dela, época por época, e quem lê o mundo lê o fim dele:
 * `HKDF-SHA256(ikm = K_doc(e), sal = "ekfrase/ciclo/v1", info = utf8(<doc reservado> + ":" + e), 32)`.
 * Põe em `c` as que faltam; chamar de novo quando o chaveiro do documento ganhar uma época. No espaço de uma pessoa só e
 * na `v: 2` não é preciso: a chave sai do `chaveiroDaPessoa` e do escopo `capa`.
 */
export function preencherChaveiroDoCiclo(c: Chaveiro, doDocumento: Chaveiro): void {
  for (const epoca of doDocumento.epocas()) {
    const k = doDocumento.daEpoca(epoca);
    if (k && !c.daEpoca(epoca)) c.guardar(chaveDeDocumento(c.doc, epoca, hkdf(sha256, k.chave, utf8ToBytes('ekfrase/ciclo/v1'), utf8ToBytes(`${c.doc}:${epoca}`), 32)));
  }
}

// ---------- o porteiro ----------

/**
 * O PORTEIRO DO ESPAÇO: o `Porteiro` que lê a lista de membros (X6b/X9). Os aparelhos chegam como no `PorteiroSimples`
 * (os certificados e as revogações, conferidos lá), mas só valem os das pessoas da lista: o dono, os membros e quem saiu
 * (o que escreveu antes de sair). Sem lista (`usarLista(null)`), o espaço é só da `pessoa` dona, como na X6, parte 1.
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

  papel(pessoa: string, doc: string, epoca?: number): Papel | null {
    if (!this.#estado) return pessoa === this.#dono ? 'dono' : null;
    return papelNoDoc(this.#estado, pessoa, doc, epoca);
  }

  jaEscreveu(pessoa: string): boolean {
    return pessoa === this.#dono || (this.#estado?.jaEscreveram.has(pessoa) ?? false);
  }

  pessoaDoAparelho(endereco: string): string | null {
    const p = this.#aparelhos.pessoaDoAparelho(endereco);
    return p !== null && this.#conhece(p) ? p : null;
  }

  soADonaApaga(): boolean {
    return this.#estado?.versao === 1;
  }

  limite(pessoa: string, aparelho: string, doc: string): Limite | null {
    return this.#estado ? limiteDe(this.#estado, pessoa, aparelho, doc) : null;
  }

  temMarco(): boolean {
    const s = this.#estado;
    return !!s && (s.marcosDeCapitulo.size > 0 || [...s.saidas].some(([p, x]) => x.marco !== null && !s.membros.has(p)));
  }

  papelNoEspaco(pessoa: string, epoca?: number): Papel | null {
    if (!this.#estado) return pessoa === this.#dono ? 'dono' : null;
    return papelNoEspaco(this.#estado, pessoa, epoca);
  }
}
