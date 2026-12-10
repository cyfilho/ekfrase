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
import { PorteiroSimples, type AparelhoDoPorteiro, type ConflitoDeAparelho, type Papel, type Porteiro } from './porteiro.ts';

export const CONTEXTO_MEMBROS = 'membros-espaco';
export const VERSAO_DOS_MEMBROS = 1;
export const VERSAO_DOS_MEMBROS_V2 = 2;
export const ACOES_DE_MEMBROS_V1 = ['dono', 'convite', 'cancela', 'aceita', 'papel', 'sai', 'epoca'] as const;
export type AcaoDeMembrosV1 = (typeof ACOES_DE_MEMBROS_V1)[number];
export const ACOES_DE_MEMBROS = ['dono', 'convite', 'cancela', 'aceita', 'papel', 'sai', 'epoca', 'escopo', 'sair'] as const;
export type AcaoDeMembros = (typeof ACOES_DE_MEMBROS)[number];
/** Os papéis de convite da v1 (Maker). */
export const PAPEIS_DE_CONVITE: readonly Papel[] = ['editor', 'leitor'];
/** Os papéis de convite da v2 (Writer X9). */
export const PAPEIS_DE_CONVITE_V2: readonly Papel[] = ['editor', 'escritor', 'comentador', 'leitor'];
/** Tetos (os mesmos da ponte): entradas por espaço, entregas por entrada, escopos por entrada, bytes de uma entrada. */
export const ENTRADAS_MAXIMO = 1000;
export const ENTREGAS_MAXIMO = 200;
export const ESCOPOS_MAXIMO = 100;
export const ENTRADA_BYTES = 64 * 1024;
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
  /** Na `v: 2`, o escopo da chave entregue (`abertos`, `capa`, `plan`, `cap:<tag>`). */
  readonly escopo?: string;
}

export interface EntregaV2 extends Entrega {
  readonly escopo: string;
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
const CAMPOS_DA_ENTREGA_V1 = ['para', 'epoca', 'geracao', 'caixa'] as const;
const CAMPOS_DA_ENTREGA_V2 = ['para', 'escopo', 'epoca', 'geracao', 'caixa'] as const;

/** O que se preenche para montar uma entrada (o resto vem `null`/vazio). */
export type CamposDaEntrada = Partial<
  Pick<EntradaDeMembrosV2, 'pessoa' | 'papel' | 'escopos' | 'escopo' | 'fechado' | 'sal' | 'epoca' | 'codigo' | 'ate' | 'alvo' | 'segredo'>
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
  readonly papel: Papel;
  readonly escopos: readonly string[] | null;
  readonly codigo: string;
  readonly ate: number;
  /** O endereço de quem entrou com ele, ou `null`. */
  readonly usado: string | null;
  readonly cancelado: boolean;
}

