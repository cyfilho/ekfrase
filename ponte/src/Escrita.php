<?php
// SPDX-License-Identifier: AGPL-3.0-or-later
declare(strict_types=1);

namespace Ekfrase\Ponte;

use PDO;
use PDOException;

/**
 * A sincronização do Ekfrase Writer (docs/writer/PLANO.md §4.3 e §5). O contrato
 * de rede e os casos de conformidade estão em docs/writer/protocolo/servidor/.
 *
 * O servidor é simples de propósito: guarda registros de cinco coleções sem ler
 * o que vai dentro de `dados`. Ele só faz duas coisas: numera cada gravação
 * aceita (`seq`) e recusa gravar por cima do que o aparelho ainda não viu
 * (`base`). Quem mescla (campo a campo, e a cópia de conflito do texto) é o
 * aparelho.
 *
 * O `seq` e a garantia de `mudancas?desde=X`
 * ------------------------------------------
 * Cada conta tem um contador próprio (tabela `wri_contas`). Toda gravação
 * começa por `SELECT ... FOR UPDATE` na linha do contador da conta e só a solta
 * no COMMIT. Logo, dentro de uma conta, as gravações acontecem uma de cada vez
 * e ficam visíveis NA ORDEM do seq: a transação que leva o seq N+1 só consegue
 * a trava depois que a do seq N terminou (gravada ou desfeita). Um leitor que
 * já viu o seq N nunca verá surgir depois um seq menor ou igual a N. Um
 * AUTO_INCREMENT comum não dá essa garantia: duas transações pegam 10 e 11, a
 * do 11 grava primeiro, o leitor guarda o cursor 11 e perde a do 10 para sempre.
 * O contador é por conta (e não um só para o site) para uma pessoa não esperar
 * pela outra; `mudancas` só devolve registros da própria conta, então basta.
 * A ordem das travas é sempre contador e depois registro, igual para todos.
 * Se mesmo assim o banco acusar impasse (a trava de intervalo de um registro
 * que ainda não existe pode cruzar com a de outra conta no primeiro envio), a
 * gravação daquele registro é refeita, até três vezes.
 *
 * A passagem ao núcleo (X8, docs/writer/PLANO.md §14.6 e §14.7, ponte 0.21.0)
 * ------------------------------------------------------------------------------
 * A ponte é o ÁRBITRO: só um aparelho da conta migra de cada vez (o primeiro que
 * volta à internet). `escrita/migracao` {acao: comecar} marca a conta "migrando"
 * (a tentativa, o aparelho, 10 minutos de prazo que o aparelho renova); enquanto
 * isso, `escrita/enviar` responde `migrando` (a fila espera), e depois de `feita`,
 * `migrou`. A decisão do envio é tomada com o contador da conta travado, e o
 * `comecar` trava o MESMO contador: um registro ou entra antes do `comecar` (e o
 * aparelho que migra o baixa no passo 3) ou é recusado. Uma tentativa vencida nunca
 * volta (nem renova nem fica feita): no intervalo, outro aparelho pode ter enviado
 * o que ela não viu. 30 dias depois de `feita`, os registros da conta são apagados
 * (`limpar`): o `escrita/mudancas` serve até lá (o "por cima" de um aparelho atrasado).
 */
final class Escrita
{
    public const VERSAO_PROTOCOLO = 1;

    /** A versão da passagem ao núcleo que esta ponte fala (a `escrita/servidor` diz). */
    public const VERSAO_MIGRACAO = 1;

    /** O prazo de uma tentativa (o aparelho renova a cada 2 minutos). */
    private const PRAZO_MS = 10 * 60 * 1000;

    /** Quanto tempo o formato de antes fica no servidor depois de `feita` (P2 do §14.7). */
    private const DIAS_ATE_LIMPAR = 30;

    /** As coleções que sincronizam (versoes_cena e escrita_dia ficam só no aparelho). */
    private const COLECOES = ['historias', 'capitulos', 'cenas', 'ideias', 'personagens'];

    /** UUID v7 em minúsculas. */
    private const RE_ID = '/^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/D';

    /** Relógio híbrido: tempo em ms (13 dígitos), contador (4 hex), aparelho (8 hex). Compara-se como texto. */
    private const RE_HLC = '/^\d{13}-[0-9a-f]{4}-[0-9a-f]{8}$/D';

