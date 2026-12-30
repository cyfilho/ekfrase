// SPDX-License-Identifier: MPL-2.0

/**
 * `window.ekfraseMidia` (M1): o que o preload do Desktop e o do Writer OS põem na página para a sincronia por uma mídia. O contrato é a
 * `PonteDaMidia` do `packages/interface` (`troca-por-midia.ts`). Só tipos do outro lado: o preload não leva o `node:fs` junto.
 */
import type { CANAIS_DOS_TEXTOS } from './textos-na-midia.ts';

const C: typeof CANAIS_DOS_TEXTOS = {
  midias: 'textos-midia:midias',
  escolher: 'textos-midia:escolher',
  largar: 'textos-midia:largar',
  ler: 'textos-midia:ler',
  gravar: 'textos-midia:gravar',
  apagar: 'textos-midia:apagar',
  mudou: 'textos-midia:mudou',
};

export function montarPonteDosTextos(pedir: (canal: string, ...a: unknown[]) => Promise<unknown>, ouvir: (canal: string, f: (...a: unknown[]) => void) => void): object {
  const ouvintes = new Set<(m: unknown) => void>();
  ouvir(C.mudou, (m) => {
    for (const f of [...ouvintes]) f(m);
  });
  return Object.freeze({
    midias: (reler?: unknown) => pedir(C.midias, reler === true),
    escolher: (id: unknown) => pedir(C.escolher, String(id)),
    largar: (id: unknown) => pedir(C.largar, String(id)),
    ler: (id: unknown, nome: unknown) => pedir(C.ler, String(id), String(nome)),
    gravar: (id: unknown, nome: unknown, bytes: unknown) => pedir(C.gravar, String(id), String(nome), bytes),
    apagar: (id: unknown, nome: unknown) => pedir(C.apagar, String(id), String(nome)),
    aoMudar: (f: unknown): (() => void) => {
      if (typeof f !== 'function') return () => undefined;
      const g = (m: unknown) => void (f as (m: unknown) => void)(m);
      ouvintes.add(g);
      return () => void ouvintes.delete(g);
    },
  });
}
