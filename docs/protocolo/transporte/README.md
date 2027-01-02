<!-- SPDX-License-Identifier: MPL-2.0 -->
# O transporte dos documentos (versão 1)

Como os envelopes dos documentos (`../envelopes/README.md`) andam de um aparelho a outro: pela nuvem (a ponte e,
depois, o Servidor Ekfrase), pelo pendrive, por um fio direto entre dois aparelhos e pelo rádio
(`docs/ARQUITETURA.md` §7). A implementação de referência é `packages/transporte`; os casos de conformidade estão em
`casos.json` (lidos por `tests/transporte-conformidade.test.ts`, `npm run conformidade`).

Convenções: `‖` é juntar bytes; números em **big-endian**; **b64u** é base64url sem `=` e canônico; o **JSON
canônico** é o da identidade (`../identidade/README.md` §3).

## 1. Os caminhos

Cada caminho diz, a cada momento, se existe e o porquê (`capacidade`): `ligado`, `sem-canal`, `sem-internet`,
`sem-conta`, `servidor-antigo`, `sem-sodium`, `outra-aba`, `pela-tela`, `sem-ligacao`, `erro`, `fechado`; no caminho `servidor`,
também `ao-vivo`, `servidor-mudou` e `aparelho-recusado`, e no `rede`, ainda `nao-e-dali`. **O que não existe não aparece nas telas dos apps**; a tela "Rede e
aparelhos" mostra a lista com o porquê.

| Caminho | O quê | Liga quando |
|---|---|---|
| `aparelho` | as abas e os apps do mesmo aparelho (o `BroadcastChannel`; no Motor, o IPC) | sempre (sem o canal: `sem-canal`) |
| `ponte` | a nuvem, por consultas curtas às rotas `docs/*` (§5) | há internet e conta, e o servidor conhece as rotas |
| `servidor` | um Servidor Ekfrase: as mesmas rotas, pelo fio cifrado ao vivo (§4.1 e §5.11) quando ele abre, e por HTTP quando não | há conta nele (o servidor diz o que oferece, §5.10) |
| `rede` | um Servidor Ekfrase da rede da pessoa, **ao lado** do servidor da conta dela (§5.13; X13-8): só pelo fio cifrado, sem sessão nem senha | o aparelho já se apresentou a ele, e o fio está aberto |
| `pacote` | o `.ekfr` tipo `pacote` (§3): pendrive, cartão, e-mail | nunca sozinho: `pela-tela` ("Levar" e "Trazer") |
| `par:<nome>` | um fio de bytes entre dois aparelhos (§4): o WebRTC (X15), o LXMF (X18) | o fio está aberto |

- **Só uma aba por aparelho cuida da rede** (a líder: `navigator.locks`); nas outras, os caminhos de fora aparecem
  como `outra-aba`, e tudo anda pelo canal do aparelho.
- **Tudo o que chega passa pela mesma conferência** (`../envelopes/README.md` §3), venha de onde vier. O que foi
  aceito segue para os outros caminhos (o que veio do pendrive vai à nuvem, e o contrário); a presença dos outros, não.
- **Usar vários caminhos ao mesmo tempo é normal:** o repetido não muda nada.

### 1.1 O limite de cada caminho (a banda estreita)
Cada caminho tem um limite: o maior envelope, se leva a presença e se leva as bases. O **rádio** (LoRa, 1,2 kbit/s) leva
envelopes de até 2048 bytes, sem presença e sem bases (só as mudanças), **um envelope por mensagem**; o que passa do
tamanho não vai por ali (vai por outro caminho, quando houver). A ponte leva tudo: a atualização maior que o pedaço do
servidor vira uma base nova (§5.4).

## 2. A troca "o que eu tenho"

Ao abrir um espaço num caminho (e sempre que a ligação volta), cada lado diz o que tem, por documento, num **resumo**:

```json
{ "v": 1, "docs": { "<doc>": {
    "fronteira": [{ "aparelho": "<32 hex>", "seq": 5, "id": "<b64u do envelope, ou ''>" }],
    "lacunas":   [{ "aparelho": "<32 hex>", "de": 7, "ate": 9 }],
    "ultimos":   [{ "aparelho": "<32 hex>", "seq": 12 }] } } }
```

- `fronteira`: para cada aparelho, até onde a cadeia está sem buraco (contando o que as bases cobrem).
- `lacunas`: os buracos depois da fronteira. `ultimos`: o maior `seq` de cada aparelho.
- **O outro lado TEM o envelope `(aparelho, seq)`** quando `seq` ≤ a fronteira; ou quando `seq` ≤ o último e não cai
  numa lacuna. Fora disso, não tem.
- **Manda-se só o que falta:** os envelopes que o outro não tem, que cabem no limite do caminho, e que nenhuma base que
  o outro lado já tem cobre (a base leva o estado inteiro até ali).
- Quem não sabe nada do outro lado manda tudo.
- **Sempre por intervalos, nunca número por número** (R2e A3): o que um lado tem de um aparelho é a união de `[1,
  fronteira]` com `[1, último]` menos as lacunas, uma lista de intervalos `[de, ate]`; ter, faltar e juntar são contas
  nesses intervalos. Um envelope sozinho com `seq` 2³² − 1 custa o mesmo que um com `seq` 5 (casos em `casos.json`,
  `trocas`).
- Resumo de fora estragado (versão, endereço, `seq` fora de 1..2³²−1, lacuna ao contrário, mais de 10 000 itens) é
  recusado inteiro. **E o que passa do teto também:** ninguém tem mais de 2²⁴ envelopes de um aparelho num documento
  (16 milhões: mais de 50 dias digitando sem parar); o resumo que, somando os intervalos, diz ter mais é recusado
  (`resumosRecusados`).
- **Um documento pertence a um espaço** (R2e M2). O app diz de que espaço é cada documento (a lista dos documentos de
  cada espaço é a verdade); o documento que nenhuma lista tem fica do espaço por onde chegou o primeiro envelope
  aceito. O que chega por um espaço para um documento de outro é ignorado (nem é aberto) e não muda nada; o que sai vai
  só pelo espaço do documento; o resumo e a troca de um espaço só falam dos documentos dele.
- **O ciclo de vida anda pela mesma troca** (`../ciclo/README.md`). O fim, a volta e o ciente são envelopes da cadeia do
  aparelho e entram no resumo como os outros. O documento reservado do espaço (`_espaco.<espaço>`) e os documentos que
  acabaram continuam no resumo, mesmo fora da lista do app: é assim que o fim chega a quem ainda não o viu. O reservado
  diz no próprio nome de que espaço é. **As voltas vão, e são lidas, antes do resto da leva.** Depois de uma volta, a
  troca recomeça com o que tinha sido recusado por causa do fim.

## 3. O pacote (o pendrive)

Um `.ekfr` (`../../formato-ekfr.md`) com `app: nucleo`, `tipo: pacote`, `formato: 2.0.0`. Dentro do ZIP, além de
`mimetype` e `ekfr.json`:

