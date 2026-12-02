// SPDX-License-Identifier: MPL-2.0

/**
 * O CATÁLOGO ASSINADO e a assinatura dos plugins (ARQUITETURA §8.6 e §13.4; especificação §5).
 * - O catálogo oficial é um `catalogo.json` com o lacre minisign da Ekfrase (a chave das atualizações, `2B28FD813F9BFCDC`),
 *   conferido aqui em JS puro (`@noble`), para servir no navegador e no Motor desktop. Lacre errado = nada instala.
 * - Cada plugin do catálogo tem o SHA-256 do pacote; o manifesto, o de cada arquivo.
 * - O plugin de outra pessoa vem assinado pela identidade dela (contexto `plugin-autor`, sobre o manifesto em JSON
 *   canônico) e aparece "de <autor>, não conferido pela Ekfrase".
 */
import { ed25519 } from '@noble/curves/ed25519.js';
import { blake2b } from '@noble/hashes/blake2.js';
import { sha256 } from '@noble/hashes/sha2.js';
import { bytesToHex, utf8ToBytes } from '@noble/hashes/utils.js';
import { bytesCanonicos, conferirAssinatura, enderecoDe, type ChavesPublicas, type ValorCanonico } from '@ekfrase/identidade';
import { lerManifestoPlugin, type ManifestoPlugin, type TipoDePlugin } from './manifesto.ts';
import { ID_PLUGIN, VERSAO } from './nomes.ts';

/** A chave pública minisign da Ekfrase (a mesma de `packages/atualizacoes/src/chave.ts`; o teste confere que são iguais). */
export const CHAVE_DO_CATALOGO = 'RWTc/Js/gf0oK0nfAK7FtHtHncwhyq2JI/0IovnJw9pJb5h0isuza+Wz';

export interface ChaveMinisign {
  readonly id: Uint8Array;
  readonly publica: Uint8Array;
}

function base64(texto: string): Uint8Array | null {
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(texto) || texto.length % 4 !== 0) return null;
  try {
    return Uint8Array.from(atob(texto), (c) => c.charCodeAt(0));
  } catch {
    return null;
  }
}

const iguais = (a: Uint8Array, b: Uint8Array) => a.length === b.length && a.every((x, i) => x === b[i]);
const linhas = (t: string) =>
  t
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

/** Lê uma chave pública minisign (a linha em base64, com ou sem o comentário). */
export function lerChaveMinisign(texto: string): ChaveMinisign | null {
  const l = linhas(texto).filter((x) => !x.startsWith('untrusted comment:'));
  const b = base64(l[0] ?? '');
  if (!b || b.length !== 42 || b[0] !== 0x45 || b[1] !== 0x64) return null;
  return { id: b.slice(2, 10), publica: b.slice(10) };
}

export type ConferenciaDoLacre = { ok: true; comentario: string } | { ok: false; motivo: 'formato' | 'antiga' | 'outra-chave' | 'assinatura' };

/** Confere o lacre minisign (`.minisig`, só o pré-hash "ED") dos bytes. */
export function conferirLacre(chave: ChaveMinisign, minisig: string, bytes: Uint8Array): ConferenciaDoLacre {
  const l = linhas(minisig);
  if (l.length < 4 || !l[0]!.startsWith('untrusted comment:') || !l[2]!.startsWith('trusted comment: ')) return { ok: false, motivo: 'formato' };
  const s = base64(l[1]!);
  const global = base64(l[3]!);
  if (!s || !global || s.length !== 74 || global.length !== 64) return { ok: false, motivo: 'formato' };
  if (s[0] === 0x45 && s[1] === 0x64) return { ok: false, motivo: 'antiga' };
  if (s[0] !== 0x45 || s[1] !== 0x44) return { ok: false, motivo: 'formato' };
  if (!iguais(s.slice(2, 10), chave.id)) return { ok: false, motivo: 'outra-chave' };
  const sig = s.slice(10);
  const comentario = l[2]!.slice('trusted comment: '.length);
  const confere = (assinatura: Uint8Array, mensagem: Uint8Array) => {
    try {
      return ed25519.verify(assinatura, mensagem, chave.publica, { zip215: false });
    } catch {
      return false;
    }
  };
  if (!confere(sig, blake2b(bytes, { dkLen: 64 }))) return { ok: false, motivo: 'assinatura' };
  const comComentario = new Uint8Array(sig.length + utf8ToBytes(comentario).length);
  comComentario.set(sig);
  comComentario.set(utf8ToBytes(comentario), sig.length);
  if (!confere(global, comComentario)) return { ok: false, motivo: 'assinatura' };
  return { ok: true, comentario };
}

