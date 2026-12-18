// SPDX-License-Identifier: MPL-2.0

/**
 * A PASSAGEM de um Writer ao seguinte (U3, docs/ATUALIZACOES.md §8): quando o Writer OS reabre pelo app novo, o de antes
 * deixa no chaveiro do kernel da sessão (por 60 s, `Sistema.guardarPassagem`) a senha da pasta e o lugar da janela; o
 * novo pega, apaga e abre os textos sem pedir a senha, no mesmo lugar. Aqui, só ler e conferir (sem o Electron: o teste
 * importa).
 */

export interface Passagem {
  senha: string;
  /** O caminho da janela (`/writer/app/...`); `null` = a estante. */
  lugar: string | null;
}

/** Um caminho do Writer que a janela pode abrir de novo (o mesmo `app://writer`; nada de outro lugar). */
const LUGAR = /^\/writer\/[A-Za-z0-9/_.~%-]{0,240}$/;

/** O caminho da página agora (`app://writer/writer/app/historia/x` → `/writer/app/historia/x`), se é do Writer. */
export function lugarDaPagina(url: string): string | null {
  try {
    const u = new URL(url);
    if (u.protocol !== 'app:' || u.host !== 'writer') return null;
    return LUGAR.test(u.pathname) && !u.pathname.includes('..') ? u.pathname : null;
  } catch {
    return null;
  }
}

/** O que o Writer de antes deixou; qualquer coisa fora do formato = nenhuma passagem (pede a senha, como sempre). */
export function lerPassagem(texto: string | null): Passagem | null {
  if (!texto || texto.length > 4096) return null;
  try {
    const j = JSON.parse(texto) as { v?: unknown; senha?: unknown; lugar?: unknown };
    if (j.v !== 1 || typeof j.senha !== 'string' || !j.senha || j.senha.length > 1024) return null;
    const lugar = typeof j.lugar === 'string' && LUGAR.test(j.lugar) && !j.lugar.includes('..') ? j.lugar : null;
    return { senha: j.senha, lugar };
  } catch {
    return null;
  }
}
