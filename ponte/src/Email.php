<?php
// SPDX-License-Identifier: AGPL-3.0-or-later
declare(strict_types=1);

namespace Ekfrase\Ponte;

/**
 * E-mail da ponte: o envio SMTP (vindo do Persis, src/Core/Email.php, do mesmo
 * autor) e o modelo com a cara de cada app.
 *
 * Sem biblioteca: o diálogo SMTP é curto (EHLO, AUTH, MAIL, RCPT, DATA).
 * SSL direto (465, o da Hostinger) ou STARTTLS (587). Configuração na seção
 * `email` do arquivo de segredos. No computador e nos testes, `email_pasta`
 * troca o envio por um arquivo .eml (e uma prévia .html) numa pasta.
 */
final class Email
{
    private ?string $ultimaResposta = null;

    /** Há para onde mandar? (servidor de verdade ou a pasta de dev) */
    public static function ligado(): bool
    {
        return self::pasta() !== null || self::configurado();
    }

    private static function configurado(): bool
    {
        $c = Segredos::todos()['email'] ?? null;
        if (!is_array($c)) {
            return false;
        }
        foreach (['host', 'usuario', 'senha'] as $k) {
            $v = (string) ($c[$k] ?? '');
            if ($v === '' || $v === 'COLE_AQUI') {
                return false;
            }
        }
        return true;
    }

    private static function pasta(): ?string
    {
        $p = Segredos::todos()['email_pasta'] ?? null;
        return is_string($p) && $p !== '' ? $p : null;
    }

    /** Endereço público do site (para links e logos): o do segredo, nunca o do pedido. */
    public static function site(): string
    {
        return rtrim((string) (Segredos::todos()['site'] ?? 'https://ekfrase.com'), '/');
    }

    /**
     * O nome deste servidor no que a pessoa assina (identidade §17): a origem do `site`, em minúsculas e sem a porta de
     * sempre. Vem do segredo, nunca do `Host`: quem repassa o desafio de um servidor ao outro escolhe esse cabeçalho.
     */
    public static function nomeDoServidor(): string
    {
        $u = parse_url(self::site());
        if (!is_array($u) || !isset($u['scheme'], $u['host'])) {
            return self::site();
        }
        $esquema = strtolower($u['scheme']);
        $deSempre = ['https' => 443, 'http' => 80][$esquema] ?? null;
        $porta = isset($u['port']) && $u['port'] !== $deSempre ? ':' . $u['port'] : '';
        return $esquema . '://' . strtolower($u['host']) . $porta;
    }

    /** Manda agora. Nunca lança: devolve se deu certo (o erro vai para o log). */
    public static function enviar(string $para, string $nome, string $assunto, string $texto, string $html): bool
    {
        if (filter_var($para, FILTER_VALIDATE_EMAIL) === false) {
            return false;
        }
        $pasta = self::pasta();
        if ($pasta !== null) {
            return self::gravarNaPasta($pasta, $para, $nome, $assunto, $texto, $html);
        }
        if (!self::configurado()) {
            return false;
        }
        $c = Segredos::todos()['email'];
        $de = (string) ($c['remetente'] ?? $c['usuario']);
        try {
            $r = (new self())->sessao($c, $de, $nome, $para, $assunto, $texto, $html);
            if ($r !== null) {
                error_log('[ponte] e-mail para ' . $para . ' falhou: ' . $r);
                return false;
            }
            return true;
        } catch (\Throwable $e) {
            error_log('[ponte] e-mail para ' . $para . ' falhou: ' . $e->getMessage());
            return false;
        }
    }

    private static function gravarNaPasta(string $pasta, string $para, string $nome, string $assunto, string $texto, string $html): bool
    {
        if (!is_dir($pasta) && !mkdir($pasta, 0700, true) && !is_dir($pasta)) {
            return false;
        }
        $base = $pasta . '/' . date('Ymd-His') . '-' . sprintf('%06d', (int) (fmod(microtime(true), 1) * 1e6)) . '-' . bin2hex(random_bytes(2));
        $msg = self::montar('nao-responda@ekfrase.local', $nome, $para, $assunto, $texto, $html);
        // A prévia .html é para o Alcy abrir no navegador e ver o e-mail como chega.
        return file_put_contents($base . '.eml', $msg) !== false && file_put_contents($base . '.html', $html) !== false;
    }