| Arquivo | O quê |
|---|---|
| `pacote.json` | `{v: 2, app, para, certificado, criado, arquivos: {<nome>: b64u(SHA-256)}}` em JSON canônico: de que app são os documentos (`writer`, `notas`), os aparelhos para quem foi feito (vazio = leva tudo), o certificado do aparelho que fez (identidade §4), quando (ms) e o hash de cada outro arquivo |
| `pacote.sig` | 64 bytes: a assinatura do aparelho do certificado, contexto `pacote-sincronia`, sobre os bytes do `pacote.json` |
| `vetores.json` | `{v: 2, espacos: {<espaço>: <resumo §2>}}`: o que este aparelho sabia |
| `envelopes/<espaço>/<doc>/<aparelho>-<seq>.env` | cada envelope (atualização ou base), como saiu |
| `aparelhos/<endereço>.json` | os certificados dos aparelhos desses envelopes (para quem recebe e ainda não os conhece) e os de todos os aparelhos da pessoa que fez |
| `revogacoes/<endereço>.json` | os aparelhos que a pessoa que fez tirou da conta (identidade §4) |
| `caixas.json` | `{v: 2, tem: [gerações], declaracoes: {<g>: declaração}, para: {<aparelho>: {<g>: b64u(caixa)}}}`: as gerações da chave de caixa dela (abaixo) |
| `conta.json` | `{v: 2, geracao, caixa}`: os dados da conta, numa caixa HPKE para a chave de caixa dela na geração dita, contexto `conta-por-midia` |
| `definitivos.json` | `{v: 2, espacos: {<espaço>: {<doc>: [ids]}}}`: os fins que a nuvem deu por definitivos (`../ciclo/README.md`). Só existe se quem fez tem uma nuvem que conta as 48 h |
| `membros/<espaço>.json` | a lista de membros do espaço, se ele tem uma (X13-6): `{v: 1, desde: 0, registro: [as entradas], aparelhos: [{certificado, revogacao}], declaracoes: […]}` em JSON canônico, como no §5.9 e **sem os nomes** |

`pacotes/` e `conhecimento/` estão reservados para os apps e o ZIM (X16, X17). Outro nome é recusado.

**A lista no pacote.** `desde` é sempre 0 (a lista inteira), o `registro` tem de 1 a 1000 entradas, e `aparelhos` e `declaracoes`, até 5000 cada. O que não fecha é
`formato`. O app recebe a lista **antes** dos envelopes, a confere e a junta com a dele (`../membros/README.md` §9), para que o marco de quem saiu já valha
quando os envelopes entrarem. Só vale a lista de um espaço que está aberto no aparelho. O pacote de um app de antes da X13-6 não a traz, e o app de antes recusa o pacote que a traz.

**O que é da pessoa (a versão 2, M1).** Serve ao aparelho dela que nunca fala com o servidor (`docs/ARQUITETURA.md` §7.6.1).
- **`caixas.json`:** `tem` são as gerações que quem fez já tem, e quem for levar para ele não as manda de novo. Cada caixa de `para` é HPKE para a chave de cifrar do
  aparelho, contexto `caixa-da-pessoa:<g>` (identidade §5), com os 32 bytes do segredo. Vai uma para cada aparelho que continua na conta e não provou ter
  aquela geração, também para o que foi aprovado e ainda não voltou, e **nunca** para um aparelho tirado. Toda geração de `para` tem a declaração em `declaracoes`, assinada
  pela pessoa de quem fez. Quem abre a caixa só guarda o segredo se a pública dele for a da declaração. Os números que faltam em `declaracoes` são gerações que
  quem fez tem, mas sem a declaração delas à mão.
- **Quem recebe só aprende com um aparelho da MESMA pessoa,** e que não tenha saído da conta: as revogações, as gerações, a conta e os fins definitivos de um pacote de outra pessoa
  são ignorados. As revogações, além disso, têm de ser assinadas pela pessoa do certificado de quem fez, senão o pacote é recusado (`formato`).
- **A ordem de quem recebe:** as revogações e os certificados; as gerações; a conta; com internet, `chaves/aparelhos/trazer` com o certificado de quem trouxe; as listas;
  os envelopes; os fins definitivos. O servidor recusa os envelopes de um aparelho que não conhece, por isso ele vem antes deles.
- **O pacote que conta que o próprio aparelho saiu** não entra: ele guarda a revogação e mais nada.
- **`definitivos.json`** vazio também diz algo: há uma nuvem que conta as 48 h, e o relógio de quem recebe deixa de decidir.

Os pacotes da versão 1 nunca saíram de um app, e quem lê a versão 2 os recusa (`formato`).

**Os tetos de quem lê** (R2e B5), pelo tamanho que o ZIP diz de cada arquivo, antes de descomprimir: cada arquivo até
256 MiB, o pacote inteiro até 512 MiB e no máximo 100 000 arquivos (contando o `mimetype` e o `ekfr.json`); passou,
`grande`.

**Quem lê confere, nesta ordem:** os tetos (`grande`); é `.ekfr` (`nao-e-ekfr`) e do tipo pacote (`nao-e-pacote`); a versão maior do
formato e o `v` (`versao-nova`); o `pacote.json` e o `pacote.sig` existem, o `pacote.json` é o canônico dele mesmo, o `app` e o `para` têm a forma certa e
o certificado é válido (`formato`); a assinatura (`assinatura`); cada arquivo listado existe com o mesmo hash e não há
nenhum a mais (`mexido`); o `vetores.json`, o nome de cada envelope igual ao cabeçalho dele (documento, aparelho,
`seq`; presença não entra), cada certificado, cada revogação e cada declaração (`formato`).

- **A assinatura do pacote não diz que os envelopes valem.** Cada envelope ainda passa pela conferência de quem
  recebe: um aparelho que o porteiro não conhece é `desconhecido`, mesmo dentro de um pacote bem assinado. Os
  certificados do pacote são entregues ao app, que decide se os apresenta ao porteiro (a pessoa tem que ter papel).
- **Só o que falta:** o aparelho guarda os `vetores` do último pacote que veio de cada outro aparelho e, ao levar, põe o que
  falta a **algum** deles (§2), com os endereços em `para`. Se um dos aparelhos que usam a mídia ainda não provou nada, põe tudo. Vale sempre o último pacote
  que chegou, sem comparar o `criado`: o relógio de um aparelho sem internet pode estar errado.
- **Um pacote por app, com todos os espaços dele,** e não só os que estão abertos. Quem recebe abre um de cada vez, o índice primeiro, porque é
  ele que conta dos espaços que este aparelho ainda não conhecia.
- O nome sugerido do arquivo: `ekfrase-<app>-<8 primeiras letras do aparelho>-<AAAAMMDD-HHMM>.ekfr`.

### 3.1 Os arquivos de entrar na conta (M1)
O pedido e a resposta (identidade §16) vão cada um num `.ekfr` próprio, com `app: nucleo`, `formato: 1.0.0` e, dentro, só o `entrada.json` (JSON canônico). O arquivo inteiro,
descomprimido, tem até 1 MiB.

| `tipo` | `entrada.json` | Nome sugerido |
|---|---|---|
| `pedido-de-entrada` | o pedido: a ficha, o `kdf` e a prova | `ekfrase-pedido-<8 letras do aparelho novo>.ekfr` |
| `resposta-de-entrada` | a resposta: o certificado por completar, a caixa e a prova | `ekfrase-resposta-<8 letras do aparelho novo>.ekfr` |

O nome não tem data: o pedido novo do mesmo aparelho fica no lugar do de antes. O `dados` da resposta e o `conta.json` do pacote levam o mesmo objeto: `{v: 1, conta: {id, nome,
email, papeis, equipe}, servidor, grava, writer, quando}`. `servidor` é a base da API ou `null`, `grava` diz se a conta grava documentos na nuvem, `writer`, se o Writer dela já
passou ao formato do núcleo, e `quando`, a hora em que o servidor disse isso (o mais novo vale).

