// SPDX-License-Identifier: MPL-2.0

import { useEffect } from 'preact/hooks';

/**
 * Os PEDIDOS às janelas gerais do app (a paleta, a lista de atalhos, os ajustes, a ideia rápida):
 * qualquer tela pede, a casca (App.tsx) abre. E a história em que a pessoa está agora, para a ideia
 * rápida já nascer ligada a ela.
 */
export type Pedido = 'paleta' | 'atalhos' | 'ajustes' | 'ideia' | 'levar' | 'sistema' | 'conta' | 'hora';

const ouvintes = new Set<(p: Pedido) => void>();

export function pedir(p: Pedido): void {
  for (const f of [...ouvintes]) f(p);
}

export function aoPedido(f: (p: Pedido) => void): () => void {
  ouvintes.add(f);
  return () => ouvintes.delete(f);
}

let historiaAtual: string | null = null;

/** A história da tela aberta (ou `null` na estante e no banco de ideias geral). */
export const historiaDeAgora = (): string | null => historiaAtual;

/** A tela diz em que história a pessoa está enquanto ela estiver aberta. */
export function useHistoriaDeAgora(id: string | null | undefined): void {
  useEffect(() => {
    historiaAtual = id ?? null;
    return () => {
      if (historiaAtual === (id ?? null)) historiaAtual = null;
    };
  }, [id]);
}

// ---------- a nota nova (Alt+N, X7-3) ----------

let notaNovaPendente = false;
const ouvintesDaNota = new Set<() => void>();

/**
 * "Nota nova" (Alt+N, a paleta): a tela Notas aberta cria na hora; senão, o pedido espera a tela abrir. Devolve se a
 * tela já estava aberta (senão, quem pediu leva a pessoa até ela).
 */
export function pedirNotaNova(): boolean {
  if (ouvintesDaNota.size) {
    for (const f of [...ouvintesDaNota]) f();
    return true;
  }
  notaNovaPendente = true;
  return false;
}

/** A tela Notas ouve os pedidos de nota nova (e recebe na hora o que esperava por ela). */
export function aoNotaNova(f: () => void): () => void {
  ouvintesDaNota.add(f);
  if (notaNovaPendente) {
    notaNovaPendente = false;
    f();
  }
  return () => ouvintesDaNota.delete(f);
}
