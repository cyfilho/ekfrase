<!-- SPDX-License-Identifier: MPL-2.0 -->
# A identidade por chaves (versão 1)

A especificação da identidade do núcleo Ekfrase (DEC-P077). A implementação de referência é `packages/identidade`;
os casos de conformidade são os `*.json` desta pasta (lidos por `tests/identidade.test.ts`). Só se combinam peças
conhecidas, cada uma com os vetores oficiais no teste: Ed25519 (RFC 8032), X25519 (RFC 7748), HKDF-SHA256 (RFC 5869),
XChaCha20-Poly1305 (draft-irtf-cfrg-xchacha-03), HPKE (RFC 9180), Argon2id (RFC 9106) e BIP39.

Convenções: `‖` é juntar bytes; `utf8("x")` são os bytes UTF-8 do texto; **b64u** é base64url **sem `=`** e
canônico (os bits de sobra do último caractere são zero; quem lê recusa qualquer outra escrita); **hex** é minúsculo.

## 1. A identidade
- **Semente:** 16 bytes (a pessoa; é o kit de 12 palavras, §6) ou 32 bytes sorteados (um aparelho).
- **Segredos:** `assinar = HKDF-SHA256(ikm = semente, sal = utf8("ekfrase/identidade/v1"), info = utf8("assinar"), 32)`
  e `cifrar = HKDF-SHA256(…, info = utf8("cifrar"), 32)`. `assinar` é a chave secreta (semente) do Ed25519; `cifrar`, a
  chave secreta do X25519 (o X25519 faz o "clamping").
- **Públicas:** `{ "assinar": b64u(Ed25519 pública), "cifrar": b64u(X25519 pública) }`. A de assinar tem de ser um ponto
  válido do Ed25519 na codificação estrita; a de cifrar, se for de ordem pequena, faz a troca X25519 dar zero, e quem
  fecha uma caixa recusa.
- **Endereço:** `hex(SHA-256(cifrar_pública ‖ assinar_pública)[0..16])`, 32 letras. É o `Identity.hash` do Reticulum
  (que também usa um par X25519 e um Ed25519); o segredo no formato do Reticulum é `cifrar ‖ assinar` (64 bytes).
- Casos: `chaves.json` (`identidades`).

## 2. Assinar com contexto
- `assinatura = Ed25519.sign(segredo_assinar, utf8("ekfrase/" + contexto) ‖ 0x00 ‖ mensagem)`, 64 bytes.
- O contexto casa com `^[a-z][a-z0-9-]{0,62}$`. Os de hoje: `certificado-aparelho`, `certificado-aparelho-posse` (a prova de
  posse, §4), `revogacao-aparelho`,
  `caixa-da-pessoa` (§9), `cofre-da-pessoa` (§10), `sessao-aparelho` (§12), `pedido-aparelho` (§13), `senha-pelo-kit` (§15), `ficha-de-entrada` (§16), `criar-conta` (§18), `mudar-conta` (§19) e `envelope-doc` (os envelopes dos documentos,
  `../envelopes/README.md`) `membros-espaco` (as entradas da lista de membros, `../membros/README.md`) (o próximo: os pacotes).
- **Conferir é estrito** (RFC 8032 §5.1.7, sem as folgas do ZIP-215): `S < L`, a pública e o `R` na codificação
  canônica, nada de ponto de ordem pequena, como no `crypto_sign_verify_detached` do libsodium. Ao ler as públicas
  (§1), uma chave de assinar de ordem pequena é recusada.
- Casos: `chaves.json` (`assinaturas`).

## 3. O JSON canônico (o que se assina)
Um subconjunto do RFC 8785 (JCS) que toda linguagem escreve igual:
- objetos com as chaves em ordem (pela unidade UTF-16; as nossas são ASCII, então é a ordem dos bytes), sem espaço;
- números **só inteiros** de −(2⁵³−1) a 2⁵³−1 (nada de fração, `-0`, `NaN`, infinito);
- textos em UTF-8 sem escapes além de `\"` e `\\`: um texto que tenha caractere de controle (U+0000 a U+001F, U+007F
  a U+009F), U+2028, U+2029 ou surrogate solto **não pode** ser assinado;
- `true`, `false`, `null` e listas como no JSON.

