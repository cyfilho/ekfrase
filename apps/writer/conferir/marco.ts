// SPDX-License-Identifier: MPL-2.0
/**
 * ROTEIRO DO MARCO DA SAÍDA (X13-6), com navegadores de verdade contra a ponte local: a Lia (a dona) e dois coautores, a Bia e o Caio. As
 * contas (`x136-*@exemplo.local`) são só deste roteiro.
 * 1. A Bia escreve no primeiro capítulo com a internet cortada; a Lia fecha o capítulo. Quando a internet volta, a Bia acha na estante o
 *    aviso e a história nova com a cena do jeito que ela a via, e a Lia não recebe o texto. "Entendi" tira o aviso e deixa a história.
 * 2. O Caio escreve sem internet; a Lia o tira. Quando a internet volta, ele fica com a cópia só para ler, com o texto dele, e a Lia não
 *    recebe nada.
 *
 *   node scripts/abrir.ts writer --sem-abrir
 *   node apps/writer/conferir/marco.ts <pasta-dos-prints>
 */
import type { Page } from 'playwright';
import { abrirCena, BASE, cenasNaTela, comecar, contem, convidar, EDITOR, historiaNova, T, texto, vira, voltarAHistoria } from './apoio.ts';

const { conferir, entrar, prints, rodar } = await comecar('x136', { lia: 'Lia Autora', bia: 'Bia Coautora', caio: 'Caio Coautor' }, process.argv[2] ?? 'prints-x136');

/** Escreve no fim da folha aberta com a internet deste navegador cortada. */
async function escreverSemInternet(p: Page, frase: string): Promise<void> {
  await p.context().setOffline(true);
  await p.click(EDITOR);
  await p.keyboard.press('Control+End');
  await p.keyboard.type(frase);
  await p.waitForTimeout(1500);
}

