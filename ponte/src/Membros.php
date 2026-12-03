<?php
// SPDX-License-Identifier: AGPL-3.0-or-later

declare(strict_types=1);

namespace Ekfrase\Ponte;

use PDOException;

/**
 * A LISTA DE MEMBROS DE UM ESPAÇO (X6b, ponte 0.17.0; `docs/protocolo/membros/README.md`). O registro assinado que só
 * cresce: cada entrada é um JSON canônico assinado por um aparelho (contexto `membros-espaco`), numerado e preso à
 * anterior pelo SHA-256. A ponte guarda em ordem, confere tudo o que o app confere (o `lerRegistro` do
 * `packages/sincronia`) e mais o que só ela sabe: o aparelho que assina é da conta que manda, sem revogação nem "tirar", e
 * o convite ainda vale pelo relógio dela. Depois, segue a lista em `doc_membros` (o papel de cada conta no espaço, que
 * as rotas `docs/*` já usam): o `aceita` põe a conta, o `papel` muda, o `sai` tira.
 *
 * Rotas: `GET docs/membros?espaco=` (os membros: o registro, os aparelhos das pessoas da lista, a declaração de caixa de
 * cada uma e os nomes), `POST docs/membros {espaco, entrada}` e `POST docs/convite {espaco, n, segredo}` (quem tem o link
 * vê o dono e o convite, para assinar o `aceita`).
 */
final class Membros
{
    public const CONTEXTO = 'membros-espaco';
    public const ENTRADAS_MAXIMO = 1000;
    public const ENTREGAS_MAXIMO = 200;
    public const ENTRADA_BYTES = 64 * 1024;
    private const EPOCAS_POR_GERACAO = 1048576;
    private const CAMPOS = ['v', 'espaco', 'n', 'anterior', 'quando', 'certificado', 'acao', 'pessoa', 'papel', 'sal', 'epoca', 'codigo', 'ate', 'alvo', 'segredo', 'chaves', 'assinatura'];
    private const USA = [
        'dono' => ['pessoa', 'papel', 'sal', 'epoca'],
        'convite' => ['papel', 'codigo', 'ate'],
        'cancela' => ['alvo'],
        'aceita' => ['pessoa', 'papel', 'alvo', 'segredo', 'chaves'],
        'papel' => ['pessoa', 'papel', 'chaves'],
        'sai' => ['pessoa', 'epoca', 'chaves'],
        'epoca' => ['epoca', 'chaves'],
    ];
    private const CONVIDA = ['editor', 'leitor'];

    // ---------- ler e conferir ----------

    private static function inteiro(mixed $x, int $min, int $max): bool
    {
        return is_int($x) && $x >= $min && $x <= $max;
    }

    private static function geracaoDaEpoca(int $e): ?int
    {
        if ($e < 0 || $e > 0xffffffff) {
            return null;
        }
        if ($e < self::EPOCAS_POR_GERACAO) {
            return $e + 1 <= 1000000 ? $e + 1 : null;
        }
        $g = intdiv($e, self::EPOCAS_POR_GERACAO);
        return $g <= 4095 ? $g : null;
    }

    private static function entrega(mixed $x): bool
    {
        return Cripto::soEstes($x, ['para', 'epoca', 'geracao', 'caixa'])
            && Cripto::enderecoValido($x['para'])
            && self::inteiro($x['epoca'], 0, 0xffffffff)
            && self::inteiro($x['geracao'], 1, 1000000)
            && is_string($x['caixa']) && strlen($x['caixa']) <= 256 && Cripto::b64u($x['caixa']) !== null;
    }

