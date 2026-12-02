// SPDX-License-Identifier: MPL-2.0

/**
 * OS PLUGINS DE DADOS (ARQUITETURA §8.3; especificação §6): JSON sem código, conferido por um esquema pequeno e fechado
 * (sem expressão regular de fora, sem referência, sem recursão). É o tipo mais seguro e deve ser a maioria: temas, falas
 * de NPC, modelos de história, pincéis, listas de vocabulário. O app declara o encaixe (`encaixes` do manifesto, com o
 * `esquema`); o `dados.json` do plugin passa por `conferirDados` antes de o app ver.
 */

export type Esquema =
  | { readonly tipo: 'texto'; readonly max: number }
  | { readonly tipo: 'numero'; readonly min: number; readonly max: number; readonly inteiro?: boolean }
  | { readonly tipo: 'booleano' }
  | { readonly tipo: 'cor' }
  | { readonly tipo: 'id' }
  | { readonly tipo: 'escolha'; readonly de: readonly string[] }
  | { readonly tipo: 'lista'; readonly item: Esquema; readonly max: number }
  | { readonly tipo: 'objeto'; readonly campos: Readonly<Record<string, Esquema>>; readonly opcionais?: readonly string[] }
  | { readonly tipo: 'mapa'; readonly chave: 'id' | 'idioma'; readonly valor: Esquema; readonly max: number };

const ID = /^[a-z][a-z0-9-]{0,31}$/;
const IDIOMA = /^[a-z]{2,3}(-[A-Z]{2})?$/;
const COR = /^#[0-9a-f]{6}$/;
export const TETO_DOS_DADOS_DO_PLUGIN = 256 * 1024;

export type ConferenciaDosDados = { ok: true } | { ok: false; onde: string };

function conferir(e: Esquema, x: unknown, onde: string): string | null {
  switch (e.tipo) {
    case 'texto':
      return typeof x === 'string' && x.length <= e.max && !/[\u0000-\u0008\u000b-\u001f\u007f]/.test(x) ? null : onde;
    case 'numero':
      return typeof x === 'number' && Number.isFinite(x) && x >= e.min && x <= e.max && (!e.inteiro || Number.isInteger(x)) ? null : onde;
    case 'booleano':
      return typeof x === 'boolean' ? null : onde;
    case 'cor':
      return typeof x === 'string' && COR.test(x) ? null : onde;
    case 'id':
      return typeof x === 'string' && ID.test(x) ? null : onde;
    case 'escolha':
      return typeof x === 'string' && e.de.includes(x) ? null : onde;
    case 'lista': {
      if (!Array.isArray(x) || x.length > e.max) return onde;
      for (let i = 0; i < x.length; i++) {
        const r = conferir(e.item, x[i], `${onde}[${i}]`);
        if (r) return r;
      }
      return null;
    }
    case 'objeto': {
      if (x === null || typeof x !== 'object' || Array.isArray(x)) return onde;
      const o = x as Record<string, unknown>;
      for (const k of Object.keys(o)) if (!Object.hasOwn(e.campos, k)) return `${onde}.${k}`;
      for (const [k, sub] of Object.entries(e.campos)) {
        if (!Object.hasOwn(o, k)) {
          if (e.opcionais?.includes(k)) continue;
          return `${onde}.${k}`;
        }
        const r = conferir(sub, o[k], `${onde}.${k}`);
        if (r) return r;
      }
      return null;
    }
    case 'mapa': {
      if (x === null || typeof x !== 'object' || Array.isArray(x)) return onde;
      const o = x as Record<string, unknown>;
      const chaves = Object.keys(o);
      if (chaves.length > e.max) return onde;
      for (const k of chaves) {
        if (!(e.chave === 'id' ? ID : IDIOMA).test(k)) return `${onde}.${k}`;
        const r = conferir(e.valor, o[k], `${onde}.${k}`);
        if (r) return r;
      }
      return null;
    }
  }
}

/** Confere os dados de um plugin contra o esquema do encaixe. */
export function conferirDados(esquema: Esquema, bytesOuValor: Uint8Array | unknown): ConferenciaDosDados {
  let valor = bytesOuValor;
  if (bytesOuValor instanceof Uint8Array) {
    if (bytesOuValor.length > TETO_DOS_DADOS_DO_PLUGIN) return { ok: false, onde: '$' };
    try {
      valor = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytesOuValor));
    } catch {
      return { ok: false, onde: '$' };
    }
  }
  const r = conferir(esquema, valor, '$');
  return r ? { ok: false, onde: r } : { ok: true };
}

const textoPorIdioma = (max: number): Esquema => ({ tipo: 'mapa', chave: 'idioma', valor: { tipo: 'texto', max }, max: 32 });

/**
 * Os esquemas da versão 1. Esquema novo = um item aqui, a seção na especificação (§6) e um caso no `casos.json`;
 * mudar um que existe quebra os plugins de quem já fez: só com esquema novo (`falas-2`).
 */
export const ESQUEMAS: Readonly<Record<string, Esquema>> = {
  /** As falas dos NPCs do castelo: quem fala, em que período, o texto em cada idioma. */
  falas: {
    tipo: 'objeto',
    campos: {
      falas: {
        tipo: 'lista',
        max: 500,
        item: {
          tipo: 'objeto',
          campos: { npc: { tipo: 'id' }, periodo: { tipo: 'escolha', de: ['qualquer', 'manha', 'tarde', 'noite'] }, texto: textoPorIdioma(280) },
        },
      },
    },
  },
  /** Um tema: o nome por idioma e as cores dos tokens do Guia de Arte (só os que existem; o resto fica o de sempre). */
  tema: {
    tipo: 'objeto',
    campos: {
      nome: textoPorIdioma(60),
      claro: { tipo: 'mapa', chave: 'id', valor: { tipo: 'cor' }, max: 64 },
      escuro: { tipo: 'mapa', chave: 'id', valor: { tipo: 'cor' }, max: 64 },
    },
  },
  /** Uma lista de vocabulário (o Vernákula): a palavra, a tradução por idioma e a dica. */
  vocabulario: {
    tipo: 'objeto',
    campos: {
      nome: textoPorIdioma(80),
      palavras: {
        tipo: 'lista',
        max: 2000,
        item: { tipo: 'objeto', campos: { palavra: { tipo: 'texto', max: 80 }, traducao: textoPorIdioma(160), dica: { tipo: 'texto', max: 280 } }, opcionais: ['dica'] },
      },
    },
  },
};
