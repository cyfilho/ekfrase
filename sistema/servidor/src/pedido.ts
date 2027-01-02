// SPDX-License-Identifier: AGPL-3.0-or-later

/** O que uma rota recebe, e o que várias delas leem ou conferem do mesmo jeito. */
import type { Avisar, QuemPede } from './aovivo.ts';
import type { Banco } from './banco.ts';
import type { Correio } from './correio.ts';
import { Recusa, texto, type Corpo } from './http.ts';
import { anotar, esquecerTentativas, exigirLimite, limiteDaSenhaAtual } from './limites.ts';
import { conferirEntrar } from './segredo.ts';
import type { Sessao } from './sessao.ts';

export interface Pedido {
  readonly b: Banco;
  readonly s: Sessao;
  readonly corpo: Corpo;
  /** O que veio depois do `?`. */
  readonly busca: URLSearchParams;
  /** O número do endereço (`chaves/pedidos/<id>/recusar`), ou 0. */
  readonly id: number;
  readonly ip: string;
  /** Os nomes deste servidor, para o pedido assinado que diz a qual servidor é (X13-9; identidade §17). Nunca vêm do pedido HTTP. */
  readonly servidores: readonly string[];
  /** O e-mail deste servidor, ou `null` quando ninguém o ligou. */
  readonly correio: Correio | null;
  /** Fica para depois da resposta: um e-mail não faz ninguém esperar, nem conta no tempo que ela diz se há conta. */
  depois(fazer: () => void): void;
  /** Um erro que não derruba o pedido de ninguém, mas que quem cuida do servidor precisa ver. */
  registrar(e: unknown): void;
  /** Os aparelhos com o fio ao vivo aberto. */
  readonly avisar: Avisar;
}

/** As rotas dos documentos servem também a quem pede pelo fio, onde não há sessão nem cookie: só a conta e o aparelho. */
export type PedidoDosDocs = Omit<Pedido, 's'> & { readonly s: QuemPede };

export const emailDo = (corpo: Corpo, campo = 'email'): string => texto(corpo, campo, 190).toLowerCase();

/** Um e-mail com cara de e-mail: uma arroba, sem espaço, e um domínio com ponto. */
export const emailValido = (e: string): boolean =>
  /^[a-z0-9.!#$%&'*+/=?^_`{|}~-]{1,64}@[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/.test(e) && !/^\.|\.\.|\.@/.test(e);

export const idiomaDo = (corpo: Corpo): string | null => {
  const i = texto(corpo, 'idioma', 16);
  return /^[a-z]{2,3}(-[A-Z]{2})?$/.test(i) ? i : null;
};

/** A conta desta sessão, ou `login`. A sessão de uma conta que passou a outro servidor recebe `conta_mudou`, com o endereço novo. */
export function exigirConta({ s }: { readonly s: QuemPede }): number {
  const id = s.contaId();
  if (id !== null) return id;
  const para = s.mudouPara?.() ?? null;
  throw para === null ? new Recusa('login', 401) : new Recusa('conta_mudou', 409, { para });
}

/** O pedido assinado é para este servidor? O nome errado diz isso, e não que a assinatura é falsa: com `assinatura`, o app apaga as chaves dele. */
export function exigirEsteServidor(p: Pick<Pedido, 'servidores'>, pedido: Corpo): void {
  if (typeof pedido['servidor'] !== 'string') throw new Recusa('versao');
  if (!p.servidores.includes(pedido['servidor'])) throw new Recusa('outro_servidor', 409);
}

/** O que muda a conta pede de novo a senha (a chave de entrar que o aparelho tira dela). */
export function exigirSenhaAtual({ b, corpo }: Pedido, conta: number, campo = 'entrar_atual'): void {
  const limite = limiteDaSenhaAtual(conta);
  exigirLimite(b, limite);
  if (!conferirEntrar(texto(corpo, campo, 64), String(b.valor('SELECT senha_hash FROM contas WHERE id = ?', conta)))) {
    anotar(b, limite);
    throw new Recusa('senha_atual', 403);
  }
  esquecerTentativas(b, limite);
}
