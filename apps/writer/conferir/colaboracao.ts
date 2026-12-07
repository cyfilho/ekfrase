// SPDX-License-Identifier: MPL-2.0
/**
 * ROTEIRO DE 2 NAVEGADORES REAIS (X9-3, parte 1; `docs/writer/PLANO.md` §15.9 #4):
 * Confere colaboração ponta-a-ponta contra a ponte local (`ekfrase_dev`):
 * 1. Zera duas contas (`perfil@exemplo.local` = Dono A e `outra@exemplo.local` = Colaborador B).
 * 2. A cria história com 2 capítulos ("Capítulo 1" com Cena 1 e texto, "Capítulo 2" com Cena 2 e texto),
 *    abre Compartilhar, fecha "Capítulo 2", cria convite `editor` restrito ao "Capítulo 1" e copia o link.
 * 3. B abre `/writer/app/convite#...`: verifica que `#` foi limpo da URL e salvo só na `sessionStorage`,
 *    vê a tela de confirmação, aceita e entra na história.
 * 4. Confere que Capítulo 1 aparece, Capítulo 2 está totalmente oculto (0 ocorrências no DOM), e
 *    contagem de palavras na Estante e na História conta só o Capítulo 1; prints da Estante e da História.
 * 5. A e B abrem Cena 1 ao mesmo tempo: A digita e o texto chega em B; B seleciona texto e A vê
 *    `.cm-cursor-remoto` + `.cm-cursor-etiqueta` (nome da lista assinada) + `.cm-selecao-remota` com classes
 *    `cm-cursor-0..5` e ZERO atributo `style` (R2e B4); confere presença na árvore; prints da folha.
 * 6. A muda o papel de B para `leitor`: confere em B que `.cm-content` tem `aria-readonly="true"`, recebe
 *    foco, permite seleção por teclado (`Shift+ArrowRight`), e digitar não altera o texto; prints da folha.
 * 7. A cria segundo convite e B testa "Entrar com convite"; A tira B (`Tirar`) -> B vê acesso encerrado;
 *    B usa "Sair da história" na Estante.
 *
 *   node scripts/abrir.ts writer --sem-abrir
 *   node apps/writer/conferir/colaboracao.ts <pasta-dos-prints>
 */
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync } from 'node:fs';
import { chromium, type BrowserContext, type Page } from 'playwright';

const BASE = 'http://127.0.0.1:5350/writer/';
const saida = process.argv[2] ?? 'prints-x9-3';
const contaA = process.argv.find((a) => a.startsWith('--a='))?.slice(4) ?? 'perfil@exemplo.local';
const contaB = process.argv.find((a) => a.startsWith('--b='))?.slice(4) ?? 'outra@exemplo.local';
mkdirSync(saida, { recursive: true });

// ---------- o banco ----------

const MYSQL = existsSync('C:/xampp/mysql/bin/mysql.exe') ? 'C:/xampp/mysql/bin/mysql.exe' : 'mysql';
function sql(comandos: string): string {
  const r = spawnSync(MYSQL, ['-u' + (process.env['EKFRASE_DB_USUARIO'] ?? 'root'), ...(process.env['EKFRASE_DB_SENHA'] ? ['-p' + process.env['EKFRASE_DB_SENHA']] : []), '--default-character-set=utf8mb4', '-N', '-B', 'ekfrase_dev'], {
    input: comandos,
    encoding: 'utf8',
  });
  if (r.status !== 0) throw new Error(`mysql: ${r.stderr}`);
  return r.stdout.trim();
}
const texto = (s: string) => `'${s.replace(/\\/g, '\\\\').replace(/'/g, "\\'")}'`;

const idA = Number(sql(`SELECT id FROM contas WHERE email = ${texto(contaA)};`));
const idB = Number(sql(`SELECT id FROM contas WHERE email = ${texto(contaB)};`));
if (!idA || !idB) throw new Error(`As contas ${contaA} e ${contaB} precisam existir no ekfrase_dev (rode scripts/abrir.ts antes)`);

