// SPDX-License-Identifier: MPL-2.0

/**
 * Persistência dos cookies da sessão da rede no `cofre.db` da pasta (FB-0056, FB-0059).
 *
 * Só cookies persistentes (com `expirationDate` finito no futuro, ex.: `ekfrase_lembrar`) vão ao cofre —
 * cookies de sessão (`ekfrase` do PHP sem `expirationDate`) e cookies vencidos ficam de fora.
 * Tudo fica cifrado por origem do servidor dentro de `cofre.segredo('cookies')`, separado por pasta.
 */

export type SameSiteDoCookie = 'unspecified' | 'no_restriction' | 'lax' | 'strict';

export interface CookiePersistido {
  readonly name: string;
  readonly value: string;
  readonly path: string;
  readonly secure: boolean;
  readonly httpOnly: boolean;
  readonly sameSite?: SameSiteDoCookie;
  readonly expirationDate: number;
}

const SAME_SITE_VALIDOS = new Set<SameSiteDoCookie>(['unspecified', 'no_restriction', 'lax', 'strict']);

function normalizarCookie(c: unknown, agoraSeg: number): CookiePersistido | null {
  if (!c || typeof c !== 'object') return null;
  const x = c as Record<string, unknown>;
  if (typeof x['name'] !== 'string' || !x['name'] || typeof x['value'] !== 'string') return null;
  if (typeof x['expirationDate'] !== 'number' || !Number.isFinite(x['expirationDate']) || x['expirationDate'] <= agoraSeg) return null;
  const sameSite = typeof x['sameSite'] === 'string' && SAME_SITE_VALIDOS.has(x['sameSite'] as SameSiteDoCookie) ? (x['sameSite'] as SameSiteDoCookie) : undefined;
  return {
    name: x['name'],
    value: x['value'],
    path: typeof x['path'] === 'string' && x['path'] ? x['path'] : '/',
    secure: x['secure'] === true,
    httpOnly: x['httpOnly'] === true,
    ...(sameSite ? { sameSite } : {}),
    expirationDate: x['expirationDate'],
  };
}

/** Mantém apenas os cookies persistentes (com `expirationDate` finito e ainda válido). */
export function filtrarCookiesPersistentes(lista: readonly unknown[], agoraSeg = Date.now() / 1000): CookiePersistido[] {
  const saida: CookiePersistido[] = [];
  for (const item of lista) {
    const c = normalizarCookie(item, agoraSeg);
    if (c) saida.push(c);
  }
  return saida;
}

function lerMapa(jsonAtual: string | null, agoraSeg: number): Record<string, CookiePersistido[]> {
  if (!jsonAtual) return {};
  try {
    const bruto = JSON.parse(jsonAtual) as unknown;
    if (!bruto || typeof bruto !== 'object' || Array.isArray(bruto)) return {};
    const saida: Record<string, CookiePersistido[]> = {};
    for (const [origem, lista] of Object.entries(bruto as Record<string, unknown>)) {
      if (!origem || !Array.isArray(lista)) continue;
      const validos = filtrarCookiesPersistentes(lista, agoraSeg);
      if (validos.length) saida[origem] = validos;
    }
    return saida;
  } catch {
    return {};
  }
}

/** Lê do JSON guardado no cofre apenas os cookies persistentes da `origem` ainda não vencidos. */
export function cookiesParaOrigem(jsonAtual: string | null, origem: string, agoraSeg = Date.now() / 1000): CookiePersistido[] {
  return lerMapa(jsonAtual, agoraSeg)[origem] ?? [];
}

/** Atualiza os cookies de `origem` dentro do mapa JSON do cofre e descarta entradas vencidas. */
export function mesclarCookiesDoCofre(jsonAtual: string | null, origem: string, lista: readonly unknown[], agoraSeg = Date.now() / 1000): string {
  const mapa = lerMapa(jsonAtual, agoraSeg);
  const validos = filtrarCookiesPersistentes(lista, agoraSeg);
  if (validos.length) mapa[origem] = validos;
  else delete mapa[origem];
  return JSON.stringify(mapa);
}
