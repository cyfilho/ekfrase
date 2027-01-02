<?php
// SPDX-License-Identifier: AGPL-3.0-or-later
declare(strict_types=1);

namespace Ekfrase\Ponte;

/**
 * A conferência das peças da identidade por chaves (docs/protocolo/identidade/), com o sodium do PHP:
 * base64url estrito, o JSON canônico (§3), as assinaturas com contexto (§2), os parâmetros da senha e o
 * cofre (§8), o certificado e a revogação (§4), a declaração da chave de caixa (§9).
 * Dado de fora estragado vira `null`/`false`, nunca exceção.
 */
final class Cripto
{
    public const NOME_MAXIMO = 60;

    public static function temSodium(): bool
    {
        return extension_loaded('sodium') && function_exists('sodium_crypto_sign_verify_detached');
    }

    /** base64url sem `=`, canônico (uma escrita por valor); `$tam` confere o tamanho em bytes. */
    public static function b64u(mixed $s, ?int $tam = null): ?string
    {
        if (!is_string($s) || $s === '' || strlen($s) > 1 << 20 || preg_match('/^[A-Za-z0-9_-]+$/D', $s) !== 1) {
            return null;
        }
        $b = base64_decode(strtr($s, '-_', '+/'), true);
        if ($b === false || ($tam !== null && strlen($b) !== $tam)) {
            return null;
        }
        return self::paraB64u($b) === $s ? $b : null;
    }

    public static function paraB64u(string $b): string
    {
        return rtrim(strtr(base64_encode($b), '+/', '-_'), '=');
    }

    /** O JSON canônico (§3): objetos com as chaves em ordem, só inteiros seguros, textos sem controle. */
    public static function canonico(mixed $v): ?string
    {
        try {
            return json_encode(self::ordenar($v), JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE | JSON_THROW_ON_ERROR);
        } catch (\Throwable) {
            return null;
        }
    }

    private static function ordenar(mixed $v): mixed
    {
        if (is_array($v)) {
            if ($v !== [] && array_is_list($v)) {
                return array_map([self::class, 'ordenar'], $v);
            }
            $o = [];
            foreach ($v as $k => $x) {
                $o[(string) $k] = self::ordenar($x);
            }
            ksort($o, SORT_STRING);
            return $o;
        }
        if (is_int($v)) {
            if ($v > 9007199254740991 || $v < -9007199254740991) {
                throw new \RangeError('inteiro grande');
            }
            return $v;
        }
        if (is_float($v)) {
            throw new \RangeError('fração');
        }
        if (is_string($v) && !self::textoValido($v)) {
            throw new \RangeError('texto');
        }
        return $v;
    }

    /** Um texto que pode ser assinado: UTF-8, sem caractere de controle, sem U+2028/U+2029. */
    public static function textoValido(string $t): bool
    {
        return mb_check_encoding($t, 'UTF-8') && preg_match('/[\x{0}-\x{1F}\x{7F}-\x{9F}\x{2028}\x{2029}]/u', $t) !== 1;
    }

    /** Confere a assinatura Ed25519 com contexto (§2): `ekfrase/<contexto>` + 0 + a mensagem. */
    public static function conferir(string $publica, string $contexto, string $mensagem, mixed $assinatura): bool
    {
        $sig = self::b64u($assinatura, 64);
        if ($sig === null || strlen($publica) !== 32 || !self::temSodium()) {
            return false;
        }
        try {
            return sodium_crypto_sign_verify_detached($sig, 'ekfrase/' . $contexto . "\0" . $mensagem, $publica);
        } catch (\Throwable) {
            return false;
        }
    }

    /** O endereço (§1): os 16 primeiros bytes de SHA-256(cifrar ‖ assinar), em hex. */
    public static function endereco(string $assinar, string $cifrar): string
    {
        return bin2hex(substr(hash('sha256', $cifrar . $assinar, true), 0, 16));
    }

    public static function enderecoValido(mixed $e): bool
    {
        return is_string($e) && preg_match('/^[0-9a-f]{32}$/D', $e) === 1;
    }

    /** As públicas `{assinar, cifrar}` (32 bytes cada); `null` se não servirem. */
    public static function publicas(mixed $j): ?array
    {
        if (!self::soEstes($j, ['assinar', 'cifrar'])) {
            return null;
        }
        $a = self::b64u($j['assinar'], 32);
        $c = self::b64u($j['cifrar'], 32);
        if ($a === null || $c === null) {
            return null;
        }
        return ['assinar' => $a, 'cifrar' => $c, 'endereco' => self::endereco($a, $c), 'json' => ['assinar' => $j['assinar'], 'cifrar' => $j['cifrar']]];
    }

    /** O objeto tem exatamente estes campos? */
    public static function soEstes(mixed $o, array $campos): bool
    {
        if (!is_array($o) || $o === [] || array_is_list($o) || count($o) !== count($campos)) {
            return false;
        }
        foreach ($campos as $c) {
            if (!array_key_exists($c, $o)) {
                return false;
            }
        }
        return true;
    }

    private static function inteiroEntre(mixed $n, int $min, int $max): bool
    {
        return is_int($n) && $n >= $min && $n <= $max;
    }

    /** Os parâmetros da senha (§8), dentro do aceito; devolve o JSON canônico deles. */
    public static function kdf(mixed $k): ?string
    {
        if (!self::soEstes($k, ['alg', 'm', 't', 'p', 'sal']) || $k['alg'] !== 'argon2id') {
            return null;
        }
        if (!self::inteiroEntre($k['m'], 19456, 262144) || !self::inteiroEntre($k['t'], 2, 10) || !self::inteiroEntre($k['p'], 1, 4)) {
            return null;
        }
        return self::b64u($k['sal'], 16) === null ? null : self::canonico($k);
    }

    /** O cofre (§8) bem formado; devolve `[canônico do cofre, canônico do kdf]`. */
    public static function cofre(mixed $c): ?array
    {
        if (!self::soEstes($c, ['v', 'kdf', 'nonce', 'cifrado']) || $c['v'] !== 1) {
            return null;
        }
        $kdf = self::kdf($c['kdf']);
        $cifrado = self::b64u($c['cifrado']);
        if ($kdf === null || self::b64u($c['nonce'], 24) === null || $cifrado === null || strlen($cifrado) < 32 || strlen($cifrado) > 4096) {
            return null;
        }
        $canon = self::canonico($c);
        return $canon === null ? null : [$canon, $kdf];
    }

    /** O nome do aparelho (§4): sem espaço nas pontas, de 1 a 60 caracteres, que possa ser assinado. */
    public static function nomeValido(mixed $n): bool
    {
        if (!is_string($n) || !self::textoValido($n)) {
            return false;
        }
        $tam = mb_strlen($n, 'UTF-8');
        if ($tam < 1 || $tam > self::NOME_MAXIMO || preg_match('/^[\s\p{Z}\x{FEFF}]|[\s\p{Z}\x{FEFF}]$/u', $n) === 1) {
            return false;
        }
        return !class_exists(\Normalizer::class) || \Normalizer::isNormalized($n, \Normalizer::FORM_C);
    }

    private static function quandoValido(mixed $n): bool
    {
        return is_int($n) && $n >= 0 && $n <= 9007199254740991;
    }

    /** Tira a assinatura e devolve o JSON canônico do resto. */
    private static function corpo(array $o): ?string
    {
        unset($o['assinatura']);
        return self::canonico($o);
    }

    /**
     * O certificado do aparelho (§4): formato, a assinatura da pessoa e, na versão 2 (X4c-3, R2e M4), a prova de posse
     * (a assinatura do próprio aparelho sobre o mesmo corpo, contexto `certificado-aparelho-posse`). Devolve as partes
     * conferidas, com `posse` dizendo se o aparelho assinou junto, ou `null`.
     * @return array{pessoa: array, aparelho: array, nome: string, criado: int, posse: bool}|null
     */
    public static function certificado(mixed $c): ?array
    {
        if (!is_array($c) || !in_array($c['v'] ?? null, [1, 2], true)) {
            return null;
        }
        $v = $c['v'];
        $campos = ['v', 'pessoa', 'aparelho', 'nome', 'criado', 'assinatura'];
        if (!self::soEstes($c, $v === 2 ? [...$campos, 'posse'] : $campos)) {
            return null;
        }
        $pessoa = self::publicas($c['pessoa']);
        $aparelho = self::publicas($c['aparelho']);
        if ($pessoa === null || $aparelho === null || !self::nomeValido($c['nome']) || !self::quandoValido($c['criado'])) {
            return null;
        }
        $semAssinaturas = $c;
        unset($semAssinaturas['posse']);
        $corpo = self::corpo($semAssinaturas);
        if ($corpo === null || !self::conferir($pessoa['assinar'], 'certificado-aparelho', $corpo, $c['assinatura'])) {
            return null;
        }
        if ($v === 2 && !self::conferir($aparelho['assinar'], 'certificado-aparelho-posse', $corpo, $c['posse'])) {
            return null;
        }
        return ['pessoa' => $pessoa, 'aparelho' => $aparelho, 'nome' => $c['nome'], 'criado' => $c['criado'], 'posse' => $v === 2];
    }

    /**
     * A ficha de quem entra por uma mídia (§16), assinada pelo próprio aparelho.
     * @return array{aparelho: array, nome: string, criado: int}|null
     */
    public static function ficha(mixed $f): ?array
    {
        if (!self::soEstes($f, ['v', 'aparelho', 'nome', 'criado', 'assinatura']) || $f['v'] !== 1) {
            return null;
        }
        $aparelho = self::publicas($f['aparelho']);
        if ($aparelho === null || !self::nomeValido($f['nome']) || !self::quandoValido($f['criado'])) {
            return null;
        }
        $corpo = self::corpo($f);
        if ($corpo === null || !self::conferir($aparelho['assinar'], 'ficha-de-entrada', $corpo, $f['assinatura'])) {
            return null;
        }
        return ['aparelho' => $aparelho, 'nome' => $f['nome'], 'criado' => $f['criado']];
    }

