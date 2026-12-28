// SPDX-License-Identifier: MPL-2.0

/**
 * O PACOTE DO APP e o CATÁLOGO DOS APPS (X12-1; docs/protocolo/motor/README.md §10): montar o `.ekfr` tipo `app` de uma
 * build, conferir de volta, e cada recusa com o motivo (caminho que sai da pasta, arquivo a mais, a menos ou mexido,
 * envelope de outro app, formato novo, api que o Motor não atende); o catálogo assinado com uma chave de TESTE (nunca a da
 * Ekfrase), estrito, que não volta para trás; e a escolha da versão, que nunca desce nem repete a que já falhou.
 */
import { mkdtempSync, mkdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { ed25519 } from '@noble/curves/ed25519.js';
import { blake2b } from '@noble/hashes/blake2.js';
import { sha256 } from '@noble/hashes/sha2.js';
import { bytesToHex } from '@noble/hashes/utils.js';
import { gravarEkfr, lerEkfr } from '../packages/arquivo/src/ekfr.ts';
import {
  caminhoLimpo,
  compararVersoes,
  conferirCatalogoDosApps,
  conferirPacoteApp,
  conferirPacoteNoCatalogo,
  entradasDoPacoteApp,
  envelopeDoPacote,
  escolherVersao,
  lerChaveMinisign,
  lerManifestoApp,
  PACOTE_TETOS_DO_ZIP,
  type CatalogoDosApps,
  type ManifestoApp,
} from '../packages/motor/src/index.ts';
import { lerPasta, montarPacote } from '../scripts/pacote-app.ts';

// a mesma chave de teste do `motor.test.ts` (importar de lá rodaria os testes dele aqui também)
const b64 = (b: Uint8Array) => btoa(String.fromCharCode(...b));
const utf8 = (t: string) => new TextEncoder().encode(t);
function chaveDeTeste(semente: number) {
  const segredo = new Uint8Array(32).fill(semente);
  const publica = ed25519.getPublicKey(segredo);
  const id = new Uint8Array(8).fill(semente + 1);
  const texto = b64(new Uint8Array([0x45, 0x64, ...id, ...publica]));
  const assinar = (bytes: Uint8Array, comentario = 'timestamp:1764288000') => {
    const sig = ed25519.sign(blake2b(bytes, { dkLen: 64 }), segredo);
    const global = ed25519.sign(new Uint8Array([...sig, ...utf8(comentario)]), segredo);
    return `untrusted comment: assinatura de teste\n${b64(new Uint8Array([0x45, 0x44, ...id, ...sig]))}\ntrusted comment: ${comentario}\n${b64(global)}\n`;
  };
  return { chave: lerChaveMinisign(texto)!, assinar };
}

const MANIFESTO = {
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
const m = (lerManifestoApp(MANIFESTO) as { ok: true; valor: ManifestoApp }).valor;

const WEB: Record<string, Uint8Array> = {
  'index.html': utf8('<!doctype html><title>Writer</title><script src="assets/app.js"></script>'),
  'assets/app.js': utf8('console.log("oi")'),
  'assets/estilo.css': utf8('body{margin:0}'),
  'img/logo.png': new Uint8Array([0x89, 0x50, 0x4e, 0x47, 1, 2, 3]),
};

/** O pacote montado e aberto de volta, como o Motor abre. */
function abrir(bytes: Uint8Array) {
  const l = lerEkfr(bytes, PACOTE_TETOS_DO_ZIP);
  return { envelope: l.envelope, entradas: l.arquivos };
}
const bom = () => abrir(gravarEkfr(envelopeDoPacote(m), entradasDoPacoteApp(MANIFESTO, WEB)));
const motivo = (envelope: unknown, entradas: Record<string, Uint8Array>) => {
  const c = conferirPacoteApp(envelope, entradas);
  return c.ok ? 'ok' : `${c.motivo}${c.onde ? `:${c.onde}` : ''}`;
};

describe('o caminho de um arquivo do pacote', () => {
  it('aceita o caminho relativo de uma build', () => {
    for (const c of ['index.html', 'assets/app-Bx9_z.js', 'img/@2x/logo.png', 'a~b+c.txt', '__proto__', 'constructor', 'console.js', 'nulo.txt', 'com.js']) expect(caminhoLimpo(c), c).toBe(true);
  });
  it('recusa o que sai da pasta, o oculto, a barra invertida e o absoluto', () => {
    for (const c of ['', '/index.html', '../fora.js', 'a/../../fora', './a', 'a//b', 'a/', '.env', 'a/.git/config', 'a\\b', 'C:/x', 'a b', 'é.js', 'CON', 'nul.js', 'assets/com1.txt', 'LPT9', 'a.', 'img/logo.', 'x'.repeat(241), `${'a/'.repeat(16)}b`, 3, null])
      expect(caminhoLimpo(c), String(c)).toBe(false);
  });
});

describe('o pacote do app', () => {
  it('montado e aberto de volta, confere; o envelope diz motor/app', () => {
    const { envelope, entradas } = bom();
    expect(envelope).toMatchObject({ app: 'motor', tipo: 'app', formato: '1.0.0', titulo: 'writer@0.3.0' });
    const c = conferirPacoteApp(envelope, entradas);
    expect(c.ok).toBe(true);
    if (!c.ok) return;
    expect(c.manifesto).toEqual(m);
    expect([...c.arquivos.keys()].sort()).toEqual(Object.keys(WEB).sort());
    expect(c.sha256['index.html']).toBe(bytesToHex(sha256(WEB['index.html']!)));
  });

  it('a mesma build dá os mesmos bytes', () => {
    const a = gravarEkfr(envelopeDoPacote(m), entradasDoPacoteApp(MANIFESTO, WEB));
    const b = gravarEkfr(envelopeDoPacote(m), entradasDoPacoteApp(MANIFESTO, { ...WEB }));
    expect(bytesToHex(sha256(a))).toBe(bytesToHex(sha256(b)));
  });

  it('montar recusa manifesto ruim, build sem index.html e caminho sujo', () => {
    expect(() => entradasDoPacoteApp({ ...MANIFESTO, id: 'Writer!' }, WEB)).toThrow(/manifesto/);
    const { 'index.html': _, ...semIndex } = WEB;
    expect(() => entradasDoPacoteApp(MANIFESTO, semIndex)).toThrow(/index.html/);
    expect(() => entradasDoPacoteApp(MANIFESTO, { ...WEB, '../fora.js': utf8('x') })).toThrow(/caminho/);
    expect(() => entradasDoPacoteApp(MANIFESTO, { ...WEB, '.env': utf8('x') })).toThrow(/caminho/);
    expect(() => entradasDoPacoteApp(MANIFESTO, { ...WEB, 'Index.html': utf8('x') })).toThrow(/maiúsculas/);
  });

  it('recusa o envelope de outro app, de outro tipo ou de formato novo', () => {
    const { envelope, entradas } = bom();
    expect(motivo({ ...envelope, app: 'writer' }, entradas)).toBe('nao-e-pacote');
    expect(motivo({ ...envelope, tipo: 'plugin' }, entradas)).toBe('nao-e-pacote');
    expect(motivo({ ...envelope, formato: 'um' }, entradas)).toBe('nao-e-pacote');
    expect(motivo({ ...envelope, formato: '1.9.0' }, entradas)).toBe('ok');
    expect(motivo({ ...envelope, formato: '2.0.0' }, entradas)).toBe('formato-novo');
    expect(motivo(null, entradas)).toBe('nao-e-pacote');
  });

  it('recusa o manifesto que falta, que não confere ou de api que este Motor não atende', () => {
    const { envelope, entradas } = bom();
    const { 'app.json': _, ...semApp } = entradas;
    expect(motivo(envelope, semApp)).toMatch(/^manifesto/);
    expect(motivo(envelope, { ...entradas, 'app.json': utf8('{') })).toMatch(/^manifesto/);
    expect(motivo(envelope, { ...entradas, 'app.json': utf8(JSON.stringify({ ...MANIFESTO, id: 'X' })) })).toMatch(/^manifesto/);
    expect(motivo(envelope, { ...entradas, 'app.json': utf8(JSON.stringify({ ...MANIFESTO, apiVersion: 99 })) })).toMatch(/^(api|manifesto)/);
  });

  it('recusa a lista que falta, estragada, com caminho sujo ou sem index.html', () => {
    const { envelope, entradas } = bom();
    const lista = JSON.parse(new TextDecoder().decode(entradas['arquivos.json'])) as { v: number; arquivos: Record<string, string> };
    const com = (x: unknown) => ({ ...entradas, 'arquivos.json': utf8(JSON.stringify(x)) });
    const { 'arquivos.json': _, ...semLista } = entradas;
    expect(motivo(envelope, semLista)).toBe('lista');
    expect(motivo(envelope, com({ ...lista, v: 2 }))).toBe('lista');
    expect(motivo(envelope, com({ ...lista, extra: 1 }))).toBe('lista');
    expect(motivo(envelope, com({ v: 1, arquivos: { ...lista.arquivos, '../fora.js': lista.arquivos['index.html'] } }))).toBe('lista');
    expect(motivo(envelope, com({ v: 1, arquivos: { ...lista.arquivos, 'index.html': 'abc' } }))).toBe('lista');
    expect(motivo(envelope, com({ v: 1, arquivos: {} }))).toBe('lista');
    expect(motivo(envelope, com({ v: 1, arquivos: { ...lista.arquivos, 'INDEX.html': lista.arquivos['index.html'] } }))).toBe('lista');
    const { 'index.html': __, ...semIndex } = lista.arquivos;
    expect(motivo(envelope, com({ v: 1, arquivos: semIndex }))).toBe('sem-index');
  });

  it('recusa entrada estranha, arquivo a mais, a menos ou mexido', () => {
    const { envelope, entradas } = bom();
    expect(motivo(envelope, { ...entradas, 'fora.js': utf8('x') })).toBe('entrada-estranha:fora.js');
    expect(motivo(envelope, { ...entradas, '../web/a.js': utf8('x') })).toBe('entrada-estranha:../web/a.js');
    expect(motivo(envelope, { ...entradas, 'web/extra.js': utf8('x') })).toBe('arquivo-a-mais:extra.js');
    expect(motivo(envelope, { ...entradas, 'web/../x.js': utf8('x') })).toBe('arquivo-a-mais:../x.js');
    expect(motivo(envelope, { ...entradas, 'web/assets/': new Uint8Array() })).toBe('arquivo-a-mais:assets/');
    expect(motivo(envelope, { ...entradas, 'web/constructor': utf8('x') })).toBe('arquivo-a-mais:constructor');
    const { 'web/assets/app.js': _, ...semUm } = entradas;
    expect(motivo(envelope, semUm)).toBe('arquivo-faltando:assets/app.js');
    expect(motivo(envelope, { ...entradas, 'web/assets/app.js': utf8('alert(1)') })).toBe('arquivo-mexido:assets/app.js');
    // a prévia pode ir junto, e só ela
    expect(motivo(envelope, { ...entradas, 'preview.png': new Uint8Array([1]) })).toBe('ok');
  });
  // Um byte mudado no ZIP fora do conteúdo (a data, o comentário) não muda nenhum arquivo: quem pega isso é o SHA-256 do
  // pacote inteiro no catálogo (`conferirPacoteNoCatalogo`, abaixo).
});

describe('o script pacote-app', () => {
  const pasta = mkdtempSync(join(tmpdir(), 'ekfrase-pacote-'));
  afterAll(() => rmSync(pasta, { recursive: true, force: true }));

  it('lê a pasta da build e monta o pacote conferido, com o item do catálogo', () => {
    for (const [c, b] of Object.entries(WEB)) {
      mkdirSync(join(pasta, c, '..'), { recursive: true });
      writeFileSync(join(pasta, c), b);
    }
    expect(Object.keys(lerPasta(pasta)).sort()).toEqual(Object.keys(WEB).sort());
    const { bytes, item } = montarPacote(MANIFESTO, pasta);
    expect(item).toEqual({ id: 'writer', versao: '0.3.0', apiVersion: 1, sha256: bytesToHex(sha256(bytes)), tamanho: bytes.length });
    const a = abrir(bytes);
    expect(conferirPacoteApp(a.envelope, a.entradas).ok).toBe(true);
  });

  it('um arquivo oculto na build impede o pacote', () => {
    writeFileSync(join(pasta, '.env'), 'segredo=1');
    expect(() => montarPacote(MANIFESTO, pasta)).toThrow(/caminho/);
    rmSync(join(pasta, '.env'));
  });

  it('não segue atalhos para fora da pasta', () => {
    const fora = mkdtempSync(join(tmpdir(), 'ekfrase-fora-'));
    writeFileSync(join(fora, 'segredo.txt'), 'x');
    let criou = true;
    try {
      symlinkSync(join(fora, 'segredo.txt'), join(pasta, 'atalho.txt'));
    } catch {
      criou = false; // o Windows sem o modo de desenvolvedor não cria atalho: o teste não tem o que provar aqui
    }
    if (criou) expect(Object.keys(lerPasta(pasta))).not.toContain('atalho.txt');
    rmSync(join(pasta, 'atalho.txt'), { force: true });
    rmSync(fora, { recursive: true, force: true });
  });

  it('o pacote da Biblioteca vai sem livros baixados: leva só o app e acervo/catalogo.json', () => {
    const dirBib = mkdtempSync(join(tmpdir(), 'ekfrase-pacote-bib-'));
    try {
      mkdirSync(join(dirBib, 'acervo', 'aradia'), { recursive: true });
      mkdirSync(join(dirBib, 'assets'), { recursive: true });
      writeFileSync(join(dirBib, 'index.html'), '<!doctype html><title>Biblioteca</title>');
      writeFileSync(join(dirBib, 'assets', 'app.js'), 'console.log(1)');
      writeFileSync(join(dirBib, 'acervo', 'catalogo.json'), '[]');
      writeFileSync(join(dirBib, 'acervo', 'aradia', 'livro.epub'), 'bytes-do-epub');
      writeFileSync(join(dirBib, 'acervo', 'aradia', '01.json'), '{}');

      const manifestoBib = {
        ...MANIFESTO,
        id: 'biblioteca',
        nome: 'nucleo.app.biblioteca',
        donoDe: ['leitura', 'sombras-indice', 'sombra'],
        oferece: [],
        emite: [],
        pede: [],
        ekfr: ['livro-das-sombras', 'grimorio-acervo', 'colecao-mil-noites'],
        castelo: 'biblioteca',
        encaixes: [],
      };
      const { bytes } = montarPacote(manifestoBib, dirBib);
      const a = abrir(bytes);
      const c = conferirPacoteApp(a.envelope, a.entradas);
      expect(c.ok).toBe(true);
      if (!c.ok) return;
      const chaves = [...c.arquivos.keys()].sort();
      expect(chaves).toContain('acervo/catalogo.json');
      expect(chaves).not.toContain('acervo/aradia/livro.epub');
      expect(chaves).not.toContain('acervo/aradia/01.json');
    } finally {
      rmSync(dirBib, { recursive: true, force: true });
    }
  });
});

describe('o catálogo dos apps', () => {
  const t = chaveDeTeste(11);
  const outra = chaveDeTeste(12);
  const pacote = gravarEkfr(envelopeDoPacote(m), entradasDoPacoteApp(MANIFESTO, WEB));
  const item = (versao: string, extra: Record<string, unknown> = {}) => ({ id: 'writer', versao, apiVersion: 1, sha256: bytesToHex(sha256(pacote)), tamanho: pacote.length, ...extra });
  const CAT = { v: 1, emitido: '2026-12-20', apps: [item('0.3.0')] };
  const assinado = (x: unknown, chave = t) => {
    const bytes = utf8(JSON.stringify(x));
    return { bytes, sig: chave.assinar(bytes) };
  };

  it('com o lacre certo, confere', () => {
    const { bytes, sig } = assinado(CAT);
    const c = conferirCatalogoDosApps(bytes, sig, t.chave);
    expect(c.ok && c.catalogo.apps[0]?.versao).toBe('0.3.0');
  });

  it('recusa outra chave, assinatura mexida e o conteúdo trocado depois de assinar', () => {
    const { bytes, sig } = assinado(CAT, outra);
    expect(conferirCatalogoDosApps(bytes, sig, t.chave)).toMatchObject({ ok: false, motivo: 'outra-chave' });
    const certo = assinado(CAT);
    const trocado = utf8(JSON.stringify({ ...CAT, apps: [item('9.9.9')] }));
    expect(conferirCatalogoDosApps(trocado, certo.sig, t.chave)).toMatchObject({ ok: false, motivo: 'assinatura' });
    expect(conferirCatalogoDosApps(certo.bytes, 'lixo', t.chave)).toMatchObject({ ok: false, motivo: 'formato' });
  });

  it('o conteúdo é estrito, mesmo assinado', () => {
    const ruins: unknown[] = [
      { ...CAT, v: 2 },
      { ...CAT, extra: 1 },
      { ...CAT, emitido: '20/12/2026' },
      { ...CAT, apps: [item('0.3.0', { url: 'https://x' })] },
      { ...CAT, apps: [item('0.3')] },
      { ...CAT, apps: [{ ...item('0.3.0'), id: '../x' }] },
      { ...CAT, apps: [item('0.3.0', { sha256: 'AB' })] },
      { ...CAT, apps: [item('0.3.0', { tamanho: 0 })] },
      { ...CAT, apps: [item('0.3.0', { apiVersion: 1.5 })] },
      { ...CAT, apps: [item('0.3.0'), item('0.3.0')] },
      [CAT],
    ];
    for (const r of ruins) {
      const { bytes, sig } = assinado(r);
      expect(conferirCatalogoDosApps(bytes, sig, t.chave), JSON.stringify(r)).toMatchObject({ ok: false, motivo: 'conteudo' });
    }
  });

  it('um catálogo mais velho que o guardado não volta', () => {
    const { bytes, sig } = assinado(CAT);
    expect(conferirCatalogoDosApps(bytes, sig, t.chave, '2026-12-21')).toMatchObject({ ok: false, motivo: 'mais-velho' });
    expect(conferirCatalogoDosApps(bytes, sig, t.chave, '2026-12-20').ok).toBe(true);
  });

  it('o pacote baixado tem de ser o do catálogo (tamanho, SHA-256 e depois o manifesto)', () => {
    const cat = CAT as CatalogoDosApps;
    expect(conferirPacoteNoCatalogo(cat, 'writer', '0.3.0', pacote, m).ok).toBe(true);
    expect(conferirPacoteNoCatalogo(cat, 'writer', '0.4.0', pacote)).toMatchObject({ ok: false, motivo: 'fora-do-catalogo' });
    const mexido = pacote.slice();
    mexido[10] = (mexido[10] ?? 0) ^ 1;
    expect(conferirPacoteNoCatalogo(cat, 'writer', '0.3.0', mexido)).toMatchObject({ ok: false, motivo: 'pacote-mexido' });
    expect(conferirPacoteNoCatalogo(cat, 'writer', '0.3.0', pacote.slice(1))).toMatchObject({ ok: false, motivo: 'pacote-mexido' });
    expect(conferirPacoteNoCatalogo(cat, 'writer', '0.3.0', pacote, { ...m, versao: '0.3.1' })).toMatchObject({ ok: false, motivo: 'manifesto-diferente' });
  });

  it('a versão escolhida é a mais nova que o Motor atende, nunca para trás nem a que já falhou', () => {
    const cat: CatalogoDosApps = {
      v: 1,
      emitido: '2026-12-20',
      apps: [item('0.3.0'), item('0.10.0'), item('0.9.2'), item('1.0.0', { apiVersion: 7 }), { ...item('5.0.0'), id: 'notas' }] as CatalogoDosApps['apps'],
    };
    expect(compararVersoes('0.10.0', '0.9.2')).toBeGreaterThan(0);
    expect(escolherVersao(cat, 'writer', null)?.versao).toBe('0.10.0');
    expect(escolherVersao(cat, 'writer', '0.9.2')?.versao).toBe('0.10.0');
    expect(escolherVersao(cat, 'writer', '0.10.0')).toBeNull();
    expect(escolherVersao(cat, 'writer', '0.11.0')).toBeNull();
    expect(escolherVersao(cat, 'writer', '0.3.0', new Set(['0.10.0']))?.versao).toBe('0.9.2');
    expect(escolherVersao(cat, 'maker', null)).toBeNull();
  });
});
