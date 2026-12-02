// SPDX-License-Identifier: MPL-2.0

/**
 * A MENSAGEM do Motor (ARQUITETURA §8.1; especificação §1):
 * `{ v: 1, id, de, para, tipo: "pedido" | "resposta" | "evento", acao, dados }`.
 * A resposta leva o mesmo `id` do pedido e `dados` = `{ok: true, valor}` ou `{ok: false, erro}`.
 */
import { ACAO, lerQuem, type Quem } from './nomes.ts';

export type TipoDeMensagem = 'pedido' | 'resposta' | 'evento';

export interface Mensagem {
  readonly v: 1;
  readonly id: string;
  readonly de: Quem;
  readonly para: Quem;
  readonly tipo: TipoDeMensagem;
  readonly acao: string;
  readonly dados: unknown;
}

export type Resposta = { ok: true; valor: unknown } | { ok: false; erro: ErroDoCorreio };

/** Os erros do correio; o texto de cada um é `motor.erro.<codigo>` nos idiomas. */
export type ErroDoCorreio =
  | 'formato'
  | 'remetente-falso'
  | 'desconhecido'
  | 'sem-dono'
  | 'sem-permissao'
  | 'sem-confirmacao'
  | 'grande-demais'
  | 'demorou'
  | 'falhou';

/** O teto dos `dados` de uma mensagem (em JSON). */
export const TETO_DOS_DADOS = 256 * 1024;
const ID = /^[A-Za-z0-9_-]{1,64}$/;

/** Os `dados` só podem ser JSON (nada de função, de data, de laço); `null` se não forem ou passarem do teto. */
export function copiaJson(dados: unknown): { ok: true; valor: unknown } | { ok: false; erro: 'formato' | 'grande-demais' } {
  let texto: string | undefined;
  try {
    texto = JSON.stringify(dados ?? null);
  } catch {
    return { ok: false, erro: 'formato' };
  }
  if (texto === undefined) return { ok: false, erro: 'formato' };
  if (texto.length > TETO_DOS_DADOS) return { ok: false, erro: 'grande-demais' };
  return { ok: true, valor: JSON.parse(texto) as unknown };
}

/** Lê uma mensagem de fora (a caixa, outra aba, o Motor desktop). Qualquer coisa fora da regra = `null`. */
export function lerMensagem(x: unknown): Mensagem | null {
  if (x === null || typeof x !== 'object' || Array.isArray(x)) return null;
  const o = x as Record<string, unknown>;
  const campos = ['v', 'id', 'de', 'para', 'tipo', 'acao', 'dados'];
  if (Object.keys(o).length !== campos.length || !campos.every((c) => c in o)) return null;
  if (o['v'] !== 1 || typeof o['id'] !== 'string' || !ID.test(o['id'])) return null;
  if (!lerQuem(o['de']) || !lerQuem(o['para'])) return null;
  if (o['tipo'] !== 'pedido' && o['tipo'] !== 'resposta' && o['tipo'] !== 'evento') return null;
  if (typeof o['acao'] !== 'string' || !ACAO.test(o['acao'])) return null;
  const dados = copiaJson(o['dados']);
  if (!dados.ok) return null;
  return { v: 1, id: o['id'], de: o['de'] as Quem, para: o['para'] as Quem, tipo: o['tipo'], acao: o['acao'], dados: dados.valor };
}

let contador = 0;
/** Um id novo de mensagem (único neste aparelho; não precisa ser secreto). */
export function novoId(): string {
  contador = (contador + 1) % 1e9;
  return `${Date.now().toString(36)}-${contador.toString(36)}-${Math.floor(Math.random() * 36 ** 4).toString(36)}`;
}