## 4. A conversa entre dois aparelhos (o fio de bytes)

Cada mensagem é `v (1) = 1 ‖ tipo (1) ‖ n (1) ‖ espaço (n, ASCII ^[A-Za-z0-9_-]{1,64}$) ‖ corpo`:

| tipo | corpo |
|---|---|
| 1 "tenho" | o resumo (§2) em JSON canônico, comprimido em DEFLATE cru (descomprimido até 8 MiB) |
| 2 "envelopes" | `k (2) ‖ k × (tamanho (4) ‖ envelope)` |
| 3 "presença" | um envelope de presença |
| 4 "tenho em pedaços" | `i (1) ‖ total (1) ‖` o resumo de uma parte dos documentos, como no tipo 1 (descomprimido até 128 KiB); `total` de 1 a 64, `i` de 0 a `total` − 1 |
| 5 "minha lista" (X13-6) | `n (4) ‖ id (32)`: quantas entradas tem a lista de membros deste lado e o id da última; `n` = 0 (e o id em zeros) = não tem |
| 6 "lista" (X13-6) | `i (2) ‖ total (2) ‖` um pedaço da lista de membros comprimida (§4.2); `i` de 0 a `total` − 1 |

**Quem está do outro lado** (R2e M5). O fio (o WebRTC e o servidor pelo Noise, ARQUITETURA §13.3; o LXMF) autentica o
outro aparelho e diz quem é: o endereço do aparelho e a pessoa dele. Enquanto não se sabe, o par fica calado e ignora o
que chega. **O par só fala de um espaço com quem é membro dele** (na versão 1, só os aparelhos da mesma pessoa): não
manda o "tenho", os envelopes nem a presença daquele espaço a quem não é, e ignora o que chega dele.

1. Ao abrir o espaço (e depois de saber quem é o outro), cada lado manda "tenho". O "tenho" que chega antes de o
   espaço abrir espera (no máximo 16 espaços esperando; o mais velho sai).
2. Quem recebe um "tenho" responde com o próprio (se ainda não mandou desde que o fio abriu) e manda os envelopes
   que faltam ao outro (§2), em mensagens de até 256 KiB (na banda estreita, uma por envelope). **Atende no máximo um
   "tenho" do outro lado por espaço a cada 30 s:** o que chega antes espera a vez, e só o último fica (um "tenho vazio"
   sem parar não faz o aparelho mandar tudo de novo e de novo). O intervalo vale mesmo quando o fio cai e volta.
3. **O "tenho" não passa do maior envelope do caminho** (na banda estreita, 2048 bytes com o cabeçalho). O que não cabe
   vai em pedaços (tipo 4), os documentos repartidos entre eles; quem recebe junta os pedaços de 0 a `total` − 1 (um
   `i` = 0 ou outro `total` recomeça) e só então atende, como um "tenho" inteiro. O documento que não cabe sozinho num
   pedaço vai só com a fronteira; o que nem assim cabe, e o que passaria de 64 pedaços, fica de fora (o outro manda
   tudo dele: custa banda, nunca dado). Quem recebe ignora o "tenho" (inteiro ou pedaço) maior que o próprio limite.
4. Depois, cada envelope novo vai na hora. Quando o fio cai e volta, a troca recomeça.
5. Mensagem que não fecha (versão, tipo, tamanhos, espaço, pedaço) é ignorada. Por isso um aparelho de antes da X13-6 segue conversando com um de agora: só não
   fala de listas.

### 4.1 O fio cifrado (X13-5)
O fio de bytes entre dois lados que se conhecem pelas chaves, sobre qualquer coisa que leve mensagens inteiras e na ordem. Com o
Servidor Ekfrase é um WebSocket (RFC 6455) em `GET /api/v1/fio`, só com mensagens binárias, sem subprotocolo e sem extensão. O pedido
não leva cookie nem código: **quem entra é o aparelho, pela chave dele**. A cifra é o Noise (revisão 34), sem nada de próprio:
`Noise_XX_25519_ChaChaPoly_SHA256` na primeira vez e `Noise_IK_25519_ChaChaPoly_SHA256` quando o aparelho já guardou a chave do servidor.

**As chaves fixas.** A do aparelho é a X25519 do certificado dele (`cifrar`, `../identidade/README.md` §4), a mesma da caixa de entrada.
A do servidor é um par X25519 que ele sorteia uma vez e guarda no banco. O aparelho guarda a chave do servidor na primeira ligação e
não aceita outra depois (`servidor-mudou`). Quem entra no lugar do servidor justo na primeira vez, sem HTTPS, não é percebido por
aqui: o pareamento por código é da X14. Mesmo esse só veria o que o servidor vê, porque os documentos vão cifrados por dentro.

**A primeira mensagem** de quem começa: `versão (1) = 1 ‖ padrão (1): 1 = XX, 2 = IK ‖ a primeira mensagem do Noise`. O prólogo do Noise é
`"ekfrase/fio" ‖ 0 ‖ versão ‖ padrão`, então mudar esses dois bytes no caminho derruba o aperto de mão.

**O aperto de mão.** As cargas das mensagens do Noise vão vazias, menos a que leva a chave fixa do aparelho (a terceira do XX, a primeira
do IK), que leva os 16 bytes do endereço dele.
1. Quem começa confere a chave do servidor **antes** de mostrar a própria. No XX, com uma chave que não é a guardada, a terceira mensagem
   nem sai.
2. O servidor procura o aparelho por aquele endereço. Ele tem de estar numa conta que não pediu para sair, sem revogação nem "tirar", ser
   da pessoa de agora e ter entrado depois da última troca de senha, e a chave do certificado dele tem de ser a do aperto de mão.
   Senão, o fio fecha com 4401, sem dizer qual das coisas faltou.
3. **Quem escreve a última mensagem do aperto só dá o fio por aberto depois da primeira mensagem de conversa do outro**, que a manda, vazia,
   assim que o aceita. No XX é como o aparelho fica sabendo que o servidor o reconheceu. No IK é o que protege o servidor de uma
   cópia: quem gravou a primeira mensagem de um aparelho pode mandá-la de novo, mas não abre a resposta nem escreve a seguinte.

**A conversa.** Cada mensagem do Noise leva `continua (1) ‖ parte`: 1 = vem mais (a parte não é vazia), 0 = a última. Assim a mensagem de
quem usa o fio pode ser maior que os 65535 bytes do Noise. A mensagem inteira vazia é o "estou aqui": vai depois de 25 s sem mandar
nada e não chega a quem usa. O contador do Noise faz da mensagem repetida, trocada de lugar ou sumida um erro.

**Quando fecha.** Qualquer byte errado fecha o fio, e a conversa recomeça com chaves novas. O WebSocket diz o porquê no código:

| Código | O quê |
|---|---|
| 1000 | fechou por querer, ou o servidor desligou |
| 4400 | fora do formato, ou uma mensagem que não abre |
| 4401 | o outro lado não reconheceu quem fala, também com o fio já aberto (a pessoa saiu, trocou a senha, tirou o aparelho) |
| 4408 | o aperto de mão passou de 10 s, ou 70 s sem ouvir nada |
| 4429 | ligações demais deste aparelho (16): sai a mais antiga |

