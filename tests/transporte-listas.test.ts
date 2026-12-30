// SPDX-License-Identifier: MPL-2.0

/**
 * X13-6: a LISTA DE MEMBROS pelos caminhos sem servidor (`docs/protocolo/transporte/README.md` §3 e §4): o pendrive a leva e ela vale
 * antes dos envelopes; o fio entre dois aparelhos a manda a quem ficou para trás, também em pedaços e com dois ramos; e o que passou
 * do marco de quem saiu não entra por nenhum deles, nem fica onde já estava.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  apresentarAparelho,
  Chaveiro,
  epocaSeguinte,
  novaChaveDeDocumento,
  novaPessoa,
  novoAparelho,
  paraBase64url,
  publicasParaJson,
} from '../packages/identidade/src/index.ts';
import {
  ArmazemMemoria,
  Documento,
  escolherRamo,
  idDaEntrada,
  juntarListas,
  lerRegistro,
  linhasDoMarco,
  montarEntrada,
  nomeDoEspacoDe,
  novoSegredoDeConvite,
  PorteiroDoEspaco,
  type CamposDaEntrada,
  type EntradaDeMembros,
  type EstadoDosMembros,
  type ListaDaPonte,
} from '../packages/sincronia/src/index.ts';
import {
  BANDA_ESTREITA,
  lerMensagem,
  lerPacote,
  ligacaoNaMemoria,
  Sincronizador,
  TransportePar,
  type ListaDoEspaco,
  type Transporte,
} from '../packages/transporte/src/index.ts';

function pessoa(nome: string) {
  const { identidade } = novaPessoa();
  const ap = novoAparelho().identidade;
  return { nome, endereco: identidade.endereco, publicas: publicasParaJson(identidade.publicas), ap, cert: apresentarAparelho(identidade, ap, `PC ${nome}`) };
}
type Pessoa = ReturnType<typeof pessoa>;
const [ana, bia, caio] = [pessoa('Ana'), pessoa('Bia'), pessoa('Caio')];
const SAL = paraBase64url(new Uint8Array(16).fill(7));
const ESPACO = nomeDoEspacoDe(ana.endereco, SAL) as string;
const DOC = '019f0000-0000-4000-8000-0000000000a1';
const E1 = epocaSeguinte(0, 1) as number;
const CHAVES = [E1, E1 + 1, E1 + 2].map((e) => novaChaveDeDocumento(DOC, e));

/** A lista `v: 1` de um espaço, assinada por quem cada teste quiser. */
class Registro {
  readonly entradas: EntradaDeMembros[] = [];
  constructor(entradas?: readonly EntradaDeMembros[]) {
    if (entradas) this.entradas.push(...entradas);
    else this.por(ana, 'dono', { pessoa: ana.publicas, papel: 'dono', sal: SAL, epoca: E1 });
  }
  por(quem: Pessoa, acao: EntradaDeMembros['acao'], campos: CamposDaEntrada = {}): this {
    const u = this.entradas.at(-1);
    this.entradas.push(montarEntrada({ identidade: quem.ap, certificado: quem.cert }, ESPACO, u ? { n: u.n, id: idDaEntrada(u) } : null, acao, campos, 1_000));
    return this;
  }
  entrar(quem: Pessoa, papel: 'editor' | 'leitor' = 'editor'): this {
    const { segredo, codigo } = novoSegredoDeConvite();
    this.por(ana, 'convite', { papel, codigo, ate: 5_000 });
    return this.por(quem, 'aceita', { pessoa: quem.publicas, papel, alvo: this.entradas.length, segredo: paraBase64url(segredo) });
  }
  copia = () => new Registro(this.entradas);
  estado(): EstadoDosMembros {
    const r = lerRegistro(ESPACO, this.entradas);
    if (!r.ok) throw new Error(`lista recusada: ${r.erro} na ${r.n}`);
    return r.estado as EstadoDosMembros;
  }
}

