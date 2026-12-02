<!-- SPDX-License-Identifier: MPL-2.0 -->
# O protocolo do núcleo Ekfrase

Aqui fica a **especificação** do núcleo novo da família Ekfrase (local-first, Yjs, cifra de ponta a ponta), escrita
para quem quiser fazer uma implementação compatível em outra linguagem sem ler o código em TypeScript. Cada parte tem
casos de conformidade em JSON: uma implementação está conforme quando passa por todos.

| Parte | O quê | Implementação de referência | Casos conferidos por |
|---|---|---|---|
| [`identidade/`](identidade/README.md) | as chaves da pessoa e dos aparelhos, os certificados e a revogação, a caixa para uma pessoa, a chave de documento por época, o kit de 12 palavras, o cofre com senha | `packages/identidade` | `tests/identidade.test.ts` |
| [`envelopes/`](envelopes/README.md) | o envelope assinado e cifrado de cada mudança, as bases, a presença e as regras de quem recebe (X3) | `packages/sincronia` | `tests/sincronia-conformidade.test.ts` (`npm run conformidade`) |
| [`transporte/`](transporte/README.md) | os caminhos (X4): a capacidade de cada um, a troca "o que eu tenho", o pacote do pendrive (`.ekfr` tipo `pacote`), a conversa entre dois aparelhos por um fio de bytes, a banda estreita e as rotas `docs/*` da ponte | `packages/transporte` | `tests/transporte-conformidade.test.ts` (`npm run conformidade`) |
| [`motor/`](motor/README.md) | o correio entre os apps (X5): a mensagem, os manifestos dos apps e dos plugins, as permissões, o catálogo assinado e os plugins de dados | `packages/motor` | `tests/motor.test.ts` (os casos congelados na parte 2) |

O protocolo de sincronização do Writer de hoje (registros com relógio HLC) continua em `docs/writer/protocolo/`.
