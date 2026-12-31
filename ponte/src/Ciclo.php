<?php
// SPDX-License-Identifier: AGPL-3.0-or-later
declare(strict_types=1);

namespace Ekfrase\Ponte;

/**
 * O CICLO DE VIDA DOS DOCUMENTOS NA NUVEM (AP-2; docs/protocolo/ciclo/ §8): o que a ponte faz com o fim, a volta e o
 * ciente que os aparelhos assinam. Ela não abre nada: lê o cabeçalho, a parte em claro e a assinatura.
 *
 * - Guarda os fins e as voltas em qualquer ordem e calcula o que vale (`doc_fins.estado`).
 * - Com um fim valendo, só entra o que o retrato dele já conhecia; o resto é recusado com `fim` e o id dele.
 * - 48 h depois de recebido, o fim fica definitivo: o conteúdo sai, menos os órfãos (o que alguém escreveu sem que quem
 *   apagou visse), que esperam o ciente do aparelho que os escreveu.
 * - A lápide (o fim e os cientes) sai quando todo aparelho ativo de quem pode escrever respondeu.
 *
 * Quem chama com o espaço travado é o `Docs`. O relógio é o do banco. `$r` é sempre o documento reservado do espaço
 * (`_espaco.<nome>`), cujo fim vale para todos os documentos dele.
 */
final class Ciclo
{
    public const PREFIXO = '_espaco.';
    public const HORAS_NA_LIXEIRA = 48;
    /** De quanto em quanto tempo a faxina olha de novo a lápide que ainda espera alguém. */
    public const REVER_HORAS = 6;
    /** Quantos fins, voltas e cientes um espaço guarda na conta (as linhas ficam depois que o envelope sai). */
    public const POR_ESPACO = 100000;
    /** Com a cota cheia ainda dá para apagar: o pedido que só leva envelopes do ciclo passa dela até isto. */
    public const FOLGA = 2 * 1024 * 1024;
    /** O fim de um espaço inteiro limpa tantos documentos por vez. */
    private const DOCS_POR_VEZ = 100;
    /** Quantos passos da faxina cabem num pedido, e em quantos outros espaços. */
    private const PASSOS = 20;
    private const OUTROS_ESPACOS = 3;

    public const NA_LIXEIRA = 0;
    public const DESFEITO = 1;
    public const DEFINITIVO = 2;
    public const LIMPO = 3;
    public const SAIU = 4;

    private const ESCREVEM = ['dono', 'admin', 'editor', 'escritor'];

    public static function reservado(string $nomeDoEspaco): string
    {
        return self::PREFIXO . $nomeDoEspaco;
    }

    public static function ehReservado(string $doc): bool
    {
        return str_starts_with($doc, self::PREFIXO);
    }

    public static function ehDoCiclo(string $tipo): bool
    {
        return in_array($tipo, ['fim', 'volta', 'ciente'], true);
    }

    /**
     * A condição SQL que esconde o conteúdo do documento que a dona apagou pelo `docs/apagar` de antes: ele ainda está
     * guardado (48 h), mas para os aparelhos já não existe. `$coluna` e `$espaco` são nomes de coluna do código.
     */
    public static function semFimDoServidor(string $coluna, string $espaco): string
    {
        return "NOT EXISTS (SELECT 1 FROM doc_fins z WHERE z.espaco_id = $espaco AND z.doc = $coluna AND z.aparelho = '' AND z.estado IN (0, 2))";
    }

    /** @return array<string, true> os documentos escondidos do espaço (`semFimDoServidor`) */
    public static function escondidos(int $e): array
    {
        $saida = [];
        foreach (Banco::linhas("SELECT doc FROM doc_fins WHERE espaco_id = :e AND aparelho = '' AND estado IN (0, 2)", ['e' => $e]) as $l) {
            $saida[(string) $l['doc']] = true;
        }
        return $saida;
    }

    // ---------- o que entra ----------

    /** O documento (ou o espaço inteiro) tem a marca de apagado? */
    public static function marcado(int $e, string $doc, string $r): bool
    {
        return Banco::valor('SELECT 1 FROM doc_apagados WHERE espaco_id = :e AND doc IN (:d, :r) LIMIT 1', ['e' => $e, 'd' => $doc, 'r' => $r]) !== null;
    }

    /** Há um fim que vale para o documento, na lixeira ou já definitivo? */
    public static function temFimQueVale(int $e, string $doc, string $r): bool
    {
        return self::marcado($e, $doc, $r)
            || Banco::valor('SELECT 1 FROM doc_fins WHERE espaco_id = :e AND doc IN (:d, :r) AND estado IN (0, 2, 3) LIMIT 1', ['e' => $e, 'd' => $doc, 'r' => $r]) !== null;
    }

    /** @return list<array{id:string, doc:string, estado:int}> os fins assinados que valem para o documento, o mais novo no fim */
    private static function valendo(int $e, string $doc, string $r): array
    {
        return array_map(
            static fn (array $l): array => ['id' => (string) $l['id'], 'doc' => (string) $l['doc'], 'estado' => (int) $l['estado']],
            Banco::linhas(
                "SELECT id, doc, estado FROM doc_fins WHERE espaco_id = :e AND doc IN (:d, :r) AND aparelho <> '' AND estado IN (0, 2, 3) ORDER BY recebido_em, id",
                ['e' => $e, 'd' => $doc, 'r' => $r]
            )
        );
    }

