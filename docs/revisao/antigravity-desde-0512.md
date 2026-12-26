# Revisão do que o Antigravity/Gemini fez de 05/12 a 09/12/2026

Pedido do Alcy (09/12/2026): revisar tudo o que o Antigravity (e o Gemini 4 Neon por ele) gravou desde sábado. A primeira
olhada, no WIP `controle-arquivos-nuvem` (`00d6242`), achou erros que custariam dados: textos e mundos que paravam de
sincronizar sem aviso, um arquivo "só neste aparelho" que subia no primeiro envio, um bloco colado em componentes errados
que nem compilava. Por isso, cada bloco abaixo é lido de verdade, linha por linha, como as revisões R2c e R2e.

**Como fazer cada bloco (um chat por bloco):** ramo `revisao-antigravity`; ler o diff do commit (`git show <c>`) e o que ele
toca em volta; procurar o que quebra (dados que se perdem ou vazam, segurança, contrato da ponte, regras do `CLAUDE.md`:
texto no código, licença, CSP, 360 px, tokens); rodar os testes do que o bloco toca. **Não consertar no chat da revisão:**
escrever os achados neste arquivo (sério / médio / baixo, com arquivo:linha e o conserto proposto), e no fim do bloco um
prompt de conserto no `COMECAR.md`. Os consertos saem depois, um PR por conserto, a partir do `main`.

Já no ar no site: tudo menos o `controle-arquivos-nuvem` (esse está num ramo, sem PR; o prompt dele está no `COMECAR.md`
daquele ramo, seção "EM ANDAMENTO", e espera esta revisão).

## Os blocos, por ordem de risco

| Bloco | Commits | O quê | Modelo |
|---|---|---|---|
| **RA-1** | `e84c31d` (+ o desenho `31836a7`, `78f7a28`) | X9-1: membros `v: 2`, escopos por capítulo, árvore HKDF das chaves, ponte 0.22.0 (`0008-membros-escopos.sql`, `Membros.php`, `Sincronia.php`). Cifra e contrato: o mais perigoso | Opus, **Extra High** |
| **RA-2** | `fcfddfb` | X9-2: o núcleo colaborativo do Writer (formato 2, `docAnterior`, épocas, convites, comentários, conversa) | Opus alto |
| **RA-3** | `e163903`, `943a33e`, `45c21fd` | Writer/casca 0.3.5 e 0.3.6: recuperar aparelho revogado (reassinar tudo), **"Manter conectado" com cookies guardados** (`Conta.php::entrar`, `motor/cookies.ts`), local-first ao sair (`copiarNucleoParaV1`), relógio RTC; castelo (chapéu, pele) | Opus alto |
| **RA-4** | `af904fa`, `3882b94` | X9-3 e X9-4: as telas de compartilhar, convite, cursores, comentários, sugestões, conversa, alterações | Opus alto |
| **RA-5** | `1d7cf7c` | X10: Biblioteca (`leitura`) e castelo (`pessoal`) no núcleo, com a migração do inventário | Opus alto |
| **RA-6** | `949f2f6`, `656ea30`, `b00271a`, `5ef2b99`, `7d42773`, `7eb6c38` | Writer OS 0.3.2 e 0.3.3: abertura travada, tela Carregando, Reiniciar no Writer OS, VPN | Sonnet alto |
| **RA-7** | `98b5012`, `d7458ee`, `33caf6d`, `dde439b` | Rede Ekfrase (decisões, ARQUITETURA §20, `/futuro`, guia do servidor) e as trocas em massa nos textos (travessões, ponto e vírgula, a grafia da marca): conferir se não mudou sentido, texto do Alcy, nem o que é dele no `DECISOES.md` | Sonnet médio |

Depois dos blocos: os consertos (prompts no `COMECAR.md`) e então o `controle-arquivos-nuvem`.

## Achados

### RA-1 (09/12/2026): X9-1, membros `v: 2`, escopos, árvore HKDF e ponte 0.22.0

Lido: `git show e84c31d` inteiro (`membros.ts`, `porteiro.ts`, `documento.ts`, `ponte.ts`, `Membros.php`, `Sincronia.php`,
`0008-membros-escopos.sql`) e o PLANO §15.1, §15.2, §15.7 e §15.8 (`31836a7`, `78f7a28`). Testes: `membros`,
`membros-conformidade`, `sincronia` e `transporte` verdes (75); `EKFRASE_TESTE_PONTE=1` no `ponte.test.ts`: 163 de 163.

**Nenhum achado sério.** Ninguém de fora da lista lê nada, e a ponte filtra direito o que cada membro vê. Os três médios
são da cifra, que o PLANO §15.2 promete como segunda barreira (pendrive, par, servidor invadido), e de um texto que pode
parar de subir sem aviso.

**Conferido e certo:** a `v: 1` (Maker) não mudou (os casos congelados passam); a v1 e a v2 não se misturam numa lista
(`regra`); as derivações HKDF não se cruzam (sais diferentes para escopo e documento; `:abertos:` e `:cap:<tag>:` no
`info`); o capítulo fechado não sai de `K_abertos` e quem tem `*` não o deriva (`preencherChaveiro` pula a época fechada);
o `aceita` só vale com os mesmos `escopos` do convite e só entrega a si as chaves a que tem direito; `sai`, `epoca` e
`escopo` só entregam a quem pode receber; o `sair` só pelo próprio membro; o `Membros.php` segue as mesmas regras do
`membros.ts` (`aplicar`, `escopoDoDoc`, `podeVerDoc`, `podeEscreverDoc`); `docs/mudancas` anda o cursor por cima do que
filtrou; `docs/base` exige `FAZEM_BASE`; a migração usa a mesma sintaxe da 0007; licença nos arquivos novos.

#### Médios

**RA-1/M1: tirar escopo não troca a chave.** `packages/sincronia/src/membros.ts:723-737` (`papel`) e `:943-948`
(`precisaNovaEpoca`). Quando o dono diminui os escopos de alguém (de `*` para alguns capítulos, ou tira um capítulo
fechado), a entrada `papel` não abre época nova e nada avisa que precisa. A pessoa continua com `K_abertos` (ou
`K_cap_fechado`) da época de agora e decifra tudo o que for escrito depois nesses escopos até a próxima troca. A ponte
filtra (os escopos novos vão para `doc_membros`), mas a cifra não segura. O PLANO §15.2 diz que o "tirar alguém de um
capítulo fechado" passa por uma entrada `escopo`; o caso "perdeu o `*`" não está em lugar nenhum.
*Conserto:* uma função `rotacoesPendentes(estado)` (ou `precisaNovaEpoca` ampliada) que compare os escopos de cada membro
com os que ele já teve e diga o que falta trocar: época global quando perdeu `*`, `capa`, `plan` ou um capítulo aberto;
entrada `escopo` (`fechado: true`, época nova) quando perdeu um capítulo fechado. O `mudarEscopos` da X9-2 encadeia a troca
logo depois do `papel`. Testes em `tests/membros.test.ts` e uma linha no README §6.
**Consertado em 10/12** (ramo `conserto-ra1-m1`): `rotacoesPendentes(estado)` em `membros.ts` (a entrega da época vigente que o membro
já não poderia receber pede época global ou `escopo` fechada; a saída por `sair` conta como global); no Writer, o `#trocarChaves` é o
mesmo no `mudarEscopos` e no `#completar`, que refaz a troca que falhou (a nota do RA-2 abaixo). README §6.2; testes "RA-1/M1" em
`tests/membros.test.ts` e `tests/writer-x9.test.ts`.

**RA-1/M2: depois de um `sair`, fechar um capítulo apaga o aviso de trocar a chave.** `membros.ts:763-769` e `:943-948`.
O `sair` grava a saída em `atual + 1` e o `precisaNovaEpoca` compara com `estado.atual`, que conta também as épocas das
entradas `escopo`. Se o dono fechar ou abrir um capítulo antes de algum aparelho dele abrir a época nova, o
`precisaNovaEpoca` passa a dizer `false` e a época global nunca é trocada: quem saiu continua com o `K_abertos` vigente
(a capa, o planejamento e todos os capítulos abertos).
*Conserto:* `precisaNovaEpoca` pergunta se existe época **global** (`epocasGlobais`) maior ou igual à `epoca` de cada
saída. Teste: `sair` → `escopo` → `precisaNovaEpoca === true`.
**Consertado em 10/12** (ramo `conserto-ra1-m2`): o `precisaNovaEpoca` compara a época de cada saída com a última época global
(`epocasGlobais`), não com o `atual`; o `rotacoesPendentes` e o `#completar` do Writer herdam. README §6.2; teste "RA-1/M2" em
`tests/membros.test.ts` (`sair` → fechar → reabrir: continua `true`; só a `epoca` atende).

**RA-1/M3: a mudança grande de um escritor ou comentador nunca sobe, sem aviso.** `packages/transporte/src/ponte.ts:473-480`,
`packages/transporte/src/sincronizador.ts:121-125` e `ponte/src/Sincronia.php:962` (`FAZEM_BASE`). A atualização maior que
o `pedaco` da ponte (1 MiB por padrão; menos, se o `max_allowed_packet` da Hostinger for pequeno) vira um pedido de base.
O escritor e o comentador não fazem base (R2e A4, e desde a 0.22.0 também na ponte), então `fazerBase` devolve `null` e
o envelope fica parado a cada volta, sem nada na tela. Como o Yjs espera os números de cada aparelho em sequência, as
mudanças seguintes daquele aparelho no mesmo documento também ficam presas nos aparelhos dos outros. É raro (colar um
capítulo inteiro de uma vez), mas é o tipo de "parar de sincronizar sem aviso" que esta revisão procura.
*Conserto:* deixar a atualização grande subir em pedaços pela mesma rota das bases, como `tipo: atualizacao` (a ponte
confere o papel com `podeEscreverDoc`, não `FAZEM_BASE`), com teste no `ponte.test.ts`; e, até lá, um aviso na
`Nuvem` ("uma mudança grande não subiu") em vez do silêncio.
**Consertado em 10/12** (ramo `conserto-ra1-m3`, ponte 0.23.0): `docs/base` aceita `tipo: "atualizacao"` (papéis de `COMENTAM`;
o envelope passa pela trava do `docs/enviar` e fica em `doc_envelopes` com `bytes` vazio e a coluna nova `partes`, migração
`0009-atualizacao-em-pedacos.sql`; os pedaços continuam em `doc_base_pedacos`, a faxina e o trânsito não os tocam, o `apagar`
do documento os leva). `docs/mudancas` devolve a linha sem `b` e a `TransportePonte` baixa os pedaços e entrega na ordem. O app
tenta a base primeiro e, sem ela, sobe a própria mudança; se a ponte recusa (a de antes responde `sem-permissao`), o progresso
conta `naoSubiram` e a `Nuvem` do Writer mostra "Uma mudança grande não subiu…" (`writer.erro.grande-nao-subiu`). README do
transporte §5.1, §5.4 e §5.6; testes "RA-1/M3" em `tests/transporte.test.ts` e `tests/ponte.test.ts`. Os outros apps (Notas,
Maker, Biblioteca) também sobem e baixam a mudança grande, mas ainda não mostram o aviso.

#### Baixos

**RA-1/B1: quem perdeu um capítulo ainda escreve nele na época antiga.** `membros.ts:898-931` (`fechadoNaEpoca`,
`papelNoDoc`). O fechado é conferido na época do envelope; quem tem `*` e ficou fora de um capítulo que fechou em `e2`
ainda tem `K_cap(tag, e1)` e pode mandar mudanças em `e1`, que os autorizados aceitam e juntam por cima da base nova. A
ponte barra (usa os escopos de agora); pelo par e pelo pendrive passa. É o mesmo limite do README §6 para ex-membro, mas
lá e no PLANO §15.8 só se fala de ex-membro. *Conserto:* escrever o limite no README §6 e no PLANO §15.8 já; quando vier o
marco de saída da X13, cobrir também o fechar capítulo.
**Escrito em 10/12** (ramo `conserto-ra1-b1`): o limite no `docs/protocolo/membros/README.md` §7 (o do ex-membro estava lá,
não no §6), com uma linha na regra do `escopo` (§6.2), e no PLANO §15.8.
**Consertado em 26/12** (X13-6, ramo `x13-6-marco`, ponte 0.26.0): o marco da saída (`docs/protocolo/membros/README.md` §8) diz até onde vale a cadeia de cada
aparelho de quem saiu ou ficou de fora de um capítulo fechado. O que passa dele é recusado pelo app, pela ponte e pelo Servidor Ekfrase, em qualquer época e por
qualquer caminho. Casos em `casos-marco.json`.

**RA-1/B2: escopos ilegíveis viram acesso total.** `ponte/src/Sincronia.php:330-340` (`lerListaJson`), usado em
`espaco()` e `aparelhoNoEspaco()`. `NULL` ou JSON estragado em `doc_membros.escopos` vira `null`, que é o "acesso
amplo" da v1: num espaço v2 esse membro veria e escreveria tudo, até capítulo fechado. Hoje só o `Membros.php` grava a
coluna, sempre com lista. *Conserto:* guardar a versão da lista em `doc_espacos` (ou ler a entrada 1 do `doc_registro`) e,
na v2, tratar `NULL` ou estragado como `[]`; teste no `ponte.test.ts`.
**Consertado em 10/12** (ramo `conserto-ra1-b2`, ponte 0.23.1): a coluna `doc_espacos.lista_v` (gravada pela entrada 1; a migração
`0010-versao-da-lista.sql` lê a das listas que já existiam), `Docs::escoposDoMembro` (acesso amplo só na `v: 1`; na `v: 2` ou sem
lista, `[]`) e, do mesmo jeito, `escopos_fechados` estragado fecha todos os capítulos (`fechadosDoEspaco`). Teste "RA-1/B2" no
`ponte.test.ts` (sem o conserto, o membro com `NULL` via os três documentos).

**RA-1/B3: a tag `p` cai no planejamento.** `membros.ts:302-316` e `Sincronia.php:343-364`. `c.p.<uuid>` é sempre
`plan`; os comentários de um capítulo de tag `p` (`k.p.<uuid>` é `cap:p`) iriam para o escopo errado. O app sorteia 16
caracteres hex (nunca `p`), mas o protocolo aceita qualquer `[a-z0-9_-]{1,28}`. *Conserto:* tag = `^[0-9a-f]{16}$` no TS,
no PHP e no README, com caso congelado.
**Consertado em 10/12, junto com o B4** (ramo `conserto-ra1-b3-b4`, ponte 0.23.2): tag `^[0-9a-f]{16}$` no `membros.ts` da sincronia
(`TAG_DE_CAPITULO`), no `escopoDoDoc` dos dois lados, no PHP e no Writer (`TAG_CAPITULO` e os documentos em `itens.ts`); casos
congelados em `casos-v2.json` (as recusadas novas e `escoposDosDocs`, conferido também no PHP).

**RA-1/B4: `escopos` aceita qualquer texto.** `membros.ts:237` e `:246`; `Membros.php` (`escoposValidos`). Passa `abertos`,
`cap:`, `x*y`. Não abre nada a mais hoje, mas o contrato fica frouxo. *Conserto:* só `*`, `capa`, `plan` e `cap:<tag>`.
**Consertado em 10/12, junto com o B3** (ramo `conserto-ra1-b3-b4`): escopos de membro só `*`, `capa`, `plan` e `cap:<tag>`; os das
chaves entregues, só `abertos`, `capa`, `plan` e `cap:<tag>` (TS, PHP, `normalizarEscopos` do Writer e README §6.1). Testes "RA-1/B3 e
B4" no `ponte.test.ts` e as recusadas novas na conformidade.

**RA-1/B5: o comentador só não escreve no texto se o app abrir o documento do jeito certo.** `membros.ts:916-931` e
`packages/sincronia/src/documento.ts:104` e `:245` (`papeisQueEscrevem`). O `papelNoDoc` devolve `comentador` também em `cena` e
`capitulo`; quem barra é o conjunto passado ao abrir. Um app que abrir um documento de texto com `PAPEIS_QUE_COMENTAM` por
engano deixa o comentador escrever no texto (a ponte barra; o par e o pendrive não). *Conserto:* no `papelNoDoc`,
comentador fora de `c.*` vira `leitor`, como já acontece com o escritor restrito na capa. O RA-2 confere o uso.
**Consertado em 10/12** (ramo `conserto-ra1-b5`): o `papelNoDoc` devolve `leitor` ao comentador fora dos `c.*` (README §6.4), e o
Writer decide abrir a conversa pelo papel nela (`c.<historia>`), não pelo da capa (`#docsDaHistoria`). Teste "RA-1/B5" no
`membros.test.ts` (a cena aberta com `PAPEIS_QUE_COMENTAM`: o comentador não escreve, e a mudança dele é recusada).

**RA-1/B6: `docs/fronteira` e `docs/presenca` sem `LIMIT`.** `Sincronia.php:846` e `:1141`. O `SELECT DISTINCT doc …
ORDER BY doc` agora lê todos os documentos do espaço a cada página; com centenas de cenas e consulta a cada 2 s, pesa na
Hostinger. *Conserto:* filtrar pelo prefixo na própria consulta (ou um `LIMIT` maior com o `depois` no último lido).
**Consertado em 10/12** (ramo `conserto-ra1-b6`, ponte 0.23.3): `Sincronia::filtroDeVisao` é o `podeVerDoc` em SQL (`REGEXP` na
coluna `doc`, `ascii_bin`; a tag no `SUBSTRING(doc, 3, 16)`); a fronteira pega os nomes por `GROUP BY doc ORDER BY doc LIMIT
FRONTEIRA_DOCS + 1` em `doc_envelopes` e `doc_bases` (com `UNION`), e a presença usa `LIMIT PRESENCA_LISTA`; o `podeVerDoc` do PHP
ficou como segunda trava. Teste "RA-1/B6" no `ponte.test.ts` (500 documentos de capítulo fechado antes dos do membro restrito; os
casos da borda do `escopoDoDoc`, como maiúscula e tag que não é hex; a presença).

