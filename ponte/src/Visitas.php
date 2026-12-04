<?php
// SPDX-License-Identifier: AGPL-3.0-or-later

declare(strict_types=1);

namespace Ekfrase\Ponte;

use DateTimeImmutable;

/**
 * O painel da equipe, parte 2: as visitas (P2, 03/12/2026; `COMECAR.md` §P). Um "Google Analytics" simples, feito aqui:
 * nenhum serviço de fora vê os visitantes, não há cookie nem aviso de cookie, e a CSP continua fechada.
 *
 * - Cada página manda `POST visita` {pagina, origem, aparelho, teste} (`packages/interface/src/visitas.ts`). A página é só a
 *   pasta do endereço (até 3 partes, só letras), a origem é só o domínio de onde a pessoa veio, o aparelho é celular ou
 *   computador. Nada de endereço completo, IP, navegador ou hora.
 * - O visitante é um código do DIA: SHA-256 do sal do dia, do IP e do navegador, cortado em 16 bytes (32 letras hex). O sal troca todo dia e
 *   o de ontem é apagado: depois disso nem o servidor liga o código a ninguém, nem o de um dia ao de outro. Por isso o
 *   "visitante" é sempre por dia (o painel soma os dias).
 * - Usuários ativos = contas distintas no dia, nos 7 e nos 30 dias: a tabela `visitas_ativos` guarda o dia e um código
 *   embaralhado da conta (nunca a página, nunca a hora) e some em 30 dias.
 * - O que é interno é MARCADO, não apagado: conta da `equipe_ekfrase`, o navegador marcado com "Não contar este navegador"
 *   e os testes (o app manda `teste`; navegador sem tela também conta). O painel mostra sem eles, com a chave para incluir.
 * - Os eventos crus ficam 90 dias; cada dia que acaba vira totais (`visitas_totais`), que ficam para sempre.
 */
final class Visitas
{
    public const DIAS_CRUS = 90;
    public const DIAS_ATIVOS = 30;
    /** Um visitante (o código do dia) não passa disto por dia; o resto é ignorado (sem erro). */
    public const POR_VISITANTE = 1000;
    /** Uma rede (o IP) não passa disto por dia, troque o navegador quanto trocar. */
    public const POR_REDE = 5000;
    public const MAX_PERIODO = 731;
    public const NO_TOPO = 20;

    private const TRAVA = 'ekfrase-visitas';
    /** Robôs não contam (nem marcados). */
    private const ROBOS = '/bot\b|bot\/|crawl|spider|slurp|facebookexternalhit|preview|monitor|curl\/|wget|python|httpclient|java\/|go-http/i';
    /** Navegador sem tela = teste (Playwright, Puppeteer…). */
    private const SEM_TELA = '/headless|playwright|puppeteer|phantomjs|selenium|lighthouse/i';
    /** A página: a raiz, ou até 3 partes só de letras e hífen (o app corta antes de códigos e números). */
    private const PAGINA = '#^/([a-z][a-z-]{0,39}(/[a-z][a-z-]{0,39}){0,2})?$#';
    private const DOMINIO = '/^[a-z0-9-]{1,63}(\.[a-z0-9-]{1,63})+$/';
    private const TIPOS = ['pagina', 'origem', 'aparelho'];

    public static function hoje(): string
    {
        return (new DateTimeImmutable('now'))->format('Y-m-d');
    }

    private static function diasAntes(string $dia, int $n): string
    {
        return (new DateTimeImmutable($dia))->modify("-$n days")->format('Y-m-d');
    }

