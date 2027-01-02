// SPDX-License-Identifier: MPL-2.0
/**
 * O e-mail do Servidor Ekfrase: o `email.json`, a carta, e o SMTP contra um servidor de e-mail de mentira neste computador
 * (em claro, e cifrado com um certificado feito na hora pelo `openssl`; sem ele, os cifrados são pulados).
 */
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { createServer, type AddressInfo, type Socket } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer as criarCifrado, getCACertificates, setDefaultCACertificates, TLSSocket } from 'node:tls';
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';
import { assinarMudancaDeConta } from '@ekfrase/identidade';
import { dataEscrita, lerOpcoesDeEmail } from '../sistema/servidor/src/correio.ts';
import { criarServidor } from '../sistema/servidor/src/index.ts';
import { escrever, temaDo } from '../sistema/servidor/src/mensagem.ts';
import { mandarPorSmtp, montarCarta, type Carta, type Smtp } from '../sistema/servidor/src/smtp.ts';
import { Cliente, fazerChaves } from './apoio-protocolo.ts';
import { sqlNoServidor } from './sql-do-servidor.ts';

const pasta = mkdtempSync(join(tmpdir(), 'ekfrase-servidor-email-'));
afterAll(() => rmSync(pasta, { recursive: true, force: true }));

const CARTA: Carta = { para: 'ana@exemplo.local', nome: 'Ekfrase', assunto: 'Olá', texto: 'Uma linha.\n.\n..duas\nação', html: '<p>ação</p>' };
const fechar: (() => void)[] = [];
afterEach(() => {
  for (const f of fechar.splice(0)) f();
});

interface Falso {
  readonly porta: number;
  /** O que chegou, uma linha por vez, e se já estava cifrado. */
  readonly linhas: { readonly linha: string; readonly cifrado: boolean }[];
}
interface Jeito {
  /** O que ele responde a um comando, no lugar do de sempre. */
  readonly responde?: Readonly<Record<string, string>>;
  readonly cifrado?: 'ssl' | 'tls';
  readonly certificado?: { readonly key: string; readonly cert: string };
}

/** Um servidor SMTP que só anota. */
function smtpDeMentira(j: Jeito = {}): Promise<Falso> {
  const linhas: Falso['linhas'] = [];
  const conversar = (s: Socket, cifrado: boolean, saudar: boolean) => {
    let resto = '';
    let nosDados = false;
    let naSenha = 0;
    const dizer = (t: string) => void s.write(`${t}\r\n`);
    s.on('error', () => undefined);
    s.on('data', (d) => {
      resto += d.toString('latin1');
      for (let i = resto.indexOf('\r\n'); i >= 0; i = resto.indexOf('\r\n')) {
        const linha = resto.slice(0, i);
        resto = resto.slice(i + 2);
        linhas.push({ linha, cifrado });
        if (nosDados) {
          if (linha === '.') {
            nosDados = false;
            dizer('250 ok');
          }
          continue;
        }
        if (naSenha > 0) {
          naSenha--;
          dizer(naSenha === 1 ? '334 UGFzc3dvcmQ6' : (j.responde?.['senha'] ?? '235 ok'));
          continue;
        }
        const comando = linha.split(' ')[0]!.toUpperCase();
        const outra = j.responde?.[comando];
        if (outra !== undefined) dizer(outra);
        else if (comando === 'EHLO') dizer('250-mentira\r\n250-SIZE 1000000\r\n250 AUTH LOGIN');
        else if (comando === 'STARTTLS') {
          // a resposta em claro colada na de antes: quem ouve tem de jogar fora
          s.write('220 pode\r\n250 enfiada no meio\r\n');
          s.removeAllListeners('data');
          conversar(new TLSSocket(s, { isServer: true, ...j.certificado }), true, false);
          return;
        } else if (comando === 'AUTH') {
          naSenha = 2;
          dizer('334 VXNlcm5hbWU6');
        } else if (comando === 'DATA') {
          nosDados = true;
          dizer('354 manda');
        } else if (comando === 'QUIT') s.end('221 tchau\r\n');
        else dizer('250 ok');
      }
    });
    if (saudar) dizer('220 mentira');
  };
  const http = j.cifrado === 'ssl' ? criarCifrado({ ...j.certificado }, (s) => conversar(s, true, true)) : createServer((s) => conversar(s, false, true));
  http.on('tlsClientError', () => undefined);
  fechar.push(() => void http.close());
  return new Promise((ok) => http.listen(0, '127.0.0.1', () => ok({ porta: (http.address() as AddressInfo).port, linhas })));
}

