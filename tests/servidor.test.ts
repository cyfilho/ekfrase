// SPDX-License-Identifier: MPL-2.0
/**
 * O Servidor Ekfrase (`sistema/servidor`, X13): a bateria comum com a ponte e o que só ele tem (o código do servidor, o
 * banco num arquivo, as sessões na memória). Não precisa de PHP nem de MariaDB.
 */
import { mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs';
import { request } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import {
  abrirCofre,
  assinarSenhaPeloKit,
  chaveDeCaixa,
  derivarDaSenha,
  epocaSeguinte,
  fecharCofre,
  identidadeDaSemente,
  novaChaveDeDocumento,
  novaPessoa,
  novosParametros,
  paraBase64url as b64,
  publicasParaJson,
  type Cofre,
  type ParametrosDaSenha,
  descritorMaisNovo,
  lerDescritor,
  type CaminhoDoNo,
} from '@ekfrase/identidade';
import {
  chaveDeEscopoDoDono,
  entregarEscopoParaMim,
  idDaEntrada,
  montarEntradaComArvore,
  montarEnvelope,
  novoSegredoDeConvite,
  provaDe,
  type EntradaDeMembros,
} from '@ekfrase/sincronia';
import { novoEspaco as novoEspacoDaPessoa } from '@ekfrase/transporte';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { esquecerChavesDesteAparelho, usarArmazem } from '../packages/interface/src/aparelho.ts';
import { definirServidorDeAgora } from '../packages/interface/src/servidor-de-agora.ts';
import { VERSAO_PROTOCOLO as PROTOCOLO_DO_APP } from '../packages/writer-nucleo/src/transporte.ts';
import { Banco, BancoMaisNovo } from '../sistema/servidor/src/banco.ts';
import * as app from '../packages/interface/src/chaves.ts';
import { criarServidor, VERSAO, VERSAO_PROTOCOLO, type Opcoes, type Servidor } from '../sistema/servidor/src/index.ts';
import { MIGRACOES } from '../sistema/servidor/src/migracoes.ts';
import { Sessoes } from '../sistema/servidor/src/sessao.ts';
import { SERVICOS } from '../sistema/servidor/src/servicos.ts';
import { ROTAS } from '../sistema/servidor/src/servidor.ts';
import pacote from '../sistema/servidor/package.json' with { type: 'json' };
import { Cliente, entrarComSenha, fazerChaves, provaDaSenha } from './apoio-protocolo.ts';
import { bateriaDasChaves, type AlvoDasChaves } from './bateria-chaves.ts';
import { bateriaDaConta } from './bateria-conta.ts';
import { bateriaDosDocumentos, prepararDocumentos } from './bateria-documentos.ts';
import { bateriaDosGuardados } from './bateria-guardados.ts';
import { bateriaDosMembros } from './bateria-membros.ts';
import { bateriaDoPerfil } from './bateria-perfil.ts';
import { sqlNoServidor } from './sql-do-servidor.ts';

const pasta = mkdtempSync(join(tmpdir(), 'ekfrase-servidor-'));
afterAll(() => rmSync(pasta, { recursive: true, force: true }));

let contador = 0;
const novoArquivo = () => join(pasta, `banco-${++contador}`, 'ekfrase.db');

async function ligar(arquivo: string, mais: Pick<Opcoes, 'sessoes' | 'email' | 'caminhos'> = {}): Promise<{ s: Servidor; raiz: string; erros: unknown[] }> {
  const erros: unknown[] = [];
  const s = criarServidor({ arquivo, nome: 'Servidor de teste', aoErrar: (e) => erros.push(e), ...mais });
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

/** Com o e-mail ligado: no teste, cada um vira um arquivo nesta pasta. */
const comEmail = (emails: string) => ({ email: { site: 'https://site.teste', envio: { pasta: emails } } });

describe('Servidor Ekfrase com e-mail', { timeout: 30_000 }, () => {
  const arquivo = novoArquivo();
  const emails = join(pasta, 'emails');
  let aqui: Awaited<ReturnType<typeof ligar>>;
  beforeAll(async () => {
    aqui = await ligar(arquivo, comEmail(emails));
  });
  afterAll(async () => {
    await aqui.s.desligar();
    expect(aqui.erros).toEqual([]);
  });
  const alvo = (): AlvoDasChaves => ({
    raiz: aqui.raiz,
    criar: { codigo: aqui.s.codigo() },
    sql: (q) => sqlNoServidor(arquivo, q),
    emails,
    criarCom: (c, quem, chaves) => c.pedir('POST', 'conta/criar', { ...quem, idioma: 'pt-BR', codigo: aqui.s.codigo(), chaves }),
    criarPeloApp: (quem, senha) => app.criarConta({ ...quem, senha, idioma: 'pt-BR' }),
  });
  describe('X2: a conta e as chaves', () => {
    bateriaDasChaves(alvo);
  });
  describe('o perfil, o e-mail e a exclusão', () => {
    bateriaDoPerfil(alvo);
  });
  describe('X4: os documentos (docs/*)', () => {
    const apoio = prepararDocumentos(alvo);
    bateriaDosDocumentos(alvo, apoio);
    bateriaDosMembros(apoio);
    bateriaDosGuardados(alvo, apoio);
  });

  // na ponte com e-mail, a conta só nasce para quem recebe o link; aqui basta o código do servidor
  it('o endereço de antes de uma troca fica guardado 7 dias: ninguém cria conta nele para travar o "não fui eu"', async () => {
    const senha = 'a senha dela';
    const ultimoCodigo = () => /cadastro\/([0-9a-f]{64})"/.exec(readFileSync(join(emails, readdirSync(emails).filter((n) => n.endsWith('.html')).sort().at(-1)!), 'utf8'))![1]!;
    const novo = async () => {
      const c = new Cliente(aqui.raiz);
      await c.pedir('GET', 'conta/eu');
      return c;
    };
    const criar = async (email: string) => {
      const c = await novo();
      const { chaves } = await fazerChaves(c, senha);
      return { c, r: (await c.pedir('POST', 'conta/criar', { nome: 'Alguém', email, codigo: aqui.s.codigo(), chaves })).dados };
    };
    const { c } = await criar('guardado@exemplo.local');
    await c.pedir('POST', 'conta/perfil', { nome: 'Alguém', email: 'levado@exemplo.local', entrar_atual: await provaDaSenha(c, senha) });
    expect((await c.pedir('POST', 'conta/cadastro', { codigo: ultimoCodigo() })).dados['ok']).toBe(true);
    const desfazer = ultimoCodigo();
    expect((await criar('guardado@exemplo.local')).r).toEqual({ ok: false, erro: 'email_usado' });
    // uma conta que chegue lá por outro caminho não gasta o link
    const { c: outra } = await criar('outra@exemplo.local');
    const mudar = (de: string, para: string) => sqlNoServidor(arquivo, `UPDATE contas SET email = '${para}' WHERE email = '${de}'`);
    mudar('outra@exemplo.local', 'guardado@exemplo.local');
    expect((await outra.pedir('POST', 'conta/cadastro', { codigo: desfazer })).dados).toEqual({ ok: false, erro: 'email_usado' });
    mudar('guardado@exemplo.local', 'outra@exemplo.local');
    expect((await outra.pedir('POST', 'conta/cadastro', { codigo: desfazer })).dados).toMatchObject({ ok: true, cadastro: { tipo: 'desfazer', email: 'guardado@exemplo.local' } });
    expect((await criar('levado@exemplo.local')).r['ok']).toBe(true);
  });
});

describe('o que só o Servidor Ekfrase tem', { timeout: 30_000 }, () => {
  const abertos: Servidor[] = [];
  const abrir = async (arquivo = novoArquivo(), mais: Parameters<typeof ligar>[1] = {}) => {
    const r = await ligar(arquivo, mais);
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
    c.pedir('POST', 'conta/criar', { nome: 'Ana', email, codigo, chaves: (await fazerChaves(c, 'uma senha')).chaves });

  it('fala a versão do protocolo que o app espera, e diz a versão do pacote', async () => {
    expect(VERSAO_PROTOCOLO).toBe(PROTOCOLO_DO_APP);
    expect(VERSAO).toBe(pacote.version);
    const { raiz } = await abrir();
    const ver = async (rota: string) => (await (await fetch(`${raiz}${rota}`)).json()) as Record<string, unknown>;
    const { servicos } = await ver('saude');
    expect(await ver('escrita/servidor')).toEqual({ ok: true, nome: 'Servidor de teste', versaoProtocolo: 1, aceitaCadastro: true, nucleo: true, migracao: 1, servicos });
    expect((await ver('conta/eu'))['servicos']).toEqual(servicos);
  });

  it('os `servicos` dizem a verdade: toda rota está neles, e nenhum sobra', () => {
    const rotas = ROTAS.map((r) => r.split(' ')[1]!);
    const cobre = (s: string, rota: string) => rota === s || rota.startsWith(`${s}/`);
    expect(rotas.filter((r) => !SERVICOS.some((s) => cobre(s, r)))).toEqual([]);
    expect(SERVICOS.filter((s) => !rotas.some((r) => cobre(s, r)))).toEqual([]);
    // o que só o ekfrase.com tem
    for (const so of ['feedback', 'equipe', 'visita', 'documentos', 'arquivos', 'escrita/mudancas', 'escrita/enviar']) expect([so, SERVICOS.some((s) => cobre(s, so))]).toEqual([so, false]);
  });

  it('diz quem é num descritor assinado: o mesmo nó depois de ligar de novo, com a chave do fio, e só os caminhos que lhe deram', async () => {
    const arquivo = novoArquivo();
    const pedir = async (raiz: string) => {
      const r = (await (await fetch(`${raiz}no`)).json()) as { ok: boolean; descritor: unknown };
      return [r.descritor, lerDescritor(r.descritor)!] as const;
    };
    const um = await ligar(arquivo);
    const [cru, no] = await pedir(um.raiz);
    expect(no).toMatchObject({ nome: 'Servidor de teste', caminhos: [], servicos: ['guardar'], horario: null });
    expect((await pedir(um.raiz))[0]).toEqual(cru); // não se assina a cada pedido
    const fio = sqlNoServidor(arquivo, "SELECT valor FROM id_servidor WHERE nome = 'fio'");
    expect(JSON.stringify(fio)).toContain(b64(no.publicas.cifrar));
    await um.s.desligar();

    const caminhos: CaminhoDoNo[] = [{ tipo: 'http', rede: 'local', url: 'http://192.168.0.10:8080/' }];
    const dois = await ligar(arquivo, { caminhos: () => caminhos });
    const [, depois] = await pedir(dois.raiz);
    expect(depois).toMatchObject({ endereco: no.endereco, caminhos });
    expect(depois.quando).toBeGreaterThan(no.quando);
    caminhos.push({ tipo: 'http', rede: 'internet', url: 'https://escola.exemplo/' });
    const [, mudou] = await pedir(dois.raiz);
    expect(mudou.caminhos).toEqual(caminhos);
    expect(descritorMaisNovo(depois, mudou)).toBe(mudou);
    await dois.s.desligar();
    expect([...um.erros, ...dois.erros]).toEqual([]);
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
    const { chaves } = await fazerChaves(c, 'uma senha');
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

describe('a senha esquecida num servidor sem e-mail', { timeout: 30_000 }, () => {
  const arquivo = novoArquivo();
  const sql = (q: string) => sqlNoServidor(arquivo, q);
  let aqui: Awaited<ReturnType<typeof ligar>>;
  beforeAll(async () => {
    aqui = await ligar(arquivo);
  });
  afterAll(async () => {
    await aqui.s.desligar();
    expect(aqui.erros).toEqual([]);
  });
  beforeEach(() => void sql('DELETE FROM tentativas_entrada'));

  const novo = async () => {
    const c = new Cliente(aqui.raiz);
    await c.pedir('GET', 'conta/eu');
    return c;
  };
  const criar = async (nome: string) => {
    const c = await novo();
    const k = await fazerChaves(c, 'a senha de antes');
    const email = `${nome}@exemplo.local`;
    expect((await c.pedir('POST', 'conta/criar', { nome, email, codigo: aqui.s.codigo(), chaves: k.chaves })).dados['ok']).toBe(true);
    return { c, k, email };
  };
  const contaDe = async (c: Cliente) => (await c.pedir('GET', 'conta/eu')).dados['conta'];
  /** O pedido como o app o faz: a senha nova, o cofre refeito e a assinatura da pessoa das 12 palavras. */
  const pedido = async (c: Cliente, semente: Uint8Array, senha = 'a senha nova') => {
    const kdf = novosParametros();
    const s = await derivarDaSenha(senha, kdf);
    const { dados } = await c.pedir('POST', 'chaves/desafio', {});
    return assinarSenhaPeloKit(identidadeDaSemente(semente), { servidor: c.servidor, entrar: b64(s.entrar), cofre: fecharCofre(semente, s.cofre, kdf), desafio: String(dados['desafio']) });
  };
  const recuperar = async (c: Cliente, p: unknown) => {
    const r = await c.pedir('POST', 'conta/recuperar', { pedido: p });
    return r.dados['ok'] === true ? 'ok' : `${r.status} ${String(r.dados['erro'])}`;
  };

  it('"esqueci a senha" diz que é pelo kit, e não há o que confirmar por e-mail', async () => {
    const { c, email } = await criar('sem-email');
    const r = await c.pedir('POST', 'conta/esqueci', { email, app: 'writer' });
    expect([r.status, r.dados]).toEqual([503, { ok: false, erro: 'email_desligado', kit: true }]);
    expect((await c.pedir('POST', 'conta/confirmar-email', {})).dados).toEqual({ ok: false, erro: 'email_desligado' });
    expect((await c.pedir('POST', 'conta/redefinir', { codigo: 'a'.repeat(64), entrar: b64(new Uint8Array(32)), kdf: novosParametros() })).dados['erro']).toBe('codigo_invalido');
  });

  it('o e-mail da conta muda na hora, com a senha; o de outra conta não', async () => {
    const { c } = await criar('muda');
    const { email: dela } = await criar('vizinha');
    const entrar_atual = await provaDaSenha(c, 'a senha de antes');
    const trocar = (email: string, mais = {}) => c.pedir('POST', 'conta/perfil', { nome: 'Muda', email, ...mais });
    expect((await trocar('mudou@exemplo.local')).dados['erro']).toBe('senha_atual');
    const usado = await trocar(dela, { entrar_atual });
    expect([usado.status, usado.dados['erro']]).toEqual([409, 'email_em_uso']);
    const r = await trocar('mudou@exemplo.local', { entrar_atual });
    expect(r.dados).toEqual({ ok: true, conta: expect.objectContaining({ nome: 'Muda', email: 'mudou@exemplo.local', email_confirmado: false }) });
    expect((await entrarComSenha(await novo(), 'mudou@exemplo.local', 'a senha de antes')).dados['ok']).toBe(true);
  });

  it('o kit cria a senha nova sem perguntar o e-mail: o cofre abre com ela, e todos os outros saem', async () => {
    const { c: antes, k, email } = await criar('kit');
    const c = await novo();
    const r = await c.pedir('POST', 'conta/recuperar', { pedido: await pedido(c, k.semente) });
    expect(r.dados).toMatchObject({ ok: true, conta: { email }, chaves: { trancado: false, redefinida_em: null, espera_ate: null, aparelho: null, geracao: 1 } });
    expect(r.dados).not.toHaveProperty('reativada');
    expect(await contaDe(c)).toMatchObject({ email });
    expect(c.lembrar).toMatch(/^ekfrase_lembrar=/);
    expect(await contaDe(antes)).toBeNull(); // nem pela sessão, nem pelo "lembrar"
    expect((await entrarComSenha(await novo(), email, 'a senha de antes')).dados['erro']).toBe('dados');
    const e = (await entrarComSenha(await novo(), email, 'a senha nova')).dados['chaves'] as { cofre: Cofre; kdf: ParametrosDaSenha };
    expect(identidadeDaSemente(abrirCofre(e.cofre, (await derivarDaSenha('a senha nova', e.kdf)).cofre)!).endereco).toBe(k.pessoa.endereco);
  });

  it('recusa com a mesma resposta o kit sem conta, o pedido mexido e o desafio de outra sessão, usado ou vencido', async () => {
    const { k, email } = await criar('recusas');
    const c = await novo();
    const p = await pedido(c, k.semente);
    const outroCofre = fecharCofre(k.semente, new Uint8Array(32), p.cofre.kdf);
    const casos: Record<string, unknown> = {
      'o kit de ninguém': await pedido(c, novaPessoa().kit.semente),
      'a chave de entrar trocada': { ...(await pedido(c, k.semente)), entrar: b64(new Uint8Array(32)) },
      'o cofre trocado': { ...(await pedido(c, k.semente)), cofre: outroCofre },
      'um campo a mais': { ...(await pedido(c, k.semente)), mais: 1 },
      'assinado por outra pessoa': { ...(await pedido(c, novaPessoa().kit.semente)), pessoa: k.pessoa.endereco },
      'nada': undefined,
      'uma lista': [p],
      'a pessoa que não é um endereço': { ...p, pessoa: "' OR 1=1 --" },
    };
    for (const [nome, x] of Object.entries(casos)) {
      sql('DELETE FROM tentativas_entrada');
      // cada um com um desafio novo na sessão: o que barra é o caso, não a falta do desafio
      if (x !== undefined && !Array.isArray(x)) expect((x as { v: number }).v).toBe(2);
      expect(await recuperar(c, x), nome).toBe('403 kit_conta');
    }
    sql('DELETE FROM tentativas_entrada');
    const outra = await novo();
    const deOutra = await pedido(outra, k.semente);
    await c.pedir('POST', 'chaves/desafio', {});
    expect(await recuperar(c, deOutra)).toBe('403 kit_conta');
    expect(await recuperar(outra, deOutra)).toBe('ok');
    expect(await recuperar(outra, deOutra)).toBe('403 kit_conta'); // o desafio vale uma vez
    expect((await entrarComSenha(await novo(), email, 'a senha nova')).dados['ok']).toBe(true);
  });

  it('o desafio vence em 5 minutos', async () => {
    let agora = Date.now();
    const arquivoDele = novoArquivo();
    const r = await ligar(arquivoDele, { sessoes: new Sessoes(10, () => agora) });
    try {
      const c = new Cliente(r.raiz);
      await c.pedir('GET', 'conta/eu');
      const k = await fazerChaves(c, 'a senha de antes');
      await c.pedir('POST', 'conta/criar', { nome: 'Vence', email: 'vence@exemplo.local', codigo: r.s.codigo(), chaves: k.chaves });
      const tarde = await pedido(c, k.semente);
      agora += 5 * 60 * 1000 + 1;
      expect(await recuperar(c, tarde)).toBe('403 kit_conta');
      const cedo = await pedido(c, k.semente);
      agora += 5 * 60 * 1000 - 1;
      expect(await recuperar(c, cedo)).toBe('ok');
    } finally {
      await r.s.desligar();
    }
  });

  it('desfaz o pedido de excluir a conta dentro do prazo; passado ele, a conta não volta', async () => {
    const { c, k, email } = await criar('saindo');
    expect((await c.pedir('POST', 'conta/excluir', { entrar_atual: await provaDaSenha(c, 'a senha de antes'), confirmacao: 'EXCLUIR' })).dados['ok']).toBe(true);
    const d = await novo();
    expect((await d.pedir('POST', 'conta/recuperar', { pedido: await pedido(d, k.semente) })).dados).toMatchObject({ ok: true, reativada: true, conta: { email } });
    const e = await novo();
    const tarde = await pedido(e, k.semente);
    sql(`UPDATE contas SET exclusao_pedida_em = NOW() - INTERVAL 8 DAY WHERE email = '${email}'`);
    expect(await recuperar(e, tarde)).toBe('403 kit_conta');
  });

  it('dez kits errados do mesmo lugar bloqueiam por 15 minutos', async () => {
    const { k } = await criar('teimosa');
    const c = await novo();
    for (let i = 0; i < 10; i++) expect(await recuperar(c, { servidor: c.servidor })).toBe('403 kit_conta');
    const r = await c.pedir('POST', 'conta/recuperar', { pedido: await pedido(c, k.semente) });
    expect([r.status, r.dados]).toEqual([429, { ok: false, erro: 'bloqueado', minutos: 15 }]);
  });

  it('com o e-mail ligado, o kit sozinho não abre a conta: a rota não existe', async () => {
    const emails = join(pasta, 'emails-do-kit');
    const r = await ligar(novoArquivo(), comEmail(emails));
    try {
      const c = new Cliente(r.raiz);
      await c.pedir('GET', 'conta/eu');
      const k = await fazerChaves(c, 'a senha de antes');
      await c.pedir('POST', 'conta/criar', { nome: 'Com e-mail', email: 'com@exemplo.local', codigo: r.s.codigo(), chaves: k.chaves });
      expect(await recuperar(c, await pedido(c, k.semente))).toBe('404 rota');
      expect((await entrarComSenha(c, 'com@exemplo.local', 'a senha de antes')).dados['ok']).toBe(true);
    } finally {
      await r.s.desligar();
    }
  });

  it('pelo app: as 12 palavras e a senha nova abrem a conta, com este aparelho dentro', async () => {
    const c = await novo();
    const guardado = new Map<string, string>();
    usarArmazem({ getItem: (x) => guardado.get(x) ?? null, setItem: (x, v) => void guardado.set(x, v), removeItem: (x) => void guardado.delete(x) });
    const mandados: string[] = [];
    app.usarPonte((async (metodo: 'GET' | 'POST', rota: string, corpo?: unknown) => {
      mandados.push(JSON.stringify(corpo ?? {}));
      return (await c.pedir(metodo, rota, corpo)).dados;
    }) as app.Pedir);
    try {
      expect(await app.modoDoCadastro()).toEqual({ ok: true, modo: 'codigo' });
      const dela = { nome: 'Pelo App', email: 'pelo-app@exemplo.local', senha: 'a senha de antes', idioma: 'pt-BR' };
      expect(await app.criarConta(dela)).toEqual({ ok: false, erro: 'codigo_servidor' });
      const nasceu = await app.criarConta({ ...dela, codigo: aqui.s.codigo().toLowerCase().replace('-', ' ') });
      if (!nasceu.ok || nasceu.situacao.tipo !== 'aberto') throw new Error('não abriu');
      const palavras = nasceu.situacao.kit!.palavras.join(' ');
      await c.pedir('POST', 'conta/sair', {});
      guardado.clear();

      expect(await esqueciSenhaPor('pelo-app@exemplo.local')).toMatchObject({ ok: false, erro: 'email_desligado', kit: true });
      expect(await app.redefinirComKit(palavras, 'curta')).toMatchObject({ ok: false, erro: 'senha_curta' });
      expect(await app.redefinirComKit('', 'a senha nova')).toMatchObject({ ok: false, erro: 'vazio' });
      expect(await app.redefinirComKit('uma duas tres', 'a senha nova')).toMatchObject({ ok: false, erro: 'kit_quantidade' });
      expect(await app.redefinirComKit(novaPessoa().kit.palavras.join(' '), 'a senha nova')).toMatchObject({ ok: false, erro: 'kit_conta' });
      mandados.length = 0;
      const r = await app.redefinirComKit(`  ${palavras.toUpperCase()} `, 'a senha nova');
      expect(r).toMatchObject({ ok: true, conta: { email: 'pelo-app@exemplo.local' }, situacao: { tipo: 'aberto' } });
      expect(r.ok && r.situacao).not.toHaveProperty('aviso');
      expect(app.chavesAqui()).toBe('aberto');
      expect([...guardado.keys()].filter((x) => /^ekfrase\.aparelho\.[0-9a-f]{32}$/.test(x))).toHaveLength(1);
      // nem as palavras nem a senha saem deste aparelho (só os valores: uma palavra do kit pode ser o nome de um campo, como `pessoa`)
      const valores = mandados.map((m) => m.replace(/"[^"]*":/g, ''));
      for (const segredo of [...palavras.split(' ').slice(0, 2), 'a senha nova']) expect(valores.some((m) => m.includes(`"${segredo}`))).toBe(false);
      await c.pedir('POST', 'conta/sair', {});
      expect((await app.entrar('pelo-app@exemplo.local', 'a senha nova')).ok).toBe(true);
    } finally {
      app.usarPonte(null);
      usarArmazem(null);
    }
    async function esqueciSenhaPor(email: string) {
      return (await c.pedir('POST', 'conta/esqueci', { email, app: 'writer', idioma: 'pt-BR' })).dados;
    }
  });
});

/** O Desktop e a casca do Writer: uma página só, com o mesmo `localStorage`, e o servidor que se troca (X13-5). */
describe('as chaves deste aparelho são de um servidor só', { timeout: 30_000 }, () => {
  const MARCAS = 'ekfrase.aparelho-servidor';
  const guardado = new Map<string, string>();
  const ligados: Awaited<ReturnType<typeof ligar>>[] = [];
  let pedidos: string[] = [];
  const novoServidor = async (arquivo = novoArquivo(), mais: Parameters<typeof ligar>[1] = {}) => {
    const s = await ligar(arquivo, mais);
    ligados.push(s);
    return s;
  };
  /** A página recarrega falando com este servidor. O primeiro que ligou é o que o programa já traz escolhido. */
  const usar = (c: Cliente, base: string) => {
    pedidos = [];
    app.usarPonte((async (metodo: 'GET' | 'POST', rota: string, corpo?: unknown) => {
      pedidos.push(rota);
      return (await c.pedir(metodo, rota, corpo)).dados;
    }) as app.Pedir);
    definirServidorDeAgora(async () => ({ base, padrao: base === ligados[0]!.raiz }));
  };
  const criar = async (nome: string, codigo: string) => {
    const r = await app.criarConta({ nome, email: `${nome}@exemplo.local`, senha: 'uma senha boa', idioma: 'pt-BR', codigo });
    expect(r.ok, JSON.stringify(r)).toBe(true);
    return app.estadoDasChaves()!.pessoa!.endereco;
  };
  const temChaves = (pessoa: string) => guardado.has(`ekfrase.aparelho.${pessoa}`);
  const marcas = () => JSON.parse(guardado.get(MARCAS) ?? '{}') as unknown;

  beforeEach(() => {
    guardado.clear();
    usarArmazem({ getItem: (x) => guardado.get(x) ?? null, setItem: (x, v) => void guardado.set(x, v), removeItem: (x) => void guardado.delete(x) });
  });
  afterEach(async () => {
    app.usarPonte(null);
    usarArmazem(null);
    definirServidorDeAgora(async () => null);
    for (const s of ligados.splice(0)) await s.s.desligar();
  });

  it('trocar de servidor não manda a assinatura a outro nem apaga as chaves; só o servidor dele pode', async () => {
    const arquivoDoA = novoArquivo();
    const [a, b] = [await novoServidor(arquivoDoA), await novoServidor()];
    const noA = new Cliente(a.raiz);
    const noB = new Cliente(b.raiz);
    usar(noA, a.raiz);
    await noA.pedir('GET', 'conta/eu');
    const ana = await criar('ana', a.s.codigo());
    expect(marcas()).toEqual({ [ana]: [a.raiz] });

    // o B não conhece a Ana: nem o desafio é pedido, e as chaves ficam
    usar(noB, b.raiz);
    await noB.pedir('GET', 'conta/eu');
    expect(app.temAparelhoGuardado()).toBe(true);
    expect(await app.verAvisoDoAparelho()).toEqual({ ok: false, erro: 'sem_aparelho' });
    expect(pedidos).toEqual([]);
    expect(temChaves(ana)).toBe(true);
    // o aparelho de antes desta marca só fala com o servidor padrão
    const marca = guardado.get(MARCAS)!;
    guardado.delete(MARCAS);
    expect(await app.verAvisoDoAparelho()).toEqual({ ok: false, erro: 'sem_aparelho' });
    expect(pedidos).toEqual([]);
    usar(noA, a.raiz);
    expect((await app.verAvisoDoAparelho()).ok).toBe(true);
    guardado.set(MARCAS, marca);

    // uma conta em cada servidor: cada um pergunta pela sua, mesmo que a última a entrar tenha sido a outra
    usar(noB, b.raiz);
    const bia = await criar('bia', b.s.codigo());
    expect(marcas()).toEqual({ [ana]: [a.raiz], [bia]: [b.raiz] });
    usar(noA, a.raiz);
    expect((await app.verAvisoDoAparelho()).ok).toBe(true);
    expect(temChaves(bia)).toBe(true);

    // sair do A com a Bia ainda marcada como a última: saem as chaves da Ana, e as da Bia ficam
    expect(guardado.get('ekfrase.aparelho.atual')).toBe(bia);
    const antes = new Map(guardado);
    esquecerChavesDesteAparelho(a.raiz);
    expect([temChaves(ana), temChaves(bia)]).toEqual([false, true]);
    expect(guardado.get('ekfrase.aparelho.atual')).toBe(bia);
    expect(marcas()).toEqual({ [bia]: [b.raiz] });
    for (const [k, v] of antes) guardado.set(k, v);

    // de volta ao A, a sessão ainda é deste aparelho; se o próprio A não o conhece mais, as chaves saem
    expect(await app.verChaves()).toMatchObject({ ok: true, chaves: { pessoa: { endereco: ana } } });
    expect(app.chavesAqui()).toBe('aberto');
    sqlNoServidor(arquivoDoA, 'DELETE FROM id_aparelhos');
    noA.cookie = noA.lembrar = ''; // a sessão dele também acabou
    await noA.pedir('GET', 'conta/eu');
    expect(await app.verAvisoDoAparelho()).toMatchObject({ ok: false, erro: 'assinatura' });
    expect([temChaves(ana), temChaves(bia)]).toEqual([false, true]);
    expect(marcas()).toEqual({ [bia]: [b.raiz] });
  });

  it('um servidor que se diz o da pessoa não ganha a marca, não recebe a prova do aparelho e não apaga as chaves', async () => {
    const a = await novoServidor();
    const noA = new Cliente(a.raiz);
    usar(noA, a.raiz);
    await noA.pedir('GET', 'conta/eu');
    const ana = await criar('ana', a.s.codigo());
    const verdadeiras = (await noA.pedir('GET', 'chaves/eu')).dados;
    const mentira = { ...verdadeiras, chaves: { ...(verdadeiras['chaves'] as object), aparelho: 'f'.repeat(32) } };
    app.usarPonte((async (_metodo: string, rota: string) => {
      pedidos.push(rota);
      return rota === 'chaves/eu' ? mentira : { ok: false, erro: 'revogado' };
    }) as app.Pedir);
    definirServidorDeAgora(async () => ({ base: 'https://outro.exemplo/api/v1', padrao: false }));
    // com a marca do A, e com um aparelho de antes das marcas
    for (const marca of [guardado.get(MARCAS)!, null]) {
      if (marca === null) guardado.delete(MARCAS);
      pedidos = [];
      expect((await app.verChaves()).ok).toBe(true);
      expect(pedidos).toEqual(['chaves/eu']);
      expect(temChaves(ana)).toBe(true);
      expect(guardado.get(MARCAS) ?? null).toBe(marca);
    }
  });

  it('o mesmo servidor por dois endereços: entrar pelo segundo com a senha vale, e sair por qualquer um apaga as chaves', async () => {
    // quem liga o servidor diz o endereço `https` dele: é um dos nomes que ele aceita no que se assina (identidade §17)
    const a = await novoServidor(novoArquivo(), { caminhos: () => [{ tipo: 'http', rede: 'internet', url: 'https://escola.exemplo/' }] });
    const outro = 'https://escola.exemplo/api/v1';
    const c = new Cliente(a.raiz);
    usar(c, a.raiz);
    await c.pedir('GET', 'conta/eu');
    const ana = await criar('ana', a.s.codigo());
    // `''` = o programa não disse com qual servidor fala: sair apaga do mesmo jeito
    for (const saindo of [outro, a.raiz, '']) {
      const c2 = new Cliente(a.raiz); // outro endereço, outra sessão
      usar(c2, outro);
      await c2.pedir('GET', 'conta/eu');
      expect(await app.entrar('ana@exemplo.local', 'uma senha boa')).toMatchObject({ ok: true, situacao: { tipo: 'aberto' } });
      expect(temChaves(ana)).toBe(true);
      expect((await app.verAvisoDoAparelho()).ok).toBe(true);
      usar(c, a.raiz);
      if (saindo !== outro) expect(await app.entrar('ana@exemplo.local', 'uma senha boa')).toMatchObject({ ok: true });
      expect(marcas()).toEqual({ [ana]: expect.arrayContaining([outro, a.raiz]) as unknown });
      esquecerChavesDesteAparelho(saindo);
      expect([...guardado.keys()].filter((k) => k !== 'ekfrase.contas-com-chaves')).toEqual([]);
    }
    // a senha abriu o cofre, mas o aparelho não chegou a ser gravado: sair limpa a marca também
    guardado.set(MARCAS, JSON.stringify({ [ana]: [a.raiz] })).set('ekfrase.aparelho.atual', ana);
    esquecerChavesDesteAparelho(a.raiz);
    expect([guardado.has(MARCAS), guardado.has('ekfrase.aparelho.atual')]).toEqual([false, false]);
  });
});

describe('os documentos, só no Servidor Ekfrase', { timeout: 30_000 }, () => {
  const arquivo = novoArquivo();
  const sql = (q: string) => sqlNoServidor(arquivo, q);
  let aqui: Awaited<ReturnType<typeof ligar>>;
  beforeAll(async () => {
    aqui = await ligar(arquivo);
  });
  afterAll(async () => {
    await aqui.s.desligar();
    expect(aqui.erros).toEqual([]);
  });
  const apoio = prepararDocumentos(() => ({
    raiz: aqui.raiz,
    sql,
    emails: '',
    criarCom: (c, quem, chaves) => c.pedir('POST', 'conta/criar', { ...quem, idioma: 'pt-BR', codigo: aqui.s.codigo(), chaves }),
    criarPeloApp: (quem, senha) => app.criarConta({ ...quem, senha, idioma: 'pt-BR' }),
  }));
  const { ana, leo, novoEspaco, novoDoc, envelope, cadeia, enviar, resultados, papelDoLeo, passarAsHoras, contaDe } = apoio;
  const TABELAS = ['doc_espacos', 'doc_membros', 'doc_envelopes', 'doc_bases', 'doc_base_pedacos', 'doc_presenca', 'doc_uso', 'doc_apagados', 'doc_fins', 'doc_respostas', 'doc_registro'];
  const linhas = () => Object.fromEntries(TABELAS.map((t) => [t, Number(sql(`SELECT COUNT(*) FROM ${t}`))]));

  /** Um POST com o corpo cru, com o cabeçalho que se quiser. Um número = só anuncia um corpo deste tamanho. */
  const cru = (rota: string, corpo: string | number, cabecalhos: Record<string, string>) =>
    new Promise<{ status: number; dados: Record<string, unknown> }>((ok, falhou) => {
      const r = request(`${aqui.raiz}${rota}`, { method: 'POST', headers: { 'Content-Length': typeof corpo === 'number' ? corpo : Buffer.byteLength(corpo), ...cabecalhos } }, (res) => {
        let t = '';
        res.on('data', (p: Buffer) => (t += p.toString()));
        res.on('end', () => {
          ok({ status: res.statusCode ?? 0, dados: JSON.parse(t) as Record<string, unknown> });
          if (typeof corpo === 'number') r.destroy();
        });
      });
      r.on('error', falhou);
      if (typeof corpo === 'number') r.flushHeaders();
      else r.end(corpo);
    });

  it('sem login ou sem o CSRF, o corpo grande não é lido: a resposta é a mesma do pequeno; acima do teto, 413', async () => {
    const anon = new Cliente(aqui.raiz);
    await anon.pedir('GET', 'conta/eu');
    const grande = JSON.stringify({ espaco: novoEspaco(), envelopes: ['A'.repeat(7 * 1024 * 1024)] });
    const semLogin = await cru('docs/enviar', grande, { Cookie: anon.cookie, 'X-CSRF-Token': anon.csrf });
    expect([semLogin.status, semLogin.dados]).toEqual([401, { ok: false, erro: 'login' }]);
    const semCsrf = await cru('docs/enviar', grande, { Cookie: ana.c.cookie });
    expect([semCsrf.status, semCsrf.dados]).toEqual([403, { ok: false, erro: 'csrf', csrf: ana.c.csrf }]);
    const eu = { Cookie: ana.c.cookie, 'X-CSRF-Token': ana.c.csrf };
    const demais = await cru('docs/enviar', 8 * 1024 * 1024 + 1, eu);
    expect([demais.status, demais.dados]).toEqual([413, { ok: false, erro: 'grande', limite_bytes: 8 * 1024 * 1024 }]);
    // o mesmo corpo não passa nas outras rotas
    expect((await cru('docs/presenca', 300 * 1024, eu)).status).toBe(413);
    // cinco envelopes de 1 MiB cabem no corpo e passam do que um pedido leva
    const cinco = await cru('docs/enviar', JSON.stringify({ espaco: 'x'.repeat(43), envelopes: new Array(5).fill(b64(new Uint8Array(1024 * 1024))) }), eu);
    expect(cinco.dados['erro']).toBe('espaco-alheio');
    const { nome: espaco, sal } = novoEspacoDaPessoa(ana.k.pessoa.endereco);
    const r = await cru('docs/enviar', JSON.stringify({ espaco, sal, envelopes: new Array(5).fill(b64(new Uint8Array(1024 * 1024))) }), eu);
    expect([r.status, r.dados]).toEqual([413, { ok: false, erro: 'grande', maximo: 4 * 1024 * 1024 }]);
  });

  it('o limite por hora conta também o que foi recusado', async () => {
    const conta = contaDe('ana-x4@exemplo.local');
    sql(`DELETE FROM doc_uso WHERE conta_id = ${conta}`);
    const lixo = b64(new Uint8Array(1000));
    expect(resultados((await ana.c.pedir('POST', 'docs/enviar', { espaco: novoEspaco(), envelopes: [lixo, lixo] })).dados).map((x) => x.motivo)).toEqual(['formato', 'formato']);
    expect(sql(`SELECT bytes FROM doc_uso WHERE conta_id = ${conta}`)).toBe('2000');
    sql(`UPDATE doc_uso SET bytes = ${256 * 1024 * 1024} WHERE conta_id = ${conta}`);
    expect((await ana.c.pedir('POST', 'docs/enviar', { espaco: novoEspaco(), envelopes: [lixo] })).status).toBe(429);
    expect(sql(`SELECT bytes FROM doc_uso WHERE conta_id = ${conta}`)).toBe(String(256 * 1024 * 1024 + 1000));
    sql(`DELETE FROM doc_uso WHERE conta_id = ${conta}`);
  });

  it('o envio que recomeça cortado de outro jeito termina, e não sobra pedaço do primeiro', async () => {
    const esp = novoEspaco();
    const doc = novoDoc();
    const base = envelope({ aparelho: ana.k.aparelho, doc, chave: novaChaveDeDocumento(doc), seq: 1, tipo: 'base', tamanho: 3000 });
    const mandar = async (tamanho: number, parte: number) =>
      (await ana.c.pedir('POST', 'docs/base', { espaco: esp, id: base.id, parte, partes: Math.ceil(base.bytes.length / tamanho), b: b64(base.bytes.subarray(parte * tamanho, (parte + 1) * tamanho)) })).dados;
    expect(await mandar(500, 5)).toEqual({ ok: true, completa: false });
    expect(await mandar(2000, 0)).toEqual({ ok: true, completa: false });
    expect(await mandar(2000, 1)).toEqual({ ok: true, completa: true, r: 'aceito', id: base.id });
    expect(sql(`SELECT parte, partes FROM doc_base_pedacos WHERE id = '${base.id}' ORDER BY parte`)).toBe('0\t2\n1\t2');
  });

  const excluir = async (email: string) => {
    sql(`UPDATE contas SET exclusao_pedida_em = NOW() - INTERVAL 8 DAY WHERE email = '${email}'`);
    await new Cliente(aqui.raiz).pedir('GET', 'conta/eu');
    await vi.waitFor(() => expect(sql(`SELECT COUNT(*) FROM contas WHERE email = '${email}'`)).toBe('0'));
  };

  // na ponte, o convite de quem excluiu a conta segue valendo (a lista não sabe que ela saiu)
  it('o convite de um administrador que excluiu a conta não abre mais o espaço', async () => {
    const rita = await apoio.novaPessoa('Rita', 'rita-x13@exemplo.local', 'senha da Rita');
    const eva = await apoio.novaPessoa('Eva', 'eva-x13@exemplo.local', 'senha da Eva');
    const esp = novoEspaco();
    const doc = novoDoc();
    await enviar(ana.c, esp, cadeia(ana.k.aparelho, doc, novaChaveDeDocumento(doc), 1));
    type Quem = typeof ana;
    const lista = async () => (await ana.c.pedir('GET', `docs/membros?espaco=${esp}`)).dados['registro'] as EntradaDeMembros[];
    const mandar = async (de: Quem, acao: Parameters<typeof montarEntradaComArvore>[3], campos: Parameters<typeof montarEntradaComArvore>[4]) => {
      const fim = (await lista()).at(-1);
      const entrada = montarEntradaComArvore({ identidade: de.k.aparelho, certificado: de.k.certificado }, esp, fim ? { n: fim.n, id: idDaEntrada(fim) } : null, acao, campos);
      return { n: entrada.n, r: (await de.c.pedir('POST', 'docs/membros', { espaco: esp, entrada })).dados };
    };
    const convidar = async (de: Quem, papel: 'admin' | 'leitor', escopos: string[]) => {
      const s = novoSegredoDeConvite();
      const { n, r } = await mandar(de, 'convite', { papel, escopos, codigo: s.codigo, ate: Date.now() + 60_000 });
      expect(r['ok']).toBe(true);
      return { n, segredo: b64(s.segredo) };
    };
    const epoca = epocaSeguinte(0, 1)!;
    const pessoa = (p: Quem) => publicasParaJson(p.k.pessoa.publicas);
    expect((await mandar(ana, 'dono', { pessoa: pessoa(ana), papel: 'dono', sal: apoio.sais.get(esp)!, epoca })).r['ok']).toBe(true);
    const abertos = chaveDeEscopoDoDono(chaveDeCaixa(ana.k.semente, 1).segredo, esp, 'abertos', epoca, false, 2);
    const daRita = await convidar(ana, 'admin', ['*']);
    const entrou = await mandar(rita, 'aceita', {
      pessoa: pessoa(rita),
      papel: 'admin',
      escopos: ['*'],
      alvo: daRita.n,
      segredo: daRita.segredo,
      chaves: [entregarEscopoParaMim(abertos, rita.k.pessoa.endereco, 1, chaveDeCaixa(rita.k.semente, 1).publica)],
    });
    expect(entrou.r['ok']).toBe(true);
    const peloAdmin = await convidar(rita, 'leitor', ['capa']);
    const pelaDona = await convidar(ana, 'leitor', ['capa']);
    const ver = async (c: { n: number; segredo: string }) => (await eva.c.pedir('POST', 'docs/convite', { espaco: esp, ...c })).dados;
    expect((await ver(peloAdmin))['ok']).toBe(true);

    await excluir('rita-x13@exemplo.local');
    expect(await ver(peloAdmin)).toEqual({ ok: false, erro: 'convite' });
    const aceitar = (c: { n: number; segredo: string }) => mandar(eva, 'aceita', { pessoa: pessoa(eva), papel: 'leitor', escopos: ['capa'], alvo: c.n, segredo: c.segredo });
    expect((await aceitar(peloAdmin)).r).toEqual({ ok: false, erro: 'regra' });
    // o da dona segue valendo, e a lista inteira ainda confere
    expect((await ver(pelaDona))['ok']).toBe(true);
    expect((await aceitar(pelaDona)).r['ok']).toBe(true);
    await excluir('eva-x13@exemplo.local');
  });

  it('a conta excluída leva os espaços dela; a do coautor sai da lista e solta a lápide que esperava por ele', async () => {
    const esp = novoEspaco();
    const doc = novoDoc();
    const chave = novaChaveDeDocumento(doc);
    const [a1] = cadeia(ana.k.aparelho, doc, chave, 1);
    await enviar(ana.c, esp, [a1!]);
    papelDoLeo(esp, 'escritor');
    const claro = { tipo: 'fim' as const, retrato: { [a1!.aparelho]: { seq: 1, prova: provaDe(a1!.id) } }, documentos: null };
    const fim = montarEnvelope({ tipo: 'fim', doc, epoca: chave.epoca, aparelho: ana.k.aparelho.endereco, seq: 2, anterior: a1!.id, chave, identidade: ana.k.aparelho, conteudo: new Uint8Array(20), claro });
    expect(resultados((await enviar(ana.c, esp, [fim])).dados)[0]?.r).toBe('aceito');
    const doDoc = async () => {
      await ana.c.pedir('GET', `docs/mudancas?espaco=${esp}`);
      return Number(sql(`SELECT COUNT(*) FROM doc_envelopes WHERE doc = '${doc}'`));
    };
    passarAsHoras(esp);
    expect(await doDoc()).toBe(1); // a lápide espera o Leo
    await excluir('leo-x4@exemplo.local');
    expect(sql(`SELECT COUNT(*) FROM doc_membros WHERE papel <> 'dono'`)).toBe('0');
    expect(await doDoc()).toBe(0);
    expect(leo.c.cookie).not.toBe('');

    // e com a dona vai tudo, até a presença, os pedaços e as marcas
    const outro = novoDoc();
    const c2 = novaChaveDeDocumento(outro);
    const base = envelope({ aparelho: ana.k.aparelho, doc: outro, chave: c2, seq: 1, tipo: 'base' });
    await ana.c.pedir('POST', 'docs/base', { espaco: esp, id: base.id, parte: 0, partes: 1, b: b64(base.bytes) });
    await enviar(ana.c, esp, [envelope({ aparelho: ana.k.aparelho, doc: outro, chave: c2, seq: 2, anterior: base.id })]);
    await ana.c.pedir('POST', 'docs/presenca', { espaco: esp, envelope: b64(envelope({ aparelho: ana.k.aparelho, doc: outro, chave: c2, seq: 0, tipo: 'presenca' }).bytes) });
    const antes = linhas();
    for (const t of TABELAS.filter((x) => x !== 'doc_respostas')) expect(antes[t], t).toBeGreaterThan(0);
    await excluir('ana-x4@exemplo.local');
    expect(linhas()).toEqual(Object.fromEntries(TABELAS.map((t) => [t, 0])));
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

  it('o banco da X13-1 ganha as tabelas novas sem perder as contas', () => {
    const arquivo = novoArquivo();
    const antes = new Banco(arquivo, MIGRACOES.slice(0, 1));
    antes.executar(`INSERT INTO contas (nome, email) VALUES ('Ana', 'ana@exemplo.local')`);
    antes.fechar();
    const b = new Banco(arquivo);
    expect(b.valor('PRAGMA user_version')).toBe(MIGRACOES.length);
    expect(b.valor('SELECT nome FROM contas')).toBe('Ana');
    for (const tabela of ['redefinicoes', 'cadastros', 'id_pedidos', 'doc_espacos', 'doc_fins']) expect(b.valor(`SELECT COUNT(*) FROM ${tabela}`), tabela).toBe(0);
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

  it('uma transação dentro de outra: a que falha desfaz só a sua parte', () => {
    const b = new Banco(novoArquivo());
    const por = (nome: string) => b.executar(`INSERT INTO id_servidor (nome, valor) VALUES (?, 'y')`, nome);
    b.transacao(() => {
      por('antes');
      expect(() =>
        b.transacao(() => {
          por('dentro');
          throw new Error('no meio');
        }),
      ).toThrow('no meio');
      expect(b.emTransacao).toBe(true);
      b.transacao(() => por('depois'));
    });
    expect(b.emTransacao).toBe(false);
    expect(b.linhas('SELECT nome FROM id_servidor ORDER BY nome').map((l) => l['nome'])).toEqual(['antes', 'depois']);
    b.fechar();
  });
});
