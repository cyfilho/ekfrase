// SPDX-License-Identifier: MPL-2.0

/**
 * AS ATUALIZAÇÕES DOS APPS do Motor desktop, com a volta atrás (X12-4; `sistema/motor/src/atualizacoes.ts`, `vigia.ts` e o
 * `confirmar`/`voltar` do `gerenciador.ts`), sem Electron. Um "GitHub" local serve os Releases `motor-v*` com o catálogo
 * assinado por uma chave de TESTE (nunca a da Ekfrase).
 */
import { createServer, type Server } from 'node:http';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ed25519 } from '@noble/curves/ed25519.js';
import { blake2b } from '@noble/hashes/blake2.js';
import { sha256 } from '@noble/hashes/sha2.js';
import { bytesToHex } from '@noble/hashes/utils.js';
import { gravarEkfr } from '../packages/arquivo/src/ekfr.ts';
import { entradasDoPacoteApp, envelopeDoPacote, lerChaveMinisign, lerManifestoApp, type ManifestoApp } from '../packages/motor/src/index.ts';
import { AtualizacoesDoMotor, origemDaInstalacao } from '../sistema/motor/src/atualizacoes.ts';
import { podeDesinstalar } from '../sistema/motor/src/castelo.ts';
import { montarLista } from '../sistema/motor/src/lista.ts';
import { CATALOGO, Gerenciador, LACRE } from '../sistema/motor/src/gerenciador.ts';
import { VigiaDaAbertura } from '../sistema/motor/src/vigia.ts';
import { lerEstado } from '../apps/castelo/src/motor';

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
const T = chaveDeTeste(31);
const OUTRA = chaveDeTeste(32);

function pacote(id: string, versao: string): Uint8Array {
  const m = { v: 1, id, nome: `${id}.nome`, versao, apiVersion: 1, donoDe: [], oferece: [], emite: [], pede: [], ekfr: [], castelo: id, encaixes: [] };
  const lido = lerManifestoApp(m) as { ok: true; valor: ManifestoApp };
  return gravarEkfr(envelopeDoPacote(lido.valor), entradasDoPacoteApp(m, { 'index.html': utf8(`<!doctype html><title>${id} ${versao}</title>`) }));
}
const item = (id: string, versao: string, bytes: Uint8Array) => ({ id, versao, apiVersion: 1, sha256: bytesToHex(sha256(bytes)), tamanho: bytes.length });

const pastas: string[] = [];
const novaPasta = (nome: string) => {
  const p = mkdtempSync(join(tmpdir(), `ekfrase-atualizar-${nome}-`));
  pastas.push(p);
  return p;
};

/** Uma pasta de pacotes (para a primeira instalação, sem internet). */
function pastaDePacotes(itens: Array<{ id: string; versao: string }>, emitido = '2026-12-20') {
  const pasta = novaPasta('pacotes');
  const apps = itens.map((i) => {
    const b = pacote(i.id, i.versao);
    writeFileSync(join(pasta, `${i.id}-${i.versao}.ekfr`), b);
    return item(i.id, i.versao, b);
  });
  const c = utf8(JSON.stringify({ v: 1, emitido, apps }));
  writeFileSync(join(pasta, CATALOGO), c);
  writeFileSync(join(pasta, LACRE), T.assinar(c));
  return pasta;
}

// ---- o "GitHub" local: os Releases e os arquivos
let servidor: Server;
let base = '';
let releases: unknown[] = [];
const arquivos = new Map<string, Uint8Array>();
let pedidos: string[] = [];
let foraDoAr = false;

function publicar(tag: string, itens: Array<{ id: string; versao: string }>, emitido: string, chave = T, faltando: string[] = []) {
  const apps = itens.map((i) => {
    const b = pacote(i.id, i.versao);
    arquivos.set(`/${tag}/${i.id}-${i.versao}.ekfr`, b);
    return item(i.id, i.versao, b);
  });
  const c = utf8(JSON.stringify({ v: 1, emitido, apps }));
  arquivos.set(`/${tag}/${CATALOGO}`, c);
  arquivos.set(`/${tag}/${LACRE}`, utf8(chave.assinar(c)));
  const nomes = [CATALOGO, LACRE, ...itens.map((i) => `${i.id}-${i.versao}.ekfr`)].filter((n) => !faltando.includes(n));
  releases.unshift({ tag_name: tag, draft: false, prerelease: false, assets: nomes.map((n) => ({ name: n, browser_download_url: `${base}/${tag}/${n}`, size: arquivos.get(`/${tag}/${n}`)!.length })) });
}

