// SPDX-License-Identifier: MPL-2.0

/**
 * O GERENCIADOR DOS APPS do Motor desktop (X12-2; `sistema/motor/src/gerenciador.ts`): instalar de uma pasta de pacotes,
 * recusar cada pacote ruim sem gravar nada, gravar tudo ou nada, guardar a versão anterior, não aceitar catálogo mais velho
 * e tirar. O catálogo é assinado com uma chave de TESTE (nunca a da Ekfrase).
 */
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { ed25519 } from '@noble/curves/ed25519.js';
import { blake2b } from '@noble/hashes/blake2.js';
import { sha256 } from '@noble/hashes/sha2.js';
import { bytesToHex } from '@noble/hashes/utils.js';
import { gravarEkfr } from '../packages/arquivo/src/ekfr.ts';
import { entradasDoPacoteApp, envelopeDoPacote, lerChaveMinisign, lerManifestoApp, type ManifestoApp } from '../packages/motor/src/index.ts';
import { baseDoApp, ehDaRede, particaoDoApp, pedidoDaPagina } from '../sistema/motor/src/enderecos.ts';
import { CATALOGO, caminhoGravavel, Gerenciador, LACRE } from '../sistema/motor/src/gerenciador.ts';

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

const T = chaveDeTeste(21);
const OUTRA = chaveDeTeste(22);

const manifesto = (versao: string, extra: Record<string, unknown> = {}) => ({
  v: 1,
  id: 'notas',
  nome: 'notas.nome',
  versao,
  apiVersion: 1,
  donoDe: [],
  oferece: [],
  emite: [],
  pede: [],
  ekfr: [],
  castelo: 'notas',
  encaixes: [],
  ...extra,
});

const web = (texto: string): Record<string, Uint8Array> => ({
  'index.html': utf8(`<!doctype html><title>${texto}</title>`),
  'assets/app.js': utf8(`console.log(${JSON.stringify(texto)})`),
});

function pacote(versao: string, conteudo = versao, extra: Record<string, unknown> = {}): Uint8Array {
  const m = manifesto(versao, extra);
  const lido = lerManifestoApp(m) as { ok: true; valor: ManifestoApp };
  return gravarEkfr(envelopeDoPacote(lido.valor), entradasDoPacoteApp(m, web(conteudo)));
}

const pastas: string[] = [];
const novaPasta = (nome: string) => {
  const p = mkdtempSync(join(tmpdir(), `ekfrase-motor-${nome}-`));
  pastas.push(p);
  return p;
};
afterEach(() => {
  for (const p of pastas.splice(0)) rmSync(p, { recursive: true, force: true });
});

/** Uma pasta de pacotes com o catálogo assinado: `itens` = os pacotes que vão nela (e no catálogo). */
function pastaDePacotes(itens: Array<{ versao: string; bytes: Uint8Array; noCatalogo?: Partial<Record<'sha256' | 'tamanho' | 'apiVersion', unknown>>; foraDaPasta?: boolean }>, emitido = '2026-12-20', chave = T) {
  const pasta = novaPasta('pacotes');
  const apps = itens.map((i) => {
    if (!i.foraDaPasta) writeFileSync(join(pasta, `notas-${i.versao}.ekfr`), i.bytes);
    return { id: 'notas', versao: i.versao, apiVersion: 1, sha256: bytesToHex(sha256(i.bytes)), tamanho: i.bytes.length, ...i.noCatalogo };
  });
  const bytes = utf8(JSON.stringify({ v: 1, emitido, apps }));
  writeFileSync(join(pasta, CATALOGO), bytes);
  writeFileSync(join(pasta, LACRE), chave.assinar(bytes));
  return pasta;
}

async function gerenciador() {
  const raiz = novaPasta('raiz');
  const g = new Gerenciador(raiz, T.chave);
  await g.abrir();
  return { g, raiz };
}

/** O que existe na pasta dos apps (para provar que nada foi gravado). */
const conteudoDe = (raiz: string): string[] => {
  const saida: string[] = [];
  const andar = (d: string, prefixo: string) => {
    if (!existsSync(d)) return;
    for (const n of readdirSync(d, { withFileTypes: true })) {
      saida.push(`${prefixo}${n.name}`);
      if (n.isDirectory()) andar(join(d, n.name), `${prefixo}${n.name}/`);
    }
  };
  andar(join(raiz, 'apps'), '');
  return saida.sort();
};

