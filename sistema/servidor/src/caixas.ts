// SPDX-License-Identifier: AGPL-3.0-or-later

/**
 * O que um aparelho entrega a outro da mesma conta: a caixa de entrada de chaves (cifrada para quem recebe), o pedido
 * "confirme no outro aparelho" e a guarda (a metade da cópia da semente que fica aqui; a outra só o aparelho tem).
 */
import { canonico, doBase64url, enderecoDe, enderecoValido, nomeDeAparelho, publicasDoJson, publicasParaJson } from '@ekfrase/identidade';
import { avisarAConta } from './avisos.ts';
import type { Banco } from './banco.ts';
import { aparelhoForaDaConta, exigirTrancadoSemEspera } from './chaves.ts';
import { Recusa, type Corpo } from './http.ts';
import { exigirConta, type Pedido } from './pedido.ts';

const CAIXAS_POR_APARELHO = 100;
/** Em letras do base64url. */
const CAIXA_MAXIMO = 16384;
/** O começo (32) e a etiqueta (16) de uma caixa vazia. */
const CAIXA_MINIMO_BYTES = 48;
const PEDIDOS_ABERTOS = 3;
const APAGAR_MAXIMO = 500;
/** Um pedido fica aberto por 15 minutos. */
const ABERTO = `atendido_em IS NULL AND criado_em > datetime('now', '-15 minutes')`;

export const caixaValida = (x: unknown): x is string => typeof x === 'string' && x.length <= CAIXA_MAXIMO && (doBase64url(x)?.length ?? 0) >= CAIXA_MINIMO_BYTES;
const contextoValido = (x: unknown): x is string => typeof x === 'string' && /^[a-z][a-z0-9-]{0,62}(:[A-Za-z0-9._-]{1,128}){0,4}$/.test(x);
const ehId = (x: unknown): x is number => Number.isSafeInteger(x);
const interrogacoes = (n: number): string => Array(n).fill('?').join(', ');

export const deixarNaCaixa = (b: Banco, conta: number, para: string, contexto: string, caixa: string): number =>
  b.executar('INSERT INTO id_caixa_chaves (conta_id, para, contexto, caixa, de_conta) VALUES (?, ?, ?, ?, ?)', conta, para, contexto, caixa, conta).id;

/** Os endereços que esta sessão lê: o do aparelho dela e o dos aparelhos novos dos pedidos que ela abriu. */
function meusEnderecos({ b, s }: Pedido, conta: number): string[] {
  const pedidos = b.linhas(`SELECT aparelho FROM id_pedidos WHERE conta_id = ? AND id IN (${interrogacoes(s.pedidos.length)})`, conta, ...s.pedidos);
  return [...new Set([...(s.aparelho === null ? [] : [s.aparelho]), ...pedidos.map((l) => String(l['aparelho']))])];
}

/** GET chaves/caixa?para=<endereço>: o que espera por este aparelho, com a declaração de cada geração que chega. */
export function esperando(p: Pedido): Corpo {
  const conta = exigirConta(p);
  const para = p.busca.get('para') ?? '';
  if (!meusEnderecos(p, conta).includes(para)) throw new Recusa('proibido', 403);
  const caixas = p.b.linhas(`SELECT id, contexto, caixa, datetime(criada_em, '-3 hours') AS criada_em FROM id_caixa_chaves WHERE conta_id = ? AND para = ? ORDER BY id`, conta, para);
  const declaracoes: Record<string, unknown> = {};
  for (const c of caixas) {
    const g = /^caixa-da-pessoa:([1-9][0-9]{0,6})$/.exec(String(c['contexto']))?.[1];
    const d = g === undefined ? null : p.b.valor('SELECT declaracao FROM id_declaracoes WHERE conta_id = ? AND geracao = ?', conta, Number(g));
    if (g !== undefined && typeof d === 'string') declaracoes[g] = JSON.parse(d);
  }
  return { caixas, declaracoes };
}

/** POST chaves/caixa {para, contexto, caixa}: para outro aparelho da conta, ou para o aparelho novo de um pedido aberto. */
export function deixar(p: Pedido): Corpo {
  const { b, s, corpo } = p;
  const conta = exigirConta(p);
  if (s.aparelho === null) throw new Recusa('sem_aparelho', 409);
  const { para, contexto, caixa } = corpo;
  if (!enderecoValido(para) || !contextoValido(contexto) || !caixaValida(caixa)) throw new Recusa('chaves');
  // a geração da chave de caixa só chega pelo revogar, com a declaração que a pessoa assinou
  if (contexto.startsWith('caixa-da-pessoa')) throw new Recusa('contexto', 403);
  const pedido = b.linha(`SELECT id FROM id_pedidos WHERE conta_id = ? AND aparelho = ? AND ${ABERTO} ORDER BY id DESC LIMIT 1`, conta, para);
  if (!pedido && aparelhoForaDaConta(b, conta, para)) throw new Recusa('nao_existe', 404);
  if (para === s.aparelho) throw new Recusa('chaves');
  if (Number(b.valor('SELECT COUNT(*) FROM id_caixa_chaves WHERE conta_id = ? AND para = ?', conta, para)) >= CAIXAS_POR_APARELHO) throw new Recusa('cheia', 409);
  const id = deixarNaCaixa(b, conta, para, contexto, caixa);
  if (pedido) b.executar(`UPDATE id_pedidos SET atendido_em = datetime('now'), atendido_por = ? WHERE id = ?`, s.aparelho, pedido['id']!);
  return { id };
}

