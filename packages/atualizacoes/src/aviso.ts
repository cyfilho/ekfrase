// SPDX-License-Identifier: MPL-2.0

/**
 * O AVISO DE CHAVE NOVA (docs/protocolo/chaves/README.md; docs/SUCESSAO.md §3.2, item 3; docs/ATUALIZACOES.md §7): um
 * aparelho passa a confiar numa chave nova do lacre só quando um aviso assinado por uma chave em que ele já confia (com
 * o papel `avisos`) a anuncia, em cadeia: cada aviso tem um número e o SHA-256 do anterior. Aqui, só a regra (sem
 * rede nem disco): a confiança, aplicar um aviso e juntar a cadeia de várias pastas. Guardar e baixar: `confianca.ts`.
 *
 * A MESMA regra, na mesma ordem e com os mesmos erros, está em bash no Writer OS
 * (`sistema/writer-os/imagem/raiz/usr/lib/ekfrase/ekfrase-chaves.sh`): mudou aqui, mude lá (os casos de
 * `docs/protocolo/chaves/casos.json` conferem as duas).
 */
import { createHash } from 'node:crypto';
import { conferirAssinatura, hashesDeBytes, lerChavePublica } from './minisign.ts';

export type Papel = 'lancamentos' | 'avisos';
export const PAPEIS: readonly Papel[] = ['lancamentos', 'avisos'];
export type MotivoDoAviso = 'rotina' | 'vazou';

export interface ChaveDeConfianca {
  /** 16 dígitos hexadecimais maiúsculos, como o minisign mostra. */
  id: string;
  /** A linha em base64 da chave pública (56 caracteres). */
  chave: string;
  papeis: Papel[];
}

export interface Confianca {
  /** O número do último aviso aplicado (0 = só a gênese). */
  n: number;
  /** O SHA-256 dos bytes do último aviso aplicado. */
  ultimo: string | null;
  chaves: ChaveDeConfianca[];
}

/** Um aviso e a assinatura dele, com o número que o nome do arquivo diz. */
export interface AvisoAssinado {
  n: number;
  texto: string;
  minisig: string;
}

export interface Aviso {
  ekfrase: 'aviso-de-chave';
  v: 1;
  n: number;
  anterior: string | null;
  data: string;
  motivo: MotivoDoAviso;
  texto: string;
  nova: ChaveDeConfianca;
  aposentar: string[];
}

export type MotivoErroAviso = 'tamanho' | 'lacre' | 'formato' | 'fora-de-ordem' | 'conflito' | 'regra' | 'sem-chave';

export class ErroAviso extends Error {
  readonly motivo: MotivoErroAviso;
  /** O número do aviso que falhou. */
  readonly n: number;
  constructor(motivo: MotivoErroAviso, n: number, detalhe = '') {
    super(`aviso de chave ${n}: ${motivo}${detalhe ? ` (${detalhe})` : ''}`);
    this.motivo = motivo;
    this.n = n;
  }
}

export const TAMANHO_MAXIMO_AVISO = 4096;
export const RE_NOME_AVISO = /^ekfrase-chave-(\d{4})\.aviso\.json$/;
export const nomeDoAviso = (n: number): string => `ekfrase-chave-${String(n).padStart(4, '0')}.aviso.json`;
export const comentarioDoAviso = (n: number): string => `Ekfrase aviso de chave ${n}`;

const RE_ID = /^[0-9A-F]{16}$/;
const RE_CHAVE = /^[A-Za-z0-9+/]{56}$/;
const RE_SHA = /^[0-9a-f]{64}$/;
const RE_DATA = /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/;
const CAMPOS_AVISO = ['anterior', 'aposentar', 'data', 'ekfrase', 'motivo', 'n', 'nova', 'texto', 'v'];
const CAMPOS_CHAVE = ['chave', 'id', 'papeis'];

const bytes = (t: string): number => Buffer.byteLength(t, 'utf8');
export const sha256DoTexto = (t: string): string => createHash('sha256').update(t, 'utf8').digest('hex');
const ehObjeto = (x: unknown): x is Record<string, unknown> => !!x && typeof x === 'object' && !Array.isArray(x);
const mesmosCampos = (o: Record<string, unknown>, campos: string[]): boolean => {
  const k = Object.keys(o).sort();
  return k.length === campos.length && k.every((x, i) => x === campos[i]);
};

/** O texto do arquivo `.pub` de uma chave (o que `lerChavePublica` e o `conferirManifesto` leem). */
export const textoDaChave = (c: Pick<ChaveDeConfianca, 'id' | 'chave'>): string => `untrusted comment: minisign public key ${c.id}\n${c.chave}\n`;