    /** Registros por pedido (envio) e por página (mudanças). */
    private const MAX_REGISTROS = 500;

    /** Tamanho máximo do JSON de `dados` de um registro. */
    private const REGISTRO_BYTES = 5 * 1024 * 1024;

    /** Uma página de mudanças para de crescer ao passar disto (leva sempre ao menos um registro). */
    private const PAGINA_BYTES = 8 * 1024 * 1024;

    /** Teto próprio do corpo de um envio; o do PHP (post_max_size) pode ser menor. */
    private const CORPO_BYTES = 64 * 1024 * 1024;

    /** Espaço de cada conta (MB), somando as cinco coleções; os segredos podem mudar (`cota_mb`). */
    private const COTA_MB = 200;

    /** Como o `dados` é regravado: sem escapar acentos nem barras, e sem trocar 1.0 por 1. */
    private const JSON = JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_LINE_TERMINATORS | JSON_PRESERVE_ZERO_FRACTION;

    /**
     * GET escrita/servidor (sem login): confirma que o endereço é de um servidor
     * Ekfrase, para o "conectar a outro servidor". Não abre sessão nem manda
     * cabeçalho CORS: o app do site fala com a própria origem, e a casca do
     * computador (fase 2) não passa pelo CORS do navegador.
     */
    public static function servidor(): void
    {
        $nome = trim((string) (Segredos::todos()['nome_servidor'] ?? ''));
        if ($nome === '') {
            $nome = (string) (parse_url(Email::site(), PHP_URL_HOST) ?: 'ekfrase.com');
        }
        // X8: `nucleo` = o núcleo aberto a todas as contas (o interruptor `docs_para_todos`): o Writer sem conta passa
        // ao núcleo quando vê isso (§14.5); `migracao` = esta ponte sabe a `escrita/migracao`.
        Resposta::ok([
            'nome' => $nome,
            'versaoProtocolo' => self::VERSAO_PROTOCOLO,
            'aceitaCadastro' => true,
            'nucleo' => Docs::abertoATodos(),
            'migracao' => self::VERSAO_MIGRACAO,
        ]);
    }

    // ---------- a passagem ao núcleo (X8) ----------

    private static function agoraMs(): int
    {
        return (int) floor(microtime(true) * 1000);
    }

    /** A linha da conta em `wri_migracao` (null = nunca começou), com a tentativa vencida já lida como 'antigo'. */
    private static function migracaoDa(int $conta, bool $travar = false): ?array
    {
        $l = Banco::linha(
            'SELECT estado, tentativa, aparelho, prazo, feita, limpa_em FROM wri_migracao WHERE conta_id = :c' . ($travar ? ' FOR UPDATE' : ''),
            ['c' => $conta]
        );
        if ($l === null) {
            return null;
        }
        $l['estado'] = (string) $l['estado'];
        if ($l['estado'] === 'migrando' && (int) $l['prazo'] < self::agoraMs()) {
            $l['estado'] = 'antigo';
        }
        return $l;
    }

    /** O que a conta diz a quem quer enviar: null (pode), 'migrando' ou 'migrou'. */
    private static function bloqueio(?array $m): ?string
    {
        return match ($m['estado'] ?? 'antigo') {
            'migrando' => 'migrando',
            'nucleo' => 'migrou',
            default => null,
        };
    }

    private static function recusarPorMigracao(string $b): never
    {
        Resposta::erro($b, $b === 'migrou' ? 410 : 409);
    }

    /**
     * GET escrita/migracao: `{estado: 'antigo'}`, `{estado: 'migrando', tentativa, aparelho, prazo}` ou
     * `{estado: 'nucleo', tentativa, feita}` (os instantes em milissegundos).
     */
    public static function verMigracao(): void
    {
        $conta = Sessao::contaId() ?? Resposta::erro('login', 401);
        self::soltarSessao();
        self::limpar();
        Resposta::ok(self::estadoParaFora(self::migracaoDa($conta)));
    }

    private static function estadoParaFora(?array $m): array
    {
        $estado = $m['estado'] ?? 'antigo';
        if ($estado === 'migrando') {
            return ['estado' => 'migrando', 'tentativa' => (int) $m['tentativa'], 'aparelho' => (string) $m['aparelho'], 'prazo' => (int) $m['prazo']];
        }
        if ($estado === 'nucleo') {
            return ['estado' => 'nucleo', 'tentativa' => (int) $m['tentativa'], 'feita' => (int) $m['feita']];
        }
        return ['estado' => 'antigo'];
    }

