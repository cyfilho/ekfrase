// SPDX-License-Identifier: MPL-2.0

/**
 * O Maker no núcleo (X6): dois aparelhos da mesma pessoa com o mundo como documento do `@ekfrase/sincronia`, por uma
 * "nuvem" na memória (um caminho que guarda e repassa os envelopes por espaço, como a ponte); a migração dos mundos de
 * antes; os arquivos de referência abrindo iguais. AP-6: apagar, restaurar, as 48 h, os conflitos e as cópias, pela base. X6b: duas e três CONTAS no mesmo mundo, com a lista de membros numa
 * "ponte" na memória que confere como a de verdade (o editor escreve, o leitor não, tirar abre a época nova). X13-6: o marco de quem
 * saiu, a lista que chega por outro aparelho e os dois ramos dela.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { apresentarAparelho, chaveDeCaixa, Chaveiro, declararCaixa, doBase64url, enderecoDe, identidadeDaSemente, novoAparelho, novoKit, publicasDoJson, publicasParaJson, revogarAparelho, type Identidade } from '@ekfrase/identidade';
import { catalogPlugin, DocStore, loadFile, missingPlugins, pluginNeeds, saveFile } from '@ekfrase/maker-doc';
import {
  ArmazemMemoria,
  cabeNoRegistro,
  codigoDoSegredo,
  contaNoMarco,
  docNoMarco,
  Documento,
  escolherRamo,
  escreverLink,
  faltaMarco,
  lerEntrada,
  lerEnvelope,
  lerLink,
  lerRegistro,
  Memoria,
  montarEnvelope,
  montarMarco,
  papelNoEspaco,
  PorteiroSimples,
  type EntradaDeMembros,
  type LinhaDoMarco,
} from '@ekfrase/sincronia';
import { Avisos, ligacaoNaMemoria, ligado, RESUMO_VAZIO, SEM_LIMITE, TransportePar, type Chegada, type Fonte, type ResumoDaNuvem, type Transporte } from '@ekfrase/transporte';
import { describe, expect, it } from 'vitest';
import { resumoDeIntervalos } from '../../../packages/transporte/src/troca';
import { cursoresDoMapa, nomeAnunciado, type ComoNomear } from '../src/cursores';
import { migrar, type FonteAntiga } from '../src/migracao';
import { MakerNoNucleo, type Guardado, type PonteDosMembros } from '../src/nucleo';

const AQUI = import.meta.dirname;
const fixture = (nome: string) => new Uint8Array(readFileSync(join(AQUI, 'fixtures', nome)));
const esperado = (nome: string) => JSON.parse(readFileSync(join(AQUI, 'fixtures', nome), 'utf8')) as unknown;
const FIXTURE_DOC = join(AQUI, '..', '..', '..', 'packages', 'maker-doc', 'test', 'fixtures');

/** A "nuvem" de mentira: guarda os envelopes de cada espaço e repassa a quem abriu o mesmo espaço. */
class Nuvem {
  readonly espacos = new Map<string, Uint8Array[]>();
  readonly ligacoes = new Set<LigacaoDaNuvem>();
  /** Enquanto for `true`, o que chega fica guardado e ninguém é avisado (o atraso da rede). */
  calada = false;
  /** O que a `docs/fronteira` diria de um espaço. */
  resumo(espaco: string): ResumoDaNuvem {
    const docs = new Map<string, Map<string, Set<number>>>();
    for (const b of this.espacos.get(espaco) ?? []) {
      const e = lerEnvelope(b)!;
      const doDoc = docs.get(e.doc) ?? new Map<string, Set<number>>();
      docs.set(e.doc, doDoc.set(e.aparelho, (doDoc.get(e.aparelho) ?? new Set<number>()).add(e.seq)));
    }
    const saida: Record<string, ReturnType<typeof resumoDeIntervalos>> = {};
    for (const [doc, porAparelho] of docs) {
      saida[doc] = resumoDeIntervalos(
        new Map([...porAparelho].map(([a, seqs]) => [a, [...seqs].sort((x, y) => x - y).map((n) => [n, n] as const)])),
        new Map([...porAparelho].map(([a, seqs]) => [a, Math.max(...seqs)])),
      );
    }
    return { v: 1, docs: saida };
  }
  guardar(espaco: string, envs: readonly Uint8Array[], de: LigacaoDaNuvem): void {
    const lista = this.espacos.get(espaco) ?? [];
    const novos = envs.filter((b) => !lista.some((x) => x.length === b.length && x.every((v, i) => v === b[i])));
    lista.push(...novos);
    this.espacos.set(espaco, lista);
    if (this.calada) return;
    if (novos.length) for (const l of this.ligacoes) if (l !== de && l.abertos.has(espaco)) l.avisos.chegou({ de: 'nuvem', espaco, envelopes: novos });
  }
}

class LigacaoDaNuvem implements Transporte {
  readonly id = 'ponte';
  readonly limite = SEM_LIMITE;
  readonly avisos = new Avisos(ligado);
  readonly abertos = new Set<string>();
  readonly #nuvem: Nuvem;
  constructor(nuvem: Nuvem) {
    this.#nuvem = nuvem;
    nuvem.ligacoes.add(this);
  }
  capacidade() {
    return this.avisos.capacidade;
  }
  aoMudar(f: Parameters<Transporte['aoMudar']>[0]) {
    return this.avisos.aoMudar(f);
  }
  aoReceber(f: (c: Chegada) => void) {
    return this.avisos.aoReceber(f);
  }
  async abrir(espaco: string, fonte: Fonte): Promise<void> {
    this.abertos.add(espaco);
    const la = this.#nuvem.espacos.get(espaco) ?? [];
    if (la.length) this.avisos.chegou({ de: 'nuvem', espaco, envelopes: la });
    this.#nuvem.guardar(espaco, await fonte.faltaNoOutro(espaco, RESUMO_VAZIO, SEM_LIMITE), this);
    await dormir(5);
  }
  async enviar(espaco: string, envs: readonly Uint8Array[]): Promise<void> {
    this.#nuvem.guardar(espaco, envs, this);
  }
  presenca(): void {}
  async fechar(): Promise<void> {
    this.abertos.clear();
    this.#nuvem.ligacoes.delete(this);
    this.avisos.limpar();
  }
}

const dormir = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function ate(f: () => boolean, ms = 3000): Promise<void> {
  const fim = Date.now() + ms;
  while (!f()) {
    if (Date.now() > fim) throw new Error('não aconteceu a tempo');
    await dormir(10);
  }
}

/** Uma pessoa com dois aparelhos (A e B), as gerações e a nuvem (o `caminho`: a ponte, ou outro caminho até ela). */
function cena(caminho: (n: Nuvem) => Transporte = (n) => new LigacaoDaNuvem(n)) {
  const kit = novoKit('pt');
  const pessoa = identidadeDaSemente(kit.semente);
  const geracoes = new Map([[1, chaveDeCaixa(kit.semente, 1).segredo]]);
  const nuvem = new Nuvem();
  /** `ligada: false` = os aparelhos que ligarem agora estão sem internet; `adiantado` = o relógio deles (ms). */
  const rede = { ligada: true, adiantado: 0 };
  const a = novoAparelho().identidade;
  const b = novoAparelho().identidade;
  const certificados = [apresentarAparelho(pessoa, a, 'A'), apresentarAparelho(pessoa, b, 'B')];
  const aparelho = (id: Identidade) => {
    const certificado = certificados[id === a ? 0 : 1];
    const porteiro = new PorteiroSimples();
    for (const c of certificados) porteiro.apresentar(c);
    porteiro.definirPapel(pessoa.endereco, 'dono');
    const armazem = new ArmazemMemoria(new Memoria());
    return {
      armazem,
      ligar: () =>
        MakerNoNucleo.ligar({
          pessoa: pessoa.endereco,
          publicas: publicasParaJson(pessoa.publicas),
          identidade: id,
          certificado,
          geracoes: () => geracoes,
          armazem,
          porteiro,
          canal: null,
          caminhos: () => (rede.ligada ? [caminho(nuvem)] : []),
          lider: () => null,
          nuvem: async (e) => (rede.ligada ? nuvem.resumo(e.nome) : null),
          agora: () => Date.now() + rede.adiantado,
          esperaDaNuvem: 1500,
          perguntarACada: 20,
          passeio: 0,
          espera: 2000,
        }),
    };
  };
  return { kit, pessoa, geracoes, nuvem, rede, a: aparelho(a), b: aparelho(b), enderecoDeB: b.endereco };
}

const NOVO = { name: 'Sem título', createdWith: 'teste', seed: 'abcd', extentKm: { ns: 100, ew: 100 } };

