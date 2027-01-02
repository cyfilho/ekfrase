// SPDX-License-Identifier: MPL-2.0

/**
 * A PESSOA PEDE UMA CONTA NUM SERVIDOR, E AVISA O QUE ELA DEIXA (X13-9; `docs/protocolo/identidade/README.md` §17 e §18). Os dois pedidos são
 * assinados com a chave da pessoa, que só se abre com a senha ou com o kit: um aparelho sozinho não cria conta em nome dela nem a muda.
 */
import { sha256 } from '@noble/hashes/sha2.js';
import { doBase64urlCom, paraBase64url } from './bytes.ts';
import { bytesCanonicos, type ValorCanonico } from './canonico.ts';
import { assinar, conferirAssinatura, enderecoValido, type Identidade } from './chaves.ts';
import { enderecoDeServidor, nomeDeServidorValido } from './servidor.ts';

export const CONTEXTO_CRIAR_CONTA = 'criar-conta';
export const CONTEXTO_MUDAR_CONTA = 'mudar-conta';

export type PedidoDeConta = {
  readonly v: 1;
  /** O endereço da pessoa. */
  readonly pessoa: string;
  /** O nome do servidor em que a conta nasce. */
  readonly servidor: string;
  /** O SHA-256 (base64url) do JSON canônico do pacote das chaves, sem o campo `pedido`. */
  readonly pacote: string;
  /** O desafio da sessão em que o pacote vai (64 letras hex). */
  readonly desafio: string;
  readonly assinatura: string;
};

export type PedidoDeMudanca = {
  readonly v: 1;
  readonly pessoa: string;
  /** O nome do servidor que a conta deixa. */
  readonly servidor: string;
  /** O endereço da web do servidor em que a conta está agora (terminado em `/`). */
  readonly para: string;
  /** O desafio que o servidor sorteou para este pedido (64 letras hex, vale uma vez). */
  readonly desafio: string;
  readonly assinatura: string;
};

const ehObjeto = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x);
const desafioValido = (d: unknown): d is string => typeof d === 'string' && /^[0-9a-f]{64}$/.test(d);
const comuns = (p: Record<string, unknown>): boolean => p['v'] === 1 && enderecoValido(p['pessoa']) && nomeDeServidorValido(p['servidor']) && desafioValido(p['desafio']);
const contaBemEscrita = (p: Record<string, unknown>): boolean => comuns(p) && doBase64urlCom(p['pacote'], 32) !== null;
const mudancaBemEscrita = (p: Record<string, unknown>): boolean => comuns(p) && enderecoDeServidor(p['para']);

function assinado<T extends ValorCanonico>(pessoa: Identidade, contexto: string, corpo: T): T & { readonly assinatura: string } {
  return { ...(corpo as object), assinatura: paraBase64url(assinar(pessoa, contexto, bytesCanonicos(corpo))) } as unknown as T & { readonly assinatura: string };
}

function confere(pedido: unknown, campos: string, bemEscrito: (p: Record<string, unknown>) => boolean, contexto: string, publica: Uint8Array): pedido is Record<string, unknown> {
  if (!ehObjeto(pedido) || Object.keys(pedido).sort().join(',') !== campos || !bemEscrito(pedido)) return false;
  const assinatura = doBase64urlCom(pedido['assinatura'], 64);
  if (!assinatura) return false;
  const { assinatura: _, ...corpo } = pedido;
  return conferirAssinatura(publica, contexto, bytesCanonicos(corpo as ValorCanonico), assinatura);
}

/** O resumo do pacote das chaves, sem o campo `pedido`. Lança com um pacote que o JSON canônico não aceita. */
export function resumoDoPacote(pacote: object): string {
  const { pedido: _, ...resto } = pacote as Record<string, unknown>;
  return paraBase64url(sha256(bytesCanonicos(resto as ValorCanonico)));
}

/** A pessoa pede a conta (contexto `criar-conta`). Vai no campo `pedido` do próprio pacote. `RangeError` com um campo mal escrito. */
export function assinarPedidoDeConta(pessoa: Identidade, o: { readonly servidor: string; readonly pacote: object; readonly desafio: string }): PedidoDeConta {
  const corpo = { v: 1 as const, pessoa: pessoa.endereco, servidor: o.servidor, pacote: resumoDoPacote(o.pacote), desafio: o.desafio };
  if (!contaBemEscrita(corpo)) throw new RangeError('pedido inválido');
  return assinado(pessoa, CONTEXTO_CRIAR_CONTA, corpo);
}

/** O pedido é desta pessoa, para um destes nomes, sobre este pacote e este desafio? Campo a mais ou a menos é `false`. */
export function conferirPedidoDeConta(
  pedido: unknown,
  publicaDaPessoa: Uint8Array,
  o: { readonly servidores: readonly string[]; readonly pacote: object; readonly desafio: string },
): pedido is PedidoDeConta {
  if (!confere(pedido, 'assinatura,desafio,pacote,pessoa,servidor,v', contaBemEscrita, CONTEXTO_CRIAR_CONTA, publicaDaPessoa)) return false;
  if (pedido['desafio'] !== o.desafio || !o.servidores.includes(pedido['servidor'] as string)) return false;
  try {
    return pedido['pacote'] === resumoDoPacote(o.pacote);
  } catch {
    return false;
  }
}

/** A pessoa avisa o servidor que a conta dela passou a outro (contexto `mudar-conta`). */
export function assinarMudancaDeConta(pessoa: Identidade, o: { readonly servidor: string; readonly para: string; readonly desafio: string }): PedidoDeMudanca {
  const corpo = { v: 1 as const, pessoa: pessoa.endereco, servidor: o.servidor, para: o.para, desafio: o.desafio };
  if (!mudancaBemEscrita(corpo)) throw new RangeError('pedido inválido');
  return assinado(pessoa, CONTEXTO_MUDAR_CONTA, corpo);
}

export function conferirMudancaDeConta(pedido: unknown, publicaDaPessoa: Uint8Array, o: { readonly servidores: readonly string[]; readonly desafio: string }): pedido is PedidoDeMudanca {
  return (
    confere(pedido, 'assinatura,desafio,para,pessoa,servidor,v', mudancaBemEscrita, CONTEXTO_MUDAR_CONTA, publicaDaPessoa) &&
    pedido['desafio'] === o.desafio &&
    o.servidores.includes(pedido['servidor'] as string)
  );
}
