# Ekfrase

**Aplicativos livres para criar e aprender.** Servem a quem escreve, inventa mundos, estuda e ensina. Estão em [ekfrase.com](https://ekfrase.com) e no Ekfrase Desktop (Windows e Linux).

**O projeto está em fase beta de testes.** Seus textos ficam guardados no seu aparelho, e ainda pode haver defeitos. Se achar um, conte pelo balão de feedback de qualquer app ou abra uma [issue](https://github.com/cyfilho/ekfrase/issues).

Este repositório tem **o código do site inteiro**: os apps, o que eles dividem (a casca comum, os idiomas, o Guia de Arte, o formato de arquivo `.ekfr`, o núcleo com as chaves e a cifra), o castelo da página inicial, o servidor (`ponte/`) e a montagem do site. Com ele, qualquer pessoa pode [conferir](#conferir-o-ekfrasecom) que o ekfrase.com no ar é este código.

*Free/libre apps for creating and learning, at [ekfrase.com](https://ekfrase.com) and on Ekfrase Desktop (Windows and Linux). The project is in beta. This repository holds the source code of the whole site, and lets anyone check that the live site is built from it. English summary [below](#english).*

## Os apps

| App | O que faz | No ar |
|---|---|---|
| **Maker** (`apps/maker`) | mapas e worldbuilding: um planeta inteiro numa grade hexagonal, do continente à rua (arquivo `.ekfr`) | [ekfrase.com/maker](https://ekfrase.com/maker/) |
| **Biblioteca** (`apps/biblioteca`) | obras em domínio público traduzidas (CC BY-SA 4.0), com leitor de EPUB próprio: modo foco, tema noturno, destaques, notas e download em EPUB, PDF, DOCX e TXT | [ekfrase.com/biblioteca](https://ekfrase.com/biblioteca/) |
| **Writer** (`apps/writer` + `packages/writer-nucleo`) | escrita focada: histórias, capítulos e cenas, banco de ideias, folha em tela cheia. Funciona sem internet e todo pelo teclado (arquivos `.ekfr`, `.md` e `.docx`) | [ekfrase.com/writer](https://ekfrase.com/writer/) |
| **Notas** (`apps/notas` + `packages/notas`) | notas rápidas com listas de tarefas, tabelas, pastas, lixeira e notas trancadas por senha. Funciona no navegador, no Writer e dentro do castelo | [ekfrase.com/notas](https://ekfrase.com/notas/) |

O código do **Vernákula** (`apps/vernakula`), a sala de aula de escolas de idiomas, também está aqui, mas o app está parado e fora do site. Para onde o projeto vai: [ekfrase.com/futuro](https://ekfrase.com/futuro).

Todos os apps têm:
- interface em português e inglês.
- tema claro e escuro.
- versão para celular.
- arte desenhada só por código.
- a mesma conta do ekfrase.com.

## Rodar

Precisa do [Node.js](https://nodejs.org/) 24 (a versão do `.nvmrc`).

```sh
npm ci
npm run castelo      # a página inicial e o castelo: http://127.0.0.1:5300/
npm run maker        # http://127.0.0.1:5173/maker/
npm run biblioteca   # http://127.0.0.1:5330/biblioteca/
npm run writer       # http://127.0.0.1:5350/writer/
npm run conferir     # tipos, testes e build
```

O servidor (`ponte/`, em PHP) também está aqui, mas não roda sozinho: precisa de um banco MariaDB e dos segredos (as senhas do banco e do e-mail), que nunca entram no Git. Para montar o seu próprio servidor, veja **[`docs/SERVIDOR.md`](docs/SERVIDOR.md)**. Sem ele, no seu computador os apps rodam em **modo local**, sem conta:
- **Maker:** o editor abre direto. Exportar e Importar `.ekfr` funcionam.
- **Biblioteca:** dá para ler e baixar os livros.
- **Writer:** escolha "Escrever sem conta": os textos ficam no navegador. O protocolo de sincronização está em `docs/writer/protocolo/`.
- **Notas:** funciona direto no navegador sem conta, e sincroniza ao entrar em uma conta.

## Conferir o ekfrase.com

O código aberto só ajuda se o site no ar for mesmo este código. Por isso cada publicação do ekfrase.com é conferível:

- **O manifesto assinado.** A cada publicação, o site ganha um [`manifesto.json`](https://ekfrase.com/manifesto.json) com o SHA-256 de cada arquivo, assinado com a chave minisign da Ekfrase (a mesma que assina os apps para baixar, com a chave pública em `packages/atualizacoes/src/chave.ts`). A assinatura fica ao lado, em `manifesto.json.minisig`.
- **O registro de todas as publicações.** Uma cópia de cada manifesto e da assinatura fica no ramo **[`publicacoes`](https://github.com/cyfilho/ekfrase/tree/publicacoes/publicacoes)** deste repositório, um commit por publicação. Trocar um arquivo do site para uma pessoa só deixaria rastro.
- **Conferir do seu computador.** `npm run conferir-site` baixa o manifesto e a assinatura do ekfrase.com e confere a assinatura com a chave da Ekfrase. Depois confere se o manifesto é o último do ramo `publicacoes` (uma publicação antiga, mesmo assinada, não passa), baixa cada arquivo que o navegador recebe duas vezes, como um navegador comum e como a própria ferramenta, e refaz o SHA-256. Acusa o arquivo que não bate com a lista ou que veio diferente nas duas vezes. Confere também os cabeçalhos de segurança de cada resposta (a CSP e os outros que o `.htaccess` põe; o `.htaccess` vai dentro do manifesto assinado) e se as rotas limpas, como `/conta` e `/writer/app`, entregam o `index.html` certo. Com `--montagem publicacao`, compara também com o site que você montou (`npm run publicar`).
- **O que a conferência não pega.** Os arquivos do servidor (`api/`) nunca chegam ao navegador: só a montagem mostra que este código os gera, não que são eles que rodam lá. Uma página nova num endereço fora da lista e fora das rotas não aparece. E um servidor invadido que reconhece quem confere por outro sinal (o IP, a hora) pode entregar o original só a quem confere.
- **O workflow "Site".** O [`site.yml`](.github/workflows/site.yml) faz isso sozinho, a cada pull request, a cada mudança no `main` e todo dia (a conferência do site no ar, a cada 6 horas): monta o site a partir deste código e compara, byte a byte, com o manifesto assinado da publicação do mesmo código (o arquivo `.ekfrase-fonte` diz qual é), confere o ekfrase.com no ar e procura segredos em todo o histórico (gitleaks).
- **O passo a passo.** A página [ekfrase.com/conferir](https://ekfrase.com/conferir) explica estes comandos. Ela não confere nada por si: uma conferência feita pelo próprio site dependeria do próprio site, por isso a conferência é a do workflow ou a do seu computador.

O que o servidor guarda dos seus documentos está cifrado no seu aparelho. O que resta confiar é o código que o navegador recebe, e é isso que se confere aqui. A cifra tem revisões nossas, abertas, e **aguarda revisão externa**: ainda nenhuma pessoa de fora a auditou. O desenho da segurança está em [`docs/ARQUITETURA.md`](docs/ARQUITETURA.md) e as revisões de segurança, abertas, em [`docs/revisao/`](docs/revisao/).

## Desenvolver

- **[`AGENTS.md`](AGENTS.md)**: o mapa, os comandos e as regras em uma página. É por ele que uma IA (ou você) deve começar.
- **[`docs/DESENVOLVER.md`](docs/DESENVOLVER.md)**: o guia completo, com as regras, como criar um app e como contribuir.
- **[`docs/SERVIDOR.md`](docs/SERVIDOR.md)**: como montar o seu próprio servidor com a ponte PHP (hospedagem comum, VPS ou computador local).
- **[`docs/formato-ekfr.md`](docs/formato-ekfr.md)**: o arquivo `.ekfr`, que diz de qual app ele é.
- Perguntas e ideias: **[Discussions](https://github.com/cyfilho/ekfrase/discussions)**. Erros: [Issues](https://github.com/cyfilho/ekfrase/issues).

## Licença

- Código: **MPL-2.0** ([`LICENSE`](LICENSE)), inclusive o código que desenha o castelo.
- Os servidores (`ponte/` e `sistema/servidor/`): **AGPL-3.0-or-later** ([`ponte/LICENSE`](ponte/LICENSE)).
- Textos traduzidos da Biblioteca (`biblioteca/`): **CC BY-SA 4.0**.
- O nome Ekfrase, a logo e o visual do castelo não são cedidos pela licença do código: veja a **[política de marca](TRADEMARK.md)** (o que pode, o que pede permissão, o que fazer num fork ou num portal próprio).
- Contribuições com DCO (`git commit -s`).

---

## English

Ekfrase is a family of free/libre web apps (MPL-2.0):

- **Maker:** maps and worldbuilding on a hierarchical hex grid, from continents down to city streets.
- **Biblioteca:** public-domain books translated into Portuguese, with its own EPUB reader, highlights, notes and downloads.
- **Writer:** focused writing (stories, chapters, scenes, an idea bank), offline and keyboard-only friendly.
- **Notas:** quick notes with checklists, tables, folders, trash and password-locked notes.
*(Vernákula is currently paused on the live site as the decentralized Ekfrase Network foundation advances. See [ekfrase.com/futuro](https://ekfrase.com/futuro).)*

They share:
- a common shell.
- Portuguese and English UI.
- light and dark themes.
- mobile layouts.
- art drawn entirely in code.
- a file format, **`.ekfr`**, whose envelope says which app a file belongs to.

Stack: TypeScript, Preact, Vite and Vitest. The ekfrase.com server (`ponte/`, PHP, AGPL) is here too, with a self-hosting guide in [`docs/SERVIDOR.md`](docs/SERVIDOR.md). Locally without a server, the apps run without an account.

**Verifying ekfrase.com:** every publication of the site ships a `manifesto.json` (the SHA-256 of every file) signed with the Ekfrase minisign key, and a copy of each one is kept in the [`publicacoes`](https://github.com/cyfilho/ekfrase/tree/publicacoes/publicacoes) branch. `npm run conferir-site` checks the live site against it: the signature, that the served manifest is the latest one in that branch, every file downloaded both as an ordinary browser and as the tool itself, the security headers and the clean routes. It cannot see the server-side files (`api/`), a new page outside the list, or a compromised server that recognizes the checker by IP or time. The "Site" workflow rebuilds the site from this code and compares it byte by byte, and [ekfrase.com/conferir](https://ekfrase.com/conferir) is the step-by-step guide to run these checks yourself (it checks nothing in the browser, on purpose). The code is MPL-2.0, while the Ekfrase name, logo and castle look are trademarks ([`TRADEMARK.md`](TRADEMARK.md)).

The docs are in Brazilian Portuguese. Start with [`AGENTS.md`](AGENTS.md). Questions in English are welcome in the Discussions.
