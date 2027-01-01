// SPDX-License-Identifier: MPL-2.0

/**
 * Servir os arquivos do app (parte do Motor, sem importar o Electron): o que a janela (`janela.ts`, pelo
 * `app://`) entrega. Nunca
 * fora da pasta; o caminho sem extensão que não é arquivo (uma tela do app: `/writer/app/ideias`) recebe o
 * `index.html`, como o `.htaccess` do site; com extensão (um .js que falta) = nada.
 *
 * E o registro do que foi barrado (`travas.bloqueado`), que os testes leem.
 */
import { readFile } from 'node:fs/promises';
import { extname, join, normalize, sep } from 'node:path';

export interface Bloqueio {
  tipo: 'navegar' | 'janela' | 'tecla' | 'permissao' | 'webview' | 'rede-pagina' | 'rede' | 'devtools' | 'ponte' | 'portal';
  alvo: string;
}

/** O que foi bloqueado (para os testes; a casca não mostra). */
export const travas = { bloqueado: [] as Bloqueio[] };
export const anotar = (b: Bloqueio): void => {
  travas.bloqueado.push(b);
  if (travas.bloqueado.length > 500) travas.bloqueado.splice(0, 100);
};

/** O tipo de cada arquivo servido. */
export const TIPOS: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.txt': 'text/plain; charset=utf-8',
  '.md': 'text/markdown; charset=utf-8',
  '.pdf': 'application/pdf',
  '.epub': 'application/epub+zip',
  '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  '.ekfr': 'application/vnd.ekfrase.ekfr+zip',
  '.map': 'application/json; charset=utf-8',
};

/** A política de conteúdo das páginas do app (nada de fora; só o que veio no pacote). */
export const CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self' data:",
  "connect-src 'self'",
  "media-src 'self' blob:",
  "worker-src 'none'",
  "object-src 'none'",
  "frame-src 'none'",
  "base-uri 'none'",
  "form-action 'none'",
].join('; ');

/**
 * A mesma política para os apps do Desktop, que podem ter tarefas em segundo plano (Web Workers) do próprio pacote, como no site: o
 * Maker desenha o mapa nelas. A rede de uma tarefa passa pelas mesmas travas da página.
 */
export const CSP_DO_DESKTOP = CSP.replace("worker-src 'none'", "worker-src 'self'");

/**
 * O caminho do pedido, decodificado (`/writer/a%20b` → `/writer/a b`), ou `null` quando o `%` está malformado
 * (`%E0%A4%A`): o `decodeURIComponent` lançaria e o pedido ficaria sem resposta; assim vira 404 (RA-6/B2).
 */
export function caminhoDoPedido(pathname: string): string | null {
  try {
    return decodeURIComponent(pathname);
  } catch {
    return null;
  }
}

export interface ArquivoDoApp {
  corpo: Buffer;
  tipo: string;
}

/**
 * O arquivo de um caminho do app (`/writer/assets/x.js` com a base `/writer/` → `<pasta>/assets/x.js`), ou `null`.
 * `caminho` já vem decodificado e sem a busca (`?…`).
 */
export async function arquivoDoApp(pasta: string, base: string, caminho: string): Promise<ArquivoDoApp | null> {
  const raiz = normalize(pasta);
  const b = (base || '/').replace(/\/?$/, '/');
  let c = caminho;
  if (b !== '/' && c.startsWith(b)) c = `/${c.slice(b.length)}`;
  if (c === '/' || c === '') c = '/index.html';
  const arquivo = normalize(join(raiz, c));
  if (arquivo !== raiz && !arquivo.startsWith(raiz + sep)) return null;
  const ler = async (f: string): Promise<ArquivoDoApp> => ({ corpo: await readFile(f), tipo: TIPOS[extname(f).toLowerCase()] ?? 'application/octet-stream' });
  try {
    return await ler(arquivo);
  } catch {
    if (extname(c) !== '') return null;
    try {
      return await ler(join(raiz, 'index.html'));
    } catch {
      return null;
    }
  }
}