/** Um aparelho com o espaço compartilhado aberto e a lista que ele tem (o papel do app: juntar e avisar o sincronizador). */
class Aparelho {
  readonly armazem: ArmazemMemoria;
  readonly porteiro = new PorteiroDoEspaco(ana.endereco);
  readonly chaveiro = new Chaveiro(DOC);
  readonly quem: Pessoa;
  lista: ListaDaPonte;
  estado: EstadoDosMembros;
  chegaram = 0;
  sinc!: Sincronizador;
  #doc: Documento | null = null;

  constructor(quem: Pessoa, r: Registro, conhece: readonly Pessoa[] = [ana, bia, caio], armazem = new ArmazemMemoria()) {
    this.quem = quem;
    this.armazem = armazem;
    this.lista = { registro: r.entradas, aparelhos: conhece.map((p) => ({ certificado: p.cert, revogacao: null })), declaracoes: [], nomes: {} };
    this.estado = r.estado();
    for (const p of conhece) this.porteiro.apresentar(p.cert);
    this.porteiro.usarLista(this.estado);
    vivos.push(this);
  }
  async doc(): Promise<Documento> {
    this.#chaves();
    this.#doc ??= await Documento.abrir({ id: DOC, tipo: 't', armazem: this.armazem, identidade: this.quem.ap, chaveiro: this.chaveiro, porteiro: this.porteiro, canal: null, agrupar: 5 });
    return this.#doc;
  }
  /** As chaves chegam com a lista: só as das épocas que ela já abriu. */
  #chaves(): void {
    for (const k of CHAVES) if (k.epoca <= this.estado.atual && !this.chaveiro.daEpoca(k.epoca)) this.chaveiro.guardar(k);
  }
  async escrever(o: string): Promise<void> {
    const d = await this.doc();
    d.mudar((y) => y.getText('t').insert(y.getText('t').length, o));
    await d.descarregar();
  }
  texto = async () => (await this.doc()).y.getText('t').toString();

  /** O app aprendeu uma lista: junta com a dele e, se mudou, usa e avisa. */
  async usar(outra: ListaDoEspaco): Promise<void> {
    this.chegaram++;
    const j = juntarListas(ESPACO, ana.endereco, this.lista, this.estado, { ...(outra as ListaDaPonte), nomes: {} }, { agora: 1_000 });
    if (!j?.estado) return;
    for (const a of j.lista.aparelhos) this.porteiro.apresentar(a.certificado);
    this.lista = j.lista;
    if (!j.mudou) return;
    this.estado = j.estado;
    this.porteiro.usarLista(j.estado);
    this.#chaves();
    void this.sinc.listaMudou(ESPACO);
  }
  /** A lista que o app já tinha guardado quando abriu. */
  usarSemAvisar(r: Registro): void {
    this.lista = { ...this.lista, registro: r.entradas };
    this.estado = r.estado();
    this.porteiro.usarLista(this.estado);
    this.#chaves();
  }
  usarRegistro = (r: Registro) => this.usar({ registro: r.entradas, aparelhos: this.lista.aparelhos, declaracoes: [] });

  async ligar(transportes: readonly Transporte[], comLista = true): Promise<this> {
    this.sinc = new Sincronizador({
      armazem: this.armazem,
      abrir: () => this.doc(),
      transportes: [...transportes],
      ...(comLista
        ? {
            listas: {
              eu: this.quem.ap.endereco,
              porteiro: () => this.porteiro,
              ler: async () => ({ registro: this.lista.registro as EntradaDeMembros[], aparelhos: this.lista.aparelhos, declaracoes: [] }),
              recebeu: (_e: string, l: ListaDoEspaco) => this.usar(l),
            },
          }
        : {}),
    });
    await this.sinc.abrirEspaco(ESPACO, async () => [DOC]);
    this.sinc.vigiar(await this.doc());
    return this;
  }
  levar = () => this.sinc.levar({ app: 'notas', identidade: this.quem.ap, certificado: this.quem.cert, gravadoPor: 'teste@0.0.0' });
  async fechar(): Promise<void> {
    await this.sinc?.fechar();
    await this.#doc?.fechar().catch(() => undefined);
  }
}
const vivos: Aparelho[] = [];
afterEach(async () => {
  vi.useRealTimers();
  for (const a of vivos.splice(0)) await a.fechar();
});

