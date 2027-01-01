// SPDX-License-Identifier: MPL-2.0
/**
 * DOIS DESKTOPS E UMA MÍDIA (M1d; `docs/ARQUITETURA.md` §7.6.1), no Electron de verdade, com os apps das builds do site: o servidor cai, e pela
 * tela do castelo um pendrive leva o que está no Writer, no Notas, no Maker, na Biblioteca e no próprio castelo, com os apps fechados.
 *
 *   npm run motor:uma-midia                    monta o Desktop e os apps e roda
 *   npm run motor:uma-midia -- --sem-montar    usa o que já está montado
 *   npm run motor:uma-midia -- <pasta>         e grava os prints (360 px e PC, claro e escuro)
 *
 * Passa pelo Writer trancado (a senha errada e a certa), por um app sem conta, por um app aberto, pela pessoa que abre um app no meio, pela
 * mídia tirada no meio e por um servidor que nunca responde. Nenhuma janela pode aparecer sem a pessoa pedir. Nada vai ao ekfrase.com. Sai com 0 se tudo deu certo.
 */
import { mkdirSync, readdirSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { join } from 'node:path';
import type { Page } from 'playwright';
import { criarServidor } from '../../servidor/src/index.ts';
import {
  abrirApp,
  abrirOWriter,
  acabar,
  ateQue,
  chamarOMundo,
  chegou,
  criarConta,
  desligarTudo,
  doMaker,
  entrar,
  erros,
  falhas,
  instalar,
  irPara,
  janelaDe,
  ligar,
  nomeDoMundo,
  noMotor,
  notaNova,
  noTrabalho,
  ok,
  prepararApps,
  printsDaFalha,
  SENHA,
  temNota,
  type Computador,
} from './computadores.ts';

const EMAIL = 'ana.midia@exemplo.local';
const args = process.argv.slice(2);
const prints = args.find((a) => !a.startsWith('--'));
if (prints) mkdirSync(prints, { recursive: true });
await prepararApps(['castelo', 'writer', 'notas', 'maker', 'biblioteca'], args.includes('--sem-montar'));

const servidor = criarServidor({ arquivo: noTrabalho('nuvem', 'ekfrase.db'), nome: 'Nuvem de teste', aoErrar: (e) => erros.push(`nuvem: ${String(e)}`) });
const { porta } = await servidor.ligar(0);
/** Aceita a ligação e nunca responde. */
const mudo = createServer((s) => void s.on('error', () => undefined).resume());

// ---- a mídia, que passa de um computador ao outro
const MIDIA = 'SSD da Ana';
const raiz = noTrabalho('midia');
mkdirSync(raiz);
const listaDe = (nome: string): string => noTrabalho(`midias-${nome}.json`);
const naMidia = (): string[] => readdirSync(join(raiz, 'Ekfrase', 'sincronia')).sort();
async function midiaEm(c: Computador, ligada: boolean): Promise<void> {
  writeFileSync(listaDe(c.nome), JSON.stringify(ligada ? [{ nome: MIDIA, raiz }] : []));
  await noMotor(c, 'lerTextos');
}

// ---- o que cada computador mostra
/** Toda janela que nasce, e as que apareceram: as da troca nascem escondidas e assim ficam. */
async function contarJanelas(c: Computador): Promise<void> {
  await c.app.evaluate(({ app }) => {
    const g = globalThis as unknown as { __nasceram: string[]; __apareceram: string[] };
    g.__nasceram = [];
    g.__apareceram = [];
    app.on('browser-window-created', (_e, w) => {
      const n = g.__nasceram.push('?') - 1;
      w.webContents.once('did-start-navigation', (d) => void (g.__nasceram[n] = new URL(d.url).host));
      w.on('show', () => g.__apareceram.push(w.webContents.getURL()));
    });
  });
}
const nasceram = (c: Computador): Promise<string[]> => c.app.evaluate(() => (globalThis as unknown as { __nasceram: string[] }).__nasceram);
const apareceram = (c: Computador): Promise<string[]> => c.app.evaluate(() => (globalThis as unknown as { __apareceram: string[] }).__apareceram);
const janelas = (c: Computador): Promise<string[]> => c.app.evaluate(() => [...(globalThis as unknown as { ekfraseMotor: { janelas: Map<string, unknown> } }).ekfraseMotor.janelas.keys()].sort());
const oWriter = (c: Computador): Promise<string> =>
  c.app.evaluate(() => (globalThis as unknown as { ekfraseMotor: { writer(): { naTroca: { estado(): string } } } }).ekfraseMotor.writer().naTroca.estado());
async function fecharApps(c: Computador, ...ids: string[]): Promise<boolean> {
  await c.app.evaluate((_e, quais) => {
    const { janelas: j } = (globalThis as unknown as { ekfraseMotor: { janelas: Map<string, { close(): void }> } }).ekfraseMotor;
    for (const id of quais) j.get(id)?.close();
  }, ids);
  return ateQue(async () => !(await janelas(c)).some((x) => ids.includes(x)), 15_000);
}
const TELA = '[data-ekf-secao="midia"]';
const cartao = (c: Computador) => c.castelo.locator(`${TELA} li[data-midia]`).first();
const fase = (c: Computador): Promise<string | null> => cartao(c).getAttribute('data-fase', { timeout: 2000 }).catch(() => null);
const frase = async (c: Computador): Promise<string> => (await cartao(c).locator('[data-teste="fase-da-midia"]').innerText()).trim();
/** App → a situação e o que a linha diz. */
const linhas = (c: Computador): Promise<Record<string, { situacao: string; texto: string }>> =>
  c.castelo.locator(`${TELA} li[data-app]`).evaluateAll((l) => Object.fromEntries(l.map((x) => [x.getAttribute('data-app')!, { situacao: x.getAttribute('data-situacao')!, texto: (x.querySelector('span') as HTMLElement).innerText }])));
const resumo = (l: Record<string, { situacao: string; texto: string }>): string => Object.entries(l).map(([a, x]) => `${a}: ${x.texto}`).join('; ');
const ateAFase = (c: Computador, qual: string, ms = 60_000): Promise<boolean> => ateQue(async () => (await fase(c)) === qual, ms);
/** "Levar tudo". Durante uma troca, no mesmo lugar fica o "Parar": espera ela acabar. */
const levarTudo = (c: Computador): Promise<boolean> =>
  ateQue(() =>
    c.castelo.evaluate(() => {
      const b = document.querySelector<HTMLButtonElement>('[data-ekf-secao="midia"] li[data-midia] > .ekf-linha button:not([data-teste])');
      b?.click();
      return b !== null;
    }),
  );
async function comSenha(c: Computador, senha: string): Promise<void> {
  const f = c.castelo.locator(`${TELA} form[data-midia-parte="senha-do-writer"]`);
  await f.locator('input[name="senha"]').fill(senha);
  await f.locator('button[type="submit"]').click();
}
async function retratos(c: Computador, nome: string): Promise<void> {
  if (!prints) return;
  const p = c.castelo;
  for (const [largura, tema] of [[360, 'claro'], [360, 'escuro'], [1280, 'claro'], [1280, 'escuro']] as const) {
    await p.setViewportSize({ width: largura, height: 860 });
    await p.evaluate((x) => (document.documentElement.dataset['tema'] = x), tema);
    await p.waitForTimeout(200);
    await p.locator(TELA).first().screenshot({ path: join(prints, `${nome}-${largura}-${tema}.png`) });
    if (largura === 360 && (await p.evaluate(() => document.documentElement.scrollWidth > innerWidth))) falhas.push(`rolagem lateral em ${nome}, 360 px`);
  }
}

// ---- dentro do Writer
const contarHistorias = (p: Page): Promise<number> => p.locator('[data-teste="livro"]').count();
async function historiaNova(p: Page, texto: string): Promise<void> {
  await p.click('[data-teste="nova-historia"]');
  await p.click('[data-teste="nova-cena"]');
  await p.locator('[data-teste="linha-cena"] a.linha-titulo').first().click();
  await p.locator('.ProseMirror, .cm-content').first().click();
  await p.keyboard.type(texto);
  await p.locator('[data-teste="gravacao"][data-estado="salvo"]').waitFor();
}

try {
  // ① com internet: a conta, e a Ana entra em cada app dos dois computadores. No segundo, ela nunca entrou na Biblioteca
  for (const n of ['a', 'b']) writeFileSync(listaDe(n), '[]');
  const [a, b] = await Promise.all(['a', 'b'].map((n) => ligar(n, `http://127.0.0.1:${porta}`, { EKFRASE_MOTOR_MIDIAS: listaDe(n) })) as [Promise<Computador>, Promise<Computador>]);
  await criarConta(a, 'Ana', EMAIL, servidor.codigo());
  await irPara(b.castelo, '/conta');
  await entrar(b.castelo, EMAIL);
  const naConta = async (c: Computador, id: string): Promise<Page> => entrar(await abrirApp(c, id), EMAIL);
  const naBiblioteca = async (c: Computador): Promise<Page> => {
    const p = await abrirApp(c, 'biblioteca');
    await p.goto('app://biblioteca/biblioteca/app'); // a entrada dela não tem onde entrar na conta
    return entrar(p, EMAIL);
  };
  const [notasA, makerA, writerA] = await Promise.all([naConta(a, 'notas'), naConta(a, 'maker'), abrirOWriter(a, EMAIL), naBiblioteca(a)]);
  await Promise.all([notasA.goto('app://notas/notas/app'), doMaker(makerA)]);
  await chamarOMundo(makerA, 'Terra com internet');
  await makerA.keyboard.press('Control+s');
  await makerA.waitForTimeout(1500);
  // o Maker primeiro, sozinho: com o computador ocupado, a lista dos mundos demora, e ele começaria um mundo novo
  const makerB = await naConta(b, 'maker');
  await doMaker(makerB);
  ok(await nomeDoMundo(makerB, 'Terra com internet'), 'com internet, os dois computadores estão na conta e o mundo chega ao segundo');
  await Promise.all([naConta(b, 'notas'), abrirOWriter(b, EMAIL), instalar(b, 'biblioteca')]);

  // ② a internet acaba, a Ana escreve em cada app do primeiro e fecha tudo
  await servidor.desligar();
  await notaNova(notasA, 'Esta nota só vai pela mídia');
  await notasA.waitForTimeout(1500);
  await chamarOMundo(makerA, 'Terra pela mídia');
  await makerA.waitForTimeout(1500);
  await historiaNova(writerA, 'O farol só vai pela mídia');
  ok((await fecharApps(a, 'notas', 'maker', 'writer', 'biblioteca')) && (await fecharApps(b, 'notas', 'maker', 'writer')), 'sem internet, tudo escrito e todos os apps fechados');
  ok((await oWriter(a)) === 'trancado', 'com a janela fechada, o Writer está trancado');

  // ③ a mídia no primeiro, pela tela do castelo
  await Promise.all([a, b].map(contarJanelas));
  await irPara(a.castelo, '/conta');
  await midiaEm(a, true);
  await cartao(a).locator('button.principal').click();
  ok(await ateAFase(a, 'falta'), `faltando o Writer, a tela não diz que já pode tirar ("${await frase(a)}")`);
  let l = await linhas(a);
  ok(l['notas']?.situacao === 'pronto' && /1/.test(l['notas'].texto) && l['maker']?.situacao === 'pronto' && /1/.test(l['maker'].texto) && l['biblioteca']?.situacao === 'pronto' && l['castelo']?.situacao === 'pronto', `uma linha por app, com o que foi (${resumo(l)})`);
  ok(l['writer']?.situacao === 'trancado' && /Writer/.test(await frase(a)), 'o Writer aparece trancado, e a frase diz que falta ele');
  ok((await janelas(a)).join() === 'castelo' && (await apareceram(a)).length === 0, 'nenhuma janela apareceu, e nenhuma ficou aberta por trás');
  await retratos(a, 'falta-o-writer');
  await comSenha(a, 'não é esta a senha');
  ok(await chegou(a.castelo.locator(`${TELA} form[data-midia-parte="senha-do-writer"] [role="alert"]`).waitFor()), 'a senha errada não abre, e a tela diz');
  await retratos(a, 'senha-errada');
  await comSenha(a, SENHA);
  ok(await ateAFase(a, 'pronta'), `com a senha da pasta, o Writer vai também ("${await frase(a)}")`);
  l = await linhas(a);
  ok(l['writer']?.situacao === 'pronto' && /1/.test(l['writer'].texto), `e a linha dele diz o que foi (${l['writer']?.texto})`);
  ok((await ateQue(async () => (await oWriter(a)) === 'trancado')) && (await apareceram(a)).length === 0, 'o Writer trancou de novo, sem a janela ter aparecido');
  for (const app of ['castelo', 'writer', 'notas', 'maker', 'biblioteca']) if (!naMidia().some((n) => n.startsWith(`ekfrase-${app}-`))) falhas.push(`a mídia ficou sem o arquivo do ${app}`);
  ok(true, `na mídia: ${naMidia().join(', ')}`);
  await retratos(a, 'tudo-em-dia');

  // ④ ligada de novo, com tudo igual, nenhum app se abre à toa
  const { length: antes } = await nasceram(a);
  await midiaEm(a, false);
  await cartao(a).waitFor({ state: 'detached' });
  await midiaEm(a, true);
  ok((await ateAFase(a, 'pronta')) && (await nasceram(a)).length === antes, 'ligada de novo sem nada novo, a tela diz que já pode tirar e nenhum app abriu');
  await midiaEm(a, false);

  // ⑤ no segundo computador a mídia já é da pessoa: a troca começa sozinha
  await irPara(b.castelo, '/conta');
  await midiaEm(b, true);
  ok(await ateAFase(b, 'falta'), `no segundo computador, a troca começa sozinha ("${await frase(b)}")`);
  l = await linhas(b);
  ok(/1/.test(l['notas']?.texto ?? '') && /1/.test(l['maker']?.texto ?? ''), `e a tela diz o que veio (${resumo(l)})`);
  ok(l['biblioteca']?.situacao === 'sem-conta', 'a Biblioteca, em que ninguém entrou, diz isso');
  await comSenha(b, SENHA);
  ok((await ateAFase(b, 'pronta')) && /Bibliote?c|Librar/.test(await frase(b)), `depois do Writer já pode tirar, e a tela diz que a Biblioteca não foi ("${await frase(b)}")`);
  ok((await apareceram(b)).length === 0, 'e nenhuma janela apareceu');
  await retratos(b, 'sem-conta');
  await noMotor(b, 'abrir', 'notas', '/notas/app');
  await noMotor(b, 'abrir', 'maker', '/maker/app');
  const [notasB, makerB2] = await Promise.all([janelaDe(b, 'notas'), janelaDe(b, 'maker')]);
  ok(await temNota(notasB, 'Esta nota só vai pela mídia'), 'aberto, o Notas do segundo tem a nota');
  ok(await nomeDoMundo(makerB2, 'Terra pela mídia'), 'e o Maker, o mundo com o nome novo');
  await noMotor(b, 'abrir', 'writer');
  const writerB = await janelaDe(b, 'writer');
  await writerB.fill('[data-teste="casca-senha"]', SENHA);
  await writerB.press('[data-teste="casca-senha"]', 'Enter');
  await writerB.locator('[data-teste="tela-estante"]').waitFor({ timeout: 30_000 });
  ok(await chegou(writerB.getByText(/5 palavras|6 palavras|5 words|6 words/).first().waitFor()), `e o Writer, a história (${await contarHistorias(writerB)})`);

  // ⑥ com o app aberto, a troca é na janela dele. A volta: o que o segundo escreve chega ao primeiro
  const { length: semNovas } = await nasceram(b);
  const novas = async (): Promise<string> => (await nasceram(b)).slice(semNovas).join();
  await notaNova(notasB, 'A resposta do segundo');
  await notasB.waitForTimeout(1500);
  await cartao(b).locator('button:not([data-teste])').first().click();
  await ateAFase(b, 'trocando', 5000);
  ok((await ateAFase(b, 'pronta')) && /2/.test((await linhas(b))['notas']?.texto ?? ''), `"Levar tudo" leva de novo o que é de cada app (${resumo(await linhas(b))})`);
  ok((await ateQue(async () => (await novas()) === 'biblioteca')) && (await ateAFase(b, 'pronta')) && (await apareceram(b)).length === 3, `os três apps abertos trocaram na própria janela, e só a Biblioteca abriu por trás, para olhar a conta (${await novas()})`);
  await midiaEm(b, false);
  await midiaEm(a, true);
  // ⑦ a pessoa abre um app enquanto ele troca escondido: a janela aparece, no lugar certo
  const pegou = await ateQue(() => a.app.evaluate(() => (globalThis as unknown as { ekfraseMotor: { escondidas: Map<string, unknown> } }).ekfraseMotor.escondidas.has('notas')), 30_000);
  await noMotor(a, 'abrir', 'notas', '/notas/app');
  const notasDeNovo = await janelaDe(a, 'notas');
  const naTela = () => a.app.evaluate(() => (globalThis as unknown as { ekfraseMotor: { janelas: Map<string, { isVisible(): boolean }> } }).ekfraseMotor.janelas.get('notas')?.isVisible() === true);
  ok(pegou && (await ateQue(naTela)) && (await apareceram(a)).length === 1, 'aberto pela pessoa no meio da troca, o Notas aparece');
  ok(await temNota(notasDeNovo, 'A resposta do segundo', 30_000), 'e recebe a nota do outro computador');

  // ⑧ a mídia sai no meio: a tela diz o que faltou, e nada fica aberto por trás
  await ateAFase(a, 'falta');
  await cartao(a).locator('button:not([data-teste])').filter({ hasNotText: /Writer/ }).last().waitFor();
  await levarTudo(a);
  // a fila deste clique, e não a janela que a troca de antes ainda fecha: a Biblioteca, a última, volta a esperar
  await ateQue(async () => (await linhas(a))['biblioteca']?.situacao === 'espera', 30_000);
  ok(await ateQue(() => a.app.evaluate(() => (globalThis as unknown as { ekfraseMotor: { escondidas: Map<string, unknown> } }).ekfraseMotor.escondidas.size > 0), 30_000), 'levar tudo de novo abre os apps fechados por trás');
  await midiaEm(a, false);
  ok(await ateAFase(a, 'saiu', 15_000), `tirada no meio, a tela diz o que faltou ("${await frase(a)}")`);
  ok(await ateQue(async () => (await janelas(a)).join() === 'castelo,notas', 15_000), `e as janelas escondidas fecham (${(await janelas(a)).join()})`);
  await retratos(a, 'saiu-no-meio');
  await midiaEm(a, true);
  await ateAFase(a, 'falta');
  await comSenha(a, SENHA);
  ok(await ateAFase(a, 'pronta'), `ligada de novo, ela termina ("${await frase(a)}")`);
  ok((await ateQue(async () => (await janelas(a)).join() === 'castelo,notas')) && (await oWriter(a)) === 'trancado', 'e fica só o que a pessoa abriu, com o Writer trancado');

  // ⑧b sem internet, a conta responde antes de a tela da janela escondida começar a ouvir: nenhum app pode ficar preso por isso
  await fecharApps(a, 'notas');
  const demoras: number[] = [];
  for (let i = 0; i < 6; i++) {
    await levarTudo(a);
    const t = Date.now();
    await ateAFase(a, 'trocando', 5000);
    await ateQue(async () => !['trocando', null].includes(await fase(a)), 30_000);
    demoras.push(Date.now() - t);
  }
  ok(Math.max(...demoras) < 20_000, `seis trocas seguidas com os apps fechados, e nenhum fica preso (${demoras.map((x) => (x / 1000).toFixed(1)).join(', ')} s)`);

  // ⑨ no lugar do servidor, um que aceita a ligação e nunca responde: a troca desiste dele e segue com o que cada app lembra
  await new Promise<void>((r) => mudo.listen(porta, '127.0.0.1', r));
  const comecou = Date.now();
  await levarTudo(a);
  await ateAFase(a, 'trocando', 5000);
  // o Writer, trancado e sem texto novo desde a última vez, está em dia
  ok((await ateAFase(a, 'pronta', 75_000)), `com um servidor mudo, todos os apps terminam, em ${Math.round((Date.now() - comecou) / 1000)} s (${resumo(await linhas(a))})`);
} catch (e) {
  falhas.push(String(e));
  console.error(e);
  await printsDaFalha(prints);
} finally {
  await desligarTudo([() => servidor.desligar(), async () => void mudo.close()]);
}
acabar('Uma mídia');
