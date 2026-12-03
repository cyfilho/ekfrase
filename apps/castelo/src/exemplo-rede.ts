// SPDX-License-Identifier: MPL-2.0

/**
 * Só para ver a tela (X4c-3): no `npm run castelo` (DEV), `/conta?exemplo-avisos` mostra a "Rede e aparelhos" com os três
 * avisos, como se um Sincronizador tivesse achado as provas. Nenhum app liga o Sincronizador ainda (a X6 liga o Maker);
 * o build do site tira isto (o `import.meta.env.DEV` vira `false`).
 */
import type { OpcoesDaRede } from '@ekfrase/interface';

type Exemplo = Pick<OpcoesDaRede, 'estado' | 'aparelhos' | 'esteAparelho' | 'aoTirar'>;

const SEM_LIMITE = { maxEnvelope: 32 * 1024 * 1024 + 64 * 1024, presenca: true, bases: true };
const ESTE = 'a1b2c3d4e5f60718293a4b5c6d7e8f90';
const CELULAR = '5f2e9c0d1b3a4f6e7d8c9b0a1f2e3d4c';
const ALHEIO = '9e8d7c6b5a4f3e2d1c0b9a8f7e6d5c4b';

export function exemploDaRede(): Exemplo | null {
  if (!import.meta.env.DEV || typeof location === 'undefined' || !new URLSearchParams(location.search).has('exemplo-avisos')) return null;
  const quando = Date.UTC(2026, 11, 2, 14, 30);
  return {
    estado: {
      lider: true,
      caminhos: [
        { id: 'aparelho', capacidade: { disponivel: true, porque: 'ligado' }, limite: SEM_LIMITE },
        { id: 'ponte', capacidade: { disponivel: true, porque: 'ligado' }, limite: SEM_LIMITE },
        { id: 'pacote', capacidade: { disponivel: false, porque: 'pela-tela' }, limite: SEM_LIMITE },
      ],
      avisos: [
        { tipo: 'bifurcacao', aparelho: CELULAR, docs: ['01938a6e-mundo', '01938a6f-notas'], quando },
        { tipo: 'base', aparelho: ALHEIO, docs: ['01938a6e-mundo'], quando: quando - 3_600_000 },
        { tipo: 'certificado', aparelho: ESTE, docs: [], pessoa: 'p1', outra: 'p2', quando: 0 },
      ],
    },
    aparelhos: { [ESTE]: 'Notebook', [CELULAR]: 'Celular da Ana' },
    esteAparelho: ESTE,
    aoTirar: () => document.querySelector('[data-ekf-secao="aparelhos"]')?.scrollIntoView({ behavior: 'smooth' }),
  };
}
