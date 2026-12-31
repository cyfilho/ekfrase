// SPDX-License-Identifier: MPL-2.0

/**
 * DE QUE CONTA VEIO (conserto RA-3/M3, `docs/revisao/antigravity-desde-0512.md`). Na casca e no Writer OS, sair da conta
 * deixa em "sem conta" uma cópia do que é da pessoa (FB-0062). Cada história e cada ideia solta dessa cópia lembra a conta
 * de onde veio, no cantinho de sem conta (`LocalDoAparelho`, chave `origens`):
 * - o "levar para a conta" só oferece a cópia à MESMA conta; a outra conta nunca a vê (decisão do Alcy, 12/12/2026);
 * - o que foi escrito sem conta (sem origem) vai para qualquer conta, como sempre;
 * - o que uma conta levou e ficou aqui (porque havia cópias de outra conta, que não podem sair) fica `levado`: não é oferecido de novo.
 * Capítulos, cenas, personagens e ideias de uma história seguem a história (o campo `historia`).
 */
import type { Registro } from '../modelo.ts';
import type { LocalDoAparelho } from './local.ts';

/** A chave no cantinho de sem conta. */
export const CHAVE_ORIGENS = 'origens';

export interface Origem {
  /** A conta (o dono do armazém dela) de onde a cópia veio, ou que já a levou. */
  readonly conta: string;
  /** A conta já levou; ficou aqui só porque havia cópias de outra conta. */
  readonly levado?: true;
}

export type Origens = Readonly<Record<string, Origem>>;

/** As origens guardadas (o que não se lê como origem é ignorado). */
export async function lerOrigens(local: LocalDoAparelho): Promise<Origens> {
  const v = await local.lerConfig(CHAVE_ORIGENS);
  const saida: Record<string, Origem> = {};
  if (!v || typeof v !== 'object') return saida;
  for (const [id, o] of Object.entries(v as Record<string, unknown>)) {
    if (!o || typeof o !== 'object') continue;
    const conta = (o as { conta?: unknown }).conta;
    if (typeof conta !== 'string' || !conta) continue;
    saida[id] = (o as { levado?: unknown }).levado === true ? { conta, levado: true } : { conta };
  }
  return saida;
}

/** Marca `ids` como vindos de `conta` (ou já levados por ela) e grava. */
export async function marcarOrigens(local: LocalDoAparelho, ids: Iterable<string>, conta: string, levado = false): Promise<void> {
  const o: Record<string, Origem> = { ...(await lerOrigens(local)) };
  for (const id of ids) o[id] = levado ? { conta, levado: true } : { conta };
  await local.gravarConfig(CHAVE_ORIGENS, o);
}

/** O que saiu daqui não precisa mais de origem. */
export async function esquecerOrigens(local: LocalDoAparelho, ids: Iterable<string>): Promise<void> {
  const o: Record<string, Origem> = { ...(await lerOrigens(local)) };
  for (const id of ids) delete o[id];
  await local.gravarConfig(CHAVE_ORIGENS, o);
}

/** As histórias e ideias soltas que NÃO vão para `conta`: as de outra conta e as que ela mesma já levou. */
export function naoVaoPara(origens: Origens, conta: string): Set<string> {
  const saida = new Set<string>();
  for (const [id, o] of Object.entries(origens)) if (o.conta !== conta || o.levado) saida.add(id);
  return saida;
}

/** O id que decide de quem é: a história (para o que mora numa) ou o próprio id (a história, a ideia solta). */
export function topoDe(id: string, historia: unknown): string {
  return typeof historia === 'string' && historia ? historia : id;
}

/** Os registros sem o que fica (`deixar`: ids de histórias e de ideias soltas). */
export function semOQueFica(registros: readonly Registro[], deixar: ReadonlySet<string>): Registro[] {
  if (deixar.size === 0) return [...registros];
  return registros.filter((r) => !deixar.has(topoDe(r.id, (r.dados as Record<string, unknown>)['historia'])));
}

/** As histórias e as ideias soltas dos registros (o que se marca com a origem). */
export function topoDosRegistros(registros: readonly Registro[]): string[] {
  const saida = new Set<string>();
  for (const r of registros) saida.add(topoDe(r.id, (r.dados as Record<string, unknown>)['historia']));
  return [...saida];
}