    /**
     * POST escrita/migracao {acao, …}:
     * - `comecar` {aparelho} (o endereço do aparelho, 32 hex): a conta passa a "migrando" com uma tentativa nova e
     *   10 minutos de prazo → `{tentativa, prazo}`. Outro aparelho no meio: `ocupado` 409 (com `aparelho` e `prazo`);
     *   já feita: `feita` 409 (com `tentativa`). A conta tem de poder gravar documentos (o interruptor): `fechado` 403.
     * - `renovar` {tentativa}: mais 10 minutos → `{prazo}`; a tentativa não é mais esta ou venceu: `tentativa` 409.
     * - `feita` {tentativa}: a conta passa ao núcleo → `{feita}` (de novo com a mesma tentativa: o mesmo `feita`);
     *   vencida ou outra: `tentativa` 409.
     * - `desistir` {tentativa}: a conta volta ao formato de antes (se a tentativa era a de agora) → `{}`.
     */
    public static function migracao(): void
    {
        Sessao::exigirCsrf();
        $conta = Sessao::contaId() ?? Resposta::erro('login', 401);
        self::soltarSessao();
        self::limpar();
        $j = Entrada::json();
        $acao = $j['acao'] ?? null;
        if (!in_array($acao, ['comecar', 'renovar', 'feita', 'desistir'], true)) {
            Resposta::erro('dados');
        }
        if ($acao === 'comecar') {
            $aparelho = $j['aparelho'] ?? null;
            if (!is_string($aparelho) || preg_match('/^[0-9a-f]{32}$/D', $aparelho) !== 1) {
                Resposta::erro('dados');
            }
            Docs::exigirAberto($conta);
            Resposta::ok(self::comecar($conta, $aparelho));
        }
        $t = $j['tentativa'] ?? null;
        if (!is_int($t) || $t < 1) {
            Resposta::erro('dados');
        }
        Resposta::ok(self::naTentativa($conta, (string) $acao, $t));
    }

    /** Trava o contador da conta (o mesmo do envio) e a linha da migração, numa transação. */
    private static function comTrava(int $conta, callable $f): array
    {
        if (Banco::valor('SELECT 1 FROM wri_contas WHERE conta_id = :c', ['c' => $conta]) === null) {
            Banco::executar('INSERT IGNORE INTO wri_contas (conta_id) VALUES (:c)', ['c' => $conta]);
        }
        Banco::executar('INSERT IGNORE INTO wri_migracao (conta_id) VALUES (:c)', ['c' => $conta]);
        $pdo = Banco::pdo();
        $pdo->beginTransaction();
        try {
            Banco::linha('SELECT seq FROM wri_contas WHERE conta_id = :c FOR UPDATE', ['c' => $conta]);
            $r = $f(self::migracaoDa($conta, true));
            $pdo->commit();
            return $r;
        } catch (\Throwable $e) {
            if ($pdo->inTransaction()) {
                $pdo->rollBack();
            }
            throw $e;
        }
    }

    private static function comecar(int $conta, string $aparelho): array
    {
        $r = self::comTrava($conta, static function (?array $m) use ($conta, $aparelho): array {
            $estado = $m['estado'] ?? 'antigo';
            if ($estado === 'nucleo') {
                return ['erro' => 'feita', 'tentativa' => (int) $m['tentativa']];
            }
            if ($estado === 'migrando' && (string) $m['aparelho'] !== $aparelho) {
                return ['erro' => 'ocupado', 'aparelho' => (string) $m['aparelho'], 'prazo' => (int) $m['prazo']];
            }
            // o mesmo aparelho começando de novo (a página recarregou no meio): uma tentativa nova; a de antes é resto
            $tentativa = (int) ($m['tentativa'] ?? 0) + 1;
            $prazo = self::agoraMs() + self::PRAZO_MS;
            Banco::executar(
                "UPDATE wri_migracao SET estado = 'migrando', tentativa = :t, aparelho = :a, prazo = :p, feita = NULL WHERE conta_id = :c",
                ['t' => $tentativa, 'a' => $aparelho, 'p' => $prazo, 'c' => $conta]
            );
            return ['tentativa' => $tentativa, 'prazo' => $prazo];
        });
        if (isset($r['erro'])) {
            $erro = (string) $r['erro'];
            unset($r['erro']);
            Resposta::erro($erro, 409, $r);
        }
        return $r;
    }

