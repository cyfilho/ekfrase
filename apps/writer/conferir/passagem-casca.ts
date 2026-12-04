// SPDX-License-Identifier: MPL-2.0
/**
 * A PASSAGEM DO WRITER AO NÚCLEO NA CASCA DO COMPUTADOR (X8-3, `docs/writer/PLANO.md` §14.8), no Electron de verdade,
 * sem conta e com um servidor de mentira (só a `escrita/servidor`, que diz se o núcleo está aberto):
 *
 * 1. O núcleo FECHADO: a pasta, a senha, o espelho "sempre", "escrever sem conta", uma cena com um texto (o formato de
 *    antes, `textos-local.db`).
 * 2. O núcleo ABERTO: a senha, a passagem, a estante com a história; a folha com o texto de antes; digita mais e FECHA A
 *    JANELA LOGO (antes da pausa da folha e dos 300 ms do núcleo: é o `descarregar()` do `antesDeTrancar` que segura).
 * 3. De novo: a folha tem o que foi digitado antes de fechar; o espelho `.md` tem o texto (lido do núcleo pelo processo
 *    principal); o `textos-local.db` continua (não passou 30 dias).
 * 4. A marca da passagem 31 dias atrás (no cofre da pasta): ao abrir, a conferência passa e o `textos-local.db` sai; o texto
 *    continua na folha.
 *
 *   node apps/writer/conferir/passagem-casca.ts [--sem-montar]
 *
 * Precisa do Electron da casca (`npm ci` em sistema/writer-os/casca). Sai com 0 se tudo aconteceu; 1 senão.
 */
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { _electron, type ElectronApplication, type Page } from 'playwright';
import { electron, montar } from '../../../sistema/writer-os/casca/scripts/montar.ts';
import { Roteiro } from '../../../tests/teclado.spec.ts';

const RAIZ = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const SENHA = 'senha da passagem';
const ANTES = 'Escrito no formato de antes.';
const DEPOIS = ' E mais isto, logo antes de fechar.';
const DIA = 24 * 60 * 60 * 1000;

function arquivos(pasta: string): string[] {
  if (!existsSync(pasta)) return [];
  return readdirSync(pasta).flatMap((n) => {
    const c = join(pasta, n);
    return statSync(c).isDirectory() ? arquivos(c) : [c];
  });
}

// ---------- o servidor de mentira ----------

let aberto = false;
const pedidos: string[] = [];
const servidor = createServer((req, res) => {
  const caminho = (req.url ?? '').split('?')[0] ?? '';
  pedidos.push(`${req.method} ${caminho}`);
  const responder = (codigo: number, corpo: unknown) => {
    res.writeHead(codigo, { 'content-type': 'application/json' });
    res.end(JSON.stringify(corpo));
  };
  if (caminho.endsWith('/escrita/servidor')) return responder(200, { ok: true, nome: 'teste', versaoProtocolo: 1, aceitaCadastro: true, nucleo: aberto, migracao: 1 });
  if (caminho.endsWith('/conta/eu')) return responder(200, { ok: true, conta: null });
  responder(401, { ok: false, erro: 'login' });
});
await new Promise<void>((ok) => servidor.listen(0, '127.0.0.1', ok));
const porta = (servidor.address() as AddressInfo).port;

// ---------- a casca ----------

if (!process.argv.includes('--sem-montar')) await montar();
const base = mkdtempSync(join(tmpdir(), 'ekfrase-passagem-casca-'));
const pasta = join(base, 'Documentos', 'Ekfrase Writer');
const env: Record<string, string> = {
  ...(Object.fromEntries(Object.entries(process.env).filter(([k, v]) => k !== 'ELECTRON_RUN_AS_NODE' && v !== undefined)) as Record<string, string>),
  EKFRASE_CASCA_PERFIL: join(base, 'perfil'),
  EKFRASE_CASCA_DOCUMENTOS: join(base, 'Documentos'),
  EKFRASE_CASCA_ESPELHO_MS: '200',
  EKFRASE_CASCA_SERVIDOR: `http://127.0.0.1:${porta}/api/v1/`,
};
const abrir = (): Promise<ElectronApplication> => _electron.launch({ executablePath: electron(), args: [join(RAIZ, 'sistema', 'writer-os', 'casca')], env });

async function janela(app: ElectronApplication): Promise<Page> {
  const p = await app.firstWindow();
  await p.waitForLoadState('domcontentloaded');
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.setIgnoreMouseEvents(true));
  return p;
}
async function fechar(app: ElectronApplication): Promise<void> {
  const saiu = new Promise<void>((ok) => app.once('close', () => ok()));
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.close());
  await Promise.race([saiu, new Promise((ok) => setTimeout(ok, 20000))]);
}