    /**
     * A atualização, a base ou a presença de um documento que acabou: `null` = entra; senão a recusa (`fim` com o id, ou
     * `apagado` quando não há um fim assinado para mostrar).
     * @return array{motivo:string, fim?:string}|null
     */
    public static function acabou(int $e, string $r, array $env): ?array
    {
        $fins = self::valendo($e, $env['doc'], $r);
        $marcado = self::marcado($e, $env['doc'], $r);
        if ($fins === []) {
            return $marcado ? ['motivo' => 'apagado'] : null;
        }
        if ($env['tipo'] !== 'presenca' && !$marcado) {
            // o que é de antes do fim e só chegou depois dele: sem isso, restaurar traria um documento com buracos
            foreach ($fins as $f) {
                $v = self::vistos($e, $f['id'], $env['doc'])[$env['aparelho']] ?? null;
                if ($v !== null && ($env['seq'] < $v[0] || ($env['seq'] === $v[0] && self::provaDe($env['id']) === $v[1]))) {
                    return null;
                }
            }
        }
        return ['motivo' => 'fim', 'fim' => $fins[count($fins) - 1]['id']];
    }

    /** O envelope do ciclo já passou por aqui (mesmo que tenha saído com a lápide)? A resposta `repetido`, ou `null`. */
    public static function conhecido(int $e, array $env): ?array
    {
        $p = ['e' => $e, 'i' => $env['id']];
        $estado = Banco::valor('SELECT estado FROM doc_fins WHERE espaco_id = :e AND id = :i', $p);
        // o ciente que chega depois de a lápide sair: ninguém mais o espera, e guardá-lo deixaria um resto para sempre
        $semLapide = $env['tipo'] === 'ciente' && self::lapideSaiu($e, $env);
        if ($estado === null && !$semLapide && Banco::valor('SELECT 1 FROM doc_respostas WHERE espaco_id = :e AND id = :i', $p) === null) {
            return null;
        }
        return ['r' => 'repetido', 'id' => $env['id'], 'seq' => (int) Banco::valor('SELECT seq FROM doc_envelopes WHERE espaco_id = :e AND id = :i', $p)]
            + ($estado !== null && (int) $estado >= self::DEFINITIVO ? ['definitivo' => true] : []);
    }

    /** A lápide do fim que este ciente ou esta volta cita já saiu? */
    private static function lapideSaiu(int $e, array $env): bool
    {
        return Banco::valor('SELECT 1 FROM doc_fins WHERE espaco_id = :e AND id = :i AND doc = :d AND estado = 4', ['e' => $e, 'i' => $env['claro']['fim'], 'd' => $env['doc']]) !== null;
    }

    /** O motivo para um envelope novo do ciclo não entrar (com o espaço travado); `null` = cabe. */
    public static function naoCabe(int $e, string $r, array $env): ?string
    {
        if ($env['tipo'] === 'volta') {
            $estado = Banco::valor('SELECT estado FROM doc_fins WHERE espaco_id = :e AND id = :i AND doc = :d', ['e' => $e, 'i' => $env['claro']['fim'], 'd' => $env['doc']]);
            if (($estado !== null && (int) $estado >= self::DEFINITIVO) || self::marcado($e, $env['doc'], $r)) {
                return 'definitivo';
            }
        }
        $linhas = (int) Banco::valor('SELECT (SELECT COUNT(*) FROM doc_fins WHERE espaco_id = :e) + (SELECT COUNT(*) FROM doc_respostas WHERE espaco_id = :e2)', ['e' => $e, 'e2' => $e]);
        return $linhas >= self::POR_ESPACO ? 'cota' : null;
    }

    /** O envelope do ciclo acabou de entrar em `doc_envelopes` com o `$seq` do servidor: acerta o que vale. */
    public static function entrou(int $e, string $r, array $env, int $seq): void
    {
        $base = ['e' => $e, 'i' => $env['id'], 'd' => $env['doc'], 'a' => $env['aparelho']];
        if ($env['tipo'] === 'fim') {
            $desfeito = Banco::valor('SELECT 1 FROM doc_respostas WHERE espaco_id = :e AND fim = :i AND doc = :d AND tipo = 6 LIMIT 1', ['e' => $e, 'i' => $env['id'], 'd' => $env['doc']]) !== null;
            // o documento que já não está mais aqui (as 48 h de outro fim, ou do docs/apagar, passaram) não volta à lixeira
            $tarde = !$desfeito && self::marcado($e, $env['doc'], $r)
                && Banco::valor("SELECT 1 FROM doc_fins WHERE espaco_id = :e AND doc = :d AND aparelho = '' AND estado = 0 LIMIT 1", ['e' => $e, 'd' => $env['doc']]) === null;
            $vez = $desfeito ? 'NULL' : ($tarde ? 'NOW()' : 'NOW() + INTERVAL ' . self::HORAS_NA_LIXEIRA . ' HOUR');
            Banco::executar(
                "INSERT INTO doc_fins (espaco_id, id, doc, aparelho, estado, vez_em, dito_seq) VALUES (:e, :i, :d, :a, :s, $vez, :q)",
                $base + ['s' => $desfeito ? self::DESFEITO : ($tarde ? self::DEFINITIVO : self::NA_LIXEIRA), 'q' => $tarde ? $seq : null]
            );
            if (!$desfeito) {
                self::tirarPresenca($e, $env['doc'], $r);
            }
            return;
        }
        $fim = $env['claro']['fim'];
        Banco::executar(
            'INSERT INTO doc_respostas (espaco_id, id, doc, tipo, fim, aparelho) VALUES (:e, :i, :d, :t, :f, :a)',
            $base + ['t' => $env['tipo'] === 'volta' ? 6 : 7, 'f' => $fim]
        );
        if ($env['tipo'] === 'volta') {
            Banco::executar('UPDATE doc_fins SET estado = 1, vez_em = NULL WHERE espaco_id = :e AND id = :f AND doc = :d AND estado = 0', ['e' => $e, 'f' => $fim, 'd' => $env['doc']]);
        } else {
            // o ciente pode ser o último que faltava: o órfão e a lápide saem já
            Banco::executar('UPDATE doc_fins SET vez_em = NOW() WHERE espaco_id = :e AND id = :f AND doc = :d AND estado = 3', ['e' => $e, 'f' => $fim, 'd' => $env['doc']]);
        }
    }