beforeEach(async () => {
  releases = [];
  arquivos.clear();
  pedidos = [];
  foraDoAr = false;
  servidor = createServer((req, res) => {
    pedidos.push(req.url ?? '');
    if (foraDoAr) {
      res.socket?.destroy();
      return;
    }
    if (req.url?.startsWith('/repos/cyfilho/ekfrase/releases')) {
      res.setHeader('content-type', 'application/json');
      res.end(JSON.stringify(releases));
      return;
    }
    const a = arquivos.get(req.url ?? '');
    if (!a) {
      res.statusCode = 404;
      res.end();
      return;
    }
    res.setHeader('content-length', String(a.length));
    res.end(Buffer.from(a));
  });
  await new Promise<void>((r) => servidor.listen(0, '127.0.0.1', r));
  const end = servidor.address();
  base = `http://127.0.0.1:${typeof end === 'object' && end ? end.port : 0}`;
});

afterEach(async () => {
  await new Promise<void>((r) => servidor.close(() => r()));
  for (const p of pastas.splice(0)) rmSync(p, { recursive: true, force: true });
});

async function motor(agora = () => Date.parse('2026-12-21T12:00:00Z')) {
  const raiz = novaPasta('raiz');
  const g = new Gerenciador(raiz, T.chave);
  await g.abrir();
  const a = new AtualizacoesDoMotor({ raiz, gerenciador: g, buscar: (u, i) => fetch(u, i), api: base, agora });
  await a.abrir();
  return { raiz, g, a };
}

