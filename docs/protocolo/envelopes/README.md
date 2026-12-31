<!-- SPDX-License-Identifier: MPL-2.0 -->
# O envelope dos documentos (versão 1)

A especificação do que viaja de um documento do núcleo Ekfrase (`docs/ARQUITETURA.md` §6.4 e §6.5): cada mudança Yjs,
cada base e cada aviso de presença. A implementação de referência é `packages/sincronia` (`src/envelope.ts`); os casos
de conformidade estão em `envelopes.json` (lidos por `tests/sincronia-conformidade.test.ts`). As peças criptográficas
são as da identidade (`../identidade/README.md`): a assinatura com contexto (§2) e a chave de documento por época (§7).
Como eles andam (a nuvem, o pendrive, o fio entre dois aparelhos): `../transporte/README.md`.

Convenções: `‖` é juntar bytes; números em **big-endian**; **b64u** é base64url sem `=` e canônico; **hex** minúsculo.

## 1. Os bytes

| Campo | Bytes | O quê |
|---|---|---|
| `v` | 1 | a versão do envelope: `1` |
| `tipo` | 1 | `1` atualização, `2` base, `3` membros (reservado: ainda se recusa), `4` presença, `5` fim, `6` volta, `7` ciente (o ciclo de vida, `../ciclo/README.md`); outro valor = recusa |
| `n` | 1 | o tamanho do id do documento |
| `doc` | n | o id do documento em ASCII, `^[A-Za-z0-9._-]{1,128}$` (o UUID v7 do app) |
| `época` | 4 | a época da chave do documento |
| `aparelho` | 16 | o endereço do aparelho que fez (as 32 letras hex do endereço, em bytes) |
| `seq` | 4 | o lugar na cadeia do aparelho neste documento: 1, 2, 3…; `0` na presença |
| `anterior` | 32 | o SHA-256 do envelope `seq − 1` deste aparelho, inteiro; 32 zeros quando `seq` ≤ 1 |
| `m` | 4 | o tamanho do corpo |
| `corpo` | m | nos tipos 1 a 4, só o **cifrado**: `nonce (24) ‖ XChaCha20-Poly1305` (no mínimo 40 bytes); nos tipos 5 a 7, uma parte em claro que o servidor lê (`../ciclo/README.md` §2) seguida do cifrado |
| `assinatura` | 64 | Ed25519 do aparelho |

- **O cabeçalho** são os campos de `v` a `anterior`. **O assinado** é tudo antes da `assinatura` (o cabeçalho, `m` e o
  corpo).
- **A assinatura:** a da identidade §2 com o contexto `envelope-doc` sobre o assinado, com a chave de assinar do
  `aparelho` (que quem recebe conhece pelo certificado do aparelho, identidade §4). O servidor confere só isto: ele não
  tem a chave do documento.
- **O cifrado:** `cifrarComChave` da identidade §7 com a chave da `época` do `doc` e o **cabeçalho como dado associado**
  (a identidade já junta o documento e a época por conta própria).
- **O id** de um envelope é `b64u(SHA-256(envelope inteiro))`. O `anterior` são esses mesmos 32 bytes.
- **Recusa de formato** (antes de qualquer conta): versão ou tipo desconhecidos; `doc` fora do padrão ou não UTF-8;
  presença com `seq` ≠ 0 ou outro tipo com `seq` = 0; `seq` ≤ 1 com `anterior` que não é zero, ou `seq` > 1 com
  `anterior` zero; `m` < 40; nos tipos 5 a 7, a parte em claro que não fecha ou que deixa menos de 40 bytes para o cifrado;
  um tipo de 1 a 4 num documento reservado (`_espaco.<espaço>`, `../ciclo/README.md` §1); os tamanhos que não fecham exatamente com o fim; mais de 32 MiB + 64 KiB.

## 2. O conteúdo (por dentro do cifrado)

`formato (1) ‖ tamanho (4) ‖ dados`, em que `tamanho` é o dos dados **depois** de descomprimir:
- `formato 0`: os dados crus (então `tamanho` = o que sobra);
- `formato 1`: DEFLATE cru (RFC 1951). Quem lê descomprime **no máximo** `tamanho + 1` bytes e recusa se não der
  exatamente `tamanho` (nada de "bomba"). Quem escreve só comprime a partir de 64 bytes, e só quando fica menor.
- `tamanho` ≤ 32 MiB.