    /**
     * O certificado da versão 2 ainda sem a `posse` (§16): a pessoa assinou, falta o aparelho. Não vale como certificado.
     * @return array{pessoa: array, aparelho: array, nome: string, criado: int}|null
     */
    public static function porCompletar(mixed $c): ?array
    {
        if (!self::soEstes($c, ['v', 'pessoa', 'aparelho', 'nome', 'criado', 'assinatura']) || $c['v'] !== 2) {
            return null;
        }
        $pessoa = self::publicas($c['pessoa']);
        $aparelho = self::publicas($c['aparelho']);
        if ($pessoa === null || $aparelho === null || !self::nomeValido($c['nome']) || !self::quandoValido($c['criado'])) {
            return null;
        }
        $corpo = self::corpo($c);
        if ($corpo === null || !self::conferir($pessoa['assinar'], 'certificado-aparelho', $corpo, $c['assinatura'])) {
            return null;
        }
        return ['pessoa' => $pessoa, 'aparelho' => $aparelho, 'nome' => $c['nome'], 'criado' => $c['criado']];
    }

    /** A revogação (§4); devolve `[endereço da pessoa, endereço do aparelho]` ou `null`. */
    public static function revogacao(mixed $r): ?array
    {
        if (!self::soEstes($r, ['v', 'pessoa', 'aparelho', 'quando', 'assinatura']) || $r['v'] !== 1) {
            return null;
        }
        $pessoa = self::publicas($r['pessoa']);
        if ($pessoa === null || !self::enderecoValido($r['aparelho']) || !self::quandoValido($r['quando'])) {
            return null;
        }
        $corpo = self::corpo($r);
        if ($corpo === null || !self::conferir($pessoa['assinar'], 'revogacao-aparelho', $corpo, $r['assinatura'])) {
            return null;
        }
        return [$pessoa['endereco'], $r['aparelho']];
    }

    /** A declaração da chave de caixa (§9); devolve `[públicas da pessoa, geração]` ou `null`. */
    public static function declaracao(mixed $d): ?array
    {
        if (!self::soEstes($d, ['v', 'pessoa', 'geracao', 'cifrar', 'quando', 'assinatura']) || $d['v'] !== 1) {
            return null;
        }
        $pessoa = self::publicas($d['pessoa']);
        if ($pessoa === null || !self::inteiroEntre($d['geracao'], 1, 1000000) || self::b64u($d['cifrar'], 32) === null || !self::quandoValido($d['quando'])) {
            return null;
        }
        $corpo = self::corpo($d);
        if ($corpo === null || !self::conferir($pessoa['assinar'], 'caixa-da-pessoa', $corpo, $d['assinatura'])) {
            return null;
        }
        return [$pessoa, (int) $d['geracao']];
    }

    /**
     * O pedido assinado por um aparelho (§13, X2c-4), conferido no formato e no desafio. Quem chama confere o nome do
     * servidor (a versão 2) e a assinatura, com a chave do certificado guardado. Devolve
     * `[pessoa, aparelho, acao, alvo, corpo]` ou `null`.
     */
    public static function pedido(mixed $p, string $desafio): ?array
    {
        $v = is_array($p) ? $p['v'] ?? null : null;
        $campos = ['v', 'pessoa', 'aparelho', 'acao', 'alvo', 'desafio', 'assinatura'];
        if (!in_array($v, [1, 2], true) || !self::soEstes($p, $v === 2 ? [...$campos, 'servidor'] : $campos)) {
            return null;
        }
        if (!self::enderecoValido($p['pessoa']) || !self::enderecoValido($p['aparelho']) || !in_array($p['acao'], ['ver', 'tirar', 'cancelar'], true)) {
            return null;
        }
        $alvoCerto = $p['acao'] === 'tirar' ? self::enderecoValido($p['alvo']) && $p['alvo'] !== $p['aparelho'] : $p['alvo'] === null;
        if (!$alvoCerto || !is_string($p['desafio']) || $desafio === '' || !hash_equals($desafio, $p['desafio'])) {
            return null;
        }
        $corpo = self::corpo($p);
        return $corpo === null ? null : [$p['pessoa'], $p['aparelho'], $p['acao'], $p['alvo'], $corpo];
    }

    /**
     * O pedido com que a pessoa cria a conta (§18): dela, sobre este desafio e sobre o pacote inteiro. O nome do servidor,
     * quem chama já comparou com o seu.
     */
    public static function pedidoDeConta(mixed $p, array $pessoa, array $pacote, string $desafio): bool
    {
        if (!self::soEstes($p, ['v', 'pessoa', 'servidor', 'pacote', 'desafio', 'assinatura']) || $p['v'] !== 1 || $p['pessoa'] !== $pessoa['endereco']) {
            return false;
        }
        unset($pacote['pedido']);
        $resto = self::canonico($pacote);
        $corpo = self::corpo($p);
        return $resto !== null && $corpo !== null
            && $desafio !== '' && $p['desafio'] === $desafio
            && $p['pacote'] === self::paraB64u(hash('sha256', $resto, true))
            && self::conferir($pessoa['assinar'], 'criar-conta', $corpo, $p['assinatura']);
    }

    /** O contexto de uma caixa (§5). */
    public static function contextoDeCaixa(mixed $c): bool
    {
        return is_string($c) && preg_match('/^[a-z][a-z0-9-]{0,62}(:[A-Za-z0-9._-]{1,128}){0,4}$/D', $c) === 1;
    }
}

/**
 * A conta e as chaves (X2, ARQUITETURA §5 e §7.4): a pessoa de cada conta, o cofre, os aparelhos, a caixa de
 * entrada de chaves e os pedidos de "confirme no outro aparelho". A ponte guarda e confere; nunca vê a senha nem
 * a semente da pessoa (o cofre chega cifrado; a guarda sozinha não abre nada).
 *
 * O estado de uma conta:
 * - **antiga** (sem linha em `id_cofres`): a senha ainda no jeito de antes (`password_hash` da senha). No próximo
 *   login, o aparelho manda a senha uma última vez e as chaves novas, e a conta troca;
 * - **com chaves**: `contas.senha_hash` é o `password_hash` da chave de ENTRAR (§8), a pessoa e o cofre existem;
 * - **trancada**: a senha foi redefinida pelo e-mail; o cofre ainda é o da senha antiga. Abre com o kit, com a cópia
 *   de um aparelho seu (a guarda dividida) ou começa uma pessoa nova. **A espera (M1c, X2c-4):** a guarda e a pessoa
 *   nova só passadas `ESPERA_HORAS` da redefinição (o kit abre na hora); nesse tempo, um aparelho da pessoa, pelo
 *   pedido assinado (`chaves/assinado`), vê o aviso, tira outro aparelho ou cancela a redefinição (a senha de antes volta).
 */
final class Chaves
{
    /** Aparelhos ativos por conta. */
    public const APARELHOS_MAXIMO = 30;
    /** Quanto tempo um pedido de "confirme no outro aparelho" fica aberto. */
    public const PEDIDO_MINUTOS = 15;
    /** Caixas esperando por aparelho, e o tamanho de cada uma (base64url). */
    public const CAIXAS_POR_APARELHO = 100;
    public const CAIXA_MAXIMO = 16384;
    /** M1c (X2c-4): depois de redefinir a senha pelo e-mail, a guarda e a pessoa nova só passadas estas horas. */
    public const ESPERA_HORAS = 72;
    /** Quanto tempo vale o desafio do pedido assinado por um aparelho. */
    public const DESAFIO_MINUTOS = 5;

    private static ?string $segredoCache = null;

    /** A conta já tem chaves (o login novo)? Sem a tabela (banco antigo), não. */
    public static function temChaves(int $conta): bool
    {
        try {
            return Banco::valor('SELECT 1 FROM id_cofres WHERE conta_id = :c', ['c' => $conta]) !== null;
        } catch (\PDOException) {
            return false;
        }
    }

    public static function exigirSodium(): void
    {
        if (!Cripto::temSodium()) {
            Resposta::erro('sem_sodium', 503);
        }
    }

    // ---------- antes do login ----------

    /** Um segredo deste servidor (para os parâmetros falsos): o dos segredos, ou um sorteado e guardado no banco. */
    private static function segredo(): string
    {
        if (self::$segredoCache !== null) {
            return self::$segredoCache;
        }
        $s = (string) (Segredos::todos()['chave_servidor'] ?? '');
        if (strlen($s) < 32) {
            Banco::executar('INSERT IGNORE INTO id_servidor (nome, valor) VALUES (:n, :v)', ['n' => 'parametros', 'v' => bin2hex(random_bytes(32))]);
            $s = (string) Banco::valor('SELECT valor FROM id_servidor WHERE nome = :n', ['n' => 'parametros']);
        }
        return self::$segredoCache = $s;
    }

    /**
     * POST conta/parametros {email}: os parâmetros do Argon2id da conta, antes do login. Para e-mail que não existe,
     * parâmetros falsos e sempre os mesmos (tirados do e-mail com um segredo do servidor), com a mesma cara dos de
     * verdade. `antigo` é sempre false desde 27/11/2026 (M3, B2): o app não manda mais a senha em claro.
     */
    public static function parametros(): void
    {
        Sessao::exigirCsrf();
        $email = mb_strtolower(Entrada::texto('email', 190));
        if ($email === '') {
            Resposta::erro('vazio');
        }
        $id = Banco::valor('SELECT id FROM contas WHERE email = :e', ['e' => $email]);
        $kdf = null;
        if ($id !== null) {
            try {
                $kdf = Banco::valor('SELECT kdf FROM id_cofres WHERE conta_id = :c', ['c' => (int) $id]);
            } catch (\PDOException) {
                $kdf = null;
            }
        }
        if ($kdf === null) {
            $sal = substr(hash_hmac('sha256', 'sal|' . $email, self::segredo(), true), 0, 16);
            $kdf = Cripto::canonico(['alg' => 'argon2id', 'm' => 19456, 't' => 2, 'p' => 1, 'sal' => Cripto::paraB64u($sal)]);
        }
        // M3 e B2 (X2c-2): as contas de antes acabaram em 27/11/2026. `antigo` é sempre false (o app nunca mais manda a
        // senha em claro); quem sobrou sem chaves ganha os parâmetros falsos, como quem não existe, e entra pelo "esqueci".
        Resposta::ok(['kdf' => json_decode((string) $kdf, true), 'antigo' => false]);
    }

    // ---------- o estado ----------

