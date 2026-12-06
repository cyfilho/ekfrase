// SPDX-License-Identifier: MPL-2.0
/**
 * A PASSAGEM DO WRITER AO NÚCLEO NO NAVEGADOR (X8-2, `docs/writer/PLANO.md` §14.6), com a ponte de verdade:
 *
 * 1. Zera a conta de exemplo no banco `ekfrase_dev` (o Writer de antes, a passagem, os espaços do núcleo, os aparelhos) e
 *    põe no `wri_registros` os registros congelados de `tests/writer-x8/banco-v1.json` (a cena grande menor: o MariaDB do
 *    XAMPP recebe 1 MB por comando).
 * 2. O aparelho B entra com a porta do núcleo FECHADA (a resposta do `docs/espacos` diz `grava: false`): fica no Writer de
 *    antes, baixa os textos e escreve em duas cenas sem conseguir subir (a fila fica no aparelho).
 * 3. O aparelho A entra: a tela "Passando…" (os prints), a estante com as histórias, a folha (digitar, recarregar, o texto
 *    fica), a cena grande abre.
 * 4. B volta com a porta aberta: a passagem já foi feita (`ja-migrou`) e B põe por cima: a cena que só B mexeu fica com o
 *    texto de B; a que os dois mexeram fica com o de A e o de B vira cópia de conflito.
 * 5. Os prints da estante e da folha no celular e no PC, claro e escuro.
 *
 *   node scripts/abrir.ts writer --sem-abrir        (em outra janela: o banco, a ponte e o Writer)
 *   node apps/writer/conferir/passagem.ts <pasta-dos-prints> [--conta=perfil@exemplo.local]
 *
 * Sai com 0 se tudo isso aconteceu; 1 senão.
 */
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium, type BrowserContext, type Page } from 'playwright';

const RAIZ = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const BASE = 'http://127.0.0.1:5350/writer/';
const saida = process.argv[2] ?? 'prints-x8-2';
const conta = process.argv.find((a) => a.startsWith('--conta='))?.slice(8) ?? 'perfil@exemplo.local';
const VEZES_GRANDE = 12_000;
mkdirSync(saida, { recursive: true });

// ---------- o banco ----------

const MYSQL = existsSync('C:/xampp/mysql/bin/mysql.exe') ? 'C:/xampp/mysql/bin/mysql.exe' : 'mysql';
function sql(comandos: string): string {
  const r = spawnSync(MYSQL, ['-u' + (process.env['EKFRASE_DB_USUARIO'] ?? 'root'), ...(process.env['EKFRASE_DB_SENHA'] ? ['-p' + process.env['EKFRASE_DB_SENHA']] : []), '--default-character-set=utf8mb4', '-N', '-B', 'ekfrase_dev'], {
    input: comandos,
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  });
  if (r.status !== 0) throw new Error(`mysql: ${r.stderr}`);
  return r.stdout.trim();
}
const texto = (s: string) => `'${s.replace(/\\/g, '\\\\').replace(/'/g, "\\'")}'`;

interface RegistroV1 {
  id: string;
  colecao: string;
  versao: string;
  apagado: boolean;
  dados: Record<string, unknown>;
}
const banco = JSON.parse(readFileSync(join(RAIZ, 'tests', 'writer-x8', 'banco-v1.json'), 'utf8')) as { registros: RegistroV1[] };
for (const r of banco.registros) {
  const t = r.dados['texto'] as { $repetir?: string } | string | undefined;
  if (t && typeof t === 'object' && typeof t.$repetir === 'string') {
    r.dados['texto'] = t.$repetir.repeat(VEZES_GRANDE);
    r.dados['palavras'] = t.$repetir.trim().split(/\s+/).length * VEZES_GRANDE;
  }
}
const cena = (titulo: string) => banco.registros.find((r) => r.colecao === 'cenas' && r.dados['titulo'] === titulo && !r.dados['conflito_de'])!;
const BARCO = cena('O barco');
const VELHO = cena('O velho faroleiro');
const GRANDE = cena('A tempestade inteira');

