<!-- SPDX-License-Identifier: MPL-2.0 -->
# O ciclo de vida de um documento: apagar, restaurar e trocar (versão 1)

**Situação:** a base (§1 a §7) está implementada desde a AP-1 (24/12/2026), em `packages/sincronia` (`ciclo.ts`,
`ciclo-do-documento.ts`, `ciclo-do-espaco.ts`, `indice-do-ciclo.ts`, `copiar.ts`) e `packages/transporte`. A ponte (§8), desde a
AP-2 (25/12/2026, ponte 0.25.0), em `ponte/src/Ciclo.php`. As telas, desde a AP-3 (25/12/2026), em
`packages/interface/src/Ciclo.tsx`. O Notas usa desde a AP-4, o Writer desde a AP-5 e o
Maker desde a AP-6 (25/12/2026). O porquê e as decisões do Alcy estão na
`docs/ARQUITETURA.md` §6.8. Os casos (`casos.json`, §9) são conferidos por `tests/ciclo.test.ts` (`npm run conformidade`).

Convenções as de `envelopes/README.md`. **Aparelho** é o endereço de 16 bytes; nos casos, uma letra (`A`, `B`…) faz as vezes
dele.

## 1. Os termos

- **Fim** (a lápide): o envelope que encerra um documento. Tem um **motivo**: `apagado` (vai para a lixeira) ou `trocado` (o
  documento continua noutro, o **sucessor**).
- **Retrato:** a lista "aparelho → último `seq` que quem fez o fim tinha daquele aparelho neste documento", cada número com a
  **prova**: os 8 primeiros bytes do id do envelope com aquele `seq`. São os marcos de uma base (`envelopes/` §2) com o id
  encurtado. Aparelho fora da lista vale `0`.
- **Volta:** desfaz um fim (restaurar).
- **Ciente:** o aparelho já tratou um fim.
- **Fim valendo:** um fim que nenhuma volta cita.
- **O documento reservado:** o fim de um espaço inteiro (a história do Writer, o mundo do Maker) vai num documento só para
  isso, `_espaco.<nome do espaço>` (nesta página, "o reservado"). O nome do espaço vai no id porque é o id que a assinatura
  cobre: sem ele, o fim de um espaço valeria noutro da mesma pessoa. Os ids dos apps nunca começam com `_espaco.`.
  - Ele só leva os tipos 5, 6 e 7. Outro tipo nele é recusa de formato, e o fim dele é sempre `apagado`.
  - **A chave dele** é a do escopo `capa` na lista de membros `v: 2`. Na `v: 1` (o Maker), que não tem escopos, ela é
    derivada da chave do documento do espaço em cada época:
    `HKDF-SHA256(ikm = K_doc(e), sal = "ekfrase/ciclo/v1", info = utf8("<id do reservado>:<e>"), 32)`.

## 2. Os envelopes (tipos novos do `envelopes/` §1)

O cabeçalho, a assinatura (`envelope-doc`), o `seq` e o `anterior` são os de sempre: os três tipos entram na cadeia do
aparelho no documento como qualquer atualização. O campo de `m` bytes, que nos outros tipos é só o cifrado, aqui é o
**corpo**: uma parte em claro, que a ponte lê, seguida do cifrado de sempre (`nonce ‖ XChaCha20-Poly1305`, o cabeçalho como
dado associado, o conteúdo com `formato ‖ tamanho ‖ dados` de `envelopes/` §2).

| tipo | nome | em claro | cifrado (os dados) |
|---|---|---|---|
| `5` | fim | o retrato: `r (2) ‖ r × (aparelho 16 ‖ seq 4 ‖ prova 8)`; no reservado, `d (2) ‖ d × (n (1) ‖ doc (n) ‖ r (2) ‖ r × (aparelho ‖ seq ‖ prova))` | `motivo (1: 1 apagado, 2 trocado) ‖ sucessor (n (1) ‖ doc, n = 0 no apagado) ‖ quando (8, ms do relógio de quem apagou) ‖ nome (2 ‖ UTF-8, até 512 bytes)` |
| `6` | volta | `fim (32)`: o id do fim desfeito | `quando (8)` |
| `7` | ciente | `fim (32)` | `resposta (1)`: 1 escondeu, 2 manteve como documento novo, 3 guardou uma cópia, 4 deixou apagar, 5 resgatou (trocado) |

