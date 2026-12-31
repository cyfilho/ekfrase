<!-- SPDX-License-Identifier: MPL-2.0 -->
# A lista de membros de um espaço (versões 1 e 2)

Quem participa de um espaço e com que papel (`docs/ARQUITETURA.md` §6.3 e §12.3), e como as chaves das épocas chegam a cada um.
A implementação de referência é `packages/sincronia` (`src/membros.ts`, `marco.ts` e `ramos.ts`); os casos de conformidade estão em `casos.json` (v1),
`casos-v2.json` e `casos-v2-admin.json` (v2) e `casos-marco.json` (o marco da saída e os dois ramos, §8 e §9), lidos por
`tests/membros-conformidade.test.ts` e `tests/marco-conformidade.test.ts` (`npm run conformidade`). As peças são as da identidade
(`../identidade/README.md`: a assinatura com contexto §2, o JSON canônico §3, o certificado §4, a caixa §5, a chave por
época §7, as gerações da chave de caixa §9 e as épocas do dono §14.1). As rotas da ponte: `../transporte/README.md` §5.9.

Convenções: as de sempre (**b64u** sem `=` e canônico; **hex** minúsculo; `‖` junta bytes).

## 1. A entrada
A lista é um **registro que só cresce**. Cada entrada é um objeto com **exatamente** estes campos:

```json
{ "v": 1, "espaco": "<nome do espaço>", "n": 3, "anterior": "<id da entrada 2>", "quando": 1796300000000,
  "certificado": <o certificado do aparelho que assina>, "acao": "convite",
  "pessoa": null, "papel": "editor", "sal": null, "epoca": null, "codigo": "<b64u, 32 bytes>",
  "ate": 1796900000000, "alvo": null, "segredo": null, "chaves": [], "assinatura": "<b64u, 64 bytes>" }
```

- `n`: 1, 2, 3… (no máximo 1000); `anterior`: o **id** da entrada `n − 1`, e `""` na primeira.
- **O id** de uma entrada é `b64u(SHA-256(JSON canônico da entrada inteira, com a assinatura))`.
- **A assinatura** é a do aparelho do `certificado` (identidade §2, contexto **`membros-espaco`**) sobre o JSON canônico
  da entrada **sem** o campo `assinatura`. O certificado vai dentro: quem confere não pergunta a ninguém de quem é o
  aparelho. A pessoa que assina (o **autor**) é a do certificado.
- `quando`: milissegundos desde 1970 (só serve para o convite: §3).
- `pessoa`: as públicas de uma pessoa (`{assinar, cifrar}`, identidade §1); `papel`: `dono`, `editor` ou `leitor`;
  `sal`: b64u de 16 bytes; `epoca`: inteiro de 0 a 2³² − 1 que tenha geração (identidade §14.1); `codigo` e `segredo`:
  b64u de 32 bytes; `ate`: milissegundos; `alvo`: o `n` de outra entrada.
- `chaves`: até 200 **entregas** `{para, epoca, geracao, caixa}`, exatamente esses campos: `para` = o endereço da pessoa
  que recebe; `caixa` = b64u (até 256 letras) da caixa (identidade §5) para a pública da geração `geracao` da chave de
  caixa dela (identidade §9), com o contexto `chave-doc:<doc>:<época>` e os 32 bytes da chave dentro.
- O JSON canônico da entrada sem a assinatura tem no máximo 64 KiB.

**Os campos de cada ação** (os outros são `null`, e `chaves` é a lista vazia):

| `acao` | usa | quem assina |
|---|---|---|
| `dono` | `pessoa`, `papel` (= `dono`), `sal`, `epoca` | um aparelho da `pessoa` |
| `convite` | `papel` (`editor`/`leitor`), `codigo`, `ate` | um aparelho do dono |
| `cancela` | `alvo` (o convite) | um aparelho do dono |
| `aceita` | `pessoa`, `papel`, `alvo` (o convite), `segredo`, `chaves` | um aparelho da `pessoa` |
| `papel` | `pessoa`, `papel` (`editor`/`leitor`), `chaves` | um aparelho do dono |
| `sai` | `pessoa`, `epoca`, `chaves` | um aparelho do dono |
| `epoca` | `epoca`, `chaves` | um aparelho do dono |
| `marco` | `marco`, um campo a mais que só ela tem (§8) | um aparelho do dono |

A `dono` é a entrada 1 e só ela; nenhuma outra tem o papel `dono`. Campo a mais, a menos, ou usado por quem não usa:
`formato`.

## 2. Conferir uma entrada (a forma)
Na ordem; a primeira que falha dá o erro:
1. a forma (§1) → `formato`;
2. o certificado (identidade §4: o formato, a assinatura da pessoa e, na versão 2, a posse) → `certificado`;
3. a assinatura da entrada com a pública de assinar do aparelho do certificado → `assinatura`.

## 3. A lista (as regras)
As entradas valem em ordem; a primeira que não cabe invalida a lista dali em diante (quem lê não usa uma lista com
buraco). O erro de cada regra:
- **`ordem`**: o `espaco` não é o da lista; o `n` não é o da última + 1; o `anterior` não é o id da última; a primeira
  não tem `n = 1` e `anterior = ""`; uma `dono` depois da primeira.
- **`quem`**: a `dono` assinada por quem não é a `pessoa`; `convite`, `cancela`, `papel`, `sai` e `epoca` assinadas por
  quem não é o dono; o `aceita` em que a `pessoa` não é o autor.
- **`regra`**:
  - `dono`: o nome do espaço tem de ser `nomeDoEspaco(endereço da pessoa, sal)` (`../transporte/README.md` §5.1). A
    `epoca` é a época de agora do documento quando o dono compartilhou (a do §14 da identidade, em geral 0).
  - `convite`: o papel `editor` ou `leitor`.
  - `cancela`: o `alvo` é um convite ainda não usado nem cancelado.
  - `aceita`: o `alvo` é um convite não usado nem cancelado, com `quando ≤ ate`; `SHA-256(segredo) = codigo`; a pessoa não
    é o dono nem membro; o `papel` é o do convite; as `chaves` só para a própria pessoa. O convite fica **usado** (uma
    vez só).
  - `papel`: a `pessoa` é membro; o papel `editor` ou `leitor`; as `chaves` só para ela.
  - `sai`: a `pessoa` é membro; a `epoca` é **maior** que todas as de antes; as `chaves` são dessa época e só para quem
    fica. Quem sai guarda o papel que tinha e a época da saída (§4).
  - `epoca`: maior que todas as de antes; as `chaves` dessa época, só para membros.
