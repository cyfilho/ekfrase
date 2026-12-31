// SPDX-License-Identifier: AGPL-3.0-or-later

/**
 * As chaves da conta (o mesmo contrato do `ponte/src/Chaves.php`): o pacote que o app manda ao criar a conta, o estado que
 * volta para ele, o cofre, a pessoa nova e o kit. Tudo o que é assinado se confere com o `@ekfrase/identidade`, o mesmo
 * código do app. Os aparelhos ficam no `aparelhos.ts`; a caixa de entrada e a guarda, no `caixas.ts`.
 */
import {
  canonico,
  conferirAssinatura,
  conferirCertificado,
  conferirCofreAssinado,
  conferirDeclaracaoDeCaixa,
  CONTEXTO_SESSAO,
  doBase64url,
  lerCofre,
  paraBase64url,
  publicasParaJson,
  ARGON2ID_PADRAO,
  type AparelhoConferido,
  type ChavesPublicas,
  type Cofre,
  type ValorCanonico,
} from '@ekfrase/identidade';
import type { Banco } from './banco.ts';
import { avisarAConta } from './avisos.ts';
import { reverDaConta } from './ciclo.ts';
import { Recusa, texto, type Corpo } from './http.ts';
import { exigirConta, exigirSenhaAtual, type Pedido } from './pedido.ts';
import { guardarEntrar, salFalso } from './segredo.ts';
import type { Sessao } from './sessao.ts';

/** Depois de "esqueci a senha", o que é da pessoa espera este tempo (M1c da ponte). */
export const ESPERA_HORAS = 72;

type Certificado = Extract<AparelhoConferido, { ok: true }>;

export interface Pacote {
  readonly entrar: string;
  readonly cofre: Cofre;
  readonly pessoa: string;
  readonly publicas: ChavesPublicas;
  readonly caixa: string;
  readonly certificado: Certificado;
  readonly certificadoJson: string;
  readonly guarda: string;
}

const CAMPOS_DO_PACOTE = ['entrar', 'cofre', 'assinatura_cofre', 'caixa', 'certificado', 'guarda', 'prova'];
export const ehObjeto = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x);

/** Exatamente estes campos: um a mais ou a menos não serve. */
export const soEstes = (x: unknown, campos: readonly string[]): x is Record<string, unknown> =>
  ehObjeto(x) && Object.keys(x).length === campos.length && campos.every((c) => Object.hasOwn(x, c));

export const base64urlCom = (x: unknown, tamanho: number): Uint8Array | null => {
  const b = typeof x === 'string' && x.length <= 2 * tamanho ? doBase64url(x) : null;
  return b?.length === tamanho ? b : null;
};

/** O pacote que veio no pedido. Sem ele, mas com uma senha: um app de antes (`versao`). */
export function pacoteDoPedido(corpo: Corpo): unknown {
  if (ehObjeto(corpo['chaves'])) return corpo['chaves'];
  throw new Recusa(corpo['senha'] != null || corpo['nova'] != null ? 'versao' : 'chaves');
}

/** A assinatura do aparelho sobre o desafio desta sessão. */
export function provaDaSessao(s: Sessao, publicaDeAssinar: Uint8Array, prova: unknown): boolean {
  const assinatura = base64urlCom(prova, 64);
  return assinatura !== null && conferirAssinatura(publicaDeAssinar, CONTEXTO_SESSAO, new TextEncoder().encode(s.desafio), assinatura);
}

