# A arquitetura da família Ekfrase: o plano (X0)

> 26/11/2026. O pedido do Alcy está na PRIORIDADE AGORA do `COMECAR.md`: base colaborativa em **Yjs em tudo**, mesmo antes
> de existir servidor; **tudo plugin-based**; **os apps conversando entre si**; **sempre bastante seguro**; seguir ao máximo o
> `docs/guias/guia_de_arquitetura_resiliente_su_te_ekfrase.md`, **sem IA nos apps** (do §6 do guia, só o nível 2); e o **Assistente
> de Rede**. **Este documento é só o plano: não tem código.** Ele engloba o C5 (colaboração e plugins) e responde à P8 do
> `docs/notas/PLANO.md`.
> Para escrever, li: o `CLAUDE.md`; o guia inteiro; o `07-motor-e-ecossistema.md` e as `DECISOES.md` (DEC-P032, P053, P057,
> P067, P072 a P074); `docs/ATUALIZACOES.md`; os `CLAUDE.md` de `packages/maker-doc`, `writer-nucleo`, `arquivo`,
> `interface`, `atualizacoes`, `nucleo`, da `ponte/` e da casca; o `docs/writer/PLANO.md` (§3 a §5); o `docs/notas/PLANO.md`;
> e o `Colaboracao.php` do Histórias do Persis.
> **Respondido em 26/11/2026:** o Alcy aceitou todas as recomendações do §19; as decisões são a DEC-P076 a P081 do
> `DECISOES.md`. **A X1 foi feita em 26/11** (`packages/identidade`, a especificação em `docs/protocolo/identidade/`);
> dois ajustes dela estão no §5.2 e no §13.3.
>
> **Mudança de rota em 02/01/2027 (DEC-P107 a P114).** O Ekfrase passou a ser uma suíte para criar e aprender, em fase beta de testes. Neste documento isso muda o seguinte:
> - **Os apps:** ficam o Writer, o Maker, o Notas e a Biblioteca, que absorveu o plano do Books. Nascem no núcleo o Timer, o Pomodoro, a Agenda, o Estudos, o Planos, o Conlang e a Página pública.
>   O Aqy, o Tutti, a Aldeia e o Persis, citados abaixo, não são mais apps da família. O Vernákula está parado.
> - **O modo jogo (o castelo)** passa a existir só no Desktop.
> - **A ordem:** primeiro a renovação dos apps, depois a cifra pós-quântica (§13.7) e o que falta da X13 em diante (§16).
> - **Os arquivos:** a rede leva o que é criado no Ekfrase. Não há álbum de fotos nem drive (X20 e X21).
> **Atualizado em 05/12/2026 (Rede Ekfrase, DEC-P085 a P088, §20):** o Vernákula foi adiado e a etapa **X11** saiu do
> roteiro atual (volta quando ele voltar); entram a visão de rede sem dono (papel `guarda`, descritor de nó,
> computador servindo via Motor sem abrir porta, enxame fechado vs torrents públicos) e as etapas **X19 a X25**.

---

## 0. Em palavras simples (para o Alcy)
- **Tudo mora primeiro no aparelho da pessoa.** O computador, o celular ou o pendrive guarda o original. A nuvem deixa de
  ser "o lugar dos dados" e vira só um dos caminhos por onde eles andam. Sem internet, tudo funciona; com internet, tudo se
  encontra.
- **Todo dado vira um documento colaborativo (Yjs).** Cada texto, mundo, nota, anotação e turma vira um documento que duas
  pessoas (ou dois aparelhos seus) podem mudar ao mesmo tempo, e as mudanças se juntam sozinhas, sem perder nada. O Maker
  já funciona assim; os outros apps passam a funcionar também.
- **A nuvem vira uma caixa de correio fechada.** A ponte da Hostinger guarda e repassa pacotes **cifrados**. Ela sabe que
  existe um pacote, mas não sabe o que tem dentro. Nem a Ekfrase lê os seus textos.
- **A pessoa é as suas chaves.** Cada pessoa e cada aparelho ganha um par de chaves (como uma assinatura que não se falsifica).
  Entrar com e-mail e senha continua igual para quem usa. A diferença é que dá para usar sem conta e sem internet, e a conta
  passa a guardar as chaves num cofre que só a pessoa abre. Quem perde a senha precisa do **kit de recuperação** (12
  palavras) ou de outro aparelho seu (pergunta P1).
- **Os caminhos:** o mesmo aparelho, a rede local, um servidor próprio, a nuvem, a conexão direta entre dois navegadores
  (WebRTC), o pendrive e, no fim, o rádio (Reticulum). O app **descobre sozinho** quais existem naquela hora e usa esses. O
  que não existe **nem aparece**: não fica botão que não funciona.
- **Plugins em tudo.** Cada app ganha "encaixes" para plugins: temas, falas de NPC, modelos de história, pincéis do Maker,
  exportadores. Os plugins com código rodam numa **caixa fechada**, sem internet e sem enxergar os dados dos outros apps, e
  pedem permissão como no celular ("Este plugin poderá: …").
- **Os apps conversam entre si** por um "correio interno", o Motor. Exemplos: o Notas pede ao Writer que crie uma ideia, e o
  Writer pede ao Maker que escolha um lugar do mapa. Cada tipo de dado tem um dono, e ninguém mexe nos dados do outro.
- **O Assistente de Rede** monta a rede local passo a passo, como um ajudante que pergunta e testa sozinho. Ele cobre os
  computadores no mesmo Wi-Fi, um computador servindo os outros, dois computadores ligados por cabo e a ligação por
  Bluetooth. Os aparelhos se pareiam com um QR code ou um código curto e conversam cifrados. Ao conectar, ele liga a
  colaboração ao vivo, os arquivos e as contas da rede.
- **O Motor no computador** é o Ekfrase inteiro para baixar: o castelo offline, os apps, o servidor da rede local e as
  atualizações (as mesmas do Writer, com o lacre). Ele nasce da casca que o Writer no computador já tem.
- **O pendrive "El Paquete":** um pendrive com o Motor, os apps, os livros, a Wikipédia (`.zim`) e as suas mudanças. Com ele,
  outra pessoa instala e começa **sem nunca ter tido internet**.
- **Sem IA.** Os ajudantes (o Assistente de Rede, a ajuda dos apps, as falas dos NPCs) são árvores de perguntas e regras
  escritas à mão. Eles sempre mostram o "Por que isso?".
- **O que você vê primeiro (no site, sem servidor novo):** tudo salvo no aparelho, os apps abertos juntos se atualizando na
  hora, os seus aparelhos em dia pela nuvem cifrada, escrever junto quase ao vivo (com 1 a 3 segundos de atraso) e levar e
  trazer pelo pendrive. A rede local, o cabo e o Bluetooth chegam com o Motor (a parte 2).
- **O tamanho:** o plano inicial tinha 18 etapas (§16); em 05/12/2026 (§20, DEC-P085 a P088) a X11 saiu com o adiamento do
  Vernákula e entraram as etapas X19 a X25 da Rede Ekfrase. Cada etapa tem um PR, entrega algo que funciona sozinho, e o site
  nunca fica quebrado no meio do caminho.
- **As suas respostas (26/11):** todas as minhas recomendações do §19 (13 perguntas).

---

## 1. De onde partimos (conferido no código em 26/11/2026)

| App | Onde os dados moram | Como sincroniza | Yjs | Plugins | Sem internet |
|---|---|---|---|---|---|
| **Maker** | IndexedDB (o rascunho, um por conta) e o `.ekfr` | nuvem `documentos`: sobe o arquivo inteiro e troca o anterior, 4 s depois | **sim** (`maker-doc`, `DocStore`, DEC-024) | `PluginRef {version, source}` dentro do documento (só a referência; nada roda) | sim (rascunho) |
| **Writer** (web, computador, Writer OS) | IndexedDB / SQLCipher (casca) | `escrita/*`: registros com relógio HLC, campo a campo; o texto da cena que perde vira **cópia de conflito** | não | não (o "plugin" que aparece é do Vite e do CodeMirror) | sim (PWA, casca, OS) |
| **Vernákula** | na ponte (MariaDB): escolas, cursos, turmas, matrículas, convites, textos, arquivos | o servidor decide (sessão + papéis) | não | não | não |
| **Biblioteca** | acervo estático; onde parou e as anotações em `inventario/item` (ponte) | pedido a pedido | não | não | ler sim (PWA); anotar só com conta e rede |
| **Castelo / conta** | `lugares.json` estático; perfil, foto, inventário na ponte | pedido a pedido | não | não | em parte |
| **Notas** | só o plano (`docs/notas/PLANO.md`) | — | — | — | — |

**Peças que já servem e ficam:**
- do `writer-nucleo`: o `uuid.ts` (UUID v7), o `hlc.ts`, o `ordem.ts` (índice fracionário) e a bateria comum de armazéns;
- o `packages/arquivo` (o `.ekfr` e a entrega entre apps);
- o `packages/atualizacoes` (o lacre minisign Ed25519, os Releases, o download com retomada, o manifesto);
- da casca: o `selo.ts` (X25519 + HKDF + AES-GCM), o `banco.ts` (SQLCipher), o `cofre.ts`, o `rede.ts` (só o servidor
  escolhido), o `servir.ts` (`app://` e a CSP) e as travas;
- o `@noble/hashes`.

**O que falta para o pedido:**
- nenhum app colabora ao vivo;
- a nuvem lê tudo (não há cifra de ponta a ponta);
- a identidade é o e-mail e a senha guardados na ponte;
- não há rede local, nem sincronia pelo pendrive, nem plugins de verdade;
- o Motor desktop não existe, mas a casca do Writer é o embrião dele (a pasta já se chama `src/motor/`).

---

## 2. As regras: o guia, os pedidos do Alcy e o que cada uma decide

| Regra | De onde | O que decide aqui |
|---|---|---|
| Zero dependência de nuvem | guia §1.1 | todo recurso essencial funciona só no aparelho; a nuvem é um transporte entre outros (§7) |
| Sem *kill-switch*, sem telemetria | §1.2 | nada de licença online; nada sai sem a pessoa mandar (o feedback já é assim); atualização com o modo "Só quando eu mandar" (§11.4); varredura das dependências (§13.5) |
| O aparelho é a fonte da verdade | §1.3, §3.1 | o armazém local é o original; servidor guarda cópia cifrada |
| Degradação graciosa | §1.4 | transportes por detecção (§7.3): sem rede, o pendrive; sem servidor, o aparelho |
| Agência cognitiva | §1.5, §2 | pontos de confirmação nas ações críticas, a origem de cada dado à vista (§8.7), registros legíveis do que foi feito |
| CRDT | §3 | **Yjs como único CRDT** (§6.1); histórico e autoria pelo registro assinado (§6.4). Consultas locais: SQLite (SQLCipher) no computador; PGLite e LiveStore não entram (peso sem ganho agora). Nada de PowerSync/ElectricSQL |
| Transporte agnóstico | §4.1 | a interface `Transporte` com adaptadores (§7); Reticulum/LXMF por último, como programa à parte |
| *Sneakernet* | §4.2 | o `.ekfr` tipo `pacote` (§7.6) e o pendrive "El Paquete" (§11.5), com o começo 100% sem internet |
| ZIM | §5 | `packages/zim` (§14.1) |
| IA | §6 | **o nível 1 (SLM, `llama.cpp`, MLC) não entra** (Alcy, 26/11). O nível 2 entra: regras e árvores com o "Por que isso?" e a busca no ZIM (§14.2). J48 e fuzzy só quando um app pedir |
| Módulos | §7 | os pacotes do §4 deste plano; o `ekfrase-ai-edge` não existe |
| Pronto | §8 | o checklist adaptado (§15) |
| Yjs em tudo, mesmo sem servidor; o que não dá hoje não aparece, mas fica pronto | Alcy, 26/11 | §6, §7.3, §10 |
| Plugins; apps conversando; seguro | Alcy, 26/11 | §8, §13 |
| O Assistente de Rede | Alcy, 26/11 | §9 |
| A ordem: núcleo e apps → núcleo offline → tudo para baixar com atualizações | Alcy, 26/11 | §16 |

Continuam valendo todas as regras da casa (`CLAUDE.md`): nada gerado por IA (DEC-P007), textos só pelos idiomas, celular
primeiro, um PR por entrega, o protocolo da ponte como contrato com teste (regra 6).

---

## 3. O desenho

```
 ┌──────── apps: Writer · Maker · Biblioteca · Notas · castelo · (os que vêm: Timer, Pomodoro, Agenda, Estudos…) ────────┐
 │  telas (Preact) · cada app = um manifesto + o que ele oferece aos outros + os encaixes de plugin                       │
 └──────────────────────────────────────┬─────────────────────────────────────────────────────────────────────────────────┘
                                        │  ekfrase.<serviço>.<ação>(…)   (o protocolo do Motor, §8)
 ┌──────────────────────────────────────▼─────────────────────────────────────────────────────────────────────────────────┐
 │ packages/motor ......... serviços, donos dos dados, permissões, pedidos e eventos entre apps, plugins e a caixa      │
 │ packages/sincronia ..... documentos Yjs, armazém local, registro assinado, bases, histórico, presença               │
 │ packages/identidade .... pessoa e aparelhos, assinar, cifrar de ponta a ponta, kit de recuperação                   │
 │ packages/transporte .... o mesmo envelope cifrado por qualquer caminho, ligado só quando o caminho existe:          │
 │                          aparelho · servidor da rede · servidor próprio · nuvem (ponte) · WebRTC · pendrive · Reticulum│
 │ packages/regras · packages/zim ..... os ajudantes sem IA e o conhecimento offline                                   │
 └────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────┘
   onde roda: navegador (Motor web) · computador (Motor desktop) · Writer OS · servidor (Servidor Ekfrase ou ponte PHP)
```

**Quem chama quem:** app → `motor` → `sincronia` → `identidade`. O `transporte` só é chamado pela `sincronia` (e pelo
Assistente de Rede). Nenhum app fala direto com as rotas de documentos da ponte.

---

## 4. Os pacotes

| Pacote | Faz | No guia (§7) | Licença / público |
|---|---|---|---|
| `packages/identidade` | chaves da pessoa e dos aparelhos, certificados e revogação, assinar e conferir, a caixa para uma pessoa, a chave de documento por época, o kit de recuperação, o cofre de chaves com senha | `ekfrase-identity` | MPL, público |
| `packages/sincronia` | o `Documento` (a camada fina sobre o Yjs, como o `DocStore` do Maker), os armazéns (IndexedDB, memória, SQLite pela casca), os envelopes, as bases, o histórico, a presença, o líder por aparelho | `ekfrase-sync` | MPL, público |
| `packages/transporte` | a interface `Transporte`, os adaptadores, a detecção (`capacidade()`), o formato do pacote do pendrive | `ekfrase-transport` | MPL, público |
| `packages/motor` | o protocolo do Motor (§8): mensagens, serviços, donos, permissões, pedidos, eventos; o anfitrião dos plugins (a caixa) e o catálogo assinado; os manifestos dos apps | o "Motor" do `07` §1 | MPL, público |
| `packages/regras` | regras e árvores de perguntas, com o "Por que isso?" e o registro (nível 2 do §6) | `ekfrase-symbolic` | MPL, público |
| `packages/zim` | lê `.zim` sem copiar; busca por título (e por texto no computador) | `ekfrase-zim` | MPL, público (decodificadores a conferir) |
| `packages/interface` (existe) | ganha: a tela "Rede e aparelhos", parear (QR e código), o selo de origem, a confirmação das ações críticas, a tela "Plugins", o indicador comum | `ekfrase-ui-kit` | MPL |
| `packages/atualizacoes` (existe) | ganha: pacotes de app e de plugin, o catálogo, outras fontes (servidor da rede, pendrive), o modo "Só quando eu mandar" | — | MPL |
| `packages/arquivo` (existe) | ganha os tipos `pacote`, `plugin` e `app` | — | MPL |
| `sistema/motor` | o Motor desktop (Electron), nascido da casca do Writer (§11.1) | — | MPL, público |
| `sistema/servidor` | o **Servidor Ekfrase** (Node 24, TypeScript): o mesmo contrato da ponte + os documentos + o tempo real (WebSocket) + os apps; roda dentro do Motor (o servidor da rede local) ou sozinho (servidor próprio) | — | AGPL (como a ponte); público com o Motor v0 (revê a DEC-P055) |
| `ponte/` (existe) | ganha as rotas `docs/*`, `chaves/*` e `blobs/*` (§7.4) | — | AGPL |

**Só a `sincronia` importa o `yjs`** (a regra do `DocStore`, DEC-024, vale para todos). As exceções são o `DocStore` do
Maker, que continua o mesmo, e a ligação do CodeMirror no Writer (`y-codemirror.next`).

---

## 5. Identidade por chaves (guia §4.1, §7)

### 5.1 As chaves
- **Pessoa:** um par Ed25519 (assinar) e um X25519 (cifrar), as mesmas curvas do Reticulum. Assim, uma identidade Ekfrase
  pode virar uma identidade Reticulum sem trocar nada. O endereço é um hash de 16 bytes das chaves públicas. A chave da
  pessoa quase não é usada: ela apresenta aparelhos novos e serve na recuperação. Fica sempre cifrada (no cofre).
- **Aparelho:** cada navegador, computador ou pendrive tem o próprio par, com um certificado assinado pela pessoa
  (`{pessoa, aparelho, nome do aparelho, criado}`). O dia a dia usa a chave do aparelho. Aparelho perdido é revogado: a lista
  fica no documento `pessoal` e na ponte.
- **Bibliotecas:** `@noble/curves`, `@noble/ciphers` e `@noble/hashes` (MIT, auditadas, JS puro). Elas funcionam também na
  página `http://` aberta pelo servidor da rede local, onde o navegador não oferece o `crypto.subtle`. Desde a X13-7, onde ele existe,
  o WebCrypto confere as assinaturas em lote, e o `@noble` decide sempre que ele não garantir.

### 5.2 A conta Ekfrase vira um cofre (e continua igual para quem usa)
- Entrar com e-mail e senha continua. A novidade é o aparelho novo: depois de entrar, a ponte devolve o **cofre de chaves**
  (a chave da pessoa cifrada com uma chave tirada da senha por Argon2id). O aparelho abre o cofre, gera o próprio par e se
  apresenta.
- **A senha não pode mais ir ao servidor como vai hoje**, senão o servidor abriria o cofre. O login muda para o modelo do
  Bitwarden: o aparelho tira da senha duas chaves diferentes. **Como ficou na X1:** um Argon2id só dá uma chave mestra, e o
  HKDF tira dela as duas, com rótulos diferentes (uma não se deduz da outra). Dois Argon2id dariam a mesma proteção pelo
  dobro do tempo. A **de entrar** vai à ponte, que guarda o `password_hash` dela. A **do cofre** nunca sai do aparelho.
  Os parâmetros andam no cofre (a ponte os devolve antes do login), e o aparelho recusa os fracos demais. Nas contas de
  hoje, a ponte confere a senha do jeito antigo uma última vez, no próximo login, e troca.
