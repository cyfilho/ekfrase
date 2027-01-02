// SPDX-License-Identifier: MPL-2.0
/**
 * A conta que muda de servidor (X13-9; `docs/protocolo/identidade/README.md` §17 a §19), no que só o Servidor Ekfrase tem: avisar o servidor que
 * ela deixou, a conta do segundo caminho que ganha senha, e a ida e a volta entre dois. Trazer a pessoa, que a ponte também faz, está na
 * `bateria-conta.ts` e na `bateria-membros.ts`.
 */
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  apresentarAparelho,
  assinarMudancaDeConta,
  declararCaixa,
  lerDescritor,
  novaChaveDeDocumento,
  novaPessoa,
  novoAparelho,
  paraBase64url,
  provarSessao,
  revogarAparelho,
  type CertificadoDeAparelho,
  type DeclaracaoDeCaixa,
  type Identidade,
  type Revogacao,
} from '@ekfrase/identidade';
import { montarEnvelope } from '@ekfrase/sincronia';
import { novoEspaco } from '@ekfrase/transporte';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { criarServidor, type Opcoes, type Servidor } from '../sistema/servidor/src/index.ts';
import { AparelhoAoVivo } from './apoio-aovivo.ts';
import { Cliente, entrarComSenha, fazerChaves, type Chaves, type Trazida } from './apoio-protocolo.ts';
import { sqlNoServidor } from './sql-do-servidor.ts';

const pasta = mkdtempSync(join(tmpdir(), 'ekfrase-mudar-'));
afterAll(() => rmSync(pasta, { recursive: true, force: true }));

const SENHA = 'a senha da Ana';
const PARA = 'https://ekfrase.com/';

interface Ligado {
  readonly s: Servidor;
  readonly arquivo: string;
  readonly raiz: string;
  readonly endereco: string;
  readonly sql: (q: string) => string;
}
type Dela = { readonly c: Cliente; readonly k: Chaves };

