<?php
// SPDX-License-Identifier: AGPL-3.0-or-later
declare(strict_types=1);

namespace Ekfrase\Ponte;

/**
 * Escolas pedidas pelos usuários (DEC-P059).
 *
 * 1. Quem tem conta Ekfrase PEDE o cadastro de uma escola (`escolas/pedir`).
 * 2. A equipe Ekfrase APROVA (a escola nasce; quem pediu vira administração e
 *    coordenação geral) ou RECUSA, com motivo. Os dois lados recebem e-mail.
 * 3. A coordenação cria cursos e turmas e CONVIDA alunos e professores já
 *    matriculando numa turma; o cadastro fica pendente (tabela `convites`) até a
 *    pessoa abrir o link do e-mail e entrar com uma conta Ekfrase.
 *
 * Quem faz o quê é o do Vernákula antigo: cursos, turmas, cadastro e matrícula
 * são da coordenação geral e da coordenação (G e C); os papéis de cada pessoa,
 * só da administração (A).
 */
final class Escolas
{
    /** Quem cuida de cursos, turmas, cadastro e matrícula. */
    private const COORDENA = ['coord_geral', 'coordenacao'];
    /** Quem vê a administração da escola. */
    private const ADMINISTRA = ['admin', 'coord_geral', 'coordenacao'];
    private const PAPEIS = ['admin', 'coord_geral', 'coordenacao', 'docente', 'discente'];
    /** Papéis que se convidam (os outros, a administração dá depois, em Permissões). */
    private const CONVIDAVEIS = ['docente', 'discente'];

    public const CONVITE_DIAS = 14;
    public const PEDIDOS_POR_DIA = 3;
    public const CONVITES_POR_HORA = 300;

    // ---------------------------------------------------------------- pedidos

    /** POST escolas/pedir {nome, cidade, mensagem, idioma}: um pedido aberto por conta. */
    public static function pedir(): void
    {
        Sessao::exigirCsrf();
        $conta = Sessao::contaId() ?? Resposta::erro('login', 401);
        $nome = Entrada::texto('nome', 150);
        $cidade = Entrada::texto('cidade', 150);
        $mensagem = Entrada::texto('mensagem', 2000);
        if ($nome === '' || $cidade === '' || $mensagem === '') {
            Resposta::erro('vazio');
        }
        if (Banco::valor("SELECT 1 FROM pedidos_escola WHERE conta_id = :c AND situacao = 'aberto'", ['c' => $conta]) !== null) {
            Resposta::erro('pedido_aberto', 409);
        }
        $hoje = (int) Banco::valor('SELECT COUNT(*) FROM pedidos_escola WHERE conta_id = :c AND criado_em > (NOW() - INTERVAL 1 DAY)', ['c' => $conta]);
        if ($hoje >= self::PEDIDOS_POR_DIA) {
            Resposta::erro('bloqueado', 429, ['minutos' => 24 * 60]);
        }
        Banco::executar(
            'INSERT INTO pedidos_escola (conta_id, nome, cidade, mensagem) VALUES (:c, :n, :ci, :m)',
            ['c' => $conta, 'n' => $nome, 'ci' => $cidade, 'm' => $mensagem]
        );
        $id = (int) Banco::pdo()->lastInsertId();
        $quem = Banco::linha('SELECT nome, email FROM contas WHERE id = :c', ['c' => $conta]) ?? ['nome' => '', 'email' => ''];
        $equipe = Banco::linhas('SELECT c.nome, c.email, c.idioma FROM equipe_ekfrase e JOIN contas c ON c.id = e.conta_id');
        Resposta::okEDepois(['pedido' => self::pedidoPublico($id)], static function () use ($equipe, $quem, $nome, $cidade, $mensagem): void {
            foreach ($equipe as $e) {
                Mensagem::mandar(
                    (string) $e['email'],
                    'ekfrase',
                    (string) ($e['idioma'] ?? 'pt-BR'),
                    'escola_pedido',
                    ['nome' => (string) $e['nome'], 'quem' => (string) $quem['nome'], 'email' => (string) $quem['email'], 'escola' => $nome, 'cidade' => $cidade, 'mensagem' => $mensagem],
                    ['escola_pedido.ola', 'escola_pedido.texto', 'escola_pedido.mensagem'],
                    Email::site() . '/equipe/pedidos'
                );
            }
        });
    }

    /** GET escolas/pedidos: os pedidos de quem entrou (para ver a situação). */
    public static function meusPedidos(): void
    {
        $conta = Sessao::contaId() ?? Resposta::erro('login', 401);
        $ids = Banco::linhas('SELECT id FROM pedidos_escola WHERE conta_id = :c ORDER BY criado_em DESC, id DESC', ['c' => $conta]);
        Resposta::ok(['pedidos' => array_map(static fn (array $l): array => self::pedidoPublico((int) $l['id']), $ids)]);
    }

