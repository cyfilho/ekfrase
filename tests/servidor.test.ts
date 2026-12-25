// SPDX-License-Identifier: MPL-2.0
/**
 * O Servidor Ekfrase (`sistema/servidor`, X13): a bateria comum com a ponte e o que só ele tem (o código do servidor, o
 * banco num arquivo, as sessões na memória). Não precisa de PHP nem de MariaDB.
 */
import { mkdtempSync, rmSync, statSync } from 'node:fs';
import { request } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { VERSAO_PROTOCOLO as PROTOCOLO_DO_APP } from '../packages/writer-nucleo/src/transporte.ts';
import { Banco, BancoMaisNovo } from '../sistema/servidor/src/banco.ts';
import { criarServidor, VERSAO, VERSAO_PROTOCOLO, type Servidor } from '../sistema/servidor/src/index.ts';
import { MIGRACOES } from '../sistema/servidor/src/migracoes.ts';
import { Sessoes } from '../sistema/servidor/src/sessao.ts';
import pacote from '../sistema/servidor/package.json' with { type: 'json' };
import { Cliente, fazerChaves } from './apoio-protocolo.ts';
import { bateriaDaConta } from './bateria-conta.ts';
import { sqlNoServidor } from './sql-do-servidor.ts';

const pasta = mkdtempSync(join(tmpdir(), 'ekfrase-servidor-'));
afterAll(() => rmSync(pasta, { recursive: true, force: true }));

let contador = 0;
const novoArquivo = () => join(pasta, `banco-${++contador}`, 'ekfrase.db');

async function ligar(arquivo: string, sessoes?: Sessoes): Promise<{ s: Servidor; raiz: string; erros: unknown[] }> {
  const erros: unknown[] = [];
  const s = criarServidor({ arquivo, nome: 'Servidor de teste', aoErrar: (e) => erros.push(e), ...(sessoes ? { sessoes } : {}) });
  const { endereco, porta } = await s.ligar(0);
  return { s, raiz: `http://${endereco}:${porta}/api/v1/`, erros };
}

describe('Servidor Ekfrase (protocolo v1)', { timeout: 30_000 }, () => {
  const arquivo = novoArquivo();
  let aqui: Awaited<ReturnType<typeof ligar>>;
  beforeAll(async () => {
    aqui = await ligar(arquivo);
  });
  afterAll(async () => {
    await aqui.s.desligar();
    expect(aqui.erros).toEqual([]); // nenhuma resposta da bateria veio de um erro inesperado
  });
  bateriaDaConta(() => ({ raiz: aqui.raiz, criar: { codigo: aqui.s.codigo() }, sql: (q) => sqlNoServidor(arquivo, q) }));
});

