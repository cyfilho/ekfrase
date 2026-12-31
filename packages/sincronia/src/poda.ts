// SPDX-License-Identifier: MPL-2.0

/**
 * A PODA (X13-7; `docs/protocolo/envelopes/README.md` §3.1): o servidor apaga as mudanças que uma base cobre, sem abrir a base.
 *
 * Cada aparelho só responde pela própria cadeia. A base que um aparelho faz na posição `n` leva tudo o que ele escreveu no
 * documento antes dela, e é ele quem pede a poda das mudanças DELE com `seq` menor que `n`. Nenhum aparelho pede a poda da cadeia
 * de outro: por isso ninguém fica esperando por um envelope que já saiu, nem quem ficou meses sem internet.
 */
import type { Armazem, Registro } from './armazem.ts';
import { ehDoCiclo } from './envelope.ts';

/** De quantas em quantas mudanças próprias um aparelho faz a base da cadeia dele. */
export const MUDANCAS_POR_BASE = 200;

/** Há pelo menos `minimo` mudanças deste aparelho depois da última base dele, e elas já pesam tanto quanto ela? */
export async function precisaDeBasePropria(armazem: Armazem, doc: string, eu: string, minimo: number): Promise<boolean> {
  const meus = await armazem.registros(doc, { aparelho: eu });
  const base = meus.filter((r) => r.tipo === 'base').at(-1);
  const depois = meus.filter((r) => r.tipo === 'atualizacao' && r.seq > (base?.seq ?? 0));
  return depois.length >= minimo && depois.reduce((s, r) => s + r.bytes.length, 0) >= (base?.bytes.length ?? 0);
}

export interface Poda {
  /** O id da base que cobre o que sai. */
  readonly base: string;
  readonly seq: number;
  /** Os números que saem, em intervalos `[de, até]`: só mudanças que este aparelho tem aqui e conferiu. */
  readonly sai: ReadonlyArray<readonly [number, number]>;
}

/**
 * O que este aparelho pode pedir para podar num documento, pelos envelopes DELE que estão aqui (`meus`, em ordem); `null` = nada.
 * A base tem de cobrir a cadeia dele até o envelope logo antes dela. Ficam as adoções, que levam dentro a assinatura de outra
 * pessoa (envelopes §2.2), e o fim, a volta e o ciente: a base não leva nenhum deles.
 */
export function podaDe(meus: readonly Registro[], eu: string): Poda | null {
  const base = meus.filter((r) => r.tipo === 'base' && r.aparelho === eu).at(-1);
  if (!base || !base.cobre.some((c) => c.aparelho === eu && c.seq === base.seq - 1 && c.id === base.anterior)) return null;
  const sai: [number, number][] = [];
  for (const r of meus) {
    if (r.aparelho !== eu || r.seq >= base.seq || ehDoCiclo(r.tipo) || (r.tipo === 'atualizacao' && r.vinculos.some((v) => v.aparelho !== eu))) continue;
    const ultimo = sai.at(-1);
    if (ultimo && ultimo[1] === r.seq - 1) ultimo[1] = r.seq;
    else sai.push([r.seq, r.seq]);
  }
  return sai.length > 0 ? { base: base.id, seq: base.seq, sai } : null;
}