- **As entregas que valem** são as das entradas do dono e as do `aceita` da própria pessoa (só para ela). Entrega para
  quem não pode recebê-la é `regra` (a entrada inteira não cabe).

**A ponte** (e o servidor da rede) confere igual e mais três coisas: o aparelho que assina é da conta que manda a
entrada, da pessoa de agora dela e sem revogação nem "tirar" (`aparelho` 403); as ações do dono só pela conta dona e o
`aceita` só por quem ainda não é membro (`quem` 403); o convite ainda vale **pelo relógio dela** (o `quando` da entrada
é de quem assinou). Quem lê não refaz essas três (não sabe das revogações de antes nem da hora do servidor).

**A conta que troca de pessoa** (as chaves novas de quem perdeu a senha e o kit) deixa de ser membro, na ponte, de todo espaço
que não é dela, e só volta por um convite aceito pela pessoa nova. A lista assinada não muda com isso: a pessoa de antes fica
nela até um `sai`.

## 4. O papel e as chaves
- **O papel** de uma pessoa: o dono é `dono`; um membro, o da última `aceita`/`papel` dele; quem saiu, nenhum — **menos**
  para um envelope de uma época **anterior** à da saída dele: ali vale o papel que tinha (o que escreveu antes de sair
  continua no documento). Sem lista (nenhuma entrada), o espaço é só do dono, como na X6, parte 1.
- **As épocas** do espaço são a da `dono` e as de cada `sai`/`epoca`, em ordem; **a de agora** é a última.
- **As chaves do dono:** nenhuma entrega; ele refaz cada época pelas gerações da chave de caixa dele: as do §14 da
  identidade até a da `dono` e, para as de número ≥ 2²⁰, a do §14.1 (`chaveDoDono`). Dois aparelhos do dono que abrem a
  mesma época ao mesmo tempo chegam à mesma chave.
- **As chaves de um membro:** as entregas para ele que abrem com as gerações que tem; antes de a lista ter as dele, as
  do link (§5).
- **Quando nasce uma época:** quando o dono tira alguém (`sai`) e quando um aparelho do dono vê que tem uma geração mais
  nova que a da época de agora (revogou um aparelho dele: `epoca`). O número é `epocaSeguinte(de agora, geração mais
  nova)` (identidade §14.1); o aparelho que ainda não tem a geração daquele número espera.
- **O dono completa as chaves:** um membro sem a entrega da época de agora (entrou por um link de antes da época nova)
  recebe uma entrada `papel` com o mesmo papel e a entrega.
- **O que quem saiu já viu fica com ele.** A época nova não chega a ele; o que já estava no aparelho dele continua lá.

## 5. O convite por link
O dono assina um `convite` com o `codigo` = SHA-256 de 32 bytes sorteados (o **segredo**) e manda o link. O que vai
**depois do `#`** (o navegador nunca manda ao servidor):

```
<espaço>~<n do convite>~<b64u do segredo>~<doc>~<época>.<b64u da chave>,<época>.<b64u da chave>…
```

- `<doc>` é o documento das chaves (no Maker, o id do mundo); vão **todas** as épocas que o dono tem (de 1 a 64), para
  quem entra ler o que já está no documento.
- Quem recebe o link: pergunta ao servidor pelo convite (`POST docs/convite {espaco, n, segredo}`: a entrada do dono, a
  do convite e a última da lista), confere as duas entradas (§2, e o certificado da do convite é de um aparelho do
  dono), assina o `aceita` com as chaves do link **refechadas para a geração mais nova da própria chave de caixa** (assim
  os outros aparelhos dela também as têm) e manda.
- O convite vale **uma vez** e até `ate`. O cancelado, o usado, o vencido, o segredo errado e o espaço que não existe
  dão a mesma resposta (`convite` 404).

## 6. A versão 2: vários documentos, papéis de escrita/comentário e escopos por capítulo (X9)

A **versão 1** (acima) permanece inalterada para espaços de um único documento (como o Maker). A **versão 2** serve a espaços com vários documentos e controle de acesso por capítulo (Writer X9 e futuros apps). Uma lista não mistura `v: 1` e `v: 2` (misturar dá `regra`).

### 6.1 A entrada `v: 2`
Cada entrada `v: 2` tem **exatamente** os 20 campos: os 17 da `v: 1` (com `"v": 2`) mais `"escopos"`, `"escopo"` e `"fechado"`.
Desde a B7, pode ter também o 21º, `"arvore"` (§6.7); o que esta seção diz vale para as duas, e o que só existe com o
`arvore` (o papel `admin` e o escopo `caps`) está marcado:

```json
{ "v": 2, "espaco": "<nome do espaço>", "n": 2, "anterior": "<id da entrada 1>", "quando": 1796300001000,
  "certificado": <certificado do aparelho>, "acao": "convite",
  "pessoa": null, "papel": "escritor", "escopos": ["capa", "cap:0123456789abcdef"], "escopo": null, "fechado": null,
  "sal": null, "epoca": null, "codigo": "<b64u, 32 bytes>", "ate": 1796900000000, "alvo": null, "segredo": null,
  "chaves": [], "assinatura": "<b64u, 64 bytes>" }
```

- **`papel`:** na `v: 2`, aceita `dono`, `editor`, `escritor`, `comentador` e `leitor` (os quatro últimos para convite e `papel`);
  com o `arvore`, também `admin`, e o `editor` sai dos convites (§6.7).