**Os limites de quem responde** (os números são os do Servidor Ekfrase): nenhuma mensagem do aperto passa de 1024 bytes; até 256 apertos em
andamento, 64 deles do mesmo endereço de rede; até 600 ligações por minuto do mesmo endereço (429 no lugar do 101).

**O IK que não abre** (4400 antes de o fio abrir, porque a chave do servidor é outra): o aparelho tenta o XX uma vez, que diz qual é a chave
de agora, e a regra 1 decide. **Quem cai volta sozinho**, com esperas de 1 s a 5 min, um pouco sorteadas, e na hora quando a internet, a aba ou
a conta voltam. Depois de um 4401, um 4429 ou uma chave trocada, só em 5 min.

**No Ekfrase Desktop** a página do app não abre a rede. Ela faz o aperto de mão e a cifra, e o processo principal leva os bytes, sem ler,
até o fio do servidor escolhido. A página não diz o endereço.

A biblioteca do Noise é a nossa (`packages/transporte/src/noise.ts`), sobre a X25519, o ChaCha20-Poly1305 e o SHA-256 do `@noble`, e conferida
pelos vetores públicos do cacophony e do snow. O porquê está no `CLAUDE.md` do pacote. Os casos em `casos.json` (`fio`) têm as duas
conversas inteiras com as chaves passageiras fixas, uma mensagem em duas partes e as primeiras mensagens que o servidor recusa.

### 4.2 A lista de membros entre dois aparelhos (X13-6)
- Antes do "tenho", cada lado diz onde a sua lista está ("minha lista"), e de novo sempre que ela muda.
- O lado cuja lista tem mais entradas, ou o mesmo número com outro id, manda a dele: as entradas que vêm depois das do outro, se a última do outro está na lista deste no mesmo
  lugar, ou a lista inteira. O conteúdo é o do `membros/<espaço>.json` (§3), com `desde` = quantas entradas ficaram de fora, comprimido em DEFLATE cru (até 16 MiB descomprimido) e
  repartido em mensagens que cabem no caminho.
- Quem recebe junta os pedaços (um `i` = 0 ou outro `total` recomeça), põe na frente as entradas que já tinha e entrega a lista inteira ao app, que a confere. Se a dele valer mais, manda a dele de volta, uma vez.
- Vale a mesma regra do "tenho": só com quem o fio autenticou e é membro do espaço. Quem foi tirado recebe, no fio que já estava
  aberto, a lista que diz isso, e mais nenhuma depois dela.

## 5. As rotas da ponte (`ekfrase.com/api/v1/docs/*`)

O mesmo contrato serve ao Servidor Ekfrase (X13), que não tem o interruptor do §5.2 e responde a todos com `grava: true`. Todas pedem a sessão da conta; os POST pedem o `X-CSRF-Token`.
Respostas `{ok: true, …}` ou `{ok: false, erro}`. **A ponte é uma caixa postal cega:** não tem a chave de documento
nenhuma; confere a forma do envelope (§1 de `../envelopes/`), a assinatura do aparelho (com o `sodium`) e o papel.

### 5.1 O espaço e quem pode
- Um **espaço** tem um nome (`^[A-Za-z0-9_-]{8,64}$`) que **vem da pessoa** (R2e M1): o app sorteia um `sal` de 16
  bytes e o nome é `b64u(SHA-256("ekfrase-espaco" ‖ os 16 bytes do endereço da pessoa ‖ os 16 bytes do sal))`, 43
  letras (o rótulo em UTF-8, o endereço de 32 letras hex lido como bytes; casos em `casos.json`, `espacos`). O app
  guarda o sal com o nome. O espaço nasce no primeiro `docs/enviar` (ou `docs/base`) de uma conta com chaves (sem
  chaves: `antiga` 409), **que leva o `sal`** no corpo; a ponte refaz a conta com a pessoa de agora da conta e, se não
  bate (ou falta o sal), recusa com `espaco-alheio` 403, exista o espaço ou não (quem não é membro não fica sabendo se
  o nome existe). Assim ninguém toma antes o nome que viu passar no pendrive ou no fio. A conta que nasce fica sendo a
  **dona**; depois disso o `sal` não é mais pedido (o app pode mandá-lo sempre). Na versão 1, só a dona é membro: são
  os aparelhos de uma pessoa que se encontram. A lista assinada dos membros (§6.3 da arquitetura) vem com o compartilhar.
- Espaço que não existe, ou de que a conta não é membro: `espaco` 404 (as duas coisas iguais) nas rotas que só leem e
  na presença; nas que fazem nascer (`docs/enviar`, `docs/base`), `espaco-alheio` 403 quando o nome não é o da pessoa.
- **O aparelho do envelope** tem de estar apresentado por uma conta membro, ser da pessoa de agora dela e não estar
  revogado nem tirado (`desconhecido`, `revogado`). A atualização é só de quem pode escrever naquele documento (`dono`,
  `escritor`, `editor`, ou `comentador` em documentos `c.*`; `escritor`/`editor` sem `'*'` não escreve na capa; senão
  `sem-permissao`); a **base** é de quem pode escrever naquele documento (até a ponte 0.28.0, só de `dono` e `editor`; quanto dela vale é o
  aparelho que recebe quem decide, `../envelopes/README.md` §3, regras 4 e 7); a **atualização grande**
  em pedaços (`docs/base` com `tipo: "atualizacao"`, §5.6), de quem escreve ou comenta, com a mesma regra da
  atualização para o documento; a presença, de qualquer
  membro que possa ver o documento. Em espaços `v: 2` com escopos, `docs/mudancas`, `docs/fronteira`, `docs/base` e
  `docs/presenca` filtram fora documentos fora dos escopos da conta (`doc_membros.escopos` / `doc_espacos.escopos_fechados`).
  Só a lista `v: 1` dá acesso amplo a quem não tem escopos (a versão fica em `doc_espacos.lista_v`, da entrada 1): na `v: 2`,
  ou sem lista, escopos que faltam ou não se leem são nenhum escopo, e capítulos fechados que não se leem fecham todos (RA-1/B2).
- **Quem manda** pode ser outro membro (o que trouxe do pendrive): a assinatura é do aparelho que fez.
- **A cadeia:** o mesmo `(documento, aparelho, seq)` com outro id, ou um vizinho que não bate com o `anterior`, é
  `bifurcacao`. Buraco não é erro, mas o `seq` não salta mais de 2²⁴ além do maior daquele aparelho no documento
  (`seq`), para a troca nunca ter de andar até 2³² − 1.
- **Os limites (os números são os da ponte do site; outro servidor pode ter os seus):** até 1000 espaços por conta
  (`espacos` 413, com `maximo`; eram 100 antes da X8: cada história do Writer é um espaço); a cota do espaço (200 MB) e a da conta dona (500 MB, a soma dos espaços dela e das
  bases dela que ainda estão chegando): `cota` 413, com `cota_mb` e `de: "conta"` na da conta; até 256 MB mandados
  por hora por conta (`devagar` 429, com os `segundos` até a hora virar); até 5000 documentos por espaço (o envelope
  de um documento novo: `documentos`). As gravações de uma conta passam uma por vez.

