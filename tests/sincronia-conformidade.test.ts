// SPDX-License-Identifier: MPL-2.0

/**
 * A CONFORMIDADE da sincronia (`npm run conformidade`, etapa X3):
 * 1. a BATERIA COMUM que todo armazém do `packages/sincronia` passa (memória, IndexedDB, SQL sobre o SQLite cifrado da
 *    casca). Um armazém novo (o do Motor desktop, X12) entra na lista `ADAPTADORES` e tem que passar igual;
 * 2. os casos congelados do envelope (`docs/protocolo/envelopes/envelopes.json`), que outra implementação também passa.
 */
import 'fake-indexeddb/auto';
import Database from 'better-sqlite3-multiple-ciphers';
import { readFileSync, writeFileSync } from 'node:fs';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { doBase64url, identidadeDaSemente, paraBase64url } from '../packages/identidade/src/index.ts';
import {
  abrirConteudo,
  clienteDe,
  ArmazemIndexedDB,
  ArmazemMemoria,
  ArmazemPelaPonte,
  ArmazemSQL,
  servirArmazemDeDocs,
  conferirEnvelope,
  lerConteudoDeBase,
  lerConteudoDeMudanca,
  lerConteudoDePresenca,
  lerEnvelope,
  montarConteudoDeBase,
  montarConteudoDeMudanca,
  montarConteudoDePresenca,
  montarEnvelope,
  Y,
  type Envelope,
  Memoria,
  type Armazem,
  type BancoSQL,
  type Registro,
  type ValorSQL,
} from '../packages/sincronia/src/index.ts';
import { chaveDeDocumento } from '../packages/identidade/src/index.ts';
import { Awareness, encodeAwarenessUpdate } from 'y-protocols/awareness';

// --- os adaptadores ------------------------------------------------------------------------------------------------

interface Adaptador {
  readonly nome: string;
  /** Abre o armazém `local`; abrir de novo o mesmo `local` = outra aba no mesmo armazém. */
  abrir(local: string): Promise<Armazem>;
  /** Os dados ficam depois de fechar? */
  readonly persiste: boolean;
}

const memorias = new Map<string, Memoria>();
const memoria = (local: string) => memorias.get(local) ?? (memorias.set(local, new Memoria()), memorias.get(local) as Memoria);

/** Um `BancoSQL` sobre o SQLite cifrado da casca (o `banco.ts` faz igual): uma conexão, uma transação por vez. */
function bancoSQLite(arquivo: string): BancoSQL {
  const db = new Database(arquivo);
  db.pragma(`cipher='sqlcipher'`);
  db.pragma('legacy=4');
  db.key(Buffer.from('senha dos testes', 'utf8'));
  db.pragma('journal_mode = WAL');
  const conv = (p: readonly ValorSQL[]) => p.map((v) => (v instanceof Uint8Array ? Buffer.from(v.buffer, v.byteOffset, v.byteLength) : v));
  let fila: Promise<unknown> = Promise.resolve();
  return {
    executar: async (sql, p = []) => void db.prepare(sql).run(...conv(p)),
    consultar: async (sql, p = []) => db.prepare(sql).all(...conv(p)) as Array<Record<string, ValorSQL>>,
    transacao: <T>(f: () => Promise<T>) => {
      const vez = fila.then(async () => {
        db.exec('BEGIN IMMEDIATE');
        try {
          const r = await f();
          db.exec('COMMIT');
          return r;
        } catch (e) {
          db.exec('ROLLBACK');
          throw e;
        }
      });
      fila = vez.catch(() => undefined);
      return vez;
    },
  };
}
const PASTA_SQL = mkdtempSync(join(tmpdir(), 'ekfrase-sincronia-'));
const bancos = new Map<string, BancoSQL>();
const banco = (local: string) => bancos.get(local) ?? (bancos.set(local, bancoSQLite(join(PASTA_SQL, `${local}.db`))), bancos.get(local) as BancoSQL);

export const ADAPTADORES: readonly Adaptador[] = [
  { nome: 'ArmazemMemoria', abrir: async (l) => new ArmazemMemoria(memoria(l)), persiste: true },
  { nome: 'ArmazemIndexedDB', abrir: (l) => ArmazemIndexedDB.abrir(l), persiste: true },
  // as abas do computador falam com o processo principal, que tem uma conexão só: dois armazéns sobre o mesmo banco
  { nome: 'ArmazemSQL (SQLite cifrado da casca)', abrir: (l) => ArmazemSQL.abrir(banco(l)), persiste: true },
  // X7-3: a página da casca fala com o `ArmazemSQL` do processo principal pela ponte (o IPC copia tudo pelo
  // "structured clone"; aqui o `structuredClone` faz o mesmo, nos dois sentidos)
  {
    nome: 'ArmazemPelaPonte (a página da casca)',
    abrir: async (l) => {
      const sql = await ArmazemSQL.abrir(banco(l));
      return new ArmazemPelaPonte({ chamar: async (m, a) => structuredClone(await servirArmazemDeDocs(sql, m, structuredClone(a))), fechar: () => undefined });
    },
    persiste: true,
  },
];

// --- ajudantes ------------------------------------------------------------------------------------------------------

let contador = 0;
const localNovo = () => `teste-${Date.now()}-${++contador}`;
const AP_A = 'a'.repeat(32);
const AP_B = 'b'.repeat(32);
const idDe = (aparelho: string, seq: number, variante = '') => `id-${aparelho.slice(0, 4)}-${seq}${variante}`;
/** Vínculos de mentira (o armazém não refaz a conta do cliente: quem refaz é o `Documento`). */
const vs = (aparelho: string, ...clientes: number[]) => clientes.map((cliente) => ({ cliente, aparelho, sessao: cliente.toString(16).padStart(16, '0') }));

