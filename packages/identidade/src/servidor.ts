// SPDX-License-Identifier: MPL-2.0

/**
 * O NOME DO SERVIDOR (X13-9; `docs/protocolo/identidade/README.md` §17): o que um pedido assinado leva para valer num servidor só. A mesma
 * pessoa pode ter conta em dois, e sem o nome um deles repassaria o desafio do outro e usaria lá o que ela assinou aqui.
 *
 * - num endereço `https`, é a origem (`https://ekfrase.com`): quem garante que a página fala com ela é o certificado;
 * - nos outros, é `no:` e o endereço do nó (o do descritor, `docs/protocolo/nos/`);
 * - a origem em `http` só serve ao servidor sem chave de nó, que é a ponte no computador de quem desenvolve.
 *
 * Cada servidor compara com o nome que ELE sabe ter, da configuração ou da chave dele, e nunca com o que o pedido HTTP diz.
 */
import { enderecoValido } from './chaves.ts';

export const NOME_DO_SERVIDOR_MAXIMO = 300;

const url = (x: string): URL | null => {
  try {
    return new URL(x);
  } catch {
    return null;
  }
};

/** O nome de um nó, pelo endereço dele (32 letras hex). */
export function nomeDoNo(endereco: string): string {
  if (!enderecoValido(endereco)) throw new RangeError('endereço de nó inválido');
  return `no:${endereco}`;
}

/** O nome que um endereço `https` já diz; `null` nos outros (ali, é preciso perguntar ao servidor). */
export function nomePeloEndereco(endereco: string): string | null {
  const u = url(endereco);
  return u?.protocol === 'https:' && u.origin.length <= NOME_DO_SERVIDOR_MAXIMO ? u.origin : null;
}

/** Está escrito do único jeito que vale? */
export function nomeDeServidorValido(x: unknown): x is string {
  if (typeof x !== 'string' || x.length > NOME_DO_SERVIDOR_MAXIMO) return false;
  if (x.startsWith('no:')) return enderecoValido(x.slice(3));
  return /^https?:/.test(x) && url(x)?.origin === x;
}

/** O endereço da web de um servidor, do único jeito que vale: o começo de tudo, sem usuário, busca nem `#`, terminado em `/`. */
export function enderecoDeServidor(x: unknown): x is string {
  if (typeof x !== 'string' || x.length > 300 || /[?#@]/.test(x)) return false;
  const u = url(x);
  return u !== null && /^https?:$/.test(u.protocol) && u.href === x && u.hostname !== '' && u.pathname.endsWith('/');
}