**RA-1/B7: o desenho se contradiz.** PLANO §15.1 diz que o escritor "não muda ficha", e a tabela do §15.2 deixa o escritor
com `*` escrever no `historia`, onde a `ficha` mora; o código segue a tabela (`membros.ts:339-347`). E o esqueleto dos
capítulos no `historia` (`ordem`, `tag`, `fechado`), lido por todos com `K_capa`, conta quantos capítulos fechados existem e
onde ficam, enquanto o §15.2 promete o capítulo fechado "escondido de vez". *Conserto:* o Alcy decide (o Yjs não separa por
campo: para o escritor não mudar a ficha, ela precisa de outro documento; o esqueleto pode deixar os fechados de fora). O
RA-2 confere o que a X9-2 fez.
**O Alcy decidiu em 10/12:** (1) acesso a capítulos (um, vários ou todos, dados um por um ou de uma vez) faz **coautor**: escreve
nos capítulos e **não** muda a ficha. Acesso **à história inteira** (tudo o que ela tem e terá) faz um **administrador**: os
mesmos poderes de quem criou, inclusive convidar, mudar papéis e tirar pessoas. Os nomes dos papéis podem mudar para ficar claro.
(2) Os capítulos fechados **podem** sair da lista que todos veem; **o autor escolhe** (uma opção do dono). O desenho (o escritor
com `*` vira `leitor` no `historia`, o papel novo que assina na lista de membros, o esqueleto sem os fechados) e o RA-4/B2 vão
para um chat de planejamento (prompt no `COMECAR.md`).
**Planejado em 20/12** (ramo `plano-ra1-b7`): `docs/writer/PLANO.md` §15.13, com o RA-4/B2 e o `caps` do RA-4/M2; espera as
respostas do Alcy no §15.13.9; os consertos são as partes B7-1 a B7-4 (`COMECAR.md`).
**Consertado em 23 e 24/12/2026** (ramos `b7-protocolo`, `b7-ponte`, `b7-nucleo` e `b7-telas`; ponte 0.24.1, casca 0.3.23): o coautor
não escreve mais no `historia`, onde a ficha mora; o administrador cuida da história; e o capítulo fechado pode sair do esqueleto
(PLANO §15.13.10 a §15.13.13). Sobra um limite, escrito no §15.13.12: nos envelopes antigos que ficam no servidor, quem entra depois
ainda acha, com ferramenta, a tag e a ordem de um capítulo que já esteve aberto.

### RA-2, parte 1 (09/12/2026): X9-2, o núcleo colaborativo do Writer

Lido: `git show fcfddfb` de `membros.ts`, `comentarios.ts`, `itens.ts` e `leitor.ts` (do Writer), e em `escrita-nucleo.ts`
(linhas de hoje, depois da X9-3 e da 0.3.5/0.3.6) as permissões e a lista (841-1027), o observador da história (1171-1205),
o `#abrirDoc` (1233-1278), o `#mudar` e o `#exigirEscritaFicha` (2042-2056), o `moverCenaPara` (2460-2568), o
`compartilhar` e o `#reconciliarFormato2` (3324-3571), as operações de membros (3683-4007), os comentários e a conversa
(4011-4311). Testes: `writer-x9` e `writer-x8` verdes (22).

**Lido na parte 2 (abaixo):** `#tocarResumo` (783-836), `#sincronizarSubdocs` e `#abrirPlanDoc`/`#abrirCapDoc` (1100-1145),
`#ondeEsta` (1301-1348), `#docsDaHistoria` e `#paraReceberNaHistoria` (1411-1507: o que cada um recebe), `restaurar` (2059-2143),
`apagarHistoria`, `criarCapitulo`, `apagarCapitulo` e `#gravarCenaNova` no formato 2 (2193-2420), `resumoCompartilhamento`,
`capitulosComEscopo` e `membros` (3574-3682), `alteracoes` e a presença (4315-4488), o ramo `formato: 2` do `leitor.ts` e o
que o `tests/writer-x9.test.ts` cobre de fato.

**Três sérios, todos de texto que some sem aviso.** Nenhum deixa alguém de fora ler alguma coisa.

#### Sérios

**RA-2/S1: compartilhar copia o texto velho e apaga na ponte o que outro aparelho do dono escreveu.**
**Consertado em 09/12** (ramo `conserto-ra2-s1`): antes de copiar, o `compartilhar` baixa a história em dia (`#visitarHistoria(['baixar'])`,
com o porteiro da história do RA-3/M2); sem conseguir, `sem-rede` antes de escrever a lista, e nada muda. Os docs da época 0 saem só
deste aparelho; da ponte, 30 dias depois (`meta.compartilhadaEm`): o `#limparAnteriores`, chamado no fim do `#reconciliarFormato2` do
dono, apaga lá cada `docAnterior` e marca o item (no S1 era `meta.anterioresLimpos`; o S2 passou a marca para cada item, `_anteriorLimpo`). O `docAnterior` fica
no item, então um aparelho do dono que volta depois disso ainda reconcilia o que tem no próprio armazém. Testes "RA-2/S1" em `writer-x9`
(o celular escreve e cria uma cena, sobe e some; o notebook compartilha sem ter recebido → o texto e a cena nova estão lá, nada foi
apagado na ponte, e só depois de 30 dias saem os dois docs antigos; sem caminho para baixar → `sem-rede`, a lista e a ponte iguais); os
dois falhavam antes. O teste da X9-2 que exigia os docs antigos fora da ponte logo depois passou a exigir o contrário.
`packages/writer-nucleo/src/nucleo/escrita-nucleo.ts:3372-3505`. O `compartilhar` copia o texto que **este** aparelho tem de
cada cena (3433-3465) sem baixar nada antes (não há `'baixar'` no caminho), sobe com `#visitarHistoria(['subir'])` sem olhar a
resposta (3498-3500) e logo apaga os documentos antigos no armazém e **na ponte** (`apagarDoc`, 3501-3505). Caso: o dono
escreve no notebook, dá Sair (sobe e apaga do aparelho); no celular, que ainda não recebeu, compartilha a história. O texto do
notebook só existia na ponte e foi apagado: perdido de vez. A reconciliação (`#reconciliarFormato2`) só salva o aparelho que
ainda tem os pedaços antigos no próprio armazém.
*Conserto:* antes de copiar, `#esperarEmDia(h.espaco, docs, ['baixar'])` tem de dar certo (senão `sem-rede`, e nada muda); não
apagar na ponte no `compartilhar`: os documentos da época 0 saem só na limpeza dos 30 dias (como na X8, `conferirParaLimpar`),
para que qualquer aparelho do dono possa reconciliar. Teste: dois aparelhos do dono, B escreve e sobe, A compartilha sem ter
recebido → o texto de B está na cena (ou numa cópia de conflito).

**RA-2/S2: mover uma cena para outro capítulo apaga na ponte o texto e os comentários que ainda não chegaram.**
**Consertado em 09/12** (ramo `conserto-ra2-s2`): o `moverCenaPara` baixa em dia a cena e os comentários antes (o `#visitarHistoria`
ganhou a lista `quais`; sem conseguir, `sem-rede`, e nada muda). O item novo guarda `docAnterior`, `_tAnterior` e `_anteriorEm`. O
`#reconciliarFormato2` vale para qualquer membro (os chamadores perderam o "só o dono"), aceita o `docAnterior` do formato 2 e, por cena
(`#reconciliarCena`), leva o texto (só com permissão de escrever; senão o antigo fica no aparelho) e os fios e respostas que faltam
(`#copiarFios`, o mesmo do mover); o antigo só sai do aparelho quando tudo entrou, e um pedido no meio da reconciliação faz outra volta
(`reconciliarDeNovo`). Na ponte, o antigo sai 30 dias depois pelo `#limparAnteriores` (agora por item, com `_anteriorLimpo`), ou **na
hora** se alguém deixa de ver a cena com a mudança (`#alguemDeixaDeVer`: um membro, um convite aberto, ou quem entrar com `*` quando o
destino é fechado), que é o que o PLANO §15 promete ao esconder uma cena. Mover de novo antes da limpeza guarda o antigo em
`_anterioresVelhos`. Testes "RA-2/S2" em `writer-x9` (a escritora escreve e comenta sem internet, a dona move: ao voltar, o texto e o
comentário estão nas duas, sem cópia de conflito e sem comentário dobrado; o que subiu e não chegou à dona: sem caminho, `sem-rede` e a
cena no lugar; com caminho, move com o texto e o comentário; para um capítulo fechado, o antigo sai da ponte na hora); os dois falhavam
antes. Limite: quem escreveu sem internet numa cena que foi para um capítulo que essa pessoa não vê não tem onde pôr o texto; ele fica no
aparelho dela, sem aviso.
`escrita-nucleo.ts:2460-2565`. No formato 2, mudar de capítulo copia o texto que este aparelho tem para um documento novo e
apaga o antigo no armazém e na ponte (2555-2557), sem baixar antes e sem `docAnterior` (o que o `compartilhar` tem). O que
outro membro (ou outro aparelho do dono) escreveu naquela cena e ainda não chegou se perde, e quem estava escrevendo sem
internet passa a mandar para um documento apagado. Os comentários só são copiados se já estão no armazém (2503), mas são
apagados na ponte de todo jeito (2562-2563).
*Conserto:* baixar em dia a cena e os comentários antes (senão recusar com `sem-rede`); guardar `docAnterior` no item novo e
reconciliar para qualquer autor que ainda tenha pedaços do antigo (não só o dono); apagar o antigo na ponte só depois (limpeza
adiada). Teste: dois membros, um escreve sem internet, o outro move a cena; ao voltar, o texto está lá.

**RA-2/S3: cena, personagem ou ideia criados sem internet no formato antigo somem depois do compartilhar.**
**Consertado em 09/12** (ramo `conserto-ra2-s3`): o `#levarMapasX8`, no começo de cada volta do `#reconciliarFormato2` de um aparelho do
dono, leva toda entrada dos mapas `cenas`, `personagens`, `ideias` e `capitulos` (o capítulo sem `doc`) do `historia` para o
planejamento ou para o capítulo certo e a tira dali; o capítulo ganha tag e documento, e a cena vai com o documento dela como
`docAnterior` (o texto vem pelo `#reconciliarCena` no aparelho que o tem). O observador da história chama a reconciliação quando chega
entrada nesses mapas. A tag e os ids dos documentos novos saem do id do item (`tagDerivadaDeCapitulo`, `uuidDerivado` em `itens.ts`):
os dois aparelhos do dono que levam a mesma entrada ao mesmo tempo chegam aos mesmos documentos. Teste "RA-2/S3" em `writer-x9` (o
celular cria sem internet uma cena solta, uma no Cap 1, um capítulo com cena, um personagem e uma ideia; o notebook compartilha; o
celular volta → tudo nos dois, com o texto, nada dobrado, e os mapas da X8 do `historia` vazios); falhava antes. Limite que fica (já
dito no achado): a mudança num item que já existia (título, resumo, estado) caiu num mapa apagado, e o Yjs a descarta; o texto dela volta
pelo `docAnterior`.
`escrita-nucleo.ts:3483-3485` (o `clear()` dos mapas da história), `:1186-1203` (o observador) e `:3511-3571` (a reconciliação).
Outro aparelho do dono, sem internet e sem saber que a história virou `formato: 2`, cria uma cena (ou personagem, ideia,
capítulo) nos mapas da X8 do documento `historia`. A entrada nova sobrevive ao `clear()` (o Yjs junta), mas no formato 2 ninguém
lê esses mapas: a cena some da árvore e o texto dela fica num documento que ninguém aponta. Uma mudança em item que já existia
(título, resumo, estado) cai dentro de um mapa apagado e se perde. O comentário do `#reconciliarFormato2` promete tratar "mapas
X8", mas só trata o texto das cenas que já tinham `docAnterior`.
*Conserto:* no `#reconciliarFormato2` (e quando chegam mudanças de fora no `historia` em formato 2), levar para o planejamento
ou para o capítulo certo toda entrada viva que aparecer nos mapas `cenas`, `personagens`, `ideias` e `capitulos` antigos (a cena
com o documento dela como `docAnterior`) e então tirá-la dali. Teste: B cria uma cena sem internet, A compartilha, B volta → a
cena aparece com o texto.

#### Médios

**RA-2/M1: o autor de um comentário, resposta ou mensagem é um campo que qualquer membro escreve.**
`packages/writer-nucleo/src/nucleo/comentarios.ts:108-168` (`lerFio`, `lerFios`, `lerMensagens`) e `escrita-nucleo.ts:4080-4092`,
`:4116`, `:4274`. O `autor` vem do próprio `Y.Map`. Quem pode escrever no documento de comentários (o comentador, por exemplo)
pode, com um app mexido, pôr um comentário "do dono", mudar o texto de um comentário de outra pessoa, apagá-lo ou marcar uma
sugestão como "aceita". As travas de `resolverComentario`, `recusarSugestao`, `apagarComentario` e `apagarMensagem` (4132, 4197,
4214, 4290) só valem no app. O envelope que trouxe cada mudança é assinado pelo aparelho, então dá para saber quem escreveu.
*Conserto:* ao ler, conferir o `autor` (e quem mudou `texto`/`estado`/`apagado`) com a pessoa do aparelho que assinou o envelope
(o `clientID` do Yjs de cada mudança → o aparelho, como o `agruparAlteracoes` já faz com os registros); o que não confere aparece
como "não confere" e não conta. Conferir antes se o PLANO §15.4 já aceitou esse limite; se aceitou, só escrever no README §6.
**Consertado em 10/12** (ramo `conserto-ra2-m1`): o PLANO §15.4 aceitava que o comentador escreve no documento, mas prometia
"toda mudança assinada e atribuída", então o conserto vale. Em vez do `clientID` (quem grava a cópia, quando a cena muda de
capítulo, é outra pessoa), cada fio, resposta e mensagem leva o **selo** do aparelho de quem escreveu (certificado e assinatura,
contexto `writer-comentario`), e cada estado e lápide, o de quem mudou (`comentarios.ts`: `selar`, `quemSelou`, `lerFio`,
`lerFios`, `lerMensagens`; README de membros §6.6). O que não confere vem com `autor` vazio e `confere: false` (as telas mostram
"Autor não confere" e nenhum botão de autor); o estado volta a `aberto`; a lápide é ignorada. O `#copiarFios` copia campo a campo,
com os selos. Teste "RA-2/M1" no `writer-x9` (comentário "da Ana" com selo copiado, texto trocado, `aceita` e lápide falsos, selo
de estado de outro fio, resposta e mensagem falsas; mover a cena mantém tudo conferindo).

**RA-2/M2: Sair da história sem internet apaga o que não subiu e não sai da lista.** `escrita-nucleo.ts:3972-4006`. Com
`rede`, o `sairDaHistoria` segue: apaga os documentos do aparelho sem conferir se as mudanças desta pessoa subiram (o escritor
perde o que escreveu por último) e não grava o `sair`: a pessoa continua na lista, recebe as chaves das épocas novas e o dono a
vê como membro.
*Conserto:* antes de apagar, `#esperarEmDia(..., ['subir'])`; com `rede`, recusar (`sem-rede`) e deixar o app avisar, ou guardar
o `sair` pendente e gravá-lo na próxima volta da internet. Teste em `writer-x9`.
**Consertado em 11/12** (ramo `conserto-ra2-m2`): **recusar**, e não guardar o `sair` para depois (com o `sair` pendente a pessoa
continuaria membro, recebendo as chaves novas, sem saber, e o aparelho teria de guardar a história até lá). Quem ainda é membro
só sai com a nuvem respondendo: o `sairDaHistoria` carrega a lista, pergunta à nuvem (sem resposta, `sem-rede` na hora), espera
o que a pessoa escreveu subir (`#visitarHistoria(…, ['subir'])`; o leitor pula, não tem o que subir), grava o `sair` (a `rede`
agora é `sem-rede`) e só então apaga; em qualquer falha, nada muda, nem a lista nem o aparelho. Quem o dono já tirou (`fora`) sai
sem rede. As três telas (Estante, História, Compartilhar) dizem o porquê (`writer.historia.sair-sem-rede`). Testes "RA-2/M2" no
`writer-x9` (sem internet; a nuvem que responde sem o caminho dos envelopes; a lista que cai no `sair`; o `fora` sem rede).

#### Baixos

**RA-2/B1: Alterações atribuem ao dono o que veio de aparelho fora da lista.** `membros.ts:438` (`?? o.dono`). Um aparelho que
ainda não está nos `aparelhos` da ponte (o aparelho novo de um membro, aceito pelo porteiro da conta) aparece como o dono.
*Conserto:* usar também o porteiro da conta para os aparelhos da própria pessoa e, se ainda não souber, "desconhecido".
**Consertado em 11/12** (ramo `conserto-ra2-b1`): o `agruparAlteracoes` recebe a pessoa do aparelho (`eu`) e o porteiro da conta
(`conta`) no lugar do `dono`: primeiro os certificados da lista, depois o porteiro da conta, que só vale para um aparelho da própria
pessoa (um aparelho de outra pessoa que ele conhecesse não conta); o resto sai com `desconhecido: true` e `pessoa` vazia, um grupo
por aparelho, e a tela mostra "Aparelho desconhecido" (`writer.alteracoes.desconhecido`). Testes "RA-2/B1" no `writer-x9` (a
função com a lista, o porteiro da conta e aparelhos estranhos, lida pela dona e pelo membro; no núcleo, o aparelho novo do Caio,
só no porteiro da conta, escreve e o aparelho de antes dele vê como do Caio).

