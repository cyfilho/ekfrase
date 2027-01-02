<?php
// SPDX-License-Identifier: AGPL-3.0-or-later
declare(strict_types=1);

namespace Ekfrase\Ponte;

/**
 * Sessão, CSRF e as rotas da conta (entrar, sair, quem sou eu).
 * X2 (ARQUITETURA §5.2): a senha não vem mais à ponte. O aparelho tira dela, pelo Argon2id, a chave de ENTRAR
 * (o `password_hash` dela fica em `contas.senha_hash`) e a do cofre (nunca sai do aparelho). As contas de antes
 * (`password_hash` da própria senha, sem linha em `id_cofres`) conferem a senha do jeito antigo uma última vez,
 * no próximo login, e trocam (ver `Chaves`).
 */
final class Sessao
{
    /**
     * Login persistente: o cookie "lembrar" mantém a pessoa na conta até ela
     * sair (Sair) ou apagar os cookies. A sessão do PHP pode vencer à vontade
     * (a da Hostinger some em minutos parada): com o cookie, ela volta sozinha.
     * O banco guarda só o hash do validador; o seletor acha a linha.
     */
    public const LEMBRAR_COOKIE = 'ekfrase_lembrar';
    /** O máximo que o Chrome aceita para um cookie. Renovado a cada volta. */
    public const LEMBRAR_DIAS = 400;

    private static bool $https = false;
    /** O seletor do "lembrar" deste aparelho, neste pedido (o que veio no cookie ou o que acabou de nascer). */
    private static ?string $seletor = null;
    /** `contaId` confere o aparelho uma vez por pedido. */
    private static ?bool $aparelhoConferido = null;
    /** `contaId` confere a versão da sessão uma vez por pedido. */
    private static ?bool $versaoConferida = null;