    private static function pedidoPublico(int $id, bool $equipe = false): array
    {
        $p = Banco::linha(
            'SELECT p.*, c.nome AS quem, c.email AS quem_email FROM pedidos_escola p JOIN contas c ON c.id = p.conta_id WHERE p.id = :id',
            ['id' => $id]
        ) ?? [];
        $r = [
            'id' => (int) $p['id'],
            'nome' => (string) $p['nome'],
            'cidade' => (string) $p['cidade'],
            'mensagem' => (string) $p['mensagem'],
            'situacao' => (string) $p['situacao'],
            'motivo' => $p['motivo'] === null ? null : (string) $p['motivo'],
            'escola' => $p['organizacao_id'] === null ? null : (int) $p['organizacao_id'],
            'criado_em' => (string) $p['criado_em'],
            'decidido_em' => $p['decidido_em'] === null ? null : (string) $p['decidido_em'],
        ];
        if ($equipe) {
            $r['quem'] = ['id' => (int) $p['conta_id'], 'nome' => (string) $p['quem'], 'email' => (string) $p['quem_email']];
        }
        return $r;
    }

    // ---------------------------------------------------------------- equipe

    /** GET equipe/pedidos?situacao=aberto|todos */
    public static function listarPedidos(): void
    {
        Conta::exigirEquipe();
        $todos = ($_GET['situacao'] ?? 'aberto') === 'todos';
        $ids = Banco::linhas(
            'SELECT id FROM pedidos_escola' . ($todos ? '' : " WHERE situacao = 'aberto'") . ' ORDER BY (situacao = \'aberto\') DESC, criado_em DESC, id DESC LIMIT 500'
        );
        Resposta::ok(['pedidos' => array_map(static fn (array $l): array => self::pedidoPublico((int) $l['id'], true), $ids)]);
    }

    /** POST equipe/pedidos/<id>/aprovar: a escola nasce; quem pediu vira administração + coordenação geral. */
    public static function aprovar(int $id): void
    {
        Sessao::exigirCsrf();
        $eu = Conta::exigirEquipe();
        $pdo = Banco::pdo();
        $pdo->beginTransaction();
        try {
            $p = Banco::linha("SELECT * FROM pedidos_escola WHERE id = :id FOR UPDATE", ['id' => $id]);
            if ($p === null) {
                $pdo->rollBack();
                Resposta::erro('nao_achado', 404);
            }
            if ((string) $p['situacao'] !== 'aberto') {
                $pdo->rollBack();
                Resposta::erro('decidido', 409);
            }
            Banco::executar('INSERT INTO organizacoes (nome, slug) VALUES (:n, :s)', ['n' => (string) $p['nome'], 's' => self::slugLivre((string) $p['nome'])]);
            $org = (int) $pdo->lastInsertId();
            foreach (['admin', 'coord_geral'] as $papel) {
                Banco::executar('INSERT INTO membros (organizacao_id, conta_id, papel) VALUES (:o, :c, :p)', ['o' => $org, 'c' => (int) $p['conta_id'], 'p' => $papel]);
            }
            Banco::executar(
                "UPDATE pedidos_escola SET situacao = 'aprovado', organizacao_id = :o, decidido_em = NOW(), decidido_por = :e WHERE id = :id",
                ['o' => $org, 'e' => $eu, 'id' => $id]
            );
            $pdo->commit();
        } catch (\Throwable $e) {
            if ($pdo->inTransaction()) {
                $pdo->rollBack();
            }
            throw $e;
        }
        $quem = Banco::linha('SELECT nome, email, idioma FROM contas WHERE id = :c', ['c' => (int) $p['conta_id']]) ?? [];
        $tema = Mensagem::tema('vernakula');
        Resposta::okEDepois(['pedido' => self::pedidoPublico($id, true)], static function () use ($quem, $p, $tema): void {
            Mensagem::mandar(
                (string) $quem['email'],
                'vernakula',
                (string) ($quem['idioma'] ?? 'pt-BR'),
                'escola_aprovada',
                ['nome' => (string) $quem['nome'], 'escola' => (string) $p['nome']],
                ['escola_aprovada.ola', 'escola_aprovada.texto', 'escola_aprovada.proximo'],
                Email::site() . $tema['endereco']
            );
        });
    }

    /** POST equipe/pedidos/<id>/recusar {motivo}: o motivo (opcional) vai no e-mail. */
    public static function recusar(int $id): void
    {
        Sessao::exigirCsrf();
        $eu = Conta::exigirEquipe();
        $motivo = Entrada::texto('motivo', 2000);
        $p = Banco::linha('SELECT * FROM pedidos_escola WHERE id = :id', ['id' => $id]) ?? Resposta::erro('nao_achado', 404);
        if ((string) $p['situacao'] !== 'aberto') {
            Resposta::erro('decidido', 409);
        }
        Banco::executar(
            "UPDATE pedidos_escola SET situacao = 'recusado', motivo = :m, decidido_em = NOW(), decidido_por = :e WHERE id = :id AND situacao = 'aberto'",
            ['m' => $motivo === '' ? null : $motivo, 'e' => $eu, 'id' => $id]
        );
        $quem = Banco::linha('SELECT nome, email, idioma FROM contas WHERE id = :c', ['c' => (int) $p['conta_id']]) ?? [];
        Resposta::okEDepois(['pedido' => self::pedidoPublico($id, true)], static function () use ($quem, $p, $motivo): void {
            Mensagem::mandar(
                (string) $quem['email'],
                'vernakula',
                (string) ($quem['idioma'] ?? 'pt-BR'),
                'escola_recusada',
                ['nome' => (string) $quem['nome'], 'escola' => (string) $p['nome'], 'motivo' => $motivo],
                array_merge(['escola_recusada.ola', 'escola_recusada.texto'], $motivo === '' ? [] : ['escola_recusada.motivo'], ['escola_recusada.resposta'])
            );
        });
    }

