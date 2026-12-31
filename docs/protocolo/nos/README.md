<!-- SPDX-License-Identifier: MPL-2.0 -->
# O descritor de nó (versão 1)

Um **nó** é qualquer coisa que ajuda os aparelhos a se encontrarem: o servidor de uma escola, a página de uma pessoa, um rádio no telhado. O descritor é um
papel pequeno, assinado pela chave do próprio nó, em que ele diz quem é, por onde se chega a ele, o que faz e em que horas atende. O formato é
o mesmo para todos.

**O que ele prova:** que foi aquele nó que escreveu aquilo. Não prova que o nó mereça confiança. Quem autoriza um nó a guardar um espaço é o dono, na
lista de membros (`../membros/README.md` §10). E um caminho só vale depois que, do outro lado, responde a chave deste nó.

Implementação de referência: `packages/identidade/src/no.ts`. Casos: `casos.json`, conferidos por `tests/no.test.ts`.

## 1. O descritor
```json
{ "v": 1, "no": { "assinar": "<b64u, 32 bytes>", "cifrar": "<b64u, 32 bytes>" }, "nome": "Escola do Vale",
  "quando": 1798700000000, "ate": 1801292000000,
  "caminhos": [ { "tipo": "http", "rede": "local", "url": "http://10.0.0.7:8787/" },
                { "tipo": "reticulum", "destino": "00112233445566778899aabbccddeeff" } ],
  "servicos": ["guardar"], "horario": [[660, 1260]], "assinatura": "<b64u, 64 bytes>" }
```
Exatamente esses 9 campos, até 8192 bytes em JSON canônico (`../identidade/README.md`).

| Campo | Regra |
|---|---|
| `no` | as duas públicas: a Ed25519 que assina e a X25519 do fio ao vivo (`../transporte/README.md` §4.1). O **endereço** do nó sai das duas, como o de uma pessoa ou de um aparelho |
| `nome` | de 1 a 60 letras, em NFC, sem controle e sem espaço nas pontas |
| `quando`, `ate` | milissegundos. `ate` vem depois de `quando`, no máximo 366 dias |
| `caminhos` | até 16, na ordem em que o nó prefere. Pode ser vazia |
| `servicos` | até 16, em ordem alfabética, sem repetir |
| `horario` | `null` (atende sempre) ou de 1 a 28 janelas (§2) |
| `assinatura` | sobre o JSON canônico dos outros campos, com o contexto `descritor-no` |

**Os caminhos.** `tipo` é um nome curto, `^[a-z][a-z0-9-]{0,31}$`.
- `http`: `{tipo, rede, url}`. `rede` é `local` ou `internet`, e na internet só vale `https`. A `url` tem até 300 letras, é escrita como o padrão de URL a escreve, termina em
  `/` e não leva usuário, busca nem `#`. As rotas da API vêm depois dela (`<url>api/v1/…`).
- `reticulum`: `{tipo, destino}`, com o destino em 32 letras hex minúsculas.
- Um tipo que quem lê não conhece é ignorado, com os campos que tiver. Um tipo conhecido com campo errado, faltando ou a mais recusa o descritor inteiro.

**Os serviços.** `guardar` (guarda envelopes sem ler), `pagina` (serve uma página), `repassar` (leva adiante o que é dos outros) e `sinalizar` (ajuda dois aparelhos
a abrir um fio direto). O que quem lê não conhece é ignorado, desde que o nome seja válido.

## 2. O horário
Cada janela é `[de, até)`, em minutos da semana, em **UTC**: 0 é segunda-feira à 0h e a semana tem 10080. As janelas vêm em ordem e sem se tocar. A que passa da
meia-noite de domingo vira duas. Fora do horário o nó pode responder ou não: o horário serve para o aparelho não insistir.

## 3. Quem recebe
1. Um descritor que não fecha com o §1 é ignorado inteiro.
2. Entre dois do mesmo nó, vale o de `quando` maior. No mesmo instante, o de `id` maior (o SHA-256 do descritor inteiro, com a assinatura, em base64url). Descritores
   de nós diferentes nunca se substituem, mesmo com o mesmo nome.
3. O vencido (`agora >= ate`) ainda diz quem é o nó, mas os caminhos podem ter mudado. Num lugar sem internet o relógio do aparelho pode estar errado, então vencer é um aviso.
4. O nome é só o que o nó diz de si. Duas escolas podem ter o mesmo, e a tela mostra também o endereço.

## 4. Onde ele aparece hoje
`GET no` no Servidor Ekfrase (`../transporte/README.md` §5.10), sem sessão. O servidor renova o dele a cada hora ou quando os caminhos mudam, com 30 dias de validade e o `quando` sempre maior que
o anterior, mesmo que o relógio volte. Os caminhos saem só se quem ligou o servidor mandou dizê-los: a rota é aberta, e um endereço da casa não deve sair sozinho. A ponte do ekfrase.com
não tem descritor.

Desde a X13-8 o Ekfrase Desktop o lê ao pôr um servidor da rede (`../transporte/README.md` §5.13) e guarda o servidor pelo endereço da chave. O servidor ligado com
`--endereco 0.0.0.0` diz os endereços de rede local (IPv4) do computador. O da internet só sai se quem cuida dele o escrever em `--caminho`.

## 5. Os casos (`casos.json`)
- `validos`: a semente de quem assina, o descritor em JSON canônico e o que se lê dele.
- `recusados`: descritores que não valem, quase todos com a assinatura certa, para testar cada regra e não só a assinatura.
- `horas`: um horário, um instante e se o nó atende.

As sementes são de teste e não abrem nada.