    /**
     * POST visita {pagina, origem, aparelho, teste}: sem sessão nova nem CSRF (é só uma contagem), mas com o cabeçalho
     * `X-Ekfrase-Visita: 1`, que um formulário de outro site não consegue mandar. Responde sempre `ok` quando os dados
     * estão certos, mesmo se a visita não contou (robô, limite).
     */
    public static function registrar(): void
    {
        if (($_SERVER['HTTP_X_EKFRASE_VISITA'] ?? '') !== '1') {
            Resposta::erro('dados');
        }
        $d = Entrada::json();
        $pagina = $d['pagina'] ?? null;
        $aparelho = $d['aparelho'] ?? null;
        if (!is_string($pagina) || preg_match(self::PAGINA, $pagina) !== 1 || !in_array($aparelho, ['celular', 'computador'], true)) {
            Resposta::erro('dados');
        }
        $origem = is_string($d['origem'] ?? null) ? strtolower(trim($d['origem'])) : '';
        $origem = preg_replace('/^www\./', '', $origem) ?? '';
        $site = strtolower((string) parse_url((string) (Segredos::todos()['site'] ?? ''), PHP_URL_HOST));
        if (strlen($origem) > 100 || preg_match(self::DOMINIO, $origem) !== 1 || $origem === preg_replace('/^www\./', '', $site)) {
            $origem = '';
        }
        $ua = (string) ($_SERVER['HTTP_USER_AGENT'] ?? '');
        if ($ua === '' || preg_match(self::ROBOS, $ua) === 1) {
            Resposta::ok();
        }

        self::manter();
        $hoje = self::hoje();
        $conta = self::contaDaSessao();
        $interno = ($d['teste'] ?? false) === true || preg_match(self::SEM_TELA, $ua) === 1 || ($conta !== null && Conta::ehEquipe($conta));
        $sal = self::sal('visitante', $hoje);
        $ip = (string) ($_SERVER['REMOTE_ADDR'] ?? '');
        $visitante = substr(hash('sha256', $sal . "\n" . $ip . "\n" . $ua), 0, 32);
        $rede = substr(hash('sha256', $sal . "\nrede\n" . $ip), 0, 16);

        $limite = Banco::linha(
            'SELECT (SELECT COUNT(*) FROM visitas WHERE dia = :d1 AND visitante = :v) AS v,
                    (SELECT COUNT(*) FROM visitas WHERE dia = :d2 AND rede = :r) AS r',
            ['d1' => $hoje, 'v' => $visitante, 'd2' => $hoje, 'r' => $rede]
        );
        if ((int) $limite['v'] >= self::POR_VISITANTE || (int) $limite['r'] >= self::POR_REDE) {
            Resposta::ok();
        }
        Banco::executar(
            'INSERT INTO visitas (dia, visitante, rede, pagina, origem, aparelho, interno) VALUES (:d, :v, :r, :p, :o, :a, :i)',
            ['d' => $hoje, 'v' => $visitante, 'r' => $rede, 'p' => $pagina, 'o' => $origem, 'a' => $aparelho, 'i' => $interno ? 1 : 0]
        );
        if ($conta !== null) {
            // A mesma conta, interna numa visita e de fora noutra (o navegador de teste e o de sempre): vale a de fora.
            Banco::executar(
                'INSERT INTO visitas_ativos (dia, conta, interno) VALUES (:d, :c, :i)
                 ON DUPLICATE KEY UPDATE interno = LEAST(interno, VALUES(interno))',
                ['d' => $hoje, 'c' => substr(hash_hmac('sha256', (string) $conta, self::sal('contas', '2000-01-01')), 0, 32), 'i' => $interno ? 1 : 0]
            );
        }
        Resposta::ok();
    }

    /**
     * A conta da sessão, se houver, SEM abrir sessão nova nem mandar cookie: o `POST visita` sai junto com o `conta/eu` da
     * página, e uma sessão nova aqui disputaria o cookie com a dele (o CSRF da página ficaria de outra sessão).
     */
    private static function contaDaSessao(): ?int
    {
        $id = $_COOKIE['ekfrase'] ?? null;
        if (!is_string($id) || preg_match('/^[A-Za-z0-9,-]{16,256}$/', $id) !== 1) {
            return null;
        }
        ini_set('session.use_cookies', '0');
        ini_set('session.use_strict_mode', '0');
        session_name('ekfrase');
        session_id($id);
        if (!@session_start(['read_and_close' => true])) {
            return null;
        }
        return Sessao::contaId();
    }

    /** O sal de um nome e de um dia (sorteado na primeira vez). */
    private static function sal(string $nome, string $dia): string
    {
        $p = ['n' => $nome, 'd' => $dia];
        $sal = Banco::valor('SELECT sal FROM visitas_sal WHERE nome = :n AND dia = :d', $p);
        if ($sal === null) {
            Banco::executar('INSERT IGNORE INTO visitas_sal (nome, dia, sal) VALUES (:n, :d, :s)', $p + ['s' => bin2hex(random_bytes(32))]);
            $sal = Banco::valor('SELECT sal FROM visitas_sal WHERE nome = :n AND dia = :d', $p);
        }
        return (string) $sal;
    }

