// SPDX-License-Identifier: MPL-2.0

/**
 * O CICLO DE VIDA DE UM DOCUMENTO: as decisões (AP-1; `docs/protocolo/ciclo/` §4 a §8). Funções puras, sem relógio nem
 * armazém: os casos de `docs/protocolo/ciclo/casos.json` passam por elas, e outra implementação tem de dar o mesmo.
 * Quem junta tudo (lê os envelopes, pergunta, esconde, limpa) é o `CicloDoEspaco` (`ciclo-do-espaco.ts`).
 */
import type { MotivoDoFim, Retrato } from './envelope.ts';
import { PAPEIS_QUE_ESCREVEM, type Papel } from './porteiro.ts';

/** Quanto tempo o conteúdo de um documento apagado fica na lixeira. */
export const HORAS_NA_LIXEIRA = 48;
/** Sem aparecer há mais do que isto, a tela pergunta se é para esquecer o aparelho. */
export const DIAS_ATE_SUMIR = 365;

export interface FimLido {
  readonly id: string;
  readonly motivo: MotivoDoFim;
  readonly sucessor?: string | null;
  readonly retrato: Retrato;
}

export interface EntradaDoEstado {
  readonly fins: readonly FimLido[];
  readonly voltas: ReadonlyArray<{ readonly id: string; readonly fim: string }>;
  /** O que a nuvem disse do fim; `sem-nuvem` = ninguém para dizer, vale o relógio deste aparelho. */
  readonly nuvem: 'sem-nuvem' | 'lixeira' | 'definitivo';
  /** Há quantas horas este aparelho recebeu o primeiro fim valendo (`null` sem fim). */
  readonly horasDesdeOFim: number | null;
}

export type EstadoDoDocumento = 'vivo' | 'lixeira' | 'definitivo';

export interface EstadoLido {
  readonly estado: EstadoDoDocumento;
  /** A junção dos retratos dos fins valendo: de cada aparelho, o maior `seq`. */
  readonly retrato: Retrato;
  /** `null` se o documento está vivo. */
  readonly motivo: MotivoDoFim | null;
  /** Só no `trocado`. */
  readonly sucessor?: string;
}

/** Junta retratos: de cada aparelho, o maior `seq`. */
export function juntarRetratos(retratos: Iterable<Retrato>): Retrato {
  const saida: Record<string, number> = {};
  for (const r of retratos) for (const [aparelho, seq] of Object.entries(r)) if (seq > (saida[aparelho] ?? 0)) saida[aparelho] = seq;
  return saida;
}

/** O estado de um documento pelos fins e pelas voltas que chegaram (§4). */
export function estadoDoFim(e: EntradaDoEstado): EstadoLido {
  const desfeitos = new Set(e.voltas.map((v) => v.fim));
  const valendo = e.fins.filter((f) => !desfeitos.has(f.id));
  const primeiro = valendo[0];
  if (!primeiro) return { estado: 'vivo', retrato: {}, motivo: null };
  const passou = e.nuvem === 'definitivo' || (e.nuvem === 'sem-nuvem' && (e.horasDesdeOFim ?? 0) >= HORAS_NA_LIXEIRA);
  const sucessor = primeiro.sucessor ?? null;
  const trocado = sucessor !== null && valendo.every((f) => f.motivo === 'trocado' && f.sucessor === sucessor);
  return {
    estado: passou ? 'definitivo' : 'lixeira',
    retrato: juntarRetratos(valendo.map((f) => f.retrato)),
    motivo: trocado ? 'trocado' : 'apagado',
    ...(trocado ? { sucessor } : {}),
  };
}

/** O que a pessoa escolheu numa pergunta do ciclo. */
export const RESPOSTAS_DA_PESSOA = ['manter', 'apagar', 'copia', 'deixar'] as const;
export type RespostaDaPessoa = (typeof RESPOSTAS_DA_PESSOA)[number];

export interface EntradaDaDecisao {
  /** O endereço deste aparelho. */
  readonly eu: string;
  /** O último `seq` com uma mudança DESTE aparelho no documento, contando o que ainda não subiu; 0 se nunca escreveu. */
  readonly meu: number;
  readonly retrato: Retrato;
  readonly motivo: MotivoDoFim;
  /** É o fim do espaço inteiro? */
  readonly espaco: boolean;
  /** A pessoa deste aparelho é a dona do espaço? */
  readonly souDona: boolean;
  /** Ela tem ou já teve papel de escrever no espaço, e algum envelope dela está num documento dele. */
  readonly escreviNoEspaco: boolean;
  /** O papel dela no documento, se se sabe. */
  readonly papel?: Papel | null;
  /** Ela já teve papel de escrever no espaço, mesmo que hoje só leia ou comente? */
  readonly jaEscreveu?: boolean;
  /** O que ela já respondeu a este fim noutro aparelho. */
  readonly resposta: RespostaDaPessoa | null;
  readonly estado: Exclude<EstadoDoDocumento, 'vivo'>;
  /**
   * O fim vale por uma palavra que não basta para o texto sumir calado: a da nuvem (`definitivo`) contra a volta assinada
   * de outro aparelho, ou a de alguém que hoje já não poderia apagar (saiu do espaço, mudou de papel, foi revogado).
   */
  readonly duvida?: boolean;
}