const id = Number(sql(`SELECT id FROM contas WHERE email = ${texto(conta)};`));
if (!id) throw new Error(`a conta ${conta} não existe no ekfrase_dev (rode o scripts/abrir.ts antes)`);
let comandos = `SET NAMES utf8mb4;
DELETE FROM wri_registros WHERE conta_id = ${id};
DELETE FROM wri_contas WHERE conta_id = ${id};
DELETE FROM wri_migracao WHERE conta_id = ${id};
DELETE FROM doc_espacos WHERE dono_conta = ${id};
DELETE FROM doc_uso WHERE conta_id = ${id};
DELETE FROM id_aparelhos WHERE conta_id = ${id};
`;
let seq = 0;
let bytes = 0;
for (const r of banco.registros) {
  const json = JSON.stringify(r.dados);
  const t = Buffer.byteLength(json);
  seq++;
  bytes += t;
  comandos += `INSERT INTO wri_registros (conta_id, id, colecao, versao, apagado, dados, tamanho, seq) VALUES (${id}, '${r.id}', '${r.colecao}', '${r.versao}', ${r.apagado ? 1 : 0}, ${texto(json)}, ${t}, ${seq});\n`;
}
comandos += `INSERT INTO wri_contas (conta_id, seq, bytes) VALUES (${id}, ${seq}, ${bytes});\n`;
sql(comandos);
console.log(`· a conta ${conta} (${id}) zerada, com ${seq} registros do Writer de antes`);

// ---------- o navegador ----------

const nav = await chromium.launch();
const erros: string[] = [];
let ok = true;
function conferir(certo: boolean, frase: string): void {
  console.log(`${certo ? '✓' : '✗'} ${frase}`);
  ok &&= certo;
}

async function novoAparelho(nome: string): Promise<BrowserContext> {
  const ctx = await nav.newContext({ viewport: { width: 1280, height: 860 }, locale: 'pt-BR' });
  if (process.env['EKFRASE_REGISTRO']) {
    const t0 = Date.now();
    ctx.on('request', (r) => r.url().includes('/api/') && console.log(`  [${nome} ${((Date.now() - t0) / 1000).toFixed(1)}s] ${r.method()} ${r.url().replace(/^.*\/api\/v1\//, '')}`));
  }
  ctx.on('page', (p) => {
    p.on('pageerror', (e) => erros.push(`${nome}: ${e.message}`));
    p.on('console', (m) => m.type() === 'error' && !/favicon|40[1349]|410|Failed to load resource/.test(m.text()) && erros.push(`${nome}: ${m.text()}`));
  });
  return ctx;
}

async function entrar(ctx: BrowserContext): Promise<Page> {
  const p = await ctx.newPage();
  await p.goto(BASE, { waitUntil: 'load', timeout: 120_000 });
  await p.getByRole('button', { name: /^(Entrar|Sign in|Log in)$/ }).first().click({ timeout: 120_000 });
  await p.waitForSelector('form input[name="email"]', { timeout: 30_000 });
  await p.fill('form input[name="email"]', conta);
  await p.fill('form input[type="password"]', 'vernakula');
  await p.press('form input[type="password"]', 'Enter');
  await p.waitForFunction(() => !document.querySelector('form input[name="email"]'), undefined, { timeout: 60_000 });
  return p;
}

/** Os títulos dos livros da estante, em ordem alfabética. */
const livros = (p: Page) => p.$$eval('[data-teste="livro"] .livro-titulo', (hs) => hs.map((h) => h.textContent?.trim() ?? '').filter(Boolean).sort().join(' | '));

async function estante(p: Page, ms = 120_000): Promise<string> {
  await p.goto(`${BASE}app`, { waitUntil: 'load', timeout: 120_000 });
  await p.waitForSelector('[data-teste="tela-estante"]', { timeout: ms });
  return (await p.textContent('[data-teste="tela-estante"]')) ?? '';
}

async function abrirFolha(p: Page, cenaId: string): Promise<void> {
  await p.goto(`${BASE}app/escrever/${cenaId}`, { waitUntil: 'load', timeout: 120_000 });
  await p.waitForSelector('[data-teste="tela-escrever"] .cm-content', { timeout: 60_000 });
}
/** O texto inteiro da folha (o documento do CodeMirror: ele só desenha o pedaço visível de uma linha enorme). */
const textoDaFolha = (p: Page) =>
  p.evaluate(() => {
    const el = document.querySelector('[data-teste="tela-escrever"] .cm-content') as (HTMLElement & { cmTile?: { root?: { view?: { state: { doc: { toString(): string } } } } } }) | null;
    return el?.cmTile?.root?.view?.state.doc.toString() ?? el?.innerText ?? '';
  });
