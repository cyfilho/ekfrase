// SPDX-License-Identifier: MPL-2.0
/** O que os roteiros do Maker com navegador dividem (`dois-aparelhos.ts` e `apagar.ts`): entrar, renomear, convidar, os prints. */
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { chromium, type Page } from 'playwright';

const BASE = 'http://127.0.0.1:5173/maker/';
const opcao = (nome: string) => process.argv.find((a) => a.startsWith(`--${nome}=`))?.slice(nome.length + 3);

export const saida = process.argv[2] ?? 'prints-maker';
mkdirSync(saida, { recursive: true });
export const nav = await chromium.launch();
export const erros: string[] = [];
let ok = true;

export const contas = (conta: string, outra: string) => ({ conta: opcao('conta') ?? conta, outra: opcao('outra') ?? outra });

export function conferir(certo: boolean, texto: string): void {
  console.log(`${certo ? '✓' : '✗'} ${texto} (${Math.round(performance.now() / 1000)} s)`);
  ok &&= certo;
}

export async function terminar(certo: string): Promise<never> {
  for (const e of erros) console.log(`  erro: ${e}`);
  await nav.close();
  console.log(ok ? certo : 'FALHOU.');
  process.exit(ok ? 0 : 1);
}

export async function aparelho(nome: string, email: string): Promise<Page> {
  const ctx = await nav.newContext({ viewport: { width: 1280, height: 860 } });
  const p = await ctx.newPage();
  p.on('pageerror', (e) => erros.push(`${nome}: ${e.message}`));
  p.on('console', (m) => m.type() === 'error' && !/favicon|404|401/.test(m.text()) && erros.push(`${nome}: ${m.text()} ${m.location().url}`));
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

export const nomeDe = (p: Page) => p.inputValue('#doc-name');
export async function renomear(p: Page, nome: string): Promise<void> {
  await p.fill('#doc-name', nome);
  await p.press('#doc-name', 'Enter');
  await p.locator('#map').click({ position: { x: 5, y: 5 } }).catch(() => undefined);
  await p.keyboard.press('Control+s');
}
/** Um mundo novo com este nome (o que abriu sozinho pode ser o de outra rodada, com os membros dela). */
export async function mundoNovo(p: Page, nome: string): Promise<void> {
  const antes = await p.inputValue('#world-seed');
  await p.click('#doc-new');
  await p.waitForFunction((s) => (document.getElementById('world-seed') as HTMLInputElement).value !== s, antes, { timeout: 30_000 });
  await renomear(p, nome);
}
export async function esperarNome(p: Page, nome: string, ms = 60_000): Promise<boolean> {
  try {
    await p.waitForFunction((n) => (document.getElementById('doc-name') as HTMLInputElement | null)?.value === n, nome, { timeout: ms, polling: 500 });
    return true;
  } catch {
    return false;
  }
}

/** Abre "Compartilhar" e cria um link com o papel; devolve o link. */
export async function convidar(a: Page, papel: 'editor' | 'leitor'): Promise<string> {
  await a.click('#doc-share');
  await a.waitForSelector('.compartilhar', { timeout: 20_000 });
  await a.locator('.compartilhar select').first().selectOption(papel);
  await a.locator('.compartilhar .ekf-botao.principal').click();
  await a.waitForSelector('.link-do-convite', { timeout: 30_000 });
  const link = await a.inputValue('.link-do-convite');
  return link;
}
export async function fecharJanela(p: Page): Promise<void> {
  await p.keyboard.press('Escape');
  await p.locator('#janelas button').first().click({ timeout: 500 }).catch(() => undefined);
}

/** Os prints no celular e no PC, claro e escuro, e a rolagem lateral conferida. */
export async function telas(p: Page, nome: string, inteira = false): Promise<void> {
  for (const [rotulo, w, h] of [['celular', 360, 780], ['pc', 1280, 860]] as const) {
    for (const tema of ['light', 'dark'] as const) {
      await p.setViewportSize({ width: w, height: h });
      await p.emulateMedia({ colorScheme: tema });
      await p.waitForTimeout(500);
      const lateral = await p.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      if (lateral > 0) erros.push(`${nome} ${rotulo} ${tema}: rolagem lateral de ${lateral}px`);
      await p.screenshot({ path: join(saida, `${nome}-${rotulo}-${tema === 'light' ? 'claro' : 'escuro'}.png`), fullPage: inteira });
    }
  }
  await p.emulateMedia({ colorScheme: 'light' });
}
