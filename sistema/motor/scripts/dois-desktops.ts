// SPDX-License-Identifier: MPL-2.0
/**
 * DOIS DESKTOPS, A NUVEM E UM SERVIDOR DA REDE (X13-8), no Electron de verdade, com o castelo, o Notas, o Maker e o Writer das builds do site:
 * a pessoa põe o servidor da rede pela tela, a internet cai, os dois computadores seguem juntos pela rede, ela volta, e um terceiro
 * computador, que só fala com a nuvem, recebe tudo o que foi escrito no meio.
 *
 *   npm run motor:dois-caminhos                    monta o Desktop e os apps e roda
 *   npm run motor:dois-caminhos -- --sem-montar    usa o que já está montado
 *   npm run motor:dois-caminhos -- --ponte         com a ponte em PHP no lugar da nuvem (precisa do PHP e do MariaDB)
 *   npm run motor:dois-caminhos -- <pasta>         e grava os prints (360 px e PC, claro e escuro)
 *
 * Sem o `--ponte`, a nuvem é outro Servidor Ekfrase, com as mesmas rotas e ao vivo. Nada vai ao ekfrase.com. Sai com 0 se tudo deu certo.
 */
import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { _electron, type ElectronApplication, type Page } from 'playwright';
import ptNucleo from '../../../locales/pt-BR/nucleo.json' with { type: 'json' };
import enNucleo from '../../../locales/en/nucleo.json' with { type: 'json' };
import ptMaker from '../../../locales/pt-BR/maker.json' with { type: 'json' };
import enMaker from '../../../locales/en/maker.json' with { type: 'json' };
import { montarPacote } from '../../../scripts/pacote-app.ts';
import { assinadorTeste } from '../../../tests/gravador/imagem-teste.ts';
import ptWriter from '../../../locales/pt-BR/writer.json' with { type: 'json' };
import enWriter from '../../../locales/en/writer.json' with { type: 'json' };
import { criarServidor } from '../../servidor/src/index.ts';
import { electron, montar, MOTOR } from './montar.ts';

const RAIZ = join(MOTOR, '..', '..');
const APPS = ['castelo', 'notas', 'maker', 'writer'] as const;
type App = (typeof APPS)[number];
const SENHA = 'uma senha comprida 1';
const EMAIL = 'ana.dois@exemplo.local';
const args = process.argv.slice(2);
const prints = args.find((a) => !a.startsWith('--'));
if (prints) mkdirSync(prints, { recursive: true });

if (!args.includes('--sem-montar')) {
  await montar();
  await Promise.all(
    APPS.map(
      (a) =>
        new Promise<void>((bem, mal) =>
          spawn(process.execPath, [join(RAIZ, 'node_modules', 'vite', 'bin', 'vite.js'), 'build', '--logLevel', 'warn'], { cwd: join(RAIZ, 'apps', a), stdio: 'inherit' }).on('exit', (c) => (c === 0 ? bem() : mal(new Error(`a build do ${a} falhou`)))),
        ),
    ),
  );
}

let passos = 0;
const falhas: string[] = [];
function ok(certo: unknown, texto: string): void {
  passos++;
  if (!certo) falhas.push(texto);
  console.log(`${certo ? '  ok ' : 'XX   '} ${texto} (${Math.round(performance.now() / 1000)} s)`);
}
const chegou = (f: Promise<unknown>) => f.then(() => true, () => false);
async function ateQue(f: () => boolean, ms = 20_000): Promise<boolean> {
  for (const fim = Date.now() + ms; Date.now() < fim && !f(); ) await new Promise((r) => setTimeout(r, 50));
  return f();
}

// ---- os pacotes, os servidores
const trab = mkdtempSync(join(tmpdir(), 'dois-desktops-'));
const assinador = assinadorTeste();
writeFileSync(join(trab, 'chave.pub'), assinador.chave);
const pacotes = join(trab, 'pacotes');
mkdirSync(pacotes);
const itens = APPS.map((id) => {
  const manifesto = JSON.parse(readFileSync(join(RAIZ, 'apps', id, 'ekfrase.app.json'), 'utf8')) as { versao: string };
  const { bytes, item } = montarPacote(manifesto, join(RAIZ, 'apps', id, 'dist'));
  writeFileSync(join(pacotes, `${id}-${manifesto.versao}.ekfr`), bytes);
  return item;
});
const catalogo = Buffer.from(JSON.stringify({ v: 1, emitido: '2026-12-31', apps: itens }));
writeFileSync(join(pacotes, 'catalogo-apps.json'), catalogo);
writeFileSync(join(pacotes, 'catalogo-apps.json.minisig'), assinador.assinar(catalogo, 'timestamp:1767139200'));