O que são os dados, por tipo (a **sessão** são 8 bytes que o aparelho sorteia cada vez que abre o documento; §2.1):
- **atualização:** `s (1) ‖ s × sessão (8) ‖ mudança`, em que a mudança é um update v1 do Yjs (`Y.encodeStateAsUpdate`/
  `Y.mergeUpdates`) e as sessões são as do aparelho cujos clientes a mudança traz (em geral uma; nenhuma numa mudança
  que só apaga). Sessão repetida = recusa (`conteudo`). `s` vai até 254: o 255 é a atualização que adota (§2.2).
- **base:** `k (2) ‖ k × (aparelho 16 ‖ seq 4 ‖ id 32) ‖ a (1) ‖ a × id (32) ‖ c (4) ‖ c × (aparelho 16 ‖ sessão 8) ‖ estado`:
  - os **marcos** (`k`): para cada aparelho, até onde a base cobre a cadeia dele (a última `seq` sem buraco e o id
    dela); um aparelho no máximo uma vez, `seq` ≥ 1, id que não é zero;
  - os **apoios** (`a`): os ids das bases cuja cobertura esta copiou (sem repetir, nenhum zero). Se uma delas deixar de
    valer, os marcos que vieram dela também caem (§3, regra 8);
  - os **vínculos** (`c`): de que aparelho e sessão é cada cliente do Yjs que o estado traz. Os clientes calculados
    (§2.1) têm de ser **exatamente** os do estado, sem repetir;
  - o **estado**: o documento inteiro (um update Yjs).
- **presença:** `sessão (8) ‖ aviso`, em que o aviso é um update do `y-protocols/awareness` só com o cliente da sessão.
- **fim, volta e ciente:** `../ciclo/README.md` §2.

### 2.1 O cliente do Yjs (`clienteDe`)
Cada `clientID` do Yjs é calculado, não sorteado: quem recebe refaz a conta e sabe de que aparelho ele é.
- `cliente = u32 big-endian dos 4 primeiros bytes de SHA-256(utf8("ekfrase/cliente/v1") ‖ 0x00 ‖ aparelho (16 bytes) ‖
  sessão (8 bytes) ‖ utf8(doc))`.
- O aparelho sorteia uma sessão nova a cada vez que abre o documento (duas abas, duas sessões; nunca o mesmo cliente
  em dois lugares, que o Yjs não aguenta).
- Para usar o cliente de outro aparelho, alguém teria de achar uma sessão que dê o mesmo número (uns 4 bilhões de
  tentativas), e mesmo assim é recusado onde o verdadeiro chegou antes (§3, regra 6).
- Casos: `envelopes.json` (`cliente`: a sessão `0011223344556677` com o aparelho e o documento do arquivo).

### 2.2 A atualização que adota (X13-6, 26/12/2026)
Quando alguém sai de um espaço, o marco dele diz até onde vale o que escreveu (`../membros/README.md` §8). Um aparelho pode já ter juntado ao
documento algo que passa do marco, e outros podem ter escrito em cima. Tirar essas mudanças deixaria o que veio depois sem onde se apoiar. Então
quem continua e escreve no documento as **adota**: faz uma atualização própria, com os envelopes de quem saiu dentro.

- **O conteúdo:** `0xff ‖ n (2) ‖ n × (tamanho (4) ‖ envelope)`, com `n` ≥ 1 e nenhum byte sobrando. Cada envelope vai inteiro, como saiu do aparelho de quem o fez.
- **Quem recebe** confere o envelope de fora como qualquer atualização, e cada um dos de dentro como se tivesse chegado sozinho, **menos o marco**: ele é deste
  documento, é uma atualização, não é do próprio aparelho que adota, o aparelho dele é conhecido e não está revogado, a assinatura bate, a pessoa tinha papel de escrever na
  época dele, a chave existe, abre, e os clientes são os das sessões (§3, regras 2 a 6). Um que falha recusa a adoção inteira, com o motivo dele. Uma adoção dentro de outra
  é `conteudo`.
- As mudanças entram com os clientes de quem as escreveu, e o envelope que passa a guardá-las é o de quem adotou. As Alterações mostram o aparelho de quem adotou.
- **Só o que é texto se adota.** As bases, os fins, as voltas e os cientes que passam do marco saem sem adoção.
- **Quem faz:** o aparelho que escreve no documento, ao receber o marco e ao abrir o espaço. Dois que adotam o mesmo não repetem nada, porque o Yjs junta mudanças iguais.
  Quem só lê refaz o estado guardado sem os envelopes que passam. Se algum dos que ficam não abre mais neste aparelho, ele não mexe em nada.
- Depois disso, os envelopes que passavam do marco saem do armazém.

Um membro que continua sempre pôde escrever no documento o que quisesse. A adoção não lhe dá poder novo, e a assinatura de quem escreveu continua dentro dela.

