# Revisão de segurança da conta com chaves (R2c, 26/11/2026)

Revisão só de leitura (nada do código foi mudado) da conta Ekfrase com chaves, a X2: o `packages/identidade`, a especificação
em `docs/protocolo/identidade/`, o lado do app (`packages/interface/src/chaves.ts`, `aparelho.ts`, `Chaves.tsx`, `Kit.tsx`) e o
lado da ponte (`ponte/src/Chaves.php` e as rotas da conta no `ponte/src/Conta.php`). Também entram o **criar conta** e a
proposta para **confirmar o e-mail** (o pedido do Alcy de 26/11, que vira a X2c), e um defeito que o Alcy achou durante a
revisão: **o kit impresso sai em branco**. Li o código como um atacante leria: o que alguém consegue fazer com um aparelho
roubado, com o e-mail da pessoa, com uma cópia do banco, com um script injetado no site ou com um servidor mal-intencionado.

Revisado no `main` de 26/11/2026 (commit `29b3c1c`). As referências são `arquivo:linha` desse commit.

---

## 1. Em palavras simples (para o Alcy)

**O desenho é bom.** As peças de cifra são as conhecidas, usadas do jeito certo, com os testes oficiais; a senha não vai mais
ao servidor; o app recusa parâmetros fracos mesmo que o servidor peça (o erro que acharam no Bitwarden em 2024 não acontece
aqui); a guarda dividida e as gerações da chave de caixa seguem o que o Proton e o Keybase fazem. **Os problemas estão nas
bordas: na sessão, no e-mail e no navegador.** Os quatro que importam:

1. **Redefinir a senha não derruba quem já estava dentro.** Se roubarem um celular com o site aberto e a pessoa, depois,
   redefinir a senha pelo e-mail (o normal de quem perdeu o celular e esqueceu a senha), o ladrão consegue abrir as chaves
   da pessoa pelo celular roubado. É o mais grave, e o conserto é pequeno.
2. **Dá para entrar numa escola usando um e-mail que não é seu.** O e-mail nunca é confirmado (nem ao criar a conta, nem ao
   trocar o e-mail), e a lista "convites para você" confia nele. Quem souber que a professora X vai ser convidada cria uma conta
   com o e-mail dela e aceita o convite antes dela, como docente da turma (com dados de alunos menores de idade). Já existia
   antes da X2; a confirmação do e-mail (X2c) fecha, e dá para fechar já o atalho.
3. **O site não tem a "regra de quem pode rodar código" (CSP)** que o plano promete (ARQUITETURA §13.2). Se um dia entrar um
   script estranho no site, ele leva as chaves deste aparelho que ficam no navegador.
4. **O kit impresso sai em branco** (o que você achou). Sem o kit no papel, quem esquece a senha e não tem outro aparelho
   perde o que estava cifrado. Não é um ataque, mas é a porta de recuperação.

O resto são coisas médias e pequenas, quase todas sobre o **e-mail ser a chave mestra da conta** (quem tem o e-mail da pessoa
consegue muito) e sobre **senhas fracas** (o servidor não vê a senha, então só o app pode exigir uma senha boa).

**Pode chamar a conta de "segura"?** Ainda não. Primeiro os consertos do §3 (os 1 a 4 acima e os médios que você aprovar);
depois, uma revisão de fora (§7). Até lá, dizer "a senha não vai ao servidor" é verdade; "cifrado de ponta a ponta" ainda não
(os documentos só passam a ser cifrados na X3/X4).

---

## 2. O que está bem (para não mexer)

- **Peças conhecidas, com os testes oficiais:** Ed25519, X25519, HKDF, XChaCha20-Poly1305, HPKE (RFC 9180), Argon2id, BIP39, e
  o mesmo resultado no PHP (`tests/identidade.test.ts` confere contra o `sodium`).
- **O contexto em toda assinatura e em toda caixa** (`chaves.ts:107-110`, `caixa.ts:93-96`): uma assinatura feita para uma coisa
  não vale para outra; uma caixa de um documento não abre como se fosse de outro.
- **A escrita única** (base64url estrito, JSON canônico) dos dois lados: não há duas formas do mesmo dado assinado.
- **O app recusa parâmetros fora da faixa** (`cofre.ts:66-77`, `Chaves.php:143-152`): um servidor não pede um Argon2id fraco
  para adivinhar a senha mais rápido. (Pesquisadores já mostraram esse ataque contra gerenciadores de senha; aqui não funciona.)
