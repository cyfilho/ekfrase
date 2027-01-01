// SPDX-License-Identifier: MPL-2.0
/**
 * O Writer INTEIRO só pelo teclado (docs/writer/PLANO.md §2.4). Nenhum evento de mouse: o roteiro só
 * aperta teclas, e a página conta qualquer mousedown/pointermove/wheel de verdade (tem de dar zero).
 * A cada passo confere que o foco está num elemento VISÍVEL (nunca o <body>) e com o anel de foco.
 *
 * Não é teste do Vitest (o `vitest.config.ts` deixa os *.spec.ts de fora): roda com o build e o
 * `vite preview` do Writer, por `npm run teclado` (scripts/teclado.ts), que sobe tudo numa porta
 * livre, roda e desliga. Sozinho, com o app já no ar: `node tests/teclado.spec.ts <url-do-writer>`.
 *
 * Sem conta (o CI não tem a ponte): a tela inicial → "escrever sem conta" → estante → história,
 * capítulo e cenas → mover com Alt+setas → escrever → gavetas e janelas → personagens, ideias,
 * histórico → as notas (X7-3: Alt+N, virar ideia) → exportar.
 */
import type { Browser, Page } from 'playwright';

export interface Resultado {
  passos: number;
  falhas: string[];
}

type Foco = { ok: boolean; descricao: string; anel: boolean; dentroDe: string | null };

export class Roteiro {
  passos = 0;
  falhas: string[] = [];
  readonly p: Page;
  readonly falar: (linha: string) => void;
  constructor(p: Page, falar: (linha: string) => void) {
    this.p = p;
    this.falar = falar;
  }

  ok(cond: boolean, msg: string): void {
    this.passos++;
    this.falar(`${cond ? 'ok ' : 'XX '} ${msg}`);
    if (!cond) this.falhas.push(msg);
  }

  /** Onde está o foco agora (e se ele é visível e tem anel). */
  async foco(): Promise<Foco> {
    return this.p.evaluate(() => {
      const el = document.activeElement as HTMLElement | null;
      if (!el || el === document.body || el === document.documentElement) return { ok: false, descricao: el ? el.tagName.toLowerCase() : 'nada', anel: false, dentroDe: null };
      const r = el.getBoundingClientRect();
      const css = getComputedStyle(el);
      const visivel =
        el.isConnected && r.width > 0 && r.height > 0 && el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }) && r.bottom > 0 && r.right > 0 && r.top < innerHeight && r.left < innerWidth;
      // a folha de escrever e o texto da nota (o editor rico, N2) mostram o cursor piscando, não o anel
      const editor = el.classList.contains('cm-content') || el.classList.contains('ProseMirror');
      const anel = editor || (css.outlineStyle !== 'none' && parseFloat(css.outlineWidth) >= 2) || css.boxShadow !== 'none';
      const teste = el.getAttribute('data-teste') ?? el.closest('[data-teste]')?.getAttribute('data-teste') ?? '';
      const descricao = `${el.tagName.toLowerCase()}${el.id ? `#${el.id}` : ''}${teste ? `[${teste}]` : ''} "${(el.getAttribute('aria-label') ?? el.textContent ?? '').trim().slice(0, 40)}"`;
      const camada = el.closest('.camada');
      return { ok: visivel, descricao, anel, dentroDe: camada ? (camada.getAttribute('data-teste') ?? 'camada') : null };
    });
  }

  /** Confere o foco depois de um passo. `dentro` = o foco tem de estar dentro dessa janela/gaveta. */
  async passo(nome: string, dentro?: string): Promise<void> {
    await this.p.waitForTimeout(120);
    const f = await this.foco();
    const certo = f.ok && f.anel && (dentro === undefined || f.dentroDe === dentro);
    this.ok(
      certo,
      `${nome}: foco em ${f.descricao}${f.ok ? '' : ' (INVISÍVEL ou perdido)'}${f.anel ? '' : ' (sem anel)'}${dentro && f.dentroDe !== dentro ? ` (fora de "${dentro}")` : ''}`,
    );
  }

  async tecla(k: string, vezes = 1): Promise<void> {
    for (let i = 0; i < vezes; i++) await this.p.keyboard.press(k);
  }

  async esperar(teste: string, ms = 8000): Promise<boolean> {
    return this.p.waitForSelector(`[data-teste="${teste}"]`, { timeout: ms }).then(
      () => true,
      () => false,
    );
  }

  /** O foco está no elemento `teste`? */
  async focoEm(teste: string): Promise<boolean> {
    return this.p.evaluate((x) => document.activeElement?.getAttribute('data-teste') === x, teste);
  }

  /**
   * O foco chega no elemento `teste` (até 2,5 s)? O foco de uma tela nova vem um quadro depois: no Linux do CI, com o
   * Xvfb, conferir no mesmo instante falhava de vez em quando. Quem já está certo responde na hora.
   */
  async focoChega(teste: string): Promise<boolean> {
    return this.p
      .waitForFunction((x) => document.activeElement?.getAttribute('data-teste') === x, teste, { timeout: 2500, polling: 50 })
      .then(
        () => true,
        () => false,
      );
  }

  /**
   * Tab (ou Shift+Tab, se o elemento está antes do foco na página) até o foco chegar no elemento
   * `teste`, conferindo o foco a cada tecla.
   */
  async tabAte(teste: string, max = 60): Promise<boolean> {
    const reverso = await this.p.evaluate((x) => {
      const alvo = document.querySelector(`[data-teste="${x}"]`);
      const a = document.activeElement;
      return !!alvo && !!a && a !== document.body && !!(alvo.compareDocumentPosition(a) & Node.DOCUMENT_POSITION_FOLLOWING);
    }, teste);
    for (let i = 0; i < max; i++) {
      if (await this.focoEm(teste)) return true;
      await this.p.keyboard.press(reverso ? 'Shift+Tab' : 'Tab');
      const f = await this.foco();
      if (!f.ok || !f.anel) {
        this.ok(false, `Tab procurando "${teste}": foco em ${f.descricao}${f.ok ? ' (sem anel)' : ' (INVISÍVEL ou perdido)'}`);
        return false;
      }
    }
    this.ok(false, `Tab não chegou em "${teste}"`);
    return false;
  }

  /** Ctrl+K, desce pela lista até o comando `id` e aperta Enter. */
  async comando(id: string): Promise<boolean> {
    await this.p.keyboard.press('Control+k');
    if (!(await this.esperar('paleta-busca', 3000))) {
      this.ok(false, `Ctrl+K não abriu a paleta (para "${id}")`);
      return false;
    }
    await this.passo(`Ctrl+K abre a paleta (${id})`, 'paleta');
    for (let i = 0; i < 80; i++) {
      const ativo = await this.p.getAttribute('[data-teste="paleta-busca"]', 'aria-activedescendant');
      if (ativo === `paleta-${id}`) {
        await this.p.keyboard.press('Enter');
        await this.p.waitForTimeout(150);
        return true;
      }
      await this.p.keyboard.press('ArrowDown');
    }
    this.ok(false, `o comando "${id}" não está na paleta`);
    await this.p.keyboard.press('Escape');
    return false;
  }

  async ordem(): Promise<string[]> {
    return this.p.$$eval('[data-teste="linha-cena"]', (l) => l.map((x) => x.getAttribute('data-item') ?? ''));
  }

  async itemComFoco(): Promise<string | null> {
    return this.p.evaluate(() => document.activeElement?.getAttribute('data-item') ?? null);
  }

  async mouse(): Promise<number> {
    return this.p.evaluate(() => (window as unknown as { __mouse: number }).__mouse);
  }
}

