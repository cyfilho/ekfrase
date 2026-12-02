// SPDX-License-Identifier: MPL-2.0

/**
 * Os plugins que um mundo pede (X6; `docs/ARQUITETURA.md` §8.6): o `PluginRef {version, source}` que já mora no
 * documento passa a apontar para o CATÁLOGO assinado da Ekfrase (`source: "catalogo"`; o plugin é `id@versão` lá, o
 * `ItemDoCatalogo` do `@ekfrase/motor`). Nada roda aqui: o mundo só diz do que precisa, e o app compara com o que está
 * instalado no aparelho ("este mundo pede o plugin X 1.2"). A chave de compatibilidade (`syncKey`) continua a mesma.
 * Outra `source` (um endereço, um autor) é um plugin de fora do catálogo: o app diz "não conferido pela Ekfrase".
 */
import type { DocSnapshot, PluginRef } from './schema';

/** A `source` de um plugin do catálogo da Ekfrase. */
export const CATALOG_SOURCE = 'catalogo';

/** O `PluginRef` de um plugin do catálogo, na versão dada (para o comando `plugin.require`). */
export function catalogPlugin(version: string): PluginRef {
  return { version, source: CATALOG_SOURCE };
}

export interface PluginNeed {
  readonly id: string;
  readonly version: string;
  /** `id@versão`: como o catálogo e o aparelho o chamam. */
  readonly key: string;
  /** Vem do catálogo assinado da Ekfrase (senão, de fora: não conferido). */
  readonly fromCatalog: boolean;
  readonly source: string;
}

/** Os plugins que o mundo pede, em ordem de id. */
export function pluginNeeds(snapshot: Pick<DocSnapshot, 'plugins'>): PluginNeed[] {
  return Object.entries(snapshot.plugins)
    .map(([id, p]) => ({ id, version: p.version, key: `${id}@${p.version}`, fromCatalog: p.source === CATALOG_SOURCE, source: p.source }))
    .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}

/** Os que faltam no aparelho (`installed` = os `id@versão` instalados). */
export function missingPlugins(snapshot: Pick<DocSnapshot, 'plugins'>, installed: ReadonlySet<string>): PluginNeed[] {
  return pluginNeeds(snapshot).filter((p) => !installed.has(p.key));
}