    /** GET equipe/escolas: todas as escolas do site, com quantas pessoas e se estão arquivadas. */
    public static function listarEscolas(): void
    {
        Conta::exigirEquipe();
        $linhas = Banco::linhas(
            'SELECT o.id, o.nome, o.criada_em, (a.organizacao_id IS NOT NULL) AS arquivada,
                    (SELECT COUNT(DISTINCT m.conta_id) FROM membros m WHERE m.organizacao_id = o.id) AS pessoas,
                    (SELECT COUNT(*) FROM convites v WHERE v.organizacao_id = o.id AND v.aceito_em IS NULL AND v.fechado_em IS NULL AND v.expira_em > NOW()) AS pendentes
               FROM organizacoes o LEFT JOIN organizacoes_arquivadas a ON a.organizacao_id = o.id
              ORDER BY arquivada, o.nome, o.id'
        );
        Resposta::ok(['escolas' => array_map(static fn (array $l): array => [
            'id' => (int) $l['id'],
            'nome' => (string) $l['nome'],
            'criada_em' => (string) $l['criada_em'],
            'arquivada' => (bool) $l['arquivada'],
            'pessoas' => (int) $l['pessoas'],
            'pendentes' => (int) $l['pendentes'],
        ], $linhas)]);
    }

    /** POST equipe/escolas/<id>/arquivar {arquivada}: some (ou volta) para quem é membro; nada se apaga. */
    public static function arquivar(int $org): void
    {
        Sessao::exigirCsrf();
        $eu = Conta::exigirEquipe();
        if (Banco::valor('SELECT 1 FROM organizacoes WHERE id = :o', ['o' => $org]) === null) {
            Resposta::erro('nao_achado', 404);
        }
        if ((Entrada::json()['arquivada'] ?? true) === false) {
            Banco::executar('DELETE FROM organizacoes_arquivadas WHERE organizacao_id = :o', ['o' => $org]);
        } else {
            Banco::executar('INSERT IGNORE INTO organizacoes_arquivadas (organizacao_id, por) VALUES (:o, :e)', ['o' => $org, 'e' => $eu]);
        }
        Resposta::ok();
    }

    // ---------------------------------------------------------------- a escola por dentro

    /**
     * GET escolas/<id>: a administração da escola — cursos com as turmas (quem
     * está em cada uma e quem está pendente), as pessoas com os papéis e os
     * convites abertos. Para a administração e a coordenação.
     */
    public static function painel(int $org): void
    {
        $eu = Sessao::contaId() ?? Resposta::erro('login', 401);
        $escola = self::exigir($eu, $org, self::ADMINISTRA);

        $convites = array_map([self::class, 'convitePublico'], Banco::linhas(
            'SELECT v.*, t.nome AS turma_nome, c.nome AS curso_nome FROM convites v
               LEFT JOIN turmas t ON t.id = v.turma_id LEFT JOIN cursos c ON c.id = t.curso_id
              WHERE v.organizacao_id = :o AND v.aceito_em IS NULL AND v.fechado_em IS NULL
              ORDER BY v.nome, v.id',
            ['o' => $org]
        ));
        $matriculas = Banco::linhas(
            'SELECT m.turma_id, m.conta_id, m.papel, k.nome FROM matriculas m
               JOIN turmas t ON t.id = m.turma_id JOIN cursos c ON c.id = t.curso_id JOIN contas k ON k.id = m.conta_id
              WHERE c.organizacao_id = :o ORDER BY k.nome, k.id',
            ['o' => $org]
        );
        $cursos = [];
        foreach (Banco::linhas('SELECT id, nome FROM cursos WHERE organizacao_id = :o ORDER BY nome, id', ['o' => $org]) as $c) {
            $cursos[(int) $c['id']] = ['id' => (int) $c['id'], 'nome' => (string) $c['nome'], 'turmas' => []];
        }
        $turmas = Banco::linhas(
            'SELECT t.id, t.nome, t.curso_id FROM turmas t JOIN cursos c ON c.id = t.curso_id WHERE c.organizacao_id = :o ORDER BY t.nome, t.id',
            ['o' => $org]
        );
        foreach ($turmas as $t) {
            $tid = (int) $t['id'];
            $cursos[(int) $t['curso_id']]['turmas'][] = [
                'id' => $tid,
                'nome' => (string) $t['nome'],
                'pessoas' => array_values(array_map(
                    static fn (array $m): array => ['id' => (int) $m['conta_id'], 'nome' => (string) $m['nome'], 'papel' => (string) $m['papel']],
                    array_filter($matriculas, static fn (array $m): bool => (int) $m['turma_id'] === $tid)
                )),
                'pendentes' => array_values(array_filter($convites, static fn (array $v): bool => $v['turma'] === $tid)),
            ];
        }
        $pessoas = [];
        foreach (Banco::linhas(
            'SELECT k.id, k.nome, k.email, m.papel FROM membros m JOIN contas k ON k.id = m.conta_id
              WHERE m.organizacao_id = :o ORDER BY k.nome, k.id, m.papel',
            ['o' => $org]
        ) as $l) {
            $pid = (int) $l['id'];
            $pessoas[$pid] ??= ['id' => $pid, 'nome' => (string) $l['nome'], 'email' => (string) $l['email'], 'papeis' => []];
            $pessoas[$pid]['papeis'][] = (string) $l['papel'];
        }
        Resposta::ok([
            'escola' => $escola,
            'cursos' => array_values($cursos),
            'pessoas' => array_values($pessoas),
            'convites' => $convites,
        ]);
    }