- **A tag de um capítulo:** `^[0-9a-f]{16}$` (8 bytes em hex; RA-1/B3: nunca `p`, que é o planejamento em `c.p.<uuid>`).
- **`escopos`:** lista não vazia de até 100 strings únicas, cada uma só `*`, `capa`, `plan` ou `cap:<tag>` (`^(?:\*|capa|plan|cap:[0-9a-f]{16})$`, RA-1/B4; ex.: `["*"]`, `["*", "cap:<tag>"]`, `["capa", "plan", "cap:<tag>"]`); com o `arvore`, também `caps` (`^(?:\*|capa|plan|caps|cap:[0-9a-f]{16})$`).
- **`escopo`:** `^cap:[0-9a-f]{16}$` (na ação `escopo`).
- **`fechado`:** booleano (`true` ou `false`, na ação `escopo`).
- **`epoca` na `dono` `v: 2`:** deve ser `>= 2²⁰` (`epocaSeguinte`, geração ≥ 1), senão `regra`.
- **`chaves` na `v: 2`:** entregas com 5 campos `{ "para", "escopo", "epoca", "geracao", "caixa" }`:
  - `escopo`: só `abertos`, `capa`, `plan` ou `cap:<tag>` (`^(?:abertos|capa|plan|cap:[0-9a-f]{16})$`); com o `arvore`, também `caps`.
  - `epoca`: `>= 2²⁰` e válida em `geracaoDaEpoca`.
  - `caixa`: HPKE para a pública da geração `geracao` do destinatário com contexto **`chave-escopo:<espaco>:<escopo>:<epoca>`** levando os 32 bytes de `K_escopo`.

**Os campos por ação na `v: 2`** (os demais são `null`, e `chaves` é `[]`):

| `acao` | usa | quem assina |
|---|---|---|
| `dono` | `pessoa`, `papel` (`= dono`), `sal`, `epoca` (`>= 2²⁰`) | um aparelho da `pessoa` |
| `convite` | `papel` (`editor`/`escritor`/`comentador`/`leitor`; com o `arvore`, `admin`/`escritor`/`comentador`/`leitor`), `escopos`, `codigo`, `ate` | um aparelho do dono (ou de um administrador, §6.7) |
| `cancela` | `alvo` (o convite) | um aparelho do dono (ou de um administrador) |
| `aceita` | `pessoa`, `papel`, `escopos`, `alvo`, `segredo`, `chaves` | um aparelho da `pessoa` |
| `papel` | `pessoa`, `papel` (como no `convite`), `escopos`, `chaves` | um aparelho do dono (ou de um administrador) |
| `sai` | `pessoa`, `epoca`, `chaves` | um aparelho do dono (ou de um administrador) |
| `sair` | `pessoa` | um aparelho da própria `pessoa` (não o dono) |
| `epoca` | `epoca`, `chaves` | um aparelho do dono (ou de um administrador) |
| `escopo` | `escopo` (`cap:<tag>`), `fechado` (bool), `epoca`, `chaves` | um aparelho do dono (ou de um administrador) |
| `marco` | `marco` (§8), só na entrada com o `arvore` | um aparelho do dono (ou de um administrador) |

Com o `arvore`, o campo vale `2` nas ações que abrem época (`dono`, `sai`, `epoca` e `escopo`) e `null` nas outras.

### 6.2 Regras da `v: 2`
Na lista com o `arvore` valem também as regras da §6.7: onde esta seção diz "o dono", vale também um administrador ativo,
menos no que toca outro administrador.
- `aceita`: `escopos` deve ser idêntico ao do convite (mesmos itens e ordem); todas as entregas em `chaves` devem ter `para = autor` e escopo permitido ao conjunto `escopos` do membro considerando os capítulos fechados atuais (`abertos` exige `'*'`; `cap:<tag>` fechado exige `'cap:<tag>'` explícito).
- `papel`: atualiza `papel` e `escopos`; entregas só para `alvo` e dentro dos novos `escopos`. Com **menos** escopos, a
  entrada não troca chave nenhuma: o membro ainda guarda as chaves de agora do que perdeu. O dono troca logo depois
  (`rotacoesPendentes(estado)`, RA-1/M1): perdeu `'*'`, `capa`, `plan` ou um capítulo aberto (chaves que saem de
  `K_abertos`) → uma `epoca` nova; perdeu um capítulo fechado → uma `escopo` (`fechado = true`) com época nova. Uma entrega
  da época vigente do seu escopo que o membro já não poderia receber é o sinal; o que não der para trocar agora (sem rede)
  fica pendente na lista, e o dono troca na próxima vez que abrir.
- `sai`: época `> atual`; avança as épocas globais (e registra a época para todo capítulo fechado ativo); entregas nessa `epoca` apenas para membros que ficam e dentro dos escopos de cada destinatário.
- `sair`: assinada pelo próprio membro (`alvo = autor`, que não é o dono e é membro ativo; senão `quem` / `regra`). Remove da lista de membros e grava saída com época `atual + 1` (sem criar época nova na lista: o que já escreveu até `atual` continua valendo; assim que o dono abrir a próxima época `>= atual + 1`, nada novo dele entra). O pedido de troca (`precisaNovaEpoca`) só se apaga com uma época **global** (`epoca` ou `sai`) `>=` a da saída: uma `escopo` (fechar ou abrir capítulo) passa o `atual` mas não troca o `K_abertos` que quem saiu ainda guarda (RA-1/M2).
- `epoca`: época `> atual`; avança as épocas globais (e registra para capítulos fechados); entregas nessa `epoca` apenas para membros ativos e dentro dos escopos de cada um.
- `escopo`: só o dono ou um administrador (`quem`); época `> atual` (`regra`). Atualiza o estado fechado de `escopo` (`cap:<tag>`) e registra a época apenas para aquele capítulo (sem avançar as épocas globais dos demais capítulos nem da capa). Todas as entregas devem ter `epoca` igual à da entrada, `escopo` igual ao alvo da entrada, e `para` membro ativo autorizado: quando `fechado = true`, apenas membros que possuem `'cap:<tag>'` explicitamente em `escopos` e os administradores; quando `fechado = false`, membros com `'*'`, `caps` ou `'cap:<tag>'` e os administradores. O dono só recebe quando quem assina é um administrador (§6.7). Quem ficou de fora ao fechar ainda tem as chaves das épocas de antes: o que ele escrever depois passa do marco do capítulo e é recusado (§8).