function reg(doc: string, aparelho: string, seq: number, extra: Partial<Registro> = {}): Registro {
  return {
    doc,
    aparelho,
    seq,
    id: idDe(aparelho, seq),
    anterior: seq === 1 ? '' : idDe(aparelho, seq - 1),
    tipo: 'atualizacao',
    epoca: 0,
    bytes: new Uint8Array([seq, 1, 2, 3, 250]),
    vinculos: [],
    cobre: [],
    apoios: [],
    recebido: 1000 + seq,
    ...extra,
  };
}
const b = (...n: number[]) => new Uint8Array(n);
const seqs = (rs: readonly Registro[]) => rs.map((r) => `${r.aparelho.slice(0, 1)}${r.seq}`);

// --- 1. a bateria ---------------------------------------------------------------------------------------------------

for (const ad of ADAPTADORES) {
  describe(`armazém: ${ad.nome}`, { timeout: 60_000 }, () => {
    const abrir = async () => {
      const local = localNovo();
      return { a: await ad.abrir(local), local };
    };

    it('a ficha do documento: guardar, ler, listar; abrir com outra ficha troca', async () => {
      const { a } = await abrir();
      expect(await a.info('d1')).toBeNull();
      await a.guardarInfo({ id: 'd2', tipo: 'nota', esquema: 1, criado: 5 });
      await a.guardarInfo({ id: 'd1', tipo: 'cena', esquema: 3, criado: 7 });
      expect(await a.info('d1')).toEqual({ id: 'd1', tipo: 'cena', esquema: 3, criado: 7 });
      expect((await a.documentos()).map((d) => d.id)).toEqual(['d1', 'd2']);
    });

    it('os pedaços saem na ordem em que entraram, iguais byte a byte', async () => {
      const { a } = await abrir();
      await a.guardarPedaco('d', b(1));
      await a.guardarPedaco('outro', b(9));
      await a.guardarPedaco('d', b(2, 0, 255));
      const ps = await a.pedacos('d');
      expect(ps.map((p) => [...p.bytes])).toEqual([[1], [2, 0, 255]]);
      expect(ps[0]?.bytes).toBeInstanceOf(Uint8Array);
      expect(ps[0]!.n).toBeLessThan(ps[1]!.n);
    });

    it('juntar os pedaços troca só os dados; o que entrou depois fica; juntar de novo os mesmos não repete', async () => {
      const { a } = await abrir();
      await a.guardarPedaco('d', b(1));
      await a.guardarPedaco('d', b(2));
      const ns = (await a.pedacos('d')).map((p) => p.n);
      await a.guardarPedaco('d', b(3)); // outra aba gravou no meio
      await a.trocarPedacos('d', ns, b(1, 2));
      expect((await a.pedacos('d')).map((p) => [...p.bytes])).toEqual([[3], [1, 2]]);
      await a.trocarPedacos('d', ns, b(1, 2)); // a outra aba tenta juntar os mesmos
      expect((await a.pedacos('d')).map((p) => [...p.bytes])).toEqual([[3], [1, 2]]);
    });

    it('anexar: só o seguinte da cadeia, com o anterior certo; senão "fora-de-ordem" com o último', async () => {
      const { a } = await abrir();
      expect(await a.gravar(reg('d', AP_A, 2), null, 'anexar')).toEqual({ r: 'fora-de-ordem', ultimo: null });
      expect(await a.gravar(reg('d', AP_A, 1), b(1), 'anexar')).toEqual({ r: 'novo' });
      expect(await a.gravar(reg('d', AP_A, 1, { id: 'outro' }), b(1), 'anexar')).toEqual({ r: 'fora-de-ordem', ultimo: { aparelho: AP_A, seq: 1, id: idDe(AP_A, 1) } });
      expect((await a.gravar(reg('d', AP_A, 2, { anterior: 'errado' }), null, 'anexar')).r).toBe('fora-de-ordem');
      expect(await a.gravar(reg('d', AP_A, 2), b(2), 'anexar')).toEqual({ r: 'novo' });
      expect(await a.ultimo('d', AP_A)).toEqual({ aparelho: AP_A, seq: 2, id: idDe(AP_A, 2) });
      expect(await a.ultimo('d', AP_B)).toBeNull();
      expect((await a.pedacos('d')).map((p) => [...p.bytes])).toEqual([[1], [2]]);
    });

    it('receber: em qualquer ordem; o repetido não muda nada', async () => {
      const { a } = await abrir();
      for (const s of [3, 1, 2]) expect(await a.gravar(reg('d', AP_B, s), b(s), 'receber')).toEqual({ r: 'novo' });
      expect(await a.gravar(reg('d', AP_B, 2), b(2), 'receber')).toEqual({ r: 'repetido' });
      expect(seqs(await a.registros('d'))).toEqual(['b1', 'b2', 'b3']);
      expect((await a.pedacos('d')).length).toBe(3);
    });

    it('receber: o que contradiz a cadeia guardada é "bifurcacao" e não entra', async () => {
      const { a } = await abrir();
      await a.gravar(reg('d', AP_B, 1), b(1), 'receber');
      await a.gravar(reg('d', AP_B, 3), b(3), 'receber');
      // o mesmo lugar com outro conteúdo
      expect(await a.gravar(reg('d', AP_B, 1, { id: 'outro-1' }), b(9), 'receber')).toEqual({ r: 'bifurcacao' });
      // o 2 que não aponta para o 1 guardado
      expect(await a.gravar(reg('d', AP_B, 2, { anterior: 'outro-1' }), b(9), 'receber')).toEqual({ r: 'bifurcacao' });
      // o 2 que o 3 guardado não reconhece
      expect(await a.gravar(reg('d', AP_B, 2, { id: 'outro-2' }), b(9), 'receber')).toEqual({ r: 'bifurcacao' });
      expect(seqs(await a.registros('d'))).toEqual(['b1', 'b3']);
      expect((await a.pedacos('d')).map((p) => [...p.bytes])).toEqual([[1], [3]]);
      expect(await a.gravar(reg('d', AP_B, 2), b(2), 'receber')).toEqual({ r: 'novo' });
    });

    it('cada clientID do Yjs é de um aparelho só: o de outro recusa o envelope inteiro (nada fica gravado)', async () => {
      const { a } = await abrir();
      expect((await a.gravar(reg('d', AP_A, 1, { vinculos: vs(AP_A, 10, 11) }), b(1), 'anexar')).r).toBe('novo');
      expect(await a.gravar(reg('d', AP_B, 1, { vinculos: vs(AP_B, 12, 11) }), b(2), 'receber')).toEqual({ r: 'cliente-alheio', cliente: 11 });
      expect(seqs(await a.registros('d'))).toEqual(['a1']);
      expect((await a.pedacos('d')).length).toBe(1);
      expect((await a.clientes('d')).map((v) => [v.cliente, v.aparelho])).toEqual([[10, AP_A], [11, AP_A]]);
      // o mesmo cliente em outro documento é outra história
      expect((await a.gravar(reg('outro', AP_B, 1, { vinculos: vs(AP_B, 11) }), null, 'receber')).r).toBe('novo');
    });

    it('os envelopes voltam iguais (bytes, clientes, cobre), por aparelho e seq; filtro por aparelho e "depois de"', async () => {
      const { a } = await abrir();
      const base = reg('d', AP_A, 2, { tipo: 'base', cobre: [{ aparelho: AP_B, seq: 2, id: idDe(AP_B, 2) }], bytes: b(0, 255, 7) });
      await a.gravar(reg('d', AP_B, 1, { vinculos: vs(AP_B, 5) }), null, 'receber');
      await a.gravar(reg('d', AP_A, 1), null, 'anexar');
      await a.gravar(base, null, 'anexar');
      await a.gravar(reg('d', AP_B, 2), null, 'receber');
      const todos = await a.registros('d');
      expect(seqs(todos)).toEqual(['a1', 'a2', 'b1', 'b2']);
      expect(todos[1]).toEqual(base);
      expect(todos[1]?.bytes).toBeInstanceOf(Uint8Array);
      expect(todos[2]?.vinculos).toEqual(vs(AP_B, 5));
      expect(seqs(await a.registros('d', { aparelho: AP_B, depoisDe: 1 }))).toEqual(['b2']);
      expect(await a.ultimos('d')).toEqual([
        { aparelho: AP_A, seq: 2, id: idDe(AP_A, 2) },
        { aparelho: AP_B, seq: 2, id: idDe(AP_B, 2) },
      ]);
    });

    it('a fronteira anda só sem buraco (contando o que a base cobre); o resto são lacunas', async () => {
      const { a } = await abrir();
      for (const s of [1, 2, 5, 7]) await a.gravar(reg('d', AP_B, s), b(s), 'receber');
      let r = await a.retrato('d');
      expect(r.fronteira).toEqual([{ aparelho: AP_B, seq: 2, id: idDe(AP_B, 2) }]);
      expect(r.pedacos.length).toBe(4);
      expect(await a.lacunas('d')).toEqual([
        { aparelho: AP_B, de: 3, ate: 4 },
        { aparelho: AP_B, de: 6, ate: 6 },
      ]);
      // uma base de A cobre B até o 4 (e C, que nunca mandou nada aqui, até o 9)
      const AP_C = 'c'.repeat(32);
      await a.gravar(reg('d', AP_A, 1, { tipo: 'base', cobre: [{ aparelho: AP_B, seq: 4, id: idDe(AP_B, 4) }, { aparelho: AP_C, seq: 9, id: idDe(AP_C, 9) }] }), b(0), 'receber');
      r = await a.retrato('d');
      expect(r.fronteira).toEqual([
        { aparelho: AP_A, seq: 1, id: idDe(AP_A, 1) },
        { aparelho: AP_B, seq: 5, id: idDe(AP_B, 5) },
        { aparelho: AP_C, seq: 9, id: idDe(AP_C, 9) },
      ]);
      expect(await a.lacunas('d')).toEqual([{ aparelho: AP_B, de: 6, ate: 6 }]);
    });

    it('as versões: as mais antigas saem passando do máximo; a versão volta com o estado', async () => {
      const { a } = await abrir();
      for (let i = 1; i <= 5; i++) await a.guardarVersao({ doc: 'd', id: `v${i}`, quando: i * 10, motivo: 'tempo', aparelho: AP_A, tamanho: 1, estado: b(i) }, 3);
      const vs = await a.versoes('d');
      expect(vs.map((v) => v.id)).toEqual(['v3', 'v4', 'v5']);
      expect('estado' in (vs[0] as object)).toBe(false);
      expect([...((await a.versao('d', 'v4'))?.estado ?? [])]).toEqual([4]);
      await a.apagarVersao('d', 'v4');
      expect((await a.versoes('d')).map((v) => v.id)).toEqual(['v3', 'v5']);
      expect(await a.versao('d', 'v4')).toBeNull();
    });

    it('apagar um documento leva tudo dele e deixa os outros', async () => {
      const { a } = await abrir();
      for (const doc of ['d', 'e']) {
        await a.guardarInfo({ id: doc, tipo: 'nota', esquema: 1, criado: 1 });
        await a.gravar(reg(doc, AP_A, 1, { vinculos: vs(AP_A, 3) }), b(1), 'anexar');
        await a.guardarVersao({ doc, id: 'v', quando: 1, motivo: 'manual', aparelho: AP_A, tamanho: 1, estado: b(1) }, 50);
      }
      await a.apagarDocumento('d');
      expect(await a.info('d')).toBeNull();
      expect(await a.pedacos('d')).toEqual([]);
      expect(await a.registros('d')).toEqual([]);
      expect(await a.clientes('d')).toEqual([]);
      expect(await a.versoes('d')).toEqual([]);
      expect((await a.registros('e')).length).toBe(1);
      expect((await a.pedacos('e')).length).toBe(1);
      expect((await a.versoes('e')).length).toBe(1);
    });

    it.runIf(ad.persiste)('fecha e abre de novo: está tudo lá', async () => {
      const { a, local } = await abrir();
      await a.guardarInfo({ id: 'd', tipo: 'nota', esquema: 1, criado: 1 });
      await a.gravar(reg('d', AP_A, 1, { vinculos: vs(AP_A, 4) }), b(7), 'anexar');
      a.fechar();
      const de = await ad.abrir(local);
      expect((await de.info('d'))?.tipo).toBe('nota');
      expect(seqs(await de.registros('d'))).toEqual(['a1']);
      expect((await de.pedacos('d')).map((p) => [...p.bytes])).toEqual([[7]]);
      expect(await de.clientes('d')).toEqual(vs(AP_A, 4));
    });

    // --- X4c-3 (R2e A4 e M7): as provas, os marcos das bases e a cobertura que cai ---

    it('duas histórias do mesmo aparelho: a segunda fica de fora, a prova fica guardada e as bases dele deixam de cobrir', async () => {
      const { a } = await abrir();
      await a.gravar(reg('d', AP_B, 1), b(1), 'receber');
      await a.gravar(reg('d', AP_A, 1, { tipo: 'base', cobre: [{ aparelho: AP_B, seq: 3, id: idDe(AP_B, 3) }] }), b(0), 'receber');
      expect((await a.retrato('d')).fronteira).toContainEqual({ aparelho: AP_B, seq: 3, id: idDe(AP_B, 3) });
      // A assina outra coisa no lugar 1 dela: bifurcação
      expect((await a.gravar(reg('d', AP_A, 1, { id: 'outro', bytes: b(9) }), b(9), 'receber')).r).toBe('bifurcacao');
      const [p] = await a.provas('d');
      expect(p).toMatchObject({ doc: 'd', aparelho: AP_A, tipo: 'bifurcacao', base: '' });
      expect([...(p?.b ?? [])]).toEqual([9]);
      expect(await a.semCobertura()).toEqual([{ aparelho: AP_A, motivo: 'bifurcacao' }]);
      // a base de A não cobre mais: B volta a ter lacuna
      expect((await a.retrato('d')).fronteira).toContainEqual({ aparelho: AP_B, seq: 1, id: idDe(AP_B, 1) });
      // uma prova por aparelho e tipo (não enche o armazém)
      await a.gravar(reg('d', AP_A, 1, { id: 'mais-um', bytes: b(8) }), b(8), 'receber');
      expect((await a.provas('d')).length).toBe(1);
    });

    it('a base cujo marco contradiz um envelope guardado não entra (e a prova fica contra quem a fez)', async () => {
      const { a } = await abrir();
      await a.gravar(reg('d', AP_B, 2), b(2), 'receber');
      const mentira = reg('d', AP_A, 1, { tipo: 'base', cobre: [{ aparelho: AP_B, seq: 2, id: 'id-de-mentira' }] });
      expect((await a.gravar(mentira, b(0), 'receber')).r).toBe('bifurcacao');
      expect((await a.provas('d')).map((p) => [p.aparelho, p.tipo, p.base])).toEqual([[AP_A, 'base', mentira.id]]);
      // pelo `anterior` do seguinte também
      const outra = reg('d', AP_A, 1, { id: 'b2', tipo: 'base', cobre: [{ aparelho: AP_B, seq: 1, id: 'nao-e-o-anterior' }] });
      expect((await a.gravar(outra, b(0), 'receber')).r).toBe('bifurcacao');
      expect(seqs(await a.registros('d'))).toEqual(['b2']);
    });

    it('o envelope verdadeiro que contradiz o marco de uma base guardada entra, e a base mentiu: a cobertura dela sai', async () => {
      const { a } = await abrir();
      const base = reg('d', AP_A, 1, { tipo: 'base', cobre: [{ aparelho: AP_B, seq: 4, id: 'id-inventado' }] });
      await a.gravar(base, b(0), 'receber');
      expect(await a.lacunas('d')).toEqual([]);
      expect((await a.gravar(reg('d', AP_B, 5), b(5), 'receber')).r).toBe('novo');
      expect((await a.provas('d')).map((p) => [p.aparelho, p.tipo, p.base])).toEqual([[AP_A, 'base', base.id]]);
      expect(await a.lacunas('d')).toEqual([{ aparelho: AP_B, de: 1, ate: 4 }]);
      // só aquela base: o aparelho que a fez não fica sem cobertura por isso
      expect(await a.semCobertura()).toEqual([]);
    });

    it('as bases de um aparelho sem cobertura (revogado) não contam; a que se apoiou numa base que caiu perde o que veio de lá', async () => {
      const { a } = await abrir();
      const AP_C = 'c'.repeat(32);
      const deA = reg('d', AP_A, 1, { tipo: 'base', cobre: [{ aparelho: AP_B, seq: 3, id: idDe(AP_B, 3) }] });
      await a.gravar(deA, b(0), 'receber');
      // C copia a cobertura de A (e cobre a si mesma)
      const deC = reg('d', AP_C, 2, { tipo: 'base', apoios: [deA.id], cobre: [{ aparelho: AP_B, seq: 3, id: idDe(AP_B, 3) }, { aparelho: AP_C, seq: 1, id: idDe(AP_C, 1) }] });
      await a.gravar(deC, b(0), 'receber');
      expect((await a.retrato('d')).apoios).toEqual([deA.id, deC.id].sort());
      expect((await a.lacunas('d')).filter((l) => l.aparelho === AP_B)).toEqual([]);
      await a.tirarCobertura(AP_A, 'revogado');
      // B sai da fronteira (a base de C só sabia de B pela de A: volta a ser pedido); o marco de C sobre ela mesma continua
      expect(await a.lacunas('d')).toEqual([]);
      const r = await a.retrato('d');
      expect(r.fronteira.find((m) => m.aparelho === AP_B)).toBeUndefined();
      expect(r.fronteira).toContainEqual({ aparelho: AP_C, seq: 2, id: deC.id });
      expect(r.apoios).toEqual([deC.id]);
      expect(await a.semCobertura()).toEqual([{ aparelho: AP_A, motivo: 'revogado' }]);
    });

    it('vincular (a presença assinada): o cliente fica guardado, e o de outro aparelho é cliente-alheio', async () => {
      const { a } = await abrir();
      expect(await a.vincular('d', vs(AP_A, 7))).toEqual({ r: 'novo' });
      expect(await a.vincular('d', vs(AP_A, 7))).toEqual({ r: 'repetido' });
      expect(await a.vincular('d', vs(AP_B, 7))).toEqual({ r: 'cliente-alheio', cliente: 7 });
      expect(await a.gravar(reg('d', AP_B, 1, { vinculos: vs(AP_B, 7) }), b(1), 'receber')).toEqual({ r: 'cliente-alheio', cliente: 7 });
      await a.apagarDocumento('d');
      expect(await a.clientes('d')).toEqual([]);
      expect(await a.provas('d')).toEqual([]);
    });

    // --- AP-1 (docs/protocolo/ciclo/): a ficha do ciclo, a limpeza e o toco ---

    const doCiclo = (doc: string, aparelho: string, seq: number, tipo: 'fim' | 'volta' | 'ciente', extra: Partial<Registro> = {}) => reg(doc, aparelho, seq, { tipo, ...extra });

    it('a ficha do ciclo nasce com o primeiro envelope dele; as notas se juntam; guardar a ficha do app não a apaga', async () => {
      const { a } = await abrir();
      const ficha = { id: 'd', tipo: 'nota', esquema: 1, criado: 5 };
      await a.guardarInfo(ficha);
      await a.anotarCiclo('nao-existe', { limpo: true });
      expect(await a.info('nao-existe')).toBeNull();
      await a.gravar(reg('d', AP_A, 1), b(1), 'anexar');
      expect(await a.info('d')).toEqual(ficha);
      await a.gravar(doCiclo('d', AP_A, 2, 'fim', { cobre: [{ aparelho: AP_A, seq: 1, id: '' }] }), null, 'anexar');
      expect(await a.info('d')).toEqual({ ...ficha, ciclo: {} });
      await a.anotarCiclo('d', { espaco: 'e', definitivo: 'f1', tratados: { x: 1 } });
      await a.anotarCiclo('d', { definitivo: 'f2', tratados: { y: 2 }, recusado: 'perguntar' });
      await a.anotarCiclo('d', { definitivo: 'f1' });
      await a.guardarInfo({ ...ficha, esquema: 2 });
      expect(await a.info('d')).toEqual({ ...ficha, esquema: 2, ciclo: { espaco: 'e', definitivos: ['f1', 'f2'], tratados: { x: 1, y: 2 }, recusado: 'perguntar' } });
      expect((await a.documentos()).map((i) => i.ciclo?.espaco)).toEqual(['e']);
    });

    it('limpar tira o conteúdo e deixa o ciclo; a cadeia deste aparelho continua do mesmo número', async () => {
      const { a } = await abrir();
      await a.guardarInfo({ id: 'd', tipo: 'nota', esquema: 1, criado: 5 });
      await a.gravar(reg('d', AP_A, 1, { vinculos: vs(AP_A, 9) }), b(1), 'anexar');
      await a.gravar(reg('d', AP_A, 2), b(2), 'anexar');
      await a.gravar(reg('d', AP_B, 1), b(3), 'receber');
      await a.gravar(doCiclo('d', AP_B, 2, 'fim', { cobre: [{ aparelho: AP_A, seq: 2, id: '' }] }), null, 'receber');
      await a.guardarVersao({ doc: 'd', id: 'v', quando: 1, motivo: 'manual', aparelho: AP_A, tamanho: 1, estado: b(1) }, 50);
      await a.limparConteudo('d');
      expect([await a.pedacos('d'), await a.versoes('d'), await a.clientes('d')]).toEqual([[], [], []]);
      expect((await a.registros('d')).map((r) => [r.aparelho, r.seq, r.tipo])).toEqual([[AP_B, 2, 'fim']]);
      expect((await a.info('d'))?.ciclo?.limpo).toBe(true);
      // o que já passou por aqui não é pedido de novo
      expect(await a.lacunas('d')).toEqual([]);
      expect((await a.retrato('d')).fronteira.map((m) => [m.aparelho, m.seq])).toEqual([[AP_A, 2], [AP_B, 2]]);
      expect(await a.ultimo('d', AP_A)).toEqual({ aparelho: AP_A, seq: 2, id: idDe(AP_A, 2) });
      expect((await a.gravar(reg('d', AP_A, 2, { id: 'x' }), b(0), 'anexar')).r).toBe('fora-de-ordem');
      expect((await a.gravar(doCiclo('d', AP_A, 3, 'ciente'), null, 'anexar')).r).toBe('novo');
      // limpar de novo não muda nada
      await a.limparConteudo('d');
      expect((await a.registros('d')).map((r) => r.tipo)).toEqual(['ciente', 'fim']);
    });

    it('o documento que voltou pede tudo o que a limpeza tirou, também o toco, e o verdadeiro entra no lugar dele', async () => {
      const { a } = await abrir();
      await a.guardarInfo({ id: 'd', tipo: 'nota', esquema: 1, criado: 5 });
      for (const n of [1, 2, 3]) await a.gravar(reg('d', AP_A, n), b(n), 'anexar');
      await a.gravar(reg('d', AP_B, 1), b(9), 'receber');
      await a.limparConteudo('d');
      await a.anotarCiclo('d', { limpo: false });
      expect(await a.lacunas('d')).toEqual([{ aparelho: AP_A, de: 1, ate: 3 }, { aparelho: AP_B, de: 1, ate: 1 }]);
      expect((await a.retrato('d')).fronteira).toEqual([]);
      // outra história no lugar do toco não entra (e ele não prova nada: os bytes dele já saíram)
      expect((await a.gravar(reg('d', AP_A, 3, { id: 'outro' }), b(0), 'receber')).r).toBe('bifurcacao');
      expect(await a.provas()).toEqual([]);
      for (const n of [3, 1, 2]) expect((await a.gravar(reg('d', AP_A, n), b(n), 'receber')).r).toBe('novo');
      expect((await a.gravar(reg('d', AP_A, 3), b(3), 'receber')).r).toBe('repetido');
      expect((await a.gravar(reg('d', AP_B, 1), b(9), 'receber')).r).toBe('novo');
      expect([await a.lacunas('d'), seqs(await a.registros('d'))]).toEqual([[], ['a1', 'a2', 'a3', 'b1']]);
      expect((await a.gravar(reg('d', AP_A, 4), b(4), 'anexar')).r).toBe('novo');
    });

    // --- X13-6 (docs/protocolo/membros/ §8): o que passa do marco de quem saiu ---

    it('descartar tira de um aparelho o que passa do número, e só dele; o que saiu pode voltar', async () => {
      const { a } = await abrir();
      await a.guardarInfo({ id: 'd', tipo: 'nota', esquema: 1, criado: 5 });
      for (const n of [1, 2, 3]) await a.gravar(reg('d', AP_B, n), b(n), 'receber');
      await a.gravar(reg('d', AP_A, 1), b(9), 'anexar');
      await a.gravar(reg('outro', AP_B, 1), b(7), 'receber');
      await a.descartar('d', AP_B, 1);
      expect([seqs(await a.registros('d')), seqs(await a.registros('outro'))]).toEqual([['a1', 'b1'], ['b1']]);
      expect(await a.ultimo('d', AP_B)).toEqual({ aparelho: AP_B, seq: 1, id: idDe(AP_B, 1) });
      expect((await a.retrato('d')).fronteira.map((m) => [m.aparelho, m.seq])).toEqual([[AP_A, 1], [AP_B, 1]]);
      expect(await a.lacunas('d')).toEqual([]);
      // quem chama cuida do estado: os pedaços ficam como estavam
      expect((await a.pedacos('d')).length).toBe(4);
      // sem nada depois do número, nada muda
      await a.descartar('d', AP_B, 1);
      expect(seqs(await a.registros('d'))).toEqual(['a1', 'b1']);
      // a pessoa voltou para a lista: o mesmo envelope entra de novo
      expect((await a.gravar(reg('d', AP_B, 2), b(2), 'receber')).r).toBe('novo');
      // e com 0 sai a cadeia inteira dela
      await a.descartar('d', AP_B, 0);
      expect([seqs(await a.registros('d')), await a.ultimo('d', AP_B)]).toEqual([['a1'], null]);
    });

    it('descartar o único fim de um documento já limpo faz o conteúdo ser pedido de novo; com outro fim, não', async () => {
      const { a } = await abrir();
      for (const doc of ['um', 'dois']) {
        await a.guardarInfo({ id: doc, tipo: 'nota', esquema: 1, criado: 5 });
        await a.gravar(reg(doc, AP_A, 1), b(1), 'anexar');
        await a.gravar(reg(doc, AP_A, 2), b(2), 'anexar');
        await a.gravar(doCiclo(doc, AP_B, 1, 'fim', { cobre: [{ aparelho: AP_A, seq: 2, id: '' }] }), null, 'receber');
      }
      await a.gravar(doCiclo('dois', AP_A, 3, 'fim', { cobre: [{ aparelho: AP_A, seq: 2, id: '' }] }), null, 'anexar');
      for (const doc of ['um', 'dois']) {
        await a.limparConteudo(doc);
        expect(await a.lacunas(doc)).toEqual([]);
        await a.descartar(doc, AP_B, 0);
      }
      expect((await a.info('um'))?.ciclo?.limpo).toBe(false);
      expect(await a.lacunas('um')).toEqual([{ aparelho: AP_A, de: 1, ate: 2 }]);
      expect((await a.info('dois'))?.ciclo?.limpo).toBe(true);
      expect(await a.lacunas('dois')).toEqual([]);
    });

    it('duas abas no mesmo armazém anexando juntas: a cadeia sai inteira, sem número repetido nem buraco', async () => {
      const { a, local } = await abrir();
      const outra = await ad.abrir(local);
      const anexarAte = async (arm: Armazem, aba: string, vezes: number) => {
        for (let i = 0; i < vezes; i++) {
          for (;;) {
            const u = await arm.ultimo('d', AP_A);
            const seq = (u?.seq ?? 0) + 1;
            const r = await arm.gravar(reg('d', AP_A, seq, { id: `${aba}-${seq}`, anterior: u?.id ?? '' }), b(seq), 'anexar');
            if (r.r === 'novo') break;
            expect(r.r).toBe('fora-de-ordem');
          }
        }
      };
      await Promise.all([anexarAte(a, 'x', 15), anexarAte(outra, 'y', 15)]);
      const cadeia = await a.registros('d', { aparelho: AP_A });
      expect(cadeia.map((r) => r.seq)).toEqual(Array.from({ length: 30 }, (_, i) => i + 1));
      for (let i = 1; i < cadeia.length; i++) expect(cadeia[i]?.anterior).toBe(cadeia[i - 1]?.id);
      expect(new Set(cadeia.map((r) => r.id.slice(0, 1)))).toEqual(new Set(['x', 'y']));
      expect((await outra.pedacos('d')).length).toBe(30);
    });
  });
}

