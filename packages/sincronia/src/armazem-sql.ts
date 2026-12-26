// SPDX-License-Identifier: MPL-2.0

/**
 * O armazém em SQL: o do computador e do Writer OS (o SQLCipher do `banco.ts` da casca, §6.7) e o do Motor desktop.
 * Este pacote não abre banco nenhum: quem roda o SQLite (o processo principal do Motor ou da casca) entrega um
 * `BancoSQL`, e as tabelas `sinc_*` ficam ao lado das que ele já tem. As abas e os apps falam com ele pela ponte, um
 * pedido de cada vez; por isso as transações daqui só precisam de uma conexão.
 *
 * O `tests/sincronia-conformidade.test.ts` roda a bateria com um `BancoSQL` sobre o `better-sqlite3-multiple-ciphers`
 * (o da casca), num arquivo cifrado.
 */
import { ArmazemComum, type FichaDoCiclo, type InfoDoDocumento, type MotivoDaVersao, type MotivoSemCobertura, type Prova, type Registro, type Transacao, type VersaoComEstado } from './armazem.ts';
import type { Marco, Vinculo } from './envelope.ts';

export type ValorSQL = null | number | string | Uint8Array;
export type LinhaSQL = Readonly<Record<string, ValorSQL>>;

/** O que o Motor (ou a casca) implementa sobre o SQLite dele. */
export interface BancoSQL {
  executar(sql: string, parametros?: readonly ValorSQL[]): Promise<void>;
  consultar(sql: string, parametros?: readonly ValorSQL[]): Promise<LinhaSQL[]>;
  /**
   * Roda `f` entre `BEGIN IMMEDIATE` e `COMMIT` (`ROLLBACK` se `f` lançar), UMA de cada vez: enquanto uma roda, as
   * outras esperam (dentro de `f`, `executar` e `consultar` são da própria transação).
   */
  transacao<T>(f: () => Promise<T>): Promise<T>;
}

/** As tabelas (o Motor pode rodar isto na migração dele; o `abrir` roda sozinho). */
export const ESQUEMA_SQL: readonly string[] = [
  'CREATE TABLE IF NOT EXISTS sinc_infos (id TEXT PRIMARY KEY, tipo TEXT NOT NULL, esquema INTEGER NOT NULL, criado INTEGER NOT NULL, ciclo TEXT)',
  'CREATE TABLE IF NOT EXISTS sinc_pedacos (n INTEGER PRIMARY KEY AUTOINCREMENT, doc TEXT NOT NULL, bytes BLOB NOT NULL)',
  'CREATE INDEX IF NOT EXISTS sinc_pedacos_doc ON sinc_pedacos (doc, n)',
  `CREATE TABLE IF NOT EXISTS sinc_registros (doc TEXT NOT NULL, aparelho TEXT NOT NULL, seq INTEGER NOT NULL, id TEXT NOT NULL,
    anterior TEXT NOT NULL, tipo TEXT NOT NULL, epoca INTEGER NOT NULL, bytes BLOB NOT NULL, vinculos TEXT NOT NULL,
    cobre TEXT NOT NULL, apoios TEXT NOT NULL, recebido INTEGER NOT NULL, PRIMARY KEY (doc, aparelho, seq))`,
  `CREATE TABLE IF NOT EXISTS sinc_clientes (doc TEXT NOT NULL, cliente INTEGER NOT NULL, aparelho TEXT NOT NULL, sessao TEXT NOT NULL,
    PRIMARY KEY (doc, cliente))`,
  `CREATE TABLE IF NOT EXISTS sinc_marcos (doc TEXT NOT NULL, aparelho TEXT NOT NULL, seq INTEGER NOT NULL, id TEXT NOT NULL,
    base TEXT NOT NULL, autor TEXT NOT NULL, autor_seq INTEGER NOT NULL, PRIMARY KEY (doc, aparelho, seq, base))`,
  `CREATE TABLE IF NOT EXISTS sinc_provas (doc TEXT NOT NULL, aparelho TEXT NOT NULL, tipo TEXT NOT NULL, base TEXT NOT NULL,
    a BLOB NOT NULL, b BLOB NOT NULL, quando INTEGER NOT NULL, PRIMARY KEY (doc, aparelho, tipo, base))`,
  'CREATE TABLE IF NOT EXISTS sinc_sem_cobertura (aparelho TEXT PRIMARY KEY, motivo TEXT NOT NULL)',
  `CREATE TABLE IF NOT EXISTS sinc_versoes (doc TEXT NOT NULL, id TEXT NOT NULL, quando INTEGER NOT NULL, motivo TEXT NOT NULL,
    aparelho TEXT NOT NULL, tamanho INTEGER NOT NULL, estado BLOB NOT NULL, PRIMARY KEY (doc, id))`,
];

const bytes = (v: ValorSQL | undefined): Uint8Array => (v instanceof Uint8Array ? new Uint8Array(v) : new Uint8Array(0));
const texto = (v: ValorSQL | undefined): string => (typeof v === 'string' ? v : String(v ?? ''));
const numero = (v: ValorSQL | undefined): number => Number(v ?? 0);