    /** O que o aparelho precisa saber das chaves da conta (vai junto do login e em `chaves/eu`). */
    public static function estado(int $conta): array
    {
        $base = ['antiga' => true, 'kdf' => null, 'pessoa' => null, 'cofre' => null, 'trancado' => false, 'redefinida_em' => null, 'espera_ate' => null, 'caixa' => null, 'geracao' => 0, 'kit_conferido' => false, 'aparelho' => Sessao::aparelho(), 'desafio' => Sessao::desafio()];
        try {
            $l = Banco::linha(
                'SELECT f.kdf, f.cofre, f.trancado, p.endereco, p.assinar, p.cifrar, p.caixa, p.geracao, p.kit_conferido_em
                   FROM id_cofres f JOIN id_pessoas p ON p.conta_id = f.conta_id WHERE f.conta_id = :c',
                ['c' => $conta]
            );
        } catch (\PDOException) {
            return $base;
        }
        if ($l === null) {
            return $base;
        }
        return [
            'antiga' => false,
            'kdf' => json_decode((string) $l['kdf'], true),
            'pessoa' => ['endereco' => (string) $l['endereco'], 'assinar' => (string) $l['assinar'], 'cifrar' => (string) $l['cifrar']],
            // M1a: o cofre trancado (o da senha de antes) não sai: com ele, quem redefiniu pelo e-mail tentaria
            // adivinhar a senha antiga no computador dele, sem limite. O app não usa o cofre trancado.
            'cofre' => (int) $l['trancado'] === 1 ? null : json_decode((string) $l['cofre'], true),
            'trancado' => (int) $l['trancado'] === 1,
            ...self::espera($conta),
            'caixa' => json_decode((string) $l['caixa'], true),
            'geracao' => (int) $l['geracao'],
            'kit_conferido' => $l['kit_conferido_em'] !== null,
        ] + $base;
    }

    /**
     * M1c: a espera da conta trancada pela redefinição do e-mail: `redefinida_em` e `espera_ate` (milissegundos desde
     * 1970; `espera_ate` só enquanto não passou), ou os dois `null`.
     */
    public static function espera(int $conta): array
    {
        $l = Banco::linha(
            'SELECT UNIX_TIMESTAMP(redefinida_em) AS em, UNIX_TIMESTAMP(redefinida_em + INTERVAL ' . self::ESPERA_HORAS . ' HOUR) AS ate,
                    redefinida_em + INTERVAL ' . self::ESPERA_HORAS . ' HOUR > NOW() AS esperando
               FROM id_cofres WHERE conta_id = :c AND trancado = 1 AND redefinida_em IS NOT NULL',
            ['c' => $conta]
        );
        if ($l === null) {
            return ['redefinida_em' => null, 'espera_ate' => null];
        }
        return ['redefinida_em' => (int) $l['em'] * 1000, 'espera_ate' => (int) $l['esperando'] === 1 ? (int) $l['ate'] * 1000 : null];
    }

    /** A guarda e a pessoa nova esperam as 72 h: antes disso, `espera` 409 com `ate`. */
    private static function exigirFimDaEspera(int $conta): void
    {
        $ate = self::espera($conta)['espera_ate'];
        if ($ate !== null) {
            Resposta::erro('espera', 409, ['ate' => $ate]);
        }
    }

    /** GET chaves/eu */
    public static function eu(): void
    {
        $conta = Sessao::contaId() ?? Resposta::erro('login', 401);
        Resposta::ok(['chaves' => self::estado($conta)]);
    }

    /** A pessoa da conta: `[endereço, assinar (bytes), geração, trancado]` ou `null` (conta antiga). */
    private static function pessoaDa(int $conta): ?array
    {
        $l = Banco::linha(
            'SELECT p.endereco, p.assinar, p.geracao, f.trancado, f.kdf FROM id_pessoas p JOIN id_cofres f ON f.conta_id = p.conta_id WHERE p.conta_id = :c',
            ['c' => $conta]
        );
        if ($l === null) {
            return null;
        }
        return ['endereco' => (string) $l['endereco'], 'assinar' => (string) Cripto::b64u((string) $l['assinar'], 32), 'geracao' => (int) $l['geracao'], 'trancado' => (int) $l['trancado'] === 1, 'kdf' => (string) $l['kdf']];
    }

    // ---------- o pacote das chaves de uma conta nova (ou que troca) ----------

    /** Quantas gerações de antes e quantos aparelhos (com os revogados) um pacote traz de outro servidor. */
    private const TRAZIDOS_MAXIMO = 200;

    /**
     * O que a pessoa assinou é para este servidor? O nome errado diz isso, e não que a assinatura é falsa: com
     * `assinatura`, o app apaga as chaves dele.
     */
    private static function exigirEsteServidor(array $pedido): void
    {
        if (!is_string($pedido['servidor'] ?? null)) {
            Resposta::erro('versao');
        }
        if ($pedido['servidor'] !== Email::nomeDoServidor()) {
            Resposta::erro('outro_servidor', 409);
        }
    }

    /** A pessoa que já tem conta aqui não ganha outra: o app entra na dela. */
    private static function exigirPessoaSemConta(string $pessoa, int $menos): void
    {
        if (Banco::valor('SELECT 1 FROM id_pessoas WHERE endereco = :e AND conta_id <> :c', ['e' => $pessoa, 'c' => $menos]) !== null) {
            Resposta::erro('conta_daqui', 409);
        }
    }

    /**
     * Confere o pacote que o aparelho manda ao criar as chaves de uma conta (criar conta, a troca da conta antiga,
     * redefinir uma conta antiga, a pessoa nova), na ordem da identidade §18:
     * `{entrar, cofre, assinatura_cofre, caixa (a declaração da geração de agora), certificado, guarda, prova, pedido}`.
     * A pessoa é a da declaração; o pedido é dela, para este servidor e sobre o pacote inteiro; o certificado tem de ser
     * dela; o cofre, assinado por ela; a prova, a do aparelho sobre o desafio desta sessão. `$kdf` (canônico) obriga os
     * parâmetros do cofre. Com `$trazer` (criar conta e o cadastro), a pessoa pode já existir em outro servidor, e o
     * pacote traz também `declaracoes` e `aparelhos` (X13-9); sem eles, ela nasce aqui, na geração 1.
     */
    public static function lerPacote(mixed $p, ?string $kdf = null, bool $trazer = false): array
    {
        self::exigirSodium();
        if (is_array($p) && !array_is_list($p) && !array_key_exists('pedido', $p)) {
            Resposta::erro('versao'); // um app de antes da X13-9
        }
        $campos = ['entrar', 'cofre', 'assinatura_cofre', 'caixa', 'certificado', 'guarda', 'prova', 'pedido'];
        $daTrazida = ['declaracoes', 'aparelhos'];
        $trazida = $trazer && is_array($p) && array_intersect_key($p, array_flip($daTrazida)) !== [];
        if (!Cripto::soEstes($p, $trazida ? [...$campos, ...$daTrazida] : $campos) || !is_array($p['pedido'])) {
            Resposta::erro('chaves');
        }
        self::exigirEsteServidor($p['pedido']);
        $entrar = Cripto::b64u($p['entrar'], 32);
        $cofre = Cripto::cofre($p['cofre']);
        $dec = Cripto::declaracao($p['caixa']);
        $cert = Cripto::certificado($p['certificado']);
        if ($entrar === null || $cofre === null || $dec === null || $cert === null || Cripto::b64u($p['guarda'], 32) === null) {
            Resposta::erro('chaves');
        }
        [$pessoa, $geracao] = $dec;
        if (!Cripto::pedidoDeConta($p['pedido'], $pessoa, $p, Sessao::desafio())) {
            Resposta::erro('chaves');
        }
        if ((!$trazida && $geracao !== 1) || $cert['pessoa']['endereco'] !== $pessoa['endereco'] || ($kdf !== null && $cofre[1] !== $kdf)) {
            Resposta::erro('chaves');
        }
        if (!Cripto::conferir($pessoa['assinar'], 'cofre-da-pessoa', $cofre[0], $p['assinatura_cofre'])) {
            Resposta::erro('chaves');
        }
        if (!Cripto::conferir($cert['aparelho']['assinar'], 'sessao-aparelho', Sessao::desafio(), $p['prova'])) {
            Resposta::erro('chaves');
        }
        // X4c-3 (R2e M4): aparelho novo só com a prova de posse (a versão 2); a 1 é de um app de antes
        if (!$cert['posse'] && !self::aparelhoRegistrado(Sessao::contaId(), $cert['aparelho']['endereco'])) {
            Resposta::erro('versao');
        }
        $deFora = $trazida ? self::lerTrazida($p['declaracoes'], $p['aparelhos'], $pessoa['endereco'], $geracao, $cert['aparelho']['endereco']) : null;
        self::exigirPessoaSemConta($pessoa['endereco'], Sessao::contaId() ?? 0);
        if (Banco::valor('SELECT 1 FROM id_aparelhos WHERE endereco = :e AND conta_id <> :c', ['e' => $cert['aparelho']['endereco'], 'c' => Sessao::contaId() ?? 0]) !== null) {
            Resposta::erro('aparelho_alheio', 409); // um aparelho, uma conta (o gravarAparelho confere de novo, dentro da transação)
        }
        return [
            'entrar' => (string) $p['entrar'],
            'cofre' => $cofre[0],
            'kdf' => $cofre[1],
            'pessoa' => $pessoa,
            'caixa' => Cripto::canonico($p['caixa']),
            'geracao' => $geracao,
            'certificado' => $cert,
            'certificado_json' => Cripto::canonico($p['certificado']),
            'guarda' => (string) $p['guarda'],
            'trazida' => $deFora,
        ];
    }

    /**
     * O que a pessoa traz de outro servidor: as gerações de antes, todas e em ordem (cada aparelho revogado fez nascer
     * uma), e os aparelhos dela. O que pede a conta está entre eles, e não pode ter sido revogado. Um aparelho que não
     * confere fica de fora.
     * @return array{declaracoes: string[], aparelhos: array<string, array{certificado: array, json: string, revogacao: ?string}>}
     */
    private static function lerTrazida(mixed $declaracoes, mixed $aparelhos, string $pessoa, int $geracao, string $este): array
    {
        foreach ([$declaracoes, $aparelhos] as $l) {
            if (!is_array($l) || !array_is_list($l) || count($l) > self::TRAZIDOS_MAXIMO) {
                Resposta::erro('chaves');
            }
        }
        if (count($declaracoes) !== $geracao - 1) {
            Resposta::erro('chaves');
        }
        foreach ($declaracoes as $i => $x) {
            $d = Cripto::declaracao($x);
            if ($d === null || $d[0]['endereco'] !== $pessoa || $d[1] !== $i + 1) {
                Resposta::erro('chaves');
            }
        }
        $lidos = [];
        foreach ($aparelhos as $x) {
            $cert = is_array($x) ? Cripto::certificado($x['certificado'] ?? null) : null;
            if ($cert === null || $cert['pessoa']['endereco'] !== $pessoa || !$cert['posse']) {
                continue;
            }
            $e = $cert['aparelho']['endereco'];
            $lidos[$e] ??= ['certificado' => $cert, 'json' => (string) Cripto::canonico($x['certificado']), 'revogacao' => null];
            if (Cripto::revogacao($x['revogacao'] ?? null) === [$pessoa, $e]) {
                $lidos[$e]['revogacao'] = (string) Cripto::canonico($x['revogacao']);
            }
        }
        if (!isset($lidos[$este])) {
            Resposta::erro('chaves');
        }
        if ($lidos[$este]['revogacao'] !== null) {
            Resposta::erro('revogado', 409);
        }
        return ['declaracoes' => array_map(static fn (array $d): string => (string) Cripto::canonico($d), $declaracoes), 'aparelhos' => $lidos];
    }

