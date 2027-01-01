// SPDX-License-Identifier: MPL-2.0

/**
 * O CAMINHO `pacote` (§7.6, o "El Paquete" do guia): o `.ekfr` tipo `pacote`, que anda por pendrive, cartão, e-mail ou
 * o que for. Especificação: `docs/protocolo/transporte/README.md` §3; casos em `pacote.json`.
 *
 * Dentro do ZIP do `.ekfr` (`app: nucleo`, `tipo: pacote`):
 * - `pacote.json` — quem fez (o certificado do aparelho), quando, e o SHA-256 de cada arquivo;
 * - `pacote.sig` — a assinatura do aparelho (contexto `pacote-sincronia`) sobre o `pacote.json` canônico;
 * - `vetores.json` — o que este aparelho sabe, por espaço (o resumo da troca, §2);
 * - `envelopes/<espaço>/<doc>/<aparelho>-<seq>.env` — os envelopes, como saíram (cifrados e assinados);
 * - `aparelhos/<endereço>.json` — os certificados dos aparelhos desses envelopes (quem recebe e não os conhece ainda).
 * - `membros/<espaço>.json` — a lista de membros do espaço (X13-6), para quem trouxe saber quem saiu e até onde vale o que escreveu.
 * - `definitivos.json` — os fins que a nuvem deu por definitivos (só de quem tem uma nuvem que conta as 48 h).
 * O que é da PESSOA que fez (M1, a versão 2), para um aparelho dela que nunca fala com o servidor:
 * - `aparelhos/` leva também os certificados de todos os aparelhos dela, e `revogacoes/<endereço>.json`, os que ela tirou;
 * - `caixas.json` — as gerações da chave de caixa, declaradas por ela e fechadas para cada aparelho que continua na conta;
 * - `conta.json` — os dados da conta, fechados para a chave de caixa dela.
 * `pacotes/` e `conhecimento/` ficam reservados para a X16 e a X17.
 *
 * SÓ O QUE FALTA: quem leva sabe o que cada outro aparelho tinha da última vez (o `vetores.json` do pacote que veio dele) e
 * põe o que falta a algum deles; sem saber de nenhum, põe tudo (o CRDT ignora o repetido). O `para` diz para quem foi feito.
 */
import { gravarEkfr, lerEkfr, ErroArquivo } from '@ekfrase/arquivo/ekfr';
import {
  assinar,
  bytesCanonicos,
  conferirAssinatura,
  conferirCertificado,
  conferirDeclaracaoDeCaixa,
  conferirRevogacao,
  doBase64url,
  enderecoValido,
  paraBase64url,
  type CertificadoDeAparelho,
  type DeclaracaoDeCaixa,
  type Identidade,
  type Revogacao,
  type ValorCanonico,
} from '@ekfrase/identidade';
import { lerEnvelope, type Armazem } from '@ekfrase/sincronia';
import { sha256 } from '@noble/hashes/sha2.js';
import { bytesDaLista, LISTA_MAXIMA, listaDosBytes, type ListaDoEspaco } from './lista.ts';
import { faltaNoOutro, lerResumo, resumoDoArmazem, type Resumo } from './troca.ts';
import { Avisos, desligado, SEM_LIMITE, type Capacidade, type Chegada, type Fonte, type Limite, type Transporte } from './transporte.ts';

export const CONTEXTO_PACOTE = 'pacote-sincronia';
export const VERSAO_DO_PACOTE = 2;
/** O formato do tipo `pacote` no envelope do `.ekfr`. */
export const FORMATO_DO_PACOTE = '2.0.0';
/** O pacote inteiro, descompactado, não passa disto (§3; R2e B5). */
export const PACOTE_MAXIMO = 512 * 1024 * 1024;
/** Nem de tantos arquivos (contando o `mimetype` e o `ekfr.json`). */
export const ARQUIVOS_NO_PACOTE = 100_000;
const ESPACO = /^[A-Za-z0-9_-]{1,64}$/;
const ENDERECO = /^[0-9a-f]{32}$/;
/** O app de quem são os documentos (`writer`, `notas`): os pacotes de vários apps ficam lado a lado na mesma mídia. */
const APP = /^[a-z][a-z0-9-]{0,31}$/;
const DOC = /^[A-Za-z0-9._-]{1,128}$/;
const GERACAO = /^[1-9][0-9]{0,6}$/;
const ID = /^[A-Za-z0-9_-]{43}$/;
/** Uma caixa com 32 bytes dentro cabe em muito menos, e a da conta também. */
const CAIXA_MAXIMA = 64 * 1024;
const ENVELOPE_NO_PACOTE = /^envelopes\/([A-Za-z0-9_-]{1,64})\/([A-Za-z0-9._-]{1,128})\/([0-9a-f]{32})-([1-9][0-9]{0,9})\.env$/;
const LISTA_NO_PACOTE = /^membros\/([A-Za-z0-9_-]{1,64})\.json$/;
const APARELHO_NO_PACOTE = /^aparelhos\/([0-9a-f]{32})\.json$/;
const REVOGACAO_NO_PACOTE = /^revogacoes\/([0-9a-f]{32})\.json$/;

