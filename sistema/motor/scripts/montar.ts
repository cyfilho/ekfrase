// SPDX-License-Identifier: MPL-2.0
/**
 * Monta o Motor desktop (X12-2). Da raiz do repositório:
 *
 *   npm run motor                  monta e abre (o Electron desta pasta: `npm ci` aqui antes)
 *   npm run motor -- --sem-abrir   só monta (dist/)
 *   npm run motor -- --castelo     monta, empacota o castelo do site (chave de teste, perfil novo) e abre
 *   npm run motor:instalador       monta e faz o instalador deste sistema (NSIS no Windows, AppImage no Linux) em
 *                                  `instalador/`, com a pasta `pacotes/` dentro (`EKFRASE_MOTOR_VERSAO` = a versão da tag)
 *
 * O que vai para `dist/`:
 *   main.cjs     a entrada (src/entrada.ts): o Desktop ou, no Windows, o processo que grava o Writer OS (M3)
 *   motor.cjs    o processo principal (src/main.ts + o gerenciador + a janela travada da casca)
 *   gravador/    a tela, o preload e o trabalhador do Gravador do Writer OS (os mesmos do avulso)
 *   preload.cjs  o preload (a ponte do Motor só na janela do castelo e a do Writer na janela dele)
 *   nativo/      o binário do SQLite cifrado deste sistema (o Writer, X12-5; o mesmo da casca)
 *   icone-512.png o ícone do instalador (o do castelo)
 */
