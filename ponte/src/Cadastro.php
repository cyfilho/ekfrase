<?php
// SPDX-License-Identifier: AGPL-3.0-or-later
declare(strict_types=1);

namespace Ekfrase\Ponte;

/**
 * X2c-2 (`docs/revisao/seguranca-chaves.md` §5): o e-mail confirmado. Criar conta em dois passos, a conta de antes que
 * confirma o e-mail, trocar o e-mail (o novo só vale depois do link; o antigo recebe o "não fui eu").
 *
 * - **Passo 1** (`conta/criar` sem as chaves, `pedir`): a resposta é sempre `{ok:true, modo:"email"}`. Quem não tem
 *   conta recebe "Termine o seu cadastro" (o link e o código de 8 letras); quem tem, "Você já tem conta" (o link de
 *   criar uma senha nova). Ninguém descobre quem tem conta (M5).
 * - **Passo 2** (`conta/cadastro`, `terminar`): pelo código do link (64 hex) ou pelo e-mail + o código curto (a tela
 *   que ficou esperando, o Writer OS). Sem `chaves`, só mostra o cadastro; com elas, cria a conta já confirmada e entra.
 *   O mesmo endereço termina o "confirmar", o "trocar o e-mail" e o "desfazer" (esses não pedem senha: o link basta).
 * - **A conta que vem de outro servidor** (`mudanca`, X13-9): o e-mail leva só o código. O link abriria no navegador a
 *   tela que faz nascer uma pessoa nova, com outras 12 palavras. Aqui a pessoa já existe, e o pacote a traz.
 * - **Servidor sem e-mail** (`modo` "direto": a rede local, o servidor de alguém, o teste local): cria na hora, como
 *   antes, com o e-mail sem confirmar. O modo é do servidor inteiro (`conta/eu` diz `cadastro`).
 */
final class Cadastro
{
    /** Horas que o link (e o código) do cadastro valem. */
    public const HORAS = 24;
    /** Erros do código curto que o cadastro aguenta. */
    public const TENTATIVAS = 5;
    /** Pedidos de cadastro (o passo 1) por IP por hora. */
    public const POR_IP_HORA = 5;
    /** E-mails do cadastro que um endereço recebe por dia, e o intervalo entre dois. */
    public const POR_EMAIL_DIA = 3;
    public const ENTRE_EMAILS_MINUTOS = 2;
    /** Dias que o "não fui eu" do e-mail antigo vale. */
    public const DESFAZER_DIAS = 7;
    /** Os erros de código (os dois jeitos) que um IP pode errar em 15 minutos. */
    public const ERROS_POR_IP = 20;
    /** Sem letras parecidas (0/O, 1/I/L): 31 símbolos, 8 deles ≈ 40 bits. */
    private const ALFABETO = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';

    /** "email" quando o servidor manda e-mail; "direto" quando não (cria a conta na hora). */
    public static function modo(): string
    {
        return Email::ligado() ? 'email' : 'direto';
    }

    /** O código curto (8 símbolos do alfabeto). */
    private static function curto(): string
    {
        $s = '';
        for ($i = 0; $i < 8; $i++) {
            $s .= self::ALFABETO[random_int(0, strlen(self::ALFABETO) - 1)];
        }
        return $s;
    }

    /** Como a pessoa digitou ("kq7m 3xpa", "KQ7M-3XPA") vira "KQ7M3XPA". */
    public static function normalizar(string $s): string
    {
        return (string) preg_replace('/[^A-Z0-9]/', '', strtoupper($s));
    }

    private static function hashCurto(string $email, string $curto): string
    {
        return hash('sha256', 'curto|' . $email . '|' . $curto);
    }

    /** O código como aparece no e-mail e na tela: dois blocos ("KQ7M-3XPA"). */
    private static function mostrar(string $curto): string
    {
        return substr($curto, 0, 4) . '-' . substr($curto, 4);
    }

    // ---------- os limites de e-mail ----------