    public static function iniciar(): void
    {
        if (session_status() === PHP_SESSION_ACTIVE) {
            return;
        }
        $https = (!empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off')
            || (($_SERVER['HTTP_X_FORWARDED_PROTO'] ?? '') === 'https');
        self::$https = $https;
        session_name('ekfrase');
        session_set_cookie_params([
            'lifetime' => 0,
            'path' => '/',
            'secure' => $https,
            'httponly' => true,
            'samesite' => 'Lax',
        ]);
        session_start();
        if (empty($_SESSION['csrf'])) {
            $_SESSION['csrf'] = bin2hex(random_bytes(32));
        }
        if (self::contaId() === null && isset($_COOKIE[self::LEMBRAR_COOKIE])) {
            try {
                self::restaurar();
            } catch (\Throwable) {
                // banco fora do ar: segue sem conta, como antes
            }
        }
    }

    /** Cria o "lembrar" deste aparelho (ao entrar, criar conta ou trocar a senha). */
    public static function lembrar(int $contaId): void
    {
        $seletor = bin2hex(random_bytes(12));
        $validador = bin2hex(random_bytes(32));
        try {
            Banco::executar('DELETE FROM lembrancas WHERE usado_em < NOW() - INTERVAL ' . self::LEMBRAR_DIAS . ' DAY');
            Banco::executar(
                'INSERT INTO lembrancas (conta_id, seletor, validador_hash) VALUES (:c, :s, :v)',
                ['c' => $contaId, 's' => $seletor, 'v' => hash('sha256', $validador)]
            );
        } catch (\Throwable) {
            return; // sem a tabela (esquema.sql ainda não importado): entra só com a sessão, como antes
        }
        self::$seletor = $seletor;
        self::lembrarAparelho();
        self::gravarCookie($seletor . ':' . $validador, time() + self::LEMBRAR_DIAS * 86400);
    }

    /** O desafio desta sessão, que o aparelho assina para provar que é ele (`sessao-aparelho`). */
    public static function desafio(): string
    {
        if (!is_string($_SESSION['desafio'] ?? null)) {
            $_SESSION['desafio'] = bin2hex(random_bytes(32));
        }
        return (string) $_SESSION['desafio'];
    }

    /** O aparelho a que esta sessão está ligada (o endereço), ou `null`. */
    public static function aparelho(): ?string
    {
        $a = $_SESSION['aparelho'] ?? null;
        return is_string($a) ? $a : null;
    }

    /** Liga esta sessão a um aparelho (que provou ser ele). */
    public static function ligarAparelho(string $endereco): void
    {
        $_SESSION['aparelho'] = $endereco;
        self::$aparelhoConferido = true;
    }

    /** O "lembrar" deste aparelho guarda o aparelho também (revogar tira os dois). */
    public static function lembrarAparelho(): void
    {
        $seletor = self::$seletor ?? (self::lerCookie()[0] ?? null);
        $aparelho = self::aparelho();
        if ($seletor === null || $aparelho === null) {
            return;
        }
        try {
            Banco::executar('UPDATE lembrancas SET aparelho = :a WHERE seletor = :s', ['a' => $aparelho, 's' => $seletor]);
        } catch (\Throwable) {
            // sem a coluna (migração ainda não aplicada): o aparelho fica só na sessão
        }
    }

    /** Revogaram o aparelho: os "lembrar" dele deixam de valer. */
    public static function esquecerAparelho(int $contaId, string $aparelho): void
    {
        try {
            Banco::executar('DELETE FROM lembrancas WHERE conta_id = :c AND aparelho = :a', ['c' => $contaId, 'a' => $aparelho]);
        } catch (\Throwable) {
            // sem a coluna: nada a esquecer
        }
    }

    /**
     * Entrar numa conta: a sessão começa sem aparelho e sem pedidos (os de outra conta não passam), com a versão da
     * sessão de agora (A1) e um desafio novo (B1: uma prova de antes não vale nesta conta).
     */
    public static function comecarConta(int $id): void
    {
        session_regenerate_id(true);
        unset($_SESSION['aparelho'], $_SESSION['pedidos'], $_SESSION['desafio']);
        $_SESSION['conta_id'] = $id;
        $_SESSION['versao'] = self::versaoDa($id);
        $_SESSION['csrf'] = bin2hex(random_bytes(32));
        self::$aparelhoConferido = null;
        self::$versaoConferida = true;
    }

    /** A versão da sessão da conta (0 sem a coluna: a migração 0003 ainda não rodou). */
    private static function versaoDa(int $id): int
    {
        try {
            return (int) Banco::valor('SELECT sessao_versao FROM contas WHERE id = :id', ['id' => $id]);
        } catch (\PDOException) {
            return 0;
        }
    }

    /**
     * A1: a senha foi redefinida ou trocada, a conta pediu exclusão ou começou uma pessoa nova: todas as sessões
     * abertas da conta caem, em qualquer aparelho, menos esta (se for da mesma conta).
     */
    public static function subirVersao(int $id): void
    {
        try {
            Banco::executar('UPDATE contas SET sessao_versao = sessao_versao + 1 WHERE id = :id', ['id' => $id]);
        } catch (\PDOException) {
            return; // sem a coluna: como antes
        }
        if (($_SESSION['conta_id'] ?? null) === $id) {
            $_SESSION['versao'] = self::versaoDa($id);
            self::$versaoConferida = true;
        }
    }

    /** Esquece este aparelho (Sair). */
    public static function esquecer(): void
    {
        $partes = self::lerCookie();
        if ($partes !== null) {
            try {
                Banco::executar('DELETE FROM lembrancas WHERE seletor = :s', ['s' => $partes[0]]);
            } catch (\Throwable) {
                // sem a tabela: só apaga o cookie
            }
        }
        if (isset($_COOKIE[self::LEMBRAR_COOKIE])) {
            self::gravarCookie('', time() - 3600);
        }
    }

    /** Esquece todos os aparelhos da conta (senha trocada ou redefinida). */
    public static function esquecerTodos(int $contaId): void
    {
        try {
            Banco::executar('DELETE FROM lembrancas WHERE conta_id = :c', ['c' => $contaId]);
        } catch (\Throwable) {
            // sem a tabela: nada a esquecer
        }
    }

    /** A sessão do PHP venceu, mas o aparelho foi lembrado: entra de novo sozinho. */
    private static function restaurar(): void
    {
        $partes = self::lerCookie();
        if ($partes === null) {
            self::gravarCookie('', time() - 3600);
            return;
        }
        [$seletor, $validador] = $partes;
        $l = Banco::linha(
            'SELECT l.conta_id, l.validador_hash FROM lembrancas l JOIN contas c ON c.id = l.conta_id
              WHERE l.seletor = :s AND l.usado_em > NOW() - INTERVAL ' . self::LEMBRAR_DIAS . ' DAY',
            ['s' => $seletor]
        );
        if ($l === null || !hash_equals((string) $l['validador_hash'], hash('sha256', $validador))) {
            if ($l !== null) {
                // seletor certo e validador errado: cookie forjado ou roubado; a linha não vale mais
                Banco::executar('DELETE FROM lembrancas WHERE seletor = :s', ['s' => $seletor]);
            }
            self::gravarCookie('', time() - 3600);
            return;
        }
        $id = (int) $l['conta_id'];
        Banco::executar('UPDATE lembrancas SET usado_em = NOW() WHERE seletor = :s', ['s' => $seletor]);
        Banco::executar('UPDATE contas SET ultimo_acesso = NOW() WHERE id = :id', ['id' => $id]);
        session_regenerate_id(true);
        unset($_SESSION['desafio'], $_SESSION['pedidos']);
        $_SESSION['conta_id'] = $id;
        $_SESSION['versao'] = self::versaoDa($id);
        self::$versaoConferida = true;
        self::$seletor = $seletor;
        try {
            $aparelho = Banco::valor('SELECT aparelho FROM lembrancas WHERE seletor = :s', ['s' => $seletor]);
            if (is_string($aparelho)) {
                $_SESSION['aparelho'] = $aparelho;
            }
        } catch (\Throwable) {
            // sem a coluna: entra sem aparelho, como antes
        }
        // o mesmo valor, com o prazo renovado (não troca o validador: pedidos em paralelo
        // chegam com o valor antigo e derrubariam a pessoa da conta)
        self::gravarCookie($seletor . ':' . $validador, time() + self::LEMBRAR_DIAS * 86400);
    }

    /** @return array{0: string, 1: string}|null */
    private static function lerCookie(): ?array
    {
        $valor = (string) ($_COOKIE[self::LEMBRAR_COOKIE] ?? '');
        if (!preg_match('/^([0-9a-f]{24}):([0-9a-f]{64})$/D', $valor, $m)) {
            return null;
        }
        return [$m[1], $m[2]];
    }

    private static function gravarCookie(string $valor, int $expira): void
    {
        setcookie(self::LEMBRAR_COOKIE, $valor, [
            'expires' => $expira,
            'path' => '/',
            'secure' => self::$https,
            'httponly' => true,
            'samesite' => 'Lax',
        ]);
    }

    public static function csrf(): string
    {
        return (string) $_SESSION['csrf'];
    }

    /** Todo POST precisa do token no cabeçalho X-CSRF-Token. */
    public static function exigirCsrf(): void
    {
        $enviado = (string) ($_SERVER['HTTP_X_CSRF_TOKEN'] ?? '');
        if ($enviado === '' || !hash_equals(self::csrf(), $enviado)) {
            Resposta::erro('csrf', 403, ['csrf' => self::csrf()]);
        }
    }

    public static function contaId(): ?int
    {
        $id = $_SESSION['conta_id'] ?? null;
        if (!is_int($id)) {
            return null;
        }
        // Conta com pedido de exclusão não vale em aparelho nenhum (nem nos que já estavam abertos).
        if (Conta::pendenteDeExclusao($id)) {
            unset($_SESSION['conta_id']);
            return null;
        }
        // A1: a senha (ou a pessoa) mudou depois que esta sessão abriu: ela cai. Sessão de antes da migração = 0.
        if (self::$versaoConferida === null) {
            self::$versaoConferida = (int) ($_SESSION['versao'] ?? 0) === self::versaoDa($id);
        }
        if (self::$versaoConferida === false) {
            unset($_SESSION['conta_id'], $_SESSION['aparelho'], $_SESSION['versao'], $_SESSION['pedidos']);
            self::$versaoConferida = null;
            self::$aparelhoConferido = null;
            return null;
        }
        // Aparelho revogado (ou que saiu da conta): a sessão dele acaba.
        $aparelho = self::aparelho();
        if ($aparelho !== null && self::$aparelhoConferido === null) {
            self::$aparelhoConferido = !Chaves::aparelhoForaDaConta($id, $aparelho);
        }
        if ($aparelho !== null && self::$aparelhoConferido === false) {
            unset($_SESSION['conta_id'], $_SESSION['aparelho']);
            self::$aparelhoConferido = null;
            return null;
        }
        return $id;
    }
}

final class Conta
{
    /** Erros seguidos que bloqueiam, e por quanto tempo (o mesmo do Persis). */
    public const LIMITE_ERROS = 6;
    public const BLOQUEIO_MINUTOS = 15;
    /** M4: erros de login por e-mail (de qualquer IP) numa hora. */
    public const ERROS_POR_CONTA_HORA = 20;
    /** M4: links de "criar uma senha nova" por conta por dia. */
    public const REDEFINIR_POR_DIA = 5;

