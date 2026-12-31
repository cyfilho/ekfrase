// SPDX-License-Identifier: MPL-2.0
/**
 * A PASSAGEM DO WRITER AO NÚCLEO NA CASCA DO COMPUTADOR (X8-3, `docs/writer/PLANO.md` §14.8), no Electron de verdade,
 * sem conta e com um servidor de mentira (só a `escrita/servidor`, que diz se o núcleo está aberto):
 *
 * 1. O núcleo FECHADO: a pasta, a senha, o espelho "sempre", "escrever sem conta", uma cena com um texto (o formato de
 *    antes, `textos-local.db`).
 * 2. O núcleo ABERTO: a senha, a passagem, a estante com a história; a folha com o texto de antes; digita mais e FECHA A
 *    JANELA LOGO (antes da pausa da folha e dos 300 ms do núcleo: é o `descarregar()` do `antesDeTrancar` que segura).
 * 3. De novo: a folha tem o que foi digitado antes de fechar; o espelho `.md` tem o texto (lido do núcleo pelo processo
 *    principal); o `textos-local.db` continua (não passou 30 dias).
 * 4. A marca da passagem 31 dias atrás (no cofre da pasta): ao abrir, a conferência passa e o `textos-local.db` sai; o texto
 *    continua na folha.
 *
 *   node apps/writer/conferir/passagem-casca.ts [--sem-montar]
 *   node apps/writer/conferir/passagem-casca.ts --conta-ja-passou [--sem-montar] [--conta=perfil@exemplo.local]
 *
 * Com `--conta-ja-passou` (o Writer OS simulado, a ponte e o MariaDB de verdade): um navegador passa a conta ao núcleo; o OS
 * entra nela e abre a estante; Sair pelo menu da engrenagem deixa a história em "sem conta" (FB-0065); aberto de novo, a
 * tela da senha tem Desligar, Reiniciar e "Esqueci a senha", que apaga os textos e volta a "Crie a senha" (FB-0064). No meio (W-LEVAR): o
 * navegador apaga a história na conta, o OS entra de novo, a janela "levar" diz que ela foi apagada na conta, e "Apagar deste aparelho" tira a
 * cópia daqui e o `.md` dela.
 *
 * Precisa do Electron da casca (`npm ci` em sistema/writer-os/casca). Sai com 0 se tudo aconteceu; 1 senão.
 */
