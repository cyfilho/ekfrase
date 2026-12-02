# Revisão de segurança dos envelopes e do transporte (R2e, 27/11/2026)

Revisão só de leitura (nada do código foi mudado) dos documentos do núcleo e de como eles andam: o envelope e o `Documento`
(`packages/sincronia`, a X3), o transporte (`packages/transporte`, a X4), as rotas `docs/*` da ponte (`ponte/src/Sincronia.php` e as
tabelas `doc_*` do `ponte/sql/esquema.sql`) e as especificações `docs/protocolo/envelopes/` e `docs/protocolo/transporte/`. Li o
código como um atacante leria: o que consegue fazer **qualquer pessoa com conta**, **um aparelho roubado** antes de ser revogado,
**um colaborador** (depois do compartilhar, que começa na X6), **um servidor mal-intencionado** e **um aparelho estranho no mesmo
fio** (o par, que é por onde o WebRTC e o servidor da rede vão entrar).

Revisado no `main` de 27/11/2026 (commit `a026650`, a X4). As referências são `arquivo:linha` desse commit. Dois pontos foram
medidos, não só lidos: a defesa contra "bomba" de compressão (funciona) e o travamento do A3 (os tempos estão lá).

**Hoje nenhum app usa o núcleo** (o Maker é o primeiro, na X6, e já com o compartilhar). Por isso só o A1 vale agora, contra o site no
ar; o resto precisa estar consertado **antes da X6**.

---

## 1. Em palavras simples (para o Alcy)

**O envelope está bem feito.** A cifra e a assinatura são as peças certas, usadas do jeito certo: ninguém de fora lê um documento,
ninguém muda um byte sem ser notado, e um pedaço cifrado de um documento não serve em outro. **Nenhum achado desta revisão deixa
alguém ler o que está cifrado.** Os problemas estão em **guardar e repassar**: os limites do servidor, a "base" (a foto do documento
inteiro que poupa baixar tudo de novo) e o quanto cada lado acredita no que o outro diz. Os quatro que importam:

1. **Hoje, qualquer pessoa com conta consegue encher o banco de dados do site** e derrubar tudo (contas, escolas, feedback), porque
   os pedaços de uma base que nunca termina de chegar não contam em cota nenhuma, e cada conta pode criar quantos espaços quiser.
   É o único que vale já, mesmo sem app usando o núcleo. O conserto é pequeno (X4c-1).
2. **A base guardada no servidor pode sumir, e com ela uma mudança grande**, sem ataque nenhum: quando dois aparelhos fazem uma base
   do mesmo documento, a segunda apaga a primeira, e o aparelho da primeira não manda de novo o que só ela tinha. Além disso, uma
   sessão que escreve consegue estragar a base de agora mandando um pedaço por cima.
3. **Um único envelope com um número de ordem absurdo trava todos os aparelhos da pessoa**, a cada vez que sincronizam, para
   sempre: o envelope fica no servidor e não há como tirá-lo. Medi: são minutos de tela parada a cada troca.
4. **A base é aceita de olhos fechados.** Um aparelho roubado (ou, depois do compartilhar, um colaborador) consegue fazer uma base
   que esconde o trabalho dos outros aparelhos e até escreve "com o nome" de outro. Revogar o aparelho depois não desfaz.

O resto são coisas médias, quase todas sobre **quem é quem** (um certificado que não prova que o aparelho é de quem diz, o nome do
espaço que outro pode tomar antes, o cliente do Yjs que outro pode "pegar" primeiro) e sobre **o par**, que ainda não sabe com
quem está falando (precisa saber antes do WebRTC e do servidor da rede).

**Pode dizer "cifrado de ponta a ponta"?** Para o conteúdo, a construção sustenta. Mas ainda não dá para anunciar: primeiro os
consertos (o A1 já; o resto antes da X6), depois a revisão de fora (§7).

---

## 2. O que está bem (para não mexer)

- **O formato é lido do mesmo jeito estrito dos dois lados** (`envelope.ts:169-221`, `Sincronia.php:21-64`): os tamanhos fecham
  exatamente com o fim, o UTF-8 é estrito, o id do documento passa pela mesma expressão, a presença leva `seq` 0 e só ela, e o
  leitor nunca lança. O base64url é estrito e canônico (`Sincronia.php:80-87`).
- **A assinatura cobre tudo o que vem antes dela**, com o contexto `envelope-doc` (`envelope.ts:145-146`), e a conferência é estrita
  nos dois lados: `zip215: false` no `@noble` (`chaves.ts:121`) e o `sodium` no PHP. Então não existem duas assinaturas válidas do
  mesmo envelope feitas por terceiros, e o id (o SHA-256 do envelope inteiro) é único.
- **A cifra:** XChaCha20-Poly1305 com nonce sorteado de 24 bytes (sem risco de repetir), o **cabeçalho como dado associado**
  (`envelope.ts:144`) e o documento e a época presos pela própria identidade. Um cifrado não muda de documento, de época, de
  aparelho nem de lugar na cadeia: qualquer troca no cabeçalho quebra a etiqueta.
