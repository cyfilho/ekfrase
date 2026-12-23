<!-- SPDX-License-Identifier: MPL-2.0 -->
# O ciclo de vida de um documento: apagar, restaurar e trocar (versão 0, desenho)

**Situação:** desenho de 23/12/2026, ainda sem implementação. O porquê e as decisões do Alcy estão na
`docs/ARQUITETURA.md` §6.8. Os casos de `casos.json` são da decisão (as funções puras das §4 a §7) e já valem como
conformidade. Os casos em bytes (os envelopes 5, 6 e 7 montados e assinados) entram na AP-1, gerados com
`EKFRASE_GERAR_CASOS=1` como os de `envelopes/`. Até lá, os tamanhos da §2 são proposta e a AP-1 os fecha.

Convenções as de `envelopes/README.md`. **Aparelho** é o endereço de 16 bytes; nos casos, uma letra (`A`, `B`…) faz as vezes
dele.

## 1. Os termos

- **Fim** (a lápide): o envelope que encerra um documento. Tem um **motivo**: `apagado` (vai para a lixeira) ou `trocado` (o
  documento continua noutro, o **sucessor**).
- **Retrato:** a lista "aparelho → último `seq` que quem fez o fim tinha daquele aparelho neste documento". São os mesmos
  marcos de uma base (`envelopes/` §2), sem os ids. Aparelho fora da lista vale `0`.
- **Volta:** desfaz um fim (restaurar).
- **Ciente:** o aparelho já tratou um fim.
- **Fim valendo:** um fim que nenhuma volta cita.
- **Espaço:** o fim de um espaço inteiro (a história do Writer, o mundo do Maker) vai no documento reservado `_espaco`. Os
  ids dos apps nunca começam com `_`.

## 2. Os envelopes (tipos novos do `envelopes/` §1)

O cabeçalho, a assinatura (`envelope-doc`), o `seq` e o `anterior` são os de sempre: os três tipos entram na cadeia do
aparelho no documento como qualquer atualização. O campo de `m` bytes, que nos outros tipos é só o cifrado, aqui é o
**corpo**: uma parte em claro, que a ponte lê, seguida do cifrado de sempre (`nonce ‖ XChaCha20-Poly1305`, o cabeçalho como
dado associado, o conteúdo com `formato ‖ tamanho ‖ dados` de `envelopes/` §2).

| tipo | nome | em claro | cifrado (os dados) |
|---|---|---|---|
| `5` | fim | o retrato: `r (2) ‖ r × (aparelho 16 ‖ seq 4)`; no `_espaco`, `d (2) ‖ d × (n (1) ‖ doc (n) ‖ r (2) ‖ r × (aparelho ‖ seq))` | `motivo (1: 1 apagado, 2 trocado) ‖ sucessor (n (1) ‖ doc, n = 0 no apagado) ‖ quando (8, ms do relógio de quem apagou) ‖ nome (2 ‖ UTF-8, até 512 bytes)` |
| `6` | volta | `fim (32)`: o id do fim desfeito | `quando (8)` |
| `7` | ciente | `fim (32)` | `resposta (1)`: 1 escondeu, 2 manteve como documento novo, 3 guardou uma cópia, 4 deixou apagar, 5 resgatou (trocado) |

- **Recusa de formato** (além das de `envelopes/` §1): retrato com aparelho repetido ou `seq` 0; no `_espaco`, documento
  repetido ou fora do padrão; mais de 5000 documentos ou 64 aparelhos por documento; `trocado` sem sucessor ou `apagado` com
  ele; sucessor igual ao próprio documento; o `seq` de quem faz o fim menor que o que o retrato diz dele mesmo.
- **Por que o retrato vai em claro:** o servidor já vê o aparelho e o `seq` de todo envelope, então não aprende nada. Com
  ele, a ponte guarda os órfãos (§8). O motivo, o sucessor, a hora e o nome vão cifrados.
- Um fim não leva o conteúdo do documento. Quem precisa do que é seu já o tem no aparelho.

## 3. Quem pode (o porteiro confere; a ponte confere de novo)

| envelope | no documento | no `_espaco` |
|---|---|---|
| fim | quem escreve no documento (o papel e o escopo, `membros/`) | só um aparelho da pessoa dona do espaço |
| volta | quem escreve no documento (quem podia apagar pode restaurar; é também o "Manter" do conflito) | a dona do espaço |
| ciente | quem escreve no documento ou tem envelope nele | quem escreve em algum documento do espaço ou tem envelope nele |

