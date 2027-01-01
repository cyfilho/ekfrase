// SPDX-License-Identifier: MPL-2.0
/**
 * O que os roteiros com mais de um Desktop têm em comum (`dois-desktops.ts` e `uma-midia.ts`): os pacotes dos apps com uma chave de teste,
 * ligar um computador (o Electron de verdade, com um perfil só dele), abrir os apps, entrar na conta e escrever uma nota, um mundo e uma
 * história. Nada vai ao ekfrase.com.
 */
import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { _electron, type ElectronApplication, type Page } from 'playwright';
import ptNucleo from '../../../locales/pt-BR/nucleo.json' with { type: 'json' };
import enNucleo from '../../../locales/en/nucleo.json' with { type: 'json' };
import { montarPacote } from '../../../scripts/pacote-app.ts';
import { assinadorTeste } from '../../../tests/gravador/imagem-teste.ts';
import { electron, montar, MOTOR } from './montar.ts';

export const RAIZ = join(MOTOR, '..', '..');
export const SENHA = 'uma senha comprida 1';

// ---- as contas do roteiro
let passos = 0;
export const falhas: string[] = [];
export const erros: string[] = [];
export function ok(certo: unknown, texto: string): void {
  passos++;
  if (!certo) falhas.push(texto);
  console.log(`${certo ? '  ok ' : 'XX   '} ${texto} (${Math.round(performance.now() / 1000)} s)`);
}
export const chegou = (f: Promise<unknown>): Promise<boolean> => f.then(() => true, () => false);
export async function ateQue(f: () => boolean | Promise<boolean>, ms = 20_000): Promise<boolean> {
  for (const fim = Date.now() + ms; Date.now() < fim && !(await f()); ) await new Promise((r) => setTimeout(r, 50));
  return f();
}

// ---- os pacotes
const trab = mkdtempSync(join(tmpdir(), 'desktops-'));
export const noTrabalho = (...p: string[]): string => join(trab, ...p);
const pacotes = join(trab, 'pacotes');

/** Monta o Desktop e os apps, e faz um pacote de cada app com a chave de teste. */
export async function prepararApps(apps: readonly string[], semMontar: boolean): Promise<void> {
  if (!semMontar) {
    await montar();
    await Promise.all(
      apps.map(
        (a) =>
          new Promise<void>((bem, mal) =>
            spawn(process.execPath, [join(RAIZ, 'node_modules', 'vite', 'bin', 'vite.js'), 'build', '--logLevel', 'warn'], { cwd: join(RAIZ, 'apps', a), stdio: 'inherit' }).on('exit', (c) => (c === 0 ? bem() : mal(new Error(`a build do ${a} falhou`)))),
          ),
      ),
    );
  }
  const assinador = assinadorTeste();
  writeFileSync(join(trab, 'chave.pub'), assinador.chave);
  mkdirSync(pacotes);
  const itens = apps.map((id) => {
    const manifesto = JSON.parse(readFileSync(join(RAIZ, 'apps', id, 'ekfrase.app.json'), 'utf8')) as { versao: string };
    const { bytes, item } = montarPacote(manifesto, join(RAIZ, 'apps', id, 'dist'));
    writeFileSync(join(pacotes, `${id}-${manifesto.versao}.ekfr`), bytes);
    return item;
  });
  const catalogo = Buffer.from(JSON.stringify({ v: 1, emitido: '2026-12-31', apps: itens }));
  writeFileSync(join(pacotes, 'catalogo-apps.json'), catalogo);
  writeFileSync(join(pacotes, 'catalogo-apps.json.minisig'), assinador.assinar(catalogo, 'timestamp:1767139200'));
}

// ---- um Desktop
const { ELECTRON_RUN_AS_NODE: _comoNode, ...doSistema } = process.env;
export interface Computador {
  readonly nome: string;
  readonly app: ElectronApplication;
  readonly castelo: Page;
}
const abertos: Computador[] = [];
export const noMotor = <R>(c: { app: ElectronApplication }, funcao: string, ...a: unknown[]): Promise<R> =>
  c.app.evaluate(async (_e, [f, x]) => (await (globalThis as unknown as { ekfraseMotor: Record<string, (...y: unknown[]) => unknown> }).ekfraseMotor[f]!(...x)) as never, [funcao, a] as const) as Promise<R>;