/** O que um aparelho sabia, por espaço. */
export type Vetores = Readonly<Record<string, Resumo>>;

/** As gerações da chave de caixa que vão num pacote. */
export interface CaixasDoPacote {
  /** As que o aparelho que fez já tem: quem for levar para ele não as manda de novo. */
  readonly tem: readonly number[];
  /** Geração → a declaração assinada pela pessoa. */
  readonly declaracoes: Readonly<Record<string, DeclaracaoDeCaixa>>;
  /** Aparelho → geração → o segredo fechado para ele (HPKE, contexto `caixa-da-pessoa:<g>`), base64url. */
  readonly para: Readonly<Record<string, Readonly<Record<string, string>>>>;
}

/** Os dados da conta, fechados para a chave de caixa de uma geração (HPKE, contexto `CAIXA_DA_CONTA`). */
export interface ContaNoPacote {
  readonly geracao: number;
  readonly caixa: string;
}
export const CAIXA_DA_CONTA = 'conta-por-midia';

/** O que é da pessoa que faz o pacote (M1). Quem monta já fechou as caixas. */
export interface DaPessoaNoPacote {
  /** Os certificados de todos os aparelhos dela. */
  readonly certificados: readonly CertificadoDeAparelho[];
  readonly revogacoes: readonly Revogacao[];
  readonly caixas?: CaixasDoPacote;
  readonly conta?: ContaNoPacote;
}

export interface EspacoNoPacote {
  readonly espaco: string;
  readonly docs: readonly string[];
  /** A lista de membros do espaço, se ele é compartilhado. */
  readonly lista?: ListaDoEspaco | null;
}

export interface MontarPacote {
  /** As chaves deste aparelho (assinam o pacote). */
  readonly identidade: Identidade;
  readonly certificado: CertificadoDeAparelho;
  readonly armazem: Armazem;
  readonly espacos: readonly EspacoNoPacote[];
  /** O app de quem são os documentos. */
  readonly app: string;
  /** O que cada destino tinha da última vez (os `vetores` do pacote que veio dele), por aparelho. Sem nenhum = tudo. */
  readonly jaTem?: Readonly<Record<string, Vetores>>;
  /** Os certificados que vão junto (os dos aparelhos dos envelopes que este aparelho conhece). */
  readonly certificados?: readonly CertificadoDeAparelho[];
  readonly daPessoa?: DaPessoaNoPacote;
  /** Este aparelho sabe os fins definitivos pela nuvem (`Sincronizador.temNuvem`): eles vão junto. */
  readonly temNuvem?: boolean;
  /** `<app>-<plataforma>@<versão>` de quem grava. */
  readonly gravadoPor: string;
  readonly limite?: Limite;
  readonly agora?: number;
  /** Cada documento de que vai alguma coisa. */
  readonly aoLevar?: (espaco: string, doc: string) => void;
}

