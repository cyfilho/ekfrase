// SPDX-License-Identifier: AGPL-3.0-or-later

/** Os aparelhos da conta: listar, apresentar, revogar, e o pedido que um aparelho assina sem a senha e sem sessão. */
import {
  canonico,
  conferirCertificado,
  conferirDeclaracaoDeCaixa,
  conferirFicha,
  conferirPedido,
  conferirPorCompletar,
  conferirRevogacao,
  contextoDeGeracao,
  enderecoValido,
  type AparelhoConferido,
  type ValorCanonico,
} from '@ekfrase/identidade';
import { avisarAConta } from './avisos.ts';
import { DE_BRASILIA, type Banco } from './banco.ts';
import { deixarNaCaixa, caixaValida } from './caixas.ts';
import { base64urlCom, ehObjeto, esperaDa, estadoDasChaves, pessoaDa, provaDaSessao, soEstes } from './chaves.ts';
import { reverDaConta } from './ciclo.ts';
import { Recusa, type Corpo } from './http.ts';
import { exigirConta, exigirEsteServidor, type Pedido } from './pedido.ts';
import { esquecerAparelho, esquecerTodos } from './sessao.ts';

/** Quantos aparelhos não revogados cabem numa conta. */
export const APARELHOS_MAXIMO = 30;

export type Certificado = Extract<AparelhoConferido, { ok: true }>;

/** GET chaves/aparelhos: os aparelhos da conta, com as revogações. */
export function listar(p: Pedido): Corpo {
  const conta = exigirConta(p);
  const linhas = p.b.linhas(
    `SELECT endereco, nome, criado, certificado, revogacao, ${DE_BRASILIA('revogado_em')}, ${DE_BRASILIA('tirado_em')}, ${DE_BRASILIA('visto_em')}
       FROM id_aparelhos a WHERE conta_id = ? ORDER BY a.revogado_em IS NOT NULL, a.visto_em DESC, id`,
    conta,
  );
  return {
    aparelhos: linhas.map((l) => ({
      endereco: l['endereco'],
      nome: l['nome'],
      criado: l['criado'],
      certificado: JSON.parse(String(l['certificado'])),
      revogacao: l['revogacao'] === null ? null : JSON.parse(String(l['revogacao'])),
      revogado_em: l['revogado_em'],
      tirado_em: l['tirado_em'],
      visto_em: l['visto_em'],
      este: l['endereco'] === p.s.aparelho,
    })),
    // à parte, para o app de antes não tropeçar num certificado que ainda não vale
    esperando: p.b
      .linhas(
        `SELECT endereco, nome, criado, revogacao, ${DE_BRASILIA('revogado_em')}, ${DE_BRASILIA('registrado_em')}
           FROM id_entradas e WHERE conta_id = ? ORDER BY e.revogado_em IS NOT NULL, e.registrado_em DESC, endereco`,
        conta,
      )
      .map((l) => ({
        endereco: l['endereco'],
        nome: l['nome'],
        criado: l['criado'],
        revogacao: l['revogacao'] === null ? null : JSON.parse(String(l['revogacao'])),
        revogado_em: l['revogado_em'],
        registrado_em: l['registrado_em'],
      })),
  };
}

/** O aparelho saiu desta conta (revogado ou tirado), já registrado ou ainda esperando voltar pela mídia? */
export const saiuDaConta = (b: Banco, conta: number, e: string): boolean =>
  b.linha('SELECT 1 FROM id_aparelhos WHERE conta_id = ? AND endereco = ? AND (revogado_em IS NOT NULL OR tirado_em IS NOT NULL)', conta, e) !== null ||
  b.linha('SELECT 1 FROM id_entradas WHERE conta_id = ? AND endereco = ? AND revogado_em IS NOT NULL', conta, e) !== null;

/**
 * A conta vai esquecer os aparelhos dela (a pessoa trocada por outra, a conta excluída). Os que já tinham saído ficam anotados à parte: o
 * certificado deles segue assinado, e sem isso entrariam de novo pelo balcão da rede (`rede.ts`).
 */
