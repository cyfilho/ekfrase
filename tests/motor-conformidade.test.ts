// SPDX-License-Identifier: MPL-2.0

/**
 * A CONFORMIDADE do Motor (`npm run conformidade`, etapa X5b):
 * - os manifestos `ekfrase.app.json` de cada app que existe, lidos pelo `lerManifestoApp`, com os tipos `.ekfr` batendo
 *   com o REGISTRO do `packages/arquivo`, o nome vindo dos idiomas e o lugar no castelo existindo;
 * - os casos congelados (`docs/protocolo/motor/casos.json`): manifestos e mensagens, aceitos ou recusados com o erro
 *   e o lugar ditos, e o catálogo assinado com a chave de TESTE (nunca a da Ekfrase), com os lacres mexidos.
 * Outra implementação está conforme quando chega às mesmas respostas para cada caso.
 *
 * Com `EKFRASE_GERAR_CASOS=1`, o arquivo é escrito de novo (só quando o formato mudar de propósito: é contrato).
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { ed25519 } from '@noble/curves/ed25519.js';
import { blake2b } from '@noble/hashes/blake2.js';
import { REGISTRO } from '../packages/arquivo/src/registro.ts';
import { conferirCatalogo, Correio, ESQUEMAS, lerChaveMinisign, lerManifestoApp, lerManifestoPlugin, lerMensagem } from '../packages/motor/src/index.ts';

const RAIZ = new URL('../', import.meta.url);
const ARQUIVO = new URL('docs/protocolo/motor/casos.json', RAIZ);
const lerJson = (u: URL) => JSON.parse(readFileSync(u, 'utf8')) as Record<string, unknown>;

describe('os manifestos ekfrase.app.json dos apps', () => {
  const apps = readdirSync(new URL('apps/', RAIZ)).filter((a) => existsSync(new URL(`apps/${a}/ekfrase.app.json`, RAIZ)));
  const lidos = apps.map((a) => {
    const l = lerManifestoApp(lerJson(new URL(`apps/${a}/ekfrase.app.json`, RAIZ)));
    if (!l.ok) throw new Error(`${a}: ${l.erro} em ${l.onde}`);
    return { pasta: a, m: l.valor };
  });

  it('todo app do site tem o seu (vernakula, maker, biblioteca, writer, castelo)', () => {
    // No repositório público o castelo não vai (é do site): confere os que estão aqui.
    const aqui = ['biblioteca', 'castelo', 'maker', 'vernakula', 'writer'].filter((a) => existsSync(new URL(`apps/${a}/package.json`, RAIZ)));
    expect(aqui.length).toBeGreaterThanOrEqual(4);
    expect(apps.sort()).toEqual(expect.arrayContaining(aqui));
  });

  it('o id é a pasta e a versão é a do package.json', () => {
    for (const { pasta, m } of lidos) {
      expect(m.id).toBe(pasta);
      expect(m.versao, pasta).toBe((lerJson(new URL(`apps/${pasta}/package.json`, RAIZ)) as { version: string }).version);
    }
  });

  it('o nome vem dos idiomas (pt-BR e en)', () => {
    for (const { m } of lidos) {
      const [arquivo, ...resto] = m.nome.split('.');
      for (const idioma of ['pt-BR', 'en']) expect(lerJson(new URL(`locales/${idioma}/${arquivo}.json`, RAIZ))[resto.join('.')], `${m.nome} ${idioma}`).toBeTypeOf('string');
    }
  });

  it('os tipos .ekfr batem com o REGISTRO, nos dois sentidos', () => {
    for (const { m } of lidos) expect([...m.ekfr].sort(), m.id).toEqual((REGISTRO.find((r) => r.id === m.id)?.abre.map((t) => t.tipo) ?? []).sort());
    // o app a caminho (o Notas até a X7-2 criar apps/notas; a mesma lista do tests/arquivo.test.ts) ainda não tem manifesto
    const aCaminho = (id: string) => ['notas'].includes(id) && !existsSync(new URL(`apps/${id}/package.json`, RAIZ));
    for (const r of REGISTRO) if (!aCaminho(r.id)) expect(lidos.map((l) => l.m.id), r.id).toContain(r.id);
  });

  it('o lugar no castelo existe e os encaixes de dados usam esquemas que existem', () => {
    const arquivo = new URL('apps/castelo/src/lugares.json', RAIZ);
    const lugares = existsSync(arquivo) ? (lerJson(arquivo)['torres'] as Array<{ id: string }>).map((l) => l.id) : null;
    for (const { m } of lidos) {
      if (m.castelo !== null && lugares) expect(lugares, m.id).toContain(m.castelo);
      for (const e of m.encaixes) if (e.tipo === 'dados') expect(ESQUEMAS, `${m.id}.${e.id}`).toHaveProperty(e.esquema!);
    }
  });

  it('o Correio aceita todos juntos (um dono por tipo de dado)', () => {
    const correio = new Correio();
    for (const { m } of lidos) correio.registrarApp(m);
  });
});

// ---- os casos congelados ----

const b64 = (b: Uint8Array) => btoa(String.fromCharCode(...b));
const utf8 = (t: string) => new TextEncoder().encode(t);

/** A chave minisign de TESTE (semente 7, o id 8 × 0x08): o formato do `minisign -S`, pré-hash ED. */
function chaveDeTeste(semente = 7) {
  const segredo = new Uint8Array(32).fill(semente);
  const id = new Uint8Array(8).fill(semente + 1);
  const publica = b64(new Uint8Array([0x45, 0x64, ...id, ...ed25519.getPublicKey(segredo)]));
  const assinar = (bytes: Uint8Array, comentario: string) => {
    const sig = ed25519.sign(blake2b(bytes, { dkLen: 64 }), segredo);
    const global = ed25519.sign(new Uint8Array([...sig, ...utf8(comentario)]), segredo);
    return `untrusted comment: chave de teste dos casos do Motor\n${b64(new Uint8Array([0x45, 0x44, ...id, ...sig]))}\ntrusted comment: ${comentario}\n${b64(global)}\n`;
  };
  return { publica, assinar };
}