    /**
     * O fim feito pelo servidor (o `docs/apagar` de antes, sem assinatura). O retrato dele é a fronteira desta hora: tudo o
     * que a nuvem tem do documento. Nada mais entra nele depois (`apagado`), então não é preciso guardá-lo.
     */
    public static function fimDoServidor(int $e, string $doc): void
    {
        $p = ['e' => $e, 'd' => $doc];
        if (Banco::valor("SELECT 1 FROM doc_fins WHERE espaco_id = :e AND doc = :d AND aparelho = '' AND estado IN (0, 2) LIMIT 1", $p) !== null) {
            return;
        }
        Banco::executar(
            "INSERT INTO doc_fins (espaco_id, id, doc, aparelho, estado, vez_em) VALUES (:e, :i, :d, '', 0, NOW() + INTERVAL " . self::HORAS_NA_LIXEIRA . ' HOUR)',
            $p + ['i' => Cripto::paraB64u(random_bytes(32))]
        );
    }

    /**
     * Os documentos que o fim de um espaço cita têm de ser dele, ou ainda não existir na nuvem. Os que não estão neste
     * espaço são procurados só nos outros espaços de quem é membro daqui: a resposta não diz nada sobre os de estranhos.
     * @param list<string> $docs
     */
    public static function citaDeFora(int $e, array $docs): bool
    {
        foreach (array_chunk($docs, 500) as $parte) {
            $p = ['e' => $e, 'e2' => $e, 'e3' => $e];
            $p1 = $p2 = $p3 = [];
            foreach ($parte as $i => $d) {
                [$p1[], $p2[], $p3[]] = [":a$i", ":b$i", ":c$i"];
                $p += ["a$i" => (string) $d, "b$i" => (string) $d, "c$i" => (string) $d];
            }
            $aqui = [];
            // Semgrep: falso positivo, as listas são nomes de parâmetros feitos aqui (:a0, :a1…); os valores vão à parte
            // nosemgrep: php.lang.security.injection.tainted-sql-string.tainted-sql-string
            $sql = 'SELECT doc FROM doc_envelopes WHERE espaco_id = :e AND doc IN (' . implode(', ', $p1) . ') UNION SELECT doc FROM doc_bases WHERE espaco_id = :e2 AND doc IN (' . implode(', ', $p2)
                . ') UNION SELECT doc FROM doc_apagados WHERE espaco_id = :e3 AND doc IN (' . implode(', ', $p3) . ')';
            foreach (Banco::linhas($sql, $p) as $l) {
                $aqui[(string) $l['doc']] = true;
            }
            $faltam = array_values(array_filter($parte, static fn ($d): bool => !isset($aqui[(string) $d])));
            if ($faltam === []) {
                continue;
            }
            $p = ['e' => $e, 'e2' => $e];
            $nomes = [];
            foreach ($faltam as $i => $d) {
                $nomes[] = ":d$i";
                $p["d$i"] = (string) $d;
            }
            // Semgrep: falso positivo, a lista é de nomes de parâmetros feitos aqui (:d0, :d1…)
            // nosemgrep: php.lang.security.injection.tainted-sql-string.tainted-sql-string
            $sql = 'SELECT 1 FROM (SELECT DISTINCT o.espaco_id FROM doc_membros m JOIN doc_membros o ON o.conta_id = m.conta_id AND o.espaco_id <> :e2 WHERE m.espaco_id = :e) t
                JOIN doc_envelopes v ON v.espaco_id = t.espaco_id AND v.doc IN (' . implode(', ', $nomes) . ') LIMIT 1';
            if (Banco::valor($sql, $p) !== null) {
                return true;
            }
        }
        return false;
    }