    /** Um diálogo SMTP completo. Devolve null se deu certo, ou o erro. */
    private function sessao(array $c, string $de, string $nome, string $para, string $assunto, string $texto, string $html): ?string
    {
        $host = (string) $c['host'];
        $porta = (int) ($c['porta'] ?? 465);
        $seg = strtolower((string) ($c['seguranca'] ?? ($porta === 465 ? 'ssl' : 'tls')));
        $ctx = stream_context_create(['ssl' => ['verify_peer' => true, 'verify_peer_name' => true, 'peer_name' => $host, 'SNI_enabled' => true]]);
        $sock = @stream_socket_client(($seg === 'ssl' ? 'ssl://' : 'tcp://') . $host . ':' . $porta, $errno, $errstr, 15, STREAM_CLIENT_CONNECT, $ctx);
        if ($sock === false) {
            return "não conectou em $host:$porta ($errstr)";
        }
        stream_set_timeout($sock, 20);
        try {
            $eu = (string) (parse_url(self::site(), PHP_URL_HOST) ?: 'ekfrase.com');
            if (!$this->espera($sock, [220]) || !$this->comando($sock, 'EHLO ' . $eu, [250])) {
                return 'EHLO: ' . $this->ultimaResposta;
            }
            if ($seg === 'tls') {
                if (!$this->comando($sock, 'STARTTLS', [220]) || !@stream_socket_enable_crypto($sock, true, STREAM_CRYPTO_METHOD_TLS_CLIENT) || !$this->comando($sock, 'EHLO ' . $eu, [250])) {
                    return 'STARTTLS: ' . $this->ultimaResposta;
                }
            }
            if (
                !$this->comando($sock, 'AUTH LOGIN', [334])
                || !$this->comando($sock, base64_encode((string) $c['usuario']), [334])
                || !$this->comando($sock, base64_encode((string) $c['senha']), [235])
            ) {
                return 'login recusado: ' . $this->ultimaResposta;
            }
            if (!$this->comando($sock, 'MAIL FROM:<' . $de . '>', [250]) || !$this->comando($sock, 'RCPT TO:<' . $para . '>', [250, 251]) || !$this->comando($sock, 'DATA', [354])) {
                return 'envelope: ' . $this->ultimaResposta;
            }
            $msg = self::montar($de, $nome, $para, $assunto, $texto, $html);
            // Ponto no começo de linha encerra a mensagem no SMTP: dobra-se.
            fwrite($sock, (preg_replace('/^\./m', '..', $msg) ?? $msg) . "\r\n.\r\n");
            if (!$this->espera($sock, [250])) {
                return 'mensagem recusada: ' . $this->ultimaResposta;
            }
            $this->comando($sock, 'QUIT', [221]);
            return null;
        } finally {
            fclose($sock);
        }
    }

    private function comando($sock, string $linha, array $esperados): bool
    {
        fwrite($sock, $linha . "\r\n");
        return $this->espera($sock, $esperados);
    }

    /** Lê uma resposta (que pode ter várias linhas: "250-..." até "250 ..."). */
    private function espera($sock, array $esperados): bool
    {
        $resposta = '';
        while (($linha = fgets($sock, 1024)) !== false) {
            $resposta .= $linha;
            if (strlen($linha) < 4 || $linha[3] === ' ') {
                break;
            }
        }
        $this->ultimaResposta = trim($resposta);
        return in_array((int) substr($resposta, 0, 3), $esperados, true);
    }

    /** Cabeçalhos + corpo MIME (texto e HTML), em UTF-8. */
    public static function montar(string $de, string $nome, string $para, string $assunto, string $texto, string $html): string
    {
        $dominio = substr((string) strrchr($de, '@'), 1) ?: 'ekfrase.com';
        $limite = 'ekfrase-' . bin2hex(random_bytes(12));
        $cab = [
            'Date: ' . date('r'),
            'From: ' . self::cabecalho($nome) . ' <' . $de . '>',
            'To: <' . $para . '>',
            'Subject: ' . self::cabecalho($assunto),
            'Message-ID: <' . bin2hex(random_bytes(16)) . '@' . $dominio . '>',
            'MIME-Version: 1.0',
            'Auto-Submitted: auto-generated',
            'Content-Type: multipart/alternative; boundary="' . $limite . '"',
        ];
        return implode("\r\n", $cab) . "\r\n\r\n"
            . "--{$limite}\r\nContent-Type: text/plain; charset=UTF-8\r\nContent-Transfer-Encoding: base64\r\n\r\n" . chunk_split(base64_encode($texto), 76, "\r\n")
            . "--{$limite}\r\nContent-Type: text/html; charset=UTF-8\r\nContent-Transfer-Encoding: base64\r\n\r\n" . chunk_split(base64_encode($html), 76, "\r\n")
            . "--{$limite}--";
    }

    /** Cabeçalho com acento: =?UTF-8?B?...?= (só quando precisa). */
    private static function cabecalho(string $s): string
    {
        $s = str_replace(["\r", "\n"], ' ', $s);
        return preg_match('/[^\x20-\x7E]/', $s) ? '=?UTF-8?B?' . base64_encode($s) . '?=' : $s;
    }
}