- Em claro, os aparelhos vão em ordem crescente dos bytes, e os documentos em ordem crescente do id: o mesmo retrato dá
  sempre os mesmos bytes, e outra ordem é recusada.
- **Recusa de `formato`** (além das de `envelopes/` §1; a ponte também confere): retrato com aparelho repetido, fora de ordem
  ou com `seq` 0; no reservado, documento repetido, fora de ordem, fora do padrão ou que é outro reservado; mais de 5000 documentos ou de 64 aparelhos por
  documento; num documento comum, o que o retrato diz de quem fez o fim não ser menor que o `seq` do próprio fim; a volta e o
  ciente com `fim` todo zero; menos bytes do que a parte em claro promete.
- **Recusa de `conteudo`** (só quem tem a chave vê): motivo ou resposta desconhecidos; `trocado` sem sucessor ou `apagado` com
  ele; sucessor igual ao próprio documento ou fora do padrão; nome com mais de 512 bytes ou que não é UTF-8; bytes a mais ou a menos.
- **De onde sai o retrato:** da cadeia contígua de cada aparelho que quem apaga tem (`envelopes/` §3, regra 8). O que está
  além de um buraco não foi visto e não entra. Com mais de 64 aparelhos, ficam os que ainda valem no porteiro e, entre
  eles, os de maior `seq`. Quem fica de fora vale `0`, e então é perguntado: o erro é sempre para o lado de perguntar.
- O nome é cortado em 512 bytes sem partir um caractere.
- **Por que o retrato vai em claro:** o servidor já vê o aparelho e o `seq` de todo envelope, então não aprende nada. Com
  ele, a ponte guarda os órfãos (§8). O motivo, o sucessor, a hora e o nome vão cifrados. **O que os membros aprendem:** o fim
  do espaço chega a todos eles, e nele estão os ids e os números de todos os documentos, também os dos capítulos fechados a
  alguém. Quem não tinha acesso fica sabendo, nessa hora, quantos eram e de que aparelhos, nunca o que diziam.
- Um fim não leva o conteúdo do documento. Quem precisa do que é seu já o tem no aparelho.

## 3. Quem pode (o porteiro confere; a ponte confere de novo)

| envelope | no documento | no reservado |
|---|---|---|
| fim | quem escreve no documento (o papel e o escopo, `membros/`) | só um aparelho da pessoa dona do espaço |
| volta | quem escreve no documento (quem podia apagar pode restaurar; é também o "Manter" do conflito) | a dona do espaço |
| ciente | quem escreve no documento ou tem envelope nele | quem escreve em algum documento do espaço ou tem envelope no reservado |

- **Na lista `v: 1`** (o Maker), que não tem escopos, o documento é o espaço todo: o fim e a volta dele também são só da dona do
  espaço. O ciente continua sendo de quem escreve.
- **Quem escreve** aqui é quem tem um papel dos `PAPEIS_QUE_ESCREVEM` do porteiro, também nos documentos em que o comentador
  escreve (os comentários e a conversa do Writer): neles, ele comenta, mas não apaga o documento.
- O app pode restringir mais na tela (o Writer: só o autor apaga a história, B7), nunca menos.
- **Com um fim valendo**, o `Documento` recusa a mudança local com `fim`. De fora:
  1. a presença é sempre recusada com `fim`;
  2. a atualização e a base com `seq` dentro do retrato entram, porque são de antes do fim e só chegaram depois dele (sem
     elas, restaurar traria um documento com buracos);
  3. a atualização e a base além do retrato são recusadas com `fim`;
  4. o que este aparelho já tinha é `repetido`, como sempre, e o que outra aba deste mesmo aparelho escreveu entra (é texto
     da pessoa, e é ele que vira a pergunta da §5);
  5. com o conteúdo já tirado daqui (§7), nada mais entra além do ciclo.