### 6.3 Árvore de chaves HKDF (`v: 2`)
A partir do segredo `segredo_g` (32 bytes) da geração `g = geracaoDaEpoca(e)` (`e >= 2²⁰`) do dono:
- `K_abertos(e) = HKDF-SHA256(ikm = segredo_g, sal = "ekfrase/da-pessoa/v1", info = "espaco:" ‖ espaco ‖ ":abertos:" ‖ e, 32)`
- De `K_abertos(e)`, para cada escopo aberto (`"capa"`, `"plan"`, `"cap:" ‖ tag`):
  `K_escopo(e) = HKDF-SHA256(ikm = K_abertos(e), sal = "ekfrase/escopo/v1", info = escopo, 32)`
- Para capítulo fechado (`fechado = true`), a chave sai direto do segredo do dono (fora de `K_abertos`):
  `K_cap_fechado(tag, e) = HKDF-SHA256(ikm = segredo_g, sal = "ekfrase/da-pessoa/v1", info = "espaco:" ‖ espaco ‖ ":cap:" ‖ tag ‖ ":" ‖ e, 32)`
- Para qualquer documento `doc` pertencente a um escopo com chave `K_escopo(e)`:
  `K_doc(doc, e) = HKDF-SHA256(ikm = K_escopo(e), sal = "ekfrase/chave-doc-escopo/v1", info = doc ‖ ":" ‖ e, 32)`
- **A árvore 2 (B7, §6.7):** numa época aberta por uma entrada com `arvore: 2`, os capítulos abertos passam por uma chave a mais:
  `K_caps(e) = HKDF-SHA256(ikm = K_abertos(e), sal = "ekfrase/escopo/v1", info = "caps", 32)` e
  `K_cap(tag, e) = HKDF-SHA256(ikm = K_caps(e), sal = "ekfrase/escopo/v1", info = "cap:" ‖ tag, 32)`. `K_capa`, `K_plan` e
  `K_cap_fechado` são as de cima. Numa época da árvore 1 não há `K_caps`, e o capítulo aberto sai direto de `K_abertos`.
- **A época sorteada (B7, §6.7):** na época aberta por um administrador, `K_abertos(e)` e as chaves dos capítulos fechados (ou,
  numa `escopo`, a do capítulo) são 32 bytes sorteados, e não saem do segredo do dono. O resto deriva do `K_abertos` sorteado
  como acima.

### 6.4 Mapeamento de documentos para escopos e papéis no `PorteiroDoEspaco`
- `p.<uuid>` e `c.p.<uuid>` → `plan`
- `k.<tag>.<uuid>` e `c.<tag>.<uuid>` → `cap:<tag>` (`tag` em `^[0-9a-f]{16}$`; `k.p.<uuid>` ou outra tag fora disso é inválido). Os casos congelados: `escoposDosDocs` em `casos-v2.json`
- `k.<tag>.i` → `cap:<tag>`, pela mesma regra: o lugar de um capítulo escondido (B7), que saiu do esqueleto do `historia`. O mapa
  `lugar` tem `id` (o do capítulo), `historia` (o id do documento da história), `doc` (o `k.<tag>.<uuid>` do capítulo, da mesma
  `tag`, senão não vale), `ordem`, `apagado` e `_v`. Quem lê só aceita atualização do dono ou de um administrador, como no
  `historia`; a entrada do `historia`, se houver, vale mais. Reaberto o capítulo, fica com `apagado: true`
- `c.<docHistoria>` (`^c\.[A-Za-z0-9_-]+$`) → `capa` (conversa)
- `<uuid>` (demais ids válidos sem prefixo reservado) → `capa`
- Prefixo reservado malformado (`p.`, `k.`, `c.`) → inválido (recusado).
- Documentos com prefixo `c.` são documentos de comentário/conversa (aceitam também `comentador`).
- No `PorteiroDoEspaco`: na `v: 2`, `papel(pessoa, doc, epoca)` verifica se a pessoa tinha acesso ao escopo de `doc` na `epoca` (considerando capítulos fechados naquela época). O `caps` dá todo capítulo que não estava fechado na época. O `admin` é `admin` em todo documento válido, também nos capítulos fechados. O `editor` (antigo) vale como `escritor`. Para o `escritor` (e o `editor`), **com qualquer escopo** (B7; antes, só sem `'*'`), o papel retornado para o documento `historia` (`escopo === 'capa'` sem prefixo `c.`) é rebaixado para `leitor` (lê capa e anuncia presença, mas não altera a ficha nem o esqueleto): ali só escrevem o dono e o administrador. O `comentador` só é `comentador` nos documentos `c.*`; nos de texto (capa, planejamento, capítulo, cena) o papel retornado é `leitor`, para que um documento de texto aberto com os papéis que comentam não o deixe escrever.
- Quem faz base na `v: 2`: o dono e o administrador (o `editor` antigo, que valia, agora é `escritor` e não faz).

### 6.5 O link de convite `v: 2`
```
2~<espaço>~<n do convite>~<b64u do segredo>~<doc>~<escopo>.<época>.<b64u da chave>,<escopo>.<época>.<b64u da chave>…
```
Leva de 1 a 64 chaves de escopo (`abertos`, `capa`, `plan`, `caps`, `cap:<tag>`), sempre em épocas `>= 2²⁰`. Quem aceita refecha cada chave como `EntregaV2` para a própria chave de caixa com contexto `chave-escopo:<espaco>:<escopo>:<epoca>`. Casos congelados da `v: 2`: `casos-v2.json`.

### 6.6 Os selos dos comentários, respostas e mensagens (RA-2/M1)
Quem escreve num documento `c.*` (comentários de uma cena ou a conversa) muda qualquer campo dele: o porteiro confere
quem manda cada envelope, mas não qual campo do `Y.Map` cada um pode mudar. Por isso o **conteúdo** leva a assinatura de
quem o escreveu, e quem lê confere (`packages/writer-nucleo/src/nucleo/comentarios.ts`).

