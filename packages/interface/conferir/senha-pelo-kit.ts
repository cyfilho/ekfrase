// SPDX-License-Identifier: MPL-2.0
/**
 * A SENHA NOVA PELO KIT (X13-2, `FormSenhaPeloKit` de `src/Conta.tsx`) no navegador de verdade, com o Notas falando com um
 * Servidor Ekfrase sem e-mail: "Esqueci a senha", as 12 palavras erradas e as certas, entra, e a senha nova vale em outro navegador.
 *
 *   node packages/interface/conferir/senha-pelo-kit.ts            só confere
 *   node packages/interface/conferir/senha-pelo-kit.ts <pasta>    e grava os prints (360 px e PC, claro e escuro)
 *
 * Não precisa da ponte nem do banco. Leva uns 20 s.
 */
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { novaPessoa } from '@ekfrase/identidade';
import { chromium, type Page } from 'playwright';
import { createServer } from 'vite';
import { criarServidor } from '../../../sistema/servidor/src/index.ts';
import { Cliente, fazerChaves } from '../../../tests/apoio-protocolo.ts';

const pasta = process.argv[2];
if (pasta) mkdirSync(pasta, { recursive: true });
const dados = mkdtempSync(join(tmpdir(), 'ekfrase-kit-'));
const s = criarServidor({ arquivo: join(dados, 'ekfrase.db'), nome: 'Servidor de conferência' });
const onde = await s.ligar(0);
const raiz = `http://127.0.0.1:${onde.porta}`;
const app = join(import.meta.dirname, '../../../apps/notas');
const site = await createServer({ root: app, configFile: join(app, 'vite.config.ts'), logLevel: 'error', server: { port: 5397, proxy: { '/api': raiz } } });
await site.listen();

const EMAIL = 'rosa@exemplo.local';
const { kit } = novaPessoa('pt');
const c = new Cliente(`${raiz}/api/v1/`);
await c.pedir('GET', 'conta/eu');
const { chaves } = await fazerChaves(c.desafio, 'a senha de antes', { semente: kit.semente });
assert.equal((await c.pedir('POST', 'conta/criar', { nome: 'Rosa', email: EMAIL, codigo: s.codigo(), chaves })).dados['ok'], true);

const nav = await chromium.launch();
const erros: string[] = [];
async function abrir(o: { largura?: number; tema?: 'light' | 'dark' } = {}): Promise<Page> {
  const p = await (await nav.newContext({ viewport: { width: o.largura ?? 1280, height: 800 }, colorScheme: o.tema ?? 'light', locale: 'pt-BR' })).newPage();
  p.setDefaultTimeout(10_000);
  p.on('pageerror', (e) => erros.push(e.message));
  p.on('console', (m) => m.type() === 'error' && !/status of (4|5)\d\d/.test(m.text()) && erros.push(m.text()));
  await p.goto('http://127.0.0.1:5397/notas/');
  return p;
}
const janela = (p: Page) => p.getByRole('dialog');
async function ateOKit(p: Page): Promise<void> {
  await p.getByRole('button', { name: /^Entrar( na conta Ekfrase)?$/ }).first().click();
  await janela(p).getByRole('button', { name: /esqueci/i }).click();
  await janela(p).locator('input[type=email]').fill(EMAIL);
  await janela(p).locator('button[type=submit]').click();
  await janela(p).locator('textarea').waitFor();
}

try {
  if (pasta)
    for (const [largura, tema] of [[360, 'light'], [360, 'dark'], [1280, 'light'], [1280, 'dark']] as const) {
      const p = await abrir({ largura, tema });
      await ateOKit(p);
      assert.equal(await p.evaluate(() => document.documentElement.scrollWidth > innerWidth), false, `rolagem lateral em ${largura}`);
      await p.screenshot({ path: join(pasta, `kit-${largura}-${tema}.png`) });
      await p.context().close();
    }

  const p = await abrir();
  await ateOKit(p);
  assert.equal(await p.evaluate(() => document.activeElement?.tagName), 'TEXTAREA');
  const enviar = async (palavras: string, senha: string) => {
    await janela(p).locator('textarea').fill(palavras);
    await janela(p).locator('input[type=password]').fill(senha);
    await janela(p).locator('button[type=submit]').click();
  };
  await enviar(novaPessoa('pt').kit.palavras.join(' '), 'a senha nova');
  await janela(p).getByRole('alert').waitFor();
  console.log(`✓ outro kit: ${await janela(p).getByRole('alert').innerText()}`);
  if (pasta) await p.screenshot({ path: join(pasta, 'kit-recusado.png') });
  await enviar(kit.palavras.join(' '), 'a senha nova');
  await p.waitForFunction(async () => (await (await fetch('/api/v1/conta/eu')).json()).conta?.nome === 'Rosa');
  await janela(p).locator('textarea').waitFor({ state: 'detached' });
  if (pasta) await p.screenshot({ path: join(pasta, 'kit-entrou.png') });
  console.log('✓ as 12 palavras certas: entrou');

  const q = await abrir();
  await q.getByRole('button', { name: /^Entrar( na conta Ekfrase)?$/ }).first().click();
  await janela(q).locator('input[type=email]').fill(EMAIL);
  await janela(q).locator('input[type=password]').fill('a senha nova');
  await janela(q).locator('button[type=submit]').click();
  await q.waitForFunction(async () => (await (await fetch('/api/v1/conta/eu')).json()).conta?.nome === 'Rosa');
  console.log('✓ a senha nova entra em outro navegador');
  assert.deepEqual(erros, []);
} finally {
  await nav.close();
  await site.close();
  await s.desligar();
  rmSync(dados, { recursive: true, force: true });
}