export function anotarSaidas(b: Banco, conta: number): void {
  for (const tabela of ['id_aparelhos', 'id_entradas'] as const) {
    const saiu = tabela === 'id_aparelhos' ? 'revogado_em IS NOT NULL OR tirado_em IS NOT NULL' : 'revogado_em IS NOT NULL';
    b.executar(`INSERT OR IGNORE INTO id_saidas (endereco) SELECT endereco FROM ${tabela} WHERE conta_id = ? AND (${saiu})`, conta);
  }
}

/** Uma pessoa trocada por outra, ou um aparelho que saiu de uma conta que já não existe? */
export const jaSaiuDaqui = (b: Banco, endereco: string): boolean => b.linha('SELECT 1 FROM id_saidas WHERE endereco = ?', endereco) !== null;

const registrado = (b: Banco, conta: number, e: string): boolean => b.linha('SELECT 1 FROM id_aparelhos WHERE conta_id = ? AND endereco = ?', conta, e) !== null;

/** Cabe mais um aparelho na conta? Os que esperam voltar pela mídia também contam; `menos` é o que está entrando. */
function exigirLugar(b: Banco, conta: number, menos: string): void {
  const quantos = (tabela: 'id_aparelhos' | 'id_entradas') => Number(b.valor(`SELECT COUNT(*) FROM ${tabela} WHERE conta_id = ? AND endereco <> ? AND revogado_em IS NULL`, conta, menos));
  if (quantos('id_aparelhos') + quantos('id_entradas') >= APARELHOS_MAXIMO) throw new Recusa('muitos', 409);
}

/** Põe um aparelho na conta ou atualiza o que já está nela. */
export function gravar(b: Banco, conta: number, c: Certificado, json: string, guarda: string | null): void {
  if (b.linha('SELECT 1 FROM id_aparelhos WHERE endereco = ? AND conta_id <> ?', c.aparelho, conta) !== null) throw new Recusa('aparelho_alheio', 409);
  const antes = b.linha('SELECT certificado FROM id_aparelhos WHERE conta_id = ? AND endereco = ?', conta, c.aparelho);
  // sem a prova de posse, o certificado é de um app de antes: só vale para o aparelho que já está aqui
  if (!antes && !c.posse) throw new Recusa('versao');
  // quem entrou por uma mídia já não está esperando (M1)
  b.executar('DELETE FROM id_entradas WHERE conta_id = ? AND endereco = ? AND revogado_em IS NULL', conta, c.aparelho);
  if (!antes) {
    b.executar(
      'INSERT INTO id_aparelhos (conta_id, endereco, pessoa, certificado, nome, criado, guarda) VALUES (?, ?, ?, ?, ?, ?, ?)',
      conta,
      c.aparelho,
      c.pessoa,
      json,
      c.nome,
      c.criado,
      guarda,
    );
    return;
  }
  const guardado = conferirCertificado(JSON.parse(String(antes['certificado'])));
  if (c.posse || !(guardado.ok && guardado.posse)) {
    b.executar('UPDATE id_aparelhos SET pessoa = ?, certificado = ?, nome = ?, criado = ? WHERE conta_id = ? AND endereco = ?', c.pessoa, json, c.nome, c.criado, conta, c.aparelho);
  }
  b.executar(`UPDATE id_aparelhos SET guarda = COALESCE(?, guarda), visto_em = datetime('now') WHERE conta_id = ? AND endereco = ?`, guarda, conta, c.aparelho);
}

/** POST chaves/aparelhos {certificado, guarda?, prova}: um aparelho da pessoa se apresenta, e esta sessão passa a ser dele. */
export function apresentar(p: Pedido): Corpo {
  const { b, s, corpo } = p;
  const conta = exigirConta(p);
  const c = conferirCertificado(corpo['certificado']);
  if (!c.ok) throw new Recusa('chaves');
  if (c.pessoa !== pessoaDa(b, conta).endereco) throw new Recusa('outra_pessoa', 403);
  if (!provaDaSessao(s, c.publicas.assinar, corpo['prova'])) throw new Recusa('prova', 403);
  const guarda = corpo['guarda'] ?? null;
  if (guarda !== null && !base64urlCom(guarda, 32)) throw new Recusa('chaves');
  if (saiuDaConta(b, conta, c.aparelho)) throw new Recusa('revogado', 409);
  if (!registrado(b, conta, c.aparelho)) exigirLugar(b, conta, c.aparelho);
  gravar(b, conta, c, canonico(corpo['certificado'] as ValorCanonico), guarda as string | null);
  s.ligarAparelho(c.aparelho);
  return { chaves: estadoDasChaves(b, s, conta) };
}

