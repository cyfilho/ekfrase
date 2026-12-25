// SPDX-License-Identifier: MPL-2.0
/**
 * A bateria comum da conta (X13-1; não é um arquivo de teste): os mesmos pedidos e as mesmas respostas na ponte PHP
 * (`ponte.test.ts`) e no Servidor Ekfrase (`servidor.test.ts`). O que um dos dois faz a mais fica no teste dele.
 */
import { randomBytes } from 'node:crypto';
import {
  apresentarAparelho,
  assinarCofre,
  declararCaixa,
  derivarDaSenha,
  emitirCertificado,
  paraBase64url as b64,
  provarSessao,
  type ParametrosDaSenha,
} from '@ekfrase/identidade';
import { beforeEach, describe, expect, it } from 'vitest';
import { Cliente, fazerChaves } from './apoio-protocolo.ts';

export interface Alvo {
  readonly raiz: string;
  /** O que este servidor pede a mais para criar conta (o código, no Servidor Ekfrase). */
  readonly criar?: Readonly<Record<string, unknown>>;
  /** Uma consulta direto no banco, no SQL do MariaDB; responde como o `mysql -N` (colunas com tabulação). */
  sql(q: string): string;
}

const SENHA = 'a senha da bateria';
const HEX64 = /^[0-9a-f]{64}$/;
type Dados = Record<string, unknown>;