const erros: string[] = [];
const novoServidor = (nome: string) => criarServidor({ arquivo: join(trab, nome, 'ekfrase.db'), nome, aoErrar: (e) => erros.push(`${nome}: ${String(e)}`) });
const rede = novoServidor('Servidor da casa');
/** A nuvem que cai e volta: `ligacoes` é `null` na ponte, que não tem o ao vivo. */
interface Nuvem {
  readonly porta: number;
  readonly codigo: string | null;
  ligacoes(): number | null;
  cair(): Promise<void>;
  voltar(): Promise<void>;
}
async function nuvemEkfrase(): Promise<Nuvem> {
  let s = novoServidor('Nuvem de teste');
  const { porta } = await s.ligar(0);
  return {
    porta,
    codigo: s.codigo(),
    ligacoes: () => s.aoVivo(),
    cair: () => s.desligar(),
    async voltar() {
      s = novoServidor('Nuvem de teste');
      await s.ligar(porta);
    },
  };
}
/** O pedaço do `scripts/ambiente.ts` que se usa aqui (ele não vai ao público). */
interface Ambiente {
  garantirMariaDB(): Promise<void>;
  banco(nome: string): unknown;
  escreverSegredos(arquivo: string, b: unknown, ambiente: 'teste', extras: Readonly<Record<string, string>>): string;
  instalarPonte(segredos: string, args: string[]): string;
  ligarPonte(segredos: string, porta: number): { kill(): boolean };
  esperarPorta(porta: number, segundos: number): Promise<boolean>;
}
async function nuvemDaPonte(porta: number): Promise<Nuvem> {
  const a = (await import(pathToFileURL(join(RAIZ, 'scripts', 'ambiente.ts')).href)) as Ambiente;
  await a.garantirMariaDB();
  const segredos = a.escreverSegredos(join(trab, 'ponte', 'segredos.php'), a.banco('ekfrase_dois_desktops_teste'), 'teste', { docs_para_todos: '1' }); // como no site
  a.instalarPonte(segredos, ['--recriar']);
  let p: { kill(): boolean } | null = null;
  const voltar = async (): Promise<void> => {
    p = a.ligarPonte(segredos, porta);
    if (!(await a.esperarPorta(porta, 15))) throw new Error('a ponte local não ligou');
  };
  await voltar();
  return { porta, codigo: null, ligacoes: () => null, cair: async () => void p?.kill(), voltar };
}
const nuvem = args.includes('--ponte') ? await nuvemDaPonte(8094) : await nuvemEkfrase();
const portaDaNuvem = nuvem.porta;
/** Quantas ligações ao vivo a nuvem tem; a ponte não tem nenhuma, e por ela não se espera. */
const naNuvem = (n: number): boolean => nuvem.ligacoes() === null || nuvem.ligacoes() === n;
const { porta: portaDaRede } = await rede.ligar(0);

// ---- um Desktop
const { ELECTRON_RUN_AS_NODE: _comoNode, ...doSistema } = process.env;
interface Computador {
  readonly nome: string;
  readonly app: ElectronApplication;
  readonly castelo: Page;
}
const abertos: Computador[] = [];
const noMotor = <R>(c: { app: ElectronApplication }, funcao: string, ...a: unknown[]): Promise<R> =>
  c.app.evaluate(async (_e, [f, x]) => (await (globalThis as unknown as { ekfraseMotor: Record<string, (...y: unknown[]) => unknown> }).ekfraseMotor[f]!(...x)) as never, [funcao, a] as const) as Promise<R>;