- **E-mail que não existe ganha parâmetros falsos e sempre iguais** (`Chaves.php:319-345`), e o login erra igual e no mesmo
  tempo para e-mail que não existe, senha errada e o jeito errado (`Conta.php:634-645`, com o hash falso).
- **A guarda dividida** (`guarda.ts`): nem o aparelho sozinho nem o servidor sozinho abrem a semente. **As gerações da chave de
  caixa** (`geracoes.ts`): o aparelho revogado não recebe a próxima. É o que o Keybase faz com as "per-user keys".
- **A semente da pessoa não fica guardada em aparelho nenhum** (só a cópia cifrada) e é apagada logo depois de usada.
- **O app confere a semente que chega** (`chaves.ts:696`, `388`): uma semente falsa (de outra pessoa) é recusada.
- **O cofre só troca com a assinatura da pessoa** (`Chaves.php:490-505`, `Conta.php:805-810`).
- **O link de redefinir:** 64 letras hex, só o hash no banco, 60 minutos, vale uma vez, os outros links da conta caem
  (`Conta.php:862-866`, `899-923`). O "esqueci" responde igual exista ou não a conta (`Conta.php:859-861`).
- **Os cookies:** `HttpOnly`, `SameSite=Lax`, `Secure` no https, o token CSRF no cabeçalho em todo POST, a sessão nova ao
  entrar (`Conta.php:41-47`, `129-136`, `232-238`). O "lembrar" guarda só o hash do validador e cai se alguém tentar um
  validador errado (`Conta.php:178-185`).
- **Revogar um aparelho tira a sessão e o "lembrar" dele** (`Conta.php:251-260`, `Chaves.php:684`).
- **Um servidor não rebaixa o login** de um e-mail que já entrou com chaves neste navegador (`aparelho.ts:119-136`).

---

## 3. Os achados, por gravidade

| # | Gravidade | O achado | Conserto |
|---|---|---|---|
| A1 | **Alta** | Redefinir (ou trocar) a senha não derruba as sessões abertas; com o cofre trancado, a sessão do aparelho roubado pega a guarda | pequeno |
| A2 | **Alta** | Convite de escola aceito só pelo e-mail da conta, e o e-mail nunca é confirmado | pequeno já; o resto na X2c |
| A3 | **Alta** | Sem CSP nem HSTS no site | médio (testar todo app) |
| A4 | **Alta** (recuperação) | O kit impresso sai em branco | pequeno |
| M1 | Média | O e-mail é a chave mestra: quem o tem leva o cofre antigo, troca a pessoa na hora e os aparelhos da pessoa não conseguem reagir | médio |
| M2 | Média | Argon2id no mínimo da OWASP e senha de 8 sem medidor: com o banco nas mãos, senhas fracas caem | médio |
| M3 | Média | A conta "antiga" (e a falsa) faz o app mandar a senha em claro | pequeno (data de fim) |
| M4 | Média | Tentativas limitadas só por e-mail + IP; "esqueci" sem limite por dia | pequeno |
| M5 | Média | Criar conta diz se o e-mail tem conta, sem limite | X2c |
| M6 | Média | Trocar o e-mail não confirma o novo nem avisa o antigo | X2c |
| M7 | Média | As chaves deste aparelho ficam em claro no navegador | médio |
| M8 | Média | Aprovar outro aparelho é só comparar 6 algarismos e clicar | pequeno |
| M9 | Baixa/Média | A caixa de entrada aceita uma geração falsa e apaga a verdadeira | pequeno |
| B1 | Baixa | O desafio da sessão não muda ao entrar | mínimo |
| B2 | Baixa | O "antigo" falso vai denunciar e-mail que não existe quando as contas antigas acabarem | junto do M3 |
| B3 | Baixa (hoje) | O leitor da Biblioteca põe o HTML do livro direto na página | antes do Books |

### A1 — Redefinir a senha não derruba as sessões abertas (Alta)

**O que é.** Redefinir a senha pelo e-mail apaga os "lembrar" da conta (`Conta.php:935` → `Sessao::esquecerTodos`,
`Conta.php:155-162`), mas **não** as sessões do PHP que estão abertas em outros aparelhos: o `contaId()` só olha se a conta
pediu exclusão e se o aparelho foi revogado (`Conta.php:240-262`). O mesmo vale para trocar a senha (`Conta.php:814-817`).
Com a conta trancada (depois do "esqueci a senha"), a rota `chaves/guarda` entrega a guarda a **qualquer sessão ligada a um
aparelho da conta** que ainda tenha guarda (`Chaves.php:889-932`).