    /** POST escolas/<id>/cursos {nome} */
    public static function criarCurso(int $org): void
    {
        Sessao::exigirCsrf();
        $eu = Sessao::contaId() ?? Resposta::erro('login', 401);
        self::exigir($eu, $org, self::COORDENA);
        $nome = Entrada::texto('nome', 100);
        if ($nome === '') {
            Resposta::erro('vazio');
        }
        Banco::executar('INSERT INTO cursos (organizacao_id, nome) VALUES (:o, :n)', ['o' => $org, 'n' => $nome]);
        Resposta::ok(['curso' => ['id' => (int) Banco::pdo()->lastInsertId(), 'nome' => $nome]]);
    }

    /** POST cursos/<id> {nome} */
    public static function renomearCurso(int $curso): void
    {
        Sessao::exigirCsrf();
        $eu = Sessao::contaId() ?? Resposta::erro('login', 401);
        self::exigir($eu, self::orgDoCurso($curso), self::COORDENA);
        $nome = Entrada::texto('nome', 100);
        if ($nome === '') {
            Resposta::erro('vazio');
        }
        Banco::executar('UPDATE cursos SET nome = :n WHERE id = :c', ['n' => $nome, 'c' => $curso]);
        Resposta::ok();
    }

    /** POST cursos/<id>/apagar: só curso sem turmas. */
    public static function apagarCurso(int $curso): void
    {
        Sessao::exigirCsrf();
        $eu = Sessao::contaId() ?? Resposta::erro('login', 401);
        self::exigir($eu, self::orgDoCurso($curso), self::COORDENA);
        if (Banco::valor('SELECT 1 FROM turmas WHERE curso_id = :c LIMIT 1', ['c' => $curso]) !== null) {
            Resposta::erro('nao_vazio', 409);
        }
        Banco::executar('DELETE FROM cursos WHERE id = :c', ['c' => $curso]);
        Resposta::ok();
    }

    /** POST cursos/<id>/turmas {nome} */
    public static function criarTurma(int $curso): void
    {
        Sessao::exigirCsrf();
        $eu = Sessao::contaId() ?? Resposta::erro('login', 401);
        self::exigir($eu, self::orgDoCurso($curso), self::COORDENA);
        $nome = Entrada::texto('nome', 100);
        if ($nome === '') {
            Resposta::erro('vazio');
        }
        Banco::executar('INSERT INTO turmas (curso_id, nome) VALUES (:c, :n)', ['c' => $curso, 'n' => $nome]);
        Resposta::ok(['turma' => ['id' => (int) Banco::pdo()->lastInsertId(), 'nome' => $nome]]);
    }

    /** POST turmas/<id> {nome} */
    public static function renomearTurma(int $turma): void
    {
        Sessao::exigirCsrf();
        $eu = Sessao::contaId() ?? Resposta::erro('login', 401);
        self::exigir($eu, self::orgDaTurma($turma), self::COORDENA);
        $nome = Entrada::texto('nome', 100);
        if ($nome === '') {
            Resposta::erro('vazio');
        }
        Banco::executar('UPDATE turmas SET nome = :n WHERE id = :t', ['n' => $nome, 't' => $turma]);
        Resposta::ok();
    }

    /** POST turmas/<id>/apagar: só turma sem ninguém (nem pendente). */
    public static function apagarTurma(int $turma): void
    {
        Sessao::exigirCsrf();
        $eu = Sessao::contaId() ?? Resposta::erro('login', 401);
        self::exigir($eu, self::orgDaTurma($turma), self::COORDENA);
        $ocupada = Banco::valor('SELECT 1 FROM matriculas WHERE turma_id = :t LIMIT 1', ['t' => $turma]) !== null
            || Banco::valor('SELECT 1 FROM convites WHERE turma_id = :t AND aceito_em IS NULL AND fechado_em IS NULL LIMIT 1', ['t' => $turma]) !== null;
        if ($ocupada) {
            Resposta::erro('nao_vazio', 409);
        }
        Banco::executar('DELETE FROM turmas WHERE id = :t', ['t' => $turma]);
        Resposta::ok();
    }

    /** POST turmas/<id>/matricular {conta, papel}: quem já é da escola, com esse papel nela. */
    public static function matricular(int $turma): void
    {
        Sessao::exigirCsrf();
        $eu = Sessao::contaId() ?? Resposta::erro('login', 401);
        $org = self::orgDaTurma($turma);
        self::exigir($eu, $org, self::COORDENA);
        [$conta, $papel] = self::contaEPapel($org);
        Banco::executar('INSERT IGNORE INTO matriculas (turma_id, conta_id, papel) VALUES (:t, :c, :p)', ['t' => $turma, 'c' => $conta, 'p' => $papel]);
        Resposta::ok();
    }

