// SPDX-License-Identifier: MPL-2.0
/**
 * ROTEIRO DO ADMINISTRADOR (B7-4; `docs/writer/PLANO.md` §15.13.7), com quatro navegadores de verdade contra a ponte local.
 * As quatro contas (`b7-*@exemplo.local`) são só deste roteiro: ele as cria e as zera, sem tocar nas de exemplo. Assim, roda ao
 * mesmo tempo que o `colaboracao.ts`.
 * 1. A Ana faz do Davi administrador; o Davi convida o Caio e o Edu (comentadores, "Todos, também os que vierem").
 * 2. O Caio vê o nome da Ana e do Davi, nunca o do Edu: na lista, na conversa e na presença ele é "Comentador".
 * 3. O Davi fecha o Capítulo 2 com a linha à vista; a Ana o esconde; a internet que cai ao esconder diz o que ficou; reabrir devolve.
 * 4. O capítulo novo chega sozinho a quem tem "Todos".
 * 5. O Editor de antes da B7: a faixa para a autora, o aviso em Compartilhar e "Fazer administrador".
 *
 *   node scripts/abrir.ts writer --sem-abrir
 *   node apps/writer/conferir/administrador.ts <pasta-dos-prints>
 */
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync } from 'node:fs';
import { chromium, type Page } from 'playwright';
import { SENHA_DE_EXEMPLO, trocarContasDeExemplo } from '../../../scripts/contas-exemplo.ts';

const BASE = 'http://127.0.0.1:5350/writer/';
const saida = process.argv[2] ?? 'prints-b7-4';
mkdirSync(saida, { recursive: true });

// ---------- as contas ----------

const PESSOAS = { ana: 'Ana Autora', davi: 'Davi Administrador', caio: 'Caio Leal', edu: 'Edu Prado' } as const;
type Quem = keyof typeof PESSOAS;
const QUEM = Object.keys(PESSOAS) as Quem[];
const emailDe = (q: Quem) => `b7-${q}@exemplo.local`;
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
/** Com a rede cortada de propósito, o navegador reclama no console: não conta. */
let semRede = false;
function conferir(certo: boolean, frase: string): void {
  console.log(`${certo ? '✓' : '✗'} ${frase}`);
  ok &&= certo;
}
const T = (nome: string) => `[data-teste="${nome}"]`;
const texto = async (p: Page, sel: string) => ((await p.textContent(sel)) ?? '').replace(/\s+/g, ' ').trim();
const vira = (p: Page, f: string, ms = 45_000) =>
  p.waitForFunction(f, undefined, { timeout: ms, polling: 200 }).then(
    () => true,
    () => false,
  );