    /** O aparelho pode mandar este envelope do ciclo (§3)? Vale o papel de AGORA, não o da época do envelope. */
    public static function pode(array $esp, array $env, array $a): bool
    {
        $r = self::reservado($esp['nome']);
        $doEspaco = $env['doc'] === $r;
        $escreve = $doEspaco ? in_array($a['papel'], self::ESCREVEM, true) : Docs::podeEscreverDoc($env['doc'], $a['papel'], $a['escopos'], $esp['fechados']);
        if ($env['tipo'] !== 'ciente') {
            // na lista v: 1 (o Maker) o documento é o espaço todo: um editor não o encerra (AP-6)
            // o comentador escreve nos comentários, mas não os apaga
            return $doEspaco || ($esp['lista_v'] ?? null) === 1 ? $a['papel'] === 'dono' : $escreve && $a['papel'] !== 'comentador';
        }
        if ($escreve || self::lapideSaiu($esp['id'], $env)) {
            return true;
        }
        // quem já não escreve ainda diz que tratou o que era dele (quem foi coautor e hoje só lê)
        $p = ['e' => $esp['id'], 'a' => $env['aparelho'], 'e2' => $esp['id'], 'a2' => $env['aparelho']] + ($doEspaco ? [] : ['d' => $env['doc'], 'd2' => $env['doc']]);
        $sql = $doEspaco
            ? 'SELECT 1 FROM doc_envelopes WHERE espaco_id = :e AND aparelho = :a UNION SELECT 1 FROM doc_bases WHERE espaco_id = :e2 AND aparelho = :a2 LIMIT 1'
            : 'SELECT 1 FROM doc_envelopes WHERE espaco_id = :e AND aparelho = :a AND doc = :d UNION SELECT 1 FROM doc_bases WHERE espaco_id = :e2 AND aparelho = :a2 AND doc = :d2 LIMIT 1';
        if (Banco::valor($sql, $p) !== null) {
            return true;
        }
        // o conteúdo já pode ter saído: o retrato do fim diz de quem ele era
        $claro = self::claroDoFim($esp['id'], $env['claro']['fim']);
        foreach ($claro === null ? [] : ($claro['documentos'] ?? [$claro['vistos']]) as $vistos) {
            if (isset($vistos[$env['aparelho']])) {
                return true;
            }
        }
        return false;
    }

    // ---------- o retrato ----------

    /** @var array<string, array|null> um fim nunca muda: lido uma vez por pedido */
    private static array $claros = [];

    /** A parte em claro de um fim guardado; `null` se ele não está (mais) aqui. */
    private static function claroDoFim(int $e, string $id): ?array
    {
        $chave = $e . ':' . $id;
        if (!array_key_exists($chave, self::$claros)) {
            $l = Banco::linha('SELECT bytes, partes FROM doc_envelopes WHERE espaco_id = :e AND id = :i AND tipo = 5', ['e' => $e, 'i' => $id]);
            $bytes = $l === null ? '' : (string) $l['bytes'];
            for ($p = 0; $l !== null && $p < (int) $l['partes']; $p++) {
                $bytes .= (string) Banco::valor('SELECT bytes FROM doc_base_pedacos WHERE espaco_id = :e AND id = :i AND parte = :p', ['e' => $e, 'i' => $id, 'p' => $p]);
            }
            self::$claros[$chave] = $bytes === '' ? null : (EnvelopeDoc::ler($bytes)['claro'] ?? null);
        }
        return self::$claros[$chave];
    }

    /** O que o fim diz ter visto do documento: aparelho → [seq, prova]. O do espaço que não cita o documento não viu nada. */
    private static function vistos(int $e, string $id, string $doc): array
    {
        $claro = self::claroDoFim($e, $id);
        return $claro === null ? [] : ($claro['vistos'] ?? $claro['documentos'][$doc] ?? []);
    }

    /** Os 8 primeiros bytes do id de um envelope, em hex: a prova de que quem apagou o viu. */
    public static function provaDe(string $id): string
    {
        return bin2hex(substr((string) base64_decode(strtr($id, '-_', '+/')), 0, 8));
    }

    // ---------- a faxina ----------

    /** A faxina de outros espaços, um pouco a cada gravação. */
    public static function faxina(int $menos): void
    {
        $espacos = Banco::linhas('SELECT espaco_id FROM doc_fins WHERE vez_em <= NOW() AND espaco_id <> :e GROUP BY espaco_id ORDER BY MIN(vez_em) LIMIT ' . self::OUTROS_ESPACOS, ['e' => $menos]);
        foreach ($espacos as $l) {
            self::vencer((int) $l['espaco_id']);
        }
    }

    /**
     * O que já venceu no espaço: a lixeira de 48 h vira definitiva, o conteúdo sai (aos poucos, no fim de um espaço
     * inteiro) e a lápide que não espera mais ninguém também. Uma falha aqui não derruba o pedido de ninguém.
     */
    public static function vencer(int $e): void
    {
        try {
            if (Banco::valor('SELECT 1 FROM doc_fins WHERE espaco_id = :e AND vez_em <= NOW() LIMIT 1', ['e' => $e]) === null) {
                return;
            }
            Docs::travado($e, static function (int $seq, int $bytes) use ($e): bool {
                $r = self::reservado((string) Banco::valor('SELECT nome FROM doc_espacos WHERE id = :e', ['e' => $e]));
                $sai = 0;
                for ($i = 0; $i < self::PASSOS; $i++) {
                    $f = Banco::linha('SELECT id, doc, aparelho, estado, limpo_ate FROM doc_fins WHERE espaco_id = :e AND vez_em <= NOW() ORDER BY vez_em, id LIMIT 1', ['e' => $e]);
                    if ($f === null) {
                        break;
                    }
                    if ((int) $f['estado'] === self::NA_LIXEIRA) {
                        $seq = self::tornarDefinitivo($e, (string) $f['doc'], $r, $seq);
                    } elseif ((int) $f['estado'] === self::DEFINITIVO) {
                        $sai += self::limpar($e, $f, $r);
                    } else {
                        $sai += self::olharLapide($e, $f, $r);
                    }
                }
                Banco::executar('UPDATE doc_espacos SET seq = :q, bytes = :b WHERE id = :e', ['q' => $seq, 'b' => max(0, $bytes - $sai), 'e' => $e]);
                return true;
            });
        } catch (\Throwable $x) {
            error_log('ponte: a faxina do ciclo falhou no espaço ' . $e . ': ' . $x->getMessage());
        }
    }