- **A ordem das conferências** (`documento.ts:418-432`): a assinatura antes de abrir; o papel antes da chave; o `sem-chave` pode
  voltar depois.
- **A "bomba" de compressão não passa** (`envelope.ts:113-128`): o tamanho declarado + 1. **Medido:** 50 MiB de zeros comprimidos,
  declarados como 1 MiB, param em 1 MiB + 1 byte (e o envelope é recusado), com memória baixa.
- **A cadeia e a bifurcação são conferidas dos dois lados** (`armazem.ts:245-252`, `Sincronia.php:250-272`); o repetido não muda
  nada; o `anexar` impede duas abas de usar o mesmo número.
- **O leitor não escreve:** a mudança local de quem não escreve não é gravada nem sai (`documento.ts:138-147`); a presença nunca é
  guardada no aparelho.
- **A ponte é cega de verdade:** não tem chave nenhuma; exige o `sodium` (`Chaves::exigirSodium`); o CSRF em todo POST; o mesmo
  404 para "não existe" e "não é membro"; o aparelho tem de ser da **pessoa de agora** da conta e não estar revogado nem tirado
  (`Sincronia.php:192-222`). Os consertos da R2c valem aqui também (a sessão cai ao redefinir a senha).
- **O pacote do pendrive:** o `pacote.json` canônico e assinado, o hash de cada arquivo, nada a mais, o nome de cada envelope igual
  ao cabeçalho dele (`pacote.ts:128-217`); e a especificação já diz que a assinatura do pacote não substitui a conferência de cada
  envelope (§3).
- **A banda estreita:** o `cabe` tira as bases e a presença, e vai um envelope por mensagem (`transporte.ts:56-64`, `par.ts:169-186`).

---

## 3. Os achados, por gravidade

| # | Gravidade | O achado | Quando vale | Conserto |
|---|---|---|---|---|
| A1 | **Alta** | Qualquer conta enche o banco do site (os pedaços de base sem cota, espaços sem limite) | **já** | pequeno |
| A2 | **Alta** | A base guardada some: uma base apaga a do outro aparelho, e um pedaço por cima estraga a de agora | X6 | médio |
| A3 | **Alta** | Um número de ordem enorme trava todos os aparelhos, para sempre | X6 (já pelo servidor) | pequeno |
| A4 | **Alta** | A base é confiança cega em quem a fez: esconde o trabalho dos outros e escreve com o cliente de outro | X6 | médio |
| M1 | Média | O nome do espaço pode ser tomado antes (e ele anda em claro no pendrive e no par) | X6 | pequeno |
| M2 | Média | O Sincronizador mistura os espaços: um envelope de fora muda para onde os de um documento vão | X6 | pequeno |
| M3 | Média | O cliente do Yjs pode ser "pego" antes por outro aparelho | X6 | médio |
| M4 | Média | O certificado não prova que o aparelho é de quem diz; o porteiro troca o dono | X6 | médio |
| M5 | Média | O par não sabe com quem fala: conta tudo a qualquer um e manda tudo a cada "tenho" | X13/X15 | médio |
| M6 | Média | `docs/fronteira` cresce sem teto (consultas e resposta) | X6 | pequeno |
| M7 | Média | A bifurcação fica calada e divide os aparelhos para sempre | X6 | pequeno |
| B1 | Baixa | Uma base recusada é baixada de novo a cada troca; as `partes` do servidor sem teto | X6 | mínimo |
| B2 | Baixa | A cota é conferida fora da trava | já | mínimo |
| B3 | Baixa | A presença aceita qualquer documento e põe a consulta em 2 s | X6 | mínimo |
| B4 | Baixa | O estado da presença vai para a tela sem conferir (nome, cor) | X9 | mínimo |
| B5 | Baixa | O pacote aceita até 256 MiB por arquivo, sem teto de arquivos | X6 | mínimo |
| B6 | Baixa (aviso) | Os metadados que a ponte vê | sempre | texto + depois |

### A1 — Qualquer conta enche o banco do site (Alta, vale já)

**O que é.** A cota é **por espaço** (200 MB, `Sincronia.php:146-149`) e conta só o que entrou inteiro (`:390`, `:555`). Mas:
- **os pedaços de uma base que não terminou não contam em lugar nenhum**: o `docs/base` confere a cota antes de gravar o pedaço
  (`:508-511`), grava (`:513-516`) e só soma os bytes quando a base fica completa (`:555`). Uma base com `partes = 64` e o último
  pedaço nunca mandado deixa 63 MiB no banco, e cada `id` sorteado é uma base nova. Os pedaços velhos só saem depois de **um dia**, e
  só quando alguém manda outro pedaço (`:512`);