/** Confere o pacote inteiro (formato, assinaturas, a prova sobre o desafio desta sessão). Não grava nada. */
export function lerPacote(b: Banco, s: Sessao, p: unknown): Pacote {
  if (!soEstes(p, CAMPOS_DO_PACOTE)) throw new Recusa('chaves');
  const cofre = lerCofre(p['cofre']);
  const caixa = conferirDeclaracaoDeCaixa(p['caixa']);
  const certificado = conferirCertificado(p['certificado']);
  if (!base64urlCom(p['entrar'], 32) || !base64urlCom(p['guarda'], 32) || !cofre || !caixa || !certificado.ok) throw new Recusa('chaves');
  if (caixa.geracao !== 1 || certificado.pessoa !== caixa.pessoa) throw new Recusa('chaves');
  if (typeof p['assinatura_cofre'] !== 'string' || !conferirCofreAssinado(caixa.publicasDaPessoa.assinar, cofre, p['assinatura_cofre'])) throw new Recusa('chaves');
  if (!provaDaSessao(s, certificado.publicas.assinar, p['prova'])) throw new Recusa('chaves');
  const conta = s.contaId() ?? 0;
  // aparelho novo só com a prova de posse (o certificado versão 2); a 1 é de um app de antes
  if (!certificado.posse && b.linha('SELECT 1 FROM id_aparelhos WHERE conta_id = ? AND endereco = ?', conta, certificado.aparelho) === null) throw new Recusa('versao');
  if (b.linha('SELECT 1 FROM id_aparelhos WHERE endereco = ? AND conta_id <> ?', certificado.aparelho, conta) !== null) throw new Recusa('aparelho_alheio', 409);
  return {
    entrar: p['entrar'] as string,
    cofre,
    pessoa: caixa.pessoa,
    publicas: caixa.publicasDaPessoa,
    caixa: canonico(p['caixa'] as ValorCanonico),
    certificado,
    certificadoJson: canonico(p['certificado'] as ValorCanonico),
    guarda: p['guarda'] as string,
  };
}

/** Grava as chaves de uma conta que não tem nenhuma: a que acabou de nascer, ou a que começa uma pessoa nova. Dentro da transação de quem chama. */
export function gravarPacoteNovo(b: Banco, conta: number, k: Pacote): void {
  if (b.linha('SELECT 1 FROM id_pessoas WHERE endereco = ?', k.pessoa) !== null) throw new Recusa('chaves', 409);
  // também o aparelho da conta em que esta sessão já estava: um aparelho é de uma conta só
  if (b.linha('SELECT 1 FROM id_aparelhos WHERE endereco = ?', k.certificado.aparelho) !== null) throw new Recusa('aparelho_alheio', 409);
  const publicas = publicasParaJson(k.publicas);
  b.executar('INSERT INTO id_pessoas (conta_id, endereco, assinar, cifrar, caixa, geracao) VALUES (?, ?, ?, ?, ?, 1)', conta, k.pessoa, publicas.assinar, publicas.cifrar, k.caixa);
  b.executar('INSERT INTO id_declaracoes (conta_id, geracao, declaracao) VALUES (?, 1, ?)', conta, k.caixa);
  b.executar('INSERT INTO id_cofres (conta_id, kdf, cofre) VALUES (?, ?, ?)', conta, canonico(k.cofre.kdf), canonico(k.cofre));
  b.executar('UPDATE contas SET senha_hash = ? WHERE id = ?', guardarEntrar(k.entrar), conta);
  const c = k.certificado;
  b.executar(
    'INSERT INTO id_aparelhos (conta_id, endereco, pessoa, certificado, nome, criado, guarda) VALUES (?, ?, ?, ?, ?, ?, ?)',
    conta,
    c.aparelho,
    c.pessoa,
    k.certificadoJson,
    c.nome,
    c.criado,
    k.guarda,
  );
}

/** Os parâmetros do Argon2id de um e-mail. Sem conta, saem parâmetros falsos, sempre os mesmos e com a mesma cara, até na ordem dos campos. */
export function parametrosDe(b: Banco, email: string): unknown {
  const kdf = b.valor('SELECT f.kdf FROM id_cofres f JOIN contas c ON c.id = f.conta_id WHERE c.email = ?', email);
  const falso = { alg: 'argon2id', ...ARGON2ID_PADRAO, sal: paraBase64url(salFalso(b, email)) };
  return JSON.parse(typeof kdf === 'string' ? kdf : canonico(falso));
}

/** Quando a senha foi redefinida pelo e-mail (com o cofre ainda trancado) e até quando espera o que é da pessoa. */
export function esperaDa(b: Banco, conta: number): { readonly redefinida_em: number | null; readonly espera_ate: number | null } {
  const l = b.linha(
    `SELECT unixepoch(redefinida_em) AS em, unixepoch(redefinida_em, ?) AS ate, unixepoch('now') AS agora
       FROM id_cofres WHERE conta_id = ? AND trancado = 1 AND redefinida_em IS NOT NULL`,
    `+${ESPERA_HORAS} hours`,
    conta,
  );
  if (!l) return { redefinida_em: null, espera_ate: null };
  return { redefinida_em: Number(l['em']) * 1000, espera_ate: Number(l['ate']) > Number(l['agora']) ? Number(l['ate']) * 1000 : null };
}

