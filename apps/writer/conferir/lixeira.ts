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
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync } from 'node:fs';
import { chromium, type Page } from 'playwright';
import { SENHA_DE_EXEMPLO, trocarContasDeExemplo } from '../../../scripts/contas-exemplo.ts';

const BASE = 'http://127.0.0.1:5350/writer/';
const saida = process.argv[2] ?? 'prints-ap5';
mkdirSync(saida, { recursive: true });

// ---------- as contas ----------

const PESSOAS = { lia: 'Lia Autora', rui: 'Rui Coautor' } as const;
type Quem = keyof typeof PESSOAS;
const QUEM = Object.keys(PESSOAS) as Quem[];
const emailDe = (q: Quem) => `ap5-${q}@exemplo.local`;
const MYSQL = existsSync('C:/xampp/mysql/bin/mysql.exe') ? 'C:/xampp/mysql/bin/mysql.exe' : 'mysql';
const PHP = existsSync('C:/xampp/php/php.exe') ? 'C:/xampp/php/php.exe' : 'php';
function rodar(cmd: string, args: string[], input = ''): string {
  const r = spawnSync(cmd, args, { input, encoding: 'utf8' });
  if (r.status !== 0) throw new Error(`${cmd}: ${r.stderr}`);
  return r.stdout.trim();
}
const sql = (comandos: string) =>
  rodar(MYSQL, ['-u' + (process.env['EKFRASE_DB_USUARIO'] ?? 'root'), ...(process.env['EKFRASE_DB_SENHA'] ? ['-p' + process.env['EKFRASE_DB_SENHA']] : []), '--default-character-set=utf8mb4', '-N', '-B', 'ekfrase_dev'], comandos);

const hash = rodar(PHP, ['-r', `echo password_hash('${SENHA_DE_EXEMPLO}', PASSWORD_DEFAULT);`]);
for (const q of QUEM) sql(`INSERT IGNORE INTO contas (nome, email, senha_hash, email_confirmado_em) VALUES ('${PESSOAS[q]}', '${emailDe(q)}', '${hash}', NOW());`);
await trocarContasDeExemplo(8090, QUEM.map(emailDe));
const minhas = `(SELECT id FROM contas WHERE email IN (${QUEM.map((q) => `'${emailDe(q)}'`).join(', ')}))`;
for (const [tabela, coluna] of [['wri_registros', 'conta_id'], ['wri_contas', 'conta_id'], ['wri_migracao', 'conta_id'], ['doc_membros', 'conta_id'], ['doc_espacos', 'dono_conta'], ['doc_uso', 'conta_id'], ['id_aparelhos', 'conta_id']]) {
  sql(`DELETE FROM ${tabela} WHERE ${coluna} IN ${minhas};`);
}

// ---------- os navegadores ----------

const nav = await chromium.launch();
const erros: string[] = [];
let ok = true;
function conferir(certo: boolean, frase: string): void {
  console.log(`${certo ? '✓' : '✗'} ${frase}`);
  ok &&= certo;
}
const T = (nome: string) => `[data-teste="${nome}"]`;
const EDITOR = `${T('tela-escrever')} ${T('editor')}`;
const texto = async (p: Page, sel: string) => ((await p.textContent(sel)) ?? '').replace(/\s+/g, ' ').trim();
const vira = (p: Page, f: string, ms = 45_000) =>
  p.waitForFunction(f, undefined, { timeout: ms, polling: 200 }).then(
    () => true,
    () => false,
  );
const contem = (sel: string, trecho: string) => `(document.querySelector(${JSON.stringify(sel)})?.textContent ?? '').includes(${JSON.stringify(trecho)})`;
const cenasNaTela = (n: number) => `document.querySelectorAll('[data-teste="linha-cena"]').length === ${n}`;

async function entrar(q: Quem, nome: string): Promise<Page> {
  const ctx = await nav.newContext({ viewport: { width: 1280, height: 860 }, locale: 'pt-BR' });
  const p = await ctx.newPage();
  p.on('pageerror', (e) => erros.push(`${nome}: ${e.message}`));
  p.on('console', (m) => m.type() === 'error' && !/favicon|40[1349]|410|Failed to load resource/.test(m.text()) && erros.push(`${nome}: ${m.text()}`));
  await p.goto(BASE, { waitUntil: 'load', timeout: 120_000 });
  await p.getByRole('button', { name: 'Entrar', exact: true }).first().click({ timeout: 60_000 });
  await p.fill('form input[name="email"]', emailDe(q));
  await p.fill('form input[type="password"]', SENHA_DE_EXEMPLO);
  await p.press('form input[type="password"]', 'Enter');
  await p.waitForFunction(() => !document.querySelector('form input[name="email"]'), undefined, { timeout: 60_000 });
  await p.goto(`${BASE}app`, { waitUntil: 'load' });
  await p.waitForSelector(T('nova-historia'), { timeout: 60_000 });
  return p;
}

