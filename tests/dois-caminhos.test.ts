// SPDX-License-Identifier: MPL-2.0
/**
 * Os dois caminhos ao mesmo tempo (X13-8; `docs/protocolo/transporte/README.md` §5.13): a nuvem e um servidor na rede da pessoa. A internet cai,
 * os aparelhos seguem juntos pela rede, ela volta, e tudo chega à nuvem. Os dois são Servidores Ekfrase de verdade.
 */
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { apresentarAparelho, chaveDeCaixa, chaveiroDaPessoa, declararCaixa, lerDescritor, novaPessoa, novoAparelho, publicasParaJson, type Identidade } from '@ekfrase/identidade';
import { ArmazemMemoria, Documento, montarEntrada, PorteiroSimples } from '@ekfrase/sincronia';
import {
  entrarNaRede,
  lembrancaNaMemoria,
  LigacaoAoVivo,
  novoEspaco,
  novoParX25519,
  Sincronizador,
  soqueteWeb,
  TransportePonte,
  type Lembranca,
  type ListaDoEspaco,
  type OpcoesDasListas,
  type RespostaDaPonte,
} from '@ekfrase/transporte';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { criarServidor, type Servidor } from '../sistema/servidor/src/index.ts';
import { AparelhoAoVivo, enderecoDoFio } from './apoio-aovivo.ts';
import { sqlNoServidor } from './sql-do-servidor.ts';

const pasta = mkdtempSync(join(tmpdir(), 'ekfrase-dois-'));
afterAll(() => rmSync(pasta, { recursive: true, force: true }));

interface Lugar {
  readonly s: Servidor;
  readonly raiz: string;
  /** A chave do fio e o endereço, do descritor que ele assinou. */
  readonly chave: Uint8Array;
  readonly no: string;
  readonly sql: (q: string) => string;
}

