// SPDX-License-Identifier: MPL-2.0
/**
 * ROTEIRO COMPLETO DE 2 NAVEGADORES REAIS (X9-3 + X9-4; `docs/writer/PLANO.md` §15.9 #4):
 * Confere colaboração ponta-a-ponta contra a ponte local (`ekfrase_dev`):
 * 1. Zera duas contas (`perfil@exemplo.local` = Dono A e `outra@exemplo.local` = Colaborador B).
 * 2. A cria história com 2 capítulos ("Capítulo Aberto" com Cena 1, "Capítulo Fechado Secreto" com Cena 2),
 *    abre Compartilhar, fecha Cap 2, cria convite de coautor restrito a Cap 1 e copia o link.
 * 3. B abre `/writer/app/convite#...`: verifica `#` limpo da URL e salvo só na `sessionStorage`, aceita.
 * 4. Confere ocultação total de Cap 2 e contagem de palavras só dos capítulos visíveis na História e Estante.
 * 5. A e B na Cena 1: texto ao vivo, presença na árvore e cursores remotos R2e B4 (zero atributo `style`).
 * 6. A rebaixa B para `comentador` só pelo teclado (`percorrerPapelPeloTeclado` do `tests/teclado.spec.ts`: as setas não
 *    assinam, "Salvar papel" assina uma entrada só, o foco volta ao papel; RA-4/M3): B usa seleção por teclado (`Shift+ArrowRight`), confere `.menu-selecao`
 *    só com Comentar/Sugerir, cria comentário (`Alt+C`) e sugestão (`Alt+S`); A insere parágrafo no topo e
 *    confere que as âncoras `Y.RelativePosition` acompanharam; A responde e resolve o comentário, aceita a
 *    sugestão (conferindo versão no Histórico), confirma sugestão com trecho alterado e vê aviso quando o
 *    trecho original foi apagado.
 * 7. B envia mensagem na Conversa; A vê contador de não lidas, lê, responde e zera no aparelho; B abre
 *    Alterações (30 min, sem vazar Cap 2).
 * 8. A rebaixa B para `leitor`: B vê apenas texto limpo (zero destaques, zero botões/gavetas de comentários
 *    e conversa, zero contadores na árvore, `aria-readonly="true"` navegável por teclado).
 * 9. A cria 2ª história, B usa "Entrar com convite", A tira B (`Tirar`, só pelo teclado com as outras ações do Compartilhar:
 *    `percorrerAcoesDoCompartilhar`, o foco depois de cada uma, RA-4/B4) e B usa "Sair da história".
 *
 *
 * W4 (19/12/2026, `docs/writer/PLANO.md` §16.4): o mesmo roteiro serve às duas folhas. Por padrão as cenas nascem ricas (o
 * `?rico=1` do `npm run writer`) e tudo acima acontece na folha rica (o só leitura navegável, os cursores com
 * `formato: 2`, os destaques no `rico`); `--formato=1` abre com `?rico=0` e confere a folha de antes. O texto e a seleção
 * são lidos pelo DOM (sem o CodeMirror), menos o cursor e a etiqueta dos outros.
 *
 *   node scripts/abrir.ts writer --sem-abrir
 *   node apps/writer/conferir/colaboracao.ts <pasta-dos-prints> [--formato=1]
 *
 * A outra parte, do administrador (B7-4), é o `administrador.ts`, com outras quatro contas: os dois rodam ao mesmo tempo.
 */
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync } from 'node:fs';
import { chromium, type BrowserContext, type Page } from 'playwright';
import { percorrerAcoesDoCompartilhar, percorrerPapelPeloTeclado } from '../../../tests/teclado.spec.ts';

const BASE = 'http://127.0.0.1:5350/writer/';
const saida = process.argv[2] ?? 'prints-x9-4';
const contaA = process.argv.find((a) => a.startsWith('--a='))?.slice(4) ?? 'perfil@exemplo.local';
const contaB = process.argv.find((a) => a.startsWith('--b='))?.slice(4) ?? 'outra@exemplo.local';
/** A folha das cenas novas: 2, a rica (W4); 1, a de antes. */
const FORMATO = process.argv.includes('--formato=1') ? 1 : 2;
/** O texto da cena, nas duas folhas. */
const EDITOR = '[data-teste="tela-escrever"] [data-teste="editor"]';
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
  // a folha das cenas novas (o `rico-ligado.ts` lembra a escolha neste navegador)
  await p.goto(`${BASE}app?rico=${FORMATO === 2 ? 1 : 0}`, { waitUntil: 'load', timeout: 120_000 });
  await p.waitForSelector('[data-teste="tela-estante"]', { timeout: 120_000 });
  return p;
}

