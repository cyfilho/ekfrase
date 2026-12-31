// SPDX-License-Identifier: MPL-2.0
/**
 * O que os roteiros de vários navegadores do Writer dividem (`lixeira.ts` e `marco.ts`): as contas só do roteiro (`<prefixo>-<quem>@exemplo.local`,
 * criadas e zeradas aqui, e por isso dois roteiros podem rodar ao mesmo tempo), entrar, os prints e as frases conferidas.
 */
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync } from 'node:fs';
import { chromium, type Page } from 'playwright';
import { SENHA_DE_EXEMPLO, trocarContasDeExemplo } from '../../../scripts/contas-exemplo.ts';

export const BASE = 'http://127.0.0.1:5350/writer/';
export const T = (nome: string) => `[data-teste="${nome}"]`;
export const EDITOR = `${T('tela-escrever')} ${T('editor')}`;
export const texto = async (p: Page, sel: string) => ((await p.textContent(sel)) ?? '').replace(/\s+/g, ' ').trim();
export const vira = (p: Page, f: string, ms = 45_000) =>
  p.waitForFunction(f, undefined, { timeout: ms, polling: 200 }).then(
    () => true,
    () => false,
  );
export const contem = (sel: string, trecho: string) => `(document.querySelector(${JSON.stringify(sel)})?.textContent ?? '').includes(${JSON.stringify(trecho)})`;
export const cenasNaTela = (n: number) => `document.querySelectorAll('[data-teste="linha-cena"]').length === ${n}`;

/** As cenas novas têm todas o mesmo título: vai pela posição na árvore. */
export const abrirCena = async (p: Page, qual: number) => {
  await p.locator(`${T('linha-cena')} a.linha-titulo`).nth(qual).click();
  await p.waitForSelector(EDITOR, { timeout: 30_000 });
};
export const voltarAHistoria = async (p: Page, url: string) => {
  await p.goto(url, { waitUntil: 'load' });
  await p.waitForSelector(T('tela-historia'), { timeout: 45_000 });
};

/** Uma história nova com capítulos vazios e as cenas (uma por frase) no primeiro. Devolve o endereço dela. */
export async function historiaNova(p: Page, capitulos: number, frases: readonly string[]): Promise<string> {
  await p.click(T('nova-historia'));
  await p.waitForSelector(T('novo-capitulo'), { timeout: 30_000 });
  const url = p.url();
  for (let i = 1; i <= capitulos; i++) {
    await p.click(T('novo-capitulo'));
    await p.waitForFunction((n) => document.querySelectorAll('[data-teste="linha-capitulo"]').length === n, i);
  }
  // cada cena nasce pelo Ctrl+Enter na linha do primeiro capítulo
  for (let i = 1; i <= frases.length; i++) {
    await p.locator(T('linha-capitulo')).first().focus();
    await p.keyboard.press('Control+Enter');
    await p.waitForFunction((n) => document.querySelectorAll('[data-teste="linha-cena"]').length === n, i);
  }
  for (const [i, frase] of frases.entries()) {
    await abrirCena(p, i);
    await p.click(EDITOR);
    await p.keyboard.type(frase);
    await p.waitForTimeout(700);
    await voltarAHistoria(p, url);
    await p.waitForFunction((n) => document.querySelectorAll('[data-teste="linha-cena"]').length === n, frases.length, { timeout: 30_000 });
  }
  return url;
}

/** Quem cuida da história convida um coautor, e ele entra pelo link. Devolve o endereço da história no navegador dele. */
export async function convidar(dona: Page, outro: Page): Promise<string> {
  await dona.click(T('abrir-compartilhar'));
  await dona.waitForSelector(T('convite-papel'), { timeout: 30_000 });
  await dona.selectOption(T('convite-papel'), 'escritor');
  await dona.click(T('convite-criar'));
  await dona.waitForFunction(() => ((document.querySelector('[data-teste="convite-link"]') as HTMLInputElement | null)?.value ?? '') !== '', undefined, { timeout: 60_000 });
  const link = await dona.inputValue(T('convite-link'));
  await dona.click(`${T('compartilhar')} ${T('fechar')}`);
  await outro.goto('about:blank');
  await outro.goto(link, { waitUntil: 'load' });
  await outro.click(T('convite-aceitar'), { timeout: 45_000 });
  await outro.waitForSelector(T('tela-historia'), { timeout: 60_000 });
  return outro.url();
}

