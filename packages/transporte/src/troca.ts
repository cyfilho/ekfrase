// SPDX-License-Identifier: MPL-2.0

/**
 * A TROCA "O QUE EU TENHO" (ARQUITETURA §7.1, `docs/protocolo/transporte/README.md` §2). Cada lado diz, por
 * documento, o que tem de cada aparelho (a fronteira, as lacunas e o último), e o outro manda só o que falta. Sem saber
 * nada do outro lado, manda tudo (o CRDT ignora o repetido).
 *
 * SEMPRE POR INTERVALOS (R2e A3): o que um lado tem de um aparelho vira uma lista de intervalos `[de, ate]`, e toda conta
 * (ter, faltar, juntar) é feita nos intervalos, nunca número por número. Um `seq` de 2³² − 1 custa o mesmo que um de 5.
 */
import type { Armazem, Lacuna, Marco, Porteiro, Registro } from '@ekfrase/sincronia';
import { cabe, type Limite } from './transporte.ts';
import { ficarEmDia } from './visitas.ts';

/** O que um lado tem de um documento. */
export interface ResumoDoDoc {
  /** Até onde a cadeia de cada aparelho está sem buraco (contando as bases). */
  readonly fronteira: readonly Marco[];
  /** Os buracos depois da fronteira. */
  readonly lacunas: readonly Lacuna[];
  /** O maior `seq` que tem de cada aparelho. */
  readonly ultimos: readonly { readonly aparelho: string; readonly seq: number }[];
}

export interface Resumo {
  readonly v: 1;
  readonly docs: Readonly<Record<string, ResumoDoDoc>>;
}

/** O resumo de um espaço na nuvem, com as bases que valem lá (uma por aparelho): o `subiuTudo` precisa delas. */
export interface ResumoDaNuvem extends Resumo {
  readonly bases?: Readonly<Record<string, ReadonlyArray<{ readonly aparelho: string; readonly seq: number }>>>;
}

export const RESUMO_VAZIO: Resumo = { v: 1, docs: {} };

/**
 * Quantos números um lado pode dizer que tem de um aparelho num documento (2²⁴: 16 milhões de envelopes, mais de 50
 * dias digitando sem parar). Quem diz ter mais está mentindo: o resumo de fora é recusado (§2).
 */
export const NUMEROS_POR_APARELHO = 2 ** 24;

/** Um trecho da cadeia de um aparelho: de `[0]` até `[1]`, os dois inclusive. */
export type Intervalo = readonly [number, number];

/** O resumo de uns documentos de um armazém. */
export async function resumoDoArmazem(armazem: Armazem, docs: readonly string[]): Promise<Resumo> {
  const saida: Record<string, ResumoDoDoc> = {};
  for (const doc of docs) {
    const [{ fronteira }, lacunas, ultimos] = await Promise.all([armazem.retrato(doc), armazem.lacunas(doc), armazem.ultimos(doc)]);
    if (fronteira.length === 0 && ultimos.length === 0) continue;
    saida[doc] = { fronteira, lacunas, ultimos: ultimos.map((m) => ({ aparelho: m.aparelho, seq: m.seq })) };
  }
  return { v: 1, docs: saida };
}

// ---------- os intervalos ----------

/** Junta intervalos em ordem, sem sobrepor nem encostar (`[1,2]` e `[3,4]` viram `[1,4]`). */
function juntar(lista: Intervalo[]): Intervalo[] {
  lista.sort((a, b) => a[0] - b[0]);
  const saida: [number, number][] = [];
  for (const [de, ate] of lista) {
    const ult = saida.at(-1);
    if (ult && de <= ult[1] + 1) ult[1] = Math.max(ult[1], ate);
    else saida.push([de, ate]);
  }
  return saida;
}

/**
 * O que o resumo diz ter de um aparelho, em intervalos em ordem e juntos: de 1 até a fronteira, e de 1 até o último
 * menos as lacunas.
 */
export function intervalosDe(r: ResumoDoDoc | undefined, aparelho: string): Intervalo[] {
  if (!r) return [];
  let fronteira = 0;
  for (const m of r.fronteira) if (m.aparelho === aparelho) fronteira = Math.max(fronteira, m.seq);
  let ultimo = 0;
  for (const u of r.ultimos) if (u.aparelho === aparelho) ultimo = Math.max(ultimo, u.seq);
  const buracos = juntar(r.lacunas.filter((l) => l.aparelho === aparelho).map((l): Intervalo => [l.de, l.ate]));
  const tem: Intervalo[] = [];
  let de = 1;
  for (const [a, b] of buracos) {
    if (a > ultimo) break;
    if (a > de) tem.push([de, a - 1]);
    de = Math.max(de, b + 1);
  }
  if (de <= ultimo) tem.push([de, ultimo]);
  if (fronteira > 0) tem.push([1, fronteira]);
  return juntar(tem);
}

