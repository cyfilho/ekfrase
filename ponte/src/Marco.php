<?php
// SPDX-License-Identifier: AGPL-3.0-or-later
declare(strict_types=1);

namespace Ekfrase\Ponte;

/**
 * O MARCO DA SAÍDA (X13-6; docs/protocolo/membros/README.md §8 e §9): até onde ia a cadeia de cada aparelho de quem saiu do
 * espaço ou perdeu um capítulo fechado. Uma linha é `[documento, aparelho, seq, prova]`, e o que não está na tabela vale zero.
 * As regras são as do `marco.ts`, do `ramos.ts` e do `membros.ts` do packages/sincronia; os casos congelados passam pelos dois.
 *
 * O que é só da ponte: dizer a quem assina um marco o que ela tem a mais (`atraso`) e tirar o que passa do marco que vale
 * (`tirarOQuePassa`). `$s` é o estado do `Membros::aplicar`.
 */
final class Marco
{
    /** O maior número de linhas de um marco e o maior `seq` numa delas. */
    public const LINHAS = 8192;
    public const SEQ = 16777216;
    /** A entrada `marco` pode ser maior do que as outras. */
    public const ENTRADA_BYTES = 1024 * 1024;
    /** O que os marcos de uma lista podem somar: a lista inteira vai a cada pessoa que a pede. */
    public const LISTA_BYTES = 4 * 1024 * 1024;

    // ---------- as regras (as mesmas do packages/sincronia) ----------

    /** Um documento dentro do marco: base64url dos 16 primeiros bytes de SHA-256("ekfrase-marco:" + espaço + ":" + doc). */
    public static function doc(string $espaco, string $doc): string
    {
        return Cripto::paraB64u(substr(hash('sha256', 'ekfrase-marco:' . $espaco . ':' . $doc, true), 0, 16));
    }

    /** As linhas têm a forma certa, em ordem e sem repetir? */
    public static function valido(mixed $x): bool
    {
        if (!is_array($x) || !array_is_list($x) || count($x) > self::LINHAS) {
            return false;
        }
        $antes = '';
        foreach ($x as $l) {
            if (!is_array($l) || !array_is_list($l) || count($l) !== 4) {
                return false;
            }
            [$doc, $aparelho, $seq, $prova] = $l;
            if (!is_string($doc) || preg_match('/^[A-Za-z0-9_-]{22}$/D', $doc) !== 1 || !Cripto::enderecoValido($aparelho)
                || !is_int($seq) || $seq < 1 || $seq > self::SEQ || !is_string($prova) || preg_match('/^[0-9a-f]{16}$/D', $prova) !== 1) {
                return false;
            }
            $chave = $doc . ':' . $aparelho;
            if (strcmp($chave, $antes) <= 0) {
                return false;
            }
            $antes = $chave;
        }
        return true;
    }

    /** @return array<string, array{int, string}> `<documento>:<aparelho>` → [seq, prova] */
    public static function tabela(array $linhas): array
    {
        $t = [];
        foreach ($linhas as [$doc, $aparelho, $seq, $prova]) {
            $t[$doc . ':' . $aparelho] = [$seq, $prova];
        }
        return $t;
    }

    /** Quem está fora e os capítulos fechados que ainda não têm marco. @return array{pessoas: list<string>, capitulos: list<string>} */
    public static function falta(array $s): array
    {
        $pessoas = array_filter(array_keys($s['saidas']), static fn (string $p): bool => !isset($s['marcoDe'][$p]) && !isset($s['membros'][$p]));
        $capitulos = array_filter($s['fechados'], static fn (string $tag): bool => !isset($s['marcoDoCapitulo'][$tag]));
        sort($pessoas, SORT_STRING);
        sort($capitulos, SORT_STRING);
        return ['pessoas' => $pessoas, 'capitulos' => $capitulos];
    }

    /** O próximo marco tem de contar as cadeias desta pessoa neste documento? */
    public static function conta(array $s, array $falta, string $pessoa, string $doc): bool
    {
        if ($pessoa === $s['dono']) {
            return false;
        }
        if (in_array($pessoa, $falta['pessoas'], true)) {
            return true;
        }
        $escopo = $s['v'] === 2 ? Docs::escopoDoDoc($doc) : null;
        return $escopo !== null && in_array($escopo, $falta['capitulos'], true);
    }