describe('X6: o Maker no núcleo', () => {
  it('o DocStore mora no Y.Doc de fora: attach confere, destroy não destrói o Y.Doc dele, create pede o Y.Doc vazio', async () => {
    const { a } = cena();
    const m = await a.ligar();
    const doc = await m.criarMundo();
    expect(() => DocStore.attach(doc.y)).toThrow('corrupt-document');
    const store = DocStore.create(NOVO, { doc: doc.y });
    expect(DocStore.hasWorld(doc.y)).toBe(true);
    expect(() => DocStore.create(NOVO, { doc: doc.y })).toThrow('invalid-command');
    store.apply({ type: 'meta.rename', name: 'Ilha' });
    store.destroy();
    expect(DocStore.attach(doc.y).getMeta().name).toBe('Ilha');
    await m.fechar();
  });

  it('dois aparelhos da pessoa: o índice e o mundo chegam pela nuvem; as mudanças vão e voltam; o desfazer é de cada um', async () => {
    const { a, b, nuvem } = cena();
    const ma = await a.ligar();
    const da = await ma.criarMundo();
    const sa = DocStore.create(NOVO, { doc: da.y });
    sa.apply({ type: 'meta.rename', name: 'Terra Alta' });
    ma.tocar(da.id, sa.getMeta().name);
    await ma.descarregar();
    // o índice e o mundo estão na nuvem, cifrados: nada do nome em claro
    const tudo = [...nuvem.espacos.values()].flat();
    expect(tudo.length).toBeGreaterThan(1);
    const claro = new TextEncoder().encode('Terra Alta');
    for (const b of tudo) expect(Buffer.from(b).includes(Buffer.from(claro))).toBe(false);
    expect(tudo.every((b) => lerEnvelope(b) !== null)).toBe(true);

    const mb = await b.ligar();
    await ate(() => mb.mundos().length === 1);
    expect(mb.mundos()[0]).toMatchObject({ id: da.id, nome: 'Terra Alta', nuvem: null });
    const db = await mb.abrirMundo(da.id);
    const sb = DocStore.attach(db.y);
    expect(sb.getMeta().name).toBe('Terra Alta');

    // B pinta, A vê; A nomeia um lugar, B vê
    sb.apply({ type: 'edit.set', cell: { level: 9, q: 0, r: 0 }, prop: 'biome', value: 'forest' });
    await mb.descarregar();
    await ate(() => sa.editCount() === 1);
    sa.apply({ type: 'entity.add', id: 'lugar-1', entity: { type: 'label', posKm: { x: 1, y: 2 }, components: { name: 'Vila' } } });
    await ma.descarregar();
    await ate(() => sb.getEntity('lugar-1') !== undefined);
    expect(sb.snapshot()).toEqual(sa.snapshot());
    // o desfazer de B não desfaz o que veio de A
    expect(sb.canUndo()).toBe(true);
    sb.undo();
    expect(sb.editCount()).toBe(0);
    expect(sb.getEntity('lugar-1')).toBeDefined();
    await mb.descarregar();
    await ate(() => sa.editCount() === 0);
    await ma.fechar();
    await mb.fechar();
  });

  it('migrar: um aparelho migra (a nuvem antiga e o rascunho), o outro recebe e não migra de novo; tudo abre igual', async () => {
    const { a, b } = cena();
    const antigo = fixture('mundo-x6.ekfr');
    const velho = new Uint8Array(readFileSync(join(FIXTURE_DOC, 'v1.0.0.ekfrase')));
    const rascunhoSolto = DocStore.create({ ...NOVO, name: 'Só no navegador' });
    const nuvemAntiga = new Map<number, Uint8Array>([
      [7, antigo],
      [3, velho],
      [9, new Uint8Array([1, 2, 3])], // estragado: fica na nuvem antiga, sem perder nada
    ]);
    const fonte = (rascunho: FonteAntiga['rascunho']): FonteAntiga => ({
      rascunho,
      listar: async () => [...nuvemAntiga.keys()].sort((x, y) => y - x).map((id) => ({ id })),
      abrir: async (id) => nuvemAntiga.get(id) ?? null,
    });
    const ma = await a.ligar();
    const r = await migrar(ma, fonte({ bytes: saveFile(rascunhoSolto, { app: 'teste' }), nuvemId: null, sujo: true }));
    expect(r.falhas).toBe(1);
    expect(r.nuvem).toBe(true);
    expect(r.rascunhoFeito).toBe(true);
    expect(r.mundos).toHaveLength(3);
    expect(ma.migrado(7)).not.toBeNull();
    expect(ma.migrado(3)).not.toBeNull();
    expect(ma.migrado(9)).toBeNull();

    // os arquivos de referência: o mundo migrado é igual ao de antes (o retrato inteiro)
    const doc7 = await ma.abrirMundo(ma.migrado(7)!);
    expect(DocStore.attach(doc7.y).snapshot()).toEqual(esperado('mundo-x6.expected.json'));
    const doc3 = await ma.abrirMundo(ma.migrado(3)!);
    expect(DocStore.attach(doc3.y).snapshot()).toEqual(JSON.parse(readFileSync(join(FIXTURE_DOC, 'v1.0.0.expected.json'), 'utf8')));
    // o estado foi refeito com o cliente deste aparelho: a base sai (sem `sem-sessao`)
    await expect(doc3.fazerBase()).resolves.toBeTruthy();
    await ma.fecharMundo();

    // o outro aparelho: recebe o índice e os mundos, não migra de novo; o rascunho dele (do mundo 7, com mudanças que a
    // nuvem antiga não tinha) vira um mundo à parte, para nada se perder
    const mb = await b.ligar();
    await ate(() => mb.mundos().length === 3);
    const meuRascunho = loadFile(antigo).store;
    meuRascunho.apply({ type: 'meta.rename', name: 'Rascunho de B' });
    const rb = await migrar(mb, fonte({ bytes: saveFile(meuRascunho, { app: 'teste' }), nuvemId: 7, sujo: true }));
    expect(rb.mundos).toHaveLength(1);
    expect(rb.doRascunho).toBe(rb.mundos[0]);
    expect(mb.migrado(7)).toBe(ma.migrado(7));
    await ate(() => ma.mundos().length === 4);
    expect(ma.mundos().map((w) => w.nome).sort()).toEqual(['Rascunho de B', 'Reino de Açaí — mapa 1', 'Só no navegador', 'Terra de Ondas (2)']);
    await ma.fechar();
    await mb.fechar();
  });

  it('os plugins do mundo apontam para o catálogo (id@versão), sem rodar nada', () => {
    const store = loadFile(fixture('mundo-x6.ekfr')).store;
    expect(pluginNeeds(store.snapshot())).toEqual([{ id: 'ekfrase.estilo-aquarela', version: '1.2.0', key: 'ekfrase.estilo-aquarela@1.2.0', fromCatalog: true, source: 'catalogo' }]);
    expect(missingPlugins(store.snapshot(), new Set(['ekfrase.estilo-aquarela@1.2.0']))).toEqual([]);
    expect(missingPlugins(store.snapshot(), new Set(['ekfrase.estilo-aquarela@1.1.0']))).toHaveLength(1);
    store.apply({ type: 'plugin.require', id: 'de-fora', plugin: { version: '0.1.0', source: 'https://exemplo.org/p' } });
    expect(pluginNeeds(store.snapshot()).find((p) => p.id === 'de-fora')?.fromCatalog).toBe(false);
    expect(catalogPlugin('2.0.0')).toEqual({ version: '2.0.0', source: 'catalogo' });
    expect(store.syncKey()).toContain('ekfrase.estilo-aquarela@1.2.0');
  });
});

/**
 * A "ponte" da lista de membros, na memória: guarda as entradas de cada espaço e confere como a de verdade (`cabeNoRegistro`,
 * o aparelho da conta que manda, só o dono muda a lista, o `aceita` só de quem não é membro, o convite pelo segredo). Com a `nuvem`, o
 * marco que não conta tudo o que está nela volta (`atrasado`).
 */