const paraEle = (f: Falso, mais: Partial<Smtp> = {}): Smtp => ({ host: '127.0.0.1', porta: f.porta, seguranca: 'nenhuma', remetente: 'servidor@exemplo.local', ...mais });
const textos = (f: Falso) => f.linhas.map((l) => l.linha);

describe('a carta', () => {
  it('os acentos vão em pedaços curtos, e uma quebra de linha não vira outro cabeçalho', () => {
    const carta = montarCarta('servidor@exemplo.local', { ...CARTA, assunto: `Ação ${'coração '.repeat(20)}\r\nBcc: todos@exemplo.local`, nome: 'Fulano\nX: y' });
    const [cabecalhos] = carta.split('\r\n\r\n');
    expect(cabecalhos).not.toMatch(/^(Bcc|X):/m);
    for (const l of cabecalhos!.split('\r\n')) expect(l.length, l).toBeLessThanOrEqual(120);
    const assunto = /^Subject: ((?:.*\r\n )*.*)$/m.exec(cabecalhos!)![1]!;
    const lido = assunto.split('\r\n ').map((p) => Buffer.from(/^=\?UTF-8\?B\?(.*)\?=$/.exec(p)![1]!, 'base64').toString()).join('');
    expect(lido).toBe(`Ação ${'coração '.repeat(20)} Bcc: todos@exemplo.local`);
    expect(carta.split('\r\n').every((l) => l.length <= 998)).toBe(true);
  });

  it('o nome da pessoa não vira HTML, e o rodapé diz que servidor é este', () => {
    const c = escrever(
      { para: 'a@b.com', tema: temaDo('notas'), idioma: 'pt-BR', tipo: 'redefinir', p: { nome: '<img src=x onerror=alert(1)>', minutos: 60, quando: '' }, paragrafos: ['redefinir.ola', 'redefinir.texto'], link: 'https://site.teste/notas/redefinir/abc' },
      'https://site.teste',
      'Escola <b>X</b>',
    );
    expect(c.html).not.toContain('<img src=x');
    expect(c.html).not.toContain('<b>X</b>');
    expect(c.texto).toContain('Enviada por Escola <b>X</b>, um servidor Ekfrase independente do ekfrase.com.');
    expect(c.texto).toContain('https://site.teste/notas/redefinir/abc');
    expect(`${c.assunto}${c.texto}${c.html}`).not.toMatch(/\{\w+\}/);
  });

  it('nenhum aviso sai com um {parâmetro} sem valor ou uma chave sem texto, nos dois idiomas', () => {
    const p = { nome: 'Ana', quando: '25/12/2026 14:30', minutos: 60, horas: 24, dias: 7, email: 'a@b.com', aparelho: 'Celular', para: 'https://ekfrase.com/' };
    const tipos: Record<string, string[]> = {
      redefinir: ['ola', 'texto', 'nao_fui'],
      senha_trocada: ['ola', 'texto', 'nao_fui'],
      excluir: ['ola', 'texto', 'volta', 'nao_fui'],
      confirmar_email: ['ola', 'texto_servidor', 'nao_fui'],
      email_novo: ['ola', 'texto', 'nao_fui'],
      email_trocado: ['ola', 'texto', 'nao_fui'],
      email_ja_usado: ['ola', 'texto', 'nao_fui'],
      conta_mudou: ['ola', 'texto', 'nao_fui'],
    };
    for (const idioma of ['pt-BR', 'en']) {
      for (const [tipo, partes] of Object.entries(tipos)) {
        const c = escrever({ para: 'a@b.com', tema: temaDo('ekfrase'), idioma, tipo, p, paragrafos: partes.map((x) => `${tipo}.${x}`), link: 'https://site.teste/' }, 'https://site.teste', 'Casa');
        expect(`${c.assunto}\n${c.texto}`, `${idioma} ${tipo}`).not.toMatch(/\{\w+\}|\w+_\w+\.\w+|(^|\n)\w+\.\w+(\n|$)/);
      }
    }
  });
});

