// SPDX-License-Identifier: MPL-2.0
/**
 * O Servidor Ekfrase como segundo caminho (X13-8; `docs/protocolo/transporte/README.md` §5.13): a pessoa cuja conta é de outro servidor entra com o
 * código uma vez, pelo balcão, e os aparelhos dela passam a ser reconhecidos pela chave.
 */
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { apresentarAparelho, declararCaixa, epocaSeguinte, novaChaveDeDocumento, novaPessoa, novoAparelho, paraBase64url, publicasParaJson, revogarAparelho, type Identidade } from '@ekfrase/identidade';
import { idDaEntrada, montarEntrada, montarEnvelope, novoSegredoDeConvite, type EntradaDeMembros } from '@ekfrase/sincronia';
import { novoEspaco } from '@ekfrase/transporte';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { caminhosDaRede } from '../sistema/servidor/src/no.ts';
import { criarServidor, type Servidor } from '../sistema/servidor/src/index.ts';
import { AparelhoAoVivo } from './apoio-aovivo.ts';
import { Cliente, fazerChaves } from './apoio-protocolo.ts';
import { sqlNoServidor } from './sql-do-servidor.ts';

const pasta = mkdtempSync(join(tmpdir(), 'ekfrase-rede-'));
afterAll(() => rmSync(pasta, { recursive: true, force: true }));

