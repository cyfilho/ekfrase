<?php
// SPDX-License-Identifier: AGPL-3.0-or-later
declare(strict_types=1);

/**
 * Porta de entrada da ponte: ekfrase.com/api/v1/<recurso>/<ação>.
 * Uma tabela de rotas, sem framework. Erro inesperado vira o código
 * "servidor" (o detalhe vai para o log, nunca para a tela).
 */

namespace Ekfrase\Ponte;

// No repositório o código fica em ponte/src; no site publicado, em api/_ponte/src
// (pasta trancada pelo .htaccess). O index.php funciona nos dois lugares.
$base = is_dir(__DIR__ . '/_ponte/src') ? __DIR__ . '/_ponte' : dirname(__DIR__);
require_once $base . '/src/Nucleo.php';
require_once $base . '/src/Conta.php';
require_once $base . '/src/Chaves.php';
require_once $base . '/src/Cadastro.php';
require_once $base . '/src/Migracoes.php';
require_once $base . '/src/Email.php';
require_once $base . '/src/Arquivos.php';
require_once $base . '/src/Textos.php';
require_once $base . '/src/Documentos.php';
require_once $base . '/src/Feedback.php';
require_once $base . '/src/Perfil.php';
require_once $base . '/src/Inventario.php';
require_once $base . '/src/Escolas.php';
require_once $base . '/src/Escrita.php';
require_once $base . '/src/Ciclo.php';
require_once $base . '/src/Marco.php';
require_once $base . '/src/Sincronia.php';
require_once $base . '/src/Membros.php';
require_once $base . '/src/Painel.php';
require_once $base . '/src/Visitas.php';

const VERSAO = '0.29.0';

ini_set('display_errors', '0');
date_default_timezone_set('America/Sao_Paulo');

$caminho = (string) parse_url((string) ($_SERVER['REQUEST_URI'] ?? '/'), PHP_URL_PATH);
$pos = strpos($caminho, '/api/v1/');
$rota = $pos === false ? '' : trim(substr($caminho, $pos + strlen('/api/v1/')), '/');
$metodo = (string) ($_SERVER['REQUEST_METHOD'] ?? 'GET');

