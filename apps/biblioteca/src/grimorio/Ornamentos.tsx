// SPDX-License-Identifier: MPL-2.0

/**
 * Ornamentos e glifos SVG autorais para o Grimório Ekfrase (livro-app na Biblioteca do Ekfrase).
 */

export function EmblemaTripliceLua({ largura = 176 }: { largura?: number }) {
  const altura = Math.round((largura * 54) / 176);
  return (
    <svg class="grim-orn-emblema" viewBox="0 0 176 54" width={largura} height={altura} aria-hidden="true">
      <g fill="none" stroke="currentColor" stroke-width="1.25">
        <line x1="6" y1="27" x2="40" y2="27" />
        <line x1="136" y1="27" x2="170" y2="27" />
        <polygon points="22,23 26,27 22,31 18,27" fill="currentColor" fill-opacity="0.28" />
        <polygon points="154,23 158,27 154,31 150,27" fill="currentColor" fill-opacity="0.28" />
        <path d="M58 12 A15 15 0 1 0 58 42 A11 11 0 1 1 58 12 Z" fill="currentColor" fill-opacity="0.2" />
        <circle cx="88" cy="27" r="18" />
        <circle cx="88" cy="27" r="13.5" stroke-dasharray="2 2.5" />
        <path d="M88 6 L91.2 23.8 L109 27 L91.2 30.2 L88 48 L84.8 30.2 L67 27 L84.8 23.8 Z" fill="currentColor" fill-opacity="0.16" />
        <circle cx="88" cy="27" r="2.4" fill="currentColor" />
        <path d="M118 12 A15 15 0 1 1 118 42 A11 11 0 1 0 118 12 Z" fill="currentColor" fill-opacity="0.2" />
      </g>
    </svg>
  );
}

export function DivisoriaArcana() {
  return (
    <div class="grim-divisoria" aria-hidden="true">
      <svg viewBox="0 0 380 20" width="380" height="20">
        <g fill="none" stroke="currentColor" stroke-width="1">
          <line x1="0" y1="10" x2="142" y2="10" />
          <line x1="238" y1="10" x2="380" y2="10" />
          <path d="M154 5 A5.5 5.5 0 1 0 154 15 A4 4 0 1 1 154 5 Z" fill="currentColor" />
          <path d="M226 5 A5.5 5.5 0 1 1 226 15 A4 4 0 1 0 226 5 Z" fill="currentColor" />
          <circle cx="168" cy="10" r="1.8" fill="currentColor" />
          <circle cx="212" cy="10" r="1.8" fill="currentColor" />
          <polygon points="190,2 197,10 190,18 183,10" fill="currentColor" fill-opacity="0.25" />
          <circle cx="190" cy="10" r="2" fill="currentColor" />
        </g>
      </svg>
    </div>
  );
}

export function IconeArcano({
  tipo,
  tamanho = 16,
}: {
  tipo: 'estante' | 'grimorio' | 'sombras' | 'pergaminho' | 'busca' | 'categorias' | 'imprimir' | 'pdf' | 'estrela' | 'lua' | 'pena';
  tamanho?: number;
}) {
  return (
    <svg
      class="grim-ico"
      viewBox="0 0 20 20"
      width={tamanho}
      height={tamanho}
      fill="none"
      stroke="currentColor"
      stroke-width="1.5"
      stroke-linecap="square"
      stroke-linejoin="miter"
      aria-hidden="true"
    >
      {tipo === 'estante' && (
        <>
          <rect x="2.5" y="3" width="4" height="13" />
          <rect x="8" y="2" width="4" height="14" />
          <rect x="13.5" y="4" width="4" height="12" />
          <line x1="1.5" y1="17.5" x2="18.5" y2="17.5" />
        </>
      )}
      {tipo === 'grimorio' && (
        <>
          <path d="M4 2.5 H15.5 V17.5 H4 A1.5 1.5 0 0 1 2.5 16 V4 A1.5 1.5 0 0 1 4 2.5 Z" />
          <line x1="6" y1="2.5" x2="6" y2="17.5" />
          <polygon points="10.8,6.5 12,9.2 14.5,10 12,10.8 10.8,13.5 9.6,10.8 7.2,10 9.6,9.2" fill="currentColor" stroke="none" />
        </>
      )}
      {tipo === 'sombras' && (
        <>
          <path d="M13 3.5 A6.8 6.8 0 1 0 13 16.5 A5.2 5.2 0 1 1 13 3.5 Z" fill="currentColor" fill-opacity="0.2" />
          <polygon points="14.5,6.5 15.3,8.5 17.3,9.2 15.3,9.9 14.5,11.9 13.7,9.9 11.7,9.2 13.7,8.5" fill="currentColor" stroke="none" />
        </>
      )}
      {tipo === 'pergaminho' && (
        <>
          <path d="M5 3 H15 V17 H5 Z" />
          <path d="M3 4.5 H5 V15.5 H3 Z" />
          <path d="M15 4.5 H17 V15.5 H15 Z" />
          <line x1="7.5" y1="7" x2="12.5" y2="7" />
          <line x1="7.5" y1="10" x2="12.5" y2="10" />
          <line x1="7.5" y1="13" x2="10.8" y2="13" />
        </>
      )}
      {tipo === 'busca' && (
        <>
          <circle cx="8.8" cy="8.8" r="5.3" />
          <line x1="12.8" y1="12.8" x2="17.5" y2="17.5" />
          <circle cx="8.8" cy="8.8" r="1.4" fill="currentColor" stroke="none" />
        </>
      )}
      {tipo === 'categorias' && (
        <>
          <polygon points="10,2.5 17.5,10 10,17.5 2.5,10" />
          <polygon points="10,6 14,10 10,14 6,10" fill="currentColor" fill-opacity="0.25" />
        </>
      )}
      {tipo === 'imprimir' && (
        <>
          <path d="M5.5 7 V2.5 H14.5 V7" />
          <rect x="2.5" y="7" width="15" height="6.5" />
          <rect x="5.5" y="11" width="9" height="6.5" fill="var(--papel)" />
          <line x1="7.5" y1="14.2" x2="12.5" y2="14.2" />
        </>
      )}
      {tipo === 'pdf' && (
        <>
          <path d="M4.5 2.5 H12 L15.5 6 V17.5 H4.5 Z" />
          <path d="M12 2.5 V6 H15.5" />
          <line x1="10" y1="8.5" x2="10" y2="14" />
          <polyline points="7.5,11.8 10,14.3 12.5,11.8" />
        </>
      )}
      {tipo === 'estrela' && <polygon points="10,2 12,8 18,10 12,12 10,18 8,12 2,10 8,8" fill="currentColor" fill-opacity="0.22" />}
      {tipo === 'lua' && <path d="M12.5 3 A7 7 0 1 0 12.5 17 A5.2 5.2 0 1 1 12.5 3 Z" fill="currentColor" fill-opacity="0.22" />}
      {tipo === 'pena' && (
        <>
          <path d="M16.5 3.5 C12 4 7.5 8 5.5 14.5 L3.5 16.5" />
          <path d="M16.5 3.5 C15.5 8.5 11.5 12.5 5.5 14.5" />
          <line x1="8.5" y1="11.5" x2="12.5" y2="7.5" />
        </>
      )}
    </svg>
  );
}
