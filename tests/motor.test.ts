// SPDX-License-Identifier: MPL-2.0

/**
 * O Motor (X5): o correio entre os apps (permissões, donos, eventos), os manifestos, os plugins de dados e o catálogo
 * assinado. "Pronto quando" (COMECAR): um pedido sem permissão é recusado; o catálogo com a assinatura errada não instala.
 */
import { describe, expect, it } from 'vitest';
import { ed25519 } from '@noble/curves/ed25519.js';
import { blake2b } from '@noble/hashes/blake2.js';
import { sha256 } from '@noble/hashes/sha2.js';
import { bytesToHex } from '@noble/hashes/utils.js';
import { assinar, identidadeDaSemente } from '../packages/identidade/src/index.ts';
import { CHAVE_EKFRASE } from '../packages/atualizacoes/src/chave.ts';
import {
  bytesParaAssinarPlugin,
  CHAVE_DO_CATALOGO,
  conferirCatalogo,
  conferirDados,
  conferirDeAutor,
  conferirDoCatalogo,
  Correio,
  descreverPermissoes,
  ErroDeRegistro,
  ESQUEMAS,
  lerChaveMinisign,
  lerManifestoApp,
  lerManifestoPlugin,
  lerMensagem,
  lerPermissao,
  type ManifestoApp,
  type ManifestoPlugin,
} from '../packages/motor/src/index.ts';

const b64 = (b: Uint8Array) => btoa(String.fromCharCode(...b));
const utf8 = (t: string) => new TextEncoder().encode(t);

/** Um assinador minisign de teste (o formato do `minisign -S`, pré-hash ED). */
export function chaveDeTeste(semente: number) {
  const segredo = new Uint8Array(32).fill(semente);
  const publica = ed25519.getPublicKey(segredo);
  const id = new Uint8Array(8).fill(semente + 1);
  const texto = b64(new Uint8Array([0x45, 0x64, ...id, ...publica]));
  const assinarBytes = (bytes: Uint8Array, comentario = 'timestamp:1764288000') => {
    const sig = ed25519.sign(blake2b(bytes, { dkLen: 64 }), segredo);
    const global = ed25519.sign(new Uint8Array([...sig, ...utf8(comentario)]), segredo);
    return `untrusted comment: assinatura de teste\n${b64(new Uint8Array([0x45, 0x44, ...id, ...sig]))}\ntrusted comment: ${comentario}\n${b64(global)}\n`;
  };
  return { texto, chave: lerChaveMinisign(texto)!, assinar: assinarBytes };
}

