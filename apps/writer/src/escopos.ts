// SPDX-License-Identifier: MPL-2.0

/**
 * O que um acesso por capítulos quer dizer para a tela (RA-4/M2, sem mudar o protocolo): só o `*` leva também os capítulos
 * que nascerem depois; uma lista de capítulos é "os de agora", e o capítulo novo o dono libera (a árvore pergunta ao criar).
 * Sem Preact: os testes (`writer-x9`) importam daqui.
 */
import type { PapelDeConvite } from '@ekfrase/writer-nucleo/nucleo';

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

/** Uma lista (sem `*`) que tem todos os capítulos abertos de agora; `vazioVale`: sem capítulo aberto, vale. */
export function temOsDeAgora(escopos: readonly string[] | null, caps: readonly CapituloDoEscopo[], vazioVale = false): boolean {
  if (!escopos || escopos.includes('*')) return false;
  const abertos = escoposAbertos(caps);
  if (abertos.length === 0) return vazioVale;
  return abertos.every((e) => escopos.includes(e));
}

/** Papéis que, sem o `*`, perdem o que fazem na história inteira (o editor, a ficha e os capítulos novos; o escritor, os novos). */
export function perdeSemTudo(papel: string): papel is 'editor' | 'escritor' {
  return papel === 'editor' || papel === 'escritor';
}

/**
 * O convite com "todos os capítulos" só sai com `*` para o editor e o escritor com o planejamento (DEC-P089 #4); nos outros
 * casos sai a lista dos capítulos de agora (é o que o `convidar` do `Compartilhar` monta).
 */
export function conviteComTudo(papel: PapelDeConvite, modo: 'todos' | 'escolhidos', incluirPlan: boolean): boolean {
  return modo === 'todos' && perdeSemTudo(papel) && incluirPlan;
}

/**
 * A quem oferecer o capítulo que acabou de nascer: quem não é dono, tem uma lista (sem `*`) e tinha todos os capítulos abertos
 * de antes (os "de agora" do convite). `capsAntes` sem o capítulo novo.
 */
export function quemTinhaOsDeAgora(membros: readonly MembroDoEscopo[], capsAntes: readonly CapituloDoEscopo[]): MembroDoEscopo[] {
  return membros.filter((m) => m.papel !== 'dono' && temOsDeAgora(m.escopos, capsAntes, true));
}

/** Os escopos do membro com o capítulo novo (a lista de antes, mais `cap:<tag>`). */
export function comOCapitulo(escopos: readonly string[], tag: string): string[] {
  const novo = `cap:${tag}`;
  return escopos.includes(novo) ? [...escopos] : [...escopos, novo];
}
