# Como montar um servidor próprio do Ekfrase (a ponte PHP)

Este guia mostra como hospedar o servidor atual do Ekfrase (`ponte/`, em PHP, licença **AGPL-3.0-or-later**) em uma hospedagem comum com PHP e MariaDB/MySQL, ou em um servidor Linux próprio (VPS, servidor da escola ou Raspberry Pi).

> **Em desenvolvimento:** numa etapa futura do roteiro (**X13**, veja [`ARQUITETURA.md`](ARQUITETURA.md)), chegará também o **Servidor Ekfrase** em Node.js (executável único, Docker e imagem para Raspberry Pi), com o mesmo protocolo de API e suporte a rede local. Enquanto ele não sai, a ponte PHP já atende contas, sincronização cifrada e arquivos.

## O que este servidor faz (e o que ele não lê)

- Os documentos dos apps no núcleo novo (**Maker**, **Writer** e **Notas**) são **cifrados de ponta a ponta no aparelho da pessoa** antes de sair. O servidor atua apenas como **guarda cego** (`docs/*`): ele confere a assinatura do aparelho, guarda os envelopes cifrados e os repassa para outros aparelhos ou colaboradores.
- Mesmo que alguém invada o servidor, os conteúdos cifrados e a chave mestra do cofre da pessoa não ficam lá em claro.
- **Marca vs código:** você pode hospedar o código para você, sua escola, sua igreja ou sua comunidade sem pedir licença, desde que não apresente o seu serviço como o oficial `ekfrase.com` nem use o nome e a logo do Ekfrase como se fossem seus. Veja [`../TRADEMARK.md`](../TRADEMARK.md) ("O castelo num portal seu").

---

## Requisitos

1. **PHP 8.2 ou superior** com as extensões:
   - `pdo_mysql` (obrigatória)
   - **`sodium`** (obrigatória para conferir assinaturas Ed25519; sem ela, `/api/v1/saude` responde `"sodium": false` e o cadastro/sincronização de chaves recusa operar com `sem_sodium`)
   - `mbstring`, `fileinfo`, `gd`, `zip`, `openssl`
2. **MariaDB 10.6+ ou MySQL 8.0+** (conjunto `utf8mb4`; recomenda-se `max_allowed_packet` de pelo menos `16M` para bases maiores de documentos).
3. **Servidor web com HTTPS:**
   - **Apache** com `mod_rewrite` e `mod_headers` ativos (o projeto já traz os `.htaccess` prontos na raiz e em `api/` e `api/_ponte/`); ou
   - **Nginx** configurado com as regras equivalentes mostradas abaixo.
4. **Node.js 24** (a versão do `.nvmrc`) na máquina onde você monta os arquivos com `npm run publicar` (o servidor em produção não precisa de Node.js, só de PHP e MariaDB).

---

## Passo 1 — Montar os arquivos do site

No seu computador (ou no servidor de build), clone o repositório público e gere a pasta `publicacao/`:

```sh
git clone https://github.com/cyfilho/ekfrase.git
cd ekfrase
npm ci
npm run publicar
```

A pasta `publicacao/` sai pronta para ser enviada à pasta pública do seu domínio (por exemplo `public_html/`):

- Raiz (`index.html`, `assets/`, `.htaccess`, `img/`, `motor/`) — a página inicial, o castelo e a caixa de plugins;
- `maker/`, `writer/`, `notas/`, `biblioteca/` — os apps;
- `api/index.php` e `api/.htaccess` — a entrada da API (`/api/v1/...`);
- `api/_ponte/` — o código PHP da ponte, os arquivos SQL (`sql/`) e os modelos de e-mail (`temas-email/`, `locales/`), protegidos pelo `.htaccess` para não serem baixados diretamente pelo navegador.

