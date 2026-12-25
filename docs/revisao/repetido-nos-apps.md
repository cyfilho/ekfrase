<!-- SPDX-License-Identifier: MPL-2.0 -->
# O que cada app refaz por conta própria (auditoria de 23/12/2026)

Só leitura, sem mudar código. Pedido do Alcy junto com o desenho da exclusão (`docs/ARQUITETURA.md` §6.8): o fato de cada
app ter inventado o seu jeito de apagar mostrou uma falha da documentação, e a mesma coisa acontece com outras peças. Aqui
está o que achei repetido no Notas, no Writer, no Maker, na Biblioteca e no castelo, onde mora hoje e para onde vai. As
etapas são as AP do `COMECAR.md`.

A regra que evita a próxima repetição entrou no `CLAUDE.md` (regra 11) e no `docs/DESENVOLVER.md` §4: o ciclo de vida de um
documento é só da base, e uma peça que um segundo app precisar sobe para a base antes de ser copiada.

## 1. Apagar um documento ou um espaço

Três jeitos diferentes, e nenhum protege o que outro aparelho escreveu sem internet.

| App | Como apaga hoje | Onde |
|---|---|---|
| Notas (**na base desde a AP-4**, 25/12/2026; antes era assim) | lixeira de 30 dias (`DIAS_NA_LIXEIRA`), as marcas `apagada` e `removida` no caderno, `removerDeVez` e `#apagarRemovidas`, que apaga de cada aparelho ao ver a marca, e o `docs/apagar` da nota | `packages/notas/src/caderno.ts` |
| Writer (**na base desde a AP-5**, 25/12/2026; antes era assim) | `apagarHistoria`, `apagarCapitulo` e `apagarCena` marcam `apagado: true` nos itens, com a versão pelo relógio (HLC), e a história volta se um item for editado depois (`reviverDonas`). O espaço da história nunca sai da nuvem e a entrada fica na estante: o passeio a visita e conta ("Histórias verificadas: 3 de 7") | `packages/writer-nucleo/src/nucleo/escrita-nucleo.ts` (`apagarHistoria`, `sincronizarTudo`) |
| Maker (**na base desde a AP-6**, 25/12/2026; antes era assim) | `apagarMundo` marcava o índice e, se fosse o dono, apagava o espaço inteiro da nuvem na hora (`docs/apagar`), sem lixeira e sem avisar quem editava o mundo junto | `apps/maker/src/nucleo.ts` |
| Transporte (todos) | a recusa `apagado` da ponte conta como enviada e não avisa ninguém: o envelope escrito sem internet some calado | `packages/transporte/src/ponte.ts` (`#mandar` e `#subirEmPedacos`) |
| Ponte (todos) | `docs/apagar` apaga o documento ou o espaço na hora; só fica a marca `doc_apagados` | `ponte/src/Sincronia.php` (`Docs::apagar`) |

**Vai para:** a base (`ciclo.ts` no `packages/sincronia`, AP-1), a ponte (AP-2) e as telas comuns (AP-3). Cada app passa a só
chamar: o Notas na AP-4, o Writer na AP-5 e o Maker na AP-6 (as três feitas em 25/12/2026).

## 2. Trocar um documento por outro, com o vetor e a cópia de resgate

É o exemplo que o Alcy deu: a conversão para o texto rico foi feita duas vezes, uma no Notas e outra no Writer. As duas fazem
a mesma coisa: um documento novo, o vetor do Yjs que a conversão viu, a disputa quando dois aparelhos convertem juntos, a
cópia do que só um aparelho escreveu e uma limpeza depois de um prazo. A mesma ideia aparece em mais três lugares.

| O quê | Notas | Writer |
|---|---|---|
| a conversão para o rico | `#converter`, `resolverMigracoes`, `#resgatar` (pelo `vetor`), a marca `migradaPara`, `#limparVetores` (90 dias, `DIAS_DO_VETOR`) | `#tentarConverter`, `#reconciliarAntesDoRico` (pelo `vetor`), `#resolverTentativa`, `#limparConversoes` (30 e 90 dias), as marcas `_rico` e `_conv.<doc>`, `vetorDe`, `compararComVetor` |
| trancar e destrancar a nota | `trancarNota` e `destrancarNota`: documento novo, o de antes sai de todo lugar | (não tem) |
| compartilhar a história (X8 para `formato: 2`) | (não tem) | `compartilhar`, `docAnterior`, `_tAnterior`, `#limparAnteriores` (30 dias) |
| mudar a cena de capítulo | (não tem) | `moverCenaPara` com `docAnterior` |