/**
 * POST chaves/aparelhos/esperar {ficha, certificado}: outro aparelho da conta aprovou um pedido que veio numa mídia (M1, identidade
 * §16). O aprovado aparece na lista como "esperando voltar" e já pode ser revogado; os envelopes dele só são aceitos depois do `trazer`.
 */
export function esperar(p: Pedido): Corpo {
  const { b, corpo } = p;
  const conta = exigirConta(p);
  const ficha = conferirFicha(corpo['ficha']);
  const c = conferirPorCompletar(corpo['certificado']);
  if (!ficha || !c || ficha.aparelho !== c.aparelho || ficha.nome !== c.nome || ficha.criado !== c.criado) throw new Recusa('chaves');
  if (c.pessoa !== pessoaDa(b, conta).endereco) throw new Recusa('outra_pessoa', 403);
  if (saiuDaConta(b, conta, c.aparelho)) throw new Recusa('revogado', 409);
  if (registrado(b, conta, c.aparelho)) return {};
  exigirLugar(b, conta, c.aparelho);
  b.executar(
    `INSERT INTO id_entradas (conta_id, endereco, certificado, nome, criado) VALUES (?, ?, ?, ?, ?)
       ON CONFLICT (conta_id, endereco) DO UPDATE SET certificado = excluded.certificado, nome = excluded.nome, criado = excluded.criado`,
    conta,
    c.aparelho,
    canonico(corpo['certificado'] as ValorCanonico),
    c.nome,
    c.criado,
  );
  return {};
}

/**
 * POST chaves/aparelhos/trazer {certificado}: o certificado inteiro de um aparelho da pessoa que nunca fala com o servidor, trazido
 * por outro da conta (M1). Vale pelas duas assinaturas, a da pessoa e a do aparelho. A sessão continua sendo de quem trouxe.
 * Repetir só marca que o aparelho foi visto.
 */
export function trazer(p: Pedido): Corpo {
  const { b, corpo } = p;
  const conta = exigirConta(p);
  const c = conferirCertificado(corpo['certificado']);
  if (!c.ok) throw new Recusa('chaves');
  if (!c.posse) throw new Recusa('versao');
  if (c.pessoa !== pessoaDa(b, conta).endereco) throw new Recusa('outra_pessoa', 403);
  if (saiuDaConta(b, conta, c.aparelho)) throw new Recusa('revogado', 409);
  if (!registrado(b, conta, c.aparelho)) exigirLugar(b, conta, c.aparelho);
  gravar(b, conta, c, canonico(corpo['certificado'] as ValorCanonico), null);
  return {};
}

/**
 * POST chaves/aparelhos/revogar {revogacao, caixa, entregas: [{para, caixa}]}: a pessoa revoga um aparelho. Nasce a geração
 * seguinte da chave de caixa (a declaração `caixa`), entregue só a quem fica.
 */