describe('a volta atrás no gerenciador', () => {
  it('a versão que chega por cima fica pendente; confirmar tira o pendente', async () => {
    const { g } = await motor();
    expect((await g.instalar(pastaDePacotes([{ id: 'notas', versao: '0.1.0' }]), 'notas')).ok).toBe(true);
    expect((await g.instalados())[0]).toMatchObject({ versao: '0.1.0', pendente: false });
    const r = await g.instalar(pastaDePacotes([{ id: 'notas', versao: '0.2.0' }], '2026-12-21'), 'notas');
    expect(r).toMatchObject({ ok: true, app: { versao: '0.2.0', anterior: '0.1.0', pendente: true } });
    expect(await g.confirmar('notas')).toBe(true);
    expect((await g.instalados())[0]).toMatchObject({ versao: '0.2.0', pendente: false });
    expect(await g.confirmar('notas')).toBe(false);
    expect(await g.voltar('notas')).toBeNull();
  });

  it('voltar: a anterior volta, a que falhou sai do disco e nunca mais se tenta', async () => {
    const { g, raiz } = await motor();
    await g.instalar(pastaDePacotes([{ id: 'notas', versao: '0.1.0' }]), 'notas');
    const p2 = pastaDePacotes([{ id: 'notas', versao: '0.2.0' }], '2026-12-21');
    await g.instalar(p2, 'notas');
    expect(await g.voltar('notas')).toEqual({ falhou: '0.2.0', versao: '0.1.0' });
    const a = (await g.instalados())[0]!;
    expect(a).toMatchObject({ versao: '0.1.0', anterior: null, pendente: false, naoTentar: ['0.2.0'] });
    expect(a.manifesto.versao).toBe('0.1.0');
    expect(existsSync(join(raiz, 'apps', 'notas', '0.2.0'))).toBe(false);
    expect(await g.pastaDoApp('notas')).toBe(join(raiz, 'apps', 'notas', '0.1.0'));
    expect(await g.instalar(p2, 'notas')).toMatchObject({ ok: false, motivo: 'nada-novo' });
    // a seguinte, sim
    expect((await g.instalar(pastaDePacotes([{ id: 'notas', versao: '0.3.0' }], '2026-12-22'), 'notas')).ok).toBe(true);
    expect((await g.instalados())[0]).toMatchObject({ versao: '0.3.0', anterior: '0.1.0', naoTentar: ['0.2.0'] });
  });

  it('por cima de uma pendente, a reserva continua a que já abriu', async () => {
    const { g, raiz } = await motor();
    await g.instalar(pastaDePacotes([{ id: 'notas', versao: '0.1.0' }]), 'notas');
    await g.instalar(pastaDePacotes([{ id: 'notas', versao: '0.2.0' }], '2026-12-21'), 'notas');
    await g.instalar(pastaDePacotes([{ id: 'notas', versao: '0.3.0' }], '2026-12-22'), 'notas');
    expect((await g.instalados())[0]).toMatchObject({ versao: '0.3.0', anterior: '0.1.0', pendente: true });
    expect(existsSync(join(raiz, 'apps', 'notas', '0.2.0'))).toBe(false);
    expect(await g.voltar('notas')).toEqual({ falhou: '0.3.0', versao: '0.1.0' });
  });

  it('a primeira instalação não tem para onde voltar', async () => {
    const { g } = await motor();
    await g.instalar(pastaDePacotes([{ id: 'notas', versao: '0.1.0' }]), 'notas');
    expect(await g.voltar('notas')).toBeNull();
    expect((await g.instalados())[0]!.versao).toBe('0.1.0');
  });

  it('um registro mexido à mão (a anterior sem pasta ou sem manifesto) não volta para o nada', async () => {
    const { g, raiz } = await motor();
    await g.instalar(pastaDePacotes([{ id: 'notas', versao: '0.1.0' }]), 'notas');
    await g.instalar(pastaDePacotes([{ id: 'notas', versao: '0.2.0' }], '2026-12-21'), 'notas');
    rmSync(join(raiz, 'apps', 'notas', '0.1.0'), { recursive: true });
    expect(await g.voltar('notas')).toBeNull();
    expect((await g.instalados())[0]!.versao).toBe('0.2.0');
    const reg = JSON.parse(readFileSync(join(raiz, 'instalados.json'), 'utf8'));
    reg.apps.notas.naoTentar = ['lixo', '0.0.9', 7];
    writeFileSync(join(raiz, 'instalados.json'), JSON.stringify(reg));
    expect((await g.instalados())[0]!.naoTentar).toEqual(['0.0.9']);
  });
});

