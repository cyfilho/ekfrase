// SPDX-License-Identifier: MPL-2.0

/**
 * Os plugins guardados neste aparelho (X5b, `packages/interface/src/plugins.ts`): o que a tela "Plugins" de Minha conta
 * lê, tira e desinstala, e o que o app liga no `Correio`. O armazém é um `localStorage` de mentira, em memória.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { sha256 } from '@noble/hashes/sha2.js';
import { bytesToHex } from '@noble/hashes/utils.js';
import { Correio, descreverPermissoes, lerManifestoApp, lerManifestoPlugin, type ManifestoPlugin } from '../packages/motor/src/index.ts';
import { aoMudarPlugins, CHAVE_DOS_PLUGINS, desinstalarPlugin, guardarPlugin, ligarPluginsGuardados, pluginsInstalados, tirarPermissao } from '../packages/interface/src/plugins.ts';

// os mesmos exemplos do `motor.test.ts` (importar de lá rodaria os testes dele aqui também)
const APP_WRITER = {
  v: 1,
  id: 'writer',
  nome: 'writer.nome',
  versao: '0.3.0',
  apiVersion: 1,
  donoDe: ['historia', 'cena', 'ideias'],
  oferece: ['writer.ideias.criar'],
  emite: ['writer.ideia.criada'],
  pede: ['documentos.ler:historia'],
  ekfr: ['writer'],
  castelo: 'writer',
  encaixes: [{ id: 'exportadores', tipo: 'logica' }],
};
const PLUGIN_FALAS = {
  v: 1,
  id: 'ekfrase.falas-do-zelador',
  nome: 'Falas do zelador',
  descricao: 'Mais falas para o zelador do Grande Hall.',
  versao: '1.0.0',
  apiVersion: 1,
  tipo: 'dados',
  encaixe: 'castelo.falas',
  autor: 'ekfrase',
  permissoes: ['writer.ideias.criar', 'rede:exemplo.org', 'documentos.ler:diario'],
  arquivos: { 'dados.json': '' },
  entrada: null,
};

class Armazem {
  readonly m = new Map<string, string>();
  getItem(k: string) {
    return this.m.get(k) ?? null;
  }
  setItem(k: string, v: string) {
    this.m.set(k, String(v));
  }
  removeItem(k: string) {
    this.m.delete(k);
  }
  clear() {
    this.m.clear();
  }
}

const armazem = new Armazem();
(globalThis as { localStorage?: unknown }).localStorage = armazem;

const plugin = (x: unknown): ManifestoPlugin => {
  const l = lerManifestoPlugin(x);
  if (!l.ok) throw new Error(`${l.erro} ${l.onde}`);
  return l.valor;
};
const hash = bytesToHex(sha256(new Uint8Array([1])));
const DA_EKFRASE = plugin({ ...PLUGIN_FALAS, arquivos: { 'dados.json': hash } });
const DE_FORA = plugin({ ...PLUGIN_FALAS, arquivos: { 'dados.json': hash }, id: 'ana.temas', nome: 'Temas da Ana', autor: 'a'.repeat(32), permissoes: ['evento:writer.ideia.criada'] });

describe('os plugins guardados no aparelho', () => {
  beforeEach(() => armazem.clear());

  it('sem nada guardado, a lista é vazia (também com lixo no armazém)', () => {
    expect(pluginsInstalados()).toEqual([]);
    armazem.setItem(CHAVE_DOS_PLUGINS, '{não é json');
    expect(pluginsInstalados()).toEqual([]);
    armazem.setItem(CHAVE_DOS_PLUGINS, JSON.stringify({ v: 2, plugins: [] }));
    expect(pluginsInstalados()).toEqual([]);
  });

  it('guarda o manifesto e só as permissões que ele pede; a lista sai em ordem de nome', () => {
    guardarPlugin(DE_FORA, ['evento:writer.ideia.criada']);
    const g = guardarPlugin(DA_EKFRASE, ['rede:exemplo.org', 'writer.ideias.criar', 'rede:outro.org', 'writer.ideias.criar']);
    expect(g.concedidas).toEqual(['rede:exemplo.org', 'writer.ideias.criar']);
    expect(pluginsInstalados().map((p) => p.manifesto.id)).toEqual(['ekfrase.falas-do-zelador', 'ana.temas']);
    // guardar de novo troca, não repete
    guardarPlugin(DA_EKFRASE, []);
    expect(pluginsInstalados()).toHaveLength(2);
    expect(pluginsInstalados()[0]!.concedidas).toEqual([]);
  });

  it('ao ler, confere tudo de novo: o manifesto mexido some, a permissão que ele não pede sai, o repetido conta uma vez', () => {
    const mexido = { ...DA_EKFRASE, id: 'Maiúscula.errada' };
    armazem.setItem(
      CHAVE_DOS_PLUGINS,
      JSON.stringify({
        v: 1,
        plugins: [
          { manifesto: mexido, concedidas: [] },
          { manifesto: DE_FORA, concedidas: ['evento:writer.ideia.criada', 'documentos.ler:diario', 42] },
          { manifesto: DE_FORA, concedidas: [] },
          null,
        ],
      }),
    );
    const lista = pluginsInstalados();
    expect(lista.map((p) => p.manifesto.id)).toEqual(['ana.temas']);
    expect(lista[0]!.concedidas).toEqual(['evento:writer.ideia.criada']);
  });

  it('tirar uma permissão e desinstalar mudam o guardado, o correio e avisam quem ouve', async () => {
    const app = lerManifestoApp(APP_WRITER);
    if (!app.ok) throw new Error(app.erro);
    const correio = new Correio();
    correio.registrarApp(app.valor, () => 'feito');
    guardarPlugin(DA_EKFRASE, ['writer.ideias.criar', 'rede:exemplo.org']);
    guardarPlugin(DE_FORA, ['evento:writer.ideia.criada']);
    ligarPluginsGuardados(correio);
    // a rede não fica no correio que não a deixa, mas continua guardada (a tela mostra em vermelho)
    expect(correio.permissoesDe('plugin:ekfrase.falas-do-zelador')).toEqual(['writer.ideias.criar']);
    expect((await correio.pedir('plugin:ekfrase.falas-do-zelador', 'writer.ideias.criar')).ok).toBe(true);

    let avisos = 0;
    const parar = aoMudarPlugins(() => avisos++);
    tirarPermissao('ekfrase.falas-do-zelador', 'writer.ideias.criar', correio);
    expect(pluginsInstalados()[0]!.concedidas).toEqual(['rede:exemplo.org']);
    expect(correio.permissoesDe('plugin:ekfrase.falas-do-zelador')).toEqual([]);
    expect(await correio.pedir('plugin:ekfrase.falas-do-zelador', 'writer.ideias.criar')).toMatchObject({ ok: false, erro: 'sem-permissao' });

    desinstalarPlugin('ana.temas', correio);
    expect(pluginsInstalados().map((p) => p.manifesto.id)).toEqual(['ekfrase.falas-do-zelador']);
    expect(await correio.pedir('plugin:ana.temas', 'writer.ideias.criar')).toMatchObject({ ok: false, erro: 'desconhecido' });
    expect(avisos).toBe(2);
    parar();
    desinstalarPlugin('ekfrase.falas-do-zelador');
    expect(avisos).toBe(2);
    expect(pluginsInstalados()).toEqual([]);
  });

  it('a tela descreve as concedidas com a rede primeiro e o sensível marcado', () => {
    const d = descreverPermissoes(['writer.ideias.criar', 'documentos.ler:diario', 'rede:exemplo.org']);
    expect(d.map((x) => [x.chave, x.perigo])).toEqual([
      ['motor.permissao.rede', 'rede'],
      ['motor.permissao.tipo', 'sensivel'],
      ['motor.permissao.acao', 'comum'],
    ]);
  });
});