    /** POST turmas/<id>/desmatricular {conta, papel}: sai da turma (continua na escola). */
    public static function desmatricular(int $turma): void
    {
        Sessao::exigirCsrf();
        $eu = Sessao::contaId() ?? Resposta::erro('login', 401);
        self::exigir($eu, self::orgDaTurma($turma), self::COORDENA);
        $conta = (int) (Entrada::json()['conta'] ?? 0);
        $papel = Entrada::texto('papel', 20);
        Banco::executar('DELETE FROM matriculas WHERE turma_id = :t AND conta_id = :c AND papel = :p', ['t' => $turma, 'c' => $conta, 'p' => $papel]);
        Resposta::ok();
    }

    /**
     * POST escolas/<id>/papeis {conta, papeis[]}: os papéis de uma pessoa na
     * escola (só a administração). Lista vazia = a pessoa sai da escola (e das
     * turmas). A escola nunca fica sem administração.
     */
    public static function papeis(int $org): void
    {
        Sessao::exigirCsrf();
        $eu = Sessao::contaId() ?? Resposta::erro('login', 401);
        self::exigir($eu, $org, ['admin']);
        $conta = (int) (Entrada::json()['conta'] ?? 0);
        $lista = Entrada::json()['papeis'] ?? null;
        if (!is_array($lista)) {
            Resposta::erro('dados');
        }
        $novos = array_values(array_unique(array_filter($lista, static fn ($p): bool => is_string($p))));
        if (array_diff($novos, self::PAPEIS) !== []) {
            Resposta::erro('dados');
        }
        if (Banco::valor('SELECT 1 FROM membros WHERE organizacao_id = :o AND conta_id = :c LIMIT 1', ['o' => $org, 'c' => $conta]) === null) {
            Resposta::erro('fora', 404);
        }
        if (!in_array('admin', $novos, true)) {
            $outros = (int) Banco::valor("SELECT COUNT(*) FROM membros WHERE organizacao_id = :o AND papel = 'admin' AND conta_id <> :c", ['o' => $org, 'c' => $conta]);
            if ($outros === 0) {
                Resposta::erro('ultimo_admin', 409);
            }
        }
        $pdo = Banco::pdo();
        $pdo->beginTransaction();
        try {
            Banco::executar('DELETE FROM membros WHERE organizacao_id = :o AND conta_id = :c', ['o' => $org, 'c' => $conta]);
            foreach ($novos as $p) {
                Banco::executar('INSERT INTO membros (organizacao_id, conta_id, papel) VALUES (:o, :c, :p)', ['o' => $org, 'c' => $conta, 'p' => $p]);
            }
            // Sem o papel, sai das turmas em que estava com ele.
            foreach (self::CONVIDAVEIS as $p) {
                if (!in_array($p, $novos, true)) {
                    Banco::executar(
                        'DELETE m FROM matriculas m JOIN turmas t ON t.id = m.turma_id JOIN cursos c ON c.id = t.curso_id
                          WHERE c.organizacao_id = :o AND m.conta_id = :c AND m.papel = :p',
                        ['o' => $org, 'c' => $conta, 'p' => $p]
                    );
                }
            }
            $pdo->commit();
        } catch (\Throwable $e) {
            if ($pdo->inTransaction()) {
                $pdo->rollBack();
            }
            throw $e;
        }
        Resposta::ok();
    }

    // ---------------------------------------------------------------- convites

    /**
     * POST escolas/<id>/convites {nome, email, papel, turma, idioma}: cadastra a
     * pessoa já matriculando na turma. Quem já é da escola com esse papel é
     * matriculado na hora (`matriculado: true`); os outros recebem o convite.
     */
    public static function convidar(int $org): void
    {
        Sessao::exigirCsrf();
        $eu = Sessao::contaId() ?? Resposta::erro('login', 401);
        $escola = self::exigir($eu, $org, self::COORDENA);
        $nome = Entrada::texto('nome', 150);
        $email = mb_strtolower(Entrada::texto('email', 190));
        $papel = Entrada::texto('papel', 20);
        $turmaBruta = Entrada::json()['turma'] ?? null;
        $turma = is_int($turmaBruta) ? $turmaBruta : null;
        if ($nome === '' || $email === '') {
            Resposta::erro('vazio');
        }
        if (filter_var($email, FILTER_VALIDATE_EMAIL) === false) {
            Resposta::erro('email');
        }
        if (!in_array($papel, self::CONVIDAVEIS, true)) {
            Resposta::erro('dados');
        }
        if ($turma !== null && Banco::valor(
            'SELECT 1 FROM turmas t JOIN cursos c ON c.id = t.curso_id WHERE t.id = :t AND c.organizacao_id = :o',
            ['t' => $turma, 'o' => $org]
        ) === null) {
            Resposta::erro('turma', 404);
        }

        // Já é da escola com esse papel: só matricula (não precisa aceitar de novo).
        $jaConta = Banco::valor(
            'SELECT k.id FROM contas k JOIN membros m ON m.conta_id = k.id WHERE k.email = :e AND m.organizacao_id = :o AND m.papel = :p',
            ['e' => $email, 'o' => $org, 'p' => $papel]
        );
        if ($jaConta !== null) {
            if ($turma !== null) {
                Banco::executar('INSERT IGNORE INTO matriculas (turma_id, conta_id, papel) VALUES (:t, :c, :p)', ['t' => $turma, 'c' => (int) $jaConta, 'p' => $papel]);
            }
            Resposta::ok(['matriculado' => true]);
        }
        if (Banco::valor(
            'SELECT 1 FROM convites WHERE organizacao_id = :o AND email = :e AND papel = :p AND aceito_em IS NULL AND fechado_em IS NULL AND expira_em > NOW()',
            ['o' => $org, 'e' => $email, 'p' => $papel]
        ) !== null) {
            Resposta::erro('ja_convidado', 409);
        }
        if (!Email::ligado()) {
            Resposta::erro('email_desligado', 503);
        }
        self::limiteDeConvites($org);
        $codigo = bin2hex(random_bytes(32));
        $idioma = Entrada::texto('idioma', 16);
        Banco::executar(
            'INSERT INTO convites (organizacao_id, nome, email, papel, turma_id, codigo_hash, idioma, convidado_por, expira_em)
             VALUES (:o, :n, :e, :p, :t, :h, :i, :q, NOW() + INTERVAL ' . self::CONVITE_DIAS . ' DAY)',
            ['o' => $org, 'n' => $nome, 'e' => $email, 'p' => $papel, 't' => $turma, 'h' => hash('sha256', $codigo), 'i' => Idiomas::existe($idioma) ? $idioma : null, 'q' => $eu]
        );
        $id = (int) Banco::pdo()->lastInsertId();
        $convite = self::convitePorId($id);
        Resposta::okEDepois(['convite' => $convite], static function () use ($id, $codigo, $escola, $eu): void {
            self::mandarConvite($id, $codigo, $escola['nome'], $eu);
        });
    }