- Um fim do reservado vale para todo documento do espaço, com o retrato que ele leva de cada um. O documento que ele não cita
  tem o retrato vazio.
- O papel é o da época do envelope (`envelopes/` §3), e a época é quem assina que escreve. Por isso alguém que já saiu do
  espaço ainda consegue assinar um fim de quando podia. Ele é aceito, mas não some calado: gera uma pergunta (§5, `duvida`). A
  ponte, que sabe a hora de agora, recusa (§8).
- Depois de uma volta, tudo volta a valer, inclusive o que foi recusado com `fim` e continua no aparelho que o escreveu.
  **A volta anda na frente:** quem manda e quem lê uma leva põe as voltas antes do resto, senão a mudança que ela libera
  seria recusada na mesma leva.

## 4. O estado de um documento (`estadoDoFim`)

Só pelos envelopes, e o relógio só entra no item 3:
1. Os fins valendo são os fins que nenhuma volta recebida cita.
2. Nenhum fim valendo: `vivo`.
3. Algum valendo: `lixeira` enquanto a nuvem não disse `definitivo` e, sem nuvem, enquanto o relógio deste aparelho não
   passou 48 h desde que ele recebeu o primeiro fim valendo; depois disso, `definitivo`. A palavra `definitivo` da nuvem
   fica guardada no aparelho por fim, e a volta de um fim definitivo não conta mais.
4. O retrato do documento é a junção dos retratos dos fins valendo: para cada aparelho, o maior `seq`.
5. O motivo é `trocado` só se todos os fins valendo forem `trocado` e apontarem o mesmo sucessor; senão, `apagado`.

## 5. O que este aparelho faz ao receber um fim (`decidirFim`)

Entra: o retrato (§4.4), o motivo, se é o fim do espaço, `meu`, se a pessoa deste aparelho é a dona do espaço,
`jaEscreveu` (ela tem, ou já teve, papel de escrever no espaço), `escreviNoEspaco` (`jaEscreveu`, e alguma mudança dela está num
documento dele), o `papel` dela no documento, a resposta dela já gravada no índice `ciclo` (§6), o estado (§4) e a `duvida`.

- **`meu`** é o último `seq` com uma **atualização** deste aparelho no documento, contando o que ainda não subiu; `0` se
  nunca escreveu. As bases, as voltas e os cientes não contam: não há neles texto que alguém possa perder.
- **`escreviNoEspaco` num aparelho que só recebeu a base** (ele entrou depois, e a nuvem já não tem os envelopes que ela cobre): quem
  diz é o estado, pelos clientes do Yjs que estão nele e o aparelho de cada um (os `vinculos` da base).
- **Papel de escrever** é o dos `PAPEIS_QUE_ESCREVEM` do porteiro: o dono, o administrador, o escritor (o coautor) e o editor
  de antes.
- **`jaEscreveu`** sai da lista de membros: toda pessoa que uma entrada `aceita` ou `papel` já pôs num papel de escrever, mesmo que
  depois ela tenha mudado para comentador ou leitor. Quem só comentou e nunca foi coautor não entra, mesmo que tenha escrito nos
  comentários e na conversa. Num espaço sem lista, só a dona.
- **As mudanças da pessoa** são as de todos os aparelhos dela, também os que já saíram da conta: o porteiro continua sabendo de
  quem eram. O aviso de quantas pessoas escreveram, antes de a dona apagar o espaço, conta do mesmo jeito as que ainda são membros.
- **O retrato que mente:** antes de comparar, o aparelho confere a prova do que o retrato diz dele: o envelope com aquele `seq`
  tem de ser o que está guardado aqui. Sem a prova certa, a palavra vale `0`. Senão, quem apaga poderia esconder calado o
  texto de outra pessoa dizendo que já o tinha visto (o `seq` é público, e o id só tem quem recebeu o envelope).