import { spawnSync, type ChildProcess } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync } from 'node:fs';
import { createServer, request as httpRequest, type IncomingMessage, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { dirname, extname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { _electron, chromium, type Browser, type ElectronApplication, type Page } from 'playwright';
import { banco, escreverSegredos, esperarPorta, garantirMariaDB, instalarPonte, ligarPonte } from '../../../scripts/ambiente.ts';
import { trocarContasDeExemplo } from '../../../scripts/contas-exemplo.ts';
import { electron, montar } from '../../../sistema/writer-os/casca/scripts/montar.ts';
import { Roteiro } from '../../../tests/teclado.spec.ts';

const RAIZ = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const SENHA = 'senha da passagem';
const ANTES = 'Escrito no formato de antes.';
const DEPOIS = ' E mais isto, logo antes de fechar.';
const DIA = 24 * 60 * 60 * 1000;
const CONTA_JA_PASSOU = process.argv.includes('--conta-ja-passou');
const PRINTS = process.env['EKFRASE_PRINTS_LEVAR'] ?? '';
const CONTA = process.argv.find((a) => a.startsWith('--conta='))?.slice(8) ?? 'perfil@exemplo.local';

function arquivos(pasta: string): string[] {
  if (!existsSync(pasta)) return [];
  return readdirSync(pasta).flatMap((n) => {
    const c = join(pasta, n);
    return statSync(c).isDirectory() ? arquivos(c) : [c];
  });
}

if (!process.argv.includes('--sem-montar')) await montar();

async function portaLivre(): Promise<number> {
  return new Promise((ok, erro) => {
    const s = createServer();
    s.once('error', erro);
    s.listen(0, '127.0.0.1', () => {
      const p = (s.address() as AddressInfo).port;
      s.close(() => ok(p));
    });
  });
}

function sql(comandos: string): string {
  const b = banco('ekfrase_dev');
  const mysql = existsSync('C:/xampp/mysql/bin/mysql.exe') ? 'C:/xampp/mysql/bin/mysql.exe' : 'mysql';
  const r = spawnSync(mysql, ['-h' + b.host, '-P' + String(b.porta), '-u' + b.usuario, ...(b.senha ? ['-p' + b.senha] : []), '--default-character-set=utf8mb4', '-N', '-B', b.nome], {
    input: comandos,
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  });
  if (r.status !== 0) throw new Error(`mysql: ${r.stderr}`);
  return r.stdout.trim();
}

const escSql = (s: string) => `'${s.replace(/\\/g, '\\\\').replace(/'/g, "\\'")}'`;

const TIPOS: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
};

function lerCorpo(req: IncomingMessage): Promise<Buffer> {
  return new Promise((ok, erro) => {
    const pedacos: Buffer[] = [];
    req.on('data', (c: Buffer) => pedacos.push(c));
    req.on('end', () => ok(Buffer.concat(pedacos)));
    req.on('error', erro);
  });
}

async function rodarContaJaPassou(): Promise<void> {
  const base = mkdtempSync(join(tmpdir(), 'ekfrase-conta-ja-passou-'));
  const pastaOS = join(base, 'os');
  const dadosOS = join(pastaOS, 'dados', 'Ekfrase Writer');
  const distWriter = join(RAIZ, 'apps', 'writer', 'dist');
  const falhas: string[] = [];
  const erros: string[] = [];
  const registroApi: string[] = [];
  let registrarCasca = false;
  let passos = 0;
  let ponteProc: ChildProcess | null = null;
  let proxy: Server | null = null;
  let app: ElectronApplication | null = null;
  let nav: Browser | null = null;

  const contar = (r: Roteiro) => {
    passos += r.passos;
    falhas.push(...r.falhas);
  };
  const ok = (certo: boolean, frase: string) => {
    passos++;
    console.log(`${certo ? '✓' : '✗'} ${frase}`);
    if (!certo) falhas.push(frase);
  };

  /** W-LEVAR, o caso do Alcy (31/12/2026): a cópia que ficou aqui ao sair, a história apagada na conta por outro aparelho, e entrar de novo. */
  const levarComAApagada = async (p: Page, pg: Page, r: Roteiro): Promise<void> => {
    const FAROL = 'O farol do fim do mundo';
    const md = () => arquivos(join(dadosOS, 'espelho')).filter((f) => f.endsWith('.md') && f.includes('farol'));
    const espera = async (f: () => boolean | Promise<boolean>, ms = 20_000) => {
      for (const fim = Date.now() + ms; Date.now() < fim; await p.waitForTimeout(250)) if (await f()) return true;
      return false;
    };
    ok(await espera(() => md().length > 0), `W-LEVAR: a cópia de sem conta tem o .md (${md().length})`);
    // apagada na conta, pelo navegador
    await pg.locator('[data-teste="livro"]', { hasText: FAROL }).first().click();
    await pg.waitForSelector('[data-teste="tela-historia"]', { timeout: 30_000 });
    await pg.keyboard.press('Control+k');
    await pg.click('[data-teste="cmd-apagar-historia"]');
    await pg.locator('[data-ekf-secao="apagar-espaco"]').getByRole('button', { name: 'Apagar', exact: true }).click();
    ok(await espera(async () => !(await pg.evaluate(() => document.querySelector('[data-teste="livros"]')?.textContent ?? '')).includes(FAROL)), 'o navegador apaga a história na conta');
    await pg.waitForTimeout(3000);
    // entrar de novo no OS
    await r.tecla('Control+Alt+s');
    await p.click('[data-teste="os-conta-entrar"]');
    await p.waitForSelector('form input[name="email"]', { timeout: 15_000 });
    await p.fill('form input[name="email"]', CONTA);
    await p.fill('form input[type="password"]', 'vernakula');
    await p.press('form input[type="password"]', 'Enter');
    await p.waitForFunction(() => !document.querySelector('form input[name="email"]'), undefined, { timeout: 60_000 });
    await p.waitForFunction(() => document.querySelector('[data-teste="tela-estante"]') && !document.querySelector('[data-teste="aviso-sem-conta"]'), undefined, { timeout: 60_000 });
    await p.waitForTimeout(4000);
    ok((await p.$('[data-teste="levar"]')) === null, 'a janela não se abre sozinha: nada daqui falta na conta');
    await r.tecla('Control+k');
    await p.click('[data-teste="cmd-levar"]');
    ok(await espera(async () => (await p.$('[data-teste="levar-apagadas"]')) !== null), 'pela paleta, a janela mostra a parte das apagadas');
    const dito = await p.evaluate(() => document.querySelector('[data-teste="levar"]')?.textContent ?? '');
    ok(dito.includes(FAROL) && dito.includes('Você apagou este texto na conta'), `com o nome e o porquê ("${dito.slice(0, 220)}")`);
    if (PRINTS) await p.screenshot({ path: join(PRINTS, 'levar-apagada-os.png') });
    const linha = p.locator('[data-teste="levar-linha"]', { hasText: FAROL });
    await linha.locator('[data-teste="levar-apagar"]').click();
    await p.waitForSelector('[data-teste="confirmar-sim"]', { timeout: 5000 });
    if (PRINTS) await p.screenshot({ path: join(PRINTS, 'levar-pergunta-os.png') });
    await p.click('[data-teste="confirmar-sim"]');
    ok(await espera(async () => !(await p.evaluate(() => document.querySelector('[data-teste="levar-apagadas"]')?.textContent ?? '')).includes(FAROL)), '"Apagar deste aparelho" tira a linha');
    ok(await espera(() => md().length === 0), `e o .md dela sai da pasta (${md().length})`);
    ok(!(await p.evaluate(() => document.querySelector('[data-teste="livros"]')?.textContent ?? '')).includes(FAROL), 'e a história não volta para a conta');
    if (await p.$('[data-teste="levar-nao"]')) await p.click('[data-teste="levar-nao"]');
  };

  try {
    await garantirMariaDB();
    const portaPonte = await portaLivre();
    const portaProxy = await portaLivre();
    const segredos = escreverSegredos(join(base, 'segredos.php'), banco('ekfrase_dev'), 'dev', {
      site: `http://127.0.0.1:${portaProxy}`,
      email_pasta: join(base, 'emails'),
      docs_para_todos: '1',
    });
    instalarPonte(segredos, ['--exemplo']);
    ponteProc = ligarPonte(segredos, portaPonte);
    if (!(await esperarPorta(portaPonte, 10))) throw new Error('a ponte PHP local não ligou');
    await trocarContasDeExemplo(portaPonte);

    proxy = createServer(async (req, res) => {
      const url = req.url ?? '/';
      if (url.startsWith('/api/')) {
        const corpo = req.method === 'GET' || req.method === 'HEAD' ? undefined : await lerCorpo(req);
        const volta = await new Promise<{ status: number; headers: Record<string, string | string[] | undefined>; body: Buffer }>((resolver, recusar) => {
          const headers = { ...req.headers };
          delete headers['host'];
          const p = httpRequest({ host: '127.0.0.1', port: portaPonte, path: url, method: req.method, headers }, (r) => {
            const pedacos: Buffer[] = [];
            r.on('data', (c: Buffer) => pedacos.push(c));
            r.on('end', () => resolver({ status: r.statusCode ?? 500, headers: r.headers, body: Buffer.concat(pedacos) }));
          });
          p.on('error', recusar);
          if (corpo) p.write(corpo);
          p.end();
        });
        if (registrarCasca) {
          let resumo = '';
          try {
            const j = JSON.parse(volta.body.toString('utf8')) as Record<string, unknown>;
            resumo = j['ok'] === true ? (Array.isArray(j['docs']) ? `ok docs=${j['docs'].length}` : typeof j['estado'] === 'string' ? `ok estado=${j['estado']}` : 'ok') : `erro=${String(j['erro'])}`;
          } catch {
            resumo = `bytes=${volta.body.length}`;
          }
          registroApi.push(`${req.method} ${url} -> ${volta.status} (${resumo})`);
        }
        const outHeaders: Record<string, string | string[]> = {};
        for (const [k, v] of Object.entries(volta.headers)) if (v !== undefined && k.toLowerCase() !== 'transfer-encoding') outHeaders[k] = v;
        res.writeHead(volta.status, outHeaders);
        res.end(volta.body);
        return;
      }
      const bruto = (url.split('?')[0] ?? '/').replace(/^\/writer\/?/, '');
      const alvo = join(distWriter, bruto || 'index.html');
      const arquivo = existsSync(alvo) && statSync(alvo).isFile() ? alvo : !extname(bruto) ? join(distWriter, 'index.html') : null;
      if (!arquivo || !existsSync(arquivo)) {
        res.writeHead(404);
        res.end();
        return;
      }
      res.writeHead(200, { 'content-type': TIPOS[extname(arquivo)] ?? 'application/octet-stream' });
      res.end(readFileSync(arquivo));
    });
    await new Promise<void>((r) => proxy!.listen(portaProxy, '127.0.0.1', r));

    // Zera a conta no ekfrase_dev e semeia os registros congelados de antes
    const bancoV1 = JSON.parse(readFileSync(join(RAIZ, 'tests', 'writer-x8', 'banco-v1.json'), 'utf8')) as {
      registros: Array<{ id: string; colecao: string; versao: string; apagado: boolean; dados: Record<string, unknown> }>;
    };
    for (const r of bancoV1.registros) {
      const t = r.dados['texto'] as { $repetir?: string } | string | undefined;
      if (t && typeof t === 'object' && typeof t.$repetir === 'string') {
        r.dados['texto'] = t.$repetir.repeat(200);
        r.dados['palavras'] = t.$repetir.trim().split(/\s+/).length * 200;
      }
    }
    const id = Number(sql(`SELECT id FROM contas WHERE email = ${escSql(CONTA)};`));
    if (!id) throw new Error(`conta ${CONTA} não encontrada no ekfrase_dev`);
    let cmds = `SET NAMES utf8mb4;
DELETE FROM wri_registros WHERE conta_id = ${id};
DELETE FROM wri_contas WHERE conta_id = ${id};
DELETE FROM wri_migracao WHERE conta_id = ${id};
DELETE FROM doc_espacos WHERE dono_conta = ${id};
DELETE FROM doc_uso WHERE conta_id = ${id};
DELETE FROM id_aparelhos WHERE conta_id = ${id};
`;
    let seq = 0;
    let bytes = 0;
    for (const r of bancoV1.registros) {
      const json = JSON.stringify(r.dados);
      const t = Buffer.byteLength(json);
      seq++;
      bytes += t;
      cmds += `INSERT INTO wri_registros (conta_id, id, colecao, versao, apagado, dados, tamanho, seq) VALUES (${id}, '${r.id}', '${r.colecao}', '${r.versao}', ${r.apagado ? 1 : 0}, ${escSql(json)}, ${t}, ${seq});\n`;
    }
    cmds += `INSERT INTO wri_contas (conta_id, seq, bytes) VALUES (${id}, ${seq}, ${bytes});\n`;
    sql(cmds);
    console.log(`· conta ${CONTA} (${id}) semeada com ${seq} registros v1`);

    // 1. Um navegador passa a conta para o núcleo
    nav = await chromium.launch();
    let pg: Page;
    {
      const ctx = await nav.newContext({ viewport: { width: 1280, height: 860 }, locale: 'pt-BR' });
      pg = await ctx.newPage();
      await pg.goto(`http://127.0.0.1:${portaProxy}/writer/`, { waitUntil: 'load', timeout: 60_000 });
      await pg.getByRole('button', { name: /^(Entrar|Sign in|Log in)$/ }).first().click({ timeout: 30_000 });
      await pg.waitForSelector('form input[name="email"]', { timeout: 30_000 });
      await pg.fill('form input[name="email"]', CONTA);
      await pg.fill('form input[type="password"]', 'vernakula');
      await pg.press('form input[type="password"]', 'Enter');
      await pg.waitForFunction(() => !document.querySelector('form input[name="email"]'), undefined, { timeout: 60_000 });
      await pg.goto(`http://127.0.0.1:${portaProxy}/writer/app`, { waitUntil: 'load', timeout: 60_000 });
      await pg.waitForSelector('[data-teste="tela-estante"]', { timeout: 120_000 });
      await pg.waitForFunction(() => (document.querySelector('[data-teste="tela-estante"]')?.textContent ?? '').includes('O farol do fim do mundo'), undefined, { timeout: 60_000 });
      await pg.waitForTimeout(2000);
      ok(true, 'navegador passou a conta ao núcleo e abriu a estante');
    }

    // 2. Casca no modo OS simulado entra nessa mesma conta como aparelho novo
    registrarCasca = true;
    const env: Record<string, string> = {
      ...(Object.fromEntries(Object.entries(process.env).filter(([k, v]) => k !== 'ELECTRON_RUN_AS_NODE' && v !== undefined)) as Record<string, string>),
      EKFRASE_CASCA_PERFIL: join(base, 'perfil'),
      EKFRASE_CASCA_OS: 'simulado',
      EKFRASE_CASCA_OS_RAIZ: pastaOS,
      EKFRASE_CASCA_OS_DADOS: 'pendrive',
      EKFRASE_CASCA_ESPELHO_MS: '200',
      EKFRASE_CASCA_SERVIDOR: `http://127.0.0.1:${portaProxy}/api/v1/`,
    };
    app = await _electron.launch({ executablePath: electron(), args: [join(RAIZ, 'sistema', 'writer-os', 'casca')], env });
    const p = await app.firstWindow();
    await p.waitForLoadState('domcontentloaded');
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.setIgnoreMouseEvents(true));
    p.on('pageerror', (e) => erros.push(e.message));
    const r = new Roteiro(p, console.log);
    try {
      for (const tela of ['os-idioma', 'os-uso', 'os-teclado', 'os-fuso']) {
        r.ok(await r.esperar(tela, 15000), `OS primeiro uso: ${tela}`);
        await p.waitForSelector(`[data-teste="${tela}"] [data-foco-inicial]`, { timeout: 10000 });
        await r.passo(`${tela}: foco na opção padrão`);
        await r.tecla('Enter');
      }
      r.ok(await r.esperar('casca-criar-senha', 15000), 'OS pede senha da pasta');
      await p.waitForSelector('[data-teste="casca-senha"]', { timeout: 10000 });
      await p.keyboard.type(SENHA);
      await r.tecla('Tab');
      await p.keyboard.type(SENHA);
      await r.tecla('Enter');
      r.ok(await r.esperar('casca-espelho', 15000), 'OS pergunta do espelho');
      await r.passo('casca-espelho: foco na opção padrão');
      // ligado, para conferir que o `.md` do que se apaga daqui sai junto (W-LEVAR)
      await p.click('[data-teste="casca-espelho-sim"]');
      r.ok(await r.esperar('os-wifi', 15000), 'OS mostra Wi-Fi');
      await r.passo('os-wifi: foco na opção padrão');
      await r.tecla('Enter');
      await p.waitForSelector('[data-teste="entrada-outra-forma"]', { timeout: 15000 });
      await r.tecla('Control+Alt+s');
      r.ok(await r.esperar('os-conta-entrar', 10000), 'menu do sistema tem Entrar');
      await p.click('[data-teste="os-conta-entrar"]');
      await p.waitForSelector('form input[name="email"]', { timeout: 15000 });
      await p.fill('form input[name="email"]', CONTA);
      await p.fill('form input[type="password"]', 'vernakula');
      await p.press('form input[type="password"]', 'Enter');
      await p.waitForFunction(() => !document.querySelector('form input[name="email"]'), undefined, { timeout: 60_000 });

      // Observa por até 75 s se a estante abre no núcleo e se volta à tela de carregamento
      let estanteAbriu = false;
      let voltasCarregando = 0;
      let estavaCarregando = false;
      const fim = Date.now() + 75_000;
      while (Date.now() < fim) {
        const estado = await p.evaluate(() => ({
          estante: document.querySelector('[data-teste="tela-estante"]')?.textContent ?? '',
          carregando: Boolean(document.querySelector('[data-teste="abrindo"], [data-teste="passando"], [data-teste="carregando"]')),
          texto: document.body.innerText.slice(0, 120),
        }));
        if (estado.carregando && !estavaCarregando) voltasCarregando++;
        estavaCarregando = estado.carregando;
        if (estado.estante.includes('O farol do fim do mundo')) {
          estanteAbriu = true;
          break;
        }
        await p.waitForTimeout(500);
      }

      const docs = arquivos(join(dadosOS, 'dados')).filter((f) => /docs-[0-9a-f]{32}\.db$/.test(f));
      ok(docs.length === 1, `docs-<pessoa>.db criado no OS (${docs.length})`);
      ok(estanteAbriu, `estante da conta que já passou abriu no OS com "O farol do fim do mundo" (voltas na tela de carregar: ${voltasCarregando})`);
      ok(voltasCarregando <= 1, `não entrou em laço na tela de carregar (voltas=${voltasCarregando})`);

      const suspeitas = registroApi.filter((l) => /docs\/(fronteira|mudancas|presenca|base)/.test(l));
      console.log(`\n· pedidos docs/* da casca ao servidor (${suspeitas.length}):`);
      for (const l of suspeitas.slice(0, 20)) console.log(`  ${l}`);
      if (suspeitas.length > 20) console.log(`  ... (+${suspeitas.length - 20})`);
      const semQuery = suspeitas.filter((l) => !l.includes('?'));
      if (semQuery.length) console.log(`! ACHADO (suspeita 4): ${semQuery.length} pedido(s) docs/* chegaram SEM query string!`);

      // 3. FB-0065: sair da conta pelo menu da engrenagem deixa os textos em "sem conta" (antes, a estante abria vazia)
      if (estanteAbriu) {
        await p.waitForTimeout(1500);
        await r.tecla('Control+Alt+s');
        r.ok(await r.esperar('os-conta-sair', 10000), 'menu do sistema tem Sair');
        await p.click('[data-teste="os-conta-sair"]');
        const semConta = await p
          .waitForFunction(
            () => {
              const e = document.querySelector('[data-teste="tela-estante"]');
              return Boolean(e && document.querySelector('[data-teste="aviso-sem-conta"]') && (e.textContent ?? '').includes('O farol do fim do mundo'));
            },
            undefined,
            { timeout: 60_000 },
          )
          .then(
            () => true,
            () => false,
          );
        ok(semConta, 'FB-0065: depois de Sair pelo menu da engrenagem, a estante de sem conta tem "O farol do fim do mundo"');
        await levarComAApagada(p, pg, r);
      }
    } finally {
      contar(r);
      if (app) {
        const saiu = new Promise<void>((rOk) => app!.once('close', () => rOk()));
        await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.close()).catch(() => undefined);
        await Promise.race([saiu, new Promise((rOk) => setTimeout(rOk, 15000))]);
      }
    }
    // 4. FB-0064: aberto de novo, a tela da senha tem Desligar e Reiniciar (antes, nenhuma saída) e "Esqueci a senha", que
    //    apaga os textos desta pasta (com a palavra digitada) e volta a "Crie a senha"
    app = await _electron.launch({ executablePath: electron(), args: [join(RAIZ, 'sistema', 'writer-os', 'casca')], env });
    const p2 = await app.firstWindow();
    await p2.waitForLoadState('domcontentloaded');
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.setIgnoreMouseEvents(true));
    p2.on('pageerror', (e) => erros.push(e.message));
    const r2 = new Roteiro(p2, console.log);
    try {
      r2.ok(await r2.esperar('casca-abrir', 20000), 'OS aberto de novo: pede a senha');
      r2.ok((await r2.esperar('os-senha-desligar', 5000)) && (await r2.esperar('os-senha-reiniciar', 5000)), 'FB-0064: a tela da senha tem Desligar e Reiniciar');
      r2.ok(await r2.esperar('casca-esqueci', 5000), 'FB-0064: a tela da senha tem "Esqueci a senha"');
      await p2.focus('[data-teste="casca-esqueci"]');
      await r2.passo('Esqueci a senha: foco no botão');
      await r2.tecla('Enter');
      r2.ok(await r2.esperar('casca-esqueci-tela', 5000), 'FB-0064: a tela "Esqueceu a senha?" abriu');
      await r2.passo('Esqueceu a senha?: foco na palavra');
      // sem a palavra, o botão de apagar fica desligado
      r2.ok(await p2.isDisabled('[data-teste="casca-esqueci-apagar"]'), 'apagar desligado antes de digitar a palavra');
      await p2.keyboard.type('APAGAR');
      await r2.tecla('Enter');
      r2.ok(await r2.esperar('casca-criar-senha', 15000), 'FB-0064: depois de apagar, a tela volta a "Crie a senha"');
      const sobrou = arquivos(join(dadosOS, 'dados')).filter((f) => /\.db$/.test(f));
      r2.ok(sobrou.length === 0, `os textos cifrados desta pasta saíram (${sobrou.length} .db)`);
    } finally {
      contar(r2);
      const saiu = new Promise<void>((rOk) => app!.once('close', () => rOk()));
      await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.close()).catch(() => undefined);
      await Promise.race([saiu, new Promise((rOk) => setTimeout(rOk, 15000))]);
    }
    if (erros.length) falhas.push(`erros na página: ${erros.join(' | ')}`);
  } catch (e) {
    falhas.push(`parou: ${e instanceof Error ? e.stack : String(e)}`);
  } finally {
    await nav?.close().catch(() => undefined);
    proxy?.closeAllConnections?.();
    proxy?.close();
    ponteProc?.kill();
    rmSync(base, { recursive: true, force: true, maxRetries: 5 });
  }
  console.log(`\n${passos} passos, ${falhas.length} falhas`);
  for (const f of falhas) console.log(`  XX ${f}`);
  process.exit(falhas.length ? 1 : 0);
}