    /**
     * Lê uma entrada (a forma, o certificado e, com `$assinatura`, a assinatura). Devolve `{e, autor, aparelho, id,
     * pessoa}` (o autor = o endereço da pessoa do certificado; o aparelho = o endereço dele; a pessoa = o endereço do
     * campo `pessoa`) ou o erro (`formato`, `certificado`, `assinatura`).
     */
    public static function ler(mixed $x, bool $assinatura = true): array|string
    {
        if (!Cripto::soEstes($x, self::CAMPOS) || $x['v'] !== 1 || !is_string($x['acao']) || !isset(self::USA[$x['acao']])) {
            return 'formato';
        }
        $acao = $x['acao'];
        if (!is_string($x['espaco']) || preg_match('/^[A-Za-z0-9_-]{8,64}$/D', $x['espaco']) !== 1 || !self::inteiro($x['n'], 1, self::ENTRADAS_MAXIMO) || !self::inteiro($x['quando'], 0, 9007199254740991)) {
            return 'formato';
        }
        if (!is_string($x['anterior']) || ($x['n'] === 1 ? $x['anterior'] !== '' : Cripto::b64u($x['anterior'], 32) === null)) {
            return 'formato';
        }
        $pessoa = $x['pessoa'] === null ? null : Cripto::publicas($x['pessoa']);
        if (($x['pessoa'] !== null && $pessoa === null)
            || ($x['papel'] !== null && !in_array($x['papel'], ['dono', 'editor', 'leitor'], true))
            || ($x['sal'] !== null && Cripto::b64u($x['sal'], 16) === null)
            || ($x['epoca'] !== null && (!self::inteiro($x['epoca'], 0, 0xffffffff) || self::geracaoDaEpoca($x['epoca']) === null))
            || ($x['codigo'] !== null && Cripto::b64u($x['codigo'], 32) === null)
            || ($x['segredo'] !== null && Cripto::b64u($x['segredo'], 32) === null)
            || ($x['ate'] !== null && !self::inteiro($x['ate'], 0, 9007199254740991))
            || ($x['alvo'] !== null && !self::inteiro($x['alvo'], 1, self::ENTRADAS_MAXIMO))) {
            return 'formato';
        }
        if (!is_array($x['chaves']) || ($x['chaves'] !== [] && !array_is_list($x['chaves'])) || count($x['chaves']) > self::ENTREGAS_MAXIMO) {
            return 'formato';
        }
        foreach ($x['chaves'] as $c) {
            if (!self::entrega($c)) {
                return 'formato';
            }
        }
        $usa = self::USA[$acao];
        foreach (['pessoa', 'papel', 'sal', 'epoca', 'codigo', 'ate', 'alvo', 'segredo'] as $c) {
            if (in_array($c, $usa, true) !== ($x[$c] !== null)) {
                return 'formato';
            }
        }
        if ((!in_array('chaves', $usa, true) && $x['chaves'] !== []) || (($acao === 'dono') !== ($x['n'] === 1))
            || ($acao === 'dono' && $x['papel'] !== 'dono') || ($acao !== 'dono' && $x['papel'] === 'dono')) {
            return 'formato';
        }
        if (Cripto::b64u($x['assinatura'], 64) === null) {
            return 'formato';
        }
        $cert = Cripto::certificado($x['certificado']);
        if ($cert === null) {
            return 'certificado';
        }
        $sem = $x;
        unset($sem['assinatura']);
        $corpo = Cripto::canonico($sem);
        $inteira = Cripto::canonico($x);
        if ($corpo === null || $inteira === null || strlen($corpo) > self::ENTRADA_BYTES) {
            return 'formato';
        }
        if ($assinatura && !Cripto::conferir($cert['aparelho']['assinar'], self::CONTEXTO, $corpo, $x['assinatura'])) {
            return 'assinatura';
        }
        return [
            'e' => $x,
            'autor' => $cert['pessoa']['endereco'],
            'aparelho' => $cert['aparelho']['endereco'],
            'pessoa' => $pessoa === null ? null : $pessoa['endereco'],
            'id' => Cripto::paraB64u(hash('sha256', $inteira, true)),
            'canonica' => $inteira,
        ];
    }