- **`duvida`:** o fim vale por uma palavra que não basta para o texto sumir calado. São dois casos:
  - `restaurado`: outro aparelho já tinha restaurado o documento, a volta dele está aqui, e só a palavra `definitivo` da nuvem
    faz o fim valer de novo (§4.3). Sem isso, um servidor que mente apagaria calado o que alguém restaurou. Deixa de contar
    quando o aparelho que restaurou diz, com um ciente 2 depois da volta, que já fez o documento novo, e quando a pessoa responde;
  - `saiu`: quem fez o fim não poderia fazê-lo hoje (saiu do espaço, mudou de papel, ou o aparelho foi revogado).

  Com vários fins valendo, basta um sem dúvida para não haver dúvida.
- **Só o que é deste espaço:** o armazém é um só para todos os espaços da pessoa, e a lista de documentos do app ou do fim pode
  ter sido escrita por outra. Antes de decidir, copiar ou limpar um documento, o aparelho confere que o texto guardado abre com
  as chaves deste espaço. O que não abre não é dele, e nada se faz.

A primeira regra que serve decide:
1. O motivo é `trocado`, `meu` > retrato[eu] e sem `duvida`: **`resgatar`**, qualquer que seja o papel. O que só este aparelho tem
   segue para o sucessor ou vira uma cópia ao lado dele, sem perguntar. Vale também para o comentário de quem só comenta.
2. O papel é conhecido, não é de escrever e a pessoa não `jaEscreveu`: **`esconder`**. O comentador e o leitor que nunca foram
   coautores não são perguntados, mesmo que tenham comentado ou sugerido (P-AP2, DEC-P098): eles não criaram nada ali.
3. A pessoa já respondeu a este fim noutro aparelho e `meu` ≤ retrato[eu]: **`esconder`**. Com `meu` maior, este aparelho tem
   texto que ela não viu ao responder, e a decisão segue pelas regras de baixo.
4. Fim do espaço, e a pessoa não é a dona: **`perguntar-copia`** ("Guardar uma cópia" ou "Deixar apagar") se
   `escreviNoEspaco` ou `meu` > retrato[eu]; senão, **`esconder`**. Ela nunca vê o conflito: só a dona pode restaurar.
5. `meu` ≤ retrato[eu] e sem `duvida`: **`esconder`** (em silêncio).
6. Senão: **`conflito`**, com `manter` = `restaurar` no estado `lixeira` e `novo` no `definitivo`. Quem não pode fazer a volta
   (perdeu o papel no meio do caminho) recebe `novo`.

**Quem já foi coautor guarda a cópia** (decidido pelo Alcy em 25/12/2026, na AP-5): "Se a pessoa chegou a ser coautor, não importa
que no futuro mude de função, ela tem direito de manter uma cópia". Como ela hoje não manda ciente no reservado (§3), o que diz que
ela já respondeu é a anotação deste aparelho e o índice `ciclo` dela.

**O documento que só acompanha outro** (`semPergunta`, um gancho do app): os comentários de uma cena do Writer nunca perguntam
sozinhos. Apagados, eles somem com a cena também no aparelho que comentou depois. Trocados, seguem a regra 1.

O que outros aparelhos escreveram além do retrato não entra: cada um decide por si (decisão 4 do Alcy). No reservado, a
regra roda em cada documento e o pior resultado vale para o espaço inteiro (`perguntar-copia` > `conflito` > `resgatar` >
`esconder`).

**Quando um fim está tratado aqui:** quando este aparelho mandou um ciente dele, ou o fez, com `seq` maior que `meu` e maior
que o da volta que este mesmo aparelho tenha mandado para ele. Se o retrato cita deste aparelho um `seq` maior que o último que ele
tem (o documento já tinha saído dele), ele não manda o ciente: o número seguinte da cadeia já foi usado. No fim do espaço, os cientes ficam no reservado, e o aparelho
anota na ficha local até onde `meu` ia em cada documento. Quem fez o fim não manda ciente dele.

## 6. As respostas, e o índice `ciclo` da pessoa

O índice `ciclo` é um documento só da pessoa (`indiceDaPessoa(g1, 'ciclo')`, identidade §14). Guarda o que ela apagou e
está na lixeira (para a tela e o restaurar), as perguntas abertas e as respostas. A resposta é da pessoa: gravada aqui, vale
para os outros aparelhos dela, com o cuidado da §5.3.