- **cada conta cria quantos espaços quiser**: o espaço nasce no primeiro envio, com qualquer nome válido (`:169-176`), sem contar
  quantos a conta já tem;
- não há limite de pedidos por hora nas rotas `docs/*`.

**Como alguém se aproveita.** Uma conta com chaves (qualquer pessoa cria uma, com o e-mail confirmado) e um script: `docs/base` com
ids sorteados e as partes 0 a 62 de 64, sem parar. Em pouco tempo o MariaDB da Hostinger, que guarda **tudo** do site (as contas, as
escolas, o feedback), enche; o site cai ou a Hostinger suspende a conta. Com `docs/enviar` em mil espaços novos dá o mesmo, só mais
devagar (200 MB por espaço). Não precisa de app nenhum: as rotas já estão no ar (ponte 0.12.0).

**Correção (X4c-1).**
1. Os pedaços em trânsito contam: no máximo 2 bases incompletas por conta e, somadas, até 64 MiB; acima, `cota` 413.
2. Uma **cota por conta** (a soma dos espaços de que ela é dona; 500 MB, nos segredos) e um **máximo de espaços por conta** (100).
3. Um limite de bytes por conta e por hora em `docs/enviar` e `docs/base` (o que passa espera: `devagar` 429).
4. A faxina dos pedaços velhos roda também no `docs/enviar` e no `docs/fronteira`, não só no `docs/base`.
5. **Se o conserto não couber num chat:** primeiro um interruptor no código da ponte que deixa `docs/enviar` e `docs/base` só para a
   equipe, publicado na hora (sem passo no painel da Hostinger). Nenhum app usa o núcleo ainda, então desligar não quebra nada.
Testes novos no `tests/ponte.test.ts`: a base incompleta conta na cota; a 101ª conta de espaço é recusada; o limite por hora.

### A2 — A base guardada some (Alta, perda de dado)

**O que é.** São dois defeitos que se somam:
- **Uma base por documento, de qualquer aparelho.** Quando chega uma base nova, a de antes deixa de ser a atual e **os pedaços
  dela são apagados** (`Sincronia.php:544-550`). Mas a linha dela fica em `doc_bases`, e a `docs/fronteira` conta todas as linhas,
  atuais ou não (`:451-455`, sem `atual = 1`). O aparelho que fez a base apagada acredita que o servidor a tem, e por isso **não manda
  de novo** o que ela cobre (`troca.ts:51-58`). E a mudança grande (acima de 1 MiB) **só existe dentro da base** (`ponte.ts:382-390`).
- **O pedaço de uma base já completa pode ser trocado.** O `REPLACE INTO doc_base_pedacos` (`:513-516`; a chave é `espaco, id,
  parte`, `esquema.sql:567`) aceita um pedaço novo para o `id` da base de agora (o `id` é público: vem na `docs/fronteira`). Com os
  pedaços todos lá, a ponte remonta, o hash não bate e o `$limpar` **apaga todos os pedaços daquela base** (`:528-532`). A linha
  continua dizendo "esta é a base atual", e ninguém mais consegue baixá-la (`parte` 404).

**Como acontece.** Sem ataque: o notebook e o celular da pessoa, os dois sem internet, recebem cada um uma colagem grande no mesmo
documento (cada um faz a sua base). O notebook volta primeiro e sobe a base dele; o celular volta e sobe a dele por cima. A base do
notebook some do servidor, o notebook não a manda de novo, e um terceiro aparelho nunca recebe a colagem do notebook. Com ataque:
qualquer sessão de quem escreve no espaço (um aparelho roubado ainda não revogado; depois da X6, um colaborador) estraga a base de
agora com um pedaço só.

**Correção (X4c-1).**
1. **Uma base por documento e por aparelho:** a base nova de um aparelho tira só a base anterior **dele**. O servidor guarda uma por
   aparelho que escreve; a cota conta todas. (A poda continua para o Servidor Ekfrase, X13.)
2. **Pedaço de base completa não muda:** `INSERT` no lugar do `REPLACE`; pedaço para um `id` que já está em `doc_bases` é
   `repetido` se for igual e `formato` se não for, e nunca dispara o `$limpar` dessa base.
3. A `docs/fronteira` só conta a base cujos pedaços estão lá (as `atual = 1`), e as bases de aparelho revogado ou tirado deixam de
   ser atuais (ver B1).
Testes: dois aparelhos sobem cada um a sua base e um terceiro recebe as duas mudanças grandes; o pedaço trocado de uma base completa
é recusado e ela continua baixando igual.

### A3 — Um número de ordem enorme trava todos os aparelhos, para sempre (Alta)

**O que é.** O `seq` vai até 2³²−1 (`envelope.ts:38`; `aseq INT UNSIGNED` no banco) e "buraco não é erro": um envelope sozinho com
`seq` 4 294 967 295 é aceito pela ponte (`Sincronia.php:250-272` só olha os vizinhos). Daí em diante, o servidor diz que aquele
aparelho tem até 4 294 967 295, e o app anda **número por número** até lá: `resumoDoServidor` (`ponte.ts:97`), `faltaAqui`
(`troca.ts:66` e `:70`) e `juntarResumos` (`troca.ts:136` e `:141`, exportado; ninguém usa ainda).