describe('a conta que muda de servidor', { timeout: 60_000 }, () => {
  const erros: unknown[] = [];
  let contador = 0;
  const ligar = async (arquivo = join(pasta, `${++contador}`, 'ekfrase.db'), mais: Partial<Opcoes> = {}): Promise<Ligado> => {
    const s = criarServidor({ arquivo, nome: 'Casa', aoErrar: (e) => erros.push(e), ...mais });
    const { endereco, porta } = await s.ligar(0);
    return { s, arquivo, raiz: `http://${endereco}:${porta}/api/v1/`, endereco: `http://${endereco}:${porta}/`, sql: (q) => sqlNoServidor(arquivo, q) };
  };
  let a: Ligado;
  let b: Ligado;
  beforeAll(async () => {
    [a, b] = [await ligar(), await ligar()];
  });
  const abertos: AparelhoAoVivo[] = [];
  beforeEach(() => [a, b].forEach((x) => x.sql('DELETE FROM tentativas_entrada')));
  afterEach(() => abertos.splice(0).forEach((x) => x.fio.fechar()));
  afterAll(async () => {
    for (const x of [a, b]) await x.s.desligar();
    expect(erros).toEqual([]);
  });

  const novo = async (onde: Ligado) => {
    const c = new Cliente(onde.raiz);
    await c.pedir('GET', 'conta/eu');
    return c;
  };
  const email = (nome: string) => `${nome}@exemplo.local`;
  const pedirCriar = (c: Cliente, nome: string, chaves: unknown, mais: object = {}) => c.pedir('POST', 'conta/criar', { nome, email: email(nome), idioma: 'pt-BR', chaves, ...mais });
  const criar = async (onde: Ligado, nome: string): Promise<Dela> => {
    const c = await novo(onde);
    const k = await fazerChaves(c, SENHA);
    const r = await pedirCriar(c, nome, k.chaves, { codigo: onde.s.codigo() });
    expect(r.dados['ok'], JSON.stringify(r.dados)).toBe(true);
    return { c, k };
  };
  const erroDe = (r: { status: number; dados: Record<string, unknown> }) => (r.dados['ok'] === true ? 'ok' : `${r.status} ${String(r.dados['erro'])}`);
  const mudar = async (c: Cliente, quem: Identidade, o: { para?: string; servidor?: string; mexer?: (p: object) => unknown } = {}) => {
    const { dados } = await c.pedir('POST', 'chaves/desafio', {});
    const pedido = assinarMudancaDeConta(quem, { servidor: o.servidor ?? c.servidor, para: o.para ?? PARA, desafio: String(dados['desafio']) });
    return c.pedir('POST', 'conta/mudar', { pedido: o.mexer ? o.mexer(pedido) : pedido });
  };
  const entrarPeloFio = async (onde: Ligado, quem: Identidade) => {
    const x = new AparelhoAoVivo(onde.raiz, quem);
    abertos.push(x);
    return [x, await x.abrir()] as const;
  };
  const contaDe = (onde: Ligado, k: Chaves) => onde.sql(`SELECT conta_id FROM id_pessoas WHERE endereco = '${k.pessoa.endereco}'`);
  /** O que a pessoa leva deste servidor, como o app junta: as declarações, e os aparelhos com as revogações. */
  const levar = async ({ c, k }: Dela): Promise<Trazida> => {
    const { dados } = await c.pedir('GET', 'chaves/aparelhos');
    const { geracao } = (await c.pedir('GET', 'chaves/eu')).dados['chaves'] as { geracao: number };
    const todas = Array.from({ length: geracao }, (_, i) => declararCaixa(k.semente, i + 1)) as DeclaracaoDeCaixa[];
    return {
      caixa: todas.at(-1)!,
      declaracoes: todas.slice(0, -1),
      aparelhos: (dados['aparelhos'] as { certificado: CertificadoDeAparelho; revogacao: Revogacao | null }[]).map(({ certificado, revogacao }) => ({ certificado, revogacao })),
    };
  };
  const guardarUm = async (c: Cliente, k: Chaves) => {
    const { nome: espaco, sal } = novoEspaco(k.pessoa.endereco);
    const doc = '019c0000-0000-7000-8000-00000000000a';
    const chave = novaChaveDeDocumento(doc);
    const e = montarEnvelope({ tipo: 'atualizacao', doc, epoca: chave.epoca, aparelho: k.aparelho.endereco, seq: 1, anterior: '', chave, identidade: k.aparelho, conteudo: new Uint8Array([1]) });
    expect((await c.pedir('POST', 'docs/enviar', { espaco, sal, envelopes: [paraBase64url(e.bytes)] })).dados).toMatchObject({ resultados: [{ r: 'aceito' }] });
    return espaco;
  };

  it('o servidor que ela deixa guarda os documentos e os aparelhos, e só diz aonde ela foi a quem acerta a senha ou estava nela', async () => {
    const ana = await criar(a, 'ana');
    const espaco = await guardarUm(ana.c, ana.k);
    const outro = await novo(a);
    expect((await entrarComSenha(outro, email('ana'), SENHA)).dados['ok']).toBe(true);
    const kdf = (await (await novo(a)).pedir('POST', 'conta/parametros', { email: email('ana') })).dados;

    expect((await mudar(ana.c, ana.k.pessoa)).dados).toEqual({ ok: true, mudou_para: PARA });

    // as sessões que já estavam abertas ficam sabendo, em toda rota que pede a conta
    for (const c of [ana.c, outro]) {
      expect((await c.pedir('GET', 'conta/eu')).dados).toMatchObject({ conta: null, mudou_para: PARA });
      for (const rota of ['chaves/eu', 'chaves/aparelhos', 'docs/espacos', `docs/fronteira?espaco=${espaco}`]) {
        expect(await c.pedir('GET', rota), rota).toEqual({ status: 409, dados: { ok: false, erro: 'conta_mudou', para: PARA } });
      }
    }
    // e repetir, depois de uma resposta que se perdeu, diz o mesmo
    expect(await mudar(ana.c, ana.k.pessoa, { para: 'https://outro.exemplo/' })).toEqual({ status: 409, dados: { ok: false, erro: 'conta_mudou', para: PARA } });

    // com a senha certa, entrar diz aonde ela foi; com a errada, a resposta é a de um e-mail sem conta, e o sal não mudou
    const d = await novo(a);
    expect((await d.pedir('POST', 'conta/parametros', { email: email('ana') })).dados).toEqual(kdf);
    expect(await entrarComSenha(d, email('ana'), SENHA)).toEqual({ status: 409, dados: { ok: false, erro: 'conta_mudou', para: PARA } });
    expect(await entrarComSenha(d, email('ana'), 'outra senha')).toEqual(await entrarComSenha(d, email('ninguem'), 'outra senha'));
    expect((await d.pedir('GET', 'conta/eu')).dados).not.toHaveProperty('mudou_para');
    // errar muito bloqueia como sempre: esta resposta não serve para adivinhar a senha
    for (let i = 0; i < 10; i++) await entrarComSenha(d, email('ana'), 'outra senha');
    expect(erroDe(await entrarComSenha(d, email('ana'), SENHA))).toBe('429 bloqueado');

    // o aparelho dela segue entrando pela chave, com os documentos no lugar
    const [fio, como] = await entrarPeloFio(a, ana.k.aparelho);
    expect(como).toBe('aberto');
    expect((await fio.pedir('GET', 'docs/espacos')).dados['espacos']).toEqual([expect.objectContaining({ espaco })]);
    // e o que é da senha saiu daqui
    const conta = contaDe(a, ana.k);
    expect(a.sql(`SELECT email || ' ' || pela_rede || ' ' || (senha_hash IS NULL) FROM contas WHERE id = ${conta}`)).toBe(`rede:${ana.k.pessoa.endereco} 1 1`);
    expect(a.sql(`SELECT (SELECT COUNT(*) FROM id_cofres WHERE conta_id = ${conta}) + (SELECT COUNT(*) FROM id_aparelhos WHERE conta_id = ${conta} AND guarda IS NOT NULL)`)).toBe('0');

    // ninguém fica com o e-mail dela enquanto ela pode voltar
    const r = await criarComoOutro('ana');
    expect(r).toBe('409 email_usado');
    async function criarComoOutro(nome: string) {
      const c = await novo(a);
      return erroDe(await pedirCriar(c, nome, (await fazerChaves(c, SENHA)).chaves, { codigo: a.s.codigo() }));
    }
  });

  it('quem marcou "lembrar" também fica sabendo depois de o servidor desligar e ligar', async () => {
    const arquivo = join(pasta, 'religa', 'ekfrase.db');
    let x = await ligar(arquivo);
    const ana = await criar(x, 'ana');
    await mudar(ana.c, ana.k.pessoa);
    await x.s.desligar();
    x = await ligar(arquivo);
    try {
      const c = new Cliente(x.raiz);
      c.lembrar = ana.c.lembrar;
      expect((await c.pedir('GET', 'conta/eu')).dados).toMatchObject({ conta: null, mudou_para: PARA });
    } finally {
      await x.s.desligar();
    }
  });

  it('só a pessoa, com a conta aberta, muda a conta: nem um aparelho sem a semente, nem um pedido repassado', async () => {
    const bia = await criar(a, 'bia');
    const eva = await criar(a, 'eva');
    const fica = async () => expect((await bia.c.pedir('GET', 'conta/eu')).dados['conta']).toMatchObject({ email: email('bia') });
    const p = bia.k.pessoa;

    // o aparelho roubado, com a sessão aberta: ele tem o par dele, e não a chave da pessoa
    expect(erroDe(await mudar(bia.c, bia.k.aparelho))).toBe('403 assinatura');
    expect(erroDe(await mudar(bia.c, bia.k.aparelho, { mexer: (x) => ({ ...x, pessoa: p.endereco }) }))).toBe('403 assinatura');
    // a pessoa de outra conta, e o kit sem a sessão
    expect(erroDe(await mudar(bia.c, eva.k.pessoa))).toBe('403 assinatura');
    expect(erroDe(await mudar(await novo(a), p))).toBe('401 login');
    // o pedido que ela assinou para outro servidor, e o de um app que não diz para qual é
    expect(erroDe(await mudar(bia.c, p, { servidor: (await novo(b)).servidor }))).toBe('409 outro_servidor');
    expect(erroDe(await mudar(bia.c, p, { mexer: (x) => ({ ...x, servidor: undefined }) }))).toBe('400 versao');
    // mexer no endereço, um campo a mais, um endereço que não é da web, nenhum pedido
    for (const mexer of [(x: object) => ({ ...x, para: 'https://mau.exemplo/' }), (x: object) => ({ ...x, mais: 1 }), (x: object) => ({ ...x, para: 'javascript:alert(1)' }), () => 'sim', () => null]) {
      expect(erroDe(await mudar(bia.c, p, { mexer })), String(mexer)).toBe('403 assinatura');
    }
    // um desafio vale uma vez, mesmo quando deu errado
    const desafio = String((await bia.c.pedir('POST', 'chaves/desafio', {})).dados['desafio']);
    const pedido = assinarMudancaDeConta(p, { servidor: bia.c.servidor, para: PARA, desafio });
    expect(erroDe(await bia.c.pedir('POST', 'conta/mudar', { pedido: { ...pedido, v: 2 } }))).toBe('403 assinatura');
    expect(erroDe(await bia.c.pedir('POST', 'conta/mudar', { pedido }))).toBe('403 assinatura');
    await fica();
    // com a senha refeita pelo e-mail e o cofre ainda trancado, a conta fica onde está
    a.sql(`UPDATE id_cofres SET trancado = 1 WHERE conta_id = ${contaDe(a, bia.k)}`);
    expect(erroDe(await mudar(bia.c, p))).toBe('409 trancado');
    await fica();
  });

  it('vai e volta: cada servidor fica com a conta sem senha enquanto a outra vale, e quem saiu no meio do caminho não volta', async () => {
    const noA = await criar(a, 'lia');
    const espaco = await guardarUm(noA.c, noA.k);
    const perdido = novoAparelho().identidade;
    const celular = novoAparelho().identidade;
    const entrarCom = async (onde: Ligado, aparelho: Identidade, nome: string) => {
      const c = await novo(onde);
      const r = await entrarComSenha(c, email('lia'), SENHA);
      if (r.dados['ok'] !== true) return erroDe(r);
      return erroDe(await c.pedir('POST', 'chaves/aparelhos', { certificado: apresentarAparelho(noA.k.pessoa, aparelho, nome), prova: provarSessao(aparelho, c.desafio) }));
    };
    expect([await entrarCom(a, perdido, 'Perdido'), await entrarCom(a, celular, 'Celular')]).toEqual(['ok', 'ok']);

    // a ida: a conta nasce no B com tudo, e só depois o A fica sabendo
    const cB = await novo(b);
    const kB = await fazerChaves(cB, SENHA, { semente: noA.k.semente, aparelho: noA.k.aparelho, trazida: await levar(noA) });
    expect(erroDe(await pedirCriar(cB, 'lia', kB.chaves))).toBe('403 codigo_servidor');
    expect(erroDe(await pedirCriar(cB, 'lia', kB.chaves, { codigo: b.s.codigo() }))).toBe('ok');
    expect((await mudar(noA.c, noA.k.pessoa, { para: b.endereco })).dados['mudou_para']).toBe(b.endereco);
    expect([await entrarCom(a, celular, 'Celular'), await entrarCom(b, celular, 'Celular')]).toEqual(['409 conta_mudou', 'ok']);

    // no B, o aparelho perdido sai da conta
    const revogacao = revogarAparelho(noA.k.pessoa, perdido.endereco);
    const { dados: dosAparelhos } = await cB.pedir('GET', 'chaves/aparelhos');
    const ficam = (dosAparelhos['aparelhos'] as { endereco: string; certificado: { aparelho: { cifrar: string } } }[]).filter((x) => x.endereco !== perdido.endereco);
    const entregas = ficam.map((x) => ({ para: x.endereco, caixa: paraBase64url(new Uint8Array(120)) }));
    const rev = await cB.pedir('POST', 'chaves/aparelhos/revogar', { entrar_atual: kB.chaves.entrar, revogacao, caixa: declararCaixa(noA.k.semente, 2), entregas });
    expect(erroDe(rev)).toBe('ok');

    // a volta: o A já a conhece e não pede o código; a conta é a mesma, com os documentos, e a senha é outra
    const volta = await novo(a);
    const outraSenha = 'outra senha da Lia';
    const k = await fazerChaves(volta, outraSenha, { semente: noA.k.semente, aparelho: noA.k.aparelho, trazida: await levar({ c: cB, k: noA.k }) });
    const antes = contaDe(a, noA.k);
    const r = await pedirCriar(volta, 'lia', k.chaves);
    expect(r.dados, JSON.stringify(r.dados)).toMatchObject({ ok: true, conta: { email: email('lia') }, chaves: { geracao: 2 } });
    expect(contaDe(a, noA.k)).toBe(antes);
    expect((await volta.pedir('GET', 'docs/espacos')).dados['espacos']).toEqual([expect.objectContaining({ espaco })]);
    expect((await mudar(cB, noA.k.pessoa, { para: a.endereco })).dados['mudou_para']).toBe(a.endereco);

    // a senha de antes do A não abre mais, a sessão que tinha ficado lá também não, e o aparelho perdido não entra em nenhum dos dois
    expect(await entrarCom(a, celular, 'Celular')).toBe('401 dados');
    expect((await noA.c.pedir('GET', 'conta/eu')).dados['conta']).toBeNull();
    expect(erroDe(await entrarComSenha(await novo(a), email('lia'), outraSenha))).toBe('ok');
    expect(erroDe(await entrarComSenha(await novo(b), email('lia'), SENHA))).toBe('409 conta_mudou');
    for (const onde of [a, b]) {
      expect([(await entrarPeloFio(onde, perdido))[1], (await entrarPeloFio(onde, noA.k.aparelho))[1]]).toEqual(['recusado', 'aberto']);
    }
    // a declaração de antes, trazida por um app atrasado, não desfaz a revogação
    const atrasado = await novo(b);
    const kAtrasado = await fazerChaves(atrasado, SENHA, { semente: noA.k.semente, aparelho: celular });
    expect(erroDe(await pedirCriar(atrasado, 'lia', kAtrasado.chaves))).toBe('409 geracao');
    expect(b.sql(`SELECT pela_rede || ' ' || p.geracao FROM contas c JOIN id_pessoas p ON p.conta_id = c.id WHERE p.endereco = '${noA.k.pessoa.endereco}'`)).toBe('1 2');
  });

  it('a conta do segundo caminho ganha senha sem o código do servidor, e só com o pedido da própria pessoa', async () => {
    const { identidade: pessoa, kit } = novaPessoa();
    const aparelho = novoAparelho().identidade;
    const certificado = apresentarAparelho(pessoa, aparelho, 'Notebook');
    const balcao = new AparelhoAoVivo(a.raiz, aparelho, { rota: 'rede/entrar' });
    abertos.push(balcao);
    await balcao.abrir();
    const caixa = declararCaixa(kit.semente, 1);
    expect((await balcao.pedir('POST', 'rede/entrar', { codigo: a.s.codigo(), caixa, aparelhos: [{ certificado, revogacao: null }] })).dados).toMatchObject({ ok: true, nova: true });

    const c = await novo(a);
    const k = await fazerChaves(c, SENHA, { semente: kit.semente, aparelho, trazida: { caixa, declaracoes: [], aparelhos: [] } });
    // quem só viu os papéis dela, que são públicos nos espaços dos dois, recebe a mesma resposta de um desconhecido sem o código
    const intruso = await fazerChaves(c, SENHA);
    const mentira = { ...intruso.chaves, pedido: { ...intruso.chaves.pedido, pessoa: pessoa.endereco } };
    expect(erroDe(await pedirCriar(c, 'intruso', mentira))).toBe('403 codigo_servidor');
    expect(erroDe(await pedirCriar(c, 'intruso', intruso.chaves))).toBe('403 codigo_servidor');
    expect(erroDe(await pedirCriar(c, 'rui', k.chaves))).toBe('ok');
    expect(a.sql(`SELECT COUNT(*) || ' ' || MAX(pela_rede) || ' ' || MAX(email) FROM contas c JOIN id_pessoas p ON p.conta_id = c.id WHERE p.endereco = '${pessoa.endereco}'`)).toBe(`1 0 ${email('rui')}`);
    expect(erroDe(await entrarComSenha(await novo(a), email('rui'), SENHA))).toBe('ok');
    // o balcão não passa mais por cima da senha
    const deNovo = new AparelhoAoVivo(a.raiz, aparelho, { rota: 'rede/entrar' });
    abertos.push(deNovo);
    await deNovo.abrir();
    expect((await deNovo.pedir('POST', 'rede/entrar', { caixa, aparelhos: [{ certificado, revogacao: null }] })).dados['erro']).toBe('conta_daqui');
  });

  it('o nome vem da chave e do endereço que o dono deu, nunca do pedido', async () => {
    const x = await ligar(undefined, { caminhos: () => [{ tipo: 'http', rede: 'local', url: 'http://192.168.0.10:4747/' }, { tipo: 'http', rede: 'internet', url: 'https://escola.exemplo/' }] });
    try {
      const c = await novo(x);
      expect(c.servidor).toMatch(/^no:[0-9a-f]{32}$/);
      const { descritor } = (await (await fetch(`${x.raiz}no`)).json()) as { descritor: unknown };
      expect(c.servidor).toBe(`no:${lerDescritor(descritor)!.endereco}`);
      const tentar = async (servidor: string) => erroDe(await pedirCriar(c, 'nome', (await fazerChaves({ desafio: c.desafio, servidor }, SENHA)).chaves, { codigo: x.s.codigo() }));
      for (const outro of ['http://192.168.0.10:4747', new URL(x.raiz).origin, 'https://outra.exemplo', (await novo(a)).servidor]) expect(await tentar(outro), outro).toBe('409 outro_servidor');
      expect(x.sql('SELECT COUNT(*) FROM contas')).toBe('0');
      expect(await tentar('https://escola.exemplo')).toBe('ok');
    } finally {
      await x.s.desligar();
    }
  });
});
