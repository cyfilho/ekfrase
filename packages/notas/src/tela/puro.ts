// SPDX-License-Identifier: MPL-2.0

/**
 * As contas das telas que não precisam do navegador (testadas em `test/tela.test.ts`): a mudança do `Y.Text` em mudanças de
 * um editor de texto (o botão Markdown, N3), a hora curta da lista, o nome do arquivo exportado e o que vira ideia.
 */
import { tituloDe } from '../texto.ts';

/**
 * "Virar ideia" (P3): o título e o texto da ideia, da nota inteira ou só do trecho selecionado. O título é o da nota (ou
 * do trecho: a primeira linha com algo); o texto é o resto, sem a linha do título quando ela abre o texto.
 */
export function paraIdeia(texto: string, trecho = ''): { titulo: string; texto: string } {
  const base = trecho.trim() ? trecho : texto;
  const titulo = tituloDe(base);
  const limpo = base.trim();
  const fim = limpo.indexOf('\n');
  const primeira = fim < 0 ? limpo : limpo.slice(0, fim);
  const resto = titulo && tituloDe(primeira) === titulo ? (fim < 0 ? '' : limpo.slice(fim + 1)) : limpo;
  return { titulo, texto: resto.trim() };
}

/** Um pedaço do `delta` do `Y.Text` (o que chegou de outro aparelho ou de outra aba). */
export type PedacoDoDelta = { readonly retain?: number; readonly insert?: unknown; readonly delete?: number };

/** Uma mudança do CodeMirror (todas em relação ao texto de antes, como o `dispatch` quer). */
export interface Mudanca {
  readonly from: number;
  readonly to?: number;
  readonly insert?: string;
}

/** O `delta` do `Y.Text` nas mudanças do CodeMirror (as posições contam no texto de antes). */
export function deltaParaMudancas(delta: readonly PedacoDoDelta[]): Mudanca[] {
  const saida: Mudanca[] = [];
  let pos = 0;
  for (const d of delta) {
    if (typeof d.retain === 'number') pos += d.retain;
    else if (typeof d.insert === 'string') saida.push({ from: pos, insert: d.insert });
    else if (typeof d.delete === 'number') {
      saida.push({ from: pos, to: pos + d.delete });
      pos += d.delete;
    }
  }
  return saida;
}

/** O nome do arquivo exportado (sem as letras que os sistemas recusam), com a extensão; vazio vira `padrao`. */
export function nomeDeArquivo(titulo: string, extensao: string, padrao: string): string {
  const limpo = titulo
    .replace(/[\\/:*?"<>|\u0000-\u001f]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 80);
  return `${limpo || padrao}.${extensao}`;
}

/** A hora da lista: só a hora se for de hoje, o dia e o mês se for deste ano, a data inteira se não. */
export function horaCurta(ms: number, idioma: string, agora = Date.now()): string {
  if (!ms) return '';
  const d = new Date(ms);
  const h = new Date(agora);
  try {
    if (d.toDateString() === h.toDateString()) return d.toLocaleTimeString(idioma, { hour: '2-digit', minute: '2-digit' });
    if (d.getFullYear() === h.getFullYear()) return d.toLocaleDateString(idioma, { day: 'numeric', month: 'short' });
    return d.toLocaleDateString(idioma, { day: 'numeric', month: 'short', year: 'numeric' });
  } catch {
    return d.toISOString().slice(0, 10);
  }
}
