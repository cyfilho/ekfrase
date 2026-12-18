// SPDX-License-Identifier: MPL-2.0

import { useEffect, useState } from 'preact/hooks';
import type { AndamentoDaRecuperacao, ResultadoDaRecuperacao } from './nucleo.ts';

/**
 * Os PEDIDOS às janelas gerais do app (a paleta, a lista de atalhos, os ajustes, a ideia rápida):
 * qualquer tela pede, a casca (App.tsx) abre. E a história em que a pessoa está agora, para a ideia
 * rápida já nascer ligada a ela.
 */
export type Pedido = 'paleta' | 'atalhos' | 'ajustes' | 'ideia' | 'levar' | 'sistema' | 'conta' | 'hora' | 'entrar-convite';

const ouvintes = new Set<(p: Pedido) => void>();

export function pedir(p: Pedido): void {
  for (const f of [...ouvintes]) f(p);
}

export function aoPedido(f: (p: Pedido) => void): () => void {
  ouvintes.add(f);
  return () => ouvintes.delete(f);
}

let historiaAtual: string | null = null;
const ouvintesDaHistoria = new Set<() => void>();

/** A tela diz em que história a pessoa está (o `useHistoriaDeAgora`; os testes chamam direto). */
export function definirHistoriaDeAgora(id: string | null): void {
  if (historiaAtual === id) return;
  historiaAtual = id;
  for (const f of [...ouvintesDaHistoria]) f();
}

/** A história da tela aberta (ou `null` na estante e no banco de ideias geral). */
export const historiaDeAgora = (): string | null => historiaAtual;

/** Avisa quando a pessoa entra numa história ou sai dela. */
export function aoMudarHistoriaDeAgora(f: () => void): () => void {
  ouvintesDaHistoria.add(f);
  return () => ouvintesDaHistoria.delete(f);
}

/** O que liga uma história à rede (a `EscritaNoNucleo`). */
export interface LigaHistorias {
  ligarHistoria(id: string): Promise<void>;
  soltarHistoria(): Promise<void>;
}

/**
 * A HISTÓRIA ABERTA FICA LIGADA (X8-2, `docs/writer/PLANO.md` §14.2): a árvore, a folha, o histórico, as ideias e os
 * personagens de uma história dizem qual é, e a sessão no núcleo deixa o espaço dela na rede o tempo todo (o que outro
 * aparelho escreve chega à folha aberta); fora dela, a história volta ao passeio de fundo. Espera um pouco (da árvore para
 * a folha a história sai e volta) e faz uma troca de cada vez; a que falhou é tentada de novo na próxima mudança.
 */
export function ligarAHistoriaDeAgora(alvo: LigaHistorias, espera = 400): () => void {
  let vivo = true;
  let ligada: string | null = null;
  let relogio: ReturnType<typeof setTimeout> | null = null;
  let fila: Promise<void> = Promise.resolve();
  const trocar = () => {
    relogio = null;
    fila = fila.then(async () => {
      const id = historiaAtual;
      if (!vivo || id === ligada) return;
      try {
        await (id ? alvo.ligarHistoria(id) : alvo.soltarHistoria());
        ligada = id;
      } catch {
        // a história ainda não chegou, a sessão fechou: fica para a próxima mudança
      }
    });
  };
  const parar = aoMudarHistoriaDeAgora(() => {
    if (relogio) clearTimeout(relogio);
    relogio = setTimeout(trocar, espera);
  });
  if (historiaAtual) trocar();
  return () => {
    vivo = false;
    parar();
    if (relogio) clearTimeout(relogio);
  };
}

