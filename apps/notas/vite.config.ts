// SPDX-License-Identifier: MPL-2.0

import { defineConfig } from 'vite';
import { appNoCelular } from '../../tools/app-no-celular/plugin.ts';

/**
 * No ar, o Notas mora em ekfrase.com/notas/ e a ponte PHP em ekfrase.com/api/. No computador, o mesmo desenho: /api vai
 * ao `php -S` da porta 8090.
 */
export default defineConfig({
  base: '/notas/',
  // instalar no celular (DEC-P092): o manifesto, os ícones e o sw.js
  plugins: [appNoCelular({ app: 'notas', cor: '#3b3a2a' })],
  // um preact só: com as junções do npm em "c:\" minúsculo, o Windows achava duas cópias (e os hooks quebravam)
  resolve: { dedupe: ['preact'] },
  oxc: { jsx: { runtime: 'automatic', importSource: 'preact' } },
  server: {
    host: '127.0.0.1',
    port: 5360,
    strictPort: true,
    proxy: { '/api': 'http://127.0.0.1:8090' },
  },
  build: { target: 'es2022' },
});