describe('a nuvem e o servidor da rede juntos', { timeout: 30_000 }, () => {
  let nuvem: Lugar;
  let rede: Lugar;
  const erros: unknown[] = [];
  const lugar = async (nome: string): Promise<Lugar> => {
    const arquivo = join(pasta, nome, 'ekfrase.db');
    const s = criarServidor({ arquivo, nome, aoErrar: (e) => erros.push(e) });
    const { endereco, porta } = await s.ligar(0);
    const raiz = `http://${endereco}:${porta}/api/v1/`;
    const no = lerDescritor(((await (await fetch(`${raiz}no`)).json()) as { descritor: unknown }).descritor)!;
    return { s, raiz, chave: no.publicas.cifrar, no: no.endereco, sql: (q) => sqlNoServidor(arquivo, q) };
  };
  beforeAll(async () => {
    nuvem = await lugar('nuvem');
    rede = await lugar('rede');
  });
  const abertos: Array<() => unknown> = [];
  afterEach(async () => {
    for (const f of abertos.splice(0).reverse()) await f();
  });
  afterAll(async () => {
    await nuvem.s.desligar();
    await rede.s.desligar();
    expect(erros).toEqual([]);
  });

  const parDe = (ap: Identidade) => ({ segredo: ap.segredos.cifrar, publica: ap.publicas.cifrar });
  const balcao = (l: Lugar) => soqueteWeb(enderecoDoFio(l.raiz).replace(/fio$/, 'rede/entrar'));

  /** Uma pessoa com dois aparelhos, conhecida nos servidores pedidos. */
  async function pessoa(...onde: Lugar[]) {
    const { identidade, kit: { semente } } = novaPessoa();
    const aparelhos = [novoAparelho().identidade, novoAparelho().identidade] as const;
    const certificados = aparelhos.map((a, i) => apresentarAparelho(identidade, a, `Computador ${i + 1}`));
    const pedido = { caixa: declararCaixa(semente, 1), aparelhos: certificados.map((certificado) => ({ certificado, revogacao: null })) };
    const entrar = (l: Lugar, codigo?: string) => entrarNaRede({ abrir: () => balcao(l), eu: aparelhos[0].endereco, chave: parDe(aparelhos[0]), servidor: l.chave, pedido: { ...pedido, ...(codigo ? { codigo } : {}) } });
    for (const l of onde) expect(await entrar(l, l.s.codigo())).toMatchObject({ ok: true });
    return { identidade, semente, aparelhos, certificados, entrar };
  }
  type Pessoa = Awaited<ReturnType<typeof pessoa>>;

  const ligacaoDaRede = (ap: Identidade, o: { servidor?: Uint8Array; apresentar?: () => Promise<boolean> } = {}) =>
    new LigacaoAoVivo({
      abrir: () => soqueteWeb(enderecoDoFio(rede.raiz)),
      eu: ap.endereco,
      chave: parDe(ap),
      lembranca: lembrancaNaMemoria(),
      servidor: o.servidor ?? rede.chave,
      esperas: [50],
      ...(o.apresentar ? { apresentar: o.apresentar } : {}),
    });

  /** O app inteiro num aparelho, com os dois caminhos. `internet.tem` liga e desliga a nuvem dele. */
  async function app(p: Pessoa, qual: 0 | 1, o: { espaco?: ReturnType<typeof novoEspaco>; id?: string; so?: 'nuvem' | 'rede'; listas?: OpcoesDasListas; cada?: number; de?: Pessoa } = {}) {
    const ap = p.aparelhos[qual];
    const dono = o.de ?? p;
    const espaco = o.espaco ?? novoEspaco(dono.identidade.endereco);
    const id = o.id ?? `${crypto.randomUUID()}`;
    const internet = { tem: true };
    const lembranca: Lembranca = lembrancaNaMemoria();
    const porteiro = new PorteiroSimples();
    for (const q of new Set([p, dono])) {
      for (const c of q.certificados) porteiro.apresentar(c);
      porteiro.definirPapel(q.identidade.endereco, q === dono ? 'dono' : 'editor');
    }
    const armazem = new ArmazemMemoria();
    const doc = await Documento.abrir({ id, tipo: 'nota', identidade: ap, chaveiro: chaveiroDaPessoa(id, new Map([[1, chaveDeCaixa(dono.semente, 1).segredo]])), porteiro, armazem, agrupar: 5 });
    const caminhos: TransportePonte[] = [];
    if (o.so !== 'rede') {
      // a nuvem por consultas curtas, como o ekfrase.com
      const fio = new AparelhoAoVivo(nuvem.raiz, ap);
      expect(await fio.abrir()).toBe('aberto');
      abertos.push(() => fio.fio.fechar());
      const pedir = async (m: 'GET' | 'POST', r: string, corpo?: unknown) => (internet.tem ? ((await fio.pedir(m, r, corpo)).dados as RespostaDaPonte) : { ok: false as const, erro: 'rede' });
      caminhos.push(new TransportePonte({ pedir, eu: ap.endereco, temConta: () => true, online: () => internet.tem, lembranca, acompanhado: 100, sozinho: 100, depoisDoErro: 100 }));
    }
    const nunca = () => Promise.reject(new Error('a rede não usa o HTTP'));
    const aoVivo = ligacaoDaRede(ap);
    if (o.so !== 'nuvem') caminhos.push(new TransportePonte({ pedir: nunca, eu: ap.endereco, temConta: () => false, lembranca, aoVivo, rede: rede.no }));
    const sinc = new Sincronizador({ armazem, abrir: async (d) => (d === id ? doc : null), transportes: caminhos, ...(o.listas ? { listas: o.listas } : {}), ...(o.cada ? { mudancasPorBase: o.cada } : {}) });
    sinc.vigiar(doc);
    await sinc.abrirEspaco(espaco.nome, async () => [id], espaco.sal);
    abertos.push(() => sinc.fechar());
    const estado = () => Object.fromEntries(sinc.estado().caminhos.map((c) => [c.id, c.capacidade.porque]));
    const escrever = (t: string) => doc.mudar((y) => y.getText('t').insert(y.getText('t').length, t));
    return { doc, sinc, espaco, id, internet, lembranca, estado, escrever, texto: () => doc.y.getText('t').toString(), aoVivo };
  }
  const quantos = (l: Lugar, id: string) => Number(l.sql(`SELECT COUNT(*) FROM doc_envelopes WHERE doc = '${id}'`));

  it('a internet cai, os dois seguem juntos pela rede, ela volta, e tudo chega à nuvem', async () => {
    const ana = await pessoa(nuvem, rede);
    const a = await app(ana, 0);
    a.escrever('era');
    await vi.waitFor(() => expect(a.estado()).toEqual({ ponte: 'ligado', rede: 'ao-vivo' }));
    await vi.waitFor(() => expect([quantos(nuvem, a.id), quantos(rede, a.id)]).toEqual([1, 1]));
    const b = await app(ana, 1, { espaco: a.espaco, id: a.id });
    await vi.waitFor(() => expect(b.texto()).toBe('era'));
    await vi.waitFor(() => expect(b.estado()['rede']).toBe('ao-vivo'));

    a.internet.tem = b.internet.tem = false;
    await vi.waitFor(() => expect([a.estado(), b.estado()]).toEqual([{ ponte: 'sem-internet', rede: 'ao-vivo' }, { ponte: 'sem-internet', rede: 'ao-vivo' }]));
    a.escrever(' uma');
    await vi.waitFor(() => expect(b.texto()).toBe('era uma'));
    b.escrever(' vez');
    await vi.waitFor(() => expect(a.texto()).toBe('era uma vez'));
    expect(quantos(nuvem, a.id)).toBe(1);

    // só um deles volta à internet, e leva o que o outro escreveu
    a.internet.tem = true;
    await vi.waitFor(() => expect(quantos(nuvem, a.id)).toBe(3));
    const c = await app(ana, 1, { espaco: a.espaco, id: a.id, so: 'nuvem' });
    await vi.waitFor(() => expect(c.texto()).toBe('era uma vez'));
  });

  it('a rede cai, a nuvem segue, e o servidor da rede recebe o que perdeu quando volta', async () => {
    const ana = await pessoa(nuvem);
    // (o servidor da rede ainda não conhece a pessoa)
    const a = await app(ana, 0);
    a.escrever('só na nuvem');
    await vi.waitFor(() => expect(quantos(nuvem, a.id)).toBe(1));
    await vi.waitFor(() => expect(a.estado()).toEqual({ ponte: 'ligado', rede: 'aparelho-recusado' }));
    expect(await ana.entrar(rede, rede.s.codigo())).toMatchObject({ ok: true, nova: true });
    a.aoVivo.acordar();
    await vi.waitFor(() => expect(quantos(rede, a.id)).toBe(1));
    expect(a.sinc.temNuvem).toBe(true);
  });

  it('o que se lembra é de cada servidor, e só a nuvem conta as 48 h', async () => {
    const ana = await pessoa(nuvem, rede);
    const a = await app(ana, 0);
    a.escrever('oi');
    const eu = ana.aparelhos[0].endereco;
    const dela = rede.no;
    // (é a fronteira que diz se o servidor poda, e a do espaço que acaba de nascer ainda não existe)
    await vi.waitFor(() => expect([quantos(nuvem, a.id), quantos(rede, a.id)]).toEqual([1, 1]));
    a.sinc.trocarDeNovo();
    await vi.waitFor(() => expect([a.lembranca.ler(`ekfrase.docs.poda:${eu}`), a.lembranca.ler(`ekfrase.docs.poda:${eu}:${dela}`)]).toEqual(['1', '1']));
    await vi.waitFor(() => expect(Number(a.lembranca.ler(`ekfrase.docs.cursor:${eu}:${a.espaco.nome}:${dela}`))).toBeGreaterThan(0));
    expect(a.lembranca.ler(`ekfrase.docs.ciclo:${eu}:${dela}`)).toBeNull();
    const so = await app(ana, 0, { so: 'rede' });
    so.escrever('oi');
    await vi.waitFor(() => expect(quantos(rede, so.id)).toBe(1));
    expect(so.sinc.temNuvem).toBe(false);
  });

  it('a base que podou num servidor sobe ao outro, também pela mão de outro aparelho', async () => {
    const ana = await pessoa(nuvem, rede);
    const a = await app(ana, 0, { cada: 5 });
    const b = await app(ana, 1, { espaco: a.espaco, id: a.id });
    await vi.waitFor(() => expect([a.estado()['rede'], b.estado()['rede']]).toEqual(['ao-vivo', 'ao-vivo']));
    a.escrever('começo ');
    await vi.waitFor(() => expect(quantos(rede, a.id)).toBe(1));
    a.sinc.trocarDeNovo();
    await vi.waitFor(() => expect(a.lembranca.ler(`ekfrase.docs.poda:${ana.aparelhos[0].endereco}:${rede.no}`)).toBe('1'));
    a.internet.tem = b.internet.tem = false;
    await vi.waitFor(() => expect(a.estado()['ponte']).toBe('sem-internet'));
    for (let i = 0; i < 12; i++) {
      a.escrever(`${i} `);
      await a.doc.descarregar();
    }
    const tudo = a.texto();
    await vi.waitFor(() => expect(Number(rede.sql(`SELECT COALESCE(MAX(podou), 0) FROM doc_bases WHERE doc = '${a.id}'`))).toBeGreaterThan(0));
    // o segundo computador entra de novo, sem nada, só pela rede; o primeiro nunca volta à internet
    const c = await app(ana, 1, { espaco: a.espaco, id: a.id });
    c.internet.tem = false;
    await vi.waitFor(() => expect(c.texto()).toBe(tudo));
    c.internet.tem = true;
    await vi.waitFor(() => expect(Number(nuvem.sql(`SELECT COUNT(*) FROM doc_bases WHERE doc = '${a.id}'`))).toBeGreaterThan(0));
    const d = await app(ana, 1, { espaco: a.espaco, id: a.id, so: 'nuvem' });
    await vi.waitFor(() => expect(d.texto()).toBe(tudo));
  });

  it('o servidor que não reconhece o aparelho recebe a apresentação dele, uma vez por recusa', async () => {
    const leo = await pessoa(rede);
    // o aparelho novo de uma pessoa que o servidor já conhece entra sem o código
    const ouvinte = { mudou: vi.fn(), presenca: vi.fn(), lista: vi.fn(), aoMudar: vi.fn() };
    const ana = await pessoa();
    const apresentar = vi.fn(async () => (await ana.entrar(rede))?.ok === true);
    const recusada = ligacaoDaRede(ana.aparelhos[0], { apresentar });
    const uso = recusada.usar(ouvinte);
    abertos.push(() => uso.soltar());
    await vi.waitFor(() => expect(recusada.situacao()).toBe('recusada'));
    await vi.waitFor(() => expect(apresentar).toHaveBeenCalledTimes(1));
    expect(await ana.entrar(rede)).toEqual({ ok: false, erro: 'codigo_servidor' });
    const doLeo = ligacaoDaRede(leo.aparelhos[0], { apresentar });
    const outro = doLeo.usar(ouvinte);
    abertos.push(() => outro.soltar());
    await vi.waitFor(() => expect(doLeo.aberta()).toBe(true));
    // e quem conhece a pessoa abre logo depois da apresentação
    const bia = await pessoa(rede);
    rede.sql(`DELETE FROM id_aparelhos WHERE endereco = '${bia.aparelhos[1].endereco}'`);
    const volta = ligacaoDaRede(bia.aparelhos[1], { apresentar: async () => (await bia.entrar(rede))?.ok === true });
    const daBia = volta.usar(ouvinte);
    abertos.push(() => daBia.soltar());
    await vi.waitFor(() => expect(volta.aberta()).toBe(true));
  });

  it('um servidor sem a chave do descritor não passa, nem no fio nem no balcão', async () => {
    const ana = await pessoa(rede);
    const outra = novoParX25519().publica;
    const l = ligacaoDaRede(ana.aparelhos[0], { servidor: outra });
    const uso = l.usar({ mudou: vi.fn(), presenca: vi.fn(), lista: vi.fn(), aoMudar: vi.fn() });
    abertos.push(() => uso.soltar());
    await vi.waitFor(() => expect(l.situacao()).toBe('servidor-mudou'));
    expect(await ana.entrar({ ...rede, chave: outra }, rede.s.codigo())).toEqual({ ok: false, erro: 'servidor-mudou' });
  });

  it('a lista de membros vai ao servidor da rede e de lá ao outro aparelho', async () => {
    const [ana, leo] = [await pessoa(nuvem, rede), await pessoa(nuvem, rede)];
    const espaco = novoEspaco(ana.identidade.endereco);
    const quem = { identidade: ana.aparelhos[0], certificado: ana.certificados[0]! };
    const lista: ListaDoEspaco = {
      registro: [montarEntrada(quem, espaco.nome, null, 'dono', { pessoa: publicasParaJson(ana.identidade.publicas), papel: 'dono', sal: espaco.sal, epoca: 0 })],
      aparelhos: ana.certificados.map((certificado) => ({ certificado, revogacao: null })),
      declaracoes: [],
    };
    const guarda = (inicial: ListaDoEspaco | null, eu: Identidade) => {
      const g = { lista: inicial, recebeu: vi.fn(async (_: string, l: ListaDoEspaco) => void (g.lista = l)) };
      return { g, listas: { eu: eu.endereco, porteiro: () => null, ler: async () => g.lista, recebeu: g.recebeu } satisfies OpcoesDasListas };
    };
    const [daqui, dela] = [guarda(null, ana.aparelhos[0]), guarda(null, ana.aparelhos[1])];
    const a = await app(ana, 0, { espaco, listas: daqui.listas });
    const b = await app(ana, 1, { espaco, id: a.id, listas: dela.listas });
    await vi.waitFor(() => expect([a.estado()['rede'], b.estado()['rede']]).toEqual(['ao-vivo', 'ao-vivo']));
    a.escrever('de duas pessoas');
    await vi.waitFor(() => expect(b.texto()).toBe('de duas pessoas'));
    daqui.g.lista = lista;
    await a.sinc.listaMudou(espaco.nome);
    await vi.waitFor(() => expect(dela.g.lista?.registro).toEqual(lista.registro));
    expect([daqui.g.recebeu.mock.calls.length, dela.g.recebeu.mock.calls.length]).toEqual([0, 1]);
    // quem abre depois também a recebe, e o espaço que nasce já nasce com ela
    const novo = guarda(null, ana.aparelhos[1]);
    await app(ana, 1, { espaco, id: a.id, so: 'rede', listas: novo.listas });
    await vi.waitFor(() => expect(novo.g.lista?.registro).toEqual(lista.registro));

    // o espaço de quem não usa este servidor não vai por ele: a tela diz isso, e nada sobe
    const fora = await pessoa(nuvem);
    const l = await app(leo, 0, { de: fora, so: 'rede' });
    l.escrever('no espaço de outra pessoa');
    await vi.waitFor(() => expect(l.estado()).toEqual({ rede: 'nao-e-dali' }));
    await new Promise((ok) => setTimeout(ok, 300));
    expect([l.estado(), quantos(rede, l.id)]).toEqual([{ rede: 'nao-e-dali' }, 0]);
  });
});