async function prints(p: Page, nome: string, antes?: () => Promise<void>): Promise<void> {
  for (const [rotulo, w, h] of [['celular', 360, 780], ['pc', 1280, 860]] as const) {
    for (const tema of ['light', 'dark'] as const) {
      await p.setViewportSize({ width: w, height: h });
      await p.emulateMedia({ colorScheme: tema });
      await p.waitForTimeout(450);
      await antes?.();
      const lateral = await p.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      if (lateral > 0) erros.push(`${nome} ${rotulo} ${tema}: rolagem lateral de ${lateral}px`);
      await p.screenshot({ path: `${saida}/${nome}-${rotulo}-${tema === 'light' ? 'claro' : 'escuro'}.png` });
    }
  }
  await p.setViewportSize({ width: 1280, height: 860 });
  await p.emulateMedia({ colorScheme: 'light' });
}

/**
 * O texto da folha, nas duas: o do CodeMirror (a folha de antes) ou os blocos da folha rica um por linha, sem o cursor e a
 * etiqueta dos outros (que moram no meio do texto, como enfeite).
 */
function lerFolha(): string {
  const el = document.querySelector('[data-teste="tela-escrever"] [data-teste="editor"]') as (HTMLElement & { cmTile?: { root?: { view?: { state: { doc: { toString(): string } } } } } }) | null;
  if (!el) return '';
  const cm = el.cmTile?.root?.view?.state.doc.toString();
  if (cm !== undefined) return cm;
  const copia = el.cloneNode(true) as HTMLElement;
  for (const w of copia.querySelectorAll('[data-teste="cursor-remoto"]')) w.remove();
  return [...copia.children].map((b) => b.textContent ?? '').join('\n');
}

const textoDaFolha = (p: Page) => p.evaluate(lerFolha);

async function esperarNaFolha(p: Page, trecho: string, ms = 60_000): Promise<boolean> {
  try {
    await p.waitForFunction(`(${lerFolha.toString()})().includes(${JSON.stringify(trecho)})`, undefined, { timeout: ms, polling: 400 });
    return true;
  } catch {
    return false;
  }
}

async function mostrarTopo(p: Page): Promise<void> {
  const escondido = await p.$('[data-teste="folha-topo"].escondido');
  if (escondido) {
    await p.keyboard.press('Escape');
    await p.waitForSelector('[data-teste="folha-topo"]:not(.escondido)', { timeout: 5000 });
  }
}

async function selecionarNoEditor(p: Page, alvo: string, vez = 1): Promise<void> {
  const okSel = await p.evaluate((t) => {
    const el = document.querySelector('[data-teste="tela-escrever"] [data-teste="editor"]') as (HTMLElement & { cmTile?: { root?: { view?: { state: { doc: { toString(): string } }; dispatch(tr: unknown): void; focus(): void } } } }) | null;
    if (!el) return false;
    const view = el.cmTile?.root?.view;
    if (view) {
      const txt = view.state.doc.toString();
      const i = txt.indexOf(t);
      if (i < 0) return false;
      view.focus();
      view.dispatch({ selection: { anchor: i, head: i + t.length } });
      return true;
    }
    // a folha rica: a seleção pelo DOM (o ProseMirror a lê), bloco a bloco, sem o cursor dos outros
    el.focus();
    for (const bloco of el.children) {
      const nos: Text[] = [];
      const andar = document.createTreeWalker(bloco, NodeFilter.SHOW_TEXT);
      for (let n = andar.nextNode(); n; n = andar.nextNode()) if (!n.parentElement?.closest('[data-teste="cursor-remoto"]')) nos.push(n as Text);
      const junto = nos.map((n) => n.data).join('');
      const i = junto.indexOf(t);
      if (i < 0) continue;
      const onde = (alvoPos: number): [Text, number] => {
        let resto = alvoPos;
        for (const n of nos) {
          if (resto <= n.data.length) return [n, resto];
          resto -= n.data.length;
        }
        const ultimo = nos[nos.length - 1]!;
        return [ultimo, ultimo.data.length];
      };
      const [a, oa] = onde(i);
      const [b, ob] = onde(i + t.length);
      getSelection()?.setBaseAndExtent(a, oa, b, ob);
      return true;
    }
    return false;
  }, alvo);
  if (!okSel) throw new Error(`Trecho "${alvo}" não encontrado no editor`);
  // o ProseMirror lê a seleção do DOM no `selectionchange`
  await p.waitForTimeout(150);
  // um destaque ou cursor de outra pessoa que chega nesse instante redesenha a folha com a seleção de antes: de novo
  if (vez < 5 && (await p.evaluate(() => getSelection()?.toString())) !== alvo) await selecionarNoEditor(p, alvo, vez + 1);
}