const info = (l: LinhaSQL): InfoDoDocumento => ({
  id: texto(l['id']),
  tipo: texto(l['tipo']),
  esquema: numero(l['esquema']),
  criado: numero(l['criado']),
  ...(l['ciclo'] == null ? {} : { ciclo: JSON.parse(texto(l['ciclo'])) as FichaDoCiclo }),
});
const registro = (l: LinhaSQL): Registro => ({
  doc: texto(l['doc']),
  aparelho: texto(l['aparelho']),
  seq: numero(l['seq']),
  id: texto(l['id']),
  anterior: texto(l['anterior']),
  tipo: texto(l['tipo']) as Registro['tipo'],
  epoca: numero(l['epoca']),
  bytes: bytes(l['bytes']),
  vinculos: JSON.parse(texto(l['vinculos'])) as Vinculo[],
  cobre: JSON.parse(texto(l['cobre'])) as Marco[],
  apoios: JSON.parse(texto(l['apoios'])) as string[],
  recebido: numero(l['recebido']),
});
const vinculo = (l: LinhaSQL): Vinculo => ({ cliente: numero(l['cliente']), aparelho: texto(l['aparelho']), sessao: texto(l['sessao']) });
const prova = (l: LinhaSQL): Prova => ({
  doc: texto(l['doc']),
  aparelho: texto(l['aparelho']),
  tipo: texto(l['tipo']) as Prova['tipo'],
  a: bytes(l['a']),
  b: bytes(l['b']),
  base: texto(l['base']),
  quando: numero(l['quando']),
});
const versao = (l: LinhaSQL): VersaoComEstado => ({
  doc: texto(l['doc']),
  id: texto(l['id']),
  quando: numero(l['quando']),
  motivo: texto(l['motivo']) as MotivoDaVersao,
  aparelho: texto(l['aparelho']),
  tamanho: numero(l['tamanho']),
  estado: bytes(l['estado']),
});

export class ArmazemSQL extends ArmazemComum {
  readonly nome: string;
  readonly #banco: BancoSQL;

  private constructor(banco: BancoSQL, nome: string) {
    super();
    this.#banco = banco;
    this.nome = nome;
  }

  /** Cria as tabelas que faltam (e a coluna `ciclo`, nos bancos de antes da AP-1) e abre. */
  static async abrir(banco: BancoSQL, nome = 'SQL'): Promise<ArmazemSQL> {
    await banco.transacao(async () => {
      for (const sql of ESQUEMA_SQL) await banco.executar(sql);
      const colunas = await banco.consultar("SELECT name FROM pragma_table_info('sinc_infos')");
      if (!colunas.some((c) => c['name'] === 'ciclo')) await banco.executar('ALTER TABLE sinc_infos ADD COLUMN ciclo TEXT');
    });
    return new ArmazemSQL(banco, nome);
  }