    /** Este endereço ainda pode receber um e-mail do cadastro agora? (3 por dia, um a cada 2 minutos) */
    private static function podeMandar(string $email): bool
    {
        $chave = hash('sha256', 'email-cadastro|' . $email);
        $l = Banco::linha(
            'SELECT COUNT(*) AS n, MAX(em) > (NOW() - INTERVAL ' . self::ENTRE_EMAILS_MINUTOS . ' MINUTE) AS recente
               FROM tentativas_entrada WHERE chave = :c AND em > (NOW() - INTERVAL 1 DAY)',
            ['c' => $chave]
        );
        return (int) ($l['n'] ?? 0) < self::POR_EMAIL_DIA && (int) ($l['recente'] ?? 0) !== 1;
    }

    private static function contarEmail(string $email): void
    {
        Banco::executar('INSERT INTO tentativas_entrada (chave, em) VALUES (:c, NOW())', ['c' => hash('sha256', 'email-cadastro|' . $email)]);
    }

    /** A senha mudou, ou a conta vai sair: a troca de e-mail que alguém pediu antes disso não vale mais. */
    public static function fecharTrocas(int $conta): void
    {
        Banco::executar("UPDATE cadastros SET expira_em = NOW() WHERE conta_id = :c AND tipo = 'email' AND usado_em IS NULL", ['c' => $conta]);
    }

    /**
     * Um cadastro novo; os abertos do mesmo tipo e da mesma pessoa deixam de valer. O "não fui eu" não fecha o de antes:
     * quem trocou o e-mail sem ser o dono trocaria de novo só para isso. Devolve [código do link, curto].
     */
    private static function novo(string $tipo, ?int $conta, string $email, ?string $antigo, string $nome, ?string $idioma, string $app, int $horas, bool $comCurto, bool $mudanca = false): array
    {
        if ($conta === null) {
            Banco::executar('UPDATE cadastros SET expira_em = NOW() WHERE tipo = :t AND email = :e AND conta_id IS NULL AND usado_em IS NULL AND expira_em > NOW()', ['t' => $tipo, 'e' => $email]);
        } elseif ($tipo !== 'desfazer') {
            Banco::executar('UPDATE cadastros SET expira_em = NOW() WHERE tipo = :t AND conta_id = :c AND usado_em IS NULL AND expira_em > NOW()', ['t' => $tipo, 'c' => $conta]);
        }
        $codigo = bin2hex(random_bytes(32));
        $curto = $comCurto ? self::curto() : null;
        Banco::executar(
            'INSERT INTO cadastros (tipo, conta_id, email, email_antigo, nome, idioma, app, codigo_hash, curto_hash, mudanca, expira_em)
             VALUES (:t, :c, :e, :a, :n, :i, :p, :h, :k, :m, NOW() + INTERVAL ' . $horas . ' HOUR)',
            [
                't' => $tipo, 'c' => $conta, 'e' => $email, 'a' => $antigo, 'n' => $nome, 'i' => $idioma, 'p' => $app,
                'h' => hash('sha256', $codigo), 'k' => $curto === null ? null : self::hashCurto($email, $curto), 'm' => $mudanca ? 1 : 0,
            ]
        );
        return [$codigo, $curto];
    }

    private static function link(array $tema, string $codigo): string
    {
        return Email::site() . $tema['endereco'] . 'cadastro/' . $codigo;
    }

    // ---------- passo 1 ----------