/** A pessoa da conta e o cofre dela, para conferir o que ela assina. */
export function pessoaDa(b: Banco, conta: number): { readonly endereco: string; readonly assinar: Uint8Array; readonly geracao: number; readonly kdf: string; readonly trancado: boolean } {
  const l = b.linha('SELECT p.endereco, p.assinar, p.geracao, f.kdf, f.trancado FROM id_pessoas p JOIN id_cofres f ON f.conta_id = p.conta_id WHERE p.conta_id = ?', conta);
  const assinar = l && doBase64url(String(l['assinar']));
  if (!l || !assinar) throw new Error(`a conta ${conta} está sem chaves`);
  return { endereco: String(l['endereco']), assinar, geracao: Number(l['geracao']), kdf: String(l['kdf']), trancado: l['trancado'] === 1 };
}

/** O que só vale depois de "esqueci a senha", passadas as 72 horas: a guarda, o pedido de aparelho novo e a pessoa nova. */
export function exigirTrancadoSemEspera(b: Banco, conta: number): void {
  if (!pessoaDa(b, conta).trancado) throw new Recusa('nao_trancado', 409);
  const ate = esperaDa(b, conta).espera_ate;
  if (ate !== null) throw new Recusa('espera', 409, { ate });
}

/** Um cofre novo, assinado pela pessoa: `chaves` se não é um cofre, `assinatura` se não foi ela. */
export function lerCofreAssinado(publicaDaPessoa: Uint8Array, cofre: unknown, assinatura: unknown): Cofre {
  const c = lerCofre(cofre);
  if (!c) throw new Recusa('chaves');
  if (typeof assinatura !== 'string' || !conferirCofreAssinado(publicaDaPessoa, c, assinatura)) throw new Recusa('assinatura', 403);
  return c;
}

/** O cofre abre com a senha de agora: acabou a redefinição, e o que se guardava da senha de antes sai. */
export function guardarCofreAberto(b: Banco, conta: number, cofre: Cofre): void {
  b.executar(
    `UPDATE id_cofres SET kdf = ?, cofre = ?, trancado = 0, trocado_em = datetime('now'), redefinida_em = NULL, senha_antes = NULL, kdf_antes = NULL WHERE conta_id = ?`,
    canonico(cofre.kdf),
    canonico(cofre),
    conta,
  );
}

/** O que o app precisa saber das chaves da conta em que está. */
export function estadoDasChaves(b: Banco, s: Sessao, conta: number): Corpo {
  const l = b.linha(
    `SELECT f.kdf, f.cofre, f.trancado, p.endereco, p.assinar, p.cifrar, p.caixa, p.geracao, p.kit_conferido_em
       FROM id_cofres f JOIN id_pessoas p ON p.conta_id = f.conta_id WHERE f.conta_id = ?`,
    conta,
  );
  if (!l) throw new Error(`a conta ${conta} está sem chaves`); // toda conta daqui nasce com elas
  const trancado = l['trancado'] === 1;
  return {
    antiga: false,
    kdf: JSON.parse(String(l['kdf'])),
    pessoa: { endereco: l['endereco'], assinar: l['assinar'], cifrar: l['cifrar'] },
    // o cofre trancado (o da senha de antes) não sai: quem redefiniu pelo e-mail tentaria adivinhar a senha antiga sem limite
    cofre: trancado ? null : JSON.parse(String(l['cofre'])),
    trancado,
    ...esperaDa(b, conta),
    caixa: JSON.parse(String(l['caixa'])),
    geracao: l['geracao'],
    kit_conferido: l['kit_conferido_em'] !== null,
    aparelho: s.aparelho,
    desafio: s.desafio,
  };
}

/** O aparelho não é desta conta, foi revogado ou foi tirado. */
export function aparelhoForaDaConta(b: Banco, conta: number, aparelho: string): boolean {
  return b.linha('SELECT 1 FROM id_aparelhos WHERE conta_id = ? AND endereco = ? AND revogado_em IS NULL AND tirado_em IS NULL', conta, aparelho) === null;
}