  protected transacao<T>(escreve: boolean, f: (t: Transacao) => Promise<T>): Promise<T> {
    const b = this.#banco;
    const ex = (sql: string, p: readonly ValorSQL[] = []) => {
      if (!escreve) throw new Error('transação só de leitura');
      return b.executar(sql, p);
    };
    const q = (sql: string, p: readonly ValorSQL[] = []) => b.consultar(sql, p);
    const primeira = async (sql: string, p: readonly ValorSQL[]) => (await q(sql, p))[0];
    const t: Transacao = {
      info: async (doc) => {
        const l = await primeira('SELECT * FROM sinc_infos WHERE id = ?', [doc]);
        return l ? info(l) : undefined;
      },
      porInfo: (i) => ex('INSERT OR REPLACE INTO sinc_infos (id, tipo, esquema, criado, ciclo) VALUES (?, ?, ?, ?, ?)', [i.id, i.tipo, i.esquema, i.criado, i.ciclo ? JSON.stringify(i.ciclo) : null]),
      todasAsInfos: async () => (await q('SELECT * FROM sinc_infos')).map(info),
      pedacos: async (doc) => (await q('SELECT n, bytes FROM sinc_pedacos WHERE doc = ? ORDER BY n', [doc])).map((l) => ({ n: numero(l['n']), bytes: bytes(l['bytes']) })),
      porPedaco: (doc, b2) => ex('INSERT INTO sinc_pedacos (doc, bytes) VALUES (?, ?)', [doc, b2]),
      tirarPedaco: (doc, n) => ex('DELETE FROM sinc_pedacos WHERE doc = ? AND n = ?', [doc, n]),
      registro: async (doc, aparelho, seq) => {
        const l = await primeira('SELECT * FROM sinc_registros WHERE doc = ? AND aparelho = ? AND seq = ?', [doc, aparelho, seq]);
        return l ? registro(l) : undefined;
      },
      ultimoRegistro: async (doc, aparelho) => {
        const l = await primeira('SELECT * FROM sinc_registros WHERE doc = ? AND aparelho = ? ORDER BY seq DESC LIMIT 1', [doc, aparelho]);
        return l ? registro(l) : undefined;
      },
      registros: async (doc, aparelho) =>
        (aparelho === undefined
          ? await q('SELECT * FROM sinc_registros WHERE doc = ? ORDER BY aparelho, seq', [doc])
          : await q('SELECT * FROM sinc_registros WHERE doc = ? AND aparelho = ? ORDER BY seq', [doc, aparelho])
        ).map(registro),
      aparelhos: async (doc) => (await q('SELECT DISTINCT aparelho FROM sinc_registros WHERE doc = ?', [doc])).map((l) => texto(l['aparelho'])),
      porRegistro: (r) =>
        ex('INSERT OR REPLACE INTO sinc_registros (doc, aparelho, seq, id, anterior, tipo, epoca, bytes, vinculos, cobre, apoios, recebido) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)', [
          r.doc,
          r.aparelho,
          r.seq,
          r.id,
          r.anterior,
          r.tipo,
          r.epoca,
          r.bytes,
          JSON.stringify(r.vinculos),
          JSON.stringify(r.cobre),
          JSON.stringify(r.apoios),
          r.recebido,
        ]),
      tirarRegistro: (doc, aparelho, seq) => ex('DELETE FROM sinc_registros WHERE doc = ? AND aparelho = ? AND seq = ?', [doc, aparelho, seq]),
      cliente: async (doc, c) => {
        const l = await primeira('SELECT cliente, aparelho, sessao FROM sinc_clientes WHERE doc = ? AND cliente = ?', [doc, c]);
        return l ? vinculo(l) : undefined;
      },
      porCliente: (doc, v) => ex('INSERT INTO sinc_clientes (doc, cliente, aparelho, sessao) VALUES (?, ?, ?, ?)', [doc, v.cliente, v.aparelho, v.sessao]),
      clientes: async (doc) => (await q('SELECT cliente, aparelho, sessao FROM sinc_clientes WHERE doc = ?', [doc])).map(vinculo),
      marcos: async (doc, aparelho, seq) =>
        (await q('SELECT * FROM sinc_marcos WHERE doc = ? AND aparelho = ? AND seq = ?', [doc, aparelho, seq])).map((l) => ({
          doc: texto(l['doc']),
          aparelho: texto(l['aparelho']),
          seq: numero(l['seq']),
          id: texto(l['id']),
          base: texto(l['base']),
          autor: texto(l['autor']),
          autorSeq: numero(l['autor_seq']),
        })),
      porMarco: (m) =>
        ex('INSERT OR REPLACE INTO sinc_marcos (doc, aparelho, seq, id, base, autor, autor_seq) VALUES (?, ?, ?, ?, ?, ?, ?)', [m.doc, m.aparelho, m.seq, m.id, m.base, m.autor, m.autorSeq]),
      provas: async (doc) => (doc === undefined ? await q('SELECT * FROM sinc_provas') : await q('SELECT * FROM sinc_provas WHERE doc = ?', [doc])).map(prova),
      porProva: (p) =>
        ex('INSERT OR IGNORE INTO sinc_provas (doc, aparelho, tipo, base, a, b, quando) VALUES (?, ?, ?, ?, ?, ?, ?)', [p.doc, p.aparelho, p.tipo, p.base, p.a, p.b, p.quando]),
      semCobertura: async () => (await q('SELECT aparelho, motivo FROM sinc_sem_cobertura')).map((l) => ({ aparelho: texto(l['aparelho']), motivo: texto(l['motivo']) as MotivoSemCobertura })),
      porSemCobertura: (aparelho, motivo) => ex('INSERT OR IGNORE INTO sinc_sem_cobertura (aparelho, motivo) VALUES (?, ?)', [aparelho, motivo]),
      versoes: async (doc) => (await q('SELECT * FROM sinc_versoes WHERE doc = ?', [doc])).map(versao),
      versao: async (doc, id) => {
        const l = await primeira('SELECT * FROM sinc_versoes WHERE doc = ? AND id = ?', [doc, id]);
        return l ? versao(l) : undefined;
      },
      porVersao: (v) =>
        ex('INSERT OR REPLACE INTO sinc_versoes (doc, id, quando, motivo, aparelho, tamanho, estado) VALUES (?, ?, ?, ?, ?, ?, ?)', [
          v.doc,
          v.id,
          v.quando,
          v.motivo,
          v.aparelho,
          v.tamanho,
          v.estado,
        ]),
      tirarVersao: (doc, id) => ex('DELETE FROM sinc_versoes WHERE doc = ? AND id = ?', [doc, id]),
      apagarDocumento: async (doc) => {
        for (const tabela of ['sinc_pedacos', 'sinc_registros', 'sinc_clientes', 'sinc_marcos', 'sinc_provas', 'sinc_versoes']) await ex(`DELETE FROM ${tabela} WHERE doc = ?`, [doc]);
        await ex('DELETE FROM sinc_infos WHERE id = ?', [doc]);
      },
    };
    return b.transacao(() => f(t));
  }

  fechar(): void {
    // o banco é de quem o abriu
  }
}