    /** A conta como o app vê: nunca devolve o hash da senha. */
    public static function publica(int $id): ?array
    {
        $c = Banco::linha('SELECT * FROM contas WHERE id = :id', ['id' => $id]);
        if ($c === null) {
            return null;
        }
        try {
            // Escola arquivada pela equipe some da lista (DEC-P059).
            $linhas = Banco::linhas(
                'SELECT o.id, o.nome, m.papel FROM membros m JOIN organizacoes o ON o.id = m.organizacao_id
                   LEFT JOIN organizacoes_arquivadas a ON a.organizacao_id = o.id
                  WHERE m.conta_id = :id AND a.organizacao_id IS NULL ORDER BY o.nome, o.id, m.papel',
                ['id' => $id]
            );
        } catch (\PDOException) {
            // Esquema ainda não atualizado no servidor (tabela nova): o login segue.
            $linhas = Banco::linhas(
                'SELECT o.id, o.nome, m.papel FROM membros m JOIN organizacoes o ON o.id = m.organizacao_id
                 WHERE m.conta_id = :id ORDER BY o.nome, o.id, m.papel',
                ['id' => $id]
            );
        }
        $orgs = [];
        $papeis = [];
        foreach ($linhas as $l) {
            $oid = (int) $l['id'];
            $orgs[$oid] ??= ['id' => $oid, 'nome' => (string) $l['nome'], 'papeis' => []];
            $orgs[$oid]['papeis'][] = (string) $l['papel'];
            $papeis[(string) $l['papel']] = true;
        }
        $papeis = array_keys($papeis);
        sort($papeis);
        return [
            'id' => (int) $c['id'],
            'nome' => (string) $c['nome'],
            'email' => (string) $c['email'],
            // X2c-2: o e-mail foi confirmado (pelo link ou pelo código). As contas de antes: "Minha conta" pede.
            'email_confirmado' => ($c['email_confirmado_em'] ?? null) !== null,
            // Todos os papéis juntos (para a tela), e por organização (para as permissões).
            'papeis' => $papeis,
            'organizacoes' => array_values($orgs),
            // Quem cuida do site Ekfrase (lê os feedbacks de todos os apps).
            'equipe' => self::ehEquipe($id),
        ];
    }

    /** Dias que a pessoa tem para se arrepender de ter pedido a exclusão da conta. */
    public const EXCLUIR_DIAS = 7;

    /** A conta pediu para ser excluída (e ainda não foi apagada)? Sem a coluna (banco antigo), não. */
    public static function pendenteDeExclusao(int $id): bool
    {
        try {
            return Banco::valor('SELECT exclusao_pedida_em FROM contas WHERE id = :id', ['id' => $id]) !== null;
        } catch (\PDOException) {
            return false;
        }
    }

    /**
     * POST conta/excluir {senha_atual, confirmacao: "EXCLUIR"}: a conta é desativada na hora (todos os
     * aparelhos saem) e o e-mail confirma. Entrar de novo em até 7 dias desfaz; depois disso a ponte
     * apaga a conta e tudo o que é dela (`apagarVencidas`). Quem é a única administração de uma escola
     * (ou a única da equipe do site) precisa passar o cargo antes: `ultimo_admin`, `unica_equipe`.
     */
    public static function excluir(): void
    {
        Sessao::exigirCsrf();
        $id = Sessao::contaId() ?? Resposta::erro('login', 401);
        if (mb_strtoupper(trim(Entrada::texto('confirmacao', 20))) !== 'EXCLUIR') {
            Resposta::erro('confirmacao');
        }
        self::exigirSenhaAtual($id);
        $orfa = Banco::valor(
            "SELECT 1 FROM membros m WHERE m.conta_id = :c AND m.papel = 'admin' AND NOT EXISTS
               (SELECT 1 FROM membros o WHERE o.organizacao_id = m.organizacao_id AND o.papel = 'admin' AND o.conta_id <> m.conta_id) LIMIT 1",
            ['c' => $id]
        );
        if ($orfa !== null) {
            Resposta::erro('ultimo_admin', 409);
        }
        if (self::ehEquipe($id) && (int) Banco::valor('SELECT COUNT(*) FROM equipe_ekfrase') <= 1) {
            Resposta::erro('unica_equipe', 409);
        }
        $c = Banco::linha('SELECT nome, email, idioma FROM contas WHERE id = :id', ['id' => $id]);
        Banco::executar('UPDATE contas SET exclusao_pedida_em = NOW() WHERE id = :id', ['id' => $id]);
        Cadastro::fecharTrocas($id);
        Sessao::subirVersao($id);
        Sessao::esquecerTodos($id);
        $_SESSION = [];
        session_regenerate_id(true);
        $_SESSION['csrf'] = bin2hex(random_bytes(32));
        $fim = date('d/m/Y H:i', time() + self::EXCLUIR_DIAS * 86400);
        Resposta::okEDepois(['csrf' => Sessao::csrf(), 'ate' => $fim], static function () use ($c, $fim): void {
            if ($c === null || !Email::ligado()) {
                return;
            }
            Mensagem::mandar(
                (string) $c['email'],
                'ekfrase',
                (string) ($c['idioma'] ?? 'pt-BR'),
                'excluir',
                ['nome' => (string) $c['nome'], 'quando' => $fim],
                ['excluir.ola', 'excluir.texto', 'excluir.volta', 'excluir.nao_fui'],
                Email::site() . '/'
            );
        });
    }

    /** Apaga as contas cujo prazo de arrependimento passou (chamado em `conta/eu`, depois da resposta). */
    public static function apagarVencidas(int $limite = 5): void
    {
        try {
            $vencidas = Banco::linhas(
                'SELECT id, email FROM contas WHERE exclusao_pedida_em IS NOT NULL
                   AND exclusao_pedida_em <= (NOW() - INTERVAL ' . self::EXCLUIR_DIAS . ' DAY) ORDER BY id LIMIT ' . (int) $limite
            );
        } catch (\PDOException) {
            return;
        }
        foreach ($vencidas as $v) {
            try {
                self::apagar((int) $v['id'], (string) $v['email']);
            } catch (\Throwable $e) {
                error_log('[Ekfrase] exclusão da conta ' . $v['id'] . ': ' . $e->getMessage());
            }
        }
    }

    /** Apaga de vez a conta e tudo o que é dela: o banco apaga em cascata; aqui, o que está no disco e os convites. */
    private static function apagar(int $id, string $email): void
    {
        $documentos = Banco::linhas('SELECT caminho FROM documentos WHERE conta_id = :c', ['c' => $id]);
        $prints = Banco::linhas(
            'SELECT i.caminho FROM feedback_imagens i JOIN feedback f ON f.id = i.feedback_id WHERE f.conta_id = :c',
            ['c' => $id]
        );
        Banco::executar('DELETE FROM convites WHERE email = :e OR aceito_por = :c', ['e' => $email, 'c' => $id]);
        Banco::executar('DELETE FROM contas WHERE id = :c', ['c' => $id]);
        foreach ($documentos as $d) {
            Arquivos::apagarSeSobrou((string) $d['caminho'], 'documentos');
        }
        foreach ($prints as $p) {
            Arquivos::apagarSeSobrou((string) $p['caminho'], 'feedback_imagens');
        }
    }

    public static function ehEquipe(int $id): bool
    {
        try {
            return Banco::valor('SELECT 1 FROM equipe_ekfrase WHERE conta_id = :c', ['c' => $id]) !== null;
        } catch (\PDOException) {
            // Esquema ainda não atualizado no servidor (tabela nova): ninguém é equipe, mas o login segue.
            return false;
        }
    }