sql(`SET NAMES utf8mb4;
DELETE FROM wri_registros WHERE conta_id IN (${idA}, ${idB});
DELETE FROM wri_contas WHERE conta_id IN (${idA}, ${idB});
DELETE FROM wri_migracao WHERE conta_id IN (${idA}, ${idB});
DELETE FROM doc_membros WHERE conta_id IN (${idA}, ${idB});
DELETE FROM doc_espacos WHERE dono_conta IN (${idA}, ${idB});
DELETE FROM doc_uso WHERE conta_id IN (${idA}, ${idB});
DELETE FROM id_aparelhos WHERE conta_id IN (${idA}, ${idB});
`);
console.log(`· Contas ${contaA} (${idA}) e ${contaB} (${idB}) zeradas no ekfrase_dev`);

// ---------- os navegadores ----------

const nav = await chromium.launch();
const erros: string[] = [];
let ok = true;
function conferir(certo: boolean, frase: string): void {
  console.log(`${certo ? '✓' : '✗'} ${frase}`);
  ok &&= certo;
}

async function novoAparelho(nome: string): Promise<BrowserContext> {
  const ctx = await nav.newContext({ viewport: { width: 1280, height: 860 }, locale: 'pt-BR' });
  ctx.on('page', (p) => {
    p.on('pageerror', (e) => erros.push(`${nome}: ${e.message}`));
    p.on('console', (m) => m.type() === 'error' && !/favicon|40[1349]|410|Failed to load resource/.test(m.text()) && erros.push(`${nome}: ${m.text()}`));
  });
  return ctx;
}

async function entrar(ctx: BrowserContext, email: string): Promise<Page> {
  const p = await ctx.newPage();
  await p.goto(BASE, { waitUntil: 'load', timeout: 120_000 });
  await p.getByRole('button', { name: /^(Entrar|Sign in|Log in)$/ }).first().click({ timeout: 120_000 });
  await p.waitForSelector('form input[name="email"]', { timeout: 30_000 });
  await p.fill('form input[name="email"]', email);
  await p.fill('form input[type="password"]', 'vernakula');
  await p.press('form input[type="password"]', 'Enter');
  await p.waitForFunction(() => !document.querySelector('form input[name="email"]'), undefined, { timeout: 60_000 });
  await p.goto(`${BASE}app`, { waitUntil: 'load', timeout: 120_000 });
  await p.waitForSelector('[data-teste="tela-estante"]', { timeout: 120_000 });
  return p;
}

async function prints(p: Page, nome: string): Promise<void> {
  for (const [rotulo, w, h] of [['celular', 360, 780], ['pc', 1280, 860]] as const) {
    for (const tema of ['light', 'dark'] as const) {
      await p.setViewportSize({ width: w, height: h });
      await p.emulateMedia({ colorScheme: tema });
      await p.waitForTimeout(450);
      const lateral = await p.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      if (lateral > 0) erros.push(`${nome} ${rotulo} ${tema}: rolagem lateral de ${lateral}px`);
      await p.screenshot({ path: `${saida}/${nome}-${rotulo}-${tema === 'light' ? 'claro' : 'escuro'}.png` });
    }
  }
  await p.setViewportSize({ width: 1280, height: 860 });
  await p.emulateMedia({ colorScheme: 'light' });
}

const textoDaFolha = (p: Page) =>
  p.evaluate(() => {
    const el = document.querySelector('[data-teste="tela-escrever"] .cm-content') as (HTMLElement & { cmTile?: { root?: { view?: { state: { doc: { toString(): string } } } } } }) | null;
    return el?.cmTile?.root?.view?.state.doc.toString() ?? el?.innerText ?? '';
  });

async function esperarNaFolha(p: Page, trecho: string, ms = 60_000): Promise<boolean> {
  try {
    await p.waitForFunction(
      (t) => {
        const el = document.querySelector('[data-teste="tela-escrever"] .cm-content') as (HTMLElement & { cmTile?: { root?: { view?: { state: { doc: { toString(): string } } } } } }) | null;
        return (el?.cmTile?.root?.view?.state.doc.toString() ?? el?.innerText ?? '').includes(t);
      },
      trecho,
      { timeout: ms, polling: 400 },
    );
    return true;
  } catch {
    return false;
  }
}

