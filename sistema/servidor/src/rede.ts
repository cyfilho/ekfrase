// SPDX-License-Identifier: AGPL-3.0-or-later

/**
 * ENTRAR COMO SEGUNDO CAMINHO (X13-8; `docs/protocolo/transporte/` §5.13). A conta da pessoa é a do servidor de sempre dela (o ekfrase.com). Aqui
 * ela não tem senha nem e-mail: um aparelho mostra os certificados que ela assinou, e o servidor passa a reconhecer todos pela chave. Só
 * quem tem o código do servidor traz uma pessoa nova. Depois disso, um aparelho novo dela entra sem o código, porque foi ela que o assinou.
 *
 * O pedido vem pelo balcão (`aovivo.ts`), com o aperto de mão já feito: `quem` é o aparelho do outro lado do fio.
 */
import { canonico, conferirCertificado, conferirDeclaracaoDeCaixa, conferirRevogacao, publicasParaJson, type ValorCanonico } from '@ekfrase/identidade';
import { APARELHOS_MAXIMO, gravar, jaSaiuDaqui, saiuDaConta, type Certificado } from './aparelhos.ts';
import type { NoBalcao } from './aovivo.ts';
import type { Banco } from './banco.ts';
import { ehObjeto } from './chaves.ts';
import { reverDaConta } from './ciclo.ts';
import { conferirCodigo } from './codigo.ts';
import { Recusa, texto, type Corpo } from './http.ts';
import { anotar, exigirLimite, limiteDaRede, limiteDeCriar, limiteDoCodigo } from './limites.ts';
import { porNosEspacosDaLista } from './membros.ts';
import { exigirConta, type PedidoDosDocs } from './pedido.ts';
import { esquecerAparelho } from './sessao.ts';

/** Quantos aparelhos um pedido traz, com os revogados. */
const APARELHOS_NO_PEDIDO = 200;

interface Trazido {
  readonly c: Certificado;
  readonly json: string;
  /** A revogação dele, assinada pela pessoa. */
  readonly revogacao: string | null;
}

/** POST rede/entrar {codigo?, caixa, aparelhos: [{certificado, revogacao}]} */
export function entrar({ b, quem, corpo, ip }: { readonly b: Banco; readonly quem: NoBalcao; readonly corpo: Corpo; readonly ip: string }): Corpo {
  exigirLimite(b, limiteDaRede(ip));
  anotar(b, limiteDaRede(ip));
  const caixa = conferirDeclaracaoDeCaixa(corpo['caixa']);
  const lista: unknown = corpo['aparelhos'];
  if (!caixa || !Array.isArray(lista) || lista.length === 0 || lista.length > APARELHOS_NO_PEDIDO) throw new Recusa('chaves');
  // primeiro quem está do outro lado: sem o certificado dele, com a chave que ele provou ter, o resto nem se lê
  const dele = conferirCertificado((lista as unknown[]).map((x) => (ehObjeto(x) ? x['certificado'] : null)).find((c) => cifrarDe(c) === quem.cifrar));
  if (!dele.ok || !dele.posse || dele.aparelho !== quem.aparelho || dele.pessoa !== caixa.pessoa) throw new Recusa('chaves');

  const ja = b.linha('SELECT p.conta_id, p.geracao, c.pela_rede FROM id_pessoas p JOIN contas c ON c.id = p.conta_id WHERE p.endereco = ?', caixa.pessoa);
  // a conta que a pessoa tem aqui de verdade entra com a senha: por este lado, um aparelho passaria por cima da troca dela
  if (ja && ja['pela_rede'] !== 1) throw new Recusa('conta_daqui', 409);
  if (jaSaiuDaqui(b, quem.aparelho) || (!ja && jaSaiuDaqui(b, caixa.pessoa))) throw new Recusa('revogado', 409);
  if (!ja) exigirCodigo(b, texto(corpo, 'codigo', 40), ip);

  const daqui = ja ? osDaqui(b, Number(ja['conta_id'])) : new Map<string, string>();
  const { novos, enderecos } = lerTrazidos(lista, caixa.pessoa, daqui);
  if (novos.some((t) => t.c.aparelho === quem.aparelho && t.revogacao !== null)) throw new Recusa('revogado', 409);
  const publicas = publicasParaJson(caixa.publicasDaPessoa);
  const declaracao = canonico(corpo['caixa'] as ValorCanonico);
  const conta = b.transacao(() => {
    const conta = ja ? Number(ja['conta_id']) : criarConta(b, caixa.pessoa, publicas, declaracao, caixa.geracao);
    if (saiuDaConta(b, conta, quem.aparelho)) throw new Recusa('revogado', 409);
    if (ja && caixa.geracao > Number(ja['geracao'])) b.executar('UPDATE id_pessoas SET caixa = ?, geracao = ? WHERE conta_id = ?', declaracao, caixa.geracao, conta);
    b.executar('INSERT OR IGNORE INTO id_declaracoes (conta_id, geracao, declaracao) VALUES (?, ?, ?)', conta, caixa.geracao, declaracao);
    const saiu = porAparelhos(b, conta, novos, enderecos, quem.aparelho);
    b.executar(`UPDATE contas SET ultimo_acesso = datetime('now') WHERE id = ?`, conta);
    if (!ja) porNosEspacosDaLista(b, publicas.assinar);
    if (saiu) reverDaConta(b, conta);
    return conta;
  });
  return { nova: !ja, aparelhos: Number(b.valor('SELECT COUNT(*) FROM id_aparelhos WHERE conta_id = ? AND revogado_em IS NULL AND tirado_em IS NULL', conta)) };
}

