<?php
// SPDX-License-Identifier: AGPL-3.0-or-later
declare(strict_types=1);

namespace Ekfrase\Ponte;

use RuntimeException;

/**
 * Arquivos enviados (PDF, áudio, vídeo, slides, imagens…), no modelo do
 * Uníssono, com quatro diferenças pensadas para o Vernákula:
 *
 * 1. Ficam FORA da pasta pública (`segredos['arquivos']`; padrão
 *    `ponte/armazenamento/arquivos`, que na Hostinger fica fora do public_html).
 *    Só esta classe entrega, depois de conferir quem pede.
 * 2. O nome no disco é o sha256 do conteúdo: o mesmo conteúdo enviado duas
 *    vezes ocupa o disco uma vez só. Cada envio, porém, é uma linha própria,
 *    com o nome que a pessoa deu ("Homework.pdf" não vira "Plano de Aula.pdf").
 * 3. Entrega com "Range" (pedaços): o player pode pular para o meio de um áudio
 *    ou vídeo, e o Safari do iPhone exige isso para tocar.
 * 4. Fotos são regravadas: some o EXIF (inclusive a localização do GPS do
 *    celular) e o lado maior fica em até 2560 px.
 *
 * O tipo é conferido pelo CONTEÚDO (finfo), não só pela extensão. SVG, HTML e
 * PHP nunca entram (podem carregar código).
 */
