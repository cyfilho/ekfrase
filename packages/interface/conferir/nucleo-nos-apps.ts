// SPDX-License-Identifier: MPL-2.0
/**
 * O NÚCLEO LIGADO EM CADA APP (AP-7; `src/nucleo-no-navegador.ts`): entra com a conta no Notas, na Biblioteca e no castelo e confere
 * que cada um liga (a marca `grava`), manda e recebe pela ponte local e, parado, não fica perguntando pelas chaves. No Notas, o que
 * foi escrito sem conta vai para a conta e chega a outro navegador. O Maker e o Writer têm os roteiros deles (`apps/<app>/conferir/`).
 * As contas (`ap7-*@exemplo.local`) são só deste roteiro, uma por app: ele as cria e as zera.
 *
 *   node scripts/abrir.ts writer --sem-abrir   (o banco e a ponte)   e   npm run notas · npm run biblioteca · npm run castelo
 *   node packages/interface/conferir/nucleo-nos-apps.ts
 *
 * Leva uns 40 s. Sai com 0 se tudo deu certo; 1 senão.
 */
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { chromium, type Page } from 'playwright';
import { SENHA_DE_EXEMPLO, trocarContasDeExemplo } from '../../../scripts/contas-exemplo.ts';

const APPS = ['notas', 'biblioteca', 'castelo'] as const;
type App = (typeof APPS)[number];
const emailDe = (a: App) => `ap7-${a}@exemplo.local`;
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
for (const a of APPS) sql(`INSERT IGNORE INTO contas (nome, email, senha_hash, email_confirmado_em) VALUES ('Conferência ${a}', '${emailDe(a)}', '${hash}', NOW());`);
await trocarContasDeExemplo(8090, APPS.map(emailDe));
const minhas = `(SELECT id FROM contas WHERE email IN (${APPS.map((a) => `'${emailDe(a)}'`).join(', ')}))`;
for (const [tabela, coluna] of [['doc_membros', 'conta_id'], ['doc_espacos', 'dono_conta'], ['doc_uso', 'conta_id'], ['id_aparelhos', 'conta_id'], ['inventario', 'conta_id']]) sql(`DELETE FROM ${tabela} WHERE ${coluna} IN ${minhas};`);

const nav = await chromium.launch();
const erros: string[] = [];
let ok = true;
const conferir = (certo: boolean, texto: string) => {
  console.log(`${certo ? '✓' : '✗'} ${texto} (${Math.round(performance.now() / 1000)} s)`);
  ok &&= certo;
};

/** Um navegador novo; conta o que foi e voltou pelas rotas `docs/*` e `chaves/*`. */
async function abrir(nome: string): Promise<{ p: Page; rotas: Map<string, number> }> {
  const p = await (await nav.newContext({ viewport: { width: 1280, height: 860 }, locale: 'pt-BR' })).newPage();
  const rotas = new Map<string, number>();
  p.on('pageerror', (e) => erros.push(`${nome}: ${e.message}`));
  p.on('response', (r) => {
    const rota = /\/api\/v1\/((?:docs|chaves)\/[a-z]+)/.exec(r.url())?.[1];
    if (rota) rotas.set(rota, (rotas.get(rota) ?? 0) + 1);
  });
  return { p, rotas };
}
/** Entra pelo formulário que a página mostra ou que o botão da conta (no topo ou na entrada) abre. */
async function entrar(app: App, p: Page, endereco?: string): Promise<void> {
  if (endereco) await p.goto(endereco, { waitUntil: 'load' });
  const email = p.locator('form input[name="email"]').first();
  const botao = p.getByRole('button', { name: /^Entrar( na conta Ekfrase)?$/ }).first();
  await email.or(botao).first().waitFor({ timeout: 30_000 });
  if (!(await email.isVisible())) await botao.click();
  await email.fill(emailDe(app));
  await p.fill('form input[type="password"]', SENHA_DE_EXEMPLO);
  await p.press('form input[type="password"]', 'Enter');
  await p.waitForFunction(() => !document.querySelector('form input[name="email"]'), undefined, { timeout: 60_000 });
  // o kit de recuperação (a pessoa acabou de nascer) e o aparelho, que chega à ponte depois da conta
  await p.waitForFunction(() => Object.keys(localStorage).some((k) => /^ekfrase\.aparelho\.[0-9a-f]{32}$/.test(k)), undefined, { timeout: 30_000 });
}
const chegou = (f: Promise<unknown>) => f.then(() => true, () => false);
const marcou = (p: Page, marca: string) => chegou(p.waitForFunction((m) => Object.keys(localStorage).some((k) => k.startsWith(m)), marca, { timeout: 40_000 }));
async function esperar(f: () => boolean, ms = 30_000): Promise<boolean> {
  for (const fim = Date.now() + ms; Date.now() < fim; await new Promise((r) => setTimeout(r, 200))) if (f()) return true;
  return f();
}