export interface ItemDoCatalogo {
  readonly id: string;
  readonly versao: string;
  readonly tipo: TipoDePlugin;
  readonly encaixe: string;
  readonly autor: string;
  /** O SHA-256 (hex) do pacote `.ekfr` do plugin. */
  readonly sha256: string;
}

export interface Catalogo {
  readonly v: 1;
  /** `AAAA-MM-DD`: um catálogo mais velho que o que já se tem não substitui o novo. */
  readonly emitido: string;
  readonly plugins: readonly ItemDoCatalogo[];
}

export type ConferenciaDoCatalogo = { ok: true; catalogo: Catalogo } | { ok: false; motivo: 'formato' | 'antiga' | 'outra-chave' | 'assinatura' | 'conteudo' | 'mais-velho' };

const TETO_DO_CATALOGO = 4 * 1024 * 1024;

/**
 * Confere o catálogo: primeiro o lacre, depois o conteúdo (estrito). `jaTenho` = a data do catálogo guardado; um mais
 * velho é recusado (ninguém volta o catálogo para uma versão que tinha um plugin retirado).
 */
export function conferirCatalogo(bytes: Uint8Array, minisig: string, chave: ChaveMinisign, jaTenho?: string): ConferenciaDoCatalogo {
  if (bytes.length > TETO_DO_CATALOGO) return { ok: false, motivo: 'conteudo' };
  const lacre = conferirLacre(chave, minisig, bytes);
  if (!lacre.ok) return { ok: false, motivo: lacre.motivo };
  let x: unknown;
  try {
    x = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
  } catch {
    return { ok: false, motivo: 'conteudo' };
  }
  const catalogo = lerCatalogo(x);
  if (!catalogo) return { ok: false, motivo: 'conteudo' };
  if (jaTenho !== undefined && catalogo.emitido < jaTenho) return { ok: false, motivo: 'mais-velho' };
  return { ok: true, catalogo };
}

function lerCatalogo(x: unknown): Catalogo | null {
  if (!x || typeof x !== 'object' || Array.isArray(x)) return null;
  const o = x as Record<string, unknown>;
  if (Object.keys(o).sort().join() !== 'emitido,plugins,v' || o['v'] !== 1) return null;
  if (typeof o['emitido'] !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(o['emitido']) || !Array.isArray(o['plugins'])) return null;
  const vistos = new Set<string>();
  const plugins: ItemDoCatalogo[] = [];
  for (const p of o['plugins'] as unknown[]) {
    if (!p || typeof p !== 'object' || Array.isArray(p)) return null;
    const i = p as Record<string, unknown>;
    if (Object.keys(i).sort().join() !== 'autor,encaixe,id,sha256,tipo,versao') return null;
    const ok =
      typeof i['id'] === 'string' &&
      ID_PLUGIN.test(i['id']) &&
      typeof i['versao'] === 'string' &&
      VERSAO.test(i['versao']) &&
      (i['tipo'] === 'dados' || i['tipo'] === 'logica' || i['tipo'] === 'tela') &&
      typeof i['encaixe'] === 'string' &&
      /^[a-z][a-z0-9-]{1,31}\.[a-z][a-z0-9-]{0,31}$/.test(i['encaixe']) &&
      (i['autor'] === 'ekfrase' || (typeof i['autor'] === 'string' && /^[0-9a-f]{32}$/.test(i['autor']))) &&
      typeof i['sha256'] === 'string' &&
      /^[0-9a-f]{64}$/.test(i['sha256']);
    if (!ok) return null;
    const chave = `${i['id']}@${i['versao']}`;
    if (vistos.has(chave)) return null;
    vistos.add(chave);
    plugins.push(i as unknown as ItemDoCatalogo);
  }
  return { v: 1, emitido: o['emitido'], plugins };
}