    /** Quantas contas um mesmo endereço (IP) cria por hora (o modo "direto" e o convite). */
    public const CONTAS_POR_HORA = 5;

    /**
     * POST conta/criar {nome, email, idioma, app, site, chaves?, convite?} (X2c-2, `docs/revisao/seguranca-chaves.md` §5).
     * `site` é a armadilha de robô (campo escondido): preenchido, nada acontece.
     * - **Servidor com e-mail** (`modo` "email"): é o passo 1 (`Cadastro::pedir`): sem as chaves; a resposta é sempre
     *   `{ok:true, modo:"email"}` e o e-mail leva o link e o código. O app de antes, que manda as chaves aqui, recebe `versao`.
     *   Com `mudanca: true` (a conta que vem de outro servidor, X13-9), o e-mail leva só o código.
     * - **O convite de escola** (`convite` = o código do link): o convite já provou o e-mail; com as chaves, a conta nasce
     *   na hora, com o e-mail confirmado (tem de ser o do convite).
     * - **Servidor sem e-mail** (`modo` "direto"): com as chaves, cria na hora, como antes (o e-mail sem confirmar).
     * Nos dois últimos, já entra (`{modo:"direto", conta, csrf, chaves}`).
     */
    public static function criar(): void
    {
        Sessao::exigirCsrf();
        $nome = Entrada::texto('nome', 150);
        $email = mb_strtolower(Entrada::texto('email', 190));
        if (Entrada::texto('site', 200) !== '') {
            Resposta::erro('dados');
        }
        if ($nome === '' || $email === '') {
            Resposta::erro('vazio');
        }
        if (filter_var($email, FILTER_VALIDATE_EMAIL) === false) {
            Resposta::erro('email');
        }
        $j = Entrada::json();
        $idioma = Entrada::texto('idioma', 16);
        $convite = Entrada::texto('convite', 128);
        if ($convite === '' && Cadastro::modo() === 'email') {
            if (isset($j['chaves']) || isset($j['senha'])) {
                Resposta::erro('versao');
            }
            Cadastro::pedir($nome, $email, $idioma, Entrada::texto('app', 40), Mensagem::tema(Entrada::texto('app', 40)), ($j['mudanca'] ?? null) === true);
        }
        $confirmado = false;
        if ($convite !== '') {
            $v = Escolas::conviteAberto($convite);
            if ($v === null || (string) $v['email'] !== $email) {
                Resposta::erro('codigo_invalido', 410);
            }
            $confirmado = true;
        }
        $chaves = Chaves::lerPacote(Chaves::pacoteDoPedido(), null, true);
        $chave = hash('sha256', 'criar|' . (string) ($_SERVER['REMOTE_ADDR'] ?? ''));
        $feitas = (int) Banco::valor(
            'SELECT COUNT(*) FROM tentativas_entrada WHERE chave = :c AND em > (NOW() - INTERVAL 1 HOUR)',
            ['c' => $chave]
        );
        if ($feitas >= self::CONTAS_POR_HORA) {
            Resposta::erro('bloqueado', 429, ['minutos' => 60]);
        }
        if (Banco::valor('SELECT 1 FROM contas WHERE email = :e', ['e' => $email]) !== null) {
            // só no modo direto e no convite (quem tem o convite tem o e-mail): o passo 1 nunca diz isto
            Resposta::erro('email_usado', 409);
        }
        $pdo = Banco::pdo();
        $pdo->beginTransaction();
        try {
            Banco::executar(
                'INSERT INTO contas (nome, email, senha_hash, idioma) VALUES (:n, :e, NULL, :i)',
                ['n' => $nome, 'e' => $email, 'i' => Idiomas::existe($idioma) ? $idioma : null]
            );
            $id = (int) $pdo->lastInsertId();
            if ($confirmado) {
                Banco::executar('UPDATE contas SET email_confirmado_em = NOW() WHERE id = :id', ['id' => $id]);
            }
            Chaves::gravarPacote($id, $chaves);
            $pdo->commit();
        } catch (\Throwable $e) {
            if ($pdo->inTransaction()) {
                $pdo->rollBack();
            }
            throw $e;
        }
        Banco::executar('INSERT INTO tentativas_entrada (chave, em) VALUES (:c, NOW())', ['c' => $chave]);
        Membros::chegou($chaves);

        $aparelho = Sessao::aparelho();
        Sessao::comecarConta($id);
        Sessao::ligarAparelho((string) $aparelho);
        Sessao::lembrar($id);
        Resposta::ok(['modo' => 'direto', 'conta' => self::publica($id), 'csrf' => Sessao::csrf(), 'chaves' => Chaves::estado($id)]);
    }

    /** Só a equipe do Ekfrase passa (feedback). */
    public static function exigirEquipe(): int
    {
        $conta = Sessao::contaId() ?? Resposta::erro('login', 401);
        if (!self::ehEquipe($conta)) {
            Resposta::erro('proibido', 403);
        }
        return $conta;
    }

    public static function eu(): void
    {
        $id = Sessao::contaId();
        $conta = $id === null ? null : self::publica($id);
        if ($id !== null && $conta === null) {
            // A conta sumiu (excluída) com a sessão aberta: encerra.
            unset($_SESSION['conta_id']);
        }
        $extra = [];
        if ($conta === null && (int) Banco::valor('SELECT COUNT(*) FROM contas') === 0) {
            // Site recém-instalado: o app mostra o "primeiro acesso" (só diz isto enquanto não há conta nenhuma).
            $extra['instalacao'] = true;
        }
        // o desafio que o aparelho assina para provar que é ele (criar conta, apresentar o aparelho)
        $extra['desafio'] = Sessao::desafio();
        // X13-9: o nome que o que se assina para cá tem de levar
        $extra['servidor'] = Email::nomeDoServidor();
        // X2c-2: como este servidor cria conta ("email": em dois passos, pelo e-mail; "direto": na hora). É do servidor
        // inteiro: não diz nada de conta nenhuma.
        $extra['cadastro'] = Cadastro::modo();
        Resposta::okEDepois(['conta' => $conta, 'csrf' => Sessao::csrf()] + $extra, static fn () => self::apagarVencidas());
    }