**RA-2/B2: compartilhar interrompido deixa documentos soltos.** `escrita-nucleo.ts:3397-3486`. O planejamento e os capítulos
recebem ids sorteados, e o `meta.planejamento` só é gravado no fim; se o app cai no meio, a próxima tentativa sorteia outros e
os primeiros ficam no armazém e na ponte para sempre. Não perde texto (os mapas da X8 continuam lá). *Conserto:* gravar no
`meta` uma marca `preparando` com os ids escolhidos e reaproveitá-los.
**Consertado em 11/12** (ramo `conserto-ra2-b2`): antes de nascer qualquer documento, o `compartilhar` grava no `meta` da história
o `preparando` (o planejamento; a tag e o documento de cada capítulo; o documento de cada cena) e espera ele chegar ao armazém; a
próxima vez lê (`lerPreparo`, que deixa de fora o que não tem a forma certa) e reaproveita os ids que ainda servem
(`montarPreparo`: o capítulo que existe, a cena que continua no mesmo capítulo ou solta; o que entrou depois ganha id novo). As
versões do histórico já copiadas não se repetem (a mesma data e o mesmo motivo), e o que a vez de antes escolheu e não serve mais
(a cena que mudou de capítulo no meio) sai do aparelho e da nuvem. O `preparando` some junto com o `formato: 2`. Teste "RA-2/B2"
no `writer-x9` (a leitura das versões da 2ª cena falha; o app abre de novo, a 1ª cena sai do capítulo e o compartilhar termina:
uma tag só, só os documentos que a história usa, o histórico do mesmo tamanho; com o código de antes, 3 capítulos soltos).

#### O que o RA-1 pediu para conferir aqui

- **RA-1/B5:** o `PAPEIS_QUE_COMENTAM` só é passado aos documentos `c.*` (comentários, 4029; conversa, 4237); cena e capítulo
  abrem com o padrão. Certo hoje; o conserto do RA-1 continua valendo como segunda trava.
- **RA-1/B7:** confirmado. O app só deixa o dono e o editor com `*` mudar a ficha (`#exigirEscritaFicha`, 2051-2056), mas o porteiro
  deixa o escritor com `*` escrever no `historia`; e o esqueleto lido por todos guarda `tag`, `ordem` e `fechado` de cada capítulo
  (3476-3478, 3841), então quem está fora de um capítulo fechado sabe que ele existe e onde fica. O título e o resumo saem do
  esqueleto (3479-3480): isso está certo.
- **RA-1/M1:** o `mudarEscopos` da X9-2 já troca a chave ao tirar escopo (3784-3807), mas grava o `papel` antes e, se a troca
  falhar (`rede`), ninguém tenta de novo (o `#completar` só olha o `precisaNovaEpoca`). O conserto do M1 tem de ligar o
  `rotacoesPendentes` também no `#completar`.

### RA-2, parte 2 (09/12/2026): o resto da X9-2

Lido (linhas de hoje do `escrita-nucleo.ts`): `#tocarResumo` (783-828), `#abrirPlanDoc`/`#abrirCapDoc`/`#sincronizarSubdocs`/
`#observarSubdoc` (1100-1169), `#ondeEsta` (1301-1346), `#docDaCena` (1358-1376), `#docsDaHistoria` e `#paraReceberNaHistoria`
(1411-1505), `#podeVer`/`#papelEm` (854-868), `restaurar` (2059-2138), `apagarHistoria`, os capítulos e `#gravarCenaNova` (2193-2414),
`resumoCompartilhamento`, `capitulosComEscopo`, `identidadeDoAparelho` e `membros` (3574-3677), `#abrirDocComentarios` (4011-4030),
`alteracoes` e a presença (4315-4484), o `lerNucleo` em `formato: 2` (`leitor.ts:110-197`) e o `tests/writer-x9.test.ts` inteiro
pelos nomes e pelo caso do aparelho sem rede (653-754).

**Nenhum achado sério novo.** O RA-2 fica com os três sérios da parte 1 (S1 a S3), os dois médios e os baixos B1 a B5.

**Conferido e certo:** cada um recebe só o que pode ver (`#docsDaHistoria` filtra planejamento e capítulos por `#podeVer` e os
`c.*` por `PAPEIS_QUE_COMENTAM`; `#paraReceberNaHistoria` confere de novo, e o `#abrirDocComentarios` recusa o leitor); o
`#tocarResumo` e o `lerNucleo` pulam capítulo apagado ou que não chegou; o `#ondeEsta` não acha item em capítulo invisível; criar,
mover e apagar capítulo exigem dono ou editor com `*` (`#exigirEscritaFicha`), e o editor restrito só muda a ficha do próprio
capítulo; a cena nova vai para o documento certo, com a tag do capítulo no id; `membros()` só mostra o que a lista assinada já dá a
todo membro; a presença com restrição na história nunca diz a cena no documento `historia` e só anuncia a cena dentro do documento
do capítulo (cifrado com a chave dele); as Alterações só olham os documentos que a pessoa vê.

#### O que os testes não cobrem

O `writer-x9.test.ts` só passa pelo caminho feliz com todos ligados. **Nenhum teste** para: S1 (o aparelho do dono que compartilha
sem ter recebido o que outro aparelho subiu; o caso da linha 653 é o contrário, o aparelho sem rede que tinha tudo), S2 (mover cena
com outro membro escrevendo sem internet; o `moverCenaPara` da linha 1018 é com todos ligados), S3, M2 (`sairDaHistoria` sem
internet), `apagarHistoria`, `apagarCapitulo` e `restaurar` no `formato: 2`. Cada conserto traz o teste do seu caso.

#### Baixos

**RA-2/B3: quem perde um capítulo continua com ele no aparelho e no espelho `.md`.** `escrita-nucleo.ts:1135-1139`
(`#sincronizarSubdocs` só fecha o documento) e `leitor.ts:142-177` (o `lerNucleo` lê todo capítulo que tem pedaços no armazém, sem
olhar a lista). Quando o dono fecha um capítulo ou tira o escopo de alguém, o app esconde o capítulo, mas o documento dele, as
cenas e os comentários ficam no armazém, e na casca e no Writer OS o espelho `.md` segue escrevendo o capítulo (como estava) na
pasta. A pessoa já tinha lido aquilo, então não é vazamento novo; mas o app e o espelho ficam diferentes, e o PLANO §15.2 fala em
capítulo "escondido". *Conserto:* ao perder a vista de um capítulo, apagar do aparelho (só do armazém, nunca na ponte) o documento
dele, as cenas e os `c.*`; e o `lerNucleo` recebe a lista assinada (ou o `podeVerDoc`) e pula o que a pessoa não vê. Teste:
fechar um capítulo com a leitora dentro → nada dele no armazém nem no `.md`.
**Consertado em 12/12** (ramo `conserto-ra2-b3`): o `#sincronizarSubdocs` chama o `#esquecerSemVista`, que, para quem está na
lista com restrição (nunca o dono, quem está fora ou antes de a lista chegar), apaga do armazém do aparelho cada capítulo que a
pessoa não vê mais: o documento do capítulo primeiro, depois todo documento com a tag dele (as cenas e os `c.*`, achados pelo
`escopoDoDoc` no `armazem.documentos()`, então vale também para o capítulo que esta sessão nunca abriu); nada sai da ponte, e a
vista que volta baixa de novo. O `lerNucleo` não recebe a lista (o processo principal da casca não a tem): ele já pula o capítulo cujo
documento não está no armazém, e com o documento do capítulo saindo primeiro o espelho acompanha o app. Teste "RA-2/B3" no `writer-x9`
(o escritor com `*` com o app fechado quando o dono fecha o capítulo; a comentadora que perde o escopo com o app aberto; a que tem o
capítulo pelo nome não perde nada; a nuvem e o dono continuam com tudo; a vista devolvida baixa de novo).

**RA-2/B4: o editor restaura pela metade uma história que só o dono pode apagar.** `escrita-nucleo.ts:2063` e `:2085-2097`. O
`apagarHistoria` é só do dono (2196), mas o `restaurar` aceita o editor com `*` (`#exigirEscritaFicha`). O editor fora de um
capítulo fechado não abre o documento dele, então a ficha e as cenas desse capítulo continuam apagadas enquanto o esqueleto volta:
a história volta sem aquele capítulo, e o dono não sabe por quê. *Conserto:* restaurar história só pelo dono, como apagar.
**Consertado em 12/12** (ramo `conserto-ra2-b4`): o `restaurar('historias', …)` recusa quem não é o dono com o mesmo `so-dono` do
`apagarHistoria`, antes de mudar qualquer coisa (o capítulo e os outros itens seguem com o `#exigirEscritaFicha`). Teste "RA-2/B4"
no `writer-x9` (o editor com `*`, fora de um capítulo fechado, é recusado e nada volta; a dona restaura os dois capítulos e as cenas;
com o código de antes, o editor restaurava).

**RA-2/B5: sair de uma cena apaga a presença da árvore.** `apps/writer/src/Escrever.tsx:219` e `escrita-nucleo.ts:4413-4419`. A folha
e a árvore anunciam no mesmo `h.doc.presenca`; ao fechar a folha, o `anunciarPresenca(…, null)` limpa também a da árvore, e a pessoa
some para os outros até a próxima volta de 15 s da árvore. *Conserto:* ao fechar a folha, anunciar de novo `{ onde: 'arvore' }` (ou o
núcleo guardar quem anunciou e só limpar o que é da folha).
**Consertado em 12/12** (ramo `conserto-ra2-b5`): ao fechar, a folha anuncia `{ onde: 'arvore' }` (quem saiu ou foi tirado, `null`);
sair da história continua com o `soltarHistoria`/`ligarHistoria` do núcleo, que limpam tudo quando a tela nova não é dela. Achado
junto: o anúncio da cena que ainda procurava o documento do capítulo (`#ondeEsta`) quando a folha fechou punha a pessoa de volta na
cena; agora o `anunciarPresenca` conta as vezes (`anuncioVez`) e o atrasado não vale. Teste "RA-2/B5" no `writer-x9` (Ana fecha a
folha e o Caio a vê na árvore, fora da cena, sem a volta de 15 s; o anúncio atrasado não a traz de volta; o `soltarHistoria` a tira;
sem a guarda, o teste falha).

#### Notas para outros blocos

- **RA-1/B7:** além do esqueleto, o `registros` do documento `historia` (o que as Alterações de todos mostram) diz quando o dono
  mexeu nele, também ao criar ou fechar um capítulo que a pessoa não vê. Pouco, e vai junto com a decisão do B7.
- **RA-4** (as telas): conferir se a tela de Compartilhar mostra os `fechados` e os escopos de todos a quem não é dono (o `membros()`
  devolve; a lista já é de todo membro, mas a tela não precisa exibir).

### RA-3, parte 1 (09/12/2026): "Manter conectado", os cookies no cofre e a base depois da revogação

Lidos: `ponte/src/Conta.php` (o `entrar`), `packages/interface/src/Conta.tsx` e `chaves.ts`, `sistema/writer-os/casca/src/motor/cookies.ts`
e `rede.ts`, `src/writer/dados.ts`, `main.ts` e `os.ts`, e a parte da revogação em `packages/sincronia/src/documento.ts`
(`precisaBasePorRevogacao`) e `packages/writer-nucleo/src/nucleo/escrita-nucleo.ts` (`#reassinarSeRevogado`, `#emDia`,
`reassinarTudoParaAparelhoAtual`). A parte 1 foi interrompida pelo limite da sessão: nenhum sério até aqui; o resto foi lido na
parte 2 (abaixo).

O que está certo: os cookies só vão ao cofre se forem persistentes e não vencidos (o `ekfrase` do PHP, de sessão, fica de fora);
ficam cifrados no `cofre.segredo('cookies')`, separados por origem; ao abrir o cofre a sessão da rede é limpa antes de restaurar,
ao trancar é limpa depois de salvar, e ao trocar de servidor só os cookies da origem nova voltam. A volta da página no Writer OS
(`os.ts`) agora vem antes das redes e o `guardarPagina` não grava por cima do que ainda não voltou.

#### Médios

**RA-3/M1 (confirmado na parte 2, abaixo, com o caminho corrigido): a base "por revogação" roda sozinha, a cada abertura, antes de baixar.** `escrita-nucleo.ts:537`
(`#pronta`, na estante), `:1078` (abrir história) e `:1271` (abrir cena) chamam `#reassinarSeRevogado` sem esperar a rede, e o
`precisaBasePorRevogacao` (`documento.ts`) pede uma base nova sempre que não houver base de aparelho ativo cobrindo cada
`atualizacao` guardada do revogado. Dois riscos: (a) se o `retrato` deixa de fora os pedaços do revogado (o `#conferirRevogados`
os marca sem cobertura), a base nova nunca os cobre, o `temBaseAtivaLimpa` fica falso para sempre e cada abertura de cada
documento faz e sobe **uma base nova** (o banco cresce e a rede gasta à toa); (b) numa história compartilhada, todos os aparelhos
ativos com papel que faz base disparam a base ao mesmo tempo, ao abrir. *Conferir:* o que o `retrato` faz com os registros do
revogado; teste: revogar B, abrir a mesma cena em A três vezes → no máximo uma base nova. *Conserto provável:* fazer a base só
depois de baixar (`#esperarEmDia` em `baixar`), marcar no aparelho "já refiz a base deste documento depois da revogação X" e,
na história compartilhada, só o dono (ou o primeiro editor pela ordem dos membros) refaz.

#### Baixos

**RA-3/B1: a trava `restaurandoCookies` não segura os avisos de cookie.** `rede.ts:140-172`. O `cookies.on('changed')` do
Electron chega depois do `await` de `cookies.set` e de `clearStorageData`, quando a trava já voltou a `false`; então limpar e
restaurar disparam o `aoMudarCookie` e um salvamento 300 ms depois. Hoje não faz mal (salva o que acabou de restaurar, e o cofre
trancado não salva nada), mas a trava dá uma garantia que não existe. *Conserto:* tirar a trava e deixar o salvamento conferir
se a lista mudou, ou ignorar os avisos até um `setImmediate` depois do fim.
**Consertado em 12/12/2026** (ramo `conserto-ra3-b1`): sem a trava; os avisos passam todos, e as mexidas nos cookies (limpar,
restaurar, exportar) andam numa fila da `Rede`, com o "limpar e restaurar" numa vez só (`trocarCookies`, ao abrir o cofre e ao trocar
de servidor): o salvamento nunca lê a sessão vazia no meio (o que apagaria os cookies do cofre). E só grava se a lista mudou
(`cookiesParaGuardar` em `cookies.ts`; a lista sempre na mesma ordem). Teste "RA-3/B1" no `casca.test.ts`, com uma sessão que avisa
depois do `await`, como o Electron.

**RA-3/B2: a ponte só aceita `false` booleano para não lembrar.** `Conta.php:770`: `"false"`, `0` ou `null` lembram. A tela manda
booleano, então não afeta o app; outro cliente que mande `0` fica lembrado sem querer. *Conserto:* `filter_var(..., FILTER_VALIDATE_BOOLEAN, FILTER_NULL_ON_FAILURE)` com padrão `true`, e o caso no `tests/ponte.test.ts`.
**Consertado em 12/12/2026** (ramo `conserto-ra3-b2`, ponte 0.23.4): o `conta/entrar` lê o `lembrar` pelo `filter_var` com
`FILTER_NULL_ON_FAILURE`: `false`, `0`, `"0"`, `"false"`, `"off"`, `"no"`, `""` e `null` não lembram; sem o campo, ou com o que não é
sim nem não, lembra. Teste "RA-3/B2" no `ponte.test.ts`, valor por valor.

### RA-3, parte 2 (09/12/2026): a recuperação do revogado, o `#emDia`, o sair local-first, o transporte e o RTC

Lido: `ponte/src/Conta.php` (`Sessao::lembrar`, `esquecer`, `esquecerAparelho`, `restaurar`), `git show e163903` e `943a33e` de
`apps/writer/src/nucleo.ts` (`recuperarContaDeRevogado`, a revogação no `ligarDaConta`), `estado.ts` (`recuperarDeRevogado`,
`guardarCopiaLocalAoSair`, `garantirNucleoLocalPronto`, `comOsLocais`, `estadoDoNucleo`), `App.tsx`, `pedidos.ts`, `Nuvem.tsx` e
`Estante.tsx` (a faixa e o botão "Recuperar textos da nuvem"), `migracao.ts` (`jaMigrou`, `copiarNucleoParaV1`, `levarParaAConta`,
`baixarTudo`), `escrita-nucleo.ts` (`ligar` e o porteiro que conta os recusados, 440-467; `#pronta`, `#reassinarSeRevogado`,
`conferirRevogacoes`, `reassinarTudoParaAparelhoAtual`, 534-588; `#emDia` e `#esperarEmDia`, 1613-1680; `sincronizarTudo`,
1749-1770; `lerTudo`, 3243-3263; `aplicarRegistros` e `#aplicarHistoria`, 2988-3094), `membros.ts` (`PorteiroDaHistoria`),
`packages/sincronia/src/documento.ts` (`precisaBasePorRevogacao`, `fazerBase`, `#conferirRevogados`), `armazem.ts` (`retrato`,
`fronteiraDe`), `ponte/src/Sincronia.php` (a base nova que tira a de antes do mesmo aparelho, 1043-1058; a faxina, 214-220),
`packages/transporte/src/ponte.ts` e `index.ts` (o diff inteiro do progresso), os scripts do relógio (`ekfrase-dados.sh`,
`ekfrase-diagnostico.sh`, `20-ekfrase-hora`, `chrony.conf`, `rodar.sh`) e os nomes dos testes novos (`casca.test.ts`,
`writer-x8.test.ts`, `sincronia.test.ts` 588-621). O castelo (`45c21fd` e a parte do `943a33e` em `pessoas.ts`) é só arte do
boneco: sem dados nem rede, não foi lido linha a linha.

**Nenhum sério.** O RA-3 fica com três médios (M1, confirmado; M2 e M3, novos) e cinco baixos (B1 e B2 da parte 1; B3 a B5).
Nenhum perde texto sozinho hoje, mas o **M2 tem de sair antes dos consertos S1 e S2 do RA-2**, que dependem de "baixar em dia".