**Como alguém se aproveita.** Roubam o celular com o site aberto (a sessão ligada ao aparelho, a cópia cifrada da semente no
navegador). O ladrão deixa a página pedindo algo a cada poucos minutos, para a sessão não vencer. A pessoa, sem o celular e
sem lembrar a senha, faz o "esqueci a senha". Na mesma hora a conta fica trancada, e a sessão do ladrão pede a guarda, abre a
cópia e fica com **a semente da pessoa**. Com ela, o ladrão assina como a pessoa: revoga os outros aparelhos dela, declara uma
geração nova da chave de caixa só para ele e põe um cofre estragado no lugar (a ponte só confere a assinatura e os
parâmetros, `Chaves.php:496-503`), e a pessoa não consegue mais abrir com a senha nova. O aviso por e-mail chega depois.

**Correção.** Uma "versão da sessão" na conta: uma coluna `contas.sessao_versao` que sobe ao redefinir, trocar a senha, excluir
a conta e começar uma pessoa nova; o `comecarConta` e o `restaurar` guardam a versão na sessão; o `contaId()` compara e
derruba a sessão velha. A sessão de quem acabou de redefinir continua (é a nova). Teste novo no `tests/ponte.test.ts`: uma
segunda sessão aberta não vale mais depois do `conta/redefinir`, e `chaves/guarda` responde `login`. Isso também resolve as
sessões que nunca se ligaram a um aparelho (o `aviso` do `chaves.ts:406`), que hoje não caem com revogação nenhuma.

### A2 — Convite de escola aceito só pelo e-mail da conta (Alta)

**O que é.** "Convites para você" lista os convites abertos para o e-mail da conta (`Escolas.php:578-592`) e aceita pelo
número do convite, sem o código do link, se o e-mail da conta for o do convite (`Escolas.php:728-741`). Só que o e-mail da conta
nunca foi provado: criar conta não confirma (`Conta.php:435-485`) e trocar o e-mail no perfil também não (`Conta.php:744-765`;
pede só a senha da própria conta).

**Como alguém se aproveita.** A escola vai convidar `professora.ana@escola.edu.br` como docente. Alguém que sabe disso (ou
adivinha o padrão de e-mail da escola) cria uma conta com esse e-mail, ou troca o e-mail da própria conta para ele, antes da
professora ter conta. O convite aparece na lista dele, ele aceita e entra como **docente da turma**, vendo os alunos (menores
de idade: LGPD e ECA). Os convites só dão `docente` e `discente` (`Escolas.php:29`), não a administração.

**Correção.** Já (pequeno, sem esperar a X2c): aceitar só pelo código do link do e-mail; a lista "convites para você" mostra o
convite e diz "abra o link que chegou no seu e-mail". Na X2c, com o e-mail confirmado (`contas.email_confirmado_em`), o
aceitar pelo número volta, mas só para conta com o e-mail confirmado.

### A3 — Sem CSP nem HSTS no site (Alta)

**O que é.** O `publicar/.htaccess:43-47` manda `nosniff`, `Referrer-Policy`, `Permissions-Policy` e `X-Frame-Options`, mas não
manda a `Content-Security-Policy` (a regra de onde o site aceita código) nem o `Strict-Transport-Security` (só https). O plano
promete "CSP rígida no site" (ARQUITETURA §13.2).

**Como alguém se aproveita.** Um erro que deixe entrar HTML de quem usa (um nome, um feedback, um mundo do Maker, um livro no
futuro Books) ou uma dependência comprometida roda script na página do site. Esse script lê do navegador as chaves deste
aparelho (a semente do aparelho e as gerações da chave de caixa, `aparelho.ts:8-24`), age com a sessão e pode ler a senha
enquanto a pessoa digita. A CSP não impede todo erro, mas impede o script de vir de fora e de mandar o que leu para fora.

**Correção.** No `publicar/.htaccess`: `Content-Security-Policy` com `default-src 'self'; script-src 'self'; connect-src 'self';
img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; worker-src 'self'; object-src 'none'; base-uri 'none';
form-action 'self'; frame-ancestors 'self'`, primeiro como `Content-Security-Policy-Report-Only` por uns dias, conferindo cada
app (castelo, Vernákula, Maker, Writer com o Worker da senha e o service worker, Biblioteca), depois valendo. E
`Strict-Transport-Security: max-age=31536000` (sem `preload` até ter certeza de que todo subdomínio tem https). É um chat
próprio: precisa abrir cada app com a regra ligada e olhar o console.