const lado = (p: Pessoa) => ({ aparelho: p.ap.endereco, pessoa: p.endereco });
const fioEntre = (a: Pessoa, b: Pessoa, o: { bitsPorSegundo?: number; atraso?: number } = {}) => ligacaoNaMemoria({ ...o, quem: { a: lado(a), b: lado(b) } });
const par = (canal: ReturnType<typeof fioEntre>['a'], limite?: typeof BANDA_ESTREITA) => new TransportePar({ nome: 'direto', canal, ehMembro: () => true, intervaloDoTenho: 0, ...(limite ? { limite } : {}) });
const base = () => new Registro().entrar(bia).entrar(caio);
/** A Ana tira a Bia, com o marco do que o aparelho dela (`de`) tem agora. */
async function tirarABia(r: Registro, de: Aparelho): Promise<Registro> {
  const saiu = r.copia().por(ana, 'sai', { pessoa: bia.publicas, epoca: E1 + 1 });
  const linhas = await linhasDoMarco(de.armazem, de.porteiro, saiu.estado(), [DOC]);
  return saiu.por(ana, 'marco', { marco: linhas ?? [] });
}

describe('a lista de membros no pendrive', () => {
  it('vai junto e vale antes dos envelopes: o que passa do marco não entra, o de antes entra', async () => {
    const r = base();
    const b = await new Aparelho(bia, r).ligar([]);
    const a = await new Aparelho(ana, r).ligar([]);
    await b.escrever('um ');
    expect(await a.sinc.trazer(await b.levar())).toMatchObject({ ok: true, aceitos: 1 });
    await b.escrever('dois ');
    const daBia = await b.levar();
    await a.usarRegistro(await tirarABia(r, a));

    // o Caio só tem a lista de antes, e nunca viu o aparelho da Bia nem o da Ana
    const c = await new Aparelho(caio, r, [caio]).ligar([]);
    const daAna = await a.levar();
    const lido = lerPacote(daAna);
    expect(lido.ok && lido.pacote.listas[ESPACO]?.registro).toHaveLength(r.entradas.length + 2);
    await c.sinc.trazer(daAna);
    // os certificados se somam sem repetir
    expect(c.lista.aparelhos).toHaveLength(3);
    expect(c.estado.membros.has(bia.endereco)).toBe(false);
    expect(await c.texto()).toBe('um ');
    // e o pendrive da própria Bia, com a lista de antes, não muda nada
    expect(await c.sinc.trazer(daBia)).toMatchObject({ ok: true, aceitos: 0, recusados: 1 });
    expect(await c.texto()).toBe('um ');
    expect(c.estado.ultimo.n).toBe(r.entradas.length + 2);
  });

  it('o app que não sabe das listas lê o pacote como sempre', async () => {
    const r = base();
    const a = await new Aparelho(ana, r).ligar([]);
    await a.escrever('da Ana');
    const c = await new Aparelho(caio, r).ligar([], false);
    expect(await c.sinc.trazer(await a.levar())).toMatchObject({ ok: true, aceitos: 1 });
    expect(await c.texto()).toBe('da Ana');
    expect(c.chegaram).toBe(0);
  });
});