    /** Grava o pacote conferido (dentro de uma transação de quem chama) e liga esta sessão ao aparelho. */
    public static function gravarPacote(int $conta, array $k): void
    {
        self::exigirPessoaSemConta($k['pessoa']['endereco'], $conta);
        $antes = Banco::valor('SELECT endereco FROM id_pessoas WHERE conta_id = :c', ['c' => $conta]);
        Banco::executar('DELETE FROM id_pessoas WHERE conta_id = :c', ['c' => $conta]);
        if ($antes !== null && (string) $antes !== $k['pessoa']['endereco']) {
            // B7-2b: a lista assinada de cada espaço é da pessoa, não da conta. Com outra pessoa, a conta sai dos espaços
            // dos outros e só volta por um convite. Depois do DELETE de cima, que o `docs/membros` espera (a trava dele).
            Banco::executar("DELETE FROM doc_membros WHERE conta_id = :c AND papel <> 'dono'", ['c' => $conta]);
        }
        Banco::executar(
            'INSERT INTO id_pessoas (conta_id, endereco, assinar, cifrar, caixa, geracao, trazida) VALUES (:c, :e, :a, :f, :x, :g, :t)',
            [
                'c' => $conta, 'e' => $k['pessoa']['endereco'], 'a' => $k['pessoa']['json']['assinar'], 'f' => $k['pessoa']['json']['cifrar'],
                'x' => $k['caixa'], 'g' => $k['geracao'], 't' => $k['trazida'] === null ? 0 : 1,
            ]
        );
        foreach ([...($k['trazida']['declaracoes'] ?? []), (string) $k['caixa']] as $i => $d) {
            self::guardarDeclaracao($conta, $i + 1, $d, $i === 0);
        }
        Banco::executar(
            'INSERT INTO id_cofres (conta_id, kdf, cofre, trancado) VALUES (:c, :k, :f, 0)
             ON DUPLICATE KEY UPDATE kdf = VALUES(kdf), cofre = VALUES(cofre), trancado = 0, redefinida_em = NULL, senha_antes = NULL, kdf_antes = NULL',
            ['c' => $conta, 'k' => $k['kdf'], 'f' => $k['cofre']]
        );
        Banco::executar('UPDATE contas SET senha_hash = :h WHERE id = :c', ['h' => password_hash($k['entrar'], PASSWORD_DEFAULT), 'c' => $conta]);
        self::porTrazidos($conta, $k['trazida']['aparelhos'] ?? [], $k['certificado']['aparelho']['endereco']);
        self::gravarAparelho($conta, $k['certificado'], (string) $k['certificado_json'], $k['guarda']);
    }

    /**
     * Os outros aparelhos da pessoa que chegou de outro servidor. O que já é de outra conta daqui fica de fora. Dos que
     * ainda valem, entram os que cabem; os revogados entram todos, e por isso nenhum deles volta por aqui.
     */
    private static function porTrazidos(int $conta, array $aparelhos, string $este): void
    {
        $ativos = 1;
        foreach ($aparelhos as $e => $a) {
            if ($e === $este || ($a['revogacao'] === null && $ativos >= self::APARELHOS_MAXIMO)
                || Banco::valor('SELECT 1 FROM id_aparelhos WHERE endereco = :e AND conta_id <> :c', ['e' => $e, 'c' => $conta]) !== null) {
                continue;
            }
            self::gravarAparelho($conta, $a['certificado'], $a['json'], null, false);
            if ($a['revogacao'] === null) {
                $ativos++;
            } else {
                Banco::executar('UPDATE id_aparelhos SET revogado_em = NOW(), revogacao = :r WHERE conta_id = :c AND endereco = :e', ['r' => $a['revogacao'], 'c' => $conta, 'e' => $e]);
            }
        }
    }

    /** M9: guarda a declaração da geração `g` (todas ficam: o aparelho confere com elas o que chega na caixa). */
    private static function guardarDeclaracao(int $conta, int $g, string $declaracao, bool $pessoaNova = false): void
    {
        try {
            if ($pessoaNova) {
                Banco::executar('DELETE FROM id_declaracoes WHERE conta_id = :c', ['c' => $conta]);
            }
            Banco::executar(
                'INSERT INTO id_declaracoes (conta_id, geracao, declaracao) VALUES (:c, :g, :d) ON DUPLICATE KEY UPDATE declaracao = VALUES(declaracao)',
                ['c' => $conta, 'g' => $g, 'd' => $declaracao]
            );
        } catch (\PDOException) {
            // sem a tabela (o esquema ainda não passou): o aparelho só confere a geração de agora
        }
    }

    /** A linha (conta, endereço) do aparelho já existe? */
    private static function aparelhoRegistrado(?int $conta, string $aparelho): bool
    {
        return $conta !== null && Banco::valor('SELECT 1 FROM id_aparelhos WHERE conta_id = :c AND endereco = :e', ['c' => $conta, 'e' => $aparelho]) !== null;
    }

    /**
     * Põe (ou atualiza) o aparelho e, com `$ligar`, liga esta sessão a ele. X4c-3 (R2e M4): um aparelho, uma conta (o endereço é único no
     * banco inteiro: de outra conta, `aparelho_alheio` 409); aparelho novo só com a prova de posse (`versao`); a versão 1
     * só vale para a linha que já existe e nunca troca um certificado que tem a posse; a versão 2 troca o guardado.
     */
    private static function gravarAparelho(int $conta, array $cert, string $json, ?string $guarda, bool $ligar = true): void
    {
        $e = $cert['aparelho']['endereco'];
        if (Banco::valor('SELECT 1 FROM id_aparelhos WHERE endereco = :e AND conta_id <> :c', ['e' => $e, 'c' => $conta]) !== null) {
            Resposta::erro('aparelho_alheio', 409);
        }
        $antes = Banco::linha('SELECT certificado FROM id_aparelhos WHERE conta_id = :c AND endereco = :e', ['c' => $conta, 'e' => $e]);
        if ($antes === null) {
            if (!$cert['posse']) {
                Resposta::erro('versao');
            }
            try {
                // sem ON DUPLICATE KEY UPDATE: com o endereço único, ele trocaria a linha de OUTRA conta
                Banco::executar(
                    'INSERT INTO id_aparelhos (conta_id, endereco, pessoa, certificado, nome, criado, guarda) VALUES (:c, :e, :p, :j, :n, :t, :g)',
                    ['c' => $conta, 'e' => $e, 'p' => $cert['pessoa']['endereco'], 'j' => $json, 'n' => $cert['nome'], 't' => $cert['criado'], 'g' => $guarda]
                );
            } catch (\PDOException $x) {
                // outro pedido gravou o mesmo endereço entre a conferência e o INSERT: da mesma conta, tudo bem
                if ((string) $x->getCode() !== '23000') {
                    throw $x;
                }
                if (!self::aparelhoRegistrado($conta, $e)) {
                    Resposta::erro('aparelho_alheio', 409);
                }
            }
        } else {
            $guardado = Cripto::certificado(json_decode((string) $antes['certificado'], true));
            if ($cert['posse'] || !($guardado['posse'] ?? false)) {
                Banco::executar(
                    'UPDATE id_aparelhos SET pessoa = :p, certificado = :j, nome = :n, criado = :t, guarda = COALESCE(:g, guarda), visto_em = NOW()
                     WHERE conta_id = :c AND endereco = :e',
                    ['c' => $conta, 'e' => $e, 'p' => $cert['pessoa']['endereco'], 'j' => $json, 'n' => $cert['nome'], 't' => $cert['criado'], 'g' => $guarda]
                );
            } else {
                Banco::executar('UPDATE id_aparelhos SET guarda = COALESCE(:g, guarda), visto_em = NOW() WHERE conta_id = :c AND endereco = :e', ['c' => $conta, 'e' => $e, 'g' => $guarda]);
            }
        }
        // quem entrou por uma mídia já não está esperando (M1)
        Banco::executar('DELETE FROM id_entradas WHERE conta_id = :c AND endereco = :e AND revogado_em IS NULL', ['c' => $conta, 'e' => $e]);
        if ($ligar) {
            Sessao::ligarAparelho($e);
        }
    }

    /** O aparelho saiu desta conta (revogado ou tirado), já registrado ou ainda esperando voltar pela mídia? */
    private static function saiuDaConta(int $conta, string $e): bool
    {
        $p = ['c' => $conta, 'e' => $e];
        return Banco::valor('SELECT 1 FROM id_aparelhos WHERE conta_id = :c AND endereco = :e AND (revogado_em IS NOT NULL OR tirado_em IS NOT NULL)', $p) !== null
            || Banco::valor('SELECT 1 FROM id_entradas WHERE conta_id = :c AND endereco = :e AND revogado_em IS NOT NULL', $p) !== null;
    }

    /** Cabe mais um aparelho na conta? Os que esperam voltar pela mídia também contam; `$menos` é o que está entrando. */
    private static function exigirLugar(int $conta, string $menos): void
    {
        $p = ['c' => $conta, 'e' => $menos];
        $quantos = (int) Banco::valor('SELECT COUNT(*) FROM id_aparelhos WHERE conta_id = :c AND endereco <> :e AND revogado_em IS NULL', $p)
            + (int) Banco::valor('SELECT COUNT(*) FROM id_entradas WHERE conta_id = :c AND endereco <> :e AND revogado_em IS NULL', $p);
        if ($quantos >= self::APARELHOS_MAXIMO) {
            Resposta::erro('muitos', 409);
        }
    }