### A4 — O kit impresso sai em branco (Alta, para a recuperação)

**O que é.** O Alcy imprimiu o kit em `ekfrase.com/conta` (26/11, 18:55) e saíram 4 páginas em branco. A impressão esconde a
página inteira com `visibility: hidden` e mostra só o kit em posição absoluta (`packages/interface/src/interface.css:428-463`).
Causa provável (a confirmar no conserto): o resto da página continua ocupando o papel (por isso as 4 páginas), e o kit fica
preso dentro de uma camada que no papel não aparece: a janela por cima nasce no fim da página (`Chaves.tsx:76-93`) e, em
"Minha conta", o kit fica dentro da tela da conta, que no castelo tem altura presa e rola.

**Por que é grave.** O kit é a única saída de quem esquece a senha e não tem outro aparelho. Sem imprimir, a maioria não vai
guardar as 12 palavras.

**Correção.** Imprimir o kit numa página só dele, que não depende do app: um `iframe` escondido, da mesma origem, montado com
só o título, a legenda e as 12 palavras numeradas (as cores do papel), e `print()` nele; o mesmo em todo app. Teste com o
Playwright (`page.pdf()` com a mídia de impressão) no castelo (`/conta` e a janela depois de criar conta), no Vernákula e no
Writer: o PDF tem as 12 palavras. Escrever a palavra "imprima" só se a página impressa estiver conferida.

### M1 — O e-mail é a chave mestra da conta (Média)

**O que é.** Quem tem o e-mail da pessoa (a senha do Gmail dela vazou, por exemplo):
- redefine a senha e já entra; o estado da conta **devolve o cofre antigo** mesmo trancado (`Chaves.php:365-374`), e com ele
  dá para tentar adivinhar a senha antiga no computador dele, sem limite. O app não usa o cofre trancado para nada
  (`chaves.ts:399-404`, `756`);
- começa **uma pessoa nova** na mesma hora (`Chaves.php:534-561`): os aparelhos da pessoa saem, e não sai e-mail nenhum avisando;
- e os aparelhos verdadeiros da pessoa **não conseguem reagir**: revogar pede o cofre aberto, e o cofre está trancado com uma
  senha que o atacante escolheu.

Com o celular roubado **e** o e-mail, o ladrão abre a cópia do celular (o §5.6 já diz isso); o aviso por e-mail não ajuda,
porque vai para a caixa que ele controla.

**Comparação.** No Keybase, a conta sem aparelho nem kit só recomeça depois de **7 dias de espera**, com aviso; no Proton e no
Bitwarden, redefinir pelo e-mail nunca devolve os dados cifrados sem o kit ou outro aparelho.

**Correção.** (a) Não devolver o `cofre` enquanto a conta estiver trancada (pequeno). (b) Mandar e-mail ao começar uma pessoa
nova (pequeno). (c) Para decidir: um **tempo de espera** (por exemplo 72 horas) depois de redefinir pelo e-mail, antes de a
ponte entregar a guarda ou aceitar uma pessoa nova, com o aviso nos aparelhos da pessoa. (d) Para decidir: **"Tirar este
aparelho" assinado por outro aparelho da pessoa**, sem a senha: a ponte confere a assinatura do aparelho (o certificado dele
vale), apaga a guarda e as sessões do aparelho perdido; a revogação de verdade (a geração nova) vem quando o cofre abrir. O
(c) e o (d) juntos fazem a pessoa ganhar a corrida contra quem tem o e-mail dela.

### M2 — Senhas fracas caem se levarem o banco (Média)

**O que é.** O cofre usa o Argon2id no mínimo da OWASP (19 MiB, 2 passadas: `cofre.ts:46`) e a senha mínima é 8 caracteres,
conferida só no app (`chaves.ts:500`, `529`, `561`, `788`; o servidor nem pode conferir, porque não vê a senha). Com uma cópia
do banco (o cofre de todo mundo), dá para testar senhas comuns contra cada cofre no computador do atacante. Uma senha da lista
das mais usadas cai em minutos; uma frase de 4 palavras sorteadas, não. No Bitwarden, o Argon2id padrão é de 64 MiB, 3
passadas e 4 faixas.