- Três mapas do Yjs: `lixeira` (a chave é o id do documento, ou do reservado), `perguntas` e `respostas` (a chave é
  `<id do fim>.<aparelho>`: cada aparelho pergunta e responde por si). Os valores são objetos simples. O que não se lê é
  ignorado.
- A pergunta de `conflito` leva o **`porque`**, para a tela dizer o motivo certo: `editou` (este aparelho escreveu o que quem
  apagou não viu), `restaurado` ou `saiu` (os dois casos da `duvida`). Na `perguntar-copia` ele é `null`.
- Cada aparelho tem no máximo uma pergunta por documento, mesmo com vários fins valendo. A que já está aberta continua a
  mesma quando chega outro fim, e uma resposta vale para todos eles.
- Os documentos apagados de uma vez levam o mesmo `lote` e voltam juntos. Os fins deles têm a mesma hora (`quando`, §2), e é por ela que
  quem não os apagou sabe que foram juntos. O `junto` (opcional) marca o que só acompanha outro do lote e não se conta. O `ordem` (opcional, a partir de 0) é o lugar de cada um
  no lote: o primeiro dá o nome ao grupo na tela.
- **Apagar de vez** (AP-3): a pessoa abre mão de restaurar. O item sai de `lixeira` e entra em `respostas`, com `apagar`, para cada
  fim valendo dele. Assim nenhum aparelho dela o põe de volta na lixeira. Não há envelope novo: o conteúdo sai quando as 48 h
  passam, como em qualquer fim, e o aparelho com texto que ela não viu continua perguntando (§5.3). O documento com pergunta aberta
  no próprio aparelho não se apaga de vez pela lixeira, só pela pergunta.
- O documento `trocado` não vai para a lixeira: o conteúdo dele continua no sucessor.

| resultado | o que a pessoa escolhe | o que o aparelho manda | o que fica no aparelho |
|---|---|---|---|
| `esconder` | (nada) | ciente 1 (quem não escreve e não tem envelope ali não manda nada) | escondido; sai quando `definitivo` |
| `resgatar` | (nada) | ciente 5 | a cópia (documento novo, gancho `aoResgatar` do app) |
| `conflito`, Manter, `lixeira` | Manter | volta | o documento, de volta para todos |
| `conflito`, Manter, `definitivo` | Manter | ciente 2 | um documento novo com o estado deste aparelho |
| `conflito`, Apagar | Apagar definitivamente | ciente 4 | nada, quando `definitivo` |
| `perguntar-copia` | Guardar uma cópia | ciente 3 | um espaço novo da pessoa, com cópia de tudo o que ela via |
| `perguntar-copia` | Deixar apagar | ciente 4 | nada, quando `definitivo` |

- Enquanto a pergunta estiver aberta, o aparelho guarda o conteúdo, mesmo passadas as 48 h.
- **A cópia vem sempre antes do ciente**, e só é dada por feita depois de gravada. Uma queda no meio deixa no máximo uma
  cópia a mais.
- **A volta que chegou tarde:** se a nuvem recusar com `definitivo` a volta deste aparelho, a pessoa já disse que quer o
  documento: o aparelho faz o documento novo sozinho e manda o ciente 2.
- Só uma aba por aparelho decide (a líder, `transporte/` §1); as outras só leem o estado.
- A cópia do espaço deixa de fora o capítulo que fechou para quem ainda é membro, a não ser que haja nele texto só deste
  aparelho.
- A cópia de um documento (o "Manter" no `definitivo`, o resgate e a cópia do coautor) recria o conteúdo do Yjs num
  documento novo, com clientes novos deste aparelho (a cópia genérica `copiarDocumento`). Não se copia o estado com os
  clientes de outros aparelhos, que o porteiro do espaço novo recusaria.

## 7. A lixeira, o relógio e a lápide

- A nuvem conta 48 h no relógio dela a partir de quando recebeu o fim, e então diz `definitivo` (§8.1). O aviso só vale no aparelho
  que já tem aquele fim. Se chegar antes, espera por ele. Sem nuvem, cada aparelho
  conta 48 h no próprio relógio desde que recebeu o fim. O relógio decide só quando o conteúdo sai, nunca a §5.
