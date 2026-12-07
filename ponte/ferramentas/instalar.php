<?php
// SPDX-License-Identifier: AGPL-3.0-or-later
declare(strict_types=1);

/**
 * Cria (ou completa) as tabelas da ponte no banco dos segredos.
 * Uso (terminal):
 *   php ponte/ferramentas/instalar.php              → aplica o esquema (só acrescenta)
 *   php ponte/ferramentas/instalar.php --exemplo    → + contas de exemplo (SÓ em banco *_dev ou *_teste)
 *   php ponte/ferramentas/instalar.php --recriar    → apaga e recria as tabelas (SÓ em banco *_teste)
 * Nunca roda pelo navegador.
 */

namespace Ekfrase\Ponte;

if (PHP_SAPI !== 'cli') {
    http_response_code(404);
    exit;
}

require_once __DIR__ . '/../src/Nucleo.php';
require_once __DIR__ . '/../src/Conta.php';
require_once __DIR__ . '/../src/Migracoes.php';

$args = array_slice($argv, 1);
$nomeBanco = (string) Segredos::todos()['banco']['nome'];
$ehTeste = (bool) preg_match('/_teste$/', $nomeBanco);
$ehLocal = $ehTeste || (bool) preg_match('/_dev$/', $nomeBanco);

$b = Segredos::todos()['banco'];
$servidor = new \PDO(
    sprintf('mysql:host=%s;port=%d;charset=utf8mb4', $b['host'] ?? '127.0.0.1', (int) ($b['porta'] ?? 3306)),
    (string) $b['usuario'],
    (string) ($b['senha'] ?? ''),
    [\PDO::ATTR_ERRMODE => \PDO::ERRMODE_EXCEPTION]
);
if ($ehLocal) {
    // No computador, o banco é criado se faltar. Em produção ele já existe (criado no hPanel).
    $servidor->exec('CREATE DATABASE IF NOT EXISTS `' . str_replace('`', '', $nomeBanco) . '` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci');
}

if (in_array('--recriar', $args, true)) {
    if (!$ehTeste) {
        fwrite(STDERR, "--recriar só vale em banco terminado em _teste (este é \"$nomeBanco\").\n");
        exit(1);
    }
    Banco::pdo()->exec('SET FOREIGN_KEY_CHECKS = 0');
    // Todas as tabelas do esquema, lidas dele mesmo (tabela nova não é esquecida aqui).
    preg_match_all('/CREATE TABLE IF NOT EXISTS (\w+)/', (string) file_get_contents(__DIR__ . '/../sql/esquema.sql'), $m);
    foreach (array_reverse($m[1]) as $t) {
        Banco::pdo()->exec("DROP TABLE IF EXISTS `$t`");
    }
    Banco::pdo()->exec('DROP TABLE IF EXISTS ekfrase_migracoes');
    Banco::pdo()->exec('SET FOREIGN_KEY_CHECKS = 1');
}

// O mesmo caminho que o site usa sozinho a cada publicação (src/Migracoes.php). Aqui o esquema
// passa sempre de novo (só cria o que falta), mesmo sem ter mudado.
try {
    Banco::executar("DELETE FROM ekfrase_migracoes WHERE nome IN ('_tudo', 'esquema.sql')");
} catch (\PDOException) {
    // tabela das migrações ainda não existe
}
$aplicadas = Migracoes::aplicar(30);
echo 'Esquema aplicado em "' . $nomeBanco . '"' . ($aplicadas === [] ? ' (já estava em dia).' : ': ' . implode(', ', $aplicadas) . '.') . "\n";

if (in_array('--exemplo', $args, true)) {
    if (!$ehLocal) {
        fwrite(STDERR, "--exemplo só vale em banco terminado em _dev ou _teste.\n");
        exit(1);
    }
    // Duas organizações: a segunda serve para provar que uma escola não vê o que é da outra.
    Banco::executar("INSERT IGNORE INTO organizacoes (nome, slug) VALUES ('Centro de Línguas (exemplo)', 'exemplo'), ('Outra escola (exemplo)', 'outra')");
    $orgs = ['exemplo' => (int) Banco::valor("SELECT id FROM organizacoes WHERE slug = 'exemplo'"), 'outra' => (int) Banco::valor("SELECT id FROM organizacoes WHERE slug = 'outra'")];
    $pessoas = [
        ['Professora Exemplo', 'professora@exemplo.local', ['admin', 'docente'], 'exemplo'],
        ['Aluno Exemplo', 'aluno@exemplo.local', ['discente'], 'exemplo'],
        ['Pessoa de Outra Escola', 'outra@exemplo.local', ['docente'], 'outra'],
        ['Conta de Teste do Perfil', 'perfil@exemplo.local', ['discente'], 'exemplo'],
        ['Conta de Teste da Senha', 'senha@exemplo.local', ['discente'], 'exemplo'],
        ['Coordenação Exemplo', 'coordenacao@exemplo.local', ['admin', 'coord_geral'], 'exemplo'],
    ];
    foreach ($pessoas as [$nome, $email, $papeis, $slug]) {
        $org = $orgs[$slug];
        Banco::executar(
            'INSERT IGNORE INTO contas (nome, email, senha_hash) VALUES (:n, :e, :h)',
            ['n' => $nome, 'e' => $email, 'h' => password_hash('vernakula', PASSWORD_DEFAULT)]
        );
        $id = (int) Banco::valor('SELECT id FROM contas WHERE email = :e', ['e' => $email]);
        foreach ($papeis as $p) {
            Banco::executar('INSERT IGNORE INTO membros (organizacao_id, conta_id, papel) VALUES (:o, :c, :p)', ['o' => $org, 'c' => $id, 'p' => $p]);
        }
    }
    // A professora de exemplo é da equipe do Ekfrase (lê os feedbacks).
    Banco::executar("INSERT IGNORE INTO equipe_ekfrase (conta_id) SELECT id FROM contas WHERE email = 'professora@exemplo.local'");
    // Um curso com uma turma (DEC-P059): a professora dá aula e o aluno estuda nela. Só na primeira vez.
    if (Banco::valor('SELECT 1 FROM cursos WHERE organizacao_id = :o', ['o' => $orgs['exemplo']]) === null) {
        Banco::executar("INSERT INTO cursos (organizacao_id, nome) VALUES (:o, 'Inglês')", ['o' => $orgs['exemplo']]);
        $curso = (int) Banco::pdo()->lastInsertId();
        Banco::executar("INSERT INTO turmas (curso_id, nome) VALUES (:c, 'Inglês 1 (2026/2)')", ['c' => $curso]);
        $turma = (int) Banco::pdo()->lastInsertId();
        foreach (['professora@exemplo.local' => 'docente', 'aluno@exemplo.local' => 'discente'] as $email => $papel) {
            Banco::executar(
                'INSERT IGNORE INTO matriculas (turma_id, conta_id, papel) SELECT :t, id, :p FROM contas WHERE email = :e',
                ['t' => $turma, 'p' => $papel, 'e' => $email]
            );
        }
    }
    echo "Contas de exemplo: professora@exemplo.local, coordenacao@exemplo.local, aluno@exemplo.local e outra@exemplo.local (senha: vernakula).\n";
}