/** "Sair": o aparelho sai da conta. O revogado fica na lista, para ninguém o apresentar de novo. */
export function sairDoAparelho(b: Banco, conta: number, aparelho: string): void {
  b.transacao(() => {
    b.executar('DELETE FROM id_aparelhos WHERE conta_id = ? AND endereco = ? AND revogado_em IS NULL', conta, aparelho);
    b.executar('DELETE FROM id_caixa_chaves WHERE conta_id = ? AND para = ?', conta, aparelho);
  });
}

/** GET chaves/eu */
export function eu(p: Pedido): Corpo {
  return { chaves: estadoDasChaves(p.b, p.s, exigirConta(p)) };
}

/** POST chaves/cofre {cofre, assinatura}: o cofre trancado, refeito pelo kit ou pela cópia de um aparelho com a senha de agora. */
export function cofre(p: Pedido): Corpo {
  const { b, s, corpo } = p;
  const conta = exigirConta(p);
  const pessoa = pessoaDa(b, conta);
  const lido = lerCofre(corpo['cofre']);
  if (!lido) throw new Recusa('chaves');
  if (canonico(lido.kdf) !== pessoa.kdf) throw new Recusa('kdf', 409);
  guardarCofreAberto(b, conta, lerCofreAssinado(pessoa.assinar, lido, corpo['assinatura']));
  return { chaves: estadoDasChaves(b, s, conta) };
}

/**
 * POST chaves/pessoa {entrar, chaves, app?}: sem o kit e sem outro aparelho, a conta recomeça com uma pessoa nova (e um kit
 * novo). Os aparelhos da pessoa de antes saem, e o que estava cifrado para ela não abre mais.
 */
export function pessoaNova(p: Pedido): Corpo {
  const { b, s, corpo } = p;
  const conta = exigirConta(p);
  exigirTrancadoSemEspera(b, conta);
  exigirSenhaAtual(p, conta, 'entrar');
  const k = lerPacote(b, s, pacoteDoPedido(corpo));
  if (canonico(k.cofre.kdf) !== pessoaDa(b, conta).kdf || k.entrar !== texto(corpo, 'entrar', 64)) throw new Recusa('chaves');
  b.transacao(() => {
    reverDaConta(b, conta);
    // a lista de cada espaço é da pessoa, não da conta: ela sai dos espaços dos outros e só volta por um convite
    b.executar(`DELETE FROM doc_membros WHERE conta_id = ? AND papel <> 'dono'`, conta);
    b.executar('DELETE FROM doc_presenca WHERE aparelho IN (SELECT endereco FROM id_aparelhos WHERE conta_id = ?)', conta);
    // nem pelo balcão da rede: o aparelho perdido que a fez recomeçar ainda tem as chaves da pessoa de antes (X13-8)
    b.executar('INSERT OR IGNORE INTO id_saidas (endereco) SELECT endereco FROM id_pessoas WHERE conta_id = ?', conta);
    for (const tabela of ['id_aparelhos', 'id_entradas', 'id_caixa_chaves', 'id_pedidos', 'id_cofres', 'id_declaracoes', 'id_pessoas'] as const) b.executar(`DELETE FROM ${tabela} WHERE conta_id = ?`, conta);
    gravarPacoteNovo(b, conta, k);
  });
  // o aparelho novo antes de derrubar as outras: o de antes já saiu da conta, e a sessão ligada a ele cairia junto
  s.ligarAparelho(k.certificado.aparelho);
  s.derrubarAsOutras(conta);
  avisarAConta(p, conta, { tipo: 'pessoa_nova', app: texto(corpo, 'app', 40), paragrafos: ['ola', 'texto', 'nao_fui_servidor'] });
  return { chaves: estadoDasChaves(b, s, conta) };
}

/** POST chaves/kit: a pessoa conferiu o kit (as 3 palavras); os aparelhos param de lembrar. */
export function kitConferido(p: Pedido): Corpo {
  p.b.executar(`UPDATE id_pessoas SET kit_conferido_em = datetime('now') WHERE conta_id = ?`, exigirConta(p));
  return {};
}