/** O intervalo que contém `seq` (por busca binária), ou `null`. */
function achar(lista: readonly Intervalo[], seq: number): Intervalo | null {
  let a = 0;
  let b = lista.length - 1;
  while (a <= b) {
    const m = (a + b) >> 1;
    const x = lista[m] as Intervalo;
    if (seq < x[0]) b = m - 1;
    else if (seq > x[1]) a = m + 1;
    else return x;
  }
  return null;
}

/** Quantos números os intervalos somam. */
const somar = (lista: readonly Intervalo[]): number => lista.reduce((s, [de, ate]) => s + (ate - de + 1), 0);

/** Os aparelhos de que o resumo fala (em ordem). */
const aparelhosDe = (...rs: (ResumoDoDoc | undefined)[]): string[] =>
  [...new Set(rs.flatMap((r) => (r ? [...r.ultimos, ...r.fronteira, ...r.lacunas].map((x) => x.aparelho) : [])))].sort();

/** O resumo de um documento a partir dos intervalos de cada aparelho (e do maior `seq` que se sabe de cada um). */
function deIntervalos(porAparelho: ReadonlyMap<string, { tem: readonly Intervalo[]; ate: number; id?: (seq: number) => string }>): ResumoDoDoc {
  const fronteira: Marco[] = [];
  const lacunas: Lacuna[] = [];
  const ultimos: { aparelho: string; seq: number }[] = [];
  for (const [aparelho, { tem, ate, id }] of [...porAparelho].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))) {
    const fim = Math.max(ate, tem.at(-1)?.[1] ?? 0);
    if (fim === 0) continue;
    let de = 1;
    for (const [a, b] of tem) {
      if (a === 1) fronteira.push({ aparelho, seq: b, id: id?.(b) ?? '' });
      else lacunas.push({ aparelho, de, ate: a - 1 });
      de = b + 1;
    }
    if (de <= fim) lacunas.push({ aparelho, de, ate: fim });
    ultimos.push({ aparelho, seq: fim });
  }
  return { fronteira, lacunas, ultimos };
}

// ---------- ter e faltar ----------

/** O outro lado tem o envelope `seq` do aparelho? */
export function temNoResumo(r: ResumoDoDoc | undefined, aparelho: string, seq: number): boolean {
  return achar(intervalosDe(r, aparelho), seq) !== null;
}

/** Os intervalos de cada aparelho de um resumo, calculados uma vez só (para conferir muitos envelopes). */
function posse(r: ResumoDoDoc | undefined): (aparelho: string, seq: number) => boolean {
  const cache = new Map<string, Intervalo[]>();
  return (aparelho, seq) => {
    let l = cache.get(aparelho);
    if (!l) cache.set(aparelho, (l = intervalosDe(r, aparelho)));
    return achar(l, seq) !== null;
  };
}

/**
 * Dos envelopes guardados, os que o outro lado não tem e que cabem no limite. O que uma base que o outro lado já tem
 * cobre também não vai (a base leva o estado inteiro até ali).
 */
export function faltaNoOutro(registros: readonly Registro[], doOutro: ResumoDoDoc | undefined, limite: Limite): Registro[] {
  const tem = posse(doOutro);
  const cobertos = new Map<string, number>();
  for (const r of registros) {
    if (r.tipo !== 'base' || !tem(r.aparelho, r.seq)) continue;
    for (const c of r.cobre) cobertos.set(c.aparelho, Math.max(cobertos.get(c.aparelho) ?? 0, c.seq));
  }
  return registros.filter((r) => !tem(r.aparelho, r.seq) && r.seq > (cobertos.get(r.aparelho) ?? 0) && cabe(limite, r.bytes));
}

/** Os intervalos `de` estão todos dentro de `em`? (Os dois em ordem e juntos.) */
function cobre(em: readonly Intervalo[], de: readonly Intervalo[]): boolean {
  for (const [a, b] of de) {
    const x = achar(em, a);
    if (!x || x[1] < b) return false;
  }
  return true;
}

/** O outro diz ter algum envelope que este lado não tem? (Para saber se vale ler tudo de novo.) */
export function faltaAqui(meu: ResumoDoDoc | undefined, doOutro: ResumoDoDoc): boolean {
  for (const ap of aparelhosDe(doOutro)) if (!cobre(intervalosDe(meu, ap), intervalosDe(doOutro, ap))) return true;
  return false;
}

