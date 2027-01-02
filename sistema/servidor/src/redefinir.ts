// SPDX-License-Identifier: AGPL-3.0-or-later

/**
 * Quem esqueceu a senha. Com e-mail neste servidor, é como na ponte: o link chega e o cofre fica trancado até o kit ou outro
 * aparelho o abrir. Sem e-mail, o kit de recuperação sozinho cria a senha nova (`conta/recuperar`).
 */
import { canonico, conferirSenhaPeloKit, enderecoValido, parametrosValidos } from '@ekfrase/identidade';
import { avisarAConta } from './avisos.ts';
import type { Banco } from './banco.ts';
import { fecharTrocas } from './cadastro.ts';
import { base64urlCom, ehObjeto, guardarCofreAberto, pessoaDa } from './chaves.ts';
import { EXCLUIR_DIAS, daConta } from './conta.ts';
import { Recusa, texto, type Corpo } from './http.ts';
import { anotar, exigirLimite, limiteDeEsqueci, limiteDoKit } from './limites.ts';
import { temaDo } from './mensagem.ts';
import { emailDo, emailValido, exigirEsteServidor, type Pedido } from './pedido.ts';
import { guardarEntrar, sha256, sortear } from './segredo.ts';
import { derrubarTodas } from './sessao.ts';

/** Quantos minutos o link de "esqueci a senha" vale. */
const REDEFINIR_MINUTOS = 60;
const LINKS_POR_DIA = 5;

/** Um link novo, ou `null`: um a cada 2 minutos (apertar "enviar" três vezes não manda três) e 5 por dia. */
function linkNovo(b: Banco, conta: number, app: string): string | null {
  const l = b.linha(
    `SELECT COUNT(*) AS n, MAX(CASE WHEN usada_em IS NULL THEN criada_em END) > datetime('now', '-2 minutes') AS recente
       FROM redefinicoes WHERE conta_id = ? AND criada_em > datetime('now', '-1 day')`,
    conta,
  );
  if (Number(l?.['n']) >= LINKS_POR_DIA || l?.['recente'] === 1) return null;
  const codigo = sortear(32);
  b.executar(`INSERT INTO redefinicoes (conta_id, codigo_hash, app, expira_em) VALUES (?, ?, ?, datetime('now', ?))`, conta, sha256(codigo), app, `+${REDEFINIR_MINUTOS} minutes`);
  return codigo;
}

/** POST conta/esqueci {email, app, idioma}. Nem a resposta nem o tempo dela dizem se o e-mail tem conta: a busca e o link ficam para depois. */
export function esqueci(p: Pedido): Corpo {
  const { b, corpo, ip, correio } = p;
  // `kit`: este servidor cria a senha nova pelo kit (a ponte sem e-mail não, e não manda o campo)
  if (!correio) throw new Recusa('email_desligado', 503, { kit: true });
  const email = emailDo(corpo);
  if (!emailValido(email)) throw new Recusa('email');
  const limite = limiteDeEsqueci(ip);
  exigirLimite(b, limite);
  anotar(b, limite);
  p.depois(() => {
    const conta = Number(b.valor('SELECT id FROM contas WHERE email = ?', email));
    const { id: app } = temaDo(texto(corpo, 'app', 40));
    const codigo = conta === 0 ? null : linkNovo(b, conta, app);
    if (codigo === null) return;
    avisarAConta(p, conta, {
      tipo: 'redefinir',
      app,
      idioma: texto(corpo, 'idioma', 16),
      paragrafos: ['ola', 'texto', 'nao_fui'],
      p: { minutos: REDEFINIR_MINUTOS },
      caminho: (t) => `${t.endereco}redefinir/${codigo}`,
    });
  });
  return {};
}

/** A senha mudou sem a de antes: os outros aparelhos saem, e este entra e fica. */
function entrarComASenhaNova(p: Pedido, conta: number): void {
  const { b, s } = p;
  derrubarTodas(b, conta);
  s.comecarConta(conta, null);
  s.lembrar(conta);
}

const DENTRO_DO_PRAZO = `(c.exclusao_pedida_em IS NULL OR c.exclusao_pedida_em > datetime('now', '-${EXCLUIR_DIAS} days'))`;