**Conferido e certo:**
- O `Sessao::esquecer()` apaga só a linha do `lembrancas` do seletor deste navegador e o cookie; não mexe no "lembrar" dos outros
  aparelhos da conta (isso é o `esquecerTodos`, só na troca de senha). Ao entrar sem "Manter conectado", ele também apaga o lembrar
  que este navegador tinha de uma entrada anterior: é o certo.
- O transporte (`ponte.ts`, 167 linhas): só embrulha o envio, o recebimento e a base num contador (`#enviando`, `#recebendo`,
  `ultimaVez`) com `try/finally`; a lógica de cada volta não mudou. O `progressoDaNuvem` e o `estadoDoNucleo` só mudam o indicador.
- A ponte recusa envelope de aparelho revogado (`Sincronia.php:505`), então o que um revogado tem lá é só de antes da revogação; a
  recuperação não sobe nada de fora.
- A recuperação não apaga nada do aparelho antes de reassinar e não perde texto de outro aparelho ativo que ainda não subiu: a base
  é um retrato a mais, não troca nada; o que o outro aparelho subir depois junta por cima (Yjs), e a ponte não apaga envelope coberto
  por base.
- O botão só aparece com conta e com `motivoEspera === 'aparelho-revogado'`, pede confirmação e só reassina as histórias **da
  pessoa** (`e.dono === this.pessoa`).
- O RTC: nada grava no relógio da placa (sem `rtcsync` no chrony, nenhum `hwclock`; o `/etc/adjtime` só muda na RAM), então o
  Windows do mesmo computador não sai da hora. A conta confere: o kernel lê o RTC como UTC, então `since_epoch ≈ agora` quer dizer
  placa em UTC e `≈ agora + fuso` quer dizer placa em hora local; o acerto no boot (`date -s @(agora + fuso)`) é o sinal certo para
  fuso negativo e positivo. A marca da máquina (`sha256` do DMI, 16 caracteres) não identifica a pessoa; o `.rtc-modo` guarda até
  20 máquinas e é escrito por `mktemp` + `mv`, sem seguir link. O diagnóstico roda como root (lê o `product_uuid`, como o
  `ekfrase-dados.sh`). O `makestep 1 -1` faz a hora pular sempre que errar mais de 1 s: aceitável num computador de escrever (o HLC
  do Writer não anda para trás).

#### Médios

**RA-3/M1 (confirmado): a base por revogação se repete a cada abertura, para sempre, quando a cadeia do revogado tem um buraco.**
**Consertado em 10/12, junto com o RA-5/S1** (ramo `conserto-ra5-s1`): o `precisaBasePorRevogacao` pede cobertura só dos envelopes do
revogado até a fronteira de agora (`retrato().fronteira`), que é o que uma base nova cobre; e a base sai do ajudante comum
`refazerBaseSeRevogado` (`packages/sincronia/src/base-por-revogacao.ts`), só depois de baixar. Teste "RA-3/M1" em `tests/sincronia.test.ts`
(o caso abaixo: três aberturas, uma base; o aparelho novo lê tudo; sem o conserto, três bases).
`packages/sincronia/src/documento.ts:321-353` (`precisaBasePorRevogacao`), `escrita-nucleo.ts:537`, `:1078`, `:1271`
(`#reassinarSeRevogado`) e `ponte/src/Sincronia.php:1043-1054`. O caminho real do buraco: a ponte guarda **uma base por documento e
por aparelho** e apaga os pedaços da anterior quando o mesmo aparelho faz outra. Se o aparelho R fez duas bases num documento
(mudança grande, compartilhar, mover cena, a própria base da revogação) e o aparelho B não baixou a primeira a tempo, B fica com a
cadeia de R furada para sempre (1, 3, 4, 5, sem o 2). Depois que R é revogado, as bases dele não cobrem mais (`fronteiraDe` as
tira), a fronteira de R para no buraco, e a base nova de B nunca cobre os envelopes de R acima dele: o `temBaseAtivaLimpa` fica
falso e cada abertura da estante, da história ou da cena em B (e em todo aparelho com papel que faz base) monta e sobe **uma base
inteira** do documento, que todos os outros aparelhos baixam em seguida. **Provado** com um teste provisório (R: atualização 1,
base 2, atualização 3, base 4, atualização 5; B recebe tudo menos a base 2; R revogado): 3 aberturas, 3 bases; o texto não se perde
(um aparelho novo lê tudo pela base de B). O teste provisório não ficou no repositório: o chat do conserto o refaz em `tests/sincronia.test.ts`
com o caso acima.
O que a parte 1 dizia e **não** se confirma: o banco não cresce (a base nova tira a de antes do mesmo aparelho; só a cadeia de B
anda um `seq` por abertura), e o risco (b), todos refazendo ao mesmo tempo, fica em no máximo uma base por aparelho quando não há
buraco (assim que chega a base de um aparelho ativo, os outros param). O gasto é de rede: o documento inteiro sobe e desce a cada
abertura.
*Conserto:* no `precisaBasePorRevogacao`, pedir cobertura só até onde a base nova consegue cobrir: para cada revogado, comparar com
o `retrato().fronteira` dele (o que está acima de um buraco que só uma base revogada preenchia nunca vai ser coberto; o estado já
está nos pedaços); se uma base ativa já cobre essa fronteira, não precisa. E fazer a base só depois de baixar
(`#esperarEmDia(..., ['baixar'])` curto, sem base se não ficou em dia), para não refazer com o que ainda vai chegar. Teste em
`tests/sincronia.test.ts`: o caso acima → no máximo uma base em três aberturas, e o aparelho novo lê o texto inteiro.

**RA-3/M2: o `#emDia` trata como revogado quem só é desconhecido, inclusive os aparelhos dos outros membros.**
**Consertado em 09/12** (ramo `conserto-ra3-m2`): o porteiro do espaço no `#emDia`, só `revogado` desiste, `desconhecido` espera, os
recusados pelo `aoRecusar` do `Documento` (só envelope recusado de verdade) e o `jaMigrou` só com `revogado`; os dois testes abaixo.
`escrita-nucleo.ts:1644-1656` (mudado no `943a33e`: de `!est.ok && est.erro === 'revogado'` para `!est.ok`), `:446-453` (o
porteiro que conta os recusados) e `migracao.ts:286`. Três coisas juntas:
1. O `#emDia` confere cada aparelho com `this.#d.porteiro`, o porteiro **da conta**, que só conhece os aparelhos da própria pessoa;
   os dos outros membros de uma história compartilhada só existem no `h.porteiro` (`PorteiroDaHistoria`, `:889`). Para o `#emDia`,
   todo aparelho de coautor é `desconhecido`.
2. Desde o `943a33e`, `desconhecido` conta como revogado: um documento que já está no aparelho e só falta o que um coautor (ou um
   aparelho novo da própria pessoa, que este ainda não conhece) mandou é dado como **em dia**; um que não está no aparelho faz a
   espera desistir na hora ("falha rápida") em vez de esperar.
3. O `#recusados` não conta envelopes recusados: conta toda consulta ao porteiro que não deu `ok`, inclusive as do próprio `#emDia`
   (`:1648`) e as do `PorteiroDaHistoria` (que pergunta à conta antes de desistir). A condição `recusados.desconhecido > 0` do
   `soRevogados` e do `jaMigrou` se cumpre sozinha.
Hoje isso não perde texto: quem pede "baixar em dia" numa história é o `baixarTudo` do "por cima" e a recuperação (só as histórias
da pessoa). Mas **os consertos RA-2/S1, S2 e M2 dependem de "baixar em dia"** antes de copiar ou apagar: com o `#emDia` assim, o
dono que move uma cena com a cena já no aparelho acha que está em dia sem ter o que o coautor escreveu, e o texto some do mesmo
jeito. E o `jaMigrou` pode mostrar "aparelho revogado" (e o botão de recuperar) a um aparelho novo que só ainda não conhecia outro
aparelho da pessoa.
*Conserto:* o `#emDia` de um espaço de história usa o porteiro dela (`h.porteiro`) e o da estante, o da conta; só `revogado` conta
como "nunca vai chegar" (volta ao `est.erro === 'revogado'`); `desconhecido` espera (e o `#aoDesconhecido` já pede a lista de
novo). O `#recusados` passa a contar só envelope recusado de verdade (no `receber` do `Documento`, ou um contador separado das
consultas), e o `jaMigrou` olha só `revogado`. Testes: em `writer-x9`, uma história compartilhada com a cena já no aparelho do dono
e uma mudança do escritor que ainda não chegou → `sincronizarTudo({ sentidos: ['baixar'] })` não diz em dia até chegar; em
`writer-x8`, um aparelho novo que ainda não conhece outro aparelho da pessoa → o motivo não é `aparelho-revogado`.

**RA-3/M3: sair da conta no computador copia as histórias dos outros para "sem conta", como se fossem suas.**
`apps/writer/src/estado.ts` (`guardarCopiaLocalAoSair`, do `943a33e`), `migracao.ts:366-430` (`levarParaAConta`,
`copiarNucleoParaV1`) e `escrita-nucleo.ts:3243-3263` (`lerTudo`), `:3082-3094` (`#aplicarHistoria`). O `lerTudo` percorre todas as
`#entradas()`, também as histórias compartilhadas **de outras pessoas** (o `sincronizarTudo` mostra que elas estão lá), e põe cada
uma como entidade de `this.dono`. Ao sair na casca e no Writer OS, tudo isso vai para o `DONO_LOCAL` (núcleo sem conta ou armazém
v1). Depois:
- a história de que a pessoa foi tirada (ou o capítulo que foi fechado para ela) fica no aparelho, fora do alcance do dono;
- ao entrar de novo, o "levar para a conta" põe por cima com os mesmos ids: se a pessoa ainda é membro e não escreve na ficha
  (leitor, comentador, escritor restrito), o `#mudar` recusa e o levar falha no meio; se ela já não é membro, o `#aplicarHistoria`
  não acha a entrada e cria uma **história nova dela** com o texto de outra pessoa, que sobe para a nuvem da conta dela;
- ao entrar com **outra conta** na mesma pasta, os textos da primeira conta (dela e dos outros) aparecem como "textos deste aparelho"
  para levar à segunda, contra a regra "contas nunca se misturam no aparelho" (`packages/writer-nucleo/CLAUDE.md`).
A pessoa já tinha lido o que era dela ler, então não é vazamento novo para ela; o problema é o texto alheio virar "meu" e sair do
controle do dono (o PLANO §15 promete que tirar alguém tira o acesso daqui em diante).
*Conserto:* a cópia ao sair leva só o que é da pessoa (`e.dono === this.pessoa`, e as ideias soltas); as histórias compartilhadas
ficam só no armazém da conta, que está na mesma pasta cifrada e volta ao entrar. A cópia guarda de que conta veio, e o "levar para
a conta" só a oferece sem perguntar à mesma conta; **o Alcy decide** se outra conta pode receber (com uma pergunta clara) ou nunca.
Teste em `writer-x8` (ou `writer-x9`): a leitora sai da conta → a história da dona não está no `DONO_LOCAL`; entra de novo → nada
falha e nenhuma história nova aparece.
**Respondido pelo Alcy em 12/12/2026: nunca.** Outra conta na mesma pasta não recebe as cópias de outra; o que foi escrito sem conta
(sem origem) continua indo para qualquer conta.
**Consertado em 12/12/2026** (ramo `conserto-ra3-m3`): o `lerTudo({ soDaPessoa })` (só as histórias de que a pessoa é dona, e as
ideias soltas) no `copiarNucleoParaV1` e no `levarParaAConta`; cada história e ideia solta copiada lembra a conta no cantinho de sem
conta (`packages/writer-nucleo/src/nucleo/origem.ts`, chave `origens`); o `textosLocais(dono)` e o `levarLocais` deixam de fora as
de outra conta (`naoVaoPara`) e, se alguma ficar, nada sai de sem conta e o que foi levado fica marcado `levado`; e o
`levarParaAConta` não mexe em história que a conta tem como de outra pessoa (`historiaDeOutraPessoa`: uma cópia feita antes do
conserto não falha no meio nem vira história da leitora). Teste "RA-3/M3" no `writer-x9` (sem o filtro, a cópia levava a história da
dona; sem a guarda, o levar da cópia antiga falhava no meio).

#### Baixos

**RA-3/B3: "Textos recuperados com sucesso" mesmo quando nada subiu.** `apps/writer/src/nucleo.ts` (`recuperarContaDeRevogado`) e
`escrita-nucleo.ts:565-588`. Cada passo do `reassinarTudoParaAparelhoAtual` engole o erro (`.catch(() => undefined)`) e o
resultado de `#visitarHistoria(..., ['subir'])` é ignorado; a função devolve `true` e marca que passou (`marcarQuePassou`) se só o
`definirTentativa` deu certo. Com a internet caindo no meio, a tela diz que recuperou e os outros aparelhos continuam sem as bases.
*Conserto:* devolver se a estante e cada história ficaram em dia no `subir` (como o `sincronizarTudo`), e a tela dizer quantas
histórias faltaram e oferecer tentar de novo.
**Consertado em 12/12/2026, junto com o B5** (ramo `conserto-ra3-b3`): o `reassinarTudoParaAparelhoAtual` devolve, como o
`sincronizarTudo`, `{ estante, historias }` (a estante e as ideias em dia nos dois sentidos, e as histórias da pessoa que não ficaram:
não baixou, alguma base falhou ou não subiu); o `recuperarContaDeRevogado` devolve `{ ok, estante, faltaram }` e só marca que passou
com a estante em dia. A tela diz quantas faltaram (`writer.nuvem.recuperar.faltaram`) e a Estante fica com "Tentar de novo"
(`useFaltaramNaRecuperacao` em `pedidos.ts`; a recuperação fica ligada à conta também depois que a sessão abre no núcleo). Teste
"RA-3/B3 e B5" no `writer-x8`.

**RA-3/B4: a recuperação traz também o que o aparelho revogado escreveu antes de ser revogado, sem dizer.** `nucleo.ts`
(`simplesRec` apresenta todos os certificados da conta e não aplica as revogações). É o desenho do FB-0058 e só vale o que a ponte
aceitou antes da revogação; mas se o aparelho foi revogado porque foi roubado, o que o ladrão escreveu entre o roubo e a revogação
volta assinado por este aparelho, e o texto de confirmação (`writer.nuvem.recuperar.confirmar`) não fala disso. *Conserto:* dizer
na confirmação qual aparelho e desde quando (a data da revogação), e que o que ele escreveu até ali volta; o Alcy decide se basta o
aviso.
**Respondido pelo Alcy em 12/12/2026: basta o aviso.** **Consertado em 12/12/2026** (ramo `conserto-ra3-b4`): a pergunta antes de
recuperar (`ConfirmacaoDaRecuperacao` em `Nuvem.tsx`, na Estante e no balão da Nuvem) diz que volta também tudo o que os aparelhos
revogados escreveram até a revogação, lista cada um com o nome do certificado e a data (`revogadosDaPessoa` e `aparelhosRevogados` em
`apps/writer/src/nucleo.ts`: só a revogação válida da própria pessoa, a primeira de cada aparelho) e pede para conferir os textos depois
se algum foi perdido ou roubado (`writer.nuvem.recuperar.confirmar`, `.revogado`, `.sem-nome`, `.roubado`). Teste "RA-3/B4" no
`writer-x8-navegador`.

**RA-3/B5: a recuperação faz base até de documento que não chegou.** `escrita-nucleo.ts:578-584`. Se o `#visitarHistoria(['baixar'],
15 s)` não ficou em dia, o laço segue e abre (`#paraReceberNaHistoria`) e faz base de cada documento da lista, inclusive os vazios
no aparelho: sobem bases vazias, que não cobrem nada e ocupam a vaga de base deste aparelho naquele documento. Não perde nada.
*Conserto:* pular a história que não ficou em dia (e contá-la no B3) e não fazer base de documento sem pedaços.
**Consertado em 12/12/2026, com o B3** (ramo `conserto-ra3-b3`): a estante só ganha base baixada em dia; a história que não baixou em
dia é pulada inteira e contada nas que faltaram; o documento sem nenhum envelope no aparelho não ganha base. O teste "RA-3/B3 e B5"
confere que nenhuma base de B sobe nas histórias que não baixaram.

#### O que os testes não cobrem

O `sincronia.test.ts` (604-621) testa a base por revogação só com a cadeia inteira (uma base, e acabou); nenhum teste repete a
abertura nem tem buraco (M1). O `writer-x8.test.ts` testa a falha rápida e a recuperação com uma pessoa só e todos os aparelhos
conhecidos: nada de história compartilhada nem de aparelho ainda desconhecido (M2), nem de rede caindo na recuperação (B3). O teste
do `copiarNucleoParaV1` só tem histórias da própria pessoa (M3). Cada conserto traz o teste do seu caso.

#### Notas para outros blocos

- **RA-2, consertos S1, S2 e M2:** todos usam "baixar em dia" antes de copiar ou apagar; o RA-3/M2 tem de estar no `main` antes,
  senão o `#emDia` diz "em dia" sem o que o coautor escreveu.
- **RA-5** (X10, Biblioteca e castelo no núcleo): conferir se o `leitura` e o `pessoal` passam por `#reassinarSeRevogado` ou por um
  `precisaBasePorRevogacao` próprio (o M1 vale para todo documento da sincronia).
- **RA-6** (Writer OS 0.3.2 e 0.3.3): o laço `tentarPorTras` do `App.tsx` agora também roda logo depois de uma recuperação
  (`definirRecuperarNuvem`); conferir que não abre duas `EscritaNoNucleo` no mesmo armazém ao mesmo tempo (a da recuperação usa
  `canal: null` e `lider: () => null`).

### RA-4 (09/12/2026): X9-3 e X9-4, as telas de compartilhar, convite, cursores, comentários, conversa e Alterações