const ORDEM_DOS_PAPEIS = ['leitor', 'comentador', 'escritor', 'admin'];

/**
 * RA-4/M3: mudar o papel de alguém na janela Compartilhar só com o teclado assina UMA entrada `papel`, e só no
 * "Salvar papel"; o foco volta ao <select> depois. Precisa da ponte (a janela só abre com conta e com membros): quem
 * chama é o roteiro de dois navegadores (`apps/writer/conferir/colaboracao.ts`), com a janela Compartilhar já aberta
 * pelo dono e o papel atual do membro pelo menos dois passos longe de `alvo` (o caso das setas que passavam por outro papel).
 */
export async function percorrerPapelPeloTeclado(p: Page, alvo: string, falar: (linha: string) => void = console.log): Promise<Resultado> {
  const r = new Roteiro(p, falar);
  let assinou = 0;
  const contar = (q: { method(): string; url(): string }) => {
    if (q.method() === 'POST' && /\/api\/v1\/docs\/membros(\?|$)/.test(q.url())) assinou++;
  };
  p.on('request', contar);
  try {
    if (!(await r.tabAte('membro-papel'))) return r;
    await r.passo('compartilhar: o papel do membro focado', 'compartilhar');
    const antes = await p.$eval('[data-teste="membro-papel"]', (el) => (el as HTMLSelectElement).value);
    // o papel vizinho: uma seta para o outro lado antes, para passar por um papel que não é o escolhido (o administrador, por
    // exemplo, que assinado sem querer entregaria a história toda)
    let de = ORDEM_DOS_PAPEIS.indexOf(antes);
    const para = ORDEM_DOS_PAPEIS.indexOf(alvo);
    if (Math.abs(para - de) === 1 && ORDEM_DOS_PAPEIS[de - (para - de)]) {
      await r.tecla(para > de ? 'ArrowUp' : 'ArrowDown');
      de -= para - de;
    }
    const passos = para - de;
    r.ok(Math.abs(passos) >= 2, `compartilhar: de "${antes}" a "${alvo}" passa por outro papel (${passos} setas)`);
    await r.tecla(passos < 0 ? 'ArrowUp' : 'ArrowDown', Math.abs(passos));
    await p.waitForTimeout(600);
    const escolhido = await p.$eval('[data-teste="membro-papel"]', (el) => (el as HTMLSelectElement).value);
    r.ok(escolhido === alvo, `compartilhar: as setas escolhem "${alvo}" (está "${escolhido}")`);
    r.ok(assinou === 0, `compartilhar: as setas não assinam nada (${assinou} entradas)`);
    await r.passo('compartilhar: o foco fica no papel depois das setas', 'compartilhar');
    r.ok(await r.esperar('membro-papel-salvar', 2000), 'compartilhar: aparece "Salvar papel"');
    await r.tecla('Tab');
    r.ok(await r.focoChega('membro-papel-salvar'), 'compartilhar: Tab leva a "Salvar papel"');
    await r.passo('compartilhar: "Salvar papel" focado', 'compartilhar');
    await r.tecla('Enter');
    const sumiu = await p.waitForSelector('[data-teste="membro-papel-salvar"]', { state: 'detached', timeout: 20_000 }).then(
      () => true,
      () => false,
    );
    r.ok(sumiu, 'compartilhar: "Salvar papel" some quando o papel novo vale');
    r.ok(await r.focoChega('membro-papel'), 'compartilhar: o foco volta ao papel depois de salvar');
    await r.passo('compartilhar: o foco no papel depois de salvar', 'compartilhar');
    const depois = await p.$eval('[data-teste="membro-papel"]', (el) => (el as HTMLSelectElement).value);
    r.ok(depois === alvo, `compartilhar: o papel salvo é "${alvo}" (está "${depois}")`);
    r.ok(assinou === 1, `compartilhar: uma entrada "papel" só (${assinou})`);
  } finally {
    p.off('request', contar);
  }
  return r;
}

