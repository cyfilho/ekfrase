// SPDX-License-Identifier: MPL-2.0

/**
 * Roteamento interno puro da Biblioteca (`/biblioteca/app/...`).
 * Separado de `App.tsx` para permitir testes unitários diretos sem assets de interface.
 */
export type Rota =
  | { tipo: 'acervo' }
  | { tipo: 'livro'; id: string }
  | { tipo: 'ler'; id: string; capitulo: number | null }
  | { tipo: 'mil-noites'; sub: string | undefined }
  | { tipo: 'grimorio'; partes: string[] };

export function rotaDeSegmentos(segmentos: readonly string[]): Rota {
  const h = segmentos.join('/');
  const mn = /^mil-e-uma-noites(?:\/([a-z0-9-]+))?$/.exec(h);
  if (mn) return { tipo: 'mil-noites', sub: mn[1] };
  if (segmentos[0] === 'grimorio') return { tipo: 'grimorio', partes: segmentos.slice(1) };
  const livro = /^livro\/([a-z0-9-]+)$/.exec(h);
  if (livro) return { tipo: 'livro', id: livro[1]! };
  // Contos de livros-app (como As Mil e Uma Noites: `mn-000_prologo_...`) usam sublinhado no identificador
  const ler = /^ler\/([a-z0-9_-]+)(?:\/(\d+))?$/.exec(h);
  if (ler) return { tipo: 'ler', id: ler[1]!, capitulo: ler[2] ? Number(ler[2]) : null };
  return { tipo: 'acervo' };
}
