// SPDX-License-Identifier: MPL-2.0

/**
 * O Maker no núcleo, no navegador (X6): as `Dependencias` do `nucleo.ts` são as comuns a todo app
 * (`@ekfrase/interface/nucleo-no-navegador.ts`), mais as rotas da lista de membros e a lista guardada no `localStorage`.
 *
 * **Quando liga:** com a conta com chaves aberta aqui, o IndexedDB e a geração 1; e só quando a ponte diz que esta conta
 * grava documentos (`docs/espacos` → `grava`: o interruptor do site) ou quando este navegador já passou ao núcleo antes
 * (`ekfrase.maker.nucleo.<pessoa>`). Senão, `null`: o Maker segue com o caminho de antes (a nuvem `documentos/*`).
 */
import { chavesDaConta, contaGrava, guardaDoNavegador, lembrarQueGrava, ligarNucleoNoNavegador, membrosPelaPonte } from '@ekfrase/interface/nucleo-no-navegador.ts';
import { entrouPorMidia } from '@ekfrase/interface/por-midia.ts';
import { paraATroca, type AppDaTroca } from '@ekfrase/interface/troca-por-midia.ts';
import { MakerNoNucleo } from './nucleo';

const PASSOU = 'ekfrase.maker.nucleo.';
const { ler, gravar } = guardaDoNavegador;

export interface NucleoNoNavegador {
  readonly nucleo: MakerNoNucleo;
  /** O Maker inteiro, para a sincronia por uma mídia. */
  readonly troca: AppDaTroca;
  /** Os nomes dos aparelhos da conta (endereço → nome), para a "Rede e aparelhos". */
  readonly nomes: Readonly<Record<string, string>>;
  /** Este navegador já tinha passado ao núcleo antes (a migração daqui já correu). */
  readonly jaPassou: boolean;
}

/** Liga o Maker no núcleo, ou `null` (o caminho de antes). Nunca lança. */
export async function ligarNoNavegador(): Promise<NucleoNoNavegador | null> {
  try {
    const abertas = await chavesDaConta();
    if (!abertas?.publicas) return null;
    const { ap, publicas } = abertas;
    const { grava, antes: jaPassou } = await contaGrava(PASSOU, ap.pessoa);
    // quem entrou por uma mídia não tem a nuvem de antes para onde cair: o mundo fica no núcleo, neste aparelho
    if (!grava && !entrouPorMidia()) return null;
    const nav = await ligarNucleoNoNavegador(abertas, { grava });
    const nucleo = await MakerNoNucleo.ligar({
      ...nav.dependencias,
      publicas,
      certificado: ap.certificado,
      membros: membrosPelaPonte,
      // a lista de membros de cada mundo, para abrir sem internet
      guardado: guardaDoNavegador,
    });
    if (grava) lembrarQueGrava(PASSOU, ap.pessoa);
    nav.aoAprender(() => {
      void nucleo.porteiroMudou();
      void nucleo.trocarDeNovo().catch(() => undefined);
    });
    return { nucleo, troca: paraATroca(nucleo, nav), nomes: nav.nomes, jaPassou };
  } catch {
    return null;
  }
}

/** O mundo que este navegador abriu por último (da pessoa). */
export function ultimoMundo(pessoa: string): string | null {
  return ler(`ekfrase.maker.ultimo.${pessoa}`);
}

export function lembrarUltimoMundo(pessoa: string, id: string): void {
  gravar(`ekfrase.maker.ultimo.${pessoa}`, id);
}

/** O rascunho deste navegador já migrou para o núcleo? */
export function rascunhoMigrado(pessoa: string): boolean {
  return ler(`ekfrase.maker.rascunho-migrado.${pessoa}`) !== null;
}

export function marcarRascunhoMigrado(pessoa: string): void {
  gravar(`ekfrase.maker.rascunho-migrado.${pessoa}`, String(Date.now()));
}
