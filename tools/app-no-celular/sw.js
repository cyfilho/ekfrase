// SPDX-License-Identifier: MPL-2.0
/*
 * O service worker comum dos apps do Ekfrase (DEC-P092, `docs/APP-NO-CELULAR.md`; nasceu do do Writer, 08 a 12/11/2026):
 * deixa o app ABRIR sem internet depois da primeira visita. Os dados não moram aqui (moram no IndexedDB do aparelho); aqui
 * fica só a casca: a página, o JS, o CSS, as fontes e os ícones.
 *
 * O build (`tools/app-no-celular/plugin.ts`) põe antes deste código `self.EKFRASE_OFFLINE = { app, versao, arquivos,
 * paginas }`: a lista dos arquivos do build e um código que muda sempre que um deles muda (então este arquivo muda, e o
 * navegador instala a versão nova sozinho).
 *
 * Regras (o cuidado de 08/11/2026: uma página velha pedindo um JS que já não existe fica em branco):
 * - A página (`index.html`) e os arquivos dela entram JUNTOS no mesmo cache, um por versão (`<app>-<versao>`). A página
 *   guardada só pede arquivos que estão no mesmo cache.
 * - Abrir o app: rede primeiro (pega a versão nova logo); sem rede, ou se a rede demora, a página da versão guardada.
 * - Arquivos: só os da lista passam por aqui (cache primeiro, depois a rede); o resto vai direto à rede.
 * - Versão nova assume na hora (`skipWaiting` + `clients.claim`), mas o cache da versão anterior fica até a próxima: a aba
 *   que ainda roda o JS velho continua achando os pedaços dele. Cada app só apaga os caches dele (o prefixo `<app>-`).
 * - `/api` nunca passa por aqui. Com `paginas` (o castelo, na raiz), só essas páginas: as pastas dos apps e o `/motor/` não.
 */
const { app: APP, versao: VERSAO, arquivos: ARQUIVOS, paginas: PAGINAS } = self.EKFRASE_OFFLINE;
const PREFIXO = APP + '-';
const CACHE = PREFIXO + VERSAO;
const ESCOPO = new URL(self.registration.scope);
const PAGINA = new URL('index.html', ESCOPO).href;
const DA_LISTA = new Set(ARQUIVOS.map((a) => new URL(a, ESCOPO).pathname));
/** Quanto esperar a rede ao abrir o app antes de usar a página guardada. */
const ESPERA_REDE_MS = 4000;

self.addEventListener('install', (e) => {
  e.waitUntil(
    caches
      .open(CACHE)
      .then((c) => c.addAll(ARQUIVOS.map((a) => new Request(new URL(a, ESCOPO).href, { cache: 'reload' }))))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches
      .keys()
      .then((nomes) => {
        // as chaves vêm na ordem em que os caches foram criados: fica a atual e a anterior
        const nossos = nomes.filter((n) => n.startsWith(PREFIXO) && n !== CACHE);
        const anterior = nossos[nossos.length - 1];
        return Promise.all(nossos.filter((n) => n !== anterior).map((n) => caches.delete(n)));
      })
      .then(() => self.clients.claim()),
  );
});

function comPrazo(promessa, ms) {
  return new Promise((ok, falha) => {
    const t = setTimeout(() => falha(new Error('prazo')), ms);
    promessa.then(
      (r) => (clearTimeout(t), ok(r)),
      (err) => (clearTimeout(t), falha(err)),
    );
  });
}

async function abrirPagina(pedido) {
  try {
    const r = await comPrazo(fetch(pedido), ESPERA_REDE_MS);
    if (r.ok) return r;
    const guardada = await caches.match(PAGINA, { cacheName: CACHE, ignoreVary: true });
    return guardada ?? r;
  } catch (err) {
    const guardada = (await caches.match(PAGINA, { cacheName: CACHE, ignoreVary: true })) ?? (await caches.match(PAGINA, { ignoreVary: true }));
    if (guardada) return guardada;
    throw err;
  }
}

/** A página é deste app? Sem `paginas`, tudo dentro da pasta; com elas, só essas (e o que vem abaixo delas). */
function paginaDoApp(caminho) {
  if (!PAGINAS) return true;
  return PAGINAS.some((p) => caminho === p || (p !== '/' && caminho.startsWith(p + '/')));
}

self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== ESCOPO.origin) return;
  if (!url.pathname.startsWith(ESCOPO.pathname) || url.pathname.startsWith('/api/')) return;

  if (e.request.mode === 'navigate') {
    if (paginaDoApp(url.pathname)) e.respondWith(abrirPagina(e.request));
    return;
  }
  if (!DA_LISTA.has(url.pathname)) return;
  e.respondWith(caches.match(e.request, { ignoreSearch: true, ignoreVary: true }).then((guardado) => guardado ?? fetch(e.request)));
});