- **Trocar a senha** recifra o cofre.
- **Esqueci a senha (pelo e-mail):** a conta volta, mas o cofre não abre com a senha nova. Ele abre com o **kit de
  recuperação** (as 12 palavras, ou o arquivo e o QR impressos) **ou com outro aparelho seu** que esteja aberto ("confirme
  no outro aparelho"). Sem nenhum dos dois, os documentos cifrados se perdem (P1).

### 5.3 Sem conta e sem internet
- Quem nunca criou conta ganha a identidade no primeiro uso, em silêncio, como o "dono local" de hoje. O kit de recuperação
  é oferecido na hora certa (ao guardar o primeiro texto, com um lembrete leve e sem insistir, guia §2).
- Ligar à conta depois mantém a mesma identidade (o `adotar` de hoje, generalizado).

### 5.4 Contas da rede (sem e-mail)
- No servidor da rede local (§9), a pessoa entra só com o nome e o personagem. A identidade dela é o par do aparelho,
  aprovado por quem cuida do servidor (o professor do laboratório, por exemplo). Depois ela pode ligar a identidade a uma
  conta Ekfrase sem perder nada.

### 5.5 Escolas e grupos
- Uma escola é um **Espaço** (§6.3) com dono e administração. Os papéis do Vernákula (admin, coord_geral, coordenacao,
  docente, discente) viram os papéis do Espaço.

### 5.6 O aparelho roubado: a decisão da X2 (26/11/2026)
O risco do §17: na X1, cada aparelho aberto guardava a chave da pessoa, e as chaves de documento eram entregues para ela.
Quem roubasse um aparelho ficaria com tudo, inclusive com o que chegasse depois. **A decisão:**
- **A chave da pessoa não mora em aparelho nenhum.** Ela só fica aberta por instantes: ao entrar num aparelho novo (o cofre
  abre com a senha), ao trocar a senha, ao revogar um aparelho e ao refazer o cofre pelo kit. Depois, é apagada. Cada
  aparelho guarda só o par dele e as **gerações da chave de caixa** que recebeu.
- **A chave de caixa tem gerações** (como as PUK do Keybase), tiradas da semente: `HKDF(semente, "ekfrase/caixa/v1",
  "geracao:<g>")`. O kit refaz todas, e nada se perde com ele. As entregas para a pessoa vão para a geração atual, que a
  pessoa declara num JSON assinado. A ponte guarda a declaração, e quem manda uma chave confere a assinatura.
- **Revogar faz nascer a geração seguinte.** Quem revoga (com a senha, que abre o cofre) a entrega aos aparelhos que ficam,
  pela caixa de entrada de chaves. O revogado não a recebe e não consegue tirá-la, porque não tem a semente. Revogar também
  tira as sessões dele.
- **"Confirme no outro aparelho" pela guarda dividida** (como a recuperação por aparelho do Proton). Cada aparelho guarda a
  semente **cifrada** com uma chave sorteada, a "guarda", e a guarda fica **só na ponte**. Nenhum dos dois sozinho abre
  nada: quem rouba o aparelho tem a cópia cifrada; quem invade o servidor tem a guarda. Revogar apaga a guarda, e a cópia do
  aparelho roubado vira lixo. A ponte só entrega a guarda com o cofre **trancado** (a senha foi redefinida pelo e-mail), para
  o próprio aparelho refazer o cofre ou para atender o pedido de um aparelho novo da mesma conta. Ela avisa por e-mail a
  cada vez. Assim, quem esqueceu a senha e não tem o kit, mas tem outro aparelho seu, recupera tudo (a promessa da P1).
- **Quem rouba o aparelho aberto**, com a sessão, leva o que o aparelho já tinha (as gerações e as chaves de documento até
  ali). Isso nenhum desenho evita. Mas ele não leva a chave da pessoa: sem a senha e sem o e-mail, não apresenta aparelhos,
  não revoga os da pessoa e não troca o cofre (a ponte só aceita o cofre assinado pela pessoa). Com o e-mail da pessoa nas
  mãos, ele conseguiria redefinir a senha e abrir a cópia. Por isso há o aviso por e-mail, e por isso vale revogar o
  aparelho logo ("Seus aparelhos", de outro aparelho).
- **Sem kit e sem outro aparelho:** a conta recomeça com uma pessoa nova (um kit novo); os aparelhos de antes saem, e o que
  estava cifrado para a pessoa de antes não abre mais (a P1). A conta sai também dos espaços dos outros e só volta por convite
  (ponte 0.24.2).
- **Sair** tira o aparelho da conta e apaga as chaves dele do navegador: no computador da escola, nada fica.
- **A sessão ligada ao aparelho:** o aparelho assina o desafio da sessão (`sessao-aparelho`), e a ponte liga a sessão e o
  "lembrar" a ele. Revogado o aparelho, os dois acabam.
- **A corrida contra quem tem o e-mail (X2c-4, 27/11/2026; M1c e M1d da revisão R2c).** Depois de redefinir a senha pelo
  e-mail, a ponte **espera 72 horas** para entregar a guarda, aceitar um pedido de aparelho novo ou começar uma pessoa nova
  (`espera` 409, com a data). O kit abre na hora. Nesse tempo, os aparelhos da pessoa (que ficaram sem sessão) ainda provam
  quem são com a chave DELES: assinam um pedido sobre um desafio da ponte (contexto `pedido-aparelho`, especificação §13) e
  - **veem o aviso** "A senha foi redefinida em <data>. Não foi você?" (o `BotaoConta` de todo app pergunta sozinho quando o
    navegador tem as chaves de um aparelho e ninguém entrou);
  - **cancelam a redefinição** (aprovado pelo Alcy em 27/11): a senha e os parâmetros de antes voltam (a ponte os guarda ao
    redefinir, `id_cofres.senha_antes`/`kdf_antes`), o cofre destranca, todas as sessões e os "lembrar" caem, os links de
    senha nova deixam de valer e sai o e-mail `redefinicao_cancelada`;
  - **tiram outro aparelho** ("Tirar", também em "Seus aparelhos" com o cofre trancado): o tirado perde a guarda, as caixas,
    as sessões e o "lembrar" e não se apresenta mais (`id_aparelhos.tirado_em`). A revogação de verdade (a geração nova da
    chave de caixa, que o tirado não recebe) o app faz sozinho quando o cofre abrir.
  O limite: quem tem o e-mail **e** um aparelho da pessoa ainda não tirado também assina (tira os outros, cancela). Os dois
  correm; quem tem o kit ganha. Por isso vale tirar logo o aparelho perdido.
- A especificação está em `docs/protocolo/identidade/` §9 a §13, com os casos em `geracoes.json`. A ponte confere tudo com
  o `sodium` (as rotas `chaves/*`, `ponte/src/Chaves.php`).

---

## 6. Os documentos em Yjs (guia §3)

### 6.1 Um CRDT só: o Yjs
- **Por quê:**
  - o Maker já usa;
  - é o melhor para texto ao vivo (o `y-codemirror.next` traz os cursores dos outros);
  - é pequeno;
  - funciona sem servidor.
- **E o Automerge?** O guia o prefere quando se quer o histórico num grafo endereçado por hash. Aqui o **registro assinado**
  (§6.4) faz esse papel: cada mudança tem autor, número e o hash da anterior do mesmo aparelho. O histórico legível fica nas
  bases e nas versões (§6.5). Dois CRDTs dobrariam o código e os erros.

### 6.2 O que vira um documento
Um `Documento` é um Y.Doc com id (UUID v7), tipo, Espaço e a versão do esquema do app.

| App | Documentos |
|---|---|
| Writer | `historia` (a árvore: capítulos, cenas sem o texto, personagens, as ideias da história, a ordem por índice fracionário) · `cena` (o texto, em Y.Text, e os comentários ancorados) · `ideias` (as soltas, da pessoa) |
| Notas | `caderno` (pastas e lista) · `nota` (Y.Text) |
| Maker | `mundo` (o de hoje, inteiro) |
| Biblioteca | `leitura` por livro (onde parou, anotações) · `estante` (os livros da pessoa) |
| Conta / castelo | `pessoal` (preferências, aparelhos, revogações, o que é só da pessoa) |
| Vernákula | `escola` (a estrutura) · `turma` (mural, materiais, aulas) · `caderno` (aluno × turma) |

**A cena fica separada da história** por dois motivos. Carrega só a cena aberta (um romance não pesa). E permite **acesso
por capítulo**, que o Histórias do Persis tem, porque cada documento tem a sua chave.

### 6.3 Espaços, membros e papéis
- Um **Espaço** diz quem participa e com que papel: dono, escritor, editor, comentador ou leitor; na escola, os papéis do
  Vernákula. Os documentos de um Espaço usam a lista dele, e um documento pode restringir mais (um capítulo só para
  alguns).
- **A lista de membros** é um registro que só cresce e é assinado. Cada entrada diz quem adicionou quem e com que papel, com a
  assinatura de um aparelho de quem pode fazer isso. Quando dois administradores mudam a lista ao mesmo tempo, vale uma regra
  fixa: a ordem pelo relógio lógico e, no empate, o dono vence. É um risco anotado no §17.
- **Quem não pode escrever não escreve.** O Yjs sozinho não tem permissão nenhuma: ela vem daqui. Todo aparelho confere a
  assinatura e o papel do autor antes de aplicar uma mudança, e a mudança de um leitor é recusada (o servidor nem a aceita).
- **Tirar alguém** gera uma chave nova do documento (uma época nova), entregue só a quem fica. O que a pessoa já tinha visto
  continua com ela, porque não dá para "desver", e a tela diz isso.
- **Convidar** tem dois jeitos:
  - (a) **uma pessoa:** a chave do documento vai cifrada para a chave dela, pela caixa de entrada de chaves da ponte ou do
    servidor;
  - (b) **um link:** a chave vai depois do `#` do endereço, que o navegador nunca manda ao servidor. O link tem papel e
    validade, e o papel padrão é leitor.

### 6.4 O registro de mudanças (o que viaja)
Cada mudança Yjs vira um **envelope**:

```
{ v, doc, época, aparelho, seq (do aparelho: 1, 2, 3…), anterior (hash do envelope anterior do mesmo aparelho),
  tipo: atualizacao | base | membros | presenca | fim | volta | ciente (os três últimos: §6.8, desde a AP-1),
  cifrado (XChaCha20-Poly1305 com a chave da época; o cabeçalho entra como dado associado),
  assinatura (Ed25519 do aparelho) }
```

- **O servidor guarda e repassa sem abrir** (uma caixa postal cega). Ele confere só a assinatura e se o aparelho é de um
  membro, para ninguém encher a caixa de lixo.
- **O mesmo envelope anda por qualquer transporte** (§7). Por isso o pendrive, a rede local e a nuvem nunca divergem no
  formato.
- **Agrupar:** as mudanças seguidas viram um envelope só (a cada ~300 ms digitando, ou ao parar). O conteúdo é comprimido
  antes de cifrar.
- **Formato:** binário e compacto (o LoRa pede, §7.7). Pela ponte PHP, ele vai dentro de JSON em base64.
- **Especificação para outras linguagens**, como a do Writer: `docs/protocolo/`, com casos em JSON e um teste de
  conformidade. Serve ao futuro Writer Lite e a quem quiser fazer um app compatível.

### 6.5 Bases, histórico e versões
- **Base:** de tempos em tempos, um aparelho manda o estado inteiro cifrado ("base até o envelope N"). O servidor pode então
  apagar os envelopes cobertos por ela, depois de 30 dias. Quem chega novo baixa a base e o que veio depois dela.
- **Histórico:** no aparelho ficam as versões, que são o estado em momentos marcados: ao fechar a cena, a cada 10 minutos de
  escrita e antes de uma mistura grande. É como as `versoes_cena` de hoje (até 50 por cena). Com o registro assinado, a tela
  "Alterações" mostra quem mudou o quê e quando, como no Histórias do Persis.
- **Mistura grande:** dois aparelhos escreveram muito no mesmo trecho sem se ver. O Yjs mistura sem perder letra, mas o
  resultado pode sair estranho. Antes de aplicar, o aparelho guarda a versão de antes e avisa "Misturei as duas versões; ver
  as duas". É o ponto de confirmação do guia §2 (P4).

### 6.6 Presença (quem está onde, os cursores)
- Pelo `y-protocols/awareness` (MIT), cifrada como o resto, mas **nunca guardada**. Na ponte, ela fica numa linha que vale
  30 s; no servidor da rede, só na memória.

### 6.7 O armazém local
- **Navegador:** o IndexedDB `ekfrase-docs:<pessoa>`, um banco por pessoa, como o "um armazém = um dono" do Writer, com
  `navigator.storage.persist()`.
  - **Um líder por aparelho:** todas as abas e todos os apps de `ekfrase.com` ficam no mesmo endereço. Uma aba ganha a trava
    (`navigator.locks`) e cuida da rede por todas; as outras recebem as mudanças pelo `BroadcastChannel`. Não depende do
    `SharedWorker`, que nem todo navegador de celular tem. Assim, dez abas abertas não fazem dez consultas à ponte.
- **Computador e Writer OS:** o SQLCipher (o `banco.ts` da casca) ganha as tabelas de envelopes e bases. A página fala com
  ele pela ponte da casca, como o `ArmazemPonte` de hoje.
- **O app quase não muda.** A interface `Armazem` e o domínio `Escrita` do Writer continuam sendo a cara do app, agora por
  cima do `Documento`.

### 6.8 Apagar e trocar um documento: o ciclo de vida fica na base (desenho de 23/12/2026; a base feita na AP-1, 24/12, a ponte na AP-2 e as telas na AP-3, 25/12)
A especificação exata, com os casos, está em `docs/protocolo/ciclo/`. As etapas são a AP-1 a AP-7 (`COMECAR.md`). O que já
se repete nos apps está em `docs/revisao/repetido-nos-apps.md`.

**Em palavras simples.** Hoje cada app apaga do seu jeito. O Notas tem uma lixeira de 30 dias e marcas no caderno. O Writer
marca a história como apagada e nunca a tira da nuvem, por isso o passeio contava "Histórias verificadas: 3 de 7" com a
estante vazia. O Maker tira o mundo da nuvem na hora. E há um defeito que vale para todos: quando a nuvem recusa uma mudança
porque o documento foi apagado, o transporte a dá por enviada sem avisar ninguém (`packages/transporte/src/ponte.ts`, a
recusa `apagado`). O texto que alguém escreveu sem internet num documento que outro aparelho apagou some calado.

Daqui em diante, apagar um documento é da base (a sincronia, o transporte e a ponte), igual em todo app, e se comporta como
no OneDrive. Quem apaga deixa uma lápide assinada que diz até onde tinha visto o documento: o retrato. Cada aparelho que
recebe a lápide olha só o que ele mesmo escreveu. Se tudo já estava no retrato, ele apaga em silêncio. Se escreveu alguma
coisa que quem apagou não viu, ele pergunta. Quem decide é o retrato, nunca o relógio, porque o relógio de um aparelho pode
estar errado.

**O que já existe e o que aproveitamos.** A ideia não é nova. O Syncthing guarda uma lápide com vetor de versão por arquivo e,
quando um aparelho apaga e outro edita, deixa a edição ganhar sempre, sem perguntar. O CouchDB marca o documento apagado com
uma lápide (`_deleted`) e guarda o conflito. O Matrix tem a lápide de sala com o endereço da sala que a substitui
(`m.room.tombstone`), que é o nosso `trocado`. O Yjs não tem "apagar documento": quem o usa com servidor apaga a sala
inteira lá, e o caso "apagado sem internet contra editado sem internet" não tem resposta pronta. Nenhuma dessas peças serve
inteira, porque o nosso envelope é assinado e cifrado e a ponte não abre nada. Aproveitamos a regra (o retrato no lugar do
relógio, como o vetor de versão) e a escrevemos sobre os envelopes que já temos. A diferença de produto é nossa: em vez de a
edição ganhar sempre, quem editou responde.

**As decisões do Alcy (23/12/2026):**
1. **Lixeira de 48 horas.** Durante as 48 h o conteúdo fica na nuvem e todo aparelho esconde o documento. Restaurar desfaz a
   lápide. Um conflito nesse prazo responde "Manter" restaurando o mesmo documento; depois dele, a nuvem apaga, e "Manter"
   faz um documento novo (id novo). Trinta dias pesam demais numa nuvem gratuita; um prazo maior só se um dia houver
   assinatura.
2. **O coautor pode guardar uma cópia** na conta dele, para ninguém sequestrar o trabalho do outro. Numa história
   compartilhada, a exclusão feita pelo dono **nunca é silenciosa** para os membros que escreveram nela, mesmo que estejam
   online e não tenham editado depois. Eles escolhem "Guardar uma cópia" ou "Deixar apagar", e o aparelho deles guarda o
   conteúdo até responderem. Antes de apagar, o dono vê "N pessoas escreveram nesta história e poderão guardar uma cópia".
   Quem escreveu é quem tem papel de escrever (coautor, administrador ou o editor de antes) e escreveu no espaço. O
   comentador fica de fora, porque comentou e sugeriu, mas não criou nada ali (P-AP2). **Em 25/12/2026 o Alcy completou:** quem já
   foi coautor guarda a cópia, qualquer que seja o papel de agora ("Se a pessoa chegou a ser coautor, não importa que no futuro mude
   de função, ela tem direito de manter uma cópia"). Feito na AP-5.
3. **Aparelho sumido:** depois de 1 ano sem aparecer, o aviso "O aparelho X não aparece desde tal dia. Esquecer?".
4. **O conflito aparece só no aparelho que editou.**
5. As 7 histórias que o Alcy apagou podem sair de vez quando a base nova existir. (Desde a AP-5: quando o Writer de um aparelho dele abre.)

**Três envelopes novos, na cadeia de cada aparelho.** Os tipos `5` fim, `6` volta e `7` ciente entram no envelope do §6.4,
com `seq` e `anterior` como os outros, e por isso andam por qualquer caminho (a nuvem, o pendrive, o fio entre dois
aparelhos) sem regra nova no transporte.
- **fim** (a lápide): o motivo (`apagado` ou `trocado`), o retrato e, no `trocado`, o documento que continua este (o
  sucessor). O retrato é a lista "aparelho → último número que eu tinha", os mesmos marcos de uma base (§6.5 e
  `envelopes/` §2). Ele vai em claro e assinado: o servidor já vê o aparelho e o número de todo envelope, então não aprende
  nada novo, e com ele consegue guardar o que quem apagou não viu (ver "A ponte" abaixo). O nome mostrado e a hora de quem
  apagou vão cifrados e servem só para a tela.
- **volta** (restaurar): cita o id de um fim. Um fim vale enquanto nenhuma volta o cita. Apagar de novo é um fim novo, com
  um retrato que já inclui a volta. A ordem sai das cadeias, sem relógio.
- **ciente:** "este aparelho já tratou este fim" (escondeu, respondeu ou guardou a cópia). Serve para a lápide poder sair.

**Documento ou espaço.** O app apaga o que para a pessoa é uma coisa só. No Notas é uma nota, ou seja, um documento. No
Writer é a história e no Maker é o mundo, e cada um deles é um espaço inteiro. O fim de um espaço vai num documento reservado
(`_espaco.<nome do espaço>`), com um retrato por documento, e só o dono do espaço o faz. Uma cena ou um capítulo apagados dentro da história
são fins de documento (um lote, uma lápide por documento, uma confirmação só na tela).

**O que cada aparelho faz quando recebe um fim** (a função pura `decidirFim`, com casos em `docs/protocolo/ciclo/casos.json`):
1. Compara o último número que **este aparelho** escreveu no documento, contando o que ainda não subiu, com o que o retrato
   diz dele. O que outros aparelhos escreveram não entra na conta, porque cada um decide por si (decisão 4).
2. Tudo dentro do retrato: esconde em silêncio, manda o ciente e, passadas as 48 h, apaga daqui.
3. Escreveu além do retrato e o motivo é `apagado`: aparece "Resolver conflitos" ("Você apagou X no aparelho Y em tal dia,
   mas voltou a editá-lo no aparelho W em tal dia. Manter ou apagar definitivamente?"). Manter dentro das 48 h manda uma
   volta. Depois delas, faz um documento novo com o que este aparelho tem. Apagar manda o ciente. As datas são as que cada
   aparelho anotou e só informam; a pergunta existe por causa do retrato.
4. Escreveu além do retrato e o motivo é `trocado`: não pergunta. O que só este aparelho tem vira uma cópia ao lado do
   sucessor (o que o Notas e o Writer já fazem hoje, cada um do seu jeito, na conversão para o rico).
5. Fim do espaço feito pelo dono, e a pessoa deste aparelho, sem ser a dona, tem papel de escrever e escreveu em algum
   documento do espaço (o comentador e o leitor, não):
   pergunta "Guardar uma cópia" ou "Deixar apagar" (decisão 2), mesmo sem nada além do retrato. A resposta vale para a
   pessoa, não para o aparelho: fica no índice dela (o documento `ciclo`, abaixo), e os outros aparelhos dela não perguntam
   de novo. Até responder, o aparelho guarda o conteúdo, mesmo depois das 48 h.
6. Mais de um fim valendo no mesmo documento: o retrato é a junção deles, o maior número de cada aparelho.

**A lixeira de 48 h.** A nuvem conta as 48 h pelo relógio dela, a partir de quando recebeu o fim. O relógio só decide quando
o conteúdo sai, nunca quem perde o quê. Num aparelho sem nuvem (só pendrive ou rede local), a conta é pelo relógio do próprio
aparelho. Quem apagou vê a lixeira e pode restaurar nas 48 h. Os outros membros só deixam de ver o documento.

**Trocar** (o motivo `trocado`) é o mesmo mecanismo para o documento que continua noutro: a nota antiga que vira rica, a nota
trancada (o documento novo só com o cifrado), a cena da X8 que vira `formato: 2` ao compartilhar e a cena que muda de
capítulo. Hoje cada um desses tem o seu vetor guardado, a sua cópia de resgate e a sua limpeza de 30 ou 90 dias, no Notas e
no Writer. Com o fim `trocado`, a base faz tudo uma vez só.

**O índice `ciclo` da pessoa.** Um documento só da pessoa (`indiceDaPessoa(g1, 'ciclo')`, como o `notas-caderno` e o
`maker-mundos`), com o que ela apagou e ainda está na lixeira, as perguntas abertas e as respostas dela. É dele que sai a
tela da lixeira de cada app e é ele que impede a mesma pergunta em dois aparelhos.

**A lápide sai** quando todos os aparelhos ativos de quem pode escrever no documento mandaram o ciente ou a volta. Ativo é o
aparelho que não foi revogado nem tirado. Leitores e comentadores que não escreveram no documento não precisam confirmar,
porque não têm o que perder. O aparelho que não aparece há 1 ano gera o aviso para a dona dele, em "Seus aparelhos";
esquecer é revogar, como o "Tirar este aparelho" de hoje, e a lápide deixa de esperar por ele. A marca `doc_apagados` da
ponte continua para sempre: o id de um documento apagado nunca volta a valer naquele espaço.

**A ponte** (AP-2):
- aceita os três tipos no `docs/enviar`;
- depois de um fim, recusa a mudança nova com `fim` e o id da lápide, nunca mais com um `apagado` calado;
- esconde o documento, ou o espaço, e o mostra de novo com a volta;
- passadas as 48 h, apaga o conteúdo, menos os **órfãos**: os envelopes de um aparelho com número além do retrato que ainda
  não mandou o ciente. É o caso do aparelho que escreveu, subiu e quebrou antes de saber do fim. Sem isso, essa escrita
  existiria só na nuvem e sairia junto;
- tira a lápide quando os cientes fecham;
- anota quando cada aparelho apareceu pela última vez (`visto_em`, uma gravação por dia), para o aviso de 1 ano;
- o `docs/apagar` de hoje continua para os apps antigos, mas vira uma lápide feita pelo servidor, com a fronteira dele naquela
  hora como retrato e as mesmas 48 h.

**O que o app faz, e o que deixa de fazer.** O app cria um `CicloDoEspaco` por espaço, chama `apagar`, `restaurar` e `trocar`
dele e passa poucos ganchos: onde criar o documento que recebe uma cópia, onde pôr o resgate ao lado do sucessor, onde pôr o
documento mantido e onde registrar a cópia do coautor. Para esconder e mostrar não há gancho: a lista do app pergunta
`acabou(doc)` e se redesenha com o `aoMudar`. Assim nada se perde se o app fechar no meio. As telas ("Resolver conflitos", a lixeira, o aviso do dono, o aviso do coautor, o aparelho sumido) são
comuns, do `packages/interface`. O app **não** guarda marca de apagado, **não** tem prazo próprio, **não** chama
`docs/apagar` e **não** guarda vetor para resgatar.

**O que a AP-1 fechou ao implementar (24/12/2026).** O detalhe está em `docs/protocolo/ciclo/`.
- O documento reservado leva o nome do espaço no id, porque é o id que a assinatura cobre. Sem isso, o fim de uma história
  valeria noutra da mesma pessoa.
- Com o fim valendo, ainda entra o que está dentro do retrato: é texto de antes do fim que só chegou depois, e restaurar
  precisa dele. A ponte faz o mesmo durante as 48 h.
- O retrato leva, com o número de cada aparelho, um pedaço do id daquele envelope. Se quem apaga disser que viu deste
  aparelho o que não viu, a prova não bate, a palavra não conta e o aparelho pergunta. Só o número não bastava, porque ele é
  público.
- Um fim nunca faz um texto sumir calado quando quem o assinou já não poderia apagar hoje (saiu do espaço, por exemplo), nem
  quando a nuvem diz que o prazo passou e outro aparelho já tinha restaurado. Nos dois casos, quem escreve é perguntado.
- O fim de um espaço só mexe no que é daquele espaço. O armazém do aparelho é um só para todos, e cada documento é conferido
  com as chaves do espaço antes de ser copiado ou limpo.
- Com dois fins no mesmo documento, a pergunta é uma só.
- A resposta dada noutro aparelho não vale onde há texto que a pessoa não viu ao responder.
- A recusa `apagado` da ponte de hoje, que não vem com um fim assinado, nunca esconde nem limpa: só abre a pergunta.
- A cópia vem sempre antes da confirmação. Uma queda no meio deixa uma cópia a mais, nunca texto a menos.
- Ao limpar, fica de cada aparelho uma linha sem conteúdo, o toco, para nada ser pedido de novo e a cadeia seguir do número
  certo.

**O que a AP-2 fechou ao implementar (25/12/2026).**
- A lápide pode sair na mesma hora em que as 48 h vencem, quando todos já tinham dado o ciente (o caso de quem tem um aparelho só).
  Por isso o aviso de que o prazo passou não depende dela: fica no contador do espaço, e o aparelho que esteve fora aprende
  quando manda o fim de novo.
- O `docs/apagar` de um documento virou um fim do servidor, com as 48 h. O de um espaço inteiro continua na hora, só para os apps antigos: desde a AP-6 nenhum app apaga um espaço assim (o Writer ainda o chama ao desfazer uma passagem que caiu no meio).
- Dá para apagar com a cota cheia.
- Se a recusa `fim` cita um fim que este aparelho não tem, ele lê as mudanças de novo desde o começo. Continuando sem o fim, a
  mudança conta como não enviada, e a pessoa vê o aviso.

**O que a AP-3 fechou ao fazer as telas (25/12/2026).** Estão no `packages/interface/src/Ciclo.tsx`.
- O texto do conflito é o do Alcy quando a edição foi depois de apagar. Se foi antes (o aparelho estava sem internet), "voltou a
  editá-lo" seria falso, e a tela diz "sem ver o que tinha escrito". Há textos próprios para quando foi outra pessoa que apagou,
  quando outro aparelho já tinha restaurado e quando quem apagou já saiu.
- "Apagar de vez" tira da lixeira da pessoa em todos os aparelhos e não dá mais para restaurar. O conteúdo continua saindo só
  com as 48 h, para o aparelho que editou sem internet ainda poder ser perguntado, e a tela diz isso.
- O número do aviso do dono conta as pessoas com papel de escrever que escreveram, as mesmas que poderão guardar a cópia.
- Num aparelho que entrou depois e só recebeu a base, a pessoa que escreveu não era reconhecida e perderia a pergunta da cópia.
  Consertado na base.

**O que a AP-4 fechou ao passar o Notas (25/12/2026).** Está no `packages/notas/CLAUDE.md`; vale de exemplo para os outros apps.
- O app não guarda marca nenhuma. A entrada da nota no índice do app fica até o fim ser definitivo, porque é ela que devolve a
  pasta e a cor a quem restaura, e sai depois, com o título.
- Trocar tem três passos, nesta ordem: o documento novo e a entrada dele gravados, o fim `trocado`, e a conferência do que chegou de
  outro aparelho entre a leitura e o fim. O que chegou nesse meio está no retrato, e quem escreveu não o guardaria.
- Dois aparelhos que trocam o mesmo documento sem se ver deixam dois sucessores, e a base não escolhe entre eles. Quem junta é o app,
  porque só ele sabe comparar o conteúdo. O Writer vai precisar do mesmo na conversão das cenas (AP-5).
- O texto em claro da nota que foi trancada saía da nuvem na hora e agora sai com as 48 h, como todo documento trocado. É o preço de o
  aparelho que escreveu sem internet poder guardar o que é dele. Ela não aparece na lixeira nem em lista nenhuma.

**O que a AP-5 fechou ao passar o Writer (25/12/2026).** Está no `packages/writer-nucleo/CLAUDE.md`.
- **O aparelho de quem tem mais poder não obedece sozinho.** O app arruma a história por conta própria (leva o texto que ficou no documento
  antigo, junta a cena repetida, encerra a história marcada). Se um campo que um coautor pode gravar dispara isso no aparelho da dona, o
  coautor faz por ela o que não pode. O app confere antes quem gravou o campo (`Documento.aparelhoDaChave`). Vale para todo app.
- Mover uma cena para onde menos gente lê apaga e tira de vez, sem trocar: numa troca, o texto antigo ficaria 48 h com quem perdeu o acesso.
- Compartilhar encerra os documentos de antes com o nome vazio, porque os membros novos leem o fim, e o título é de antes de compartilhar.
- Quem entra numa história depois de uma exclusão pode ler, no fim, o título do capítulo ou da cena apagada, até a lápide sair. Só o título,
  e só do que a pessoa veria se não tivesse sido apagado.

**O que a AP-6 fechou ao passar o Maker (25/12/2026).** Está no `apps/maker/CLAUDE.md`.
- Na lista `v: 1`, sem escopos, o documento é o espaço todo. Quem edita o mundo podia encerrar o documento dele, e isso equivalia a apagar o mundo da
  dona. Agora só ela o encerra e o restaura, no aparelho e na ponte.
- Um app sem passeio não fica sabendo do fim de um espaço que não está aberto. O Maker passou a visitar os mundos um de cada vez.
- O id de um documento que vem de um link pode ser o de outro documento da pessoa, em qualquer aparelho dela. O app confere antes de abrir.
- A cópia de quem editou nasce sem a lista de membros e com as chaves dessa pessoa. Quem só lê não é perguntado.

**O que a AP-7a subiu para a base (25/12/2026).** Está em `docs/revisao/repetido-nos-apps.md`, itens 3 a 6.
- Um app novo com documentos usa o `ligarNucleoNoNavegador` (`packages/interface`), a opção `bases` do `Sincronizador` e, se compartilha, o
  `PorteiroComLista` (`packages/sincronia`). Nenhum deles se copia para dentro do app.
- Quando a base resgata o que um aparelho atrasado escreveu, o app não pode levar o mesmo texto por outro caminho. O Writer fazia os dois, e às vezes
  o texto velho ficava na cena no lugar do novo.

**O que a AP-7b subiu para a base (25/12/2026).** Está em `docs/revisao/repetido-nos-apps.md`, item 7.
- Um app com um espaço para cada coisa (um mundo, uma história) usa o `Visitas` do `packages/transporte` para os que não estão na tela. O app só escreve a visita
  (o que ligar) e o passeio (quais e em que ordem). Quem espera ficar em dia com a nuvem usa o `ficarEmDia`.

**Fora da regra.** Os itens dentro de um documento (o personagem e a ideia do Writer, a pasta do Notas) não são documentos:
apagar um deles é uma edição do Yjs como outra qualquer, e o app cuida. A regra vale para documentos e espaços.

**As respostas do Alcy às perguntas desta parte (23/12/2026, DEC-P098):**
- **P-AP1. Sim:** o Notas passa da lixeira de 30 dias para a de 48 h da base. As notas que já estão na lixeira ficam até
  completar os 30 dias, que foi o prazo que a pessoa viu ao apagar; as que forem apagadas depois seguem as 48 h.
- **P-AP2. Não:** o comentador não guarda cópia quando o dono apaga a história. "Comentador não é dono de história, ele
  comentou, deu sugestões, mas não criou nada ali." A cópia é de quem tem papel de escrever (coautor, administrador ou o
  editor de antes) e escreveu no espaço.
- **P-AP3. Como recomendado:** a cena ou o capítulo que o dono, um administrador ou um coautor apaga numa história
  compartilhada não gera pergunta para quem escreveu ali e não editou depois. A exclusão aparece nas "Alterações" da
  história e fica 48 h na lixeira da história, que o autor e os administradores podem restaurar. A pergunta fica para o
  conflito (quem editou depois) e para a história inteira (decisão 2).
- **P-AP4. Sim:** esquecer um aparelho sumido é revogá-lo.
- **P-AP5. Sim:** o retrato é a lista "aparelho → último número", em vez do vetor de estado do Yjs em bytes. Dá no mesmo
  para a decisão e deixa a ponte guardar os órfãos sem abrir nada.
- **P-AP6. Sim:** as etapas AP vêm depois da B7 (B7-2 a B7-4). A B7 já está no meio e mexe no mesmo núcleo do Writer, e a
  perda calada é rara enquanto a lixeira do Notas ainda é de 30 dias.

---

## 7. O transporte (guia §4)

### 7.1 A interface
```
Transporte { id, capacidade() → { disponivel, porque }, abrir(espaco), enviar(envelopes), aoReceber(f),
             presenca(envelope), fechar() }
```
A sincronia troca "o que eu tenho" (o vetor de estado de cada documento) e manda só o que falta. Tudo o que chega passa pela
mesma conferência (§6.3), venha de onde vier.

### 7.2 Os adaptadores

| Adaptador | Onde funciona | Como | Liga quando |
|---|---|---|---|
| `aparelho` | todos | `BroadcastChannel` + IndexedDB (web); IPC (Motor) | sempre |
| `ponte` | web, Motor, Writer OS | HTTPS, consultas curtas à ponte PHP (`docs/*`, §7.4) | há internet e conta |
| `servidor` | Motor, Writer OS; o navegador aberto pelo endereço do servidor | WebSocket ao Servidor Ekfrase (rede local ou próprio), canal cifrado com as chaves dos aparelhos. **Como ficou na X13-5:** é a `TransportePonte` com o fio por baixo; sem o fio, os mesmos pedidos seguem por HTTP | há um servidor pareado e alcançável |
| `webrtc` | web, Motor | canal de dados direto; a apresentação (sinalização) passa por qualquer outro caminho: a ponte, o servidor ou um QR | os dois lados têm um caminho para se apresentar |
| `pacote` | todos | o `.ekfr` tipo `pacote` (pendrive, cartão, e-mail, o que for) | sempre (pela tela Arquivos) |
| `reticulum` | Motor, Writer OS | o `rnsd` (Reticulum, Python) como programa à parte; mensagens LXMF | o plugin está instalado e há interface (Wi-Fi, serial, LoRa) |

### 7.3 Detectar e escolher
- Cada adaptador diz se existe naquela hora (`capacidade()`) e o porquê: "sem internet", "nenhum servidor pareado", "este
  navegador não tem WebRTC". A tela "Rede e aparelhos" mostra a lista. **O que não existe não aparece nas telas dos apps.**
- **Ordem de preferência:** aparelho → servidor da rede → servidor próprio → nuvem → WebRTC → pendrive (quando a pessoa
  pede) → Reticulum. Usar vários ao mesmo tempo é normal: o CRDT ignora o que chega repetido.
- **O indicador do Writer vira o de todos os apps:** salvo no aparelho · em dia com a rede local · em dia com a nuvem ·
  esperando o pendrive.

### 7.4 A ponte PHP (o que dá na Hostinger): as rotas novas
- `GET docs/mudancas?espaco=&desde=`: os envelopes depois do cursor, por espaço. A página fecha em 500 envelopes ou 4 MB.
- `POST docs/enviar`: até 200 envelopes. Confere a assinatura com o `sodium` do PHP (confirmar
  `extension_loaded('sodium')` na Hostinger) e a lista de membros. Responde `aceito` ou `recusado` para cada um.
- `GET/POST docs/base`: em pedaços de até 1 MB, por causa do `max_allowed_packet` (ver `docs/writer/STATUS.md`).
- `GET/POST docs/presenca`: cada linha vale 30 s.
- `POST docs/membros`: as entradas assinadas da lista de membros.
- `GET/POST chaves/*`: as chaves públicas dos aparelhos, o cofre de chaves e a caixa de entrada de chaves dos convites.
  **Como ficou na X2** (ponte 0.10.0): `conta/parametros` (antes do login), `chaves/eu`, `chaves/migrar`, `chaves/cofre`,
  `chaves/pessoa`, `chaves/kit`, `chaves/aparelhos` (+ `/revogar`), `chaves/caixa` (+ `/apagar`), `chaves/pedidos`
  (+ `/<id>/recusar`) e `chaves/guarda`; e `conta/entrar`, `criar`, `senha`, `redefinir`, `perfil` e `excluir` sem a senha
  (a chave de entrar e o pacote das chaves). As tabelas `id_*` e a `id_pedidos` (os pedidos do "confirme no outro aparelho").
  **Na X4c-3** (ponte 0.15.0, 02/12/2026; R2e M4): o certificado de um aparelho NOVO (no pacote das chaves de `conta/entrar`,
  `criar`, `chaves/migrar` e em `POST chaves/aparelhos`) tem de ser a versão 2, com a prova de posse
  (`docs/protocolo/identidade/README.md` §4); sem ela, `versao`. A versão 1 só vale para o aparelho que já estava registrado
  naquela conta, e nunca no lugar de um certificado que já tem a posse; a 2 troca o guardado. **Um aparelho, uma conta:** o
  endereço do aparelho é único no servidor inteiro; o de outra conta dá `aparelho_alheio` 409.
- `blobs/*`: os arquivos grandes, cifrados e em pedaços (anexos, imagens, os livros da pessoa só entre os aparelhos da
  pessoa, DEC-P067).
- **Tabelas novas** (no `esquema.sql`, que só acrescenta; a ponte aplica sozinha): `doc_espacos`, `doc_membros`,
  `doc_envelopes` (espaço, seq do servidor, aparelho, bytes), `doc_bases`, `doc_presenca`, `id_pessoas`, `id_aparelhos`,
  `id_cofres`, `id_caixa_chaves` e `blob_pedacos`.
- A regra 6 vale: cada rota com teste em `tests/ponte.test.ts`. O mesmo contrato serve ao Servidor Ekfrase.
- **Como ficou na X4** (ponte 0.12.0, 27/11/2026; especificação em `docs/protocolo/transporte/README.md` §5): `docs/espacos`,
  `docs/enviar`, `docs/mudancas` (com as bases novas no trecho), `docs/fronteira` (a troca "o que eu tenho": o maior `seq` e
  quantos de cada aparelho, com os números quando há buraco), `docs/base` (em pedaços de até 1 MiB ou do `max_allowed_packet`)
  e `docs/presenca`; as tabelas `doc_espacos`, `doc_membros`, `doc_envelopes`, `doc_bases`, `doc_base_pedacos` e `doc_presenca`.
  O espaço nasce no primeiro envio e só a dona é membro (os aparelhos da pessoa se encontram); `docs/membros` vem com o
  compartilhar (X6/X9) e `blobs/*`, quando um app precisar. **A base sozinha:** o aparelho faz uma quando uma mudança passa
  do pedaço do servidor (a base a cobre). A poda (o servidor apagar o que uma base cobre) fica para o Servidor Ekfrase (X13).
- **O que a ponte vê** (metadados): quem é membro de qual espaço, os tamanhos e as horas. Está no §13.

### 7.5 Ao vivo: as opções (o item 2 do C5)

| Opção | Atraso | Custo | Limite | Recomendação |
|---|---|---|---|---|
| Ponte PHP por consultas curtas | ~1 a 3 s quando há mais alguém no documento; 15 a 30 s sozinho | já pago | a Hostinger compartilhada não mantém WebSocket; as consultas são rápidas e a resposta vazia sai cedo; com centenas de pessoas ao mesmo tempo, mede-se | **agora** |
| Servidor Ekfrase (WebSocket) num VPS | na hora | um VPS pequeno, na faixa de R$ 25 a 60 por mês (preço a conferir na hora) | mais uma máquina para cuidar (atualizações de segurança) | quando a colaboração pela internet crescer (P6) |
| Servidor Ekfrase na rede local ou num servidor próprio | na hora | zero | só quem está naquela rede | **com o Motor** (X13) |
| WebRTC direto | na hora | zero; mas pela internet precisa de um servidor STUN (os públicos são de big techs) e às vezes de TURN (pago) | falha em algumas redes (NAT difícil) | na rede local, sim; pela internet, como opção (P7) |
| Serviços prontos (Cloudflare Durable Objects, Liveblocks…) | na hora | grátis no começo | big tech; o guia proíbe depender disso | não |

**Medido na X13-5** (26/12/2026, no notebook do Alcy, o Writer em dois navegadores e 12 palavras de cada lado, contra o Servidor
Ekfrase na mesma máquina): pelas consultas curtas, a palavra leva 1,7 s no caso do meio, com o melhor em 0,5 s e o pior em 9,5 s; ao vivo,
0,30 s no caso do meio, entre 0,28 e 0,32 s. Repetir: `node packages/interface/conferir/atraso-ao-vivo.ts`. No ekfrase.com seguem as consultas curtas.

### 7.6 O pendrive (o "El Paquete" do guia)
- **O pacote de sincronia** é um `.ekfr` tipo `pacote`, assinado pelo aparelho, com:
  - `envelopes/<espaço>/<doc>/<aparelho>-<seq>.env` (**na X4** o documento entrou no caminho: o `seq` é de cada documento);
  - `vetores.json` (o que este aparelho sabe);
  - `membros/`;
  - se pedido, `pacotes/` (apps e plugins assinados) e `conhecimento/` (ZIM).
- **Só o que falta:** o aparelho lembra o que já mandou a cada outro aparelho ou pendrive e põe só a diferença. Sem saber,
  põe tudo (o CRDT ignora o repetido).
- **Onde se usa:**
  - "Levar para o pendrive" e "Trazer do pendrive" na tela Arquivos de todo app e na "Rede e aparelhos";
  - no Writer OS, ao pôr um pendrive (a pergunta do espelho já existe), a sincronia é oferecida também.

#### 7.6.1 Um aparelho que nunca vê a internet (M1, desenho de 30/12/2026; respondido no mesmo dia, DEC-P104)
O caso é o notebook com o Writer OS (ASUS S400CA) que fica sem internet, com os textos indo e voltando num SSD. O pacote do §7.6 já
leva os envelopes nos dois sentidos (`levar` e `trazer` do `Sincronizador`), mas nenhuma tela o usa. E hoje um aparelho só entra na conta
falando com o servidor.

**Feito sem tela na M1-1 e na M1-2 (30/12/2026):** `packages/identidade/src/por-midia.ts`, as duas rotas, o pacote na versão 2 (`docs/protocolo/transporte/README.md` §3) e
`packages/interface/src/por-midia.ts`. **As telas e a troca sozinha saíram na M1-3 (30/12/2026)**, no fim desta seção.

**O que faltava, conferido no código em 30/12/2026:**
- **O certificado do aparelho** leva a assinatura da pessoa e a do próprio aparelho, sobre um corpo que diz quem é a pessoa
  (identidade §4). O notebook ainda não sabe de quem é a conta quando faz o pedido.
- **O servidor só registra um aparelho** pela sessão dele mesmo (`chaves/aparelhos`). Sem registro, os envelopes dele são recusados
  como `desconhecido`, também quando outro aparelho os leva.
- **O Writer só abre uma conta no formato novo** depois de o servidor dizer que ela já passou (`docs/espacos`, `escrita/migracao`).
- **O pacote só leva os espaços abertos** e não leva revogações, gerações novas da chave de caixa nem os fins que a nuvem já deu por definitivos.

**Entrar na conta, em uma ida e uma volta:**
1. **O pedido.** O notebook cria o par dele, sorteia um código de 10 letras e mostra o código na tela. Na mídia vai o arquivo do pedido, com as
   chaves públicas, o nome do aparelho e uma prova feita com o código (Argon2id e HMAC). O código não vai no arquivo.
2. **A aprovação.** Num aparelho da conta com internet, "Trazer de uma mídia" reconhece o pedido. A pessoa digita o código do notebook e a senha
   da conta. A senha abre o cofre por instantes, como ao entrar num aparelho novo, e a chave da pessoa assina o certificado.
3. **A resposta.** Vão para a mídia o certificado, as gerações da chave de caixa e os dados da conta, numa caixa que só o notebook
   abre (HPKE, identidade §5), com outra prova feita com o mesmo código. Vai junto o primeiro pacote com os textos.
4. **A volta.** O notebook confere a prova, abre a caixa, completa o certificado com a assinatura dele e recebe os textos. O que foi escrito
   nele sem conta entra na conta, como já acontece ao entrar pela internet (`levarParaAConta`).

**O que a mídia mostra a quem a achar:** o nome dos aparelhos, os endereços, quantos documentos há, os tamanhos e as datas. Nenhum texto, nenhum
título, nem a senha, nem as 12 palavras, nem a chave da pessoa.

**Por que 10 letras, e não os 6 algarismos do "confirme no outro aparelho".** Lá o servidor limita as tentativas. Quem tem a mídia na mão pode testar
códigos sem limite no próprio computador, e um milhão de combinações acaba depressa. O código serve aos dois lados: impede que alguém troque o
pedido por outro e impede que uma resposta falsa ponha o notebook na conta de outra pessoa.

**No servidor (ponte 0.27.0 e Servidor Ekfrase 0.7.0), duas rotas:**
- `POST chaves/aparelhos/esperar {ficha, certificado}`: quem aprovou registra o aparelho novo, com a ficha assinada por ele e o certificado assinado
  pela pessoa. Ele aparece na hora no `esperando` do `GET chaves/aparelhos`, conta no limite de 30 e já pode ser tirado, o que faz nascer a geração
  seguinte da chave de caixa, como com qualquer outro.
- `POST chaves/aparelhos/trazer {certificado}`: quando a mídia volta, quem a trouxe entrega o certificado inteiro. Só então os envelopes do aparelho são
  aceitos. Serve também ao que entrou pelo kit, que nunca esperou. Repetir a cada volta marca que o aparelho foi visto.

Quem espera fica na tabela `id_entradas`, fora da `id_aparelhos`. A ficha não diz de qual conta o aparelho é, e lá o endereço é único no banco inteiro: quem
achasse a mídia poderia registrar o aparelho na própria conta e deixar o dono de fora.

**O que cada pacote passa a levar, além dos envelopes:** os certificados e as revogações dos aparelhos da pessoa, as gerações novas da chave de caixa
fechadas para cada aparelho que continua na conta, e os fins definitivos. Sem isso, tirar outro aparelho deixaria o notebook sem abrir o que vem depois.

**Se algo der errado:**
- A mídia se perdeu no caminho: nada some. Cada aparelho guarda o que é dele, e a diferença é calculada pelo que o outro provou que tem, não pelo que
  já foi mandado.
- Os dois escreveram na mesma cena: os textos se juntam, como já acontece pela internet.
- O notebook foi tirado da conta: ele só descobre quando receber uma mídia nova. Os textos que já tem continuam nele, como cópia sem conta, e nada
  mais entra na conta por ele. Quem o roubar só passa pela senha da pasta do Writer.

**O que não funciona sem internet:** compartilhar, criar e aceitar convite, trocar a senha e aprovar o pedido (o cofre está no servidor). O notebook também
não serve para o "confirme no outro aparelho" enquanto não falar com o servidor uma vez.

**As respostas do Alcy (30/12/2026, DEC-P104):**
- **Como entrar:** os dois jeitos. O pedido com o código, ou as 12 palavras do kit digitadas no notebook, que entra na hora.
- **O que vai para o notebook:** tudo o que é da conta naquele app, também o que foi compartilhado com ela.
- **Depois da primeira vez:** sozinho. A pessoa escolhe a mídia uma vez e, toda vez que ela é ligada no Desktop ou no Writer OS, os textos são
  trazidos e levados, e a tela avisa quando já pode tirar. Os botões "Levar" e "Trazer" continuam. No site é sempre pelo botão, porque o
  navegador não alcança a mídia.

**A tela e a troca sozinha (M1-3, 30/12/2026):**
- **Onde fica:** "Sincronizar por uma mídia", no menu da conta de todo app e em Rede e aparelhos. Quem ainda não entrou acha "Entrar sem internet, por uma mídia" embaixo do
  formulário de entrar.
- **Na mídia:** `Ekfrase/sincronia/`, com um arquivo fixo por app e por aparelho (`ekfrase-<app>-<8 letras do endereço>.ekfr`), trocado inteiro a cada vez. Escolher a mídia é criar essa pasta, e
  por isso a escolha vale em qualquer computador. O pedido e a resposta ficam na mesma pasta e saem quando não servem mais.
- **Quem mexe nos arquivos** é o processo principal do Desktop e da casca (`TextosNaMidia`). A página recebe só o nome da mídia, um id e a lista dos arquivos, e nunca um caminho. As chaves
  continuam só na página.
- **Cada app troca o que é dele.** No Desktop cada app é um aparelho da conta, com as chaves dele. Pedida dentro de um app, a troca vale só para ele. Pedida na tela do Desktop, vale para todos (a M1d, abaixo).
- **Quando troca:** ao ligar a mídia, ao abrir o app, ao mudar alguma coisa (na conferência de 60 em 60 segundos) e ao fechar o Writer (espera até 4 segundos). Nada mudou, nada se grava.
- **O Writer que entrou por uma mídia** abre no formato de antes até a estante chegar, porque quem diz qual passagem ao núcleo vale é ela. O que se escreve nesse tempo, ou o que já
  estava aqui sem conta, entra na conta sem internet só se nunca esteve num servidor. Se já esteve, os ids podem existir lá com outra versão, e aí espera a internet.
- **Quem entrou pelas 12 palavras sem nenhum arquivo por perto** fica com uma conta provisória (o nome é o começo do endereço) até trazer o primeiro.

**Sincronizar pelo Desktop leva tudo (M1d, 31/12/2026).** A regra do Alcy: "Se eu pedir pelo Desktop, deveria sincronizar TUDO. Se eu pedir por um app específico, sincroniza só arquivos daquele
app." Vale para "Levar tudo", "Trazer", a troca sozinha e a que vem depois de aprovar um aparelho.
- **Como.** As chaves de cada app estão na página dele, e só ela abre os documentos. Então o Desktop abre cada app fechado numa janela que ninguém vê, pede a troca, espera a resposta e a fecha, um app por
  vez. O app que já está aberto troca na própria janela. A fila é o `TrocaDeTodos` (`sistema/motor/src/troca-de-todos.ts`).
- **Só o castelo pede.** Um app só conta o que ele mesmo trocou, e em números. O nome dele sai da janela, nunca do que a página diz. O processo principal continua sem ver texto nem chave.
- **O Writer trancado (escolha do Alcy).** A tela do Desktop pede a senha da pasta ali mesmo. O Writer sincroniza sem abrir janela e tranca no fim. A senha vale para aquela vez e não fica guardada. O botão
  "Abrir o Writer" fica ao lado.
- **O app em que ninguém entrou (escolha do Alcy).** Não segura o "Já pode tirar". A frase diz qual não foi, e há um botão para abri-lo. O app com outra conta também aparece marcado.
- **"Já pode tirar" só aparece quando todos terminaram.** Faltando um, a tela diz qual e por quê. Tirada no meio, a mídia continua na tela com o que faltou, e ligá-la de novo termina.
- **As notas dentro do Writer.** O Writer leva também as notas que estão nele, porque é o que o Writer OS lê. O Notas leva as dele num arquivo à parte, e quem recebe junta os dois.
- **A troca sozinha não abre app à toa.** O Desktop guarda, por mídia e por app fechado, como estavam os arquivos quando ele ficou em dia (`motor/troca-por-midia.json`). Um app fechado não muda, então só se
  abre se os arquivos dele mudaram.
- **A internet ruim não segura a troca.** Um servidor que aceita a ligação e nunca responde prendia cada pergunta por 45 segundos. Na troca por uma mídia, a página desiste em 6 segundos, não pergunta mais por
  um minuto e segue com a conta e os aparelhos que já conhece, como sem internet.
- **O que não faz.** No site e no Writer OS nada mudou: não há outros apps para abrir. Sem a janela do castelo aberta, nenhum app fechado troca.
### 7.7 Banda estreita (rádio, LoRa)
- Envelopes pequenos (binários e comprimidos). Arquivos grandes não vão, só a referência deles. A presença fica desligada e
  as bases nunca vão (só as mudanças). Cada adaptador tem um limite configurável. O teste simula 1,2 kbit/s com 5 s de atraso
  (§15).

### 7.8 Reticulum e LXMF
- Não há uma implementação madura em JavaScript; a de referência é em Python (`rnsd`). No Motor e no Writer OS ela roda como
  **programa à parte** (o Motor conversa com ela por uma porta local) e entra como plugin opcional. As identidades já são do
  mesmo tipo (§5.1).
- A licença do Reticulum tem cláusulas além da MIT: conferir antes da etapa. Por isso ele fica fora do nosso código, como
  programa à parte.
- É o último da fila (X18), e o teste com rádio LoRa pede hardware (P11).

---

## 8. O Motor, os plugins e a conversa entre os apps

### 8.1 O protocolo do Motor (o `07` §1.6, detalhado)
- **A mensagem:** `{ v: 1, id, de: "app:notas", para: "app:writer" | "nucleo:documentos", tipo: "pedido" | "resposta" | "evento",
  acao: "writer.ideias.criar", dados }`.
- **Três implementações:**
  - o **Motor web**: a biblioteca em cada página, mais o líder do aparelho (§6.7);
  - o **Motor desktop** (§11);
  - o **servidor**, só na parte de rede.
- **Os serviços da versão 0** (os do `07`): `conta`, `documentos` (a sincronia), `arquivos` (os blobs), `pedidos`, `eventos`,
  `plugins`, `atualizacao`, `idiomas` e `tema`. Entram mais dois: `rede` (as capacidades e o Assistente) e `conhecimento`
  (o ZIM).
- **Um dono por tipo de dado** (`07` §1.4): o Writer é o dono de `historia`, `cena` e `ideias`; o Notas, de `nota`. Os outros
  apps pedem ao dono. Exemplos:
  - o Notas pede `writer.ideias.criar` ("virar ideia");
  - o castelo pede `notas.abrir` (sentar nos bancos);
  - o Maker oferece `maker.lugares.escolher`, para o Writer ligar uma cena a um lugar do mapa;
  - o Estudos pede `biblioteca.livro.abrir`.
- **`apiVersion`:** cada app e cada plugin declara a sua. O Motor atende a versão atual e a anterior (um ano de convivência).

### 8.2 Os apps também têm manifesto
- **O `ekfrase.app.json` traz:**
  - id, nome, versão e `apiVersion`;
  - os tipos de dado de que o app é dono;
  - os serviços que ele oferece e os que pede;
  - os tipos `.ekfr` (sai a linha escrita à mão no `REGISTRO`);
  - o lugar no castelo (ala, sala, balcão);
  - os encaixes de plugin.
- O castelo e o Motor montam tudo a partir dos manifestos. O castelo offline mostra os apps instalados.

### 8.3 Três tipos de plugin

| Tipo | O que é | Exemplos | Onde roda |
|---|---|---|---|
| **De dados** (sem código) | JSON conferido por esquema; é o mais seguro e deve ser a maioria | temas, falas e rotinas de NPC, regras do Assistente e da ajuda, modelos de estrutura de história, estilos e pincéis do Maker, listas de vocabulário, traduções | no próprio app |
| **De lógica** (código sem tela) | código que transforma dados | geradores do Maker, exportadores do Writer, conversores de arquivo | na caixa, num Worker |
| **De tela** (código com tela) | um painel a mais num app | um painel de estatísticas, um mapa da trama | na caixa, numa moldura dentro da tela |

### 8.4 A caixa (onde roda o código de plugin)
- **O que é:** uma página própria (`/motor/caixa.html`; no Motor, `app://caixa/`) aberta num `iframe sandbox="allow-scripts"`,
  sem `allow-same-origin`. O plugin roda numa origem vazia e **não enxerga nada do `ekfrase.com`**: nem o IndexedDB, nem os
  cookies, nem as chaves.
- **Sem rede:** a CSP vem no cabeçalho (`connect-src 'none'`, sem script de fora).
- **Conversa:** só por `postMessage` com o anfitrião, que confere cada pedido contra as permissões.
- **Por que não no endereço do site:** todos os apps moram em `ekfrase.com`, e um código de terceiro ali leria os textos de
  todos eles.
- **Limites:** tempo e memória (o anfitrião fecha a caixa que travou) e um plugin por caixa.
- Os apps da Ekfrase rodam no endereço normal, porque são parte do site.

### 8.5 Permissões
- **Pedidas no manifesto** (ex.: `documentos.ler:mundo`, `writer.ideias.criar`, `rede:<domínio>`), mostradas ao instalar ("Este
  plugin poderá: …") e com confirmação. Dá para tirar depois, na tela "Plugins".
- **Dados sensíveis** (no futuro, o diário da Agenda e o desempenho no Estudos) pedem confirmação à parte a cada uso novo.
- **`rede` vem desligada.** O plugin que pede internet mostra os endereços em vermelho; no Writer OS, nunca recebe.
- **Cada plugin tem o seu cantinho de dados**, e o dono dele é o próprio plugin.

### 8.6 Assinatura e catálogo
- **O pacote:** um plugin é um `.ekfr` tipo `plugin` (o manifesto e os arquivos), com o sha256 no **catálogo assinado** (o
  lacre minisign de sempre).
- **Plugin de outra pessoa:** assinado com a chave da identidade dela. Aparece "de <autor>, não conferido pela Ekfrase" (P8).
- **O Maker:** o `PluginRef {version, source}` que já está no documento passa a apontar para o catálogo (`id@versão`). A
  "chave de compatibilidade" do `DocStore` vira o aperto de mão entre os aparelhos: "este mundo pede o plugin X 1.2;
  instalar?".

### 8.7 A origem de cada coisa (guia §2)
- **O selo de origem**, pequeno e discreto, diz de onde veio cada coisa:
  - "Ana, no notebook, 14:02, pela rede local";
  - "do pendrive";
  - "do arquivo wikipedia_pt.zim, artigo Y";
  - "regra 12 do Assistente".
- **As ações críticas pedem confirmação clara:** apagar um espaço, tirar alguém, instalar plugin, dar permissão sensível,
  aplicar uma mistura grande.

---

## 9. O Assistente de Rede (pedido do Alcy, 26/11)

### 9.1 O que é
- Uma tela passo a passo, em linguagem simples, nos apps de computador (o Motor e o Writer OS). Ele pergunta o que a pessoa
  tem ("Vocês estão no mesmo Wi-Fi?", "Há um cabo de rede?"), testa sozinho, diz o que está fazendo e por quê e, ao fim, liga
  o que der. Ninguém digita endereço, porta ou máscara.
- É feito com o `packages/regras`, o nível 2 do guia: uma árvore de decisão com o "Por que isso?" e o registro do que ele fez.
  Sem IA.

### 9.2 Os caminhos

| Situação | O que ele faz | Precisa de |
|---|---|---|
| 1. **Mesmo Wi-Fi** (o comum) | o Motor de cada computador se anuncia na rede (mDNS `_ekfrase._tcp`, com um aviso por UDP quando o roteador bloqueia o mDNS); os outros aparecem na lista; parear (§9.3) | que o Wi-Fi não seja "de convidados" com os aparelhos isolados (ele detecta e explica) |
| 2. **Um computador como servidor da rede** | "Este computador será o servidor": liga o Servidor Ekfrase dentro do Motor; os outros (e os celulares) entram por ele, que guarda as cópias cifradas e repassa, como a nuvem | no Windows, a pergunta do firewall (ele diz onde clicar); se a rede estiver como "Pública", ele mostra como passar a "Privada"; o computador ligado enquanto usam |
| 3. **Dois computadores por cabo** | ligados direto pelo cabo de rede, os dois tomam um endereço sozinhos (169.254…); ele confere e segue como no 1 | um cabo de rede comum (as placas de hoje não pedem o cabo cruzado) |
| 4. **Bluetooth** | guia o parear do sistema (Windows e Linux) e a "rede pessoal" (PAN) do Bluetooth; depois, segue como no 1; avisa que é lento (texto vai bem, arquivo grande não) | Bluetooth nos dois |
| 5. **Celulares e tablets** | o servidor mostra um QR code; o celular abre o app pelo servidor da rede, no navegador | o servidor (caminho 2) |
| 6. **Sem nada disso** | oferece o pendrive (§7.6) | um pendrive |
| 7. **Mais tarde** | o ponto de acesso criado pelo Writer OS ou pelo Linux (o NetworkManager faz); o rádio pelo Reticulum | — |

### 9.3 Parear (o código e a cifra)
- **O aparelho que recebe mostra duas coisas, válidas por 5 minutos:**
  - um **QR code**, com o endereço, a chave do aparelho e um segredo de uso único (é o caminho mais seguro);
  - um **código curto** (8 letras e números). Digitado no outro aparelho, ele entra numa troca do tipo PAKE (CPace ou SPAKE2,
    a escolher na etapa), que não deixa ninguém de fora adivinhar o código.
- **Os dois lados confirmam:** cada aparelho mostra "Conectar com 'Notebook da Ana'?", e as chaves só ficam guardadas depois
  da confirmação nos dois lados.
- **Depois de pareados**, os aparelhos se reconhecem sozinhos (sem código de novo) e todo o tráfego vai cifrado e assinado:
  os envelopes do §6.4, por um canal cifrado com as chaves dos aparelhos (padrão Noise).
- **Desparear** fica na "Rede e aparelhos" (inclusive tirar um aparelho do servidor da rede).

### 9.4 O que liga ao conectar
- **A colaboração ao vivo** nos Espaços em que as duas pessoas já estão, ou ao convidar ali mesmo ("Convidar a Ana para 'O
  livro de nós dois'?").
- **Os arquivos:** a pasta da rede (P5), os anexos e os blobs entre os aparelhos, e o "um baixa, todos recebem": o servidor
  da rede guarda as atualizações dos apps e dos plugins para os outros (economiza a internet da escola).
- **As contas da rede** (§5.4): quem não tem conta entra com o nome e o personagem.
- **No futuro, o castelo junto** (DEC-P074): ver os outros andando, só com gestos.
- **Nunca liga sozinho:** compartilhar um documento que a pessoa não compartilhou (P5).

### 9.5 No navegador
- O site não enxerga a rede local (é um limite do navegador). A versão do Assistente no site explica isso, oferece baixar o
  Motor e lê o QR code do servidor da rede.
- O app aberto pelo servidor da rede (`http://<endereço>:<porta>`) não é "seguro" para o navegador, porque não tem HTTPS:
  fica sem service worker e sem `crypto.subtle`. Por isso a cifra usa o `@noble` (§5.1). Funciona enquanto o aparelho estiver
  na rede.
- Ficou de fora o truque do certificado por um domínio da Ekfrase que aponta para o endereço local (como o Plex faz): ele
  depende de internet e de um servidor central na hora de montar.

### 9.6 No Writer OS
- É o mesmo Assistente, com o NetworkManager que o OS já usa (`nmcli`). O servidor da rede fica desligado até a pessoa ligar
  e só aceita aparelhos pareados. As travas do PLANO §7 continuam: abre uma porta só, e só na rede local.

---

## 10. O que já funciona no site, sem servidor novo

| O quê | Como | Etapa |
|---|---|---|
| Tudo salvo no aparelho, sem internet, em todos os apps | IndexedDB + PWA (o Writer já faz; passa a valer para todos) | X3 em diante |
| Os apps abertos no mesmo aparelho se atualizam juntos (o Notas no castelo e no Writer) | `aparelho` (`BroadcastChannel`) | X3 |
| Os seus aparelhos em dia pela nuvem, cifrado | `ponte` | X4 |
| Escrever junto quase ao vivo (1 a 3 s), com os cursores | `ponte` + presença | X4, X6, X9 |
| Levar e trazer pelo pendrive | `pacote` | X4 |
| Plugins de dados e a caixa | `packages/motor` | X5 |
| Ler um `.zim` do cartão ou do pendrive, sem copiar | `packages/zim` | X17 |
| WebRTC entre dois navegadores (com a apresentação pela ponte) | `webrtc` | X15 |

**O que espera o Motor ou o servidor:** a rede local, o servidor da rede, o cabo, o Bluetooth, o Reticulum, o castelo offline
instalado e o servidor próprio.

---

## 11. O núcleo offline para baixar (o Motor desktop, DEC-P032 e DEC-P057)

### 11.1 De onde ele nasce
- A casca do Writer já é um Motor pequeno:
  - `src/motor/`: a janela travada, o `rede.ts`, o `banco.ts` (SQLCipher), o `cofre.ts`, o `servir.ts` (CSP e `app://`) e o
    `selo.ts`;
  - `src/writer/`: o que é só do Writer.
- O Motor desktop (`sistema/motor`) nasce dela: o `motor/` vira a parte comum e o Writer vira o primeiro app dentro. O
  instalador "só o Writer" passa a ser o Motor com o Writer (P9).
- O Writer OS continua: ele é o Motor em modo OS, com só o Writer (e o Notas).

### 11.2 O que vem dentro
- **O castelo:** a mesma build de `apps/castelo`, servida por `app://castelo/` e montada pelos manifestos dos apps instalados
  (§8.2). O app que não está instalado aparece com o balcão "Instalar".
- **O gerenciador de apps e plugins:** instalar, tirar, atualizar, voltar versão.
- **O armazém SQLCipher de tudo**, com a identidade e o cofre (P10).
- **O Servidor Ekfrase**, desligado até o Assistente ligar.
- **As atualizações** (§11.4).
- **Opcionais:** o Reticulum e o leitor completo de ZIM.

### 11.3 Os pacotes dos apps
- Cada app vira um pacote assinado (`.ekfr` tipo `app`: a build web e o manifesto), servido por `app://<app>/`. O mesmo pacote
  serve à web e ao Motor (`07` §3).
- O Motor guarda a versão anterior e volta para ela sozinho se a nova não abrir (`07` §1.4).

### 11.4 As atualizações (o `packages/atualizacoes` cresce)
- **Fontes, todas conferidas pelo lacre e nunca para trás:**
  - os Releases do público (como hoje);
  - `ekfrase.com/motor/catalogo.json` (cópia);
  - o servidor da rede ("um baixa, todos recebem");
  - o pendrive (a pasta `Ekfrase/pacotes/`).
- **O catálogo assinado** lista os apps e os plugins, com a versão, o canal, o sha256 e a `apiVersion`.
- **Modos:** "Automáticas (recomendado)" e "Perguntar antes" (os de hoje), mais o **"Só quando eu mandar"**, que não procura
  sozinho (o guia pede que nada fale com servidor sem a pessoa querer).
- **Como cada um se atualiza:**
  - a casca do Motor, como a do Writer (NSIS/AppImage, U2);
  - o Writer OS, pelas duas cópias A/B (U1);
  - na web, o service worker avisa "Versão nova pronta" e ela vale ao recarregar.

### 11.5 O pendrive "El Paquete" e o começo sem internet
- **Uma pasta padronizada:**
  - `Ekfrase/LEIA-ME.txt`;
  - `Ekfrase/instaladores/` (o Motor para Windows e Linux);
  - `Ekfrase/pacotes/` (apps e plugins, com o `catalogo.json` e o `.minisig`);
  - `Ekfrase/conhecimento/` (os `.zim`, com fichas de categoria, idioma e data, à moda das categorias do *El Paquete*);
  - `Ekfrase/sincronia/` (os pacotes do §7.6).
- **O Motor monta e lê esse pendrive** ("Fazer um pendrive para outra pessoa"). Dá para instalar o Motor por ele, criar a
  identidade, instalar os apps e ler o conhecimento, tudo sem internet. É o onboarding offline do guia §4.2.
- **No navegador não dá** para instalar sem internet da primeira vez (é um limite da web). Sem internet, só pelo Motor ou pelo
  servidor da rede.

### 11.6 Servidor próprio
- **Duas formas, que passam no mesmo contrato** (`tests/ponte.test.ts`):
  - (a) a ponte PHP (AGPL), em qualquer hospedagem PHP (a da Hostinger é ela);
  - (b) o Servidor Ekfrase sozinho (Node 24; um executável ou Docker), num computador, num Raspberry Pi ou num VPS.
- O "Servidor: Outro…" da casca já existe e vira "Rede e aparelhos → Servidores".
- **O CORS:** na web, um servidor que não é o `ekfrase.com` esbarra no CORS (já anotado no `writer-nucleo`). A ponte e o
  Servidor Ekfrase passam a mandar os cabeçalhos CORS só para as origens configuradas. Com os envelopes cifrados, o risco é
  menor.

### 11.7 O repositório público
- Os pacotes novos vão ao público (MPL).
- O Servidor Ekfrase e o castelo entram com o Motor v0. Isso revê a DEC-P055, como a DEC-P057 já previa.

### 11.8 As partes da X12 (20/12/2026; um chat e um PR cada, nesta ordem)
A X12 não cabe num PR. A regra das cinco partes: **o Writer de quem já usa não muda** (a casca `sistema/writer-os/casca`, o
instalador do Writer e o Writer OS seguem como estão até a X12-5), e cada parte entra no `main` com os testes verdes.
1. **X12-1, o pacote do app e o catálogo dos apps** (sem tela e sem Electron): no `packages/motor`, o `.ekfr` tipo `app`
   (`pacote-app.ts`: montar e ler, com os arquivos da build web conferidos um a um pelo SHA-256, os caminhos limpos e os
   tetos), o catálogo dos apps assinado com o lacre minisign da Ekfrase (`catalogo-apps.json`, separado do catálogo dos
   plugins) e a escolha da atualização (nunca para trás, a `apiVersion` que o Motor atende); o `scripts/pacote-app.ts`, que
   monta o pacote de um app a partir da build dele; a especificação no `docs/protocolo/motor/README.md` §10 e os testes. **Feita em
   20/12/2026** (`tests/pacote-app.test.ts`).
2. **X12-2, o esqueleto do `sistema/motor`** (Electron): nasce da casca usando o `src/motor/` dela (a janela travada, o
   `servir.ts`, as teclas), sem mexer na casca; a pasta dos apps instalados (`apps/<id>/<versão>/`, só o que o pacote
   conferido trouxe), o `app://<id>/` servido de lá, instalar de uma pasta (`Ekfrase/pacotes/` com o catálogo e o `.minisig`)
   e tirar; as regras num `gerenciador.ts` sem Electron, com testes, e um roteiro no Electron. **Feita em 19/12/2026**
   (`sistema/motor`, `tests/motor-gerenciador.test.ts`, `npm run motor:roteiro`): uma sessão `persist:app-<id>` por app, o
   `/api/` falhando como rede desligada até a X12-5, sem instalador; o roteiro roda também no CI do público.
3. **X12-3, o castelo offline:** o castelo como pacote, aberto pelo Motor, com a lista dos apps instalados (só os
   manifestos, pelo preload); no castelo, só aparecem os instalados, e os que estão na pasta ou no catálogo mostram o balcão
   "Instalar". No site nada muda (o castelo só lê a lista quando roda no Motor). **Feita em 19/12/2026**
   (`sistema/motor/src/castelo.ts`, `apps/castelo/src/motor.tsx`, `tests/motor-castelo.test.ts`, o passo ⑧ do
   `npm run motor:roteiro`): a pasta de pacotes `<userData>/motor/pacotes/`, de onde o castelo se instala ao ligar; a
   ponte do preload só na janela do castelo, conferida pelo processo principal; todas as torres continuam à vista, só os
   instalados abrem, e o balcão explica o que falta aos outros.
4. **X12-4, as atualizações dos pacotes, com volta atrás:** o catálogo dos apps no Release do público e na pasta; baixar,
   conferir, instalar ao lado da versão de agora, abrir a nova e, se ela não disser que abriu em poucos segundos, voltar à
   anterior e não tentar aquela versão de novo; os modos "Automáticas", "Perguntar antes" e "Só quando eu mandar" (§11.4).
   **Feita em 20/12/2026** (`sistema/motor/src/atualizacoes.ts`, `vigia.ts`, o `confirmar`/`voltar` do `gerenciador.ts`,
   `tests/motor-atualizacoes.test.ts`, o passo ⑨ do `npm run motor:roteiro`, `espelho/.github/workflows/motor.yml`): o
   Release `motor-v*` do público leva o catálogo assinado e os pacotes; o Motor baixa com retomada para `baixados/`, confere
   e instala ao lado; o preload de cada app avisa quando a página desenhou e, sem o aviso em 10 s, o Motor volta à anterior
   e guarda a versão no `naoTentar`; o castelo mostra os modos, as versões novas e as voltas. Nenhuma tag `motor-v*` ainda:
   o primeiro Release é da X12-5. Falta ler a cadeia dos avisos de chave nova no Motor (antes de trocar a chave).
5. **X12-5, o Writer como primeiro app e os instaladores:** a parte do processo principal do Writer (a pasta, a senha, o
   SQLite cifrado, o espelho) vira o módulo do app Writer dentro do Motor; o instalador do Motor (Windows e Linux) pelo
   workflow do público; e só então o "Em breve" do card "No computador" e do balcão do hall vira o link de baixar, e o
   castelo e a ponte entram no `ENTRA` do espelho (se ainda faltar). Aqui o "instalador só do Writer" passa a ser o Motor com
   o Writer (P9): a troca para quem já usa a casca é decisão do Alcy antes do Merge (o caminho de atualização da casca para
   o Motor, sem perder a pasta dos textos).
   **A resposta do Alcy (20/12/2026, DEC-P095): opção 2.** A casca continua viva por um tempo e mostra o aviso "Baixe o
   novo Ekfrase"; cada pessoa instala o Motor de novo. A troca automática (a opção 1) não compensa: "basicamente só eu
   tenho testado".
   **Feita em 20/12/2026. Como ficou:** o Writer no Motor (`sistema/motor/src/writer.ts` e `writer-herdar.ts`) usa a mesma
   pasta, a mesma senha, o mesmo banco cifrado e o mesmo espelho da casca, herda o `casca.json` na primeira vez e entra na
   conta como um aparelho novo; a rede (`/api/`) vale só para o Writer; o modo jogo dele traz a janela do castelo
   (`abrirCastelo`). A trava `dados/em-uso.json` (`tomarPasta` em `casca/src/motor/pastas.ts`, erro `em-uso`) não deixa a
   casca e o Motor abrirem a mesma pasta juntos. O castelo e o Writer se instalam da pasta de pacotes que vai dentro do
   instalador (`resources/pacotes`). O Motor lê a cadeia dos avisos de chave nova antes de conferir um Release (o
   `Gerenciador` aceita várias chaves; `confianca.json` no perfil). O instalador sai do `npm run motor:instalador`
   (electron-builder, `Ekfrase-Setup.exe` e `Ekfrase.AppImage`) e do `motor.yml` do público, com o Release `motor-v0.1.0`.
   A página `ekfrase.com/desktop` (`apps/castelo/src/desktop.tsx`) aponta para ele; o "No computador" do Notas, da
   Biblioteca e do Writer e o balcão do hall levam a ela, e `/writer/computador` virou `/desktop`. A casca 0.3.22 mostra o
   aviso a cada abertura (`apps/writer/src/computador/NovoEkfrase.tsx`; ela não abre links, então mostra e copia o
   endereço). O Writer OS não mudou.
6. **X12-6, um Motor mais leve e que se atualiza só pela diferença (feita em 22/12/2026; DEC-P096):** o Electron 45.5.0
   continua, mas sem os 52 idiomas do Chromium que não usamos (`electronLanguages: [pt-BR, en]`), com `compression: maximum`
   (`xz` com blocos independentes de 1 MB no AppImage, LZMA2 nível 9 não-sólido no NSIS), `installerLanguages: [pt_BR,
   en_US]` e o código do Motor minificado; e o próprio programa do Motor se atualiza pelo mesmo Release `motor-v*` baixando
   **só os blocos que mudaram** (`packages/atualizacoes/src/blockmap.ts`, `sistema/motor/src/programa.ts`,
   `ekfrase-motor-<v>.atualizacao.json` + `.minisig` + `.blockmap` no `motor.yml`), com a cadeia dos avisos de chave nova,
   bolinha discreta na engrenagem do topo em todo app, botão "Reiniciar para atualizar" (que fecha o Writer salvando tudo)
   e, no Windows (`perMachine: true`), pergunta rápida ao fechar no X antes de chamar o UAC (`elevate.exe`). **A X12 acabou.**

**Depois da X12, a D5 (24/12/2026; DEC-P099):** a rede, que na X12-5 era só do Writer, passou a todo app do Desktop. Há um
servidor só, escolhido uma vez (o ekfrase.com por padrão), e o processo principal só leva pedidos à API dele. A conta é uma por
app, porque cada app guarda as chaves na página dele e é um aparelho da conta. A volta atrás da X12-4 mudou em dois pontos: o tempo
só conta quando uma página carrega de verdade, e a versão que falhou é tentada uma vez de novo na versão seguinte do Motor.

### 11.9 As partes da X13, o Servidor Ekfrase (plano de 25/12/2026; DEC-P101; um chat e um PR cada, nesta ordem)

**As respostas do Alcy (25/12/2026).**
1. **O ekfrase.com e o servidor da rede ao mesmo tempo.** A conta continua a do ekfrase.com, e o servidor da rede é um caminho a
   mais, que reconhece o aparelho pela chave, sem outro login (completa a DEC-P099, que trata da conta). Quem não tem conta no
   ekfrase.com cria uma só no servidor da rede, e depois a leva ao ekfrase.com ou a um servidor da comunidade.
2. **Só cria conta quem tem o código do servidor**, que quem monta recebe, passa a quem quiser e pode trocar.
3. **Celulares pelo navegador: desligado.** Quem cuida do servidor liga num botão que explica o risco (sem HTTPS, alguém no mesmo
   Wi-Fi pode adulterar a página).
4. **O feedback não aparece** num servidor que não é o ekfrase.com.

**O desenho.**
- `sistema/servidor`, Node 24 e TypeScript, AGPL, sem Electron e sem módulo nativo. O banco é o SQLite do próprio Node
  (`node:sqlite`; conferido em 25/12 também dentro do Electron 45.5.0 do Motor), num arquivo só.
- **As mesmas tabelas e colunas da ponte**, no que ele oferece. Assim os mesmos testes rodam contra os dois: cada parte leva o bloco dela
  do `tests/ponte.test.ts` para um arquivo comum (`tests/bateria-*.ts`; o primeiro é o da conta), e o que o teste faz direto no banco
  passa por um tradutor pequeno do SQL do MariaDB (`tests/sql-do-servidor.ts`).
- **O que ele oferece:** `saude`, `conta/*`, `chaves/*`, `docs/*`, `escrita/servidor`, `escrita/migracao`, `avatar` e `inventario`.
  **O que fica só na ponte:** as escolas, os textos da escola, os arquivos, a nuvem antiga do Maker (`documentos`), o formato antigo do
  Writer, a equipe, as visitas e o feedback. O servidor diz o que oferece (`servicos`, em `saude` e em `escrita/servidor`), e o app
  esconde o resto. A ponte de antes, sem esse campo, vale como a que oferece tudo.
- **Não há conta de antes das chaves:** toda conta nasce com chaves, e a senha nunca chega ao servidor.
- **O que é conferido** (assinatura, certificado, lista de membros) usa o `packages/identidade` e o `packages/sincronia`, os mesmos do
  app. Os casos de `docs/protocolo/` valem para os três: o app, a ponte e o servidor.
- **No Motor, ele roda num processo à parte** (`utilityProcess`): se cair, não leva os apps junto, e o código AGPL fica separado.
- **Nunca abre porta para a internet sozinho.** Escuta só no próprio computador até a pessoa ligar a rede local. Num VPS, fica atrás
  de um HTTPS.

**As partes.** O "pronto" de cada uma inclui o `npm run conferir` verde e, no que toca conta, chaves, rede ou sincronia, o
`/security-review` antes do PR.

| Parte | O quê | Pronto quando | Modelo |
|---|---|---|---|
| **X13-1** (feita em 25/12/2026) | o alicerce: o HTTP, o banco com migrações, a sessão, o "lembrar", os limites, o código do servidor; `saude`, `escrita/servidor`, `conta/parametros`, `criar`, `entrar`, `sair` e `eu`; a bateria que roda contra os dois | criar conta com o código, entrar noutro aparelho e sair passam na ponte e nele, com os mesmos testes | Opus, alto |
| **X13-2** (feita em 25/12/2026) | a conta e as chaves inteiras: aparelhos, revogar, a caixa, a guarda, "confirme no outro aparelho", trocar a senha, o e-mail (opcional; sem ele, a senha esquecida se troca com o kit, identidade §15), excluir a conta | o bloco X2 do `ponte.test.ts` passa nos dois | Opus, Extra High |
| **X13-3** (feita em 25/12/2026) | os documentos: `docs/*` (enviar, mudanças, fronteira, bases, presença, apagar), as cotas e o ciclo de vida | os blocos X4 e AP-2 passam nos dois | Opus, alto |
| **X13-4** (feita em 25/12/2026) | os membros, os convites e os capítulos escondidos; `escrita/migracao`, `avatar`, `inventario`; o app esconde o que o servidor não oferece | os blocos X6b, X9-1 e B7 passam nos dois; o Writer, o Notas e o Maker funcionam num navegador contra ele | Opus, alto |
| **X13-5** (feita em 26/12/2026) | ao vivo: o WebSocket cifrado com as chaves dos aparelhos (Noise) e o caminho `servidor` no `packages/transporte` | duas pessoas no mesmo texto se veem sem as consultas curtas; aparelho desconhecido não passa do aperto de mão | Opus, Extra High |
| **X13-6** (feita em 26/12/2026) | o marco da saída (até onde vai a cadeia de cada aparelho de quem sai ou perde um capítulo), a lista de membros por qualquer caminho e a regra dos dois ramos | quem foi tirado no ekfrase.com não escreve mais por um servidor da rede que ficou sem internet, depois que a lista chega; casos em `docs/protocolo/membros/` | Opus, Extra High |
| **X13-7** (feita em 31/12/2026) | o descritor de nó (`docs/protocolo/nos/`), o papel `guarda` na lista e a poda (o servidor apaga o que uma base cobre) | casos em JSON; um aparelho novo monta tudo depois da poda | Opus, alto |
| **X13-8** (feita em 31/12/2026) | os dois caminhos ao mesmo tempo: o servidor da rede ao lado do ekfrase.com, com a entrada pela chave do aparelho e o código | sem internet, dois computadores seguem juntos pela rede; ela volta, e tudo chega ao ekfrase.com | Opus, alto |
| **X13-9a** (feita em 02/01/2027) | o protocolo e os dois servidores, sem tela: o nome do servidor no que se assina, a conta que nasce de uma pessoa que já existe, a conta que vira segundo caminho, quem volta aos espaços ao chegar | os casos novos em JSON e as baterias passam na ponte e no servidor | Opus, Extra High |
| **X13-9b** | a ida: da rede para o ekfrase.com ou para a comunidade, no Desktop, com as telas e os documentos | a conta só da rede entra no ekfrase.com com tudo, sem documento repetido nem coautor perdido | Opus, Extra High |
| **X13-9c** | a volta: do ekfrase.com para um servidor próprio ou da comunidade | o coautor que só tem conta no ekfrase.com continua na história, e o celular da pessoa também | Opus, Extra High |
| **X13-10** | dentro do Desktop: "Este computador é o servidor", num botão, com o endereço, o QR code, quem está ligado, desligar | o roteiro no Electron liga o servidor e outro Desktop entra por ele; **um professor sem treino liga sozinho e a turma entra** (02/01/2027) | Opus, alto |
| **X13-11** | celulares e tablets: o servidor entrega os apps ao navegador, com o botão e o aviso; o que falta aos apps numa página sem HTTPS (`crypto.randomUUID`, a área de transferência) | um celular escreve no Writer pelo endereço da rede; desligado, a porta não entrega página nenhuma | Opus, alto |
| **X13-12** | o servidor sozinho: o executável (Windows e Linux), o Docker e o Raspberry Pi, a cópia de segurança, o CORS das origens configuradas, o `docs/SERVIDOR.md` do público e a revisão de segurança do conjunto | instala seguindo só o guia, num Linux limpo do CI do público | Opus, alto |

**O que fica para a X14:** achar o servidor sozinho na rede (mDNS), parear por QR e código curto e entrar sem e-mail, só com o nome e o
personagem (§5.4). Na X13, a pessoa digita o endereço e o código. **Para a X22:** os nós da comunidade usando o papel `guarda`.

**A ordem.** O marco da saída (X13-6) vem antes dos dois caminhos (X13-8). Com um servidor só, ele é o árbitro da lista. Com dois, o que
ficou sem internet ainda aceitaria quem o outro já tirou. Até a X13-7, nada aparecia para quem usa o Desktop. Desde a X13-8 há "Usar um servidor da rede…" em "Rede e
aparelhos", que serve a quem já tem um servidor ligado. Ligar um de dentro do Desktop é da X13-10.

**Como ficou a X13-6 (26/12/2026; DEC-P103; `docs/protocolo/membros/README.md` §8 e §9).** Quem cuida da lista assina uma tabela com o último
número da cadeia de cada aparelho de quem saiu, e o que passa dele é recusado. O que quem continua já tinha recebido além disso fica no documento em
nome dele (`docs/protocolo/envelopes/README.md` §2.2). A lista anda pela nuvem, pelo pendrive e pelo fio entre aparelhos, e dois ramos dela se resolvem sem conversa: vence o
que tem a palavra do dono. Um membro que recebeu a lista nova a leva ao servidor que ficou para trás. **O que ela deixa para as próximas partes:**
- **X13-8:** a mudança da lista ainda não avisa pelo fio ao vivo (o app relê a lista ao abrir, ao voltar à página e quando um aparelho desconhecido aparece). Quem só está
  na lista nova não entra num servidor atrasado até um membro conhecido dele levar a lista.
- **X13-9:** com dois servidores de verdade, um texto cifrado numa época que só existiu no ramo que perdeu fica sem chave para quem não a recebeu. O aparelho que
  escreveu o tem, e a base nova o leva aos outros. Falta o teste com os dois servidores.
- A lista assinada por um aparelho antes de ele ser revogado só entra pela nuvem.

**Como ficou a X13-7 (31/12/2026; `docs/protocolo/envelopes/README.md` §3.1, `docs/protocolo/nos/`, `docs/protocolo/membros/README.md` §10).** O servidor não abre a base, então quem diz o que ela
cobre é o aparelho que a fez, e só da própria cadeia. A cada 200 mudanças ele faz uma base e pede ao servidor que apague as mudanças dele que ela cobre. O servidor só apaga se nenhum número ficar sem
explicação. A base de quem só escreve passou a valer, com a parte dele. Uma cena digitada de 2.500 palavras, que um aparelho novo levava 14,5 s para conferir, abre em milissegundos depois da poda, e em 1 s sem
ela onde o navegador tem o Ed25519 (`sistema/servidor/CLAUDE.md`, a medida). O servidor assina o próprio descritor em `GET no`. **O que ela deixa para as próximas partes:**
- **X13-8 e X13-10:** quem liga o servidor diz os caminhos do descritor (`Opcoes.caminhos`). Hoje a lista sai vazia. O app ainda não lê o descritor, e com ele pode guardar o servidor pelo endereço da
  chave, e não pelo da rede. A poda é pedida a cada servidor em separado, e a lembrança `ekfrase.docs.poda` é uma por aparelho: com dois servidores, tem de ser uma por servidor.
- **X13-9:** ao levar um espaço para outro servidor, os envelopes podados não existem mais. Vão as bases, que cobrem o que saiu.
- **X22:** o papel `guarda` está no protocolo e nos dois servidores, mas nenhum app o escreve. Um app de antes da X13-7 não lê uma lista com essa entrada.

**Como ficou a X13-8 (31/12/2026; `docs/protocolo/transporte/README.md` §5.13).** O caminho `rede` anda ao lado da nuvem, só pelo fio cifrado. A pessoa dá o endereço e o código uma vez, em Minha conta, "Rede e
aparelhos", no castelo do Desktop, e vale para todos os apps dele. O servidor não recebe senha nem e-mail: o aparelho mostra os certificados que a pessoa assinou. Um aparelho novo dela entra sem o código. O
Desktop guarda o servidor pelo endereço da chave, e a página nunca diz para onde ir. A mudança na lista de membros avisa pelo fio, e o app acerta a lista dos dois lados. O roteiro de dois Desktops
(`npm run motor:dois-caminhos`) derruba a nuvem, confere que os dois seguem juntos e a traz de volta. Roda contra a ponte com `--ponte`.
**O que o roteiro mostrou e foi consertado:** o Notas, o Maker e o castelo pediam para entrar na conta quando abriam no Desktop sem a internet. Agora abrem com a última conta. E o computador que tinha acabado de
entrar na conta era desconhecido do outro enquanto a nuvem estava fora (`GET docs/aparelhos`).
**O que ela deixa para as próximas partes:**
- **X13-9:** a conta só pela rede (`contas.pela_rede`) não tem senha nem cofre. Quem quiser passar a ter conta de verdade nesse servidor precisa desse caminho.
- **X13-10:** o servidor dentro do Desktop pode se oferecer aos apps daquele computador sem a pessoa digitar endereço e código.
- **X14:** o primeiro contato confia em quem respondeu naquele endereço. O QR com a chave resolve.
- Sem data: o Writer no computador (a casca) e o Writer OS não têm o segundo caminho, porque não têm o fio. O site também não: uma página HTTPS não abre um endereço da rede local.
- Uma história cujo dono não usa aquele servidor não vai por ele. A que tem um coautor de fora vai, sem o que esse coautor escreve, que segue chegando pela nuvem.
- O servidor da rede só fica sabendo que um aparelho foi tirado da conta quando outro, que viu a revogação, fala com ele.

**O desenho da X13-9, a conta que muda de servidor (02/01/2027; DEC-P106; ainda sem código).**

*As respostas do Alcy.*
1. **A conta que ficou no servidor da casa vira o segundo caminho.** Há uma conta com senha, a do servidor novo. O da casa passa a reconhecer os aparelhos pela chave, como na X13-8. Pela mesma regra, quem já
   tem conta no ekfrase.com não cria outra com senha no servidor da casa.
2. **O e-mail que já tem conta lá, com outras 12 palavras: o app avisa e não junta.** Dá duas saídas: usar outro e-mail, ou entrar na conta que existe e levar os textos por arquivo `.ekfr`.
3. **A história dividida com quem só tem conta na casa segue dividida.** O aparelho da dona, que fala com os dois servidores, leva ao ekfrase.com o que o coautor escreveu, cifrado. O app diz a ela quem ainda só está na casa.
4. **A volta entra já na X13-9:** quem tem conta no ekfrase.com também pode levá-la a um servidor próprio ou da comunidade. A conta do ekfrase.com fica como está até a pessoa a excluir.

*A ida, passo a passo (X13-9b).* No castelo do Desktop, em Minha conta:
1. A pessoa escolhe o destino e dá a senha. O cofre abre, e a semente fica na memória só até o passo 4.
2. O destino cria a conta com a **mesma** pessoa. No ekfrase.com, com o código que chega por e-mail. Na comunidade, com o código do servidor. A senha pode ser a mesma, porque o sal é outro e nenhum servidor a vê.
3. O servidor da casa troca a conta com senha por uma `pela_rede`, com um pedido assinado pela pessoa.
4. O Desktop passa a ter o destino como servidor da conta e o da casa como servidor da rede. As janelas recarregam, e a sincronia da X13-8 leva os documentos.

Cada passo pode cair e ser repetido. Até o 3, nada mudou no servidor da casa. Entre o 3 e o 4, o app abre oferecendo terminar. **Nenhum passo apaga documento.** Cada app do Desktop é um aparelho com sua sessão (DEC-P099),
então cada um pede a senha na primeira vez que abrir, com o e-mail pronto. A tela diz quais apps ainda não entraram, porque os documentos de um app só sobem quando ele abre. Até lá, eles seguem no servidor da casa.

*O que o destino recebe ao criar a conta.* O pacote de hoje só serve a uma pessoa que acabou de nascer: ele exige a geração 1 e traz um aparelho. O novo leva também:
- a declaração da geração de agora e as de antes (identidade §9), porque quem já tirou um aparelho está na 2 ou mais;
- todos os aparelhos, **com as revogações**, no formato do `rede/entrar` (transporte §5.13). Sem os que saíram, um computador roubado voltaria pelo servidor novo, e o que ele escrevesse depois seria aceito;
- o pedido assinado pela pessoa, com o nome do servidor (abaixo).

Se o destino já conhece a pessoa como `pela_rede`, essa conta ganha a senha, o cofre e o e-mail, sem código. Quem assina é a pessoa, e um aparelho sozinho não consegue. Se a pessoa já tem conta com senha ali, o app só entra nela.

*O nome do servidor no que se assina.* Com a mesma pessoa em dois servidores, um deles, mal-intencionado, poderia pegar o desafio do outro, dá-lo à pessoa e levar para lá a assinatura. Passam a dizer para qual servidor são: a senha nova
pelo kit (identidade §15, versão 2), o pedido do aparelho (§13, versão 2) e a criação da conta (contexto novo, obrigatório em toda conta nova).
- O nome é a origem, quando o endereço é `https` (`https://ekfrase.com`), e `no:<endereço>` do descritor nos outros (`docs/protocolo/nos/`).
- Cada servidor compara com o **seu** nome, que vem da configuração ou da chave dele, nunca do cabeçalho `Host`: quem repassa o pedido escolhe esse cabeçalho. Na ponte, é o `Email::site()`.
- A versão 1 do kit deixa de valer no Servidor Ekfrase (`versao`). A versão 1 do pedido do aparelho segue valendo na ponte só para a conta que nunca mudou de servidor, para o "não fui eu" dos programas que ainda não se atualizaram.
- **O limite:** num endereço `http`, o primeiro contato confia em quem respondeu, como já era na X13-8. O QR da X14 resolve.

*Os espaços e as histórias divididas.*
- O nome do espaço sai da pessoa, e por isso continua o mesmo. Nada é copiado nem recifrado.
- **Quem chega volta aos seus lugares.** A ponte ganha o que o servidor já faz no `porNosEspacosDaLista`: a pessoa nova ali vira membro de todo espaço cuja lista já a tinha. O coautor que muda depois não precisa de convite.
- **O texto de quem só está na casa.** O ekfrase.com recusa os envelopes dele (`desconhecido`). O aparelho da dona faz uma base inteira quando a nuvem não cobre o que ele escreveu, e ela o leva. Um aparelho novo, que não conhece
  esse coautor, aceita a base inteira na hora (envelopes §3, regra 7). O administrador também pode fazê-la. O Coautor não.
- **A poda:** o destino recebe as bases, também as feitas por outros aparelhos, como o caminho `rede` já faz. A condição do `ponte.ts` passa a valer também para o servidor da conta quando ele não tem o que a base cobre.
- **Os convites abertos** seguem valendo com o mesmo link, nos dois servidores, porque estão na lista assinada. Se duas pessoas aceitarem o mesmo em servidores diferentes, a regra dos ramos fica com uma (membros §9), e a outra lê que o convite já foi usado.
- **A época do ramo que perdeu** (a pendência da X13-6): o teste com os dois servidores de verdade entra na X13-9b.

*Os outros programas da pessoa.* O Writer no computador e o Writer OS não têm o segundo caminho. O servidor da casa guarda, da conta que saiu, o resumo da chave de entrar e o endereço novo, e responde `conta_mudou` com ele só a quem entra
com a senha certa ou ainda tem a sessão. O app mostra o endereço e **pergunta**. Ele nunca troca de servidor sozinho. Os textos do aparelho ficam onde estão e sobem depois de entrar.

*O link do e-mail.* Hoje ele abre no navegador uma página que faz nascer uma pessoa nova, com outras 12 palavras. No cadastro pedido por uma mudança, o e-mail traz só o código, e a página do link, se alguém chegar a ela, manda voltar ao Desktop.

*De quem são as chaves deste aparelho.* O `ekfrase.aparelho-servidor` guarda hoje endereços, e não sabe se dois deles são o mesmo servidor. Passa a guardar o nome do servidor, com os endereços dele embaixo. Sair de um tira só ele da lista, e as chaves
só se apagam quando não sobra nenhum. O "Sair" do menu continua a deixar o computador limpo: ele sai dos dois.

*O que mais vai:* o personagem, a foto, o inventário e a marca da passagem do Writer (`escrita/migracao`). **O que não vai:** as escolas, os textos da escola, os arquivos do Vernákula e os feedbacks, que só existem no ekfrase.com.

*A volta (X13-9c).* O mesmo botão. Três coisas mudam:
- **O ekfrase.com vira o segundo caminho do Desktop, com sessão.** A ponte não tem o fio que reconhece o aparelho pela chave, e a conta de lá continua com a senha dela. O Desktop guarda a sessão dos dois servidores, e o `TransportePonte` aprende a ser
  o caminho do lado por HTTP. Sem isso, quem divide a história pelo ekfrase.com deixaria de receber o que a dona escreve, e os celulares dela também.
- **As senhas ficam duas** até a pessoa excluir a conta do ekfrase.com, e a tela diz isso. Tirar um aparelho vale nos dois quando o Desktop fala com os dois. Se um está fora, fica pendente.
- **Excluir a conta do ekfrase.com** apaga de lá os espaços de que ela é dona. Antes, a tela mostra as histórias divididas e quem só tem conta ali, pelo nome.

*O que fica de fora:* juntar duas contas de pessoas diferentes. Entrar nos outros apps do Desktop sem digitar a senha de novo.

**Como ficou a X13-9a (02/01/2027; `docs/protocolo/identidade/README.md` §13, §15 e §17 a §19).** O protocolo e os dois servidores estão prontos, sem tela. Nenhum app leva uma conta ainda.
- **O nome do servidor** vai em tudo o que a pessoa ou o aparelho assina para entrar, criar conta, trocar a senha pelo kit ou pedir algo sem sessão. Em `https`, o app usa o endereço que está vendo. Em `http`, usa o que o servidor diz no
  `conta/eu` (`servidor`), e recusa um nome `https` vindo dali. O pedido com o nome de outro dá `outro_servidor`. Ele não dá `assinatura`, porque com esse erro o app apaga as chaves do aparelho.
- **Criar conta** leva um pedido que a pessoa assina sobre o pacote inteiro. Um app de antes recebe `versao` e pede para atualizar. Entrar, trocar a senha e sincronizar seguem funcionando nele.
- **A pessoa que já existe** chega com as declarações de antes e todos os aparelhos, com as revogações. O aparelho revogado não volta pelo destino, e quem chega volta aos espaços cuja lista já a tinha. Vale na ponte e no Servidor Ekfrase.
- **No Servidor Ekfrase,** `conta/mudar` faz da conta com senha uma `pela_rede`, e o `conta/criar` faz o contrário, sem código, porque quem assina é a pessoa. O aviso `conta_mudou`, com o endereço novo, só vai a quem acerta a senha ou ainda tem a
  sessão.
- **Na ponte,** o cadastro pedido com `mudanca: true` leva só o código. O e-mail que já tem conta recebe a mesma carta, e só quem digita o código fica sabendo (`tem_conta`).
- **O servidor com HTTPS na frente** precisa do `--caminho https://…`. Sem ele, ninguém cria conta por aquele endereço (`outro_servidor`).

*Escolhas que não estavam no desenho:*
- O nome `no:` vem no `conta/eu`, e não de um `GET no` a mais.
- O pedido de criar a conta é obrigatório também para quem começa com uma pessoa nova (`chaves/pessoa`).
- Quando a conta que tinha saído volta com senha, as sessões de antes caem.
- Nos 7 dias do "não fui eu" de uma troca de e-mail, a conta não sai do servidor (`email_recente`, com a data). Veio da revisão de segurança.
- Na ponte, voltar aos espaços acontece depois de a conta estar gravada. Um espaço com problema não desfaz a conta.

*O limite que ela deixa (para a X13-9b):* a senha não leva nome de servidor. Quem digita a senha do ekfrase.com num servidor mal-intencionado pode entregar a ele a chave de entrar, porque esse servidor pode repassar o sal da conta verdadeira
(identidade §17). O cofre não abre com ela, e os textos seguem cifrados. A ideia é o aparelho lembrar de qual servidor é cada sal e recusar o mesmo sal noutro nome.

---

## 12. Como cada app migra, sem perder nada

### 12.1 As regras de toda migração
1. **Nada é apagado antes de a cópia nova estar conferida** (ler de volta e comparar). A velha fica 30 dias no aparelho e no
   servidor (P2).
2. **A migração acontece no aparelho**, porque o servidor não lê o que está cifrado.
3. **Nada duplica: um aparelho migra de cada vez** (mudou na X8, DEC-P084, 04/12/2026). O problema: se dois aparelhos
   migrarem o mesmo registro cada um por conta própria (sem internet), cada um cria a sua inserção, e o texto apareceria
   **duas vezes** ao se juntarem. O plano de 26/11 evitava isso com uma base determinística (um `clientID` tirado do
   registro); desde o conserto M3 da R2e (X4c-3) o `clientID` é preso ao aparelho e à sessão, e a mesma mudança vinda de
   um segundo aparelho é recusada. Então **a ponte é o árbitro**: os dados de uma conta só se encontram pela ponte, e ela
   deixa um aparelho migrar por vez (`escrita/migracao`, com prazo); o aparelho com conta e sem internet continua no
   formato de antes até voltar. Os dados sem conta moram num aparelho só e migram ali mesmo. O desenho completo:
   `docs/writer/PLANO.md` §14.6.
4. **Com nuvem, um aparelho migra e os outros recebem.** A ponte guarda a marca "esta conta já migrou o Writer". O segundo
   aparelho baixa o que já foi migrado e aplica por cima só o que ele tinha de novo, campo a campo pela versão de antes; o
   texto que mudou dos dois lados vira cópia de conflito, como no Writer de antes (nada se perde).
5. **Os arquivos antigos continuam abrindo** (o `.ekfrase` e o `.ekfr` `historia` versão 1), e importar converte. Os testes
   ganham arquivos de referência congelados, como o `v1.0.0` do `maker-doc`.
6. **O protocolo antigo continua respondendo por um ano** (só leitura depois que a conta migrou). Isso cobre um Writer velho,
   como o de um Writer OS sem internet, que recebe o aviso para atualizar.

### 12.2 App por app

| App | Hoje | Depois | Como migra | Etapa |
|---|---|---|---|---|
| **Maker** | Yjs + o arquivo inteiro na nuvem (`documentos`), 4 s depois | o mundo é um documento do núcleo; sincroniza por envelopes, ao vivo pela ponte; dá para compartilhar um mundo, com os cursores no mapa | o primeiro aparelho sobe o estado do arquivo como base (o id do documento é o id do mundo); o `documentos` fica só leitura; o rascunho do IndexedDB vira o armazém | X6 |
| **Writer** (web, computador, OS) | registros v1 (HLC) no IndexedDB / SQLCipher e em `wri_registros` | `historia` + `cena` + `ideias` em Yjs; o CodeMirror com o `y-codemirror.next`; a interface `Escrita` continua | regras 3 e 4; o SQLite da casca ganha as tabelas novas na mesma pasta cifrada; as versões de cena viram versões do documento; os dados v1 ficam 30 dias | X8 (os dados), X9 (escrever junto) |
| **Notas** | só o plano | nasce no núcleo (P3). Responde à P8 do plano dele: o texto de cada nota é Y.Text desde o começo | — | X7 |
| **Biblioteca** | onde parou e as anotações no `inventario/item` | `leitura` por livro (cifrado) | lê o item da ponte, cria o documento e confere | X10 |
| **Castelo / conta** | perfil, foto e inventário na ponte | o perfil continua na ponte (é público: aparece para os outros); o inventário também (a contagem pública dos livros precisa dele); as preferências e o que é só da pessoa vão para o `pessoal` | sem migração pesada | X10 |
| **Biblioteca, os livros da pessoa** (era o Books) | não começou | nasce no núcleo (`estante`, `leitura`); os arquivos dos livros ficam só nos aparelhos (DEC-P067) e andam entre eles, nunca pela nuvem | — | a renovação (RN-19) |
| **Vernákula** | tudo na ponte; o servidor decide | **adiado em 05/12/2026 (DEC-P085; X11 fora do roteiro atual)** — código e tabelas da ponte congelados até voltar; quando voltar: (a) ler sem internet e turmas em documentos; (b) escola como Espaço | (a) sem mexer nas tabelas; (b) a ponte espelha os papéis de hoje no registro assinado, e a escola confirma | X11 (adiada) |
| **Timer, Pomodoro, Agenda, Estudos, Planos, Conlang, Página pública** | não começaram | nascem no núcleo | — | a renovação (RN-17 e RN-21 a RN-25) |

**Como ficou a X6, parte 1 (02/12/2026; `apps/maker/CLAUDE.md`):** cada mundo é um documento `mundo` (id UUID v4 sorteado) num
espaço só dele; a lista dos mundos é o documento-índice `maker-mundos`, só da pessoa, cujo id, espaço e chaves saem das
gerações da chave de caixa (identidade §14), como as chaves dos mundos (época = geração − 1: dois aparelhos nunca chegam a
chaves diferentes, e revogar um aparelho abre a época seguinte sozinho). Um sincronizador por espaço aberto, cada um com a
sua trava de líder entre as abas. A migração (`migracao.ts`) refaz cada mundo antigo pelo `DocStore.fromSnapshot` com o
cliente deste aparelho; o índice guarda `migrados` (um aparelho migra, os outros recebem; o rascunho com mudanças vira um
mundo à parte quando outro aparelho já migrou a cópia da nuvem). O Maker só passa ao núcleo quando a ponte diz `grava`
(o interruptor `docs_para_todos`); antes disso, o caminho de antes. **Sair apaga os documentos do núcleo do navegador**
(o estado mora em claro no IndexedDB; "no computador da escola, nada fica"): o que não chegou à nuvem se perde.
**Como ficou a X6b, parte 1 (02/12/2026, noite; `docs/protocolo/membros/`):** a lista de membros de um espaço é um registro
de entradas JSON assinadas (contexto `membros-espaco`, o certificado dentro, presas pelo SHA-256), que a ponte põe em ordem
e segue em `doc_membros` (`docs/membros`, `docs/convite`; ponte 0.17.0). Só o dono muda a lista; quem tem o link do convite
assina o próprio `aceita`. As épocas novas de um documento compartilhado são `g × 2²⁰ + k`, com a chave tirada da geração
`g` do dono (identidade §14.1): o dono nunca recebe entrega, os membros recebem cada época numa caixa. O
`PorteiroDoEspaco` (`packages/sincronia`) lê a lista com a interface do porteiro; o papel é o da época do envelope (quem
saiu vale no que escreveu antes). O tipo de envelope `membros` continua reservado (a ponte precisa ler a lista).
**Como ficou a X6b-2 (02/12/2026, noite):** o Maker liga tudo isso (`apps/maker/src/nucleo.ts`): cada mundo aberto usa o
`PorteiroDoEspaco` com a lista (`GET docs/membros`, guardada no navegador e lida de novo ao aparecer um aparelho desconhecido) e o
chaveiro do espaço; o índice guarda o dono de cada mundo; a tela "Compartilhar" (os membros, o papel, tirar, os convites), o link
`/maker/app/convite#…` (o `#` só na sessionStorage), o leitor em só leitura e os cursores pela presença (`render.ts`). O dono
completa as chaves de quem entrou por um link antigo e abre a época nova quando revoga um aparelho.

**Como ficou a X10 (07/12/2026; `apps/biblioteca/CLAUDE.md` e `apps/castelo/CLAUDE.md`):**
- **Biblioteca (`apps/biblioteca/src/leitura.ts` + `nucleo.ts`, `donoDe: ["leitura"]`):** cada livro do inventário tem um documento `leitura` cifrado no núcleo (`indiceDaPessoa(g1, "leitura.<id>")`, espaço único `biblioteca`), com a posição (`capitulo`, `fracao`) e as anotações indexadas por `id` no Yjs; ao abrir o leitor com a conta e as chaves abertas, `migrarDaPonte` lê silenciosamente os dados de `inventario/item`, grava no núcleo sem sobrescrever nem duplicar e confere tudo de volta; o fallback para a ponte vale se o cofre ainda estiver trancado. **Depois da revisão RA-5 (10/12/2026):** a marca `migrado` só no documento não bastava (cada aparelho que abria o livro antes de recebê-lo migrava de novo e ressuscitava a anotação apagada); agora, como pede a §12.1 (regras 1 e 4), depois de o documento estar na nuvem a ponte guarda a marca no `inventario/item` (`{ migrado, antes }`, o `antes` por 30 dias), com ela ninguém migra, e sem ela só migra quem vê a nuvem sem o documento (RA-5/S2); sem resposta da ponte, nada migra (RA-5/S3); o espaço `biblioteca` tem um sincronizador por pessoa (`BibliotecaNoNucleo`, RA-5/M2). Sem internet, o leitor mostra o que o aparelho já tem do documento; o inventário em si (`livros` e contagem pública de leitores) permanece público na ponte.
- **Castelo / conta (`apps/castelo/src/pessoal.ts` + `nucleo-pessoal.ts`, `donoDe: ["pessoal"]`):** perfil, foto e inventário continuam públicos na ponte; as preferências privadas da pessoa (`tema`, `idioma`, `passeio`, `faixa`, `zoom`, `onde`) moram no documento `pessoal` cifrado no núcleo, semeado de forma leve apenas quando nasce vazio, e só se a nuvem respondeu sem ele (ou não há nuvem), com o que este aparelho mudou com esta conta (`ekfrase.pessoal.semente.<conta>`, RA-5/B1), nunca com as chaves soltas do navegador.


### 12.3 O Writer escrevendo junto (os itens 1 e 3 do C5)
- **Membros e papéis** (dono, escritor, editor, comentador, leitor) e **acesso por capítulo**, como no Histórias do Persis
  (`Colaboracao.php`): o Espaço da história, com uma chave por capítulo.
- **Duas pessoas na mesma cena ao mesmo tempo**, como no Google Docs: o `y-codemirror.next`, com os cursores e as seleções
  coloridas (a presença). O Google Docs usa OT, que depende do servidor; o Yjs chega ao mesmo resultado e funciona também sem
  internet.
- **Comentários e sugestões ancorados no texto** (`Y.RelativePosition`: o comentário acompanha o trecho quando o texto muda).
  Aplicar uma sugestão é uma mudança assinada.
- **Mensagens** (a conversa dos autores): um documento `conversa` no Espaço.
- **Presença:** quem está em qual cena. O Persis usa 90 s; aqui são 30 s pela ponte e na hora pela rede local.
- **Alterações:** a tela lê o registro assinado (quem, quando, quanto).
- **O que muda na ponte e no esquema:** o §7.4 (as tabelas `doc_*`). Nada muda nas `his_*`: o Persis antigo continua, e a
  importação dele é da etapa 4 do roteiro.

---

## 13. Segurança

### 13.1 O que protegemos
Os textos (Writer, Notas), os mundos, as anotações, os dados das escolas (com menores de idade: LGPD e ECA) e, no futuro, os
dados do diário e do desempenho nos estudos. Também as chaves e a conta.

### 13.2 As ameaças e as respostas

| Ameaça | Resposta |
|---|---|
| Invadem a Hostinger (ou o servidor de alguém) | cifra de ponta a ponta: lá só há envelopes cifrados e metadados; as chaves nunca vão em claro (o cofre é cifrado com a chave que não sai do aparelho, §5.2) |
| Alguém na mesma rede (Wi-Fi público, a rede da escola) | tudo cifrado e assinado; parear por QR ou código com PAKE; aparelho desconhecido não entra |
| Um plugin mal-intencionado | a caixa sem rede e sem acesso ao site (§8.4), as permissões, a assinatura e o catálogo; código de terceiros só com aviso (P8) |
| Um colaborador que estraga o texto | a assinatura mostra quem foi; o histórico volta atrás; os papéis (leitor não escreve); tirar a pessoa troca a chave |
| Aparelho roubado | no computador e no Writer OS, o SQLCipher com senha; revogar o aparelho na "Rede e aparelhos" (de outro aparelho); no navegador, quem protege é a conta do computador, e a tela diz isso |
| Perder as chaves | o kit de recuperação e os outros aparelhos (§5.2) |
| Código malicioso no site (XSS) ou numa dependência | CSP rígida no site; nenhum código de terceiro no endereço do site; poucas dependências, conferidas (licença, manutenção, nada que telefone para casa); a trava do `package-lock`; `npm audit` |
| Atualização falsa | o lacre minisign (já existe), nunca para trás (já existe), o catálogo assinado |
| O servidor da rede aberto demais | desligado até a pessoa ligar; escuta só na rede local, nunca na internet; só aparelhos pareados; limite de pedidos |
| Metadados (quem colabora com quem, quando, tamanhos) | o servidor vê; dito na página de Privacidade; ids aleatórios; tamanhos arredondados (opcional) |
| Crianças | sem conversa livre entre pessoas no castelo (DEC-P074); na escola, só nos Espaços da turma, com os professores |

### 13.3 A cifra (as escolhas)
- **As peças:**
  - assinar: Ed25519;
  - combinar chaves: X25519;
  - cifrar os documentos: XChaCha20-Poly1305 (o nonce aleatório de 24 bytes não corre o risco de se repetir);
  - derivar chaves: HKDF-SHA-256;
  - senha: Argon2id. **Como ficou na X1:** 19 MiB, 2 passadas e 1 faixa, o mínimo da OWASP. O "~0,5 s num celular" não
    cabe em JavaScript puro sem ficar abaixo disso. Medido no notebook do Alcy: 0,6 s no navegador; com a CPU freada
    como num celular, ~1,5 s (médio) a ~3 s (simples). Mostra uma barra de progresso, e isso só acontece ao abrir o cofre.
    Se um celular de verdade ficar lento demais, um Argon2id em WebAssembly dá o mesmo resultado, sem mudar parâmetro
    nenhum. O `argon2` do `@noble/hashes` ficou fora da auditoria dele, por isso o teste confere o nosso contra o
    `sodium` do PHP;
  - hash: SHA-256 / BLAKE2b;
  - caixa para uma pessoa (convites): **como ficou na X1:** o HPKE do RFC 9180 (X25519, HKDF-SHA256, ChaCha20-Poly1305),
    o padrão da IETF para isso, com vetores oficiais e implementações em outras linguagens. É a mesma ideia do `selo.ts`
    (chave de uso único, X25519, HKDF), agora padronizada.
  - o que se assina: o JSON canônico (`docs/protocolo/identidade/` §3), que o PHP refaz igual.
- **Entre aparelhos:** o padrão Noise (XX na primeira vez; depois IK, com as chaves guardadas). **Como ficou na X13-5:**
  `25519_ChaChaPoly_SHA256`, com a X25519 do certificado do aparelho, a mesma da caixa de entrada. O código é nosso
  (`packages/transporte/src/noise.ts`), sobre o `@noble`, e passa nos vetores públicos do cacophony e do snow; nenhuma das bibliotecas
  prontas em JavaScript servia (o porquê no `packages/transporte/CLAUDE.md`). A especificação: `docs/protocolo/transporte/` §4.1.
- **Nada de inventar cifra:** só se combinam peças conhecidas. **Antes de anunciar "cifrado de ponta a ponta" ao público, uma
  revisão de fora.** A R2 do `COMECAR.md` cresce para cobrir isto, e uma revisão profissional vem quando houver dinheiro.
  **A parte das chaves (R2c) foi feita em 26/11/2026:** `docs/revisao/seguranca-chaves.md` (os consertos são a X2c-1 a X2c-4).
  **A dos envelopes e do transporte (R2e) em 27/11/2026:** `docs/revisao/seguranca-envelopes.md` (os consertos são a X4c-1 a X4c-3;
  a X4c-1, na ponte, antes da X5; as outras duas antes da X6).

### 13.4 Assinatura dos plugins e dos apps
- O catálogo oficial usa a chave minisign da Ekfrase (a mesma das atualizações, `2B28FD813F9BFCDC`).
- Os plugins de terceiros usam a chave da identidade do autor. O Motor guarda, por pessoa, "confio neste autor".

### 13.5 Sem telemetria (guia §1.2 e §8)
- O `npm run conformidade` (§15) varre a build:
  - nenhum endereço externo além da lista (o servidor escolhido; os Releases para as atualizações, quando a pessoa deixa);
  - nenhuma fonte nem script de CDN;
  - nenhuma biblioteca que telefona para casa.
- O feedback continua indo só quando a pessoa manda.

### 13.6 Confiar no portal: o site no repositório público (etapa XP; conversa com o Alcy, 27/11/2026)
**A pergunta do Alcy:** os apps baixados são fáceis de conferir (o código está no público, o lacre minisign confere o que se
baixa). Mas como confiar no `ekfrase.com`? E é seguro pôr o portal inteiro no público?

**Abrir é seguro, se a segurança não depender do código ser segredo** (e não depende: os segredos ficam fora do Git, DEC-P012; a
ponte já é AGPL; o servidor é cego, §13.2). Três condições antes de abrir:
1. **Os consertos conhecidos primeiro:** o código aberto mostra os defeitos também a quem ataca. A XP vem depois da X4c-1 a X4c-3
   (e de qualquer achado sério aberto de uma revisão).
2. **Nenhum segredo no histórico:** um segredo que entrou num commit antigo e saiu depois continua no histórico. O portal vai a um
   repositório **novo, sem o histórico** do privado, depois de uma varredura de segredos (gitleaks ou parecido) no que vai.
3. **O que fica de fora é escolha do Alcy, não segurança:** os arquivos internos (`CLAUDE.md`, `COMECAR*`, `STATUS`, decisões,
   planos) continuam fora, como hoje (DEC-P055), salvo se ele decidir outra coisa; a arte do castelo é marca (o código é livre, o
   nome e o castelo não: `espelho/TRADEMARK.md`), e a licença dos desenhos vai escrita.

**Abrir não basta para confiar:** o código pode estar certo no público e o site entregar outra coisa (quem invade a Hostinger, ou um
arquivo trocado só para uma pessoa). Como a ponte só guarda envelopes cifrados, o que resta confiar é **o código que o navegador
recebe**. As camadas, da mais simples à mais forte:
1. **A montagem conferível:** quem montar o site a partir do público chega aos **mesmos bytes** que o `ekfrase.com` entrega (a
   mesma versão do Node, o `package-lock`, nada de data ou caminho dentro dos arquivos). O CI do público monta e compara com o ramo
   `publicar`.
2. **A lista assinada:** a cada publicação, um `manifesto.json` com o SHA-256 de cada arquivo do site, assinado com a chave minisign
   da Ekfrase (a mesma das atualizações, §13.4) e guardado também no público (cada versão fica registrada: trocar um arquivo para
   uma pessoa só deixa rastro). Um `npm run conferir-site` (e uma página "Conferir este site") baixa o site, refaz os hashes e
   confere a lista e a assinatura.
3. **O mais forte, não precisar do site:** o app baixado e conferido uma vez (o Motor da X12, os apps offline da X16). Para quem
   quer a garantia máxima, a resposta é "use o app baixado"; o site é o caminho prático. É o que o guia pede (local-first).

**Feita em 02/12/2026 (etapa XP, DEC-P082).** O que o Alcy decidiu: o portal foi ao público de hoje (`cyfilho/ekfrase`, que já nasceu sem o histórico do privado), ampliado com o castelo, a ponte, a pasta `publicar`, a montagem, todos os textos, o `package-lock` e o `.ekfrase-fonte` (o commit de onde saiu); os internos continuam fora, menos este documento e o guia; as ferramentas só do computador do Alcy também; o código do castelo é MPL-2.0 e o visual é marca (`TRADEMARK.md`: um portal próprio pode usá-lo com o crédito "Feito com o Ekfrase", sem se apresentar como o ekfrase.com nem usar o nome e a logo como seus). Como ficou: o `publicar-local.ts` gera o `manifesto.json` (o SHA-256 de cada arquivo) e o assina (`manifesto.json.minisig`, o assinador minisign em JS de `packages/atualizacoes/src/assinar.ts`); uma cópia de cada publicação vai ao ramo `publicacoes` do público; o workflow `site.yml` de lá monta o site a partir do público e compara byte a byte com o manifesto da mesma fonte, confere o site no ar (`npm run conferir-site`) e roda o gitleaks em todo o histórico; a página `ekfrase.com/conferir` é só o passo a passo de conferir pelos repositórios públicos (desde 10/12/2026 ela não confere nada no navegador: uma conferência que vem do próprio site depende do próprio site). Daqui em diante, toda publicação do site atualiza também o público. **Os furos estreitados em 19/12/2026:** o `.htaccess` da raiz vai dentro do manifesto assinado, e o `conferir-site` exige que o manifesto servido seja o último do ramo `publicacoes` (com 15 minutos de folga para a publicação chegar aos dois lados), baixa cada arquivo como um navegador comum e como ele mesmo (acusa se vierem diferentes), confere os cabeçalhos de segurança (`Header always set`) de cada resposta e as rotas limpas, que têm de dar o `index.html` certo; a conferência do site no ar roda a cada 6 horas. Continuam de fora o servidor que reconhece quem confere pelo IP ou pela hora, os arquivos de `api/` e uma página fora da lista e das rotas (a página `/conferir` diz isso).

### 13.7 A cifra pós-quântica (etapa PQ; DEC-P113, 02/01/2027; ainda sem desenho nem código)
**O risco.** O texto de um documento usa uma cifra simétrica de 256 bits (§13.3), que um computador quântico não ameaça na prática. O ponto fraco é a **entrega das chaves**, feita com X25519: um computador quântico
grande a quebraria. Quem copiar hoje os envelopes e as entregas poderia abri-los no futuro.

**A direção.**
- A caixa para uma pessoa (§13.3) passa a ser híbrida, com X25519 e ML-KEM-768 juntos. Quem quiser abrir precisa quebrar os dois. O candidato é o X-Wing, cuja entrega tem 1.120 bytes, contra 32 de hoje.
- O fio ao vivo (o Noise da X13-5) recebe a mesma troca.
- Os certificados dos aparelhos e da pessoa ganham a chave nova, com a passagem das contas que já existem. Um documento só fica protegido a partir de uma época nova.
- As assinaturas (Ed25519) ficam para depois. Elas só poderiam ser forjadas quando o computador existir, e nada do que se copia hoje serve para isso.
- O Argon2id e a senha não mudam.

**O que a etapa decide:** a biblioteca (licença, auditoria, tamanho no navegador), o que já está padronizado no dia, o custo num celular fraco, o que a banda estreita (§7.7) faz com entregas maiores. **Nenhum texto do site anuncia isso antes de uma
revisão de fora.**

---

## 14. Conhecimento offline (ZIM) e os ajudantes sem IA

### 14.1 ZIM (guia §5)
- **O leitor:** o `packages/zim` é um leitor nosso em TypeScript, feito pelo formato aberto do openZIM (o cabeçalho, as listas
  de endereços e de títulos, os grupos comprimidos em zstd ou xz). O `fzstd` é do mesmo autor do `fflate`, que já usamos; o
  decodificador de xz é a conferir.
- **Sem copiar:** ele lê o arquivo pedaço a pedaço. No navegador, pelo seletor de arquivo (o Chrome e o Edge lembram o arquivo
  do cartão ou do pendrive); no Motor, pelo caminho.
- **A busca:**
  - por título, em todo lugar;
  - por texto inteiro, no computador. O índice dos `.zim` é Xapian, que não roda bem no navegador, então o Motor usa um
    programa à parte (o `kiwix-serve` ou a `libzim`). A licença deles é GPL e pede que fiquem como programa separado: conferir
    na etapa.
- **Onde aparece:** a Biblioteca (abrir um `.zim` como livro de consulta), o Writer (pesquisar ao lado da cena), o
  Vernákula (dicionários), a ajuda e os NPCs (§14.2). Sempre com a origem: "do arquivo X, artigo Y".
- **Ideia:** publicar o acervo da Biblioteca também como `.zim`, para quem usa o Kiwix ler sem o Ekfrase (P12).

### 14.2 Os ajudantes sem IA (o nível 2 do §6 do guia)
- **O que é:** o `packages/regras`: regras "se… então…" e árvores de perguntas guardadas como dados (plugins de dados), com o
  "Por que isso?" (as regras que dispararam) e o registro do que foi feito.
- **Quem usa:**
  - o Assistente de Rede (§9);
  - a ajuda de cada app (as perguntas frequentes em árvore, mais a busca na ajuda e no ZIM);
  - os NPCs do castelo (as falas por período e por onde a pessoa esteve, na A3).
- **Não entram:** SLM, `llama.cpp`, MLC, nenhuma IA de borda (Alcy, 26/11). Árvores treinadas (J48) e lógica fuzzy ficam
  para quando um app pedir; nenhum dos de hoje pede.

---

## 15. O "pronto" (o checklist do §8 do guia, adaptado)

| Teste | Como se confere | Onde |
|---|---|---|
| Modo avião absoluto | com a rede desligada, o app abre, cria a identidade, faz a tarefa principal e guarda (Playwright com `setOffline` na web; o Motor sem rede) | `npm run conformidade` |
| Pendrive | A e B editam sem rede, trocam os pacotes nas duas direções e terminam iguais, sem perder nada | teste da `sincronia` + roteiro |
| Banda estreita | a sincronia completa num transporte simulado de 1,2 kbit/s, com 5 s de atraso e pacotes de 500 bytes | teste do `transporte` |
| Conhecimento estático | abre e busca um `.zim` de teste sem rede | teste do `zim` |
| Hardware restrito (relido sem IA) | os ajudantes (regras + ZIM) funcionam com a CPU limitada e sem rede | roteiro |
| Fricção e auditoria | a origem aparece; as ações críticas pedem confirmação; o "Por que isso?" existe | roteiro |
| Dependências | a varredura do §13.5 e as licenças | `npm run conformidade` |
| (nosso) Segurança | um leitor não escreve; um aparelho revogado não entra; o plugin na caixa não alcança a rede nem o IndexedDB | testes |
| (nosso) Migração | os dados de antes (os arquivos congelados de cada versão) abrem iguais depois | testes |

O `npm run conformidade` nasce na X3 e cresce a cada etapa. Uma etapa só é dada como pronta com ele verde no que ela toca.

---

## 16. As etapas (um PR cada, contra o `main`)
A ordem do Alcy: (1) o núcleo e cada app em Yjs e plugins; (2) o núcleo offline; (3) tudo para baixar, com as atualizações.

| Etapa | O quê | Pronto quando | Modelo |
|---|---|---|---|
| **Parte 1: o núcleo e os apps (tudo funciona no site)** | | | |
| **X1** (**feita em 26/11**) | `packages/identidade`: chaves, aparelhos, certificados, assinar, cifrar, a chave de documento por época, o kit de recuperação, o cofre com senha (ainda sem tela) | testes com vetores conhecidos; o teste da recuperação | Opus, Extra High |
| **X2** (**feita em 26/11**: a ponte e as telas) | a conta e as chaves na ponte (`chaves/*`, o login que não revela a senha, a troca das contas de hoje no próximo login), a tela "Seus aparelhos" e o kit | `tests/ponte.test.ts`; uma conta antiga entra e troca; "esqueci a senha" + kit abre o cofre | Opus, Extra High |
| **X3** (**feita em 27/11**) | `packages/sincronia`: `Documento`, armazéns (IndexedDB, memória, a interface do SQLite), envelopes assinados, bases, histórico, presença, o líder por aparelho; o `npm run conformidade` | a bateria comum de armazéns; dois "aparelhos" em memória convergem; abas juntas | Opus, alto |
| **X4** (**feita em 27/11**; `blobs/*` ficou para quando um app precisar) | `packages/transporte` (`aparelho`, `ponte`, `pacote`) + as rotas `docs/*` e `blobs/*` na ponte + a tela "Rede e aparelhos" (o estado) + a especificação `docs/protocolo/` com casos | o teste do pendrive; o de banda estreita; o contrato da ponte | Opus, alto |
| **X5** (**feita em 28/11 e 02/12**) | `packages/motor`: mensagens, serviços, donos, permissões, pedidos, eventos; os manifestos dos apps; plugins de dados; a caixa; o catálogo assinado; a tela "Plugins" | um plugin na caixa não alcança a rede nem o site; um pedido sem permissão é recusado | Opus, alto |
| **XP** (**feita em 02/12**; DEC-P082) | o portal no repositório público (§13.6): a varredura de segredos, o repositório novo sem histórico (ou o espelho ampliado), a montagem conferível, o `manifesto.json` assinado a cada publicação e o `npm run conferir-site` com a página "Conferir este site" | o site montado do público dá os mesmos bytes do `ekfrase.com`; um arquivo trocado no site faz o `conferir-site` acusar; a varredura não acha segredo | Opus, alto |
| **X6** (**feita em 02/12**: parte 1 e X6b) | o Maker no núcleo: o mundo sincroniza por envelopes; compartilhar um mundo; os cursores no mapa; os mundos da nuvem migrados | os mundos antigos abrem iguais; dois navegadores editam o mesmo mundo | Opus, alto |
| **X7** (**feita em 03/12**, DEC-P083: as quatro partes do `docs/notas/PLANO.md` §10.4, o `packages/notas`, o app `ekfrase.com/notas/`, o Notas no Writer e sentar no castelo com a janela do Notas) | o Notas no núcleo (se a P3 for sim: a N1 e a N2 do `docs/notas/PLANO.md` refeitas sobre o núcleo) | o "pronto" do plano do Notas | Opus, alto |
| **X8** (**feita em 04/12**: desenhada em 03/12, `docs/writer/PLANO.md` §14; respondida em 04/12, DEC-P084; as três partes, X8-1 a X8-3, em 04/12) | o Writer: os dados no Yjs (a migração do §12, o `y-codemirror.next`, as versões; web, computador e Writer OS) | a migração com os arquivos congelados; dois aparelhos que escreveram sem rede se juntam sem duplicar e sem perder nada (o primeiro que volta migra, o outro põe por cima); `npm run teclado` | Opus, Extra High |
| **X9** (**feita em 07/12**: X9-1 a X9-4; DEC-P089) | o Writer: escrever junto (§12.3) | duas pessoas na mesma cena; o leitor não escreve; o capítulo fechado não chega a quem não pode | Opus, alto |
| **X10** (**feita em 07/12**) | a Biblioteca, o castelo e a conta (as leituras, as anotações, o `pessoal`; o castelo pelos manifestos) | as anotações de antes estão lá | Sonnet, médio (com este plano à mão) |
| **AP** (desenhada em 23/12; a AP-1 feita em 24/12, a AP-2 a AP-7b em 25/12: a AP acabou) | apagar e trocar um documento na base (§6.8, `docs/protocolo/ciclo/`): os envelopes fim, volta e ciente, a lixeira de 48 h, o conflito pelo retrato, a cópia do coautor, a ponte com os órfãos; o Notas, o Writer e o Maker passam a usar; o que se repete nos apps vai para a base (`docs/revisao/repetido-nos-apps.md`) | os casos de `ciclo/casos.json`; três aparelhos na memória (um apaga, um escreveu sem internet, um só lê): nada some e só o que escreveu pergunta; a história apagada sai da estante e do passeio | Opus, Extra High (AP-1 e AP-5); Opus, alto (as outras) |
| **Parte 2: o núcleo offline (Fase 1 da Rede Ekfrase: X12 → X13 → X14, com Writer, Notas e Maker na rede local)** | | | |
| **X12** (em cinco partes, §11.8) | o Motor desktop v0 (`sistema/motor`, da casca do Writer): os pacotes dos apps, o castelo offline, o gerenciador, as atualizações dos pacotes; o Writer dentro; os instaladores pelo público | instala sem internet a partir de uma pasta; o castelo mostra só os instalados; a atualização de um app chega e volta se falhar | Opus, alto |
| **X13** (em doze partes, §11.9) | o Servidor Ekfrase (`sistema/servidor`): o contrato da ponte que os apps usam + `docs/*` + WebSocket + os apps; dentro do Motor e sozinho; **+ descritor de nó (`docs/protocolo/nos/`) e papel `guarda` no protocolo (§20.2)** | `tests/ponte.test.ts` passa contra a ponte e, no que ele oferece (§11.9), contra ele | Opus, alto |
| **PQ** (02/01/2027, DEC-P113; **antes da X13-9b**) | a cifra pós-quântica (§13.7): a caixa híbrida, as chaves dos aparelhos e da pessoa, uma época nova por documento, o fio ao vivo | uma conta antiga passa sem perder nada; casos em JSON, nos dois servidores | Opus, Extra High |
| **X14** | o Assistente de Rede (§9) + `packages/regras` | os caminhos 1, 2 e 3 em duas máquinas virtuais (CI do público) e no notebook do Alcy; o 4 com prints | Opus, alto |
| **X15** | o WebRTC | dois navegadores se falam, com a apresentação pela ponte e, na rede local, pelo servidor | Opus, alto |
| **Parte 3: tudo para baixar** | | | |
| **X16** (em parte feita pela M1, M2 e M3, 30 e 31/12/2026: a sincronia, as atualizações e o Gravador por pendrive) | falta o pendrive "El Paquete" com tudo dentro (os apps, os livros, a Wikipédia), as atualizações vindas do servidor da rede e o "Só quando eu mandar" | o começo 100% sem internet a partir do pendrive | Opus, alto (as partes de página podem ir em Sonnet, médio) |
| **X17** | o ZIM (§14.1) | o teste de conhecimento estático | Opus, alto |
| **X18** | o Reticulum/LXMF (§7.8) + correio por rádio (só texto, guardar e passar adiante) + guia de nó repetidor LoRa/Yggdrasil/LibreMesh | duas máquinas trocam um pacote pelo Reticulum; com rádio, se houver | Opus, alto |
| **Parte 4: a Rede Ekfrase (05/12/2026, §20, DEC-P085 a P088)** | | | |
| **X19** | contatos por consentimento (código de uso único, licença assinada em `docs/protocolo/contatos/`, bloquear) + **Correio Ekfrase e conversa ao vivo** (texto, fotos, áudios; mesmo espaço, dois ritmos) + caixa de entrada nos nós | ninguém recebe mensagem sem licença assinada; dois contatos trocam mensagens e áudios pela ponte e pela rede local | Opus, Extra High |
| **X19b** | **MLS** (RFC 9420) nas conversas e correio (sigilo das mensagens antigas) + revisão de segurança | vazar uma chave atual não abre o histórico antigo; revisão de segurança verde | Opus, Extra High |
| **X20** | o `blobs/*` endereçado pelo conteúdo (§20.2: árvore de Merkle SHA-256, pedaços de 16 KiB) + **enxame fechado** para os arquivos privados do que é criado nos apps (as imagens de uma história, os anexos de um trabalho, os materiais de uma turma) | pedaço vale igual venha de onde vier e é conferido pelo hash; não-membro não baixa nem abre | Opus, alto |
| **X21** | arquivos públicos por torrent (**WebTorrent** + BitTorrent v2): materiais abertos e os livros da Biblioteca | download de múltiplos pares no navegador e no computador, só quando marcado como público | Opus, alto |
| **X22** | os **nós da comunidade**: papel `guarda` (§20.2); um Servidor Ekfrase guarda espaços de quem pedir; `ekfrase.com` vira só mais um guarda | espaços sincronizam entre nós comunitários sem depender do `ekfrase.com` | Opus, alto |
| **X23** | achar pares sem servidor central (`libp2p` ou `Hyperswarm`) + relés comunitários (STUN/TURN próprios) | dois nós atrás de CGNAT se acham e sincronizam usando relé da comunidade | Opus, alto |
| **X24** | a **Página pública** (blocos prontos, sem código da pessoa) servida do computador dela: pacote assinado servido pelo Motor (ligação de saída ao relé, caixa isolada, limite de visitas, horário de funcionamento, botão "fechar agora"); cópia opcional em nós amigos; ponte opcional `ekfrase.com/p/<endereço>` | o notebook serve a página só no horário escolhido sem abrir porta; o portal pode tirar uma página do ar sem tirar a rede | Opus, alto |
| **X25** | **o castelo compartilhado, só no Desktop** (rede local ou servidor da comunidade): andar e ver quem está lá (só canal de presença; conversas por perto só entre contatos ou grupo; depois salas e eventos) | duas pessoas se veem no pátio via Servidor Ekfrase; posição nunca vira documento | Opus, alto |

**Observações:**
- A **X11** (Vernákula) saiu do roteiro atual em 05/12/2026 (DEC-P085) e volta quando o Vernákula voltar ao site; o débito das escolas nas tabelas da ponte fica congelado junto. A Fase 1 da Rede passa a ser **X12 → X13 → X14**, com Writer, Notas e Maker como primeiros casos na rede local.
- App de celular, avisos em segundo plano (UnifiedPush no Android; aviso vazio no iPhone) e chamadas de voz/vídeo (WebRTC com relés da comunidade) ficam numa fase própria depois da Fase 4.
- A X17 não depende das outras e pode vir antes, se você quiser.
- Depois da X2 e da X4, a revisão de segurança (a R2 crescida), em Opus, Extra High.
- **Efeito no resto do `COMECAR.md`:**
  - a arte do castelo parou em 02/01/2027 (DEC-P110);
  - a N1 do Notas é refeita sobre o núcleo na X7 (a P3 foi sim);
  - o Books (L) virou parte da Biblioteca em 02/01/2027, e nasce no núcleo;
  - o C5 entrou aqui.

---

## 17. Riscos e respostas

| Risco | Resposta |
|---|---|
| O tamanho: 18 etapas é muito para uma pessoa com IA | cada etapa entrega algo que funciona sozinho; o site nunca fica quebrado no meio; dá para parar em qualquer ponto com ganho |
| A Hostinger com muitas consultas | consultas curtas só quando há mais alguém no documento; um líder por aparelho; medir na X4; um VPS se precisar (P6) |
| A senha esquecida apagar textos (pela cifra de ponta a ponta) | o kit, os outros aparelhos e avisos claros (P1) |
| Permissões num CRDT (dois administradores ao mesmo tempo) | uma regra fixa e simples (o dono vence), com revisões; é assunto ainda pesquisado (Ink & Switch, "Keyhive"), então o desenho fica simples de propósito |
| A mistura estranha de um texto escrito muito tempo sem rede | a versão de antes guardada e o aviso (§6.5) |
| Migrar o Writer errado | as regras do §12.1, os arquivos congelados, os 30 dias de cópia e a bateria de testes que já existe |
| O navegador da rede local sem HTTPS | o `@noble` no lugar do `crypto.subtle`; sem service worker ali (funciona só na rede), e a tela diz isso |
| O firewall e a rede "Pública" do Windows | o Assistente detecta e mostra onde clicar; prints na etapa |
| O Bluetooth PAN muda entre as versões do Windows | conferir com prints na X14; se não der, o pendrive |
| Licenças (o ZIM em GPL, o Reticulum) | programas à parte; conferir antes de cada etapa |
| O desempenho do Yjs num romance grande | um documento por cena; base periódica; medir com um romance de 150 mil palavras |
| Dependências novas | poucas e conferidas (licença, manutenção, sem telemetria), na trava do `package-lock` |
| Um aparelho roubado guarda a chave de cifrar da pessoa, e as entregas de chave vão para ela (X1) | **decidido na X2 (§5.6):** a chave da pessoa não mora em aparelho nenhum; a chave de caixa tem gerações tiradas da semente (uma nova a cada revogação, entregue só aos que ficam; o kit refaz todas); a guarda dividida para o "confirme no outro aparelho", apagada ao revogar |
| O Argon2id do `@noble/hashes` ficou fora da auditoria dele (X1) | os vetores do RFC 9106 e a conferência com o `sodium` do PHP no teste; um Argon2id em WebAssembly ou nativo dá o mesmo resultado |

---

## 18. As decisões (gravadas no `DECISOES.md` em 26/11, já com as respostas do §19)
- **DEC-P076 — A arquitetura do núcleo:**
  - local-first, com o Yjs como único CRDT;
  - documentos cifrados de ponta a ponta;
  - os servidores como caixas postais cegas;
  - os pacotes `identidade`, `sincronia`, `transporte`, `motor`, `regras` e `zim`;
  - nenhuma IA de borda (só o nível 2 do §6 do guia).
- **DEC-P077 — Identidade por chaves:** a pessoa e os aparelhos, a conta como cofre, o login que não revela a senha e o kit de
  recuperação.
- **DEC-P078 — Transporte por adaptadores com detecção:**
  - agora, a ponte por consultas curtas;
  - o Servidor Ekfrase na rede local e no servidor próprio;
  - o pendrive;
  - o Reticulum por último.
- **DEC-P079 — Plugins:**
  - três tipos;
  - a caixa sem rede e as permissões;
  - a assinatura e o catálogo assinado;
  - os apps também com manifesto.
- **DEC-P080 — O Assistente de Rede:** Wi-Fi, servidor da rede, cabo e Bluetooth; parear por QR ou código; os ajudantes sem
  IA.
- **DEC-P081 — O Motor desktop nasce da casca do Writer**, e o Writer OS é o Motor em modo OS.

(A DEC-P075 está reservada para o Notas, no plano dele.)

---

## 19. As perguntas para o Alcy (cada uma com a minha recomendação)
**Respostas do Alcy (26/11/2026): todas as recomendações.** P1 (a) cifra para todos, com o kit e avisos; P2 sim; P3
sim (o Notas é o piloto, X7); P4 (a) mistura e guarda a versão de antes; P5 (a); P6 (a) a ponte agora; P7 (a) sem STUN
público; P8 sim; P9 sim (o Writer no computador vira o Motor); P10 (a) uma senha ao abrir; P11 sim; P12 a Wikipédia e o
Wikcionário em português, e o acervo em `.zim` depois da X17; P13 sim (Mac e celular só pelo site).

- **P1. A cifra e a senha esquecida.** Com a cifra de ponta a ponta, nem a Ekfrase lê os seus textos. Mas, se a pessoa
  esquecer a senha **e** não tiver o kit de recuperação **e** não tiver outro aparelho aberto, os textos cifrados se perdem:
  a Ekfrase não consegue devolver. Opções:
  - (a) cifra para todos, com o kit e avisos claros (**recomendo**);
  - (b) cifra só para quem ligar;
  - (c) sem cifra de ponta a ponta, como hoje.
- **P2.** Depois de migrar e cifrar, apagar do servidor a cópia antiga sem cifra (a do Writer e a do Maker) 30 dias depois?
  **Recomendo sim**: senão, a cifra não protege os textos antigos.
- **P3.** O Notas como o primeiro app feito no núcleo novo? A N1 do plano dele passaria a esperar as etapas X1 a X5.
  **Recomendo sim**: assim ele não é feito duas vezes.
- **P4.** Duas pessoas (ou dois aparelhos seus) escreveram muito na mesma cena sem se ver. O Ekfrase:
  - (a) mistura as duas e guarda a versão de antes, com um aviso (**recomendo**);
  - (b) faz como hoje (uma vira cópia de conflito)?
- **P5.** Ao conectar pela rede local:
  - (a) liga o caminho, e cada documento só vai para quem foi convidado nele (**recomendo**);
  - (b) cria também uma "pasta da rede", que todos da rede veem sozinhos (o que for posto nela)?

  Dá para fazer as duas: o caminho sempre, e a pasta da rede como opção ao ligar o servidor.
- **P6.** Colaboração ao vivo pela internet:
  - (a) ficar com a ponte da Hostinger (de graça, 1 a 3 s de atraso) (**recomendo agora**);
  - (b) pagar um VPS pequeno (na faixa de R$ 25 a 60 por mês, a conferir) para ficar na hora?
- **P7.** O WebRTC pela internet precisa de um servidor "STUN", e os gratuitos são do Google e afins (eles só veem o endereço
  IP).
  - (a) usar só na rede local e pela ponte (**recomendo**);
  - (b) ligar os públicos como opção nos ajustes?
- **P8.** Plugins de outras pessoas: no começo, só os da Ekfrase e os de dados (**recomendo**); os de código de terceiros
  depois, com o aviso "não conferido pela Ekfrase"?
- **P9.** O Writer no computador vira o Motor? Seria um instalador com o castelo e os apps; quem baixa o Writer recebe o Motor
  com o Writer já instalado (**recomendo**). Ou continua existindo um instalador só do Writer?
- **P10.** O Motor no computador:
  - (a) uma senha para todos os apps, pedida ao abrir, como o Writer hoje (**recomendo**);
  - (b) abrir direto, com a chave guardada pelo Windows ou pelo Linux, e a senha como opção?
- **P11.** O rádio LoRa (Reticulum) no fim da fila, com a compra de dois rádios de teste só nessa hora (uns R$ 100 a 200 cada,
  a conferir)? **Recomendo sim.**
- **P12.** ZIM:
  - quais arquivos interessam primeiro (a Wikipédia em português, o Wikcionário, livros técnicos)?
  - e publicar o acervo da Biblioteca também como `.zim`?

  **Recomendo** a Wikipédia e o Wikcionário em português, e sim ao acervo em `.zim`, depois da X17.
- **P13.** Mac e celular: por enquanto, só o site (a PWA, que já instala no celular), sem app de Mac (o certificado da Apple
  custa US$ 99 por ano) nem app de loja? **Recomendo sim.**

---

## 20. A Rede Ekfrase: a visão de médio e longo prazo (05/12/2026; DEC-P085 a P088)

Consolida a proposta e as respostas do Alcy em `docs/REDE.md` (§8 e §9 prevalecem), ampliando a arquitetura sem desfazer o que já foi construído nas etapas X1 a X8.

### 20.1 O que a visão acrescenta (e o limite honesto)
Sobre a fundação já construída (Yjs local-first, Ed25519/X25519, envelopes cifrados de ponta a ponta, transportes múltiplos e site conferível pela XP), entram cinco pilares:
1. **A rede sem dono:** nós da comunidade guardando e repassando envelopes sem conseguir ler; o `ekfrase.com` vira apenas mais um nó, dispensável (mesmo se um dia houver servidores próprios de uma eventual entidade Ekfrase).
2. **O correio e a conversa ao vivo com consentimento mútuo:** sem diretório nem busca de pessoas; cada conversa exige aprovação prévia por código e licença assinada.
3. **Os arquivos de pessoa para pessoa:** enxame fechado entre membros para arquivos privados; torrent público apenas quando marcado como público.
4. **A Página pública com horário de funcionamento:** servida do próprio computador pelo Motor, com o portal oficial opcionalmente servindo apenas de ponte.
5. **O castelo compartilhado, no Desktop:** andar pelo castelo e encontrar outras pessoas (somente presença; interação limitada pela DEC-P074).

**Limite honesto:** uma página da web no navegador não consegue receber conexões de fora como servidor. Tudo o que exige nó ligado (rede local, página pessoal, guardar para os outros, rádio) é papel do **Motor desktop** (X12) ou de um servidor pequeno (VPS, Raspberry Pi). **O site é a porta de entrada; o computador é a casa.**

### 20.2 Regras permanentes desde já
1. **Identidade é chave, nunca conta de site:** nada novo pode amarrar recursos a número de conta ou e-mail. Nenhum app escreve `ekfrase.com` fixo no código (endereços vêm de configuração/lista de servidores).
2. **Papel `guarda` na lista de membros (X13/X22):** além de `dono`, `editor` e `leitor`, um nó pode receber o papel **`guarda`**, autorizado pelo dono a guardar e repassar os envelopes cifrados do espaço **sem as chaves de leitura**. No protocolo desde a X13-7 (`docs/protocolo/membros/README.md` §10): não é um papel de membro, é uma entrada à parte da lista, e o nó nunca recebe chave.
3. **Descritor de nó assinado (X13, `docs/protocolo/nos/`):** documento pequeno assinado pela chave do nó indicando endereço, caminhos disponíveis (rede local, internet, Reticulum), serviços (guardar, página pública, repassar, sinalizar) e **horário de funcionamento**.
4. **`blobs/*` endereçado pelo conteúdo (X20):** arquivo cortado em pedaços de 16 KiB com SHA-256 em árvore de Merkle (compatível com BitTorrent v2 nos arquivos públicos). Arquivo privado é cifrado **antes** de cortar.
5. **Envelopes autossuficientes (DTN):** nada no protocolo depende de conversa síncrona de ida e volta nem de os dois lados estarem ligados ao mesmo tempo; quando chegarem correio e rádio, o envelope ganha classe de prioridade (`mensagem > sincronia mínima > resto`) e validade.
6. **Consentimento como licença assinada (`docs/protocolo/contatos/`, revisão Opus Extra High):** sem diretório nem busca (à moda do ICQ antes da busca aberta, e exigindo aprovação mútua por código de uso único). Todo nó recusa guardar mensagens sem a licença assinada do destinatário antes de ocupar espaço; bloquear = revogar a licença. Grupos/escolas podem apresentar membros entre si.
7. **Presença separada de documentos:** posição no castelo, "está digitando" e cursores nunca entram no histórico de envelopes.
8. **Registro de riscos e separação:**
   - A chave minisign que assina os apps é um ponto de confiança (não de disponibilidade); sua sucessão futura fica ligada ao `docs/explicado/`.
   - Servidores não leem conteúdo, mas veem quem é membro de qual espaço (explicado na tela de segurança e Privacidade); ocultar remetente/metadados vem depois.
   - Protocolo separado do portal: o `ekfrase.com` pode remover uma página ou conteúdo sob ordem legal sem conseguir derrubar a rede.

### 20.3 O computador como servidor seguro e arquivos P2P
- **Computador servindo sem abrir porta (X13/X24):** o Motor nunca abre porta para a internet; ele abre conexão de saída para um relé (comunitário ou da Ekfrase) e atende visitas por ali (na rede local, só quando a pessoa ligar). Serve **apenas** o que foi publicado (pacote assinado e envelopes cifrados), numa caixa isolada sem acesso ao restante do disco, com limite de visitas por segundo, horário de funcionamento e botão "fechar agora".
- **Páginas pessoais fora do horário:** opção de "deixar nós amigos guardarem uma cópia", desligada por padrão (P6); ponte opcional `ekfrase.com/p/<endereço>` para quem não tem o Ekfrase (P7).
- **Enxame fechado (privado) vs WebTorrent (público):**
  - Material privado (as imagens de uma história, os anexos de um trabalho): espaço em que **só o dono convida**; arquivos cifrados com a chave do espaço; os computadores dos membros trocam pedaços estilo torrent **somente** com quem prova pela chave que é membro. Limite honesto: quem vê uma imagem pode copiá-la; o protocolo garante que o link vazado não abre nada e repassar pelo Ekfrase exige autorização do dono.
  - Arquivo explicitamente marcado como público (X21): usa WebTorrent + BitTorrent v2 para baixar de vários pares.

### 20.4 Correio Ekfrase e conversa ao vivo (X19 e X19b)
- **Mesmo espaço, dois ritmos de tela:** a conversa é um espaço de duas pessoas ou grupo pequeno sincronizado pelos mesmos envelopes (1 a 3 s pela ponte; na hora na rede local; entregue pela caixa do guarda quando alguém está desligado). O Correio Ekfrase e a conversa ao vivo (texto, fotos, áudios) compartilham essa mesma base (**X19**, web e computador).
- **MLS (RFC 9420) na X19b:** sigilo das mensagens antigas caso uma chave vaze, com revisão de segurança em Opus Extra High antes de se apresentar como alternativa completa a mensageiros com sigilo futuro.
- **Celular e chamadas (depois da Fase 4):** app de celular, avisos em segundo plano (**UnifiedPush** no Android sem Google; no iPhone, aviso vazio sem conteúdo por limite da Apple) e chamadas de voz/vídeo (WebRTC com relés TURN da comunidade) ficam em fase própria após a Fase 4.

### 20.5 Tecnologias (escolhas e exclusões)
- **Usar:** Ed25519/X25519 + HPKE + XChaCha20-Poly1305 (`@noble`), Yjs, `ts-mls` (conferir maturidade na X19b), WebRTC com `coturn` próprio/comunitário, `libp2p` ou `Hyperswarm` (decidir na X23; o transporte `par` já abstrai o fio de bytes), WebTorrent (MIT) + BitTorrent v2 só para público, Reticulum + LXMF (como programa à parte por restrição de licença), Yggdrasil e OpenWrt/LibreMesh em guias comunitários, Meshtastic opcional só para texto curto.
- **Não usar:** IPFS como base (lento, DHT vaza quem guarda o quê), Hypercore (duplicaria o modelo de sincronia), Matrix/Nostr/e-mail como base (Nostr é público; Matrix/e-mail aceitam desconhecidos sem consentimento), feed por algoritmo ou contagem pública de curtidas (cada grupo tem mural cronológico).

### 20.6 As fases da Rede Ekfrase
- **Fase 0 (05–06/12/2026 — feita):** Vernákula adiado (`rede-ekfrase-vernakula-adiado`), decisões DEC-P085 a P088, atualização deste documento (§16 e §20), página pública `/futuro` ("Para onde vamos") e guia `docs/SERVIDOR.md` no repositório público.
- **Fase 1 — A rede local (sem depender de internet):** **X12** (Motor desktop v0) → **X13** (Servidor Ekfrase + descritor de nó + papel `guarda`) → **X14** (Assistente de Rede), validados primeiro com **Writer, Notas e Maker**.
- **Fase 2 — Contatos e correio:** **X19** (consentimento + Correio Ekfrase + conversa ao vivo) → **X19b** (MLS).
- **Fase 3 — Arquivos P2P:** **X20** (`blobs/*` + enxame fechado) → **X15** (WebRTC) → **X21** (WebTorrent público).
- **Fase 4 — A rede sem dono:** **X22** (nós da comunidade com papel `guarda`) → **X23** (descoberta sem servidor central + relés comunitários) → **X24** (páginas pessoais com horário).
- **Fase 5 — Rádio:** **X18** (Reticulum/LXMF + correio por rádio + guia de repetidores/redes comunitárias).
- **Fase 6 — O castelo compartilhado, no Desktop:** **X25**.
- **Em paralelo / depois:** **X17** (ZIM offline, a qualquer momento), **X9** e **X10** (seguem no roteiro), volta do Vernákula (**X11**) quando retomado, app de celular e chamadas após a Fase 4.
