// SPDX-License-Identifier: MPL-2.0

/**
 * O CICLO DE VIDA lido do armazém (AP-1; `docs/protocolo/ciclo/`): os fins, as voltas e os cientes de um documento, já
 * conferidos por quem os gravou (o `Documento`), e o que sai deles. Só lê: quem escreve é o `Documento`, e quem decide,
 * pergunta e limpa é o `CicloDoEspaco`.
 */
import type { Chaveiro } from '@ekfrase/identidade';
import type { Armazem, FichaDoCiclo } from './armazem.ts';
import { estadoDoFim, type EstadoLido, type FimLido } from './ciclo.ts';
import {
  abrirConteudo,
  APARELHOS_NO_RETRATO,
  ehDoCiclo,
  lerConteudoDoCiente,
  lerConteudoDoFim,
  lerEnvelope,
  numerosDe,
  provaDe,
  type MotivoDoFim,
  type RespostaDoCiente,
  type Retrato,
  type RetratoComProva,
} from './envelope.ts';
import type { Porteiro } from './porteiro.ts';

export interface FimGuardado extends FimLido {
  readonly aparelho: string;
  readonly seq: number;
  readonly sucessor: string | null;
  readonly nome: string;
  /** O relógio de quem fez, só para a tela; `null` se não deu para abrir. */
  readonly quando: number | null;
  /** Quando chegou a este aparelho (é daqui que ele conta as 48 h sem nuvem). */
  readonly recebido: number;
  /** O retrato como veio, com as provas (vazio no fim de um espaço). */
  readonly vistos: RetratoComProva;
  /** Só no fim de um espaço: o retrato de cada documento. */
  readonly documentos: ReadonlyMap<string, RetratoComProva> | null;
}

export interface VoltaGuardada {
  readonly id: string;
  readonly fim: string;
  readonly aparelho: string;
  readonly seq: number;
  /** Quando chegou a este aparelho. */
  readonly recebido: number;
}

export interface CienteGuardado extends VoltaGuardada {
  readonly resposta: RespostaDoCiente | null;
}

export interface DadosDoCiclo {
  /** `null` no documento que nunca teve um envelope do ciclo. */
  readonly ficha: FichaDoCiclo | null;
  /** Na ordem em que chegaram a este aparelho. */
  readonly fins: readonly FimGuardado[];
  readonly voltas: readonly VoltaGuardada[];
  readonly cientes: readonly CienteGuardado[];
}

export const SEM_CICLO: DadosDoCiclo = { ficha: null, fins: [], voltas: [], cientes: [] };

/** Lê o ciclo de um documento. Barato para quem nunca teve um: só a ficha é consultada. */
export async function lerCiclo(armazem: Pick<Armazem, 'info' | 'registros'>, doc: string, chaveiro: Chaveiro | null): Promise<DadosDoCiclo> {
  const ficha = (await armazem.info(doc))?.ciclo;
  if (!ficha) return SEM_CICLO;
  const fins: FimGuardado[] = [];
  const voltas: VoltaGuardada[] = [];
  const cientes: CienteGuardado[] = [];
  for (const r of await armazem.registros(doc)) {
    if (!ehDoCiclo(r.tipo)) continue;
    const e = lerEnvelope(r.bytes);
    if (!e?.claro) continue;
    const chave = chaveiro?.daEpoca(e.epoca);
    const conteudo = chave ? abrirConteudo(e, chave) : null;
    const de = { id: r.id, aparelho: r.aparelho, seq: r.seq, recebido: r.recebido };
    if (e.claro.tipo !== 'fim') {
      if (e.claro.tipo === 'volta') voltas.push({ ...de, fim: e.claro.fim });
      else cientes.push({ ...de, fim: e.claro.fim, resposta: (conteudo && lerConteudoDoCiente(conteudo)?.resposta) ?? null });
      continue;
    }
    // sem a chave, o retrato (em claro) ainda vale; o motivo que não perde nada é `apagado`
    const f = conteudo && lerConteudoDoFim(conteudo, doc);
    fins.push({
      ...de,
      motivo: f?.motivo ?? 'apagado',
      sucessor: f?.sucessor ?? null,
      nome: f?.nome ?? '',
      quando: f?.quando ?? null,
      retrato: numerosDe(e.claro.retrato ?? {}),
      vistos: e.claro.retrato ?? {},
      documentos: e.claro.documentos,
    });
  }
  return { ficha, fins: fins.sort((a, b) => a.recebido - b.recebido || (a.id < b.id ? -1 : 1)), voltas, cientes };
}