**Medido** (Node 24, este notebook, com o código de verdade): com 3 × 10⁷, `resumoDoServidor` leva 0,8 s, `faltaAqui` 0,25 s e
`juntarResumos` 2,5 s. Com 2³²−1 (143 vezes mais): **cerca de 2 minutos + 36 s a cada troca**, com a aba parada (e uns 6 minutos no
`juntarResumos`). A troca roda ao abrir e sempre que a ligação volta.

**Como alguém se aproveita.** Qualquer aparelho que escreve assina um envelope com o próprio endereço e esse número (um aparelho
roubado antes de ser revogado; depois da X6, um colaborador; um script que entrou no site). Ou o próprio servidor, sem envelope
nenhum, só respondendo `ate` enorme na `docs/fronteira`. Não há rota para apagar envelope, e revogar o aparelho não o tira: **todo
aparelho daquele espaço trava a cada sincronização, para sempre.**

**Correção (X4c-2 no app, X4c-1 no servidor).**
1. **Nunca andar número por número:** a troca passa a trabalhar com intervalos (`de`, `ate`), em conta, não em laço. Vale para
   `resumoDoServidor`, `faltaAqui`, `juntarResumos` e `temNoResumo`.
2. `lerResumo` e `resumoDoServidor` recusam o que passar de um teto (por exemplo, mais de 2²⁴ números somados por aparelho).
3. A ponte recusa (`seq` 400) o envelope que salta mais de 2²⁴ além do maior `seq` daquele aparelho naquele documento (16 milhões
   de envelopes: mais de 50 dias digitando sem parar).
Teste: um envelope com `seq` 4 294 967 295 no servidor e a troca terminando em menos de 100 ms.

### A4 — A base é confiança cega em quem a fez (Alta antes da X6)

**O que é.** Uma base diz "aqui está o estado inteiro, e ele cobre a cadeia de cada aparelho até tal ponto". Quem recebe acredita
nas duas coisas sem conferir:
- **o estado da base não passa pela regra do cliente alheio:** na base, `clientes` fica vazio (`documento.ts:443-456`), então nem
  o `Documento` (`:458`) nem o armazém (`armazem.ts:254-258`) olham de quem são os `clientID` que ela traz;
- **o que ela diz cobrir não é conferido:** o `fronteiraDe` usa a maior cobertura de qualquer base, sem olhar o id (`armazem.ts:183`);
  o envelope verdadeiro que chega depois não é comparado com o marco da base (`armazem.ts:245-252`); o que a base cobre deixa de ser
  pedido e de ser mandado (`troca.ts:52-56`); e a base que um aparelho honesto faz depois **copia a cobertura** (`documento.ts:275-278`),
  espalhando-a;
- **a base de um aparelho revogado continua valendo** como cobertura (o `fronteiraDe` não sabe da revogação).

**Como alguém se aproveita.** Um aparelho que escreve (o roubado, antes da revogação; depois da X6, um colaborador) faz uma base:
- que diz cobrir o celular da Ana até o número 1 000 000, com um id inventado: quem a aceita para de pedir e de mandar os envelopes
  do celular (na nuvem, no pendrive, no par), e as bases que esses aparelhos fizerem dali em diante repetem a mentira. O trabalho do
  celular deixa de chegar a quem chega depois;
- com o `clientID` da sessão de agora da Ana, um pouco à frente de onde ela está: quando as mudanças verdadeiras dela chegam com os
  mesmos números, o Yjs as toma como já recebidas. **O texto que fica é o do atacante, no lugar do dela.**

**Correção (X4c-3).**
1. **A base passa pela regra do cliente:** cada `clientID` do estado dela é do aparelho que fez a base ou de um aparelho que ela diz
   cobrir; e, para um cliente que já é de outro aparelho aqui, a base não pode trazer mais dele do que este aparelho já tem (o vetor
   de estado do Yjs: `Y.parseUpdateMeta(estado).to` contra o do documento), a menos que este aparelho ainda não tenha nada daquele
   aparelho (quem chega novo).
2. **O marco é conferido:** se este aparelho tem o envelope `(D, seq)` com outro id, a base é `bifurcacao`; se o `(D, seq + 1)` que
   chega depois tem um `anterior` que não bate com o marco, a base mentiu: a cobertura dela sai e o aparelho que a fez vai para o
   aviso do M7.
3. **A cobertura de uma base vale só enquanto quem a fez não foi revogado**; ao revogar, as lacunas voltam e são pedidas de novo.
4. **No espaço compartilhado, só o dono e o editor fazem base** (o escritor manda mudanças), e quem recebe prefere a base de um
   aparelho da própria pessoa. A base nomeia a base em que se apoia (como o "snapshot" do Secsync, que leva a prova do anterior e
   até onde vai cada autor).