describe('a vigia da abertura', () => {
  it('quem diz que abriu a tempo fica; quem não diz, vence', () => {
    vi.useFakeTimers();
    try {
      const vencidos: string[] = [];
      const v = new VigiaDaAbertura(5000, (id) => vencidos.push(id));
      v.vigiar('notas');
      v.vigiar('writer');
      vi.advanceTimersByTime(4000);
      expect(v.abriu('notas')).toBe(true);
      expect(v.abriu('notas')).toBe(false);
      vi.advanceTimersByTime(2000);
      expect(vencidos).toEqual(['writer']);
      expect(v.abriu('writer')).toBe(false);
      v.vigiar('maker');
      v.parar('maker');
      vi.advanceTimersByTime(10_000);
      expect(vencidos).toEqual(['writer']);
      expect(v.vigiando('maker')).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('as atualizações pelo Release do público', () => {
  it('procura, mostra a versão nova e instala ao lado, pendente', async () => {
    const { g, a } = await motor();
    await g.instalar(pastaDePacotes([{ id: 'notas', versao: '0.1.0' }, { id: 'maker', versao: '1.0.0' }]), 'notas');
    await g.instalar(pastaDePacotes([{ id: 'notas', versao: '0.1.0' }, { id: 'maker', versao: '1.0.0' }]), 'maker');
    publicar('motor-v0.1.0', [{ id: 'notas', versao: '0.2.0' }, { id: 'maker', versao: '1.0.0' }, { id: 'writer', versao: '0.5.0' }], '2026-12-21');
    const e = await a.procurar();
    expect(e).toMatchObject({ modo: 'automaticas', procurando: false, erro: null, disponiveis: [{ id: 'notas', de: '0.1.0', para: '0.2.0' }] });
    expect(e.ultimaBusca).toBe(Date.parse('2026-12-21T12:00:00Z'));
    // uma busca que chega no meio do download espera a vez (ela limpa a pasta dos baixados)
    const [r] = await Promise.all([a.atualizar('notas'), a.procurar()]);
    expect(r).toMatchObject({ ok: true, app: { versao: '0.2.0', anterior: '0.1.0', pendente: true } });
    expect(a.estado().disponiveis).toEqual([]);
    expect(await a.atualizar('notas')).toMatchObject({ ok: false, motivo: 'nada-novo' });
  });

  it('a versão que falhou não volta a ser oferecida', async () => {
    const { g, a } = await motor();
    await g.instalar(pastaDePacotes([{ id: 'notas', versao: '0.1.0' }]), 'notas');
    publicar('motor-v0.1.0', [{ id: 'notas', versao: '0.2.0' }], '2026-12-21');
    await a.procurar();
    await a.atualizar('notas');
    const v = await g.voltar('notas');
    a.anotarVolta({ id: 'notas', ...v! });
    expect((await a.procurar()).disponiveis).toEqual([]);
    expect(a.estado().voltas).toEqual([{ id: 'notas', falhou: '0.2.0', versao: '0.1.0' }]);
  });

  it('o catálogo assinado por outra chave é ignorado (erro "catalogo") e nada muda', async () => {
    const { g, a } = await motor();
    await g.instalar(pastaDePacotes([{ id: 'notas', versao: '0.1.0' }]), 'notas');
    publicar('motor-v0.1.0', [{ id: 'notas', versao: '0.2.0' }], '2026-12-21', OUTRA);
    expect(await a.procurar()).toMatchObject({ erro: 'catalogo', disponiveis: [] });
    expect((await g.instalados())[0]!.versao).toBe('0.1.0');
  });

  it('a chave nova só vale pelo aviso do Release (X12-5: a cadeia de docs/ATUALIZACOES.md §7)', async () => {
    // a guarda de verdade (GuardaDeChaves) tem os casos dela em tests/chaves.test.ts; aqui, uma que aprende a OUTRA
    // quando o Release traz um aviso, para provar que o Motor a chama antes de conferir e confere com o que ela sabe
    const chaves = [T.chave];
    const vistos: string[][] = [];
    const guarda = {
      async doLancamento(l: { arquivos: readonly { nome: string; url: string }[] }) {
        vistos.push(l.arquivos.map((x) => x.nome));
        if (!l.arquivos.some((x) => x.nome === 'ekfrase-chave-teste.aviso.json')) return 0;
        if (!chaves.includes(OUTRA.chave)) chaves.push(OUTRA.chave);
        return 1;
      },
    };
    const raiz = novaPasta('raiz');
    const g = new Gerenciador(raiz, () => chaves);
    await g.abrir();
    const a = new AtualizacoesDoMotor({ raiz, gerenciador: g, buscar: (u, i) => fetch(u, i), api: base, agora: () => Date.parse('2026-12-21T12:00:00Z'), guarda });
    await a.abrir();
    await g.instalar(pastaDePacotes([{ id: 'notas', versao: '0.1.0' }]), 'notas');
    publicar('motor-v0.1.0', [{ id: 'notas', versao: '0.2.0' }], '2026-12-21', OUTRA);
    expect(await a.procurar()).toMatchObject({ erro: 'catalogo', disponiveis: [] });
    publicar('motor-v0.1.1', [{ id: 'notas', versao: '0.2.0' }], '2026-12-22', OUTRA);
    arquivos.set('/motor-v0.1.1/ekfrase-chave-teste.aviso.json', utf8('{}'));
    (releases[0] as { assets: unknown[] }).assets.push({ name: 'ekfrase-chave-teste.aviso.json', browser_download_url: `${base}/motor-v0.1.1/ekfrase-chave-teste.aviso.json`, size: 2 });
    expect(await a.procurar()).toMatchObject({ erro: null, disponiveis: [{ id: 'notas', de: '0.1.0', para: '0.2.0' }] });
    expect(vistos.at(-1)).toContain('ekfrase-chave-teste.aviso.json');
  });

  it('o pacote trocado no Release não passa (o SHA-256 do catálogo)', async () => {
    const { g, a } = await motor();
    await g.instalar(pastaDePacotes([{ id: 'notas', versao: '0.1.0' }]), 'notas');
    publicar('motor-v0.1.0', [{ id: 'notas', versao: '0.2.0' }], '2026-12-21');
    await a.procurar();
    const b = arquivos.get('/motor-v0.1.0/notas-0.2.0.ekfr')!.slice();
    b[100] = (b[100] ?? 0) ^ 1;
    arquivos.set('/motor-v0.1.0/notas-0.2.0.ekfr', b);
    expect(await a.atualizar('notas')).toMatchObject({ ok: false, motivo: 'pacote-mexido' });
    expect((await g.instalados())[0]!.versao).toBe('0.1.0');
  });

  it('sem internet: "sem-rede", e a próxima tentativa em 1, 2, 4… minutos', async () => {
    let agora = Date.parse('2026-12-21T12:00:00Z');
    const { a } = await motor(() => agora);
    expect(a.proximaEm()).toBe(0);
    foraDoAr = true;
    expect(await a.procurar()).toMatchObject({ erro: 'sem-rede' });
    expect(a.proximaEm()).toBe(60_000);
    agora += 60_000;
    await a.procurar();
    expect(a.proximaEm()).toBe(120_000);
    foraDoAr = false;
    agora += 120_000;
    expect(await a.procurar()).toMatchObject({ erro: null });
    expect(a.proximaEm()).toBe(6 * 60 * 60 * 1000);
  });

  it('sem nenhum Release do Motor, nada (e sem erro)', async () => {
    const { a } = await motor();
    expect(await a.procurar()).toMatchObject({ erro: null, disponiveis: [] });
  });

  it('nos três modos: automáticas instala sozinho; perguntar só mostra; só quando eu mandar nem procura', async () => {
    let agora = Date.parse('2026-12-21T12:00:00Z');
    const { g, a, raiz } = await motor(() => agora);
    await g.instalar(pastaDePacotes([{ id: 'notas', versao: '0.1.0' }]), 'notas');
    publicar('motor-v0.1.0', [{ id: 'notas', versao: '0.2.0' }], '2026-12-21');

    // várias gravações ao mesmo tempo (o fim de uma busca e a troca do modo) não se cruzam no mesmo arquivo
    expect(await Promise.all([a.usarModo('manual'), a.usarModo('automaticas'), a.usarModo('perguntar')])).toEqual([true, true, true]);
    await a.ciclo();
    expect(a.estado().disponiveis).toEqual([{ id: 'notas', de: '0.1.0', para: '0.2.0' }]);
    expect((await g.instalados())[0]!.versao).toBe('0.1.0');
    // antes das 6 horas, o ciclo não procura de novo
    pedidos = [];
    await a.ciclo();
    expect(pedidos).toEqual([]);

    expect(await a.usarModo('manual')).toBe(true);
    expect(a.proximaEm()).toBeNull();
    agora += 7 * 60 * 60 * 1000;
    await a.ciclo();
    expect(pedidos).toEqual([]);

    expect(await a.usarModo('automaticas')).toBe(true);
    await a.ciclo();
    expect((await g.instalados())[0]).toMatchObject({ versao: '0.2.0', pendente: true });
    expect(existsSync(join(raiz, 'baixados', 'notas-0.2.0.ekfr'))).toBe(false);

    // o modo fica guardado
    const outra = new AtualizacoesDoMotor({ raiz, gerenciador: g, buscar: (u, i) => fetch(u, i), api: base });
    await outra.abrir();
    expect(outra.estado().modo).toBe('automaticas');
    expect(await a.usarModo('qualquer')).toBe(false);
  });

  it('só baixa de https ou do endereço da API configurada', async () => {
    const { g, a } = await motor();
    await g.instalar(pastaDePacotes([{ id: 'notas', versao: '0.1.0' }]), 'notas');
    publicar('motor-v0.1.0', [{ id: 'notas', versao: '0.2.0' }], '2026-12-21');
    (releases[0] as { assets: Array<{ browser_download_url: string }> }).assets.forEach((x) => (x.browser_download_url = x.browser_download_url.replace('127.0.0.1', 'localhost')));
    expect(await a.procurar()).toMatchObject({ erro: 'sem-rede' });
  });
});

describe('D2b: instalar e desinstalar pela tela dos apps', () => {
  it('a busca lista os apps do Release que não estão instalados, com o tamanho, e instala um deles', async () => {
    const { g, a } = await motor();
    await g.instalar(pastaDePacotes([{ id: 'castelo', versao: '0.1.0' }]), 'castelo');
    publicar('motor-v0.1.2', [{ id: 'castelo', versao: '0.1.0' }, { id: 'notas', versao: '0.1.0' }, { id: 'writer', versao: '0.2.0' }], '2026-12-21');
    const e = await a.procurar();
    expect(e.novos.map((n) => [n.id, n.versao])).toEqual([['notas', '0.1.0'], ['writer', '0.2.0']]);
    expect(e.novos[0]!.tamanho).toBe(pacote('notas', '0.1.0').length);
    const r = await a.instalar('notas', null);
    expect(r).toMatchObject({ ok: true, app: { id: 'notas', versao: '0.1.0', anterior: null, pendente: false } });
    expect(a.estado().novos.map((n) => n.id)).toEqual(['writer']);
    // de novo: já está instalado
    expect(await a.instalar('notas', null)).toMatchObject({ ok: false, motivo: 'nada-novo' });
  });

  it('sem busca ainda, instalar procura antes', async () => {
    const { a } = await motor();
    publicar('motor-v0.1.2', [{ id: 'notas', versao: '0.1.0' }], '2026-12-21');
    expect(await a.instalar('notas', null)).toMatchObject({ ok: true });
  });

  it('na mesma versão, a pasta (não baixa o pacote); com uma mais nova no Release, o Release', async () => {
    const { a } = await motor();
    // o catálogo da pasta não pode ser mais velho que o já aceito (o gerenciador não volta atrás)
    const pasta = pastaDePacotes([{ id: 'notas', versao: '0.1.0' }, { id: 'writer', versao: '0.1.0' }], '2026-12-21');
    publicar('motor-v0.1.2', [{ id: 'notas', versao: '0.1.0' }, { id: 'writer', versao: '0.2.0' }], '2026-12-21');
    await a.procurar();
    pedidos = [];
    expect(await a.instalar('notas', pasta)).toMatchObject({ ok: true, app: { versao: '0.1.0' } });
    expect(pedidos.filter((p) => p.endsWith('.ekfr'))).toEqual([]);
    expect(await a.instalar('writer', pasta)).toMatchObject({ ok: true, app: { versao: '0.2.0' } });
    expect(pedidos.filter((p) => p.endsWith('.ekfr'))).toEqual(['/motor-v0.1.2/writer-0.2.0.ekfr']);
  });

  it('sem internet: a pasta, se tiver o app; senão, "sem-rede"', async () => {
    const { a } = await motor();
    foraDoAr = true;
    const pasta = pastaDePacotes([{ id: 'notas', versao: '0.1.0' }]);
    expect(await a.instalar('writer', pasta)).toMatchObject({ ok: false, motivo: 'sem-rede' });
    expect(await a.instalar('notas', pasta)).toMatchObject({ ok: true, app: { versao: '0.1.0' } });
  });

  it('o pacote trocado no Release não se instala (o mesmo gerenciador confere tudo)', async () => {
    const { a } = await motor();
    publicar('motor-v0.1.2', [{ id: 'notas', versao: '0.1.0' }], '2026-12-21');
    await a.procurar();
    // o mesmo tamanho, um byte trocado: o SHA-256 do catálogo não bate
    const trocado = pacote('notas', '0.1.0').slice();
    trocado[trocado.length - 30]! ^= 1;
    arquivos.set('/motor-v0.1.2/notas-0.1.0.ekfr', trocado);
    expect(await a.instalar('notas', null)).toMatchObject({ ok: false, motivo: 'pacote-mexido' });
    expect(a.estado().novos.map((n) => n.id)).toEqual(['notas']);
  });

  it('desinstalar (o gerenciador tira e as atualizações releem): o app volta a ter "Instalar"', async () => {
    const { g, a } = await motor();
    publicar('motor-v0.1.2', [{ id: 'notas', versao: '0.1.0' }], '2026-12-21');
    await a.procurar();
    await a.instalar('notas', null);
    expect(a.estado().novos).toEqual([]);
    expect(await g.tirar('notas')).toBe(true);
    await a.reler();
    expect(a.estado().novos.map((n) => n.id)).toEqual(['notas']);
    expect(await a.instalar('notas', null)).toMatchObject({ ok: true });
  });

  it('o tamanho no disco do app instalado', async () => {
    const { g } = await motor();
    await g.instalar(pastaDePacotes([{ id: 'notas', versao: '0.1.0' }]), 'notas');
    const t = await g.tamanhoNoDisco('notas');
    expect(t).toBeGreaterThan(0);
    expect(await g.tamanhoNoDisco('writer')).toBeNull();
  });

  it('de onde instalar: a versão mais nova; na mesma, a pasta', () => {
    expect(origemDaInstalacao(null, null)).toBeNull();
    expect(origemDaInstalacao('0.1.0', null)).toBe('pasta');
    expect(origemDaInstalacao(null, '0.1.0')).toBe('release');
    expect(origemDaInstalacao('0.1.0', '0.1.0')).toBe('pasta');
    expect(origemDaInstalacao('0.1.0', '0.2.0')).toBe('release');
    expect(origemDaInstalacao('0.10.0', '0.9.0')).toBe('pasta');
  });

  it('a lista da tela: o castelo primeiro, os instalados, depois o que dá para instalar', () => {
    const lista = montarLista(
      [
        { id: 'writer', versao: '0.1.0', tamanho: 1000 },
        { id: 'castelo', versao: '0.1.0', tamanho: 2000 },
      ],
      [
        { id: 'notas', versao: '0.1.0', naPasta: true, tamanho: 10 },
        { id: 'maker', versao: '1.0.0', naPasta: false, tamanho: 30 },
      ],
      { disponiveis: [{ id: 'writer', de: '0.1.0', para: '0.2.0' }], novos: [{ id: 'notas', versao: '0.2.0', tamanho: 20 }, { id: 'biblioteca', versao: '0.1.0', tamanho: 99 }] },
    );
    expect(lista).toEqual([
      { id: 'castelo', versao: '0.1.0', tamanho: 2000, oferta: null, casa: true },
      { id: 'writer', versao: '0.1.0', tamanho: 1000, oferta: '0.2.0', casa: false },
      { id: 'biblioteca', versao: null, tamanho: 99, oferta: '0.1.0', casa: false },
      // a pasta tem a 0.1.0, o Release a 0.2.0: vale a do Release
      { id: 'notas', versao: null, tamanho: 20, oferta: '0.2.0', casa: false },
    ]);
  });

  it('nunca se desinstala o castelo; nem um id que não é de app', () => {
    expect(podeDesinstalar('notas')).toBe(true);
    expect(podeDesinstalar('castelo')).toBe(false);
    for (const x of ['', 'Notas', '../x', 'a', 7, null]) expect(podeDesinstalar(x)).toBe(false);
  });
});

describe('o castelo lê o estado das atualizações conferido', () => {
  it('o que não tem a forma certa fica de fora', () => {
    expect(lerEstado(null)).toBeNull();
    expect(lerEstado({ modo: 'outro' })).toBeNull();
    expect(
      lerEstado({
        modo: 'perguntar',
        procurando: 'sim',
        ultimaBusca: 5,
        erro: 'x',
        disponiveis: [{ id: 'notas', de: '0.1.0', para: '0.2.0' }, { id: '../x', de: '0.1.0', para: '0.2.0' }],
        voltas: [{ id: 'notas', falhou: '0.2.0', versao: '0.1.0' }, { id: 'notas', falhou: 'x', versao: '0.1.0' }],
      }),
    ).toEqual({ modo: 'perguntar', procurando: false, ultimaBusca: 5, erro: null, disponiveis: [{ id: 'notas', de: '0.1.0', para: '0.2.0' }], voltas: [{ id: 'notas', falhou: '0.2.0', versao: '0.1.0' }] });
  });
});
