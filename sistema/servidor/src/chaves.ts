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
  conferirPedidoDeConta,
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
import { gravar, jaSaiuDaqui, saiuDaConta } from './aparelhos.ts';
import { avisarAConta } from './avisos.ts';
import type { Banco } from './banco.ts';
import { reverDaConta } from './ciclo.ts';
import { Recusa, texto, type Corpo } from './http.ts';
import { exigirConta, exigirEsteServidor, exigirSenhaAtual, type Pedido } from './pedido.ts';
import { guardarEntrar, salFalso } from './segredo.ts';
import { aparelhoEmDia, type Sessao } from './sessao.ts';
import { APARELHOS_NO_PEDIDO, lerTrazidos, osDaqui, porAparelhos, veioRevogado, type Trazidos } from './trazidos.ts';

/** Depois de "esqueci a senha", o que é da pessoa espera este tempo (M1c da ponte). */
export const ESPERA_HORAS = 72;

type Certificado = Extract<AparelhoConferido, { ok: true }>;

export interface Pacote {
  readonly entrar: string;
  readonly cofre: Cofre;
  readonly pessoa: string;
  readonly publicas: ChavesPublicas;
  readonly caixa: string;
  readonly geracao: number;
  readonly certificado: Certificado;
  readonly certificadoJson: string;
  readonly guarda: string;
  /** O que ela traz de outro servidor; `null` = a pessoa nasce aqui. */
  readonly trazida: { readonly declaracoes: readonly string[]; readonly aparelhos: Trazidos } | null;
}

const CAMPOS_DO_PACOTE = ['entrar', 'cofre', 'assinatura_cofre', 'caixa', 'certificado', 'guarda', 'prova', 'pedido'];
/** Os que vêm a mais, e sempre juntos, com uma pessoa que já existe em outro servidor. */
const CAMPOS_DA_TRAZIDA = ['declaracoes', 'aparelhos'];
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

/** A pessoa que um pacote diz ser, sem conferir nada. */
export function pessoaDoPacote(p: unknown): string {
  const pedido = ehObjeto(p) ? p['pedido'] : null;
  return ehObjeto(pedido) && typeof pedido['pessoa'] === 'string' ? pedido['pessoa'] : '';
}

/**
 * Confere o pacote inteiro (identidade §18): o formato, o pedido da pessoa para este servidor, as assinaturas e a prova sobre o desafio desta
 * sessão. Não grava nada. O pedido vem antes do resto: ele cobre tudo, e quem não é a pessoa não faz o servidor conferir a lista dela.
 */
export function lerPacote({ b, s, servidores }: Pedido, p: unknown): Pacote {
  if (ehObjeto(p) && !Object.hasOwn(p, 'pedido')) throw new Recusa('versao');
  const trazida = ehObjeto(p) && CAMPOS_DA_TRAZIDA.some((c) => Object.hasOwn(p, c));
  if (!soEstes(p, trazida ? [...CAMPOS_DO_PACOTE, ...CAMPOS_DA_TRAZIDA] : CAMPOS_DO_PACOTE) || !ehObjeto(p['pedido'])) throw new Recusa('chaves');
  exigirEsteServidor({ servidores }, p['pedido']);
  const cofre = lerCofre(p['cofre']);
  const caixa = conferirDeclaracaoDeCaixa(p['caixa']);
  if (!base64urlCom(p['entrar'], 32) || !base64urlCom(p['guarda'], 32) || !cofre || !caixa) throw new Recusa('chaves');
  const { assinar } = caixa.publicasDaPessoa;
  if (pessoaDoPacote(p) !== caixa.pessoa || !conferirPedidoDeConta(p['pedido'], assinar, { servidores, pacote: p, desafio: s.desafio })) throw new Recusa('chaves');
  const certificado = conferirCertificado(p['certificado']);
  if (!certificado.ok || certificado.pessoa !== caixa.pessoa) throw new Recusa('chaves');
  if (typeof p['assinatura_cofre'] !== 'string' || !conferirCofreAssinado(assinar, cofre, p['assinatura_cofre'])) throw new Recusa('chaves');
  if (!provaDaSessao(s, certificado.publicas.assinar, p['prova'])) throw new Recusa('chaves');
  // aparelho novo só com a prova de posse (o certificado versão 2); a 1 é de um app de antes
  if (!certificado.posse) throw new Recusa('versao');
  if (!trazida && caixa.geracao !== 1) throw new Recusa('chaves');
  return {
    entrar: p['entrar'] as string,
    cofre,
    pessoa: caixa.pessoa,
    publicas: caixa.publicasDaPessoa,
    caixa: canonico(p['caixa'] as ValorCanonico),
    geracao: caixa.geracao,
    certificado,
    certificadoJson: canonico(p['certificado'] as ValorCanonico),
    guarda: p['guarda'] as string,
    trazida: trazida ? lerTrazida(b, p, caixa.pessoa, caixa.geracao, certificado.aparelho) : null,
  };
}