export const APP_WRITER = {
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

export const APP_NOTAS = {
  ...APP_WRITER,
  id: 'notas',
  nome: 'notas.nome',
  versao: '0.1.0',
  donoDe: ['nota'],
  oferece: ['notas.abrir'],
  emite: [],
  pede: ['writer.ideias.criar', 'evento:writer.ideia.criada'],
  ekfr: ['notas'],
  castelo: null,
  encaixes: [],
};

export const PLUGIN_FALAS = {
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

const app = (x: unknown): ManifestoApp => {
  const l = lerManifestoApp(x);
  if (!l.ok) throw new Error(`${l.erro} ${l.onde}`);
  return l.valor;
};
const plugin = (x: unknown): ManifestoPlugin => {
  const l = lerManifestoPlugin(x);
  if (!l.ok) throw new Error(`${l.erro} ${l.onde}`);
  return l.valor;
};
const dadosFalas = utf8(JSON.stringify({ falas: [{ npc: 'zelador', periodo: 'manha', texto: { 'pt-BR': 'Bom dia!', en: 'Good morning!' } }] }));
const pluginFalas = () => plugin({ ...PLUGIN_FALAS, arquivos: { 'dados.json': bytesToHex(sha256(dadosFalas)) } });

describe('manifestos', () => {
  it('lê o manifesto de um app e recusa o que foge da regra, dizendo onde', () => {
    expect(app(APP_WRITER).id).toBe('writer');
    expect(lerManifestoApp({ ...APP_WRITER, extra: 1 })).toMatchObject({ ok: false, erro: 'campo-a-mais', onde: '$.extra' });
    expect(lerManifestoApp({ ...APP_WRITER, oferece: ['notas.abrir'] })).toMatchObject({ ok: false, erro: 'acao-de-outro' });
    expect(lerManifestoApp({ ...APP_WRITER, id: 'documentos' })).toMatchObject({ ok: false, onde: '$.id' });
    expect(lerManifestoApp({ ...APP_WRITER, apiVersion: 2 })).toMatchObject({ ok: false, erro: 'api-version' });
    expect(lerManifestoApp({ ...APP_WRITER, pede: ['documentos.ler'] })).toMatchObject({ ok: false, erro: 'permissao' });
    expect(lerManifestoApp({ ...APP_WRITER, encaixes: [{ id: 'temas', tipo: 'dados' }] })).toMatchObject({ ok: false, erro: 'campo-faltando' });
  });

  it('lê o manifesto de um plugin: o de dados sem entrada, o de lógica com um .js que está nos arquivos', () => {
    expect(pluginFalas().tipo).toBe('dados');
    expect(lerManifestoPlugin({ ...PLUGIN_FALAS, arquivos: { 'dados.json': 'x' } })).toMatchObject({ ok: false });
    const h = 'a'.repeat(64);
    expect(lerManifestoPlugin({ ...PLUGIN_FALAS, tipo: 'logica', arquivos: { 'gerar.js': h }, entrada: 'gerar.js' }).ok).toBe(true);
    expect(lerManifestoPlugin({ ...PLUGIN_FALAS, tipo: 'logica', arquivos: { 'gerar.js': h }, entrada: 'outro.js' })).toMatchObject({ ok: false, onde: '$.entrada' });
    expect(lerManifestoPlugin({ ...PLUGIN_FALAS, arquivos: { '../fora.json': h, 'dados.json': h } })).toMatchObject({ ok: false, erro: 'valor' });
  });

  it('as permissões: quatro formas; a rede primeiro e o diário como sensível no "Este plugin poderá"', () => {
    expect(lerPermissao('documentos.ler:mundo')).toEqual({ forma: 'tipo', acao: 'documentos.ler', tipo: 'mundo' });
    expect(lerPermissao('documentos.ler')).toBeNull();
    expect(lerPermissao('writer.ideias.criar:x')).toBeNull();
    expect(lerPermissao('rede:*.exemplo.org')).toBeNull();
    expect(descreverPermissoes(PLUGIN_FALAS.permissoes).map((d) => d.perigo)).toEqual(['rede', 'sensivel', 'comum']);
  });
});

describe('o correio entre os apps', () => {
  const montar = (opcoes = {}) => {
    const c = new Correio({ tempoMaximo: 200, ...opcoes });
    const ideias: unknown[] = [];
    c.registrarApp(app(APP_WRITER), (m) => {
      ideias.push(m.dados);
      return { criada: true };
    });
    c.registrarApp(app(APP_NOTAS), () => ({ aberta: true }));
    c.registrarServico('documentos', ['documentos.ler'], (m) => ({ tipo: (m.dados as { tipo: string }).tipo }));
    return { c, ideias };
  };

  it('um pedido com permissão chega ao dono; um sem permissão é recusado', async () => {
    const { c, ideias } = montar();
    expect(await c.pedir('app:notas', 'writer.ideias.criar', { texto: 'uma ideia' })).toEqual({ ok: true, valor: { criada: true } });
    expect(ideias).toEqual([{ texto: 'uma ideia' }]);
    expect(await c.pedir('app:writer', 'notas.abrir')).toEqual({ ok: false, erro: 'sem-permissao' });
    expect(await c.pedir('app:notas', 'documentos.ler', { tipo: 'historia' })).toEqual({ ok: false, erro: 'sem-permissao' });
    expect(await c.pedir('app:writer', 'documentos.ler', { tipo: 'historia' })).toMatchObject({ ok: true });
    expect(await c.pedir('app:notas', 'documentos.ler', { tipo: 'nota' })).toMatchObject({ ok: true }); // os próprios dados
    expect(await c.pedir('app:notas', 'documentos.ler')).toEqual({ ok: false, erro: 'formato' });
  });

  it('ninguém fala em nome de outro, nem pede o que ninguém oferece', async () => {
    const { c } = montar();
    const msg = { v: 1, id: 'x1', de: 'app:notas', para: 'app:writer', tipo: 'pedido', acao: 'writer.ideias.criar', dados: null };
    expect(await c.entregar(msg, 'plugin:ekfrase.falas-do-zelador')).toEqual({ ok: false, erro: 'remetente-falso' });
    expect(await c.entregar({ ...msg, para: 'app:notas' }, 'app:notas')).toEqual({ ok: false, erro: 'sem-dono' });
    expect(await c.pedir('app:notas', 'writer.ideias.apagar')).toEqual({ ok: false, erro: 'sem-dono' });
    expect(await c.entregar({ ...msg, extra: 1 }, 'app:notas')).toEqual({ ok: false, erro: 'formato' });
    expect(await c.pedir('app:vernakula', 'writer.ideias.criar')).toEqual({ ok: false, erro: 'desconhecido' });
  });

  it('um tipo de dado tem um dono só', () => {
    const { c } = montar();
    expect(() => c.registrarApp(app({ ...APP_NOTAS, id: 'outro', oferece: [], pede: [], donoDe: ['historia'] }))).toThrow(ErroDeRegistro);
    expect(c.donoDe('nota')).toBe('notas');
  });

  it('o plugin só tem o que foi concedido; a rede vem desligada; o sensível pede confirmação; revogar vale já', async () => {
    const perguntas: string[] = [];
    const { c } = montar({ confirmarSensivel: async (_q: string, p: string) => (perguntas.push(p), true) });
    c.registrarServico('rede', ['rede.buscar'], () => 'nunca');
    const quem = 'plugin:ekfrase.falas-do-zelador' as const;
    expect(() => c.instalarPlugin(pluginFalas(), ['notas.abrir'])).toThrow(ErroDeRegistro);
    expect(c.instalarPlugin(pluginFalas(), ['writer.ideias.criar', 'rede:exemplo.org', 'documentos.ler:diario'])).toEqual(['writer.ideias.criar', 'documentos.ler:diario']);
    expect(await c.pedir(quem, 'writer.ideias.criar')).toMatchObject({ ok: true });
    expect(await c.pedir(quem, 'notas.abrir')).toEqual({ ok: false, erro: 'sem-permissao' });
    expect(await c.pedir(quem, 'documentos.ler', { tipo: 'diario' })).toMatchObject({ ok: true });
    expect(await c.pedir(quem, 'documentos.ler', { tipo: 'diario' })).toMatchObject({ ok: true });
    expect(perguntas).toEqual(['documentos.ler:diario']); // a cada uso novo, não a cada pedido
    c.revogar(quem, 'writer.ideias.criar');
    expect(await c.pedir(quem, 'writer.ideias.criar')).toEqual({ ok: false, erro: 'sem-permissao' });
  });

  it('sem quem confirme, o sensível é não', async () => {
    const { c } = montar();
    c.instalarPlugin(pluginFalas(), ['documentos.ler:diario']);
    expect(await c.pedir('plugin:ekfrase.falas-do-zelador', 'documentos.ler', { tipo: 'diario' })).toEqual({ ok: false, erro: 'sem-confirmacao' });
  });

  it('os dados passam copiados; o dono que falha ou demora não derruba quem pediu', async () => {
    const c = new Correio({ tempoMaximo: 50 });
    let visto: { lista: number[] } | undefined;
    c.registrarApp(app({ ...APP_WRITER, oferece: ['writer.ideias.criar', 'writer.ideias.lenta', 'writer.ideias.quebrada'] }), (m) => {
      if (m.acao === 'writer.ideias.lenta') return new Promise(() => {});
      if (m.acao === 'writer.ideias.quebrada') throw new Error('segredo do writer');
      visto = m.dados as { lista: number[] };
      return null;
    });
    c.registrarApp(app({ ...APP_NOTAS, pede: ['writer.ideias.criar', 'writer.ideias.lenta', 'writer.ideias.quebrada'] }));
    const dados = { lista: [1] };
    await c.pedir('app:notas', 'writer.ideias.criar', dados);
    dados.lista.push(2);
    expect(visto).toEqual({ lista: [1] });
    expect(await c.pedir('app:notas', 'writer.ideias.lenta')).toEqual({ ok: false, erro: 'demorou' });
    expect(await c.pedir('app:notas', 'writer.ideias.quebrada')).toEqual({ ok: false, erro: 'falhou' });
    expect(await c.pedir('app:notas', 'writer.ideias.criar', () => 1)).toEqual({ ok: false, erro: 'formato' });
    expect(await c.pedir('app:notas', 'writer.ideias.criar', 'x'.repeat(300 * 1024))).toEqual({ ok: false, erro: 'grande-demais' });
  });

  it('os eventos: só o dono manda, só quem tem a permissão ouve', () => {
    const { c } = montar();
    const ouvidos: unknown[] = [];
    expect(c.ouvir('app:notas', 'writer.ideia.criada', (e) => ouvidos.push(e.dados))).not.toBeNull();
    c.instalarPlugin(pluginFalas(), []);
    expect(c.ouvir('plugin:ekfrase.falas-do-zelador', 'writer.ideia.criada', () => ouvidos.push('plugin'))).toBeNull();
    expect(c.emitir('app:notas', 'writer.ideia.criada', 1)).toBe(false);
    expect(c.emitir('app:writer', 'writer.ideia.criada', { id: 7 })).toBe(true);
    expect(ouvidos).toEqual([{ id: 7 }]);
  });

  it('a mensagem de fora é lida com rigor', () => {
    const m = { v: 1, id: 'a-1', de: 'app:notas', para: 'nucleo:documentos', tipo: 'pedido', acao: 'documentos.ler', dados: { tipo: 'nota' } };
    expect(lerMensagem(m)).toEqual(m);
    expect(lerMensagem({ ...m, de: 'app:documentos' })).toBeNull();
    expect(lerMensagem({ ...m, para: 'nucleo:writer' })).toBeNull();
    expect(lerMensagem({ ...m, id: 'a b' })).toBeNull();
    expect(lerMensagem({ ...m, v: 2 })).toBeNull();
  });
});

describe('os plugins de dados', () => {
  it('o dados.json passa pelo esquema do encaixe', () => {
    expect(conferirDados(ESQUEMAS['falas']!, dadosFalas)).toEqual({ ok: true });
    expect(conferirDados(ESQUEMAS['falas']!, { falas: [{ npc: 'zelador', periodo: 'madrugada', texto: {} }] })).toEqual({ ok: false, onde: '$.falas[0].periodo' });
    expect(conferirDados(ESQUEMAS['tema']!, { nome: { 'pt-BR': 'Mar' }, claro: { fundo: '#ffffff' }, escuro: { fundo: 'red' } })).toEqual({ ok: false, onde: '$.escuro.fundo' });
    expect(conferirDados(ESQUEMAS['falas']!, utf8('{"falas":[],"__proto__":{}}'))).toMatchObject({ ok: false });
    expect(conferirDados(ESQUEMAS['falas']!, utf8('{'))).toEqual({ ok: false, onde: '$' });
  });
});

describe('o catálogo assinado', () => {
  const ekfrase = chaveDeTeste(3);
  const outra = chaveDeTeste(9);
  const pacote = utf8('o pacote .ekfr do plugin');
  const catalogo = utf8(
    JSON.stringify({
      v: 1,
      emitido: '2026-11-28',
      plugins: [{ id: PLUGIN_FALAS.id, versao: '1.0.0', tipo: 'dados', encaixe: 'castelo.falas', autor: 'ekfrase', sha256: bytesToHex(sha256(pacote)) }],
    }),
  );

  it('a chave do catálogo é a da Ekfrase (a mesma das atualizações)', () => {
    expect(CHAVE_EKFRASE).toContain(CHAVE_DO_CATALOGO);
    expect(lerChaveMinisign(CHAVE_EKFRASE)).not.toBeNull();
  });

  it('com o lacre certo, instala; com o lacre errado ou o catálogo mexido, não', () => {
    const ok = conferirCatalogo(catalogo, ekfrase.assinar(catalogo), ekfrase.chave);
    expect(ok.ok).toBe(true);
    expect(conferirCatalogo(catalogo, outra.assinar(catalogo), ekfrase.chave)).toEqual({ ok: false, motivo: 'outra-chave' });
    const mexido = catalogo.slice();
    mexido[20] = (mexido[20] ?? 0) ^ 1;
    expect(conferirCatalogo(mexido, ekfrase.assinar(catalogo), ekfrase.chave)).toEqual({ ok: false, motivo: 'assinatura' });
    const comentarioTrocado = ekfrase.assinar(catalogo).replace('timestamp:1764288000', 'timestamp:1');
    expect(conferirCatalogo(catalogo, comentarioTrocado, ekfrase.chave)).toEqual({ ok: false, motivo: 'assinatura' });
    expect(conferirCatalogo(catalogo, ekfrase.assinar(catalogo), ekfrase.chave, '2026-12-01')).toEqual({ ok: false, motivo: 'mais-velho' });
    if (!ok.ok) return;
    const arquivos = { 'dados.json': dadosFalas };
    expect(conferirDoCatalogo(ok.catalogo, pacote, pluginFalas(), arquivos)).toMatchObject({ ok: true, origem: 'catalogo' });
    expect(conferirDoCatalogo(ok.catalogo, utf8('outro pacote'), pluginFalas(), arquivos)).toEqual({ ok: false, motivo: 'pacote-mexido' });
    expect(conferirDoCatalogo(ok.catalogo, pacote, pluginFalas(), { 'dados.json': utf8('{}') })).toEqual({ ok: false, motivo: 'arquivo-mexido' });
    expect(conferirDoCatalogo(ok.catalogo, pacote, pluginFalas(), { ...arquivos, 'mais.js': utf8('') })).toEqual({ ok: false, motivo: 'arquivo-a-mais' });
    expect(conferirDoCatalogo(ok.catalogo, pacote, { ...pluginFalas(), versao: '1.0.1' }, arquivos)).toEqual({ ok: false, motivo: 'fora-do-catalogo' });
  });

  it('o plugin de outra pessoa: assinado pela identidade do autor, e só por ela', () => {
    const autora = identidadeDaSemente(new Uint8Array(32).fill(5));
    const intrusa = identidadeDaSemente(new Uint8Array(32).fill(6));
    const m = plugin({ ...PLUGIN_FALAS, autor: autora.endereco, arquivos: { 'dados.json': bytesToHex(sha256(dadosFalas)) } });
    const assinatura = assinar(autora, 'plugin-autor', bytesParaAssinarPlugin(m));
    const arquivos = { 'dados.json': dadosFalas };
    expect(conferirDeAutor(m, assinatura, autora.publicas, arquivos)).toMatchObject({ ok: true, origem: 'autor' });
    expect(conferirDeAutor(m, assinar(intrusa, 'plugin-autor', bytesParaAssinarPlugin(m)), intrusa.publicas, arquivos)).toEqual({ ok: false, motivo: 'assinatura-do-autor' });
    expect(conferirDeAutor({ ...m, nome: 'Outro nome' }, assinatura, autora.publicas, arquivos)).toEqual({ ok: false, motivo: 'assinatura-do-autor' });
    expect(conferirDeAutor(m, assinar(autora, 'outro-contexto', bytesParaAssinarPlugin(m)), autora.publicas, arquivos)).toEqual({ ok: false, motivo: 'assinatura-do-autor' });
  });
});