function vigiar(p: Page, quem: string): Page {
  p.setDefaultTimeout(15_000);
  p.on('pageerror', (e) => erros.push(`${quem}: ${e.message}`));
  return p;
}
/** Liga um computador, com o servidor em `servidor` (`http://127.0.0.1:<porta>`). A pergunta do Desktop responde sozinha que sim. */
export async function ligar(nome: string, servidor: string, env: Readonly<Record<string, string>> = {}): Promise<Computador> {
  const app = await _electron.launch({
    executablePath: electron(),
    args: [MOTOR],
    env: {
      ...doSistema,
      EKFRASE_MOTOR_PERFIL: join(trab, `perfil-${nome}`),
      EKFRASE_MOTOR_PACOTES: pacotes,
      EKFRASE_MOTOR_CHAVE: join(trab, 'chave.pub'),
      EKFRASE_MOTOR_TESTE: '1',
      EKFRASE_MOTOR_SERVIDOR: servidor,
      EKFRASE_MOTOR_CASCA: join(trab, 'casca-vazia'),
      EKFRASE_MOTOR_WRITER_DOCUMENTOS: join(trab, `documentos-${nome}`),
      EKFRASE_MOTOR_WRITER_SERVIDOR: `${servidor}/api/v1/`,
      ...env,
    } as Record<string, string>,
  });
  const castelo = vigiar(await app.firstWindow(), `${nome}, castelo`);
  await castelo.waitForSelector('.castelo');
  await app.evaluate(({ dialog }) => {
    const g = globalThis as unknown as { __perguntas: string[] };
    g.__perguntas = [];
    (dialog as unknown as { showMessageBox: unknown }).showMessageBox = async (_j: unknown, o: { message: string; detail?: string }) => (g.__perguntas.push(`${o.message} ${o.detail ?? ''}`), { response: 0 });
  });
  const c: Computador = { nome, app, castelo };
  abertos.push(c);
  return c;
}
export async function instalar(c: Computador, id: string): Promise<void> {
  const r = await noMotor<{ ok: boolean; motivo?: string }>(c, 'instalar', pacotes, id);
  if (!r.ok) throw new Error(`o ${id} não se instalou: ${r.motivo}`);
}
/** A janela de um app, já carregada. */
export async function janelaDe(c: Computador, id: string): Promise<Page> {
  // pelo endereço: dois apps abrem ao mesmo tempo, e a próxima janela pode ser a do outro
  const dele = () => c.app.windows().find((w) => w.url().startsWith(`app://${id}/`));
  await ateQue(() => dele() !== undefined);
  const p = vigiar(dele()!, `${c.nome}, ${id}`);
  await p.waitForLoadState('load');
  return p;
}
/** Instala e abre um app. */
export async function abrirApp(c: Computador, id: string): Promise<Page> {
  await instalar(c, id);
  await noMotor(c, 'abrir', id);
  return janelaDe(c, id);
}

// ---- a conta
export const textos = (chave: keyof typeof ptNucleo): string[] => [ptNucleo[chave], enNucleo[chave]];
export const botao = (p: Page, chave: keyof typeof ptNucleo) => p.locator(textos(chave).map((x) => `button:text-is(${JSON.stringify(x)})`).join(', ')).first();
const entrou = (p: Page) => p.waitForFunction(() => Object.keys(localStorage).some((k) => /^ekfrase\.aparelho\.[0-9a-f]{32}$/.test(k)), undefined, { timeout: 60_000 });
async function formulario(p: Page) {
  const email = p.locator('form input[name=email]').first();
  const abrir = p.getByRole('button', { name: /^(Entrar|Sign in|Log in)( (na conta Ekfrase|to .*))?$/ }).first();
  await email.or(abrir).first().waitFor();
  if (!(await email.isVisible())) await abrir.click();
  await email.waitFor();
  return p.locator('form').filter({ has: p.locator('input[name=email]') }).first();
}
export async function entrar(p: Page, email: string, dentro: (p: Page) => Promise<unknown> = entrou): Promise<Page> {
  const f = await formulario(p);
  await f.locator('input[name=email]').fill(email);
  await f.locator('input[type=password]').first().fill(SENHA);
  await f.locator('button[type=submit]').click();
  await dentro(p);
  return p;
}
/** A conta nasce no castelo deste computador. `codigo` = o do Servidor Ekfrase; a ponte não tem. */
export async function criarConta(c: Computador, nome: string, email: string, codigo: string | null): Promise<void> {
  const p = c.castelo;
  await irPara(p, '/conta');
  await botao(p, 'conta.criar.link').click();
  await p.fill('form input[name="nome"]', nome);
  await p.fill('form input[name="email"]', email);
  if (codigo) await p.fill('form input[name="codigo"]', codigo);
  await p.fill('form input[name="senha"]', SENHA);
  await p.click('form button[type="submit"]');
  await botao(p, 'kit.depois').click({ timeout: 60_000 });
}

