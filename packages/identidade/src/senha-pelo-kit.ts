// SPDX-License-Identifier: MPL-2.0

/**
 * A senha nova pelo kit (`docs/protocolo/identidade/README.md` §15), num servidor sem e-mail: a pessoa das 12 palavras
 * assina a chave de entrar e o cofre novos. A conta é a dela: o servidor a acha pelo endereço, sem perguntar o e-mail. Desde a versão 2
 * (X13-9), o pedido diz para qual servidor é. A 1 não vale mais em nenhum.
 */
import { doBase64urlCom, paraBase64url } from './bytes.ts';
import { bytesCanonicos, type ValorCanonico } from './canonico.ts';
import { assinar, conferirAssinatura, enderecoValido, type Identidade } from './chaves.ts';
import { lerCofre, type Cofre } from './cofre.ts';
import { nomeDeServidorValido } from './servidor.ts';

export const CONTEXTO_SENHA_PELO_KIT = 'senha-pelo-kit';

export type SenhaPeloKit = {
  readonly v: 2;
  /** O endereço da pessoa. */
  readonly pessoa: string;
  /** O nome do servidor em que a senha muda (`servidor.ts`). */
  readonly servidor: string;
  /** A chave de entrar da senha nova (32 bytes em base64url). */
  readonly entrar: string;
  /** O cofre refeito com a senha nova. */
  readonly cofre: Cofre;
  /** O desafio que o servidor sorteou para este pedido (64 letras hex, vale uma vez). */
  readonly desafio: string;
  readonly assinatura: string;
};

const CAMPOS = 'assinatura,cofre,desafio,entrar,pessoa,servidor,v';

const bemEscrito = (p: Record<string, unknown>): boolean =>
  p['v'] === 2 &&
  enderecoValido(p['pessoa']) &&
  nomeDeServidorValido(p['servidor']) &&
  doBase64urlCom(p['entrar'], 32) !== null &&
  lerCofre(p['cofre']) !== null &&
  typeof p['desafio'] === 'string' &&
  /^[0-9a-f]{64}$/.test(p['desafio']);

/** A pessoa assina (contexto `senha-pelo-kit`, sobre o JSON canônico sem a `assinatura`). Lança `RangeError` com um campo mal escrito. */
export function assinarSenhaPeloKit(pessoa: Identidade, o: Pick<SenhaPeloKit, 'servidor' | 'entrar' | 'cofre' | 'desafio'>): SenhaPeloKit {
  const corpo = { v: 2 as const, pessoa: pessoa.endereco, servidor: o.servidor, entrar: o.entrar, cofre: o.cofre, desafio: o.desafio };
  if (!bemEscrito(corpo)) throw new RangeError('pedido inválido');
  return { ...corpo, assinatura: paraBase64url(assinar(pessoa, CONTEXTO_SENHA_PELO_KIT, bytesCanonicos(corpo))) };
}

/**
 * Confere com a pública de assinar da pessoa (a que o servidor guarda da conta), o desafio esperado e os nomes deste servidor.
 * Exatamente os campos do tipo: campo a mais ou a menos é `false`.
 */
export function conferirSenhaPeloKit(pedido: unknown, publicaDaPessoa: Uint8Array, desafio: string, servidores: readonly string[]): pedido is SenhaPeloKit {
  if (!pedido || typeof pedido !== 'object' || Array.isArray(pedido)) return false;
  const p = pedido as Record<string, unknown>;
  if (Object.keys(p).sort().join(',') !== CAMPOS || !bemEscrito(p) || p['desafio'] !== desafio || !servidores.includes(p['servidor'] as string)) return false;
  const assinatura = doBase64urlCom(p['assinatura'], 64);
  if (!assinatura) return false;
  const { assinatura: _, ...corpo } = p;
  return conferirAssinatura(publicaDaPessoa, CONTEXTO_SENHA_PELO_KIT, bytesCanonicos(corpo as ValorCanonico), assinatura);
}
