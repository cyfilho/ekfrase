// SPDX-License-Identifier: MPL-2.0
/**
 * AS TELAS DO CICLO no navegador de verdade (AP-3): liga a página de `main.tsx`, responde às perguntas, mexe na lixeira e
 * confere o que aparece.
 *
 *   node packages/interface/conferir/ciclo/roteiro.ts                 só confere
 *   node packages/interface/conferir/ciclo/roteiro.ts <pasta>         e grava os prints (360 px e PC, claro e escuro)
 */
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { chromium, type Page } from 'playwright';
import { createServer } from 'vite';

const pasta = process.argv[2];
const servidor = await createServer({ configFile: join(import.meta.dirname, 'vite.config.ts'), logLevel: 'error' });
await servidor.listen();
const nav = await chromium.launch();
const BASE = 'http://127.0.0.1:5398/?tela=';
const erros: string[] = [];

async function abrir(tela: string, o: { largura?: number; tema?: 'light' | 'dark' } = {}): Promise<Page> {
  const p = await nav.newPage({ viewport: { width: o.largura ?? 1280, height: 800 }, colorScheme: o.tema ?? 'light', locale: 'pt-BR' });
  p.on('pageerror', (e) => erros.push(`${tela}: ${e.message}`));
  p.on('console', (m) => m.type() === 'error' && erros.push(`${tela}: ${m.text()}`));
  await p.goto(BASE + tela);
  await p.locator('main').waitFor();
  await p.waitForFunction(() => !/Carregando|Conferindo/.test(document.body.innerText));
  return p;
}
const botao = (p: Page, nome: string) => p.getByRole('button', { name: nome, exact: true });

try {
  // as perguntas: as quatro, o foco no recado, e a faixa some quando acaba
  let p = await abrir('faixa');
  await botao(p, 'Resolver conflitos').click();
  const janela = p.getByRole('dialog');
  await janela.getByText('mas voltou a editá-lo').waitFor();
  assert.equal(await janela.locator('.ekf-conflito').count(), 4);
  const texto = await janela.innerText();
  for (const pedaco of ['no aparelho “Chrome no Windows”', 'neste aparelho (“Safari no iPhone”)', 'sem ver o que tinha escrito', 'Bia apagou “O faroleiro”', 'no aparelho “Tablet da sala”, que já saiu da sua conta']) assert.ok(texto.includes(pedaco), pedaco);
  await janela.locator('.ekf-conflito', { hasText: 'O porto de Santa Cruz' }).getByRole('button', { name: 'Manter' }).click();
  await janela.getByText('“O porto de Santa Cruz” foi mantido.').waitFor();
  await p.waitForFunction(() => document.activeElement?.getAttribute('role') === 'status');
  for (let i = 3; i > 0; i--) {
    assert.equal(await janela.locator('.ekf-conflito').count(), i);
    await janela.getByRole('button', { name: 'Apagar definitivamente' }).first().click();
    await p.waitForFunction((n) => document.querySelectorAll('[role=dialog] .ekf-conflito').length === n, i - 1);
  }
  await janela.getByText('Nenhum conflito para resolver.').waitFor();
  await p.keyboard.press('Escape');
  assert.equal(await p.locator('.ekf-faixa-ciclo').count(), 0);
  await p.close();

  // a cópia da coautora
  p = await abrir('copia');
  await p.getByText('Ana apagou a história “A ponte”').waitFor();
  await botao(p, 'Guardar uma cópia').click();
  await p.getByText('A cópia de “A ponte” está na sua conta.').waitFor();
  await p.close();

  // a lixeira: o lote numa linha, restaurar, apagar de vez perguntando antes (o foco vai ao Cancelar) e esvaziar
  p = await abrir('lixeira');
  assert.deepEqual(await p.locator('.ekf-aparelho strong').allInnerTexts(), ['Documento sem nome', 'Capítulo 3: a travessia do rio que não tinha ponte', 'Lista do mercado']);
  await p.getByText('e mais 2 apagados juntos').waitFor();
  await p.getByText('sai de vez em menos de 1 hora').waitFor();
  const linha = (nome: string) => p.locator('.ekf-aparelho', { hasText: nome });
  await linha('Lista do mercado').getByRole('button', { name: 'Apagar de vez' }).click();
  await p.waitForFunction(() => document.activeElement?.textContent === 'Cancelar');
  await p.keyboard.press('Enter');
  assert.equal(await p.locator('.ekf-aparelho').count(), 3);
  await linha('Lista do mercado').getByRole('button', { name: 'Apagar de vez' }).click();
  await botao(p, 'Sim, apagar de vez').click();
  await p.getByText('“Lista do mercado” foi apagado de vez.').waitFor();
  await linha('Capítulo 3').getByRole('button', { name: 'Restaurar' }).click();
  await p.getByText('ponte” voltou.').waitFor();
  assert.equal(await p.locator('.ekf-aparelho').count(), 1);
  await p.close();
  p = await abrir('lixeira');
  await botao(p, 'Esvaziar a lixeira').click();
  await p.getByText('Apagar de vez os 5 itens da lixeira?').waitFor();
  await botao(p, 'Sim, apagar de vez').click();
  await p.getByText('A lixeira está vazia.').waitFor();
  await p.close();

  // apagar a história inteira: com e sem outra pessoa
  p = await abrir('apagar');
  await p.getByText('1 pessoa escreveu nesta história e poderá guardar uma cópia.').waitFor();
  await botao(p, 'Apagar').click();
  await p.locator('body[data-fechou]').waitFor();
  await p.close();
  p = await abrir('apagar-so');
  assert.ok(!(await p.innerText('body')).includes('guardar uma cópia'));
  await p.close();

  // o aparelho que não aparece há mais de um ano
  p = await abrir('aparelhos');
  await p.locator('[data-sumido]').waitFor();
  assert.match(await p.locator('[data-sumido]').innerText(), /O aparelho “Tablet da sala” não aparece desde .+\. Esquecer\?/);
  assert.equal(await p.locator('[data-sumido]').count(), 1);
  await botao(p, 'Esquecer').click();
  await p.getByLabel('Sua senha, para tirar "Tablet da sala"').waitFor();
  await p.close();

  // 360 px sem rolagem lateral, nos dois temas
  if (pasta) mkdirSync(pasta, { recursive: true });
  for (const tela of ['conflitos', 'copia', 'lixeira', 'vazia', 'apagar', 'aparelhos'])
    for (const largura of [360, 1280])
      for (const tema of ['light', 'dark'] as const) {
        p = await abrir(tela, { largura, tema });
        assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth), `${tela} em ${largura} px rola para o lado`);
        if (pasta) await p.screenshot({ path: join(pasta, `${tela}-${largura}-${tema}.png`), fullPage: true });
        await p.close();
      }
  assert.deepEqual(erros, []);
  console.log('As telas do ciclo: tudo certo.');
} finally {
  await nav.close();
  await servidor.close();
}
