// SPDX-License-Identifier: MPL-2.0
/**
 * Os prints da página inicial (PI-2): uma tela de cada app e um recorte do castelo no modo jogo, claro e escuro,
 * em WebP de 720 × 450, gravados em `apps/castelo/public/inicio/`. Só dados de exemplo (as contas `*@exemplo.local`).
 *
 * Com os apps ligados aqui (`node scripts/abrir.ts <app> --sem-abrir` para castelo, maker e writer; o Notas com `npm run notas`):
 *   node apps/castelo/conferir/prints-inicio.mjs [<pasta dos PNG para olhar>] [--so=<app>]
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const SAIDA = join(dirname(fileURLToPath(import.meta.url)), '..', 'public', 'inicio');
const args = process.argv.slice(2);
const olhar = args.find((a) => !a.startsWith('--'));
const so = args.find((a) => a.startsWith('--so='))?.slice(5);

/** O que cada print mostra: o endereço, a conta de exemplo (se precisa entrar) e passos antes do print. */
const PRINTS = [
  { id: 'maker', url: 'http://127.0.0.1:5173/maker/app', entrar: 'professora@exemplo.local', inicio: 'http://127.0.0.1:5173/maker/', espera: 3000, passos: async (p) => { await p.getByLabel(/Nome do mundo|World name/).fill('Ilha do Farol'); await p.keyboard.press('Tab'); await p.fill('#world-seed', 'farol'); await p.keyboard.press('Enter'); await p.click('#world-fit'); await p.waitForTimeout(1500); await p.waitForFunction(() => document.getElementById('loading').hidden); } },
  {
    id: 'writer',
    url: 'http://127.0.0.1:5350/writer/',
    // sem conta: uma história com um capítulo, uma cena e um parágrafo, na folha de escrever
    passos: async (p, tema) => {
      await p.click('[data-teste="entrada-outra-forma"] >> visible=true').catch(() => p.click('text=/Começar a escrever|Start writing/'));
      await p.waitForSelector('[data-teste="tela-estante"]');
      await p.click('[data-teste="nova-historia"]');
      await p.waitForSelector('[data-teste="tela-historia"]');
      await p.keyboard.press('Control+k');
      await p.keyboard.type(tema === 'light' ? 'capítulo' : 'capítulo');
      await p.keyboard.press('Enter');
      await p.waitForSelector('[data-teste="linha-capitulo"]');
      await p.focus('[data-teste="linha-capitulo"]');
      await p.keyboard.press('Control+Enter');
      await p.waitForSelector('[data-teste="linha-cena"]');
      await p.focus('[data-teste="linha-cena"]');
      await p.keyboard.press('Enter');
      await p.waitForSelector('[data-teste="editor"]');
      await p.keyboard.type(
        'O farol acendeu sozinho naquela noite. Ninguém na vila sabia quem tinha subido a escada, mas todos viram a luz girar sobre o mar, devagar, como quem procura alguém.\n\n-- Foi o vento -- disse a velha Rosa, sem tirar os olhos da janela.',
        { delay: 2 },
      );
      await p.waitForTimeout(800);
    },
  },
  {
    id: 'notas',
    url: 'http://127.0.0.1:5360/notas/app',
    // sem conta (npm run notas): uma nota nova com o título e duas linhas
    passos: async (p) => {
      await p.click('[data-teste="entrada-outra-forma"] >> visible=true', { timeout: 5000 }).catch(() => undefined);
      await p.click('[data-teste="nota-nova"] >> visible=true');
      await p.waitForTimeout(600);
      await p.keyboard.type('Ideias para o capítulo 3\nO farol acende sozinho.\nQuem subiu a escada?', { delay: 2 });
      await p.waitForTimeout(800);
    },
  },
  { id: 'biblioteca', url: 'http://127.0.0.1:5330/biblioteca/app', espera: 1500 },
  { id: 'castelo', url: 'http://127.0.0.1:5300/#/patio', espera: 2500 },
];

mkdirSync(SAIDA, { recursive: true });
if (olhar) mkdirSync(olhar, { recursive: true });
const nav = await chromium.launch();
for (const pr of PRINTS) {
  if (so && pr.id !== so) continue;
  for (const tema of ['light', 'dark']) {
    const ctx = await nav.newContext({ viewport: { width: 1280, height: 800 }, colorScheme: tema, deviceScaleFactor: 1 });
    const p = await ctx.newPage();
    if (pr.entrar) {
      await p.goto(pr.inicio, { waitUntil: 'load' });
      await p.waitForTimeout(1200);
      if (!(await p.$('form input[type="email"]'))) await p.click('button:text-matches("^(Entrar|Sign in)$")').catch(() => undefined);
      await p.fill('form input[type="email"]', pr.entrar);
      await p.fill('form input[type="password"]', 'vernakula');
      await p.press('form input[type="password"]', 'Enter');
      await p.waitForFunction(() => !document.querySelector('form input[type="email"]'), undefined, { timeout: 60_000 });
    }
    await p.goto(pr.url, { waitUntil: 'load' });
    if (pr.passos) await pr.passos(p, tema);
    await p.waitForTimeout(pr.espera ?? 600);
    const png = await p.screenshot();
    const rotulo = tema === 'light' ? 'claro' : 'escuro';
    if (olhar) writeFileSync(join(olhar, `${pr.id}-${rotulo}.png`), png);
    // o WebP sai do próprio Chromium (sem dependência nova): o PNG num canvas de 720 × 450
    const webp = await p.evaluate(async (b64) => {
      const img = new Image();
      img.src = `data:image/png;base64,${b64}`;
      await img.decode();
      const c = document.createElement('canvas');
      c.width = 720;
      c.height = 450;
      const g = c.getContext('2d');
      g.imageSmoothingQuality = 'high';
      g.drawImage(img, 0, 0, 720, 450);
      return c.toDataURL('image/webp', 0.82).split(',')[1];
    }, png.toString('base64'));
    const arq = join(SAIDA, `${pr.id}-${rotulo}.webp`);
    writeFileSync(arq, Buffer.from(webp, 'base64'));
    console.log(`✓ ${arq} (${Math.round(Buffer.from(webp, 'base64').length / 1024)} KB)`);
    await ctx.close();
  }
}
await nav.close();