- Quem fez o fim, e os outros aparelhos da mesma pessoa, veem o documento na lixeira e podem restaurar até o `definitivo`.
  Sem nuvem, só o aparelho que apagou tira o item da lixeira da pessoa quando o prazo passa. Com relógios diferentes, um
  aparelho tiraria e o outro poria de volta, sem fim.
- **Limpar** (tirar o conteúdo) só acontece com o fim `definitivo` e tratado neste aparelho. Saem os pedaços do estado, as
  versões e os bytes dos envelopes, menos os dos tipos 5 a 7. De cada aparelho fica o **toco** do último envelope: a linha
  `(aparelho, seq, id, anterior)`, sem os bytes. É por ele que o que passou por aqui não é pedido de novo e que a cadeia
  deste aparelho continua do número certo.
- Se o documento limpo voltar (alguém ainda estava nas 48 h), o que saiu vira lacuna, com o envelope do toco dentro, e é
  pedido aos outros. O envelope verdadeiro entra no lugar do toco.
- **A lápide sai** (`lapidePodeSair`) quando todo aparelho ativo de quem pode escrever no documento (§3) mandou ciente ou
  volta. Ativo é o aparelho não revogado e não tirado. Até lá, o fim continua sendo entregue a quem chega.
- **O aparelho sumido** (`aparelhoSumido`): sem aparecer há mais de 365 dias, a dona dele vê "O aparelho X não aparece desde
  tal dia. Esquecer?". Esquecer é revogar (P-AP4), e a lápide deixa de esperar por ele.

## 8. A ponte (0.25.1; mudanças nas rotas de `transporte/` §5)

- `POST docs/enviar` aceita os tipos 5, 6 e 7, com as regras da §3 (`sem-permissao` quando não pode). O papel é o **de agora**,
  não o da época do envelope: quem já saiu não apaga mais nada pela nuvem.
- No fim do reservado, os documentos citados têm de ser do espaço da rota (ou ainda não existir na nuvem).
- Depois de um fim valendo, a atualização e a base além do retrato e toda presença do documento são recusadas com `{r:
  "recusado", motivo: "fim", fim: <id>}`. Durante as 48 h, o que está dentro do retrato ainda entra (§3): veio de quem
  estava sem internet, e restaurar precisa dele. O cliente nunca dá essa recusa por enviada sem avisar: ela vai à base, que
  roda a §5. Se ele não tiver o fim que a recusa cita, pede `docs/mudancas` de novo. Se continuar sem ele, a mudança conta como
  não enviada, e a pessoa vê o aviso de que algo não subiu.
- **A ordem não importa:** a volta pode chegar antes do fim que ela cita (são cadeias de aparelhos diferentes). O servidor
  guarda os dois conjuntos e calcula o que vale, em vez de mudar um estado a cada envelope.
- **A faxina das bases nunca tira os tipos 5 a 7.** A que tira o que uma base cobre deixaria quem só viu o fim sem a volta:
  ele recusaria a base com `fim` e ficaria preso.
- `GET docs/mudancas` entrega os fins, as voltas e os cientes como os outros envelopes, também depois do `definitivo`,
  enquanto a lápide não sai.
- `GET docs/espacos` diz, de cada espaço com um fim valendo no reservado, `fim: {id, definitivo}`. O espaço cuja lápide já saiu não
  vem mais na lista.
- O fim de um espaço grande que passa do `pedaco` sobe por `POST docs/base` com `tipo: "fim"`, em pedaços.
- Com a cota cheia ainda dá para apagar: o pedido que só leva envelopes dos tipos 5 a 7 passa dela em até 2 MiB.
- **As 48 h** (a faxina): passado o prazo, saem os envelopes e as bases do documento, menos os **órfãos**: os envelopes de um
  aparelho com `seq` além do retrato e sem ciente desse aparelho. Os órfãos saem quando o ciente dele chega ou quando ele é
  revogado, tirado ou deixa de ser de um membro. Enquanto há órfão, a lápide não sai. Entra a marca `doc_apagados` (o id nunca volta
  a valer no espaço).
