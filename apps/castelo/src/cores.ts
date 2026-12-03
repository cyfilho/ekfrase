// SPDX-License-Identifier: MPL-2.0

/**
 * As cores da arte do castelo (de dia; a noite vem do luar de `pixels.ts`). Cada rampa vai da sombra
 * funda ao brilho: luz sempre de cima à esquerda, sombra para baixo e para a direita.
 */
import { rampa, rgb, type RGB } from './pixels';

export const C = {
  tinta: rgb('#22160f'),
  tintaVerde: rgb('#16260f'),
  grama: [rgb('#3d6a27'), rgb('#4d7d2f'), rgb('#5d9136'), rgb('#70a33f'), rgb('#86b74c'), rgb('#a2cb62')],
  mata: [rgb('#1f3318'), rgb('#2a4220'), rgb('#355128'), rgb('#4a5f2c')],
  terra: [rgb('#6e4e2e'), rgb('#86613a'), rgb('#9c7547'), rgb('#b38b58'), rgb('#c8a36e')],
  areia: [rgb('#a88a5c'), rgb('#bfa271'), rgb('#d3b886')],
  pedra: [rgb('#56524c'), rgb('#77726a'), rgb('#928c81'), rgb('#aaa498'), rgb('#c4bdaf'), rgb('#ddd6c6')],
  muro: [rgb('#4b4640'), rgb('#6a645b'), rgb('#857e72'), rgb('#9f978a'), rgb('#b9b1a2'), rgb('#d2cab9')],
  /** O arenito do castelo da logo e da muralha dos terrenos (A2-2, A2-6): sombra funda … brilho. */
  arenito: ['#2b1408', '#58361a', '#8c5629', '#b2733b', '#d4944f', '#ecb466', '#f9d48a'].map(rgb),
  musgo: [rgb('#3b5426'), rgb('#557334')],
  trigo: [rgb('#8a6424'), rgb('#b08530'), rgb('#cfa23e'), rgb('#e2bd57'), rgb('#f1d77f')],
  agua: [rgb('#1f557f'), rgb('#2c6c97'), rgb('#3f87ad'), rgb('#62a8c2'), rgb('#94cdd6'), rgb('#dff3ee')],
  sebe: ['#1c3a18', '#2a5524', '#3c7231', '#56923f', '#7cb352'].map(rgb),
  folha: [
    ['#1b3518', '#2a5223', '#3d702e', '#5a963a', '#85be51'].map(rgb),
    ['#1f3a1a', '#2f5d27', '#457e31', '#68a23e', '#9ccb59'].map(rgb),
    ['#26361a', '#3b5020', '#567228', '#7a9834', '#a6bd4e'].map(rgb),
    ['#16302a', '#214d37', '#336a45', '#4c8c56', '#73ad6c'].map(rgb),
  ],
  pinho: ['#11241a', '#1b3a27', '#295436', '#3b6f47', '#58905b'].map(rgb),
  tronco: rampa('#6b4628'),
  madeira: rampa('#8a5a32'),
  madeiraClara: rampa('#b8864e'),
  ferro: rampa('#3e3f46'),
  flores: ['#f4f1e4', '#f2d04a', '#6f8fe0', '#e98fb0', '#a77fd6', '#d9534f'].map(rgb),
  soloCanteiro: [rgb('#3f2a1a'), rgb('#55392a')],
  luzQuente: rgb('#ffb85a'),
  chama: [rgb('#fff1b0'), rgb('#ffc94a'), rgb('#f07a2a')],
  vidroDia: rgb('#9fc3d6'),
  vidroNoite: rgb('#ffd47a'),
} as const;

export type Rampa = readonly RGB[];

/** Pega a cor de uma rampa por um índice com casas (arredonda e prende nas pontas). */
export function tonDe(r: Rampa, i: number): RGB {
  return r[Math.max(0, Math.min(r.length - 1, Math.round(i)))]!;
}
