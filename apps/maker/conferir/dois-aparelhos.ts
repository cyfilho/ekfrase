// SPDX-License-Identifier: MPL-2.0
/**
 * DOIS APARELHOS NO MESMO MUNDO (X6): dois navegadores separados (cada um é um aparelho, com as chaves dele) entram na
 * mesma conta de exemplo, e o nome do mundo mudado em um aparece no outro, pela ponte local. Tira os prints.
 *
 *   node scripts/abrir.ts maker --sem-abrir        (em outra janela: o banco, a ponte e o Maker)
 *   node apps/maker/conferir/dois-aparelhos.ts <pasta-dos-prints> [--conta=professora@exemplo.local]
 *
 * Sai com 0 se as duas pontas viram a mudança da outra; 1 senão.
 */
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { chromium, type Page } from 'playwright';

const BASE = 'http://127.0.0.1:5173/maker/';
const saida = process.argv[2] ?? 'prints-x6';
const conta = process.argv.find((a) => a.startsWith('--conta='))?.slice(8) ?? 'professora@exemplo.local';
mkdirSync(saida, { recursive: true });

const nav = await chromium.launch();
const erros: string[] = [];

async function aparelho(nome: string): Promise<Page> {
  const ctx = await nav.newContext({ viewport: { width: 1280, height: 860 } });
  const p = await ctx.newPage();
  p.on('pageerror', (e) => erros.push(`${nome}: ${e.message}`));
  p.on('console', (m) => m.type() === 'error' && !/favicon|404|401/.test(m.text()) && erros.push(`${nome}: ${m.text()}`));
  await p.goto(BASE, { waitUntil: 'load', timeout: 120_000 });
  // a tela inicial do app: "Entrar" abre o formulário
  await p.getByRole('button', { name: /^(Entrar|Sign in|Log in)$/ }).first().click({ timeout: 120_000 });
  await p.waitForSelector('form input[name="email"]', { timeout: 30_000 });
  await p.fill('form input[name="email"]', conta);
  await p.fill('form input[type="password"]', 'vernakula');
  await p.press('form input[type="password"]', 'Enter');
  await p.waitForFunction(() => !document.querySelector('form input[name="email"]'), undefined, { timeout: 60_000 });
  await p.goto(`${BASE}app`, { waitUntil: 'load', timeout: 120_000 });
  // o botão "Rede e aparelhos" só aparece com o Maker no núcleo
  await p.waitForSelector('#doc-rede:not([hidden])', { timeout: 60_000 });
  await p.waitForFunction(() => !/Trazendo/.test(document.getElementById('doc-cloud')?.textContent ?? ''), undefined, { timeout: 60_000 });
  return p;
}

const nomeDe = (p: Page) => p.inputValue('#doc-name');
async function renomear(p: Page, nome: string): Promise<void> {
  await p.fill('#doc-name', nome);
  await p.press('#doc-name', 'Enter');
  await p.locator('#map').click({ position: { x: 5, y: 5 } }).catch(() => undefined);
  await p.keyboard.press('Control+s');
}
async function esperarNome(p: Page, nome: string, ms = 60_000): Promise<boolean> {
  try {
    await p.waitForFunction((n) => (document.getElementById('doc-name') as HTMLInputElement | null)?.value === n, nome, { timeout: ms, polling: 500 });
    return true;
  } catch {
    return false;
  }
}

let ok = true;
const a = await aparelho('A');
const nomeA = `Mundo de A ${Date.now() % 100000}`;
await renomear(a, nomeA);
await a.waitForTimeout(3000);
await a.screenshot({ path: join(saida, 'a-1-renomeou.png') });

const b = await aparelho('B');
// B abre o mundo que mudou por último (o de A); se não, abre pela lista
if ((await nomeDe(b)) !== nomeA) {
  await b.click('#doc-open');
  await b.locator('.mundos li', { hasText: nomeA }).getByRole('button').first().click();
}
const viu = await esperarNome(b, nomeA, 30_000);
console.log(`${viu ? '✓' : '✗'} B abriu o mundo de A (${await nomeDe(b)})`);
ok &&= viu;
await b.screenshot({ path: join(saida, 'b-1-abriu.png') });

const nomeB = `${nomeA}, mudado em B`;
await renomear(b, nomeB);
const voltou = await esperarNome(a, nomeB);
console.log(`${voltou ? '✓' : '✗'} A viu a mudança de B (${await nomeDe(a)})`);
ok &&= voltou;
await a.screenshot({ path: join(saida, 'a-2-viu.png') });

// a "Rede e aparelhos" no Maker
await a.click('#doc-rede');
await a.waitForSelector('[data-ekf-secao="rede"] [data-caminho]', { timeout: 20_000 });
await a.screenshot({ path: join(saida, 'a-3-rede.png') });
const ponte = await a.getAttribute('[data-caminho="ponte"]', 'data-ligado');
console.log(`${ponte === 'sim' ? '✓' : '✗'} a ponte ligada na "Rede e aparelhos" (${ponte})`);
ok &&= ponte === 'sim';

await a.keyboard.press('Escape');
await a.locator('#janelas button').first().click().catch(() => undefined);
// "Meus mundos" (a lista do índice) e as telas no celular e no escuro
await b.click('#doc-open');
await b.waitForSelector('.mundos li', { timeout: 20_000 });
await b.screenshot({ path: join(saida, 'b-2-meus-mundos.png') });
await b.keyboard.press('Escape');
for (const [rotulo, w, h] of [['celular', 360, 780], ['pc', 1280, 860]] as const) {
  for (const tema of ['light', 'dark'] as const) {
    await b.setViewportSize({ width: w, height: h });
    await b.emulateMedia({ colorScheme: tema });
    await b.waitForTimeout(800);
    const lateral = await b.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    if (lateral > 0) erros.push(`B ${rotulo} ${tema}: rolagem lateral de ${lateral}px`);
    await b.screenshot({ path: join(saida, `b-${rotulo}-${tema === 'light' ? 'claro' : 'escuro'}.png`), fullPage: true });
  }
}

for (const e of erros) console.log(`  erro: ${e}`);
await nav.close();
console.log(ok ? 'Os dois aparelhos se viram.' : 'FALHOU.');
process.exit(ok ? 0 : 1);
