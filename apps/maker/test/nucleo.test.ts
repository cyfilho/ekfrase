// SPDX-License-Identifier: MPL-2.0

/**
 * O Maker no núcleo (X6, parte 1): dois aparelhos da mesma pessoa com o mundo como documento do `@ekfrase/sincronia`,
 * por uma "nuvem" na memória (um caminho que guarda e repassa os envelopes por espaço, como a ponte); a migração dos
 * mundos de antes; os arquivos de referência abrindo iguais.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { apresentarAparelho, chaveDeCaixa, identidadeDaSemente, novoAparelho, novoKit, type Identidade } from '@ekfrase/identidade';
import { catalogPlugin, DocStore, loadFile, missingPlugins, pluginNeeds, saveFile } from '@ekfrase/maker-doc';
import { ArmazemMemoria, lerEnvelope, Memoria, PorteiroSimples } from '@ekfrase/sincronia';
import { Avisos, ligado, RESUMO_VAZIO, SEM_LIMITE, type Chegada, type Fonte, type Transporte } from '@ekfrase/transporte';
import { describe, expect, it } from 'vitest';
import { migrar, type FonteAntiga } from '../src/migracao';
import { MakerNoNucleo } from '../src/nucleo';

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

/** Uma pessoa com dois aparelhos (A e B), as gerações e a nuvem. */
function cena() {
  const kit = novoKit('pt');
  const pessoa = identidadeDaSemente(kit.semente);
  const geracoes = new Map([[1, chaveDeCaixa(kit.semente, 1).segredo]]);
  const nuvem = new Nuvem();
  const a = novoAparelho().identidade;
  const b = novoAparelho().identidade;
  const certificados = [apresentarAparelho(pessoa, a, 'A'), apresentarAparelho(pessoa, b, 'B')];
  const aparelho = (id: Identidade) => {
    const porteiro = new PorteiroSimples();
    for (const c of certificados) porteiro.apresentar(c);
    porteiro.definirPapel(pessoa.endereco, 'dono');
    const apagados: string[] = [];
    return {
      apagados,
      ligar: () =>
        MakerNoNucleo.ligar({
          pessoa: pessoa.endereco,
          identidade: id,
          geracoes: () => geracoes,
          armazem: new ArmazemMemoria(new Memoria()),
          porteiro,
          canal: null,
          caminhos: () => [new LigacaoDaNuvem(nuvem)],
          lider: () => null,
          apagarEspaco: async (e) => (apagados.push(e), nuvem.espacos.delete(e)),
          espera: 2000,
        }),
    };
  };
  return { kit, pessoa, geracoes, nuvem, a: aparelho(a), b: aparelho(b) };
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
