// SPDX-License-Identifier: AGPL-3.0-or-later

/**
 * OS APARELHOS QUE UMA PESSOA TRAZ de outro servidor (X13-8 e X13-9): os certificados que ela assinou e as revogações. Chegam pelo balcão da
 * rede (`rede.ts`) ou no pacote de uma conta nova (`chaves.ts`), sempre no mesmo formato: `[{certificado, revogacao}]`.
 */
import { canonico, conferirCertificado, conferirRevogacao, type ValorCanonico } from '@ekfrase/identidade';
import { APARELHOS_MAXIMO, gravar, jaSaiuDaqui, saiuDaConta, type Certificado } from './aparelhos.ts';
import type { Banco } from './banco.ts';
import { ehObjeto } from './chaves.ts';
import { esquecerAparelho } from './sessao.ts';

/** Quantos aparelhos um pedido traz, com os revogados. */
export const APARELHOS_NO_PEDIDO = 200;

interface Trazido {
  readonly c: Certificado;
  readonly json: string;
  /** A revogação dele, assinada pela pessoa. */
  readonly revogacao: string | null;
}

export interface Trazidos {
  /** Os que este servidor ainda não tinha, ou que agora vieram com a revogação. */
  readonly novos: readonly Trazido[];
  /** O endereço de todos os que conferem. */
  readonly enderecos: ReadonlySet<string>;
}

/** Os certificados que esta conta já tem, conferidos quando entraram: o texto e o endereço do aparelho. */
export const osDaqui = (b: Banco, conta: number): Map<string, string> =>
  new Map(b.linhas('SELECT certificado, endereco FROM id_aparelhos WHERE conta_id = ?', conta).map((l) => [String(l['certificado']), String(l['endereco'])]));

/**
 * Os certificados e as revogações da pessoa que este servidor ainda não tem, e o endereço de todos. O que não confere, ou é de outra, fica de
 * fora. Cada assinatura custa uns milissegundos, e por isso o que já está aqui não se confere de novo.
 */
export function lerTrazidos(lista: readonly unknown[], pessoa: string, daqui: ReadonlyMap<string, string>): Trazidos {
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

/** Este aparelho veio com a revogação dele? */
export const veioRevogado = ({ novos }: Trazidos, aparelho: string): boolean => novos.some((t) => t.c.aparelho === aparelho && t.revogacao !== null);

function textoCanonico(x: unknown): string | null {
  try {
    return canonico(x as ValorCanonico);
  } catch {
    return null;
  }
}

/** Põe os aparelhos na conta e aplica as revogações; `true` = algum que estava nela saiu. */
export function porAparelhos(b: Banco, conta: number, { novos, enderecos }: Trazidos, este: string): boolean {
  let saiu = false;
  const deOutra = (a: string) => b.linha('SELECT 1 FROM id_aparelhos WHERE endereco = ? AND conta_id <> ?', a, conta) !== null;
  for (const t of novos) {
    const a = t.c.aparelho;
    if (saiuDaConta(b, conta, a) || (t.revogacao === null && jaSaiuDaqui(b, a)) || (a !== este && deOutra(a))) continue;
    // o revogado que nunca esteve aqui também fica anotado: ele não entra depois
    gravar(b, conta, t.c, t.json, null);
    if (t.revogacao === null) continue;
    b.executar(`UPDATE id_aparelhos SET revogado_em = datetime('now'), revogacao = ?, guarda = NULL WHERE conta_id = ? AND endereco = ?`, t.revogacao, conta, a);
    esquecerAparelho(b, conta, a);
    saiu = true;
  }
  b.executar(`UPDATE id_aparelhos SET visto_em = datetime('now') WHERE conta_id = ? AND endereco = ?`, conta, este);
  return abrirLugar(b, conta, enderecos, este) || saiu;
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