No PHP: ordenar com `ksort($v, SORT_STRING)` em cada objeto e `json_encode($v, JSON_UNESCAPED_SLASHES |
JSON_UNESCAPED_UNICODE)` (cuidado com o objeto vazio, que o `json_decode(…, true)` transforma em lista). Casos: `canonico.json`.

## 4. O certificado do aparelho e a revogação
```json
{ "v": 2, "pessoa": <públicas da pessoa>, "aparelho": <públicas do aparelho>, "nome": "Notebook da Ana",
  "criado": 1795000000000, "posse": "<b64u>", "assinatura": "<b64u>" }
{ "v": 1, "pessoa": <públicas da pessoa>, "aparelho": "<endereço do aparelho>", "quando": 1795100000000,
  "assinatura": "<b64u>" }
```
- **O corpo** é o objeto **sem** os campos `assinatura` e `posse`; o que se assina é o JSON canônico dele (§3).
- `assinatura`: a da **pessoa** (§2), com o contexto `certificado-aparelho` (no certificado) ou `revogacao-aparelho` (na
  revogação), sobre o corpo.
- `posse` (a **prova de posse**, versão 2, desde a X4c-3): a do **próprio aparelho** (§2, com a chave de assinar das
  públicas `aparelho`), contexto `certificado-aparelho-posse`, sobre o **mesmo** corpo. Diz "sou eu, e sou desta pessoa":
  sem ela, qualquer pessoa conseguiria apresentar como seu um aparelho alheio, só com as chaves públicas dele (que
  andam em todo envelope). **Todo aparelho novo traz a versão 2.**
- **A versão 1** (sem `posse`; a de antes de 02/12/2026) continua valendo **só para o aparelho que já estava registrado**
  assim. A ponte do Ekfrase recusa a versão 1 para um aparelho novo (o erro `versao`), e quem guarda
  certificados não troca a pessoa de um endereço que já tem dono, a não ser por um certificado com a posse no lugar de
  um sem ela (o porteiro, `../envelopes/README.md` §3).
- Exatamente esses campos para a versão (1: `v`, `pessoa`, `aparelho`, `nome`, `criado`, `assinatura`; 2: os mesmos e
  `posse`; a revogação: `v`, `pessoa`, `aparelho`, `quando`, `assinatura`): campo a mais ou a menos, ou outra versão, é
  `formato`.
- `nome`: em NFC, sem espaço nas pontas, de 1 a 60 caracteres (pontos de código), e que possa ser assinado (§3).
- `criado` e `quando`: milissegundos desde 1970 (inteiro ≥ 0). Servem para mostrar; nada depende da hora.
- **Conferir um certificado:** (1) o formato → `formato`; (2) a assinatura da pessoa → `assinatura`; (3) na versão 2, a
  posse com a chave do aparelho → `posse`. Quem confere fica sabendo se o certificado tem a posse (`posse: true|false`).
- **Conferir um aparelho:** (1) o certificado, como acima; (2) se se espera uma pessoa, o endereço das públicas dela →
  `outra-pessoa`; (3) qualquer revogação **válida** da mesma pessoa para o mesmo endereço → `revogado`. Revogação
  estragada, de outra pessoa ou de outro aparelho é ignorada.
- Casos: `certificados.json` (os objetos e as conferências esperadas: a versão 1, a 2, a 2 com um byte da posse mexido
  → `posse`, a 2 sem a posse → `formato`).

## 5. A caixa para uma pessoa
- É o **HPKE** (RFC 9180) no modo base, numa mensagem só: KEM `0x0020` DHKEM(X25519, HKDF-SHA256), KDF `0x0001`
  HKDF-SHA256, AEAD `0x0003` ChaCha20-Poly1305. `info = utf8("ekfrase/caixa/" + contexto)`, `aad` vazio.
- **Formato:** `caixa = enc (32 bytes) ‖ cifrado (a mensagem + 16 bytes)`.
- O contexto casa com `^[a-z][a-z0-9-]{0,62}(:[A-Za-z0-9._-]{1,128}){0,4}$`. Os de hoje: `chave-doc:<doc>:<época>`
  (§7), `semente-da-pessoa` (um aparelho aberto entrega a semente da pessoa a um aparelho novo dela, §11) e
  `caixa-da-pessoa:<g>` (a geração `g` da chave de caixa, §9).
- A caixa não diz quem a fechou; quando importa, quem fecha assina por fora.
- Casos: `caixa.json` (com a chave de uso único fixa, para dar os mesmos bytes).

