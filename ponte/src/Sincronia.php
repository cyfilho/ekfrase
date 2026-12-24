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
    public const TIPOS = [1 => 'atualizacao', 2 => 'base', 3 => 'membros', 4 => 'presenca'];
    public const CONTEXTO = 'envelope-doc';
    /** O maior envelope do protocolo (32 MiB de conteúdo + 64 KiB). */
    public const MAXIMO = 32 * 1024 * 1024 + 64 * 1024;

    /** @return array{tipo:string, doc:string, epoca:int, aparelho:string, seq:int, anterior:string, id:string, assinado:string, assinatura:string, tamanho:int}|null */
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
        ];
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
    /** Os papéis que fazem base (R2e A4: `PAPEIS_QUE_FAZEM_BASE` do packages/sincronia). */
    public const FAZEM_BASE = ['dono', 'editor'];
    /**
     * B7 (ponte 0.24.0): na lista `v: 2`, o `admin` comenta e faz base, e o `editor` antigo vale como `escritor` (comenta,
     * não faz base). Na `v: 1` (o Maker), os de cima. A versão é a `doc_espacos.lista_v` (RA-1/B2).
     */
    public const COMENTAM_V2 = ['dono', 'admin', 'editor', 'escritor', 'comentador'];
    public const FAZEM_BASE_V2 = ['dono', 'admin'];

    /** O papel comenta (e, se escreve, grava) nesta versão da lista? */
    public static function comenta(?string $papel, mixed $versaoDaLista): bool
    {
        return in_array($papel, (int) $versaoDaLista === 1 ? self::COMENTAM : self::COMENTAM_V2, true);
    }

    /** O papel faz base nesta versão da lista? */
    public static function fazBase(?string $papel, mixed $versaoDaLista): bool
    {
        return in_array($papel, (int) $versaoDaLista === 1 ? self::FAZEM_BASE : self::FAZEM_BASE_V2, true);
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
    /**
     * A base que vale: a de agora (`atual = 1`) de um aparelho que ainda é de uma conta membro, sem revogação nem
     * "tirar" (R2e A2 e B1). A tabela tem de se chamar `b`.
     */
    private const BASE_VIVA = 'b.atual = 1 AND EXISTS (SELECT 1 FROM id_aparelhos a JOIN doc_membros m ON m.conta_id = a.conta_id AND m.espaco_id = b.espaco_id
        WHERE a.endereco = b.aparelho AND a.revogado_em IS NULL AND a.tirado_em IS NULL)';

    private static ?int $pedaco = null;

    // ---------- ajudantes ----------

    private static function conta(): int
    {
        $c = Sessao::contaId() ?? Resposta::erro('login', 401);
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
    private static function faxina(): void
    {
        Banco::executar('DELETE FROM doc_base_pedacos WHERE criado_em < NOW() - INTERVAL 1 DAY
            AND NOT EXISTS (SELECT 1 FROM doc_bases b WHERE b.espaco_id = doc_base_pedacos.espaco_id AND b.id = doc_base_pedacos.id AND b.atual = 1)
            AND NOT EXISTS (SELECT 1 FROM doc_envelopes v WHERE v.espaco_id = doc_base_pedacos.espaco_id AND v.id = doc_base_pedacos.id AND v.partes > 0)');
        Banco::executar('DELETE FROM doc_uso WHERE hora < NOW() - INTERVAL 2 HOUR');
        Banco::executar('DELETE FROM doc_presenca WHERE expira_em < NOW() - INTERVAL 1 HOUR');
    }

    /**
     * O que a conta manda numa hora (R2e A1): soma `$bytes` à hora de agora; acima de `docs_mb_por_hora`, `devagar`
     * 429 (com os segundos até a hora virar). Conta o que chega, aceito ou não: conferir assinatura também custa.
     */
    private static function usar(int $conta, int $bytes): void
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
        if ($existe === null) {
            $docs = (int) Banco::valor(
                'SELECT COUNT(*) FROM (SELECT doc FROM doc_envelopes WHERE espaco_id = :e UNION SELECT doc FROM doc_bases WHERE espaco_id = :e2) t',
                ['e' => $espaco, 'e2' => $espaco]
            );
            if ($docs >= self::DOCS_POR_ESPACO) {
                return 'documentos';
            }
        }
        return null;
    }

    /**
     * A consulta `(doc, aparelho, aseq)` dos envelopes e das bases que valem do espaço, dos documentos depois de `$depois`
     * (e até `$ate`, quando há): `[sql, parâmetros]`, com os nomes terminados em `$x` (para usar duas vezes no mesmo SQL).
     */
    private static function cadeias(int $espaco, string $depois, ?string $ate, string $x): array
    {
        $p = ["e{$x}1" => $espaco, "d{$x}1" => $depois, "e{$x}2" => $espaco, "d{$x}2" => $depois];
        if ($ate !== null) {
            $p += ["u{$x}1" => $ate, "u{$x}2" => $ate];
        }
        $sql = "SELECT doc, aparelho, aseq FROM doc_envelopes WHERE espaco_id = :e{$x}1 AND doc > :d{$x}1" . ($ate === null ? '' : " AND doc <= :u{$x}1")
            . " UNION ALL SELECT b.doc, b.aparelho, b.aseq FROM doc_bases b WHERE b.espaco_id = :e{$x}2 AND b.doc > :d{$x}2"
            . ($ate === null ? '' : " AND b.doc <= :u{$x}2") . ' AND ' . self::BASE_VIVA;
        return [$sql, $p];
    }

    /**
     * As bases que valem no espaço (uma por documento e aparelho), na ordem do servidor; `$onde` estreita (com `b.`).
     * @return list<array{doc:string, id:string, aparelho:string, seq:int, tamanho:int, partes:int}>
     */
    private static function basesVivas(int $espaco, string $onde = '', array $p = []): array
    {
        $saida = [];
        foreach (Banco::linhas('SELECT b.doc, b.id, b.aparelho, b.aseq, b.tamanho, b.partes FROM doc_bases b WHERE b.espaco_id = :e AND ' . self::BASE_VIVA . $onde . ' ORDER BY b.seq', ['e' => $espaco] + $p) as $b) {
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
        if ($papel === 'dono' || $escopos === null) {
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
        $partes = [];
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
        return [$partes === [] ? '0 = 1' : '(' . implode(' OR ', $partes) . ')', $p];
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
        $sql = 'SELECT e.id, e.dono_conta, e.escopos_fechados, e.lista_v, m.papel, m.escopos FROM doc_espacos e JOIN doc_membros m ON m.espaco_id = e.id AND m.conta_id = :c WHERE e.nome = :n';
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
            if ((int) Banco::valor('SELECT COUNT(*) FROM doc_espacos WHERE dono_conta = :c', ['c' => $conta]) >= $maximo) {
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
            'papel' => (string) $l['papel'],
            'dono' => (int) $l['dono_conta'],
            'escopos' => self::escoposDoMembro($l['lista_v'], $l['escopos']),
            'fechados' => self::fechadosDoEspaco($l['escopos_fechados']),
            'lista_v' => $l['lista_v'] === null ? null : (int) $l['lista_v'],
        ];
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
        if (self::apagado($esp['id'], $e['doc'])) {
            return 'apagado';
        }
        $a = self::aparelhoNoEspaco($esp['id'], $e['aparelho']);
        if (isset($a['erro'])) {
            return $a['erro'];
        }
        if (!EnvelopeDoc::conferir($e, $a['publica'])) {
            return 'assinatura';
        }
        if ($e['tipo'] === 'presenca') {
            if (!self::podeVerDoc($e['doc'], $a['papel'], $a['escopos'], $esp['fechados'])) {
                return 'sem-permissao';
            }
        } elseif ($e['tipo'] === 'base') {
            if (!self::fazBase($a['papel'], $a['lista_v']) || !self::podeEscreverDoc($e['doc'], $a['papel'], $a['escopos'], $esp['fechados'])) {
                return 'sem-permissao';
            }
        } else {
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
        foreach ($vizinhos as $v) {
            $s = (int) $v['aseq'];
            if (($s === $e['seq'] - 1 && (string) $v['id'] !== $e['anterior']) || ($s === $e['seq'] + 1 && (string) $v['anterior'] !== $e['id'])) {
                return 'bifurcacao';
            }
        }
        return null;
    }

    /** Roda `$f` numa transação com o espaço travado (o contador), refeita se o banco acusar impasse. */
    private static function travado(int $espaco, callable $f): mixed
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
     */
    public static function espacos(): void
    {
        $conta = self::conta();
        $lista = [];
        foreach (Banco::linhas('SELECT e.nome, m.papel, e.criado_em FROM doc_espacos e JOIN doc_membros m ON m.espaco_id = e.id WHERE m.conta_id = :c ORDER BY e.id', ['c' => $conta]) as $l) {
            $lista[] = ['espaco' => (string) $l['nome'], 'papel' => (string) $l['papel'], 'criado_em' => (string) $l['criado_em']];
        }
        $aberto = self::abertoATodos() || Conta::ehEquipe($conta);
        Resposta::ok(['espacos' => $lista, 'grava' => $aberto]);
    }

    /**
     * POST docs/apagar {espaco} (X6): a dona apaga um espaço inteiro (os envelopes, as bases, a presença e os membros
     * vão junto; a cota volta). Só a conta dona: quem é só membro recebe `dono` 403; quem não é membro, `espaco` 404.
     *
     * POST docs/apagar {espaco, doc} (X7-1b, ponte 0.18.0): a dona apaga UM documento (os envelopes, as bases e os
     * pedaços delas, a presença; a cota volta) e fica a marca em `doc_apagados`: daí em diante `docs/enviar`,
     * `docs/base` e `docs/presenca` recusam esse documento (`apagado`), para um aparelho atrasado não o mandar de volta.
     * Apagar de novo, ou um documento que o servidor nunca viu, também responde `{ok: true}`.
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
        if (!self::docValido($doc)) {
            Resposta::erro('dados');
        }
        self::travado($e['id'], static function (int $seq, int $bytes) use ($e, $doc): bool {
            $p = ['e' => $e['id'], 'd' => $doc];
            $sai = (int) Banco::valor('SELECT COALESCE(SUM(tamanho), 0) FROM doc_envelopes WHERE espaco_id = :e AND doc = :d', $p)
                + (int) Banco::valor('SELECT COALESCE(SUM(tamanho), 0) FROM doc_bases WHERE espaco_id = :e AND doc = :d AND atual = 1', $p);
            $tinha = $sai > 0 || Banco::valor('SELECT 1 FROM doc_bases WHERE espaco_id = :e AND doc = :d LIMIT 1', $p) !== null;
            Banco::executar(
                'DELETE p FROM doc_base_pedacos p JOIN doc_bases b ON b.espaco_id = p.espaco_id AND b.id = p.id WHERE b.espaco_id = :e AND b.doc = :d',
                $p
            );
            // os pedaços das atualizações grandes do documento (RA-1/M3)
            Banco::executar(
                'DELETE p FROM doc_base_pedacos p JOIN doc_envelopes v ON v.espaco_id = p.espaco_id AND v.id = p.id WHERE v.espaco_id = :e AND v.doc = :d AND v.partes > 0',
                $p
            );
            Banco::executar('DELETE FROM doc_bases WHERE espaco_id = :e AND doc = :d', $p);
            Banco::executar('DELETE FROM doc_envelopes WHERE espaco_id = :e AND doc = :d', $p);
            Banco::executar('DELETE FROM doc_presenca WHERE espaco_id = :e AND doc = :d', $p);
            // a marca de um documento que o servidor guardava fica sempre; a de um que ele nunca viu, só até o teto
            // (senão a dona encheria a tabela de nomes inventados)
            if ($tinha || (int) Banco::valor('SELECT COUNT(*) FROM doc_apagados WHERE espaco_id = :e', ['e' => $e['id']]) < self::APAGADOS_POR_ESPACO) {
                Banco::executar('INSERT IGNORE INTO doc_apagados (espaco_id, doc) VALUES (:e, :d)', $p);
            }
            Banco::executar('UPDATE doc_espacos SET bytes = :b WHERE id = :e', ['b' => max(0, $bytes - $sai), 'e' => $e['id']]);
            return true;
        });
        Resposta::ok();
    }

    /** O documento que a dona apagou daquele espaço (X7-1b): nada dele entra mais. */
    private static function apagado(int $espaco, string $doc): bool
    {
        return Banco::valor('SELECT 1 FROM doc_apagados WHERE espaco_id = :e AND doc = :d', ['e' => $espaco, 'd' => $doc]) !== null;
    }

    /**
     * POST docs/enviar {espaco, envelopes: [b64u…]} (1 a 200; até 4 MiB somados; cada um até `pedaco`): só
     * atualizações (a base vai por docs/base, a presença por docs/presenca). Cada um responde na ordem:
     * `{r: aceito, id, seq}`, `{r: repetido, id, seq}` ou `{r: recusado, motivo}`. Pedido inteiro: `vazio`, `muitos`,
     * `grande` (413), `cota` (413).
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
        foreach ($lista as $b64) {
            $bytes = EnvelopeDoc::deB64u($b64, $maximo);
            if ($bytes === null) {
                $itens[] = ['recusa' => is_string($b64) && strlen($b64) > intdiv($maximo * 4 + 2, 3) ? 'grande' : 'formato'];
                continue;
            }
            $total += strlen($bytes);
            $itens[] = ['bytes' => $bytes];
        }
        if ($total > self::BYTES_POR_PEDIDO) {
            Resposta::erro('grande', 413, ['maximo' => self::BYTES_POR_PEDIDO]);
        }
        self::usar($conta, $total);
        $cota = self::cota();
        if ((int) Banco::valor('SELECT bytes FROM doc_espacos WHERE id = :e', ['e' => $esp['id']]) + $total > $cota) {
            Resposta::erro('cota', 413, ['cota_mb' => intdiv($cota, 1024 * 1024)]);
        }
        self::exigirCotaDaConta($esp['dono'], $total);
        $resultados = [];
        foreach ($itens as $i) {
            if (isset($i['recusa'])) {
                $resultados[] = ['r' => 'recusado', 'motivo' => $i['recusa']];
                continue;
            }
            $e = EnvelopeDoc::ler($i['bytes']);
            $recusa = self::recusa($esp, $e, ['atualizacao']);
            if ($recusa !== null) {
                $resultados[] = ['r' => 'recusado', 'motivo' => $recusa];
                continue;
            }
            $resultados[] = self::travado($esp['id'], static function (int $seq, int $bytes) use ($esp, $e, $i, $conta, $cota): array {
                // de novo com o espaço travado: a dona pode ter apagado o documento no meio
                if (self::apagado($esp['id'], $e['doc'])) {
                    return ['r' => 'recusado', 'motivo' => 'apagado'];
                }
                $c = self::cadeia($esp['id'], $e);
                if ($c === 'bifurcacao') {
                    return ['r' => 'recusado', 'motivo' => 'bifurcacao'];
                }
                if ($c === 'repetido') {
                    $s = Banco::valor('SELECT seq FROM doc_envelopes WHERE espaco_id = :e AND doc = :d AND aparelho = :a AND aseq = :s', ['e' => $esp['id'], 'd' => $e['doc'], 'a' => $e['aparelho'], 's' => $e['seq']]);
                    return ['r' => 'repetido', 'id' => $e['id'], 'seq' => (int) $s];
                }
                // a cota de novo, agora com o espaço travado (outro membro pode ter gravado no meio: R2e B2)
                if ($bytes + $e['tamanho'] > $cota) {
                    return ['r' => 'recusado', 'motivo' => 'cota'];
                }
                $alem = self::alemDaCadeia($esp['id'], $e);
                if ($alem !== null) {
                    return ['r' => 'recusado', 'motivo' => $alem];
                }
                $novo = $seq + 1;
                Banco::executar(
                    'INSERT INTO doc_envelopes (espaco_id, seq, doc, aparelho, aseq, id, anterior, tamanho, bytes, conta_id) VALUES (:e, :q, :d, :a, :s, :i, :n, :t, :b, :c)',
                    ['e' => $esp['id'], 'q' => $novo, 'd' => $e['doc'], 'a' => $e['aparelho'], 's' => $e['seq'], 'i' => $e['id'], 'n' => $e['anterior'], 't' => $e['tamanho'], 'b' => $i['bytes'], 'c' => $conta]
                );
                Banco::executar('UPDATE doc_espacos SET seq = :q, bytes = :b WHERE id = :e', ['q' => $novo, 'b' => $bytes + $e['tamanho'], 'e' => $esp['id']]);
                return ['r' => 'aceito', 'id' => $e['id'], 'seq' => $novo];
            });
        }
        Resposta::ok(['resultados' => $resultados]);
    }

    /**
     * GET docs/mudancas?espaco=&desde=&limite=: os envelopes depois do cursor, na ordem do servidor. A página fecha em
     * 500 envelopes (ou `limite`) ou 4 MiB: `{envelopes: [{seq, b}], cursor, mais, bases}`. `bases` = as bases novas no
     * trecho (`{doc, id, aparelho, seq, tamanho, partes}`; os bytes vêm por docs/base). A atualização grande (RA-1/M3)
     * vem no lugar dela, sem `b`: `{seq, doc, id, aparelho, aseq, tamanho, partes}`; os bytes vêm por docs/base, e ela não
     * conta nos 4 MiB da página. O app de antes da 0.23.0 pula a entrada sem `b`.
     */
    public static function mudancas(): void
    {
        $conta = self::conta();
        $esp = self::espaco($_GET['espaco'] ?? null, $conta);
        $desde = self::inteiro($_GET['desde'] ?? null, 0, 0, PHP_INT_MAX);
        $limite = self::inteiro($_GET['limite'] ?? null, self::PAGINA_ENVELOPES, 1, self::PAGINA_ENVELOPES);
        // o retrato do contador primeiro: tudo até ele já está gravado (o contador e a linha entram juntos)
        $agora = (int) Banco::valor('SELECT seq FROM doc_espacos WHERE id = :e', ['e' => $esp['id']]);
        $st = Banco::executar(
            // Semgrep: falso positivo, o LIMIT é um inteiro já conferido por self::inteiro e os valores vão como parâmetros
            // nosemgrep: php.lang.security.injection.tainted-sql-string.tainted-sql-string
            'SELECT seq, doc, aparelho, aseq, id, tamanho, partes, bytes FROM doc_envelopes WHERE espaco_id = :e AND seq > :d AND seq <= :a ORDER BY seq LIMIT ' . ($limite + 1),
            ['e' => $esp['id'], 'd' => $desde, 'a' => $agora]
        );
        $saida = [];
        $soma = 0;
        $lidos = 0;
        $cursor = $desde;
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
            if (!self::podeVerDoc((string) $l['doc'], $esp['papel'], $esp['escopos'], $esp['fechados'])) {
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
        // as bases novas nesse trecho (a base anda o contador, mas os bytes dela vêm por docs/base)
        $bases = array_values(array_filter(
            self::basesVivas($esp['id'], ' AND b.seq > :d AND b.seq <= :c', ['d' => $desde, 'c' => $cursor]),
            static fn (array $b): bool => self::podeVerDoc($b['doc'], $esp['papel'], $esp['escopos'], $esp['fechados'])
        ));
        Resposta::ok(['envelopes' => $saida, 'cursor' => $cursor, 'mais' => $mais, 'bases' => $bases]);
    }

    /**
     * GET docs/fronteira?espaco=&depois=: o que o servidor tem (a troca "o que eu tenho", transporte §2), EM PÁGINAS por
     * documento (R2e M6): até FRONTEIRA_DOCS documentos depois de `depois`, ou menos se os números listados passam de
     * FRONTEIRA_SEQS; `mais` e `depois` dizem como pedir a seguinte. Os `seqs` de todos os pares numa consulta só. Para cada documento
     * e aparelho, o maior `aseq` (`ate`) e quantos (`n`, contando as bases); se faltar algum no meio, os números
     * (`seqs`, até 2000). Mais as bases de cada documento (uma por aparelho: `bases`), o cursor de agora e os tamanhos
     * que este servidor aceita. Só contam as bases que valem (a de agora de cada aparelho, de um aparelho que não foi
     * revogado nem tirado): a que saiu não está mais aqui, e o aparelho que a fez a manda de novo (R2e A2).
     */
    public static function fronteira(): void
    {
        $conta = self::conta();
        $esp = self::espaco($_GET['espaco'] ?? null, $conta);
        $depois = $_GET['depois'] ?? '';
        if ($depois !== '' && !self::docValido($depois)) {
            Resposta::erro('dados');
        }
        self::faxina();
        $e = $esp['id'];
        // a página: até FRONTEIRA_DOCS documentos visíveis depois de `depois` (um a mais diz se há outra). RA-1/B6: o
        // filtro de quem vê e o LIMIT vão na consulta de cada tabela (o índice `(espaco_id, doc, …)` anda em ordem), em
        // vez de ler todo documento do espaço a cada página; o `podeVerDoc` fica como segunda trava
        $n = self::FRONTEIRA_DOCS + 1;
        [$fe, $pfe] = self::filtroDeVisao($esp['papel'], $esp['escopos'], $esp['fechados'], 'doc', 'e');
        [$fb, $pfb] = self::filtroDeVisao($esp['papel'], $esp['escopos'], $esp['fechados'], 'b.doc', 'b');
        $linhasNomes = Banco::linhas(
            // Semgrep: falso positivo, $fe e $fb saem de filtroDeVisao (texto do código, valores como parâmetros) e $n é constante
            // nosemgrep: php.lang.security.injection.tainted-sql-string.tainted-sql-string
            "(SELECT doc FROM doc_envelopes WHERE espaco_id = :ne AND doc > :nde AND $fe GROUP BY doc ORDER BY doc LIMIT $n)
             UNION (SELECT b.doc FROM doc_bases b WHERE b.espaco_id = :nb AND b.doc > :ndb AND $fb AND " . self::BASE_VIVA . " GROUP BY b.doc ORDER BY b.doc LIMIT $n)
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
            $grupos = Banco::linhas('SELECT doc, aparelho, MAX(aseq) AS ate, COUNT(*) AS n FROM (' . $sql . ') t GROUP BY doc, aparelho ORDER BY doc, aparelho', $p);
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
                $item = ['aparelho' => (string) $g['aparelho'], 'ate' => (int) $g['ate'], 'n' => (int) $g['n']];
                if ($item['n'] !== $item['ate'] && $item['n'] <= self::SEQS_LISTADAS) {
                    $item['seqs'] = [];
                    $listados += $item['n'];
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
                       HAVING COUNT(*) <> MAX(aseq) AND COUNT(*) <= ' . self::SEQS_LISTADAS . '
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
        }
        $lista = [];
        foreach ($docs as $doc => $d) {
            $lista[] = ['doc' => (string) $doc, 'aparelhos' => $d['aparelhos'] ?? [], 'bases' => $d['bases'] ?? []];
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
     * escreve ou comenta (o escritor e o comentador não fazem base): no último pedaço ela passa pela conferência de uma
     * atualização (o `podeEscreverDoc`) e pelo mesmo corpo travado do `docs/enviar` (apagado, cadeia, cota, `seq`,
     * `documentos`) e entra em `doc_envelopes` com `bytes` vazio e `partes`; os bytes ficam nos pedaços, pela chave `id`
     * (`{completa: true, r: "aceito", id, seq}`). Sem `tipo` (ou `base`), a base de sempre.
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
        if (!in_array($tipo, ['base', 'atualizacao'], true)) {
            Resposta::erro('dados');
        }
        $esp = self::espaco($j['espaco'] ?? null, $conta, true, $j['sal'] ?? null);
        // a base, só de quem faz base; a atualização, de quem escreve ou comenta (COMENTAM já contém os que escrevem)
        if (!($tipo === 'base' ? self::fazBase($esp['papel'], $esp['lista_v']) : self::comenta($esp['papel'], $esp['lista_v']))) {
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
        $cota = self::cota();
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
            self::exigirCotaDaConta($esp['dono'], strlen($bytes));
        }
        // o pedaço entra com o espaço travado: a base não vira "guardada" no meio, e a cota é a de agora (R2e B2)
        $agora = self::travado($esp['id'], static function (int $seq, int $bytesDoEspaco) use ($chave, $guardada, $parte, $partes, $bytes, $conta, $cota): ?array {
            if ($guardada()) {
                $tinha = Banco::valor('SELECT bytes FROM doc_base_pedacos WHERE espaco_id = :e AND id = :i AND parte = :p', $chave + ['p' => $parte]);
                return $tinha === null || (string) $tinha === $bytes ? ['r' => 'repetido', 'id' => $chave['i']] : ['r' => 'recusado', 'motivo' => 'formato'];
            }
            if ($bytesDoEspaco + strlen($bytes) > $cota) {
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
            if (self::apagado($esp['id'], $e['doc'])) {
                return ['r' => 'recusado', 'motivo' => 'apagado'];
            }
            $c = self::cadeia($esp['id'], $e);
            if ($c !== null) {
                return $c === 'repetido' ? ['r' => 'repetido', 'id' => $e['id']] : ['r' => 'recusado', 'motivo' => $c];
            }
            $alem = self::alemDaCadeia($esp['id'], $e);
            if ($alem !== null) {
                return ['r' => 'recusado', 'motivo' => $alem];
            }
            // RA-1/M3: a atualização grande entra na cadeia como as do docs/enviar, com os bytes nos pedaços
            if ($e['tipo'] === 'atualizacao') {
                if ($bytesDoEspaco + $e['tamanho'] > $cota) {
                    return ['r' => 'recusado', 'motivo' => 'cota'];
                }
                $novo = $seq + 1;
                Banco::executar(
                    "INSERT INTO doc_envelopes (espaco_id, seq, doc, aparelho, aseq, id, anterior, tamanho, bytes, partes, conta_id) VALUES (:e, :q, :d, :a, :s, :i, :n, :t, '', :p, :c)",
                    ['e' => $esp['id'], 'q' => $novo, 'd' => $e['doc'], 'a' => $e['aparelho'], 's' => $e['seq'], 'i' => $e['id'], 'n' => $e['anterior'], 't' => $e['tamanho'], 'p' => $partes, 'c' => $conta]
                );
                Banco::executar('UPDATE doc_espacos SET seq = :q, bytes = :b WHERE id = :e', ['q' => $novo, 'b' => $bytesDoEspaco + $e['tamanho'], 'e' => $esp['id']]);
                return ['r' => 'aceito', 'id' => $e['id'], 'seq' => $novo];
            }
            // uma base por documento E por aparelho: a nova tira só a de antes deste aparelho
            $daqui = ['e' => $esp['id'], 'd' => $e['doc'], 'a' => $e['aparelho']];
            $velhas = Banco::linhas('SELECT id, tamanho FROM doc_bases WHERE espaco_id = :e AND doc = :d AND aparelho = :a AND atual = 1', $daqui);
            $sai = array_sum(array_map(static fn ($v) => (int) $v['tamanho'], $velhas));
            $fica = max(0, $bytesDoEspaco - $sai) + $e['tamanho'];
            if ($fica > $cota) {
                return ['r' => 'recusado', 'motivo' => 'cota'];
            }
            foreach ($velhas as $v) {
                Banco::executar('DELETE FROM doc_base_pedacos WHERE espaco_id = :e AND id = :i', ['e' => $esp['id'], 'i' => (string) $v['id']]);
            }
            Banco::executar('UPDATE doc_bases SET atual = 0 WHERE espaco_id = :e AND doc = :d AND aparelho = :a', $daqui);
            Banco::executar(
                'INSERT INTO doc_bases (espaco_id, doc, aparelho, aseq, id, anterior, tamanho, partes, atual, seq) VALUES (:e, :d, :a, :s, :i, :n, :t, :p, 1, :q)',
                ['e' => $esp['id'], 'd' => $e['doc'], 'a' => $e['aparelho'], 's' => $e['seq'], 'i' => $e['id'], 'n' => $e['anterior'], 't' => $e['tamanho'], 'p' => $partes, 'q' => $seq + 1]
            );
            Banco::executar('UPDATE doc_espacos SET seq = :q, bytes = :b WHERE id = :e', ['q' => $seq + 1, 'b' => $fica, 'e' => $esp['id']]);
            return ['r' => 'aceito', 'id' => $e['id']];
        });
        // recusada ou repetida (a atualização pequena já guardada inteira, RA-1/M3): os pedaços não ficam
        if ($r['r'] !== 'aceito') {
            $limpar();
        }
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
