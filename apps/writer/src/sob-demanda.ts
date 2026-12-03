// SPDX-License-Identifier: MPL-2.0

/**
 * As NOTAS carregam só quando abrem (X7-3), como a folha: o Yjs, o núcleo do Notas e o editor delas ficam fora do pacote
 * principal do Writer. A tela Notas, o "abrir um .ekfr de notas" (Arquivos) e o fim da sessão (que fecha o caderno, se
 * ele chegou a abrir) passam por aqui.
 */
type ModuloDasNotas = typeof import('./Notas.tsx');

let notas: Promise<ModuloDasNotas> | null = null;

export const carregarNotas = (): Promise<ModuloDasNotas> => (notas ??= import('./Notas.tsx'));

/** Fecha o caderno das notas, se as notas chegaram a carregar (a sessão do Writer acabou). */
export function fecharNotasSeAbertas(): void {
  void notas?.then((m) => m.fecharNotas());
}
