// SPDX-License-Identifier: MPL-2.0
/**
 * O ROTEIRO DO MOTOR no Electron de verdade (X12-2): `npm run motor:roteiro`.
 *
 * Monta pacotes de apps de mentira (uma página e um script por app), uma pasta de pacotes com o catálogo assinado por
 * uma chave de TESTE (nunca a da Ekfrase), abre o Motor com um perfil novo e confere:
 *
 *   1. sem nenhum app, nenhuma janela;
 *   2. o pacote mexido é recusado e nada vai ao disco;
 *   3. instalar e abrir: a janela em `app://notas/notas/`, sem Node na página, sem rede, sem janela nova, sem navegar,
 *      sem as teclas do Chromium, sem ler fora da pasta da versão;
 *   4. cada app na sua sessão (`persist:app-<id>`): o que um guarda o outro não lê, e um não pede os arquivos do outro;
 *   5. atualizar guarda a versão de antes e serve a nova;
 *   6. tirar fecha a janela e apaga a pasta;
 *   7. abrir de novo: o castelo (montado com `base: '/'`) abre sozinho em `app://castelo/`, e o guardado na sessão ficou;
 *   8. o castelo de verdade (X12-3, a build do site como pacote): se instala da pasta de pacotes ao ligar, só ele ganha a
 *      ponte do Motor (a lista, abrir, instalar), os pedidos ruins são recusados, e na lista dos apps o instalado abre, o
 *      da pasta mostra o balcão que instala e abre, e o do catálogo e o que não tem pacote mostram o balcão que explica.
 *   9 a 12. a volta atrás, o Writer de verdade, o .ekfr pelo duplo clique e o Motor que se atualiza pela diferença;
 *  13. D4: a primeira busca assim que o castelo desenha (com o "procurando" na tela), o atalho de cada app (criado ao
 *      instalar, uma vez para os de antes, tirado ao desinstalar; `--app=<id>` abre só ele; o atalho velho vira recado) e,
 *      sem internet, a tela que diz isso e oferece a pasta de pacotes.
 *
 *  14. D5: um servidor para o Desktop inteiro (o erro que diz qual, a troca que recarrega os apps, a trava no /api/, os
 *      cookies de cada app) e, com PHP e MariaDB, criar a conta, entrar e mandar um feedback no castelo contra a ponte.
 *  15. X13-5: o castelo contra um Servidor Ekfrase, ao vivo pelo processo principal: a página não abre a rede, o fio cifrado abre
 *      sozinho, fecha ao recarregar e ao trocar de servidor, e volta.
 *
 *  17. M3: o Gravador do Writer OS dentro do Desktop, com discos simulados e sem internet: a janela dele, à parte dos apps, a
 *      imagem que está numa mídia, a gravação, a janela que não fecha no meio, e o processo que grava ao lado do Desktop aberto.
 *
 * Opções: `--sem-montar` (usa o dist/ do Motor e o apps/castelo/dist que existem).
 */