export interface PacoteLido {
  readonly app: string;
  /** Os aparelhos para quem foi feito (só com o que lhes faltava); vazio = leva tudo. */
  readonly para: readonly string[];
  /** O aparelho que fez (endereço), a pessoa dele e o nome que ela deu. */
  readonly aparelho: string;
  readonly certificado: CertificadoDeAparelho;
  readonly pessoa: string;
  readonly nome: string;
  readonly criado: number;
  /** O que o aparelho que fez sabia, por espaço. */
  readonly vetores: Vetores;
  readonly envelopes: ReadonlyArray<{ readonly espaco: string; readonly doc: string; readonly bytes: Uint8Array }>;
  readonly certificados: readonly CertificadoDeAparelho[];
  /** As listas de membros, por espaço (só a forma foi conferida: quem confere as entradas é o app). */
  readonly listas: Readonly<Record<string, ListaDoEspaco>>;
  /** Os aparelhos que a pessoa do pacote tirou da conta (já conferido: assinado por ela). */
  readonly revogacoes: readonly Revogacao[];
  /** As gerações da chave de caixa dela; as declarações já conferidas. `null` = não vieram. */
  readonly caixas: CaixasDoPacote | null;
  readonly conta: ContaNoPacote | null;
  /** Os fins definitivos, por espaço e documento; `null` = quem fez não tem uma nuvem que conte as 48 h. */
  readonly definitivos: Readonly<Record<string, Readonly<Record<string, readonly string[]>>>> | null;
}

export type ErroDoPacote =
  /** não é um `.ekfr` */
  | 'nao-e-ekfr'
  /** é um `.ekfr` de outro tipo (um mundo do Maker, uma história do Writer) */
  | 'nao-e-pacote'
  /** de uma versão mais nova do pacote */
  | 'versao-nova'
  /** falta peça ou ela não fecha */
  | 'formato'
  /** a assinatura não confere com o aparelho do certificado */
  | 'assinatura'
  /** um arquivo foi trocado, tirado ou posto depois de assinado */
  | 'mexido'
  | 'grande';

const texto = (j: unknown): Uint8Array => bytesCanonicos(j as ValorCanonico);
const hash = (b: Uint8Array): string => paraBase64url(sha256(b));
const ehObjeto = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x);
const ehListaDe = (x: unknown, r: RegExp): x is string[] => Array.isArray(x) && x.every((s) => typeof s === 'string' && r.test(s));
const ehCaixa = (x: unknown): x is string => typeof x === 'string' && x.length <= CAIXA_MAXIMA && doBase64url(x) !== null;

function json(b: Uint8Array | undefined): unknown {
  try {
    return b ? JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(b)) : null;
  } catch {
    return null;
  }
}

/** Monta o `.ekfr` do pacote: os envelopes que faltam ao destino, o que este aparelho sabe e a assinatura. */
export async function montarPacote(m: MontarPacote): Promise<Uint8Array> {
  const limite = m.limite ?? SEM_LIMITE;
  const arquivos: Record<string, Uint8Array> = {};
  const vetores: Record<string, Resumo> = {};
  const aparelhos = new Set<string>();
  const definitivos: Record<string, Record<string, readonly string[]>> = {};
  const destinos = Object.keys(m.jaTem ?? {}).sort();
  if (!APP.test(m.app)) throw new RangeError(`app inválido: "${m.app}"`);
  if (!destinos.every((a) => ENDERECO.test(a))) throw new RangeError('destino inválido');
  for (const { espaco, docs, lista } of m.espacos) {
    if (!ESPACO.test(espaco)) throw new RangeError(`espaço inválido: "${espaco}"`);
    if (lista && lista.registro.length > 0) arquivos[`membros/${espaco}.json`] = bytesDaLista(lista);
    const meu = await resumoDoArmazem(m.armazem, docs);
    vetores[espaco] = meu;
    for (const doc of Object.keys(meu.docs)) {
      const registros = await m.armazem.registros(doc);
      let vai = false;
      for (const destino of destinos.length > 0 ? destinos : [null]) {
        for (const r of faltaNoOutro(registros, destino === null ? undefined : m.jaTem?.[destino]?.[espaco]?.docs[doc], limite)) {
          arquivos[`envelopes/${espaco}/${doc}/${r.aparelho}-${r.seq}.env`] = r.bytes;
          aparelhos.add(r.aparelho);
          vai = true;
        }
      }
      if (vai) m.aoLevar?.(espaco, doc);
    }
    if (m.temNuvem) {
      for (const doc of docs) {
        const fins = (await m.armazem.info(doc))?.ciclo?.definitivos ?? [];
        if (fins.length > 0) (definitivos[espaco] ??= {})[doc] = [...fins].sort();
      }
    }
  }
  for (const c of m.certificados ?? []) {
    const ok = conferirCertificado(c);
    if (ok.ok && aparelhos.has(ok.aparelho)) arquivos[`aparelhos/${ok.aparelho}.json`] = texto(c);
  }
  const { pessoa } = m.certificado;
  const daMesma = (p: { readonly assinar: string; readonly cifrar: string }) => p.assinar === pessoa.assinar && p.cifrar === pessoa.cifrar;
  for (const c of m.daPessoa?.certificados ?? []) {
    const ok = conferirCertificado(c);
    if (ok.ok && daMesma(c.pessoa)) arquivos[`aparelhos/${ok.aparelho}.json`] = texto(c);
  }
  for (const r of m.daPessoa?.revogacoes ?? []) if (conferirRevogacao(r) && daMesma(r.pessoa)) arquivos[`revogacoes/${r.aparelho}.json`] = texto(r);
  if (m.daPessoa?.caixas) arquivos['caixas.json'] = texto({ v: VERSAO_DO_PACOTE, ...m.daPessoa.caixas });
  if (m.daPessoa?.conta) arquivos['conta.json'] = texto({ v: VERSAO_DO_PACOTE, ...m.daPessoa.conta });
  if (m.temNuvem) arquivos['definitivos.json'] = texto({ v: VERSAO_DO_PACOTE, espacos: definitivos });
  arquivos['vetores.json'] = texto({ v: VERSAO_DO_PACOTE, espacos: vetores });
  const lista: Record<string, string> = {};
  for (const nome of Object.keys(arquivos).sort()) lista[nome] = hash(arquivos[nome] as Uint8Array);
  const manifesto = { v: VERSAO_DO_PACOTE, app: m.app, para: destinos, certificado: m.certificado, criado: m.agora ?? Date.now(), arquivos: lista };
  const corpo = texto(manifesto);
  arquivos['pacote.json'] = corpo;
  arquivos['pacote.sig'] = assinar(m.identidade, CONTEXTO_PACOTE, corpo);
  return gravarEkfr({ app: 'nucleo', tipo: 'pacote', formato: FORMATO_DO_PACOTE, gravadoPor: m.gravadoPor }, arquivos);
}