    /**
     * POST conta/criar sem as chaves, num servidor com e-mail: a resposta é sempre a mesma. Na mudança, o e-mail que já tem
     * conta recebe o mesmo código: é com ele que o app, e só ele, fica sabendo que a conta existe (`tem_conta`).
     */
    public static function pedir(string $nome, string $email, string $idioma, string $app, array $tema, bool $mudanca = false): never
    {
        $ip = hash('sha256', 'criar|' . (string) ($_SERVER['REMOTE_ADDR'] ?? ''));
        $feitos = (int) Banco::valor('SELECT COUNT(*) FROM tentativas_entrada WHERE chave = :c AND em > (NOW() - INTERVAL 1 HOUR)', ['c' => $ip]);
        if ($feitos >= self::POR_IP_HORA) {
            Resposta::erro('bloqueado', 429, ['minutos' => 60]);
        }
        Banco::executar('INSERT INTO tentativas_entrada (chave, em) VALUES (:c, NOW())', ['c' => $ip]);
        $resposta = ['modo' => 'email'];
        if (!self::podeMandar($email)) {
            Resposta::ok($resposta);
        }
        self::contarEmail($email);
        $idioma = Idiomas::existe($idioma) ? $idioma : 'pt-BR';
        $c = $mudanca ? null : Banco::linha('SELECT id, nome, email, idioma FROM contas WHERE email = :e', ['e' => $email]);
        if ($c !== null) {
            self::jaTemConta($c, $tema, $idioma, $resposta);
        }
        // o app de onde a pessoa veio (a tela do fim leva de volta a ele); o link usa o tema (sem tema, a página do site)
        $app = preg_match('/^[a-z0-9-]{1,40}$/D', $app) === 1 ? $app : (string) $tema['id'];
        [$codigo, $curto] = self::novo('conta', null, $email, null, $nome, $idioma, $app, self::HORAS, true, $mudanca);
        $tipo = $mudanca ? 'mudanca' : 'cadastro';
        $link = $mudanca ? null : self::link($tema, $codigo);
        Resposta::okEDepois($resposta, static function () use ($email, $nome, $tema, $idioma, $tipo, $link, $curto): void {
            Mensagem::mandar(
                $email,
                (string) $tema['id'],
                $idioma,
                $tipo,
                ['nome' => $nome, 'codigo' => self::mostrar((string) $curto), 'horas' => self::HORAS, 'site' => (string) preg_replace('~^https?://~', '', Email::site())],
                ["$tipo.ola", "$tipo.texto", "$tipo.codigo", "$tipo.nao_fui"],
                $link
            );
        });
    }

    /** O e-mail já tem conta: "Você já tem conta", com o link de criar uma senha nova (os limites do "esqueci"). */
    private static function jaTemConta(array $c, array $tema, string $idioma, array $resposta): never
    {
        $link = Conta::linkDeRedefinir($c, $tema) ?? Email::site() . $tema['endereco'];
        Resposta::okEDepois($resposta, static function () use ($c, $tema, $idioma, $link): void {
            Mensagem::mandar(
                (string) $c['email'],
                (string) $tema['id'],
                $idioma,
                'ja_tem_conta',
                ['nome' => (string) $c['nome'], 'minutos' => Conta::REDEFINIR_MINUTOS],
                ['ja_tem_conta.ola', 'ja_tem_conta.texto', 'ja_tem_conta.nao_fui'],
                $link
            );
        });
    }

    // ---------- a conta de antes confirma o e-mail; trocar o e-mail ----------

    /** O e-mail da conta já foi confirmado? Sem a coluna (a migração 0004 ainda não rodou), não. */
    public static function confirmado(int $conta): bool
    {
        try {
            return Banco::valor('SELECT email_confirmado_em FROM contas WHERE id = :c', ['c' => $conta]) !== null;
        } catch (\PDOException) {
            return false;
        }
    }

    /** POST conta/confirmar-email {app, idioma}: manda o link "Confirme o seu e-mail" para o e-mail da conta. */
    public static function pedirConfirmacao(): void
    {
        Sessao::exigirCsrf();
        $id = Sessao::contaId() ?? Resposta::erro('login', 401);
        if (self::modo() !== 'email') {
            Resposta::erro('email_desligado', 503);
        }
        if (self::confirmado($id)) {
            Resposta::ok(['confirmado' => true]);
        }
        $c = Banco::linha('SELECT id, nome, email, idioma FROM contas WHERE id = :c', ['c' => $id]);
        $email = (string) $c['email'];
        if (!self::podeMandar($email)) {
            Resposta::erro('recente', 429, ['minutos' => self::ENTRE_EMAILS_MINUTOS]);
        }
        self::contarEmail($email);
        $tema = Mensagem::tema(Entrada::texto('app', 40));
        $idioma = Entrada::texto('idioma', 16);
        $idioma = Idiomas::existe($idioma) ? $idioma : (string) ($c['idioma'] ?? 'pt-BR');
        [$codigo] = self::novo('confirmar', $id, $email, null, (string) $c['nome'], $idioma, (string) $tema['id'], self::HORAS, false);
        $link = self::link($tema, $codigo);
        Resposta::okEDepois(['confirmado' => false, 'email' => $email], static function () use ($c, $tema, $idioma, $link): void {
            Mensagem::mandar(
                (string) $c['email'],
                (string) $tema['id'],
                $idioma,
                'confirmar_email',
                ['nome' => (string) $c['nome'], 'horas' => self::HORAS],
                ['confirmar_email.ola', 'confirmar_email.texto', 'confirmar_email.nao_fui'],
                $link
            );
        });
    }