class PonteDeMembros {
  readonly listas = new Map<string, unknown[]>();
  readonly pessoas = new Map<string, { nome: string; certificados: unknown[]; declaracao: unknown }>();
  readonly #nuvem: Nuvem | null;
  constructor(nuvem: Nuvem | null = null) {
    this.#nuvem = nuvem;
  }
  acoes(espaco: string): string[] {
    return (this.listas.get(espaco) ?? []).map((e) => (e as EntradaDeMembros).acao);
  }
  #passaDoMarco(espaco: string, marco: readonly LinhaDoMarco[]): LinhaDoMarco[] {
    const s = this.estado(espaco)!;
    const falta = faltaMarco(s);
    const pessoaDe = new Map([...this.pessoas].flatMap(([p, x]) => x.certificados.map((c) => [enderecoDe(publicasDoJson((c as { aparelho: unknown }).aparelho)!), p] as const)));
    const daqui = (this.#nuvem?.espacos.get(espaco) ?? []).flatMap((b) => lerEnvelope(b) ?? []).filter((e) => contaNoMarco(s, falta, pessoaDe.get(e.aparelho) ?? '', e.doc));
    const dito = new Map(marco.map((l) => [`${l[0]}:${l[1]}`, l[2]]));
    return montarMarco(espaco, daqui).filter((l) => l[2] > (dito.get(`${l[0]}:${l[1]}`) ?? 0));
  }
  estado(espaco: string) {
    const r = lerRegistro(espaco, this.listas.get(espaco) ?? []);
    if (!r.ok) throw new Error(`a lista guardada não confere: ${r.erro}`);
    return r.estado;
  }
  para(pessoa: string): PonteDosMembros {
    return {
      listar: async (espaco) => {
        const s = this.estado(espaco);
        if (!s || papelNoEspaco(s, pessoa) === null) return 'fora';
        const quem = [s.dono.endereco, ...s.membros.keys(), ...s.saidas.keys()];
        return {
          registro: [...(this.listas.get(espaco) ?? [])],
          aparelhos: quem.flatMap((p) => (this.pessoas.get(p)?.certificados ?? []).map((certificado) => ({ certificado, revogacao: null }))),
          declaracoes: quem.map((p) => this.pessoas.get(p)?.declaracao).filter((d) => d !== undefined),
          nomes: Object.fromEntries(quem.map((p) => [p, this.pessoas.get(p)?.nome ?? ''])),
        };
      },
      escrever: async (espaco, entrada) => {
        const l = lerEntrada(entrada);
        if (!l.ok) return { ok: false, erro: l.erro };
        if (l.autor !== pessoa) return { ok: false, erro: 'aparelho' };
        const s = this.estado(espaco);
        const papel = s ? papelNoEspaco(s, pessoa) : null;
        if (entrada.acao === 'aceita' ? papel !== null : s !== null && papel !== 'dono') return { ok: false, erro: 'quem' };
        const c = cabeNoRegistro(s, espaco, entrada);
        if (!c.ok) return { ok: false, erro: c.erro };
        const linhas = entrada.acao === 'marco' ? this.#passaDoMarco(espaco, entrada.marco ?? []) : [];
        if (linhas.length > 0) return { ok: false, erro: 'atrasado', linhas };
        this.listas.set(espaco, [...(this.listas.get(espaco) ?? []), entrada]);
        return { ok: true };
      },
      levar: async (espaco, registro) => {
        const s = this.estado(espaco);
        if (!s || papelNoEspaco(s, pessoa) === null || !lerRegistro(espaco, registro).ok) return false;
        if (escolherRamo(this.listas.get(espaco) as EntradaDeMembros[], registro as EntradaDeMembros[]).fica !== 'b') return false;
        this.listas.set(espaco, [...registro]);
        return true;
      },
      convite: async (espaco, n, segredo) => {
        const s = this.estado(espaco);
        const c = s?.convites.get(n);
        const b = doBase64url(segredo);
        if (!s || !c || c.usado || c.cancelado || c.ate < Date.now() || !b || codigoDoSegredo(b) !== c.codigo) return null;
        const lista = this.listas.get(espaco) ?? [];
        return { dono: lista[0], convite: lista[n - 1], ultimo: s.ultimo, nome: this.pessoas.get(s.dono.endereco)?.nome ?? '', membro: papelNoEspaco(s, pessoa) };
      },
    };
  }
}

/** Uma conta (uma pessoa com um aparelho) ligada à nuvem e à ponte dos membros; com o `kit` de outra, um segundo aparelho dela. */
function conta(nome: string, nuvem: Nuvem, ponte: PonteDeMembros, kit = novoKit('pt')) {
  const pessoa = identidadeDaSemente(kit.semente);
  const geracoes = new Map([[1, chaveDeCaixa(kit.semente, 1).segredo]]);
  const ap = novoAparelho().identidade;
  const certificado = apresentarAparelho(pessoa, ap, `PC de ${nome}`);
  const certificados = [...(ponte.pessoas.get(pessoa.endereco)?.certificados ?? []), certificado];
  ponte.pessoas.set(pessoa.endereco, { nome, certificados, declaracao: declararCaixa(kit.semente, 1) });
  const porteiro = new PorteiroSimples();
  for (const c of certificados) porteiro.apresentar(c);
  porteiro.definirPapel(pessoa.endereco, 'dono');
  const armazem = new ArmazemMemoria(new Memoria());
  const rede = { ligada: true, adiantado: 0 };
  const coisas = new Map<string, string>();
  const guardado: Guardado = { ler: (c) => coisas.get(c) ?? null, gravar: (c, v) => (v === null ? coisas.delete(c) : coisas.set(c, v)) };
  const daPonte = ponte.para(pessoa.endereco);
  return {
    endereco: pessoa.endereco,
    aparelho: ap.endereco,
    identidade: ap,
    certificado,
    guardado: coisas,
    armazem,
    rede,
    kit,
    porteiro,
    ligar: (caminhos?: () => Transporte[]) =>
      MakerNoNucleo.ligar({
        pessoa: pessoa.endereco,
        publicas: publicasParaJson(pessoa.publicas),
        identidade: ap,
        certificado,
        geracoes: () => geracoes,
        armazem,
        porteiro,
        canal: null,
        caminhos: caminhos ?? (() => (rede.ligada ? [new LigacaoDaNuvem(nuvem)] : [])),
        lider: () => null,
        membros: {
          listar: async (e) => (rede.ligada ? daPonte.listar(e) : null),
          escrever: async (e, x) => (rede.ligada ? daPonte.escrever(e, x) : { ok: false, erro: 'rede' }),
          levar: async (e, r) => rede.ligada && daPonte.levar!(e, r),
          convite: (e, n, x) => daPonte.convite(e, n, x),
        },
        guardado,
        nuvem: async (e) => (rede.ligada ? nuvem.resumo(e.nome) : null),
        agora: () => Date.now() + rede.adiantado,
        esperaDaNuvem: 1500,
        perguntarACada: 20,
        passeio: 0,
        espera: 2000,
        intervaloDaLista: 0,
        vigiarLista: 40,
      }),
  };
}

const PINTAR = { type: 'edit.set', cell: { level: 9, q: 0, r: 0 }, prop: 'biome', value: 'forest' } as const;

