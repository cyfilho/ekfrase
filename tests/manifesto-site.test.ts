// SPDX-License-Identifier: MPL-2.0
/**
 * XP: o manifesto do site, a assinatura minisign feita em JS e o `conferir-site` contra um site de mentira (um
 * servidor local). Pronto quando: um arquivo trocado faz o conferir-site acusar; um manifesto mexido não passa.
 */
import { generateKeyPairSync } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { assinarMinisign, conferirAssinatura, hashesDeBytes, lerChavePublica, lerChaveSecreta } from '../packages/atualizacoes/src/index.ts';
import { comentarioDoManifesto, conferirSite, relatorioOk } from '../scripts/conferir-site.ts';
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
