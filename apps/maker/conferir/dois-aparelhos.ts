// SPDX-License-Identifier: MPL-2.0
/**
 * DOIS APARELHOS NO MESMO MUNDO (X6): dois navegadores separados (cada um é um aparelho, com as chaves dele) entram na
 * mesma conta de exemplo, e o nome do mundo mudado em um aparece no outro, pela ponte local. Tira os prints.
 * DUAS CONTAS NO MESMO MUNDO (X6b): a segunda conta (`--outra=`) entra pelo link do convite como editor (escreve, e a
 * primeira vê), é tirada, entra de novo como leitora (vê e não escreve), e o cursor de uma aparece na outra.
 *
 *   node scripts/abrir.ts maker --sem-abrir        (em outra janela: o banco, a ponte e o Maker)
 *   node apps/maker/conferir/dois-aparelhos.ts <pasta-dos-prints> [--conta=perfil@exemplo.local] [--outra=outra@exemplo.local]
 *
 * Cada rodada põe um aparelho novo em cada conta (um navegador novo); a ponte aceita até 30 por conta
 * (`APARELHOS_MAXIMO`). Cheia, o núcleo não liga (`#doc-nucleo` não aparece): use outras contas de exemplo.
 *
 * Sai com 0 se tudo isso aconteceu; 1 senão.
 */
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { chromium, type Page } from 'playwright';

const BASE = 'http://127.0.0.1:5173/maker/';
const saida = process.argv[2] ?? 'prints-x6';
const conta = process.argv.find((a) => a.startsWith('--conta='))?.slice(8) ?? 'perfil@exemplo.local';
const outra = process.argv.find((a) => a.startsWith('--outra='))?.slice(8) ?? 'outra@exemplo.local';
mkdirSync(saida, { recursive: true });

const nav = await chromium.launch();
const erros: string[] = [];