    /**
     * Trocar o e-mail (M6), chamado pelo `conta/perfil` depois da senha atual: o e-mail novo recebe o link e só vale
     * depois dele. Se o novo já tem conta, ele recebe "Você já tem conta" (quem pediu não fica sabendo).
     */
    public static function pedirTroca(int $id, string $novo, array $tema, string $idioma): ?\Closure
    {
        $c = Banco::linha('SELECT id, nome, email, idioma FROM contas WHERE id = :c', ['c' => $id]);
        if ($c === null || !self::podeMandar($novo)) {
            return null;
        }
        self::contarEmail($novo);
        $idioma = Idiomas::existe($idioma) ? $idioma : (string) ($c['idioma'] ?? 'pt-BR');
        $outra = Banco::linha('SELECT id, nome, email, idioma FROM contas WHERE email = :e', ['e' => $novo]);
        if ($outra !== null) {
            return static function () use ($outra, $tema, $idioma): void {
                Mensagem::mandar(
                    (string) $outra['email'],
                    (string) $tema['id'],
                    $idioma,
                    'ja_tem_conta',
                    ['nome' => (string) $outra['nome'], 'minutos' => Conta::REDEFINIR_MINUTOS],
                    ['ja_tem_conta.ola', 'ja_tem_conta.texto', 'ja_tem_conta.nao_fui'],
                    Email::site() . $tema['endereco']
                );
            };
        }
        [$codigo] = self::novo('email', $id, $novo, (string) $c['email'], (string) $c['nome'], $idioma, (string) $tema['id'], self::HORAS, false);
        $link = self::link($tema, $codigo);
        return static function () use ($c, $novo, $tema, $idioma, $link): void {
            Mensagem::mandar(
                $novo,
                (string) $tema['id'],
                $idioma,
                'email_novo',
                ['nome' => (string) $c['nome'], 'email' => $novo, 'horas' => self::HORAS],
                ['email_novo.ola', 'email_novo.texto', 'email_novo.nao_fui'],
                $link
            );
        };
    }

    // ---------- passo 2: o link ou o código ----------

    /** O cadastro aberto do pedido: {codigo} (o link) ou {email, codigo} (o código curto). */
    private static function achar(): array
    {
        $ip = hash('sha256', 'cadastro|' . (string) ($_SERVER['REMOTE_ADDR'] ?? ''));
        $erros = (int) Banco::valor('SELECT COUNT(*) FROM tentativas_entrada WHERE chave = :c AND em > (NOW() - INTERVAL 15 MINUTE)', ['c' => $ip]);
        if ($erros >= self::ERROS_POR_IP) {
            Resposta::erro('bloqueado', 429, ['minutos' => 15]);
        }
        $codigo = Entrada::texto('codigo', 128);
        $email = mb_strtolower(Entrada::texto('email', 190));
        if (preg_match('/^[0-9a-f]{64}$/D', $codigo) === 1) {
            $l = Banco::linha('SELECT * FROM cadastros WHERE codigo_hash = :h AND usado_em IS NULL AND expira_em > NOW()', ['h' => hash('sha256', $codigo)]);
            if ($l !== null) {
                return $l;
            }
        } elseif ($email !== '') {
            $l = Banco::linha(
                'SELECT * FROM cadastros WHERE email = :e AND curto_hash IS NOT NULL AND usado_em IS NULL AND expira_em > NOW() ORDER BY id DESC LIMIT 1',
                ['e' => $email]
            );
            if ($l !== null && hash_equals((string) $l['curto_hash'], self::hashCurto($email, self::normalizar($codigo)))) {
                return $l;
            }
            if ($l !== null) {
                $tentativas = (int) $l['tentativas'] + 1;
                Banco::executar(
                    'UPDATE cadastros SET tentativas = :t' . ($tentativas >= self::TENTATIVAS ? ', expira_em = NOW()' : '') . ' WHERE id = :id',
                    ['t' => $tentativas, 'id' => (int) $l['id']]
                );
                Banco::executar('INSERT INTO tentativas_entrada (chave, em) VALUES (:c, NOW())', ['c' => $ip]);
                if ($tentativas >= self::TENTATIVAS) {
                    Resposta::erro('codigo_recusado', 410);
                }
                Resposta::erro('codigo_invalido', 410, ['restam' => self::TENTATIVAS - $tentativas]);
            }
        }
        Banco::executar('INSERT INTO tentativas_entrada (chave, em) VALUES (:c, NOW())', ['c' => $ip]);
        Resposta::erro('codigo_invalido', 410);
    }

