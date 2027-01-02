// SPDX-License-Identifier: AGPL-3.0-or-later

/**
 * O e-mail confirmado (o mesmo contrato do `Cadastro` da ponte): confirmar o da conta, trocar por outro e desfazer a troca.
 * Aqui a conta não nasce por ele: ela nasce com o código do servidor, haja e-mail ou não.
 */
import { avisarAConta, idiomaDoAviso } from './avisos.ts';
import type { Banco } from './banco.ts';
import { Recusa, texto, type Corpo } from './http.ts';
import { anotar, exigirLimite, limiteDosLinks } from './limites.ts';
import { temaDo } from './mensagem.ts';
import { exigirConta, type Pedido } from './pedido.ts';
import { sha256, sortear } from './segredo.ts';
import { derrubarTodas } from './sessao.ts';

type Tipo = 'confirmar' | 'email' | 'desfazer';

const HORAS = 24;
/** Quem recebeu "o e-mail da sua conta mudou" tem estes dias para dizer "não fui eu". */
const DESFAZER_DIAS = 7;
const POR_ENDERECO_NO_DIA = 3;
const ENTRE_EMAILS_MINUTOS = 2;

/** Este endereço recebe 3 e-mails por dia, um a cada 2 minutos. Conta este, se couber. */
function cabeMaisUm(b: Banco, email: string): boolean {
  const chave = sha256(`email-cadastro|${email}`);
  const l = b.linha(
    `SELECT COUNT(*) AS n, MAX(em) > datetime('now', ?) AS recente FROM tentativas_entrada WHERE chave = ? AND em > datetime('now', '-1 day')`,
    `-${ENTRE_EMAILS_MINUTOS} minutes`,
    chave,
  );
  if (Number(l?.['n']) >= POR_ENDERECO_NO_DIA || l?.['recente'] === 1) return false;
  anotar(b, { chave, maximo: POR_ENDERECO_NO_DIA, minutos: 24 * 60 });
  return true;
}

/**
 * Um link novo; os abertos do mesmo tipo e da mesma conta deixam de valer. O "não fui eu" não fecha o de antes: quem trocou o
 * e-mail sem ser o dono trocaria de novo só para isso. Devolve o código.
 */
function linkNovo(b: Banco, l: { readonly tipo: Tipo; readonly conta: number; readonly email: string; readonly antigo: string | null; readonly idioma: string; readonly app: string; readonly horas: number }): string {
  const codigo = sortear(32);
  if (l.tipo !== 'desfazer') fecharLinks(b, l.conta, l.tipo);
  b.executar(
    `INSERT INTO cadastros (tipo, conta_id, email, email_antigo, idioma, app, codigo_hash, expira_em) VALUES (?, ?, ?, ?, ?, ?, ?, datetime('now', ?))`,
    l.tipo,
    l.conta,
    l.email,
    l.antigo,
    l.idioma,
    l.app,
    sha256(codigo),
    `+${l.horas} hours`,
  );
  return codigo;
}

const fecharLinks = (b: Banco, conta: number, tipo: Tipo): void =>
  void b.executar(`UPDATE cadastros SET expira_em = datetime('now') WHERE tipo = ? AND conta_id = ? AND usado_em IS NULL AND expira_em > datetime('now')`, tipo, conta);

/** A senha mudou, ou a conta vai sair: a troca de e-mail que alguém pediu antes disso não vale mais. */
export const fecharTrocas = (b: Banco, conta: number): void => fecharLinks(b, conta, 'email');

/**
 * O e-mail é de uma conta, de uma que passou a outro servidor, ou o de antes de outra, que ainda pode voltar a ele com o "não fui eu" (`menos`
 * não conta).
 */
export const emailOcupado = (b: Banco, email: string, menos = 0): boolean =>
  b.linha('SELECT 1 FROM contas WHERE email = ? AND id <> ?', email, menos) !== null ||
  b.linha('SELECT 1 FROM contas_mudadas WHERE email = ? AND conta_id <> ?', email, menos) !== null ||
  b.linha(`SELECT 1 FROM cadastros WHERE tipo = 'desfazer' AND email = ? AND conta_id <> ? AND usado_em IS NULL AND expira_em > datetime('now')`, email, menos) !== null;

/** Até quando vale o último "não fui eu" de uma troca de e-mail desta conta, em milissegundos, ou `null`. */
export function desfazerAte(b: Banco, conta: number): number | null {
  const ate = b.valor(`SELECT MAX(unixepoch(expira_em)) FROM cadastros WHERE tipo = 'desfazer' AND conta_id = ? AND usado_em IS NULL AND expira_em > datetime('now')`, conta);
  return ate === null ? null : Number(ate) * 1000;
}

/** Quem pediu, em que app e em que idioma. */
function quemPediu({ b, corpo }: Pedido, conta: number) {
  const c = b.linha('SELECT email, idioma, email_confirmado_em FROM contas WHERE id = ?', conta)!;
  return { email: String(c['email']), confirmado: c['email_confirmado_em'] !== null, app: temaDo(texto(corpo, 'app', 40)).id, idioma: idiomaDoAviso(texto(corpo, 'idioma', 16), c['idioma']) };
}

