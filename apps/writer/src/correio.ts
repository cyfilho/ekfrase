// SPDX-License-Identifier: MPL-2.0

/**
 * O WRITER NO CORREIO (X7-3; `docs/ARQUITETURA.md` §8.1 e §8.2, `docs/notas/PLANO.md` §4): o Writer se apresenta ao
 * `Correio` do `@ekfrase/motor` pelo manifesto dele (`apps/writer/ekfrase.app.json`: dono dos tipos `historia` e `ideias`,
 * oferece `writer.ideias.criar`), e o Notas, que roda dentro do Writer (a tela "Notas"), entra com o dele
 * (`apps/notas/ekfrase.app.json`, que pede `writer.ideias.criar`). O "virar ideia" de uma nota é um pedido do Notas ao
 * Writer por aqui, conferido como todo pedido entre apps: a permissão e os dados copiados.
 */
import { Correio, lerManifestoApp, type ManifestoApp } from '@ekfrase/motor';
import type { Escrita } from '@ekfrase/writer-nucleo';

/** A Escrita de antes ou a do núcleo (X8-2): só o criar ideia. */
type QuemCriaIdeia = Pick<Escrita, 'criarIdeia'>;
import manifestoDoNotas from '../../notas/ekfrase.app.json';
import manifesto from '../ekfrase.app.json';
import { dividirIdeia } from './ideia-texto.ts';

/** A ação que cria uma ideia (o dono é o Writer). */
export const CRIAR_IDEIA = 'writer.ideias.criar';

const ID_NOTA = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
/** O maior texto que vira ideia (o de uma nota: 1 milhão de caracteres, `TEXTO_MAX`; o pedido do Correio já tem teto). */
const TEXTO_MAX = 1_000_000;

function lerManifesto(m: unknown): ManifestoApp {
  const l = lerManifestoApp(m);
  if (!l.ok) throw new Error(`ekfrase.app.json: ${l.erro} em ${l.onde}`);
  return l.valor;
}

/** Os dados do pedido, conferidos (dado de fora estragado = `null`). */
export function lerPedidoDeIdeia(d: unknown): { titulo: string; texto: string; deNota: string } | null {
  if (d === null || typeof d !== 'object' || Array.isArray(d)) return null;
  const { titulo, texto, deNota } = d as Record<string, unknown>;
  if (typeof titulo !== 'string' || typeof texto !== 'string' || typeof deNota !== 'string') return null;
  if (!ID_NOTA.test(deNota) || titulo.length + texto.length > TEXTO_MAX || (!titulo.trim() && !texto.trim())) return null;
  return { titulo, texto, deNota };
}

let correio: Correio | null = null;
let escrita: QuemCriaIdeia | null = null;

/** A sessão de agora (o armazém em que as ideias entram); `null` = nenhuma (o pedido volta `falhou`). */
export function usarEscrita(e: QuemCriaIdeia | null): void {
  escrita = e;
}

/** O correio desta página, com o Writer e o Notas registrados (criado na primeira vez). */
export function correioDoWriter(): Correio {
  if (correio) return correio;
  const c = new Correio();
  c.registrarApp(lerManifesto(manifesto), async (msg) => {
    if (msg.acao !== CRIAR_IDEIA) throw new Error('acao');
    const p = lerPedidoDeIdeia(msg.dados);
    if (!p || !escrita) throw new Error('dados');
    // o título da nota vira o da ideia; o que passa de 80 letras fica inteiro no texto (como a ideia rápida)
    const d = p.titulo.trim() ? dividirIdeia(`${p.titulo.trim()}\n${p.texto}`) : dividirIdeia(p.texto);
    const ideia = await escrita.criarIdeia({ ...d, tipo: 'outro', historia: null, de_nota: p.deNota });
    return { id: ideia.id };
  });
  c.registrarApp(lerManifesto(manifestoDoNotas));
  correio = c;
  return c;
}

/** O Notas pede ao Writer uma ideia; devolve o id dela, ou `null`. */
export async function pedirIdeia(pedido: { titulo: string; texto: string; deNota: string }): Promise<string | null> {
  const r = await correioDoWriter().pedir('app:notas', CRIAR_IDEIA, pedido);
  if (!r.ok) return null;
  const id = (r.valor as { id?: unknown } | null)?.id;
  return typeof id === 'string' ? id : null;
}
