# Endereços do Ekfrase: o padrão definitivo

Decisão **DEC-P070** (18/11/2026). Vale para o site, para todo app e para tudo que vier depois.

## A regra em uma linha

**Sem `#` = modo normal. Com `#` = modo jogo (o castelo).**

> **Mudança decidida em 02/01/2027 (DEC-P110), que entra no site com a etapa RN-2:** o modo jogo fica só no Ekfrase Desktop. No site, os endereços com `#` vão levar à página normal correspondente
> (`/#/patio` a `/`, `/#/writer` a `/writer`, `/#/writer/app` a `/writer/app`). Até lá, vale o que está abaixo.

## Os endereços

### Modo normal (endereço limpo)

| O quê | Endereço | Exemplo |
|---|---|---|
| Página inicial | `ekfrase.com` | `ekfrase.com` |
| Página do site | `ekfrase.com/<página>` | `ekfrase.com/apps`, `/conta`, `/sobre` |
| Entrada do app (o "hall" do modo normal: online, no computador, no pendrive, seus arquivos) | `ekfrase.com/<app>` | `ekfrase.com/writer` |
| Página pública do app, fora dele | `ekfrase.com/<app>/<página>` | `ekfrase.com/writer/os`, `ekfrase.com/vernakula/convite/<código>` |
| O app aberto | `ekfrase.com/<app>/app` | `ekfrase.com/writer/app` |
| Uma tela dentro do app | `ekfrase.com/<app>/app/<tela>/<id>` | `ekfrase.com/writer/app/ideias`, `ekfrase.com/writer/app/historia/<id>` |

### Modo jogo (o castelo, sempre na raiz, depois do `#`)

| O quê | Endereço | Exemplo |
|---|---|---|
| O pátio (a página inicial do modo jogo) | `ekfrase.com/#/patio` | `ekfrase.com/#/patio` |
| O hall da torre do app | `ekfrase.com/#/<app>` | `ekfrase.com/#/writer` |
| A sala do app | `ekfrase.com/#/<app>/app` | `ekfrase.com/#/writer/app` |

### Os três pares, lado a lado

| | Modo normal | Modo jogo |
|---|---|---|
| Página inicial | `ekfrase.com` | `ekfrase.com/#/patio` |
| Hall do app | `ekfrase.com/writer` | `ekfrase.com/#/writer` |
| App | `ekfrase.com/writer/app` | `ekfrase.com/#/writer/app` |

Dentro do modo jogo, um objeto de uma sala (a escrivaninha, o globo) abre uma tela do app: aí a pessoa sai do
castelo e vai ao endereço do modo normal daquela tela (`ekfrase.com/writer/app/ideias`).

## As páginas do site na raiz

`apps` (a lista de apps), `conta` (Minha conta Ekfrase; `conta/inventario`), `equipe` (a área da equipe;
`equipe/pedidos`, `equipe/escolas`; `feedback` é o mesmo que `equipe`), `sobre`, `contato`, `privacidade`, `termos`,
`conferir` (Conferir este site), `futuro` (Para onde vamos: a visão da Rede Ekfrase), `computador` (o Ekfrase no
computador: o instalador do Motor, X12-5; o "No computador" de todo app leva para cá),
`redefinir/<código>` (o link do e-mail de senha) e `cadastro/<código>` (o link do e-mail de criar conta, de confirmar
o e-mail e de trocar o e-mail, X2c-2; de todo app que não tem tema de e-mail próprio). **Nenhum app pode ter um destes nomes.** A lista mora em
`PAGINAS_DO_SITE` (`packages/interface/src/enderecos.ts`) e no `publicar/.htaccess`; o teste cobra que sejam iguais.

## As telas de cada app

| App | Entrada | Páginas públicas | Dentro do app |
|---|---|---|---|
| Writer | `/writer` | `/writer/os` (`/writer/computador` leva a `/desktop`, X12-5) | `/writer/app` (a estante), `/writer/app/historia/<id>`, `/writer/app/escrever/<cena>`, `/writer/app/historico/<cena>`, `/writer/app/ideias[/<história>]`, `/writer/app/personagens/<id>`, `/writer/app/arquivos[/<id>]`, `/writer/app/notas[/<id>]`, `/writer/app/notas/pasta/<id>`, `/writer/app/convite`, `/writer/app/abrir/<chave>` |
| Vernákula | `/vernakula` | `/vernakula/entrar`, `/vernakula/criar`, `/vernakula/esqueci`, `/vernakula/redefinir/<código>`, `/vernakula/convite/<código>`, `/vernakula/cadastro/<código>` | `/vernakula/app` (a tela principal), `/vernakula/app/conta`, `/vernakula/app/textos`, `/vernakula/app/escolas`, `/vernakula/app/pedir`, `/vernakula/app/admin` |
| Maker | `/maker` | (nenhuma) | `/maker/app` (o editor), `/maker/app/novo`, `/maker/app/mapa`, `/maker/app/satelite`, `/maker/app/editar`, `/maker/app/abrir/<chave>` |
| Biblioteca | `/biblioteca` | (nenhuma) | `/biblioteca/app` (o acervo), `/biblioteca/app/livro/<id>`, `/biblioteca/app/ler/<id>[/<capítulo>]` |
| Notas | `/notas` | (nenhuma) | `/notas/app` (as pastas; no computador, com todas as notas ao lado), `/notas/app/pasta/<id>` (uma pasta; também `todas` e `sem`), `/notas/app/<id>` (uma nota), `/notas/app/lixeira` |