**Correção.** (a) No app, recusar as senhas mais comuns (uma lista dentro do app, sem rede) e mostrar a força da senha,
sugerindo uma frase; (b) um Argon2id em WebAssembly (ex.: o `hash-wasm`, MIT, sem rede) deixa 64 MiB rápido até no celular, e
aí o padrão sobe para 64 MiB e 3 passadas; as contas de agora sobem no próximo login (o app refaz o cofre com os parâmetros
novos e manda a chave de entrar nova, como já faz ao trocar a senha).

### M3 — A conta "antiga" faz o app mandar a senha em claro (Média)

**O que é.** Quando a ponte diz que a conta é "antiga", o app manda a senha em claro uma última vez (`chaves.ts:448-467`). Para
um e-mail que não existe, a ponte diz "antiga" em metade dos casos, de propósito, para não revelar quem tem conta
(`Chaves.php:340-342`). Resultado: **quem digita o e-mail errado manda a senha em claro em metade das vezes**; e um servidor
mal-intencionado (o "Servidor: Outro…" do Writer no computador) só precisa dizer "antiga" para receber a senha de quem nunca
entrou com chaves naquele aparelho.

**Correção.** Uma data de fim para a troca das contas antigas (são poucas; a conta de teste e as de antes da X2): depois dela,
o app nunca mais manda senha em claro, a ponte responde sempre `antigo: false`, e quem sobrou entra pelo "esqueci a senha"
(que cria as chaves). No Writer do computador e no Writer OS, nunca mandar a senha em claro para um servidor que não seja o
`ekfrase.com`.

### M4 — Limite de tentativas (Média)

**O que é.** Errar o login bloqueia por e-mail **e IP** (`Conta.php:624-645`): com muitos IPs, dá para tentar senhas de uma
conta sem parar (cada palpite custa um Argon2id, barato numa placa de vídeo). O "esqueci a senha" manda um e-mail a cada 2
minutos por conta, de qualquer IP (`Conta.php:855-858`): até 720 e-mails por dia na caixa de alguém.

**Correção.** Um limite por conta, sem IP (por exemplo 20 erros por hora, com espera crescente, sem bloquear de vez para não
virar arma contra a pessoa), e no máximo 5 links de redefinir por conta por dia.

### M5 — Criar conta diz quem tem conta (Média)

**O que é.** `conta/criar` responde `email_usado` (`Conta.php:458-460`), e o erro não conta no limite (só a conta criada conta,
`Conta.php:478`): com um pacote de chaves feito uma vez, dá para testar milhares de e-mails e saber quais têm conta no Ekfrase.

**Correção.** A X2c (§5): a resposta passa a ser sempre a mesma.

### M6 — Trocar o e-mail sem confirmar (Média)

**O que é.** O perfil troca o e-mail com a senha atual, sem mandar link para o e-mail novo e sem avisar o antigo
(`Conta.php:744-765`). Quem descobre a senha troca o e-mail, e a pessoa perde o "esqueci a senha"; um erro de digitação deixa a
própria pessoa sem recuperação. E é o caminho do A2.

**Correção.** Na X2c: o e-mail novo só vale depois do link que chega nele; o antigo recebe um aviso com "não fui eu", que desfaz
a troca por 7 dias.

### M7 — As chaves deste aparelho ficam em claro no navegador (Média)

**O que é.** O navegador guarda a semente do aparelho e os segredos das gerações da chave de caixa como texto
(`aparelho.ts:8-24`). Quem tiver um script na página (A3) ou uma extensão maliciosa leva tudo de uma vez e usa depois, de
outro lugar. É o limite do navegador (o §13.2 já diz que quem protege o navegador é a conta do computador), mas dá para
melhorar.

**Correção.** No https, guardar o par do aparelho e as gerações como chaves **não exportáveis** do próprio navegador (o
WebCrypto já faz Ed25519 e X25519 no Chrome, no Firefox e no Safari atuais), no IndexedDB: um script injetado usa as chaves
enquanto a página está aberta, mas não consegue levá-las embora. Na página `http://` da rede local, onde o WebCrypto não existe,
fica como está. Vale fazer junto da X3 (o armazém no IndexedDB nasce lá).

### M8 — Aprovar outro aparelho é só comparar e clicar (Média)

**O que é.** O aparelho antigo lista os pedidos e mostra o código de 6 algarismos para a pessoa comparar com o do aparelho novo
e clicar em aprovar (`chaves.ts:959-990`). Se quem pediu é um atacante (que redefiniu a senha pelo e-mail, M1), a pessoa não
está vendo a tela dele: comparar não protege, e um clique distraído entrega a semente.

