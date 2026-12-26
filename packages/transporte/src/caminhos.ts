// SPDX-License-Identifier: MPL-2.0

/** Os nomes dos caminhos que passam por um servidor com conta, para as telas (sem o resto do pacote, que traz o Yjs). */

/** `ponte`: o ekfrase.com, por consultas curtas; `servidor`: um Servidor Ekfrase, ao vivo quando dá (X13-5). */
export type CaminhoDaNuvem = 'ponte' | 'servidor';

/** Este caminho é a nuvem da conta, seja o ekfrase.com ou outro servidor? */
export const ehDaNuvem = (id: string): id is CaminhoDaNuvem => id === 'ponte' || id === 'servidor';
