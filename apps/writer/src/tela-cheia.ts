// SPDX-License-Identifier: MPL-2.0

import { useEffect, useState } from 'preact/hooks';
import { noOS } from './computador/casca.ts';

/**
 * A TELA CHEIA do Writer, no site e no computador (no Writer OS a tela já é só dele). Vale para o app inteiro: trocar de
 * cena ou voltar à estante não sai dela.
 *
 * O Esc continua sendo do Writer (mostra o topo da folha, fecha uma janela) onde o navegador deixa a página ficar com a
 * tecla; aí se sai pelo botão, por F11 ou segurando o Esc. Nos outros, o Esc sai da tela cheia, como em qualquer site.
 */
type TecladoQuePrende = { lock?: (teclas: string[]) => Promise<void> };

/** O iPhone não deixa uma página pôr a tela cheia: lá o botão não aparece. */
export const podeTelaCheia = (): boolean => !noOS && document.fullscreenEnabled === true;

export async function alternarTelaCheia(): Promise<void> {
  try {
    if (document.fullscreenElement) {
      await document.exitFullscreen();
      return;
    }
    await document.documentElement.requestFullscreen({ navigationUI: 'hide' });
    await (navigator as Navigator & { keyboard?: TecladoQuePrende }).keyboard?.lock?.(['Escape']);
  } catch {
    // o navegador recusou (sem um clique, ou por ajuste da pessoa): a tela fica como estava
  }
}

export function useTelaCheia(): boolean {
  const [cheia, setCheia] = useState(() => document.fullscreenElement !== null);
  useEffect(() => {
    const ver = () => setCheia(document.fullscreenElement !== null);
    ver();
    document.addEventListener('fullscreenchange', ver);
    return () => document.removeEventListener('fullscreenchange', ver);
  }, []);
  return cheia;
}