## 3. As regras de quem recebe (o `Documento`)
Na ordem; a primeira que falha dá o motivo.
1. Lê (§1) → `formato`; confere que o `doc` é o documento aberto → `outro-documento`; o tipo `membros` ainda se
   recusa → `tipo`.
2. O aparelho tem que estar apresentado por uma pessoa e **não revogado** por ela (identidade §4); senão recusa
   (`desconhecido`, `revogado`). O revogado também perde a cobertura das bases dele (regra 8).
3. A assinatura (§1); senão `assinatura`.
4. O papel da pessoa no documento **na época do envelope** (quem saiu de um espaço vale no que escreveu antes de sair;
   `../membros/README.md` §4): a atualização só de quem escreve naquele documento (o comentador, só nos de comentários);
   a base também (X13-7; antes, só do dono e do editor), mas **a base inteira só vale do dono e do editor** (na lista `v: 2`, do dono e do
   administrador): da base dos outros entra só a parte do próprio autor (regra 7); a presença de
   qualquer membro; o fim, a volta e o ciente pela tabela de `../ciclo/README.md` §3. Senão `sem-permissao`. Logo depois, o
   documento que acabou: a presença, e a atualização ou a base além do retrato do fim, são `fim` (`../ciclo/README.md` §3).
   **Entre os dois, o marco da saída (X13-6):** o envelope de quem saiu do espaço, ou de quem ficou de fora de um capítulo fechado, que passa do limite dele
   (`../membros/README.md` §8.3) é `marco`, em qualquer época. O que já estava aqui, igual, continua `repetido`. A presença de quem tem limite é sempre `marco`.
5. A chave da época; sem ela, `sem-chave` (o envelope pode voltar depois que a chave chegar). Não abre: `decifrar`.
   O conteúdo (§2) que não fecha, ou o update Yjs que não se lê, é `conteudo`.
6. **Os clientes do Yjs (§2.1).** Na atualização, os clientes que a mudança traz são exatamente os que as sessões
   calculam com o aparelho do envelope; na presença, o único cliente do aviso é o da sessão; na base, os do estado são
   exatamente os dos vínculos. Cada cliente fica guardado com o aparelho dele no primeiro envelope aceito (a presença
   aceita também guarda); depois disso, o mesmo cliente vindo de outro aparelho é `cliente-alheio`. O cliente do
   próprio documento aberto aqui é sempre deste aparelho.
7. **A base em parte (X13-7).** Cada aparelho responde pela própria cadeia. A base não pode adiantar o que outro aparelho escreveu: para cada
   cliente de outro aparelho (não o autor) que este aparelho **já conhece** (tem envelope ou cliente dele guardado), a base não pode trazer
   mais do que o vetor de estado daqui. Se traz, ou se o autor só escreve (regra 4), entra **só a parte do autor**: os clientes dele, com os
   vínculos deles, e o marco da cadeia dele. A base de quem pode fazer a inteira completa-se sozinha quando os envelopes que faltam chegam.
   Quem chega novo (não conhece aquele aparelho) aceita a inteira na hora. Também não se espera por um aparelho revogado, nem por um que tem
   um marco (`../membros/README.md` §8): deles não chega mais nada. (Até a X13-7 a base adiantada era o motivo `cedo` e ficava inteira de
   fora. Com a poda, isso esconderia o texto do autor, porque as mudanças dele já não estão no servidor.) A base também
   não fala da cadeia do próprio autor além do envelope de antes dela (o marco dele é no máximo `seq − 1`, com o id do
   `anterior`); senão, `conteudo`.
8. **A cadeia e as bases.**
   - O mesmo `(aparelho, seq)` com outro id, ou um `anterior` que não bate com o vizinho já guardado, é `bifurcacao`:
     o aparelho assinou duas histórias. A segunda fica de fora, os dois envelopes ficam guardados como **prova** e as
     bases desse aparelho deixam de cobrir (ele fica "sem cobertura", como o revogado).
   - A base cujo marco contradiz um envelope já guardado (outro id naquele lugar, ou o seguinte com outro `anterior`)
     é `bifurcacao`, com a prova do tipo `base`.
   - O envelope verdadeiro que contradiz o marco de uma base já guardada **entra**; a base fica com a prova `base` e
     deixa de cobrir.
   - A base **que vale** é ponto de partida da cadeia de cada aparelho que ela cobre: o que ela cobre não é lacuna,
     mesmo sem os envelopes de antes. A que entrou em parte só cobre a cadeia do autor. Não vale a base de um aparelho sem cobertura (revogado ou que assinou duas
     histórias) nem a que tem prova `base`; e uma base que se apoia (`apoios`) numa que não vale perde os marcos que
     vieram de lá (fica só o do próprio autor). A ordem de chegada não importa: buraco não é erro, é **lacuna** (o que
     falta pedir). O repetido não muda nada.
