// SPDX-License-Identifier: MPL-2.0

import { defineConfig } from 'vite';
import { appNoCelular } from '../../tools/app-no-celular/plugin.ts';

/**
 * No ar, o Writer mora em ekfrase.com/writer/ e a ponte PHP em ekfrase.com/api/. No computador, o
 * mesmo desenho: /api vai ao `php -S` da porta 8090.
 */
export default defineConfig({
  base: '/writer/',
  // instalar no celular e abrir sem internet (DEC-P092; era o apps/writer/pwa até 17/12/2026)
  plugins: [appNoCelular({ app: 'writer', cor: '#1b2440' })],
  // um preact só: com as junções do npm em "c:\" minúsculo, o Windows achava duas cópias (e os hooks quebravam)
  // e um yjs só (X8-2): o `y-codemirror.next` da folha e o `@ekfrase/sincronia` têm de ver o MESMO Y.Text
  resolve: { dedupe: ['preact', 'yjs'] },
  oxc: { jsx: { runtime: 'automatic', importSource: 'preact' } },
  server: {
    host: '127.0.0.1',
    port: 5350,
    strictPort: true,
    proxy: { '/api': 'http://127.0.0.1:8090' },
  },
  build: { target: 'es2022' },
});
