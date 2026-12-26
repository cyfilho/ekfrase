// SPDX-License-Identifier: AGPL-3.0-or-later

/**
 * A passagem do Writer para os documentos do núcleo (`escrita/migracao`; `docs/writer/PLANO.md` §14.6). O servidor é o árbitro:
 * um aparelho por vez passa os textos que tem, com 10 minutos de prazo que ele renova. Uma tentativa vencida nunca volta. O
 * formato de antes (`escrita/mudancas` e `escrita/enviar`) não existe aqui: nada nasceu nele neste servidor.
 */
import type { Banco } from './banco.ts';
import { Recusa, type Corpo } from './http.ts';
import { exigirConta, type Pedido } from './pedido.ts';

const PRAZO_MS = 10 * 60 * 1000;

type Situacao =
  | { readonly estado: 'antigo'; readonly tentativa: number }
  | { readonly estado: 'migrando'; readonly tentativa: number; readonly aparelho: string; readonly prazo: number }
  | { readonly estado: 'nucleo'; readonly tentativa: number; readonly feita: number };

/** Onde a conta está. A tentativa vencida já se lê como `antigo`. */
function situacaoDa(b: Banco, conta: number): Situacao {
  const l = b.linha('SELECT estado, tentativa, aparelho, prazo, feita FROM wri_migracao WHERE conta_id = ?', conta);
  const tentativa = Number(l?.['tentativa'] ?? 0);
  if (l?.['estado'] === 'nucleo') return { estado: 'nucleo', tentativa, feita: Number(l['feita']) };
  if (l?.['estado'] === 'migrando' && Number(l['prazo']) >= Date.now()) {
    return { estado: 'migrando', tentativa, aparelho: String(l['aparelho']), prazo: Number(l['prazo']) };
  }
  return { estado: 'antigo', tentativa };
}

/** GET escrita/migracao. */
export function ver(p: Pedido): Corpo {
  const m = situacaoDa(p.b, exigirConta(p));
  return m.estado === 'antigo' ? { estado: 'antigo' } : { ...m };
}

function comecar(b: Banco, conta: number, aparelho: unknown): Corpo {
  if (typeof aparelho !== 'string' || !/^[0-9a-f]{32}$/.test(aparelho)) throw new Recusa('dados');
  const m = situacaoDa(b, conta);
  if (m.estado === 'nucleo') throw new Recusa('feita', 409, { tentativa: m.tentativa });
  if (m.estado === 'migrando' && m.aparelho !== aparelho) throw new Recusa('ocupado', 409, { aparelho: m.aparelho, prazo: m.prazo });
  // o mesmo aparelho começando de novo (a página recarregou no meio) ganha uma tentativa nova
  const tentativa = m.tentativa + 1;
  const prazo = Date.now() + PRAZO_MS;
  b.executar(
    `INSERT INTO wri_migracao (conta_id, estado, tentativa, aparelho, prazo) VALUES (?, 'migrando', ?, ?, ?)
     ON CONFLICT (conta_id) DO UPDATE SET estado = 'migrando', tentativa = excluded.tentativa, aparelho = excluded.aparelho, prazo = excluded.prazo, feita = NULL`,
    conta,
    tentativa,
    aparelho,
    prazo,
  );
  return { tentativa, prazo };
}

/** POST escrita/migracao {acao}: `comecar` {aparelho}, `renovar`, `feita` e `desistir` {tentativa}. */
export function mudar(p: Pedido): Corpo {
  const { b, corpo } = p;
  const conta = exigirConta(p);
  const { acao, tentativa } = corpo;
  if (acao === 'comecar') return comecar(b, conta, corpo['aparelho']);
  if (!['renovar', 'feita', 'desistir'].includes(acao as string) || !Number.isInteger(tentativa) || (tentativa as number) < 1) throw new Recusa('dados');
  const m = situacaoDa(b, conta);
  const minha = m.tentativa === tentativa;
  if (acao === 'desistir') {
    if (minha && m.estado === 'migrando') b.executar(`UPDATE wri_migracao SET estado = 'antigo', prazo = 0 WHERE conta_id = ?`, conta);
    return {};
  }
  // de novo com a mesma tentativa: a resposta da primeira vez pode ter se perdido
  if (acao === 'feita' && minha && m.estado === 'nucleo') return { feita: m.feita };
  if (!minha || m.estado !== 'migrando') throw new Recusa('tentativa', 409);
  const agora = Date.now();
  if (acao === 'renovar') {
    b.executar('UPDATE wri_migracao SET prazo = ? WHERE conta_id = ?', agora + PRAZO_MS, conta);
    return { prazo: agora + PRAZO_MS };
  }
  b.executar(`UPDATE wri_migracao SET estado = 'nucleo', feita = ?, prazo = 0 WHERE conta_id = ?`, agora, conta);
  return { feita: agora };
}