/** A tela diz em que história a pessoa está enquanto ela estiver aberta. */
export function useHistoriaDeAgora(id: string | null | undefined): void {
  useEffect(() => {
    definirHistoriaDeAgora(id ?? null);
    return () => {
      if (historiaAtual === (id ?? null)) definirHistoriaDeAgora(null);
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

// ---------- tentar abrir no núcleo agora ("Esperando a nuvem → Tentar agora") ----------

let tentarAgoraFn: (() => void) | null = null;

export function definirTentarAgora(f: (() => void) | null): void {
  tentarAgoraFn = f;
}

export function tentarNuvemAgora(): void {
  tentarAgoraFn?.();
}

type RecuperarNuvem = (aoAndamento: (a: AndamentoDaRecuperacao) => void) => Promise<ResultadoDaRecuperacao>;
let recuperarNuvemFn: RecuperarNuvem | null = null;
/** As histórias que a última recuperação deixou fora de dia (RA-3/B3): a Estante oferece tentar de novo enquanto houver. */
let faltaramNaRecuperacao = 0;
const ouvintesDaRecuperacao = new Set<(n: number) => void>();

export function definirRecuperarNuvem(f: RecuperarNuvem | null): void {
  recuperarNuvemFn = f;
}

/** FB-0063: onde a recuperação em curso está (`null` = nenhuma rodando). */
let andamentoDaRecuperacao: AndamentoDaRecuperacao | null = null;
const ouvintesDoAndamento = new Set<(a: AndamentoDaRecuperacao | null) => void>();

function mudarAndamento(a: AndamentoDaRecuperacao | null): void {
  andamentoDaRecuperacao = a;
  for (const f of [...ouvintesDoAndamento]) f(a);
}

/** O andamento da recuperação em curso, para a tela mostrar "Recuperando textos… 2 de 5" (`null` = parada). */
export function useAndamentoDaRecuperacao(): AndamentoDaRecuperacao | null {
  const [a, setA] = useState(andamentoDaRecuperacao);
  useEffect(() => {
    setA(andamentoDaRecuperacao);
    ouvintesDoAndamento.add(setA);
    return () => void ouvintesDoAndamento.delete(setA);
  }, []);
  return a;
}

/**
 * RA-6/M3: UMA recuperação por vez nesta página. Os dois botões (a Nuvem e a Estante) chamam aqui; a segunda chamada no meio
 * recebe a mesma promessa (`useRecuperando` desliga os dois). Enquanto ela roda, a tentativa por trás do `App.tsx` pula
 * (`recuperandoNuvem`); no fim, a tentativa roda de novo (`tentarNuvemAgora`), já sem a recuperação.
 */
let recuperacao: Promise<ResultadoDaRecuperacao> | null = null;
const ouvintesDoRecuperando = new Set<(v: boolean) => void>();
const NAO_RECUPEROU: ResultadoDaRecuperacao = { ok: false, estante: false, faltaram: 0 };

function avisarRecuperando(): void {
  for (const f of [...ouvintesDoRecuperando]) f(recuperacao !== null);
}

/** A recuperação está rodando agora? */
export function recuperandoNuvem(): boolean {
  return recuperacao !== null;
}

export function recuperarNuvemAgora(): Promise<ResultadoDaRecuperacao> {
  if (recuperacao) return recuperacao;
  const fn = recuperarNuvemFn;
  mudarAndamento({ feitos: 0, total: 0 });
  recuperacao = (async () => {
    let r = NAO_RECUPEROU;
    try {
      if (fn) r = await fn(mudarAndamento);
    } catch {
      r = NAO_RECUPEROU;
    }
    mudarAndamento(null);
    const antes = faltaramNaRecuperacao;
    if (r.ok) faltaramNaRecuperacao = 0;
    else if (r.faltaram > 0) faltaramNaRecuperacao = r.faltaram;
    if (antes !== faltaramNaRecuperacao) for (const f of [...ouvintesDaRecuperacao]) f(faltaramNaRecuperacao);
    recuperacao = null;
    avisarRecuperando();
    // a sessão que esperava tenta abrir na hora (a tentativa que caiu no meio da recuperação pulou; esta é a dela)
    tentarNuvemAgora();
    return r;
  })();
  avisarRecuperando();
  return recuperacao;
}

/** A recuperação está rodando (para os botões se desligarem). */
export function useRecuperando(): boolean {
  const [v, setV] = useState(recuperacao !== null);
  useEffect(() => {
    setV(recuperacao !== null);
    ouvintesDoRecuperando.add(setV);
    return () => void ouvintesDoRecuperando.delete(setV);
  }, []);
  return v;
}

/** A tentativa por trás que está rodando agora (o `App.tsx` marca): a recuperação espera ela acabar antes de começar. */
let tentativaEmCurso: Promise<void> | null = null;
export function marcarTentativaEmCurso(p: Promise<void> | null): void {
  tentativaEmCurso = p;
}
export async function esperarTentativaEmCurso(): Promise<void> {
  let p: Promise<void> | null;
  while ((p = tentativaEmCurso)) {
    await p.catch(() => undefined);
    if (tentativaEmCurso === p) break;
  }
}

/** Quantas histórias a última recuperação deixou fora de dia (0 = nenhuma). */
export function useFaltaramNaRecuperacao(): number {
  const [n, setN] = useState(faltaramNaRecuperacao);
  useEffect(() => {
    setN(faltaramNaRecuperacao);
    ouvintesDaRecuperacao.add(setN);
    return () => void ouvintesDaRecuperacao.delete(setN);
  }, []);
  return n;
}
