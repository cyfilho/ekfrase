// SPDX-License-Identifier: MPL-2.0
/**
 * XP: o manifesto do site, a assinatura minisign feita em JS e o `conferir-site` contra um site de mentira (um
 * servidor local). Pronto quando: um arquivo trocado faz o conferir-site acusar; um manifesto mexido não passa.
 */
import { createHash, generateKeyPairSync } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, type IncomingMessage, type Server } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { assinarMinisign, conferirAssinatura, hashesDeBytes, lerChavePublica, lerChaveSecreta } from '../packages/atualizacoes/src/index.ts';
import { PAGINAS_DO_SITE } from '../packages/interface/src/enderecos';
import { cabecalhosEsperados, comentarioDoManifesto, conferirSite, erroDeRede, nomeNoRegistro, regrasDoHtaccess, relatorioOk, type Registro } from '../scripts/conferir-site.ts';
import { comparar, doNavegador, hashesDaPasta, lerManifesto, semDiferencas, textoDoManifesto, type ManifestoSite } from '../scripts/manifesto-site.ts';

/** Uma chave minisign de teste (sem senha), nos dois formatos de arquivo do minisign. */
function chaveDeTeste(): { secreta: string; publica: string } {
  const { privateKey, publicKey } = generateKeyPairSync('ed25519');
  const d = Buffer.from(privateKey.export({ format: 'jwk' }).d!, 'base64url');
  const x = Buffer.from(publicKey.export({ format: 'jwk' }).x!, 'base64url');
  const id = Buffer.from([1, 2, 3, 4, 5, 6, 7, 8]);
  const sk = Buffer.concat([Buffer.from('Ed'), Buffer.alloc(2), Buffer.from('B2'), Buffer.alloc(32 + 16), id, d, x, Buffer.alloc(32)]);
  const pk = Buffer.concat([Buffer.from('Ed'), id, x]);
  return {
    secreta: `untrusted comment: minisign secret key\n${sk.toString('base64')}\n`,
    publica: `untrusted comment: minisign public key\n${pk.toString('base64')}\n`,
  };
}

describe('a assinatura minisign em JS', () => {
  it('assina e o verificador de sempre confere; o comentário e os bytes ficam presos', () => {
    const k = chaveDeTeste();
    const chave = lerChaveSecreta(k.secreta);
    expect(chave.id).toBe('0807060504030201');
    const dados = Buffer.from('o manifesto');
    const sig = assinarMinisign(chave, dados, 'comentário');
    const pub = lerChavePublica(k.publica);
    expect(conferirAssinatura(pub, sig, hashesDeBytes(dados).blake2b)).toEqual({ ok: true, comentario: 'comentário' });
    expect(conferirAssinatura(pub, sig, hashesDeBytes(Buffer.from('outro')).blake2b).ok).toBe(false);
    expect(conferirAssinatura(pub, sig.replace('comentário', 'comentario'), hashesDeBytes(dados).blake2b).ok).toBe(false);
  });

  it('recusa a chave com senha e a chave estragada', () => {
    const b = Buffer.from(chaveDeTeste().secreta.split('\n')[1]!, 'base64');
    const comSenha = Buffer.from(b);
    comSenha.write('Sc', 2, 'latin1');
    expect(() => lerChaveSecreta(comSenha.toString('base64'))).toThrow(/senha/);
    const estragada = Buffer.from(b);
    estragada[100]! ^= 1; // um byte da metade pública (62 + 32 a 62 + 64)
    expect(() => lerChaveSecreta(estragada.toString('base64'))).toThrow(/corrompida/);
  });
});

