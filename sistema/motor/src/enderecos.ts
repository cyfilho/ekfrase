// SPDX-License-Identifier: MPL-2.0

/**
 * Os endereços e as sessões dos apps no Motor desktop (X12-2), sem Electron, para os testes rodarem no Vitest.
 *
 * Cada app instalado mora em `app://<id>/`, com o caminho igual ao do site: o app foi montado com `base: '/<id>/'`
 * (`ekfrase.com/<id>/`), então abre em `app://<id>/<id>/`; o castelo, montado com `base: '/'`, abre em `app://castelo/`.
 * Cada app tem a sua sessão (`persist:app-<id>`): o que um guarda (localStorage, IndexedDB, cookies) o outro não lê.
 */
import { ID_APP } from '@ekfrase/motor';

export const ESQUEMA = 'app';

/** A `base` com que o app foi montado (a mesma do `vite.config.ts` dele): o castelo na raiz, os outros em `/<id>/`. */
export function baseDoApp(id: string): string {
  return id === 'castelo' ? '/' : `/${id}/`;
}

/** A sessão do app (uma por app, guardada no disco). `null` = não é um id de app. */
export function particaoDoApp(id: string): string | null {
  return ID_APP.test(id) ? `persist:app-${id}` : null;
}

/**
 * O que a página do app `id` pode pedir: só os arquivos do próprio app (`app://<id>/…`), `data:` e `blob:`. Nada da
 * internet, nada de `file:`, nada de outro app. `devtools:` só quando o DevTools está ligado (fora do instalador).
 */
export function pedidoDaPagina(url: string, id: string, devTools = false): boolean {
  if (url.startsWith('data:') || url.startsWith('blob:')) return true;
  if (devTools && url.startsWith('devtools:')) return true;
  try {
    const u = new URL(url);
    return u.protocol === `${ESQUEMA}:` && u.host === id;
  } catch {
    return false;
  }
}

/**
 * O caminho de um pedido `app://<id>/…` que não é arquivo do app: a rede (`/api/…`) ainda não existe no Motor (vem com o
 * Writer, na X12-5), e o pedido falha como falha uma rede desligada; todo app sabe trabalhar sem internet.
 */
export const ehDaRede = (caminho: string): boolean => caminho === '/api' || caminho.startsWith('/api/');
