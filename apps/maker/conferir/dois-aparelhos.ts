// SPDX-License-Identifier: MPL-2.0
/**
 * DOIS APARELHOS NO MESMO MUNDO (X6): dois navegadores separados (cada um é um aparelho, com as chaves dele) entram na
 * mesma conta de exemplo, e o nome do mundo mudado em um aparece no outro, pela ponte local. Tira os prints.
 * DUAS CONTAS NO MESMO MUNDO (X6b): a segunda conta (`--outra=`) entra pelo link do convite como editor (escreve, e a
 * primeira vê), é tirada, entra de novo como leitora (vê e não escreve), e o cursor de uma aparece na outra.
 * Apagar e restaurar (AP-6) é o `apagar.ts`, com outras contas: os dois podem rodar ao mesmo tempo.
 *
 *   node scripts/abrir.ts maker --sem-abrir        (em outra janela: o banco, a ponte e o Maker)
 *   node apps/maker/conferir/dois-aparelhos.ts <pasta-dos-prints> [--conta=perfil@exemplo.local] [--outra=outra@exemplo.local]
 *
 * Cada rodada põe um aparelho novo em cada conta (um navegador novo); a ponte aceita até 30 por conta
 * (`APARELHOS_MAXIMO`). Cheia, o núcleo não liga (`#doc-nucleo` não aparece): use outras contas de exemplo.
 *
 * Sai com 0 se tudo isso aconteceu; 1 senão.
 */
import { join } from 'node:path';
import { aparelho, conferir, contas, convidar, esperarNome, fecharJanela, mundoNovo, nomeDe, renomear, saida, telas, terminar } from './apoio.ts';

const { conta, outra } = contas('perfil@exemplo.local', 'outra@exemplo.local');

const a = await aparelho('A', conta);
const nomeA = `Mundo de A ${Date.now() % 100000}`;
await mundoNovo(a, nomeA);
await a.waitForTimeout(3000);
await a.screenshot({ path: join(saida, 'a-1-renomeou.png') });

const b = await aparelho('B', conta);
// B abre o mundo que mudou por último (o de A); se não, abre pela lista
if ((await nomeDe(b)) !== nomeA) {
  await b.click('#doc-open');
  await b.locator('.mundos li', { hasText: nomeA }).getByRole('button').first().click();
}
const viu = await esperarNome(b, nomeA, 30_000);
conferir(viu, `B abriu o mundo de A (${await nomeDe(b)})`);
await b.screenshot({ path: join(saida, 'b-1-abriu.png') });

const nomeB = `${nomeA}, mudado em B`;
await renomear(b, nomeB);
const voltou = await esperarNome(a, nomeB);
conferir(voltou, `A viu a mudança de B (${await nomeDe(a)})`);
await a.screenshot({ path: join(saida, 'a-2-viu.png') });

// a "Rede e aparelhos" no Maker
await a.click('#doc-rede');
await a.waitForSelector('[data-ekf-secao="rede"] [data-caminho]', { timeout: 20_000 });
await a.screenshot({ path: join(saida, 'a-3-rede.png') });
const ponte = await a.getAttribute('[data-caminho="ponte"]', 'data-ligado');
conferir(ponte === 'sim', `a ponte ligada na "Rede e aparelhos" (${ponte})`);

await a.keyboard.press('Escape');
await fecharJanela(a);
// "Meus mundos" (a lista do índice) e as telas no celular e no escuro
await b.click('#doc-open');
await b.waitForSelector('.mundos li', { timeout: 20_000 });
await b.screenshot({ path: join(saida, 'b-2-meus-mundos.png') });
await b.keyboard.press('Escape');
await telas(b, 'b', true);

// ---------- X6b: duas contas no mesmo mundo ----------

const linkEditor = await convidar(a, 'editor');
await a.screenshot({ path: join(saida, 'a-4-compartilhar.png') });
await fecharJanela(a);
const c = await aparelho('C', outra);
await c.goto(linkEditor, { waitUntil: 'load', timeout: 120_000 });
const entrou = await esperarNome(c, nomeB, 60_000);
conferir(entrou, `a outra conta entrou pelo link como editora (${await nomeDe(c)})`);
await c.waitForSelector('#doc-papel:not([hidden])', { timeout: 20_000 }).catch(() => undefined);
await c.screenshot({ path: join(saida, 'c-1-editora.png') });
const nomeC = `${nomeA}, mudado pela outra conta`;
await renomear(c, nomeC);
const viuC = await esperarNome(a, nomeC);
conferir(viuC, `a dona viu a mudança da editora (${await nomeDe(a)})`);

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
conferir(cursor, `o cursor da dona aparece na outra conta`);
// o nome do cursor (a nota do RA-4/B1; Alcy, 13/12): na nuvem com conta, o da dona na lista assinada
const nomeDoCursor = (await c.getAttribute('#map', 'data-cursores-nomes')) ?? '';
// a linha "Mundo de <dona> · você é …" do painel também sai da lista
const linhaDoPapel = (await c.textContent('#doc-papel')) ?? '';
const nomeCerto = nomeDoCursor !== '' && !nomeDoCursor.includes('|') && linhaDoPapel.includes(nomeDoCursor);
conferir(nomeCerto, `o cursor diz o nome da dona pela lista ("${nomeDoCursor}"; "${linhaDoPapel}")`);
await c.screenshot({ path: join(saida, 'c-2-cursor.png') });

// tirar a editora; convidar de novo como leitora
await a.click('#doc-share');
await a.waitForSelector('.compartilhar', { timeout: 20_000 });
a.once('dialog', (d) => void d.accept());
await a.locator('.compartilhar .mundos li', { hasText: /Passar a leitor|Make reader/ }).getByRole('button', { name: /^(Tirar|Remove)$/ }).click();
await a.waitForFunction(() => document.querySelectorAll('.compartilhar .mundos li').length >= 1 && !/Passar a leitor|Make reader/.test(document.querySelector('.compartilhar')?.textContent ?? ''), undefined, { timeout: 30_000 });
await a.screenshot({ path: join(saida, 'a-5-tirou.png') });
await fecharJanela(a);
const linkLeitor = await convidar(a, 'leitor');
await fecharJanela(a);
await c.goto(linkLeitor, { waitUntil: 'load', timeout: 120_000 });
await esperarNome(c, nomeC, 60_000);
let leitora = false;
try {
  await c.waitForSelector('.app.so-leitura', { timeout: 30_000 });
  leitora = (await c.isDisabled('#doc-name')) && !(await c.isVisible('#ferramentas'));
} catch {
  leitora = false;
}
conferir(leitora, `como leitora, a outra conta vê o mundo e não tem as ferramentas`);
const nomeD = `${nomeA}, depois da leitora entrar`;
await renomear(a, nomeD);
const leu = await esperarNome(c, nomeD);
conferir(leu, `a leitora vê a mudança da dona (${await nomeDe(c)})`);
await c.screenshot({ path: join(saida, 'c-3-leitora.png') });

// os prints da janela "Compartilhar" no celular e no PC, claro e escuro
await a.click('#doc-share');
await a.waitForSelector('.compartilhar', { timeout: 20_000 });
await telas(a, 'a-compartilhar', true);
await telas(c, 'c-leitora', true);

await terminar('Os dois aparelhos e as duas contas se viram.');