    private static function naTentativa(int $conta, string $acao, int $t): array
    {
        $r = self::comTrava($conta, static function (?array $m) use ($conta, $acao, $t): array {
            $estado = $m['estado'] ?? 'antigo';
            $minha = $m !== null && (int) $m['tentativa'] === $t;
            if ($acao === 'desistir') {
                if ($minha && $estado === 'migrando') {
                    Banco::executar("UPDATE wri_migracao SET estado = 'antigo', prazo = 0 WHERE conta_id = :c", ['c' => $conta]);
                }
                return [];
            }
            if ($acao === 'feita' && $minha && $estado === 'nucleo') {
                return ['feita' => (int) $m['feita']];
            }
            // a tentativa vencida já é 'antigo' (migracaoDa): não renova nem fica feita
            if (!$minha || $estado !== 'migrando') {
                return ['erro' => 'tentativa'];
            }
            $agora = self::agoraMs();
            if ($acao === 'renovar') {
                Banco::executar('UPDATE wri_migracao SET prazo = :p WHERE conta_id = :c', ['p' => $agora + self::PRAZO_MS, 'c' => $conta]);
                return ['prazo' => $agora + self::PRAZO_MS];
            }
            Banco::executar("UPDATE wri_migracao SET estado = 'nucleo', feita = :f, prazo = 0 WHERE conta_id = :c", ['f' => $agora, 'c' => $conta]);
            return ['feita' => $agora];
        });
        if (isset($r['erro'])) {
            Resposta::erro((string) $r['erro'], 409);
        }
        return $r;
    }

    /**
     * A limpeza dos 30 dias (§14.7, P2): o formato de antes das contas que passaram ao núcleo há mais de 30 dias sai do
     * servidor (a cópia sem cifra). Poucas contas por pedido, pelo índice; cada uma com o contador travado.
     */
    private static function limpar(): void
    {
        $limite = self::agoraMs() - self::DIAS_ATE_LIMPAR * 24 * 3600 * 1000;
        $contas = Banco::linhas(
            "SELECT conta_id FROM wri_migracao WHERE estado = 'nucleo' AND limpa_em IS NULL AND feita < :l LIMIT 5",
            ['l' => $limite]
        );
        foreach ($contas as $l) {
            $c = (int) $l['conta_id'];
            $pdo = Banco::pdo();
            $pdo->beginTransaction();
            try {
                Banco::linha('SELECT seq FROM wri_contas WHERE conta_id = :c FOR UPDATE', ['c' => $c]);
                Banco::executar('DELETE FROM wri_registros WHERE conta_id = :c', ['c' => $c]);
                Banco::executar('UPDATE wri_contas SET bytes = 0 WHERE conta_id = :c', ['c' => $c]);
                Banco::executar('UPDATE wri_migracao SET limpa_em = NOW() WHERE conta_id = :c', ['c' => $c]);
                $pdo->commit();
            } catch (\Throwable $e) {
                if ($pdo->inTransaction()) {
                    $pdo->rollBack();
                }
                error_log('[ekfrase-ponte] limpeza do Writer: ' . $e->getMessage());
            }
        }
    }

