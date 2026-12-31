// SPDX-License-Identifier: MPL-2.0

/**
 * AS ATUALIZAÇÕES (DEC-P072, docs/ATUALIZACOES.md): o pacote `@ekfrase/atualizacoes` (a ordem das versões, o canal, os
 * Releases, o manifesto e o lacre dele) e o Writer OS se atualizando (`atualizacoes-os.ts`) contra um "GitHub" local e
 * o sistema simulado: procurar → baixar → conferir → aplicar na cópia de reserva; o modo perguntar; o arquivo trocado no
 * caminho; a versão que não ligou não volta; sem a partição de dados. O `ekfrase-atualizar.sh` e o GRUB de verdade são
 * conferidos no QEMU (`tests/writer-os/qemu.py`, teste_atualizar e teste_voltar).
 */
import { aindaConfere, API_DA_MIDIA, Atualizador, baixarArquivo, buscarDaMidia, canalAceita, compararVersoes, conferirManifesto, ErroManifesto, GuardaDeChaves, lancamentos, lancamentosDaMidia, lerManifesto, levarParaAMidia, limparVelho, maisNova, midiasComAtualizacoes, nomeDoManifesto, nomeDoManifestoApp, proximaBusca, tirarDaMidia, trocarNoLugar, type Buscar } from '@ekfrase/atualizacoes';
import { execFileSync } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { lerEstadoBoot, lerLinhaAplicar, SistemaSimulado } from '../sistema/writer-os/casca/src/motor/sistema.ts';
import { AtualizacoesOS } from '../sistema/writer-os/casca/src/writer/atualizacoes-os.ts';
import { lerPassagem, lugarDaPagina } from '../sistema/writer-os/casca/src/writer/passagem.ts';
import { assinadorTeste } from './gravador/imagem-teste.ts';

const sha = (b: Buffer) => createHash('sha256').update(b).digest('hex');

describe('as versões e o canal', () => {
  it('a estável vence as de teste dela; as de teste andam pelo número', () => {
    const ordem = ['0.1.4', '0.2.0-teste.1', '0.2.0-teste.2', '0.2.0-teste.10', '0.2.0', '0.2.1', '0.10.0'];
    for (let i = 1; i < ordem.length; i++) expect(maisNova(ordem[i]!, ordem[i - 1]!), `${ordem[i]} > ${ordem[i - 1]}`).toBe(true);
    expect(compararVersoes('0.2.0', '0.2.0')).toBe(0);
    expect(maisNova('1.0.0', 'lixo')).toBe(true);
    expect(maisNova('lixo', '0.0.1')).toBe(false);
  });

  it('o canal estável só vê estáveis; o de teste vê as duas', () => {
    expect(canalAceita('estavel', '0.2.0')).toBe(true);
    expect(canalAceita('estavel', '0.2.1-teste.1')).toBe(false);
    expect(canalAceita('teste', '0.2.1-teste.1')).toBe(true);
    expect(canalAceita('teste', '0.2.1')).toBe(true);
  });

  it('sem internet tenta de novo mais cedo, e cada vez mais devagar, até o intervalo de sempre', () => {
    expect(proximaBusca(0)).toBe(6 * 3600_000);
    expect(proximaBusca(1)).toBe(60_000);
    expect(proximaBusca(3)).toBe(240_000);
    expect(proximaBusca(20)).toBe(30 * 60_000);
  });
});

describe('o manifesto e o lacre dele', () => {
  const ass = assinadorTeste();
  const outra = assinadorTeste();
  const m = { app: 'ekfrase-writer-os', versao: '0.2.1', canal: 'estavel', arquivos: [{ papel: 'squashfs', nome: 'ekfrase-writer-os-0.2.1.squashfs', tamanho: 10, sha256: 'a'.repeat(64) }] };
  const texto = JSON.stringify(m);
  const o = { chaves: [ass.chave], app: 'ekfrase-writer-os', nome: 'Ekfrase Writer OS', versao: '0.2.1' };

  it('confere com a chave e o comentário certos', () => {
    expect(conferirManifesto(texto, ass.assinar(Buffer.from(texto), 'Ekfrase Writer OS 0.2.1 atualizacao'), o)).toMatchObject({ versao: '0.2.1', arquivos: [{ papel: 'squashfs' }] });
    // a segunda chave da lista também vale (a de teste, na imagem de teste)
    expect(conferirManifesto(texto, ass.assinar(Buffer.from(texto), 'Ekfrase Writer OS 0.2.1 atualizacao'), { ...o, chaves: [outra.chave, ass.chave] }).versao).toBe('0.2.1');
  });

  it('recusa outra chave, o texto mudado, o lacre de outra versão ou de outro app', () => {
    const motivo = (f: () => unknown) => {
      try {
        f();
      } catch (e) {
        return e instanceof ErroManifesto ? e.motivo : String(e);
      }
      return 'aceitou';
    };
    expect(motivo(() => conferirManifesto(texto, outra.assinar(Buffer.from(texto), 'Ekfrase Writer OS 0.2.1 atualizacao'), o))).toBe('lacre');
    expect(motivo(() => conferirManifesto(`${texto} `, ass.assinar(Buffer.from(texto), 'Ekfrase Writer OS 0.2.1 atualizacao'), o))).toBe('lacre');
    // um lacre antigo e válido não serve para outra versão
    expect(motivo(() => conferirManifesto(texto, ass.assinar(Buffer.from(texto), 'Ekfrase Writer OS 0.2.0 atualizacao'), o))).toBe('outra-versao');
    expect(motivo(() => conferirManifesto(texto, ass.assinar(Buffer.from(texto), 'Ekfrase Writer OS 0.2.1'), o))).toBe('outra-versao');
    const deOutro = JSON.stringify({ ...m, app: 'ekfrase-writer' });
    expect(motivo(() => conferirManifesto(deOutro, ass.assinar(Buffer.from(deOutro), 'Ekfrase Writer OS 0.2.1 atualizacao'), o))).toBe('outro-app');
  });

  it('recusa o que foge do formato (nome com barra, sha curto, papel repetido)', () => {
    const com = (a: object) => JSON.stringify({ ...m, arquivos: [{ ...m.arquivos[0], ...a }] });
    expect(() => lerManifesto(com({ nome: '../etc/passwd' }))).toThrow('formato');
    expect(() => lerManifesto(com({ nome: '.oculto' }))).toThrow('formato');
    expect(() => lerManifesto(com({ sha256: 'abc' }))).toThrow('formato');
    expect(() => lerManifesto(com({ tamanho: -1 }))).toThrow('formato');
    expect(() => lerManifesto(JSON.stringify({ ...m, arquivos: [m.arquivos[0], m.arquivos[0]] }))).toThrow('formato');
    expect(() => lerManifesto(JSON.stringify({ ...m, versao: '0.2' }))).toThrow('formato');
    expect(nomeDoManifesto('ekfrase-writer-os', '0.2.1')).toBe('ekfrase-writer-os-0.2.1.atualizacao.json');
  });
});

