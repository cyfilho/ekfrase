<?php
// SPDX-License-Identifier: AGPL-3.0-or-later
declare(strict_types=1);

namespace Ekfrase\Ponte;

use RuntimeException;

/**
 * Os arquivos de cada pessoa na nuvem, por app: no "online" de um app, o que a
 * pessoa salva fica aqui (os mundos do Maker, em .ekfr: docs/formato-ekfr.md). Só a dona vê, lista,
 * baixa, troca e apaga; de outra conta, o documento "não existe" (404).
 *
 * O disco guarda pelo hash do conteúdo (Arquivos::paraDisco, subpasta
 * documentos/), fora da pasta pública. Salvar de novo o mesmo documento troca o
 * conteúdo e a data, e o arquivo velho sai do disco se ninguém mais o usa.
 */
final class Documentos
{
    /** app => [extensão, tipos aceitos pelo conteúdo]. App novo com nuvem = uma linha. */
    private const APPS = [
        'maker' => ['ekfr', ['application/zip', 'application/x-zip-compressed', 'application/octet-stream']],
    ];

    /** Espaço de cada pessoa por app (MB); os segredos podem mudar (`cota_mb`). */
    private const COTA_MB = 200;

    private static function app(string $app): array
    {
        return self::APPS[$app] ?? Resposta::erro('app');
    }

    private static function publico(array $l): array
    {
        return [
            'id' => (int) $l['id'],
            'nome' => (string) $l['nome'],
            'tamanho' => (int) $l['tamanho'],
            'atualizado_em' => (string) $l['atualizado_em'],
        ];
    }

    /** GET documentos?app=maker: os documentos da pessoa naquele app, os mais novos primeiro. */
    public static function listar(): void
    {
        $conta = Sessao::contaId() ?? Resposta::erro('login', 401);
        $app = (string) ($_GET['app'] ?? '');
        self::app($app);
        $linhas = Banco::linhas(
            'SELECT * FROM documentos WHERE conta_id = :c AND app = :a ORDER BY atualizado_em DESC, id DESC',
            ['c' => $conta, 'a' => $app]
        );
        $usado = array_sum(array_map(static fn (array $l): int => (int) $l['tamanho'], $linhas));
        Resposta::ok([
            'documentos' => array_map([self::class, 'publico'], $linhas),
            'usado' => $usado,
            'cota' => self::cota(),
        ]);
    }

    private static function cota(): int
    {
        return (int) (Segredos::todos()['cota_mb'] ?? self::COTA_MB) * 1024 * 1024;
    }

    /**
     * POST documentos (multipart: `arquivo`, `app`, `nome`, `id` opcional): guarda um
     * documento novo ou, com `id`, troca o conteúdo de um que já é da pessoa.
     */
    public static function salvar(): void
    {
        Sessao::exigirCsrf();
        $conta = Sessao::contaId() ?? Resposta::erro('login', 401);
        $app = (string) ($_POST['app'] ?? '');
        [$ext, $aceitos] = self::app($app);
        $nome = mb_substr(trim((string) ($_POST['nome'] ?? '')), 0, 255);
        if ($nome === '') {
            Resposta::erro('vazio');
        }
        $id = (int) ($_POST['id'] ?? 0);
        $antigo = null;
        if ($id > 0) {
            $antigo = Banco::linha('SELECT * FROM documentos WHERE id = :i AND conta_id = :c AND app = :a', ['i' => $id, 'c' => $conta, 'a' => $app]);
            if ($antigo === null) {
                Resposta::erro('documento', 404);
            }
        }

        $up = $_FILES['arquivo'] ?? null;
        if (!is_array($up) || is_array($up['name'] ?? null)) {
            Resposta::erro('vazio');
        }
        $erro = (int) ($up['error'] ?? UPLOAD_ERR_NO_FILE);
        $tamanho = (int) ($up['size'] ?? 0);
        if ($erro === UPLOAD_ERR_INI_SIZE || $erro === UPLOAD_ERR_FORM_SIZE || $tamanho > Arquivos::limite()) {
            Resposta::erro('grande', 413, ['limite_mb' => intdiv(Arquivos::limite(), 1024 * 1024)]);
        }
        if ($erro !== UPLOAD_ERR_OK || !is_uploaded_file((string) $up['tmp_name'])) {
            Resposta::erro($erro === UPLOAD_ERR_NO_FILE ? 'vazio' : 'envio');
        }
        $tmp = (string) $up['tmp_name'];
        if (!in_array(Arquivos::mimeReal($tmp), $aceitos, true)) {
            Resposta::erro('tipo');
        }
        $usado = (int) Banco::valor(
            'SELECT COALESCE(SUM(tamanho), 0) FROM documentos WHERE conta_id = :c AND app = :a AND id <> :i',
            ['c' => $conta, 'a' => $app, 'i' => $id]
        );
        if ($usado + $tamanho > self::cota()) {
            Resposta::erro('cota', 413, ['cota_mb' => intdiv(self::cota(), 1024 * 1024)]);
        }

        try {
            [, $caminho, $bytes] = Arquivos::paraDisco($tmp, $ext, 'documentos');
        } catch (RuntimeException $e) {
            Resposta::erro($e->getMessage());
        }
        if ($antigo !== null) {
            Banco::executar(
                'UPDATE documentos SET nome = :n, caminho = :p, tamanho = :t, atualizado_em = NOW() WHERE id = :i',
                ['n' => $nome, 'p' => $caminho, 't' => $bytes, 'i' => $id]
            );
            if ((string) $antigo['caminho'] !== $caminho) {
                Arquivos::apagarSeSobrou((string) $antigo['caminho'], 'documentos');
            }
        } else {
            Banco::executar(
                'INSERT INTO documentos (conta_id, app, nome, caminho, tamanho) VALUES (:c, :a, :n, :p, :t)',
                ['c' => $conta, 'a' => $app, 'n' => $nome, 'p' => $caminho, 't' => $bytes]
            );
            $id = (int) Banco::pdo()->lastInsertId();
        }
        Resposta::ok(['documento' => self::publico((array) Banco::linha('SELECT * FROM documentos WHERE id = :i', ['i' => $id]))]);
    }

    private static function daPessoa(int $id): array
    {
        $conta = Sessao::contaId() ?? Resposta::erro('login', 401);
        return Banco::linha('SELECT * FROM documentos WHERE id = :i AND conta_id = :c', ['i' => $id, 'c' => $conta])
            ?? Resposta::erro('documento', 404);
    }

    /** GET documentos/<id>: o arquivo, para a dona. */
    public static function baixar(int $id): void
    {
        $d = self::daPessoa($id);
        [$ext] = self::app((string) $d['app']);
        Arquivos::entregar((string) $d['caminho'], 'application/octet-stream', $d['nome'] . '.' . $ext, false);
    }

    /** POST documentos/<id>/apagar. */
    public static function apagar(int $id): void
    {
        Sessao::exigirCsrf();
        $d = self::daPessoa($id);
        Banco::executar('DELETE FROM documentos WHERE id = :i', ['i' => $id]);
        Arquivos::apagarSeSobrou((string) $d['caminho'], 'documentos');
        Resposta::ok();
    }
}
