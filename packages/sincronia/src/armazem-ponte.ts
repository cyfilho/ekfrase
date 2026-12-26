// SPDX-License-Identifier: MPL-2.0

/**
 * O ARMAZÉM DO OUTRO LADO DE UMA PONTE (X7-3): na casca do computador e no Writer OS, o SQLite cifrado (o `ArmazemSQL`)
 * mora no processo principal e a página não tem Node. A página recebe pelo preload só um `chamar(metodo, args)`, e o
 * `ArmazemPelaPonte` transforma isso de volta na interface `Armazem` (os apps não sabem a diferença). É o mesmo jeito do
 * armazém do Writer (`packages/writer-nucleo/src/armazem-ponte.ts`).
 *
 * Do outro lado, `servirArmazemDeDocs` confere se o método é do `Armazem` (lista fechada: `METODOS_DOCS`) e devolve a
 * resposta num envelope que atravessa a ponte (os erros voltam com o código). Só DADOS passam (o `Armazem` foi feito para
 * isso): textos, números, listas, objetos simples e `Uint8Array` (o IPC do Electron copia pelo "structured clone").
 */
import type { Armazem, FiltroDeRegistros, Gravou, InfoDoDocumento, Lacuna, MotivoSemCobertura, NotaDoCiclo, Pedaco, Prova, Registro, Versao, VersaoComEstado } from './armazem.ts';
import type { Marco, Vinculo } from './envelope.ts';

/** Os métodos que atravessam a ponte (nada além disto chega ao banco). */
export const METODOS_DOCS = [
  'info',
  'guardarInfo',
  'documentos',
  'apagarDocumento',
  'anotarCiclo',
  'limparConteudo',
  'pedacos',
  'guardarPedaco',
  'trocarPedacos',
  'gravar',
  'vincular',
  'descartar',
  'registros',
  'ultimos',
  'ultimo',
  'aparelhos',
  'retrato',
  'lacunas',
  'clientes',
  'provas',
  'semCobertura',
  'tirarCobertura',
  'guardarVersao',
  'versoes',
  'versao',
  'apagarVersao',
] as const;

export type MetodoDocs = (typeof METODOS_DOCS)[number];

export const ehMetodoDocs = (m: unknown): m is MetodoDocs => typeof m === 'string' && (METODOS_DOCS as readonly string[]).includes(m);

/** O que volta pela ponte. */
export type RespostaDocs = { readonly ok: true; readonly valor: unknown } | { readonly ok: false; readonly codigo: string | null; readonly mensagem: string };

/** Do lado do banco: executa um pedido que veio pela ponte. Nunca lança (o erro vai no envelope). */
export async function servirArmazemDeDocs(armazem: Armazem, metodo: unknown, args: unknown): Promise<RespostaDocs> {
  try {
    if (!ehMetodoDocs(metodo)) return { ok: false, codigo: 'metodo', mensagem: `método desconhecido: ${String(metodo)}` };
    const lista = Array.isArray(args) ? args : [];
    const f = armazem[metodo] as (...a: unknown[]) => Promise<unknown>;
    // `undefined` não atravessa todas as pontes: "não tem" volta como `null` (o `Armazem` já usa `null` para isso)
    return { ok: true, valor: (await f.apply(armazem, lista)) ?? null };
  } catch (e) {
    const x = e as { codigo?: unknown; message?: unknown };
    return { ok: false, codigo: typeof x?.codigo === 'string' ? x.codigo : null, mensagem: typeof x?.message === 'string' ? x.message : String(e) };
  }
}

/** O lado da página: como falar com o banco. */
export interface CanalDeDocs {
  chamar(metodo: MetodoDocs, args: unknown[]): Promise<RespostaDocs>;
  /** Solta o armazém do outro lado (depois dos pedidos que já foram). */
  fechar(): void;
}

export class ArmazemPelaPonte implements Armazem {
  readonly nome: string;
  readonly #canal: CanalDeDocs;

  constructor(canal: CanalDeDocs, nome = 'ponte') {
    this.#canal = canal;
    this.nome = nome;
  }

