// SPDX-License-Identifier: MPL-2.0

/**
 * O PROCESSO PRINCIPAL do Ekfrase Writer no computador. Junta as peças do Motor (`../motor/`:
 * janela travada, rede, banco cifrado, cofre, espelho, pastas) com o que é do Writer (`dados.ts`,
 * o armazém e o espelho `.md`) e carrega o MESMO `apps/writer` do site, empacotado em `app://writer/`.
 *
 * Variáveis para os testes e o desenvolvimento (valem só fora do instalador, menos a do perfil):
 *   EKFRASE_CASCA_PERFIL=<pasta>     o `userData` (o que o computador lembra) fica aqui
 *   EKFRASE_CASCA_DOCUMENTOS=<pasta> a pasta sugerida para os dados, em vez de Documentos
 *   EKFRASE_CASCA_PASTA=<pasta>      "Escolher outra pasta…" devolve esta, sem abrir o seletor
 *   EKFRASE_CASCA_SERVIDOR=<url>     o servidor padrão (no lugar de ekfrase.com)
 *   EKFRASE_CASCA_ESPELHO_MS=<ms>    a espera do espelho (padrão 5000)
 *   EKFRASE_CASCA_DEVTOOLS=1         DevTools (no instalador, NUNCA)
 *
 * O Writer OS (o pendrive, fase 3): `--modo-os`, que só vale no Linux da imagem (com
 * `/etc/ekfrase/writer-os`). Fora dela, para os testes e os prints, `EKFRASE_CASCA_OS=simulado` (com
 * `EKFRASE_CASCA_OS_RAIZ=<pasta>`, `EKFRASE_CASCA_OS_DADOS=pendrive|sem-dados`, `EKFRASE_CASCA_OS_TESTE=1`).
 *
 * As atualizações do Writer OS (docs/ATUALIZACOES.md §4): `atualizacoes-os.ts`. Simulado: `EKFRASE_CASCA_ATUALIZACOES_API`
 * (o "GitHub" do teste), `EKFRASE_CASCA_ATUALIZACOES_CHAVE` (um arquivo com mais uma chave pública em que confiar),
 * `EKFRASE_CASCA_ATUALIZACOES_ATRASO` (ms até a primeira busca), `EKFRASE_CASCA_OS_VERSAO`, `EKFRASE_CASCA_OS_CANAL`,
 * `EKFRASE_CASCA_OS_VOLTOU`. Na imagem de TESTE: o endereço vem de `/run/ekfrase/teste/atualizacoes` e a gênese de
 * teste de `/usr/share/ekfrase/chaves-teste/genese.json` (as duas só existem nela). As chaves vêm da cadeia (S3b,
 * `GuardaDeChaves`: a gênese, os avisos de fábrica e os da `/ekfrase-avisos/` da EKFR-BOOT).
 *
 * As do Writer no computador (U2, docs/ATUALIZACOES.md §5): `atualizacoes-pc.ts` (o simulado: as mesmas
 * `EKFRASE_CASCA_ATUALIZACOES_*`, mais `EKFRASE_CASCA_VERSAO` e `EKFRASE_CASCA_ATUALIZACOES_RELATO`).
 */
