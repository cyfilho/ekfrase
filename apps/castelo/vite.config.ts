// SPDX-License-Identifier: MPL-2.0

import { defineConfig } from 'vite';
import { PAGINAS_DO_SITE } from '../../packages/interface/src/enderecos.ts';
import { appNoCelular } from '../../tools/app-no-celular/plugin.ts';

/** O castelo é a página inicial: mora na raiz de ekfrase.com. */
export default defineConfig({
  base: '/',
  // instalar no celular (DEC-P092): o ícone "Ekfrase" abre o castelo; o sw.js da raiz só cuida das páginas do castelo
  // (nada de /<app>/, /api/ nem /motor/: cada app tem o seu)
  plugins: [appNoCelular({ app: 'castelo', cor: '#3b2416', inicio: './', paginas: ['/', '/index.html', ...PAGINAS_DO_SITE.map((p) => `/${p}`)] })],
  // um preact só (a janela do Notas traz as telas do pacote): com as junções do npm em "c:\" minúsculo, o Windows achava
  // duas cópias (e os hooks quebravam), como no Notas
  resolve: { dedupe: ['preact'] },
  oxc: { jsx: { runtime: 'automatic', importSource: 'preact' } },
  // no computador, /api vai para a ponte PHP (porta 8090), como no Vernákula
  server: { host: '127.0.0.1', port: 5300, strictPort: true, proxy: { '/api': 'http://127.0.0.1:8090', '/biblioteca': 'http://127.0.0.1:5330', '/maker': 'http://127.0.0.1:5173', '/vernakula': 'http://127.0.0.1:5310' } },
  build: { target: 'es2022' },
});