Lido: `git show af904fa` e `3882b94` (rotas, `main.tsx`, `App.tsx`, a parte do núcleo: `#aoMudarLista` com `compartilhada`/`fora`,
`sincronizarTudo` que pula o leitor no `subir`, `resumoCompartilhamento`, `capitulosComEscopo`, `identidadeDoAparelho`, `convidar`
com `capituloIds`, `verConvite`/`#verificarConvite`/`aceitarConvite`) e, nas linhas de hoje: `Compartilhar.tsx` inteiro, o convite
em `nucleo.ts` (91-154), os cursores remotos em `editor.ts` (181-300), o `somenteLeitura` e a presença da folha em `Escrever.tsx`
(95-102, 330-345), `Comentarios.tsx` (as ações e as permissões), `Conversa.tsx` e `Alteracoes.tsx` (quem apaga, de onde vem o nome),
o que a `Historia.tsx` mostra a cada papel (113-121, 599-601), `aceitarSugestao`, `recusarSugestao` e `apagarComentario` no núcleo
(4142-4216), `escoposPadrao` (`membros.ts:227`), os tokens novos do `tema.css` e o CSS das telas novas. Testes: `writer-x9` e
`writer-x8` verdes (22); `npm run teclado` verde (saída 0; o roteiro do Writer OS, 285 passos). O roteiro não passa pela janela
Compartilhar com o teclado (só pela tela do convite, `teclado.spec.ts:446-461`): o M3 e o B4 não aparecem nele.

**Nenhum sério.** Nenhuma tela deixa alguém ler o que não pode, e o leitor e o comentador não escrevem no texto pela tela. Três
médios: um de texto trocado no lugar errado, um de acesso que não é o que a tela diz e um de teclado que assina sem querer.

**Conferido e certo:**
- O convite: o `#` vai para a `sessionStorage` antes das rotas (`main.tsx` → `guardarConviteDoEndereco`) e sai da barra por
  `replaceState`; só sai da `sessionStorage` ao aceitar ou cancelar (ou ao fechar a aba). O `verConvite` só confere (nada assinado) e
  a tela mostra quem convida, o papel e o acesso antes do Aceitar; o `aceita` só é assinado no clique.
- O que cada papel faz pela tela bate com o núcleo: leitor e quem está `fora` sem comentários, conversa nem destaques
  (`Historia.tsx:119`, `:600`); a folha só leitura para leitor, comentador e quem está fora (`Escrever.tsx:95`), com o
  `EditorState.readOnly` (dá para andar pelo teclado); o comentador só Comentar/Sugerir; aceitar sugestão só para quem escreve na
  cena (`docCena.podeEscrever`); apagar comentário e mensagem (autor, dono, editor) igual à trava do núcleo (`:4214`). A seção dos
  capítulos fechados e a dos convites abertos só aparecem ao dono.
- Aceitar sugestão grava a versão no histórico **antes** da troca (`marcarVersao('manual')`, `:4165`) e, se o trecho mudou ou sumiu,
  pergunta antes (Original/Atual/Sugerido).
- Os cursores (R2e B4): só classes `cm-cursor-0..5` e `textContent`, nenhum `style` nem HTML vindo da rede; o aparelho é conferido no
  porteiro da história (`identidadeDoAparelho`) antes de desenhar. Os `style` que restam em `Escrever.tsx` e `Historia.tsx` são
  números do próprio app postos pelo Preact via CSSOM, que a CSP não barra.
- As Alterações e os crachás tiram o nome da lista; as cores novas são tokens do `tema.css` do app, com claro e escuro; as linhas das
  telas novas quebram (`flex-wrap`, `min-width: 0` no link): cabem em 360 px. Nenhum texto de interface no código (só o separador do B5).

#### Médios

**RA-4/M1: aceitar sugestão pode trocar o texto errado, se chegar mudança durante o aceitar.**
`packages/writer-nucleo/src/nucleo/escrita-nucleo.ts:4152-4171`. A posição do trecho (`pos.de`, `pos.ate`, números absolutos) é
calculada antes do `await docCena.marcarVersao('manual')`; durante esse `await`, o Yjs pode aplicar uma mudança do coautor que chegou
(com a cena aberta e ligada, chegam a cada poucos segundos). Se ela mexe antes do trecho, o `delete(pos.de, …)` apaga outras letras e
a sugestão entra no lugar errado, sem aviso. A versão salva permite voltar, mas ninguém sabe que precisa.
*Conserto:* depois do `await`, resolver a âncora de novo (`resolverAncora`, pelas posições relativas) dentro do mesmo `mudar` e, se
o trecho deixou de ser igual (sem `forcar`), devolver `mudou` como hoje. Teste em `writer-x9`: aceitar com uma mudança de outro
aparelho aplicada no meio (um `marcarVersao` que espera) → o texto certo trocado.
**Consertado em 12/12** (ramo `conserto-ra4-m1`): a âncora se resolve de novo dentro do `mudar` que troca o texto; trecho mudado ou
sumido → `mudou`/`apagado`, nada muda. Teste "RA-4/M1" no `writer-x9` (falhava antes: "sombriaa noite escura").

**RA-4/M2: "Todos os capítulos" no convite nem sempre é todos, e a tela não diz.** `apps/writer/src/Compartilhar.tsx:142-177`,
`packages/writer-nucleo/src/nucleo/membros.ts:227-230` (`escoposPadrao`). Pelo desenho (§15.2), `*` inclui o planejamento; quem não
tem planejamento recebe uma **lista** de capítulos. Então:
- o leitor e o comentador com "Todos os capítulos" recebem só os capítulos que existem hoje: o capítulo que o dono criar amanhã não
  aparece para eles, e nada avisa nem o dono nem o convidado;
- o editor ou o escritor com "Todos os capítulos" e o planejamento desmarcado viram **restritos**: o editor não cria capítulo nem muda
  a ficha, o escritor não cria cena em capítulo novo; a tela mostra "Todos os capítulos" na lista de membros (`resumoEscopos` só
  conta) e o dono acha que deu o acesso inteiro.