    private static function usar(array $cad): void
    {
        Banco::executar('UPDATE cadastros SET usado_em = NOW() WHERE id = :id', ['id' => (int) $cad['id']]);
    }

    /**
     * POST conta/cadastro {codigo} ou {email, codigo}, e {chaves} para terminar a conta nova.
     * - `conta`: sem `chaves`, `{cadastro: {tipo, nome, email, app}}` (a tela pede a senha); com elas, a conta nasce
     *   confirmada e já entra (`{conta, csrf, chaves}`, como o `conta/criar` de antes). O de uma mudança diz também
     *   `mudanca: true` e `tem_conta`, e só termina com uma pessoa trazida de outro servidor.
     * - `confirmar`, `email`, `desfazer`: terminam na hora (`{cadastro: {tipo, email}}`).
     */
    public static function terminar(): void
    {
        Sessao::exigirCsrf();
        $cad = self::achar();
        $tipo = (string) $cad['tipo'];
        $email = (string) $cad['email'];
        $tema = Mensagem::tema((string) $cad['app']);
        if ($tipo === 'confirmar') {
            Banco::executar('UPDATE contas SET email_confirmado_em = NOW() WHERE id = :c AND email = :e', ['c' => (int) $cad['conta_id'], 'e' => $email]);
            self::usar($cad);
            Resposta::ok(['cadastro' => ['tipo' => $tipo, 'email' => $email]]);
        }
        if ($tipo === 'email') {
            self::confirmarTroca($cad, $tema);
        }
        if ($tipo === 'desfazer') {
            self::desfazerTroca($cad);
        }
        $mudanca = (int) $cad['mudanca'] === 1;
        if (!is_array(Entrada::json()['chaves'] ?? null)) {
            $mais = $mudanca ? ['mudanca' => true, 'tem_conta' => Banco::valor('SELECT 1 FROM contas WHERE email = :e', ['e' => $email]) !== null] : [];
            Resposta::ok(['cadastro' => ['tipo' => 'conta', 'nome' => (string) $cad['nome'], 'email' => $email, 'app' => (string) $cad['app']] + $mais]);
        }
        $k = Chaves::lerPacote(Entrada::json()['chaves'], null, true);
        if ($mudanca && $k['trazida'] === null) {
            Resposta::erro('chaves');
        }
        $pdo = Banco::pdo();
        $pdo->beginTransaction();
        try {
            if (Banco::valor('SELECT 1 FROM contas WHERE email = :e FOR UPDATE', ['e' => $email]) !== null) {
                // nasceu outra conta com este e-mail depois do passo 1 (um convite, outro cadastro): quem tem o código é o dono
                Banco::executar('UPDATE cadastros SET usado_em = NOW() WHERE id = :id', ['id' => (int) $cad['id']]);
                $pdo->commit();
                Resposta::erro('email_usado', 409);
            }
            Banco::executar(
                'INSERT INTO contas (nome, email, senha_hash, idioma, email_confirmado_em) VALUES (:n, :e, NULL, :i, NOW())',
                ['n' => (string) $cad['nome'], 'e' => $email, 'i' => $cad['idioma']]
            );
            $id = (int) $pdo->lastInsertId();
            Chaves::gravarPacote($id, $k);
            Banco::executar("UPDATE cadastros SET usado_em = NOW() WHERE tipo = 'conta' AND email = :e AND usado_em IS NULL", ['e' => $email]);
            $pdo->commit();
        } catch (\Throwable $e) {
            if ($pdo->inTransaction()) {
                $pdo->rollBack();
            }
            throw $e;
        }
        Membros::chegou($k);
        $aparelho = Sessao::aparelho();
        Sessao::comecarConta($id);
        Sessao::ligarAparelho((string) $aparelho);
        Sessao::lembrar($id);
        Resposta::ok(['conta' => Conta::publica($id), 'csrf' => Sessao::csrf(), 'chaves' => Chaves::estado($id)]);
    }

