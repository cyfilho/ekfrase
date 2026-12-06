// SPDX-License-Identifier: MPL-2.0

/**
 * AS ABAS: o Writer aberto em duas abas (ou janelas) do mesmo navegador usa o MESMO banco do
 * aparelho, mas uma aba não vê sozinha o que a outra gravou. Este canal (`BroadcastChannel`) avisa:
 *
 * - `mudou`: uma aba gravou estes registros; as outras do mesmo dono avisam quem ouve o armazém
 *   delas (origem `fora`): as telas leem de novo, e a folha aberta na mesma cena troca o texto (se
 *   não tem nada por gravar; se tem, `gravarTextoSobre` guarda o texto da outra aba no histórico);
 * - `levou`: uma aba levou os textos escritos sem conta para uma conta (`adotar`). As abas que
 *   ainda escrevem sem conta guardam o que falta (rascunho) e recarregam: abrem já na conta.
 * - `passou` (X8-2): uma aba vai passar os textos deste dono ao núcleo. As abas do mesmo dono que
 *   ainda estão no formato de antes guardam o que falta (rascunho) e recarregam: abrem no núcleo
 *   (o rascunho entra lá).
 *
 * No núcleo, as abas se juntam pelo canal dos documentos (`@ekfrase/sincronia`); aqui, só os avisos.
 * Sem `BroadcastChannel` (navegador antigo), nada disso acontece, e a conferência do
 * `gravarTextoSobre` continua garantindo que nenhum texto se perde.
 */
import { DONO_LOCAL, type Armazem } from '@ekfrase/writer-nucleo';

const NOME = 'ekfrase-writer';
const ABA = Math.random().toString(36).slice(2);

type Mensagem =
  | { tipo: 'mudou'; dono: string; ids: string[] }
  | { tipo: 'levou'; dono: string; de?: string }
  | { tipo: 'passou'; dono: string; de?: string };

function abrirCanal(): BroadcastChannel | null {
  try {
    return typeof BroadcastChannel === 'function' ? new BroadcastChannel(NOME) : null;
  } catch {
    return null;
  }
}

/**
 * Liga este armazém (o do formato de antes; `null` no núcleo: só os avisos) às outras abas do mesmo dono. `aoRecarregar`:
 * outra aba levou os textos sem conta para uma conta, ou vai passar este dono ao núcleo. Devolve como desligar.
 */
export function ligarAbas(dono: string, armazem: Armazem | null, aoRecarregar: () => void): () => void {
  const canal = abrirCanal();
  if (!canal) return () => undefined;
  const parar = armazem
    ? armazem.aoMudar((m) => {
        if (m.origem === 'fora') return;
        try {
          canal.postMessage({ tipo: 'mudou', dono, ids: [...m.ids] } satisfies Mensagem);
        } catch {
          // canal fechado
        }
      })
    : () => undefined;
  canal.onmessage = (e: MessageEvent<unknown>) => {
    const m = e.data as Partial<Mensagem> | null;
    if (!m || typeof m !== 'object' || m.dono !== dono) return;
    if (m.tipo === 'mudou' && Array.isArray(m.ids)) armazem?.avisarDeFora(m.ids.filter((x): x is string => typeof x === 'string'));
    else if ((m.tipo === 'levou' || (m.tipo === 'passou' && armazem)) && m.de !== ABA) aoRecarregar();
  };
  return () => {
    parar();
    canal.close();
  };
}

function avisar(m: Mensagem): void {
  const canal = abrirCanal();
  if (!canal) return;
  try {
    canal.postMessage(m);
  } finally {
    canal.close();
  }
}

/** Os textos escritos sem conta foram levados para uma conta: avisa as abas que escrevem sem conta. */
export const avisarQueLevou = (): void => avisar({ tipo: 'levou', dono: DONO_LOCAL, de: ABA });

/** Esta aba vai passar os textos do dono ao núcleo: as abas dele no formato de antes guardam e recarregam. */
export const avisarQuePassa = (dono: string): void => avisar({ tipo: 'passou', dono, de: ABA });
