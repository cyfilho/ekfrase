// SPDX-License-Identifier: MPL-2.0

/**
 * O CANTINHO DO APARELHO (X8, `docs/writer/PLANO.md` §14.9): o que o Writer guarda só neste aparelho e nunca sincroniza,
 * fora do banco antigo (que sai 30 dias depois de passar ao núcleo): a meta de palavras do dia, a escrita de cada dia e
 * o que a passagem ao núcleo precisa lembrar. No navegador é o `localStorage` (X8-2); na casca, o banco da pasta (X8-3).
 */
import type { Armazem } from '../armazem.ts';
import type { EscritaDia } from '../modelo.ts';

export interface LocalDoAparelho {
  lerConfig(chave: string): Promise<unknown>;
  gravarConfig(chave: string, valor: unknown): Promise<void>;
  lerDia(data: string): Promise<EscritaDia | null>;
  /** Soma (ou tira) palavras num dia. */
  somarDia(data: string, palavras: number): Promise<void>;
  /** Os dias, do mais antigo ao mais novo. */
  dias(): Promise<EscritaDia[]>;
}

/** Na memória (os testes; e o último recurso, como o `ArmazemMemoria`). */
export class LocalNaMemoria implements LocalDoAparelho {
  readonly #config = new Map<string, unknown>();
  readonly #dias = new Map<string, number>();

  async lerConfig(chave: string): Promise<unknown> {
    const v = this.#config.get(chave);
    return v === undefined ? undefined : structuredClone(v);
  }

  async gravarConfig(chave: string, valor: unknown): Promise<void> {
    this.#config.set(chave, structuredClone(valor));
  }

  async lerDia(data: string): Promise<EscritaDia | null> {
    const p = this.#dias.get(data);
    return p === undefined ? null : { data, palavras: p };
  }

  async somarDia(data: string, palavras: number): Promise<void> {
    if (palavras === 0) return;
    const resto = (this.#dias.get(data) ?? 0) + palavras;
    this.#dias.set(data, resto);
  }

  async dias(): Promise<EscritaDia[]> {
    return [...this.#dias.entries()].map(([data, palavras]) => ({ data, palavras })).sort((a, b) => (a.data < b.data ? -1 : 1));
  }
}

/**
 * Leva a meta do dia e a escrita de cada dia do banco antigo para o cantinho (uma vez por aparelho: só se o cantinho ainda
 * não tem nada). Devolve se levou.
 */
export async function levarMetaEDias(de: Armazem, para: LocalDoAparelho): Promise<boolean> {
  if ((await para.lerConfig('levou-v1')) === true) return false;
  const meta = await de.lerConfig('meta_dia');
  if (typeof meta === 'number' && meta > 0 && (await para.lerConfig('meta_dia')) === undefined) await para.gravarConfig('meta_dia', meta);
  const ja = new Set((await para.dias()).map((d) => d.data));
  for (const d of await de.dias()) if (!ja.has(d.data)) await para.somarDia(d.data, d.palavras);
  await para.gravarConfig('levou-v1', true);
  return true;
}
