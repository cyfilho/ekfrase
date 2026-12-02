// SPDX-License-Identifier: MPL-2.0

/**
 * OS PLUGINS INSTALADOS NESTE APARELHO (X5b, `docs/ARQUITETURA.md` §8.5 e §8.6), sem tela: o que a tela "Plugins" de
 * Minha conta mostra e o que o app liga no `Correio` ao abrir.
 *
 * `ekfrase.plugins` (localStorage) = `{ v: 1, plugins: [{ manifesto, concedidas }] }`: o manifesto de cada plugin e as
 * permissões que a pessoa concedeu. Ao ler, tudo é conferido de novo: o manifesto pelo `lerManifestoPlugin` (o que não
 * passa some da lista) e as concedidas só entre as que o manifesto pede. Os arquivos do plugin não moram aqui (vêm com a
 * tela de instalar, que guarda pelo `guardarPlugin`).
 */
import { lerManifestoPlugin, lerPermissao, type Correio, type ManifestoPlugin } from '@ekfrase/motor';

export const CHAVE_DOS_PLUGINS = 'ekfrase.plugins';

export interface PluginInstalado {
  readonly manifesto: ManifestoPlugin;
  /** As permissões concedidas (sempre entre as do manifesto), em ordem. */
  readonly concedidas: readonly string[];
}

const ouvintes = new Set<() => void>();

function armazem(): Storage | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null;
  }
}

function limpar(manifesto: ManifestoPlugin, concedidas: unknown): PluginInstalado {
  const lista = Array.isArray(concedidas) ? concedidas : [];
  const ficam = [...new Set(lista.filter((p): p is string => typeof p === 'string' && manifesto.permissoes.includes(p) && lerPermissao(p) !== null))].sort();
  return { manifesto, concedidas: ficam };
}

/** Os plugins instalados aqui, em ordem de nome. O que não confere é deixado de fora. */
export function pluginsInstalados(): PluginInstalado[] {
  let bruto: unknown;
  try {
    bruto = JSON.parse(armazem()?.getItem(CHAVE_DOS_PLUGINS) ?? 'null');
  } catch {
    return [];
  }
  const lista = bruto !== null && typeof bruto === 'object' && (bruto as { v?: unknown }).v === 1 ? (bruto as { plugins?: unknown }).plugins : null;
  if (!Array.isArray(lista)) return [];
  const vistos = new Set<string>();
  const saida: PluginInstalado[] = [];
  for (const item of lista) {
    if (item === null || typeof item !== 'object') continue;
    const lido = lerManifestoPlugin((item as { manifesto?: unknown }).manifesto);
    if (!lido.ok || vistos.has(lido.valor.id)) continue;
    vistos.add(lido.valor.id);
    saida.push(limpar(lido.valor, (item as { concedidas?: unknown }).concedidas));
  }
  return saida.sort((a, b) => a.manifesto.nome.localeCompare(b.manifesto.nome) || a.manifesto.id.localeCompare(b.manifesto.id));
}

function gravar(lista: readonly PluginInstalado[]): void {
  armazem()?.setItem(CHAVE_DOS_PLUGINS, JSON.stringify({ v: 1, plugins: lista.map((p) => ({ manifesto: p.manifesto, concedidas: p.concedidas })) }));
  for (const f of ouvintes) f();
}

/** Guarda um plugin (ou o troca, se já está): o manifesto e as permissões concedidas (as que ele não pede ficam fora). */
export function guardarPlugin(manifesto: ManifestoPlugin, concedidas: readonly string[]): PluginInstalado {
  const novo = limpar(manifesto, concedidas);
  gravar([...pluginsInstalados().filter((p) => p.manifesto.id !== manifesto.id), novo]);
  return novo;
}

/** Tira uma permissão de um plugin daqui e, se o app passa o `correio`, também dele (vale já). */
export function tirarPermissao(id: string, permissao: string, correio?: Correio): void {
  correio?.revogar(`plugin:${id}`, permissao);
  gravar(pluginsInstalados().map((p) => (p.manifesto.id === id ? { manifesto: p.manifesto, concedidas: p.concedidas.filter((c) => c !== permissao) } : p)));
}

/** Desinstala um plugin daqui e, se o app passa o `correio`, também dele. */
export function desinstalarPlugin(id: string, correio?: Correio): void {
  correio?.desinstalar(`plugin:${id}`);
  gravar(pluginsInstalados().filter((p) => p.manifesto.id !== id));
}

/** Liga no `correio` os plugins instalados aqui, com as permissões concedidas (o correio ainda tira a rede, se não deixa). */
export function ligarPluginsGuardados(correio: Correio): void {
  for (const p of pluginsInstalados()) correio.instalarPlugin(p.manifesto, p.concedidas);
}

/** Avisa quando a lista muda nesta aba (`guardarPlugin`, `tirarPermissao`, `desinstalarPlugin`) ou em outra. */
export function aoMudarPlugins(f: () => void): () => void {
  ouvintes.add(f);
  const deOutraAba = (e: StorageEvent) => {
    if (e.key === CHAVE_DOS_PLUGINS || e.key === null) f();
  };
  globalThis.addEventListener?.('storage', deOutraAba as EventListener);
  return () => {
    ouvintes.delete(f);
    globalThis.removeEventListener?.('storage', deOutraAba as EventListener);
  };
}
