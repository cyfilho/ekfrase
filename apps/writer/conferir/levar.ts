// SPDX-License-Identifier: MPL-2.0
/**
 * ROTEIRO DO "LEVAR PARA A CONTA" (W-LEVAR), com um navegador de verdade contra a ponte local. A conta (`levar-ana@exemplo.local`) é só deste
 * roteiro. O caso da história apagada na conta (com o espelho `.md`) está no `passagem-casca.ts --conta-ja-passou`.
 * 1. A Ana escreve uma história sem conta, cria outra vazia e entra: a janela diz o nome da escrita, e não fala da vazia.
 * 2. "Não perguntar de novo": depois de recarregar, a janela não se abre; os Ajustes continuam oferecendo.
 * 3. Sem internet, o erro aparece dentro da janela, com o foco nele, e nada sai daqui.
 * 4. Com internet, pelo teclado, a história chega à conta com o texto, e a janela não volta.
 *
 *   node scripts/abrir.ts writer --sem-abrir
 *   node apps/writer/conferir/levar.ts <pasta-dos-prints>
 */
import { abrirCena, BASE, comecar, contem, EDITOR, historiaNova, T, texto, vira } from './apoio.ts';

const { abrir, conferir, entrar, prints, rodar } = await comecar('levar', { ana: 'Ana Autora' }, process.argv[2] ?? 'prints-levar');
const FRASE = 'O barco saiu antes do sol.';

await rodar(async () => {
  // ---------- 1. escrever sem conta e entrar ----------
  const p = await abrir('Ana');
  await p.click(T('entrada-outra-forma'));
  await p.waitForSelector(T('nova-historia'), { timeout: 60_000 });
  await historiaNova(p, 1, [FRASE]);
  await p.goto(`${BASE}app`, { waitUntil: 'load' });
  await p.waitForSelector(T('livro'), { timeout: 30_000 });
  const nome = await texto(p, `${T('livro')} strong, ${T('livro')} h2, ${T('livro')} h3`).catch(() => '');
  await p.click(T('nova-historia'));
  await p.waitForSelector(T('tela-historia'), { timeout: 30_000 });
  await p.goto(`${BASE}app`, { waitUntil: 'load' });
  await p.waitForSelector(T('nova-historia'), { timeout: 30_000 });
  await entrar('ana', 'Ana', p);
  conferir(await vira(p, `document.querySelector(${JSON.stringify(T('levar-sem-conta'))}) !== null`), 'ao entrar, a janela se abre com a lista do que foi escrito sem conta');
  conferir((await p.$$(`${T('levar-sem-conta')} li`)).length === 1, `só a escrita aparece, com o nome ("${await texto(p, T('levar-sem-conta'))}"; na estante: "${nome}")`);
  conferir((await p.$(T('levar-copias'))) === null, 'e nada é chamado de cópia');
  conferir(await vira(p, `document.activeElement?.getAttribute('data-teste') === 'levar-sim'`, 5000), 'com o foco em "Levar para a conta"');
  await prints(p, 'levar');

  // ---------- 2. não perguntar de novo ----------
  await p.click(T('levar-nunca'));
  conferir(await vira(p, `document.querySelector(${JSON.stringify(T('levar'))}) === null`, 10_000), '"Não perguntar de novo" fecha a janela');
  await p.evaluate(() => sessionStorage.clear());
  await p.reload({ waitUntil: 'load' });
  await p.waitForSelector(T('nova-historia'), { timeout: 60_000 });
  await p.waitForTimeout(5000);
  conferir((await p.$(T('levar'))) === null, 'numa visita nova, ela não se abre sozinha');
  await p.keyboard.press('Control+,');
  await p.waitForSelector(T('ajuste-levar'), { timeout: 15_000 });
  await p.click(T('ajuste-levar'));
  conferir(await vira(p, `document.querySelector(${JSON.stringify(T('levar-sem-conta'))}) !== null`, 15_000), 'os Ajustes continuam oferecendo');

  // ---------- 3. sem internet ----------
  await p.context().setOffline(true);
  await p.click(T('levar-sim'));
  conferir(await vira(p, `(document.querySelector(${JSON.stringify(T('levar-erro'))})?.textContent ?? '') !== ''`, 60_000), `sem internet, o erro fica na janela ("${await texto(p, T('levar-erro'))}")`);
  conferir(await vira(p, `document.activeElement?.getAttribute('data-teste') === 'levar-erro'`, 5000), 'com o foco nele');
  conferir((await p.$$(`${T('levar')} .levar-lista li`)).length === 1, 'e a história continua aqui');
  await prints(p, 'sem-internet');
  await p.context().setOffline(false);
  await p.waitForTimeout(1500);

  // ---------- 4. levar, pelo teclado ----------
  await p.click(`${T('levar')} ${T('levar-nao')}`);
  await p.keyboard.press('Control+,');
  await p.waitForSelector(T('ajuste-levar'), { timeout: 15_000 });
  await p.click(T('ajuste-levar'));
  await p.waitForSelector(T('levar-sim'), { timeout: 15_000 });
  await p.focus(T('levar-sim'));
  await p.keyboard.press('Enter');
  conferir(await vira(p, `document.querySelector(${JSON.stringify(T('levar'))}) === null`, 60_000), 'com internet, a história vai e a janela fecha');
  await p.goto(`${BASE}app`, { waitUntil: 'load' });
  await p.waitForSelector(T('livro'), { timeout: 60_000 });
  conferir((await p.$$(T('livro'))).length === 1, 'a estante da conta tem só a história escrita');
  await p.click(T('livro'));
  await p.waitForSelector(T('linha-cena'), { timeout: 30_000 });
  await abrirCena(p, 0);
  conferir(await vira(p, contem(EDITOR, FRASE), 30_000), 'com o texto');
  await p.evaluate(() => sessionStorage.clear());
  await p.goto(`${BASE}app`, { waitUntil: 'load' });
  await p.waitForTimeout(5000);
  conferir((await p.$(T('levar'))) === null, 'e a janela não volta');
});
