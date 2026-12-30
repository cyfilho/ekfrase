// SPDX-License-Identifier: MPL-2.0

/**
 * O certificado do aparelho e a revogação (ARQUITETURA §5.1).
 *
 * A pessoa APRESENTA cada aparelho seu assinando um certificado com a chave dela: "este par é do meu notebook".
 * No dia a dia, o aparelho assina com a própria chave, e quem recebe confere o certificado para saber de quem é.
 * Aparelho perdido ou roubado: a pessoa assina uma REVOGAÇÃO; o que esse aparelho assinar dali em diante não entra
 * em lugar nenhum (o que ele já tinha mandado antes continua: não dá para "desver").
 *
 * Os dois são JSON; a assinatura cobre o JSON canônico (`canonico.ts`) do objeto sem o campo `assinatura`, com o
 * contexto `certificado-aparelho` ou `revogacao-aparelho`. Os dois levam as públicas da pessoa inteiras, para que um
 * certificado sozinho já prove a que endereço pertence o aparelho.
 */
import { doBase64urlCom, paraBase64url } from './bytes.ts';
import { bytesCanonicos, textoCanonicoValido } from './canonico.ts';
import { assinar, conferirAssinatura, enderecoDe, enderecoValido, publicasDoJson, publicasParaJson, type ChavesPublicas, type ChavesPublicasJson, type Identidade } from './chaves.ts';

export const CONTEXTO_CERTIFICADO = 'certificado-aparelho';
/** A prova de posse (R2e M4): o próprio aparelho assina o mesmo corpo ("sou eu, e sou desta pessoa"). */
export const CONTEXTO_POSSE = 'certificado-aparelho-posse';
export const CONTEXTO_REVOGACAO = 'revogacao-aparelho';

/** O nome do aparelho: de 1 a 60 caracteres depois de tirar os espaços das pontas. */
export const NOME_MAXIMO = 60;

/**
 * O certificado. A versão 2 (X4c-3, R2e M4) leva a `posse`: a assinatura do PRÓPRIO aparelho sobre o mesmo corpo, com o
 * contexto `certificado-aparelho-posse`. Sem ela (a versão 1, dos aparelhos registrados antes de 02/12/2026), qualquer
 * pessoa conseguiria dizer "este aparelho é meu" com as chaves públicas de um aparelho alheio. A versão 1 continua valendo
 * para quem já estava registrado; todo aparelho novo traz a 2.
 */
export type CertificadoDeAparelho = CertificadoV1 | CertificadoV2;

interface CorpoDoCertificado {
  readonly pessoa: ChavesPublicasJson;
  readonly aparelho: ChavesPublicasJson;
  /** Como a pessoa chama o aparelho ("Notebook da Ana"), em NFC. */
  readonly nome: string;
  /** Quando foi apresentado (milissegundos desde 1970, inteiro). */
  readonly criado: number;
  /** A da pessoa (contexto `certificado-aparelho`). */
  readonly assinatura: string;
}
export interface CertificadoV1 extends CorpoDoCertificado {
  readonly v: 1;
}
export interface CertificadoV2 extends CorpoDoCertificado {
  readonly v: 2;
  /** A do aparelho (contexto `certificado-aparelho-posse`). */
  readonly posse: string;
}

export interface Revogacao {
  readonly v: 1;
  readonly pessoa: ChavesPublicasJson;
  /** O endereço do aparelho revogado. */
  readonly aparelho: string;
  readonly quando: number;
  readonly assinatura: string;
}

export type ErroDeCertificado = 'formato' | 'assinatura' | 'posse' | 'outra-pessoa' | 'revogado';

export type AparelhoConferido =
  | {
      readonly ok: true;
      readonly pessoa: string;
      readonly aparelho: string;
      readonly publicas: ChavesPublicas;
      readonly nome: string;
      readonly criado: number;
      /** O aparelho assinou junto (versão 2)? */
      readonly posse: boolean;
    }
  | { readonly ok: false; readonly erro: ErroDeCertificado };

/** O nome normalizado, ou `null` se não serve (vazio, grande demais, com caractere de controle). */
export function nomeDeAparelho(nome: string): string | null {
  const n = nome.normalize('NFC').trim();
  if (n.length === 0 || [...n].length > NOME_MAXIMO || !textoCanonicoValido(n)) return null;
  return n;
}

const quandoValido = (n: unknown): n is number => typeof n === 'number' && Number.isSafeInteger(n) && n >= 0;

const temSegredos = (x: Identidade | ChavesPublicas): x is Identidade => 'segredos' in x;