describe('o gerenciador dos apps: instalar', () => {
  it('instala da pasta, serve da pasta da versão e lista o manifesto', async () => {
    const { g, raiz } = await gerenciador();
    const r = await g.instalar(pastaDePacotes([{ versao: '0.1.0', bytes: pacote('0.1.0') }]), 'notas');
    expect(r).toMatchObject({ ok: true, app: { id: 'notas', versao: '0.1.0', anterior: null } });
    const pasta = await g.pastaDoApp('notas');
    expect(pasta).toBe(join(raiz, 'apps', 'notas', '0.1.0'));
    expect(readFileSync(join(pasta!, 'assets', 'app.js'), 'utf8')).toBe('console.log("0.1.0")');
    expect((await g.instalados()).map((a) => `${a.id}@${a.versao}:${a.manifesto.castelo}`)).toEqual(['notas@0.1.0:notas']);
    expect(conteudoDe(raiz)).toEqual(['notas', 'notas/0.1.0', 'notas/0.1.0/assets', 'notas/0.1.0/assets/app.js', 'notas/0.1.0/index.html']);
  });

  it('a pasta oferece só o que está no catálogo e na pasta', async () => {
    const { g } = await gerenciador();
    const pasta = pastaDePacotes([{ versao: '0.1.0', bytes: pacote('0.1.0') }, { versao: '0.2.0', bytes: pacote('0.2.0'), foraDaPasta: true }]);
    expect((await g.naPasta(pasta)).map((a) => a.versao)).toEqual(['0.1.0']);
  });

  it('atualiza guardando a anterior, e apaga as mais velhas', async () => {
    const { g, raiz } = await gerenciador();
    await g.instalar(pastaDePacotes([{ versao: '0.1.0', bytes: pacote('0.1.0') }]), 'notas');
    const r2 = await g.instalar(pastaDePacotes([{ versao: '0.2.0', bytes: pacote('0.2.0') }]), 'notas');
    expect(r2).toMatchObject({ ok: true, app: { versao: '0.2.0', anterior: '0.1.0' } });
    // a 0.2.0 abriu (X12-4: sem isso, a reserva continuaria a 0.1.0)
    expect(await g.confirmar('notas')).toBe(true);
    const r3 = await g.instalar(pastaDePacotes([{ versao: '0.3.0', bytes: pacote('0.3.0') }]), 'notas');
    expect(r3).toMatchObject({ ok: true, app: { versao: '0.3.0', anterior: '0.2.0' } });
    expect(readdirSync(join(raiz, 'apps', 'notas')).sort()).toEqual(['0.2.0', '0.3.0']);
  });

  it('nunca para trás nem a mesma versão de novo; pula a que já falhou', async () => {
    const { g } = await gerenciador();
    await g.instalar(pastaDePacotes([{ versao: '0.2.0', bytes: pacote('0.2.0') }]), 'notas');
    expect(await g.instalar(pastaDePacotes([{ versao: '0.1.0', bytes: pacote('0.1.0') }]), 'notas')).toMatchObject({ ok: false, motivo: 'nada-novo' });
    expect(await g.instalar(pastaDePacotes([{ versao: '0.2.0', bytes: pacote('0.2.0') }]), 'notas')).toMatchObject({ ok: false, motivo: 'nada-novo' });
    const pasta = pastaDePacotes([{ versao: '0.3.0', bytes: pacote('0.3.0') }, { versao: '0.4.0', bytes: pacote('0.4.0') }]);
    expect(await g.instalar(pasta, 'notas', new Set(['0.4.0']))).toMatchObject({ ok: true, app: { versao: '0.3.0' } });
  });
});