function vigiar(p: Page, quem: string): Page {
  p.setDefaultTimeout(15_000);
  p.on('pageerror', (e) => erros.push(`${quem}: ${e.message}`));
  return p;
}
async function ligar(nome: string): Promise<Computador> {
  const app = await _electron.launch({
    executablePath: electron(),
    args: [MOTOR],
    env: {
      ...doSistema,
      EKFRASE_MOTOR_PERFIL: join(trab, `perfil-${nome}`),
      EKFRASE_MOTOR_PACOTES: pacotes,
      EKFRASE_MOTOR_CHAVE: join(trab, 'chave.pub'),
      EKFRASE_MOTOR_TESTE: '1',
      EKFRASE_MOTOR_SERVIDOR: `http://127.0.0.1:${portaDaNuvem}`,
      EKFRASE_MOTOR_CASCA: join(trab, 'casca-vazia'),
      EKFRASE_MOTOR_WRITER_DOCUMENTOS: join(trab, `documentos-${nome}`),
      EKFRASE_MOTOR_WRITER_SERVIDOR: `http://127.0.0.1:${portaDaNuvem}/api/v1/`,
    } as Record<string, string>,
  });
  const castelo = vigiar(await app.firstWindow(), `${nome}, castelo`);
  await castelo.waitForSelector('.castelo');
  // a pergunta do Desktop responde sozinha que sim, e o que ela disse fica guardado
  await app.evaluate(({ dialog }) => {
    const g = globalThis as unknown as { __perguntas: string[] };
    g.__perguntas = [];
    (dialog as unknown as { showMessageBox: unknown }).showMessageBox = async (_j: unknown, o: { message: string; detail?: string }) => (g.__perguntas.push(`${o.message} ${o.detail ?? ''}`), { response: 0 });
  });
  const c: Computador = { nome, app, castelo };
  abertos.push(c);
  return c;
}
/** Instala e abre um app, já na tela de dentro dele. */
async function abrirApp(c: Computador, id: App): Promise<Page> {
  const r = await noMotor<{ ok: boolean; motivo?: string }>(c, 'instalar', pacotes, id);
  if (!r.ok) throw new Error(`o ${id} não se instalou: ${r.motivo}`);
  await noMotor(c, 'abrir', id);
  // pelo endereço: dois apps abrem ao mesmo tempo, e a próxima janela pode ser a do outro
  const dele = () => c.app.windows().find((w) => w.url().startsWith(`app://${id}/`));
  await ateQue(() => dele() !== undefined);
  const p = vigiar(dele()!, `${c.nome}, ${id}`);
  await p.waitForLoadState('load');
  return p;
}

const textos = (chave: keyof typeof ptNucleo): string[] => [ptNucleo[chave], enNucleo[chave]];
const botao = (p: Page, chave: keyof typeof ptNucleo) => p.locator(textos(chave).map((x) => `button:text-is(${JSON.stringify(x)})`).join(', ')).first();
const entrou = (p: Page) => p.waitForFunction(() => Object.keys(localStorage).some((k) => /^ekfrase\.aparelho\.[0-9a-f]{32}$/.test(k)), undefined, { timeout: 60_000 });
async function formulario(p: Page) {
  const email = p.locator('form input[name=email]').first();
  const abrir = p.getByRole('button', { name: /^(Entrar|Sign in|Log in)( (na conta Ekfrase|to .*))?$/ }).first();
  await email.or(abrir).first().waitFor();
  if (!(await email.isVisible())) await abrir.click();
  await email.waitFor();
  return p.locator('form').filter({ has: p.locator('input[name=email]') }).first();
}
async function entrar(p: Page, dentro: (p: Page) => Promise<unknown> = entrou): Promise<Page> {
  const f = await formulario(p);
  await f.locator('input[name=email]').fill(EMAIL);
  await f.locator('input[type=password]').first().fill(SENHA);
  await f.locator('button[type=submit]').click();
  await dentro(p);
  return p;
}
const irPara = (p: Page, endereco: string) =>
  p.evaluate((x) => {
    history.pushState(null, '', x);
    dispatchEvent(new PopStateEvent('popstate'));
  }, endereco);
