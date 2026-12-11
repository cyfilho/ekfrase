// SPDX-License-Identifier: MPL-2.0

import type { Confianca } from './aviso.ts';

/**
 * A chave PÚBLICA do lacre da Ekfrase (PLANO §12, linha 10), embutida nos apps. É a mesma de
 * `sistema/writer-os/imagem/minisign.pub` (o teste confere que as duas são iguais). Vale para TODOS os apps de computador da
 * Ekfrase (o Gravador, o Writer no computador e o Writer OS): docs/ATUALIZACOES.md §3. A secreta
 * nunca entra no Git: fica no segredo EKFRASE_MINISIGN_CHAVE do GitHub, que o CI usa para assinar.
 *
 * É a chave de LANÇAMENTOS de agora (a que o CI usa). Desde o aviso de chave nova (docs/ATUALIZACOES.md §7), o que os
 * apps de computador conferem é a confiança (`confiancaDeFabrica()` em `confianca.ts`: a gênese abaixo e os avisos);
 * quando uma chave nova de lançamentos entrar pela cadeia, esta passa a ser ela (o teste cobra que está na confiança).
 */
export const CHAVE_EKFRASE = `untrusted comment: minisign public key 2B28FD813F9BFCDC
RWTc/Js/gf0oK0nfAK7FtHtHncwhyq2JI/0IovnJw9pJb5h0isuza+Wz
`;

export const ID_CHAVE_EKFRASE = '2B28FD813F9BFCDC';

/**
 * A GÊNESE da cadeia de chaves (docs/protocolo/chaves/README.md §2): a chave 2B28FD813F9BFCDC com os dois papéis. Nunca
 * muda (é de onde todo aparelho parte); é a mesma de `packages/atualizacoes/cadeia/genese.json` (o teste confere).
 */
export const GENESE: Confianca = {
  n: 0,
  ultimo: null,
  chaves: [{ id: '2B28FD813F9BFCDC', chave: 'RWTc/Js/gf0oK0nfAK7FtHtHncwhyq2JI/0IovnJw9pJb5h0isuza+Wz', papeis: ['lancamentos', 'avisos'] }],
};