- Uma volta antes das 48 h desfaz a faxina marcada. Depois dela, a volta é recusada com `definitivo`, e o aparelho que
  queria manter faz um documento novo (§6).
- O conteúdo na lixeira continua contando na cota até sair.
- A ponte anota em `id_aparelhos.visto_em` o dia em que cada aparelho apareceu (uma gravação por dia), para a §7.
- **O `docs/apagar {espaco, doc}` de antes** (dos apps que ainda não passaram): vira um fim feito pelo servidor, sem assinatura. O
  documento some das respostas na hora, e daí em diante tudo dele é recusado com `apagado`, também o que é de antes, porque ninguém
  pode restaurar esse fim. O conteúdo e a cota saem 48 h depois. Sai quando nenhum app no ar o chamar mais (o `antigo` 410).
- **O `docs/apagar {espaco}`**, o espaço inteiro, continua apagando na hora, para os apps antigos. Desde a AP-6 nenhum app apaga assim um espaço
  da pessoa: só o Writer o chama, para tirar o que sobrou de uma passagem que caiu no meio. O nome do
  espaço pode nascer de novo, e um fim sem assinatura não caberia nele.
- **A palavra do servidor, sem um fim assinado, não esconde nem limpa nada no aparelho.** A recusa `apagado` só abre uma
  pergunta, e só quando há uma atualização deste aparelho entre os recusados. "Manter" faz um documento novo. O servidor pode
  deixar de guardar; quem apaga o texto de alguém é uma pessoa com a chave dela.

### 8.1 Como o aparelho fica sabendo do `definitivo`

O servidor diz de três jeitos, e o aparelho aceita qualquer um:
1. `docs/mudancas` traz `definitivos: [{doc, fim}]`, os fins que passaram das 48 h naquele trecho do contador. **Vêm também os que já
   saíram:** quando todos deram o ciente antes das 48 h, a lápide sai na mesma hora em que o prazo vence, e este é o único aviso
   que chega a quem está ligado;
2. `docs/fronteira` traz `definitivo: [ids]` em cada documento e `ciclo: 1` na resposta. O `ciclo: 1` diz ao aparelho que esta
   nuvem conta as 48 h, e daí em diante o relógio dele não decide mais nada ali (§4.3);
3. `docs/enviar` responde `{r: "repetido", definitivo: true}` a um fim mandado de novo depois do prazo. É assim que aprende o
   aparelho que ficou fora mais tempo do que a lápide durou.

O ciente que chega depois de a lápide sair é `repetido` e não fica guardado. O envelope do ciclo que o servidor já conhece responde
`repetido` mesmo que quem o assinou já não possa mais fazê-lo.

## 9. Os casos (`casos.json`)

Cada grupo da decisão tem `casos: [{ nome, entra, sai }]`, com os nomes dos campos de `packages/sincronia/src/ciclo.ts`:
- `estado`: os fins e as voltas recebidos e a situação da nuvem → o estado, o retrato e o motivo (§4).
- `decidir`: a entrada da §5 → o resultado (e o `manter` no conflito).
- `espaco`: os resultados de cada documento de um espaço → o do espaço (§5, o pior).
- `lapide`: os aparelhos ativos, os revogados e os cientes → se a lápide sai (§7).
- `sumido`: o dia de hoje e o `visto_em` → se avisa (§7).
- `orfaos`: o retrato, os envelopes guardados e os cientes → quais ficam depois das 48 h (§8).

O grupo `bytes` (gerado com `EKFRASE_GERAR_CASOS=1`, só em `tests/ciclo.test.ts`; um caso congelado não muda):
- `casos`: os envelopes 5, 6 e 7 montados e assinados, com o que se lê de cada um: a parte em claro e o conteúdo aberto.
- `recusados`: os que não valem e o motivo (`formato`, `assinatura` ou `conteudo`, §2).
- `chaveDoReservado`: a chave derivada da lista `v: 1` (§1).
