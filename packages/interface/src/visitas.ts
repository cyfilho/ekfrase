// SPDX-License-Identifier: MPL-2.0

/**
 * As visitas do site (P2, 03/12/2026; `COMECAR.md` §P e `ponte/src/Visitas.php`). Cada página do site manda à ponte um
 * aviso pequeno, `POST visita`: a página (só a pasta do endereço), o domínio de onde a pessoa veio e se é celular ou
 * computador. Sem cookie, sem serviço de fora: a ponte conta e o painel da equipe (`/equipe/painel`) mostra.
 *
 * Conta como TESTE (marcado, não apagado; o painel mostra sem eles) o navegador marcado com "Não contar este navegador"
 * (o botão no painel, guardado aqui no `localStorage`) e o navegador dirigido por programa (`navigator.webdriver`: os
 * scripts do Playwright, `ver.ts`, `teclado.ts`, `caixa.ts`, e qualquer outro robô de teste).
 *
 * Só no site (http/https): a casca do Writer no computador e o Writer OS (`ambienteFechado`) nunca mandam.
 */

import { ambienteFechado } from './ambiente.ts';
import { aoMudarConta, contaAtual, oferece } from './ponte.ts';

export const CHAVE_NAO_CONTAR = 'ekfrase.nao-contar';

/** Este navegador está marcado para não contar (o Alcy liga nos aparelhos dele). */
export function naoContarEsteNavegador(): boolean {
  try {
    return localStorage.getItem(CHAVE_NAO_CONTAR) === '1';
  } catch {
    return false;
  }
}

export function marcarNaoContar(sim: boolean): void {
  try {
    if (sim) localStorage.setItem(CHAVE_NAO_CONTAR, '1');
    else localStorage.removeItem(CHAVE_NAO_CONTAR);
  } catch {
    // sem armazenamento: nada a guardar
  }
}

/**
 * A página que conta: a pasta do endereço, até 3 partes só de letras e hífen, parando no primeiro pedaço com número,
 * ponto ou código (assim nenhum código de link, id ou nome de arquivo chega à ponte). O modo jogo do castelo
 * (`/#/patio`) vira `/jogo/patio`.
 */
export function paginaDe(caminho: string, hash = ''): string {
  let partes = caminho.split('/').filter(Boolean);
  if (partes.length === 0 && hash.startsWith('#/')) partes = ['jogo', ...hash.slice(2).split(/[/?#]/).filter(Boolean)];
  const boas: string[] = [];
  for (const p of partes) {
    let s: string;
    try {
      s = decodeURIComponent(p).toLowerCase();
    } catch {
      break;
    }
    if (boas.length === 3 || !/^[a-z][a-z-]{0,39}$/.test(s)) break;
    boas.push(s);
  }
  return '/' + boas.join('/');
}

/** O domínio de onde a pessoa veio (sem `www.`); de dentro do próprio site, ou sem referência, nada. */
export function origemDe(referencia: string, aqui: string): string {
  try {
    const host = new URL(referencia).hostname.toLowerCase().replace(/^www\./, '');
    return host && host !== aqui.toLowerCase().replace(/^www\./, '') ? host : '';
  } catch {
    return '';
  }
}

function aparelho(): 'celular' | 'computador' {
  const dados = (navigator as Navigator & { userAgentData?: { mobile?: boolean } }).userAgentData;
  if (typeof dados?.mobile === 'boolean') return dados.mobile ? 'celular' : 'computador';
  const ua = navigator.userAgent;
  // O iPad se apresenta como Mac, mas tem toque.
  return /Mobi|Android|iPhone|iPad|iPod/i.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1) ? 'celular' : 'computador';
}

let iniciado = false;
let ultima = '';
let primeira = true;

function mandar(): void {
  if (ambienteFechado() || !oferece('visita')) return;
  const pagina = paginaDe(location.pathname, location.hash);
  if (pagina === ultima) return;
  ultima = pagina;
  const corpo = {
    pagina,
    origem: primeira ? origemDe(document.referrer, location.hostname) : '',
    aparelho: aparelho(),
    teste: naoContarEsteNavegador() || navigator.webdriver === true,
  };
  primeira = false;
  void fetch('/api/v1/visita', {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json', 'X-Ekfrase-Visita': '1' },
    body: JSON.stringify(corpo),
  })
    // Lê a resposta (pequena) até o fim: sem isso o Chrome não dá o pedido por terminado, e o "networkidle" dos
    // scripts do Playwright (ver.ts, teclado) nunca chegava.
    .then((r) => r.arrayBuffer())
    .catch(() => undefined);
}

/**
 * Começa a contar (uma vez por página; o `index.ts` chama). A primeira visita espera o `conta/eu` da página (até 4 s):
 * assim a ponte já vê a sessão (a conta da equipe é marcada como interna) e a visita nunca abre uma sessão por conta
 * própria. Depois, cada troca de tela (pushState, voltar, o `#/` do modo jogo) conta de novo se a página mudou.
 */
export function iniciarVisitas(): void {
  if (iniciado || typeof window === 'undefined' || typeof location === 'undefined') return;
  if (location.protocol !== 'https:' && location.protocol !== 'http:') return;
  iniciado = true;

  let comecou = false;
  const comecar = () => {
    if (comecou) return;
    comecou = true;
    parar();
    clearTimeout(relogio);
    mandar();
    let espera: ReturnType<typeof setTimeout> | undefined;
    const mudou = () => {
      clearTimeout(espera);
      espera = setTimeout(mandar, 300);
    };
    for (const nome of ['pushState', 'replaceState'] as const) {
      const original = history[nome];
      history[nome] = function (this: History, ...args: Parameters<History['pushState']>) {
        const r = original.apply(this, args);
        mudou();
        return r;
      };
    }
    addEventListener('popstate', mudou);
    addEventListener('hashchange', mudou);
  };
  const parar = aoMudarConta(() => {
    if (!contaAtual().carregando) comecar();
  });
  const relogio = setTimeout(comecar, 4000);
  if (!contaAtual().carregando) comecar();
}