    /** POST convites/<id>/reenviar: código novo (o antigo deixa de valer) e mais 14 dias. */
    public static function reenviar(int $id): void
    {
        Sessao::exigirCsrf();
        $eu = Sessao::contaId() ?? Resposta::erro('login', 401);
        $v = Banco::linha('SELECT organizacao_id, enviado_em > (NOW() - INTERVAL 2 MINUTE) AS recente FROM convites WHERE id = :id AND aceito_em IS NULL AND fechado_em IS NULL', ['id' => $id])
            ?? Resposta::erro('nao_achado', 404);
        $escola = self::exigir($eu, (int) $v['organizacao_id'], self::COORDENA);
        if ((bool) $v['recente']) {
            Resposta::erro('recente', 429);
        }
        if (!Email::ligado()) {
            Resposta::erro('email_desligado', 503);
        }
        self::limiteDeConvites((int) $v['organizacao_id']);
        $codigo = bin2hex(random_bytes(32));
        Banco::executar(
            'UPDATE convites SET codigo_hash = :h, enviado_em = NOW(), expira_em = NOW() + INTERVAL ' . self::CONVITE_DIAS . ' DAY WHERE id = :id',
            ['h' => hash('sha256', $codigo), 'id' => $id]
        );
        Resposta::okEDepois(['convite' => self::convitePorId($id)], static function () use ($id, $codigo, $escola, $eu): void {
            self::mandarConvite($id, $codigo, $escola['nome'], $eu);
        });
    }

    /** POST convites/<id>/cancelar: a coordenação desiste do cadastro pendente. */
    public static function cancelar(int $id): void
    {
        Sessao::exigirCsrf();
        $eu = Sessao::contaId() ?? Resposta::erro('login', 401);
        $org = Banco::valor('SELECT organizacao_id FROM convites WHERE id = :id AND aceito_em IS NULL AND fechado_em IS NULL', ['id' => $id])
            ?? Resposta::erro('nao_achado', 404);
        self::exigir($eu, (int) $org, self::COORDENA);
        Banco::executar('UPDATE convites SET fechado_em = NOW() WHERE id = :id', ['id' => $id]);
        Resposta::ok();
    }

    /**
     * GET convites/ver?codigo=: o que o link do e-mail mostra antes de aceitar
     * (sem login): a escola, a turma, o papel, o e-mail e se ele já tem conta.
     */
    public static function ver(): void
    {
        $v = self::convitePorCodigo((string) ($_GET['codigo'] ?? '')) ?? Resposta::erro('codigo_invalido', 410);
        Resposta::ok(['convite' => self::convitePublico($v) + [
            'escola' => (string) $v['escola_nome'],
            'tem_conta' => Banco::valor('SELECT 1 FROM contas WHERE email = :e', ['e' => (string) $v['email']]) !== null,
        ]]);
    }

    /** GET convites/meus: os convites abertos para o e-mail de quem entrou. */
    public static function meus(): void
    {
        $eu = Sessao::contaId() ?? Resposta::erro('login', 401);
        $email = (string) Banco::valor('SELECT email FROM contas WHERE id = :c', ['c' => $eu]);
        $linhas = Banco::linhas(
            'SELECT v.*, o.nome AS escola_nome, t.nome AS turma_nome, c.nome AS curso_nome FROM convites v
               JOIN organizacoes o ON o.id = v.organizacao_id
               LEFT JOIN organizacoes_arquivadas a ON a.organizacao_id = o.id
               LEFT JOIN turmas t ON t.id = v.turma_id LEFT JOIN cursos c ON c.id = t.curso_id
              WHERE v.email = :e AND v.aceito_em IS NULL AND v.fechado_em IS NULL AND v.expira_em > NOW() AND a.organizacao_id IS NULL
              ORDER BY v.criado_em DESC',
            ['e' => $email]
        );
        Resposta::ok(['convites' => array_map(static fn (array $v): array => self::convitePublico($v) + ['escola' => (string) $v['escola_nome']], $linhas)]);
    }

