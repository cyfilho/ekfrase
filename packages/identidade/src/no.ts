// SPDX-License-Identifier: MPL-2.0

/**
 * O DESCRITOR DE NÓ (X13-7, `docs/ARQUITETURA.md` §20.2; o formato em `docs/protocolo/nos/README.md`): o papel pequeno, assinado
 * pela chave do próprio nó, em que ele diz quem é, por onde se chega a ele, o que faz e em que horas atende. Serve igual ao servidor
 * de uma escola, à página de uma pessoa e a um nó de rádio.
 *
 * - **É o nó falando de si, e só isso.** A assinatura prova que foi ele, não que ele mereça confiança: quem autoriza um nó a guardar um
 *   espaço é o dono, na lista de membros (`guarda`). E um caminho escrito aqui só vale depois que, do outro lado, responder a chave deste nó.
 * - O endereço sai das duas públicas, como o de uma pessoa ou de um aparelho. A de cifrar é a do fio ao vivo (Noise).
 * - O que uma versão mais nova inventar (um tipo de caminho, um serviço) passa sem ser entendido. O que está torto não passa.
 * - Dado de fora estragado vira `null`, nunca exceção.
 */
import { sha256 } from '@noble/hashes/sha2.js';
import { doBase64urlCom, paraBase64url } from './bytes.ts';
import { bytesCanonicos, type ValorCanonico } from './canonico.ts';
import { nomeDeAparelho } from './certificado.ts';
import { assinar, conferirAssinatura, enderecoDe, enderecoValido, publicasDoJson, publicasParaJson, type ChavesPublicas, type ChavesPublicasJson, type Identidade } from './chaves.ts';

export const CONTEXTO_NO = 'descritor-no';
/** O descritor inteiro, em JSON canônico. */
export const DESCRITOR_BYTES = 8192;
export const CAMINHOS_DO_NO = 16;
export const SERVICOS_NO_DESCRITOR = 16;
export const JANELAS_DO_NO = 28;
/** Um descritor vale no máximo um ano e um dia. */
export const VALIDADE_DO_DESCRITOR = 366 * 86_400_000;
export const MINUTOS_DA_SEMANA = 7 * 24 * 60;

/** O que um nó pode fazer pelos outros, por enquanto. */
export const SERVICOS_DO_NO = ['guardar', 'pagina', 'repassar', 'sinalizar'] as const;
export type ServicoDoNo = (typeof SERVICOS_DO_NO)[number];

/**
 * Por onde se chega: um endereço da web (o começo de tudo, terminado em `/`; na internet, sempre `https`) ou um destino do Reticulum.
 */
export type CaminhoDoNo =
  | { readonly tipo: 'http'; readonly rede: 'local' | 'internet'; readonly url: string }
  | { readonly tipo: 'reticulum'; readonly destino: string };

/** `[de, até)` em minutos da semana, em UTC: 0 é segunda-feira à 0h. */
export type JanelaDoNo = readonly [de: number, ate: number];

export type DescritorDeNo = {
  readonly v: 1;
  readonly no: ChavesPublicasJson;
  readonly nome: string;
  readonly quando: number;
  readonly ate: number;
  readonly caminhos: readonly { readonly [campo: string]: ValorCanonico }[];
  readonly servicos: readonly string[];
  readonly horario: readonly JanelaDoNo[] | null;
  readonly assinatura: string;
};

export interface NoConferido {
  /** 32 letras hex: o endereço do nó. */
  readonly endereco: string;
  readonly publicas: ChavesPublicas;
  readonly nome: string;
  readonly quando: number;
  readonly ate: number;
  /** Só os que esta versão conhece, na ordem em que o nó prefere. */
  readonly caminhos: readonly CaminhoDoNo[];
  readonly servicos: readonly ServicoDoNo[];
  /** `null` = atende sempre. */
  readonly horario: readonly JanelaDoNo[] | null;
  /** O SHA-256 do descritor inteiro (com a assinatura), em base64url. */
  readonly id: string;
}

export interface DadosDoNo {
  readonly nome: string;
  readonly caminhos?: readonly CaminhoDoNo[];
  readonly servicos: readonly ServicoDoNo[];
  readonly horario?: readonly JanelaDoNo[] | null;
  readonly quando?: number;
  /** Até quando vale, em milissegundos a partir do `quando`. */
  readonly validade: number;
}

const SLUG = /^[a-z][a-z0-9-]{0,31}$/;
const ehObjeto = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x);
const soEstes = (o: Record<string, unknown>, campos: readonly string[]): boolean => Object.keys(o).length === campos.length && campos.every((c) => Object.hasOwn(o, c));
const inteiro = (n: unknown, min: number, max: number): n is number => typeof n === 'number' && Number.isSafeInteger(n) && n >= min && n <= max;
const conhecido = (s: string): s is ServicoDoNo => (SERVICOS_DO_NO as readonly string[]).includes(s);