### 5.2 `GET docs/espacos`
`{espacos: [{espaco, papel, criado_em, fim?}], grava, ciclo: 1}`: os espaços de que a conta é membro (`fim: {id, definitivo}` no que
foi apagado, `../ciclo/README.md` §8), e `grava` (X6): se esta conta
pode gravar documentos agora (um servidor pode deixar só uma parte das contas gravar; as outras recebem `fechado` 403 em
`docs/enviar`, `docs/base` e `docs/presenca`). O app só passa a guardar no núcleo quando `grava` é `true`.

### 5.2.1 `POST docs/apagar {espaco}` (X6)
A dona apaga o espaço inteiro: os envelopes, as bases, a presença e os membros vão junto, e a cota volta. `{ok: true}`. Quem
é só membro: `dono` 403; quem não é membro: `espaco` 404. O mesmo nome pode nascer de novo depois (vazio).

### 5.2.2 `POST docs/apagar {espaco, doc}` (X7-1b, ponte 0.18.0)
A dona apaga **um documento** do espaço. Ele some das respostas na hora, com a presença. Desde a ponte 0.25.0, os envelopes, as
bases (e os pedaços delas) e a cota saem 48 h depois (`../ciclo/README.md` §8). O reservado do espaço não se apaga por aqui
(`dados`). `{ok: true}`, também para um documento já apagado ou que o servidor nunca viu. Os erros de quem pede são os do
§5.2.1; o `doc` que não vale: `dados`. **Fica a marca:** daí em diante `docs/enviar` e `docs/base` recusam qualquer
envelope desse documento (`recusado`, motivo `apagado`) e `docs/presenca` responde `apagado` 410, para que um aparelho
atrasado não mande o documento de volta. O nome de um documento apagado nunca volta a valer naquele espaço (o app usa um
id novo: a nota trancada é um documento novo). Quem recebe `apagado` não manda aquele envelope de novo, mas também não o dá
por enviado: a recusa vai ao ciclo de vida do espaço, que pergunta à pessoa (`../ciclo/README.md` §8). As marcas saem
junto com o espaço (§5.2.1). O servidor guarda sempre a marca de um documento que ele tinha; a de um que nunca viu, só
até 100 000 por espaço.

### 5.3 `POST docs/enviar {espaco, sal?, envelopes: [b64u…]}`
De 1 a 200 envelopes (`vazio`, `muitos`), até 4 MiB somados (`grande` 413), a cota do espaço (`cota` 413, com
`cota_mb`). Só **atualizações** e, desde a ponte 0.25.0, o fim, a volta e o ciente (tipos
5 a 7). A base vai por `docs/base` e a presença por `docs/presenca` (`tipo`). Cada envelope até
o `pedaco` do servidor (`grande`). Responde `{resultados: […]}`, um por envelope, na ordem:
`{r: "aceito", id, seq}` (o `seq` do servidor), `{r: "repetido", id, seq}` ou `{r: "recusado", motivo}` com o motivo
`formato`, `tipo`, `grande`, `desconhecido`, `revogado`, `assinatura`, `sem-permissao`, `bifurcacao`, `seq`, `documentos`,
`apagado` (o documento que a dona apagou, §5.2.2) ou `cota` (a cota conferida de novo com o espaço travado). Do ciclo de vida
(`../ciclo/README.md` §8): `fim`, com o id em `fim` (o documento acabou, e isto passa do retrato), e `definitivo` (a volta chegou
depois das 48 h). O fim repetido depois do prazo vem com `definitivo: true`. E os limites da conta (§5.1): `espacos`, `cota`, `devagar`;
e o nome que não é da pessoa (§5.1): `espaco-alheio` 403.

### 5.4 `GET docs/mudancas?espaco=&desde=&limite=`
Os envelopes depois do cursor, na ordem do servidor: `{envelopes: [{seq, b}], cursor, mais, bases, definitivos}`. A página fecha em
500 envelopes (ou `limite`) ou 4 MiB. `bases` = as bases novas no trecho (`{doc, id, aparelho, seq, tamanho, partes}`;
os bytes vêm por `docs/base`). `definitivos` = os fins que passaram das 48 h no trecho, `[{doc, fim}]`, até 1000 por página
(`../ciclo/README.md` §8.1). Uma base e um `definitivo` também andam o cursor. Documentos fora dos escopos da conta (`v: 2`) ficam de
fora, mas o `cursor` continua avançando até o contador atual.
**A atualização grande** (RA-1/M3, ponte 0.23.0; §5.6) vem em `envelopes`, no lugar dela na ordem, **sem `b`**:
`{seq, doc, id, aparelho, aseq, tamanho, partes}`. Os bytes vêm por `GET docs/base` (`doc`, `id`, `parte`), e ela não
pesa nos 4 MiB da página. O aparelho entrega ao documento o que veio antes dela, baixa os pedaços (o SHA-256 do envelope
inteiro igual ao `id`, como a base) e só depois segue; pula a que o resumo dele já tem. O app de antes da 0.23.0 pula a
entrada sem `b`.

### 5.5 `GET docs/fronteira?espaco=&depois=`
O que o servidor tem, para a troca (§2): `{docs: [{doc, aparelhos: [{aparelho, ate, n, podou?, seqs?}], bases}], mais, depois,
cursor, pedaco, envelopes_por_pedido, bytes_por_pedido, ciclo: 1, poda: 1}`; `poda: 1` = este servidor tem o `docs/podar` e aceita a base de
quem só escreve (§5.12); o documento com um fim que passou das 48 h traz também
`definitivo: [ids]`. **Em páginas por documento** (R2e M6): os documentos vêm em
ordem de bytes do nome, só os depois de `depois` (vazio = desde o começo; um nome que não vale: `dados`), até 200 por
página ou até a página passar de 20 000 números listados em `seqs` (o primeiro documento vai sempre inteiro; os
números de outro servidor podem ser outros). `mais: true` = há outra página: o app pede de novo com `depois` = o
`depois` da resposta (o último documento dela) e só faz a troca com todas as páginas juntas. `ate` = o maior `seq` daquele aparelho no documento; `n` = quantos (as bases
que valem contam); `seqs` = a lista, quando falta algum no meio (até 2000; acima, o aparelho manda tudo de novo). `podou` (X13-7) = até que
número aquele aparelho podou a própria cadeia: de 1 a `podou` conta como presente, no `n` também, e não vai nos `seqs`.
`bases` = as bases que valem no documento, uma por aparelho (`[{id, aparelho, seq, tamanho, partes}]`): a de agora de
cada aparelho que ainda é de uma conta membro, sem revogação nem "tirar". A que já podou vale também depois que a conta sai do espaço ou é
excluída, porque é a única cópia do que cobre. Uma base que saiu não conta mais. `pedaco` = o maior pedaço e a maior
atualização que este servidor aceita (1 MiB, ou menos se o `max_allowed_packet` do banco for menor).
Para virar um resumo (por intervalos, §2): com `n = ate`, a fronteira é `ate`; com `seqs`, a fronteira é o começo sem
buraco e o resto que falta são lacunas; sem `seqs` (ou com mais números do que `n`), uma lacuna de 1 a `ate` (o
servidor "não tem" nada daquele aparelho). A entrada que não fecha, ou com `n` acima de 2²⁴, fica de fora do resumo:
o aparelho manda tudo daquele aparelho de novo, e o repetido não faz mal (casos em `casos.json`, `fronteira`).

