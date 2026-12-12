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

/** Mantém apenas os cookies persistentes (com `expirationDate` finito e ainda válido), por nome e caminho. */
export function filtrarCookiesPersistentes(lista: readonly unknown[], agoraSeg = Date.now() / 1000): CookiePersistido[] {
  const saida: CookiePersistido[] = [];
  for (const item of lista) {
    const c = normalizarCookie(item, agoraSeg);
    if (c) saida.push(c);
  }
  // sempre na mesma ordem: a sessão devolve como quer, e o `cookiesParaGuardar` compara as listas
  const chave = (c: CookiePersistido) => `${c.name}\u0000${c.path}`;
  return saida.sort((a, b) => (chave(a) < chave(b) ? -1 : chave(a) > chave(b) ? 1 : 0));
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

/**
 * O pedaço da sessão do Electron que os cookies usam. Fica aqui, sem importar o Electron, para os testes (e o CI do
 * público, que não instala o Electron na raiz) poderem usar a `FilaDosCookies` (como o `destino.ts`).
 */
export interface SessaoDosCookies {
  cookies: {
    get(filtro: { url: string }): Promise<unknown[]>;
    set(c: { url: string; name: string; value: string; path: string; secure: boolean; httpOnly: boolean; sameSite?: SameSiteDoCookie; expirationDate: number }): Promise<void>;
  };
  clearStorageData(o: { storages: 'cookies'[] }): Promise<void>;
}

/**
 * As mexidas nos cookies da sessão da rede (limpar, restaurar, exportar) uma de cada vez, na ordem em que chegaram
 * (RA-3/B1). O `cookies.on('changed')` do Electron chega DEPOIS do `await` de `cookies.set` e de `clearStorageData`,
 * então nenhuma trava segura os avisos das mexidas da própria casca: eles passam, e quem salva lê a lista pela fila,
 * sem pegar o meio de um "limpar e restaurar" (`trocar`), e só grava se ela mudou (`cookiesParaGuardar`).
 */
export class FilaDosCookies {
  readonly #sessao: SessaoDosCookies;
  readonly #origem: () => string | null;
  #fila: Promise<unknown> = Promise.resolve();

  /** `origem`: a do servidor de agora (muda quando a pessoa troca de servidor). */
  constructor(sessao: SessaoDosCookies, origem: () => string | null) {
    this.#sessao = sessao;
    this.#origem = origem;
  }

  /** Começa só quando a mexida de antes acabou (deu certo ou não). */
  #naFila<T>(f: () => Promise<T>): Promise<T> {
    const vez = this.#fila.then(f, f);
    this.#fila = vez.catch(() => undefined);
    return vez;
  }

  /** Os cookies persistentes do servidor de agora, para o cofre; nunca lidos no meio de um `trocar`. */
  exportar(agoraSeg = Date.now() / 1000): Promise<CookiePersistido[]> {
    return this.#naFila(async () => {
      const origem = this.#origem();
      if (!origem) return [];
      return filtrarCookiesPersistentes(await this.#sessao.cookies.get({ url: origem }), agoraSeg);
    });
  }

  /** Põe na sessão os cookies guardados no cofre para o servidor de agora; devolve quantos voltaram. */
  restaurar(json: string | null, agoraSeg = Date.now() / 1000): Promise<number> {
    return this.#naFila(() => this.#por(json, agoraSeg));
  }

  /** Limpa todos os cookies da sessão (ao trancar). */
  limpar(): Promise<void> {
    return this.#naFila(() => this.#sessao.clearStorageData({ storages: ['cookies'] }));
  }

  /** Limpa e restaura numa vez só da fila (ao abrir o cofre e ao trocar de servidor); a limpeza que falha não impede. */
  trocar(json: string | null, agoraSeg = Date.now() / 1000): Promise<number> {
    return this.#naFila(async () => {
      await this.#sessao.clearStorageData({ storages: ['cookies'] }).catch(() => undefined);
      return this.#por(json, agoraSeg);
    });
  }

  async #por(json: string | null, agoraSeg: number): Promise<number> {
    const origem = this.#origem();
    if (!origem) return 0;
    let restaurados = 0;
    for (const c of cookiesParaOrigem(json, origem, agoraSeg)) {
      try {
        await this.#sessao.cookies.set({
          url: origem,
          name: c.name,
          value: c.value,
          path: c.path,
          secure: c.secure,
          httpOnly: c.httpOnly,
          ...(c.sameSite ? { sameSite: c.sameSite } : {}),
          expirationDate: c.expirationDate,
        });
        restaurados++;
      } catch {
        // um cookie inválido não impede os demais
      }
    }
    return restaurados;
  }
}

/**
 * O que gravar no cofre depois de um aviso de cookie, ou `null` se nada mudou (RA-3/B1): os avisos das mexidas da
 * própria casca (limpar e restaurar) também chegam, e regravar o que acabou de voltar do cofre é só trabalho à toa.
 */
export function cookiesParaGuardar(jsonAtual: string | null, origem: string, lista: readonly unknown[], agoraSeg = Date.now() / 1000): string | null {
  const novo = mesclarCookiesDoCofre(jsonAtual, origem, lista, agoraSeg);
  return novo === JSON.stringify(lerMapa(jsonAtual, agoraSeg)) ? null : novo;
}