- O app pode restringir mais na tela (o Writer: só o autor apaga a história, B7), nunca menos.
- Com um fim valendo, o documento não aceita atualização, base nem presença: o `Documento` recusa a mudança local com
  `fim`, e quem recebe recusa a de fora com `fim`. Um fim do `_espaco` vale para todo documento do espaço.
- Depois de uma volta, tudo volta a valer, inclusive o que foi recusado com `fim` e continua no aparelho que o escreveu.

## 4. O estado de um documento (`estadoDoFim`)

Só pelos envelopes, sem relógio:
1. Os fins valendo são os fins que nenhuma volta recebida cita.
2. Nenhum fim valendo: `vivo`.
3. Algum valendo: `lixeira` enquanto a nuvem não disse `definitivo` e, sem nuvem, enquanto o relógio deste aparelho não
   passou 48 h desde que ele recebeu o primeiro fim valendo; depois disso, `definitivo`.
4. O retrato do documento é a junção dos retratos dos fins valendo: para cada aparelho, o maior `seq`.
5. O motivo é `trocado` só se todos os fins valendo forem `trocado` e apontarem o mesmo sucessor; senão, `apagado`.

## 5. O que este aparelho faz ao receber um fim (`decidirFim`)

Entra: o retrato (§4.4), o motivo, se é fim do `_espaco`, `meu`, o último `seq` **deste aparelho** no documento (contando
o que ainda não subiu; `0` se nunca escreveu), se a pessoa deste aparelho é a dona do espaço, `escreviNoEspaco` (ela tem
papel de escrever no espaço e algum envelope dela está num documento dele) e `papel`, a resposta dela já gravada no índice
`ciclo` (§6) e o estado (§4).

- **Papel de escrever** é o dos `PAPEIS_QUE_ESCREVEM` do porteiro: o dono, o administrador, o escritor (o coautor) e o editor
  de antes. O comentador e o leitor nunca contam, mesmo que tenham comentado ou sugerido (P-AP2, DEC-P098): eles não criaram
  nada ali.

