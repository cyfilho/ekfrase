// SPDX-License-Identifier: MPL-2.0

/**
 * A VIGIA DA ABERTURA (X12-4; docs/ARQUITETURA.md §11.3 e §11.8), sem Electron: quando um app abre numa versão que acabou
 * de chegar por uma atualização (`pendente` no gerenciador), a vigia espera ele dizer que abriu (o preload avisa quando a
 * página desenhou alguma coisa). Se o tempo acabar antes, `aoVencer(id, versao)`: o Motor volta à versão anterior.
 *
 * D5 (24/12/2026): a vigia vale para a VERSÃO que a página carregou, e só começa quando uma página é carregada de verdade
 * (`carregaPagina`). Antes, ela recomeçava a cada `did-start-loading`, que o Chromium dispara também no `pushState` e na
 * troca do `#`; a página não carregava de novo, o preload (que avisa uma vez por página) ficava calado, e em 10 s o Motor
 * derrubava uma versão boa que nem tinha sido aberta (o castelo 0.1.2 e o 0.1.3 no notebook do Alcy).
 */

/** O `did-start-navigation` é de uma página nova na janela (não um quadro de dentro, nem uma troca de tela sem carregar)? */
export const carregaPagina = (d: { readonly isMainFrame: boolean; readonly isSameDocument: boolean }): boolean => d.isMainFrame && !d.isSameDocument;

export interface OpcoesDaVigia {
  /** A página do app ainda está chegando (disco lento, antivírus)? Então a vigia espera mais, até `LIMITE` vezes. */
  carregando?: (id: string) => boolean;
  agora?: () => number;
}

/** Quantas esperas inteiras, no máximo, para uma página que ainda está carregando. */
const LIMITE = 6;

interface Vigiado {
  versao: string;
  relogio: ReturnType<typeof setTimeout>;
}

export class VigiaDaAbertura {
  readonly #espera: number;
  readonly #aoVencer: (id: string, versao: string) => void;
  readonly #o: OpcoesDaVigia;
  readonly #vigiados = new Map<string, Vigiado>();

  /** `espera`: quantos milissegundos o app tem para dizer que abriu. */
  constructor(espera: number, aoVencer: (id: string, versao: string) => void, o: OpcoesDaVigia = {}) {
    this.#espera = espera;
    this.#aoVencer = aoVencer;
    this.#o = o;
  }

  /** Começa (ou recomeça) a esperar o app `id`, na `versao` que a página está carregando. */
  vigiar(id: string, versao: string): void {
    this.parar(id);
    this.#esperar(id, versao, 1);
  }

  #esperar(id: string, versao: string, vez: number): void {
    const agora = this.#o.agora ?? Date.now;
    const comecou = agora();
    const relogio = setTimeout(() => {
      this.#vigiados.delete(id);
      // o computador dormiu no meio (o relógio andou muito mais que a espera): a página não teve o tempo dela
      const dormiu = agora() - comecou > this.#espera * 2;
      if (vez < LIMITE && (dormiu || this.#o.carregando?.(id))) return this.#esperar(id, versao, vez + 1);
      this.#aoVencer(id, versao);
    }, this.#espera);
    this.#vigiados.set(id, { versao, relogio });
  }

  /** O app disse que abriu: a versão que a vigia esperava (aí ela se confirma), ou `null` se não esperava por ele. */
  abriu(id: string): string | null {
    const v = this.#vigiados.get(id);
    this.parar(id);
    return v?.versao ?? null;
  }

  /** Para de esperar sem decidir nada (a janela fechou antes: a versão continua pendente e se testa na próxima vez). */
  parar(id: string): void {
    const v = this.#vigiados.get(id);
    if (v) clearTimeout(v.relogio);
    this.#vigiados.delete(id);
  }

  vigiando(id: string): boolean {
    return this.#vigiados.has(id);
  }
}
