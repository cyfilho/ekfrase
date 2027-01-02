// SPDX-License-Identifier: MPL-2.0
/**
 * O WRITER, O NOTAS E O MAKER NUM SERVIDOR EKFRASE (X13-4), no navegador de verdade: em cada um, uma conta nasce pelo formulário
 * com o código do servidor (o errado recusado), escreve, e outro navegador da mesma conta recebe. No Writer e no Maker, outra conta
 * entra pelo link do convite. O feedback não aparece, e nenhum app pede ao servidor uma rota que ele não tem. Com dois navegadores
 * na mesma cena, o que um digita aparece no outro pelo fio cifrado (X13-5), sem nenhum pedido de documentos por HTTP.
 *
 *   node packages/interface/conferir/servidor-ekfrase.ts            só confere
 *   node packages/interface/conferir/servidor-ekfrase.ts <pasta>    e grava os prints do formulário (360 px e PC, claro e escuro)
 *
 * Não precisa da ponte nem do banco: liga um servidor vazio e os três apps. Leva cerca de um minuto. Sai com 0 se tudo deu certo.
 */
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium, type Locator, type Page } from 'playwright';
import { createServer } from 'vite';
import { criarServidor } from '../../../sistema/servidor/src/index.ts';

const PORTAS = { writer: 5394, notas: 5395, maker: 5396 } as const;
type App = keyof typeof PORTAS;
const SENHA = 'a senha de conferência';
const pasta = process.argv[2];
if (pasta) mkdirSync(pasta, { recursive: true });

const dados = mkdtempSync(join(tmpdir(), 'ekfrase-x13-'));
const erros: string[] = [];
const s = criarServidor({ arquivo: join(dados, 'ekfrase.db'), nome: 'Servidor de conferência', aoErrar: (e) => erros.push(`servidor: ${String(e)}`) });
const onde = await s.ligar(0);
const sites = await Promise.all(
  Object.entries(PORTAS).map(async ([app, port]) => {
    const root = join(import.meta.dirname, '../../../apps', app);
    const site = await createServer({ root, configFile: join(root, 'vite.config.ts'), logLevel: 'error', server: { port, proxy: { '/api': { target: `http://127.0.0.1:${onde.porta}`, ws: true } } } });
    await site.listen();
    return site;
  }),
);
const nav = await chromium.launch();

let ok = true;
const conferir = (certo: boolean, texto: string) => {
  console.log(`${certo ? '✓' : '✗'} ${texto} (${Math.round(performance.now() / 1000)} s)`);
  ok &&= certo;
};
const chegou = (f: Promise<unknown>) => f.then(() => true, () => false);
async function ateQue(f: () => boolean): Promise<void> {
  for (let i = 0; i < 200 && !f(); i++) await new Promise((r) => setTimeout(r, 50));
}
const baseDe = (app: App) => `http://127.0.0.1:${PORTAS[app]}/${app}/`;

/** Um navegador novo, que anota os erros da página e toda rota que o servidor disse não ter. */
async function navegador(app: App, quem: string, o: { largura?: number; tema?: 'light' | 'dark' } = {}): Promise<Page> {
  const ctx = await nav.newContext({ viewport: { width: o.largura ?? 1280, height: 860 }, colorScheme: o.tema ?? 'light', locale: 'pt-BR' });
  const p = await ctx.newPage();
  p.setDefaultTimeout(30_000);
  p.on('pageerror', (e) => erros.push(`${app}, ${quem}: ${e.message}`));
  p.on('console', (m) => m.type() === 'error' && !/status of (4|5)\d\d/.test(m.text()) && erros.push(`${app}, ${quem}: ${m.text()}`));
  p.on('response', (r) => {
    if (r.status() !== 404 || !r.url().includes('/api/v1/')) return;
    void r.json().then((d: { erro?: string }) => d.erro === 'rota' && erros.push(`${app}, ${quem}: pediu ${r.request().method()} ${new URL(r.url()).pathname}`), () => undefined);
  });
  await p.goto(baseDe(app), { waitUntil: 'load' });
  return p;
}
async function formulario(p: Page, criar: boolean): Promise<Locator> {
  const email = p.locator('form input[name=email]').first();
  const botao = p.getByRole('button', { name: /^Entrar( na conta Ekfrase)?$/ }).first();
  await email.or(botao).first().waitFor();
  if (!(await email.isVisible())) await botao.click();
  const f = p.locator('form.ekf-form').filter({ has: p.locator('input[name=email]') }).first();
  if (criar) {
    await f.getByRole('button', { name: /criar/i }).last().click();
    await f.locator('input[name=codigo]').waitFor();
  }
  return f;
}
const entrou = (p: Page) => p.waitForFunction(() => Object.keys(localStorage).some((k) => /^ekfrase\.aparelho\.[0-9a-f]{32}$/.test(k)), undefined, { timeout: 60_000 });

