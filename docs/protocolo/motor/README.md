<!-- SPDX-License-Identifier: MPL-2.0 -->
# O protocolo do Motor (versão 1)

A conversa entre os apps da Ekfrase, os serviços do núcleo e os plugins (`docs/ARQUITETURA.md` §8). A implementação de
referência é o `packages/motor` (TypeScript); outra implementação (o Motor desktop, outra linguagem) está conforme
quando aceita e recusa as mesmas coisas, com os mesmos códigos. Os casos congelados (`casos.json`) entram na parte 2 da
X5; até lá, o `tests/motor.test.ts` é a referência.

## 1. Os nomes e a mensagem
- **Quem:** `app:<id>` (id `^[a-z][a-z0-9-]{1,31}$`, que não seja nome de serviço do núcleo), `plugin:<grupo>.<nome>`
  ou `nucleo:<serviço>`. Os serviços: `conta`, `documentos`, `arquivos`, `pedidos`, `eventos`, `plugins`,
  `atualizacao`, `idiomas`, `tema`, `rede`, `conhecimento`.
- **Ação ou evento:** 2 a 4 partes `[a-z][a-z0-9-]{0,31}` separadas por ponto; **a primeira é o dono** (`writer` em
  `writer.ideias.criar`; `documentos` em `documentos.ler`).
- **A mensagem:** exatamente `{ v: 1, id, de, para, tipo, acao, dados }`. `id` `^[A-Za-z0-9_-]{1,64}$`; `tipo` é
  `pedido`, `resposta` ou `evento`; `dados` é JSON (nada além) de até 256 KiB. Campo a mais ou a menos = recusada.
- **A resposta:** `{ ok: true, valor }` ou `{ ok: false, erro }`, com `erro` um destes: `formato`, `remetente-falso`,
  `desconhecido`, `sem-dono`, `sem-permissao`, `sem-confirmacao`, `grande-demais`, `demorou`, `falhou`. O dono que
  falha não manda o porquê (só `falhou`): o erro dele não vaza para quem pediu.
- **`apiVersion`:** o Motor atende a atual (1) e a anterior.

## 2. Os manifestos
**O app (`ekfrase.app.json`):** `{ v: 1, id, nome, versao, apiVersion, donoDe, oferece, emite, pede, ekfr, castelo, encaixes }`.
- `nome` é uma chave de texto dos idiomas (`writer.nome`); `versao` `x.y.z`.
- `donoDe`: os tipos de dado do app; **um dono por tipo** no Motor inteiro (o segundo é recusado ao registrar).
- `oferece` e `emite`: só ações e eventos que começam com `<id>.`.
- `pede`: as permissões (§3) que o app usa.
- `encaixes`: `{ id, tipo: dados | logica | tela, esquema? }`; o `esquema` é obrigatório nos de dados e proibido nos outros.

**O plugin:** `{ v: 1, id, nome, descricao, versao, apiVersion, tipo, encaixe, autor, permissoes, arquivos, entrada }`.
- `nome` (até 80) e `descricao` (até 400) vêm escritos: um plugin de fora não tem chave nos idiomas.
- `encaixe`: `<app>.<encaixe>`; `autor`: `ekfrase` ou o endereço da pessoa (32 hex).
- `arquivos`: `{ caminho: sha256 }`, de 1 a 64, caminhos sem `..`.
- `entrada`: `null` nos de dados (que têm de ter `dados.json`); nos de lógica e de tela, um `.js` que está em `arquivos`.

Toda recusa diz o código (`formato`, `campo-a-mais`, `campo-faltando`, `valor`, `demais`, `repetido`, `permissao`,
`api-version`, `acao-de-outro`, `versao-do-formato`) e onde (`$.encaixes[0].esquema`).

## 3. As permissões
| Forma | Exemplo | O que deixa |
|---|---|---|
| ação | `writer.ideias.criar` | pedir esta ação ao dono |
| tipo | `documentos.ler:mundo` | um serviço que leva tipo (`documentos`, `arquivos`): a ação com `dados.tipo` igual |
| evento | `evento:writer.ideia.criada` | ouvir o evento |
| rede | `rede:exemplo.org` | falar com o domínio (sem porta, caminho nem curinga) |