/** Lê e confere um pacote (a assinatura e cada arquivo). Os envelopes ainda passam pelo `Documento` de quem recebe. */
export function lerPacote(bytes: Uint8Array): { readonly ok: true; readonly pacote: PacoteLido } | { readonly ok: false; readonly erro: ErroDoPacote } {
  const falha = (erro: ErroDoPacote) => ({ ok: false, erro }) as const;
  let a: ReturnType<typeof lerEkfr>;
  try {
    // os tetos do pacote inteiro (R2e B5): um pacote feito de propósito não faz o "Trazer" usar gigabytes
    a = lerEkfr(bytes, { total: PACOTE_MAXIMO, arquivos: ARQUIVOS_NO_PACOTE });
  } catch (e) {
    if (e instanceof ErroArquivo) return falha(e.codigo === 'grande' ? 'grande' : e.codigo === 'envelope-novo' ? 'versao-nova' : 'nao-e-ekfr');
    return falha('nao-e-ekfr');
  }
  if (a.envelope.app !== 'nucleo' || a.envelope.tipo !== 'pacote') return falha('nao-e-pacote');
  if (Number(/^(\d+)\./.exec(a.envelope.formato)?.[1]) > VERSAO_DO_PACOTE) return falha('versao-nova');
  const corpo = a.arquivos['pacote.json'];
  const sig = a.arquivos['pacote.sig'];
  if (!corpo || !sig) return falha('formato');
  let manifesto: unknown;
  try {
    manifesto = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(corpo));
  } catch {
    return falha('formato');
  }
  if (!ehObjeto(manifesto) || !ehObjeto(manifesto['arquivos']) || typeof manifesto['criado'] !== 'number') return falha('formato');
  if (manifesto['v'] !== VERSAO_DO_PACOTE) return falha(typeof manifesto['v'] === 'number' && manifesto['v'] > VERSAO_DO_PACOTE ? 'versao-nova' : 'formato');
  const { app, para } = manifesto;
  if (typeof app !== 'string' || !APP.test(app) || !ehListaDe(para, ENDERECO)) return falha('formato');
  const cert = conferirCertificado(manifesto['certificado']);
  if (!cert.ok) return falha(cert.erro === 'assinatura' ? 'assinatura' : 'formato');
  // o corpo tem de ser o canônico (uma escrita só), e a assinatura, do aparelho do certificado
  let canonico: Uint8Array;
  try {
    canonico = texto(manifesto);
  } catch {
    return falha('formato');
  }
  if (canonico.length !== corpo.length || canonico.some((x, i) => x !== corpo[i])) return falha('formato');
  if (!conferirAssinatura(cert.publicas.assinar, CONTEXTO_PACOTE, corpo, sig)) return falha('assinatura');
  // cada arquivo listado está lá e é o mesmo; nada a mais
  const lista = manifesto['arquivos'];
  const presentes = Object.keys(a.arquivos).filter((n) => n !== 'pacote.json' && n !== 'pacote.sig');
  if (presentes.length !== Object.keys(lista).length) return falha('mexido');
  for (const nome of presentes) {
    const b = a.arquivos[nome] as Uint8Array;
    if (lista[nome] !== hash(b)) return falha('mexido');
  }
  // o que este aparelho sabia
  const vj = json(a.arquivos['vetores.json']);
  if (!ehObjeto(vj) || vj['v'] !== VERSAO_DO_PACOTE || !ehObjeto(vj['espacos'])) return falha('formato');
  const vetores: Record<string, Resumo> = {};
  for (const [espaco, r] of Object.entries(vj['espacos'])) {
    const lido = lerResumo(r);
    if (!ESPACO.test(espaco) || !lido) return falha('formato');
    vetores[espaco] = lido;
  }
  const envelopes: Array<{ espaco: string; doc: string; bytes: Uint8Array }> = [];
  const certificados: CertificadoDeAparelho[] = [];
  const listas: Record<string, ListaDoEspaco> = {};
  const revogacoes: Revogacao[] = [];
  let caixas: CaixasDoPacote | null = null;
  let conta: ContaNoPacote | null = null;
  let definitivos: PacoteLido['definitivos'] = null;
  for (const nome of presentes.sort()) {
    if (nome === 'vetores.json') continue;
    if (nome === 'caixas.json') {
      if (!(caixas = lerCaixas(json(a.arquivos[nome]), cert.pessoa))) return falha('formato');
      continue;
    }
    if (nome === 'conta.json') {
      if (!(conta = lerConta(json(a.arquivos[nome])))) return falha('formato');
      continue;
    }
    if (nome === 'definitivos.json') {
      if (!(definitivos = lerDefinitivos(json(a.arquivos[nome])))) return falha('formato');
      continue;
    }
    const b = a.arquivos[nome] as Uint8Array;
    const env = ENVELOPE_NO_PACOTE.exec(nome);
    if (env) {
      const e = lerEnvelope(b);
      // o nome tem de dizer o mesmo que o envelope
      if (!e || e.doc !== env[2] || e.aparelho !== env[3] || e.seq !== Number(env[4]) || e.tipo === 'presenca') return falha('formato');
      envelopes.push({ espaco: env[1] as string, doc: e.doc, bytes: b });
      continue;
    }
    const ap = APARELHO_NO_PACOTE.exec(nome);
    if (ap) {
      const c = json(b);
      const ok = conferirCertificado(c);
      if (!ok.ok || ok.aparelho !== ap[1]) return falha('formato');
      certificados.push(c as CertificadoDeAparelho);
      continue;
    }
    const rev = REVOGACAO_NO_PACOTE.exec(nome);
    if (rev) {
      const r = json(b);
      const ok = conferirRevogacao(r);
      // só a pessoa que fez o pacote tira aparelhos por ele, e só os dela
      if (!ok || ok.aparelho !== rev[1] || ok.pessoa !== cert.pessoa) return falha('formato');
      revogacoes.push(r as Revogacao);
      continue;
    }
    const membros = LISTA_NO_PACOTE.exec(nome);
    if (membros) {
      const lista = b.length > LISTA_MAXIMA ? null : listaDosBytes(b);
      if (!lista || lista.desde !== 0) return falha('formato');
      listas[membros[1] as string] = { registro: lista.registro, aparelhos: lista.aparelhos, declaracoes: lista.declaracoes };
      continue;
    }
    // pacotes/, conhecimento/: reservados; outro nome, não
    if (!/^(pacotes|conhecimento)\//.test(nome)) return falha('formato');
  }
  return {
    ok: true,
    pacote: {
      app,
      para,
      aparelho: cert.aparelho,
      certificado: manifesto['certificado'] as CertificadoDeAparelho,
      pessoa: cert.pessoa,
      nome: cert.nome,
      criado: manifesto['criado'],
      vetores,
      envelopes,
      certificados,
      listas,
      revogacoes,
      caixas,
      conta,
      definitivos,
    },
  };
}