  async #pedir<T>(metodo: MetodoDocs, ...args: unknown[]): Promise<T> {
    const r = await this.#canal.chamar(metodo, args);
    if (!r.ok) throw Object.assign(new Error(r.mensagem), r.codigo ? { codigo: r.codigo } : {});
    return r.valor as T;
  }

  info(doc: string): Promise<InfoDoDocumento | null> {
    return this.#pedir('info', doc);
  }
  guardarInfo(info: InfoDoDocumento): Promise<void> {
    return this.#pedir('guardarInfo', info);
  }
  documentos(): Promise<InfoDoDocumento[]> {
    return this.#pedir('documentos');
  }
  apagarDocumento(doc: string): Promise<void> {
    return this.#pedir('apagarDocumento', doc);
  }
  anotarCiclo(doc: string, nota: NotaDoCiclo): Promise<void> {
    return this.#pedir('anotarCiclo', doc, nota);
  }
  limparConteudo(doc: string): Promise<void> {
    return this.#pedir('limparConteudo', doc);
  }
  pedacos(doc: string): Promise<Pedaco[]> {
    return this.#pedir('pedacos', doc);
  }
  guardarPedaco(doc: string, bytes: Uint8Array): Promise<void> {
    return this.#pedir('guardarPedaco', doc, bytes);
  }
  trocarPedacos(doc: string, ns: readonly number[], junto: Uint8Array): Promise<void> {
    return this.#pedir('trocarPedacos', doc, [...ns], junto);
  }
  gravar(registro: Registro, pedaco: Uint8Array | null, modo: 'anexar' | 'receber'): Promise<Gravou> {
    return this.#pedir('gravar', registro, pedaco, modo);
  }
  vincular(doc: string, vinculos: readonly Vinculo[]): Promise<Gravou> {
    return this.#pedir('vincular', doc, [...vinculos]);
  }
  descartar(doc: string, aparelho: string, depoisDe: number): Promise<void> {
    return this.#pedir('descartar', doc, aparelho, depoisDe);
  }
  registros(doc: string, filtro?: FiltroDeRegistros): Promise<Registro[]> {
    return filtro === undefined ? this.#pedir('registros', doc) : this.#pedir('registros', doc, filtro);
  }
  ultimos(doc: string): Promise<Marco[]> {
    return this.#pedir('ultimos', doc);
  }
  ultimo(doc: string, aparelho: string): Promise<Marco | null> {
    return this.#pedir('ultimo', doc, aparelho);
  }
  aparelhos(doc: string): Promise<string[]> {
    return this.#pedir('aparelhos', doc);
  }
  retrato(doc: string): Promise<{ readonly pedacos: Pedaco[]; readonly fronteira: Marco[]; readonly apoios: string[] }> {
    return this.#pedir('retrato', doc);
  }
  lacunas(doc: string): Promise<Lacuna[]> {
    return this.#pedir('lacunas', doc);
  }
  clientes(doc: string): Promise<Vinculo[]> {
    return this.#pedir('clientes', doc);
  }
  provas(doc?: string): Promise<Prova[]> {
    return doc === undefined ? this.#pedir('provas') : this.#pedir('provas', doc);
  }
  semCobertura(): Promise<Array<{ readonly aparelho: string; readonly motivo: MotivoSemCobertura }>> {
    return this.#pedir('semCobertura');
  }
  tirarCobertura(aparelho: string, motivo: MotivoSemCobertura): Promise<void> {
    return this.#pedir('tirarCobertura', aparelho, motivo);
  }
  guardarVersao(versao: VersaoComEstado, maximo: number): Promise<void> {
    return this.#pedir('guardarVersao', versao, maximo);
  }
  versoes(doc: string): Promise<Versao[]> {
    return this.#pedir('versoes', doc);
  }
  versao(doc: string, id: string): Promise<VersaoComEstado | null> {
    return this.#pedir('versao', doc, id);
  }
  apagarVersao(doc: string, id: string): Promise<void> {
    return this.#pedir('apagarVersao', doc, id);
  }

  fechar(): void {
    this.#canal.fechar();
  }
}