describe('ArmazemSQL: o banco de antes da AP-1', () => {
  it('ganha a coluna do ciclo ao abrir, sem perder a ficha', async () => {
    const local = localNovo();
    const b0 = banco(local);
    await b0.executar('CREATE TABLE sinc_infos (id TEXT PRIMARY KEY, tipo TEXT NOT NULL, esquema INTEGER NOT NULL, criado INTEGER NOT NULL)');
    await b0.executar("INSERT INTO sinc_infos (id, tipo, esquema, criado) VALUES ('d', 'nota', 1, 7)");
    const a = await ArmazemSQL.abrir(b0);
    expect(await a.info('d')).toEqual({ id: 'd', tipo: 'nota', esquema: 1, criado: 7 });
    await a.anotarCiclo('d', { limpo: true });
    // abrir de novo não tenta criar a coluna outra vez
    expect((await (await ArmazemSQL.abrir(b0)).info('d'))?.ciclo).toEqual({ limpo: true });
  });
});

// --- 2. os casos congelados do envelope ------------------------------------------------------------------------------

interface CasoDeBase {
  cobre: Array<{ aparelho: string; seq: number; id: string }>;
  apoios: string[];
  vinculos: Array<{ cliente: number; aparelho: string; sessao: string }>;
  estado: string;
}
interface CasosDoEnvelope {
  sobre: string;
  aparelho: { semente: string; endereco: string };
  chave: { doc: string; epoca: number; chave: string };
  /** A conta do cliente do Yjs (§2.1): a sessão dos casos e o `clientID` que ela dá. */
  cliente: { sessao: string; cliente: number };
  casos: Array<{ nome: string; envelope: string; id: string; tipo: string; seq: number; anterior: string; conteudo?: string; sessoes?: string[]; mudanca?: string; aviso?: string; base?: CasoDeBase }>;
  recusados: Array<{ nome: string; envelope: string; erro: 'formato' | 'assinatura' | 'decifrar' }>;
}

