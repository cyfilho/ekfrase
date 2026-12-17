// SPDX-License-Identifier: MPL-2.0

import { createHash } from 'node:crypto';
import { existsSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Plugin, ResolvedConfig } from 'vite';

/**
 * O APP NO CELULAR (DEC-P092, `docs/APP-NO-CELULAR.md`): o plugin do Vite que todo app publicado usa (só no build;
 * `npm run <app>` não tem service worker nem manifesto). Nasceu do `apps/writer/pwa/plugin.ts` (12/11/2026).
 * - grava um manifesto POR IDIOMA, `manifest.<idioma>.webmanifest` (e `manifest.webmanifest` = o pt-BR), com o nome, o nome
 *   curto e a descrição tirados de `locales/<idioma>/<app>.json` (`celular.nome`, `celular.curto`, `celular.descricao`;
 *   nenhum texto aqui). O ícone abre SEMPRE o app aberto (`start_url` = `./app`), nunca a entrada. **O link do manifesto
 *   não vai no `index.html`:** o `ligarAppNoCelular` (`packages/interface/src/celular.ts`) o põe só no celular e no tablet;
 * - grava `sw.js` = a lista dos arquivos do build + uma versão (hash do conteúdo de todos) + o código de `sw.js` daqui.
 *   Mudou qualquer arquivo, muda o `sw.js`, e o navegador se atualiza.
 */
const AQUI = fileURLToPath(new URL('.', import.meta.url));
const RAIZ = resolve(AQUI, '..', '..');
/** O .woff fica de fora: todo navegador com service worker lê .woff2. */
const FORA = /(^sw\.js$|\.map$|\.woff$|\.webmanifest$)/;

export interface OpcoesDoAppNoCelular {
  /** A pasta do app e o arquivo dos textos (`locales/<idioma>/<app>.json`): "notas", "writer", "castelo"… */
  readonly app: string;
  /** A cor do fundo e da barra do app instalado (a mesma do `theme-color` do `index.html`). */
  readonly cor: string;
  /** Onde o ícone abre, a partir da pasta do app. Padrão: `./app` (o app aberto). O castelo: `./`. */
  readonly inicio?: string;
  /**
   * As páginas que o service worker serve sem internet (caminhos no endereço). Padrão: tudo o que está dentro da pasta
   * do app. O castelo, que mora na raiz, passa só as dele: nada de `/<app>/`, `/api/` nem `/motor/` passa por ele.
   */
  readonly paginas?: readonly string[];
  /** Arquivos do build que NÃO entram no service worker (a Biblioteca: `acervo/`, grande, vem da rede como hoje). */
  readonly semGuardar?: RegExp;
}

function arquivosDe(dir: string): string[] {
  const out: string[] = [];
  for (const n of readdirSync(dir)) {
    const f = join(dir, n);
    if (statSync(f).isDirectory()) out.push(...arquivosDe(f));
    else out.push(f);
  }
  return out;
}

/**
 * O manifesto de um idioma (exportado para o teste). `base` é a pasta do app no site (`/notas/`). O `id` vai com o caminho
 * inteiro (`/notas/app`): o navegador o lê a partir da raiz do site, e `./app` daria o mesmo `/app` a todos os apps.
 */
export function manifestoDe(o: OpcoesDoAppNoCelular, base: string, idioma: string, textos: Record<string, string>): string {
  const texto = (k: string): string => {
    const v = textos[`celular.${k}`];
    if (typeof v !== 'string' || !v) throw new Error(`locales/${idioma}/${o.app}.json não tem "celular.${k}"`);
    return v;
  };
  const inicio = o.inicio ?? './app';
  const manifesto = {
    id: base + inicio.replace(/^\.\//, ''),
    name: texto('nome'),
    short_name: texto('curto'),
    description: texto('descricao'),
    lang: idioma,
    start_url: inicio,
    scope: './',
    display: 'standalone',
    background_color: o.cor,
    theme_color: o.cor,
    icons: [
      { src: 'icones/icone-192.png', sizes: '192x192', type: 'image/png', purpose: 'any maskable' },
      { src: 'icones/icone-512.png', sizes: '512x512', type: 'image/png', purpose: 'any maskable' },
    ],
  };
  return `${JSON.stringify(manifesto, null, 2)}\n`;
}

export function appNoCelular(o: OpcoesDoAppNoCelular): Plugin {
  let config: ResolvedConfig;
  return {
    name: 'ekfrase-app-no-celular',
    apply: 'build',
    configResolved(c) {
      config = c;
    },
    writeBundle() {
      const saida = resolve(config.root, config.build.outDir);
      const locales = join(RAIZ, 'locales');
      const textosDe = (idioma: string) => JSON.parse(readFileSync(join(locales, idioma, `${o.app}.json`), 'utf8')) as Record<string, string>;
      const idiomas = readdirSync(locales).filter((n) => statSync(join(locales, n)).isDirectory() && existsSync(join(locales, n, `${o.app}.json`)));
      for (const idioma of idiomas) writeFileSync(join(saida, `manifest.${idioma}.webmanifest`), manifestoDe(o, config.base, idioma, textosDe(idioma)));
      writeFileSync(join(saida, 'manifest.webmanifest'), manifestoDe(o, config.base, 'pt-BR', textosDe('pt-BR')));

      const arquivos = arquivosDe(saida)
        .map((f) => relative(saida, f).split(sep).join('/'))
        .filter((a) => !FORA.test(a) && !(o.semGuardar?.test(a) ?? false))
        .sort();
      const h = createHash('sha256');
      for (const a of arquivos) h.update(a).update(readFileSync(join(saida, a)));
      const versao = h.digest('hex').slice(0, 12);
      const dados = { app: o.app, versao, arquivos, paginas: o.paginas ?? null };
      const codigo = readFileSync(join(AQUI, 'sw.js'), 'utf8').split('\n');
      writeFileSync(join(saida, 'sw.js'), `${codigo[0]}\nself.EKFRASE_OFFLINE = ${JSON.stringify(dados)};\n${codigo.slice(1).join('\n')}`);
      config.logger.info(`  sw.js (${o.app}): versão ${versao}, ${arquivos.length} arquivos para usar sem internet`);
    },
  };
}
