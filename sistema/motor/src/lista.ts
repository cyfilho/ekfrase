// SPDX-License-Identifier: MPL-2.0

/**
 * A TELA DOS APPS do Ekfrase Desktop (D2b, 20/12/2026), sem Electron: junta os apps instalados, o que a pasta de pacotes
 * oferece (a que veio com o instalador, só o castelo desde a D2b) e o que o Release `motor-v*` oferece (a última busca das
 * `AtualizacoesDoMotor`) numa lista só, do jeito que o castelo mostra: cada app com a versão, o tamanho e o que dá para
 * fazer (Instalar, Abrir, Atualizar, Desinstalar). O castelo vem primeiro e nunca se desinstala.
 */
import { CASA, type AppNaLista } from './castelo.ts';
import { origemDaInstalacao, type EstadoDasAtualizacoes } from './atualizacoes.ts';
import type { AppOferecido } from './gerenciador.ts';

export interface InstaladoNaLista {
  readonly id: string;
  readonly versao: string;
  /** quanto ocupa no disco, em bytes (`null`: não deu para medir) */
  readonly tamanho: number | null;
}

export function montarLista(instalados: readonly InstaladoNaLista[], daPasta: readonly AppOferecido[], release: Pick<EstadoDasAtualizacoes, 'disponiveis' | 'novos'>): AppNaLista[] {
  const lista = new Map<string, AppNaLista>();
  for (const a of instalados) {
    const nova = release.disponiveis.find((d) => d.id === a.id)?.para ?? null;
    lista.set(a.id, { id: a.id, versao: a.versao, tamanho: a.tamanho, oferta: nova, casa: a.id === CASA });
  }
  const ids = new Set([...daPasta.filter((a) => a.naPasta).map((a) => a.id), ...release.novos.map((a) => a.id)]);
  for (const id of ids) {
    if (lista.has(id)) continue;
    const p = daPasta.find((a) => a.id === id && a.naPasta);
    const r = release.novos.find((a) => a.id === id);
    const de = origemDaInstalacao(p?.versao ?? null, r?.versao ?? null);
    const item = de === 'pasta' ? p : r;
    if (!item) continue;
    lista.set(id, { id, versao: null, tamanho: item.tamanho, oferta: item.versao, casa: id === CASA });
  }
  // o castelo primeiro; depois os instalados; depois os que dá para instalar; cada grupo pelo id
  const ordem = (a: AppNaLista) => (a.casa ? 0 : a.versao !== null ? 1 : 2);
  return [...lista.values()].sort((a, b) => ordem(a) - ordem(b) || a.id.localeCompare(b.id));
}