    /**
     * A virada do dia (uma vez por dia, no primeiro pedido; o painel confere sempre): os dias que acabaram viram totais,
     * o sal de ontem é apagado, os eventos crus de mais de 90 dias e os ativos de mais de 30 saem.
     */
    public static function manter(bool $sempre = false): void
    {
        $hoje = self::hoje();
        if (!$sempre && Banco::valor("SELECT 1 FROM visitas_sal WHERE nome = 'visitante' AND dia = :d", ['d' => $hoje]) !== null) {
            return;
        }
        if ((int) Banco::valor('SELECT GET_LOCK(:t, 5)', ['t' => self::TRAVA]) !== 1) {
            return;
        }
        try {
            $abertos = Banco::linhas(
                'SELECT DISTINCT v.dia FROM visitas v LEFT JOIN visitas_fechados f ON f.dia = v.dia
                  WHERE v.dia < :h AND f.dia IS NULL ORDER BY v.dia',
                ['h' => $hoje]
            );
            foreach ($abertos as $l) {
                self::fechar((string) $l['dia']);
            }
            Banco::executar("DELETE FROM visitas_sal WHERE nome = 'visitante' AND dia < :h", ['h' => $hoje]);
            Banco::executar('DELETE FROM visitas WHERE dia < :d', ['d' => self::diasAntes($hoje, self::DIAS_CRUS)]);
            Banco::executar('DELETE FROM visitas_ativos WHERE dia < :d', ['d' => self::diasAntes($hoje, self::DIAS_ATIVOS)]);
            self::sal('visitante', $hoje);
        } finally {
            Banco::valor('SELECT RELEASE_LOCK(:t)', ['t' => self::TRAVA]);
        }
    }

    /** Os totais de um dia que acabou, sem a equipe e os testes (`fora`) e com tudo (`tudo`). */
    private static function fechar(string $dia): void
    {
        $pdo = Banco::pdo();
        $pdo->beginTransaction();
        try {
            foreach (['fora' => 'AND interno = 0', 'tudo' => ''] as $escopo => $filtro) {
                Banco::executar(
                    "INSERT IGNORE INTO visitas_totais (dia, escopo, tipo, chave, visitantes, vistas, ativos)
                     SELECT :d, :e, 'dia', '', COUNT(DISTINCT visitante), COUNT(*),
                            (SELECT COUNT(*) FROM visitas_ativos WHERE dia = :d2 $filtro)
                       FROM visitas WHERE dia = :d3 $filtro",
                    ['d' => $dia, 'e' => $escopo, 'd2' => $dia, 'd3' => $dia]
                );
                foreach (self::TIPOS as $tipo) {
                    Banco::executar(
                        "INSERT IGNORE INTO visitas_totais (dia, escopo, tipo, chave, visitantes, vistas, ativos)
                         SELECT :d, :e, '$tipo', $tipo, COUNT(DISTINCT visitante), COUNT(*), 0
                           FROM visitas WHERE dia = :d2 $filtro GROUP BY $tipo",
                        ['d' => $dia, 'e' => $escopo, 'd2' => $dia]
                    );
                }
            }
            Banco::executar('INSERT IGNORE INTO visitas_fechados (dia) VALUES (:d)', ['d' => $dia]);
            $pdo->commit();
        } catch (\Throwable $e) {
            $pdo->rollBack();
            throw $e;
        }
    }

    private static function data(mixed $v): ?string
    {
        if (!is_string($v) || preg_match('/^\d{4}-\d{2}-\d{2}$/', $v) !== 1) {
            return null;
        }
        $d = DateTimeImmutable::createFromFormat('!Y-m-d', $v);
        return $d !== false && $d->format('Y-m-d') === $v ? $v : null;
    }