/**
 * GET docs/aparelhos: os aparelhos da pessoa de quem pergunta, com as revogações. Sem a internet, é por aqui que um aparelho dela fica sabendo
 * de outro que entrou na conta. Cada um confere as assinaturas da pessoa.
 */
export function aparelhos(p: PedidoDosDocs): Corpo {
  const linhas = p.b.linhas(
    `SELECT a.certificado, a.revogacao FROM id_aparelhos a JOIN id_pessoas p ON p.conta_id = a.conta_id AND p.endereco = a.pessoa
     WHERE a.conta_id = ? AND (a.revogacao IS NOT NULL OR (a.revogado_em IS NULL AND a.tirado_em IS NULL)) ORDER BY a.id DESC LIMIT ?`,
    exigirConta(p),
    APARELHOS_NO_PEDIDO,
  );
  return { aparelhos: linhas.map((a) => ({ certificado: JSON.parse(String(a['certificado'])) as unknown, revogacao: a['revogacao'] === null ? null : (JSON.parse(String(a['revogacao'])) as unknown) })) };
}

/** A chave de cifrar que um certificado diz ter, sem o conferir. */
function cifrarDe(certificado: unknown): unknown {
  const a = ehObjeto(certificado) ? certificado['aparelho'] : null;
  return ehObjeto(a) ? a['cifrar'] : null;
}

/** Os certificados que esta conta já tem, conferidos quando entraram: o texto e o endereço do aparelho. */
const osDaqui = (b: Banco, conta: number): Map<string, string> =>
  new Map(b.linhas('SELECT certificado, endereco FROM id_aparelhos WHERE conta_id = ?', conta).map((l) => [String(l['certificado']), String(l['endereco'])]));

/** Só quem recebeu o código deste servidor traz uma pessoa nova para ele. */
function exigirCodigo(b: Banco, codigo: string, ip: string): void {
  const [doCodigo, deCriar] = [limiteDoCodigo(ip), limiteDeCriar(ip)];
  exigirLimite(b, doCodigo);
  exigirLimite(b, deCriar);
  if (!conferirCodigo(b, codigo)) {
    // sem código nenhum, o app só está perguntando se já o conhecem
    if (codigo !== '') anotar(b, doCodigo);
    throw new Recusa('codigo_servidor', 403);
  }
  anotar(b, deCriar);
}

/**
 * Os certificados e as revogações da pessoa que este servidor ainda não tem, e o endereço de todos. O que não confere, ou é de outra, fica de
 * fora. Cada assinatura custa uns milissegundos, e por isso o que já está aqui não se confere de novo.
 */
