// SPDX-License-Identifier: MPL-2.0

/**
 * O EKFRASE NO COMPUTADOR (o Motor, X12-5): os links do instalador e o "No computador" dos apps.
 *
 * O link é fixo pela versão do Motor (`sistema/motor/package.json`, o teste `tests/motor-site.test.ts` confere): o
 * site não pode perguntar à API do GitHub (a CSP diz `connect-src 'self'`), e o `releases/latest` do público aponta
 * para o Release mais novo de qualquer tipo (`writer-v`, `writer-os-v`, `motor-v`). Subiu a versão do Motor = sobe aqui.
 */
import { LINKS } from './config.ts';
import { site } from './enderecos.ts';

/** A versão do Motor que a página `/computador` oferece (a tag `motor-v<versão>` do público). */
export const MOTOR_VERSAO = '0.1.0';

/** Os arquivos do instalador no Release `motor-v<versão>` (os `artifactName` do `electron-builder.yml` do Motor). */
export const INSTALADOR_DO_MOTOR = { windows: 'Ekfrase-Setup.exe', linux: 'Ekfrase.AppImage' } as const;

/** O endereço de um arquivo do Release do Motor. */
export const enderecoDoMotor = (arquivo: string): string => `${LINKS.codigo}/releases/download/motor-v${MOTOR_VERSAO}/${arquivo}`;

/** A página de download (`ekfrase.com/computador`). */
export const PAGINA_DO_COMPUTADOR = site.pagina('computador');

/** Esta página está dentro do Motor (o app servido em `app://<id>/`)? Lá, o cartão "No computador" some. */
export const noMotor = (): boolean => typeof location !== 'undefined' && location.protocol === 'app:';

/** O `computador` do `EntradaApp` de um app que está no Motor: leva à `/computador`; dentro do Motor, some. */
export const computadorDoEkfrase = (): { aoEscolher: () => void } | null => (noMotor() ? null : { aoEscolher: () => location.assign(PAGINA_DO_COMPUTADOR) });

/** O endereço completo da página, para quem está fora do site (o Writer de antes, na casca, mostra e copia; não abre link). */
export const ENDERECO_DO_COMPUTADOR = `https://ekfrase.com${PAGINA_DO_COMPUTADOR}`;