    /**
     * GET escrita/mudancas?desde=<seq>&limite=<1..500>: o que mudou na conta depois
     * do cursor, em ordem de seq. `mais` diz se sobrou; a página também fecha
     * antes do limite quando os registros somam mais que PAGINA_BYTES.
     */
    public static function mudancas(): void
    {
        $conta = Sessao::contaId() ?? Resposta::erro('login', 401);
        self::soltarSessao();
        // X8: serve durante a passagem e por 30 dias depois dela; limpo o formato de antes, `migrou`
        self::limpar();
        $m = self::migracaoDa($conta);
        if ($m !== null && $m['estado'] === 'nucleo' && $m['limpa_em'] !== null) {
            self::recusarPorMigracao('migrou');
        }
        $desde = self::inteiro($_GET['desde'] ?? null, 0, 0, PHP_INT_MAX);
        $limite = self::inteiro($_GET['limite'] ?? null, self::MAX_REGISTROS, 1, self::MAX_REGISTROS);

        // Primeiro só os tamanhos (sem o `dados`), para decidir onde a página fecha.
        $st = Banco::pdo()->prepare('SELECT seq, tamanho FROM wri_registros WHERE conta_id = :c AND seq > :d ORDER BY seq LIMIT :l');
        $st->bindValue('c', $conta, PDO::PARAM_INT);
        $st->bindValue('d', $desde, PDO::PARAM_INT);
        $st->bindValue('l', $limite + 1, PDO::PARAM_INT);
        $st->execute();
        $indice = $st->fetchAll();

        $ate = $desde;
        $soma = 0;
        $previstos = 0;
        foreach (array_slice($indice, 0, $limite) as $l) {
            if ($previstos > 0 && $soma + (int) $l['tamanho'] > self::PAGINA_BYTES) {
                break;
            }
            $soma += (int) $l['tamanho'];
            $ate = (int) $l['seq'];
            $previstos++;
        }

        $linhas = $previstos === 0 ? [] : Banco::linhas(
            'SELECT id, colecao, versao, apagado, dados, seq FROM wri_registros WHERE conta_id = :c AND seq > :d AND seq <= :a ORDER BY seq',
            ['c' => $conta, 'd' => $desde, 'a' => $ate]
        );
        $cursor = $desde;
        $partes = [];
        foreach ($linhas as $l) {
            $partes[] = self::registroJson($l);
            $cursor = (int) $l['seq'];
        }
        // Um registro regravado entre as duas consultas ganhou seq maior e saiu
        // desta página: ele vem na próxima, e `mais` avisa.
        $mais = count($indice) > $previstos || count($linhas) < $previstos;
        self::sair('{"ok":true,"registros":[' . implode(',', $partes) . '],"cursor":' . $cursor . ',"mais":' . ($mais ? 'true' : 'false') . '}');
    }

    /**
     * POST escrita/enviar {registros:[{id, colecao, versao, apagado, dados, base}]}:
     * cada registro é decidido sozinho, na sua transação (ver `decidir`). A
     * resposta traz um resultado por registro, na mesma ordem.
     */
    public static function enviar(): void
    {
        Sessao::exigirCsrf();
        $conta = Sessao::contaId() ?? Resposta::erro('login', 401);
        self::soltarSessao();
        // X8: a conta passando ao núcleo (ou já nele) não recebe mais registros do formato de antes
        self::limpar();
        $bloqueio = self::bloqueio(self::migracaoDa($conta));
        if ($bloqueio !== null) {
            self::recusarPorMigracao($bloqueio);
        }

        // Corpo maior que o post_max_size chega VAZIO ao PHP; por isso o tamanho é
        // conferido pelo cabeçalho, antes de ler.
        $limiteCorpo = self::limiteCorpo();
        if ((int) ($_SERVER['CONTENT_LENGTH'] ?? 0) > $limiteCorpo) {
            Resposta::erro('grande', 413, ['limite_bytes' => $limiteCorpo]);
        }
        // Lido como objetos (e não como array) para {} não virar [] ao regravar.
        $corpo = json_decode(self::semSurrogatesSoltos((string) file_get_contents('php://input')));
        $lista = is_object($corpo) ? ($corpo->registros ?? null) : null;
        if (!is_array($lista) || $lista === []) {
            Resposta::erro('vazio');
        }
        if (count($lista) > self::MAX_REGISTROS) {
            Resposta::erro('muitos', 400, ['limite' => self::MAX_REGISTROS]);
        }

        $limiteRegistro = self::limiteRegistro();
        $itens = array_map(static fn (mixed $r): array => self::validar($r, $limiteRegistro), $lista);

        if (Banco::valor('SELECT 1 FROM wri_contas WHERE conta_id = :c', ['c' => $conta]) === null) {
            Banco::executar('INSERT IGNORE INTO wri_contas (conta_id) VALUES (:c)', ['c' => $conta]);
        }
        $cota = self::cota();
        if (self::cresceria($conta, $itens) > $cota) {
            Resposta::erro('cota', 413, ['cota_mb' => intdiv($cota, 1024 * 1024)]);
        }

        $resultados = [];
        foreach ($itens as $item) {
            if (isset($item['recusa'])) {
                $resultados[] = $item['recusa'];
                continue;
            }
            // Só acontece em corrida com outro envio da mesma conta (a conferência
            // acima já passou): o pedido para aqui; o que já foi aceito fica aceito.
            try {
                $resultados[] = self::gravar($conta, $item, $cota)
                    ?? Resposta::erro('cota', 413, ['cota_mb' => intdiv($cota, 1024 * 1024)]);
            } catch (MigracaoNoMeio $e) {
                // X8: outro aparelho começou a passagem no meio deste pedido: o que já foi aceito fica aceito (o
                // aparelho que migra baixa no passo 3); o resto espera, e este aparelho manda de novo depois
                self::recusarPorMigracao($e->getMessage());
            }
        }
        $cursor = (int) Banco::valor('SELECT seq FROM wri_contas WHERE conta_id = :c', ['c' => $conta]);
        self::sair('{"ok":true,"resultados":[' . implode(',', $resultados) . '],"cursor":' . $cursor . '}');
    }