    /** O pedido trouxe o pacote? Sem ele, `versao` (um app de antes, que ainda manda a senha). */
    public static function pacoteDoPedido(string $campo = 'chaves'): mixed
    {
        $p = Entrada::json()[$campo] ?? null;
        if (!is_array($p)) {
            Resposta::erro(isset(Entrada::json()['senha']) || isset(Entrada::json()['nova']) ? 'versao' : 'chaves');
        }
        return $p;
    }

    // ---------- o cofre ----------

    /**
     * POST chaves/cofre {cofre, assinatura}: guarda o cofre novo (o cofre trancado refeito pelo kit ou pela cópia de
     * um aparelho). Os parâmetros têm de ser os da senha de agora, e a assinatura, da pessoa da conta.
     */
    public static function guardarCofre(): void
    {
        Sessao::exigirCsrf();
        self::exigirSodium();
        $conta = Sessao::contaId() ?? Resposta::erro('login', 401);
        $p = self::pessoaDa($conta) ?? Resposta::erro('antiga', 409);
        $cofre = Cripto::cofre(Entrada::json()['cofre'] ?? null) ?? Resposta::erro('chaves');
        if ($cofre[1] !== $p['kdf']) {
            Resposta::erro('kdf', 409);
        }
        if (!Cripto::conferir($p['assinar'], 'cofre-da-pessoa', $cofre[0], Entrada::json()['assinatura'] ?? null)) {
            Resposta::erro('assinatura', 403);
        }
        Banco::executar('UPDATE id_cofres SET cofre = :f, trancado = 0, redefinida_em = NULL, senha_antes = NULL, kdf_antes = NULL WHERE conta_id = :c', ['f' => $cofre[0], 'c' => $conta]);
        Resposta::ok(['chaves' => self::estado($conta)]);
    }

    /** POST chaves/migrar {senha, chaves}: a conta de antes, já aberta neste aparelho, troca para as chaves. */
    public static function migrar(): void
    {
        Sessao::exigirCsrf();
        $conta = Sessao::contaId() ?? Resposta::erro('login', 401);
        if (self::temChaves($conta)) {
            Resposta::erro('ja_tem', 409);
        }
        $k = self::lerPacote(self::pacoteDoPedido());
        Conta::conferirSenhaAntiga($conta, 'senha');
        $pdo = Banco::pdo();
        $pdo->beginTransaction();
        try {
            self::gravarPacote($conta, $k);
            $pdo->commit();
        } catch (\Throwable $e) {
            $pdo->rollBack();
            throw $e;
        }
        Sessao::lembrarAparelho();
        Resposta::ok(['chaves' => self::estado($conta)]);
    }

    /**
     * POST chaves/pessoa {entrar, chaves}: o cofre trancado sem kit e sem outro aparelho: a conta começa uma pessoa
     * nova (um kit novo). Os aparelhos da pessoa de antes saem; o que estava cifrado para ela não abre mais. A conta sai
     * dos espaços dos outros (B7-2b, no `gravarPacote`); os dela continuam dela.
     */
    public static function novaPessoa(): void
    {
        Sessao::exigirCsrf();
        $conta = Sessao::contaId() ?? Resposta::erro('login', 401);
        $p = self::pessoaDa($conta) ?? Resposta::erro('antiga', 409);
        if (!$p['trancado']) {
            Resposta::erro('nao_trancado', 409);
        }
        self::exigirFimDaEspera($conta);
        Conta::conferirChaveDeEntrar($conta, 'entrar');
        $k = self::lerPacote(self::pacoteDoPedido(), $p['kdf']);
        if ($k['entrar'] !== Entrada::texto('entrar', 64)) {
            Resposta::erro('chaves');
        }
        $pdo = Banco::pdo();
        $pdo->beginTransaction();
        try {
            // a presença é por aparelho: sai antes dos aparelhos (B7-2b)
            Banco::executar('DELETE FROM doc_presenca WHERE aparelho IN (SELECT endereco FROM id_aparelhos WHERE conta_id = :c)', ['c' => $conta]);
            Banco::executar('DELETE FROM id_aparelhos WHERE conta_id = :c', ['c' => $conta]);
            Banco::executar('DELETE FROM id_entradas WHERE conta_id = :c', ['c' => $conta]);
            Banco::executar('DELETE FROM id_caixa_chaves WHERE conta_id = :c', ['c' => $conta]);
            Banco::executar('DELETE FROM id_pedidos WHERE conta_id = :c', ['c' => $conta]);
            self::gravarPacote($conta, $k);
            $pdo->commit();
        } catch (\Throwable $e) {
            $pdo->rollBack();
            throw $e;
        }
        // A1: as outras sessões da conta caem (os aparelhos da pessoa de antes já saíram); esta continua
        Sessao::subirVersao($conta);
        Sessao::lembrarAparelho();
        Resposta::okEDepois(['chaves' => self::estado($conta)], self::avisoDePessoaNova($conta));
    }

    /** M1b: o e-mail "a sua conta começou chaves novas" (se não foi a pessoa, ela fica sabendo). */
    private static function avisoDePessoaNova(int $conta): \Closure
    {
        $c = Banco::linha('SELECT nome, email, idioma FROM contas WHERE id = :id', ['id' => $conta]);
        $tema = Mensagem::tema(Entrada::texto('app', 40));
        $quando = date('d/m/Y H:i');
        return static function () use ($c, $tema, $quando): void {
            if ($c === null || !Email::ligado()) {
                return;
            }
            Mensagem::mandar(
                (string) $c['email'],
                (string) $tema['id'],
                (string) ($c['idioma'] ?? 'pt-BR'),
                'pessoa_nova',
                ['nome' => (string) $c['nome'], 'quando' => $quando],
                ['pessoa_nova.ola', 'pessoa_nova.texto', 'pessoa_nova.nao_fui'],
                Email::site() . '/conta'
            );
        };
    }

    /** POST chaves/kit: a pessoa conferiu o kit (as 3 palavras); os aparelhos param de lembrar. */
    public static function kitConferido(): void
    {
        Sessao::exigirCsrf();
        $conta = Sessao::contaId() ?? Resposta::erro('login', 401);
        Banco::executar('UPDATE id_pessoas SET kit_conferido_em = NOW() WHERE conta_id = :c', ['c' => $conta]);
        Resposta::ok();
    }

    // ---------- os aparelhos ----------

    /** GET chaves/aparelhos: os aparelhos da conta (com as revogações). */
    public static function aparelhos(): void
    {
        $conta = Sessao::contaId() ?? Resposta::erro('login', 401);
        $este = Sessao::aparelho();
        $lista = [];
        foreach (Banco::linhas('SELECT endereco, nome, criado, certificado, revogacao, revogado_em, tirado_em, visto_em FROM id_aparelhos WHERE conta_id = :c ORDER BY revogado_em IS NOT NULL, visto_em DESC, id', ['c' => $conta]) as $l) {
            $lista[] = [
                'endereco' => (string) $l['endereco'],
                'nome' => (string) $l['nome'],
                'criado' => (int) $l['criado'],
                'certificado' => json_decode((string) $l['certificado'], true),
                'revogacao' => $l['revogacao'] === null ? null : json_decode((string) $l['revogacao'], true),
                'revogado_em' => $l['revogado_em'],
                'tirado_em' => $l['tirado_em'],
                'visto_em' => $l['visto_em'],
                'este' => $este === (string) $l['endereco'],
            ];
        }
        // à parte, para o app de antes não tropeçar num certificado que ainda não vale
        $esperando = [];
        foreach (Banco::linhas('SELECT endereco, nome, criado, revogacao, revogado_em, registrado_em FROM id_entradas WHERE conta_id = :c ORDER BY revogado_em IS NOT NULL, registrado_em DESC, endereco', ['c' => $conta]) as $l) {
            $esperando[] = [
                'endereco' => (string) $l['endereco'],
                'nome' => (string) $l['nome'],
                'criado' => (int) $l['criado'],
                'revogacao' => $l['revogacao'] === null ? null : json_decode((string) $l['revogacao'], true),
                'revogado_em' => $l['revogado_em'],
                'registrado_em' => $l['registrado_em'],
            ];
        }
        Resposta::ok(['aparelhos' => $lista, 'esperando' => $esperando]);
    }

    /**
     * POST chaves/aparelhos {certificado, guarda?, prova}: apresenta (ou atualiza) um aparelho da pessoa da conta e
     * liga esta sessão a ele. A prova é a assinatura do aparelho sobre o desafio da sessão. X4c-3: aparelho novo só com
     * a versão 2 do certificado (`versao`); o de outra conta, `aparelho_alheio` 409.
     */
    public static function apresentar(): void
    {
        Sessao::exigirCsrf();
        self::exigirSodium();
        $conta = Sessao::contaId() ?? Resposta::erro('login', 401);
        $p = self::pessoaDa($conta) ?? Resposta::erro('antiga', 409);
        $j = Entrada::json();
        $cert = Cripto::certificado($j['certificado'] ?? null) ?? Resposta::erro('chaves');
        if ($cert['pessoa']['endereco'] !== $p['endereco']) {
            Resposta::erro('outra_pessoa', 403);
        }
        if (!Cripto::conferir($cert['aparelho']['assinar'], 'sessao-aparelho', Sessao::desafio(), $j['prova'] ?? null)) {
            Resposta::erro('prova', 403);
        }
        $guarda = $j['guarda'] ?? null;
        if ($guarda !== null && Cripto::b64u($guarda, 32) === null) {
            Resposta::erro('chaves');
        }
        $e = $cert['aparelho']['endereco'];
        if (self::saiuDaConta($conta, $e)) {
            Resposta::erro('revogado', 409);
        }
        if (!self::aparelhoRegistrado($conta, $e)) {
            self::exigirLugar($conta, $e);
        }
        self::gravarAparelho($conta, $cert, (string) Cripto::canonico($j['certificado']), is_string($guarda) ? $guarda : null);
        Sessao::lembrarAparelho();
        Resposta::ok(['chaves' => self::estado($conta)]);
    }

