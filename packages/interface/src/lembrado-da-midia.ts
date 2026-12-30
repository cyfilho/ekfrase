// SPDX-License-Identifier: MPL-2.0

/**
 * O QUE ESTE APARELHO SABE PELAS MÍDIAS (M1, `docs/ARQUITETURA.md` §7.6.1): os aparelhos da conta que só aparecem num pacote, o que
 * cada um já provou que tem e, em quem entrou sem internet, os dados da conta. Fica à parte do que o servidor diz
 * (`ekfrase.certificados.<pessoa>`), que é trocado inteiro a cada resposta dele. Só ler e gravar: quem confere é o `chaves.ts` e o
 * `por-midia.ts`. **Nada secreto** além do nome e do e-mail da conta.
 */
import { conferirCertificado, conferirRevogacao, type DeclaracaoDeCaixa } from '@ekfrase/identidade';
import type { Vetores } from '@ekfrase/transporte';
import { DA_MIDIA, gravarTexto, lerTexto } from './aparelho.ts';

/** Os dados da conta que vão na resposta de entrada e no `conta.json` de cada pacote. */
export interface DadosDaConta {
  readonly v: 1;
  readonly conta: { readonly id: number; readonly nome: string; readonly email: string; readonly papeis: readonly string[]; readonly equipe: boolean };
  /** A base da API do servidor da conta. */
  readonly servidor: string | null;
  /** A conta grava documentos na nuvem (`docs/espacos`)? */
  readonly grava: boolean;
  /** O Writer desta conta já está no formato novo (`escrita/migracao`)? */
  readonly writer: boolean;
  /** Quando o servidor disse isto: o mais novo vale. */
  readonly quando: number;
}

export interface OutroAparelho {
  /** As gerações da chave de caixa que ele provou ter. */
  readonly tem: readonly number[];
  /** App → o que ele tinha no último pacote que veio dele. */
  readonly apps: Readonly<Record<string, Vetores>>;
}

export interface LembradoDaMidia {
  readonly v: 1;
  /** Como este aparelho entrou na conta, se foi sem internet. */
  readonly entrou: 'pedido' | 'kit' | null;
  readonly dados: DadosDaConta | null;
  /** Os certificados e as revogações da pessoa que chegaram por uma mídia. */
  readonly certificados: readonly unknown[];
  readonly revogacoes: readonly unknown[];
  /** Geração → a declaração assinada pela pessoa: sem ela, a geração não pode ir para outro aparelho. */
  readonly declaracoes: Readonly<Record<string, DeclaracaoDeCaixa>>;
  /** Os que foram aprovados aqui e ainda não voltaram: endereço → a chave de cifrar (base64url). */
  readonly aprovados: Readonly<Record<string, string>>;
  /** Os certificados que o servidor ainda precisa conhecer (endereços). */
  readonly aEntregar: readonly string[];
  readonly outros: Readonly<Record<string, OutroAparelho>>;
}

const NADA: LembradoDaMidia = { v: 1, entrou: null, dados: null, certificados: [], revogacoes: [], declaracoes: {}, aprovados: {}, aEntregar: [], outros: {} };

export function lerLembrado(pessoa: string): LembradoDaMidia {
  try {
    const j = JSON.parse(lerTexto(DA_MIDIA + pessoa) ?? 'null') as LembradoDaMidia | null;
    return j?.v === 1 ? { ...NADA, ...j } : NADA;
  } catch {
    return NADA;
  }
}

export function mudarLembrado(pessoa: string, f: (l: LembradoDaMidia) => Partial<LembradoDaMidia>): LembradoDaMidia {
  const antes = lerLembrado(pessoa);
  const novo = { ...antes, ...f(antes) };
  if (!gravarTexto(DA_MIDIA + pessoa, JSON.stringify(novo))) {
    // sem lugar: o que cada um já tem é a parte grande, e sem ela o próximo pacote só vai maior
    gravarTexto(DA_MIDIA + pessoa, JSON.stringify({ ...novo, outros: {} }));
  }
  return novo;
}

/** O aparelho de cada certificado e de cada revogação DESTA pessoa; `null` se não confere ou se quem assinou foi outra. */
export const aparelhoDo =
  (pessoa: string) =>
  (certificado: unknown): string | null => {
    const c = conferirCertificado(certificado);
    return c.ok && c.pessoa === pessoa ? c.aparelho : null;
  };
export const aparelhoTirado =
  (pessoa: string) =>
  (revogacao: unknown): string | null => {
    const r = conferirRevogacao(revogacao);
    return r?.pessoa === pessoa ? r.aparelho : null;
  };

/** Junta sem repetir: de cada aparelho fica o primeiro. */
export function juntarPor(de: (x: unknown) => string | null, ...listas: readonly (readonly unknown[])[]): unknown[] {
  const m = new Map<string, unknown>();
  for (const x of listas.flat()) {
    const e = de(x);
    if (e !== null && !m.has(e)) m.set(e, x);
  }
  return [...m.values()];
}

/** Guarda as declarações das gerações, para poder entregá-las a quem só recebe por uma mídia. */
export function lembrarDeclaracoes(pessoa: string, declaracoes: readonly DeclaracaoDeCaixa[]): void {
  const tem = lerLembrado(pessoa).declaracoes;
  const novas = declaracoes.filter((d) => !tem[String(d.geracao)]);
  if (novas.length > 0) mudarLembrado(pessoa, (l) => ({ declaracoes: { ...l.declaracoes, ...Object.fromEntries(novas.map((d) => [String(d.geracao), d])) } }));
}
