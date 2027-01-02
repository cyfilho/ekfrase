// SPDX-License-Identifier: AGPL-3.0-or-later

/**
 * As rotas `conta/*` (o mesmo contrato do `Conta` da ponte). A senha nunca chega aqui: o app manda a chave de entrar, que o
 * aparelho tira dela. Não existe conta de antes das chaves. Quem esqueceu a senha: `redefinir.ts`; o e-mail: `cadastro.ts`.
 */
import { canonico, conferirMudancaDeConta, parametrosValidos, publicasParaJson } from '@ekfrase/identidade';
import { avisarAConta } from './avisos.ts';
import type { Banco } from './banco.ts';
import { desfazerAte, emailOcupado, fecharTrocas, pedirTroca } from './cadastro.ts';
import {
  base64urlCom,
  contaDaPessoa,
  ehObjeto,
  estadoDasChaves,
  gravarPacote,
  guardarCofreAberto,
  lerCofreAssinado,
  lerPacote,
  pacoteDoPedido,
  parametrosDe,
  pessoaDa,
  pessoaDoPacote,
  sairDoAparelho,
  type Pacote,
} from './chaves.ts';
import { anotarSaidas } from './aparelhos.ts';
import { reverDaConta } from './ciclo.ts';
import { conferirCodigo } from './codigo.ts';
import { dataEscrita } from './correio.ts';
import { Recusa, texto, type Corpo } from './http.ts';
import { anotar, esquecerTentativas, exigirLimite, limiteDaConta, limiteDeCriar, limiteDeEntrar, limiteDoCodigo } from './limites.ts';
import { porNosEspacosDaLista } from './membros.ts';
import { emailDo, emailValido, exigirConta, exigirEsteServidor, exigirSenhaAtual, idiomaDo, type Pedido } from './pedido.ts';
import { conferirEntrar, ENTRAR_DE_NINGUEM, guardarEntrar } from './segredo.ts';
import { SERVICOS } from './servicos.ts';
import { derrubarTodas, esquecerTodos } from './sessao.ts';

/** Dias para se arrepender de ter pedido a exclusão da conta. */
export const EXCLUIR_DIAS = 7;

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

export const daConta = ({ b, s }: Pedido, id: number): Corpo => ({ conta: contaPublica(b, id), csrf: s.csrf, chaves: estadoDasChaves(b, s, id) });

/**
 * GET conta/eu: quem sou eu, e como este servidor cria conta (`codigo`: na hora, com o código do servidor). `servidor` é o nome dele para quem
 * chega por `http` (identidade §17). `mudou_para`: a conta desta sessão passou a outro servidor.
 */
export function eu({ b, s, servidores, depois }: Pedido): Corpo {
  const id = s.contaId();
  const para = s.mudouPara();
  depois(() => apagarVencidas(b));
  return {
    conta: id === null ? null : contaPublica(b, id),
    csrf: s.csrf,
    desafio: s.desafio,
    cadastro: 'codigo',
    servicos: SERVICOS,
    servidor: servidores[0],
    ...(para === null ? {} : { mudou_para: para }),
  };
}

/** POST conta/parametros {email}: o que o app precisa para tirar a chave de entrar da senha. */
export function parametros({ b, corpo }: Pedido): Corpo {
  const email = emailDo(corpo);
  if (email === '') throw new Recusa('vazio');
  return { kdf: parametrosDe(b, email), antigo: false };
}

/** Só quem recebeu o código deste servidor cria conta nele. */
function exigirCodigo({ b, corpo, ip }: Pedido): void {
  const limite = limiteDoCodigo(ip);
  exigirLimite(b, limite);
  if (conferirCodigo(b, texto(corpo, 'codigo', 40))) return;
  anotar(b, limite);
  throw new Recusa('codigo_servidor', 403);
}

/**
 * O pacote de uma pessoa que este servidor já conhece, pelo segundo caminho ou por uma conta com senha. Ela não precisa do código: quem assina o
 * pedido é a própria pessoa. `null` = não é ela, e aí a resposta é a do código, como para qualquer um: nada aqui diz quem tem conta.
 */
function dePessoaConhecida(p: Pedido, pacote: unknown): Pacote | null {
  if (!contaDaPessoa(p.b, pessoaDoPacote(pacote))) return null;
  try {
    return lerPacote(p, pacote);
  } catch (e) {
    // o aparelho revogado só chega a saber disso com o pedido da pessoa conferido
    if (e instanceof Recusa && e.erro !== 'revogado') return null;
    throw e;
  }
}