    /**
     * Primeiro acesso: cria a primeira conta (administração + docência) e a
     * organização, num site sem conta nenhuma. Exige o `codigo_instalacao` que o
     * dono escreveu no arquivo de segredos do servidor: sem ele, ninguém "toma"
     * um site recém-publicado. Depois da primeira conta, esta rota não faz mais nada.
     */
    public static function primeira(): void
    {
        Sessao::exigirCsrf();
        $codigoCerto = (string) (Segredos::todos()['codigo_instalacao'] ?? '');
        if ((int) Banco::valor('SELECT COUNT(*) FROM contas') > 0) {
            Resposta::erro('ja_instalado', 409);
        }
        if (strlen($codigoCerto) < 8) {
            Resposta::erro('sem_codigo', 403);
        }

        // O código tem a mesma proteção da senha: 6 erros, 15 minutos.
        $chave = hash('sha256', 'instalacao|' . (string) ($_SERVER['REMOTE_ADDR'] ?? ''));
        $erros = (int) Banco::valor(
            'SELECT COUNT(*) FROM tentativas_entrada WHERE chave = :c AND em > (NOW() - INTERVAL ' . self::BLOQUEIO_MINUTOS . ' MINUTE)',
            ['c' => $chave]
        );
        if ($erros >= self::LIMITE_ERROS) {
            Resposta::erro('bloqueado', 429, ['minutos' => self::BLOQUEIO_MINUTOS]);
        }
        if (!hash_equals($codigoCerto, Entrada::senha('codigo'))) {
            Banco::executar('INSERT INTO tentativas_entrada (chave, em) VALUES (:c, NOW())', ['c' => $chave]);
            Resposta::erro('codigo', 403);
        }

        $nome = Entrada::texto('nome', 150);
        $email = mb_strtolower(Entrada::texto('email', 190));
        $senha = Entrada::senha('senha');
        $org = Entrada::texto('organizacao', 150);
        if ($nome === '' || $org === '') {
            Resposta::erro('vazio');
        }
        if (filter_var($email, FILTER_VALIDATE_EMAIL) === false) {
            Resposta::erro('email');
        }
        // O app novo manda as chaves; a tela de antes manda a senha (a conta troca no próximo login).
        $chaves = is_array(Entrada::json()['chaves'] ?? null) ? Chaves::lerPacote(Entrada::json()['chaves']) : null;
        if ($chaves === null && mb_strlen($senha) < 8) {
            Resposta::erro('senha_curta');
        }

        $pdo = Banco::pdo();
        $pdo->beginTransaction();
        try {
            // Confere de novo dentro da transação: dois pedidos ao mesmo tempo não criam duas contas.
            if ((int) Banco::valor('SELECT COUNT(*) FROM contas FOR UPDATE') > 0) {
                $pdo->rollBack();
                Resposta::erro('ja_instalado', 409);
            }
            $slug = trim((string) preg_replace('/[^a-z0-9]+/', '-', strtolower((string) iconv('UTF-8', 'ASCII//TRANSLIT//IGNORE', $org))), '-');
            Banco::executar('INSERT INTO organizacoes (nome, slug) VALUES (:n, :s)', ['n' => $org, 's' => $slug !== '' ? $slug : 'organizacao']);
            $orgId = (int) $pdo->lastInsertId();
            Banco::executar(
                'INSERT INTO contas (nome, email, senha_hash) VALUES (:n, :e, :h)',
                ['n' => $nome, 'e' => $email, 'h' => $chaves === null ? password_hash($senha, PASSWORD_DEFAULT) : null]
            );
            $id = (int) $pdo->lastInsertId();
            if ($chaves !== null) {
                Chaves::gravarPacote($id, $chaves);
            }
            foreach (['admin', 'docente'] as $papel) {
                Banco::executar('INSERT INTO membros (organizacao_id, conta_id, papel) VALUES (:o, :c, :p)', ['o' => $orgId, 'c' => $id, 'p' => $papel]);
            }
            // A primeira conta do site cuida dele (lê os feedbacks).
            Banco::executar('INSERT IGNORE INTO equipe_ekfrase (conta_id) VALUES (:c)', ['c' => $id]);
            $pdo->commit();
        } catch (\Throwable $e) {
            if ($pdo->inTransaction()) {
                $pdo->rollBack();
            }
            throw $e;
        }
        Banco::executar('DELETE FROM tentativas_entrada WHERE chave = :c', ['c' => $chave]);

        $aparelho = Sessao::aparelho();
        Sessao::comecarConta($id);
        if ($chaves !== null) {
            Sessao::ligarAparelho((string) $aparelho);
        }
        Sessao::lembrar($id);
        Resposta::ok(['conta' => self::publica($id), 'csrf' => Sessao::csrf(), 'chaves' => Chaves::estado($id)]);
    }

    /**
     * POST conta/entrar. Dois jeitos (antes, `conta/parametros` diz qual):
     * - `{email, entrar}`: a chave de entrar (base64url), para a conta com chaves;
     * - `{email, senha, chaves?}`: a conta de antes. Com `chaves` (o app novo manda sempre), a conta troca para as
     *   chaves na mesma hora: a senha veio pela última vez. Sem `chaves` (um app de antes), entra como antes.
     * A conta com chaves nunca aceita a senha (nem a confere), e a de antes nunca aceita a chave: `dados`, igual à
     * senha errada e ao e-mail que não existe, com o mesmo tempo.
     */
    public static function entrar(): void
    {
        Sessao::exigirCsrf();
        $email = mb_strtolower(Entrada::texto('email', 190));
        $senha = Entrada::senha('senha');
        $entrar = Entrada::texto('entrar', 64);
        if ($email === '' || ($senha === '' && $entrar === '')) {
            Resposta::erro('vazio');
        }
        $pacote = is_array(Entrada::json()['chaves'] ?? null) && $entrar === '' ? Chaves::lerPacote(Entrada::json()['chaves']) : null;

        // A chave do bloqueio junta e-mail e IP, cifrada: o registro não guarda o e-mail.
        $ip = (string) ($_SERVER['REMOTE_ADDR'] ?? '');
        $chave = hash('sha256', $email . '|' . $ip);
        $erros = (int) Banco::valor(
            'SELECT COUNT(*) FROM tentativas_entrada WHERE chave = :c AND em > (NOW() - INTERVAL ' . self::BLOQUEIO_MINUTOS . ' MINUTE)',
            ['c' => $chave]
        );
        if ($erros >= self::LIMITE_ERROS) {
            Resposta::erro('bloqueado', 429, ['minutos' => self::BLOQUEIO_MINUTOS]);
        }
        // M4: e um limite por e-mail, sem o IP (quem tem muitos IPs não tenta sem parar). Janela que anda: não bloqueia
        // de vez, para não virar arma contra a pessoa.
        $porConta = hash('sha256', 'entrar-conta|' . $email);
        $errosDaConta = (int) Banco::valor(
            'SELECT COUNT(*) FROM tentativas_entrada WHERE chave = :c AND em > (NOW() - INTERVAL 1 HOUR)',
            ['c' => $porConta]
        );
        if ($errosDaConta >= self::ERROS_POR_CONTA_HORA) {
            Resposta::erro('bloqueado', 429, ['minutos' => 60]);
        }

        $c = Banco::linha('SELECT id, senha_hash, exclusao_pedida_em FROM contas WHERE email = :e', ['e' => $email]);
        $comChaves = $c !== null && Chaves::temChaves((int) $c['id']);
        // O que se confere: a chave de entrar (conta com chaves) ou a senha (conta de antes). O jeito errado para a
        // conta compara com um hash qualquer, como o e-mail que não existe: o tempo não revela nada.
        $certo = $c !== null && ($entrar !== '' ? $comChaves : !$comChaves);
        $falso = '$2y$10$gDxtJQK9NG519NtaO71e/uZrfNh3vW2IZ.oDM9P98e7L3739uJ9Rq';
        $hash = $certo ? (string) ($c['senha_hash'] ?? $falso) : $falso;
        $dado = $entrar !== '' ? $entrar : $senha;
        if (!password_verify($dado, $hash) || !$certo) {
            Banco::executar('INSERT INTO tentativas_entrada (chave, em) VALUES (:c, NOW()), (:d, NOW())', ['c' => $chave, 'd' => $porConta]);
            Resposta::erro('dados', 401);
        }

        $id = (int) $c['id'];
        if ($pacote !== null) {
            // A conta de antes troca para as chaves: a senha veio aqui pela última vez.
            $pdo = Banco::pdo();
            $pdo->beginTransaction();
            try {
                Chaves::gravarPacote($id, $pacote);
                $pdo->commit();
            } catch (\Throwable $e) {
                $pdo->rollBack();
                throw $e;
            }
        } elseif (password_needs_rehash($hash, PASSWORD_DEFAULT)) {
            Banco::executar('UPDATE contas SET senha_hash = :h WHERE id = :id', ['h' => password_hash($dado, PASSWORD_DEFAULT), 'id' => $id]);
        }
        Banco::executar('DELETE FROM tentativas_entrada WHERE chave IN (:c, :d)', ['c' => $chave, 'd' => $porConta]);
        // Pediu para excluir a conta: dentro dos 7 dias, entrar desfaz o pedido; passados, a conta já não existe.
        $reativada = false;
        if (!empty($c['exclusao_pedida_em'])) {
            if (strtotime((string) $c['exclusao_pedida_em'] . ' +' . self::EXCLUIR_DIAS . ' days') <= time()) {
                self::apagarVencidas();
                Resposta::erro('dados', 401);
            }
            Banco::executar('UPDATE contas SET exclusao_pedida_em = NULL WHERE id = :id', ['id' => $id]);
            $reativada = true;
        }
        Banco::executar('UPDATE contas SET ultimo_acesso = NOW() WHERE id = :id', ['id' => $id]);

        $aparelho = Sessao::aparelho();
        Sessao::comecarConta($id);
        if ($pacote !== null) {
            Sessao::ligarAparelho((string) $aparelho);
        }
        // RA-3/B2: "não lembrar" é qualquer falso que um cliente mande (false, 0, "0", "false", "off", "no", "", null);
        // sem o campo, ou com o que não é sim nem não, lembra (o padrão de sempre).
        $corpo = Entrada::json();
        $lembrar = !array_key_exists('lembrar', $corpo)
            || (filter_var($corpo['lembrar'], FILTER_VALIDATE_BOOLEAN, FILTER_NULL_ON_FAILURE) ?? true);
        if ($lembrar) {
            Sessao::lembrar($id);
        } else {
            Sessao::esquecer();
        }
        Resposta::ok(['conta' => self::publica($id), 'csrf' => Sessao::csrf(), 'chaves' => Chaves::estado($id)] + ($reativada ? ['reativada' => true] : []));
    }