- **O selo:** `{ "certificado": <certificado do aparelho>, "assinatura": "<b64u, 64 bytes>" }`. A assinatura é do aparelho
  (Ed25519, `identidade` §2) com o contexto **`writer-comentario`** sobre os bytes UTF-8 de `JSON.stringify(corpo)`, onde
  `corpo` é uma lista (os textos podem ter quebra de linha, que o JSON canônico do §3 não aceita):

  | Campo do `Y.Map` | `corpo` | Vale se quem assinou é |
  |---|---|---|
  | `selo` do fio | `["fio", cena, fio, tipo, autor, criado_em, trecho, texto, sugestao]` | o `autor` |
  | `selo` da resposta | `["resposta", cena, fio, resposta, autor, texto, criado_em]` | o `autor` |
  | `selo` da mensagem | `["mensagem", conversa, mensagem, autor, texto, criado_em]` | o `autor` |
  | `selo_estado` do fio | `["estado", cena, fio, estado, resolvido_por, resolvido_em]` | `resolvido`/`aberto` (reaberto): o autor do fio ou quem escreve na cena; `recusada`: idem, só em sugestão; `aceita`: quem escreve na cena, só em sugestão. Fora `aberto`, `resolvido_por` é quem assinou |
  | `selo_apagado` (lápide) | `["apagado", cena, fio]`, `["apagado", cena, fio, resposta]` ou `["apagado", conversa, mensagem]` | o autor (conferido), o dono ou um administrador (o `editor` antigo, que valia, desde a B7-3 não vale) |

  `cena` é o id do item da cena (não muda quando a cena troca de capítulo); `conversa`, o id do documento `c.<docHistoria>`.
  "Quem escreve na cena" é o papel de hoje no documento da cena (`dono`, `editor` ou `escritor` com acesso).
- **Ao ler:** o certificado é conferido (`conferirCertificado`) e dá a pessoa; o que não confere **não conta**: o fio, a
  resposta ou a mensagem aparecem com `autor` vazio e `confere: false` (a tela mostra "Autor não confere" e nenhum botão de
  autor); o estado sem selo válido volta a `aberto`; a lápide sem selo válido é ignorada.
- **Ao mudar a cena de capítulo**, os comentários vão para o documento novo copiados campo a campo, com os selos (por isso
  assinatura, e não o `clientID` de quem gravou: quem copia é outra pessoa).
- **Limites:** quem escreve no documento ainda pode tirar uma chave do mapa (o fio some) ou repor um estado antigo com o selo
  que ele tinha (a assinatura não diz qual estado é o mais novo); um `aberto` sem selo é igual ao do começo, então reabrir
  sem selo passa. Quem fez é visível nas Alterações (cada envelope é assinado). Quem saiu da história deixa de valer para
  `selo_estado` e lápide (o papel conferido é o de hoje); o que escreveu continua conferindo. Comentários e mensagens de
  antes de 10/12/2026 não têm selo e aparecem como "Autor não confere".

### 6.7 O administrador, as épocas sorteadas, o escopo `caps` e a árvore 2 (B7, 23/12/2026)
O app da B7 escreve as entradas com o campo `arvore` (`montarEntradaComArvore`). As listas da X9-1, sem o campo, continuam
valendo como estão; o `casos-v2.json` não muda.

**O campo `arvore`.**
- A entrada com o campo tem 21 campos. O valor é `2` nas ações que abrem época (`dono`, `sai`, `epoca` e `escopo`) e `null` nas
  outras; outro valor dá `formato`.
- Só a entrada com o campo pode ter o papel `admin`, o escopo de membro `caps` e a entrega de escopo `caps`. Sem o campo, os três
  dão `formato`, como na X9-1.
- Depois da primeira entrada com o campo, toda entrada da lista o tem (senão `regra`). Uma lista da X9-1 passa ao formato novo com
  a primeira entrada nova que o app da B7 escrever.
- A época aberta por uma entrada com `arvore: 2` é da **árvore 2** (`arvoreDaEpoca`, §6.3); as outras são da árvore 1, com as
  chaves de sempre. Como toda entrada depois da primeira tem o campo, toda época nova depois dela é da árvore 2.

**O papel `admin`** (o Administrador, na tela).
- Escopos exatamente `["*"]` (senão `regra`). Lê e escreve em todo documento do espaço, também nos capítulos fechados, e faz base.
- Assina, como o dono, `convite`, `cancela`, `papel`, `sai`, `epoca` e `escopo` (`cuidaDaLista`). Quem não é o dono nem
  administrador ativo recebe `quem`.
- O que toca um administrador é só do dono (o administrador que tenta recebe `quem`): convidar como `admin`, cancelar um convite
  de `admin`, fazer alguém `admin` pela `papel`, mudar o papel ou os escopos de um administrador (também os próprios) e tirá-lo
  com `sai`. A única `papel` de um administrador sobre outro é a que não muda nada (`admin`, `["*"]`) e só entrega chaves.
- Nada tem o dono como alvo: ele não é membro, e `papel` ou `sai` nele dão `regra`.
- O administrador sai por conta própria com `sair`, como todo membro.
- **Os convites dele caem com ele (ponte 0.24.1, 24/12/2026):** quando um administrador deixa de ser administrador (`sai`, `sair` ou
  uma `papel` que o rebaixa), todo convite aberto cuja entrada ele assinou passa a cancelado, sem entrada nova. O `aceita` de um
  deles dá `regra`, como o de um convite cancelado, e o `cancela` também. Sem isso, ele guardava um link feito por ele, voltava com
  o papel que quisesse e recebia as chaves novas (achado da revisão de segurança da B7-3). Os convites do dono não mudam. Casos:
  `convites` em `casos-v2-admin.json`.
- Recebe as chaves de todos os escopos, também as dos capítulos fechados. O `escoposFaltando` dele pede `abertos` e cada capítulo
  fechado.

**As épocas sorteadas.** O administrador não tem o segredo do dono. Numa `sai`, `epoca` ou `escopo` assinada por ele:
- ele sorteia as chaves da época (`sortearChaveDeEscopo`): numa época global, `K_abertos` e a de cada capítulo fechado; numa
  `escopo`, a do capítulo;
- a entrada entrega cada chave sorteada ao dono e ao próprio administrador que assina, na época da entrada (numa global,
  `abertos` e cada capítulo fechado; numa `escopo`, o capítulo). Sem isso, `regra`. O dono nunca fica sem a chave da própria
  história, e a entrega ao administrador fica em `entregas`: se o dono o rebaixar depois, o `rotacoesPendentes` vê que ele tem a
  chave e pede a troca;
