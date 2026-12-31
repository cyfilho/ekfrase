// SPDX-License-Identifier: AGPL-3.0-or-later

/**
 * O que este servidor oferece: cada item é uma rota ou o começo de várias (`docs` vale por `docs/enviar` e as outras). Vai no
 * `saude`, no `escrita/servidor` e no `conta/eu`, e o app esconde o que falta. A ponte não manda a lista: ela oferece tudo.
 */
export const SERVICOS = ['saude', 'conta', 'chaves', 'docs', 'fio', 'no', 'rede', 'escrita/servidor', 'escrita/migracao', 'avatar', 'inventario'] as const;
