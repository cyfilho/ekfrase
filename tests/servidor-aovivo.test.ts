// SPDX-License-Identifier: MPL-2.0
/**
 * O Servidor Ekfrase ao vivo (X13-5; `docs/protocolo/transporte/README.md` §4.1 e §5.11): quem entra pelo fio cifrado, os pedidos
 * dos documentos por ele (a mesma bateria do HTTP), os avisos na hora e o caminho `servidor` do app.
 */
import { randomBytes } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { request } from 'node:http';
import { connect } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { apresentarAparelho, chaveDeCaixa, chaveiroDaPessoa, novaChaveDeDocumento, novoAparelho, paraBase64url, provarSessao, type Identidade } from '@ekfrase/identidade';
import { ArmazemMemoria, Documento, PorteiroSimples } from '@ekfrase/sincronia';
import { CODIGOS_DO_FIO, lembrancaNaMemoria, LigacaoAoVivo, novoEspaco as novoEspacoDaPessoa, novoParX25519, Sincronizador, soqueteWeb, TransportePonte, type Lembranca, type RespostaDaPonte } from '@ekfrase/transporte';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { criarServidor, type Servidor } from '../sistema/servidor/src/index.ts';
import { Sessoes } from '../sistema/servidor/src/sessao.ts';
import { AparelhoAoVivo, enderecoDoFio } from './apoio-aovivo.ts';
import { Cliente, entrarComSenha, provaDaSenha, type Chaves } from './apoio-protocolo.ts';
import type { AlvoDasChaves } from './bateria-chaves.ts';
import { bateriaDosDocumentos, prepararDocumentos } from './bateria-documentos.ts';
import { sqlNoServidor } from './sql-do-servidor.ts';

const pasta = mkdtempSync(join(tmpdir(), 'ekfrase-aovivo-'));
afterAll(() => rmSync(pasta, { recursive: true, force: true }));

/** Um servidor com as contas da Ana e do Leo. */
function comServidor(nome: string) {
  const arquivo = join(pasta, nome, 'ekfrase.db');
  const erros: unknown[] = [];
  const sessoes = new Sessoes(); // quem estava no HTTP continua depois de o servidor religar
  let s: Servidor;
  let raiz = '';
  const ligar = async () => {
    s = criarServidor({ arquivo, nome: 'Servidor de teste', sessoes, aoErrar: (e) => erros.push(e) });
    const { endereco, porta } = await s.ligar(raiz ? Number(new URL(raiz).port) : 0);
    raiz = `http://${endereco}:${porta}/api/v1/`;
  };
  beforeAll(ligar);
  afterAll(async () => {
    await s.desligar();
    expect(erros).toEqual([]);
  });
  const alvo = (): AlvoDasChaves => ({
    raiz,
    criar: { codigo: s.codigo() },
    sql: (q) => sqlNoServidor(arquivo, q),
    emails: '',
    criarCom: (c, quem, chaves) => c.pedir('POST', 'conta/criar', { ...quem, idioma: 'pt-BR', codigo: s.codigo(), chaves }),
    criarPeloApp: () => Promise.reject(new Error('sem o app aqui')),
  });
  return { alvo, servidor: () => s, raiz: () => raiz, desligar: () => s.desligar(), ligar, erros };
}

describe('os documentos pelo fio: a mesma bateria do HTTP', { timeout: 30_000 }, () => {
  const aqui = comServidor('bateria');
  const apoio = prepararDocumentos(aqui.alvo);
  const fios = new Map<Cliente, AparelhoAoVivo>();
  let pelo = 0;
  const DOCS = /^docs\/(espacos|enviar|mudancas|fronteira|base|presenca|podar|membros)(\?|$)/;
  beforeAll(async () => {
    // a Ana e o Leo falam pelo fio; as outras contas dos testes seguem no HTTP
    for (const { c, k } of [apoio.ana, apoio.leo]) {
      const a = new AparelhoAoVivo(aqui.raiz(), k.aparelho);
      expect(await a.abrir()).toBe('aberto');
      fios.set(c, a);
    }
    Cliente.fio = (c, metodo, rota, corpo) => {
      const a = fios.get(c);
      if (!a?.fio.aberto() || !DOCS.test(rota)) return null;
      pelo++;
      return a.pedir(metodo, rota, corpo);
    };
  });
  afterAll(() => {
    Cliente.fio = null;
    for (const a of fios.values()) a.fio.fechar();
    expect(pelo).toBeGreaterThan(200);
  });
  bateriaDosDocumentos(aqui.alvo, apoio);
});

