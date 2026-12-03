<?php
// SPDX-License-Identifier: AGPL-3.0-or-later
declare(strict_types=1);

namespace Ekfrase\Ponte;

/**
 * O perfil de cada pessoa no Ekfrase (DEC-P050): o personagem que anda pelo
 * castelo no modo jogo (as escolhas de pele, cabelo, roupa, capa, chapéu…) e a
 * foto de perfil. Só a própria pessoa lê e muda.
 *
 * O personagem é um JSON com uma lista FECHADA de campos: cores em #rrggbb e
 * escolhas entre opções conhecidas; o resto é descartado. A foto chega já
 * reduzida pelo navegador (data URL JPEG/PNG/WebP); aqui se confere que é mesmo
 * uma imagem, pequena (até 512 px e 300 KB).
 */
final class Perfil
{
    /** Campos de cor do personagem (null = sem; só a capa pode faltar). */
    private const CORES = ['pele', 'cabelo', 'roupa', 'calca', 'capa'];

    /** Campos de escolha => opções aceitas. */
    private const ESCOLHAS = [
        'penteado' => ['curto', 'longo', 'coque', 'cacheado', 'raspado'],
        'chapeu' => ['nenhum', 'capuz', 'bruxo', 'boina'],
        'traje' => ['tunica', 'vestido'],
    ];

    /** Campos sim/não. */
    private const MARCAS = ['barba', 'oculos'];

    private const FOTO_BYTES = 300 * 1024;
    private const FOTO_LADO = 512;

    /** GET avatar: o personagem e a foto de quem entrou. */
    public static function ver(): void
    {
        $conta = Sessao::contaId() ?? Resposta::erro('login', 401);
        $l = Banco::linha('SELECT avatar, foto FROM perfis WHERE conta_id = :c', ['c' => $conta]);
        $avatar = $l !== null && $l['avatar'] !== null ? json_decode((string) $l['avatar'], true) : null;
        Resposta::ok(['avatar' => is_array($avatar) ? $avatar : null, 'foto' => $l['foto'] ?? null]);
    }

    /**
     * POST avatar {avatar?, foto?}: grava o que vier. `foto: null` tira a foto;
     * sem o campo, ela fica como está.
     */
    public static function salvar(): void
    {
        Sessao::exigirCsrf();
        $conta = Sessao::contaId() ?? Resposta::erro('login', 401);
        $corpo = Entrada::json();
        $atual = Banco::linha('SELECT avatar, foto FROM perfis WHERE conta_id = :c', ['c' => $conta]);
        $avatar = $atual['avatar'] ?? null;
        $foto = $atual['foto'] ?? null;
        if (array_key_exists('avatar', $corpo)) {
            $avatar = is_array($corpo['avatar']) ? json_encode(self::limpar($corpo['avatar']), JSON_UNESCAPED_UNICODE) : null;
        }
        if (array_key_exists('foto', $corpo)) {
            $foto = $corpo['foto'] === null ? null : self::foto($corpo['foto']);
        }
        Banco::executar(
            'INSERT INTO perfis (conta_id, avatar, foto, atualizado_em) VALUES (:c, :a, :f, NOW())
             ON DUPLICATE KEY UPDATE avatar = VALUES(avatar), foto = VALUES(foto), atualizado_em = NOW()',
            ['c' => $conta, 'a' => $avatar, 'f' => $foto]
        );
        $salvo = $avatar === null ? null : json_decode((string) $avatar, true);
        Resposta::ok(['avatar' => $salvo, 'foto' => $foto]);
    }

    /** Só os campos conhecidos, com valores válidos (o que não vale, sai). */
    private static function limpar(array $a): array
    {
        $limpo = [];
        foreach (self::CORES as $campo) {
            $v = $a[$campo] ?? null;
            if (is_string($v) && preg_match('/^#[0-9a-fA-F]{6}$/', $v) === 1) {
                $limpo[$campo] = strtolower($v);
            }
        }
        foreach (self::ESCOLHAS as $campo => $opcoes) {
            $v = $a[$campo] ?? null;
            if (is_string($v) && in_array($v, $opcoes, true)) {
                $limpo[$campo] = $v;
            }
        }
        foreach (self::MARCAS as $campo) {
            if (isset($a[$campo])) {
                $limpo[$campo] = (bool) $a[$campo];
            }
        }
        return $limpo;
    }

    /** A foto: data URL de imagem de verdade, pequena. */
    private static function foto(mixed $v): string
    {
        if (!is_string($v) || preg_match('#^data:image/(jpeg|png|webp);base64,([A-Za-z0-9+/=]+)$#', $v, $m) !== 1) {
            Resposta::erro('imagem');
        }
        $bytes = base64_decode($m[2], true);
        if ($bytes === false || strlen($bytes) > self::FOTO_BYTES) {
            Resposta::erro('grande', 413);
        }
        $info = @getimagesizefromstring($bytes);
        if ($info === false || $info['mime'] !== 'image/' . $m[1]) {
            Resposta::erro('imagem');
        }
        if ($info[0] > self::FOTO_LADO || $info[1] > self::FOTO_LADO || $info[0] < 16 || $info[1] < 16) {
            Resposta::erro('imagem');
        }
        return $v;
    }
}