export function revogar(p: Pedido): Corpo {
  const { b, s, corpo } = p;
  const conta = exigirConta(p);
  const pessoa = pessoaDa(b, conta);
  const revogacao = conferirRevogacao(corpo['revogacao']);
  if (!revogacao) throw new Recusa('chaves');
  if (revogacao.pessoa !== pessoa.endereco) throw new Recusa('outra_pessoa', 403);
  const alvo =
    b.linha('SELECT revogado_em FROM id_aparelhos WHERE conta_id = ? AND endereco = ?', conta, revogacao.aparelho) ??
    b.linha('SELECT revogado_em FROM id_entradas WHERE conta_id = ? AND endereco = ?', conta, revogacao.aparelho);
  if (!alvo) throw new Recusa('nao_existe', 404);
  if (alvo['revogado_em'] !== null) throw new Recusa('revogado', 409);
  const caixa = conferirDeclaracaoDeCaixa(corpo['caixa']);
  if (!caixa) throw new Recusa('chaves');
  const nova = pessoa.geracao + 1;
  if (caixa.pessoa !== pessoa.endereco || caixa.geracao !== nova) throw new Recusa('geracao', 409);

  const ficam = new Set(
    b.linhas('SELECT endereco FROM id_aparelhos WHERE conta_id = ? AND revogado_em IS NULL AND tirado_em IS NULL AND endereco <> ?', conta, revogacao.aparelho).map((l) => l['endereco']),
  );
  const pedidas: unknown = corpo['entregas'] ?? [];
  if (!Array.isArray(pedidas) || pedidas.length > APARELHOS_MAXIMO) throw new Recusa('chaves');
  const entregas = pedidas.map((x: unknown) => {
    if (!soEstes(x, ['para', 'caixa']) || typeof x['para'] !== 'string' || !ficam.has(x['para']) || !caixaValida(x['caixa'])) throw new Recusa('chaves');
    return { para: x['para'], caixa: x['caixa'] };
  });

  b.transacao(() => {
    const declaracao = canonico(corpo['caixa'] as ValorCanonico);
    b.executar(
      `UPDATE id_aparelhos SET revogado_em = datetime('now'), revogacao = ?, guarda = NULL WHERE conta_id = ? AND endereco = ?`,
      canonico(corpo['revogacao'] as ValorCanonico),
      conta,
      revogacao.aparelho,
    );
    b.executar(
      `UPDATE id_entradas SET revogado_em = datetime('now'), revogacao = ? WHERE conta_id = ? AND endereco = ?`,
      canonico(corpo['revogacao'] as ValorCanonico),
      conta,
      revogacao.aparelho,
    );
    b.executar('UPDATE id_pessoas SET caixa = ?, geracao = ? WHERE conta_id = ?', declaracao, nova, conta);
    b.executar('INSERT INTO id_declaracoes (conta_id, geracao, declaracao) VALUES (?, ?, ?)', conta, nova, declaracao);
    b.executar('DELETE FROM id_caixa_chaves WHERE conta_id = ? AND para = ?', conta, revogacao.aparelho);
    for (const e of entregas) deixarNaCaixa(b, conta, e.para, contextoDeGeracao(nova), e.caixa);
    esquecerAparelho(b, conta, revogacao.aparelho);
    reverDaConta(b, conta);
  });
  return { chaves: estadoDasChaves(b, s, conta) };
}

/**
 * POST chaves/desafio: 64 letras hex para UM pedido assinado, guardadas nesta sessão. Não pede login: depois de "esqueci a
 * senha", os aparelhos da pessoa ficaram sem sessão.
 */
export function desafio({ s }: Pedido): Corpo {
  return { desafio: s.novoDesafioDoPedido() };
}

/**
 * POST chaves/assinado {pedido}: um aparelho da conta, sem a senha e sem sessão, vê o aviso da senha redefinida (`ver`) e,
 * com o cofre ainda trancado, tira outro aparelho (`tirar`) ou cancela a redefinição (`cancelar`). Tudo o que falha na
 * conferência é `assinatura`, sem dizer o quê, menos o pedido de um app de antes (`versao`) e o feito para outro servidor.
 */
export function assinado(p: Pedido): Corpo {
  const { b, s, corpo } = p;
  const esperado = s.gastarDesafioDoPedido();
  const pedido = corpo['pedido'];
  const recusado = () => new Recusa('assinatura', 403);
  if (esperado === null || !ehObjeto(pedido) || !enderecoValido(pedido['aparelho']) || !enderecoValido(pedido['pessoa'])) throw recusado();
  exigirEsteServidor(p, pedido);
  const l = b.linha(
    `SELECT a.conta_id, a.certificado FROM id_aparelhos a JOIN id_pessoas p ON p.conta_id = a.conta_id AND p.endereco = a.pessoa
      WHERE a.endereco = ? AND a.pessoa = ? AND a.revogado_em IS NULL AND a.tirado_em IS NULL`,
    pedido['aparelho'],
    pedido['pessoa'],
  );
  const c = l && conferirCertificado(JSON.parse(String(l['certificado'])));
  if (!l || !c?.ok || c.aparelho !== pedido['aparelho'] || !conferirPedido(pedido, c.publicas.assinar, esperado, p.servidores)) throw recusado();

  const conta = Number(l['conta_id']);
  b.executar(`UPDATE id_aparelhos SET visto_em = datetime('now') WHERE conta_id = ? AND endereco = ?`, conta, c.aparelho);
  const { trancado } = pessoaDa(b, conta);
  if (pedido.acao === 'ver') return ver(b, conta, c.aparelho, trancado);
  if (!trancado) throw new Recusa('nao_trancado', 409);
  return pedido.acao === 'tirar' ? tirar(b, conta, pedido.alvo!) : cancelar(p, conta, c.aparelho);
}