describe('o que já estava aqui e passa do marco', () => {
  /** A Ana ficou com "um "; o outro aparelho, com "um dois " da Bia, que passa do marco. */
  async function mundo(papelDoCaio: 'editor' | 'leitor') {
    const r = new Registro().entrar(bia).entrar(caio, papelDoCaio);
    const b = await new Aparelho(bia, r).ligar([]);
    const a = await new Aparelho(ana, r).ligar([]);
    const c = await new Aparelho(caio, r).ligar([]);
    await b.escrever('um ');
    await a.sinc.trazer(await b.levar());
    const nova = await tirarABia(r, a);
    await b.escrever('dois ');
    await c.sinc.trazer(await b.levar());
    expect(await c.texto()).toBe('um dois ');
    return { r, a, c, nova };
  }

  it('quem só lê fica sem ele quando a lista muda, e também se a lista mudou com o app fechado', async () => {
    const { r, c, nova } = await mundo('leitor');
    await c.fechar();
    // o app fechou sem saber da saída; aberto de novo, já tem a lista nova
    const d = new Aparelho(caio, r, [ana, bia, caio], c.armazem);
    d.usarSemAvisar(nova);
    await d.ligar([]);
    await vi.waitFor(async () => expect((await d.armazem.ultimos(DOC)).find((x) => x.aparelho === bia.ap.endereco)?.seq).toBe(1));
    // a tela aberta mostra o de antes até abrir de novo
    await d.fechar();
    expect(await new Aparelho(caio, nova, [ana, bia, caio], d.armazem).texto()).toBe('um ');
  });

  it('quem escreve o guarda em seu nome, e a dona recebe por ele', async () => {
    const { a, c, nova } = await mundo('editor');
    await a.usarRegistro(nova);
    await c.usarRegistro(nova);
    await vi.waitFor(async () => expect((await c.armazem.ultimos(DOC)).some((x) => x.aparelho === caio.ap.endereco)).toBe(true));
    expect((await c.armazem.ultimos(DOC)).find((x) => x.aparelho === bia.ap.endereco)?.seq).toBe(1);
    expect(await c.texto()).toBe('um dois ');
    await a.sinc.trazer(await c.levar());
    expect(await a.texto()).toBe('um dois ');
    expect((await a.armazem.ultimos(DOC)).find((x) => x.aparelho === bia.ap.endereco)?.seq).toBe(1);
  });
});