/** As chaves (o texto do `.pub`) que têm o papel `papel`. */
export const chavesCom = (c: Confianca, papel: Papel): string[] => c.chaves.filter((k) => k.papeis.includes(papel)).map(textoDaChave);

/** A `chave` decodifica em 42 bytes, começa por `Ed` e tem o id `id`? */
function chaveConfere(chave: string, id: string): boolean {
  if (!RE_CHAVE.test(chave) || !RE_ID.test(id)) return false;
  try {
    return lerChavePublica(textoDaChave({ id, chave })).id === id;
  } catch {
    return false;
  }
}

/** Os papéis em ordem (`lancamentos`, `avisos`); `null` se a lista não vale. */
function lerPapeis(x: unknown): Papel[] | null {
  if (!Array.isArray(x) || x.length < 1 || x.length > 2 || new Set(x).size !== x.length) return null;
  if (!x.every((p) => p === 'lancamentos' || p === 'avisos')) return null;
  return PAPEIS.filter((p) => x.includes(p));
}

/** Lê uma confiança (a gênese de um arquivo, por exemplo) e recusa o que foge do formato. */
export function lerConfianca(x: unknown): Confianca {
  const erro = (d: string) => new Error(`confiança inválida: ${d}`);
  if (!ehObjeto(x) || !mesmosCampos(x, ['chaves', 'n', 'ultimo'])) throw erro('campos');
  const { n, ultimo, chaves } = x;
  if (typeof n !== 'number' || !Number.isInteger(n) || n < 0 || n > 9999) throw erro('n');
  if (n === 0 ? ultimo !== null : typeof ultimo !== 'string' || !RE_SHA.test(ultimo)) throw erro('ultimo');
  if (!Array.isArray(chaves) || chaves.length < 1 || chaves.length > 16) throw erro('chaves');
  const saida: ChaveDeConfianca[] = [];
  for (const k of chaves) {
    if (!ehObjeto(k) || !mesmosCampos(k, CAMPOS_CHAVE)) throw erro('chave');
    const papeis = lerPapeis(k['papeis']);
    if (typeof k['id'] !== 'string' || typeof k['chave'] !== 'string' || !chaveConfere(k['chave'], k['id']) || !papeis) throw erro('chave');
    if (saida.some((s) => s.id === k['id'])) throw erro('id repetido');
    saida.push({ id: k['id'], chave: k['chave'], papeis });
  }
  return { n, ultimo: ultimo as string | null, chaves: saida };
}

/** Lê o JSON de um aviso e recusa o que foge do formato (a assinatura NÃO é conferida aqui). */
export function lerAviso(texto: string, n = 0): Aviso {
  let j: unknown;
  try {
    j = JSON.parse(texto);
  } catch {
    throw new ErroAviso('formato', n, 'não é JSON');
  }
  const f = (d: string) => new ErroAviso('formato', n, d);
  if (!ehObjeto(j) || !mesmosCampos(j, CAMPOS_AVISO)) throw f('campos');
  if (j['ekfrase'] !== 'aviso-de-chave' || j['v'] !== 1) throw f('tipo');
  const nn = j['n'];
  if (typeof nn !== 'number' || !Number.isInteger(nn) || nn < 1 || nn > 9999) throw f('n');
  const anterior = j['anterior'];
  if (anterior !== null && (typeof anterior !== 'string' || !RE_SHA.test(anterior))) throw f('anterior');
  if (typeof j['data'] !== 'string' || !RE_DATA.test(j['data'])) throw f('data');
  if (j['motivo'] !== 'rotina' && j['motivo'] !== 'vazou') throw f('motivo');
  if (typeof j['texto'] !== 'string') throw f('texto');
  const nova = j['nova'];
  if (!ehObjeto(nova) || !mesmosCampos(nova, CAMPOS_CHAVE)) throw f('nova');
  const papeis = lerPapeis(nova['papeis']);
  if (typeof nova['id'] !== 'string' || !RE_ID.test(nova['id']) || typeof nova['chave'] !== 'string' || !RE_CHAVE.test(nova['chave']) || !papeis) throw f('nova');
  const ap = j['aposentar'];
  if (!Array.isArray(ap) || ap.length > 8 || new Set(ap).size !== ap.length || !ap.every((x) => typeof x === 'string' && RE_ID.test(x))) throw f('aposentar');
  return {
    ekfrase: 'aviso-de-chave',
    v: 1,
    n: nn,
    anterior: anterior as string | null,
    data: j['data'],
    motivo: j['motivo'],
    texto: j['texto'],
    nova: { id: nova['id'], chave: nova['chave'], papeis },
    aposentar: ap as string[],
  };
}