/**
 * A pessoa apresenta um aparelho: o certificado assinado com a chave dela. Com a `Identidade` do aparelho (as chaves
 * dele, não só as públicas) sai a versão 2, que o aparelho assina junto (a prova de posse); só com as públicas, a versão
 * 1 de antes (os casos congelados e quem confere os certificados antigos). O app sempre passa a `Identidade`.
 */
export function emitirCertificado(pessoa: Identidade, aparelho: Identidade | ChavesPublicas, nome: string, criado: number = Date.now()): CertificadoDeAparelho {
  const n = nomeDeAparelho(nome);
  if (n === null) throw new RangeError('nome de aparelho inválido');
  if (!quandoValido(criado)) throw new RangeError('data inválida');
  if (!temSegredos(aparelho)) {
    const corpo = { v: 1, pessoa: publicasParaJson(pessoa.publicas), aparelho: publicasParaJson(aparelho), nome: n, criado } as const;
    return { ...corpo, assinatura: paraBase64url(assinar(pessoa, CONTEXTO_CERTIFICADO, bytesCanonicos(corpo))) };
  }
  const corpo = { v: 2, pessoa: publicasParaJson(pessoa.publicas), aparelho: publicasParaJson(aparelho.publicas), nome: n, criado } as const;
  const b = bytesCanonicos(corpo);
  return { ...corpo, posse: paraBase64url(assinar(aparelho, CONTEXTO_POSSE, b)), assinatura: paraBase64url(assinar(pessoa, CONTEXTO_CERTIFICADO, b)) };
}

/**
 * O certificado versão 2 em que ainda falta a `posse` (M1): a pessoa assina longe do aparelho, que só vai saber de quem é
 * quando a resposta chegar pela mídia, e então põe a assinatura dele. Sozinho não vale como certificado em lugar nenhum.
 */
export type CertificadoPorCompletar = Omit<CertificadoV2, 'posse'>;

export function emitirPorCompletar(pessoa: Identidade, aparelho: ChavesPublicas, nome: string, criado: number): CertificadoPorCompletar {
  if (nomeDeAparelho(nome) !== nome || !quandoValido(criado)) throw new RangeError('nome ou data inválidos');
  const corpo = { v: 2, pessoa: publicasParaJson(pessoa.publicas), aparelho: publicasParaJson(aparelho), nome, criado } as const;
  return { ...corpo, assinatura: paraBase64url(assinar(pessoa, CONTEXTO_CERTIFICADO, bytesCanonicos(corpo))) };
}

/** Confere a assinatura da pessoa num certificado por completar; `null` se não servir. */
export function conferirPorCompletar(c: unknown): { readonly pessoa: string; readonly aparelho: string; readonly publicas: ChavesPublicas; readonly nome: string; readonly criado: number } | null {
  if (!ehObjeto(c) || c['v'] !== 2 || !soEstesCampos(c, CAMPOS_V1)) return null;
  const pessoa = publicasDoJson(c['pessoa']);
  const aparelho = publicasDoJson(c['aparelho']);
  const { nome, criado } = c;
  const assinatura = doBase64urlCom(c['assinatura'], 64);
  if (!pessoa || !aparelho || !assinatura || typeof nome !== 'string' || nomeDeAparelho(nome) !== nome || !quandoValido(criado)) return null;
  const corpo = bytesCanonicos({ v: 2, pessoa: publicasParaJson(pessoa), aparelho: publicasParaJson(aparelho), nome, criado });
  if (!conferirAssinatura(pessoa.assinar, CONTEXTO_CERTIFICADO, corpo, assinatura)) return null;
  return { pessoa: enderecoDe(pessoa), aparelho: enderecoDe(aparelho), publicas: aparelho, nome, criado };
}

/** O aparelho põe a assinatura dele: sai um certificado versão 2 igual ao de quem entrou pela internet. */
export function completarCertificado(c: CertificadoPorCompletar, aparelho: Identidade): CertificadoV2 {
  const corpo = { v: 2, pessoa: c.pessoa, aparelho: c.aparelho, nome: c.nome, criado: c.criado } as const;
  return { ...corpo, posse: paraBase64url(assinar(aparelho, CONTEXTO_POSSE, bytesCanonicos({ ...corpo, pessoa: { ...c.pessoa }, aparelho: { ...c.aparelho } }))), assinatura: c.assinatura };
}

