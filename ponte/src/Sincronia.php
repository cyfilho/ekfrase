<?php
// SPDX-License-Identifier: AGPL-3.0-or-later
declare(strict_types=1);

namespace Ekfrase\Ponte;

use PDOException;

/**
 * O envelope dos documentos do núcleo (docs/protocolo/envelopes/ §1), lido pelo PHP. A ponte não tem a chave do
 * documento: ela só lê o cabeçalho, confere os tamanhos e a assinatura do aparelho. Dado de fora estragado = `null`.
 */
final class EnvelopeDoc
{
    public const TIPOS = [1 => 'atualizacao', 2 => 'base', 3 => 'membros', 4 => 'presenca', 5 => 'fim', 6 => 'volta', 7 => 'ciente'];
    public const CONTEXTO = 'envelope-doc';
    /** O maior envelope do protocolo (32 MiB de conteúdo + 64 KiB). */
    public const MAXIMO = 32 * 1024 * 1024 + 64 * 1024;
    /** Os tetos de um fim (docs/protocolo/ciclo/ §2): documentos no do espaço e aparelhos por documento. */
    public const DOCUMENTOS_NO_FIM = 5000;
    public const APARELHOS_NO_RETRATO = 64;

    /**
     * `claro` só existe nos tipos do ciclo (docs/protocolo/ciclo/ §2): `{fim}` na volta e no ciente; no fim, `{vistos,
     * documentos}` (`vistos` = aparelho → [seq, prova em hex], `null` no do espaço; `documentos` = documento → vistos).
     * @return array{tipo:string, doc:string, epoca:int, aparelho:string, seq:int, anterior:string, id:string, assinado:string, assinatura:string, tamanho:int, claro:?array}|null
     */
    public static function ler(string $b): ?array
    {
        $n = strlen($b);
        if ($n < 3 || $n > self::MAXIMO || ord($b[0]) !== 1) {
            return null;
        }
        $tipo = self::TIPOS[ord($b[1])] ?? null;
        $nd = ord($b[2]);
        $fimCabecalho = 3 + $nd + 4 + 16 + 4 + 32;
        if ($tipo === null || $n < $fimCabecalho + 4 + 40 + 64) {
            return null;
        }
        $doc = substr($b, 3, $nd);
        if (preg_match('/^[A-Za-z0-9._-]{1,128}$/D', $doc) !== 1) {
            return null;
        }
        $p = 3 + $nd;
        $epoca = (int) unpack('N', substr($b, $p, 4))[1];
        $aparelho = bin2hex(substr($b, $p + 4, 16));
        $seq = (int) unpack('N', substr($b, $p + 20, 4))[1];
        $anterior = substr($b, $p + 24, 32);
        $p = $fimCabecalho;
        $semAnterior = $anterior === str_repeat("\0", 32);
        if (($tipo === 'presenca') !== ($seq === 0) || ($seq <= 1) !== $semAnterior) {
            return null;
        }
        $m = (int) unpack('N', substr($b, $p, 4))[1];
        $p += 4;
        if ($m < 40 || $p + $m + 64 !== $n) {
            return null;
        }
        $claro = null;
        $doCiclo = Ciclo::ehDoCiclo($tipo);
        // o documento reservado do espaço só leva o fim, a volta e o ciente
        if (Ciclo::ehReservado($doc) && (!$doCiclo || preg_match('/^_espaco\.[A-Za-z0-9_-]{1,64}$/D', $doc) !== 1)) {
            return null;
        }
        if ($doCiclo) {
            $lido = self::lerClaro(substr($b, $p, $m), $tipo, $doc, $aparelho, $seq);
            if ($lido === null || $m < $lido[1] + 40) {
                return null;
            }
            $claro = $lido[0];
        }
        return [
            'tipo' => $tipo,
            'doc' => $doc,
            'epoca' => $epoca,
            'aparelho' => $aparelho,
            'seq' => $seq,
            'anterior' => $semAnterior ? '' : Cripto::paraB64u($anterior),
            'id' => Cripto::paraB64u(hash('sha256', $b, true)),
            'assinado' => substr($b, 0, $p + $m),
            'assinatura' => substr($b, $p + $m, 64),
            'tamanho' => $n,
            'claro' => $claro,
        ];
    }

    /** A parte em claro de um envelope do ciclo e quantos bytes ela ocupa; `null` se não fecha. @return array{0:array, 1:int}|null */
    private static function lerClaro(string $b, string $tipo, string $doc, string $aparelho, int $seq): ?array
    {
        if ($tipo !== 'fim') {
            $fim = substr($b, 0, 32);
            return strlen($fim) < 32 || $fim === str_repeat("\0", 32) ? null : [['fim' => Cripto::paraB64u($fim)], 32];
        }
        $p = 0;
        if (!Ciclo::ehReservado($doc)) {
            $vistos = self::lerRetrato($b, $p);
            // ninguém tem, da própria cadeia, mais do que o que veio antes do fim
            return $vistos === null || ($vistos[$aparelho][0] ?? 0) >= $seq ? null : [['vistos' => $vistos, 'documentos' => null], $p];
        }
        if (strlen($b) < 2) {
            return null;
        }
        $quantos = (int) unpack('n', $b)[1];
        $p = 2;
        if ($quantos > self::DOCUMENTOS_NO_FIM) {
            return null;
        }
        $documentos = [];
        $antes = '';
        for ($i = 0; $i < $quantos; $i++) {
            $n = $p < strlen($b) ? ord($b[$p]) : 0;
            $d = substr($b, $p + 1, $n);
            $p += 1 + $n;
            if (strlen($d) !== $n || preg_match('/^[A-Za-z0-9._-]{1,128}$/D', $d) !== 1 || Ciclo::ehReservado($d) || strcmp($d, $antes) <= 0) {
                return null;
            }
            $antes = $d;
            $vistos = self::lerRetrato($b, $p);
            if ($vistos === null) {
                return null;
            }
            $documentos[$d] = $vistos;
        }
        return [['vistos' => null, 'documentos' => $documentos], $p];
    }

    /** Um retrato, a partir de `$p` (que anda): em ordem crescente dos aparelhos, e por isso sem repetir. @return array<string, array{0:int, 1:string}>|null */
    private static function lerRetrato(string $b, int &$p): ?array
    {
        if (strlen($b) < $p + 2) {
            return null;
        }
        $r = (int) unpack('n', $b, $p)[1];
        $p += 2;
        if ($r > self::APARELHOS_NO_RETRATO || strlen($b) < $p + $r * 28) {
            return null;
        }
        $vistos = [];
        $antes = '';
        for ($i = 0; $i < $r; $i++, $p += 28) {
            $a = bin2hex(substr($b, $p, 16));
            $s = (int) unpack('N', $b, $p + 16)[1];
            if ($s < 1 || strcmp($a, $antes) <= 0) {
                return null;
            }
            $vistos[$a] = [$s, bin2hex(substr($b, $p + 20, 8))];
            $antes = $a;
        }
        return $vistos;
    }

    /** A assinatura Ed25519 com o contexto `envelope-doc` (identidade §2), com a pública de assinar do aparelho. */
    public static function conferir(array $e, string $publica): bool
    {
        if (strlen($publica) !== 32 || !Cripto::temSodium()) {
            return false;
        }
        try {
            return sodium_crypto_sign_verify_detached($e['assinatura'], 'ekfrase/' . self::CONTEXTO . "\0" . $e['assinado'], $publica);
        } catch (\Throwable) {
            return false;
        }
    }

    /** base64url estrito e canônico, sem o teto de 1 MiB do `Cripto::b64u` (o teto aqui é `$max` bytes). */
    public static function deB64u(mixed $s, int $max): ?string
    {
        if (!is_string($s) || $s === '' || strlen($s) > intdiv($max * 4 + 2, 3) || preg_match('/^[A-Za-z0-9_-]+$/D', $s) !== 1) {
            return null;
        }
        $b = base64_decode(strtr($s, '-_', '+/'), true);
        return $b !== false && Cripto::paraB64u($b) === $s ? $b : null;
    }
}

/**
 * AS ROTAS `docs/*` (ARQUITETURA §7.4, etapa X4): a nuvem como caixa postal cega dos documentos do núcleo. O mesmo
 * contrato serve ao Servidor Ekfrase (X13); a especificação está em `docs/protocolo/transporte/README.md` §5.
 *
 * - Um ESPAÇO é um conjunto de documentos com uma lista de membros. Nasce no primeiro `docs/enviar` (ou
 *   `docs/base`) de uma conta com chaves, que fica sendo a dona. Na X4 só a dona é membro: são os aparelhos da
 *   pessoa que se encontram pela nuvem. Espaço que não existe ou de que a conta não é membro: 404 `espaco`.
 * - A ponte confere em cada envelope a forma, o aparelho (apresentado por uma conta membro, não revogado nem
 *   tirado, da pessoa de agora dessa conta), a assinatura (sodium) e o papel (atualização e base só de quem
 *   escreve; presença de qualquer membro). Quem manda pode ser outro aparelho (o que trouxe do pendrive), desde que
 *   a conta dele seja membro: a assinatura é do aparelho que fez.
 * - A cadeia de cada aparelho: o mesmo (documento, aparelho, aseq) com outro id, ou um vizinho que não bate com o
 *   `anterior`, é `bifurcacao`. Buraco não é erro.
 * - O fim, a volta e o ciente de um documento (AP-2) entram pelas mesmas rotas; o que eles fazem está no `Ciclo`.
 */
final class Docs
{
    public const ENVELOPES_POR_PEDIDO = 200;
    /** O que um pedido de envio leva, somando os envelopes. */
    public const BYTES_POR_PEDIDO = 4 * 1024 * 1024;
    public const PAGINA_ENVELOPES = 500;
    public const PAGINA_BYTES = 4 * 1024 * 1024;
    /** O maior pedaço (de base) e o maior envelope de docs/enviar: 1 MiB ou menos (max_allowed_packet). */
    public const PEDACO_BYTES = 1024 * 1024;
    public const PARTES_MAXIMO = 64;
    public const PRESENCA_SEGUNDOS = 30;
    public const PRESENCA_BYTES = 16 * 1024;
    public const COTA_MB = 200;
    /** Os papéis que escrevem por padrão (os `PAPEIS_QUE_ESCREVEM` do packages/sincronia). */
    public const ESCREVEM = ['dono', 'escritor', 'editor'];
    /** Os papéis que comentam (`c.*`, X9: `PAPEIS_QUE_COMENTAM` do packages/sincronia). */
    public const COMENTAM = ['dono', 'editor', 'escritor', 'comentador'];
    /** B7 (ponte 0.24.0): na lista `v: 2` há também o `admin`. A versão é a `doc_espacos.lista_v` (RA-1/B2). */
    public const COMENTAM_V2 = ['dono', 'admin', 'editor', 'escritor', 'comentador'];

