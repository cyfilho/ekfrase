// SPDX-License-Identifier: MPL-2.0

/**
 * O ÍNDICE `ciclo` DA PESSOA (AP-1; `docs/protocolo/ciclo/` §6): um documento só dela, igual em todos os aparelhos e em
 * todos os apps, com o que ela apagou e ainda dá para restaurar (`lixeira`), as perguntas abertas de cada aparelho
 * (`perguntas`) e o que ela já respondeu (`respostas`). O documento e o espaço dele saem do `indiceDaPessoa(g1, 'ciclo')`
 * do `packages/identidade`, com o `chaveiroDaPessoa`; aqui ele chega já aberto.
 *
 * Tudo o que se lê é conferido: um item estragado (de uma versão futura, por exemplo) fica de fora, sem derrubar o resto.
 */
import type * as Y from 'yjs';
import { RESPOSTAS_DA_PESSOA, type RespostaDaPessoa } from './ciclo.ts';
import type { Documento } from './documento.ts';

/** O tipo do documento do índice (o `tipo` do `Documento.abrir`). */
export const TIPO_DO_INDICE_DO_CICLO = 'ciclo';

/** Um documento (ou um espaço inteiro) na lixeira. */
export interface NaLixeira {
  readonly doc: string;
  readonly espaco: string;
  /** O app dono (`notas`, `writer`, `maker`…). */
  readonly app: string;
  readonly nome: string;
  /** O fim que o pôs aqui. */
  readonly fim: string;
  readonly quando: number;
  /** Os que foram apagados juntos (um capítulo com as cenas dele) voltam juntos. */
  readonly lote: string;
  /** O lugar dele no lote: o primeiro (o capítulo) é o que dá o nome ao grupo na tela. */
  readonly ordem?: number;
  /** Só acompanha outro do lote (os comentários de uma cena): a tela não o conta. */
  readonly junto?: boolean;
}

/**
 * Por que um conflito pergunta: `editou` = este aparelho escreveu o que quem apagou não viu; `restaurado` = outro aparelho
 * já o tinha restaurado, e a nuvem diz que não valeu; `saiu` = quem apagou já não pode apagar.
 */
export type PorqueDoConflito = 'editou' | 'restaurado' | 'saiu';

/** Uma pergunta que UM aparelho espera a pessoa responder. */
export interface Pergunta {
  /** O fim de que se fala (ou `apagado.<doc>`, quando uma ponte de antes apagou sem um fim assinado). */
  readonly fim: string;
  readonly aparelho: string;
  readonly doc: string;
  readonly espaco: string;
  readonly app: string;
  readonly nome: string;
  readonly tipo: 'conflito' | 'perguntar-copia';
  /** O que "Manter" faz agora (só no `conflito`). */
  readonly manter: 'restaurar' | 'novo' | null;
  /** Só no `conflito`: o que a tela explica. */
  readonly porque: PorqueDoConflito | null;
  readonly quando: number;
}

export interface RespostaGuardada {
  readonly fim: string;
  readonly aparelho: string;
  readonly resposta: RespostaDaPessoa;
  readonly quando: number;
}

type Campos = Readonly<Record<string, unknown>>;
const textos = (x: Campos, ...campos: string[]): boolean => campos.every((c) => typeof x[c] === 'string' && (x[c] as string).length <= 2048);
const ehHora = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n);

function lerItem(x: Campos): NaLixeira | null {
  return textos(x, 'doc', 'espaco', 'app', 'nome', 'fim', 'lote') && ehHora(x['quando']) && (x['ordem'] === undefined || ehHora(x['ordem'])) && (x['junto'] === undefined || typeof x['junto'] === 'boolean') ? (x as unknown as NaLixeira) : null;
}
function lerPergunta(x: Campos): Pergunta | null {
  if (!textos(x, 'fim', 'aparelho', 'doc', 'espaco', 'app', 'nome') || !ehHora(x['quando'])) return null;
  if (x['tipo'] !== 'conflito' && x['tipo'] !== 'perguntar-copia') return null;
  if (x['manter'] !== null && x['manter'] !== 'restaurar' && x['manter'] !== 'novo') return null;
  if (x['porque'] !== null && x['porque'] !== 'editou' && x['porque'] !== 'restaurado' && x['porque'] !== 'saiu') return null;
  return x as unknown as Pergunta;
}
function lerResposta(x: Campos): RespostaGuardada | null {
  return textos(x, 'fim', 'aparelho') && ehHora(x['quando']) && (RESPOSTAS_DA_PESSOA as readonly unknown[]).includes(x['resposta']) ? (x as unknown as RespostaGuardada) : null;
}