async function prints(p: Page, nome: string): Promise<void> {
  for (const [rotulo, w, h] of [['celular', 360, 780], ['pc', 1280, 860]] as const) {
    for (const tema of ['light', 'dark'] as const) {
      await p.setViewportSize({ width: w, height: h });
      await p.emulateMedia({ colorScheme: tema });
      await p.waitForTimeout(250);
      const lateral = await p.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      if (lateral > 0) erros.push(`${nome} ${rotulo} ${tema}: rolagem lateral de ${lateral}px`);
      await p.screenshot({ path: `${saida}/${nome}-${rotulo}-${tema === 'light' ? 'claro' : 'escuro'}.png` });
    }
  }
  await p.setViewportSize({ width: 1280, height: 860 });
  await p.emulateMedia({ colorScheme: 'light' });
}

/** As cenas novas têm todas o mesmo título: vai pela posição na árvore. */
const abrirCena = async (p: Page, qual: number) => {
  await p.locator(`${T('linha-cena')} a.linha-titulo`).nth(qual).click();
  await p.waitForSelector(EDITOR, { timeout: 30_000 });
};
const voltarAHistoria = async (p: Page, url: string) => {
  await p.goto(url, { waitUntil: 'load' });
  await p.waitForSelector(T('tela-historia'), { timeout: 45_000 });
};
/** Uma opção do menu "Mais ações" da história. */
const menuDaHistoria = async (p: Page, nome: string) => {
  await p.click(T('acoes-historia'));
  await p.getByRole('menuitem', { name: nome }).click();
};

try {
  // o segundo aparelho da Lia entra depois do primeiro (os dois criariam a conta com chaves ao mesmo tempo)
  const [lia, rui] = await Promise.all([entrar('lia', 'Lia'), entrar('rui', 'Rui')]);

  // ---------- a história: dois capítulos, três cenas ----------
  await lia.click(T('nova-historia'));
  await lia.waitForSelector(T('novo-capitulo'), { timeout: 30_000 });
  const urlDaLia = lia.url();
  for (let i = 1; i <= 2; i++) {
    await lia.click(T('novo-capitulo'));
    await lia.waitForFunction((n) => document.querySelectorAll('[data-teste="linha-capitulo"]').length === n, i);
  }
  // cada cena nasce pelo Ctrl+Enter na linha do primeiro capítulo
  for (let i = 1; i <= 2; i++) {
    await lia.locator(T('linha-capitulo')).first().focus();
    await lia.keyboard.press('Control+Enter');
    await lia.waitForFunction((n) => document.querySelectorAll('[data-teste="linha-cena"]').length === n, i);
  }
  for (const [i, frase] of ['Primeira cena da Lia.', 'Segunda cena da Lia.'].entries()) {
    await abrirCena(lia, i);
    await lia.click(EDITOR);
    await lia.keyboard.type(frase);
    await lia.waitForTimeout(700);
    await voltarAHistoria(lia, urlDaLia);
    await lia.waitForFunction(() => document.querySelectorAll('[data-teste="linha-cena"]').length === 2, undefined, { timeout: 30_000 });
  }
  await lia.click(T('abrir-compartilhar'));
  await lia.waitForSelector(T('convite-papel'), { timeout: 30_000 });
  await lia.selectOption(T('convite-papel'), 'escritor');
  await lia.click(T('convite-criar'));
  await lia.waitForFunction(() => ((document.querySelector('[data-teste="convite-link"]') as HTMLInputElement | null)?.value ?? '') !== '', undefined, { timeout: 60_000 });
  const link = await lia.inputValue(T('convite-link'));
  await lia.click(`${T('compartilhar')} ${T('fechar')}`);
  await rui.goto('about:blank');
  await rui.goto(link, { waitUntil: 'load' });
  await rui.click(T('convite-aceitar'), { timeout: 45_000 });
  await rui.waitForSelector(T('tela-historia'), { timeout: 60_000 });
  const urlDoRui = rui.url();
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
} catch (e) {
  ok = false;
  console.log(`✗ parou: ${(e as Error).message}`);
  for (const [i, c] of nav.contexts().entries()) for (const p of c.pages()) await p.screenshot({ path: `${saida}/parou-${i}.png` }).catch(() => undefined);
}
await nav.close();
if (erros.length) {
  ok = false;
  console.log(`✗ erros no navegador:\n  ${[...new Set(erros)].join('\n  ')}`);
}
console.log(ok ? '✓ tudo certo' : '✗ algo falhou');
process.exit(ok ? 0 : 1);