/** Tab até o foco cair num elemento que case com o seletor CSS (quando há vários com o mesmo `data-teste`). */
async function tabAteSeletor(r: Roteiro, seletor: string, max = 60): Promise<boolean> {
  for (let i = 0; i < max; i++) {
    if (await r.p.evaluate((s) => document.activeElement?.matches(s) === true, seletor)) return true;
    await r.tecla('Tab');
  }
  r.ok(false, `Tab não chegou em "${seletor}"`);
  return false;
}

/** O foco chega num elemento que case com o seletor CSS (até `ms`)? */
async function focoChegaEm(r: Roteiro, seletor: string, ms = 20_000): Promise<boolean> {
  return r.p
    .waitForFunction((s) => document.activeElement?.matches(s) === true, seletor, { timeout: ms, polling: 100 })
    .then(
      () => true,
      () => false,
    );
}

/**
 * RA-4/B4: depois de cada ação da janela Compartilhar, o foco fica no mesmo botão (se a linha fica) ou vai ao título da seção (se
 * a linha some), nunca no <body>. Precisa da ponte (quem chama é o `apps/writer/conferir/colaboracao.ts`), com a janela aberta
 * pelo dono, um membro só além dele, um capítulo aberto e um fechado (o segundo da lista). Termina TIRANDO o membro.
 */