describe('o gerenciador dos apps: recusa sem gravar nada', () => {
  const recusa = async (pasta: string, motivo: string, detalhe?: string) => {
    const { g, raiz } = await gerenciador();
    const r = await g.instalar(pasta, 'notas');
    expect(r).toMatchObject(detalhe ? { ok: false, motivo, detalhe } : { ok: false, motivo });
    expect(conteudoDe(raiz)).toEqual([]);
    expect(await g.instalados()).toEqual([]);
  };

  it('id que não é de app', async () => {
    const { g } = await gerenciador();
    expect(await g.instalar(pastaDePacotes([]), '../fora')).toMatchObject({ ok: false, motivo: 'id' });
  });

  it('pasta sem catálogo ou sem o lacre', async () => {
    const pasta = pastaDePacotes([{ versao: '0.1.0', bytes: pacote('0.1.0') }]);
    rmSync(join(pasta, LACRE));
    await recusa(pasta, 'sem-catalogo');
    await recusa(novaPasta('vazia'), 'sem-catalogo');
  });

  it('catálogo de outra chave ou mexido depois de assinado', async () => {
    await recusa(pastaDePacotes([{ versao: '0.1.0', bytes: pacote('0.1.0') }], '2026-12-20', OUTRA), 'catalogo', 'outra-chave');
    const pasta = pastaDePacotes([{ versao: '0.1.0', bytes: pacote('0.1.0') }]);
    writeFileSync(join(pasta, CATALOGO), readFileSync(join(pasta, CATALOGO), 'utf8').replace('0.1.0', '0.1.1'));
    await recusa(pasta, 'catalogo', 'assinatura');
  });

  it('com várias chaves (X12-5: as que os avisos de chave nova ensinam), vale a que assinou; nenhuma = outra-chave', async () => {
    const pasta = pastaDePacotes([{ versao: '0.1.0', bytes: pacote('0.1.0') }], '2026-12-20', OUTRA);
    const g = new Gerenciador(novaPasta('raiz'), () => [T.chave, OUTRA.chave]);
    await g.abrir();
    expect(await g.instalar(pasta, 'notas')).toMatchObject({ ok: true, app: { versao: '0.1.0' } });
    const sem = new Gerenciador(novaPasta('raiz'), () => []);
    await sem.abrir();
    expect(await sem.instalar(pasta, 'notas')).toMatchObject({ ok: false, motivo: 'catalogo', detalhe: 'outra-chave' });
    // a assinatura errada de uma chave conhecida não cai para a próxima
    const mexida = pastaDePacotes([{ versao: '0.1.0', bytes: pacote('0.1.0') }]);
    writeFileSync(join(mexida, CATALOGO), readFileSync(join(mexida, CATALOGO), 'utf8').replace('0.1.0', '0.1.1'));
    expect(await g.instalar(mexida, 'notas')).toMatchObject({ ok: false, motivo: 'catalogo', detalhe: 'assinatura' });
  });

  it('o arquivo que falta, o de outro tamanho e o mexido (mesmo tamanho)', async () => {
    await recusa(pastaDePacotes([{ versao: '0.1.0', bytes: pacote('0.1.0'), foraDaPasta: true }]), 'sem-arquivo');
    const p = pacote('0.1.0');
    const maior = pastaDePacotes([{ versao: '0.1.0', bytes: p }]);
    writeFileSync(join(maior, 'notas-0.1.0.ekfr'), new Uint8Array([...p, 0]));
    await recusa(maior, 'pacote-mexido');
    const mexido = pastaDePacotes([{ versao: '0.1.0', bytes: p }]);
    const m = p.slice();
    m[40] = (m[40] ?? 0) ^ 1;
    writeFileSync(join(mexido, 'notas-0.1.0.ekfr'), m);
    await recusa(mexido, 'pacote-mexido');
  });

  it('o pacote assinado no catálogo mas ruim por dentro (não é ZIP, outro app, manifesto de outra versão)', async () => {
    await recusa(pastaDePacotes([{ versao: '0.1.0', bytes: utf8('não sou um zip') }]), 'pacote', 'nao-e-ekfr');
    const deOutro = gravarEkfr({ app: 'writer', tipo: 'historia', formato: '1.0.0', gravadoPor: 'x' }, { 'a.txt': utf8('x') });
    await recusa(pastaDePacotes([{ versao: '0.1.0', bytes: deOutro }]), 'pacote', 'nao-e-pacote');
    // o arquivo se diz 0.1.0 no nome e no catálogo, mas por dentro é a 0.9.0
    await recusa(pastaDePacotes([{ versao: '0.1.0', bytes: pacote('0.9.0') }]), 'manifesto-diferente');
  });

  it('um caminho que sairia da pasta nunca chega ao disco', async () => {
    // montado à mão, sem o entradasDoPacoteApp (que recusaria): a lista e a entrada com `..`
    const m = manifesto('0.1.0');
    const lido = lerManifestoApp(m) as { ok: true; valor: ManifestoApp };
    const index = utf8('<!doctype html>');
    const ruim = gravarEkfr(envelopeDoPacote(lido.valor), {
      'app.json': utf8(JSON.stringify(m)),
      'arquivos.json': utf8(JSON.stringify({ v: 1, arquivos: { 'index.html': bytesToHex(sha256(index)), '../../fora.js': bytesToHex(sha256(index)) } })),
      'web/index.html': index,
      'web/../../fora.js': index,
    });
    const { g, raiz } = await gerenciador();
    expect(await g.instalar(pastaDePacotes([{ versao: '0.1.0', bytes: ruim }]), 'notas')).toMatchObject({ ok: false, motivo: 'pacote', detalhe: 'lista' });
    expect(conteudoDe(raiz)).toEqual([]);
    expect(existsSync(join(raiz, 'fora.js'))).toBe(false);
  });
});