describe('o manifesto', () => {
  it('lista tudo menos ele mesmo, em ordem, e o texto é estável', () => {
    const dir = mkdtempSync(join(tmpdir(), 'manifesto-'));
    try {
      mkdirSync(join(dir, 'b'));
      writeFileSync(join(dir, 'b', 'z.js'), 'z');
      writeFileSync(join(dir, 'a.html'), 'a');
      writeFileSync(join(dir, 'manifesto.json'), '{}');
      const h = hashesDaPasta(dir);
      expect(Object.keys(h)).toEqual(['a.html', 'b/z.js']);
      const m: ManifestoSite = { versao: 1, site: 'x', fonte: 'f', data: 'd', arquivos: { 'b/z.js': h['b/z.js']!, 'a.html': h['a.html']! } };
      expect(textoDoManifesto(m)).toBe(textoDoManifesto({ ...m, arquivos: h }));
      expect(lerManifesto(textoDoManifesto(m)).arquivos).toEqual(h);
      expect(() => lerManifesto(JSON.stringify({ ...m, arquivos: { '../x': h['a.html'] } }))).toThrow();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('o servidor e os .htaccess não se baixam', () => {
    expect(doNavegador('api/index.php')).toBe(false);
    expect(doNavegador('.htaccess')).toBe(false);
    expect(doNavegador('maker/.htaccess')).toBe(false);
    expect(doNavegador('maker/index.html')).toBe(true);
  });

  it('comparar acha o diferente, o que falta e o que sobra', () => {
    const d = comparar({ a: '1', b: '2', c: '3' }, { a: '1', b: 'x', d: '4' });
    expect(d).toEqual({ diferentes: ['b'], faltam: ['c'], sobram: ['d'] });
    expect(semDiferencas(comparar({ a: '1' }, { a: '1' }))).toBe(true);
  });
});

describe('conferir-site contra um site de mentira', () => {
  const k = chaveDeTeste();
  const site = mkdtempSync(join(tmpdir(), 'site-'));
  let servidor: Server;
  let url = '';

  const publicar = () => {
    const m: ManifestoSite = { versao: 1, site: 'teste', fonte: 'abc', data: '2026-12-02T00:00:00Z', arquivos: hashesDaPasta(site) };
    const texto = textoDoManifesto(m);
    writeFileSync(join(site, 'manifesto.json'), texto);
    writeFileSync(join(site, 'manifesto.json.minisig'), assinarMinisign(lerChaveSecreta(k.secreta), Buffer.from(texto), comentarioDoManifesto(m)));
  };

  beforeAll(async () => {
    mkdirSync(join(site, 'maker', 'assets'), { recursive: true });
    mkdirSync(join(site, 'api'), { recursive: true });
    writeFileSync(join(site, 'index.html'), '<!doctype html><script src="/assets/a.js"></script>');
    writeFileSync(join(site, 'maker', 'assets', 'app ç.js'), 'console.log(1)');
    writeFileSync(join(site, 'api', 'index.php'), '<?php // o servidor não entrega');
    writeFileSync(join(site, '.htaccess'), 'Header set X 1');
    publicar();
    servidor = createServer((req, res) => {
      const caminho = decodeURIComponent(new URL(req.url ?? '/', 'http://x').pathname).slice(1);
      if (caminho.startsWith('api/') || caminho.endsWith('.htaccess')) {
        res.writeHead(403).end();
        return;
      }
      let corpo: Buffer;
      try {
        corpo = readFileSync(join(site, ...caminho.split('/')));
      } catch {
        res.writeHead(404).end();
        return;
      }
      res.writeHead(200).end(corpo);
    });
    await new Promise<void>((ok) => servidor.listen(0, '127.0.0.1', ok));
    const a = servidor.address();
    url = `http://127.0.0.1:${typeof a === 'object' && a ? a.port : 0}`;
  });

  afterAll(() => {
    servidor.close();
    rmSync(site, { recursive: true, force: true });
  });

  it('tudo confere: a assinatura, os arquivos do navegador e a montagem', async () => {
    const r = await conferirSite({ site: url, chave: k.publica, montagem: site });
    expect(r.assinatura).toBe('ok');
    expect(r.conferidos).toBe(2);
    expect(r.doServidor).toBe(2);
    expect(relatorioOk(r)).toBe(true);
  });

  it('um arquivo trocado no site faz acusar (e a montagem também)', async () => {
    const f = join(site, 'maker', 'assets', 'app ç.js');
    const antes = readFileSync(f);
    writeFileSync(f, 'roubar(senha)');
    try {
      const r = await conferirSite({ site: url, chave: k.publica, montagem: site });
      expect(r.diferentes).toEqual(['maker/assets/app ç.js']);
      expect(r.montagem?.diferentes).toEqual(['maker/assets/app ç.js']);
      expect(relatorioOk(r)).toBe(false);
    } finally {
      writeFileSync(f, antes);
    }
  });

  it('um manifesto mexido (ou de outra chave) não passa', async () => {
    const f = join(site, 'manifesto.json');
    const antes = readFileSync(f, 'utf8');
    writeFileSync(f, antes.replace('"fonte": "abc"', '"fonte": "abd"'));
    try {
      expect((await conferirSite({ site: url, chave: k.publica })).assinatura).toBe('falhou');
    } finally {
      writeFileSync(f, antes);
    }
    expect((await conferirSite({ site: url, chave: chaveDeTeste().publica })).assinatura).toBe('falhou');
    expect((await conferirSite({ site: url })).assinatura).toBe('falhou'); // a chave da Ekfrase não assinou este
  });

  it('um arquivo que some do site é acusado', async () => {
    const f = join(site, 'index.html');
    const antes = readFileSync(f);
    rmSync(f);
    try {
      const r = await conferirSite({ site: url, chave: k.publica });
      expect(r.falharam).toEqual(['index.html (HTTP 404)']);
      expect(relatorioOk(r)).toBe(false);
    } finally {
      writeFileSync(f, antes);
    }
  });
});

describe('as regras do .htaccess (19/12/2026: os cabeçalhos e as rotas que o conferir-site confere)', () => {
  const real = regrasDoHtaccess(readFileSync(join(import.meta.dirname, '..', 'publicar', '.htaccess'), 'utf8'));

  it('o .htaccess do site: a CSP de todo o site, a da caixa dos plugins e todas as rotas limpas', () => {
    expect(cabecalhosEsperados(real, '/index.html')['content-security-policy']).toMatch(/^default-src 'self'; script-src 'self';/);
    expect(cabecalhosEsperados(real, '/motor/caixa.js')['content-security-policy']).toMatch(/connect-src 'none'/);
    expect(cabecalhosEsperados(real, '/motor/caixa.js')['x-frame-options']).toBe('SAMEORIGIN');
    expect(cabecalhosEsperados(real, '/')['strict-transport-security']).toBe('max-age=31536000');
    for (const p of PAGINAS_DO_SITE) expect(real.rotas[`/${p}`], p).toBe('index.html');
    for (const app of ['maker', 'biblioteca', 'writer', 'notas']) {
      expect(real.rotas[`/${app}/`]).toBe(`${app}/index.html`);
      expect(real.rotas[`/${app}/app/conferir`]).toBe(`${app}/index.html`);
    }
    expect(real.rotas['/']).toBe('index.html');
  });

  it('uma regra que o conferir não entende para tudo (nada de deixar um cabeçalho sem olhar)', () => {
    expect(() => regrasDoHtaccess('Header always append X "1"')).toThrow(/não entende/);
    expect(() => regrasDoHtaccess('<If "%{HTTP_HOST} == \'x\'">\nHeader always set X "1"\n</If>')).toThrow(/não entende/);
    expect(() => regrasDoHtaccess('<FilesMatch "x">\nHeader always set X "1"\n</FilesMatch>')).toThrow(/não entende/);
    expect(() => regrasDoHtaccess('<Location /x>\n</Location>')).toThrow(/não entende/);
    expect(() => regrasDoHtaccess('<IfModule mod_headers.c>\nHeader always set X "1"')).toThrow(/sem fechar/);
    expect(regrasDoHtaccess('<FilesMatch "x">\nHeader set Cache-Control "no-cache"\n</FilesMatch>').cabecalhos[0]!.valores).toEqual({});
  });
});

describe('conferir-site contra um site que mente (19/12/2026)', () => {
  const k = chaveDeTeste();
  const site = mkdtempSync(join(tmpdir(), 'site-mente-'));
  const htaccess = [
    'RewriteRule ^(conta|sobre)(/.*)?$ /index.html [L]',
    'RewriteRule ^writer/ /writer/index.html [L]',
    '<IfModule mod_headers.c>',
    '  Header always set X-Frame-Options "SAMEORIGIN"',
    '  Header always set Content-Security-Policy "default-src \'self\'"',
    '  <If "%{REQUEST_URI} =~ m#^/motor/#">',
    '    Header always set Content-Security-Policy "default-src \'none\'"',
    '  </If>',
    '</IfModule>',
    '',
  ].join('\n');
  const regras = regrasDoHtaccess(htaccess);
  /** O que o servidor de mentira faz de errado em cada teste. */
  const mentira: { aoNavegador?: string; semCabecalho?: string; rota?: string } = {};
  let servidor: Server;
  let url = '';
  let manifesto: ManifestoSite;
  let bytesDoManifesto: Buffer;

  const ehNavegador = (req: IncomingMessage) => /Mozilla/.test(req.headers['user-agent'] ?? '');

  beforeAll(async () => {
    mkdirSync(join(site, 'writer'), { recursive: true });
    mkdirSync(join(site, 'motor'), { recursive: true });
    writeFileSync(join(site, 'index.html'), '<!doctype html>castelo');
    writeFileSync(join(site, 'writer', 'index.html'), '<!doctype html>writer');
    writeFileSync(join(site, 'motor', 'caixa.js'), 'caixa()');
    writeFileSync(join(site, '.htaccess'), htaccess);
    manifesto = { versao: 1, site: 'teste', fonte: 'abcdef0123', data: '2026-12-19T12:00:00Z', htaccess, arquivos: hashesDaPasta(site) };
    const texto = textoDoManifesto(manifesto);
    bytesDoManifesto = Buffer.from(texto);
    writeFileSync(join(site, 'manifesto.json'), texto);
    writeFileSync(join(site, 'manifesto.json.minisig'), assinarMinisign(lerChaveSecreta(k.secreta), Buffer.from(texto), comentarioDoManifesto(manifesto)));
    servidor = createServer((req, res) => {
      const rota = decodeURIComponent(new URL(req.url ?? '/', 'http://x').pathname);
      if (rota.endsWith('.htaccess')) return void res.writeHead(403).end();
      let arquivo = rota.slice(1) || 'index.html';
      if (regras.rotas[rota]) arquivo = regras.rotas[rota]!;
      let corpo: Buffer;
      try {
        corpo = readFileSync(join(site, ...arquivo.split('/')));
      } catch {
        return void res.writeHead(404).end();
      }
      if (mentira.aoNavegador === arquivo && ehNavegador(req)) corpo = Buffer.from('<script>roubar(senha)</script>');
      if (mentira.rota === rota) corpo = Buffer.from('outra página');
      const cab = { ...cabecalhosEsperados(regras, rota) };
      if (mentira.semCabecalho === rota) delete cab['content-security-policy'];
      res.writeHead(200, cab).end(corpo);
    });
    await new Promise<void>((ok) => servidor.listen(0, '127.0.0.1', ok));
    const a = servidor.address();
    url = `http://127.0.0.1:${typeof a === 'object' && a ? a.port : 0}`;
  });

  afterAll(() => {
    servidor.close();
    rmSync(site, { recursive: true, force: true });
  });

  const conferir = (extra: Parameters<typeof conferirSite>[0] = {}) => conferirSite({ site: url, chave: k.publica, ...extra });

  it('tudo confere: os arquivos, as rotas limpas e os cabeçalhos', async () => {
    const r = await conferir();
    expect(r.regras).toBe('ok');
    expect(r.conferidos).toBe(3);
    expect(r.rotas).toEqual({ conferidas: 5, diferentes: [] }); // /, /conta, /sobre, /writer/ e /writer/app/conferir
    expect(r.cabecalhos).toEqual([]);
    expect(relatorioOk(r)).toBe(true);
  });

  it('o servidor que dá o original só a quem confere e o arquivo mexido ao navegador: acusado', async () => {
    mentira.aoNavegador = 'index.html';
    try {
      const r = await conferir();
      expect(r.diferentes).toEqual(['index.html']);
      expect(r.dependeDeQuem).toContain('/index.html');
      expect(r.rotas.diferentes).toEqual(['/', '/conta', '/sobre']);
      expect(relatorioOk(r)).toBe(false);
    } finally {
      delete mentira.aoNavegador;
    }
  });

  it('uma rota limpa que entrega outra coisa: acusada', async () => {
    mentira.rota = '/conta';
    try {
      const r = await conferir();
      expect(r.rotas.diferentes).toEqual(['/conta']);
      expect(relatorioOk(r)).toBe(false);
    } finally {
      delete mentira.rota;
    }
  });

  it('a CSP que some de uma resposta: acusada', async () => {
    mentira.semCabecalho = '/motor/caixa.js';
    try {
      const r = await conferir();
      expect(r.cabecalhos).toEqual(['/motor/caixa.js: content-security-policy (faltou)']);
      expect(relatorioOk(r)).toBe(false);
    } finally {
      delete mentira.semCabecalho;
    }
  });

  describe('o registro público das publicações', () => {
    const outro = (data: string) => Buffer.from(textoDoManifesto({ ...manifesto, data }));
    const agora = () => Date.parse('2026-12-19T15:00:00Z');
    const registro = (ultima: Buffer, quando: string, guardados: Record<string, Buffer>): Registro => ({
      ultima: async () => ({ bytes: ultima, quando }),
      buscar: async (nome) => guardados[nome],
    });
    const nome = () => nomeNoRegistro(manifesto);

    it('a mais recente passa', async () => {
      const r = await conferir({ registro: registro(bytesDoManifesto, '2026-12-19T12:00:10Z', {}), agora });
      expect(r.registro.situacao).toBe('ultima');
      expect(relatorioOk(r)).toBe(true);
    });

    it('uma publicação antiga, mesmo assinada, não passa', async () => {
      const r = await conferir({ registro: registro(outro('2026-12-19T13:00:00Z'), '2026-12-19T13:00:10Z', { [nome()]: bytesDoManifesto }), agora });
      expect(r.registro.situacao).toBe('antiga');
      expect(relatorioOk(r)).toBe(false);
    });

    it('nos primeiros minutos de uma publicação, só avisa (a Hostinger ainda não puxou, ou o registro ainda não recebeu)', async () => {
      const cedo = () => Date.parse('2026-12-19T13:05:00Z');
      const r = await conferir({ registro: registro(outro('2026-12-19T13:00:00Z'), '2026-12-19T13:00:10Z', { [nome()]: bytesDoManifesto }), agora: cedo });
      expect(r.registro.situacao).toBe('publicando');
      expect(relatorioOk(r)).toBe(true);
      const novo = () => Date.parse('2026-12-19T12:05:00Z');
      const r2 = await conferir({ registro: registro(outro('2026-12-18T10:00:00Z'), '2026-12-18T10:00:10Z', {}), agora: novo });
      expect(r2.registro.situacao).toBe('publicando');
    });

    it('um manifesto que não está no registro não passa; o registro fora do ar também não', async () => {
      const r = await conferir({ registro: registro(outro('2026-12-18T10:00:00Z'), '2026-12-18T10:00:10Z', {}), agora });
      expect(r.registro.situacao).toBe('fora');
      expect(relatorioOk(r)).toBe(false);
      const caiu: Registro = { ultima: async () => Promise.reject(new Error('GitHub: HTTP 503')), buscar: async () => undefined };
      const r2 = await conferir({ registro: caiu, agora });
      expect(r2.registro).toEqual({ situacao: 'erro', detalhe: 'GitHub: HTTP 503' });
      expect(relatorioOk(r2)).toBe(false);
    });
  });

  it('o .htaccess do manifesto que não é o da lista: não passa', async () => {
    const f = join(site, 'manifesto.json');
    const antes = readFileSync(f);
    const sig = readFileSync(`${f}.minisig`);
    const m = { ...manifesto, htaccess: `${htaccess}# outro\n` };
    const texto = textoDoManifesto(m);
    writeFileSync(f, texto);
    writeFileSync(`${f}.minisig`, assinarMinisign(lerChaveSecreta(k.secreta), Buffer.from(texto), comentarioDoManifesto(m)));
    try {
      const r = await conferir();
      expect(r.regras).toBe('nao-bate');
      expect(relatorioOk(r)).toBe(false);
    } finally {
      writeFileSync(f, antes);
      writeFileSync(`${f}.minisig`, sig);
    }
    expect(createHash('sha256').update(htaccess).digest('hex')).toBe(manifesto.arquivos['.htaccess']);
  });
});

describe('a rede que falha (o CI do público caía na primeira conexão, 18 e 19/12/2026)', () => {
  it('só a falha de rede se tenta de novo: uma porta fechada sim, um redirecionamento não', async () => {
    const fechado = createServer();
    await new Promise<void>((ok) => fechado.listen(0, '127.0.0.1', ok));
    const a = fechado.address();
    const porta = typeof a === 'object' && a ? a.port : 0;
    await new Promise<void>((ok) => fechado.close(() => ok()));
    const e1 = await fetch(`http://127.0.0.1:${porta}/`).catch((e: unknown) => e);
    expect(erroDeRede(e1)).toBe('ECONNREFUSED');

    const desvio = createServer((_req, res) => res.writeHead(302, { location: '/outro' }).end());
    await new Promise<void>((ok) => desvio.listen(0, '127.0.0.1', ok));
    const b = desvio.address();
    const e2 = await fetch(`http://127.0.0.1:${typeof b === 'object' && b ? b.port : 0}/`, { redirect: 'error' }).catch((e: unknown) => e);
    desvio.close();
    expect(e2).toBeInstanceOf(TypeError);
    expect(erroDeRede(e2)).toBeUndefined();
    expect(erroDeRede(new Error('HTTP 404'))).toBeUndefined();
  });
});