**Correção.** Em vez de comparar, **digitar** no aparelho antigo o código que aparece no novo (só quem está com o aparelho novo
na mão sabe o código); o texto diz "só aprove se você está com o aparelho novo agora". No Motor, o pareamento com PAKE (já
planejado, ARQUITETURA §9.3).

### M9 — A caixa de entrada aceita uma geração falsa (Baixa/Média)

**O que é.** Ao ler a caixa de entrada, o app guarda qualquer `caixa-da-pessoa:<g>` que abra, **por cima** da geração que já
tinha, sem conferir com a declaração da pessoa (`chaves.ts:369-381`); a ponte aceita caixas de qualquer contexto de qualquer
aparelho da conta (`Chaves.php:759-788`). Quem tem uma sessão ligada a um aparelho da conta (ou o próprio servidor) troca a
geração guardada por uma falsa: não vaza nada (quem manda chaves usa a pública declarada e assinada), mas o aparelho deixa de
abrir o que chegar.

**Correção.** Não sobrescrever uma geração que já existe; conferir que a pública do segredo é a da declaração daquela geração (a
ponte guarda todas as declarações, não só a última); a ponte aceita `caixa-da-pessoa:<g>` só pela rota de revogar.

### B1 — O desafio da sessão não muda ao entrar (Baixa)

`Sessao::desafio()` nasce uma vez por sessão (`Conta.php:81-87`) e o `comecarConta` não o troca (`Conta.php:129-136`): uma prova
vale a sessão toda. Não achei como abusar, mas o certo é trocar o desafio ao entrar e depois de cada prova aceita.

### B2 — O "antigo" falso vai denunciar quem não tem conta (Baixa)

Quando as contas antigas acabarem, `antigo: true` só vai aparecer para e-mail que não existe (`Chaves.php:340-342`). Resolve-se
junto do M3: depois da data de fim, sempre `false`.

### B3 — O leitor da Biblioteca e o HTML do livro (Baixa hoje)

`apps/biblioteca/src/Leitor.tsx:149` põe o HTML do capítulo com `innerHTML` na página do site. Hoje os livros são só os do Alcy,
montados no build (confiáveis). Antes do Ekfrase Books (livros que a pessoa traz), o leitor precisa abrir o livro num `iframe`
com `sandbox` ou limpar o HTML; senão um EPUB com `<img onerror=…>` roda script no site (e o A3 vira problema de verdade).

---

## 4. O que só um servidor mal-intencionado consegue (o limite do site)

No **site**, quem entrega o código do app é o próprio servidor. Se alguém tomar a Hostinger, pode trocar o JavaScript e pegar a
senha na hora em que a pessoa digita: nenhuma cifra no navegador evita isso (vale também para o cofre do Bitwarden e para o
Proton na web). A proteção contra **um banco vazado** e contra **um servidor que só olha** é real; contra **um servidor que muda
o código**, só os apps instalados (o Writer no computador, o Writer OS, o Motor), que trazem o código lacrado pelo minisign. A
página de Privacidade deve dizer isso com essas palavras quando falar de cifra.

Ainda nesse limite: no login a ponte recebe a chave de entrar (não a senha). Quem a pegar no caminho entra na conta (mas não
abre o cofre). O Bitwarden faz igual. O próximo passo, quando houver tempo, é o OPAQUE (RFC 9807, 2025), em que o servidor
confere a senha sem receber nada que sirva para entrar de novo; não é para agora.

---

## 5. Criar conta com confirmação por e-mail (a X2c)

**Hoje** (`Conta.php:435-485`): `conta/criar` recebe nome, e-mail e o pacote das chaves, cria a conta e já entra. Ninguém
confere se o e-mail é de quem criou (é o caminho do A2), e `email_usado` diz quem tem conta (M5).

**O desenho que eu recomendo** (o mesmo do `COMECAR.md`, agora detalhado):

1. **Passo 1: nome e e-mail.** `POST conta/criar {nome, email, idioma, app, site}` (sem chaves). A ponte responde **sempre**
   `{ok:true, modo:"email"}` ("enviamos um link para o seu e-mail") e, depois da resposta:
   - e-mail sem conta: guarda o cadastro pendente (`cadastros`: e-mail, nome, idioma, app, o hash do código, vale 24 h, tentativas)
     e manda o e-mail **"Termine o seu cadastro"**, com a cara do app, com o **link** e um **código curto**;
   - e-mail que já tem conta: manda **"Você já tem conta no Ekfrase. Esqueceu a senha?"**, com o link do "esqueci a senha".
   Ninguém descobre quem tem conta. Limites: 5 por hora por IP e 3 por dia por e-mail; um e-mail a cada 2 minutos.
