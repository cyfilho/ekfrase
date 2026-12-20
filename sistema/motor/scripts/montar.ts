// SPDX-License-Identifier: MPL-2.0
/**
 * Monta o Motor desktop (X12-2). Da raiz do repositório:
 *
 *   npm run motor                  monta e abre (o Electron desta pasta: `npm ci` aqui antes)
 *   npm run motor -- --sem-abrir   só monta (dist/)
 *
 * O que vai para `dist/`:
 *   main.cjs     o processo principal (src/main.ts + o gerenciador + a janela travada da casca)
 *   preload.cjs  o preload dos apps (vazio)
 *
 * Sem instalador ainda: o do Windows e o do Linux vêm com o Writer, na X12-5.
 */
import { spawnSync } from 'node:child_process';
import { mkdirSync, rmSync } from 'node:fs';
import { builtinModules, createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'vite';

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
      minify: false,
      sourcemap: false,
      copyPublicDir: false,
      rollupOptions: { external: externos, output: { format: 'cjs', entryFileNames: `${nome}.cjs`, codeSplitting: false } },
    },
  });
}

export async function montar(): Promise<void> {
  rmSync(DIST, { recursive: true, force: true });
  mkdirSync(DIST, { recursive: true });
  await empacotar('src/main.ts', 'main');
  await empacotar('src/preload.ts', 'preload');
  console.log(`Motor montado em ${DIST}`);
}

/** O executável do Electron desta pasta (`npm ci` em sistema/motor). */
export function electron(): string {
  try {
    return createRequire(join(MOTOR, 'package.json'))('electron') as unknown as string;
  } catch {
    throw new Error('O Electron do Motor não está instalado: rode "npm ci" em sistema/motor.');
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const args = process.argv.slice(2);
  await montar();
  if (!args.includes('--sem-abrir')) {
    const { ELECTRON_RUN_AS_NODE: _comoNode, ...env } = process.env;
    const r = spawnSync(electron(), [MOTOR], { stdio: 'inherit', env });
    process.exit(r.status ?? 0);
  }
}