    /**
     * Metade de emoji solta (`\ud83d` sem a outra metade, de um corte por unidade
     * UTF-16) faz o json_decode recusar o pedido INTEIRO, e com ele os registros
     * bons. Cada metade solta vira `\ufffd` (o mesmo que o cliente faz); o par
     * completo e a barra escapada (`\\`) ficam como estão.
     */
    private static function semSurrogatesSoltos(string $json): string
    {
        if (!str_contains($json, '\\u')) {
            return $json;
        }
        $limpo = preg_replace_callback(
            '/\\\\\\\\|\\\\u[dD][89abAB][0-9a-fA-F]{2}\\\\u[dD][c-fC-F][0-9a-fA-F]{2}|\\\\u[dD][89a-fA-F][0-9a-fA-F]{2}/',
            static fn (array $m): string => strlen($m[0]) === 6 ? '\\ufffd' : $m[0],
            $json
        );
        return $limpo ?? $json;
    }

    /**
     * Confere a forma de um registro recebido. Devolve os campos prontos para
     * gravar ou, em `recusa`, o resultado "recusado" já em JSON.
     */
    private static function validar(mixed $r, int $limiteRegistro): array
    {
        $id = is_object($r) && is_string($r->id ?? null) ? $r->id : null;
        $recusa = static fn (string $erro): array => ['recusa' => json_encode(
            ['id' => $id === null ? null : mb_substr($id, 0, 64), 'estado' => 'recusado', 'erro' => $erro],
            self::JSON | JSON_INVALID_UTF8_SUBSTITUTE
        )];
        if ($id === null || preg_match(self::RE_ID, $id) !== 1) {
            return $recusa('invalido');
        }
        $colecao = $r->colecao ?? null;
        $versao = $r->versao ?? null;
        $apagado = $r->apagado ?? null;
        $dados = $r->dados ?? null;
        $base = $r->base ?? null;
        if (
            !is_string($colecao) || !in_array($colecao, self::COLECOES, true)
            || !is_string($versao) || preg_match(self::RE_HLC, $versao) !== 1
            || !is_bool($apagado)
            || !$dados instanceof \stdClass
            // `base` tem de vir: null (registro novo para o aparelho) ou a versão que ele conhecia.
            || !property_exists($r, 'base')
            || ($base !== null && (!is_string($base) || preg_match(self::RE_HLC, $base) !== 1))
        ) {
            return $recusa('invalido');
        }
        $json = json_encode($dados, self::JSON);
        if ($json === false) {
            return $recusa('invalido');
        }
        if (strlen($json) > $limiteRegistro) {
            return $recusa('grande_demais');
        }
        return ['id' => $id, 'colecao' => $colecao, 'versao' => $versao, 'apagado' => $apagado, 'dados' => $json, 'tamanho' => strlen($json), 'base' => $base];
    }

