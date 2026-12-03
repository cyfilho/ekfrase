// SPDX-License-Identifier: MPL-2.0

/**
 * "CONFERIR ESTE SITE" no navegador (XP, docs/ARQUITETURA.md §13.6): o mesmo que o `scripts/conferir-site.ts` faz
 * no computador, sem nada do Node. Baixa o `manifesto.json` e a assinatura minisign, confere com a chave pública da
 * Ekfrase (Ed25519 sobre o BLAKE2b-512, pelo `@noble`) e refaz o SHA-256 de cada arquivo (`crypto.subtle`).
 * Os formatos são os de `scripts/manifesto-site.ts` e `packages/atualizacoes/src/minisign.ts`: mudou lá, mude aqui.
 */
import { ed25519 } from '@noble/curves/ed25519.js';
import { blake2b } from '@noble/hashes/blake2.js';
import { CHAVE_EKFRASE } from '../../../packages/atualizacoes/src/chave.ts';

export interface ManifestoNoSite {
  versao: 1;
  site: string;
  fonte: string;
  data: string;
  arquivos: Record<string, string>;
}

const base64 = (s: string): Uint8Array => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
const hex = (b: ArrayBuffer): string => Array.from(new Uint8Array(b), (x) => x.toString(16).padStart(2, '0')).join('');
const linhas = (t: string) =>
  t
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

/** O id da chave em texto (como o minisign mostra). */
export const idDaChave = (b: Uint8Array): string => hex(b.slice().reverse().buffer).toUpperCase();

/**
 * A assinatura minisign (`ED`, pré-hash) de `dados` com a chave pública em texto; devolve o comentário de confiança
 * se confere, ou `null`.
 */
export function conferirMinisign(chavePublica: string, assinatura: string, dados: Uint8Array): { comentario: string; id: string } | null {
  try {
    const pk = base64(linhas(chavePublica).filter((x) => !x.startsWith('untrusted comment:'))[0] ?? '');
    const l = linhas(assinatura);
    if (pk.length !== 42 || l.length < 4 || !l[2]!.startsWith('trusted comment: ')) return null;
    const s = base64(l[1]!);
    const global = base64(l[3]!);
    if (s.length !== 74 || global.length !== 64 || s[0] !== 0x45 || s[1] !== 0x44) return null; // "ED"
    if (idDaChave(s.slice(2, 10)) !== idDaChave(pk.slice(2, 10))) return null;
    const sig = s.slice(10);
    const chave = pk.slice(10);
    const comentario = l[2]!.slice('trusted comment: '.length);
    if (!ed25519.verify(sig, blake2b(dados, { dkLen: 64 }), chave)) return null;
    const comCom = new Uint8Array([...sig, ...new TextEncoder().encode(comentario)]);
    if (!ed25519.verify(global, comCom, chave)) return null;
    return { comentario, id: idDaChave(pk.slice(2, 10)) };
  } catch {
    return null;
  }
}

/** Os que o navegador baixa (o servidor, `api/`, e os `.htaccess` o Apache não entrega). */
export const doNavegador = (caminho: string): boolean => !caminho.startsWith('api/') && !caminho.split('/').includes('.htaccess');
/** Os livros da Biblioteca (os arquivos grandes). */
export const ehLivro = (caminho: string): boolean => caminho.startsWith('biblioteca/acervo/') && !caminho.endsWith('.json');

export type Conferencia =
  | { estado: 'assinatura' }
  | { estado: 'erro'; erro: string }
  | {
      estado: 'pronto';
      manifesto: ManifestoNoSite;
      id: string;
      conferidos: number;
      diferentes: string[];
      falharam: string[];
      /** Os do servidor e (se pulados) os livros: não baixados. */
      pulados: number;
    };

async function baixar(caminho: string): Promise<ArrayBuffer> {
  const r = await fetch(`/${caminho.split('/').map(encodeURIComponent).join('/')}`, { cache: 'no-store', redirect: 'error' });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return r.arrayBuffer();
}

export async function conferirEsteSite(livros: boolean, aoAndar: (feitos: number, total: number) => void): Promise<Conferencia> {
  let bytes: Uint8Array;
  let assinatura: string;
  try {
    bytes = new Uint8Array(await baixar('manifesto.json'));
    assinatura = new TextDecoder().decode(await baixar('manifesto.json.minisig'));
  } catch (e) {
    return { estado: 'erro', erro: (e as Error).message };
  }
  const c = conferirMinisign(CHAVE_EKFRASE, assinatura, bytes);
  if (!c) return { estado: 'assinatura' };
  const m = JSON.parse(new TextDecoder().decode(bytes)) as ManifestoNoSite;
  if (m.versao !== 1 || c.comentario !== `${m.site} manifesto ${m.fonte} ${m.data}`) return { estado: 'assinatura' };

  const todos = Object.keys(m.arquivos);
  const fila = todos.filter((k) => doNavegador(k) && (livros || !ehLivro(k)));
  const total = fila.length;
  const r = { estado: 'pronto' as const, manifesto: m, id: c.id, conferidos: 0, diferentes: [] as string[], falharam: [] as string[], pulados: todos.length - total };
  let feitos = 0;
  aoAndar(0, total);
  const trabalhar = async () => {
    for (let k = fila.shift(); k !== undefined; k = fila.shift()) {
      try {
        if (hex(await crypto.subtle.digest('SHA-256', await baixar(k))) === m.arquivos[k]) r.conferidos++;
        else r.diferentes.push(k);
      } catch (e) {
        r.falharam.push(`${k} (${(e as Error).message})`);
      }
      aoAndar(++feitos, total);
    }
  };
  await Promise.all(Array.from({ length: 6 }, trabalhar));
  r.diferentes.sort();
  r.falharam.sort();
  return r;
}
