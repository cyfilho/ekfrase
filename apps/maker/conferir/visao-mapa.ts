// SPDX-License-Identifier: MPL-2.0
/**
 * A VISÃO MAPA no navegador (DEC-068): o mesmo lugar do mundo até o chão, com o tempo que a tela leva para ficar pronta em cada
 * zoom, no computador e no celular. Tira os prints.
 *
 *   node scripts/abrir.ts maker --sem-abrir        (em outra janela)
 *   node apps/maker/conferir/visao-mapa.ts <pasta-dos-prints> [--conta=coordenacao@exemplo.local]
 */
import { join } from 'node:path';
import { aparelho, conferir, contas, erros, saida, terminar } from './apoio.ts';

const p = await aparelho('A', contas('coordenacao@exemplo.local', '').conta);
const pronto = async (): Promise<number> => {
  const t = Date.now();
  await p.waitForTimeout(250);
  await p.waitForFunction(() => (document.getElementById('loading') as HTMLElement).hidden, undefined, { timeout: 60_000 });
  return Date.now() - t;
};
await p.click('#doc-new');
await p.waitForTimeout(1500);
await p.fill('#world-seed', 'alpes');
await p.press('#world-seed', 'Enter');
await p.click('#style-map');
for (const [nome, largura, altura, passos] of [['pc', 1366, 768, 9], ['celular', 390, 844, 5]] as const) {
  await p.setViewportSize({ width: largura, height: altura });
  await p.waitForTimeout(600);
  for (let n = 0; n < passos; n++) {
    const ms = await pronto();
    console.log(`${nome} ${n}: ${ms} ms`);
    conferir(ms < 20_000, `${nome}: o zoom ${n} ficou pronto`);
    await p.screenshot({ path: join(saida, `${nome}-${n}.png`) });
    const caixa = (await p.locator('#map').boundingBox())!;
    await p.mouse.move(caixa.x + caixa.width * 0.45, caixa.y + caixa.height * 0.5);
    for (let k = 0; k < (nome === 'pc' ? 6 : 1); k++) {
      await p.mouse.wheel(0, nome === 'pc' ? -240 : 600);
      await p.waitForTimeout(60);
    }
  }
}
conferir(erros.length === 0, `nenhum erro na página (${erros.join(' | ')})`);
await terminar();
