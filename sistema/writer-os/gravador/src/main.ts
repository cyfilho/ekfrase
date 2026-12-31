// SPDX-License-Identifier: MPL-2.0

/**
 * O GRAVADOR DO EKFRASE WRITER OS (PLANO §8b): o processo principal. Uma janela pequena e travada
 * (a mesma do Motor: `casca/src/motor/janela.ts`), que lista os discos USB, baixa e confere a imagem e
 * pede a permissão de administrador SÓ para o processo que grava (elevar.ts → nucleo/trabalhador.ts).
 *
 * Com `--ekfrase-trabalhador <tarefa>` (Windows, já elevado), este mesmo executável vira o processo
 * que grava: nada de janela.
 *
 * Variáveis (só fora do pacote, para os testes e o desenvolvimento): EKFRASE_GRAVADOR_DISCOS (discos
 * simulados: um JSON de `Disco[]`, cada um um arquivo), EKFRASE_GRAVADOR_API (outro "GitHub"),
 * EKFRASE_GRAVADOR_CHAVE (outra chave pública), EKFRASE_GRAVADOR_CACHE (outra pasta de cache),
 * EKFRASE_GRAVADOR_IMAGEM ("Já tenho a imagem" sem a janela de escolher arquivo). As atualizações do próprio Gravador
 * (U2): EKFRASE_GRAVADOR_VERSAO (a versão "de agora"), EKFRASE_GRAVADOR_ATUALIZAR_ALVO (o arquivo trocado no lugar do
 * `.exe`), EKFRASE_GRAVADOR_ATUALIZACOES_ATRASO (ms até a primeira busca) e EKFRASE_GRAVADOR_MIDIAS (as mídias USB de mentira
 * onde procurar a versão nova: um arquivo com `[{ nome, raiz }]`; com discos simulados e sem ela, nenhuma).
 */
import { app, ipcMain, session, type BrowserWindow } from 'electron';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { criarJanela, registrarEsquema, servirApp, travarApp, travarPermissoes } from '../../casca/src/motor/janela.ts';
import { API_GITHUB, Atualizador, ehVersao, GuardaDeChaves, lerModo, limparVelho, trocarNoLugar, type ModoAtualizacoes } from '@ekfrase/atualizacoes';
import { midiasLigadas } from './nucleo/midias.ts';
import { pastaCache, type Canal } from './nucleo/origem.ts';
import { rodarTrabalhador } from './nucleo/trabalhador.ts';
import { ligarPedidos } from './pedidos.ts';
declare const __EKFRASE_CANAL__: string;

const iTrabalhador = process.argv.indexOf('--ekfrase-trabalhador');

if (iTrabalhador >= 0) {
  // o processo que grava (Windows, já com a permissão de administrador): nada de janela
  app.disableHardwareAcceleration();
  rodarTrabalhador(process.argv[iTrabalhador + 1] ?? '').then(
    (c) => app.exit(c),
    () => app.exit(2),
  );
} else {
  iniciar();
}