    /** As 48 h passaram: nenhuma volta desfaz mais. Devolve o contador do espaço, que anda a cada fim avisado. */
    private static function tornarDefinitivo(int $e, string $doc, string $r, int $seq): int
    {
        // o documento é um só: com um fim vencido, os outros que valem para ele vencem junto
        foreach (Banco::linhas('SELECT id, aparelho FROM doc_fins WHERE espaco_id = :e AND doc = :d AND estado = 0 ORDER BY recebido_em, id', ['e' => $e, 'd' => $doc]) as $f) {
            $assinado = (string) $f['aparelho'] !== '';
            Banco::executar('UPDATE doc_fins SET estado = 2, vez_em = NOW(), dito_seq = :q WHERE espaco_id = :e AND id = :i', ['q' => $assinado ? ++$seq : null, 'e' => $e, 'i' => (string) $f['id']]);
        }
        Banco::executar('INSERT IGNORE INTO doc_apagados (espaco_id, doc) VALUES (:e, :d)', ['e' => $e, 'd' => $doc]);
        self::tirarPresenca($e, $doc, $r);
        return $seq;
    }

    private static function tirarPresenca(int $e, string $doc, string $r): void
    {
        if ($doc === $r) {
            Banco::executar('DELETE FROM doc_presenca WHERE espaco_id = :e', ['e' => $e]);
        } else {
            Banco::executar('DELETE FROM doc_presenca WHERE espaco_id = :e AND doc = :d', ['e' => $e, 'd' => $doc]);
        }
    }

    /** Tira o conteúdo do que ficou definitivo. Devolve os bytes que saíram. */
    private static function limpar(int $e, array $f, string $r): int
    {
        $doc = (string) $f['doc'];
        $docs = $doc === $r ? self::docsComConteudo($e, (string) $f['limpo_ate']) : [$doc];
        $sai = 0;
        foreach ($docs as $d) {
            $sai += self::tirarConteudo($e, $d, $r);
        }
        if ($doc === $r && count($docs) === self::DOCS_POR_VEZ) {
            Banco::executar('UPDATE doc_fins SET limpo_ate = :u WHERE espaco_id = :e AND id = :i', ['u' => $docs[count($docs) - 1], 'e' => $e, 'i' => (string) $f['id']]);
        } else {
            Banco::executar('UPDATE doc_fins SET estado = 3, vez_em = NOW() WHERE espaco_id = :e AND id = :i', ['e' => $e, 'i' => (string) $f['id']]);
        }
        return $sai;
    }

    /** @return list<string> os documentos do espaço que ainda têm conteúdo aqui, depois de `$depois` */
    private static function docsComConteudo(int $e, string $depois): array
    {
        $n = self::DOCS_POR_VEZ;
        return array_map(static fn (array $l): string => (string) $l['doc'], Banco::linhas(
            "(SELECT doc FROM doc_envelopes WHERE espaco_id = :e AND doc > :d AND tipo < 5 GROUP BY doc ORDER BY doc LIMIT $n)
             UNION (SELECT doc FROM doc_bases WHERE espaco_id = :e2 AND doc > :d2 GROUP BY doc ORDER BY doc LIMIT $n) ORDER BY doc LIMIT $n",
            ['e' => $e, 'd' => $depois, 'e2' => $e, 'd2' => $depois]
        ));
    }