    /**
     * POST chaves/aparelhos/esperar {ficha, certificado}: outro aparelho da conta aprovou um pedido que veio numa mídia (M1,
     * identidade §16). O aprovado aparece na lista como "esperando voltar" e já pode ser revogado; os envelopes dele só são
     * aceitos depois do `trazer`.
     */
    public static function esperar(): void
    {
        Sessao::exigirCsrf();
        self::exigirSodium();
        $conta = Sessao::contaId() ?? Resposta::erro('login', 401);
        $p = self::pessoaDa($conta) ?? Resposta::erro('antiga', 409);
        $j = Entrada::json();
        $ficha = Cripto::ficha($j['ficha'] ?? null) ?? Resposta::erro('chaves');
        $cert = Cripto::porCompletar($j['certificado'] ?? null) ?? Resposta::erro('chaves');
        $e = $cert['aparelho']['endereco'];
        if ($ficha['aparelho']['endereco'] !== $e || $ficha['nome'] !== $cert['nome'] || $ficha['criado'] !== $cert['criado']) {
            Resposta::erro('chaves');
        }
        if ($cert['pessoa']['endereco'] !== $p['endereco']) {
            Resposta::erro('outra_pessoa', 403);
        }
        if (self::saiuDaConta($conta, $e)) {
            Resposta::erro('revogado', 409);
        }
        if (!self::aparelhoRegistrado($conta, $e)) {
            self::exigirLugar($conta, $e);
            Banco::executar(
                'INSERT INTO id_entradas (conta_id, endereco, certificado, nome, criado) VALUES (:c, :e, :j, :n, :t)
                 ON DUPLICATE KEY UPDATE certificado = VALUES(certificado), nome = VALUES(nome), criado = VALUES(criado)',
                ['c' => $conta, 'e' => $e, 'j' => Cripto::canonico($j['certificado']), 'n' => $cert['nome'], 't' => $cert['criado']]
            );
        }
        Resposta::ok();
    }

    /**
     * POST chaves/aparelhos/trazer {certificado}: o certificado inteiro de um aparelho da pessoa que nunca fala com o servidor,
     * trazido por outro da conta (M1). Vale pelas duas assinaturas, a da pessoa e a do aparelho. A sessão continua sendo de
     * quem trouxe. Repetir só marca que o aparelho foi visto.
     */
    public static function trazer(): void
    {
        Sessao::exigirCsrf();
        self::exigirSodium();
        $conta = Sessao::contaId() ?? Resposta::erro('login', 401);
        $p = self::pessoaDa($conta) ?? Resposta::erro('antiga', 409);
        $j = Entrada::json();
        $cert = Cripto::certificado($j['certificado'] ?? null) ?? Resposta::erro('chaves');
        if (!$cert['posse']) {
            Resposta::erro('versao');
        }
        if ($cert['pessoa']['endereco'] !== $p['endereco']) {
            Resposta::erro('outra_pessoa', 403);
        }
        $e = $cert['aparelho']['endereco'];
        if (self::saiuDaConta($conta, $e)) {
            Resposta::erro('revogado', 409);
        }
        if (!self::aparelhoRegistrado($conta, $e)) {
            self::exigirLugar($conta, $e);
        }
        self::gravarAparelho($conta, $cert, (string) Cripto::canonico($j['certificado']), null, false);
        Resposta::ok();
    }

    /**
     * POST chaves/aparelhos/revogar {revogacao, caixa, entregas: [{para, caixa}]}: a pessoa revoga um aparelho. Nasce
     * a geração seguinte da chave de caixa (a declaração `caixa`, assinada), entregue aos aparelhos que ficam. O
     * revogado perde a guarda (a cópia dele não abre mais), as caixas que esperavam por ele e as sessões.
     */
    public static function revogar(): void
    {
        Sessao::exigirCsrf();
        self::exigirSodium();
        $conta = Sessao::contaId() ?? Resposta::erro('login', 401);
        $p = self::pessoaDa($conta) ?? Resposta::erro('antiga', 409);
        $j = Entrada::json();
        $rev = Cripto::revogacao($j['revogacao'] ?? null) ?? Resposta::erro('chaves');
        [$pessoa, $alvo] = $rev;
        if ($pessoa !== $p['endereco']) {
            Resposta::erro('outra_pessoa', 403);
        }
        $ap = Banco::linha('SELECT revogado_em FROM id_aparelhos WHERE conta_id = :c AND endereco = :e', ['c' => $conta, 'e' => $alvo])
            ?? Banco::linha('SELECT revogado_em FROM id_entradas WHERE conta_id = :c AND endereco = :e', ['c' => $conta, 'e' => $alvo]);
        if ($ap === null) {
            Resposta::erro('nao_existe', 404);
        }
        if ($ap['revogado_em'] !== null) {
            Resposta::erro('revogado', 409);
        }
        $dec = Cripto::declaracao($j['caixa'] ?? null) ?? Resposta::erro('chaves');
        $nova = $p['geracao'] + 1;
        if ($dec[0]['endereco'] !== $p['endereco'] || $dec[1] !== $nova) {
            Resposta::erro('geracao', 409);
        }
        $ficam = array_column(Banco::linhas('SELECT endereco FROM id_aparelhos WHERE conta_id = :c AND revogado_em IS NULL AND tirado_em IS NULL AND endereco <> :e', ['c' => $conta, 'e' => $alvo]), 'endereco');
        $entregas = $j['entregas'] ?? [];
        if (!is_array($entregas) || !array_is_list($entregas) || count($entregas) > self::APARELHOS_MAXIMO) {
            Resposta::erro('chaves');
        }
        foreach ($entregas as $x) {
            if (!Cripto::soEstes($x, ['para', 'caixa']) || !in_array($x['para'], $ficam, true) || !self::caixaValida($x['caixa'])) {
                Resposta::erro('chaves');
            }
        }
        $pdo = Banco::pdo();
        $pdo->beginTransaction();
        try {
            Banco::executar(
                'UPDATE id_aparelhos SET revogado_em = NOW(), revogacao = :r, guarda = NULL WHERE conta_id = :c AND endereco = :e',
                ['r' => Cripto::canonico($j['revogacao']), 'c' => $conta, 'e' => $alvo]
            );
            Banco::executar('UPDATE id_entradas SET revogado_em = NOW(), revogacao = :r WHERE conta_id = :c AND endereco = :e', ['r' => Cripto::canonico($j['revogacao']), 'c' => $conta, 'e' => $alvo]);
            Banco::executar('UPDATE id_pessoas SET caixa = :x, geracao = :g WHERE conta_id = :c', ['x' => Cripto::canonico($j['caixa']), 'g' => $nova, 'c' => $conta]);
            self::guardarDeclaracao($conta, $nova, (string) Cripto::canonico($j['caixa']));
            Banco::executar('DELETE FROM id_caixa_chaves WHERE conta_id = :c AND para = :e', ['c' => $conta, 'e' => $alvo]);
            foreach ($entregas as $x) {
                Banco::executar(
                    'INSERT INTO id_caixa_chaves (conta_id, para, contexto, caixa, de_conta) VALUES (:c, :p, :x, :b, :c2)',
                    ['c' => $conta, 'p' => $x['para'], 'x' => 'caixa-da-pessoa:' . $nova, 'b' => $x['caixa'], 'c2' => $conta]
                );
            }
            Sessao::esquecerAparelho($conta, $alvo);
            $pdo->commit();
        } catch (\Throwable $e) {
            $pdo->rollBack();
            throw $e;
        }
        // AP-2: as lápides que esperavam só por este aparelho podem sair
        Ciclo::reverDaConta($conta);
        Resposta::ok(['chaves' => self::estado($conta)]);
    }

    /** O aparelho desta sessão foi revogado ou saiu da conta? (sem a tabela, não) */
    public static function aparelhoForaDaConta(int $conta, string $aparelho): bool
    {
        try {
            $r = Banco::linha('SELECT revogado_em, tirado_em FROM id_aparelhos WHERE conta_id = :c AND endereco = :e', ['c' => $conta, 'e' => $aparelho]);
        } catch (\PDOException) {
            return false;
        }
        return $r === null || $r['revogado_em'] !== null || ($r['tirado_em'] ?? null) !== null;
    }

    /** Sair: o aparelho desta sessão sai da conta (o app apaga as chaves dele daqui). */
    public static function sairDoAparelho(int $conta, string $aparelho): void
    {
        try {
            Banco::executar('DELETE FROM id_aparelhos WHERE conta_id = :c AND endereco = :e AND revogado_em IS NULL', ['c' => $conta, 'e' => $aparelho]);
            Banco::executar('DELETE FROM id_caixa_chaves WHERE conta_id = :c AND para = :e', ['c' => $conta, 'e' => $aparelho]);
        } catch (\PDOException) {
            // sem as tabelas: nada a fazer
        }
    }

    // ---------- a caixa de entrada de chaves ----------

    private static function caixaValida(mixed $b): bool
    {
        // a caixa (§5) tem pelo menos o enc (32) e a etiqueta (16)
        return is_string($b) && strlen($b) <= self::CAIXA_MAXIMO && ($bytes = Cripto::b64u($b)) !== null && strlen($bytes) >= 48;
    }

    /** Os endereços que esta sessão pode ler: o aparelho dela e os aparelhos novos dos pedidos que ela abriu. */
    private static function meusEnderecos(int $conta): array
    {
        $e = [];
        if (Sessao::aparelho() !== null) {
            $e[] = Sessao::aparelho();
        }
        $ids = array_values(array_filter((array) ($_SESSION['pedidos'] ?? []), 'is_int'));
        if ($ids !== []) {
            $marcas = implode(',', array_fill(0, count($ids), '?'));
            $st = Banco::pdo()->prepare("SELECT aparelho FROM id_pedidos WHERE conta_id = ? AND id IN ($marcas)");
            $st->execute([$conta, ...$ids]);
            $e = array_merge($e, $st->fetchAll(\PDO::FETCH_COLUMN));
        }
        return array_values(array_unique($e));
    }

