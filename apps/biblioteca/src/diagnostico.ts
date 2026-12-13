// SPDX-License-Identifier: MPL-2.0

/**
 * O DIAGNÓSTICO DA BIBLIOTECA (RA-5/B4): as últimas 30 linhas do que deu errado no núcleo (sem textos, anotações, livros
 * nem chaves), no `localStorage` deste aparelho. Vai junto no balão de feedback (`definirDetalhesDoFeedback`, no `main.tsx`).
 */
const CHAVE = 'ekfrase.biblioteca.diagnostico';
const MAX = 30;

function ler(): string[] {
  try {
    const x = JSON.parse(localStorage.getItem(CHAVE) ?? '[]') as unknown;
    return Array.isArray(x) ? x.filter((l): l is string => typeof l === 'string').slice(-MAX) : [];
  } catch {
    return [];
  }
}

/** Uma linha: quando, o passo e o resultado (códigos curtos, nunca dados da pessoa). */
export function registrarDiagnostico(passo: string, resultado: string): void {
  try {
    localStorage.setItem(CHAVE, JSON.stringify([...ler(), `${new Date().toISOString()} ${passo} ${resultado}`].slice(-MAX)));
  } catch {
    // sem armazenamento: segue
  }
}

/** O que vai no feedback (`null` sem nada). */
export function textoDoDiagnostico(): string | null {
  const l = ler();
  return l.length > 0 ? l.join('\n') : null;
}
