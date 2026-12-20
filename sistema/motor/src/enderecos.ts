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
 * Onde abrir a janela de um app que o castelo pediu (X12-3): um caminho dentro do próprio app (`/writer/app/ideias`, com
 * a busca e o `#`), ou `null`. O castelo só escolhe a tela: o host é sempre o do app, e o caminho tem de começar pela
 * `base` dele (nada de `//outro/`, nada de outro app). Sem caminho, a entrada do app.
 */
export function caminhoNoApp(id: string, caminho?: unknown): string | null {
  if (!ID_APP.test(id)) return null;
  const base = baseDoApp(id);
  if (caminho === undefined || caminho === null || caminho === '') return base;
  if (typeof caminho !== 'string' || caminho.length > 2048 || !caminho.startsWith('/') || caminho.startsWith('//')) return null;
  if (/[\u0000-\u001f\u007f\\]/.test(caminho)) return null;
  let u: URL;
  try {
    u = new URL(caminho, `${ESQUEMA}://${id}`);
  } catch {
    return null;
  }
  if (u.protocol !== `${ESQUEMA}:` || u.host !== id) return null;
  const p = u.pathname;
  if (p !== base && !p.startsWith(base) && `${p}/` !== base) return null;
  return p + u.search + u.hash;
}

/**
 * O caminho de um pedido `app://<id>/…` que não é arquivo do app: a rede (`/api/…`) ainda não existe no Motor (vem com o
 * Writer, na X12-5), e o pedido falha como falha uma rede desligada; todo app sabe trabalhar sem internet.
 */
export const ehDaRede = (caminho: string): boolean => caminho === '/api' || caminho.startsWith('/api/');