    public static function sair(): void
    {
        Sessao::exigirCsrf();
        // O aparelho sai da conta (o app apaga as chaves dele daqui): no computador da escola, nada fica.
        $conta = Sessao::contaId();
        if ($conta !== null && Sessao::aparelho() !== null) {
            Chaves::sairDoAparelho($conta, (string) Sessao::aparelho());
        }
        Sessao::esquecer();
        $_SESSION = [];
        session_regenerate_id(true);
        $_SESSION['csrf'] = bin2hex(random_bytes(32));
        Resposta::ok(['csrf' => Sessao::csrf()]);
    }

    /**
     * Confere a senha atual da pessoa logada antes de mudar dado sensível
     * (e-mail, senha, excluir): a chave de entrar `entrar_atual` (conta com chaves) ou
     * a senha `senha_atual` (conta de antes). Erros contam para o mesmo bloqueio do "entrar".
     */
    private static function exigirSenhaAtual(int $id): void
    {
        if (Chaves::temChaves($id)) {
            self::conferirChaveDeEntrar($id, 'entrar_atual');
        } else {
            self::conferirSenhaAntiga($id, 'senha_atual');
        }
    }

    /** A senha em claro, só da conta de antes (a troca para as chaves). */
    public static function conferirSenhaAntiga(int $id, string $campo): void
    {
        self::conferirComBloqueio($id, Chaves::temChaves($id) ? '' : Entrada::senha($campo));
    }

    /** A chave de entrar (base64url), só da conta com chaves. */
    public static function conferirChaveDeEntrar(int $id, string $campo): void
    {
        self::conferirComBloqueio($id, Chaves::temChaves($id) ? Entrada::texto($campo, 64) : '');
    }

    private static function conferirComBloqueio(int $id, string $dado): void
    {
        $chave = hash('sha256', 'conta|' . $id);
        $erros = (int) Banco::valor(
            'SELECT COUNT(*) FROM tentativas_entrada WHERE chave = :c AND em > (NOW() - INTERVAL ' . self::BLOQUEIO_MINUTOS . ' MINUTE)',
            ['c' => $chave]
        );
        if ($erros >= self::LIMITE_ERROS) {
            Resposta::erro('bloqueado', 429, ['minutos' => self::BLOQUEIO_MINUTOS]);
        }
        $hash = (string) Banco::valor('SELECT senha_hash FROM contas WHERE id = :id', ['id' => $id]);
        if ($hash === '' || $dado === '' || !password_verify($dado, $hash)) {
            Banco::executar('INSERT INTO tentativas_entrada (chave, em) VALUES (:c, NOW())', ['c' => $chave]);
            Resposta::erro('senha_atual', 403);
        }
        Banco::executar('DELETE FROM tentativas_entrada WHERE chave = :c', ['c' => $chave]);
    }

    /**
     * POST conta/perfil {nome, email, app?, idioma?}: o nome muda na hora; o e-mail exige a senha atual e (M6, X2c-2),
     * num servidor com e-mail, só muda depois do link que chega no e-mail novo (`email_pendente` na resposta; quem
     * pediu não fica sabendo se o novo já tem conta). Sem e-mail no servidor, muda na hora (sem confirmar).
     */
    public static function perfil(): void
    {
        Sessao::exigirCsrf();
        $id = Sessao::contaId() ?? Resposta::erro('login', 401);
        $nome = Entrada::texto('nome', 150);
        $email = mb_strtolower(Entrada::texto('email', 190));
        if ($nome === '' || $email === '') {
            Resposta::erro('vazio');
        }
        if (filter_var($email, FILTER_VALIDATE_EMAIL) === false) {
            Resposta::erro('email');
        }
        $atual = (string) Banco::valor('SELECT email FROM contas WHERE id = :id', ['id' => $id]);
        $depois = null;
        if ($email !== $atual) {
            // a senha foi refeita pelo e-mail e o cofre ainda não abriu: quem só tem o e-mail não leva a conta para outro
            // endereço, e um aparelho da pessoa ainda pode cancelar
            if (Banco::valor('SELECT 1 FROM id_cofres WHERE conta_id = :c AND trancado = 1', ['c' => $id]) !== null) {
                Resposta::erro('trancado', 409);
            }
            self::exigirSenhaAtual($id);
            if (Cadastro::modo() === 'email') {
                $depois = Cadastro::pedirTroca($id, $email, Mensagem::tema(Entrada::texto('app', 40)), Entrada::texto('idioma', 16));
                Banco::executar('UPDATE contas SET nome = :n WHERE id = :id', ['n' => $nome, 'id' => $id]);
                $r = ['conta' => self::publica($id), 'email_pendente' => $email];
                if ($depois === null) {
                    Resposta::ok($r);
                }
                Resposta::okEDepois($r, $depois);
            }
            if (Banco::valor('SELECT 1 FROM contas WHERE email = :e AND id <> :id', ['e' => $email, 'id' => $id]) !== null) {
                Resposta::erro('email_em_uso', 409);
            }
            Banco::executar('UPDATE contas SET email = :e, email_confirmado_em = NULL WHERE id = :id', ['e' => $email, 'id' => $id]);
        }
        Banco::executar('UPDATE contas SET nome = :n WHERE id = :id', ['n' => $nome, 'id' => $id]);
        Resposta::ok(['conta' => self::publica($id)]);
    }