    /** GET chaves/caixa?para=<endereço>: as caixas que esperam por este aparelho. */
    public static function caixas(): void
    {
        $conta = Sessao::contaId() ?? Resposta::erro('login', 401);
        $para = (string) ($_GET['para'] ?? '');
        if (!in_array($para, self::meusEnderecos($conta), true)) {
            Resposta::erro('proibido', 403);
        }
        $lista = array_map(
            static fn (array $l) => ['id' => (int) $l['id'], 'contexto' => (string) $l['contexto'], 'caixa' => (string) $l['caixa'], 'criada_em' => $l['criada_em']],
            Banco::linhas('SELECT id, contexto, caixa, criada_em FROM id_caixa_chaves WHERE conta_id = :c AND para = :p ORDER BY id', ['c' => $conta, 'p' => $para])
        );
        // M9: a declaração de cada geração que chega (o aparelho confere a pública antes de guardar)
        $declaracoes = [];
        foreach ($lista as $x) {
            if (preg_match('/^caixa-da-pessoa:([1-9][0-9]{0,6})$/D', $x['contexto'], $m) === 1 && !isset($declaracoes[$m[1]])) {
                try {
                    $d = Banco::valor('SELECT declaracao FROM id_declaracoes WHERE conta_id = :c AND geracao = :g', ['c' => $conta, 'g' => (int) $m[1]]);
                } catch (\PDOException) {
                    $d = null;
                }
                $d ??= Banco::valor('SELECT caixa FROM id_pessoas WHERE conta_id = :c AND geracao = :g', ['c' => $conta, 'g' => (int) $m[1]]);
                if (is_string($d)) {
                    $declaracoes[$m[1]] = json_decode($d, true);
                }
            }
        }
        Resposta::ok(['caixas' => $lista, 'declaracoes' => (object) $declaracoes]);
    }

    /**
     * POST chaves/caixa {para, contexto, caixa}: um aparelho da conta deixa uma caixa para outro aparelho dela, ou
     * para o aparelho novo de um pedido aberto (que fica atendido). Na X4, os membros de um espaço também.
     */
    public static function deixarCaixa(): void
    {
        Sessao::exigirCsrf();
        $conta = Sessao::contaId() ?? Resposta::erro('login', 401);
        $de = Sessao::aparelho() ?? Resposta::erro('sem_aparelho', 409);
        $j = Entrada::json();
        $para = $j['para'] ?? null;
        if (!Cripto::enderecoValido($para) || !Cripto::contextoDeCaixa($j['contexto'] ?? null) || !self::caixaValida($j['caixa'] ?? null)) {
            Resposta::erro('chaves');
        }
        // M9: uma geração da chave de caixa só chega pela rota de revogar (com a declaração assinada)
        if (str_starts_with((string) $j['contexto'], 'caixa-da-pessoa')) {
            Resposta::erro('contexto', 403);
        }
        $pedido = self::pedidoAberto($conta, (string) $para);
        $aparelho = Banco::valor('SELECT 1 FROM id_aparelhos WHERE conta_id = :c AND endereco = :e AND revogado_em IS NULL AND tirado_em IS NULL', ['c' => $conta, 'e' => $para]);
        if ($pedido === null && $aparelho === null) {
            Resposta::erro('nao_existe', 404);
        }
        if ($para === $de) {
            Resposta::erro('chaves');
        }
        if ((int) Banco::valor('SELECT COUNT(*) FROM id_caixa_chaves WHERE conta_id = :c AND para = :p', ['c' => $conta, 'p' => $para]) >= self::CAIXAS_POR_APARELHO) {
            Resposta::erro('cheia', 409);
        }
        Banco::executar(
            'INSERT INTO id_caixa_chaves (conta_id, para, contexto, caixa, de_conta) VALUES (:c, :p, :x, :b, :c2)',
            ['c' => $conta, 'p' => $para, 'x' => $j['contexto'], 'b' => $j['caixa'], 'c2' => $conta]
        );
        if ($pedido !== null) {
            Banco::executar('UPDATE id_pedidos SET atendido_em = NOW(), atendido_por = :a WHERE id = :id', ['a' => $de, 'id' => $pedido]);
        }
        Resposta::ok(['id' => (int) Banco::pdo()->lastInsertId()]);
    }

    /** POST chaves/caixa/apagar {ids}: o aparelho já leu estas caixas. */
    public static function apagarCaixas(): void
    {
        Sessao::exigirCsrf();
        $conta = Sessao::contaId() ?? Resposta::erro('login', 401);
        $ids = Entrada::json()['ids'] ?? [];
        $meus = self::meusEnderecos($conta);
        if (!is_array($ids) || count($ids) > 500 || $meus === []) {
            Resposta::erro('dados');
        }
        $ids = array_values(array_filter($ids, 'is_int'));
        if ($ids !== []) {
            $a = implode(',', array_fill(0, count($ids), '?'));
            $b = implode(',', array_fill(0, count($meus), '?'));
            Banco::pdo()->prepare("DELETE FROM id_caixa_chaves WHERE conta_id = ? AND id IN ($a) AND para IN ($b)")->execute([$conta, ...$ids, ...$meus]);
        }
        Resposta::ok();
    }

    // ---------- "confirme no outro aparelho" (a guarda dividida) ----------

    /** O id do pedido aberto da conta para este aparelho novo, ou `null`. */
    private static function pedidoAberto(int $conta, string $aparelho): ?int
    {
        $id = Banco::valor(
            'SELECT id FROM id_pedidos WHERE conta_id = :c AND aparelho = :a AND atendido_em IS NULL
               AND criado_em > (NOW() - INTERVAL ' . self::PEDIDO_MINUTOS . ' MINUTE) ORDER BY id DESC LIMIT 1',
            ['c' => $conta, 'a' => $aparelho]
        );
        return $id === null ? null : (int) $id;
    }

    /**
     * POST chaves/pedidos {publicas, nome}: o aparelho novo de uma conta com o cofre trancado pede a um aparelho seu
     * já usado que lhe entregue a semente. Só a sessão que pediu lê a resposta.
     */
    public static function pedir(): void
    {
        Sessao::exigirCsrf();
        $conta = Sessao::contaId() ?? Resposta::erro('login', 401);
        $p = self::pessoaDa($conta) ?? Resposta::erro('antiga', 409);
        if (!$p['trancado']) {
            Resposta::erro('nao_trancado', 409);
        }
        self::exigirFimDaEspera($conta);
        $j = Entrada::json();
        $pub = Cripto::publicas($j['publicas'] ?? null) ?? Resposta::erro('chaves');
        if (!Cripto::nomeValido($j['nome'] ?? null)) {
            Resposta::erro('nome');
        }
        $abertos = (int) Banco::valor(
            'SELECT COUNT(*) FROM id_pedidos WHERE conta_id = :c AND atendido_em IS NULL AND criado_em > (NOW() - INTERVAL ' . self::PEDIDO_MINUTOS . ' MINUTE)',
            ['c' => $conta]
        );
        if ($abertos >= 3) {
            Resposta::erro('muitos', 429);
        }
        Banco::executar(
            'INSERT INTO id_pedidos (conta_id, aparelho, publicas, nome) VALUES (:c, :a, :p, :n)',
            ['c' => $conta, 'a' => $pub['endereco'], 'p' => Cripto::canonico($pub['json']), 'n' => $j['nome']]
        );
        $id = (int) Banco::pdo()->lastInsertId();
        $_SESSION['pedidos'] = array_slice([...array_values(array_filter((array) ($_SESSION['pedidos'] ?? []), 'is_int')), $id], -5);
        Resposta::ok(['pedido' => ['id' => $id, 'aparelho' => $pub['endereco']]]);
    }

    /** GET chaves/pedidos: os pedidos abertos da conta que não são desta sessão (para o outro aparelho aprovar). */
    public static function pedidos(): void
    {
        $conta = Sessao::contaId() ?? Resposta::erro('login', 401);
        $meus = array_values(array_filter((array) ($_SESSION['pedidos'] ?? []), 'is_int'));
        $lista = [];
        foreach (
            Banco::linhas(
                'SELECT id, aparelho, publicas, nome, criado_em FROM id_pedidos WHERE conta_id = :c AND atendido_em IS NULL
                   AND criado_em > (NOW() - INTERVAL ' . self::PEDIDO_MINUTOS . ' MINUTE) ORDER BY id',
                ['c' => $conta]
            ) as $l
        ) {
            if (!in_array((int) $l['id'], $meus, true)) {
                $lista[] = ['id' => (int) $l['id'], 'aparelho' => (string) $l['aparelho'], 'publicas' => json_decode((string) $l['publicas'], true), 'nome' => (string) $l['nome'], 'criado_em' => $l['criado_em']];
            }
        }
        Resposta::ok(['pedidos' => $lista]);
    }

    /** POST chaves/pedidos/<id>/recusar: o outro aparelho diz "não fui eu". */
    public static function recusarPedido(int $id): void
    {
        Sessao::exigirCsrf();
        $conta = Sessao::contaId() ?? Resposta::erro('login', 401);
        Banco::executar('UPDATE id_pedidos SET atendido_em = NOW(), recusado = 1 WHERE id = :id AND conta_id = :c AND atendido_em IS NULL', ['id' => $id, 'c' => $conta]);
        Resposta::ok();
    }

    /**
     * POST chaves/guarda {pedido?}: entrega a guarda do aparelho desta sessão, para ele abrir a cópia da semente que
     * guarda. Só com o cofre TRANCADO (a senha foi redefinida pelo e-mail) e: sem `pedido`, para o próprio aparelho
     * refazer o cofre; com `pedido`, para atender o pedido aberto de OUTRA sessão. Avisa por e-mail.
     */
    public static function guarda(): void
    {
        Sessao::exigirCsrf();
        $conta = Sessao::contaId() ?? Resposta::erro('login', 401);
        $p = self::pessoaDa($conta) ?? Resposta::erro('antiga', 409);
        if (!$p['trancado']) {
            Resposta::erro('nao_trancado', 409);
        }
        self::exigirFimDaEspera($conta);
        $aparelho = Sessao::aparelho() ?? Resposta::erro('sem_aparelho', 409);
        $pedido = Entrada::json()['pedido'] ?? null;
        $novo = null;
        if ($pedido !== null) {
            $meus = array_values(array_filter((array) ($_SESSION['pedidos'] ?? []), 'is_int'));
            $l = is_int($pedido) && !in_array($pedido, $meus, true) ? Banco::linha(
                'SELECT nome FROM id_pedidos WHERE id = :id AND conta_id = :c AND atendido_em IS NULL AND criado_em > (NOW() - INTERVAL ' . self::PEDIDO_MINUTOS . ' MINUTE)',
                ['id' => $pedido, 'c' => $conta]
            ) : null;
            if ($l === null) {
                Resposta::erro('pedido', 404);
            }
            $novo = (string) $l['nome'];
        }
        $g = Banco::linha('SELECT guarda, nome FROM id_aparelhos WHERE conta_id = :c AND endereco = :e AND revogado_em IS NULL AND tirado_em IS NULL', ['c' => $conta, 'e' => $aparelho]);
        if ($g === null || $g['guarda'] === null) {
            Resposta::erro('sem_guarda', 409);
        }
        $c = Banco::linha('SELECT nome, email, idioma FROM contas WHERE id = :id', ['id' => $conta]);
        $nomeAparelho = (string) $g['nome'];
        Resposta::okEDepois(['guarda' => (string) $g['guarda']], static function () use ($c, $nomeAparelho, $novo): void {
            if ($c === null || !Email::ligado()) {
                return;
            }
            $quando = date('d/m/Y H:i');
            Mensagem::mandar(
                (string) $c['email'],
                'ekfrase',
                (string) ($c['idioma'] ?? 'pt-BR'),
                'cofre_aberto',
                ['nome' => (string) $c['nome'], 'aparelho' => $nomeAparelho, 'novo' => $novo ?? $nomeAparelho, 'quando' => $quando],
                ['cofre_aberto.ola', $novo === null ? 'cofre_aberto.texto_mesmo' : 'cofre_aberto.texto_outro', 'cofre_aberto.nao_fui'],
                Email::site() . '/conta'
            );
        });
    }

