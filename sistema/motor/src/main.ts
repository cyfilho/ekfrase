// SPDX-License-Identifier: MPL-2.0

/**
 * O PROCESSO PRINCIPAL do Motor desktop (X12-2; docs/ARQUITETURA.md §11.8). Junta o gerenciador dos apps
 * (`gerenciador.ts`, sem Electron) com a janela travada da casca do Writer (`sistema/writer-os/casca/src/motor/`: a
 * janela, as teclas e o `servir.ts`), usada como está, sem mudar a casca.
 *
 * - Os apps ficam em `<userData>/motor/apps/<id>/<versão>/` (só o que o pacote conferido trouxe) e o registro em
 *   `<userData>/motor/instalados.json`.
 * - Cada app abre na sua janela, na sua sessão (`persist:app-<id>`), em `app://<id>/`: os arquivos vêm do `arquivoDoApp`
 *   do `servir.ts`, com a CSP da casca mais as tarefas do próprio pacote (`CSP_DO_DESKTOP`); a página só pede o próprio app (nada da internet, nada de outro app).
 * - O lacre do catálogo é a chave da Ekfrase (`CHAVE_DO_CATALOGO`); nenhuma chave nova.
 * - A pasta de pacotes (`<userData>/motor/pacotes/`: o `catalogo-apps.json`, o `.minisig` e os `.ekfr`) é de onde se
 *   instala (X12-3); ao ligar, se o castelo não está instalado e o pacote dele está lá, ele se instala.
 * - O castelo é a casa (X12-3): só a janela DELE ganha, pelo preload, a lista dos apps (os manifestos dos instalados e o
 *   que a pasta ou o catálogo oferecem), abrir um app instalado e instalar um da pasta. Os outros apps não ganham nada, e o
 *   processo principal confere quem pede (a janela do castelo, o quadro principal, em `app://castelo/`).
 *
 * - As atualizações (X12-4, `atualizacoes.ts`): o catálogo do Release `motor-v*` do público, nos três modos; a versão nova
 *   vale quando o app abrir de novo e, se não disser que abriu (o preload avisa) em `ESPERA`, volta à anterior.
 *
 * - A rede (D5): todo app fala com o servidor do Desktop (`servidor.ts`, um só para todos) pelo `/api/` e com mais nada
 *   (`rede-dos-apps.ts`); cada app com a sua conta (`contas.ts`).
 *
 * Abre o castelo, se estiver instalado, ou o primeiro app instalado; sem nenhum, fecha.
 *
 * Variáveis para os testes e o desenvolvimento (valem só fora do instalador, menos a do perfil):
 *   EKFRASE_MOTOR_PERFIL=<pasta>   o `userData` fica aqui
 *   EKFRASE_MOTOR_PACOTES=<pasta>  a pasta de pacotes, no lugar de `<userData>/motor/pacotes/`
 *   EKFRASE_MOTOR_CHAVE=<arquivo>  a chave pública (minisign) do catálogo, no lugar da da Ekfrase
 *   EKFRASE_MOTOR_API=<url>        a API do GitHub (um servidor de teste), no lugar de api.github.com
 *   EKFRASE_MOTOR_ESPERA=<ms>      quanto a versão nova tem para dizer que abriu (padrão 10 s)
 *   EKFRASE_MOTOR_TESTE=1          o roteiro: fica aberto sem janela e `globalThis.ekfraseMotor` instala, abre e tira
 *   EKFRASE_MOTOR_BUSCA=1          no roteiro, as buscas sozinhas valem (D4: a primeira, quando o castelo desenha)
 *   EKFRASE_MOTOR_ATALHOS=<pasta>  os atalhos dos apps (D4) vão para `<pasta>/menu` e `<pasta>/area`; fora do instalador,
 *                                  sem ela, nenhum atalho se cria (o computador de quem desenvolve fica como está)
 *   EKFRASE_MOTOR_SERVIDOR=<url>   o servidor padrão dos apps, no lugar do ekfrase.com (ou, o nome de antes,
 *                                  EKFRASE_MOTOR_WRITER_SERVIDOR)
 *   EKFRASE_MOTOR_MIDIAS=<arquivo> as mídias USB de mentira (`[{ nome, raiz }]` em JSON, relido a cada vez); no roteiro, sem
 *                                  ela, nenhuma: ele nunca olha as mídias de verdade
 *   EKFRASE_GRAVADOR_*             os discos simulados e o resto do Gravador (`gravador/src/pedidos.ts`); no roteiro, sem
 *                                  EKFRASE_GRAVADOR_DISCOS, a janela dele não abre
 *   EKFRASE_MOTOR_DEVTOOLS=1       DevTools
 */