/** POST conta/confirmar-email {app, idioma}: manda o link "Confirme seu e-mail". */
export function confirmarEmail(p: Pedido): Corpo {
  const { b } = p;
  const conta = exigirConta(p);
  if (!p.correio) throw new Recusa('email_desligado', 503);
  const { email, confirmado, app, idioma } = quemPediu(p, conta);
  if (confirmado) return { confirmado: true };
  if (!cabeMaisUm(b, email)) throw new Recusa('recente', 429, { minutos: ENTRE_EMAILS_MINUTOS });
  const codigo = linkNovo(b, { tipo: 'confirmar', conta, email, antigo: null, idioma, app, horas: HORAS });
  avisarAConta(p, conta, { tipo: 'confirmar_email', app, idioma, paragrafos: ['ola', 'texto_servidor', 'nao_fui'], p: { horas: HORAS }, caminho: (t) => `${t.endereco}cadastro/${codigo}` });
  return { confirmado: false, email };
}

/**
 * O e-mail novo recebe o link, e a troca só vale depois dele. Se ele já é de outra conta, quem recebe o aviso é ela: quem
 * pediu não fica sabendo, nem pela resposta nem pelo tempo dela (por isso roda depois).
 */
export function pedirTroca(p: Pedido, conta: number, novo: string): void {
  const { b } = p;
  if (!cabeMaisUm(b, novo)) return;
  const { email, app, idioma } = quemPediu(p, conta);
  const outra = b.valor('SELECT id FROM contas WHERE email = ?', novo);
  if (outra !== null) {
    avisarAConta(p, Number(outra), { tipo: 'email_ja_usado', app, idioma, paragrafos: ['ola', 'texto', 'nao_fui'], caminho: (t) => t.endereco });
    return;
  }
  const codigo = linkNovo(b, { tipo: 'email', conta, email: novo, antigo: email, idioma, app, horas: HORAS });
  avisarAConta(p, conta, { para: novo, tipo: 'email_novo', app, idioma, paragrafos: ['ola', 'texto', 'nao_fui'], p: { email: novo, horas: HORAS }, caminho: (t) => `${t.endereco}cadastro/${codigo}` });
}

/** POST conta/cadastro {codigo}: o link de um destes e-mails, uma vez. */
export function terminar(p: Pedido): Corpo {
  const { b, corpo, ip } = p;
  const limite = limiteDosLinks(ip);
  exigirLimite(b, limite);
  const l = b.linha(`SELECT * FROM cadastros WHERE codigo_hash = ? AND usado_em IS NULL AND expira_em > datetime('now')`, sha256(texto(corpo, 'codigo', 128)));
  if (!l) {
    anotar(b, limite);
    throw new Recusa('codigo_invalido', 410);
  }
  const conta = Number(l['conta_id']);
  const tipo = l['tipo'] as Tipo;
  const email = String(l['email']);
  const deOutra = b.linha('SELECT 1 FROM contas WHERE email = ? AND id <> ?', email, conta) !== null;
  // dê no que der, o link já serviu; só o "não fui eu" espera o endereço ficar livre
  if (!(tipo === 'desfazer' && deOutra)) b.executar(`UPDATE cadastros SET usado_em = datetime('now') WHERE id = ?`, l['id']!);
  const doMomento = String(b.valor('SELECT email FROM contas WHERE id = ?', conta));
  // o e-mail da conta mudou depois que este link saiu
  if (tipo !== 'desfazer' && doMomento !== (tipo === 'confirmar' ? email : l['email_antigo'])) throw new Recusa('codigo_invalido', 410);
  if (deOutra) throw new Recusa('email_usado', 409);
  b.executar(`UPDATE contas SET email = ?, email_confirmado_em = datetime('now') WHERE id = ?`, email, conta);

  if (tipo === 'email') {
    // o endereço de antes fica sabendo, e pode dizer "não fui eu"
    const { idioma, app } = { idioma: String(l['idioma']), app: String(l['app']) };
    const codigo = linkNovo(b, { tipo: 'desfazer', conta, email: doMomento, antigo: email, idioma, app, horas: DESFAZER_DIAS * 24 });
    avisarAConta(p, conta, { para: doMomento, tipo: 'email_trocado', app, idioma, paragrafos: ['ola', 'texto', 'nao_fui'], p: { email, dias: DESFAZER_DIAS }, caminho: (t) => `${t.endereco}cadastro/${codigo}` });
  }
  if (tipo === 'desfazer') {
    // quem trocou estava com a senha: todos saem, e a tela leva a pessoa a criar outra. Os links que essa pessoa ainda tenha caem:
    // os de trocar, os de senha nova e o "não fui eu" das trocas seguintes
    fecharTrocas(b, conta);
    b.executar(`UPDATE cadastros SET expira_em = datetime('now') WHERE tipo = 'desfazer' AND conta_id = ? AND id > ? AND usado_em IS NULL`, conta, l['id']!);
    b.executar(`UPDATE redefinicoes SET usada_em = datetime('now') WHERE conta_id = ? AND usada_em IS NULL`, conta);
    derrubarTodas(b, conta);
  }
  return { cadastro: { tipo, email } };
}
