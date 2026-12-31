// SPDX-License-Identifier: MPL-2.0

/**
 * O AO VIVO NO NAVEGADOR (X13-5; `docs/protocolo/transporte/README.md` §4.1): uma `LigacaoAoVivo` por página, dividida por todos os
 * documentos dela. Só existe contra um Servidor Ekfrase que diz ter o fio. No site, a página abre o WebSocket da própria origem; no
 * Ekfrase Desktop, quem abre é o processo principal, que leva os bytes sem ler. Sem um dos dois, tudo segue por consultas curtas.
 */
import type { Identidade } from '@ekfrase/identidade';
import { LigacaoAoVivo, soqueteWeb, type Lembranca, type Soquete } from '@ekfrase/transporte';
import { ponteDoDesktop, type FioPedido, type PonteDoDesktop } from './motor.ts';
import * as ponte from './ponte.ts';

/** O fio que o processo principal do Desktop leva, como soquete. */
function soqueteDoDesktop(abrir: NonNullable<PonteDoDesktop['abrirFio']>, qual: FioPedido = 'conta'): Soquete {
  let aberto = false;
  let codigo: number | null = null;
  let aoAbrir: () => void = () => undefined;
  let aoChegar: (b: Uint8Array) => void = () => undefined;
  let aoFechar: (codigo: number) => void = () => undefined;
  const fio = abrir({
    aoAbrir: () => {
      aberto = true;
      aoAbrir();
    },
    aoChegar: (b) => aoChegar(b),
    aoFechar: (c) => {
      if (codigo !== null) return;
      codigo = c;
      aoFechar(c);
    },
  }, qual);
  return {
    mandar: (b) => {
      if (aberto && codigo === null) fio.mandar(b);
    },
    esperando: () => fio.esperando(),
    aoAbrir: (f) => {
      aoAbrir = f;
      if (aberto) f();
    },
    aoChegar: (f) => (aoChegar = f),
    aoFechar: (f) => {
      aoFechar = f;
      if (codigo !== null) f(codigo);
    },
    fechar: (c) => fio.fechar(c),
  };
}

/** Um dos fios do servidor da rede (X13-8); `null` = este Desktop é de antes dele, e levaria o fio ao servidor da conta. */
export function fioPeloDesktop(qual: FioPedido): (() => Soquete) | null {
  const p = ponteDoDesktop();
  const abrir = p?.servidorDaRede ? p.abrirFio : undefined;
  return abrir ? () => soqueteDoDesktop(abrir, qual) : null;
}

/** Como esta página abre um soquete até o fio do servidor; `null` = não há como. */
export function comoAbrirOFio(): (() => Soquete) | null {
  const pelaCasa = ponteDoDesktop()?.abrirFio;
  if (pelaCasa) return () => soqueteDoDesktop(pelaCasa);
  if (typeof WebSocket !== 'function' || (location.protocol !== 'http:' && location.protocol !== 'https:')) return null;
  const u = new URL('/api/v1/fio', location.href);
  u.protocol = location.protocol === 'https:' ? 'wss:' : 'ws:';
  return () => soqueteWeb(u.href);
}

const ligacoes = new Map<string, LigacaoAoVivo>();

function acordar(): void {
  if (document.visibilityState !== 'hidden') for (const l of ligacoes.values()) l.acordar();
}

const comContaEInternet = (): boolean => {
  const c = ponte.contaAtual();
  return navigator.onLine !== false && !c.carregando && c.conta !== null;
};

/** A ligação ao vivo deste aparelho nesta página, ou `null` (o servidor não tem o fio, ou a página não tem como abri-lo). */
export function ligacaoAoVivo(identidade: Identidade, lembranca: Lembranca): LigacaoAoVivo | null {
  if (!ponte.temOFio()) return null;
  const ja = ligacoes.get(identidade.endereco);
  if (ja) return ja;
  const abrir = comoAbrirOFio();
  if (!abrir) return null;
  if (ligacoes.size === 0) {
    addEventListener('online', acordar);
    document.addEventListener('visibilitychange', acordar);
    ponte.aoMudarConta(acordar);
  }
  const l = new LigacaoAoVivo({
    abrir,
    eu: identidade.endereco,
    chave: { segredo: identidade.segredos.cifrar, publica: identidade.publicas.cifrar },
    lembranca,
    podeTentar: comContaEInternet,
    manterASessao: () => void ponte.pedir('GET', 'conta/eu'),
  });
  ligacoes.set(identidade.endereco, l);
  return l;
}