5. A especificação (`docs/protocolo/envelopes/` §3, regras 6 e 8) diz tudo isso, com casos novos.

### M1 — O nome do espaço pode ser tomado antes (Média)

**O que é.** O nome do espaço é único no servidor inteiro (`esquema.sql:502`) e é de quem chegar primeiro (`Sincronia.php:169-176`).
Ele anda em claro: no caminho de cada envelope dentro do pacote (`pacote.ts:108`), no `vetores.json` e no cabeçalho de cada mensagem
do par (`par.ts:46-48`).

**Como alguém se aproveita.** A pessoa trabalha sem internet e leva um pacote por e-mail (ou o pendrive passa por outras mãos, ou
alguém está no mesmo fio). Quem viu o nome cria o espaço antes, com a própria conta. Daí em diante os aparelhos da pessoa recebem
`espaco` 404, que o app trata como "ainda não existe" (`ponte.ts:288-289`) e tenta de novo para sempre: **aquele espaço nunca mais
sincroniza pela nuvem**, e ninguém avisa.

**Correção (X4c-1).** O nome vem da pessoa: `nome = b64u(SHA-256("ekfrase-espaco" ‖ endereço da pessoa ‖ sal))` (32 letras), e o
primeiro envio leva o `sal`; a ponte refaz a conta com a pessoa da conta e recusa o que não bate (`espaco-alheio`). Ninguém mais
consegue criar aquele nome, e o 404 para quem não é membro continua igual. A regra entra na especificação (§5.1).

### M2 — O Sincronizador mistura os espaços (Média)

**O que é.** O que chega por um espaço é aplicado **pelo id do documento**, seja de que espaço for: o Sincronizador abre o
documento e o põe nos "conhecidos" do espaço por onde chegou **antes** de conferir (`sincronizador.ts:244-248`; mesmo um envelope
recusado, até com a assinatura errada). Depois, para saber por onde mandar um envelope novo, ele pega o primeiro espaço que conhece
o documento (`:180-184`, `:216`). Do lado da ponte, o servidor confere que o aparelho escreve **neste** espaço, não que o documento é
dele (`Sincronia.php:192-222`), e quem manda pode ser qualquer membro, até um leitor ("o que trouxe do pendrive").

**Como alguém se aproveita.** Na v1, só o servidor (os dois espaços são da pessoa). Depois da X6: o Bruno, membro do espaço
compartilhado S1, sabe o id de um documento X do espaço particular S2 da Ana e manda em S1 um envelope qualquer com esse id. O
aparelho da Ana passa a mandar as mudanças novas de X para S1 (o Bruno vê quando, quanto e de que aparelho, não o conteúdo), e os
outros aparelhos dela, que ouvem S2, deixam de receber X ao vivo até a próxima troca. O mesmo membro também pode copiar para S1 os
envelopes de outro espaço de um escritor de S1, enchendo a cota de S1.

**Correção (X4c-2).** O app diz a que espaço cada documento pertence (`abrir(doc, espaco)`, e a lista `documentos()` é a verdade);
envelope de documento que não é daquele espaço é ignorado, sem entrar nos conhecidos; um documento entra nos conhecidos só depois de
um envelope aceito e nunca em dois espaços. Na especificação: "um documento pertence a um espaço". Mais adiante (o envelope v2), o
espaço no cabeçalho assinado, para a ponte também poder recusar.

### M3 — O cliente do Yjs pode ser "pego" antes (Média, antes da X6)

**O que é.** Cada vez que abre um documento, o aparelho sorteia um `clientID` novo (`documento.ts:187`). A presença sai antes da
primeira mudança e leva esse número (`presenca.ts:66`). A regra "o cliente é do primeiro aparelho que o usou" é guardada no armazém
só a partir de uma **mudança** (`armazem.ts:254-258`); o vínculo que a presença cria fica só na memória da sessão
(`documento.ts:150-151`) e não é olhado quando chega uma mudança.

**Como alguém se aproveita.** O Bruno (um escritor, depois da X6) vê a presença da Ana com o número novo e manda na hora uma
mudança minúscula usando esse número. Os aparelhos que recebem a dele primeiro passam a recusar **todas** as mudanças da Ana naquela
sessão (`cliente-alheio`), sem aviso.

**Correção (X4c-3).** Já: guardar no armazém também o vínculo que vem de uma presença assinada, e recusar a mudança que use o
cliente que outro aparelho já anunciou; mostrar o `cliente-alheio` na "Rede e aparelhos". De vez: o `clientID` derivado do aparelho e
da sessão (`u32(SHA-256("ekfrase-cliente" ‖ aparelho ‖ doc ‖ sessão))`, com a sessão no envelope), conferido por quem recebe; aí o
número deixa de ser de quem chega primeiro e passa a ser de quem pode prová-lo (para imitá-lo, o Bruno precisaria de uns 4 bilhões
de tentativas por sessão da Ana). Decidir na X4c-3 se o derivado entra já ou na X9.