describe('o SMTP', () => {
  it('manda a carta inteira, com o ponto do começo da linha dobrado', async () => {
    const f = await smtpDeMentira();
    await mandarPorSmtp(paraEle(f), 'site.teste', CARTA);
    const l = textos(f);
    expect(l.slice(0, 4)).toEqual(['EHLO site.teste', 'MAIL FROM:<servidor@exemplo.local>', 'RCPT TO:<ana@exemplo.local>', 'DATA']);
    expect(l.some((x) => x.startsWith('AUTH'))).toBe(false);
    const dados = l.slice(4, l.indexOf('.'));
    const partes = dados.join('\n').split(/--ekfrase-[0-9a-f]+(?:--)?\n?/);
    const conteudo = (x: string) => Buffer.from(x.slice(x.indexOf('\n\n')).replace(/\s/g, ''), 'base64').toString();
    expect(conteudo(partes[1]!)).toBe(CARTA.texto);
    expect(conteudo(partes[2]!)).toBe(CARTA.html);
  });

  it('o usuário e a senha vão no AUTH LOGIN; a recusa vira erro com o que o servidor disse', async () => {
    const f = await smtpDeMentira();
    await mandarPorSmtp(paraEle(f, { usuario: 'eu', senha: 'segredo do teste' }), 'site.teste', CARTA);
    expect(textos(f).slice(1, 4)).toEqual(['AUTH LOGIN', Buffer.from('eu').toString('base64'), Buffer.from('segredo do teste').toString('base64')]);
    const nega = await smtpDeMentira({ responde: { senha: '535 senha errada' } });
    await expect(mandarPorSmtp(paraEle(nega, { usuario: 'eu', senha: 'x' }), 'site.teste', CARTA)).rejects.toThrow('535 senha errada');
    const naoConhece = await smtpDeMentira({ responde: { RCPT: '550-não\r\n550 existe' } });
    await expect(mandarPorSmtp(paraEle(naoConhece), 'site.teste', CARTA)).rejects.toThrow(/550/);
    expect(textos(naoConhece)).not.toContain('DATA');
  });

  it('sem o STARTTLS que se pediu, para antes da senha', async () => {
    const f = await smtpDeMentira({ responde: { STARTTLS: '502 não tem' } });
    await expect(mandarPorSmtp(paraEle(f, { seguranca: 'tls', usuario: 'eu', senha: 'x' }), 'site.teste', CARTA)).rejects.toThrow('502');
    expect(textos(f)).toEqual(['EHLO site.teste', 'STARTTLS']);
  });

  it('quem não fala SMTP, ou não atende, vira erro', async () => {
    const mudo = createServer((s) => void s.on('error', () => undefined).end('oi\r\n'));
    fechar.push(() => void mudo.close());
    const porta = await new Promise<number>((ok) => mudo.listen(0, '127.0.0.1', () => ok((mudo.address() as AddressInfo).port)));
    await expect(mandarPorSmtp(paraEle({ porta, linhas: [] }), 'x', CARTA)).rejects.toThrow('a conexão caiu');
    await new Promise<void>((ok) => mudo.close(() => ok()));
    await expect(mandarPorSmtp(paraEle({ porta, linhas: [] }), 'x', CARTA)).rejects.toThrow(/ECONNREFUSED/);
  });

  // a chave privada nasce aqui e morre com a pasta: nenhuma vai ao Git
  const chave = join(pasta, 'chave.pem');
  const cert = join(pasta, 'certificado.pem');
  const comOpenssl = (programa: string) =>
    spawnSync(programa, ['req', '-x509', '-newkey', 'ec', '-pkeyopt', 'ec_paramgen_curve:prime256v1', '-nodes', '-days', '2', '-subj', '/CN=localhost', '-addext', 'subjectAltName=IP:127.0.0.1', '-keyout', chave, '-out', cert], {
      env: { ...process.env, MSYS_NO_PATHCONV: '1' },
    }).status === 0;
  // no Windows, o que vem com o Git
  const temOpenssl = ['openssl', 'C:/Program Files/Git/ucrt64/bin/openssl.exe', 'C:/Program Files/Git/mingw64/bin/openssl.exe'].some(comOpenssl);

  describe.skipIf(!temOpenssl)('cifrado', () => {
    const certificado = () => ({ key: readFileSync(chave, 'utf8'), cert: readFileSync(cert, 'utf8') });
    const deFabrica = getCACertificates('default');
    afterEach(() => setDefaultCACertificates(deFabrica));

    it.each(['ssl', 'tls'] as const)('%s: com um certificado que ninguém assinou, a senha não vai', async (seguranca) => {
      const f = await smtpDeMentira({ cifrado: seguranca, certificado: certificado() });
      await expect(mandarPorSmtp(paraEle(f, { seguranca, usuario: 'eu', senha: 'x' }), 'site.teste', CARTA)).rejects.toThrow(/self-signed/);
      expect(textos(f).some((l) => l.startsWith('AUTH'))).toBe(false);
    });

    it.each(['ssl', 'tls'] as const)('%s: com um certificado que vale, tudo o que importa vai cifrado', async (seguranca) => {
      setDefaultCACertificates([...deFabrica, certificado().cert]);
      const f = await smtpDeMentira({ cifrado: seguranca, certificado: certificado() });
      await mandarPorSmtp(paraEle(f, { seguranca, usuario: 'eu', senha: 'x' }), 'site.teste', CARTA);
      expect(f.linhas.filter((l) => !l.cifrado).map((l) => l.linha)).toEqual(seguranca === 'tls' ? ['EHLO site.teste', 'STARTTLS'] : []);
      expect(textos(f)).toContain('AUTH LOGIN');
      expect(textos(f)).toContain('.');
    });
  });

  it('pelo servidor: a resposta não espera o e-mail, desligar espera, e o que falha não aparece para quem pediu', async () => {
    const f = await smtpDeMentira();
    const erros: unknown[] = [];
    const s = criarServidor({ arquivo: join(pasta, 'pelo-servidor', 'ekfrase.db'), nome: 'Casa', email: { site: 'https://site.teste', envio: paraEle(f) }, aoErrar: (e) => erros.push(e) });
    const { porta } = await s.ligar(0);
    const c = new Cliente(`http://127.0.0.1:${porta}/api/v1/`);
    await c.pedir('GET', 'conta/eu');
    const { chaves } = await fazerChaves(c, 'uma senha');
    await c.pedir('POST', 'conta/criar', { nome: 'Ana', email: 'ana@exemplo.local', codigo: s.codigo(), chaves });
    expect((await c.pedir('POST', 'conta/esqueci', { email: 'ana@exemplo.local', app: 'writer', idioma: 'en' })).dados).toEqual({ ok: true });
    await s.desligar();
    expect(textos(f)).toContain('RCPT TO:<ana@exemplo.local>');
    expect(textos(f)).toContain('.');
    expect(erros).toEqual([]);
  });

  it('a conta que mudou de servidor: o aviso chega ao e-mail dela e diz aonde ela foi', async () => {
    const f = await smtpDeMentira();
    const s = criarServidor({ arquivo: join(pasta, 'mudou', 'ekfrase.db'), nome: 'Casa', email: { site: 'https://site.teste', envio: paraEle(f) } });
    const { porta } = await s.ligar(0);
    const c = new Cliente(`http://127.0.0.1:${porta}/api/v1/`);
    await c.pedir('GET', 'conta/eu');
    const { chaves, pessoa } = await fazerChaves(c, 'uma senha');
    await c.pedir('POST', 'conta/criar', { nome: 'Ana', email: 'ana@exemplo.local', codigo: s.codigo(), chaves });
    const desafio = String((await c.pedir('POST', 'chaves/desafio', {})).dados['desafio']);
    const pedido = assinarMudancaDeConta(pessoa, { servidor: c.servidor, para: 'https://ekfrase.com/', desafio });
    expect((await c.pedir('POST', 'conta/mudar', { pedido })).dados).toEqual({ ok: true, mudou_para: 'https://ekfrase.com/' });
    await s.desligar();
    const l = textos(f);
    expect(l.filter((x) => x.startsWith('RCPT'))).toEqual(['RCPT TO:<ana@exemplo.local>']);
    const blocos = l.join('\n').split(/--ekfrase-[0-9a-f]+(?:--)?\n?/);
    const texto = Buffer.from(blocos[1]!.slice(blocos[1]!.indexOf('\n\n')).replace(/\s/g, ''), 'base64').toString();
    expect(texto).toContain('passou para https://ekfrase.com/.');
  });

  it('quem tomou a conta e trocou o e-mail não a leva para outro servidor enquanto o "não fui eu" do dono vale', async () => {
    const f = await smtpDeMentira();
    const arquivo = join(pasta, 'tomada', 'ekfrase.db');
    const s = criarServidor({ arquivo, nome: 'Casa', email: { site: 'https://site.teste', envio: paraEle(f) } });
    const { porta } = await s.ligar(0);
    const c = new Cliente(`http://127.0.0.1:${porta}/api/v1/`);
    await c.pedir('GET', 'conta/eu');
    const { chaves, pessoa } = await fazerChaves(c, 'uma senha');
    await c.pedir('POST', 'conta/criar', { nome: 'Ana', email: 'ana@exemplo.local', codigo: s.codigo(), chaves });
    const mudar = async () => {
      const desafio = String((await c.pedir('POST', 'chaves/desafio', {})).dados['desafio']);
      return c.pedir('POST', 'conta/mudar', { pedido: assinarMudancaDeConta(pessoa, { servidor: c.servidor, para: 'https://ekfrase.com/', desafio }) });
    };
    /** O código do link do último e-mail para este endereço (o servidor manda depois da resposta). */
    const codigoPara = async (email: string) => {
      const deste = () => textos(f).join('\n').split('RCPT TO:').filter((x) => x.startsWith(`<${email}>`)).at(-1) ?? '';
      await vi.waitFor(() => expect(deste()).toMatch(/\n\.(\n|$)/));
      const bloco = deste().split(/--ekfrase-[0-9a-f]+(?:--)?\n?/)[1]!;
      return /[0-9a-f]{64}/.exec(Buffer.from(bloco.slice(bloco.indexOf('\n\n')).replace(/\s/g, ''), 'base64').toString())![0];
    };

    expect((await c.pedir('POST', 'conta/perfil', { nome: 'Ana', email: 'ladrao@exemplo.local', entrar_atual: chaves.entrar })).dados['ok']).toBe(true);
    expect((await c.pedir('POST', 'conta/cadastro', { codigo: await codigoPara('ladrao@exemplo.local') })).dados['ok']).toBe(true);
    const r = await mudar();
    expect(r).toEqual({ status: 409, dados: { ok: false, erro: 'email_recente', ate: expect.any(Number) } });
    expect(Number(r.dados['ate']) - Date.now()).toBeGreaterThan(6.9 * 86_400_000);

    // o dono desfaz a troca pelo link que recebeu, e a conta está onde estava
    expect((await c.pedir('POST', 'conta/cadastro', { codigo: await codigoPara('ana@exemplo.local') })).dados['ok']).toBe(true);
    expect(sqlNoServidor(arquivo, 'SELECT email FROM contas')).toBe('ana@exemplo.local');
    await s.desligar();
  });
});