    /**
     * Tira os envelopes e as bases de um documento com um fim definitivo, menos os órfãos: o que passa do que os fins
     * provam ter visto, de um aparelho ainda ativo que não mandou o ciente. Devolve os bytes que saíram.
     */
    private static function tirarConteudo(int $e, string $doc, string $r): int
    {
        $aparelhos = array_map(static fn (array $l): string => (string) $l['aparelho'], Banco::linhas(
            'SELECT aparelho FROM doc_envelopes WHERE espaco_id = :e AND doc = :d AND tipo < 5 UNION SELECT aparelho FROM doc_bases WHERE espaco_id = :e2 AND doc = :d2',
            ['e' => $e, 'd' => $doc, 'e2' => $e, 'd2' => $doc]
        ));
        if ($aparelhos === []) {
            return 0;
        }
        $fins = Banco::linhas('SELECT id, aparelho FROM doc_fins WHERE espaco_id = :e AND doc IN (:d, :r) AND estado IN (2, 3)', ['e' => $e, 'd' => $doc, 'r' => $r]);
        $doServidor = in_array('', array_map(static fn (array $f): string => (string) $f['aparelho'], $fins), true);
        $ativos = self::ativos($e);
        $cientes = self::responderam($e, $doc, $r);
        $sai = 0;
        foreach ($aparelhos as $a) {
            $p = ['e' => $e, 'd' => $doc, 'a' => $a];
            $ate = '';
            if (!$doServidor && isset($ativos[$a]) && !isset($cientes[$a])) {
                $visto = 0;
                foreach ($fins as $f) {
                    $v = self::vistos($e, (string) $f['id'], $doc)[$a] ?? null;
                    if ($v !== null && $v[0] > $visto && self::provou($p, $v)) {
                        $visto = $v[0];
                    }
                }
                if ($visto === 0) {
                    continue;
                }
                $p['s'] = $visto;
                $ate = ' AND %saseq <= :s';
            }
            $v = str_replace('%s', 'v.', $ate);
            $b = str_replace('%s', 'b.', $ate);
            $sai += (int) Banco::valor("SELECT COALESCE(SUM(v.tamanho), 0) FROM doc_envelopes v WHERE v.espaco_id = :e AND v.doc = :d AND v.aparelho = :a AND v.tipo < 5$v", $p)
                + (int) Banco::valor("SELECT COALESCE(SUM(b.tamanho), 0) FROM doc_bases b WHERE b.espaco_id = :e AND b.doc = :d AND b.aparelho = :a AND b.atual = 1$b", $p);
            Banco::executar("DELETE p FROM doc_base_pedacos p JOIN doc_envelopes v ON v.espaco_id = p.espaco_id AND v.id = p.id WHERE v.espaco_id = :e AND v.doc = :d AND v.aparelho = :a AND v.partes > 0 AND v.tipo < 5$v", $p);
            Banco::executar("DELETE p FROM doc_base_pedacos p JOIN doc_bases b ON b.espaco_id = p.espaco_id AND b.id = p.id WHERE b.espaco_id = :e AND b.doc = :d AND b.aparelho = :a$b", $p);
            Banco::executar("DELETE v FROM doc_envelopes v WHERE v.espaco_id = :e AND v.doc = :d AND v.aparelho = :a AND v.tipo < 5$v", $p);
            Banco::executar("DELETE b FROM doc_bases b WHERE b.espaco_id = :e AND b.doc = :d AND b.aparelho = :a$b", $p);
        }
        return $sai;
    }

    // ---------- o marco da saída (docs/protocolo/membros/ §8) ----------

    /**
     * Tira da cadeia de um aparelho o que passa do limite dele, `[seq, prova]`: os números maiores e, no próprio limite, o
     * envelope que não é o que o marco prova. Com o que sai vai o efeito dele: o fim deixa de valer, e o que a volta tinha
     * desfeito volta à lixeira. Devolve os bytes que saíram.
     */
    public static function tirarAlem(int $e, string $doc, string $aparelho, array $limite): int
    {
        $p = ['e' => $e, 'd' => $doc, 'a' => $aparelho, 's' => $limite[0]];
        $deste = 'WHERE espaco_id = :e AND doc = :d AND aparelho = :a AND aseq >= :s';
        $sai = 0;
        foreach (['doc_envelopes' => 'tipo, tamanho', 'doc_bases' => '0 AS tipo, IF(atual = 1, tamanho, 0) AS tamanho'] as $tabela => $colunas) {
            foreach (Banco::linhas("SELECT id, aseq, partes, $colunas FROM $tabela $deste", $p) as $l) {
                $id = (string) $l['id'];
                if ((int) $l['aseq'] === $limite[0] && self::provaDe($id) === $limite[1]) {
                    continue;
                }
                if ((int) $l['partes'] > 0) {
                    Banco::executar('DELETE FROM doc_base_pedacos WHERE espaco_id = :e AND id = :i', ['e' => $e, 'i' => $id]);
                }
                Banco::executar("DELETE FROM $tabela WHERE espaco_id = :e AND doc = :d AND aparelho = :a AND aseq = :s", ['s' => (int) $l['aseq']] + $p);
                if ((int) $l['tipo'] >= 5) {
                    self::desfazer($e, $doc, $id, (int) $l['tipo']);
                }
                $sai += (int) $l['tamanho'];
            }
        }
        return $sai;
    }

    /** O envelope do ciclo saiu daqui: o que ele valia também sai. O conteúdo que as 48 h já levaram não volta. */
    private static function desfazer(int $e, string $doc, string $id, int $tipo): void
    {
        if ($tipo === 5) {
            $estado = Banco::valor('SELECT estado FROM doc_fins WHERE espaco_id = :e AND id = :i', ['e' => $e, 'i' => $id]);
            Banco::executar('DELETE FROM doc_fins WHERE espaco_id = :e AND id = :i', ['e' => $e, 'i' => $id]);
            if ((int) $estado >= self::DEFINITIVO && Banco::valor('SELECT 1 FROM doc_fins WHERE espaco_id = :e AND doc = :d AND estado >= 2 LIMIT 1', ['e' => $e, 'd' => $doc]) === null) {
                Banco::executar('DELETE FROM doc_apagados WHERE espaco_id = :e AND doc = :d', ['e' => $e, 'd' => $doc]);
            }
            return;
        }
        $fim = Banco::valor('SELECT fim FROM doc_respostas WHERE espaco_id = :e AND id = :i', ['e' => $e, 'i' => $id]);
        Banco::executar('DELETE FROM doc_respostas WHERE espaco_id = :e AND id = :i', ['e' => $e, 'i' => $id]);
        if ($tipo !== 6 || $fim === null) {
            return;
        }
        if (Banco::valor('SELECT 1 FROM doc_respostas WHERE espaco_id = :e AND fim = :f AND doc = :d AND tipo = 6 LIMIT 1', ['e' => $e, 'f' => (string) $fim, 'd' => $doc]) === null) {
            $prazo = 'NOW() + INTERVAL ' . self::HORAS_NA_LIXEIRA . ' HOUR';
            Banco::executar("UPDATE doc_fins SET estado = 0, vez_em = $prazo WHERE espaco_id = :e AND id = :f AND doc = :d AND estado = 1", ['e' => $e, 'f' => (string) $fim, 'd' => $doc]);
        }
    }

