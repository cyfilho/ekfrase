<?php
// SPDX-License-Identifier: AGPL-3.0-or-later
declare(strict_types=1);

namespace Ekfrase\Ponte;

/**
 * O inventário de cada pessoa no Ekfrase (DEC-P049/P050): seções que crescem com
 * o tempo; a primeira é a dos LIVROS da Biblioteca. Pôr um livro no inventário é
 * o que permite anotar e guardar onde parou (os `dados` do item, em JSON, que só
 * a dona lê). A tabela é também o registro de quais livros estão nos
 * inventários: `inventario/contagem` diz quantas pessoas têm cada item (sem dizer
 * quem).
 */
final class Inventario
{
    /** Seções que existem. Seção nova = uma linha (e o app que a usa). */
    private const SECOES = ['livros'];

    /** Tamanho máximo dos dados de um item (anotações de um livro inteiro cabem folgadas). */
    private const DADOS_BYTES = 512 * 1024;

    /** Itens por seção (proteção contra abuso). */
    private const MAX_ITENS = 2000;

    private static function secao(mixed $v): string
    {
        return is_string($v) && in_array($v, self::SECOES, true) ? $v : Resposta::erro('secao');
    }

    private static function item(mixed $v): string
    {
        return is_string($v) && preg_match('/^[a-z0-9][a-z0-9-]{0,79}$/', $v) === 1 ? $v : Resposta::erro('item');
    }

    /** GET inventario: tudo o que a pessoa tem (sem os dados de cada item). */
    public static function listar(): void
    {
        $conta = Sessao::contaId() ?? Resposta::erro('login', 401);
        $linhas = Banco::linhas(
            'SELECT secao, item, adicionado_em, atualizado_em FROM inventario WHERE conta_id = :c ORDER BY secao, adicionado_em DESC, item',
            ['c' => $conta]
        );
        Resposta::ok(['itens' => array_map(static fn (array $l): array => [
            'secao' => (string) $l['secao'],
            'item' => (string) $l['item'],
            'adicionado_em' => (string) $l['adicionado_em'],
            'atualizado_em' => (string) $l['atualizado_em'],
        ], $linhas)]);
    }

    /** POST inventario {secao, item}: põe no inventário (pôr de novo não muda nada). */
    public static function por(): void
    {
        Sessao::exigirCsrf();
        $conta = Sessao::contaId() ?? Resposta::erro('login', 401);
        $corpo = Entrada::json();
        $secao = self::secao($corpo['secao'] ?? null);
        $item = self::item($corpo['item'] ?? null);
        $total = (int) Banco::valor('SELECT COUNT(*) FROM inventario WHERE conta_id = :c AND secao = :s', ['c' => $conta, 's' => $secao]);
        if ($total >= self::MAX_ITENS) {
            Resposta::erro('cheio', 409);
        }
        Banco::executar(
            'INSERT IGNORE INTO inventario (conta_id, secao, item) VALUES (:c, :s, :i)',
            ['c' => $conta, 's' => $secao, 'i' => $item]
        );
        Resposta::ok();
    }

    /** POST inventario/tirar {secao, item}: tira do inventário (com os dados: anotações e onde parou). */
    public static function tirar(): void
    {
        Sessao::exigirCsrf();
        $conta = Sessao::contaId() ?? Resposta::erro('login', 401);
        $corpo = Entrada::json();
        Banco::executar(
            'DELETE FROM inventario WHERE conta_id = :c AND secao = :s AND item = :i',
            ['c' => $conta, 's' => self::secao($corpo['secao'] ?? null), 'i' => self::item($corpo['item'] ?? null)]
        );
        Resposta::ok();
    }

    /** GET inventario/item?secao=&item=: os dados de um item (onde parou, anotações). Fora do inventário: 404 `fora`. */
    public static function ver(): void
    {
        $conta = Sessao::contaId() ?? Resposta::erro('login', 401);
        $secao = self::secao($_GET['secao'] ?? null);
        $item = self::item($_GET['item'] ?? null);
        $l = Banco::linha(
            'SELECT dados, adicionado_em, atualizado_em FROM inventario WHERE conta_id = :c AND secao = :s AND item = :i',
            ['c' => $conta, 's' => $secao, 'i' => $item]
        ) ?? Resposta::erro('fora', 404);
        $dados = $l['dados'] === null ? null : json_decode((string) $l['dados'], true);
        Resposta::ok(['item' => [
            'secao' => $secao,
            'item' => $item,
            'dados' => is_array($dados) ? $dados : null,
            'adicionado_em' => (string) $l['adicionado_em'],
            'atualizado_em' => (string) $l['atualizado_em'],
        ]]);
    }

    /** POST inventario/item {secao, item, dados}: grava os dados (só de item que está no inventário). */
    public static function gravar(): void
    {
        Sessao::exigirCsrf();
        $conta = Sessao::contaId() ?? Resposta::erro('login', 401);
        $corpo = Entrada::json();
        $secao = self::secao($corpo['secao'] ?? null);
        $item = self::item($corpo['item'] ?? null);
        if (!is_array($corpo['dados'] ?? null)) {
            Resposta::erro('dados');
        }
        $json = json_encode($corpo['dados'], JSON_UNESCAPED_UNICODE);
        if ($json === false || strlen($json) > self::DADOS_BYTES) {
            Resposta::erro('grande', 413);
        }
        $n = Banco::executar(
            'UPDATE inventario SET dados = :d, atualizado_em = NOW() WHERE conta_id = :c AND secao = :s AND item = :i',
            ['d' => $json, 'c' => $conta, 's' => $secao, 'i' => $item]
        )->rowCount();
        if ($n === 0 && Banco::valor('SELECT 1 FROM inventario WHERE conta_id = :c AND secao = :s AND item = :i', ['c' => $conta, 's' => $secao, 'i' => $item]) === null) {
            Resposta::erro('fora', 404);
        }
        Resposta::ok();
    }

    /** GET inventario/contagem?secao=livros: em quantos inventários está cada item (público, sem nomes). */
    public static function contagem(): void
    {
        $secao = self::secao($_GET['secao'] ?? null);
        $linhas = Banco::linhas('SELECT item, COUNT(*) AS n FROM inventario WHERE secao = :s GROUP BY item', ['s' => $secao]);
        $contagem = [];
        foreach ($linhas as $l) {
            $contagem[(string) $l['item']] = (int) $l['n'];
        }
        Resposta::ok(['contagem' => $contagem]);
    }
}
