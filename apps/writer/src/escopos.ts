// SPDX-License-Identifier: MPL-2.0

/**
 * O que um acesso por capítulos quer dizer para a tela (RA-4/M2 e B7): o `*` e o `caps` levam também os capítulos que
 * nascerem depois; uma lista é "os de agora", e o capítulo novo quem cuida da história libera (a árvore pergunta ao criar).
 * Sem Preact: os testes (`writer-x9`) importam daqui.
 */

export interface CapituloDoEscopo {
  readonly id: string;
  readonly tag: string | null;
  readonly fechado: boolean;
}

export interface MembroDoEscopo {
  readonly endereco: string;
  readonly papel: string;
  readonly escopos: readonly string[] | null;
}

/** Os escopos `cap:<tag>` dos capítulos abertos (os que o "todos" de uma lista leva). */
export function escoposAbertos(caps: readonly CapituloDoEscopo[]): string[] {
  return caps.filter((c) => c.tag && !c.fechado).map((c) => `cap:${c.tag}`);
}

/** Uma lista (sem `*` nem `caps`) que tem todos os capítulos abertos de agora; `vazioVale`: sem capítulo aberto, vale. */
export function temOsDeAgora(escopos: readonly string[] | null, caps: readonly CapituloDoEscopo[], vazioVale = false): boolean {
  if (!escopos || temTodos(escopos)) return false;
  const abertos = escoposAbertos(caps);
  if (abertos.length === 0) return vazioVale;
  return abertos.every((e) => escopos.includes(e));
}

/** O acesso leva também os capítulos que vierem: `*` (com o planejamento) ou `caps` (B7, sem ele). */
export function temTodos(escopos: readonly string[]): boolean {
  return escopos.includes('*') || escopos.includes('caps');
}

/**
 * Os escopos do acesso escolhido na tela (B7), no convite e no membro. "Todos, também os que vierem" é `*` com o planejamento e
 * `caps` sem ele; dos `marcados` só entram os fechados, que o "todos" não traz. "Escolher capítulos" é a lista dos marcados.
 * O `*` fica em primeiro lugar porque todo Writer já o lê; o `caps` pede o de 24/12/2026 em diante.
 */
export function escoposDoAcesso(o: { todos: boolean; plan: boolean; marcados: ReadonlySet<string> }, caps: readonly CapituloDoEscopo[]): string[] {
  const tags = caps.filter((c) => c.tag && o.marcados.has(c.id) && (!o.todos || c.fechado)).map((c) => `cap:${c.tag}`);
  if (o.todos) return o.plan ? ['*', ...tags] : ['capa', 'caps', ...tags];
  return ['capa', ...(o.plan ? ['plan'] : []), ...tags];
}

/** Os ids dos capítulos que os escopos dizem pelo nome (para marcar as caixinhas de quem já é membro). */
export function capitulosMarcados(escopos: readonly string[], caps: readonly CapituloDoEscopo[]): Set<string> {
  return new Set(caps.filter((c) => c.tag && escopos.includes(`cap:${c.tag}`)).map((c) => c.id));
}

/**
 * A quem oferecer o capítulo que acabou de nascer: quem não é dono, tem uma lista (sem `*` nem `caps`) e tinha todos os
 * capítulos abertos de antes (os "de agora" do convite). `capsAntes` sem o capítulo novo.
 */
export function quemTinhaOsDeAgora(membros: readonly MembroDoEscopo[], capsAntes: readonly CapituloDoEscopo[]): MembroDoEscopo[] {
  return membros.filter((m) => m.papel !== 'dono' && temOsDeAgora(m.escopos, capsAntes, true));
}

/** Os escopos do membro com o capítulo novo (a lista de antes, mais `cap:<tag>`). */
export function comOCapitulo(escopos: readonly string[], tag: string): string[] {
  const novo = `cap:${tag}`;
  return escopos.includes(novo) ? [...escopos] : [...escopos, novo];
}