O `packages/rico/src/conversao.ts` só tem a parte do texto (`limparMarkdown` e `recolocarDoMarkdown`, as âncoras dos
comentários). A parte do documento ficou em cada app.

**Vai para:** o fim `trocado` da base (AP-1). O resgate vira o gancho `aoResgatar` (o Notas faz a nota `copia`, o Writer a cena
de conflito), e as limpezas de 30 e 90 dias saem, porque a lápide sai quando os cientes fecham (`ciclo/` §7). Na AP-4 (Notas)
e na AP-5 (Writer), as duas feitas em 25/12/2026.

**Ficou no app:** juntar as duas notas quando dois aparelhos converteram a mesma sem se ver (`juntarConvertidas`). O Writer tem o
mesmo caso nas cenas, e na AP-5 também ficou no app (`#juntarRepetidas`): cada um compara o conteúdo de um jeito.

## 3. Copiar documentos para outro dono ou outro espaço

| Onde | O quê |
|---|---|
| `packages/notas/src/caderno.ts` (`copiarPara`) e `navegador.ts` (`levarParaAConta`) | as notas de sem conta para a conta, com os mesmos ids |
| `packages/writer-nucleo/src/nucleo/migracao.ts` (`levarParaAConta`) | o mesmo no Writer |
| `packages/writer-nucleo/src/nucleo/itens.ts` (`copiarItem`) | a cópia de um item do Yjs, usada no compartilhar e no mover |
| `apps/maker/src/migracao.ts` | os mundos de antes para documentos novos |

A cópia do coautor (decisão 2 do Alcy) e o "Manter" depois das 48 h precisam da mesma peça: recriar o conteúdo do Yjs num
documento novo, com clientes deste aparelho.

**Vai para:** `copiarDocumento` na base (AP-1). Quem usa hoje passa a chamar na etapa do app. O "sem conta para a conta" do
Notas e do Writer pode virar uma peça só depois. **Na AP-7a** (25/12/2026) a identidade de sem conta virou uma só (`semConta`, no
`packages/interface`); levar os documentos (`levarParaAConta`) continuou em cada app.

**Na AP-7b** (25/12/2026) olhei os dois `levarParaAConta` e eles ficam nos apps. Em comum só há o roteiro de fora (abrir o que é de sem conta, copiar, gravar,
fechar e só então apagar), umas seis linhas. O miolo é outro: o Notas copia nota por nota, com as trancas, e pula a que a conta já tem; o Writer junta
registro por registro pela versão de cada campo, lê também o formato de antes, deixa de fora o que é de outra pessoa, lembra de que conta cada história veio
e às vezes não apaga a origem. Uma peça comum teria uma opção para cada uma dessas diferenças.

## 4. A base depois de um aparelho revogado

Cinco cópias do mesmo laço: para cada documento com envelope de um aparelho revogado, baixar o que a nuvem tem e fazer uma
base deste aparelho com o `refazerBaseSeRevogado` da sincronia.

| Onde | Método |
|---|---|
| `packages/notas/src/caderno.ts` | `conferirRevogacoes` |
| `packages/writer-nucleo/src/nucleo/escrita-nucleo.ts` | `conferirRevogacoes` |
| `apps/maker/src/nucleo.ts` | `conferirRevogacoes` |
| `apps/biblioteca/src/leitura.ts` | `conferirRevogacoes` (com o `refazerBaseSeLonga`) |
| `apps/castelo/src/pessoal.ts` | `conferirRevogacoes` (com o `refazerBaseSeLonga`) |

O ajudante já está na base. O que se repete é quem o chama e quando.

**Foi para:** o `Sincronizador` do `packages/transporte` (a opção `bases` e o `porteiroMudou()`), na AP-7a, em 25/12/2026. Os cinco saíram.

## 5. Ligar o núcleo no navegador

Seis montagens quase iguais: as chaves deste aparelho, o `ArmazemIndexedDB`, o porteiro com os aparelhos da conta (que
pergunta de novo à ponte ao ver um aparelho desconhecido), a `TransportePonte`, o `Lider` e o canal entre as abas.

