// SPDX-License-Identifier: MPL-2.0

/**
 * O armazém do navegador: IndexedDB (via `idb`, ISC). UM BANCO POR PESSOA (`ekfrase-docs:<pessoa>`, §6.7): os
 * documentos de uma conta nunca aparecem para outra no mesmo aparelho. Todas as abas e todos os apps de `ekfrase.com`
 * abrem o mesmo banco; as transações do IndexedDB garantem que duas abas não se atropelam. Ao abrir, pede ao navegador
 * para não apagar os dados sozinho (`navigator.storage.persist()`).
 */
import { openDB, type IDBPDatabase } from 'idb';
import { ArmazemComum, type InfoDoDocumento, type MarcoDeBase, type MotivoSemCobertura, type Pedaco, type Prova, type Registro, type Transacao, type VersaoComEstado } from './armazem.ts';
import type { Vinculo } from './envelope.ts';

/** 2 (X4c-3): os marcos das bases, as provas e os aparelhos sem cobertura; o cliente com a sessão. */
const VERSAO_DO_BANCO = 2;
const LOJAS = ['infos', 'pedacos', 'registros', 'clientes', 'versoes', 'marcos', 'provas', 'semCobertura'] as const;

export const nomeDoBancoDeDocs = (pessoa: string): string => `ekfrase-docs:${pessoa}`;

/** Pede armazenamento persistente (o navegador pode dizer não). `null` = o navegador não tem isso. */
async function pedirPersistencia(): Promise<boolean | null> {
  try {
    const s = (globalThis as { navigator?: { storage?: { persist?: () => Promise<boolean>; persisted?: () => Promise<boolean> } } }).navigator?.storage;
    if (!s?.persist) return null;
    if (s.persisted && (await s.persisted())) return true;
    return await s.persist();
  } catch {
    return null;
  }
}

const doDoc = (doc: string) => IDBKeyRange.bound([doc], [doc, []]);
const doAparelho = (doc: string, aparelho: string) => IDBKeyRange.bound([doc, aparelho], [doc, aparelho, []]);

export class ArmazemIndexedDB extends ArmazemComum {
  readonly nome = 'IndexedDB';
  readonly #banco: IDBPDatabase;
  /** O navegador prometeu não apagar os dados? (`null` = não deu para saber.) */
  readonly persistente: boolean | null;

  private constructor(banco: IDBPDatabase, persistente: boolean | null) {
    super();
    this.#banco = banco;
    this.persistente = persistente;
  }

  /** Abre (ou cria) o banco da pessoa. Lança se o IndexedDB estiver bloqueado: use o `ArmazemMemoria`. */
  static async abrir(pessoa: string): Promise<ArmazemIndexedDB> {
    const banco = await openDB(nomeDoBancoDeDocs(pessoa), VERSAO_DO_BANCO, {
      upgrade(db, antes) {
        if (antes < 1) {
          db.createObjectStore('infos', { keyPath: 'id' });
          db.createObjectStore('pedacos', { keyPath: 'n', autoIncrement: true }).createIndex('doc', 'doc');
          db.createObjectStore('registros', { keyPath: ['doc', 'aparelho', 'seq'] });
          db.createObjectStore('clientes', { keyPath: ['doc', 'cliente'] });
          db.createObjectStore('versoes', { keyPath: ['doc', 'id'] }).createIndex('doc', 'doc');
        }
        if (antes < 2) {
          db.createObjectStore('marcos', { keyPath: ['doc', 'aparelho', 'seq', 'base'] });
          db.createObjectStore('provas', { keyPath: ['doc', 'aparelho', 'tipo', 'base'] });
          db.createObjectStore('semCobertura', { keyPath: 'aparelho' });
        }
      },
    });
    return new ArmazemIndexedDB(banco, await pedirPersistencia());
  }

  /** Apaga o banco inteiro de uma pessoa ("sair e apagar deste aparelho"). */
  static async apagarBanco(pessoa: string): Promise<void> {
    await new Promise<void>((resolve, reject) => {
      const p = indexedDB.deleteDatabase(nomeDoBancoDeDocs(pessoa));
      p.onsuccess = () => resolve();
      p.onerror = () => reject(p.error ?? new Error('indexedDB'));
      p.onblocked = () => resolve();
    });
  }

