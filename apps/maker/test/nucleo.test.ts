// SPDX-License-Identifier: MPL-2.0

/**
 * O Maker no núcleo (X6): dois aparelhos da mesma pessoa com o mundo como documento do `@ekfrase/sincronia`, por uma
 * "nuvem" na memória (um caminho que guarda e repassa os envelopes por espaço, como a ponte); a migração dos mundos de
 * antes; os arquivos de referência abrindo iguais. X6b: duas e três CONTAS no mesmo mundo, com a lista de membros numa
 * "ponte" na memória que confere como a de verdade (o editor escreve, o leitor não, tirar abre a época nova).
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { apresentarAparelho, chaveDeCaixa, declararCaixa, doBase64url, identidadeDaSemente, novoAparelho, novoKit, publicasParaJson, revogarAparelho, type Identidade } from '@ekfrase/identidade';
import { catalogPlugin, DocStore, loadFile, missingPlugins, pluginNeeds, saveFile } from '@ekfrase/maker-doc';
import { ArmazemMemoria, cabeNoRegistro, codigoDoSegredo, lerEntrada, lerEnvelope, lerRegistro, Memoria, papelNoEspaco, PorteiroSimples } from '@ekfrase/sincronia';
import { Avisos, ligado, RESUMO_VAZIO, SEM_LIMITE, type Chegada, type Fonte, type Transporte } from '@ekfrase/transporte';
import { describe, expect, it } from 'vitest';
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
  guardar(espaco: string, envs: readonly Uint8Array[], de: LigacaoDaNuvem): void {
    const lista = this.espacos.get(espaco) ?? [];
    const novos = envs.filter((b) => !lista.some((x) => x.length === b.length && x.every((v, i) => v === b[i])));
    lista.push(...novos);
    this.espacos.set(espaco, lista);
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
  const a = novoAparelho().identidade;
  const b = novoAparelho().identidade;
  const certificados = [apresentarAparelho(pessoa, a, 'A'), apresentarAparelho(pessoa, b, 'B')];
  const aparelho = (id: Identidade) => {
    const certificado = certificados[id === a ? 0 : 1];
    const porteiro = new PorteiroSimples();
    for (const c of certificados) porteiro.apresentar(c);
    porteiro.definirPapel(pessoa.endereco, 'dono');
    const apagados: string[] = [];
    return {
      apagados,
      ligar: () =>
        MakerNoNucleo.ligar({
          pessoa: pessoa.endereco,
          publicas: publicasParaJson(pessoa.publicas),
          identidade: id,
          certificado,
          geracoes: () => geracoes,
          armazem: new ArmazemMemoria(new Memoria()),
          porteiro,
          canal: null,
          caminhos: () => [caminho(nuvem)],
          lider: () => null,
          apagarEspaco: async (e) => (apagados.push(e), nuvem.espacos.delete(e)),
          espera: 2000,
        }),
    };
  };
  return { kit, pessoa, geracoes, nuvem, a: aparelho(a), b: aparelho(b), enderecoDeB: b.endereco };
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

  it('apagar um mundo: sai da lista dos dois aparelhos, da nuvem e do armazém', async () => {
    const { a, b } = cena();
    const ma = await a.ligar();
    const d = await ma.criarMundo();
    DocStore.create(NOVO, { doc: d.y });
    ma.tocar(d.id, 'Para apagar');
    await ma.descarregar();
    const mb = await b.ligar();
    await ate(() => mb.mundos().length === 1);
    const espaco = ma.mundo(d.id)!.espaco.nome;
    await ma.apagarMundo(d.id);
    expect(ma.mundos()).toEqual([]);
    expect(a.apagados).toEqual([espaco]);
    await ate(() => mb.mundos().length === 0);
    await expect(mb.abrirMundo(d.id)).rejects.toThrow('nao-existe');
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
 * o aparelho da conta que manda, só o dono muda a lista, o `aceita` só de quem não é membro, o convite pelo segredo).
 */
class PonteDeMembros {
  readonly listas = new Map<string, unknown[]>();
  readonly pessoas = new Map<string, { nome: string; certificados: unknown[]; declaracao: unknown }>();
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
        this.listas.set(espaco, [...(this.listas.get(espaco) ?? []), entrada]);
        return { ok: true };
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

/** Uma conta (uma pessoa com um aparelho) ligada à nuvem e à ponte dos membros. */
function conta(nome: string, nuvem: Nuvem, ponte: PonteDeMembros) {
  const kit = novoKit('pt');
  const pessoa = identidadeDaSemente(kit.semente);
  const geracoes = new Map([[1, chaveDeCaixa(kit.semente, 1).segredo]]);
  const ap = novoAparelho().identidade;
  const certificado = apresentarAparelho(pessoa, ap, `PC de ${nome}`);
  ponte.pessoas.set(pessoa.endereco, { nome, certificados: [certificado], declaracao: declararCaixa(kit.semente, 1) });
  const porteiro = new PorteiroSimples();
  porteiro.apresentar(certificado);
  porteiro.definirPapel(pessoa.endereco, 'dono');
  const coisas = new Map<string, string>();
  const guardado: Guardado = { ler: (c) => coisas.get(c) ?? null, gravar: (c, v) => (v === null ? coisas.delete(c) : coisas.set(c, v)) };
  return {
    endereco: pessoa.endereco,
    aparelho: ap.endereco,
    guardado: coisas,
    ligar: () =>
      MakerNoNucleo.ligar({
        pessoa: pessoa.endereco,
        publicas: publicasParaJson(pessoa.publicas),
        identidade: ap,
        certificado,
        geracoes: () => geracoes,
        armazem: new ArmazemMemoria(new Memoria()),
        porteiro,
        canal: null,
        caminhos: () => [new LigacaoDaNuvem(nuvem)],
        lider: () => null,
        membros: ponte.para(pessoa.endereco),
        guardado,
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
      await x.conferirRevogacoes();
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
    expect(await calado.conferirRevogacoes()).toBe(0);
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