    /**
     * Quanto a conta ocuparia se TODOS os registros do pedido fossem aceitos
     * (só o que cresce conta; o que encolhe não desconta, porque pode dar conflito).
     * Sem crescimento devolve 0: quem está acima da cota ainda consegue apagar.
     */
    private static function cresceria(int $conta, array $itens): int
    {
        $validos = array_values(array_filter($itens, static fn (array $i): bool => !isset($i['recusa'])));
        if ($validos === []) {
            return 0;
        }
        $marcas = [];
        $p = ['c' => $conta];
        foreach (array_values(array_unique(array_column($validos, 'id'))) as $n => $id) {
            $marcas[] = ":i$n";
            $p["i$n"] = $id;
        }
        $atuais = [];
        foreach (Banco::linhas('SELECT id, tamanho FROM wri_registros WHERE conta_id = :c AND id IN (' . implode(', ', $marcas) . ')', $p) as $l) {
            $atuais[(string) $l['id']] = (int) $l['tamanho'];
        }
        $cresce = 0;
        foreach ($validos as $i) {
            $cresce += max(0, $i['tamanho'] - ($atuais[$i['id']] ?? 0));
        }
        return $cresce === 0 ? 0 : (int) Banco::valor('SELECT bytes FROM wri_contas WHERE conta_id = :c', ['c' => $conta]) + $cresce;
    }

    /** A transação de um registro, refeita se o banco acusar impasse. Null = estouraria a cota. */
    private static function gravar(int $conta, array $item, int $cota): ?string
    {
        $pdo = Banco::pdo();
        for ($tentativa = 1; ; $tentativa++) {
            $pdo->beginTransaction();
            try {
                $resultado = self::decidir($conta, $item, $cota);
                if ($resultado === null) {
                    $pdo->rollBack();
                } else {
                    $pdo->commit();
                }
                return $resultado;
            } catch (\Throwable $e) {
                if ($pdo->inTransaction()) {
                    $pdo->rollBack();
                }
                // 1213 = impasse (deadlock); 1205 = esperou demais pela trava.
                $impasse = $e instanceof PDOException && in_array((int) ($e->errorInfo[1] ?? 0), [1205, 1213], true);
                if (!$impasse || $tentativa >= 3) {
                    throw $e;
                }
            }
        }
    }

    /**
     * A regra do servidor, com a conta travada (o contador) e a linha travada:
     *   1. não existe (conta, id)                      → grava, "aceito"
     *   2. existe com a MESMA versao                   → "aceito" sem regravar (reenvio)
     *   3. base == versao gravada e versao recebida maior → regrava com seq novo, "aceito"
     *   4. qualquer outro caso                         → "conflito", com a linha do servidor
     * A coleção de um id não muda: coleção diferente da gravada → "recusado".
     * A chave é (conta, id): o mesmo id em outra conta é outra linha.
     */
    private static function decidir(int $conta, array $item, int $cota): ?string
    {
        $contador = Banco::linha('SELECT seq, bytes FROM wri_contas WHERE conta_id = :c FOR UPDATE', ['c' => $conta]);
        // X8: com o contador travado, a passagem ao núcleo não começa no meio desta decisão (o `comecar` trava o mesmo)
        $bloqueio = self::bloqueio(self::migracaoDa($conta));
        if ($bloqueio !== null) {
            throw new MigracaoNoMeio($bloqueio);
        }
        $chave = ['c' => $conta, 'i' => $item['id']];
        $linha = Banco::linha('SELECT colecao, versao, tamanho, seq FROM wri_registros WHERE conta_id = :c AND id = :i FOR UPDATE', $chave);
        $id = '"id":"' . $item['id'] . '"';

        if ($linha !== null) {
            if ((string) $linha['colecao'] !== $item['colecao']) {
                return '{' . $id . ',"estado":"recusado","erro":"invalido"}';
            }
            if ((string) $linha['versao'] === $item['versao']) {
                return '{' . $id . ',"estado":"aceito","seq":' . (int) $linha['seq'] . '}';
            }
            if ($item['base'] !== (string) $linha['versao'] || strcmp($item['versao'], (string) $linha['versao']) <= 0) {
                $servidor = (array) Banco::linha('SELECT id, colecao, versao, apagado, dados, seq FROM wri_registros WHERE conta_id = :c AND id = :i', $chave);
                return '{' . $id . ',"estado":"conflito","servidor":' . self::registroJson($servidor) . '}';
            }
        }

        $antes = $linha === null ? 0 : (int) $linha['tamanho'];
        $bytes = max(0, (int) $contador['bytes'] - $antes) + $item['tamanho'];
        if ($item['tamanho'] > $antes && $bytes > $cota) {
            return null;
        }
        $seq = (int) $contador['seq'] + 1;
        $campos = ['v' => $item['versao'], 'a' => $item['apagado'] ? 1 : 0, 'd' => $item['dados'], 't' => $item['tamanho'], 's' => $seq] + $chave;
        if ($linha === null) {
            Banco::executar(
                'INSERT INTO wri_registros (conta_id, id, colecao, versao, apagado, dados, tamanho, seq) VALUES (:c, :i, :k, :v, :a, :d, :t, :s)',
                $campos + ['k' => $item['colecao']]
            );
        } else {
            Banco::executar(
                'UPDATE wri_registros SET versao = :v, apagado = :a, dados = :d, tamanho = :t, seq = :s, atualizado_em = NOW() WHERE conta_id = :c AND id = :i',
                $campos
            );
        }
        Banco::executar('UPDATE wri_contas SET seq = :s, bytes = :b WHERE conta_id = :c', ['s' => $seq, 'b' => $bytes, 'c' => $conta]);
        return '{' . $id . ',"estado":"aceito","seq":' . $seq . '}';
    }

