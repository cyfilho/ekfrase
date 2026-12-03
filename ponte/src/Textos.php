<?php
// SPDX-License-Identifier: AGPL-3.0-or-later
declare(strict_types=1);

namespace Ekfrase\Ponte;

/**
 * Textos da escola: a administração de uma organização troca, no próprio site,
 * o texto de uma tela só para a sua escola ("Aula" → "Encontro", a mensagem de
 * boas-vindas…). Vale na hora, sem publicar versão nova.
 *
 * Os textos-padrão continuam nos arquivos de idioma do app (locales/), que são
 * a referência de todas as escolas e das traduções. Aqui fica só a DIFERENÇA:
 * apagar a troca volta ao padrão.
 */
final class Textos
{
    /** Quem pode trocar os textos da escola. */
    private const PAPEIS = ['admin', 'coord_geral', 'coordenacao'];
    private const IDIOMA = '/^[A-Za-z]{2,3}(?:-[A-Za-z0-9]{2,8})*$/';
    private const CHAVE = '/^[a-z0-9-]+\.[a-z0-9_.-]{1,140}$/';

    /** GET textos?organizacao=<id>: as trocas da escola, para quem é dela. */
    public static function listar(): void
    {
        $conta = Sessao::contaId() ?? Resposta::erro('login', 401);
        $org = (int) ($_GET['organizacao'] ?? 0);
        $membro = Banco::valor(
            'SELECT 1 FROM membros WHERE conta_id = :c AND organizacao_id = :o LIMIT 1',
            ['c' => $conta, 'o' => $org]
        );
        if ($membro === null) {
            Resposta::erro('proibido', 403);
        }
        $textos = [];
        foreach (Banco::linhas(
            'SELECT idioma, chave, texto FROM textos_escola WHERE organizacao_id = :o ORDER BY idioma, chave',
            ['o' => $org]
        ) as $l) {
            $textos[(string) $l['idioma']][(string) $l['chave']] = (string) $l['texto'];
        }
        Resposta::ok(['textos' => (object) $textos]);
    }

    /** POST textos: { organizacao, idioma, chave, texto } — texto vazio volta ao padrão. */
    public static function salvar(): void
    {
        Sessao::exigirCsrf();
        $conta = Sessao::contaId() ?? Resposta::erro('login', 401);
        $d = Entrada::json();
        $org = (int) ($d['organizacao'] ?? 0);
        Conta::exigirPapel($conta, $org, self::PAPEIS);

        $idioma = is_string($d['idioma'] ?? null) ? $d['idioma'] : '';
        $chave = is_string($d['chave'] ?? null) ? $d['chave'] : '';
        $texto = is_string($d['texto'] ?? null) ? trim($d['texto']) : null;
        if (!preg_match(self::IDIOMA, $idioma) || !preg_match(self::CHAVE, $chave) || $texto === null) {
            Resposta::erro('dados');
        }
        if (mb_strlen($texto) > 2000) {
            Resposta::erro('grande');
        }

        if ($texto === '') {
            Banco::executar(
                'DELETE FROM textos_escola WHERE organizacao_id = :o AND idioma = :i AND chave = :k',
                ['o' => $org, 'i' => $idioma, 'k' => $chave]
            );
        } else {
            Banco::executar(
                'INSERT INTO textos_escola (organizacao_id, idioma, chave, texto, alterado_por)
                 VALUES (:o, :i, :k, :t, :c)
                 ON DUPLICATE KEY UPDATE texto = VALUES(texto), alterado_por = VALUES(alterado_por), alterado_em = NOW()',
                ['o' => $org, 'i' => $idioma, 'k' => $chave, 't' => $texto, 'c' => $conta]
            );
        }
        Resposta::ok();
    }
}