## 6. O kit de recuperação (as 12 palavras)
- As 12 palavras **são** a semente da pessoa: o BIP39 de 128 bits (16 bytes + 4 bits de conferência do SHA-256), com
  a lista oficial em **português** (2048 palavras sem acento; as 4 primeiras letras identificam cada uma) ou em inglês.
  As duas listas não têm palavra em comum: o idioma sai das palavras.
- Ao ler: NFKD, tirar as marcas (acentos), minúsculas, separar por tudo o que não é letra de `a` a `z`; cada palavra
  vale se estiver na lista ou se for o começo (4 letras ou mais) de exatamente uma palavra da lista.
- Erros: `quantidade` (não são 12), `palavra-desconhecida` (com as posições), `conferencia` (os 4 bits não batem).
- Casos: `kit.json`.

## 7. A chave de documento por época
- 32 bytes sorteados por documento e por época (a época 0 é a primeira; nasce uma nova quando alguém sai).
- **Cifrar:** XChaCha20-Poly1305 com nonce sorteado de 24 bytes; `cifrado = nonce ‖ texto cifrado (+16)`.
- **Dados associados:** `utf8("ekfrase/doc/v1") ‖ 0x00 ‖ utf8(doc) ‖ 0x00 ‖ época (u32, big-endian) ‖ aad`. O `doc`
  casa com `^[A-Za-z0-9._-]{1,128}$` (o UUID v7 do documento).
- **Entregar a chave:** a caixa (§5) para a pública de `cifrar` de quem recebe, contexto `chave-doc:<doc>:<época>`,
  com os 32 bytes dentro.
- Casos: `documento.json`.

## 8. O cofre com senha
- **Parâmetros:** `{ "alg": "argon2id", "m": <KiB>, "t": <passadas>, "p": <faixas>, "sal": b64u(16 bytes) }`.
  Aceitos: `19456 ≤ m ≤ 262144`, `2 ≤ t ≤ 10`, `1 ≤ p ≤ 4`; o padrão é `m = 19456, t = 2, p = 1` (o mínimo da OWASP).
  **Fora disso, recusar**, venham de onde vierem (um servidor não pode pedir um Argon2id fraco nem um enorme).
- **Da senha às chaves:** `mestra = Argon2id(senha em NFC, em UTF-8; sal; m, t, p; versão 0x13; 32 bytes)`;
  `entrar = HKDF-SHA256(ikm = mestra, sal = vazio, info = utf8("ekfrase/senha/entrar"), 32)` (vai ao servidor no
  login) e `cofre = HKDF-SHA256(…, info = utf8("ekfrase/senha/cofre"), 32)` (nunca sai do aparelho). No libsodium: o
  `crypto_pwhash` com `ALG_ARGON2ID13`, `opslimit = t` e `memlimit = m × 1024` (ele só faz `p = 1`).
- **O cofre:** `{ "v": 1, "kdf": <parâmetros>, "nonce": b64u(24 bytes), "cifrado": b64u(…) }`, com XChaCha20-Poly1305
  e a chave `cofre`; os dados associados são `utf8("ekfrase/cofre/v1") ‖ 0x00 ‖` o JSON canônico de `{"v":1,"kdf":…}`.
  Dentro, a semente da pessoa (16 bytes).
- **Trocar a senha:** abrir com a antiga e fechar com a nova, com sal novo; o servidor recebe a chave de entrar nova.
- Casos: `cofre.json` (a mestra, as duas chaves e um cofre que abre).

## 9. A chave de caixa da pessoa, por gerações (X2)
- As entregas para a **pessoa** (as chaves de documento dos convites, X4) não vão para a pública de `cifrar` da identidade
  (§1): vão para a **chave de caixa** da geração atual. A geração `g` (inteiro de 1 a 1 000 000) é
  `segredo = HKDF-SHA256(ikm = semente da pessoa, sal = utf8("ekfrase/caixa/v1"), info = utf8("geracao:" + g), 32)`, o
  segredo de um X25519. O kit refaz todas as gerações.
- **A declaração** (o que a ponte guarda e entrega a quem quer mandar uma chave):
  `{ "v": 1, "pessoa": <públicas>, "geracao": g, "cifrar": b64u(pública da geração), "quando": <ms>, "assinatura": "<b64u>" }`,
  assinada pela pessoa (§2, contexto `caixa-da-pessoa`) sobre o JSON canônico sem `assinatura`; exatamente esses campos.
  Quem manda uma chave confere a assinatura com a pública da pessoa antes de fechar a caixa.