/** O porteiro diz que o aparelho foi revogado? (O `desconhecido` não conta: a lista ainda pode apresentá-lo.) */
export const foiRevogado =
  (porteiro: Porteiro) =>
  (aparelho: string): boolean => {
    const x = porteiro.aparelho(aparelho);
    return !x.ok && x.erro === 'revogado';
  };

/**
 * Este lado já baixou o que a nuvem tem destes documentos (RA-5/S1)? Só contam os aparelhos que valem: o que é de um
 * aparelho `revogado` é recusado aqui e nunca vai chegar, então não prende.
 */
export function baixouTudo(aqui: Resumo, nuvem: Resumo, docs: readonly string[], revogado: (aparelho: string) => boolean): boolean {
  for (const d of docs) {
    const la = nuvem.docs[d];
    if (!la) continue;
    const meu = aqui.docs[d];
    for (const ap of aparelhosDe(la)) if (!revogado(ap) && !cobre(intervalosDe(meu, ap), intervalosDe(la, ap))) return false;
  }
  return true;
}

/**
 * A nuvem já tem tudo o que este lado tem destes documentos? A base de um aparelho cobre tudo o que ele fez antes dela: o
 * servidor guarda só a base mais nova de cada aparelho, e o número da que saiu fica faltando lá para sempre (B7-4).
 */
export function subiuTudo(aqui: Resumo, nuvem: ResumoDaNuvem, docs: readonly string[]): boolean {
  for (const d of docs) {
    const meu = aqui.docs[d];
    if (!meu) continue;
    const la = nuvem.docs[d];
    for (const ap of aparelhosDe(meu)) {
      const base = Math.max(0, ...(nuvem.bases?.[d] ?? []).filter((b) => b.aparelho === ap).map((b) => b.seq));
      if (!cobre(juntar([...intervalosDe(la, ap), ...(base > 0 ? [[1, base] as Intervalo] : [])]), intervalosDe(meu, ap))) return false;
    }
  }
  return true;
}

export interface OpcoesDoBaixar {
  readonly armazem: Armazem;
  readonly docs: readonly string[];
  /** O que a nuvem tem do espaço; `null` = não respondeu. */
  readonly nuvem: () => Promise<Resumo | null>;
  readonly revogado: (aparelho: string) => boolean;
  /** Quanto esperar no máximo (ms; 10 s). */
  readonly espera?: number;
  /** De quanto em quanto tempo perguntar de novo (ms; 500). */
  readonly intervalo?: number;
  /** Desistir (o app fechou). */
  readonly parar?: () => boolean;
}

/** Espera este lado baixar o que a nuvem tem (`baixouTudo`), perguntando de tanto em tanto; `false` = não ficou em dia. */
export async function esperarBaixar(o: OpcoesDoBaixar): Promise<boolean> {
  return ficarEmDia({
    espera: o.espera ?? 10_000,
    cada: o.intervalo,
    parar: o.parar,
    conferir: async () => {
      const nuvem = await o.nuvem().catch(() => null);
      return nuvem && baixouTudo(await resumoDoArmazem(o.armazem, o.docs), nuvem, o.docs, o.revogado) ? 'sim' : 'nao';
    },
  });
}

// ---------- ler um resumo de fora (nunca lança) ----------

const ENDERECO = /^[0-9a-f]{32}$/;
const ID = /^[A-Za-z0-9_-]{43}$/;
const DOC = /^[A-Za-z0-9._-]{1,128}$/;
const SEQ_MAXIMA = 0xffffffff;
const ehObjeto = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x);
const ehSeq = (n: unknown): n is number => typeof n === 'number' && Number.isSafeInteger(n) && n >= 1 && n <= SEQ_MAXIMA;