### 5.6 `POST docs/base {espaco, sal?, id, parte, partes, b}` e `GET docs/base?espaco=&doc=[&id=&parte=]`
A base vai **em pedaços** (`partes` de 1 a 64, cada pedaço até `pedaco`; `id` = o id do envelope inteiro). Enquanto
falta pedaço: `{completa: false}`. Com o último, o envelope inteiro tem de ter o SHA-256 `id` e passa pela conferência
de um envelope, com o tipo base: `{completa: true, r: "aceito" | "repetido", id}` ou `{completa: true, r: "recusado",
motivo}` (também `seq`, `documentos`, `apagado` e `cota`, como em §5.3). **Uma base por documento e por aparelho:** ela passa a
ser a base daquele aparelho no documento, e só os pedaços da de antes **do mesmo aparelho** saem (a de outro aparelho
fica: a mudança grande que só ela tem não se perde). **O pedaço de uma base já guardada não muda:** o igual é
`{completa: true, r: "repetido"}`, outro é `recusado` `formato`, e a base continua inteira. Os pedaços de uma base
que ainda não terminou contam para a conta que os mandou: até 2 bases e 64 MiB (`cota` 413, com `de: "transito"`), e
somem em um dia. Quem não escreve: `sem-permissao` 403. O `sal` como em §5.3 (a base também faz o espaço nascer).
O GET sem `parte` diz as bases que valem do documento (`{bases: [{id, aparelho, seq, tamanho, partes}]}`); com `id` e
`parte`, `{b}` (`parte` 404; o `id` de uma base que não vale também).
**Quando o aparelho faz uma base sozinho:** quando uma mudança passa do `pedaco` (a base cobre a mudança). Quem
não tem um pedaço da cadeia coberto pela base do servidor baixa a base.
**A base feita sem a nuvem** (sem internet, ou antes de o espaço nascer aqui) sobe na troca seguinte: de cada documento, a mais
nova deste aparelho, se a `docs/fronteira` não lista uma dele com o `seq` igual ou maior.
**A atualização grande em pedaços** (RA-1/M3, ponte 0.23.0): quem não faz a base inteira (`escritor`, `comentador`) manda a
própria mudança grande pela mesma rota, com `tipo: "atualizacao"` no corpo (sem `tipo`, ou com `"base"`, é a base de
sempre; outro valor: `dados`). Os pedaços são os mesmos (`partes`, `pedaco`, o SHA-256 `id`, os limites do trânsito);
com o último, o envelope tem de ser uma atualização (a base mandada assim é `recusado` `tipo`, e vice-versa) e passa pela
conferência de `docs/enviar` (cadeia, `bifurcacao`, `seq`, `documentos`, `apagado`, `cota`): `{completa: true, r:
"aceito", id, seq}` (o `seq` do servidor, como em §5.3) ou `repetido`/`recusado`. Ela entra na cadeia do aparelho como
qualquer atualização, com os bytes guardados nos pedaços (não vira base); a faxina e a conta do trânsito não a tocam, e
ela sai com o documento (§5.2.2) ou com o espaço. O GET com `id` e `parte` serve os pedaços dela também.
**O aparelho:** com uma mudança maior que o `pedaco`, tenta a base primeiro (quem pode); se não fez base, manda a
própria mudança em pedaços. Se o servidor recusa (o de antes da 0.23.0 responde `sem-permissao` 403), o aparelho guarda a
mudança e avisa (`naoSubiram` no progresso da ponte; no Writer, "uma mudança grande não subiu"); não tenta de novo a
cada troca, só quando o espaço abre de novo.
**Como o aparelho baixa uma base** (R2e B1): só com `partes` de 1 a 64; o envelope inteiro até o maior envelope (32 MiB
+ 64 KiB), e o SHA-256 dele igual ao `id` antes de entregar ao documento. Cada base é baixada **uma vez por espaço**:
a que o documento recusa (o aparelho que a fez foi revogado, falta a chave) ou que veio errada não desce de novo a cada
troca. Só a falha de rede no meio tenta de novo.
**Qual base primeiro** (X4c-3, R2e A4): entre as bases que cobrem o que falta, descem primeiro as dos aparelhos da
própria pessoa (este e os que o app diz que são dela), depois as dos outros, cada grupo na ordem em que veio. O servidor
guarda a base de qualquer um que escreve. De quem não faz a inteira, e da base que traz de um terceiro mais do que este aparelho já tem, entra
só a parte do autor (`../envelopes/README.md` §3, regras 4 e 7). Por isso começar pela própria pessoa: a base dela entra na hora, e o que vem
depois se apoia nela.

### 5.7 `POST docs/presenca {espaco, envelope}` e `GET docs/presenca?espaco=`
O aviso de presença (até 16 KiB) vale 30 s: `{vale: 30}`; o GET devolve os que valem, `{presenca: [{doc, aparelho,
b}]}` (até 500). Cada aparelho fica em até 10 documentos ao mesmo tempo (o 11º: `muitos` 429, até um vencer). Erros:
`formato`, `tipo` (400), os do aparelho (403) e `apagado` (410: o documento que a dona apagou, §5.2.2) ou `fim` (410, com o id: o documento
acabou, `../ciclo/README.md` §8).

### 5.8 Como o app usa (as consultas curtas)
A aba líder faz a troca ao abrir (e quando a ligação volta); se o servidor tem o que falta aqui num documento que o
aparelho conhece, lê tudo de novo desde o cursor 0. Conta também o documento que o app já lista e que ainda está vazio aqui:
o envelope que chegou cedo (de quem ainda não estava na lista de membros, ou de um capítulo antes da história) foi recusado
e o cursor já passou por ele. Para saber se tudo o que é daqui já subiu, a base de um aparelho vale por tudo o que ele fez
antes dela: o servidor guarda só a mais nova de cada aparelho, e o número da que saiu fica faltando na fronteira. Depois, `docs/mudancas` a cada 2 s quando há mais alguém no espaço
(a presença) e a cada 20 s sozinho; a presença vai no máximo a cada 5 s. O cursor fica guardado por aparelho e espaço.

### 5.9 A lista de membros: `GET docs/membros?espaco=`, `POST docs/membros {espaco, entrada}`, `POST docs/convite {espaco, n, segredo}` (X6b/X9)
A lista em si (as entradas `v: 1` e `v: 2`, as regras, o link): `../membros/README.md`. **Ela manda em quem é membro:** o `aceita` põe a
conta de quem entrou com o papel (e `escopos` na `v: 2`) do convite, o `papel` muda, o `sai` (dono) ou `sair` (próprio membro, `v: 2`) tira (e a presença dela no espaço some), e `escopo` (`v: 2`) atualiza os capítulos fechados do espaço; as rotas
de antes (§5.1) seguem o papel e os escopos de cada conta.
- `GET docs/membros?espaco=` (só membros; os outros, `espaco` 404): `{registro: [entradas em ordem], aparelhos:
  [{certificado, revogacao}], declaracoes: [a última declaração de caixa de cada pessoa], nomes: {endereço da pessoa:
  nome da conta}, papel}`. Os aparelhos e as declarações são das pessoas que aparecem na lista (o dono, os membros e quem
  saiu); sem lista, só os do dono. O app confere tudo (o certificado pela pessoa da lista, a declaração pela assinatura).
  **Os nomes (B7-2, ponte 0.24.0; DEC-P097):** numa lista `v: 2`, quem é `comentador` ou `leitor` não recebe em `nomes` os
  outros comentadores e leitores, nem os que saíram com esses papéis (o próprio nome vem). O registro, os aparelhos e as
  declarações vão inteiros. O app mostra o que falta como o papel, sem nome. Na `v: 1`, todos os nomes, como antes.