- o dono só é destinatário nessas entradas: numa época que ele mesmo abre, uma entrega para ele dá `regra`;
- a época entra em `epocasSorteadas`. O dono lê as chaves dela pela entrega (`preencherChaveiro`) e deriva as outras do segredo,
  como antes.

**A época de cada entrega.** Na lista com o campo, uma entrega fora das ações que abrem época (`papel` e `aceita`) só cita uma
época que já existe para o escopo dela, senão `regra`: para `abertos`, `capa`, `plan` e `caps`, uma época global; para
`cap:<tag>`, uma época global ou uma da história do capítulo. Sem isso, um administrador entregaria a alguém a chave de uma época
futura, que ficaria como a de agora no aparelho de quem recebe, e continuaria lendo o que essa pessoa escrevesse depois de ele ser
removido (achado da revisão de segurança da B7-1). A regra vem antes de conferir quem assina.

*Limite:* um administrador ainda pode entregar uma chave errada numa época que já existe, porque a lista não abre as caixas.
Isso não dá a ele poder novo (ele já lê tudo e pode tirar todos). Quem recebe percebe ao não decifrar a base daquela época, e,
quando o administrador sai, a época nova que o dono abre passa a ser a de agora para todos.

**O escopo `caps`.** Todos os capítulos abertos, também os que vierem, sem o planejamento (`["capa", "caps"]`, mais `plan` se o
dono liberar). Só cabe no `convite`, no `aceita` e no `papel` se a última época global for da árvore 2 (senão `regra`). Quem tem
`caps` recebe a chave `caps` (uma entrega por época global, tenha a história 5 ou 50 capítulos) e, de um capítulo reaberto depois
da última época global, a chave do capítulo. Capítulo fechado não sai de `caps`: a chave dele vai só a quem tem `cap:<tag>` por
nome e aos administradores. A entrega `caps` só vale numa época global da árvore 2 (senão `regra`).

**O coautor e o `editor` antigo.**
- Na lista com o campo, `convite` com `editor` dá `regra`, e `papel` com `editor` também, menos a que não muda nada num `editor`
  que já existe (só entrega chaves). O `aceita` de um convite `editor` de antes vale.
- Em toda lista `v: 2`, com ou sem o campo, o porteiro trata o `editor` como `escritor` (`papelNoDoc`): escreve nos seus capítulos
  e não faz base.
- O `escritor` (o Coautor) e o `editor` antigo não escrevem no `historia` com escopo nenhum (§6.4). Na `v: 1` (Maker), nada muda.

**Os casos congelados:** `casos-v2-admin.json` traz a lista principal (dois administradores, um comentador com `caps`, épocas
sorteadas e do dono), a migração de uma lista da X9-1 com um `editor` antigo, as recusadas (cada uma com a lista e o tamanho dela
contra o qual vale), o papel de cada pessoa em cada documento, as chaves da árvore 2 e o link com `caps`. As caixas das entregas ali
são bytes fixos: a lista não abre caixa, e a cifra sorteia bytes a cada vez.

## 7. O que fica para depois
- O convite para uma pessoa pela caixa de entrada (sem link).
- **A lista inteira chega a todo membro.** Para conferir quem escreve e achar as próprias chaves, o aparelho precisa da lista
  assinada inteira, e ela mostra a quem souber ler o JSON o endereço, o papel e os escopos de cada membro, e que existem entradas
  `escopo` (os capítulos fechados, pela tag, sem título nem lugar). Decisão do Alcy (23/12/2026): os **nomes** dos comentadores e
  leitores ficam só no servidor e não vão a outros comentadores e leitores (a ponte 0.24.0, na B7-2: transporte §5.9); nos comentários e na conversa, o
  que outro comentador escreveu aparece como "Comentador", sem o nome (o núcleo manda a marca desde a B7-3 e a tela mostra o rótulo desde a B7-4). Esconder também os endereços e os
  papéis pediria uma lista por pessoa, fora deste plano.
- O tipo de envelope `membros` (3) continua reservado: a lista anda em JSON por todo caminho (`../transporte/README.md` §3, §4.2 e §5.9).

## 8. O marco da saída (X13-6, 26/12/2026)
Quem saiu do espaço guarda as chaves das épocas de antes, e um envelope é assinado e cifrado no aparelho de quem escreve. Sem mais nada,
essa pessoa poderia fazer hoje um envelope de uma época antiga, e quem o recebesse pelo pendrive ou por outro aparelho o aceitaria
(RA-1/B1). O mesmo valia para quem ficou de fora de um capítulo que fechou. A época não resolve, porque quem escolhe a época do
envelope é quem o escreve.

O **marco** resolve com o número de ordem. Cada aparelho numera os próprios envelopes em cada documento (`../envelopes/README.md` §1), e
quem cuida da lista assina até que número ia a cadeia de cada aparelho de quem ficou de fora. O que passa disso é recusado por
todo caminho e em qualquer época.

### 8.1 A entrada
A ação `marco` tem um campo a mais, também chamado `marco`, que nenhuma outra ação pode ter (`formato`):
- na `v: 1`, os 17 campos do §1 e o `marco`;
- na `v: 2`, os 21 campos da §6.7 (com `arvore: null`) e o `marco`. Sem o campo `arvore`, `formato`.

Todos os outros campos de ação são `null` e `chaves` é `[]`. O valor é uma lista de linhas:

```json
"marco": [["rAxl1SDB3__fzBz5t1RgBA", "f2e9d0d0042080a1674fd5c250dae081", 3, "393a3b3c3d3e3f40"]]
```

- **`[documento, aparelho, seq, prova]`**, sempre os quatro.
- `documento` é `b64u` dos 16 primeiros bytes de `SHA-256(utf8("ekfrase-marco:" ‖ espaço ‖ ":" ‖ id do documento))`. A lista inteira chega
  a todo membro, e o id de um documento de capítulo fechado diria de que capítulo ele é. Casos: `docNoMarco`.
- `aparelho` é o endereço (32 hex); `seq`, um inteiro de 1 a 2²⁴; `prova`, os 8 primeiros bytes do id do envelope `seq`, em 16 hex
  minúsculos (a mesma do retrato de `../ciclo/README.md` §2).
