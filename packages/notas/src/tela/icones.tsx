// SPDX-License-Identifier: MPL-2.0

/**
 * Os ícones do Notas em pixel art feitos por código (DEC-P007), no mesmo jeito dos da casca comum (`@ekfrase/interface`,
 * `icones.tsx`): cada <rect> é um pixel (ou uma faixa) de uma grade 12×12, com `currentColor`.
 */
type Px = readonly [x: number, y: number, l?: number, a?: number];
type P = { tamanho?: number };

function Pixels({ px, tamanho = 18 }: { px: readonly Px[]; tamanho?: number }) {
  return (
    <svg class="icone-px" viewBox="0 0 12 12" width={tamanho} height={tamanho} aria-hidden="true" shape-rendering="crispEdges">
      {px.map(([x, y, l = 1, a = 1]) => (
        <rect key={`${x}-${y}-${l}-${a}`} x={x} y={y} width={l} height={a} fill="currentColor" />
      ))}
    </svg>
  );
}

// prettier-ignore
const NEGRITO: readonly Px[] = [[2, 1, 6, 2], [2, 3, 3, 7], [7, 3, 2, 2], [5, 5, 3, 2], [8, 7, 2, 2], [2, 9, 7, 2]];
// prettier-ignore
const ITALICO: readonly Px[] = [[5, 1, 5, 2], [6, 3, 2, 2], [5, 5, 2, 2], [4, 7, 2, 2], [2, 9, 5, 2]];
// prettier-ignore
const TITULO: readonly Px[] = [[1, 1, 2, 10], [7, 1, 2, 10], [3, 5, 4, 2], [10, 7, 1, 4], [9, 8, 1, 1]];
// prettier-ignore
const CAIXA: readonly Px[] = [[0, 2, 8, 1], [0, 3, 1, 8], [7, 8, 1, 3], [0, 10, 8, 1], [2, 6, 1, 1], [3, 7, 1, 1], [4, 6, 1, 1], [5, 5, 1, 1], [6, 4, 1, 1], [7, 3, 1, 1], [8, 2, 1, 1], [9, 1, 1, 1], [10, 0, 1, 1]];
// prettier-ignore
const TABELA: readonly Px[] = [[0, 1, 12, 2], [0, 3, 1, 8], [11, 3, 1, 8], [0, 10, 12, 1], [5, 3, 1, 7], [1, 6, 10, 1]];
// prettier-ignore
const ALFINETE: readonly Px[] = [[3, 0, 6, 1], [4, 1, 4, 4], [2, 5, 8, 2], [5, 7, 2, 2], [5, 9, 1, 3]];
// prettier-ignore
const CADEADO: readonly Px[] = [[4, 0, 4, 1], [3, 1, 1, 4], [8, 1, 1, 4], [1, 5, 10, 7], [5, 7, 2, 3]];
// prettier-ignore
const ABERTO: readonly Px[] = [[6, 0, 4, 1], [5, 1, 1, 2], [10, 1, 1, 4], [1, 5, 10, 7], [5, 7, 2, 3]];
// prettier-ignore
const COR: readonly Px[] = [[5, 0, 2, 2], [4, 2, 4, 2], [3, 4, 6, 2], [2, 6, 8, 3], [3, 9, 6, 2], [4, 11, 4, 1]];
// prettier-ignore
const PASTA: readonly Px[] = [[0, 2, 5, 1], [0, 3, 12, 1], [0, 4, 1, 7], [11, 4, 1, 7], [0, 11, 12, 1], [1, 5, 10, 1]];
// prettier-ignore
const LIXEIRA: readonly Px[] = [[4, 0, 4, 1], [1, 2, 10, 1], [2, 3, 1, 9], [9, 3, 1, 9], [2, 11, 8, 1], [4, 5, 1, 5], [7, 5, 1, 5]];
// prettier-ignore
const MAIS: readonly Px[] = [[1, 5, 2, 2], [5, 5, 2, 2], [9, 5, 2, 2]];
// prettier-ignore
const VOLTAR: readonly Px[] = [[5, 1, 1, 1], [4, 2, 1, 1], [3, 3, 1, 1], [2, 4, 1, 1], [1, 5, 10, 2], [2, 7, 1, 1], [3, 8, 1, 1], [4, 9, 1, 1], [5, 10, 1, 1]];
// prettier-ignore
const NOVA: readonly Px[] = [[0, 1, 7, 1], [0, 2, 1, 10], [0, 11, 10, 1], [9, 6, 1, 5], [9, 0, 2, 2], [8, 2, 2, 2], [7, 4, 2, 2], [6, 6, 2, 1], [5, 7, 1, 1]];
// prettier-ignore
const ARQUIVO: readonly Px[] = [[1, 0, 7, 1], [1, 1, 1, 11], [8, 1, 1, 1], [9, 2, 1, 1], [10, 3, 1, 9], [1, 11, 10, 1], [3, 5, 5, 1], [3, 7, 5, 1], [3, 9, 3, 1]];
// prettier-ignore
const LAMPADA: readonly Px[] = [[4, 0, 4, 1], [3, 1, 6, 1], [2, 2, 8, 4], [3, 6, 6, 1], [4, 7, 4, 1], [4, 9, 4, 1], [5, 11, 2, 1]];

export const IconeNegrito = (p: P) => <Pixels px={NEGRITO} {...p} />;
export const IconeItalico = (p: P) => <Pixels px={ITALICO} {...p} />;
export const IconeTitulo = (p: P) => <Pixels px={TITULO} {...p} />;
export const IconeCaixa = (p: P) => <Pixels px={CAIXA} {...p} />;
export const IconeTabela = (p: P) => <Pixels px={TABELA} {...p} />;
export const IconeAlfinete = (p: P) => <Pixels px={ALFINETE} {...p} />;
export const IconeCadeado = (p: P) => <Pixels px={CADEADO} {...p} />;
export const IconeCadeadoAberto = (p: P) => <Pixels px={ABERTO} {...p} />;
export const IconeCor = (p: P) => <Pixels px={COR} {...p} />;
export const IconePasta = (p: P) => <Pixels px={PASTA} {...p} />;
export const IconeLixeira = (p: P) => <Pixels px={LIXEIRA} {...p} />;
export const IconeMais = (p: P) => <Pixels px={MAIS} {...p} />;
export const IconeVoltar = (p: P) => <Pixels px={VOLTAR} {...p} />;
export const IconeNotaNova = (p: P) => <Pixels px={NOVA} {...p} />;
export const IconeArquivo = (p: P) => <Pixels px={ARQUIVO} {...p} />;
/** "Virar ideia" (a mesma lâmpada da ideia rápida do Writer). */
export const IconeLampada = (p: P) => <Pixels px={LAMPADA} {...p} />;
