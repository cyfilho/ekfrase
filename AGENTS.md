# AGENTS.md — guia rápido para IAs (e pessoas com pressa)

Leia este arquivo primeiro. Ele diz onde está cada coisa, os comandos e as regras; com ele você não precisa vasculhar o repositório.

## O que é

Ekfrase é uma suíte de aplicativos **livres** (MPL-2.0) para criar e aprender, em fase beta de testes. Eles moram em `ekfrase.com/<app>/` e no Ekfrase Desktop: **Writer** (escrita focada, também no pendrive Writer OS), **Maker** (mapas e worldbuilding), **Notas** (notas rápidas) e **Biblioteca** (livros em domínio público, com leitor de EPUB). O **Vernákula** (sala de aula de escolas de idiomas) está parado e fora do site. Todos usam a mesma casca, os mesmos idiomas, o mesmo Guia de Arte e o mesmo formato de arquivo (`.ekfr`). Este repositório tem **o site inteiro**: os apps, o castelo da página inicial (`apps/castelo`), o servidor (`ponte/`, PHP, AGPL-3.0-or-later) e a montagem do site.

O servidor precisa de um banco MariaDB e de segredos que **nunca** entram no Git (senhas, chaves; ficam num arquivo fora da pasta pública do servidor). Sem ele, os apps rodam em **modo local**: sem conta e sem nuvem. O Maker abre direto o editor (Exportar/Importar `.ekfr` funcionam); a Biblioteca lê e baixa livros (anotar pede conta); o Writer escreve sem conta, no navegador; o Vernákula mostra só a tela de entrar.

## Mapa

| Caminho | O quê |
|---|---|
| `apps/maker/` | o Maker: `src/main.ts` (editor), `src/casca.tsx` (topo, conta, nuvem), `src/document.ts` (abrir/salvar). Pacotes dele em `packages/maker-*` |
| `apps/biblioteca/` | a Biblioteca: `src/App.tsx` (acervo, ficha), `src/Leitor.tsx` (leitor), `src/anotacoes.ts` |
| `apps/vernakula/` | o Vernákula: `src/App.tsx`, `src/telas/` |
| `apps/writer/`, `packages/writer-nucleo/` | o Writer (web); no computador, `sistema/writer-os/casca` (Electron), o pendrive em `sistema/writer-os/imagem` e o Gravador em `sistema/writer-os/gravador` |
| `apps/notas/`, `packages/notas/` | o Ekfrase Notas (web, no Writer e no castelo) |
| `apps/castelo/` | a raiz de ekfrase.com: a página inicial, o castelo em pixel art (modo jogo), Minha conta, as páginas do rodapé, `/conferir` e `/futuro` |
| `sistema/servidor/` | o Servidor Ekfrase (Node e TypeScript, AGPL), em construção: o protocolo da ponte para rodar em casa ou na escola |
| `ponte/` | o servidor (PHP, AGPL): `ekfrase.com/api/v1/…`; o esquema do banco em `ponte/sql/` |
| `publicar/`, `scripts/montar-publicacao.ts` | a raiz do site (o `.htaccess` com a CSP) e a montagem (`npm run publicar` → `publicacao/`) |
| `scripts/manifesto-site.ts`, `scripts/conferir-site.ts` | o manifesto do site e a conferência do ekfrase.com no ar (`npm run conferir-site`) |
| `packages/identidade`, `sincronia`, `transporte`, `motor`, `atualizacoes` | o núcleo: as chaves da pessoa e dos aparelhos, os documentos cifrados (Yjs), os caminhos deles, o correio entre apps e plugins, o lacre minisign das atualizações. Especificação em `docs/protocolo/`; o desenho em `docs/ARQUITETURA.md` |
| `packages/nucleo/` | idiomas (`criarTradutor`), tema, `estilo/tokens.css` e `base.css` (o Guia de Arte) |
| `packages/interface/` | casca comum em Preact: `AcoesTopo`, `RodapeEkfrase`, `EntradaApp`, `FormConta`, `Janela`, feedback, cliente do servidor (`ponte`), acervo da Biblioteca |
| `packages/arquivo/` | o arquivo `.ekfr`: `gravarEkfr`, `identificar`, `podeAbrir`, `REGISTRO`, `entregar`/`receber` |
| `packages/maker-core`, `maker-doc`, `maker-gen`, `maker-render` | grade hexagonal, documento (Yjs), geradores de mundo, desenho |
| `locales/<idioma>/<arquivo>.json` | **todos** os textos de interface (`pt-BR` e `en`) |
| `biblioteca/<AUTOR>/<Título>/` | os livros: EPUB + `livro.json` (a ficha) + PDF, DOCX, TXT |
| `scripts/chave.ts` | grava um texto nos dois idiomas de uma vez |
| `scripts/biblioteca.ts` | monta o acervo da Biblioteca a partir de `biblioteca/` (roda sozinho no `dev`/`build`) |
| `scripts/arte/gerar.mjs` | desenha as logos em pixel art (por código) |
| `tests/`, `packages/*/test/`, `apps/*/test/` | testes (Vitest) |
| `docs/DESENVOLVER.md` | o guia completo: regras, criar um app, contribuir |
| `docs/SERVIDOR.md` | como montar um servidor próprio (a ponte PHP) |
| `docs/formato-ekfr.md` | a especificação do `.ekfr` |