O `/<app>/app/abrir/<chave>` é o mesmo em todo app que abre arquivo `.ekfr` de outro app (`packages/arquivo`).

## Endereços antigos

Antes de 18/11/2026 os apps usavam `#/` por dentro (`ekfrase.com/writer/#/ideias`) e o castelo usava
`#/torre/<app>`. **Todo endereço antigo continua funcionando:** ao abrir, ele vira o novo sozinho, sem recarregar
(e-mails já enviados, favoritos, links salvos):

| Antigo | Novo |
|---|---|
| `ekfrase.com/#/torre/writer` | `ekfrase.com/#/writer` |
| `ekfrase.com/#/torre/writer/salas` | `ekfrase.com/#/writer/app` |
| `ekfrase.com/#/apps`, `/#/conta`, `/#/sobre`… | `ekfrase.com/apps`, `/conta`, `/sobre`… |
| `ekfrase.com/#/redefinir/<código>` | `ekfrase.com/redefinir/<código>` |
| `ekfrase.com/<app>/#/` | `ekfrase.com/<app>/app` |
| `ekfrase.com/<app>/#/<tela>` | `ekfrase.com/<app>/app/<tela>` (cada app traduz as exceções: no Writer, `#/inicio` → `/writer`) |

## Como funciona por dentro (para quem programa)

- **Uma fonte só:** `packages/interface/src/enderecos.ts`. `site.*` (páginas do site), `jogo.patio`,
  `jogo.hall(app)`, `jogo.sala(app)`, `entradaDoApp(app)`, `paginaDoApp(app, p)`, `noApp(app, tela)`. Nenhum app
  escreve endereço à mão.
- **Trocar de tela sem recarregar:** `irPara(url)` (usa `history.pushState`; o Voltar do navegador funciona),
  `aoMudarEndereco(f)` (avisa a cada troca) e `capturarLinks(linksDoApp(app))`: todo `<a href="/<app>/...">` troca
  de tela sem recarregar a página. Ler o endereço: `partesDoEndereco(app)` e `telaNoApp(app)`.
- **Os endereços antigos:** `migrarHashAntigo(app, traduzir)` no começo de cada app; `migrarEnderecoAntigo()` no castelo.
- **A entrada:** `entradaPedida()` = o endereço é a pasta do app (`/<app>/`) ou tem `?inicio`; ao entrar no app,
  `limparEntradaPedida()` troca o endereço para `/<app>/app`.
- **O servidor:** o `#` nunca chega ao servidor. Para os caminhos limpos, o `publicar/.htaccess` entrega o
  `index.html` do app (`/<app>/...`) ou o do castelo (as páginas do site). Arquivo que existe é servido como sempre.
- **Sem internet (PWA):** o service worker do Writer e o do Vernákula respondem a qualquer endereço da pasta do
  app com a página guardada.
- **No computador e no pendrive (a casca Electron do Writer):** a janela abre `app://writer/writer/` e a casca
  entrega o `index.html` para qualquer caminho sem extensão, como o site. O endereço não aparece para a pessoa,
  mas é o mesmo do site.
- **E-mails da ponte:** o link de senha é `<endereço do tema>redefinir/<código>`, o convite de escola é
  `<endereço do tema>convite/<código>` e o de criar conta (e confirmar ou trocar o e-mail) é
  `<endereço do tema>cadastro/<código>` (`ponte/src/Conta.php`, `Escolas.php`, `Cadastro.php`). O tema `ekfrase` (o de
  todo app sem tema próprio) tem o endereço `/`: o link cai na página do site, que no fim leva de volta ao app de onde a
  pessoa veio ("Abrir o Writer").
- **Prints e roteiros:** `node scripts/ver.ts <url-base> <pasta> app/ideias esqueci jogo:patio` (o caminho depois
  da pasta do app, sem a barra do começo; `jogo:<x>` abre `/#/<x>`).

## App novo

1. A entrada em `/<app>/` (`EntradaApp`); o app em `/<app>/app`; telas em `/<app>/app/<tela>`.
2. `capturarLinks(linksDoApp('<app>'))` e `migrarHashAntigo('<app>')` no começo do `main`.
3. A regra do `.htaccess` da pasta do app e o `base: '/<app>/'` do Vite (ver `docs/DESENVOLVER.md` §4).
4. No castelo: a torre em `lugares.json`; os endereços do modo jogo saem sozinhos (`/#/<app>`, `/#/<app>/app`).