import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { builtinModules, createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'vite';
import { gerarBlockmap } from '../../../packages/atualizacoes/src/blockmap.ts';

export const MOTOR = join(dirname(fileURLToPath(import.meta.url)), '..');
const DIST = join(MOTOR, 'dist');
const externos = ['electron', ...builtinModules, ...builtinModules.map((m) => `node:${m}`)];

async function empacotar(entrada: string, nome: string): Promise<void> {
  await build({
    configFile: false,
    root: MOTOR,
    logLevel: 'warn',
    resolve: { conditions: ['node'] },
    ssr: { noExternal: true, target: 'node' },
    build: {
      ssr: entrada,
      outDir: DIST,
      emptyOutDir: false,
      target: 'node22',
      minify: true,
      sourcemap: false,
      copyPublicDir: false,
      rollupOptions: { external: externos, output: { format: 'cjs', entryFileNames: `${nome}.cjs`, codeSplitting: false } },
    },
  });
}

export async function montar(): Promise<void> {
  rmSync(DIST, { recursive: true, force: true });
  mkdirSync(DIST, { recursive: true });
  await empacotar('src/entrada.ts', 'main');
  await empacotar('src/main.ts', 'motor');
  await empacotar('src/preload.ts', 'preload');
  const { montarPartes } = await import('../../writer-os/gravador/scripts/montar.ts');
  await montarPartes(join(DIST, 'gravador'));
  const { binarioNativo } = await import('../../writer-os/casca/scripts/montar.ts');
  mkdirSync(join(DIST, 'nativo'), { recursive: true });
  cpSync(binarioNativo(), join(DIST, 'nativo', 'better_sqlite3.node'));
  cpSync(join(MOTOR, '..', '..', 'apps', 'castelo', 'public', 'icones', 'icone-512.png'), join(DIST, 'icone-512.png'));
  console.log(`Motor montado em ${DIST}`);
}

/**
 * O instalador deste sistema (`electron-builder` desta pasta). A versão vem da tag (`EKFRASE_MOTOR_VERSAO`, o CI) ou do
 * `package.json`. A pasta `pacotes/` vai junto: sem ela (aqui, fora do CI), o instalador sai vazio de apps e avisa.
 */
function assertivo(arquivo: string): void {
  if (!existsSync(arquivo)) return;
  const bytes = statSync(arquivo).size;
  console.log(`  ${arquivo}: ${bytes} bytes (${(bytes / 1_000_000).toFixed(2)} MB)`);
}

async function instalador(): Promise<number> {
  const alvo = process.platform === 'win32' ? ['--win', 'nsis'] : process.platform === 'linux' ? ['--linux', 'AppImage'] : [];
  if (!alvo.length) throw new Error(`instalador só para Windows e Linux (aqui: ${process.platform})`);
  const pacotes = join(MOTOR, 'pacotes');
  if (!existsSync(join(pacotes, 'catalogo-apps.json'))) {
    mkdirSync(pacotes, { recursive: true });
    console.warn('Aviso: sem pacotes/catalogo-apps.json, o instalador sai sem apps (o castelo e o Writer não se instalam sozinhos).');
  }
  const versao = process.env['EKFRASE_MOTOR_VERSAO'];
  const extra: string[] = [];
  if (versao) {
    if (!/^\d{1,6}\.\d{1,6}\.\d{1,6}$/.test(versao)) throw new Error(`versão inválida: ${versao}`);
    extra.push(`-c.extraMetadata.version=${versao}`);
  }
  const bin = join(MOTOR, 'node_modules', 'electron-builder', 'cli.js');
  const r = spawnSync(process.execPath, [bin, ...alvo, '--x64', '--publish', 'never', ...extra], { cwd: MOTOR, stdio: 'inherit', env: { ...process.env, CSC_IDENTITY_AUTO_DISCOVERY: 'false' } });
  if ((r.status ?? 1) !== 0) return r.status ?? 1;
  // No Windows o electron-builder já gera Ekfrase-Setup.exe.blockmap; no Linux ele só embute no fim do AppImage, então
  // geramos o Ekfrase.AppImage.blockmap separado para o Release diferencial (X12-6).
  const saida = join(MOTOR, 'instalador');
  const appImage = join(saida, 'Ekfrase.AppImage');
  if (process.platform === 'linux' && existsSync(appImage)) {
    await gerarBlockmap(appImage, `${appImage}.blockmap`);
  }
  for (const n of ['Ekfrase-Setup.exe', 'Ekfrase-Setup.exe.blockmap', 'Ekfrase.AppImage', 'Ekfrase.AppImage.blockmap']) {
    assertivo(join(saida, n));
  }
  return 0;
}

/** O executável do Electron desta pasta (`npm ci` em sistema/motor). */
export function electron(): string {
  try {
    return createRequire(join(MOTOR, 'package.json'))('electron') as unknown as string;
  } catch {
    throw new Error('O Electron do Motor não está instalado: rode "npm ci" em sistema/motor.');
  }
}

/**
 * `--castelo` (X12-3, só para ver): monta o castelo do site como pacote, numa pasta de pacotes com o catálogo assinado por
 * uma chave de TESTE nova (nunca a da Ekfrase), e abre o Motor com um perfil novo numa pasta temporária: o castelo se
 * instala ao ligar. Os outros apps aparecem no balcão "Instalar" (sem pacote).
 */
async function pastaComOCastelo(): Promise<Record<string, string>> {
  const raiz = join(MOTOR, '..', '..');
  const castelo = join(raiz, 'apps', 'castelo');
  const r = spawnSync(process.execPath, [join(raiz, 'node_modules', 'vite', 'bin', 'vite.js'), 'build', '--logLevel', 'warn'], { cwd: castelo, stdio: 'inherit' });
  if (r.status !== 0) throw new Error('a build do castelo falhou');
  const { montarPacote } = await import('../../../scripts/pacote-app.ts');
  const { assinadorTeste } = await import('../../../tests/gravador/imagem-teste.ts');
  const trab = mkdtempSync(join(tmpdir(), 'motor-castelo-'));
  const pacotes = join(trab, 'pacotes');
  mkdirSync(pacotes);
  const { bytes, item } = montarPacote(JSON.parse(readFileSync(join(castelo, 'ekfrase.app.json'), 'utf8')), join(castelo, 'dist'));
  writeFileSync(join(pacotes, `${item.id}-${item.versao}.ekfr`), bytes);
  const a = assinadorTeste();
  const catalogo = Buffer.from(JSON.stringify({ v: 1, emitido: new Date().toISOString().slice(0, 10), apps: [item] }));
  writeFileSync(join(pacotes, 'catalogo-apps.json'), catalogo);
  writeFileSync(join(pacotes, 'catalogo-apps.json.minisig'), a.assinar(catalogo));
  writeFileSync(join(trab, 'chave.pub'), a.chave);
  console.log(`Castelo em ${pacotes} (perfil de teste em ${trab})`);
  return { EKFRASE_MOTOR_PERFIL: join(trab, 'perfil'), EKFRASE_MOTOR_PACOTES: pacotes, EKFRASE_MOTOR_CHAVE: join(trab, 'chave.pub') };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const args = process.argv.slice(2);
  await montar();
  if (args.includes('--instalador')) process.exit(await instalador());
  if (!args.includes('--sem-abrir')) {
    const { ELECTRON_RUN_AS_NODE: _comoNode, ...env } = process.env;
    const extra = args.includes('--castelo') ? await pastaComOCastelo() : {};
    const r = spawnSync(electron(), [MOTOR], { stdio: 'inherit', env: { ...env, ...extra } });
    process.exit(r.status ?? 0);
  }
}