const APP = {
  v: 1,
  id: 'notas',
  nome: 'notas.nome',
  versao: '0.1.0',
  apiVersion: 1,
  donoDe: ['nota'],
  oferece: ['notas.abrir'],
  emite: ['notas.nota.criada'],
  pede: ['writer.ideias.criar', 'evento:writer.ideia.criada'],
  ekfr: ['notas'],
  castelo: null,
  encaixes: [{ id: 'temas', tipo: 'dados', esquema: 'tema' }],
};
const PLUGIN = {
  v: 1,
  id: 'ekfrase.exportar-odt',
  nome: 'Exportar em ODT',
  descricao: 'Grava a história num arquivo do LibreOffice.',
  versao: '1.0.0',
  apiVersion: 1,
  tipo: 'logica',
  encaixe: 'writer.exportadores',
  autor: 'ekfrase',
  permissoes: ['documentos.ler:historia'],
  arquivos: { 'exportar.js': 'a'.repeat(64) },
  entrada: 'exportar.js',
};
const MENSAGEM = { v: 1, id: 'm-0001', de: 'app:notas', para: 'app:writer', tipo: 'pedido', acao: 'writer.ideias.criar', dados: { texto: 'Uma ideia' } };

interface Caso {
  nome: string;
  entrada: unknown;
  /** `{ok:true}` ou `{ok:false, erro, onde}` (manifestos); `null` = mensagem recusada. */
  esperado: unknown;
}
interface CasoDoCatalogo {
  nome: string;
  bytes: string;
  minisig: string;
  jaTenho?: string;
  esperado: { ok: true; emitido: string; plugins: number } | { ok: false; motivo: string };
}
interface Casos {
  chaveDeTeste: string;
  manifestosApp: Caso[];
  manifestosPlugin: Caso[];
  mensagens: Caso[];
  catalogo: CasoDoCatalogo[];
}

const resumo = (l: { ok: true } | { ok: false; erro: string; onde: string }) => (l.ok ? { ok: true } : { ok: false, erro: l.erro, onde: l.onde });