import { execFileSync, spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { chmod, copyFile, mkdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { app, BrowserWindow, dialog, ipcMain, nativeImage, Notification, safeStorage, session, shell, type IpcMainEvent, type IpcMainInvokeEvent, type Session } from 'electron';
import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { EXTENSAO, EXTENSOES_ANTIGAS, identificar, MAX_ENTRADA, quemAbre } from '@ekfrase/arquivo';
import { GuardaDeChaves, ITEM_WRITER_OS, levarParaAMidia, opcoesDaMidia, type OpcaoDaMidia, type OrigemParaLevar } from '@ekfrase/atualizacoes';
import { baseDoServidor } from '@ekfrase/writer-nucleo';
import { conferirCatalogoDosApps, ID_APP, lerChaveMinisign, type ChaveMinisign } from '@ekfrase/motor';
import { anotar, criarJanela, CSP, CSP_DO_DESKTOP, registrarEsquema, travarApp, travarPermissoes, travas } from '../../writer-os/casca/src/motor/janela.ts';
import { lerLembrado } from '../../writer-os/casca/src/motor/pastas.ts';
import { origemDe } from '../../writer-os/casca/src/motor/rede.ts';
import { arquivoDoApp, caminhoDoPedido } from '../../writer-os/casca/src/motor/servir.ts';
import { CANAIS_DOS_TEXTOS, pedidosDosTextos, TextosNaMidia } from '../../writer-os/casca/src/motor/textos-na-midia.ts';
import { AndamentoDoApp, type Andamento } from './andamento.ts';
import { ContasDosApps } from './contas.ts';
import { baseDoApp, caminhoNoApp, ehDaRede, ESQUEMA, particaoDoApp, pedidoDaPagina } from './enderecos.ts';
import { Gerenciador, type OuvinteDoAndamento, type ResultadoDaInstalacao } from './gerenciador.ts';
import { CANAIS, CASA, CHAVE_DA_ENTREGA, ehDoCastelo, podeDesinstalar, RECEBEM_ARQUIVO, resultadoParaOCastelo, type ListaDoMotor, type ResultadoDoArquivo, type ResultadoParaOCastelo, type ServidorParaOApp } from './castelo.ts';
import { AtualizacoesDoMotor, esperaDaBusca, haAvisoDeAtualizacao, type EstadoDasAtualizacoes } from './atualizacoes.ts';
import { appDosArgumentos, arquivoDesktop, ARG_APP, AtalhosDosApps, idDoModeloDoApp, nomeDoAtalho, type PastasDosAtalhos } from './atalhos.ts';
import { arquivoDosArgumentos } from './arquivo-do-sistema.ts';
import { montarLista } from './lista.ts';
import { midiasLigadas as midiasUSB } from '../../writer-os/gravador/src/nucleo/midias.ts';
import { AtualizacoesNaMidia, type MidiaLigada, type MidiaNaTela } from './midia.ts';
import { FiosDosApps } from './fio.ts';
import { ligarGravador } from './gravador.ts';
import { configurarProgramaDoMotor } from './programa.ts';
import { RedeDosApps, type RedeConferida, type ServidorConferido } from './rede-dos-apps.ts';
import { ServidorDaRede, type DaRede } from './servidor-da-rede.ts';
import { semCifraNoCaminho, SERVIDOR_PADRAO, ServidorDoDesktop } from './servidor.ts';
import { TrocaDeTodos } from './troca-de-todos.ts';
import { carregaPagina, VigiaDaAbertura } from './vigia.ts';
import { herdarDaCasca, lembradoDaCasca, lembradoDoMotor } from './writer-herdar.ts';
import { ligarWriter, WRITER, type WriterNoMotor } from './writer.ts';
import { BIBLIOTECA, ligarBiblioteca, type BibliotecaDesktopLigada } from './biblioteca.ts';
import ptNucleo from '../../../locales/pt-BR/nucleo.json' with { type: 'json' };
import enNucleo from '../../../locales/en/nucleo.json' with { type: 'json' };

const empacotado = app.isPackaged;
const env = (n: string): string | undefined => (empacotado ? undefined : process.env[n] || undefined);

const perfil = process.env['EKFRASE_MOTOR_PERFIL'];
if (perfil) app.setPath('userData', perfil);
app.setName('Ekfrase');
if (process.platform === 'win32') app.setAppUserModelId('com.ekfrase.motor');

registrarEsquema(ESQUEMA);
const devTools = env('EKFRASE_MOTOR_DEVTOOLS') === '1';
const teste = env('EKFRASE_MOTOR_TESTE') === '1';
const buscaNoTeste = env('EKFRASE_MOTOR_BUSCA') === '1';
travarApp(devTools);

// um Motor só: dois mexeriam na mesma pasta dos apps
if (!app.requestSingleInstanceLock()) app.quit();

/**
 * As chaves do catálogo (X12-5; docs/ATUALIZACOES.md §7): as de lançamentos da cadeia de confiança (a gênese é a chave da
 * Ekfrase, a `CHAVE_DO_CATALOGO`; os avisos de chave nova que vieram com o Motor e os aprendidos dos Releases, guardados em
 * `<userData>/motor/confianca.json`). Uma chave que um aviso `vazou` tirou não vale mais. Fora do instalador, mais uma de
 * teste se pedida.
 */
const chaveDeTeste = env('EKFRASE_MOTOR_CHAVE');
const guarda = new GuardaDeChaves({ arquivo: join(app.getPath('userData'), 'motor', 'confianca.json'), ...(chaveDeTeste ? { extras: [readFileSync(chaveDeTeste, 'utf8')] } : {}) });
function chavesDoCatalogo(): ChaveMinisign[] {
  return guarda.chaves('lancamentos').flatMap((t) => {
    const c = lerChaveMinisign(t);
    return c ? [c] : [];
  });
}

const gerenciador = new Gerenciador(join(app.getPath('userData'), 'motor'), chavesDoCatalogo, app.getVersion());
/**
 * A pasta de pacotes: de onde se instala (o castelo pede pelo id; o caminho nunca vem da página). No instalador (X12-5), a
 * que vem dentro dele (`resources/pacotes`: o catálogo assinado e os pacotes do Release em que o instalador foi montado).
 */
const pacotes = resolve(env('EKFRASE_MOTOR_PACOTES') ?? (empacotado ? join(process.resourcesPath, 'pacotes') : join(app.getPath('userData'), 'motor', 'pacotes')));
/** O Desktop está fechando para se atualizar (`reiniciarParaAtualizar`). */
let reiniciando = false;
/** A pasta da versão atual de cada app instalado (o que o `app://<id>/` serve). */
const pastas = new Map<string, string>();
const sessoes = new Map<string, Session>();
const janelas = new Map<string, BrowserWindow>();
/** A versão instalada de cada app (o Writer mostra a dele nos Ajustes). */
const versoes = new Map<string, string>();
/** O Writer (X12-5): o processo principal dele (a pasta, a senha, os textos cifrados, a rede), ligado quando o app fica pronto. */
let writer: WriterNoMotor | null = null;
/** A Biblioteca no Desktop: acervo sob demanda na pasta «Biblioteca Ekfrase» (sem livros pré-baixados no pacote). */
let biblioteca: BibliotecaDesktopLigada | null = null;
/** O servidor do Desktop e a rede dos outros apps (D5), ligados quando o app fica pronto (depois da herança do Writer). */
let servidor: ServidorDoDesktop | null = null;
let contas: ContasDosApps | null = null;
let redes: RedeDosApps | null = null;
/** Os apps cuja versão de agora chegou por uma atualização e ainda não disse que abriu (X12-4). */
const pendentes = new Set<string>();
/**
 * A versão que a página de cada janela carregou, e a pasta dela (D5): a janela aberta segue servida da versão dela até
 * carregar de novo, mesmo que uma atualização chegue no meio (os pedaços que a página ainda vai pedir são daquela versão).
 */
const servidas = new Map<string, { readonly versao: string; readonly pasta: string }>();
/** As janelas que ainda mostram a página do servidor de antes (D5): nenhum pedido delas sai até carregarem de novo. */
const doServidorDeAntes = new Set<string>();
/** O servidor da rede (X13-8), ao lado do da conta. */
let daRede: ServidorDaRede | null = null;
/** X13-5: o ao vivo de cada app com o servidor da conta e, desde a X13-8, com o da rede; os bytes passam sem ser lidos. */
const fios = new FiosDosApps({
  base: (id, qual) => {
    if (!servidor || !pastas.has(id) || doServidorDeAntes.has(id)) return null;
    if (qual === 'conta') return servidor.base;
    return (qual === 'balcao-novo' ? daRede?.proposto : daRede?.agora)?.base ?? null;
  },
});
function anotarServida(id: string): void {
  const pasta = pastas.get(id);
  if (pasta) servidas.set(id, { versao: versoes.get(id) ?? '', pasta });
}

/** Os ícones dos apps (D4, de `scripts/arte/gerar.mjs`): no instalador, `resources/icones`; fora dele, `build/icones`. */
const pastaDosIcones = empacotado ? join(process.resourcesPath, 'icones') : join(__dirname, '..', 'build', 'icones');
function iconeDoApp(id: string, tipo: 'ico' | 'png'): string | null {
  if (!ID_APP.test(id)) return null;
  const c = join(pastaDosIcones, `${id}.${tipo}`);
  return existsSync(c) ? c : null;
}
/** As mensagens do idioma do sistema (o nome do app no atalho; o diálogo de sair). */
const mensagens = () => (app.getLocale().toLowerCase().startsWith('pt') ? ptNucleo : enNucleo) as Record<string, string>;
/** O nome de um app no idioma do sistema ("Writer", "Notas", "Library"…). */
const nomeDoApp = (id: string): string => mensagens()[`app.${id}`] ?? id.charAt(0).toUpperCase() + id.slice(1);

/** Os atalhos dos apps (D4), ligados no `whenReady` (o caminho das pastas vem do Electron); null = não se criam aqui. */
let atalhos: AtalhosDosApps | null = null;
/** No AppImage, o arquivo que o atalho abre (o `$APPIMAGE`; no roteiro, o executável do Electron). */
const appimage = process.platform === 'linux' ? (empacotado ? process.env['APPIMAGE'] : (env('EKFRASE_MOTOR_ATALHOS') ? process.execPath : undefined)) : undefined;

/** As pastas dos atalhos desta pessoa, ou null (fora do instalador sem `EKFRASE_MOTOR_ATALHOS`, ou o Linux sem AppImage). */
function pastasDosAtalhos(): PastasDosAtalhos | null {
  const deTeste = env('EKFRASE_MOTOR_ATALHOS');
  if (deTeste) {
    const area = join(deTeste, 'area');
    mkdirSync(area, { recursive: true });
    return { menu: join(deTeste, 'menu'), area, icones: join(deTeste, 'icones') };
  }
  if (!empacotado) return null;
  if (process.platform === 'win32') return { menu: join(app.getPath('appData'), 'Microsoft', 'Windows', 'Start Menu', 'Programs'), area: app.getPath('desktop') };
  if (process.platform !== 'linux' || !appimage) return null;
  const dados = process.env['XDG_DATA_HOME'] || join(app.getPath('home'), '.local', 'share');
  let area = app.getPath('desktop');
  try {
    // a área de trabalho no idioma da pessoa ("Área de Trabalho", "Desktop"…)
    const d = execFileSync('xdg-user-dir', ['DESKTOP'], { encoding: 'utf8', timeout: 3000 }).trim();
    if (d.startsWith('/')) area = d;
  } catch {
    // sem o xdg-user-dir: a do Electron
  }
  return { menu: join(dados, 'applications'), area, icones: join(dados, 'icons', 'hicolor', '256x256', 'apps') };
}

/** Grava um atalho: o `.lnk` no Windows (com o ícone e o AppUserModelID do app), o `.desktop` no Linux. */
async function gravarAtalho(pastas: PastasDosAtalhos, caminho: string, id: string, nome: string): Promise<boolean> {
  if (process.platform === 'win32') {
    return shell.writeShortcutLink(caminho, 'create', {
      target: process.execPath,
      cwd: dirname(process.execPath),
      args: `${ARG_APP}${id}`,
      description: nomeDoAtalho(nome),
      icon: iconeDoApp(id, 'ico') ?? process.execPath,
      iconIndex: 0,
      appUserModelId: idDoModeloDoApp(id),
    });
  }
  if (!appimage) return false;
  // o ícone sai do AppImage (montado num lugar que muda a cada vez) para a pasta de ícones da pessoa
  let icone: string | null = null;
  const png = iconeDoApp(id, 'png');
  if (png && pastas.icones) {
    icone = join(pastas.icones, `ekfrase-${id}.png`);
    try {
      await mkdir(pastas.icones, { recursive: true });
      await copyFile(png, icone);
    } catch {
      icone = null;
    }
  }
  const texto = arquivoDesktop({ id, nome, appimage, icone, comentario: mensagens()['desktop.nome'] ?? 'Ekfrase Desktop' });
  if (!texto) return false;
  await writeFile(caminho, texto, { mode: 0o755 });
  await chmod(caminho, 0o755);
  // o GNOME só abre o .desktop da área de trabalho marcado como confiável; sem o gio, a pessoa confirma no primeiro clique
  if (caminho.startsWith(pastas.area)) spawn('gio', ['set', caminho, 'metadata::trusted', 'true'], { stdio: 'ignore' }).on('error', () => undefined);
  return true;
}

/** Os atalhos de um app que a pessoa instalou pela tela dos apps (D4). */
async function criarAtalhos(id: string): Promise<void> {
  if (id === CASA || !atalhos) return;
  await atalhos.criar(id, nomeDoApp(id)).catch((e: unknown) => console.error(`Os atalhos do ${id} não se criaram: ${String(e)}`));
}

async function lerPastas(): Promise<void> {
  const novas = new Map<string, string>();
  pendentes.clear();
  versoes.clear();
  for (const a of await gerenciador.instalados()) {
    const p = await gerenciador.pastaDoApp(a.id);
    if (p) novas.set(a.id, p);
    if (a.pendente) pendentes.add(a.id);
    versoes.set(a.id, a.versao);
  }
  pastas.clear();
  for (const [id, p] of novas) pastas.set(id, p);
}

/** O próprio programa do Motor (X12-6): diferencial por `.blockmap` no NSIS e no AppImage (ou simulado nos testes). */
const programa = configurarProgramaDoMotor({
  versao: app.getVersion(),
  plataforma: process.platform,
  empacotado,
  execPath: process.execPath,
  resourcesPath: process.resourcesPath,
  localAppData: process.env['LOCALAPPDATA'] ?? join(app.getPath('home'), 'AppData', 'Local'),
  ambiente: process.env,
});

/** As atualizações (X12-4 e X12-6): do Release `motor-v*` do público; fora do instalador, uma API de teste se pedida. */
const atualizacoes = new AtualizacoesDoMotor({
  raiz: join(app.getPath('userData'), 'motor'),
  gerenciador,
  guarda,
  programa,
  buscar: (url, init) => fetch(url, init),
  aoAndar: (a) => andar(a),
  midias: async () => (await midiasLigadas()).map((m) => m.raiz),
  ...(env('EKFRASE_MOTOR_API') ? { api: env('EKFRASE_MOTOR_API') as string } : {}),
});

/** As mídias USB ligadas agora (a mesma lista que o Gravador usa; não pede administrador). */
function midiasLigadas(): Promise<readonly MidiaLigada[]> {
  // as atualizações e os textos perguntam juntos quando uma mídia entra, e no Windows cada lista abre um PowerShell
  lista ??= listarMidias().finally(() => (lista = null));
  return lista;
}
/** O pedido em andamento. Pronto, não se guarda: uma mídia pode sair e voltar em um segundo. */
let lista: Promise<readonly MidiaLigada[]> | null = null;
async function listarMidias(): Promise<readonly MidiaLigada[]> {
  const deMentira = env('EKFRASE_MOTOR_MIDIAS');
  return teste && !deMentira ? [] : midiasUSB(deMentira);
}

/** O que chegou inteiro a uma mídia nesta sessão (o roteiro confere). */
const levadas: string[] = [];

/** De onde sai o que vai para uma mídia: o público, com as chaves do Desktop. */
const origemDaMidia: OrigemParaLevar = {
  buscar: (url, init) => fetch(url, init),
  guarda,
  conferirApps: (catalogo, lacre) => {
    for (const chave of chavesDoCatalogo()) {
      const c = conferirCatalogoDosApps(new TextEncoder().encode(catalogo), lacre, chave);
      if (c.ok) return c.catalogo.apps;
    }
    return null;
  },
  ...(env('EKFRASE_MOTOR_API') ? { api: env('EKFRASE_MOTOR_API') as string } : {}),
};

/** As atualizações numa mídia, sozinhas (30/12/2026; `midia.ts`). */
const midias = new AtualizacoesNaMidia({
  listar: midiasLigadas,
  levar: (o) => levarParaAMidia({ ...origemDaMidia, ...o }),
  opcoes: () => opcoesDaMidia(origemDaMidia),
  sozinho: () => atualizacoes.estado().modo !== 'manual' && (!teste || buscaNoTeste),
  aoMudar: (m) => {
    const c = janelas.get(CASA);
    if (c && !c.isDestroyed()) c.webContents.send(CANAIS.midiasMudaram, m);
  },
  aoTerminar: (nome, levados) => {
    levadas.push(`${nome}: ${levados.map((l) => `${l.item} ${l.versao}`).join(', ')}`);
    if (teste || !Notification.isSupported()) return;
    // a pessoa pode estar noutro app: o aviso é do sistema
    const msgs = app.getLocale().toLowerCase().startsWith('pt') ? ptNucleo : enNucleo;
    // o nome vem da mídia, e alguns avisos do Linux leem marcas como as do HTML
    const limpo = nome.replace(/[<>&]/g, '');
    const so = levados.length === 1 && levados[0]!.item === ITEM_WRITER_OS ? levados[0]!.versao : null;
    new Notification({ title: so ? msgs['desktop.midia.pronta'].replace('{versao}', so) : msgs['desktop.midia.prontas'], body: msgs['desktop.midia.pode_tirar'].replace('{nome}', () => limpo) }).show();
  },
});

/** O Gravador do Writer OS (M3), numa janela que não é de app nenhum: fica fora de `janelas`. */
const gravador = ligarGravador({
  dist: join(__dirname, 'gravador'),
  api: env('EKFRASE_MOTOR_API'),
  guarda,
  midias: async () => (await midiasLigadas()).map((m) => m.raiz),
  livre: () => !reiniciando,
  env,
  teste,
  devTools,
});
ipcMain.handle(CANAIS.gravador, (e): boolean => doCastelo(e) && gravador.abrir());

/** Os textos por uma mídia (M1): a pasta `Ekfrase/sincronia/`, para todo app. Quem troca é a página de cada um, com as chaves dela. */
const textos = new TextosNaMidia({
  listar: midiasLigadas,
  aoMudar: (m) => {
    for (const j of janelas.values()) if (!j.isDestroyed()) j.webContents.send(CANAIS_DOS_TEXTOS.mudou, m);
    todos?.mudaramAsMidias(m);
  },
});
for (const [canal, f] of Object.entries(pedidosDosTextos(textos)))
  ipcMain.handle(canal, async (e, ...a: unknown[]) => {
    const quem = appQuePediu(e);
    if (!quem) throw new Error('recusado');
    const r = await f(...a);
    if (canal === CANAIS_DOS_TEXTOS.gravar && r === 'ok') todos?.gravou(quem, String(a[1]));
    return r;
  });

/** A troca de todos os apps com uma mídia (M1d; `troca-de-todos.ts`), ligada quando o Writer está pronto. */
let todos: TrocaDeTodos | null = null;
/** As janelas que o Desktop abriu só para a troca, sem mostrar. `reabrir`: a pessoa pediu o app enquanto a dele fechava. */
const escondidas = new Map<string, { fechando: boolean; reabrir?: string }>();
/** Onde a página abre escondida: dentro do app, que é onde ele se oferece à troca. O Maker se oferece já na entrada, e dentro dele abriria um mundo. */
const inicioEscondido = (id: string): string => (id === 'maker' ? baseDoApp(id) : `${baseDoApp(id)}app`);

/** Fecha a janela que só servia à troca. A do Writer passa pela página dele e tranca os textos; as outras não podem segurar. */
function fecharEscondida(id: string): Promise<void> {
  const j = janelas.get(id);
  const x = escondidas.get(id);
  if (!x || !j || j.isDestroyed()) return Promise.resolve();
  x.fechando = true;
  return new Promise((ok) => {
    const prazo = id === WRITER ? null : setTimeout(() => !j.isDestroyed() && j.destroy(), 4_000);
    j.once('closed', () => {
      if (prazo) clearTimeout(prazo);
      ok();
    });
    j.close();
  });
}

/** A pessoa abriu um app que estava trocando escondido: a janela aparece e a página carrega de novo, agora no lugar pedido. */
function mostrarEscondida(id: string, janela: BrowserWindow, inicio: string): void {
  const x = escondidas.get(id);
  if (x?.fechando) {
    x.reabrir = inicio;
    return;
  }
  escondidas.delete(id);
  if (id === WRITER) writer?.dados.perguntarDoEspelho();
  todos?.apareceu(id);
  janela.webContents.setBackgroundThrottling(true);
  void janela.loadURL(`${ESQUEMA}://${id}${inicio}`);
  janela.show();
}

ipcMain.handle(CANAIS.trocarTodos, async (e, midia: unknown, modo: unknown): Promise<boolean> => doCastelo(e) && !!todos && todos.trocar(midia, modo));
ipcMain.handle(CANAIS.trocarWriter, async (e, midia: unknown, senha: unknown) => (doCastelo(e) && todos ? todos.trocarWriter(midia, senha) : { ok: false, erro: 'midia' }));
ipcMain.handle(CANAIS.pararTroca, async (e, midia: unknown): Promise<void> => {
  if (doCastelo(e)) await todos?.parar(midia);
});
ipcMain.handle(CANAIS.trocaDeTodos, (e) => (doCastelo(e) ? (todos?.estado() ?? []) : []));
ipcMain.on(CANAIS.escondida, (e) => (e.returnValue = escondidas.has(appQuePediu(e) ?? '')));
// um app só fala do que é dele: quem é sai da janela, e nunca do que a página diz
ipcMain.on(CANAIS.ouvindoTroca, (e) => {
  const quem = appQuePediu(e);
  if (quem && quem !== CASA) todos?.ouvir(quem);
});
ipcMain.on(CANAIS.contarTroca, (e, relato: unknown) => {
  const quem = appQuePediu(e);
  if (quem && quem !== CASA) void todos?.contar(quem, relato);
});

/**
 * Uma mídia entrou ou saiu: relê a lista. No Windows quem avisa é o próprio sistema (`WM_DEVICECHANGE`, que toda janela
 * recebe); no Linux, a lista das montagens. Espera assentar: o disco se anuncia antes de a pasta dele existir.
 */
let assentar: ReturnType<typeof setTimeout> | null = null;
function mudouUmaMidia(): void {
  if (teste && !env('EKFRASE_MOTOR_MIDIAS')) return;
  if (assentar) clearTimeout(assentar);
  assentar = setTimeout(() => {
    void midias.ler();
    void textos.ler();
    // sem internet, a mídia que acabou de entrar pode trazer a versão nova do Desktop e dos apps
    const { erro, daMidia, modo } = atualizacoes.estado();
    if ((erro === 'sem-rede' || daMidia) && modo !== 'manual') void atualizacoes.ciclo(true).then(lerPastas).finally(agendar);
  }, 3_000);
}
const WM_DEVICECHANGE = 0x0219;
function vigiarMidias(): void {
  if (teste) return;
  if (process.platform === 'linux') {
    let antes = '';
    const olhar = () =>
      void readFile('/proc/self/mounts', 'utf8').then(
        (agora) => {
          if (antes && agora !== antes) mudouUmaMidia();
          antes = agora;
        },
        () => undefined,
      );
    olhar();
    setInterval(olhar, 5_000).unref();
  }
  // a janela primeiro
  setTimeout(() => void midias.ler(), 15_000).unref();
}

/**
 * A vigia da versão nova (X12-4): o app que abre numa versão pendente tem alguns segundos para desenhar (o preload avisa,
 * `motor:abriu`); se não desenhar, volta à anterior, que abre no lugar, e aquela versão não se tenta mais neste
 * Motor (a próxima versão do Motor tenta uma vez de novo, D5).
 */
const ESPERA = Number(env('EKFRASE_MOTOR_ESPERA')) > 0 ? Number(env('EKFRASE_MOTOR_ESPERA')) : 10_000;
const vigia = new VigiaDaAbertura(ESPERA, (id, versao) => void voltarApp(id, versao), {
  carregando: (id) => {
    const j = janelas.get(id);
    return !!j && !j.isDestroyed() && j.webContents.isLoadingMainFrame();
  },
});

async function voltarApp(id: string, versao: string): Promise<void> {
  const v = await gerenciador.voltar(id, versao);
  await lerPastas();
  if (!v) return;
  console.error(`O ${id} ${v.falhou} não abriu; voltou para a ${v.versao}.`);
  atualizacoes.anotarVolta({ id, ...v });
  const j = janelas.get(id);
  if (j && !j.isDestroyed()) void j.loadURL(`${ESQUEMA}://${id}${escondidas.has(id) ? inicioEscondido(id) : baseDoApp(id)}`);
  avisarOCastelo();
}

/** A sessão de um app: travada (permissões, rede) e servindo só os arquivos dele. Uma por app, criada uma vez. */
function sessaoDoApp(id: string): Session | null {
  const ja = sessoes.get(id);
  if (ja) return ja;
  const particao = particaoDoApp(id);
  if (!particao) return null;
  const s = session.fromPartition(particao);
  travarPermissoes(s);
  s.webRequest.onBeforeRequest((d, responder) => {
    const pode = pedidoDaPagina(d.url, id, devTools);
    if (!pode) anotar({ tipo: 'rede-pagina', alvo: d.url });
    responder({ cancel: !pode });
  });
  s.protocol.handle(ESQUEMA, async (pedido) => {
    const u = new URL(pedido.url);
    if (u.host !== id) return new Response('', { status: 404 });
    const caminho = caminhoDoPedido(u.pathname);
    if (caminho === null) return new Response('', { status: 404 });
    // depois de tirar o app, nada mais sai dele: nem um arquivo, nem um pedido ao servidor
    if (!pastas.has(id)) return new Response('', { status: 404 });
    // a rede (D5): só a API do servidor do Desktop, pelo processo principal
    if (ehDaRede(caminho)) {
      if (doServidorDeAntes.has(id)) return Response.error();
      const daApi = u.pathname.slice('/api/'.length) + u.search;
      if (id === WRITER) return writer ? writer.api(pedido, daApi) : Response.error();
      return redes ? redes.levar(id, pedido, daApi) : Response.error();
    }
    const pasta = servidas.get(id)?.pasta ?? pastas.get(id);
    if (!pasta) return new Response('', { status: 404 });
    // A Biblioteca no Desktop serve `/biblioteca/acervo/...` a partir do catálogo da nuvem e da pasta «Biblioteca Ekfrase»
    if (id === BIBLIOTECA && caminho.startsWith('/biblioteca/acervo/')) {
      const a = biblioteca ? await biblioteca.servirAcervo(caminho.slice('/biblioteca/acervo/'.length)) : null;
      if (!a) return new Response('', { status: 404 });
      return new Response(new Uint8Array(a.corpo), {
        status: 200,
        headers: { 'content-type': a.tipo, 'content-security-policy': CSP, 'x-content-type-options': 'nosniff', 'cache-control': 'no-cache' },
      });
    }
    const a = await arquivoDoApp(pasta, baseDoApp(id), caminho);
    if (!a) return new Response('', { status: 404 });
    // `no-cache`: depois de atualizar, o mesmo endereço tem de servir o arquivo da versão nova (o disco é local: perguntar
    // de novo não custa)
    return new Response(new Uint8Array(a.corpo), { status: 200, headers: { 'content-type': a.tipo, 'content-security-policy': CSP_DO_DESKTOP, 'x-content-type-options': 'nosniff', 'cache-control': 'no-cache' } });
  });
  sessoes.set(id, s);
  return s;
}

/**
 * Abre (ou traz para a frente) a janela de um app instalado. `caminho`: a tela onde abrir (o castelo escolhe; conferida
 * pelo `caminhoNoApp`); a janela que já estava aberta só vem para a frente, sem trocar de tela (nada se perde nela).
 * `escondida` (M1d): só para trocar com uma mídia, sem mostrar.
 */
function abrirApp(id: string, caminho?: unknown, escondida = false): BrowserWindow | null {
  if (!ID_APP.test(id) || !pastas.has(id)) return null;
  const inicio = caminhoNoApp(id, caminho);
  if (inicio === null) return null;
  const ja = janelas.get(id);
  if (ja && !ja.isDestroyed()) {
    if (escondida) return null;
    if (escondidas.has(id)) mostrarEscondida(id, ja, inicio);
    if (ja.isMinimized()) ja.restore();
    if (!escondidas.has(id)) ja.focus();
    return ja;
  }
  const sessao = sessaoDoApp(id);
  if (!sessao) return null;
  const comoWriter = id === WRITER && writer ? writer : null;
  anotarServida(id);
  const janela = criarJanela({
    sessao,
    esquema: ESQUEMA,
    host: id,
    inicio,
    preload: join(__dirname, 'preload.cjs'),
    titulo: comoWriter ? 'Ekfrase Writer' : 'Ekfrase Desktop',
    devTools,
    escondida,
    // as versões para o "Sobre" do menu do Desktop (D2), e as do Writer
    argumentos: [`--ekfrase-desktop=${app.getVersion()}`, `--ekfrase-app=${id}`, `--ekfrase-app-versao=${versoes.get(id) ?? ''}`, ...(comoWriter ? comoWriter.argumentos(versoes.get(id) ?? '') : [])],
  });
  janelas.set(id, janela);
  if (escondida) escondidas.set(id, { fechando: false });
  else if (id !== CASA) todos?.apareceu(id);
  // D4: o ícone do app na janela e, no Windows, o mesmo AppUserModelID do atalho (a barra de tarefas mostra o ícone do app
  // e agrupa cada app à parte do castelo)
  if (id !== CASA) {
    const png = iconeDoApp(id, 'png');
    if (png) janela.setIcon(nativeImage.createFromPath(png));
    if (process.platform === 'win32') {
      janela.setAppDetails({
        appId: idDoModeloDoApp(id),
        appIconPath: iconeDoApp(id, 'ico') ?? process.execPath,
        appIconIndex: 0,
        ...(empacotado ? { relaunchCommand: `"${process.execPath}" ${ARG_APP}${id}`, relaunchDisplayName: nomeDoAtalho(nomeDoApp(id)) } : {}),
      });
    }
  }
  comoWriter?.ligarJanela(janela);
  if (process.platform === 'win32') janela.hookWindowMessage(WM_DEVICECHANGE, mudouUmaMidia);
  const vigiar = () => {
    if (pendentes.has(id)) vigia.vigiar(id, versoes.get(id) ?? '');
  };
  vigiar();
  // a versão nova também pode chegar com a janela aberta: vale (e é vigiada) quando a página carregar de novo, nunca numa
  // troca de tela dentro da mesma página (D5; `vigia.ts`)
  janela.webContents.on('did-start-navigation', (d) => {
    if (!carregaPagina(d)) return;
    todos?.recarregou(id);
    doServidorDeAntes.delete(id);
    anotarServida(id);
    vigiar();
  });
  // a página que tinha os fios saiu (recarregou, trocou de versão ou caiu): a nova abre os dela
  janela.webContents.on('did-navigate', () => fios.fecharDoApp(id));
  janela.webContents.on('render-process-gone', () => {
    fios.fecharDoApp(id);
    // ninguém a vê para fechar
    if (escondidas.has(id) && !janela.isDestroyed()) janela.destroy();
  });
  janela.on('closed', () => {
    if (janelas.get(id) === janela) {
      fios.fecharDoApp(id);
      janelas.delete(id);
      servidas.delete(id);
      doServidorDeAntes.delete(id);
      vigia.parar(id);
      const x = escondidas.get(id);
      escondidas.delete(id);
      // sem o castelo não há quem diga o que falta: nada segue aberto por trás
      if (id === CASA) void todos?.pararTudo();
      else void todos?.fechou(id, !!x);
      if (x?.reabrir !== undefined) abrirApp(id, x.reabrir);
    }
  });
  return janela;
}

/** Instala (ou atualiza) um app de uma pasta de pacotes. A janela aberta segue na versão de antes até reabrir. */
async function instalar(pasta: string, id: string): Promise<ResultadoDaInstalacao> {
  const r = await gerenciador.instalar(pasta, id);
  if (r.ok) {
    await lerPastas();
    avisarOCastelo();
  }
  return r;
}

/** O andamento de instalar, atualizar e desinstalar (D5), para a barra da tela dos apps. */
function andar(a: Andamento): void {
  const c = janelas.get(CASA);
  if (c && !c.isDestroyed()) c.webContents.send(CANAIS.andamento, a);
}

/**
 * Troca o servidor do Desktop inteiro (D5): só para o padrão ou para um endereço conferido. Cada app passa à conta que tinha
 * naquele servidor (ou a nenhuma), e as janelas abertas recarregam, para nenhuma página seguir com a conta do outro.
 */
async function trocarServidor(base: unknown): Promise<boolean> {
  const nova = servidor?.escolhivel(base) ?? null;
  if (!servidor || nova === null) return false;
  await todos?.pararTudo();
  try {
    servidor.usar(nova);
  } catch {
    return false; // o disco não deixou guardar a escolha
  }
  for (const id of janelas.keys()) doServidorDeAntes.add(id);
  fios.fecharTudo();
  todos?.esquecer();
  try {
    await writer?.mudarServidor();
    await redes?.mudarServidor();
    await biblioteca?.mudarServidor();
  } finally {
    recarregarTudo();
  }
  return true;
}

/** Todas as janelas abertas carregam de novo, depois de a resposta chegar à página que pediu. */
function recarregarTudo(): void {
  setTimeout(() => {
    for (const j of janelas.values()) if (!j.isDestroyed()) j.webContents.reload();
  }, 50);
}

/** Passa a usar o servidor da rede que acabou de ser conferido (`no`, o endereço dele), ou tira o de agora (`null`), em todos os apps. */
async function trocarRede(no: unknown): Promise<boolean> {
  if (!daRede) return false;
  await todos?.pararTudo();
  try {
    if (no === null) daRede.esquecer();
    else if (!daRede.usar(no)) return false;
  } catch {
    return false; // o disco não deixou guardar a escolha
  }
  fios.fecharTudo();
  recarregarTudo();
  return true;
}

/**
 * A pergunta antes do primeiro contato com um servidor novo (D5, da revisão de segurança): é uma janela do sistema, com o
 * endereço inteiro, e não da página, que poderia responder por ela mesma. O Cancelar é o botão que vale no Enter e no Esc.
 */
async function perguntarOrigem(origem: string, id: string, para: 'conta' | 'rede'): Promise<boolean> {
  const j = janelas.get(id);
  if (!j || j.isDestroyed() || escondidas.has(id)) return false;
  const msgs = app.getLocale().toLowerCase().startsWith('pt') ? ptNucleo : enNucleo;
  const detalhe = msgs[para === 'rede' ? 'desktop.rede.pergunta.detalhe' : 'desktop.servidor.pergunta.detalhe'].replace('{app}', nomeDoApp(id));
  const r = await dialog.showMessageBox(j, {
    type: 'warning',
    title: msgs['desktop.nome'],
    message: msgs['desktop.servidor.pergunta.mensagem'].replace('{origem}', origem),
    // (à rede só vai o que já sai cifrado da página: o http não expõe a sessão)
    detail: para === 'conta' && semCifraNoCaminho(origem) ? `${detalhe}\n\n${msgs['desktop.servidor.pergunta.http']}` : detalhe,
    buttons: [msgs['desktop.servidor.pergunta.continuar'], msgs['cancelar']],
    defaultId: 1,
    cancelId: 1,
    noLink: true,
  });
  return r.response === 0;
}

/** A lista do castelo (ou o estado das atualizações) mudou: avisa o castelo e a engrenagem do topo de todo app (X12-6). */
function avisarOCastelo(): void {
  const c = janelas.get(CASA);
  if (c && !c.isDestroyed()) c.webContents.send(CANAIS.mudou);
  for (const j of janelas.values()) {
    if (!j.isDestroyed()) j.webContents.send(CANAIS.avisoAtualizacao);
  }
}

/**
 * O pedido veio da janela do castelo, do quadro principal, numa página `app://castelo/`? Só ela fala com o Motor: outro
 * app, um quadro dentro do castelo ou uma página que não é do castelo não recebem nada.
 */
function doCastelo(e: IpcMainInvokeEvent): boolean {
  const c = janelas.get(CASA);
  const quadro = e.senderFrame;
  const ok = !!c && !c.isDestroyed() && e.sender === c.webContents && e.sender.session === sessoes.get(CASA) && !!quadro && quadro === e.sender.mainFrame && ehDoCastelo(quadro.url);
  // `ponte`: o tipo que a casca usa para um pedido ao processo principal recusado
  if (!ok) anotar({ tipo: 'ponte', alvo: `motor ${quadro?.url ?? ''}` });
  return ok;
}

async function listaDoMotor(): Promise<ListaDoMotor> {
  const todos = await gerenciador.instalados();
  const oferecidos = await gerenciador.oferecidos(pacotes);
  const comTamanho = await Promise.all(todos.map(async (a) => ({ id: a.id, versao: a.versao, tamanho: await gerenciador.tamanhoNoDisco(a.id) })));
  return { instalados: todos.map((a) => a.manifesto), oferecidos, apps: montarLista(comTamanho, oferecidos, atualizacoes.estado()) };
}

ipcMain.handle(CANAIS.apps, async (e): Promise<ListaDoMotor> => {
  if (!doCastelo(e)) return { instalados: [], oferecidos: [], apps: [] };
  return listaDoMotor();
});
ipcMain.handle(CANAIS.abrir, (e, id: unknown, caminho: unknown): boolean => {
  if (!doCastelo(e) || typeof id !== 'string' || id === CASA) return false;
  return abrirApp(id, caminho) !== null;
});
ipcMain.handle(CANAIS.instalar, async (e, id: unknown): Promise<ResultadoParaOCastelo> => {
  if (!doCastelo(e) || typeof id !== 'string' || !ID_APP.test(id) || id === CASA) return { ok: false, motivo: 'id' };
  // D2b: do Release (o catálogo assinado) ou, sem internet ou na mesma versão, da pasta de pacotes
  const r = await atualizacoes.instalar(id, pacotes);
  if (r.ok) {
    await lerPastas();
    // D4: instalar pela tela dos apps cria "Ekfrase <nome>" no Menu Iniciar e na área de trabalho
    await criarAtalhos(id);
    avisarOCastelo();
  }
  return resultadoParaOCastelo(r);
});
/**
 * Desinstalar pela tela dos apps (D2b): nunca o castelo. `guardar` (o padrão, marcado na tela): os dados que o app guardou
 * na sessão dele (`persist:app-<id>`) ficam, e ele os acha ao voltar; desmarcado, saem também. A pasta dos textos do Writer
 * nunca sai: ela é da pessoa e fica fora do Motor.
 */
ipcMain.handle(CANAIS.desinstalar, async (e, id: unknown, guardar: unknown): Promise<boolean> => {
  if (!doCastelo(e) || !podeDesinstalar(id) || !pastas.has(id)) return false;
  const andamento = new AndamentoDoApp(id, andar);
  let ok = false;
  try {
    ok = await tirar(id, andamento);
    if (ok && guardar === false) await apagarDadosDoApp(id);
    return ok;
  } finally {
    andamento.fim(ok);
  }
});
ipcMain.handle(CANAIS.atualizacoes, (e): EstadoDasAtualizacoes | null => (doCastelo(e) ? atualizacoes.estado() : null));
ipcMain.handle(CANAIS.procurar, async (e): Promise<EstadoDasAtualizacoes | null> => {
  if (!doCastelo(e)) return null;
  void midias.conferir(true);
  return atualizacoes.procurar();
});
ipcMain.handle(CANAIS.midias, async (e, reler: unknown): Promise<MidiaNaTela[]> => {
  if (!doCastelo(e)) return [];
  if (reler === true) await midias.ler();
  return midias.estado();
});
ipcMain.handle(CANAIS.opcoesDaMidia, async (e): Promise<OpcaoDaMidia[] | null> => (doCastelo(e) ? midias.opcoes() : null));
ipcMain.handle(CANAIS.escolherMidia, async (e, id: unknown, itens: unknown): Promise<boolean> => doCastelo(e) && midias.escolher(id, itens));
ipcMain.handle(CANAIS.largarMidia, async (e, id: unknown): Promise<boolean> => doCastelo(e) && midias.largar(id));
ipcMain.handle(CANAIS.atualizar, async (e, id: unknown): Promise<ResultadoParaOCastelo> => {
  if (!doCastelo(e) || typeof id !== 'string' || !ID_APP.test(id)) return { ok: false, motivo: 'id' };
  const r = await atualizacoes.atualizar(id);
  if (r.ok) await lerPastas();
  return resultadoParaOCastelo(r);
});
ipcMain.handle(CANAIS.modo, async (e, m: unknown): Promise<boolean> => {
  if (!doCastelo(e)) return false;
  const ok = await atualizacoes.usarModo(m);
  if (ok) {
    agendar();
    void midias.conferir();
  }
  return ok;
});
ipcMain.handle(CANAIS.atualizarPrograma, async (e): Promise<{ readonly ok: boolean; readonly motivo?: string }> => {
  if (!doCastelo(e)) return { ok: false, motivo: 'falhou' };
  const r = await atualizacoes.atualizarPrograma();
  return r.ok ? { ok: true } : { ok: false, motivo: r.motivo };
});
ipcMain.handle(CANAIS.reiniciarPrograma, async (e): Promise<boolean> => {
  if (!doCastelo(e)) return false;
  return reiniciarParaAtualizar();
});

/** O botão do modo jogo do Writer (X12-5): traz o castelo. Só da janela do Writer, do quadro principal, em `app://writer/`. */
ipcMain.handle(CANAIS.casa, (e): boolean => {
  const j = janelas.get(WRITER);
  const quadro = e.senderFrame;
  if (!j || j.isDestroyed() || e.sender !== j.webContents || !quadro || quadro !== e.sender.mainFrame || !quadro.url.startsWith(`${ESQUEMA}://${WRITER}/`)) return false;
  return abrirApp(CASA) !== null;
});

/**
 * O app (o id) cuja janela mandou o pedido, do quadro principal, no endereço dele; ou null. Vale para os pedidos que todo app
 * pode fazer (D2: as atualizações, receber uma entrega).
 */
function appQuePediu(e: IpcMainInvokeEvent | IpcMainEvent): string | null {
  const quadro = e.senderFrame;
  if (!quadro || quadro !== e.sender.mainFrame) return null;
  let u: URL;
  try {
    u = new URL(quadro.url);
  } catch {
    return null;
  }
  const j = janelas.get(u.host);
  if (u.protocol !== `${ESQUEMA}:` || !j || j.isDestroyed() || j.webContents !== e.sender || e.sender.session !== sessoes.get(u.host)) return null;
  return u.host;
}

/** D5: o servidor do Desktop e o último e-mail que entrou nele (para o formulário de entrar de cada app). */
ipcMain.handle(CANAIS.servidor, (e): ServidorParaOApp | null => {
  if (!appQuePediu(e) || !servidor || !contas) return null;
  return { servidor: servidor.base, padrao: servidor.padrao, email: contas.email(origemDe(servidor.base) ?? '') };
});
ipcMain.handle(CANAIS.conferirServidor, async (e, endereco: unknown): Promise<ServidorConferido> => {
  const quem = appQuePediu(e);
  if (!quem || !redes || typeof endereco !== 'string' || endereco.length > 500) return { ok: false, erro: 'endereco' };
  return redes.conferir(endereco, quem);
});
ipcMain.handle(CANAIS.usarServidor, async (e, base: unknown): Promise<boolean> => {
  if (!appQuePediu(e)) return false;
  return trocarServidor(base);
});
ipcMain.handle(CANAIS.lembrarEmail, (e, email: unknown): boolean => {
  if (!appQuePediu(e) || !servidor || !contas) return false;
  contas.lembrarEmail(origemDe(servidor.base) ?? '', email);
  return true;
});

/** X13-8: o servidor da rede, ao lado do da conta. */
ipcMain.handle(CANAIS.servidorDaRede, (e): DaRede | null => (appQuePediu(e) ? (daRede?.agora ?? null) : null));
ipcMain.handle(CANAIS.conferirRede, async (e, endereco: unknown): Promise<RedeConferida> => {
  const quem = appQuePediu(e);
  if (!quem || !redes || !daRede || typeof endereco !== 'string' || endereco.length > 500) return { ok: false, erro: 'endereco' };
  const r = await redes.conferirRede(endereco, quem);
  return r.ok && !daRede.propor(r.rede) ? { ok: false, erro: 'da-conta' } : r;
});
ipcMain.handle(CANAIS.usarRede, async (e, no: unknown): Promise<boolean> => !!appQuePediu(e) && trocarRede(no));

/** X13-5: o ao vivo de um app. */
ipcMain.on(CANAIS.fio, (e, n: unknown, acao: unknown, dado: unknown) => {
  const quem = appQuePediu(e);
  if (!quem) return void anotar({ tipo: 'ponte', alvo: 'motor fio' });
  const pagina = e.sender;
  fios.pedido(quem, (a) => pagina.isDestroyed() || pagina.send(CANAIS.avisoDoFio, ...a), n, acao, dado);
});

ipcMain.handle(CANAIS.haAtualizacao, (e): boolean => {
  const quem = appQuePediu(e);
  if (!quem) {
    anotar({ tipo: 'ponte', alvo: 'motor ha-atualizacao' });
    return false;
  }
  return haAvisoDeAtualizacao(atualizacoes.estado());
});

/** O menu do Desktop de qualquer app (D2): a janela do castelo vem com as atualizações (ou, D2b, os apps) abertas. */
ipcMain.handle(CANAIS.pedirAtualizacoes, (e, qual: unknown): boolean => {
  const parte = qual === 'apps' ? 'apps' : 'atualizacoes';
  const quem = appQuePediu(e);
  if (!quem) {
    anotar({ tipo: 'ponte', alvo: 'motor atualizacoes' });
    return false;
  }
  if (!pastas.has(CASA)) return false;
  const ja = janelas.get(CASA);
  if (ja && !ja.isDestroyed()) {
    abrirApp(CASA);
    ja.webContents.send(CANAIS.mostrarAtualizacoes, parte);
    return true;
  }
  return abrirApp(CASA, `/apps?${parte}`) !== null;
});

/**
 * As entregas do "Abrir arquivo .ekfr" (D2): os bytes ficam aqui, presos ao app dono, até ele pedir (uma vez) ou vencerem
 * em 10 minutos. Cada app tem a sua sessão: a entrega do site (o IndexedDB comum) não chegaria.
 */
const VALIDADE_DA_ENTREGA = 10 * 60 * 1000;
const entregas = new Map<string, { app: string; nome: string; bytes: Uint8Array; quando: number }>();
function limparEntregas(): void {
  const agora = Date.now();
  for (const [c, x] of entregas) if (agora - x.quando > VALIDADE_DA_ENTREGA) entregas.delete(c);
  // nunca mais que 4 guardadas: a mais velha sai
  while (entregas.size > 4) entregas.delete(entregas.keys().next().value as string);
}

/** Entrega os bytes ao app dono: abre a janela dele em `/<app>/app/abrir/<chave>`, ou avisa a que já está aberta. */
function entregar(id: string, nome: string, bytes: Uint8Array): boolean {
  limparEntregas();
  const chave = randomUUID();
  entregas.set(chave, { app: id, nome, bytes, quando: Date.now() });
  const ja = janelas.get(id);
  if (ja && !ja.isDestroyed() && !escondidas.has(id)) {
    abrirApp(id);
    ja.webContents.send(CANAIS.entrega, chave);
    return true;
  }
  if (abrirApp(id, `${baseDoApp(id)}app/abrir/${chave}`)) return true;
  entregas.delete(chave);
  return false;
}

/**
 * Lê um `.ekfr` do disco, acha o app dono e entrega (D2 e D2c): o caminho vem do diálogo do sistema ou do duplo clique
 * (`arquivoDosArgumentos`), nunca da página. Só arquivo comum, até o `MAX_ENTRADA`.
 */
async function abrirCaminho(caminho: string): Promise<ResultadoDoArquivo> {
  let bytes: Uint8Array;
  try {
    const info = await stat(caminho);
    if (!info.isFile()) return { ok: false, motivo: 'ilegivel' };
    if (info.size > MAX_ENTRADA) return { ok: false, motivo: 'grande' };
    bytes = new Uint8Array(await readFile(caminho));
    // o arquivo pode crescer entre o stat e a leitura
    if (bytes.length > MAX_ENTRADA) return { ok: false, motivo: 'grande' };
  } catch {
    return { ok: false, motivo: 'ilegivel' };
  }
  const id = identificar(bytes);
  if (!id.ok) return { ok: false, motivo: 'arquivo', erro: id.erro };
  const q = quemAbre(id.envelope);
  if (!q.app) return { ok: false, motivo: q.motivo, app: id.envelope.app };
  const dono = q.app.id;
  if (!pastas.has(dono)) return { ok: false, motivo: 'nao-instalado', app: dono };
  if (!RECEBEM_ARQUIVO.has(dono)) {
    abrirApp(dono);
    return { ok: false, motivo: 'importar', app: dono };
  }
  const nome = caminho.split(/[\\/]/).pop() ?? `arquivo${EXTENSAO}`;
  return entregar(dono, nome, bytes) ? { ok: true, app: dono } : { ok: false, motivo: 'nao-instalado', app: dono };
}

/** O "Abrir arquivo .ekfr" do modo normal do castelo (D2): o diálogo do sistema, ler, achar o app dono, entregar. */
ipcMain.handle(CANAIS.abrirArquivo, async (e): Promise<ResultadoDoArquivo> => {
  const c = janelas.get(CASA);
  if (!doCastelo(e) || !c) return { ok: false, motivo: 'cancelou' };
  const extensoes = [EXTENSAO, ...EXTENSOES_ANTIGAS].map((x) => x.replace(/^\./, ''));
  const r = await dialog.showOpenDialog(c, { properties: ['openFile'], filters: [{ name: 'Ekfrase', extensions: extensoes }] });
  const caminho = r.canceled ? undefined : r.filePaths[0];
  if (!caminho) return { ok: false, motivo: 'cancelou' };
  return abrirCaminho(caminho);
});

/**
 * O `.ekfr` que o sistema mandou abrir (D2c: o duplo clique, ao ligar ou com o Motor já aberto). Abriu: a janela do app
 * dono vem para a frente, e só. Não abriu: o castelo diz por quê (o recado fica aqui até ele pedir, uma vez), na lista
 * `/apps` se ele estava fechado ou numa página sem o "Abrir arquivo". Devolve se havia um arquivo nos argumentos.
 */
let recadoDoArquivo: ResultadoDoArquivo | null = null;
async function abrirDoSistema(argv: readonly unknown[]): Promise<boolean> {
  const caminho = arquivoDosArgumentos(argv, process.platform);
  if (!caminho) return false;
  const r = await abrirCaminho(caminho);
  if (r.ok) return true;
  mostrarRecado(r);
  return true;
}

/** O castelo na lista `/apps`, que pede o recado (o arquivo que não abriu, o atalho de um app que não está instalado). */
function mostrarRecado(r: ResultadoDoArquivo): void {
  recadoDoArquivo = r;
  const c = janelas.get(CASA);
  if (!c || c.isDestroyed()) {
    abrirApp(CASA, '/apps');
    return;
  }
  abrirApp(CASA);
  const u = new URL(c.webContents.getURL() || `${ESQUEMA}://${CASA}/`);
  // o "Abrir arquivo" (que mostra o recado) mora na lista do modo normal; noutra página (como a entrada D3), ela abre
  if (u.pathname === '/apps' && !u.hash) c.webContents.send(CANAIS.haRecado);
  else void c.loadURL(`${ESQUEMA}://${CASA}/apps`);
}

/**
 * O atalho de um app (D4): `--app=<id>` abre a janela daquele app, ou a traz para a frente, sem o castelo. O app que não está
 * instalado (um atalho velho) abre o castelo na tela dos apps, com o recado. Devolve se havia um `--app`.
 */
function abrirPeloAtalho(argv: readonly unknown[]): boolean {
  const id = appDosArgumentos(argv);
  if (!id) return false;
  if (pastas.has(id) && abrirApp(id)) return true;
  if (!pastas.has(CASA)) return false;
  mostrarRecado({ ok: false, motivo: 'atalho', app: id });
  return true;
}

ipcMain.handle(CANAIS.recadoDoArquivo, (e): ResultadoDoArquivo | null => {
  if (!doCastelo(e)) return null;
  const r = recadoDoArquivo;
  recadoDoArquivo = null;
  return r;
});

/** O app dono pede a entrega (o `receber` do `@ekfrase/arquivo`): só a janela dele, uma vez, dentro da validade. */
ipcMain.handle(CANAIS.receber, (e, chave: unknown): { nome: string; bytes: Uint8Array } | null => {
  if (typeof chave !== 'string' || !CHAVE_DA_ENTREGA.test(chave)) return null;
  const x = entregas.get(chave);
  const quem = appQuePediu(e);
  if (!x || quem !== x.app) {
    if (x) anotar({ tipo: 'ponte', alvo: `motor receber ${quem ?? ''}` });
    return null;
  }
  entregas.delete(chave);
  return Date.now() - x.quando > VALIDADE_DA_ENTREGA ? null : { nome: x.nome, bytes: x.bytes };
});

/** O aviso do preload: a página do app desenhou. Só vale da janela daquele app, do quadro principal, no endereço dele. */
ipcMain.on(CANAIS.abriu, (e) => {
  const quadro = e.senderFrame;
  if (!quadro || quadro !== e.sender.mainFrame) return;
  let host = '';
  try {
    host = new URL(quadro.url).host;
  } catch {
    return;
  }
  const j = janelas.get(host);
  if (!j || j.isDestroyed() || j.webContents !== e.sender) return;
  // D4: sem a lista do Release, a primeira busca começa assim que o castelo desenha (antes, esperava 15 s)
  if (host === CASA && !casteloDesenhou) {
    casteloDesenhou = true;
    if (!atualizacoes.temLista()) agendar();
  }
  const versao = vigia.abriu(host);
  if (versao === null) return;
  void gerenciador.confirmar(host, versao).then(() => lerPastas());
});

/** O relógio das buscas sozinhas (nada no "Só quando eu mandar"; nos testes, só quando o roteiro pede). */
let relogio: ReturnType<typeof setTimeout> | null = null;
/** O castelo já desenhou nesta sessão (o aviso `motor:abriu` dele). */
let casteloDesenhou = false;
function agendar(): void {
  if (relogio) clearTimeout(relogio);
  relogio = null;
  if (teste && !buscaNoTeste) return;
  const em = atualizacoes.proximaEm();
  if (em === null) return;
  // com a lista, espera ao menos 15 s ao ligar (a janela primeiro); sem ela, procura assim que o castelo desenhar (D4)
  relogio = setTimeout(() => void atualizacoes.ciclo().then(lerPastas).finally(agendar).then(() => midias.conferir()), esperaDaBusca(em, !atualizacoes.temLista(), casteloDesenhou));
}

/** Tira um app: fecha a janela dele, sai do registro, apaga a pasta. Os dados da sessão dele ficam (são da pessoa). */
async function tirar(id: string, ouvinte?: OuvinteDoAndamento): Promise<boolean> {
  await todos?.tirou(id);
  // os textos do Writer trancam antes (a janela sai sem passar pela página)
  if (id === WRITER) await writer?.fechar();
  const j = janelas.get(id);
  if (j && !j.isDestroyed()) j.destroy();
  janelas.delete(id);
  pastas.delete(id);
  servidas.delete(id);
  const ok = await gerenciador.tirar(id, ouvinte);
  // D4: os atalhos do app saem junto (no Linux, também o ícone copiado)
  if (atalhos) {
    await atalhos.tirar(id, nomeDoApp(id)).catch(() => undefined);
    const p = pastasDosAtalhos();
    if (process.platform === 'linux' && p?.icones) await rm(join(p.icones, `ekfrase-${id}.png`), { force: true }).catch(() => undefined);
  }
  await lerPastas();
  await atualizacoes.reler();
  avisarOCastelo();
  return ok;
}

/** Apaga o que um app guardou na sessão dele (o armazenamento, o cache), sem tocar em nenhum arquivo fora do Motor. */
async function apagarDadosDoApp(id: string): Promise<void> {
  const particao = particaoDoApp(id);
  if (!particao) return;
  const s = session.fromPartition(particao);
  await s.clearStorageData();
  await s.clearCache();
  // D5: a conta dele também (a do Writer mora no cofre da pasta dos textos, que fica)
  await redes?.esquecer(id);
}

/** Para os testes (`electronApp.evaluate`): o que foi bloqueado; no roteiro, também instalar, abrir e tirar. */
(globalThis as { ekfraseMotor?: unknown }).ekfraseMotor = { travas };

/** O Motor pronto (os apps lidos): o arquivo do segundo Motor espera por ele. */
let avisarPronto: () => void = () => undefined;
const motorPronto = new Promise<void>((r) => (avisarPronto = r));

// outro Motor foi aberto (um duplo clique num .ekfr, o atalho): ele fecha e passa os argumentos a este
app.on('second-instance', (_e, argv) => {
  void motorPronto
    .then(async () => abrirPeloAtalho(argv) || (await abrirDoSistema(argv)))
    .then((tinha) => {
      if (tinha) return;
      const j = [...janelas].find(([id, x]) => !x.isDestroyed() && !escondidas.has(id))?.[1];
      if (j) {
        if (j.isMinimized()) j.restore();
        j.focus();
      } else abrirApp(CASA); // só o Gravador está aberto
    });
});

let perguntandoSaida = false;

/**
 * "Reiniciar para atualizar" (X12-6): fecha a janela do Writer antes (para a página gravar a folha aberta e o SQLCipher
 * trancar e soltar o `em-uso.json`), confere de novo o instalador e aplica. Se o UAC for cancelado, o castelo segue aberto.
 * No meio de uma gravação do Writer OS (M3), nada fecha: a janela do Gravador vem para a frente com o aviso.
 */
async function reiniciarParaAtualizar(): Promise<boolean> {
  const p = programa ? atualizacoes.prontaDoPrograma() : null;
  if (!p || !programa || reiniciando || gravador.segura()) return false;
  reiniciando = true;
  await todos?.pararTudo();
  const jw = janelas.get(WRITER);
  if (jw && !jw.isDestroyed()) {
    await new Promise<void>((ok) => {
      jw.once('closed', () => ok());
      jw.close();
    });
  }
  await writer?.fechar().catch(() => undefined);
  const r = await programa.aplicar(p, true);
  if (r === 'invalido') {
    atualizacoes.invalidarPrograma();
    reiniciando = false;
    return false;
  }
  if (r === 'cancelou') {
    reiniciando = false;
    return false;
  }
  if (r === 'ja-trocado' && programa.appimage) {
    app.relaunch({ execPath: programa.appimage, args: [] });
  }
  for (const j of [...janelas.values()]) {
    if (!j.isDestroyed()) j.destroy();
  }
  janelas.clear();
  gravador.janela()?.destroy();
  setImmediate(() => app.quit());
  return true;
}

app.on('will-quit', () => midias.fechar());

app.on('window-all-closed', () => {
  if (reiniciando) {
    app.quit();
    return;
  }
  if (teste || perguntandoSaida) return;
  // No Windows (`perMachine: true`), nunca abrir o UAC de surpresa ao fechar no X (decisão do Alcy, 22/12/2026):
  // todos os textos já trancaram; pergunta rápido se instala agora ou se só sai.
  const p = programa?.jeito === 'nsis' ? atualizacoes.prontaDoPrograma() : null;
  if (!p || !programa) {
    // o Writer que a senha abriu, sem janela, tranca antes de o programa sair (M1d)
    void Promise.resolve(todos?.pararTudo()).finally(() => app.quit());
    return;
  }
  perguntandoSaida = true;
  void (async () => {
    try {
      await todos?.pararTudo();
      const msgs = app.getLocale().toLowerCase().startsWith('pt') ? ptNucleo : enNucleo;
      const r = await dialog.showMessageBox({
        type: 'question',
        title: msgs['desktop.nome'],
        message: msgs['desktop.sair.mensagem'].replace('{versao}', p.versao),
        detail: msgs['desktop.sair.detalhe'],
        buttons: [msgs['desktop.sair.instalar'], msgs['desktop.sair.so_sair']],
        defaultId: 0,
        cancelId: 1,
        noLink: true,
      });
      if (r.response === 0) {
        const res = await programa.aplicar(p, false);
        if (res === 'invalido') atualizacoes.invalidarPrograma();
      }
    } finally {
      app.quit();
    }
  })();
});

void app.whenReady().then(async () => {
  // a pasta e o servidor do Writer de antes (a casca), só na primeira vez; o servidor passa a valer para todos (D5)
  const lembrado = lembradoDoMotor(app.getPath('userData'));
  const casca = env('EKFRASE_MOTOR_CASCA');
  herdarDaCasca(lembrado, casca ? join(casca, 'casca.json') : lembradoDaCasca(app.getPath('appData')));
  servidor = new ServidorDoDesktop({
    arquivo: join(app.getPath('userData'), 'motor', 'servidor.json'),
    padrao: baseDoServidor(env('EKFRASE_MOTOR_SERVIDOR') ?? env('EKFRASE_MOTOR_WRITER_SERVIDOR') ?? '') ?? SERVIDOR_PADRAO,
    herdar: () => lerLembrado(lembrado).servidor,
  });
  daRede = new ServidorDaRede({ arquivo: join(app.getPath('userData'), 'motor', 'servidor-da-rede.json'), daConta: () => servidor?.base ?? SERVIDOR_PADRAO });
  contas = new ContasDosApps(join(app.getPath('userData'), 'motor', 'contas.cofre'), {
    // o `basic_text` do Linux sem chaveiro é uma senha fixa, igual em todo computador: não conta como cifra
    pode: () => safeStorage.isEncryptionAvailable() && (process.platform !== 'linux' || safeStorage.getSelectedStorageBackend() !== 'basic_text'),
    cifrar: (t) => safeStorage.encryptString(t),
    decifrar: (d) => safeStorage.decryptString(Buffer.from(d)),
  });
  redes = new RedeDosApps(servidor, contas, perguntarOrigem);
  writer = ligarWriter({
    userData: app.getPath('userData'),
    servidor,
    redes,
    trocarServidor,
    documentos: app.getPath('documents'),
    nativo: join(empacotado ? process.resourcesPath : __dirname, 'nativo', 'better_sqlite3.node'),
    env,
    janela: () => janelas.get(WRITER) ?? null,
  });
  todos = new TrocaDeTodos({
    instalados: () => [...pastas.keys()],
    midias: () => textos.estado(),
    janela: (id) => (escondidas.has(id) ? 'escondida' : janelas.has(id) ? 'aberta' : 'fechada'),
    castelo: () => janelas.has(CASA),
    abrirEscondida: (id) => !reiniciando && abrirApp(id, inicioEscondido(id), true) !== null,
    fecharEscondida,
    pedir: (id, p) => janelas.get(id)?.webContents.send(CANAIS.pedirTroca, p),
    writer: writer.naTroca,
    arquivo: join(app.getPath('userData'), 'motor', 'troca-por-midia.json'),
    aoMudar: (estado) => {
      const c = janelas.get(CASA);
      if (c && !c.isDestroyed()) c.webContents.send(CANAIS.trocaMudou, estado);
    },
  });
  biblioteca = ligarBiblioteca({
    userData: app.getPath('userData'),
    documentos: app.getPath('documents'),
    servidor,
    pastaInstalada: () => servidas.get(BIBLIOTECA)?.pasta ?? pastas.get(BIBLIOTECA) ?? null,
    janela: () => janelas.get(BIBLIOTECA) ?? null,
    env,
  });
  await gerenciador.abrir();
  if (!empacotado) mkdirSync(pacotes, { recursive: true });
  await lerPastas();
  // o castelo é a casa: se ainda não está instalado e o pacote está na pasta, se instala antes de abrir. Nenhum outro app
  // se instala sozinho (D2b, decisão do Alcy de 20/12/2026): a pessoa escolhe na tela dos apps. Quem já tinha o Writer da
  // 0.1.0 continua com ele (nada se apaga na atualização).
  if (!pastas.has(CASA) && (await gerenciador.oferecidos(pacotes)).some((a) => a.id === CASA && a.naPasta)) {
    const r = await gerenciador.instalar(pacotes, CASA);
    if (!r.ok) console.error(`O castelo não se instalou: ${r.motivo}${r.detalhe ? ` (${r.detalhe})` : ''}`);
  }
  await lerPastas();
  // D4: os atalhos de cada app; na primeira vez da 0.1.6, os dos apps que já estavam instalados (uma vez só)
  const pastasAtalhos = pastasDosAtalhos();
  if (pastasAtalhos) {
    atalhos = new AtalhosDosApps({ raiz: join(app.getPath('userData'), 'motor'), plataforma: process.platform, pastas: pastasAtalhos, gravador: { gravar: (c, id, nome) => gravarAtalho(pastasAtalhos, c, id, nome) } });
    await atalhos.abrir();
    await atalhos.primeiraVez([...pastas.keys()].filter((id) => id !== CASA).sort().map((id) => ({ id, nome: nomeDoApp(id) }))).catch((e: unknown) => console.error(`Os atalhos não se criaram: ${String(e)}`));
  }
  await atualizacoes.abrir();
  atualizacoes.aoMudar(avisarOCastelo);
  agendar();
  vigiarMidias();
  const pronto = { travas, instalados: () => gerenciador.instalados(), naPasta: (p: string) => gerenciador.naPasta(p) };
  (globalThis as { ekfraseMotor?: unknown }).ekfraseMotor = teste
    ? {
        ...pronto,
        instalar,
        tirar,
        abrir: (id: string, caminho?: string) => abrirApp(id, caminho) !== null,
        oferecidos: () => gerenciador.oferecidos(pacotes),
        atualizacoes: () => atualizacoes.estado(),
        atualizarPrograma: () => atualizacoes.atualizarPrograma(),
        prontaDoPrograma: () => atualizacoes.prontaDoPrograma(),
        ciclo: () => atualizacoes.ciclo(),
        lerMidias: () => midias.ler(),
        mudouUmaMidia,
        lerTextos: () => textos.ler(),
        levadas,
        atalhosDe: (id: string) => atalhos?.deApp(id) ?? [],
        janelas,
        escondidas,
        todos,
        writer: () => writer,
        gravador,
      }
    : pronto;
  avisarPronto();
  // o atalho de um app (D4) abre só ele; o .ekfr do duplo clique (D2c) abre no app dono; sem nenhum dos dois, a casa
  if (!abrirPeloAtalho(process.argv)) await abrirDoSistema(process.argv);
  const primeiro = pastas.has(CASA) ? CASA : [...pastas.keys()].sort()[0];
  if (primeiro && ![...janelas.values()].some((j) => !j.isDestroyed())) abrirApp(primeiro);
  else if (!primeiro && !teste) {
    console.error('Nenhum app instalado no Motor.');
    app.quit();
  }
});