| Onde |
|---|
| `apps/maker/src/nucleo-navegador.ts` |
| `packages/notas/src/navegador.ts` (`ligarDaConta`) |
| `apps/writer/src/nucleo.ts` (duas vezes: a estante e cada história) |
| `apps/biblioteca/src/nucleo.ts` |
| `apps/castelo/src/nucleo-pessoal.ts` |

**Foi para:** o `ligarNucleoNoNavegador` (`packages/interface/src/nucleo-no-navegador.ts`), que devolve as dependências que todo app
passa ao seu núcleo, na AP-7a, em 25/12/2026. O ciclo de cada espaço continua sendo ligado pelo núcleo do app, que é quem tem os ganchos.

## 6. A lista de membros e o porteiro do espaço

O Maker e o Writer escreveram, cada um, a ponte da lista (`PonteDosMembros`), o que fica guardado no navegador (`Guardado`) e
o porteiro do espaço que junta a lista com os aparelhos da própria pessoa.

| Maker | Writer |
|---|---|
| `apps/maker/src/nucleo.ts` (`PonteDosMembros`, `Guardado`, `PorteiroDoMundo`) | `packages/writer-nucleo/src/nucleo/membros.ts` (`PonteDosMembros`, `Guardado`, `PorteiroDaHistoria`) |

O `PorteiroDoEspaco` e as regras da lista já estão no `packages/sincronia` (`membros.ts`). O que se repete é a cola com a
ponte e com o navegador. A B7 (o administrador) está mexendo no lado do Writer agora.

**Foi para:** o `packages/sincronia` (`lista-de-membros.ts`: o `PorteiroComLista`) e o `packages/interface` (`membrosPelaPonte`,
`guardaDoNavegador`), na AP-7a, em 25/12/2026.

## 7. O índice da pessoa e a espera "em dia"

- **O índice** (`maker-mundos`, `notas-caderno`, a estante do Writer) é de cada app e continua sendo: cada um guarda campos
  próprios. O que sai dele é só a parte de apagar (as marcas e as datas), que vai para o índice `ciclo` da base.
- **A espera "em dia com a nuvem" antes de mudar** (o `esperaDaConversao` de 3 s no Notas e no Writer, o `#visitarHistoria`
  com `baixar` do Writer, o `emDia` dos outros) é a mesma pergunta feita de jeitos diferentes. Com o fim `trocado`, a conversão
  não precisa mais esperar: quem escreveu sem ver resgata depois. **Foi para** o `ficarEmDia` do `packages/transporte` (`visitas.ts`), na AP-7b, em
  25/12/2026: é a única espera, e o `esperarBaixar` a usa.
- **A visita e o passeio** dos espaços que não estão na tela (o Maker desde a AP-6 e o Writer): ligar um espaço por vez, ficar em dia,
  desligar. **Foi para** o `Visitas` do `packages/transporte` (`visitas.ts`), na AP-7b, em 25/12/2026: a fila, parar no meio, o passeio de tanto em tanto e
  as visitas repetidas até chegar o fim ou a volta que o índice anunciou.

**Ficou no app:** a visita em si, que o app entrega ao `Visitas`, porque o que se liga é diferente. O Maker monta o mundo, pergunta à nuvem e só abre o
documento se falta algo. O Writer liga a história com todos os documentos dela, pode esperar só alguns, e as visitas pedidas por uma operação (mover, compartilhar,
converter) acontecem dentro de outra visita: numa fila só, uma esperaria pela outra para sempre. **Também ficou no app o que conta como "em dia"**
(`#emDia`): o Maker desiste se a nuvem não responde e segue cuidando do mundo que acabou enquanto a nuvem guarda o fim dele; o Writer pergunta de novo até o prazo,
para na hora se só falta o que é de um aparelho revogado e, da história que acabou de vez, não pergunta mais.

## 8. O que não é repetição

- Os itens de dentro de um documento (o personagem e a ideia do Writer, a pasta do Notas) se apagam por edição do Yjs, e isso
  é de cada app (`docs/ARQUITETURA.md` §6.8, "Fora da regra").
- O `.ekfr` de cada app já passa pelo `packages/arquivo`.
- O texto rico já é um pacote só desde a W1 (`packages/rico`); só a troca do documento ficou de fora (item 2).
