// SPDX-License-Identifier: MPL-2.0
/**
 * O MAKER NO DESKTOP, no Electron de verdade, com a build do site: entrar na conta, desenhar e pôr um nome no mapa, salvar, exportar o
 * `.ekfr`, fechar e abrir de novo, abrir o arquivo pelo menu e pelo duplo clique, e seguir sem internet nenhuma (o servidor cai), também
 * depois de fechar o programa. Quando a internet volta, o que foi feito sem ela sobe.
 *
 *   npm run motor:maker                    monta o Desktop e os apps e roda
 *   npm run motor:maker -- --sem-montar    usa o que já está montado
 *   npm run motor:maker -- <pasta>         e grava os prints
 *   npm run motor:maker -- --parte=arquivo só o desenho e o .ekfr (--parte=rede: só o sem internet); com --sem-montar, as duas ao
 *                                          mesmo tempo, em dois terminais, levam um minuto e meio
 *
 * Nada vai ao ekfrase.com. Sai com 0 se tudo deu certo.
 */
import { mkdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import type { Page } from 'playwright';
import { identificar } from '../../../packages/arquivo/src/index.ts';
import { criarServidor } from '../../servidor/src/index.ts';
import { abrirApp, acabar, ateQue, chamarOMundo, chegou, criarConta, desligarTudo, doMaker, entrar, erros, falhas, janelaDe, ligar, nomeDoMundo, noMotor, noTrabalho, ok, prepararApps, printsDaFalha, type Computador } from './computadores.ts';

const args = process.argv.slice(2);
const prints = args.find((a) => !a.startsWith('--'));
if (prints) mkdirSync(prints, { recursive: true });
const parte = args.find((a) => a.startsWith('--parte='))?.slice(8);
await prepararApps(['castelo', 'maker'], args.includes('--sem-montar'));

const EMAIL = 'ana.mapa@exemplo.local';
const arquivoDoServidor = noTrabalho('nuvem', 'ekfrase.db');
const novoServidor = () => criarServidor({ arquivo: arquivoDoServidor, nome: 'Nuvem de teste', aoErrar: (e) => erros.push(`nuvem: ${String(e)}`) });
let servidor = novoServidor();
const { porta } = await servidor.ligar(0);
const exportado = noTrabalho('Ilha do Farol.ekfr');
const foto = async (p: Page, nome: string): Promise<void> => void (prints && (await p.screenshot({ path: join(prints, `${nome}.png`) })));

/** O mapa terminou de se desenhar. */
const desenhado = async (p: Page): Promise<void> => {
  await p.waitForTimeout(400);
  await p.waitForFunction(() => document.getElementById('loading')!.hidden, undefined, { timeout: 40_000 });
  await p.waitForTimeout(200);
};
/** A cor média do mapa numa caixa de 40 px em volta de um ponto (frações da área do mapa). */
const cor = (p: Page, fx: number, fy: number): Promise<number[]> =>
  p.evaluate(
    async ([x, y]) => {
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
      const c = document.getElementById('map') as HTMLCanvasElement;
      const d = c.getContext('2d')!.getImageData(Math.round(c.width * x!) - 20, Math.round(c.height * y!) - 20, 40, 40).data;
      const s = [0, 0, 0];
      for (let i = 0; i < d.length; i += 4) for (let k = 0; k < 3; k++) s[k]! += d[i + k]!;
      return s.map((v) => Math.round(v / (d.length / 4)));
    },
    [fx, fy],
  );
const longe = (a: readonly number[], b: readonly number[]): number => Math.hypot(...a.map((v, i) => v - b[i]!));
async function arrastar(p: Page, de: readonly [number, number], ate: readonly [number, number]): Promise<void> {
  const r = (await p.locator('#map').boundingBox())!;
  await p.mouse.move(r.x + r.width * de[0], r.y + r.height * de[1]);
  await p.mouse.down();
  await p.mouse.move(r.x + r.width * ate[0], r.y + r.height * ate[1], { steps: 12 });
  await p.mouse.up();
}
async function pintar(p: Page, ferramenta: string, pincel: number, de: readonly [number, number], ate: readonly [number, number]): Promise<void> {
  if ((await p.getAttribute(`#tool-${ferramenta}`, 'aria-pressed')) !== 'true') await p.click(`#tool-${ferramenta}`);
  await p.locator('.pincel').nth(pincel).click();
  await arrastar(p, de, ate);
  await p.keyboard.press('v');
  await desenhado(p);
}
const inteiro = async (p: Page): Promise<void> => {
  await p.click('#world-fit');
  await p.waitForTimeout(800);
  await desenhado(p);
};
const salvo = (p: Page): Promise<boolean> => chegou(p.waitForFunction(() => !document.getElementById('doc-status')!.classList.contains('unsaved'), undefined, { timeout: 20_000 }));
/** Fecha a janela do Maker como a pessoa e espera ela sumir. */
async function fechar(c: Computador): Promise<void> {
  const abertas = () => c.app.evaluate(({ BrowserWindow }, pedir) => {
    const dele = BrowserWindow.getAllWindows().filter((j) => j.webContents.getURL().startsWith('app://maker/'));
    if (pedir) for (const j of dele) j.close();
    return dele.length;
  }, true);
  for (let vez = 0; vez < 40 && (await abertas()) > 0; vez++) await new Promise((r) => setTimeout(r, 250));
}
/** Abre o Maker pelo castelo e passa pela tela de entrada, como a pessoa. */
async function abrirDeNovo(c: Computador): Promise<Page> {
  await noMotor(c, 'abrir', 'maker');
  const p = await janelaDe(c, 'maker');
  await p.click('[data-teste=entrada-abrir]');
  return p;
}
/** O "salvar como" do sistema responde com um caminho; o resto é o download de verdade. */
async function exportar(c: Computador, p: Page, caminho: string): Promise<boolean> {
  const janela = await c.app.browserWindow(p);
  await janela.evaluate((w, onde) => void w.webContents.session.once('will-download', (_e: unknown, item: { setSavePath(c: string): void }) => item.setSavePath(onde)), caminho);
  await p.click('#doc-export');
  return ateQue(() => {
    try {
      return statSync(caminho).size > 0 && identificar(new Uint8Array(readFileSync(caminho))).ok;
    } catch {
      return false;
    }
  }, 15_000);
}

try {
  // ① a conta, o app e um mundo
  let c = await ligar('a', `http://127.0.0.1:${porta}`);
  await criarConta(c, 'Ana', EMAIL, servidor.codigo());
  let m = await abrirApp(c, 'maker');
  await entrar(m, EMAIL);
  await doMaker(m);
  ok(true, 'o Maker se instala, entra na conta e abre um mundo');
  ok((await m.locator('.ekf-rodape').count()) === 0 && (await m.locator('#rodape').isHidden()), 'sem rodapé, como todo app no Desktop');
  // o mesmo mundo em toda rodada: as cores medidas são sempre as mesmas
  await m.fill('#world-seed', 'farol');
  await m.press('#world-seed', 'Enter');
  await chamarOMundo(m, 'Ilha do Farol');
  await inteiro(m);

  // ② desenhar
  const antes = await cor(m, 0.5, 0.5);
  await pintar(m, 'biome', 0, [0.4, 0.5], [0.6, 0.5]);
  const comMar = await cor(m, 0.5, 0.5);
  await pintar(m, 'biome', 2, [0.4, 0.5], [0.6, 0.5]);
  const deserto = await cor(m, 0.5, 0.5);
  ok(longe(comMar, deserto) > 60 && longe(antes, deserto) + longe(antes, comMar) > 60, `o pincel muda o mapa (antes ${antes}, mar ${comMar}, deserto ${deserto})`);
  await m.click('#tool-label');
  const r = (await m.locator('#map').boundingBox())!;
  await m.mouse.click(r.x + r.width * 0.5, r.y + r.height * 0.7);
  await m.fill('#label-new-name', 'Costa do Sal');
  await m.press('#label-new-name', 'Enter');
  ok(await m.locator('#label-form').isHidden(), 'o nome entra no mapa');
  await m.click('#doc-undo');
  ok(await m.isEnabled('#doc-redo'), 'desfazer');
  await m.click('#doc-redo');
  await m.keyboard.press('Control+s');
  ok(await salvo(m), `salvo ("${await m.textContent('#doc-cloud')}")`);
  await foto(m, 'desenhado');

  if (parte !== 'rede') {
    // ③ exportar
    ok(await exportar(c, m, exportado), 'exportar grava um .ekfr que se identifica');

    // ④ fechar a janela e abrir de novo
    await fechar(c);
    m = await abrirDeNovo(c);
    ok(await nomeDoMundo(m, 'Ilha do Farol'), 'fechado e aberto de novo, o mundo é o mesmo');
    await inteiro(m);
    ok(longe(await cor(m, 0.5, 0.5), deserto) < 25, 'com o deserto pintado');

    // ⑤ o arquivo, pelo menu: vira um mundo da lista
    await m.click('#doc-new');
    ok(await nomeDoMundo(m, 'Mundo sem nome'), 'um mundo novo');
    await m.setInputFiles('#doc-file', exportado);
    ok(await nomeDoMundo(m, 'Ilha do Farol'), 'importar abre o arquivo');
    await inteiro(m);
    ok(longe(await cor(m, 0.5, 0.5), deserto) < 25, 'com o desenho dele');

    // ⑥ o duplo clique no .ekfr, com o Maker aberto e com ele fechado
    const duploClique = () => c.app.evaluate(({ app }, caminho) => void app.emit('second-instance', {}, [process.execPath, caminho], '', {}), exportado);
    await m.click('#doc-new');
    await nomeDoMundo(m, 'Mundo sem nome');
    await duploClique();
    ok(await nomeDoMundo(m, 'Ilha do Farol'), 'o duplo clique abre o arquivo no Maker que já está aberto');
    await salvo(m);
    await fechar(c);
    await duploClique();
    m = await janelaDe(c, 'maker');
    ok(await nomeDoMundo(m, 'Ilha do Farol'), 'e, com ele fechado, abre o Maker com o arquivo');
  }
  if (parte !== 'arquivo') {
    await chamarOMundo(m, 'Ilha de antes da queda');
    await salvo(m);
    await m.waitForTimeout(1500);

    // ⑦ sem internet, desde o começo: o programa fecha, o servidor cai e tudo abre
    await c.app.close();
    await servidor.desligar();
    c = await ligar('a', `http://127.0.0.1:${porta}`);
    m = await abrirDeNovo(c);
    ok(await nomeDoMundo(m, 'Ilha de antes da queda', 25_000), 'sem internet, o Maker abre o mundo da última vez');
    await inteiro(m);
    ok(longe(await cor(m, 0.5, 0.5), deserto) < 25, 'com o desenho inteiro');
    await pintar(m, 'biome', 0, [0.4, 0.5], [0.6, 0.5]);
    ok(longe(await cor(m, 0.5, 0.5), comMar) < 40, 'e pinta');
    await chamarOMundo(m, 'Ilha sem rede');
    ok(await exportar(c, m, noTrabalho('sem-rede.ekfr')), 'exporta sem internet');
    await foto(m, 'sem-internet');
    await fechar(c);
    m = await abrirDeNovo(c);
    ok(await nomeDoMundo(m, 'Ilha sem rede', 25_000), 'e o que foi feito sem internet está lá ao abrir de novo');

    // ⑧ a internet volta, e outro computador recebe
    servidor = novoServidor();
    await servidor.ligar(porta);
    await m.click('#doc-save');
    const b = await ligar('b', `http://127.0.0.1:${porta}`);
    const mb = await abrirApp(b, 'maker');
    await entrar(mb, EMAIL);
    await doMaker(mb);
    await mb.click('#doc-open');
    ok(await chegou(mb.locator('#janelas').getByText('Ilha sem rede').first().waitFor({ timeout: 40_000 })), 'com a internet de volta, o outro computador recebe o que foi feito sem ela');
  }
} catch (e) {
  falhas.push(`parou: ${e instanceof Error ? e.message : String(e)}`);
  await printsDaFalha(prints);
} finally {
  await desligarTudo([() => servidor.desligar()]);
}
acabar('Maker no Desktop');