import { app, BrowserWindow, dialog, ipcMain, session, type IpcMainEvent, type IpcMainInvokeEvent } from 'electron';
import { baixarArquivo, baixarArquivoEmProcesso, GuardaDeChaves, lerConfianca } from '@ekfrase/atualizacoes';
import { baseDoServidor, type Mudanca } from '@ekfrase/writer-nucleo';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { anotar, criarJanela, ehDoApp, registrarEsquema, servirApp, travarApp, travarPermissoes, travas } from '../motor/janela.ts';
import { lerLembrado } from '../motor/pastas.ts';
import { cookiesParaGuardar } from '../motor/cookies.ts';
import type { Cofre } from '../motor/cofre.ts';
import { abrirPortal } from '../motor/portal.ts';
import { origemDe, Rede } from '../motor/rede.ts';
import { SistemaLinux, SistemaSimulado, type Sistema } from '../motor/sistema.ts';
import { CANAIS_DOS_TEXTOS, pedidosDosTextos, TextosNaMidia } from '../motor/textos-na-midia.ts';
import { ligarAgente } from './agente-teste.ts';
import { AtualizacoesOS } from './atualizacoes-os.ts';
import { atualizacoesDoPC } from './atualizacoes-pc.ts';
import { LevarAOutro } from './levar-os.ts';
import { chamarCanal, criarCanais } from './canais.ts';
import { DadosDoWriter } from './dados.ts';
import { dadosSimulados, passoDaTecla, WriterOS } from './os.ts';
import { paginaDoElectron } from './pagina.ts';
import { lerPassagem, lugarDaPagina } from './passagem.ts';

const HOST = 'writer';
const PADRAO = 'https://ekfrase.com/api/v1/';
const empacotado = app.isPackaged;
const env = (n: string): string | undefined => (empacotado ? undefined : process.env[n] || undefined);

const perfil = process.env['EKFRASE_CASCA_PERFIL'];
if (perfil) app.setPath('userData', perfil);
app.setName('Ekfrase Writer');
if (process.platform === 'win32') app.setAppUserModelId('com.ekfrase.writer');

registrarEsquema('app');
const devTools = !empacotado && process.env['EKFRASE_CASCA_DEVTOOLS'] === '1';
travarApp(devTools);

// uma casca só: duas abririam os mesmos bancos
if (!app.requestSingleInstanceLock()) app.quit();

// ---- o Writer OS (o pendrive) ou o simulado dele
function sistemaDoOS(): Sistema | null {
  if (env('EKFRASE_CASCA_OS') === 'simulado') {
    const raiz = env('EKFRASE_CASCA_OS_RAIZ') ?? join(tmpdir(), 'ekfrase-os-simulado');
    const s = new SistemaSimulado(raiz, env('EKFRASE_CASCA_OS_TESTE') === '1');
    // o que o ekfrase-dados.service da imagem teria achado
    const comDados = (env('EKFRASE_CASCA_OS_DADOS') ?? 'pendrive') === 'pendrive';
    if (comDados) mkdirSync(s.caminhos.dados, { recursive: true });
    writeFileSync(join(s.caminhos.run, 'dados.json'), dadosSimulados(comDados, env('EKFRASE_CASCA_OS_BOOT')));
    return s;
  }
  if (process.argv.includes('--modo-os') && process.platform === 'linux' && existsSync('/etc/ekfrase/writer-os')) return new SistemaLinux(existsSync('/etc/ekfrase/teste'));
  return null;
}
const sistemaOS = sistemaDoOS();
const writerOS = sistemaOS ? new WriterOS(sistemaOS) : null;

/** Um arquivo de texto pequeno, se existe. */
const lerSeHa = (f: string | undefined): string | null => {
  try {
    return f ? readFileSync(f, 'utf8').slice(0, 4096) : null;
  } catch {
    return null;
  }
};

