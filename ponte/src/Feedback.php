<?php
// SPDX-License-Identifier: AGPL-3.0-or-later
declare(strict_types=1);

namespace Ekfrase\Ponte;

use RuntimeException;

/**
 * Feedback, no modelo do Persis (0.8): de qualquer app, quem usa conta um ERRO
 * ou dá uma IDEIA sem sair da tela, com o print da tela se quiser (o print só
 * vem se a pessoa marcar). Quem não entrou também manda; o limite é por conta
 * (20 por hora) ou, sem conta, por IP (10 por hora; o IP fica só como hash).
 *
 * A equipe do Ekfrase (`equipe_ekfrase`) lê, muda a situação, apaga e exporta
 * um .zip (feedbacks.md + prints/) para entregar ao Claude. O .zip não leva o
 * nome nem o contato de quem mandou: o que importa para corrigir é a tela e o
 * que aconteceu.
 */
final class Feedback
{
    private const TIPOS = ['erro', 'ideia'];
    private const SITUACOES = ['novo', 'analise', 'resolvido', 'arquivado'];
    private const APP = '/^[a-z0-9-]{2,40}$/';
    public const POR_HORA_CONTA = 20;
    public const POR_HORA_IP = 10;
    public const MAX_ANEXOS = 5;
    private const IMAGENS = ['image/jpeg' => 'jpg', 'image/png' => 'png', 'image/webp' => 'webp'];

    public static function numero(int $id): string
    {
        return 'FB-' . str_pad((string) $id, 4, '0', STR_PAD_LEFT);
    }

    private static function ipHash(): string
    {
        return hash('sha256', 'feedback|' . (string) ($_SERVER['REMOTE_ADDR'] ?? ''));
    }

    /** "iPhone · Safari": o aparelho em palavras (nomes próprios), a partir do user-agent. */
    public static function aparelho(string $ua): string
    {
        $sistema = match (true) {
            str_contains($ua, 'iPhone') => 'iPhone',
            str_contains($ua, 'iPad') => 'iPad',
            str_contains($ua, 'Android') => 'Android',
            str_contains($ua, 'Windows') => 'Windows',
            str_contains($ua, 'Mac OS X') || str_contains($ua, 'Macintosh') => 'Mac',
            str_contains($ua, 'CrOS') => 'Chromebook',
            str_contains($ua, 'Linux') => 'Linux',
            default => '?',
        };
        $navegador = match (true) {
            str_contains($ua, 'Edg/') => 'Edge',
            str_contains($ua, 'SamsungBrowser') => 'Samsung Internet',
            str_contains($ua, 'CriOS') || str_contains($ua, 'Chrome/') => 'Chrome',
            str_contains($ua, 'FxiOS') || str_contains($ua, 'Firefox/') => 'Firefox',
            str_contains($ua, 'Safari/') => 'Safari',
            default => '?',
        };
        return $sistema . ' · ' . $navegador;
    }

    /**
     * Quantos ainda dá para mandar nesta hora e, se acabou, a hora em que volta.
     * A equipe não tem limite (restam = null).
     *
     * @return array{restam: ?int, volta_em: ?string}
     */
    private static function limite(?int $conta): array
    {
        if ($conta !== null && Conta::ehEquipe($conta)) {
            return ['restam' => null, 'volta_em' => null];
        }
        [$onde, $par, $max] = $conta !== null
            ? ['conta_id = :k', ['k' => $conta], self::POR_HORA_CONTA]
            : ['ip_hash = :k AND conta_id IS NULL', ['k' => self::ipHash()], self::POR_HORA_IP];
        $n = (int) Banco::valor("SELECT COUNT(*) FROM feedback WHERE $onde AND criado_em >= NOW() - INTERVAL 1 HOUR", $par);
        $restam = max(0, $max - $n);
        $volta = null;
        if ($restam === 0) {
            $volta = Banco::valor(
                "SELECT DATE_FORMAT(criado_em + INTERVAL 1 HOUR, '%H:%i') FROM feedback WHERE $onde AND criado_em >= NOW() - INTERVAL 1 HOUR
                 ORDER BY criado_em DESC, id DESC LIMIT 1 OFFSET " . ($max - 1),
                $par
            );
        }
        return ['restam' => $restam, 'volta_em' => $volta === null ? null : (string) $volta];
    }