describe('o download que fica mudo no meio', () => {
  it('a conexão parada cai depois do silêncio e o resto vem pela retomada (Range)', async () => {
    const conteudo = randomBytes(400_000);
    let pedidos = 0;
    const servidor = createServer((q, r) => {
      pedidos++;
      const m = /bytes=(\d+)-/.exec(q.headers.range ?? '');
      const inicio = m ? Number(m[1]) : 0;
      r.writeHead(m ? 206 : 200, { 'content-length': conteudo.length - inicio });
      // a primeira vez: metade, e a conexão fica aberta sem mandar mais nada
      if (pedidos === 1) r.write(conteudo.subarray(0, 150_000));
      else r.end(conteudo.subarray(inicio));
    });
    await new Promise<void>((ok) => servidor.listen(0, '127.0.0.1', ok));
    const ad = servidor.address();
    const pasta = mkdtempSync(join(tmpdir(), 'ekfrase-mudo-'));
    try {
      const destino = join(pasta, 'arquivo.bin');
      const tentativas: [number, number, string][] = [];
      const passos = new Set<string>();
      // gravarACada: o que veio desce ao disco aos pedaços (U2, parte 3), e o arquivo continua inteiro
      await baixarArquivo((u, i) => fetch(u, i), `http://127.0.0.1:${typeof ad === 'object' && ad ? ad.port : 0}/a`, destino, {
        tamanho: conteudo.length,
        // 1,5 s: com 300 ms, o Windows do GitHub calava antes do 1º pedaço chegar e a 2ª tentativa contava 0 bytes
        parado: 1500,
        gravarACada: 64 * 1024,
        aoTentarDeNovo: (n, feito, motivo) => tentativas.push([n, feito, motivo]),
        aoPasso: (p) => passos.add(p),
      });
      expect(pedidos).toBe(2);
      expect(sha(readFileSync(destino))).toBe(sha(conteudo));
      // a 2ª tentativa foi contada: com quanto já tinha vindo e o porquê (o silêncio)
      expect(tentativas).toEqual([[2, 150_000, 'silencio']]);
      // os passos que a vigia do Writer OS conta quando o download para
      expect([...passos].sort()).toEqual(['datasync', 'esperar', 'fechar', 'gravar', 'ler', 'nome', 'pedir', 'sync']);
    } finally {
      servidor.closeAllConnections();
      servidor.close();
      rmSync(pasta, { recursive: true, force: true });
    }
    // 20 s: o datasync a cada 64 KB é lento no disco do Windows do GitHub (o teste estourou os 5 s no PR #31 do público)
  }, 20_000);

  it('gravar devagar no disco não é silêncio da rede (a conexão não cai)', async () => {
    const conteudo = randomBytes(300_000);
    let pedidos = 0;
    const servidor = createServer((_q, r) => {
      pedidos++;
      r.writeHead(200, { 'content-length': conteudo.length });
      r.end(conteudo);
    });
    await new Promise<void>((ok) => servidor.listen(0, '127.0.0.1', ok));
    const ad = servidor.address();
    const pasta = mkdtempSync(join(tmpdir(), 'ekfrase-lento-'));
    try {
      const destino = join(pasta, 'arquivo.bin');
      const tentativas: unknown[] = [];
      let primeira = true;
      await baixarArquivo((u, i) => fetch(u, i), `http://127.0.0.1:${typeof ad === 'object' && ad ? ad.port : 0}/a`, destino, {
        tamanho: conteudo.length,
        parado: 300,
        aoTentarDeNovo: (...a) => tentativas.push(a),
        // o disco lento: a primeira gravação leva 400 ms, mais que o silêncio permitido (como o PR #32 do público viu)
        aoPasso: (p) => {
          if (p !== 'gravar' || !primeira) return;
          primeira = false;
          const ate = Date.now() + 400;
          while (Date.now() < ate);
        },
      });
      expect(tentativas).toEqual([]);
      expect(pedidos).toBe(1);
      expect(sha(readFileSync(destino))).toBe(sha(conteudo));
    } finally {
      servidor.closeAllConnections();
      servidor.close();
      rmSync(pasta, { recursive: true, force: true });
    }
  }, 20_000);
});

describe('o que o ekfrase-atualizar.sh responde', () => {
  it('o estado das duas cópias', () => {
    const e = lerEstadoBoot(['lado\tlive-b\t0.2.1', 'atual\tlive', 'reserva\tlive\t0.2.0', 'novo\tlive-b\t0.2.1\t1', 'fim', ''].join('\n'));
    expect(e).toEqual({ lado: 'live-b', versao: '0.2.1', atual: 'live', reserva: { lado: 'live', versao: '0.2.0' }, novo: { lado: 'live-b', versao: '0.2.1', tentativas: 1 }, falhou: null });
    expect(lerEstadoBoot('lado\tlive\t0.2.0\nfalhou\tlive-b\t0.2.1\nfim\n')?.falhou).toEqual({ lado: 'live-b', versao: '0.2.1' });
    // sem o fim, a resposta não chegou inteira
    expect(lerEstadoBoot('lado\tlive\t0.2.0\n')).toBeNull();
    // um lado que não é nosso é ignorado
    expect(lerEstadoBoot('lado\t../x\t1\nfim\n')?.lado).toBe('live');
  });

  it('as linhas do aplicar', () => {
    expect(lerLinhaAplicar('passo\tcopiar\t10\t100')).toEqual({ passo: 'copiar', feito: 10, total: 100 });
    expect(lerLinhaAplicar('ok')).toEqual({ ok: true });
    expect(lerLinhaAplicar('erro\tlacre')).toEqual({ ok: false, erro: 'lacre' });
    expect(lerLinhaAplicar('erro\tqualquer-coisa')).toEqual({ ok: false, erro: 'falhou' });
    expect(lerLinhaAplicar('outra')).toBeNull();
  });
});