/** Põe o servidor da rede pela tela; `null` = deu certo, senão o aviso que apareceu. */
async function porARede(c: Computador, codigo: string): Promise<string | null> {
  const p = c.castelo;
  await irPara(p, '/conta');
  const tela = p.locator('[data-ekf-secao="servidor-da-rede"]');
  if (await tela.locator('[data-teste=rede-por]').or(tela.locator('[data-teste=rede-endereco]')).first().waitFor().then(() => tela.locator('[data-teste=rede-por]').isVisible())) await tela.locator('[data-teste=rede-por]').click();
  await tela.locator('[data-teste=rede-endereco]').fill(`http://127.0.0.1:${portaDaRede}`);
  await tela.locator('[data-teste=rede-codigo]').fill(codigo);
  await retratos(p, `por-${c.nome}`);
  await tela.locator('[data-teste=rede-usar]').click();
  const [certo, aviso] = [p.locator('[data-teste=rede-agora]'), tela.locator('[role=alert]')];
  await certo.or(aviso).first().waitFor();
  return (await aviso.isVisible()) ? aviso.innerText() : null;
}
async function retratos(p: Page, nome: string): Promise<void> {
  if (!prints) return;
  for (const [largura, tema] of [[360, 'light'], [360, 'dark'], [1280, 'light'], [1280, 'dark']] as const) {
    await p.setViewportSize({ width: largura, height: 860 });
    await p.evaluate((x) => (document.documentElement.dataset['tema'] = x), tema === 'light' ? 'claro' : 'escuro');
    await p.locator('[data-ekf-secao="rede"]').first().scrollIntoViewIfNeeded().catch(() => undefined);
    await p.waitForTimeout(200);
    const secao = p.locator('[data-ekf-secao="rede"]').first();
    await ((await secao.isVisible()) ? secao : p).screenshot({ path: join(prints, `${nome}-${largura}-${tema}.png`) });
    if (largura === 360 && (await p.evaluate(() => document.documentElement.scrollWidth > innerWidth))) falhas.push(`rolagem lateral em ${nome}, 360 px`);
  }
}
/** A página passa a achar que a internet caiu (ou voltou), como o sistema diria. */
const internet = (paginas: readonly Page[], tem: boolean) =>
  Promise.all(
    paginas.map((p) =>
      p.evaluate((x) => {
        Object.defineProperty(navigator, 'onLine', { configurable: true, get: () => x });
        dispatchEvent(new Event(x ? 'online' : 'offline'));
      }, tem),
    ),
  );

const notaNova = async (p: Page, texto: string): Promise<void> => {
  await p.locator('[data-teste=nota-nova]').click();
  await p.locator('.ProseMirror').first().click();
  await p.keyboard.type(texto);
};
const temNota = (p: Page, texto: string, ms = 12_000) => chegou(p.getByText(texto).first().waitFor({ timeout: ms }));
const nomeDoMundo = (p: Page, nome: string, ms = 12_000) => chegou(p.waitForFunction((n) => (document.getElementById('doc-name') as HTMLInputElement | null)?.value === n, nome, { timeout: ms }));
const chamarOMundo = async (p: Page, nome: string): Promise<void> => {
  await p.locator('#doc-name').fill(nome);
  await p.locator('#doc-name').press('Enter');
  await p.locator('#doc-name').blur(); // o Maker não troca o nome num campo com o foco
};
const estadoDoMundo = (p: Page, chave: keyof typeof ptMaker, ms = 12_000) => chegou(p.waitForFunction((xs) => xs.some((x) => (document.getElementById('doc-cloud')?.textContent ?? '').startsWith(x)), [ptMaker[chave], enMaker[chave]].map((x) => x.split('{')[0]!), { timeout: ms }));
const doMaker = async (p: Page): Promise<void> => {
  await p.goto('app://maker/maker/app');
  await p.locator('#doc-nucleo:not([hidden])').waitFor();
};

/** O Writer no Desktop guarda os textos numa pasta com senha: a primeira vez passa por ela antes da conta. */
async function abrirOWriter(c: Computador): Promise<Page> {
  const p = await abrirApp(c, 'writer');
  await p.click('[data-teste="casca-sugerida"]');
  await p.fill('[data-teste="casca-senha"]', SENHA);
  await p.fill('[data-teste="casca-senha-repetir"]', SENHA);
  await p.press('[data-teste="casca-senha-repetir"]', 'Enter');
  await p.click('[data-teste="casca-espelho-sempre"]');
  await p.locator('[data-teste="entrada-outra-forma"]').waitFor();
  return entrar(p, (w) => w.locator('[data-teste="tela-estante"]').waitFor({ timeout: 60_000 }));
}
/** O indicador da nuvem no topo do Writer, que diz o texto inteiro no nome do botão. */
const nuvemDoWriter = (p: Page, chave: keyof typeof ptWriter, ms = 30_000) =>
  chegou(p.waitForFunction((xs) => xs.some((x) => document.querySelector('[data-teste="nuvem"]')?.getAttribute('aria-label')?.includes(x)), [ptWriter[chave], enWriter[chave]], { timeout: ms }));

