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
 * B7 (ponte 0.24.0; README de membros §6.7): o campo `arvore`, o `admin` (cuida da lista como o dono, menos do dono e dos
 * outros administradores), as épocas sorteadas com a entrega ao dono e a quem assina, o `caps`, a entrega de `papel` e
 * `aceita` só numa época que já existe e o `editor` fora dos convites da lista com o campo. As regras e a ordem dos erros
 * são as do `aplicar` do packages/sincronia; o `tests/membros-conformidade.test.ts` passa os casos congelados pelos dois.
 *
 * X13-6 (ponte 0.26.0; README §8 e §9): a ação `marco` (as regras em `Marco.php`), e a lista que chega inteira por quem é
 * membro, com a escolha entre dois ramos.
 *
 * X13-7 (ponte 0.28.0; README §10): a ação `guarda`, o nó que o dono autoriza a guardar e repassar sem chave. Aqui ela só entra
 * na lista: quem dá os envelopes a um guarda é a X22.
 *
 * Rotas: `GET docs/membros?espaco=`, `POST docs/membros {espaco, entrada}` ou `{espaco, registro}` e
 * `POST docs/convite {espaco, n, segredo}`.
 */
final class Membros
{
    public const CONTEXTO = 'membros-espaco';
    public const ENTRADAS_MAXIMO = 1000;
    public const ENTREGAS_MAXIMO = 200;
    public const ESCOPOS_MAXIMO = 100;
    public const ENTRADA_BYTES = 64 * 1024;
    /** Quantas listas inteiras uma conta traz por hora. */
    private const LISTAS_POR_HORA = 30;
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
        'marco' => [],
        'guarda' => [],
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
        'marco' => [],
        'guarda' => [],
    ];
    /** B7: a entrada `v: 2` com a árvore, os 20 campos da X9-1 e o `arvore`. */
    private const CAMPOS_V2_ARVORE = [...self::CAMPOS_V2, 'arvore'];
    /** X13-6: a entrada `marco`, os da `v: 1`, ou os da `v: 2` com a árvore, e a tabela. */
    private const CAMPOS_V1_MARCO = [...self::CAMPOS_V1, 'marco'];
    private const CAMPOS_V2_MARCO = [...self::CAMPOS_V2_ARVORE, 'marco'];
    /** X13-7: a entrada `guarda`, do mesmo jeito. */
    private const CAMPOS_V1_GUARDA = [...self::CAMPOS_V1, 'guarda'];
    private const CAMPOS_V2_GUARDA = [...self::CAMPOS_V2_ARVORE, 'guarda'];
    /** Quantos nós guardam um espaço ao mesmo tempo. */
    private const GUARDAS_MAXIMO = 20;
    /** As ações que abrem época (nelas o `arvore` é 2; nas outras, `null`). */
    private const ABREM_EPOCA = ['dono', 'sai', 'epoca', 'escopo'];
    private const CONVIDA_V1 = ['editor', 'leitor'];
    private const CONVIDA_V2 = ['editor', 'escritor', 'comentador', 'leitor'];
    /** B7: na lista com o campo `arvore`, o `admin` entra e o `editor` sai dos convites. */
    private const CONVIDA_V2_ARVORE = ['admin', 'escritor', 'comentador', 'leitor'];
    /** DEC-P097: quem tem um destes papéis não recebe o nome dos outros que têm um destes papéis. */
    private const SEM_NOMES_ENTRE_SI = ['comentador', 'leitor'];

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

    /** RA-1/B4: `abertos`, `capa`, `plan` e `cap:<tag>`; com o campo `arvore` (B7), também `caps`. */
    private static function escopoDeChaveValido(mixed $x, bool $comArvore): bool
    {
        $regra = $comArvore ? '/^(?:abertos|capa|plan|caps|cap:[0-9a-f]{16})$/D' : '/^(?:abertos|capa|plan|cap:[0-9a-f]{16})$/D';
        return is_string($x) && preg_match($regra, $x) === 1;
    }

    private static function escoposValidos(mixed $x, bool $comArvore): bool
    {
        if (!is_array($x) || $x === [] || !array_is_list($x) || count($x) > self::ESCOPOS_MAXIMO) {
            return false;
        }
        // RA-1/B4: só `*`, `capa`, `plan` e `cap:<tag>`, a tag com 16 hex (RA-1/B3); com o campo `arvore` (B7), também `caps`
        $regra = $comArvore ? '/^(?:\*|capa|plan|caps|cap:[0-9a-f]{16})$/D' : '/^(?:\*|capa|plan|cap:[0-9a-f]{16})$/D';
        $vistos = [];
        foreach ($x as $s) {
            if (!is_string($s) || preg_match($regra, $s) !== 1 || isset($vistos[$s])) {
                return false;
            }
            $vistos[$s] = true;
        }
        return true;
    }

    private static function entrega(mixed $x, int $v, bool $comArvore): bool
    {
        $campos = $v === 2 ? ['para', 'escopo', 'epoca', 'geracao', 'caixa'] : ['para', 'epoca', 'geracao', 'caixa'];
        $minEpoca = $v === 2 ? self::EPOCAS_POR_GERACAO : 0;
        return Cripto::soEstes($x, $campos)
            && Cripto::enderecoValido($x['para'])
            && ($v !== 2 || self::escopoDeChaveValido($x['escopo'], $comArvore))
            && self::inteiro($x['epoca'], $minEpoca, 0xffffffff)
            && self::geracaoDaEpoca($x['epoca']) !== null
            && self::inteiro($x['geracao'], 1, 1000000)
            && is_string($x['caixa']) && strlen($x['caixa']) <= 256 && Cripto::b64u($x['caixa']) !== null;
    }

    /**
     * O membro `$m` (`{papel, escopos}`) pode receber a chave do escopo `$escopoDaChave`, com os capítulos `$fechados`?
     * O administrador (B7) recebe todas, também as dos capítulos fechados; `abertos` é de quem tem `*`; `caps`, de quem
     * tem `*` ou `caps`.
     */
    private static function podeReceberChave(string $escopoDaChave, array $m, array $fechados): bool
    {
        if ($m['escopos'] === null) {
            return false;
        }
        if ($m['papel'] === 'admin') {
            return true;
        }
        if ($escopoDaChave === 'abertos') {
            return in_array('*', $m['escopos'], true);
        }
        return Docs::temAcessoAoEscopo($escopoDaChave, $m['escopos'], $fechados);
    }

    /** `{no, vale}`: o endereço de um nó, e se ele passa a guardar o espaço ou deixa de guardar. */
    private static function guardaValida(mixed $x): bool
    {
        return is_array($x) && Cripto::soEstes($x, ['no', 'vale']) && is_string($x['no']) && Cripto::enderecoValido($x['no']) && is_bool($x['vale']);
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
        // B7: a entrada `v: 2` tem os 20 campos da X9-1 ou esses e o `arvore`
        $comArvore = $v === 2 && array_key_exists('arvore', $x);
        $comMarco = ($x['acao'] ?? null) === 'marco';
        $comGuarda = ($x['acao'] ?? null) === 'guarda';
        if (($comMarco || $comGuarda) && $v === 2 && !$comArvore) {
            return 'formato';
        }
        $campos = $v === 1
            ? ($comMarco ? self::CAMPOS_V1_MARCO : ($comGuarda ? self::CAMPOS_V1_GUARDA : self::CAMPOS_V1))
            : ($comMarco ? self::CAMPOS_V2_MARCO : ($comGuarda ? self::CAMPOS_V2_GUARDA : ($comArvore ? self::CAMPOS_V2_ARVORE : self::CAMPOS_V2)));
        if (!Cripto::soEstes($x, $campos) || !is_string($x['acao']) || !isset($usaTabela[$x['acao']])) {
            return 'formato';
        }
        $acao = $x['acao'];
        if ($comMarco && !Marco::valido($x['marco'])) {
            return 'formato';
        }
        if ($comGuarda && !self::guardaValida($x['guarda'])) {
            return 'formato';
        }
        // o `arvore` é 2 nas ações que abrem época e `null` nas outras
        if ($comArvore && $x['arvore'] !== (in_array($acao, self::ABREM_EPOCA, true) ? 2 : null)) {
            return 'formato';
        }
        if (!is_string($x['espaco']) || preg_match('/^[A-Za-z0-9_-]{8,64}$/D', $x['espaco']) !== 1 || !self::inteiro($x['n'], 1, self::ENTRADAS_MAXIMO) || !self::inteiro($x['quando'], 0, 9007199254740991)) {
            return 'formato';
        }
        if (!is_string($x['anterior']) || ($x['n'] === 1 ? $x['anterior'] !== '' : Cripto::b64u($x['anterior'], 32) === null)) {
            return 'formato';
        }
        $pessoa = $x['pessoa'] === null ? null : Cripto::publicas($x['pessoa']);
        $papeisValidos = $v === 1
            ? ['dono', 'editor', 'leitor']
            : ($comArvore ? ['dono', 'admin', 'editor', 'escritor', 'comentador', 'leitor'] : ['dono', 'editor', 'escritor', 'comentador', 'leitor']);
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
            if (($x['escopos'] !== null && !self::escoposValidos($x['escopos'], $comArvore))
                || ($x['escopo'] !== null && (!is_string($x['escopo']) || preg_match('/^cap:[0-9a-f]{16}$/D', $x['escopo']) !== 1))
                || ($x['fechado'] !== null && !is_bool($x['fechado']))) {
                return 'formato';
            }
        }
        if (!is_array($x['chaves']) || ($x['chaves'] !== [] && !array_is_list($x['chaves'])) || count($x['chaves']) > self::ENTREGAS_MAXIMO) {
            return 'formato';
        }
        foreach ($x['chaves'] as $c) {
            if (!self::entrega($c, $v, $comArvore)) {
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
        if ($corpo === null || $inteira === null || strlen($corpo) > ($comMarco ? Marco::ENTRADA_BYTES : self::ENTRADA_BYTES)) {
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
     * Aplica uma entrada lida ao estado (as regras da especificação §3, §6.2 e §6.7; as mesmas do `aplicar` do
     * `packages/sincronia`, na mesma ordem dos erros). `$agora` = o relógio da ponte (ms) para o convite; `null` = o
     * `quando` da entrada (relendo o que já foi guardado).
     *
     * O estado: `v`, `dono`, `sal`, `membros` (endereço → `{papel, escopos}`), `saidas` (endereço → papel), `epocas`,
     * `globais` (as épocas de `dono`, `sai` e `epoca`), `deEscopo` (`cap:<tag>` → as épocas que a `escopo` abriu nele),
     * `fechados`, `convites`, `comArvore` (B7: a lista já tem o campo), `arvore2` (as épocas da árvore 2), `sorteadas`
     * (as épocas abertas por um administrador) e `ultimo`. X13-6: `espaco`, `escoposDeQuemSaiu` (endereço → escopos),
     * `marcoDe` (quem saiu → a tabela) e `marcoDoCapitulo` (`cap:<tag>` → a tabela). X13-7: `guardas` (o endereço de cada nó → `true`).
     */
    public static function aplicar(?array $s, array $l, string $espaco, ?int $agora = null): array|string
    {
        $e = $l['e'];
        $autor = $l['autor'];
        $comArvore = $e['v'] === 2 && array_key_exists('arvore', $e);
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
                'espaco' => $espaco,
                'dono' => $autor,
                'sal' => $e['sal'],
                'membros' => [],
                'saidas' => [],
                'escoposDeQuemSaiu' => [],
                'marcoDe' => [],
                'marcoDoCapitulo' => [],
                'guardas' => [],
                'epocas' => [$e['epoca']],
                'globais' => [$e['epoca']],
                'deEscopo' => [],
                'fechados' => [],
                'convites' => [],
                'comArvore' => $comArvore,
                'arvore2' => $comArvore ? [$e['epoca']] : [],
                'sorteadas' => [],
                'ultimo' => ['n' => 1, 'id' => $l['id']],
            ];
        }
        if ($e['n'] !== $s['ultimo']['n'] + 1 || $e['anterior'] !== $s['ultimo']['id']) {
            return 'ordem';
        }
        if ($e['v'] !== $s['v']) {
            return 'regra';
        }
        // B7: depois da primeira entrada com `arvore`, toda entrada da lista o tem
        if ($s['comArvore'] && !$comArvore) {
            return 'regra';
        }
        $v = $e['v'];
        $acao = $e['acao'];
        $dono = $s['dono'];
        $doDono = $autor === $dono;
        // B7: o administrador ativo cuida da lista como o dono, menos do dono e dos outros administradores
        $doAdmin = !$doDono && $v === 2 && ($s['membros'][$autor]['papel'] ?? null) === 'admin';
        $cuida = $doDono || $doAdmin;
        $alvo = $l['pessoa'];
        $atual = end($s['epocas']);
        $ultimaGlobal = end($s['globais']);
        $convida = $v === 1 ? self::CONVIDA_V1 : ($comArvore ? self::CONVIDA_V2_ARVORE : self::CONVIDA_V2);
        $chavesPara = static function (callable $pode, ?int $epoca = null) use ($e): bool {
            foreach ($e['chaves'] as $c) {
                if (!$pode($c['para'], $c) || ($epoca !== null && $c['epoca'] !== $epoca)) {
                    return false;
                }
            }
            return true;
        };
        if ($v === 2) {
            // B7: a chave `caps` só existe numa época global da árvore 2 (a que esta entrada abre, ou uma de antes)
            $abreGlobal = $acao === 'sai' || $acao === 'epoca';
            foreach ($e['chaves'] as $c) {
                $ep = $c['epoca'];
                $capsNaEpoca = (in_array($ep, $s['globais'], true) && in_array($ep, $s['arvore2'], true)) || ($comArvore && $abreGlobal && $ep === $e['epoca']);
                if ($c['escopo'] === 'caps' && !$capsNaEpoca) {
                    return 'regra';
                }
            }
        }
        if ($comArvore && !in_array($acao, self::ABREM_EPOCA, true)) {
            // B7 (revisão de segurança da B7-1): fora das entradas que abrem época, uma entrega só cita uma época que já
            // existe para o escopo dela. Uma época futura ficaria como a de agora no aparelho de quem recebe, e um
            // administrador removido leria o que viesse depois.
            foreach ($e['chaves'] as $c) {
                if (!in_array($c['epoca'], $s['globais'], true) && !in_array($c['epoca'], $s['deEscopo'][$c['escopo']] ?? [], true)) {
                    return 'regra';
                }
            }
        }
        /** Os escopos de quem entra ou muda cabem? (o administrador só com `['*']`; o `caps` só com a época global da árvore 2) */
        $escoposCabem = static function (string $papel, array $escopos) use ($s, $ultimaGlobal): bool {
            if ($papel === 'admin' && $escopos !== ['*']) {
                return false;
            }
            return !in_array('caps', $escopos, true) || in_array($ultimaGlobal, $s['arvore2'], true);
        };
        /**
         * Numa época sorteada, cada chave sorteada (`abertos` e as dos fechados, ou a do capítulo) vai também ao dono e
         * ao administrador que assina: a entrega a ele é o que mostra que ele tem a chave, se for rebaixado.
         */
        $entregaAoDonoEAQuemAssina = static function (array $escopos) use ($e, $dono, $autor): bool {
            foreach ([$dono, $autor] as $para) {
                foreach ($escopos as $esc) {
                    $achou = false;
                    foreach ($e['chaves'] as $c) {
                        if ($c['para'] === $para && $c['escopo'] === $esc && $c['epoca'] === $e['epoca']) {
                            $achou = true;
                            break;
                        }
                    }
                    if (!$achou) {
                        return false;
                    }
                }
            }
            return true;
        };
        /** Quem recebe uma chave da época nova (`v: 2`): o dono, só na época sorteada; um membro que pode (`$fora` = quem sai). */
        $recebeNaEpoca = static function (string $p, array $ch, array $fechados, ?string $fora = null) use ($s, $dono, $doAdmin): bool {
            if ($p === $dono) {
                return $doAdmin;
            }
            if ($p === $fora || !isset($s['membros'][$p])) {
                return false;
            }
            return self::podeReceberChave($ch['escopo'], $s['membros'][$p], $fechados);
        };
        $abrirEpoca = static function (array &$s, int $epoca, bool $global) use ($comArvore, $doAdmin): void {
            $s['epocas'][] = $epoca;
            if ($global) {
                $s['globais'][] = $epoca;
            }
            if ($comArvore) {
                $s['arvore2'][] = $epoca;
            }
            if ($doAdmin) {
                $s['sorteadas'][] = $epoca;
            }
        };
        /** B7-3: quem deixa de ser administrador leva junto os convites abertos que fez (senão voltava por um deles). */
        $cairConvitesDe = static function (array &$s, string $quem): void {
            foreach ($s['convites'] as $n => $c) {
                if ($c['autor'] === $quem && $c['usado'] === null && !$c['cancelado']) {
                    $s['convites'][$n]['cancelado'] = true;
                }
            }
        };
        /** Quem sai fica sem marco até a entrada `marco` seguinte. */
        $registrarSaida = static function (array &$s, string $quem): void {
            $s['saidas'][$quem] = $s['membros'][$quem]['papel'];
            $s['escoposDeQuemSaiu'][$quem] = $s['membros'][$quem]['escopos'];
            unset($s['marcoDe'][$quem], $s['membros'][$quem]);
        };
        switch ($acao) {
            case 'dono':
                return 'ordem';
            case 'convite':
                if (!$cuida) {
                    return 'quem';
                }
                if ($e['papel'] === 'admin' && !$doDono) {
                    return 'quem';
                }
                if (!in_array($e['papel'], $convida, true)) {
                    return 'regra';
                }
                if ($v === 2 && !$escoposCabem($e['papel'], $e['escopos'])) {
                    return 'regra';
                }
                $s['convites'][$e['n']] = [
                    'autor' => $autor,
                    'papel' => $e['papel'],
                    'escopos' => $v === 2 ? $e['escopos'] : null,
                    'codigo' => $e['codigo'],
                    'ate' => $e['ate'],
                    'usado' => null,
                    'cancelado' => false,
                ];
                break;
            case 'cancela':
                if (!$cuida) {
                    return 'quem';
                }
                $c = $s['convites'][$e['alvo']] ?? null;
                if ($c === null || $c['usado'] !== null || $c['cancelado']) {
                    return 'regra';
                }
                if ($c['papel'] === 'admin' && !$doDono) {
                    return 'quem';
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
                if ($alvo === $dono || isset($s['membros'][$alvo]) || $e['papel'] !== $c['papel']) {
                    return 'regra';
                }
                // X13-7: quem guarda sem ler não vira quem lê com a mesma chave
                if (isset($s['guardas'][$alvo])) {
                    return 'regra';
                }
                if ($v === 2) {
                    $escopos = $e['escopos'];
                    if ($c['escopos'] === null || $escopos !== $c['escopos'] || !$escoposCabem($c['papel'], $escopos)) {
                        return 'regra';
                    }
                    $quem = ['papel' => $c['papel'], 'escopos' => $escopos];
                    $fechados = $s['fechados'];
                    if (!$chavesPara(static fn (string $p, array $ch) => $p === $alvo && self::podeReceberChave($ch['escopo'], $quem, $fechados))) {
                        return 'regra';
                    }
                } elseif (!$chavesPara(static fn (string $p) => $p === $alvo)) {
                    return 'regra';
                }
                $s['convites'][$e['alvo']]['usado'] = $alvo;
                $s['membros'][$alvo] = ['papel' => $c['papel'], 'escopos' => $v === 2 ? $e['escopos'] : null];
                break;
            case 'papel':
                if (!$cuida) {
                    return 'quem';
                }
                $m = $alvo === null ? null : ($s['membros'][$alvo] ?? null);
                if ($m === null) {
                    return 'regra';
                }
                $novo = $e['papel'];
                if ($v === 2) {
                    $escopos = $e['escopos'];
                    $igual = $novo === $m['papel'] && $m['escopos'] !== null && $escopos === $m['escopos'];
                    // B7: só o dono faz, muda ou rebaixa um administrador; outro administrador só completa as chaves dele
                    if (!$doDono && ($m['papel'] === 'admin' || $novo === 'admin') && !($igual && $novo === 'admin')) {
                        return 'quem';
                    }
                    // B7: o `editor` antigo fica como está (a entrada só completa as chaves); um `editor` novo não entra
                    if (!in_array($novo, $convida, true) && !($comArvore && $novo === 'editor' && $igual)) {
                        return 'regra';
                    }
                    if (!$escoposCabem($novo, $escopos)) {
                        return 'regra';
                    }
                    $quem = ['papel' => $novo, 'escopos' => $escopos];
                    $fechados = $s['fechados'];
                    if (!$chavesPara(static fn (string $p, array $ch) => $p === $alvo && self::podeReceberChave($ch['escopo'], $quem, $fechados))) {
                        return 'regra';
                    }
                    // X13-6: o marco de um capítulo fechado não conta o que escreveu depois quem tinha acesso a ele
                    foreach (array_keys($s['marcoDoCapitulo']) as $tag) {
                        if (Marco::veFechado($m['papel'], $m['escopos'], $tag) && !Marco::veFechado($novo, $escopos, $tag)) {
                            unset($s['marcoDoCapitulo'][$tag]);
                        }
                    }
                } else {
                    if (!in_array($novo, $convida, true) || !$chavesPara(static fn (string $p) => $p === $alvo)) {
                        return 'regra';
                    }
                }
                $s['membros'][$alvo] = ['papel' => $novo, 'escopos' => $v === 2 ? $e['escopos'] : null];
                if ($m['papel'] === 'admin' && $novo !== 'admin') {
                    $cairConvitesDe($s, $alvo);
                }
                break;
            case 'sai':
                if (!$cuida) {
                    return 'quem';
                }
                $m = $alvo === null ? null : ($s['membros'][$alvo] ?? null);
                if ($m === null) {
                    return 'regra';
                }
                if ($m['papel'] === 'admin' && !$doDono) {
                    return 'quem';
                }
                if ($e['epoca'] <= $atual) {
                    return 'regra';
                }
                if ($v === 2) {
                    $fechados = $s['fechados'];
                    if (!$chavesPara(static fn (string $p, array $ch) => $recebeNaEpoca($p, $ch, $fechados, $alvo), $e['epoca'])) {
                        return 'regra';
                    }
                    if ($doAdmin && !$entregaAoDonoEAQuemAssina(['abertos', ...$fechados])) {
                        return 'regra';
                    }
                } else {
                    $membros = $s['membros'];
                    if (!$chavesPara(static fn (string $p) => $p !== $alvo && isset($membros[$p]), $e['epoca'])) {
                        return 'regra';
                    }
                }
                $registrarSaida($s, $alvo);
                $cairConvitesDe($s, $alvo);
                $abrirEpoca($s, $e['epoca'], true);
                break;
            case 'sair':
                if ($alvo !== $autor) {
                    return 'quem';
                }
                if ($alvo === null || $alvo === $dono || !isset($s['membros'][$alvo])) {
                    return 'regra';
                }
                $registrarSaida($s, $alvo);
                $cairConvitesDe($s, $alvo);
                break;
            case 'epoca':
                if (!$cuida) {
                    return 'quem';
                }
                if ($e['epoca'] <= $atual) {
                    return 'regra';
                }
                if ($v === 2) {
                    $fechados = $s['fechados'];
                    if (!$chavesPara(static fn (string $p, array $ch) => $recebeNaEpoca($p, $ch, $fechados), $e['epoca'])) {
                        return 'regra';
                    }
                    if ($doAdmin && !$entregaAoDonoEAQuemAssina(['abertos', ...$fechados])) {
                        return 'regra';
                    }
                } else {
                    $membros = $s['membros'];
                    if (!$chavesPara(static fn (string $p) => isset($membros[$p]), $e['epoca'])) {
                        return 'regra';
                    }
                }
                $abrirEpoca($s, $e['epoca'], true);
                break;
            case 'escopo':
                if (!$cuida) {
                    return 'quem';
                }
                if ($v !== 2 || $e['epoca'] <= $atual) {
                    return 'regra';
                }
                $tag = $e['escopo'];
                $fechado = $e['fechado'];
                $depois = array_values(array_filter($s['fechados'], static fn (string $x) => $x !== $tag));
                if ($fechado) {
                    $depois[] = $tag;
                }
                if (!$chavesPara(static fn (string $p, array $ch) => $ch['escopo'] === $tag && $recebeNaEpoca($p, $ch, $depois), $e['epoca'])) {
                    return 'regra';
                }
                if ($doAdmin && !$entregaAoDonoEAQuemAssina([$tag])) {
                    return 'regra';
                }
                // a ordem dos fechados é a de quando cada um fechou (como o `Set` do packages/sincronia)
                if ($fechado && !in_array($tag, $s['fechados'], true)) {
                    $s['fechados'][] = $tag;
                } elseif (!$fechado) {
                    $s['fechados'] = $depois;
                    unset($s['marcoDoCapitulo'][$tag]);
                }
                $abrirEpoca($s, $e['epoca'], false);
                $s['deEscopo'][$tag][] = $e['epoca'];
                break;
            case 'marco':
                if (!$cuida) {
                    return 'quem';
                }
                $falta = Marco::falta($s);
                if ($falta['pessoas'] === [] && $falta['capitulos'] === []) {
                    return 'regra';
                }
                $tabela = Marco::tabela($e['marco']);
                foreach ($falta['pessoas'] as $p) {
                    $s['marcoDe'][$p] = $tabela;
                }
                foreach ($falta['capitulos'] as $tag) {
                    $s['marcoDoCapitulo'][$tag] = $tabela;
                }
                break;
            case 'guarda':
                // X13-7: só o dono diz quem guarda o que é dele. O nó não é membro, e a chave de ninguém muda
                if (!$doDono) {
                    return 'quem';
                }
                ['no' => $no, 'vale' => $vale] = $e['guarda'];
                if (isset($s['guardas'][$no]) === $vale) {
                    return 'regra';
                }
                if ($vale && ($no === $dono || isset($s['membros'][$no]) || count($s['guardas']) >= self::GUARDAS_MAXIMO)) {
                    return 'regra';
                }
                if ($vale) {
                    $s['guardas'][$no] = true;
                } else {
                    unset($s['guardas'][$no]);
                }
                break;
        }
        if ($comArvore) {
            $s['comArvore'] = true;
        }
        $s['ultimo'] = ['n' => $e['n'], 'id' => $l['id']];
        return $s;
    }

    /** O estado do que está guardado (já conferido ao entrar; a assinatura não é refeita). `[estado|null, linhas]`. */
    private static function guardado(int $espaco, string $nome): array
    {
        $linhas = Banco::linhas('SELECT n, entrada FROM doc_registro WHERE espaco_id = :e ORDER BY n', ['e' => $espaco]);
        return [self::estadoDe($linhas, $nome), $linhas];
    }

    /** O estado de umas linhas guardadas do registro, do começo; nenhuma = `null`. */
    private static function estadoDe(array $linhas, string $nome): ?array
    {
        $s = null;
        foreach ($linhas as $l) {
            $lida = self::ler(json_decode((string) $l['entrada'], true), false);
            $s = is_array($lida) ? self::aplicar($s, $lida, $nome) : $lida;
            if (!is_array($s)) {
                throw new \RuntimeException('docs/membros: o registro guardado não confere');
            }
        }
        return $s;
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
     *
     * O sigilo (DEC-P097, `docs/writer/PLANO.md` §15.13.9): numa lista `v: 2`, quem é comentador ou leitor não recebe
     * os nomes dos outros comentadores e leitores (dos que estão e dos que saíram). O registro, os aparelhos e as
     * declarações vão inteiros, porque o aparelho precisa deles para conferir quem escreve e achar as próprias chaves.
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
        $semNomes = $s !== null && $s['v'] === 2 && in_array($esp['papel'], self::SEM_NOMES_ENTRE_SI, true);
        foreach ($pessoas as $p) {
            $c = self::contaDaPessoa($p);
            if ($c === null) {
                continue;
            }
            $papelDele = $s === null ? null : ($s['membros'][$p]['papel'] ?? $s['saidas'][$p] ?? null);
            $escondeNome = $semNomes && $c !== $conta && in_array($papelDele, self::SEM_NOMES_ENTRE_SI, true);
            foreach (Banco::linhas('SELECT certificado, revogacao FROM id_aparelhos WHERE conta_id = :c AND pessoa = :p ORDER BY id', ['c' => $c, 'p' => $p]) as $a) {
                $aparelhos[] = ['certificado' => json_decode((string) $a['certificado'], true), 'revogacao' => $a['revogacao'] === null ? null : json_decode((string) $a['revogacao'], true)];
            }
            $d = Banco::valor('SELECT declaracao FROM id_declaracoes WHERE conta_id = :c ORDER BY geracao DESC LIMIT 1', ['c' => $c]);
            if ($d !== null) {
                $declaracoes[] = json_decode((string) $d, true);
            }
            if (!$escondeNome) {
                $nomes[$p] = (string) Banco::valor('SELECT nome FROM contas WHERE id = :c', ['c' => $c]);
            }
        }
        Resposta::ok(['registro' => $registro, 'aparelhos' => $aparelhos, 'declaracoes' => $declaracoes, 'nomes' => (object) $nomes, 'papel' => $esp['papel']]);
    }

    /**
     * POST docs/membros {espaco, entrada}: a entrada seguinte da lista.
     * - `aceita`: só quem ainda não é membro (`$esp['papel'] === null`);
     * - `sair`: só um membro não dono (`$esp['papel'] !== null && $esp['dono'] !== $conta`);
     * - demais ações: a conta dona ou (B7) um administrador; quem toca outro administrador o `aplicar` decide.
     * Com `registro` no lugar da `entrada`, a lista inteira que um membro trouxe de outro caminho (`levar`).
     */
    public static function escrever(): void
    {
        Sessao::exigirCsrf();
        Chaves::exigirSodium();
        $conta = self::conta();
        Docs::exigirAberto($conta);
        $j = Entrada::json();
        $esp = self::espaco($j['espaco'] ?? null, $conta);
        if (array_key_exists('registro', $j)) {
            self::levar($esp, $conta, $j['registro']);
        }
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
            // B7: o administrador também cuida da lista (o `aplicar` confere que ele é um administrador ativo dela)
            default => $esp['dono'] === $conta || $esp['papel'] === 'admin',
        };
        if (!$permitido) {
            Resposta::erro('quem', 403);
        }
        $pdo = Banco::pdo();
        $pdo->beginTransaction();
        try {
            Banco::linha('SELECT id FROM doc_espacos WHERE id = :e FOR UPDATE', ['e' => $esp['id']]);
            // B7-2b: a pessoa de novo, com a trava. Um `chaves/pessoa` no meio não deixa a entrada da pessoa de antes passar.
            if ((string) Banco::valor('SELECT endereco FROM id_pessoas WHERE conta_id = :c LOCK IN SHARE MODE', ['c' => $conta]) !== $l['autor']) {
                $pdo->rollBack();
                Resposta::erro('aparelho', 403);
            }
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
            if ($acao === 'marco') {
                if (!self::cabemOsMarcos($esp['id'], [$l], self::ENTRADAS_MAXIMO)) {
                    $pdo->rollBack();
                    Resposta::erro('muitas', 413, ['bytes' => Marco::LISTA_BYTES]);
                }
                $linhas = Marco::atraso($esp['id'], $s, $l['e']['marco']);
                if ($linhas !== []) {
                    $pdo->rollBack();
                    Resposta::erro('atrasado', 409, ['linhas' => $linhas]);
                }
                Marco::tirarOQuePassa($esp['id'], $novo);
            }
            self::gravarEntrada($esp['id'], $l);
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
                        self::tirarDoEspaco($esp['id'], $c);
                    }
                }
            } elseif ($acao === 'sair') {
                if ($conta !== $esp['dono']) {
                    self::tirarDoEspaco($esp['id'], $conta);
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

    private static function gravarEntrada(int $espaco, array $l): void
    {
        Banco::executar('INSERT INTO doc_registro (espaco_id, n, id, acao, entrada) VALUES (:e, :n, :i, :a, :t)', ['e' => $espaco, 'n' => $l['e']['n'], 'i' => $l['id'], 'a' => $l['e']['acao'], 't' => $l['canonica']]);
    }

    /** Os marcos da lista até a entrada `$ate`, com os destas novas, cabem no que ela pode levar? */
    private static function cabemOsMarcos(int $espaco, array $novas, int $ate): bool
    {
        $mais = array_sum(array_map(static fn (array $l): int => $l['e']['acao'] === 'marco' ? strlen($l['canonica']) : 0, $novas));
        $ja = $mais === 0 ? 0 : (int) Banco::valor("SELECT COALESCE(SUM(LENGTH(entrada)), 0) FROM doc_registro WHERE espaco_id = :e AND acao = 'marco' AND n <= :n", ['e' => $espaco, 'n' => $ate]);
        return $ja + $mais <= Marco::LISTA_BYTES;
    }

    /**
     * POST docs/membros {espaco, registro}: a lista que um membro trouxe de outro caminho. A ponte fica com o ramo que vale
     * (`Marco::escolherRamo`) e confere o que não tinha, até a primeira pessoa que entrou por um convite vencido sem ninguém que
     * responda por ela (`Marco::quantasValem`): `{ficou: 'nova' | 'guardada', n, id}`. Quem não é membro na lista daqui não a traz
     * (`espaco` 404).
     */
    private static function levar(array $esp, int $conta, mixed $trazida): never
    {
        if ($esp['papel'] === null) {
            Resposta::erro('espaco', 404);
        }
        if (!is_array($trazida) || $trazida === [] || !array_is_list($trazida)) {
            Resposta::erro('dados');
        }
        if (count($trazida) > self::ENTRADAS_MAXIMO) {
            Resposta::erro('muitas', 413, ['maximo' => self::ENTRADAS_MAXIMO]);
        }
        if (count(array_filter($trazida, 'is_array')) !== count($trazida)) {
            Resposta::erro('formato');
        }
        // conferir uma lista inteira custa muitas assinaturas
        $chave = ['c' => hash('sha256', 'lista|' . $conta)];
        if ((int) Banco::valor('SELECT COUNT(*) FROM tentativas_entrada WHERE chave = :c AND em > (NOW() - INTERVAL 1 HOUR)', $chave) >= self::LISTAS_POR_HORA) {
            Resposta::erro('bloqueado', 429, ['minutos' => 60]);
        }
        Banco::executar('INSERT INTO tentativas_entrada (chave, em) VALUES (:c, NOW())', $chave);
        Docs::usar($conta, strlen((string) json_encode($trazida)));
        $r = Docs::travado($esp['id'], static fn (): array => self::trocarALista($esp, $conta, $trazida));
        if (isset($r['erro'])) {
            Resposta::erro($r['erro'], $r['status'], $r['mais'] ?? []);
        }
        Resposta::ok($r);
    }

    /** O `levar` com o espaço travado: a resposta, ou `{erro, status}` sem ter mudado nada. */
    private static function trocarALista(array $esp, int $conta, array $trazida): array
    {
        [$guardado, $linhas] = self::guardado($esp['id'], $esp['nome']);
        $daqui = array_map(static fn (array $l): mixed => json_decode((string) $l['entrada'], true), $linhas);
        $ficou = ['ficou' => 'guardada', 'n' => $guardado['ultimo']['n'] ?? 0, 'id' => $guardado['ultimo']['id'] ?? null];
        $ramo = Marco::escolherRamo($daqui, $trazida);
        if ($ramo === null) {
            return ['erro' => 'formato', 'status' => 400];
        }
        if ($ramo['fica'] !== 'b') {
            return $ficou;
        }
        $s = self::estadoDe(array_slice($linhas, 0, $ramo['comum']), $esp['nome']);
        $novas = [];
        $passos = [];
        foreach (array_slice($trazida, $ramo['comum']) as $x) {
            $l = self::ler($x);
            if (is_string($l)) {
                return ['erro' => $l, 'status' => 400];
            }
            // o aparelho revogado ainda tem a chave com que assinava: o que ele assina e chega por fora não vale
            if (Banco::valor('SELECT 1 FROM id_aparelhos WHERE endereco = :a AND (revogado_em IS NOT NULL OR tirado_em IS NOT NULL)', ['a' => $l['aparelho']]) !== null) {
                return ['erro' => 'aparelho', 'status' => 403];
            }
            $passos[] = ['e' => $l['e'], 'autor' => $l['autor'], 'antes' => $s];
            $s = self::aplicar($s, $l, $esp['nome']);
            if (is_string($s)) {
                return ['erro' => $s, 'status' => $s === 'ordem' ? 409 : 403];
            }
            $novas[] = $l;
        }
        $traz = Banco::valor('SELECT endereco FROM id_pessoas WHERE conta_id = :c', ['c' => $conta]);
        $valem = Marco::quantasValem($passos, self::agoraMs(), $traz === null ? null : (string) $traz);
        if ($valem < count($passos)) {
            $s = $passos[$valem]['antes'];
            $novas = array_slice($novas, 0, $valem);
            if ((Marco::escolherRamo($daqui, array_slice($trazida, 0, $ramo['comum'] + $valem))['fica'] ?? null) !== 'b') {
                return $ficou;
            }
        }
        if (self::contaDaPessoa($s['dono']) !== $esp['dono']) {
            return ['erro' => 'quem', 'status' => 403];
        }
        if (!self::cabemOsMarcos($esp['id'], $novas, $ramo['comum'])) {
            return ['erro' => 'muitas', 'status' => 413, 'mais' => ['bytes' => Marco::LISTA_BYTES]];
        }
        Banco::executar('DELETE FROM doc_registro WHERE espaco_id = :e AND n > :n', ['e' => $esp['id'], 'n' => $ramo['comum']]);
        foreach ($novas as $l) {
            self::gravarEntrada($esp['id'], $l);
        }
        self::refazerOsMembros($esp, $s);
        Marco::tirarOQuePassa($esp['id'], $s);
        return ['ficou' => 'nova', 'n' => $s['ultimo']['n'], 'id' => $s['ultimo']['id']];
    }

    /**
     * X13-9: uma pessoa que já existia em outro servidor acabou de ganhar conta aqui (`$pacote`, o do `Chaves::lerPacote`).
     * Ela volta a ser membro dos espaços cuja lista já a tinha, sem outro convite. A chave pública dela aparece em toda
     * entrada que fala dela. Roda depois que a conta já está gravada: um espaço que falhe aqui não desfaz a conta, e se
     * acerta na próxima lista que alguém levar.
     */
    public static function chegou(array $pacote): void
    {
        if ($pacote['trazida'] === null) {
            return;
        }
        $espacos = Banco::linhas(
            'SELECT DISTINCT e.id, e.nome, e.dono_conta FROM doc_registro r JOIN doc_espacos e ON e.id = r.espaco_id WHERE INSTR(CAST(r.entrada AS BINARY), :a) > 0',
            ['a' => (string) $pacote['pessoa']['json']['assinar']]
        );
        foreach ($espacos as $l) {
            $esp = ['id' => (int) $l['id'], 'nome' => (string) $l['nome'], 'dono' => (int) $l['dono_conta']];
            try {
                Docs::travado($esp['id'], static function () use ($esp): void {
                    [$s] = self::guardado($esp['id'], $esp['nome']);
                    if ($s !== null) {
                        self::refazerOsMembros($esp, $s);
                    }
                });
            } catch (\Throwable $e) {
                error_log('[ponte] a pessoa que chegou não entrou no espaço ' . $esp['id'] . ': ' . $e->getMessage());
            }
        }
    }

    /** Põe em `doc_membros`, `escopos_fechados` e `lista_v` o que a lista inteira diz, seja o que for que estava lá. */
    private static function refazerOsMembros(array $esp, array $s): void
    {
        $json = static fn (array $l): string => (string) json_encode(array_values($l), JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE);
        $fechados = array_values($s['fechados']);
        sort($fechados, SORT_STRING);
        Banco::executar('UPDATE doc_espacos SET lista_v = :v, escopos_fechados = :f WHERE id = :e', ['v' => $s['v'], 'f' => $fechados === [] ? null : $json($fechados), 'e' => $esp['id']]);
        $dentro = [];
        foreach ($s['membros'] as $pessoa => $m) {
            $c = self::contaDaPessoa((string) $pessoa);
            if ($c === null || $c === $esp['dono']) {
                continue;
            }
            $dentro[$c] = $m;
            Banco::executar(
                'INSERT INTO doc_membros (espaco_id, conta_id, papel, escopos) VALUES (:e, :c, :p, :s) ON DUPLICATE KEY UPDATE papel = VALUES(papel), escopos = VALUES(escopos)',
                ['e' => $esp['id'], 'c' => $c, 'p' => $m['papel'], 's' => $m['escopos'] === null ? null : $json($m['escopos'])]
            );
        }
        foreach (Banco::linhas('SELECT conta_id FROM doc_membros WHERE espaco_id = :e AND conta_id <> :d', ['e' => $esp['id'], 'd' => $esp['dono']]) as $l) {
            $c = (int) $l['conta_id'];
            if (!isset($dentro[$c])) {
                self::tirarDoEspaco($esp['id'], $c);
            } elseif ($s['v'] === 2) {
                self::limparPresencaInvisivel($esp['id'], $c, $dentro[$c]['papel'], $dentro[$c]['escopos'], $fechados);
            }
        }
    }

    private static function tirarDoEspaco(int $espaco, int $conta): void
    {
        Banco::executar('DELETE FROM doc_membros WHERE espaco_id = :e AND conta_id = :c', ['e' => $espaco, 'c' => $conta]);
        Banco::executar('DELETE FROM doc_presenca WHERE espaco_id = :e AND aparelho IN (SELECT endereco FROM id_aparelhos WHERE conta_id = :c)', ['e' => $espaco, 'c' => $conta]);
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