- `documentos.ler` sem tipo, ou `writer.ideias.criar:x`, não são permissões.
- **Os próprios dados:** o app pede as suas ações, ouve os seus eventos e usa os serviços com tipo nos tipos de que é
  dono, sem permissão. O plugin não tem nada implícito.
- **Sensíveis** (`saude`, `financas`, `diario`): além da permissão, confirmação da pessoa no primeiro uso de cada
  permissão em cada sessão; sem quem confirme, `sem-confirmacao`.
- **Rede:** um plugin só a recebe se o Motor deixa (desligado por padrão; no Writer OS, nunca); ao instalar, a que não
  pode ficar cai calada. Na tela de instalar, a rede vem primeiro e em vermelho, depois as sensíveis.
- Instalar com uma permissão que o manifesto não pede = recusado. Revogar vale já para o próximo pedido e evento.

## 4. O correio
1. A mensagem é lida (§1). O canal diz quem a mandou (a caixa de tal plugin): `de` diferente = `remetente-falso`.
2. `de` registrado, senão `desconhecido`. A ação tem atendente e `para` é ele, senão `sem-dono`.
3. A permissão (§3), senão `sem-permissao` (ou `sem-confirmacao`).
4. O atendente recebe uma **cópia** dos dados e responde em até 10 s (`demorou`); a resposta também passa copiada.
- **Eventos:** só o dono manda os que estão no `emite` (os serviços do núcleo, os deles); chega a quem tem `evento:<acao>`,
  conferido na hora de ouvir e de novo na entrega. Um ouvinte que falha não derruba os outros.

## 5. O catálogo e as assinaturas
- **O catálogo oficial:** `catalogo.json` = `{ v: 1, emitido: "AAAA-MM-DD", plugins: [{ id, versao, tipo, encaixe, autor, sha256 }] }`
  (campos exatos, `id@versao` sem repetir), com o lacre minisign (`.minisig`, pré-hash `ED`; `Ed` antigo é recusado) da
  chave da Ekfrase `2B28FD813F9BFCDC`. A assinatura de fora e a global (sobre a assinatura + o comentário confiável) têm de
  conferir. Recusas: `formato`, `antiga`, `outra-chave`, `assinatura`, `conteudo`, e `mais-velho` (um catálogo com data
  anterior ao guardado: ninguém volta o catálogo para antes de um plugin retirado).
- **Instalar do catálogo:** o SHA-256 do pacote é o do item; `tipo`, `encaixe` e `autor` do manifesto são os do item; cada
  arquivo tem o SHA-256 do manifesto, nem a mais nem a menos. Recusas: `fora-do-catalogo`, `pacote-mexido`,
  `manifesto`, `manifesto-diferente`, `arquivo-mexido`, `arquivo-faltando`, `arquivo-a-mais`.
- **O plugin de outra pessoa:** a assinatura Ed25519 da identidade do autor (`docs/protocolo/identidade/`, contexto
  `plugin-autor`) sobre o manifesto em JSON canônico; as chaves públicas dele dão o endereço do `autor`. Aparece "de
  <autor>, não conferido pela Ekfrase"; o Motor guarda, por pessoa, "confio neste autor".

## 6. Os plugins de dados
O `dados.json` (até 256 KiB, UTF-8 estrito) passa pelo esquema do encaixe. Os esquemas são fechados: `texto` (com
`max`, sem caracteres de controle), `numero` (`min`, `max`, `inteiro`), `booleano`, `cor` (`#rrggbb` minúsculo), `id`,
`escolha`, `lista` (`max`), `objeto` (campos exatos, `opcionais`) e `mapa` (chaves `id` ou `idioma`, `max`).
Os da versão 1: `falas` (as falas dos NPCs: `npc`, `periodo` `qualquer|manha|tarde|noite`, `texto` por idioma, até 280),
`tema` (`nome` por idioma; `claro` e `escuro`: token → cor) e `vocabulario` (`palavra`, `traducao` por idioma, `dica`
opcional). Mudar um esquema que existe quebra os plugins de quem já fez: só com um esquema novo (`falas-2`).

## 7. A caixa
O código dos plugins de lógica roda em `/motor/caixa.html` (no Motor desktop, `app://caixa/caixa.html`), aberta num
`iframe sandbox="allow-scripts"`, **sem** `allow-same-origin`: a caixa tem a origem vazia (`null`) e não enxerga o IndexedDB,
os cookies nem as chaves do site. **Um plugin por caixa.** A página da caixa manda a CSP própria (só em `/motor/`):
`default-src 'none'; script-src 'self'; worker-src blob:; connect-src 'none'; …; frame-ancestors 'self'`. O plugin roda num
Worker feito de um `blob:` (que herda essa CSP): sem rede, sem DOM, sem `parent`.