async function escreverNoFim(p: Page, frase: string): Promise<void> {
  await p.click('[data-teste="tela-escrever"] .cm-content');
  await p.keyboard.press('Control+End');
  await p.keyboard.type(frase, { delay: 15 });
  await p.waitForTimeout(1500);
}
async function esperarNaFolha(p: Page, trecho: string, ms = 60_000): Promise<boolean> {
  try {
    await p.waitForFunction(
      (t) => {
        const el = document.querySelector('[data-teste="tela-escrever"] .cm-content') as (HTMLElement & { cmTile?: { root?: { view?: { state: { doc: { toString(): string } } } } } }) | null;
        return (el?.cmTile?.root?.view?.state.doc.toString() ?? el?.innerText ?? '').includes(t);
      },
      trecho,
      { timeout: ms, polling: 500 },
    );
    return true;
  } catch {
    return false;
  }
}

async function prints(p: Page, nome: string): Promise<void> {
  for (const [rotulo, w, h] of [['celular', 360, 780], ['pc', 1280, 860]] as const) {
    for (const tema of ['light', 'dark'] as const) {
      await p.setViewportSize({ width: w, height: h });
      await p.emulateMedia({ colorScheme: tema });
      await p.waitForTimeout(600);
      const lateral = await p.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      if (lateral > 0) erros.push(`${nome} ${rotulo} ${tema}: rolagem lateral de ${lateral}px`);
      await p.screenshot({ path: join(saida, `${nome}-${rotulo}-${tema === 'light' ? 'claro' : 'escuro'}.png`) });
    }
  }
  await p.setViewportSize({ width: 1280, height: 860 });
  await p.emulateMedia({ colorScheme: 'light' });
}

// ---------- 2. B, ainda no Writer de antes, escreve sem conseguir subir ----------

const ctxB = await novoAparelho('B');
await ctxB.route('**/api/v1/docs/espacos', async (r) => {
  const resp = await r.fetch();
  const j = (await resp.json()) as Record<string, unknown>;
  await r.fulfill({ response: resp, json: { ...j, grava: false } });
});
const b1 = await entrar(ctxB);
await b1.waitForTimeout(500);
let doB = await estante(b1);
for (let i = 0; i < 40 && !doB.includes('O farol do fim do mundo'); i++) {
  await b1.waitForTimeout(1000);
  doB = (await b1.textContent('[data-teste="tela-estante"]')) ?? '';
}
conferir(doB.includes('O farol do fim do mundo'), 'B (o Writer de antes) baixou as histórias da nuvem de antes');
const livrosDeAntes = await livros(b1);
console.log(`  a estante de antes: ${livrosDeAntes}`);
await ctxB.route('**/api/v1/escrita/enviar', (r) => r.abort());
await abrirFolha(b1, BARCO.id);
await escreverNoFim(b1, ' Frase de B no barco.');
await abrirFolha(b1, VELHO.id);
await escreverNoFim(b1, ' Linha de B no velho.');
await b1.goto(`${BASE}app`, { waitUntil: 'load' });
await b1.waitForTimeout(1000);
await b1.close();

// ---------- 3. A entra e passa ----------

const ctxA = await novoAparelho('A');
let soltar: () => void = () => undefined;
const segurando = new Promise<void>((r) => (soltar = r));
let segurou = false;
await ctxA.route('**/api/v1/escrita/migracao', async (r) => {
  if (r.request().method() === 'POST' && !segurou) {
    segurou = true;
    await segurando;
  }
  await r.continue();
});
const a = await entrar(ctxA);
await a.goto(`${BASE}app`, { waitUntil: 'load', timeout: 120_000 });
let viuPassando = false;
try {
  await a.waitForSelector('[data-teste="carregando"]', { timeout: 60_000 });
  viuPassando = true;
  await a.waitForTimeout(500);
  await prints(a, 'passando');
} catch {
  viuPassando = false;
}
conferir(viuPassando, 'A mostrou a tela "Passando os seus textos para o formato novo"');
soltar();
await a.waitForSelector('[data-teste="tela-estante"]', { timeout: 180_000 });
let doA = (await a.textContent('[data-teste="tela-estante"]')) ?? '';
for (let i = 0; i < 20 && (await livros(a)) !== livrosDeAntes; i++) await a.waitForTimeout(500);
const livrosDeA = await livros(a);
conferir(livrosDeA === livrosDeAntes, `A, no núcleo: a estante tem as mesmas histórias do Writer de antes (${livrosDeA})`);
const marca = await a.evaluate(() => Object.keys(localStorage).some((k) => k.startsWith('ekfrase.writer.nucleo.')));
conferir(marca, 'A lembra que passou ao núcleo (ekfrase.writer.nucleo.<pessoa>)');

