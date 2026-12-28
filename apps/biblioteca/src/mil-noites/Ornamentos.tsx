// SPDX-License-Identifier: MPL-2.0

/**
 * Ornamentos vetoriais 100% por código para As Mil e Uma Noites (Estrela Rub el Hizb,
 * Lua Crescente e divisórias geométricas em harmonia com o Guia de Arte do Ekfrase).
 */

export function SeloCrescente({ tamanho = 56 }: { tamanho?: number }) {
  return (
    <svg class="mn-selo" width={tamanho} height={tamanho} viewBox="0 0 64 64" aria-hidden="true">
      <rect x="14" y="14" width="36" height="36" fill="none" stroke="currentColor" stroke-width="2.5" />
      <rect x="14" y="14" width="36" height="36" fill="none" stroke="currentColor" stroke-width="2.5" transform="rotate(45 32 32)" />
      <path d="M36 20 A12 12 0 1 0 36 44 A9.2 9.2 0 1 1 36 20 Z" fill="currentColor" />
      <path d="M40 28 L41.6 30.8 L44.4 32 L41.6 33.2 L40 36 L38.4 33.2 L35.6 32 L38.4 30.8 Z" fill="currentColor" />
    </svg>
  );
}

export function DivisoriaNoites() {
  return (
    <div class="mn-divisoria" aria-hidden="true">
      <span class="mn-div-linha" />
      <svg width="24" height="24" viewBox="0 0 24 24">
        <rect x="6" y="6" width="12" height="12" fill="none" stroke="currentColor" stroke-width="1.8" />
        <rect x="6" y="6" width="12" height="12" fill="none" stroke="currentColor" stroke-width="1.8" transform="rotate(45 12 12)" />
        <circle cx="12" cy="12" r="2.2" fill="currentColor" />
      </svg>
      <span class="mn-div-linha" />
    </div>
  );
}