$rotas = [
    'GET saude' => static fn () => Resposta::ok(['versao' => VERSAO, 'sodium' => Cripto::temSodium()]),
    'GET conta/eu' => [Conta::class, 'eu'],
    'POST conta/entrar' => [Conta::class, 'entrar'],
    'POST conta/sair' => [Conta::class, 'sair'],
    'POST conta/primeira' => [Conta::class, 'primeira'],
    'POST conta/perfil' => [Conta::class, 'perfil'],
    'POST conta/senha' => [Conta::class, 'senha'],
    'POST conta/excluir' => [Conta::class, 'excluir'],
    'POST conta/app' => [Painel::class, 'appAberto'],
    'POST conta/esqueci' => [Conta::class, 'esqueci'],
    'POST conta/redefinir' => [Conta::class, 'redefinir'],
    'POST conta/criar' => [Conta::class, 'criar'],
    'POST conta/cadastro' => [Cadastro::class, 'terminar'],
    'POST conta/confirmar-email' => [Cadastro::class, 'pedirConfirmacao'],
    'POST conta/parametros' => [Chaves::class, 'parametros'],
    'GET chaves/eu' => [Chaves::class, 'eu'],
    'POST chaves/migrar' => [Chaves::class, 'migrar'],
    'POST chaves/cofre' => [Chaves::class, 'guardarCofre'],
    'POST chaves/pessoa' => [Chaves::class, 'novaPessoa'],
    'POST chaves/kit' => [Chaves::class, 'kitConferido'],
    'GET chaves/aparelhos' => [Chaves::class, 'aparelhos'],
    'POST chaves/aparelhos' => [Chaves::class, 'apresentar'],
    'POST chaves/aparelhos/revogar' => [Chaves::class, 'revogar'],
    'POST chaves/aparelhos/esperar' => [Chaves::class, 'esperar'],
    'POST chaves/aparelhos/trazer' => [Chaves::class, 'trazer'],
    'GET chaves/caixa' => [Chaves::class, 'caixas'],
    'POST chaves/caixa' => [Chaves::class, 'deixarCaixa'],
    'POST chaves/caixa/apagar' => [Chaves::class, 'apagarCaixas'],
    'GET chaves/pedidos' => [Chaves::class, 'pedidos'],
    'POST chaves/pedidos' => [Chaves::class, 'pedir'],
    'POST chaves/guarda' => [Chaves::class, 'guarda'],
    'POST chaves/desafio' => [Chaves::class, 'desafio'],
    'POST chaves/assinado' => [Chaves::class, 'assinado'],
    'GET textos' => [Textos::class, 'listar'],
    'POST textos' => [Textos::class, 'salvar'],
    'POST arquivos' => [Arquivos::class, 'enviar'],
    'GET documentos' => [Documentos::class, 'listar'],
    'POST documentos' => [Documentos::class, 'salvar'],
    'POST feedback' => [Feedback::class, 'enviar'],
    'GET feedback' => [Feedback::class, 'listar'],
    'GET feedback/limite' => [Feedback::class, 'verLimite'],
    'GET feedback/exportar' => [Feedback::class, 'exportar'],
    'POST feedback/lote' => [Feedback::class, 'lote'],
    'POST feedback/solucionar' => [Feedback::class, 'solucionar'],
    'GET avatar' => [Perfil::class, 'ver'],
    'POST avatar' => [Perfil::class, 'salvar'],
    'GET inventario' => [Inventario::class, 'listar'],
    'POST inventario' => [Inventario::class, 'por'],
    'POST inventario/tirar' => [Inventario::class, 'tirar'],
    'GET inventario/item' => [Inventario::class, 'ver'],
    'POST inventario/item' => [Inventario::class, 'gravar'],
    'GET inventario/contagem' => [Inventario::class, 'contagem'],
    'POST escolas/pedir' => [Escolas::class, 'pedir'],
    'GET escolas/pedidos' => [Escolas::class, 'meusPedidos'],
    'GET equipe/pedidos' => [Escolas::class, 'listarPedidos'],
    'GET equipe/escolas' => [Escolas::class, 'listarEscolas'],
    'GET equipe/contas' => [Painel::class, 'listar'],
    'GET equipe/contas/resumo' => [Painel::class, 'resumo'],
    // P2: as visitas, sem cookie (a página manda; só a equipe vê)
    'POST visita' => [Visitas::class, 'registrar'],
    'GET equipe/visitas' => [Visitas::class, 'painel'],
    'GET equipe/banco' => [Migracoes::class, 'rotaVer'],
    'POST equipe/banco/atualizar' => [Migracoes::class, 'rotaAtualizar'],
    'GET convites/ver' => [Escolas::class, 'ver'],
    'GET convites/meus' => [Escolas::class, 'meus'],
    'POST convites/aceitar' => [Escolas::class, 'aceitar'],
    'POST convites/recusar' => [Escolas::class, 'recusarConvite'],
    'GET escrita/servidor' => [Escrita::class, 'servidor'],
    'GET escrita/mudancas' => [Escrita::class, 'mudancas'],
    'POST escrita/enviar' => [Escrita::class, 'enviar'],
    // X8: a passagem do Writer ao núcleo (a ponte é o árbitro; docs/writer/PLANO.md §14.6 e §14.7)
    'GET escrita/migracao' => [Escrita::class, 'verMigracao'],
    'POST escrita/migracao' => [Escrita::class, 'migracao'],
    // X4: os documentos do núcleo (a caixa postal cega; docs/protocolo/transporte/ §5)
    'GET docs/espacos' => [Docs::class, 'espacos'],
    'POST docs/enviar' => [Docs::class, 'enviar'],
    'GET docs/mudancas' => [Docs::class, 'mudancas'],
    'GET docs/fronteira' => [Docs::class, 'fronteira'],
    'GET docs/base' => [Docs::class, 'base'],
    'POST docs/base' => [Docs::class, 'enviarBase'],
    'GET docs/presenca' => [Docs::class, 'presenca'],
    'POST docs/presenca' => [Docs::class, 'avisarPresenca'],
    // X6: apagar um espaço inteiro (a dona)
    'POST docs/apagar' => [Docs::class, 'apagar'],
    // X13-7: o aparelho pede para apagar as mudanças dele que a base dele cobre
    'POST docs/podar' => [Docs::class, 'podar'],
    // X6b: a lista de membros assinada e o convite por link (docs/protocolo/membros/)
    'GET docs/membros' => [Membros::class, 'listar'],
    'POST docs/membros' => [Membros::class, 'escrever'],
    'POST docs/convite' => [Membros::class, 'verConvite'],
];