function lerDoc(x: unknown): ResumoDoDoc | null {
  if (!ehObjeto(x) || !Array.isArray(x['fronteira']) || !Array.isArray(x['lacunas']) || !Array.isArray(x['ultimos'])) return null;
  if (x['fronteira'].length > 10_000 || x['lacunas'].length > 10_000 || x['ultimos'].length > 10_000) return null;
  const fronteira: Marco[] = [];
  for (const m of x['fronteira'] as unknown[]) {
    if (!ehObjeto(m) || typeof m['aparelho'] !== 'string' || !ENDERECO.test(m['aparelho']) || !ehSeq(m['seq']) || typeof m['id'] !== 'string' || (m['id'] !== '' && !ID.test(m['id']))) return null;
    fronteira.push({ aparelho: m['aparelho'], seq: m['seq'], id: m['id'] });
  }
  const lacunas: Lacuna[] = [];
  for (const l of x['lacunas'] as unknown[]) {
    if (!ehObjeto(l) || typeof l['aparelho'] !== 'string' || !ENDERECO.test(l['aparelho']) || !ehSeq(l['de']) || !ehSeq(l['ate']) || l['ate'] < l['de']) return null;
    lacunas.push({ aparelho: l['aparelho'], de: l['de'], ate: l['ate'] });
  }
  const ultimos: { aparelho: string; seq: number }[] = [];
  for (const u of x['ultimos'] as unknown[]) {
    if (!ehObjeto(u) || typeof u['aparelho'] !== 'string' || !ENDERECO.test(u['aparelho']) || !ehSeq(u['seq'])) return null;
    ultimos.push({ aparelho: u['aparelho'], seq: u['seq'] });
  }
  const doc = { fronteira, lacunas, ultimos };
  // o teto: ninguém tem mais de 2²⁴ envelopes de um aparelho num documento (A3)
  for (const ap of aparelhosDe(doc)) if (somar(intervalosDe(doc, ap)) > NUMEROS_POR_APARELHO) return null;
  return doc;
}

/** Um resumo que veio de fora (do pendrive, de outro aparelho); `null` se o formato não fecha ou passa do teto. */
export function lerResumo(x: unknown): Resumo | null {
  if (!ehObjeto(x) || x['v'] !== 1 || !ehObjeto(x['docs'])) return null;
  const docs: Record<string, ResumoDoDoc> = {};
  for (const [doc, r] of Object.entries(x['docs'])) {
    if (!DOC.test(doc)) return null;
    const d = lerDoc(r);
    if (!d) return null;
    docs[doc] = d;
  }
  return { v: 1, docs };
}

/**
 * Um aparelho na `docs/fronteira` (§5.5) em intervalos: com `n = ate`, tudo de 1 a `ate`; com `seqs`, os números da
 * lista, mais de 1 a `podou` (o que ele podou está na base dele, §5.12); sem a lista, só isso (o aparelho manda o resto de novo). `null` = a entrada não fecha ou passa do teto (o servidor
 * que mente não ganha nada: o aparelho só manda tudo daquele aparelho de novo).
 */
export function intervalosDoServidor(a: { readonly ate: unknown; readonly n: unknown; readonly podou?: unknown; readonly seqs?: unknown }): Intervalo[] | null {
  if (!ehSeq(a.ate) || typeof a.n !== 'number' || !Number.isSafeInteger(a.n) || a.n < 0 || a.n > a.ate || a.n > NUMEROS_POR_APARELHO) return null;
  if (a.n === a.ate) return [[1, a.ate]];
  const podou: Intervalo[] = ehSeq(a.podou) && a.podou <= a.n ? [[1, a.podou]] : [];
  if (!Array.isArray(a.seqs) || a.seqs.length > a.n) return podou;
  const ate = a.ate;
  return juntar([...podou, ...a.seqs.filter((s): s is number => ehSeq(s) && s <= ate).map((s): Intervalo => [s, s])]);
}

/** O que os dois lados têm juntos (o que um aparelho sabe que o outro tem depois de mandar o que faltava). */
export function juntarResumos(a: Resumo, b: Resumo): Resumo {
  const docs: Record<string, ResumoDoDoc> = { ...a.docs };
  for (const [doc, r] of Object.entries(b.docs)) {
    const x = docs[doc];
    if (!x) {
      docs[doc] = r;
      continue;
    }
    const porAparelho = new Map<string, { tem: Intervalo[]; ate: number; id: (seq: number) => string }>();
    for (const ap of aparelhosDe(x, r)) {
      const ate = Math.max(0, ...[...x.ultimos, ...r.ultimos, ...x.fronteira, ...r.fronteira].filter((u) => u.aparelho === ap).map((u) => u.seq));
      const id = (seq: number) => [...x.fronteira, ...r.fronteira].find((m) => m.aparelho === ap && m.seq === seq)?.id ?? '';
      porAparelho.set(ap, { tem: juntar([...intervalosDe(x, ap), ...intervalosDe(r, ap)]), ate, id });
    }
    docs[doc] = deIntervalos(porAparelho);
  }
  return { v: 1, docs };
}

/** Os intervalos de cada aparelho viram um resumo de documento (para a `docs/fronteira`, em `ponte.ts`). */
export function resumoDeIntervalos(porAparelho: ReadonlyMap<string, readonly Intervalo[]>, ultimos: ReadonlyMap<string, number>): ResumoDoDoc {
  const m = new Map<string, { tem: readonly Intervalo[]; ate: number }>();
  for (const [ap, tem] of porAparelho) m.set(ap, { tem, ate: ultimos.get(ap) ?? 0 });
  return deIntervalos(m);
}
