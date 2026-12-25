// SPDX-License-Identifier: AGPL-3.0-or-later

/** O Servidor Ekfrase para quem o liga: o Desktop (X13-10) e o `principal.ts`. */
export { criarServidor, VERSAO, VERSAO_PROTOCOLO, type Opcoes, type Servidor } from './servidor.ts';
export { BancoMaisNovo } from './banco.ts';
export { lerOpcoesDeEmail, type OpcoesDeEmail } from './correio.ts';