try {
  // ① a conta nasce na nuvem, no castelo do primeiro computador; o segundo entra nela
  const [a, b] = await Promise.all([ligar('a'), ligar('b')]);
  await irPara(a.castelo, '/conta');
  await botao(a.castelo, 'conta.criar.link').click();
  await a.castelo.fill('form input[name="nome"]', 'Ana');
  await a.castelo.fill('form input[name="email"]', EMAIL);
  if (nuvem.codigo) await a.castelo.fill('form input[name="codigo"]', nuvem.codigo);
  await a.castelo.fill('form input[name="senha"]', SENHA);
  await a.castelo.click('form button[type="submit"]');
  await botao(a.castelo, 'kit.depois').click({ timeout: 60_000 });
  await irPara(b.castelo, '/conta');
  await entrar(b.castelo);

  // ② o servidor da rede entra pela tela: sem o código uma vez, com ele depois; o segundo computador já é conhecido
  const semCodigo = await porARede(a, '');
  ok(textos('rede.servidor.erro.sem-codigo').includes(semCodigo ?? ''), `a primeira vez pede o código ("${semCodigo}")`);
  const comErro = await porARede(a, 'AAAA-AAAA');
  ok(textos('conta.erro.codigo_servidor').includes(comErro ?? ''), 'o código errado é recusado');
  ok((await porARede(a, rede.codigo())) === null, 'com o código, o primeiro computador passa a usar o servidor da rede');
  ok((await porARede(b, '')) === null, 'o segundo entra sem código, porque o servidor já conhece a pessoa');
  const perguntas = await a.app.evaluate(() => (globalThis as unknown as { __perguntas: string[] }).__perguntas);
  ok(perguntas.length === 1 && perguntas[0]!.includes(`127.0.0.1:${portaDaRede}`), `o Desktop perguntou uma vez só, com o endereço (${perguntas.length})`);
  ok(await ateQue(() => rede.aoVivo() === 2 && naNuvem(2)), `os dois castelos falam com os dois servidores (rede ${rede.aoVivo()}, nuvem ${nuvem.ligacoes() ?? 'por HTTP'})`);
  ok(await chegou(a.castelo.locator('[data-ekf-secao="rede"]').getByText(new RegExp(textos('rede.porque_rede.ao-vivo').join('|'))).first().waitFor()), 'e a tela diz que está em dia com a rede local');
  await retratos(a.castelo, 'com-a-rede');

  // ③ o Notas e o Maker dos dois: cada app é um aparelho novo, e se apresenta sozinho ao servidor da rede
  const [notasA, notasB, makerA] = (await Promise.all(([[a, 'notas'], [b, 'notas'], [a, 'maker']] as const).map(async ([c, id]) => entrar(await abrirApp(c, id))))) as [Page, Page, Page];
  await Promise.all([notasA.goto('app://notas/notas/app'), notasB.goto('app://notas/notas/app'), doMaker(makerA)]);
  await notaNova(notasA, 'Escrito com internet');
  ok(await temNota(notasB, 'Escrito com internet'), 'com internet, a nota chega ao outro computador');
  await chamarOMundo(makerA, 'Terra com internet');
  await makerA.keyboard.press('Control+s');
  await makerA.waitForTimeout(1500);
  // depois de o mundo existir: quem entra num Maker sem nenhum começa o seu
  const makerB = await entrar(await abrirApp(b, 'maker'));
  await doMaker(makerB);
  const todas = [notasA, notasB, makerA, makerB];
  ok(await nomeDoMundo(makerB, 'Terra com internet'), 'e o mundo também');
  ok(await ateQue(() => rede.aoVivo() === 6), `os aparelhos novos entraram no servidor da rede sem código (${rede.aoVivo()} ligações)`);
  ok((await estadoDoMundo(makerA, 'cloud.core.both')) && (await estadoDoMundo(makerB, 'cloud.core.both')), 'o Maker diz que está em dia com a nuvem e com a rede local');

  const writerA = await abrirOWriter(a);
  ok(await nuvemDoWriter(writerA, 'nuvem.rede.as-duas'), 'o Writer diz o mesmo');

  // ④ a internet cai
  await nuvem.cair();
  await internet([a.castelo, b.castelo, writerA, ...todas], false);
  await notaNova(notasA, 'Escrito na queda, no primeiro');
  ok(await temNota(notasB, 'Escrito na queda, no primeiro'), 'sem internet, a nota nova chega ao outro computador pela rede');
  await notaNova(notasB, 'Escrito na queda, no segundo');
  ok(await temNota(notasA, 'Escrito na queda, no segundo'), 'e a dele volta');
  await chamarOMundo(makerB, 'Terra sem internet');
  ok(await nomeDoMundo(makerA, 'Terra sem internet'), 'o mundo também segue junto');
  ok(await estadoDoMundo(makerA, 'cloud.core.networkOnly'), 'o Maker diz que está em dia só com a rede local');
  ok(await nuvemDoWriter(writerA, 'nuvem.rede.so-ela'), 'e o Writer também');
  if (prints) {
    await makerA.screenshot({ path: join(prints, 'maker-sem-internet.png') });
    await writerA.locator('[data-teste="nuvem"]').click();
    await retratos(writerA, 'writer-sem-internet');
    await writerA.keyboard.press('Escape');
  }

  // ⑤ os apps do segundo abrem de novo sem internet: a conta lembrada, e em dia pela rede
  await Promise.all([notasB.reload(), makerB.reload(), b.castelo.reload()]);
  ok(await temNota(notasB, 'Escrito na queda, no primeiro'), 'aberto de novo sem internet, o Notas mostra tudo');
  ok(await nomeDoMundo(makerB, 'Terra sem internet'), 'e o Maker, o mundo');
  ok(await ateQue(() => rede.aoVivo() === 7), `e os três voltam à rede (${rede.aoVivo()} ligações)`);
  await notaNova(notasA, 'Depois de recarregar');
  ok(await temNota(notasB, 'Depois de recarregar'), 'e continua recebendo pela rede');

  // ⑥ ela volta, e um terceiro computador, que nunca ouviu falar do servidor da rede, recebe tudo da nuvem
  await nuvem.voltar();
  await internet([a.castelo, b.castelo, writerA, ...todas], true);
  ok(await ateQue(() => naNuvem(7), 60_000), `a nuvem voltou, e os apps com ela (${nuvem.ligacoes() ?? 'por HTTP'})`);
  ok(await estadoDoMundo(makerA, 'cloud.core.both', 60_000), 'o Maker volta a dizer que está em dia com as duas');
  await rede.desligar();
  const c = await ligar('c');
  const [notasC, makerC] = (await Promise.all((['notas', 'maker'] as const).map(async (id) => entrar(await abrirApp(c, id))))) as [Page, Page];
  await Promise.all([notasC.goto('app://notas/notas/app'), doMaker(makerC)]);
  const recebidas = await Promise.all(['Escrito com internet', 'Escrito na queda, no primeiro', 'Escrito na queda, no segundo', 'Depois de recarregar'].map((x) => temNota(notasC, x, 40_000)));
  ok(recebidas.every(Boolean), `as notas da queda chegaram à nuvem (${recebidas.filter(Boolean).length} de ${recebidas.length})`);
  ok(await nomeDoMundo(makerC, 'Terra sem internet', 40_000), 'e o mundo também');

  // ⑦ parar de usar: o Desktop esquece, e só a nuvem fica
  await irPara(a.castelo, '/conta');
  await a.castelo.locator('[data-teste=rede-tirar]').click();
  await a.castelo.locator('[data-teste=rede-tirar-sim]').click();
  ok(await chegou(a.castelo.locator('[data-teste=rede-por]').waitFor()), 'parar de usar tira o servidor da rede do Desktop');
  ok(await temNota(notasA, 'Escrito na queda, no segundo'), 'e as notas continuam ali');
} catch (e) {
  falhas.push(String(e));
  console.error(e);
  if (prints) for (const c of abertos) for (const [i, p] of c.app.windows().entries()) await p.screenshot({ path: join(prints, `falha-${c.nome}-${i}.png`) }).catch(() => undefined);
} finally {
  await Promise.all(abertos.map((c) => c.app.close().catch(() => undefined)));
  await Promise.all([nuvem.cair(), rede.desligar()].map((x) => x.catch(() => undefined)));
  rmSync(trab, { recursive: true, force: true });
}
for (const e of new Set(erros)) falhas.push(e);
for (const f of falhas) console.log(`  falhou: ${f}`);
console.log(falhas.length ? 'FALHOU.' : `Dois Desktops: ${passos} passos, tudo certo.`);
process.exit(falhas.length ? 1 : 0);
