// SPDX-License-Identifier: MPL-2.0

import type { T } from './tipos.ts';

/**
 * A fase beta (RN-1, 02/01/2027; DEC-P111): o selo ao lado da marca Ekfrase (no topo e no rodapé comuns) e a frase que
 * diz o que isso significa para quem usa (em `/desktop`, no `/sobre` e no "Sobre" do menu do Desktop).
 */
export function SeloBeta({ t }: { t: T }) {
  return (
    <small class="ekf-beta" title={t('nucleo.beta.titulo')} data-teste="selo-beta">
      {t('nucleo.beta.selo')}
    </small>
  );
}

export function AvisoBeta({ t }: { t: T }) {
  return (
    <aside class="ekf-aviso-beta" data-teste="aviso-beta">
      <strong>{t('nucleo.beta.titulo')}</strong>
      <p>{t('nucleo.beta.texto')}</p>
    </aside>
  );
}