- **Revogar um aparelho** faz nascer a geração `g + 1`. Quem revoga a entrega aos aparelhos que ficam numa caixa (§5) com o
  contexto `caixa-da-pessoa:<g+1>` e os 32 bytes do segredo dentro.
- Os aparelhos guardam as gerações que receberam, **nunca a semente da pessoa** (ela só fica aberta por instantes: ao entrar,
  trocar a senha, revogar ou refazer o cofre pelo kit).
- Casos: `geracoes.json`.

## 10. O cofre assinado (X2)
- Para guardar ou trocar o cofre (§8) na ponte, a pessoa assina o JSON canônico do cofre inteiro (`{v, kdf, nonce,
  cifrado}`) com o contexto `cofre-da-pessoa` (§2). A ponte confere com a pública de assinar da pessoa daquela conta: quem
  só tem a sessão, ou trocou a senha pelo e-mail, não põe outro cofre no lugar.
- Casos: `geracoes.json` (`cofre`, sobre o cofre de `cofre.json`).

## 11. A guarda dividida (X2, "confirme no outro aparelho")
- O aparelho guarda a semente da pessoa cifrada: `guarda` = 32 bytes sorteados; `guardado = { "v": 1, "nonce": b64u(24
  bytes), "cifrado": b64u(…) }`, XChaCha20-Poly1305 com a chave `guarda` e os dados associados
  `utf8("ekfrase/guarda/v1") ‖ 0x00 ‖ utf8(endereço do aparelho)`; dentro, os 16 bytes da semente.
- A `guarda` vai à ponte (que a guarda com o aparelho) e é apagada do aparelho; o `guardado` fica só no aparelho. A ponte
  entrega a `guarda` só para atender o pedido de um aparelho novo da mesma conta (o aparelho aberto abre a cópia e manda a
  semente ao novo numa caixa, contexto `semente-da-pessoa`, §5) e apaga a guarda quando o aparelho é revogado ou sai.
- **O código do aparelho** (as duas telas mostram o mesmo): `n = u32 big-endian dos 4 primeiros bytes de
  SHA-256(utf8("ekfrase/codigo-aparelho/v1") ‖ 0x00 ‖ cifrar ‖ assinar)` (as públicas do aparelho novo), `n mod 10⁶` com
  6 algarismos, escrito `"ddd ddd"`. Serve para aprovar o aparelho certo; contra um servidor mal-intencionado, quem
  protege no Motor é o PAKE do pareamento (ARQUITETURA §9.3).
- Casos: `geracoes.json` (`guarda`, `aparelho.codigo`).

## 12. A prova da sessão (X2)
- A ponte sorteia um desafio por sessão (64 letras hex). O aparelho assina `utf8(desafio)` com a chave DELE (§2, contexto
  `sessao-aparelho`); a ponte confere com a pública de assinar do certificado e liga a sessão ao aparelho (revogar o
  aparelho tira a sessão dele).
- Casos: `geracoes.json` (`sessao`).

## 13. O pedido assinado pelo aparelho (X2c-4)
Sem a senha e sem sessão (a senha foi redefinida pelo e-mail e as sessões caíram), um aparelho da pessoa ainda prova quem
é com a chave DELE e pede à ponte uma de três coisas:
```json
{ "v": 2, "servidor": "<o nome do servidor, §17>", "pessoa": "<endereço da pessoa>",
  "aparelho": "<endereço de quem assina>", "acao": "tirar", "alvo": "<endereço do aparelho a tirar>",
  "desafio": "<64 letras hex>", "assinatura": "<b64u>" }
```
- `servidor` (versão 2, X13-9): o mesmo aparelho pode estar na conta da pessoa em dois servidores, e sem o nome um deles repassaria o
  desafio do outro. O nome errado responde `outro_servidor` (409), e nunca `assinatura`, porque com `assinatura` o app apaga as chaves deste aparelho.
- **A versão 1** é igual, sem o `servidor`. O Servidor Ekfrase a recusa (`versao`). A ponte ainda a aceita, pelos apps de antes, só na conta
  que nunca mudou de servidor.
