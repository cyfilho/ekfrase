// SPDX-License-Identifier: MPL-2.0

/**
 * O `.ekfr` que o sistema manda abrir (D2c, 20/12/2026): o duplo clique no arquivo (o instalador associa a extensão ao
 * Ekfrase Desktop) ou o "Abrir com". Chega como argumento do programa: no `process.argv` ao ligar e no `argv` do
 * `second-instance` quando o Motor já está aberto. Sem Electron, para os testes rodarem no Vitest.
 *
 * Quem lê os bytes é o processo principal, pelo mesmo caminho do "Abrir arquivo .ekfr" (o tamanho, o `identificar`, o
 * `quemAbre`, a entrega presa ao app dono). Aqui só se escolhe o argumento: um caminho absoluto que termina numa extensão
 * do Ekfrase, nunca uma opção (`-…`) e nunca um caminho de aparelho do Windows (`\\.\`, `\\?\`), que não é arquivo comum.
 */
import { posix, win32 } from 'node:path';
import { EXTENSAO, EXTENSOES_ANTIGAS } from '@ekfrase/arquivo';

const EXTENSOES = [EXTENSAO, ...EXTENSOES_ANTIGAS].map((x) => x.toLowerCase());

/** O caminho do arquivo do Ekfrase nos argumentos, ou null. Se houver mais de um, o último (o Windows põe o `%1` no fim). */
export function arquivoDosArgumentos(argv: readonly unknown[], plataforma: string): string | null {
  const caminhos = plataforma === 'win32' ? win32 : posix;
  for (let i = argv.length - 1; i >= 1; i--) {
    const a = argv[i];
    if (typeof a !== 'string' || a.length > 4096 || a.startsWith('-') || a.includes('\0')) continue;
    if (!EXTENSOES.some((x) => a.toLowerCase().endsWith(x))) continue;
    if (!caminhos.isAbsolute(a)) continue;
    if (plataforma === 'win32' && /^[\\/]{2}[.?][\\/]/.test(a)) continue;
    return caminhos.normalize(a);
  }
  return null;
}
