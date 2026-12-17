// SPDX-License-Identifier: MPL-2.0

/**
 * Um pedido de foco que chegou quando outra `.camada` tinha o foco (RA-6/B5): em vez de jogar o pedido fora, espera a
 * camada de fora sair. Confere a cada `focusin`/`focusout` do `document` (depois que a troca de foco assenta, num
 * `setTimeout(0)`: no meio dela o foco passa pelo `body`) e num intervalo curto (a camada que some do DOM não avisa),
 * até o prazo. Quando a outra camada sai, aplica só se `podeAplicar` (o foco ficou perdido ou dentro da parte); se ela
 * levou o foco a outro lugar de propósito, não rouba. Sem DOM aqui: quem chama passa as conferências.
 */
export interface EsperaDoFoco {
  /** onde ouvir `focusin`/`focusout` (o `document`) */
  alvo: Pick<EventTarget, 'addEventListener' | 'removeEventListener'>;
  /** outra camada ainda tem o foco */
  outraAtiva: () => boolean;
  /** a outra camada saiu: o foco ficou perdido ou dentro da parte */
  podeAplicar: () => boolean;
  aplicar: () => void;
  prazoMs?: number;
  passoMs?: number;
}

export const PRAZO_DA_ESPERA_MS = 10_000;
export const PASSO_DA_ESPERA_MS = 200;

/** Começa a esperar; devolve o "parar" (para o cleanup do efeito, quando chega outro pedido ou a parte sai). */
export function esperarOutraCamadaSair(e: EsperaDoFoco): () => void {
  const ate = Date.now() + (e.prazoMs ?? PRAZO_DA_ESPERA_MS);
  let parado = false;
  let tique: ReturnType<typeof setTimeout> | undefined;
  const conferir = () => {
    if (parado) return;
    if (Date.now() > ate) return parar();
    if (e.outraAtiva()) return;
    parar();
    if (e.podeAplicar()) e.aplicar();
  };
  const aoMudar = () => {
    clearTimeout(tique);
    tique = setTimeout(conferir, 0);
  };
  const intervalo = setInterval(conferir, e.passoMs ?? PASSO_DA_ESPERA_MS);
  e.alvo.addEventListener('focusin', aoMudar);
  e.alvo.addEventListener('focusout', aoMudar);
  function parar() {
    if (parado) return;
    parado = true;
    clearInterval(intervalo);
    clearTimeout(tique);
    e.alvo.removeEventListener('focusin', aoMudar);
    e.alvo.removeEventListener('focusout', aoMudar);
  }
  return parar;
}