const chave = (x: { readonly fim: string; readonly aparelho: string }): string => `${x.fim}.${x.aparelho}`;

export class IndiceDoCiclo {
  readonly documento: Documento;

  constructor(documento: Documento) {
    this.documento = documento;
  }

  #mapa(nome: 'lixeira' | 'perguntas' | 'respostas'): Y.Map<unknown> {
    return this.documento.y.getMap(nome);
  }

  #ler<T>(nome: 'lixeira' | 'perguntas' | 'respostas', ler: (x: Campos) => T | null): T[] {
    const saida: T[] = [];
    for (const v of this.#mapa(nome).values()) {
      const x = typeof v === 'object' && v !== null && !Array.isArray(v) ? ler(v as Campos) : null;
      if (x) saida.push(x);
    }
    return saida;
  }

  /** O que está na lixeira, do mais novo ao mais antigo. */
  lixeira(): NaLixeira[] {
    return this.#ler('lixeira', lerItem).sort((a, b) => b.quando - a.quando);
  }

  /** As perguntas abertas, de todos os aparelhos (a tela mostra as do aparelho em que está). */
  perguntas(): Pergunta[] {
    return this.#ler('perguntas', lerPergunta).sort((a, b) => a.quando - b.quando);
  }

  /** O que a pessoa já respondeu a algum destes fins, em qualquer aparelho (a mais nova). */
  respostaPara(fins: readonly string[]): RespostaDaPessoa | null {
    return (
      this.#ler('respostas', lerResposta)
        .filter((r) => fins.includes(r.fim))
        .sort((a, b) => b.quando - a.quando)[0]?.resposta ?? null
    );
  }

  porNaLixeira(item: NaLixeira): void {
    this.documento.mudar(() => this.#mapa('lixeira').set(item.doc, { ...item }));
  }

  tirarDaLixeira(doc: string): void {
    if (this.#mapa('lixeira').has(doc)) this.documento.mudar(() => this.#mapa('lixeira').delete(doc));
  }

  /** A pessoa abriu mão de restaurar: tira da lixeira e guarda a resposta, para nenhum aparelho o pôr de volta. */
  apagarDeVez(doc: string, fins: readonly string[], aparelho: string, quando: number): void {
    this.documento.mudar(() => {
      for (const fim of fins) this.#mapa('respostas').set(chave({ fim, aparelho }), { fim, aparelho, resposta: 'apagar', quando });
      this.#mapa('lixeira').delete(doc);
    });
  }

  /** A pessoa já disse que este fim é para valer (na lixeira ou numa pergunta)? */
  apagouDeVez(fim: string): boolean {
    return this.respostaPara([fim]) === 'apagar';
  }

  /** Põe a pergunta; a mesma de novo não muda nada, e a de outro `manter` (passaram as 48 h) troca. */
  porPergunta(p: Pergunta): void {
    const antes = this.perguntas().find((x) => chave(x) === chave(p));
    if (antes && antes.manter === p.manter && antes.tipo === p.tipo && antes.porque === p.porque) return;
    this.documento.mudar(() => this.#mapa('perguntas').set(chave(p), { ...p, quando: antes?.quando ?? p.quando }));
  }

  tirarPergunta(p: Pick<Pergunta, 'fim' | 'aparelho'>): void {
    if (this.#mapa('perguntas').has(chave(p))) this.documento.mudar(() => this.#mapa('perguntas').delete(chave(p)));
  }

  /** Guarda a resposta e fecha a pergunta, juntas. */
  responder(r: RespostaGuardada): void {
    this.documento.mudar(() => {
      this.#mapa('respostas').set(chave(r), { ...r });
      this.#mapa('perguntas').delete(chave(r));
    });
  }

  /** Mudou alguma coisa no índice (aqui ou vinda de outro aparelho). */
  aoMudar(f: () => void): () => void {
    const mapas = (['lixeira', 'perguntas', 'respostas'] as const).map((n) => this.#mapa(n));
    for (const m of mapas) m.observe(f);
    return () => {
      for (const m of mapas) m.unobserve(f);
    };
  }
}