export type ResultadoDoFim = 'esconder' | 'resgatar' | 'conflito' | 'perguntar-copia';

export interface Decisao {
  readonly resultado: ResultadoDoFim;
  /** O que "Manter" faz num conflito: desfaz o fim para todos ou, tarde demais, cria um documento novo. */
  readonly manter?: 'restaurar' | 'novo';
}

const ESCONDER: Decisao = { resultado: 'esconder' };

/** O que este aparelho faz com um fim que recebeu (§5). O que os OUTROS escreveram nunca entra: cada um decide por si. */
export function decidirFim(e: EntradaDaDecisao): Decisao {
  const alem = e.meu > (e.retrato[e.eu] ?? 0);
  // o documento continua noutro: o que só este aparelho tem segue para lá, também o comentário de quem só comenta
  if (e.motivo === 'trocado' && alem && !e.duvida) return { resultado: 'resgatar' };
  // quem nunca pôde escrever não criou nada ali (P-AP2, DEC-P098)
  if (e.papel != null && !PAPEIS_QUE_ESCREVEM.has(e.papel) && !e.jaEscreveu) return ESCONDER;
  // a resposta dada noutro aparelho não viu o texto que só este tem: com ele, pergunta aqui também
  if (e.resposta !== null && !alem) return ESCONDER;
  // o espaço de outra pessoa: só ela o restaura; a quem escreveu nele fica a cópia
  if (e.espaco && !e.souDona) return e.escreviNoEspaco || alem ? { resultado: 'perguntar-copia' } : ESCONDER;
  if (!alem && !e.duvida) return ESCONDER;
  return { resultado: 'conflito', manter: e.estado === 'definitivo' ? 'novo' : 'restaurar' };
}

const PESO: Readonly<Record<ResultadoDoFim, number>> = { esconder: 0, resgatar: 1, conflito: 2, 'perguntar-copia': 3 };

/** O resultado de um espaço inteiro: o pior dos documentos dele (§5). */
export function piorDecisao(decisoes: Iterable<Decisao>): Decisao {
  let pior = ESCONDER;
  for (const d of decisoes) if (PESO[d.resultado] > PESO[pior.resultado]) pior = d;
  return pior;
}

export interface EntradaDaLapide {
  /** Os aparelhos de quem pode escrever no documento (§3). */
  readonly podemEscrever: readonly string[];
  readonly revogados: readonly string[];
  readonly cientes: readonly string[];
  readonly voltas: readonly string[];
}

/** A lápide sai quando todo aparelho ativo de quem pode escrever já tratou o fim (§7). */
export function lapidePodeSair(e: EntradaDaLapide): { readonly sai: boolean; readonly esperando: string[] } {
  const prontos = new Set([...e.revogados, ...e.cientes, ...e.voltas]);
  const esperando = e.podemEscrever.filter((a) => !prontos.has(a));
  return { sai: esperando.length === 0, esperando };
}

export interface EntradaDoSumido {
  /** Os dias em `AAAA-MM-DD`. */
  readonly hoje: string;
  readonly vistoEm: string | null;
  /** Desde quando a ponte anota: é de onde se conta o aparelho que ela nunca viu. */
  readonly anotaDesde?: string | null;
}

/** O aparelho não aparece há mais de um ano: a tela pergunta se é para esquecê-lo (§7). */
export function aparelhoSumido(e: EntradaDoSumido): { readonly avisar: boolean } {
  const dias = (Date.parse(e.hoje) - Date.parse(e.vistoEm ?? e.anotaDesde ?? '')) / 86_400_000;
  return { avisar: dias > DIAS_ATE_SUMIR };
}

export interface EntradaDosOrfaos {
  readonly retrato: Retrato;
  /** Os `seq` guardados de cada aparelho. */
  readonly guardados: Readonly<Record<string, readonly number[]>>;
  readonly cientes: readonly string[];
}

/** O que a nuvem guarda depois das 48 h: o que passa do retrato, até o aparelho que escreveu mandar o ciente (§8). */
export function orfaos(e: EntradaDosOrfaos): { readonly ficam: Record<string, number[]> } {
  const ficam: Record<string, number[]> = {};
  for (const [aparelho, seqs] of Object.entries(e.guardados)) {
    if (e.cientes.includes(aparelho)) continue;
    const alem = seqs.filter((s) => s > (e.retrato[aparelho] ?? 0));
    if (alem.length > 0) ficam[aparelho] = alem;
  }
  return { ficam };
}