### M4 — O certificado não prova que o aparelho é de quem diz (Média, antes da X6)

**O que é.** O certificado é assinado só pela pessoa (`certificado.ts:83-94`): "este par de chaves é do meu notebook". O aparelho
não assina junto. Então qualquer pessoa pode assinar um certificado com as chaves públicas do aparelho de outra. Do lado do app, o
`PorteiroSimples.apresentar` **troca** o dono de um endereço pelo último certificado que chegou (`porteiro.ts:41-46`), e os
certificados de qualquer pacote vão para o app (`sincronizador.ts:146`). Do lado da ponte, o mesmo endereço pode estar em várias
contas (`esquema.sql:416`: único só por conta) e vale a primeira linha que o banco devolver (`Sincronia.php:198-219`).

**Como alguém se aproveita.** O Bruno põe num pacote um certificado "o notebook da Ana é meu". Onde ele for apresentado, as mudanças
do notebook da Ana passam a aparecer como do Bruno (na tela "Alterações") ou são recusadas (o Bruno não tem papel ali). Na ponte, num
espaço dos dois, a linha que o banco devolver primeiro decide o papel do aparelho. E um aparelho revogado, apresentado de novo por
outra pessoa, deixa de ser "revogado" (passa a ser "sem papel": continua de fora, mas pelo motivo errado).

**Correção (X4c-3).** O aparelho assina também (a prova de posse: a assinatura do aparelho sobre o mesmo corpo, com o contexto
`certificado-aparelho-posse`), conferida pelo `conferirCertificado` e pela ponte ao registrar; os certificados de hoje continuam
valendo para os aparelhos já registrados, e todo aparelho novo traz os dois. Na ponte, o endereço único no banco inteiro (um
aparelho, uma conta). No porteiro, um endereço que já tem dono não troca de pessoa (conflito: fica o primeiro, e a tela avisa). Mexe
na especificação da identidade (§4): é da área da R2c, por isso a X4c-3 é Opus em Extra High.

### M5 — O par não sabe com quem fala (Média, antes da X13 e da X15)

**O que é.** O `CanalBruto` é só um fio de bytes, sem dizer quem está do outro lado (`par.ts:22-28`). Quando o fio abre, o par manda
o "tenho" de **todo** espaço aberto, com o nome do espaço, os ids dos documentos, os endereços dos aparelhos e até onde vai cada um
(`par.ts:138-143`, `:200-205`). E cada "tenho" que chega faz este lado mandar **tudo** o que falta ao outro (`:216-223`), quantas vezes
o outro mandar. Cada "tenho" reserva 8 MiB para descomprimir (`:83`).

**Como alguém se aproveita.** Hoje não há fio de verdade (só o da memória dos testes). Quando houver o WebRTC (X15) e o servidor da
rede (X13): um aparelho estranho na mesma rede da escola abre um fio, fica sabendo de todos os espaços e documentos abertos, recebe
todos os envelopes cifrados (os metadados) e, mandando "tenho vazio" sem parar, faz o aparelho reenviar tudo de novo e de novo. Na
banda estreita (1,2 kbit/s), isso ocupa o rádio por horas.

**Correção (X4c-2, para valer na X13/X15).** O contrato do `CanalBruto` ganha `outro(): {aparelho, pessoa}`, já autenticado pelo Noise
(ARQUITETURA §13.3); o par só fala de um espaço com quem é membro dele e só manda o "tenho" depois de saber quem é; um "tenho" do
mesmo lado por espaço no máximo a cada 30 s; na banda estreita, o "tenho" com teto de tamanho (ou em pedaços).

### M6 — `docs/fronteira` cresce sem teto (Média)

**O que é.** A cada troca, a `docs/fronteira` faz um `GROUP BY` sobre todos os envelopes e bases do espaço, mais **uma consulta para
cada par (documento, aparelho) que tem buraco** (até 2000 números cada) e devolve tudo numa resposta só (`Sincronia.php:450-466`). Não
há teto de documentos por espaço.

**Como alguém se aproveita.** Um membro (ou um defeito) cria 20 000 documentos com um buraco cada: cada troca vira 20 000 consultas e
um JSON enorme, a ponte estoura o tempo ou a memória do PHP, e **o espaço deixa de sincronizar** (e pesa na Hostinger compartilhada).

**Correção (X4c-1).** Teto de documentos por espaço (5 000); os `seqs` de todos os pares numa consulta só; a resposta em páginas por
documento (`depois=`), com o app pedindo a seguinte.

### M7 — A bifurcação fica calada (Média, antes da X6)

**O que é.** Quando um aparelho assina duas histórias diferentes no mesmo lugar, quem recebe fica com a que chegou primeiro e recusa
a outra (`armazem.ts:247-251`, `documento.ts:460`), sem contar a ninguém. Pela nuvem todos ficam com a do servidor; pelo pendrive e
pelo par, cada aparelho pode ficar com uma.