9. A presença nunca é guardada; vale 30 s e se renova enquanto o documento está aberto.

**As provas** (`bifurcacao`, com os dois envelopes; `base`, com a base e o envelope que a desmente) ficam guardadas no
aparelho e aparecem na tela "Rede e aparelhos" como "Aparelhos em que não dá para confiar" (o `Sincronizador` as junta
por aparelho; `../transporte/README.md`). Ainda não viajam entre aparelhos: cada um acha as suas.

**O aparelho revogado:** o que ele mandou antes de a revogação chegar a um aparelho continua lá (não dá para "desver"),
mas as bases dele deixam de cobrir; quem chega depois recebe o que outros aparelhos já juntaram nas bases deles, e o
que só existe em envelopes do revogado, sem base de outro, fica de fora.

**Para fazer uma base:** o estado é o de agora, sem o conteúdo do que foi apagado (24/12/2026): juntar as mudanças com
`mergeUpdates` guarda o texto apagado, e ele iria a quem entra depois. A implementação aplica tudo num documento Yjs, que joga fora
o apagado, e codifica o estado dele. Uma base com o apagado dentro ainda se lê. O dono e o editor fazem a inteira; quem só escreve
faz a da própria cadeia (§3.1), com o que é dele; o estado tem de
ter a sessão de todo cliente (o aparelho conhece as dos
envelopes e presenças que aceitou); um cliente sem sessão conhecida (o estado de antes da X4c-3, migrado) não entra
numa base (`sem-sessao`): a migração da X6 refaz o estado com o cliente deste aparelho.

### 3.1 A poda (X13-7, 31/12/2026)
Um romance digitado letra a letra deixa centenas de milhares de envelopes no servidor, e um aparelho novo teria de conferir um por um. A poda
apaga do servidor as mudanças que uma base já cobre. O servidor não abre a base, então não tem como saber sozinho o que ela cobre. Quem diz é o
aparelho que a fez, e **cada aparelho só responde pela própria cadeia**.

1. **A base da própria cadeia.** Quando um aparelho tem 200 mudanças suas no documento depois da última base sua, e elas já pesam tanto quanto essa
   base, ele faz uma base nova (`Documento.basePropria`). O dono e o editor fazem a inteira. Quem só escreve faz a que leva a própria parte. As bases
   crescem com o texto, e a segunda condição evita mandar uma base grande por causa de poucas letras.
2. **O pedido.** Com a base guardada no servidor, o aparelho pede a poda das mudanças **dele** com `seq` menor que o da base, dizendo os números
   um a um, em intervalos (`podaDe`, e `POST docs/podar` em `../transporte/README.md` §5.12). Só cita o que tem aqui e conferiu, e só se o marco
   da base chega até o envelope logo antes dela.
3. **O que nunca sai:** as adoções (§2.2), que levam dentro a assinatura de outra pessoa, e o fim, a volta e o ciente, que base nenhuma leva.
4. **O servidor confere** que todo número de 1 até a base está no pedido ou guardado ali. Se falta um, recusa o pedido inteiro: aquele envelope
   ainda não chegou, e apagar em volta dele esconderia o buraco.

**Por que nada se perde.**
- O aparelho que ficou meses sem internet recebe a base de cada um no lugar das mudanças. Se a base adianta o que é de outro, a parte do autor entra
  na hora e o resto espera (§3, regra 7). O que ele escreveu nesse tempo sobe como sempre, porque ninguém pode podar a cadeia dele.
- O `tests/poda.test.ts` e a `tests/bateria-documentos.ts` ("X13-7") montam isso com três aparelhos, em qualquer ordem de chegada.
- Uma base que já podou é a única cópia do que cobre. Por isso o servidor continua a servi-la depois que o autor sai do espaço ou exclui a conta. A de
  um aparelho revogado ou tirado, não: o que só existia nela fica de fora para quem chega depois, como já acontecia com os envelopes dele (§3).

**Os limites.**
- Um aparelho que mente na própria base só esconde o próprio texto, e só de quem chega depois. Quem já tinha as mudanças fica com elas.
- Duas histórias do mesmo aparelho (`bifurcacao`) num trecho já podado não são mais vistas por quem não tem os envelopes daquele trecho.
- Num aparelho novo, as Alterações do Writer mostram o trecho podado como um bloco só, porque as mudanças uma a uma não estão mais no servidor.
- Um app de antes da X13-7 recusa a base de quem só escreve e deixa esperando a que adianta outro aparelho. Ele deixa de ver o texto que só está nelas
  até se atualizar. O texto continua no servidor e nos outros aparelhos.