import { spawn, spawnSync } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { createServer, ServerResponse } from 'node:http';
import { createServer as createCanal } from 'node:net';
import { closeSync, cpSync, existsSync, mkdirSync, mkdtempSync, openSync, readdirSync, readFileSync, readSync, rmSync, symlinkSync, truncateSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import type { ElectronApplication, Page } from 'playwright';
import { gerarBlockmap, nomeDoManifesto } from '@ekfrase/atualizacoes';
import { VERSAO_PROTOCOLO } from '@ekfrase/writer-nucleo';
import { montarPacote } from '../../../scripts/pacote-app.ts';
import { criarServidor } from '../../servidor/src/index.ts';
import { arquivosTeste, assinadorTeste, comprimirXz, fat32, imagemTeste, MIB, sha256 } from '../../../tests/gravador/imagem-teste.ts';
import { lerGpt, NOME_BOOT, NOME_DADOS } from '../../writer-os/gravador/src/nucleo/gpt.ts';
import { electron, montar, MOTOR } from './montar.ts';
import ptNucleoJson from '../../../locales/pt-BR/nucleo.json' with { type: 'json' };
import enNucleoJson from '../../../locales/en/nucleo.json' with { type: 'json' };

const ptNucleo = ptNucleoJson as Record<string, string>;
const enNucleo = enNucleoJson as Record<string, string>;

const args = process.argv.slice(2);
let passos = 0;
const falhas: string[] = [];
function ok(cond: unknown, msg: string): void {
  passos++;
  if (cond) console.log(`  ok  ${msg}`);
  else {
    falhas.push(msg);
    console.error(`XX    ${msg}`);
  }
}

const RAIZ = join(MOTOR, '..', '..');
/** A versão do Desktop (o `package.json` do Motor): o "Sobre" do menu a mostra (D2). */
const VERSAO_DO_DESKTOP = (JSON.parse(readFileSync(join(MOTOR, 'package.json'), 'utf8')) as { version: string }).version;
/** Uma história do Writer em `.ekfr` (cópia da `tests/writer-x8/historia-v1.ekfr`, que não vai ao público), para o "Abrir arquivo .ekfr" (D2). */
const HISTORIA_EKFR = join(MOTOR, 'scripts', 'historia-teste.ekfr');
/** O diálogo do sistema no processo principal responde sozinho com este arquivo (null = a pessoa cancelou). */
const escolherNoDialogo = (a: ElectronApplication, caminho: string | null) =>
  a.evaluate(({ dialog }, c) => {
    (dialog as unknown as { showOpenDialog: unknown }).showOpenDialog = async () => (c ? { canceled: false, filePaths: [c] } : { canceled: true, filePaths: [] });
  }, caminho);
/** A pergunta do Desktop (`showMessageBox`) responde sozinha com este botão, e o que ela perguntou fica em `__perguntas` (D5). */
const responderPergunta = (a: ElectronApplication, botao: number) =>
  a.evaluate(({ dialog }, b) => {
    const g = globalThis as unknown as { __perguntas?: string[] };
    g.__perguntas ??= [];
    (dialog as unknown as { showMessageBox: unknown }).showMessageBox = async (_j: unknown, o: { message: string }) => (g.__perguntas!.push(o.message), { response: b });
  }, botao);
const CASTELO = join(RAIZ, 'apps', 'castelo');
const WRITER = join(RAIZ, 'apps', 'writer');
if (!args.includes('--sem-montar')) {
  await montar();
  // o castelo e o Writer de verdade (as mesmas builds do site): o passo ⑧ instala o castelo como pacote, o ⑩ os dois
  for (const pasta of [CASTELO, WRITER]) {
    const r = spawnSync(process.execPath, [join(RAIZ, 'node_modules', 'vite', 'bin', 'vite.js'), 'build', '--logLevel', 'warn'], { cwd: pasta, stdio: 'inherit' });
    if (r.status !== 0) throw new Error(`a build de ${pasta} falhou`);
  }
}
if (!existsSync(join(CASTELO, 'dist', 'index.html'))) throw new Error('apps/castelo/dist não existe: rode sem --sem-montar');
if (!existsSync(join(WRITER, 'dist', 'index.html'))) throw new Error('apps/writer/dist não existe: rode sem --sem-montar');
const trab = mkdtempSync(join(tmpdir(), 'motor-roteiro-'));
/** Onde guardar prints das telas (`EKFRASE_MOTOR_PRINTS=<pasta>`), para ver como ficou. */
const pastaDosPrints = process.env['EKFRASE_MOTOR_PRINTS'] ?? '';
const assinador = assinadorTeste();
writeFileSync(join(trab, 'chave.pub'), assinador.chave);

// ---- os apps de mentira: a página carrega um script da própria build, que diz qual app e qual versão abriu
const manifesto = (id: string, versao: string) => ({ v: 1, id, nome: `nucleo.app.${id}`, versao, apiVersion: 1, donoDe: [], oferece: [], emite: [], pede: [], ekfr: [], castelo: id === 'castelo' ? null : id, encaixes: [] });
function build(id: string, versao: string): string {
  const pasta = join(trab, `build-${id}-${versao}`);
  mkdirSync(join(pasta, 'assets'), { recursive: true });
  const base = id === 'castelo' ? '/' : `/${id}/`;
  writeFileSync(join(pasta, 'index.html'), `<!doctype html><html><head><meta charset="utf-8"><title>${id} ${versao}</title><script type="module" src="${base}assets/app.js"></script></head><body><main>${id} ${versao}</main></body></html>`);
  writeFileSync(join(pasta, 'assets', 'app.js'), `document.documentElement.dataset.app = ${JSON.stringify(`${id}@${versao}`)};\n`);
  return pasta;
}
/** Uma pasta de pacotes com o catálogo assinado. `mexer`: o arquivo daquele app tem um byte trocado (o mesmo tamanho). */
function pastaDePacotes(
  nome: string,
  itens: Array<{ id: string; versao: string; mexer?: boolean; foraDaPasta?: boolean; deVerdade?: { manifesto: unknown; build: string } }>,
  emitido = '2026-12-20',
): string {
  const pasta = join(trab, nome);
  mkdirSync(pasta, { recursive: true });
  const apps = itens.map((i) => {
    const { bytes, item } = i.deVerdade ? montarPacote(i.deVerdade.manifesto, i.deVerdade.build) : montarPacote(manifesto(i.id, i.versao), build(i.id, i.versao));
    const gravar = bytes.slice();
    if (i.mexer) gravar[Math.floor(gravar.length / 2)] = (gravar[Math.floor(gravar.length / 2)] ?? 0) ^ 1;
    if (!i.foraDaPasta) writeFileSync(join(pasta, `${i.id}-${i.versao}.ekfr`), gravar);
    return item;
  });
  const catalogo = Buffer.from(JSON.stringify({ v: 1, emitido, apps }));
  writeFileSync(join(pasta, 'catalogo-apps.json'), catalogo);
  writeFileSync(join(pasta, 'catalogo-apps.json.minisig'), assinador.assinar(catalogo, 'timestamp:1766188800'));
  return pasta;
}

const perfil = join(trab, 'perfil');
/** Um servidor que não responde (a porta 9 deste computador). */
const SEM_SERVIDOR = 'http://127.0.0.1:9/api/v1/';
const pastaDosApps = join(perfil, 'motor', 'apps');
const { _electron } = await import('playwright');
const { ELECTRON_RUN_AS_NODE: _comoNode, ...doSistema } = process.env;
const abrirMotor = (outro?: { perfil: string; pacotes: string; env?: Record<string, string> }, arquivo?: string): Promise<ElectronApplication> =>
  _electron.launch({
    executablePath: electron(),
    args: arquivo ? [MOTOR, arquivo] : [MOTOR],
    env: {
      ...doSistema,
      EKFRASE_MOTOR_PERFIL: outro?.perfil ?? perfil,
      EKFRASE_MOTOR_PACOTES: outro?.pacotes ?? join(trab, 'pacotes-vazia'),
      EKFRASE_MOTOR_CHAVE: join(trab, 'chave.pub'),
      EKFRASE_MOTOR_TESTE: '1',
      // nunca o ekfrase.com nem o Writer de quem roda: um servidor desligado e uma casca vazia
      EKFRASE_MOTOR_SERVIDOR: SEM_SERVIDOR,
      EKFRASE_MOTOR_CASCA: join(trab, 'casca-vazia'),
      ...outro?.env,
    } as Record<string, string>,
  });

let app: ElectronApplication = await abrirMotor();
app.process().stderr?.on('data', (d: Buffer) => process.stdout.write(`   ${d.toString().trim()}\n`));

/** Chama o `globalThis.ekfraseMotor` do processo principal (só existe com EKFRASE_MOTOR_TESTE=1, fora do instalador). */
const motor = <T>(funcao: string, ...a: unknown[]): Promise<T> =>
  app.evaluate(async (_e, [f, x]) => {
    const m = (globalThis as unknown as { ekfraseMotor: Record<string, (...y: unknown[]) => unknown> }).ekfraseMotor;
    return (await m[f as string]!(...(x as unknown[]))) as never;
  }, [funcao, a] as const) as Promise<T>;
const pronto = async () => {
  for (let i = 0; i < 100; i++) {
    if (await app.evaluate(() => typeof (globalThis as unknown as { ekfraseMotor?: { instalar?: unknown } }).ekfraseMotor?.instalar === 'function')) return;
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error('o Motor não ficou pronto');
};
const bloqueados = () => app.evaluate(() => (globalThis as unknown as { ekfraseMotor: { travas: { bloqueado: Array<{ tipo: string; alvo: string }> } } }).ekfraseMotor.travas.bloqueado.map((b) => ({ ...b })));
const janelas = () => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().length);
/** Abre um app e espera a página dele dizer que carregou. */
async function abrirApp(id: string, versao: string): Promise<Page> {
  const nova = app.waitForEvent('window');
  ok(await motor<boolean>('abrir', id), `abre o ${id}`);
  const p = await nova;
  await p.waitForFunction((x) => document.documentElement.dataset['app'] === x, `${id}@${versao}`, { timeout: 15_000 });
  return p;
}
/** O pedaço do `scripts/ambiente.ts` que o passo ⑭ usa. */
type Ambiente = {
  php(): string;
  garantirMariaDB(): Promise<void>;
  banco(nome: string): unknown;
  escreverSegredos(arquivo: string, b: unknown, ambiente: 'teste'): string;
  instalarPonte(segredos: string, args: string[]): string;
  ligarPonte(segredos: string, porta: number): { kill(): boolean };
  esperarPorta(porta: number, segundos: number): Promise<boolean>;
};
type Resultado = { ok: boolean; motivo?: string; app?: { versao: string; anterior: string | null } };

try {
  await pronto();
  // ① sem nenhum app
  ok((await janelas()) === 0, 'sem nenhum app instalado, nenhuma janela');
  ok((await motor<unknown[]>('instalados')).length === 0, 'e a lista dos instalados vazia');

  // ② o pacote mexido (mesmo tamanho, um byte trocado): recusado, nada no disco
  const r0 = await motor<Resultado>('instalar', pastaDePacotes('mexidos', [{ id: 'notas', versao: '0.1.0', mexer: true }]), 'notas');
  ok(!r0.ok && r0.motivo === 'pacote-mexido', `o pacote mexido é recusado (${r0.motivo})`);
  ok(!existsSync(pastaDosApps) || readdirSync(pastaDosApps).length === 0, 'e nada foi gravado na pasta dos apps');

  // ③ instalar e abrir
  const pacotes1 = pastaDePacotes('pacotes-1', [{ id: 'notas', versao: '0.1.0' }, { id: 'biblioteca', versao: '0.1.0' }, { id: 'castelo', versao: '0.1.0' }]);
  ok((await motor<Array<{ id: string }>>('naPasta', pacotes1)).map((a) => a.id).sort().join() === 'biblioteca,castelo,notas', 'a pasta oferece os três apps do catálogo');
  const r1 = await motor<Resultado>('instalar', pacotes1, 'notas');
  ok(r1.ok && r1.app?.versao === '0.1.0', 'instala o notas 0.1.0');
  ok(existsSync(join(pastaDosApps, 'notas', '0.1.0', 'assets', 'app.js')), 'os arquivos ficam em apps/notas/0.1.0/');
  const notas = await abrirApp('notas', '0.1.0');
  ok(notas.url() === 'app://notas/notas/', `a janela abre em app://notas/notas/ (${notas.url()})`);
  ok(await notas.evaluate(() => typeof (globalThis as { require?: unknown }).require === 'undefined' && typeof (globalThis as { process?: unknown }).process === 'undefined'), 'a página não tem Node (nem require, nem process)');
  ok((await notas.evaluate(() => fetch('https://example.com/').then(() => 'chegou', () => 'falhou'))) === 'falhou', 'a página não alcança a internet');
  ok((await notas.evaluate(() => fetch('/api/v1/conta/eu').then((r) => `status ${r.status}`, () => 'falhou'))) === 'falhou', 'sem servidor, o /api/ falha como rede desligada');
  ok((await notas.evaluate(() => fetch('/notas/..%2f..%2f..%2finstalados.json').then((r) => r.status, () => 0))) === 404, 'um caminho com ../ não sai da pasta da versão (404)');
  ok((await notas.evaluate(() => fetch('/notas/assets/nao-existe.js').then((r) => r.status, () => 0))) === 404, 'arquivo que não existe = 404');
  ok((await notas.evaluate(() => fetch('/notas/app/uma-tela').then((r) => r.text()))).includes('notas 0.1.0'), 'uma tela do app (sem extensão) recebe o index.html, como no site');
  ok((await notas.evaluate(() => window.open('https://example.com/') === null)), 'window.open não abre nada');
  await notas.evaluate(() => {
    location.href = 'https://example.com/';
  });
  await notas.waitForTimeout(500);
  ok(notas.url() === 'app://notas/notas/', 'a página não navega para fora');
  // as teclas entram pelo processo principal, como as de um teclado de verdade (as do Playwright passam por fora do
  // before-input-event e não provam a trava; ver tests/casca.spec.ts)
  await notas.evaluate(() => ((window as unknown as { __marca: number }).__marca = 1));
  await app.evaluate(({ BrowserWindow }) => {
    const wc = BrowserWindow.getAllWindows()[0]?.webContents;
    const teclas: [string, ('control' | 'shift')[]][] = [['F5', []], ['R', ['control']], ['I', ['control', 'shift']], ['F12', []]];
    for (const [keyCode, modifiers] of teclas) {
      wc?.sendInputEvent({ type: 'keyDown', keyCode, modifiers });
      wc?.sendInputEvent({ type: 'keyUp', keyCode, modifiers });
    }
  });
  await notas.waitForTimeout(800);
  const b1 = await bloqueados();
  ok(b1.some((b) => b.tipo === 'janela'), 'a janela nova ficou anotada nas travas');
  ok(b1.some((b) => b.tipo === 'navegar' && b.alvo.startsWith('https://example.com')), 'a navegação ficou anotada nas travas');
  ok(b1.filter((b) => b.tipo === 'tecla').length >= 4, `F5, Ctrl+R, Ctrl+Shift+I e F12 são engolidas (${b1.filter((b) => b.tipo === 'tecla').map((b) => b.alvo).join(', ')})`);
  ok((await notas.evaluate(() => (window as unknown as { __marca?: number }).__marca)) === 1, 'F5 e Ctrl+R não recarregaram a página');
  ok(!(await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().some((w) => w.webContents.isDevToolsOpened()))), 'F12 e Ctrl+Shift+I não abrem o DevTools');
  await notas.evaluate(() => localStorage.setItem('quem', 'notas'));

  // ④ uma sessão por app
  ok((await motor<Resultado>('instalar', pacotes1, 'biblioteca')).ok, 'instala a biblioteca 0.1.0');
  const biblioteca = await abrirApp('biblioteca', '0.1.0');
  ok((await biblioteca.evaluate(() => localStorage.getItem('quem'))) === null, 'a biblioteca não lê o que o notas guardou');
  await biblioteca.evaluate(() => localStorage.setItem('quem', 'biblioteca'));
  ok((await notas.evaluate(() => localStorage.getItem('quem'))) === 'notas', 'e o notas segue com o dele');
  ok((await biblioteca.evaluate(() => fetch('app://notas/notas/assets/app.js').then(() => 'chegou', () => 'falhou'))) === 'falhou', 'a biblioteca não pede os arquivos do notas');
  const particoes = await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().map((w) => w.webContents.session.storagePath ?? ''));
  ok(particoes.some((s) => s.endsWith('app-notas')) && particoes.some((s) => s.endsWith('app-biblioteca')), 'as sessões são persist:app-notas e persist:app-biblioteca');

  // ⑤ atualizar
  const pacotes2 = pastaDePacotes('pacotes-2', [{ id: 'notas', versao: '0.2.0' }], '2026-12-21');
  const r2 = await motor<Resultado>('instalar', pacotes2, 'notas');
  ok(r2.ok && r2.app?.versao === '0.2.0' && r2.app.anterior === '0.1.0', 'atualiza o notas para 0.2.0 guardando a 0.1.0');
  ok(readdirSync(join(pastaDosApps, 'notas')).sort().join() === '0.1.0,0.2.0', 'as duas versões ficam na pasta');
  await notas.reload();
  const recarregou = await notas.waitForFunction(() => document.documentElement.dataset['app'] === 'notas@0.2.0', null, { timeout: 15_000 }).then(() => true, () => false);
  ok(recarregou, `ao recarregar, a janela serve a 0.2.0 (${await notas.evaluate(async () => `${document.documentElement.dataset['app']}; ${document.title}; ${await fetch('/notas/assets/app.js', { cache: 'no-store' }).then((r) => r.text())}`)})`);
  const velho = await motor<Resultado>('instalar', pacotes1, 'notas');
  ok(!velho.ok && velho.motivo === 'catalogo', `um catálogo mais velho que o guardado não volta (${velho.motivo})`);

  // ⑥ tirar
  const fechou = notas.waitForEvent('close', { timeout: 10_000 }).then(() => true, () => false);
  ok(await motor<boolean>('tirar', 'notas'), 'tira o notas');
  ok(await fechou, 'a janela do notas fecha');
  ok(!existsSync(join(pastaDosApps, 'notas')), 'a pasta do notas sai do disco');
  ok((await motor<Array<{ id: string }>>('instalados')).map((a) => a.id).join() === 'biblioteca', 'só a biblioteca fica instalada');
  ok((await motor<Resultado>('instalar', pastaDePacotes('pacotes-3', [{ id: 'castelo', versao: '0.1.0' }], '2026-12-22'), 'castelo')).ok, 'instala o castelo 0.1.0');
  ok(JSON.parse(readFileSync(join(perfil, 'motor', 'instalados.json'), 'utf8')).apps.castelo.versao === '0.1.0', 'o registro guarda o castelo');

  // ⑦ abrir de novo
  await app.close();
  app = await abrirMotor();
  const primeira = await app.firstWindow();
  await primeira.waitForFunction(() => document.documentElement.dataset['app'] !== undefined, null, { timeout: 15_000 });
  ok((await primeira.evaluate(() => document.documentElement.dataset['app'])) === 'castelo@0.1.0', 'abrindo de novo, o castelo abre sozinho');
  ok(primeira.url() === 'app://castelo/', `em app://castelo/ (${primeira.url()})`);
  await pronto();
  const biblio2 = await abrirApp('biblioteca', '0.1.0');
  ok((await biblio2.evaluate(() => localStorage.getItem('quem'))) === 'biblioteca', 'o que a biblioteca guardou na sessão dela ficou');
  ok((await janelas()) === 2, 'duas janelas, uma por app');

  // ⑧ o castelo de verdade (X12-3): a mesma build do site, como pacote, na pasta de pacotes de um Motor novo. Ele se
  // instala ao ligar e abre; o notas e o maker estão na pasta (o balcão instala), o writer só no catálogo e a biblioteca em nenhum
  await app.close();
  const casteloDeVerdade = { manifesto: JSON.parse(readFileSync(join(CASTELO, 'ekfrase.app.json'), 'utf8')) as { versao: string }, build: join(CASTELO, 'dist') };
  const pacotesDoCastelo = pastaDePacotes(
    'pacotes-castelo',
    [
      { id: 'castelo', versao: casteloDeVerdade.manifesto.versao, deVerdade: casteloDeVerdade },
      { id: 'notas', versao: '0.1.0' },
      { id: 'maker', versao: '0.1.0' },
      { id: 'writer', versao: '0.1.0', foraDaPasta: true },
    ],
    '2026-12-23',
  );
  // D2b: o "GitHub" de mentira, com um Release motor-v* que traz a biblioteca (que não está na pasta) e o notas
  const doRelease = pastaDePacotes('release-d2b', [{ id: 'notas', versao: '0.1.0' }, { id: 'biblioteca', versao: '0.1.0' }], '2026-12-23');
  // D5: os pacotes chegam em dois pedaços (para ver a barra no meio) e, com `naoChega`, não chegam
  let naoChega = false;
  const github = createServer((req, res) => {
    const porta = (github.address() as { port: number }).port;
    if (req.url?.startsWith('/repos/cyfilho/ekfrase/releases')) {
      const assets = readdirSync(doRelease).map((n) => ({ name: n, browser_download_url: `http://127.0.0.1:${porta}/rel/${n}`, size: readFileSync(join(doRelease, n)).length }));
      res.setHeader('content-type', 'application/json');
      return res.end(JSON.stringify([{ tag_name: 'motor-v0.1.2', draft: false, prerelease: false, assets }]));
    }
    const nome = req.url?.startsWith('/rel/') ? req.url.slice(5) : '';
    if (!/^[a-z0-9.-]+$/.test(nome) || !existsSync(join(doRelease, nome))) {
      res.statusCode = 404;
      return res.end();
    }
    const b = readFileSync(join(doRelease, nome));
    res.setHeader('content-length', String(b.length));
    if (!nome.endsWith('.ekfr')) return res.end(b);
    if (naoChega) return void res.destroy();
    res.write(b.subarray(0, Math.floor(b.length / 2)));
    setTimeout(() => res.end(b.subarray(Math.floor(b.length / 2))), 1_500);
  });
  await new Promise<void>((r) => github.listen(0, '127.0.0.1', r));
  const api = `http://127.0.0.1:${(github.address() as { port: number }).port}`;
  app = await abrirMotor({ perfil: join(trab, 'perfil-castelo'), pacotes: pacotesDoCastelo, env: { EKFRASE_MOTOR_API: api } });
  app.process().stderr?.on('data', (d: Buffer) => process.stdout.write(`   ${d.toString().trim()}\n`));
  const castelo = await app.firstWindow();
  const errosDoCastelo: string[] = [];
  castelo.on('pageerror', (e) => errosDoCastelo.push(String(e)));
  await castelo.waitForSelector('.castelo', { timeout: 20_000 });
  ok(castelo.url() === 'app://castelo/', `o castelo de verdade se instala da pasta ao ligar e abre em app://castelo/ (${castelo.url()})`);
  await pronto();
  ok((await motor<Array<{ id: string }>>('instalados')).map((a) => a.id).join() === 'castelo', 'só o castelo instalado');
  // o primeiro desenho da entrada, sem placa de vídeo (o Linux do CI), já passou dos 5 s
  ok(await castelo.waitForSelector('[data-teste="entrada-desktop"]', { timeout: 20_000 }).then(() => true, () => false), 'a entrada do Desktop ocupa a tela (D3)');
  const telaD3 = await castelo.evaluate(() => {
    const c = document.querySelector<HTMLCanvasElement>('.entrada-desktop canvas');
    const caixa = document.querySelector<HTMLElement>('.entrada-caixa-desktop');
    const links = [...document.querySelectorAll<HTMLAnchorElement>('.entrada-caixa-desktop .entrada-escolhas a')].map((a) => a.getAttribute('href'));
    return {
      canvasA: c?.height ?? 0,
      semH1: !document.querySelector('.entrada h1'),
      temH2: !!caixa?.querySelector('h2')?.textContent?.trim(),
      links,
      semRolagem: document.documentElement.scrollHeight <= window.innerHeight + 1,
    };
  });
  ok(telaD3.canvasA > 208 && telaD3.semH1 && telaD3.temH2 && telaD3.links.join() === '/#/patio,/apps' && telaD3.semRolagem, `a entrada D3 desenha o caminho até embaixo e só a caixa "Como você quer entrar?" (${JSON.stringify(telaD3)})`);
  ok((await castelo.locator('.inicio').count()) === 0, 'e não tem as seções que contam o site');
  const temPonte = await castelo.evaluate(() => {
    const m = (window as unknown as { ekfraseMotor?: Record<string, unknown> }).ekfraseMotor;
    const funcoes = ['apps', 'abrir', 'instalar', 'desinstalar', 'atualizacoes', 'procurar', 'atualizar', 'atualizarPrograma', 'reiniciarPrograma', 'usarModo', 'aoMudar', 'abrirArquivo', 'aoMostrarAtualizacoes', 'recadoDoArquivo', 'aoRecado', 'aoAndar', 'midias', 'opcoesDaMidia', 'escolherMidia', 'largarMidia', 'aoMudarMidias', 'gravador', 'trocarTodos', 'trocarWriter', 'pararTroca', 'trocaDeTodos', 'aoMudarTrocaDeTodos'];
    return !!m && Object.isFrozen(m) && funcoes.every((k) => typeof m[k] === 'function') && Object.keys(m).length === funcoes.length;
  });
  ok(temPonte, 'o castelo ganha window.ekfraseMotor (só as 27 funções da lista, dos apps, das atualizações, do arquivo, das mídias, do Gravador e da troca com todos os apps, congelado)');
  type Lista = { instalados: Array<{ id: string; versao: string; nome?: string }>; oferecidos: Array<{ id: string; versao: string; naPasta: boolean }> };
  const lista = await castelo.evaluate(() => (window as unknown as { ekfraseMotor: { apps(): Promise<unknown> } }).ekfraseMotor.apps()) as Lista;
  ok(lista.instalados.map((m) => `${m.id}@${m.versao}`).join() === `castelo@${casteloDeVerdade.manifesto.versao}` && lista.instalados[0]?.nome === 'nucleo.app.castelo', 'a lista traz o manifesto do castelo instalado');
  const oferecidos = JSON.stringify(lista.oferecidos.map((a) => ({ id: a.id, versao: a.versao, naPasta: a.naPasta })));
  ok(oferecidos === JSON.stringify([{ id: 'maker', versao: '0.1.0', naPasta: true }, { id: 'notas', versao: '0.1.0', naPasta: true }, { id: 'writer', versao: '0.1.0', naPasta: false }]), `e oferece o maker e o notas (na pasta) e o writer (só no catálogo) (${oferecidos})`);
  ok(!JSON.stringify(lista).includes(trab.replace(/\\/g, '\\\\')) && !JSON.stringify(lista).includes(trab), 'nenhum caminho do disco na lista');
  const pedir = (f: string, ...a: unknown[]) => castelo.evaluate(([g, x]) => (window as unknown as { ekfraseMotor: Record<string, (...y: unknown[]) => Promise<unknown>> }).ekfraseMotor[g as string]!(...(x as unknown[])), [f, a] as const);
  ok((await pedir('abrir', 'castelo')) === false, 'o castelo não abre a si mesmo');
  ok((await pedir('abrir', 'notas')) === false, 'nem um app que não está instalado');
  ok(JSON.stringify(await pedir('instalar', '../castelo')) === JSON.stringify({ ok: false, motivo: 'id' }), 'instalar com um id ruim é recusado');
  ok(JSON.stringify(await pedir('instalar', 'castelo')) === JSON.stringify({ ok: false, motivo: 'id' }), 'o castelo não se reinstala pela página');

  // a lista dos apps (/apps) no Motor
  await castelo.evaluate(() => {
    history.pushState(null, '', '/apps');
    dispatchEvent(new PopStateEvent('popstate'));
  });
  await castelo.waitForSelector('[data-teste="apps-motor"]', { timeout: 10_000 });
  ok((await castelo.locator('.cartoes').count()) === 0, 'no Desktop, a lista /apps não tem os cartões do site (D2b: a lista dos apps)');
  // D2 (FB-0071): cara de app, sem rodapé nem nada do site
  ok((await castelo.locator('.ekf-rodape').count()) === 0, 'no Desktop, a lista não tem rodapé');
  ok((await castelo.locator('[data-teste="atualizacoes-motor"]').count()) === 0, 'as atualizações saíram da lista (moram no menu do Desktop)');
  ok((await castelo.locator('.ekf-topo .ekf-marca[href]').count()) === 0, 'a marca do topo não é link para o site');
  // o menu do Desktop: o Sobre (a versão e o código) e as atualizações (X12-4: os três modos, guardados no Motor)
  await castelo.click('[data-teste="menu-desktop"]');
  await castelo.click('[data-teste="desktop-sobre"]');
  const sobre = (await castelo.textContent('[data-teste="sobre-desktop"]')) ?? '';
  ok(sobre.includes(`Ekfrase Desktop ${VERSAO_DO_DESKTOP}`) && sobre.includes('github.com/cyfilho/ekfrase'), `o Sobre do menu diz a versão do Desktop e onde está o código ("${sobre.slice(0, 70)}…")`);
  await castelo.keyboard.press('Escape');
  await castelo.click('[data-teste="menu-desktop"]');
  await castelo.click('[data-teste="desktop-atualizacoes"]');
  await castelo.waitForSelector('[data-teste="atualizacoes-motor"]', { timeout: 5_000 });
  ok((await castelo.locator('[data-teste="atualizacoes-motor"] input[type="radio"]').count()) === 3, 'o menu do Desktop mostra as atualizações, com os três modos');
  await castelo.locator('[data-teste="atualizacoes-motor"] input[value="manual"]').check();
  await castelo.waitForTimeout(300);
  ok((await motor<{ modo: string }>('atualizacoes')).modo === 'manual', 'escolher "Só quando eu mandar" no menu muda o modo no Motor');
  await castelo.keyboard.press('Escape');
  // "Abrir arquivo .ekfr" (D2): o diálogo do sistema; cancelar não faz nada, um arquivo de app não instalado é explicado
  ok(await castelo.isVisible('[data-teste="motor-abrir-arquivo"]'), 'a lista do Desktop tem o "Abrir arquivo .ekfr"');
  const recadoDoArquivo = async (caminho: string | null): Promise<string> => {
    await escolherNoDialogo(app, caminho);
    await castelo.click('[data-teste="motor-abrir-arquivo"]');
    await castelo.waitForFunction(() => !document.querySelector('[data-teste="motor-abrir-arquivo"]')?.hasAttribute('disabled'), null, { timeout: 5_000 });
    await castelo.waitForTimeout(200);
    return ((await castelo.textContent('.abrir-arquivo [role="status"]').catch(() => null)) ?? '').trim();
  };
  ok((await recadoDoArquivo(null)) === '', 'cancelar o diálogo não diz nada');
  const semWriter = await recadoDoArquivo(HISTORIA_EKFR);
  ok(semWriter.includes('Writer') && (await janelas()) === 1, `uma história do Writer, sem o Writer instalado, é explicada e nada abre ("${semWriter}")`);
  const qualquer = join(trab, 'nao-e-ekfr.ekfr');
  writeFileSync(qualquer, 'isto não é um zip');
  const ruim = await recadoDoArquivo(qualquer);
  ok(ruim.length > 10 && (await janelas()) === 1, `um arquivo que não é da família é recusado ("${ruim}")`);
  ok(JSON.stringify(await castelo.evaluate(() => (window as unknown as { ekfraseDesktop: { receber(c: string): Promise<unknown> } }).ekfraseDesktop.receber('00000000-0000-4000-8000-000000000000'))) === 'null', 'receber uma entrega que não existe dá nada');
  ok(JSON.stringify(await pedir('usarModo', 'qualquer')) === 'false', 'um modo que não existe é recusado');
  // D2b: a lista dos apps. Sem busca ainda, só o castelo (a casa) e o notas (o pacote está na pasta)
  const linha = (id: string) => `[data-teste="apps-motor"] [data-teste="app-motor-${id}"]`;
  const idsNaLista = () => castelo.$$eval('[data-teste="apps-motor"] li', (l) => l.map((x) => (x.getAttribute('data-teste') ?? '').replace('app-motor-', '')));
  ok((await idsNaLista()).join() === 'castelo,maker,notas', `a lista mostra o castelo, o maker e o notas, da pasta (${(await idsNaLista()).join()})`);
  ok((await castelo.locator(`${linha('castelo')} button`).count()) === 0, 'o castelo é a casa: sem Desinstalar nem Abrir');
  ok((await castelo.locator(`${linha('notas')} .botao.principal`).count()) === 1, 'o notas tem "Instalar"');
  // um link de app (o castelo pega qualquer <a> na fase de captura): o balcão
  const clicarLink = async (id: string) => {
    await castelo.evaluate((x) => {
      document.getElementById('link-teste')?.remove();
      const a = document.createElement('a');
      a.id = 'link-teste';
      a.href = `/${x}/`;
      a.textContent = x;
      document.body.append(a);
    }, id);
    await castelo.click('#link-teste');
  };
  // o writer: só no catálogo da pasta e fora do Release, o balcão explica e não tem o botão de instalar
  await clicarLink('writer');
  await castelo.waitForSelector('[data-teste="balcao-motor"]', { timeout: 5_000 });
  ok((await castelo.locator('[data-teste="balcao-motor"] .botao.principal').count()) === 0, 'o writer (só no catálogo): o balcão aparece, sem o botão de instalar');
  ok(castelo.url() === 'app://castelo/apps', 'e o castelo não navegou');
  await castelo.keyboard.press('Escape');
  // o balcão some no próximo desenho do Preact: espera até 2 s em vez de contar na mesma hora
  const balcaoFechou = await castelo
    .waitForFunction(() => !document.querySelector('[data-teste="balcao-motor"]'), null, { timeout: 2_000 })
    .then(() => true, () => false);
  ok(balcaoFechou, 'Esc fecha o balcão');
  // a biblioteca: em nenhum lugar
  await clicarLink('biblioteca');
  await castelo.waitForSelector('[data-teste="balcao-motor"]', { timeout: 5_000 });
  const semPacote = (await castelo.textContent('[data-teste="balcao-motor"] p')) ?? '';
  ok((await castelo.locator('[data-teste="balcao-motor"] .botao.principal').count()) === 0 && semPacote.length > 20, `a biblioteca (sem pacote): o balcão explica ("${semPacote.slice(0, 60)}…")`);
  await castelo.click('[data-teste="balcao-motor"] .botao');
  // o maker: na pasta, o balcão oferece instalar
  await clicarLink('maker');
  await castelo.waitForSelector('[data-teste="balcao-motor"] .botao.principal', { timeout: 5_000 });
  ok(true, 'o maker (na pasta): o balcão oferece instalar');
  await castelo.keyboard.press('Escape');
  await castelo.waitForSelector('[data-teste="balcao-motor"]', { state: 'detached', timeout: 2_000 });
  // o notas: na pasta, o balcão instala e o app abre na tela dele
  await clicarLink('notas');
  await castelo.waitForSelector('[data-teste="balcao-motor"] .botao.principal', { timeout: 5_000 });
  const janelaDoNotas = app.waitForEvent('window');
  await castelo.click('[data-teste="balcao-motor"] .botao.principal');
  const notasNoCastelo = await janelaDoNotas;
  await notasNoCastelo.waitForFunction(() => document.documentElement.dataset['app'] === 'notas@0.1.0', null, { timeout: 15_000 });
  ok(notasNoCastelo.url() === 'app://notas/notas/app', `"Instalar" instala o notas da pasta e abre o app (a entrada vira o app: ${notasNoCastelo.url()})`);
  ok(existsSync(join(trab, 'perfil-castelo', 'motor', 'apps', 'notas', '0.1.0', 'index.html')), 'o notas ficou na pasta dos apps do Motor');
  await castelo.waitForFunction(() => !document.querySelector('[data-teste="balcao-motor"]'), null, { timeout: 5_000 });
  ok(true, 'o balcão fecha');
  ok((await notasNoCastelo.evaluate(() => typeof (window as unknown as { ekfraseMotor?: unknown }).ekfraseMotor)) === 'undefined', 'o notas não ganha a ponte do Motor (só o castelo)');
  const desktopNoNotas = await notasNoCastelo.evaluate(() => {
    const d = (window as unknown as { ekfraseDesktop?: { versao?: string; app?: string; versaoDoApp?: string; abrirArquivo?: unknown } }).ekfraseDesktop;
    return d ? { versao: d.versao, app: d.app, versaoDoApp: d.versaoDoApp, abrirArquivo: typeof d.abrirArquivo } : null;
  });
  ok(desktopNoNotas?.versao === VERSAO_DO_DESKTOP && desktopNoNotas.app === 'notas' && desktopNoNotas.versaoDoApp === '0.1.0' && desktopNoNotas.abrirArquivo === 'undefined', `o notas ganha só a ponte do Desktop, com as versões (${JSON.stringify(desktopNoNotas)})`);
  // o menu do Desktop de outro app pede as atualizações: o castelo vem com o painel aberto
  ok((await notasNoCastelo.evaluate(() => (window as unknown as { ekfraseDesktop: { atualizacoes(): Promise<unknown> } }).ekfraseDesktop.atualizacoes())) === true, 'as atualizações pedidas pelo notas vão ao castelo');
  ok(await castelo.waitForSelector('[data-teste="atualizacoes-motor"]', { timeout: 5_000 }).then(() => true, () => false), 'e o castelo abre o menu do Desktop nas atualizações');
  // o Esc da Janela só vale depois do useEffect dela (depois do desenho): um Esc logo que ela aparece pode cair antes e o menu
  // fica aberto (no motor-v0.1.2, no Windows do CI da tag, a lista do menu e a da página contaram em dobro). Aperta e espera
  // sumir, até 3 vezes; se nem assim, fecha pelo X (e diz no log, para não esconder um Esc quebrado).
  const sumiu = () =>
    castelo.waitForFunction(() => !document.querySelector('.ekf-janela'), null, { timeout: 1_000 }).then(() => true, () => false);
  const fecharJanela = async () => {
    for (let i = 0; i < 3; i++) {
      await castelo.keyboard.press('Escape');
      if (await sumiu()) return;
    }
    console.log('  (aviso) o Esc não fechou o menu do Desktop em 3 tentativas; fechando pelo X');
    await castelo.click('.ekf-janela .ekf-fechar');
    if (!(await sumiu())) throw new Error('o menu do Desktop não fechou nem com Esc nem com o X');
  };
  await fecharJanela();
  // D2b: e os apps (o "Apps" do menu do Desktop de outro app): o castelo abre o menu na lista
  ok((await notasNoCastelo.evaluate(() => (window as unknown as { ekfraseDesktop: { apps(): Promise<unknown> } }).ekfraseDesktop.apps())) === true, 'os apps pedidos pelo notas vão ao castelo');
  ok(await castelo.waitForSelector('.ekf-janela [data-teste="apps-motor"]', { timeout: 5_000 }).then(() => true, () => false), 'e o castelo abre o menu do Desktop na lista dos apps');
  await fecharJanela();
  await castelo.waitForSelector(`${linha('notas')} button:not(.principal)`, { timeout: 5_000 });
  ok((await castelo.locator(`${linha('notas')} button`).count()) === 2, 'depois de instalar, o notas tem Abrir e Desinstalar');
  // Abrir de novo: não abre outra janela, traz a do notas para a frente
  await castelo.locator(`${linha('notas')} button`).first().click();
  await castelo.waitForTimeout(500);
  ok((await janelas()) === 2, 'o notas instalado abre direto, sem janela nova');
  ok((await pedir('abrir', 'notas', '//evil/x')) === false, 'abrir com um caminho de fora do app é recusado');
  ok((await pedir('desinstalar', 'castelo', false)) === false, 'o castelo não se desinstala pela página');
  ok((await pedir('desinstalar', '../notas', false)) === false, 'nem um id ruim');

  // D2b: o Release. "Procurar agora" acha a biblioteca, que não está na pasta; "Instalar" baixa, confere e instala
  await pedir('procurar');
  await castelo.waitForSelector(linha('biblioteca'), { timeout: 10_000 });
  ok((await idsNaLista()).join() === 'castelo,notas,biblioteca,maker', `depois da busca, a biblioteca do Release entra na lista (${(await idsNaLista()).join()})`);
  const textoBiblio = ((await castelo.textContent(`${linha('biblioteca')} small`)) ?? '').trim();
  ok(/0\.1\.0/.test(textoBiblio) && /MB/.test(textoBiblio), `com a versão e o tamanho ("${textoBiblio}")`);
  // D5: a barra. Primeiro o erro (o pacote que não chega), no lugar dela, com o "Tentar de novo"
  await castelo.evaluate(() => {
    const w = window as unknown as { __andou: unknown[]; ekfraseMotor: { aoAndar(f: (a: unknown) => void): void } };
    w.__andou = [];
    w.ekfraseMotor.aoAndar((a) => w.__andou.push(a));
  });
  type Andou = { id: string; fase: string; pct: number };
  const andou = () => castelo.evaluate(() => (window as unknown as { __andou: unknown[] }).__andou.splice(0)) as Promise<Andou[]>;
  const fasesDe = (l: Andou[]) => l.map((a) => a.fase).filter((f, i, t) => f !== t[i - 1]).join();
  naoChega = true;
  await castelo.click(`${linha('biblioteca')} .botao.principal`);
  ok(await castelo.waitForSelector(`${linha('biblioteca')} [data-teste="falha-biblioteca"] [role="alert"]`, { timeout: 40_000 }).then(() => true, () => false), 'o pacote que não chega: o erro aparece na linha do app');
  ok((await castelo.locator('[data-teste="andamento-biblioteca"]').count()) === 0 && fasesDe(await andou()).endsWith('erro'), 'no lugar da barra');
  naoChega = false;
  await castelo.click('[data-teste="falha-biblioteca"] button');
  const barra = `${linha('biblioteca')} [role="progressbar"]`;
  const noMeio = await castelo.waitForFunction((s) => Number(document.querySelector(s)?.getAttribute('aria-valuenow') ?? 0) > 5, barra, { timeout: 10_000 }).then(() => true, () => false);
  const lido = await castelo.evaluate((s) => {
    const b = document.querySelector(s);
    return { agora: Number(b?.getAttribute('aria-valuenow')), texto: b?.getAttribute('aria-valuetext') ?? '', travado: (b?.closest('li')?.querySelector('button.principal') as HTMLButtonElement | null)?.disabled };
  }, barra);
  ok(noMeio && lido.agora > 5 && lido.agora < 100 && lido.texto.includes('MB') && lido.travado === true, `"Tentar de novo" baixa: a barra anda pelos bytes, o leitor de tela a lê e o botão fica travado (${JSON.stringify(lido)})`);
  await castelo.waitForSelector(`${linha('biblioteca')} button:not(.principal)`, { timeout: 15_000 });
  const aoInstalar = await andou();
  ok(fasesDe(aoInstalar) === 'baixando,conferindo,instalando,fim' && aoInstalar.every((a, i) => i === 0 || a.pct >= aoInstalar[i - 1]!.pct), `as fases na ordem, e o número só cresce (${fasesDe(aoInstalar)})`);
  ok(existsSync(join(trab, 'perfil-castelo', 'motor', 'apps', 'biblioteca', '0.1.0', 'index.html')), '"Instalar" baixa a biblioteca do Release e instala');
  ok(((await castelo.textContent('[data-teste="apps-motor"] [role="status"]')) ?? '').length > 5, 'e a lista diz que instalou');

  // D2b: desinstalar guardando os dados; instalar de novo e achar os dados
  await notasNoCastelo.evaluate(() => localStorage.setItem('quem', 'notas'));
  const desinstalar = async (id: string, guardar: boolean) => {
    await castelo.locator(`${linha(id)} button`).last().click();
    await castelo.waitForSelector('[data-teste="desinstalar-motor"]', { timeout: 5_000 });
    ok((await castelo.isChecked('[data-teste="desinstalar-guardar"]')) === true, `desinstalar o ${id}: "Guardar meus dados" vem marcado`);
    if (!guardar) await castelo.uncheck('[data-teste="desinstalar-guardar"]');
    await castelo.click('[data-teste="desinstalar-confirmar"]');
    await castelo.waitForSelector(`${linha(id)} .botao.principal`, { timeout: 10_000 });
  };
  await andou();
  await desinstalar('notas', true);
  const aoTirar = await andou();
  ok(fasesDe(aoTirar) === 'tirando,fim' && aoTirar.at(-1)?.pct === 100, `a barra de desinstalar vai até o fim (${fasesDe(aoTirar)})`);
  ok(!existsSync(join(trab, 'perfil-castelo', 'motor', 'apps', 'notas')), 'o notas sai do disco');
  ok((await janelas()) === 1, 'e a janela dele fecha');
  ok((await motor<Array<{ id: string }>>('instalados')).map((a) => a.id).sort().join() === 'biblioteca,castelo', 'e do registro');
  const reabrir = async (): Promise<Page> => {
    await castelo.click(`${linha('notas')} .botao.principal`);
    await castelo.waitForSelector(`${linha('notas')} button:not(.principal)`, { timeout: 15_000 });
    const nova = app.waitForEvent('window');
    await castelo.locator(`${linha('notas')} button`).first().click();
    const p = await nova;
    await p.waitForFunction(() => document.documentElement.dataset['app'] === 'notas@0.1.0', null, { timeout: 15_000 });
    return p;
  };
  let notasDeNovo = await reabrir();
  ok((await notasDeNovo.evaluate(() => localStorage.getItem('quem'))) === 'notas', 'instalado de novo, o notas acha o que tinha guardado');
  // desinstalar sem guardar: os dados da sessão dele saem
  await desinstalar('notas', false);
  notasDeNovo = await reabrir();
  ok((await notasDeNovo.evaluate(() => localStorage.getItem('quem'))) === null, 'desinstalado sem "Guardar meus dados", o notas volta vazio');
  await notasDeNovo.close();
  // os links do castelo para as páginas dele continuam trocando de tela (o passeio)
  await castelo.evaluate(() => {
    history.pushState(null, '', '/#/patio');
    dispatchEvent(new PopStateEvent('popstate'));
  });
  await castelo.waitForSelector('canvas', { timeout: 10_000 });
  ok(castelo.url() === 'app://castelo/#/patio', 'o passeio do castelo abre no Motor');
  ok(errosDoCastelo.length === 0, `nenhum erro na página do castelo (${errosDoCastelo.join(' | ').slice(0, 300)})`);
  const recusas = (await bloqueados()).filter((b) => b.tipo === 'ponte');
  ok(recusas.length === 0, `nenhum pedido do castelo recusado pelo Motor (${recusas.map((b) => b.alvo).join(', ')})`);

  github.close();

  // ⑨ a volta atrás (X12-4): uma versão nova que não desenha nada (um #app vazio e um script que quebra) não diz que
  // abriu; em ESPERA (3 s aqui), o Motor volta à anterior, a janela abre nela e aquela versão nunca mais se tenta
  await app.close();
  const perfilVolta = join(trab, 'perfil-volta');
  app = await abrirMotor({ perfil: perfilVolta, pacotes: join(trab, 'pacotes-vazia'), env: { EKFRASE_MOTOR_ESPERA: '3000' } });
  app.process().stderr?.on('data', (d: Buffer) => process.stdout.write(`   ${d.toString().trim()}\n`));
  await pronto();
  type Registro = { apps: Record<string, { versao: string; anterior?: string; pendente?: boolean; naoTentar?: Array<{ versao: string; motor: string }> }> };
  const registro = () => (JSON.parse(readFileSync(join(perfilVolta, 'motor', 'instalados.json'), 'utf8')) as Registro).apps['notas']!;
  ok((await motor<Resultado>('instalar', pastaDePacotes('volta-1', [{ id: 'notas', versao: '0.1.0' }], '2026-12-20'), 'notas')).ok, 'instala o notas 0.1.0');
  const notasVolta = await abrirApp('notas', '0.1.0');
  const quebrado = join(trab, 'build-notas-quebrado');
  mkdirSync(quebrado, { recursive: true });
  writeFileSync(join(quebrado, 'index.html'), '<!doctype html><html><head><meta charset="utf-8"><title>notas quebrado</title></head><body><div id="app"></div><script type="module">throw new Error("quebrou")</script></body></html>');
  const pastaQuebrada = pastaDePacotes('volta-2', [{ id: 'notas', versao: '0.2.0', deVerdade: { manifesto: manifesto('notas', '0.2.0'), build: quebrado } }], '2026-12-21');
  const rq = await motor<Resultado & { app?: { pendente?: boolean } }>('instalar', pastaQuebrada, 'notas');
  ok(rq.ok && rq.app?.versao === '0.2.0' && rq.app.pendente === true, 'a 0.2.0 (quebrada) instala ao lado, pendente');
  await notasVolta.reload();
  ok((await notasVolta.title()) === 'notas quebrado', 'ao recarregar, a janela abre a 0.2.0 quebrada');
  const voltou = await notasVolta.waitForFunction(() => document.documentElement.dataset['app'] === 'notas@0.1.0', null, { timeout: 15_000 }).then(() => true, () => false);
  ok(voltou, 'a 0.2.0 não disse que abriu: em 3 s a janela volta sozinha à 0.1.0');
  const r9 = registro();
  ok(r9.versao === '0.1.0' && !r9.pendente && (r9.naoTentar ?? []).some((x) => x.versao === '0.2.0'), `o registro volta à 0.1.0 e anota a 0.2.0, que este Motor não tenta mais (${JSON.stringify(r9)})`);
  ok(!existsSync(join(perfilVolta, 'motor', 'apps', 'notas', '0.2.0')), 'a pasta da 0.2.0 sai do disco');
  const voltas = (await motor<{ voltas: Array<{ id: string; falhou: string; versao: string }> }>('atualizacoes')).voltas;
  ok(JSON.stringify(voltas) === JSON.stringify([{ id: 'notas', falhou: '0.2.0', versao: '0.1.0' }]), 'as atualizações guardam a volta, para o castelo contar');
  const denovo = await motor<Resultado>('instalar', pastaQuebrada, 'notas');
  ok(!denovo.ok && denovo.motivo === 'nada-novo', `a 0.2.0 não instala de novo (${denovo.motivo})`);
  // a seguinte, boa: desenha, diz que abriu e se confirma
  ok((await motor<Resultado>('instalar', pastaDePacotes('volta-3', [{ id: 'notas', versao: '0.3.0' }], '2026-12-22'), 'notas')).ok, 'a 0.3.0 (boa) instala ao lado');
  ok(registro().pendente === true, 'e fica pendente até abrir');
  await notasVolta.reload();
  await notasVolta.waitForFunction(() => document.documentElement.dataset['app'] === 'notas@0.3.0', null, { timeout: 15_000 });
  let confirmou = false;
  for (let i = 0; i < 50 && !confirmou; i++) {
    confirmou = !registro().pendente;
    if (!confirmou) await notasVolta.waitForTimeout(100);
  }
  ok(confirmou, 'a 0.3.0 desenhou: o preload avisa e o Motor a confirma');
  await notasVolta.waitForTimeout(3500);
  ok((await notasVolta.evaluate(() => document.documentElement.dataset['app'])) === 'notas@0.3.0' && registro().versao === '0.3.0', 'passada a espera, a 0.3.0 continua');
  // D5 (o castelo 0.1.3 no notebook do Alcy): uma versão boa que chega com a janela aberta, e a pessoa só troca de tela. A
  // página é a mesma, da 0.3.0: a 0.4.0 fica pendente até a página carregar de novo, e nada volta atrás
  ok((await motor<Resultado>('instalar', pastaDePacotes('volta-4', [{ id: 'notas', versao: '0.4.0' }], '2026-12-23'), 'notas')).ok, 'a 0.4.0 (boa) chega com a janela da 0.3.0 aberta');
  await notasVolta.evaluate(() => {
    location.hash = '#/outra-tela';
    history.pushState(null, '', '/notas/app/mais-uma');
  });
  await notasVolta.waitForTimeout(4000);
  const r10 = registro();
  ok(r10.versao === '0.4.0' && r10.pendente === true && !(r10.naoTentar ?? []).some((x) => x.versao === '0.4.0'), `trocar de tela não derruba a versão nova (${JSON.stringify(r10)})`);
  ok((await notasVolta.evaluate(() => fetch('/notas/assets/app.js', { cache: 'no-store' }).then((r) => r.text()))).includes('0.3.0'), 'e a janela aberta segue servida da versão dela');
  await notasVolta.reload();
  ok(await notasVolta.waitForFunction(() => document.documentElement.dataset['app'] === 'notas@0.4.0', null, { timeout: 15_000 }).then(() => true, () => false), 'ao carregar de novo, abre a 0.4.0');
  let confirmou4 = false;
  for (let i = 0; i < 50 && !confirmou4; i++) {
    confirmou4 = !registro().pendente;
    if (!confirmou4) await notasVolta.waitForTimeout(100);
  }
  ok(confirmou4, 'que se confirma');

  // ⑩ o Writer de verdade no Motor (X12-5): na primeira vez, só o castelo se instala da pasta de pacotes (D2b: nenhum app
  // vem instalado; a pessoa instala o Writer pela lista dos apps); o Writer abre na escolha da pasta, cria a senha, escreve sem conta, e a pasta fica tomada (em-uso.json)
  // até a janela fechar. Depois, um Motor novo herda a pasta do Writer de antes (o casca.json do perfil dele) e abre com a
  // mesma senha. O botão do modo jogo traz a janela do castelo.
  await app.close();
  const SENHA = 'senha do roteiro 1';
  const writerDeVerdade = { manifesto: JSON.parse(readFileSync(join(WRITER, 'ekfrase.app.json'), 'utf8')) as { versao: string }, build: join(WRITER, 'dist') };
  const pacotesComWriter = pastaDePacotes(
    'pacotes-writer',
    [
      { id: 'castelo', versao: casteloDeVerdade.manifesto.versao, deVerdade: casteloDeVerdade },
      { id: 'writer', versao: writerDeVerdade.manifesto.versao, deVerdade: writerDeVerdade },
    ],
    '2026-12-24',
  );
  const documentos = join(trab, 'Documentos');
  const pastaDosTextos = join(documentos, 'Ekfrase Writer');
  const comWriter = (nome: string, casca: string) => ({
    perfil: join(trab, nome),
    pacotes: pacotesComWriter,
    env: { EKFRASE_MOTOR_CASCA: casca, EKFRASE_MOTOR_WRITER_DOCUMENTOS: documentos, EKFRASE_MOTOR_WRITER_SERVIDOR: 'http://127.0.0.1:9/api/v1/' },
  });
  mkdirSync(join(trab, 'casca-vazia'), { recursive: true });
  app = await abrirMotor(comWriter('perfil-writer', join(trab, 'casca-vazia')));
  app.process().stderr?.on('data', (d: Buffer) => process.stdout.write(`   ${d.toString().trim()}\n`));
  await app.firstWindow();
  await pronto();
  ok((await motor<Array<{ id: string }>>('instalados')).map((a) => a.id).join() === 'castelo', 'na primeira vez, só o castelo se instala da pasta de pacotes (D2b: o Writer não vem instalado)');
  ok((await motor<Resultado>('instalar', pacotesComWriter, 'writer')).ok, 'a pessoa instala o Writer');
  const abrirOWriter = async (): Promise<Page> => {
    const nova = app.waitForEvent('window');
    ok(await motor<boolean>('abrir', 'writer'), 'abre o Writer');
    const p = await nova;
    p.on('pageerror', (e) => falhas.push(`erro na página do Writer: ${String(e)}`));
    return p;
  };
  let w = await abrirOWriter();
  ok(await w.waitForSelector('[data-teste="casca-pasta"]', { timeout: 20_000 }).then(() => true, () => false), `o Writer abre em app://writer/ na escolha da pasta (${w.url()})`);
  ok(w.url().startsWith('app://writer/writer/'), 'no mesmo caminho do site');
  const pontes = await w.evaluate(() => {
    const c = (window as unknown as { ekfraseCasca?: { motor?: boolean; abrirCastelo?: unknown; os?: unknown; atualizacoes?: unknown } }).ekfraseCasca;
    return { casca: !!c, motor: c?.motor === true, castelo: typeof c?.abrirCastelo === 'function', os: c?.os === undefined || c?.os === false, atualizacoes: !c?.atualizacoes, ekfraseMotor: 'ekfraseMotor' in window };
  });
  ok(pontes.casca && pontes.motor && pontes.castelo && pontes.os && pontes.atualizacoes && !pontes.ekfraseMotor, `a página do Writer tem a ponte da casca com motor e abrirCastelo, sem a do sistema, sem a das atualizações e sem o window.ekfraseMotor (${JSON.stringify(pontes)})`);
  await w.click('[data-teste="casca-sugerida"]');
  await w.waitForSelector('[data-teste="casca-criar-senha"]', { timeout: 10_000 });
  await w.fill('[data-teste="casca-senha"]', SENHA);
  await w.fill('[data-teste="casca-senha-repetir"]', SENHA);
  await w.press('[data-teste="casca-senha-repetir"]', 'Enter');
  ok(await w.waitForSelector('[data-teste="casca-espelho"]', { timeout: 15_000 }).then(() => true, () => false), 'cria a senha na pasta sugerida e pergunta do espelho .md');
  ok(existsSync(join(pastaDosTextos, 'ekfrase.json')) && existsSync(join(pastaDosTextos, 'dados', 'em-uso.json')), 'a pasta dos textos tem o marcador e está tomada (dados/em-uso.json)');
  const marca = JSON.parse(readFileSync(join(pastaDosTextos, 'dados', 'em-uso.json'), 'utf8')) as { quem?: string };
  ok(marca.quem === 'Ekfrase', `quem tomou é o Ekfrase (${marca.quem})`);
  await w.click('[data-teste="casca-espelho-sempre"]');
  await w.waitForSelector('[data-teste="entrada-outra-forma"]', { timeout: 15_000 });
  ok((await w.$('[data-teste="entrada-computador"]')) === null, 'no Motor, a tela inicial do Writer não oferece baixar o app');
  ok((await w.$('[data-teste="aviso-novo-ekfrase"]')) === null, 'no Motor, nada de "Baixe o novo Ekfrase"');
  const telaInicial = (await w.textContent('body')) ?? '';
  ok((await w.locator('.ekf-rodape').count()) === 0 && !/no navegador|na web/i.test(telaInicial), 'a tela inicial do Writer no Desktop não tem rodapé nem fala de navegador ou de web (FB-0071)');
  ok((await w.locator('[data-teste="menu-desktop"]').count()) === 1, 'e tem o menu do Desktop no topo');
  await w.click('[data-teste="entrada-outra-forma"]');
  ok(await w.waitForSelector('[data-teste="tela-estante"]', { timeout: 20_000 }).then(() => true, () => false), '"escrever sem conta" abre a estante');
  // D2: o "Abrir arquivo .ekfr" do castelo entrega a história ao Writer, que já está aberto (sem recarregar a página)
  const casteloDoWriter = app.windows().find((p) => p.url().startsWith('app://castelo/'));
  if (!casteloDoWriter) ok(false, 'a janela do castelo está aberta');
  else {
    await casteloDoWriter.evaluate(() => {
      history.pushState(null, '', '/apps');
      dispatchEvent(new PopStateEvent('popstate'));
    });
    await casteloDoWriter.waitForSelector('[data-teste="motor-abrir-arquivo"]', { timeout: 10_000 });
    await escolherNoDialogo(app, HISTORIA_EKFR);
    await w.evaluate(() => void ((window as unknown as { __mesmaPagina?: boolean }).__mesmaPagina = true));
    await casteloDoWriter.click('[data-teste="motor-abrir-arquivo"]');
    const abriu = await w.waitForFunction(() => document.body.textContent?.includes('O farol do fim do mundo'), null, { timeout: 20_000 }).then(() => true, () => false);
    ok(abriu, 'o arquivo do castelo abre no Writer: a história entra');
    ok((await w.evaluate(() => (window as unknown as { __mesmaPagina?: boolean }).__mesmaPagina)) === true, 'sem recarregar a página do Writer');
    const recado = ((await casteloDoWriter.textContent('.abrir-arquivo [role="status"]').catch(() => null)) ?? '').trim();
    ok(recado.includes('Writer'), `e o castelo diz onde abriu ("${recado}")`);
  }
  // o botão do modo jogo traz o castelo (a janela dele, que já estava aberta, vem para a frente)
  ok((await w.evaluate(() => (window as unknown as { ekfraseCasca: { abrirCastelo(): Promise<boolean> } }).ekfraseCasca.abrirCastelo())) === true, 'o modo jogo do Writer traz o castelo');
  // fechar a janela do Writer tranca a pasta e solta a marca
  const writerFechou = w.waitForEvent('close', { timeout: 20_000 }).then(() => true, () => false);
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().find((j) => j.webContents.getURL().startsWith('app://writer/'))?.close());
  ok(await writerFechou, 'a janela do Writer fecha');
  let solta = false;
  for (let i = 0; i < 50 && !solta; i++) {
    solta = !existsSync(join(pastaDosTextos, 'dados', 'em-uso.json'));
    if (!solta) await new Promise((r) => setTimeout(r, 100));
  }
  ok(solta, 'fechado o Writer, a pasta fica livre (em-uso.json sai)');
  await app.close();

  // o Writer de antes (a casca) lembrava esta pasta: um Motor novo a herda na primeira vez
  const cascaDeAntes = join(trab, 'casca-de-antes');
  mkdirSync(cascaDeAntes, { recursive: true });
  writeFileSync(join(cascaDeAntes, 'casca.json'), JSON.stringify({ pasta: pastaDosTextos, servidor: 'http://127.0.0.1:9/api/v1/' }));
  app = await abrirMotor(comWriter('perfil-herda', cascaDeAntes));
  app.process().stderr?.on('data', (d: Buffer) => process.stdout.write(`   ${d.toString().trim()}\n`));
  await app.firstWindow();
  await pronto();
  const instalou = await motor<Resultado>('instalar', pacotesComWriter, 'writer');
  ok(instalou.ok, `instala o Writer no Motor novo (${JSON.stringify(instalou).slice(0, 200)})`);
  w = await abrirOWriter();
  ok(await w.waitForSelector('[data-teste="casca-abrir"]', { timeout: 20_000 }).then(() => true, () => false), 'o Motor novo herda a pasta do Writer de antes: pede a senha para abrir');
  const herdado = JSON.parse(readFileSync(join(trab, 'perfil-herda', 'writer', 'casca.json'), 'utf8')) as { pasta?: string };
  ok(herdado.pasta === pastaDosTextos, 'o casca.json do Motor guarda a pasta herdada');
  await w.fill('[data-teste="casca-senha"]', SENHA);
  await w.press('[data-teste="casca-senha"]', 'Enter');
  ok(await w.waitForSelector('[data-teste="entrada-outra-forma"], [data-teste="tela-estante"]', { timeout: 20_000 }).then(() => true, () => false), 'a mesma senha abre a mesma pasta');
  await app.close();

  // ⑪ D2c: o duplo clique num .ekfr. O Motor fechado liga com o caminho no argumento e abre direto o app dono (a entrega
  // presa a ele), sem passar pelo castelo
  app = await abrirMotor(comWriter('perfil-writer', join(trab, 'casca-vazia')), HISTORIA_EKFR);
  app.process().stderr?.on('data', (d: Buffer) => process.stdout.write(`   ${d.toString().trim()}\n`));
  const janelaDoArquivo = await app.firstWindow();
  await pronto();
  ok(/^app:\/\/writer\/writer\/app\/abrir\/[a-f0-9-]{36}$/.test(janelaDoArquivo.url()), `o Motor ligado com uma história no argumento abre o Writer na entrega (${janelaDoArquivo.url()})`);
  ok((await janelas()) === 1, 'e só ele: o castelo não abre');
  // com o Motor aberto, outro Motor (o segundo duplo clique) passa o arquivo a este e fecha; um arquivo que não abre vira
  // recado do castelo, que abre na lista
  const estranho = join(trab, 'estranho.ekfr');
  writeFileSync(estranho, 'isto não é um zip');
  const casteloAbre = app.waitForEvent('window', { timeout: 20_000 });
  const segundo = spawnSync(electron(), [MOTOR, estranho], {
    env: { ...doSistema, EKFRASE_MOTOR_PERFIL: join(trab, 'perfil-writer'), EKFRASE_MOTOR_PACOTES: pacotesComWriter, EKFRASE_MOTOR_CHAVE: join(trab, 'chave.pub'), EKFRASE_MOTOR_TESTE: '1' },
    timeout: 30_000,
  });
  ok(segundo.status === 0, `o segundo Motor passa o arquivo e fecha (saída ${segundo.status})`);
  const casteloDoRecado = await casteloAbre.catch(() => null);
  if (!casteloDoRecado) ok(false, 'o castelo abre para dizer o que aconteceu');
  else {
    const recado = await casteloDoRecado.waitForSelector('.abrir-arquivo [role="status"]', { timeout: 15_000 }).then((x) => x.textContent(), () => '');
    ok(casteloDoRecado.url() === 'app://castelo/apps' && (recado ?? '').trim().length > 10, `o castelo abre na lista e diz por que não abriu ("${(recado ?? '').trim()}")`);
  }
  ok((await janelas()) === 2, 'o Writer continua aberto, e nada mais abre');
  await app.close();

  // ⑫ X12-6: o próprio Motor se atualiza baixando só a diferença (.blockmap + lacre minisign), mostra a bolinha discreta na
  // engrenagem do topo em todo app aberto (Castelo e Writer) e, no "Reiniciar para atualizar", fecha o Writer salvando e
  // soltando a pasta antes de aplicar e sair.
  const mioloElectron = randomBytes(2_400_000);
  const binAntigo = Buffer.concat([randomBytes(16_000), mioloElectron, randomBytes(14_000)]);
  const binNovo = Buffer.concat([randomBytes(17_500), mioloElectron, randomBytes(15_200)]);
  const shaNovo = createHash('sha256').update(binNovo).digest('hex');
  const pastaDif = join(trab, 'programa-dif');
  mkdirSync(pastaDif, { recursive: true });
  const caminhoBase = join(pastaDif, 'base-0.1.3.exe');
  const caminhoNovo = join(pastaDif, 'Ekfrase-Setup.exe');
  const caminhoMapa = join(pastaDif, 'Ekfrase-Setup.exe.blockmap');
  const caminhoAlvo = join(pastaDif, 'instalado.exe');
  const caminhoRelato = join(pastaDif, 'relato.txt');
  writeFileSync(caminhoBase, binAntigo);
  writeFileSync(caminhoNovo, binNovo);
  await gerarBlockmap(caminhoNovo, caminhoMapa);
  const bytesMapa = readFileSync(caminhoMapa);
  const shaMapa = createHash('sha256').update(bytesMapa).digest('hex');
  const manNome = nomeDoManifesto('ekfrase-motor', '0.2.0');
  const manBytes = Buffer.from(
    JSON.stringify({
      app: 'ekfrase-motor',
      versao: '0.2.0',
      canal: 'estavel',
      arquivos: [
        { papel: 'windows', nome: 'Ekfrase-Setup.exe', tamanho: binNovo.length, sha256: shaNovo },
        { papel: 'windows.blockmap', nome: 'Ekfrase-Setup.exe.blockmap', tamanho: bytesMapa.length, sha256: shaMapa },
      ],
    }),
  );
  const manSig = Buffer.from(assinador.assinar(manBytes, 'Ekfrase 0.2.0 atualizacao'));
  const catBytes = readFileSync(join(pacotesComWriter, 'catalogo-apps.json'));
  const catSig = readFileSync(join(pacotesComWriter, 'catalogo-apps.json.minisig'));
  const arqsRelease = new Map<string, Buffer>([
    ['catalogo-apps.json', catBytes],
    ['catalogo-apps.json.minisig', catSig],
    ['Ekfrase-Setup.exe', binNovo],
    ['Ekfrase-Setup.exe.blockmap', bytesMapa],
    [manNome, manBytes],
    [`${manNome}.minisig`, manSig],
  ]);
  let bytesExeTransferidos = 0;
  const ghDif = createServer((req, res) => {
    const porta = (ghDif.address() as { port: number }).port;
    const u = req.url ?? '';
    if (u.startsWith('/repos/cyfilho/ekfrase/releases')) {
      const assets = [...arqsRelease.entries()].map(([name, b]) => ({
        name,
        browser_download_url: `http://127.0.0.1:${porta}/rel/${name}`,
        size: b.length,
      }));
      res.setHeader('content-type', 'application/json');
      return res.end(JSON.stringify([{ tag_name: 'motor-v0.2.0', draft: false, prerelease: false, assets }]));
    }
    const nome = u.startsWith('/rel/') ? u.slice(5) : '';
    const b = arqsRelease.get(nome);
    if (!b) {
      res.statusCode = 404;
      return res.end();
    }
    const m = /^bytes=(\d+)-(\d+)?$/.exec(req.headers.range ?? '');
    if (m) {
      const ini = Number(m[1]);
      const fim = m[2] !== undefined ? Math.min(Number(m[2]), b.length - 1) : b.length - 1;
      const fatia = b.subarray(ini, fim + 1);
      if (nome === 'Ekfrase-Setup.exe') bytesExeTransferidos += fatia.length;
      res.writeHead(206, { 'content-length': String(fatia.length), 'content-range': `bytes ${ini}-${fim}/${b.length}` });
      return res.end(fatia);
    }
    if (nome === 'Ekfrase-Setup.exe') bytesExeTransferidos += b.length;
    res.setHeader('content-length', String(b.length));
    res.end(b);
  });
  await new Promise<void>((r) => ghDif.listen(0, '127.0.0.1', r));
  const apiDif = `http://127.0.0.1:${(ghDif.address() as { port: number }).port}`;

  app = await abrirMotor({
    perfil: join(trab, 'perfil-writer'),
    pacotes: pacotesComWriter,
    env: {
      EKFRASE_MOTOR_CASCA: join(trab, 'casca-vazia'),
      EKFRASE_MOTOR_WRITER_DOCUMENTOS: documentos,
      EKFRASE_MOTOR_WRITER_SERVIDOR: 'http://127.0.0.1:9/api/v1/',
      EKFRASE_MOTOR_API: apiDif,
      EKFRASE_MOTOR_PROGRAMA_VERSAO: '0.1.3',
      EKFRASE_MOTOR_PROGRAMA_BASE: caminhoBase,
      EKFRASE_MOTOR_PROGRAMA_ALVO: caminhoAlvo,
      EKFRASE_MOTOR_PROGRAMA_RELATO: caminhoRelato,
    },
  });
  app.process().stderr?.on('data', (d: Buffer) => process.stdout.write(`   ${d.toString().trim()}\n`));
  const casteloDif = await app.firstWindow();
  await pronto();
  await casteloDif.waitForSelector('.castelo', { timeout: 20_000 });
  const wDif = await abrirOWriter();
  await wDif.waitForSelector('[data-teste="casca-abrir"]', { timeout: 20_000 });
  await wDif.fill('[data-teste="casca-senha"]', SENHA);
  await wDif.press('[data-teste="casca-senha"]', 'Enter');
  await wDif.waitForSelector('[data-teste="entrada-outra-forma"], [data-teste="tela-estante"]', { timeout: 20_000 });
  ok(existsSync(join(pastaDosTextos, 'dados', 'em-uso.json')), 'o Writer está com a pasta aberta antes da atualização do Desktop');
  ok((await casteloDif.locator('[data-teste="bolinha-atualizacao"]').count()) === 0 && (await wDif.locator('[data-teste="bolinha-atualizacao"]').count()) === 0, 'antes da busca, nenhuma bolinha na engrenagem');

  await casteloDif.click('[data-teste="menu-desktop"]');
  await casteloDif.click('[data-teste="desktop-atualizacoes"]');
  await casteloDif.waitForSelector('[data-teste="atualizacoes-motor"]', { timeout: 5_000 });
  await casteloDif.locator('[data-teste="atualizacoes-motor"] input[value="perguntar"]').check();
  await casteloDif.click('[data-teste="atualizacoes-motor"] .acoes .botao');
  await casteloDif.waitForSelector('[data-teste="atualizar-desktop"]', { timeout: 10_000 });
  ok(bytesExeTransferidos === 0, 'no modo Perguntar antes, achar a 0.2.0 do Desktop ainda não baixa o instalador');
  ok(
    // As duas esperam: no Windows do CI a bolinha do castelo chega um quadro depois do botão (motor-v0.1.5, 23/12).
    (await casteloDif.waitForSelector('[data-teste="bolinha-atualizacao"]', { timeout: 5_000 }).then(() => true, () => false)) &&
      (await wDif.waitForSelector('[data-teste="bolinha-atualizacao"]', { timeout: 5_000 }).then(() => true, () => false)),
    'a bolinha discreta acende na engrenagem do Castelo e do Writer ao mesmo tempo',
  );

  await casteloDif.click('[data-teste="atualizar-desktop"]');
  await casteloDif.waitForSelector('[data-teste="reiniciar-desktop"]', { timeout: 15_000 });
  // os arquivos são sorteados e a diferença varia de 37 a 158 KB (medido em 24/12/2026): o limite é um décimo do arquivo
  ok(bytesExeTransferidos > 0 && bytesExeTransferidos < binNovo.length / 10, `o Desktop 0.2.0 baixou só a diferença (${Math.round(bytesExeTransferidos / 1024)} KB de ${Math.round(binNovo.length / 1024)} KB)`);
  ok(existsSync(caminhoAlvo) && createHash('sha256').update(readFileSync(caminhoAlvo)).digest('hex') === shaNovo, 'o binário reconstruído pelos blocos confere o SHA-256 inteiro do manifesto assinado');

  // D5: a faixa discreta na tela dos apps (a do menu, por cima, é outra); quem está escrevendo só vê a bolinha
  await casteloDif.evaluate(() => {
    history.pushState(null, '', '/apps');
    dispatchEvent(new PopStateEvent('popstate'));
  });
  ok(await casteloDif.waitForSelector('[data-teste="faixa-reiniciar"] [data-teste="faixa-reiniciar-botao"]', { timeout: 5_000 }).then(() => true, () => false), 'a tela dos apps mostra a faixa com "Reiniciar para atualizar"');
  ok((await wDif.locator('[data-teste="faixa-reiniciar"]').count()) === 0, 'e o Writer não mostra faixa nenhuma');
  const procSaiu = new Promise<boolean>((r) => app.process().once('exit', () => r(true)));
  await casteloDif.click('[data-teste="reiniciar-desktop"]');
  ok(await procSaiu, '"Reiniciar para atualizar" encerra o Motor para a versão nova entrar');
  ok(!existsSync(join(pastaDosTextos, 'dados', 'em-uso.json')), 'e fechou o Writer antes, trancando os textos e soltando em-uso.json');
  const relatoTxt = readFileSync(caminhoRelato, 'utf8');
  ok(relatoTxt.includes('pronta 0.2.0 diferencial') && relatoTxt.includes('instalar 0.2.0 abrir=sim'), `o relato registrou o download diferencial e a instalação com reabertura (${relatoTxt.trim().replace(/\n/g, ' | ')})`);
  ghDif.close();

  // ⑬ D4 (pedidos do Alcy de 23/12/2026). (a) A busca na hora: sem a lista guardada, a primeira busca sai assim que o castelo
  // desenha (antes, 15 s), e a tela dos apps diz que está procurando enquanto isso. O "GitHub" de mentira demora 2,5 s para
  // responder, para dar tempo de ver o "procurando".
  const ghD4 = createServer((req, res) => {
    const porta = (ghD4.address() as { port: number }).port;
    if (req.url?.startsWith('/repos/cyfilho/ekfrase/releases')) {
      const assets = readdirSync(doRelease).map((n) => ({ name: n, browser_download_url: `http://127.0.0.1:${porta}/rel/${n}`, size: readFileSync(join(doRelease, n)).length }));
      setTimeout(() => {
        res.setHeader('content-type', 'application/json');
        res.end(JSON.stringify([{ tag_name: 'motor-v0.1.6', draft: false, prerelease: false, assets }]));
      }, 2_500);
      return;
    }
    const nome = req.url?.startsWith('/rel/') ? req.url.slice(5) : '';
    if (!/^[a-z0-9.-]+$/.test(nome) || !existsSync(join(doRelease, nome))) {
      res.statusCode = 404;
      return res.end();
    }
    const b = readFileSync(join(doRelease, nome));
    res.setHeader('content-length', String(b.length));
    res.end(b);
  });
  await new Promise<void>((r) => ghD4.listen(0, '127.0.0.1', r));
  const pastaDosAtalhos = join(trab, 'atalhos');
  const comD4 = (nome: string, apiD4: string) => ({
    perfil: join(trab, nome),
    pacotes: pacotesDoCastelo,
    env: { EKFRASE_MOTOR_API: apiD4, EKFRASE_MOTOR_BUSCA: '1', EKFRASE_MOTOR_ATALHOS: pastaDosAtalhos },
  });
  const configD4 = comD4('perfil-d4', `http://127.0.0.1:${(ghD4.address() as { port: number }).port}`);
  const ligouEm = Date.now();
  app = await abrirMotor(configD4);
  app.process().stderr?.on('data', (d: Buffer) => process.stdout.write(`   ${d.toString().trim()}\n`));
  let casteloD4 = await app.firstWindow();
  await casteloD4.waitForSelector('.castelo', { timeout: 20_000 });
  await pronto();
  const irParaApps = async (p: Page) => {
    await p.evaluate(() => {
      history.pushState(null, '', '/apps');
      dispatchEvent(new PopStateEvent('popstate'));
    });
    await p.waitForSelector('[data-teste="apps-motor"]', { timeout: 10_000 });
  };
  await irParaApps(casteloD4);
  const procurando = await casteloD4.waitForSelector('[data-teste="apps-motor-procurando"]', { timeout: 3_000 }).then((x) => x.textContent(), () => null);
  ok((procurando ?? '').trim().length > 5, `na primeira vez, a tela dos apps diz que está procurando ("${(procurando ?? '').trim()}")`);
  ok((await casteloD4.getAttribute('[data-teste="apps-motor"]', 'aria-busy')) === 'true', 'e a lista fica marcada como ocupada (aria-busy) para o leitor de tela');
  const achou = await casteloD4.waitForSelector(linha('biblioteca'), { timeout: 12_000 }).then(() => true, () => false);
  const levou = Date.now() - ligouEm;
  ok(achou && levou < 14_000, `a primeira busca sai sem esperar os 15 s: a biblioteca do Release aparece em ${Math.round(levou / 100) / 10} s`);
  ok((await casteloD4.locator('[data-teste="apps-motor-procurando"]').count()) === 0, 'e o "procurando" some quando a lista chega');

  // (b) um atalho para cada app: instalar pela tela dos apps cria o do menu (na pasta Ekfrase) e o da área de trabalho
  const pedirD4 = (f: string, ...a: unknown[]) => casteloD4.evaluate(([g, x]) => (window as unknown as { ekfraseMotor: Record<string, (...y: unknown[]) => Promise<unknown>> }).ekfraseMotor[g as string]!(...(x as unknown[])), [f, a] as const);
  const instalouBiblio = (await pedirD4('instalar', 'biblioteca')) as { ok: boolean };
  ok(instalouBiblio.ok, 'instala a biblioteca pela tela dos apps');
  const atalhosDaBiblio = await motor<string[]>('atalhosDe', 'biblioteca');
  const doMenu = atalhosDaBiblio.find((c) => c.startsWith(join(pastaDosAtalhos, 'menu')));
  const daArea = atalhosDaBiblio.find((c) => c.startsWith(join(pastaDosAtalhos, 'area')));
  ok(atalhosDaBiblio.length === 2 && !!doMenu && !!daArea && atalhosDaBiblio.every((c) => existsSync(c)), `os dois atalhos da biblioteca existem (${atalhosDaBiblio.map((c) => c.slice(pastaDosAtalhos.length)).join(', ')})`);
  if (process.platform === 'win32') {
    ok(!!doMenu && doMenu.includes(join('menu', 'Ekfrase', 'Ekfrase ')) && doMenu.endsWith('.lnk'), 'no Windows, o do menu fica na pasta Ekfrase do Menu Iniciar, com o nome "Ekfrase <app>"');
    const lnk = await app.evaluate(({ shell }, c) => {
      const l = shell.readShortcutLink(c);
      return { target: l.target, args: l.args, appUserModelId: l.appUserModelId, icon: l.icon ?? '', exe: process.execPath };
    }, doMenu ?? '');
    ok(lnk.target === lnk.exe && lnk.args === '--app=biblioteca' && lnk.appUserModelId === 'com.ekfrase.biblioteca' && lnk.icon.endsWith('biblioteca.ico'), `o .lnk abre o Desktop com --app=biblioteca, o ícone dela e o com.ekfrase.biblioteca (${JSON.stringify({ args: lnk.args, appUserModelId: lnk.appUserModelId })})`);
  } else {
    const texto = readFileSync(doMenu ?? '', 'utf8');
    ok(texto.includes('[Desktop Entry]') && texto.includes(' --app=biblioteca') && /^Exec="/m.test(texto) && /^Icon=.*ekfrase-biblioteca\.png$/m.test(texto), 'no Linux, o .desktop abre o AppImage com --app=biblioteca e o ícone copiado');
    ok(existsSync(join(pastaDosAtalhos, 'icones', 'ekfrase-biblioteca.png')), 'e o ícone ficou fora do AppImage');
  }
  // um atalho velho (o app que não está mais instalado) passado a este Motor: o castelo abre na tela dos apps com o recado
  const doisMotores = (argumento: string) =>
    spawnSync(electron(), [MOTOR, argumento], {
      env: { ...doSistema, EKFRASE_MOTOR_PERFIL: configD4.perfil, EKFRASE_MOTOR_PACOTES: pacotesDoCastelo, EKFRASE_MOTOR_CHAVE: join(trab, 'chave.pub'), EKFRASE_MOTOR_TESTE: '1' },
      timeout: 30_000,
    });
  const recadoNaLista = async () => {
    const r = await casteloD4.waitForSelector('.abrir-arquivo [role="status"]', { timeout: 10_000 }).then((x) => x.textContent(), () => '');
    return (r ?? '').trim();
  };
  ok(doisMotores('--app=notas').status === 0, 'o segundo Motor, com o atalho de um app que não está instalado, passa o pedido a este e fecha');
  const recadoAtalho = await recadoNaLista();
  ok(casteloD4.url() === 'app://castelo/apps' && recadoAtalho.length > 10 && (await janelas()) === 1, `o castelo diz que o app daquele atalho não está instalado ("${recadoAtalho}")`);
  await app.close();

  // (c) o atalho abre só aquele app, sem o castelo. E na primeira vez da 0.1.6 (sem o registro dos atalhos), os apps que já
  // estavam instalados ganham os deles, uma vez só
  rmSync(join(configD4.perfil, 'motor', 'atalhos.json'), { force: true });
  rmSync(join(pastaDosAtalhos, 'menu'), { recursive: true, force: true });
  for (const c of atalhosDaBiblio) rmSync(c, { force: true });
  app = await abrirMotor(configD4, '--app=biblioteca');
  app.process().stderr?.on('data', (d: Buffer) => process.stdout.write(`   ${d.toString().trim()}\n`));
  const biblio = await app.firstWindow();
  await biblio.waitForFunction(() => document.documentElement.dataset['app'] === 'biblioteca@0.1.0', null, { timeout: 15_000 });
  await pronto();
  ok(biblio.url().startsWith('app://biblioteca/biblioteca/') && (await janelas()) === 1, `o Desktop ligado pelo atalho abre só a biblioteca, sem o castelo (${biblio.url()})`);
  ok(atalhosDaBiblio.every((c) => existsSync(c)), 'a 0.1.6 aberta pela primeira vez cria os atalhos dos apps que já estavam instalados');
  // a pessoa apaga o da área de trabalho: ele não volta sozinho
  rmSync(daArea ?? '', { force: true });
  // o mesmo atalho de novo, com a biblioteca aberta: só traz a janela para a frente
  ok(doisMotores('--app=biblioteca').status === 0 && (await janelas()) === 1, 'o atalho da biblioteca aberta não abre outra janela');
  await app.close();
  app = await abrirMotor(configD4);
  app.process().stderr?.on('data', (d: Buffer) => process.stdout.write(`   ${d.toString().trim()}\n`));
  casteloD4 = await app.firstWindow();
  await casteloD4.waitForSelector('.castelo', { timeout: 20_000 });
  await pronto();
  ok(!existsSync(daArea ?? '') && existsSync(doMenu ?? ''), 'o atalho que a pessoa apagou não volta ao abrir de novo; o outro continua');
  // desinstalar o app tira os dois atalhos
  ok((await pedirD4('desinstalar', 'biblioteca', true)) === true, 'desinstala a biblioteca pela tela dos apps');
  ok(atalhosDaBiblio.every((c) => !existsSync(c)) && (await motor<string[]>('atalhosDe', 'biblioteca')).length === 0, 'e os atalhos dela saem');
  await app.close();
  ghD4.close();

  // (d) sem internet na primeira vez: a tela diz isso e oferece o que a pasta de pacotes tem
  app = await abrirMotor(comD4('perfil-d4-sem-rede', 'http://127.0.0.1:9'));
  app.process().stderr?.on('data', (d: Buffer) => process.stdout.write(`   ${d.toString().trim()}\n`));
  const casteloSemRede = await app.firstWindow();
  await casteloSemRede.waitForSelector('.castelo', { timeout: 20_000 });
  await pronto();
  await irParaApps(casteloSemRede);
  const semRede = await casteloSemRede.waitForSelector('[data-teste="apps-motor-sem-rede"]', { timeout: 12_000 }).then((x) => x.textContent(), () => null);
  ok((semRede ?? '').trim().length > 10, `sem internet, a tela dos apps diz isso ("${(semRede ?? '').trim().slice(0, 90)}")`);
  const idsSemRede = await casteloSemRede.$$eval('[data-teste="apps-motor"] li', (l) => l.map((x) => (x.getAttribute('data-teste') ?? '').replace('app-motor-', '')));
  ok(idsSemRede.join() === 'castelo,maker,notas', `e oferece o que a pasta de pacotes tem (${idsSemRede.join()})`);
  ok((await casteloSemRede.locator('[data-teste="apps-motor-procurar"]').count()) === 1, 'com o botão para procurar de novo');

  await app.close();

  // (e) 30/12/2026: as atualizações numa mídia USB. A pessoa escolhe a mídia e o que vai nela uma vez, na tela Atualizações; daí em
  // diante a versão nova vai para ela sozinha. As mídias são pastas de mentira: o roteiro nunca olha as de verdade.
  const midia = join(trab, 'midia-ssd');
  const outraMidia = join(trab, 'midia-pendrive');
  mkdirSync(midia);
  mkdirSync(outraMidia);
  writeFileSync(join(midia, 'meu-texto.txt'), 'da pessoa');
  const listaDeMidias = join(trab, 'midias.json');
  const ligadas = (...m: Array<[string, string]>) => writeFileSync(listaDeMidias, JSON.stringify(m.map(([nome, raiz]) => ({ nome, raiz }))));
  ligadas(['SSD (E:)', midia], ['Pendrive (F:)', outraMidia]);
  const arquivosDoOS = new Map<string, Buffer>();
  let versaoDoOS = '';
  const lancarOS = (v: string) => {
    versaoDoOS = v;
    const imagem = randomBytes(2_000_000);
    const nome = `ekfrase-writer-os-${v}.squashfs`;
    const m = Buffer.from(JSON.stringify({ app: 'ekfrase-writer-os', versao: v, canal: 'estavel', arquivos: [{ papel: 'squashfs', nome, tamanho: imagem.length, sha256: createHash('sha256').update(imagem).digest('hex') }] }));
    arquivosDoOS.clear();
    arquivosDoOS.set(nome, imagem);
    arquivosDoOS.set(`ekfrase-writer-os-${v}.atualizacao.json`, m);
    arquivosDoOS.set(`ekfrase-writer-os-${v}.atualizacao.json.minisig`, Buffer.from(assinador.assinar(m, `Ekfrase Writer OS ${v} atualizacao`)));
  };
  lancarOS('0.9.1');
  // o Desktop no mesmo "GitHub": o instalador do Windows e do Linux, o catálogo e os apps que não vieram na pasta de pacotes
  const arquivosDoDesktop = new Map<string, Buffer>();
  for (const n of readdirSync(pacotesDoCastelo)) arquivosDoDesktop.set(n, readFileSync(join(pacotesDoCastelo, n)));
  const instaladores = ([['windows', 'Ekfrase-Setup.exe'], ['linux', 'Ekfrase.AppImage']] as const).map(([papel, nome]) => {
    const b = randomBytes(300_000);
    arquivosDoDesktop.set(nome, b);
    return { papel, nome, tamanho: b.length, sha256: createHash('sha256').update(b).digest('hex') };
  });
  const manDesktop = Buffer.from(JSON.stringify({ app: 'ekfrase-motor', versao: '0.9.0', canal: 'estavel', arquivos: instaladores }));
  arquivosDoDesktop.set('ekfrase-motor-0.9.0.atualizacao.json', manDesktop);
  arquivosDoDesktop.set('ekfrase-motor-0.9.0.atualizacao.json.minisig', Buffer.from(assinador.assinar(manDesktop, 'Ekfrase 0.9.0 atualizacao')));
  const ghOS = createServer((req, res) => {
    const porta = (ghOS.address() as { port: number }).port;
    if (req.url?.startsWith('/repos/cyfilho/ekfrase/releases')) {
      res.setHeader('content-type', 'application/json');
      const lancamento = (tag_name: string, a: Map<string, Buffer>) => ({ tag_name, draft: false, prerelease: false, assets: [...a].map(([name, b]) => ({ name, browser_download_url: `http://127.0.0.1:${porta}/os/${name}`, size: b.length })) });
      return res.end(JSON.stringify([lancamento(`writer-os-v${versaoDoOS}`, arquivosDoOS), lancamento('motor-v0.9.0', arquivosDoDesktop)]));
    }
    const nome = (req.url ?? '').replace('/os/', '');
    const b = arquivosDoOS.get(nome) ?? arquivosDoDesktop.get(nome);
    if (!b) {
      res.statusCode = 404;
      return res.end();
    }
    res.setHeader('content-length', String(b.length));
    if (b.length < 100_000) return res.end(b);
    // devagar, para dar tempo de ver a barra
    let i = 0;
    const pingar = () => {
      const pedaco = b.subarray(i, (i += 200_000));
      if (!pedaco.length) return res.end();
      res.write(pedaco);
      setTimeout(pingar, 150);
    };
    pingar();
  });
  await new Promise<void>((r) => ghOS.listen(0, '127.0.0.1', r));
  const comMidia = {
    perfil: join(trab, 'perfil-midia'),
    pacotes: pacotesDoCastelo,
    env: { EKFRASE_MOTOR_API: `http://127.0.0.1:${(ghOS.address() as { port: number }).port}`, EKFRASE_MOTOR_BUSCA: '1', EKFRASE_MOTOR_MIDIAS: listaDeMidias },
  };
  app = await abrirMotor(comMidia);
  app.process().stderr?.on('data', (d: Buffer) => process.stdout.write(`   ${d.toString().trim()}\n`));
  let casteloM = await app.firstWindow();
  await casteloM.waitForSelector('.castelo', { timeout: 20_000 });
  await pronto();
  await casteloM.click('[data-teste="menu-desktop"]');
  await casteloM.click('[data-teste="desktop-atualizacoes"]');
  await casteloM.waitForSelector('[data-teste="midia"]', { timeout: 10_000 });
  const nasMidias = () => casteloM.$$eval('[data-teste="midia"]', (l) => l.map((x) => `${x.querySelector('strong')?.textContent} ${x.getAttribute('data-situacao')}`));
  ok((await nasMidias()).join() === 'SSD (E:) livre,Pendrive (F:) livre', `a tela Atualizações mostra as mídias ligadas (${(await nasMidias()).join(', ')})`);
  ok(!(await casteloM.content()).includes('midia-ssd'), 'sem o caminho delas na página');
  const antesDeEscolher = existsSync(join(midia, 'Ekfrase-Atualizacoes')) || existsSync(join(outraMidia, 'Ekfrase-Atualizacoes'));
  ok(!antesDeEscolher, 'e nada é gravado numa mídia que ninguém escolheu');
  await casteloM.locator('[data-teste="midia"]').first().locator('[data-teste="midia-usar"]').click();
  await casteloM.waitForSelector('[data-teste="midia-escolha"]', { timeout: 15_000 });
  const marcados = () => casteloM.$$eval('[data-teste="midia-escolha"] input', (l) => l.filter((x) => (x as HTMLInputElement).checked).map((x) => x.getAttribute('data-item')).join());
  const oferecidosParaLevar = await casteloM.$$eval('[data-teste="midia-escolha"] input', (l) => l.map((x) => x.getAttribute('data-item')).join());
  ok(oferecidosParaLevar === 'writer-os,desktop-windows,desktop-linux,app-notas,app-maker', `antes de gravar, a tela pergunta o que vai (${oferecidosParaLevar})`);
  ok((await marcados()) === 'writer-os' && !existsSync(join(midia, 'Ekfrase-Atualizacoes')), 'só o Writer OS começa marcado, e nada foi gravado ainda');
  const linhasDaEscolha = await casteloM.$$eval('.midias-item', (l) => l.map((x) => x.textContent ?? ''));
  ok(linhasDaEscolha.every((x) => /\d\.\d\.\d.*MB/.test(x)) && /2/.test((await casteloM.textContent('[data-teste="midia-total"]')) ?? ''), `cada item mostra a versão e o tamanho (${linhasDaEscolha.join(' | ')})`);
  await casteloM.uncheck('[data-item="writer-os"]');
  ok(await casteloM.isDisabled('[data-teste="midia-gravar"]'), 'sem nada marcado, não dá para gravar');
  await casteloM.check('[data-item="writer-os"]');
  if (pastaDosPrints) await casteloM.screenshot({ path: join(pastaDosPrints, 'midia-escolha.png'), fullPage: true });
  await casteloM.click('[data-teste="midia-gravar"]');
  ok(await casteloM.waitForSelector('[data-teste="midia"][data-situacao="levando"] [role="progressbar"]', { timeout: 10_000 }).then(() => true, () => false), 'escolhida, a versão nova começa a ir, com a barra');
  if (pastaDosPrints) await casteloM.screenshot({ path: join(pastaDosPrints, 'midia-levando.png'), fullPage: true });
  ok(await casteloM.waitForSelector('[data-teste="midia"][data-situacao="em-dia"]', { timeout: 20_000 }).then(() => true, () => false), 'e a tela diz quando já dá para tirar');
  if (pastaDosPrints) await casteloM.screenshot({ path: join(pastaDosPrints, 'midia-em-dia.png'), fullPage: true });
  const naMidia = () => readdirSync(join(midia, 'Ekfrase-Atualizacoes')).filter((n) => n !== 'escolha.json').join();
  ok(naMidia() === 'writer-os-v0.9.1', `a versão está inteira na mídia (${naMidia()})`);
  ok(!existsSync(join(outraMidia, 'Ekfrase-Atualizacoes')), 'a outra mídia continua sem nada');
  // mudar o que vai: o Desktop deste sistema e o Notas também
  await casteloM.click('[data-teste="midia-mudar"]');
  await casteloM.waitForSelector('[data-teste="midia-escolha"]', { timeout: 15_000 });
  ok((await marcados()) === 'writer-os', '"Mudar o que vai" abre com o que já estava escolhido');
  await casteloM.check('[data-item="desktop-windows"]');
  await casteloM.check('[data-item="app-notas"]');
  await casteloM.click('[data-teste="midia-gravar"]');
  const pastaDoDesktop = join(midia, 'Ekfrase-Atualizacoes', 'motor-v0.9.0');
  ok(await casteloM.waitForFunction(() => /Desktop/.test(document.querySelector('[data-teste="midia"][data-situacao="em-dia"]')?.textContent ?? ''), null, { timeout: 20_000 }).then(() => true, () => false), 'e a tela lista o que ficou guardado');
  if (pastaDosPrints) await casteloM.screenshot({ path: join(pastaDosPrints, 'midia-tres-itens.png'), fullPage: true });
  const noDesktop = existsSync(pastaDoDesktop) ? readdirSync(pastaDoDesktop) : [];
  ok(['Ekfrase-Setup.exe', 'catalogo-apps.json', 'notas-0.1.0.ekfr'].every((n) => noDesktop.includes(n)) && noDesktop.some((n) => n.startsWith('castelo-')) && !noDesktop.includes('Ekfrase.AppImage'), `o instalador, o Notas e o castelo estão na mídia, sem o do outro sistema (${noDesktop.join(', ')})`);
  // e voltar atrás tira o que saiu da escolha
  await casteloM.click('[data-teste="midia-mudar"]');
  await casteloM.waitForSelector('[data-teste="midia-escolha"]', { timeout: 15_000 });
  await casteloM.uncheck('[data-item="desktop-windows"]');
  await casteloM.uncheck('[data-item="app-notas"]');
  await casteloM.click('[data-teste="midia-gravar"]');
  for (let i = 0; i < 100 && naMidia() !== 'writer-os-v0.9.1'; i++) await new Promise((r) => setTimeout(r, 100));
  ok(naMidia() === 'writer-os-v0.9.1', `desmarcados, eles saem da mídia (${naMidia()})`);
  await casteloM.waitForSelector('[data-teste="midia"][data-situacao="em-dia"]', { timeout: 10_000 });
  // uma mídia preparada para apagar arquivos deste computador: as "versões velhas" são atalhos para uma pasta daqui. O apagar
  // recursivo do Node entra neles quando roda no Electron do Windows (e só nele), por isso isto se confere aqui
  const daqui = join(trab, 'pasta-deste-computador');
  mkdirSync(daqui);
  writeFileSync(join(daqui, 'precioso.txt'), 'não apague');
  const armadilha = join(trab, 'midia-armadilha');
  const dentro = join(armadilha, 'Ekfrase-Atualizacoes');
  mkdirSync(join(dentro, 'writer-os-v0.0.2'), { recursive: true });
  symlinkSync(daqui, join(dentro, 'writer-os-v0.0.1'), 'junction');
  symlinkSync(daqui, join(dentro, 'writer-os-v0.0.2', 'x'), 'junction');
  if (process.platform === 'win32') {
    // a junção pelo nome do volume, que se diz uma pasta comum
    const volume = spawnSync('mountvol', [`${daqui.slice(0, 2)}\\`, '/L'], { encoding: 'utf8' }).stdout.trim();
    spawnSync('cmd.exe', ['/c', 'mklink', '/J', join(dentro, 'writer-os-v0.0.3'), `${volume}${daqui.slice(3)}`]);
    ok(existsSync(join(dentro, 'writer-os-v0.0.3', 'precioso.txt')), 'a armadilha está armada');
  }
  ligadas(['SSD (E:)', midia], ['Armadilha (G:)', armadilha]);
  await motor('lerMidias');
  const emDia = await casteloM.waitForFunction(() => document.querySelectorAll('[data-teste="midia"][data-situacao="em-dia"]').length === 2, null, { timeout: 20_000 }).then(() => true, () => false);
  ok(emDia && readdirSync(dentro).join() === 'writer-os-v0.9.1', `os atalhos saem da mídia (${readdirSync(dentro).join()})`);
  ok(existsSync(join(daqui, 'precioso.txt')), 'e a pasta deste computador, do outro lado deles, fica inteira');
  const pedirM = (f: string, ...a: unknown[]) => casteloM.evaluate(([g, x]) => (window as unknown as { ekfraseMotor: Record<string, (...y: unknown[]) => Promise<unknown>> }).ekfraseMotor[g as string]!(...(x as unknown[])), [f, a] as const);
  ok((await pedirM('escolherMidia', outraMidia)) === false && (await pedirM('largarMidia', '../x')) === false && !existsSync(join(outraMidia, 'Ekfrase-Atualizacoes')), 'um caminho no lugar do id é recusado');
  // a mídia sai, sai uma versão nova, e ela volta: vai sozinha
  ligadas();
  await motor('lerMidias');
  ok(await casteloM.waitForSelector('[data-teste="midias-nenhuma"]', { timeout: 5_000 }).then(() => true, () => false), 'tirada a mídia, ela some da tela');
  lancarOS('0.9.2');
  ligadas(['SSD (E:)', midia]);
  await motor('lerMidias');
  const sozinha = await casteloM.waitForSelector('[data-teste="midia"][data-situacao="em-dia"]', { timeout: 20_000 }).then(() => true, () => false);
  ok(sozinha && naMidia() === 'writer-os-v0.9.2', `ligada de novo, recebe a versão nova sozinha, no lugar da de antes (${naMidia()})`);
  if (process.platform === 'win32') {
    // o aviso que o Windows manda a toda janela quando um disco entra ou sai (WM_DEVICECHANGE, DBT_DEVNODES_CHANGED)
    ligadas(['SSD (E:)', midia], ['Pendrive (F:)', outraMidia]);
    const alca = await app.evaluate(({ BrowserWindow }) => String(BrowserWindow.getAllWindows()[0]!.getNativeWindowHandle().readBigUInt64LE()));
    const avisar = `Add-Type -Name U -Namespace W -MemberDefinition '[DllImport("user32.dll")] public static extern bool PostMessage(IntPtr h, uint m, IntPtr w, IntPtr l);'; [W.U]::PostMessage([IntPtr]${alca}, 0x0219, [IntPtr]7, [IntPtr]::Zero)`;
    spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', avisar], { windowsHide: true, timeout: 60_000 });
    ok(await casteloM.waitForFunction(() => document.querySelectorAll('[data-teste="midia"]').length === 2, null, { timeout: 15_000 }).then(() => true, () => false), 'o aviso do Windows de que um disco entrou faz o Desktop reler as mídias');
    ligadas(['SSD (E:)', midia]);
  }
  await app.close();
  // com a mídia já ligada ao abrir o Desktop, e a pessoa só na tela dos apps
  lancarOS('0.9.3');
  app = await abrirMotor(comMidia);
  app.process().stderr?.on('data', (d: Buffer) => process.stdout.write(`   ${d.toString().trim()}\n`));
  casteloM = await app.firstWindow();
  await casteloM.waitForSelector('.castelo', { timeout: 20_000 });
  await pronto();
  await irParaApps(casteloM);
  await motor('lerMidias');
  ok(await casteloM.waitForSelector('[data-teste="faixa-midia"] [role="progressbar"]', { timeout: 10_000 }).then(() => true, () => false), 'ao abrir o Desktop com a mídia ligada, a tela dos apps mostra a versão nova indo');
  ok(await casteloM.waitForSelector('[data-teste="faixa-midia"] .aviso-ok', { timeout: 20_000 }).then(() => naMidia() === 'writer-os-v0.9.3', () => false), 'e diz quando terminou');
  // no "Só quando eu mandar", nada vai sozinho
  await pedirM('usarModo', 'manual');
  lancarOS('0.9.4');
  ligadas();
  await motor('lerMidias');
  ligadas(['SSD (E:)', midia]);
  await motor('lerMidias');
  await new Promise((r) => setTimeout(r, 1_500));
  ok(naMidia() === 'writer-os-v0.9.3', 'no "Só quando eu mandar", nada vai sozinho');
  // parar de usar: sai o que o Desktop pôs, e só isso
  await casteloM.click('[data-teste="menu-desktop"]');
  await casteloM.click('[data-teste="desktop-atualizacoes"]');
  await casteloM.click('[data-teste="midia-parar"]');
  await casteloM.click('[data-teste="midia-parar-sim"]');
  ok(await casteloM.waitForSelector('[data-teste="midia"][data-situacao="livre"]', { timeout: 10_000 }).then(() => true, () => false), '"Parar de usar" pergunta antes e solta a mídia');
  ok(!existsSync(join(midia, 'Ekfrase-Atualizacoes')) && readFileSync(join(midia, 'meu-texto.txt'), 'utf8') === 'da pessoa', 'a pasta das atualizações sai e o arquivo da pessoa fica');
  ghOS.closeAllConnections();
  ghOS.close();
  await app.close();

  // (f) o contrário: um computador sem internet, com a mídia que outro Desktop preparou. O castelo acha o app nela e instala
  const comNotasNovo = pastaDePacotes('release-na-midia', [{ id: 'castelo', versao: casteloDeVerdade.manifesto.versao, deVerdade: casteloDeVerdade }, { id: 'notas', versao: '0.3.0' }], '2026-12-29');
  const midiaCheia = join(trab, 'midia-cheia');
  mkdirSync(join(midiaCheia, 'Ekfrase-Atualizacoes'), { recursive: true });
  cpSync(comNotasNovo, join(midiaCheia, 'Ekfrase-Atualizacoes', 'motor-v0.9.5'), { recursive: true });
  ligadas();
  app = await abrirMotor({ perfil: join(trab, 'perfil-sem-internet'), pacotes: pacotesDoCastelo, env: { EKFRASE_MOTOR_API: 'http://127.0.0.1:9', EKFRASE_MOTOR_BUSCA: '1', EKFRASE_MOTOR_MIDIAS: listaDeMidias } });
  app.process().stderr?.on('data', (d: Buffer) => process.stdout.write(`   ${d.toString().trim()}\n`));
  casteloM = await app.firstWindow();
  await casteloM.waitForSelector('.castelo', { timeout: 20_000 });
  await pronto();
  await irParaApps(casteloM);
  await casteloM.waitForSelector('[data-teste="apps-motor-sem-rede"]', { timeout: 12_000 });
  ligadas(['SSD (E:)', midiaCheia]);
  await motor('mudouUmaMidia');
  ok(await casteloM.waitForFunction(() => /0\.3\.0/.test(document.querySelector('[data-teste="app-motor-notas"]')?.textContent ?? ''), null, { timeout: 15_000 }).then(() => true, () => false), 'sem internet, ligar a mídia basta: o Notas 0.3.0 dela aparece para instalar');
  const instalouPelaMidia = (await pedirM('instalar', 'notas')) as { ok?: boolean };
  ok(instalouPelaMidia.ok === true && existsSync(join(trab, 'perfil-sem-internet', 'motor', 'apps', 'notas', '0.3.0')), `e se instala por ela (${JSON.stringify(instalouPelaMidia).slice(0, 80)})`);
  await casteloM.click('[data-teste="menu-desktop"]');
  await casteloM.click('[data-teste="desktop-atualizacoes"]');
  ok(await casteloM.waitForSelector('[data-teste="atualizacoes-da-midia"]', { timeout: 5_000 }).then(() => true, () => false), 'e a tela Atualizações diz que procurou na mídia');
  if (pastaDosPrints) await casteloM.screenshot({ path: join(pastaDosPrints, 'atualizar-pela-midia.png'), fullPage: true });

  await app.close();

  // ⑰ M3: o Gravador do Writer OS dentro do Desktop. Sem os discos de mentira, o roteiro não o abre: os de verdade nunca se olham
  app = await abrirMotor({ perfil: join(trab, 'perfil-gravador'), pacotes: pacotesDoCastelo });
  let casteloG = await app.firstWindow();
  await casteloG.waitForSelector('.castelo', { timeout: 20_000 });
  await pronto();
  ok((await casteloG.evaluate(() => (window as unknown as { ekfraseMotor: { gravador(): Promise<unknown> } }).ekfraseMotor.gravador())) === false && (await janelas()) === 1, 'no roteiro, sem discos simulados, o Gravador não abre');
  await app.close();
  const img = join(trab, 'ekfrase-writer-os-0.9.0.img');
  const imagem = imagemTeste(fat32(24 * MIB, arquivosTeste('desktop')));
  writeFileSync(img, imagem);
  const imgXz = readFileSync(comprimirXz(img));
  const comImagem = join(trab, 'midia-com-imagem');
  const pastaDaImagem = join(comImagem, 'Ekfrase-Atualizacoes', 'writer-os-v0.9.0');
  mkdirSync(pastaDaImagem, { recursive: true });
  writeFileSync(join(pastaDaImagem, 'ekfrase-writer-os-0.9.0.img.xz'), imgXz);
  writeFileSync(join(pastaDaImagem, 'ekfrase-writer-os-0.9.0.img.xz.sha256'), `${sha256(imgXz)}  ekfrase-writer-os-0.9.0.img.xz\n`);
  writeFileSync(join(pastaDaImagem, 'ekfrase-writer-os-0.9.0.img.xz.minisig'), assinador.assinar(imgXz, 'Ekfrase Writer OS 0.9.0'));
  ligadas(['SSD (E:)', comImagem]);
  const discoDeMentira = join(trab, 'pendrive.disco');
  writeFileSync(discoDeMentira, '');
  truncateSync(discoDeMentira, 640 * MIB);
  const pen = { id: 'sim:pen', caminho: discoDeMentira, nome: 'Kingston DataTraveler', tamanho: 640 * MIB, setor: 512, barramento: 'usb', tipo: 'pendrive', serial: 'K1', somenteLeitura: false, particoes: [], recusa: null, writerOS: false };
  const listaDeDiscos = join(trab, 'discos.json');
  writeFileSync(listaDeDiscos, JSON.stringify([{ ...pen, id: 'sim:sistema', caminho: join(trab, 'nao-existe.disco'), nome: 'Disco do sistema', serial: 'S', tipo: 'externo', recusa: 'sistema' }, pen]));
  const cacheDoGravador = join(trab, 'cache-gravador');
  app = await abrirMotor({ perfil: join(trab, 'perfil-gravador'), pacotes: pacotesDoCastelo, env: { EKFRASE_MOTOR_API: 'http://127.0.0.1:9', EKFRASE_MOTOR_MIDIAS: listaDeMidias, EKFRASE_GRAVADOR_DISCOS: listaDeDiscos, EKFRASE_GRAVADOR_COMPUTADOR: 'livre', EKFRASE_GRAVADOR_CACHE: cacheDoGravador } });
  app.process().stderr?.on('data', (d: Buffer) => process.stdout.write(`   ${d.toString().trim()}\n`));
  casteloG = await app.firstWindow();
  await casteloG.waitForSelector('.castelo', { timeout: 20_000 });
  await pronto();
  await irParaApps(casteloG);
  await casteloG.waitForSelector('[data-teste="gravador-no-motor"]', { timeout: 10_000 });
  if (pastaDosPrints) await casteloG.screenshot({ path: join(pastaDosPrints, 'gravador-na-lista.png'), fullPage: true });
  const abriuGravador = app.waitForEvent('window', { timeout: 15_000 });
  await casteloG.click('[data-teste="gravador-no-motor"] button');
  const g = await abriuGravador;
  await g.waitForSelector('[data-teste="disco-sim:pen"]', { timeout: 15_000 });
  ok(g.url().startsWith('app://gravador/'), `o botão da tela dos apps abre o Gravador na janela dele (${g.url()})`);
  const noGravador = await g.evaluate(async () => {
    const w = window as unknown as Record<string, unknown>;
    return { motor: typeof w['ekfraseMotor'], desktop: typeof w['ekfraseDesktop'], midia: typeof w['ekfraseMidia'], node: typeof w['require'], api: await fetch('/api/v1/').then((r) => r.text(), () => '').then((x) => (x === '' || x.includes('<title>') ? 'nada' : x.slice(0, 80))), rede: await fetch('https://ekfrase.com/').then(() => 'saiu', () => 'nada') };
  });
  ok(noGravador.motor === 'undefined' && noGravador.desktop === 'undefined' && noGravador.midia === 'undefined' && noGravador.node === 'undefined' && noGravador.api === 'nada' && noGravador.rede === 'nada', `sem as pontes dos apps, sem o servidor e sem rede (${JSON.stringify(noGravador)})`);
  ok((await casteloG.evaluate(() => typeof (window as unknown as { gravador?: unknown }).gravador)) === 'undefined', 'e o castelo não tem a ponte do Gravador');
  ok((await g.locator('[data-teste="ir-atualizacoes"]').count()) === 0, 'sem a parte de o Gravador se atualizar');
  ok(await g.isDisabled('[data-teste="disco-sim:sistema"] input'), 'o disco do sistema aparece travado');
  ok(await g.waitForFunction(() => /0\.9\.0/.test(document.querySelector('[data-teste="imagem-release"]')?.textContent ?? ''), null, { timeout: 15_000 }).then(() => true, () => false), 'sem internet, acha a imagem 0.9.0 na mídia');
  if (pastaDosPrints) await g.screenshot({ path: join(pastaDosPrints, 'gravador-no-desktop.png'), fullPage: true });
  await casteloG.click('[data-teste="gravador-no-motor"] button');
  await new Promise((r) => setTimeout(r, 500));
  ok((await janelas()) === 2, 'o botão de novo só traz a janela que já está aberta');
  await g.click('[data-teste="disco-sim:pen"]');
  await g.click('[data-teste="continuar"]');
  await g.fill('[data-teste="confirmar-nome"]', 'Kingston DataTraveler');
  await g.waitForSelector('[data-teste="gravar"]:not([disabled])', { timeout: 10_000 });
  // no meio da gravação: o Desktop não reinicia, e a janela não fecha
  const gravandoSegurou = app.evaluate(async () => {
    const x = (globalThis as unknown as { ekfraseMotor: { gravador: { segura(): boolean; janela(): { close(): void; isDestroyed(): boolean } | null } } }).ekfraseMotor.gravador;
    for (let i = 0; i < 2_000; i++) {
      if (x.segura()) {
        const j = x.janela();
        j?.close();
        return !!j && !j.isDestroyed();
      }
      await new Promise((r) => setTimeout(r, 5));
    }
    return null;
  });
  await g.click('[data-teste="gravar"]');
  ok((await gravandoSegurou) === true, 'no meio da gravação, o Desktop não reinicia para se atualizar e a janela do Gravador não fecha');
  await g.waitForSelector('[data-teste="passo-pronto"], [data-teste="passo-erro"]', { timeout: 120_000 });
  ok(await g.isVisible('[data-teste="passo-pronto"]'), `gravou (${(await g.getAttribute('[data-teste="erro"]', 'data-detalhe', { timeout: 500 }).catch(() => '')) ?? ''})`);
  const lerDoDisco = (pos: number, n: number): Buffer => {
    const fd = openSync(discoDeMentira, 'r');
    try {
      const b = Buffer.alloc(n);
      readSync(fd, b, 0, n, pos);
      return b;
    } finally {
      closeSync(fd);
    }
  };
  const gpt = await lerGpt(async (pos, n) => lerDoDisco(pos, n), 512);
  const particao1 = imagem.subarray(MIB, imagem.length - MIB);
  ok(gpt.particoes.map((x) => x.nome).join() === `${NOME_BOOT},${NOME_DADOS}` && sha256(lerDoDisco(MIB, particao1.length)) === sha256(particao1), 'o disco simulado tem as duas partições, e a primeira é a da imagem da mídia');
  ok(!existsSync(join(cacheDoGravador, 'writer-os-v0.9.0')) && existsSync(join(pastaDaImagem, 'ekfrase-writer-os-0.9.0.img.xz')), 'a cópia sai deste computador, e a da mídia fica');
  // o mesmo executável com `--ekfrase-trabalhador` (o que o Windows roda como administrador), com o Desktop aberto
  const token = randomBytes(12).toString('hex');
  const canal = process.platform === 'win32' ? `\\\\.\\pipe\\ekfrase-roteiro-${token}` : join(trab, 'canal');
  let recebido = '';
  const ouvinte = createCanal((s) => s.setEncoding('utf8').on('data', (d: string) => (recebido += d)).on('error', () => undefined));
  await new Promise<void>((r) => ouvinte.listen(canal, r));
  const tarefa = join(trab, 'tarefa.json');
  writeFileSync(tarefa, JSON.stringify({ computador: { tipo: 'entrada' }, canal, token, protegidos: [], simulado: listaDeDiscos }));
  const saiu = await new Promise<number | null>((r) => {
    const f = spawn(electron(), [MOTOR, '--ekfrase-trabalhador', tarefa], { env: { ...doSistema, EKFRASE_MOTOR_PERFIL: join(trab, 'perfil-gravador') }, stdio: 'ignore', timeout: 30_000 });
    f.on('exit', (c) => r(c));
    f.on('error', () => r(null));
  });
  for (let i = 0; i < 50 && !recebido.includes('"fim"'); i++) await new Promise((r) => setTimeout(r, 100));
  const linhas = recebido.trim().split('\n').map((l) => JSON.parse(l || '{}') as { token?: string; fim?: boolean; ok?: boolean });
  ok(saiu === 0 && linhas[0]?.token === token && linhas.at(-1)?.fim === true && linhas.at(-1)?.ok === true && !existsSync(tarefa), `o Desktop com --ekfrase-trabalhador vira só o processo que grava (saída ${saiu})`);
  ok((await janelas()) === 2, 'e o Desktop aberto continua como estava');
  ouvinte.close();
  await app.evaluate(() => (globalThis as unknown as { ekfraseMotor: { gravador: { janela(): { close(): void } | null } } }).ekfraseMotor.gravador.janela()?.close());
  for (let i = 0; i < 50 && (await janelas()) > 1; i++) await new Promise((r) => setTimeout(r, 100));
  ok((await janelas()) === 1, 'terminada a gravação, a janela dele fecha');
  ligadas();
  await app.close();

  // ⑭ D5: a rede em todo app, com um servidor só para o Desktop inteiro. (a) O servidor que não responde: o erro diz qual e
  // deixa trocar; a troca confere o endereço, recarrega os apps abertos e vale para todos; cada app tem os seus cookies.
  type Pedido = { rota: string; cookie: string };
  const pedidosDoServidor: Pedido[] = [];
  const servidorDeTeste = createServer((req, res) => {
    pedidosDoServidor.push({ rota: req.url ?? '', cookie: req.headers.cookie ?? '' });
    res.setHeader('content-type', 'application/json');
    if (req.url === '/api/v1/escrita/servidor') return res.end(JSON.stringify({ ok: true, nome: 'Escola de teste', versaoProtocolo: VERSAO_PROTOCOLO, aceitaCadastro: true }));
    if (req.url === '/api/v1/marcar') res.setHeader('set-cookie', 'ekfrase_lembrar=so-do-notas; Path=/; HttpOnly; Max-Age=86400');
    res.end(JSON.stringify({ ok: true, conta: null, csrf: 'x' }));
  });
  await new Promise<void>((r) => servidorDeTeste.listen(0, '127.0.0.1', r));
  const hostDoTeste = `127.0.0.1:${(servidorDeTeste.address() as { port: number }).port}`;
  const comServidor = { perfil: join(trab, 'perfil-d5'), pacotes: pacotesDoCastelo };
  const ligarD5 = async (): Promise<Page> => {
    app = await abrirMotor(comServidor);
    app.process().stderr?.on('data', (d: Buffer) => process.stdout.write(`   ${d.toString().trim()}\n`));
    const p = await app.firstWindow();
    await p.waitForSelector('.castelo', { timeout: 20_000 });
    await pronto();
    return p;
  };
  const irPara = (p: Page, endereco: string) =>
    p.evaluate((x) => {
      history.pushState(null, '', x);
      dispatchEvent(new PopStateEvent('popstate'));
    }, endereco);
  /** O pedido de uma página ao `/api/`: o status, ou "falhou". */
  const daApi = (p: Page, rota: string) => p.evaluate((r) => fetch(r).then((x) => `status ${x.status}`, () => 'falhou'), rota);
  let casteloD5 = await ligarD5();
  ok((await motor<Resultado>('instalar', pacotesDoCastelo, 'notas')).ok, 'instala o notas');
  let notasD5 = await abrirApp('notas', '0.1.0');
  await irPara(casteloD5, '/conta');
  await casteloD5.waitForSelector('[data-teste="desktop-servidor-nome"]', { timeout: 10_000 });
  ok(((await casteloD5.textContent('[data-teste="desktop-servidor-nome"]')) ?? '').includes('127.0.0.1:9'), 'acima do entrar, o castelo mostra o servidor do Desktop');
  await casteloD5.fill('form input[name="email"]', 'ana@exemplo.com');
  await casteloD5.fill('form input[name="senha"]', 'uma senha comprida');
  await casteloD5.click('form button[type="submit"]');
  const erroDeRede = await casteloD5.waitForSelector('[data-teste="erro-de-rede"] [role="alert"]', { timeout: 20_000 }).then((x) => x.textContent(), () => '');
  ok((erroDeRede ?? '').includes('127.0.0.1:9'), `entrar sem o servidor diz com quem não deu para falar ("${erroDeRede}")`);
  ok((await casteloD5.locator('[data-teste="erro-de-rede-tentar"]').count()) === 1, 'com o "Tentar de novo"');
  // sem internet de verdade, o texto diz isso (o servidor deste computador é a exceção: ele não precisa dela)
  await casteloD5.click('[data-teste="erro-de-rede-trocar"]');
  const caixa = '[data-teste="erro-de-rede"] [data-teste="desktop-servidor"]';
  await casteloD5.fill(`${caixa} [data-teste="desktop-servidor-endereco"]`, 'http://127.0.0.1:9');
  await casteloD5.press(`${caixa} [data-teste="desktop-servidor-endereco"]`, 'Enter');
  ok(await casteloD5.waitForSelector(`${caixa} [role="alert"]`, { timeout: 10_000 }).then(() => true, () => false), '"Trocar o servidor": o Enter confere (sem enviar o formulário), e um endereço que não responde é recusado');
  const naPonte = (p: Page, f: string, ...a: unknown[]) => p.evaluate(([g, x]) => (window as unknown as { ekfraseDesktop: Record<string, (...y: unknown[]) => Promise<unknown>> }).ekfraseDesktop[g as string]!(...(x as unknown[])), [f, a] as const);
  ok((await naPonte(notasD5, 'usarServidor', `http://${hostDoTeste}/`)) === false, 'nenhum app escolhe um servidor que não foi conferido');
  await casteloD5.fill(`${caixa} [data-teste="desktop-servidor-endereco"]`, `http://${hostDoTeste}`);
  // um endereço novo: o próprio Desktop pergunta antes do primeiro contato, e sem o sim nada sai do computador
  await responderPergunta(app, 1);
  await casteloD5.click(`${caixa} [data-teste="desktop-servidor-conferir"]`);
  await casteloD5.waitForSelector(`${caixa} [role="alert"]`, { timeout: 10_000 });
  const recusado = (await naPonte(notasD5, 'conferirServidor', `http://${hostDoTeste}/um-segredo`)) as { ok: boolean; erro?: string };
  const perguntas = await app.evaluate(() => (globalThis as unknown as { __perguntas: string[] }).__perguntas);
  ok(!recusado.ok && recusado.erro === 'recusado' && pedidosDoServidor.length === 0 && perguntas.length === 2 && perguntas.every((x) => x.includes(`http://${hostDoTeste}?`)), `sem a pessoa autorizar na pergunta do Desktop, nenhum pedido chega ao endereço novo ("${perguntas[0]}")`);
  await responderPergunta(app, 0);
  await casteloD5.click(`${caixa} [data-teste="desktop-servidor-conferir"]`);
  await casteloD5.waitForSelector(`${caixa} [data-teste="desktop-servidor-usar"]`, { timeout: 10_000 });
  await notasD5.evaluate(() => void ((window as unknown as { __antes?: boolean }).__antes = true));
  await casteloD5.click(`${caixa} [data-teste="desktop-servidor-usar"]`);
  const nomeNovo = await casteloD5.waitForFunction((h) => document.querySelector('[data-teste="desktop-servidor-nome"]')?.textContent?.includes(h), hostDoTeste, { timeout: 15_000 }).then(() => true, () => false);
  ok(nomeNovo, 'usar o servidor conferido recarrega o castelo nele');
  const recarregouNotas = await notasD5.waitForFunction(() => document.documentElement.dataset['app'] === 'notas@0.1.0' && !(window as unknown as { __antes?: boolean }).__antes, null, { timeout: 10_000 }).then(() => true, () => false);
  ok(recarregouNotas, 'e o notas também: o servidor é um só');
  ok((JSON.parse(readFileSync(join(comServidor.perfil, 'motor', 'servidor.json'), 'utf8')) as { servidor?: string }).servidor === `http://${hostDoTeste}/api/v1/`, 'a escolha fica no servidor.json');
  ok((await daApi(notasD5, '/api/v1/conta/eu')) === 'status 200', 'o notas fala com o servidor pelo /api/');
  ok((await notasD5.evaluate((h) => fetch(`http://${h}/api/v1/conta/eu`).then(() => 'chegou', () => 'falhou'), hostDoTeste)) === 'falhou', 'e só pelo /api/: direto, a página não alcança nem o próprio servidor');
  const quantos = pedidosDoServidor.length;
  ok((await daApi(notasD5, `/api/http://${hostDoTeste}/fora`)) === 'falhou' && (await daApi(notasD5, '/api/https://example.com/x')) === 'falhou' && pedidosDoServidor.length === quantos, 'um caminho que sairia da API do servidor não sai do Motor');
  await daApi(notasD5, '/api/v1/marcar');
  await daApi(notasD5, '/api/v1/de-novo');
  await daApi(casteloD5, '/api/v1/do-castelo');
  const cookieDe = (rota: string) => pedidosDoServidor.filter((p) => p.rota === rota).at(-1)?.cookie;
  ok(cookieDe('/api/v1/de-novo')?.includes('so-do-notas') === true && cookieDe('/api/v1/do-castelo')?.includes('so-do-notas') === false, 'cada app com os seus cookies: o do notas não vai nos pedidos do castelo');
  ok(!(await notasD5.evaluate(() => document.cookie)).includes('so-do-notas'), 'e a página nunca vê o cookie');
  await casteloD5.click('[data-teste="menu-desktop"]');
  await casteloD5.click('[data-teste="desktop-servidor-abrir"]');
  ok(await casteloD5.waitForSelector('.ekf-janela [data-teste="desktop-servidor-padrao"]', { timeout: 5_000 }).then(() => true, () => false), 'o ⚙ do Desktop mostra o servidor, com a volta ao padrão');
  await notasD5.waitForTimeout(500);
  const cifra = await app.evaluate(({ safeStorage }) => safeStorage.isEncryptionAvailable() && (process.platform !== 'linux' || safeStorage.getSelectedStorageBackend() !== 'basic_text'));
  await app.close();
  const cofreDasContas = join(comServidor.perfil, 'motor', 'contas.cofre');
  if (cifra) ok(existsSync(cofreDasContas) && !readFileSync(cofreDasContas, 'latin1').includes('so-do-notas'), 'a conta fica no disco cifrada pelo sistema');
  else ok(!existsSync(cofreDasContas), 'neste computador sem cifra do sistema, a conta não vai ao disco');
  casteloD5 = await ligarD5();
  notasD5 = await abrirApp('notas', '0.1.0');
  await daApi(notasD5, '/api/v1/reaberto');
  ok((cookieDe('/api/v1/reaberto') ?? '').includes('so-do-notas') === cifra, cifra ? 'aberto de novo, o notas continua com a conta dele' : 'aberto de novo, pede para entrar');
  await app.close();
  servidorDeTeste.close();

  // ⑮ X13-5: ao vivo com um Servidor Ekfrase. A página do castelo não alcança a rede; o fio cifrado vai pelo processo principal.
  const doServidor: unknown[] = [];
  const ligarServidor = async (nome: string) => {
    const s = criarServidor({ arquivo: join(trab, nome, 'ekfrase.db'), nome, aoErrar: (e) => doServidor.push(e) });
    const { porta } = await s.ligar(0);
    return { s, porta };
  };
  const [escola, clube] = [await ligarServidor('Escola ao vivo'), await ligarServidor('Clube ao vivo')];
  const ateQue = async (f: () => boolean, ms = 20_000): Promise<boolean> => {
    for (const fim = Date.now() + ms; Date.now() < fim && !f(); ) await new Promise((r) => setTimeout(r, 50));
    return f();
  };
  try {
    app = await abrirMotor({ perfil: join(trab, 'perfil-ao-vivo'), pacotes: pacotesDoCastelo, env: { EKFRASE_MOTOR_SERVIDOR: `http://127.0.0.1:${escola.porta}` } });
    app.process().stderr?.on('data', (d: Buffer) => process.stdout.write(`   ${d.toString().trim()}\n`));
    const c = await app.firstWindow();
    await c.waitForSelector('.castelo', { timeout: 20_000 });
    await pronto();
    const botaoDe = (chave: string) => c.locator([ptNucleo[chave], enNucleo[chave]].map((x) => `button:text-is(${JSON.stringify(x)})`).join(', ')).first();
    await irPara(c, '/conta');
    await botaoDe('conta.criar.link').click();
    await c.waitForSelector('form input[name="codigo"]', { timeout: 10_000 });
    await c.fill('form input[name="nome"]', 'Ana ao Vivo');
    await c.fill('form input[name="email"]', 'ana.aovivo@exemplo.com');
    await c.fill('form input[name="codigo"]', escola.s.codigo());
    await c.fill('form input[name="senha"]', 'uma senha comprida 1');
    await c.click('form button[type="submit"]');
    await botaoDe('kit.depois').click({ timeout: 60_000 });
    ok(await ateQue(() => escola.s.aoVivo() === 1), `com a conta num Servidor Ekfrase, o castelo fica ao vivo pelo processo principal (${escola.s.aoVivo()} ligação)`);
    const direto = await c.evaluate(
      (porta) =>
        new Promise<string>((r) => {
          try {
            const w = new WebSocket(`ws://127.0.0.1:${porta}/api/v1/fio`);
            w.onopen = () => r('abriu');
            w.onerror = () => r('barrado');
          } catch {
            r('barrado');
          }
        }),
      escola.porta,
    );
    ok(direto === 'barrado', 'e a página, sozinha, não abre um WebSocket nem com o próprio servidor');
    // outro app: o fio dele é outro, e quem não faz o aperto de mão não passa
    await motor<Resultado>('instalar', pacotesDoCastelo, 'notas');
    const n = await abrirApp('notas', '0.1.0');
    const lixo = await n.evaluate(
      () =>
        new Promise<string>((r) => {
          type Fio = { mandar(b: Uint8Array): void; esperando(): number; fechar(c: number): void };
          const passos: string[] = [];
          const abrirFio = (window as unknown as { ekfraseDesktop: { abrirFio(o: object): Fio } }).ekfraseDesktop.abrirFio;
          const fio = abrirFio({
            aoAbrir: () => {
              passos.push('abriu');
              fio.mandar(new Uint8Array([9, 9, 9]));
            },
            aoChegar: () => passos.push('chegou'),
            aoFechar: (codigo: number) => r([...passos, codigo].join(' ')),
          });
        }),
    );
    ok(lixo === 'abriu 4400' && escola.s.aoVivo() === 1, `o fio de outro app é outro, e o que não é o aperto de mão fecha ("${lixo}")`);
    // recarregar fecha o de antes; o novo abre com a chave já guardada
    await c.reload();
    await c.waitForSelector('.castelo', { timeout: 20_000 });
    ok(await ateQue(() => escola.s.aoVivo() === 0, 5000), 'recarregar a página fecha o fio dela');
    ok(await ateQue(() => escola.s.aoVivo() === 1), 'e a página nova abre o seu');
    // trocar de servidor: nada mais fala com o de antes; voltar traz a conta e o ao vivo
    await responderPergunta(app, 0);
    const doClube = (await naPonte(c, 'conferirServidor', `http://127.0.0.1:${clube.porta}`)) as { ok: boolean; base?: string };
    await naPonte(c, 'usarServidor', doClube.base ?? '').catch(() => undefined); // a página recarrega antes da resposta
    ok(doClube.ok && (await ateQue(() => escola.s.aoVivo() === 0)), 'trocar de servidor fecha o fio com o de antes');
    await c.waitForSelector('.castelo', { timeout: 20_000 });
    await new Promise((r) => setTimeout(r, 1500));
    ok(escola.s.aoVivo() === 0 && clube.s.aoVivo() === 0, 'sem conta no servidor novo, nenhum fio abre');
    await naPonte(c, 'usarServidor', null).catch(() => undefined);
    ok(await ateQue(() => escola.s.aoVivo() === 1), 'de volta ao primeiro, a conta e o ao vivo voltam');
    await app.close();
    ok(await ateQue(() => escola.s.aoVivo() === 0, 5000), 'fechar o Desktop fecha tudo');

    // ⑯ M1: um computador que nunca fala com o servidor entra na conta da Ana e troca com o dela só por uma mídia
    const midiaDosTextos = join(trab, 'midia-dos-textos');
    mkdirSync(midiaDosTextos);
    const listaDosTextos = join(trab, 'midias-dos-textos.json');
    writeFileSync(listaDosTextos, JSON.stringify([{ nome: 'Pendrive (G:)', raiz: midiaDosTextos }]));
    const naSincronia = () => (existsSync(join(midiaDosTextos, 'Ekfrase', 'sincronia')) ? readdirSync(join(midiaDosTextos, 'Ekfrase', 'sincronia')).sort() : []);
    const comTextos = async (perfilDele: string, servidor: string) => {
      app = await abrirMotor({ perfil: join(trab, perfilDele), pacotes: pacotesDoCastelo, env: { EKFRASE_MOTOR_SERVIDOR: servidor, EKFRASE_MOTOR_MIDIAS: listaDosTextos } });
      app.process().stderr?.on('data', (d: Buffer) => process.stdout.write(`   ${d.toString().trim()}\n`));
      const p = await app.firstWindow();
      await p.waitForSelector('.castelo', { timeout: 20_000 });
      await pronto();
      await irPara(p, '/conta');
      return p;
    };
    const retrato = async (p: Page, nome: string) => void (pastaDosPrints && (await p.screenshot({ path: join(pastaDosPrints, `textos-${nome}.png`) })));
    let isolado = await comTextos('perfil-isolado', SEM_SERVIDOR);
    await isolado.locator('[data-teste="entrar-por-midia"]').first().click();
    await isolado.locator('[data-midia-parte="pedir"] button').click();
    const codigoDele = ((await isolado.locator('[data-teste="midia-codigo"]').textContent({ timeout: 10_000 })) ?? '').trim();
    ok(naSincronia().length === 0, 'antes de a pessoa mandar, nada é gravado na mídia');
    await isolado.locator('[data-midia-parte="pedido"] .principal').click();
    await isolado.waitForSelector('[data-ekf-secao="midia"] .ekf-ok', { timeout: 10_000 });
    await retrato(isolado, 'pedido');
    ok(naSincronia().length === 1 && /^ekfrase-pedido-/.test(naSincronia()[0] ?? ''), `sem servidor, o pedido para entrar vai para a mídia (${naSincronia().join()})`);
    await app.close();

    const daAna = await comTextos('perfil-ao-vivo', `http://127.0.0.1:${escola.porta}`);
    // o Notas de mentira do ⑮ não sabe trocar: o castelo esperaria por ele, e a mídia nunca ficaria pronta (M1d; todos os apps, de verdade, é o `motor:uma-midia`)
    ok(await motor<boolean>('tirar', 'notas'), 'o app de mentira sai antes da troca');
    // sem a cifra do sistema (o Linux do CI) a conta não fica no disco: ela entra de novo, no aparelho que já era dela
    if (!cifra) {
      await daAna.waitForSelector('form input[name="senha"]', { timeout: 15_000 });
      await daAna.fill('form input[name="email"]', 'ana.aovivo@exemplo.com');
      await daAna.fill('form input[name="senha"]', 'uma senha comprida 1');
      await daAna.click('form button[type="submit"]');
    }
    // antes de a conta aparecer, o último menu do topo é outro
    await daAna.waitForFunction(() => document.body.innerText.includes('Ana ao Vivo'), null, { timeout: 30_000 });
    await daAna.locator('.ekf-acoes button[aria-haspopup="menu"]').last().click();
    await daAna.click('[data-teste="menu-midia"]');
    await daAna.locator('.ekf-janela [data-ekf-secao="midia"] .ekf-aviso button').click({ timeout: 20_000 });
    await daAna.fill('.ekf-janela form[data-midia-parte="aprovar"] input[name="codigo"]', codigoDele);
    await daAna.fill('.ekf-janela form[data-midia-parte="aprovar"] input[name="senha"]', 'uma senha comprida 1');
    await retrato(daAna, 'aprovar');
    // M1c: o servidor registra o aparelho e a resposta dele se perde. A tela diz o que espera, o Cancelar solta e aprovar de novo dá certo
    const terminar = ServerResponse.prototype.end;
    let perdidas = 0;
    let mudo = true;
    ServerResponse.prototype.end = function (this: ServerResponse, ...a: unknown[]) {
      if (this.req.url?.startsWith('/api/v1/chaves/aparelhos/esperar')) {
        if (mudo) perdidas++;
        else setTimeout(() => (terminar as (...x: unknown[]) => ServerResponse).apply(this, a), 2000); // devagar: o recado de antes não pode passar pelo do fim
        return this;
      }
      return (terminar as (...x: unknown[]) => ServerResponse).apply(this, a);
    } as typeof terminar;
    try {
      await daAna.click('.ekf-janela form[data-midia-parte="aprovar"] button[type="submit"]');
      const parada = await ateQue(() => perdidas === 1, 30_000);
      const noServidor = await daAna.waitForSelector('.ekf-janela form[data-passo="servidor"] [data-teste="andamento"]', { timeout: 5000 }).then((e) => e.textContent(), () => null);
      ok(parada && !!noServidor, `com o servidor mudo, a tela da aprovação diz o que está esperando ("${noServidor?.trim() ?? ''}")`);
      await daAna.waitForSelector('.ekf-janela [data-teste="andamento"] small', { timeout: 20_000 });
      await retrato(daAna, 'aprovar-parado');
      await daAna.click('.ekf-janela [data-teste="aprovar-cancelar"]');
      const recado = await daAna.waitForSelector('.ekf-janela [data-ekf-secao="midia"] .ekf-ok', { timeout: 5000 }).then((e) => e.textContent(), () => null);
      await retrato(daAna, 'aprovar-cancelado');
      ok(!!recado && (await daAna.locator('.ekf-janela form[data-midia-parte="aprovar"]').count()) === 0 && !naSincronia().some((n) => n.startsWith('ekfrase-resposta-')), 'o Cancelar solta a tela na hora, avisa do aparelho e não deixa resposta na mídia');
    } finally {
      mudo = false;
    }
    await daAna.locator('.ekf-janela [data-ekf-secao="midia"] .ekf-aviso button').click({ timeout: 20_000 });
    ok((await daAna.locator('.ekf-janela [data-ekf-secao="midia"] .ekf-ok').count()) === 0, 'e o recado do cancelamento sai ao abrir o pedido de novo');
    await daAna.fill('.ekf-janela form[data-midia-parte="aprovar"] input[name="codigo"]', codigoDele);
    await daAna.fill('.ekf-janela form[data-midia-parte="aprovar"] input[name="senha"]', 'uma senha comprida 1');
    await daAna.click('.ekf-janela form[data-midia-parte="aprovar"] button[type="submit"]');
    // a fase "pronta" sozinha não basta: a troca automática do castelo pode acabar antes da aprovação. O recado só vem depois de tudo gravado
    await daAna.waitForSelector('.ekf-janela [data-ekf-secao="midia"] .ekf-ok', { timeout: 60_000 });
    await daAna.waitForSelector('.ekf-janela [data-fase="pronta"]', { timeout: 30_000 });
    ServerResponse.prototype.end = terminar;
    await retrato(daAna, 'pronta');
    ok(naSincronia().length === 2 && naSincronia()[0]?.startsWith('ekfrase-castelo-') === true && naSincronia()[1]?.startsWith('ekfrase-resposta-') === true, `aprovado de novo com o mesmo código, a resposta e os textos já estão na mídia (${naSincronia().join()})`);
    await app.close();

    isolado = await comTextos('perfil-isolado', SEM_SERVIDOR);
    ok(await ateQue(() => naSincronia().filter((n) => n.startsWith('ekfrase-castelo-')).length === 2, 30_000), `de volta, o computador sem servidor entra e troca sozinho (${naSincronia().join()})`);
    ok(!naSincronia().some((n) => n.startsWith('ekfrase-resposta-')), 'e a resposta usada sai da mídia');
    const nomeDaConta = await isolado.waitForFunction(() => document.body.innerText.includes('Ana ao Vivo'), null, { timeout: 15_000 }).then(() => true, () => false);
    await retrato(isolado, 'entrou');
    ok(nomeDaConta, 'com o nome da conta na tela, sem nunca ter falado com o servidor');
    ok(await isolado.evaluate(() => Object.keys((window as unknown as { ekfraseMidia: object }).ekfraseMidia).every((k) => !/raiz|caminho/.test(k))) && !(await isolado.content()).includes('midia-dos-textos'), 'e o caminho da mídia não chega à página');
    await app.close();
    ok(doServidor.length === 0, `sem nenhum erro nos servidores${doServidor.length ? `: ${doServidor.join('; ')}` : ''}`);
  } finally {
    await Promise.all([escola.s.desligar(), clube.s.desligar()]);
  }

  // ⑭ (b) Entrar e mandar um feedback no castelo contra a ponte de verdade (PHP e MariaDB; o CI do público não os tem no job do
  // Motor, e aí este pedaço é pulado, com aviso). EKFRASE_TESTE_PONTE=0 pula também aqui.
  // o `scripts/ambiente.ts` (a ponte neste computador) não vai ao público: por isso só se importa se existe
  const caminhoDoAmbiente = join(RAIZ, 'scripts', 'ambiente.ts');
  const ambiente = process.env['EKFRASE_TESTE_PONTE'] !== '0' && existsSync(caminhoDoAmbiente) ? ((await import(pathToFileURL(caminhoDoAmbiente).href)) as Ambiente) : null;
  const temPhp = !!ambiente && spawnSync(ambiente.php(), ['-r', 'exit(extension_loaded("pdo_mysql") && extension_loaded("sodium") ? 0 : 1);']).status === 0;
  const temBanco = temPhp && (await ambiente.garantirMariaDB().then(() => true, () => false));
  if (!ambiente || !temBanco) console.log('  --  sem PHP e MariaDB neste computador: o login e o feedback contra a ponte foram pulados');
  else {
    const PORTA = 8093;
    const { banco, escreverSegredos, esperarPorta, instalarPonte, ligarPonte } = ambiente;
    // sem e-mail ligado, a ponte cria a conta na hora (com a senha no formulário)
    const segredos = escreverSegredos(join(trab, 'ponte', 'segredos.php'), banco('ekfrase_motor_teste'), 'teste');
    instalarPonte(segredos, ['--recriar', '--exemplo']);
    let ponte = ligarPonte(segredos, PORTA);
    try {
      if (!(await esperarPorta(PORTA, 15))) throw new Error('a ponte local não ligou');
      app = await abrirMotor({ perfil: join(trab, 'perfil-ponte'), pacotes: pacotesDoCastelo, env: { EKFRASE_MOTOR_SERVIDOR: `http://127.0.0.1:${PORTA}` } });
      app.process().stderr?.on('data', (d: Buffer) => process.stdout.write(`   ${d.toString().trim()}\n`));
      const c = await app.firstWindow();
      await c.waitForSelector('.castelo', { timeout: 20_000 });
      await pronto();
      await motor<Resultado>('instalar', pacotesDoCastelo, 'notas');
      const n = await abrirApp('notas', '0.1.0');
      const contaDe = (p: Page) => p.evaluate(() => fetch('/api/v1/conta/eu').then((r) => r.json()).then((x: { conta?: { email?: string } | null }) => x.conta?.email ?? null, () => 'falhou'));
      const texto = (chave: string) => [ptNucleo[chave], enNucleo[chave]].filter((x): x is string => !!x);
      const botao = (p: Page, chave: string, onde = '') => p.locator(texto(chave).map((x) => `${onde} button:text-is(${JSON.stringify(x)})`).join(', ')).first();
      await irPara(c, '/conta');
      await botao(c, 'conta.criar.link').click();
      await c.waitForSelector('form input[name="senha"]', { timeout: 10_000 }).catch(() => undefined);
      await c.fill('form input[name="nome"]', 'Ana do Roteiro');
      await c.fill('form input[name="email"]', 'ana.roteiro@exemplo.com');
      await c.fill('form input[name="senha"]', 'uma senha comprida 1');
      await c.click('form button[type="submit"]');
      await botao(c, 'kit.depois').click({ timeout: 60_000 });
      ok((await contaDe(c)) === 'ana.roteiro@exemplo.com', 'criar a conta no castelo do Desktop funciona contra a ponte de verdade');
      ok((await contaDe(n)) === null, 'e o notas não entrou junto: um login por app');
      ok(((await naPonte(n, 'servidor')) as { email?: string }).email === 'ana.roteiro@exemplo.com', 'mas já sabe o e-mail, para o formulário vir preenchido');
      // sair e entrar de novo, com o e-mail e a senha
      await c.evaluate(async () => {
        const eu = (await fetch('/api/v1/conta/eu').then((r) => r.json())) as { csrf: string };
        await fetch('/api/v1/conta/sair', { method: 'POST', headers: { 'X-CSRF-Token': eu.csrf, 'Content-Type': 'application/json' }, body: '{}' });
      });
      await c.reload();
      await c.waitForSelector('form input[name="senha"]', { timeout: 15_000 });
      await c.waitForFunction(() => document.querySelector<HTMLInputElement>('form input[name="email"]')?.value !== '', null, { timeout: 5_000 }).catch(() => undefined);
      ok((await c.inputValue('form input[name="email"]')) === 'ana.roteiro@exemplo.com', 'o formulário de entrar vem com o e-mail');
      await c.fill('form input[name="senha"]', 'uma senha comprida 1');
      await c.click('form button[type="submit"]');
      await c.waitForFunction(() => !document.querySelector('form input[name="senha"]'), null, { timeout: 60_000 }).catch(() => undefined);
      ok((await contaDe(c)) === 'ana.roteiro@exemplo.com', 'entrar no castelo do Desktop funciona');
      // o feedback, com a ponte desligada no meio
      await irPara(c, '/apps');
      await c.waitForSelector('[data-teste="apps-motor"]', { timeout: 10_000 });
      ponte.kill();
      await new Promise((r) => setTimeout(r, 500));
      await c.locator(texto('feedback.botao').map((x) => `button[aria-label=${JSON.stringify(x)}]`).join(', ')).first().click();
      await c.waitForSelector('.ekf-janela textarea', { timeout: 30_000 });
      await c.fill('.ekf-janela textarea', 'Um feedback do roteiro do Motor.');
      await c.click('.ekf-janela form button[type="submit"]');
      const semPonte = await c.waitForSelector('.ekf-janela [data-teste="erro-de-rede"] [role="alert"]', { timeout: 20_000 }).then((x) => x.textContent(), () => '');
      ok((semPonte ?? '').includes(`127.0.0.1:${PORTA}`), `o feedback com o servidor fora do ar diz qual servidor ("${semPonte}")`);
      ponte = ligarPonte(segredos, PORTA);
      await esperarPorta(PORTA, 15);
      await c.click('.ekf-janela [data-teste="erro-de-rede-tentar"]');
      const foi = await c.waitForSelector('.ekf-janela .ekf-ok', { timeout: 20_000 }).then((x) => x.textContent(), () => '');
      ok(/FB-\d+/.test(foi ?? ''), `"Tentar de novo" manda o feedback, sem escrever de novo ("${foi}")`);
      await app.close();
    } finally {
      ponte.kill();
    }
  }
} catch (e) {
  falhas.push(String(e));
  console.error(e);
} finally {
  await app.close().catch(() => undefined);
  if (existsSync(trab)) rmSync(trab, { recursive: true, force: true });
}
console.log(falhas.length ? `\n${falhas.length} de ${passos} passos do Motor falharam.` : `\nMotor: ${passos} passos, tudo certo.`);
process.exit(falhas.length ? 1 : 0);