/**
 * Uma mensagem pronta: os textos vêm de `locales/<idioma>/emails.json`
 * (editáveis no Editor de Textos) e a cara vem de `temas-email/<app>.json`
 * (as mesmas cores do app). Moldura quadrada com borda de 2 px e faixa no topo,
 * como no Guia de Arte; tudo com estilo na linha, que é o que os leitores de
 * e-mail respeitam.
 */
final class Mensagem
{
    /** O tema do app (ou o do Ekfrase, para app desconhecido). */
    public static function tema(string $app): array
    {
        $app = preg_match('/^[a-z0-9-]{1,40}$/', $app) === 1 ? $app : 'ekfrase';
        $dir = Caminhos::temasEmail();
        $f = is_file("$dir/$app.json") ? "$dir/$app.json" : "$dir/ekfrase.json";
        $t = json_decode((string) file_get_contents($f), true);
        $t['id'] = basename($f, '.json');
        return $t;
    }

    /**
     * Monta e manda. `$tipo` é o prefixo das chaves em emails.json
     * (redefinir, senha_trocada…); `$p` são os {parametros} dos textos.
     * Cada tipo tem: assunto, titulo, paragrafos (lista de chaves), botao e link (opcionais).
     */
    public static function mandar(string $para, string $app, string $idioma, string $tipo, array $p, array $paragrafos, ?string $link = null): bool
    {
        $tema = self::tema($app);
        $p += ['app' => (string) $tema['nome_curto']];
        $tx = static fn (string $chave): string => Idiomas::texto($idioma, 'emails', $chave, $p);
        $assunto = $tx("$tipo.assunto");
        $titulo = $tx("$tipo.titulo");
        $corpo = array_map(static fn (string $k): string => $tx($k), $paragrafos);
        $botao = $link !== null ? $tx("$tipo.botao") : null;
        // FB-0007: o e-mail do próprio Ekfrase (ou de app sem tema) não diz "o Ekfrase faz parte do Ekfrase"
        $rodape = [$tx('rodape.automatico'), $tx($tema['id'] === 'ekfrase' ? 'rodape.ekfrase' : 'rodape.familia')];

        $texto = $titulo . "\n\n" . implode("\n\n", $corpo)
            . ($link !== null ? "\n\n" . $botao . ":\n" . $link : '')
            . "\n\n-- \n" . implode("\n", $rodape);
        return Email::enviar($para, (string) $tema['nome'], $assunto, $texto, self::html($tema, $idioma, $titulo, $corpo, $botao, $link, $rodape));
    }