- `acao`: `ver` (o aviso "a senha foi redefinida em <data>" e os aparelhos da conta), `tirar` (o `alvo` perde a guarda,
  as sessões e o "lembrar" e fica marcado "tirado"; a revogação de verdade, com a geração nova, vem quando o cofre abrir)
  ou `cancelar` (a senha de antes volta a valer e quem redefiniu perde a sessão). `alvo` só no `tirar`, e diferente de
  `aparelho`; nos outros, `null`. Exatamente esses campos: campo a mais ou a menos é `formato`.
- A assinatura é do **aparelho** (§2, contexto `pedido-aparelho`) sobre o JSON canônico (§3) do objeto **sem** o campo
  `assinatura`. O `desafio` é o que a ponte sorteou para o pedido (vale uma vez e por poucos minutos).
- **Conferir:** o formato; o desafio igual ao esperado; o aparelho da `pessoa` registrado na conta, sem revogação e sem
  "tirado"; e a assinatura com a pública de assinar do certificado dele (§4). Qualquer falha tem a mesma resposta.
- Casos: `geracoes.json` (`pedido`: um `tirar` e um `cancelar` assinados pelo `aparelho` do mesmo arquivo; `pedido_v1`, os mesmos sem o servidor).

## 14. O que é só da pessoa (X6)
O que todos os aparelhos da pessoa têm de achar sozinhos, sem combinar nada por servidor nenhum, e que ninguém de fora
refaz. Sai dos segredos das gerações da chave de caixa (§9), que todo aparelho da pessoa guarda e o kit refaz:
`derivar(segredo, uso, nome, n) = HKDF-SHA256(ikm = segredo, sal = utf8("ekfrase/da-pessoa/v1"), info = utf8(uso + ":" + nome), n)`.
- **O índice de um app** (a lista dos mundos do Maker, com as chaves deles): com o segredo da geração **1**, que nunca
  muda, e `nome` = o id do app (`^[a-z0-9][a-z0-9.-]{0,63}$`):
  - o id do documento = os 16 bytes de `derivar(g1, "indice", nome, 16)` escritos como UUID versão 4 (os bits da versão
    e da variante postos como no RFC 9562: o servidor não distingue este id dos sorteados);
  - o sal do espaço = `b64u(derivar(g1, "espaco", nome, 16))`; o nome do espaço é o do transporte §5.1
    (`nomeDoEspaco(pessoa, sal)`).
- **A chave de um documento só da pessoa** na época `e`: `derivar(segredo da geração e + 1, "chave", doc, 32)`. Revogar
  um aparelho faz nascer a geração seguinte (§9) e, com ela, a época seguinte: o aparelho revogado não lê o que vier
  depois. O aparelho guarda uma época para cada geração que tem; a atual é a da geração mais nova.
- **Por que tirada, e não sorteada e guardada:** dois aparelhos que abrem a época nova ao mesmo tempo (os dois viram a
  geração nova) chegam à MESMA chave; com chaves sorteadas, uma das duas perderia e o que foi cifrado com ela não abriria
  mais nos outros aparelhos.
- Na X6 (parte 1), os mundos do Maker são documentos só da pessoa e usam esta chave.
- Casos: `da-pessoa.json` (as gerações 1 e 2 da semente `000102…0f`, o índice do `maker` e do `writer`, duas épocas).

### 14.1 As épocas de um documento compartilhado (X6b)
Depois que o dono compartilha um documento (a lista de membros, `../membros/README.md`), as épocas novas (alguém saiu, ou
o dono revogou um aparelho dele) não seguem mais "época = geração − 1": a época dos outros tem de crescer sempre, e o dono
tem de refazer a chave sozinho em todos os aparelhos dele.
- **O número:** `época = g × 2²⁰ + k`, em que `g` (de 1 a 4095) é a geração da chave de caixa do dono que faz a chave e
  `k` conta as épocas abertas na mesma geração. A época seguinte a `atual`, feita com a geração `g` (a mais nova do
  aparelho), é `max(g × 2²⁰, atual + 1)`; se esse número pedir uma geração que o aparelho não tem (outro aparelho do dono
  já abriu uma época numa geração mais nova), o aparelho espera a geração chegar.
- **A geração de uma época:** abaixo de 2²⁰, `época + 1` (o §14); de 2²⁰ em diante, `⌊época / 2²⁰⌋`.
- **A chave:** abaixo de 2²⁰, a do §14; de 2²⁰ em diante, `derivar(segredo da geração, "chave", doc + ":" + época, 32)`
  (o `:` não aparece num id de documento, então nunca coincide com a do §14).
