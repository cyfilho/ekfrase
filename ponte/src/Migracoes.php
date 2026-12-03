<?php
// SPDX-License-Identifier: AGPL-3.0-or-later
declare(strict_types=1);

namespace Ekfrase\Ponte;

/**
 * O banco se atualiza sozinho (pedido do Alcy, 13/11/2026): ninguém importa SQL à mão.
 *
 * - `sql/esquema.sql`: só `CREATE TABLE IF NOT EXISTS` (rodar de novo não estraga nada). É
 *   reaplicado sempre que o conteúdo dele muda, e assim tabela nova aparece sozinha.
 * - `sql/migracoes/NNNN-nome.sql`: o que não pode rodar duas vezes (ALTER TABLE, acerto de dados).
 *   Cada uma roda uma vez só, em ordem de nome, depois do esquema.
 *
 * O primeiro pedido depois de uma publicação aplica o que falta (`garantir`), com uma trava do
 * MariaDB (GET_LOCK), para dois pedidos ao mesmo tempo não aplicarem a mesma coisa duas vezes.
 * Nos outros pedidos o custo é ler os .sql e uma consulta. Se der erro, o site segue
 * funcionando (só a parte nova falha), o erro vai para o log e a Área da equipe mostra o que
 * ficou pendente (`GET equipe/banco`; `POST equipe/banco/atualizar` tenta de novo).
 * Os .sql ficam em `api/_ponte/sql/`, que o site responde com 403, e não têm segredo nenhum.
 */
final class Migracoes
{
    private const TRAVA = 'ekfrase_migracoes';
    /** A linha que guarda a "impressão digital" de tudo o que já foi aplicado. */
    private const TUDO = '_tudo';

    /** @return list<array{nome: string, arquivo: string, hash: string}> o esquema e depois as migrações, em ordem */
    public static function arquivos(): array
    {
        $dir = dirname(__DIR__) . '/sql';
        $lista = [['nome' => 'esquema.sql', 'arquivo' => $dir . '/esquema.sql']];
        $migracoes = glob($dir . '/migracoes/*.sql') ?: [];
        sort($migracoes, SORT_STRING);
        foreach ($migracoes as $f) {
            $lista[] = ['nome' => 'migracoes/' . basename($f), 'arquivo' => $f];
        }
        foreach ($lista as $i => $a) {
            $lista[$i]['hash'] = (string) hash_file('sha256', $a['arquivo']);
        }
        return $lista;
    }

    /** @param list<array{nome: string, arquivo: string, hash: string}> $arquivos */
    private static function impressao(array $arquivos): string
    {
        return hash('sha256', implode("\n", array_map(static fn (array $a): string => $a['nome'] . ':' . $a['hash'], $arquivos)));
    }

    /** Chamado a cada pedido. Só trabalha quando algum .sql mudou ou chegou. Nunca derruba o pedido. */
    public static function garantir(): void
    {
        try {
            $arquivos = self::arquivos();
            $impressao = self::impressao($arquivos);
            try {
                $feita = Banco::valor('SELECT hash FROM ekfrase_migracoes WHERE nome = :n', ['n' => self::TUDO]);
            } catch (\PDOException) {
                $feita = null; // a tabela das migrações ainda não existe: banco novo ou de antes de 13/11
            }
            if ($feita === $impressao) {
                return;
            }
            // Sem esperar: se outro pedido já está aplicando, este segue (o outro termina o serviço).
            self::aplicar(0);
        } catch (\Throwable $e) {
            error_log('[ekfrase-ponte] migrações: ' . $e::class . ': ' . $e->getMessage());
        }
    }