    /**
     * POST conta/senha: troca a senha (exige a atual).
     * - Conta com chaves: `{entrar_atual, entrar, cofre, assinatura}` (o cofre refeito com a senha nova, assinado
     *   pela pessoa); com o cofre trancado, `{entrar_atual, entrar, kdf}` (o cofre fica como está, trancado).
     * - Conta de antes: `{senha_atual, chaves}` (o pacote feito com a senha nova): troca para as chaves.
     */
    public static function senha(): void
    {
        Sessao::exigirCsrf();
        $id = Sessao::contaId() ?? Resposta::erro('login', 401);
        $j = Entrada::json();
        if (!Chaves::temChaves($id)) {
            $pacote = Chaves::lerPacote(Chaves::pacoteDoPedido());
            self::exigirSenhaAtual($id);
            $pdo = Banco::pdo();
            $pdo->beginTransaction();
            try {
                Chaves::gravarPacote($id, $pacote);
                $pdo->commit();
            } catch (\Throwable $e) {
                $pdo->rollBack();
                throw $e;
            }
        } else {
            Chaves::exigirSodium();
            $entrar = Entrada::texto('entrar', 64);
            if (Cripto::b64u($entrar, 32) === null) {
                Resposta::erro(isset($j['nova']) ? 'versao' : 'chaves');
            }
            $l = Banco::linha('SELECT f.trancado, p.assinar FROM id_cofres f JOIN id_pessoas p ON p.conta_id = f.conta_id WHERE f.conta_id = :c', ['c' => $id]);
            if ($l === null) {
                Resposta::erro('antiga', 409);
            }
            if ((int) $l['trancado'] === 1) {
                $kdf = Cripto::kdf($j['kdf'] ?? null) ?? Resposta::erro('chaves');
                self::exigirSenhaAtual($id);
                Banco::executar('UPDATE id_cofres SET kdf = :k WHERE conta_id = :c', ['k' => $kdf, 'c' => $id]);
            } else {
                $cofre = Cripto::cofre($j['cofre'] ?? null) ?? Resposta::erro('chaves');
                if (!Cripto::conferir((string) Cripto::b64u((string) $l['assinar'], 32), 'cofre-da-pessoa', $cofre[0], $j['assinatura'] ?? null)) {
                    Resposta::erro('assinatura', 403);
                }
                self::exigirSenhaAtual($id);
                Banco::executar('UPDATE id_cofres SET kdf = :k, cofre = :f WHERE conta_id = :c', ['k' => $cofre[1], 'f' => $cofre[0], 'c' => $id]);
            }
            Banco::executar('UPDATE contas SET senha_hash = :h WHERE id = :id', ['h' => password_hash($entrar, PASSWORD_DEFAULT), 'id' => $id]);
        }
        Cadastro::fecharTrocas($id);
        // senha nova: as sessões abertas nos outros aparelhos caem e eles deixam de ser lembrados; este continua
        Sessao::subirVersao($id);
        session_regenerate_id(true);
        Sessao::esquecerTodos($id);
        Sessao::lembrar($id);
        Resposta::ok(['chaves' => Chaves::estado($id)]);
    }

    /** Minutos que o link de "esqueci a senha" vale. */
    public const REDEFINIR_MINUTOS = 60;

    /**
     * Um link novo de criar a senha (o "esqueci a senha" e o "Você já tem conta" do cadastro), ou `null` se a conta já
     * recebeu um nos últimos 2 minutos (apertar "enviar" três vezes não manda três) ou 5 hoje (M4).
     */
    public static function linkDeRedefinir(array $c, array $tema): ?string
    {
        $l = Banco::linha(
            'SELECT COUNT(*) AS n, MAX(CASE WHEN usada_em IS NULL THEN criada_em END) > (NOW() - INTERVAL 2 MINUTE) AS recente
               FROM redefinicoes WHERE conta_id = :c AND criada_em > (NOW() - INTERVAL 1 DAY)',
            ['c' => (int) $c['id']]
        );
        if ((int) ($l['n'] ?? 0) >= self::REDEFINIR_POR_DIA || (int) ($l['recente'] ?? 0) === 1) {
            return null;
        }
        $codigo = bin2hex(random_bytes(32));
        Banco::executar(
            'INSERT INTO redefinicoes (conta_id, codigo_hash, app, expira_em) VALUES (:c, :h, :a, NOW() + INTERVAL ' . self::REDEFINIR_MINUTOS . ' MINUTE)',
            ['c' => (int) $c['id'], 'h' => hash('sha256', $codigo), 'a' => (string) $tema['id']]
        );
        return Email::site() . $tema['endereco'] . 'redefinir/' . $codigo;
    }