/** A pessoa revoga um aparelho (pelo endereço dele). */
export function revogarAparelho(pessoa: Identidade, aparelho: string, quando: number = Date.now()): Revogacao {
  if (!enderecoValido(aparelho)) throw new RangeError('endereço de aparelho inválido');
  if (!quandoValido(quando)) throw new RangeError('data inválida');
  const corpo = { v: 1, pessoa: publicasParaJson(pessoa.publicas), aparelho, quando } as const;
  const assinatura = assinar(pessoa, CONTEXTO_REVOGACAO, bytesCanonicos(corpo));
  return { ...corpo, assinatura: paraBase64url(assinatura) };
}

const ehObjeto = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x);
const soEstesCampos = (o: Record<string, unknown>, campos: readonly string[]) => Object.keys(o).length === campos.length && campos.every((c) => c in o);

const CAMPOS_V1 = ['v', 'pessoa', 'aparelho', 'nome', 'criado', 'assinatura'] as const;
const CAMPOS_V2 = [...CAMPOS_V1, 'posse'] as const;

/**
 * Confere só o certificado: o formato, a assinatura da pessoa e, na versão 2, a do aparelho (`posse`). Para saber se o
 * aparelho vale, use `conferirAparelho`.
 */
export function conferirCertificado(c: unknown): AparelhoConferido {
  if (!ehObjeto(c) || (c['v'] !== 1 && c['v'] !== 2) || !soEstesCampos(c, c['v'] === 1 ? CAMPOS_V1 : CAMPOS_V2)) return { ok: false, erro: 'formato' };
  const v = c['v'];
  const pessoa = publicasDoJson(c['pessoa']);
  const aparelho = publicasDoJson(c['aparelho']);
  const nome = c['nome'];
  const criado = c['criado'];
  const assinatura = doBase64urlCom(c['assinatura'], 64);
  const posse = v === 2 ? doBase64urlCom(c['posse'], 64) : null;
  if (!pessoa || !aparelho || !assinatura || (v === 2 && !posse) || typeof nome !== 'string' || nomeDeAparelho(nome) !== nome || !quandoValido(criado)) {
    return { ok: false, erro: 'formato' };
  }
  const corpo = bytesCanonicos({ v, pessoa: publicasParaJson(pessoa), aparelho: publicasParaJson(aparelho), nome, criado });
  if (!conferirAssinatura(pessoa.assinar, CONTEXTO_CERTIFICADO, corpo, assinatura)) return { ok: false, erro: 'assinatura' };
  if (posse && !conferirAssinatura(aparelho.assinar, CONTEXTO_POSSE, corpo, posse)) return { ok: false, erro: 'posse' };
  return { ok: true, pessoa: enderecoDe(pessoa), aparelho: enderecoDe(aparelho), publicas: aparelho, nome, criado, posse: v === 2 };
}

/** Confere uma revogação; devolve `{pessoa, aparelho}` (endereços) ou `null`. */
export function conferirRevogacao(r: unknown): { readonly pessoa: string; readonly aparelho: string; readonly quando: number } | null {
  if (!ehObjeto(r) || !soEstesCampos(r, ['v', 'pessoa', 'aparelho', 'quando', 'assinatura']) || r['v'] !== 1) return null;
  const pessoa = publicasDoJson(r['pessoa']);
  const aparelho = r['aparelho'];
  const quando = r['quando'];
  const assinatura = doBase64urlCom(r['assinatura'], 64);
  if (!pessoa || !assinatura || !enderecoValido(aparelho) || !quandoValido(quando)) return null;
  const corpo = { v: 1, pessoa: publicasParaJson(pessoa), aparelho, quando };
  if (!conferirAssinatura(pessoa.assinar, CONTEXTO_REVOGACAO, bytesCanonicos(corpo), assinatura)) return null;
  return { pessoa: enderecoDe(pessoa), aparelho, quando };
}

/**
 * O aparelho vale? Confere o certificado, que ele é da pessoa esperada (se `pessoa` for dado) e que nenhuma revogação
 * VÁLIDA dessa mesma pessoa o atinge. Revogação estragada, de outra pessoa ou de outro aparelho é ignorada.
 */
export function conferirAparelho(cert: unknown, opcoes: { readonly pessoa?: string; readonly revogacoes?: readonly unknown[] } = {}): AparelhoConferido {
  const c = conferirCertificado(cert);
  if (!c.ok) return c;
  if (opcoes.pessoa !== undefined && opcoes.pessoa !== c.pessoa) return { ok: false, erro: 'outra-pessoa' };
  for (const r of opcoes.revogacoes ?? []) {
    const rv = conferirRevogacao(r);
    if (rv && rv.pessoa === c.pessoa && rv.aparelho === c.aparelho) return { ok: false, erro: 'revogado' };
  }
  return c;
}