**A conversa (três passos):**
1. A caixa abre e manda ao anfitrião `{ekfrase: 'caixa-pronta'}` (`postMessage` para o `parent`). O anfitrião só aceita da
   janela do iframe que ele abriu (`event.source`), nunca pela origem (que é `null`).
2. O anfitrião manda `{ekfrase: 'caixa-iniciar', id, codigo}` com uma porta (`MessageChannel`). A caixa põe o código no
   Worker, depois da API `ekfrase`, e responde `{t: 'pronta'}` pela porta. O segundo `caixa-iniciar` é ignorado.
3. Daí em diante, tudo pela porta, sempre com `n` (o número da conversa, de quem perguntou):
   - anfitrião → plugin: `{t: 'chamar', n, dados}` (o app chama o plugin) e `{t: 'resposta', n, resposta}`;
   - plugin → anfitrião: `{t: 'retorno', n, ok, valor | erro}` e `{t: 'pedido', n, acao, dados}`; `{t: 'erro'}` = o Worker
     caiu (a caixa fecha).

**A API no Worker:** `ekfrase.id`, `ekfrase.pedir(acao, dados)` (devolve a `Resposta` do §4) e `ekfrase.atender(f)` (o que
o plugin faz quando o app o chama; `f` pode ser `async`).

**O que o anfitrião garante:** cada pedido vai ao correio em nome de `plugin:<id>` desta caixa (o plugin não escolhe o `de`
nem o `para`: o dono sai da ação); no máximo 64 pedidos esperando de uma vez (`grande-demais`); os dados copiados com o teto do
§1, nas duas direções; a chamada que passa do `tempoMaximo` (padrão 10 s) volta `demorou` **e fecha a caixa** (o iframe
sai e o Worker morre junto); a caixa fechada responde `fechada`. A memória não tem medida no navegador: o teto é o do próprio
Worker; o Motor desktop pode pôr um teto de verdade.

**Ainda não:** os plugins de tela (a moldura visível dentro de um app) vêm com o primeiro encaixe de tela.

**Conferido no navegador:** `npm run caixa` (`scripts/caixa.ts`) serve as duas CSP lidas do `publicar/.htaccess` e confere
que dentro da caixa o `fetch` (para o site, para fora, mesmo com o CORS aberto e em `no-cors`), o IndexedDB, o
`document.cookie` e o `top` falham, que o pedido sem permissão volta `sem-permissao` e que a caixa que trava fecha.
`EKFRASE_CAIXA_SEM_CSP=1` é o controle: tira a CSP da caixa, e as conferências de rede têm de falhar.

## 8. Os casos congelados
`casos.json` (gerado por `tests/motor-conformidade.test.ts`, no `npm run conformidade`; `EKFRASE_GERAR_CASOS=1` escreve de
novo): os manifestos de app e de plugin, as mensagens (cada um com a resposta: aceito, ou recusado com o erro e onde) e o
catálogo assinado com a **chave de teste** (`chaveDeTeste`, nunca a da Ekfrase), com o lacre certo e os mexidos (conteúdo,
comentário confiável, outra chave, mais velho, conteúdo fora da regra, lacre que não é minisign). Outra implementação está
conforme quando dá a mesma resposta a cada caso.

## 9. Os manifestos dos apps
Cada app do site tem o `apps/<id>/ekfrase.app.json` (vernakula, maker, biblioteca, writer, castelo). O teste confere: o
`lerManifestoApp` aceita; o id é a pasta; a versão é a do `package.json`; o nome é uma chave dos idiomas; os tipos `.ekfr`
são os mesmos do `REGISTRO` do `packages/arquivo` (nos dois sentidos); o lugar existe no `lugares.json` do castelo; os
encaixes de dados usam esquemas que existem; e o Correio aceita todos juntos (um dono por tipo). Por enquanto nenhum app
oferece ações ao correio: os manifestos dizem o que cada app é, sem mudar o que ele faz.