/** As atualizações do Writer OS e o levar a outro: o "GitHub" e as chaves do teste só na imagem de teste ou no simulado. */
function atualizacoesDoOS(): { at: AtualizacoesOS; levar: LevarAOutro } | null {
  if (!writerOS || !sistemaOS) return null;
  const w = writerOS;
  const teste = sistemaOS.caminhos.teste;
  const api = sistemaOS.simulado ? env('EKFRASE_CASCA_ATUALIZACOES_API') : teste ? lerSeHa(join(teste, 'atualizacoes'))?.trim() || undefined : undefined;
  const extra = sistemaOS.simulado ? lerSeHa(env('EKFRASE_CASCA_ATUALIZACOES_CHAVE')) : null;
  // a confiança (docs/ATUALIZACOES.md §7): a de fábrica e os avisos que o serviço root guardou na partição de boot; na
  // imagem de teste, a gênese de teste (a chave que a montagem sorteou), como o ekfrase-atualizar.sh
  const geneseTeste = !sistemaOS.simulado && teste ? lerSeHa('/usr/share/ekfrase/chaves-teste/genese.json') : null;
  const guarda = new GuardaDeChaves({
    ...(geneseTeste ? { genese: lerConfianca(JSON.parse(geneseTeste)), deFabrica: [] } : {}),
    pastas: sistemaOS.simulado ? [] : ['/run/live/medium/ekfrase-avisos'],
    arquivo: null,
    extras: extra ? [extra] : [],
  });
  const atraso = Number(env('EKFRASE_CASCA_ATUALIZACOES_ATRASO') ?? '');
  const at = new AtualizacoesOS({
    sistema: sistemaOS,
    pasta: () => w.pastaDasAtualizacoes(),
    midias: (montar) => w.midiasDeAtualizacao(montar),
    modo: () => w.modoAtualizacoes(),
    gravarModo: (m) => w.usarModoAtualizacoes(m),
    guarda,
    ...(api ? { api } : {}),
    ...(Number.isFinite(atraso) && atraso > 0 ? { atrasoInicial: atraso } : {}),
    naoConfirmar: !!teste && existsSync(join(teste, 'nao-confirmar')),
  });
  const script = join(__dirname, 'baixador.cjs');
  const levar = new LevarAOutro({
    sistema: sistemaOS,
    guarda,
    buscar: fetch,
    ...(api ? { api } : {}),
    // como na atualização daqui: os arquivos grandes baixam num processo à parte
    ...(existsSync(script) && process.env['EKFRASE_CASCA_SEM_FILHO'] !== '1' ? { baixar: (url, destino, op) => baixarArquivoEmProcesso(script, url, destino, { ...op, reserva: () => baixarArquivo(fetch, url, destino, op) }) } : {}),
    aoMudar: (e) => pagina.enviar('at:levar-mudou', e),
  });
  return { at, levar };
}
const doOS = atualizacoesDoOS();
const atualizacoes = doOS?.at ?? null;
if (writerOS) {
  // o idioma escolhido no primeiro uso; antes da escolha, o português (a lista começa nele)
  app.commandLine.appendSwitch('lang', writerOS.idiomaGuardado() ?? 'pt-BR');
  // a máquina virtual do teste não tem GPU
  if (sistemaOS?.caminhos.teste && !sistemaOS.simulado) app.disableHardwareAcceleration();
}

const nativo = join(empacotado ? process.resourcesPath : __dirname, 'nativo', 'better_sqlite3.node');
const padrao = baseDoServidor(env('EKFRASE_CASCA_SERVIDOR') ?? '') ?? PADRAO;
const arquivoLembrado = (): string => join(app.getPath('userData'), 'casca.json');

/** As atualizações do Writer no computador (U2, `atualizacoes-pc.ts`): NSIS no Windows, AppImage no Linux. */
const doPC = writerOS
  ? null
  : atualizacoesDoPC({ versao: app.getVersion(), plataforma: process.platform, empacotado, userData: app.getPath('userData'), lembrado: arquivoLembrado(), execPath: process.execPath, ambiente: process.env });
/** O que os canais `at:*` usam: o do Writer OS ou o do computador. */
const motorAt = atualizacoes ?? doPC?.atualizador ?? null;
/** "Reiniciar agora" pedido: ao sair, a versão pronta vale e o Writer abre de novo. */
let reiniciando = false;
/** Writer OS (U3): saindo para reabrir pelo app novo (a sessão abre o Cage de novo; o código 75 e o arquivo `reabrir`). */
let reabrindo = false;
const SAIDA_REABRIR = 75;
/**
 * Writer OS (U3, DEC-P094): no modo automáticas, o app novo pronto abre sozinho depois de 2 minutos sem teclado nem mouse.
 * Na imagem de teste, 20 s (o QEMU não digita); no simulado, `EKFRASE_CASCA_OCIOSO_MS`.
 */