    /**
     * POST convites/aceitar {codigo}: a pessoa entra na escola com o papel e na
     * turma do convite. Só pelo código do link do e-mail (A2 da revisão das chaves):
     * o e-mail da conta ainda não é confirmado, e aceitar pelo id deixava quem criou
     * a conta com o e-mail de outra pessoa entrar como docente. Pelo {id} responde
     * `pelo_email` (403); volta na X2c-2, só para o e-mail confirmado.
     */
    public static function aceitar(): void
    {
        Sessao::exigirCsrf();
        $eu = Sessao::contaId() ?? Resposta::erro('login', 401);
        // A2: pela lista ({id}, o convite para o e-mail da conta) só com o e-mail confirmado (X2c-2); senão, pelo link.
        if (Entrada::texto('codigo', 128) === '' && !Cadastro::confirmado($eu)) {
            Resposta::erro('pelo_email', 403);
        }
        $v = self::conviteDaEntrada($eu);
        $pdo = Banco::pdo();
        $pdo->beginTransaction();
        try {
            $feito = Banco::executar(
                'UPDATE convites SET aceito_em = NOW(), aceito_por = :c WHERE id = :id AND aceito_em IS NULL AND fechado_em IS NULL',
                ['c' => $eu, 'id' => (int) $v['id']]
            )->rowCount();
            if ($feito !== 1) {
                $pdo->rollBack();
                Resposta::erro('codigo_invalido', 410);
            }
            Banco::executar('INSERT IGNORE INTO membros (organizacao_id, conta_id, papel) VALUES (:o, :c, :p)', ['o' => (int) $v['organizacao_id'], 'c' => $eu, 'p' => (string) $v['papel']]);
            if ($v['turma_id'] !== null) {
                Banco::executar('INSERT IGNORE INTO matriculas (turma_id, conta_id, papel) VALUES (:t, :c, :p)', ['t' => (int) $v['turma_id'], 'c' => $eu, 'p' => (string) $v['papel']]);
            }
            $pdo->commit();
        } catch (\Throwable $e) {
            if ($pdo->inTransaction()) {
                $pdo->rollBack();
            }
            throw $e;
        }
        Resposta::ok(['escola' => (int) $v['organizacao_id'], 'conta' => Conta::publica($eu)]);
    }

    /** POST convites/recusar {codigo} ou {id}: a pessoa não quer entrar (o convite fecha). */
    public static function recusarConvite(): void
    {
        Sessao::exigirCsrf();
        $eu = Sessao::contaId() ?? Resposta::erro('login', 401);
        $v = self::conviteDaEntrada($eu);
        Banco::executar('UPDATE convites SET fechado_em = NOW() WHERE id = :id AND aceito_em IS NULL', ['id' => (int) $v['id']]);
        Resposta::ok();
    }

    // ---------------------------------------------------------------- ajudantes

    /** A escola ativa (não arquivada) e a conta com um dos papéis nela; senão encerra. */
    private static function exigir(int $conta, int $org, array $papeis): array
    {
        $e = Banco::linha(
            'SELECT o.id, o.nome FROM organizacoes o LEFT JOIN organizacoes_arquivadas a ON a.organizacao_id = o.id
              WHERE o.id = :o AND a.organizacao_id IS NULL',
            ['o' => $org]
        );
        if ($e === null) {
            Resposta::erro('nao_achado', 404);
        }
        Conta::exigirPapel($conta, $org, $papeis);
        return ['id' => (int) $e['id'], 'nome' => (string) $e['nome']];
    }

    private static function orgDoCurso(int $curso): int
    {
        return (int) (Banco::valor('SELECT organizacao_id FROM cursos WHERE id = :c', ['c' => $curso]) ?? Resposta::erro('nao_achado', 404));
    }

    private static function orgDaTurma(int $turma): int
    {
        return (int) (Banco::valor('SELECT c.organizacao_id FROM turmas t JOIN cursos c ON c.id = t.curso_id WHERE t.id = :t', ['t' => $turma])
            ?? Resposta::erro('nao_achado', 404));
    }

    /** {conta, papel} da entrada: a conta tem que ser da escola com esse papel. */
    private static function contaEPapel(int $org): array
    {
        $conta = (int) (Entrada::json()['conta'] ?? 0);
        $papel = Entrada::texto('papel', 20);
        if (!in_array($papel, self::CONVIDAVEIS, true)) {
            Resposta::erro('dados');
        }
        if (Banco::valor('SELECT 1 FROM membros WHERE organizacao_id = :o AND conta_id = :c AND papel = :p', ['o' => $org, 'c' => $conta, 'p' => $papel]) === null) {
            Resposta::erro('sem_papel', 409);
        }
        return [$conta, $papel];
    }

    private static function limiteDeConvites(int $org): void
    {
        $n = (int) Banco::valor('SELECT COUNT(*) FROM convites WHERE organizacao_id = :o AND enviado_em > (NOW() - INTERVAL 1 HOUR)', ['o' => $org]);
        if ($n >= self::CONVITES_POR_HORA) {
            Resposta::erro('bloqueado', 429, ['minutos' => 60]);
        }
    }