    /** Quem tem este papel e estes escopos tem acesso ao capítulo fechado `$tag`? */
    public static function veFechado(string $papel, ?array $escopos, string $tag): bool
    {
        return $papel === 'admin' || in_array($tag, $escopos ?? [], true);
    }

    /** Até onde vale o que um aparelho desta pessoa escreveu no documento: [seq, prova], ou `null` = não há limite. */
    public static function limite(array $s, string $pessoa, string $aparelho, string $doc): ?array
    {
        if ($pessoa === $s['dono']) {
            return null;
        }
        $m = $s['membros'][$pessoa] ?? null;
        $tabela = $m === null ? ($s['marcoDe'][$pessoa] ?? null) : null;
        if ($tabela === null && $s['v'] === 2) {
            $quem = $m ?? (isset($s['saidas'][$pessoa]) ? ['papel' => $s['saidas'][$pessoa], 'escopos' => $s['escoposDeQuemSaiu'][$pessoa] ?? null] : null);
            $escopo = Docs::escopoDoDoc($doc);
            $doCapitulo = $escopo === null ? null : ($s['marcoDoCapitulo'][$escopo] ?? null);
            if ($doCapitulo !== null && $quem !== null && !self::veFechado($quem['papel'], $quem['escopos'], $escopo)) {
                $tabela = $doCapitulo;
            }
        }
        return $tabela === null ? null : ($tabela[self::doc($s['espaco'], $doc) . ':' . $aparelho] ?? [0, '']);
    }

    /**
     * Quantas das entradas que chegaram de uma vez valem aqui (membros §9.4; o `quantasValem` do `packages/sincronia`). A data de quem
     * aceita um convite é a que essa pessoa escreveu: se o convite já venceu, a pessoa dona ou um administrador de antes da entrada
     * responde por ela (num convite de administrador, só a dona), por uma entrada posterior ou por ser quem traz a lista (`$traz`).
     * @param list<array{e: array, autor: string, antes: ?array}> $passos cada entrada, quem a assinou e a lista de antes dela
     */
    public static function quantasValem(array $passos, int $agora, ?string $traz): int
    {
        foreach ($passos as $i => ['e' => $e, 'antes' => $antes]) {
            $c = $e['acao'] === 'aceita' ? ($antes['convites'][$e['alvo']] ?? null) : null;
            if ($c === null || $agora <= $c['ate']) {
                continue;
            }
            $responde = static fn (?string $p): bool => $p === $antes['dono'] || ($c['papel'] !== 'admin' && ($antes['membros'][$p ?? '']['papel'] ?? null) === 'admin');
            if (!$responde($traz) && array_filter(array_slice($passos, $i + 1), static fn (array $x): bool => $responde($x['autor'])) === []) {
                return $i;
            }
        }
        return count($passos);
    }

    /** O id de uma entrada como veio; `null` = não é uma entrada. */
    private static function idDe(mixed $e): ?string
    {
        $c = is_array($e) ? Cripto::canonico($e) : null;
        return $c === null ? null : Cripto::paraB64u(hash('sha256', $c, true));
    }

    /**
     * Qual das duas listas do mesmo espaço fica (`a`, `b` ou `igual`) e quantas entradas têm em comum: a maior, quando uma é o
     * começo da outra; senão o ramo com uma entrada do dono, depois o com uma de quem cuida da lista; no empate, a força da
     * primeira entrada diferente, e por fim o menor id. `null` = uma delas não se lê.
     * @return array{fica: string, comum: int}|null
     */
    public static function escolherRamo(array $a, array $b): ?array
    {
        $menor = min(count($a), count($b), Membros::ENTRADAS_MAXIMO);
        for ($comum = 0; $comum < $menor; $comum++) {
            $ia = self::idDe($a[$comum]);
            $ib = self::idDe($b[$comum]);
            if ($ia === null || $ib === null) {
                return null;
            }
            if ($ia !== $ib) {
                break;
            }
        }
        if ($comum === count($a) || $comum === count($b)) {
            return ['fica' => count($a) === count($b) ? 'igual' : (count($a) > count($b) ? 'a' : 'b'), 'comum' => $comum];
        }
        $pessoa = static fn (mixed $e): ?string => is_array($e) && is_array($e['certificado'] ?? null) ? (Cripto::publicas($e['certificado']['pessoa'] ?? null)['endereco'] ?? null) : null;
        $dono = $pessoa($a[0]);
        $forca = static fn (mixed $e): int => $pessoa($e) === $dono ? 2 : (is_array($e) && in_array($e['acao'] ?? null, ['aceita', 'sair'], true) ? 0 : 1);
        $maisForte = static fn (array $l): int => max(array_map($forca, array_slice($l, $comum)));
        $vantagem = ($maisForte($a) - $maisForte($b)) ?: (($forca($a[$comum]) - $forca($b[$comum])) ?: (strcmp($ia, $ib) < 0 ? 1 : -1));
        return ['fica' => $vantagem > 0 ? 'a' : 'b', 'comum' => $comum];
    }