describe('X6b: compartilhar um mundo entre contas', () => {
  it('o editor escreve, o leitor vê e não escreve, o convite vale uma vez, tirar abre a época nova', async () => {
    const nuvem = new Nuvem();
    const ponte = new PonteDeMembros();
    const ana = conta('Ana', nuvem, ponte);
    const bia = conta('Bia', nuvem, ponte);
    const caio = conta('Caio', nuvem, ponte);
    const ma = await ana.ligar();
    const da = await ma.criarMundo();
    const sa = DocStore.create(NOVO, { doc: da.y });
    sa.apply({ type: 'meta.rename', name: 'Ilha de Todos' });
    ma.tocar(da.id, 'Ilha de Todos');
    await ma.descarregar();
    expect(ma.membrosDoAberto()).toMatchObject({ souDono: true, compartilhado: false, papel: 'dono', membros: [{ endereco: ana.endereco, papel: 'dono' }] });

    // o convite de editor: a primeira vez escreve a entrada `dono`
    const paraBia = await ma.convidar('editor', 7);
    expect(ma.membrosDoAberto()).toMatchObject({ compartilhado: true, convites: [{ papel: 'editor' }] });
    expect(ponte.listas.get(ma.mundo(da.id)!.espaco.nome)!.length).toBe(2);
    // o que vai no link não leva o nome do mundo em claro (só o espaço, o convite, o segredo, o id e as chaves)
    expect(paraBia).not.toContain('Ilha');

    const mb = await bia.ligar();
    await expect(mb.aceitarConvite('#nada-disso')).rejects.toThrow('link');
    const id = await mb.aceitarConvite(`#${paraBia}`);
    expect(id).toBe(da.id);
    expect(mb.mundos()).toMatchObject([{ id: da.id, dono: ana.endereco, donoNome: 'Ana' }]);
    const db = await mb.abrirMundo(id);
    const sb = DocStore.attach(db.y);
    expect(sb.getMeta().name).toBe('Ilha de Todos');
    expect(db.papel).toBe('editor');
    expect(mb.membrosDoAberto()).toMatchObject({ souDono: false, papel: 'editor', membros: [{ nome: 'Ana', papel: 'dono' }, { nome: 'Bia', papel: 'editor' }] });

    // o link vale uma vez: o Caio, com o mesmo link, não entra
    const mc = await caio.ligar();
    await expect(mc.aceitarConvite(paraBia)).rejects.toThrow('convite');

    // a Bia escreve; a Ana vê (o porteiro dela lê a lista de novo ao ver o aparelho da Bia)
    sb.apply(PINTAR);
    await mb.descarregar();
    await ate(() => sa.editCount() === 1, 5000);
    // os cursores (a nota do RA-4/B1; Alcy, 13/12): pela ponte é a nuvem com conta, e quem é cada aparelho sai da lista
    expect(ma.modoDosCursores()).toBe('nuvem');
    expect(ma.identidadeDoAparelho(bia.aparelho)).toEqual({ pessoa: bia.endereco, nome: 'Bia' });
    expect(mb.identidadeDoAparelho(ana.aparelho)).toEqual({ pessoa: ana.endereco, nome: 'Ana' });
    expect(ma.identidadeDoAparelho(caio.aparelho)).toBeNull();
    // a Ana escreve; a Bia vê
    sa.apply({ type: 'entity.add', id: 'vila', entity: { type: 'label', posKm: { x: 1, y: 2 }, components: { name: 'Vila' } } });
    await ma.descarregar();
    await ate(() => sb.getEntity('vila') !== undefined, 5000);

    // o leitor: vê tudo e não escreve
    const paraCaio = await ma.convidar('leitor', 1);
    const dc = await mc.abrirMundo(await mc.aceitarConvite(paraCaio));
    const sc = DocStore.attach(dc.y);
    await ate(() => sc.getEntity('vila') !== undefined && sc.editCount() === 1, 5000);
    expect(dc.papel).toBe('leitor');
    expect(dc.podeEscrever).toBe(false);
    expect(() => dc.mudar(() => undefined)).toThrow('sem-permissao');
    let recusou = 0;
    dc.aoRecusarLocal(() => recusou++);
    sc.apply({ type: 'meta.rename', name: 'Do leitor' });
    expect(recusou).toBeGreaterThan(0);
    await mc.descarregar();
    await dormir(150);
    expect(sa.getMeta().name).toBe('Ilha de Todos');
    expect(ma.membrosDoAberto()!.membros.map((x) => x.papel)).toEqual(['dono', 'editor', 'leitor']);

    // mudar o papel: a Bia passa a leitora (a lista que ela lê de novo diz)
    await ma.mudarPapel(bia.endereco, 'leitor');
    await ate(() => db.podeEscrever === false, 3000);
    await ma.mudarPapel(bia.endereco, 'editor');
    await ate(() => db.podeEscrever === true, 3000);

    // tirar a Bia: a época nova vai só ao Caio; o que a Ana escreve depois a Bia não lê
    await ma.tirar(bia.endereco);
    expect(ma.membrosDoAberto()!.membros.map((x) => x.endereco)).toEqual([ana.endereco, caio.endereco]);
    sa.apply({ type: 'entity.add', id: 'depois', entity: { type: 'label', posKm: { x: 3, y: 4 }, components: { name: 'Depois' } } });
    await ma.descarregar();
    await ate(() => sc.getEntity('depois') !== undefined, 5000);
    await ate(() => mb.membrosDoAberto()?.fora === true, 3000);
    await dormir(200);
    expect(sb.getEntity('depois')).toBeUndefined();
    // o que a Bia já viu fica com ela
    expect(sb.getEntity('vila')).toBeDefined();
    // (um envelope novo dela numa época antiga quem recusa é a ponte, que sabe que ela saiu: protocolo dos membros §6 e
    // o bloco "X6b" do `tests/ponte.test.ts`; no app, quem está `fora` fica em só leitura)

    // apagar o mundo dos outros só o tira da lista da Bia (o da Ana continua)
    await mb.apagarMundo(id);
    expect(mb.mundos()).toEqual([]);
    expect(nuvem.espacos.has(ma.mundo(da.id)!.espaco.nome)).toBe(true);
    await Promise.all([ma.fechar(), mb.fechar(), mc.fechar()]);
  }, 30_000);

  it('o dono completa a chave de quem entrou por um link de antes da época nova; o convite cancelado não vale', async () => {
    const nuvem = new Nuvem();
    const ponte = new PonteDeMembros();
    const ana = conta('Ana', nuvem, ponte);
    const bia = conta('Bia', nuvem, ponte);
    const caio = conta('Caio', nuvem, ponte);
    const ma = await ana.ligar();
    const da = await ma.criarMundo();
    const sa = DocStore.create(NOVO, { doc: da.y });
    await ma.descarregar();
    const mb = await bia.ligar();
    await mb.aceitarConvite(await ma.convidar('editor', 7));
    // o link do Caio sai antes da época nova (só com a época 0)
    const paraCaio = await ma.convidar('editor', 7);
    const cancelado = await ma.convidar('leitor', 1);
    await ma.cancelarConvite(ma.membrosDoAberto()!.convites.at(-1)!.n);
    expect(ma.membrosDoAberto()!.convites).toHaveLength(1);
    await ma.tirar(bia.endereco);
    sa.apply({ type: 'entity.add', id: 'nova', entity: { type: 'label', posKm: { x: 5, y: 5 }, components: { name: 'Na época nova' } } });
    await ma.descarregar();

    const mc = await caio.ligar();
    await expect(mc.aceitarConvite(cancelado)).rejects.toThrow('convite');
    const dc = await mc.abrirMundo(await mc.aceitarConvite(paraCaio));
    const sc = DocStore.attach(dc.y);
    // o Caio só tinha a época 0; a Ana vê o aparelho dele, lê a lista e manda a entrega da época de agora (`papel`)
    await ate(() => sc.getEntity('nova') !== undefined, 6000);
    const s = ponte.estado(ma.mundo(da.id)!.espaco.nome)!;
    expect(s.entregas.some((e) => e.para === caio.endereco && e.epoca === s.atual)).toBe(true);
    await Promise.all([ma.fechar(), mb.fechar(), mc.fechar()]);
  }, 30_000);
});