async function selecionarPorTeclado(p: Page, alvo: string): Promise<void> {
  const txt = await textoDaFolha(p);
  const idx = txt.indexOf(alvo);
  if (idx < 0) throw new Error(`Trecho "${alvo}" não encontrado para seleção por teclado`);
  await p.click('[data-teste="editor"]');
  // posiciona no começo do documento
  await p.keyboard.press('Control+Home');
  for (let i = 0; i < idx; i++) await p.keyboard.press('ArrowRight');
  for (let i = 0; i < alvo.length; i++) await p.keyboard.press('Shift+ArrowRight');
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

  // Renomear história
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
  await a.waitForSelector(EDITOR, { timeout: 30_000 });
  await a.click(EDITOR);
  await a.keyboard.type('Segredo absoluto do capitulo dois.', { delay: 10 });
  await a.waitForTimeout(700);

  await a.goto(`${BASE}app/escrever/${cena1Id}`, { waitUntil: 'load' });
  await a.waitForSelector(EDITOR, { timeout: 30_000 });
  await a.click(EDITOR);
  await a.keyboard.type('Texto inicial aberto.', { delay: 10 });
  await a.waitForTimeout(700);

  // Voltar à história, abrir Compartilhar, fechar Cap 2 e convidar B (coautor) só para Cap 1
  await a.goto(urlHistoriaA, { waitUntil: 'load' });
  await a.waitForSelector('[data-teste="abrir-compartilhar"]', { timeout: 30_000 });
  await a.click('[data-teste="abrir-compartilhar"]');
  await a.waitForSelector('[data-teste="compartilhar"]', { timeout: 15_000 });

  await a.locator('[data-teste="compartilhar-capitulos"] li').nth(1).locator('[data-teste="capitulo-fechar"]').click();
  conferir(await a.isChecked('[data-teste="fechar-nada"]'), 'ao fechar, vem marcado que quem não tem acesso não vê nada (B7)');
  await a.click('[data-teste="fechar-gravar"]');
  await a.waitForSelector('[data-teste="compartilhar-capitulos"] li:nth-child(2) [data-teste="capitulo-aos-outros"]:not([disabled])', { timeout: 30_000 });

  await a.selectOption('[data-teste="convite-papel"]', 'escritor');
  await a.click('[data-teste="convite-escopo-escolhidos"]');
  await a.locator('[data-teste="convite-cap"]').first().check();
  await a.click('[data-teste="convite-criar"]');
  await a.waitForSelector('[data-teste="convite-link"]', { timeout: 30_000 });
  const linkConvite1 = await a.inputValue('[data-teste="convite-link"]');
  conferir(linkConvite1.includes('/writer/app/convite#2~'), 'A gerou o link de convite v2 com #');
  await prints(a, 'compartilhar');
  // RA-4/B3: o código para colar, à vista (no fim da janela)
  await prints(a, 'convite-codigo', () => a.locator('[data-teste="convite-copiar-codigo"]').scrollIntoViewIfNeeded());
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
  conferir(Boolean(seloB && seloB.includes('Coautor')), `Estante de B mostra selo "${seloB}"`);
  conferir((textoEstanteB ?? '').includes('3 palavras'), 'Estante de B conta apenas palavras dos capítulos visíveis');
  await prints(b, 'estante-compartilhada');

  // ---------- 3. A e B na mesma cena: cursores remotos seguros (R2e B4) + presença na árvore ----------

  await b.goto(`${BASE}app/escrever/${cena1Id}`, { waitUntil: 'load' });
  await b.waitForSelector(EDITOR, { timeout: 30_000 });
  await b.waitForFunction((t) => (document.querySelector('[data-teste="tela-escrever"] [data-teste="editor"]')?.textContent ?? '').includes(t), 'Texto inicial aberto.', { timeout: 45_000 });
  const folhaDeB = await b.getAttribute(EDITOR, 'class');
  conferir(FORMATO === 2 ? (folhaDeB ?? '').includes('fl-rico') : (folhaDeB ?? '').includes('cm-content'), `B abriu a Cena 1 na folha ${FORMATO === 2 ? 'rica (W4)' : 'de antes'}`);

  await a.goto(urlHistoriaA, { waitUntil: 'load' });
  await a.waitForSelector('[data-teste="presenca-cena"]', { timeout: 30_000 });
  const presencaArvoreA = await a.textContent('[data-teste="presenca-cena"]');
  conferir(Boolean(presencaArvoreA?.trim()), `Árvore de A mostra quem está na Cena 1 ("${presencaArvoreA?.trim()}")`);

  await a.goto(`${BASE}app/escrever/${cena1Id}`, { waitUntil: 'load' });
  await a.waitForSelector(EDITOR, { timeout: 30_000 });

  await a.click(EDITOR);
  await a.keyboard.press('End');
  await a.keyboard.type(' Nova frase de A.', { delay: 10 });
  conferir(await esperarNaFolha(b, 'Nova frase de A.', 45_000), 'Texto digitado por A chegou ao vivo na folha de B');

  await b.click(EDITOR);
  await b.keyboard.press('Home');
  for (let i = 0; i < 5; i++) await b.keyboard.press('Shift+ArrowRight');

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

  // ---------- 4. X9-4: Comentador + .menu-selecao + Alt+C / Alt+S + Y.RelativePosition + aceitar/confirmar/apagado ----------

  await a.goto(urlHistoriaA, { waitUntil: 'load' });
  await a.waitForSelector('[data-teste="abrir-compartilhar"]', { timeout: 30_000 });
  await a.click('[data-teste="abrir-compartilhar"]');
  await a.waitForSelector('[data-teste="membro-papel"]', { timeout: 15_000 });
  // RA-4/M3: de coautor a comentador só pelo teclado (passando pelo administrador), uma entrada `papel` só, o foco de volta no papel
  const papelPeloTeclado = await percorrerPapelPeloTeclado(a, 'comentador', (l) => console.log(`  ${l}`));
  conferir(papelPeloTeclado.falhas.length === 0, `Papel pelo teclado (RA-4/M3): ${papelPeloTeclado.passos} passos, ${papelPeloTeclado.falhas.length} falhas`);
  await a.click('[data-teste="compartilhar"] [data-teste="fechar"]');

  await b.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await b.waitForSelector('[data-teste="faixa-leitura"]', { timeout: 30_000 });
  // o papel chega aos poucos (a faixa pode aparecer antes do papel novo): espera o só leitura no editor e a faixa do comentador
  await b.waitForFunction(() => document.querySelector('[data-teste="tela-escrever"] [data-teste="editor"]')?.getAttribute('aria-readonly') === 'true' && /coment/.test(document.querySelector('[data-teste="faixa-leitura"]')?.textContent ?? ''), undefined, { timeout: 15_000 }).catch(() => undefined);
  const faixaComentador = (await b.textContent('[data-teste="faixa-leitura"]')) ?? '';
  const leituraComentador = await b.getAttribute('[data-teste="editor"]', 'aria-readonly');
  conferir(/coment/.test(faixaComentador) && leituraComentador === 'true', `Comentador entra em só leitura com seleção por teclado liberada (faixa "${faixaComentador.trim()}", aria-readonly="${leituraComentador}")`);

  // B seleciona "inicial" pelo teclado (Shift+Setas) e confere .menu-selecao só com Comentar/Sugerir
  await selecionarPorTeclado(b, 'inicial');
  await b.waitForSelector('[data-teste="menu-selecao"]', { timeout: 10_000 });
  const botoesMenuComentador = await b.$$eval('[data-teste="menu-selecao"] button', (els) => els.map((e) => e.getAttribute('data-teste') ?? e.textContent?.trim()));
  conferir(
    botoesMenuComentador.length === 2 && botoesMenuComentador.includes('selecao-comentar') && botoesMenuComentador.includes('selecao-sugerir'),
    `.menu-selecao do comentador exibe apenas Comentar e Sugerir (${botoesMenuComentador.join(', ')})`,
  );

  // Alt+C abre GavetaComentarios para comentar "inicial"
  await b.keyboard.press('Alt+c');
  await b.waitForSelector('[data-teste="gaveta-comentarios"]', { timeout: 10_000 });
  await b.fill('[data-teste="comentario-texto"]', 'Conferir adjetivo');
  await b.click('[data-teste="comentario-enviar"]');
  await b.waitForSelector('[data-teste="destaque-comentario"]', { timeout: 20_000 });
  await b.keyboard.press('Escape');
  await b.waitForSelector('[data-teste="gaveta-comentarios"]', { state: 'detached', timeout: 10_000 });

  // B seleciona "aberto" pelo teclado e aperta Alt+S para sugerir "luminoso"
  await selecionarPorTeclado(b, 'aberto');
  await b.keyboard.press('Alt+s');
  await b.waitForSelector('[data-teste="comentario-sugestao"]', { timeout: 10_000 });
  await b.fill('[data-teste="comentario-sugestao"]', 'luminoso');
  await b.fill('[data-teste="comentario-texto"]', 'Mais poético');
  await b.click('[data-teste="comentario-enviar"]');
  await b.waitForSelector('[data-teste="destaque-sugestao"]', { timeout: 20_000 });
  await b.keyboard.press('Escape');
  await b.waitForSelector('[data-teste="gaveta-comentarios"]', { state: 'detached', timeout: 10_000 });

  // A abre Cena 1, recebe os dois destaques e insere parágrafo no topo: âncoras acompanham!
  await a.goto(`${BASE}app/escrever/${cena1Id}`, { waitUntil: 'load' });
  await a.waitForSelector('[data-teste="destaque-comentario"]', { timeout: 30_000 });
  await a.waitForSelector('[data-teste="destaque-sugestao"]', { timeout: 30_000 });

  await a.click('[data-teste="editor"]');
  await a.keyboard.press('Control+Home');
  await a.keyboard.type('Parágrafo inicial.\n\n', { delay: 10 });
  await a.waitForTimeout(500);

  const destaquesA = await a.evaluate(() => ({
    com: [...document.querySelectorAll('[data-teste="destaque-comentario"]')].map((e) => e.textContent).join(''),
    sug: [...document.querySelectorAll('[data-teste="destaque-sugestao"]')].map((e) => e.textContent).join(''),
  }));
  conferir(destaquesA.com === 'inicial' && destaquesA.sug === 'aberto', `Âncoras Y.RelativePosition acompanharam edição acima (${destaquesA.com} / ${destaquesA.sug})`);

  // A abre GavetaComentarios, tira prints, responde, resolve comentário e aceita sugestão
  await mostrarTopo(a);
  await a.click('[data-teste="folha-comentarios"]');
  await a.waitForSelector('[data-teste="gaveta-comentarios"]', { timeout: 10_000 });
  await prints(a, 'folha-comentarios');

  await a.locator('[data-teste="fio-comentario"]').first().locator('[data-teste="fio-responder-texto"]').fill('Boa observação!');
  await a.locator('[data-teste="fio-comentario"]').first().locator('[data-teste="fio-responder-enviar"]').click();
  await a.waitForSelector('[data-teste="fio-resposta"]', { timeout: 10_000 });
  await a.locator('[data-teste="fio-comentario"]').first().locator('[data-teste="fio-resolver"]').click();
  await a.waitForFunction(() => document.querySelectorAll('[data-teste="fio-comentario"]').length === 1, undefined, { timeout: 10_000 });

  // Aceita a sugestão "aberto" -> "luminoso"
  await a.locator('[data-teste="fio-comentario"]').first().locator('[data-teste="fio-aceitar"]').click();
  await a.waitForFunction(() => document.querySelectorAll('[data-teste="fio-comentario"]').length === 0, undefined, { timeout: 10_000 });
  await a.keyboard.press('Escape');
  await a.waitForSelector('[data-teste="gaveta-comentarios"]', { state: 'detached', timeout: 10_000 });
  conferir(await esperarNaFolha(b, 'Texto inicial luminoso.', 45_000), 'Sugestão aceita por A chegou ao vivo na folha de B');

  // Confere que a resposta de A chegou em B (na aba Resolvidos)
  await mostrarTopo(b);
  await b.click('[data-teste="folha-comentarios"]');
  await b.waitForSelector('[data-teste="comentarios-filtro-resolvidos"]', { timeout: 10_000 });
  await b.click('[data-teste="comentarios-filtro-resolvidos"]');
  await b.waitForSelector('[data-teste="fio-resposta"]', { timeout: 20_000 });
  const respB = await b.textContent('[data-teste="fio-resposta"]');
  conferir(Boolean(respB?.includes('Boa observação!')), 'Resposta de A ao comentário chegou ao vivo em B');
  await b.keyboard.press('Escape');

  // Confere histórico salvo antes de aceitar a sugestão
  await a.goto(`${BASE}app/historico/${cena1Id}`, { waitUntil: 'load' });
  await a.waitForSelector('[data-teste="versao"]', { timeout: 20_000 });
  const qtdVersoes = await a.$$eval('[data-teste="versao"]', (els) => els.length);
  conferir(qtdVersoes >= 1, `Histórico da cena salvou versão antes de aceitar sugestão (${qtdVersoes})`);

  // Confirmação quando o trecho mudou + aviso quando trecho foi apagado
  await a.goto(`${BASE}app/escrever/${cena1Id}`, { waitUntil: 'load' });
  await a.waitForSelector('[data-teste="editor"]', { timeout: 30_000 });

  await selecionarNoEditor(b, 'frase');
  await b.keyboard.press('Alt+s');
  await b.waitForSelector('[data-teste="comentario-sugestao"]', { timeout: 10_000 });
  await b.fill('[data-teste="comentario-sugestao"]', 'sentença');
  await b.click('[data-teste="comentario-enviar"]');
  await b.waitForSelector('[data-teste="comentario-novo-form"]', { state: 'detached', timeout: 10_000 });
  await b.keyboard.press('Escape');
  await b.waitForSelector('[data-teste="gaveta-comentarios"]', { state: 'detached', timeout: 10_000 });

  await a.waitForSelector('[data-teste="destaque-sugestao"]', { timeout: 30_000 });
  await selecionarNoEditor(a, 'frase');
  await a.keyboard.type('linha', { delay: 10 });
  await a.waitForTimeout(500);

  await mostrarTopo(a);
  await a.click('[data-teste="folha-comentarios"]');
  await a.waitForSelector('[data-teste="fio-aceitar"]', { timeout: 10_000 });
  await a.click('[data-teste="fio-aceitar"]');
  await a.waitForSelector('[data-teste="confirmar-sugestao-mudou"]', { timeout: 10_000 });
  const confMudouTxt = (await a.textContent('[data-teste="confirmar-sugestao-mudou"]')) ?? '';
  conferir(confMudouTxt.includes('frase') && confMudouTxt.includes('linha') && confMudouTxt.includes('sentença'), 'Confirmação de sugestão alterada mostra Original / Atual / Sugerido');
  await a.click('[data-teste="sugestao-forcar"]');
  conferir(await esperarNaFolha(a, 'Nova sentença de A.', 15_000), 'Aplicar mesmo assim aplicou a sugestão sobre o trecho alterado');
  await a.keyboard.press('Escape');
  await a.waitForSelector('[data-teste="gaveta-comentarios"]', { state: 'detached', timeout: 10_000 });

  // Trecho apagado: B comenta "luminoso", A apaga "luminoso" -> gaveta mostra aviso
  await selecionarNoEditor(b, 'luminoso');
  await b.keyboard.press('Alt+c');
  await b.waitForSelector('[data-teste="comentario-texto"]', { timeout: 10_000 });
  await b.fill('[data-teste="comentario-texto"]', 'Vai ser apagado');
  await b.click('[data-teste="comentario-enviar"]');
  await b.waitForSelector('[data-teste="comentario-novo-form"]', { state: 'detached', timeout: 10_000 });
  await b.keyboard.press('Escape');
  await b.waitForSelector('[data-teste="gaveta-comentarios"]', { state: 'detached', timeout: 10_000 });

  await a.waitForSelector('[data-teste="destaque-comentario"]', { timeout: 30_000 });
  await selecionarNoEditor(a, 'luminoso');
  await a.keyboard.press('Backspace');
  await a.waitForTimeout(500);

  await mostrarTopo(a);
  await a.click('[data-teste="folha-comentarios"]');
  await a.waitForSelector('[data-teste="fio-aviso-apagado"]', { timeout: 15_000 });
  conferir(true, 'GavetaComentarios exibe aviso quando o trecho comentado foi apagado');
  await a.keyboard.press('Escape');
  await a.waitForSelector('[data-teste="gaveta-comentarios"]', { state: 'detached', timeout: 10_000 });

  // ---------- 5. Conversa dos autores (ao vivo + não lidas no aparelho) + Alterações ----------

  await mostrarTopo(b);
  await b.click('[data-teste="folha-conversa"]');
  await b.waitForSelector('[data-teste="conversa-texto"]', { timeout: 10_000 });
  await b.fill('[data-teste="conversa-texto"]', 'Revisão do capítulo 1 concluída!');
  await b.click('[data-teste="conversa-enviar"]');
  await b.waitForSelector('[data-teste="conversa-msg"]', { timeout: 15_000 });
  await b.keyboard.press('Escape');
  await b.waitForSelector('[data-teste="gaveta-conversa"]', { state: 'detached', timeout: 10_000 });

  await mostrarTopo(a);
  await a.waitForSelector('[data-teste="conversa-nao-lidas"]', { timeout: 30_000 });
  const naoLidasA = (await a.textContent('[data-teste="conversa-nao-lidas"]'))?.trim();
  conferir(naoLidasA === '1', `A vê contador de não lidas na Conversa (${naoLidasA})`);

  await mostrarTopo(a);
  await a.click('[data-teste="folha-conversa"]');
  await a.waitForFunction(() => (document.querySelector('[data-teste="conversa-lista"]')?.textContent ?? '').includes('Revisão do capítulo 1 concluída!'), undefined, { timeout: 15_000 });
  await prints(a, 'conversa');
  await a.fill('[data-teste="conversa-texto"]', 'Obrigado pela revisão!');
  await a.click('[data-teste="conversa-enviar"]');
  await a.waitForFunction(() => document.querySelectorAll('[data-teste="conversa-msg"]').length === 2, undefined, { timeout: 15_000 });
  await a.keyboard.press('Escape');
  await a.waitForFunction(() => !document.querySelector('[data-teste="conversa-nao-lidas"]'), undefined, { timeout: 10_000 });
  conferir(true, 'Abrir GavetaConversa zerou o contador de não lidas no aparelho de A');

  // Alterações em B (agrupamento por 30 min, sem vazar Capítulo Fechado Secreto)
  await b.goto(urlHistoriaB, { waitUntil: 'load' });
  await b.waitForSelector('[data-teste="abrir-alteracoes"]', { timeout: 30_000 });
  await b.click('[data-teste="abrir-alteracoes"]');
  await b.waitForSelector('[data-teste="alteracao-item"]', { timeout: 15_000 });
  const txtAlteracoes = (await b.textContent('[data-teste="gaveta-alteracoes"]')) ?? '';
  conferir(
    (await b.$$eval('[data-teste="alteracao-item"]', (els) => els.length)) >= 1 && !txtAlteracoes.includes('Capítulo Fechado Secreto'),
    'Alterações lista eventos assinados agrupados por 30 min sem vazar capítulos fechados',
  );
  await prints(b, 'alteracoes');
  await b.keyboard.press('Escape');

  // ---------- 6. A rebaixa B para Leitor -> texto limpo (DEC-P089 #2) ----------

  await a.goto(urlHistoriaA, { waitUntil: 'load' });
  await a.waitForSelector('[data-teste="abrir-compartilhar"]', { timeout: 30_000 });
  await a.click('[data-teste="abrir-compartilhar"]');
  await a.waitForSelector('[data-teste="membro-papel"]', { timeout: 15_000 });
  await a.selectOption('[data-teste="membro-papel"]', 'leitor');
  await a.click('[data-teste="membro-papel-salvar"]');
  await a.waitForSelector('[data-teste="membro-papel-salvar"]', { state: 'detached', timeout: 20_000 });
  await a.click('[data-teste="compartilhar"] [data-teste="fechar"]');

  await b.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await b.waitForFunction(() => !document.querySelector('[data-teste="abrir-conversa"]'), undefined, { timeout: 30_000 });
  const arvoreLeitorLimpa = await b.evaluate(() => ({
    conversa: document.querySelectorAll('[data-teste="abrir-conversa"]').length,
    selosCom: document.querySelectorAll('[data-teste="comentarios-cena"]').length,
  }));
  conferir(arvoreLeitorLimpa.conversa === 0 && arvoreLeitorLimpa.selosCom === 0, 'Leitor não vê Conversa nem contadores de comentários na árvore da História');

  await b.goto(`${BASE}app/escrever/${cena1Id}`, { waitUntil: 'load' });
  await b.waitForSelector('[data-teste="faixa-leitura"]', { timeout: 30_000 });
  const readonlyOk = await b.getAttribute('[data-teste="editor"]', 'aria-readonly');
  conferir(readonlyOk === 'true', 'Folha de B entrou em modo somente leitura acessível (aria-readonly="true")');
  await b.click('[data-teste="editor"]');
  const antesLeitor = await textoDaFolha(b);
  await b.keyboard.type('TENTATIVA_BLOQUEADA', { delay: 10 });
  await b.keyboard.press('Shift+ArrowRight');
  const depoisLeitor = await textoDaFolha(b);
  const folhaLeitorLimpa = await b.evaluate(() => ({
    destCom: document.querySelectorAll('[data-teste="destaque-comentario"], .cm-comentario').length,
    destSug: document.querySelectorAll('[data-teste="destaque-sugestao"], .cm-sugestao').length,
    btnCom: document.querySelectorAll('[data-teste="folha-comentarios"]').length,
    btnConv: document.querySelectorAll('[data-teste="folha-conversa"]').length,
    selCom: document.querySelectorAll('[data-teste="selecao-comentar"], [data-teste="selecao-sugerir"]').length,
  }));
  conferir(
    antesLeitor === depoisLeitor &&
      folhaLeitorLimpa.destCom === 0 &&
      folhaLeitorLimpa.destSug === 0 &&
      folhaLeitorLimpa.btnCom === 0 &&
      folhaLeitorLimpa.btnConv === 0 &&
      folhaLeitorLimpa.selCom === 0,
    'Leitor vê apenas texto limpo (zero destaques, zero botões de comentário/conversa, digitação bloqueada)',
  );
  await prints(b, 'folha-leitura');

  // ---------- 7. A cria nova história e convida via "Entrar com convite" + Tirar + Sair da história ----------

  await a.goto(`${BASE}app`, { waitUntil: 'load' });
  await a.waitForSelector('[data-teste="nova-historia"]', { timeout: 30_000 });
  await a.click('[data-teste="nova-historia"]');
  await a.waitForSelector('[data-teste="abrir-compartilhar"]', { timeout: 30_000 });
  await a.click('[data-teste="abrir-compartilhar"]');
  await a.waitForSelector('[data-teste="convite-criar"]', { timeout: 15_000 });
  await a.click('[data-teste="convite-criar"]');
  await a.waitForSelector('[data-teste="convite-link"]', { timeout: 30_000 });
  const linkConvite2 = await a.inputValue('[data-teste="convite-link"]');
  // RA-4/B3: o código para colar é o fragmento do link; B cola o código (quebrado em linhas, como chega numa mensagem)
  const codigoConvite2 = await a.inputValue('[data-teste="convite-codigo"]');
  conferir(codigoConvite2 === linkConvite2.slice(linkConvite2.indexOf('#') + 1), 'o código do convite é o que vem depois do # do link');
  await a.click('[data-teste="compartilhar"] [data-teste="fechar"]');

  await b.goto(`${BASE}app`, { waitUntil: 'load' });
  await b.waitForSelector('[data-teste="entrar-convite-estante"]', { timeout: 30_000 });
  await b.click('[data-teste="entrar-convite-estante"]');
  await b.waitForSelector('[data-teste="convite-campo"]', { timeout: 10_000 });
  await b.fill('[data-teste="convite-campo"]', `${codigoConvite2.slice(0, 30)} ${codigoConvite2.slice(30, 70)}  ${codigoConvite2.slice(70)}`);
  await b.click('[data-teste="convite-continuar"]');
  await b.waitForSelector('[data-teste="convite-aceitar"]', { timeout: 30_000 });
  await b.click('[data-teste="convite-aceitar"]');
  await b.waitForSelector('[data-teste="tela-historia"]', { timeout: 60_000 });
  conferir(true, '"Entrar com convite" na Estante colou o código, confirmou e abriu a 2ª história');

  // A tira B da 1ª história -> B vê "Acesso encerrado" e usa "Sair da história"
  await a.goto(urlHistoriaA, { waitUntil: 'load' });
  await a.waitForSelector('[data-teste="abrir-compartilhar"]', { timeout: 30_000 });
  await a.click('[data-teste="abrir-compartilhar"]');
  await a.waitForSelector('[data-teste="membro-tirar"]', { timeout: 15_000 });
  // RA-4/B4: as ações do Compartilhar só pelo teclado (Acesso/Cancelar, abrir e fechar o capítulo, criar e cancelar um
  // convite, tirar B), com o foco no mesmo botão ou no título da seção depois de cada uma
  const acoesPeloTeclado = await percorrerAcoesDoCompartilhar(a, (l) => console.log(`  ${l}`));
  conferir(acoesPeloTeclado.falhas.length === 0, `Foco depois das ações do Compartilhar (RA-4/B4): ${acoesPeloTeclado.passos} passos, ${acoesPeloTeclado.falhas.length} falhas`);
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
  for (const [nome, pg] of [['A', a], ['B', b]] as const) {
    const ed = await pg?.evaluate(() => {
      const e = document.querySelector('[data-teste="tela-escrever"] [data-teste="editor"]');
      return e ? `${e.tagName} class="${e.getAttribute('class')}" aria-readonly="${e.getAttribute('aria-readonly')}" contenteditable="${e.getAttribute('contenteditable')}" foco=${document.activeElement === e}` : 'sem editor';
    }).catch(() => 'sem página');
    console.error(`EDITOR ${nome}:`, ed);
    console.error(`FOLHA ${nome}:`, JSON.stringify(await pg?.evaluate(lerFolha).catch(() => '')));
    console.error(`COMENTARIOS ${nome}:`, await pg?.evaluate(() => document.querySelector('[data-teste="comentarios-contador"]')?.textContent ?? '-').catch(() => '-'),
      'destaques:', await pg?.evaluate(() => [...document.querySelectorAll('[data-fio]')].map((e) => `${e.getAttribute('data-teste')}:${e.textContent}`)).catch(() => []));
  }
  console.error('URL A:', a?.url?.(), 'TESTES A:', await a?.evaluate(() => [...document.querySelectorAll('[data-teste]')].map((e) => e.getAttribute('data-teste'))).catch(() => []));
  console.error('URL B:', b?.url?.(), 'TESTES B:', await b?.evaluate(() => [...document.querySelectorAll('[data-teste]')].map((e) => e.getAttribute('data-teste'))).catch(() => []));
  ok = false;
}

await nav.close();
for (const e of erros) console.log(`  erro: ${e}`);
conferir(erros.length === 0, 'nenhum erro no console nem rolagem lateral');
console.log(`Colaboração X9-3 + X9-4 na folha ${FORMATO === 2 ? 'rica (W4)' : 'de antes'}: ${ok ? 'tudo certo.' : 'algo falhou.'}`);
process.exit(ok ? 0 : 1);