## 10. O pacote do app e o catálogo dos apps (X12-1)
O Motor desktop (ARQUITETURA §11.8) instala cada app de um **pacote**: um `.ekfr` (`docs/formato-ekfr.md`) com
`app: "motor"`, `tipo: "app"` e `formato: "1.0.0"`. Só o Motor abre esse tipo; ele não entra no `REGISTRO` do
`packages/arquivo` (que é de documentos de gente). Código: `packages/motor/src/pacote-app.ts`; montar:
`node scripts/pacote-app.ts <app>`.

**O que vai dentro** (além do `mimetype` e do `ekfr.json`):
- `app.json`: o manifesto do app (§2 e §9), o mesmo `ekfrase.app.json`, em JSON com as chaves em ordem;
- `arquivos.json`: `{ "v": 1, "arquivos": { "<caminho>": "<sha256 hex>" } }`, a lista da build inteira;
- `web/<caminho>`: cada arquivo da lista, e só eles;
- `preview.png`, se houver.

**O caminho** de cada arquivo é relativo, com `/`, de 1 a 240 caracteres e até 16 pedaços; cada pedaço tem de 1 a 100
caracteres de `A-Za-z0-9._@~+-`, não começa nem termina com ponto e não é nome de aparelho do Windows (`CON`, `PRN`, `AUX`,
`NUL`, `COM0` a `COM9`, `LPT0` a `LPT9`, com ou sem extensão). Dois caminhos que só mudam nas maiúsculas não cabem na mesma
lista. Isso tira `..`, `.`, o oculto, o absoluto, a barra invertida e a
letra do drive: um caminho aceito nunca sai da pasta em que o Motor grava a versão. A build tem `index.html` na raiz.

**Tetos:** 4096 arquivos e 256 MiB somando a build; quem abre o ZIP passa ao `lerEkfr` os tetos `PACOTE_TETOS_DO_ZIP`
(4101 entradas, 264 MiB), antes de descompactar tudo.

**Conferir** (`conferirPacoteApp`, nunca lança; nada vai ao disco antes do `ok`), nesta ordem, com o motivo da recusa:
`nao-e-pacote` (outro `app` ou `tipo`, formato que não é `x.y.z`), `formato-novo` (versão maior acima de 1), `grande`,
`manifesto` (falta ou não passa no `lerManifestoApp`, com o `onde`), `api` (a `apiVersion` não é a atual nem a anterior),
`lista` (falta, chaves a mais, `v` diferente, vazia, caminho sujo, SHA-256 malformado), `sem-index`, `entrada-estranha`
(fora de `app.json`, `arquivos.json`, `preview.png` e `web/`), `arquivo-a-mais`, `arquivo-mexido` (o SHA-256 não bate),
`arquivo-faltando`. As três últimas e a `entrada-estranha` dizem o caminho em `onde`.

**O catálogo dos apps:** `catalogo-apps.json` = `{ v: 1, emitido: "AAAA-MM-DD", apps: [{ id, versao, apiVersion, sha256,
tamanho }] }`, campos exatos, `id@versao` sem repetir, até 1 MiB; o `sha256` e o `tamanho` são do arquivo `.ekfr` inteiro
(até 256 MiB). O lacre é o mesmo do §5 (minisign `ED`, a chave da Ekfrase), num arquivo separado do catálogo dos plugins.
Recusas: `formato`, `antiga`, `outra-chave`, `assinatura`, `conteudo`, `mais-velho`.

**Instalar do catálogo** (`conferirPacoteNoCatalogo`): antes de abrir o ZIP, o tamanho e o SHA-256 do arquivo baixado são os
do item (`pacote-mexido`; `fora-do-catalogo` se o item não existe); depois de conferir o pacote, o `id`, a `versao` e a
`apiVersion` do manifesto são os do item (`manifesto-diferente`). Um byte mexido no ZIP fora dos arquivos (a data, um
comentário) não muda nenhum arquivo: quem o pega é o SHA-256 do pacote inteiro.

**Qual versão** (`escolherVersao`): a mais nova do catálogo que este Motor atende, mais nova que a instalada (nunca para
trás) e fora das que já falharam ao abrir neste computador (a volta atrás da X12-4). Nenhuma = nada a fazer.

Testes: `tests/pacote-app.test.ts` (cada recusa acima, o script com a build numa pasta temporária e o catálogo com uma chave
de teste).
