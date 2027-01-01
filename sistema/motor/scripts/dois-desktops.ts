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
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import type { Page } from 'playwright';
import ptMaker from '../../../locales/pt-BR/maker.json' with { type: 'json' };
import enMaker from '../../../locales/en/maker.json' with { type: 'json' };
import ptWriter from '../../../locales/pt-BR/writer.json' with { type: 'json' };
import enWriter from '../../../locales/en/writer.json' with { type: 'json' };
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
  entrar as entrarCom,
  erros,
  falhas,
  irPara,
  ligar as ligarCom,
  nomeDoMundo,
  notaNova,
  noTrabalho,
  ok,
  prepararApps,
  printsDaFalha,
  RAIZ,
  temNota,
  textos,
  type Computador,
} from './computadores.ts';

const EMAIL = 'ana.dois@exemplo.local';
const args = process.argv.slice(2);
const prints = args.find((a) => !a.startsWith('--'));
if (prints) mkdirSync(prints, { recursive: true });
await prepararApps(['castelo', 'notas', 'maker', 'writer'], args.includes('--sem-montar'));

const novoServidor = (nome: string) => criarServidor({ arquivo: noTrabalho(nome, 'ekfrase.db'), nome, aoErrar: (e) => erros.push(`${nome}: ${String(e)}`) });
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
  const segredos = a.escreverSegredos(noTrabalho('ponte', 'segredos.php'), a.banco('ekfrase_dois_desktops_teste'), 'teste', { docs_para_todos: '1' }); // como no site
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

const ligar = (nome: string): Promise<Computador> => ligarCom(nome, `http://127.0.0.1:${portaDaNuvem}`);
const entrar = (p: Page): Promise<Page> => entrarCom(p, EMAIL);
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

const estadoDoMundo = (p: Page, chave: keyof typeof ptMaker, ms = 12_000) => chegou(p.waitForFunction((xs) => xs.some((x) => (document.getElementById('doc-cloud')?.textContent ?? '').startsWith(x)), [ptMaker[chave], enMaker[chave]].map((x) => x.split('{')[0]!), { timeout: ms }));
/** O indicador da nuvem no topo do Writer, que diz o texto inteiro no nome do botão. */
const nuvemDoWriter = (p: Page, chave: keyof typeof ptWriter, ms = 30_000) =>
  chegou(p.waitForFunction((xs) => xs.some((x) => document.querySelector('[data-teste="nuvem"]')?.getAttribute('aria-label')?.includes(x)), [ptWriter[chave], enWriter[chave]], { timeout: ms }));

try {
  // ① a conta nasce na nuvem, no castelo do primeiro computador; o segundo entra nela
  const [a, b] = await Promise.all([ligar('a'), ligar('b')]);
  await criarConta(a, 'Ana', EMAIL, nuvem.codigo);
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

  const writerA = await abrirOWriter(a, EMAIL);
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
  await printsDaFalha(prints);
} finally {
  await desligarTudo([() => nuvem.cair(), () => rede.desligar()]);
}
acabar('Dois Desktops');
