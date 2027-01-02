// SPDX-License-Identifier: MPL-2.0
/**
 * A bateria comum da conta e das chaves (o bloco X2; não é um arquivo de teste): os mesmos pedidos e as mesmas respostas na
 * ponte PHP (`ponte.test.ts`) e no Servidor Ekfrase (`servidor.test.ts`), feitos à mão e pelo `chaves.ts` do app. O que só um
 * deles tem fica no teste dele, com o motivo. As contas têm e-mails fixos: roda uma vez por banco.
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  abrirCaixa,
  abrirCofre,
  abrirGuardado,
  apresentarAparelho,
  assinarCofre,
  assinarPedido,
  chaveDeCaixa,
  declararCaixa,
  derivarDaSenha,
  doBase64url,
  completarCertificado,
  emitirCertificado,
  emitirPorCompletar,
  fazerFicha,
  fecharCaixa,
  fecharCofre,
  guardarSemente,
  identidadeDaSemente,
  levarSemente,
  novaPessoa,
  novoAparelho,
  novosParametros,
  paraBase64url as b64,
  pessoaDoKit,
  provarSessao,
  publicasParaJson,
  receberSemente,
  revogarAparelho,
  type AcaoDoPedido,
  type Cofre,
  type Identidade,
  type ParametrosDaSenha,
} from '@ekfrase/identidade';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { esquecerChavesDesteAparelho, usarArmazem } from '../packages/interface/src/aparelho.ts';
import * as app from '../packages/interface/src/chaves.ts';
import { contaAtual } from '../packages/interface/src/ponte.ts';
import * as midia from '../packages/interface/src/por-midia.ts';
import { ArmazemMemoria } from '../packages/sincronia/src/index.ts';
import { oQueEh } from '../packages/transporte/src/index.ts';
import { Cliente, comPedido, entrarComSenha, fazerChaves, type Chaves, type Resposta } from './apoio-protocolo.ts';
import type { Alvo } from './bateria-conta.ts';

export interface AlvoDasChaves extends Alvo {
  /** A pasta em que os e-mails do teste caem (a prévia `.html` de cada um). */
  readonly emails: string;
  /** Cria a conta com este pacote pelo caminho deste servidor: o link do e-mail na ponte, o código dele no Servidor Ekfrase. */
  criarCom(c: Cliente, quem: { readonly nome: string; readonly email: string }, chaves: unknown): Promise<Resposta>;
  /** O mesmo, pelo `chaves.ts` do app. */
  criarPeloApp(quem: { readonly nome: string; readonly email: string }, senha: string): ReturnType<typeof app.criarConta>;
}

/** A semente das 12 palavras (só para conferir que ela NÃO ficou guardada). */
const pessoaDoKitTeste = (palavras: readonly string[]) => {
  const k = pessoaDoKit(palavras);
  if (!k.ok) throw new Error(k.erro);
  return k.semente;
};