describe('X13-6: o marco de quem saiu e a lista por qualquer caminho', () => {
  const por = (d: Documento, id: string) => DocStore.attach(d.y).apply({ type: 'entity.add', id, entity: { type: 'label', posKm: { x: 1, y: 1 }, components: { name: id } } });
  const tem = (d: Documento, id: string) => DocStore.attach(d.y).getEntity(id) !== undefined;
  const semABia = (m: MakerNoNucleo, bia: string) => () => m.membrosDoAberto()?.membros.every((x) => x.endereco !== bia) ?? false;

  /** O mundo da Ana, com a Bia e o Caio de editores, os três com ele aberto. */
  async function tres() {
    const nuvem = new Nuvem();
    const ponte = new PonteDeMembros(nuvem);
    const [ana, bia, caio] = [conta('Ana', nuvem, ponte), conta('Bia', nuvem, ponte), conta('Caio', nuvem, ponte)];
    const ma = await ana.ligar();
    const da = await ma.criarMundo();
    DocStore.create(NOVO, { doc: da.y });
    ma.tocar(da.id, 'Terra');
    await ma.descarregar();
    const entrar = async (quem: ReturnType<typeof conta>) => {
      const m = await quem.ligar();
      return { m, d: await m.abrirMundo(await m.aceitarConvite(await ma.convidar('editor', 7))) };
    };
    const [b, c] = [await entrar(bia), await entrar(caio)];
    por(b.d, 'a-tempo');
    await b.m.descarregar();
    await ate(() => tem(da, 'a-tempo') && tem(c.d, 'a-tempo'), 5000);
    return { nuvem, ponte, ana, bia, caio, ma, da, b, c, id: da.id, espaco: ma.mundo(da.id)!.espaco.nome };
  }
  const semRede = async (x: ReturnType<typeof conta>, m: MakerNoNucleo, id: string) => {
    await m.fechar();
    x.rede.ligada = false;
    const m2 = await x.ligar();
    return { m: m2, d: await m2.abrirMundo(id) };
  };

  it('o que ela escreveu sem internet, antes de saber, fica só com ela; o que já tinha mandado continua', async () => {
    const x = await tres();
    const b = await semRede(x.bia, x.b.m, x.id);
    por(b.d, 'no-trem');
    await b.m.fechar();
    await x.ma.tirar(x.bia.endereco);
    expect(x.ponte.acoes(x.espaco).slice(-2)).toEqual(['sai', 'marco']);

    // a nuvem daqui deixa passar tudo: quem recusa são os aparelhos de quem ficou
    x.bia.rede.ligada = true;
    const m = await x.bia.ligar();
    const d = await m.abrirMundo(x.id);
    await ate(() => m.membrosDoAberto()?.fora === true);
    await dormir(200);
    for (const [quem, doc] of [[x.ma, x.da], [x.c.m, x.c.d]] as const) {
      await quem.atualizarMembros();
      await quem.trocarDeNovo();
      expect([tem(doc, 'a-tempo'), tem(doc, 'no-trem')]).toEqual([true, false]);
    }
    expect(tem(d, 'no-trem')).toBe(true);
    await Promise.all([x.ma.fechar(), m.fechar(), x.c.m.fechar()]);
  }, 30_000);

  it('o que já estava na nuvem e a dona ainda não tinha visto entra na conta do marco', async () => {
    const x = await tres();
    x.nuvem.calada = true;
    por(x.b.d, 'atrasada');
    await x.b.m.descarregar();
    const naNuvem = () => Math.max(0, ...x.nuvem.espacos.get(x.espaco)!.map((b) => lerEnvelope(b)!).filter((e) => e.doc === x.id && e.aparelho === x.bia.aparelho).map((e) => e.seq));
    const antes = naNuvem();
    await x.ma.tirar(x.bia.endereco);
    const marco = (x.ponte.listas.get(x.espaco)!.at(-1) as EntradaDeMembros).marco!;
    expect(marco.find((l) => l[0] === docNoMarco(x.espaco, x.id) && l[1] === x.bia.aparelho)?.[2]).toBe(antes);
    expect(tem(x.da, 'atrasada')).toBe(false);
    x.nuvem.calada = false;
    await x.ma.trocarDeNovo();
    await ate(() => tem(x.da, 'atrasada'), 5000);
    await Promise.all([x.ma.fechar(), x.b.m.fechar(), x.c.m.fechar()]);
  }, 30_000);

  /** Um fio direto entre dois aparelhos sem internet, com o mundo aberto nos dois. */
  async function pelosDois(id: string, a: ReturnType<typeof conta>, b: ReturnType<typeof conta>) {
    const quem = (x: ReturnType<typeof conta>) => ({ aparelho: x.aparelho, pessoa: x.endereco });
    const fio = ligacaoNaMemoria({ quem: { a: quem(a), b: quem(b) } });
    a.rede.ligada = b.rede.ligada = false;
    // um fio só leva um espaço de cada vez: o dos índices fica sem caminho
    const par = (canal: typeof fio.a) => {
      let n = 0;
      return () => (n++ === 0 ? [] : [new TransportePar({ nome: 'direto', canal, ehMembro: () => true, intervaloDoTenho: 0 })]);
    };
    const [ma, mb] = [await a.ligar(par(fio.a)), await b.ligar(par(fio.b))];
    const [da, db] = await Promise.all([ma.abrirMundo(id), mb.abrirMundo(id)]);
    return { ma, mb, da, db };
  }

  it('o Caio, sem internet, sabe pelo aparelho da Ana que a Bia saiu, e não aceita mais nada dela', async () => {
    const x = await tres();
    await x.c.m.fechar();
    const b = await semRede(x.bia, x.b.m, x.id);
    por(b.d, 'no-trem');
    await b.m.fechar();
    await x.ma.tirar(x.bia.endereco);
    await x.ma.fechar();

    const comAna = await pelosDois(x.id, x.caio, x.ana);
    await ate(semABia(comAna.ma, x.bia.endereco), 5000);
    await Promise.all([comAna.ma.fechar(), comAna.mb.fechar()]);

    const comBia = await pelosDois(x.id, x.caio, x.bia);
    await ate(() => comBia.mb.membrosDoAberto()?.fora === true, 5000);
    await dormir(300);
    expect([tem(comBia.da, 'a-tempo'), tem(comBia.da, 'no-trem'), tem(comBia.db, 'no-trem')]).toEqual([true, false, true]);
    await Promise.all([comBia.ma.fechar(), comBia.mb.fechar()]);
  }, 30_000);

  it('a nuvem que ficou para trás recebe a lista de quem a trouxe', async () => {
    const x = await tres();
    const antes = [...x.ponte.listas.get(x.espaco)!];
    await x.ma.tirar(x.bia.endereco);
    await x.c.m.atualizarMembros();
    const nova = x.ponte.listas.get(x.espaco)!;
    await Promise.all([x.ma.fechar(), x.b.m.fechar()]);
    x.ponte.listas.set(x.espaco, antes);
    await x.c.m.atualizarMembros();
    expect(x.ponte.listas.get(x.espaco)).toEqual(nova);
    expect(semABia(x.c.m, x.bia.endereco)()).toBe(true);
    await x.c.m.fechar();
  }, 30_000);

  it('dois ramos: a Ana tirou a Bia num servidor e o Caio noutro; os dois acabam fora, numa época que nenhum deles recebeu', async () => {
    const x = await tres();
    const outra = conta('Ana', x.nuvem, x.ponte, x.ana.kit);
    x.ana.porteiro.apresentar(outra.certificado);
    // (quem ficasse com o mundo aberto levaria a lista dele ao servidor que ficou para trás)
    await Promise.all([x.b.m.fechar(), x.c.m.fechar()]);
    const antes = [...x.ponte.listas.get(x.espaco)!];
    await x.ma.tirar(x.bia.endereco);
    await x.ma.fechar();
    const ramo1 = x.ponte.listas.get(x.espaco)!;
    x.ponte.listas.set(x.espaco, antes);
    const m2 = await outra.ligar();
    await m2.abrirMundo(x.id);
    await m2.tirar(x.caio.endereco);
    await m2.fechar();
    const ramo2 = x.ponte.listas.get(x.espaco)!;
    expect(escolherRamo(ramo1 as EntradaDeMembros[], ramo2 as EntradaDeMembros[]).comum).toBe(antes.length);

    // quem abre é o aparelho do ramo que perde, no servidor em que está o que ganha
    const ganha1 = escolherRamo(ramo1 as EntradaDeMembros[], ramo2 as EntradaDeMembros[]).fica === 'a';
    x.ponte.listas.set(x.espaco, ganha1 ? ramo1 : ramo2);
    const m = await (ganha1 ? outra : x.ana).ligar();
    const d = await m.abrirMundo(x.id);
    await ate(() => x.ponte.estado(x.espaco)!.membros.size === 0 && faltaMarco(x.ponte.estado(x.espaco)!).pessoas.length === 0, 5000);
    const s = x.ponte.estado(x.espaco)!;
    const recebidas = [...ramo1, ...ramo2].flatMap((e) => (e as EntradaDeMembros).chaves).filter((e) => e.para !== x.ana.endereco).map((e) => e.epoca);
    expect(s.atual).toBeGreaterThan(Math.max(...recebidas));
    await ate(() => ![...(ganha1 ? outra : x.ana).guardado.keys()].some((k) => k.includes('perdidas')));
    por(d, 'depois');
    await m.descarregar();
    for (const quem of [x.bia, x.caio]) {
      const q = await quem.ligar();
      const doc = await q.abrirMundo(x.id);
      await ate(() => q.membrosDoAberto()?.fora === true);
      await dormir(100);
      expect([tem(doc, 'a-tempo'), tem(doc, 'depois')]).toEqual([true, false]);
      await q.fechar();
    }
    await m.fechar();
  }, 30_000);

  it('quem entrou num servidor que ficou para trás entra de novo sozinho', async () => {
    const x = await tres();
    const davi = conta('Davi', x.nuvem, x.ponte);
    const link = await x.ma.convidar('editor', 7);
    await Promise.all([x.ma.fechar(), x.b.m.fechar(), x.c.m.fechar()]);
    const antes = [...x.ponte.listas.get(x.espaco)!];
    const md = await davi.ligar();
    await md.abrirMundo(await md.aceitarConvite(link));
    await md.fechar();
    // noutro servidor, sem o Davi, a Ana mexe na lista
    x.ponte.listas.set(x.espaco, antes);
    const ma = await x.ana.ligar();
    await ma.abrirMundo(x.id);
    await ma.mudarPapel(x.caio.endereco, 'leitor');
    await ma.fechar();

    const p = await pelosDois(x.id, davi, x.ana);
    await ate(() => p.ma.membrosDoAberto()?.fora === true, 5000);
    await Promise.all([p.ma.fechar(), p.mb.fechar()]);
    davi.rede.ligada = true;
    const m = await davi.ligar();
    await m.abrirMundo(x.id);
    await ate(() => x.ponte.estado(x.espaco)!.membros.has(davi.endereco), 5000);
    await ate(() => m.membrosDoAberto()?.fora === false && m.membrosDoAberto()?.papel === 'editor', 5000);
    expect(x.ponte.estado(x.espaco)!.membros.get(x.caio.endereco)?.papel).toBe('leitor');
    await m.fechar();
  }, 30_000);
});

