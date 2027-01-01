// SPDX-License-Identifier: MPL-2.0
/**
 * A BORRACHA NO MAPA SORTEADO E O MUNDO VAZIO (DEC-067), no navegador: apaga relevo, mata e terra de um mundo de semente fixa,
 * volta ao original, começa um mundo só com o oceano e pinta nele. Tira os prints.
 *
 *   node scripts/abrir.ts maker --sem-abrir        (em outra janela)
 *   node apps/maker/conferir/apagar-do-mapa.ts <pasta-dos-prints> [--conta=coordenacao@exemplo.local]
 */
import { join } from 'node:path';
import { aparelho, conferir, contas, erros, saida, telas, terminar } from './apoio.ts';

const p = await aparelho('A', contas('coordenacao@exemplo.local', '').conta);
const foto = (nome: string) => p.screenshot({ path: join(saida, `${nome}.png`) });
const pronto = async () => {
  await p.waitForTimeout(400);
  await p.waitForFunction(() => (document.getElementById('loading') as HTMLElement).hidden, undefined, { timeout: 40_000 }).catch(() => undefined);
  await p.waitForTimeout(400);
};
/** As cores da tela num quadrado do mapa, para saber se ele mudou. */
const retrato = (x: number, y: number) =>
  p.evaluate(([x, y]) => {
    const c = document.getElementById('map') as HTMLCanvasElement;
    const k = c.width / c.clientWidth;
    return [...c.getContext('2d')!.getImageData(x! * k, y! * k, 40, 40).data].filter((_, i) => i % 41 === 0).join();
  }, [x, y] as const);
const arrastar = async (pontos: readonly (readonly [number, number])[]) => {
  const caixa = (await p.locator('#map').boundingBox())!;
  await p.mouse.move(caixa.x + pontos[0]![0], caixa.y + pontos[0]![1]);
  await p.mouse.down();
  for (const [x, y] of pontos.slice(1)) await p.mouse.move(caixa.x + x, caixa.y + y, { steps: 8 });
  await p.mouse.up();
  await p.mouse.move(caixa.x + 5, caixa.y + 5);
  await pronto();
};
const opcao = (n: number) => p.locator('#pinceis button').nth(n).click();

await p.click('#doc-new');
await p.waitForTimeout(1500);
await p.fill('#world-seed', 'alpes');
await p.press('#world-seed', 'Enter');
await p.click('#style-map');
await pronto();
await foto('1-sorteado');
const faixa = [[500, 330], [650, 330], [650, 400], [500, 400]] as const;
const antes = await retrato(570, 350);
await p.click('#tool-eraser');
await foto('2-borracha');
await arrastar(faixa);
const apagado = await retrato(570, 350);
conferir(apagado !== antes, 'a borracha mudou o mapa sorteado');
await foto('3-sem-relevo-nem-mata');
await p.click('#style-satellite');
await pronto();
await foto('3b-satelite');
await p.click('#style-map');
await opcao(4);
await arrastar([[720, 300], [760, 420]]);
await foto('4-terra-apagada');
await p.keyboard.press('Control+z');
await opcao(5);
await arrastar(faixa);
await pronto();
conferir((await retrato(570, 350)) === antes, '"Voltar ao original" trouxe o sorteado de volta, igual');

await p.click('#world-empty');
await p.waitForTimeout(1200);
await pronto();
await foto('5-vazio');
conferir(await p.locator('#tool-biome[aria-pressed="true"]').isVisible(), 'o mundo vazio começa com a ferramenta Terreno');
await arrastar([[300, 250], [650, 260], [700, 420], [400, 460], [320, 330], [560, 350]]);
await p.click('#tool-relief');
await arrastar([[400, 300], [560, 320]]);
await p.click('#tool-vegetation');
await arrastar([[420, 420], [600, 400]]);
await foto('6-terra-nova');
await p.click('#style-satellite');
await pronto();
await foto('6b-satelite');
await arrastar([[40, 560], [70, 600]]);
conferir(/mar|sea/.test((await p.textContent('#toast')) ?? ''), 'mata pintada no mar explica que falta a terra');
await p.click('#tool-eraser');
await telas(p, '7-tela');
conferir(erros.length === 0, 'sem erro na página nem rolagem lateral');
await terminar('Passou.');
