// SPDX-License-Identifier: MPL-2.0

import { INSTALADOR_DO_MOTOR, LINKS, MOTOR_VERSAO, enderecoDoMotor, paginaDoApp } from '@ekfrase/interface';

type T = (chave: string, params?: Record<string, string | number>) => string;

/**
 * A página "O Ekfrase no computador" (`/computador`, X12-5): o instalador do Motor (Windows e Linux), o passo a passo do
 * aviso do SmartScreen (sem certificado de assinatura, DEC-P064) e o que muda para quem já usa o Writer no computador
 * (a mesma pasta e a mesma senha; o Writer de antes segue por um tempo, §11.8). O "No computador" de cada app que está no
 * Motor e o balcão do hall (`lugares.json`) trazem para cá. O link é fixo pela versão (`packages/interface/src/motor.ts`).
 */
export function NoComputador({ t }: { t: T }) {
  return (
    <main class="portal legal computador" data-teste="tela-computador">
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

      <section>
        <h2>{t('castelo.computador.apps.t')}</h2>
        <p>{t('castelo.computador.apps.p')}</p>
      </section>

      <section>
        <h2>{t('castelo.computador.writer.t')}</h2>
        <p>{t('castelo.computador.writer.p')}</p>
        <p>{t('castelo.computador.writer.conta')}</p>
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