describe('RA-5/S1: depois de revogar um aparelho, o aparelho novo lê tudo', () => {
  /** Três aparelhos da mesma pessoa (R, que vai ser revogado; A, que fica; N, novo), com um porteiro só e a nuvem. */
  function trio() {
    const kit = novoKit('pt');
    const pessoa = identidadeDaSemente(kit.semente);
    const geracoes = new Map([[1, chaveDeCaixa(kit.semente, 1).segredo]]);
    const nuvem = new Nuvem();
    const porteiro = new PorteiroSimples();
    porteiro.definirPapel(pessoa.endereco, 'dono');
    const aparelho = (nome: string) => {
      const id = novoAparelho().identidade;
      const certificado = apresentarAparelho(pessoa, id, nome);
      porteiro.apresentar(certificado);
      const armazem = new ArmazemMemoria(new Memoria());
      return {
        id,
        armazem,
        ligar: (extra: { readonly nuvem?: () => Promise<null>; readonly esperaDaNuvem?: number } = {}) =>
          MakerNoNucleo.ligar({
            pessoa: pessoa.endereco,
            publicas: publicasParaJson(pessoa.publicas),
            identidade: id,
            certificado,
            geracoes: () => geracoes,
            armazem,
            porteiro,
            canal: null,
            caminhos: () => [new LigacaoDaNuvem(nuvem)],
            lider: () => null,
            passeio: 0,
            espera: 2000,
            ...extra,
          }),
      };
    };
    return { pessoa, porteiro, r: aparelho('R'), a: aparelho('A'), n: aparelho('N') };
  }
  const basesDe = async (arm: ArmazemMemoria, doc: string, aparelho: string) => (await arm.registros(doc)).filter((x) => x.tipo === 'base' && x.aparelho === aparelho).length;

  it('R cria o mundo, A muda por cima, R revogado → uma base de A em três aberturas (no índice e no mundo), e N lê tudo', async () => {
    const { pessoa, porteiro, r, a, n } = trio();
    const mr = await r.ligar();
    const dr = await mr.criarMundo();
    const sr = DocStore.create(NOVO, { doc: dr.y });
    sr.apply({ type: 'meta.rename', name: 'Terra' });
    mr.tocar(dr.id, 'Terra');
    await mr.descarregar();
    await mr.fechar();

    const ma = await a.ligar();
    await ate(() => ma.mundos().length === 1);
    const da = await ma.abrirMundo(dr.id);
    const sa = DocStore.attach(da.y);
    sa.apply({ type: 'meta.rename', name: 'Terra Alta' });
    ma.tocar(da.id, 'Terra Alta');
    await ma.descarregar();
    const indice = ma.indice.id;
    await ma.fechar();

    expect(porteiro.revogar(revogarAparelho(pessoa, r.id.endereco))).toBe(true);
    for (let vez = 0; vez < 3; vez++) {
      const x = await a.ligar();
      await x.abrirMundo(dr.id);
      await x.porteiroMudou();
      await x.sincronizarAgora();
      await x.fechar();
    }
    expect(await basesDe(a.armazem, indice, a.id.endereco)).toBe(1);
    expect(await basesDe(a.armazem, dr.id, a.id.endereco)).toBe(1);

    const mn = await n.ligar();
    await ate(() => mn.mundos()[0]?.nome === 'Terra Alta');
    const dn = await mn.abrirMundo(dr.id);
    expect(DocStore.attach(dn.y).getMeta().name).toBe('Terra Alta');
    await mn.fechar();
  });

  it('sem ficar em dia com a nuvem, nenhuma base (fica para a próxima vez)', async () => {
    const { pessoa, porteiro, r, a } = trio();
    const mr = await r.ligar();
    const dr = await mr.criarMundo();
    DocStore.create(NOVO, { doc: dr.y });
    mr.tocar(dr.id, 'Terra');
    await mr.descarregar();
    await mr.fechar();
    const ma = await a.ligar();
    await ate(() => ma.mundos().length === 1);
    const indice = ma.indice.id;
    await ma.fechar();
    expect(porteiro.revogar(revogarAparelho(pessoa, r.id.endereco))).toBe(true);

    const calado = await a.ligar({ nuvem: async () => null, esperaDaNuvem: 50 });
    expect(await calado.porteiroMudou()).toBe(0);
    await calado.fechar();
    expect(await basesDe(a.armazem, indice, a.id.endereco)).toBe(0);
  });
});

describe('os cursores do Maker (a nota do RA-4/B1; decisão do Alcy, 13/12)', () => {
  const COMO: ComoNomear = {
    modo: 'nuvem',
    identidade: (ap) => ({ apA: { pessoa: 'ana', nome: 'Ana' }, apEu: { pessoa: 'eu', nome: '' }, apSemNome: { pessoa: 'bia', nome: '' } })[ap] ?? null,
    eu: { pessoa: 'eu', nome: 'Eu Mesma' },
    cor: (p) => (p === 'ana' ? '#112233' : null),
    textos: { alguem: 'Alguém', aparelho: 'Aparelho' },
  };
  const em = (aparelho: string, nome: string | null, cursor: unknown = { x: 1, y: 2 }) => ({ aparelho, estado: { cursor }, tela: { nome, cor: '#ffffff' } });

  it('na nuvem com conta: o nome e a cor só da lista (o anunciado não entra); o aparelho desconhecido não desenha', () => {
    expect(
      cursoresDoMapa([em('apA', 'Rainha da Inglaterra'), em('apEu', 'Outro nome'), em('apSemNome', 'Bia de mentira'), em('apX', 'Intruso'), em('apA', 'Ana', null)], COMO),
    ).toEqual([
      { x: 1, y: 2, nome: 'Ana', cor: '#112233' },
      { x: 1, y: 2, nome: 'Eu Mesma', cor: null },
      { x: 1, y: 2, nome: 'Alguém', cor: null },
    ]);
  });

  it('numa conexão local, sem nuvem: só o nome do aparelho (o anunciado), sem pessoa; sem nome, "Aparelho"', () => {
    expect(cursoresDoMapa([em('apX', 'Notebook da sala'), em('apA', null)], { ...COMO, modo: 'local' })).toEqual([
      { x: 1, y: 2, nome: 'Notebook da sala', cor: '#ffffff' },
      { x: 1, y: 2, nome: 'Aparelho', cor: '#ffffff' },
    ]);
    expect(nomeAnunciado('nuvem', 'Ana', 'PC da Ana')).toBe('Ana');
    expect(nomeAnunciado('local', 'Ana', 'PC da Ana')).toBe('PC da Ana');
  });

  it('o núcleo: pela ponte é a nuvem e o outro aparelho da pessoa é dela; só por um caminho local, é local', async () => {
    const pela = cena();
    const a = await pela.a.ligar();
    await a.criarMundo();
    expect(a.modoDosCursores()).toBe('nuvem');
    expect(a.identidadeDoAparelho(pela.enderecoDeB)).toEqual({ pessoa: pela.pessoa.endereco, nome: '' });
    await a.fechar();

    const local = cena((n) => {
      const t = new LigacaoDaNuvem(n);
      Object.defineProperty(t, 'id', { value: 'par:sala' });
      return t;
    });
    const l = await local.a.ligar();
    await l.criarMundo();
    expect(l.modoDosCursores()).toBe('local');
    await l.fechar();
  }, 15_000);
});

const HORA = 3_600_000;
const BASE_DO_MUNDO = { name: 'Terra', createdWith: 'teste', seed: 'abcd', extentKm: { ns: 100, ew: 100 } };

/** Cria um mundo com nome e o deixa fechado, já na nuvem. */
async function mundoFechado(m: MakerNoNucleo, nome: string): Promise<string> {
  const d = await m.criarMundo();
  DocStore.create({ ...BASE_DO_MUNDO, name: nome }, { doc: d.y });
  m.tocar(d.id, nome);
  await m.descarregar();
  await m.sincronizarAgora();
  await m.fecharMundo();
  return d.id;
}
async function renomear(m: MakerNoNucleo, id: string, nome: string): Promise<void> {
  const s = DocStore.attach((await m.abrirMundo(id)).y);
  s.apply({ type: 'meta.rename', name: nome });
  await m.descarregar();
  await m.fecharMundo();
}
async function nomeDe(m: MakerNoNucleo, id: string): Promise<string> {
  const nome = DocStore.attach((await m.abrirMundo(id)).y).getMeta().name;
  await m.fecharMundo();
  return nome;
}
const perguntas = (m: MakerNoNucleo) => m.ciclosParaAsTelas().flatMap((c) => c.perguntas().map((p) => ({ c, p })));
const lixeira = (m: MakerNoNucleo) => m.ciclosParaAsTelas().flatMap((c) => c.lixeira().map((x) => ({ c, x })));
const conteudo = async (arm: ArmazemMemoria, id: string) => (await arm.pedacos(id)).length;

