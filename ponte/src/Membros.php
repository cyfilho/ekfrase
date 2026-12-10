<?php
// SPDX-License-Identifier: AGPL-3.0-or-later

declare(strict_types=1);

namespace Ekfrase\Ponte;

use PDOException;

/**
 * A LISTA DE MEMBROS DE UM ESPAÇO (X6b v1; X9 v2, ponte 0.22.0; `docs/protocolo/membros/README.md`). O registro assinado
 * que só cresce: cada entrada é um JSON canônico assinado por um aparelho (contexto `membros-espaco`), numerado e preso
 * à anterior pelo SHA-256. A ponte guarda em ordem, confere tudo o que o app confere (`lerRegistro` do
 * `packages/sincronia`) e mais o que só ela sabe: o aparelho que assina é da conta que manda, sem revogação nem "tirar",
 * e o convite ainda vale pelo relógio dela. Depois, segue a lista em `doc_membros` (papel e `escopos` de cada conta) e
 * `doc_espacos.escopos_fechados` (tags `cap:<tag>` fechadas na `v: 2`).
 *
 * Rotas: `GET docs/membros?espaco=`, `POST docs/membros {espaco, entrada}` e `POST docs/convite {espaco, n, segredo}`.
 */
final class Membros
{
    public const CONTEXTO = 'membros-espaco';
    public const ENTRADAS_MAXIMO = 1000;
    public const ENTREGAS_MAXIMO = 200;
    public const ESCOPOS_MAXIMO = 100;
    public const ENTRADA_BYTES = 64 * 1024;
    private const EPOCAS_POR_GERACAO = 1048576;
    private const CAMPOS_V1 = ['v', 'espaco', 'n', 'anterior', 'quando', 'certificado', 'acao', 'pessoa', 'papel', 'sal', 'epoca', 'codigo', 'ate', 'alvo', 'segredo', 'chaves', 'assinatura'];
    private const CAMPOS_V2 = ['v', 'espaco', 'n', 'anterior', 'quando', 'certificado', 'acao', 'pessoa', 'papel', 'escopos', 'escopo', 'fechado', 'sal', 'epoca', 'codigo', 'ate', 'alvo', 'segredo', 'chaves', 'assinatura'];
    private const USA_V1 = [
        'dono' => ['pessoa', 'papel', 'sal', 'epoca'],
        'convite' => ['papel', 'codigo', 'ate'],
        'cancela' => ['alvo'],
        'aceita' => ['pessoa', 'papel', 'alvo', 'segredo', 'chaves'],
        'papel' => ['pessoa', 'papel', 'chaves'],
        'sai' => ['pessoa', 'epoca', 'chaves'],
        'epoca' => ['epoca', 'chaves'],
    ];
    private const USA_V2 = [
        'dono' => ['pessoa', 'papel', 'sal', 'epoca'],
        'convite' => ['papel', 'escopos', 'codigo', 'ate'],
        'cancela' => ['alvo'],
        'aceita' => ['pessoa', 'papel', 'escopos', 'alvo', 'segredo', 'chaves'],
        'papel' => ['pessoa', 'papel', 'escopos', 'chaves'],
        'sai' => ['pessoa', 'epoca', 'chaves'],
        'sair' => ['pessoa'],
        'epoca' => ['epoca', 'chaves'],
        'escopo' => ['escopo', 'fechado', 'epoca', 'chaves'],
    ];
    private const CONVIDA_V1 = ['editor', 'leitor'];
    private const CONVIDA_V2 = ['editor', 'escritor', 'comentador', 'leitor'];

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

    private static function escopoDeChaveValido(mixed $x): bool
    {
        return is_string($x) && preg_match('/^(?:abertos|capa|plan|cap:[0-9a-f]{16})$/D', $x) === 1;
    }