O mesmo vale para o `EditorDeEscopos` (desmarcar o planejamento de quem tinha `*`).
*Conserto:* para leitor e comentador, a opção diz "Os capítulos de agora" (e a dica: os capítulos novos o dono libera no Acesso);
desmarcar o planejamento de editor ou escritor avisa que ele passa a só os capítulos escolhidos; ao criar capítulo numa história com
membros restritos, a árvore oferece ao dono liberar o capítulo novo para eles (uma entrada `papel` com os escopos novos). **O Alcy
decide** se quer um escopo "todos os capítulos, sem planejamento" (muda o protocolo: `membros.ts`, `Membros.php` e os casos v2).
**Resposta do Alcy (13/12): "o que for mais viável".** Agora, os textos e o aviso ao criar capítulo (sem mudar o protocolo); o acesso
"todos os capítulos, também os que vierem" entra no planejamento do RA-1/B7, que já muda a lista de membros (o administrador é "a
história inteira").
**Consertado em 13/12** (ramo `conserto-ra4-m2`; o protocolo não muda): `apps/writer/src/escopos.ts` (`conviteComTudo`,
`temOsDeAgora`, `quemTinhaOsDeAgora`, `comOCapitulo`). No convite, a opção só diz "Todos os capítulos abertos" quando sai `*` (editor
ou escritor com o planejamento); senão, "Os capítulos abertos de agora", com a dica de que os novos não entram sozinhos; o editor e o
escritor sem a história inteira ganham o aviso do que perdem (`AvisoDoEscopo`, também no editor do acesso). Na lista de membros e
nos convites abertos, a lista com todos os abertos é "Os capítulos abertos de agora" (não mais "N capítulos"). Ao criar capítulo,
o dono recebe a pergunta "Liberar para essas pessoas também?" para quem tinha todos os abertos de antes (nem o `*`, nem quem tinha
só alguns); "Liberar" faz um `papel` com o capítulo novo para cada um. Teste "RA-4/M2" no `writer-x9` (o capítulo novo não chega
sozinho; liberado, o leitor o vê).

**RA-4/M3: trocar o papel de alguém pelo teclado assina a cada seta.** `Compartilhar.tsx:243-255`. O `<select>` do papel grava no
`onChange`; no Chrome e no Edge do Windows a seta num `<select>` fechado já dispara o `change`. Quem desce de "Leitor" até "Editor"
assina um `papel` a cada passo (descer de "Editor" para "Leitor" também passa por "Escritor" e "Comentador", e cada queda de papel
pede troca de chave, RA-1/M1). Depois do primeiro, o `fazer` desliga o `<select>` (`disabled={ocupado}`) e o foco cai no `body`: a
pessoa do teclado se perde no meio da janela.
*Conserto:* o `<select>` só muda o estado da tela, e um botão "Salvar" (como no `EditorDeEscopos`) grava; o foco volta ao `<select>`
depois. Caso no `tests/teclado.spec.ts`: mudar o papel só com o teclado → uma entrada `papel` só.
**Consertado em 12/12** (ramo `conserto-ra4-m3`): o `<select>` só guarda a escolha (`papelEscolhido`); "Salvar papel"
(`membro-papel-salvar`) aparece quando ela difere do papel e assina; o `fazer` devolve o foco ao `<select>` (`focoDepois`). O caso é o
`percorrerPapelPeloTeclado` do `tests/teclado.spec.ts` (precisa da ponte: roda no `apps/writer/conferir/colaboracao.ts`, de editor a
comentador com duas setas: nenhum `docs/membros` nas setas, um só no Salvar, o foco de volta).

#### Baixos

**RA-4/B1: o nome do cursor cai no nome que o próprio aparelho anuncia.** `apps/writer/src/Escrever.tsx:343`
(`ident.nome || p.tela.nome`). Quando a lista não tem o nome da pessoa (a ponte não mandou ou ela ainda não pôs nome), vale o que a
presença dela diz, sem assinatura de ninguém: um membro aparece com o nome que quiser. *Conserto:* sem nome na lista,
`writer.compartilhar.alguem` (como nos crachás e nas Alterações).
**Consertado em 12/12** (ramo `conserto-ra4-b1`): os cursores saem do `cursoresDosOutros` (`apps/writer/src/cursores.ts`), que nem
recebe o nome anunciado: o da lista ou "Alguém"; o `presencaDaHistoria` do núcleo (os crachás da árvore) também deixou o `tela.nome`.
Teste "RA-4/B1" no `writer-x9`. *Nota:* o Maker ainda mostra o nome anunciado nos cursores (`apps/maker/src/casca.tsx`, `presencaDe`).
**O Alcy decidiu (13/12):** os cursores mostram o nome de usuário quando a conexão é por uma nuvem com conta (o da lista assinada) e só
o nome do aparelho numa conexão local, sem nuvem.
**Feito no Maker em 13/12** (ramo `conserto-maker-cursores`): `apps/maker/src/cursores.ts` (`cursoresDoMapa`, sem tela): com a ponte
entre os caminhos do mundo aberto (`modoDosCursores()` do `nucleo.ts` = `nuvem`), o nome e a cor saem da lista assinada
(`identidadeDoAparelho`: o porteiro do mundo e os `nomes` da lista; os outros aparelhos da própria pessoa com o nome da conta; sem
nome, "Alguém"; aparelho desconhecido, sem cursor); só com caminhos locais (`local`), o nome que o aparelho anuncia (ou "Aparelho"),
e cada aparelho anuncia o nome dele, não o da conta. Testes no `apps/maker/test/nucleo.test.ts`; o `conferir/dois-aparelhos.ts` confere
o nome do cursor (`data-cursores-nomes`).

**RA-4/B2: quem não é dono vê o papel e o acesso de todos (a nota do RA-2).** `Compartilhar.tsx:229-239` e `resumoEscopos` (52-70).
A lista mostra a qualquer membro o papel e o resumo dos escopos dos outros, inclusive "todos e N capítulos fechados" e "N
capítulos" (que contam capítulos que ele não vê). A lista assinada já é de todo membro, então não é vazamento novo, mas a tela não
precisa mostrar, e o §15.2 promete o capítulo fechado escondido. *Conserto:* para quem não é dono, só o nome e o papel de cada um;
os escopos só para o dono. Vai junto com a decisão do RA-1/B7.
**Consertado em 24/12/2026** (ramos `b7-ponte`, `b7-nucleo` e `b7-telas`): quem não é autor nem administrador vê só o nome e o papel de
cada um, e comentadores e leitores não veem uns aos outros. Os nomes deles ficam no servidor; a lista assinada, com os endereços, os
papéis e os escopos, continua chegando inteira a todo membro (o aparelho precisa dela, DEC-P097).

**RA-4/B3: o link do convite fica no histórico do navegador.** `apps/writer/src/nucleo.ts:99-109`. O `replaceState` limpa a barra e a
entrada da aba, mas a navegação já gravou a URL com o `#` no histórico do navegador (e, com a sincronização ligada, na conta Google ou
Mozilla da pessoa). Quem abrir esse histórico antes de o convite ser usado entra no lugar do convidado. Atenua: o convite é de uso
único, vence em 1 ou 7 dias e o dono vê quem entrou. *Conserto:* a dica do link (`writer.compartilhar.link-dica`) diz para abrir e
aceitar logo e sugere 1 dia; e a tela do convite aceito avisa o dono se quem entrou não é quem ele esperava (o nome aparece na
lista). **O Alcy decide** se quer também a opção "código para colar" sem link (o `EntrarComConvite` já aceita o fragmento).
**Resposta do Alcy (13/12): quer.** Além do link, o convite pode sair como um código para colar.
**Consertado em 13/12** (ramo `conserto-ra4-b3`): o convite criado mostra o link e, embaixo, o "Código do convite" (o fragmento depois
do `#`, `convite-codigo`, com "Copiar código"), que não passa pelo navegador: a pessoa cola em "Entrar com convite". A dica do link diz
que ele fica no histórico, pede para abrir e aceitar logo e sugere 1 dia; outra dica manda conferir em Membros quem entrou e tirar
quem não foi convidado. O `extrairFragmentoConvite` tira todo espaço e quebra de linha (o código comprido que chega quebrado numa
mensagem). Teste "RA-4/B3" no `writer-x9` (o escritor entra com o código quebrado em linhas); o `colaboracao.ts` cola o código.

**RA-4/B4: o foco se perde depois das ações do Compartilhar.** `Compartilhar.tsx:121-131` (`fazer` com `disabled={ocupado}` em todos
os botões), `:188-200`, `:396-404`. Ao fechar ou abrir um capítulo, cancelar um convite ou tirar alguém, o botão apertado fica
desligado (o foco vai ao `body`) ou some da lista. *Conserto:* guardar onde estava e devolver o foco ao mesmo botão (ou ao `h3` da
seção, se a linha sumiu); caso no `teclado.spec.ts`.
**Consertado em 12/12** (ramo `conserto-ra4-b4`): o `fazer(f, foco, focoNoErro)` leva o foco ao primeiro seletor que existir quando a
ação termina: o mesmo botão (abrir e fechar capítulo, o papel), o link (criar convite), o título da seção, focável (`titulo-membros`,
`titulo-convites`, `titulo-convidar`), quando a linha some (tirar, cancelar convite); salvar o acesso com erro não fecha mais o editor
(fica no Salvar); Cancelar no editor volta ao "Acesso". Caso: `percorrerAcoesDoCompartilhar` do `tests/teclado.spec.ts`, rodado pelo
`colaboracao.ts` (14 passos).

**RA-4/B5: a lista de títulos junta com vírgula no código.** `Compartilhar.tsx:65` (`titulos.join(', ')`). Em inglês sai certo, mas
é texto de interface fora dos idiomas. *Conserto:* `Intl.ListFormat` com o idioma do app.
**Consertado em 12/12** (ramo `conserto-ra4-b5`): `listaDeNomes` (`apps/writer/src/textos.ts`, `Intl.ListFormat` com o idioma do
app); teste "RA-4/B5" no `writer-x9`.

#### Notas para outros blocos

- **RA-2/M1** (o autor dos comentários): as telas confiam no `autor` para mostrar os botões de apagar e resolver; o conserto do M1
  cobre as telas também (o que "não confere" não mostra botão).

### RA-5 (09/12/2026): X10, a Biblioteca (`leitura`) e o castelo (`pessoal`) no núcleo

Lido: `git show 1d7cf7c` inteiro (`apps/biblioteca/src/leitura.ts`, `nucleo.ts`, `Leitor.tsx`; `apps/castelo/src/pessoal.ts`,
`nucleo-pessoal.ts`, `main.tsx`, `jogo.ts`; os manifestos; `docs/ARQUITETURA.md` §12) e o que eles usam: o `Sincronizador`
(`#receber`, `abrirEspaco`), o `TransportePonte` (`abrir`, `#trocar`, `#ler`, o cursor), o `resumoDoArmazem`, o
`Documento.#receberUm` e o `precisaBasePorRevogacao`, o `esquecerChavesDesteAparelho` (Sair), o `aparelhosDaConta` e o
`Inventario.php`. Testes: `x10-biblioteca-castelo` e `sincronia` verdes (33). **Provas** num teste temporário (fora do commit;
os casos estão no conserto de cada achado): S1 e S2 confirmados.

**Três sérios, nenhum de vazamento.** O que é privado vai cifrado e o servidor não sabe de que livro é cada documento. Mas a
migração não segue a §12.1 (regras 3 e 4: um aparelho migra e os outros recebem, com a marca na ponte): cada aparelho migra
sozinho, e o `leitura` e o `pessoal` não passam pela base por revogação. O "pronto" da X10 ("as anotações de antes estão lá")
falha no aparelho novo depois de revogar outro (S1), e as apagadas voltam (S2).

**Conferido e certo:**
- A cifra: o id do documento (`indiceDaPessoa(g1, 'leitura.<livro>')`) e o nome do espaço saem da geração 1 da pessoa; o
  servidor vê só números, não o livro. O teste mostra o intruso sem a chave recusado (`decifrar`).
- O que fica na ponte: o inventário (`livros`) e a contagem pública; os `dados` de `inventario/item` só a própria conta lê
  (`Inventario.php::ver`). Nada privado na parte pública.
- No mesmo aparelho, a migração é idempotente (a marca `migrado` no documento), não troca a posição que já existe e não duplica
  anotação (o `id` é a chave).
- O que vem de fora é conferido: `lerDados` nas anotações, cada preferência do `pessoal` pelo tipo e pela faixa (`ler` e
  `atualizar`).
- Sair apaga o banco `ekfrase-docs:<pessoa>` (`aparelho.ts:167`), com o `leitura` e o `pessoal` dentro.
- Regras do `CLAUDE.md`: nenhum texto de interface novo, nenhum CSS nem `style`, nenhum script inline (a CSP não muda), licença
  nos arquivos novos, `donoDe` nos manifestos.

#### Sérios

**RA-5/S1 (provado): depois de revogar um aparelho, o aparelho novo perde o que ele escreveu e tudo o que veio depois.**
**Consertado em 10/12** (ramo `conserto-ra5-s1`, com o RA-3/M1): o ajudante comum `refazerBaseSeRevogado(doc, { emDia })` no
`packages/sincronia` (se `precisaBasePorRevogacao()`, espera baixar e faz uma base; a base no armazém é a marca do aparelho, uma vez
por revogação; duas chamadas ao mesmo tempo esperam a mesma vez), e `temAparelhoRevogado` para escolher os documentos sem abri-los. A
`BibliotecaNoNucleo` e o `PessoalNoNucleo` chamam ao abrir (`conferirRevogacoes`), com a espera da nuvem pelo `esperarBaixar` do
`packages/transporte` (e `nuvemDoEspaco`, a `docs/fronteira` comum); o Writer troca a base ao abrir pelo mesmo ajudante, depois do
`#esperarEmDia(..., ['baixar'])`. Testes "RA-5/S1" em `tests/x10-biblioteca-castelo.test.ts` (o `leitura` e o `pessoal`: N lê tudo,
uma base em três aberturas; sem a nuvem em dia, nenhuma) e em `tests/sincronia.test.ts`. **O Notas e o Maker também, no PR
seguinte** (`conserto-ra5-s1-notas-maker`, 10/12): a `NotasNoNucleo.ligar` chama `conferirRevogacoes` (o caderno e cada nota com
envelope de aparelho revogado); o Maker, no índice ao ligar e no mundo ao abrir, este depois do `#completar` do dono (a base sai na
época nova, que o revogado não tem). A `nuvem` vai nos dois `navegador`. Testes "RA-5/S1" em `packages/notas/test/notas.test.ts` e
`apps/maker/test/nucleo.test.ts` (sem o conserto, nenhuma base; com ele, uma em três aberturas e N lê tudo).
`apps/biblioteca/src/leitura.ts:80-100` e `:226-246`, `apps/castelo/src/pessoal.ts:90-109` e `:207-227`: nenhum dos dois chama
`precisaBasePorRevogacao` nem faz base. Os documentos são pequenos, então a base sozinha (a mudança maior que o pedaço) nunca
acontece. O aparelho novo recusa os envelopes do revogado (`documento.ts:579-581`, `revogado`), e as mudanças dos outros
aparelhos que se apoiam neles (no `Y.Map`, trocar um valor aponta para o item de antes) ficam pendentes no Yjs para sempre. Prova:
R migra e anota; A recebe, muda a posição e anota; R é revogado; N recebe tudo de A → **N lê capítulo 1, nenhuma anotação e nem a
marca `migrado`** (A lê capítulo 7 e três anotações). Sem a marca, N migra da ponte de novo e cai no S2. Com uma base feita por A
depois de saber da revogação, N lê tudo. O `pessoal` é o mesmo caso (as preferências). O porteiro do navegador só aprende revogação
ao abrir (`nucleo.ts:67-69`, `nucleo-pessoal.ts:88-90`); o `aprender` só roda com aparelho `desconhecido`.
*Conserto:* depois de baixar (não ao abrir: o RA-3/M1), se `precisaBasePorRevogacao()`, o aparelho do dono faz uma base, uma vez
por revogação (a marca no aparelho, como no conserto do RA-3/M1). Melhor ainda: o conserto do RA-3/M1 vira um ajudante comum do
`packages/sincronia` (por exemplo `refazerBaseSeRevogado(doc, marca)`), que o Writer, a Biblioteca, o castelo e os outros usam.
Teste em `tests/x10-biblioteca-castelo.test.ts`: o caso acima, com N lendo tudo e no máximo uma base em três aberturas, para o
`leitura` e para o `pessoal`.

**RA-5/S2 (provado): a migração se repete em cada aparelho que abre o livro antes de receber, e ressuscita o apagado.**
`apps/biblioteca/src/leitura.ts:163-193`, `apps/biblioteca/src/nucleo.ts:128-132`. A marca `migrado` mora só no documento; quem
ainda não o recebeu migra de novo da ponte, que guarda os dados de antes para sempre. Ao se juntarem, a anotação apagada depois
da primeira migração volta e a posição volta à de meses atrás, conforme o `clientID` de cada aparelho. Prova: A migra, apaga uma
anotação e muda a posição; B migra os mesmos dados antes de receber; os dois se juntam → **a apagada voltou em 6 de 12 rodadas, e
a posição voltou nas mesmas 6**. Isso acontece no caminho comum, não só sem internet:
- **o cursor do espaço é um só para todos os livros** (o espaço `biblioteca` é o mesmo; a chave `ekfrase.docs.cursor:<aparelho>:<espaço>`
  em `packages/transporte/src/ponte.ts:406`). Com o livro 1 aberto, o `docs/mudancas` traz também os envelopes do livro 2; o
  `Sincronizador` os joga fora (`sincronizador.ts`, `#receber`: `if (!d) continue`) e o cursor passa por cima. Ao abrir o livro 2
  pela primeira vez neste aparelho, a troca só volta o cursor a 0 para documento que o aparelho já tem (`ponte.ts:326`; o
  `resumoDoArmazem` deixa de fora o documento vazio). O livro 2 não desce, e migra de novo. **Todo aparelho novo e todo navegador
  depois de Sair** (o banco é apagado) passam por aqui em todos os livros menos o primeiro;
- sem internet, na aba que não é líder (espera 1,5 s e segue sem baixar) e antes de a ponte dizer `grava`;
- o S1 (a marca do aparelho revogado não chega).
*Conserto:* seguir a §12.1, regra 4: a ponte guarda a marca. Depois da migração conferida e de o documento estar na ponte (a
`docs/fronteira` o lista), o app grava no `inventario/item` `{ migrado: <data>, antes: <os dados de antes> }` (a regra 1: os de
antes ficam 30 dias; depois o app tira o `antes`). Com a marca, nenhum aparelho migra: espera o documento descer. Sem internet e
sem marca conhecida, não migra (o S3). E o conserto do RA-5/M2 (o cursor). Teste: o caso acima (B vê a marca e não migra → a
apagada não volta, a posição fica) e o livro 2 aberto pela primeira vez num aparelho novo com o livro 1 já aberto antes.

**RA-5/S3: abrir o livro sem internet marca "migrado" sem migrar nada.** `apps/biblioteca/src/Leitor.tsx:146-157` e
`leitura.ts:166-171`. Sem rede, `r.erro === 'rede'` com o inventário visto antes (`lerInvLocal`) liga o núcleo com `antigo = null`,
e o `migrarDaPonte(null)` trata "não sei" como "vazio": grava `migrado: true` e não traz nada. A marca sobe e vale em todo
aparelho: as anotações e a posição que estavam na ponte nunca mais aparecem (continuam lá, sem ninguém que as leia). Acontece no
aparelho que já viu o livro na ponte sem migrar (o cofre trancado ou a falha que cai no caminho de antes, M1) e depois abre sem
internet com as chaves abertas.
*Conserto:* `migrarDaPonte` distingue `undefined` (não sei: não marca, tenta na próxima abertura com rede) de `null` (a ponte
respondeu e não há dados: marca); o `Leitor` só passa `null` quando a ponte respondeu `ok`. Teste: migrar com "não sei" → sem
marca; depois, com os dados → migra.

#### Médios

**RA-5/M1: com o cofre trancado, o leitor mostra os dados velhos da ponte e grava nela o que depois some.**
`apps/biblioteca/src/Leitor.tsx:155`, `:186-191`, `:225-236`, `:338`, `:521`, `:530`. Sem o núcleo ligado (o cofre trancado depois
de redefinir a senha, ou qualquer falha dentro do `ligarLeituraNoNavegador`, que vira `null` calado), o leitor usa o
`inventario/item`: mostra a cópia de antes da migração (sem nada do que foi feito no núcleo) e grava ali, em claro, a posição e as
anotações novas. Quando o cofre abre, o documento já está migrado e nada da ponte é lido: o que a pessoa anotou nesse meio tempo
some, e o servidor fica com texto dela em claro (a §6.2 manda o privado cifrado).
*Conserto:* com a marca do S2 na ponte, o caminho de antes fica só leitura (nada de `gravarDadosDoItem`) e mostra um aviso para
abrir o cofre (texto novo em `locales/*/biblioteca.json`, pt-BR e en); sem a marca (ninguém migrou ainda), segue como hoje. Teste do
leitor sem núcleo com a marca → nenhum `inventario/item` gravado.

**RA-5/M2: um sincronizador por livro, num espaço que é de todos.** `apps/biblioteca/src/leitura.ts:83-86` e `:226-246`,
`nucleo.ts:100-125`. Cada livro aberto liga o seu `Sincronizador`, o seu líder entre as abas e o seu `TransportePonte` (que pergunta
à ponte a cada 20 s) no mesmo espaço; cada um joga fora os envelopes dos outros livros e anda o cursor comum (a causa do S2). E
cada abertura de livro com algo faltando volta o cursor a 0 e baixa o espaço inteiro de novo (todos os livros, todas as
anotações). *Conserto:* um `BibliotecaNoNucleo` por pessoa (um `Sincronizador` e um líder para o espaço `biblioteca`), com
`documentos()` = os livros do inventário (os ids derivados) e o `abrir` que abre o documento de qualquer livro quando o envelope
chega, como o caderno do Notas; o `LeituraNoNucleo` passa a ser só o documento. Teste: B anota no livro 2 enquanto A está no
livro 1; A abre o livro 2 pela primeira vez → a anotação já está lá.

**RA-5/M3: "Tirar do inventário" diz que apaga as anotações, e elas voltam.** **Consertado em 13/12** (ramo `conserto-ra5-m3`):
o documento guarda `desde` (o `adicionado_em` do item), gravado junto com o `migrado`; ao abrir (`migrarComMarca`, e no `Leitor`
quando o inventário muda), um item mais novo limpa as anotações e a posição e grava `limpo`. Como no Yjs apagar só apaga o que o
aparelho já tem, cada anotação (`periodos`) e a posição (`posicaoDesde`) guardam o período em que foram escritas: o que é de antes
do `limpo` não aparece e sai quando chega (o documento que desce em pedaços depois de aberto). O documento de antes do conserto,
sem `desde`, ganha o do item sem limpar. Testes "RA-5/M3" em `tests/x10-biblioteca-castelo.test.ts`. Limite: tirar e pôr de novo
no mesmo segundo não se vê (o `DATETIME` é em segundos). `apps/biblioteca/src/App.tsx:261`,
`apps/castelo/src/conta.tsx:239`, o texto `biblioteca.inventario.tirar.confirmar` ("As suas anotações e o ponto onde parou serão
apagados"). O `inventario/tirar` apaga os `dados` na ponte, mas o documento `leitura` fica no aparelho e na nuvem; ao pôr o livro
de novo, tudo volta. *Conserto:* o documento guarda `desde` (o `adicionado_em` do item, que a ponte já devolve no
`inventario/item`); ao abrir, se o item é mais novo que o `desde`, o livro saiu e voltou: o leitor limpa as anotações e a posição
(fica o `migrado`) antes de mostrar. Funciona de qualquer app e aparelho, sem pendência guardada. Teste: anotar, tirar, pôr de novo
→ nada.

#### Baixos

**RA-5/B1: o `pessoal` semeia do navegador, não da conta.** **Consertado em 13/12** (ramo `conserto-ra5-b1`): a semente é
`ekfrase.pessoal.semente.<conta>` (o `main.tsx` grava ali o que este aparelho muda com a conta, também com o cofre trancado;
`gravarNaSemente`/`lerSemente` em `pessoal.ts`), e o `semearSeNaoHaNaNuvem` semeia em segundo plano só se a nuvem respondeu
e não tem o documento (sem resposta, não; sem nuvem, sim). Testes "RA-5/B1" em `tests/x10-biblioteca-castelo.test.ts`.
`apps/castelo/src/nucleo-pessoal.ts:50-72` e `:149-151`. O
`lerPreferenciasLocais` lê as chaves de todo o navegador (`ekfrase.tema`, `ekfrase.idioma`, `ekfrase.jogo.onde`…): **outra conta
no mesmo navegador herda** o tema, o idioma, o zoom e o lugar no castelo de quem entrou antes. E no aparelho novo sem internet
(ou antes de baixar) o documento parece vazio, semeia, e as preferências deste aparelho podem trocar as da conta em todos (a
mudança que vence é pelo `clientID`). Pouco (são preferências). *Conserto:* semear só depois de baixar (como no S2) e só do que
este aparelho mudou com esta conta (as chaves do navegador marcadas com a pessoa), nunca de outra conta.

**RA-5/B2: cada parada no castelo e cada rolagem no leitor viram um envelope para sempre.** **Consertado em 13/12** (ramo
`conserto-ra5-b2`): no `PessoalNoNucleo.atualizar`, o `onde` na mesma cena espera (até 3 min, `esperaDoOnde`) e vai com a próxima
mudança, na troca de cena, no `descarregar` e no `fechar`; no `LeituraNoNucleo.definirPosicao`, a fração no mesmo capítulo espera do
mesmo jeito (`esperaDaPosicao`; o capítulo novo vai na hora); o `ler` dos dois já mostra o que espera; o castelo e o `Leitor`
descarregam também com a aba escondida. E `refazerBaseSeLonga` no `packages/sincronia` (mais de 200 envelopes sem base, depois
de baixar, uma base; `contarForaDaBase`), chamado ao abrir pelo `pessoal` (`conferirCadeia`) e pela Biblioteca (no
`conferirRevogacoes`). Testes "RA-5/B2" em `tests/sincronia.test.ts` e `tests/x10-biblioteca-castelo.test.ts`.
`apps/castelo/src/jogo.ts:116-119`
(o `guardar` roda a cada parada, ao sentar e ao levantar) e `Leitor.tsx:225-236` (1,5 s depois de rolar). Sem base nunca (S1), a
cadeia cresce sem fim na ponte e todo aparelho novo baixa tudo. *Conserto:* o `onde` e a posição vão ao núcleo no máximo a cada
alguns minutos e ao sair (`pagehide`, trocar de cena, fechar o livro), e o ajudante do S1 refaz a base quando a cadeia passa de N
envelopes.

**RA-5/B3: duas aberturas ao mesmo tempo deixam uma solta.** **Consertado em 13/12** (ramo `conserto-ra5-b3`): o efeito do
`Leitor` abre por um `UmaAbertura` (`leitura.ts`): quem chama enquanto abre espera a mesma promessa; o `fecharLigada` sobe a
geração, e a abertura que termina numa geração velha fecha o que abriu e devolve `undefined` (quem chamou não faz nada). A
segunda chamada que correu junto só confere com o item que viu (migrar o que ficou, `conferirDesde`). Testes "RA-5/B3" em
`tests/x10-biblioteca-castelo.test.ts`. `Leitor.tsx:133-193`. O `ler()` do começo e o do
`aoMudarInventario` podem rodar juntos; os dois veem `ligada` vazia e abrem um `LeituraNoNucleo` cada, e um nunca fecha (o líder
preso na aba e a ponte consultada a cada 20 s). *Conserto:* guardar a promessa da abertura (`abrindo`) e reaproveitá-la.

**RA-5/B4: o "conferido" confere a memória, e ninguém olha o resultado.** **Consertado em 13/12** (ramo `conserto-ra5-b4`):
depois do `descarregar`, o `migrarComMarca` lê de volta do armazém (`BibliotecaNoNucleo.lerDoArmazem`: os pedaços num `Y.Doc`
novo) e confere o `migrado`, as anotações e a posição (`conferirNoArmazem`); o documento já migrado e ainda sem a marca confere só
o `migrado` lido de volta. Sem conferir, `conferido: false`, nenhuma marca na ponte e uma linha no diagnóstico novo da Biblioteca
(`apps/biblioteca/src/diagnostico.ts`, que vai junto no feedback). Testes "RA-5/B4" em `tests/x10-biblioteca-castelo.test.ts`.
`leitura.ts:185-192` compara o `Y.Map` logo depois de
escrever nele (não lê de volta do armazém, como pede a §12.1, regra 1), e o `nucleo.ts:130-131` ignora `conferido: false`.
*Conserto:* ler de volta reabrindo o documento do armazém depois do `descarregar`; com `conferido: false`, não gravar a marca na
ponte (S2) e deixar no diagnóstico.

**RA-5/B5: a documentação promete o que não há.** `docs/ARQUITETURA.md` (a X10 "Como ficou"), `apps/biblioteca/CLAUDE.md` e o
`CLAUDE.md` da raiz dizem "sem ressuscitar anotações apagadas" e "suporte offline". *Conserto:* acertar junto com o S2.

#### Notas para outros blocos

- **Fora das revisões RA (o Notas e o Maker, de antes de 05/12):** nenhum dos dois chama `precisaBasePorRevogacao` nem faz base
  depois de revogar um aparelho (`grep` em `packages/notas` e `apps/maker`). Se o S1 vale para eles (o caso de prova é o mesmo,
  com uma nota ou um mundo), o ajudante comum do S1 entra nos dois. Conferir no conserto do S1.
- **RA-3/M1:** o conserto dele deve ser o ajudante comum do RA-5/S1 (fazer a base depois de baixar, uma vez por revogação), não
  algo só do Writer.

### RA-6, parte 1 (09/12/2026): a casca e o `tentarPorTras` (Writer OS 0.3.2)

Lido: `git show 656ea30` inteiro (`janela.ts`, `abas.ts`, `nucleo.ts`, `estado.ts`, `App.tsx`, `migracao.ts`, `escrita-nucleo.ts`) e,
nas linhas de hoje, `destino.ts`, `rede.ts`, `porCimaPorTras` e `sessaoDoNucleo` (`estado.ts:387-545`), `fecharSessao`.
Testes: `writer-x8`, `casca`, `gravador` e `idiomas` verdes (120). **Falta nesta parte:** o `npm run teclado`, o restante do que
os outros cinco commits mudam (lista no fim) e o que `tests/writer-x8.test.ts` ganhou.

**Um sério (visto no código; ainda sem teste que o prove).**

**RA-6/S1: o texto escrito na folha enquanto a sessão nova espera, some na troca.** `apps/writer/src/App.tsx` (o `tentar` do
efeito `tentarPorTras`, ramo `sessaoProntaRef.current = r.sessao` quando `lerRota().tela === 'escrever'`, e o efeito que troca
quando a pessoa sai da folha) com `estado.ts:387-445` (`porCimaPorTras`, chamado dentro de `sessaoDoNucleo`). A sessão do núcleo
é montada **na hora da preparação**: `migrar` já fez o `porCima` no fim (ou, na conta que já passou, o `porCimaPorTras` roda ao
criar a sessão, `w.pos` ainda falso) e depois `w.pos` fica verdadeiro. A pessoa segue escrevendo na folha **na sessão antiga**
(formato de antes, `v1`), que grava só no armazém de antes. Quando ela sai da folha, o App troca para a sessão nova e fecha a
antiga: o `porCima` não roda de novo (`if (w.pos) return limpar()`), então tudo o que foi escrito entre a preparação e a troca
(minutos ou horas de uma sessão de escrita) **não está no núcleo e não aparece na tela**. Fica no IndexedDB (ou `textos-<dono>.db`)
de antes por 30 dias, e a limpeza só apaga se a `conferirParaLimpar` não achar diferença (então ela trava, sem avisar a pessoa).
Antes do 656ea30 a sessão fechava inteira (a folha gravava) e a passagem rodava com a tela `Passando`, sem ninguém escrevendo no
meio; o "por trás" criou a janela. A mesma janela existe fora da folha, bem menor (Estante, Ideias, renomear: milissegundos entre
`migrar` e a troca).
*Conserto proposto:* (1) não preparar enquanto a rota é `escrever` (esperar sair da folha e só então chamar
`prepararNoNucleoPorTras`); e (2) na troca, depois de `fecharSessao(antiga)` (a folha grava), rodar de novo o `porCima` do que o v1
tem de novo (um `porCima` "de novo", que aceite a segunda passada, ou `w.pos` zerado de propósito), antes de mostrar a sessão
nova. Teste em `tests/writer-x8.test.ts`: migrar por trás, gravar no v1 depois do `migrar`, trocar → o texto está na sessão nova.
**Consertado em 13/12** (ramo `conserto-ra6-s1`, junto com o B1): o `porCima` tem a segunda passada (só o que mudou no v1 desde a
anterior, guardado no `LocalDoAparelho`; sem rede); a passagem por trás espera sair da folha; a sessão preparada por trás só põe por
cima na troca (`trocarSessao`: a antiga fecha, a nova põe por cima, depois aparece); e o `porCimaPorTras` roda a cada sessão até a
limpeza. O teste "RA-6/S1" agora prova o conserto.

**Médios**

**RA-6/M1: `conferencia` ("nunca") tenta de novo para sempre, e cada tentativa monta e desfaz tudo.** `App.tsx` (o `tentar`:
`prepararNoNucleoPorTras` devolve `{ sessao: null, motivo: 'conferencia' }` e o código só faz `tentativa++; agendar()`); `estado.ts`
(`passar` devolve `'nunca'`, que o `abrirNoNucleo` trata como `pendente: false`, e a chamada por trás não distingue). A conferência
achou diferença (`desfazer`): sem mudança nada muda na próxima, e a cada 15 min o aparelho refaz a montagem inteira, grava e
desfaz o núcleo e pede `comecar` à ponte (uma tentativa nova a cada vez). *Conserto:* parar o laço com `conferencia` (e dizer no
diagnóstico), voltando a tentar só quando alguém muda alguma coisa (as chaves, o `online`, o `migrou`).
**Consertado em 13/12** (ramo `conserto-ra6-m1`): o `tentar` do `App.tsx` não agenda outra com `conferencia` e registra `parou`.

**RA-6/M2: o `Cancelar` não cancela de verdade a subida do passo 6.** `migracao.ts:~215`: `w.sincronizarTudo({ sentidos: ['subir'], ... })`
não recebe o `o.sinal` (só os passos do `passo()` conferem o sinal), então o cancelamento só vale depois de até 60 s de espera da
nuvem (`esperaDaNuvem`). Não perde dado (a tentativa é desfeita), mas a tela diz "cancelado" e o aparelho segue falando com a
ponte. *Conserto:* passar `sinal` ao `sincronizarTudo` do passo 6.
**Consertado em 13/12** (ramo `conserto-ra6-m2`): o passo 6 recebe o `sinal`; cancelado nele, `caiu` / `cancelado`. Teste "RA-6/M2".

**Baixos**

**RA-6/B1: aviso `levou`/`passou` não chega à própria aba, mas o `avisarQuePassa` por trás só avisa as outras depois do fim.**
`abas.ts` + `estado.ts` (`passar`: `if (!porTras) avisarQuePassa(dono)` e, por trás, só no fim): enquanto a migração por trás roda
(minutos), outras abas do mesmo dono no formato de antes continuam escrevendo no v1 sem saber; elas recebem o aviso no fim e
recarregam (o `porCima` do fim pega o que já estava no v1; o que elas escreverem depois do `porCima` e antes de o aviso chegar
cai na mesma janela do S1, mas é bem menor). Resolve com o conserto do S1 (rodar o `porCima` na troca). **Consertado em 13/12 com o
S1:** a aba que recarrega abre no núcleo e a segunda passada do "por cima" leva o que ela escreveu até o aviso.

**RA-6/B2: `decodeURIComponent` na `janela.ts:73` lança com `%` malformado.** `servirApp` (a página só pede o que o app monta, então
não é ataque, mas um `%E0%A4%A` no caminho derruba o pedido sem resposta; já era assim). *Conserto:* `try/catch` com `404`.
**Consertado em 17/12** (ramo `conserto-ra6-b2`): o `caminhoDoPedido` (`servir.ts`) devolve `null` no `%` malformado e o `servirApp`
responde 404. Teste "RA-6/B2" no `casca.test.ts`.

**Conferido e certo**
- A query string na casca (`janela.ts:74`): agora vai `u.pathname.slice('/api/'.length) + u.search`, e o `rede.levar` passa tudo
  por `destinoDaApi` e confere `origemDe(destino) === origemDe(base)` antes de pedir: nada leva a outro servidor (`https://...` no
  caminho vira outra origem e cai em `Response.error()`; `%2e%2e` o `URL` já normaliza). A query vai inteira ao servidor (`docs/fronteira?espaco=…`),
  o que é o que se queria. Cabeçalhos só os de `VAI`.
- O `AbortSignal`: `dormir`, `aparelhoDaConta`, `portaDaConta`, `portaSemConta` e `jaMigrou` checam o sinal; `dormirComSinal` tira o
  ouvinte; o `ctrl.abort()` do cleanup do efeito `[dono]` cobre a troca de conta no meio.
- `abas.ts`: o `de: ABA` evita que a própria aba se recarregue ao avisar; as outras abas continuam recarregando.
- `diagnostico()` do núcleo: espaço abreviado (8 caracteres), contagens e códigos, sem texto, título nem chave.
- A recuperação (`definirRecuperarNuvem`) ainda não foi lida (RA-3, nota): fica para a parte 2.

**O que falta para a parte 2** (a lista está no prompt do `COMECAR.md`): a recuperação junto com o `tentarPorTras` (duas
`EscritaNoNucleo` no mesmo armazém?), o `b00271a` (a tela `Carregando`, `Nuvem.tsx`, `diagnostico.ts` e o feedback, 360 px,
tokens, textos), o `5ef2b99` e o `7d42773` (o `ekfrase-voltar.service`, o atalho do Gravador com o `cmd /c` e o `bcdedit`), o
`7eb6c38` (as corridas de foco da VPN), o `949f2f6` (o roteiro `passagem-casca.ts`), o que o `writer-x8.test.ts` ganhou e o `npm run teclado`.

### RA-6, parte 2 (09/12/2026): a recuperação, a tela Carregando, o diagnóstico, o atalho do Gravador, o `ekfrase-voltar` e a VPN

Lido: `git show` de `b00271a` (`Nuvem.tsx`, `Telas.tsx`, `writer.css`, `Feedback.tsx`, `main.tsx`), `7d42773` inteiro nas partes de código
(`computador.ts`, `main.ts`, `ponte.ts`, `preload.ts`, o `ekfrase-voltar.service` e o `ekfrase-voltar.sh`), `7eb6c38` (`SistemaOS.tsx`,
`VpnOS.tsx`) e, nas linhas de hoje, `recuperarContaDeRevogado` (`nucleo.ts:515`), `recuperarDeRevogado` (`estado.ts:507`), o
`definirRecuperarNuvem` do `App.tsx:231`, `dados.ts:310-389` da casca e `diagnostico.ts`.
Testes: `writer-x8`, `casca`, `gravador` e `idiomas` verdes (120); **RA-6/S1 confirmado com teste que roda** (abaixo).

**RA-6/S1 confirmado** (`tests/writer-x8.test.ts`, bloco "RA-6/S1", verde): depois do `migrar` (que já faz o "por cima" no fim), um texto
gravado no formato de antes não entra no núcleo: o `porCima` seguinte devolve `ja` e a `EscritaNoNucleo` não vê o texto; ele só existe no
v1. O teste prova o mecanismo (a segunda passada não existe); o conserto do S1 deve virar esse teste para vermelho→verde (rodar o `porCima`
"de novo" na troca). Continua sério.

**Nenhum sério novo.**

**Médios**

**RA-6/M3: a recuperação ("Recuperar textos da nuvem") não tem trava com o `tentar` nem com ela mesma.** `App.tsx:231` (`definirRecuperarNuvem`)
chama `recuperarDeRevogado` direto, sem olhar `emCurso` do `tentar`, sem `comTrava('ekfrase-writer-passagem:<pessoa>')` e sem `AbortSignal`;
os dois botões (`Nuvem.tsx` e `Estante.tsx`) têm `recuperando` cada um, então dá para disparar duas ao mesmo tempo. O que acontece: duas
`EscritaNoNucleo` no mesmo armazém (a da recuperação e a de um `tentar` em curso, ou duas recuperações), cada uma com o seu `Y.Doc`, as duas
falando com a ponte (a da recuperação com `canal: null` e `lider: () => null`: as outras abas não ficam sabendo). **Não perde texto** (visto
no código): a cadeia de cada aparelho só aceita o seguinte (`anexar` → `fora-de-ordem` e monta de novo, `documento.ts:500`) e, na casca, as duas
alças usam o MESMO banco da pessoa no processo principal (`dados.ts:310-328`; `fecharAlcaDocs` só solta a alça e deixa o banco aberto), então
o `w.fechar()` da recuperação não derruba a sessão em uso. Mas é trabalho dobrado, o `reassinarTudoParaAparelhoAtual` pode rodar enquanto o
`tentar` faz o `passar`, e o `if (ok) void tentar()` é ignorado se um `tentar` já estava em curso (o resultado dele pode ser uma falha e a
próxima tentativa só daqui a até 15 min, com a tela dizendo que recuperou). Não há cancelar: sair da conta no meio não para a recuperação.
*Conserto:* uma só `recuperando` no módulo `pedidos.ts` (os dois botões a leem e se desligam), `comTrava` pela pessoa dentro de
`recuperarDeRevogado`, o `tentar` espera ou pula enquanto ela roda e, ao fim, `tentar()` de verdade (aguardando o `emCurso`). Teste: duas
chamadas ao mesmo tempo devolvem uma só execução.
**Consertado em 13/12** (ramo `conserto-ra6-m3`): uma recuperação por página em `pedidos.ts` (`useRecuperando` nos dois botões), a
trava da passagem pela pessoa no `recuperarDeRevogado`, a recuperação espera a tentativa em curso e a tentativa pula enquanto ela roda
(no fim, roda de novo). Não ganhou cancelar: sair da conta no meio ainda deixa ela terminar (não perde nada; fica como estava).

**RA-6/M4: o diagnóstico da abertura vai em TODO feedback do Writer sem a pessoa saber.** `main.tsx` (`definirDetalhesDoFeedback`) e
`Feedback.tsx:127-133` anexam os últimos 30 registros ao fim da mensagem; a janela do feedback não diz isso e a Privacidade
(`locales/*/castelo.json`, `legal.privacidade`) não fala dele. Conferi o conteúdo e **é o que se prometeu**: `registrarDiagnostico` só recebe
códigos fixos (`passo`, `resultado`, `motivo`), tempos e o resumo do núcleo (`diagnostico()`: espaço com 8 caracteres do nome, contagens,
códigos de recusa, tentativas, estado da rede da ponte); nenhum texto de cena, título, e-mail, senha, token ou nome de rede. Mas é um
identificador estável por pessoa (os 8 caracteres do espaço) e horários, mandados sem aviso, e o `slice(-livre)` corta o registro no meio de
uma linha quando a mensagem é longa. *Conserto:* uma linha na janela do feedback ("Vamos anexar os registros da abertura do Writer, sem
textos: <ver>"; com a caixa para tirar), a frase na Privacidade (pt-BR e en), e cortar o anexo só em fim de linha.
**Consertado em 14/12** (ramo `conserto-ra6-m4`): a janela do feedback mostra a marca "Anexar os registros técnicos deste app" (ligada, com
o aviso do que vai e do que não vai, e "Ver o que vai" com o texto que vai; lido uma vez ao abrir), a Privacidade (`legal.privacidade.6.p`,
pt-BR e en) diz que o Writer pode levar os registros, com o código curto do espaço, e o corte é o `juntarDetalhes`
(`packages/interface/src/feedback-detalhes.ts`): as últimas linhas inteiras, com `…`, nunca um pedaço. Teste `feedback-detalhes`.

**RA-6/M5 (já era assim, mas está na área tocada e é elevado): o `aspas` do PowerShell não trata aspas tipográficas.**
**Consertado em 09/12** (ramo `conserto-ra6-m5`): um só `aspasPowerShell` em `computador-regras.ts`, que dobra `'` e as quatro
tipográficas (no PowerShell, cada par vale a segunda: o texto chega igual, então o serial continua comparando certo e a conta com `’` no
nome ganha o atalho em vez do erro); usado em `ambientes.ts`, `computador.ts` e também no `elevar.ts` (o `q` do `Start-Process`, a mesma
regra copiada: o executável e a tarefa ficam na pasta do usuário). Teste "RA-6/M5" do `gravador`: com o serial `x’ -or (calc) -or ‘` (e mais
quatro), a guarda do pendrive, a do sistema e o script do atalho têm o texto inteiro numa string só e nada depois dela além do que já
vinha; no Windows, o analisador do PowerShell de verdade não acha comando `calc` e acha o serial inteiro. Com a regra antiga o teste falha
(`-or (calc) -or` fora da string).
`gravador/src/nucleo/computador.ts:137` e `ambientes.ts:61` (`const aspas = (s) => \`'${s.replace(/'/g, "''")}'\``). O PowerShell lê `’ ‘ ‚ ‛`
(U+2019, U+2018, U+201A, U+201B) como aspa simples: **provado aqui** (`'x’; ''PWNED''; ‘'` encerra a string e dá erro de sintaxe; com
`x’ -or (comando) -or ‘` o texto vira código). Onde isso chega: no atalho novo, `caminho` leva o nome da pasta Área de Trabalho do usuário
(`criarAtalhoReiniciar`: uma conta Windows com `’` no nome quebra o atalho com o erro `atalho`; roda sem administrador, então não ganha
privilégio). **O pior é o que já existia:** `ambientes.ts:72` põe o **número de série do pendrive** (campo do hardware, que quem faz o
dispositivo escolhe) no script que roda **elevado** ao gravar; um pendrive com `’` no serial quebraria a guarda e, feito de propósito,
rodaria código como administrador. Precisa de um dispositivo feito para isso, e da pessoa escolhê-lo e dar o UAC, mas o conserto é barato.
*Conserto:* `aspas` troca também U+2018, U+2019, U+201A e U+201B (dobrando-as, que é o que o PowerShell pede, ou recusando o serial com
caractere fora de ASCII imprimível: o serial entra no script só para comparar), os dois `aspas` viram um só em `computador-regras.ts`, e um
teste com serial `x’ -or (calc) -or ‘` (o script gerado não pode ter nada fora da string). Vale também para `serial` e `letra` de
`guardaDoSistema`.

**Baixos**

**RA-6/B3: o atalho "Reiniciar no Writer OS" roda como administrador num arquivo que o usuário (e qualquer programa dele) pode editar.**
`marcarLnkComoAdministrador` (`SLDF_RUNAS_USER`) numa pasta Área de Trabalho gravável: um programa sem privilégio troca o alvo ou os argumentos
do `.lnk` e, na próxima vez que a pessoa abrir o atalho e aceitar o UAC, roda o que quiser elevado. O UAC mostra o nome do executável (o
`cmd.exe`) e não o do atalho, então a pessoa não distingue. É o risco de todo atalho "como administrador"; só existe porque a pessoa o pediu.
*Conserto possível (se valer o trabalho):* o `.lnk` chama um `.cmd` em `%ProgramData%\Ekfrase\` (só administrador grava) ou, simplesmente, dizer
isso em `atalho.permissao`. Sem pressa. **Consertado em 17/12** (ramo `conserto-ra6-b3`): o `atalho.permissao` (pt-BR e en) diz que o
atalho roda como administrador, que um programa que mexer no arquivo dele poderia rodar outra coisa, e que só vale criar se for usar.

**RA-6/B4: o GUID do atalho se perde se o Writer OS for reinstalado.** O `.lnk` leva o `{guid}` da entrada de firmware de quando foi criado;
reinstalar muda o GUID e o atalho passa a dar erro do `bcdedit` e `pause`. O texto não diz que é preciso recriar. *Conserto:* uma linha em
`atalho.texto` (e o botão do Gravador já recria; deixar claro que recriar troca o arquivo). **Consertado em 17/12** (ramo
`conserto-ra6-b4`): o `atalho.texto` (pt-BR e en) diz que, se o Writer OS for instalado de novo, é preciso criar o atalho de novo, e
que o botão troca o arquivo do antigo pelo novo.

**RA-6/B5: `useLayoutEffect` do foco da VPN descarta o pedido se uma `.camada` de outro dono tem o foco** (`VpnOS.tsx`, `outraCamadaAtiva`): o
`focoPendente` é lido uma vez e, se a camada de fora sai logo depois, ninguém tenta de novo (o foco fica no `body`). Sem perda; a pessoa aperta
Tab. *Conserto:* reler o `focoPendente` quando `outraCamadaAtiva` deixar de valer (um `focusin`/`focusout` no `document` enquanto há pedido).
**Consertado em 17/12** (ramo `conserto-ra6-b5`): `esperarOutraCamadaSair` (`apps/writer/src/computador/foco-espera.ts`) confere a cada
`focusin`/`focusout` (depois que a troca assenta) e a cada 200 ms, por até 10 s, e aplica só se o foco ficou perdido ou dentro da parte
(a camada que levou o foco a outro lugar não é roubada). Teste `writer-foco-espera`.

**RA-6/B6: o popover da nuvem a 360 px não foi visto** (`writer.css:.nuvem-popover`, `right: 0`, `width: min(20rem, 100vw - 1.5rem)`): se o botão
da nuvem estiver a menos de 20 rem da borda esquerda, o popover sai da tela pela esquerda e o texto fica cortado. Não consegui pôr a sessão em
`esperando` para ver o print nesta parte. *Conferir no conserto:* `node scripts/ver.ts` com a sessão `esperando` a 360 px; se sair, `left: 0`
quando faltar espaço (ou `position: fixed` com `inset-inline`). **Consertado em 17/12** (ramo `conserto-ra6-b6`): visto com conta
(o painel normal usa a mesma classe): a 360 px o painel ia de x = −252 a 68, e até ~840 px também (a barra quebra conforme o
conteúdo, então não serve media query). E achado junto: na folha, a nuvem fica na barra de baixo e o painel abria abaixo da tela,
em qualquer largura. O `useLugarDoPainel` (`Nuvem.tsx`) mede ao abrir e a cada mudança da janela: `largo` (fixo, a largura da
tela com `inset-inline`) quando preso à direita do botão não cabe, e `acima` quando o botão está na metade de baixo. Conferido
de 360 a 1280 px, claro e escuro, na estante e na folha.

**Conferido e certo**
- **`ekfrase-voltar`:** `efibootmgr -q -n <BootCurrent>` grava só o `BootNext` (vale uma vez); a ordem de boot (`BootOrder`) nunca muda. O serviço
  é `WantedBy=reboot.target`, `Before=… systemd-reboot.service`, `ConditionPathIsDirectory=/sys/firmware/efi`: roda no reinício e **não** no
  desligar (`poweroff.target` não puxa `reboot.target`). Sem EFI, sem `BootCurrent` ou com o firmware recusando, sai com 0 e o reinício segue. O
  `mount -t efivarfs` é só se faltar e com `|| exit 0`. Nada dá permissão ao usuário `writer`.
- **O atalho do Gravador:** o GUID só entra nos argumentos depois de `GUID_FIRMWARE` (regex estrita; minúsculas) e vem de `bcdedit /enum
  firmware` lido pelo trabalhador elevado (a tarefa `entrada` só LÊ); o comando é `cmd /c "bcdedit /set {fwbootmgr} bootsequence <guid> &&
  shutdown /r /t 5 || pause"`: nada de fora entra, só o GUID validado. O nome do arquivo tira `/\:*?"<>|`. O trabalhador elevado só faz a tarefa
  `entrada` (não escreve nada); o `.lnk` é criado pela janela comum, sem elevar. A `descricao` e o `nome` vêm dos idiomas e passam por `aspas`
  (ver M5 sobre as aspas tipográficas).
- **`diagnostico.ts`:** (ver M4) só códigos, tempos e contagens; 30 registros, no cofre da casca ou no `localStorage`; erro de gravação não derruba.
- **`Nuvem.tsx`:** Esc fecha e devolve o foco ao botão, o popover entra no `aria-expanded`, o foco vai ao "Tentar agora"; cores só de tokens
  (`--papel`, `--tinta`, `--borda`, `--sombra`, `--papel-forte` existem no `tema.css` claro e escuro); textos todos por `t()` (o `idiomas.test.ts` passa).
- **VPN (`7eb6c38`):** `mudarVpns(lista, versao)` descarta resposta atrasada (`versao < versaoAplicada`); o foco virou declarativo e síncrono no
  commit; `ocupado` impede o Enter duplo (`if (!ocupado && …)`); o `setOcupado(false)` vem depois do `lerVpns()`; o `MenuSistema` só foca se
  ninguém (a parte, o usuário ou outra camada) já o fez e cancela o `setTimeout` no cleanup. Só o B5 acima.
- **Recuperação:** `recuperarContaDeRevogado` só roda com `estado 'nucleo'` (a conta já passou), baixa só a estante, marca `semCobertura` só
  nos revogados que o próprio certificado da pessoa revogou (`conferirRevogacao`), reassina com este aparelho; a falha não apaga nada.

**Não lido nesta parte** (não é conserto, é o que falta conferir): o `949f2f6` (`passagem-casca.ts`, 306 linhas de roteiro de teste que não vai
ao produto) e os roteiros `casca-os.spec.ts` (bloco 8) e `teclado.spec.ts` (Carregando) do `5ef2b99`; a `PLANO.md` §14.11 dessa data. Eles só
conferem; o risco é de teste frágil, não de dado. **`npm run teclado`: verde** (o Writer e o Writer OS simulado, 285 passos; a tela Carregando, o popover da nuvem, "Detalhes técnicos" e a VPN passam).

### RA-7 (09/12/2026): a Rede Ekfrase (decisões, §20, `/futuro`, guia do servidor) e as trocas em massa nos textos

Commits lidos por `git show`: `98b5012` (decisões, ARQUITETURA §20, `/futuro`, `SERVIDOR.md`), `d7458ee` (a `/futuro` em linguagem simples e os
diagramas), `33caf6d` (a grafia da marca) e `dde439b` (travessões e ponto e vírgula, 32 arquivos). **Nenhum sério. 4 médios e 5 baixos.** `idiomas`,
`repo` e `castelo` (39 testes) passam; a ponte (`EKFRASE_TESTE_PONTE=1`) **não** foi rodada aqui (ver B3).

**RA-7/M1: a promessa de privacidade mudou de quem faz** (`locales/pt-BR/castelo.json`, `legal.privacidade.2.p`, e o `en`). Antes: "…guardam tudo
no próprio navegador ou computador; **não recebemos** esses textos nem mapas." Agora: "…computador, **sem enviar** esses textos nem mapas." "Não
recebemos" é o que o servidor garante (texto legal, voz do Alcy); "sem enviar" fala do aparelho e, lida com a vírgula, vira só mais uma ação do
usuário. *Conserto:* "…no próprio navegador ou computador. Não recebemos esses textos nem mapas." (e o equivalente em inglês).

**RA-7/M2: "que chega em breve" mudou de objeto** (`hall.balcao.texto`, `hall.balcao.texto_biblioteca`; `_pendrive` está certo). Antes, com ponto e
vírgula: "no seu computador (Windows e Linux), sem internet e com tudo guardado com você (chega em breve, com o Motor Ekfrase);". Agora: "…com tudo
guardado com você, que chega em breve com o Motor Ekfrase)": o "que" volta para "você"/o computador, e parece que o Windows e o Linux é que chegam em
breve (o Writer já tem as duas versões). *Conserto:* "no seu computador (Windows e Linux), sem internet e com tudo guardado com você (em breve, com o
Motor Ekfrase), ou pegando…", como no original, sem o ponto e vírgula depois do parêntese.

**RA-7/M3: a `/futuro` promete no presente o que o Alcy só decidiu como plano** (`futuro.*`, `castelo.json`):
- `futuro.paralelo.p`: "a volta da plataforma escolar Vernákula **já funcionando sem depender de servidor central**": a DEC-P085 só diz que o Vernákula
  volta "quando voltar" e que a X11 sai do roteiro; "sem servidor central" e a promessa de volta não são do Alcy. *Conserto:* "o Vernákula, quando
  voltar" (ou tirar da lista pública).
- `futuro.pilar.1.p`: "Se um servidor cair, os outros **continuam** mantendo tudo no ar" no presente, mas o papel `guarda` é X13/X22 (nada pronto).
  O resto da página marca as etapas, este pilar não. *Conserto:* "vão continuar" ou a etiqueta "Etapa 4" no título do pilar.
- `futuro.paralelo.p` e `limite.*`: o §9 do `REDE.md` diz que **no iPhone o aviso vai vazio** ("mensagem nova", sem conteúdo); a página diz só "avisos no
  Android sem depender do Google". É uma omissão do limite que o Alcy pediu para não esconder (`REDE.md` §8.9). *Conserto:* uma linha em
  `futuro.limite.*` (a conferir `FUTURO`/`LIMITES` no `castelo.test.ts`: `LIMITES = 5` vira 6).

**RA-7/M4: o `DECISOES.md` atribui ao Alcy o que ele não respondeu** (`C:\Projetos\portal-ekfrase\docs\DECISOES.md`, fora do Git). A DEC-P088 cita "Alcy
(05/12, respostas P5–P8 e §8.5)", mas o `REDE.md` §8 responde a P5 e deixa a **P6 em branco** ("vale a recomendação"); a **P7** (`ekfrase.com/p/<endereço>`)
e a **P8** (a placa no castelo depois) não aparecem entre as respostas. Em DEC-P087, o §9 (MLS, "Opus Extra High") é uma **proposta** do `REDE.md`,
não uma resposta. As DEC-P085 a P088 em si batem com o §8 (Vernákula adiado, `guarda`, ICQ + código, notebook pelo Motor, enxame fechado) e com o
`ARQUITETURA.md` §16 e §20 (X11 fora, X12→X13→X14, X19 a X25, X19b MLS). *Conserto:* trocar por "Alcy (P5); P6 a P8 pela recomendação, até ele dizer outra
coisa", e perguntar ao Alcy se quer a P7 (a ponte `/p/`).

**RA-7/B1: frases que ficaram coladas** (`legal.privacidade.12.p`, `.14.p`, `legal.termos.6.p`, `espelho/docs/SERVIDOR.md`). `.12`: "A LGPD garante a você
confirmar que tratamos…" perdeu o "o direito de" ao tirar os dois-pontos; `.14`: virou uma frase de quatro vírgulas ("…em Minha conta, a conexão é
sempre cifrada… e a página…"); `termos.6`: os itens da lista terminam em ponto onde eram "; … ." (só estilo); `SERVIDOR.md`: "…no seu servidor web,
corrija antes de colocar no ar" (vírgula onde era travessão). *Conserto:* uma frase por item e "o direito de" em `.12` (a lista é o que o Alcy lê).

**RA-7/B2: `apps/biblioteca-admin/servidor.ts:161`**: o subtítulo agora é `resto.join(': ')`, mas o `split(/:| — /)` da linha 147 ainda corta nos dois
separadores; um EPUB "Título — Subtítulo" vira "Subtítulo", mas um com dois subtítulos vira "A: B", sem o travessão original. Não perde dado (só
formato); aceitável. *Conferir:* se o Alcy quer que o travessão do EPUB continue sendo um separador reconhecido.

**RA-7/B3: a ponte e o e-mail da turma não foram testados** (`ponte/src/Escolas.php`, `tests/ponte.test.ts`, `ponte/ferramentas/instalar.php`). O e-mail de
matrícula passou de "Inglês — Inglês 1" para "Inglês · Inglês 1" e o teste foi acertado junto; o `instalar.php` troca a turma de exemplo
("Inglês 1 (2026/2)"). Coerentes, mas só rodam com `EKFRASE_TESTE_PONTE=1 npm test` (MariaDB). *Conferir no conserto:* rodar esse bloco.

**RA-7/B4: o `DECISOES.md` e dois docs ainda dizem "Ékfrase"** (sem tocar: o `DECISOES.md` é de fora do Git). A DEC-P022 manda **Ekfrase sem acento** e o
`33caf6d` a cumpre bem: a troca não pegou URL, código, identificador nem nome próprio errado (`Editora Ékfrase` dos três `livro.json`, do `.txt` da
Aradia e do `servidor.ts` virou `Editora Ekfrase`: é a marca, mas é nome de editora impresso nas fichas; *perguntar ao Alcy* se a editora é a marca).
Ficaram, de propósito ou por histórico: a etimologia em `docs/explicado/EKFRASE-EXPLICADO.md:68` (*Ékfrase*, do grego: certa), os `docs/maker/*`
(históricos) e as DEC-P086/P087 ("Rede Ékfrase", "Correio Ékfrase"). *Conserto:* trocar nas DEC-P086 e P087 (o teste só vigia os `locales`).

**RA-7/B5: o `SERVIDOR.md` mostra `"versao":"0.21.0"` na resposta da saúde** (linha ~198); a ponte está na 0.22.0. É um exemplo, mas quem confere
vai achar que algo falhou. *Conserto:* "0.22.0" (ou "a versão atual").
**Consertado em 10/12** junto com o RA-1/M3 (ramo `conserto-ra1-m3`): o exemplo diz `"0.23.0"`, a versão que esse conserto pôs na ponte.

**Conferido e certo**
- **O `ARQUITETURA.md`** (§0, §12.2, §16, §20) bate com o `REDE.md` §8 e §9 e com as DEC-P085 a P088; o limite honesto (aba não recebe conexão), o
  `guarda`, o descritor, o `blobs/*`, o enxame fechado e o "quem vê pode copiar" estão. Nada do Alcy foi trocado, só acrescentado.
- **A grafia da marca:** só `Ékfrase` → `Ekfrase` (sem pegar `ekfrase.com`, `@ekfrase/*`, nomes de arquivo); teste novo em `idiomas.test.ts`.
- **O `dde439b`:** nenhum travessão ficou em `locales/` (o teste novo confere); os `en` trocados casam com os `pt-BR` (o `idiomas` passa, as mesmas chaves
  em dois idiomas); `Escolas.php` e o teste da ponte usam o mesmo separador `·`; nenhum código lê o `—` de volta (só o `split` do `servidor.ts`).
- **A `/futuro`:** rota no `main.tsx`, no `PAGINAS_DO_SITE` e no `publicar/.htaccess` (a regra de reescrita tem `futuro`); só tokens que existem
  (`--frio`, `--frio-claro`, `--erro`, `--erro-fundo`, `--papel`, `--papel-forte`, `--borda`, `--tinta`); diagramas com `aria-hidden` e `aria-label`
  na figura; links do GitHub pelo `LINKS.codigo`; `ARQUITETURA.md` e `SERVIDOR.md` vão ao público.
- **O `SERVIDOR.md`** conferido contra o código: a busca de 8 pastas do `ekfrase_segredos.php` (`Nucleo.php:34`), o `Migracoes::garantir()` com
  `GET_LOCK`, o `ferramentas/instalar.php`, e o `api/index.php` + `api/.htaccess` que a montagem copia de `ponte/publico`.
- **A voz do Alcy:** o varrimento do ponto e vírgula mexeu em ~90 textos legais, de interface e de tutorial. Fora o M1, o M2 e o B1, o sentido
  continua e o tom também (frases mais curtas); as listas de teclas do Writer OS (`os.tutorial.teclas`) ficaram mais claras.

**Ordem final dos consertos (todos os blocos):** 1) **RA-3/M2** (consertado em 09/12, ramo `conserto-ra3-m2`); 2) **RA-6/M5** (consertado em 09/12, ramo `conserto-ra6-m5`); 3) os sérios da
**RA-2** (S1, S2 e S3, consertados em 09/12, ramos `conserto-ra2-s1`, `-s2` e `-s3`); 4) os sérios da **RA-5** (S3, M2, S2, M1 e S1, que leva o RA-3/M1) e então o **RA-6/S1** (usa o ajudante comum do RA-5/S1);
5) a **RA-1** (M1 a M3, B1 a B6); 6) o resto da **RA-2** (M1, M2, B1 a B5) e da **RA-3** (M3, B1 a B5); 7) a **RA-4** (M1, M3, B4, B1, B5, B2;
**M2 e B3 pedem o Alcy antes**); 8) o resto da **RA-5** (M3, B1 a B4); 9) o resto da **RA-6** (M3, M1 e M2, M4, B1 a B6); 10) a **RA-7**, num PR só
de textos (M1, M2, B1) e outro da `/futuro` (M3), por último porque mexe em `locales/` e o Alcy edita ali. Perguntas ao Alcy: RA-1/B7, RA-4/M2 e B3,
RA-3/B4 (respondido em 12/12: basta o aviso; o RA-3/M3 também: nunca), RA-7/M4 (a P7) e RA-7/B4 (a editora).