export async function percorrerAcoesDoCompartilhar(p: Page, falar: (linha: string) => void = console.log): Promise<Resultado> {
  const r = new Roteiro(p, falar);
  const dentro = 'compartilhar';

  // 1. "Acesso" abre o editor; Cancelar fecha e o foco volta ao "Acesso"
  if (!(await r.tabAte('membro-escopos'))) return r;
  await r.tecla('Enter');
  r.ok(await r.esperar('editor-escopos', 5000), 'compartilhar: "Acesso" abre o editor do acesso');
  if (!(await r.tabAte('membro-escopos-cancelar'))) return r;
  await r.tecla('Enter');
  r.ok(await r.focoChega('membro-escopos'), 'compartilhar: Cancelar no editor do acesso devolve o foco ao "Acesso"');
  await r.passo('compartilhar: o foco no "Acesso" depois de cancelar', dentro);

  // 2. abrir e fechar de novo o capítulo fechado: o foco fica no mesmo botão (a linha fica)
  const botaoCap = '[data-teste="compartilhar-capitulos"] li:nth-child(2) [data-teste="capitulo-fechar"]';
  const fechadoAntes = await p.$eval('[data-teste="compartilhar-capitulos"] li:nth-child(2)', (el) => el.textContent ?? '');
  if (!(await tabAteSeletor(r, botaoCap))) return r;
  await r.tecla('Enter');
  await p.waitForFunction((t) => (document.querySelector('[data-teste="compartilhar-capitulos"] li:nth-child(2)')?.textContent ?? '') !== t, fechadoAntes, { timeout: 30_000 }).catch(() => undefined);
  r.ok(await focoChegaEm(r, botaoCap), 'compartilhar: abrir o capítulo deixa o foco no mesmo botão');
  await r.passo('compartilhar: o foco no botão do capítulo depois de abrir', dentro);
  // fechar pergunta o que os outros veem (B7), com "não vê nada" marcada e o foco nela; Cancelar devolve o foco ao botão
  await r.tecla('Enter');
  r.ok(await r.focoChega('fechar-nada'), 'compartilhar: fechar o capítulo pergunta o que os outros veem, com "não vê nada" marcada');
  await r.passo('compartilhar: a escolha antes de fechar o capítulo', dentro);
  if (!(await r.tabAte('fechar-cancelar'))) return r;
  await r.tecla('Enter');
  r.ok(await focoChegaEm(r, botaoCap), 'compartilhar: Cancelar a escolha devolve o foco ao botão do capítulo');
  await r.tecla('Enter');
  await r.focoChega('fechar-nada');
  await r.tecla('Enter');
  await p.waitForFunction((t) => (document.querySelector('[data-teste="compartilhar-capitulos"] li:nth-child(2)')?.textContent ?? '') === t, fechadoAntes, { timeout: 60_000 }).catch(() => undefined);
  r.ok((await p.$('[data-teste="compartilhar-erro"]')) === null, 'compartilhar: esconder de novo o capítulo reaberto não dá erro');
  r.ok(await focoChegaEm(r, botaoCap), 'compartilhar: fechar o capítulo (depois da escolha) deixa o foco no mesmo botão');
  await r.passo('compartilhar: o foco no botão do capítulo depois de fechar', dentro);

  // 3. criar um convite: o foco vai ao link; cancelar o convite: a linha some e o foco vai ao título que fica
  if (!(await r.tabAte('convite-criar'))) return r;
  await r.tecla('Enter');
  r.ok(await r.focoChega('convite-link').then((x) => x || focoChegaEm(r, '[data-teste="convite-link"]')), 'compartilhar: criar o convite leva o foco ao link');
  await r.passo('compartilhar: o foco no link do convite', dentro);
  if (!(await r.esperar('convite-cancelar-aberto', 15_000))) {
    r.ok(false, 'compartilhar: o convite novo aparece nos convites abertos');
    return r;
  }
  const abertos = await p.$$eval('[data-teste="convite-cancelar-aberto"]', (l) => l.length);
  if (!(await r.tabAte('convite-cancelar-aberto'))) return r;
  await r.tecla('Enter');
  const titulo = abertos > 1 ? '[data-teste="titulo-convites"]' : '[data-teste="titulo-convidar"]';
  r.ok(await focoChegaEm(r, titulo), `compartilhar: cancelar o convite leva o foco ao título (${titulo})`);
  await p.waitForFunction((n) => document.querySelectorAll('[data-teste="convite-cancelar-aberto"]').length === n - 1, abertos, { timeout: 30_000 }).catch(() => undefined);
  await r.passo('compartilhar: o foco no título depois de cancelar o convite', dentro);

  // 4. tirar o membro (com a pergunta): a linha some e o foco vai ao título "Membros"
  if (!(await r.tabAte('membro-tirar'))) return r;
  await r.tecla('Enter');
  if (!(await r.esperar('confirmar-sim', 5000))) {
    r.ok(false, 'compartilhar: "Tirar" pergunta antes');
    return r;
  }
  await r.tecla('Enter');
  r.ok(await focoChegaEm(r, '[data-teste="titulo-membros"]', 30_000), 'compartilhar: tirar o membro leva o foco ao título "Membros"');
  await p.waitForFunction(() => document.querySelectorAll('[data-teste="membro-tirar"]').length === 0, undefined, { timeout: 30_000 }).catch(() => undefined);
  await r.passo('compartilhar: o foco no título "Membros" depois de tirar', dentro);
  return r;
}