/** As voltas que contam: a que cita um fim que a nuvem já disse definitivo chegou tarde. */
const voltasQueContam = (d: DadosDoCiclo): VoltaGuardada[] => d.voltas.filter((v) => !d.ficha?.definitivos?.includes(v.fim));

/** Os fins que nenhuma volta (que conte) desfez. */
export function finsValendo(d: DadosDoCiclo): FimGuardado[] {
  const desfeitos = new Set(voltasQueContam(d).map((v) => v.fim));
  return d.fins.filter((f) => !desfeitos.has(f.id));
}

/** O estado do documento (§4). `doc`: no fim de um espaço, de que documento é o retrato que interessa. */
export function estadoDoCiclo(d: DadosDoCiclo, o: { readonly temNuvem: boolean; readonly agora: number; readonly doc?: string }): EstadoLido {
  const valendo = finsValendo(d);
  const definitivo = valendo.some((f) => d.ficha?.definitivos?.includes(f.id));
  const primeiro = valendo[0];
  return estadoDoFim({
    fins: d.fins.map((f) => ({ id: f.id, motivo: f.motivo, sucessor: f.sucessor, retrato: o.doc === undefined ? f.retrato : numerosDe(f.documentos?.get(o.doc) ?? {}) })),
    voltas: voltasQueContam(d),
    nuvem: definitivo ? 'definitivo' : o.temNuvem ? 'lixeira' : 'sem-nuvem',
    horasDesdeOFim: primeiro ? (o.agora - primeiro.recebido) / 3_600_000 : null,
  });
}

/** O fim que vale num documento, para quem o tem aberto. */
export interface FimValendo {
  /** Os ids dos fins que valem; vazio quando uma ponte de antes apagou o documento sem um fim assinado. */
  readonly ids: readonly string[];
  readonly motivo: MotivoDoFim;
  readonly sucessor: string | null;
  readonly retrato: Retrato;
  readonly nome: string;
  readonly quando: number | null;
  /** É o fim do espaço inteiro? */
  readonly espaco: boolean;
}

/** O fim que vale, pelos dados lidos; `doc` como no `estadoDoCiclo`. */
export function fimValendo(d: DadosDoCiclo, doc?: string): FimValendo | null {
  const valendo = finsValendo(d);
  const espaco = doc !== undefined;
  if (valendo.length === 0) return d.ficha?.recusado === 'tratado' ? { ids: [], motivo: 'apagado', sucessor: null, retrato: {}, nome: '', quando: null, espaco } : null;
  // o relógio não entra aqui: só o motivo, o sucessor e o retrato
  const e = estadoDoCiclo(d, { temNuvem: true, agora: 0, ...(espaco ? { doc } : {}) });
  const ultimo = valendo.at(-1) as FimGuardado;
  return { ids: valendo.map((f) => f.id), motivo: e.motivo ?? 'apagado', sucessor: e.sucessor ?? null, retrato: e.retrato, nome: ultimo.nome, quando: ultimo.quando, espaco };
}

/**
 * O retrato de um documento agora: até onde a cadeia de cada aparelho está aqui sem buraco. Passando do teto, ficam os
 * aparelhos que ainda valem e, entre eles, os que mais escreveram; o que ficar de fora vale 0, que é a falha segura (o
 * aparelho pergunta em vez de esconder).
 */
export async function retratoDe(armazem: Armazem, doc: string, porteiro: Porteiro): Promise<RetratoComProva> {
  let marcos = (await armazem.retrato(doc)).fronteira.filter((m) => m.id !== '');
  if (marcos.length > APARELHOS_NO_RETRATO) {
    const vale = (a: string) => (porteiro.aparelho(a).ok ? 1 : 0);
    marcos = [...marcos].sort((a, b) => vale(b.aparelho) - vale(a.aparelho) || b.seq - a.seq).slice(0, APARELHOS_NO_RETRATO);
  }
  return Object.fromEntries(marcos.map((m) => [m.aparelho, { seq: m.seq, prova: provaDe(m.id) }]));
}