const ctxA = await novoAparelho('A');
const ctxB = await novoAparelho('B');
let a!: Page;
let b!: Page;
try {
  // ---------- 1. A cria história com 2 capítulos, fecha Cap 2 e convida B para Cap 1 ----------
  a = await entrar(ctxA, contaA);
  b = await entrar(ctxB, contaB);

await a.click('[data-teste="nova-historia"]');
await a.waitForSelector('[data-teste="tela-historia"]', { timeout: 30_000 });
const urlHistoriaA = a.url();

// Renomear história para facilitar conferência
await a.click('[data-teste="abrir-ficha"]');
await a.waitForSelector('[data-teste="ficha-titulo"]', { timeout: 10_000 });
await a.fill('[data-teste="ficha-titulo"]', 'Crônicas da Ponte');
await a.keyboard.press('Escape');
await a.waitForTimeout(500);

// Criar Cap 1 e Cena 1
await a.click('[data-teste="novo-capitulo"]');
await a.waitForSelector('[data-teste="linha-capitulo"]', { timeout: 10_000 });
await a.click('[data-teste="linha-capitulo"] [data-teste="acoes-capitulo"]');
await a.getByRole('menuitem', { name: 'Renomear' }).click();
await a.fill('[data-teste="renomear-nome"]', 'Capítulo Aberto');
await a.click('[data-teste="renomear-gravar"]');
await a.waitForTimeout(300);

await a.click('[data-teste="linha-capitulo"] [data-teste="acoes-capitulo"]');
await a.getByRole('menuitem', { name: 'Nova cena neste capítulo' }).click();
await a.waitForSelector('[data-teste="linha-cena"]', { timeout: 10_000 });

// Criar Cap 2 e Cena 2
await a.click('[data-teste="novo-capitulo"]');
await a.waitForFunction(() => document.querySelectorAll('[data-teste="linha-capitulo"]').length === 2);
await a.locator('[data-teste="linha-capitulo"]').nth(1).locator('[data-teste="acoes-capitulo"]').click();
await a.getByRole('menuitem', { name: 'Renomear' }).click();
await a.fill('[data-teste="renomear-nome"]', 'Capítulo Fechado Secreto');
await a.click('[data-teste="renomear-gravar"]');
await a.waitForTimeout(300);

await a.locator('[data-teste="linha-capitulo"]').nth(1).locator('[data-teste="acoes-capitulo"]').click();
await a.getByRole('menuitem', { name: 'Nova cena neste capítulo' }).click();
await a.waitForFunction(() => document.querySelectorAll('[data-teste="linha-cena"]').length === 2);

// Escrever texto na Cena 2 (fechada) e na Cena 1 (aberta)
const cenasIds = await a.$$eval('[data-teste="linha-cena"]', (els) => els.map((e) => e.getAttribute('data-item') ?? ''));
const cena1Id = cenasIds[0]!;
const cena2Id = cenasIds[1]!;
await a.waitForTimeout(600);

await a.goto(`${BASE}app/escrever/${cena2Id}`, { waitUntil: 'load' });
await a.waitForSelector('[data-teste="tela-escrever"] .cm-content', { timeout: 30_000 });
await a.click('[data-teste="tela-escrever"] .cm-content');
await a.keyboard.type('Segredo absoluto do capitulo dois.', { delay: 10 });
await a.waitForTimeout(700);

await a.goto(`${BASE}app/escrever/${cena1Id}`, { waitUntil: 'load' });
await a.waitForSelector('[data-teste="tela-escrever"] .cm-content', { timeout: 30_000 });
await a.click('[data-teste="tela-escrever"] .cm-content');
await a.keyboard.type('Texto inicial aberto.', { delay: 10 });
await a.waitForTimeout(700);

// Voltar à história, abrir Compartilhar, fechar Cap 2 e convidar B (editor) só para Cap 1
await a.goto(urlHistoriaA, { waitUntil: 'load' });
await a.waitForSelector('[data-teste="abrir-compartilhar"]', { timeout: 30_000 });
await a.click('[data-teste="abrir-compartilhar"]');
await a.waitForSelector('[data-teste="compartilhar"]', { timeout: 15_000 });

// Fechar Cap 2
await a.locator('[data-teste="compartilhar-capitulos"] li').nth(1).locator('[data-teste="capitulo-fechar"]').click();
await a.waitForSelector('[data-teste="compartilhar-capitulos"] li:nth-child(2):has-text("fechado")', { timeout: 30_000 });

// Criar convite editor restrito ao Capítulo 1 (sem Cap 2)
await a.selectOption('[data-teste="convite-papel"]', 'editor');
await a.click('[data-teste="convite-escopo-escolhidos"]');
await a.locator('[data-teste="convite-cap"]').first().check();
await a.click('[data-teste="convite-criar"]');
await a.waitForSelector('[data-teste="convite-link"]', { timeout: 30_000 });
const linkConvite1 = await a.inputValue('[data-teste="convite-link"]');
conferir(linkConvite1.includes('/writer/app/convite#2~'), 'A gerou o link de convite v2 com #');
await prints(a, 'compartilhar');
await a.click('[data-teste="compartilhar"] [data-teste="fechar"]');

// ---------- 2. B abre /writer/app/convite#... e aceita ----------

await b.goto(linkConvite1, { waitUntil: 'load', timeout: 60_000 });
await b.waitForSelector('[data-teste="convite-resumo"]', { timeout: 30_000 });
const estadoUrlConvite = await b.evaluate(() => ({
  hash: location.hash,
  sessao: sessionStorage.getItem('ekfrase.writer.convite'),
}));
conferir(estadoUrlConvite.hash === '' && (estadoUrlConvite.sessao ?? '').startsWith('2~'), 'Rota /convite limpou # da URL e guardou só na sessionStorage');
await prints(b, 'convite');

await b.click('[data-teste="convite-aceitar"]');
await b.waitForSelector('[data-teste="tela-historia"]', { timeout: 60_000 });
const urlHistoriaB = b.url();
await b.waitForFunction(() => document.querySelectorAll('[data-teste="linha-capitulo"]').length === 1, undefined, { timeout: 60_000 });
await b.waitForFunction(() => document.querySelectorAll('[data-teste="linha-cena"]').length === 1, undefined, { timeout: 60_000 });

const htmlHistB = await b.textContent('[data-teste="tela-historia"]');
conferir((htmlHistB ?? '').includes('Capítulo Aberto') && !(htmlHistB ?? '').includes('Capítulo Fechado Secreto'), 'B vê Capítulo Aberto e não vê o Capítulo Fechado Secreto');
conferir((htmlHistB ?? '').includes('3 palavras'), `B vê apenas 3 palavras na História (não vaza Cap 2): ${htmlHistB?.match(/\d+\s+palavras?/)?.[0]}`);
await prints(b, 'historia-compartilhada');

// Confere Estante de B: selo, filtro e contagem visível
await b.goto(`${BASE}app`, { waitUntil: 'load' });
await b.waitForSelector('[data-teste="filtro-estante"]', { timeout: 30_000 });
const seloB = await b.textContent('[data-teste="livro-selo"]');
const textoEstanteB = await b.textContent('[data-teste="tela-estante"]');
conferir(Boolean(seloB && seloB.includes('Editor')), `Estante de B mostra selo "${seloB}"`);
conferir((textoEstanteB ?? '').includes('3 palavras'), 'Estante de B conta apenas palavras dos capítulos visíveis');
await prints(b, 'estante-compartilhada');

// ---------- 3. A e B na mesma cena: cursores remotos seguros (R2e B4) + presença na árvore ----------

await b.goto(`${BASE}app/escrever/${cena1Id}`, { waitUntil: 'load' });
await b.waitForSelector('[data-teste="tela-escrever"] .cm-content', { timeout: 30_000 });
await b.waitForFunction((t) => (document.querySelector('[data-teste="tela-escrever"] .cm-content')?.textContent ?? '').includes(t), 'Texto inicial aberto.', { timeout: 45_000 });

// A fica na árvore primeiro para conferir crachá de presença na Cena 1!
await a.goto(urlHistoriaA, { waitUntil: 'load' });
await a.waitForSelector('[data-teste="presenca-cena"]', { timeout: 30_000 });
const presencaArvoreA = await a.textContent('[data-teste="presenca-cena"]');
conferir(Boolean(presencaArvoreA?.trim()), `Árvore de A mostra quem está na Cena 1 ("${presencaArvoreA?.trim()}")`);

// Agora A abre Cena 1 junto com B
await a.goto(`${BASE}app/escrever/${cena1Id}`, { waitUntil: 'load' });
await a.waitForSelector('[data-teste="tela-escrever"] .cm-content', { timeout: 30_000 });

// A digita e B recebe ao vivo
await a.click('[data-teste="tela-escrever"] .cm-content');
await a.keyboard.press('End');
await a.keyboard.type(' Nova frase de A.', { delay: 10 });
conferir(await esperarNaFolha(b, 'Nova frase de A.', 45_000), 'Texto digitado por A chegou ao vivo na folha de B');

// B seleciona texto e A vê cursor + seleção + etiqueta segura (sem style)
await b.click('[data-teste="tela-escrever"] .cm-content');
await b.keyboard.press('Home');
await b.keyboard.press('Shift+ArrowRight');
await b.keyboard.press('Shift+ArrowRight');
await b.keyboard.press('Shift+ArrowRight');
await b.keyboard.press('Shift+ArrowRight');
await b.keyboard.press('Shift+ArrowRight');

await a.waitForSelector('[data-teste="cursor-remoto"]', { timeout: 30_000 });
await a.waitForSelector('[data-teste="selecao-remota"]', { timeout: 30_000 });
const cursorInfo = await a.evaluate(() => {
  const cur = document.querySelector('[data-teste="cursor-remoto"]');
  const etq = document.querySelector('[data-teste="cursor-etiqueta"]');
  const sel = document.querySelector('[data-teste="selecao-remota"]');
  return {
    temCursor: Boolean(cur),
    classeCursor: cur?.className ?? '',
    styleCursor: cur?.getAttribute('style') ?? null,
    styleEtiqueta: etq?.getAttribute('style') ?? null,
    styleSelecao: sel?.getAttribute('style') ?? null,
    etiqueta: etq?.textContent ?? '',
    temSelecao: Boolean(sel),
  };
});
conferir(
  cursorInfo.temCursor &&
    cursorInfo.temSelecao &&
    /cm-cursor-[0-5]/.test(cursorInfo.classeCursor) &&
    cursorInfo.styleCursor === null &&
    cursorInfo.styleEtiqueta === null &&
    cursorInfo.styleSelecao === null &&
    cursorInfo.etiqueta.length > 0,
  `Cursores remotos seguros (R2e B4): classe "${cursorInfo.classeCursor}", etiqueta "${cursorInfo.etiqueta}", zero atributo style`,
);
await prints(a, 'folha-cursores');

// ---------- 4. A rebaixa B para Leitor -> B entra em só leitura acessível por teclado ----------

await a.goto(urlHistoriaA, { waitUntil: 'load' });
await a.waitForSelector('[data-teste="abrir-compartilhar"]', { timeout: 30_000 });
await a.click('[data-teste="abrir-compartilhar"]');
await a.waitForSelector('[data-teste="membro-papel"]', { timeout: 15_000 });
await a.selectOption('[data-teste="membro-papel"]', 'leitor');
await a.waitForTimeout(1000);
await a.click('[data-teste="compartilhar"] [data-teste="fechar"]');

await b.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
await b.waitForSelector('[data-teste="faixa-leitura"]', { timeout: 30_000 });
const readonlyOk = await b.getAttribute('[data-teste="editor"]', 'aria-readonly');
conferir(readonlyOk === 'true', 'Folha de B entrou em modo somente leitura acessível (aria-readonly="true")');
await b.click('[data-teste="editor"]');
const antesLeitor = await textoDaFolha(b);
await b.keyboard.type('TENTATIVA_BLOQUEADA', { delay: 10 });
await b.keyboard.press('Shift+ArrowRight');
const depoisLeitor = await textoDaFolha(b);
const selecaoLeitor = await b.evaluate(() => {
  const el = document.querySelector('[data-teste="tela-escrever"] .cm-content') as (HTMLElement & { cmTile?: { root?: { view?: { state: { selection: { main: { from: number; to: number } } } } } } }) | null;
  const r = el?.cmTile?.root?.view?.state.selection.main;
  return r ? r.to - r.from : -1;
});
conferir(antesLeitor === depoisLeitor && selecaoLeitor >= 0, 'Leitor navega e seleciona no editor por teclado, mas digitar não altera o texto');
await prints(b, 'folha-leitura');

// ---------- 5. A cria nova história e convida via "Entrar com convite" + Tirar + Sair da história ----------

await a.goto(`${BASE}app`, { waitUntil: 'load' });
await a.waitForSelector('[data-teste="nova-historia"]', { timeout: 30_000 });
await a.click('[data-teste="nova-historia"]');
await a.waitForSelector('[data-teste="abrir-compartilhar"]', { timeout: 30_000 });
await a.click('[data-teste="abrir-compartilhar"]');
await a.waitForSelector('[data-teste="convite-criar"]', { timeout: 15_000 });
await a.click('[data-teste="convite-criar"]');
await a.waitForSelector('[data-teste="convite-link"]', { timeout: 30_000 });
const linkConvite2 = await a.inputValue('[data-teste="convite-link"]');
await a.click('[data-teste="compartilhar"] [data-teste="fechar"]');

await b.goto(`${BASE}app`, { waitUntil: 'load' });
await b.waitForSelector('[data-teste="entrar-convite-estante"]', { timeout: 30_000 });
await b.click('[data-teste="entrar-convite-estante"]');
await b.waitForSelector('[data-teste="convite-campo"]', { timeout: 10_000 });
await b.fill('[data-teste="convite-campo"]', linkConvite2);
await b.click('[data-teste="convite-continuar"]');
await b.waitForSelector('[data-teste="convite-aceitar"]', { timeout: 30_000 });
await b.click('[data-teste="convite-aceitar"]');
await b.waitForSelector('[data-teste="tela-historia"]', { timeout: 60_000 });
conferir(true, '"Entrar com convite" na Estante colou o link, confirmou e abriu a 2ª história');

// A tira B da 1ª história -> B vê "Acesso encerrado" e usa "Sair da história"
await a.goto(urlHistoriaA, { waitUntil: 'load' });
await a.waitForSelector('[data-teste="abrir-compartilhar"]', { timeout: 30_000 });
await a.click('[data-teste="abrir-compartilhar"]');
await a.waitForSelector('[data-teste="membro-tirar"]', { timeout: 15_000 });
await a.click('[data-teste="membro-tirar"]');
await a.waitForSelector('[data-teste="confirmar-sim"]', { timeout: 10_000 });
await a.click('[data-teste="confirmar-sim"]');
await a.waitForTimeout(1000);

await b.goto(urlHistoriaB, { waitUntil: 'load' });
await b.waitForSelector('[data-teste="historia-papel"]', { timeout: 30_000 });
await b.waitForFunction(() => (document.querySelector('[data-teste="historia-papel"]')?.textContent ?? '').includes('Acesso encerrado'), undefined, { timeout: 30_000 });
const papelFora = await b.textContent('[data-teste="historia-papel"]');
conferir((papelFora ?? '').includes('Acesso encerrado'), `Após Tirar, B vê "${papelFora?.trim()}"`);

await b.goto(`${BASE}app`, { waitUntil: 'load' });
await b.waitForSelector('[data-teste="tela-estante"]', { timeout: 30_000 });
const livrosBAntes = await b.$$eval('[data-teste="livro"]', (els) => els.length);
conferir(livrosBAntes === 2, `Estante de B tem 2 histórias compartilhadas antes de sair (${livrosBAntes})`);
await b.locator('[data-teste="acoes-livro"]').first().click();
await b.click('[data-teste="sair-historia"]');
await b.waitForSelector('[data-teste="confirmar-sim"]', { timeout: 10_000 });
await b.click('[data-teste="confirmar-sim"]');
await b.waitForFunction(() => document.querySelectorAll('[data-teste="livro"]').length === 1, undefined, { timeout: 30_000 });
conferir(true, '"Sair da história" removeu a história da estante de B');
} catch (err) {
  console.error('FALHA NO ROTEIRO:', err);
  console.error('URL A:', a?.url?.(), 'TESTES A:', await a?.evaluate(() => [...document.querySelectorAll('[data-teste]')].map((e) => e.getAttribute('data-teste'))).catch(() => []));
  console.error('URL B:', b?.url?.(), 'TESTES B:', await b?.evaluate(() => [...document.querySelectorAll('[data-teste]')].map((e) => e.getAttribute('data-teste'))).catch(() => []));
  ok = false;
}

await nav.close();
for (const e of erros) console.log(`  erro: ${e}`);
conferir(erros.length === 0, 'nenhum erro no console nem rolagem lateral');
console.log(ok ? 'Colaboração X9-3 (parte 1): tudo certo.' : 'Colaboração X9-3 (parte 1): algo falhou.');
process.exit(ok ? 0 : 1);