    /** O link do e-mail novo: a troca vale, e o antigo recebe o aviso com o "não fui eu" (7 dias). */
    private static function confirmarTroca(array $cad, array $tema): never
    {
        $id = (int) $cad['conta_id'];
        $novo = (string) $cad['email'];
        $antigo = (string) $cad['email_antigo'];
        $c = Banco::linha('SELECT nome, email, idioma FROM contas WHERE id = :c', ['c' => $id]);
        if ($c === null || (string) $c['email'] !== $antigo) {
            self::usar($cad);
            Resposta::erro('codigo_invalido', 410);
        }
        if (Banco::valor('SELECT 1 FROM contas WHERE email = :e', ['e' => $novo]) !== null) {
            self::usar($cad);
            Resposta::erro('email_usado', 409);
        }
        Banco::executar('UPDATE contas SET email = :e, email_confirmado_em = NOW() WHERE id = :c', ['e' => $novo, 'c' => $id]);
        self::usar($cad);
        [$codigo] = self::novo('desfazer', $id, $antigo, $novo, (string) $c['nome'], $cad['idioma'], (string) $tema['id'], self::DESFAZER_DIAS * 24, false);
        $link = self::link($tema, $codigo);
        $quando = date('d/m/Y H:i');
        $idioma = (string) ($cad['idioma'] ?? $c['idioma'] ?? 'pt-BR');
        Resposta::okEDepois(['cadastro' => ['tipo' => 'email', 'email' => $novo]], static function () use ($c, $antigo, $novo, $tema, $idioma, $link, $quando): void {
            Mensagem::mandar(
                $antigo,
                (string) $tema['id'],
                $idioma,
                'email_trocado',
                ['nome' => (string) $c['nome'], 'email' => $novo, 'quando' => $quando, 'dias' => self::DESFAZER_DIAS],
                ['email_trocado.ola', 'email_trocado.texto', 'email_trocado.nao_fui'],
                $link
            );
        });
    }

    /**
     * "Não fui eu" (o link no e-mail antigo): o e-mail volta, todas as sessões caem (quem trocou estava com a senha)
     * e os "lembrar" são esquecidos. A tela leva a pessoa a criar uma senha nova.
     */
    private static function desfazerTroca(array $cad): never
    {
        $id = (int) $cad['conta_id'];
        $volta = (string) $cad['email'];
        $outra = Banco::valor('SELECT id FROM contas WHERE email = :e AND id <> :c', ['e' => $volta, 'c' => $id]);
        if ($outra !== null) {
            // o link fica aberto, para quando o endereço ficar livre
            Resposta::erro('email_usado', 409);
        }
        Banco::executar('UPDATE contas SET email = :e, email_confirmado_em = NOW() WHERE id = :c', ['e' => $volta, 'c' => $id]);
        self::usar($cad);
        // os links que quem trocou ainda tenha caem: os de trocar, os de senha nova e o "não fui eu" das trocas seguintes
        self::fecharTrocas($id);
        Banco::executar("UPDATE cadastros SET expira_em = NOW() WHERE conta_id = :c AND tipo = 'desfazer' AND id > :id AND usado_em IS NULL", ['c' => $id, 'id' => (int) $cad['id']]);
        Banco::executar('UPDATE redefinicoes SET usada_em = NOW() WHERE conta_id = :c AND usada_em IS NULL', ['c' => $id]);
        Sessao::subirVersao($id);
        Sessao::esquecerTodos($id);
        if (($_SESSION['conta_id'] ?? null) === $id) {
            unset($_SESSION['conta_id'], $_SESSION['aparelho'], $_SESSION['versao']);
        }
        Resposta::ok(['cadastro' => ['tipo' => 'desfazer', 'email' => $volta]]);
    }
}