describe('a lista de membros pelo fio entre dois aparelhos', () => {
  it('quem ficou para trás recebe a nova antes dos envelopes, e a que muda no meio também vai', async () => {
    const r = base();
    const a = new Aparelho(ana, r);
    const c = new Aparelho(caio, r, [caio]);
    await a.escrever('da Ana ');
    const nova = r.copia().por(ana, 'epoca', { epoca: E1 + 1 });
    a.usarSemAvisar(nova);
    const fio = fioEntre(ana, caio);
    await Promise.all([a.ligar([par(fio.a)]), c.ligar([par(fio.b)])]);
    await vi.waitFor(async () => expect(await c.texto()).toBe('da Ana '));
    expect(c.estado.ultimo.n).toBe(nova.entradas.length);
    await a.usarRegistro(nova.copia().por(ana, 'epoca', { epoca: E1 + 2 }));
    await vi.waitFor(() => expect(c.estado.ultimo.n).toBe(nova.entradas.length + 1));
  });

  it('quem saiu recebe a lista que diz isso, e mais nenhuma depois dela', async () => {
    const r = base();
    const a = new Aparelho(ana, r);
    const c = new Aparelho(caio, r);
    const fio = fioEntre(ana, caio);
    const mandadas: string[] = [];
    const mandar = fio.a.mandar.bind(fio.a);
    fio.a.mandar = (b) => (mandadas.push(lerMensagem(b)?.tipo ?? ''), mandar(b));
    const naLista = async (_: string, outro: { pessoa: string }) => outro.pessoa === ana.endereco || a.estado.membros.has(outro.pessoa);
    const pa = new TransportePar({ nome: 'direto', canal: fio.a, ehMembro: naLista, intervaloDoTenho: 0 });
    await Promise.all([a.ligar([pa]), c.ligar([par(fio.b)])]);
    await a.escrever('da Ana ');
    await vi.waitFor(async () => expect(await c.texto()).toBe('da Ana '));

    const saiu = r.copia().por(ana, 'sai', { pessoa: caio.publicas, epoca: E1 + 1 });
    await a.usarRegistro(saiu);
    await vi.waitFor(() => expect(c.estado.ultimo.n).toBe(saiu.entradas.length));
    const ate = mandadas.length;
    // o fio continua aberto: a lista seguinte, o texto e a troca de novo não vão mais
    const outra = saiu.copia().por(ana, 'epoca', { epoca: E1 + 2 });
    await a.usarRegistro(outra);
    await a.usarRegistro(outra.copia().por(ana, 'epoca', { epoca: E1 + 3 }));
    await a.escrever('depois');
    pa.trocarDeNovo(ESPACO);
    await a.sinc.abrirEspaco(ESPACO, async () => [DOC]);
    await new Promise((ok) => setTimeout(ok, 50));
    expect(mandadas.slice(ate)).toEqual([]);
    expect(c.estado.ultimo.n).toBe(saiu.entradas.length);
  });

  it('o espaço que abre depois ainda recebe a lista que o outro lado anunciou antes', async () => {
    const r = base();
    const nova = r.copia().por(ana, 'epoca', { epoca: E1 + 1 });
    for (const primeiro of ['a', 'c'] as const) {
      const [a, c] = [new Aparelho(ana, nova), new Aparelho(caio, r)];
      const fio = fioEntre(ana, caio);
      const [pa, pc] = [par(fio.a), par(fio.b)];
      if (primeiro === 'a') await a.ligar([pa]);
      else await c.ligar([pc]);
      await new Promise((ok) => setTimeout(ok, 20));
      if (primeiro === 'a') await c.ligar([pc]);
      else await a.ligar([pa]);
      await vi.waitFor(() => expect(c.estado.ultimo.n, `primeiro ${primeiro}`).toBe(nova.entradas.length));
    }
  });

  it('dois ramos: os dois aparelhos acabam com o mesmo, qualquer que seja o que ganha', async () => {
    const r = base();
    const daAna = r.copia().por(ana, 'epoca', { epoca: E1 + 1 });
    for (const [x, y] of [[daAna, r.copia().por(ana, 'epoca', { epoca: E1 + 2 })], [r.copia().por(ana, 'epoca', { epoca: E1 + 2 }), daAna]] as const) {
      const [a, c] = [new Aparelho(ana, x), new Aparelho(caio, y)];
      const fio = fioEntre(ana, caio);
      await Promise.all([a.ligar([par(fio.a)]), c.ligar([par(fio.b)])]);
      const fica = escolherRamo(x.entradas, y.entradas).fica === 'a' ? x : y;
      const ponta = idDaEntrada(fica.entradas.at(-1) as EntradaDeMembros);
      await vi.waitFor(() => expect([a.estado.ultimo.id, c.estado.ultimo.id]).toEqual([ponta, ponta]));
    }
  });

  it('na banda estreita, a lista vai em pedaços que cabem', async () => {
    vi.useFakeTimers();
    const r = base();
    const nova = r.copia().por(ana, 'epoca', { epoca: E1 + 1 });
    const [a, c] = [new Aparelho(ana, nova), new Aparelho(caio, r.copia())];
    // o Caio nem tem o começo: a lista inteira passa de uma mensagem
    c.lista = { ...c.lista, registro: [] };
    const fio = fioEntre(ana, caio, { bitsPorSegundo: 1200, atraso: 5000 });
    const mandadas: Uint8Array[] = [];
    const mandar = fio.a.mandar.bind(fio.a);
    fio.a.mandar = (b) => (mandadas.push(b), mandar(b));
    await Promise.all([a.ligar([par(fio.a, BANDA_ESTREITA)]), c.ligar([par(fio.b, BANDA_ESTREITA)])]);
    await vi.advanceTimersByTimeAsync(180_000);
    const pedacos = mandadas.filter((b) => lerMensagem(b)?.tipo === 'lista-pedaco');
    expect(pedacos.length).toBeGreaterThan(1);
    for (const b of pedacos) expect(b.length).toBeLessThanOrEqual(BANDA_ESTREITA.maxEnvelope);
    expect(c.estado.ultimo.n).toBe(nova.entradas.length);
  });

  it('o app de antes, sem as listas, segue trocando os documentos com o novo', async () => {
    const r = base();
    const [a, c] = [new Aparelho(ana, r), new Aparelho(caio, r)];
    await a.escrever('da Ana');
    const fio = fioEntre(ana, caio);
    await Promise.all([a.ligar([par(fio.a)]), c.ligar([par(fio.b)], false)]);
    await vi.waitFor(async () => expect(await c.texto()).toBe('da Ana'));
    expect(c.chegaram).toBe(0);
    // uma mensagem que ainda não existe é ignorada, sem erro
    fio.b.mandar(new Uint8Array([99, 1, 2, 3]));
    await a.escrever(' ainda');
    await vi.waitFor(async () => expect(await c.texto()).toBe('da Ana ainda'));
  });
});