    /** GET feedback/limite: a janela mostra quantos ainda dá para mandar. */
    public static function verLimite(): void
    {
        Resposta::ok(self::limite(Sessao::contaId()));
    }

    /**
     * POST feedback (multipart): tipo, mensagem, app, pagina, tela, instalado,
     * contato (opcional, sem conta), print (arquivo, opcional), anexo[] (até 5).
     * Se uma imagem não passar, nada fica guardado pela metade.
     */
    public static function enviar(): void
    {
        Sessao::exigirCsrf();
        $conta = Sessao::contaId();
        $mensagem = trim((string) ($_POST['mensagem'] ?? ''));
        if ($mensagem === '') {
            Resposta::erro('vazio');
        }
        $app = (string) ($_POST['app'] ?? '');
        if (preg_match(self::APP, $app) !== 1) {
            Resposta::erro('dados');
        }
        $limite = self::limite($conta);
        if ($limite['restam'] === 0) {
            Resposta::erro('limite', 429, ['volta_em' => $limite['volta_em']]);
        }
        $tipo = in_array($_POST['tipo'] ?? '', self::TIPOS, true) ? (string) $_POST['tipo'] : 'erro';
        $pagina = trim((string) ($_POST['pagina'] ?? ''));
        // Só endereço interno do site: "/maker/app/mapa" (ou o antigo "/maker/#/mapa"). Nada de site de fora nem "javascript:".
        $pagina = preg_match('#^/[A-Za-z0-9_\-./\#?=&%]{0,250}$#', $pagina) === 1 && !str_contains($pagina, '..') ? $pagina : null;
        $tela = trim((string) ($_POST['tela'] ?? ''));
        $tela = preg_match('/^\d{2,5}x\d{2,5}$/', $tela) === 1 ? str_replace('x', '×', $tela) : null;
        $ua = mb_substr(trim((string) ($_SERVER['HTTP_USER_AGENT'] ?? '')), 0, 255);
        $contato = null;
        if ($conta === null) {
            $c = mb_strtolower(mb_substr(trim((string) ($_POST['contato'] ?? '')), 0, 190));
            if ($c !== '' && filter_var($c, FILTER_VALIDATE_EMAIL) === false) {
                Resposta::erro('email');
            }
            $contato = $c !== '' ? $c : null;
        }

        // As imagens: o print e os anexos. Conferidas ANTES de gravar o item.
        $imagens = [];
        if (isset($_FILES['print']) && is_array($_FILES['print']) && !is_array($_FILES['print']['name'] ?? null)) {
            $imagens[] = ['print', $_FILES['print']];
        }
        $anexos = $_FILES['anexo'] ?? null;
        if (is_array($anexos) && is_array($anexos['name'] ?? null)) {
            if (count($anexos['name']) > self::MAX_ANEXOS) {
                Resposta::erro('muitos');
            }
            foreach (array_keys($anexos['name']) as $k) {
                $imagens[] = ['anexo', ['name' => $anexos['name'][$k], 'tmp_name' => $anexos['tmp_name'][$k], 'error' => $anexos['error'][$k], 'size' => $anexos['size'][$k]]];
            }
        }
        $prontas = [];
        foreach ($imagens as [$papel, $up]) {
            $erro = (int) ($up['error'] ?? UPLOAD_ERR_NO_FILE);
            if ($erro === UPLOAD_ERR_NO_FILE) {
                continue;
            }
            if ($erro === UPLOAD_ERR_INI_SIZE || $erro === UPLOAD_ERR_FORM_SIZE || (int) $up['size'] > 15 * 1024 * 1024) {
                Resposta::erro('grande', 413);
            }
            $tmp = (string) $up['tmp_name'];
            if ($erro !== UPLOAD_ERR_OK || !is_uploaded_file($tmp)) {
                Resposta::erro('envio');
            }
            $mime = Arquivos::mimeReal($tmp);
            $ext = self::IMAGENS[$mime] ?? null;
            if ($ext === null || @getimagesize($tmp) === false) {
                Resposta::erro('tipo');
            }
            try {
                Arquivos::limparImagem($tmp, $ext); // sem EXIF (GPS) e no máximo 2560 px
            } catch (RuntimeException) {
                Resposta::erro('tipo');
            }
            $prontas[] = [$papel, $tmp, $ext, $mime];
        }

        $pdo = Banco::pdo();
        $pdo->beginTransaction();
        try {
            Banco::executar(
                'INSERT INTO feedback (conta_id, app, tipo, mensagem, pagina, aparelho, instalado, navegador, tela, contato, ip_hash)
                 VALUES (:c, :a, :t, :m, :p, :ap, :i, :n, :te, :co, :ip)',
                ['c' => $conta, 'a' => $app, 't' => $tipo, 'm' => mb_substr($mensagem, 0, 5000), 'p' => $pagina,
                 'ap' => $ua !== '' ? self::aparelho($ua) : null, 'i' => ($_POST['instalado'] ?? '') === '1' ? 1 : 0,
                 'n' => $ua !== '' ? $ua : null, 'te' => $tela, 'co' => $contato, 'ip' => self::ipHash()]
            );
            $id = (int) $pdo->lastInsertId();
            foreach ($prontas as [$papel, $tmp, $ext, $mime]) {
                [, $caminho] = Arquivos::paraDisco($tmp, $ext, 'feedback');
                Banco::executar(
                    'INSERT INTO feedback_imagens (feedback_id, papel, caminho, mime) VALUES (:f, :p, :c, :m)',
                    ['f' => $id, 'p' => $papel, 'c' => $caminho, 'm' => $mime]
                );
            }
            $pdo->commit();
        } catch (RuntimeException $e) {
            $pdo->rollBack();
            Resposta::erro($e->getMessage());
        }
        Resposta::ok(['numero' => self::numero($id)]);
    }