- `POST docs/membros {espaco, entrada}`: a entrada seguinte, conferida como em `../membros/README.md` §2, §3 e §6.7.
  `{n, id}`. Erros: `formato`, `certificado`, `assinatura` (400); `aparelho` 403 (o aparelho não é desta conta, ou
  foi revogado ou tirado); `quem` 403 (as ações do dono por outra conta que não é administrador da lista, B7; o que toca
  um administrador por outro administrador; o `aceita` de quem já é membro); `regra` 403;
  `ordem` 409 (com o `n` da última: outro aparelho escreveu antes; leia de novo e assine outra vez); `muitas` 413 (1000
  entradas, ou os marcos da lista passando de 4 MiB, com `bytes`); `espaco` 404; `fechado` 403 (o interruptor, §5.2).
  **Na ação `marco` (X13-6, ponte 0.26.0):** se o servidor guarda, de uma cadeia que o marco conta, um envelope que passa da linha dela, `atrasado` 409 com `linhas`, no formato
  do marco (`../membros/README.md` §8.1), e nada muda. Aceito, o servidor apaga os envelopes e as bases que passam dele, com os pedaços, e a cota da conta dona volta. Um
  fim apagado assim deixa de valer, e uma volta apagada devolve o documento à lixeira, com 48 horas contadas de novo.
- `POST docs/membros {espaco, registro: [as entradas]}` (X13-6): **a lista inteira**, que um membro leva quando a dele vale mais do que a do servidor (`../membros/README.md` §9). Só a conta
  que é membro na lista guardada (`espaco` 404). O servidor confere as entradas que não tinha, corta a lista na primeira entrada de um convite
  vencido por que ninguém responde (`../membros/README.md` §9.4) e escolhe o ramo. `{ficou: 'nova' | 'guardada', n, id}`, com a última entrada da lista que ficou;
  com `nova`, os membros, os escopos e os capítulos fechados do espaço passam a ser os dela, e o que passa dos marcos sai. Erros: `dados` 400 (vazia, ou não é uma lista);
  `muitas` 413; `formato`, `certificado`, `assinatura` 400, `ordem` 409, `quem` e `regra` 403, da primeira entrada que não cabe; `aparelho` 403 (uma entrada nova de aparelho revogado ou tirado); `quem` 403 também quando a pessoa
  dona não é a da conta dona do espaço; `bloqueado` 429 (30 por hora por conta).
- `POST docs/convite {espaco, n, segredo}` (qualquer conta): o convite `n` ainda vale e o segredo bate → `{dono: a
  entrada 1, convite: a entrada n, ultimo: {n, id}, nome: o nome da conta dona, membro: o papel desta conta ou null}`.
  Senão (o espaço que não existe também) `convite` 404.

### 5.10 O que o servidor oferece: o campo `servicos` (X13-4)
Um servidor pode ter só uma parte das rotas. O que tem só uma parte diz qual em `servicos`, uma lista de textos que vai nas respostas de `GET saude`,
`GET escrita/servidor` e `GET conta/eu`. Cada item é uma rota (`avatar`) ou o começo dela até uma barra (`docs` vale para `docs/enviar` e todas as
outras `docs/…`). O Servidor Ekfrase manda `["saude", "conta", "chaves", "docs", "fio", "no", "rede", "escrita/servidor", "escrita/migracao", "avatar", "inventario"]`.
Com `fio` na lista, o app abre o fio cifrado (§4.1); sem ele, ou se o fio não abre, segue pelas consultas curtas (§5.8).
- **Sem o campo, o servidor oferece tudo.** É o caso da ponte do ekfrase.com.
- O app esconde o que não está na lista e não faz o pedido. O que a pessoa escreveu e ainda não saiu (um feedback guardado sem internet) continua
  guardado no aparelho.
- Quem recebe a lista ignora os itens que não conhece.
- `GET no` (X13-7, sem sessão): `{ok: true, descritor}`, o papel assinado em que o servidor diz quem é (`../nos/README.md`). A ponte do ekfrase.com não
  tem essa rota.

### 5.11 Ao vivo: os recados dentro do fio (X13-5)
Cada mensagem do fio (§4.1) é um recado: `tipo (1) ‖ JSON em UTF-8`.

| tipo | quem manda | o JSON |
|---|---|---|
| 1 `pedido` | o app | `{n, metodo, rota, corpo?}`: `GET` ou `POST`, e a rota com a busca (`docs/mudancas?espaco=…&desde=3`) |
| 2 `resposta` | o servidor | `{n, status, corpo}`: o mesmo `n`, com o status e o corpo que o HTTP daria |
| 3 `ouvir` | o app | `{espacos}`: a lista inteira do que quer ouvir (até 1000); a de antes deixa de valer |
| 4 `mudou` | o servidor | `{espaco}`: há o que ler em `docs/mudancas` |
| 5 `presenca` | o servidor | `{espaco, b}`: um envelope de presença que acabou de chegar, em b64u |
| 6 `lista` | o servidor | `{espaco}` (X13-8): a lista de membros do espaço mudou, e há o que ler em `docs/membros` |

- **Pelo fio só vão as rotas dos documentos:** `docs/espacos`, `docs/enviar`, `docs/mudancas`, `docs/fronteira`, `docs/base`, `docs/presenca`,
  `docs/podar` e, desde a X13-8, `docs/membros` e `docs/aparelhos` (§5.13), com as mesmas regras do HTTP. As outras dão `rota` 404 e continuam no HTTP, com a sessão e o CSRF. Um pedido inteiro vai até 8 MiB e 4 KiB,
  e uma resposta até 32 MiB.
- **O `mudou` não diz o quê**, só o espaço, e vários se juntam num só. Vai a quem ouve o espaço **e pode ver algum dos documentos que
  mudaram**: quem não vê um capítulo fechado não fica sabendo que alguém escreve nele. O fio por onde a mudança veio não recebe o seu próprio
  aviso. Ouvir um espaço de que não se é membro, ou que ainda não nasceu, não dá erro nem conta nada.
- **O `lista` vai a quem ouve o espaço e está na lista nova ou estava na de antes:** quem acabou de sair também fica sabendo. Quem recebe lê a lista de novo, e o servidor
  confere a permissão nessa leitura. O app de antes da X13-8 ignora o recado.
- **A presença vai com o envelope**, a todos os que a podem ver menos o aparelho dela. Com mais de 256 KiB esperando para sair, ela se perde (vem
  outra logo) e o `mudou` espera.
- **O aparelho se confere de novo** a cada pedido, a cada aviso e depois de tudo o que mexe em conta e chaves. Se já não pode estar ali, o fio
  fecha com 4401.
- O recado que não se entende (tipo, JSON, campos) é ignorado, dos dois lados. Os casos estão em `casos.json` (`recados`).

**Como o app usa.** Assim que o fio abre, o app diz o que ouve e só então lê: o que mudar durante a leitura já vira aviso. Com o fio aberto não há
consultas curtas. O app lê quando chega um `mudou`, e confere tudo a cada 5 minutos, para o caso de um aviso perdido. A presença vai no máximo a
cada 200 ms, e a última posição sempre vai. O fio que cai no meio de um pedido não diz se ele chegou, então o app o repete pelo HTTP: os pedidos
`docs/*` podem ser repetidos (o envelope que já está lá é `repetido`). Se o servidor não responde em 20 s, sem nada andando no fio, o app o fecha e
segue pelo HTTP. Como a sessão do HTTP cairia sem uso, o app faz um `GET conta/eu` a cada 30 minutos.