    /**
     * Aplica uma entrada lida ao estado (as regras da especificação §3; as mesmas do `packages/sincronia`). `$agora` =
     * o relógio da ponte (ms) para o convite; `null` = o `quando` da entrada (relendo o que já foi guardado).
     */
    public static function aplicar(?array $s, array $l, string $espaco, ?int $agora = null): array|string
    {
        $e = $l['e'];
        $autor = $l['autor'];
        if ($e['espaco'] !== $espaco) {
            return 'ordem';
        }
        if ($s === null) {
            if ($e['n'] !== 1 || $e['anterior'] !== '') {
                return 'ordem';
            }
            if ($l['pessoa'] !== $autor) {
                return 'quem';
            }
            $nome = Docs::nomeDaPessoa($autor, $e['sal']);
            if ($nome === null || !hash_equals($nome, $espaco)) {
                return 'regra';
            }
            return ['dono' => $autor, 'sal' => $e['sal'], 'membros' => [], 'saidas' => [], 'epocas' => [$e['epoca']], 'convites' => [], 'ultimo' => ['n' => 1, 'id' => $l['id']]];
        }
        if ($e['n'] !== $s['ultimo']['n'] + 1 || $e['anterior'] !== $s['ultimo']['id']) {
            return 'ordem';
        }
        $doDono = $autor === $s['dono'];
        $alvo = $l['pessoa'];
        $atual = end($s['epocas']);
        $chavesPara = static function (callable $pode, ?int $epoca = null) use ($e): bool {
            foreach ($e['chaves'] as $c) {
                if (!$pode($c['para']) || ($epoca !== null && $c['epoca'] !== $epoca)) {
                    return false;
                }
            }
            return true;
        };
        switch ($e['acao']) {
            case 'dono':
                return 'ordem';
            case 'convite':
                if (!$doDono) {
                    return 'quem';
                }
                if (!in_array($e['papel'], self::CONVIDA, true)) {
                    return 'regra';
                }
                $s['convites'][$e['n']] = ['papel' => $e['papel'], 'codigo' => $e['codigo'], 'ate' => $e['ate'], 'usado' => null, 'cancelado' => false];
                break;
            case 'cancela':
                if (!$doDono) {
                    return 'quem';
                }
                $c = $s['convites'][$e['alvo']] ?? null;
                if ($c === null || $c['usado'] !== null || $c['cancelado']) {
                    return 'regra';
                }
                $s['convites'][$e['alvo']]['cancelado'] = true;
                break;
            case 'aceita':
                $c = $s['convites'][$e['alvo']] ?? null;
                if ($c === null || $c['usado'] !== null || $c['cancelado'] || $e['quando'] > $c['ate'] || ($agora !== null && $agora > $c['ate'])) {
                    return 'regra';
                }
                if (!hash_equals($c['codigo'], Cripto::paraB64u(hash('sha256', (string) Cripto::b64u($e['segredo'], 32), true)))) {
                    return 'regra';
                }
                if ($alvo !== $autor) {
                    return 'quem';
                }
                if ($alvo === $s['dono'] || isset($s['membros'][$alvo]) || $e['papel'] !== $c['papel'] || !$chavesPara(static fn ($p) => $p === $alvo)) {
                    return 'regra';
                }
                $s['convites'][$e['alvo']]['usado'] = $alvo;
                $s['membros'][$alvo] = $c['papel'];
                break;
            case 'papel':
                if (!$doDono) {
                    return 'quem';
                }
                if ($alvo === null || !isset($s['membros'][$alvo]) || !in_array($e['papel'], self::CONVIDA, true) || !$chavesPara(static fn ($p) => $p === $alvo)) {
                    return 'regra';
                }
                $s['membros'][$alvo] = $e['papel'];
                break;
            case 'sai':
                if (!$doDono) {
                    return 'quem';
                }
                if ($alvo === null || !isset($s['membros'][$alvo]) || $e['epoca'] <= $atual) {
                    return 'regra';
                }
                $membros = $s['membros'];
                if (!$chavesPara(static fn ($p) => $p !== $alvo && isset($membros[$p]), $e['epoca'])) {
                    return 'regra';
                }
                $s['saidas'][$alvo] = $s['membros'][$alvo];
                unset($s['membros'][$alvo]);
                $s['epocas'][] = $e['epoca'];
                break;
            case 'epoca':
                if (!$doDono) {
                    return 'quem';
                }
                $membros = $s['membros'];
                if ($e['epoca'] <= $atual || !$chavesPara(static fn ($p) => isset($membros[$p]), $e['epoca'])) {
                    return 'regra';
                }
                $s['epocas'][] = $e['epoca'];
                break;
        }
        $s['ultimo'] = ['n' => $e['n'], 'id' => $l['id']];
        return $s;
    }