describe('o Writer OS se atualiza (atualizacoes-os.ts, sistema simulado, "GitHub" local)', { timeout: 20_000 }, () => {
  const ass = assinadorTeste();
  let servidor: Server;
  let base = '';
  /** O que o "GitHub" oferece agora: as versões e, se quiser, um arquivo trocado no caminho. */
  let oferta: { versao: string; prerelease?: boolean; trocar?: boolean }[] = [];
  const arquivos = new Map<string, Buffer>();
  const pastas: string[] = [];

  function publicar(versao: string, trocar = false): void {
    const conteudo: Record<string, Buffer> = { squashfs: randomBytes(300_000), vmlinuz: randomBytes(20_000), initrd: randomBytes(50_000), 'grub.cfg': Buffer.from(`# grub ${versao}\n`) };
    const lista = Object.entries(conteudo).map(([papel, b]) => ({ papel, nome: `ekfrase-writer-os-${versao}.${papel === 'initrd' ? 'initrd' : papel}`, tamanho: b.length, sha256: sha(b) }));
    const texto = JSON.stringify({ app: 'ekfrase-writer-os', versao, canal: versao.includes('-teste.') ? 'teste' : 'estavel', arquivos: lista });
    const nome = `ekfrase-writer-os-${versao}.atualizacao.json`;
    arquivos.set(nome, Buffer.from(texto));
    arquivos.set(`${nome}.minisig`, Buffer.from(ass.assinar(Buffer.from(texto), `Ekfrase Writer OS ${versao} atualizacao`)));
    for (const a of lista) arquivos.set(a.nome, trocar && a.papel === 'squashfs' ? randomBytes(a.tamanho) : conteudo[a.papel]!);
  }

  /** Só o app (U3): o pacote `app.asar` e o manifesto com a base, lacrado como "app" (ou, para o teste, como "atualizacao"). */
  function publicarApp(versao: string, o: { base?: string; lacre?: string } = {}): void {
    const asar = randomBytes(40_000);
    const nomeAsar = `ekfrase-writer-os-${versao}.app.bin`;
    const texto = JSON.stringify({ app: 'ekfrase-writer-os', versao, canal: 'estavel', base: o.base ?? 'a'.repeat(64), arquivos: [{ papel: 'app.asar', nome: nomeAsar, tamanho: asar.length, sha256: sha(asar) }] });
    const nome = `ekfrase-writer-os-${versao}.app.json`;
    arquivos.set(nome, Buffer.from(texto));
    arquivos.set(`${nome}.minisig`, Buffer.from(ass.assinar(Buffer.from(texto), o.lacre ?? `Ekfrase Writer OS ${versao} app`)));
    arquivos.set(nomeAsar, asar);
  }

  beforeAll(async () => {
    servidor = createServer((q, r) => {
      if (q.url === '/repos/cyfilho/ekfrase/releases?per_page=50') {
        r.setHeader('content-type', 'application/json');
        r.end(
          JSON.stringify(
            oferta.map((o) => ({
              tag_name: `writer-os-v${o.versao}`,
              prerelease: o.prerelease ?? o.versao.includes('-teste.'),
              assets: [...arquivos.keys()].filter((n) => n.startsWith(`ekfrase-writer-os-${o.versao}.`)).map((n) => ({ name: n, browser_download_url: `${base}/d/${n}`, size: arquivos.get(n)!.length })),
            })),
          ),
        );
        return;
      }
      const b = q.url?.startsWith('/d/') ? arquivos.get(q.url.slice(3)) : undefined;
      if (!b) {
        r.statusCode = 404;
        r.end();
        return;
      }
      r.writeHead(200, { 'content-length': b.length });
      r.end(b);
    });
    await new Promise<void>((ok) => servidor.listen(0, '127.0.0.1', ok));
    const ad = servidor.address();
    base = `http://127.0.0.1:${typeof ad === 'object' && ad ? ad.port : 0}`;
  });
  afterAll(() => servidor.close());
  afterEach(() => {
    delete process.env['EKFRASE_CASCA_OS_VOLTOU'];
    delete process.env['EKFRASE_CASCA_OS_CANAL'];
    delete process.env['EKFRASE_CASCA_OS_APP'];
    delete process.env['EKFRASE_CASCA_OS_APP_FALHOU'];
    delete process.env['EKFRASE_CASCA_OS_BASE'];
    // o pacote do app (U3) só vale no teste que o publicou
    for (const n of [...arquivos.keys()]) if (/\.app\.(json|json\.minisig|asar)$/.test(n)) arquivos.delete(n);
    for (const p of pastas.splice(0)) rmSync(p, { recursive: true, force: true });
  });
  const buscar: Buscar = (u, i) => fetch(u, i);

  const SO_OS = { itens: ['writer-os'] };

  /** A mídia (§9): a pasta `Ekfrase-Atualizacoes/<tag>/` com os arquivos do Release publicado. */
  function naMidia(versao: string, mexer?: string): string {
    const raiz = mkdtempSync(join(tmpdir(), 'ekfrase-midia-'));
    pastas.push(raiz);
    const pasta = join(raiz, 'Ekfrase-Atualizacoes', `writer-os-v${versao}`);
    mkdirSync(pasta, { recursive: true });
    for (const [n, b] of arquivos) if (n.startsWith(`ekfrase-writer-os-${versao}.`)) writeFileSync(join(pasta, n), n.endsWith(mexer ?? '\0') ? randomBytes(b.length) : b);
    return raiz;
  }

  function montar(o: { modo?: 'automaticas' | 'perguntar'; semDados?: boolean; midia?: string; semRede?: boolean } = {}) {
    const raiz = mkdtempSync(join(tmpdir(), 'ekfrase-atualizar-'));
    pastas.push(raiz);
    const sistema = new SistemaSimulado(raiz, false);
    let modo = o.modo ?? 'automaticas';
    const pasta = join(sistema.caminhos.dados, 'Ekfrase Writer', '.atualizacao');
    const at = new AtualizacoesOS({ sistema, pasta: () => (o.semDados ? null : pasta), modo: () => modo, gravarModo: (m) => (modo = m), buscar: o.semRede ? () => Promise.reject(new Error('sem rede')) : buscar, api: base, chaves: [ass.chave], atrasoInicial: 3_600_000, ...(o.midia === undefined ? {} : { midias: () => Promise.resolve(o.midia ? [o.midia] : []) }) });
    const linhas: string[] = [];
    at.aoRelatar = (l) => linhas.push(l);
    return { sistema, at, pasta, linhas, modo: () => modo };
  }

  it('automáticas: achou uma maior, baixa, confere, grava na cópia de reserva e fica pronta', async () => {
    publicar('0.2.1');
    publicar('0.1.9');
    oferta = [{ versao: '0.1.9' }, { versao: '0.2.1' }];
    const { sistema, at, pasta, linhas } = montar();
    await at.iniciar();
    expect(at.estado()).toMatchObject({ versao: '0.2.0', situacao: 'parado', modo: 'automaticas' });
    const e = await at.procurar();
    at.parar();
    expect(e).toMatchObject({ situacao: 'pronta', nova: '0.2.1', erro: null });
    expect(sistema.aplicadas).toEqual(['0.2.1']);
    expect(linhas).toContain('atualizacao pronta 0.2.1 -');
    // o que foi baixado sai da partição de dados depois de gravado na de boot
    expect(existsSync(pasta) ? readdirSync(pasta) : []).toEqual([]);
    // procurar de novo não grava outra vez: a mesma espera o próximo boot
    expect((await at.procurar()).situacao).toBe('pronta');
    expect(sistema.aplicadas).toEqual(['0.2.1']);
  });

  it('sem internet, pela mídia: acha, copia, confere o lacre e fica pronta (§9)', async () => {
    publicar('0.2.1');
    const { sistema, at } = montar({ midia: naMidia('0.2.1'), semRede: true });
    await at.iniciar();
    expect(await at.procurar()).toMatchObject({ situacao: 'pronta', nova: '0.2.1', daMidia: true, erro: null });
    expect(sistema.aplicadas).toEqual(['0.2.1']);
    // procurar de novo sem internet não esconde a que espera o boot
    expect((await at.procurar()).situacao).toBe('pronta');
    at.parar();
  });

  it('sem internet: a mídia mexida é recusada, a velha é "em dia", e sem mídia o erro diz', async () => {
    publicar('0.2.1');
    const mexida = montar({ midia: naMidia('0.2.1', '.squashfs'), semRede: true });
    await mexida.at.iniciar();
    expect(await mexida.at.procurar()).toMatchObject({ situacao: 'erro', erro: 'lacre' });
    expect(mexida.sistema.aplicadas).toEqual([]);
    mexida.at.parar();
    publicar('0.1.9');
    const velha = montar({ midia: naMidia('0.1.9'), semRede: true });
    await velha.at.iniciar();
    expect(await velha.at.procurar()).toMatchObject({ situacao: 'em-dia', daMidia: true });
    velha.at.parar();
    const nada = montar({ midia: '', semRede: true });
    await nada.at.iniciar();
    expect(await nada.at.procurar()).toMatchObject({ situacao: 'erro', erro: 'sem-midia' });
    nada.at.parar();
  });

  it('a mídia com uma versão falsa e maior não segura a de verdade, que vem da internet', async () => {
    publicar('0.2.9');
    const midia = naMidia('0.2.9', '.squashfs');
    publicar('0.2.1');
    oferta = [{ versao: '0.2.1' }];
    const { sistema, at } = montar({ midia });
    await at.iniciar();
    expect(await at.procurar()).toMatchObject({ situacao: 'pronta', nova: '0.2.1', daMidia: false, erro: null });
    expect(sistema.aplicadas).toEqual(['0.2.1']);
    at.parar();
  });

  it('com internet e mídia vale a maior; a mídia só responde pelo que tem, e continua de onde parou', async () => {
    publicar('0.2.1');
    publicar('0.2.2');
    oferta = [{ versao: '0.2.2' }];
    const midia = naMidia('0.2.1');
    const { sistema, at } = montar({ midia });
    await at.iniciar();
    expect(await at.procurar()).toMatchObject({ situacao: 'pronta', nova: '0.2.2', daMidia: false });
    expect(sistema.aplicadas).toEqual(['0.2.2']);
    at.parar();
    const b = buscarDaMidia([midia]);
    const [l] = await lancamentosDaMidia([midia], { prefixo: 'writer-os-v', canal: 'estavel' });
    const grub = l!.arquivos.find((a) => a.nome.endsWith('.grub.cfg'))!;
    expect(await (await b(grub.url)).text()).toBe('# grub 0.2.1\n');
    const resto = await b(grub.url, { headers: { range: 'bytes=7-' } });
    expect([resto.status, await resto.text()]).toEqual([206, '0.2.1\n']);
    expect((await b(`${API_DA_MIDIA}/0/writer-os-v0.2.1/..%2F..%2Fsegredo`)).status).toBe(404);
    expect((await b(`${API_DA_MIDIA}/7/writer-os-v0.2.1/x`)).status).toBe(404);
    await expect(b('https://api.github.com/repos/a/b/releases')).rejects.toThrow();
  });

  it('levar para a mídia: baixa o lançamento, confere, e outro computador se atualiza por ela', async () => {
    publicar('0.2.1');
    oferta = [{ versao: '0.2.1' }];
    const raiz = mkdtempSync(join(tmpdir(), 'ekfrase-levar-'));
    pastas.push(raiz);
    mkdirSync(join(raiz, 'Ekfrase-Atualizacoes', 'writer-os-v0.1.0'), { recursive: true });
    const guarda = new GuardaDeChaves({ extras: [ass.chave] });
    expect(await levarParaAMidia({ ...SO_OS, raiz, buscar, guarda, api: base })).toEqual({ jaEstava: false, levados: [{ item: 'writer-os', versao: '0.2.1' }] });
    expect(readdirSync(join(raiz, 'Ekfrase-Atualizacoes'))).toEqual(['writer-os-v0.2.1']);
    expect((await levarParaAMidia({ ...SO_OS, raiz, buscar, guarda, api: base })).jaEstava).toBe(true);
    const { sistema, at } = montar({ midia: raiz, semRede: true });
    await at.iniciar();
    expect((await at.procurar()).situacao).toBe('pronta');
    expect(sistema.aplicadas).toEqual(['0.2.1']);
    at.parar();
    // um link no lugar da pasta: nada é gravado do outro lado
    const falsa = mkdtempSync(join(tmpdir(), 'ekfrase-levar-'));
    const fora = mkdtempSync(join(tmpdir(), 'ekfrase-fora-'));
    pastas.push(falsa, fora);
    symlinkSync(fora, join(falsa, 'Ekfrase-Atualizacoes'), 'junction');
    await expect(levarParaAMidia({ ...SO_OS, raiz: falsa, buscar, guarda, api: base })).rejects.toThrow();
    expect(readdirSync(fora)).toEqual([]);
    if (process.platform === 'win32') {
      // a junção pelo nome do volume: o `lstat` diz que é uma pasta comum
      const outra = mkdtempSync(join(tmpdir(), 'ekfrase-levar-'));
      pastas.push(outra);
      const volume = execFileSync('mountvol', [`${fora.slice(0, 2)}\\`, '/L'], { encoding: 'utf8' }).trim();
      execFileSync('cmd.exe', ['/c', 'mklink', '/J', join(outra, 'Ekfrase-Atualizacoes'), `${volume}${fora.slice(3)}`]);
      expect(midiasComAtualizacoes([outra])).toEqual([]);
      await expect(levarParaAMidia({ ...SO_OS, raiz: outra, buscar, guarda, api: base })).rejects.toThrow();
      expect(readdirSync(fora)).toEqual([]);
    }
    // sem o lacre certo, a pasta nem ganha o nome da versão
    publicar('0.2.3', true);
    oferta = [{ versao: '0.2.3' }];
    await expect(levarParaAMidia({ ...SO_OS, raiz, buscar, guarda, api: base })).rejects.toThrow();
    expect(existsSync(join(raiz, 'Ekfrase-Atualizacoes', 'writer-os-v0.2.3'))).toBe(false);
  });

  it('levar de novo: com tudo lá, o modo rápido não baixa nada; o arquivo cortado se refaz; tirar só tira o que é nosso', async () => {
    publicar('0.2.1');
    oferta = [{ versao: '0.2.1' }];
    const raiz = mkdtempSync(join(tmpdir(), 'ekfrase-levar-'));
    pastas.push(raiz);
    const guarda = new GuardaDeChaves({ extras: [ass.chave] });
    const pedidos: string[] = [];
    const contar: Buscar = (u, i) => {
      pedidos.push(u);
      return buscar(u, i);
    };
    const andamento: [number, number][] = [];
    await levarParaAMidia({ ...SO_OS, raiz, buscar: contar, guarda, api: base, aoAndar: (_n, feito, total) => andamento.push([feito, total]) });
    // a barra é uma só para todos os arquivos e nunca volta
    expect(new Set(andamento.map(([, t]) => t)).size).toBe(1);
    expect(andamento.every(([f], i) => i === 0 || f >= andamento[i - 1]![0])).toBe(true);
    expect(andamento.at(-1)![0]).toBe(andamento.at(-1)![1]);
    pedidos.length = 0;
    let comecou = 0;
    const rapido = () => levarParaAMidia({ ...SO_OS, raiz, buscar: contar, guarda, api: base, rapido: true, aoComecar: () => comecou++ });
    expect(await rapido()).toEqual({ jaEstava: true, levados: [{ item: 'writer-os', versao: '0.2.1' }] });
    // só a lista e os textos assinados, que são pequenos
    expect(pedidos.filter((u) => u.includes('/d/') && !/\.json(\.minisig)?$/.test(u))).toEqual([]);
    expect(comecou).toBe(0);
    // a mídia tirada no meio de uma gravação de antes: um arquivo menor do que devia
    const sq = join(raiz, 'Ekfrase-Atualizacoes', 'writer-os-v0.2.1', 'ekfrase-writer-os-0.2.1.squashfs');
    const inteiro = readFileSync(sq);
    writeFileSync(sq, inteiro.subarray(0, 1000));
    await rapido();
    expect(comecou).toBe(1);
    expect(readFileSync(sq).equals(inteiro)).toBe(true);
    // parar no meio não dá nome de pronto
    publicar('0.2.2');
    oferta = [{ versao: '0.2.2' }];
    const parar = new AbortController();
    await expect(levarParaAMidia({ ...SO_OS, raiz, buscar, guarda, api: base, sinal: parar.signal, aoAndar: () => parar.abort() })).rejects.toThrow();
    expect(existsSync(join(raiz, 'Ekfrase-Atualizacoes', 'writer-os-v0.2.2'))).toBe(false);
    expect(existsSync(sq)).toBe(true);
    // o que não é nosso fica, e a pasta com ele
    writeFileSync(join(raiz, 'Ekfrase-Atualizacoes', 'nota.txt'), 'x');
    expect(tirarDaMidia(raiz)).toBe(false);
    expect(readdirSync(join(raiz, 'Ekfrase-Atualizacoes'))).toEqual(['nota.txt']);
    rmSync(join(raiz, 'Ekfrase-Atualizacoes', 'nota.txt'));
    expect(tirarDaMidia(raiz)).toBe(true);
    expect(existsSync(join(raiz, 'Ekfrase-Atualizacoes'))).toBe(false);
  });

  it('perguntar: achou = "disponível"; só baixa e grava no Instalar', async () => {
    publicar('0.2.1');
    oferta = [{ versao: '0.2.1' }];
    const { sistema, at } = montar({ modo: 'perguntar' });
    await at.iniciar();
    expect(await at.procurar()).toMatchObject({ situacao: 'disponivel', nova: '0.2.1' });
    expect(sistema.aplicadas).toEqual([]);
    expect(await at.instalar()).toMatchObject({ situacao: 'pronta', nova: '0.2.1' });
    expect(sistema.aplicadas).toEqual(['0.2.1']);
    at.parar();
  });

  it('um arquivo trocado no caminho: o lacre não bate e nada é gravado', async () => {
    publicar('0.2.1', true);
    oferta = [{ versao: '0.2.1' }];
    const { sistema, at, pasta } = montar();
    await at.iniciar();
    expect(await at.procurar()).toMatchObject({ situacao: 'erro', erro: 'lacre' });
    expect(sistema.aplicadas).toEqual([]);
    expect(existsSync(join(pasta, '0.2.1'))).toBe(false);
    at.parar();
  });

  it('a versão que não ligou não volta (e o estado conta que voltou)', async () => {
    process.env['EKFRASE_CASCA_OS_VOLTOU'] = '0.2.1';
    publicar('0.2.1');
    oferta = [{ versao: '0.2.1' }];
    const { sistema, at, linhas } = montar();
    await at.iniciar();
    expect(at.estado().voltou).toEqual({ de: '0.2.1', para: '0.2.0' });
    expect(linhas).toContain('atualizacao voltou 0.2.1 0.2.0');
    expect((await at.procurar()).situacao).toBe('em-dia');
    expect(sistema.aplicadas).toEqual([]);
    // uma maior que a que falhou, sim
    publicar('0.2.2');
    oferta = [{ versao: '0.2.1' }, { versao: '0.2.2' }];
    expect(await at.procurar()).toMatchObject({ situacao: 'pronta', nova: '0.2.2' });
    at.parar();
  });

  it('nunca para trás, e o canal estável não vê as de teste', async () => {
    publicar('0.1.9');
    publicar('0.2.1-teste.1');
    oferta = [{ versao: '0.1.9' }, { versao: '0.2.1-teste.1' }];
    const estavel = montar();
    await estavel.at.iniciar();
    expect((await estavel.at.procurar()).situacao).toBe('em-dia');
    estavel.at.parar();
    process.env['EKFRASE_CASCA_OS_CANAL'] = 'teste';
    const teste = montar();
    await teste.at.iniciar();
    expect(await teste.at.procurar()).toMatchObject({ canal: 'teste', situacao: 'pronta', nova: '0.2.1-teste.1' });
    teste.at.parar();
  });

  it('sem a partição de dados não baixa (o aviso manda usar o Gravador); sem rede, erro sem-rede', async () => {
    publicar('0.2.1');
    oferta = [{ versao: '0.2.1' }];
    const sem = montar({ semDados: true });
    await sem.at.iniciar();
    expect(await sem.at.procurar()).toMatchObject({ situacao: 'erro', erro: 'sem-dados' });
    sem.at.parar();
    const raiz = mkdtempSync(join(tmpdir(), 'ekfrase-atualizar-'));
    pastas.push(raiz);
    const s = new SistemaSimulado(raiz, false);
    const fora = new AtualizacoesOS({ sistema: s, pasta: () => raiz, modo: () => 'automaticas', gravarModo: () => undefined, buscar: () => Promise.reject(new Error('sem rede')), api: base, chaves: [ass.chave], atrasoInicial: 3_600_000 });
    await fora.iniciar();
    expect(await fora.procurar()).toMatchObject({ situacao: 'erro', erro: 'sem-rede' });
    fora.parar();
  });

  it('confirmar só pede ao serviço quando ligou por uma cópia nova', async () => {
    const { sistema, at } = montar();
    await at.iniciar();
    await at.confirmar();
    expect(sistema.confirmou).toBe(false);
    at.parar();
  });

  it('só o app (U3): a base igual baixa só o pacote do app e o deixa pronto para reabrir', async () => {
    publicar('0.2.1');
    publicarApp('0.2.1');
    oferta = [{ versao: '0.2.1' }];
    const { sistema, at, pasta, linhas } = montar();
    await at.iniciar();
    expect(at.appPronto()).toBe(false);
    expect(await at.procurar()).toMatchObject({ situacao: 'pronta', nova: '0.2.1', tipo: 'app', erro: null });
    expect(sistema.appsAplicados).toEqual(['0.2.1']);
    // a imagem inteira não é gravada
    expect(sistema.aplicadas).toEqual([]);
    expect(at.appPronto()).toBe(true);
    expect(existsSync(pasta) ? readdirSync(pasta) : []).toEqual([]);
    expect(linhas.some((l) => l.startsWith('atualizacao app-'))).toBe(false);
    // procurar de novo: o mesmo app espera a vez de abrir, sem gravar outra vez
    expect(await at.procurar()).toMatchObject({ situacao: 'pronta', nova: '0.2.1', tipo: 'app' });
    expect(sistema.appsAplicados).toEqual(['0.2.1']);
    at.parar();
  });

  it('com a imagem inteira esperando o boot, uma maior ainda vem, e pela imagem inteira (nunca só o app)', async () => {
    publicar('0.2.1');
    oferta = [{ versao: '0.2.1' }];
    const { sistema, at } = montar();
    await at.iniciar();
    expect(await at.procurar()).toMatchObject({ situacao: 'pronta', nova: '0.2.1', tipo: 'sistema' });
    publicar('0.2.3');
    publicarApp('0.2.3');
    oferta = [{ versao: '0.2.1' }, { versao: '0.2.3' }];
    expect(await at.procurar()).toMatchObject({ situacao: 'pronta', nova: '0.2.3', tipo: 'sistema' });
    expect(sistema.aplicadas).toEqual(['0.2.1', '0.2.3']);
    expect(sistema.appsAplicados).toEqual([]);
    at.parar();
  });

  it('só o app: outra base vai pela imagem inteira; sem a imagem no Release, fica em dia', async () => {
    publicar('0.2.1');
    publicarApp('0.2.1', { base: 'b'.repeat(64) });
    oferta = [{ versao: '0.2.1' }];
    const a = montar();
    await a.at.iniciar();
    expect(await a.at.procurar()).toMatchObject({ situacao: 'pronta', nova: '0.2.1', tipo: 'sistema' });
    expect(a.sistema.appsAplicados).toEqual([]);
    expect(a.sistema.aplicadas).toEqual(['0.2.1']);
    expect(a.linhas).toContain('atualizacao app-outra-base 0.2.1');
    expect(a.at.appPronto()).toBe(false);
    a.at.parar();
    // um Release só com o app, de outra base: nada serve
    publicarApp('0.2.7', { base: 'b'.repeat(64) });
    oferta = [{ versao: '0.2.7' }];
    const b = montar();
    await b.at.iniciar();
    expect((await b.at.procurar()).situacao).toBe('em-dia');
    expect(b.sistema.appsAplicados).toEqual([]);
    b.at.parar();
    // a imagem de antes da U3 (sem base) só conhece a imagem inteira
    process.env['EKFRASE_CASCA_OS_BASE'] = 'nenhuma';
    publicarApp('0.2.1');
    oferta = [{ versao: '0.2.1' }];
    const c = montar();
    await c.at.iniciar();
    expect(await c.at.procurar()).toMatchObject({ situacao: 'pronta', tipo: 'sistema' });
    expect(c.sistema.appsAplicados).toEqual([]);
    c.at.parar();
  });

  it('só o app: o lacre da imagem não vale para o pacote do app (nem o app sem base)', async () => {
    publicar('0.2.1');
    publicarApp('0.2.1', { lacre: 'Ekfrase Writer OS 0.2.1 atualizacao' });
    oferta = [{ versao: '0.2.1' }];
    const { sistema, at, linhas } = montar();
    await at.iniciar();
    expect(await at.procurar()).toMatchObject({ situacao: 'pronta', tipo: 'sistema' });
    expect(sistema.appsAplicados).toEqual([]);
    expect(linhas).toContain('atualizacao app-recusado 0.2.1 outra-versao');
    at.parar();
    // o manifesto sem a base não passa como app, e o da imagem não passa com base
    const m = { app: 'ekfrase-writer-os', versao: '0.2.1', canal: 'estavel', arquivos: [{ papel: 'app.asar', nome: 'ekfrase-writer-os-0.2.1.app.bin', tamanho: 1, sha256: 'a'.repeat(64) }] };
    const o = { chaves: [ass.chave], app: 'ekfrase-writer-os', nome: 'Ekfrase Writer OS', versao: '0.2.1' };
    const semBase = JSON.stringify(m);
    expect(() => conferirManifesto(semBase, ass.assinar(Buffer.from(semBase), 'Ekfrase Writer OS 0.2.1 app'), { ...o, tipo: 'app' })).toThrow(ErroManifesto);
    const comBase = JSON.stringify({ ...m, base: 'a'.repeat(64) });
    expect(conferirManifesto(comBase, ass.assinar(Buffer.from(comBase), 'Ekfrase Writer OS 0.2.1 app'), { ...o, tipo: 'app' }).base).toBe('a'.repeat(64));
    expect(() => conferirManifesto(comBase, ass.assinar(Buffer.from(comBase), 'Ekfrase Writer OS 0.2.1 atualizacao'), o)).toThrow(ErroManifesto);
    expect(() => lerManifesto(JSON.stringify({ ...m, base: 'xyz' }))).toThrow('formato');
    expect(nomeDoManifestoApp('ekfrase-writer-os', '0.2.1')).toBe('ekfrase-writer-os-0.2.1.app.json');
  });

  it('só o app: abriu pelo app novo = confirma; o app que não abriu não volta e o estado conta', async () => {
    process.env['EKFRASE_CASCA_OS_APP'] = '0.2.1 tentando';
    oferta = [];
    const a = montar();
    await a.at.iniciar();
    expect(a.at.estado().versao).toBe('0.2.1');
    // o app novo que já está aberto não espera a vez de abrir (senão o Writer reabriria em laço)
    expect((await a.at.procurar()).situacao).toBe('em-dia');
    expect(a.at.appPronto()).toBe(false);
    await a.at.confirmar();
    expect(a.sistema.confirmouApp).toBe(true);
    expect(a.linhas).toContain('atualizacao app-confirmado 0.2.1');
    a.at.parar();
    delete process.env['EKFRASE_CASCA_OS_APP'];
    process.env['EKFRASE_CASCA_OS_APP_FALHOU'] = '0.2.1';
    publicar('0.2.1');
    publicarApp('0.2.1');
    oferta = [{ versao: '0.2.1' }];
    const b = montar();
    await b.at.iniciar();
    expect(b.at.estado().voltou).toEqual({ de: '0.2.1', para: '0.2.0', tipo: 'app' });
    expect((await b.at.procurar()).situacao).toBe('em-dia');
    expect(b.sistema.appsAplicados).toEqual([]);
    await b.at.confirmar();
    expect(b.sistema.confirmouApp).toBe(false);
    b.at.parar();
  });

  it('o estado com as linhas do app', () => {
    const e = lerEstadoBoot('lado\tlive\t0.2.0\napp\t0.2.1\ttentando\napp-novo\t0.2.2\napp-falhou\t0.2.0\nfim\n');
    expect(e?.app).toEqual({ versao: '0.2.1', situacao: 'tentando', novo: '0.2.2', falhou: '0.2.0' });
    expect(lerEstadoBoot('lado\tlive\t0.2.0\napp\timagem\nfim\n')?.app).toEqual({ versao: null, situacao: 'imagem', novo: null, falhou: null });
    // o que não é versão fica de fora
    expect(lerEstadoBoot('lado\tlive\t0.2.0\napp\t../x\tconfirmado\napp-novo\tx\nfim\n')?.app).toEqual({ versao: null, situacao: 'imagem', novo: null, falhou: null });
  });

  it('os Releases: rascunho e estável marcada como pré-release ficam de fora', async () => {
    publicar('0.3.0');
    oferta = [{ versao: '0.3.0', prerelease: true }, { versao: '0.2.1' }];
    const l = await lancamentos(buscar, { prefixo: 'writer-os-v', canal: 'teste', api: base });
    expect(l.map((x) => x.versao)).toEqual(['0.2.1']);
  });
});