describe('o fio ao vivo', { timeout: 30_000 }, () => {
  const aqui = comServidor('fio');
  const apoio = prepararDocumentos(aqui.alvo);
  const { ana, leo, novoEspaco, novoDoc, cadeia, enviar, envelope, papelDoLeo, novaPessoa, sql, contaDe } = apoio;
  const abertos: { fechar(): unknown }[] = [];
  afterEach(async () => {
    for (const x of abertos.splice(0).reverse()) await x.fechar();
    sql('DELETE FROM tentativas_entrada');
  });
  const deixar = <T extends { fechar(): unknown }>(x: T): T => (abertos.push(x), x);
  const novo = (quem: Identidade, como?: ConstructorParameters<typeof AparelhoAoVivo>[2]) => {
    const a = new AparelhoAoVivo(aqui.raiz(), quem, como);
    deixar(a.fio);
    return a;
  };
  const abrir = async (quem: Identidade, como?: ConstructorParameters<typeof AparelhoAoVivo>[2]) => {
    const a = novo(quem, como);
    expect(await a.abrir()).toBe('aberto');
    return a;
  };
  /** Outro aparelho de uma conta que já existe. */
  const outroAparelho = async (email: string, senha: string, k: Chaves) => {
    sql('DELETE FROM tentativas_entrada');
    const c = new Cliente(aqui.raiz());
    await entrarComSenha(c, email, senha);
    const ap = novoAparelho().identidade;
    expect((await c.pedir('POST', 'chaves/aparelhos', { certificado: apresentarAparelho(k.pessoa, ap, 'Outro'), prova: provarSessao(ap, c.desafio) })).dados['ok']).toBe(true);
    return { c, ap };
  };

  it('o aparelho da conta entra, na primeira vez (XX) e depois (IK), e o servidor continua o mesmo quando religa', async () => {
    const a = await abrir(ana.k.aparelho);
    const chave = a.fio.chaveDoOutro()!;
    expect([a.fio.padrao(), aqui.servidor().aoVivo()]).toEqual(['XX', 1]);
    expect((await a.pedir('GET', 'docs/espacos')).dados).toMatchObject({ ok: true, grava: true });
    a.fio.fechar();
    await vi.waitFor(() => expect(aqui.servidor().aoVivo()).toBe(0));
    await aqui.desligar();
    await aqui.ligar();
    const b = await abrir(ana.k.aparelho, { doOutro: chave });
    expect(b.fio.padrao()).toBe('IK');
    expect((await b.pedir('GET', 'docs/espacos')).status).toBe(200);
  });

  it('aparelho desconhecido, ou que se passa por outro, não passa do aperto de mão', async () => {
    const dono = await abrir(ana.k.aparelho);
    const doOutro = dono.fio.chaveDoOutro()!;
    const estranho = novoAparelho().identidade;
    const casos: [Identidade, ConstructorParameters<typeof AparelhoAoVivo>[2]][] = [
      [estranho, {}],
      [estranho, { endereco: ana.k.aparelho.endereco }],
      [leo.k.aparelho, { endereco: ana.k.aparelho.endereco }],
      [ana.k.aparelho, { endereco: '00'.repeat(16) }],
      [ana.k.pessoa, {}], // a chave da pessoa não é a de um aparelho
    ];
    for (const [quem, como] of casos) {
      for (const mais of [{}, { doOutro }]) {
        expect(await novo(quem, { ...como, ...mais }).abrir()).toBe('recusado');
      }
    }
    expect(aqui.servidor().aoVivo()).toBe(1);
  });

  it('o que derruba a sessão derruba o fio na hora, e ele não abre mais', async () => {
    const EMAIL = 'bia-fio@exemplo.local';
    const SENHA = 'a senha da Bia';
    const bia = await novaPessoa('Bia', EMAIL, SENHA);
    // tirado da conta pelo outro aparelho
    const x = await outroAparelho(EMAIL, SENHA, bia.k);
    const doX = await abrir(x.ap);
    const daBia = await abrir(bia.k.aparelho);
    expect((await x.c.pedir('POST', 'conta/sair', {})).dados['ok']).toBe(true);
    expect(await doX.fechou()).toBe('recusado');
    expect(daBia.fio.aberto()).toBe(true);
    // revogado, direto no banco: vale no pedido seguinte, mesmo que ninguém tenha avisado o fio
    const y = await outroAparelho(EMAIL, SENHA, bia.k);
    const doY = await abrir(y.ap);
    sql(`UPDATE id_aparelhos SET revogado_em = NOW() WHERE endereco = '${y.ap.endereco}'`);
    expect(await doY.pedir('GET', 'docs/espacos')).toEqual({ status: 401, dados: { ok: false, erro: 'login' } });
    expect(await doY.fechou()).toBe('recusado');
    for (const ap of [x.ap, y.ap]) expect(await novo(ap).abrir()).toBe('recusado');
    // a senha mudou: cai o fio dos outros aparelhos, e volta quando eles entram com a nova
    const z = await outroAparelho(EMAIL, SENHA, bia.k);
    const doZ = await abrir(z.ap);
    sql(`UPDATE contas SET sessao_versao = sessao_versao + 1 WHERE email = '${EMAIL}'`);
    expect((await doZ.pedir('GET', 'docs/espacos')).status).toBe(401);
    expect(await doZ.fechou()).toBe('recusado');
    // a exclusão pedida
    const c = new Cliente(aqui.raiz());
    await entrarComSenha(c, EMAIL, SENHA);
    const w = await outroAparelho(EMAIL, SENHA, bia.k);
    const doW = await abrir(w.ap);
    expect((await w.c.pedir('POST', 'conta/excluir', { entrar_atual: await provaDaSenha(w.c, SENHA), confirmacao: 'EXCLUIR' })).dados['ok']).toBe(true);
    expect(await doW.fechou()).toBe('recusado');
  });

  it('só atende os documentos; o resto continua no HTTP', async () => {
    const a = await abrir(ana.k.aparelho);
    for (const [metodo, rota] of [['GET', 'conta/eu'], ['POST', 'conta/sair'], ['POST', 'docs/apagar'], ['POST', 'docs/convite'], ['GET', 'fio'], ['POST', 'docs/espacos'], ['GET', '../docs/espacos'], ['GET', '']] as const) {
      expect([rota, await a.pedir(metodo, rota, metodo === 'POST' ? {} : undefined)]).toEqual([rota, { status: 404, dados: { ok: false, erro: 'rota' } }]);
    }
    expect((await a.pedir('POST', 'docs/enviar', 'não é um objeto')).dados).toEqual({ ok: false, erro: 'vazio' });
  });

  it('avisa na hora quem ouve o espaço e o pode ver, menos o fio que mandou', async () => {
    const esp = novoEspaco();
    const doc = novoDoc();
    const chave = novaChaveDeDocumento(doc);
    const [e1, e2, e3] = cadeia(ana.k.aparelho, doc, chave, 3);
    await enviar(ana.c, esp, [e1!]);
    const daAna = await abrir(ana.k.aparelho);
    const outraPagina = await abrir(ana.k.aparelho);
    const doLeo = await abrir(leo.k.aparelho);
    for (const x of [daAna, outraPagina, doLeo]) await x.ouvir(esp);
    const mandar = (c: { pedir: Cliente['pedir'] | AparelhoAoVivo['pedir'] }, e: { bytes: Uint8Array }) => c.pedir('POST', 'docs/enviar', { espaco: esp, envelopes: [paraBase64url(e.bytes)] });
    expect((await mandar(daAna, e2!)).dados).toMatchObject({ resultados: [{ r: 'aceito' }] });
    // o Leo não é do espaço: não fica sabendo nem que ele existe
    expect([await daAna.ateAgora(), await outraPagina.ateAgora(), await doLeo.ateAgora()]).toEqual([[], [{ tipo: 'mudou', espaco: esp }], []]);
    papelDoLeo(esp, 'editor');
    // pelo HTTP, avisa todos; o repetido não avisa ninguém
    await mandar(ana.c, e3!);
    await mandar(ana.c, e3!);
    for (const x of [daAna, outraPagina, doLeo]) expect(await x.ateAgora()).toEqual([{ tipo: 'mudou', espaco: esp }]);
    // a presença vai com o envelope, a todos menos o aparelho dela
    const p = envelope({ aparelho: ana.k.aparelho, doc, chave, seq: 0, tipo: 'presenca' });
    expect((await daAna.pedir('POST', 'docs/presenca', { espaco: esp, envelope: paraBase64url(p.bytes) })).dados).toEqual({ ok: true, vale: 30 });
    expect([await daAna.ateAgora(), await outraPagina.ateAgora(), await doLeo.ateAgora()]).toEqual([[], [], [{ tipo: 'presenca', espaco: esp, b: paraBase64url(p.bytes) }]]);
    // quem deixou de ouvir, e quem saiu do espaço
    await outraPagina.ouvir();
    sql(`DELETE FROM doc_membros WHERE conta_id = ${contaDe('leo-x4@exemplo.local')}`);
    await ana.c.pedir('POST', 'docs/apagar', { espaco: esp, doc });
    expect([await daAna.ateAgora(), await outraPagina.ateAgora(), await doLeo.ateAgora()]).toEqual([[{ tipo: 'mudou', espaco: esp }], [], []]);
  });

  it('de um capítulo fechado, quem não o vê não recebe nem o aviso', async () => {
    const esp = novoEspaco();
    const fechado = 'k.00000000000000aa.019c0000-0000-7000-8000-0000000000aa';
    const chave = novaChaveDeDocumento(fechado);
    const [e1, e2] = cadeia(ana.k.aparelho, fechado, chave, 2);
    await enviar(ana.c, esp, [e1!]);
    papelDoLeo(esp, 'escritor', 2);
    const escopos = (e: string) => sql(`UPDATE doc_membros SET escopos = '${e}' WHERE conta_id = ${contaDe('leo-x4@exemplo.local')} AND espaco_id = (SELECT id FROM doc_espacos WHERE nome = '${esp}')`);
    escopos('["capa"]');
    const doLeo = await abrir(leo.k.aparelho);
    await doLeo.ouvir(esp);
    await enviar(ana.c, esp, [e2!]);
    const p = envelope({ aparelho: ana.k.aparelho, doc: fechado, chave, seq: 0, tipo: 'presenca' });
    const avisar = () => ana.c.pedir('POST', 'docs/presenca', { espaco: esp, envelope: paraBase64url(p.bytes) });
    await avisar();
    expect(await doLeo.ateAgora()).toEqual([]);
    escopos('["capa","cap:00000000000000aa"]');
    await avisar();
    expect(await doLeo.ateAgora()).toMatchObject([{ tipo: 'presenca', espaco: esp }]);
  });

  it('o 17º fio do mesmo aparelho fecha o mais antigo', async () => {
    const todos: AparelhoAoVivo[] = [];
    for (let i = 0; i < 17; i++) todos.push(await abrir(ana.k.aparelho));
    expect(await todos[0]!.fechou()).toBe('cheio');
    await todos[16]!.pedir('GET', 'docs/espacos');
    expect([todos.filter((t) => t.fio.aberto()).length, aqui.servidor().aoVivo()]).toEqual([16, 16]);
  });

  describe('o WebSocket', () => {
    const http = (caminho: string, o: { metodo?: string; h?: Record<string, string> } = {}) =>
      new Promise<number>((ok, falhou) => {
        const r = request(`${aqui.raiz()}${caminho}`, { method: o.metodo ?? 'GET', headers: { Connection: 'Upgrade', Upgrade: 'websocket', 'Sec-WebSocket-Version': '13', 'Sec-WebSocket-Key': randomBytes(16).toString('base64'), ...o.h } });
        r.on('response', (x) => (x.resume(), ok(x.statusCode!)));
        r.on('upgrade', (x, s) => (s.destroy(), ok(x.statusCode!)));
        r.on('error', falhou);
        r.end();
      });

    it('só abre em `GET fio`, com o pedido certo', async () => {
      expect(await http('fio')).toBe(101);
      expect(await http('saude')).toBe(404);
      expect(await http('fio', { metodo: 'POST' })).toBe(404);
      expect(await http('fio', { h: { 'Sec-WebSocket-Version': '8' } })).toBe(426);
      expect(await http('fio', { h: { 'Sec-WebSocket-Key': 'curta' } })).toBe(426);
      const r = await fetch(`${aqui.raiz()}fio`);
      expect([r.status, await r.json()]).toEqual([426, { ok: false, erro: 'websocket' }]);
    });

    /** Uma ligação crua, já aceita. */
    const cru = async () => {
      const { hostname, port } = new URL(aqui.raiz());
      const s = connect(Number(port), hostname);
      deixar({ fechar: () => s.destroy() });
      let veio = Buffer.alloc(0);
      s.on('data', (b: Buffer) => (veio = Buffer.concat([veio, b])));
      s.on('error', () => undefined);
      const fechou = new Promise<void>((ok) => s.on('close', () => ok()));
      const daRfc = Buffer.from('the sample nonce').toString('base64'); // por extenso: a varredura de segredos toma o base64 por uma chave
      s.write(`GET /api/v1/fio HTTP/1.1\r\nHost: x\r\nConnection: keep-alive, Upgrade\r\nUpgrade: WebSocket\r\nSec-WebSocket-Version: 13\r\nSec-WebSocket-Key: ${daRfc}\r\n\r\n`);
      await vi.waitFor(() => expect(veio.toString('latin1')).toContain('\r\n\r\n'));
      const cabeca = veio.toString('latin1');
      expect(cabeca).toContain('Sec-WebSocket-Accept: s3pPLMBiTxaQ9kYGzzhZRbK+xOo=\r\n'); // o exemplo da RFC 6455
      veio = veio.subarray(veio.indexOf('\r\n\r\n') + 4);
      return { s, fechou, veio: () => veio };
    };
    const quadro = (um: number, dados: Uint8Array, o: { mascara?: boolean; n?: number } = {}): Buffer => {
      const mascara = o.mascara === false ? null : randomBytes(4);
      const n = o.n ?? dados.length;
      const b = Buffer.alloc(n < 126 ? 2 : 4);
      b[0] = um;
      if (n < 126) b[1] = n;
      else {
        b[1] = 126;
        b.writeUInt16BE(n, 2);
      }
      if (!mascara) return Buffer.concat([b, dados]);
      b[1]! |= 0x80;
      return Buffer.concat([b, mascara, Uint8Array.from(dados, (x, i) => x ^ mascara[i & 3]!)]);
    };
    /** O código do quadro de fechar que chegou. */
    const codigo = (b: Buffer) => (b[0] === 0x88 ? b.readUInt16BE(2) : null);

    it('o quadro fora da regra fecha com o código da RFC', async () => {
      const lixo = randomBytes(60);
      const casos: [string, Buffer, number][] = [
        ['sem máscara', quadro(0x82, lixo, { mascara: false }), 1002],
        ['texto', quadro(0x81, Buffer.from('oi')), 1003],
        ['com compressão', quadro(0xc2, lixo), 1002],
        ['tipo desconhecido', quadro(0x83, lixo), 1002],
        ['continuação do nada', quadro(0x80, lixo), 1002],
        ['ping grande', quadro(0x89, randomBytes(126)), 1002],
        ['ping em partes', quadro(0x09, lixo), 1002],
        ['tamanho escrito errado', Buffer.concat([Buffer.from([0x82, 0xfe, 0, 5]), randomBytes(9)]), 1002],
        ['tamanho de 64 bits', Buffer.concat([Buffer.from([0x82, 0xff]), randomBytes(12)]), 1009],
        ['fechar com código inválido', quadro(0x88, Buffer.from([0x03, 0xec])), 1002],
        ['fechar', quadro(0x88, Buffer.from([0x03, 0xe8])), 1000],
        ['lixo no lugar do aperto', quadro(0x82, lixo), CODIGOS_DO_FIO.formato],
      ];
      for (const [nome, bytes, esperado] of casos) {
        const { s, fechou, veio } = await cru();
        s.write(bytes);
        await fechou;
        expect([nome, codigo(veio())]).toEqual([nome, esperado]);
      }
      expect(aqui.servidor().aoVivo()).toBe(0);
    });

    it('responde ao ping, e junta a mensagem que vem em partes e byte a byte', async () => {
      const { s, fechou, veio } = await cru();
      s.write(quadro(0x89, Buffer.from('oi')));
      await vi.waitFor(() => expect(veio()).toEqual(Buffer.concat([Buffer.from([0x8a, 2]), Buffer.from('oi')])));
      // o começo de um XX em três partes, com um ping no meio
      const comeco = Buffer.concat([Buffer.from([1, 1]), novoParX25519().publica]);
      const tudo = Buffer.concat([quadro(0x02, comeco.subarray(0, 10)), quadro(0x00, comeco.subarray(10, 20)), quadro(0x89, Buffer.from('x')), quadro(0x80, comeco.subarray(20))]);
      for (const b of tudo) s.write(Buffer.from([b]));
      // o pong e a segunda mensagem do XX: a chave passageira, a fixa cifrada e a carga vazia
      await vi.waitFor(() => expect(veio().length).toBe(4 + 3 + 2 + 32 + 48 + 16));
      s.end();
      await fechou;
    });
  });

  // ---------- o caminho `servidor` do app ----------

  const pedirPor = (c: Cliente) => async (m: 'GET' | 'POST', r: string, corpo?: unknown) => (await c.pedir(m, r, corpo)).dados as RespostaDaPonte;
  const ligacaoDe = (ap: Identidade, o: { lembranca?: Lembranca; abrir?: () => ReturnType<typeof soqueteWeb> } = {}) =>
    new LigacaoAoVivo({
      abrir: o.abrir ?? (() => soqueteWeb(enderecoDoFio(aqui.raiz()))),
      eu: ap.endereco,
      chave: { segredo: ap.segredos.cifrar, publica: ap.publicas.cifrar },
      lembranca: o.lembranca ?? lembrancaNaMemoria(),
      esperas: [50],
    });
  const nada = () => ({ mudou: vi.fn(), presenca: vi.fn(), lista: vi.fn(), aoMudar: vi.fn() });

  it('a ligação abre no primeiro uso, guarda a chave do servidor, volta quando cai e fecha no último', async () => {
    const lembranca = lembrancaNaMemoria();
    const l = ligacaoDe(ana.k.aparelho, { lembranca });
    expect(await l.pedir('GET', 'docs/espacos')).toBeNull();
    const [u1, u2] = [nada(), nada()];
    const [a, b] = [deixarUso(l.usar(u1)), deixarUso(l.usar(u2))];
    await vi.waitFor(() => expect(l.aberta()).toBe(true));
    expect([u1.aoMudar.mock.calls.length, u2.aoMudar.mock.calls.length, aqui.servidor().aoVivo()]).toEqual([1, 1, 1]);
    const chave = lembranca.ler(`ekfrase.docs.fio:${ana.k.aparelho.endereco}`);
    expect(chave).toMatch(/^[\w-]{43}$/);
    expect(await l.pedir('GET', 'docs/espacos')).toMatchObject({ ok: true });
    await aqui.desligar();
    await vi.waitFor(() => expect(l.situacao()).toBe('fechada'));
    expect(await l.pedir('GET', 'docs/espacos')).toBeNull();
    await aqui.ligar();
    await vi.waitFor(() => expect(l.aberta()).toBe(true), 5000);
    a.soltar();
    expect(l.aberta()).toBe(true);
    b.soltar();
    await vi.waitFor(() => expect(aqui.servidor().aoVivo()).toBe(0));
    expect(l.situacao()).toBe('fechada');
  });
  const deixarUso = (u: { soltar(): void }) => (deixar({ fechar: () => u.soltar() }), u);

  it('um servidor com outra chave não passa, e o aparelho não lhe mostra a sua', async () => {
    const lembranca = lembrancaNaMemoria();
    const outra = paraBase64url(novoParX25519().publica);
    lembranca.gravar(`ekfrase.docs.fio:${ana.k.aparelho.endereco}`, outra);
    const l = ligacaoDe(ana.k.aparelho, { lembranca });
    const u = nada();
    deixarUso(l.usar(u));
    await vi.waitFor(() => expect(l.situacao()).toBe('servidor-mudou'));
    expect([lembranca.ler(`ekfrase.docs.fio:${ana.k.aparelho.endereco}`), aqui.servidor().aoVivo()]).toEqual([outra, 0]);
    // sem o ao vivo, o caminho segue pelo HTTP e diz o porquê
    const doc = await aparelhoDoApp(ana.c, ana.k.aparelho, ana.k, l);
    await vi.waitFor(() => expect(doc.ponte.capacidade()).toEqual({ disponivel: true, porque: 'servidor-mudou' }));
  });

  /** Um aparelho inteiro do app: o documento, o Sincronizador e o caminho até o servidor. */
  async function aparelhoDoApp(c: Cliente, ap: Identidade, k: Chaves, aoVivo: LigacaoAoVivo | null, o: { espaco?: ReturnType<typeof novoEspacoDaPessoa>; id?: string; outro?: Identidade; aprende?: true } = {}) {
    const espaco = o.espaco ?? novoEspacoDaPessoa(k.pessoa.endereco);
    const id = o.id ?? novoDoc();
    const porteiro = new PorteiroSimples();
    for (const x of [ap, k.aparelho, ...(o.outro ? [o.outro] : [])]) porteiro.apresentar(apresentarAparelho(k.pessoa, x, 'um deles'));
    porteiro.definirPapel(k.pessoa.endereco, 'dono');
    const armazem = new ArmazemMemoria();
    const chaveiro = chaveiroDaPessoa(id, new Map([[1, chaveDeCaixa(k.semente, 1).segredo]]));
    const doc = await Documento.abrir({ id, tipo: 'nota', identidade: ap, chaveiro, porteiro, armazem, agrupar: 5 });
    const rotas: string[] = [];
    const ponte = new TransportePonte({
      pedir: async (m, r, corpo) => {
        rotas.push(`${m} ${r.split('?')[0]}`);
        return pedirPor(c)(m, r, corpo);
      },
      eu: ap.endereco,
      temConta: () => true,
      ...(aoVivo ? { aoVivo } : { acompanhado: 100, sozinho: 100 }),
    });
    const sinc = new Sincronizador({ armazem, abrir: async (qual) => (qual === id ? doc : null), transportes: [ponte], ...(o.aprende ? { bases: { porteiro: () => porteiro } } : {}) });
    sinc.vigiar(doc);
    await sinc.abrirEspaco(espaco.nome, async () => [id], espaco.sal);
    deixar({ fechar: () => sinc.fechar() });
    return { doc, ponte, sinc, espaco, id, rotas, porteiro };
  }

  it('dois aparelhos no mesmo texto se veem na hora, sem consultas curtas', async () => {
    const x = await outroAparelho('ana-x4@exemplo.local', 'senha da Ana X4', ana.k);
    const [l1, l2] = [ligacaoDe(ana.k.aparelho), ligacaoDe(x.ap)];
    const espioes = [vi.spyOn(l1, 'pedir'), vi.spyOn(l2, 'pedir')];
    const a = await aparelhoDoApp(ana.c, ana.k.aparelho, ana.k, l1, { outro: x.ap });
    a.doc.mudar((y) => y.getText('t').insert(0, 'era'));
    await vi.waitFor(() => expect(a.ponte.capacidade().porque).toBe('ao-vivo'));
    const b = await aparelhoDoApp(x.c, x.ap, ana.k, l2, { espaco: a.espaco, id: a.id });
    const texto = (d: Documento) => d.y.getText('t').toString();
    await vi.waitFor(() => expect(texto(b.doc)).toBe('era'));
    await vi.waitFor(() => expect(b.ponte.capacidade().porque).toBe('ao-vivo'));
    await new Promise((ok) => setTimeout(ok, 300));
    // parados, nada vai ao servidor, por nenhum dos caminhos
    for (const e of espioes) e.mockClear();
    a.rotas.length = b.rotas.length = 0;
    await new Promise((ok) => setTimeout(ok, 2500));
    expect([a.rotas, b.rotas, espioes.map((e) => e.mock.calls.length)]).toEqual([[], [], [0, 0]]);
    // cada um escreve, e o outro vê logo
    for (const [de, para] of [[a, b], [b, a]] as const) {
      const comecou = Date.now();
      de.doc.mudar((y) => y.getText('t').insert(y.getText('t').length, ' uma vez'));
      await vi.waitFor(() => expect(texto(para.doc)).toBe(texto(de.doc)), { interval: 5 });
      expect(Date.now() - comecou).toBeLessThan(1000);
    }
    // e a presença, com a última posição mesmo quando ela muda depressa
    for (let i = 0; i < 20; i++) a.doc.presenca.definir({ pos: i });
    await vi.waitFor(() => expect(b.doc.presenca.outros().map((o) => o.estado)).toEqual([{ pos: 19 }]), { interval: 5 });
    expect(espioes[0]!.mock.calls.filter(([, r]) => r === 'docs/presenca').length).toBeLessThanOrEqual(2);
    a.doc.presenca.definir(null);
    await vi.waitFor(() => expect(b.doc.presenca.outros()).toEqual([]), { interval: 5 });
    expect([...a.rotas, ...b.rotas]).toEqual([]); // tudo foi pelo fio
  });

  it('o que um aparelho novo escreveu aparece assim que o outro o conhece, sem escrever nem recarregar', async () => {
    const x = await outroAparelho('ana-x4@exemplo.local', 'senha da Ana X4', ana.k);
    const a = await aparelhoDoApp(ana.c, ana.k.aparelho, ana.k, ligacaoDe(ana.k.aparelho), { aprende: true });
    a.doc.mudar((y) => y.getText('t').insert(0, 'era'));
    await vi.waitFor(() => expect(a.ponte.capacidade().porque).toBe('ao-vivo'));
    const b = await aparelhoDoApp(x.c, x.ap, ana.k, ligacaoDe(x.ap), { espaco: a.espaco, id: a.id });
    const texto = (d: Documento) => d.y.getText('t').toString();
    await vi.waitFor(() => expect(texto(b.doc)).toBe('era'));
    b.doc.mudar((y) => y.getText('t').insert(3, ' uma vez'));
    await vi.waitFor(() => expect(sql(`SELECT COUNT(*) FROM doc_envelopes WHERE doc = '${a.id}'`)).toBe('2'));
    await new Promise((ok) => setTimeout(ok, 300));
    expect(texto(a.doc)).toBe('era'); // chegou, mas ninguém sabe de quem é
    a.porteiro.apresentar(apresentarAparelho(ana.k.pessoa, x.ap, 'Novo'));
    await vi.waitFor(() => expect(texto(a.doc)).toBe('era uma vez'), 5000);
  });

  it('quem abre depois já vê quem estava presente', async () => {
    const x = await outroAparelho('ana-x4@exemplo.local', 'senha da Ana X4', ana.k);
    const a = await aparelhoDoApp(ana.c, ana.k.aparelho, ana.k, ligacaoDe(ana.k.aparelho));
    a.doc.mudar((y) => y.getText('t').insert(0, 'oi'));
    await vi.waitFor(async () => expect((await ana.c.pedir('GET', `docs/fronteira?espaco=${a.espaco.nome}`)).dados['ok']).toBe(true));
    a.doc.presenca.definir({ onde: 'aqui' });
    await vi.waitFor(async () => expect((await ana.c.pedir('GET', `docs/presenca?espaco=${a.espaco.nome}`)).dados['presenca']).toHaveLength(1));
    const b = await aparelhoDoApp(x.c, x.ap, ana.k, ligacaoDe(x.ap), { espaco: a.espaco, id: a.id });
    await vi.waitFor(() => expect(b.doc.presenca.outros().map((o) => o.estado)).toEqual([{ onde: 'aqui' }]));
  });

  it('o fio que cai no meio de um envio não perde nem repete nada: o pedido vai pelo HTTP', async () => {
    const x = await outroAparelho('ana-x4@exemplo.local', 'senha da Ana X4', ana.k);
    let cortar = false;
    // um caminho que corta na hora do próximo pedido, depois de ele chegar ao servidor
    const soquete = () => {
      const w = soqueteWeb(enderecoDoFio(aqui.raiz()));
      return {
        ...w,
        mandar: (b: Uint8Array) => {
          w.mandar(b);
          if (cortar) {
            cortar = false;
            w.fechar(1000);
          }
        },
      };
    };
    const l = ligacaoDe(ana.k.aparelho, { abrir: soquete });
    const a = await aparelhoDoApp(ana.c, ana.k.aparelho, ana.k, l);
    a.doc.mudar((y) => y.getText('t').insert(0, 'um'));
    await vi.waitFor(() => expect(a.ponte.capacidade().porque).toBe('ao-vivo'));
    const b = await aparelhoDoApp(x.c, x.ap, ana.k, null, { espaco: a.espaco, id: a.id });
    a.rotas.length = 0;
    cortar = true;
    a.doc.mudar((y) => y.getText('t').insert(2, ' dois'));
    await vi.waitFor(() => expect(a.rotas).toContain('POST docs/enviar'));
    await vi.waitFor(() => expect(l.aberta()).toBe(true), 5000);
    a.doc.mudar((y) => y.getText('t').insert(7, ' três'));
    await vi.waitFor(() => expect(b.doc.y.getText('t').toString()).toBe('um dois três'), 10_000);
    expect(sql(`SELECT COUNT(*) FROM doc_envelopes WHERE doc = '${a.id}'`)).toBe('3');
  });

  it('só com o fio, sem o HTTP, também sincroniza', async () => {
    const x = await outroAparelho('ana-x4@exemplo.local', 'senha da Ana X4', ana.k);
    const semHttp = { pedir: async () => ({ status: 0, dados: { ok: false, erro: 'rede' } }) } as unknown as Cliente;
    const a = await aparelhoDoApp(semHttp, ana.k.aparelho, ana.k, ligacaoDe(ana.k.aparelho));
    a.doc.mudar((y) => y.getText('t').insert(0, 'sem sessão'));
    await vi.waitFor(() => expect(a.ponte.capacidade().porque).toBe('ao-vivo'), 5000);
    const b = await aparelhoDoApp(semHttp, x.ap, ana.k, ligacaoDe(x.ap), { espaco: a.espaco, id: a.id });
    await vi.waitFor(() => expect(b.doc.y.getText('t').toString()).toBe('sem sessão'), 5000);
  });
});