    /** O estado do que está guardado (já conferido ao entrar; a assinatura não é refeita). `[estado|null, linhas]`. */
    private static function guardado(int $espaco, string $nome): array
    {
        $linhas = Banco::linhas('SELECT n, entrada FROM doc_registro WHERE espaco_id = :e ORDER BY n', ['e' => $espaco]);
        $s = null;
        foreach ($linhas as $l) {
            $lida = self::ler(json_decode((string) $l['entrada'], true), false);
            $s = is_array($lida) ? self::aplicar($s, $lida, $nome) : $lida;
            if (!is_array($s)) {
                throw new \RuntimeException('docs/membros: o registro guardado não confere');
            }
        }
        return [$s, $linhas];
    }

    // ---------- ajudantes ----------

    private static function conta(): int
    {
        $c = Sessao::contaId() ?? Resposta::erro('login', 401);
        if (session_status() === PHP_SESSION_ACTIVE) {
            session_write_close();
        }
        return $c;
    }

    /** O espaço pelo nome: `{id, dono, papel}` (o papel desta conta, ou `null`); não existe: 404 `espaco`. */
    private static function espaco(mixed $nome, int $conta): array
    {
        if (!is_string($nome) || preg_match('/^[A-Za-z0-9_-]{8,64}$/D', $nome) !== 1) {
            Resposta::erro('dados');
        }
        $l = Banco::linha('SELECT e.id, e.dono_conta, m.papel FROM doc_espacos e LEFT JOIN doc_membros m ON m.espaco_id = e.id AND m.conta_id = :c WHERE e.nome = :n', ['c' => $conta, 'n' => $nome]);
        if ($l === null) {
            Resposta::erro('espaco', 404);
        }
        return ['id' => (int) $l['id'], 'dono' => (int) $l['dono_conta'], 'papel' => $l['papel'] === null ? null : (string) $l['papel'], 'nome' => $nome];
    }

    private static function contaDaPessoa(string $endereco): ?int
    {
        $c = Banco::valor('SELECT conta_id FROM id_pessoas WHERE endereco = :p', ['p' => $endereco]);
        return $c === null ? null : (int) $c;
    }

    private static function agoraMs(): int
    {
        return (int) floor(microtime(true) * 1000);
    }

    // ---------- as rotas ----------

    /**
     * GET docs/membros?espaco=: só os membros. `{registro, aparelhos, declaracoes, nomes, papel}`: as entradas em ordem;
     * os certificados (e as revogações) dos aparelhos das pessoas que aparecem na lista; a última declaração de caixa de
     * cada uma; o nome da conta de cada pessoa (endereço → nome); o papel desta conta.
     */
    public static function listar(): void
    {
        $conta = self::conta();
        $esp = self::espaco($_GET['espaco'] ?? null, $conta);
        if ($esp['papel'] === null) {
            Resposta::erro('espaco', 404);
        }
        [$s, $linhas] = self::guardado($esp['id'], $esp['nome']);
        $registro = array_map(static fn ($l) => json_decode((string) $l['entrada'], true), $linhas);
        $pessoas = [];
        if ($s !== null) {
            $pessoas = array_unique([$s['dono'], ...array_keys($s['membros']), ...array_keys($s['saidas'])]);
        } else {
            $p = Banco::valor('SELECT endereco FROM id_pessoas WHERE conta_id = :c', ['c' => $esp['dono']]);
            if ($p !== null) {
                $pessoas = [(string) $p];
            }
        }
        $aparelhos = [];
        $declaracoes = [];
        $nomes = [];
        foreach ($pessoas as $p) {
            $c = self::contaDaPessoa($p);
            if ($c === null) {
                continue;
            }
            foreach (Banco::linhas('SELECT certificado, revogacao FROM id_aparelhos WHERE conta_id = :c AND pessoa = :p ORDER BY id', ['c' => $c, 'p' => $p]) as $a) {
                $aparelhos[] = ['certificado' => json_decode((string) $a['certificado'], true), 'revogacao' => $a['revogacao'] === null ? null : json_decode((string) $a['revogacao'], true)];
            }
            $d = Banco::valor('SELECT declaracao FROM id_declaracoes WHERE conta_id = :c ORDER BY geracao DESC LIMIT 1', ['c' => $c]);
            if ($d !== null) {
                $declaracoes[] = json_decode((string) $d, true);
            }
            $nomes[$p] = (string) Banco::valor('SELECT nome FROM contas WHERE id = :c', ['c' => $c]);
        }
        Resposta::ok(['registro' => $registro, 'aparelhos' => $aparelhos, 'declaracoes' => $declaracoes, 'nomes' => (object) $nomes, 'papel' => $esp['papel']]);
    }

