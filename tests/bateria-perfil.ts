// SPDX-License-Identifier: MPL-2.0
/**
 * A bateria comum do perfil, do e-mail da conta, da senha esquecida e da exclusão (X13-2; não é um arquivo de teste), na ponte
 * PHP (`ponte.test.ts`) e no Servidor Ekfrase (`servidor.test.ts`), os dois com o e-mail ligado. As contas têm chaves; as de
 * antes delas, que só a ponte tem, ficam no teste dela.
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { abrirCofre, assinarCofre, derivarDaSenha, fecharCofre, identidadeDaSemente, novosParametros, paraBase64url as b64, type Cofre } from '@ekfrase/identidade';
import { beforeEach, describe, expect, it } from 'vitest';
import { Cliente, entrarComSenha, fazerChaves, provaDaSenha } from './apoio-protocolo.ts';
import type { AlvoDasChaves } from './bateria-chaves.ts';

const SENHA = 'a senha do perfil';

export function bateriaDoPerfil(alvo: () => AlvoDasChaves): void {
  const sql = (q: string) => alvo().sql(q);
  const emails = () => (existsSync(alvo().emails) ? readdirSync(alvo().emails).filter((n) => n.endsWith('.html')).sort() : []);
  const ultimoEmail = () => readFileSync(join(alvo().emails, emails().at(-1)!), 'utf8');
  /** O código do link do último e-mail, que leva à página `pagina` do Vernákula. */
  const codigoDoLink = (pagina: 'cadastro' | 'redefinir') => new RegExp(`https://site\\.teste/vernakula/${pagina}/([0-9a-f]{64})"`).exec(ultimoEmail())?.[1] ?? '';
  const email = (nome: string) => `${nome}-perfil@exemplo.local`;
  const novo = async () => {
    const c = new Cliente(alvo().raiz);
    await c.pedir('GET', 'conta/eu');
    return c;
  };
  const criar = async (nome: string) => {
    const c = await novo();
    const k = await fazerChaves(c.desafio, SENHA);
    const r = await alvo().criarCom(c, { nome: `Pessoa ${nome}`, email: email(nome) }, k.chaves);
    expect(r.dados, JSON.stringify(r.dados)).toMatchObject({ ok: true });
    limparLimites();
    return { c, k };
  };
  const contaDe = async (c: Cliente) => (await c.pedir('GET', 'conta/eu')).dados['conta'];
  const limparLimites = () => void sql('DELETE FROM tentativas_entrada');
  const perfil = (c: Cliente, corpo: Record<string, unknown>) => c.pedir('POST', 'conta/perfil', { nome: 'Pessoa', app: 'vernakula', idioma: 'pt-BR', ...corpo });

  beforeEach(limparLimites);

  describe('o nome e o e-mail', () => {
    it('o nome muda sem a senha; o e-mail só com ela', async () => {
      const { c } = await criar('nome');
      expect((await perfil(c, { nome: 'Nome Novo', email: email('nome') })).dados).toMatchObject({ ok: true, conta: { nome: 'Nome Novo', email: email('nome') } });
      const antes = emails().length;
      for (const mais of [{}, { entrar_atual: await provaDaSenha(c, 'errada') }, { senha_atual: SENHA }]) {
        const r = await perfil(c, { nome: 'Outro', email: email('nome2'), ...mais });
        expect([r.status, r.dados['erro']]).toEqual([403, 'senha_atual']);
      }
      expect((await perfil(c, { nome: ' ', email: email('nome') })).dados['erro']).toBe('vazio');
      expect((await perfil(c, { email: 'sem-arroba' })).dados['erro']).toBe('email');
      expect(await contaDe(c)).toMatchObject({ nome: 'Nome Novo', email: email('nome') });
      expect(emails().length).toBe(antes);
    });

    it('o e-mail novo só vale depois do link que chega nele, uma vez; o de antes pode desfazer, e aí todos saem', async () => {
      const { c } = await criar('troca');
      const r = await perfil(c, { email: email('trocado').toUpperCase(), entrar_atual: await provaDaSenha(c, SENHA) });
      expect(r.dados).toMatchObject({ ok: true, email_pendente: email('trocado'), conta: { email: email('troca') } });
      expect(ultimoEmail()).toContain('Confirme o e-mail novo');
      const codigo = codigoDoLink('cadastro');
      expect(await contaDe(c)).toMatchObject({ email: email('troca') });

      const fora = await novo(); // o link abre em qualquer navegador, sem login
      expect((await fora.pedir('POST', 'conta/cadastro', { codigo })).dados).toEqual({ ok: true, cadastro: { tipo: 'email', email: email('trocado') } });
      expect(await contaDe(fora)).toBeNull();
      expect(await contaDe(c)).toMatchObject({ email: email('trocado'), email_confirmado: true });
      expect((await fora.pedir('POST', 'conta/cadastro', { codigo })).dados['erro']).toBe('codigo_invalido');

      expect(ultimoEmail()).toContain('O e-mail da sua conta mudou');
      const desfazer = codigoDoLink('cadastro');
      expect((await fora.pedir('POST', 'conta/cadastro', { codigo: desfazer })).dados).toEqual({ ok: true, cadastro: { tipo: 'desfazer', email: email('troca') } });
      expect(await contaDe(c)).toBeNull(); // nem a sessão, nem o "lembrar"
      expect((await entrarComSenha(await novo(), email('trocado'), SENHA)).dados['erro']).toBe('dados');
      expect((await entrarComSenha(await novo(), email('troca'), SENHA)).dados['ok']).toBe(true);
    });

    /** Pede a troca com a senha e devolve o código que chegou no e-mail novo. */
    const pedirTroca = async (c: Cliente, para: string, senha = SENHA) => {
      limparLimites();
      expect((await perfil(c, { email: email(para), entrar_atual: await provaDaSenha(c, senha) })).dados).toMatchObject({ ok: true, email_pendente: email(para) });
      return codigoDoLink('cadastro');
    };
    const usar = async (codigo: string) => {
      const r = await (await novo()).pedir('POST', 'conta/cadastro', { codigo });
      return r.dados['ok'] === true ? 'ok' : `${r.status} ${String(r.dados['erro'])}`;
    };
    /** Troca o e-mail até o fim e devolve o código do "não fui eu", que chega no e-mail de antes. */
    const trocar = async (c: Cliente, para: string) => {
      expect(await usar(await pedirTroca(c, para))).toBe('ok');
      expect(ultimoEmail()).toContain('O e-mail da sua conta mudou');
      return codigoDoLink('cadastro');
    };
    const NAO_VALE = '410 codigo_invalido';

    it('duas trocas seguidas: o "não fui eu" do primeiro e-mail ainda traz a conta de volta, e os links de quem trocou caem', async () => {
      const { c } = await criar('invadida');
      const daDona = await trocar(c, 'invasor1');
      const doInvasor = await trocar(c, 'invasor2');
      const outraTroca = await pedirTroca(c, 'invasor3');
      await c.pedir('POST', 'conta/esqueci', { email: email('invasor2'), app: 'vernakula', idioma: 'pt-BR' });
      const senhaNova = codigoDoLink('redefinir');
      expect(senhaNova).not.toBe('');

      expect(await usar(daDona)).toBe('ok');
      expect(await contaDe(c)).toBeNull();
      expect((await entrarComSenha(await novo(), email('invadida'), SENHA)).dados).toMatchObject({ ok: true, conta: { email: email('invadida') } });
      expect([await usar(doInvasor), await usar(outraTroca), await usar(daDona)]).toEqual([NAO_VALE, NAO_VALE, NAO_VALE]);
      const kdf = novosParametros();
      const s = await derivarDaSenha('a senha do invasor', kdf);
      expect((await (await novo()).pedir('POST', 'conta/redefinir', { codigo: senhaNova, entrar: b64(s.entrar), kdf })).dados['erro']).toBe('codigo_invalido');
    });

    it('o "não fui eu" de uma troca do meio não fecha o do primeiro e-mail', async () => {
      const { c } = await criar('meio');
      const primeiro = await trocar(c, 'meio1');
      const segundo = await trocar(c, 'meio2');
      expect(await usar(segundo)).toBe('ok'); // volta ao meio1
      expect(await usar(primeiro)).toBe('ok');
      expect((await entrarComSenha(await novo(), email('meio'), SENHA)).dados).toMatchObject({ ok: true, conta: { email: email('meio') } });
    });

    it('a troca pedida antes de a senha mudar não vale depois: trocada, refeita pelo e-mail ou com a conta de saída', async () => {
      const { c, k } = await criar('pendente');
      const antesDaSenha = await pedirTroca(c, 'pendente1');
      const kdf = novosParametros();
      const nova = await derivarDaSenha('a segunda senha', kdf);
      const cofre = fecharCofre(k.semente, nova.cofre, kdf);
      const corpo = { entrar_atual: await provaDaSenha(c, SENHA), entrar: b64(nova.entrar), cofre, assinatura: assinarCofre(identidadeDaSemente(k.semente), cofre) };
      expect((await c.pedir('POST', 'conta/senha', corpo)).dados['ok']).toBe(true);
      expect(await usar(antesDaSenha)).toBe(NAO_VALE);

      const antesDeSair = await pedirTroca(c, 'pendente2', 'a segunda senha');
      expect((await c.pedir('POST', 'conta/excluir', { entrar_atual: b64(nova.entrar), confirmacao: 'EXCLUIR' })).dados['ok']).toBe(true);
      expect(await usar(antesDeSair)).toBe(NAO_VALE);

      const d = await novo();
      expect((await entrarComSenha(d, email('pendente'), 'a segunda senha')).dados).toMatchObject({ ok: true, reativada: true });
      const antesDeRefazer = await pedirTroca(d, 'pendente3', 'a segunda senha');
      await d.pedir('POST', 'conta/esqueci', { email: email('pendente'), app: 'vernakula', idioma: 'pt-BR' });
      const outro = novosParametros();
      const s = await derivarDaSenha('a terceira senha', outro);
      expect((await d.pedir('POST', 'conta/redefinir', { codigo: codigoDoLink('redefinir'), entrar: b64(s.entrar), kdf: outro })).dados['ok']).toBe(true);
      expect(await usar(antesDeRefazer)).toBe(NAO_VALE);

      // quem só tem o e-mail não leva a conta para outro endereço: o cofre ainda está trancado
      const antes = emails().length;
      const r = await perfil(d, { email: email('pendente4'), entrar_atual: b64(s.entrar) });
      expect([r.status, r.dados['erro']]).toEqual([409, 'trancado']);
      expect((await perfil(d, { nome: 'Só o nome', email: email('pendente') })).dados).toMatchObject({ ok: true, conta: { nome: 'Só o nome' } });
      expect(emails().length).toBe(antes);
    });

    it('o e-mail que já é de outra conta: a resposta é a mesma, e quem recebe o aviso é a dona dele', async () => {
      const { c } = await criar('curiosa');
      await criar('dona');
      const antes = emails().length;
      const prova = await provaDaSenha(c, SENHA);
      const livre = await perfil(c, { email: email('livre'), entrar_atual: prova });
      const usado = await perfil(c, { email: email('dona'), entrar_atual: prova });
      expect(usado.status).toBe(livre.status);
      expect(usado.dados).toEqual({ ...livre.dados, email_pendente: email('dona') });
      expect(emails().length).toBe(antes + 2);
      expect(await contaDe(c)).toMatchObject({ email: email('curiosa') });
    });

    it('um e-mail por endereço a cada 2 minutos; o link novo fecha o de antes, e o vencido não vale', async () => {
      const { c } = await criar('repete');
      const prova = await provaDaSenha(c, SENHA);
      const antes = emails().length;
      const pedir = () => perfil(c, { email: email('repetido'), entrar_atual: prova });
      await pedir();
      const primeiro = codigoDoLink('cadastro');
      expect((await pedir()).dados).toMatchObject({ ok: true, email_pendente: email('repetido') });
      expect(emails().length).toBe(antes + 1);
      sql('UPDATE tentativas_entrada SET em = em - INTERVAL 3 MINUTE');
      await pedir();
      const segundo = codigoDoLink('cadastro');
      expect(segundo).not.toBe(primeiro);
      const fora = await novo();
      expect((await fora.pedir('POST', 'conta/cadastro', { codigo: primeiro })).dados['erro']).toBe('codigo_invalido');
      sql(`UPDATE cadastros SET expira_em = NOW() - INTERVAL 1 MINUTE WHERE email = '${email('repetido')}'`);
      const r = await fora.pedir('POST', 'conta/cadastro', { codigo: segundo });
      expect([r.status, r.dados['erro']]).toEqual([410, 'codigo_invalido']);
      expect(await contaDe(c)).toMatchObject({ email: email('repete') });
    });

    it('confirmar o e-mail da conta: o link chega nele, e confirmado não manda outro', async () => {
      const { c } = await criar('confirma');
      sql(`UPDATE contas SET email_confirmado_em = NULL WHERE email = '${email('confirma')}'`);
      const pedir = () => c.pedir('POST', 'conta/confirmar-email', { app: 'vernakula', idioma: 'pt-BR' });
      expect((await pedir()).dados).toEqual({ ok: true, confirmado: false, email: email('confirma') });
      expect(ultimoEmail()).toContain('Confirme seu e-mail');
      const codigo = codigoDoLink('cadastro');
      const logo = await pedir();
      expect([logo.status, logo.dados]).toEqual([429, { ok: false, erro: 'recente', minutos: 2 }]);
      expect((await (await novo()).pedir('POST', 'conta/cadastro', { codigo })).dados).toEqual({ ok: true, cadastro: { tipo: 'confirmar', email: email('confirma') } });
      expect(await contaDe(c)).toMatchObject({ email_confirmado: true });
      expect((await pedir()).dados).toMatchObject({ ok: true, confirmado: true });
    });
  });

  describe('a senha', () => {
    it('com o cofre trancado, trocar a senha troca só a chave de entrar; o kit abre depois', async () => {
      const { c, k } = await criar('trancada');
      await c.pedir('POST', 'conta/esqueci', { email: email('trancada'), app: 'vernakula', idioma: 'pt-BR' });
      const kdf = novosParametros();
      const pelo = await derivarDaSenha('senha pelo e-mail', kdf);
      const d = await novo();
      expect((await d.pedir('POST', 'conta/redefinir', { codigo: codigoDoLink('redefinir'), entrar: b64(pelo.entrar), kdf })).dados).toMatchObject({ ok: true, chaves: { trancado: true } });

      const outro = novosParametros();
      const nova = await derivarDaSenha('a terceira senha', outro);
      const troca = { entrar: b64(nova.entrar), kdf: outro };
      expect((await d.pedir('POST', 'conta/senha', { ...troca, entrar_atual: await provaDaSenha(d, SENHA) })).dados['erro']).toBe('senha_atual');
      expect((await d.pedir('POST', 'conta/senha', { ...troca, entrar_atual: b64(pelo.entrar) })).dados).toMatchObject({ ok: true, chaves: { trancado: true, kdf: outro, cofre: null } });
      expect((await entrarComSenha(await novo(), email('trancada'), 'a terceira senha')).dados['ok']).toBe(true);

      const cofre = fecharCofre(k.semente, nova.cofre, outro);
      const aberto = await d.pedir('POST', 'chaves/cofre', { cofre, assinatura: assinarCofre(identidadeDaSemente(k.semente), cofre) });
      expect(aberto.dados).toMatchObject({ ok: true, chaves: { trancado: false } });
      expect(abrirCofre((aberto.dados['chaves'] as { cofre: Cofre }).cofre, nova.cofre)).not.toBeNull();
    });

    it('esqueci a senha: a mesma resposta para quem tem e quem não tem conta; só quem tem recebe', async () => {
      await criar('esqueceu');
      const antes = emails().length;
      const pedir = async (e: string) => (await novo()).pedir('POST', 'conta/esqueci', { email: e, app: 'vernakula', idioma: 'pt-BR' });
      expect(await pedir(email('ninguem'))).toEqual({ status: 200, dados: { ok: true } });
      expect(emails().length).toBe(antes);
      expect(await pedir(email('esqueceu').toUpperCase())).toEqual({ status: 200, dados: { ok: true } });
      expect(emails().length).toBe(antes + 1);
      expect(ultimoEmail()).toContain('Criar uma senha nova');
      expect(ultimoEmail()).toContain('#12333d'); // a cara do Vernákula
      // outro pedido logo em seguida não manda outro
      expect(await pedir(email('esqueceu'))).toEqual({ status: 200, dados: { ok: true } });
      expect(emails().length).toBe(antes + 1);
      expect((await pedir('sem-arroba')).dados['erro']).toBe('email');
    });

    it('o link da senha vale uma vez e por uma hora; são 5 por dia', async () => {
      await criar('links');
      const pedir = async () => {
        limparLimites();
        const antes = emails().length;
        await (await novo()).pedir('POST', 'conta/esqueci', { email: email('links'), app: 'vernakula', idioma: 'pt-BR' });
        return emails().length > antes ? codigoDoLink('redefinir') : '';
      };
      const redefinir = async (codigo: string) => {
        const kdf = novosParametros();
        const s = await derivarDaSenha('senha pelo link', kdf);
        const r = await (await novo()).pedir('POST', 'conta/redefinir', { codigo, entrar: b64(s.entrar), kdf });
        return r.dados['ok'] === true ? 'ok' : `${r.status} ${String(r.dados['erro'])}`;
      };
      const meus = `conta_id = (SELECT id FROM contas WHERE email = '${email('links')}')`;
      const vencido = await pedir();
      sql(`UPDATE redefinicoes SET expira_em = NOW() - INTERVAL 1 MINUTE, criada_em = criada_em - INTERVAL 61 MINUTE WHERE ${meus}`);
      expect(await redefinir(vencido)).toBe('410 codigo_invalido');
      const bom = await pedir();
      expect(await redefinir(bom)).toBe('ok');
      expect(ultimoEmail()).toContain('senha foi trocada');
      expect(await redefinir(bom)).toBe('410 codigo_invalido');
      expect(await redefinir('a'.repeat(64))).toBe('410 codigo_invalido');
      for (let i = 3; i <= 5; i++) {
        sql(`UPDATE redefinicoes SET criada_em = criada_em - INTERVAL 5 MINUTE WHERE ${meus}`);
        expect(await pedir(), `o ${i}º`).not.toBe('');
      }
      sql(`UPDATE redefinicoes SET criada_em = criada_em - INTERVAL 5 MINUTE WHERE ${meus}`);
      expect(await pedir()).toBe('');
    });

    it('seis senhas erradas em Minha conta bloqueiam por 15 minutos, até para a certa', async () => {
      const { c } = await criar('teima');
      const certa = await provaDaSenha(c, SENHA);
      const tentar = (entrar_atual: string) => c.pedir('POST', 'conta/excluir', { entrar_atual, confirmacao: 'EXCLUIR' });
      for (let i = 0; i < 6; i++) expect((await tentar(b64(new Uint8Array(32).fill(i)))).dados['erro']).toBe('senha_atual');
      const r = await tentar(certa);
      expect([r.status, r.dados]).toEqual([429, { ok: false, erro: 'bloqueado', minutos: 15 }]);
      expect(await contaDe(c)).toMatchObject({ email: email('teima') });
    });
  });

  describe('excluir a própria conta', () => {
    const excluir = async (c: Cliente, senha = SENHA, confirmacao: unknown = 'EXCLUIR') => c.pedir('POST', 'conta/excluir', { entrar_atual: await provaDaSenha(c, senha), confirmacao, app: 'vernakula' });

    it('exige login, a senha e a palavra EXCLUIR', async () => {
      expect((await (await novo()).pedir('POST', 'conta/excluir', { confirmacao: 'EXCLUIR' })).dados['erro']).toBe('login');
      const { c } = await criar('fica');
      expect((await excluir(c, SENHA, 'sim')).dados['erro']).toBe('confirmacao');
      expect((await excluir(c, 'errada')).dados['erro']).toBe('senha_atual');
      expect((await c.pedir('POST', 'conta/excluir', { senha_atual: SENHA, confirmacao: 'EXCLUIR' })).dados['erro']).toBe('senha_atual');
      expect(await contaDe(c)).not.toBeNull();
    });

    it('a conta sai do ar na hora, em todo aparelho, com um e-mail; entrar em 7 dias desfaz', async () => {
      const { c } = await criar('volta');
      const outro = await novo();
      await entrarComSenha(outro, email('volta'), SENHA);
      const antes = emails().length;
      const r = await excluir(c, SENHA, ' excluir ');
      expect(r.dados).toEqual({ ok: true, csrf: expect.stringMatching(/^[0-9a-f]{64}$/), ate: expect.stringMatching(/^\d\d\/\d\d\/\d{4} \d\d:\d\d$/) });
      expect(emails().length).toBe(antes + 1);
      expect(ultimoEmail()).toContain('será excluída');
      expect(ultimoEmail()).toContain(String(r.dados['ate']));
      expect(await contaDe(c)).toBeNull();
      expect(await contaDe(outro)).toBeNull();
      expect((await entrarComSenha(c, email('volta'), SENHA)).dados).toMatchObject({ ok: true, reativada: true, conta: { email: email('volta') } });
      expect(sql(`SELECT exclusao_pedida_em IS NULL FROM contas WHERE email = '${email('volta')}'`)).toBe('1');
    });

    it('passados os 7 dias, tudo o que é da conta some, e o e-mail serve para outra', async () => {
      const { c, k } = await criar('some');
      expect((await excluir(c)).dados['ok']).toBe(true);
      sql(`UPDATE contas SET exclusao_pedida_em = NOW() - INTERVAL 8 DAY WHERE email = '${email('some')}'`);
      await novo(); // quem passa por aqui faz a faxina
      expect(sql(`SELECT COUNT(*) FROM contas WHERE email = '${email('some')}'`)).toBe('0');
      for (const tabela of ['id_pessoas', 'id_declaracoes', 'id_cofres', 'id_aparelhos', 'id_caixa_chaves', 'id_pedidos', 'lembrancas', 'redefinicoes']) {
        expect(sql(`SELECT COUNT(*) FROM ${tabela} WHERE conta_id NOT IN (SELECT id FROM contas)`), tabela).toBe('0');
      }
      expect(sql(`SELECT COUNT(*) FROM id_pessoas WHERE endereco = '${k.pessoa.endereco}'`)).toBe('0');
      await criar('some');
    });
  });
}
