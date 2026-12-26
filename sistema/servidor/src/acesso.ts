// SPDX-License-Identifier: AGPL-3.0-or-later

/**
 * Quem vê e quem escreve cada documento de um espaço. As regras são as do `@ekfrase/sincronia`, as mesmas que o app confere;
 * aqui fica o que é do banco: ler o papel, os escopos e os capítulos fechados, e na dúvida fechar (RA-1/B2 da ponte).
 */
import { ehDocDoEspaco, podeEscreverDoc, podeVerDoc, type Papel } from '@ekfrase/sincronia';
import type { Banco, Linha } from './banco.ts';
import { Recusa } from './http.ts';

export interface Acesso {
  readonly papel: Papel;
  /** `null` = acesso amplo (o dono e a lista `v: 1`). */
  readonly escopos: readonly string[] | null;
  readonly fechados: ReadonlySet<string>;
  /** A versão da lista de membros; `null` enquanto não há lista. */
  readonly listaV: number | null;
}

/** Uma lista JSON de textos; o que não for exatamente isso é `null`. */
function lerLista(json: unknown): readonly string[] | null {
  if (typeof json !== 'string' || json === '') return null;
  try {
    const d: unknown = JSON.parse(json);
    return Array.isArray(d) && d.every((x) => typeof x === 'string') ? d : null;
  } catch {
    return null;
  }
}

/**
 * O acesso de uma linha com `papel`, `escopos`, `escopos_fechados` e `lista_v`. Só a lista `v: 1` dá acesso amplo a quem não tem
 * escopos: na `v: 2`, ou sem lista, o que falta ou não se lê é nenhum escopo. Fechados que não se leem fecham todos os capítulos,
 * e só o `cap:<tag>` escrito continua valendo.
 */
export function acessoDe(l: Linha): Acesso {
  const listaV = l['lista_v'] === null ? null : Number(l['lista_v']);
  const escopos = listaV === 1 ? null : (lerLista(l['escopos']) ?? []);
  const semFechados = l['escopos_fechados'] === null || l['escopos_fechados'] === '';
  const fechados = semFechados ? [] : lerLista(l['escopos_fechados']);
  return {
    papel: String(l['papel']) as Papel,
    escopos: fechados === null || fechados.includes('*') ? (escopos?.flatMap((e) => (e === '*' ? ['capa', 'plan'] : e === 'caps' ? [] : [e])) ?? null) : escopos,
    fechados: new Set(fechados ?? []),
    listaV,
  };
}

/** O fim do espaço inteiro interessa a todo membro, seja qual for o escopo dele. */
export const podeVer = (a: Acesso, doc: string): boolean => ehDocDoEspaco(doc) || podeVerDoc(doc, a.papel, a.escopos, a.fechados);
export const podeEscrever = (a: Acesso, doc: string): boolean => podeEscreverDoc(doc, a.papel, a.escopos, a.fechados);

const ESCREVEM: readonly Papel[] = ['dono', 'admin', 'editor', 'escritor'];
/** O papel escreve em algum lugar do espaço. */
export const escreveNoEspaco = (a: Acesso): boolean => ESCREVEM.includes(a.papel);
export const comenta = (a: Acesso): boolean => a.papel === 'comentador' || escreveNoEspaco(a);
/** Na `v: 1` (o Maker), a dona e o editor; na `v: 2`, a dona e o administrador (o `editor` antigo vale como escritor). */
export const fazBase = (a: Acesso): boolean => a.papel === 'dono' || a.papel === (a.listaV === 1 ? 'editor' : 'admin');

export interface Espaco extends Acesso {
  readonly id: number;
  readonly nome: string;
  readonly dono: number;
}

/** O espaço de que a conta é membro. Quem não é membro recebe a mesma resposta, exista ele ou não. */
export function acharEspaco(b: Banco, nome: unknown, conta: number): Espaco | null {
  if (typeof nome !== 'string' || !/^[A-Za-z0-9_-]{8,64}$/.test(nome)) throw new Recusa('dados');
  const l = b.linha(
    `SELECT e.id, e.nome, e.dono_conta, e.escopos_fechados, e.lista_v, m.papel, m.escopos
       FROM doc_espacos e JOIN doc_membros m ON m.espaco_id = e.id AND m.conta_id = ? WHERE e.nome = ?`,
    conta,
    nome,
  );
  return l && { ...acessoDe(l), id: Number(l['id']), nome, dono: Number(l['dono_conta']) };
}