## Comandos

```sh
npm ci
npm run castelo      # http://127.0.0.1:5300/
npm run maker        # http://127.0.0.1:5173/maker/
npm run biblioteca   # http://127.0.0.1:5330/biblioteca/
npm run vernakula    # http://127.0.0.1:5310/vernakula/
npm run writer       # http://127.0.0.1:5350/writer/
npm run conferir     # tipos + testes + build: tem que passar antes de todo PR
npm run chave -- <arquivo> <chave> "texto em português" "text in English"
npm run conferir-site  # confere o ekfrase.com no ar com o manifesto assinado
```

Node 24 (o `.nvmrc`; os `scripts/*.ts` rodam direto, sem compilar). Stack: TypeScript estrito, Preact 11, Vite 8, Vitest. **O `package-lock.json` é o mesmo do site:** use `npm ci`, não `npm install` (outras versões dão outros bytes, e a conferência do site acusa).

## Regras (o teste e a revisão cobram)

1. **Nenhum texto de interface no código.** O texto vai para `locales/pt-BR/<arquivo>.json` **e** `locales/en/<arquivo>.json` (use `npm run chave`). No código: `t('<arquivo>.<chave>')`. Parâmetros com `{nome}`; plural com `chave.one`/`chave.other` e `{count}`. Exceção: o Maker chama `t('chave')` sem o prefixo `maker.`.
2. **Cabeçalho de licença** na 1ª linha de todo arquivo de código: `// SPDX-License-Identifier: MPL-2.0` (CSS: `/* … */`, HTML: `<!-- … -->`).
3. **Arte só por código**: nada de imagem pronta, gerada por IA ou baixada. Pixel art desenhada em TypeScript (veja `scripts/arte/gerar.mjs` e `packages/interface/src/acervo.ts`, `desenharCapa`).
4. **Celular e tema escuro**: funciona em 360 px sem rolagem lateral e nos dois temas. Cores só pelos tokens do Guia de Arte (`var(--papel)`, `var(--tinta)`, `var(--destaque)`…); a paleta de cada app fica em `apps/<app>/src/tema.css`.
5. **Casca comum**: topo com `AcoesTopo` (botões só com ícone, com `title` e `aria-label`), rodapé `RodapeEkfrase`, conta por `useConta`/`FormConta`. Não crie login próprio.
6. **Arquivos são `.ekfr`**: grave com `gravarEkfr`, abra com `identificar` + `podeAbrir`; app novo que grava arquivo entra no `REGISTRO`.
7. **TypeScript estrito**, sem `any`; dado de fora (arquivo, rede) é conferido antes de usar.
8. Commits com `git commit -s` (DCO); PR contra o `main`.
9. **Nenhum segredo no Git**: nada de senha, token ou chave privada em código, teste ou exemplo. O workflow "Site" roda o gitleaks em todo o histórico.
10. **Licença do servidor**: em `ponte/` e em `sistema/servidor/`, o cabeçalho é `SPDX-License-Identifier: AGPL-3.0-or-later`.
11. **O site roda sem relaxar a CSP** (`publicar/.htaccess`): nada de script inline, `eval`, fonte ou imagem de outro domínio.

## Criar um app novo

Copie a estrutura de `apps/biblioteca` (é o app mais curto) e siga o passo a passo de `docs/DESENVOLVER.md` §5. O que entra: `apps/<id>/` (com `base: '/<id>/'` no `vite.config.ts`), `locales/*/<id>.json`, a logo em `scripts/arte/gerar.mjs`, o app nos scripts `build` e `typecheck` do `package.json`.