const ARQUIVO_DOS_CASOS = new URL('../docs/protocolo/envelopes/envelopes.json', import.meta.url);

/**
 * Os casos de novo (só com `EKFRASE_GERAR_CASOS=1`, quando o formato muda de propósito): o mesmo aparelho, a mesma chave
 * e as mesmas recusas (que não dependem do conteúdo); o nonce é sorteado, então os bytes mudam a cada vez.
 */
function gerarCasos(antes: CasosDoEnvelope): CasosDoEnvelope {
  const hex = (h: string) => Uint8Array.from(h.match(/../g) ?? [], (x) => parseInt(x, 16));
  const ap = identidadeDaSemente(hex(antes.aparelho.semente));
  const chave = chaveDeDocumento(antes.chave.doc, antes.chave.epoca, hex(antes.chave.chave));
  const sessao = '0011223344556677';
  const y = new Y.Doc();
  y.clientID = clienteDe(ap.endereco, antes.chave.doc, sessao);
  const mudancas: Uint8Array[] = [];
  y.on('update', (u: Uint8Array) => mudancas.push(u));
  y.getText('texto').insert(0, 'Era uma vez');
  y.getText('texto').insert(11, ' um castelo, '.repeat(20));
  const base = { aparelho: ap.endereco, doc: antes.chave.doc, epoca: antes.chave.epoca, chave, identidade: ap };
  const e1 = montarEnvelope({ ...base, tipo: 'atualizacao', seq: 1, anterior: '', conteudo: montarConteudoDeMudanca([sessao], mudancas[0] as Uint8Array) });
  const e2 = montarEnvelope({ ...base, tipo: 'atualizacao', seq: 2, anterior: e1.id, conteudo: montarConteudoDeMudanca([sessao], mudancas[1] as Uint8Array) });
  const estado = Y.encodeStateAsUpdate(y);
  const cobre = [{ aparelho: ap.endereco, seq: 2, id: e2.id }];
  const e3 = montarEnvelope({ ...base, tipo: 'base', seq: 3, anterior: e2.id, conteudo: montarConteudoDeBase({ cobre, apoios: [], vinculos: [{ aparelho: ap.endereco, sessao }], estado }) });
  const presenca = new Awareness(y);
  presenca.setLocalState({ nome: 'Ana', cor: '#a0522d' });
  const aviso = encodeAwarenessUpdate(presenca, [y.clientID]);
  presenca.destroy();
  const e4 = montarEnvelope({ ...base, tipo: 'presenca', seq: 0, anterior: '', conteudo: montarConteudoDePresenca(sessao, aviso) });
  const caso = (nome: string, e: Envelope) => ({ nome, envelope: paraBase64url(e.bytes), id: e.id, tipo: e.tipo, seq: e.seq, anterior: e.anterior });
  return {
    ...antes,
    cliente: { sessao, cliente: y.clientID },
    casos: [
      { ...caso('a primeira atualização (seq 1, sem anterior; conteúdo cru)', e1), sessoes: [sessao], mudanca: paraBase64url(mudancas[0] as Uint8Array) },
      { ...caso('a segunda atualização (seq 2, anterior = id da 1; conteúdo comprimido)', e2), sessoes: [sessao], mudanca: paraBase64url(mudancas[1] as Uint8Array) },
      { ...caso('uma base (seq 3), que cobre o próprio aparelho até o 2', e3), base: { cobre, apoios: [], vinculos: [{ cliente: y.clientID, aparelho: ap.endereco, sessao }], estado: paraBase64url(estado) } },
      { ...caso('a presença (seq 0, fora da cadeia), com a sessão', e4), sessoes: [sessao], aviso: paraBase64url(aviso) },
    ],
  };
}