/** As gerações de um pacote: a forma, e cada declaração assinada pela pessoa que fez. O segredo só o destino confere, ao abrir. */
function lerCaixas(x: unknown, pessoa: string): CaixasDoPacote | null {
  if (!ehObjeto(x) || x['v'] !== VERSAO_DO_PACOTE) return null;
  const { tem, declaracoes, para } = x;
  if (!Array.isArray(tem) || !tem.every((g) => GERACAO.test(String(g)) && typeof g === 'number') || !ehObjeto(declaracoes) || !ehObjeto(para)) return null;
  for (const [g, d] of Object.entries(declaracoes)) {
    const ok = conferirDeclaracaoDeCaixa(d);
    if (!ok || ok.pessoa !== pessoa || String(ok.geracao) !== g) return null;
  }
  for (const [aparelho, dele] of Object.entries(para)) {
    if (!enderecoValido(aparelho) || !ehObjeto(dele)) return null;
    // sem a declaração, quem recebe não teria com que conferir
    for (const [g, caixa] of Object.entries(dele)) if (!Object.hasOwn(declaracoes, g) || !ehCaixa(caixa)) return null;
  }
  return { tem, declaracoes, para } as unknown as CaixasDoPacote;
}

function lerConta(x: unknown): ContaNoPacote | null {
  if (!ehObjeto(x) || x['v'] !== VERSAO_DO_PACOTE) return null;
  const { geracao, caixa } = x;
  return typeof geracao === 'number' && GERACAO.test(String(geracao)) && ehCaixa(caixa) ? { geracao, caixa } : null;
}

