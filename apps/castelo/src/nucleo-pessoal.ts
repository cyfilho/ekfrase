// SPDX-License-Identifier: MPL-2.0

/**
 * A ligação do documento `pessoal` do Castelo ao núcleo no navegador (X10):
 * - quando a conta está aberta e o cofre desbloqueado, abre o documento `pessoal` no IndexedDB da pessoa;
 * - se a ponte diz `grava` (ou este navegador já gravou antes), liga a `TransportePonte`; senão, guarda só no aparelho;
 * - se o documento ainda estiver vazio, semeia de forma leve com a semente da conta (o que este aparelho mudou com ela,
 *   `ekfrase.pessoal.semente.<conta>`), em segundo plano e só se a nuvem não tem o documento (RA-5/B1).
 */
import { chavesDaConta, contaGrava, lembrarQueGrava, ligarNucleoNoNavegador } from '@ekfrase/interface/nucleo-no-navegador.ts';
import { paraATroca, type AppDaTroca } from '@ekfrase/interface/troca-por-midia.ts';
import { gravarNaSemente, lerSemente, PessoalNoNucleo, type Guardado, type PreferenciasPessoais } from './pessoal.ts';

export type Onde = 'nuvem' | 'aparelho';

export interface PessoalLigado {
  readonly pessoal: PessoalNoNucleo;
  readonly onde: Onde;
  /** O mesmo documento, para a sincronia por uma mídia. */
  readonly troca: AppDaTroca;
}

const GRAVOU = 'ekfrase.castelo.grava.';

/** O `localStorage`, ou nada (sem armazenamento: a semente não se guarda). */
function guardado(): Guardado | null {
  try {
    return localStorage;
  } catch {
    return null;
  }
}

/**
 * Este aparelho mudou uma preferência com esta conta (RA-5/B1): fica na semente dela, para semear o `pessoal` se ele
 * ainda não existe em lugar nenhum. A casca chama junto do `atualizar`, também com o cofre trancado.
 */
export function lembrarNaSemente(conta: string, parcial: Partial<PreferenciasPessoais>): void {
  const g = guardado();
  if (g) gravarNaSemente(g, conta, parcial);
}

/** Liga o documento `pessoal` no núcleo; `null` se sem conta ou com as chaves trancadas. */
export async function ligarPessoalNoNavegador(idDaConta: string): Promise<PessoalLigado | null> {
  try {
    const abertas = await chavesDaConta();
    if (!abertas) return null;
    const { pessoa } = abertas.ap;
    const { grava } = await contaGrava(GRAVOU, pessoa);
    const nav = await ligarNucleoNoNavegador(abertas, { grava });
    const pessoal = await PessoalNoNucleo.abrir(nav.dependencias);
    nav.aoAprender(() => {
      void pessoal.porteiroMudou();
      void pessoal.sincronizarAgora().catch(() => undefined);
    });
    if (grava) lembrarQueGrava(GRAVOU, pessoa);

    // em segundo plano: espera a nuvem dizer que não tem o documento
    const g = guardado();
    if (g && pessoal.vazio()) void pessoal.semearSeNaoHaNaNuvem(lerSemente(g, idDaConta)).catch(() => false);
    return { pessoal, onde: grava ? 'nuvem' : 'aparelho', troca: paraATroca(pessoal, nav) };
  } catch {
    return null;
  }
}