final class Arquivos
{
    /** extensão => [grupo, tipos MIME aceitos pelo conteúdo] */
    private const TIPOS = [
        'pdf' => ['documento', ['application/pdf']],
        'doc' => ['documento', ['application/msword', 'application/octet-stream', 'application/CDFV2']],
        'docx' => ['documento', ['application/vnd.openxmlformats-officedocument.wordprocessingml.document', 'application/zip', 'application/octet-stream']],
        'odt' => ['documento', ['application/vnd.oasis.opendocument.text', 'application/zip']],
        'ppt' => ['apresentacao', ['application/vnd.ms-powerpoint', 'application/octet-stream', 'application/CDFV2']],
        'pptx' => ['apresentacao', ['application/vnd.openxmlformats-officedocument.presentationml.presentation', 'application/zip', 'application/octet-stream']],
        'odp' => ['apresentacao', ['application/vnd.oasis.opendocument.presentation', 'application/zip']],
        'xlsx' => ['planilha', ['application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'application/zip', 'application/octet-stream']],
        'ods' => ['planilha', ['application/vnd.oasis.opendocument.spreadsheet', 'application/zip']],
        'csv' => ['planilha', ['text/csv', 'text/plain', 'application/csv']],
        'txt' => ['documento', ['text/plain']],
        'mp3' => ['audio', ['audio/mpeg', 'audio/mp3', 'application/octet-stream']],
        'm4a' => ['audio', ['audio/mp4', 'audio/x-m4a', 'audio/aac', 'video/mp4', 'application/octet-stream']],
        'wav' => ['audio', ['audio/wav', 'audio/x-wav', 'audio/wave', 'audio/vnd.wave']],
        'ogg' => ['audio', ['audio/ogg', 'application/ogg', 'video/ogg']],
        'opus' => ['audio', ['audio/ogg', 'audio/opus', 'application/ogg']],
        'mp4' => ['video', ['video/mp4', 'application/octet-stream']],
        'webm' => ['video', ['video/webm', 'audio/webm']],
        'jpg' => ['imagem', ['image/jpeg']],
        'jpeg' => ['imagem', ['image/jpeg']],
        'png' => ['imagem', ['image/png']],
        'webp' => ['imagem', ['image/webp']],
        'gif' => ['imagem', ['image/gif']],
        'zip' => ['outro', ['application/zip', 'application/x-zip-compressed']],
    ];

    /** O tipo que o navegador recebe (alguns servidores trocam; o iPhone é exigente). */
    private const MIME_ENTREGA = [
        'pdf' => 'application/pdf', 'doc' => 'application/msword',
        'docx' => 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        'odt' => 'application/vnd.oasis.opendocument.text', 'ppt' => 'application/vnd.ms-powerpoint',
        'pptx' => 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
        'odp' => 'application/vnd.oasis.opendocument.presentation',
        'xlsx' => 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        'ods' => 'application/vnd.oasis.opendocument.spreadsheet', 'csv' => 'text/csv; charset=utf-8',
        'txt' => 'text/plain; charset=utf-8', 'mp3' => 'audio/mpeg', 'm4a' => 'audio/mp4', 'wav' => 'audio/wav',
        'ogg' => 'audio/ogg', 'opus' => 'audio/ogg', 'mp4' => 'video/mp4', 'webm' => 'video/webm',
        'jpg' => 'image/jpeg', 'jpeg' => 'image/jpeg', 'png' => 'image/png', 'webp' => 'image/webp',
        'gif' => 'image/gif', 'zip' => 'application/zip',
    ];

    /** Abrem dentro do navegador; o resto é baixado. */
    private const NO_NAVEGADOR = ['documento', 'audio', 'video', 'imagem'];

    /** Quem pode ENVIAR (por enquanto: equipe; envio de aluno virá com as atividades). */
    private const PAPEIS_ENVIO = ['admin', 'coord_geral', 'coordenacao', 'docente'];

    private const LADO_MAXIMO = 2560;

    public static function pasta(): string
    {
        $p = (string) (Segredos::todos()['arquivos'] ?? '');
        return rtrim($p !== '' ? $p : dirname(__DIR__) . '/armazenamento/arquivos', '/\\');
    }

    /** Limite por arquivo, em bytes: o menor entre o do PHP e o dos segredos (padrão 100 MB). */
    public static function limite(): int
    {
        $bytes = static function (string $v): int {
            $v = trim($v);
            if ($v === '' || $v === '-1' || $v === '0') {
                return PHP_INT_MAX;
            }
            $n = (float) $v;
            $u = strtolower(substr($v, -1));
            $mult = ['g' => 1024 ** 3, 'm' => 1024 ** 2, 'k' => 1024][$u] ?? 1;
            return (int) ($n * $mult);
        };
        $proprio = (int) (Segredos::todos()['arquivo_max_mb'] ?? 100) * 1024 * 1024;
        return min($bytes((string) ini_get('upload_max_filesize')), $bytes((string) ini_get('post_max_size')), $proprio);
    }

    /** POST arquivos (multipart: `arquivo` + `organizacao`). */
    public static function enviar(): void
    {
        Sessao::exigirCsrf();
        $conta = Sessao::contaId() ?? Resposta::erro('login', 401);
        $org = (int) ($_POST['organizacao'] ?? 0);
        $papeis = array_column(
            Banco::linhas('SELECT papel FROM membros WHERE conta_id = :c AND organizacao_id = :o', ['c' => $conta, 'o' => $org]),
            'papel'
        );
        if (!array_intersect($papeis, self::PAPEIS_ENVIO)) {
            Resposta::erro('proibido', 403);
        }

        $up = $_FILES['arquivo'] ?? null;
        if (!is_array($up) || is_array($up['name'] ?? null)) {
            Resposta::erro('vazio');
        }
        $erro = (int) ($up['error'] ?? UPLOAD_ERR_NO_FILE);
        if ($erro === UPLOAD_ERR_INI_SIZE || $erro === UPLOAD_ERR_FORM_SIZE || (int) ($up['size'] ?? 0) > self::limite()) {
            Resposta::erro('grande', 413, ['limite_mb' => intdiv(self::limite(), 1024 * 1024)]);
        }
        if ($erro !== UPLOAD_ERR_OK || !is_uploaded_file((string) $up['tmp_name'])) {
            Resposta::erro($erro === UPLOAD_ERR_NO_FILE ? 'vazio' : 'envio');
        }

        try {
            $linha = self::guardar((string) $up['tmp_name'], (string) $up['name'], $org, $conta);
        } catch (RuntimeException $e) {
            Resposta::erro($e->getMessage());
        }
        Resposta::ok(['arquivo' => self::publico($linha)]);
    }

    /**
     * Confere, regrava (imagem) e guarda; devolve a linha da tabela.
     * Lança RuntimeException com o CÓDIGO do erro ('tipo', 'disco').
     */
    public static function guardar(string $tmp, string $nomeOriginal, int $org, int $conta): array
    {
        $nome = trim(basename(str_replace('\\', '/', $nomeOriginal)));
        $nome = mb_substr($nome !== '' ? $nome : 'arquivo', 0, 255);
        $ext = strtolower(pathinfo($nome, PATHINFO_EXTENSION));
        $tipo = self::TIPOS[$ext] ?? null;
        if ($tipo === null) {
            throw new RuntimeException('tipo');
        }
        [$grupo, $aceitos] = $tipo;

        $mimeReal = 'application/octet-stream';
        if (function_exists('finfo_open')) {
            $fi = finfo_open(FILEINFO_MIME_TYPE);
            $mimeReal = (string) finfo_file($fi, $tmp);
            finfo_close($fi);
        }
        if (!in_array($mimeReal, $aceitos, true)) {
            // Um .pdf que por dentro é texto (ou script) continua sendo texto: recusa.
            throw new RuntimeException('tipo');
        }
        if ($grupo === 'imagem') {
            if (@getimagesize($tmp) === false) {
                throw new RuntimeException('tipo');
            }
            self::limparImagem($tmp, $ext);
        }

        $hash = (string) hash_file('sha256', $tmp);
        $relativo = substr($hash, 0, 2) . '/' . $hash . '.' . $ext;
        $destino = self::pasta() . '/' . $relativo;
        if (!is_file($destino)) {
            if (!is_dir(dirname($destino)) && !@mkdir(dirname($destino), 0755, true)) {
                error_log('[ekfrase-ponte] não consegui criar ' . dirname($destino));
                throw new RuntimeException('disco');
            }
            // move_uploaded_file só vale para upload de verdade; o copy cobre a imagem regravada.
            if (!@move_uploaded_file($tmp, $destino) && !@copy($tmp, $destino)) {
                throw new RuntimeException('disco');
            }
            @chmod($destino, 0644);
        }
        // Cada envio é um registro com o seu nome; o disco já tem o conteúdo uma vez só.
        Banco::executar(
            'INSERT INTO arquivos (organizacao_id, sha256, caminho, nome_original, mime, grupo, tamanho, enviado_por)
             VALUES (:o, :h, :c, :n, :m, :g, :t, :p)',
            ['o' => $org, 'h' => $hash, 'c' => $relativo, 'n' => $nome, 'm' => self::MIME_ENTREGA[$ext] ?? $mimeReal,
             'g' => $grupo, 't' => (int) filesize($destino), 'p' => $conta]
        );
        $id = (int) Banco::pdo()->lastInsertId();
        return (array) Banco::linha('SELECT * FROM arquivos WHERE id = :id', ['id' => $id]);
    }

    /** Regrava a imagem com o GD: tira o EXIF (GPS!), aplica a rotação do celular e limita o tamanho. */
    public static function limparImagem(string $tmp, string $ext): void
    {
        if ($ext === 'gif' || !function_exists('imagecreatefromstring')) {
            return; // GIF pode ser animado; não carrega GPS.
        }
        $img = @imagecreatefromstring((string) file_get_contents($tmp));
        if ($img === false) {
            throw new RuntimeException('tipo');
        }
        if (($ext === 'jpg' || $ext === 'jpeg') && function_exists('exif_read_data')) {
            $exif = @exif_read_data($tmp);
            $graus = [3 => 180, 6 => -90, 8 => 90][(int) ($exif['Orientation'] ?? 1)] ?? 0;
            if ($graus !== 0) {
                $girada = imagerotate($img, $graus, 0);
                if ($girada !== false) {
                    $img = $girada;
                }
            }
        }
        $l = imagesx($img);
        $a = imagesy($img);
        $maior = max($l, $a);
        if ($maior > self::LADO_MAXIMO) {
            $f = self::LADO_MAXIMO / $maior;
            $nova = imagescale($img, (int) round($l * $f), (int) round($a * $f), IMG_BICUBIC);
            if ($nova !== false) {
                $img = $nova;
            }
        }
        $ok = match ($ext) {
            'png' => (imagesavealpha($img, true) && imagepng($img, $tmp, 6)),
            'webp' => function_exists('imagewebp') && imagewebp($img, $tmp, 85),
            default => imagejpeg($img, $tmp, 85),
        };
        if (!$ok) {
            throw new RuntimeException('tipo');
        }
    }

    /**
     * Grava um arquivo já conferido no disco, pelo sha256 do conteúdo, numa subpasta
     * (`documentos/`, `feedback/`…). O mesmo conteúdo ocupa o disco uma vez só.
     * Devolve [hash, caminho relativo, tamanho]. Lança RuntimeException('disco').
     *
     * @return array{0: string, 1: string, 2: int}
     */
    public static function paraDisco(string $tmp, string $ext, string $subpasta): array
    {
        $hash = (string) hash_file('sha256', $tmp);
        $relativo = $subpasta . '/' . substr($hash, 0, 2) . '/' . $hash . '.' . $ext;
        $destino = self::pasta() . '/' . $relativo;
        if (!is_file($destino)) {
            if (!is_dir(dirname($destino)) && !@mkdir(dirname($destino), 0755, true)) {
                error_log('[ekfrase-ponte] não consegui criar ' . dirname($destino));
                throw new RuntimeException('disco');
            }
            if (!@move_uploaded_file($tmp, $destino) && !@copy($tmp, $destino)) {
                throw new RuntimeException('disco');
            }
            @chmod($destino, 0644);
        }
        return [$hash, $relativo, (int) filesize($destino)];
    }

    /** O tipo pelo CONTEÚDO (finfo); sem a extensão no servidor, "application/octet-stream". */
    public static function mimeReal(string $tmp): string
    {
        if (!function_exists('finfo_open')) {
            return 'application/octet-stream';
        }
        $fi = finfo_open(FILEINFO_MIME_TYPE);
        $m = (string) finfo_file($fi, $tmp);
        finfo_close($fi);
        return $m;
    }

    /** Entrega um arquivo pequeno inteiro (sem Range): prints do feedback, documentos. */
    public static function entregar(string $relativo, string $mime, string $nome, bool $noNavegador): never
    {
        $caminho = self::pasta() . '/' . $relativo;
        if (!is_file($caminho)) {
            Resposta::erro('arquivo', 404);
        }
        session_write_close();
        $ascii = preg_replace('/[^A-Za-z0-9._-]+/', '_', $nome) ?: 'arquivo';
        http_response_code(200);
        header('Content-Type: ' . $mime);
        header('Content-Length: ' . (int) filesize($caminho));
        header('Content-Disposition: ' . ($noNavegador ? 'inline' : 'attachment') . "; filename=\"$ascii\"; filename*=UTF-8''" . rawurlencode($nome));
        header('X-Content-Type-Options: nosniff');
        header('Cache-Control: private, no-store');
        readfile($caminho);
        exit;
    }

    /** Apaga do disco se nenhuma linha de `tabela` usa mais o caminho. */
    public static function apagarSeSobrou(string $relativo, string $tabela): void
    {
        if (!in_array($tabela, ['documentos', 'feedback_imagens'], true)) {
            return;
        }
        if (Banco::valor("SELECT 1 FROM $tabela WHERE caminho = :c LIMIT 1", ['c' => $relativo]) === null) {
            @unlink(self::pasta() . '/' . $relativo);
        }
    }

    /** O que o app vê de um arquivo. */
    public static function publico(array $l): array
    {
        return [
            'id' => (int) $l['id'],
            'nome' => (string) $l['nome_original'],
            'mime' => (string) $l['mime'],
            'grupo' => (string) $l['grupo'],
            'tamanho' => (int) $l['tamanho'],
            'url' => '/api/v1/arquivos/' . (int) $l['id'],
        ];
    }

    /**
     * GET arquivos/<id>: entrega a quem é membro da organização dona do
     * arquivo. (Quando houver turmas, a regra fica mais fina: o aluno vê o
     * que está ligado às turmas dele.)
     */
    public static function baixar(int $id): void
    {
        $conta = Sessao::contaId() ?? Resposta::erro('login', 401);
        $a = Banco::linha('SELECT * FROM arquivos WHERE id = :id', ['id' => $id]);
        // Arquivo de outra organização responde igual a inexistente: não revela que existe.
        $membro = $a !== null && Banco::valor(
            'SELECT 1 FROM membros WHERE conta_id = :c AND organizacao_id = :o LIMIT 1',
            ['c' => $conta, 'o' => (int) $a['organizacao_id']]
        ) !== null;
        $caminho = $a === null ? '' : self::pasta() . '/' . $a['caminho'];
        if (!$membro || !is_file($caminho)) {
            Resposta::erro('arquivo', 404);
        }
        // A sessão não precisa ficar presa enquanto um vídeo grande desce.
        session_write_close();

        $tamanho = (int) filesize($caminho);
        $inicio = 0;
        $fim = $tamanho - 1;
        $parcial = false;
        $range = (string) ($_SERVER['HTTP_RANGE'] ?? '');
        if ($range !== '' && preg_match('/^bytes=(\d*)-(\d*)$/', trim($range), $m) === 1 && ($m[1] !== '' || $m[2] !== '')) {
            if ($m[1] === '') {
                $inicio = max(0, $tamanho - (int) $m[2]); // "bytes=-500": os últimos 500
            } else {
                $inicio = (int) $m[1];
                if ($m[2] !== '') {
                    $fim = min($fim, (int) $m[2]);
                }
            }
            if ($inicio > $fim || $inicio >= $tamanho) {
                http_response_code(416);
                header("Content-Range: bytes */$tamanho");
                exit;
            }
            $parcial = true;
        }

        $nome = (string) $a['nome_original'];
        $ascii = preg_replace('/[^A-Za-z0-9._-]+/', '_', $nome) ?: 'arquivo';
        $modo = in_array((string) $a['grupo'], self::NO_NAVEGADOR, true) ? 'inline' : 'attachment';
        http_response_code($parcial ? 206 : 200);
        header('Content-Type: ' . $a['mime']);
        header('Content-Length: ' . ($fim - $inicio + 1));
        header('Accept-Ranges: bytes');
        if ($parcial) {
            header("Content-Range: bytes $inicio-$fim/$tamanho");
        }
        header("Content-Disposition: $modo; filename=\"$ascii\"; filename*=UTF-8''" . rawurlencode($nome));
        header('X-Content-Type-Options: nosniff');
        // O conteúdo de um id nunca muda (o nome no disco é o hash): pode guardar, mas só neste navegador.
        header('Cache-Control: private, max-age=604800');

        $f = fopen($caminho, 'rb');
        if ($f === false) {
            exit;
        }
        fseek($f, $inicio);
        $falta = $fim - $inicio + 1;
        while ($falta > 0 && !feof($f)) {
            $pedaco = fread($f, (int) min(1 << 16, $falta));
            if ($pedaco === false) {
                break;
            }
            echo $pedaco;
            $falta -= strlen($pedaco);
            flush();
        }
        fclose($f);
        exit;
    }
}
