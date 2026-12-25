// SPDX-License-Identifier: MPL-2.0

/**
 * AS TROCAS DE UMA CENA (AP-5; `docs/ARQUITETURA.md` §6.8): a cena que muda de documento (compartilhar, mudar de capítulo,
 * virar rica) guarda no item, numa chave por documento novo, de qual ela veio e a marca do texto dos dois naquela hora. É
 * por aqui que se sabe se o que outro aparelho escreveu no documento de antes ainda cabe na cena ou vira uma cópia ao lado.
 * Quem esconde, avisa e limpa o de antes é o ciclo da base (o fim `trocado`); aqui não há prazo nem vetor.
 *
 * Os formatos de antes da AP-5 continuam lidos: `docAnterior`/`_tAnterior` (o compartilhar e o mover), `_anterioresVelhos`
 * (os de duas mudanças atrás, sem marca), `_rico` (a conversão que valeu) e o `_conv.<doc>` só com o `vetor` e o `tNovo`.
 */
import type { Y } from '@ekfrase/sincronia';
import { CONVERSAO_DO_ITEM, docDaCena, ehDocDeCena, TENTATIVA_DO_ITEM } from './itens.ts';

export interface TrocaDaCena {
  /** A chave do item em que ela está: quem a gravou é o aparelho desta chave (só na leitura). */
  readonly chave?: string;
  /** O documento novo. */
  readonly doc: string;
  /** O de antes; `null` numa conversão de antes da AP-5 que perdeu para outra (não guardava de onde veio). */
  readonly de: string | null;
  /** A marca do texto do de antes, como a troca o leu. */
  readonly t: string | null;
  /** A marca do texto do novo logo depois da troca. */
  readonly tNovo: string | null;
  readonly em: number;
  /** A cena foi para um lugar que menos gente lê: o documento de antes foi apagado, e não só trocado. */
  readonly fechou?: boolean;
}

const texto = (v: unknown): string | null => (typeof v === 'string' ? v : null);
const cena = (v: unknown): string | null => (typeof v === 'string' && ehDocDeCena(v) ? v : null);
const obj = (v: unknown): Record<string, unknown> | null => (typeof v === 'object' && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : null);
const hora = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) ? v : 0);

/** As trocas que o item conhece, cada documento novo uma vez. O que vier estragado fica de fora. */
export function trocasDe(id: string, m: Y.Map<unknown>): TrocaDaCena[] {
  const saida = new Map<string, TrocaDaCena>();
  for (const [k, v] of m.entries()) {
    const doc = k.startsWith(TENTATIVA_DO_ITEM) ? cena(k.slice(TENTATIVA_DO_ITEM.length)) : null;
    const r = obj(v);
    if (doc && r) saida.set(doc, { chave: k, doc, de: cena(r['de']), t: texto(r['t']), tNovo: texto(r['tNovo']), em: hora(r['em']), ...(r['fechou'] === true ? { fechou: true } : {}) });
  }
  const rico = obj(m.get(CONVERSAO_DO_ITEM));
  const docRico = cena(rico?.['doc']);
  if (rico && docRico && !saida.get(docRico)?.de) saida.set(docRico, { chave: CONVERSAO_DO_ITEM, doc: docRico, de: cena(rico['de']), t: texto(rico['t']), tNovo: texto(rico['tNovo']), em: hora(rico['em']) });
  const anterior = cena(m.get('docAnterior'));
  if (anterior && ![...saida.values()].some((x) => x.de === anterior)) {
    // depois de mudar de documento, a cena pode ter sido convertida: aí quem veio do anterior foi o que a conversão leu
    const atual = docDaCena(id, m);
    const doc = saida.get(atual)?.de ?? atual;
    const t = texto(m.get('_tAnterior'));
    if (doc !== anterior && !saida.get(doc)?.de) saida.set(doc, { chave: 'docAnterior', doc, de: anterior, t, tNovo: saida.get(doc)?.tNovo ?? t, em: hora(m.get('_anteriorEm')) });
  }
  return [...saida.values()];
}

/** Dá para acreditar que o item cite `doc` nesta chave? Quem confere é a `EscritaNoNucleo` (`#citacaoVale`). */
export type ValeACitacao = (doc: string, chave: string) => boolean;

/** Os documentos por que a cena já passou (e os das trocas que perderam), menos o de agora. */
export function antecessoresDe(id: string, m: Y.Map<unknown>, vale: ValeACitacao = () => true): string[] {
  const docs = new Set<string>();
  const por = (doc: string, chave: string) => void (vale(doc, chave) && docs.add(doc));
  for (const t of trocasDe(id, m)) {
    por(t.doc, t.chave!);
    if (t.de) por(t.de, t.chave!);
  }
  const anterior = cena(m.get('docAnterior'));
  if (anterior) por(anterior, 'docAnterior');
  const velhos = m.get('_anterioresVelhos');
  if (Array.isArray(velhos)) for (const v of velhos) if (cena(v)) por(v as string, '_anterioresVelhos');
  docs.delete(docDaCena(id, m));
  return [...docs];
}

