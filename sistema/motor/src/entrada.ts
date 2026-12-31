// SPDX-License-Identifier: MPL-2.0

/**
 * A ENTRADA do Ekfrase Desktop (M3, 30/12/2026): decide o que este processo é, antes de qualquer outra coisa.
 *
 * Com `--ekfrase-trabalhador <tarefa>` (Windows, já com a permissão de administrador), o mesmo executável vira o processo que
 * grava o Writer OS (`gravador/src/elevar.ts`), e nada do Desktop liga: nem a trava de um Desktop só, que o faria fechar na
 * hora, nem os apps. Sem isso, é o Desktop de sempre (`main.ts`, montado em `dist/motor.cjs`).
 */
import { app } from 'electron';
import { mkdtempSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { rodarTrabalhador } from '../../writer-os/gravador/src/nucleo/trabalhador.ts';

const i = process.argv.indexOf('--ekfrase-trabalhador');
if (i >= 0) {
  app.disableHardwareAcceleration();
  // um administrador não mexe no perfil do Desktop aberto. A pasta que sobra, a próxima gravação limpa (`limparTemporarios`)
  app.setPath('userData', mkdtempSync(join(tmpdir(), 'ekfrase-gravador-perfil-')));
  rodarTrabalhador(process.argv[i + 1] ?? '').then(
    (c) => app.exit(c),
    () => app.exit(2),
  );
} else {
  createRequire(__filename)('./motor.cjs');
}