    /** As linhas, com as imagens; $ids vazio = pelo filtro. */
    private static function itens(string $situacao, string $tipo, array $ids = []): array
    {
        $onde = [];
        $par = [];
        if (in_array($situacao, self::SITUACOES, true)) {
            $onde[] = 'f.situacao = :s';
            $par['s'] = $situacao;
        } elseif ($situacao !== 'todos') {
            $onde[] = "f.situacao <> 'arquivado'";
        }
        if (in_array($tipo, self::TIPOS, true)) {
            $onde[] = 'f.tipo = :t';
            $par['t'] = $tipo;
        }
        if ($ids !== []) {
            $marcas = [];
            foreach (array_values($ids) as $k => $v) {
                $marcas[] = ':id' . $k;
                $par['id' . $k] = (int) $v;
            }
            $onde[] = 'f.id IN (' . implode(',', $marcas) . ')';
        }
        $linhas = Banco::linhas(
            'SELECT f.*, c.nome AS autor FROM feedback f LEFT JOIN contas c ON c.id = f.conta_id'
            . ($onde !== [] ? ' WHERE ' . implode(' AND ', $onde) : '')
            . ' ORDER BY f.criado_em DESC, f.id DESC LIMIT 300',
            $par
        );
        foreach ($linhas as &$l) {
            $l['imagens'] = Banco::linhas('SELECT id, papel, caminho, mime FROM feedback_imagens WHERE feedback_id = :f ORDER BY id', ['f' => (int) $l['id']]);
        }
        return $linhas;
    }

    /**
     * O histórico dos itens (mudanças de situação com comentário e edições do texto), do mais
     * antigo ao mais novo, por id de feedback.
     *
     * @param list<int> $ids
     * @return array<int, list<array<string, mixed>>>
     */
    private static function historicos(array $ids): array
    {
        $mapa = [];
        if ($ids === []) {
            return $mapa;
        }
        $par = [];
        $marcas = [];
        foreach ($ids as $k => $v) {
            $marcas[] = ':h' . $k;
            $par['h' . $k] = $v;
        }
        $linhas = Banco::linhas(
            'SELECT h.*, c.nome AS autor FROM feedback_historico h LEFT JOIN contas c ON c.id = h.conta_id
             WHERE h.feedback_id IN (' . implode(',', $marcas) . ') ORDER BY h.id',
            $par
        );
        foreach ($linhas as $h) {
            $mapa[(int) $h['feedback_id']][] = [
                'tipo' => (string) $h['tipo'],
                'de' => $h['de_situacao'],
                'para' => $h['para_situacao'],
                'texto_anterior' => $h['texto_anterior'],
                'comentario' => $h['comentario'],
                'origem' => (string) $h['origem'],
                'autor' => $h['autor'],
                'criado_em' => (string) $h['criado_em'],
            ];
        }
        return $mapa;
    }