describe('o Writer no computador e o Gravador se atualizam (Atualizador, U2, "GitHub" local)', () => {
  const ass = assinadorTeste();
  let servidor: Server;
  let base = '';
  let oferta: { versao: string; prerelease?: boolean }[] = [];
  const arquivos = new Map<string, Buffer>();
  const pastas: string[] = [];

  /** Um Release `writer-v<v>` com o instalador de cada sistema e o manifesto; `trocar` = o do Windows muda no caminho. */
  function publicar(versao: string, o: { trocar?: boolean; semManifesto?: boolean; semLinux?: boolean } = {}): void {
    const win = randomBytes(150_000);
    const lin = randomBytes(120_000);
    arquivos.set(`${versao}/Ekfrase-Writer-Setup.exe`, o.trocar ? randomBytes(win.length) : win);
    arquivos.set(`${versao}/Ekfrase-Writer.AppImage`, lin);
    if (o.semManifesto) return;
    const lista = [{ papel: 'windows', nome: 'Ekfrase-Writer-Setup.exe', tamanho: win.length, sha256: sha(win) }, ...(o.semLinux ? [] : [{ papel: 'linux', nome: 'Ekfrase-Writer.AppImage', tamanho: lin.length, sha256: sha(lin) }])];
    const texto = JSON.stringify({ app: 'ekfrase-writer', versao, canal: versao.includes('-teste.') ? 'teste' : 'estavel', arquivos: lista });
    const nome = `ekfrase-writer-${versao}.atualizacao.json`;
    arquivos.set(`${versao}/${nome}`, Buffer.from(texto));
    arquivos.set(`${versao}/${nome}.minisig`, Buffer.from(ass.assinar(Buffer.from(texto), `Ekfrase Writer ${versao} atualizacao`)));
  }

  beforeAll(async () => {
    servidor = createServer((q, r) => {
      if (q.url === '/repos/cyfilho/ekfrase/releases?per_page=50') {
        r.setHeader('content-type', 'application/json');
        r.end(
          JSON.stringify(
            oferta.map((o) => ({
              tag_name: `writer-v${o.versao}`,
              prerelease: o.prerelease ?? o.versao.includes('-teste.'),
              assets: [...arquivos.keys()].filter((n) => n.startsWith(`${o.versao}/`)).map((n) => ({ name: n.slice(o.versao.length + 1), browser_download_url: `${base}/d/${n}`, size: arquivos.get(n)!.length })),
            })),
          ),
        );
        return;
      }
      const b = q.url?.startsWith('/d/') ? arquivos.get(q.url.slice(3)) : undefined;
      if (!b) {
        r.statusCode = 404;
        r.end();
        return;
      }
      r.writeHead(200, { 'content-length': b.length });
      r.end(b);
    });
    await new Promise<void>((ok) => servidor.listen(0, '127.0.0.1', ok));
    const ad = servidor.address();
    base = `http://127.0.0.1:${typeof ad === 'object' && ad ? ad.port : 0}`;
  });
  afterAll(() => servidor.close());
  afterEach(() => {
    for (const p of pastas.splice(0)) rmSync(p, { recursive: true, force: true });
  });

  function montar(o: { modo?: 'automaticas' | 'perguntar'; versao?: string; papel?: string; falharPreparar?: boolean } = {}) {
    const raiz = mkdtempSync(join(tmpdir(), 'ekfrase-atualizador-'));
    pastas.push(raiz);
    let modo = o.modo ?? 'automaticas';
    const preparadas: { arquivo: string; versao: string; sha256: string }[] = [];
    const versao = o.versao ?? '0.2.0';
    const at = new Atualizador({
      app: 'ekfrase-writer',
      nome: 'Ekfrase Writer',
      prefixo: 'writer-v',
      versao,
      canal: versao.includes('-teste.') ? 'teste' : 'estavel',
      papel: o.papel ?? 'windows',
      pasta: join(raiz, 'atualizacao'),
      modo: () => modo,
      gravarModo: (m) => (modo = m),
      preparar: async (arquivo, v, sha256) => {
        if (o.falharPreparar) throw new Error('não deu');
        preparadas.push({ arquivo, versao: v, sha256 });
      },
      buscar: (u, i) => fetch(u, i),
      api: base,
      chaves: [ass.chave],
      atrasoInicial: 3_600_000,
    });
    return { raiz, at, preparadas, modo: () => modo };
  }

  it('automáticas: acha a maior, baixa o arquivo deste sistema, confere e deixa pronta', async () => {
    publicar('0.2.1');
    publicar('0.1.9');
    oferta = [{ versao: '0.1.9' }, { versao: '0.2.1' }];
    const { at, preparadas } = montar();
    at.iniciar();
    const e = await at.procurar();
    at.parar();
    expect(e).toMatchObject({ situacao: 'pronta', nova: '0.2.1', erro: null, versao: '0.2.0' });
    expect(preparadas.map((p) => p.versao)).toEqual(['0.2.1']);
    expect(readFileSync(preparadas[0]!.arquivo)).toEqual(arquivos.get('0.2.1/Ekfrase-Writer-Setup.exe'));
    expect(at.pronta()).toMatchObject({ versao: '0.2.1', sha256: preparadas[0]!.sha256 });
    // procurar de novo não baixa outra vez
    expect((await at.procurar()).situacao).toBe('pronta');
    expect(preparadas).toHaveLength(1);
  });

  it('o Linux pega o AppImage; um Release sem o arquivo deste sistema é recusado sem preparar nada', async () => {
    publicar('0.2.1');
    oferta = [{ versao: '0.2.1' }];
    const lin = montar({ papel: 'linux' });
    await lin.at.procurar();
    expect(readFileSync(lin.preparadas[0]!.arquivo)).toEqual(arquivos.get('0.2.1/Ekfrase-Writer.AppImage'));
    publicar('0.2.2', { semLinux: true });
    oferta = [{ versao: '0.2.2' }];
    const outro = montar({ papel: 'linux' });
    expect(await outro.at.procurar()).toMatchObject({ situacao: 'erro', erro: 'lacre' });
    expect(outro.preparadas).toEqual([]);
  });

  it('perguntar: achou = "disponível"; só baixa no Instalar; e passar para automáticas instala a que espera', async () => {
    publicar('0.2.1');
    oferta = [{ versao: '0.2.1' }];
    const { at, preparadas, modo } = montar({ modo: 'perguntar' });
    expect(await at.procurar()).toMatchObject({ situacao: 'disponivel', nova: '0.2.1' });
    expect(preparadas).toEqual([]);
    expect(await at.instalar()).toMatchObject({ situacao: 'pronta', nova: '0.2.1' });
    expect(preparadas).toHaveLength(1);
    // uma ainda mais nova, e a pessoa volta para automáticas: instala sem perguntar
    publicar('0.2.2');
    oferta = [{ versao: '0.2.2' }, { versao: '0.2.1' }];
    expect(await at.procurar()).toMatchObject({ situacao: 'disponivel', nova: '0.2.2' });
    at.usarModo('automaticas');
    expect(modo()).toBe('automaticas');
    await at.procurar();
    expect(at.estado()).toMatchObject({ situacao: 'pronta', nova: '0.2.2' });
    expect(at.pronta()?.versao).toBe('0.2.2');
  });

  it('um instalador trocado no caminho: o SHA-256 não bate e nada fica pronto', async () => {
    publicar('0.2.1', { trocar: true });
    oferta = [{ versao: '0.2.1' }];
    const { at, preparadas, raiz } = montar();
    expect(await at.procurar()).toMatchObject({ situacao: 'erro', erro: 'lacre' });
    expect(preparadas).toEqual([]);
    expect(at.pronta()).toBeNull();
    expect(existsSync(join(raiz, 'atualizacao', '0.2.1'))).toBe(false);
  });

  it('nunca para trás; um Release sem manifesto (de antes da U2) não serve; o estável não vê as de teste', async () => {
    publicar('0.1.9');
    publicar('0.2.5', { semManifesto: true });
    publicar('0.3.0-teste.1');
    oferta = [{ versao: '0.1.9' }, { versao: '0.2.5' }, { versao: '0.3.0-teste.1' }];
    const estavel = montar();
    expect(await estavel.at.procurar()).toMatchObject({ situacao: 'em-dia', nova: null });
    const teste = montar({ versao: '0.2.0-teste.3' });
    expect(await teste.at.procurar()).toMatchObject({ situacao: 'pronta', nova: '0.3.0-teste.1', canal: 'teste' });
  });

  it('o preparar falhou (o disco cheio, sem permissão): erro "falhou", nada pronto', async () => {
    publicar('0.2.1');
    oferta = [{ versao: '0.2.1' }];
    const { at } = montar({ falharPreparar: true });
    expect(await at.procurar()).toMatchObject({ situacao: 'erro', erro: 'falhou' });
    expect(at.pronta()).toBeNull();
  });

  it('ao abrir, tira o que ficou de versões que já não são maiores que a de agora', () => {
    const { at, raiz } = montar();
    for (const v of ['0.1.0', '0.2.0', '0.2.1', 'lixo']) mkdirSync(join(raiz, 'atualizacao', v), { recursive: true });
    at.iniciar();
    at.parar();
    expect(readdirSync(join(raiz, 'atualizacao')).sort()).toEqual(['0.2.1']);
  });

  it('trocar no lugar: o novo confere, o de agora vira .velho (Windows) e volta ao lugar se a troca falhar', async () => {
    const raiz = mkdtempSync(join(tmpdir(), 'ekfrase-trocar-'));
    pastas.push(raiz);
    const alvo = join(raiz, 'Gravador-Writer-OS.exe');
    const novo = join(raiz, 'baixado.exe');
    writeFileSync(alvo, 'velho');
    writeFileSync(novo, 'novo');
    await expect(trocarNoLugar(novo, alvo, { sha256: sha(Buffer.from('outro')) })).rejects.toThrow();
    expect(readFileSync(alvo, 'utf8')).toBe('velho');
    expect(existsSync(`${alvo}.novo`)).toBe(false);
    await trocarNoLugar(novo, alvo, { sha256: sha(Buffer.from('novo')), guardarVelho: true });
    expect(readFileSync(alvo, 'utf8')).toBe('novo');
    expect(readFileSync(`${alvo}.velho`, 'utf8')).toBe('velho');
    limparVelho(alvo);
    expect(existsSync(`${alvo}.velho`)).toBe(false);
    // o Linux: sem guardar o velho, por cima
    writeFileSync(novo, 'mais novo');
    await trocarNoLugar(novo, alvo, { sha256: sha(Buffer.from('mais novo')), executavel: true });
    expect(readFileSync(alvo, 'utf8')).toBe('mais novo');
    expect(await aindaConfere(alvo, { sha256: sha(Buffer.from('mais novo')), tamanho: 9 })).toBe(true);
    expect(await aindaConfere(alvo, { sha256: sha(Buffer.from('mais novo')), tamanho: 8 })).toBe(false);
  });

  it('o manifesto aceita os nomes dos instaladores (com maiúsculas), mas nunca barra nem ponto no começo', () => {
    const base = { app: 'ekfrase-writer', versao: '0.2.1', canal: 'estavel', arquivos: [{ papel: 'windows', nome: 'Ekfrase-Writer-Setup.exe', tamanho: 1, sha256: 'a'.repeat(64) }] };
    expect(lerManifesto(JSON.stringify(base)).arquivos[0]!.nome).toBe('Ekfrase-Writer-Setup.exe');
    for (const nome of ['../Ekfrase.exe', '.Ekfrase.exe', 'pasta/Ekfrase.exe']) expect(() => lerManifesto(JSON.stringify({ ...base, arquivos: [{ ...base.arquivos[0], nome }] }))).toThrow(ErroManifesto);
  });
});