/** Um endereço escrito do único jeito que vale: o do padrão de URL, sem usuário, busca nem `#`, terminado em `/`. */
function urlDoNo(u: unknown, rede: unknown): u is string {
  if (typeof u !== 'string' || u.length > 300) return false;
  let x: URL;
  try {
    x = new URL(u);
  } catch {
    return false;
  }
  if (x.protocol !== 'https:' && !(x.protocol === 'http:' && rede === 'local')) return false;
  return x.href === u && !/[?#@]/.test(u) && x.hostname !== '' && x.pathname.endsWith('/');
}

/** O caminho lido; `null` = de um tipo que esta versão não conhece; `false` = torto. */
function caminho(c: unknown): CaminhoDoNo | null | false {
  if (!ehObjeto(c) || typeof c['tipo'] !== 'string' || !SLUG.test(c['tipo'])) return false;
  if (c['tipo'] === 'http') {
    const { rede, url } = c;
    return soEstes(c, ['tipo', 'rede', 'url']) && (rede === 'local' || rede === 'internet') && urlDoNo(url, rede) && { tipo: 'http', rede, url };
  }
  if (c['tipo'] === 'reticulum') return soEstes(c, ['tipo', 'destino']) && enderecoValido(c['destino']) && { tipo: 'reticulum', destino: c['destino'] };
  return null;
}

/** As janelas em ordem e sem se tocar (a que passa da meia-noite de domingo vira duas). */
function horarioValido(h: unknown): h is readonly JanelaDoNo[] | null {
  if (h === null) return true;
  if (!Array.isArray(h) || h.length === 0 || h.length > JANELAS_DO_NO) return false;
  let fim = -1;
  for (const j of h as unknown[]) {
    if (!Array.isArray(j) || j.length !== 2 || !inteiro(j[0], fim + 1, MINUTOS_DA_SEMANA) || !inteiro(j[1], j[0] + 1, MINUTOS_DA_SEMANA)) return false;
    fim = j[1];
  }
  return true;
}

/** Confere um descritor de fora: a forma, os limites e a assinatura do nó. Não olha a validade (`noVencido`). */
export function lerDescritor(x: unknown): NoConferido | null {
  try {
    if (!ehObjeto(x) || !soEstes(x, ['v', 'no', 'nome', 'quando', 'ate', 'caminhos', 'servicos', 'horario', 'assinatura']) || x['v'] !== 1) return null;
    const { nome, quando, ate, caminhos, servicos, horario } = x;
    const publicas = publicasDoJson(x['no']);
    if (!publicas || !soEstes(x['no'] as Record<string, unknown>, ['assinar', 'cifrar'])) return null;
    if (typeof nome !== 'string' || nomeDeAparelho(nome) !== nome) return null;
    if (!inteiro(quando, 0, Number.MAX_SAFE_INTEGER) || !inteiro(ate, quando + 1, quando + VALIDADE_DO_DESCRITOR)) return null;
    if (!Array.isArray(caminhos) || caminhos.length > CAMINHOS_DO_NO) return null;
    const lidos = caminhos.map(caminho);
    if (lidos.includes(false)) return null;
    if (!Array.isArray(servicos) || servicos.length > SERVICOS_NO_DESCRITOR) return null;
    if (!servicos.every((s, i) => typeof s === 'string' && SLUG.test(s) && (i === 0 || (servicos[i - 1] as string) < s))) return null;
    if (!horarioValido(horario)) return null;
    const assinatura = doBase64urlCom(x['assinatura'], 64);
    if (!assinatura) return null;
    const inteira = bytesCanonicos(x as ValorCanonico);
    if (inteira.length > DESCRITOR_BYTES) return null;
    const { assinatura: _, ...corpo } = x;
    if (!conferirAssinatura(publicas.assinar, CONTEXTO_NO, bytesCanonicos(corpo as ValorCanonico), assinatura)) return null;
    return {
      endereco: enderecoDe(publicas),
      publicas,
      nome,
      quando,
      ate,
      caminhos: lidos.filter((c): c is CaminhoDoNo => c !== null && c !== false),
      servicos: (servicos as string[]).filter(conhecido),
      horario: horario && horario.map(([de, a]) => [de, a] as const),
      id: paraBase64url(sha256(inteira)),
    };
  } catch {
    return null; // um valor que o JSON canônico não aceita
  }
}

/** O nó assina o próprio descritor. Dados que o `lerDescritor` recusaria são erro de quem chama (`RangeError`). */
export function assinarDescritor(no: Identidade, d: DadosDoNo): DescritorDeNo {
  const quando = d.quando ?? Date.now();
  const corpo = {
    v: 1,
    no: publicasParaJson(no.publicas),
    nome: nomeDeAparelho(d.nome) ?? '',
    quando,
    ate: quando + d.validade,
    caminhos: (d.caminhos ?? []).map((c) => ({ ...c })),
    servicos: [...new Set(d.servicos)].sort(),
    horario: d.horario ?? null,
  } as const;
  let feito: DescritorDeNo | null;
  try {
    feito = { ...corpo, assinatura: paraBase64url(assinar(no, CONTEXTO_NO, bytesCanonicos(corpo))) };
  } catch {
    feito = null;
  }
  if (!feito || !lerDescritor(feito)) throw new RangeError('descritor de nó inválido');
  return feito;
}

/** Passou da validade? É só um aviso: num lugar sem internet o relógio pode estar errado, e o nó continua o mesmo. */
export const noVencido = (d: Pick<NoConferido, 'ate'>, agora: number = Date.now()): boolean => agora >= d.ate;

/** 1970-01-01 foi uma quinta-feira: a segunda-feira à 0h (UTC) que veio depois. */
const PRIMEIRA_SEGUNDA = 4 * 86_400_000;

/** O nó diz que atende nesta hora? */
export function noAberto(d: Pick<NoConferido, 'horario'>, agora: number = Date.now()): boolean {
  if (d.horario === null) return true;
  const semana = MINUTOS_DA_SEMANA * 60_000;
  const minuto = Math.floor(((((agora - PRIMEIRA_SEGUNDA) % semana) + semana) % semana) / 60_000);
  return d.horario.some(([de, ate]) => minuto >= de && minuto < ate);
}

/** Entre dois descritores do MESMO nó, o que vale: o mais novo e, no mesmo instante, o de id maior. De nós diferentes, `null`. */
export function descritorMaisNovo(a: NoConferido, b: NoConferido): NoConferido | null {
  if (a.endereco !== b.endereco) return null;
  if (a.quando !== b.quando) return a.quando > b.quando ? a : b;
  return a.id >= b.id ? a : b;
}