    private static function registrar(int $id, string $tipo, ?string $de, ?string $para, ?string $comentario, string $origem, ?int $conta, ?string $textoAnterior = null): void
    {
        Banco::executar(
            'INSERT INTO feedback_historico (feedback_id, tipo, de_situacao, para_situacao, texto_anterior, comentario, origem, conta_id)
             VALUES (:f, :t, :d, :p, :a, :c, :o, :k)',
            ['f' => $id, 't' => $tipo, 'd' => $de, 'p' => $para, 'a' => $textoAnterior,
             'c' => ($comentario ?? '') !== '' ? $comentario : null, 'o' => $origem, 'k' => $conta]
        );
    }

    /**
     * Muda a situação de um feedback e guarda no histórico. Reabrir um resolvido (voltar a
     * `novo` ou `analise`) exige o comentário: é o que diz por que a solução não bastou.
     * Devolve false se o comentário faltou (nada é mudado).
     */
    private static function trocar(int $id, string $de, string $para, string $comentario, string $origem, ?int $conta): bool
    {
        $reabrindo = $de === 'resolvido' && in_array($para, ['novo', 'analise'], true);
        if ($reabrindo && $comentario === '') {
            return false;
        }
        if ($de === $para) {
            return true;
        }
        // A comparação fica no PHP (no MariaDB da Hostinger, comparar o parâmetro com texto fixo
        // no SQL deu "Illegal mix of collations" no Persis).
        $resolvido = $para === 'resolvido' ? 'COALESCE(resolvido_em, NOW())' : 'NULL';
        Banco::executar("UPDATE feedback SET situacao = :s, resolvido_em = $resolvido WHERE id = :i", ['s' => $para, 'i' => $id]);
        self::registrar($id, 'situacao', $de, $para, $comentario, $origem, $conta);
        return true;
    }

    /** GET feedback?situacao=&tipo=: a lista da equipe e a contagem por situação. */
    public static function listar(): void
    {
        $eu = self::equipeOuToken();
        $linhas = self::itens((string) ($_GET['situacao'] ?? ''), (string) ($_GET['tipo'] ?? ''));
        $historico = self::historicos(array_map(static fn (array $l): int => (int) $l['id'], $linhas));
        $itens = array_map(static fn (array $l): array => [
            'id' => (int) $l['id'],
            'meu' => $eu !== null && $l['conta_id'] !== null && (int) $l['conta_id'] === $eu,
            'historico' => $historico[(int) $l['id']] ?? [],
            'numero' => self::numero((int) $l['id']),
            'app' => (string) $l['app'],
            'tipo' => (string) $l['tipo'],
            'situacao' => (string) $l['situacao'],
            'mensagem' => (string) $l['mensagem'],
            'pagina' => $l['pagina'],
            'aparelho' => $l['aparelho'],
            'instalado' => (int) $l['instalado'] === 1,
            'tela' => $l['tela'],
            // pelo token (o Claude), sem nome nem contato de quem mandou, como no .zip
            'autor' => $eu === null ? null : $l['autor'],
            'contato' => $eu === null ? null : $l['contato'],
            'criado_em' => (string) $l['criado_em'],
            'imagens' => array_map(static fn (array $i): array => [
                'papel' => (string) $i['papel'],
                'url' => '/api/v1/feedback/imagens/' . (int) $i['id'],
            ], $l['imagens']),
        ], $linhas);
        $contagem = array_fill_keys(self::SITUACOES, 0);
        foreach (Banco::linhas('SELECT situacao, COUNT(*) AS n FROM feedback GROUP BY situacao') as $l) {
            $contagem[(string) $l['situacao']] = (int) $l['n'];
        }
        Resposta::ok(['itens' => $itens, 'contagem' => $contagem]);
    }