    // ---------- o pedido assinado por um aparelho da pessoa (X2c-4: M1c e M1d) ----------

    /**
     * POST chaves/desafio: o desafio (64 hex) para UM pedido assinado, guardado nesta sessão por `DESAFIO_MINUTOS`.
     * Não precisa de login: depois de redefinir a senha pelo e-mail, os aparelhos da pessoa ficaram sem sessão.
     */
    public static function desafio(): void
    {
        Sessao::exigirCsrf();
        $d = bin2hex(random_bytes(32));
        $_SESSION['pedido_desafio'] = [$d, time() + self::DESAFIO_MINUTOS * 60];
        Resposta::ok(['desafio' => $d]);
    }

    /**
     * POST chaves/assinado {pedido}: o aparelho, sem a senha e sem sessão, assina (contexto `pedido-aparelho`, §13) o
     * pedido sobre o desafio desta sessão. A ponte confere com o certificado do aparelho (da mesma pessoa, sem
     * revogação e sem "tirado"). Qualquer falha na conferência = `assinatura` 403, sem dizer o quê. O pedido feito para
     * outro servidor é `outro_servidor` 409. A versão 1, que não diz o servidor, só vale na conta que nasceu aqui: a pessoa
     * que veio de outro tem o mesmo aparelho lá, e um pedido sem nome serviria nos dois (`versao`).
     * - `ver`: o aviso da senha redefinida (`redefinida_em`, `espera_ate`, `pode_cancelar`) e os aparelhos da conta;
     * - `tirar` (só com o cofre trancado): o `alvo` perde a guarda, as caixas, as sessões e o "lembrar" e fica
     *   "tirado"; a revogação de verdade (a geração nova) o app faz quando o cofre abrir;
     * - `cancelar` (só com o cofre trancado pela redefinição): a senha e os parâmetros de antes voltam, o cofre
     *   destranca, as sessões e os "lembrar" da conta caem, os links abertos de senha nova deixam de valer, e o
     *   e-mail `redefinicao_cancelada` sai.
     */
    public static function assinado(): void
    {
        Sessao::exigirCsrf();
        self::exigirSodium();
        [$esperado, $vence] = is_array($_SESSION['pedido_desafio'] ?? null) ? $_SESSION['pedido_desafio'] + ['', 0] : ['', 0];
        unset($_SESSION['pedido_desafio']); // vale uma vez, dê certo ou não
        $j = Entrada::json()['pedido'] ?? null;
        $semNome = is_array($j) && ($j['v'] ?? null) === 1;
        if (is_array($j) && !$semNome) {
            self::exigirEsteServidor($j);
        }
        $lido = is_string($esperado) && is_int($vence) && $vence >= time() ? Cripto::pedido($j, $esperado) : null;
        if ($lido === null) {
            Resposta::erro('assinatura', 403);
        }
        [$pessoa, $aparelho, $acao, $alvo, $corpo] = $lido;
        $l = Banco::linha(
            'SELECT a.conta_id, a.certificado, p.trazida FROM id_aparelhos a JOIN id_pessoas p ON p.conta_id = a.conta_id AND p.endereco = a.pessoa
              WHERE a.endereco = :e AND a.pessoa = :p AND a.revogado_em IS NULL AND a.tirado_em IS NULL',
            ['e' => $aparelho, 'p' => $pessoa]
        );
        $cert = $l === null ? null : Cripto::certificado(json_decode((string) $l['certificado'], true));
        if ($cert === null || $cert['aparelho']['endereco'] !== $aparelho || !Cripto::conferir($cert['aparelho']['assinar'], 'pedido-aparelho', $corpo, $j['assinatura'])) {
            Resposta::erro('assinatura', 403);
        }
        if ($semNome && (int) $l['trazida'] === 1) {
            Resposta::erro('versao');
        }
        $conta = (int) $l['conta_id'];
        Banco::executar('UPDATE id_aparelhos SET visto_em = NOW() WHERE conta_id = :c AND endereco = :e', ['c' => $conta, 'e' => $aparelho]);
        $trancado = (int) Banco::valor('SELECT trancado FROM id_cofres WHERE conta_id = :c', ['c' => $conta]) === 1;
        if ($acao === 'ver') {
            self::verPeloAparelho($conta, $aparelho, $trancado);
        }
        if (!$trancado) {
            Resposta::erro('nao_trancado', 409);
        }
        if ($acao === 'tirar') {
            self::tirarPeloAparelho($conta, (string) $alvo);
        }
        self::cancelarRedefinicao($conta, $aparelho);
    }

    /** `ver`: o aviso e os aparelhos (sem os revogados). */
    private static function verPeloAparelho(int $conta, string $aparelho, bool $trancado): never
    {
        $lista = [];
        foreach (Banco::linhas('SELECT endereco, nome, criado, visto_em, tirado_em FROM id_aparelhos WHERE conta_id = :c AND revogado_em IS NULL ORDER BY tirado_em IS NOT NULL, visto_em DESC, id', ['c' => $conta]) as $a) {
            $lista[] = [
                'endereco' => (string) $a['endereco'],
                'nome' => (string) $a['nome'],
                'criado' => (int) $a['criado'],
                'visto_em' => $a['visto_em'],
                'tirado' => $a['tirado_em'] !== null,
                'este' => (string) $a['endereco'] === $aparelho,
            ];
        }
        $antes = $trancado && Banco::valor('SELECT 1 FROM id_cofres WHERE conta_id = :c AND senha_antes IS NOT NULL', ['c' => $conta]) !== null;
        Resposta::ok(['trancado' => $trancado, ...self::espera($conta), 'pode_cancelar' => $antes, 'aparelhos' => $lista]);
    }

    /** `tirar`: o alvo sai sem a senha (a revogação de verdade vem quando o cofre abrir). */
    private static function tirarPeloAparelho(int $conta, string $alvo): never
    {
        $a = Banco::linha('SELECT revogado_em, tirado_em FROM id_aparelhos WHERE conta_id = :c AND endereco = :e', ['c' => $conta, 'e' => $alvo]);
        if ($a === null || $a['revogado_em'] !== null) {
            Resposta::erro('nao_existe', 404);
        }
        if ($a['tirado_em'] !== null) {
            Resposta::erro('tirado', 409);
        }
        $pdo = Banco::pdo();
        $pdo->beginTransaction();
        try {
            Banco::executar('UPDATE id_aparelhos SET tirado_em = NOW(), guarda = NULL WHERE conta_id = :c AND endereco = :e', ['c' => $conta, 'e' => $alvo]);
            Banco::executar('DELETE FROM id_caixa_chaves WHERE conta_id = :c AND para = :e', ['c' => $conta, 'e' => $alvo]);
            Sessao::esquecerAparelho($conta, $alvo);
            $pdo->commit();
        } catch (\Throwable $e) {
            $pdo->rollBack();
            throw $e;
        }
        // AP-2: as lápides que esperavam só por este aparelho podem sair
        Ciclo::reverDaConta($conta);
        Resposta::ok(['tirado' => $alvo]);
    }

    /** `cancelar`: a senha de antes volta; quem redefiniu perde a sessão. */
    private static function cancelarRedefinicao(int $conta, string $aparelho): never
    {
        $f = Banco::linha('SELECT senha_antes, kdf_antes FROM id_cofres WHERE conta_id = :c AND trancado = 1', ['c' => $conta]);
        if ($f === null || $f['senha_antes'] === null || $f['kdf_antes'] === null) {
            Resposta::erro('nao_trancado', 409);
        }
        $pdo = Banco::pdo();
        $pdo->beginTransaction();
        try {
            Banco::executar('UPDATE contas SET senha_hash = :h WHERE id = :c', ['h' => $f['senha_antes'], 'c' => $conta]);
            Banco::executar(
                'UPDATE id_cofres SET kdf = :k, trancado = 0, redefinida_em = NULL, senha_antes = NULL, kdf_antes = NULL WHERE conta_id = :c',
                ['k' => $f['kdf_antes'], 'c' => $conta]
            );
            Banco::executar('UPDATE redefinicoes SET usada_em = NOW() WHERE conta_id = :c AND usada_em IS NULL', ['c' => $conta]);
            Banco::executar('DELETE FROM id_pedidos WHERE conta_id = :c', ['c' => $conta]);
            $pdo->commit();
        } catch (\Throwable $e) {
            $pdo->rollBack();
            throw $e;
        }
        // A1: quem redefiniu (e qualquer outra sessão da conta) sai; os "lembrar" também
        Sessao::subirVersao($conta);
        Sessao::esquecerTodos($conta);
        $c = Banco::linha('SELECT nome, email, idioma FROM contas WHERE id = :id', ['id' => $conta]);
        $nomeAparelho = (string) Banco::valor('SELECT nome FROM id_aparelhos WHERE conta_id = :c AND endereco = :e', ['c' => $conta, 'e' => $aparelho]);
        Resposta::okEDepois(['cancelada' => true], static function () use ($c, $nomeAparelho): void {
            if ($c === null || !Email::ligado()) {
                return;
            }
            Mensagem::mandar(
                (string) $c['email'],
                'ekfrase',
                (string) ($c['idioma'] ?? 'pt-BR'),
                'redefinicao_cancelada',
                ['nome' => (string) $c['nome'], 'aparelho' => $nomeAparelho, 'quando' => date('d/m/Y H:i')],
                ['redefinicao_cancelada.ola', 'redefinicao_cancelada.texto', 'redefinicao_cancelada.nao_fui'],
                Email::site() . '/conta'
            );
        });
    }
}