  protected async transacao<T>(escreve: boolean, f: (t: Transacao) => Promise<T>): Promise<T> {
    const tx = this.#banco.transaction(LOJAS, escreve ? 'readwrite' : 'readonly');
    const loja = (nome: (typeof LOJAS)[number]) => tx.objectStore(nome);
    const w = (nome: (typeof LOJAS)[number]) => {
      if (!escreve) throw new Error('transação só de leitura');
      return tx.objectStore(nome) as unknown as { put(v: unknown): Promise<unknown>; delete(k: IDBValidKey | IDBKeyRange): Promise<void> };
    };
    const t: Transacao = {
      info: async (doc) => (await loja('infos').get(doc)) as InfoDoDocumento | undefined,
      porInfo: async (i) => void (await w('infos').put({ ...i })),
      todasAsInfos: async () => (await loja('infos').getAll()) as InfoDoDocumento[],
      pedacos: async (doc) => ((await loja('pedacos').index('doc').getAll(doc)) as Pedaco[]).map((p) => ({ n: p.n, bytes: p.bytes })).sort((a, b) => a.n - b.n),
      porPedaco: async (doc, bytes) => void (await w('pedacos').put({ doc, bytes })),
      tirarPedaco: async (doc, n) => {
        const p = (await loja('pedacos').get(n)) as { doc: string } | undefined;
        if (p?.doc === doc) await w('pedacos').delete(n);
      },
      registro: async (doc, aparelho, seq) => (await loja('registros').get([doc, aparelho, seq])) as Registro | undefined,
      ultimoRegistro: async (doc, aparelho) => {
        const c = await loja('registros').openCursor(doAparelho(doc, aparelho), 'prev');
        return c?.value as Registro | undefined;
      },
      registros: async (doc, aparelho) => (await loja('registros').getAll(aparelho === undefined ? doDoc(doc) : doAparelho(doc, aparelho))) as Registro[],
      aparelhos: async (doc) => [...new Set(((await loja('registros').getAllKeys(doDoc(doc))) as Array<[string, string, number]>).map((k) => k[1]))],
      porRegistro: async (r) => void (await w('registros').put(r)),
      tirarRegistro: async (doc, aparelho, seq) => void (await w('registros').delete([doc, aparelho, seq])),
      cliente: async (doc, c) => {
        const v = (await loja('clientes').get([doc, c])) as Vinculo | undefined;
        return v ? { cliente: v.cliente, aparelho: v.aparelho, sessao: v.sessao ?? '' } : undefined;
      },
      porCliente: async (doc, v) => void (await w('clientes').put({ doc, cliente: v.cliente, aparelho: v.aparelho, sessao: v.sessao })),
      clientes: async (doc) => ((await loja('clientes').getAll(doDoc(doc))) as Vinculo[]).map((v) => ({ cliente: v.cliente, aparelho: v.aparelho, sessao: v.sessao ?? '' })),
      marcos: async (doc, aparelho, seq) => (await loja('marcos').getAll(IDBKeyRange.bound([doc, aparelho, seq], [doc, aparelho, seq, []]))) as MarcoDeBase[],
      porMarco: async (m) => void (await w('marcos').put({ ...m })),
      provas: async (doc) => (await loja('provas').getAll(doc === undefined ? undefined : doDoc(doc))) as Prova[],
      porProva: async (p) => {
        if ((await loja('provas').getKey([p.doc, p.aparelho, p.tipo, p.base])) === undefined) await w('provas').put({ ...p });
      },
      semCobertura: async () => (await loja('semCobertura').getAll()) as Array<{ aparelho: string; motivo: MotivoSemCobertura }>,
      porSemCobertura: async (aparelho, motivo) => {
        if ((await loja('semCobertura').getKey(aparelho)) === undefined) await w('semCobertura').put({ aparelho, motivo });
      },
      versoes: async (doc) => (await loja('versoes').index('doc').getAll(doc)) as VersaoComEstado[],
      versao: async (doc, id) => (await loja('versoes').get([doc, id])) as VersaoComEstado | undefined,
      porVersao: async (v) => void (await w('versoes').put(v)),
      tirarVersao: async (doc, id) => void (await w('versoes').delete([doc, id])),
      apagarDocumento: async (doc) => {
        await w('infos').delete(doc);
        for (const n of await loja('pedacos').index('doc').getAllKeys(doc)) await w('pedacos').delete(n);
        await w('registros').delete(doDoc(doc));
        await w('clientes').delete(doDoc(doc));
        await w('marcos').delete(doDoc(doc));
        await w('provas').delete(doDoc(doc));
        await w('versoes').delete(doDoc(doc));
      },
    };
    try {
      const saida = await f(t);
      await tx.done;
      return saida;
    } catch (e) {
      try {
        tx.abort();
      } catch {
        // a transação já tinha acabado
      }
      await tx.done.catch(() => undefined);
      throw e;
    }
  }

  fechar(): void {
    this.#banco.close();
  }
}