function iniciar(): void {
  const dev = !app.isPackaged;
  const amb = (n: string) => (dev ? process.env[n] || undefined : undefined);
  const SIMULADO = amb('EKFRASE_GRAVADOR_DISCOS');
  const API = amb('EKFRASE_GRAVADOR_API') ?? API_GITHUB;
  /** O canal vem da montagem (scripts/montar.ts: EKFRASE_GRAVADOR_CANAL=teste só no Gravador da pré-release de teste). */
  const CANAL: Canal = (amb('EKFRASE_GRAVADOR_CANAL') ?? __EKFRASE_CANAL__) === 'teste' ? 'teste' : 'estavel';
  /** Só nos testes: uma chave de lançamentos a mais. */
  const CHAVE = amb('EKFRASE_GRAVADOR_CHAVE') ? readFileSync(amb('EKFRASE_GRAVADOR_CHAVE')!, 'utf8') : undefined;
  const CACHE = amb('EKFRASE_GRAVADOR_CACHE') ?? pastaCache();
  /** A confiança (docs/ATUALIZACOES.md §7): a de fábrica e os avisos de chave nova aprendidos, guardados na pasta do Gravador. */
  const GUARDA = new GuardaDeChaves({ arquivo: join(CACHE, 'confianca.json') });
  /** A versão: a da tag `writer-os-vX.Y.Z[-teste.N]` que o montou (scripts/montar.ts); nos testes, EKFRASE_GRAVADOR_VERSAO. */
  const VERSAO = amb('EKFRASE_GRAVADOR_VERSAO') ?? app.getVersion();
  const DIST = __dirname;

  if (!app.requestSingleInstanceLock()) {
    app.quit();
    return;
  }
  registrarEsquema();
  app.setName('Ekfrase Gravador');

  let janela: BrowserWindow | null = null;

  // sem internet, a versão nova do Gravador e a imagem podem vir de uma mídia ligada (docs/ATUALIZACOES.md §9)
  const midias = async () => (SIMULADO && !amb('EKFRASE_GRAVADOR_MIDIAS') ? [] : (await midiasLigadas(amb('EKFRASE_GRAVADOR_MIDIAS'))).map((m) => m.raiz));
  const pedidos = ligarPedidos({ janela: () => janela, amb, versao: VERSAO, canal: CANAL, api: API, guarda: GUARDA, chave: CHAVE, cache: CACHE, dist: DIST, midias });
  const { tratar, ocupado } = pedidos;

  // ---- o Gravador se atualiza (U2, docs/ATUALIZACOES.md §5): o `.exe` portátil (ou o AppImage) trocado no lugar.
  // Vale na próxima vez que abrir; nunca no meio de uma gravação. Só com um arquivo para trocar (o pacote; nos testes,
  // EKFRASE_GRAVADOR_ATUALIZAR_ALVO): o `npm run gravador` sem ele não se atualiza.
  const arquivoAjustes = join(CACHE, 'ajustes.json');
  const lerAjustes = (): { atualizacoes?: unknown } => {
    try {
      return JSON.parse(readFileSync(arquivoAjustes, 'utf8')) as { atualizacoes?: unknown };
    } catch {
      return {};
    }
  };
  const alvo = amb('EKFRASE_GRAVADOR_ATUALIZAR_ALVO') ?? (app.isPackaged ? (process.env['PORTABLE_EXECUTABLE_FILE'] ?? process.env['APPIMAGE']) : undefined);
  if (alvo) limparVelho(alvo);
  const atrasoAt = Number(amb('EKFRASE_GRAVADOR_ATUALIZACOES_ATRASO') ?? '');
  const atualizador =
    alvo && ehVersao(VERSAO)
      ? new Atualizador({
          app: 'ekfrase-gravador',
          nome: 'Ekfrase Gravador',
          prefixo: 'writer-os-v',
          versao: VERSAO,
          canal: CANAL,
          papel: process.platform === 'linux' ? 'linux' : 'windows',
          pasta: join(CACHE, 'atualizacao'),
          modo: () => lerModo(lerAjustes().atualizacoes),
          gravarModo: (m: ModoAtualizacoes) => {
            mkdirSync(CACHE, { recursive: true });
            writeFileSync(arquivoAjustes, `${JSON.stringify({ ...lerAjustes(), atualizacoes: m }, null, 2)}\n`);
          },
          // o `.exe` aberto não pode ser apagado no Windows, mas muda de nome (vira `.velho`, apagado na próxima vez)
          preparar: (arquivo, _v, sha256) => trocarNoLugar(arquivo, alvo, { sha256, guardarVelho: process.platform === 'win32', executavel: process.platform !== 'win32' }),
          podeAgora: () => !ocupado(),
          midias,
          buscar: pedidos.buscar,
          api: API,
          guarda: GUARDA,
          chaves: CHAVE ? [CHAVE] : [],
          agente: 'Ekfrase-Gravador',
          ...(Number.isFinite(atrasoAt) && atrasoAt > 0 ? { atrasoInicial: atrasoAt } : {}),
        })
      : null;
  atualizador?.aoMudar((e) => janela?.webContents.send('gravador:at-mudou', e));
  ipcMain.handle('gravador:at-estado', tratar(async () => atualizador?.estado() ?? null));
  ipcMain.handle('gravador:at-procurar', tratar(async () => atualizador?.procurar() ?? null));
  // nunca no meio de uma gravação: o botão também espera
  ipcMain.handle('gravador:at-instalar', tratar(async () => (ocupado() ? (atualizador?.estado() ?? null) : (atualizador?.instalar() ?? null))));
  ipcMain.handle('gravador:at-modo', tratar(async (m: string) => atualizador?.usarModo(m === 'perguntar' ? 'perguntar' : 'automaticas') ?? null));

  app.on('second-instance', () => {
    if (janela?.isMinimized()) janela.restore();
    janela?.focus();
  });
  app.on('window-all-closed', () => app.quit());

  void app.whenReady().then(() => {
    travarApp(dev && process.env['EKFRASE_GRAVADOR_DEVTOOLS'] === '1');
    const sessao = session.fromPartition('gravador');
    travarPermissoes(sessao);
    servirApp({ sessao, host: 'gravador', pasta: join(DIST, 'pagina') });
    janela = criarJanela({ sessao, host: 'gravador', preload: join(DIST, 'preload.cjs'), titulo: 'Gravador Writer OS', largura: 520, altura: 620, devTools: dev && process.env['EKFRASE_GRAVADOR_DEVTOOLS'] === '1', argumentos: [`--ekfrase-gravador-versao=${VERSAO}`] });
    atualizador?.iniciar();
    pedidos.ligarJanela(janela);
    janela.on('closed', () => {
      janela = null;
    });
  });
}
