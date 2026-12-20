// SPDX-License-Identifier: MPL-2.0

/**
 * O PRELOAD dos apps no Motor (X12-2, X12-3 e X12-4). A página roda isolada (`contextIsolation`, `sandbox`).
 *
 * - Em todo app, um aviso só, sem nada para a página: quando ela desenha alguma coisa (o `#app` com conteúdo, ou outro
 *   elemento visível no `body`), o preload diz ao processo principal que abriu (`motor:abriu`). É por ele que a vigia
 *   confirma uma versão nova; a que não desenha volta à anterior (X12-4).
 * - No castelo (`app://castelo/`), a casa do Motor, também `window.ekfraseMotor`: a lista dos apps, abrir um app
 *   instalado, instalar um da pasta de pacotes, as atualizações (o estado, procurar, atualizar um app, o modo) e o aviso
 *   de que algo mudou. O processo principal confere de novo quem pede (`doCastelo` no `main.ts`): esta conferência aqui só
 *   evita pôr a ponte onde ela não serve.
 */
import { contextBridge, ipcRenderer } from 'electron';
import { CANAIS, ehDoCastelo } from './castelo.ts';

const NAO_CONTA = new Set(['SCRIPT', 'NOSCRIPT', 'TEMPLATE', 'STYLE', 'LINK', 'META']);
/** A página já desenhou alguma coisa? */
function desenhou(): boolean {
  const b = document.body;
  return !!b && [...b.children].some((e) => !NAO_CONTA.has(e.tagName) && (e.id !== 'app' || e.childElementCount > 0));
}
addEventListener(
  'DOMContentLoaded',
  () => {
    const avisar = () => ipcRenderer.send(CANAIS.abriu);
    if (desenhou()) return avisar();
    const obs = new MutationObserver(() => {
      if (!desenhou()) return;
      obs.disconnect();
      avisar();
    });
    obs.observe(document.documentElement, { childList: true, subtree: true });
  },
  { once: true },
);

if (ehDoCastelo(location.href)) {
  contextBridge.exposeInMainWorld(
    'ekfraseMotor',
    Object.freeze({
      apps: (): Promise<unknown> => ipcRenderer.invoke(CANAIS.apps),
      abrir: (id: unknown, caminho?: unknown): Promise<unknown> => ipcRenderer.invoke(CANAIS.abrir, String(id), typeof caminho === 'string' ? caminho : undefined),
      instalar: (id: unknown): Promise<unknown> => ipcRenderer.invoke(CANAIS.instalar, String(id)),
      atualizacoes: (): Promise<unknown> => ipcRenderer.invoke(CANAIS.atualizacoes),
      procurar: (): Promise<unknown> => ipcRenderer.invoke(CANAIS.procurar),
      atualizar: (id: unknown): Promise<unknown> => ipcRenderer.invoke(CANAIS.atualizar, String(id)),
      usarModo: (m: unknown): Promise<unknown> => ipcRenderer.invoke(CANAIS.modo, String(m)),
      aoMudar: (f: unknown): (() => void) => {
        if (typeof f !== 'function') return () => undefined;
        const ouvir = () => void (f as () => void)();
        ipcRenderer.on(CANAIS.mudou, ouvir);
        return () => void ipcRenderer.removeListener(CANAIS.mudou, ouvir);
      },
    }),
  );
}