async function rodarSemConta(): Promise<void> {
// ---------- o servidor de mentira ----------

let aberto = false;
const pedidos: string[] = [];
const servidor = createServer((req, res) => {
  const caminho = (req.url ?? '').split('?')[0] ?? '';
  pedidos.push(`${req.method} ${caminho}`);
  const responder = (codigo: number, corpo: unknown) => {
    res.writeHead(codigo, { 'content-type': 'application/json' });
    res.end(JSON.stringify(corpo));
  };
  if (caminho.endsWith('/escrita/servidor')) return responder(200, { ok: true, nome: 'teste', versaoProtocolo: 1, aceitaCadastro: true, nucleo: aberto, migracao: 1 });
  if (caminho.endsWith('/conta/eu')) return responder(200, { ok: true, conta: null });
  responder(401, { ok: false, erro: 'login' });
});
await new Promise<void>((ok) => servidor.listen(0, '127.0.0.1', ok));
const porta = (servidor.address() as AddressInfo).port;

// ---------- a casca ----------

const base = mkdtempSync(join(tmpdir(), 'ekfrase-passagem-casca-'));
const pasta = join(base, 'Documentos', 'Ekfrase Writer');
const env: Record<string, string> = {
  ...(Object.fromEntries(Object.entries(process.env).filter(([k, v]) => k !== 'ELECTRON_RUN_AS_NODE' && v !== undefined)) as Record<string, string>),
  EKFRASE_CASCA_PERFIL: join(base, 'perfil'),
  EKFRASE_CASCA_DOCUMENTOS: join(base, 'Documentos'),
  EKFRASE_CASCA_ESPELHO_MS: '200',
  EKFRASE_CASCA_SERVIDOR: `http://127.0.0.1:${porta}/api/v1/`,
};
const abrir = (): Promise<ElectronApplication> => _electron.launch({ executablePath: electron(), args: [join(RAIZ, 'sistema', 'writer-os', 'casca')], env });

async function janela(app: ElectronApplication): Promise<Page> {
  const p = await app.firstWindow();
  await p.waitForLoadState('domcontentloaded');
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.setIgnoreMouseEvents(true));
  return p;
}
async function fechar(app: ElectronApplication): Promise<void> {
  const saiu = new Promise<void>((ok) => app.once('close', () => ok()));
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.close());
  await Promise.race([saiu, new Promise((ok) => setTimeout(ok, 20000))]);
}

