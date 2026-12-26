// SPDX-License-Identifier: MPL-2.0
/**
 * O ATRASO ENTRE DOIS APARELHOS (X13-5): o Writer em dois navegadores da mesma conta, na mesma cena, contra um Servidor Ekfrase. Um
 * digita uma palavra e o relógio para quando ela aparece na folha do outro. Mede duas vezes: sem o fio (o site não repassa o
 * WebSocket, e o app segue por consultas curtas, como era antes) e com ele.
 *
 *   node packages/interface/conferir/atraso-ao-vivo.ts [quantas palavras]
 *
 * Não precisa da ponte nem do banco. Leva cerca de um minuto com 12 palavras. Sai com 0 se, ao vivo, a pior ficou abaixo de 1 s.
 */
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium, type Page } from 'playwright';
import { createServer } from 'vite';
import { criarServidor } from '../../../sistema/servidor/src/index.ts';

const QUANTAS = Number(process.argv[2] ?? 12);
const SENHA = 'a senha da medida';
const raiz = join(import.meta.dirname, '../../../apps/writer');
const dados = mkdtempSync(join(tmpdir(), 'ekfrase-atraso-'));
const s = criarServidor({ arquivo: join(dados, 'ekfrase.db'), nome: 'Servidor da medida', aoErrar: (e) => console.log('erro no servidor:', e) });
const onde = await s.ligar(0);
const nav = await chromium.launch();

async function site(porta: number, ws: boolean) {
  const x = await createServer({
    root: raiz,
    configFile: join(raiz, 'vite.config.ts'),
    logLevel: 'silent',
    cacheDir: join(dados, `vite-${porta}`),
    server: { port: porta, strictPort: true, proxy: { '/api': { target: `http://127.0.0.1:${onde.porta}`, ws } } },
  });
  await x.listen();
  return x;
}

async function abrir(base: string, email: string, criar: boolean): Promise<Page> {
  const p = await (await nav.newContext({ viewport: { width: 1280, height: 860 }, locale: 'pt-BR' })).newPage();
  p.setDefaultTimeout(45_000);
  if (process.env['ESPIAR']) {
    const t0 = performance.now();
    p.on('response', async (r) => {
      if (!r.url().includes('/api/v1/docs/')) return;
      const corpo = await r.text().catch(() => '');
      console.log(`${((performance.now() - t0) / 1000).toFixed(1)}s ${email}${criar ? ' A' : ' B'} ${r.request().method()} ${r.url().split('/docs/')[1]!.slice(0, 90)} -> ${r.status()} ${corpo.slice(0, 160)}`);
    });
  }
  await p.goto(base, { waitUntil: 'load' });
  const campo = p.locator('form input[name=email]').first();
  const botao = p.getByRole('button', { name: /^Entrar( na conta Ekfrase)?$/ }).first();
  await campo.or(botao).first().waitFor();
  if (!(await campo.isVisible())) await botao.click();
  const f = p.locator('form.ekf-form').filter({ has: p.locator('input[name=email]') }).first();
  if (criar) {
    await f.getByRole('button', { name: /criar/i }).last().click();
    await f.locator('input[name=nome]').fill('Ana');
    await f.locator('input[name=codigo]').fill(s.codigo());
  }
  await f.locator('input[name=email]').fill(email);
  await f.locator('input[type=password]').fill(SENHA);
  await f.locator('button[type=submit]').click();
  await p.waitForFunction(() => Object.keys(localStorage).some((k) => /^ekfrase\.aparelho\.[0-9a-f]{32}$/.test(k)), undefined, { timeout: 60_000 });
  return p;
}

/** Cada palavra: ms entre a última tecla num navegador e a palavra na folha do outro. */
async function medir(nome: string, porta: number, ws: boolean): Promise<number[]> {
  const x = await site(porta, ws);
  const base = `http://127.0.0.1:${porta}/writer/`;
  try {
    const a = await abrir(base, `${nome}@exemplo.local`, true);
    await a.goto(`${base}app`, { waitUntil: 'load' });
    await a.locator('[data-teste=nova-historia]').click();
    await a.locator('[data-teste=novo-capitulo]').click();
    await a.locator('[data-teste=linha-capitulo] [data-teste=acoes-capitulo]').click();
    await a.getByRole('menuitem', { name: 'Nova cena neste capítulo' }).click();
    const cena = `${base}app/escrever/${await a.locator('[data-teste=linha-cena]').getAttribute('data-item')}`;
    await a.waitForTimeout(600);
    await a.goto(cena, { waitUntil: 'load' });
    await a.locator('[data-teste=editor]').click();
    await a.keyboard.type('Começo.');
    const b = await abrir(base, `${nome}@exemplo.local`, false);
    await b.goto(cena, { waitUntil: 'load' });
    await b.locator('[data-teste=editor]').getByText('Começo.').waitFor();
    // os dois já se viram: a consulta curta passa a ser a de quem está acompanhado
    await b.waitForTimeout(5000);
    const tempos: number[] = [];
    for (let i = 0; i < QUANTAS; i++) {
      const [de, para] = i % 2 ? [b, a] : [a, b];
      const palavra = ` palavra${i}x`;
      await de.locator('[data-teste=editor]').click();
      await de.keyboard.press('Control+End');
      const visto = para.waitForFunction((t) => document.querySelector('[data-teste=editor]')?.textContent?.includes(t), palavra.trim(), { polling: 5, timeout: 30_000 });
      await de.keyboard.type(palavra);
      const inicio = performance.now();
      await visto.catch(async (e: unknown) => {
        const folha = (p: Page) => p.locator('[data-teste=editor]').innerText().catch(() => '(sem folha)');
        throw new Error(`${nome}, palavra ${i}: não chegou. De: "${await folha(de)}" Para: "${await folha(para)}"`, { cause: e });
      });
      tempos.push(performance.now() - inicio);
      // sorteado: a consulta curta tem um ritmo fixo, e medir sempre no mesmo ponto dele daria um número falso
      await de.waitForTimeout(300 + Math.random() * 1500);
    }
    return tempos;
  } finally {
    await x.close();
  }
}

const resumo = (t: number[]) => {
  const o = [...t].sort((x, y) => x - y);
  return `mediana ${Math.round(o[Math.floor(o.length / 2)]!)} ms; melhor ${Math.round(o[0]!)} ms; pior ${Math.round(o.at(-1)!)} ms (${o.length} palavras)`;
};
let certo = false;
try {
  const [antes, depois] = await Promise.all([medir('antes', 5391, false), medir('depois', 5392, true)]);
  console.log(`consultas curtas: ${resumo(antes)}`);
  console.log(`ao vivo:          ${resumo(depois)}`);
  certo = Math.max(...depois) < 1000;
} finally {
  await nav.close();
  await s.desligar();
  rmSync(dados, { recursive: true, force: true });
}
process.exit(certo ? 0 : 1);