describe('os casos congelados do envelope (docs/protocolo/envelopes/envelopes.json)', () => {
  let casos = JSON.parse(readFileSync(ARQUIVO_DOS_CASOS, 'utf8')) as CasosDoEnvelope;
  if (process.env['EKFRASE_GERAR_CASOS'] === '1') {
    casos = gerarCasos(casos);
    writeFileSync(ARQUIVO_DOS_CASOS, `${JSON.stringify(casos, null, 2)}\n`);
  }
  const hex = (h: string) => Uint8Array.from(h.match(/../g) ?? [], (x) => parseInt(x, 16));
  const id = identidadeDaSemente(hex(casos.aparelho.semente));
  const chave = chaveDeDocumento(casos.chave.doc, casos.chave.epoca, hex(casos.chave.chave));
  const bytes = (t: string) => doBase64url(t) as Uint8Array;

  it('o aparelho dos casos é o que a semente diz; o cliente é o que a sessão calcula', () => {
    expect(id.endereco).toBe(casos.aparelho.endereco);
    expect(clienteDe(casos.aparelho.endereco, casos.chave.doc, casos.cliente.sessao)).toBe(casos.cliente.cliente);
  });

  for (const c of casos.casos) {
    it(`lê, confere e abre: ${c.nome}`, () => {
      const e = lerEnvelope(bytes(c.envelope));
      expect(e).not.toBeNull();
      expect({ id: e!.id, tipo: e!.tipo, seq: e!.seq, anterior: e!.anterior, doc: e!.doc, epoca: e!.epoca, aparelho: e!.aparelho }).toEqual({
        id: c.id,
        tipo: c.tipo,
        seq: c.seq,
        anterior: c.anterior,
        doc: casos.chave.doc,
        epoca: casos.chave.epoca,
        aparelho: casos.aparelho.endereco,
      });
      expect(conferirEnvelope(e!, id.publicas.assinar)).toBe(true);
      const aberto = abrirConteudo(e!, chave);
      expect(aberto).not.toBeNull();
      if (c.tipo === 'atualizacao') {
        const m = lerConteudoDeMudanca(aberto!);
        expect(m?.sessoes).toEqual(c.sessoes);
        expect(paraBase64url(m!.mudanca)).toBe(c.mudanca);
        expect([...Y.parseUpdateMeta(m!.mudanca).from.keys()]).toEqual([casos.cliente.cliente]);
      }
      if (c.tipo === 'presenca') {
        const p = lerConteudoDePresenca(aberto!);
        expect([p?.sessao]).toEqual(c.sessoes);
        expect(paraBase64url(p!.aviso)).toBe(c.aviso);
      }
      if (c.base) {
        const base = lerConteudoDeBase(aberto!, casos.chave.doc);
        expect(base?.cobre).toEqual(c.base.cobre);
        expect(base?.apoios).toEqual(c.base.apoios);
        expect(base?.vinculos).toEqual(c.base.vinculos);
        expect(paraBase64url(base!.estado)).toBe(c.base.estado);
      }
    });
  }

  for (const c of casos.recusados) {
    it(`recusa: ${c.nome} (${c.erro})`, () => {
      const e = lerEnvelope(bytes(c.envelope));
      if (c.erro === 'formato') return void expect(e).toBeNull();
      expect(e).not.toBeNull();
      if (c.erro === 'assinatura') return void expect(conferirEnvelope(e!, id.publicas.assinar)).toBe(false);
      expect(conferirEnvelope(e!, id.publicas.assinar)).toBe(true);
      expect(abrirConteudo(e!, chave)).toBeNull();
    });
  }
});