    /**
     * Um registro como vai na rede. O `dados` sai como foi gravado, byte a byte
     * (já é JSON conferido na entrada); os outros campos passaram pelas
     * expressões regulares e não precisam de escape.
     */
    private static function registroJson(array $l): string
    {
        return '{"id":"' . $l['id'] . '","colecao":"' . $l['colecao'] . '","versao":"' . $l['versao'] . '","apagado":'
            . ((int) $l['apagado'] === 1 ? 'true' : 'false') . ',"dados":' . $l['dados'] . ',"seq":' . (int) $l['seq'] . '}';
    }

    /** Inteiro da query string dentro da faixa; ausente = o padrão; qualquer outra coisa = erro `dados`. */
    private static function inteiro(mixed $v, int $padrao, int $min, int $max): int
    {
        if ($v === null) {
            return $padrao;
        }
        if (!is_string($v) || preg_match('/^\d{1,18}$/D', $v) !== 1 || (int) $v < $min || (int) $v > $max) {
            Resposta::erro('dados');
        }
        return (int) $v;
    }

    /**
     * Estas rotas não gravam nada na sessão: soltar o arquivo dela logo deixa os
     * outros pedidos da mesma pessoa (outra aba, o `conta/eu`) andarem enquanto
     * um envio grande é gravado.
     */
    private static function soltarSessao(): void
    {
        if (session_status() === PHP_SESSION_ACTIVE) {
            session_write_close();
        }
    }

    private static function cota(): int
    {
        return (int) (Segredos::todos()['cota_mb'] ?? self::COTA_MB) * 1024 * 1024;
    }

    /**
     * O maior corpo de envio que este servidor lê: o menor entre o post_max_size
     * do PHP, um quarto da memória do PHP (o corpo é lido, decodificado e
     * regravado na memória) e o teto próprio.
     */
    private static function limiteCorpo(): int
    {
        $bytes = static function (string $v): int {
            $v = trim($v);
            if ($v === '' || $v === '-1' || $v === '0') {
                return PHP_INT_MAX;
            }
            $mult = ['g' => 1024 ** 3, 'm' => 1024 ** 2, 'k' => 1024][strtolower(substr($v, -1))] ?? 1;
            return (int) ((float) $v * $mult);
        };
        return min($bytes((string) ini_get('post_max_size')), intdiv($bytes((string) ini_get('memory_limit')), 4), self::CORPO_BYTES);
    }

    /**
     * O maior `dados` que cabe num registro: 5 MB, ou menos se o banco não
     * receber um comando desse tamanho (max_allowed_packet; no XAMPP vem 1 MB).
     * Passar do pacote derruba a conexão, por isso a conta é feita antes.
     */
    private static function limiteRegistro(): int
    {
        $pacote = (int) Banco::valor('SELECT @@max_allowed_packet');
        return $pacote > 0 ? max(1024, min(self::REGISTRO_BYTES, $pacote - 16 * 1024)) : self::REGISTRO_BYTES;
    }

    /** Resposta já montada em JSON (para não decodificar e recodificar cada `dados`). */
    private static function sair(string $json): never
    {
        http_response_code(200);
        header('Content-Type: application/json; charset=utf-8');
        header('Cache-Control: no-store');
        echo $json;
        exit;
    }
}

/** A passagem ao núcleo começou (ou terminou) no meio de um envio (X8): a mensagem é o código (`migrando`, `migrou`). */
final class MigracaoNoMeio extends \RuntimeException
{
}