function ver(b: Banco, conta: number, este: string, trancado: boolean): Corpo {
  const linhas = b.linhas(
    `SELECT endereco, nome, criado, tirado_em, ${DE_BRASILIA('visto_em')}
       FROM id_aparelhos a WHERE conta_id = ? AND revogado_em IS NULL ORDER BY tirado_em IS NOT NULL, a.visto_em DESC, id`,
    conta,
  );
  return {
    trancado,
    ...esperaDa(b, conta),
    pode_cancelar: trancado && b.linha('SELECT 1 FROM id_cofres WHERE conta_id = ? AND senha_antes IS NOT NULL', conta) !== null,
    aparelhos: linhas.map((a) => ({ endereco: a['endereco'], nome: a['nome'], criado: a['criado'], visto_em: a['visto_em'], tirado: a['tirado_em'] !== null, este: a['endereco'] === este })),
  };
}

/** O alvo perde a guarda, as caixas e o "lembrar". A revogação de verdade (a geração nova) o app faz quando o cofre abrir. */
function tirar(b: Banco, conta: number, alvo: string): Corpo {
  const a = b.linha('SELECT tirado_em FROM id_aparelhos WHERE conta_id = ? AND endereco = ? AND revogado_em IS NULL', conta, alvo);
  if (!a) throw new Recusa('nao_existe', 404);
  if (a['tirado_em'] !== null) throw new Recusa('tirado', 409);
  b.transacao(() => {
    b.executar(`UPDATE id_aparelhos SET tirado_em = datetime('now'), guarda = NULL WHERE conta_id = ? AND endereco = ?`, conta, alvo);
    b.executar('DELETE FROM id_caixa_chaves WHERE conta_id = ? AND para = ?', conta, alvo);
    esquecerAparelho(b, conta, alvo);
    reverDaConta(b, conta);
  });
  return { tirado: alvo };
}

/** A senha de antes volta, e quem redefiniu perde a sessão. */
function cancelar(p: Pedido, conta: number, aparelho: string): Corpo {
  const { b, s } = p;
  const f = b.linha('SELECT senha_antes, kdf_antes FROM id_cofres WHERE conta_id = ? AND senha_antes IS NOT NULL AND kdf_antes IS NOT NULL', conta);
  if (!f) throw new Recusa('nao_trancado', 409);
  b.transacao(() => {
    b.executar('UPDATE contas SET senha_hash = ? WHERE id = ?', f['senha_antes']!, conta);
    b.executar('UPDATE id_cofres SET kdf = kdf_antes, trancado = 0, redefinida_em = NULL, senha_antes = NULL, kdf_antes = NULL WHERE conta_id = ?', conta);
    b.executar(`UPDATE redefinicoes SET usada_em = datetime('now') WHERE conta_id = ? AND usada_em IS NULL`, conta);
    b.executar('DELETE FROM id_pedidos WHERE conta_id = ?', conta);
  });
  s.derrubarAsOutras(conta);
  esquecerTodos(b, conta);
  avisarAConta(p, conta, {
    tipo: 'redefinicao_cancelada',
    paragrafos: ['ola', 'texto', 'nao_fui'],
    p: { aparelho: String(b.valor('SELECT nome FROM id_aparelhos WHERE conta_id = ? AND endereco = ?', conta, aparelho)) },
  });
  return { cancelada: true };
}