describe('AP-6: apagar e restaurar um mundo pela base, em dois aparelhos', () => {
  it('apagar tira da lista dos dois e vai à lixeira comum; restaurar de qualquer um traz de volta, com tudo', async () => {
    const { a, b } = cena();
    const [ma, mb] = [await a.ligar(), await b.ligar()];
    const id = await mundoFechado(ma, 'Ilha');
    await ate(() => mb.mundos().length === 1);
    await mb.passear();
    expect(await conteudo(b.armazem, id)).toBeGreaterThan(0);

    await ma.apagarMundo(id);
    expect(ma.mundos()).toEqual([]);
    expect(ma.mundo(id)).toBeNull();
    // a marca de antes não existe mais: quem diz é a base
    expect((ma.indice.y.getMap('mundos').get(id) as { has(k: string): boolean }).has('apagado')).toBe(false);
    await ate(() => mb.mundos().length === 0);
    await expect(mb.abrirMundo(id)).rejects.toThrow('nao-existe');
    // na lixeira do outro aparelho, com o fim já aqui; nada a perguntar
    await mb.montarPendentes();
    await ate(() => lixeira(mb).length === 1);
    expect(lixeira(mb)[0]!.x).toMatchObject({ app: 'maker', nome: 'Ilha' });
    expect([perguntas(ma), perguntas(mb)]).toEqual([[], []]);

    const { c, x } = lixeira(mb)[0]!;
    await c.restaurar([x.doc]);
    expect(mb.mundos().map((w) => w.nome)).toEqual(['Ilha']);
    await ate(() => ma.mundos().length === 1, 8000);
    expect(await nomeDe(ma, id)).toBe('Ilha');
    await renomear(ma, id, 'Ilha de novo');
    await ma.passear();
    await mb.passear();
    expect(await nomeDe(mb, id)).toBe('Ilha de novo');
    await Promise.all([ma.fechar(), mb.fechar()]);
  }, 30_000);

  it('o mundo aberto na tela também é apagado, e o outro aparelho que o tem aberto fica sabendo', async () => {
    const { a, b } = cena();
    const [ma, mb] = [await a.ligar(), await b.ligar()];
    const id = await mundoFechado(ma, 'Aberto');
    await ate(() => mb.mundos().length === 1);
    const db = await mb.abrirMundo(id);
    await ma.abrirMundo(id);
    await ma.apagarMundo(id);
    expect(ma.aberto).toBeNull();
    await ate(() => mb.mundo(id) === null && db.fim !== null, 5000);
    expect(db.podeEscrever).toBe(false);
    await Promise.all([ma.fechar(), mb.fechar()]);
  }, 30_000);

  it('quem escreveu sem internet é perguntado só no aparelho dele; manter traz o mundo de volta para os dois', async () => {
    const { a, b, rede } = cena();
    const ma = await a.ligar();
    let mb = await b.ligar();
    const id = await mundoFechado(ma, 'Ilha');
    await ate(() => mb.mundos().length === 1);
    await mb.passear();
    await mb.fechar();
    rede.ligada = false;
    mb = await b.ligar();
    await renomear(mb, id, 'Escrito no trem');
    await mb.fechar();
    rede.ligada = true;
    await ma.apagarMundo(id);
    mb = await b.ligar();
    await ate(() => mb.mundos().length === 0);
    await mb.passear();
    await mb.montarPendentes();
    expect(perguntas(ma)).toEqual([]);
    const [q] = perguntas(mb);
    expect(q!.p).toMatchObject({ app: 'maker', tipo: 'conflito', porque: 'editou', manter: 'restaurar' });
    await q!.c.responder(q!.p, 'manter');
    expect(perguntas(mb)).toEqual([]);
    expect(mb.mundo(id)).not.toBeNull();
    await ate(() => ma.mundo(id) !== null, 8000);
    await mb.passear();
    await ma.passear();
    expect(await nomeDe(ma, id)).toBe('Escrito no trem');
    await Promise.all([ma.fechar(), mb.fechar()]);
  }, 30_000);

  it('depois das 48 h: o conteúdo sai dos dois, no índice fica só o toco, e quem ainda tinha texto é perguntado e fica com um mundo novo', async () => {
    const { a, b, rede } = cena();
    let ma = await a.ligar();
    let mb = await b.ligar();
    const id = await mundoFechado(ma, 'Ilha');
    await ate(() => mb.mundos().length === 1);
    await mb.passear();
    await mb.fechar();
    rede.ligada = false;
    mb = await b.ligar();
    await renomear(mb, id, 'Só neste aparelho');
    await mb.fechar();
    rede.ligada = true;
    await ma.apagarMundo(id);
    await ma.fechar();
    // B recebe o fim e fica com a pergunta aberta
    mb = await b.ligar();
    await mb.passear();
    await mb.montarPendentes();
    expect(perguntas(mb)).toHaveLength(1);
    await mb.fechar();

    rede.adiantado = 49 * HORA;
    ma = await a.ligar();
    await ma.passear();
    expect(await conteudo(a.armazem, id)).toBe(0);
    const toco = ma.indice.y.getMap('mundos').get(id) as unknown as { toJSON(): Record<string, unknown> };
    expect(Object.keys(toco.toJSON()).sort()).toEqual(['espaco', 'nuvem', 'saiu']);
    await ma.montarPendentes();
    expect(lixeira(ma)).toEqual([]);

    mb = await b.ligar();
    await ate(() => mb.mundos().length === 0);
    await mb.passear();
    await mb.montarPendentes();
    const [q] = perguntas(mb);
    expect(q!.p).toMatchObject({ tipo: 'conflito', manter: 'novo' });
    expect(await conteudo(b.armazem, id)).toBeGreaterThan(0);
    await q!.c.responder(q!.p, 'manter');
    expect(mb.mundos().map((w) => w.nome)).toEqual(['Só neste aparelho']);
    const novo = mb.mundos()[0]!.id;
    expect(novo).not.toBe(id);
    await mb.passear();
    expect(await conteudo(b.armazem, id)).toBe(0);
    await ate(() => ma.mundo(novo) !== null);
    expect(await nomeDe(ma, novo)).toBe('Só neste aparelho');
    await Promise.all([ma.fechar(), mb.fechar()]);
  }, 30_000);

  it('apagar sem internet: some daqui na hora, e o fim sobe quando a rede volta', async () => {
    const { a, b, rede } = cena();
    let ma = await a.ligar();
    const mb = await b.ligar();
    const id = await mundoFechado(ma, 'Ilha');
    await ate(() => mb.mundos().length === 1);
    await ma.fechar();
    rede.ligada = false;
    ma = await a.ligar();
    await ma.apagarMundo(id);
    expect(ma.mundos()).toEqual([]);
    await ma.fechar();
    ma = await a.ligar();
    // ao abrir de novo, ainda sem rede, continua fora da lista
    expect(ma.mundos()).toEqual([]);
    await ma.fechar();
    expect(mb.mundos()).toHaveLength(1);
    rede.ligada = true;
    ma = await a.ligar();
    await ma.passear();
    await ate(() => mb.mundos().length === 0);
    await Promise.all([ma.fechar(), mb.fechar()]);
  }, 30_000);

  it('apagar de vez: sai da lixeira dos dois aparelhos e não volta', async () => {
    const { a, b } = cena();
    const [ma, mb] = [await a.ligar(), await b.ligar()];
    const id = await mundoFechado(ma, 'Ilha');
    await ate(() => mb.mundos().length === 1);
    await ma.apagarMundo(id);
    await ma.montarPendentes();
    const { c, x } = lixeira(ma)[0]!;
    await c.apagarDeVez([x.doc]);
    expect(lixeira(ma)).toEqual([]);
    await mb.passear();
    await mb.montarPendentes();
    expect(lixeira(mb)).toEqual([]);
    expect([ma.mundos(), mb.mundos()]).toEqual([[], []]);
    await Promise.all([ma.fechar(), mb.fechar()]);
  }, 30_000);

  it('a marca de antes da AP-6 continua valendo: o que a nuvem ainda tem acaba pela base; o que ela não tem vira toco', async () => {
    const { a, b, nuvem } = cena();
    const [ma, mb] = [await a.ligar(), await b.ligar()];
    const [ficou, saiu] = [await mundoFechado(ma, 'O docs/apagar falhou'), await mundoFechado(ma, 'Apagado')];
    const espacos = Object.fromEntries(ma.mundos().map((w) => [w.id, w.espaco.nome]));
    ma.indice.mudar((y) => {
      for (const id of [ficou, saiu]) (y.getMap('mundos').get(id) as unknown as { set(k: string, v: unknown): void }).set('apagado', 1);
    });
    nuvem.espacos.delete(espacos[saiu]!);
    await ma.descarregar();
    expect(ma.mundos()).toEqual([]);
    await ma.passear();
    await ma.montarPendentes();
    expect(lixeira(ma)).toEqual([]);
    const cru = (id: string) => (ma.indice.y.getMap('mundos').get(id) as unknown as { toJSON(): Record<string, unknown> }).toJSON();
    expect(cru(saiu)['saiu']).toBe(true);
    expect(nuvem.espacos.get(espacos[ficou]!)!.map((e) => lerEnvelope(e)!.tipo)).toContain('fim');
    expect(nuvem.espacos.has(espacos[saiu]!)).toBe(false);
    await mb.passear();
    expect(mb.mundos()).toEqual([]);
    expect(perguntas(mb)).toEqual([]);
    await Promise.all([ma.fechar(), mb.fechar()]);
  }, 30_000);
});