/** POST chaves/caixa/apagar {ids}: o aparelho já leu estas. */
export function apagar(p: Pedido): Corpo {
  const conta = exigirConta(p);
  const ids: unknown = p.corpo['ids'] ?? [];
  const meus = meusEnderecos(p, conta);
  if (!Array.isArray(ids) || ids.length > APAGAR_MAXIMO || meus.length === 0) throw new Recusa('dados');
  for (const id of ids.filter(ehId)) p.b.executar(`DELETE FROM id_caixa_chaves WHERE conta_id = ? AND id = ? AND para IN (${interrogacoes(meus.length)})`, conta, id, ...meus);
  return {};
}

/** POST chaves/pedidos {publicas, nome}: o aparelho novo, com o cofre trancado, pede a semente a um aparelho já usado. */
export function pedir(p: Pedido): Corpo {
  const { b, s, corpo } = p;
  const conta = exigirConta(p);
  exigirTrancadoSemEspera(b, conta);
  const publicas = publicasDoJson(corpo['publicas']);
  if (!publicas) throw new Recusa('chaves');
  const { nome } = corpo;
  if (typeof nome !== 'string' || nomeDeAparelho(nome) !== nome) throw new Recusa('nome');
  if (Number(b.valor(`SELECT COUNT(*) FROM id_pedidos WHERE conta_id = ? AND ${ABERTO}`, conta)) >= PEDIDOS_ABERTOS) throw new Recusa('muitos', 429);
  const aparelho = enderecoDe(publicas);
  const { id } = b.executar('INSERT INTO id_pedidos (conta_id, aparelho, publicas, nome) VALUES (?, ?, ?, ?)', conta, aparelho, canonico(publicasParaJson(publicas)), nome);
  s.guardarPedido(id);
  return { pedido: { id, aparelho } };
}

/** GET chaves/pedidos: os abertos que não são desta sessão, para este aparelho aprovar. */
export function pedidos(p: Pedido): Corpo {
  const conta = exigirConta(p);
  const linhas = p.b.linhas(`SELECT id, aparelho, publicas, nome, datetime(criado_em, '-3 hours') AS quando FROM id_pedidos WHERE conta_id = ? AND ${ABERTO} ORDER BY id`, conta);
  return {
    pedidos: linhas
      .filter((l) => !p.s.pedidos.includes(Number(l['id'])))
      .map((l) => ({ id: l['id'], aparelho: l['aparelho'], publicas: JSON.parse(String(l['publicas'])), nome: l['nome'], criado_em: l['quando'] })),
  };
}

/** POST chaves/pedidos/<id>/recusar: "não fui eu". */
export function recusar(p: Pedido): Corpo {
  p.b.executar(`UPDATE id_pedidos SET atendido_em = datetime('now'), recusado = 1 WHERE id = ? AND conta_id = ? AND atendido_em IS NULL`, p.id, exigirConta(p));
  return {};
}

/**
 * POST chaves/guarda {pedido?}: a guarda do aparelho desta sessão, para ele abrir a cópia que tem. Só com o cofre trancado:
 * sem `pedido`, para ele mesmo refazer o cofre; com `pedido`, para atender o pedido aberto de outra sessão.
 */
export function guarda(p: Pedido): Corpo {
  const { b, s, corpo } = p;
  const conta = exigirConta(p);
  exigirTrancadoSemEspera(b, conta);
  if (s.aparelho === null) throw new Recusa('sem_aparelho', 409);
  const pedido = corpo['pedido'] ?? null;
  const novo = ehId(pedido) && !s.pedidos.includes(pedido) ? b.valor(`SELECT nome FROM id_pedidos WHERE id = ? AND conta_id = ? AND ${ABERTO}`, pedido, conta) : null;
  if (pedido !== null && novo === null) throw new Recusa('pedido', 404);
  const g = b.linha('SELECT guarda, nome FROM id_aparelhos WHERE conta_id = ? AND endereco = ?', conta, s.aparelho);
  if (!g || g['guarda'] === null) throw new Recusa('sem_guarda', 409);
  const aparelho = String(g['nome']);
  avisarAConta(p, conta, {
    tipo: 'cofre_aberto',
    paragrafos: ['ola', novo === null ? 'texto_mesmo' : 'texto_outro', 'nao_fui'],
    p: { aparelho, novo: String(novo ?? aparelho) },
  });
  return { guarda: g['guarda'] };
}