/** O estado da lista depois de conferida. */
export interface EstadoDosMembros {
  readonly versao: 1 | 2;
  readonly espaco: string;
  readonly dono: { readonly endereco: string; readonly publicas: ChavesPublicas };
  readonly sal: string;
  readonly membros: ReadonlyMap<string, MembroDoEspaco>;
  /** Quem saiu: o papel que tinha, os escopos e a época da saída (o que escreveu antes dela continua valendo). */
  readonly saidas: ReadonlyMap<string, { readonly papel: Papel; readonly escopos: readonly string[] | null; readonly epoca: number; readonly publicas: ChavesPublicas }>;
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
/** A tag de um capítulo: 16 letras hex minúsculas (8 bytes; RA-1/B3: nunca `p`, que é o planejamento em `c.p.<uuid>`). */
export const TAG_DE_CAPITULO = /^[0-9a-f]{16}$/;
const ESCOPO_CAP = /^cap:[0-9a-f]{16}$/;
/** Os escopos de um membro (RA-1/B4): só `*`, `capa`, `plan` e `cap:<tag>`. */
const ESCOPO_DE_MEMBRO = /^(?:\*|capa|plan|cap:[0-9a-f]{16})$/;
/** Os escopos de uma chave entregue: `abertos`, `capa`, `plan` e `cap:<tag>`. */
const ESCOPO_DE_CHAVE = /^(?:abertos|capa|plan|cap:[0-9a-f]{16})$/;
const TAG_CAP = TAG_DE_CAPITULO;

function escopoDeChaveValido(x: unknown): x is string {
  return typeof x === 'string' && ESCOPO_DE_CHAVE.test(x);
}

function escoposValidos(x: unknown): x is readonly string[] {
  if (!Array.isArray(x) || x.length < 1 || x.length > ESCOPOS_MAXIMO) return false;
  const vistos = new Set<string>();
  for (const s of x) {
    if (typeof s !== 'string' || !ESCOPO_DE_MEMBRO.test(s) || vistos.has(s)) return false;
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

/** O membro com `escopos` pode ver/acessar o `escopo` dado, considerando os capítulos `fechados`? */
export function temAcessoAoEscopo(escopo: string, escopos: readonly string[], fechados: ReadonlySet<string>): boolean {
  if (escopos.includes(escopo)) return true;
  if (!escopos.includes('*')) return false;
  if (escopo === 'capa' || escopo === 'plan') return true;
  return escopo.startsWith('cap:') && !fechados.has(escopo);
}

/** O membro com `(papel, escopos)` pode ler o documento `doc`? */
export function podeVerDoc(doc: string, papel: Papel | null, escopos: readonly string[] | null, fechados: ReadonlySet<string>): boolean {
  if (papel === null) return false;
  if (papel === 'dono' || escopos === null) return true;
  const escopo = escopoDoDoc(doc);
  return escopo !== null && temAcessoAoEscopo(escopo, escopos, fechados);
}

/** O membro com `(papel, escopos)` pode gravar atualizações no documento `doc`? */
export function podeEscreverDoc(doc: string, papel: Papel | null, escopos: readonly string[] | null, fechados: ReadonlySet<string>): boolean {
  if (!podeVerDoc(doc, papel, escopos, fechados)) return false;
  if (papel === 'dono') return true;
  if (papel === 'leitor') return false;
  if (papel === 'comentador') return ehDocDeComentario(doc);
  // escritor ou editor sem acesso amplo ('*') não escreve na capa da história (mas pode comentar/conversar em c.*)
  if (escopos !== null && !escopos.includes('*') && escopoDoDoc(doc) === 'capa' && !ehDocDeComentario(doc)) return false;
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

/** Deriva `K_capa`, `K_plan` ou `K_cap(tag)` a partir de `K_abertos(e)`. */
export function derivarDoEscopoAberto(kAbertos: Uint8Array, escopo: string): Uint8Array {
  if (kAbertos.length !== 32) throw new RangeError('K_abertos tem 32 bytes');
  if (escopo !== 'capa' && escopo !== 'plan' && !ESCOPO_CAP.test(escopo)) throw new RangeError(`escopo aberto inválido: "${escopo}"`);
  return hkdf(sha256, kAbertos, SAL_DO_ESCOPO, utf8ToBytes(escopo), 32);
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

/** A chave de escopo do dono (`abertos`, `capa`, `plan`, `cap:<tag>` aberto ou fechado) para a época `epoca >= 2²⁰`. */
export function chaveDeEscopoDoDono(segredoDaGeracao: Uint8Array, espaco: string, escopo: string, epoca: number, fechado = false): ChaveDeEscopo {
  if (!escopoDeChaveValido(escopo)) throw new RangeError(`escopo inválido: "${escopo}"`);
  if (fechado) {
    if (!ESCOPO_CAP.test(escopo)) throw new RangeError(`só capítulo pode ser fechado: "${escopo}"`);
    return { espaco, escopo, epoca, chave: chaveDeCapituloFechado(segredoDaGeracao, espaco, escopo, epoca) };
  }
  const kAbertos = chaveAbertos(segredoDaGeracao, espaco, epoca);
  if (escopo === 'abertos') return { espaco, escopo, epoca, chave: kAbertos };
  return { espaco, escopo, epoca, chave: derivarDoEscopoAberto(kAbertos, escopo) };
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
    };
    return { ...corpo, assinatura: paraBase64url(assinar(quem.identidade, CONTEXTO_MEMBROS, corpoDe(corpo))) };
  }
  const corpo: Omit<EntradaDeMembrosV1, 'assinatura'> = {
    v: 1,
    ...base,
    acao: acao as AcaoDeMembrosV1,
    chaves: campos.chaves ?? [],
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

function lerEntrega(x: unknown, versao: 1 | 2): Entrega | null {
  const campos = versao === 2 ? CAMPOS_DA_ENTREGA_V2 : CAMPOS_DA_ENTREGA_V1;
  if (!ehObjeto(x) || !soEstes(x, campos)) return null;
  const minEpoca = versao === 2 ? EPOCAS_POR_GERACAO : 0;
  if (typeof x['para'] !== 'string' || !ENDERECO.test(x['para']) || !inteiro(x['epoca'], minEpoca, 0xffffffff) || geracaoDaEpoca(x['epoca']) === null || !inteiro(x['geracao'], 1, 1_000_000)) return null;
  if (versao === 2 && !escopoDeChaveValido(x['escopo'])) return null;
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
};

/** Confere a forma, o certificado e a assinatura de uma entrada (sem olhar a lista). Nunca lança. */
export function lerEntrada(x: unknown): Lida {
  try {
    if (!ehObjeto(x)) return { ok: false, erro: 'formato' };
    const v = x['v'];
    if (v !== 1 && v !== 2) return { ok: false, erro: 'formato' };
    if (!soEstes(x, v === 2 ? CAMPOS_V2 : CAMPOS_V1)) return { ok: false, erro: 'formato' };
    const acao = x['acao'];
    const acoes = v === 2 ? (ACOES_DE_MEMBROS as readonly string[]) : (ACOES_DE_MEMBROS_V1 as readonly string[]);
    if (typeof acao !== 'string' || !acoes.includes(acao)) return { ok: false, erro: 'formato' };
    if (typeof x['espaco'] !== 'string' || !NOME_DO_ESPACO.test(x['espaco']) || !inteiro(x['n'], 1, ENTRADAS_MAXIMO) || !inteiro(x['quando'], 0, Number.MAX_SAFE_INTEGER)) return { ok: false, erro: 'formato' };
    if (typeof x['anterior'] !== 'string' || (x['n'] === 1 ? x['anterior'] !== '' : !b64uCom(x['anterior'], 32))) return { ok: false, erro: 'formato' };
    const pessoa = x['pessoa'] === null ? null : publicasDoJson(x['pessoa']);
    if (x['pessoa'] !== null && !pessoa) return { ok: false, erro: 'formato' };
    const papel = x['papel'];
    const papeisValidos = v === 2 ? ['dono', 'editor', 'escritor', 'comentador', 'leitor'] : ['dono', 'editor', 'leitor'];
    if (papel !== null && !papeisValidos.includes(papel as string)) return { ok: false, erro: 'formato' };
    if (v === 2) {
      if (x['escopos'] !== null && !escoposValidos(x['escopos'])) return { ok: false, erro: 'formato' };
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
      const l = lerEntrega(c, v);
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
    const cert = conferirCertificado(x['certificado']);
    if (!cert.ok) return { ok: false, erro: 'certificado' };
    const e = { ...(x as unknown as EntradaDeMembros), chaves } as EntradaDeMembros;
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
  versao: 1 | 2;
  espaco: string;
  dono: { endereco: string; publicas: ChavesPublicas };
  sal: string;
  membros: Map<string, MembroDoEspaco>;
  saidas: Map<string, { papel: Papel; escopos: readonly string[] | null; epoca: number; publicas: ChavesPublicas }>;
  epocas: number[];
  epocasGlobais: number[];
  fechados: Set<string>;
  epocasDeEscopo: Map<string, Array<{ epoca: number; fechado: boolean }>>;
  convites: Map<number, ConviteDoEspaco>;
  entregas: Entrega[];
  ultimo: { n: number; id: string };
}

const atualDe = (s: { epocas: readonly number[] }) => s.epocas[s.epocas.length - 1] as number;

function podeReceberChave(escopoDaChave: string, escoposDoMembro: readonly string[], fechados: ReadonlySet<string>): boolean {
  if (escopoDaChave === 'abertos') return escoposDoMembro.includes('*');
  return temAcessoAoEscopo(escopoDaChave, escoposDoMembro, fechados);
}

function registrarFechadosNaEpoca(s: EstadoMutavel, epoca: number): void {
  for (const tag of s.fechados) {
    const h = s.epocasDeEscopo.get(tag) ?? [];
    h.push({ epoca, fechado: true });
    s.epocasDeEscopo.set(tag, h);
  }
}

/**
 * Aplica uma entrada já lida ao estado (as regras da especificação §3 / v2), ou diz por que não cabe. `estado` `null` =
 * a lista vazia (só cabe a `dono`).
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
    if (e.v === 2 && (e.epoca as number) < EPOCAS_POR_GERACAO) return 'regra';
    return {
      versao: e.v,
      espaco,
      dono: { endereco, publicas: pessoa },
      sal: e.sal as string,
      membros: new Map(),
      saidas: new Map(),
      epocas: [e.epoca as number],
      epocasGlobais: [e.epoca as number],
      fechados: new Set(),
      epocasDeEscopo: new Map(),
      convites: new Map(),
      entregas: [],
      ultimo: { n: 1, id: idDaEntrada(e) },
    };
  }
  if (e.n !== s.ultimo.n + 1 || e.anterior !== s.ultimo.id) return 'ordem';
  if (e.v !== s.versao) return 'regra';
  const doDono = autor === s.dono.endereco;
  const pessoa = e.pessoa ? (publicasDoJson(e.pessoa) as ChavesPublicas) : null;
  const alvoDe = pessoa ? enderecoDe(pessoa) : null;
  const atual = atualDe(s);
  const papeisDeConvite = e.v === 2 ? PAPEIS_DE_CONVITE_V2 : PAPEIS_DE_CONVITE;
  const chavesPara = (podem: (para: string, ch: Entrega) => boolean, epoca?: number) =>
    e.chaves.every((c) => podem(c.para, c) && (epoca === undefined || c.epoca === epoca));
  const ultimo = { n: e.n, id: idDaEntrada(e) };
  switch (e.acao) {
    case 'dono':
      return 'ordem';
    case 'convite': {
      if (!doDono) return 'quem';
      if (!papeisDeConvite.includes(e.papel as Papel)) return 'regra';
      s.convites.set(e.n, {
        n: e.n,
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
      if (e.v === 2) {
        const escopos = e.escopos as readonly string[];
        if (!c.escopos || !escoposIguais(escopos, c.escopos)) return 'regra';
        if (!chavesPara((p, ch) => p === alvoDe && podeReceberChave((ch as EntregaV2).escopo, escopos, s.fechados))) return 'regra';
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
      if (!doDono) return 'quem';
      const m = alvoDe ? s.membros.get(alvoDe) : undefined;
      if (!m || !papeisDeConvite.includes(e.papel as Papel)) return 'regra';
      if (e.v === 2) {
        const escopos = e.escopos as readonly string[];
        if (!chavesPara((p, ch) => p === alvoDe && podeReceberChave((ch as EntregaV2).escopo, escopos, s.fechados))) return 'regra';
        s.membros.set(m.endereco, { ...m, papel: e.papel as Papel, escopos: [...escopos], n: e.n });
      } else {
        if (!chavesPara((p) => p === alvoDe)) return 'regra';
        s.membros.set(m.endereco, { ...m, papel: e.papel as Papel, n: e.n });
      }
      s.entregas.push(...e.chaves);
      break;
    }
    case 'sai': {
      if (!doDono) return 'quem';
      const m = alvoDe ? s.membros.get(alvoDe) : undefined;
      if (!m || (e.epoca as number) <= atual) return 'regra';
      if (e.v === 2) {
        if (
          !chavesPara((p, ch) => {
            if (p === m.endereco) return false;
            const outro = s.membros.get(p);
            return !!outro && !!outro.escopos && podeReceberChave((ch as EntregaV2).escopo, outro.escopos, s.fechados);
          }, e.epoca as number)
        ) {
          return 'regra';
        }
      } else if (!chavesPara((p) => p !== m.endereco && s.membros.has(p), e.epoca as number)) {
        return 'regra';
      }
      s.membros.delete(m.endereco);
      s.saidas.set(m.endereco, { papel: m.papel, escopos: m.escopos, epoca: e.epoca as number, publicas: m.publicas });
      s.epocas.push(e.epoca as number);
      s.epocasGlobais.push(e.epoca as number);
      if (e.v === 2) registrarFechadosNaEpoca(s, e.epoca as number);
      s.entregas.push(...e.chaves);
      break;
    }
    case 'sair': {
      if (alvoDe !== autor) return 'quem';
      const m = alvoDe ? s.membros.get(alvoDe) : undefined;
      if (!m || alvoDe === s.dono.endereco) return 'regra';
      s.membros.delete(m.endereco);
      s.saidas.set(m.endereco, { papel: m.papel, escopos: m.escopos, epoca: atual + 1, publicas: m.publicas });
      break;
    }
    case 'epoca': {
      if (!doDono) return 'quem';
      if ((e.epoca as number) <= atual) return 'regra';
      if (e.v === 2) {
        if (
          !chavesPara((p, ch) => {
            const m = s.membros.get(p);
            return !!m && !!m.escopos && podeReceberChave((ch as EntregaV2).escopo, m.escopos, s.fechados);
          }, e.epoca as number)
        ) {
          return 'regra';
        }
      } else if (!chavesPara((p) => s.membros.has(p), e.epoca as number)) {
        return 'regra';
      }
      s.epocas.push(e.epoca as number);
      s.epocasGlobais.push(e.epoca as number);
      if (e.v === 2) registrarFechadosNaEpoca(s, e.epoca as number);
      s.entregas.push(...e.chaves);
      break;
    }
    case 'escopo': {
      if (!doDono) return 'quem';
      if (e.v !== 2 || (e.epoca as number) <= atual) return 'regra';
      const tag = e.escopo as string;
      const fechado = e.fechado as boolean;
      if (
        !chavesPara((p, ch) => {
          if ((ch as EntregaV2).escopo !== tag) return false;
          const m = s.membros.get(p);
          if (!m || !m.escopos) return false;
          return fechado ? m.escopos.includes(tag) : m.escopos.includes('*') || m.escopos.includes(tag);
        }, e.epoca as number)
      ) {
        return 'regra';
      }
      if (fechado) s.fechados.add(tag);
      else s.fechados.delete(tag);
      s.epocas.push(e.epoca as number);
      const h = s.epocasDeEscopo.get(tag) ?? [];
      h.push({ epoca: e.epoca as number, fechado });
      s.epocasDeEscopo.set(tag, h);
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
  const epocasDeEscopo = new Map<string, readonly { readonly epoca: number; readonly fechado: boolean }[]>();
  for (const [k, v] of s.epocasDeEscopo) epocasDeEscopo.set(k, v.map((x) => ({ ...x })));
  return {
    versao: s.versao,
    espaco: s.espaco,
    dono: s.dono,
    sal: s.sal,
    membros: new Map(s.membros),
    saidas: new Map(s.saidas),
    epocas: [...s.epocas],
    epocasGlobais: [...s.epocasGlobais],
    fechados: new Set(s.fechados),
    epocasDeEscopo,
    convites: new Map(s.convites),
    entregas: [...s.entregas],
    ultimo: s.ultimo,
    atual: atualDe(s),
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
    epocas: [...s.epocas],
    epocasGlobais: [...s.epocasGlobais],
    fechados: new Set(s.fechados),
    epocasDeEscopo,
    convites: new Map(s.convites),
    entregas: [...s.entregas],
    ultimo: s.ultimo,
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
 * - na `v: 2`, confere o escopo do documento na época do envelope e restringe `escritor`/`editor` sem `'*'` a `'leitor'`
 *   na capa da história (`historia`);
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
  const fechados = fechadoNaEpoca(estado, escopo, epoca) ? new Set([escopo]) : new Set<string>();
  if (!temAcessoAoEscopo(escopo, ativo.escopos, fechados)) return null;
  if (ativo.papel === 'comentador' && !ehDocDeComentario(doc)) return 'leitor';
  if (escopo === 'capa' && !ehDocDeComentario(doc) && (ativo.papel === 'escritor' || ativo.papel === 'editor') && !ativo.escopos.includes('*')) {
    return 'leitor';
  }
  return ativo.papel;
}

/** A época atual usada para cifrar documentos de um escopo. */
export function epocaAtualDoEscopo(estado: EstadoDosMembros, escopo: string): number {
  const global = estado.epocasGlobais[estado.epocasGlobais.length - 1] ?? estado.atual;
  if (estado.versao === 1 || escopo === 'abertos' || escopo === 'capa' || escopo === 'plan') return global;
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
      if (podeReceberChave(en.escopo, m.escopos, estado.fechados)) continue;
      if (estado.fechados.has(en.escopo)) fechados.add(en.escopo);
      else global = true;
    }
  }
  return { global, fechados: global ? [] : [...fechados].sort() };
}

/** Os escopos/épocas que faltam ser entregues a um membro `v: 2` (ex.: entrou por link antigo ou houve rotação). */
export function escoposFaltando(estado: EstadoDosMembros, pessoa: string): { readonly escopo: string; readonly epoca: number; readonly fechado: boolean }[] {
  if (estado.versao === 1) return [];
  const m = estado.membros.get(pessoa);
  if (!m || !m.escopos) return [];
  const eGlobal = epocaAtualDoEscopo(estado, 'abertos');
  const reqs: Array<{ escopo: string; epoca: number; fechado: boolean }> = [];
  if (m.escopos.includes('*')) {
    reqs.push({ escopo: 'abertos', epoca: eGlobal, fechado: false });
    for (const [tag, hist] of estado.epocasDeEscopo) {
      const ult = hist[hist.length - 1];
      if (!ult) continue;
      if (ult.fechado) {
        if (m.escopos.includes(tag)) reqs.push({ escopo: tag, epoca: Math.max(eGlobal, ult.epoca), fechado: true });
      } else if (ult.epoca > eGlobal) {
        reqs.push({ escopo: tag, epoca: ult.epoca, fechado: false });
      }
    }
  } else {
    for (const s of m.escopos) {
      if (s !== 'capa' && s !== 'plan' && !ESCOPO_CAP.test(s)) continue;
      reqs.push({ escopo: s, epoca: epocaAtualDoEscopo(estado, s), fechado: estado.fechados.has(s) });
    }
  }
  return reqs.filter((r) => !estado.entregas.some((en) => en.para === pessoa && en.escopo === r.escopo && en.epoca === r.epoca));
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
    if (escopo === 'capa' || escopo === 'plan') {
      for (const e of estado.epocasGlobais) {
        if (e < EPOCAS_POR_GERACAO || c.daEpoca(e) !== undefined) continue;
        const segredo = geracoes.get(geracaoDaEpoca(e) as number);
        if (!segredo) continue;
        const kEscopo = chaveDeEscopoDoDono(segredo, estado.espaco, escopo, e, false);
        c.guardar(chaveDoDocNoEscopo(kEscopo.chave, doc, e));
      }
    } else if (escopo.startsWith('cap:')) {
      const hist = estado.epocasDeEscopo.get(escopo) ?? [];
      const cobertas = new Set<number>();
      for (const h of hist) {
        cobertas.add(h.epoca);
        if (h.epoca < EPOCAS_POR_GERACAO || c.daEpoca(h.epoca) !== undefined) continue;
        const segredo = geracoes.get(geracaoDaEpoca(h.epoca) as number);
        if (!segredo) continue;
        const kEscopo = chaveDeEscopoDoDono(segredo, estado.espaco, escopo, h.epoca, h.fechado);
        c.guardar(chaveDoDocNoEscopo(kEscopo.chave, doc, h.epoca));
      }
      for (const e of estado.epocasGlobais) {
        if (cobertas.has(e) || e < EPOCAS_POR_GERACAO || c.daEpoca(e) !== undefined) continue;
        const segredo = geracoes.get(geracaoDaEpoca(e) as number);
        if (!segredo) continue;
        const kEscopo = chaveDeEscopoDoDono(segredo, estado.espaco, escopo, e, false);
        c.guardar(chaveDoDocNoEscopo(kEscopo.chave, doc, e));
      }
    }
    return;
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
  // guarda primeiro as chaves específicas do escopo e depois deriva de `abertos`
  for (const k of chavesDeEscopo) {
    if (k.escopo !== escopo || c.daEpoca(k.epoca) !== undefined) continue;
    c.guardar(chaveDoDocNoEscopo(k.chave, doc, k.epoca));
  }
  const hist = escopo.startsWith('cap:') ? estado.epocasDeEscopo.get(escopo) : undefined;
  for (const k of chavesDeEscopo) {
    if (k.escopo !== 'abertos' || c.daEpoca(k.epoca) !== undefined) continue;
    if (escopo.startsWith('cap:') && hist?.some((h) => h.epoca === k.epoca && h.fechado)) continue;
    c.guardar(chaveDoDocNoEscopo(derivarDoEscopoAberto(k.chave, escopo), doc, k.epoca));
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
}
