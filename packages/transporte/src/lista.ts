// SPDX-License-Identifier: MPL-2.0

/**
 * A LISTA DE MEMBROS NOS CAMINHOS SEM SERVIDOR (X13-6; `docs/protocolo/transporte/README.md` §3 e §4.2). Pela nuvem ela anda no
 * `docs/membros`; aqui, no pacote do pendrive e no fio entre dois aparelhos, junto com os certificados e as declarações de que quem
 * recebe precisa para conferir. Os nomes das pessoas nunca vão: a lista inteira chega a todo membro.
 *
 * Este pacote só leva: quem confere cada entrada, escolhe entre dois ramos e passa ao porteiro é o app (`lerRegistro`, `escolherRamo`).
 */
import { bytesCanonicos, type ValorCanonico } from '@ekfrase/identidade';
import { ENTRADAS_MAXIMO, idDaEntrada, type EntradaDeMembros } from '@ekfrase/sincronia';
import { deflateSync, inflateSync } from 'fflate';

export interface ListaDoEspaco {
  /** As entradas, da primeira à última. */
  readonly registro: readonly EntradaDeMembros[];
  /** Os aparelhos das pessoas da lista, como no `docs/membros`: `{certificado, revogacao}`. */
  readonly aparelhos: readonly unknown[];
  /** As declarações de chave de caixa delas (para lhes entregar chaves). */
  readonly declaracoes: readonly unknown[];
}

/** Uma parte da lista: as entradas depois da `desde` (0 = a lista inteira). */
export interface ParteDaLista extends ListaDoEspaco {
  readonly desde: number;
}

/** A lista descomprimida não passa disto, nem os certificados e as declarações deste número. */
export const LISTA_MAXIMA = 16 * 1024 * 1024;
const PESSOAS_NA_LISTA = 5000;
/** O DEFLATE não passa de ~1032 vezes. */
const RAZAO_DO_DEFLATE = 1040;

const ehObjeto = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x);

/** A forma de uma lista que veio de fora (as entradas ainda não foram conferidas); `null` = estragada. */
export function lerListaDoEspaco(x: unknown): ParteDaLista | null {
  if (!ehObjeto(x) || x['v'] !== 1) return null;
  const { desde, registro, aparelhos, declaracoes } = x;
  if (typeof desde !== 'number' || !Number.isInteger(desde) || desde < 0 || desde > ENTRADAS_MAXIMO) return null;
  if (!Array.isArray(registro) || registro.length === 0 || registro.length > ENTRADAS_MAXIMO || !registro.every(ehObjeto)) return null;
  if (!Array.isArray(aparelhos) || !Array.isArray(declaracoes) || aparelhos.length > PESSOAS_NA_LISTA || declaracoes.length > PESSOAS_NA_LISTA) return null;
  return { desde, registro: registro as unknown as EntradaDeMembros[], aparelhos, declaracoes };
}

/** O JSON canônico da lista (o arquivo `membros/<espaço>.json` do pacote), inteira ou a partir de uma entrada. */
export const bytesDaLista = (l: ListaDoEspaco, desde = 0): Uint8Array =>
  bytesCanonicos({ v: 1, desde, registro: l.registro.slice(desde), aparelhos: l.aparelhos, declaracoes: l.declaracoes } as unknown as ValorCanonico);

export function listaDosBytes(b: Uint8Array): ParteDaLista | null {
  try {
    return lerListaDoEspaco(JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(b)));
  } catch {
    return null;
  }
}

export const comprimirLista = (l: ListaDoEspaco, desde: number): Uint8Array => deflateSync(bytesDaLista(l, desde), { level: 9 });

export function descomprimirLista(b: Uint8Array): ParteDaLista | null {
  try {
    const j = inflateSync(b, { out: new Uint8Array(Math.min(LISTA_MAXIMA + 1, b.length * RAZAO_DO_DEFLATE + 1024)) });
    return j.length > LISTA_MAXIMA ? null : listaDosBytes(j);
  } catch {
    return null;
  }
}

/** Onde uma lista está: quantas entradas e o id da última (`0` e '' = sem lista). */
export interface PontaDaLista {
  readonly n: number;
  readonly id: string;
}

export function pontaDaLista(l: Pick<ListaDoEspaco, 'registro'> | null): PontaDaLista {
  const u = l?.registro.at(-1);
  try {
    return u && l ? { n: l.registro.length, id: idDaEntrada(u) } : { n: 0, id: '' };
  } catch {
    return { n: 0, id: '' };
  }
}

/** A lista inteira, com o começo que já se tem e a parte que chegou; `null` = falta um pedaço no meio. */
export function juntarParte(minha: ListaDoEspaco | null, parte: ParteDaLista): ListaDoEspaco | null {
  if (parte.desde > (minha?.registro.length ?? 0)) return null;
  return { registro: [...(minha?.registro.slice(0, parte.desde) ?? []), ...parte.registro], aparelhos: parte.aparelhos, declaracoes: parte.declaracoes };
}
