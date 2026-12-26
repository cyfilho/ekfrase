// SPDX-License-Identifier: AGPL-3.0-or-later

/**
 * O inventário de cada pessoa, por seção (hoje, só os livros da Biblioteca). Os `dados` de um item são de quem o tem: onde parou
 * e as anotações. A `contagem` é aberta e diz em quantos inventários cada item está, sem dizer de quem.
 */
import { DE_BRASILIA, type Banco } from './banco.ts';
import { Recusa, type Corpo } from './http.ts';
import { exigirConta, type Pedido } from './pedido.ts';

const SECOES = ['livros'];
const DADOS_BYTES = 512 * 1024;
const ITENS_MAXIMO = 2000;
const DATAS = `${DE_BRASILIA('adicionado_em')}, ${DE_BRASILIA('atualizado_em')}`;
const DE_UM = 'WHERE conta_id = ? AND secao = ? AND item = ?';

function lerSecao(v: unknown): string {
  if (typeof v !== 'string' || !SECOES.includes(v)) throw new Recusa('secao');
  return v;
}

function lerItem(v: unknown): string {
  if (typeof v !== 'string' || !/^[a-z0-9][a-z0-9-]{0,79}$/.test(v)) throw new Recusa('item');
  return v;
}

/** GET inventario: o que a pessoa tem, sem os dados de cada item. */
export function listar(p: Pedido): Corpo {
  const itens = p.b.linhas(`SELECT secao, item, ${DATAS} FROM inventario i WHERE conta_id = ? ORDER BY secao, i.adicionado_em DESC, item`, exigirConta(p));
  return { itens: itens.map((l) => ({ ...l })) };
}

/** POST inventario {secao, item}: pôr de novo não muda nada. */
export function por(p: Pedido): Corpo {
  const { b, corpo } = p;
  const conta = exigirConta(p);
  const secao = lerSecao(corpo['secao']);
  const item = lerItem(corpo['item']);
  if (Number(b.valor('SELECT COUNT(*) FROM inventario WHERE conta_id = ? AND secao = ?', conta, secao)) >= ITENS_MAXIMO) throw new Recusa('cheio', 409);
  b.executar('INSERT OR IGNORE INTO inventario (conta_id, secao, item) VALUES (?, ?, ?)', conta, secao, item);
  return {};
}

/** POST inventario/tirar {secao, item}: tira o item com os dados dele. */
export function tirar(p: Pedido): Corpo {
  p.b.executar(`DELETE FROM inventario ${DE_UM}`, exigirConta(p), lerSecao(p.corpo['secao']), lerItem(p.corpo['item']));
  return {};
}

/** GET inventario/item?secao=&item=. */
export function ver(p: Pedido): Corpo {
  const conta = exigirConta(p);
  const secao = lerSecao(p.busca.get('secao'));
  const item = lerItem(p.busca.get('item'));
  const l = p.b.linha(`SELECT dados, ${DATAS} FROM inventario ${DE_UM}`, conta, secao, item);
  if (!l) throw new Recusa('fora', 404);
  return { item: { secao, item, dados: l['dados'] === null ? null : JSON.parse(String(l['dados'])), adicionado_em: l['adicionado_em'], atualizado_em: l['atualizado_em'] } };
}

/** POST inventario/item {secao, item, dados}: só de um item que está no inventário. */
export function gravar(p: Pedido): Corpo {
  const { b, corpo } = p;
  const conta = exigirConta(p);
  const secao = lerSecao(corpo['secao']);
  const item = lerItem(corpo['item']);
  const dados = corpo['dados'];
  if (typeof dados !== 'object' || dados === null) throw new Recusa('dados');
  const json = JSON.stringify(dados);
  if (Buffer.byteLength(json) > DADOS_BYTES) throw new Recusa('grande', 413);
  if (b.executar(`UPDATE inventario SET dados = ?, atualizado_em = datetime('now') ${DE_UM}`, json, conta, secao, item).mudou === 0) throw new Recusa('fora', 404);
  return {};
}

/** GET inventario/contagem?secao= (sem login). */
export function contagem(b: Banco, busca: URLSearchParams): Corpo {
  const linhas = b.linhas('SELECT item, COUNT(*) AS n FROM inventario WHERE secao = ? GROUP BY item', lerSecao(busca.get('secao')));
  return { contagem: Object.fromEntries(linhas.map((l) => [String(l['item']), Number(l['n'])])) };
}