describe('o que só o Servidor Ekfrase tem', { timeout: 30_000 }, () => {
  const abertos: Servidor[] = [];
  const abrir = async (arquivo = novoArquivo(), sessoes?: Sessoes) => {
    const r = await ligar(arquivo, sessoes);
    abertos.push(r.s);
    return { ...r, arquivo };
  };
  afterEach(async () => {
    for (const s of abertos.splice(0)) await s.desligar();
  });
  const novo = async (raiz: string) => {
    const c = new Cliente(raiz);
    await c.pedir('GET', 'conta/eu');
    return c;
  };
  const criar = async (c: Cliente, codigo: unknown, email = 'ana@exemplo.local') =>
    c.pedir('POST', 'conta/criar', { nome: 'Ana', email, codigo, chaves: (await fazerChaves(c.desafio, 'uma senha')).chaves });

  it('fala a versão do protocolo que o app espera, e diz a versão do pacote', async () => {
    expect(VERSAO_PROTOCOLO).toBe(PROTOCOLO_DO_APP);
    expect(VERSAO).toBe(pacote.version);
    const { raiz } = await abrir();
    const r = (await (await fetch(`${raiz}escrita/servidor`)).json()) as unknown;
    // sem documentos ainda (X13-3): o Writer não pode passar as histórias para cá
    expect(r).toEqual({ ok: true, nome: 'Servidor de teste', versaoProtocolo: 1, aceitaCadastro: true, nucleo: false, migracao: 0 });
  });

  it('só cria conta com o código; o jeito de digitar não importa', async () => {
    const { s, raiz } = await abrir();
    expect(s.codigo()).toMatch(/^[A-HJKMNP-Z2-9]{4}-[A-HJKMNP-Z2-9]{4}$/);
    const c = await novo(raiz);
    expect((await c.pedir('GET', 'conta/eu')).dados).toMatchObject({ cadastro: 'codigo' });
    for (const errado of [undefined, '', 'AAAA-AAAA', 7, [s.codigo()]]) {
      const r = await criar(c, errado);
      expect([r.status, r.dados], String(errado)).toEqual([403, { ok: false, erro: 'codigo_servidor' }]);
    }
    expect((await criar(c, ` ${s.codigo().toLowerCase().replace('-', ' ')} `)).dados['ok']).toBe(true);
  });

  it('sem o código, a resposta não diz se o e-mail tem conta', async () => {
    const { s, raiz } = await abrir();
    expect((await criar(await novo(raiz), s.codigo())).dados['ok']).toBe(true);
    expect((await criar(await novo(raiz), 'AAAA-AAAA')).dados['erro']).toBe('codigo_servidor');
    expect((await criar(await novo(raiz), s.codigo())).dados['erro']).toBe('email_usado');
  });

  it('dez códigos errados numa hora bloqueiam, até para o certo; depois da hora, volta', async () => {
    const { s, raiz, arquivo } = await abrir();
    const c = await novo(raiz);
    const { chaves } = await fazerChaves(c.desafio, 'uma senha');
    const tentar = (codigo: string) => c.pedir('POST', 'conta/criar', { nome: 'Ana', email: 'ana@exemplo.local', codigo, chaves });
    for (let i = 0; i < 10; i++) expect((await tentar('AAAA-AAAA')).status).toBe(403);
    const r = await tentar(s.codigo());
    expect([r.status, r.dados]).toEqual([429, { ok: false, erro: 'bloqueado', minutos: 60 }]);
    sqlNoServidor(arquivo, 'UPDATE tentativas_entrada SET em = NOW() - INTERVAL 61 MINUTE');
    expect((await tentar(s.codigo())).dados['ok']).toBe(true);
  });

  it('trocar o código fecha o de antes; quem já tem conta segue', async () => {
    const { s, raiz } = await abrir();
    const antes = s.codigo();
    const ana = await novo(raiz);
    await criar(ana, antes);
    const depois = s.trocarCodigo();
    expect(depois).not.toBe(antes);
    expect(s.codigo()).toBe(depois);
    expect((await criar(await novo(raiz), antes, 'leo@exemplo.local')).dados['erro']).toBe('codigo_servidor');
    expect((await criar(await novo(raiz), depois, 'leo@exemplo.local')).dados['ok']).toBe(true);
    expect((await ana.pedir('GET', 'conta/eu')).dados['conta']).toMatchObject({ email: 'ana@exemplo.local' });
  });

  it('desligado e ligado de novo: o mesmo código, as mesmas contas, e o aparelho lembrado volta', async () => {
    const arquivo = novoArquivo();
    const um = await ligar(arquivo);
    const codigo = um.s.codigo();
    const c = await novo(um.raiz);
    await criar(c, codigo);
    const falso = (await c.pedir('POST', 'conta/parametros', { email: 'ninguem@exemplo.local' })).dados;
    await um.s.desligar();

    const dois = await abrir(arquivo);
    expect(dois.s.codigo()).toBe(codigo);
    const d = new Cliente(dois.raiz);
    Object.assign(d, { cookie: c.cookie, lembrar: c.lembrar });
    expect((await d.pedir('GET', 'conta/eu')).dados['conta']).toMatchObject({ email: 'ana@exemplo.local' });
    expect((await d.pedir('POST', 'conta/parametros', { email: 'ninguem@exemplo.local' })).dados).toEqual(falso);
  });

  it('o corpo grande demais é recusado, com e sem o tamanho anunciado; o que não é JSON vale como vazio', async () => {
    const { raiz, erros } = await abrir();
    const c = await novo(raiz);
    const mandar = (corpo: string, anunciar: boolean) =>
      new Promise<{ status: number; dados: unknown }>((ok, falhou) => {
        const r = request(
          `${raiz}conta/entrar`,
          { method: 'POST', headers: { Cookie: c.cookie, 'X-CSRF-Token': c.csrf, ...(anunciar ? { 'Content-Length': Buffer.byteLength(corpo) } : { 'Transfer-Encoding': 'chunked' }) } },
          (res) => {
            let t = '';
            res.on('data', (p: Buffer) => (t += p.toString()));
            res.on('end', () => ok({ status: res.statusCode ?? 0, dados: JSON.parse(t) }));
          },
        );
        r.on('error', falhou);
        r.end(corpo);
      });
    const grande = JSON.stringify({ email: 'a'.repeat(300 * 1024) });
    for (const anunciar of [true, false]) {
      expect(await mandar(grande, anunciar)).toEqual({ status: 413, dados: { ok: false, erro: 'grande', limite_bytes: 256 * 1024 } });
    }
    for (const lixo of ['', '{', '[1]', 'null', '"texto"', '{"__proto__":{"email":"a@b.com","entrar":"x"}}']) {
      expect(await mandar(lixo, true), lixo).toEqual({ status: 400, dados: { ok: false, erro: 'vazio' } });
    }
    expect(erros).toEqual([]);
  });

  it('um id de sessão inventado não vale: a resposta traz outro', async () => {
    const { raiz } = await abrir();
    const inventado = `ekfrase=${'a'.repeat(64)}`;
    const c = new Cliente(raiz);
    c.cookie = inventado;
    await c.pedir('GET', 'conta/eu');
    expect(c.cookie).toMatch(/^ekfrase=[0-9a-f]{64}$/);
    expect(c.cookie).not.toBe(inventado);
  });

  it('as sessões têm um teto: sai a mais parada sem conta, e a parada por horas acaba', () => {
    let agora = 0;
    const s = new Sessoes(3, () => agora);
    const comConta = s.guardar({ ...s.nova(), conta: 1 });
    const parada = s.guardar(s.nova());
    const usada = s.guardar(s.nova());
    s.achar(parada);
    s.guardar(s.nova());
    expect(s.quantas).toBe(3);
    expect(s.achar(usada)).toBeNull(); // a `parada` foi usada depois dela
    expect(s.achar(comConta)).not.toBeNull();
    agora += 4 * 60 * 60 * 1000 + 1;
    expect(s.achar(comConta)).toBeNull();
    expect(s.achar(undefined)).toBeNull();
  });

  it('só escuta neste computador quando ninguém diz outro endereço', async () => {
    const s = criarServidor({ arquivo: novoArquivo(), nome: 'x' });
    abertos.push(s);
    expect((await s.ligar(0)).endereco).toBe('127.0.0.1');
  });
});