/**
 * Aplica UM aviso à confiança `c` (docs/protocolo/chaves/README.md §4, na ordem: tamanho, lacre, formato,
 * fora-de-ordem, conflito, regra, sem-chave). Devolve a confiança nova; `c` não muda.
 */
export function aplicarAviso(c: Confianca, a: AvisoAssinado): Confianca {
  const n = a.n;
  if (bytes(a.texto) > TAMANHO_MAXIMO_AVISO || bytes(a.minisig) > TAMANHO_MAXIMO_AVISO) throw new ErroAviso('tamanho', n);
  const { blake2b } = hashesDeBytes(Buffer.from(a.texto, 'utf8'));
  let comentario: string | null = null;
  for (const k of chavesCom(c, 'avisos')) {
    const r = conferirAssinatura(lerChavePublica(k), a.minisig, blake2b);
    if (r.ok) {
      comentario = r.comentario;
      break;
    }
  }
  if (comentario === null) throw new ErroAviso('lacre', n);
  const v = lerAviso(a.texto, n);
  if (comentario !== comentarioDoAviso(v.n)) throw new ErroAviso('formato', n, 'comentário');
  if (!chaveConfere(v.nova.chave, v.nova.id)) throw new ErroAviso('formato', n, 'a chave nova não confere com o id');
  if (v.n !== c.n + 1) throw new ErroAviso('fora-de-ordem', n, `o aviso é o ${v.n}; a confiança está no ${c.n}`);
  if (v.anterior !== c.ultimo) throw new ErroAviso('conflito', n, 'o anterior é de outra cadeia');
  const ids = new Set(c.chaves.map((k) => k.id));
  if (ids.has(v.nova.id)) throw new ErroAviso('regra', n, 'a chave nova já é de confiança');
  if (!v.aposentar.every((id) => ids.has(id))) throw new ErroAviso('regra', n, 'aposenta uma chave que não é de confiança');
  const chaves = [...c.chaves.filter((k) => !v.aposentar.includes(k.id)).map((k) => ({ ...k, papeis: [...k.papeis] })), v.nova];
  if (!chaves.some((k) => k.papeis.includes('avisos')) || !chaves.some((k) => k.papeis.includes('lancamentos'))) throw new ErroAviso('sem-chave', n);
  return { n: v.n, ultimo: sha256DoTexto(a.texto), chaves };
}

/** O resultado de juntar a cadeia: a confiança e os avisos usados (do 1 ao `n`), cada um com a pasta de onde veio. */
export interface Cadeia {
  confianca: Confianca;
  usados: { aviso: AvisoAssinado; pasta: number }[];
}

/**
 * Junta a cadeia a partir da `genese` com os avisos das `pastas`, em ordem de preferência (§5): para cada próximo
 * número, os candidatos de todas as pastas têm de ser iguais (senão `conflito`), e o primeiro é aplicado. Tudo ou nada:
 * um erro para tudo (`ErroAviso`).
 */
export function juntarCadeia(genese: Confianca, pastas: readonly (readonly AvisoAssinado[])[]): Cadeia {
  const porNumero = pastas.map((p) => {
    const m = new Map<number, AvisoAssinado>();
    for (const a of p) if (!m.has(a.n)) m.set(a.n, a);
    return m;
  });
  let c = genese;
  const usados: Cadeia['usados'] = [];
  for (;;) {
    const prox = c.n + 1;
    const candidatos = porNumero.map((m, pasta) => ({ aviso: m.get(prox), pasta })).filter((x): x is { aviso: AvisoAssinado; pasta: number } => !!x.aviso);
    const primeiro = candidatos[0];
    if (!primeiro) return { confianca: c, usados };
    if (candidatos.some((x) => x.aviso.texto !== primeiro.aviso.texto)) throw new ErroAviso('conflito', prox, 'duas pastas com avisos diferentes');
    c = aplicarAviso(c, primeiro.aviso);
    usados.push(primeiro);
  }
}

/** Monta o texto de um aviso (o `scripts/aviso-de-chave.ts` usa; o texto é o que se assina). */
export function montarAviso(a: Omit<Aviso, 'ekfrase' | 'v'>): string {
  const aviso: Aviso = { ekfrase: 'aviso-de-chave', v: 1, ...a, nova: { id: a.nova.id, chave: a.nova.chave, papeis: PAPEIS.filter((p) => a.nova.papeis.includes(p)) } };
  const texto = `${JSON.stringify(
    { ekfrase: aviso.ekfrase, v: aviso.v, n: aviso.n, anterior: aviso.anterior, data: aviso.data, motivo: aviso.motivo, texto: aviso.texto, nova: aviso.nova, aposentar: aviso.aposentar },
    null,
    2,
  )}\n`;
  lerAviso(texto, a.n);
  return texto;
}