    /**
     * POST docs/membros {espaco, entrada}: a entrada seguinte da lista. Só a conta dona (todas as ações menos `aceita`) ou
     * quem tem o convite (`aceita`, sem ser membro). O aparelho que assina tem de ser desta conta, sem revogação nem
     * "tirar". `{n, id}`. Erros: `formato`, `certificado`, `assinatura` (400), `aparelho` (403: não é desta conta),
     * `ordem` (409, com o `n` da última: outro aparelho escreveu antes; leia de novo), `quem` e `regra` (403), `muitas` (413).
     */
    public static function escrever(): void
    {
        Sessao::exigirCsrf();
        Chaves::exigirSodium();
        $conta = self::conta();
        Docs::exigirAberto($conta);
        $j = Entrada::json();
        $esp = self::espaco($j['espaco'] ?? null, $conta);
        $l = self::ler($j['entrada'] ?? null);
        if (is_string($l)) {
            Resposta::erro($l);
        }
        // o aparelho que assina é desta conta, da pessoa de agora, e vale
        $ap = Banco::linha('SELECT a.revogado_em, a.tirado_em FROM id_aparelhos a JOIN id_pessoas p ON p.conta_id = a.conta_id AND p.endereco = a.pessoa WHERE a.conta_id = :c AND a.endereco = :a AND a.pessoa = :p', ['c' => $conta, 'a' => $l['aparelho'], 'p' => $l['autor']]);
        if ($ap === null || $ap['revogado_em'] !== null || $ap['tirado_em'] !== null) {
            Resposta::erro('aparelho', 403);
        }
        $acao = $l['e']['acao'];
        if ($acao === 'aceita' ? $esp['papel'] !== null : $esp['dono'] !== $conta) {
            Resposta::erro('quem', 403);
        }
        $pdo = Banco::pdo();
        $pdo->beginTransaction();
        try {
            Banco::linha('SELECT id FROM doc_espacos WHERE id = :e FOR UPDATE', ['e' => $esp['id']]);
            [$s] = self::guardado($esp['id'], $esp['nome']);
            if ($s !== null && $s['ultimo']['n'] >= self::ENTRADAS_MAXIMO) {
                $pdo->rollBack();
                Resposta::erro('muitas', 413, ['maximo' => self::ENTRADAS_MAXIMO]);
            }
            $novo = self::aplicar($s, $l, $esp['nome'], self::agoraMs());
            if (is_string($novo)) {
                $pdo->rollBack();
                Resposta::erro($novo, $novo === 'ordem' ? 409 : 403, $novo === 'ordem' ? ['n' => $s['ultimo']['n'] ?? 0] : []);
            }
            Banco::executar('INSERT INTO doc_registro (espaco_id, n, id, acao, entrada) VALUES (:e, :n, :i, :a, :t)', ['e' => $esp['id'], 'n' => $l['e']['n'], 'i' => $l['id'], 'a' => $acao, 't' => $l['canonica']]);
            // a lista manda no papel de cada conta no espaço
            if ($acao === 'aceita') {
                Banco::executar('INSERT INTO doc_membros (espaco_id, conta_id, papel) VALUES (:e, :c, :p) ON DUPLICATE KEY UPDATE papel = VALUES(papel)', ['e' => $esp['id'], 'c' => $conta, 'p' => $l['e']['papel']]);
            } elseif ($acao === 'papel' || $acao === 'sai') {
                $c = self::contaDaPessoa((string) $l['pessoa']);
                if ($c !== null && $c !== $esp['dono']) {
                    if ($acao === 'papel') {
                        Banco::executar('UPDATE doc_membros SET papel = :p WHERE espaco_id = :e AND conta_id = :c', ['p' => $l['e']['papel'], 'e' => $esp['id'], 'c' => $c]);
                    } else {
                        Banco::executar('DELETE FROM doc_membros WHERE espaco_id = :e AND conta_id = :c', ['e' => $esp['id'], 'c' => $c]);
                        Banco::executar('DELETE FROM doc_presenca WHERE espaco_id = :e AND aparelho IN (SELECT endereco FROM id_aparelhos WHERE conta_id = :c)', ['e' => $esp['id'], 'c' => $c]);
                    }
                }
            }
            $pdo->commit();
        } catch (\Throwable $ex) {
            if ($pdo->inTransaction()) {
                $pdo->rollBack();
            }
            if ($ex instanceof PDOException && (int) ($ex->errorInfo[1] ?? 0) === 1062) {
                Resposta::erro('ordem', 409);
            }
            throw $ex;
        }
        Resposta::ok(['n' => $l['e']['n'], 'id' => $l['id']]);
    }