async function criarConta(app: App, quem: string): Promise<Page> {
  const p = await navegador(app, quem);
  const f = await formulario(p, true);
  await f.locator('input[name=nome]').fill(quem);
  await f.locator('input[name=email]').fill(`${quem}-${app}@exemplo.local`);
  await f.locator('input[type=password]').fill(SENHA);
  const enviar = async (codigo: string) => {
    await f.locator('input[name=codigo]').fill(codigo);
    await f.locator('button[type=submit]').click();
  };
  if (quem === 'ana') {
    await enviar('AAAA-AAAA');
    const aviso = f.getByRole('alert');
    conferir((await chegou(aviso.waitFor())) && /código do servidor/i.test(await aviso.innerText()), `${app}: o código errado é recusado`);
  }
  await enviar(s.codigo().toLowerCase());
  await entrou(p);
  return p;
}
async function entrar(app: App, quem: string): Promise<Page> {
  const p = await navegador(app, `${quem} (2)`);
  const f = await formulario(p, false);
  await f.locator('input[name=email]').fill(`${quem}-${app}@exemplo.local`);
  await f.locator('input[type=password]').fill(SENHA);
  await f.locator('button[type=submit]').click();
  await entrou(p);
  return p;
}
async function semFeedback(app: App, p: Page): Promise<void> {
  const topo = await chegou(p.locator('.ekf-acoes').first().waitFor());
  conferir(topo && (await p.getByRole('button', { name: /feedback/i }).count()) === 0, `${app}: o topo não tem o feedback`);
}

async function writer(): Promise<void> {
  const app = `${baseDe('writer')}app`;
  const [a, c] = await Promise.all([criarConta('writer', 'ana'), criarConta('writer', 'caio')]);
  await a.goto(app, { waitUntil: 'load' });
  await a.locator('[data-teste=tela-estante]').waitFor();
  await semFeedback('writer', a);
  await a.locator('[data-teste=nova-historia]').click();
  await a.locator('[data-teste=abrir-ficha]').click();
  await a.locator('[data-teste=ficha-titulo]').fill('A Casa do Rio');
  await a.keyboard.press('Escape');
  await a.locator('[data-teste=novo-capitulo]').click();
  await a.locator('[data-teste=linha-capitulo] [data-teste=acoes-capitulo]').click();
  await a.getByRole('menuitem', { name: 'Nova cena neste capítulo' }).click();
  const historia = a.url();
  const cena = `${app}/escrever/${await a.locator('[data-teste=linha-cena]').getAttribute('data-item')}`;
  await a.waitForTimeout(600);
  await a.goto(cena, { waitUntil: 'load' });
  await a.locator('[data-teste=editor]').click();
  await a.keyboard.type('O rio subiu de noite.');
  await a.waitForTimeout(1500);

  const b = await entrar('writer', 'ana');
  await b.goto(app, { waitUntil: 'load' });
  conferir(await chegou(b.getByText('A Casa do Rio').first().waitFor()), 'writer: a história chegou ao outro navegador');
  await b.goto(cena, { waitUntil: 'load' });
  conferir(await chegou(b.locator('[data-teste=editor]').getByText('O rio subiu de noite.').waitFor()), 'writer: o texto da cena também');

  // ao vivo: os dois na mesma cena, e nada de documentos pelo HTTP enquanto escrevem
  const pedidos: string[] = [];
  let ultimo = Date.now();
  for (const p of [a, b]) {
    p.on('request', (r) => {
      if (!r.url().includes('/api/v1/docs/')) return;
      pedidos.push(new URL(r.url()).pathname);
      ultimo = Date.now();
    });
  }
  // a página que acabou de abrir pergunta por HTTP até o fio dela ficar pronto, e o `aoVivo` conta também os fios do Notas e do Maker
  await ateQue(() => s.aoVivo() >= 2 && Date.now() - ultimo > 2000);
  pedidos.length = 0;
  await b.locator('[data-teste=editor]').click();
  await b.keyboard.press('Control+End');
  await b.keyboard.type(' E ninguém ouviu.');
  const daquiPraLa = await chegou(a.locator('[data-teste=editor]').getByText('E ninguém ouviu.').waitFor({ timeout: 3000 }));
  await a.keyboard.press('Control+End');
  await a.keyboard.type(' Só a Rosa.');
  const deLaPraCa = await chegou(b.locator('[data-teste=editor]').getByText('Só a Rosa.').waitFor({ timeout: 3000 }));
  conferir(daquiPraLa && deLaPraCa, 'writer: dois navegadores na mesma cena se veem');
  await a.waitForTimeout(5000);
  conferir(s.aoVivo() >= 2 && pedidos.length === 0, `writer: tudo pelo fio cifrado (${s.aoVivo()} ligações; ${pedidos.length} pedidos de documentos por HTTP em 5 s)`);

  await a.goto(historia, { waitUntil: 'load' });
  await a.locator('[data-teste=abrir-compartilhar]').click();
  await a.locator('[data-teste=convite-criar]').click();
  const link = await a.locator('[data-teste=convite-link]').inputValue();
  await c.goto(link, { waitUntil: 'load' });
  await c.locator('[data-teste=convite-aceitar]').click();
  await c.locator('[data-teste=tela-historia]').waitFor({ timeout: 60_000 });
  await c.goto(app, { waitUntil: 'load' });
  conferir(await chegou(c.getByText('A Casa do Rio').first().waitFor()), 'writer: a outra conta entrou pelo convite');
}

