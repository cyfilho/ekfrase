<?php
// SPDX-License-Identifier: AGPL-3.0-or-later

declare(strict_types=1);

namespace Ekfrase\Ponte;

/**
 * O painel da equipe, parte 1: as contas (P1, 03/12/2026; `COMECAR.md` §P). O Alcy acompanha o crescimento do portal SEM
 * ver dado sensível de ninguém: nada de data ou hora de entrada, IP, aparelho ou sessão. Por isso:
 * - o resumo dá o total e as contas novas por mês (só a soma do mês, nunca a data de cada pessoa);
 * - a lista vai em ordem de nome (a ordem do id diria quem chegou antes) e sem o id;
 * - os apps de cada pessoa vêm em ordem, o último aberto primeiro, pela tabela `conta_apps`, que guarda um NÚMERO de
 *   ordem por conta (um contador), nunca uma data;
 * - o armazenamento é a soma do que a conta ocupa no servidor.
 */
final class Painel
{
    /** Os apps que contam (os de `scripts/montar-publicacao.ts`). App novo = uma linha aqui. */
    public const APPS = ['vernakula', 'maker', 'biblioteca', 'writer', 'notas'];

    public const POR_PAGINA = 50;

    /** POST conta/app {app}: a pessoa abriu um app (o app manda uma vez por aba). Sobe o app ao topo da lista dela. */
    public static function appAberto(): void
    {
        Sessao::exigirCsrf();
        $conta = Sessao::contaId() ?? Resposta::erro('login', 401);
        $app = Entrada::json()['app'] ?? null;
        if (!is_string($app) || !in_array($app, self::APPS, true)) {
            Resposta::erro('dados');
        }
        $topo = Banco::valor('SELECT app FROM conta_apps WHERE conta_id = :c ORDER BY ordem DESC LIMIT 1', ['c' => $conta]);
        if ($topo !== $app) {
            Banco::executar(
                'INSERT INTO conta_apps (conta_id, app, ordem)
                 SELECT :c, :a, COALESCE(MAX(ordem), 0) + 1 FROM conta_apps WHERE conta_id = :c2
                 ON DUPLICATE KEY UPDATE ordem = VALUES(ordem)',
                ['c' => $conta, 'a' => $app, 'c2' => $conta]
            );
        }
        Resposta::ok();
    }

    /** GET equipe/contas/resumo: o total de contas e as contas novas por mês (os últimos 24 meses com alguma). */
    public static function resumo(): void
    {
        Conta::exigirEquipe();
        $total = (int) Banco::valor('SELECT COUNT(*) FROM contas WHERE exclusao_pedida_em IS NULL');
        $meses = Banco::linhas(
            "SELECT DATE_FORMAT(criada_em, '%Y-%m') AS mes, COUNT(*) AS n FROM contas
              WHERE exclusao_pedida_em IS NULL GROUP BY mes ORDER BY mes DESC LIMIT 24"
        );
        Resposta::ok([
            'total' => $total,
            'meses' => array_map(static fn (array $l): array => ['mes' => (string) $l['mes'], 'contas' => (int) $l['n']], $meses),
        ]);
    }

    /**
     * GET equipe/contas?busca=&pagina=: a lista (50 por página, em ordem de nome), com a busca por nome ou e-mail.
     * Cada conta: nome, e-mail, os apps (o último aberto primeiro) e o armazenamento (o total e as partes, em bytes).
     */
    public static function listar(): void
    {
        Conta::exigirEquipe();
        $busca = trim((string) ($_GET['busca'] ?? ''));
        if (mb_strlen($busca) > 190) {
            Resposta::erro('dados');
        }
        $pagina = max(1, (int) ($_GET['pagina'] ?? 1));
        $onde = 'c.exclusao_pedida_em IS NULL';
        $p = [];
        if ($busca !== '') {
            $onde .= ' AND (c.nome LIKE :b1 OR c.email LIKE :b2)';
            $p['b1'] = $p['b2'] = '%' . addcslashes($busca, '%_\\') . '%';
        }
        $total = (int) Banco::valor("SELECT COUNT(*) FROM contas c WHERE $onde", $p);
        $paginas = max(1, (int) ceil($total / self::POR_PAGINA));
        $pagina = min($pagina, $paginas);
        $linhas = Banco::linhas(
            "SELECT c.id, c.nome, c.email,
                    (SELECT COALESCE(SUM(d.tamanho), 0) FROM documentos d WHERE d.conta_id = c.id) AS documentos,
                    (SELECT COALESCE(SUM(w.bytes), 0) FROM wri_contas w WHERE w.conta_id = c.id) AS escrita,
                    (SELECT COALESCE(SUM(e.bytes), 0) FROM doc_espacos e WHERE e.dono_conta = c.id)
                      + (SELECT COALESCE(SUM(b.tamanho), 0) FROM doc_base_pedacos b WHERE b.conta_id = c.id) AS nucleo,
                    (SELECT COALESCE(SUM(COALESCE(LENGTH(f.avatar), 0) + COALESCE(LENGTH(f.foto), 0)), 0) FROM perfis f WHERE f.conta_id = c.id)
                      + (SELECT COALESCE(SUM(LENGTH(i.dados)), 0) FROM inventario i WHERE i.conta_id = c.id) AS perfil
               FROM contas c WHERE $onde
              ORDER BY c.nome, c.email LIMIT " . self::POR_PAGINA . ' OFFSET ' . (($pagina - 1) * self::POR_PAGINA),
            $p
        );
        $apps = [];
        if ($linhas) {
            $ids = implode(',', array_map(static fn (array $l): int => (int) $l['id'], $linhas));
            // Semgrep: falso positivo, os ids vêm do banco e passam por (int) antes do implode
            // nosemgrep: php.lang.security.injection.tainted-sql-string.tainted-sql-string
            foreach (Banco::linhas("SELECT conta_id, app FROM conta_apps WHERE conta_id IN ($ids) ORDER BY conta_id, ordem DESC") as $a) {
                $apps[(int) $a['conta_id']][] = (string) $a['app'];
            }
        }
        Resposta::ok([
            'total' => $total,
            'pagina' => $pagina,
            'paginas' => $paginas,
            'contas' => array_map(static function (array $l) use ($apps): array {
                $partes = [
                    'documentos' => (int) $l['documentos'],
                    'escrita' => (int) $l['escrita'],
                    'nucleo' => (int) $l['nucleo'],
                    'perfil' => (int) $l['perfil'],
                ];
                return [
                    'nome' => (string) $l['nome'],
                    'email' => (string) $l['email'],
                    'apps' => $apps[(int) $l['id']] ?? [],
                    'armazenamento' => array_sum($partes),
                    'partes' => $partes,
                ];
            }, $linhas),
        ]);
    }
}