const falhas: string[] = [];
let passos = 0;
const falar = (l: string) => console.log(l);
function contar(r: Roteiro): void {
  passos += r.passos;
  falhas.push(...r.falhas);
}
const erros: string[] = [];

/** A senha da pasta, já lembrada (da 2ª vez em diante). */
async function entrar(r: Roteiro, p: Page): Promise<void> {
  r.ok(await r.esperar('casca-abrir'), 'a casca pede a senha');
  if (!(await r.focoEm('casca-senha'))) await r.tabAte('casca-senha');
  await p.keyboard.type(SENHA);
  await r.tecla('Enter');
}

/** Vai à folha de uma cena (pelo endereço, como um link do app). */
async function irParaCena(p: Page, cena: string): Promise<void> {
  await p.evaluate((c) => {
    history.pushState(null, '', `/writer/app/escrever/${c}`);
    dispatchEvent(new PopStateEvent('popstate'));
  }, cena);
}
const textoDaFolha = (p: Page): Promise<string> => p.evaluate(() => document.querySelector('[data-teste="editor"]')?.textContent ?? '');

let cena = '';
try {
  // ================= 1. o formato de antes =================
  let app = await abrir();
  let p = await janela(app);
  p.on('pageerror', (e) => erros.push(e.message));
  let r = new Roteiro(p, falar);
  try {
    r.ok(await r.esperar('casca-pasta'), '1. a casca abre na escolha da pasta');
    await r.tecla('Enter');
    r.ok(await r.esperar('casca-criar-senha'), 'pede a senha nova');
    await p.keyboard.type(SENHA);
    await r.tecla('Tab');
    await p.keyboard.type(SENHA);
    await r.tecla('Enter');
    r.ok(await r.esperar('casca-espelho'), 'pergunta do espelho');
    await r.tecla('Shift+Tab');
    await r.tecla('Enter');
    await p.waitForSelector('[data-teste="entrada-outra-forma"]', { timeout: 10000 }).catch(() => null);
    if (await r.tabAte('entrada-outra-forma')) await r.tecla('Enter');
    r.ok(await r.esperar('tela-estante'), 'sem conta: a estante');
    if (await r.tabAte('nova-historia')) await r.tecla('Enter');
    r.ok(await r.esperar('tela-historia'), 'história nova');
    if (await r.comando('novo-capitulo')) await r.esperar('linha-capitulo');
    if (!(await r.focoEm('linha-capitulo'))) await r.tabAte('linha-capitulo');
    await r.tecla('Control+Enter');
    r.ok(await r.esperar('linha-cena'), 'cena nova');
    await p.waitForFunction(() => document.activeElement?.getAttribute('data-teste') === 'linha-cena', null, { timeout: 5000 }).catch(() => null);
    if (!(await r.focoEm('linha-cena'))) await r.tabAte('linha-cena');
    await r.tecla('Enter');
    r.ok(await r.esperar('editor'), 'a folha abre');
    cena = /\/escrever\/([0-9a-f-]{36})/.exec(p.url())?.[1] ?? '';
    r.ok(cena !== '', `o id da cena está no endereço (${p.url()})`);
    await p.keyboard.type(ANTES, { delay: 4 });
    await p.waitForFunction(() => document.querySelector('[data-teste="gravacao"]')?.getAttribute('data-estado') === 'salvo', null, { timeout: 8000 }).catch(() => null);
    r.ok((await p.getAttribute('[data-teste="gravacao"]', 'data-estado')) === 'salvo', 'o texto foi gravado no formato de antes');
    r.ok(existsSync(join(pasta, 'dados', 'textos-local.db')), 'o textos-local.db existe');
    r.ok(!pedidos.some((x) => x.includes('/docs/')), 'nada de docs/* com o núcleo fechado');
  } finally {
    contar(r);
    await fechar(app);
  }

  // ================= 2. o núcleo aberto: a passagem =================
  aberto = true;
  app = await abrir();
  p = await janela(app);
  p.on('pageerror', (e) => erros.push(e.message));
  r = new Roteiro(p, falar);
  try {
    await entrar(r, p);
    r.ok(await r.esperar('tela-estante', 30000), '2. depois da passagem, a estante');
    const docs = arquivos(join(pasta, 'dados')).filter((f) => /docs-[0-9a-f]{32}\.db$/.test(f));
    r.ok(docs.length === 1, `os documentos do núcleo moram no docs-<pessoa>.db (${docs.length})`);
    r.ok((await p.$$('[data-teste="livro"]')).length === 1, 'a história de antes está na estante');
    await irParaCena(p, cena);
    r.ok(await r.esperar('editor', 15000), 'a folha da cena abre no núcleo');
    await p.waitForFunction((t) => (document.querySelector('[data-teste="editor"]')?.textContent ?? '').includes(t), ANTES, { timeout: 15000 }).catch(() => null);
    r.ok((await textoDaFolha(p)).includes(ANTES), 'a folha tem o texto de antes');
    await p.focus('[data-teste="editor"]');
    await p.keyboard.press('Control+End');
    await p.keyboard.type(DEPOIS, { delay: 2 });
  } finally {
    contar(r);
    // logo: antes da pausa de 400 ms da folha e dos 300 ms do núcleo
    await fechar(app);
  }

  // ================= 3. de novo: o que foi digitado ficou =================
  app = await abrir();
  p = await janela(app);
  p.on('pageerror', (e) => erros.push(e.message));
  r = new Roteiro(p, falar);
  try {
    await entrar(r, p);
    r.ok(await r.esperar('tela-estante', 30000), '3. a estante, sem passar de novo');
    await irParaCena(p, cena);
    r.ok(await r.esperar('editor', 15000), 'a folha abre');
    await p.waitForFunction((t) => (document.querySelector('[data-teste="editor"]')?.textContent ?? '').includes(t), DEPOIS.trim(), { timeout: 10000 }).catch(() => null);
    const t = await textoDaFolha(p);
    r.ok(t.includes(ANTES + DEPOIS), `o texto digitado antes de fechar a janela ficou ("${t.slice(0, 120)}")`);
    let md = false;
    for (let i = 0; i < 40 && !md; i++) {
      md = arquivos(join(pasta, 'espelho')).some((f) => f.endsWith('.md') && readFileSync(f, 'utf8').includes(ANTES + DEPOIS));
      if (!md) await p.waitForTimeout(250);
    }
    r.ok(md, 'o espelho .md tem o texto do núcleo');
    r.ok(existsSync(join(pasta, 'dados', 'textos-local.db')), 'o textos-local.db continua (não passou 30 dias)');
    r.ok(!arquivos(join(pasta, 'dados')).some((f) => readFileSync(f).includes(Buffer.from('logo antes de fechar'))), 'o texto não aparece legível nos bancos');
    const marca = await p.evaluate(() => (window as unknown as { ekfraseCasca: { rascunhos: { todos(): Record<string, string> } } }).ekfraseCasca.rascunhos.todos()['ekfrase.writer.nucleo.sem-conta'] ?? null);
    r.ok(marca !== null && Date.now() - Number(marca) < DIA, `a marca da passagem está no cofre da pasta (${marca})`);
    await p.evaluate((v) => (window as unknown as { ekfraseCasca: { rascunhos: { por(k: string, v: string): boolean } } }).ekfraseCasca.rascunhos.por('ekfrase.writer.nucleo.sem-conta', v), String(Date.now() - 31 * DIA));
  } finally {
    contar(r);
    await fechar(app);
  }

  // ================= 4. 31 dias depois: o formato de antes sai =================
  app = await abrir();
  p = await janela(app);
  p.on('pageerror', (e) => erros.push(e.message));
  r = new Roteiro(p, falar);
  try {
    await entrar(r, p);
    r.ok(await r.esperar('tela-estante', 30000), '4. a estante');
    let saiu = false;
    for (let i = 0; i < 80 && !saiu; i++) {
      saiu = !existsSync(join(pasta, 'dados', 'textos-local.db'));
      if (!saiu) await p.waitForTimeout(250);
    }
    r.ok(saiu, 'passados 30 dias, a conferência passou e o textos-local.db saiu');
    r.ok(!existsSync(join(pasta, 'dados', 'textos-local.db-wal')), 'e o -wal dele');
    await irParaCena(p, cena);
    r.ok(await r.esperar('editor', 15000), 'a folha abre');
    await p.waitForFunction((t) => (document.querySelector('[data-teste="editor"]')?.textContent ?? '').includes(t), DEPOIS.trim(), { timeout: 10000 }).catch(() => null);
    r.ok((await textoDaFolha(p)).includes(ANTES + DEPOIS), 'o texto continua no núcleo');
  } finally {
    contar(r);
    await fechar(app);
  }
  if (erros.length) falhas.push(`erros na página: ${erros.join(' | ')}`);
} catch (e) {
  falhas.push(`parou: ${e instanceof Error ? e.stack : String(e)}`);
} finally {
  servidor.close();
  rmSync(base, { recursive: true, force: true, maxRetries: 5 });
}

console.log(`\n${passos} passos, ${falhas.length} falhas`);
for (const f of falhas) console.log(`  XX ${f}`);
process.exit(falhas.length ? 1 : 0);
}

if (CONTA_JA_PASSOU) {
  await rodarContaJaPassou();
} else {
  await rodarSemConta();
}
