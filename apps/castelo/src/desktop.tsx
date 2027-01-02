// SPDX-License-Identifier: MPL-2.0

import { AvisoBeta, INSTALADOR_DO_MOTOR, LINKS, MOTOR_VERSAO, enderecoDoMotor, paginaDoApp, site } from '@ekfrase/interface';

type T = (chave: string, params?: Record<string, string | number>) => string;

/**
 * A página "Ekfrase Desktop" (`/desktop`, X12-5; o nome é do Alcy, 20/12/2026): o instalador do Motor (Windows e
 * Linux) e o passo a passo do aviso do SmartScreen (sem certificado de assinatura, DEC-P064). Nada sobre o Writer de antes
 * (a casca fora do Writer OS está abolida no site, D1). O "No computador" de cada app que está no Motor, o balcão do hall
 * (`lugares.json`), o destaque da página inicial e o do topo de `/apps` trazem para cá. O link é fixo pela versão (`packages/interface/src/motor.ts`).
 */
export function NoDesktop({ t }: { t: T }) {
  return (
    <main class="portal legal desktop" data-teste="tela-desktop">
      <h1>{t('castelo.computador.titulo')}</h1>
      <p class="lema">{t('castelo.computador.intro')}</p>
      <p class="ekf-linha">
        <a class="ekf-botao principal" href={enderecoDoMotor(INSTALADOR_DO_MOTOR.windows)} data-teste="baixar-windows">
          {t('castelo.computador.windows')}
        </a>
        <a class="ekf-botao" href={enderecoDoMotor(INSTALADOR_DO_MOTOR.linux)} data-teste="baixar-linux">
          {t('castelo.computador.linux')}
        </a>
      </p>
      <p>{t('castelo.computador.versao', { v: MOTOR_VERSAO })}</p>
      <AvisoBeta t={t} />

      <section>
        <h2>{t('castelo.computador.apps.t')}</h2>
        <p>{t('castelo.computador.apps.p')}</p>
      </section>

      <section>
        <h2>{t('castelo.computador.win.t')}</h2>
        <p>{t('castelo.computador.win.p')}</p>
        <ol>
          {[1, 2, 3].map((n) => (
            <li key={n}>{t(`castelo.computador.win.${n}`)}</li>
          ))}
        </ol>
        <h2>{t('castelo.computador.lin.t')}</h2>
        <p>{t('castelo.computador.lin.p')}</p>
      </section>

      <section>
        <p>
          <a href={paginaDoApp('writer', 'os')}>{t('castelo.computador.os')}</a>
        </p>
        <p>
          <a href={LINKS.codigo} rel="noopener">
            {t('castelo.computador.codigo')}
          </a>
        </p>
      </section>
    </main>
  );
}

/** O destaque para a página `/desktop`: no começo da página inicial e no topo de `/apps` (D1, pedido do Alcy, 20/12/2026). */
export function DestaqueDesktop({ t }: { t: T }) {
  return (
    <aside class="destaque-desktop" data-teste="destaque-desktop" aria-labelledby="destaque-desktop-t">
      <h2 id="destaque-desktop-t">{t('castelo.computador.destaque.t')}</h2>
      <p>{t('castelo.computador.destaque.p')}</p>
      <a class="botao principal" href={site.pagina('desktop')}>
        {t('castelo.computador.destaque.botao')}
      </a>
    </aside>
  );
}