    /** O papel comenta (e, se escreve, grava) nesta versão da lista? */
    public static function comenta(?string $papel, mixed $versaoDaLista): bool
    {
        return in_array($papel, (int) $versaoDaLista === 1 ? self::COMENTAM : self::COMENTAM_V2, true);
    }
    /** Acima de tantos envelopes fora de ordem, a fronteira não lista os números (o aparelho manda tudo de novo). */
    public const SEQS_LISTADAS = 2000;
    /** A `docs/fronteira` em páginas (R2e M6): até tantos documentos e tantos números listados por página. */
    public const FRONTEIRA_DOCS = 200;
    public const FRONTEIRA_SEQS = 20000;
    /** Os limites por conta (R2e A1; os três primeiros podem mudar nos segredos). */
    public const COTA_CONTA_MB = 500;
    /** X8 (ponte 0.21.0): cada história do Writer é um espaço, e cada mundo do Maker também (a cota segue sendo a guarda). */
    public const ESPACOS_POR_CONTA = 1000;
    public const MB_POR_HORA = 256;
    /** As bases que ainda não terminaram de chegar, por conta: quantas e quanto somam. */
    public const BASES_EM_TRANSITO = 2;
    public const TRANSITO_BYTES = 64 * 1024 * 1024;
    /** O maior salto do `seq` de um aparelho num documento, além do maior que o servidor já tem (R2e A3). */
    public const SALTO_SEQ = 1 << 24;
    /** Os documentos de um espaço (R2e M6) e os avisos de presença de um aparelho (R2e B3). */
    public const DOCS_POR_ESPACO = 5000;
    public const PRESENCA_DOCS = 10;
    public const PRESENCA_LISTA = 500;
    /** As marcas de documentos apagados que o servidor nunca guardou, por espaço (X7-1b; as dos que ele guardava ficam sempre). */
    public const APAGADOS_POR_ESPACO = 100000;
    /** Os fins definitivos que uma página da docs/mudancas avisa (AP-2). */
    public const DEFINITIVOS_POR_PAGINA = 1000;
    /**
     * A base que vale: a de agora (`atual = 1`) de um aparelho que ainda é de uma conta membro, sem revogação nem
     * "tirar" (R2e A2 e B1). A que já podou (X13-7) vale também depois que a conta saiu do espaço ou foi excluída: as
     * mudanças que ela cobre, que ficariam aqui, só existem nela. A tabela tem de se chamar `b`.
     */
    private const BASE_VIVA = 'b.atual = 1 AND (EXISTS (SELECT 1 FROM id_aparelhos a JOIN doc_membros m ON m.conta_id = a.conta_id AND m.espaco_id = b.espaco_id
        WHERE a.endereco = b.aparelho AND a.revogado_em IS NULL AND a.tirado_em IS NULL)
        OR (b.podou > 0 AND NOT EXISTS (SELECT 1 FROM id_aparelhos a WHERE a.endereco = b.aparelho AND (a.revogado_em IS NOT NULL OR a.tirado_em IS NOT NULL))))';
    /** Os intervalos de um pedido de poda (X13-7). */
    public const INTERVALOS_DA_PODA = 1000;

    private static ?int $pedaco = null;

    // ---------- ajudantes ----------

    private static function conta(): int
    {
        $c = Sessao::contaId() ?? Resposta::erro('login', 401);
        // o dia em que o aparelho apareceu (AP-2; ciclo/ §7), numa gravação por dia
        $p = ['c' => $c, 'a' => (string) Sessao::aparelho()];
        if ($p['a'] !== '' && Banco::valor('SELECT 1 FROM id_aparelhos WHERE conta_id = :c AND endereco = :a AND visto_em < CURDATE()', $p) !== null) {
            Banco::executar('UPDATE id_aparelhos SET visto_em = NOW() WHERE conta_id = :c AND endereco = :a', $p);
        }
        // estas rotas não gravam na sessão: soltar deixa os outros pedidos da mesma pessoa andarem
        if (session_status() === PHP_SESSION_ACTIVE) {
            session_write_close();
        }
        return $c;
    }

    /** O maior pedaço (e o maior envelope de docs/enviar) que este banco recebe num comando. */
    public static function pedaco(): int
    {
        if (self::$pedaco === null) {
            $pacote = (int) Banco::valor('SELECT @@max_allowed_packet');
            self::$pedaco = $pacote > 0 ? max(64 * 1024, min(self::PEDACO_BYTES, $pacote - 64 * 1024)) : self::PEDACO_BYTES;
        }
        return self::$pedaco;
    }

    /**
     * O interruptor (R2e, X4c-1): enquanto `segredos[docs_para_todos]` não for `true`, só a equipe do Ekfrase grava
     * (docs/enviar, docs/base, docs/presenca); as outras contas recebem `fechado` 403. Ler continua para todos.
     */
    public static function exigirAberto(int $conta): void
    {
        if (!self::abertoATodos() && !Conta::ehEquipe($conta)) {
            Resposta::erro('fechado', 403);
        }
    }

    /** O interruptor ligado: todas as contas gravam documentos (X8: o `nucleo` da `escrita/servidor`). */
    public static function abertoATodos(): bool
    {
        return in_array(Segredos::todos()['docs_para_todos'] ?? false, [true, 1, '1', 'true'], true);
    }

    private static function cota(): int
    {
        return (int) (Segredos::todos()['cota_mb'] ?? self::COTA_MB) * 1024 * 1024;
    }

    private static function limite(string $segredo, int $padrao): int
    {
        return (int) (Segredos::todos()[$segredo] ?? $padrao);
    }

    /**
     * Uma gravação por vez de cada conta (R2e B2): os limites da conta (os espaços, a cota, as bases em trânsito, a
     * hora) são conferidos e gravados sem outro pedido da mesma pessoa no meio. A trava sai no fim do pedido.
     */
    private static function travarConta(int $conta): void
    {
        if ((int) Banco::valor('SELECT GET_LOCK(:n, 10)', ['n' => 'ekfrase-docs-' . $conta]) !== 1) {
            Resposta::erro('devagar', 429);
        }
    }

    /**
     * A faxina (R2e A1): os pedaços que não terminaram em um dia, as horas de uso velhas, a presença vencida. Os pedaços
     * da base de agora e os de uma atualização grande guardada (RA-1/M3: ela está em `doc_envelopes`) ficam.
     */
    private static function faxina(int $espaco = 0): void
    {
        Banco::executar('DELETE FROM doc_base_pedacos WHERE criado_em < NOW() - INTERVAL 1 DAY
            AND NOT EXISTS (SELECT 1 FROM doc_bases b WHERE b.espaco_id = doc_base_pedacos.espaco_id AND b.id = doc_base_pedacos.id AND b.atual = 1)
            AND NOT EXISTS (SELECT 1 FROM doc_envelopes v WHERE v.espaco_id = doc_base_pedacos.espaco_id AND v.id = doc_base_pedacos.id AND v.partes > 0)');
        Banco::executar('DELETE FROM doc_uso WHERE hora < NOW() - INTERVAL 2 HOUR');
        Banco::executar('DELETE FROM doc_presenca WHERE expira_em < NOW() - INTERVAL 1 HOUR');
        Ciclo::faxina($espaco);
    }

    /**
     * O que a conta manda numa hora (R2e A1): soma `$bytes` à hora de agora; acima de `docs_mb_por_hora`, `devagar`
     * 429 (com os segundos até a hora virar). Conta o que chega, aceito ou não: conferir assinatura também custa.
     */
    public static function usar(int $conta, int $bytes): void
    {
        $hora = "DATE_FORMAT(NOW(), '%Y-%m-%d %H:00:00')";
        Banco::executar("INSERT INTO doc_uso (conta_id, hora, bytes) VALUES (:c, $hora, :b) ON DUPLICATE KEY UPDATE bytes = bytes + VALUES(bytes)", ['c' => $conta, 'b' => $bytes]);
        $usado = (int) Banco::valor("SELECT bytes FROM doc_uso WHERE conta_id = :c AND hora = $hora", ['c' => $conta]);
        if ($usado > self::limite('docs_mb_por_hora', self::MB_POR_HORA) * 1024 * 1024) {
            Resposta::erro('devagar', 429, ['segundos' => 3600 - (int) Banco::valor('SELECT MINUTE(NOW()) * 60 + SECOND(NOW())')]);
        }
    }

    /** A cota da conta dona do espaço (R2e A1): a soma dos espaços dela e das bases dela que ainda estão chegando. */
    private static function exigirCotaDaConta(int $dono, int $mais): void
    {
        $cota = self::limite('cota_conta_mb', self::COTA_CONTA_MB) * 1024 * 1024;
        $usado = (int) Banco::valor('SELECT COALESCE(SUM(bytes), 0) FROM doc_espacos WHERE dono_conta = :c', ['c' => $dono])
            + self::emTransito($dono)['bytes'];
        if ($usado + $mais > $cota) {
            Resposta::erro('cota', 413, ['cota_mb' => intdiv($cota, 1024 * 1024), 'de' => 'conta']);
        }
    }

    /**
     * @return array{bases: list<string>, bytes: int} o que a conta começou a mandar em pedaços (bases e, RA-1/M3,
     * atualizações grandes) e que ainda não está guardado
     */
    private static function emTransito(int $conta): array
    {
        $linhas = Banco::linhas(
            'SELECT p.espaco_id, p.id, SUM(p.tamanho) AS t FROM doc_base_pedacos p WHERE p.conta_id = :c
               AND NOT EXISTS (SELECT 1 FROM doc_bases b WHERE b.espaco_id = p.espaco_id AND b.id = p.id)
               AND NOT EXISTS (SELECT 1 FROM doc_envelopes v WHERE v.espaco_id = p.espaco_id AND v.id = p.id AND v.partes > 0) GROUP BY p.espaco_id, p.id',
            ['c' => $conta]
        );
        return [
            'bases' => array_map(static fn ($l) => $l['espaco_id'] . ':' . $l['id'], $linhas),
            'bytes' => array_sum(array_map(static fn ($l) => (int) $l['t'], $linhas)),
        ];
    }

    /**
     * O que o envelope pode ainda que a cadeia caiba (com o espaço travado): `seq` (salta mais de 2^24 além do maior
     * daquele aparelho no documento, R2e A3) ou `documentos` (documento novo num espaço que já tem 5000, R2e M6).
     */
    private static function alemDaCadeia(int $espaco, array $e): ?string
    {
        $p = ['e' => $espaco, 'd' => $e['doc'], 'a' => $e['aparelho'], 'e2' => $espaco, 'd2' => $e['doc'], 'a2' => $e['aparelho']];
        $maior = Banco::valor(
            'SELECT MAX(aseq) FROM (SELECT aseq FROM doc_envelopes WHERE espaco_id = :e AND doc = :d AND aparelho = :a
               UNION ALL SELECT aseq FROM doc_bases WHERE espaco_id = :e2 AND doc = :d2 AND aparelho = :a2) t',
            $p
        );
        if ($e['seq'] > (int) $maior + self::SALTO_SEQ) {
            return 'seq';
        }
        $existe = Banco::valor('SELECT 1 FROM doc_envelopes WHERE espaco_id = :e AND doc = :d LIMIT 1', ['e' => $espaco, 'd' => $e['doc']])
            ?? Banco::valor('SELECT 1 FROM doc_bases WHERE espaco_id = :e AND doc = :d LIMIT 1', ['e' => $espaco, 'd' => $e['doc']]);
        // (o fim do espaço inteiro entra sempre, e o documento apagado que ainda espera as 48 h não ocupa lugar)
        if ($existe === null && !Ciclo::ehReservado($e['doc'])) {
            $docs = (int) Banco::valor(
                'SELECT COUNT(*) FROM (SELECT doc FROM doc_envelopes WHERE espaco_id = :e UNION SELECT doc FROM doc_bases WHERE espaco_id = :e2) t
                  WHERE NOT EXISTS (SELECT 1 FROM doc_apagados a WHERE a.espaco_id = :e3 AND a.doc = t.doc)',
                ['e' => $espaco, 'e2' => $espaco, 'e3' => $espaco]
            );
            if ($docs >= self::DOCS_POR_ESPACO) {
                return 'documentos';
            }
        }
        return null;
    }

    /**
     * A consulta `(doc, aparelho, aseq, podou)` dos envelopes e das bases que valem do espaço, dos documentos depois de `$depois`
     * (e até `$ate`, quando há): `[sql, parâmetros]`, com os nomes terminados em `$x` (para usar duas vezes no mesmo SQL).
     * X13-7: do que o aparelho podou só vêm os números acima de `podou` (que está na linha da base dele): de 1 a `podou`, o
     * que não está guardado está na base, e o servidor conta tudo como presente.
     */
    private static function cadeias(int $espaco, string $depois, ?string $ate, string $x): array
    {
        $p = ["e{$x}1" => $espaco, "d{$x}1" => $depois, "e{$x}2" => $espaco, "d{$x}2" => $depois, "e{$x}3" => $espaco, "d{$x}3" => $depois];
        if ($ate !== null) {
            $p += ["u{$x}1" => $ate, "u{$x}2" => $ate, "u{$x}3" => $ate];
        }
        $podas = "SELECT b.doc, b.aparelho, b.podou FROM doc_bases b WHERE b.espaco_id = :e{$x}3 AND b.doc > :d{$x}3" . ($ate === null ? '' : " AND b.doc <= :u{$x}3")
            . ' AND b.podou > 0 AND ' . self::BASE_VIVA;
        // o documento que a dona apagou pelo docs/apagar ainda está guardado, mas já não aparece (só o ciclo dele)
        $sql = "SELECT v.doc, v.aparelho, v.aseq, 0 AS podou FROM doc_envelopes v LEFT JOIN ($podas) q{$x} ON q{$x}.doc = v.doc AND q{$x}.aparelho = v.aparelho
              WHERE v.espaco_id = :e{$x}1 AND v.doc > :d{$x}1 AND (q{$x}.podou IS NULL OR v.aseq > q{$x}.podou)" . ($ate === null ? '' : " AND v.doc <= :u{$x}1")
            . ' AND (v.tipo >= 5 OR ' . Ciclo::semFimDoServidor('v.doc', 'v.espaco_id') . ')'
            . " UNION ALL SELECT b.doc, b.aparelho, b.aseq, b.podou FROM doc_bases b WHERE b.espaco_id = :e{$x}2 AND b.doc > :d{$x}2"
            . ($ate === null ? '' : " AND b.doc <= :u{$x}2") . ' AND ' . self::BASE_VIVA . ' AND ' . Ciclo::semFimDoServidor('b.doc', 'b.espaco_id');
        return [$sql, $p];
    }

    /**
     * As bases que valem no espaço (uma por documento e aparelho), na ordem do servidor; `$onde` estreita (com `b.`).
     * @return list<array{doc:string, id:string, aparelho:string, seq:int, tamanho:int, partes:int}>
     */
    private static function basesVivas(int $espaco, string $onde = '', array $p = []): array
    {
        $saida = [];
        foreach (Banco::linhas('SELECT b.doc, b.id, b.aparelho, b.aseq, b.tamanho, b.partes FROM doc_bases b WHERE b.espaco_id = :e AND ' . self::BASE_VIVA . ' AND ' . Ciclo::semFimDoServidor('b.doc', 'b.espaco_id') . $onde . ' ORDER BY b.seq', ['e' => $espaco] + $p) as $b) {
            $saida[] = ['doc' => (string) $b['doc'], 'id' => (string) $b['id'], 'aparelho' => (string) $b['aparelho'], 'seq' => (int) $b['aseq'], 'tamanho' => (int) $b['tamanho'], 'partes' => (int) $b['partes']];
        }
        return $saida;
    }

    private static function nomeValido(mixed $e): bool
    {
        return is_string($e) && preg_match('/^[A-Za-z0-9_-]{8,64}$/D', $e) === 1;
    }

    private static function docValido(mixed $d): bool
    {
        return is_string($d) && preg_match('/^[A-Za-z0-9._-]{1,128}$/D', $d) === 1;
    }

    /**
     * Uma lista JSON de textos (`["*","cap:a"]`); o que não for exatamente isso (vazio, `NULL`, estragado, objeto, item
     * que não é texto) é `null`.
     * @return list<string>|null
     */
    public static function lerListaJson(mixed $json): ?array
    {
        if (!is_string($json) || $json === '') {
            return null;
        }
        $d = json_decode($json, true);
        if (!is_array($d) || !array_is_list($d)) {
            return null;
        }
        foreach ($d as $x) {
            if (!is_string($x)) {
                return null;
            }
        }
        return $d;
    }

    /**
     * Os escopos de um membro em `doc_membros.escopos` (RA-1/B2). Só na lista `v: 1` vale `null` (acesso amplo, o
     * Maker); na `v: 2`, ou sem versão conhecida, o `NULL` ou estragado vira `[]` (nada), nunca acesso total. O dono não
     * passa por aqui (`podeVerDoc` olha o papel antes).
     * @return list<string>|null
     */
    public static function escoposDoMembro(mixed $versaoDaLista, mixed $json): ?array
    {
        if ((int) $versaoDaLista === 1) {
            return null;
        }
        return self::lerListaJson($json) ?? [];
    }

    /**
     * Os capítulos fechados do espaço (`doc_espacos.escopos_fechados`): `NULL` = nenhum; estragado = `['*']`, todos
     * fechados (RA-1/B2: na dúvida, quem tem só `'*'` não vê capítulo; o `cap:<tag>` explícito continua valendo).
     * @return list<string>
     */
    public static function fechadosDoEspaco(mixed $json): array
    {
        if ($json === null || $json === '') {
            return [];
        }
        return self::lerListaJson($json) ?? ['*'];
    }

    /** O escopo do documento (X9, idêntico ao `escopoDoDoc` do packages/sincronia). */
    public static function escopoDoDoc(string $doc): ?string
    {
        if (!self::docValido($doc)) {
            return null;
        }
        if (str_starts_with($doc, 'p.')) {
            return strlen($doc) > 2 ? 'plan' : null;
        }
        if (str_starts_with($doc, 'c.p.')) {
            return strlen($doc) > 4 ? 'plan' : null;
        }
        if (str_starts_with($doc, 'k.')) {
            return preg_match('/^k\.([0-9a-f]{16})\.[A-Za-z0-9._-]+$/D', $doc, $m) === 1 ? 'cap:' . $m[1] : null;
        }
        if (str_starts_with($doc, 'c.')) {
            if (preg_match('/^c\.([0-9a-f]{16})\.[A-Za-z0-9._-]+$/D', $doc, $m) === 1) {
                return 'cap:' . $m[1];
            }
            return preg_match('/^c\.[A-Za-z0-9_-]+$/D', $doc) === 1 ? 'capa' : null;
        }
        return 'capa';
    }

    public static function ehDocDeComentario(string $doc): bool
    {
        return str_starts_with($doc, 'c.');
    }

    /**
     * O membro com `$escopos` alcança o `$escopo`, com os capítulos `$fechados`? (o `temAcessoAoEscopo` do
     * packages/sincronia) `*` dá a capa, o planejamento, o `caps` e todo capítulo aberto; `caps` (B7) dá todo capítulo
     * aberto, também os que vierem; `cap:<tag>` explícito dá o capítulo mesmo fechado. O administrador não passa por
     * aqui (`podeVerDoc`).
     */
    public static function temAcessoAoEscopo(string $escopo, array $escopos, array $fechados): bool
    {
        if (in_array($escopo, $escopos, true)) {
            return true;
        }
        $capAberto = str_starts_with($escopo, 'cap:') && !in_array($escopo, $fechados, true) && !in_array('*', $fechados, true);
        if ($capAberto && in_array('caps', $escopos, true)) {
            return true;
        }
        if (!in_array('*', $escopos, true)) {
            return false;
        }
        if ($escopo === 'capa' || $escopo === 'plan' || $escopo === 'caps') {
            return true;
        }
        return $capAberto;
    }

    /** O membro lê o documento? O dono e (B7) o administrador leem todos, também os capítulos fechados. */
    public static function podeVerDoc(string $doc, ?string $papel, ?array $escopos, array $fechados): bool
    {
        if ($papel === null) {
            return false;
        }
        // o fim do espaço inteiro interessa a todo membro, seja qual for o escopo dele
        if ($papel === 'dono' || $escopos === null || Ciclo::ehReservado($doc)) {
            return true;
        }
        $escopo = self::escopoDoDoc($doc);
        return $escopo !== null && ($papel === 'admin' || self::temAcessoAoEscopo($escopo, $escopos, $fechados));
    }

    /**
     * RA-1/B6 (ponte 0.23.3): o `podeVerDoc` em SQL, para a consulta já trazer só os documentos que o membro vê:
     * `[condição, parâmetros]` sobre a coluna `$coluna`, com os nomes terminados em `$x`. Dono ou `escopos === null`:
     * sem filtro. A capa: o que não começa por `p.`, `k.` ou `c.`, e o `c.` seguido de `[A-Za-z0-9_-]+` sem ponto; o
     * plano: `p.` e `c.p.` com algo depois; o capítulo: `^[kc]\.<16 hex>\.<resto>`, com a tag nos 16 caracteres
     * depois do prefixo. A coluna `doc` é `ascii_bin`, então o `REGEXP` diferencia maiúsculas como o `preg_match`. O
     * `podeVerDoc` do PHP continua como segunda trava.
     * @return array{0: string, 1: array<string, string>}
     */
    public static function filtroDeVisao(?string $papel, ?array $escopos, array $fechados, string $coluna, string $x): array
    {
        if ($papel === null) {
            return ['0 = 1', []];
        }
        if ($papel === 'dono' || $escopos === null) {
            return ['1 = 1', []];
        }
        // B7: o administrador vê todo documento de nome válido (a capa, o plano e todo capítulo, também os fechados)
        $admin = $papel === 'admin';
        $tudo = $admin || in_array('*', $escopos, true);
        // os capítulos abertos, também os que vierem: `*` ou `caps` (B7)
        $abertos = $tudo || in_array('caps', $escopos, true);
        $resto = '[A-Za-z0-9._-]+$';
        $partes = ["$coluna REGEXP '^_espaco[.]'"];
        $p = [];
        if ($tudo || in_array('capa', $escopos, true)) {
            $partes[] = "($coluna NOT REGEXP '^[pkc][.]' OR $coluna REGEXP '^c[.][A-Za-z0-9_-]+$')";
        }
        if ($tudo || in_array('plan', $escopos, true)) {
            $partes[] = "$coluna REGEXP '^(p|c[.]p)[.].'";
        }
        $lista = static function (array $escopos, string $nome) use (&$p, $x): ?string {
            $tags = [];
            foreach ($escopos as $s) {
                if (is_string($s) && preg_match('/^cap:([0-9a-f]{16})$/D', $s, $m) === 1) {
                    $tags[$m[1]] = true;
                }
            }
            if ($tags === []) {
                return null;
            }
            $nomes = [];
            foreach (array_keys($tags) as $i => $t) {
                $nomes[] = ":{$nome}{$x}{$i}";
                $p["{$nome}{$x}{$i}"] = (string) $t;
            }
            return implode(', ', $nomes);
        };
        $tag = "SUBSTRING($coluna, 3, 16)";
        $cap = "$coluna REGEXP '^[kc][.][0-9a-f]{16}[.]$resto'";
        $listados = $lista($escopos, 'vc');
        if ($admin) {
            $partes[] = $cap;
        } elseif ($abertos && !in_array('*', $fechados, true)) {
            $fechadas = $lista($fechados, 'vf');
            $partes[] = $fechadas === null ? $cap : "($cap AND ($tag NOT IN ($fechadas)" . ($listados === null ? '' : " OR $tag IN ($listados)") . '))';
        } elseif ($listados !== null) {
            $partes[] = "($cap AND $tag IN ($listados))";
        }
        return ['(' . implode(' OR ', $partes) . ')', $p];
    }

    public static function podeEscreverDoc(string $doc, ?string $papel, ?array $escopos, array $fechados): bool
    {
        if (!self::podeVerDoc($doc, $papel, $escopos, $fechados)) {
            return false;
        }
        if ($papel === 'dono' || $papel === 'admin') {
            return true;
        }
        if ($papel === 'leitor') {
            return false;
        }
        if ($papel === 'comentador') {
            return self::ehDocDeComentario($doc);
        }
        // B7: na `v: 2`, o `historia` (a capa sem `c.`: a ficha e o esqueleto dos capítulos) é só do dono e do
        // administrador; o escritor (o Coautor) e o `editor` antigo, com qualquer escopo, só leem ali
        if ($escopos !== null && self::escopoDoDoc($doc) === 'capa' && !self::ehDocDeComentario($doc)) {
            return false;
        }
        return $papel === 'editor' || $papel === 'escritor';
    }

    /**
     * O nome do espaço da pessoa (R2e M1; especificação §5.1): b64u(SHA-256("ekfrase-espaco" ‖ os 16 bytes do
     * endereço ‖ os 16 bytes do sal)). O sal errado ou que falta: `null`.
     */
    public static function nomeDaPessoa(string $endereco, mixed $sal): ?string
    {
        $s = Cripto::b64u($sal, 16);
        if ($s === null || preg_match('/^[0-9a-f]{32}$/D', $endereco) !== 1) {
            return null;
        }
        return Cripto::paraB64u(hash('sha256', 'ekfrase-espaco' . hex2bin($endereco) . $s, true));
    }

    /**
     * O espaço de que a conta é membro: `{id, papel, dono}`; senão 404 `espaco`. Com `$criar`, nasce (a conta é a
     * dona), até `espacos_por_conta` (1000) espaços por conta: acima, `espacos` 413 (R2e A1). O nome que nasce tem de
     * ser o da pessoa da conta com o `$sal` (R2e M1): senão `espaco-alheio` 403, exista o espaço ou não (a resposta
     * não diz a quem não é membro se o nome existe).
     */
    private static function espaco(mixed $nome, int $conta, bool $criar = false, mixed $sal = null): array
    {
        if (!self::nomeValido($nome)) {
            Resposta::erro('dados');
        }
        $sql = 'SELECT e.id, e.nome, e.dono_conta, e.escopos_fechados, e.lista_v, m.papel, m.escopos,
                       (SELECT r.id FROM doc_registro r WHERE r.espaco_id = e.id ORDER BY r.n DESC LIMIT 1) AS lista
                  FROM doc_espacos e JOIN doc_membros m ON m.espaco_id = e.id AND m.conta_id = :c WHERE e.nome = :n';
        $l = Banco::linha($sql, ['c' => $conta, 'n' => $nome]);
        if ($l === null && $criar) {
            $pessoa = Banco::valor('SELECT endereco FROM id_pessoas WHERE conta_id = :c', ['c' => $conta]);
            if ($pessoa === null) {
                Resposta::erro('antiga', 409);
            }
            $certo = self::nomeDaPessoa((string) $pessoa, $sal);
            if ($certo === null || !hash_equals($certo, (string) $nome)) {
                Resposta::erro('espaco-alheio', 403);
            }
        }
        if ($l === null && $criar && Banco::valor('SELECT 1 FROM doc_espacos WHERE nome = :n', ['n' => $nome]) === null) {
            $maximo = self::limite('espacos_por_conta', self::ESPACOS_POR_CONTA);
            // os que acabaram (só a casca, com a lápide) não contam
            $sqlQuantos = "SELECT COUNT(*) FROM doc_espacos e WHERE e.dono_conta = :c AND NOT EXISTS (SELECT 1 FROM doc_apagados a WHERE a.espaco_id = e.id AND a.doc = CONCAT('" . Ciclo::PREFIXO . "', e.nome))";
            if ((int) Banco::valor($sqlQuantos, ['c' => $conta]) >= $maximo) {
                Resposta::erro('espacos', 413, ['maximo' => $maximo]);
            }
            $st = Banco::executar('INSERT IGNORE INTO doc_espacos (nome, dono_conta) VALUES (:n, :c)', ['n' => $nome, 'c' => $conta]);
            if ($st->rowCount() === 1) {
                Banco::executar("INSERT INTO doc_membros (espaco_id, conta_id, papel) VALUES (:e, :c, 'dono')", ['e' => (int) Banco::pdo()->lastInsertId(), 'c' => $conta]);
            }
            $l = Banco::linha($sql, ['c' => $conta, 'n' => $nome]);
        }
        if ($l === null) {
            Resposta::erro('espaco', 404);
        }
        return [
            'id' => (int) $l['id'],
            'nome' => (string) $l['nome'],
            'papel' => (string) $l['papel'],
            'dono' => (int) $l['dono_conta'],
            'escopos' => self::escoposDoMembro($l['lista_v'], $l['escopos']),
            'fechados' => self::fechadosDoEspaco($l['escopos_fechados']),
            'lista_v' => $l['lista_v'] === null ? null : (int) $l['lista_v'],
            // a última entrada da lista de membros nesta hora (`listaMudou`)
            'lista' => $l['lista'],
        ];
    }

    /**
     * A lista de membros mudou depois que o pedido começou: o envelope passa de novo pela `recusa`, com o espaço travado. Sem
     * isto, o que quem foi tirado estava mandando nesse instante entraria depois do marco dele.
     */
    private static function listaMudou(array $esp, array $e): ?string
    {
        $l = (array) Banco::linha(
            'SELECT e.escopos_fechados, (SELECT r.id FROM doc_registro r WHERE r.espaco_id = e.id ORDER BY r.n DESC LIMIT 1) AS lista FROM doc_espacos e WHERE e.id = :e',
            ['e' => $esp['id']]
        );
        if ($l['lista'] === $esp['lista']) {
            return null;
        }
        self::$aparelhos = [];
        return self::recusa(['fechados' => self::fechadosDoEspaco($l['escopos_fechados'])] + $esp, $e, [$e['tipo']]);
    }

    /** @var array<string, array> */
    private static array $aparelhos = [];

    /**
     * O aparelho que fez o envelope, visto pelo espaço: `{publica, papel}` ou `{erro}` (`desconhecido`, `revogado`).
     * Tem de estar apresentado por uma conta membro, ser da pessoa de agora dela e não ter sido revogado nem tirado.
     */
    private static function aparelhoNoEspaco(int $espaco, string $endereco): array
    {
        $chave = $espaco . ':' . $endereco;
        if (isset(self::$aparelhos[$chave])) {
            return self::$aparelhos[$chave];
        }
        $linhas = Banco::linhas(
            'SELECT a.certificado, a.revogado_em, a.tirado_em, m.papel, m.escopos, e.lista_v, p.endereco AS pessoa
               FROM id_aparelhos a
               JOIN doc_membros m ON m.conta_id = a.conta_id AND m.espaco_id = :e
               JOIN doc_espacos e ON e.id = m.espaco_id
               JOIN id_pessoas p ON p.conta_id = a.conta_id
              WHERE a.endereco = :a',
            ['e' => $espaco, 'a' => $endereco]
        );
        $r = ['erro' => 'desconhecido'];
        foreach ($linhas as $l) {
            $cert = json_decode((string) $l['certificado'], true);
            $pub = is_array($cert) && is_array($cert['aparelho'] ?? null) ? Cripto::b64u($cert['aparelho']['assinar'] ?? null, 32) : null;
            $dele = is_array($cert) && is_array($cert['pessoa'] ?? null) && ($pp = Cripto::publicas($cert['pessoa'])) !== null && $pp['endereco'] === (string) $l['pessoa'];
            if ($pub === null || !$dele) {
                continue;
            }
            if ($l['revogado_em'] !== null || $l['tirado_em'] !== null) {
                $r = ['erro' => 'revogado'];
                continue;
            }
            $r = ['publica' => $pub, 'papel' => (string) $l['papel'], 'escopos' => self::escoposDoMembro($l['lista_v'], $l['escopos']), 'lista_v' => $l['lista_v']];
            break;
        }
        return self::$aparelhos[$chave] = $r;
    }

    /** As conferências de um envelope que não dependem do banco travado; `null` = passou. */
    private static function recusa(array $esp, ?array $e, array $tipos): ?string
    {
        if ($e === null) {
            return 'formato';
        }
        if (!in_array($e['tipo'], $tipos, true)) {
            return 'tipo';
        }
        $reservado = Ciclo::reservado($esp['nome']);
        $doCiclo = Ciclo::ehDoCiclo($e['tipo']);
        // o fim de um espaço não vale noutro
        if (Ciclo::ehReservado($e['doc']) && $e['doc'] !== $reservado) {
            return 'formato';
        }
        if (!$doCiclo && (Ciclo::acabou($esp['id'], $reservado, $e)['motivo'] ?? null) === 'apagado') {
            return 'apagado';
        }
        $a = self::aparelhoNoEspaco($esp['id'], $e['aparelho']);
        if (isset($a['erro'])) {
            return $a['erro'];
        }
        if (!EnvelopeDoc::conferir($e, $a['publica'])) {
            return 'assinatura';
        }
        if ($doCiclo) {
            if (!Ciclo::pode($esp, $e, $a) || Ciclo::citaDeFora($esp['id'], array_map('strval', array_keys($e['claro']['documentos'] ?? [])))) {
                return 'sem-permissao';
            }
        } elseif ($e['tipo'] === 'presenca') {
            if (!self::podeVerDoc($e['doc'], $a['papel'], $a['escopos'], $esp['fechados'])) {
                return 'sem-permissao';
            }
        } else {
            // X13-7: a base também é de quem só escreve ou comenta (quem a recebe usa dela só o que é do autor)
            if (!self::podeEscreverDoc($e['doc'], $a['papel'], $a['escopos'], $esp['fechados'])) {
                return 'sem-permissao';
            }
        }
        return null;
    }

    /**
     * A cadeia do aparelho, com o espaço travado: `repetido` (o mesmo envelope), `bifurcacao` (outro no mesmo lugar,
     * ou um vizinho que não bate) ou `null` (cabe).
     */
    private static function cadeia(int $espaco, array $e): ?string
    {
        $p = ['e' => $espaco, 'd' => $e['doc'], 'a' => $e['aparelho']];
        $vizinhos = Banco::linhas(
            'SELECT aseq, id, anterior FROM doc_envelopes WHERE espaco_id = :e AND doc = :d AND aparelho = :a AND aseq BETWEEN :s0 AND :s1
             UNION ALL
             SELECT aseq, id, anterior FROM doc_bases WHERE espaco_id = :e2 AND doc = :d2 AND aparelho = :a2 AND aseq BETWEEN :s2 AND :s3',
            $p + ['s0' => $e['seq'] - 1, 's1' => $e['seq'] + 1, 'e2' => $espaco, 'd2' => $e['doc'], 'a2' => $e['aparelho'], 's2' => $e['seq'] - 1, 's3' => $e['seq'] + 1]
        );
        foreach ($vizinhos as $v) {
            $s = (int) $v['aseq'];
            if ($s === $e['seq']) {
                return (string) $v['id'] === $e['id'] ? 'repetido' : 'bifurcacao';
            }
        }
        // o que o próprio aparelho podou não volta: a base dele o cobre
        if (!Ciclo::ehDoCiclo($e['tipo']) && $e['seq'] <= self::podou($espaco, $e['doc'], $e['aparelho'])) {
            return 'repetido';
        }
        foreach ($vizinhos as $v) {
            $s = (int) $v['aseq'];
            if (($s === $e['seq'] - 1 && (string) $v['id'] !== $e['anterior']) || ($s === $e['seq'] + 1 && (string) $v['anterior'] !== $e['id'])) {
                return 'bifurcacao';
            }
        }
        return null;
    }

    /** Até que número o aparelho podou a cadeia dele no documento (0 = nada). */
    private static function podou(int $espaco, string $doc, string $aparelho): int
    {
        return (int) Banco::valor('SELECT podou FROM doc_bases WHERE espaco_id = :e AND doc = :d AND aparelho = :a AND atual = 1', ['e' => $espaco, 'd' => $doc, 'a' => $aparelho]);
    }

    /** Roda `$f` numa transação com o espaço travado (o contador), refeita se o banco acusar impasse. */
    public static function travado(int $espaco, callable $f): mixed
    {
        $pdo = Banco::pdo();
        for ($tentativa = 1; ; $tentativa++) {
            $pdo->beginTransaction();
            try {
                $contador = (array) Banco::linha('SELECT seq, bytes FROM doc_espacos WHERE id = :e FOR UPDATE', ['e' => $espaco]);
                $r = $f((int) $contador['seq'], (int) $contador['bytes']);
                $pdo->commit();
                return $r;
            } catch (\Throwable $ex) {
                if ($pdo->inTransaction()) {
                    $pdo->rollBack();
                }
                $impasse = $ex instanceof PDOException && in_array((int) ($ex->errorInfo[1] ?? 0), [1205, 1213], true);
                if (!$impasse || $tentativa >= 3) {
                    throw $ex;
                }
            }
        }
    }

    private static function inteiro(mixed $v, int $padrao, int $min, int $max): int
    {
        if ($v === null) {
            return $padrao;
        }
        if (!is_string($v) && !is_int($v)) {
            Resposta::erro('dados');
        }
        $v = (string) $v;
        if (preg_match('/^\d{1,18}$/D', $v) !== 1 || (int) $v < $min || (int) $v > $max) {
            Resposta::erro('dados');
        }
        return (int) $v;
    }

    // ---------- as rotas ----------

    /**
     * GET docs/espacos: os espaços de que a conta é membro, e `grava` (X6): se esta conta pode gravar documentos agora (o
     * interruptor, `exigirAberto`). O app só passa a guardar no núcleo quando pode (o Maker continua no caminho de antes).
     * Desde a AP-2, `ciclo: 1` e, no espaço com um fim valendo, `fim: {id, definitivo}`; o que já acabou para todos os
     * aparelhos (a lápide saiu) não aparece mais.
     */
    public static function espacos(): void
    {
        $conta = self::conta();
        $lista = [];
        $fins = Ciclo::dosEspacos($conta);
        foreach (Banco::linhas('SELECT e.id, e.nome, m.papel, e.criado_em FROM doc_espacos e JOIN doc_membros m ON m.espaco_id = e.id WHERE m.conta_id = :c ORDER BY e.id', ['c' => $conta]) as $l) {
            if (isset($fins['sairam'][(int) $l['id']])) {
                continue;
            }
            $fim = $fins['fins'][(int) $l['id']] ?? null;
            $lista[] = ['espaco' => (string) $l['nome'], 'papel' => (string) $l['papel'], 'criado_em' => (string) $l['criado_em']] + ($fim === null ? [] : ['fim' => $fim]);
        }
        $aberto = self::abertoATodos() || Conta::ehEquipe($conta);
        Resposta::ok(['espacos' => $lista, 'grava' => $aberto, 'ciclo' => 1]);
    }

    /**
     * POST docs/apagar {espaco} (X6): a dona apaga um espaço inteiro (os envelopes, as bases, a presença e os membros
     * vão junto; a cota volta). Só a conta dona: quem é só membro recebe `dono` 403; quem não é membro, `espaco` 404.
     *
     * POST docs/apagar {espaco, doc} (X7-1b, ponte 0.18.0): a dona apaga UM documento e fica a marca em `doc_apagados`:
     * daí em diante `docs/enviar`, `docs/base` e `docs/presenca` recusam esse documento (`apagado`), para um aparelho
     * atrasado não o mandar de volta. Desde a AP-2 é um fim feito pelo servidor (ciclo/ §8): o documento some já das
     * respostas, e os bytes dele saem (e a cota volta) 48 h depois. Apagar de novo, ou um documento que o servidor nunca
     * viu, também responde `{ok: true}`.
     */
    public static function apagar(): void
    {
        Sessao::exigirCsrf();
        $conta = self::conta();
        self::travarConta($conta);
        $j = Entrada::json();
        $e = self::espaco($j['espaco'] ?? null, $conta);
        if ($e['dono'] !== $conta) {
            Resposta::erro('dono', 403);
        }
        if (!array_key_exists('doc', $j)) {
            Banco::executar('DELETE FROM doc_espacos WHERE id = :e AND dono_conta = :c', ['e' => $e['id'], 'c' => $conta]);
            Resposta::ok();
        }
        $doc = $j['doc'];
        // o fim do espaço inteiro é só o assinado
        if (!self::docValido($doc) || Ciclo::ehReservado($doc)) {
            Resposta::erro('dados');
        }
        Ciclo::vencer($e['id']);
        self::travado($e['id'], static function () use ($e, $doc): bool {
            $p = ['e' => $e['id'], 'd' => $doc];
            $tinha = Banco::valor('SELECT 1 FROM doc_envelopes WHERE espaco_id = :e AND doc = :d AND tipo < 5 LIMIT 1', $p) !== null
                || Banco::valor('SELECT 1 FROM doc_bases WHERE espaco_id = :e AND doc = :d LIMIT 1', $p) !== null;
            Banco::executar('DELETE FROM doc_presenca WHERE espaco_id = :e AND doc = :d', $p);
            // a marca de um documento que o servidor guardava fica sempre; a de um que ele nunca viu, só até o teto
            // (senão a dona encheria a tabela de nomes inventados)
            if ($tinha || (int) Banco::valor('SELECT COUNT(*) FROM doc_apagados WHERE espaco_id = :e', ['e' => $e['id']]) < self::APAGADOS_POR_ESPACO) {
                Banco::executar('INSERT IGNORE INTO doc_apagados (espaco_id, doc) VALUES (:e, :d)', $p);
            }
            if ($tinha) {
                Ciclo::fimDoServidor($e['id'], $doc);
            }
            return true;
        });
        Resposta::ok();
    }

    /**
     * Os intervalos `[de, até]` de um pedido de poda, em ordem, sem se tocar e todos abaixo de `$teto`; senão, `null`.
     * @return list<array{0:int, 1:int}>|null
     */
    private static function intervalos(mixed $v, int $teto): ?array
    {
        if (!is_array($v) || !array_is_list($v) || $v === [] || count($v) > self::INTERVALOS_DA_PODA) {
            return null;
        }
        $livre = 1;
        foreach ($v as $x) {
            if (!is_array($x) || !array_is_list($x) || count($x) !== 2 || !is_int($x[0]) || !is_int($x[1]) || $x[0] < $livre || $x[1] < $x[0] || $x[1] >= $teto) {
                return null;
            }
            $livre = $x[1] + 2;
        }
        return $v;
    }

    /**
     * POST docs/podar {espaco, doc, base, sai} (X13-7, ponte 0.28.0; envelopes §3.1): o aparelho desta sessão pede para apagar
     * as mudanças DELE que a base de agora dele cobre. A ponte não abre a base: ela leva tudo o que o próprio aparelho escreveu
     * antes dela, e só ele responde por isso. O que o pedido não cita tem de estar guardado aqui (`falta`): depois da poda, todo
     * número até a base ou está na base ou está aqui. Resposta: `{podou}`. Erros: `dados`, `aparelho` 403 (a sessão sem aparelho,
     * ou ele saiu da conta), `base` 409 (não é a de agora dele), `falta` 409 e `fim` 409 (o documento está na lixeira ou acabou).
     */
    public static function podar(): void
    {
        Sessao::exigirCsrf();
        $conta = self::conta();
        self::travarConta($conta);
        $j = Entrada::json();
        $esp = self::espaco($j['espaco'] ?? null, $conta);
        $doc = $j['doc'] ?? null;
        $id = $j['base'] ?? null;
        if (!self::docValido($doc) || Ciclo::ehReservado($doc) || Cripto::b64u($id, 32) === null) {
            Resposta::erro('dados');
        }
        $aparelho = Sessao::aparelho();
        if ($aparelho === null || Banco::valor('SELECT 1 FROM id_aparelhos WHERE conta_id = :c AND endereco = :a AND revogado_em IS NULL AND tirado_em IS NULL', ['c' => $conta, 'a' => $aparelho]) === null) {
            Resposta::erro('aparelho', 403);
        }
        Ciclo::vencer($esp['id']);
        $r = self::travado($esp['id'], static function (int $contador, int $bytesDoEspaco) use ($esp, $doc, $id, $aparelho, $j): int|string {
            if (Ciclo::temFimQueVale($esp['id'], $doc, Ciclo::reservado($esp['nome']))) {
                return 'fim';
            }
            $daqui = ['e' => $esp['id'], 'd' => $doc, 'a' => $aparelho];
            $seq = (int) Banco::valor('SELECT aseq FROM doc_bases WHERE espaco_id = :e AND doc = :d AND aparelho = :a AND id = :i AND atual = 1', $daqui + ['i' => $id]);
            if ($seq === 0) {
                return 'base';
            }
            $sai = self::intervalos($j['sai'] ?? null, $seq);
            if ($sai === null) {
                return 'dados';
            }
            $deste = 'v.espaco_id = :e AND v.doc = :d AND v.aparelho = :a AND v.aseq BETWEEN :s1 AND :s2';
            $livre = 1;
            foreach ([...$sai, [$seq, $seq]] as [$de, $ate]) {
                if ($de > $livre && (int) Banco::valor("SELECT COUNT(*) FROM doc_envelopes v WHERE $deste", $daqui + ['s1' => $livre, 's2' => $de - 1]) !== $de - $livre) {
                    return 'falta';
                }
                $livre = $ate + 1;
            }
            $bytes = 0;
            foreach ($sai as [$de, $ate]) {
                $p = $daqui + ['s1' => $de, 's2' => $ate];
                $bytes += (int) Banco::valor("SELECT COALESCE(SUM(v.tamanho), 0) FROM doc_envelopes v WHERE $deste AND v.tipo < 5", $p);
                Banco::executar("DELETE p FROM doc_base_pedacos p JOIN doc_envelopes v ON v.espaco_id = p.espaco_id AND v.id = p.id WHERE $deste AND v.tipo < 5 AND v.partes > 0", $p);
                Banco::executar("DELETE v FROM doc_envelopes v WHERE $deste AND v.tipo < 5", $p);
            }
            Banco::executar('UPDATE doc_espacos SET bytes = :b WHERE id = :e', ['b' => max(0, $bytesDoEspaco - $bytes), 'e' => $esp['id']]);
            Banco::executar('UPDATE doc_bases SET podou = :p WHERE espaco_id = :e AND doc = :d AND aparelho = :a AND aseq = :s', $daqui + ['p' => $seq - 1, 's' => $seq]);
            return $seq - 1;
        });
        if (is_string($r)) {
            Resposta::erro($r, $r === 'dados' ? 400 : 409);
        }
        Resposta::ok(['podou' => $r]);
    }

    /**
     * O que decide se um envelope conferido cabe, com o espaço travado: a resposta (`repetido` ou a recusa) ou `null` = cabe.
     * De novo aqui o que a `recusa` já olhou: a dona pode ter apagado o documento no meio.
     */
    private static function antesDeGravar(array $esp, array $e): ?array
    {
        $reservado = Ciclo::reservado($esp['nome']);
        $doCiclo = Ciclo::ehDoCiclo($e['tipo']);
        $acabou = $doCiclo ? null : Ciclo::acabou($esp['id'], $reservado, $e);
        if (($acabou['motivo'] ?? null) === 'apagado') {
            return ['r' => 'recusado'] + $acabou;
        }
        $conhecido = $doCiclo ? Ciclo::conhecido($esp['id'], $e) : null;
        if ($conhecido !== null) {
            return $conhecido;
        }
        $c = self::cadeia($esp['id'], $e);
        if ($c === 'bifurcacao') {
            return ['r' => 'recusado', 'motivo' => 'bifurcacao'];
        }
        if ($c === 'repetido') {
            $s = Banco::valor('SELECT seq FROM doc_envelopes WHERE espaco_id = :e AND doc = :d AND aparelho = :a AND aseq = :s', ['e' => $esp['id'], 'd' => $e['doc'], 'a' => $e['aparelho'], 's' => $e['seq']]);
            return ['r' => 'repetido', 'id' => $e['id']] + ($s === null ? [] : ['seq' => (int) $s]);
        }
        // o que a nuvem já tinha é `repetido` mesmo depois do fim; o que é novo e passa do retrato dele não entra
        if ($acabou !== null) {
            return ['r' => 'recusado'] + $acabou;
        }
        $motivo = self::listaMudou($esp, $e) ?? ($doCiclo ? Ciclo::naoCabe($esp['id'], $reservado, $e) : null) ?? self::alemDaCadeia($esp['id'], $e);
        return $motivo === null ? null : ['r' => 'recusado', 'motivo' => $motivo];
    }

    /**
     * Grava em `doc_envelopes` uma atualização ou um envelope do ciclo, com o espaço travado. `$partes` > 0 = os bytes já
     * estão nos pedaços (RA-1/M3) e `$corpo` vem vazio. Os do ciclo passam da cota até `Ciclo::FOLGA`: com ela cheia, a
     * pessoa ainda consegue apagar.
     */
    private static function gravar(array $esp, array $e, int $seq, int $bytes, int $cota, int $conta, string $corpo, int $partes): array
    {
        $antes = self::antesDeGravar($esp, $e);
        if ($antes !== null) {
            return $antes;
        }
        $doCiclo = Ciclo::ehDoCiclo($e['tipo']);
        // a cota de novo, agora com o espaço travado (outro membro pode ter gravado no meio: R2e B2)
        if ($bytes + $e['tamanho'] > $cota + ($doCiclo ? Ciclo::FOLGA : 0)) {
            return ['r' => 'recusado', 'motivo' => 'cota'];
        }
        $novo = $seq + 1;
        Banco::executar(
            'INSERT INTO doc_envelopes (espaco_id, seq, doc, tipo, aparelho, aseq, id, anterior, tamanho, bytes, partes, conta_id) VALUES (:e, :q, :d, :y, :a, :s, :i, :n, :t, :b, :p, :c)',
            ['e' => $esp['id'], 'q' => $novo, 'd' => $e['doc'], 'y' => array_search($e['tipo'], EnvelopeDoc::TIPOS, true), 'a' => $e['aparelho'], 's' => $e['seq'], 'i' => $e['id'], 'n' => $e['anterior'], 't' => $e['tamanho'], 'b' => $corpo, 'p' => $partes, 'c' => $conta]
        );
        Banco::executar('UPDATE doc_espacos SET seq = :q, bytes = :b WHERE id = :e', ['q' => $novo, 'b' => $bytes + $e['tamanho'], 'e' => $esp['id']]);
        if ($doCiclo) {
            Ciclo::entrou($esp['id'], Ciclo::reservado($esp['nome']), $e, $novo);
        }
        return ['r' => 'aceito', 'id' => $e['id'], 'seq' => $novo];
    }

    /**
     * POST docs/enviar {espaco, envelopes: [b64u…]} (1 a 200; até 4 MiB somados; cada um até `pedaco`): as
     * atualizações e, desde a AP-2, o fim, a volta e o ciente (a base vai por docs/base, a presença por docs/presenca).
     * Cada um responde na ordem: `{r: aceito, id, seq}`, `{r: repetido, id, seq}` (com `definitivo: true` no fim que já
     * passou das 48 h) ou `{r: recusado, motivo}` (com `fim: <id>` quando o motivo é `fim`). Pedido inteiro: `vazio`,
     * `muitos`, `grande` (413), `cota` (413).
     */
    public static function enviar(): void
    {
        Sessao::exigirCsrf();
        Chaves::exigirSodium();
        $conta = self::conta();
        self::exigirAberto($conta);
        self::travarConta($conta);
        self::faxina();
        $j = Entrada::json();
        $lista = $j['envelopes'] ?? null;
        if (!is_array($lista) || $lista === [] || !array_is_list($lista)) {
            Resposta::erro('vazio');
        }
        if (count($lista) > self::ENVELOPES_POR_PEDIDO) {
            Resposta::erro('muitos', 400, ['maximo' => self::ENVELOPES_POR_PEDIDO]);
        }
        $esp = self::espaco($j['espaco'] ?? null, $conta, true, $j['sal'] ?? null);
        $maximo = self::pedaco();
        $itens = [];
        $total = 0;
        $soCiclo = true;
        foreach ($lista as $b64) {
            $bytes = EnvelopeDoc::deB64u($b64, $maximo);
            if ($bytes === null) {
                $itens[] = ['recusa' => is_string($b64) && strlen($b64) > intdiv($maximo * 4 + 2, 3) ? 'grande' : 'formato'];
                continue;
            }
            $total += strlen($bytes);
            $e = EnvelopeDoc::ler($bytes);
            $soCiclo = $soCiclo && $e !== null && Ciclo::ehDoCiclo($e['tipo']);
            $itens[] = ['bytes' => $bytes, 'e' => $e];
        }
        if ($total > self::BYTES_POR_PEDIDO) {
            Resposta::erro('grande', 413, ['maximo' => self::BYTES_POR_PEDIDO]);
        }
        self::usar($conta, $total);
        Ciclo::vencer($esp['id']);
        $cota = self::cota();
        // com a cota cheia ainda dá para apagar: o pedido só com envelopes do ciclo tem uma folga
        $folga = $soCiclo ? Ciclo::FOLGA : 0;
        if ((int) Banco::valor('SELECT bytes FROM doc_espacos WHERE id = :e', ['e' => $esp['id']]) + $total > $cota + $folga) {
            Resposta::erro('cota', 413, ['cota_mb' => intdiv($cota, 1024 * 1024)]);
        }
        self::exigirCotaDaConta($esp['dono'], $total - $folga);
        $resultados = [];
        foreach ($itens as $i) {
            if (isset($i['recusa'])) {
                $resultados[] = ['r' => 'recusado', 'motivo' => $i['recusa']];
                continue;
            }
            $e = $i['e'];
            // o do ciclo que já passou por aqui é `repetido` mesmo que quem o assinou tenha saído do espaço depois: é assim
            // que o aparelho que ficou fora aprende que as 48 h passaram, também quando a lápide já saiu
            $conhecido = $e !== null && Ciclo::ehDoCiclo($e['tipo']) ? Ciclo::conhecido($esp['id'], $e) : null;
            if ($conhecido !== null) {
                $resultados[] = $conhecido;
                continue;
            }
            $recusa = self::recusa($esp, $e, ['atualizacao', 'fim', 'volta', 'ciente']);
            if ($recusa !== null) {
                $resultados[] = ['r' => 'recusado', 'motivo' => $recusa];
                continue;
            }
            $resultados[] = self::travado(
                $esp['id'],
                static fn (int $seq, int $bytes): array => self::gravar($esp, $e, $seq, $bytes, $cota, $conta, $i['bytes'], 0)
            );
        }
        // o que este pedido já deixou vencido (o último ciente que faltava, o fim que chegou tarde)
        Ciclo::vencer($esp['id']);
        Resposta::ok(['resultados' => $resultados]);
    }

    /**
     * GET docs/mudancas?espaco=&desde=&limite=: os envelopes depois do cursor, na ordem do servidor. A página fecha em
     * 500 envelopes (ou `limite`) ou 4 MiB: `{envelopes: [{seq, b}], cursor, mais, bases}`. `bases` = as bases novas no
     * trecho (`{doc, id, aparelho, seq, tamanho, partes}`; os bytes vêm por docs/base). A atualização grande (RA-1/M3)
     * vem no lugar dela, sem `b`: `{seq, doc, id, aparelho, aseq, tamanho, partes}`; os bytes vêm por docs/base, e ela não
     * conta nos 4 MiB da página. O app de antes da 0.23.0 pula a entrada sem `b`. O fim, a volta e o ciente vêm como os
     * outros. `definitivos` (AP-2) = os fins que passaram das 48 h nesse trecho, `{doc, fim}`.
     */
    public static function mudancas(): void
    {
        $conta = self::conta();
        $esp = self::espaco($_GET['espaco'] ?? null, $conta);
        $desde = self::inteiro($_GET['desde'] ?? null, 0, 0, PHP_INT_MAX);
        $limite = self::inteiro($_GET['limite'] ?? null, self::PAGINA_ENVELOPES, 1, self::PAGINA_ENVELOPES);
        Ciclo::vencer($esp['id']);
        // o retrato do contador primeiro: tudo até ele já está gravado (o contador e a linha entram juntos)
        $agora = (int) Banco::valor('SELECT seq FROM doc_espacos WHERE id = :e', ['e' => $esp['id']]);
        $st = Banco::executar(
            // Semgrep: falso positivo, o LIMIT é um inteiro já conferido por self::inteiro e os valores vão como parâmetros
            // nosemgrep: php.lang.security.injection.tainted-sql-string.tainted-sql-string
            'SELECT seq, doc, tipo, aparelho, aseq, id, tamanho, partes, bytes FROM doc_envelopes WHERE espaco_id = :e AND seq > :d AND seq <= :a ORDER BY seq LIMIT ' . ($limite + 1),
            ['e' => $esp['id'], 'd' => $desde, 'a' => $agora]
        );
        $saida = [];
        $soma = 0;
        $lidos = 0;
        $cursor = $desde;
        $escondidos = Ciclo::escondidos($esp['id']);
        $mais = false;
        while (($l = $st->fetch()) !== false) {
            $lidos++;
            $grande = (int) $l['partes'] > 0;
            $peso = $grande ? 0 : (int) $l['tamanho'];
            if ($lidos > $limite || ($saida !== [] && $soma + $peso > self::PAGINA_BYTES)) {
                $mais = true;
                break;
            }
            $cursor = (int) $l['seq'];
            if (((int) $l['tipo'] < 5 && isset($escondidos[(string) $l['doc']])) || !self::podeVerDoc((string) $l['doc'], $esp['papel'], $esp['escopos'], $esp['fechados'])) {
                continue;
            }
            $saida[] = $grande
                ? ['seq' => $cursor, 'doc' => (string) $l['doc'], 'id' => (string) $l['id'], 'aparelho' => (string) $l['aparelho'], 'aseq' => (int) $l['aseq'], 'tamanho' => (int) $l['tamanho'], 'partes' => (int) $l['partes']]
                : ['seq' => $cursor, 'b' => Cripto::paraB64u((string) $l['bytes'])];
            $soma += $peso;
        }
        $st->closeCursor();
        if (!$mais) {
            $cursor = max($cursor, $agora);
        }
        // os fins que ficaram definitivos no trecho; se passam do teto, a página fecha no último deles
        $definitivos = Ciclo::definitivos($esp['id'], $desde, $cursor, self::DEFINITIVOS_POR_PAGINA + 1);
        if (count($definitivos) > self::DEFINITIVOS_POR_PAGINA) {
            array_pop($definitivos);
            $cursor = $definitivos[count($definitivos) - 1]['seq'];
            $mais = true;
            $saida = array_values(array_filter($saida, static fn (array $x): bool => $x['seq'] <= $cursor));
        }
        $definitivos = array_values(array_filter($definitivos, static fn (array $f): bool => self::podeVerDoc($f['doc'], $esp['papel'], $esp['escopos'], $esp['fechados'])));
        // as bases novas nesse trecho (a base anda o contador, mas os bytes dela vêm por docs/base)
        $bases = array_values(array_filter(
            self::basesVivas($esp['id'], ' AND b.seq > :d AND b.seq <= :c', ['d' => $desde, 'c' => $cursor]),
            static fn (array $b): bool => self::podeVerDoc($b['doc'], $esp['papel'], $esp['escopos'], $esp['fechados'])
        ));
        Resposta::ok([
            'envelopes' => $saida,
            'cursor' => $cursor,
            'mais' => $mais,
            'bases' => $bases,
            'definitivos' => array_map(static fn (array $f): array => ['doc' => $f['doc'], 'fim' => $f['fim']], $definitivos),
        ]);
    }

    /**
     * GET docs/fronteira?espaco=&depois=: o que o servidor tem (a troca "o que eu tenho", transporte §2), EM PÁGINAS por
     * documento (R2e M6): até FRONTEIRA_DOCS documentos depois de `depois`, ou menos se os números listados passam de
     * FRONTEIRA_SEQS; `mais` e `depois` dizem como pedir a seguinte. Os `seqs` de todos os pares numa consulta só. Para cada documento
     * e aparelho, o maior `aseq` (`ate`) e quantos (`n`, contando as bases); se faltar algum no meio, os números
     * (`seqs`, até 2000). Mais as bases de cada documento (uma por aparelho: `bases`), o cursor de agora e os tamanhos
     * que este servidor aceita. Só contam as bases que valem (a de agora de cada aparelho, de um aparelho que não foi
     * revogado nem tirado): a que saiu não está mais aqui, e o aparelho que a fez a manda de novo (R2e A2). Desde a AP-2,
     * `ciclo: 1` e, no documento com um fim que passou das 48 h, `definitivo: [ids dos fins]`.
     */
    public static function fronteira(): void
    {
        $conta = self::conta();
        $esp = self::espaco($_GET['espaco'] ?? null, $conta);
        $depois = $_GET['depois'] ?? '';
        if ($depois !== '' && !self::docValido($depois)) {
            Resposta::erro('dados');
        }
        self::faxina($esp['id']);
        Ciclo::vencer($esp['id']);
        $e = $esp['id'];
        // a página: até FRONTEIRA_DOCS documentos visíveis depois de `depois` (um a mais diz se há outra). RA-1/B6: o
        // filtro de quem vê e o LIMIT vão na consulta de cada tabela (o índice `(espaco_id, doc, …)` anda em ordem), em
        // vez de ler todo documento do espaço a cada página; o `podeVerDoc` fica como segunda trava
        $n = self::FRONTEIRA_DOCS + 1;
        [$fe, $pfe] = self::filtroDeVisao($esp['papel'], $esp['escopos'], $esp['fechados'], 'doc', 'e');
        [$fb, $pfb] = self::filtroDeVisao($esp['papel'], $esp['escopos'], $esp['fechados'], 'b.doc', 'b');
        $se = Ciclo::semFimDoServidor('doc_envelopes.doc', 'doc_envelopes.espaco_id');
        $sb = Ciclo::semFimDoServidor('b.doc', 'b.espaco_id');
        $linhasNomes = Banco::linhas(
            // Semgrep: falso positivo, $fe e $fb saem de filtroDeVisao e $se e $sb do Ciclo (texto do código, valores como parâmetros), e $n é constante
            // nosemgrep: php.lang.security.injection.tainted-sql-string.tainted-sql-string
            "(SELECT doc FROM doc_envelopes WHERE espaco_id = :ne AND doc > :nde AND $fe AND (tipo >= 5 OR $se) GROUP BY doc ORDER BY doc LIMIT $n)
             UNION (SELECT b.doc FROM doc_bases b WHERE b.espaco_id = :nb AND b.doc > :ndb AND $fb AND $sb AND " . self::BASE_VIVA . " GROUP BY b.doc ORDER BY b.doc LIMIT $n)
             ORDER BY doc LIMIT $n",
            ['ne' => $e, 'nde' => $depois, 'nb' => $e, 'ndb' => $depois] + $pfe + $pfb
        );
        $mais = count($linhasNomes) > self::FRONTEIRA_DOCS;
        $nomes = [];
        $visto = '';
        foreach (array_slice($linhasNomes, 0, self::FRONTEIRA_DOCS) as $row) {
            $visto = (string) $row['doc'];
            if (self::podeVerDoc($visto, $esp['papel'], $esp['escopos'], $esp['fechados'])) {
                $nomes[] = $visto;
            }
        }
        $docs = [];
        if ($nomes !== []) {
            $visiveis = array_flip($nomes);
            $ultimo = (string) end($nomes);
            [$sql, $p] = self::cadeias($e, $depois, $ultimo, 'g');
            // Semgrep: falso positivo, $sql sai de cadeias (texto do código, valores como parâmetros)
            // nosemgrep: php.lang.security.injection.tainted-sql-string.tainted-sql-string
            $grupos = Banco::linhas('SELECT doc, aparelho, MAX(aseq) AS ate, COUNT(*) AS acima, MAX(podou) AS podou FROM (' . $sql . ') t GROUP BY doc, aparelho ORDER BY doc, aparelho', $p);
            // a página fecha antes se os números listados passam de FRONTEIRA_SEQS (o primeiro documento vai sempre)
            $listados = 0;
            $corte = null;
            foreach ($grupos as $g) {
                $doc = (string) $g['doc'];
                if (!isset($visiveis[$doc])) {
                    continue;
                }
                if ($corte !== null && $doc !== $corte) {
                    $mais = true;
                    $ultimo = $corte;
                    break;
                }
                $acima = (int) $g['acima'];
                $podou = (int) $g['podou'];
                $item = ['aparelho' => (string) $g['aparelho'], 'ate' => (int) $g['ate'], 'n' => $podou + $acima] + ($podou > 0 ? ['podou' => $podou] : []);
                if ($item['n'] !== $item['ate'] && $acima <= self::SEQS_LISTADAS) {
                    $item['seqs'] = [];
                    $listados += $acima;
                }
                $docs[$doc]['aparelhos'][] = $item;
                if ($corte === null && $listados > self::FRONTEIRA_SEQS) {
                    $corte = $doc;
                }
            }
            // os números de todos os pares com buraco da página, numa consulta só (R2e M6)
            if ($listados > 0) {
                [$sqlT, $pT] = self::cadeias($e, $depois, $ultimo, 't');
                [$sqlQ, $pQ] = self::cadeias($e, $depois, $ultimo, 'q');
                $linhas = Banco::linhas(
                    // Semgrep: falso positivo, $sqlT e $sqlQ saem de cadeias (texto do código, valores como parâmetros)
                    // nosemgrep: php.lang.security.injection.tainted-sql-string.tainted-sql-string
                    'SELECT t.doc, t.aparelho, t.aseq FROM (' . $sqlT . ') t JOIN (
                       SELECT doc, aparelho FROM (' . $sqlQ . ') q GROUP BY doc, aparelho
                       HAVING COUNT(*) + MAX(podou) <> MAX(aseq) AND COUNT(*) <= ' . self::SEQS_LISTADAS . '
                     ) g ON g.doc = t.doc AND g.aparelho = t.aparelho ORDER BY t.doc, t.aparelho, t.aseq',
                    $pT + $pQ
                );
                $onde = [];
                foreach ($docs as $doc => $d) {
                    foreach ($d['aparelhos'] as $i => $a) {
                        if (isset($a['seqs'])) {
                            $onde[$doc . ' ' . $a['aparelho']] = $i;
                        }
                    }
                }
                foreach ($linhas as $l) {
                    $doc = (string) $l['doc'];
                    $i = $onde[$doc . ' ' . (string) $l['aparelho']] ?? null;
                    if ($i === null) {
                        continue;
                    }
                    $seqs = &$docs[$doc]['aparelhos'][$i]['seqs'];
                    $s = (int) $l['aseq'];
                    if ($seqs === [] || end($seqs) !== $s) {
                        $seqs[] = $s;
                    }
                    unset($seqs);
                }
            }
            foreach (self::basesVivas($e, ' AND b.doc > :d AND b.doc <= :u', ['d' => $depois, 'u' => $ultimo]) as $b) {
                if (isset($docs[$b['doc']])) {
                    $docs[$b['doc']]['bases'][] = array_diff_key($b, ['doc' => 1]);
                }
            }
            foreach (Ciclo::definitivosEntre($e, $depois, $ultimo) as $doc => $fins) {
                if (isset($docs[$doc])) {
                    $docs[$doc]['definitivo'] = $fins;
                }
            }
        }
        $lista = [];
        foreach ($docs as $doc => $d) {
            $lista[] = ['doc' => (string) $doc, 'aparelhos' => $d['aparelhos'] ?? [], 'bases' => $d['bases'] ?? []] + (isset($d['definitivo']) ? ['definitivo' => $d['definitivo']] : []);
        }
        Resposta::ok([
            'docs' => $lista,
            'mais' => $mais,
            // (se a segunda trava tirasse a página inteira, a seguinte começa depois do último lido, nunca do começo)
            'depois' => $lista === [] ? ($mais ? $visto : '') : $lista[count($lista) - 1]['doc'],
            'cursor' => (int) Banco::valor('SELECT seq FROM doc_espacos WHERE id = :e', ['e' => $e]),
            'pedaco' => self::pedaco(),
            'envelopes_por_pedido' => self::ENVELOPES_POR_PEDIDO,
            'bytes_por_pedido' => self::BYTES_POR_PEDIDO,
            // esta ponte entende o fim, a volta e o ciente e conta as 48 h (docs/protocolo/ciclo/ §8)
            'ciclo' => 1,
            // X13-7: aceita a base de quem só escreve ou comenta, e o docs/podar
            'poda' => 1,
        ]);
    }

    /**
     * POST docs/base {espaco, id, parte, partes, b}: um pedaço de uma base (o envelope inteiro tem o SHA-256 `id`;
     * `partes` de 1 a 64, cada pedaço até `pedaco`). Enquanto falta pedaço: `{completa: false}`. Com o último, a base
     * é conferida como um envelope (tipo base, aparelho, assinatura, papel, cadeia): `{completa: true, r, motivo?}`.
     * Ela passa a ser a base daquele aparelho no documento; os pedaços da de antes DO MESMO APARELHO saem (R2e A2).
     * Pedaço de uma base já guardada não muda: igual = `repetido`, outro = `recusado` `formato` (a base fica).
     * Os pedaços que ainda não viraram base contam para a conta que os mandou: até 2 bases e 64 MiB (`cota` 413).
     *
     * Com `tipo: 'atualizacao'` (RA-1/M3, ponte 0.23.0), o mesmo caminho leva a atualização maior que o `pedaco`, de quem
     * escreve ou comenta (quem não faz a base inteira): no último pedaço ela passa pela conferência de uma
     * atualização (o `podeEscreverDoc`) e pelo mesmo corpo travado do `docs/enviar` (apagado, cadeia, cota, `seq`,
     * `documentos`) e entra em `doc_envelopes` com `bytes` vazio e `partes`; os bytes ficam nos pedaços, pela chave `id`
     * (`{completa: true, r: "aceito", id, seq}`). Com `tipo: 'fim'` (AP-2), o mesmo para o fim maior que o `pedaco` (o de um
     * espaço com muitos documentos). Sem `tipo` (ou `base`), a base de sempre.
     */
    public static function enviarBase(): void
    {
        Sessao::exigirCsrf();
        Chaves::exigirSodium();
        $conta = self::conta();
        self::exigirAberto($conta);
        self::travarConta($conta);
        self::faxina();
        $j = Entrada::json();
        $tipo = $j['tipo'] ?? 'base';
        if (!in_array($tipo, ['base', 'atualizacao', 'fim'], true)) {
            Resposta::erro('dados');
        }
        $esp = self::espaco($j['espaco'] ?? null, $conta, true, $j['sal'] ?? null);
        // de quem escreve ou comenta (COMENTAM já contém os que escrevem); se ele escreve naquele documento (e, no fim, se pode
        // apagar), quem decide é a `recusa`, com o envelope inteiro
        if (!self::comenta($esp['papel'], $esp['lista_v'])) {
            Resposta::erro('sem-permissao', 403);
        }
        $id = $j['id'] ?? null;
        $partes = $j['partes'] ?? null;
        $parte = $j['parte'] ?? null;
        if (Cripto::b64u($id, 32) === null || !is_int($partes) || $partes < 1 || $partes > self::PARTES_MAXIMO || !is_int($parte) || $parte < 0 || $parte >= $partes) {
            Resposta::erro('dados');
        }
        $bytes = EnvelopeDoc::deB64u($j['b'] ?? null, self::pedaco()) ?? Resposta::erro('dados');
        self::usar($conta, strlen($bytes));
        Ciclo::vencer($esp['id']);
        $cota = self::cota();
        $folga = $tipo === 'fim' ? Ciclo::FOLGA : 0;
        $chave = ['e' => $esp['id'], 'i' => $id];
        // guardada como base ou como atualização grande (RA-1/M3): os pedaços dela não mudam mais
        $guardada = static fn (): bool => Banco::valor('SELECT 1 FROM doc_bases WHERE espaco_id = :e AND id = :i', $chave) !== null
            || Banco::valor('SELECT 1 FROM doc_envelopes WHERE espaco_id = :e AND id = :i AND partes > 0', $chave) !== null;
        if (!$guardada()) {
            $transito = self::emTransito($conta);
            if (!in_array($esp['id'] . ':' . $id, $transito['bases'], true) && count($transito['bases']) >= self::BASES_EM_TRANSITO) {
                Resposta::erro('cota', 413, ['de' => 'transito', 'bases' => self::BASES_EM_TRANSITO]);
            }
            if ($transito['bytes'] + strlen($bytes) > self::TRANSITO_BYTES) {
                Resposta::erro('cota', 413, ['de' => 'transito', 'cota_mb' => intdiv(self::TRANSITO_BYTES, 1024 * 1024)]);
            }
            self::exigirCotaDaConta($esp['dono'], strlen($bytes) - $folga);
        }
        // o pedaço entra com o espaço travado: a base não vira "guardada" no meio, e a cota é a de agora (R2e B2)
        $agora = self::travado($esp['id'], static function (int $seq, int $bytesDoEspaco) use ($chave, $guardada, $parte, $partes, $bytes, $conta, $cota, $folga): ?array {
            if ($guardada()) {
                // a que ainda espera as 48 h de um docs/apagar já não existe para os aparelhos
                $doc = Banco::valor('SELECT doc FROM doc_bases WHERE espaco_id = :e AND id = :i', $chave) ?? Banco::valor('SELECT doc FROM doc_envelopes WHERE espaco_id = :e AND id = :i AND tipo < 5', $chave);
                if ($doc !== null && isset(Ciclo::escondidos($chave['e'])[(string) $doc])) {
                    return ['r' => 'recusado', 'motivo' => 'apagado'];
                }
                $tinha = Banco::valor('SELECT bytes FROM doc_base_pedacos WHERE espaco_id = :e AND id = :i AND parte = :p', $chave + ['p' => $parte]);
                return $tinha === null || (string) $tinha === $bytes ? ['r' => 'repetido', 'id' => $chave['i']] : ['r' => 'recusado', 'motivo' => 'formato'];
            }
            if ($bytesDoEspaco + strlen($bytes) > $cota + $folga) {
                return ['r' => 'recusado', 'motivo' => 'cota'];
            }
            Banco::executar(
                'INSERT INTO doc_base_pedacos (espaco_id, id, parte, partes, bytes, conta_id, tamanho) VALUES (:e, :i, :p, :n, :b, :c, :t)
                 ON DUPLICATE KEY UPDATE partes = VALUES(partes), bytes = VALUES(bytes), conta_id = VALUES(conta_id), tamanho = VALUES(tamanho)',
                $chave + ['p' => $parte, 'n' => $partes, 'b' => $bytes, 'c' => $conta, 't' => strlen($bytes)]
            );
            return null;
        });
        if ($agora !== null) {
            Resposta::ok(['completa' => true] + $agora);
        }
        $chegaram = (int) Banco::valor('SELECT COUNT(*) FROM doc_base_pedacos WHERE espaco_id = :e AND id = :i AND partes = :n', $chave + ['n' => $partes]);
        if ($chegaram < $partes) {
            Resposta::ok(['completa' => false]);
        }
        $inteiro = '';
        for ($p = 0; $p < $partes; $p++) {
            $inteiro .= (string) Banco::valor('SELECT bytes FROM doc_base_pedacos WHERE espaco_id = :e AND id = :i AND parte = :p', $chave + ['p' => $p]);
            if (strlen($inteiro) > EnvelopeDoc::MAXIMO) {
                break;
            }
        }
        // apaga só os pedaços do que não foi guardado (nunca os da base de agora, R2e A2, nem os de uma atualização
        // grande guardada, RA-1/M3)
        $limpar = static fn () => Banco::executar(
            'DELETE FROM doc_base_pedacos WHERE espaco_id = :e AND id = :i AND NOT EXISTS (SELECT 1 FROM doc_bases WHERE espaco_id = :e2 AND id = :i2)
               AND NOT EXISTS (SELECT 1 FROM doc_envelopes WHERE espaco_id = :e3 AND id = :i3 AND partes > 0)',
            $chave + ['e2' => $chave['e'], 'i2' => $chave['i'], 'e3' => $chave['e'], 'i3' => $chave['i']]
        );
        if (Cripto::paraB64u(hash('sha256', $inteiro, true)) !== $id) {
            $limpar();
            Resposta::ok(['completa' => true, 'r' => 'recusado', 'motivo' => 'formato']);
        }
        $e = EnvelopeDoc::ler($inteiro);
        // o tipo do envelope tem de ser o pedido: a atualização confere o papel como no docs/enviar (`podeEscreverDoc`)
        $recusa = self::recusa($esp, $e, [$tipo]);
        if ($recusa !== null) {
            $limpar();
            Resposta::ok(['completa' => true, 'r' => 'recusado', 'motivo' => $recusa]);
        }
        $r = self::travado($esp['id'], static function (int $seq, int $bytesDoEspaco) use ($esp, $e, $partes, $conta, $cota): array {
            // RA-1/M3: a atualização grande (e o fim, AP-2) entra na cadeia como as do docs/enviar, com os bytes nos pedaços
            if ($e['tipo'] !== 'base') {
                return self::gravar($esp, $e, $seq, $bytesDoEspaco, $cota, $conta, '', $partes);
            }
            $antes = self::antesDeGravar($esp, $e);
            if ($antes !== null) {
                return $antes;
            }
            // uma base por documento E por aparelho: a nova tira só a de antes deste aparelho
            $daqui = ['e' => $esp['id'], 'd' => $e['doc'], 'a' => $e['aparelho']];
            $velhas = Banco::linhas('SELECT id, tamanho FROM doc_bases WHERE espaco_id = :e AND doc = :d AND aparelho = :a AND atual = 1', $daqui);
            $sai = array_sum(array_map(static fn ($v) => (int) $v['tamanho'], $velhas));
            $fica = max(0, $bytesDoEspaco - $sai) + $e['tamanho'];
            if ($fica > $cota) {
                return ['r' => 'recusado', 'motivo' => 'cota'];
            }
            $podou = self::podou($esp['id'], $e['doc'], $e['aparelho']);
            foreach ($velhas as $v) {
                Banco::executar('DELETE FROM doc_base_pedacos WHERE espaco_id = :e AND id = :i', ['e' => $esp['id'], 'i' => (string) $v['id']]);
            }
            Banco::executar('UPDATE doc_bases SET atual = 0 WHERE espaco_id = :e AND doc = :d AND aparelho = :a', $daqui);
            Banco::executar(
                'INSERT INTO doc_bases (espaco_id, doc, aparelho, aseq, id, anterior, tamanho, partes, atual, podou, seq) VALUES (:e, :d, :a, :s, :i, :n, :t, :p, 1, :o, :q)',
                ['e' => $esp['id'], 'd' => $e['doc'], 'a' => $e['aparelho'], 's' => $e['seq'], 'i' => $e['id'], 'n' => $e['anterior'], 't' => $e['tamanho'], 'p' => $partes, 'o' => $podou, 'q' => $seq + 1]
            );
            Banco::executar('UPDATE doc_espacos SET seq = :q, bytes = :b WHERE id = :e', ['q' => $seq + 1, 'b' => $fica, 'e' => $esp['id']]);
            return ['r' => 'aceito', 'id' => $e['id']];
        });
        // recusada ou repetida (a atualização pequena já guardada inteira, RA-1/M3): os pedaços não ficam
        if ($r['r'] !== 'aceito') {
            $limpar();
        }
        Ciclo::vencer($esp['id']);
        Resposta::ok(['completa' => true] + $r);
    }

    /**
     * GET docs/base?espaco=&doc=: as bases que valem do documento (uma por aparelho), `{bases: [{id, aparelho, seq,
     * tamanho, partes}]}`; com `&id=&parte=n`, aquele pedaço da base `id`: `{b}` (`parte` 404 se não houver). O `id` pode
     * ser também o de uma atualização grande guardada daquele documento (RA-1/M3), que o `docs/mudancas` lista sem `b`.
     */
    public static function base(): void
    {
        $conta = self::conta();
        $esp = self::espaco($_GET['espaco'] ?? null, $conta);
        $doc = $_GET['doc'] ?? null;
        if (!self::docValido($doc)) {
            Resposta::erro('dados');
        }
        if (!self::podeVerDoc($doc, $esp['papel'], $esp['escopos'], $esp['fechados'])) {
            if (isset($_GET['parte'])) {
                Resposta::erro('parte', 404);
            }
            Resposta::ok(['bases' => []]);
        }
        $bases = self::basesVivas($esp['id'], ' AND b.doc = :d', ['d' => $doc]);
        if (!isset($_GET['parte'])) {
            Resposta::ok(['bases' => array_map(static fn ($b) => array_diff_key($b, ['doc' => 1]), $bases)]);
        }
        $parte = self::inteiro($_GET['parte'], 0, 0, self::PARTES_MAXIMO - 1);
        $id = $_GET['id'] ?? null;
        if (Cripto::b64u($id, 32) === null) {
            Resposta::erro('dados');
        }
        $viva = in_array($id, array_column($bases, 'id'), true)
            || Banco::valor('SELECT 1 FROM doc_envelopes WHERE espaco_id = :e AND id = :i AND doc = :d AND partes > 0', ['e' => $esp['id'], 'i' => $id, 'd' => $doc]) !== null;
        $bytes = $viva ? Banco::valor('SELECT bytes FROM doc_base_pedacos WHERE espaco_id = :e AND id = :i AND parte = :p', ['e' => $esp['id'], 'i' => $id, 'p' => $parte]) : null;
        if ($bytes === null) {
            Resposta::erro('parte', 404);
        }
        Resposta::ok(['b' => Cripto::paraB64u((string) $bytes)]);
    }

    /** POST docs/presenca {espaco, envelope}: o aviso de presença (tipo presença, até 16 KiB) vale 30 s. */
    public static function avisarPresenca(): void
    {
        Sessao::exigirCsrf();
        Chaves::exigirSodium();
        $conta = self::conta();
        self::exigirAberto($conta);
        $j = Entrada::json();
        $esp = self::espaco($j['espaco'] ?? null, $conta);
        $bytes = EnvelopeDoc::deB64u($j['envelope'] ?? null, self::PRESENCA_BYTES) ?? Resposta::erro('formato');
        $e = EnvelopeDoc::ler($bytes);
        $recusa = self::recusa($esp, $e, ['presenca']);
        if ($recusa !== null) {
            Resposta::erro($recusa, match ($recusa) {
                'formato', 'tipo' => 400,
                'apagado' => 410,
                default => 403,
            });
        }
        // o documento que acabou não tem mais presença, com o id do fim (AP-2)
        $acabou = Ciclo::acabou($esp['id'], Ciclo::reservado($esp['nome']), $e);
        if ($acabou !== null) {
            Resposta::erro($acabou['motivo'], 410, array_diff_key($acabou, ['motivo' => 1]));
        }
        Banco::executar('DELETE FROM doc_presenca WHERE espaco_id = :e AND expira_em < NOW()', ['e' => $esp['id']]);
        // no máximo 10 documentos abertos por aparelho (R2e B3): o 11º espera um dos outros vencer
        $outros = (int) Banco::valor('SELECT COUNT(*) FROM doc_presenca WHERE espaco_id = :e AND aparelho = :a AND doc <> :d', ['e' => $esp['id'], 'a' => $e['aparelho'], 'd' => $e['doc']]);
        if ($outros >= self::PRESENCA_DOCS) {
            Resposta::erro('muitos', 429, ['maximo' => self::PRESENCA_DOCS]);
        }
        Banco::executar(
            'REPLACE INTO doc_presenca (espaco_id, doc, aparelho, bytes, expira_em) VALUES (:e, :d, :a, :b, NOW() + INTERVAL ' . self::PRESENCA_SEGUNDOS . ' SECOND)',
            ['e' => $esp['id'], 'd' => $e['doc'], 'a' => $e['aparelho'], 'b' => $bytes]
        );
        Resposta::ok(['vale' => self::PRESENCA_SEGUNDOS]);
    }

    /** GET docs/presenca?espaco=: os avisos que ainda valem, `{presenca: [{doc, aparelho, b}]}`. */
    public static function presenca(): void
    {
        $conta = self::conta();
        $esp = self::espaco($_GET['espaco'] ?? null, $conta);
        $lista = [];
        // RA-1/B6: o filtro de quem vê e o LIMIT na consulta; o `podeVerDoc` fica como segunda trava
        [$f, $pf] = self::filtroDeVisao($esp['papel'], $esp['escopos'], $esp['fechados'], 'doc', 'p');
        // Semgrep: falso positivo, $f sai de filtroDeVisao (texto do código, valores como parâmetros) e o LIMIT é constante
        // nosemgrep: php.lang.security.injection.tainted-sql-string.tainted-sql-string
        $sql = "SELECT doc, aparelho, bytes FROM doc_presenca WHERE espaco_id = :e AND expira_em >= NOW() AND $f ORDER BY doc, aparelho LIMIT " . self::PRESENCA_LISTA;
        foreach (Banco::linhas($sql, ['e' => $esp['id']] + $pf) as $l) {
            if (self::podeVerDoc((string) $l['doc'], $esp['papel'], $esp['escopos'], $esp['fechados'])) {
                $lista[] = ['doc' => (string) $l['doc'], 'aparelho' => (string) $l['aparelho'], 'b' => Cripto::paraB64u((string) $l['bytes'])];
            }
        }
        Resposta::ok(['presenca' => $lista]);
    }
}
