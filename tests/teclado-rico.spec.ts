// SPDX-License-Identifier: MPL-2.0
/**
 * A FOLHA RICA SÓ PELO TECLADO (W3, `docs/writer/PLANO.md` §16.4 e §16.7). NÃO é do Vitest: roda no `npm run teclado`, depois
 * do roteiro de sempre, contra um build do Writer feito com `VITE_WRITER_RICO=1` (o texto rico ligado, que o site ainda não tem).
 * Sem a ponte: a `escrita/servidor` responde que o núcleo está aberto (o resto da `/api` dá 404), então o app escreve sem conta
 * no núcleo e a cena nova nasce rica.
 *
 * O caminho: escrever sem conta → história, capítulo e cena → a folha rica (o editor rico, não o CodeMirror) → o travessão, a
 * quebra de cena pelo Enter numa linha com `***`, a lista pelo `- `, Ctrl+B e Ctrl+E, o menu de seleção, o painel Aa pela
 * paleta (o foco dentro, Corpo e Citação, Esc volta ao texto), o Tab que sai do texto, a ideia rápida, os modos foco e máquina,
 * o texto que fica depois de recarregar a página, o histórico formatado e a cena nova pelo Ctrl+Enter. Nenhum evento de mouse.
 * `EKFRASE_PRINTS_TECLADO=<pasta>` guarda os prints (PC e celular, claro e escuro).
 *
 * Sozinho, com o build rico no ar: `node tests/teclado-rico.spec.ts <url-do-writer>`.
 */
import type { Browser, Page } from 'playwright';
import { Roteiro, type Resultado } from './teclado.spec.ts';

const texto = (p: Page) => p.evaluate(() => document.querySelector('[data-teste="editor"]')?.textContent ?? '');
const tem = (p: Page, seletor: string) => p.evaluate((s) => !!document.querySelector(s), seletor);

async function prints(p: Page, pasta: string, nome: string): Promise<void> {
  for (const tema of ['claro', 'escuro'] as const) {
    await p.evaluate((t) => {
      localStorage.setItem('ekfrase.tema', t);
      document.documentElement.dataset['tema'] = t;
    }, tema);
    await p.emulateMedia({ colorScheme: tema === 'claro' ? 'light' : 'dark' });
    await p.waitForTimeout(150);
    await p.setViewportSize({ width: 1280, height: 820 });
    await p.screenshot({ path: `${pasta}/${nome}-pc-${tema}.png` });
    await p.setViewportSize({ width: 390, height: 844 });
    await p.waitForTimeout(150);
    await p.screenshot({ path: `${pasta}/${nome}-celular-${tema}.png` });
  }
  await p.setViewportSize({ width: 1280, height: 820 });
}