export type ConferenciaDoPlugin =
  | { ok: true; manifesto: ManifestoPlugin; origem: 'catalogo' | 'autor' }
  | { ok: false; motivo: 'fora-do-catalogo' | 'pacote-mexido' | 'manifesto' | 'manifesto-diferente' | 'arquivo-mexido' | 'arquivo-faltando' | 'arquivo-a-mais' | 'assinatura-do-autor' };

/** Os arquivos batem com o manifesto, um a um (nem a mais nem a menos)? */
function conferirArquivos(m: ManifestoPlugin, arquivos: Readonly<Record<string, Uint8Array>>): ConferenciaDoPlugin | null {
  for (const n of Object.keys(arquivos)) if (!(n in m.arquivos)) return { ok: false, motivo: 'arquivo-a-mais' };
  for (const [n, h] of Object.entries(m.arquivos)) {
    const b = arquivos[n];
    if (!b) return { ok: false, motivo: 'arquivo-faltando' };
    if (bytesToHex(sha256(b)) !== h) return { ok: false, motivo: 'arquivo-mexido' };
  }
  return null;
}

/**
 * Antes de instalar um plugin do catálogo: o pacote tem o SHA-256 do catálogo, o manifesto é o que o catálogo diz
 * (id, versão, tipo, encaixe, autor) e cada arquivo tem o SHA-256 do manifesto.
 */
export function conferirDoCatalogo(catalogo: Catalogo, pacote: Uint8Array, manifesto: unknown, arquivos: Readonly<Record<string, Uint8Array>>): ConferenciaDoPlugin {
  const m = lerManifestoPlugin(manifesto);
  if (!m.ok) return { ok: false, motivo: 'manifesto' };
  const item = catalogo.plugins.find((p) => p.id === m.valor.id && p.versao === m.valor.versao);
  if (!item) return { ok: false, motivo: 'fora-do-catalogo' };
  if (bytesToHex(sha256(pacote)) !== item.sha256) return { ok: false, motivo: 'pacote-mexido' };
  if (item.tipo !== m.valor.tipo || item.encaixe !== m.valor.encaixe || item.autor !== m.valor.autor) return { ok: false, motivo: 'manifesto-diferente' };
  return conferirArquivos(m.valor, arquivos) ?? { ok: true, manifesto: m.valor, origem: 'catalogo' };
}

/** O que a pessoa assina para publicar um plugin seu: o manifesto em JSON canônico, contexto `plugin-autor`. */
export function bytesParaAssinarPlugin(manifesto: ManifestoPlugin): Uint8Array {
  return bytesCanonicos(manifesto as unknown as ValorCanonico);
}

/**
 * Um plugin de outra pessoa (fora do catálogo): o manifesto assinado pela identidade do autor (as chaves públicas dele,
 * que dão o endereço do `autor`) e os arquivos conferidos. A tela diz "de <autor>, não conferido pela Ekfrase".
 */
export function conferirDeAutor(manifesto: unknown, assinatura: Uint8Array, autor: ChavesPublicas, arquivos: Readonly<Record<string, Uint8Array>>): ConferenciaDoPlugin {
  const m = lerManifestoPlugin(manifesto);
  if (!m.ok) return { ok: false, motivo: 'manifesto' };
  if (m.valor.autor === 'ekfrase' || enderecoDe(autor) !== m.valor.autor) return { ok: false, motivo: 'assinatura-do-autor' };
  if (!conferirAssinatura(autor.assinar, 'plugin-autor', bytesParaAssinarPlugin(m.valor), assinatura)) return { ok: false, motivo: 'assinatura-do-autor' };
  return conferirArquivos(m.valor, arquivos) ?? { ok: true, manifesto: m.valor, origem: 'autor' };
}