/** A página parada não pergunta pelas chaves sem parar (o castelo e o leitor pediam `chaves/eu` umas 3 vezes por segundo). */
async function semLaco(p: Page, rotas: Map<string, number>, nome: string): Promise<void> {
  await p.waitForTimeout(3_000);
  const antes = rotas.get('chaves/eu') ?? 0;
  await p.waitForTimeout(8_000);
  const n = (rotas.get('chaves/eu') ?? 0) - antes;
  conferir(n <= 3, `${nome}: parado, ${n} pedido(s) a chaves/eu em 8 s`);
}

async function notas(): Promise<void> {
  const base = 'http://127.0.0.1:5360/notas/';
  const texto = `Nota ${Date.now()}`;
  const a = await abrir('Notas A');
  // primeiro sem conta: a identidade daqui nasce, e ao entrar a nota vai para a conta
  await a.p.goto(base, { waitUntil: 'load' });
  await a.p.getByRole('button', { name: 'Começar a anotar' }).first().click();
  await a.p.locator('[data-teste=nota-nova]').click();
  await a.p.locator('.ProseMirror').first().click();
  await a.p.keyboard.type(texto);
  await a.p.waitForTimeout(1500);
  conferir(await marcou(a.p, 'ekfrase.notas.local'), 'Notas: sem conta, a identidade deste aparelho');
  await a.p.reload({ waitUntil: 'load' });
  conferir(await chegou(a.p.getByText(texto).first().waitFor({ timeout: 20_000 })), 'Notas: a nota de sem conta abre de novo');
  await entrar('notas', a.p);
  conferir(await marcou(a.p, 'ekfrase.notas.grava.'), 'Notas: com a conta, o núcleo ligou');
  conferir(await chegou(a.p.waitForFunction(() => localStorage.getItem('ekfrase.notas.local') === null, undefined, { timeout: 30_000 })), 'Notas: a identidade de sem conta saiu');
  const b = await abrir('Notas B');
  await entrar('notas', b.p, base);
  await b.p.goto(`${base}app`, { waitUntil: 'load' });
  conferir(await chegou(b.p.getByText(texto).first().waitFor({ timeout: 60_000 })), 'Notas: a nota escrita sem conta chegou ao outro navegador');
}
async function biblioteca(): Promise<void> {
  const base = 'http://127.0.0.1:5330/biblioteca/';
  const { p, rotas } = await abrir('Biblioteca');
  await entrar('biblioteca', p, `${base}app`);
  await p.goto(`${base}app/livro/aradia`, { waitUntil: 'load' });
  await p.waitForResponse((r) => r.url().endsWith('/inventario') && r.ok(), { timeout: 20_000 }).catch(() => undefined);
  await p.getByRole('button', { name: 'Pôr no inventário' }).click();
  await p.getByRole('button', { name: /tirar/i }).first().waitFor({ timeout: 20_000 });
  await p.goto(`${base}app/ler/aradia/2`, { waitUntil: 'load' });
  conferir(await marcou(p, 'ekfrase.biblioteca.grava.'), 'Biblioteca: a leitura ligou no núcleo');
  conferir(await esperar(() => (rotas.get('docs/mudancas') ?? 0) + (rotas.get('docs/abrir') ?? 0) + (rotas.get('docs/fronteira') ?? 0) > 0), `Biblioteca: fala com a ponte (${[...rotas].join(' ')})`);
  conferir(await marcou(p, 'ekfrase.biblioteca.cursor.'), 'Biblioteca: o cursor na chave dela');
  await semLaco(p, rotas, 'Biblioteca');
}

async function castelo(): Promise<void> {
  const base = 'http://127.0.0.1:5300/';
  const { p, rotas } = await abrir('Castelo');
  await entrar('castelo', p, `${base}conta`);
  await p.goto(`${base}conta`, { waitUntil: 'load' });
  conferir(await marcou(p, 'ekfrase.castelo.grava.'), 'Castelo: as preferências ligaram no núcleo');
  conferir(await esperar(() => (rotas.get('docs/fronteira') ?? 0) > 0), `Castelo: fala com a ponte (${[...rotas].join(' ')})`);
  await semLaco(p, rotas, 'Castelo');
}

await Promise.all(Object.entries({ notas, biblioteca, castelo }).map(([nome, f]) => f().catch((e: unknown) => conferir(false, `${nome}: ${String(e).slice(0, 400)}`))));
for (const e of erros) console.log(`  erro: ${e}`);
await nav.close();
console.log(ok && erros.length === 0 ? 'O núcleo liga nos três apps.' : 'FALHOU.');
process.exit(ok && erros.length === 0 ? 0 : 1);