- Dois aparelhos do dono que abrem a mesma época ao mesmo tempo (os dois tiram alguém) chegam ao mesmo número e à mesma
  chave. Os membros recebem a chave pela lista (as entregas).

## 15. A senha nova pelo kit (X13-2)
Num servidor sem e-mail não há link de "esqueci a senha". Quem tem o kit de 12 palavras (§6) refaz a chave da pessoa e
assina com ela a senha nova:
```json
{ "v": 2, "servidor": "<o nome do servidor, §17>", "pessoa": "<endereço da pessoa>", "entrar": "<b64u, 32 bytes>",
  "cofre": { "…": "o cofre do §8" }, "desafio": "<64 letras hex>", "assinatura": "<b64u>" }
```
- `entrar` é a chave de entrar da senha nova e `cofre`, a semente da pessoa fechada com a chave do cofre da mesma senha
  (§8). O `kdf` que o servidor passa a responder no `conta/parametros` é o de dentro do `cofre`. Exatamente esses campos:
  campo a mais ou a menos é recusado.
- A assinatura é da **pessoa** (§2, contexto `senha-pelo-kit`) sobre o JSON canônico (§3) do objeto **sem** o campo
  `assinatura`. O `desafio` é o que o servidor sorteou para o pedido (vale uma vez e por poucos minutos).
- **Conferir:** o formato; o desafio igual ao esperado; uma conta com essa `pessoa`; e a assinatura com a pública de
  assinar que o servidor guarda dela. Qualquer falha tem a mesma resposta (`kit_conta`). A conta se acha pelo endereço da
  pessoa, então o pedido não leva e-mail nem diz se um e-mail tem conta.
- Aceito o pedido, o servidor troca a senha e o cofre, derruba as outras sessões e o "lembrar" de todos os aparelhos e
  avisa a conta.
- **Só num servidor sem e-mail.** Onde há e-mail, a rota não existe (`rota`, 404): ali, a senha nova pede o e-mail, e um
  kit roubado sozinho não abre a conta. O servidor que aceita a senha pelo kit diz `"kit": true` junto do
  `email_desligado`; sem esse campo, o app manda a pessoa falar com quem cuida do servidor.
- **O `servidor` (versão 2, X13-9):** a mesma pessoa pode ter conta em dois servidores. Sem o nome, um deles pediria o desafio ao outro, o daria a
  quem usa o kit e levaria para lá a senha assinada. O nome de outro servidor responde `outro_servidor` (409). A versão 1, sem o campo, não vale mais (`versao`).
- Casos: `geracoes.json` (`senha_pelo_kit`: a pessoa do mesmo arquivo, com o cofre e a chave de entrar de `cofre.json`).

## 16. Entrar na conta por uma mídia (M1)
Um aparelho que nunca fala com o servidor pede para entrar na conta por um arquivo, um aparelho da pessoa com internet aprova e a resposta
volta por outro arquivo. Nem a senha, nem o código, nem a semente da pessoa vão na mídia.

**O código** tem 10 letras do alfabeto `ABCDEFGHJKMNPQRSTUVWXYZ23456789`, sorteadas com a mesma chance, e aparece só na tela do aparelho
novo (`KQ7M3-XPA4R`). Para ler o que a pessoa digitou: maiúsculas, sem espaços nem traços, e exatamente 10 letras do alfabeto.
- `K = Argon2id(código, sal, m = 65536, t = 3, p = 1)` e, do `K`, a chave do cofre como no §8. O `kdf` do pedido tem de ter exatamente estes
  parâmetros: outro é recusado, mais leve ou mais pesado.
- Dessa chave, por HKDF-SHA256 sem sal, 32 bytes cada: `ekfrase/midia/pedido` (a prova do pedido) e `ekfrase/midia/resposta` (a da resposta).
- As duas provas são HMAC-SHA256 do JSON canônico (§3) do objeto **sem** o campo `prova`.

**A ficha** diz quem pede, assinada pelo próprio aparelho (§2, contexto `ficha-de-entrada`) sobre o objeto sem `assinatura`:
```json
{ "v": 1, "aparelho": { "assinar": "…", "cifrar": "…" }, "nome": "<como no §4>", "criado": 0, "assinatura": "<b64u>" }
```
**O pedido:** `{ "v": 1, "ficha": {…}, "kdf": {…}, "prova": "<b64u, 32 bytes>" }`.