    private static function html(array $tema, string $idioma, string $titulo, array $corpo, ?string $botao, ?string $link, array $rodape): string
    {
        $e = static fn (string $s): string => htmlspecialchars($s, ENT_QUOTES, 'UTF-8');
        $c = $tema['cores'];
        $n = $tema['cores_escuras'] ?? [];
        $site = Email::site();
        $serifa = "'Cormorant Garamond',Georgia,'Times New Roman',serif";
        $texto = "'Atkinson Hyperlegible Next','Segoe UI',Arial,sans-serif";

        $ps = '';
        foreach ($corpo as $par) {
            $ps .= '<p class="ek-tinta" style="margin:0 0 14px;font-size:16px;line-height:1.55;color:' . $c['tinta'] . '">' . nl2br($e($par)) . '</p>';
        }
        $btn = '';
        if ($botao !== null && $link !== null) {
            // Botão quadrado com a "sombra pixel" do Guia de Arte (borda + deslocamento).
            $btn = '<table role="presentation" cellspacing="0" cellpadding="0" style="margin:22px 0 10px"><tr><td class="ek-botao" style="background:' . $c['destaque'] . ';border:2px solid ' . $c['borda'] . ';box-shadow:4px 4px 0 ' . $c['borda'] . '">'
                . '<a class="ek-botao-texto" href="' . $e($link) . '" style="display:inline-block;padding:12px 22px;font-family:' . $texto . ';font-size:16px;font-weight:700;color:' . $c['destaque_texto'] . ';text-decoration:none">' . $e($botao) . '</a></td></tr></table>'
                . '<p class="ek-suave" style="margin:0 0 14px;font-size:12px;line-height:1.4;color:' . $c['tinta_suave'] . ';word-break:break-all">' . $e($link) . '</p>';
        }
        // Leitores que entendem o modo escuro (Apple Mail, alguns celulares) trocam para as cores escuras do app.
        $escuro = $n === [] ? '' : '<style>@media (prefers-color-scheme: dark){'
            . '.ek-fundo{background:' . $n['fundo'] . '!important}'
            . '.ek-papel{background:' . $n['papel'] . '!important;border-color:' . $n['borda'] . '!important}'
            . '.ek-tinta{color:' . $n['tinta'] . '!important}'
            . '.ek-suave{color:' . $n['tinta_suave'] . '!important}'
            . '.ek-botao{background:' . $n['destaque'] . '!important;border-color:' . $n['borda'] . '!important}'
            . '.ek-botao-texto{color:' . $n['destaque_texto'] . '!important}}</style>';

        return '<!DOCTYPE html><html lang="' . $e($idioma) . '"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width">'
            . '<meta name="color-scheme" content="light dark"><meta name="supported-color-schemes" content="light dark"><title>' . $e($titulo) . '</title>' . $escuro . '</head>'
            . '<body class="ek-fundo" style="margin:0;padding:24px 12px;background:' . $c['fundo'] . ';font-family:' . $texto . '">'
            . '<table role="presentation" width="100%" cellspacing="0" cellpadding="0"><tr><td align="center">'
            . '<table role="presentation" class="ek-papel" width="100%" cellspacing="0" cellpadding="0" style="max-width:560px;background:' . $c['papel'] . ';border:2px solid ' . $c['borda'] . ';box-shadow:6px 6px 0 rgba(0,0,0,.18)">'
            . '<tr><td style="background:' . $c['topo'] . ';border-bottom:4px solid ' . $c['filete'] . ';padding:14px 22px">'
            . '<img src="' . $e($site . '/' . $tema['logo']) . '" width="40" height="40" alt="" style="vertical-align:middle;image-rendering:pixelated;border:0">'
            . '<span style="vertical-align:middle;margin-left:10px;font-family:' . $serifa . ';font-size:24px;font-weight:700;color:' . $c['topo_texto'] . '">' . $e((string) $tema['nome_curto']) . '</span></td></tr>'
            . '<tr><td style="padding:26px 26px 16px">'
            . '<h1 class="ek-tinta" style="margin:0 0 16px;font-family:' . $serifa . ';font-size:26px;line-height:1.2;color:' . $c['tinta'] . '">' . $e($titulo) . '</h1>'
            . $ps . $btn
            . '</td></tr><tr><td class="ek-suave" style="padding:14px 26px 20px;border-top:2px solid ' . $c['borda'] . ';font-size:12px;line-height:1.5;color:' . $c['tinta_suave'] . '">'
            . implode('<br>', array_map($e, $rodape))
            . '</td></tr></table></td></tr></table></body></html>';
    }
}

/**
 * Os textos da ponte: os mesmos arquivos de idioma dos apps (locales/), para que
 * o Alcy edite os e-mails no Editor de Textos como edita qualquer tela.
 */
final class Idiomas
{
    private static array $cache = [];

    public static function existe(string $idioma): bool
    {
        return preg_match('/^[a-zA-Z-]{2,16}$/', $idioma) === 1 && is_dir(Caminhos::locales() . '/' . $idioma);
    }

    /** O texto no idioma pedido; falta nele, vale o português; falta em tudo, a própria chave. */
    public static function texto(string $idioma, string $arquivo, string $chave, array $p = []): string
    {
        $idioma = self::existe($idioma) ? $idioma : 'pt-BR';
        $s = self::arquivo($idioma, $arquivo)[$chave] ?? self::arquivo('pt-BR', $arquivo)[$chave] ?? "$arquivo.$chave";
        return (string) preg_replace_callback('/\{(\w+)\}/', static fn (array $m): string => array_key_exists($m[1], $p) ? (string) $p[$m[1]] : $m[0], (string) $s);
    }

    private static function arquivo(string $idioma, string $arquivo): array
    {
        $k = "$idioma/$arquivo";
        if (!isset(self::$cache[$k])) {
            $f = Caminhos::locales() . "/$idioma/$arquivo.json";
            $d = is_file($f) ? json_decode((string) file_get_contents($f), true) : null;
            self::$cache[$k] = is_array($d) ? $d : [];
        }
        return self::$cache[$k];
    }
}

/** Onde estão os arquivos que a ponte lê: no repositório ou no site publicado (api/_ponte). */
final class Caminhos
{
    private static function base(): string
    {
        return dirname(__DIR__);
    }

    /** Publicado: api/_ponte/locales. No repositório: a pasta locales/ da raiz. */
    public static function locales(): string
    {
        $aqui = self::base() . '/locales';
        return is_dir($aqui) ? $aqui : dirname(self::base()) . '/locales';
    }

    public static function temasEmail(): string
    {
        return self::base() . '/temas-email';
    }
}