    /**
     * POST feedback/<id> {situacao, comentario?}. Reabrir um resolvido (para `novo` ou
     * `analise`) exige o comentário (`comentario`): fica no histórico do item.
     */
    public static function mudar(int $id): void
    {
        Sessao::exigirCsrf();
        $eu = Conta::exigirEquipe();
        $s = Entrada::texto('situacao', 20);
        if (!in_array($s, self::SITUACOES, true)) {
            Resposta::erro('dados');
        }
        $atual = Banco::valor('SELECT situacao FROM feedback WHERE id = :i', ['i' => $id]);
        if ($atual === null) {
            Resposta::erro('feedback', 404);
        }
        if (!self::trocar($id, (string) $atual, $s, Entrada::texto('comentario', 2000), 'equipe', $eu)) {
            Resposta::erro('comentario');
        }
        Resposta::ok();
    }

    /**
     * POST feedback/lote {ids, acao: novo|analise|arquivado|resolvido|apagar, comentario?}: o que
     * a equipe faz com os marcados. Se algum é um resolvido a reabrir e falta o comentário, nada
     * é feito (`comentario`).
     */
    public static function lote(): void
    {
        Sessao::exigirCsrf();
        $eu = Conta::exigirEquipe();
        $ids = Entrada::json()['ids'] ?? null;
        $acao = Entrada::texto('acao', 20);
        if (!is_array($ids) || $ids === [] || count($ids) > 300 || (!in_array($acao, self::SITUACOES, true) && $acao !== 'apagar')) {
            Resposta::erro('dados');
        }
        $ids = array_values(array_unique(array_map('intval', $ids)));
        $comentario = Entrada::texto('comentario', 2000);
        $marcas = [];
        $par = [];
        foreach ($ids as $k => $v) {
            $marcas[] = ':i' . $k;
            $par['i' . $k] = $v;
        }
        $itens = Banco::linhas('SELECT id, situacao FROM feedback WHERE id IN (' . implode(',', $marcas) . ')', $par);
        if ($acao === 'apagar') {
            foreach ($itens as $it) {
                self::apagarItem((int) $it['id']);
            }
            Resposta::ok(['feitos' => count($itens)]);
        }
        // Confere tudo antes de mexer em qualquer um: ou vai tudo ou nada.
        if ($comentario === '') {
            foreach ($itens as $it) {
                if ((string) $it['situacao'] === 'resolvido' && in_array($acao, ['novo', 'analise'], true)) {
                    Resposta::erro('comentario');
                }
            }
        }
        foreach ($itens as $it) {
            self::trocar((int) $it['id'], (string) $it['situacao'], $acao, $comentario, 'equipe', $eu);
        }
        Resposta::ok(['feitos' => count($itens)]);
    }

    /**
     * POST feedback/<id>/editar {mensagem}: quem mandou o feedback (e entrou com a conta) corrige o
     * texto dele. O texto de antes fica no histórico. Só o dono, e só na equipe (é onde se vê).
     */
    public static function editar(int $id): void
    {
        Sessao::exigirCsrf();
        $eu = Conta::exigirEquipe();
        $mensagem = Entrada::texto('mensagem', 5000);
        if ($mensagem === '') {
            Resposta::erro('vazio');
        }
        $l = Banco::linha('SELECT conta_id, mensagem FROM feedback WHERE id = :i', ['i' => $id]) ?? Resposta::erro('feedback', 404);
        if ($l['conta_id'] === null || (int) $l['conta_id'] !== $eu) {
            Resposta::erro('proibido', 403);
        }
        if (trim((string) $l['mensagem']) !== $mensagem) {
            Banco::executar('UPDATE feedback SET mensagem = :m WHERE id = :i', ['m' => $mensagem, 'i' => $id]);
            self::registrar($id, 'edicao', null, null, null, 'equipe', $eu, (string) $l['mensagem']);
        }
        Resposta::ok();
    }