**Como alguém se aproveita.** Um aparelho que escreve (o roubado; depois, um colaborador) manda uma história pelo pendrive e outra
pela nuvem: os aparelhos honestos passam a mostrar textos diferentes, para sempre, e ninguém percebe por quê.

**Correção (X4c-3).** Guardar a prova (os dois envelopes assinados) e mostrar na "Rede e aparelhos": "Este aparelho assinou duas
histórias diferentes", com "Tirar este aparelho"; levar a prova no pacote, para os outros aparelhos saberem também.

### B1 — Uma base recusada é baixada de novo a cada troca (Baixa)

`ponte.ts:295-297` baixa a base do servidor sempre que este aparelho não a tem; se o `Documento` a recusa (o aparelho que a fez foi
revogado, falta a chave), ela vem de novo na próxima troca: até 64 MiB a cada vez que a ligação volta. O `#baixarBase` também confia
nas `partes` do servidor, sem teto, e não confere o SHA-256 antes de entregar (`:304-320`). **Correção (X4c-2):** lembrar os ids
recusados por espaço; `partes` ≤ 64; conferir o hash. E na ponte (X4c-1), a base de um aparelho revogado ou tirado deixa de ser a atual.

### B2 — A cota é conferida fora da trava (Baixa)

`Sincronia.php:360-363` e `:508-511` leem os bytes do espaço fora do `travado`, e o `session_write_close` (`:130-132`) deixa os pedidos
da mesma pessoa correrem juntos: vários pedidos ao mesmo tempo passam a cota juntos (cada um com até 4 MiB). **Correção (X4c-1):**
conferir a cota dentro do `travado`.

### B3 — A presença aceita qualquer documento (Baixa)

`docs/presenca` grava uma linha por (documento, aparelho), com qualquer id de documento (`Sincronia.php:603-606`), e o GET devolve
todas; basta uma linha de outro aparelho para o app passar a consultar a cada 2 s (`ponte.ts:360-361`). **Correção (X4c-1):** no
máximo 10 documentos por aparelho na presença e um teto no GET.

### B4 — O estado da presença vai para a tela sem conferir (Baixa hoje; antes da X9)

A presença aceita qualquer objeto JSON (`presenca.ts:44`), e o `y-codemirror.next` usa o nome e a cor que vêm nela para desenhar o
cursor dos outros (a cor entra num estilo CSS). A CSP de hoje segura o pior, mas não custa: **na X9**, só passar ao editor um nome de
até 60 letras e uma cor `#rrggbb`.

### B5 — O pacote aceita arquivos enormes (Baixa)

O `lerEkfr` aceita até 256 MiB **por arquivo** e não tem teto de arquivos (`ekfr.ts:29`, `:122-136`): um pacote feito de propósito faz o
"Trazer" usar gigabytes de memória. A pessoa escolhe o arquivo, por isso é baixa. **Correção (X4c-2):** no `lerPacote`, um teto do
pacote inteiro (512 MiB) e de arquivos (100 000).

### B6 — Os metadados que a ponte vê (Baixa; dizer na Privacidade)

A ponte não lê nada, mas vê: quem é membro de qual espaço; o endereço do aparelho de cada envelope (o mesmo em todos os espaços); o
tamanho exato de cada envelope e a hora, **a cada ~300 ms enquanto a pessoa digita** (o ritmo da escrita); quem trouxe cada envelope
(`conta_id`); os ids dos documentos, que são UUID v7 e por isso trazem **a hora em que o documento foi criado**; e a presença a cada
5 s (quem está com qual documento aberto, agora). A compressão antes da cifra faz o tamanho depender também do conteúdo. **Correção:**
o texto da página de Privacidade diz isso (X4c-3); os ids dos documentos do núcleo sorteados (UUID v4) na X6; e, depois, um envelope
v2 com enchimento (tamanhos arredondados, como o §13.2 da arquitetura já prevê como opcional).

---

## 4. O que um lado mentiroso consegue (a troca, o servidor e o pendrive)

- **Não consegue:** ler, inventar nem mudar um envelope (a assinatura e a cifra), nem fazer um aparelho aceitar o envelope de um
  aparelho desconhecido, revogado ou sem papel.
- **Consegue esconder e atrasar** (é o limite de toda caixa postal): dizer "já tenho tudo" e ficar sem receber; não repassar o que
  recebeu; servir uma base velha; fingir que o espaço não existe (o app tenta criá-lo). Só outro caminho (o pendrive, o par) mostra o
  que foi escondido. Um reforço para depois: cada aparelho publicar, assinado, até onde vai a própria cadeia (na presença ou no
  pacote), para os outros aparelhos da pessoa notarem quando o servidor esconde algo.