- As linhas vêm em ordem estrita de `documento ‖ ":" ‖ aparelho`, comparadas byte a byte. Repetida ou fora de ordem é `formato`.
- **O que não está na tabela vale zero.** A lista vazia é válida e diz que nada de quem saiu chegou até quem assinou.
- Os tetos: 8192 linhas e 1 MiB por entrada `marco` (as outras ações continuam em 64 KiB), senão `formato`. O servidor guarda até 4 MiB somando os marcos de uma
  lista (`muitas` 413). Com cadeias demais, quem monta fica com as mais longas, para que encher o espaço de documentos antes de sair não impeça o marco de ser assinado.

### 8.2 As regras
- Assina o dono ou, na `v: 2`, um administrador ativo. Os outros recebem `quem`.
- **O que uma entrada cobre** é o que está **pendente** na lista naquele ponto (`faltaMarco`): toda pessoa que saiu, não voltou e ainda não
  tem marco, e todo capítulo fechado que ainda não tem marco. Sem nada pendente, `regra`.
- A `sai` e a `sair` deixam a saída pendente. Quem volta e sai de novo fica pendente outra vez, e vale o marco novo.
- A `escopo` com `fechado: true` deixa o capítulo pendente, se ele ainda não tinha marco. Reabrir (`fechado: false`) apaga o marco dele.
- A `papel` que tira de alguém o acesso a um capítulo fechado (ele perde o `cap:<tag>` por nome, ou deixa de ser administrador)
  apaga o marco daquele capítulo, que volta a ficar pendente. O marco de antes não contava o que essa pessoa escreveu depois do fechamento.
- **As cadeias que a tabela leva** (`contaNoMarco`): em todo documento do espaço, também o reservado e os que acabaram, as de quem saiu sem marco. Nos
  documentos de um capítulo fechado sem marco (os `k.<tag>.*` e `c.<tag>.*`), as de todos menos o dono, porque quem hoje tem acesso pode perdê-lo
  depois. A cadeia que só se conhece por uma base conta até onde a base cobre.

### 8.3 Até onde vale (`limiteDe`)
O limite de um aparelho num documento, pela lista de agora:
1. O dono não tem limite.
2. Quem saiu e tem marco: a linha dele, ou zero se ela não existe.
3. Senão, na `v: 2`, num documento de capítulo fechado com marco, quem não tem acesso ao capítulo (o membro com `*` ou `caps` sem o
   `cap:<tag>` por nome, e quem saiu e ainda está sem marco próprio): a linha dele no marco do capítulo, ou zero.
4. Todos os outros, sem limite. Quem voltou à lista, e quem tem de novo o acesso ao capítulo, escreve sem limite.

O envelope **passa do limite** quando o `seq` é maior, quando o `seq` é o do limite e a prova não bate, e sempre que é presença. Quem recebe responde `marco`
(`../envelopes/README.md` §3, regra 4). O dos envelopes que já estavam no aparelho está em `../envelopes/README.md` §2.2.

Casos: `limites` em `casos-marco.json`, cada um com a lista, o tamanho dela, a pessoa, o aparelho, o documento e o resultado.

### 8.4 Quando se assina
O aparelho do dono, ou de um administrador, assina o marco depois de tirar alguém, de fechar um capítulo ou de achar uma pendência ao
abrir o espaço (uma `sair`, por exemplo). Antes, baixa o que a nuvem tem, para o marco não cortar o que já tinha chegado a ela.

O servidor confere se o marco não ficou para trás: se ele guarda, de uma cadeia que o marco conta, um envelope que passa da linha, responde
`atrasado` 409 com as `linhas` que faltam (`../transporte/README.md` §5.9). O aparelho as junta às dele, com o que vai mais longe, e assina de novo.
Depois de um marco aceito, o servidor tira o que passa dele, e a cota volta.

### 8.5 O que acontece com o texto (respostas do Alcy, 26/12/2026, DEC-P103)
- **Quem saiu e escreveu sem internet:** o texto não entra no espaço por caminho nenhum. Fica no aparelho da pessoa, numa cópia só para ler, que ela pode exportar.
- **Quem escrevia sem internet num capítulo que fechou:** as cenas em que a pessoa escreveu e que não chegaram à nuvem vão para uma cópia só dela, com a
  cena inteira como ela a via, e o app avisa.
- **O que quem continua já tinha recebido além do marco:** fica no documento, em nome do aparelho de quem continua (`../envelopes/README.md` §2.2).

### 8.6 Os limites
- **O servidor diz quais são as linhas que faltam.** Um servidor em conluio com quem saiu pode inventar um `seq` mais alto numa linha, e com isso abrir espaço para mais
  envelopes dessa pessoa. A prova prende só o envelope daquele número. Ele não consegue ler nada com isso, nem abrir espaço depois que o marco foi assinado.
- **O convite vencido** tem uma regra própria (§9.4). Fica de fora dela o caso em que uma das pessoas que podem responder pela entrada está de acordo com quem a escreveu.
- **A conta que trocou de pessoa.** O servidor não confere, numa lista que chega inteira, se quem assinou cada entrada como administrador ainda é a pessoa da conta dele. Isso só
  é conferido na entrada que chega sozinha.
- **Quem só está na lista nova** recebe `espaco` 404 de um servidor atrasado, até um membro que ele já conhece levar a lista.
- **O fim com a lápide já fora.** Um documento apagado por quem saiu, cujo fim passa do marco e cuja lápide já saiu do servidor, continua apagado lá.
- **O app antigo não lê uma lista com `marco`** (`formato`): a versão de antes do app no computador fica sem a lista até ser atualizada.

## 9. A lista por qualquer caminho e os dois ramos (X13-6)
A lista anda pela nuvem (`../transporte/README.md` §5.9), pelo pacote do pendrive (§3) e pelo fio entre aparelhos (§4.2). Todos dão a mesma lista,
conferida do mesmo jeito (§2 e §3), e quem a recebe a junta com a que já tinha.