    /**
     * Aplica o que falta. `$espera`: segundos esperando a trava (0 = não espera e não faz nada).
     * @return list<string> o que foi aplicado agora
     */
    public static function aplicar(int $espera = 10): array
    {
        if ((int) Banco::valor('SELECT GET_LOCK(:t, :s)', ['t' => self::TRAVA, 's' => $espera]) !== 1) {
            return [];
        }
        try {
            Banco::pdo()->exec(
                'CREATE TABLE IF NOT EXISTS ekfrase_migracoes (
                   nome VARCHAR(190) NOT NULL,
                   hash CHAR(64) NOT NULL,
                   aplicada_em DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
                   PRIMARY KEY (nome)
                 ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci'
            );
            $arquivos = self::arquivos();
            $impressao = self::impressao($arquivos);
            $feitas = self::feitas();
            if (($feitas[self::TUDO] ?? null) === $impressao) {
                return [];
            }
            $aplicadas = [];
            foreach (self::faltam($arquivos, $feitas) as $a) {
                self::rodar((string) file_get_contents($a['arquivo']));
                Banco::executar(
                    'REPLACE INTO ekfrase_migracoes (nome, hash) VALUES (:n, :h)',
                    ['n' => $a['nome'], 'h' => $a['hash']]
                );
                $aplicadas[] = $a['nome'];
            }
            Banco::executar('REPLACE INTO ekfrase_migracoes (nome, hash) VALUES (:n, :h)', ['n' => self::TUDO, 'h' => $impressao]);
            return $aplicadas;
        } finally {
            Banco::valor('SELECT RELEASE_LOCK(:t)', ['t' => self::TRAVA]);
        }
    }

    /** @return array<string, string> nome → hash do que já foi aplicado */
    private static function feitas(): array
    {
        try {
            $feitas = [];
            foreach (Banco::linhas('SELECT nome, hash FROM ekfrase_migracoes') as $l) {
                $feitas[(string) $l['nome']] = (string) $l['hash'];
            }
            return $feitas;
        } catch (\PDOException) {
            return [];
        }
    }

    /**
     * O esquema volta quando muda; cada migração roda uma vez só (mudar uma já aplicada não a roda
     * de novo: o certo é escrever uma migração nova).
     * @param list<array{nome: string, arquivo: string, hash: string}> $arquivos
     * @param array<string, string> $feitas
     * @return list<array{nome: string, arquivo: string, hash: string}>
     */
    private static function faltam(array $arquivos, array $feitas): array
    {
        return array_values(array_filter($arquivos, static function (array $a) use ($feitas): bool {
            $ja = $feitas[$a['nome']] ?? null;
            return $ja === null || ($a['nome'] === 'esquema.sql' && $ja !== $a['hash']);
        }));
    }

    /** Os comandos de um .sql, um por um (comentários `--` fora; separados por `;` no fim da linha). */
    public static function rodar(string $sql): void
    {
        $sql = (string) preg_replace('/^\s*--.*$/m', '', $sql);
        foreach (preg_split('/;\s*$/m', $sql) ?: [] as $comando) {
            if (trim($comando) !== '') {
                Banco::pdo()->exec($comando);
            }
        }
    }

    /** GET equipe/banco: o que já foi aplicado e o que falta (Área da equipe). */
    public static function rotaVer(): void
    {
        Conta::exigirEquipe();
        $feitas = self::feitas();
        $faltam = array_map(static fn (array $a): string => $a['nome'], self::faltam(self::arquivos(), $feitas));
        Resposta::ok(['em_dia' => $faltam === [], 'pendentes' => $faltam, 'aplicadas' => array_values(array_diff(array_keys($feitas), [self::TUDO]))]);
    }

    /** POST equipe/banco/atualizar: tenta de novo agora (o botão da Área da equipe). */
    public static function rotaAtualizar(): void
    {
        Conta::exigirEquipe();
        Sessao::exigirCsrf();
        try {
            $aplicadas = self::aplicar(10);
        } catch (\Throwable $e) {
            error_log('[ekfrase-ponte] migrações (botão): ' . $e::class . ': ' . $e->getMessage());
            Resposta::erro('migracao', 500, ['detalhe' => $e->getMessage()]);
        }
        Resposta::ok(['aplicadas' => $aplicadas]);
    }
}