2. **Passo 2: o link ou o código.** O link abre `ekfrase.com/<app>/cadastro/<código>` (endereço novo no `enderecos.ts` e no
   `docs/ENDERECOS.md`), no app de onde a pessoa veio. A tela mostra o nome e o e-mail, pede a senha (com a força da senha,
   M2), as chaves nascem naquele aparelho e o kit aparece (o pacote de hoje, sem mudança). `POST conta/cadastro {codigo,
   chaves}`: a ponte confere o código (hash, prazo, uma vez só), cria a conta com `email_confirmado_em = agora`, entra.
   - **O código curto:** 8 letras de um alfabeto sem letras parecidas (sem 0/O, 1/I/L), em dois blocos (`KQ7M-3XPA`), cerca
     de 40 bits; no máximo 5 tentativas por cadastro, 24 h. A tela de onde a pessoa pediu fica esperando com um campo
     "Digite o código que chegou": assim ela termina no mesmo aparelho, mesmo que o e-mail abra no celular.
3. **O Writer OS (sem navegador)** e o Writer no computador: usam o código curto. A pessoa lê o e-mail no celular e digita o
   código no Writer OS. Nada de link.
4. **Servidor sem e-mail** (rede local, o servidor próprio de alguém, o teste local): `conta/criar` responde
   `{ok:true, modo:"direto"}` e cria na hora, como hoje (com `email_confirmado_em` vazio). O app sabe pelo `modo`, que é do
   servidor inteiro e não revela nada da conta.
5. **O convite de escola já prova o e-mail:** aceitar o convite pelo link com uma conta nova cria a conta sem outro e-mail
   (o e-mail da conta é o do convite, e ele fica confirmado).
6. **Trocar o e-mail** (M6) usa o mesmo cadastro: link no e-mail novo, aviso com "não fui eu" no antigo.
7. **As contas de agora** continuam valendo, com `email_confirmado_em` vazio: "Minha conta" mostra "Confirme o seu e-mail"
   (manda o link). Só aceitar convite pela lista (A2) pede o e-mail confirmado; o resto funciona igual.
8. **O primeiro acesso de um site** (o código de instalação) continua sem e-mail.
9. **App de antes** (o PWA velho em cache) que mandar `conta/criar` com as chaves num servidor com e-mail: `versao` (atualize).

**O que muda no código:** a migração `0003` (a tabela `cadastros`, a coluna `contas.email_confirmado_em`); as rotas
`conta/criar` (passo 1), `conta/cadastro` (ver e terminar), com os testes no `tests/ponte.test.ts`; os e-mails `cadastro` e
`ja_tem_conta` (`locales/*/emails.json`, pt-BR e en); o `criarConta` do `chaves.ts` em dois passos; o `FormConta` com a tela
de espera e o campo do código; a tela `cadastro/<código>` em todo app (como a de redefinir); a conta de teste refeita com um
e-mail que receba de verdade.

---

## 6. Comparação com o Bitwarden, o Keybase e o Proton

| | Ekfrase (X2) | Bitwarden | Keybase | Proton |
|---|---|---|---|---|
| A senha vai ao servidor? | não; vai a chave de entrar | não; vai um hash da senha | não | não (SRP) |
| O que o servidor guarda para o login | `password_hash` da chave de entrar | hash do hash | chaves dos aparelhos | verificador SRP |
| Derivar da senha | Argon2id 19 MiB, t=2 | PBKDF2 (padrão) ou Argon2id 64 MiB, t=3, p=4 | scrypt | bcrypt |
| Recusa parâmetros fracos do servidor | sim | sim, nas versões recentes | n/a | n/a |
| Chaves por aparelho | sim, com certificado | não | sim (o "sigchain") | não |
| Gerações ao revogar aparelho | sim (chave de caixa) | não | sim (per-user keys) | não |
| Kit de recuperação | 12 palavras | código de recuperação (só 2FA) | "paper key" | frase de recuperação ou arquivo |
| Recuperar por outro aparelho | sim (guarda dividida) | não | sim (aparelho provisiona) | sim (recuperação pelo aparelho) |
| Redefinir pelo e-mail | sim; os dados cifrados esperam o kit ou outro aparelho | não existe (perde o cofre) | recomeça a conta, **7 dias de espera** | sim; os dados antigos esperam a frase |
| Confirma o e-mail ao criar | **não** (X2c) | sim | sim | sim |
| Aparelho novo confirmado por e-mail | não | sim (para quem não tem 2FA) | n/a (aparelho provisiona) | não |
| Sessões caem ao redefinir | **não** (A1) | sim | n/a | sim |