/**
 * POST conta/redefinir {codigo, entrar, kdf}: a senha nova pelo link, uma vez. O cofre fica trancado (é o da senha antiga), e
 * a senha de antes fica guardada: um aparelho da conta pode cancelar (`chaves/assinado`).
 */
export function redefinir(p: Pedido): Corpo {
  const { b, corpo } = p;
  const entrar = texto(corpo, 'entrar', 64);
  if (!base64urlCom(entrar, 32)) throw new Recusa(corpo['nova'] != null ? 'versao' : 'chaves');
  const { kdf } = corpo;
  if (!parametrosValidos(kdf)) throw new Recusa('chaves');
  const r = b.linha(
    `SELECT r.conta_id, r.app FROM redefinicoes r JOIN contas c ON c.id = r.conta_id
      WHERE r.codigo_hash = ? AND r.usada_em IS NULL AND r.expira_em > datetime('now') AND ${DENTRO_DO_PRAZO}`,
    sha256(texto(corpo, 'codigo', 128)),
  );
  if (!r) throw new Recusa('codigo_invalido', 410);
  const conta = Number(r['conta_id']);
  b.transacao(() => {
    // numa segunda redefinição, os de antes continuam os da primeira
    b.executar(
      `UPDATE id_cofres SET senha_antes = COALESCE(senha_antes, (SELECT senha_hash FROM contas WHERE id = conta_id)), kdf_antes = COALESCE(kdf_antes, kdf),
              kdf = ?, trancado = 1, redefinida_em = datetime('now') WHERE conta_id = ?`,
      canonico(kdf),
      conta,
    );
    senhaNova(b, conta, entrar);
  });
  entrarComASenhaNova(p, conta);
  avisarAConta(p, conta, { tipo: 'senha_trocada', app: String(r['app']), paragrafos: ['ola', 'texto', 'nao_fui'], caminho: (t) => t.endereco });
  return daConta(p, conta);
}

/** Entrar de novo desfaz o pedido de excluir a conta, e os links abertos (de senha nova e de trocar o e-mail) deixam de valer. */
function senhaNova(b: Banco, conta: number, entrar: string): void {
  b.executar(`UPDATE contas SET senha_hash = ?, ultimo_acesso = datetime('now'), exclusao_pedida_em = NULL WHERE id = ?`, guardarEntrar(entrar), conta);
  b.executar(`UPDATE redefinicoes SET usada_em = datetime('now') WHERE conta_id = ? AND usada_em IS NULL`, conta);
  fecharTrocas(b, conta);
}

/**
 * POST conta/recuperar {pedido}: a senha nova pelo kit, só num servidor sem e-mail. Quem tem as 12 palavras assina a senha e
 * o cofre novos (`senha-pelo-kit`, sobre o desafio do `chaves/desafio`). Com e-mail, a rota não existe: ali, um kit roubado
 * sozinho não abre a conta.
 */
export function recuperar(p: Pedido): Corpo {
  const { b, s, corpo, ip, correio } = p;
  if (correio) throw new Recusa('rota', 404);
  const limite = limiteDoKit(ip);
  exigirLimite(b, limite);
  const desafio = s.gastarDesafioDoPedido();
  const pedido = corpo['pedido'];
  if (ehObjeto(pedido)) exigirEsteServidor(p, pedido);
  const dona =
    ehObjeto(pedido) && enderecoValido(pedido['pessoa'])
      ? b.linha(`SELECT c.id, c.exclusao_pedida_em IS NOT NULL AS saindo FROM id_pessoas p JOIN contas c ON c.id = p.conta_id WHERE p.endereco = ? AND c.pela_rede = 0 AND ${DENTRO_DO_PRAZO}`, pedido['pessoa'])
      : null;
  const conta = Number(dona?.['id']);
  if (!dona || desafio === null || !conferirSenhaPeloKit(pedido, pessoaDa(b, conta).assinar, desafio, p.servidores)) {
    anotar(b, limite);
    throw new Recusa('kit_conta', 403);
  }
  b.transacao(() => {
    guardarCofreAberto(b, conta, pedido.cofre);
    senhaNova(b, conta, pedido.entrar);
    b.executar('DELETE FROM id_pedidos WHERE conta_id = ?', conta);
  });
  entrarComASenhaNova(p, conta);
  return { ...daConta(p, conta), ...(dona['saindo'] === 1 ? { reativada: true } : {}) };
}