function lerDefinitivos(x: unknown): NonNullable<PacoteLido['definitivos']> | null {
  if (!ehObjeto(x) || x['v'] !== VERSAO_DO_PACOTE || !ehObjeto(x['espacos'])) return null;
  for (const [espaco, docs] of Object.entries(x['espacos'])) {
    if (!ESPACO.test(espaco) || !ehObjeto(docs)) return null;
    for (const [doc, fins] of Object.entries(docs)) if (!DOC.test(doc) || !ehListaDe(fins, ID)) return null;
  }
  return x['espacos'] as NonNullable<PacoteLido['definitivos']>;
}

/** O nome do arquivo para o pendrive: `ekfrase-<app>-<aparelho>-<data>.ekfr`. */
export function nomeDoPacote(app: string, aparelho: string, agora = new Date()): string {
  if (!APP.test(app) || !ENDERECO.test(aparelho)) throw new RangeError('app ou endereço inválido');
  const d = agora.toISOString().slice(0, 16).replace(/[-:]/g, '').replace('T', '-');
  return `ekfrase-${app}-${aparelho.slice(0, 8)}-${d}.ekfr`;
}

/**
 * O pacote na lista dos caminhos ("Rede e aparelhos"): sempre `pela-tela`. Nunca leva nada sozinho; "Levar para o
 * pendrive" e "Trazer do pendrive" são o `levar` e o `trazer` do `Sincronizador`, que a tela Arquivos chama.
 */
export class TransportePacote implements Transporte {
  readonly id = 'pacote';
  readonly limite: Limite = SEM_LIMITE;
  readonly #avisos = new Avisos(desligado('pela-tela'));

  capacidade(): Capacidade {
    return this.#avisos.capacidade;
  }

  aoMudar(f: (c: Capacidade) => void): () => void {
    return this.#avisos.aoMudar(f);
  }

  aoReceber(f: (c: Chegada) => void): () => void {
    return this.#avisos.aoReceber(f);
  }

  abrir(_espaco: string, _fonte: Fonte): Promise<void> {
    return Promise.resolve();
  }

  enviar(): Promise<void> {
    return Promise.resolve();
  }

  presenca(): void {}

  fechar(): Promise<void> {
    return Promise.resolve();
  }
}

/** Uma assinatura de pacote em texto (para os casos de conformidade). */
export const assinaturaDoPacote = (bytes: Uint8Array): string | null => {
  try {
    const a = lerEkfr(bytes).arquivos['pacote.sig'];
    return a ? paraBase64url(a) : null;
  } catch {
    return null;
  }
};