/** As gerações de antes, todas e em ordem (cada aparelho revogado fez nascer uma), e os aparelhos da pessoa. O que pede a conta está entre eles, e não pode ter sido revogado. */
function lerTrazida(b: Banco, p: Record<string, unknown>, pessoa: string, geracao: number, este: string): NonNullable<Pacote['trazida']> {
  const { declaracoes, aparelhos } = p;
  if (!Array.isArray(declaracoes) || declaracoes.length !== geracao - 1 || declaracoes.length > APARELHOS_NO_PEDIDO) throw new Recusa('chaves');
  if (!Array.isArray(aparelhos) || aparelhos.length === 0 || aparelhos.length > APARELHOS_NO_PEDIDO) throw new Recusa('chaves');
  for (const [i, x] of (declaracoes as unknown[]).entries()) {
    const d = conferirDeclaracaoDeCaixa(x);
    if (!d || d.pessoa !== pessoa || d.geracao !== i + 1) throw new Recusa('chaves');
  }
  const ja = contaDaPessoa(b, pessoa);
  const trazidos = lerTrazidos(aparelhos, pessoa, ja ? osDaqui(b, ja.conta) : new Map());
  if (veioRevogado(trazidos, este)) throw new Recusa('revogado', 409);
  if (!trazidos.enderecos.has(este)) throw new Recusa('chaves');
  return { declaracoes: (declaracoes as ValorCanonico[]).map(canonico), aparelhos: trazidos };
}

/** A conta desta pessoa aqui, e se é só a do segundo caminho (X13-8). */
export function contaDaPessoa(b: Banco, pessoa: string): { readonly conta: number; readonly geracao: number; readonly pelaRede: boolean } | null {
  const l = b.linha('SELECT p.conta_id, p.geracao, c.pela_rede FROM id_pessoas p JOIN contas c ON c.id = p.conta_id WHERE p.endereco = ?', pessoa);
  return l && { conta: Number(l['conta_id']), geracao: Number(l['geracao']), pelaRede: l['pela_rede'] === 1 };
}

/**
 * Grava as chaves numa conta que não tem senha: a que acabou de nascer, a que começa uma pessoa nova ou a do segundo caminho, que ganha senha
 * (X13-9). Dentro da transação de quem chama. `true` = algum aparelho que estava nela saiu.
 */