const falhas: string[] = [];
let passos = 0;
const falar = (l: string) => console.log(l);
function contar(r: Roteiro): void {
  passos += r.passos;
  falhas.push(...r.falhas);
}
const erros: string[] = [];

/** A senha da pasta, já lembrada (da 2ª vez em diante). */
async function entrar(r: Roteiro, p: Page): Promise<void> {
  r.ok(await r.esperar('casca-abrir'), 'a casca pede a senha');
  if (!(await r.focoEm('casca-senha'))) await r.tabAte('casca-senha');
  await p.keyboard.type(SENHA);
  await r.tecla('Enter');
}

/** Vai à folha de uma cena (pelo endereço, como um link do app). */
async function irParaCena(p: Page, cena: string): Promise<void> {
  await p.evaluate((c) => {
    history.pushState(null, '', `/writer/app/escrever/${c}`);
    dispatchEvent(new PopStateEvent('popstate'));
  }, cena);
}
const textoDaFolha = (p: Page): Promise<string> => p.evaluate(() => document.querySelector('[data-teste="editor"]')?.textContent ?? '');

let cena = '';
try {
  // ================= 1. o formato de antes =================
  let app = await abrir();
  let p = await janela(app);
  p.on('pageerror', (e) => erros.push(e.message));
  let r = new Roteiro(p, falar);
  try {
    r.ok(await r.esperar('casca-pasta'), '1. a casca abre na escolha da pasta');
    await r.tecla('Enter');
    r.ok(await r.esperar('casca-criar-senha'), 'pede a senha nova');
    await p.keyboard.type(SENHA);
    await r.tecla('Tab');
    await p.keyboard.type(SENHA);
    await r.tecla('Enter');
    r.ok(await r.esperar('casca-espelho'), 'pergunta do espelho');
    await r.tecla('Shift+Tab');
    await r.tecla('Enter');
    await p.waitForSelector('[data-teste="entrada-outra-forma"]', { timeout: 10000 }).catch(() => null);
    if (await r.tabAte('entrada-outra-forma')) await r.tecla('Enter');
    r.ok(await r.esperar('tela-estante'), 'sem conta: a estante');
    if (await r.tabAte('nova-historia')) await r.tecla('Enter');
    r.ok(await r.esperar('tela-historia'), 'história nova');
    if (await r.comando('novo-capitulo')) await r.esperar('linha-capitulo');
    if (!(await r.focoEm('linha-capitulo'))) await r.tabAte('linha-capitulo');
    await r.tecla('Control+Enter');
    r.ok(await r.esperar('linha-cena'), 'cena nova');
    await p.waitForFunction(() => document.activeElement?.getAttribute('data-teste') === 'linha-cena', null, { timeout: 5000 }).catch(() => null);
    if (!(await r.focoEm('linha-cena'))) await r.tabAte('linha-cena');
    await r.tecla('Enter');
    r.ok(await r.esperar('editor'), 'a folha abre');
    cena = /\/escrever\/([0-9a-f-]{36})/.exec(p.url())?.[1] ?? '';
    r.ok(cena !== '', `o id da cena está no endereço (${p.url()})`);
    await p.keyboard.type(ANTES, { delay: 4 });
    await p.waitForFunction(() => document.querySelector('[data-teste="gravacao"]')?.getAttribute('data-estado') === 'salvo', null, { timeout: 8000 }).catch(() => null);
    r.ok((await p.getAttribute('[data-teste="gravacao"]', 'data-estado')) === 'salvo', 'o texto foi gravado no formato de antes');
    r.ok(existsSync(join(pasta, 'dados', 'textos-local.db')), 'o textos-local.db existe');
    r.ok(!pedidos.some((x) => x.includes('/docs/')), 'nada de docs/* com o núcleo fechado');
  } finally {
    contar(r);
    await fechar(app);
  }

  // ================= 2. o núcleo aberto: a passagem =================
  aberto = true;
  app = await abrir();
  p = await janela(app);
  p.on('pageerror', (e) => erros.push(e.message));
  r = new Roteiro(p, falar);
  try {
    await entrar(r, p);
    r.ok(await r.esperar('tela-estante', 30000), '2. depois da passagem, a estante');
    const docs = arquivos(join(pasta, 'dados')).filter((f) => /docs-[0-9a-f]{32}\.db$/.test(f));
    r.ok(docs.length === 1, `os documentos do núcleo moram no docs-<pessoa>.db (${docs.length})`);
    r.ok((await p.$$('[data-teste="livro"]')).length === 1, 'a história de antes está na estante');
    await irParaCena(p, cena);
    r.ok(await r.esperar('editor', 15000), 'a folha da cena abre no núcleo');
    await p.waitForFunction((t) => (document.querySelector('[data-teste="editor"]')?.textContent ?? '').includes(t), ANTES, { timeout: 15000 }).catch(() => null);
    r.ok((await textoDaFolha(p)).includes(ANTES), 'a folha tem o texto de antes');
    await p.focus('[data-teste="editor"]');
    await p.keyboard.press('Control+End');
    await p.keyboard.type(DEPOIS, { delay: 2 });
  } finally {
    contar(r);
    // logo: antes da pausa de 400 ms da folha e dos 300 ms do núcleo
    await fechar(app);
  }

  // ================= 3. de novo: o que foi digitado ficou =================
  app = await abrir();
  p = await janela(app);
  p.on('pageerror', (e) => erros.push(e.message));
  r = new Roteiro(p, falar);
  try {
    await entrar(r, p);
    r.ok(await r.esperar('tela-estante', 30000), '3. a estante, sem passar de novo');
    await irParaCena(p, cena);
    r.ok(await r.esperar('editor', 15000), 'a folha abre');
    await p.waitForFunction((t) => (document.querySelector('[data-teste="editor"]')?.textContent ?? '').includes(t), DEPOIS.trim(), { timeout: 10000 }).catch(() => null);
    const t = await textoDaFolha(p);
    r.ok(t.includes(ANTES + DEPOIS), `o texto digitado antes de fechar a janela ficou ("${t.slice(0, 120)}")`);
    let md = false;
    for (let i = 0; i < 40 && !md; i++) {
      md = arquivos(join(pasta, 'espelho')).some((f) => f.endsWith('.md') && readFileSync(f, 'utf8').includes(ANTES + DEPOIS));
      if (!md) await p.waitForTimeout(250);
    }
    r.ok(md, 'o espelho .md tem o texto do núcleo');
    r.ok(existsSync(join(pasta, 'dados', 'textos-local.db')), 'o textos-local.db continua (não passou 30 dias)');
    r.ok(!arquivos(join(pasta, 'dados')).some((f) => readFileSync(f).includes(Buffer.from('logo antes de fechar'))), 'o texto não aparece legível nos bancos');
    const marca = await p.evaluate(() => (window as unknown as { ekfraseCasca: { rascunhos: { todos(): Record<string, string> } } }).ekfraseCasca.rascunhos.todos()['ekfrase.writer.nucleo.sem-conta'] ?? null);
    r.ok(marca !== null && Date.now() - Number(marca) < DIA, `a marca da passagem está no cofre da pasta (${marca})`);
    await p.evaluate((v) => (window as unknown as { ekfraseCasca: { rascunhos: { por(k: string, v: string): boolean } } }).ekfraseCasca.rascunhos.por('ekfrase.writer.nucleo.sem-conta', v), String(Date.now() - 31 * DIA));
  } finally {
    contar(r);
    await fechar(app);
  }

  // ================= 4. 31 dias depois: o formato de antes sai =================
  app = await abrir();
  p = await janela(app);
  p.on('pageerror', (e) => erros.push(e.message));
  r = new Roteiro(p, falar);
  try {
    await entrar(r, p);
    r.ok(await r.esperar('tela-estante', 30000), '4. a estante');
    let saiu = false;
    for (let i = 0; i < 80 && !saiu; i++) {
      saiu = !existsSync(join(pasta, 'dados', 'textos-local.db'));
      if (!saiu) await p.waitForTimeout(250);
    }
    r.ok(saiu, 'passados 30 dias, a conferência passou e o textos-local.db saiu');
    r.ok(!existsSync(join(pasta, 'dados', 'textos-local.db-wal')), 'e o -wal dele');
    await irParaCena(p, cena);
    r.ok(await r.esperar('editor', 15000), 'a folha abre');
    await p.waitForFunction((t) => (document.querySelector('[data-teste="editor"]')?.textContent ?? '').includes(t), DEPOIS.trim(), { timeout: 10000 }).catch(() => null);
    r.ok((await textoDaFolha(p)).includes(ANTES + DEPOIS), 'o texto continua no núcleo');
  } finally {
    contar(r);
    await fechar(app);
  }
  if (erros.length) falhas.push(`erros na página: ${erros.join(' | ')}`);
} catch (e) {
  falhas.push(`parou: ${e instanceof Error ? e.stack : String(e)}`);
} finally {
  servidor.close();
  rmSync(base, { recursive: true, force: true, maxRetries: 5 });
}

console.log(`\n${passos} passos, ${falhas.length} falhas`);
for (const f of falhas) console.log(`  XX ${f}`);
process.exit(falhas.length ? 1 : 0);