    /**
     * POST docs/convite {espaco, n, segredo}: quem tem o link (ainda sem ser membro) vê o que precisa para entrar: a
     * entrada do dono e a do convite (assinadas: o app confere), a última da lista (`ultimo: {n, id}`, para assinar o
     * `aceita` em seguida) e o nome da conta dona. O convite que não existe, já usado, cancelado, vencido ou com o segredo
     * errado: `convite` 404 (tudo igual; o espaço que não existe também).
     */
    public static function verConvite(): void
    {
        $conta = self::conta();
        $j = Entrada::json();
        $nome = $j['espaco'] ?? null;
        if (!is_string($nome) || preg_match('/^[A-Za-z0-9_-]{8,64}$/D', $nome) !== 1 || !self::inteiro($j['n'] ?? null, 2, self::ENTRADAS_MAXIMO)) {
            Resposta::erro('dados');
        }
        $segredo = Cripto::b64u($j['segredo'] ?? null, 32);
        $e = Banco::linha('SELECT id, dono_conta FROM doc_espacos WHERE nome = :n', ['n' => $nome]);
        if ($segredo === null || $e === null) {
            Resposta::erro('convite', 404);
        }
        [$s, $linhas] = self::guardado((int) $e['id'], $nome);
        $c = $s['convites'][$j['n']] ?? null;
        if ($c === null || $c['usado'] !== null || $c['cancelado'] || self::agoraMs() > $c['ate'] || !hash_equals($c['codigo'], Cripto::paraB64u(hash('sha256', $segredo, true)))) {
            Resposta::erro('convite', 404);
        }
        $ja = Banco::valor('SELECT papel FROM doc_membros WHERE espaco_id = :e AND conta_id = :c', ['e' => (int) $e['id'], 'c' => $conta]);
        Resposta::ok([
            'dono' => json_decode((string) $linhas[0]['entrada'], true),
            'convite' => json_decode((string) $linhas[$j['n'] - 1]['entrada'], true),
            'ultimo' => $s['ultimo'],
            'nome' => (string) Banco::valor('SELECT nome FROM contas WHERE id = :c', ['c' => (int) $e['dono_conta']]),
            'membro' => $ja === null ? null : (string) $ja,
        ]);
    }
}