export function gravarPacote(b: Banco, conta: number, k: Pacote): boolean {
  const ja = contaDaPessoa(b, k.pessoa);
  // a conta que a pessoa já tem aqui com senha: o app entra nela
  if (ja && (ja.conta !== conta || !ja.pelaRede)) throw new Recusa('conta_daqui', 409);
  const este = k.certificado.aparelho;
  if (jaSaiuDaqui(b, k.pessoa) || jaSaiuDaqui(b, este) || saiuDaConta(b, conta, este)) throw new Recusa('revogado', 409);
  // também o aparelho da conta em que esta sessão já estava: um aparelho é de uma conta só
  if (b.linha('SELECT 1 FROM id_aparelhos WHERE endereco = ? AND conta_id <> ?', este, conta) !== null) throw new Recusa('aparelho_alheio', 409);
  // por outro aparelho, este servidor já sabe de uma geração mais nova: o app está atrasado
  if (ja && ja.geracao > k.geracao) throw new Recusa('geracao', 409);

  const publicas = publicasParaJson(k.publicas);
  b.executar(
    `INSERT INTO id_pessoas (conta_id, endereco, assinar, cifrar, caixa, geracao) VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT (conta_id) DO UPDATE SET caixa = excluded.caixa, geracao = excluded.geracao`,
    conta,
    k.pessoa,
    publicas.assinar,
    publicas.cifrar,
    k.caixa,
    k.geracao,
  );
  for (const [i, d] of [...(k.trazida?.declaracoes ?? []), k.caixa].entries()) b.executar('INSERT OR IGNORE INTO id_declaracoes (conta_id, geracao, declaracao) VALUES (?, ?, ?)', conta, i + 1, d);
  b.executar('INSERT INTO id_cofres (conta_id, kdf, cofre) VALUES (?, ?, ?)', conta, canonico(k.cofre.kdf), canonico(k.cofre));
  b.executar('UPDATE contas SET senha_hash = ?, pela_rede = 0 WHERE id = ?', guardarEntrar(k.entrar), conta);
  const saiu = k.trazida ? porAparelhos(b, conta, k.trazida.aparelhos, este) : false;
  gravar(b, conta, k.certificado, k.certificadoJson, k.guarda);
  // os que a pessoa trouxe valem com a senha de agora; outro que este servidor conhecesse entra de novo
  for (const a of k.trazida?.aparelhos.enderecos ?? []) aparelhoEmDia(b, conta, a);
  return saiu;
}

/** Os parâmetros do Argon2id de um e-mail. Sem conta, saem parâmetros falsos, sempre os mesmos e com a mesma cara, até na ordem dos campos. */
export function parametrosDe(b: Banco, email: string): unknown {
  // a conta que passou a outro servidor ainda responde por aqui: é pela senha que a pessoa fica sabendo aonde ela foi
  const kdf =
    b.valor('SELECT f.kdf FROM id_cofres f JOIN contas c ON c.id = f.conta_id WHERE c.email = ?', email) ?? b.valor('SELECT kdf FROM contas_mudadas WHERE email = ?', email);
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
  const k = lerPacote(p, pacoteDoPedido(corpo));
  if (k.trazida || canonico(k.cofre.kdf) !== pessoaDa(b, conta).kdf || k.entrar !== texto(corpo, 'entrar', 64)) throw new Recusa('chaves');
  b.transacao(() => {
    reverDaConta(b, conta);
    // a lista de cada espaço é da pessoa, não da conta: ela sai dos espaços dos outros e só volta por um convite
    b.executar(`DELETE FROM doc_membros WHERE conta_id = ? AND papel <> 'dono'`, conta);
    b.executar('DELETE FROM doc_presenca WHERE aparelho IN (SELECT endereco FROM id_aparelhos WHERE conta_id = ?)', conta);
    // nem pelo balcão da rede: o aparelho perdido que a fez recomeçar ainda tem as chaves da pessoa de antes (X13-8)
    b.executar('INSERT OR IGNORE INTO id_saidas (endereco) SELECT endereco FROM id_pessoas WHERE conta_id = ?', conta);
    for (const tabela of ['id_aparelhos', 'id_entradas', 'id_caixa_chaves', 'id_pedidos', 'id_cofres', 'id_declaracoes', 'id_pessoas'] as const) b.executar(`DELETE FROM ${tabela} WHERE conta_id = ?`, conta);
    gravarPacote(b, conta, k);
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