export async function percorrer(nav: Browser, base: string, falar: (linha: string) => void = console.log): Promise<Resultado> {
  const ctx = await nav.newContext({ viewport: { width: 1280, height: 820 }, locale: 'pt-BR', acceptDownloads: true });
  // a página conta todo evento de mouse de verdade (o roteiro não pode emitir nenhum)
  await ctx.addInitScript(() => {
    const w = window as unknown as { __mouse: number };
    w.__mouse = 0;
    for (const ev of ['mousedown', 'mouseup', 'mousemove', 'pointerdown', 'pointermove', 'wheel', 'contextmenu', 'dragstart']) {
      addEventListener(ev, (e) => e.isTrusted && w.__mouse++, true);
    }
  });
  const p = await ctx.newPage();
  const r = new Roteiro(p, falar);
  const errosDaPagina: string[] = [];
  p.on('pageerror', (e) => errosDaPagina.push(e.message));

  try {
    await p.goto(base, { waitUntil: 'networkidle' });

    // ---- a tela inicial: "escrever sem conta"
    if (await r.tabAte('entrada-outra-forma')) {
      await r.passo('tela inicial: "escrever sem conta"');
      await r.tecla('Enter');
    }
    r.ok(await r.esperar('tela-estante'), 'Enter leva à estante');
    await r.passo('estante aberta');

    // ---- os links do topo
    for (const [link, tela] of [
      ['nav-ideias', 'tela-ideias'],
      ['nav-notas', 'tela-notas'],
      ['nav-arquivos', 'tela-arquivos'],
      ['nav-estante', 'tela-estante'],
    ] as const) {
      if (!(await r.tabAte(link))) continue;
      await r.tecla('Enter');
      r.ok(await r.esperar(tela), `link "${link}" pelo teclado`);
      await r.passo(`${tela} aberta`);
    }

    // ---- nova história
    if (await r.tabAte('nova-historia')) await r.tecla('Enter');
    r.ok(await r.esperar('tela-historia'), 'Enter em "Nova história" abre a história');
    await r.passo('história nova aberta');

    // ---- capítulo e cenas (paleta, Ctrl+Enter)
    if (await r.comando('novo-capitulo')) {
      r.ok(await r.esperar('linha-capitulo'), 'paleta: "novo capítulo" criou o capítulo');
      await r.passo('depois de criar o capítulo');
    }
    if (!(await r.focoEm('linha-capitulo'))) await r.tabAte('linha-capitulo');
    await r.tecla('Control+Enter');
    r.ok(await r.esperar('linha-cena'), 'Ctrl+Enter no capítulo cria a cena');
    await r.passo('cena nova');
    r.ok(await r.focoEm('linha-cena'), 'o foco foi para a cena nova');
    await r.tecla('Control+Enter');
    await p.waitForFunction(() => document.querySelectorAll('[data-teste="linha-cena"]').length === 2, null, { timeout: 5000 }).catch(() => null);
    const antes = await r.ordem();
    r.ok(antes.length === 2, `Ctrl+Enter na cena cria outra abaixo (${antes.length} cenas)`);
    await r.passo('segunda cena');
    const movida = await r.itemComFoco();
    r.ok(movida === antes[1], 'o foco está na segunda cena');

    // ---- mover com Alt+setas
    await r.tecla('Alt+ArrowUp');
    await p.waitForTimeout(400);
    r.ok((await r.ordem())[0] === movida, 'Alt+↑ subiu a cena');
    await r.passo('depois de Alt+↑');
    r.ok((await r.itemComFoco()) === movida, 'o foco seguiu a cena movida');
    await r.tecla('Alt+ArrowDown');
    await p.waitForTimeout(400);
    r.ok((await r.ordem())[1] === movida, 'Alt+↓ desceu a cena');
    await r.passo('depois de Alt+↓');
    await r.tecla('Alt+ArrowLeft');
    await p.waitForTimeout(400);
    await r.passo('depois de Alt+← (a cena sai do capítulo)');
    r.ok((await r.itemComFoco()) === movida, 'o foco seguiu a cena que saiu do capítulo');
    await r.tecla('Alt+ArrowRight');
    await p.waitForTimeout(400);
    await r.passo('depois de Alt+→ (a cena volta a um capítulo)');
    await r.tecla('ArrowUp');
    await r.passo('↑ anda na árvore');
    await r.tecla('ArrowDown');
    await r.passo('↓ anda na árvore');

    // ---- renomear com F2
    await r.tecla('F2');
    if (await r.esperar('renomear-nome', 3000)) {
      await r.passo('F2 abre o renomear', 'renomear');
      await p.keyboard.press('Control+a');
      await p.keyboard.type('A chegada');
      await r.tecla('Enter');
      await p.waitForTimeout(300);
      await r.passo('depois de renomear');
    } else r.ok(false, 'F2 não abriu o renomear');

    // ---- a ficha (gaveta)
    if (await r.comando('ficha')) {
      await r.passo('a ficha da história abre com o foco dentro', 'gaveta-ficha');
      await r.tecla('Escape');
      await r.passo('Esc fecha a ficha e devolve o foco');
    }

    // ---- escrever
    if (!(await r.focoEm('linha-cena'))) await r.tabAte('linha-cena');
    await r.tecla('Enter');
    r.ok(await r.esperar('tela-escrever'), 'Enter na cena abre a folha');
    await p.waitForSelector('[data-teste="editor"]');
    await r.passo('folha aberta: o foco está no texto');
    r.ok(await r.focoEm('editor'), 'o foco já está no texto');
    await p.keyboard.type('Era uma vez -- disse ela -- uma folha.', { delay: 4 });
    await p.waitForFunction(() => document.querySelector('[data-teste="gravacao"]')?.getAttribute('data-estado') === 'salvo', null, { timeout: 5000 }).catch(() => null);
    r.ok((await p.getAttribute('[data-teste="gravacao"]', 'data-estado')) === 'salvo', 'o texto foi gravado');
    r.ok(((await p.textContent('[data-teste="editor"]')) ?? '').includes('—'), '"--" virou travessão');
    await r.tecla('Escape');
    await r.passo('Esc na folha (o topo)');
    if (await r.tabAte('abrir-notas', 20)) {
      await r.tecla('Enter');
      await r.passo('notas da cena (gaveta) com o foco dentro', 'gaveta-notas');
      await r.tecla('Escape');
      await r.passo('Esc fecha as notas e devolve o foco');
    }
    if (await r.comando('voltar-texto')) await r.passo('paleta: "voltar ao texto"');
    await r.tecla('Control+i');
    if (await r.esperar('ideia-texto', 3000)) {
      await r.passo('Ctrl+I: ideia rápida', 'ideia-rapida');
      await p.keyboard.type('Um farol que acende sozinho');
      await r.tecla('Enter');
      await p.waitForTimeout(300);
      await r.passo('a ideia rápida fecha e o foco volta');
    } else r.ok(false, 'Ctrl+I não abriu a ideia rápida');
    if (await r.comando('modo-foco')) await r.passo('paleta: modo foco');
    if (await r.comando('modo-foco')) await r.passo('paleta: modo foco desligado');

    // ---- escrever sem menus (PLANO §6.5 item 4): Alt+M esconde o topo e o rodapé; Esc os traz; Alt+M desliga
    const menus = () =>
      p.evaluate(() => {
        const topo = document.querySelector('[data-teste="folha-topo"]');
        const rodape = document.querySelector('[data-teste="folha-rodape"]');
        return { topoEscondido: topo?.classList.contains('escondido') === true, rodape: rodape ? getComputedStyle(rodape).opacity : '?' };
      });
    await p.waitForTimeout(1800);
    await r.tecla('Alt+m');
    await p.waitForTimeout(700);
    const sem = await menus();
    r.ok(sem.topoEscondido && sem.rodape === '0', `Alt+M: o topo e o rodapé somem (${JSON.stringify(sem)})`);
    const prints = process.env['EKFRASE_PRINTS_TECLADO'];
    if (prints) await p.screenshot({ path: `${prints}/folha-sem-menus.png` });
    r.ok(await r.focoEm('editor'), 'Alt+M: o foco continua no texto');
    await r.tecla('Escape');
    await p.waitForTimeout(700);
    const volta = await menus();
    r.ok(!volta.topoEscondido && volta.rodape === '1', `Esc traz o topo e o rodapé de volta (${JSON.stringify(volta)})`);
    if (prints) await p.screenshot({ path: `${prints}/folha-menus-voltaram.png` });
    await r.tecla('Alt+m');
    await p.waitForTimeout(700);
    const aberto = await menus();
    r.ok(!aberto.topoEscondido && aberto.rodape === '1', `Alt+M de novo desliga o modo (${JSON.stringify(aberto)})`);
    await r.passo('o foco segue visível depois do modo sem menus');
    // a tela cheia (F11 ou o botão do topo): o foco não sai do texto, e o botão diz o que faz
    const tela = () => p.evaluate(() => ({ cheia: document.fullscreenElement !== null, botao: document.querySelector('[data-teste="folha-tela-cheia"]')?.getAttribute('aria-pressed') ?? 'sem botão' }));
    await r.tecla('F11');
    await p.waitForTimeout(500);
    const ligada = await tela();
    r.ok(ligada.cheia && ligada.botao === 'true', `F11 liga a tela cheia (${JSON.stringify(ligada)})`);
    r.ok(await r.focoEm('editor'), 'F11: o foco continua no texto');
    if (prints) await p.screenshot({ path: `${prints}/folha-tela-cheia.png` });
    await r.tecla('F11');
    await p.waitForTimeout(500);
    const desligada = await tela();
    r.ok(!desligada.cheia && desligada.botao === 'false', `F11 de novo sai dela (${JSON.stringify(desligada)})`);
    if (await r.comando('historico')) {
      r.ok(await r.esperar('tela-historico'), 'paleta: histórico da cena');
      await r.passo('histórico aberto');
    }
    if (await r.comando('estante')) {
      r.ok(await r.esperar('tela-estante'), 'paleta: estante');
      await r.passo('estante');
    }
    if (await r.tabAte('livro')) await r.tecla('Enter');
    r.ok(await r.esperar('tela-historia'), 'Enter no livro abre a história');
    await r.passo('história de novo');

    // ---- personagens
    if (await r.comando('personagens')) {
      r.ok(await r.esperar('tela-personagens'), 'paleta: personagens');
      await r.passo('personagens aberto');
      if (await r.comando('novo-personagem')) {
        r.ok(await r.esperar('personagem'), 'paleta: novo personagem');
        await r.passo('personagem novo');
        await p.keyboard.type('Ana');
      }
    }

    // ---- ideias
    if (await r.comando('banco-ideias')) {
      r.ok(await r.esperar('tela-ideias'), 'paleta: banco de ideias');
      await r.passo('banco de ideias');
      if (await r.comando('nova-ideia')) {
        await r.passo('nova ideia: o foco no editor da ideia');
        await p.keyboard.type('E se o narrador mentir?');
        if (await r.tabAte('ideia-salvar')) {
          await r.tecla('Enter');
          await p.waitForTimeout(300);
          await r.passo('ideia guardada');
        }
      }
      r.ok(((await p.textContent('[data-teste="cartoes-ideias"]').catch(() => '')) ?? '').includes('farol'), 'a ideia rápida está no banco');
    }

    // ---- as notas (X7-3): Alt+N de qualquer tela abre as notas com uma nota nova, e já se escreve nela
    await r.tecla('Alt+n');
    if (await r.esperar('tela-notas')) {
      r.ok(await r.focoChega('nota-editor'), 'Alt+N: as notas abrem com uma nota nova e o cursor no texto');
      await r.passo('nota nova aberta');
      await p.keyboard.type('Farol no fim do mundo');
      await r.tecla('Enter');
      await p.keyboard.type('Um faroleiro que nunca dorme.');
      await p.waitForTimeout(900);
      if (await r.comando('virar-ideia')) {
        r.ok(await r.esperar('nota-virou-ideia', 5000), 'paleta: "virar ideia" marca a nota com o link da ideia');
        await r.passo('depois de virar ideia');
      }
      // com as notas abertas, Alt+N faz outra nota na hora (uma só)
      const antes = await p.$$eval('.nt-lista .nt-item', (l) => l.length);
      await r.tecla('Alt+n');
      r.ok(await r.focoChega('nota-editor'), 'Alt+N nas notas: outra nota nova, com o cursor no texto');
      await p.keyboard.type('Segunda nota');
      await p.waitForTimeout(900);
      const depois = await p.$$eval('.nt-lista .nt-item', (l) => l.length);
      r.ok(depois === antes + 1, `Alt+N nas notas cria uma nota só (${antes} → ${depois})`);
      if (await r.tabAte('nota-nova')) await r.passo('o botão "Nota nova" pelo Tab');
      if (await r.comando('banco-ideias')) {
        r.ok(await r.esperar('ideia-de-nota', 5000), 'a ideia que veio da nota está no banco, com o link para a nota');
        await r.passo('banco de ideias com a ideia da nota');
      }
    } else r.ok(false, 'Alt+N não abriu as notas');

    // ---- ajustes e atalhos
    await r.tecla('Control+,');
    if (await r.esperar('ajustes', 3000)) {
      await r.passo('Ctrl+, abre os ajustes', 'ajustes');
      await r.tecla('Tab', 2);
      await r.passo('Tab gira dentro dos ajustes', 'ajustes');
      await r.tecla('Escape');
      await r.passo('Esc fecha os ajustes');
    } else r.ok(false, 'Ctrl+, não abriu os ajustes');
    await r.tecla('F1');
    if (await r.esperar('atalhos', 3000)) {
      await r.passo('F1 abre os atalhos', 'atalhos');
      await r.tecla('Escape');
      await r.passo('Esc fecha os atalhos');
    } else r.ok(false, 'F1 não abriu os atalhos');

    // ---- exportar
    if (await r.comando('arquivos')) {
      r.ok(await r.esperar('tela-arquivos'), 'paleta: arquivos');
      await r.passo('arquivos');
      for (const [teste, ext] of [
        ['exportar-md', '.md'],
        ['exportar-docx', '.docx'],
        ['exportar-ekfr', '.ekfr'],
      ] as const) {
        if (!(await r.tabAte(teste))) continue;
        const baixou = p.waitForEvent('download', { timeout: 5000 }).catch(() => null);
        await r.tecla('Enter');
        const d = await baixou;
        r.ok(!!d && d.suggestedFilename().endsWith(ext), `Enter em "${teste}" baixa ${d?.suggestedFilename() ?? 'nada'}`);
        await r.passo(`depois de exportar ${ext}`);
      }
    }

    // ---- apagar pelo teclado: o foco vai para a linha que ficou no lugar; sem nenhuma, para o título
    if (await r.comando('nova-historia')) {
      r.ok(await r.esperar('tela-historia'), 'paleta: nova história (para apagar)');
      for (let k = 0; k < 2; k++) {
        await r.comando('nova-cena');
        await p.waitForFunction((n) => document.querySelectorAll('[data-teste="linha-cena"]').length === n, k + 1, { timeout: 5000 }).catch(() => null);
      }
      for (const [sobram, nome] of [
        [1, 'depois de apagar uma de duas cenas'],
        [0, 'depois de apagar a única cena'],
      ] as const) {
        if (!(await r.focoEm('linha-cena'))) await r.tabAte('linha-cena');
        await r.tecla('Delete');
        if (!(await r.esperar('confirmar-sim', 3000))) {
          r.ok(false, 'Delete na cena não pediu confirmação');
          break;
        }
        await r.passo('Delete pede confirmação', 'confirmar');
        await r.tecla('Enter');
        await p.waitForFunction((n) => document.querySelectorAll('[data-teste="linha-cena"]').length === n, sobram, { timeout: 5000 }).catch(() => null);
        await r.passo(nome);
      }
      r.ok(await r.focoEm('titulo-historia'), 'sem cenas, o foco fica no título da história');
    }

    if (await r.comando('estante')) {
      r.ok(await r.esperar('tela-estante'), 'paleta: estante (fim)');
      await r.passo('estante no fim');
    }

    // ---- rota /writer/app/convite#... limpa o # da URL e guarda só na sessionStorage, acessível por teclado
    const urlConvite = new URL('app/convite#2~espaco~1~segredo', base).toString();
    await p.goto(urlConvite, { waitUntil: 'networkidle' });
    r.ok(await r.esperar('tela-convite', 5000), 'rota /writer/app/convite abre a tela de convite');
    const conviteHashESessao = await p.evaluate(() => ({
      hash: location.hash,
      sessao: sessionStorage.getItem('ekfrase.writer.convite'),
    }));
    r.ok(
      conviteHashESessao.hash === '' && conviteHashESessao.sessao === '2~espaco~1~segredo',
      'rota /writer/app/convite limpa # da URL e guarda só na sessionStorage',
    );
    if (await r.tabAte('convite-entrar')) {
      await r.passo('tela-convite: botão Entrar focado');
      await r.tecla('Tab');
      await r.passo('tela-convite: botão Cancelar focado');
      await r.tecla('Enter');
      r.ok(await r.esperar('tela-estante', 5000), 'Cancelar na tela-convite volta para a estante');
    }

    r.ok((await r.mouse()) === 0, `nenhum evento de mouse (${await r.mouse()})`);
    r.ok(errosDaPagina.length === 0, `nenhum erro na página (${errosDaPagina.join(' | ')})`);
  } catch (e) {
    r.ok(false, `o roteiro parou: ${(e as Error).message.split('\n')[0]}`);
  } finally {
    await ctx.close();
  }

  // ---- a tela de carregar (com o topo à vista e o Cancelar no teclado, sem mouse)
  const ctx2 = await nav.newContext({ viewport: { width: 1280, height: 820 }, locale: 'pt-BR' });
  await ctx2.addInitScript(() => {
    const w = window as unknown as { __mouse: number };
    w.__mouse = 0;
    for (const ev of ['mousedown', 'mouseup', 'mousemove', 'pointerdown', 'pointermove', 'wheel', 'contextmenu', 'dragstart']) {
      addEventListener(ev, (e) => e.isTrusted && w.__mouse++, true);
    }
  });
  const p2 = await ctx2.newPage();
  const r2 = new Roteiro(p2, falar);
  const erros2: string[] = [];
  p2.on('pageerror', (e) => erros2.push(e.message));
  try {
    await p2.route('**/api/v1/escrita/servidor', () => undefined);
    await p2.goto(base, { waitUntil: 'networkidle' });
    if (await r2.tabAte('entrada-outra-forma')) {
      await r2.tecla('Enter');
    }
    r2.ok(await r2.esperar('carregando', 5000), 'carregando: tela aparece quando a abertura espera');
    if (await r2.esperar('carregando-cancelar', 3000)) {
      const barra = await p2.$('[data-teste="carregando-barra"]');
      const pct = (await p2.textContent('[data-teste="carregando-pct"]').catch(() => null))?.trim() ?? '';
      const topoOk = await p2.evaluate(() => !!document.querySelector('header.topo'));
      const inicioOk = await p2.evaluate(() => {
        const el = document.querySelector('[data-teste="nav-inicio"]');
        return !!el && el.getAttribute('aria-disabled') !== 'true';
      });
      const estanteTravada = await p2.getAttribute('[data-teste="nav-estante"]', 'aria-disabled');
      r2.ok(!!barra && /^\d+%$/.test(pct), `carregando: barra e porcentagem visíveis ("${pct}")`);
      r2.ok(topoOk && inicioOk && estanteTravada === 'true', 'carregando: topo à vista com Início ativo e links do app desabilitados');
      r2.ok(await r2.focoChega('carregando-cancelar'), 'carregando: foco começa no Cancelar');
      await r2.passo('carregando: foco no Cancelar');
      await r2.tecla('Escape');
      r2.ok(await r2.esperar('tela-estante', 5000), 'carregando: Esc cancela e abre a estante');
      await r2.passo('estante após cancelar pelo teclado');
    }
    r2.ok((await r2.mouse()) === 0, `carregando: nenhum evento de mouse (${await r2.mouse()})`);
    r2.ok(erros2.length === 0, `carregando: nenhum erro na página (${erros2.join(' | ')})`);
  } catch (e) {
    r2.ok(false, `carregando parou: ${(e as Error).message.split('\n')[0]}`);
  } finally {
    await p2.unrouteAll({ behavior: 'ignoreErrors' }).catch(() => undefined);
    await ctx2.close();
  }
  r.passos += r2.passos;
  r.falhas.push(...r2.falhas);
  return { passos: r.passos, falhas: r.falhas };
}

// sozinho: node tests/teclado.spec.ts <url-do-writer>
if (process.argv[1]?.endsWith('teclado.spec.ts')) {
  const url = process.argv[2];
  if (!url) {
    console.error('uso: node tests/teclado.spec.ts <url-do-writer>');
    process.exit(2);
  }
  const { chromium } = await import('playwright');
  const nav = await chromium.launch();
  const r = await percorrer(nav, url);
  await nav.close();
  console.log(r.falhas.length ? `\n${r.falhas.length} de ${r.passos} passos falharam.` : `\nTeclado: ${r.passos} passos, tudo certo.`);
  process.exit(r.falhas.length ? 1 : 0);
}