export function bateriaDaConta(alvo: () => Alvo): void {
  /** Cada rodada tem os seus e-mails: o banco da ponte é o mesmo dos outros blocos. */
  const rodada = randomBytes(4).toString('hex');
  const email = (nome: string) => `${nome}-${rodada}@exemplo.local`;
  const novo = async () => {
    const c = new Cliente(alvo().raiz);
    await c.pedir('GET', 'conta/eu');
    return c;
  };
  const pedirCriar = (c: Cliente, nome: string, chaves: unknown, mais: Dados = {}) =>
    c.pedir('POST', 'conta/criar', { nome: `Pessoa ${nome}`, email: email(nome), idioma: 'pt-BR', ...alvo().criar, chaves, ...mais });
  const criar = async (nome: string) => {
    const c = await novo();
    const k = await fazerChaves(c.desafio, SENHA);
    const r = await pedirCriar(c, nome, k.chaves);
    expect(r.dados, JSON.stringify(r.dados)).toMatchObject({ ok: true });
    return { c, k, r, entrar: k.chaves.entrar };
  };
  const contaDe = async (c: Cliente) => (await c.pedir('GET', 'conta/eu')).dados['conta'];

  beforeEach(() => {
    alvo().sql('DELETE FROM tentativas_entrada');
  });

  describe('antes de entrar', () => {
    it('saude e escrita/servidor respondem sem abrir sessão nem mandar cookie', async () => {
      const saude = await fetch(`${alvo().raiz}saude`);
      expect(await saude.json()).toMatchObject({ ok: true, versao: expect.any(String), sodium: true });
      const servidor = await fetch(`${alvo().raiz}escrita/servidor`);
      expect(await servidor.json()).toMatchObject({ ok: true, nome: expect.any(String), versaoProtocolo: 1, aceitaCadastro: true });
      for (const r of [saude, servidor]) {
        expect(r.headers.getSetCookie()).toEqual([]);
        expect(r.headers.get('content-type')).toBe('application/json; charset=utf-8');
        expect(r.headers.get('cache-control')).toBe('no-store');
      }
    });

    it('a rota que não existe, ou com o método errado, é "rota"', async () => {
      const c = await novo();
      for (const r of [await c.pedir('GET', 'nao/existe'), await c.pedir('GET', 'conta/entrar'), await c.pedir('POST', 'saude', {})]) {
        expect([r.status, r.dados]).toEqual([404, { ok: false, erro: 'rota' }]);
      }
    });

    it('conta/eu sem login: ninguém, um CSRF e um desafio; o cookie da sessão não se lê na página', async () => {
      const r = await fetch(`${alvo().raiz}conta/eu`);
      const d = (await r.json()) as Dados;
      expect(d).toMatchObject({ ok: true, conta: null, csrf: expect.stringMatching(HEX64), desafio: expect.stringMatching(HEX64) });
      const cookies = r.headers.getSetCookie();
      expect(cookies).toHaveLength(1);
      expect(cookies[0]).toMatch(/^ekfrase=[^;]+;/);
      expect(cookies[0]).toMatch(/; *path=\/(;|$)/i);
      expect(cookies[0]).toMatch(/; *HttpOnly/i);
      expect(cookies[0]).toMatch(/; *SameSite=Lax/i);
    });

    it('a mesma sessão guarda o CSRF e o desafio', async () => {
      const c = await novo();
      const [csrf, desafio] = [c.csrf, c.desafio];
      const outra = await c.pedir('GET', 'conta/eu');
      expect(outra.dados).toMatchObject({ csrf, desafio });
    });

    it('todo POST sem o CSRF certo é recusado, e a recusa traz o certo', async () => {
      const c = await novo();
      const certo = c.csrf;
      for (const rota of ['conta/entrar', 'conta/criar', 'conta/parametros', 'conta/sair']) {
        const sem = await c.pedir('POST', rota, { email: email('x') }, true);
        expect([sem.status, sem.dados]).toEqual([403, { ok: false, erro: 'csrf', csrf: certo }]);
      }
      c.csrf = '0'.repeat(64);
      expect((await c.pedir('POST', 'conta/entrar', {})).dados['erro']).toBe('csrf');
    });

    it('os parâmetros da senha não dizem se o e-mail tem conta', async () => {
      const { k } = await criar('parametros');
      const c = await novo();
      const pedir = async (e: string) => (await c.pedir('POST', 'conta/parametros', { email: e })).dados;
      expect(await pedir('')).toEqual({ ok: false, erro: 'vazio' });
      expect(await pedir(` ${email('parametros').toUpperCase()} `)).toEqual({ ok: true, kdf: k.kdf, antigo: false });
      const falso = await pedir(email('ninguem'));
      // a ordem dos campos também diria
      const campos = (r: Dados) => Object.keys(r['kdf'] as Dados);
      expect(campos(falso)).toEqual(campos(await pedir(email('parametros'))));
      expect(falso).toEqual({ ok: true, kdf: { alg: 'argon2id', m: 19456, t: 2, p: 1, sal: expect.stringMatching(/^[A-Za-z0-9_-]{22}$/) }, antigo: false });
      expect(Object.keys(falso['kdf'] as Dados).sort()).toEqual(Object.keys(k.kdf).sort());
      expect(await pedir(email('ninguem'))).toEqual(falso);
      expect(await pedir(email('outro'))).not.toEqual(falso);
    });
  });

  describe('criar a conta', () => {
    it('cria na hora, já dentro dela, com as chaves e o aparelho', async () => {
      const { c, k, r } = await criar('ana');
      const conta = { id: expect.any(Number), nome: 'Pessoa ana', email: email('ana'), email_confirmado: false, papeis: [], organizacoes: [], equipe: false };
      expect(r.dados).toEqual({ ok: true, modo: 'direto', conta, csrf: expect.stringMatching(HEX64), chaves: expect.any(Object) });
      expect(r.dados['chaves']).toEqual({
        antiga: false,
        kdf: k.kdf,
        pessoa: { endereco: k.pessoa.endereco, assinar: b64(k.pessoa.publicas.assinar), cifrar: b64(k.pessoa.publicas.cifrar) },
        cofre: k.chaves.cofre,
        trancado: false,
        redefinida_em: null,
        espera_ate: null,
        caixa: k.chaves.caixa,
        geracao: 1,
        kit_conferido: false,
        aparelho: k.aparelho.endereco,
        desafio: expect.stringMatching(HEX64),
      });
      expect(await contaDe(c)).toEqual(conta);
      expect(c.lembrar).toMatch(/^ekfrase_lembrar=[0-9a-f]{24}(:|%3A)[0-9a-f]{64}$/);
    });

    it('entrar numa conta troca a sessão, o CSRF e o desafio', async () => {
      const c = await novo();
      const antes = { cookie: c.cookie, csrf: c.csrf, desafio: c.desafio };
      const k = await fazerChaves(c.desafio, SENHA);
      expect((await pedirCriar(c, 'troca', k.chaves)).dados['ok']).toBe(true);
      expect(c.cookie).not.toBe(antes.cookie);
      expect(c.csrf).not.toBe(antes.csrf);
      expect(c.desafio).not.toBe(antes.desafio);
      const velho = new Cliente(alvo().raiz);
      velho.cookie = antes.cookie;
      expect(await contaDe(velho)).toBeNull();
    });

    it('nem a senha nem a chave de entrar ficam no banco', async () => {
      const { entrar } = await criar('guardada');
      const guardado = alvo().sql(`SELECT senha_hash FROM contas WHERE email = '${email('guardada')}'`);
      expect(guardado.length).toBeGreaterThan(40);
      expect(guardado).not.toContain(entrar);
    });

    it('recusa o nome e o e-mail que não servem, o robô e o app de antes', async () => {
      const c = await novo();
      const { chaves } = await fazerChaves(c.desafio, SENHA);
      const erro = async (mais: Dados) => (await pedirCriar(c, 'recusada', chaves, mais)).dados['erro'];
      expect(await erro({ nome: '  ' })).toBe('vazio');
      expect(await erro({ email: '' })).toBe('vazio');
      expect(await erro({ email: ['a@b.com'] })).toBe('vazio');
      for (const e of ['sem-arroba', 'a@b', 'a b@exemplo.local', 'a@@exemplo.local', '@exemplo.local', 'a@exemplo..local', '.a@exemplo.local']) {
        expect(await erro({ email: e }), e).toBe('email');
      }
      expect(await erro({ site: 'https://spam.exemplo' })).toBe('dados');
      expect(await erro({ chaves: undefined })).toBe('chaves');
      expect(await erro({ chaves: undefined, senha: SENHA })).toBe('versao');
      expect(alvo().sql(`SELECT COUNT(*) FROM contas WHERE email = '${email('recusada')}'`)).toBe('0');
    });

    it('recusa o pacote mexido, seja qual for a parte', async () => {
      const c = await novo();
      const k = await fazerChaves(c.desafio, SENHA);
      const outro = await fazerChaves(c.desafio, SENHA);
      const { guarda: _, ...semGuarda } = k.chaves;
      const casos: Record<string, unknown> = {
        'uma parte falta': semGuarda,
        'um campo a mais': { ...k.chaves, mais: 1 },
        'a chave de entrar curta': { ...k.chaves, entrar: k.chaves.entrar.slice(2) },
        'a chave de entrar que não é texto': { ...k.chaves, entrar: 7 },
        'a guarda que não é base64url': { ...k.chaves, guarda: '*'.repeat(43) },
        'o cofre de outra pessoa': { ...k.chaves, cofre: outro.chaves.cofre },
        'o cofre assinado por outra pessoa': { ...k.chaves, assinatura_cofre: assinarCofre(outro.pessoa, k.chaves.cofre) },
        'os parâmetros fracos': { ...k.chaves, cofre: { ...k.chaves.cofre, kdf: { ...k.kdf, m: 8 } } },
        'a declaração de outra pessoa': { ...k.chaves, caixa: outro.chaves.caixa },
        'a segunda geração': { ...k.chaves, caixa: declararCaixa(k.semente, 2) },
        'a declaração mexida': { ...k.chaves, caixa: { ...k.chaves.caixa, quando: 1 } },
        'o certificado de outra pessoa': { ...k.chaves, certificado: outro.chaves.certificado },
        'o nome do aparelho mexido': { ...k.chaves, certificado: { ...k.certificado, nome: 'Outro' } },
        'a prova de outro aparelho': { ...k.chaves, prova: outro.chaves.prova },
        'a prova de outro desafio': { ...k.chaves, prova: provarSessao(k.aparelho, '0'.repeat(64)) },
        'a prova que não é texto': { ...k.chaves, prova: null },
        'uma lista': [k.chaves],
        'um texto': 'chaves',
      };
      for (const [nome, chaves] of Object.entries(casos)) {
        const r = await pedirCriar(c, 'mexida', chaves);
        expect([r.status, r.dados], nome).toEqual([400, { ok: false, erro: 'chaves' }]);
      }
      const v1 = { ...k.chaves, certificado: emitirCertificado(k.pessoa, k.aparelho.publicas, 'Sem a posse') };
      expect((await pedirCriar(c, 'mexida', v1)).dados['erro']).toBe('versao');
      expect(alvo().sql(`SELECT COUNT(*) FROM contas WHERE email = '${email('mexida')}'`)).toBe('0');
      // o mesmo pacote, sem mexer, vale: nenhuma recusa gastou o desafio
      expect((await pedirCriar(c, 'mexida', k.chaves)).dados['ok']).toBe(true);
    });

    it('um e-mail, uma pessoa e um aparelho são de uma conta só', async () => {
      const { k } = await criar('dona');
      const c = await novo();
      const outra = await fazerChaves(c.desafio, SENHA);
      const repetido = await pedirCriar(c, 'dona', outra.chaves);
      expect([repetido.status, repetido.dados['erro']]).toEqual([409, 'email_usado']);

      const mesmaPessoa = await fazerChaves(c.desafio, SENHA, { semente: k.semente });
      const p = await pedirCriar(c, 'mesma-pessoa', mesmaPessoa.chaves);
      expect([p.status, p.dados['erro']]).toEqual([409, 'chaves']);

      const alheio = { ...outra.chaves, certificado: apresentarAparelho(outra.pessoa, k.aparelho, 'O dela'), prova: provarSessao(k.aparelho, c.desafio) };
      const a = await pedirCriar(c, 'mesmo-aparelho', alheio);
      expect([a.status, a.dados['erro']]).toEqual([409, 'aparelho_alheio']);
      // nada ficou pela metade
      expect(alvo().sql(`SELECT COUNT(*) FROM contas WHERE email IN ('${email('mesma-pessoa')}', '${email('mesmo-aparelho')}')`)).toBe('0');
    });
  });

  describe('entrar, voltar e sair', () => {
    const entrarNoutro = async (nome: string, entrar: string, mais: Dados = {}) => {
      const c = await novo();
      return { c, r: await c.pedir('POST', 'conta/entrar', { email: email(nome), entrar, ...mais }) };
    };

    it('noutro aparelho: os parâmetros, a chave de entrar tirada da senha, e a conta', async () => {
      const { c: primeiro, k } = await criar('duas');
      const c = await novo();
      const p = await c.pedir('POST', 'conta/parametros', { email: email('duas') });
      const entrar = b64((await derivarDaSenha(SENHA, p.dados['kdf'] as ParametrosDaSenha)).entrar);
      const r = await c.pedir('POST', 'conta/entrar', { email: ` ${email('duas').toUpperCase()}`, entrar });
      expect(r.dados).toMatchObject({ ok: true, conta: { email: email('duas') }, chaves: { cofre: k.chaves.cofre, aparelho: null, trancado: false } });
      expect(r.dados).not.toHaveProperty('modo');
      expect(r.dados).not.toHaveProperty('reativada');
      // os dois seguem dentro
      expect(await contaDe(c)).toMatchObject({ email: email('duas') });
      expect(await contaDe(primeiro)).toMatchObject({ email: email('duas') });
    });

    it('a chave errada, a senha em claro e o e-mail que não existe dão a mesma resposta', async () => {
      await criar('certa');
      const errada = b64(randomBytes(32));
      const c = await novo();
      const respostas = [
        await c.pedir('POST', 'conta/entrar', { email: email('certa'), entrar: errada }),
        await c.pedir('POST', 'conta/entrar', { email: email('certa'), senha: SENHA }),
        await c.pedir('POST', 'conta/entrar', { email: email('ninguem'), entrar: errada }),
      ];
      for (const r of respostas) expect([r.status, r.dados]).toEqual([401, { ok: false, erro: 'dados' }]);
      for (const corpo of [{}, { email: email('certa') }, { entrar: errada }]) {
        expect((await c.pedir('POST', 'conta/entrar', corpo)).dados['erro']).toBe('vazio');
      }
      expect(await contaDe(c)).toBeNull();
    });

    it('seis erros bloqueiam por 15 minutos, até para a chave certa; o acerto zera a conta', async () => {
      const { entrar } = await criar('bloqueio');
      const c = await novo();
      const tentar = (chave: string) => c.pedir('POST', 'conta/entrar', { email: email('bloqueio'), entrar: chave });
      for (let i = 0; i < 5; i++) expect((await tentar(b64(randomBytes(32)))).status).toBe(401);
      expect((await tentar(entrar)).status).toBe(200);
      for (let i = 0; i < 6; i++) expect((await tentar(b64(randomBytes(32)))).status).toBe(401);
      const r = await tentar(entrar);
      expect([r.status, r.dados]).toEqual([429, { ok: false, erro: 'bloqueado', minutos: 15 }]);
      alvo().sql('UPDATE tentativas_entrada SET em = NOW() - INTERVAL 16 MINUTE');
      expect((await tentar(entrar)).status).toBe(200);
    });

    it('vinte erros na mesma conta numa hora bloqueiam de qualquer lugar', async () => {
      const { entrar } = await criar('muitos');
      const c = await novo();
      const errar = () => c.pedir('POST', 'conta/entrar', { email: email('muitos'), entrar: b64(randomBytes(32)) });
      for (let volta = 0; volta < 4; volta++) {
        for (let i = 0; i < 5; i++) expect((await errar()).status).toBe(401);
        // passa da janela dos 15 minutos (a deste lugar), não da hora
        alvo().sql('UPDATE tentativas_entrada SET em = NOW() - INTERVAL 20 MINUTE');
      }
      const r = await c.pedir('POST', 'conta/entrar', { email: email('muitos'), entrar });
      expect([r.status, r.dados]).toEqual([429, { ok: false, erro: 'bloqueado', minutos: 60 }]);
    });

    it('a sessão acaba e o aparelho lembrado volta sozinho, com o aparelho dele', async () => {
      const { c, k } = await criar('lembrada');
      const [sessao, lembrado] = [c.cookie, c.lembrar];
      c.cookie = '';
      expect(await contaDe(c)).toMatchObject({ email: email('lembrada') });
      expect(c.cookie).not.toBe(sessao);
      expect(c.lembrar).toBe(lembrado); // o mesmo valor, com o prazo renovado
      expect(alvo().sql(`SELECT aparelho FROM lembrancas WHERE seletor = '${lembrado.slice(16, 40)}'`)).toBe(k.aparelho.endereco);
      // o banco guarda só o resumo do validador
      expect(alvo().sql('SELECT validador_hash FROM lembrancas')).not.toContain(lembrado.slice(-64));
    });

    it('o "lembrar" forjado não entra e derruba a linha; o vencido não entra', async () => {
      const { c } = await criar('forjada');
      const lembrado = c.lembrar;
      const forjado = new Cliente(alvo().raiz);
      forjado.lembrar = lembrado.replace(/[0-9a-f]{64}$/, '0'.repeat(64));
      expect(await contaDe(forjado)).toBeNull();
      expect(forjado.lembrar).toBe('');
      const verdadeiro = new Cliente(alvo().raiz);
      verdadeiro.lembrar = lembrado;
      expect(await contaDe(verdadeiro)).toBeNull();

      const { c: d } = await criar('vencida');
      alvo().sql(`UPDATE lembrancas SET usado_em = NOW() - INTERVAL 401 DAY WHERE seletor = '${d.lembrar.slice(16, 40)}'`);
      d.cookie = '';
      expect(await contaDe(d)).toBeNull();
    });

    it('"não lembrar" vale para todo falso; sem o campo, ou com lixo, lembra', async () => {
      const { entrar } = await criar('falsos');
      for (const nao of [false, 0, '0', 'false', 'off', 'no', '', null]) {
        expect((await entrarNoutro('falsos', entrar, { lembrar: nao })).c.lembrar, JSON.stringify(nao)).toBe('');
      }
      for (const sim of [true, 1, '1', 'talvez', 2, []]) {
        expect((await entrarNoutro('falsos', entrar, { lembrar: sim })).c.lembrar, JSON.stringify(sim)).toMatch(/^ekfrase_lembrar=/);
      }
      const { c } = await entrarNoutro('falsos', entrar);
      expect(c.lembrar).toMatch(/^ekfrase_lembrar=/);
      // entrar de novo sem lembrar limpa o de antes
      await c.pedir('POST', 'conta/entrar', { email: email('falsos'), entrar, lembrar: false });
      expect(c.lembrar).toBe('');
    });

    it('sair tira o aparelho da conta, esquece o "lembrar" e recomeça a sessão; o outro aparelho segue', async () => {
      const { c, k, entrar } = await criar('saida');
      const { c: outro } = await entrarNoutro('saida', entrar);
      const antes = { cookie: c.cookie, lembrar: c.lembrar, csrf: c.csrf };
      const r = await c.pedir('POST', 'conta/sair', {});
      expect(r.dados).toEqual({ ok: true, csrf: expect.stringMatching(HEX64) });
      expect(c.csrf).not.toBe(antes.csrf);
      expect(c.lembrar).toBe('');
      expect(await contaDe(c)).toBeNull();
      const velho = new Cliente(alvo().raiz);
      Object.assign(velho, { cookie: antes.cookie, lembrar: antes.lembrar });
      expect(await contaDe(velho)).toBeNull();
      expect(alvo().sql(`SELECT COUNT(*) FROM id_aparelhos WHERE endereco = '${k.aparelho.endereco}'`)).toBe('0');
      expect(await contaDe(outro)).toMatchObject({ email: email('saida') });
      // sair sem ter entrado também responde
      expect((await c.pedir('POST', 'conta/sair', {})).dados['ok']).toBe(true);
    });

    it('a sessão cai quando a senha muda noutro lugar e quando o aparelho dela é tirado', async () => {
      const { c } = await criar('versao');
      alvo().sql(`UPDATE contas SET sessao_versao = sessao_versao + 1 WHERE email = '${email('versao')}'`);
      c.lembrar = '';
      expect(await contaDe(c)).toBeNull();

      for (const coluna of ['revogado_em', 'tirado_em']) {
        const nome = `tirado-${coluna.slice(0, 3)}`;
        const { c: d, k } = await criar(nome);
        alvo().sql(`UPDATE id_aparelhos SET ${coluna} = NOW() WHERE endereco = '${k.aparelho.endereco}'`);
        expect(await contaDe(d), coluna).toBeNull(); // nem pela sessão, nem pelo "lembrar"
      }
    });

    it('a conta que pediu exclusão não vale em aparelho nenhum; entrar no prazo desfaz o pedido', async () => {
      const { c, entrar } = await criar('exclusao');
      alvo().sql(`UPDATE contas SET exclusao_pedida_em = NOW() - INTERVAL 6 DAY WHERE email = '${email('exclusao')}'`);
      expect(await contaDe(c)).toBeNull();
      const { c: d, r } = await entrarNoutro('exclusao', entrar);
      expect(r.dados).toMatchObject({ ok: true, reativada: true });
      expect(await contaDe(d)).toMatchObject({ email: email('exclusao') });
      alvo().sql(`UPDATE contas SET exclusao_pedida_em = NOW() - INTERVAL 8 DAY WHERE email = '${email('exclusao')}'`);
      expect((await entrarNoutro('exclusao', entrar)).r.dados['erro']).toBe('dados');
    });
  });
}
