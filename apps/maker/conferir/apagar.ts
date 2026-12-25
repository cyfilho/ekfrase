// SPDX-License-Identifier: MPL-2.0
/**
 * APAGAR E RESTAURAR UM MUNDO (AP-6), com dois aparelhos da dona e outra conta: a dona apaga o mundo, que sai da tela dos
 * outros; quem já escreveu nele guarda uma cópia; o outro aparelho da dona o restaura da lixeira, e ele volta. Tira os prints.
 *
 *   node scripts/abrir.ts maker --sem-abrir        (em outra janela: o banco, a ponte e o Maker)
 *   node apps/maker/conferir/apagar.ts <pasta-dos-prints> [--conta=coordenacao@exemplo.local] [--outra=perfil@exemplo.local]
 *
 * A dona não é a do `dois-aparelhos.ts`: os dois podem rodar ao mesmo tempo. Sai com 0 se tudo isso aconteceu; 1 senão.
 */
import { join } from 'node:path';
import type { Page } from 'playwright';
import { aparelho, conferir, contas, convidar, esperarNome, fecharJanela, mundoNovo, nomeDe, renomear, saida, telas, terminar } from './apoio.ts';

const { conta, outra } = contas('coordenacao@exemplo.local', 'perfil@exemplo.local');
const chegou = (p: Promise<unknown>) => p.then(() => true, () => false);
const linha = (p: Page, nome: string) => p.locator('#janelas .mundos li', { hasText: nome });
const saiuDaTela = (p: Page, nome: string) =>
  chegou(p.waitForFunction((n) => (document.getElementById('doc-name') as HTMLInputElement | null)?.value !== n, nome, { timeout: 90_000, polling: 500 }));

const a = await aparelho('A', conta);
const nomeA = `Mundo ${Date.now() % 100000}`;
await mundoNovo(a, nomeA);
const link = await convidar(a, 'editor');
await fecharJanela(a);
const c = await aparelho('C', outra);
await c.goto(link, { waitUntil: 'load', timeout: 120_000 });
conferir(await esperarNome(c, nomeA), 'a outra conta entrou no mundo como editora');
const nomeD = `${nomeA}, mudado pela outra conta`;
await renomear(c, nomeD);
conferir(await esperarNome(a, nomeD), 'e escreveu nele');
const b = await aparelho('B', conta);
if ((await nomeDe(b)) !== nomeD) {
  await b.click('#doc-open');
  await linha(b, nomeA).getByRole('button').first().click();
}
conferir(await esperarNome(b, nomeD), 'o outro aparelho da dona está no mesmo mundo');

await a.click('#doc-open');
await linha(a, nomeA).getByRole('button', { name: /^(Apagar|Delete)$/ }).click();
await a.waitForSelector('[data-ekf-secao="apagar-espaco"] .ekf-aviso', { timeout: 60_000 }).catch(() => undefined);
const pergunta = (await a.textContent('[data-ekf-secao="apagar-espaco"]')) ?? '';
conferir(/1 (pessoa trabalhou|person worked)/.test(pergunta), `a pergunta diz que outra pessoa trabalhou no mundo ("${pergunta.slice(0, 200)}")`);
await telas(a, 'ap6-apagar');
await a.locator('[data-ekf-secao="apagar-espaco"] .ekf-botao.principal').click();
conferir(await saiuDaTela(a, nomeD), 'o mundo apagado saiu da tela de quem apagou');
await a.waitForSelector('#janelas [data-lixeira]', { timeout: 30_000 });
conferir((await linha(a, nomeA).count()) === 0, 'e da lista');
await fecharJanela(a);
conferir(await saiuDaTela(b, nomeD), 'saiu da tela do outro aparelho da dona');
conferir(/foi apagado ou saiu|was deleted or left/.test((await b.textContent('body')) ?? ''), 'com o aviso');
await b.screenshot({ path: join(saida, 'ap6-b-outro-aberto.png') });
conferir(await saiuDaTela(c, nomeD), 'e da tela da outra conta');

// a outra conta escreveu nele quando era editora: a faixa pergunta, e ela guarda uma cópia
conferir(await chegou(c.waitForSelector('#faixa-ciclo .ekf-faixa-ciclo', { timeout: 90_000 })), 'quem já escreveu no mundo vê a faixa');
await telas(c, 'ap6-faixa');
await c.locator('#faixa-ciclo .ekf-faixa-ciclo button').click();
await c.waitForSelector('[data-ekf-secao="conflitos"] li, [data-ekf-secao="conflitos"] .ekf-botao', { timeout: 20_000 });
await telas(c, 'ap6-conflito');
await c.getByRole('button', { name: /^(Guardar uma cópia|Keep a copy)$/ }).click();
await c.waitForFunction(() => !document.querySelector('#faixa-ciclo .ekf-faixa-ciclo'), undefined, { timeout: 60_000 }).catch(() => undefined);
await c.locator('#faixa-ciclo .ekf-fechar').click({ timeout: 500 }).catch(() => undefined);
await c.click('#doc-open');
conferir(await chegou(linha(c, nomeA).first().waitFor({ timeout: 30_000 })), 'a cópia está em "Meus mundos" da outra conta');
await c.screenshot({ path: join(saida, 'ap6-c-copia-na-lista.png') });
await linha(c, nomeA).first().getByRole('button').first().click();
conferir(await esperarNome(c, nomeD, 30_000), 'e abre com o que o mundo tinha');
conferir(await c.isEnabled('#doc-name'), 'a cópia é dela, e ela escreve');

// a lixeira, no outro aparelho da dona: restaurar
await b.setViewportSize({ width: 1280, height: 860 });
await b.click('#doc-open');
await b.click('#janelas [data-lixeira]');
const item = b.locator('[data-ekf-secao="lixeira"] li', { hasText: nomeA });
conferir(await chegou(item.waitFor({ timeout: 30_000 })), 'o mundo está na lixeira do outro aparelho');
await telas(b, 'ap6-lixeira');
await item.getByRole('button', { name: /^(Restaurar|Restore)$/ }).click();
await item.waitFor({ state: 'detached', timeout: 30_000 }).catch(() => undefined);
await b.locator('#janelas .ekf-janela > .ekf-linha button').last().click();
conferir(await chegou(linha(b, nomeA).waitFor({ timeout: 30_000 })), 'restaurado, voltou à lista');
await linha(b, nomeA).getByRole('button').first().click();
conferir(await esperarNome(b, nomeD, 60_000), 'e abre');
await a.click('#doc-open');
conferir(await chegou(linha(a, nomeA).waitFor({ timeout: 90_000 })), 'e voltou à lista de quem o apagou');
await linha(a, nomeA).getByRole('button').first().click();
const nomeE = `${nomeA}, depois de voltar`;
conferir(await esperarNome(a, nomeD, 60_000), 'que o abre');
await renomear(a, nomeE);
conferir(await esperarNome(b, nomeE), 'e o que se escreve depois de voltar chega ao outro aparelho');

await terminar('O mundo foi apagado, copiado e restaurado.');