async function entrar(q: Quem): Promise<Page> {
  const ctx = await nav.newContext({ viewport: { width: 1280, height: 860 }, locale: 'pt-BR' });
  const p = await ctx.newPage();
  p.on('pageerror', (e) => erros.push(`${q}: ${e.message}`));
  p.on('console', (m) => m.type() === 'error' && !semRede && !/favicon|40[1349]|410|Failed to load resource/.test(m.text()) && erros.push(`${q}: ${m.text()}`));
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

async function prints(p: Page, nome: string, alvo?: string): Promise<void> {
  for (const [rotulo, w, h] of [['celular', 360, 780], ['pc', 1280, 860]] as const) {
    for (const tema of ['light', 'dark'] as const) {
      await p.setViewportSize({ width: w, height: h });
      await p.emulateMedia({ colorScheme: tema });
      await p.waitForTimeout(250);
      if (alvo) await p.locator(alvo).first().scrollIntoViewIfNeeded();
      const lateral = await p.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      if (lateral > 0) erros.push(`${nome} ${rotulo} ${tema}: rolagem lateral de ${lateral}px`);
      await p.screenshot({ path: `${saida}/${nome}-${rotulo}-${tema === 'light' ? 'claro' : 'escuro'}.png` });
    }
  }
  await p.setViewportSize({ width: 1280, height: 860 });
  await p.emulateMedia({ colorScheme: 'light' });
}

const abrirCompartilhar = async (p: Page) => {
  if (!(await p.$(T('compartilhar')))) await p.click(T('abrir-compartilhar'));
  await p.waitForSelector(T('titulo-membros'), { timeout: 20_000 });
};
const fecharCompartilhar = (p: Page) => p.click(`${T('compartilhar')} ${T('fechar')}`);

/** Cria o convite na janela já aberta e devolve o link. */
async function convidar(p: Page, papel: string): Promise<string> {
  await p.selectOption(T('convite-papel'), papel);
  const antes = (await p.$(T('convite-link'))) ? await p.inputValue(T('convite-link')) : '';
  await p.click(T('convite-criar'));
  await p.waitForFunction((a) => ((document.querySelector('[data-teste="convite-link"]') as HTMLInputElement | null)?.value ?? '') !== a, antes, { timeout: 45_000 });
  return p.inputValue(T('convite-link'));
}

/** Aceita o convite; devolve o que a tela disse antes. */
async function aceitar(p: Page, link: string): Promise<string> {
  await p.goto('about:blank');
  await p.goto(link, { waitUntil: 'load' });
  await p.waitForSelector(T('convite-aceitar'), { timeout: 45_000 });
  const resumo = await texto(p, T('tela-convite'));
  await p.click(T('convite-aceitar'));
  await p.waitForSelector(T('tela-historia'), { timeout: 60_000 });
  return resumo;
}

const ARVORE = `[...document.querySelectorAll('[data-teste="arvore"] .linha-capitulo h2')].map((e) => e.textContent).join('|')`;
const arvoreFica = (p: Page, esperada: string, ms?: number) => vira(p, `${ARVORE} === ${JSON.stringify(esperada)}`, ms);
const linhaDoCap = (n: number) => `${T('compartilhar-capitulos')} li:nth-child(${n})`;
/** Os erros de quem mexe em Compartilhar aparecem na janela: sem isto, o roteiro só diria que o tempo acabou. */
const erroNaJanela = async (p: Page) => ((await p.$(T('compartilhar-erro'))) ? texto(p, T('compartilhar-erro')) : '');

let ana!: Page;
let davi!: Page;
let caio!: Page;
let edu!: Page;
try {
  [ana, davi, caio, edu] = (await Promise.all(QUEM.map(entrar))) as [Page, Page, Page, Page];

  // ---------- 1. o administrador, e quem ele convida ----------
  await ana.click(T('nova-historia'));
  await ana.waitForSelector(T('novo-capitulo'), { timeout: 30_000 });
  for (let i = 1; i <= 3; i++) {
    await ana.click(T('novo-capitulo'));
    await ana.waitForFunction((n) => document.querySelectorAll('[data-teste="linha-capitulo"]').length === n, i);
  }
  await abrirCompartilhar(ana);
  await ana.selectOption(T('convite-papel'), 'admin');
  conferir((await ana.$(T('convite-escopo-todos'))) === null, 'convidar um administrador não pergunta capítulos: ele tem a história toda');
  await prints(ana, 'convidar-administrador', T('convite-criar'));
  const paraDavi = await aceitar(davi, await convidar(ana, 'admin'));
  conferir(/Ana Autora convidou você .*Administrador/.test(paraDavi) && paraDavi.includes('A história toda'), `o convite do Davi diz o papel e o acesso ("${paraDavi}")`);
  await davi.waitForSelector(T('novo-capitulo'), { timeout: 45_000 });
  await abrirCompartilhar(davi);
  await davi.waitForSelector(T('convite-papel'), { timeout: 30_000 });
  const papeis = await davi.$$eval(`${T('convite-papel')} option`, (l) => l.map((o) => (o as HTMLOptionElement).value).join(','));
  conferir(papeis === 'leitor,comentador,escritor', `o administrador convida, mas não faz outro administrador (${papeis})`);
  conferir((await davi.$(T('membro-tirar'))) === null && (await davi.$(T('compartilhar-sair'))) !== null, 'o administrador não mexe na autora nem nele mesmo, e pode sair');
  await davi.selectOption(T('convite-papel'), 'comentador');
  await prints(davi, 'administrador-convida', T('convite-criar'));
  const linkCaio = await convidar(davi, 'comentador');
  const linkEdu = await convidar(davi, 'comentador');
  const paraCaio = await aceitar(caio, linkCaio);
  conferir(paraCaio.includes('Um administrador convidou você para a história de Ana Autora') && paraCaio.includes('também os que vierem'), `o convite do Caio diz quem convidou ("${paraCaio}")`);
  await aceitar(edu, linkEdu);
  conferir(await arvoreFica(caio, 'Capítulo 1|Capítulo 2|Capítulo 3'), 'o Caio, convidado pelo administrador, vê os três capítulos');
  await fecharCompartilhar(davi);

  // ---------- 2. os nomes entre comentadores ----------
  await abrirCompartilhar(caio);
  const listaDoCaio = await texto(caio, T('compartilhar-membros'));
  conferir(listaDoCaio.includes('Ana Autora') && listaDoCaio.includes('Davi Administrador') && !listaDoCaio.includes('Edu') && !listaDoCaio.includes('capítulos'), `o Caio vê só nomes e papéis, sem o Edu ("${listaDoCaio}")`);
  conferir((await caio.$(T('compartilhar-convidar'))) === null && (await caio.$(T('compartilhar-capitulos'))) === null, 'o comentador não vê convites nem capítulos fechados em Compartilhar');
  await prints(caio, 'membros-comentador');
  await fecharCompartilhar(caio);
  await edu.click(T('abrir-conversa'));
  await edu.fill(T('conversa-texto'), 'Gostei do começo.');
  await edu.click(T('conversa-enviar'));
  await edu.waitForSelector(T('conversa-msg'), { timeout: 20_000 });
  await edu.keyboard.press('Escape');
  for (const [p, nome, quem] of [[caio, 'Comentador', 'o Caio'], [ana, 'Edu Prado', 'a Ana']] as const) {
    if (p === ana) await fecharCompartilhar(ana);
    await p.click(T('abrir-conversa'));
    await p.waitForSelector(T('conversa-msg'), { timeout: 45_000 });
    const cracha = await texto(p, `${T('conversa-msg')} .cracha`);
    conferir(cracha === nome, `na conversa, ${quem} vê o Edu como "${cracha}"`);
    if (p === caio) await prints(caio, 'conversa-comentador');
    await p.keyboard.press('Escape');
  }
  const naPresenca = await vira(caio, `(document.querySelector('[data-teste="presenca-historia"]')?.textContent ?? '').includes('Comentador')`, 30_000);
  conferir(naPresenca && !(await texto(caio, T('tela-historia'))).includes('Edu'), 'na presença, o Caio vê "Comentador", e o nome do Edu não aparece em lugar nenhum da tela');
  await caio.click(T('abrir-alteracoes'));
  await caio.waitForSelector(T('alteracao-item'), { timeout: 20_000 });
  const alteracoes = await texto(caio, T('gaveta-alteracoes'));
  conferir(alteracoes.includes('Comentador') && !alteracoes.includes('Edu'), 'nas Alterações, o Edu é "Comentador"');
  await caio.keyboard.press('Escape');

  // ---------- 3. fechar, esconder e reabrir ----------
  await abrirCompartilhar(davi);
  await davi.click(`${linhaDoCap(2)} ${T('capitulo-fechar')}`);
  await davi.waitForSelector(T('fechar-escolha'));
  await prints(davi, 'fechar-capitulo', T('fechar-gravar'));
  await davi.check(T('fechar-linha'));
  await davi.click(T('fechar-gravar'));
  conferir(await arvoreFica(caio, 'Capítulo 1|Capítulo fechado|Capítulo 3'), `o Davi fecha com a linha: o Caio vê "Capítulo fechado" no lugar, sem o título (${await caio.evaluate(ARVORE)}; ${await erroNaJanela(davi)})`);
  await caio.focus(`${T('arvore')} .linha`);
  await caio.keyboard.press('ArrowDown');
  conferir((await caio.evaluate(() => document.activeElement?.getAttribute('data-teste'))) === 'linha-capitulo-fechado', 'as setas passam pela linha do capítulo fechado');
  await prints(caio, 'arvore-capitulo-fechado');

  await abrirCompartilhar(ana);
  await ana.click(`${linhaDoCap(2)} ${T('capitulo-aos-outros')}`);
  conferir(await ana.isChecked(T('fechar-linha')), 'a escolha aberta mostra como o capítulo está');
  // a internet que cai depois de a lista mudar: só a lista passa, os documentos não
  semRede = true;
  await ana.route(/\/api\/v1\/docs\/(?!membros|convite)/, (r) => (r.request().method() === 'POST' ? r.abort() : r.continue()));
  await ana.check(T('fechar-nada'));
  await ana.click(T('fechar-gravar'));
  const deuErro = await vira(ana, `(document.querySelector('[data-teste="compartilhar-erro"]')?.textContent ?? '') !== ''`, 60_000);
  const frase = deuErro ? await erroNaJanela(ana) : '';
  conferir(frase.includes('ficou fechado') && frase.includes('grave de novo'), `sem rede ao esconder, a tela diz o que ficou e o que fazer ("${frase}")`);
  await prints(ana, 'esconder-sem-rede', linhaDoCap(2));
  await ana.unroute(/\/api\/v1\/docs\/(?!membros|convite)/);
  semRede = false;
  await ana.click(`${linhaDoCap(2)} ${T('capitulo-aos-outros')}`);
  await ana.check(T('fechar-nada'));
  await ana.click(T('fechar-gravar'));
  conferir(await arvoreFica(caio, 'Capítulo 1|Capítulo 3', 60_000), `de novo com internet, a linha some para o Caio (${await caio.evaluate(ARVORE)}; ${await erroNaJanela(ana)})`);
  conferir(await arvoreFica(davi, 'Capítulo 1|Capítulo 2|Capítulo 3'), 'o administrador continua vendo o capítulo escondido');
  await ana.click(`${linhaDoCap(2)} ${T('capitulo-fechar')}`);
  conferir(await arvoreFica(caio, 'Capítulo 1|Capítulo 2|Capítulo 3', 60_000), 'aberto de novo, o capítulo volta para o Caio, no lugar');
  await prints(ana, 'compartilhar-autora');
  await fecharCompartilhar(ana);

  // ---------- 4. o capítulo que veio depois ----------
  await ana.click(T('novo-capitulo'));
  conferir(await arvoreFica(caio, 'Capítulo 1|Capítulo 2|Capítulo 3|Capítulo 4'), 'o capítulo novo chega sozinho a quem tem "Todos, também os que vierem"');
  conferir((await ana.$(T('confirmar-sim'))) === null, 'e a autora não precisa liberar');

  // ---------- 5. o Editor de antes da B7 ----------
  // a tela de agora não oferece mais o papel: neste navegador, só enquanto o convite é feito, a lista de papéis volta a tê-lo
  await ana.route('**/src/papeis.ts*', async (r) => {
    const resp = await r.fetch();
    await r.fulfill({ response: resp, body: (await resp.text()).replace('"admin"', '"editor"') });
  });
  await ana.goto(`${BASE}app`, { waitUntil: 'load' });
  await ana.click(T('nova-historia'), { timeout: 60_000 });
  await ana.waitForSelector(T('novo-capitulo'), { timeout: 30_000 });
  await ana.click(T('novo-capitulo'));
  await ana.waitForSelector(T('linha-capitulo'));
  const urlDois = ana.url();
  await abrirCompartilhar(ana);
  await ana.selectOption(T('convite-papel'), 'editor');
  // como a tela de antes: a lista dos capítulos, sem o "também os que vierem", que a lista com um editor não aceita
  await ana.check(T('convite-escopo-escolhidos'));
  await ana.check(T('convite-cap'));
  await ana.check(T('convite-plan'));
  const linkEditor = await convidar(ana, 'editor');
  await aceitar(edu, linkEditor);
  await arvoreFica(edu, 'Capítulo 1');
  conferir((await edu.$(T('novo-capitulo'))) === null, 'o Editor de antes não cria mais capítulos');
  await ana.unroute('**/src/papeis.ts*');
  await ana.goto(urlDois, { waitUntil: 'load' });
  await ana.waitForSelector(T('historia-era-editor'), { timeout: 45_000 });
  await prints(ana, 'era-editor-historia');
  await ana.click(T('era-editor-abrir'));
  await ana.waitForSelector(T('membro-era-editor'), { timeout: 20_000 });
  conferir((await texto(ana, T('membro-era-editor'))).startsWith('Edu Prado'), 'Compartilhar explica à autora o que mudou para o Edu');
  await prints(ana, 'era-editor-compartilhar', T('era-editor-admin'));
  await ana.click(T('era-editor-admin'));
  conferir(await vira(ana, `!document.querySelector('[data-teste="membro-era-editor"], [data-teste="historia-era-editor"]')`), `"Fazer administrador" resolve, e os dois avisos somem (${await erroNaJanela(ana)})`);
  await edu.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  conferir(await vira(edu, `Boolean(document.querySelector('[data-teste="novo-capitulo"]'))`), 'administrador, o Edu volta a criar capítulos');
} catch (e) {
  console.error('FALHA NO ROTEIRO:', e);
  for (const [q, p] of [['ana', ana], ['davi', davi], ['caio', caio], ['edu', edu]] as const) await p?.screenshot({ path: `${saida}/falha-${q}.png` }).catch(() => undefined);
  ok = false;
}

await nav.close();
for (const e of erros) console.log(`  erro: ${e}`);
conferir(erros.length === 0, 'nenhum erro no console nem rolagem lateral');
console.log(`O administrador (B7-4): ${ok ? 'tudo certo.' : 'algo falhou.'}`);
process.exit(ok ? 0 : 1);