function gerar(): Casos {
  const chave = chaveDeTeste();
  const app = (nome: string, entrada: unknown): Caso => ({ nome, entrada, esperado: resumo(lerManifestoApp(entrada)) });
  const plugin = (nome: string, entrada: unknown): Caso => ({ nome, entrada, esperado: resumo(lerManifestoPlugin(entrada)) });
  const msg = (nome: string, entrada: unknown): Caso => ({ nome, entrada, esperado: lerMensagem(entrada) });
  const catalogo = { v: 1, emitido: '2026-11-28', plugins: [{ id: PLUGIN.id, versao: '1.0.0', tipo: 'logica', encaixe: 'writer.exportadores', autor: 'ekfrase', sha256: 'b'.repeat(64) }] };
  const bytes = utf8(JSON.stringify(catalogo));
  const lacre = chave.assinar(bytes, 'timestamp:1764288000');
  const mexido = utf8(JSON.stringify({ ...catalogo, emitido: '2026-11-29' }));
  const ruim = utf8(JSON.stringify({ ...catalogo, extra: 1 }));
  const cat = (nome: string, b: Uint8Array, minisig: string, jaTenho?: string): CasoDoCatalogo => {
    const r = conferirCatalogo(b, minisig, lerChaveMinisign(chave.publica)!, jaTenho);
    return {
      nome,
      bytes: b64(b),
      minisig,
      ...(jaTenho ? { jaTenho } : {}),
      esperado: r.ok ? { ok: true, emitido: r.catalogo.emitido, plugins: r.catalogo.plugins.length } : { ok: false, motivo: r.motivo },
    };
  };
  return {
    chaveDeTeste: chave.publica,
    manifestosApp: [
      app('aceito', APP),
      app('campo a mais', { ...APP, extra: 1 }),
      app('campo faltando', Object.fromEntries(Object.entries(APP).filter(([k]) => k !== 'encaixes'))),
      app('ação de outro app', { ...APP, oferece: ['writer.ideias.criar'] }),
      app('id de serviço do núcleo', { ...APP, id: 'documentos' }),
      app('apiVersion que o Motor não atende', { ...APP, apiVersion: 3 }),
      app('permissão sem tipo', { ...APP, pede: ['documentos.ler'] }),
      app('encaixe de dados sem esquema', { ...APP, encaixes: [{ id: 'temas', tipo: 'dados' }] }),
      app('tipo repetido', { ...APP, donoDe: ['nota', 'nota'] }),
    ],
    manifestosPlugin: [
      plugin('aceito (lógica)', PLUGIN),
      plugin('aceito (dados)', { ...PLUGIN, tipo: 'dados', encaixe: 'castelo.falas', arquivos: { 'dados.json': 'c'.repeat(64) }, entrada: null, permissoes: [] }),
      plugin('entrada fora dos arquivos', { ...PLUGIN, entrada: 'outro.js' }),
      plugin('caminho com ..', { ...PLUGIN, arquivos: { '../x.js': 'a'.repeat(64) } }),
      plugin('SHA-256 curto', { ...PLUGIN, arquivos: { 'exportar.js': 'a'.repeat(63) } }),
      plugin('autor que não é endereço', { ...PLUGIN, autor: 'alguem' }),
      plugin('rede pedida', { ...PLUGIN, permissoes: ['rede:exemplo.org'] }),
    ],
    mensagens: [
      msg('pedido aceito', MENSAGEM),
      msg('evento aceito', { ...MENSAGEM, para: 'nucleo:eventos', tipo: 'evento', acao: 'notas.nota.criada' }),
      msg('versão errada', { ...MENSAGEM, v: 2 }),
      msg('campo a mais', { ...MENSAGEM, extra: 1 }),
      msg('quem fala sem prefixo', { ...MENSAGEM, de: 'notas' }),
      msg('tipo desconhecido', { ...MENSAGEM, tipo: 'ordem' }),
    ],
    catalogo: [
      cat('aceito', bytes, lacre),
      cat('conteúdo mexido depois do lacre', mexido, lacre),
      cat('comentário confiável trocado', bytes, lacre.replace('timestamp:1764288000', 'timestamp:1')),
      cat('assinado por outra chave', bytes, chaveDeTeste(9).assinar(bytes, 'timestamp:1764288000')),
      cat('mais velho que o guardado', bytes, lacre, '2026-12-01'),
      cat('lacre certo, conteúdo fora da regra', ruim, chave.assinar(ruim, 'timestamp:1764288000')),
      cat('lacre que não é minisign', bytes, 'não é um lacre'),
    ],
  };
}

describe('os casos congelados do Motor (docs/protocolo/motor/casos.json)', () => {
  it('o arquivo existe (ou é gerado com EKFRASE_GERAR_CASOS=1)', () => {
    if (process.env['EKFRASE_GERAR_CASOS'] === '1' || !existsSync(ARQUIVO)) {
      mkdirSync(new URL('.', ARQUIVO), { recursive: true });
      writeFileSync(ARQUIVO, `${JSON.stringify(gerar(), null, 2)}\n`);
    }
    expect(existsSync(ARQUIVO)).toBe(true);
  });

  it('o mesmo código gera os mesmos casos (o contrato não mudou sem querer)', () => {
    expect(gerar()).toEqual(JSON.parse(readFileSync(ARQUIVO, 'utf8')));
  });

  it('cada caso dá a resposta congelada', () => {
    const casos = JSON.parse(readFileSync(ARQUIVO, 'utf8')) as Casos;
    for (const c of casos.manifestosApp) expect(resumo(lerManifestoApp(c.entrada)), c.nome).toEqual(c.esperado);
    for (const c of casos.manifestosPlugin) expect(resumo(lerManifestoPlugin(c.entrada)), c.nome).toEqual(c.esperado);
    for (const c of casos.mensagens) expect(lerMensagem(c.entrada), c.nome).toEqual(c.esperado);
    const chave = lerChaveMinisign(casos.chaveDeTeste)!;
    for (const c of casos.catalogo) {
      const b = Uint8Array.from(atob(c.bytes), (x) => x.charCodeAt(0));
      const r = conferirCatalogo(b, c.minisig, chave, c.jaTenho);
      expect(r.ok ? { ok: true, emitido: r.catalogo.emitido, plugins: r.catalogo.plugins.length } : r, c.nome).toEqual(c.esperado);
    }
  });

  it('há de tudo: aceitos e recusados em cada parte, e o catálogo aceito só com o lacre certo', () => {
    const casos = JSON.parse(readFileSync(ARQUIVO, 'utf8')) as Casos;
    const motivos = casos.catalogo.map((c) => (c.esperado.ok ? 'ok' : c.esperado.motivo));
    expect(motivos).toEqual(['ok', 'assinatura', 'assinatura', 'outra-chave', 'mais-velho', 'conteudo', 'formato']);
    expect(casos.manifestosApp.filter((c) => (c.esperado as { ok: boolean }).ok)).toHaveLength(1);
    expect(casos.mensagens.filter((c) => c.esperado !== null)).toHaveLength(2);
  });
});