// ---- dentro dos apps
export const irPara = (p: Page, endereco: string): Promise<void> =>
  p.evaluate((x) => {
    history.pushState(null, '', x);
    dispatchEvent(new PopStateEvent('popstate'));
  }, endereco);
export const notaNova = async (p: Page, texto: string): Promise<void> => {
  await p.locator('[data-teste=nota-nova]').click();
  await p.locator('.ProseMirror').first().click();
  await p.keyboard.type(texto);
};
export const temNota = (p: Page, texto: string, ms = 12_000): Promise<boolean> => chegou(p.getByText(texto).first().waitFor({ timeout: ms }));
export const nomeDoMundo = (p: Page, nome: string, ms = 12_000): Promise<boolean> => chegou(p.waitForFunction((n) => (document.getElementById('doc-name') as HTMLInputElement | null)?.value === n, nome, { timeout: ms }));
export const chamarOMundo = async (p: Page, nome: string): Promise<void> => {
  const campo = p.locator('#doc-name');
  // o mundo que ainda está abrindo põe o nome dele por cima do que se escreveu
  for (let vez = 0; vez < 6; vez++) {
    await campo.fill(nome);
    await campo.press('Enter');
    await campo.blur(); // o Maker não troca o nome num campo com o foco
    await p.waitForTimeout(700);
    if ((await campo.inputValue()) === nome) return;
  }
};
export const doMaker = async (p: Page): Promise<void> => {
  await p.goto('app://maker/maker/app');
  await p.locator('#doc-nucleo:not([hidden])').waitFor();
};
/** O Writer no Desktop guarda os textos numa pasta com senha: a primeira vez passa por ela antes da conta. */
export async function abrirOWriter(c: Computador, email: string): Promise<Page> {
  const p = await abrirApp(c, 'writer');
  await p.click('[data-teste="casca-sugerida"]');
  await p.fill('[data-teste="casca-senha"]', SENHA);
  await p.fill('[data-teste="casca-senha-repetir"]', SENHA);
  await p.press('[data-teste="casca-senha-repetir"]', 'Enter');
  await p.click('[data-teste="casca-espelho-sempre"]');
  await p.locator('[data-teste="entrada-outra-forma"]').waitFor();
  return entrar(p, email, (w) => w.locator('[data-teste="tela-estante"]').waitFor({ timeout: 60_000 }));
}

// ---- o fim
export async function printsDaFalha(pasta: string | undefined): Promise<void> {
  if (pasta) for (const c of abertos) for (const [i, p] of c.app.windows().entries()) await p.screenshot({ path: join(pasta, `falha-${c.nome}-${i}.png`) }).catch(() => undefined);
}
export async function desligarTudo(servidores: ReadonlyArray<() => Promise<unknown>>): Promise<void> {
  await Promise.all(abertos.map((c) => c.app.close().catch(() => undefined)));
  await Promise.all(servidores.map((f) => f().catch(() => undefined)));
  rmSync(trab, { recursive: true, force: true });
}
export function acabar(nome: string): never {
  for (const e of new Set(erros)) falhas.push(e);
  for (const f of falhas) console.log(`  falhou: ${f}`);
  console.log(falhas.length ? 'FALHOU.' : `${nome}: ${passos} passos, tudo certo.`);
  process.exit(falhas.length ? 1 : 0);
}