function lerTrazidos(lista: readonly unknown[], pessoa: string, daqui: ReadonlyMap<string, string>): { readonly novos: Trazido[]; readonly enderecos: ReadonlySet<string> } {
  const novos: Trazido[] = [];
  const enderecos = new Set<string>();
  for (const x of lista) {
    if (!ehObjeto(x) || !ehObjeto(x['certificado'])) continue;
    const json = textoCanonico(x['certificado']);
    const ja = json === null ? undefined : daqui.get(json);
    if (ja !== undefined) enderecos.add(ja);
    if (json === null || (ja !== undefined && x['revogacao'] == null)) continue;
    const c = conferirCertificado(x['certificado']);
    if (!c.ok || c.pessoa !== pessoa || !c.posse) continue;
    const r = x['revogacao'] == null ? null : conferirRevogacao(x['revogacao']);
    const vale = r !== null && r.pessoa === pessoa && r.aparelho === c.aparelho;
    enderecos.add(c.aparelho);
    novos.push({ c, json, revogacao: vale ? canonico(x['revogacao'] as ValorCanonico) : null });
  }
  return { novos, enderecos };
}

function textoCanonico(x: unknown): string | null {
  try {
    return canonico(x as ValorCanonico);
  } catch {
    return null;
  }
}

/** A conta sem e-mail, senha nem cofre. O que fica no lugar do e-mail não é um: ninguém entra nem pede senha nova por ele. */
function criarConta(b: Banco, pessoa: string, publicas: { readonly assinar: string; readonly cifrar: string }, declaracao: string, geracao: number): number {
  b.executar(`INSERT INTO contas (nome, email, pela_rede) VALUES ('', ?, 1)`, `rede:${pessoa}`);
  const conta = Number(b.valor('SELECT id FROM contas WHERE email = ?', `rede:${pessoa}`));
  b.executar('INSERT INTO id_pessoas (conta_id, endereco, assinar, cifrar, caixa, geracao) VALUES (?, ?, ?, ?, ?, ?)', conta, pessoa, publicas.assinar, publicas.cifrar, declaracao, geracao);
  return conta;
}

/** Põe os aparelhos na conta e aplica as revogações; `true` = algum que estava nela saiu. */
function porAparelhos(b: Banco, conta: number, novos: readonly Trazido[], trazidos: ReadonlySet<string>, este: string): boolean {
  let saiu = false;
  const deOutra = (a: string) => b.linha('SELECT 1 FROM id_aparelhos WHERE endereco = ? AND conta_id <> ?', a, conta) !== null;
  for (const t of novos) {
    const a = t.c.aparelho;
    if (saiuDaConta(b, conta, a) || (t.revogacao === null && jaSaiuDaqui(b, a)) || (a !== este && deOutra(a))) continue;
    // o revogado que nunca esteve aqui também fica anotado: ele não entra depois
    gravar(b, conta, t.c, t.json, null);
    if (t.revogacao === null) continue;
    b.executar(`UPDATE id_aparelhos SET revogado_em = datetime('now'), revogacao = ? WHERE conta_id = ? AND endereco = ?`, t.revogacao, conta, a);
    esquecerAparelho(b, conta, a);
    saiu = true;
  }
  b.executar('UPDATE id_aparelhos SET sessao_versao = (SELECT sessao_versao FROM contas WHERE id = ?1) WHERE conta_id = ?1', conta);
  b.executar(`UPDATE id_aparelhos SET visto_em = datetime('now') WHERE conta_id = ? AND endereco = ?`, conta, este);
  return abrirLugar(b, conta, trazidos, este) || saiu;
}

/**
 * Este servidor não fica sabendo quando um aparelho sai da conta de verdade. Passando do que cabe, saem os que quem chegou não trouxe, do que não
 * aparece há mais tempo ao mais novo. O que ainda é da pessoa volta sozinho.
 */
function abrirLugar(b: Banco, conta: number, trazidos: ReadonlySet<string>, este: string): boolean {
  const daqui = b.linhas('SELECT endereco FROM id_aparelhos WHERE conta_id = ? AND revogado_em IS NULL AND tirado_em IS NULL ORDER BY visto_em, id', conta).map((l) => String(l['endereco']));
  const saem = daqui.filter((a) => a !== este).sort((x, y) => Number(trazidos.has(x)) - Number(trazidos.has(y))).slice(0, Math.max(0, daqui.length - APARELHOS_MAXIMO));
  for (const a of saem) b.executar('DELETE FROM id_aparelhos WHERE conta_id = ? AND endereco = ?', conta, a);
  return saem.length > 0;
}