    /**
     * POST conta/esqueci {email, app, idioma}: manda o link para criar senha nova.
     * Responde igual exista ou não a conta (ninguém descobre quem tem conta), e o
     * e-mail sai DEPOIS da resposta. O link vale 60 minutos e uma vez só; no banco
     * fica só o hash do código.
     */
    public static function esqueci(): void
    {
        Sessao::exigirCsrf();
        if (!Email::ligado()) {
            Resposta::erro('email_desligado', 503);
        }
        $email = mb_strtolower(Entrada::texto('email', 190));
        if (filter_var($email, FILTER_VALIDATE_EMAIL) === false) {
            Resposta::erro('email');
        }
        // Limite por IP (o mesmo do entrar): ninguém usa a ponte para encher caixas de e-mail.
        $chave = hash('sha256', 'esqueci|' . (string) ($_SERVER['REMOTE_ADDR'] ?? ''));
        $pedidos = (int) Banco::valor(
            'SELECT COUNT(*) FROM tentativas_entrada WHERE chave = :c AND em > (NOW() - INTERVAL ' . self::BLOQUEIO_MINUTOS . ' MINUTE)',
            ['c' => $chave]
        );
        if ($pedidos >= self::LIMITE_ERROS) {
            Resposta::erro('bloqueado', 429, ['minutos' => self::BLOQUEIO_MINUTOS]);
        }
        Banco::executar('INSERT INTO tentativas_entrada (chave, em) VALUES (:c, NOW())', ['c' => $chave]);

        $tema = Mensagem::tema(Entrada::texto('app', 40));
        $idioma = Entrada::texto('idioma', 16);
        $c = Banco::linha('SELECT id, nome, email, idioma FROM contas WHERE email = :e', ['e' => $email]);
        $link = $c === null ? null : self::linkDeRedefinir($c, $tema);
        if ($c === null || $link === null) {
            Resposta::ok();
        }
        $idioma = Idiomas::existe($idioma) ? $idioma : (string) ($c['idioma'] ?? 'pt-BR');
        Resposta::okEDepois([], static function () use ($c, $tema, $idioma, $link): void {
            Mensagem::mandar(
                (string) $c['email'],
                (string) $tema['id'],
                $idioma,
                'redefinir',
                ['nome' => (string) $c['nome'], 'minutos' => self::REDEFINIR_MINUTOS],
                ['redefinir.ola', 'redefinir.texto', 'redefinir.nao_fui'],
                $link
            );
        });
    }

    /**
     * POST conta/redefinir {codigo, entrar, kdf, chaves}: grava a senha nova (a chave de
     * entrar dela) e já entra. O código vale uma vez; os outros links abertos da mesma
     * conta deixam de valer. A pessoa recebe o aviso "sua senha foi trocada" (se não foi
     * ela, fica sabendo). Conta com chaves: o cofre fica TRANCADO (ainda é o da senha
     * antiga; abre com o kit ou com a cópia de um aparelho seu). Conta de antes: o pacote
     * `chaves` (o app manda sempre, feito com a senha nova) vira as chaves dela.
     */
    public static function redefinir(): void
    {
        Sessao::exigirCsrf();
        $codigo = Entrada::texto('codigo', 128);
        $entrar = Entrada::texto('entrar', 64);
        if (Cripto::b64u($entrar, 32) === null) {
            Resposta::erro(isset(Entrada::json()['nova']) ? 'versao' : 'chaves');
        }
        $kdf = Cripto::kdf(Entrada::json()['kdf'] ?? null) ?? Resposta::erro('chaves');
        $r = preg_match('/^[0-9a-f]{64}$/', $codigo) === 1 ? Banco::linha(
            'SELECT r.conta_id, r.app, c.nome, c.email, c.idioma FROM redefinicoes r JOIN contas c ON c.id = r.conta_id
              WHERE r.codigo_hash = :h AND r.usada_em IS NULL AND r.expira_em > NOW()',
            ['h' => hash('sha256', $codigo)]
        ) : null;
        if ($r === null) {
            Resposta::erro('codigo_invalido', 410);
        }
        $id = (int) $r['conta_id'];
        $comChaves = Chaves::temChaves($id);
        $pacote = $comChaves ? null : Chaves::lerPacote(Chaves::pacoteDoPedido(), $kdf);
        if ($pacote !== null && $pacote['entrar'] !== $entrar) {
            Resposta::erro('chaves');
        }
        $pdo = Banco::pdo();
        $pdo->beginTransaction();
        try {
            if ($pacote !== null) {
                Chaves::gravarPacote($id, $pacote);
            } else {
                // M1c (X2c-4): a senha e os parâmetros de antes ficam (um aparelho da pessoa pode cancelar), e a espera
                // começa de novo; numa segunda redefinição, os de antes continuam os da primeira
                Banco::executar(
                    'UPDATE id_cofres SET senha_antes = COALESCE(senha_antes, (SELECT senha_hash FROM contas WHERE id = :c1)), kdf_antes = COALESCE(kdf_antes, kdf) WHERE conta_id = :c2',
                    ['c1' => $id, 'c2' => $id]
                );
                Banco::executar('UPDATE id_cofres SET kdf = :k, trancado = 1, redefinida_em = NOW() WHERE conta_id = :c', ['k' => $kdf, 'c' => $id]);
                Banco::executar('UPDATE contas SET senha_hash = :h WHERE id = :id', ['h' => password_hash($entrar, PASSWORD_DEFAULT), 'id' => $id]);
            }
            Banco::executar('UPDATE contas SET ultimo_acesso = NOW() WHERE id = :id', ['id' => $id]);
            Banco::executar('UPDATE redefinicoes SET usada_em = NOW() WHERE conta_id = :c AND usada_em IS NULL', ['c' => $id]);
            Cadastro::fecharTrocas($id);
            $pdo->commit();
        } catch (\Throwable $e) {
            $pdo->rollBack();
            throw $e;
        }

        // A1: as sessões abertas da conta (a de um aparelho roubado, por exemplo) caem; esta começa com a versão nova
        Sessao::subirVersao($id);
        $aparelho = Sessao::aparelho();
        Sessao::comecarConta($id);
        if ($pacote !== null) {
            Sessao::ligarAparelho((string) $aparelho);
        }
        Sessao::esquecerTodos($id);
        Sessao::lembrar($id);
        $tema = Mensagem::tema((string) $r['app']);
        $quando = date('d/m/Y H:i');
        Resposta::okEDepois(['conta' => self::publica($id), 'csrf' => Sessao::csrf(), 'chaves' => Chaves::estado($id)], static function () use ($r, $tema, $quando): void {
            Mensagem::mandar(
                (string) $r['email'],
                (string) $tema['id'],
                (string) ($r['idioma'] ?? 'pt-BR'),
                'senha_trocada',
                ['nome' => (string) $r['nome'], 'quando' => $quando],
                ['senha_trocada.ola', 'senha_trocada.texto', 'senha_trocada.nao_fui'],
                Email::site() . $tema['endereco']
            );
        });
    }

    /** POST organizacoes/<id>: muda o nome da escola (só a administração dela). */
    public static function renomearOrganizacao(int $org): void
    {
        Sessao::exigirCsrf();
        $id = Sessao::contaId() ?? Resposta::erro('login', 401);
        self::exigirPapel($id, $org, ['admin']);
        $nome = Entrada::texto('nome', 150);
        if ($nome === '') {
            Resposta::erro('vazio');
        }
        Banco::executar('UPDATE organizacoes SET nome = :n WHERE id = :o', ['n' => $nome, 'o' => $org]);
        Resposta::ok(['conta' => self::publica($id)]);
    }

    /** Encerra com 403 se a conta não tiver um dos papéis na organização. */
    public static function exigirPapel(int $conta, int $org, array $papeis): void
    {
        $tem = array_column(
            Banco::linhas('SELECT papel FROM membros WHERE conta_id = :c AND organizacao_id = :o', ['c' => $conta, 'o' => $org]),
            'papel'
        );
        if (!array_intersect($tem, $papeis)) {
            Resposta::erro('proibido', 403);
        }
    }
}