const OCIOSO_MS = sistemaOS?.simulado ? Number(env('EKFRASE_CASCA_OCIOSO_MS') ?? 120_000) : sistemaOS?.caminhos.teste ? 20_000 : 120_000;
let ultimoUso = Date.now();
let aplicou = false;
app.on('will-quit', (e) => {
  if (!doPC || aplicou) return;
  aplicou = true;
  const appimage = doPC.jeito === 'appimage' ? process.env['APPIMAGE'] : undefined;
  if (!doPC.atualizador.pronta() && !reiniciando) return;
  // os textos já estão trancados (fecharDeVez): o instalador do Windows pode rodar
  e.preventDefault();
  void doPC
    .aoFechar(reiniciando)
    .then((rodou) => {
      // no Linux o AppImage novo já está no lugar: reiniciar = abrir o arquivo de novo; no Windows o instalador reabre
      if (reiniciando && !rodou && doPC.jeito !== 'simulado') app.relaunch(appimage ? { execPath: appimage, args: process.argv.slice(1) } : undefined);
    })
    .catch(() => undefined)
    .finally(() => app.exit(0));
});

/** Para os testes (`electronApp.evaluate`): o que foi bloqueado e os dados. */
(globalThis as { ekfraseCasca?: unknown }).ekfraseCasca = { travas };

let janela: BrowserWindow | null = null;
let podeFechar = false;

app.on('second-instance', () => {
  if (janela) {
    if (janela.isMinimized()) janela.restore();
    janela.focus();
  }
});

const pagina = paginaDoElectron(() => janela);