async function aparelho(nome: string, email = conta): Promise<Page> {
  const ctx = await nav.newContext({ viewport: { width: 1280, height: 860 } });
  const p = await ctx.newPage();
  p.on('pageerror', (e) => erros.push(`${nome}: ${e.message}`));
  p.on('console', (m) => m.type() === 'error' && !/favicon|404|401/.test(m.text()) && erros.push(`${nome}: ${m.text()}`));
  await p.goto(BASE, { waitUntil: 'load', timeout: 120_000 });
  // a tela inicial do app: "Entrar" abre o formulário
  await p.getByRole('button', { name: /^(Entrar|Sign in|Log in)$/ }).first().click({ timeout: 120_000 });
  await p.waitForSelector('form input[name="email"]', { timeout: 30_000 });
  await p.fill('form input[name="email"]', email);
  await p.fill('form input[type="password"]', 'vernakula');
  await p.press('form input[type="password"]', 'Enter');
  await p.waitForFunction(() => !document.querySelector('form input[name="email"]'), undefined, { timeout: 60_000 });
  await p.goto(`${BASE}app`, { waitUntil: 'load', timeout: 120_000 });
  // os botões "Compartilhar" e "Rede e aparelhos" só aparecem com o Maker no núcleo
  await p.waitForSelector('#doc-nucleo:not([hidden])', { timeout: 60_000 });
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

// ---------- X6b: duas contas no mesmo mundo ----------

/** Abre "Compartilhar" em A e cria um link com o papel; devolve o link. */
async function convidar(papel: 'editor' | 'leitor'): Promise<string> {
  await a.click('#doc-share');
  await a.waitForSelector('.compartilhar', { timeout: 20_000 });
  await a.locator('.compartilhar select').first().selectOption(papel);
  await a.locator('.compartilhar .ekf-botao.principal').click();
  await a.waitForSelector('.link-do-convite', { timeout: 30_000 });
  const link = await a.inputValue('.link-do-convite');
  return link;
}
async function fecharJanela(p: Page): Promise<void> {
  await p.keyboard.press('Escape');
  await p.locator('#janelas button').first().click().catch(() => undefined);
}

const linkEditor = await convidar('editor');
await a.screenshot({ path: join(saida, 'a-4-compartilhar.png') });
await fecharJanela(a);
const c = await aparelho('C', outra);
await c.goto(linkEditor, { waitUntil: 'load', timeout: 120_000 });
const entrou = await esperarNome(c, nomeB, 60_000);
console.log(`${entrou ? '✓' : '✗'} a outra conta entrou pelo link como editora (${await nomeDe(c)})`);
ok &&= entrou;
await c.waitForSelector('#doc-papel:not([hidden])', { timeout: 20_000 }).catch(() => undefined);
await c.screenshot({ path: join(saida, 'c-1-editora.png') });
const nomeC = `${nomeA}, mudado pela outra conta`;
await renomear(c, nomeC);
const viuC = await esperarNome(a, nomeC);
console.log(`${viuC ? '✓' : '✗'} a dona viu a mudança da editora (${await nomeDe(a)})`);
ok &&= viuC;

// o cursor: A mexe o mouse no mapa, C vê
for (let i = 0; i < 12; i++) {
  await a.mouse.move(300 + i * 10, 300 + i * 5);
  await a.waitForTimeout(400);
}
let cursor = false;
try {
  await c.waitForSelector('#map[data-cursores="1"]', { timeout: 30_000 });
  cursor = true;
} catch {
  cursor = false;
}
console.log(`${cursor ? '✓' : '✗'} o cursor da dona aparece na outra conta`);
ok &&= cursor;
// o nome do cursor (a nota do RA-4/B1; Alcy, 13/12): na nuvem com conta, o da dona na lista assinada
const nomeDoCursor = (await c.getAttribute('#map', 'data-cursores-nomes')) ?? '';
// a linha "Mundo de <dona> · você é …" do painel também sai da lista
const linhaDoPapel = (await c.textContent('#doc-papel')) ?? '';
const nomeCerto = nomeDoCursor !== '' && !nomeDoCursor.includes('|') && linhaDoPapel.includes(nomeDoCursor);
console.log(`${nomeCerto ? '✓' : '✗'} o cursor diz o nome da dona pela lista ("${nomeDoCursor}"; "${linhaDoPapel}")`);
ok &&= nomeCerto;
await c.screenshot({ path: join(saida, 'c-2-cursor.png') });

// tirar a editora; convidar de novo como leitora
await a.click('#doc-share');
await a.waitForSelector('.compartilhar', { timeout: 20_000 });
a.once('dialog', (d) => void d.accept());
await a.locator('.compartilhar .mundos li', { hasText: /Passar a leitor|Make reader/ }).getByRole('button', { name: /^(Tirar|Remove)$/ }).click();
await a.waitForFunction(() => document.querySelectorAll('.compartilhar .mundos li').length >= 1 && !/Passar a leitor|Make reader/.test(document.querySelector('.compartilhar')?.textContent ?? ''), undefined, { timeout: 30_000 });
await a.screenshot({ path: join(saida, 'a-5-tirou.png') });
await fecharJanela(a);
const linkLeitor = await convidar('leitor');
await fecharJanela(a);
await c.goto(linkLeitor, { waitUntil: 'load', timeout: 120_000 });
await esperarNome(c, nomeC, 60_000);
let leitora = false;
try {
  await c.waitForSelector('.app.so-leitura', { timeout: 30_000 });
  leitora = (await c.isDisabled('#doc-name')) && !(await c.isVisible('#mode-edit'));
} catch {
  leitora = false;
}
console.log(`${leitora ? '✓' : '✗'} como leitora, a outra conta vê o mundo e não tem as ferramentas`);
ok &&= leitora;
const nomeD = `${nomeA}, depois da leitora entrar`;
await renomear(a, nomeD);
const leu = await esperarNome(c, nomeD);
console.log(`${leu ? '✓' : '✗'} a leitora vê a mudança da dona (${await nomeDe(c)})`);
ok &&= leu;
await c.screenshot({ path: join(saida, 'c-3-leitora.png') });

// os prints da janela "Compartilhar" no celular e no PC, claro e escuro
await a.click('#doc-share');
await a.waitForSelector('.compartilhar', { timeout: 20_000 });
for (const [rotulo, w, h] of [['celular', 360, 780], ['pc', 1280, 860]] as const) {
  for (const tema of ['light', 'dark'] as const) {
    await a.setViewportSize({ width: w, height: h });
    await a.emulateMedia({ colorScheme: tema });
    await a.waitForTimeout(800);
    const lateral = await a.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    if (lateral > 0) erros.push(`A compartilhar ${rotulo} ${tema}: rolagem lateral de ${lateral}px`);
    await a.screenshot({ path: join(saida, `a-compartilhar-${rotulo}-${tema === 'light' ? 'claro' : 'escuro'}.png`), fullPage: true });
  }
}
for (const [rotulo, w, h] of [['celular', 360, 780], ['pc', 1280, 860]] as const) {
  for (const tema of ['light', 'dark'] as const) {
    await c.setViewportSize({ width: w, height: h });
    await c.emulateMedia({ colorScheme: tema });
    await c.waitForTimeout(800);
    await c.screenshot({ path: join(saida, `c-leitora-${rotulo}-${tema === 'light' ? 'claro' : 'escuro'}.png`), fullPage: true });
  }
}

for (const e of erros) console.log(`  erro: ${e}`);
await nav.close();
console.log(ok ? 'Os dois aparelhos e as duas contas se viram.' : 'FALHOU.');
process.exit(ok ? 0 : 1);