async function notas(): Promise<void> {
  const texto = 'Pão, café e o livro da Rosa';
  const a = await criarConta('notas', 'ana');
  await a.goto(`${baseDe('notas')}app`, { waitUntil: 'load' });
  await semFeedback('notas', a);
  await a.locator('[data-teste=nota-nova]').click();
  await a.locator('.ProseMirror').first().click();
  await a.keyboard.type(texto);
  await a.waitForTimeout(1500);
  const b = await entrar('notas', 'ana');
  await b.goto(`${baseDe('notas')}app`, { waitUntil: 'load' });
  conferir(await chegou(b.getByText(texto).first().waitFor()), 'notas: a nota chegou ao outro navegador');
}

async function maker(): Promise<void> {
  const nomeAqui = (p: Page, nome: string) => chegou(p.waitForFunction((n) => (document.getElementById('doc-name') as HTMLInputElement | null)?.value === n, nome));
  const abrir = async (p: Page) => {
    await p.goto(`${baseDe('maker')}app`, { waitUntil: 'load' });
    await p.locator('#doc-nucleo:not([hidden])').waitFor();
    await p.waitForFunction(() => !/Trazendo/.test(document.getElementById('doc-cloud')?.textContent ?? ''));
  };
  const [a, c] = await Promise.all([criarConta('maker', 'ana'), criarConta('maker', 'caio')]);
  await abrir(a);
  await semFeedback('maker', a);
  await a.locator('#doc-name').fill('Terra de Ana');
  await a.locator('#doc-name').press('Enter');
  await a.keyboard.press('Control+s');
  await a.waitForTimeout(2500);
  const b = await entrar('maker', 'ana');
  await abrir(b);
  conferir(await nomeAqui(b, 'Terra de Ana'), 'maker: o mundo abriu no outro navegador');

  await a.locator('#doc-share').click();
  await a.locator('.compartilhar select').first().selectOption('editor');
  await a.locator('.compartilhar .ekf-botao.principal').click();
  await c.goto(await a.locator('.link-do-convite').inputValue(), { waitUntil: 'load' });
  conferir(await nomeAqui(c, 'Terra de Ana'), 'maker: a outra conta entrou pelo convite');
}

async function prints(): Promise<void> {
  if (!pasta) return;
  for (const [largura, tema] of [[360, 'light'], [360, 'dark'], [1280, 'light'], [1280, 'dark']] as const) {
    const p = await navegador('notas', 'print', { largura, tema });
    const f = await formulario(p, true);
    await f.locator('input[name=codigo]').scrollIntoViewIfNeeded();
    if (await p.evaluate(() => document.documentElement.scrollWidth > innerWidth)) erros.push(`rolagem lateral em ${largura}`);
    await p.screenshot({ path: join(pasta, `codigo-${largura}-${tema}.png`) });
    await p.context().close();
  }
}

try {
  await Promise.all(
    Object.entries({ writer, notas, maker, prints }).map(([nome, f]) =>
      f().catch(async (e: unknown) => {
        conferir(false, `${nome}: ${String(e).slice(0, 500)}`);
        if (pasta) for (const [i, p] of nav.contexts().flatMap((x) => x.pages()).entries()) if (p.url().includes(`/${nome}/`)) await p.screenshot({ path: join(pasta, `falha-${nome}-${i}.png`) }).catch(() => undefined);
      }),
    ),
  );
} finally {
  await nav.close();
  await Promise.all(sites.map((x) => x.close()));
  await s.desligar();
  rmSync(dados, { recursive: true, force: true });
}
for (const e of new Set(erros)) console.log(`  erro: ${e}`);
console.log(ok && erros.length === 0 ? 'Os três apps funcionam no Servidor Ekfrase.' : 'FALHOU.');
process.exit(ok && erros.length === 0 ? 0 : 1);
