// SPDX-License-Identifier: MPL-2.0

/**
 * AS ATUALIZAÇÕES DOS APPS do Motor desktop, com a volta atrás (X12-4; `sistema/motor/src/atualizacoes.ts`, `vigia.ts` e o
 * `confirmar`/`voltar` do `gerenciador.ts`), sem Electron. Um "GitHub" local serve os Releases `motor-v*` com o catálogo
 * assinado por uma chave de TESTE (nunca a da Ekfrase).
 */
import { createHash } from 'node:crypto';
import { createServer, type Server } from 'node:http';
import { createRequire } from 'node:module';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ed25519 } from '@noble/curves/ed25519.js';
import { blake2b } from '@noble/hashes/blake2.js';
import { sha256 } from '@noble/hashes/sha2.js';
import { bytesToHex } from '@noble/hashes/utils.js';
import { gerarBlockmap, lerBlockmap, nomeDoManifesto, PASTA_NA_MIDIA } from '@ekfrase/atualizacoes';
import { gravarEkfr } from '../packages/arquivo/src/ekfr.ts';
import { entradasDoPacoteApp, envelopeDoPacote, lerChaveMinisign, lerManifestoApp, type ManifestoApp } from '../packages/motor/src/index.ts';
import { AndamentoDoApp, type Andamento } from '../sistema/motor/src/andamento.ts';
import { AtualizacoesDoMotor, esperaDaBusca, haAvisoDeAtualizacao, origemDaInstalacao } from '../sistema/motor/src/atualizacoes.ts';
import { podeDesinstalar } from '../sistema/motor/src/castelo.ts';
import { montarLista } from '../sistema/motor/src/lista.ts';
import { CATALOGO, Gerenciador, LACRE } from '../sistema/motor/src/gerenciador.ts';
import { APP_PROGRAMA, ARQUIVO_CACHE_NSIS, configurarProgramaDoMotor, NOME_PROGRAMA, PASTA_CACHE_NSIS } from '../sistema/motor/src/programa.ts';
import { carregaPagina, VigiaDaAbertura } from '../sistema/motor/src/vigia.ts';
import { lerAndamento, lerEstado } from '../apps/castelo/src/motor';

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
  return { texto, chave: lerChaveMinisign(texto)!, assinar };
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
let bytesServidosPorUrl = new Map<string, number>();
let aceitarRange = true;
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
  bytesServidosPorUrl = new Map();
  aceitarRange = true;
  foraDoAr = false;
  servidor = createServer((req, res) => {
    const url = req.url ?? '';
    pedidos.push(url);
    if (foraDoAr) {
      res.socket?.destroy();
      return;
    }
    if (url.startsWith('/repos/cyfilho/ekfrase/releases')) {
      res.setHeader('content-type', 'application/json');
      res.end(JSON.stringify(releases));
      return;
    }
    const a = arquivos.get(url);
    if (!a) {
      res.statusCode = 404;
      res.end();
      return;
    }
    const m = aceitarRange ? /^bytes=(\d+)-(\d+)?$/.exec(req.headers.range ?? '') : null;
    if (m) {
      const inicio = Number(m[1]);
      const fim = m[2] !== undefined ? Math.min(Number(m[2]), a.length - 1) : a.length - 1;
      if (inicio >= a.length || inicio > fim) {
        res.statusCode = 416;
        res.end();
        return;
      }
      const fatia = a.subarray(inicio, fim + 1);
      bytesServidosPorUrl.set(url, (bytesServidosPorUrl.get(url) ?? 0) + fatia.length);
      res.writeHead(206, {
        'content-length': String(fatia.length),
        'content-range': `bytes ${inicio}-${fim}/${a.length}`,
      });
      res.end(Buffer.from(fatia));
      return;
    }
    bytesServidosPorUrl.set(url, (bytesServidosPorUrl.get(url) ?? 0) + a.length);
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

async function motor(agora = () => Date.parse('2026-12-21T12:00:00Z'), midias?: string[]) {
  const raiz = novaPasta('raiz');
  const g = new Gerenciador(raiz, T.chave);
  await g.abrir();
  const a = new AtualizacoesDoMotor({ raiz, gerenciador: g, buscar: (u, i) => fetch(u, i), api: base, agora, ...(midias ? { midias: () => Promise.resolve(midias) } : {}) });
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

  it('voltar: a anterior volta, a que falhou sai do disco e não se tenta mais neste Motor', async () => {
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
    reg.apps.notas.naoTentar = ['0.0.8', { versao: 'lixo', motor: '' }, { versao: '0.0.9', motor: '' }, { versao: '0.0.7', motor: '9.9.9' }, 7, null];
    writeFileSync(join(raiz, 'instalados.json'), JSON.stringify(reg));
    expect((await g.instalados())[0]!.naoTentar).toEqual(['0.0.8', '0.0.9']);
  });

  it('D5: a versão que falhou num Motor tem outra chance no Motor seguinte (e o registro de antes, sem o Motor, também)', async () => {
    const raiz = novaPasta('raiz');
    const g1 = new Gerenciador(raiz, T.chave, '0.1.6');
    await g1.abrir();
    await g1.instalar(pastaDePacotes([{ id: 'castelo', versao: '0.1.1' }]), 'castelo');
    const p2 = pastaDePacotes([{ id: 'castelo', versao: '0.1.3' }], '2026-12-21');
    await g1.instalar(p2, 'castelo');
    expect(await g1.voltar('castelo')).toEqual({ falhou: '0.1.3', versao: '0.1.1' });
    expect(await g1.instalar(p2, 'castelo')).toMatchObject({ ok: false, motivo: 'nada-novo' });
    const g2 = new Gerenciador(raiz, T.chave, '0.1.7');
    await g2.abrir();
    expect((await g2.instalados())[0]!.naoTentar).toEqual([]);
    expect(await g2.instalar(p2, 'castelo')).toMatchObject({ ok: true, app: { versao: '0.1.3', pendente: true } });
    // falhou de novo neste: neste, não se tenta mais
    await g2.voltar('castelo');
    expect(await g2.instalar(p2, 'castelo')).toMatchObject({ ok: false, motivo: 'nada-novo' });
    // o instalados.json do notebook do Alcy (23/12/2026)
    const reg = JSON.parse(readFileSync(join(raiz, 'instalados.json'), 'utf8'));
    reg.apps.castelo.naoTentar = ['0.1.2', '0.1.3'];
    writeFileSync(join(raiz, 'instalados.json'), JSON.stringify(reg));
    expect(await g2.instalar(p2, 'castelo')).toMatchObject({ ok: true, app: { versao: '0.1.3' } });
  });

  it('D5: confirmar e voltar valem só para a versão que a página carregou', async () => {
    const { g } = await motor();
    await g.instalar(pastaDePacotes([{ id: 'notas', versao: '0.1.0' }]), 'notas');
    await g.instalar(pastaDePacotes([{ id: 'notas', versao: '0.2.0' }], '2026-12-21'), 'notas');
    // a janela aberta ainda é da 0.1.0: nada do que ela faz decide sobre a 0.2.0
    expect(await g.voltar('notas', '0.1.0')).toBeNull();
    expect(await g.confirmar('notas', '0.1.0')).toBe(false);
    expect((await g.instalados())[0]).toMatchObject({ versao: '0.2.0', pendente: true, naoTentar: [] });
    expect(await g.confirmar('notas', '0.2.0')).toBe(true);
  });
});

describe('a vigia da abertura', () => {
  it('quem diz que abriu a tempo fica; quem não diz, vence', () => {
    vi.useFakeTimers();
    try {
      const vencidos: string[] = [];
      const v = new VigiaDaAbertura(5000, (id, versao) => vencidos.push(`${id}@${versao}`));
      v.vigiar('notas', '0.2.0');
      v.vigiar('writer', '0.3.0');
      vi.advanceTimersByTime(4000);
      expect(v.abriu('notas')).toBe('0.2.0');
      expect(v.abriu('notas')).toBeNull();
      vi.advanceTimersByTime(2000);
      expect(vencidos).toEqual(['writer@0.3.0']);
      expect(v.abriu('writer')).toBeNull();
      v.vigiar('maker', '1.0.0');
      v.parar('maker');
      vi.advanceTimersByTime(10_000);
      expect(vencidos).toEqual(['writer@0.3.0']);
      expect(v.vigiando('maker')).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });

  it('D5: só uma página nova conta (trocar de tela com pushState ou # não carrega nada, e o preload não avisa de novo)', () => {
    expect(carregaPagina({ isMainFrame: true, isSameDocument: false })).toBe(true);
    expect(carregaPagina({ isMainFrame: true, isSameDocument: true })).toBe(false);
    expect(carregaPagina({ isMainFrame: false, isSameDocument: false })).toBe(false);
  });

  it('D5: a página que ainda está carregando ganha mais tempo (até 6 esperas), e o computador que dormiu também', () => {
    vi.useFakeTimers();
    try {
      const vencidos: string[] = [];
      let carregando = true;
      let agora = 0;
      const v = new VigiaDaAbertura(1000, (id) => vencidos.push(id), { carregando: () => carregando, agora: () => agora });
      v.vigiar('castelo', '0.1.4');
      vi.advanceTimersByTime(2500);
      expect(vencidos).toEqual([]);
      carregando = false;
      vi.advanceTimersByTime(600);
      expect(vencidos).toEqual(['castelo']);
      // carregando para sempre: 6 esperas e vence
      carregando = true;
      v.vigiar('notas', '0.2.0');
      vi.advanceTimersByTime(5900);
      expect(vencidos).toEqual(['castelo']);
      vi.advanceTimersByTime(200);
      expect(vencidos).toEqual(['castelo', 'notas']);
      // dormiu: o relógio do computador andou uma hora numa espera de 1 s
      carregando = false;
      v.vigiar('writer', '0.2.0');
      agora += 3_600_000;
      vi.advanceTimersByTime(1000);
      expect(vencidos).toEqual(['castelo', 'notas']);
      vi.advanceTimersByTime(1000);
      expect(vencidos).toEqual(['castelo', 'notas', 'writer']);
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

describe('M2: sem internet, pelas mídias ligadas (docs/ATUALIZACOES.md §9)', () => {
  /** Os Releases publicados até aqui, copiados para uma mídia; depois a internet cai. */
  function soNaMidia(mexer?: string): string {
    const midia = novaPasta('midia');
    for (const [caminho, b] of arquivos) {
      const [, tag, nome] = caminho.split('/');
      mkdirSync(join(midia, PASTA_NA_MIDIA, tag!), { recursive: true });
      writeFileSync(join(midia, PASTA_NA_MIDIA, tag!, nome!), nome === mexer ? new Uint8Array(b.length) : b);
    }
    foraDoAr = true;
    return midia;
  }

  it('acha a versão nova e os apps que não estão instalados, e instala pela mídia', async () => {
    publicar('motor-v0.2.0', [{ id: 'notas', versao: '0.2.0' }, { id: 'maker', versao: '0.1.0' }], '2026-12-21');
    const { g, a, raiz } = await motor(undefined, [soNaMidia()]);
    await g.instalar(pastaDePacotes([{ id: 'notas', versao: '0.1.0' }]), 'notas');
    expect(await a.procurar()).toMatchObject({ erro: null, daMidia: true, disponiveis: [{ id: 'notas', de: '0.1.0', para: '0.2.0' }] });
    expect(a.estado().novos.map((x) => x.id)).toEqual(['maker']);
    expect(await a.atualizar('notas')).toMatchObject({ ok: true });
    expect(await a.instalar('maker', novaPasta('vazia'))).toMatchObject({ ok: true });
    expect((await g.instalados()).map((x) => x.versao).sort()).toEqual(['0.1.0', '0.2.0']);
    // o endereço de uma mídia não fica guardado para a próxima vez
    expect(JSON.parse(readFileSync(join(raiz, 'atualizacoes.json'), 'utf8')).release ?? null).toBeNull();
    // a falta de internet continua contando: a próxima tentativa sai logo
    expect(a.proximaEm()).toBeLessThanOrEqual(60_000);
  });

  it('o pacote mexido não se instala; o catálogo mexido é recusado, e vale o da outra versão', async () => {
    publicar('motor-v0.2.0', [{ id: 'notas', versao: '0.2.0' }], '2026-12-21');
    const x = await motor(undefined, [soNaMidia('notas-0.2.0.ekfr')]);
    await x.g.instalar(pastaDePacotes([{ id: 'notas', versao: '0.1.0' }]), 'notas');
    await x.a.procurar();
    expect(await x.a.atualizar('notas')).toMatchObject({ ok: false });
    expect((await x.g.instalados())[0]!.versao).toBe('0.1.0');
    foraDoAr = false;
    publicar('motor-v0.3.0', [{ id: 'notas', versao: '0.3.0' }], '2026-12-22', OUTRA);
    const y = await motor(undefined, [soNaMidia()]);
    await y.g.instalar(pastaDePacotes([{ id: 'notas', versao: '0.1.0' }]), 'notas');
    expect(await y.a.procurar()).toMatchObject({ erro: null, daMidia: true, disponiveis: [{ id: 'notas', de: '0.1.0', para: '0.2.0' }] });
  });

  it('uma mídia velha não faz voltar versão, e sem mídia nenhuma o erro é o da internet', async () => {
    publicar('motor-v0.1.0', [{ id: 'notas', versao: '0.1.0' }], '2026-12-19');
    const { g, a } = await motor(undefined, [soNaMidia()]);
    await g.instalar(pastaDePacotes([{ id: 'notas', versao: '0.2.0' }], '2026-12-21'), 'notas');
    expect(await a.procurar()).toMatchObject({ erro: null, daMidia: true, disponiveis: [] });
    expect((await g.instalados())[0]!.versao).toBe('0.2.0');
    const vazia = await motor(undefined, [novaPasta('midia')]);
    expect(await vazia.a.procurar()).toMatchObject({ erro: 'sem-rede', daMidia: false });
  });

  it('com internet, vale a internet, e a mídia nem é lida', async () => {
    publicar('motor-v0.3.0', [{ id: 'notas', versao: '0.3.0' }], '2026-12-22');
    const midia = soNaMidia();
    foraDoAr = false;
    releases = [];
    publicar('motor-v0.2.0', [{ id: 'notas', versao: '0.2.0' }], '2026-12-21');
    const { g, a } = await motor(undefined, [midia]);
    await g.instalar(pastaDePacotes([{ id: 'notas', versao: '0.1.0' }]), 'notas');
    expect(await a.procurar()).toMatchObject({ daMidia: false, disponiveis: [{ id: 'notas', de: '0.1.0', para: '0.2.0' }] });
  });
});

describe('D5: o andamento de instalar, atualizar e desinstalar', () => {
  /** As fases na ordem, sem repetir, e se o número só cresce. */
  const fases = (l: Andamento[]) => l.map((a) => a.fase).filter((f, i, t) => f !== t[i - 1]);
  const cresce = (l: Andamento[]) => l.every((a, i) => i === 0 || a.pct >= l[i - 1]!.pct);
  async function comAndamento() {
    const raiz = novaPasta('raiz');
    const g = new Gerenciador(raiz, T.chave);
    await g.abrir();
    const eventos: Andamento[] = [];
    const a = new AtualizacoesDoMotor({ raiz, gerenciador: g, buscar: (u, i) => fetch(u, i), api: base, agora: () => Date.parse('2026-12-21T12:00:00Z'), aoAndar: (x) => eventos.push(x) });
    await a.abrir();
    return { g, a, eventos };
  }

  it('do Release: baixando (pelos bytes), conferindo, instalando e o fim em 100', async () => {
    const { a, eventos } = await comAndamento();
    publicar('motor-v0.1.7', [{ id: 'notas', versao: '0.1.0' }], '2026-12-21');
    expect(await a.instalar('notas', null)).toMatchObject({ ok: true });
    expect(fases(eventos)).toEqual(['baixando', 'conferindo', 'instalando', 'fim']);
    expect(cresce(eventos)).toBe(true);
    expect(eventos[0]).toMatchObject({ id: 'notas', pct: 0 });
    expect(eventos.at(-1)).toMatchObject({ id: 'notas', fase: 'fim', pct: 100 });
    const total = pacote('notas', '0.1.0').length;
    expect(eventos.filter((e) => e.fase === 'baixando').at(-1)).toMatchObject({ feito: total, total });
  });

  it('atualizar também; da pasta de pacotes, sem o "baixando"', async () => {
    const { a, eventos } = await comAndamento();
    expect(await a.instalar('notas', pastaDePacotes([{ id: 'notas', versao: '0.1.0' }], '2026-12-20'))).toMatchObject({ ok: true });
    expect(fases(eventos)).toEqual(['conferindo', 'instalando', 'fim']);
    eventos.length = 0;
    publicar('motor-v0.1.7', [{ id: 'notas', versao: '0.2.0' }], '2026-12-21');
    await a.procurar();
    expect(await a.atualizar('notas')).toMatchObject({ ok: true });
    expect(fases(eventos)).toEqual(['baixando', 'conferindo', 'instalando', 'fim']);
  });

  it('o erro no meio (o pacote trocado) para na conferência e nunca diz "fim"', async () => {
    const { a, eventos } = await comAndamento();
    publicar('motor-v0.1.7', [{ id: 'notas', versao: '0.1.0' }], '2026-12-21');
    await a.procurar();
    const b = arquivos.get('/motor-v0.1.7/notas-0.1.0.ekfr')!.slice();
    b[100] = (b[100] ?? 0) ^ 1;
    arquivos.set('/motor-v0.1.7/notas-0.1.0.ekfr', b);
    expect(await a.instalar('notas', null)).toMatchObject({ ok: false, motivo: 'pacote-mexido' });
    expect(fases(eventos)).toEqual(['baixando', 'conferindo', 'erro']);
    expect(cresce(eventos)).toBe(true);
    expect(eventos.at(-1)!.pct).toBeLessThan(100);
  });

  it('desinstalar conta os arquivos apagados; e o que o castelo recebe é conferido', async () => {
    const { g } = await comAndamento();
    await g.instalar(pastaDePacotes([{ id: 'notas', versao: '0.1.0' }]), 'notas');
    const eventos: Andamento[] = [];
    const x = new AndamentoDoApp('notas', (e) => eventos.push(e));
    expect(await g.tirar('notas', x)).toBe(true);
    x.fim(true);
    x.fim(false); // depois do fim, mais nada
    expect(fases(eventos)).toEqual(['tirando', 'fim']);
    expect(eventos.at(-1)!.pct).toBe(100);
    expect(cresce(eventos)).toBe(true);
    expect(lerAndamento(eventos[0])).toEqual(eventos[0]);
    expect(lerAndamento({ id: '../x', fase: 'fim', pct: 1 })).toBeNull();
    expect(lerAndamento({ id: 'notas', fase: 'outra', pct: 1 })).toBeNull();
    expect(lerAndamento({ id: 'notas', fase: 'baixando', pct: 999, feito: -1 })).toEqual({ id: 'notas', fase: 'baixando', pct: 100, feito: 0, total: 0 });
  });

  it('o andamento só avisa quando muda: um pacote em mil pedaços dá no máximo um aviso por número', () => {
    const eventos: Andamento[] = [];
    const x = new AndamentoDoApp('notas', (e) => eventos.push(e));
    for (let i = 0; i <= 1000; i++) x.baixando(i, 1000);
    expect(eventos.length).toBe(91);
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

  it('o Desktop aberto de novo logo depois de uma busca ainda oferece os apps, sem rede, e o que sai volta a ter "Instalar" (22/12/2026)', async () => {
    const agora = () => Date.parse('2026-12-21T12:00:00Z');
    const { raiz, g, a } = await motor(agora);
    publicar('motor-v0.1.2', [{ id: 'notas', versao: '0.1.0' }, { id: 'writer', versao: '0.1.0' }], '2026-12-21');
    await a.procurar();
    await a.instalar('writer', null);
    // fecha e abre de novo (a próxima busca só daqui a 6 horas) com o GitHub fora do ar
    foraDoAr = true;
    pedidos = [];
    const g2 = new Gerenciador(raiz, T.chave);
    await g2.abrir();
    const a2 = new AtualizacoesDoMotor({ raiz, gerenciador: g2, buscar: (u, i) => fetch(u, i), api: base, agora });
    await a2.abrir();
    expect(a2.proximaEm()).toBeGreaterThan(0);
    expect(pedidos).toEqual([]);
    expect(a2.estado().novos.map((n) => n.id)).toEqual(['notas']);
    // desinstalar o Writer: ele volta à lista e reinstala pelo Release guardado
    expect(await g2.tirar('writer')).toBe(true);
    await a2.reler();
    expect(a2.estado().novos.map((n) => n.id)).toEqual(['notas', 'writer']);
    foraDoAr = false;
    expect(await a2.instalar('writer', null)).toMatchObject({ ok: true, app: { id: 'writer', versao: '0.1.0' } });
    void g;
  });

  it('o atualizacoes.json de antes (sem o Release guardado) procura uma vez ao ligar; o Release guardado mexido é ignorado', async () => {
    const agora = () => Date.parse('2026-12-21T12:00:00Z');
    const { raiz } = await motor(agora);
    writeFileSync(join(raiz, 'atualizacoes.json'), JSON.stringify({ v: 1, modo: 'automaticas', ultimaBusca: agora() - 60_000, falhas: 0, release: { tag: 'outro-v1.0.0', versao: '1.0.0', arquivos: [] } }));
    const g = new Gerenciador(raiz, T.chave);
    await g.abrir();
    const a = new AtualizacoesDoMotor({ raiz, gerenciador: g, buscar: (u, i) => fetch(u, i), api: base, agora });
    await a.abrir();
    expect(a.estado().novos).toEqual([]);
    expect(a.proximaEm()).toBe(0);
    publicar('motor-v0.1.2', [{ id: 'notas', versao: '0.1.0' }], '2026-12-21');
    await a.ciclo();
    expect(a.estado().novos.map((n) => n.id)).toEqual(['notas']);
    // depois dela, o intervalo de sempre
    expect(a.proximaEm()).toBeGreaterThan(0);
    // a busca que não acha nada também não se repete na mesma sessão
    const { raiz: r2 } = await motor(agora);
    writeFileSync(join(r2, 'atualizacoes.json'), JSON.stringify({ v: 1, modo: 'perguntar', ultimaBusca: agora() - 60_000, falhas: 0 }));
    const g3 = new Gerenciador(r2, T.chave);
    await g3.abrir();
    const a3 = new AtualizacoesDoMotor({ raiz: r2, gerenciador: g3, buscar: (u, i) => fetch(u, i), api: base, agora });
    await a3.abrir();
    releases = [];
    expect(a3.proximaEm()).toBe(0);
    await a3.ciclo();
    expect(a3.proximaEm()).toBeGreaterThan(0);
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

describe('D4: a busca na hora, sem a lista guardada', () => {
  it('sem lista e com o castelo desenhado, procura já; com a lista, espera ao menos 15 s; nunca mais que um dia', () => {
    expect(esperaDaBusca(0, true, true)).toBe(0);
    expect(esperaDaBusca(0, true, false)).toBe(15_000);
    expect(esperaDaBusca(0, false, true)).toBe(15_000);
    expect(esperaDaBusca(60_000, true, true)).toBe(60_000);
    expect(esperaDaBusca(-5, true, true)).toBe(0);
    expect(esperaDaBusca(9 * 24 * 60 * 60 * 1000, false, true)).toBe(24 * 60 * 60 * 1000);
  });

  it('o primeiro uso: "procurando" até a busca acabar, e depois a lista', async () => {
    const { a } = await motor();
    expect(a.temLista()).toBe(false);
    expect(a.estado().semLista).toBe('procurando');
    expect(a.proximaEm()).toBe(0);
    publicar('motor-v0.1.6', [{ id: 'notas', versao: '0.1.0' }], '2026-12-23');
    const busca = a.procurar();
    expect(a.estado()).toMatchObject({ procurando: true, semLista: 'procurando' });
    await busca;
    expect(a.temLista()).toBe(true);
    expect(a.estado()).toMatchObject({ semLista: null, novos: [{ id: 'notas', versao: '0.1.0' }] });
  });

  it('sem internet: "sem-rede" (e a lista guardada, se houver, continua valendo)', async () => {
    const { a, raiz, g } = await motor();
    foraDoAr = true;
    await a.procurar();
    expect(a.estado().semLista).toBe('sem-rede');
    foraDoAr = false;
    publicar('motor-v0.1.6', [{ id: 'notas', versao: '0.1.0' }], '2026-12-23');
    await a.procurar();
    expect(a.estado().semLista).toBeNull();
    // o atualizacoes.json grava por trás (numa fila): espera a gravação antes de abrir de novo
    await new Promise((r) => setTimeout(r, 200));
    // aberto de novo, sem internet: a lista guardada vale, e a tela não diz "sem internet" no lugar dela
    const a2 = new AtualizacoesDoMotor({ raiz, gerenciador: g, buscar: (u, i) => fetch(u, i), api: base });
    await a2.abrir();
    foraDoAr = true;
    await a2.procurar();
    expect(a2.estado()).toMatchObject({ erro: 'sem-rede', semLista: null, novos: [{ id: 'notas' }] });
  });

  it('o catálogo que não confere é "catalogo"; o Release sem nada não deixa a tela procurando para sempre', async () => {
    const { a } = await motor();
    publicar('motor-v0.1.6', [{ id: 'notas', versao: '0.1.0' }], '2026-12-23', OUTRA);
    await a.procurar();
    expect(a.estado().semLista).toBe('catalogo');
    releases = [];
    const { a: vazio } = await motor();
    await vazio.procurar();
    expect(vazio.estado()).toMatchObject({ erro: null, semLista: null });
  });

  it('no "Só quando eu mandar", a tela pede para procurar (e não finge que está procurando)', async () => {
    const { a } = await motor();
    await a.usarModo('manual');
    expect(a.proximaEm()).toBeNull();
    expect(a.estado().semLista).toBe('manual');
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
    ).toEqual({ modo: 'perguntar', procurando: false, ultimaBusca: 5, erro: null, daMidia: false, disponiveis: [{ id: 'notas', de: '0.1.0', para: '0.2.0' }], voltas: [{ id: 'notas', falhou: '0.2.0', versao: '0.1.0' }], semLista: null });
    // D4: o que a tela dos apps diz sem a lista; um valor que não existe vira null
    expect(lerEstado({ modo: 'automaticas', semLista: 'procurando' })?.semLista).toBe('procurando');
    expect(lerEstado({ modo: 'automaticas', semLista: 'sem-rede' })?.semLista).toBe('sem-rede');
    expect(lerEstado({ modo: 'automaticas', semLista: 'qualquer' })?.semLista).toBeNull();
    expect(
      lerEstado({
        modo: 'automaticas',
        procurando: false,
        ultimaBusca: 10,
        erro: null,
        disponiveis: [],
        voltas: [],
        programa: { versao: '0.1.3', situacao: 'pronta', nova: '0.1.4', feito: 0, total: 0, diferencial: true, erro: null, arquivo: 'C:/segredo' },
      })?.programa,
    ).toEqual({ versao: '0.1.3', situacao: 'pronta', nova: '0.1.4', feito: 0, total: 0, diferencial: true, erro: null });
  });
});

describe('X12-6: o próprio Motor se atualiza só pela diferença (.blockmap + lacre minisign)', { timeout: 20_000 }, () => {
  const shaHex = (b: Uint8Array) => createHash('sha256').update(b).digest('hex');

  /** Bytes pseudoaleatórios 100% deterministas (os cortes Rabin ficam idênticos em toda máquina e corrida do CI). */
  function bytesFixos(tamanho: number, semente: number): Buffer {
    const out = Buffer.allocUnsafe(tamanho);
    let x = (semente | 0) || 1;
    let i = 0;
    for (; i + 4 <= tamanho; i += 4) {
      x ^= x << 13;
      x ^= x >>> 17;
      x ^= x << 5;
      out.writeInt32LE(x, i);
    }
    for (; i < tamanho; i++) {
      x ^= x << 13;
      x ^= x >>> 17;
      x ^= x << 5;
      out[i] = x & 0xff;
    }
    return out;
  }

  async function bytesDoBlockmap(binario: Uint8Array): Promise<Uint8Array> {
    const dir = novaPasta('bmap');
    const entrada = join(dir, 'arq.bin');
    const saida = join(dir, 'arq.bin.blockmap');
    writeFileSync(entrada, binario);
    await gerarBlockmap(entrada, saida);
    return new Uint8Array(readFileSync(saida));
  }

  async function publicarPrograma(
    versao: string,
    opcoes: {
      windows?: Uint8Array;
      linux?: Uint8Array;
      chave?: ReturnType<typeof chaveDeTeste>;
      semBlockmap?: boolean;
      adulterarBlockmap?: boolean;
      adulterarBinario?: boolean;
      comentario?: string;
    } = {},
  ) {
    const tag = `motor-v${versao}`;
    const ch = opcoes.chave ?? T;
    const win = opcoes.windows ?? new Uint8Array(bytesFixos(80_000, 101));
    const lin = opcoes.linux ?? new Uint8Array(bytesFixos(70_000, 102));
    const winMap = await bytesDoBlockmap(win);
    const linMap = await bytesDoBlockmap(lin);
    const listaArqs = [
      { papel: 'windows', nome: 'Ekfrase-Setup.exe', tamanho: win.length, sha256: shaHex(win) },
      ...(opcoes.semBlockmap ? [] : [{ papel: 'windows.blockmap', nome: 'Ekfrase-Setup.exe.blockmap', tamanho: winMap.length, sha256: shaHex(winMap) }]),
      { papel: 'linux', nome: 'Ekfrase.AppImage', tamanho: lin.length, sha256: shaHex(lin) },
      ...(opcoes.semBlockmap ? [] : [{ papel: 'linux.blockmap', nome: 'Ekfrase.AppImage.blockmap', tamanho: linMap.length, sha256: shaHex(linMap) }]),
    ];
    const manTexto = JSON.stringify({ app: APP_PROGRAMA, versao, canal: 'estavel', arquivos: listaArqs });
    const manBytes = utf8(manTexto);
    const manNome = nomeDoManifesto(APP_PROGRAMA, versao);
    const winServido = opcoes.adulterarBinario ? (() => { const c = win.slice(); c[100]! ^= 0xff; return c; })() : win;
    const mapServido = opcoes.adulterarBlockmap ? (() => { const c = winMap.slice(); c[c.length - 5]! ^= 0xff; return c; })() : winMap;
    arquivos.set(`/${tag}/Ekfrase-Setup.exe`, winServido);
    arquivos.set(`/${tag}/Ekfrase.AppImage`, lin);
    if (!opcoes.semBlockmap) {
      arquivos.set(`/${tag}/Ekfrase-Setup.exe.blockmap`, mapServido);
      arquivos.set(`/${tag}/Ekfrase.AppImage.blockmap`, linMap);
    }
    arquivos.set(`/${tag}/${manNome}`, manBytes);
    arquivos.set(`/${tag}/${manNome}.minisig`, utf8(ch.assinar(manBytes, opcoes.comentario ?? `${NOME_PROGRAMA} ${versao} atualizacao`)));

    const c = utf8(JSON.stringify({ v: 1, emitido: '2026-12-22', apps: [] }));
    arquivos.set(`/${tag}/${CATALOGO}`, c);
    arquivos.set(`/${tag}/${LACRE}`, utf8(ch.assinar(c)));

    const nomes = [
      CATALOGO,
      LACRE,
      manNome,
      `${manNome}.minisig`,
      'Ekfrase-Setup.exe',
      'Ekfrase.AppImage',
      ...(opcoes.semBlockmap ? [] : ['Ekfrase-Setup.exe.blockmap', 'Ekfrase.AppImage.blockmap']),
    ];
    releases.unshift({
      tag_name: tag,
      draft: false,
      prerelease: false,
      assets: nomes.map((n) => ({ name: n, browser_download_url: `${base}/${tag}/${n}`, size: arquivos.get(`/${tag}/${n}`)!.length })),
    });
  }

  it('o nosso gerador de .blockmap bate byte a byte nos blocos com o do electron-builder 26', async () => {
    const dir = novaPasta('eb-compat');
    const temAppBuilder = existsSync(join(process.cwd(), 'sistema', 'motor', 'node_modules', 'app-builder-lib'));
    const amostra = bytesFixos(2_200_000, 201);
    const arq = join(dir, 'instalador.bin');
    writeFileSync(arq, amostra);
    const nosso = join(dir, 'nosso.blockmap');
    await gerarBlockmap(arq, nosso);
    const blocosNossos = lerBlockmap(readFileSync(nosso), amostra.length);
    expect(blocosNossos.reduce((s, b) => s + b.tamanho, 0)).toBe(amostra.length);
    if (temAppBuilder) {
      const req = createRequire(join(process.cwd(), 'sistema', 'motor', 'package.json'));
      const { buildBlockMap } = req('app-builder-lib/out/targets/blockmap/blockmap.js') as {
        buildBlockMap: (inFile: string, fmt: string, outFile: string) => Promise<unknown>;
      };
      const eb = join(dir, 'eb.blockmap');
      await buildBlockMap(arq, 'gzip', eb);
      expect(lerBlockmap(readFileSync(eb), amostra.length)).toEqual(blocosNossos);
    }
    // Recusa blockmap corrompido ou cuja soma não bate com o tamanho do manifesto
    expect(() => lerBlockmap(readFileSync(nosso), amostra.length + 1)).toThrow();
    expect(() => lerBlockmap(gzipSync(Buffer.from(JSON.stringify({ version: '1', files: [] }))), 10)).toThrow();
  });

  it('quando o Electron não mudou (mesmo com deslocamento de bytes), baixa só os poucos KB que mudaram', async () => {
    // 3,6 MB de "Electron" intacto + cabeçalho NSIS e código do Motor mudados com +1.357 bytes inseridos (desloca tudo!)
    const electronFixo = bytesFixos(3_600_000, 301);
    const cabecalhoAntigo = bytesFixos(24_000, 302);
    const asarAntigo = bytesFixos(30_000, 303);
    const rodapeAntigo = bytesFixos(12_000, 304);
    const instaladorAntigo = Buffer.concat([cabecalhoAntigo, electronFixo, asarAntigo, rodapeAntigo]);

    const cabecalhoNovo = bytesFixos(25_357, 305); // +1.357 bytes inseridos no começo!
    const asarNovo = bytesFixos(31_000, 306);
    const rodapeNovo = bytesFixos(12_200, 307);
    const instaladorNovo = Buffer.concat([cabecalhoNovo, electronFixo, asarNovo, rodapeNovo]);

    const dir = novaPasta('nsis-dif');
    const localAppData = join(dir, 'LocalAppData');
    mkdirSync(join(localAppData, PASTA_CACHE_NSIS), { recursive: true });
    writeFileSync(join(localAppData, PASTA_CACHE_NSIS, ARQUIVO_CACHE_NSIS), instaladorAntigo);
    const execDir = join(dir, 'Program Files', 'Ekfrase');
    mkdirSync(execDir, { recursive: true });
    writeFileSync(join(execDir, 'Uninstall Ekfrase.exe'), 'nsis');

    const prog = configurarProgramaDoMotor({
      versao: '0.1.3',
      plataforma: 'win32',
      empacotado: true,
      execPath: join(execDir, 'Ekfrase.exe'),
      resourcesPath: join(execDir, 'resources'),
      localAppData,
      ambiente: {},
    })!;
    expect(prog.jeito).toBe('nsis');

    const raiz = novaPasta('raiz-dif');
    const g = new Gerenciador(raiz, T.chave);
    await g.abrir();
    const a = new AtualizacoesDoMotor({
      raiz,
      gerenciador: g,
      programa: prog,
      chavesDoPrograma: () => [T.texto],
      buscar: (u, i) => fetch(u, i),
      api: base,
    });
    await a.abrir();

    await publicarPrograma('0.1.4', { windows: new Uint8Array(instaladorNovo) });
    await a.ciclo();

    const pronta = a.prontaDoPrograma();
    expect(pronta).not.toBeNull();
    expect(pronta!.versao).toBe('0.1.4');
    expect(pronta!.diferencial).toBe(true);
    expect(readFileSync(pronta!.arquivo)).toEqual(instaladorNovo);
    expect(haAvisoDeAtualizacao(a.estado())).toBe(true);

    // Dos ~3,67 MB do instalador novo, a rede só transferiu os blocos das pontas que mudaram (< 200 KB, < 6%)!
    const servidos = bytesServidosPorUrl.get('/motor-v0.1.4/Ekfrase-Setup.exe') ?? 0;
    expect(servidos).toBeGreaterThan(0);
    expect(servidos).toBeLessThan(200_000);
    expect(pronta!.baixados).toBe(servidos);

    // Se a pessoa escolheu "Só sair" no Windows, ao abrir o Motor 0.1.3 de novo (mesmo sem internet) a 0.1.4 já está pronta
    foraDoAr = true;
    const a2 = new AtualizacoesDoMotor({
      raiz,
      gerenciador: g,
      programa: prog,
      chavesDoPrograma: () => [T.texto],
      buscar: (u, i) => fetch(u, i),
      api: base,
    });
    await a2.abrir();
    expect(a2.estado().programa).toMatchObject({ versao: '0.1.3', situacao: 'pronta', nova: '0.1.4' });
  });

  it('quando uma parte do Electron mudou, baixa só os blocos da parte que mudou (e reaproveita o resto)', async () => {
    const parteA = bytesFixos(1_500_000, 401);
    const parteMudouAntiga = bytesFixos(500_000, 402);
    const parteC = bytesFixos(1_500_000, 403);
    const antigo = Buffer.concat([parteA, parteMudouAntiga, parteC]);
    const novo = Buffer.concat([parteA, bytesFixos(520_000, 404), parteC]);

    const dir = novaPasta('parcial');
    const baseArq = join(dir, 'base.exe');
    const alvoArq = join(dir, 'alvo.exe');
    const relato = join(dir, 'relato.txt');
    writeFileSync(baseArq, antigo);

    const prog = configurarProgramaDoMotor({
      versao: '0.1.3',
      plataforma: 'win32',
      empacotado: false,
      execPath: '',
      resourcesPath: '',
      localAppData: '',
      ambiente: {
        EKFRASE_MOTOR_PROGRAMA_VERSAO: '0.1.3',
        EKFRASE_MOTOR_PROGRAMA_BASE: baseArq,
        EKFRASE_MOTOR_PROGRAMA_ALVO: alvoArq,
        EKFRASE_MOTOR_PROGRAMA_RELATO: relato,
      },
    })!;

    const raiz = novaPasta('raiz-parcial');
    const g = new Gerenciador(raiz, T.chave);
    await g.abrir();
    const a = new AtualizacoesDoMotor({
      raiz,
      gerenciador: g,
      programa: prog,
      chavesDoPrograma: () => [T.texto],
      buscar: (u, i) => fetch(u, i),
      api: base,
    });
    await a.abrir();

    await publicarPrograma('0.2.0', { windows: new Uint8Array(novo) });
    // No modo "perguntar": procurar acha e acende o aviso, mas não baixa o instalador até mandar
    await a.usarModo('perguntar');
    await a.procurar();
    expect(a.estado().programa).toMatchObject({ situacao: 'disponivel', nova: '0.2.0' });
    expect(haAvisoDeAtualizacao(a.estado())).toBe(true);
    expect(bytesServidosPorUrl.get('/motor-v0.2.0/Ekfrase-Setup.exe') ?? 0).toBe(0);

    const r = await a.atualizarPrograma();
    expect(r.ok).toBe(true);
    const servidos = bytesServidosPorUrl.get('/motor-v0.2.0/Ekfrase-Setup.exe') ?? 0;
    // Só os ~520 KB do meio + bordas de bloco (< 700 KB de 3,52 MB!)
    expect(servidos).toBeGreaterThan(500_000);
    expect(servidos).toBeLessThan(700_000);
    expect(readFileSync(alvoArq)).toEqual(novo);
    expect(await prog.aplicar(a.prontaDoPrograma()!, true)).toBe('aplicou');
    expect(readFileSync(relato, 'utf8')).toContain('pronta 0.2.0 diferencial');
    expect(readFileSync(relato, 'utf8')).toContain('instalar 0.2.0 abrir=sim');
  });

  it('no Linux (AppImage), baixa só a diferença a partir do próprio $APPIMAGE e o troca no lugar', async () => {
    const nucleoFixo = bytesFixos(2_000_000, 501);
    const appImageAntigo = Buffer.concat([bytesFixos(18_000, 502), nucleoFixo, bytesFixos(15_000, 503)]);
    const appImageNovo = Buffer.concat([bytesFixos(18_500, 504), nucleoFixo, bytesFixos(16_000, 505)]);

    const dir = novaPasta('appimage');
    const caminhoAppImage = join(dir, 'Ekfrase.AppImage');
    writeFileSync(caminhoAppImage, appImageAntigo);

    const prog = configurarProgramaDoMotor({
      versao: '0.1.3',
      plataforma: 'linux',
      empacotado: true,
      execPath: caminhoAppImage,
      resourcesPath: dir,
      localAppData: '',
      ambiente: { APPIMAGE: caminhoAppImage },
    })!;
    expect(prog.jeito).toBe('appimage');

    const raiz = novaPasta('raiz-appimage');
    const g = new Gerenciador(raiz, T.chave);
    await g.abrir();
    const a = new AtualizacoesDoMotor({
      raiz,
      gerenciador: g,
      programa: prog,
      chavesDoPrograma: () => [T.texto],
      buscar: (u, i) => fetch(u, i),
      api: base,
    });
    await a.abrir();

    await publicarPrograma('0.1.4', { linux: new Uint8Array(appImageNovo) });
    await a.ciclo();

    expect(a.estado().programa).toMatchObject({ situacao: 'pronta', nova: '0.1.4', diferencial: true });
    const servidos = bytesServidosPorUrl.get('/motor-v0.1.4/Ekfrase.AppImage') ?? 0;
    expect(servidos).toBeGreaterThan(0);
    expect(servidos).toBeLessThan(200_000);
    expect(readFileSync(caminhoAppImage)).toEqual(appImageNovo);
    expect(await prog.aplicar(a.prontaDoPrograma()!, true)).toBe('ja-trocado');
    expect(statSync(caminhoAppImage).size).toBe(appImageNovo.length);
  });

  it('sem cópia local de base ou sem suporte a HTTP 206, cai para o download inteiro e confere o mesmo SHA-256', async () => {
    const novo = bytesFixos(180_000, 601);
    const dir = novaPasta('fallback');
    const baseArq = join(dir, 'base.exe');
    writeFileSync(baseArq, bytesFixos(180_000, 602));
    aceitarRange = false;

    const prog = configurarProgramaDoMotor({
      versao: '0.1.3',
      plataforma: 'win32',
      empacotado: false,
      execPath: '',
      resourcesPath: '',
      localAppData: '',
      ambiente: { EKFRASE_MOTOR_PROGRAMA_VERSAO: '0.1.3', EKFRASE_MOTOR_PROGRAMA_BASE: baseArq },
    })!;
    const raiz = novaPasta('raiz-fallback');
    const g = new Gerenciador(raiz, T.chave);
    await g.abrir();
    const a = new AtualizacoesDoMotor({
      raiz,
      gerenciador: g,
      programa: prog,
      chavesDoPrograma: () => [T.texto],
      buscar: (u, i) => fetch(u, i),
      api: base,
    });
    await a.abrir();
    await publicarPrograma('0.1.4', { windows: new Uint8Array(novo) });
    await a.ciclo();
    expect(a.prontaDoPrograma()).toMatchObject({ versao: '0.1.4', diferencial: false, tamanho: novo.length });
    expect(readFileSync(a.prontaDoPrograma()!.arquivo)).toEqual(novo);
  });

  it('recusa manifesto de outra chave (sem aviso), blockmap adulterado, bloco remoto adulterado e versão mais velha', async () => {
    const dir = novaPasta('seguranca');
    const baseArq = join(dir, 'base.exe');
    const miolo = bytesFixos(400_000, 701);
    writeFileSync(baseArq, Buffer.concat([bytesFixos(20_000, 702), miolo]));
    const novo = new Uint8Array(Buffer.concat([bytesFixos(22_000, 703), miolo]));

    const criar = async (chavesFn: () => readonly string[], guarda?: OpcoesGuarda) => {
      const raiz = novaPasta('raiz-seg');
      const prog = configurarProgramaDoMotor({
        versao: '0.1.3',
        plataforma: 'win32',
        empacotado: false,
        execPath: '',
        resourcesPath: '',
        localAppData: '',
        ambiente: { EKFRASE_MOTOR_PROGRAMA_VERSAO: '0.1.3', EKFRASE_MOTOR_PROGRAMA_BASE: baseArq },
      })!;
      const g = new Gerenciador(raiz, () => chavesFn().map((t) => lerChaveMinisign(t)!));
      await g.abrir();
      const a = new AtualizacoesDoMotor({
        raiz,
        gerenciador: g,
        programa: prog,
        chavesDoPrograma: chavesFn,
        ...(guarda ? { guarda } : {}),
        buscar: (u, i) => fetch(u, i),
        api: base,
      });
      await a.abrir();
      return a;
    };
    type OpcoesGuarda = NonNullable<ConstructorParameters<typeof AtualizacoesDoMotor>[0]['guarda']>;

    // 1. Nunca volta para versão menor ou igual
    await publicarPrograma('0.1.3', { windows: novo });
    const aMesma = await criar(() => [T.texto]);
    await aMesma.procurar();
    expect(aMesma.estado().programa?.situacao).toBe('em-dia');

    // 2. Assinado por outra chave sem aviso na cadeia -> recusado já na busca, zero bytes do instalador baixados
    releases = [];
    arquivos.clear();
    bytesServidosPorUrl.clear();
    await publicarPrograma('0.1.4', { windows: novo, chave: OUTRA });
    const aOutra = await criar(() => [T.texto]);
    await aOutra.procurar();
    expect(aOutra.estado().programa).toMatchObject({ situacao: 'erro', erro: 'lacre' });
    expect(bytesServidosPorUrl.get('/motor-v0.1.4/Ekfrase-Setup.exe') ?? 0).toBe(0);

    // 3. Com aviso de chave nova na cadeia -> passa a aceitar a chave anunciada
    const conhecidas = [T.texto];
    const guarda: OpcoesGuarda = {
      async doLancamento(l) {
        if (l.arquivos.some((x) => x.nome === 'ekfrase-chave-1.aviso.json') && !conhecidas.includes(OUTRA.texto)) {
          conhecidas.push(OUTRA.texto);
          return 1;
        }
        return 0;
      },
      chaves: () => conhecidas,
    };
    arquivos.set('/motor-v0.1.4/ekfrase-chave-1.aviso.json', utf8('{}'));
    (releases[0] as { assets: unknown[] }).assets.push({
      name: 'ekfrase-chave-1.aviso.json',
      browser_download_url: `${base}/motor-v0.1.4/ekfrase-chave-1.aviso.json`,
      size: 2,
    });
    const aCadeia = await criar(() => conhecidas, guarda);
    await aCadeia.ciclo();
    expect(aCadeia.prontaDoPrograma()?.versao).toBe('0.1.4');

    // 3b. Arquivo pronto adulterado no disco antes de aplicar -> aplicar recusa ('invalido') e invalidarPrograma limpa
    const pronta = aCadeia.prontaDoPrograma()!;
    writeFileSync(pronta.arquivo, Buffer.from('corrompido'));
    const progTeste = configurarProgramaDoMotor({
      versao: '0.1.3',
      plataforma: 'win32',
      empacotado: false,
      execPath: '',
      resourcesPath: '',
      localAppData: '',
      ambiente: { EKFRASE_MOTOR_PROGRAMA_VERSAO: '0.1.3' },
    })!;
    expect(await progTeste.aplicar(pronta, true)).toBe('invalido');
    aCadeia.invalidarPrograma();
    expect(aCadeia.prontaDoPrograma()).toBeNull();
    expect(aCadeia.estado().programa).toMatchObject({ situacao: 'erro', erro: 'lacre' });

    // 4. Blockmap adulterado no caminho -> SHA-256 não bate com o manifesto -> erro "lacre"
    releases = [];
    arquivos.clear();
    await publicarPrograma('0.1.5', { windows: novo, adulterarBlockmap: true });
    const aMapRuim = await criar(() => [T.texto]);
    await aMapRuim.procurar();
    expect(await aMapRuim.atualizarPrograma()).toEqual({ ok: false, motivo: 'lacre' });
    expect(aMapRuim.prontaDoPrograma()).toBeNull();

    // 5. Bloco remoto adulterado no caminho -> BLAKE2b do bloco não bate -> erro "lacre", nada pronto
    releases = [];
    arquivos.clear();
    await publicarPrograma('0.1.6', { windows: novo, adulterarBinario: true });
    const aBinRuim = await criar(() => [T.texto]);
    await aBinRuim.procurar();
    expect(await aBinRuim.atualizarPrograma()).toEqual({ ok: false, motivo: 'lacre' });
    expect(aBinRuim.prontaDoPrograma()).toBeNull();
  });
});