    private static function escoposValidos(mixed $x): bool
    {
        if (!is_array($x) || $x === [] || !array_is_list($x) || count($x) > self::ESCOPOS_MAXIMO) {
            return false;
        }
        $vistos = [];
        foreach ($x as $s) {
            // RA-1/B4: só `*`, `capa`, `plan` e `cap:<tag>`, a tag com 16 hex (RA-1/B3)
            if (!is_string($s) || preg_match('/^(?:\*|capa|plan|cap:[0-9a-f]{16})$/D', $s) !== 1 || isset($vistos[$s])) {
                return false;
            }
            $vistos[$s] = true;
        }
        return true;
    }

    private static function entrega(mixed $x, int $v): bool
    {
        $campos = $v === 2 ? ['para', 'escopo', 'epoca', 'geracao', 'caixa'] : ['para', 'epoca', 'geracao', 'caixa'];
        $minEpoca = $v === 2 ? self::EPOCAS_POR_GERACAO : 0;
        return Cripto::soEstes($x, $campos)
            && Cripto::enderecoValido($x['para'])
            && ($v !== 2 || self::escopoDeChaveValido($x['escopo']))
            && self::inteiro($x['epoca'], $minEpoca, 0xffffffff)
            && self::geracaoDaEpoca($x['epoca']) !== null
            && self::inteiro($x['geracao'], 1, 1000000)
            && is_string($x['caixa']) && strlen($x['caixa']) <= 256 && Cripto::b64u($x['caixa']) !== null;
    }

    private static function podeReceberChave(string $escopoDaChave, array $escoposDoMembro, array $fechados): bool
    {
        if ($escopoDaChave === 'abertos') {
            return in_array('*', $escoposDoMembro, true);
        }
        return Docs::temAcessoAoEscopo($escopoDaChave, $escoposDoMembro, $fechados);
    }