describe('o gerenciador dos apps: o catálogo guardado, a abertura e tirar', () => {
  it('um catálogo mais velho que o último aceito não volta', async () => {
    const { g } = await gerenciador();
    await g.instalar(pastaDePacotes([{ versao: '0.1.0', bytes: pacote('0.1.0') }], '2026-12-21'), 'notas');
    expect(await g.instalar(pastaDePacotes([{ versao: '0.5.0', bytes: pacote('0.5.0') }], '2026-12-20'), 'notas')).toMatchObject({ ok: false, motivo: 'catalogo', detalhe: 'mais-velho' });
  });

  it('abrir apaga o que um desligamento no meio deixou e o que o registro não conhece', async () => {
    const { g, raiz } = await gerenciador();
    await g.instalar(pastaDePacotes([{ versao: '0.1.0', bytes: pacote('0.1.0') }]), 'notas');
    mkdirSync(join(raiz, 'apps', 'notas', '.parcial-0.2.0-abc'), { recursive: true });
    mkdirSync(join(raiz, 'apps', 'notas', '0.0.9'), { recursive: true });
    mkdirSync(join(raiz, 'apps', 'estranho', '1.0.0'), { recursive: true });
    await new Gerenciador(raiz, T.chave).abrir();
    expect(readdirSync(join(raiz, 'apps')).sort()).toEqual(['notas']);
    expect(readdirSync(join(raiz, 'apps', 'notas'))).toEqual(['0.1.0']);
    expect(await g.pastaDoApp('notas')).toBe(join(raiz, 'apps', 'notas', '0.1.0'));
  });

  it('tirar sai do registro e apaga a pasta', async () => {
    const { g, raiz } = await gerenciador();
    await g.instalar(pastaDePacotes([{ versao: '0.1.0', bytes: pacote('0.1.0') }]), 'notas');
    expect(await g.tirar('notas')).toBe(true);
    expect(await g.instalados()).toEqual([]);
    expect(await g.pastaDoApp('notas')).toBeNull();
    expect(conteudoDe(raiz)).toEqual([]);
    expect(await g.tirar('notas')).toBe(false);
    expect(await g.tirar('../x')).toBe(false);
  });

  it('a segunda trava antes de gravar: nome de aparelho do Windows, ponto ou espaço no fim, pedaço vazio', () => {
    for (const bom of ['index.html', 'assets/app-1a2b.js', 'console.js', 'icones/com10.png', 'auxilio/nulo.txt']) expect(caminhoGravavel(bom), bom).toBe(true);
    for (const ruim of ['CON', 'con.js', 'assets/nul', 'Aux.txt', 'prn.html', 'com1.js', 'LPT9', 'com¹.js', 'conin$', 'CONOUT$.txt', 'a./b', 'a /b', 'x/', '/x', 'a//b', '..', 'a/../b', 'a\\b', 'c:x']) {
      expect(caminhoGravavel(ruim), ruim).toBe(false);
    }
  });

  it('dois pedidos ao mesmo tempo passam um de cada vez', async () => {
    const { g } = await gerenciador();
    const pasta = pastaDePacotes([{ versao: '0.1.0', bytes: pacote('0.1.0') }]);
    const [a, b] = await Promise.all([g.instalar(pasta, 'notas'), g.instalar(pasta, 'notas')]);
    expect([a.ok, b.ok].sort()).toEqual([false, true]);
    expect((await g.instalados()).length).toBe(1);
  });
});