    /**
     * GET equipe/visitas?de=&ate=&equipe=1: o painel de um período (padrão: os últimos 30 dias; até 731). `equipe=1` inclui
     * a equipe e os testes. Os dias que acabaram saem dos totais; hoje, dos eventos crus.
     */
    public static function painel(): void
    {
        Conta::exigirEquipe();
        self::manter(true);
        $hoje = self::hoje();
        $ate = isset($_GET['ate']) ? self::data($_GET['ate']) : $hoje;
        $de = isset($_GET['de']) ? self::data($_GET['de']) : self::diasAntes($hoje, 29);
        if ($ate === null || $de === null) {
            Resposta::erro('dados');
        }
        if ($ate > $hoje) {
            $ate = $hoje;
        }
        $n = (int) (new DateTimeImmutable($de))->diff(new DateTimeImmutable($ate))->format('%r%a');
        if ($n < 0 || $n >= self::MAX_PERIODO) {
            Resposta::erro('dados');
        }
        $escopo = ($_GET['equipe'] ?? '') === '1' ? 'tudo' : 'fora';
        $filtro = $escopo === 'tudo' ? '' : 'AND interno = 0';

        $dias = [];
        for ($d = new DateTimeImmutable($de), $i = 0; $i <= $n; $i++, $d = $d->modify('+1 day')) {
            $dias[$d->format('Y-m-d')] = ['visitantes' => 0, 'vistas' => 0, 'ativos' => 0];
        }
        $somas = array_fill_keys(self::TIPOS, []);
        $somar = static function (string $tipo, string $chave, int $visitantes, int $vistas) use (&$somas): void {
            $somas[$tipo][$chave] ??= ['visitantes' => 0, 'vistas' => 0];
            $somas[$tipo][$chave]['visitantes'] += $visitantes;
            $somas[$tipo][$chave]['vistas'] += $vistas;
        };

        foreach (Banco::linhas(
            'SELECT dia, tipo, chave, visitantes, vistas, ativos FROM visitas_totais WHERE escopo = :e AND dia BETWEEN :de AND :ate',
            ['e' => $escopo, 'de' => $de, 'ate' => $ate]
        ) as $l) {
            if ($l['tipo'] === 'dia') {
                $dias[(string) $l['dia']] = ['visitantes' => (int) $l['visitantes'], 'vistas' => (int) $l['vistas'], 'ativos' => (int) $l['ativos']];
            } else {
                $somar((string) $l['tipo'], (string) $l['chave'], (int) $l['visitantes'], (int) $l['vistas']);
            }
        }
        if ($ate === $hoje) {
            $h = Banco::linha("SELECT COUNT(DISTINCT visitante) AS visitantes, COUNT(*) AS vistas FROM visitas WHERE dia = :d $filtro", ['d' => $hoje]);
            $dias[$hoje] = [
                'visitantes' => (int) $h['visitantes'],
                'vistas' => (int) $h['vistas'],
                'ativos' => (int) Banco::valor("SELECT COUNT(*) FROM visitas_ativos WHERE dia = :d $filtro", ['d' => $hoje]),
            ];
            foreach (self::TIPOS as $tipo) {
                foreach (Banco::linhas(
                    "SELECT $tipo AS chave, COUNT(DISTINCT visitante) AS visitantes, COUNT(*) AS vistas FROM visitas WHERE dia = :d $filtro GROUP BY $tipo",
                    ['d' => $hoje]
                ) as $l) {
                    $somar($tipo, (string) $l['chave'], (int) $l['visitantes'], (int) $l['vistas']);
                }
            }
        }

        $lista = static function (array $s, ?int $topo): array {
            $r = [];
            foreach ($s as $chave => $v) {
                $r[] = ['chave' => (string) $chave] + $v;
            }
            usort($r, static fn (array $a, array $b): int => [$b['vistas'], $b['visitantes'], $a['chave']] <=> [$a['vistas'], $a['visitantes'], $b['chave']]);
            return $topo === null ? $r : array_slice($r, 0, $topo);
        };
        $ativos = static fn (int $dias): int => (int) Banco::valor(
            "SELECT COUNT(DISTINCT conta) FROM visitas_ativos WHERE dia >= :d $filtro",
            ['d' => self::diasAntes($hoje, $dias - 1)]
        );

        Resposta::ok([
            'de' => $de,
            'ate' => $ate,
            'equipe' => $escopo === 'tudo',
            'dias' => array_map(static fn (string $dia, array $v): array => ['dia' => $dia] + $v, array_keys($dias), array_values($dias)),
            'visitantes' => array_sum(array_column($dias, 'visitantes')),
            'vistas' => array_sum(array_column($dias, 'vistas')),
            'paginas' => $lista($somas['pagina'], self::NO_TOPO),
            'origens' => $lista($somas['origem'], self::NO_TOPO),
            'aparelhos' => $lista($somas['aparelho'], null),
            'ativos' => ['dia' => $ativos(1), 'semana' => $ativos(7), 'mes' => $ativos(30)],
        ]);
    }
}