describe('entrar no servidor da rede', { timeout: 30_000 }, () => {
  const arquivo = join(pasta, 'ekfrase.db');
  const erros: unknown[] = [];
  let s: Servidor;
  let raiz = '';
  beforeAll(async () => {
    s = criarServidor({ arquivo, nome: 'Casa', aoErrar: (e) => erros.push(e) });
    const { endereco, porta } = await s.ligar(0);
    raiz = `http://${endereco}:${porta}/api/v1/`;
  });
  afterAll(async () => {
    await s.desligar();
    expect(erros).toEqual([]);
  });
  const sql = (q: string) => sqlNoServidor(arquivo, q);
  const abertos: AparelhoAoVivo[] = [];
  beforeEach(() => void sql('DELETE FROM tentativas_entrada'));
  afterEach(() => abertos.splice(0).forEach((a) => a.fio.fechar()));

  /** Uma pessoa com conta em outro servidor, e quantos aparelhos quiser. */
  const pessoa = () => {
    const { identidade, kit: { semente } } = novaPessoa();
    const aparelhos: { quem: Identidade; certificado: unknown; revogacao: unknown }[] = [];
    const novo = (nome = 'Aparelho') => {
      const quem = novoAparelho().identidade;
      const a = { quem, certificado: apresentarAparelho(identidade, quem, nome), revogacao: null as unknown };
      aparelhos.push(a);
      return a;
    };
    const pedido = (codigo?: string, geracao = 1) => ({
      ...(codigo === undefined ? {} : { codigo }),
      caixa: declararCaixa(semente, geracao),
      aparelhos: aparelhos.map(({ certificado, revogacao }) => ({ certificado, revogacao })),
    });
    return { identidade, novo, pedido, aparelhos };
  };
  const abrir = async (quem: Identidade, como?: ConstructorParameters<typeof AparelhoAoVivo>[2]) => {
    const a = new AparelhoAoVivo(raiz, quem, como);
    abertos.push(a);
    return [a, await a.abrir()] as const;
  };
  const noBalcao = async (quem: Identidade, corpo: unknown, rota = 'rede/entrar', como: { endereco?: string } = {}) => {
    const [a, como2] = await abrir(quem, { rota: 'rede/entrar', ...como });
    expect(como2).toBe('aberto');
    return a.pedir('POST', rota, corpo);
  };
  const entra = async (quem: Identidade) => (await abrir(quem))[1];

  it('com o código uma vez, todos os aparelhos da pessoa são reconhecidos pela chave; sem ele, ninguém', async () => {
    const p = pessoa();
    const [um, dois] = [p.novo(), p.novo()];
    expect(await entra(um.quem)).toBe('recusado');
    expect(await noBalcao(um.quem, p.pedido())).toEqual({ status: 403, dados: { ok: false, erro: 'codigo_servidor' } });
    expect((await noBalcao(um.quem, p.pedido('AAAA-AAAA'))).dados['erro']).toBe('codigo_servidor');
    expect(sql('SELECT COUNT(*) FROM contas')).toBe('0');
    expect((await noBalcao(um.quem, p.pedido(s.codigo().toLowerCase()))).dados).toEqual({ ok: true, nova: true, aparelhos: 2 });
    expect([await entra(um.quem), await entra(dois.quem)]).toEqual(['aberto', 'aberto']);

    // o aparelho que a pessoa assinou depois entra sem o código, e o código novo não tira ninguém
    s.trocarCodigo();
    const tres = p.novo();
    expect(await entra(tres.quem)).toBe('recusado');
    expect((await noBalcao(tres.quem, p.pedido())).dados).toEqual({ ok: true, nova: false, aparelhos: 3 });
    expect(await entra(tres.quem)).toBe('aberto');
  });

  it('pelo fio, um aparelho pergunta pelos outros da mesma pessoa, com as revogações, e não pelos de ninguém mais', async () => {
    const [ana, eva] = [pessoa(), pessoa()];
    const [um, dois, tres, daEva] = [ana.novo(), ana.novo(), ana.novo(), eva.novo()];
    tres.revogacao = revogarAparelho(ana.identidade, tres.quem.endereco);
    await noBalcao(um.quem, ana.pedido(s.codigo()));
    await noBalcao(daEva.quem, eva.pedido(s.codigo()));
    const ver = async (quem: Identidade) => (await (await abrir(quem))[0].pedir('GET', 'docs/aparelhos')).dados['aparelhos'] as { certificado: unknown; revogacao: unknown }[];
    const daAna = await ver(dois.quem);
    expect(daAna).toHaveLength(3);
    for (const { certificado, revogacao } of [um, dois, tres]) expect(daAna).toContainEqual({ certificado, revogacao });
    expect(await ver(daEva.quem)).toEqual([{ certificado: daEva.certificado, revogacao: null }]);
  });

  it('dez códigos errados numa hora bloqueiam o lugar; perguntar sem código não conta', async () => {
    const p = pessoa();
    const { quem } = p.novo();
    for (let i = 0; i < 12; i++) expect((await noBalcao(quem, p.pedido())).dados['erro']).toBe('codigo_servidor');
    for (let i = 0; i < 10; i++) expect((await noBalcao(quem, p.pedido('ERRADO'))).dados['erro']).toBe('codigo_servidor');
    expect(await noBalcao(quem, p.pedido(s.codigo()))).toMatchObject({ status: 429, dados: { erro: 'bloqueado' } });
  });

  it('só vale para quem está do outro lado do fio: o certificado de outra pessoa ou de outro aparelho não serve', async () => {
    const [ana, eva] = [pessoa(), pessoa()];
    const daAna = ana.novo();
    const daEva = eva.novo();
    const codigo = s.codigo();
    const erro = async (quem: Identidade, corpo: unknown, como?: { endereco?: string }) => (await noBalcao(quem, corpo, 'rede/entrar', como)).dados['erro'];
    // a Eva tem o código e os certificados da Ana, que são públicos nos espaços das duas
    expect(await erro(daEva.quem, ana.pedido(codigo))).toBe('chaves');
    expect(await erro(daEva.quem, ana.pedido(codigo), { endereco: daAna.quem.endereco })).toBe('chaves');
    expect(await erro(daEva.quem, { ...ana.pedido(codigo), aparelhos: [...ana.pedido().aparelhos, ...eva.pedido().aparelhos] })).toBe('chaves');
    expect(await erro(daEva.quem, eva.pedido(codigo), { endereco: daAna.quem.endereco })).toBe('chaves');
    for (const ruim of [{}, { codigo }, { codigo, caixa: eva.pedido().caixa }, { codigo, caixa: eva.pedido().caixa, aparelhos: [] }, { ...eva.pedido(codigo), aparelhos: [null, 3, {}] }, 'x']) expect(await erro(daEva.quem, ruim)).toBe('chaves');
    expect(sql(`SELECT COUNT(*) FROM id_pessoas WHERE endereco IN ('${ana.identidade.endereco}', '${eva.identidade.endereco}')`)).toBe('0');
    // o aparelho alheio no meio da lista da Eva fica de fora
    expect((await noBalcao(daEva.quem, { ...eva.pedido(codigo), aparelhos: [...eva.pedido().aparelhos, ...ana.pedido().aparelhos] })).dados).toMatchObject({ ok: true, aparelhos: 1 });
  });

  it('o balcão não atende mais nada, só uma vez, e não conta como fio aberto', async () => {
    const p = pessoa();
    const { quem } = p.novo();
    expect((await noBalcao(quem, {}, 'docs/enviar')).status).toBe(404);
    const [a] = await abrir(quem, { rota: 'rede/entrar' });
    expect(s.aoVivo()).toBe(0);
    expect((await a.pedir('POST', 'rede/entrar', p.pedido())).status).toBe(403);
    await expect(a.pedir('POST', 'rede/entrar', p.pedido(s.codigo()))).rejects.toThrow('antes da resposta');
    expect((await fetch(`${raiz}rede/entrar`)).status).toBe(426);
    expect((await fetch(`${raiz}rede/entrar`, { method: 'POST' })).status).toBe(404);
  });

  it('a revogação que outro aparelho traz derruba o fio na hora, e o revogado não volta', async () => {
    const p = pessoa();
    const [um, roubado, nunca] = [p.novo(), p.novo(), p.novo()];
    const semONunca = { ...p.pedido(s.codigo()), aparelhos: p.pedido().aparelhos.slice(0, 2) };
    expect((await noBalcao(um.quem, semONunca)).dados).toMatchObject({ aparelhos: 2 });
    const [doLadrao] = await abrir(roubado.quem);
    for (const a of [roubado, nunca]) a.revogacao = revogarAparelho(p.identidade, a.quem.endereco);
    expect((await noBalcao(um.quem, p.pedido(undefined, 2))).dados).toEqual({ ok: true, nova: false, aparelhos: 1 });
    expect(await doLadrao.fechou()).toBe('recusado');
    expect(sql(`SELECT geracao FROM id_pessoas WHERE endereco = '${p.identidade.endereco}'`)).toBe('2');
    // sem contar da revogação, e também o que este servidor nunca tinha visto
    for (const a of [roubado, nunca]) {
      const calado = { ...p.pedido(), aparelhos: [{ certificado: a.certificado, revogacao: null }] };
      expect([await entra(a.quem), (await noBalcao(a.quem, calado)).dados['erro']]).toEqual(['recusado', 'revogado']);
    }
    // a geração de antes não volta
    expect((await noBalcao(um.quem, p.pedido())).dados['ok']).toBe(true);
    expect(sql(`SELECT geracao FROM id_pessoas WHERE endereco = '${p.identidade.endereco}'`)).toBe('2');
    // a revogação feita por outra pessoa não vale
    const q = pessoa();
    const dela = q.novo();
    dela.revogacao = revogarAparelho(p.identidade, dela.quem.endereco);
    expect((await noBalcao(dela.quem, q.pedido(s.codigo()))).dados).toMatchObject({ ok: true, aparelhos: 1 });
  });

  it('cabem 30 aparelhos: passando disso, sai o que a pessoa já não tem', async () => {
    const p = pessoa();
    const primeiro = p.novo();
    for (let i = 0; i < 29; i++) p.novo();
    expect((await noBalcao(primeiro.quem, p.pedido(s.codigo()))).dados).toMatchObject({ aparelhos: 30 });
    p.aparelhos.splice(5, 1);
    const novo = p.novo();
    expect((await noBalcao(novo.quem, p.pedido())).dados).toMatchObject({ aparelhos: 30 });
    expect([await entra(novo.quem), await entra(primeiro.quem)]).toEqual(['aberto', 'aberto']);
  });

  it('a conta da rede não tem senha: ninguém entra nela, e a pessoa que tem conta de verdade aqui não passa por fora da senha', async () => {
    const p = pessoa();
    const { quem } = p.novo();
    await noBalcao(quem, p.pedido(s.codigo()));
    const c = new Cliente(raiz);
    await c.pedir('GET', 'conta/eu');
    const email = `rede:${p.identidade.endereco}`;
    expect((await c.pedir('POST', 'conta/entrar', { email, entrar: paraBase64url(new Uint8Array(32)) })).dados).toMatchObject({ ok: false });
    expect(sql(`SELECT pela_rede FROM contas WHERE email = '${email}'`)).toBe('1');

    const k = await fazerChaves(c.desafio, 'uma senha comprida');
    expect((await c.pedir('POST', 'conta/criar', { nome: 'Bia', email: 'bia@exemplo.local', idioma: 'pt-BR', codigo: s.codigo(), chaves: k.chaves })).dados['ok']).toBe(true);
    const corpo = { codigo: s.codigo(), caixa: (k.chaves as { caixa: unknown }).caixa, aparelhos: [{ certificado: k.certificado, revogacao: null }] };
    expect(await noBalcao(k.aparelho, corpo)).toEqual({ status: 409, dados: { ok: false, erro: 'conta_daqui' } });
  });

  it('a pessoa trocada por outra, e o aparelho revogado de uma conta excluída, não voltam pelo balcão', async () => {
    const SENHA = 'uma senha comprida';
    const conta = async (email: string) => {
      const c = new Cliente(raiz);
      await c.pedir('GET', 'conta/eu');
      const k = await fazerChaves(c.desafio, SENHA);
      expect((await c.pedir('POST', 'conta/criar', { nome: 'Eva', email, idioma: 'pt-BR', codigo: s.codigo(), chaves: k.chaves })).dados['ok']).toBe(true);
      return { c, k, id: sql(`SELECT id FROM contas WHERE email = '${email}'`) };
    };
    const mostrar = (k: Awaited<ReturnType<typeof fazerChaves>>, ...aparelhos: unknown[]) => ({ codigo: s.codigo(), caixa: declararCaixa(k.semente, 1), aparelhos: aparelhos.map((certificado) => ({ certificado, revogacao: null })) });

    // sem o kit, a Eva recomeçou com uma pessoa nova: o computador perdido ainda tem as chaves da de antes
    const eva = await conta('eva@exemplo.local');
    sql(`UPDATE id_cofres SET trancado = 1 WHERE conta_id = ${eva.id}`);
    const nova = await fazerChaves(eva.c.desafio, SENHA, { kdf: eva.k.kdf });
    expect((await eva.c.pedir('POST', 'chaves/pessoa', { entrar: nova.chaves.entrar, chaves: nova.chaves })).dados['ok']).toBe(true);
    const contas = sql('SELECT COUNT(*) FROM contas');
    expect(await noBalcao(eva.k.aparelho, mostrar(eva.k, eva.k.certificado))).toEqual({ status: 409, dados: { ok: false, erro: 'revogado' } });
    expect([sql('SELECT COUNT(*) FROM contas'), await entra(eva.k.aparelho)]).toEqual([contas, 'recusado']);

    // a Bia excluiu a conta: ela pode voltar pela rede, mas o aparelho que tinha tirado, não, nem trazido por outro
    const bia = await conta('bia-saiu@exemplo.local');
    const roubado = novoAparelho().identidade;
    const doRoubado = apresentarAparelho(bia.k.pessoa, roubado, 'Roubado');
    sql(`INSERT INTO id_aparelhos (conta_id, endereco, pessoa, nome, certificado, criado, revogado_em) SELECT conta_id, '${roubado.endereco}', pessoa, 'Roubado', '{}', criado, datetime('now') FROM id_aparelhos WHERE conta_id = ${bia.id}`);
    sql(`UPDATE contas SET exclusao_pedida_em = datetime('now', '-8 days') WHERE id = ${bia.id}`);
    await new Cliente(raiz).pedir('GET', 'conta/eu');
    expect(sql(`SELECT COUNT(*) FROM contas WHERE id = ${bia.id}`)).toBe('0');
    expect((await noBalcao(roubado, mostrar(bia.k, doRoubado))).dados['erro']).toBe('revogado');
    expect((await noBalcao(bia.k.aparelho, mostrar(bia.k, bia.k.certificado, doRoubado))).dados).toEqual({ ok: true, nova: true, aparelhos: 1 });
    expect([await entra(bia.k.aparelho), await entra(roubado)]).toEqual(['aberto', 'recusado']);
  });

  it('a lista de membros anda pelo fio, avisa quem está ouvindo, e quem chega depois já é membro', async () => {
    const [ana, leo] = [pessoa(), pessoa()];
    const [daAna, daAna2] = [ana.novo(), ana.novo()];
    const doLeo = leo.novo();
    await noBalcao(daAna.quem, ana.pedido(s.codigo()));
    const [fio] = await abrir(daAna.quem);
    const [outro] = await abrir(daAna2.quem);
    const { nome: espaco, sal } = novoEspaco(ana.identidade.endereco);
    const doc = '019c0000-0000-7000-8000-000000000001';
    const chave = novaChaveDeDocumento(doc);
    const envelope = (quem: Identidade, seq = 1, anterior = '') =>
      montarEnvelope({ tipo: 'atualizacao', doc, epoca: chave.epoca, aparelho: quem.endereco, seq, anterior, chave, identidade: quem, conteudo: new Uint8Array([seq]) });
    const enviar = (a: AparelhoAoVivo, e: { bytes: Uint8Array }) => a.pedir('POST', 'docs/enviar', { espaco, sal, envelopes: [paraBase64url(e.bytes)] });
    expect((await enviar(fio, envelope(daAna.quem))).dados).toMatchObject({ resultados: [{ r: 'aceito' }] });

    // a lista que a Ana fez no servidor de sempre: o Leo entrou por um convite
    const registro: EntradaDeMembros[] = [];
    const por = (de: typeof daAna, acao: 'dono' | 'convite' | 'aceita' | 'sai', campos: Parameters<typeof montarEntrada>[4]) => {
      const u = registro.at(-1);
      registro.push(montarEntrada({ identidade: de.quem, certificado: de.certificado as never }, espaco, u ? { n: u.n, id: idDaEntrada(u) } : null, acao, campos));
    };
    const [publicasDaAna, publicasDoLeo] = [publicasParaJson(ana.identidade.publicas), publicasParaJson(leo.identidade.publicas)];
    por(daAna, 'dono', { pessoa: publicasDaAna, papel: 'dono', sal, epoca: 0 });
    await outro.ouvir(espaco);
    const levar = () => fio.pedir('POST', 'docs/membros', { espaco, registro });
    expect((await levar()).dados).toMatchObject({ ok: true, ficou: 'nova', n: 1 });
    expect([await outro.ateAgora(), await fio.ateAgora()]).toEqual([[{ tipo: 'lista', espaco }], []]);
    const c = novoSegredoDeConvite();
    por(daAna, 'convite', { papel: 'editor', codigo: c.codigo, ate: Date.now() + 60_000 });
    por(doLeo, 'aceita', { pessoa: publicasDoLeo, papel: 'editor', alvo: 2, segredo: paraBase64url(c.segredo) });
    expect((await levar()).dados).toMatchObject({ ficou: 'nova', n: 3 });
    expect((await outro.pedir('GET', `docs/membros?espaco=${espaco}`)).dados).toMatchObject({ ok: true, registro, papel: 'dono' });

    // o Leo só entra neste servidor agora, e já escreve no espaço
    await noBalcao(doLeo.quem, leo.pedido(s.codigo()));
    const [fioDoLeo] = await abrir(doLeo.quem);
    expect((await fioDoLeo.pedir('GET', `docs/membros?espaco=${espaco}`)).dados).toMatchObject({ papel: 'editor' });
    expect((await enviar(fioDoLeo, envelope(doLeo.quem))).dados).toMatchObject({ resultados: [{ r: 'aceito' }] });

    // quem sai também fica sabendo, e não vê mais nada
    await fioDoLeo.ouvir(espaco);
    await outro.ateAgora();
    por(daAna, 'sai', { pessoa: publicasDoLeo, epoca: epocaSeguinte(0, 1), chaves: [] });
    expect((await levar()).dados).toMatchObject({ ficou: 'nova', n: 4 });
    expect([await outro.ateAgora(), await fioDoLeo.ateAgora()]).toEqual([[{ tipo: 'lista', espaco }], [{ tipo: 'lista', espaco }]]);
    expect((await fioDoLeo.pedir('GET', `docs/membros?espaco=${espaco}`)).status).toBe(404);
    // a mesma lista de novo não avisa ninguém
    await levar();
    expect(await outro.ateAgora()).toEqual([]);
  });

  it('diz só os endereços da rede em que está, e nenhum se só atende este computador', () => {
    const placa = (address: string, mais: object = {}) => ({ address, family: 'IPv4', internal: false, netmask: '', mac: '', cidr: null, ...mais }) as never;
    const placas = { wifi: [placa('192.168.0.10'), placa('fe80::1', { family: 'IPv6' })], lo: [placa('127.0.0.1', { internal: true })], fora: [placa('200.1.2.3')] };
    expect(caminhosDaRede('0.0.0.0', 4747, placas)).toEqual([{ tipo: 'http', rede: 'local', url: 'http://192.168.0.10:4747/' }]);
    expect(caminhosDaRede('10.0.0.5', 80, placas)).toEqual([{ tipo: 'http', rede: 'local', url: 'http://10.0.0.5:80/' }]);
    expect(caminhosDaRede('127.0.0.1', 4747, placas)).toEqual([]);
  });
});
