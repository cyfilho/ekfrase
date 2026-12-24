// SPDX-License-Identifier: MPL-2.0

/**
 * O ANDAMENTO de instalar, atualizar e desinstalar um app (D5), sem Electron: o que a barra da tela dos apps mostra. Um só
 * número, de 0 a 100, que nunca anda para trás: baixar (pelos bytes do pacote) vai de 0 a 90, conferir o lacre fica no meio
 * e gravar os arquivos vai até 100; da pasta de pacotes não há o que baixar, e a barra começa em conferir. Só avisa quando a
 * fase ou o número mudam (um pacote de 24 MB chega em centenas de pedaços).
 */

export type FaseDoAndamento = 'baixando' | 'conferindo' | 'instalando' | 'tirando' | 'fim' | 'erro';

export interface Andamento {
  readonly id: string;
  readonly fase: FaseDoAndamento;
  /** de 0 a 100 */
  readonly pct: number;
  /** os bytes do pacote que já chegaram e o tamanho dele (só ao baixar; senão, 0) */
  readonly feito: number;
  readonly total: number;
}

const BAIXAR = 90;
const CONFERIR = 92;

const fracao = (feito: number, total: number): number => (total > 0 ? Math.min(1, Math.max(0, feito / total)) : 0);

/** Um pedido (um app): as fases na ordem, avisando a quem ouve. Depois do `fim` ou do `erro`, não avisa mais nada. */
export class AndamentoDoApp {
  readonly #id: string;
  readonly #avisar: (a: Andamento) => void;
  #ultimo: Andamento | null = null;

  constructor(id: string, avisar: (a: Andamento) => void) {
    this.#id = id;
    this.#avisar = avisar;
  }

  #mudar(fase: FaseDoAndamento, pct: number, feito = 0, total = 0): void {
    const u = this.#ultimo;
    if (u?.fase === 'fim' || u?.fase === 'erro') return;
    const p = Math.max(u?.pct ?? 0, Math.min(100, Math.floor(pct)));
    if (u && u.fase === fase && u.pct === p) return;
    this.#ultimo = { id: this.#id, fase, pct: p, feito, total };
    this.#avisar(this.#ultimo);
  }

  baixando(feito: number, total: number): void {
    this.#mudar('baixando', fracao(feito, total) * BAIXAR, feito, total);
  }

  conferindo(): void {
    this.#mudar('conferindo', this.#ultimo?.fase === 'baixando' ? BAIXAR : 0);
  }

  /** `feito` de `total` arquivos gravados. */
  instalando(feito: number, total: number): void {
    const de = this.#ultimo && this.#ultimo.pct >= BAIXAR ? CONFERIR : 20;
    // o 100 é do `fim`: o registro ainda vai ser gravado
    this.#mudar('instalando', Math.min(99, de + fracao(feito, total) * (100 - de)));
  }

  /** `feito` de `total` arquivos apagados. */
  tirando(feito: number, total: number): void {
    this.#mudar('tirando', Math.min(99, fracao(feito, total) * 100));
  }

  fim(ok: boolean): void {
    this.#mudar(ok ? 'fim' : 'erro', ok ? 100 : 0);
  }
}
