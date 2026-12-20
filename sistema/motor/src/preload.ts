// SPDX-License-Identifier: MPL-2.0

/**
 * O PRELOAD dos apps no Motor (X12-2 e X12-3). A página roda isolada (`contextIsolation`, `sandbox`).
 *
 * - Nos apps, nada: nenhuma ponte para o processo principal.
 * - No castelo (`app://castelo/`), a casa do Motor, só `window.ekfraseMotor`: a lista dos apps (os manifestos dos
 *   instalados e o que dá para instalar), abrir um app instalado, instalar um da pasta de pacotes e o aviso de que a lista
 *   mudou. O processo principal confere de novo quem pede (`doCastelo` no `main.ts`): esta conferência aqui só evita pôr
 *   a ponte onde ela não serve.
 */
import { contextBridge, ipcRenderer } from 'electron';
import { CANAIS, ehDoCastelo } from './castelo.ts';

if (ehDoCastelo(location.href)) {
  contextBridge.exposeInMainWorld(
    'ekfraseMotor',
    Object.freeze({
      apps: (): Promise<unknown> => ipcRenderer.invoke(CANAIS.apps),
      abrir: (id: unknown, caminho?: unknown): Promise<unknown> => ipcRenderer.invoke(CANAIS.abrir, String(id), typeof caminho === 'string' ? caminho : undefined),
      instalar: (id: unknown): Promise<unknown> => ipcRenderer.invoke(CANAIS.instalar, String(id)),
      aoMudar: (f: unknown): (() => void) => {
        if (typeof f !== 'function') return () => undefined;
        const ouvir = () => void (f as () => void)();
        ipcRenderer.on(CANAIS.mudou, ouvir);
        return () => void ipcRenderer.removeListener(CANAIS.mudou, ouvir);
      },
    }),
  );
}
