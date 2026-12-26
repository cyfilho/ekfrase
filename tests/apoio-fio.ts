// SPDX-License-Identifier: MPL-2.0
/** Dois soquetes ligados um no outro na memória, para os testes do fio cifrado (não é um arquivo de teste). */
import type { Soquete } from '@ekfrase/transporte';

export class SoqueteNaMemoria implements Soquete {
  outro: SoqueteNaMemoria | null = null;
  /** O que saiu daqui, como passou no caminho. */
  readonly passou: Uint8Array[] = [];
  /** O que o caminho faz com cada mensagem (mexer, repetir, sumir com ela). */
  noCaminho: (b: Uint8Array) => readonly Uint8Array[] = (b) => [b];
  codigo: number | null = null;
  #abrir: (() => void) | null = null;
  #chegar: (b: Uint8Array) => void = () => undefined;
  #fechar: (codigo: number) => void = () => undefined;
  #aberto = false;

  abrir(): void {
    this.#aberto = true;
    this.#abrir?.();
  }
  receber(b: Uint8Array): void {
    if (this.codigo === null) this.#chegar(b);
  }
  mandar(b: Uint8Array): void {
    if (this.codigo !== null) return;
    for (const x of this.noCaminho(b.slice())) {
      this.passou.push(x);
      queueMicrotask(() => this.outro?.receber(x));
    }
  }
  esperando(): number {
    return 0;
  }
  aoAbrir(f: () => void): void {
    this.#abrir = f;
    if (this.#aberto) f();
  }
  aoChegar(f: (b: Uint8Array) => void): void {
    this.#chegar = f;
  }
  aoFechar(f: (codigo: number) => void): void {
    this.#fechar = f;
  }
  fechar(codigo: number): void {
    if (this.codigo !== null) return;
    this.codigo = codigo;
    queueMicrotask(() => {
      this.#fechar(codigo);
      this.outro?.fechar(codigo);
    });
  }
}

export function soquetesNaMemoria(): [SoqueteNaMemoria, SoqueteNaMemoria] {
  const a = new SoqueteNaMemoria();
  const b = new SoqueteNaMemoria();
  a.outro = b;
  b.outro = a;
  return [a, b];
}
