// SPDX-License-Identifier: MPL-2.0

/**
 * A VIGIA DA ABERTURA (X12-4; docs/ARQUITETURA.md §11.3 e §11.8), sem Electron: quando um app abre numa versão que acabou
 * de chegar por uma atualização (`pendente` no gerenciador), a vigia espera ele dizer que abriu (o preload avisa quando a
 * página desenhou alguma coisa). Se o tempo acabar antes, `aoVencer(id)`: o Motor volta à versão anterior.
 */
export class VigiaDaAbertura {
  readonly #espera: number;
  readonly #aoVencer: (id: string) => void;
  readonly #relogios = new Map<string, ReturnType<typeof setTimeout>>();

  /** `espera`: quantos milissegundos o app tem para dizer que abriu. */
  constructor(espera: number, aoVencer: (id: string) => void) {
    this.#espera = espera;
    this.#aoVencer = aoVencer;
  }

  /** Começa (ou recomeça) a esperar o app `id`. */
  vigiar(id: string): void {
    this.parar(id);
    this.#relogios.set(
      id,
      setTimeout(() => {
        this.#relogios.delete(id);
        this.#aoVencer(id);
      }, this.#espera),
    );
  }

  /** O app disse que abriu: `true` se a vigia esperava por ele (aí ele se confirma). */
  abriu(id: string): boolean {
    const r = this.#relogios.get(id);
    if (r === undefined) return false;
    clearTimeout(r);
    this.#relogios.delete(id);
    return true;
  }

  /** Para de esperar sem decidir nada (a janela fechou antes: a versão continua pendente e se testa na próxima vez). */
  parar(id: string): void {
    const r = this.#relogios.get(id);
    if (r !== undefined) clearTimeout(r);
    this.#relogios.delete(id);
  }

  vigiando(id: string): boolean {
    return this.#relogios.has(id);
  }
}