await rodar(async () => {
  const [lia, bia, caio] = await Promise.all([entrar('lia', 'Lia'), entrar('bia', 'Bia'), entrar('caio', 'Caio')]);
  const urlDaLia = await historiaNova(lia, 2, ['O farol apagou.']);
  await convidar(lia, bia);
  const urlDoCaio = await convidar(lia, caio);
  conferir((await vira(bia, cenasNaTela(1))) && (await vira(caio, cenasNaTela(1))), 'a Bia e o Caio entram como coautores e veem a cena');

  // ---------- 1. o capítulo que se fecha enquanto a Bia escreve sem internet ----------
  await abrirCena(bia, 0);
  await vira(bia, contem(EDITOR, 'O farol apagou.'));
  await escreverSemInternet(bia, ' A Bia escreveu no trem.');
  await lia.click(T('abrir-compartilhar'));
  await lia.locator(`${T('compartilhar-capitulos')} li`).first().locator(T('capitulo-fechar')).click();
  await lia.click(T('fechar-gravar'));
  conferir(await vira(lia, contem(`${T('compartilhar-capitulos')} li`, 'Abrir')), 'a Lia fecha o primeiro capítulo');
  await lia.waitForTimeout(3000);
  await lia.click(`${T('compartilhar')} ${T('fechar')}`);
  await bia.context().setOffline(false);
  await bia.goto(`${BASE}app`, { waitUntil: 'load' });
  conferir(await vira(bia, `document.querySelector(${JSON.stringify(T('aviso-copias-de-capitulo'))}) !== null`, 90_000), 'com a internet de volta, a Bia acha o aviso na estante');
  console.log(`  ("${await texto(bia, T('aviso-copias-de-capitulo'))}")`);
  await prints(bia, 'aviso-do-capitulo');
  conferir((await bia.$$(T('livro'))).length === 2, 'a estante dela tem a história da Lia e a nova');
  await bia.click(`${T('aviso-copias-de-capitulo')} a`);
  await bia.waitForSelector(T('tela-historia'), { timeout: 30_000 });
  conferir(await vira(bia, cenasNaTela(1)), 'a história nova tem só a cena em que ela escreveu');
  await abrirCena(bia, 0);
  conferir(await vira(bia, contem(EDITOR, 'O farol apagou. A Bia escreveu no trem.')), `com o texto do jeito que ela via ("${await texto(bia, EDITOR)}")`);
  await bia.goto(`${BASE}app`, { waitUntil: 'load' });
  await bia.waitForSelector(T('copias-de-capitulo-entendi'), { timeout: 60_000 });
  await bia.focus(T('copias-de-capitulo-entendi'));
  await bia.keyboard.press('Enter');
  conferir(await vira(bia, `document.querySelector(${JSON.stringify(T('aviso-copias-de-capitulo'))}) === null && document.activeElement?.getAttribute('data-teste') === 'nova-historia'`, 15_000), '"Entendi" tira o aviso, e o foco vai para "Nova história"');
  await bia.reload({ waitUntil: 'load' });
  await bia.waitForSelector(T('livro'), { timeout: 60_000 });
  await bia.waitForTimeout(3000);
  conferir((await bia.$$(T('livro'))).length === 2 && (await bia.$(T('aviso-copias-de-capitulo'))) === null, 'depois de recarregar, o aviso não volta e a história nova continua');
  await abrirCena(lia, 0);
  await lia.waitForTimeout(3000);
  conferir((await texto(lia, EDITOR)).includes('O farol apagou.') && !(await texto(lia, EDITOR)).includes('trem'), 'a Lia não recebe o que a Bia escreveu');
  await voltarAHistoria(lia, urlDaLia);

  // ---------- 2. o Caio, tirado enquanto escrevia sem internet ----------
  await lia.click(T('abrir-compartilhar'));
  await lia.locator(`${T('compartilhar-capitulos')} li`).first().locator(T('capitulo-fechar')).click();
  await lia.waitForTimeout(3000);
  await lia.click(`${T('compartilhar')} ${T('fechar')}`);
  await voltarAHistoria(caio, urlDoCaio);
  conferir(await vira(caio, cenasNaTela(1), 90_000), 'a Lia abre o capítulo de novo, e a cena volta para o Caio');
  await abrirCena(caio, 0);
  conferir(await vira(caio, contem(EDITOR, 'O farol apagou.')), 'com o texto');
  const urlDaFolha = caio.url();
  await escreverSemInternet(caio, ' O Caio escreveu no avião.');
  await lia.click(T('abrir-compartilhar'));
  await lia.locator('[data-membro]', { hasText: 'Caio' }).locator(T('membro-tirar')).click();
  await lia.locator('.ekf-janela, dialog, [role="alertdialog"], [role="dialog"]').last().getByRole('button').filter({ hasText: /Tirar|Remover/ }).last().click();
  conferir(await vira(lia, `![...document.querySelectorAll('[data-membro]')].some((x) => x.textContent.includes('Caio'))`, 30_000), 'a Lia tira o Caio');
  await lia.waitForTimeout(3000);
  await lia.click(`${T('compartilhar')} ${T('fechar')}`);
  await caio.context().setOffline(false);
  await caio.goto(`${BASE}app`, { waitUntil: 'load' });
  conferir(await vira(caio, contem(T('livro-selo'), 'Acesso encerrado'), 90_000), 'o Caio vê na estante que o acesso acabou');
  await caio.goto(urlDaFolha, { waitUntil: 'load' });
  await caio.waitForSelector(EDITOR, { timeout: 60_000 });
  conferir(await vira(caio, contem(EDITOR, 'O farol apagou. O Caio escreveu no avião.')), 'o que ele escreveu continua na cópia dele');
  await prints(caio, 'tirado');
  await abrirCena(lia, 0);
  await lia.waitForTimeout(4000);
  conferir((await texto(lia, EDITOR)).includes('O farol apagou.') && !(await texto(lia, EDITOR)).includes('avião'), 'e a Lia não o recebe');
});