> **Só a API para o Writer no computador:** se você quiser subir apenas a ponte para usar em **"Servidor: Outro…"** no Ekfrase Writer desktop/OS, ainda precisa ao menos de `api/` completo (incluindo `api/_ponte/locales` para os e-mails) e do arquivo de segredos fora da pasta pública.

---

## Passo 2 — Banco de dados e pasta de arquivos

1. Crie um banco vazio no MariaDB/MySQL (ex.: `ekfrase`) com charset `utf8mb4` e collation `utf8mb4_unicode_ci`, e um usuário com permissão total apenas nesse banco.
2. Crie uma pasta **fora da pasta pública** (`public_html`) para guardar arquivos enviados e anexos de feedback, com permissão de escrita apenas para o usuário do PHP (ex.: `/home/seu-usuario/ekfrase_arquivos/`).

**Não precisa importar SQL à mão:** no primeiro pedido HTTP, `Migracoes::garantir()` (`ponte/src/Migracoes.php`) aplica `api/_ponte/sql/esquema.sql` e todas as migrações em `api/_ponte/sql/migracoes/` automaticamente, usando trava no banco (`GET_LOCK`).

Se preferir aplicar o esquema pela linha de comando antes de abrir o site:

```sh
EKFRASE_SEGREDOS=/caminho/para/ekfrase_segredos.php php api/_ponte/ferramentas/instalar.php
```

---

## Passo 3 — Criar o arquivo `ekfrase_segredos.php`

Crie o arquivo `ekfrase_segredos.php` **fora da pasta pública** (por exemplo, um nível acima de `public_html/`, no diretório da sua conta de hospedagem). A ponte (`ponte/src/Nucleo.php`) sobe até 8 pastas acima de `api/_ponte/src/` procurando `ekfrase_segredos.php` automaticamente — ou lê o caminho da variável de ambiente `EKFRASE_SEGREDOS`.

Proteja o arquivo para que outros usuários do sistema não o leiam (`chmod 640 ekfrase_segredos.php` ou `0600`, conforme o dono do processo PHP).

Modelo completo comentando cada chave aceita pela ponte:

```php
<?php
// Fica FORA de public_html (nunca dentro da pasta pública nem no Git).
return [
    'ambiente' => 'producao',

    // Endereço público exato do seu servidor (usado nos links de e-mails e origem).
    'site' => 'https://seu-dominio.exemplo',

    // Nome exibido pelo Ekfrase Writer ao conectar em "Servidor: Outro…".
    'nome_servidor' => 'Meu Servidor Ekfrase',

    // Banco MariaDB / MySQL (obrigatório).
    'banco' => [
        'host' => '127.0.0.1',
        'porta' => 3306,
        'nome' => 'ekfrase',
        'usuario' => 'ekfrase_user',
        'senha' => '<senha-do-banco>',
    ],

    // Pasta fora de public_html onde ficam documentos antigos e anexos de feedback.
    'arquivos' => '/home/seu-usuario/ekfrase_arquivos',

    // IMPORTANTE: ligue como true para que todas as contas criadas no servidor
    // possam sincronizar documentos cifrados (docs/*) e usar o núcleo no Maker, Writer e Notas.
    // Sem isso (false), apenas contas listadas na tabela equipe_ekfrase conseguem gravar.
    'docs_para_todos' => true,

    // Texto secreto longo e aleatório usado como sal/chave HMAC do servidor (opcional, recomendado).
    // Nunca altere depois que já houver contas em produção, ou use um valor próprio gerado por você.
    'chave_servidor' => '<texto-secreto-gerado-por-voce>',

    // Código opcional (mínimo 8 caracteres) para criar a primeira conta de administração
    // pela rota POST /api/v1/conta/primeira em um banco recém-instalado (antes da 1ª conta).
    'codigo_instalacao' => '<codigo-opcional-de-instalacao>',

    // Limites opcionais (os números abaixo são os padrões da ponte).
    'cota_mb' => 200,          // cota padrão (MB) em documentos/escrita (500 MB em docs/*)
    'arquivo_max_mb' => 100,   // tamanho máximo por arquivo enviado
    'docs_mb_por_hora' => 256, // banda máxima por conta por hora em docs/*

    // Envio de e-mails por SMTP (esqueci minha senha, confirmação de cadastro, convites).
    // Se omitir esta seção ou deixar senha vazia / 'COLE_AQUI', o servidor entra em
    // modo direto: contas são criadas na hora sem verificação por e-mail.
    'email' => [
        'host' => 'smtp.seu-dominio.exemplo',
        'porta' => 465,        // 465 (ssl) ou 587 (tls / STARTTLS)
        'seguranca' => 'ssl',
        'usuario' => 'nao-responda@seu-dominio.exemplo',
        'senha' => 'COLE_AQUI',
        'remetente' => 'nao-responda@seu-dominio.exemplo',
    ],
];
```