void app.whenReady().then(async () => {
  const sessaoPagina = session.fromPartition('persist:writer');
  const sessaoRede = session.fromPartition('ekfrase-rede');
  const lembrado = lerLembrado(arquivoLembrado());
  let salvarCookiesTimer: ReturnType<typeof setTimeout> | null = null;
  let dadosRef: DadosDoWriter | null = null;
  const cancelarSalvarCookies = () => {
    if (salvarCookiesTimer !== null) {
      clearTimeout(salvarCookiesTimer);
      salvarCookiesTimer = null;
    }
  };
  const rede = new Rede({
    sessao: sessaoRede,
    base: lembrado.servidor ?? padrao,
    aoBloquear: (url, onde) => anotar({ tipo: onde === 'pagina' ? 'rede-pagina' : 'rede', alvo: url }),
    aoMudarCookie: () => {
      cancelarSalvarCookies();
      salvarCookiesTimer = setTimeout(() => {
        salvarCookiesTimer = null;
        void salvarCookiesNoCofre(dadosRef?.cofreAberto ?? null);
      }, 300);
    },
  });
  const salvarCookiesNoCofre = async (cofre: Cofre | null) => {
    cancelarSalvarCookies();
    if (!cofre?.aberto) return;
    const origem = origemDe(rede.servidor);
    if (!origem) return;
    const lista = await rede.exportarCookies().catch(() => null);
    if (!lista) return;
    try {
      // os avisos do limpar e do restaurar também chegam (RA-3/B1): só grava se a lista mudou
      const novo = cookiesParaGuardar(cofre.segredo('cookies'), origem, lista);
      if (novo !== null) cofre.porSegredo('cookies', novo);
    } catch {
      // cofre fechando no meio
    }
  };
  /** Limpa a sessão da rede e põe os cookies do cofre, numa vez só da fila (ninguém salva a sessão vazia no meio). */
  const trocarCookiesPeloCofre = async (cofre: Cofre | null) => {
    await rede.trocarCookies(cofre?.aberto ? cofre.segredo('cookies') : null).catch(() => 0);
  };
  rede.travarPagina(sessaoPagina);
  travarPermissoes(sessaoPagina);
  // no Writer OS nenhum download abre o "salvar" do sistema (PLANO §6.5, §7): salvar é a tela do app, num pendrive
  if (writerOS) sessaoPagina.on('will-download', (e) => e.preventDefault());

  const dados = new DadosDoWriter({
    lembrado: arquivoLembrado(),
    sugerida: writerOS ? writerOS.pastaDoPendrive : (env('EKFRASE_CASCA_DOCUMENTOS') ?? app.getPath('documents')),
    nativo,
    servidor: () => ({ base: rede.servidor, padrao: rede.servidor === padrao }),
    aoMudar: (alca: string, m: Mudanca) => pagina.enviar('armazem:mudou', alca, m),
    atrasoDoEspelho: Number(env('EKFRASE_CASCA_ESPELHO_MS') ?? 5000),
    ...(writerOS ? { os: () => ({ destino: writerOS.destino }) } : {}),
    aoAbrirCofre: async (cofre) => {
      await trocarCookiesPeloCofre(cofre);
    },
    antesDeTrancarCofre: async (cofre) => {
      await salvarCookiesNoCofre(cofre);
    },
    depoisDeTrancarCofre: async () => {
      await rede.limparCookies().catch(() => undefined);
    },
  });
  dadosRef = dados;
  (globalThis as { ekfraseCasca?: unknown }).ekfraseCasca = { travas, dados, rede, os: writerOS };
  if (writerOS) {
    await writerOS.ligar({
      dados,
      pagina,
      versaoApp: app.getVersion(),
      // o portal cativo (PLANO §7): a janela presa ao site da página de login da rede
      portal: (endereco) => abrirPortal({ endereco, conectividade: () => writerOS.internet(), pai: janela, telaCheia: !sistemaOS?.simulado }),
      sair: async () => {
        await writerOS.salvarPagina();
        await fecharDeVez();
        app.exit(0);
      },
    });
    // o que a página guarda (escrever sem conta, idioma, tema) vai cifrado para o cofre de tempos em tempos
    setInterval(() => void writerOS.salvarPagina(), 20000);
    writerOS.ouvirInstalacao((passo, feito, total) => pagina.enviar('os:instalar-passo', passo, feito, total));
    if (sistemaOS?.caminhos.teste) writerOS.depurar = ligarAgente({ relato: join(sistemaOS.caminhos.teste, 'relato'), pagina, dados, sistema: sistemaOS, os: writerOS, ...(atualizacoes ? { atualizacoes } : {}) });
  }
  if (atualizacoes) {
    atualizacoes.aoMudar((e) => pagina.enviar('at:mudou', e));
    void atualizacoes.iniciar();
  }
  if (doPC) {
    doPC.atualizador.aoMudar((e) => pagina.enviar('at:mudou', e));
    doPC.atualizador.iniciar();
  }

  servirApp({ sessao: sessaoPagina, host: HOST, pasta: join(__dirname, 'app'), base: '/writer/', api: (p, c) => rede.levar(p, c) });

  // ---- as mensagens da página (só da página do app; de qualquer outra coisa, nada): a tabela é a de canais.ts
  const daPagina = (e: IpcMainInvokeEvent | IpcMainEvent): boolean => !!janela && e.sender === janela.webContents && ehDoApp(e.senderFrame?.url ?? '', HOST);
  const canais = criarCanais({
    dados,
    rede,
    padrao,
    lembrado: arquivoLembrado(),
    writerOS,
    sistema: sistemaOS,
    atualizacoes: motorAt,
    levar: doOS?.levar ?? null,
    // "Reiniciar agora" (só no computador): fecha como o X (a página grava o que falta) e o will-quit aplica
    reiniciarAtualizacao: doPC
      ? async () => {
          reiniciando = true;
          janela?.close();
        }
      : atualizacoes
        ? () => reabrirComAppNovo('botao')
        : null,
    escolherPasta: async () => {
      const teste = env('EKFRASE_CASCA_PASTA');
      if (teste) return teste;
      if (!janela) return null;
      const r = await dialog.showOpenDialog(janela, { properties: ['openDirectory', 'createDirectory', 'promptToCreate'] });
      return r.canceled ? null : (r.filePaths[0] ?? null);
    },
    depoisDeTrocarServidor: async () => {
      await trocarCookiesPeloCofre(dados.cofreAberto);
      setTimeout(() => janela?.webContents.reload(), 50);
    },
    podeFechar: () => void fecharDeVez(),
  });
  for (const [canal, f] of Object.entries(canais.pedidos))
    ipcMain.handle(canal, async (e, ...a: unknown[]) => {
      if (!daPagina(e)) throw new Error('recusado');
      return chamarCanal(f, a);
    });
  if (writerOS) {
    // os textos por uma mídia (M1): a página troca, aqui só os arquivos da pasta `Ekfrase/sincronia/`
    const w = writerOS;
    const textos = new TextosNaMidia({ listar: () => w.midiasDosTextos(), aoMudar: (m) => pagina.enviar(CANAIS_DOS_TEXTOS.mudou, m) });
    let olhando = false;
    for (const [canal, f] of Object.entries(pedidosDosTextos(textos)))
      ipcMain.handle(canal, (e, ...a: unknown[]) => {
        if (!daPagina(e)) throw new Error('recusado');
        // só depois de a página perguntar uma vez: antes da senha ninguém monta mídia nenhuma
        if (!olhando) {
          olhando = true;
          w.vigiarDiscos(() => void textos.ler());
        }
        return f(...a);
      });
  }
  // o rascunho de emergência é SÍNCRONO (a página está fechando)
  for (const [canal, f] of Object.entries(canais.sincronos)) ipcMain.on(canal, (e, ...a: unknown[]) => (e.returnValue = daPagina(e) ? chamarCanal(f, a) : canal === 'rascunho:todos' ? {} : false));
  for (const [canal, f] of Object.entries(canais.avisos)) ipcMain.on(canal, (e, ...a: unknown[]) => void (daPagina(e) && chamarCanal(f, a)));

  const fecharDeVez = async () => {
    if (podeFechar) return;
    podeFechar = true;
    await writerOS?.salvarPagina();
    await dados.trancar().catch(() => undefined);
    janela?.destroy();
  };

  // Writer OS (U3): o Writer de antes saiu para reabrir pelo app novo e deixou a senha e o lugar (por 60 s, no chaveiro do
  // kernel): os textos abrem sem pedir a senha, e a janela volta onde estava
  let inicio = '/writer/';
  if (writerOS && sistemaOS) {
    const p = lerPassagem(await sistemaOS.tirarPassagem().catch(() => null));
    if (p) {
      const abriu = await writerOS.abrirPelaPassagem(p.senha);
      writerOS.depurar?.(`passagem ${abriu ? 'ok' : 'falhou'} ${p.lugar ?? '-'}`);
      if (abriu && p.lugar) inicio = p.lugar;
    }
  }

  /**
   * Reabrir pelo app novo (U3): grava o que a página lembra, deixa a senha e o lugar para o Writer seguinte e fecha como o
   * X (a página grava a folha aberta); a sessão põe o app novo no lugar e abre o Cage de novo.
   */
  const reabrirComAppNovo = async (por: 'botao' | 'parado'): Promise<void> => {
    if (!writerOS || !sistemaOS || !atualizacoes?.appPronto() || reabrindo) return;
    reabrindo = true;
    writerOS.depurar?.(`reabrir ${por}`);
    await writerOS.salvarPagina();
    const cofre = dados.cofreAberto;
    if (cofre?.aberto) {
      const lugar = lugarDaPagina(janela?.webContents.getURL() ?? '');
      const ok = await sistemaOS.guardarPassagem(JSON.stringify({ v: 1, senha: cofre.senha, lugar }));
      writerOS.depurar?.(`passagem ${ok ? 'guardada' : 'nao-guardada'}`);
    }
    sistemaOS.pedirReabrir();
    if (janela) janela.close();
    else app.exit(SAIDA_REABRIR);
  };
  if (writerOS && atualizacoes) {
    const w = writerOS;
    const vigia = setInterval(() => {
      // só com os textos abertos: no primeiro uso e na tela da senha, o app novo entra no próximo boot (ou pelo botão)
      if (atualizacoes.appPronto() && w.modoAtualizacoes() === 'automaticas' && dados.cofreAberto?.aberto && Date.now() - ultimoUso >= OCIOSO_MS) void reabrirComAppNovo('parado');
    }, Math.min(15_000, Math.max(1000, OCIOSO_MS / 4)));
    vigia.unref?.();
  }

  janela = criarJanela({
    sessao: sessaoPagina,
    host: HOST,
    // o mesmo caminho do site (ekfrase.com/writer/): o app abre direto na estante (ou, reabrindo pelo app novo, onde estava)
    inicio,
    preload: join(__dirname, 'preload.cjs'),
    titulo: 'Ekfrase Writer',
    icone: join(__dirname, 'app', 'icones', 'icone-512.png'),
    devTools,
    argumentos: [`--ekfrase-versao=${app.getVersion()}`, ...(writerOS ? ['--ekfrase-os=1'] : []), ...(motorAt ? ['--ekfrase-atualizacoes=1'] : [])],
    telaCheia: !!writerOS && !sistemaOS?.simulado,
  });
  // no Writer OS o Chromium nunca abre o "Sair desta página?" dele (uma caixa do sistema): quem decide é o app
  if (writerOS) janela.webContents.on('will-prevent-unload', (e) => e.preventDefault());
  if (writerOS) {
    const w = writerOS;
    // a janela apareceu: o Cage já abriu, e o sistema acerta o Num Lock (ekfrase-numlock.path)
    janela.once('ready-to-show', () => {
      w.sessaoPronta();
      // a janela abriu: se ligou por uma cópia nova do sistema, ela passa a valer (docs/ATUALIZACOES.md §4)
      if (atualizacoes) setTimeout(() => void atualizacoes.confirmar(), 8000);
    });
    // o tempo parado (U3: o app novo abre sozinho com 2 minutos sem uso)
    janela.webContents.on('input-event', () => {
      ultimoUso = Date.now();
    });
    // o Num Lock e o Caps Lock: muitos notebooks não têm a luz deles, e o aviso sai na tela (ler as luzes não custa nada)
    let travas = JSON.stringify(w.travas());
    const olhar = setInterval(() => {
      const t = w.travas();
      const agora = JSON.stringify(t);
      if (agora === travas) return;
      travas = agora;
      pagina.enviar('os:travas-mudaram', t);
    }, 400);
    janela.once('closed', () => clearInterval(olhar));
    // as teclas de brilho do notebook (no Cage não há quem as atenda): o recado sai na página
    janela.webContents.on('before-input-event', (_e, i) => {
      const passo = passoDaTecla(i);
      if (passo) void w.teclaDeBrilho(passo).then((n) => n !== null && pagina.enviar('os:brilho-mudou', n));
    });
  }
  // fechar: a página grava o que falta (a folha aberta), o espelho termina, os bancos fecham
  janela.on('close', (e) => {
    if (podeFechar) return;
    e.preventDefault();
    janela?.webContents.send('casca:fechar');
    setTimeout(() => void fecharDeVez(), 8000);
  });
  janela.on('closed', () => {
    janela = null;
  });
});

// saindo para reabrir pelo app novo (U3): o código 75 diz à sessão (o arquivo `reabrir` também)
app.on('window-all-closed', () => (reabrindo ? app.exit(SAIDA_REABRIR) : app.quit()));