**A resposta:**
```json
{ "v": 1, "pedido": "<b64u(SHA-256(JSON canônico do pedido inteiro))>", "certificado": {…}, "caixa": "<b64u>", "prova": "<b64u>" }
```
- `certificado` é o da versão 2 (§4) **sem** o campo `posse`: a pessoa assina o mesmo corpo de sempre, com o `nome` e o `criado` da ficha. O
  aparelho novo, ao receber, faz a `posse` e o completa. O resultado é igual ao de quem entrou pela internet. Sem a `posse`, ele não vale
  como certificado em lugar nenhum.
- `caixa` é a do §5 para o aparelho novo, contexto `entrada-por-midia`, com
  `{ "v": 1, "geracoes": { "1": "<b64u, 32 bytes>", … }, "declaracao": {…}, "dados": … }`: os segredos da chave de caixa (§9) de 1 até a geração
  de agora, a declaração assinada da de agora e o que o app precisar (a conta). A semente não vai, nem uma geração futura: com ela, o aparelho
  tirado da conta continuaria lendo.

**Quem aprova confere** a forma do pedido, a assinatura da ficha e a prova com o código digitado. **O aparelho novo confere**, nesta ordem: a
forma; que `pedido` é o do pedido dele (`outro-pedido`); a assinatura da pessoa no certificado (`certificado`); a prova (`prova`); que o
certificado é deste aparelho, com o nome e a data do pedido (`certificado`); a caixa; que a declaração é da mesma pessoa; e que o segredo da
geração de agora dá a pública declarada.

**Por que 10 letras:** quem acha a mídia testa códigos sem limite no próprio computador. São 31¹⁰ (uns 49 bits) com um Argon2id de 64 MiB em cada
tentativa. O código barra as duas trocas: um pedido de outro aparelho no lugar do verdadeiro, e uma resposta que poria o aparelho na conta de
outra pessoa.
- Casos: `por-midia.json`.

## 17. O nome do servidor (X13-9)
A mesma pessoa pode ter conta em mais de um servidor. O que ela assina para um não pode servir ao outro, então o pedido leva o nome de quem o recebe:
- num endereço `https`, a **origem**: `https://ekfrase.com`, `https://escola.exemplo:8443` (minúsculas, sem a porta de sempre, sem `/` no fim);
- nos outros, **`no:` e o endereço do nó**, as 32 letras hex do descritor (`../nos/README.md`): `no:00112233445566778899aabbccddeeff`;
- a origem em `http` só serve ao servidor que não tem chave de nó, que é a ponte no computador de quem desenvolve.

**O servidor** compara com o nome que ele sabe ter, da configuração ou da chave dele. Nunca com o cabeçalho `Host` nem com outra coisa que veio no pedido: quem repassa um desafio repassa também
o cabeçalho. O Servidor Ekfrase tem sempre o `no:` e, atendendo por `https`, a origem que quem cuida dele escreveu. A ponte tem um só, o `site` dos segredos dela.

**O app** tira o nome do endereço em que está falando. Em `https`, é a origem, e ele não pergunta nada. Em `http`, é o que o servidor diz no campo `servidor` do `conta/eu`, e **o app recusa um
nome `https` que venha de um endereço `http`**: seria um servidor da rede se passando pelo ekfrase.com. O servidor que não diz nenhum `servidor` é de antes da X13-9 e não entende estes pedidos.

O que isto não resolve:
- Em `http`, no primeiro contato, o app acredita em quem respondeu. Um intruso na rede da casa pode dizer o nome de outro nó da mesma rede.
- **A senha não leva nome de servidor.** O `entrar` (§8) sai da senha e do sal, e o sal quem diz é o servidor. Quem digita num servidor mal-intencionado a mesma senha e o mesmo e-mail que usa noutro pode receber dele o sal
  daquele outro, que qualquer um obtém pelo `conta/parametros`, e entregar assim a chave de entrar de lá. Essa chave abre a conta, e não abre o cofre: os textos seguem cifrados. Um app pode lembrar de qual servidor é cada sal e recusar
  o mesmo sal noutro nome. O nosso ainda não faz isso.
- Casos: `conta.json` (`nomes`).