    /**
     * O Claude administra os feedbacks sem conta (FB-0046 e o pedido do Alcy de 04/12/2026): o cabeçalho
     * `X-Ekfrase-Token` tem de bater com `segredos[token_claude]` (mín. 32 caracteres; sem ele, `desligado`).
     * Cabeçalho próprio: o `Authorization` costuma ser cortado antes do PHP em hospedagem compartilhada.
     * `true` = veio o token certo; `false` = não veio token nenhum (vale a sessão da equipe); token errado = 403.
     */
    private static function peloToken(): bool
    {
        $enviado = (string) ($_SERVER['HTTP_X_EKFRASE_TOKEN'] ?? '');
        if ($enviado === '') {
            return false;
        }
        $esperado = (string) (Segredos::todos()['token_claude'] ?? '');
        if (strlen($esperado) < 32) {
            Resposta::erro('desligado', 503);
        }
        if (!hash_equals($esperado, $enviado)) {
            Resposta::erro('proibido', 403);
        }
        return true;
    }

    /** A equipe (a conta) ou o Claude pelo token (`null`). */
    private static function equipeOuToken(): ?int
    {
        return self::peloToken() ? null : Conta::exigirEquipe();
    }

    /**
     * POST feedback/solucionar {numeros: ["FB-0045"…], situacao?, comentario?}: o Claude muda a situação, sem
     * conta, pelo token (`peloToken`; sem token, 403). Sem `situacao` (ou `resolvido`): só leva `novo` e
     * `analise` a `resolvido` (o arquivado fica). Com `novo`, `analise` ou `arquivado`: leva a ela; reabrir um
     * resolvido exige o `comentario` (senão `comentario`). Responde, por número: a situação nova,
     * `ja_<situação>`, `arquivado` (não resolve arquivado), `comentario` ou `inexistente`.
     */
    public static function solucionar(): void
    {
        if (!self::peloToken()) {
            Resposta::erro('proibido', 403);
        }
        $corpo = Entrada::json();
        $numeros = $corpo['numeros'] ?? null;
        if (!is_array($numeros) || $numeros === [] || count($numeros) > 50) {
            Resposta::erro('dados');
        }
        $alvo = is_string($corpo['situacao'] ?? null) ? (string) $corpo['situacao'] : 'resolvido';
        if (!in_array($alvo, self::SITUACOES, true)) {
            Resposta::erro('dados');
        }
        $comentario = Entrada::texto('comentario', 2000);
        $resultado = [];
        foreach ($numeros as $n) {
            $n = is_string($n) ? strtoupper(trim($n)) : '';
            if (preg_match('/^FB-(\d{1,9})$/', $n, $m) !== 1) {
                Resposta::erro('dados');
            }
            $id = (int) $m[1];
            $atual = Banco::valor('SELECT situacao FROM feedback WHERE id = :i', ['i' => $id]);
            if ($atual === null) {
                $resultado[$n] = 'inexistente';
            } elseif ($atual === $alvo) {
                $resultado[$n] = 'ja_' . $alvo;
            } elseif ($alvo === 'resolvido' && $atual === 'arquivado') {
                $resultado[$n] = 'arquivado';
            } else {
                $resultado[$n] = self::trocar($id, (string) $atual, $alvo, $comentario, 'claude', null) ? $alvo : 'comentario';
            }
        }
        Resposta::ok(['resultado' => $resultado]);
    }

    private static function apagarItem(int $id): void
    {
        $caminhos = array_column(Banco::linhas('SELECT caminho FROM feedback_imagens WHERE feedback_id = :f', ['f' => $id]), 'caminho');
        Banco::executar('DELETE FROM feedback WHERE id = :i', ['i' => $id]);
        foreach ($caminhos as $c) {
            Arquivos::apagarSeSobrou((string) $c, 'feedback_imagens');
        }
    }

    /** POST feedback/<id>/apagar: o item e as imagens dele (do banco e do disco). */
    public static function apagar(int $id): void
    {
        Sessao::exigirCsrf();
        Conta::exigirEquipe();
        self::apagarItem($id);
        Resposta::ok();
    }

    /** GET feedback/imagens/<id>: só a equipe vê os prints. */
    public static function imagem(int $id): void
    {
        self::equipeOuToken();
        $i = Banco::linha('SELECT * FROM feedback_imagens WHERE id = :i', ['i' => $id]) ?? Resposta::erro('arquivo', 404);
        Arquivos::entregar((string) $i['caminho'], (string) $i['mime'], 'fb-' . $id . '.' . pathinfo((string) $i['caminho'], PATHINFO_EXTENSION), true);
    }

