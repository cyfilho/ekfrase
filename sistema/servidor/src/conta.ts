// SPDX-License-Identifier: AGPL-3.0-or-later

/**
 * As rotas `conta/*` (o mesmo contrato do `Conta` da ponte). A senha nunca chega aqui: o app manda a chave de entrar, que o
 * aparelho tira dela. Não existe conta de antes das chaves.
 */
import { estadoDasChaves, gravarPacoteNovo, lerPacote, pacoteDoPedido, parametrosDe, sairDoAparelho } from './chaves.ts';
import { conferirCodigo } from './codigo.ts';
import type { Banco } from './banco.ts';
import { Recusa, texto, type Corpo } from './http.ts';
import { anotar, esquecerTentativas, exigirLimite, limiteDaConta, limiteDeCriar, limiteDeEntrar, limiteDoCodigo } from './limites.ts';
import { conferirEntrar, ENTRAR_DE_NINGUEM } from './segredo.ts';
import type { Sessao } from './sessao.ts';

/** O que uma rota recebe. */
export interface Pedido {
  readonly b: Banco;
  readonly s: Sessao;
  readonly corpo: Corpo;
  readonly ip: string;
}

/** Dias para se arrepender de ter pedido a exclusão da conta. */
export const EXCLUIR_DIAS = 7;

const emailDo = (corpo: Corpo): string => texto(corpo, 'email', 190).toLowerCase();

/** Um e-mail com cara de e-mail: uma arroba, sem espaço, e um domínio com ponto. */
const emailValido = (e: string): boolean =>
  /^[a-z0-9.!#$%&'*+/=?^_`{|}~-]{1,64}@[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/.test(e) && !/^\.|\.\.|\.@/.test(e);

const idiomaDo = (corpo: Corpo): string | null => {
  const i = texto(corpo, 'idioma', 16);
  return /^[a-z]{2,3}(-[A-Z]{2})?$/.test(i) ? i : null;
};

/** "Não lembrar" é qualquer falso que um cliente mande; sem o campo, ou com o que não é sim nem não, lembra. */
function querLembrar(corpo: Corpo): boolean {
  if (!Object.hasOwn(corpo, 'lembrar')) return true;
  const v = corpo['lembrar'];
  return !(v === null || v === false || v === 0 || (typeof v === 'string' && ['', '0', 'false', 'off', 'no'].includes(v.trim().toLowerCase())));
}

/** A conta como o app a vê: nunca com o hash da chave de entrar. Aqui não há escolas nem equipe do site. */
export function contaPublica(b: Banco, id: number): Corpo | null {
  const c = b.linha('SELECT id, nome, email, email_confirmado_em FROM contas WHERE id = ?', id);
  return c && { id: c['id'], nome: c['nome'], email: c['email'], email_confirmado: c['email_confirmado_em'] !== null, papeis: [], organizacoes: [], equipe: false };
}

const daConta = ({ b, s }: Pedido, id: number): Corpo => ({ conta: contaPublica(b, id), csrf: s.csrf, chaves: estadoDasChaves(b, s, id) });

/** GET conta/eu: quem sou eu, e como este servidor cria conta (`codigo`: na hora, com o código do servidor). */
export function eu({ b, s }: Pedido): Corpo {
  const id = s.contaId();
  return { conta: id === null ? null : contaPublica(b, id), csrf: s.csrf, desafio: s.desafio, cadastro: 'codigo' };
}

/** POST conta/parametros {email}: o que o app precisa para tirar a chave de entrar da senha. */
export function parametros({ b, corpo }: Pedido): Corpo {
  const email = emailDo(corpo);
  if (email === '') throw new Recusa('vazio');
  return { kdf: parametrosDe(b, email), antigo: false };
}

/** POST conta/criar {nome, email, idioma, codigo, chaves}. O código vem antes de tudo o que diria algo do servidor. */
export function criar(p: Pedido): Corpo {
  const { b, s, corpo, ip } = p;
  const nome = texto(corpo, 'nome', 150);
  const email = emailDo(corpo);
  if (texto(corpo, 'site', 200) !== '') throw new Recusa('dados'); // o campo que só um robô preenche
  if (nome === '' || email === '') throw new Recusa('vazio');
  if (!emailValido(email)) throw new Recusa('email');

  const doCodigo = limiteDoCodigo(ip);
  exigirLimite(b, doCodigo);
  if (!conferirCodigo(b, texto(corpo, 'codigo', 40))) {
    anotar(b, doCodigo);
    throw new Recusa('codigo_servidor', 403);
  }

  const chaves = lerPacote(b, s, pacoteDoPedido(corpo));
  const deCriar = limiteDeCriar(ip);
  exigirLimite(b, deCriar);
  if (b.linha('SELECT 1 FROM contas WHERE email = ?', email) !== null) throw new Recusa('email_usado', 409);

  const id = b.transacao(() => {
    const conta = b.executar('INSERT INTO contas (nome, email, idioma) VALUES (?, ?, ?)', nome, email, idiomaDo(corpo)).id;
    gravarPacoteNovo(b, conta, chaves);
    return conta;
  });
  anotar(b, deCriar);
  s.comecarConta(id, chaves.certificado.aparelho);
  s.lembrar(id);
  return { modo: 'direto', ...daConta(p, id) };
}

/** POST conta/entrar {email, entrar, lembrar?}. */
export function entrar(p: Pedido): Corpo {
  const { b, s, corpo, ip } = p;
  const email = emailDo(corpo);
  const chave = texto(corpo, 'entrar', 64);
  if (email === '' || (chave === '' && texto(corpo, 'senha') === '')) throw new Recusa('vazio');

  const limites = [limiteDeEntrar(email, ip), limiteDaConta(email)];
  for (const l of limites) exigirLimite(b, l);

  const c = b.linha(
    `SELECT id, senha_hash, exclusao_pedida_em IS NOT NULL AS saindo, exclusao_pedida_em <= datetime('now', ?) AS vencida FROM contas WHERE email = ?`,
    `-${EXCLUIR_DIAS} days`,
    email,
  );
  // o e-mail que não existe passa pela mesma conta: nem a resposta nem o tempo dizem se ele tem conta
  const certa = conferirEntrar(chave, String(c?.['senha_hash'] ?? ENTRAR_DE_NINGUEM));
  if (!certa || !c || c['vencida'] === 1) {
    anotar(b, ...limites);
    throw new Recusa('dados', 401);
  }

  const id = Number(c['id']);
  esquecerTentativas(b, ...limites);
  // pediu para excluir a conta: dentro do prazo, entrar desfaz o pedido
  b.executar(`UPDATE contas SET exclusao_pedida_em = NULL, ultimo_acesso = datetime('now') WHERE id = ?`, id);
  s.comecarConta(id, null);
  if (querLembrar(corpo)) s.lembrar(id);
  else s.esquecer();
  return { ...daConta(p, id), ...(c['saindo'] === 1 ? { reativada: true } : {}) };
}

/** POST conta/sair: o aparelho sai da conta (o app apaga as chaves dele daqui). */
export function sair({ b, s }: Pedido): Corpo {
  const id = s.contaId();
  if (id !== null && s.aparelho !== null) sairDoAparelho(b, id, s.aparelho);
  s.esquecer();
  s.recomecar();
  return { csrf: s.csrf };
}