describe('AP-6: apagar um mundo compartilhado, com três contas', () => {
  /** A Ana é a dona; a Bia edita; o Caio só lê. Todos já têm o mundo. */
  async function tres() {
    const nuvem = new Nuvem();
    const ponte = new PonteDeMembros();
    const [ana, bia, caio] = [conta('Ana', nuvem, ponte), conta('Bia', nuvem, ponte), conta('Caio', nuvem, ponte)];
    const [ma, mb, mc] = [await ana.ligar(), await bia.ligar(), await caio.ligar()];
    const da = await ma.criarMundo();
    DocStore.create({ ...BASE_DO_MUNDO, name: 'De todos' }, { doc: da.y });
    ma.tocar(da.id, 'De todos');
    await ma.descarregar();
    const id = da.id;
    const linkDaBia = await ma.convidar('editor', 7);
    await mb.aceitarConvite(linkDaBia);
    await mc.aceitarConvite(await ma.convidar('leitor', 7));
    const sb = DocStore.attach((await mb.abrirMundo(id)).y);
    sb.apply(PINTAR);
    await mb.descarregar();
    await ate(() => DocStore.attach(da.y).editCount() === 1, 5000);
    await mb.fecharMundo();
    const sc = DocStore.attach((await mc.abrirMundo(id)).y);
    await ate(() => sc.editCount() === 1, 5000);
    await mc.fecharMundo();
    return { nuvem, ponte, ana, bia, caio, ma, mb, mc, id, linkDaBia, espaco: ma.mundo(id)!.espaco.nome, fechar: () => Promise.all([ma.fechar(), mb.fechar(), mc.fechar()]) };
  }

  it('o aviso conta quem escreveu; quem editou guarda uma cópia que é só dele; quem só lê não é perguntado', async () => {
    const { bia, ma, mb, mc, id, fechar } = await tres();
    const apagar = ma.paraApagar(id);
    expect(await apagar.escritores()).toEqual([bia.endereco]);
    await apagar.apagarEspaco('De todos');
    expect(ma.mundos()).toEqual([]);
    for (const m of [mb, mc]) {
      await m.passear();
      await m.montarPendentes();
      expect(m.mundo(id)).toBeNull();
    }
    expect(perguntas(mc)).toEqual([]);
    const [q] = perguntas(mb);
    expect(q!.p).toMatchObject({ tipo: 'perguntar-copia', app: 'maker' });
    expect(Object.values(mb.nomesDasPessoas())).toContain('Ana');
    await q!.c.responder(q!.p, 'copia');
    expect(perguntas(mb)).toEqual([]);
    const [copia] = mb.mundos();
    expect(copia).toMatchObject({ nome: 'De todos', dono: mb.pessoa, donoNome: null });
    expect(copia!.id).not.toBe(id);
    const s = DocStore.attach((await mb.abrirMundo(copia!.id)).y);
    expect(s.editCount()).toBe(1);
    s.apply({ type: 'meta.rename', name: 'Agora é meu' });
    expect(mb.membrosDoAberto()).toMatchObject({ souDono: true, compartilhado: false });
    await fechar();
  }, 40_000);

  it('quem já foi editor e hoje só lê também pode guardar a cópia', async () => {
    const { bia, ma, mb, id, fechar } = await tres();
    await ma.abrirMundo(id);
    await ma.mudarPapel(bia.endereco, 'leitor');
    await mb.passear();
    expect(await ma.paraApagar(id).escritores()).toEqual([bia.endereco]);
    await ma.apagarMundo(id);
    await mb.passear();
    await mb.montarPendentes();
    const [q] = perguntas(mb);
    expect(q!.p.tipo).toBe('perguntar-copia');
    await q!.c.responder(q!.p, 'copia');
    expect(mb.mundos().map((w) => w.nome)).toEqual(['De todos']);
    // respondida, a pergunta não volta
    await mb.passear();
    expect(perguntas(mb)).toEqual([]);
    await fechar();
  }, 40_000);

  it('a dona restaura: o mundo volta para todos, e a pergunta some', async () => {
    const { ma, mb, mc, id, fechar } = await tres();
    await ma.fecharMundo();
    await ma.apagarMundo(id);
    await ma.passear();
    await mb.passear();
    await mb.montarPendentes();
    expect(perguntas(mb)).toHaveLength(1);
    await ma.montarPendentes();
    const { c, x } = lixeira(ma)[0]!;
    await c.restaurar([x.doc]);
    await ma.passear();
    for (const m of [mb, mc]) {
      await m.passear();
      expect(perguntas(m)).toEqual([]);
      expect(m.mundo(id)).not.toBeNull();
    }
    await fechar();
  }, 40_000);

  it('sem a nuvem, o aviso não inventa que ninguém escreveu', async () => {
    const { ana, ma, id, fechar } = await tres();
    await ma.fecharMundo();
    ana.rede.ligada = false;
    await expect(ma.paraApagar(id).escritores()).rejects.toThrow('sem-rede');
    await fechar();
  }, 40_000);

  it('um editor com um app mexido não encerra o mundo da dona, nem o documento nem o espaço', async () => {
    const { nuvem, bia, ma, mb, id, espaco, linkDaBia, fechar } = await tres();
    // pelo app, a base recusa
    await expect((await mb.abrirMundo(id)).fazerFim({ motivo: 'apagado', nome: 'x' })).rejects.toThrow('sem-permissao');
    await mb.fecharMundo();
    // à mão, com a chave e a assinatura certas, quem recebe recusa
    const ultimo = (await bia.armazem.ultimo(id, bia.aparelho))!;
    const chave = lerLink(linkDaBia)!.chaves[0]!;
    const e = montarEnvelope({ tipo: 'fim', doc: id, epoca: chave.epoca, aparelho: bia.aparelho, seq: ultimo.seq + 1, anterior: ultimo.id, chave, identidade: bia.identidade, conteudo: new Uint8Array(20), claro: { tipo: 'fim', retrato: {}, documentos: null } });
    nuvem.espacos.get(espaco)!.push(e.bytes);
    await ma.trocarDeNovo();
    await dormir(100);
    expect(ma.mundo(id)).not.toBeNull();
    expect(ma.aberto!.podeEscrever).toBe(true);
    await fechar();
  }, 40_000);

  it('um convite com o id de outro documento da pessoa é recusado, e o documento fica como estava', async () => {
    const { bia, ma, mb, id, fechar } = await tres();
    const meu = await mundoFechado(mb, 'Só da Bia');
    await ma.abrirMundo(id);
    const link = lerLink(await ma.convidar('editor', 7))!;
    for (const doc of [meu, mb.indice.id]) await expect(mb.aceitarConvite(escreverLink({ ...link, doc }))).rejects.toThrow('convite');
    expect(mb.mundo(meu)).toMatchObject({ dono: mb.pessoa, nome: 'Só da Bia' });
    expect(await conteudo(bia.armazem, meu)).toBeGreaterThan(0);
    expect(await nomeDe(mb, meu)).toBe('Só da Bia');
    await fechar();
  }, 40_000);

  it('num aparelho em que o id do mundo é o de um documento de outro app, o mundo não abre e o documento fica como estava', async () => {
    const { bia, ma, mb, id, fechar } = await tres();
    await mb.fechar();
    // o outro aparelho da Bia: o mesmo índice, e com o id do mundo um documento do Writer
    await bia.armazem.apagarDocumento(id);
    const chaveiro = new Chaveiro(id);
    chaveiro.novaEpoca();
    const dela = new PorteiroSimples();
    dela.apresentar(bia.certificado);
    dela.definirPapel(bia.endereco, 'dono');
    const historia = await Documento.abrir({ id, tipo: 'historia', armazem: bia.armazem, identidade: bia.identidade, chaveiro, porteiro: dela, canal: null });
    historia.mudar((y) => y.getMap('ficha').set('titulo', 'Segredo'));
    await historia.fechar();
    const antes = [(await bia.armazem.registros(id)).length, await conteudo(bia.armazem, id)];
    const outro = await bia.ligar();
    await outro.passear();
    await expect(outro.abrirMundo(id)).rejects.toThrow('convite');
    await ma.apagarMundo(id);
    await outro.passear();
    expect([(await bia.armazem.registros(id)).length, await conteudo(bia.armazem, id)]).toEqual(antes);
    await outro.fechar();
    await fechar();
  }, 40_000);
});