describe('o banco do servidor', () => {
  it('nasce com todos os passos, só o dono lê, e abrir de novo não repete nada', () => {
    const arquivo = novoArquivo();
    new Banco(arquivo).fechar();
    if (process.platform !== 'win32') expect(statSync(arquivo).mode & 0o077).toBe(0);
    const b = new Banco(arquivo);
    expect(b.valor('PRAGMA user_version')).toBe(MIGRACOES.length);
    expect(b.valor('PRAGMA foreign_keys')).toBe(1);
    b.fechar();
  });

  it('um passo novo entra uma vez; o que falha não deixa nada pela metade', () => {
    const arquivo = novoArquivo();
    new Banco(arquivo, ['CREATE TABLE a (x INTEGER) STRICT;']).fechar();
    const ruim = ['CREATE TABLE a (x INTEGER) STRICT;', 'CREATE TABLE b (x INTEGER) STRICT; CREATE TABLE a (y INTEGER) STRICT;'];
    expect(() => new Banco(arquivo, ruim)).toThrow(/already exists/);
    const bom = [ruim[0]!, 'CREATE TABLE b (x INTEGER) STRICT;'];
    const b = new Banco(arquivo, bom); // a tabela `b` do passo que falhou não ficou
    expect(b.valor('PRAGMA user_version')).toBe(2);
    b.fechar();
  });

  it('não abre o banco de um servidor mais novo', () => {
    const arquivo = novoArquivo();
    new Banco(arquivo).fechar();
    const db = new DatabaseSync(arquivo);
    db.exec(`PRAGMA user_version = ${MIGRACOES.length + 1}`);
    db.close();
    expect(() => new Banco(arquivo)).toThrow(BancoMaisNovo);
  });

  it('a transação que falha volta atrás', () => {
    const b = new Banco(novoArquivo());
    expect(() =>
      b.transacao(() => {
        b.executar(`INSERT INTO id_servidor (nome, valor) VALUES ('x', 'y')`);
        throw new Error('no meio');
      }),
    ).toThrow('no meio');
    expect(b.valor(`SELECT COUNT(*) FROM id_servidor`)).toBe(0);
    b.fechar();
  });
});
