// SPDX-License-Identifier: MPL-2.0

import { defineConfig } from 'vite';

/** A página que mostra as telas do ciclo (`roteiro.ts` a abre). Não vai ao site. */
export default defineConfig({
  root: import.meta.dirname,
  oxc: { jsx: { runtime: 'automatic', importSource: 'preact' } },
  // sem juntar as dependências antes: são todas ESM, e a página abre direto
  optimizeDeps: { noDiscovery: true },
  server: { host: '127.0.0.1', port: 5398, strictPort: true, fs: { allow: ['../../../..'] } },
});
