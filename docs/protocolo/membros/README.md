<!-- SPDX-License-Identifier: MPL-2.0 -->
# A lista de membros de um espaço (versão 1)

Quem participa de um espaço e com que papel (`docs/ARQUITETURA.md` §6.3), e como as chaves das épocas chegam a cada um.
A implementação de referência é `packages/sincronia` (`src/membros.ts`); os casos de conformidade estão em `casos.json`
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

## 6. O que fica para depois
- O convite para uma pessoa pela caixa de entrada (sem link) e o "sair" por conta própria.
- Quem saiu ainda tem a chave das épocas antigas: um envelope novo dele **numa época antiga** seria aceito por quem o
  recebesse de outro membro (pelo pendrive ou pelo par). A ponte não aceita (ele não é mais membro). Fechar isso pede o
  marco da saída (até onde vai a cadeia de cada aparelho dele), com o Servidor Ekfrase (X13).
- Mais de um administrador (a ordem pelo relógio lógico e "o dono vence", §6.3): na versão 1 só o dono muda a lista, e o
  servidor põe as entradas em ordem (a segunda que chega com o mesmo `n` recebe `ordem` e assina de novo).
- O tipo de envelope `membros` (3) continua reservado: a lista anda em JSON pela ponte; no pacote e no par ela vai junto
  quando os outros caminhos de outras pessoas chegarem (X13, X15).
