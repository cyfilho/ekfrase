// SPDX-License-Identifier: MPL-2.0

/**
 * Uma conta que quebra no meio (a cifra, o armazenamento cheio, o programa que não respondeu) vira um erro na tela (M1c). Sem isto, a tela
 * que põe `ocupado` antes do `await` e tira depois ficava com o botão travado para sempre, sem dizer nada. Quem fala só com o servidor não
 * precisa: o `ponte.ts` nunca lança.
 */
export async function tentar<R>(f: () => Promise<R>): Promise<R | { ok: false; erro: string; [extra: string]: unknown }> {
  try {
    return await f();
  } catch (e) {
    console.error(e);
    return { ok: false, erro: 'inesperado' };
  }
}