describe('a passagem ao Writer que reabre pelo app novo (U3, passagem.ts)', () => {
  it('lê só o formato certo; o lugar só do Writer', () => {
    expect(lerPassagem(JSON.stringify({ v: 1, senha: 's3nha', lugar: '/writer/app/historia/x' }))).toEqual({ senha: 's3nha', lugar: '/writer/app/historia/x' });
    expect(lerPassagem(JSON.stringify({ v: 1, senha: 's3nha' }))).toEqual({ senha: 's3nha', lugar: null });
    // o lugar de fora, com "..", ou que não é texto: a estante
    expect(lerPassagem(JSON.stringify({ v: 1, senha: 's', lugar: '/writer/../etc' }))?.lugar).toBeNull();
    expect(lerPassagem(JSON.stringify({ v: 1, senha: 's', lugar: 'https://x.com/writer/' }))?.lugar).toBeNull();
    expect(lerPassagem(JSON.stringify({ v: 1, senha: 's', lugar: 3 }))?.lugar).toBeNull();
    // sem passagem: pede a senha, como sempre
    for (const t of [null, '', 'lixo', JSON.stringify({ v: 2, senha: 's' }), JSON.stringify({ v: 1, senha: '' }), JSON.stringify({ v: 1, senha: 'x'.repeat(1025) }), 'x'.repeat(5000)]) expect(lerPassagem(t)).toBeNull();
  });

  it('o lugar da página: só app://writer', () => {
    expect(lugarDaPagina('app://writer/writer/app/ideias')).toBe('/writer/app/ideias');
    expect(lugarDaPagina('app://writer/writer/')).toBe('/writer/');
    expect(lugarDaPagina('app://gravador/writer/app')).toBeNull();
    expect(lugarDaPagina('https://writer/writer/app')).toBeNull();
    expect(lugarDaPagina('app://writer/outro')).toBeNull();
    expect(lugarDaPagina('não é endereço')).toBeNull();
  });
});