    /**
     * Lê uma entrada (a forma, o certificado e, com `$assinatura`, a assinatura). Devolve `{e, autor, aparelho, id,
     * pessoa}` ou o erro (`formato`, `certificado`, `assinatura`).
     */
    public static function ler(mixed $x, bool $assinatura = true): array|string
    {
        if (!is_array($x) || !isset($x['v']) || ($x['v'] !== 1 && $x['v'] !== 2)) {
            return 'formato';
        }
        $v = $x['v'];
        $usaTabela = $v === 2 ? self::USA_V2 : self::USA_V1;
        if (!Cripto::soEstes($x, $v === 2 ? self::CAMPOS_V2 : self::CAMPOS_V1) || !is_string($x['acao']) || !isset($usaTabela[$x['acao']])) {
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
        $papeisValidos = $v === 2 ? ['dono', 'editor', 'escritor', 'comentador', 'leitor'] : ['dono', 'editor', 'leitor'];
        if (($x['pessoa'] !== null && $pessoa === null)
            || ($x['papel'] !== null && !in_array($x['papel'], $papeisValidos, true))
            || ($x['sal'] !== null && Cripto::b64u($x['sal'], 16) === null)
            || ($x['epoca'] !== null && (!self::inteiro($x['epoca'], 0, 0xffffffff) || self::geracaoDaEpoca($x['epoca']) === null))
            || ($x['codigo'] !== null && Cripto::b64u($x['codigo'], 32) === null)
            || ($x['segredo'] !== null && Cripto::b64u($x['segredo'], 32) === null)
            || ($x['ate'] !== null && !self::inteiro($x['ate'], 0, 9007199254740991))
            || ($x['alvo'] !== null && !self::inteiro($x['alvo'], 1, self::ENTRADAS_MAXIMO))) {
            return 'formato';
        }
        if ($v === 2) {
            if (($x['escopos'] !== null && !self::escoposValidos($x['escopos']))
                || ($x['escopo'] !== null && (!is_string($x['escopo']) || preg_match('/^cap:[0-9a-f]{16}$/D', $x['escopo']) !== 1))
                || ($x['fechado'] !== null && !is_bool($x['fechado']))) {
                return 'formato';
            }
        }
        if (!is_array($x['chaves']) || ($x['chaves'] !== [] && !array_is_list($x['chaves'])) || count($x['chaves']) > self::ENTREGAS_MAXIMO) {
            return 'formato';
        }
        foreach ($x['chaves'] as $c) {
            if (!self::entrega($c, $v)) {
                return 'formato';
            }
        }
        $usa = $usaTabela[$acao];
        $opcionais = $v === 2
            ? ['pessoa', 'papel', 'escopos', 'escopo', 'fechado', 'sal', 'epoca', 'codigo', 'ate', 'alvo', 'segredo']
            : ['pessoa', 'papel', 'sal', 'epoca', 'codigo', 'ate', 'alvo', 'segredo'];
        foreach ($opcionais as $c) {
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
     * Aplica uma entrada lida ao estado (as regras da especificação §3 e §6; as mesmas do `packages/sincronia`). `$agora` =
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
            if ($e['v'] === 2 && $e['epoca'] < self::EPOCAS_POR_GERACAO) {
                return 'regra';
            }
            return [
                'v' => $e['v'],
                'dono' => $autor,
                'sal' => $e['sal'],
                'membros' => [],
                'saidas' => [],
                'epocas' => [$e['epoca']],
                'fechados' => [],
                'convites' => [],
                'ultimo' => ['n' => 1, 'id' => $l['id']],
            ];
        }
        if ($e['n'] !== $s['ultimo']['n'] + 1 || $e['anterior'] !== $s['ultimo']['id']) {
            return 'ordem';
        }
        if ($e['v'] !== $s['v']) {
            return 'regra';
        }
        $v = $e['v'];
        $doDono = $autor === $s['dono'];
        $alvo = $l['pessoa'];
        $atual = end($s['epocas']);
        $convida = $v === 2 ? self::CONVIDA_V2 : self::CONVIDA_V1;
        $chavesPara = static function (callable $pode, ?int $epoca = null) use ($e): bool {
            foreach ($e['chaves'] as $c) {
                if (!$pode($c['para'], $c) || ($epoca !== null && $c['epoca'] !== $epoca)) {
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
                if (!in_array($e['papel'], $convida, true)) {
                    return 'regra';
                }
                $s['convites'][$e['n']] = [
                    'papel' => $e['papel'],
                    'escopos' => $v === 2 ? $e['escopos'] : null,
                    'codigo' => $e['codigo'],
                    'ate' => $e['ate'],
                    'usado' => null,
                    'cancelado' => false,
                ];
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
                if ($alvo === $s['dono'] || isset($s['membros'][$alvo]) || $e['papel'] !== $c['papel']) {
                    return 'regra';
                }
                if ($v === 2) {
                    $escopos = $e['escopos'];
                    if ($escopos !== $c['escopos']) {
                        return 'regra';
                    }
                    $fechados = $s['fechados'];
                    if (!$chavesPara(static fn (string $p, array $ch) => $p === $alvo && self::podeReceberChave($ch['escopo'], $escopos, $fechados))) {
                        return 'regra';
                    }
                } elseif (!$chavesPara(static fn (string $p) => $p === $alvo)) {
                    return 'regra';
                }
                $s['convites'][$e['alvo']]['usado'] = $alvo;
                $s['membros'][$alvo] = ['papel' => $c['papel'], 'escopos' => $v === 2 ? $e['escopos'] : null];
                break;
            case 'papel':
                if (!$doDono) {
                    return 'quem';
                }
                if ($alvo === null || !isset($s['membros'][$alvo]) || !in_array($e['papel'], $convida, true)) {
                    return 'regra';
                }
                if ($v === 2) {
                    $escopos = $e['escopos'];
                    $fechados = $s['fechados'];
                    if (!$chavesPara(static fn (string $p, array $ch) => $p === $alvo && self::podeReceberChave($ch['escopo'], $escopos, $fechados))) {
                        return 'regra';
                    }
                } elseif (!$chavesPara(static fn (string $p) => $p === $alvo)) {
                    return 'regra';
                }
                $s['membros'][$alvo] = ['papel' => $e['papel'], 'escopos' => $v === 2 ? $e['escopos'] : null];
                break;
            case 'sai':
                if (!$doDono) {
                    return 'quem';
                }
                if ($alvo === null || !isset($s['membros'][$alvo]) || $e['epoca'] <= $atual) {
                    return 'regra';
                }
                $membros = $s['membros'];
                $fechados = $s['fechados'];
                if ($v === 2) {
                    if (!$chavesPara(static fn (string $p, array $ch) => $p !== $alvo && isset($membros[$p]) && self::podeReceberChave($ch['escopo'], $membros[$p]['escopos'], $fechados), $e['epoca'])) {
                        return 'regra';
                    }
                } elseif (!$chavesPara(static fn (string $p) => $p !== $alvo && isset($membros[$p]), $e['epoca'])) {
                    return 'regra';
                }
                $s['saidas'][$alvo] = $s['membros'][$alvo]['papel'];
                unset($s['membros'][$alvo]);
                $s['epocas'][] = $e['epoca'];
                break;
            case 'sair':
                if ($alvo !== $autor) {
                    return 'quem';
                }
                if ($alvo === null || $alvo === $s['dono'] || !isset($s['membros'][$alvo])) {
                    return 'regra';
                }
                $s['saidas'][$alvo] = $s['membros'][$alvo]['papel'];
                unset($s['membros'][$alvo]);
                break;
            case 'epoca':
                if (!$doDono) {
                    return 'quem';
                }
                $membros = $s['membros'];
                $fechados = $s['fechados'];
                if ($e['epoca'] <= $atual) {
                    return 'regra';
                }
                if ($v === 2) {
                    if (!$chavesPara(static fn (string $p, array $ch) => isset($membros[$p]) && self::podeReceberChave($ch['escopo'], $membros[$p]['escopos'], $fechados), $e['epoca'])) {
                        return 'regra';
                    }
                } elseif (!$chavesPara(static fn (string $p) => isset($membros[$p]), $e['epoca'])) {
                    return 'regra';
                }
                $s['epocas'][] = $e['epoca'];
                break;
            case 'escopo':
                if (!$doDono) {
                    return 'quem';
                }
                if ($v !== 2 || $e['epoca'] <= $atual) {
                    return 'regra';
                }
                $tag = $e['escopo'];
                $fechado = $e['fechado'];
                $membros = $s['membros'];
                if (!$chavesPara(static function (string $p, array $ch) use ($tag, $fechado, $membros): bool {
                    if ($ch['escopo'] !== $tag || !isset($membros[$p])) {
                        return false;
                    }
                    $esc = $membros[$p]['escopos'];
                    return $fechado ? in_array($tag, $esc, true) : (in_array('*', $esc, true) || in_array($tag, $esc, true));
                }, $e['epoca'])) {
                    return 'regra';
                }
                if ($fechado) {
                    if (!in_array($tag, $s['fechados'], true)) {
                        $s['fechados'][] = $tag;
                    }
                } else {
                    $s['fechados'] = array_values(array_filter($s['fechados'], static fn (string $x) => $x !== $tag));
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

    /** O espaço pelo nome: `{id, dono, papel, nome}` (o papel desta conta, ou `null`); não existe: 404 `espaco`. */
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

    private static function limparPresencaInvisivel(int $espaco, int $conta, string $papel, ?array $escopos, array $fechados): void
    {
        $aparelhos = 'SELECT endereco FROM id_aparelhos WHERE conta_id = :c';
        foreach (Banco::linhas("SELECT DISTINCT doc FROM doc_presenca WHERE espaco_id = :e AND aparelho IN ($aparelhos)", ['e' => $espaco, 'c' => $conta]) as $pr) {
            $docPr = (string) $pr['doc'];
            if (!Docs::podeVerDoc($docPr, $papel, $escopos, $fechados)) {
                Banco::executar("DELETE FROM doc_presenca WHERE espaco_id = :e AND doc = :d AND aparelho IN ($aparelhos)", ['e' => $espaco, 'd' => $docPr, 'c' => $conta]);
            }
        }
    }

    // ---------- as rotas ----------

    /**
     * GET docs/membros?espaco=: só os membros. `{registro, aparelhos, declaracoes, nomes, papel}`.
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
     * POST docs/membros {espaco, entrada}: a entrada seguinte da lista.
     * - `aceita`: só quem ainda não é membro (`$esp['papel'] === null`);
     * - `sair`: só um membro não dono (`$esp['papel'] !== null && $esp['dono'] !== $conta`);
     * - demais ações: só a conta dona (`$esp['dono'] === $conta`).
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
        $permitido = match ($acao) {
            'aceita' => $esp['papel'] === null,
            'sair' => $esp['papel'] !== null && $esp['dono'] !== $conta,
            default => $esp['dono'] === $conta,
        };
        if (!$permitido) {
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
            if ($l['e']['n'] === 1) {
                // a versão da lista (RA-1/B2): só na 1 os escopos `NULL` de `doc_membros` valem acesso amplo
                Banco::executar('UPDATE doc_espacos SET lista_v = :v WHERE id = :e', ['v' => $l['e']['v'], 'e' => $esp['id']]);
            }
            // a lista manda no papel, nos escopos e nos capítulos fechados do espaço
            $escoposJson = ($l['e']['v'] === 2 && isset($l['e']['escopos']))
                ? json_encode(array_values($l['e']['escopos']), JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE)
                : null;
            if ($acao === 'aceita') {
                Banco::executar(
                    'INSERT INTO doc_membros (espaco_id, conta_id, papel, escopos) VALUES (:e, :c, :p, :s) ON DUPLICATE KEY UPDATE papel = VALUES(papel), escopos = VALUES(escopos)',
                    ['e' => $esp['id'], 'c' => $conta, 'p' => $l['e']['papel'], 's' => $escoposJson]
                );
            } elseif ($acao === 'papel' || $acao === 'sai') {
                $c = self::contaDaPessoa((string) $l['pessoa']);
                if ($c !== null && $c !== $esp['dono']) {
                    if ($acao === 'papel') {
                        Banco::executar('UPDATE doc_membros SET papel = :p, escopos = :s WHERE espaco_id = :e AND conta_id = :c', ['p' => $l['e']['papel'], 's' => $escoposJson, 'e' => $esp['id'], 'c' => $c]);
                        if ($l['e']['v'] === 2) {
                            self::limparPresencaInvisivel($esp['id'], $c, $l['e']['papel'], $l['e']['escopos'], $novo['fechados']);
                        }
                    } else {
                        Banco::executar('DELETE FROM doc_membros WHERE espaco_id = :e AND conta_id = :c', ['e' => $esp['id'], 'c' => $c]);
                        Banco::executar('DELETE FROM doc_presenca WHERE espaco_id = :e AND aparelho IN (SELECT endereco FROM id_aparelhos WHERE conta_id = :c)', ['e' => $esp['id'], 'c' => $c]);
                    }
                }
            } elseif ($acao === 'sair') {
                if ($conta !== $esp['dono']) {
                    Banco::executar('DELETE FROM doc_membros WHERE espaco_id = :e AND conta_id = :c', ['e' => $esp['id'], 'c' => $conta]);
                    Banco::executar('DELETE FROM doc_presenca WHERE espaco_id = :e AND aparelho IN (SELECT endereco FROM id_aparelhos WHERE conta_id = :c)', ['e' => $esp['id'], 'c' => $conta]);
                }
            } elseif ($acao === 'escopo') {
                $fechados = array_values($novo['fechados']);
                sort($fechados, SORT_STRING);
                Banco::executar(
                    'UPDATE doc_espacos SET escopos_fechados = :f WHERE id = :e',
                    ['f' => $fechados === [] ? null : json_encode($fechados, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE), 'e' => $esp['id']]
                );
                if ($l['e']['fechado'] === true) {
                    foreach (Banco::linhas('SELECT conta_id, papel, escopos FROM doc_membros WHERE espaco_id = :e AND conta_id <> :d', ['e' => $esp['id'], 'd' => $esp['dono']]) as $m) {
                        self::limparPresencaInvisivel($esp['id'], (int) $m['conta_id'], (string) $m['papel'], Docs::escoposDoMembro(2, $m['escopos']), $fechados);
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
     * POST docs/convite {espaco, n, segredo}: quem tem o link (ainda sem ser membro) vê o que precisa para entrar.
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
