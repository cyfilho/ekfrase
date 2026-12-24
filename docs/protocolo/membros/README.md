<!-- SPDX-License-Identifier: MPL-2.0 -->
# A lista de membros de um espaço (versões 1 e 2)

Quem participa de um espaço e com que papel (`docs/ARQUITETURA.md` §6.3 e §12.3), e como as chaves das épocas chegam a cada um.
A implementação de referência é `packages/sincronia` (`src/membros.ts`); os casos de conformidade estão em `casos.json` (v1) e `casos-v2.json` (v2)
(lidos por `tests/membros-conformidade.test.ts`, `npm run conformidade`). As peças são as da identidade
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
- `escopo`: só o dono ou um administrador (`quem`); época `> atual` (`regra`). Atualiza o estado fechado de `escopo` (`cap:<tag>`) e registra a época apenas para aquele capítulo (sem avançar as épocas globais dos demais capítulos nem da capa). Todas as entregas devem ter `epoca` igual à da entrada, `escopo` igual ao alvo da entrada, e `para` membro ativo autorizado: quando `fechado = true`, apenas membros que possuem `'cap:<tag>'` explicitamente em `escopos` e os administradores; quando `fechado = false`, membros com `'*'`, `caps` ou `'cap:<tag>'` e os administradores. O dono só recebe quando quem assina é um administrador (§6.7). Quem ficou de fora ao fechar ainda escreve no capítulo pelas épocas antigas, pelo pendrive e pelo par (§7, RA-1/B1).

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
- Quem saiu ainda tem a chave das épocas antigas: um envelope novo dele **numa época antiga** seria aceito por quem o
  recebesse de outro membro (pelo pendrive ou pelo par). A ponte não aceita (ele não é mais membro). Fechar isso pede o
  marco da saída (até onde vai a cadeia de cada aparelho dele), com o Servidor Ekfrase (X13).
- O mesmo limite vale para **quem perdeu um capítulo que fechou** (RA-1/B1). O fechado é conferido na época do envelope
  (`papelNoDoc`): quem tem `'*'` e ficou de fora de um capítulo fechado na época `e2` ainda guarda `K_abertos(e1)` e, dele,
  `K_cap(tag, e1)`. Uma mudança nova dele nesse capítulo, cifrada e assinada na época `e1`, é aceita por quem a recebe
  pelo pendrive ou pelo par e se junta por cima da base da `e2`. A ponte não aceita (confere os escopos de agora). Fechar
  isso pede o mesmo marco, agora também no `escopo` (até onde ia a cadeia de cada aparelho de quem ficou de fora).
  Quem perdeu o escopo por `papel` não entra aqui: o porteiro confere os escopos de agora, em qualquer época.
- Dois que assinam ao mesmo tempo. Na versão 1 só o dono cuida da lista; na versão 2 com o `arvore`, também os administradores
  (§6.7). Pela ponte, o servidor põe as entradas em ordem: a segunda que chega com o mesmo `n` recebe `ordem`, e o app relê a
  lista e assina de novo, se ainda fizer sentido. Pelo pendrive e pelo par, uma lista com dois ramos continua sem regra (a ordem
  pelo relógio lógico e "o dono vence") e fica para a X13. Hoje a lista anda só pela ponte.
- **A lista inteira chega a todo membro.** Para conferir quem escreve e achar as próprias chaves, o aparelho precisa da lista
  assinada inteira, e ela mostra a quem souber ler o JSON o endereço, o papel e os escopos de cada membro, e que existem entradas
  `escopo` (os capítulos fechados, pela tag, sem título nem lugar). Decisão do Alcy (23/12/2026): os **nomes** dos comentadores e
  leitores ficam só no servidor e não vão a outros comentadores e leitores (a ponte 0.24.0, na B7-2: transporte §5.9); nos comentários e na conversa, o
  que outro comentador escreveu aparece como "Comentador", sem o nome (o núcleo manda a marca desde a B7-3 e a tela mostra o rótulo desde a B7-4). Esconder também os endereços e os
  papéis pediria uma lista por pessoa, fora deste plano.
- O tipo de envelope `membros` (3) continua reservado: a lista anda em JSON pela ponte; no pacote e no par ela vai junto
  quando os outros caminhos de outras pessoas chegarem (X13, X15).
