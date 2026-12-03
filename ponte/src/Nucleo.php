<?php
// SPDX-License-Identifier: AGPL-3.0-or-later
declare(strict_types=1);

namespace Ekfrase\Ponte;

use PDO;
use PDOStatement;
use RuntimeException;

/**
 * O mínimo que toda rota usa: segredos, banco, entrada e resposta.
 * A ponte é pequena de propósito (DEC-P003): é a única parte em PHP, existe
 * porque a hospedagem Premium não roda Node, e implementa o mesmo protocolo
 * que o futuro Servidor Ekfrase em TypeScript.
 */
final class Segredos
{
    private static ?array $cache = null;

    /**
     * Procura `ekfrase_segredos.php` subindo pastas a partir da ponte (na
     * Hostinger ele fica FORA da pasta pública), ou usa o caminho de
     * EKFRASE_SEGREDOS (é assim que os testes e o computador do Alcy rodam).
     */
    public static function todos(): array
    {
        if (self::$cache !== null) {
            return self::$cache;
        }
        $arquivo = getenv('EKFRASE_SEGREDOS') ?: null;
        if ($arquivo === null) {
            $dir = __DIR__;
            for ($i = 0; $i < 8 && $arquivo === null; $i++) {
                $dir = dirname($dir);
                if (is_file($dir . '/ekfrase_segredos.php')) {
                    $arquivo = $dir . '/ekfrase_segredos.php';
                }
            }
        }
        if ($arquivo === null || !is_file($arquivo)) {
            throw new RuntimeException('Arquivo de segredos não encontrado (ekfrase_segredos.php ou EKFRASE_SEGREDOS).');
        }
        $s = require $arquivo;
        if (!is_array($s) || !isset($s['banco']) || !is_array($s['banco'])) {
            throw new RuntimeException('Arquivo de segredos sem a seção "banco".');
        }
        return self::$cache = $s;
    }

    public static function ambiente(): string
    {
        return (string) (self::todos()['ambiente'] ?? 'producao');
    }
}

final class Banco
{
    private static ?PDO $pdo = null;

    public static function pdo(): PDO
    {
        if (self::$pdo === null) {
            $b = Segredos::todos()['banco'];
            $dsn = sprintf('mysql:host=%s;port=%d;dbname=%s;charset=utf8mb4', $b['host'] ?? '127.0.0.1', (int) ($b['porta'] ?? 3306), $b['nome']);
            self::$pdo = new PDO($dsn, (string) $b['usuario'], (string) ($b['senha'] ?? ''), [
                PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
                PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
                PDO::ATTR_EMULATE_PREPARES => false,
            ]);
            self::$pdo->exec("SET time_zone = '-03:00'");
        }
        return self::$pdo;
    }

    /** Sempre parâmetros nomeados, e cada :nome uma vez só (PDO sem emulação). */
    public static function executar(string $sql, array $p = []): PDOStatement
    {
        $st = self::pdo()->prepare($sql);
        $st->execute($p);
        return $st;
    }

    public static function linha(string $sql, array $p = []): ?array
    {
        $r = self::executar($sql, $p)->fetch();
        return $r === false ? null : $r;
    }

    public static function linhas(string $sql, array $p = []): array
    {
        return self::executar($sql, $p)->fetchAll();
    }

    public static function valor(string $sql, array $p = []): mixed
    {
        $r = self::executar($sql, $p)->fetchColumn();
        return $r === false ? null : $r;
    }
}

final class Resposta
{
    public static function ok(array $dados = []): never
    {
        self::json(200, ['ok' => true] + $dados);
    }

    /**
     * Responde e SÓ DEPOIS faz o trabalho lento (mandar e-mail). Assim o tempo da
     * resposta não denuncia se o e-mail existe. Sem o recurso no servidor
     * (php -S), faz antes de responder.
     */
    public static function okEDepois(array $dados, callable $depois): never
    {
        $corpo = json_encode(['ok' => true] + $dados, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
        $termina = function_exists('fastcgi_finish_request') ? 'fastcgi_finish_request' : (function_exists('litespeed_finish_request') ? 'litespeed_finish_request' : null);
        if ($termina === null) {
            $depois();
        }
        http_response_code(200);
        header('Content-Type: application/json; charset=utf-8');
        header('Cache-Control: no-store');
        echo $corpo;
        if ($termina !== null) {
            if (session_status() === PHP_SESSION_ACTIVE) {
                session_write_close();
            }
            $termina();
            $depois();
        }
        exit;
    }

    /**
     * O erro é um CÓDIGO curto ('dados', 'bloqueado', 'csrf'…); o texto para a
     * pessoa sai dos arquivos de idioma do app, nunca daqui.
     */
    public static function erro(string $codigo, int $status = 400, array $extra = []): never
    {
        self::json($status, ['ok' => false, 'erro' => $codigo] + $extra);
    }

    private static function json(int $status, array $corpo): never
    {
        http_response_code($status);
        header('Content-Type: application/json; charset=utf-8');
        header('Cache-Control: no-store');
        echo json_encode($corpo, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
        exit;
    }
}

final class Entrada
{
    private static ?array $corpo = null;

    /** Corpo JSON do pedido (POST). Corpo inválido vira vazio, nunca erro fatal. */
    public static function json(): array
    {
        if (self::$corpo === null) {
            $bruto = file_get_contents('php://input') ?: '';
            $d = json_decode($bruto, true);
            self::$corpo = is_array($d) ? $d : [];
        }
        return self::$corpo;
    }

    public static function texto(string $campo, int $max = 500): string
    {
        $v = self::json()[$campo] ?? '';
        if (!is_string($v)) {
            return '';
        }
        return mb_substr(trim($v), 0, $max);
    }

    /** Senha não é aparada: espaço pode fazer parte dela. */
    public static function senha(string $campo): string
    {
        $v = self::json()[$campo] ?? '';
        return is_string($v) ? substr($v, 0, 1024) : '';
    }
}