    /** O envelope guardado naquele `seq` é o que o retrato prova ter visto? Sem ele aqui, não dá para dizer: não conta. */
    private static function provou(array $p, array $v): bool
    {
        $id = Banco::valor(
            'SELECT id FROM doc_envelopes WHERE espaco_id = :e AND doc = :d AND aparelho = :a AND aseq = :s
             UNION SELECT id FROM doc_bases WHERE espaco_id = :e2 AND doc = :d2 AND aparelho = :a2 AND aseq = :s2 LIMIT 1',
            $p + ['s' => $v[0], 'e2' => $p['e'], 'd2' => $p['d'], 'a2' => $p['a'], 's2' => $v[0]]
        );
        return $id !== null && self::provaDe((string) $id) === $v[1];
    }

    /** @return array<string, array{papel:string, escopos:?array, fechados:array}> os aparelhos ativos dos membros de agora */
    private static function ativos(int $e): array
    {
        $saida = [];
        $linhas = Banco::linhas(
            'SELECT a.endereco, m.papel, m.escopos, s.lista_v, s.escopos_fechados
               FROM doc_membros m JOIN doc_espacos s ON s.id = m.espaco_id
               JOIN id_aparelhos a ON a.conta_id = m.conta_id JOIN id_pessoas p ON p.conta_id = a.conta_id AND p.endereco = a.pessoa
              WHERE m.espaco_id = :e AND a.revogado_em IS NULL AND a.tirado_em IS NULL',
            ['e' => $e]
        );
        foreach ($linhas as $l) {
            $saida[(string) $l['endereco']] = ['papel' => (string) $l['papel'], 'escopos' => Docs::escoposDoMembro($l['lista_v'], $l['escopos']), 'fechados' => Docs::fechadosDoEspaco($l['escopos_fechados'])];
        }
        return $saida;
    }

    /**
     * Quem já tratou o fim do documento, ou o do espaço: mandou um ciente, ou é quem o fez. Vale o ciente de qualquer um dos
     * fins que não foram desfeitos (o aparelho que já limpou o documento não responde a um segundo). O do espaço só conta
     * depois de definitivo: antes, uma volta ainda o desfaz.
     * @return array<string, true>
     */
    private static function responderam(int $e, string $doc, string $r): array
    {
        $saida = [];
        $linhas = Banco::linhas(
            "SELECT x.aparelho FROM doc_fins f JOIN doc_respostas x ON x.espaco_id = f.espaco_id AND x.fim = f.id AND x.doc = f.doc AND x.tipo = 7
              WHERE f.espaco_id = :e AND ((f.doc = :d AND f.estado <> 1) OR (f.doc = :r AND f.estado IN (2, 3, 4)))
             UNION SELECT aparelho FROM doc_fins
              WHERE espaco_id = :e2 AND aparelho <> '' AND ((doc = :d2 AND estado <> 1) OR (doc = :r2 AND estado IN (2, 3, 4)))",
            ['e' => $e, 'd' => $doc, 'r' => $r, 'e2' => $e, 'd2' => $doc, 'r2' => $r]
        );
        foreach ($linhas as $l) {
            $saida[(string) $l['aparelho']] = true;
        }
        return $saida;
    }

    /** A lápide sai quando não resta órfão e todo aparelho ativo de quem pode escrever respondeu (§7). */
    private static function olharLapide(int $e, array $f, string $r): int
    {
        $doc = (string) $f['doc'];
        $id = (string) $f['id'];
        if ((string) $f['aparelho'] === '') {
            // o fim do servidor não tem envelope: ninguém o espera
            Banco::executar('UPDATE doc_fins SET estado = 4, vez_em = NULL WHERE espaco_id = :e AND id = :i', ['e' => $e, 'i' => $id]);
            return 0;
        }
        $sai = 0;
        $docs = $doc === $r ? self::docsComConteudo($e, '') : [$doc];
        foreach ($docs as $d) {
            $sai += self::tirarConteudo($e, $d, $r);
        }
        if (self::esperaAlguem($e, $doc, $r)) {
            Banco::executar('UPDATE doc_fins SET vez_em = NOW() + INTERVAL ' . self::REVER_HORAS . ' HOUR WHERE espaco_id = :e AND id = :i', ['e' => $e, 'i' => $id]);
            return $sai;
        }
        if ($doc === $r) {
            // o espaço acabou para todos: fica só a casca dele, com a marca e as linhas dos fins
            $onde = 'espaco_id = :e';
            $p = ['e' => $e];
        } else {
            $onde = 'espaco_id = :e AND doc = :d';
            $p = ['e' => $e, 'd' => $doc];
        }
        $sai += (int) Banco::valor("SELECT COALESCE(SUM(tamanho), 0) FROM doc_envelopes WHERE $onde", $p);
        foreach (Banco::linhas("SELECT id FROM doc_envelopes WHERE $onde AND partes > 0", $p) as $l) {
            Banco::executar('DELETE FROM doc_base_pedacos WHERE espaco_id = :e AND id = :i', ['e' => $e, 'i' => (string) $l['id']]);
        }
        Banco::executar("DELETE FROM doc_envelopes WHERE $onde", $p);
        Banco::executar("UPDATE doc_fins SET estado = 4, vez_em = NULL WHERE $onde", $p);
        return $sai;
    }