/** POST conta/criar {nome, email, idioma, codigo, chaves}. O código vem antes de tudo o que diria algo do servidor. */
export function criar(p: Pedido): Corpo {
  const { b, s, corpo, ip } = p;
  const nome = texto(corpo, 'nome', 150);
  const email = emailDo(corpo);
  if (texto(corpo, 'site', 200) !== '') throw new Recusa('dados'); // o campo que só um robô preenche
  if (nome === '' || email === '') throw new Recusa('vazio');
  if (!emailValido(email)) throw new Recusa('email');

  const pacote = corpo['chaves'];
  const conhecida = dePessoaConhecida(p, pacote);
  if (!conhecida) exigirCodigo(p);
  const k = conhecida ?? lerPacote(p, pacoteDoPedido(corpo));
  const deCriar = limiteDeCriar(ip);
  exigirLimite(b, deCriar);
  const ja = contaDaPessoa(b, k.pessoa);
  if (ja && !ja.pelaRede) throw new Recusa('conta_daqui', 409);
  if (emailOcupado(b, email, ja?.conta)) throw new Recusa('email_usado', 409);

  const id = b.transacao(() => {
    const conta = ja?.conta ?? b.executar('INSERT INTO contas (nome, email, idioma) VALUES (?, ?, ?)', nome, email, idiomaDo(corpo)).id;
    if (ja) {
      b.executar('UPDATE contas SET nome = ?, email = ?, idioma = ?, email_confirmado_em = NULL WHERE id = ?', nome, email, idiomaDo(corpo), conta);
      b.executar('DELETE FROM contas_mudadas WHERE conta_id = ?', conta);
      // uma sessão de antes de ela passar a outro servidor não volta com a conta
      derrubarTodas(b, conta);
    }
    const saiu = gravarPacote(b, conta, k);
    if (!ja && k.trazida) porNosEspacosDaLista(b, publicasParaJson(k.publicas).assinar);
    if (saiu) reverDaConta(b, conta);
    return conta;
  });
  anotar(b, deCriar);
  s.comecarConta(id, k.certificado.aparelho);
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
  const mudada = b.linha('SELECT senha_hash, para FROM contas_mudadas WHERE email = ?', email);
  // o e-mail que não existe passa pela mesma conta: nem a resposta nem o tempo dizem se ele tem conta, ou se ela foi para outro servidor
  const certa = conferirEntrar(chave, String((c ?? mudada)?.['senha_hash'] ?? ENTRAR_DE_NINGUEM));
  if (certa && !c && mudada) {
    esquecerTentativas(b, ...limites);
    throw new Recusa('conta_mudou', 409, { para: mudada['para'] });
  }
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

/** POST conta/perfil {nome, email, app?, idioma?}: o nome muda na hora; o e-mail pede a senha e, havendo e-mail aqui, o link que chega no novo. */
export function perfil(p: Pedido): Corpo {
  const { b, corpo } = p;
  const id = exigirConta(p);
  const nome = texto(corpo, 'nome', 150);
  const email = emailDo(corpo);
  if (nome === '' || email === '') throw new Recusa('vazio');
  if (!emailValido(email)) throw new Recusa('email');
  const muda = email !== b.valor('SELECT email FROM contas WHERE id = ?', id);
  // a senha foi refeita pelo e-mail e o cofre ainda não abriu: quem só tem o e-mail não leva a conta para outro endereço, e um
  // aparelho da pessoa ainda pode cancelar
  if (muda && pessoaDa(b, id).trancado) throw new Recusa('trancado', 409);
  if (muda) exigirSenhaAtual(p, id);
  if (muda && !p.correio) {
    if (emailOcupado(b, email, id)) throw new Recusa('email_em_uso', 409);
    b.executar('UPDATE contas SET email = ?, email_confirmado_em = NULL WHERE id = ?', email, id);
  }
  b.executar('UPDATE contas SET nome = ? WHERE id = ?', nome, id);
  if (!muda || !p.correio) return { conta: contaPublica(b, id) };
  p.depois(() => pedirTroca(p, id, email));
  return { conta: contaPublica(b, id), email_pendente: email };
}

/**
 * POST conta/senha {entrar_atual, entrar, cofre, assinatura}: a senha nova, com o cofre refeito e assinado pela pessoa. Com o
 * cofre trancado, {entrar_atual, entrar, kdf}, e ele segue como está.
 */
export function senha(p: Pedido): Corpo {
  const { b, s, corpo } = p;
  const id = exigirConta(p);
  const entrar = texto(corpo, 'entrar', 64);
  if (!base64urlCom(entrar, 32)) throw new Recusa(corpo['nova'] != null ? 'versao' : 'chaves');
  const pessoa = pessoaDa(b, id);
  const { kdf } = corpo;
  if (pessoa.trancado && !parametrosValidos(kdf)) throw new Recusa('chaves');
  const cofre = pessoa.trancado ? null : lerCofreAssinado(pessoa.assinar, corpo['cofre'], corpo['assinatura']);
  exigirSenhaAtual(p, id);
  b.transacao(() => {
    if (cofre) guardarCofreAberto(b, id, cofre);
    else b.executar('UPDATE id_cofres SET kdf = ? WHERE conta_id = ?', canonico(kdf as Parameters<typeof canonico>[0]), id);
    b.executar('UPDATE contas SET senha_hash = ? WHERE id = ?', guardarEntrar(entrar), id);
    fecharTrocas(b, id);
  });
  // os outros aparelhos saem e deixam de ser lembrados; este continua
  s.derrubarAsOutras(id);
  s.trocarCookie();
  esquecerTodos(b, id);
  s.lembrar(id);
  return { chaves: estadoDasChaves(b, s, id) };
}

/** POST conta/excluir {entrar_atual, confirmacao: "EXCLUIR"}: a conta sai do ar já, e em 7 dias é apagada de vez. Entrar antes desfaz. */
export function excluir(p: Pedido): Corpo {
  const { b, s, corpo } = p;
  const id = exigirConta(p);
  if (texto(corpo, 'confirmacao', 20).toUpperCase() !== 'EXCLUIR') throw new Recusa('confirmacao');
  exigirSenhaAtual(p, id);
  b.executar(`UPDATE contas SET exclusao_pedida_em = datetime('now') WHERE id = ?`, id);
  fecharTrocas(b, id);
  derrubarTodas(b, id);
  s.recomecar();
  const ate = dataEscrita(new Date(Date.now() + EXCLUIR_DIAS * 24 * 60 * 60 * 1000));
  avisarAConta(p, id, { tipo: 'excluir', paragrafos: ['ola', 'texto', 'volta', 'nao_fui'], p: { quando: ate }, caminho: () => '/' });
  return { csrf: s.csrf, ate };
}

/**
 * POST conta/mudar {pedido}: a conta passou a outro servidor (identidade §19). Aqui ela vira a do segundo caminho: saem a senha, o cofre e o e-mail, e
 * ficam a pessoa, os aparelhos, as listas e os documentos. Pede a sessão e o pedido assinado pela pessoa: um aparelho sozinho não tem a chave
 * dela, e um kit roubado sozinho não entra na conta. Repetir responde `conta_mudou`, com o endereço que já ficou. Enquanto vale o "não fui eu" de
 * uma troca de e-mail, a conta não sai (`email_recente`, com `ate`): quem a tomou fecharia com isto o caminho de volta do dono.
 */
export function mudar(p: Pedido): Corpo {
  const { b, s, corpo } = p;
  const id = exigirConta(p);
  const desafio = s.gastarDesafioDoPedido();
  const pedido = corpo['pedido'];
  const pessoa = pessoaDa(b, id);
  if (!ehObjeto(pedido) || desafio === null) throw new Recusa('assinatura', 403);
  exigirEsteServidor(p, pedido);
  if (pedido['pessoa'] !== pessoa.endereco || !conferirMudancaDeConta(pedido, pessoa.assinar, { servidores: p.servidores, desafio })) throw new Recusa('assinatura', 403);
  if (pessoa.trancado) throw new Recusa('trancado', 409);
  const ate = desfazerAte(b, id);
  if (ate !== null) throw new Recusa('email_recente', 409, { ate });
  avisarAConta(p, id, { tipo: 'conta_mudou', paragrafos: ['ola', 'texto', 'nao_fui'], p: { para: pedido.para }, caminho: () => '/' });
  b.transacao(() => {
    b.executar('INSERT INTO contas_mudadas (conta_id, email, senha_hash, kdf, para) SELECT id, email, senha_hash, ?, ? FROM contas WHERE id = ?', pessoa.kdf, pedido.para, id);
    b.executar('UPDATE contas SET email = ?, email_confirmado_em = NULL, senha_hash = NULL, pela_rede = 1 WHERE id = ?', `rede:${pessoa.endereco}`, id);
    b.executar('UPDATE id_aparelhos SET guarda = NULL WHERE conta_id = ?', id);
    for (const tabela of ['id_cofres', 'id_pedidos', 'redefinicoes', 'cadastros'] as const) b.executar(`DELETE FROM ${tabela} WHERE conta_id = ?`, id);
  });
  return { mudou_para: pedido.para };
}

/**
 * Passados os 7 dias, a conta e tudo o que é dela saem em cascata, com os espaços de que é dona e os documentos deles. O que
 * ela escreveu nos espaços dos outros fica com eles. Uma conta por vez: os documentos podem ser muitos.
 */
export function apagarVencidas(b: Banco): void {
  const id = b.valor(`SELECT id FROM contas WHERE exclusao_pedida_em <= datetime('now', ?) ORDER BY id LIMIT 1`, `-${EXCLUIR_DIAS} days`);
  if (id === null) return;
  b.transacao(() => {
    reverDaConta(b, Number(id));
    anotarSaidas(b, Number(id));
    b.executar('DELETE FROM contas WHERE id = ?', id);
  });
}
