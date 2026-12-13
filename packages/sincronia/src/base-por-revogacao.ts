// SPDX-License-Identifier: MPL-2.0

/**
 * A BASE DEPOIS DA REVOGAÇÃO (RA-5/S1 e RA-3/M1): o ajudante comum do Writer, da Biblioteca, do castelo e dos outros.
 *
 * Depois de revogar um aparelho, o aparelho novo recusa os envelopes dele (`revogado`), e as mudanças dos outros aparelhos
 * que se apoiam neles ficam pendentes no Yjs: o aparelho novo não lê o que o revogado escreveu nem o que veio depois.
 * Quem sobreviveu e faz base (o dono, o editor) refaz a base do documento: o estado inteiro, assinado por um aparelho que
 * vale, e o aparelho novo lê tudo por ela.
 *
 * - **Depois de baixar, não ao abrir** (RA-3/M1): `emDia` espera o documento ficar em dia com a nuvem. Sem ficar, não faz
 *   nada agora (tenta na próxima abertura), para não refazer a base com o que ainda vai chegar.
 * - **Uma vez por revogação**: o `precisaBasePorRevogacao` só pede a cobertura que uma base nova consegue dar, e a base
 *   feita fica no armazém: é a marca deste aparelho (a abertura seguinte a vê e não faz outra). Outra revogação pede
 *   outra base. Duas chamadas ao mesmo tempo para o mesmo documento esperam a mesma vez.
 *
 * E A BASE DA CADEIA LONGA (RA-5/B2): `refazerBaseSeLonga` faz o mesmo quando os envelopes que nenhuma base cobre passam de
 * `max` (200): sem base, a cadeia cresce sem fim e todo aparelho novo baixa tudo. Espera baixar do mesmo jeito, e divide a
 * vez com o `refazerBaseSeRevogado` (os dois nunca fazem base juntos no mesmo documento).
 */
import type { Armazem } from './armazem.ts';
import type { Documento } from './documento.ts';
import type { Porteiro } from './porteiro.ts';

export interface OpcoesDaBasePorRevogacao {
  /**
   * Espera o documento ficar em dia com a nuvem (só o baixar); `false` = não ficou (sem internet, a ponte calada, o tempo
   * acabou): sem base nesta vez. Sem isto, não há nuvem (só o aparelho): está em dia.
   */
  readonly emDia?: () => Promise<boolean>;
}

export interface OpcoesDaBaseLonga extends OpcoesDaBasePorRevogacao {
  /** Quantos envelopes sem base o documento aguenta antes de ganhar uma (200). */
  readonly max?: number;
}

/** O padrão do `max`: passando disto, uma base. */
export const MAX_SEM_BASE = 200;

/** A vez de cada documento (a segunda chamada ao mesmo tempo espera a primeira e não faz outra base). */
const naVez = new WeakMap<Documento, Promise<boolean>>();

/**
 * Se o documento tem envelopes de um aparelho revogado ainda sem uma base que vale cobrindo-os, espera baixar e faz uma
 * base. Devolve se fez. Nunca lança: o que falhar fica para a próxima abertura.
 */
export function refazerBaseSeRevogado(doc: Documento, o: OpcoesDaBasePorRevogacao = {}): Promise<boolean> {
  const antes = naVez.get(doc) ?? Promise.resolve(false);
  const vez = antes.then(() => refazer(doc, o)).catch(() => false);
  naVez.set(doc, vez);
  return vez;
}

/**
 * Se o documento tem mais de `max` envelopes que nenhuma base que vale cobre (RA-5/B2), espera baixar e faz uma base.
 * Devolve se fez. Nunca lança: o que falhar fica para a próxima abertura.
 */
export function refazerBaseSeLonga(doc: Documento, o: OpcoesDaBaseLonga = {}): Promise<boolean> {
  const antes = naVez.get(doc) ?? Promise.resolve(false);
  const vez = antes.then(() => refazerLonga(doc, o)).catch(() => false);
  naVez.set(doc, vez);
  return vez;
}

async function refazerLonga(doc: Documento, o: OpcoesDaBaseLonga): Promise<boolean> {
  const max = o.max ?? MAX_SEM_BASE;
  if (!doc.podeFazerBase || (await doc.envelopesForaDaBase()) <= max) return false;
  if (o.emDia && !(await o.emDia().catch(() => false))) return false;
  // o que desceu enquanto esperava pode ter trazido a base de outro aparelho
  if ((await doc.envelopesForaDaBase()) <= max) return false;
  await doc.fazerBase();
  return true;
}

async function refazer(doc: Documento, o: OpcoesDaBasePorRevogacao): Promise<boolean> {
  if (!doc.podeFazerBase || !(await doc.precisaBasePorRevogacao())) return false;
  if (o.emDia && !(await o.emDia().catch(() => false))) return false;
  // o que desceu enquanto esperava pode ter trazido a base de outro aparelho que vale
  if (!(await doc.precisaBasePorRevogacao())) return false;
  await doc.fazerBase();
  return true;
}

/**
 * Algum aparelho com envelope neste documento está revogado? Sem abrir o documento: o app escolhe por aqui quais abrir
 * para o `refazerBaseSeRevogado`.
 */
export async function temAparelhoRevogado(armazem: Armazem, porteiro: Porteiro, doc: string): Promise<boolean> {
  for (const a of await armazem.aparelhos(doc)) {
    const x = porteiro.aparelho(a);
    if (!x.ok && x.erro === 'revogado') return true;
  }
  return false;
}

/**
 * Quantos envelopes (atualizações) do documento nenhuma base que vale cobre (RA-5/B2): a parte da cadeia que todo
 * aparelho novo baixa um por um. A base que vale é de um aparelho que o porteiro aceita e que não perdeu a cobertura.
 * Sem abrir o documento: o app escolhe por aqui quais abrir para o `refazerBaseSeLonga`.
 */
export async function contarForaDaBase(armazem: Armazem, porteiro: Porteiro, doc: string): Promise<number> {
  const regs = await armazem.registros(doc);
  const semCob = new Set((await armazem.semCobertura()).map((x) => x.aparelho));
  const coberto = new Map<string, number>();
  for (const b of regs) {
    if (b.tipo !== 'base' || semCob.has(b.aparelho) || !porteiro.aparelho(b.aparelho).ok) continue;
    for (const c of b.cobre) coberto.set(c.aparelho, Math.max(coberto.get(c.aparelho) ?? 0, c.seq));
  }
  let fora = 0;
  for (const r of regs) if (r.tipo === 'atualizacao' && r.seq > (coberto.get(r.aparelho) ?? 0)) fora++;
  return fora;
}
