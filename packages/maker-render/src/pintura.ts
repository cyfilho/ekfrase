// SPDX-License-Identifier: MPL-2.0

/** Um carimbo da visão Mapa com transparência (RGBA), e o cache deles. */
export interface Pintura {
  readonly w: number;
  readonly h: number;
  /** O pé do desenho. */
  readonly ax: number;
  readonly ay: number;
  readonly px: Uint8ClampedArray;
}

/** O cache se mede em pixels, e não em desenhos: uma montanha grande pesa como mil árvores. */
const TETO = 8_000_000;
const guardadas = new Map<string, Pintura>();
let pixels = 0;

export function memoPintura(chave: string, pintar: () => Pintura): Pintura {
  const ja = guardadas.get(chave);
  if (ja) return ja;
  const nova = pintar();
  guardadas.set(chave, nova);
  pixels += nova.w * nova.h;
  while (pixels > TETO && guardadas.size > 1) {
    const [velha, p] = guardadas.entries().next().value!;
    guardadas.delete(velha);
    pixels -= p.w * p.h;
  }
  return nova;
}
