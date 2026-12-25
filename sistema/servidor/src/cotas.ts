// SPDX-License-Identifier: AGPL-3.0-or-later

/** As cotas e os limites dos documentos (`docs/protocolo/transporte/` §5.1), com os mesmos números da ponte, e a faxina do que não terminou. */
import type { Banco } from './banco.ts';
import { faxinaDoCiclo } from './ciclo.ts';
import { Recusa } from './http.ts';

export const MB = 1024 * 1024;
const COTA_DO_ESPACO_MB = 200;
export const COTA_DO_ESPACO = COTA_DO_ESPACO_MB * MB;
const COTA_DA_CONTA_MB = 500;
/** Cada história do Writer é um espaço, e cada mundo do Maker também. */
export const ESPACOS_POR_CONTA = 1000;
const MB_POR_HORA = 256;
/** O que ainda não terminou de chegar em pedaços, por conta: quantos envelopes e quanto somam. */
const EM_TRANSITO = 2;
const TRANSITO_MB = 64;

export const cotaCheia = (): Recusa => new Recusa('cota', 413, { cota_mb: COTA_DO_ESPACO_MB });

/**
 * O que a conta manda numa hora: soma `bytes` à hora de agora e, acima do teto, `devagar` com os segundos até a hora virar. Conta
 * o que chega, aceito ou não: conferir assinatura também custa.
 */
export function usar(b: Banco, conta: number, bytes: number): void {
  const usado = b.valor(
    `INSERT INTO doc_uso (conta_id, hora, bytes) VALUES (?, strftime('%Y-%m-%d %H:00:00', 'now'), ?) ON CONFLICT (conta_id, hora) DO UPDATE SET bytes = bytes + excluded.bytes RETURNING bytes`,
    conta,
    bytes,
  );
  if (Number(usado) > MB_POR_HORA * MB) throw new Recusa('devagar', 429, { segundos: 3600 - (Math.floor(Date.now() / 1000) % 3600) });
}

/** Os envelopes que a conta começou a mandar em pedaços e que ainda não estão guardados. */
function emTransito(b: Banco, conta: number): { readonly envelopes: ReadonlySet<string>; readonly bytes: number } {
  const linhas = b.linhas(
    `SELECT p.espaco_id, p.id, SUM(p.tamanho) AS t FROM doc_base_pedacos p WHERE p.conta_id = ?
       AND NOT EXISTS (SELECT 1 FROM doc_bases b WHERE b.espaco_id = p.espaco_id AND b.id = p.id)
       AND NOT EXISTS (SELECT 1 FROM doc_envelopes v WHERE v.espaco_id = p.espaco_id AND v.id = p.id AND v.partes > 0) GROUP BY p.espaco_id, p.id`,
    conta,
  );
  return { envelopes: new Set(linhas.map((l) => `${l['espaco_id']}:${l['id']}`)), bytes: linhas.reduce((s, l) => s + Number(l['t']), 0) };
}

/** Cabe mais este pedaço do envelope `id` no que a conta ainda está mandando? */
export function exigirTransito(b: Banco, conta: number, espaco: number, id: string, bytes: number): void {
  const t = emTransito(b, conta);
  if (!t.envelopes.has(`${espaco}:${id}`) && t.envelopes.size >= EM_TRANSITO) throw new Recusa('cota', 413, { de: 'transito', bases: EM_TRANSITO });
  if (t.bytes + bytes > TRANSITO_MB * MB) throw new Recusa('cota', 413, { de: 'transito', cota_mb: TRANSITO_MB });
}

/** A cota da conta dona do espaço: a soma dos espaços dela e do que ela ainda está mandando. */
export function exigirCotaDaConta(b: Banco, dono: number, mais: number): void {
  const usado = Number(b.valor('SELECT COALESCE(SUM(bytes), 0) FROM doc_espacos WHERE dono_conta = ?', dono)) + emTransito(b, dono).bytes;
  if (usado + mais > COTA_DA_CONTA_MB * MB) throw new Recusa('cota', 413, { cota_mb: COTA_DA_CONTA_MB, de: 'conta' });
}

/** Saem os pedaços do que não terminou de chegar em um dia, as horas de uso velhas, a presença vencida e o que venceu noutros espaços. */
export function faxina(b: Banco, registrar: (e: unknown) => void, espaco = 0): void {
  b.executar(
    `DELETE FROM doc_base_pedacos WHERE criado_em < datetime('now', '-1 day')
       AND NOT EXISTS (SELECT 1 FROM doc_bases b WHERE b.espaco_id = doc_base_pedacos.espaco_id AND b.id = doc_base_pedacos.id AND b.atual = 1)
       AND NOT EXISTS (SELECT 1 FROM doc_envelopes v WHERE v.espaco_id = doc_base_pedacos.espaco_id AND v.id = doc_base_pedacos.id AND v.partes > 0)`,
  );
  b.executar(`DELETE FROM doc_uso WHERE hora < datetime('now', '-2 hours')`);
  b.executar(`DELETE FROM doc_presenca WHERE expira_em < datetime('now', '-1 hour')`);
  faxinaDoCiclo(b, espaco, registrar);
}