export async function percorrerFolhaRica(nav: Browser, base: string, falar: (linha: string) => void = console.log): Promise<Resultado> {
  const ctx = await nav.newContext({ viewport: { width: 1280, height: 820 }, locale: 'pt-BR' });
  await ctx.addInitScript(() => {
    const w = window as unknown as { __mouse: number };
    w.__mouse = 0;
    for (const ev of ['mousedown', 'mouseup', 'mousemove', 'pointerdown', 'pointermove', 'wheel', 'contextmenu', 'dragstart']) {
      addEventListener(ev, (e) => e.isTrusted && w.__mouse++, true);
    }
  });
  // o núcleo aberto a todos (como no site): sem conta, o Writer escreve no núcleo
  await ctx.route('**/api/v1/escrita/servidor', (rota) => rota.fulfill({ json: { ok: true, nucleo: true } }));
  const p = await ctx.newPage();
  const r = new Roteiro(p, falar);
  const erros: string[] = [];
  p.on('pageerror', (e) => erros.push(e.message));
  const pastaPrints = process.env['EKFRASE_PRINTS_TECLADO'];

  try {
    await p.goto(base, { waitUntil: 'networkidle' });
    if (await r.tabAte('entrada-outra-forma')) await r.tecla('Enter');
    r.ok(await r.esperar('tela-estante', 20_000), 'rico: escrever sem conta leva à estante (no núcleo)');

    if (await r.tabAte('nova-historia')) await r.tecla('Enter');
    r.ok(await r.esperar('tela-historia'), 'rico: história nova');
    if (await r.comando('novo-capitulo')) r.ok(await r.esperar('linha-capitulo'), 'rico: capítulo novo');
    if (!(await r.focoEm('linha-capitulo'))) await r.tabAte('linha-capitulo');
    await r.tecla('Control+Enter');
    r.ok(await r.esperar('linha-cena'), 'rico: cena nova');
    if (!(await r.focoEm('linha-cena'))) await r.tabAte('linha-cena');
    await r.tecla('Enter');
    r.ok(await r.esperar('tela-escrever'), 'rico: Enter abre a folha');
    r.ok(await p.waitForSelector('.fl-rico[data-teste="editor"]', { timeout: 15_000 }).then(() => true, () => false), 'rico: a cena nova abre na folha rica (o editor rico, não o CodeMirror)');
    r.ok(!(await tem(p, '.cm-content')), 'rico: nada do CodeMirror na folha rica');
    r.ok(await r.focoChega('editor'), 'rico: o foco já está no texto');
    await r.passo('rico: folha aberta');

    // ---- o travessão, a quebra de cena, a lista e as marcas
    await p.keyboard.type('Era uma vez -- disse ela -- uma folha.', { delay: 4 });
    r.ok((await texto(p)).includes('—'), 'rico: "--" virou travessão');
    r.ok(!(await texto(p)).includes('--'), 'rico: nenhum "--" sobrou');
    await r.tecla('Enter');
    await p.keyboard.type('***', { delay: 4 });
    await r.tecla('Enter');
    r.ok(await tem(p, '.fl-rico hr'), 'rico: Enter numa linha com *** vira a quebra de cena');
    await p.keyboard.type('- primeiro', { delay: 4 });
    r.ok(await tem(p, '.fl-rico ul[data-tipo="tracos"] li'), 'rico: "- " no começo da linha vira lista (resposta 1)');
    await r.tecla('Enter');
    await p.keyboard.type('segundo', { delay: 4 });
    await r.tecla('Tab');
    r.ok((await r.focoEm('editor')) && (await tem(p, '.fl-rico li ul')), 'rico: Tab no segundo item avança o item (o foco fica no texto)');
    const naLista = () =>
      p.evaluate(() => {
        const n = document.getSelection()?.anchorNode ?? null;
        const el = n && n.nodeType === 1 ? (n as Element) : (n?.parentElement ?? null);
        return el?.closest('li') !== null && el?.closest('li') !== undefined;
      });
    for (let i = 0; i < 4 && (await naLista()); i++) await r.tecla('Enter');
    r.ok(!(await naLista()), 'rico: Enter no item vazio sai da lista');
    await r.tecla('Control+b');
    await p.keyboard.type('forte', { delay: 4 });
    await r.tecla('Control+b');
    await r.tecla('Control+e');
    await p.keyboard.type(' leve', { delay: 4 });
    await r.tecla('Control+e');
    r.ok(await tem(p, '.fl-rico strong'), 'rico: Ctrl+B negrito');
    r.ok(await tem(p, '.fl-rico em'), 'rico: Ctrl+E itálico (o Ctrl+I é a ideia)');
    await p.waitForFunction(() => document.querySelector('[data-teste="gravacao"]')?.getAttribute('data-estado') === 'salvo', null, { timeout: 6000 }).catch(() => null);
    r.ok((await p.getAttribute('[data-teste="gravacao"]', 'data-estado')) === 'salvo', 'rico: o texto foi gravado');
    const palavras = (await p.textContent('[data-teste="palavras-cena"]')) ?? '';
    r.ok(/\b(1[0-9])\b/.test(palavras), `rico: as palavras da cena contadas no texto visível ("${palavras.trim()}")`);

    // ---- o menu de seleção
    await r.tecla('Shift+Home');
    r.ok(await r.esperar('menu-selecao', 3000), 'rico: selecionar mostra o menu de seleção');
    r.ok(await tem(p, '[data-teste="selecao-sublinhado"]'), 'rico: o menu tem o sublinhado');
    r.ok(!(await tem(p, '[data-teste="menu-selecao"] [data-teste="selecao-comentar"]')), 'rico: sem Comentar na folha rica (é a W4)');
    await r.tecla('Control+u');
    r.ok(await tem(p, '.fl-rico u'), 'rico: Ctrl+U sublinhado');
    await r.tecla('End');

    // ---- o painel Aa pela paleta
    if (await r.comando('aa')) {
      r.ok(await r.esperar('painel-aa', 3000), 'rico: paleta "Estilos do texto" abre o painel Aa');
      r.ok(await r.focoChega('aa-corpo'), 'rico: aberto pelo teclado, o foco vai ao painel');
      await r.passo('rico: painel Aa com o foco');
      r.ok(!(await tem(p, '[data-teste="painel-aa"] [data-teste^="aa-titulo"]')), 'rico: sem Título no Aa (resposta 2)');
      r.ok((await p.getAttribute('[data-teste="aa-corpo"]', 'aria-pressed')) === 'true', 'rico: Corpo marcado no parágrafo');
      await r.tecla('Tab');
      r.ok(await r.focoEm('aa-citacao'), 'rico: Tab anda no painel');
      await r.tecla('Enter');
      r.ok(await tem(p, '.fl-rico blockquote'), 'rico: Citação pelo Aa');
      r.ok((await p.getAttribute('[data-teste="aa-citacao"]', 'aria-pressed')) === 'true', 'rico: Citação marcada');
      await r.tecla('Shift+Tab');
      await r.tecla('Enter');
      r.ok(!(await tem(p, '.fl-rico blockquote')), 'rico: Corpo tira da citação');
      await r.tecla('Escape');
      r.ok(!(await tem(p, '[data-teste="painel-aa"]')), 'rico: Esc fecha o painel');
      r.ok(await r.focoChega('editor'), 'rico: Esc volta o foco ao texto');
    }

    // ---- Esc no texto mostra e esconde o topo (o ProseMirror não fica com ele; W4)
    {
      const escondido = () => p.evaluate(() => document.querySelector('.folha-topo')?.classList.contains('escondido') ?? null);
      const antes = await escondido();
      await r.tecla('Escape');
      await p.waitForTimeout(150);
      r.ok(antes !== null && (await escondido()) === !antes, 'rico: Esc no texto alterna o topo');
      await r.tecla('Escape');
      await p.waitForTimeout(150);
      r.ok((await escondido()) === antes, 'rico: Esc de novo volta como estava');
      if (!(await r.focoEm('editor'))) await r.comando('voltar-texto');
    }

    // ---- Tab sai do texto (fora de lista)
    await r.tecla('Tab');
    r.ok(!(await r.focoEm('editor')), 'rico: Tab sai do texto');
    await r.passo('rico: depois do Tab');
    if (await r.comando('voltar-texto')) r.ok(await r.focoChega('editor'), 'rico: paleta "voltar ao texto"');

    // ---- a ideia rápida
    await r.tecla('Control+i');
    if (await r.esperar('ideia-texto', 3000)) {
      await r.passo('rico: Ctrl+I abre a ideia rápida', 'ideia-rapida');
      await r.tecla('Escape');
      await p.waitForTimeout(200);
    } else r.ok(false, 'rico: Ctrl+I não abriu a ideia rápida');

    // ---- os modos
    if (await r.comando('modo-foco')) {
      await p.waitForTimeout(200);
      r.ok(await tem(p, '.fl-rico.modo-foco .fl-atual'), 'rico: modo foco (o bloco atual em destaque)');
      await r.comando('modo-foco');
    }
    if (await r.comando('modo-maquina')) {
      await p.waitForTimeout(200);
      r.ok(await tem(p, '.fl-rico.modo-maquina'), 'rico: modo máquina de escrever');
      await r.comando('modo-maquina');
    }
    if (pastaPrints) {
      await r.comando('voltar-texto');
      await prints(p, pastaPrints, 'folha-rica');
      if (await r.comando('aa')) {
        await prints(p, pastaPrints, 'folha-rica-aa');
        await r.tecla('Escape');
      }
    }

    // ---- o texto fica depois de recarregar (a mesma cena, no editor rico)
    const antes = await texto(p);
    await p.waitForFunction(() => document.querySelector('[data-teste="gravacao"]')?.getAttribute('data-estado') === 'salvo', null, { timeout: 6000 }).catch(() => null);
    await p.reload({ waitUntil: 'networkidle' });
    r.ok(await p.waitForSelector('.fl-rico[data-teste="editor"]', { timeout: 20_000 }).then(() => true, () => false), 'rico: recarregada, a cena abre de novo na folha rica');
    await p.waitForFunction((t) => (document.querySelector('[data-teste="editor"]')?.textContent ?? '') === t, antes, { timeout: 5000 }).catch(() => null);
    r.ok((await texto(p)) === antes, 'rico: o texto continua igual depois de recarregar');
    r.ok((await tem(p, '.fl-rico hr')) && (await tem(p, '.fl-rico strong')), 'rico: a quebra de cena e o negrito ficaram');

    // ---- a cena nova pelo Ctrl+Enter
    const endereco = p.url();
    if (!(await r.focoChega('editor'))) await r.comando('voltar-texto');
    await r.tecla('Control+Enter');
    await p.waitForFunction((u) => location.href !== u, endereco, { timeout: 6000 }).catch(() => null);
    r.ok(p.url() !== endereco && p.url().includes('/escrever/'), 'rico: Ctrl+Enter abre a cena nova');
    r.ok(await p.waitForSelector('.fl-rico[data-teste="editor"]', { timeout: 15_000 }).then(() => true, () => false), 'rico: a cena nova também é rica');
    await p.keyboard.type('Outra cena.', { delay: 4 });
    await p.waitForFunction(() => document.querySelector('[data-teste="gravacao"]')?.getAttribute('data-estado') === 'salvo', null, { timeout: 6000 }).catch(() => null);

    // ---- o histórico mostra a versão formatada
    await p.goBack({ waitUntil: 'networkidle' });
    await p.waitForSelector('.fl-rico[data-teste="editor"]', { timeout: 15_000 }).catch(() => null);
    if (await r.comando('historico')) {
      r.ok(await r.esperar('tela-historico'), 'rico: paleta "histórico"');
      r.ok(await p.waitForSelector('[data-teste="texto-versao"].fl-versao hr', { timeout: 5000 }).then(() => true, () => false), 'rico: o histórico mostra o texto formatado (a quebra de cena)');
      r.ok(await tem(p, '[data-teste="texto-versao"] strong'), 'rico: e o negrito');
      await r.passo('rico: histórico');
      if (pastaPrints) await prints(p, pastaPrints, 'historico-rico');
    }

    r.ok((await r.mouse()) === 0, `rico: nenhum evento de mouse (${await r.mouse()})`);
    r.ok(erros.length === 0, `rico: nenhum erro na página (${erros.join(' | ')})`);
  } catch (e) {
    r.ok(false, `rico: o roteiro parou: ${(e as Error).message.split('\n')[0]}`);
  } finally {
    await ctx.close();
  }
  return { passos: r.passos, falhas: r.falhas };
}

// sozinho: node tests/teclado-rico.spec.ts <url-do-writer>
if (process.argv[1]?.endsWith('teclado-rico.spec.ts')) {
  const url = process.argv[2];
  if (!url) {
    console.error('uso: node tests/teclado-rico.spec.ts <url-do-writer>');
    process.exit(2);
  }
  const { chromium } = await import('playwright');
  const nav = await chromium.launch();
  const r = await percorrerFolhaRica(nav, url);
  await nav.close();
  console.log(r.falhas.length ? `\n${r.falhas.length} de ${r.passos} passos falharam.` : `\nFolha rica: ${r.passos} passos, tudo certo.`);
  process.exit(r.falhas.length ? 1 : 0);
}