## 18. A pessoa pede a conta (X13-9)
O pacote das chaves que cria uma conta (`conta/criar`, `conta/cadastro`, `chaves/pessoa` e a conta de antes que ganha chaves) tem estes campos:
```json
{ "entrar": "<b64u, 32 bytes>", "cofre": { "…": "§8" }, "assinatura_cofre": "<b64u, §10>", "caixa": { "…": "a declaração da geração de agora, §9" },
  "certificado": { "…": "o deste aparelho, §4" }, "guarda": "<b64u, 32 bytes, §11>", "prova": "<b64u, §12>",
  "declaracoes": [ "…" ], "aparelhos": [ { "certificado": { "…": "§4" }, "revogacao": null } ],
  "pedido": { "v": 1, "pessoa": "<endereço da pessoa>", "servidor": "<o nome do servidor, §17>", "pacote": "<b64u, 32 bytes>",
    "desafio": "<64 letras hex>", "assinatura": "<b64u>" } }
```
- **O `pedido`** é assinado pela **pessoa** (§2, contexto `criar-conta`) sobre o JSON canônico dele sem a `assinatura`. `pacote` é o SHA-256 do JSON canônico do pacote inteiro sem o campo `pedido`, e
  `desafio` é o da sessão (o mesmo da `prova`). É obrigatório em toda conta nova. Com ele, ninguém no caminho troca a chave de entrar, tira uma revogação ou leva o pacote a outro servidor.
- **`declaracoes` e `aparelhos`** vêm juntos, e só quando a pessoa já existe em outro servidor:
  - `declaracoes`: as gerações da chave de caixa antes da de agora, todas, da 1 em diante e em ordem (vazia na geração 1). No máximo 200: cada uma nasceu de um aparelho revogado.
  - `aparelhos`: de 1 a 200, com os revogados e a revogação de cada um, no formato do `rede/entrar` (`../transporte/README.md` §5.13). O aparelho que pede está entre eles, sem revogação.
  - Sem os dois campos, a pessoa nasce ali, e a `caixa` tem de ser a da geração 1.
- **Conferir**, nesta ordem: os campos exatos; o `servidor` do pedido (`outro_servidor`, 409); o cofre, a caixa, o certificado, a prova e o pedido, todos da mesma pessoa (`chaves`); que o aparelho que pede não
  foi revogado, na lista ou no que o servidor já sabia (`revogado`, 409). Sem o campo `pedido`, o app é de antes: `versao`.
- Um aparelho da lista que não confere, ou que já é de outra conta dali, fica de fora, e a conta nasce sem ele. As revogações que o servidor já tinha continuam valendo, mesmo que o pacote não as traga.
- A pessoa que já está ali pelo segundo caminho (`rede/entrar`) ganha com este pacote a senha, o cofre e o e-mail. O código do servidor não é pedido: quem assina é a própria pessoa. Se ela já tem conta com
  senha ali, a resposta é `conta_daqui` (409), e o app entra nela com a senha.
- Casos: `conta.json` (`pacote`).

## 19. A pessoa avisa o servidor que ela deixou (X13-9)
```json
{ "v": 1, "pessoa": "<endereço da pessoa>", "servidor": "<o nome do servidor que a conta deixa, §17>",
  "para": "https://ekfrase.com/", "desafio": "<64 letras hex>", "assinatura": "<b64u>" }
```
- Assinado pela **pessoa** (§2, contexto `mudar-conta`), sobre um desafio do `chaves/desafio`. `para` é o endereço da web do servidor em que a conta está agora: `http` ou `https`, terminado em `/`, sem usuário,
  busca nem `#`, com até 300 letras.
- O servidor passa a guardar a conta como segundo caminho: saem a senha, o cofre e o e-mail, e ficam a pessoa, os aparelhos e os documentos. Ele guarda à parte o resumo da chave de entrar e o `para`, e responde
  `conta_mudou` (409, com o `para`) **só a quem entra com a senha certa ou ainda tem a sessão de antes**. A senha errada responde como sempre.
- O app pergunta antes de trocar de servidor. O `para` diz aonde a pessoa disse que foi, e não que aquele servidor mereça confiança.
- Com o cofre trancado, a conta não sai (`trancado`, 409). Também não sai enquanto vale o "não fui eu" de uma troca de e-mail, que dura 7 dias: a resposta é `email_recente` (409, com `ate`). Sem isso, quem tomasse a conta e trocasse o
  e-mail apagaria com este pedido o link que a devolve ao dono.
- Hoje só o Servidor Ekfrase aceita este pedido.
- Casos: `conta.json` (`mudanca`).