O que vale copiar: a espera do Keybase (M1c), a confirmação do e-mail de todos, e a verificação do aparelho novo do Bitwarden
(um código por e-mail ao entrar num aparelho desconhecido) como reforço opcional, para quando a senha vazar.

---

## 7. O que precisa de revisão de fora antes de dizer "segura"

1. **A especificação `docs/protocolo/identidade/` inteira e o `packages/identidade`**, por alguém que revisa cifra: o HPKE foi
   montado por nós sobre as peças do `@noble` (passa nos vetores do RFC, mas montagem própria pede outro par de olhos), o
   `argon2` do `@noble/hashes` ficou fora da auditoria dele, e os fluxos novos (a guarda dividida, os pedidos, as gerações).
2. **As rotas `chaves/*` e da conta na ponte**, como teste de invasão: sessões, limites, a corrida entre a pessoa e quem tem o
   e-mail dela (M1).
3. **O site com a CSP ligada** (A3): um teste de XSS nos lugares em que entra texto de quem usa (nomes, feedback, Maker, escolas).
4. **Depois da X4:** os envelopes e as chaves de documento (esta revisão volta, como já diz o §13.3).

Uma revisão profissional custa dinheiro; até lá, a mesma lista pode ir a uma comunidade (o fórum do repositório público) com
a especificação, que já é pública.

---

## 8. A ordem (decidida pelo Alcy em 26/11/2026)

O Alcy aprovou: os urgentes primeiro, o desenho do §5 como está (as contas de agora com o aviso "Confirme o seu e-mail"), e
três reforços: a espera de 72 h com o "tirar aparelho" (M1c e M1d), a data de fim das contas antigas (M3) e digitar o código
ao aprovar (M8). A conta de teste vai usar o Gmail dele com `+ekfrase-teste`. Os prompts estão no `COMECAR.md`.

1. **X2c-1, os consertos urgentes:** A1 (a versão da sessão), A2 (o convite só pelo código), A4 (o kit impresso), M1a e M1b
   (não devolver o cofre trancado; e-mail ao começar pessoa nova), M8, M9 e B1. **Feito em 26/11/2026 (noite), ponte 0.10.1.**
2. **X2c-2, o e-mail:** o §5 inteiro (criar conta em dois passos, trocar o e-mail, as contas de agora), M3 com B2, M4 e M5.
   **Feito em 27/11/2026:** a ponte 0.11.0 (parte 1) e as telas em todo app (X2c-2b: a espera com o código, a página
   `cadastro/<código>`, "Confirme o seu e-mail", o convite que cria a conta na hora, as contas de exemplo trocadas).
3. **X2c-3, a CSP e o HSTS:** A3, testando todo app. **Feito em 27/11/2026:** a regra do A3 no `publicar/.htaccess`, valendo
   desde o primeiro dia (sem o "Report-Only": testada em todo app antes), com um único ajuste: `base-uri 'self'` no lugar de
   `'none'` (o `html2canvas-pro` do print do feedback põe um `<base>` no clone da página). `Strict-Transport-Security` de 1 ano,
   sem `preload`.
4. **X2c-4, a corrida contra quem tem o e-mail:** M1c e M1d. **Feito em 27/11/2026, ponte 0.11.1:** a espera de 72 h
   depois de redefinir pelo e-mail (a guarda, o pedido de aparelho novo e a pessoa nova esperam; o kit abre na hora) e o
   pedido assinado pelo aparelho, sem a senha e sem sessão (`chaves/desafio` + `chaves/assinado`, contexto
   `pedido-aparelho`, especificação §13): o aviso "Não foi você?", **tirar** outro aparelho e, aprovado pelo Alcy,
   **cancelar a redefinição** (a senha de antes volta, quem redefiniu sai). O tirado é revogado de vez quando o cofre abre.
   O limite que fica: quem tem o e-mail **e** um aparelho da pessoa ainda não tirado também assina; os dois correm, e o kit
   decide (ARQUITETURA §5.6).

**Fora por agora** (no `FUTURO.md`): M2 (a senha mais forte: Argon2id em WebAssembly e a lista de senhas comuns) e M7 (as
chaves do aparelho não exportáveis no navegador, que eu recomendo junto da X3). B3 entra no plano do Books.