    private static function esperaAlguem(int $e, string $doc, string $r): bool
    {
        $doEspaco = $doc === $r;
        if ($doEspaco ? self::docsComConteudo($e, '') !== [] : self::temConteudo($e, $doc)) {
            return true;
        }
        // outro fim do mesmo documento que ainda não acabou de limpar
        if (Banco::valor('SELECT 1 FROM doc_fins WHERE espaco_id = :e AND doc = :d AND estado IN (0, 2) LIMIT 1', ['e' => $e, 'd' => $doc]) !== null) {
            return true;
        }
        $responderam = self::responderam($e, $doc, $r);
        foreach (self::ativos($e) as $a => $m) {
            $escreve = $doEspaco ? in_array($m['papel'], self::ESCREVEM, true) : Docs::podeEscreverDoc($doc, $m['papel'], $m['escopos'], $m['fechados']);
            if ($escreve && !isset($responderam[$a])) {
                return true;
            }
        }
        return false;
    }

    private static function temConteudo(int $e, string $doc): bool
    {
        return Banco::valor(
            'SELECT 1 FROM doc_envelopes WHERE espaco_id = :e AND doc = :d AND tipo < 5 UNION SELECT 1 FROM doc_bases WHERE espaco_id = :e2 AND doc = :d2 LIMIT 1',
            ['e' => $e, 'd' => $doc, 'e2' => $e, 'd2' => $doc]
        ) !== null;
    }

    /** Um aparelho da conta foi revogado ou tirado: as lápides que esperavam por ele são olhadas no próximo pedido. */
    public static function reverDaConta(int $conta): void
    {
        Banco::executar('UPDATE doc_fins f JOIN doc_membros m ON m.espaco_id = f.espaco_id SET f.vez_em = NOW() WHERE m.conta_id = :c AND f.estado = 3', ['c' => $conta]);
    }

    // ---------- o que os aparelhos leem ----------

    /**
     * Os fins que ficaram definitivos no trecho do contador (docs/mudancas), também os que já saíram: quando todos deram o
     * ciente antes das 48 h, a lápide sai no mesmo pedido, e quem tem o fim guardado só sabe do prazo por aqui.
     * @return list<array{doc:string, fim:string, seq:int}>
     */
    public static function definitivos(int $e, int $desde, int $ate, int $maximo): array
    {
        return array_map(
            static fn (array $l): array => ['doc' => (string) $l['doc'], 'fim' => (string) $l['id'], 'seq' => (int) $l['dito_seq']],
            Banco::linhas('SELECT doc, id, dito_seq FROM doc_fins WHERE espaco_id = :e AND dito_seq > :d AND dito_seq <= :a AND estado >= 2 ORDER BY dito_seq LIMIT ' . $maximo, ['e' => $e, 'd' => $desde, 'a' => $ate])
        );
    }

    /** Os fins definitivos dos documentos de uma página da docs/fronteira. @return array<string, list<string>> */
    public static function definitivosEntre(int $e, string $depois, string $ate): array
    {
        $saida = [];
        foreach (Banco::linhas("SELECT doc, id FROM doc_fins WHERE espaco_id = :e AND doc > :d AND doc <= :u AND estado IN (2, 3) AND aparelho <> '' ORDER BY recebido_em, id", ['e' => $e, 'd' => $depois, 'u' => $ate]) as $l) {
            $saida[(string) $l['doc']][] = (string) $l['id'];
        }
        return $saida;
    }

    /**
     * O fim valendo no reservado de cada espaço da conta, e os espaços cuja lápide já saiu.
     * @return array{fins: array<int, array{id:string, definitivo:bool}>, sairam: array<int, true>}
     */
    public static function dosEspacos(int $conta): array
    {
        $fins = [];
        $sairam = [];
        $linhas = Banco::linhas(
            "SELECT f.espaco_id, f.id, f.estado FROM doc_membros m JOIN doc_espacos s ON s.id = m.espaco_id
               JOIN doc_fins f ON f.espaco_id = s.id AND f.doc = CONCAT('" . self::PREFIXO . "', s.nome) AND f.estado <> 1
              WHERE m.conta_id = :c ORDER BY f.recebido_em, f.id",
            ['c' => $conta]
        );
        foreach ($linhas as $l) {
            $e = (int) $l['espaco_id'];
            if ((int) $l['estado'] === self::SAIU) {
                $sairam[$e] = true;
            } else {
                $fins[$e] = ['id' => (string) $l['id'], 'definitivo' => (int) $l['estado'] >= self::DEFINITIVO];
            }
        }
        return ['fins' => $fins, 'sairam' => array_diff_key($sairam, $fins)];
    }
}