    /**
     * GET feedback/exportar?ids=1,2,3: o .zip para entregar ao Claude —
     * feedbacks.md (número, data, app, tipo, situação, tela, aparelho, texto e as
     * imagens pelo nome) e a pasta prints/. Sem nome nem contato de quem mandou.
     */
    public static function exportar(): void
    {
        self::equipeOuToken();
        if (!class_exists(\ZipArchive::class)) {
            Resposta::erro('zip', 500);
        }
        $ids = array_values(array_filter(array_map('intval', explode(',', (string) ($_GET['ids'] ?? '')))));
        $itens = $ids === [] ? [] : array_reverse(self::itens('todos', '', $ids));
        if ($itens === []) {
            Resposta::erro('vazio');
        }
        $historicos = self::historicos(array_map(static fn (array $it): int => (int) $it['id'], $itens));
        $tmp = (string) tempnam(sys_get_temp_dir(), 'fbk');
        $zip = new \ZipArchive();
        if ($zip->open($tmp, \ZipArchive::OVERWRITE) !== true) {
            Resposta::erro('zip', 500);
        }
        $md = "# Feedbacks do Ekfrase\n\n" . date('d/m/Y H:i') . ' · ' . count($itens) . " item(ns). Imagens em `prints/`.\n";
        foreach ($itens as $it) {
            $num = self::numero((int) $it['id']);
            $md .= "\n---\n\n## $num · {$it['app']} · {$it['tipo']} · {$it['situacao']}\n\n";
            $md .= '- **Data:** ' . date('d/m/Y H:i', (int) strtotime((string) $it['criado_em'])) . "\n";
            if (!empty($it['pagina'])) {
                $md .= '- **Tela:** `' . $it['pagina'] . "`\n";
            }
            $aparelho = trim(($it['aparelho'] ?? '') . ((int) $it['instalado'] === 1 ? ' · app instalado' : '') . (!empty($it['tela']) ? ' · janela ' . $it['tela'] : ''), ' ·');
            if ($aparelho !== '') {
                $md .= "- **Aparelho:** $aparelho\n";
            }
            $nomes = [];
            foreach ($it['imagens'] as $n => $img) {
                $disco = Arquivos::pasta() . '/' . $img['caminho'];
                // Semgrep: falso positivo, o caminho foi escrito pela própria ponte (Arquivos::paraDisco) ao guardar o print
                // nosemgrep: php.lang.security.injection.tainted-filename.tainted-filename
                if (!is_file($disco)) {
                    continue;
                }
                $nome = 'prints/' . strtolower($num) . '-' . ($n + 1) . '.' . pathinfo((string) $img['caminho'], PATHINFO_EXTENSION);
                $zip->addFile($disco, $nome);
                $nomes[] = '`' . $nome . '` (' . $img['papel'] . ')';
            }
            if ($nomes !== []) {
                $md .= '- **Imagens:** ' . implode(', ', $nomes) . "\n";
            }
            $md .= "\n" . trim((string) $it['mensagem']) . "\n";
            // O que a equipe escreveu ao reabrir (ou ao resolver) diz o que faltou: vai junto.
            foreach ($historicos[(int) $it['id']] ?? [] as $h) {
                if ($h['tipo'] === 'situacao' && $h['comentario'] !== null) {
                    $quando = date('d/m/Y H:i', (int) strtotime($h['criado_em']));
                    $md .= "\n> **" . $h['para'] . ' (' . $quando . ')' . ($h['origem'] === 'claude' ? ', pelo Claude' : '') . ':** '
                        . str_replace("\n", "\n> ", trim((string) $h['comentario'])) . "\n";
                }
            }
        }
        $zip->addFromString('feedbacks.md', $md);
        $zip->close();
        session_write_close();
        header('Content-Type: application/zip');
        header('Content-Length: ' . (int) filesize($tmp));
        header('Content-Disposition: attachment; filename="feedbacks-ekfrase-' . date('Y-m-d') . '.zip"');
        header('Cache-Control: no-store');
        readfile($tmp);
        @unlink($tmp);
        exit;
    }
}