    // ---------- o que está no banco ----------

    /**
     * As cadeias do espaço, de aparelhos que a ponte sabe de quem são. `seq` = o maior até o teto de uma linha (0 = todos
     * passam dele).
     * @return list<array{doc: string, aparelho: string, pessoa: string, seq: int}>
     */
    private static function cadeias(int $e): array
    {
        $linhas = Banco::linhas(
            'SELECT t.doc, t.aparelho, a.pessoa, MAX(IF(t.aseq <= ' . self::SEQ . ', t.aseq, 0)) AS seq
               FROM (SELECT doc, aparelho, aseq FROM doc_envelopes WHERE espaco_id = :e UNION ALL SELECT doc, aparelho, aseq FROM doc_bases WHERE espaco_id = :e2) t
               JOIN id_aparelhos a ON a.endereco = t.aparelho GROUP BY t.doc, t.aparelho, a.pessoa',
            ['e' => $e, 'e2' => $e]
        );
        return array_map(static fn (array $l): array => ['doc' => (string) $l['doc'], 'aparelho' => (string) $l['aparelho'], 'pessoa' => (string) $l['pessoa'], 'seq' => (int) $l['seq']], $linhas);
    }

    /**
     * O que a ponte tem além de um marco novo, nas cadeias que ele conta (`$s` = o estado antes dele). Quem o assinou ainda não
     * viu isso, e assinado assim o marco apagaria o que a pessoa escreveu antes de sair. Um marco que já leva o máximo de linhas
     * entra como está, senão quem enchesse o espaço antes de sair impediria para sempre que fosse assinado.
     * @return list<array{string, string, int, string}>
     */
    public static function atraso(int $e, array $s, array $marco): array
    {
        if (count($marco) >= self::LINHAS) {
            return [];
        }
        $falta = self::falta($s);
        $tem = self::tabela($marco);
        $mais = [];
        foreach (self::cadeias($e) as $c) {
            if ($c['seq'] === 0 || !self::conta($s, $falta, $c['pessoa'], $c['doc'])) {
                continue;
            }
            $doc = self::doc($s['espaco'], $c['doc']);
            $chave = $doc . ':' . $c['aparelho'];
            if ($c['seq'] <= ($tem[$chave][0] ?? 0)) {
                continue;
            }
            $p = ['e' => $e, 'd' => $c['doc'], 'a' => $c['aparelho'], 's' => $c['seq']];
            $id = Banco::valor('SELECT id FROM doc_envelopes WHERE espaco_id = :e AND doc = :d AND aparelho = :a AND aseq = :s', $p)
                ?? Banco::valor('SELECT id FROM doc_bases WHERE espaco_id = :e AND doc = :d AND aparelho = :a AND aseq = :s', $p);
            $mais[$chave] = [$doc, $c['aparelho'], $c['seq'], Ciclo::provaDe((string) $id)];
        }
        if (count($mais) > self::LINHAS) {
            uksort($mais, static fn (string $a, string $b): int => ($mais[$b][2] <=> $mais[$a][2]) ?: strcmp($a, $b));
            $mais = array_slice($mais, 0, self::LINHAS, true);
        }
        ksort($mais, SORT_STRING);
        return array_values($mais);
    }

    /** Tira da nuvem o que passa dos marcos que valem na lista, com o espaço travado; o espaço que ocupava volta à cota. */
    public static function tirarOQuePassa(int $e, array $s): void
    {
        $sai = 0;
        foreach (self::cadeias($e) as $c) {
            $limite = self::limite($s, $c['pessoa'], $c['aparelho'], $c['doc']);
            if ($limite !== null) {
                $sai += Ciclo::tirarAlem($e, $c['doc'], $c['aparelho'], $limite);
            }
        }
        if ($sai > 0) {
            Banco::executar('UPDATE doc_espacos SET bytes = IF(bytes > :s, bytes - :s2, 0) WHERE id = :e', ['s' => $sai, 's2' => $sai, 'e' => $e]);
        }
    }
}