- **Consegue fazer gastar:** "não tenho nada" faz mandar tudo de novo (M5); "tenho o que te falta" faz ler o espaço inteiro desde o
  cursor 0 (`ponte.ts:293`); uma base recusada vem a cada troca (B1).
- **Consegue travar** com números enormes (A3) e, se for um membro que escreve, enganar com a base (A4) e a bifurcação (M7).

**O que a assinatura do pacote garante:** que aquele conjunto exato de arquivos saiu de um aparelho (o do certificado de dentro) e
que o `vetores.json` é o que **esse** aparelho sabia. Não garante que o aparelho é conhecido, que é de alguém com papel, que o
pacote é novo (trazer um pacote velho de novo não faz mal: o repetido não muda nada) nem que os envelopes valem. Os certificados de
dentro são só candidatos (M4). O `jaTem` de um aparelho só deve ser lembrado a partir de um pacote assinado por ele mesmo.

---

## 5. O que muda na especificação (para outras linguagens)

- `envelopes/` §3: as regras 6 e 8 (a base passa pela regra do cliente; o marco é conferido; a cobertura cai com a revogação); a
  bifurcação guardada como prova (M7); a presença também vincula o cliente (M3).
- `transporte/` §2: a troca por intervalos e os tetos (A3); §4: o par só fala com quem é membro (M5); §5.1: o nome do espaço preso à
  pessoa (M1) e "um documento pertence a um espaço" (M2); §5.5: a fronteira em páginas (M6); §5.6: uma base por aparelho e pedaço que
  não muda (A2); os limites por conta (A1).
- `identidade/` §4: a prova de posse no certificado (M4).
Cada mudança com casos novos no `casos.json` / `envelopes.json` (gerados de novo com `EKFRASE_GERAR_CASOS=1`).

---

## 6. Como os outros fazem (o que vale copiar)

- **A base:** o Secsync (documentos cifrados de ponta a ponta sobre o Yjs, do Serenity Notes) faz a base ("snapshot") levar uma
  prova da base anterior e, por autor, até onde ela vai; quem recebe confere com o que já viu. É o item 4 do A4.
- **Quem é quem:** no Keybase, a chave nova do aparelho assina de volta ao ser apresentada; no Matrix, as chaves do aparelho vêm
  assinadas pelo próprio aparelho. É a prova de posse do M4.
- **Os limites do servidor:** os serviços que guardam dados de muita gente limitam os pedidos e o espaço **por conta** (o Matrix
  limita os pedidos por pessoa; o Bitwarden, os anexos por conta). A cota só por espaço é o que deixa o A1 acontecer.

---

## 7. O que precisa de revisão de fora antes de dizer "cifrado de ponta a ponta"

1. **As especificações `docs/protocolo/envelopes/` e `docs/protocolo/transporte/`**, com as regras da base e do cliente do Yjs depois
   da X4c-3: é desenho nosso sobre o Yjs, e o Yjs não tem permissão nenhuma por baixo.
2. **As rotas `docs/*`** como teste de invasão (os limites do A1, do A2 e do M6).
3. **O par com o Noise** quando a X13 e a X15 chegarem.
4. Junto com a lista da R2c (§7 de `seguranca-chaves.md`), que continua valendo.

---

## 8. A ordem (a minha proposta; o Alcy decide)

Três chats, um por pacote. Os prompts estão no `COMECAR.md`.

1. **X4c-1, a ponte (urgente, antes da X5):** A1 (com o interruptor, se não couber num chat), A2, M1, M6, B2, B3, o lado do servidor
   do A3 (o teto de salto) e do B1 (a base de aparelho revogado deixa de ser a atual). Ponte nova, com testes no `tests/ponte.test.ts`.
   **Feita em 27 e 28/11/2026** (ponte 0.12.1 a 0.14.0; o que mudou está no `ponte/CLAUDE.md`).
2. **X4c-2, o transporte (antes da X6):** A3 (a troca por intervalos e os tetos), M2, M5 (o contrato do par), B1 e B5.
   **Feita em 02/12/2026** (ramo `x4c-transporte`; o que mudou está no `packages/transporte/CLAUDE.md`).
3. **X4c-3, a sincronia e o certificado (antes da X6; Opus em Extra High):** A4, M3, M4, M7, B4 (a regra, para a X9 usar) e o texto
   da Privacidade do B6. **Feita em 02/12/2026** (ramo `x4c-sincronia`, em três partes: a sincronia e o certificado; a ponte 0.15.0 e
   o transporte; a tela "Rede e aparelhos" com os avisos, a Privacidade e as especificações). O que ficou para depois do B6 (os ids
   sorteados na X6, o envelope com enchimento) e da A4 (as provas no pacote, a mudança grande do escritor) está no `FUTURO.md` e no
   prompt da X6. **Os consertos da R2e acabaram.**

A X5 (o Motor) não depende da X4c-2 nem da X4c-3 e pode vir logo depois da X4c-1; a X6 só depois das três.
