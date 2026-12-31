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
| [`membros/`](membros/README.md) | a lista de membros de um espaço (X6b): as entradas assinadas que só crescem (o dono, o convite por link, o aceite, o papel, a saída e a época nova), as chaves das épocas e o link do convite | `packages/sincronia` (`membros.ts`) | `tests/membros-conformidade.test.ts` (`npm run conformidade`) e `tests/membros.test.ts` |
| [`ciclo/`](ciclo/README.md) | apagar, restaurar e trocar um documento ou um espaço (desenho de 23/12/2026, versão 0): a lápide com o retrato, a volta, o ciente, a lixeira de 48 h, o conflito só no aparelho que editou, a cópia do coautor e os órfãos na ponte | `packages/sincronia` (`ciclo.ts`, na AP-1) | os casos da decisão em `casos.json` (o teste entra na AP-1) |
| [`nos/`](nos/README.md) | o descritor de nó (X13-7): o papel assinado em que um servidor, uma página ou um rádio diz quem é, por onde se chega, o que faz e em que horas atende | `packages/identidade` (`no.ts`) | `tests/no.test.ts` |
| [`chaves/`](chaves/README.md) | o aviso de chave nova (S3b): as chaves do lacre e os papéis (`lancamentos`, `avisos`), a confiança de um aparelho, o aviso assinado e a cadeia; quem assina o quê no `docs/ATUALIZACOES.md` §7 | `packages/atualizacoes` (`aviso.ts`) e `sistema/writer-os/imagem/raiz/usr/lib/ekfrase/ekfrase-chaves.sh` | `tests/chaves.test.ts` (as duas implementações) |
| [`motor/`](motor/README.md) | o correio entre os apps (X5): a mensagem, os manifestos dos apps e dos plugins, as permissões, o catálogo assinado e os plugins de dados | `packages/motor` | `tests/motor.test.ts` (os casos congelados na parte 2) |

O protocolo de sincronização do Writer de hoje (registros com relógio HLC) continua em `docs/writer/protocolo/`.