describe('o email.json', () => {
  const bom = { site: 'https://escola.exemplo/', host: 'smtp.exemplo.com', usuario: 'Aviso@Exemplo.com', senha: 'x' };

  it('o mínimo: o remetente é o usuário, e a porta de sempre é a cifrada', () => {
    expect(lerOpcoesDeEmail(bom)).toEqual({
      site: 'https://escola.exemplo',
      envio: { host: 'smtp.exemplo.com', porta: 465, seguranca: 'ssl', remetente: 'aviso@exemplo.com', usuario: 'Aviso@Exemplo.com', senha: 'x' },
    });
    expect(lerOpcoesDeEmail({ ...bom, porta: 587 }).envio).toMatchObject({ seguranca: 'tls' });
    expect(lerOpcoesDeEmail({ site: 'http://10.0.0.5:4747', host: 'localhost', porta: 25, seguranca: 'nenhuma', remetente: 'eu@exemplo.com' })).toEqual({
      site: 'http://10.0.0.5:4747',
      envio: { host: 'localhost', porta: 25, seguranca: 'nenhuma', remetente: 'eu@exemplo.com' },
    });
  });

  it('o que não serve diz qual campo, sem repetir a senha', () => {
    const casos: [string, unknown][] = [
      ['site', null],
      ['site', { ...bom, site: undefined }],
      ['site', { ...bom, site: 'escola.exemplo' }],
      ['site', { ...bom, site: 'javascript:alert(1)' }],
      ['site', { ...bom, site: 'https://escola.exemplo/ekfrase' }],
      ['host', { ...bom, host: '' }],
      ['host', { ...bom, host: 'smtp\r\nRCPT' }],
      ['porta', { ...bom, porta: '465' }],
      ['porta', { ...bom, porta: 70000 }],
      ['seguranca', { ...bom, seguranca: 'sim' }],
      ['seguranca', { ...bom, seguranca: 'nenhuma' }],
      ['senha', { ...bom, senha: undefined }],
      ['remetente', { ...bom, usuario: 'so-o-nome' }],
      ['remetente', { ...bom, remetente: 'a@b.com>\r\nRCPT TO:<c@d.com' }],
    ];
    for (const [campo, x] of casos) {
      expect(() => lerOpcoesDeEmail(x), JSON.stringify(x)).toThrow(`email.json, "${campo}":`);
    }
    expect(() => lerOpcoesDeEmail({ ...bom, host: '', senha: 'segredo-do-teste' })).not.toThrow(/segredo-do-teste/);
  });

  it('a data dos avisos', () => {
    expect(dataEscrita(new Date(2026, 0, 5, 9, 7))).toBe('05/01/2026 09:07');
  });
});