/** Grava no item a troca de `t.de` por `t.doc`. */
export function gravarTroca(m: Y.Map<unknown>, t: TrocaDaCena): void {
  m.set(TENTATIVA_DO_ITEM + t.doc, { ...(t.de ? { de: t.de } : {}), ...(t.t !== null ? { t: t.t } : {}), ...(t.tNovo !== null ? { tNovo: t.tNovo } : {}), em: t.em, ...(t.fechou ? { fechou: true } : {}) });
}

/**
 * Os documentos de antes que a limpeza de 30 dias, anterior à AP-5, já tinha tirado da nuvem (`_anteriorLimpo`, o `limpo` da
 * conversão): ela não aceita mais nada deles, e não há o que encerrar.
 */
export function limposDe(m: Y.Map<unknown>): Set<string> {
  const saida = new Set<string>();
  const anterior = cena(m.get('docAnterior'));
  if (anterior && m.get('_anteriorLimpo') === true) saida.add(anterior);
  const rico = obj(m.get(CONVERSAO_DO_ITEM));
  const de = cena(rico?.['de']);
  if (de && rico?.['limpo'] === true) saida.add(de);
  const outros = m.get('_limpos');
  if (Array.isArray(outros)) for (const d of outros) if (cena(d)) saida.add(d as string);
  return saida;
}

/**
 * Leva as trocas de um item para o que o continua (outro capítulo), no formato de agora. `vale`: copiar é assinar embaixo, e
 * o que não vale fica para trás.
 */
export function levarTrocas(id: string, de: Y.Map<unknown>, para: Y.Map<unknown>, vale: ValeACitacao = () => true): void {
  for (const t of trocasDe(id, de)) if (vale(t.doc, t.chave!) && (t.de === null || vale(t.de, t.chave!))) gravarTroca(para, t);
  const velhos = de.get('_anterioresVelhos');
  if (Array.isArray(velhos)) para.set('_anterioresVelhos', velhos.filter((v) => cena(v) && vale(v as string, '_anterioresVelhos')));
  const limpos = limposDe(de);
  if (limpos.size > 0) para.set('_limpos', [...limpos]);
}

/**
 * Ninguém escreveu na cena desde que ela passou para `doc`? `marca` é a do texto de agora. Segue as trocas de `doc` até o
 * documento de agora; em cada uma, o texto lido tem de ser o que a anterior deixou.
 */
export function intocadaDesde(id: string, m: Y.Map<unknown>, doc: string, marca: string): boolean {
  const atual = docDaCena(id, m);
  const trocas = trocasDe(id, m);
  let aqui = trocas.find((t) => t.doc === doc);
  for (let i = 0; i <= trocas.length && aqui && aqui.tNovo !== null; i++) {
    if (aqui.doc === atual) return aqui.tNovo === marca;
    const deixou: string = aqui.tNovo;
    const de: string = aqui.doc;
    aqui = trocas.find((t) => t.de === de && t.t === deixou);
  }
  return false;
}

/**
 * O que fazer com o texto que ficou num documento de antes (`de`, com a marca `marcaDoDe`), se a cena de agora tem a marca
 * `atual`: `nada` (a cena já o tem, ou ele não tem nada a mais do que a troca leu), `entra` (ninguém escreveu na cena desde
 * a troca, então ela recebe o texto) ou `copia` (os dois lados escreveram: vira uma cena ao lado).
 */
export function comoLevar(id: string, m: Y.Map<unknown>, de: string, marcaDoDe: string, atual: string): 'nada' | 'entra' | 'copia' {
  if (marcaDoDe === atual) return 'nada';
  const trocas = trocasDe(id, m);
  if (trocas.some((t) => t.de === de && t.t === marcaDoDe)) return 'nada';
  // `de` pode ser o documento novo de uma troca que perdeu para outra, feita ao mesmo tempo e do mesmo texto
  const perdeu = trocas.find((t) => t.doc === de);
  const venceu = perdeu
    ? trocas.find((t) => t.doc !== de && (perdeu.de !== null && t.de !== null ? t.de === perdeu.de && t.t === perdeu.t : t.tNovo !== null && t.tNovo === perdeu.tNovo))
    : undefined;
  if (perdeu && venceu && perdeu.tNovo === marcaDoDe) return 'nada';
  const passou = trocas.find((t) => t.de === de) ?? venceu;
  return passou && intocadaDesde(id, m, passou.doc, atual) ? 'entra' : 'copia';
}