/** Prepara as contas e abre o navegador. */
export async function comecar<Q extends string>(prefixo: string, pessoas: Readonly<Record<Q, string>>, saida: string) {
  mkdirSync(saida, { recursive: true });
  const quem = Object.keys(pessoas) as Q[];
  const emailDe = (q: Q) => `${prefixo}-${q}@exemplo.local`;
  const MYSQL = existsSync('C:/xampp/mysql/bin/mysql.exe') ? 'C:/xampp/mysql/bin/mysql.exe' : 'mysql';
  const PHP = existsSync('C:/xampp/php/php.exe') ? 'C:/xampp/php/php.exe' : 'php';
  const rodar = (cmd: string, args: string[], input = ''): string => {
    const r = spawnSync(cmd, args, { input, encoding: 'utf8' });
    if (r.status !== 0) throw new Error(`${cmd}: ${r.stderr}`);
    return r.stdout.trim();
  };
  const sql = (comandos: string) =>
    rodar(MYSQL, ['-u' + (process.env['EKFRASE_DB_USUARIO'] ?? 'root'), ...(process.env['EKFRASE_DB_SENHA'] ? ['-p' + process.env['EKFRASE_DB_SENHA']] : []), '--default-character-set=utf8mb4', '-N', '-B', 'ekfrase_dev'], comandos);

  const hash = rodar(PHP, ['-r', `echo password_hash('${SENHA_DE_EXEMPLO}', PASSWORD_DEFAULT);`]);
  for (const q of quem) sql(`INSERT IGNORE INTO contas (nome, email, senha_hash, email_confirmado_em) VALUES ('${pessoas[q]}', '${emailDe(q)}', '${hash}', NOW());`);
  await trocarContasDeExemplo(8090, quem.map(emailDe));
  const minhas = `(SELECT id FROM contas WHERE email IN (${quem.map((q) => `'${emailDe(q)}'`).join(', ')}))`;
  for (const [tabela, coluna] of [['wri_registros', 'conta_id'], ['wri_contas', 'conta_id'], ['wri_migracao', 'conta_id'], ['doc_membros', 'conta_id'], ['doc_espacos', 'dono_conta'], ['doc_uso', 'conta_id'], ['id_aparelhos', 'conta_id']]) {
    sql(`DELETE FROM ${tabela} WHERE ${coluna} IN ${minhas};`);
  }

  const nav = await chromium.launch();
  const erros: string[] = [];
  let ok = true;
  return {
    conferir(certo: boolean, frase: string): void {
      console.log(`${certo ? '✓' : '✗'} ${frase}`);
      ok &&= certo;
    },
    /** Um navegador novo, na tela inicial, ainda sem conta. */
    async abrir(nome: string): Promise<Page> {
      const ctx = await nav.newContext({ viewport: { width: 1280, height: 860 }, locale: 'pt-BR' });
      const p = await ctx.newPage();
      p.on('pageerror', (e) => erros.push(`${nome}: ${e.message}`));
      p.on('console', (m) => m.type() === 'error' && !/favicon|40[1349]|410|Failed to load resource/.test(m.text()) && erros.push(`${nome}: ${m.text()}`));
      await p.goto(BASE, { waitUntil: 'load', timeout: 120_000 });
      return p;
    },
    async entrar(q: Q, nome: string, jaAberta?: Page): Promise<Page> {
      const p = jaAberta ?? (await this.abrir(nome));
      // quem já escreve sem conta entra pelo botão do topo, que tem outro nome
      await p.getByRole('button', { name: jaAberta ? /^Entrar/ : 'Entrar', exact: !jaAberta }).first().click({ timeout: jaAberta ? 15_000 : 60_000 });
      await p.fill('form input[name="email"]', emailDe(q));
      await p.fill('form input[type="password"]', SENHA_DE_EXEMPLO);
      await p.press('form input[type="password"]', 'Enter');
      await p.waitForFunction(() => !document.querySelector('form input[name="email"]'), undefined, { timeout: 60_000 });
      await p.goto(`${BASE}app`, { waitUntil: 'load' });
      await p.waitForSelector(T('nova-historia'), { timeout: 60_000 });
      return p;
    },
    async prints(p: Page, nome: string): Promise<void> {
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
    },
    /** Roda o roteiro, diz o que deu errado e sai do processo. */
    async rodar(roteiro: () => Promise<void>): Promise<never> {
      try {
        await roteiro();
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
    },
  };
}