await abrirFolha(a, VELHO.id);
conferir((await textoDaFolha(a)).includes('O velho não sorria havia anos.'), 'a folha de A abre a cena com o texto migrado');
await escreverNoFim(a, ' Linha de A no velho.');
await a.reload({ waitUntil: 'load' });
await a.waitForSelector('[data-teste="tela-escrever"] .cm-content', { timeout: 60_000 });
conferir(await esperarNaFolha(a, 'Linha de A no velho.', 15_000), 'A recarregou e o texto digitado ficou');
const inicio = Date.now();
await abrirFolha(a, GRANDE.id);
const grande = (await textoDaFolha(a)).length;
conferir(grande > 500_000, `a cena grande abre na folha (${Math.round(grande / 1024)} kB em ${Date.now() - inicio} ms)`);
await prints(a, 'folha-grande');
await abrirFolha(a, VELHO.id);
await prints(a, 'folha');
// a nuvem tem tudo antes de B voltar
await a.waitForTimeout(4000);

// ---------- 4. B volta e põe por cima ----------

await ctxB.unroute('**/api/v1/docs/espacos');
await ctxB.unroute('**/api/v1/escrita/enviar');
const b2 = await ctxB.newPage();
doB = await estante(b2, 180_000);
conferir(doB.includes('O farol do fim do mundo'), 'B voltou com a porta aberta e abriu no núcleo (a passagem já estava feita)');
// A vê o que B escreveu sem rede, quando o "por cima" de B chega
await abrirFolha(a, BARCO.id);
const viuB = await esperarNaFolha(a, 'Frase de B no barco.', 60_000);
conferir(viuB, 'a cena que só B mexeu ficou com o texto de B (A vê, com a folha aberta)');
if (!viuB) {
  await abrirFolha(a, BARCO.id);
  const depois = await esperarNaFolha(a, 'Frase de B no barco.', 30_000);
  console.log(`  (depois de abrir a folha de novo, A ${depois ? 'vê' : 'ainda não vê'}; o fim do texto: ${JSON.stringify((await textoDaFolha(a)).slice(-80))})`);
}
await abrirFolha(a, VELHO.id);
const velho = await textoDaFolha(a);
conferir(velho.includes('Linha de A no velho.') && !velho.includes('Linha de B no velho.'), 'a cena mexida nos dois ficou com o texto do núcleo (o de A)');
let copias = '';
for (let i = 0; i < 60 && !/2 cópias de conflito/.test(copias); i++) {
  doA = await estante(a);
  copias = doA;
  if (!/2 cópias de conflito/.test(copias)) await a.waitForTimeout(1000);
}
conferir(/2 cópias de conflito/.test(copias), 'o texto de B virou cópia de conflito (a estante de A diz 2: a do banco congelado e a nova)');
await prints(a, 'estante');
let doB2 = await estante(b2);
for (let i = 0; i < 30 && !/2 cópias de conflito/.test(doB2); i++) {
  await b2.waitForTimeout(1000);
  doB2 = (await b2.textContent('[data-teste="tela-estante"]')) ?? '';
}
conferir(/2 cópias de conflito/.test(doB2), 'B vê o mesmo (2 cópias de conflito)');
if (!/2 cópias de conflito/.test(doB2)) console.log(`  (a estante de B: ${doB2.slice(0, 200)})`);
await b2.goto(`${BASE}app/escrever/${BARCO.id}`, { waitUntil: 'load' });
await b2.waitForSelector('[data-teste="tela-escrever"] .cm-content', { timeout: 60_000 });
conferir(await esperarNaFolha(b2, 'Frase de B no barco.', 15_000), 'B, no núcleo, tem o próprio texto na folha');

await nav.close();
for (const e of erros) console.log(`  erro: ${e}`);
conferir(erros.length === 0, 'nenhum erro no console');
console.log(ok ? 'Tudo certo.' : 'Algo falhou.');
process.exit(ok ? 0 : 1);