### 5.12 `POST docs/podar {espaco, doc, base, sai}` (X13-7, ponte 0.28.0)
O aparelho da sessão pede para apagar as mudanças **dele** que a base de agora dele cobre (`../envelopes/README.md` §3.1). `base` = o id dela; `sai` =
de 1 a 1000 intervalos `[de, até]`, em ordem, sem se tocar, todos abaixo do `seq` da base. Resposta: `{podou}`, o número logo antes da base.
- O servidor confere que todo número de 1 até a base está no `sai` ou guardado ali. Então apaga as mudanças citadas, com os pedaços das grandes, e
  devolve a cota. O fim, a volta e o ciente citados ficam.
- Pedir de novo o mesmo dá a mesma resposta. A base seguinte do mesmo aparelho herda o `podou` da anterior.
- Erros: `dados` 400 (também o documento reservado do espaço), `espaco` 404, `aparelho` 403 (a sessão sem aparelho, ou com um revogado ou tirado), `base` 409
  (não é a base de agora deste aparelho), `falta` 409 (há um número que não está no pedido nem aqui) e `fim` 409 (o documento acabou: o que ele tinha
  fica inteiro até as 48 h). Em todos eles nada muda, e o app deixa para a próxima troca.
- O app só pede a um servidor que disse `poda: 1` na `docs/fronteira`, e lembra disso no aparelho. Depois de podar, um envelope antigo que outro aparelho
  mande de novo é `repetido`, porque está coberto.

### 5.13 O servidor da rede, ao lado do servidor da conta (X13-8)
Uma casa ou uma escola pode ter um Servidor Ekfrase, e a pessoa continua com a conta que já tem no ekfrase.com. Os documentos vão aos dois. Sem internet, os
computadores da mesma rede seguem juntos por esse servidor, e quando ela volta cada aparelho manda à nuvem o que falta lá. O servidor da rede não recebe
senha, e-mail nem cookie. Ele reconhece os aparelhos pela chave.

**Quem é o servidor.** O aparelho lê o descritor (`GET no`, `../nos/README.md`), confere a assinatura e guarda o endereço que sai da chave e a chave do fio. Daí em diante só essa chave
serve, em qualquer endereço de rede. A primeira leitura do descritor é confiança na primeira vez, como no §4.1. O pareamento por QR é da X14.

**O balcão: `GET rede/entrar`.** Um WebSocket com o mesmo aperto de mão do §4.1, sempre no IK, que aceita um aparelho desconhecido. O pedido vai por
dentro da cifra porque leva o código do servidor, que não deve andar à vista na rede. Pelo balcão passa um recado só, de até 512 KiB e em até 10 s:

`POST rede/entrar {codigo?, caixa, aparelhos: [{certificado, revogacao}]}`
- `caixa`: a declaração da chave de caixa mais nova que o aparelho conhece da pessoa. `aparelhos`: de 1 a 200, com o de quem fala entre eles, cada um com a
  revogação ou `null`.
- O servidor confere o certificado de quem fala, com a prova de posse, e que o endereço e a chave são os do aperto de mão. Os outros certificados precisam ser da mesma
  pessoa, e o que não confere fica de fora sem derrubar o pedido.
- **A pessoa nova precisa do código** (`codigo_servidor` 403). O sem código não conta como tentativa errada: é o app perguntando se já o conhecem. A pessoa que o servidor já conhece traz
  aparelhos, revogações e a chave de caixa nova sem o código, porque foi ela que assinou tudo.
- Resposta: `{nova, aparelhos}` (se a pessoa entrou agora, e quantos aparelhos dela valem ali). Erros: `chaves` 400; `revogado` 409 (o aparelho saiu da conta, também de uma já excluída ali, ou a pessoa foi trocada por outra);
  `conta_daqui` 409 (a pessoa tem naquele servidor uma conta com senha, e por aqui um aparelho passaria por cima dela); `bloqueado` 429 (600 por hora por IP, e os
  limites do código e de criar conta).
- Passando de 30 aparelhos, saem primeiro os que o pedido não trouxe, do que não aparece há mais tempo ao mais novo. O que ainda é da pessoa volta quando se apresentar.
- A conta feita assim não entra com senha nem troca a senha pelo kit. A pessoa pode dar a ela uma senha, com o pacote do `conta/criar` (`../identidade/README.md` §18). Uma conta com senha também pode virar uma destas, quando a pessoa passa
  a outro servidor (`conta/mudar`, §19 de lá).

**`GET docs/aparelhos`** (também pelo fio): `{aparelhos: [{certificado, revogacao}]}`, até 200, só os da pessoa de quem pergunta. Sem a internet, é por aqui que um
aparelho aceita o que outro, novo na conta, escreveu. Quem recebe confere a assinatura da pessoa em cada um.

**O que muda no caminho `rede`:**
- Não há HTTP no lugar do fio que caiu. Sem o fio, o caminho está fora (`sem-ligacao`).
- O cursor e a lembrança de que o servidor sabe podar são de cada servidor (`ekfrase.docs.cursor:<aparelho>:<espaço>:<nó>` e `ekfrase.docs.poda:<aparelho>:<nó>`). Os da nuvem seguem sem o `<nó>`.
- **A base de outro aparelho também sobe**, quando este servidor não tem as mudanças que ela cobre: o autor pode tê-la mandado só ao outro, que podou o resto.
- **Quem decide o que acabou é a nuvem.** O `definitivo` e as recusas `definitivo` e `apagado` do servidor da rede não valem: ele pode ter recebido o fim noutra hora, e a volta nunca. O
  app também não manda `docs/apagar` a ele.
- **A lista de membros** ele só conhece pelos aparelhos. A cada volta em que ela pode ter mudado, o app compara a última entrada das duas: a que falta aqui passa pela
  conferência do app, e a que falta lá sobe inteira (`docs/membros {espaco, registro}`).
- **Um espaço só nasce ali pela conta dona.** O de um dono que não usa aquele servidor dá `espaco-alheio`, e o app mostra `nao-e-dali`. O que um coautor desconhecido daquele servidor escreveu
  também é recusado por ele. Quando a pessoa entra no servidor, passa a ser membro dos espaços cuja lista já a tinha.

**O que isto não resolve.** O servidor da rede não fica sabendo quando um aparelho sai da conta: isso chega com o próximo aparelho dela que tenha visto a revogação. Até lá, o que saiu ainda lê ali. O mesmo vale para quem recomeçou no
ekfrase.com com uma pessoa nova: o servidor da rede segue reconhecendo a de antes até o dono de cada espaço a tirar da lista. O que o aparelho revogado escrever depois disso os outros aparelhos recusam assim que souberem.

## 6. O que vem depois
- O pareamento do servidor por código ou QR (X14), que tira a confiança na primeira vez do §4.1.
- O ao vivo no Writer OS e na casca antiga do Writer, que seguem pelas consultas curtas: a página deles também não abre a rede, e o processo
  principal ainda não leva o fio.
- O convite para uma pessoa pela caixa de entrada, sem link (X9).
- `blobs/*`: os arquivos grandes, cifrados e em pedaços.
