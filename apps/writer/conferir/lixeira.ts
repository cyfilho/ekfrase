// SPDX-License-Identifier: MPL-2.0
/**
 * ROTEIRO DA LIXEIRA (AP-5), com três navegadores de verdade contra a ponte local: a Lia em dois aparelhos e o Rui, coautor.
 * As contas (`ap5-*@exemplo.local`) são só deste roteiro: ele as cria e as zera, e por isso roda ao mesmo tempo que os outros.
 * 1. A Lia apaga uma cena: ela aparece na lixeira da história e na da estante, e some para o Rui; o Rui vê nas Alterações.
 * 2. A Lia restaura pela lixeira da história, só pelo teclado, e a cena volta para o Rui com o texto.
 * 3. O Rui está com a folha aberta quando a Lia leva a cena para outro capítulo: a folha dele segue, e o que ele escreve chega à Lia.
 * 4. A Lia apaga a história: a pergunta diz que uma pessoa escreveu; no outro aparelho dela a história some e vai para a lixeira.
 * 5. O Rui é perguntado, guarda a cópia, e a cópia tem os capítulos, as cenas e o texto.
 * 6. A Lia restaura a história pela lixeira da estante, no outro aparelho.
 *
 *   node scripts/abrir.ts writer --sem-abrir
 *   node apps/writer/conferir/lixeira.ts <pasta-dos-prints>
 */
import type { Page } from 'playwright';
import { abrirCena, BASE, cenasNaTela, comecar, contem, convidar, EDITOR, historiaNova, T, texto, vira, voltarAHistoria } from './apoio.ts';

const { conferir, entrar, prints, rodar } = await comecar('ap5', { lia: 'Lia Autora', rui: 'Rui Coautor' }, process.argv[2] ?? 'prints-ap5');

/** Uma opção do menu "Mais ações" da história. */
const menuDaHistoria = async (p: Page, nome: string) => {
  await p.click(T('acoes-historia'));
  await p.getByRole('menuitem', { name: nome }).click();
};

