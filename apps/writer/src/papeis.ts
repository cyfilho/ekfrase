// SPDX-License-Identifier: MPL-2.0

/**
 * O que cada papel faz nas telas (B7, `docs/writer/PLANO.md` §15.13.7), num lugar só. A regra de verdade é a do núcleo e a da
 * ponte: aqui só se decide o que a tela mostra. Sem lista (`null`: sem conta, ou a história nunca foi compartilhada), é tudo da
 * pessoa. Sem Preact: os testes (`writer-telas-b7`) importam daqui.
 */
import type { MembrosDaHistoria, PapelDeConvite } from '@ekfrase/writer-nucleo/nucleo';

type Membros = Pick<MembrosDaHistoria, 'papel' | 'cuido' | 'fora' | 'compartilhada' | 'escopos'>;

/** Cuida da história: a ficha, os capítulos, os membros e os comentários dos outros (o autor e o administrador). */
export function cuida(m: Membros | null | undefined): boolean {
  return !m || (!m.fora && m.cuido);
}

/** Escreve o texto das cenas (o autor, o administrador e o coautor). */
export function escreveTexto(m: Membros | null | undefined): boolean {
  return cuida(m) || (!m!.fora && m!.papel === 'escritor');
}

/** Comenta e participa da conversa, que só existem numa história compartilhada (todos, menos o leitor). */
export function comenta(m: Membros | null | undefined): boolean {
  return Boolean(m?.compartilhada) && (escreveTexto(m) || (!m!.fora && m!.papel === 'comentador'));
}

/** Vê os personagens, as ideias e as cenas soltas. */
export function vePlanejamento(m: Membros | null | undefined): boolean {
  if (cuida(m)) return true;
  return !m!.fora && (!m!.compartilhada || Boolean(m!.escopos?.includes('*') || m!.escopos?.includes('plan')));
}

/** Os papéis que esta pessoa pode dar: só o autor faz administradores. */
export function papeisQuePodeDar(souDono: boolean): readonly PapelDeConvite[] {
  return souDono ? ['leitor', 'comentador', 'escritor', 'admin'] : ['leitor', 'comentador', 'escritor'];
}

/**
 * Entre comentadores e leitores, um não vê o nome do outro (DEC-P097), e a lista de membros nem o traz. Na presença, quem chega
 * sem nome e não está na lista que esta pessoa vê é um deles.
 */
export function semNomeNaPresenca(pessoa: string, m: Pick<MembrosDaHistoria, 'papel' | 'membros'> | null | undefined): boolean {
  if (m?.papel !== 'comentador' && m?.papel !== 'leitor') return false;
  return !m.membros.some((x) => x.endereco === pessoa);
}
