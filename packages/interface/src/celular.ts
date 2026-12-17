// SPDX-License-Identifier: MPL-2.0

/**
 * O APP NO CELULAR (DEC-P092, `docs/APP-NO-CELULAR.md`): instalar como app, só no celular e no tablet.
 * - `ligarAppNoCelular` (no começo de todo app publicado): registra o service worker (abrir sem internet; no build) e, SÓ no
 *   celular, põe na página o manifesto do idioma da pessoa e os ícones da Apple (no computador, sem manifesto, o navegador
 *   não oferece instalar); guarda o convite do navegador (`beforeinstallprompt`) para o nosso botão; aberto pelo ícone na
 *   entrada (`/<app>/`), vai direto ao app aberto (`/<app>/app`: o iPhone às vezes guarda o endereço em que a pessoa estava).
 * - O botão e a faixa da primeira vez são o `InstalarNoCelular.tsx` (na `AcoesTopo`: entrada, app aberto e castelo).
 */

/** O que o navegador diz do aparelho (separado para o teste). */
export interface Aparelho {
  readonly ua: string;
  /** `navigator.userAgentData.mobile` (Chromium), quando existe. */
  readonly mobile?: boolean | undefined;
  readonly toques: number;
}

/** Celular ou tablet? (o iPad de hoje se diz Mac: tela de toque o entrega). */
export function ehCelularPor(a: Aparelho): boolean {
  if (a.mobile === true) return true;
  if (/Android|iPhone|iPad|iPod|Mobile/i.test(a.ua)) return true;
  return /Macintosh/.test(a.ua) && a.toques > 1;
}

/** iPhone ou iPad (o Safari não deixa um botão instalar: a janela mostra os 2 toques). */
export function ehApplePor(a: Aparelho): boolean {
  return /iPhone|iPad|iPod/.test(a.ua) || (/Macintosh/.test(a.ua) && a.toques > 1);
}

/** Aberto pelo ícone na entrada do app: para onde ir (o app aberto), ou null. O castelo (base `/`) não muda. */
export function destinoAoAbrirPeloIcone(caminho: string, base: string): string | null {
  if (base === '/') return null;
  const semBarra = base.replace(/\/$/, '');
  return caminho === base || caminho === semBarra || caminho === `${base}index.html` ? `${base}app` : null;
}

const chaveVisto = (app: string) => `ekfrase.celular.${app}.visto`;

interface Convite {
  prompt(): Promise<void>;
  readonly userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

let convite: Convite | null = null;
let instalou = false;
let appAtual = '';
const quemOuve = new Set<() => void>();
const avisar = () => quemOuve.forEach((f) => f());

function aparelho(): Aparelho {
  const n = navigator as Navigator & { userAgentData?: { mobile?: boolean } };
  return { ua: n.userAgent, mobile: n.userAgentData?.mobile, toques: n.maxTouchPoints ?? 0 };
}

export const ehCelular = (): boolean => typeof navigator !== 'undefined' && ehCelularPor(aparelho());

/** Aberto pelo ícone (já instalado). */
export function abertoComoApp(): boolean {
  if (typeof window === 'undefined') return false;
  return instalou || window.matchMedia?.('(display-mode: standalone)').matches === true || (navigator as Navigator & { standalone?: boolean }).standalone === true;
}

/** Como instalar aqui: `convite` (o botão chama a janela do navegador), `apple` (os 2 toques do Safari), `menu` (o caminho
 * pelo menu do navegador: o Firefox, ou o Chrome antes do convite chegar) ou `nada` (computador, ou já instalado). */
export function jeitoDeInstalar(): 'convite' | 'apple' | 'menu' | 'nada' {
  if (!appAtual || !ehCelular() || abertoComoApp()) return 'nada';
  if (convite) return 'convite';
  return ehApplePor(aparelho()) ? 'apple' : 'menu';
}

/** Chama a janela do navegador (só com o `convite`). */
export async function instalar(): Promise<boolean> {
  const c = convite;
  if (!c) return false;
  convite = null;
  await c.prompt();
  const { outcome } = await c.userChoice;
  if (outcome === 'accepted') instalou = true;
  avisar();
  return outcome === 'accepted';
}

/** Avisa quando o jeito de instalar muda (o convite chegou, instalou). Devolve o desligar. */
export function aoMudarInstalar(f: () => void): () => void {
  quemOuve.add(f);
  return () => quemOuve.delete(f);
}

/** A faixa da primeira visita: já foi vista (fechada ou usada) neste app? */
export function faixaJaVista(): boolean {
  try {
    return localStorage.getItem(chaveVisto(appAtual)) !== null;
  } catch {
    return true;
  }
}

export function marcarFaixaVista(): void {
  try {
    localStorage.setItem(chaveVisto(appAtual), '1');
  } catch {
    // sem localStorage: a faixa volta na próxima visita; nada se perde
  }
  avisar();
}

export interface OpcoesDoAppNoCelular {
  /** "notas", "writer", "castelo"… (o mesmo do `appNoCelular` do `vite.config.ts`). */
  readonly app: string;
  /** `import.meta.env.BASE_URL` (`/notas/`; o castelo, `/`). */
  readonly base: string;
  /** `import.meta.env.PROD`: o service worker e o manifesto só existem no build. */
  readonly producao: boolean;
  /** O idioma da pessoa agora (o manifesto do idioma: quem instala em inglês instala em inglês). */
  readonly idioma: () => string;
  /** Avisa quando o idioma muda (o `tr.aoTrocar`). */
  readonly aoTrocarIdioma?: (f: () => void) => void;
}

function porNaCabeca(tag: string, attrs: Record<string, string>): HTMLElement {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
  document.head.appendChild(el);
  return el;
}

/** No começo de todo app publicado (antes de desenhar a primeira tela). */
export function ligarAppNoCelular(o: OpcoesDoAppNoCelular): void {
  appAtual = o.app;
  if (!o.producao) return;
  if ('serviceWorker' in navigator) {
    void navigator.serviceWorker.register(`${o.base}sw.js`, { updateViaCache: 'none' }).catch(() => undefined);
  }
  if (!ehCelular()) return;

  if (abertoComoApp()) {
    const destino = destinoAoAbrirPeloIcone(location.pathname, o.base);
    if (destino) history.replaceState(history.state, '', destino + location.search);
  }

  const manifesto = porNaCabeca('link', { rel: 'manifest', href: `${o.base}manifest.${o.idioma()}.webmanifest` });
  o.aoTrocarIdioma?.(() => manifesto.setAttribute('href', `${o.base}manifest.${o.idioma()}.webmanifest`));
  porNaCabeca('link', { rel: 'apple-touch-icon', href: `${o.base}icones/icone-180.png` });
  porNaCabeca('meta', { name: 'apple-mobile-web-app-capable', content: 'yes' });
  porNaCabeca('meta', { name: 'mobile-web-app-capable', content: 'yes' });

  window.addEventListener('beforeinstallprompt', (e) => {
    // a mini-barra do Chrome não aparece: o nosso botão e a nossa faixa chamam a janela quando a pessoa quer
    e.preventDefault();
    convite = e as unknown as Convite;
    avisar();
  });
  window.addEventListener('appinstalled', () => {
    instalou = true;
    convite = null;
    marcarFaixaVista();
    avisar();
  });
}