await rodar(async () => {
  // o segundo aparelho da Lia entra depois do primeiro (os dois criariam a conta com chaves ao mesmo tempo)
  const [lia, rui] = await Promise.all([entrar('lia', 'Lia'), entrar('rui', 'Rui')]);

  // ---------- a história: dois capítulos, três cenas ----------
  const urlDaLia = await historiaNova(lia, 2, ['Primeira cena da Lia.', 'Segunda cena da Lia.']);
  const urlDoRui = await convidar(lia, rui);
  conferir(await vira(rui, cenasNaTela(2)), 'o Rui entra como coautor e vê as duas cenas');

  // ---------- 1. apagar uma cena ----------
  await lia.locator(T('linha-cena')).nth(1).focus();
  await lia.keyboard.press('Delete');
  await lia.getByRole('button', { name: 'Apagar', exact: true }).last().click();
  conferir(await vira(lia, cenasNaTela(1)), 'a Lia apaga a segunda cena');
  conferir(await vira(rui, cenasNaTela(1)), 'a cena some para o Rui, sem pergunta nenhuma');
  conferir((await rui.$('.ekf-faixa-ciclo')) === null, 'o Rui não tem conflito para responder');
  await rui.click(T('abrir-alteracoes'));
  conferir(await vira(rui, contem(T('alteracoes-lista'), 'Apagou a cena'), 20_000), 'o Rui vê nas Alterações que a cena foi apagada');
  await prints(rui, 'alteracoes');
  await rui.keyboard.press('Escape');
  await menuDaHistoria(rui, 'Lixeira da história');
  await rui.waitForSelector(T('lixeira-historia'));
  await rui.waitForTimeout(800);
  console.log(`  (a lixeira do Rui: ${await texto(rui, T('lixeira-historia'))})`);
  await rui.keyboard.press('Escape');

  // ---------- 2. restaurar pela lixeira da história, só pelo teclado ----------
  await menuDaHistoria(lia, 'Lixeira da história');
  await lia.waitForSelector(T('lixeira-item'), { timeout: 20_000 });
  const item = await texto(lia, T('lixeira-item'));
  conferir(item.includes('Apagado por você') && /sai de vez em \d+ horas/.test(item), `a lixeira da história diz quem apagou e quanto falta ("${item}")`);
  await prints(lia, 'lixeira-historia');
  await lia.focus(T('lixeira-restaurar'));
  await lia.keyboard.press('Enter');
  conferir(await vira(lia, `document.activeElement?.getAttribute('data-teste') === 'lixeira-recado' && ${contem(T('lixeira-recado'), 'voltou')}`, 15_000), 'depois de restaurar pelo teclado, o foco vai ao recado');
  await lia.keyboard.press('Escape');
  conferir((await vira(lia, cenasNaTela(2))) && (await vira(rui, cenasNaTela(2))), 'a cena volta para os dois');

  // ---------- 3. a folha aberta enquanto a cena muda de capítulo ----------
  await abrirCena(rui, 1);
  await vira(rui, contem(EDITOR, 'Segunda cena da Lia.'));
  await rui.click(EDITOR);
  await rui.keyboard.press('Control+End');
  await rui.keyboard.type(' O Rui escreveu.');
  await lia.locator(T('linha-cena')).nth(1).focus();
  // Alt+seta para baixo na última cena do capítulo leva a cena ao capítulo seguinte
  await lia.waitForTimeout(2500);
  await lia.keyboard.press('Alt+ArrowDown');
  // a mudança baixa o texto antes de levar a cena: com o computador ocupado, passa de 3 s
  const NO_SEGUNDO = `[...document.querySelectorAll('[data-teste="linha-capitulo"], [data-teste="linha-cena"]')].map((e) => e.getAttribute('data-teste')).join(' ').includes('linha-capitulo linha-cena linha-capitulo linha-cena')`;
  await vira(lia, NO_SEGUNDO, 20_000);
  await lia.waitForTimeout(4000);
  conferir(await vira(rui, contem(EDITOR, 'O Rui escreveu.')), 'a folha aberta do Rui segue com o texto depois que a cena mudou de capítulo');
  await rui.click(EDITOR);
  await rui.keyboard.press('Control+End');
  await rui.keyboard.type(' E continuou.');
  await rui.waitForTimeout(1500);
  const arvore = await lia.evaluate(() => [...document.querySelectorAll('[data-teste="linha-capitulo"], [data-teste="linha-cena"]')].map((e) => e.getAttribute('data-teste')).join(' '));
  conferir(/linha-capitulo linha-cena linha-capitulo linha-cena/.test(arvore), `na árvore da Lia, a cena está no segundo capítulo (${arvore})`);
  await abrirCena(lia, 1);
  conferir(await vira(lia, contem(EDITOR, 'Segunda cena da Lia. O Rui escreveu. E continuou.')), `o que o Rui escreveu na folha aberta chega à Lia ("${await texto(lia, EDITOR)}")`);
  await voltarAHistoria(lia, urlDaLia);
  await voltarAHistoria(rui, urlDoRui);
  conferir(await vira(lia, cenasNaTela(2)), 'nenhuma cena repetida');

  // ---------- 4. apagar a história ----------
  const lia2 = await entrar('lia', 'Lia 2');
  conferir(await vira(lia2, `document.querySelectorAll('[data-teste="livro"]').length === 1`, 60_000), 'o segundo aparelho da Lia recebe a história');
  await menuDaHistoria(lia, 'Apagar esta história');
  await lia.waitForSelector('[data-ekf-secao="apagar-espaco"]', { timeout: 15_000 });
  conferir(await vira(lia, contem('[data-ekf-secao="apagar-espaco"]', '1 pessoa escreveu nesta história e poderá guardar uma cópia.'), 15_000), `a pergunta diz quem escreveu ("${await texto(lia, '[data-ekf-secao="apagar-espaco"]')}")`);
  await prints(lia, 'apagar-historia');
  await lia.locator('[data-ekf-secao="apagar-espaco"]').getByRole('button', { name: 'Apagar', exact: true }).click();
  conferir(await vira(lia, `document.querySelector('[data-teste="estante-vazia"]') !== null`, 20_000), 'a história sai da estante da Lia');
  conferir(await vira(lia2, `document.querySelector('[data-teste="estante-vazia"]') !== null`, 60_000), 'e da estante do outro aparelho dela');

  // ---------- 5. a cópia do coautor ----------
  conferir(await vira(rui, `document.querySelector('.ekf-faixa-ciclo') !== null`, 60_000), 'o Rui recebe o aviso');
  await rui.goto(`${BASE}app`, { waitUntil: 'load' });
  await rui.waitForSelector('.ekf-faixa-ciclo', { timeout: 60_000 });
  await prints(rui, 'aviso-do-coautor');
  await rui.locator('.ekf-faixa-ciclo button').click();
  await rui.waitForSelector('[data-ekf-secao="conflitos"]');
  await prints(rui, 'pergunta-do-coautor');
  const pergunta = await texto(rui, '[data-ekf-secao="conflitos"]');
  conferir(pergunta.includes('Lia Autora apagou a história'), `a pergunta diz quem apagou ("${pergunta}")`);
  await rui.getByRole('button', { name: 'Guardar uma cópia' }).click();
  conferir(await vira(rui, contem('[data-ekf-secao="conflitos"]', 'está na sua conta'), 30_000), 'a cópia foi guardada');
  await rui.locator('.ekf-janela .ekf-fechar').click();
  conferir(await vira(rui, `document.querySelectorAll('[data-teste="livro"]').length === 1`, 30_000), 'o Rui tem uma história, a cópia');
  await rui.click(T('livro'));
  conferir((await vira(rui, cenasNaTela(2))) && rui.url() !== urlDoRui && (await rui.$$(T('linha-capitulo'))).length === 2, 'a cópia é outra história, com os dois capítulos e as duas cenas');
  await abrirCena(rui, 1);
  conferir(await vira(rui, contem(EDITOR, 'Segunda cena da Lia. O Rui escreveu. E continuou.')), 'e com o texto');

  // ---------- 6. restaurar a história na estante do outro aparelho ----------
  await lia2.click(T('abrir-lixeira'));
  await lia2.waitForSelector(`${T('lixeira-estante')} [data-lote]`, { timeout: 30_000 });
  await prints(lia2, 'lixeira-estante');
  await lia2.locator(`${T('lixeira-estante')} [data-lote]`).getByRole('button', { name: 'Restaurar' }).click();
  conferir(await vira(lia2, contem(T('lixeira-estante'), 'voltou'), 20_000), 'a Lia restaura a história pela lixeira da estante, no outro aparelho');
  await lia2.keyboard.press('Escape');
  conferir(await vira(lia2, `document.querySelectorAll('[data-teste="livro"]').length === 1`, 30_000), 'ela volta à estante');
  conferir(await vira(lia, `document.querySelectorAll('[data-teste="livro"]').length === 1`, 60_000), 'e à estante do primeiro aparelho');
});