// Rotas com número no caminho: 'METODO padrão' => ação que recebe o número.
$rotasComId = [
    'GET #^arquivos/(\d+)$#' => [Arquivos::class, 'baixar'],
    'POST #^organizacoes/(\d+)$#' => [Conta::class, 'renomearOrganizacao'],
    'GET #^documentos/(\d+)$#' => [Documentos::class, 'baixar'],
    'POST #^documentos/(\d+)/apagar$#' => [Documentos::class, 'apagar'],
    'POST #^feedback/(\d+)$#' => [Feedback::class, 'mudar'],
    'POST #^feedback/(\d+)/apagar$#' => [Feedback::class, 'apagar'],
    'POST #^feedback/(\d+)/editar$#' => [Feedback::class, 'editar'],
    'GET #^feedback/imagens/(\d+)$#' => [Feedback::class, 'imagem'],
    'POST #^equipe/pedidos/(\d+)/aprovar$#' => [Escolas::class, 'aprovar'],
    'POST #^equipe/pedidos/(\d+)/recusar$#' => [Escolas::class, 'recusar'],
    'POST #^equipe/escolas/(\d+)/arquivar$#' => [Escolas::class, 'arquivar'],
    'GET #^escolas/(\d+)$#' => [Escolas::class, 'painel'],
    'POST #^escolas/(\d+)/cursos$#' => [Escolas::class, 'criarCurso'],
    'POST #^escolas/(\d+)/convites$#' => [Escolas::class, 'convidar'],
    'POST #^escolas/(\d+)/papeis$#' => [Escolas::class, 'papeis'],
    'POST #^cursos/(\d+)$#' => [Escolas::class, 'renomearCurso'],
    'POST #^cursos/(\d+)/apagar$#' => [Escolas::class, 'apagarCurso'],
    'POST #^cursos/(\d+)/turmas$#' => [Escolas::class, 'criarTurma'],
    'POST #^turmas/(\d+)$#' => [Escolas::class, 'renomearTurma'],
    'POST #^turmas/(\d+)/apagar$#' => [Escolas::class, 'apagarTurma'],
    'POST #^turmas/(\d+)/matricular$#' => [Escolas::class, 'matricular'],
    'POST #^turmas/(\d+)/desmatricular$#' => [Escolas::class, 'desmatricular'],
    'POST #^convites/(\d+)/reenviar$#' => [Escolas::class, 'reenviar'],
    'POST #^convites/(\d+)/cancelar$#' => [Escolas::class, 'cancelar'],
    'POST #^chaves/pedidos/(\d+)/recusar$#' => [Chaves::class, 'recusarPedido'],
];

try {
    $acao = $rotas["$metodo $rota"] ?? null;
    foreach ($acao === null ? $rotasComId : [] as $chave => $alvo) {
        [$m, $padrao] = explode(' ', $chave, 2);
        if ($m === $metodo && preg_match($padrao, $rota, $achou) === 1) {
            $acao = static fn () => $alvo((int) $achou[1]);
            break;
        }
    }
    if ($acao === null) {
        Resposta::erro('rota', 404);
    }
    // As duas rotas que não abrem sessão (nem mandam cookie): servem para outro
    // programa conferir o servidor.
    if ($rota !== 'saude' && $rota !== 'escrita/servidor') {
        // O banco se atualiza sozinho depois de cada publicação (sql/esquema.sql e sql/migracoes/).
        Migracoes::garantir();
        // A visita (P2) não abre sessão nem manda cookie: só lê a que já existe (Visitas::contaDaSessao).
        if ($rota !== 'visita') {
            Sessao::iniciar();
        }
    }
    $acao();
} catch (\Throwable $e) {
    error_log('[ekfrase-ponte] ' . $e::class . ': ' . $e->getMessage() . ' em ' . $e->getFile() . ':' . $e->getLine());
    Resposta::erro('servidor', 500);
}