1. A pessoa já respondeu a este fim em outro aparelho: segue a resposta, sem perguntar.
2. Fim do `_espaco` e a pessoa não é a dona, mas tem papel de escrever e escreveu no espaço: **`perguntar-copia`** ("Guardar
   uma cópia" ou "Deixar apagar"), mesmo com `meu` dentro do retrato.
3. `meu` ≤ retrato[eu]: **`esconder`** (em silêncio).
4. `meu` > retrato[eu] e motivo `trocado`: **`resgatar`** (o que só este aparelho tem vira uma cópia ao lado do sucessor,
   sem perguntar).
5. `meu` > retrato[eu] e motivo `apagado`: **`conflito`**, com `manter` = `restaurar` no estado `lixeira` e `novo` no
   `definitivo`.

O que outros aparelhos escreveram além do retrato não entra: cada um decide por si (decisão 4 do Alcy). No `_espaco`, a
regra roda em cada documento e o pior resultado vale para o espaço inteiro (`perguntar-copia` > `conflito` > `resgatar` >
`esconder`).

## 6. As respostas, e o índice `ciclo` da pessoa

O índice `ciclo` é um documento só da pessoa (`indiceDaPessoa(g1, 'ciclo')`, identidade §14). Guarda o que ela apagou e
está na lixeira (para a tela e o restaurar), as perguntas abertas e as respostas. A resposta é da pessoa: gravada aqui, vale
para os outros aparelhos dela.

| resultado | o que a pessoa escolhe | o que o aparelho manda | o que fica no aparelho |
|---|---|---|---|
| `esconder` | (nada) | ciente 1 | escondido; sai quando `definitivo` |
| `resgatar` | (nada) | ciente 5 | a cópia (documento novo, gancho `aoResgatar` do app) |
| `conflito`, Manter, `lixeira` | Manter | volta | o documento, de volta para todos |
| `conflito`, Manter, `definitivo` | Manter | ciente 2 | um documento novo com o estado deste aparelho |
| `conflito`, Apagar | Apagar definitivamente | ciente 4 | nada, quando `definitivo` |
| `perguntar-copia` | Guardar uma cópia | ciente 3 | um espaço novo da pessoa, com cópia de tudo o que ela via |
| `perguntar-copia` | Deixar apagar | ciente 4 | nada, quando `definitivo` |

- Enquanto a pergunta estiver aberta, o aparelho guarda o conteúdo, mesmo passadas as 48 h.
- A cópia de um documento (o "Manter" no `definitivo`, o resgate e a cópia do coautor) recria o conteúdo do Yjs num
  documento novo, com clientes novos deste aparelho (a cópia genérica `copiarDocumento`). Não se copia o estado com os
  clientes de outros aparelhos, que o porteiro do espaço novo recusaria.

## 7. A lixeira, o relógio e a lápide

- A nuvem conta 48 h no relógio dela a partir de quando recebeu o fim, e então diz `definitivo`. Sem nuvem, cada aparelho
  conta 48 h no próprio relógio desde que recebeu o fim. O relógio decide só quando o conteúdo sai, nunca a §5.
- Quem fez o fim, e os outros aparelhos da mesma pessoa, veem o documento na lixeira e podem restaurar até o `definitivo`.
- **A lápide sai** (`lapidePodeSair`) quando todo aparelho ativo de quem pode escrever no documento (§3) mandou ciente ou
  volta. Ativo é o aparelho não revogado e não tirado. Até lá, o fim continua sendo entregue a quem chega.
- **O aparelho sumido** (`aparelhoSumido`): sem aparecer há mais de 365 dias, a dona dele vê "O aparelho X não aparece desde
  tal dia. Esquecer?". Esquecer é revogar (P-AP4), e a lápide deixa de esperar por ele.

## 8. A ponte (mudanças nas rotas de `transporte/` §5)

- `POST docs/enviar` aceita os tipos 5, 6 e 7, com as regras da §3 (`sem-permissao` quando não pode).
- Depois de um fim valendo, a atualização, a base e a presença do documento são recusadas com `{r: "recusado", motivo:
  "fim", fim: <id>}`. O cliente nunca dá essa recusa por enviada sem avisar: ela vai à base, que roda a §5.
- `GET docs/mudancas` entrega os fins, as voltas e os cientes como os outros envelopes, também depois do `definitivo`,
  enquanto a lápide não sai.
- `GET docs/espacos` diz, de cada espaço com fim do `_espaco` valendo, `fim: {id, definitivo}`.
- **As 48 h** (a faxina): passado o prazo, saem os envelopes e as bases do documento, menos os **órfãos**: os envelopes de um
  aparelho com `seq` além do retrato e sem ciente desse aparelho. Os órfãos saem quando o ciente dele chega ou quando ele é
  revogado. Entra a marca `doc_apagados` (o id nunca volta a valer no espaço).
- Uma volta antes das 48 h desfaz a faxina marcada. Depois dela, a volta é recusada com `definitivo`, e o aparelho que
  queria manter faz um documento novo (§6).
- O conteúdo na lixeira continua contando na cota até sair.
- A ponte anota em `id_aparelhos.visto_em` o dia em que cada aparelho apareceu (uma gravação por dia), para a §7.
- **O `docs/apagar` de antes** (dos apps que ainda não passaram): vira um fim feito pelo servidor, sem assinatura, com a
  fronteira dele naquela hora como retrato e as mesmas 48 h. A base nova trata como um fim `apagado` comum. Sai quando
  nenhum app no ar o chamar mais (o `antigo` 410).

## 9. Os casos (`casos.json`)

Cada grupo tem `casos: [{ nome, entra, sai }]`:
- `estado`: os fins e as voltas recebidos e a situação da nuvem → o estado, o retrato e o motivo (§4).
- `decidir`: a entrada da §5 → o resultado (e o `manter` no conflito).
- `espaco`: os resultados de cada documento de um `_espaco` → o do espaço (§5, o pior).
- `lapide`: os aparelhos ativos, os revogados e os cientes → se a lápide sai (§7).
- `sumido`: o dia de hoje e o `visto_em` → se avisa (§7).
- `orfaos`: o retrato, os envelopes guardados e os cientes → quais ficam depois das 48 h (§8).

Os nomes dos campos são os da implementação de referência que a AP-1 vai escrever (`packages/sincronia/src/ciclo.ts`).