> **Sobre o cadastro sem SMTP:** quando `'email'` não está configurado (ou tem `'COLE_AQUI'`), a rota de cadastro opera em modo `"direto"` (útil em servidores de intranet sem internet). Nesse modo, a recuperação de senha por e-mail fica desligada: quem cria conta depende ainda mais do **kit de recuperação de 12 palavras**.

---

## Passo 4 — Subir os arquivos e configurar Apache ou Nginx

Envie todo o conteúdo de `publicacao/` para a raiz web do domínio (`public_html/`).

### Apache (padrão de hospedagens compartilhadas)

Os arquivos `.htaccess` gerados em `publicacao/` já cuidam de:
- redirecionar para HTTPS;
- entregar `/index.html` nas rotas limpas do portal (`/apps`, `/conta`, `/sobre`, `/futuro`, `/conferir`…);
- entregar `/maker/index.html`, `/writer/index.html`, `/notas/index.html` e `/biblioteca/index.html` nas rotas internas dos apps;
- encaminhar `/api/...` para `/api/index.php`;
- bloquear completamente `/api/_ponte/` (`Require all denied` em `publicar/api/_ponte/.htaccess`);
- aplicar a **Content-Security-Policy (CSP)** do site e a CSP mais fechada da caixa de plugins em `/motor/`.

### Nginx (se não usar Apache)

Em Nginx, os arquivos `.htaccess` são ignorados. Garanta regras equivalentes no bloco `server`:

```nginx
# Bloqueia acesso direto ao código da ponte, arquivos SQL e templates de e-mail
location ^~ /api/_ponte/ {
    deny all;
    return 403;
}

# API PHP
location /api/ {
    try_files $uri /api/index.php?$query_string;
}

location ~ \.php$ {
    include fastcgi_params;
    fastcgi_param SCRIPT_FILENAME $document_root$fastcgi_script_name;
    fastcgi_pass unix:/run/php/php8.2-fpm.sock;
}

# Apps em subpastas
location /maker/      { try_files $uri $uri/ /maker/index.html; }
location /writer/     { try_files $uri $uri/ /writer/index.html; }
location /notas/      { try_files $uri $uri/ /notas/index.html; }
location /biblioteca/ { try_files $uri $uri/ /biblioteca/index.html; }

# Redireciona /vernakula (app adiado em 05/12/2026) para /apps
location ~ ^/vernakula(/.*)?$ {
    return 302 /apps;
}

# Portal e páginas do site (castelo)
location / {
    try_files $uri $uri/ /index.html;
}
```

Mantenha também os cabeçalhos de segurança de `publicar/.htaccess` (`X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`, `Strict-Transport-Security` e `Content-Security-Policy`, incluindo a CSP estrita para `/motor/`).

---

## Passo 5 — Conferir se tudo está funcionando

Depois de publicar, teste estes quatro pontos:

1. **Saúde e sodium:** abra `https://seu-dominio.exemplo/api/v1/saude`.
   Deve responder HTTP 200 com algo como:
   ```json
   {"ok":true,"versao":"0.21.0","sodium":true}
   ```
   Se `"sodium": false`, habilite a extensão `sodium` do PHP antes de continuar.

2. **Pasta `_ponte` trancada:** abra `https://seu-dominio.exemplo/api/_ponte/sql/esquema.sql`.
   **Tem que devolver 403 Forbidden.** Se o navegador mostrar o conteúdo do arquivo, a proteção de diretório não está ativa no seu servidor web — corrija antes de colocar o servidor no ar.

3. **Protocolo de escrita/núcleo:** abra `https://seu-dominio.exemplo/api/v1/escrita/servidor`.
   Deve responder JSON com `"nucleo": true` e o `"nome"` que você colocou em `nome_servidor`.

4. **Primeira conta e equipe:**
   - Crie sua conta normalmente pela tela de entrar do site (ou, se configurou `codigo_instalacao` num banco vazio, pela rota `POST /api/v1/conta/primeira`).
   - Se criou a conta pelo site e quiser acesso ao painel administrativo (`/equipe`: feedbacks e painel de contas/visitas), adicione o ID da sua conta na tabela `equipe_ekfrase`:
     ```sql
     INSERT IGNORE INTO equipe_ekfrase (conta_id)
     SELECT id FROM contas WHERE email = 'seu-email@exemplo';
     ```

---

## Conectar o Ekfrase Writer (computador ou Writer OS) ao seu servidor

No **Ekfrase Writer** no computador ou no pendrive **Writer OS**:

1. Abra a tela de entrar na conta.
2. Em **Servidor**, escolha **Outro…**.
3. Informe o endereço do seu servidor (`https://seu-dominio.exemplo`).
4. O aplicativo consulta `/api/v1/escrita/servidor`, mostra o nome do seu servidor e passa a sincronizar por ele, sempre com cifra de ponta a ponta.

---

## Atualizar e fazer backup

- **Atualizar:** puxe o código novo (`git pull`), rode `npm ci && npm run publicar` e substitua os arquivos de `publicacao/` no servidor. As novas migrações SQL rodam sozinhas no primeiro pedido.
- **Backup completo:** faça backup regular de três coisas, guardadas em lugar seguro:
  1. Dump do banco MariaDB/MySQL (`mysqldump`);
  2. A pasta apontada por `'arquivos'` (`ekfrase_arquivos/`);
  3. O arquivo `ekfrase_segredos.php`.

---

## Rodar no seu próprio computador (testes sem Apache/Nginx)

Para testar a ponte localmente com o servidor embutido do PHP:

1. Garanta PHP 8.2+ (com `sodium` e `pdo_mysql`) e MariaDB rodando.
2. Crie um arquivo de segredos de teste com `'ambiente' => 'dev'`, um banco terminado em `_dev` e `'email_pasta' => '/tmp/ekfrase-emails'` (em vez de gravar SMTP real, os e-mails são salvos em `.eml` e `.html` nessa pasta).
3. Rode o instalador e ligue a ponte:
   ```sh
   EKFRASE_SEGREDOS=/caminho/segredos-dev.php php ponte/ferramentas/instalar.php --exemplo
   EKFRASE_SEGREDOS=/caminho/segredos-dev.php php -S 127.0.0.1:8090 ponte/publico/roteador-dev.php
   ```

---

## Licença e política de marca

- A ponte (`ponte/`) é licenciada sob **AGPL-3.0-or-later** (`ponte/LICENSE`): se você modificá-la e oferecê-la em rede, deve disponibilizar o código-fonte alterado sob a mesma licença.
- Os aplicativos web, pacotes comuns e o castelo são licenciados sob **MPL-2.0** (`LICENSE`).
- O nome **Ekfrase**, a logo e a identidade visual do castelo seguem [`TRADEMARK.md`](../TRADEMARK.md).