### 9.1 Qual ramo fica (`escolherRamo`)
Com um servidor só, ele põe as entradas em ordem. Com dois servidores, ou com o pendrive, duas pessoas que cuidam da lista podem assinar, cada uma, a
entrada seguinte à mesma, e a lista fica com dois ramos. Todos escolhem o mesmo sem conversar, olhando só as duas listas. A **força** de uma entrada é
2 se quem assina é o dono, 1 se é de quem cuida da lista por ser administrador, e 0 se é uma `aceita` ou `sair` de outra pessoa.
1. Uma lista é o começo da outra: fica a maior.
2. Senão, a partir do ponto em que se separam, fica a que tem a entrada mais forte.
3. Empatou: fica a que tem a primeira entrada diferente mais forte.
4. Empatou de novo: fica a que tem o menor `id` nessa primeira entrada, comparado byte a byte.

Quem o dono tirou não desfaz a saída com um ramo que começa antes dela, porque nesse ramo não há entrada do dono. Pelo mesmo motivo, um administrador
não vence uma decisão do dono. Casos: `ramos` em `casos-marco.json`, com cada par nas duas ordens.

### 9.2 O que ficou no ramo que perdeu
- **Quem assinou refaz** (`oQueRefazer`): cada aparelho olha as entradas que ele mesmo tinha assinado e assina de novo o que ainda faz sentido na lista que ficou (tirar,
  sair, fechar ou abrir um capítulo, mudar um papel, cancelar um convite). Só conta o que estava na lista **deste aparelho** e saiu dela. Uma entrada antiga que chega num ramo
  trazido por outra pessoa não se refaz: ela já tinha perdido, e refazê-la tiraria de novo quem o administrador já chamou de volta. O convite aceito num ramo que perdeu é aceito de novo, se o convite existe nos dois. Um convite
  criado no ramo que perdeu não volta: o link dele diz o número da entrada, que agora é outra.
- **As épocas:** os dois ramos podem ter dado o mesmo número a chaves diferentes. Quem cuida da lista abre depois uma época global maior do que as dos dois ramos
  (`epocaDosRamos`), e o aparelho esquece as chaves guardadas a partir da primeira época do ramo que perdeu. Na `v: 1` isso não acontece: só o dono abre épocas, e a chave
  delas sai do segredo dele.
- **Os marcos** não se refazem: o que ficou pendente na lista que valeu ganha um marco novo.

### 9.3 O aparelho revogado
Um aparelho revogado ainda tem a chave com que assinava. O servidor não aceita entrada de aparelho revogado, mas o pendrive e o fio não sabem disso. Então:
- a lista que chega **sem servidor** com uma entrada nova assinada por um aparelho que este já sabe revogado não vale;
- a lista que **o servidor** dá vence a daqui, se a daqui tem uma entrada assim que ele não tem.

O custo: uma entrada assinada antes de o aparelho ser revogado, que ainda não tinha chegado aqui, só entra pela nuvem.

### 9.4 O convite vencido (`quantasValem`)
Quem aceita um convite escreve a data no `quando` da entrada, e pode escrever a que quiser. O servidor que recebe a entrada sozinha confere a validade pelo relógio dele. Numa lista
que chega inteira, já não dá para saber quando a pessoa entrou. Então, para cada `aceita` nova cujo convite já venceu pelo relógio de quem recebe, alguém tem de responder por ela:
- respondem o dono e os administradores de antes dessa entrada, e só o dono, se o convite é de administrador;
- respondem por terem assinado uma entrada posterior na mesma lista, ou por serem a pessoa da conta que a leva ao servidor;
- no aparelho, também a pessoa dele, pela própria entrada e pelo que assinou depois dela.

Da primeira `aceita` sem ninguém que responda em diante, nada vale: a lista fica cortada ali, e só então se escolhe o ramo. A lista que o servidor dá não passa por esta regra, porque ele
já conferiu cada entrada. Quem entrou dentro do prazo e ficou sem internet até o convite vencer entra assim que o dono ou um administrador trouxer a lista, ou por um convite
novo. Casos: `vencidos` em `casos-marco.json` (as entradas novas vêm depois das primeiras `ramos.comeco`; `valem` diz quantas ficam).

### 9.5 Os nomes
Os nomes das pessoas não vão na lista nem nesses caminhos. Só o servidor os diz, a quem pode vê-los (§7).

## 10. O guarda: quem guarda sem ler (X13-7, 31/12/2026)
Um nó pode guardar os envelopes de um espaço e repassá-los sem ter chave nenhuma: o computador de uma escola, a página de um amigo, um rádio. O dono
diz na lista quais nós ele autoriza. O nó se apresenta com o descritor dele (`../nos/README.md`), e o endereço que está ali é o que entra na lista.

**A entrada.** Ação `guarda`, com um campo a mais, que só ela tem: `"guarda": {"no": "<32 letras hex>", "vale": true | false}`. `true` = passa a guardar, `false` =
deixa de guardar. Os outros campos são `null` e `chaves` é `[]`. Na `v: 1` são 18 campos; na `v: 2`, 22, e só na entrada com o `arvore` (`null` nela). Outra forma: `formato`.

**As regras.**
- Só o dono assina (`quem` para todos os outros, também para o administrador).
- `regra`: o nó que já guarda, com `true`; o que não guarda, com `false`; o endereço do dono ou de um membro; mais de 20 ao mesmo tempo.
- Quem é guarda não entra no espaço pelo `aceita` (`regra`). O dono tira o guarda antes. Assim, quem guarda sem ler nunca passa a ler com a mesma chave.
- **Um guarda não é membro.** Não recebe chave, nenhuma época muda quando ele entra ou sai, e um envelope assinado por ele é recusado como o de qualquer desconhecido.

**O que um guarda vê:** o que o servidor de hoje já vê, ou seja, os envelopes cifrados, de que aparelho são, quando chegam e o tamanho. O texto, não.
**Tirar um guarda** não apaga o que ele já tem. Ele deixa de receber o que é novo.

**Quando se usa.** Nenhum app escreve esta entrada ainda: ela serve à X22 (os nós que guardam e repassam). Um app de antes da X13-7 não lê uma lista que a tenha
(`formato`), então ela só pode aparecer quando todos já se atualizaram. Os casos: `casos-guarda.json`, conferidos no TypeScript e no PHP por
`tests/guarda-conformidade.test.ts`.