    private static function slugLivre(string $nome): string
    {
        $base = trim((string) preg_replace('/[^a-z0-9]+/', '-', strtolower((string) iconv('UTF-8', 'ASCII//TRANSLIT//IGNORE', $nome))), '-');
        $base = substr($base !== '' ? $base : 'escola', 0, 70);
        $slug = $base;
        for ($i = 2; Banco::valor('SELECT 1 FROM organizacoes WHERE slug = :s', ['s' => $slug]) !== null; $i++) {
            $slug = $base . '-' . $i;
        }
        return $slug;
    }

    private static function convitePorId(int $id): array
    {
        $v = Banco::linha(
            'SELECT v.*, t.nome AS turma_nome, c.nome AS curso_nome FROM convites v
               LEFT JOIN turmas t ON t.id = v.turma_id LEFT JOIN cursos c ON c.id = t.curso_id WHERE v.id = :id',
            ['id' => $id]
        ) ?? [];
        return self::convitePublico($v);
    }

    /** Aberto, no prazo e de escola ativa; senão null. */
    private static function convitePorCodigo(string $codigo): ?array
    {
        if (preg_match('/^[0-9a-f]{64}$/', $codigo) !== 1) {
            return null;
        }
        return Banco::linha(
            'SELECT v.*, o.nome AS escola_nome, t.nome AS turma_nome, c.nome AS curso_nome FROM convites v
               JOIN organizacoes o ON o.id = v.organizacao_id
               LEFT JOIN organizacoes_arquivadas a ON a.organizacao_id = o.id
               LEFT JOIN turmas t ON t.id = v.turma_id LEFT JOIN cursos c ON c.id = t.curso_id
              WHERE v.codigo_hash = :h AND v.aceito_em IS NULL AND v.fechado_em IS NULL AND v.expira_em > NOW() AND a.organizacao_id IS NULL',
            ['h' => hash('sha256', $codigo)]
        );
    }

    /** O convite aberto deste código (o `conta/criar` com convite: o convite já prova o e-mail). */
    public static function conviteAberto(string $codigo): ?array
    {
        return self::convitePorCodigo($codigo);
    }

    /** O convite de {codigo} (qualquer conta) ou de {id} (só a do e-mail convidado). */
    private static function conviteDaEntrada(int $eu): array
    {
        $codigo = Entrada::texto('codigo', 128);
        if ($codigo !== '') {
            return self::convitePorCodigo($codigo) ?? Resposta::erro('codigo_invalido', 410);
        }
        $id = (int) (Entrada::json()['id'] ?? 0);
        $email = (string) Banco::valor('SELECT email FROM contas WHERE id = :c', ['c' => $eu]);
        return Banco::linha(
            'SELECT v.* FROM convites v LEFT JOIN organizacoes_arquivadas a ON a.organizacao_id = v.organizacao_id
              WHERE v.id = :id AND v.email = :e AND v.aceito_em IS NULL AND v.fechado_em IS NULL AND v.expira_em > NOW() AND a.organizacao_id IS NULL',
            ['id' => $id, 'e' => $email]
        ) ?? Resposta::erro('codigo_invalido', 410);
    }

    private static function convitePublico(array $v): array
    {
        return [
            'id' => (int) $v['id'],
            'nome' => (string) $v['nome'],
            'email' => (string) $v['email'],
            'papel' => (string) $v['papel'],
            'turma' => $v['turma_id'] === null ? null : (int) $v['turma_id'],
            'turma_nome' => $v['turma_nome'] === null ? null : (string) $v['turma_nome'],
            'curso_nome' => $v['curso_nome'] === null ? null : (string) $v['curso_nome'],
            'enviado_em' => (string) $v['enviado_em'],
            'expira_em' => (string) $v['expira_em'],
            'vencido' => strtotime((string) $v['expira_em']) < time(),
        ];
    }

    private static function mandarConvite(int $id, string $codigo, string $escola, int $quemConvidou): void
    {
        $v = Banco::linha(
            'SELECT v.nome, v.email, v.papel, v.idioma, t.nome AS turma, c.nome AS curso FROM convites v
               LEFT JOIN turmas t ON t.id = v.turma_id LEFT JOIN cursos c ON c.id = t.curso_id WHERE v.id = :id',
            ['id' => $id]
        );
        if ($v === null) {
            return;
        }
        $idioma = (string) ($v['idioma'] ?? 'pt-BR');
        $tema = Mensagem::tema('vernakula');
        $quem = (string) Banco::valor('SELECT nome FROM contas WHERE id = :c', ['c' => $quemConvidou]);
        $turma = $v['turma'] === null ? '' : ((string) $v['curso'] . ' · ' . (string) $v['turma']);
        Mensagem::mandar(
            (string) $v['email'],
            'vernakula',
            $idioma,
            'convite',
            [
                'nome' => (string) $v['nome'],
                'quem' => $quem,
                'escola' => $escola,
                'turma' => $turma,
                'papel' => Idiomas::texto($idioma, 'emails', 'convite.papel_' . (string) $v['papel']),
                'dias' => self::CONVITE_DIAS,
            ],
            ['convite.ola', $turma === '' ? 'convite.texto' : 'convite.texto_turma', 'convite.conta', 'convite.nao_conheco'],
            Email::site() . $tema['endereco'] . 'convite/' . $codigo
        );
    }
}