describe('os endereços e as sessões dos apps no Motor', () => {
  it('a base igual à do site: o castelo na raiz, os outros em /<id>/', () => {
    expect(baseDoApp('castelo')).toBe('/');
    expect(baseDoApp('notas')).toBe('/notas/');
    expect(baseDoApp('writer')).toBe('/writer/');
  });

  it('uma sessão por app, só com id de app', () => {
    expect(particaoDoApp('notas')).toBe('persist:app-notas');
    expect(particaoDoApp('../x')).toBeNull();
    expect(particaoDoApp('Notas')).toBeNull();
    expect(particaoDoApp('')).toBeNull();
  });

  it('a página só pede o próprio app, data: e blob:', () => {
    expect(pedidoDaPagina('app://notas/notas/assets/x.js', 'notas')).toBe(true);
    expect(pedidoDaPagina('data:image/png;base64,AA', 'notas')).toBe(true);
    expect(pedidoDaPagina('blob:app://notas/1234', 'notas')).toBe(true);
    for (const fora of ['app://writer/writer/', 'app://notas.writer/', 'https://ekfrase.com/', 'http://127.0.0.1/', 'file:///C:/Windows/win.ini', 'ws://x/', 'devtools://devtools/x', 'lixo']) {
      expect(pedidoDaPagina(fora, 'notas'), fora).toBe(false);
    }
    expect(pedidoDaPagina('devtools://devtools/x', 'notas', true)).toBe(true);
  });

  it('o /api/ é a rede (que o Motor ainda não tem); o resto é arquivo do app', () => {
    expect(ehDaRede('/api/v1/conta/eu')).toBe(true);
    expect(ehDaRede('/api')).toBe(true);
    expect(ehDaRede('/notas/api/x')).toBe(false);
    expect(ehDaRede('/apis.js')).toBe(false);
  });
});

describe('o que a pasta e o catálogo oferecem ao castelo (X12-3)', () => {
  it('cada app não instalado, com a versão que o Motor atende e se o arquivo está na pasta; nenhum caminho', async () => {
    const { g } = await gerenciador();
    const pasta = pastaDePacotes([{ versao: '0.1.0', bytes: pacote('0.1.0') }]);
    expect(await g.oferecidos(pasta)).toMatchObject([{ id: 'notas', versao: '0.1.0', naPasta: true }]);
    expect((await g.instalar(pasta, 'notas')).ok).toBe(true);
    expect(await g.oferecidos(pasta)).toMatchObject([]);
  });

  it('o arquivo fora da pasta: oferecido, mas não dá para instalar agora', async () => {
    const { g } = await gerenciador();
    const pasta = pastaDePacotes([{ versao: '0.2.0', bytes: pacote('0.2.0'), foraDaPasta: true }]);
    expect(await g.oferecidos(pasta)).toMatchObject([{ id: 'notas', versao: '0.2.0', naPasta: false }]);
  });

  it('sem pasta (ou com a pasta ruim), o último catálogo aceito; sem catálogo nenhum, nada', async () => {
    const { g } = await gerenciador();
    expect(await g.oferecidos(null)).toMatchObject([]);
    const pasta = pastaDePacotes([{ versao: '0.1.0', bytes: pacote('0.1.0') }]);
    await g.oferecidos(pasta);
    expect(await g.oferecidos(null)).toMatchObject([{ id: 'notas', versao: '0.1.0', naPasta: false }]);
    const ruim = pastaDePacotes([{ versao: '0.3.0', bytes: pacote('0.3.0') }], '2026-12-21', OUTRA);
    expect(await g.oferecidos(ruim)).toMatchObject([{ id: 'notas', versao: '0.1.0', naPasta: false }]);
  });

  it('a versão que este Motor não atende não é oferecida', async () => {
    const { g } = await gerenciador();
    const pasta = pastaDePacotes([{ versao: '0.1.0', bytes: pacote('0.1.0'), noCatalogo: { apiVersion: 99 } }]);
    expect(await g.oferecidos(pasta)).toMatchObject([]);
  });
});