export function bateriaDasChaves(alvo: () => AlvoDasChaves): void {
  const sql = (q: string) => alvo().sql(q);
  /** Os e-mails que saíram, do mais velho ao mais novo. */
  const emails = () => (existsSync(alvo().emails) ? readdirSync(alvo().emails).filter((n) => n.endsWith('.html')).sort() : []);
  const ultimoEmail = () => readFileSync(join(alvo().emails, emails().at(-1)!), 'utf8');
  /** Os limites são por IP e por e-mail, e aqui tudo vem do mesmo IP. */
  const limparLimites = () => void sql('DELETE FROM tentativas_entrada');
  async function cliente() {
    const c = new Cliente(alvo().raiz);
    await c.pedir('GET', 'conta/eu');
    return c;
  }
  async function criarCom(c: Cliente, nome: string, email: string, chaves: unknown) {
    limparLimites();
    return alvo().criarCom(c, { nome, email }, chaves);
  }
  async function criar(nome: string, email: string, senha: string) {
    const c = await cliente();
    const k = await fazerChaves(c, senha);
    const r = await criarCom(c, nome, email, k.chaves);
    expect(r.dados, JSON.stringify(r.dados)).toMatchObject({ ok: true });
    return { c, k };
  }
  const parametros = async (email: string) => (await (await cliente()).pedir('POST', 'conta/parametros', { email })).dados;
  type Estado = { antiga: boolean; kdf: ParametrosDaSenha; cofre: Cofre; trancado: boolean; geracao: number; aparelho: string | null; pessoa: { endereco: string }; kit_conferido: boolean };
  const estado = (d: Record<string, unknown>) => d['chaves'] as Estado;
  /** O link de "esqueci a senha" (o código do e-mail). */
  async function codigoDeEsqueci(email: string) {
    sql('DELETE FROM tentativas_entrada');
    // M4: 5 links por conta por dia; os testes daqui redefinem a mesma conta mais vezes
    sql('UPDATE redefinicoes SET criada_em = criada_em - INTERVAL 2 DAY WHERE usada_em IS NOT NULL');
    await (await cliente()).pedir('POST', 'conta/esqueci', { email, app: 'vernakula', idioma: 'pt-BR' });
    return /\/vernakula\/redefinir\/([0-9a-f]{64})/.exec(ultimoEmail())![1]!;
  }
  /** M1c (X2c-4): a espera de 72 h depois de redefinir pelo e-mail passa (o relógio do banco anda 73 h). */
  const passarEspera = () => sql('UPDATE id_cofres SET redefinida_em = redefinida_em - INTERVAL 73 HOUR WHERE redefinida_em IS NOT NULL');
  /** Redefine a senha pelo e-mail num aparelho novo, como o app (manda sempre o pacote). */
  async function redefinir(email: string, senha: string) {
    const codigo = await codigoDeEsqueci(email);
    const c = await cliente();
    const kdf = novosParametros();
    const nova = await derivarDaSenha(senha, kdf);
    const k = await fazerChaves(c, senha, { kdf });
    const r = await c.pedir('POST', 'conta/redefinir', { codigo, entrar: b64(nova.entrar), kdf, chaves: k.chaves });
    expect(r.dados['ok']).toBe(true);
    return { c, kdf, nova, r };
  }
  it('conta/parametros: e-mail que não existe ganha parâmetros falsos, sempre os mesmos e com a cara dos de verdade', async () => {
    const a = await parametros('ninguem-x2@exemplo.local');
    expect(await parametros('Ninguem-X2@Exemplo.local')).toEqual(a);
    expect(a['kdf']).toEqual({ alg: 'argon2id', m: 19456, t: 2, p: 1, sal: expect.stringMatching(/^[A-Za-z0-9_-]{22}$/) });
    expect(await parametros('outro-ninguem@exemplo.local')).not.toEqual(a);
    for (let i = 0; i < 8; i++) expect((await parametros(`fantasma${i}@exemplo.local`))['antigo']).toBe(false);
    const { k } = await criar('Com Chaves', 'chaves1-x2@exemplo.local', 'senha boa 1');
    expect(await parametros('chaves1-x2@exemplo.local')).toEqual({ ok: true, kdf: k.kdf, antigo: false });
  }, 30_000);

  let ana: Chaves;
  it('criar conta: o servidor confere e guarda a pessoa, o cofre e o aparelho; a senha não chega', async () => {
    const { c, k } = await criar('Ana Chaves', 'ana-x2@exemplo.local', 'a senha da Ana 1');
    ana = k;
    const e = estado((await c.pedir('GET', 'chaves/eu')).dados);
    expect(e).toMatchObject({ antiga: false, trancado: false, geracao: 1, kit_conferido: false, pessoa: { endereco: k.pessoa.endereco }, aparelho: k.aparelho.endereco });
    expect(e.cofre).toEqual(k.chaves.cofre);
    const hash = sql("SELECT senha_hash FROM contas WHERE email = 'ana-x2@exemplo.local'");
    expect(hash.length).toBeGreaterThan(40);
    expect(hash).not.toContain(k.chaves.entrar);
  }, 30_000);

  it('criar conta: pacote estragado, de outra pessoa ou com a pessoa de outra conta é recusado', async () => {
    const c = await cliente();
    const k = await fazerChaves(c, 'senha qualquer 1');
    const outra = novaPessoa().identidade;
    const casos: [string, unknown][] = [
      ['cofre assinado por outra pessoa', { ...k.chaves, assinatura_cofre: assinarCofre(outra, k.chaves.cofre) }],
      ['prova sobre outro desafio', { ...k.chaves, prova: provarSessao(k.aparelho, 'ab'.repeat(32)) }],
      ['certificado de outra pessoa', { ...k.chaves, certificado: apresentarAparelho(outra, k.aparelho, 'X') }],
      ['geração 2 na conta nova', { ...k.chaves, caixa: declararCaixa(k.semente, 2) }],
      ['Argon2id fraco', { ...k.chaves, cofre: { ...k.chaves.cofre, kdf: { ...k.kdf, m: 1024 } } }],
      ['campo a mais', { ...k.chaves, senha: 'x' }],
    ];
    const tentar = (chaves: unknown) => criarCom(c, 'X', 'recusada-x2@exemplo.local', chaves);
    for (const [nome, chaves] of casos) {
      expect((await tentar(chaves)).dados['erro'], nome).toBe('chaves');
      // e nem com o pedido refeito pela pessoa (X13-9): o que barra é a parte, não só o resumo do pacote
      expect((await tentar(comPedido(k.pessoa, c, chaves as object))).dados['erro'], `${nome}, assinado de novo`).toBe('chaves');
    }
    // a pessoa (o kit) de outra conta não vira uma segunda conta
    expect((await tentar((await fazerChaves(c, 'senha qualquer 1', { semente: ana.semente })).chaves)).status).toBe(409);
    // X4c-3 (R2e M4): o certificado sem a prova de posse (a versão 1) é de um app de antes
    const v1 = comPedido(k.pessoa, c, { ...k.chaves, certificado: emitirCertificado(k.pessoa, k.aparelho.publicas, 'Notebook de teste') });
    expect((await tentar(v1)).dados['erro']).toBe('versao');
    expect(sql("SELECT COUNT(*) FROM contas WHERE email = 'recusada-x2@exemplo.local'")).toBe('0');
  }, 30_000);

  it('entrar: a conta com chaves só aceita a chave de entrar, e o cofre que volta abre com a senha', async () => {
    const c = await cliente();
    expect((await c.pedir('POST', 'conta/entrar', { email: 'ana-x2@exemplo.local', senha: 'a senha da Ana 1' })).dados['erro']).toBe('dados');
    expect((await entrarComSenha(c, 'ana-x2@exemplo.local', 'senha errada')).dados['erro']).toBe('dados');
    const r = await entrarComSenha(c, 'ana-x2@exemplo.local', 'a senha da Ana 1');
    const e = estado(r.dados);
    expect(e).toMatchObject({ antiga: false, aparelho: null });
    const semente = abrirCofre(e.cofre, (await derivarDaSenha('a senha da Ana 1', e.kdf)).cofre);
    expect(identidadeDaSemente(semente!).endereco).toBe(ana.pessoa.endereco);
  }, 30_000);

  it('trocar a senha refaz o cofre (assinado pela pessoa); a senha antiga não entra mais', async () => {
    const c = await cliente();
    const e = estado((await entrarComSenha(c, 'ana-x2@exemplo.local', 'a senha da Ana 1')).dados);
    const velha = await derivarDaSenha('a senha da Ana 1', e.kdf);
    const semente = abrirCofre(e.cofre, velha.cofre)!;
    const kdf = novosParametros();
    const nova = await derivarDaSenha('a senha nova da Ana', kdf);
    const cofre = fecharCofre(semente, nova.cofre, kdf);
    const pessoa = identidadeDaSemente(semente);
    const base = { entrar_atual: b64(velha.entrar), entrar: b64(nova.entrar), cofre };
    expect((await c.pedir('POST', 'conta/senha', { ...base, assinatura: assinarCofre(novaPessoa().identidade, cofre) })).status).toBe(403);
    const errada = await derivarDaSenha('outra senha', e.kdf);
    expect((await c.pedir('POST', 'conta/senha', { ...base, entrar_atual: b64(errada.entrar), assinatura: assinarCofre(pessoa, cofre) })).dados['erro']).toBe('senha_atual');
    const ok = await c.pedir('POST', 'conta/senha', { ...base, assinatura: assinarCofre(pessoa, cofre) });
    expect(estado(ok.dados).kdf).toEqual(kdf);
    expect((await entrarComSenha(await cliente(), 'ana-x2@exemplo.local', 'a senha da Ana 1')).dados['erro']).toBe('dados');
    const depois = estado((await entrarComSenha(await cliente(), 'ana-x2@exemplo.local', 'a senha nova da Ana')).dados);
    expect(abrirCofre(depois.cofre, nova.cofre)).not.toBeNull();
  }, 30_000);

  it('esqueci a senha + o kit abre o cofre (o "pronto" da X2)', async () => {
    const { c, kdf, nova, r } = await redefinir('ana-x2@exemplo.local', 'senha depois do esqueci');
    const e = estado(r.dados);
    expect(e).toMatchObject({ trancado: true, kdf, pessoa: { endereco: ana.pessoa.endereco } });
    // M1a: o cofre trancado (o da senha antiga) não sai da ponte: ninguém tenta adivinhar a senha antiga com ele
    expect(e.cofre).toBeNull();
    expect(estado((await c.pedir('GET', 'chaves/eu')).dados).cofre).toBeNull();
    // as 12 palavras (a semente) refazem a pessoa; o cofre novo nasce com a senha nova
    const pessoa = identidadeDaSemente(ana.semente);
    const cofre = fecharCofre(ana.semente, nova.cofre, kdf);
    const outroKdf = fecharCofre(ana.semente, nova.cofre, novosParametros());
    expect((await c.pedir('POST', 'chaves/cofre', { cofre: outroKdf, assinatura: assinarCofre(pessoa, outroKdf) })).dados['erro']).toBe('kdf');
    expect((await c.pedir('POST', 'chaves/cofre', { cofre, assinatura: assinarCofre(novaPessoa().identidade, cofre) })).dados['erro']).toBe('assinatura');
    const ok = await c.pedir('POST', 'chaves/cofre', { cofre, assinatura: assinarCofre(pessoa, cofre) });
    expect(estado(ok.dados).trancado).toBe(false);
    const depois = estado((await entrarComSenha(await cliente(), 'ana-x2@exemplo.local', 'senha depois do esqueci')).dados);
    expect(identidadeDaSemente(abrirCofre(depois.cofre, nova.cofre)!).endereco).toBe(ana.pessoa.endereco);
  }, 30_000);

  let bia: Chaves;
  let biaA: Cliente;
  it('os aparelhos: apresentar, listar, a prova da sessão, o de outra pessoa', async () => {
    const { c, k } = await criar('Bia Chaves', 'bia-x2@exemplo.local', 'senha da Bia 1');
    bia = k;
    biaA = c;
    const b = await cliente();
    await entrarComSenha(b, 'bia-x2@exemplo.local', 'senha da Bia 1');
    // a prova sobre o desafio de outra sessão não liga
    const ap = novoAparelho().identidade;
    const certificado = apresentarAparelho(identidadeDaSemente(k.semente), ap, 'Celular da Bia');
    expect((await b.pedir('POST', 'chaves/aparelhos', { certificado, prova: provarSessao(ap, biaA.desafio) })).dados['erro']).toBe('prova');
    const deOutra = apresentarAparelho(novaPessoa().identidade, ap, 'Intruso');
    expect((await b.pedir('POST', 'chaves/aparelhos', { certificado: deOutra, prova: provarSessao(ap, b.desafio) })).dados['erro']).toBe('outra_pessoa');
    const r = await b.pedir('POST', 'chaves/aparelhos', { certificado, prova: provarSessao(ap, b.desafio) });
    expect(estado(r.dados).aparelho).toBe(ap.endereco);
    type Ap = { endereco: string; nome: string; este: boolean; revogacao: unknown };
    const lista = (await b.pedir('GET', 'chaves/aparelhos')).dados['aparelhos'] as Ap[];
    expect(lista.map((a) => [a.nome, a.este]).sort()).toEqual([['Celular da Bia', true], ['Notebook de teste', false]]);
    const daA = (await biaA.pedir('GET', 'chaves/aparelhos')).dados['aparelhos'] as Ap[];
    expect(daA.find((a) => a.este)?.endereco).toBe(k.aparelho.endereco);
    biaB = { c: b, ap };
  }, 30_000);

  it('X4c-3 (R2e M4): a prova de posse para aparelho novo, a versão 1 só para o registrado e um aparelho, uma conta', async () => {
    const pessoa = identidadeDaSemente(bia.semente);
    const b = await cliente();
    await entrarComSenha(b, 'bia-x2@exemplo.local', 'senha da Bia 1');
    // aparelho novo sem a posse: versao (um app de antes); nada fica gravado
    const novo = novoAparelho().identidade;
    const v1 = emitirCertificado(pessoa, novo.publicas, 'Tablet da Bia');
    expect((await b.pedir('POST', 'chaves/aparelhos', { certificado: v1, prova: provarSessao(novo, b.desafio) })).dados['erro']).toBe('versao');
    expect(sql(`SELECT COUNT(*) FROM id_aparelhos WHERE endereco = '${novo.endereco}'`)).toBe('0');
    // o registrado (o notebook da Bia) com a versão 1 guardada: a 1 ainda liga, e a 2 troca o certificado guardado
    const notebookV1 = emitirCertificado(pessoa, bia.aparelho.publicas, 'Notebook de teste');
    sql(`UPDATE id_aparelhos SET certificado = '${JSON.stringify(notebookV1)}' WHERE endereco = '${bia.aparelho.endereco}'`);
    expect((await b.pedir('POST', 'chaves/aparelhos', { certificado: notebookV1, prova: provarSessao(bia.aparelho, b.desafio) })).dados['ok']).toBe(true);
    const notebookV2 = apresentarAparelho(pessoa, bia.aparelho, 'Notebook de teste');
    expect((await b.pedir('POST', 'chaves/aparelhos', { certificado: notebookV2, prova: provarSessao(bia.aparelho, b.desafio) })).dados['ok']).toBe(true);
    const guardado = () => JSON.parse(sql(`SELECT certificado FROM id_aparelhos WHERE endereco = '${bia.aparelho.endereco}'`)) as { v: number };
    expect(guardado().v).toBe(2);
    // depois da 2, a 1 ainda liga a sessão, mas não volta para o lugar dela
    expect((await b.pedir('POST', 'chaves/aparelhos', { certificado: notebookV1, prova: provarSessao(bia.aparelho, b.desafio) })).dados['ok']).toBe(true);
    expect(guardado().v).toBe(2);
    // o aparelho da Bia, apresentado (com a posse!) pela pessoa de outra conta: aparelho_alheio, e a linha da Bia fica
    const { c: rui, k: ruiK } = await criar('Rui Alheio', 'rui-alheio@exemplo.local', 'senha do Rui 1');
    const roubado = apresentarAparelho(identidadeDaSemente(ruiK.semente), bia.aparelho, 'Meu notebook');
    const r = await rui.pedir('POST', 'chaves/aparelhos', { certificado: roubado, prova: provarSessao(bia.aparelho, rui.desafio) });
    expect([r.status, r.dados['erro']]).toEqual([409, 'aparelho_alheio']);
    expect(sql(`SELECT GROUP_CONCAT(nome) FROM id_aparelhos WHERE endereco = '${bia.aparelho.endereco}'`)).toBe('Notebook de teste');
    // o banco não deixa duas linhas do mesmo endereço, nem com o código errado
    expect(() =>
      sql(`INSERT INTO id_aparelhos (conta_id, endereco, pessoa, certificado, nome, criado) SELECT conta_id, endereco, pessoa, certificado, nome, criado FROM id_aparelhos WHERE endereco = '${bia.aparelho.endereco}'`),
    ).toThrow(/Duplicate entry|UNIQUE constraint failed: id_aparelhos\.endereco/);
    // o pacote de uma conta nova com o aparelho de outra conta também não passa
    const cRui = await cliente();
    const kRepetido = await fazerChaves(cRui, 'senha qualquer 2');
    const pacote = comPedido(kRepetido.pessoa, cRui, { ...kRepetido.chaves, certificado: apresentarAparelho(kRepetido.pessoa, bia.aparelho, 'X'), prova: provarSessao(bia.aparelho, cRui.desafio) });
    const res = await criarCom(cRui, 'Zé', 'ze-alheio@exemplo.local', pacote);
    expect([res.status, res.dados['erro']]).toEqual([409, 'aparelho_alheio']);
    expect(sql("SELECT COUNT(*) FROM contas WHERE email = 'ze-alheio@exemplo.local'")).toBe('0');
  }, 60_000);

  let biaB: { c: Cliente; ap: ReturnType<typeof novoAparelho>['identidade'] };
  it('revogar: a geração nova vai só para quem fica; o revogado sai da conta e não volta', async () => {
    const pessoa = identidadeDaSemente(bia.semente);
    const g2 = chaveDeCaixa(bia.semente, 2);
    const revogacao = revogarAparelho(pessoa, biaB.ap.endereco);
    const paraA = { para: bia.aparelho.endereco, caixa: b64(fecharCaixa(bia.aparelho.publicas.cifrar, 'caixa-da-pessoa:2', g2.segredo)) };
    const paraB = { para: biaB.ap.endereco, caixa: b64(fecharCaixa(biaB.ap.publicas.cifrar, 'caixa-da-pessoa:2', g2.segredo)) };
    expect((await biaA.pedir('POST', 'chaves/aparelhos/revogar', { revogacao, caixa: declararCaixa(bia.semente, 3), entregas: [paraA] })).dados['erro']).toBe('geracao');
    expect((await biaA.pedir('POST', 'chaves/aparelhos/revogar', { revogacao, caixa: declararCaixa(bia.semente, 2), entregas: [paraA, paraB] })).dados['erro']).toBe('chaves');
    const r = await biaA.pedir('POST', 'chaves/aparelhos/revogar', { revogacao, caixa: declararCaixa(bia.semente, 2), entregas: [paraA] });
    expect(estado(r.dados).geracao).toBe(2);
    // o revogado: a sessão e o "lembrar" acabam
    expect((await biaB.c.pedir('GET', 'conta/eu')).dados['conta']).toBeNull();
    const lembrado = new Cliente(alvo().raiz);
    lembrado.lembrar = biaB.c.lembrar;
    expect((await lembrado.pedir('GET', 'conta/eu')).dados['conta']).toBeNull();
    // quem ficou recebe a geração 2 e a abre com a chave dele
    const caixas = (await biaA.pedir('GET', `chaves/caixa?para=${bia.aparelho.endereco}`)).dados['caixas'] as { id: number; contexto: string; caixa: string }[];
    expect(caixas.map((x) => x.contexto)).toEqual(['caixa-da-pessoa:2']);
    expect(b64(abrirCaixa(bia.aparelho, 'caixa-da-pessoa:2', doBase64url(caixas[0]!.caixa)!)!)).toBe(b64(g2.segredo));
    expect((await biaA.pedir('POST', 'chaves/caixa/apagar', { ids: caixas.map((x) => x.id) })).dados['ok']).toBe(true);
    expect((await biaA.pedir('GET', `chaves/caixa?para=${bia.aparelho.endereco}`)).dados['caixas']).toEqual([]);
    expect((await biaA.pedir('GET', `chaves/caixa?para=${biaB.ap.endereco}`)).status).toBe(403);
    // revogado não volta, nem revogado de novo
    expect((await biaA.pedir('POST', 'chaves/aparelhos/revogar', { revogacao, caixa: declararCaixa(bia.semente, 3), entregas: [] })).dados['erro']).toBe('revogado');
    const volta = await cliente();
    await entrarComSenha(volta, 'bia-x2@exemplo.local', 'senha da Bia 1');
    const cert = apresentarAparelho(pessoa, biaB.ap, 'Celular da Bia');
    expect((await volta.pedir('POST', 'chaves/aparelhos', { certificado: cert, prova: provarSessao(biaB.ap, volta.desafio) })).dados['erro']).toBe('revogado');
    const lista = (await biaA.pedir('GET', 'chaves/aparelhos')).dados['aparelhos'] as { endereco: string; revogacao: unknown }[];
    expect(lista.find((a) => a.endereco === biaB.ap.endereco)?.revogacao).toEqual(revogacao);
  }, 30_000);

  describe('M1: o aparelho que entra por uma mídia', () => {
    const lista = async (c: Cliente) => (await c.pedir('GET', 'chaves/aparelhos')).dados as { aparelhos: { endereco: string; este: boolean }[]; esperando: Record<string, unknown>[] };
    const AGORA = 1_798_600_000_000;
    const aprovado = (pessoa: Identidade, ap: Identidade, nome = 'Notebook') => ({ ficha: fazerFicha(ap, nome, AGORA), certificado: emitirPorCompletar(pessoa, ap.publicas, nome, AGORA) });

    it('fica esperando voltar, e o certificado inteiro o registra sem mexer na sessão de quem trouxe', async () => {
      const { c, k } = await criar('Mídia', 'midia@exemplo.local', 'senha-da-midia');
      const pessoa = identidadeDaSemente(k.semente);
      const { identidade: notebook } = novoAparelho();
      const p = aprovado(pessoa, notebook);
      expect((await c.pedir('POST', 'chaves/aparelhos/esperar', p)).dados).toEqual({ ok: true });
      expect((await c.pedir('POST', 'chaves/aparelhos/esperar', p)).dados).toEqual({ ok: true }); // de novo, tanto faz
      let l = await lista(c);
      expect(l.aparelhos).toHaveLength(1);
      expect(l.esperando).toMatchObject([{ endereco: notebook.endereco, nome: 'Notebook', criado: AGORA, revogado_em: null, revogacao: null }]);
      // o que está esperando não vale como certificado em rota nenhuma
      expect((await c.pedir('POST', 'chaves/aparelhos/trazer', { certificado: p.certificado })).dados).toMatchObject({ erro: 'chaves' });
      expect((await c.pedir('POST', 'chaves/aparelhos', { certificado: p.certificado, prova: provarSessao(notebook, c.desafio) })).dados).toMatchObject({ erro: 'chaves' });

      const inteiro = completarCertificado(p.certificado, notebook);
      expect((await c.pedir('POST', 'chaves/aparelhos/trazer', { certificado: inteiro })).dados).toEqual({ ok: true });
      expect((await c.pedir('POST', 'chaves/aparelhos/trazer', { certificado: inteiro })).dados).toEqual({ ok: true });
      l = await lista(c);
      expect(l.esperando).toEqual([]);
      expect(l.aparelhos).toHaveLength(2);
      expect(l.aparelhos.find((a) => a.este)?.endereco).not.toBe(notebook.endereco);
      // aprovar de novo quem já voltou não o põe para esperar
      expect((await c.pedir('POST', 'chaves/aparelhos/esperar', p)).dados).toEqual({ ok: true });
      expect((await lista(c)).esperando).toEqual([]);
      // o que entrou pelo kit chega com o certificado inteiro, sem ter esperado
      const { identidade: peloKit } = novoAparelho();
      expect((await c.pedir('POST', 'chaves/aparelhos/trazer', { certificado: apresentarAparelho(pessoa, peloKit, 'Pelo kit') })).dados).toEqual({ ok: true });
      expect((await lista(c)).aparelhos).toHaveLength(3);
    });

    it('tirado antes de voltar: nasce a geração nova e o certificado dele não entra mais', async () => {
      const { c, k } = await criar('Mídia 2', 'midia2@exemplo.local', 'senha-da-midia');
      const pessoa = identidadeDaSemente(k.semente);
      const { identidade: notebook } = novoAparelho();
      const p = aprovado(pessoa, notebook);
      await c.pedir('POST', 'chaves/aparelhos/esperar', p);
      const revogar = { revogacao: revogarAparelho(pessoa, notebook.endereco), caixa: declararCaixa(k.semente, 2), entregas: [] };
      const r = await c.pedir('POST', 'chaves/aparelhos/revogar', revogar);
      expect(r.dados, JSON.stringify(r.dados)).toMatchObject({ ok: true, chaves: { geracao: 2 } });
      expect((await lista(c)).esperando).toMatchObject([{ endereco: notebook.endereco, revogacao: { aparelho: notebook.endereco } }]);
      const inteiro = completarCertificado(p.certificado, notebook);
      expect((await c.pedir('POST', 'chaves/aparelhos/trazer', { certificado: inteiro })).dados).toMatchObject({ erro: 'revogado' });
      expect((await c.pedir('POST', 'chaves/aparelhos/esperar', p)).dados).toMatchObject({ erro: 'revogado' });
      expect((await c.pedir('POST', 'chaves/aparelhos', { certificado: inteiro, prova: provarSessao(notebook, c.desafio) })).dados).toMatchObject({ erro: 'revogado' });
      expect((await lista(c)).aparelhos).toHaveLength(1);
    });

    it('recusa a ficha de outro aparelho, a pessoa de outra conta e quem não entrou; a ficha achada na mídia não toma o aparelho do dono', async () => {
      const { c, k } = await criar('Mídia 3', 'midia3@exemplo.local', 'senha-da-midia');
      const { c: c2, k: k2 } = await criar('Mídia 4', 'midia4@exemplo.local', 'senha-da-midia');
      const pessoa = identidadeDaSemente(k.semente);
      const { identidade: notebook } = novoAparelho();
      const { identidade: outro } = novoAparelho();
      const p = aprovado(pessoa, notebook);
      const esperar = async (x: unknown, quem = c) => (await quem.pedir('POST', 'chaves/aparelhos/esperar', x as Record<string, unknown>)).dados['erro'];
      expect(await esperar({ ...p, ficha: fazerFicha(outro, 'Notebook', AGORA) })).toBe('chaves');
      expect(await esperar({ ...p, ficha: fazerFicha(notebook, 'Outro nome', AGORA) })).toBe('chaves');
      expect(await esperar({ ...p, ficha: { ...p.ficha, criado: AGORA + 1 } })).toBe('chaves');
      expect(await esperar({ ...p, certificado: { ...p.certificado, nome: 'Outro nome' } })).toBe('chaves');
      expect(await esperar({ certificado: p.certificado })).toBe('chaves');
      expect(await esperar(p, c2)).toBe('outra_pessoa');
      expect(await esperar(p, await cliente())).toBe('login');
      const inteiro = completarCertificado(p.certificado, notebook);
      expect((await c2.pedir('POST', 'chaves/aparelhos/trazer', { certificado: inteiro })).dados).toMatchObject({ erro: 'outra_pessoa' });
      expect((await (await cliente()).pedir('POST', 'chaves/aparelhos/trazer', { certificado: inteiro })).dados).toMatchObject({ erro: 'login' });
      expect((await c.pedir('POST', 'chaves/aparelhos/trazer', { certificado: emitirCertificado(pessoa, notebook.publicas, 'Notebook', AGORA) })).dados).toMatchObject({ erro: 'versao' });
      // quem achou a mídia aprova a ficha na conta dele, e o dono registra o aparelho do mesmo jeito
      expect(await esperar({ ficha: p.ficha, certificado: emitirPorCompletar(identidadeDaSemente(k2.semente), notebook.publicas, 'Notebook', AGORA) }, c2)).toBeUndefined();
      expect((await c.pedir('POST', 'chaves/aparelhos/trazer', { certificado: inteiro })).dados).toEqual({ ok: true });
    });

    it('quem espera também conta no limite de 30', async () => {
      const { c, k } = await criar('Mídia 5', 'midia5@exemplo.local', 'senha-da-midia');
      const pessoa = identidadeDaSemente(k.semente);
      const esperando = Array.from({ length: 30 }, () => aprovado(pessoa, novoAparelho().identidade));
      const erros: unknown[] = [];
      for (const p of esperando) erros.push((await c.pedir('POST', 'chaves/aparelhos/esperar', p)).dados['erro']);
      expect(erros).toEqual([...Array.from({ length: 29 }, () => undefined), 'muitos']);
      expect((await c.pedir('POST', 'chaves/aparelhos/trazer', { certificado: apresentarAparelho(pessoa, novoAparelho().identidade, 'Mais um') })).dados).toMatchObject({ erro: 'muitos' });
      expect((await c.pedir('POST', 'chaves/aparelhos/esperar', esperando[0]!)).dados).toEqual({ ok: true });
    });
  });

  it('a caixa de entrada: só para aparelhos da conta, com contexto e tamanho conferidos', async () => {
    const caixa = b64(fecharCaixa(bia.aparelho.publicas.cifrar, 'x', new Uint8Array(4)));
    expect((await biaA.pedir('POST', 'chaves/caixa', { para: novoAparelho().identidade.endereco, contexto: 'x', caixa })).dados['erro']).toBe('nao_existe');
    expect((await biaA.pedir('POST', 'chaves/caixa', { para: bia.aparelho.endereco, contexto: 'x', caixa })).dados['erro']).toBe('chaves');
    expect((await biaA.pedir('POST', 'chaves/caixa', { para: bia.aparelho.endereco, contexto: 'Ruim!', caixa })).dados['erro']).toBe('chaves');
    expect((await biaA.pedir('POST', 'chaves/caixa', { para: bia.aparelho.endereco, contexto: 'x', caixa: 'AAAA' })).dados['erro']).toBe('chaves');
  });

  it('"confirme no outro aparelho": com o cofre trancado, a cópia guardada num aparelho seu entrega a semente ao novo', async () => {
    expect((await biaA.pedir('POST', 'chaves/guarda', {})).dados['erro']).toBe('nao_trancado');
    const { c: novo, kdf, nova } = await redefinir('bia-x2@exemplo.local', 'senha nova da Bia');
    passarEspera();
    // A1: a sessão aberta do aparelho de antes caiu (podia ser um celular roubado); ele entra com a senha nova
    expect((await biaA.pedir('POST', 'chaves/guarda', {})).dados['erro']).toBe('login');
    await entrarComSenha(biaA, 'bia-x2@exemplo.local', 'senha nova da Bia');
    expect((await biaA.pedir('POST', 'chaves/aparelhos', { certificado: bia.certificado, prova: provarSessao(bia.aparelho, biaA.desafio) })).dados['ok']).toBe(true);
    // o aparelho de antes pode abrir a cópia dele sozinho...
    const propria = await biaA.pedir('POST', 'chaves/guarda', {});
    expect(abrirGuardado(bia.guardado, doBase64url(propria.dados['guarda'] as string)!, bia.aparelho.endereco)).not.toBeNull();
    // ... ou atender o pedido do aparelho novo
    const n = novoAparelho().identidade;
    const pedido = await novo.pedir('POST', 'chaves/pedidos', { publicas: publicasParaJson(n.publicas), nome: 'Celular novo' });
    const id = (pedido.dados['pedido'] as { id: number }).id;
    expect((await novo.pedir('GET', 'chaves/pedidos')).dados['pedidos']).toEqual([]);
    expect((await novo.pedir('POST', 'chaves/guarda', { pedido: id })).dados['erro']).toBe('sem_aparelho');
    const vistos = (await biaA.pedir('GET', 'chaves/pedidos')).dados['pedidos'] as { id: number; nome: string; publicas: unknown }[];
    expect(vistos).toMatchObject([{ id, nome: 'Celular novo', publicas: publicasParaJson(n.publicas) }]);
    const antes = emails().length;
    const g = await biaA.pedir('POST', 'chaves/guarda', { pedido: id });
    const semente = abrirGuardado(bia.guardado, doBase64url(g.dados['guarda'] as string)!, bia.aparelho.endereco)!;
    expect(identidadeDaSemente(semente).endereco).toBe(bia.pessoa.endereco);
    expect(emails().length).toBe(antes + 1);
    expect(ultimoEmail()).toContain('Celular novo');
    expect((await biaA.pedir('POST', 'chaves/caixa', { para: n.endereco, contexto: 'semente-da-pessoa', caixa: b64(levarSemente(semente, n.publicas.cifrar)) })).dados['ok']).toBe(true);
    expect((await biaA.pedir('GET', 'chaves/pedidos')).dados['pedidos']).toEqual([]);
    // ninguém de fora lê a caixa do aparelho novo
    expect((await biaA.pedir('GET', `chaves/caixa?para=${n.endereco}`)).status).toBe(403);
    // o aparelho novo recebe, refaz o cofre com a senha nova e se apresenta
    const caixas = (await novo.pedir('GET', `chaves/caixa?para=${n.endereco}`)).dados['caixas'] as { caixa: string }[];
    const recebida = receberSemente(n, doBase64url(caixas[0]!.caixa)!)!;
    const pessoa = identidadeDaSemente(recebida);
    expect(pessoa.endereco).toBe(bia.pessoa.endereco);
    const cofre = fecharCofre(recebida, nova.cofre, kdf);
    expect(estado((await novo.pedir('POST', 'chaves/cofre', { cofre, assinatura: assinarCofre(pessoa, cofre) })).dados).trancado).toBe(false);
    const cert = apresentarAparelho(pessoa, n, 'Celular novo');
    expect(estado((await novo.pedir('POST', 'chaves/aparelhos', { certificado: cert, guarda: b64(guardarSemente(recebida, n.endereco).guarda), prova: provarSessao(n, novo.desafio) })).dados).aparelho).toBe(n.endereco);
    // cofre de novo em dia: a guarda não sai mais
    expect((await biaA.pedir('POST', 'chaves/guarda', {})).dados['erro']).toBe('nao_trancado');
  }, 30_000);

  it('sem kit e sem outro aparelho: a conta recomeça com uma pessoa nova, e os aparelhos de antes saem', async () => {
    const { c: antigo, k } = await criar('Cida Chaves', 'cida-x2@exemplo.local', 'senha da Cida 1');
    const { c, kdf } = await redefinir('cida-x2@exemplo.local', 'senha nova da Cida');
    passarEspera();
    const nova = await fazerChaves(c, 'senha nova da Cida', { kdf });
    const errada = await derivarDaSenha('outra', kdf);
    expect((await c.pedir('POST', 'chaves/pessoa', { entrar: b64(errada.entrar), chaves: nova.chaves })).dados['erro']).toBe('senha_atual');
    const outroKdf = await fazerChaves(c, 'senha nova da Cida');
    expect((await c.pedir('POST', 'chaves/pessoa', { entrar: nova.chaves.entrar, chaves: outroKdf.chaves })).dados['erro']).toBe('chaves');
    // o aparelho de antes estava com um documento aberto: o aviso dele sai junto
    sql(`INSERT INTO doc_espacos (nome, dono_conta) SELECT 'presenca-da-cida', id FROM contas WHERE email = 'cida-x2@exemplo.local'`);
    sql(`INSERT INTO doc_presenca (espaco_id, doc, aparelho, expira_em, bytes) SELECT id, 'um-doc', '${k.aparelho.endereco}', NOW() + INTERVAL 30 SECOND, X'00' FROM doc_espacos WHERE nome = 'presenca-da-cida'`);
    const avisos = () => sql(`SELECT COUNT(*) FROM doc_presenca WHERE aparelho = '${k.aparelho.endereco}'`);
    expect(avisos()).toBe('1');
    const r = await c.pedir('POST', 'chaves/pessoa', { entrar: nova.chaves.entrar, chaves: nova.chaves });
    expect(estado(r.dados)).toMatchObject({ trancado: false, pessoa: { endereco: nova.pessoa.endereco }, aparelho: nova.aparelho.endereco });
    expect(nova.pessoa.endereco).not.toBe(k.pessoa.endereco);
    expect(avisos()).toBe('0');
    const lista = (await c.pedir('GET', 'chaves/aparelhos')).dados['aparelhos'] as { endereco: string }[];
    expect(lista.map((a) => a.endereco)).toEqual([nova.aparelho.endereco]);
    expect((await antigo.pedir('GET', 'conta/eu')).dados['conta']).toBeNull();
    expect((await c.pedir('POST', 'chaves/pessoa', { entrar: nova.chaves.entrar, chaves: nova.chaves })).dados['erro']).toBe('nao_trancado');
  }, 30_000);

  it('o kit conferido fica registrado; sair tira o aparelho da conta', async () => {
    const { c, k } = await criar('Dora Chaves', 'dora-x2@exemplo.local', 'senha da Dora 1');
    expect((await c.pedir('POST', 'chaves/kit', {})).dados['ok']).toBe(true);
    expect(estado((await c.pedir('GET', 'chaves/eu')).dados).kit_conferido).toBe(true);
    await c.pedir('POST', 'conta/sair', {});
    const outro = await cliente();
    await entrarComSenha(outro, 'dora-x2@exemplo.local', 'senha da Dora 1');
    expect((await outro.pedir('GET', 'chaves/aparelhos')).dados['aparelhos']).toEqual([]);
    expect(sql(`SELECT COUNT(*) FROM id_aparelhos WHERE endereco = '${k.aparelho.endereco}'`)).toBe('0');
  }, 30_000);

  it('A1: redefinir pelo e-mail derruba as outras sessões abertas, e elas não pegam a guarda', async () => {
    const { c: ladrao } = await criar('Gil Chaves', 'gil-x2@exemplo.local', 'senha do Gil 1');
    const outra = await cliente();
    await entrarComSenha(outra, 'gil-x2@exemplo.local', 'senha do Gil 1');
    const lembrado = new Cliente(alvo().raiz);
    lembrado.lembrar = ladrao.lembrar;
    const { c: dona } = await redefinir('gil-x2@exemplo.local', 'senha nova do Gil');
    expect((await ladrao.pedir('GET', 'conta/eu')).dados['conta']).toBeNull();
    expect((await outra.pedir('GET', 'conta/eu')).dados['conta']).toBeNull();
    expect((await lembrado.pedir('GET', 'conta/eu')).dados['conta']).toBeNull();
    expect((await ladrao.pedir('POST', 'chaves/guarda', {})).dados['erro']).toBe('login');
    // a sessão de quem redefiniu continua; entrar de novo com a senha nova vale
    expect((await dona.pedir('GET', 'conta/eu')).dados['conta']).toMatchObject({ email: 'gil-x2@exemplo.local' });
    const volta = await cliente();
    expect((await entrarComSenha(volta, 'gil-x2@exemplo.local', 'senha nova do Gil')).dados['ok']).toBe(true);
    expect((await volta.pedir('GET', 'conta/eu')).dados['conta']).toMatchObject({ email: 'gil-x2@exemplo.local' });
  }, 30_000);

  it('A1: trocar a senha derruba as outras sessões; esta continua', async () => {
    const { c } = await criar('Hugo Chaves', 'hugo-x2@exemplo.local', 'senha do Hugo 1');
    const outra = await cliente();
    const e = estado((await entrarComSenha(outra, 'hugo-x2@exemplo.local', 'senha do Hugo 1')).dados);
    const velha = await derivarDaSenha('senha do Hugo 1', e.kdf);
    const semente = abrirCofre(e.cofre, velha.cofre)!;
    const kdf = novosParametros();
    const nova = await derivarDaSenha('senha nova do Hugo', kdf);
    const cofre = fecharCofre(semente, nova.cofre, kdf);
    const ok = await c.pedir('POST', 'conta/senha', { entrar_atual: b64(velha.entrar), entrar: b64(nova.entrar), cofre, assinatura: assinarCofre(identidadeDaSemente(semente), cofre) });
    expect(ok.dados['ok']).toBe(true);
    expect((await c.pedir('GET', 'conta/eu')).dados['conta']).toMatchObject({ email: 'hugo-x2@exemplo.local' });
    expect((await outra.pedir('GET', 'conta/eu')).dados['conta']).toBeNull();
  }, 30_000);

  it('B1: o desafio da sessão muda ao entrar', async () => {
    await criar('Iris Chaves', 'iris-x2@exemplo.local', 'senha da Iris 1');
    const c = await cliente();
    const antes = c.desafio;
    expect(antes).toMatch(/^[0-9a-f]{64}$/);
    await entrarComSenha(c, 'iris-x2@exemplo.local', 'senha da Iris 1');
    expect(c.desafio).toMatch(/^[0-9a-f]{64}$/);
    expect(c.desafio).not.toBe(antes);
  }, 30_000);

  it('M9: a geração da chave de caixa só chega pela rota de revogar, e cada declaração fica guardada', async () => {
    const falsa = b64(fecharCaixa(bia.aparelho.publicas.cifrar, 'caixa-da-pessoa:9', new Uint8Array(32)));
    const r = await biaA.pedir('POST', 'chaves/caixa', { para: novoAparelho().identidade.endereco, contexto: 'caixa-da-pessoa:9', caixa: falsa });
    expect([r.status, r.dados['erro']]).toEqual([403, 'contexto']);
    const id = sql("SELECT id FROM contas WHERE email = 'bia-x2@exemplo.local'");
    const g2 = chaveDeCaixa(bia.semente, 2);
    expect(JSON.parse(sql(`SELECT declaracao FROM id_declaracoes WHERE conta_id = ${id} AND geracao = 2`))).toMatchObject({ geracao: 2, cifrar: b64(g2.publica) });
    expect(sql(`SELECT COUNT(*) FROM id_declaracoes WHERE conta_id = ${id} AND geracao = 1`)).toBe('1');
  }, 30_000);

  it('M1b: começar uma pessoa nova manda o aviso por e-mail', async () => {
    await criar('Joana Chaves', 'joana-x2@exemplo.local', 'senha da Joana 1');
    const { c, kdf } = await redefinir('joana-x2@exemplo.local', 'senha nova da Joana');
    passarEspera();
    const nova = await fazerChaves(c, 'senha nova da Joana', { kdf });
    const antes = emails().length;
    expect((await c.pedir('POST', 'chaves/pessoa', { entrar: nova.chaves.entrar, chaves: nova.chaves, app: 'vernakula' })).dados['ok']).toBe(true);
    await new Promise((r) => setTimeout(r, 300));
    expect(emails().length).toBe(antes + 1);
    expect(ultimoEmail()).toContain('chaves novas');
  }, 30_000);

  it('X2c-4 (M1c): depois de redefinir pelo e-mail, a guarda, o pedido e a pessoa nova esperam 72 h; a senha de antes fica guardada', async () => {
    const email = 'lia-x2@exemplo.local';
    const { c: dona, k } = await criar('Lia Espera', email, 'senha da Lia 1');
    const hashAntes = sql(`SELECT senha_hash FROM contas WHERE email = '${email}'`);
    const antes = () => sql(`SELECT f.senha_antes FROM id_cofres f JOIN contas c ON c.id = f.conta_id WHERE c.email = '${email}'`);
    const { c } = await redefinir(email, 'senha nova da Lia');
    const e = (await c.pedir('GET', 'chaves/eu')).dados['chaves'] as Estado & { redefinida_em: number; espera_ate: number };
    expect(e.trancado).toBe(true);
    expect(e.espera_ate - e.redefinida_em).toBe(72 * 3600 * 1000);
    expect(e.espera_ate).toBeGreaterThan(Date.now());
    const pedido = await c.pedir('POST', 'chaves/pedidos', { publicas: publicasParaJson(novoAparelho().identidade.publicas), nome: 'Celular novo' });
    expect(pedido.status).toBe(409);
    expect(pedido.dados).toMatchObject({ erro: 'espera', ate: e.espera_ate });
    expect((await c.pedir('POST', 'chaves/pessoa', {})).dados['erro']).toBe('espera');
    // o aparelho de antes entra com a senha nova, mas a cópia dele espera também
    await entrarComSenha(dona, email, 'senha nova da Lia');
    expect((await dona.pedir('POST', 'chaves/aparelhos', { certificado: k.certificado, prova: provarSessao(k.aparelho, dona.desafio) })).dados['ok']).toBe(true);
    expect((await dona.pedir('POST', 'chaves/guarda', {})).dados['erro']).toBe('espera');
    // a senha de antes ficou guardada; a segunda redefinição recomeça a espera e não a troca
    expect(antes()).toBe(hashAntes);
    await redefinir(email, 'senha nova da Lia 2');
    expect(antes()).toBe(hashAntes);
    // passadas as 72 h, a guarda sai
    passarEspera();
    await entrarComSenha(dona, email, 'senha nova da Lia 2');
    expect((await dona.pedir('POST', 'chaves/aparelhos', { certificado: k.certificado, prova: provarSessao(k.aparelho, dona.desafio) })).dados['ok']).toBe(true);
    expect(estado((await dona.pedir('GET', 'chaves/eu')).dados)).toMatchObject({ trancado: true, espera_ate: null });
    expect((await dona.pedir('POST', 'chaves/guarda', {})).dados['ok']).toBe(true);
  }, 60_000);

  it('X2c-4 (M1d): sem a senha e sem sessão, o aparelho assina o pedido: vê o aviso, tira outro aparelho e cancela a redefinição', async () => {
    const email = 'rui-x2@exemplo.local';
    const { k } = await criar('Rui Corrida', email, 'senha do Rui 1');
    const pessoa = identidadeDaSemente(k.semente);
    // o segundo aparelho do Rui
    const b = await cliente();
    await entrarComSenha(b, email, 'senha do Rui 1');
    const ib = novoAparelho().identidade;
    const certB = apresentarAparelho(pessoa, ib, 'Celular do Rui');
    expect((await b.pedir('POST', 'chaves/aparelhos', { certificado: certB, prova: provarSessao(ib, b.desafio) })).dados['ok']).toBe(true);
    /** Um navegador sem sessão: o desafio, o pedido assinado (`mexer` estraga o pedido depois de assinado). */
    const assinado = async (quem: Identidade, acao: AcaoDoPedido, alvo: string | null, mexer?: (p: object) => object) => {
      const s = await cliente();
      const d = (await s.pedir('POST', 'chaves/desafio', {})).dados['desafio'] as string;
      expect(d).toMatch(/^[0-9a-f]{64}$/);
      const p = assinarPedido(quem, k.pessoa.endereco, acao, alvo, d, s.servidor);
      return s.pedir('POST', 'chaves/assinado', { pedido: mexer ? mexer(p) : p });
    };
    // sem redefinição: o aviso não tem nada; tirar e cancelar não valem
    expect((await assinado(k.aparelho, 'ver', null)).dados).toMatchObject({ ok: true, trancado: false, redefinida_em: null, pode_cancelar: false });
    expect((await assinado(k.aparelho, 'tirar', ib.endereco)).dados['erro']).toBe('nao_trancado');
    expect((await assinado(k.aparelho, 'cancelar', null)).dados['erro']).toBe('nao_trancado');
    // recusados com a mesma resposta: aparelho de fora, o pedido mexido, campo a mais, o desafio de outra sessão ou usado de novo
    expect((await assinado(novoAparelho().identidade, 'ver', null)).status).toBe(403);
    expect((await assinado(k.aparelho, 'ver', null, (p) => ({ ...p, acao: 'cancelar' }))).dados['erro']).toBe('assinatura');
    expect((await assinado(k.aparelho, 'ver', null, (p) => ({ ...p, extra: 1 }))).dados['erro']).toBe('assinatura');
    {
      const s = await cliente();
      const outra = await cliente();
      const d = (await s.pedir('POST', 'chaves/desafio', {})).dados['desafio'] as string;
      const p = assinarPedido(k.aparelho, k.pessoa.endereco, 'ver', null, d, s.servidor);
      expect((await outra.pedir('POST', 'chaves/assinado', { pedido: p })).dados['erro']).toBe('assinatura');
      expect((await s.pedir('POST', 'chaves/assinado', { pedido: p })).dados['ok']).toBe(true);
      expect((await s.pedir('POST', 'chaves/assinado', { pedido: p })).dados['erro']).toBe('assinatura');
    }
    // X13-9: o pedido feito para outro servidor diz isso (com `assinatura`, o app apagaria as chaves daqui), e trocar o nome depois estraga a assinatura
    {
      const s = await cliente();
      const desafio = async () => (await s.pedir('POST', 'chaves/desafio', {})).dados['desafio'] as string;
      const repassado = assinarPedido(k.aparelho, k.pessoa.endereco, 'ver', null, await desafio(), 'https://outro.exemplo');
      const r = await s.pedir('POST', 'chaves/assinado', { pedido: repassado });
      expect([r.status, r.dados['erro']]).toEqual([409, 'outro_servidor']);
      const trocado = { ...assinarPedido(k.aparelho, k.pessoa.endereco, 'ver', null, await desafio(), 'https://outro.exemplo'), servidor: s.servidor };
      expect((await s.pedir('POST', 'chaves/assinado', { pedido: trocado })).dados['erro']).toBe('assinatura');
      const { servidor: _, ...semNome } = assinarPedido(k.aparelho, k.pessoa.endereco, 'ver', null, await desafio(), s.servidor);
      expect((await s.pedir('POST', 'chaves/assinado', { pedido: semNome })).dados['erro']).toBe('versao');
    }
    // quem tem o e-mail do Rui redefine a senha
    const { c: ladrao } = await redefinir(email, 'senha do ladrão');
    const v = (await assinado(k.aparelho, 'ver', null)).dados as { trancado: boolean; espera_ate: number; pode_cancelar: boolean; aparelhos: { endereco: string; este: boolean; tirado: boolean }[] };
    expect(v).toMatchObject({ ok: true, trancado: true, pode_cancelar: true });
    expect(v.espera_ate).toBeGreaterThan(Date.now());
    expect(v.aparelhos.map((a) => [a.endereco, a.este, a.tirado]).sort()).toEqual(
      [
        [k.aparelho.endereco, true, false],
        [ib.endereco, false, false],
      ].sort(),
    );
    // o Rui tira o celular (perdido) sem a senha: ele perde a guarda e não assina nem volta mais
    expect((await assinado(k.aparelho, 'tirar', ib.endereco)).dados).toMatchObject({ ok: true, tirado: ib.endereco });
    expect(sql(`SELECT CONCAT(guarda IS NULL, tirado_em IS NOT NULL) FROM id_aparelhos WHERE endereco = '${ib.endereco}'`)).toBe('11');
    expect((await assinado(k.aparelho, 'tirar', ib.endereco)).dados['erro']).toBe('tirado');
    expect((await assinado(ib, 'ver', null)).dados['erro']).toBe('assinatura');
    expect((await ladrao.pedir('POST', 'chaves/aparelhos', { certificado: certB, prova: provarSessao(ib, ladrao.desafio) })).dados['erro']).toBe('revogado');
    // e cancela a redefinição: o ladrão sai, a senha dele não entra mais, e a de antes volta
    const antes = emails().length;
    expect((await assinado(k.aparelho, 'cancelar', null)).dados).toMatchObject({ ok: true, cancelada: true });
    expect((await ladrao.pedir('GET', 'conta/eu')).dados['conta']).toBeNull();
    expect(emails().length).toBe(antes + 1);
    expect(ultimoEmail()).toContain('cancelou a redefinição');
    expect((await entrarComSenha(await cliente(), email, 'senha do ladrão')).dados['erro']).toBe('dados');
    const volta = await entrarComSenha(await cliente(), email, 'senha do Rui 1');
    expect(volta.dados['ok']).toBe(true);
    expect(estado(volta.dados)).toMatchObject({ trancado: false, redefinida_em: null, espera_ate: null });
    expect(estado(volta.dados).cofre).toEqual(k.chaves.cofre);
    expect(sql(`SELECT CONCAT(f.senha_antes IS NULL, f.kdf_antes IS NULL) FROM id_cofres f JOIN contas c ON c.id = f.conta_id WHERE c.email = '${email}'`)).toBe('11');
    expect((await assinado(k.aparelho, 'cancelar', null)).dados['erro']).toBe('nao_trancado');
  }, 60_000);

  it('sem login, as rotas das chaves pedem login', async () => {
    const c = await cliente();
    for (const [m, rota] of [['GET', 'chaves/eu'], ['GET', 'chaves/aparelhos'], ['POST', 'chaves/cofre'], ['POST', 'chaves/aparelhos'], ['POST', 'chaves/guarda'], ['POST', 'chaves/pedidos']] as const) {
      expect((await c.pedir(m, rota, m === 'POST' ? {} : undefined)).dados['erro']).toBe('login');
    }
  });

  // ---------- X2, parte 2: o app de verdade (packages/interface/src/chaves.ts) contra o servidor ----------
  describe('o app (chaves.ts): cada "aparelho" com o cookie e o armazém dele', () => {
    type Aparelho = { c: Cliente; m: Map<string, string> };
    async function aparelho(): Promise<Aparelho> {
      sql('DELETE FROM tentativas_entrada');
      return { c: await cliente(), m: new Map() };
    }
    /** O que o servidor pede a mais para criar conta: o app ainda não tem onde digitar (X13-8). */
    const comOCodigo = (rota: string, corpo: unknown) => (rota === 'conta/criar' ? { ...(corpo as object), ...alvo().criar } : corpo);
    /** Passa a falar "deste" aparelho (o chaves.ts guarda o estado em memória como uma aba guardaria). */
    async function em(a: Aparelho) {
      app.usarPonte((async (metodo: 'GET' | 'POST', rota: string, corpo?: unknown) => (await a.c.pedir(metodo, rota, comOCodigo(rota, corpo))).dados) as app.Pedir, a.c.servidor);
      usarArmazem({ getItem: (k) => a.m.get(k) ?? null, setItem: (k, v) => void a.m.set(k, v), removeItem: (k) => void a.m.delete(k) });
      const v = await app.verChaves();
      return v;
    }
    const criarPeloApp = (nome: string, email: string, senha: string) => {
      limparLimites();
      return alvo().criarPeloApp({ nome, email }, senha);
    };
    const guardado = (a: Aparelho) => [...a.m.entries()].filter(([k]) => /^ekfrase\.aparelho\.[0-9a-f]{32}$/.test(k));
    afterAll(() => {
      app.usarPonte(null);
      usarArmazem(null);
    });

    let kit: string[] = [];
    let um: Aparelho;
    it('criar conta: a pessoa nasce aqui, o kit volta e só o par do aparelho fica guardado', async () => {
      um = await aparelho();
      await em(um);
      expect(await app.criarConta({ nome: 'Eva App', email: 'eva-app@exemplo.local', senha: 'curta', idioma: 'pt-BR' })).toMatchObject({ ok: false, erro: 'senha_curta' });
      const r = await criarPeloApp('Eva App', 'eva-app@exemplo.local', 'senha da Eva 1');
      expect(r.ok && r.conta.email).toBe('eva-app@exemplo.local');
      if (!r.ok || r.situacao.tipo !== 'aberto') throw new Error('não abriu');
      kit = [...r.situacao.kit!.palavras];
      expect(kit).toHaveLength(12);
      const semente = pessoaDoKitTeste(kit);
      const [[, json]] = guardado(um) as [[string, string]];
      expect(json).not.toContain(b64(semente)); // nunca a semente da pessoa
      expect(Object.keys((JSON.parse(json) as { caixas: object }).caixas)).toEqual(['1']);
      expect(app.estadoDasChaves()).toMatchObject({ trancado: false, kit_conferido: false, geracao: 1 });
      expect(app.conferirPalavras(r.situacao.kit!, [0, 5, 11], [kit[0]!, kit[5]!.toUpperCase(), kit[11]!.slice(0, 4)])).toBe(true);
      expect(app.conferirPalavras(r.situacao.kit!, [0], [kit[1]!])).toBe(false);
      expect((await app.marcarKitConferido()).ok).toBe(true);
      expect((await app.verChaves()).ok && app.estadoDasChaves()?.kit_conferido).toBe(true);
    }, 30_000);

    let dois: Aparelho;
    it('entrar em outro aparelho: abre o cofre, apresenta este aparelho e vê o kit com a senha', async () => {
      dois = await aparelho();
      await em(dois);
      expect(await app.entrar('eva-app@exemplo.local', 'senha errada')).toMatchObject({ ok: false, erro: 'dados' });
      const passos: number[] = [];
      const r = await app.entrar('Eva-App@Exemplo.local', 'senha da Eva 1', { aoProgredir: (f) => passos.push(f) });
      expect(r.ok && r.situacao).toEqual({ tipo: 'aberto', kitConferido: true });
      expect(passos.length).toBeGreaterThan(0);
      const l = await app.listarAparelhos();
      expect(l.ok && l.aparelhos.map((a) => [a.este, a.confere, a.revogado]).sort()).toEqual([[false, true, false], [true, true, false]]);
      const v = await app.verKit('senha da Eva 1');
      expect(v.ok && v.kit.palavras).toEqual(kit);
      expect(await app.verKit('outra')).toMatchObject({ ok: false, erro: 'senha_atual' });
      // a prova da senha que a ponte aceita (trocar o e-mail, excluir)
      const p = await app.provaDaSenha('senha da Eva 1');
      expect(p.ok && 'entrar_atual' in p.campos).toBe(true);
      if (p.ok) expect((await dois.c.pedir('POST', 'conta/perfil', { nome: 'Eva App', email: 'eva-app2@exemplo.local', ...p.campos })).dados).toMatchObject({ ok: true, email_pendente: 'eva-app2@exemplo.local' });
    }, 30_000);

    it('revogar: a geração 2 chega a quem fica; o revogado sai', async () => {
      await em(um);
      const l = await app.listarAparelhos();
      const alvo = l.ok ? l.aparelhos.find((a) => !a.este)!.endereco : '';
      expect(await app.revogar(alvo, 'senha errada')).toMatchObject({ ok: false, erro: 'senha_atual' });
      const r = await app.revogar(alvo, 'senha da Eva 1');
      expect(r.ok && r.chaves.geracao).toBe(2);
      expect([...app.geracoesDesteAparelho().keys()].sort()).toEqual([1, 2]);
      expect((await dois.c.pedir('GET', 'conta/eu')).dados['conta']).toBeNull();
      // o revogado entra de novo com a senha: as chaves velhas daqui são jogadas fora e ele vira outro aparelho
      await em(dois);
      const de = await app.entrar('eva-app@exemplo.local', 'senha da Eva 1');
      expect(de.ok && de.situacao.tipo).toBe('aberto');
      expect(app.estadoDasChaves()?.aparelho).not.toBe(alvo);
      expect([...app.geracoesDesteAparelho().keys()].sort()).toEqual([1, 2]);
    }, 30_000);

    it('FB-0070: quem ficou logado pega sozinho a geração nova; FB-0066: a sessão sem as chaves aqui abre com a senha', async () => {
      // o "celular" entra e fica logado
      const celular = await aparelho();
      await em(celular);
      expect((await app.entrar('eva-app@exemplo.local', 'senha da Eva 1')).ok).toBe(true);
      expect([...app.geracoesDesteAparelho().keys()].sort()).toEqual([1, 2]);
      // no "computador", outro aparelho sai da conta: nasce a geração 3, que espera na caixa do celular
      await em(dois);
      const doDois = app.estadoDasChaves()!.aparelho!;
      await em(um);
      const r = await app.revogar(doDois, 'senha da Eva 1');
      expect(r.ok && r.chaves.geracao).toBe(3);
      // o celular não entra de novo: só pergunta pelas chaves (o app ao abrir) e a geração 3 chega pela caixa
      await em(celular);
      expect([...app.geracoesDesteAparelho().keys()].sort()).toEqual([1, 2, 3]);
      expect(app.temAGeracaoDeAgora()).toBe(true);
      expect(app.chavesAqui()).toBe('aberto');

      // o app instalado no iPhone: a mesma sessão, sem nada guardado
      const instalado: Aparelho = { c: celular.c, m: new Map() };
      await em(instalado);
      expect(app.chavesAqui()).toBe('sem-aparelho');
      expect(app.aparelhoParaDocumentos()).toBeNull();
      expect(await app.abrirNesteAparelho('senha errada')).toMatchObject({ ok: false, erro: 'senha_atual' });
      let avisou = 0;
      const parar = app.aoMudarChaves(() => avisou++);
      expect((await app.abrirNesteAparelho('senha da Eva 1')).ok).toBe(true);
      parar();
      expect(avisou).toBeGreaterThan(0);
      expect(app.chavesAqui()).toBe('aberto');
      expect([...app.geracoesDesteAparelho().keys()].sort()).toEqual([1, 2, 3]);
      expect(guardado(instalado)).toHaveLength(1);
      const l = await app.listarAparelhos();
      expect(l.ok && l.aparelhos.find((a) => a.este)?.endereco).toBe(app.aparelhoParaDocumentos()!.identidade.endereco);
    }, 60_000);

    it('trocar a senha: o cofre é refeito; a senha de antes não entra mais', async () => {
      await em(um);
      expect(await app.trocarSenha('errada', 'senha nova da Eva')).toMatchObject({ ok: false, erro: 'senha_atual' });
      expect((await app.trocarSenha('senha da Eva 1', 'senha nova da Eva')).ok).toBe(true);
      const tres = await aparelho();
      await em(tres);
      expect(await app.entrar('eva-app@exemplo.local', 'senha da Eva 1')).toMatchObject({ ok: false, erro: 'dados' });
      expect((await app.entrar('eva-app@exemplo.local', 'senha nova da Eva')).ok).toBe(true);
    }, 30_000);

    it('M1: aprovar quem nunca vê a internet, tirá-lo e deixá-lo voltar (por-midia.ts)', async () => {
      const pc = await aparelho();
      await em(pc);
      const conta = await criarPeloApp('Mídia App', 'midia-app@exemplo.local', 'senha da mídia');
      expect(conta.ok).toBe(true);
      const { pessoa, aparelho: eu } = app.estadoDasChaves()!;
      const semRede = (async () => ({ ok: false, erro: 'rede' })) as unknown as app.Pedir;
      /** Senta na frente do que não tem internet. */
      const noOutro = (a: Aparelho) => {
        usarArmazem({ getItem: (k) => a.m.get(k) ?? null, setItem: (k, v) => void a.m.set(k, v), removeItem: (k) => void a.m.delete(k) });
        app.usarPonte(semRede);
        app.paraAMidia.mudar(null);
        midia.abrirSemInternet();
      };
      const pedir = async (nome: string) => {
        const a: Aparelho = { c: pc.c, m: new Map() };
        noOutro(a);
        const p = await midia.pedirEntrada({ nome });
        const lido = p.ok ? oQueEh(p.pedido.arquivo.bytes) : null;
        if (!p.ok || lido?.tipo !== 'pedido') throw new Error('o pedido');
        return { a, codigo: p.pedido.codigo, pedido: lido.pedido };
      };
      const [notebook, perdido] = [await pedir('Notebook'), await pedir('Perdido')];
      await em(pc);
      const passos: number[] = [];
      const r = await midia.aprovarEntrada(notebook.pedido, notebook.codigo, 'senha da mídia', { aoProgredir: (f) => passos.push(f) });
      if (!r.ok) throw new Error(r.erro);
      expect(passos.length).toBeGreaterThan(2);
      const p = await midia.aprovarEntrada(perdido.pedido, perdido.codigo, 'senha da mídia');
      if (!p.ok) throw new Error(p.erro);
      const lista = async () => {
        const l = await app.listarAparelhos();
        return l.ok ? l.aparelhos.map((x) => [x.nome, x.esperando, x.revogado]) : [];
      };
      expect((await lista()).filter((x) => x[1])).toEqual(expect.arrayContaining([['Notebook', true, false], ['Perdido', true, false]]));

      // a mídia do segundo se perdeu: ele sai antes de voltar, e nenhuma entrega vai para quem espera
      const saida = await app.revogar(p.aparelho, 'senha da mídia');
      expect(saida.ok && saida.chaves.geracao).toBe(2);
      expect((await lista()).find((x) => x[0] === 'Perdido')).toEqual(['Perdido', true, true]);
      expect((await app.aparelhosDaConta(pessoa!.endereco)).revogacoes).toHaveLength(1);

      noOutro(notebook.a);
      const resposta = oQueEh(r.arquivo.bytes);
      const entrou = await midia.receberEntrada(resposta.tipo === 'resposta' ? resposta.resposta : null);
      expect(entrou).toMatchObject({ ok: true, pessoa: pessoa!.endereco, dados: { conta: { nome: 'Mídia App', email: 'midia-app@exemplo.local' } } });
      expect([...app.geracoesDesteAparelho().keys()]).toEqual([1]);

      // a volta: um app sem documentos basta para levar as chaves de um lado ao outro
      const vazio: midia.AppDaMidia = { app: 'notas', armazem: new ArmazemMemoria(), espacos: async () => [], comEspaco: async () => true, conhecer: () => undefined };
      const levar = async () => {
        const l = await midia.levarParaAMidia(vazio, { gravadoPor: 'teste@0.0.0', temNuvem: false });
        if (!l.ok) throw new Error(l.erro);
        return l.arquivo.bytes;
      };
      const ida = await levar();
      await em(pc);
      expect(await midia.trazerDaMidia(ida, vazio)).toMatchObject({ ok: true, entregue: true, de: { aparelho: r.aparelho } });
      expect((await lista()).find((x) => x[0] === 'Notebook')).toEqual(['Notebook', false, false]);
      const volta = await levar();
      noOutro(notebook.a);
      expect(await midia.trazerDaMidia(volta, vazio)).toMatchObject({ ok: true, de: { aparelho: eu } });
      expect([...app.geracoesDesteAparelho().keys()]).toEqual([1, 2]);

      // um dia ele vê a internet: entra com a senha, continua o mesmo aparelho e ganha a cópia da semente
      const online: Aparelho = { c: await cliente(), m: notebook.a.m };
      await em(online);
      expect((await app.entrar('midia-app@exemplo.local', 'senha da mídia')).ok).toBe(true);
      expect(app.estadoDasChaves()?.aparelho).toBe(r.aparelho);
      expect(app.temCopiaDesteAparelho()).toBe(true);
    }, 60_000);

    it('esqueci a senha num aparelho novo: trancado; o kit abre (e o kit de outra pessoa não)', async () => {
      const codigo = await codigoDeEsqueci('eva-app@exemplo.local');
      const novo = await aparelho();
      await em(novo);
      const r = await app.redefinir(codigo, 'senha depois do esqueci');
      expect(r.ok && r.situacao).toEqual({ tipo: 'trancado', temCopia: false });
      expect(guardado(novo)).toEqual([]);
      expect(await app.abrirComKit('uma duas tres')).toMatchObject({ ok: false, erro: 'kit_quantidade' });
      expect(await app.abrirComKit(novaPessoa().kit.palavras)).toMatchObject({ ok: false, erro: 'kit_outra_pessoa' });
      expect(await app.abrirComCopia()).toMatchObject({ ok: false, erro: 'sem_copia' });
      const k = await app.abrirComKit(kit.join(', '));
      expect(k.ok && k.chaves.trancado).toBe(false);
      expect(guardado(novo)).toHaveLength(1);
      const outro = await aparelho();
      await em(outro);
      expect((await app.entrar('eva-app@exemplo.local', 'senha depois do esqueci')).ok && app.estadoDasChaves()?.trancado).toBe(false);
    }, 30_000);

    it('esqueci a senha no próprio aparelho: a cópia daqui abre (a ponte entrega a guarda)', async () => {
      const codigo = await codigoDeEsqueci('eva-app@exemplo.local');
      await em(um);
      const r = await app.redefinir(codigo, 'senha depois do esqueci 2');
      passarEspera();
      expect(r.ok && r.situacao).toEqual({ tipo: 'trancado', temCopia: true });
      const a = await app.abrirComCopia();
      expect(a.ok && a.chaves.trancado).toBe(false);
      // a guarda saiu da ponte: este aparelho guardou outra cópia, e ela abre de novo da próxima vez
      const c2 = await codigoDeEsqueci('eva-app@exemplo.local');
      expect((await app.redefinir(c2, 'senha depois do esqueci 3')).ok).toBe(true);
      passarEspera();
      expect((await app.abrirComCopia()).ok).toBe(true);
    }, 30_000);

    it('"confirme no outro aparelho": o código igual nas duas telas, aprovar, e o novo destranca', async () => {
      const codigo = await codigoDeEsqueci('eva-app@exemplo.local');
      const novo = await aparelho();
      await em(novo);
      expect((await app.redefinir(codigo, 'senha depois do esqueci 4')).ok).toBe(true);
      passarEspera();
      const p = await app.pedirAoOutroAparelho(undefined, { intervalo: 50 });
      if (!p.ok) throw new Error(p.erro);
      expect(p.pedido.codigo).toMatch(/^\d{3} \d{3}$/);
      // A1: a sessão do aparelho de antes caiu com a redefinição; ele entra com a senha nova (a cópia dele vale)
      await em(um);
      const de = await app.entrar('eva-app@exemplo.local', 'senha depois do esqueci 4');
      expect(de.ok && de.situacao).toEqual({ tipo: 'trancado', temCopia: true });
      // ele vê o pedido e a pessoa DIGITA o código que o novo mostra (M8)
      const l = await app.listarPedidos();
      const visto = l.ok ? l.pedidos.find((x) => x.codigo === p.pedido.codigo) : undefined;
      expect(visto).toBeDefined();
      const errado = p.pedido.codigo === '000 000' ? '111111' : '000000';
      expect(await app.aprovarPedido(visto!, errado)).toMatchObject({ ok: false, erro: 'codigo_errado', restam: 2 });
      const ap = await app.aprovarPedido(visto!, p.pedido.codigo);
      expect(ap.ok).toBe(true);
      await em(novo);
      const e = await p.pedido.esperar();
      expect(e.ok && e.chaves.trancado).toBe(false);
      expect(guardado(novo)).toHaveLength(1);
      const ls = await app.listarAparelhos();
      expect(ls.ok && ls.aparelhos.find((a) => a.este)?.confere).toBe(true);
      // a geração 3 nasceu no teste do FB-0070 (a revogação com o celular logado)
      expect([...app.geracoesDesteAparelho().keys()].sort()).toEqual([1, 2, 3]);
    }, 30_000);

    it('M8: três códigos errados recusam o pedido', async () => {
      const codigo = await codigoDeEsqueci('eva-app@exemplo.local');
      const novo = await aparelho();
      await em(novo);
      expect((await app.redefinir(codigo, 'senha depois do esqueci 4b')).ok).toBe(true);
      passarEspera();
      const p = await app.pedirAoOutroAparelho(undefined, { intervalo: 50 });
      if (!p.ok) throw new Error(p.erro);
      await em(um);
      expect((await app.entrar('eva-app@exemplo.local', 'senha depois do esqueci 4b')).ok).toBe(true);
      const l = await app.listarPedidos();
      const visto = l.ok ? l.pedidos.find((x) => x.codigo === p.pedido.codigo) : undefined;
      expect(visto).toBeDefined();
      const errado = p.pedido.codigo === '000 000' ? '111111' : '000000';
      expect(await app.aprovarPedido(visto!, errado)).toMatchObject({ ok: false, erro: 'codigo_errado' });
      expect(await app.aprovarPedido(visto!, errado)).toMatchObject({ ok: false, erro: 'codigo_errado', restam: 1 });
      expect(await app.aprovarPedido(visto!, errado)).toMatchObject({ ok: false, erro: 'codigo_recusado' });
      const depois = await app.listarPedidos();
      expect(depois.ok && depois.pedidos.some((x) => x.id === visto!.id)).toBe(false);
      p.pedido.cancelar();
    }, 30_000);

    it('sem kit e sem outro aparelho: a pessoa nova (kit novo); os aparelhos de antes saem', async () => {
      const codigo = await codigoDeEsqueci('eva-app@exemplo.local');
      const novo = await aparelho();
      await em(novo);
      expect((await app.redefinir(codigo, 'senha depois do esqueci 5')).ok).toBe(true);
      passarEspera();
      const pessoaAntes = app.estadoDasChaves()?.pessoa?.endereco;
      const r = await app.comecarPessoaNova();
      expect(r.ok && r.kit.palavras).toHaveLength(12);
      expect(r.ok && r.chaves.pessoa?.endereco).not.toBe(pessoaAntes);
      expect((await um.c.pedir('GET', 'conta/eu')).dados['conta']).toBeNull();
      const l = await app.listarAparelhos();
      expect(l.ok && l.aparelhos.length).toBe(1);
    }, 30_000);

    it('X2c-4: sem sessão, o aparelho vê o aviso, tira o outro e cancela a redefinição; o tirado sai de vez quando o cofre abre', async () => {
      const email = 'rita-app@exemplo.local';
      const um = await aparelho();
      await em(um);
      const r = await criarPeloApp('Rita App', email, 'senha da Rita 1');
      if (!r.ok || r.situacao.tipo !== 'aberto') throw new Error('não abriu');
      const kit = [...r.situacao.kit!.palavras];
      const dois = await aparelho();
      await em(dois);
      expect((await app.entrar(email, 'senha da Rita 1')).ok).toBe(true);
      const doisEndereco = app.estadoDasChaves()!.aparelho!;
      // sem redefinição, o aviso não tem o que mostrar
      await em(um);
      expect(app.temAparelhoGuardado()).toBe(true);
      expect(await app.verAvisoDoAparelho()).toMatchObject({ ok: true, aviso: { trancado: false, podeCancelar: false } });
      // quem tem o e-mail redefine num aparelho dele: trancado, e o que não é o kit espera
      const ladrao = await aparelho();
      await em(ladrao);
      expect((await app.redefinir(await codigoDeEsqueci(email), 'senha do ladrão 1')).ok).toBe(true);
      expect(app.estadoDasChaves()?.esperaAte).toBeGreaterThan(Date.now());
      expect(await app.comecarPessoaNova()).toMatchObject({ ok: false, erro: 'espera' });
      // o "um", sem sessão, vê o aviso e tira o "dois"
      await em(um);
      expect((await um.c.pedir('GET', 'conta/eu')).dados['conta']).toBeNull();
      const v = await app.verAvisoDoAparelho();
      expect(v.ok && v.aviso).toMatchObject({ trancado: true, podeCancelar: true });
      expect(v.ok && v.aviso.aparelhos.map((a) => a.este).sort()).toEqual([false, true]);
      expect((await app.tirarAparelho(doisEndereco)).ok).toBe(true);
      await em(dois);
      expect(await app.verAvisoDoAparelho()).toMatchObject({ ok: false, erro: 'assinatura' });
      expect(guardado(dois)).toEqual([]); // as chaves daqui não servem mais e saíram
      // o "um" cancela: a senha de antes volta e o ladrão sai
      await em(um);
      expect((await app.cancelarRedefinicao()).ok).toBe(true);
      expect((await ladrao.c.pedir('GET', 'conta/eu')).dados['conta']).toBeNull();
      expect(await app.entrar(email, 'senha do ladrão 1')).toMatchObject({ ok: false, erro: 'dados' });
      const de = await app.entrar(email, 'senha da Rita 1');
      expect(de.ok && de.situacao.tipo).toBe('aberto');
      // depois, a Rita esquece a senha de verdade: o kit abre na hora, e o "dois" (tirado) é revogado de vez
      const novo = await aparelho();
      await em(novo);
      expect((await app.redefinir(await codigoDeEsqueci(email), 'senha nova da Rita')).ok).toBe(true);
      expect((await app.abrirComKit(kit)).ok).toBe(true);
      const l = await app.listarAparelhos();
      expect(l.ok && l.aparelhos.find((a) => a.endereco === doisEndereco)).toMatchObject({ revogado: true, tirado: true });
      expect(app.estadoDasChaves()).toMatchObject({ trancado: false, geracao: 2, esperaAte: null });
    }, 90_000);

    it('M3: a senha nunca vai em claro, nem se o servidor disser "antigo", não souber as rotas ou não tiver o sodium', async () => {
      const a = await aparelho();
      await em(a);
      const corpos: string[] = [];
      const espiar = (falso?: (rota: string) => unknown) =>
        app.usarPonte((async (metodo: 'GET' | 'POST', rota: string, corpo?: unknown) => {
          corpos.push(JSON.stringify(corpo ?? {}));
          return falso?.(rota) ?? (await a.c.pedir(metodo, rota, corpo)).dados;
        }) as app.Pedir);
      const entrar = () => app.entrar('ninguem-app@exemplo.local', 'uma senha em claro');
      espiar();
      expect(await entrar()).toMatchObject({ ok: false, erro: 'dados' });
      espiar((rota) => (rota === 'conta/parametros' ? { ok: true, antigo: true, kdf: novosParametros() } : undefined));
      expect(await entrar()).toMatchObject({ ok: false, erro: 'dados' });
      espiar((rota) => (rota === 'conta/parametros' ? { ok: false, erro: 'rota' } : undefined));
      expect(await entrar()).toMatchObject({ ok: false, erro: 'servidor_antigo' });
      espiar((rota) => (rota === 'conta/entrar' ? { ok: false, erro: 'sem_sodium' } : undefined));
      expect(await entrar()).toMatchObject({ ok: false, erro: 'sem_sodium' });
      expect(corpos.length).toBeGreaterThan(4);
      expect(corpos.some((c) => c.includes('uma senha em claro'))).toBe(false);
      expect(guardado(a)).toEqual([]);
    }, 30_000);

    it('sair apaga as chaves deste aparelho', async () => {
      const a = await aparelho();
      await em(a);
      expect((await app.entrar('eva-app@exemplo.local', 'senha depois do esqueci 5')).ok).toBe(true);
      expect(guardado(a)).toHaveLength(1);
      await a.c.pedir('POST', 'conta/sair', {});
      esquecerChavesDesteAparelho();
      expect(guardado(a)).toEqual([]);
    }, 30_000);

    const pendentes = (a: Aparelho) => [...a.m.keys()].filter((k) => k.startsWith('ekfrase.aparelho-pendente.'));

    it('X8-2: a conta aparece antes do aparelho; o aparelhoPronto espera ele ficar ligado (o pendente não vale para os documentos)', async () => {
      const a = await aparelho();
      await em(a);
      let noMeio: { conta: boolean; aparelho: boolean; pendente: number; pronto: boolean } | null = null;
      app.usarPonte((async (metodo: 'GET' | 'POST', rota: string, corpo?: unknown) => {
        if (metodo === 'POST' && rota === 'chaves/aparelhos' && !noMeio) {
          let pronto = false;
          void app.aparelhoPronto().then(() => (pronto = true));
          await Promise.resolve();
          const c = contaAtual();
          noMeio = { conta: !c.carregando && c.conta !== null, aparelho: app.aparelhoParaDocumentos() !== null, pendente: pendentes(a).length, pronto };
        }
        return (await a.c.pedir(metodo, rota, corpo)).dados;
      }) as app.Pedir);
      expect((await app.entrar('eva-app@exemplo.local', 'senha depois do esqueci 5')).ok).toBe(true);
      expect(noMeio).toEqual({ conta: true, aparelho: false, pendente: 1, pronto: false });
      await app.aparelhoPronto();
      expect(app.aparelhoParaDocumentos()?.identidade.endereco).toBe(app.estadoDasChaves()?.aparelho);
      expect(pendentes(a)).toEqual([]);
      expect(guardado(a)).toHaveLength(1);
    }, 30_000);

    it('X8-2: a página que sai no meio do chaves/aparelhos deixa o pendente; a próxima o adota se a sessão é dele', async () => {
      const b = await aparelho();
      await em(b);
      let ligou = false;
      // a ponte grava e liga a sessão ao aparelho novo, mas a resposta nunca chega (a página saiu)
      app.usarPonte((async (metodo: 'GET' | 'POST', rota: string, corpo?: unknown) => {
        const d = (await b.c.pedir(metodo, rota, corpo)).dados;
        if (metodo !== 'POST' || rota !== 'chaves/aparelhos') return d;
        ligou = d['ok'] === true;
        return new Promise(() => undefined);
      }) as app.Pedir);
      void app.entrar('eva-app@exemplo.local', 'senha depois do esqueci 5');
      await vi.waitFor(() => expect(ligou).toBe(true), { timeout: 20_000 });
      expect(guardado(b)).toEqual([]);
      expect(pendentes(b)).toHaveLength(1);
      // a página nova (o módulo do zero): a ponte diz que a sessão é do pendente, e ele vira o aparelho daqui
      vi.resetModules();
      const pagina = await import('../packages/interface/src/chaves.ts');
      const noNavegador = await import('../packages/interface/src/aparelho.ts');
      noNavegador.usarArmazem({ getItem: (k) => b.m.get(k) ?? null, setItem: (k, v) => void b.m.set(k, v), removeItem: (k) => void b.m.delete(k) });
      pagina.usarPonte((async (metodo: 'GET' | 'POST', rota: string, corpo?: unknown) => (await b.c.pedir(metodo, rota, corpo)).dados) as app.Pedir);
      expect((await pagina.verChaves()).ok).toBe(true);
      expect(pagina.aparelhoParaDocumentos()?.identidade.endereco).toBe(pagina.estadoDasChaves()?.aparelho);
      expect(guardado(b)).toHaveLength(1);
      expect(pendentes(b)).toEqual([]);
      // e o pendente que a ponte não ligou à sessão sai, sem virar o aparelho daqui
      const pessoa = pagina.estadoDasChaves()!.pessoa!.endereco;
      const c = await aparelho();
      noNavegador.usarArmazem({ getItem: (k) => c.m.get(k) ?? null, setItem: (k, v) => void c.m.set(k, v), removeItem: (k) => void c.m.delete(k) });
      pagina.usarPonte((async (metodo: 'GET' | 'POST', rota: string, corpo?: unknown) => (await c.c.pedir(metodo, rota, corpo)).dados) as app.Pedir);
      expect((await pagina.entrar('eva-app@exemplo.local', 'senha depois do esqueci 5')).ok).toBe(true);
      const meu = pagina.estadoDasChaves()!.aparelho;
      c.m.set(`ekfrase.aparelho-pendente.${pessoa}`, b.m.get(`ekfrase.aparelho.${pessoa}`)!);
      expect((await pagina.verChaves()).ok).toBe(true);
      expect(pendentes(c)).toEqual([]);
      expect(pagina.aparelhoParaDocumentos()?.identidade.endereco).toBe(meu);
      noNavegador.usarArmazem(null);
      pagina.usarPonte(null);
    }, 60_000);
  });
}
