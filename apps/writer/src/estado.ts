// SPDX-License-Identifier: MPL-2.0

import { chaves, ponte, type Conta } from '@ekfrase/interface';
import type { EstadoDaRede, PorqueDoTransporte } from '@ekfrase/transporte';
import { ehDaNuvem } from '@ekfrase/transporte/caminhos';
import { ArmazemIndexedDB, ArmazemMemoria, DONO_LOCAL, Escrita, Sincronizador, TransporteHttp, type Armazem, type EstadoSinc, type Mudanca } from '@ekfrase/writer-nucleo';
import {
  ESPERAS_POR_TRAS,
  apagarDaqui,
  conferirParaLimpar,
  copiarNucleoParaV1,
  esquecerOrigens,
  lerOrigens,
  levarDaqui,
  levarMetaEDias,
  levarMetaEDiasDaqui,
  levarParaAConta,
  marcarLevados,
  marcarOrigens,
  migrar,
  passosDoV1,
  porCima,
  proximaEsperaPorTras,
  sobrouAlgoAqui,
  textosDaqui,
  topoDosRegistros,
  trazerDeVolta,
  type ComoFoi,
  type EscritaNoNucleo,
  type LocalDoAparelho,
  type MembrosDaHistoria,
  type OpcoesDeLevar,
  type PassosV1,
  type PresencaNaHistoria,
  type ProgressoDaNuvem,
  type ResultadoDeLevar,
  type TextoDaqui,
} from '@ekfrase/writer-nucleo/nucleo';
export { ESPERAS_POR_TRAS, proximaEsperaPorTras };
import { entrouPorMidia } from '@ekfrase/interface/por-midia.ts';
import { createContext } from 'preact';
import { useContext, useEffect, useRef, useState } from 'preact/hooks';
import { avisarQueLevou, avisarQuePassa, ligarAbas } from './abas.ts';
import { antesDeTrancar, armazemDaCasca, casca, cofreDaCasca, docsDaCasca, naCasca } from './computador/casca.ts';
import { registrarDiagnostico } from './diagnostico.ts';
import {
  apagarSemConta,
  arbitroDaPonte,
  formatoDeAntesLimpo,
  ligarDaConta,
  ligarSemConta,
  LocalNoNavegador,
  marcarFormatoDeAntesLimpo,
  marcarQuePassou,
  marcarQuePassouSemConta,
  passouSemConta,
  portaDaConta,
  portaSemConta,
  quandoPassou,
  recuperarContaDeRevogado,
  usarNaCasca,
  type AndamentoDaRecuperacao,
  type ResultadoDaRecuperacao,
} from './nucleo.ts';
import { historiaDeAgora, ligarAHistoriaDeAgora } from './pedidos.ts';
import { mudarPrefs } from './prefs.ts';
import { recuperarRascunhos } from './rascunho.ts';

/**
 * A SESSÃO: onde os textos de quem está escrevendo agora moram (o dono: a conta, ou `local` sem conta), as operações e a
 * nuvem. Um dono por vez: trocar de conta fecha uma sessão e abre outra; os textos de contas diferentes nunca se misturam
 * no aparelho.
 *
 * **Dois formatos (X8-2, `docs/writer/PLANO.md` §14.5):** o de antes (`v1`: os registros do `Armazem`, a nuvem `escrita/*`)
 * e o núcleo (`nucleo`: os documentos cifrados do `@ekfrase/sincronia`, a nuvem `docs/*`). As telas usam só `escrita` (as
 * mesmas operações nos dois), `aoMudar` e `sinc`; a folha e o histórico olham `nucleo`. A porta (`nucleo.ts`) diz qual: no
 * site, com conta, o núcleo quando a conta grava documentos (ou este navegador já passou); sem conta, quando a ponte diz que
 * o núcleo está aberto a todos. **Na casca do computador e no Writer OS (X8-3, §14.8)**, a mesma porta e a mesma passagem,
 * com os documentos no `docs-<pessoa>.db` da pasta e as marcas no cofre dela (`usarNaCasca`); trancar, fechar a janela e
 * Desligar esperam o `descarregar()` do núcleo (ele junta as mudanças por 300 ms antes de gravar), e o espelho `.md` passa a
 * ser lido do núcleo pelo processo principal (`casca.docs.espelhar`). A casca de antes da 0.3.0 (sem `docs`) fica no de antes.
 */
export type Operacoes = Omit<Escrita, 'armazem'>;

// na casca: os documentos e as marcas do núcleo são da pasta (o SQLite e o cofre dela)
if (cofreDaCasca && docsDaCasca) usarNaCasca(cofreDaCasca, docsDaCasca);
/** O núcleo pode abrir aqui: no site, sempre; na casca, se ela tem os documentos (0.2.11 em diante). */
const nucleoPossivel = !naCasca || docsDaCasca !== null;

/** A nuvem como o indicador a vê: o `Sincronizador` de antes, ou o do núcleo traduzido. */
export interface NuvemDaSessao {
  readonly estado: EstadoSinc;
  readonly progresso?: ProgressoDaNuvem;
  /** O servidor da rede, ao lado da nuvem (X13-8; só no Desktop): `ao-vivo` = em dia por ele também. */
  readonly rede?: PorqueDoTransporte | null;
  aoMudar(f: (e: EstadoSinc) => void): () => void;
  sincronizar(): Promise<unknown>;
  desligar(): void;
}

export interface Sessao {
  dono: string;
  conta: Conta | null;
  modo: 'v1' | 'nucleo';
  escrita: Operacoes;
  /** Só no núcleo: a folha (o texto no Yjs), o histórico pelas versões, o Sair que confere. */
  nucleo: EscritaNoNucleo | null;
  /** Só no formato de antes. */
  armazem: Armazem | null;
  sinc: NuvemDaSessao;
  /** O que mudou (aqui, em outra aba ou vindo da nuvem): as telas leem de novo. */
  aoMudar(f: (m: Mudanca) => void): () => void;
  /** O navegador não deixou gravar (IndexedDB bloqueado): os textos somem ao fechar a página. */
  soMemoria: boolean;
  /**
   * A passagem ao núcleo ficou para depois (outro aparelho no meio dela, sem rede, caiu): o app tenta de novo
   * (`App.tsx`), e enquanto isso escreve no formato de antes (a fila espera a passagem).
   */
  passagemPendente: boolean;
  /**
   * FB-0050/0052: a ponte diz que a conta já está no formato novo, mas a sessão abriu no de antes (as chaves ainda não
   * estavam aqui, ou a estante não chegou). O de antes não envia (a ponte responderia `migrou`); o app abre de novo no
   * núcleo assim que der (`App.tsx`), e o que se escrever aqui entra no núcleo pelo "por cima".
   */
  contaNoNucleo: boolean;
  /** Motivo da espera (ex.: `aparelho-revogado`) quando a sessão abriu em fallback. */
  motivoEspera: string | null;
  /**
   * O que tem de terminar antes de o armazém fechar (a folha aberta grava o que falta). Quem
   * registra devolve uma promessa; `fecharSessao` espera todas.
   */
  antesDeFechar: Set<() => Promise<void>>;
  /** Gravações que já começaram (a folha saindo da tela) e que o armazém tem de esperar antes de fechar. */
  emCurso: Set<Promise<void>>;
  /** Guardar AGORA, de forma síncrona, o que não foi gravado (a página vai recarregar). */
  guardarJa: Set<() => void>;
  /** A sessão começou a fechar: nada novo deve começar no armazém. */
  fechando: boolean;
  /** Desliga o aviso entre abas (e o que mais a sessão ligou). */
  pararAbas: () => void;
  /**
   * RA-6/S1: a sessão do núcleo preparada por trás só começa o "por cima" quando entra no lugar da antiga (`trocarSessao`),
   * depois de a antiga fechar: o que a antiga escreveu até o fim entra antes de a pessoa mexer na nova.
   */
  ativar?: () => Promise<void>;
}

/** Como a sessão avisa a tela enquanto abre (a passagem ao núcleo). */
export interface AoAbrir {
  /** A passagem ao núcleo começou ou andou (1 a 7): a tela "Passando os seus textos para o formato novo". */
  readonly aoPasso?: (passo: number) => void;
  /** A conta já passou noutro aparelho e a estante está vindo da nuvem (a tela "Abrindo os seus textos"). */
  readonly aoBaixar?: () => void;
  /** Fração monotônica de 0 a 1 (chaves 0–0,2; estante/migração 0,2–0,9; abrir 0,9–1). */
  readonly aoAndamento?: (fracao: number) => void;
  /** Cancelar: abre os textos já guardados neste aparelho sem esperar a nuvem. */
  readonly sinal?: AbortSignal;
}

async function abrirArmazem(dono: string): Promise<{ armazem: Armazem; soMemoria: boolean }> {
  // no computador, o banco cifrado do processo principal (a página não toca nele)
  if (naCasca) return { armazem: await armazemDaCasca(dono), soMemoria: false };
  try {
    return { armazem: await ArmazemIndexedDB.abrir({ dono }), soMemoria: false };
  } catch {
    return { armazem: new ArmazemMemoria({ dono }), soMemoria: true };
  }
}

function base(dono: string, conta: Conta | null): Pick<Sessao, 'dono' | 'conta' | 'antesDeFechar' | 'emCurso' | 'guardarJa' | 'fechando' | 'pararAbas'> {
  return { dono, conta, antesDeFechar: new Set(), emCurso: new Set(), guardarJa: new Set(), fechando: false, pararAbas: () => undefined };
}

/** Outra aba levou os textos (ou vai passar ao núcleo): esta guarda o que falta e abre de novo. */
function recarregar(s: Sessao): void {
  for (const f of [...s.guardarJa]) f();
  location.reload();
}

export async function abrirSessao(conta: Conta | null, o: AoAbrir = {}): Promise<Sessao> {
  const dono = conta ? String(conta.id) : DONO_LOCAL;
  const t0 = Date.now();
  let maior = 0;
  const progredir = (f: number) => {
    const clamped = Math.max(0, Math.min(1, f));
    if (clamped > maior) {
      maior = clamped;
      o.aoAndamento?.(clamped);
    }
  };
  let pendente = false;
  let motivoEspera: string | null = null;
  if (nucleoPossivel && !o.sinal?.aborted) {
    const n = await abrirNoNucleo(conta, dono, { ...o, aoAndamento: progredir }, false).catch(() => null);
    if (n && 'sessao' in n) {
      progredir(1);
      if (conta) registrarDiagnostico({ passo: 'abrirSessao', resultado: 'nucleo', ms: Date.now() - t0, ...(n.sessao.nucleo ? { nucleo: n.sessao.nucleo.diagnostico() } : {}) });
      return n.sessao;
    }
    pendente = n?.pendente === true;
    motivoEspera = n?.motivo ?? null;
  }
  if (o.sinal?.aborted) {
    progredir(1);
    const contaNoNucleo = conta !== null && nucleoPossivel;
    if (conta) registrarDiagnostico({ passo: 'abrirSessao', resultado: 'v1', motivo: 'cancelado', ms: Date.now() - t0 });
    return abrirNoFormatoDeAntes(conta, dono, true, contaNoNucleo, 'cancelado');
  }
  // a conta que já passou (noutro aparelho) não envia mais pelo formato de antes: a ponte responderia `migrou`
  const contaNoNucleo = conta !== null && nucleoPossivel && (await arbitroDaPonte().ver().catch(() => null))?.estado === 'nucleo';
  progredir(1);
  if (conta) registrarDiagnostico({ passo: 'abrirSessao', resultado: 'v1', motivo: contaNoNucleo ? 'conta-no-nucleo' : 'porta-ou-pendente', ms: Date.now() - t0 });
  return abrirNoFormatoDeAntes(conta, dono, pendente || contaNoNucleo, contaNoNucleo, motivoEspera);
}

export type ResultadoPorTras =
  | { readonly sessao: Sessao; readonly motivo: null }
  | { readonly sessao: null; readonly motivo: string };

/**
 * Tenta abrir a sessão da conta no núcleo **por trás**, sem desmontar a tela em uso nem voltar à tela de carregar.
 */
export async function prepararNoNucleoPorTras(conta: Conta, sinal?: AbortSignal): Promise<ResultadoPorTras> {
  if (!nucleoPossivel) return { sessao: null, motivo: 'sem-suporte' };
  if (sinal?.aborted) return { sessao: null, motivo: 'cancelado' };
  const t0 = Date.now();
  const dono = String(conta.id);
  const n = await abrirNoNucleo(conta, dono, sinal ? { sinal } : {}, true).catch(() => null);
  if (sinal?.aborted) {
    if (n && 'sessao' in n) await fecharSessao(n.sessao).catch(() => undefined);
    registrarDiagnostico({ passo: 'porTras', resultado: 'cancelado', motivo: 'cancelado', ms: Date.now() - t0 });
    return { sessao: null, motivo: 'cancelado' };
  }
  if (n && 'sessao' in n) {
    registrarDiagnostico({ passo: 'porTras', resultado: 'ok', ms: Date.now() - t0, ...(n.sessao.nucleo ? { nucleo: n.sessao.nucleo.diagnostico() } : {}) });
    return { sessao: n.sessao, motivo: null };
  }
  const motivo = n?.motivo ?? 'erro';
  registrarDiagnostico({ passo: 'porTras', resultado: 'falha', motivo, ms: Date.now() - t0 });
  return { sessao: null, motivo };
}

/** O servidor guarda o formato de antes do Writer (`escrita/mudancas`)? A ponte sim; o Servidor Ekfrase nasceu sem ele. */
const temOFormatoDeAntes = (): boolean => ponte.oferece('escrita/mudancas');

async function abrirNoFormatoDeAntes(conta: Conta | null, dono: string, passagemPendente: boolean, contaNoNucleo = false, motivoEspera: string | null = null): Promise<Sessao> {
  const { armazem, soMemoria } = await abrirArmazem(dono);
  const sinc = new Sincronizador({ armazem, transporte: conta && !contaNoNucleo && temOFormatoDeAntes() ? new TransporteHttp() : null });
  const s: Sessao = {
    ...base(dono, conta),
    modo: 'v1',
    armazem,
    escrita: new Escrita(armazem),
    nucleo: null,
    sinc,
    aoMudar: (f) => armazem.aoMudar(f),
    soMemoria,
    passagemPendente,
    contaNoNucleo,
    motivoEspera,
  };
  // outra aba levou os textos escritos sem conta para uma conta (ou vai passar ao núcleo): esta guarda e abre de novo
  s.pararAbas = ligarAbas(dono, armazem, () => recarregar(s));
  // o que sobrou de uma aba fechada às pressas entra antes de qualquer tela abrir
  await recuperarRascunhos(s).catch(() => 0);
  // no computador: fechar a janela ou os textos espera a folha gravar o que falta
  if (naCasca) {
    const gravarAntes = async () => {
      for (const f of [...s.guardarJa]) f();
      await Promise.allSettled([...[...s.antesDeFechar].map((f) => f()), ...s.emCurso]);
    };
    antesDeTrancar.add(gravarAntes);
    const pararSair = conta ? ponte.aoPedirSair(() => guardarCopiaLocalAoSair(s)) : () => undefined;
    const parar = s.pararAbas;
    s.pararAbas = () => {
      antesDeTrancar.delete(gravarAntes);
      pararSair();
      parar();
    };
  }
  sinc.ligar();
  return s;
}

// ---------- o núcleo ----------

type NoNucleo = { sessao: Sessao } | { pendente: boolean; motivo: string };

/**
 * A porta e a passagem (§14.5 e §14.6). `null` = fica o formato de antes (a porta fechada); `pendente` = a porta abriu, mas
 * a passagem ficou para depois.
 */
async function abrirNoNucleo(conta: Conta | null, dono: string, o: AoAbrir, porTras: boolean): Promise<NoNucleo | null> {
  if (o.sinal?.aborted) return { pendente: true, motivo: 'cancelado' };
  let fChaves = 0.02;
  o.aoAndamento?.(fChaves);
  const relogioChaves =
    !porTras && o.aoAndamento
      ? setInterval(() => {
          if (o.sinal?.aborted) return;
          fChaves = Math.min(0.18, fChaves + 0.02);
          o.aoAndamento?.(fChaves);
        }, 400)
      : null;
  let porta: unknown;
  try {
    porta = conta ? await portaDaConta(conta.id, o.sinal) : await portaSemConta(o.sinal);
  } finally {
    if (relogioChaves) clearInterval(relogioChaves);
  }
  if (o.sinal?.aborted) return { pendente: true, motivo: 'cancelado' };
  if (!porta) {
    // FB-0067: a conta aberta sem as chaves dela NESTE aparelho (o app instalado no iPhone leva só a sessão do Safari) não é
    // a porta fechada: a nuvem espera a senha, e a Estante e o painel da nuvem a pedem ali mesmo (`ChavesDaNuvem`)
    const motivo = conta && !chaves.aparelhoParaDocumentos() ? 'sem-chaves' : 'porta-fechada';
    if (conta) registrarDiagnostico({ passo: porTras ? 'porTras:porta' : 'abrir:porta', resultado: 'fechada', motivo });
    return conta ? { pendente: false, motivo } : null;
  }
  o.aoAndamento?.(0.2);

  const local = new LocalNoNavegador(dono);
  const w = conta ? await ligarDaConta(dono, local) : await ligarSemConta(dono, local);
  if (o.sinal?.aborted) {
    await w.fechar().catch(() => undefined);
    return { pendente: true, motivo: 'cancelado' };
  }
  if (!w.pronta) {
    const tPassar = Date.now();
    const opPassar: AoAbrir = {
      ...o,
      ...(o.aoAndamento ? { aoAndamento: (f: number) => o.aoAndamento!(0.2 + f * 0.7) } : {}),
    };
    const r = await comTrava(`ekfrase-writer-passagem:${w.pessoa}`, () => passar(w, conta, dono, local, opPassar, porTras));
    registrarDiagnostico({
      passo: porTras ? 'porTras:passar' : 'abrir:passar',
      resultado: r.estado,
      motivo: r.motivo,
      ms: Date.now() - tPassar,
      nucleo: w.diagnostico(),
    });
    if (r.estado !== 'pronta') {
      await w.fechar().catch(() => undefined);
      return { pendente: r.estado === 'depois', motivo: r.motivo };
    }
  }
  if (o.sinal?.aborted) {
    await w.fechar().catch(() => undefined);
    return { pendente: true, motivo: 'cancelado' };
  }
  o.aoAndamento?.(0.9);
  if (conta) marcarQuePassou(w.pessoa);
  else marcarQuePassouSemConta();
  return { sessao: await sessaoDoNucleo(w, conta, dono, local, porTras) };
}

/** Uma coisa por vez entre as abas deste navegador (as duas abas do mesmo aparelho nunca passam juntas). */
async function comTrava<T>(nome: string, f: () => Promise<T>): Promise<T> {
  const locks = (navigator as Navigator & { locks?: LockManager }).locks;
  if (!locks?.request) return f();
  return locks.request(nome, f) as Promise<T>;
}

/**
 * A PASSAGEM (§14.6): o Writer de antes sobe e baixa o que tem, a ponte deixa um aparelho só, os documentos são montados e
 * conferidos. `pronta` = a conta (ou o sem conta) já está no núcleo; `depois` = tentar de novo (outro aparelho no meio, sem
 * rede, caiu); `nunca` = a conferência achou diferença (nada passou; nesta visita fica o formato de antes).
 */
async function passar(
  w: EscritaNoNucleo,
  conta: Conta | null,
  dono: string,
  local: LocalDoAparelho,
  o: AoAbrir,
  porTras: boolean,
): Promise<{ estado: 'pronta' | 'depois' | 'nunca'; motivo: string }> {
  // outra aba já passou enquanto esta esperava a trava
  if (w.pronta) return { estado: 'pronta', motivo: 'pronta' };
  if (o.sinal?.aborted) return { estado: 'depois', motivo: 'cancelado' };
  // as abas deste dono no formato de antes guardam o que falta e recarregam (abrem no núcleo depois)
  if (!porTras) avisarQuePassa(dono);
  const { armazem } = await abrirArmazem(dono);
  // num servidor que nunca teve o formato de antes, a passagem leva só o que há neste aparelho
  const sinc = conta && temOFormatoDeAntes() ? new Sincronizador({ armazem, transporte: new TransporteHttp() }) : null;
  const v1: PassosV1 = sinc ? passosDoV1(armazem, sinc) : { armazem, sincronizar: async () => true, puxar: async () => true };
  try {
    const r = await migrar({
      escrita: w,
      v1,
      arbitro: conta ? arbitroDaPonte() : null,
      local,
      ...(o.aoPasso ? { aoPasso: o.aoPasso } : {}),
      ...(o.aoBaixar ? { aoBaixar: o.aoBaixar } : {}),
      ...(o.aoAndamento ? { aoAndamento: o.aoAndamento } : {}),
      ...(o.sinal ? { sinal: o.sinal } : {}),
    });
    if (r.resultado === 'migrou' || r.resultado === 'ja-migrou') {
      if (porTras && r.resultado === 'migrou') avisarQuePassa(dono);
      return { estado: 'pronta', motivo: r.resultado };
    }
    if (r.resultado === 'conferencia') {
      console.warn('[ekfrase-writer] a passagem ao núcleo não conferiu:', r.diferencas);
      return { estado: 'nunca', motivo: 'conferencia' };
    }
    if (r.resultado === 'sem-rede') return { estado: 'depois', motivo: r.motivo ?? 'sem-rede' };
    if (r.resultado === 'caiu') return { estado: 'depois', motivo: r.motivo };
    return { estado: 'depois', motivo: r.resultado };
  } finally {
    sinc?.desligar();
    armazem.fechar();
  }
}

const MINUTO = 60_000;

/**
 * O "POR CIMA" (§14.6, a regra 4): o que este aparelho tem do formato de antes e não subiu (a fila, as versões das cenas,
 * a meta e os dias) entra no núcleo, uma vez por aparelho, SÓ DEPOIS de baixar tudo. Roda por trás (a tela já abriu): a
 * cena mexida aqui e lá vira cópia de conflito; nada se perde. Sem rede, tenta de novo a cada 5 minutos.
 *
 * RA-6/S1: roda também quando este aparelho já pôs por cima (a segunda passada do `porCima`, sem rede): o que o Writer de
 * antes escreveu depois (a sessão antiga, outra aba) entra a cada vez que a sessão do núcleo abre, até a limpeza dos 30
 * dias. `primeira` = a primeira tentativa acabou (o `ativar` espera por ela quando é só a segunda passada).
 */
function porCimaPorTras(w: EscritaNoNucleo, dono: string, local: LocalDoAparelho, comConta: boolean): { parar: () => void; primeira: Promise<void> } {
  let vivo = true;
  let relogio: ReturnType<typeof setTimeout> | null = null;
  const limpar = () => {
    if (vivo) void limparSeVenceu(w, dono, comConta).catch(() => undefined);
  };
  const tentar = async () => {
    relogio = null;
    if (!vivo || formatoDeAntesLimpo(dono)) return;
    let armazem: Armazem | null = null;
    let feito = false;
    try {
      armazem = (await abrirArmazem(dono)).armazem;
      // um navegador que nunca usou o formato de antes não tem o que pôr: só marca
      const nada = !w.pos && (await armazem.pendentesComBase()).length === 0 && (await armazem.listar('cenas', { apagados: true })).length === 0;
      if (nada) {
        await levarMetaEDias(armazem, local);
        await marcarLevados(local, []);
        w.marcarPorCima();
        feito = true;
      } else {
        const r = await porCima({ escrita: w, v1: armazem, local, porMidia: comConta && entrouPorMidia() });
        feito = r.feito || r.motivo === 'ja';
      }
    } catch {
      // a sessão fechou no meio, ou o armazém: tenta de novo depois
    } finally {
      armazem?.fechar();
    }
    if (feito) return limpar();
    if (vivo) relogio = setTimeout(() => void tentar(), 5 * MINUTO);
  };
  const primeira = tentar();
  return {
    parar: () => {
      vivo = false;
      if (relogio) clearTimeout(relogio);
    },
    primeira,
  };
}

/** Quantos dias o formato de antes fica neste aparelho depois de ele passar ao núcleo (§14.9). */
export const DIAS_ATE_LIMPAR = 30;
const DIA = 24 * 60 * MINUTO;

/** Apaga o banco do formato de antes de um dono: no site, o IndexedDB; na casca, o `textos-<dono>.db` da pasta. */
async function apagarFormatoDeAntes(dono: string): Promise<void> {
  if (naCasca) {
    if (!casca?.armazem.apagar) throw new Error('sem-apagar');
    await casca.armazem.apagar(dono);
    return;
  }
  await Promise.race([ArmazemIndexedDB.apagarBanco(dono), new Promise<never>((_, nao) => setTimeout(() => nao(new Error('demorou')), 10_000))]);
}

/**
 * A LIMPEZA DOS 30 DIAS (§14.9): o formato de antes deste dono (os registros, as `versoes_cena`, a fila) sai deste aparelho
 * 30 dias depois de ESTE aparelho passar ao núcleo, só depois do "por cima" daqui (`w.pos`) e só se a conferência passar de
 * novo (`conferirParaLimpar`: nada do formato de antes deixou de estar no núcleo). Não passou = fica, e tenta de novo na
 * próxima vez que a sessão abrir. A meta do dia e os dias já foram ao cantinho no "por cima"; os rascunhos de emergência
 * saem sozinhos (a validade do `rascunho.ts`).
 */
async function limparSeVenceu(w: EscritaNoNucleo, dono: string, comConta: boolean, agora = Date.now()): Promise<boolean> {
  if (formatoDeAntesLimpo(dono) || !w.pos) return false;
  const quando = quandoPassou(comConta ? w.pessoa : null);
  if (quando === null || agora - quando < DIAS_ATE_LIMPAR * DIA) return false;
  const { armazem, soMemoria } = await abrirArmazem(dono);
  let pode = false;
  try {
    if (soMemoria) return false;
    const d = await armazem.despejar();
    const dif = d.registros.length > 0 || d.versoes.length > 0 ? await conferirParaLimpar(w, d) : [];
    if (dif.length) console.warn('[ekfrase-writer] o formato de antes fica neste aparelho: a conferência achou diferença', dif);
    pode = dif.length === 0;
  } finally {
    armazem.fechar();
  }
  if (!pode) return false;
  await apagarFormatoDeAntes(dono);
  marcarFormatoDeAntesLimpo(dono);
  return true;
}

/** O estado da rede do núcleo, no formato do indicador da nuvem (`Nuvem.tsx`). */
function estadoDoNucleo(e: EstadoDaRede | null, p: ProgressoDaNuvem | undefined, comConta: boolean): EstadoSinc {
  const vazio = { pendentes: p?.pendentes ?? 0, recusados: 0, erro: null, ultimaVez: p?.ultimaVez ?? null, proximaTentativa: null, copias: 0 };
  if (!comConta) return { ...vazio, situacao: 'sem-conta' };
  // as outras abas recebem pelo canal (só a líder fala com a ponte)
  if (e && !e.lider) return { ...vazio, situacao: 'em-dia' };
  const c = e?.caminhos.find((x) => ehDaNuvem(x.id));
  if (!c) return { ...vazio, situacao: 'enviando' };
  if (c.capacidade.disponivel) {
    // RA-1/M3: a mudança grande que a nuvem recusou fica só aqui; o resto sobe, mas a Nuvem não diz "tudo na nuvem"
    if (p && p.naoSubiram > 0) return { ...vazio, situacao: 'erro', erro: 'grande-nao-subiu' };
    const ativo = Boolean(p && (p.enviando > 0 || p.recebendo > 0 || p.passeando || p.pendentes > 0));
    return { ...vazio, situacao: ativo ? 'enviando' : 'em-dia', ultimaVez: p?.ultimaVez ?? Date.now() };
  }
  if (c.capacidade.porque === 'sem-internet') return { ...vazio, situacao: 'sem-rede' };
  if (c.capacidade.porque === 'sem-conta') return { ...vazio, situacao: 'sem-conta' };
  return { ...vazio, situacao: 'erro', erro: c.capacidade.porque };
}

function nuvemDoNucleo(w: EscritaNoNucleo, comConta: boolean): NuvemDaSessao {
  return {
    get estado() {
      return estadoDoNucleo(w.estadoDaRede(), w.progressoDaNuvem(), comConta);
    },
    get progresso() {
      return w.progressoDaNuvem();
    },
    get rede() {
      return comConta ? w.servidorDaRede() : null;
    },
    aoMudar: (f) => {
      const p1 = w.aoMudarRede((e) => f(estadoDoNucleo(e, w.progressoDaNuvem(), comConta)));
      const p2 = w.aoMudarProgresso((pr) => f(estadoDoNucleo(w.estadoDaRede(), pr, comConta)));
      return () => {
        p1();
        p2();
      };
    },
    sincronizar: () => w.passear(),
    desligar: () => undefined,
  };
}

/** Recuperação explícita pelo dono quando a estante na nuvem veio de aparelhos revogados (FB-0058). */
export async function recuperarDeRevogado(conta: Conta, aoAndamento?: (a: AndamentoDaRecuperacao) => void): Promise<ResultadoDaRecuperacao> {
  if (!nucleoPossivel) return { ok: false, estante: false, faltaram: 0 };
  // RA-6/M3: a mesma trava da passagem, pela pessoa: nenhuma outra aba passa nem recupera ao mesmo tempo
  const pessoa = chaves.aparelhoParaDocumentos()?.pessoa;
  const rodar = () => recuperarContaDeRevogado(String(conta.id), new LocalNoNavegador(String(conta.id)), aoAndamento);
  return pessoa ? comTrava(`ekfrase-writer-passagem:${pessoa}`, rodar) : rodar();
}

/** Os rascunhos guardados antes de a aba recarregar no núcleo entram aqui, como no formato de antes. */
async function sessaoDoNucleo(w: EscritaNoNucleo, conta: Conta | null, dono: string, local: LocalDoAparelho, porTras = false): Promise<Sessao> {
  const s: Sessao = {
    ...base(dono, conta),
    modo: 'nucleo',
    armazem: null,
    escrita: w,
    nucleo: w,
    sinc: nuvemDoNucleo(w, conta !== null),
    aoMudar: (f) => w.aoMudar(f),
    soMemoria: false,
    passagemPendente: false,
    contaNoNucleo: false,
    motivoEspera: null,
  };
  const pararAbas = ligarAbas(dono, null, () => recarregar(s));
  // preparada por trás: o "por cima" espera a troca (`trocarSessao`), com a sessão antiga já fechada
  let pararPorCima = (): void => undefined;
  let ativada = false;
  const ativar = async (): Promise<void> => {
    if (ativada || s.fechando) return;
    ativada = true;
    const p = porCimaPorTras(w, dono, local, conta !== null);
    pararPorCima = p.parar;
    // a segunda passada é só no aparelho (rápida): a nova sessão aparece já com o que a antiga escreveu
    if (w.pos) await p.primeira;
  };
  if (porTras) s.ativar = ativar;
  else void ativar();
  const pararHistoria = ligarAHistoriaDeAgora(w);
  // ao voltar para a aba/janela com uma história aberta, renova a lista assinada de membros e escopos
  const aoVisivel = () => {
    if (document.visibilityState !== 'visible') return;
    const hid = historiaDeAgora();
    if (hid) void w.atualizarMembros(hid).catch(() => undefined);
  };
  document.addEventListener('visibilitychange', aoVisivel);
  // §14.5: no site, antes de a conta sair, a folha grava e a nuvem tem de ter tudo; no computador e no Writer OS,
  // sair mantém uma cópia local dos textos da conta em `DONO_LOCAL` no cofre e ativa o modo sem conta (local-first, FB-0062).
  const pararSair = conta ? ponte.aoPedirSair(() => (naCasca ? guardarCopiaLocalAoSair(s) : conferirAntesDeSair(s))) : () => undefined;
  const pararCasca = naCasca ? ligarNaCasca(s, w, dono) : () => undefined;
  s.pararAbas = () => {
    document.removeEventListener('visibilitychange', aoVisivel);
    pararAbas();
    pararPorCima();
    pararHistoria();
    pararSair();
    pararCasca();
  };
  await recuperarRascunhos(s).catch(() => 0);
  return s;
}

/**
 * NA CASCA E NO WRITER OS (§14.8): trancar os textos, fechar a janela e Desligar esperam a folha gravar E o núcleo
 * descarregar (ele junta as mudanças por 300 ms antes de gravar; trancar antes disso fecha o banco da pasta e o que acabou de
 * mudar se perde). E o espelho `.md` deste dono passa a ser lido do núcleo pelo processo principal.
 */
function ligarNaCasca(s: Sessao, w: EscritaNoNucleo, dono: string): () => void {
  const gravarAntes = async () => {
    for (const f of [...s.guardarJa]) f();
    await Promise.allSettled([...[...s.antesDeFechar].map((f) => f()), ...s.emCurso]);
    await w.descarregar().catch(() => undefined);
  };
  antesDeTrancar.add(gravarAntes);
  void casca?.docs?.espelhar?.(w.pessoa, dono, w.estante.id).catch(() => undefined);
  return () => void antesDeTrancar.delete(gravarAntes);
}

/** O Sair confere (§14.5): é preenchido pela tela (`App.tsx`), que pergunta à pessoa quando falta algo. */
export const perguntaDoSair: { faltam: ((historias: number) => Promise<boolean>) | null } = { faltam: null };

async function conferirAntesDeSair(s: Sessao): Promise<boolean> {
  const w = s.nucleo;
  if (!w || s.fechando) return true;
  for (const f of [...s.guardarJa]) f();
  await Promise.allSettled([...[...s.antesDeFechar].map((f) => f()), ...s.emCurso]);
  await w.descarregar().catch(() => undefined);
  const r = await w.sincronizarTudo({ sentidos: ['subir'], espera: 15_000 }).catch(() => null);
  const faltam = !r ? -1 : r.historias.length + (r.estante ? 0 : 1);
  if (faltam === 0) return true;
  return perguntaDoSair.faltam ? perguntaDoSair.faltam(Math.max(1, faltam)) : false;
}

async function garantirNucleoLocalPronto(w: EscritaNoNucleo, local: LocalDoAparelho): Promise<void> {
  if (w.pronta) return;
  const v1: PassosV1 = { armazem: new ArmazemMemoria({ dono: DONO_LOCAL }), sincronizar: async () => true, puxar: async () => true };
  await migrar({ escrita: w, v1, arbitro: null, local }).catch(() => undefined);
}

/**
 * Casca e Writer OS (FB-0062): ao sair da conta, salva uma cópia dos textos abertos em `DONO_LOCAL` (cifrados na
 * mesma pasta) e ativa `semConta` para que os textos continuem acessíveis no aparelho mesmo deslogado. Só o que é da
 * pessoa (RA-3/M3): as histórias compartilhadas por outras pessoas ficam só no armazém da conta, na mesma pasta, e voltam
 * ao entrar. Cada história e ideia solta copiada lembra a conta de onde veio (`origem.ts`): só ela a leva de volta.
 */
async function guardarCopiaLocalAoSair(s: Sessao): Promise<boolean> {
  if (!s.conta || s.fechando) return true;
  try {
    for (const f of [...s.guardarJa]) f();
    await Promise.allSettled([...[...s.antesDeFechar].map((f) => f()), ...s.emCurso]);
    if (s.nucleo) await s.nucleo.descarregar().catch(() => undefined);
    await comOsLocais(async (de) => {
      const cantinho = 'nucleo' in de ? de.local : new LocalNoNavegador(DONO_LOCAL);
      const marcar = (topo: readonly string[]) => marcarOrigens(cantinho, topo, s.dono);
      if (s.nucleo) {
        if ('nucleo' in de) {
          await garantirNucleoLocalPronto(de.nucleo, de.local);
          await levarParaAConta(s.nucleo, de.nucleo, { de: new LocalNoNavegador(s.dono), para: de.local }, undefined, { aoLevar: marcar });
        } else {
          await copiarNucleoParaV1(s.nucleo, de.v1, new LocalNoNavegador(s.dono), marcar);
        }
      } else if (s.armazem) {
        if ('nucleo' in de) {
          await garantirNucleoLocalPronto(de.nucleo, de.local);
          await levarParaAConta(s.armazem, de.nucleo, { de: s.armazem, para: de.local }, undefined, { aoLevar: marcar });
        } else {
          const d = await s.armazem.despejar();
          const registros = d.registros.filter((r) => !r.apagado);
          await de.v1.receber({ ...d, registros });
          await marcar(topoDosRegistros(registros));
        }
      }
    });
    mudarPrefs({ semConta: true });
  } catch {
    // falha na cópia nunca impede sair da conta
  }
  return true;
}

/**
 * Fecha a sessão (trocou de conta, saiu, a sessão do servidor acabou): primeiro a folha aberta grava
 * o que falta, depois o armazém fecha. Fechar antes perdia a última pausa da digitação.
 */
export async function fecharSessao(s: Sessao): Promise<void> {
  if (s.fechando) return;
  s.fechando = true;
  s.sinc.desligar();
  s.pararAbas();
  // (a folha some da tela ANTES deste fechar: a gravação dela já está em `emCurso`)
  await Promise.allSettled([...[...s.antesDeFechar].map((f) => f()), ...s.emCurso]);
  s.armazem?.fechar();
  await s.nucleo?.fechar().catch(() => undefined);
}

/**
 * RA-6/S1: a sessão do núcleo preparada por trás entra no lugar da antiga (do formato de antes). Primeiro a antiga fecha (a
 * folha e o que estava gravando terminam), depois a nova faz o "por cima" do que a antiga escreveu desde a passagem, e só
 * então `mostrar` a põe na tela. A espera tem teto (10 s): o "por cima" segue por trás se demorar.
 */
export async function trocarSessao(antiga: Sessao | null, nova: Sessao, mostrar: (s: Sessao) => void): Promise<void> {
  if (antiga) await fecharSessao(antiga).catch(() => undefined);
  if (nova.ativar) {
    let relogio: ReturnType<typeof setTimeout> | null = null;
    await Promise.race([nova.ativar().catch(() => undefined), new Promise<void>((r) => (relogio = setTimeout(r, 10_000)))]);
    if (relogio) clearTimeout(relogio);
  }
  mostrar(nova);
}

// ---------- os textos escritos sem conta ----------

/** O armazém de quem escreve sem conta (no computador, o banco cifrado da pasta). */
const abrirLocal = (): Promise<Armazem> => (naCasca ? armazemDaCasca(DONO_LOCAL) : ArmazemIndexedDB.abrir({ dono: DONO_LOCAL }));

/** Os textos de sem conta: no formato de antes, ou no núcleo de sem conta (o que este navegador usou). */
async function comOsLocais<T>(f: (de: LugarDaqui) => Promise<T>): Promise<T> {
  if (nucleoPossivel && passouSemConta()) {
    const local = new LocalNoNavegador(DONO_LOCAL);
    const w = await ligarSemConta(DONO_LOCAL, local);
    try {
      return await f({ nucleo: w, local });
    } finally {
      await w.fechar().catch(() => undefined);
    }
  }
  const a = await abrirLocal();
  try {
    return await f({ v1: a });
  } finally {
    a.fechar();
  }
}

/** O cantinho de sem conta (onde mora a origem das cópias, RA-3/M3). */
const cantinhoDe = (de: LugarDaqui): LocalNoNavegador =>
  'nucleo' in de ? de.local : new LocalNoNavegador(DONO_LOCAL);

type LugarDaqui = { v1: Armazem } | { nucleo: EscritaNoNucleo; local: LocalNoNavegador };

/** O que o `levar.ts` do núcleo pede. `null` = a conta ainda não abriu no núcleo, ou não há nada aqui. */
async function paraLevar(s: Sessao, de: LugarDaqui): Promise<OpcoesDeLevar | null> {
  if (!s.conta || !s.nucleo?.pronta || ('nucleo' in de && !de.nucleo.pronta)) return null;
  return { de: 'v1' in de ? de.v1 : de.nucleo, para: s.nucleo, conta: s.dono, origens: await lerOrigens(cantinhoDe(de)) };
}

/** Quem entrou por uma mídia não baixa a conta antes: só vai o que nunca esteve numa conta (a cópia que ela deixou ao sair tem os mesmos ids). */
const semBaixarCom = (o: OpcoesDeLevar): boolean => entrouPorMidia() && Object.keys(o.origens).length === 0;

/** No cantinho de sem conta: por conta, os textos de que a pessoa não quer mais que o Writer pergunte sozinho. */
const NAO_PERGUNTAR = 'levar-nao-perguntar';

async function lerNaoPerguntar(local: LocalNoNavegador): Promise<Record<string, string[]>> {
  const v = await local.lerConfig(NAO_PERGUNTAR);
  return v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, string[]>) : {};
}

export interface TextosLocais {
  /** O que a conta não tem igual: para levar, ou apagado lá (inteiro ou em parte). Só com algo escrito. */
  readonly textos: readonly TextoDaqui[];
  /** Há algo para levar de que a pessoa ainda não disse "não perguntar de novo". */
  readonly perguntar: boolean;
}

/**
 * Os textos guardados só neste aparelho que interessam à conta desta sessão: os escritos sem conta e as cópias que ela deixou ao sair. As
 * de outra conta nunca entram (RA-3/M3; decisão do Alcy, 12/12/2026), nem as iguais às da conta (W-LEVAR).
 */
export async function textosLocais(s: Sessao): Promise<TextosLocais> {
  try {
    if (!s.conta || !s.nucleo) return { textos: [], perguntar: false };
    return await comOsLocais(async (de) => {
      const o = await paraLevar(s, de);
      if (!o) return { textos: [], perguntar: false };
      const textos = (await textosDaqui(o)).filter((x) => x.situacao !== 'igual');
      const nao = new Set((await lerNaoPerguntar(cantinhoDe(de)))[s.dono] ?? []);
      return { textos, perguntar: textos.some((x) => x.situacao === 'levar' && !nao.has(x.id)) };
    });
  } catch {
    return { textos: [], perguntar: false };
  }
}

/** "Não perguntar de novo": nada sai daqui, e os Ajustes continuam oferecendo. O que for escrito depois pergunta. */
export async function naoPerguntarDeNovo(s: Sessao, ids: readonly string[]): Promise<void> {
  const local = new LocalNoNavegador(DONO_LOCAL);
  const nao = await lerNaoPerguntar(local);
  await local.gravarConfig(NAO_PERGUNTAR, { ...nao, [s.dono]: [...new Set([...(nao[s.dono] ?? []), ...ids])] });
}

/** Roda `f` e arruma a casa: a origem do que saiu e, se não sobrou nada, a meta, os dias e o banco de sem conta. `null` = a conta não abriu. */
async function mexerNosLocais<T>(s: Sessao, f: (o: OpcoesDeLevar) => Promise<{ readonly r: T; readonly sairam: readonly string[] }>): Promise<T | null> {
  let acabou = false;
  const r = await comOsLocais(async (de) => {
    const o = await paraLevar(s, de);
    if (!o) return null;
    const { r, sairam } = await f(o);
    if (sairam.length === 0) return r;
    // na casca, a cópia `.md` de sem conta acompanha (com a conta aberta, ninguém tinha dito ao espelho onde ela mora)
    if ('nucleo' in de) await casca?.docs?.espelhar?.(de.nucleo.pessoa, DONO_LOCAL, de.nucleo.estante.id).catch(() => undefined);
    const cantinho = cantinhoDe(de);
    await esquecerOrigens(cantinho, sairam);
    if (!(await sobrouAlgoAqui(o.de))) {
      await levarMetaEDiasDaqui('v1' in de ? de.v1 : de.local, new LocalNoNavegador(s.dono));
      if ('v1' in de) await de.v1.esquecer(await de.v1.despejar());
      cantinho.apagar();
      acabou = 'nucleo' in de;
    }
    return r;
  });
  if (acabou && passouSemConta()) await apagarSemConta();
  return r;
}

/**
 * Leva para a conta o que está aqui (W-LEVAR, `levar.ts` do núcleo): história por história, e a cópia de cada uma só sai depois de conferida na
 * conta. `null` = a conta ainda está abrindo.
 */
export async function levarLocais(s: Sessao, aoComecar?: (t: TextoDaqui, i: number, n: number) => void): Promise<ResultadoDeLevar | null> {
  if (s.soMemoria) return null;
  const r = await mexerNosLocais(s, async (o) => {
    const r = await levarDaqui({ ...o, semBaixar: semBaixarCom(o), espera: 20_000, ...(aoComecar ? { aoComecar } : {}) });
    return { r, sairam: r.textos.filter((x) => x.como === 'levado').map((x) => x.texto.id) };
  });
  if (r?.textos.some((x) => x.como === 'levado')) {
    // uma aba que ainda escreve sem conta passa a escrever na conta
    avisarQueLevou();
    void s.sinc.sincronizar();
  }
  return r;
}

/** A cópia deste aparelho sai porque a pessoa mandou. A conta não muda. */
export const apagarLocal = async (s: Sessao, id: string): Promise<boolean> =>
  (await mexerNosLocais(s, async (o) => {
    const r = await apagarDaqui(o, id);
    return { r, sairam: r ? [id] : [] };
  })) === true;

/** A cópia deste aparelho volta para a conta como um texto novo. */
export async function trazerLocal(s: Sessao, id: string): Promise<ComoFoi | 'sem-rede'> {
  if (s.soMemoria) return 'nao-coube';
  const r = await mexerNosLocais(s, async (o) => {
    const r = await trazerDeVolta({ ...o, semBaixar: semBaixarCom(o), espera: 20_000 }, id);
    return { r: r.como, sairam: r.como === 'levado' ? [id] : [] };
  });
  void s.sinc.sincronizar();
  return r ?? 'sem-rede';
}

// ---------- a sessão nas telas ----------

const Contexto = createContext<Sessao | null>(null);
export const ProvedorDeSessao = Contexto.Provider;

export function useSessao(): Sessao {
  const s = useContext(Contexto);
  if (!s) throw new Error('sem sessão');
  return s;
}

// o que muda sem passar pelos registros (a meta do dia, as palavras de hoje) avisa por aqui
const pulsos = new Set<() => void>();
export function pulsar(): void {
  for (const f of [...pulsos]) f();
}

/**
 * Dados sempre em dia: carrega com `carregar` e carrega de novo toda vez que os textos mudam (aqui ou
 * vindo da nuvem). `undefined` = carregando; `null` = não existe (foi apagado, ou o link é velho).
 */
export function useVivo<T>(carregar: (s: Sessao) => Promise<T>, deps: readonly unknown[]): T | null | undefined {
  const s = useSessao();
  const [dados, setDados] = useState<T | null | undefined>(undefined);
  const funcao = useRef(carregar);
  funcao.current = carregar;
  useEffect(() => {
    let vivo = true;
    let pedido = 0;
    let marcado = false;
    const ler = () => {
      const meu = ++pedido;
      funcao.current(s).then(
        (d) => {
          if (vivo && meu === pedido) setDados(d);
        },
        () => {
          if (vivo && meu === pedido) setDados(null);
        },
      );
    };
    const marcar = () => {
      if (marcado) return;
      marcado = true;
      queueMicrotask(() => {
        marcado = false;
        if (vivo) ler();
      });
    };
    setDados(undefined);
    ler();
    const parar = s.aoMudar(marcar);
    pulsos.add(marcar);
    return () => {
      vivo = false;
      parar();
      pulsos.delete(marcar);
    };
  }, [s, ...deps]);
  return dados;
}

/** O estado da sincronização, para o indicador da nuvem. */
export function useSinc(): EstadoSinc {
  const s = useSessao();
  const [estado, setEstado] = useState<EstadoSinc>(s.sinc.estado);
  useEffect(() => {
    setEstado(s.sinc.estado);
    return s.sinc.aoMudar(setEstado);
  }, [s]);
  return estado;
}

/** Os membros, papel e escopos de uma história no núcleo (`null` fora do núcleo ou sem conta). */
export function useMembros(historiaId: string | null | undefined): MembrosDaHistoria | null | undefined {
  const s = useSessao();
  const [m, setM] = useState<MembrosDaHistoria | null | undefined>(() => (!s.nucleo || !s.conta || !historiaId ? null : undefined));
  useEffect(() => {
    const n = s.nucleo;
    if (!n || !s.conta || !historiaId) {
      setM(null);
      return;
    }
    let vivo = true;
    const ler = () => {
      void n
        .membros(historiaId)
        .then((x) => vivo && setM(x))
        .catch(() => vivo && setM(null));
    };
    setM(undefined);
    ler();
    void n.atualizarMembros(historiaId).catch(() => undefined);
    const p1 = n.aoMudarMembros((id) => id === historiaId && ler());
    const p2 = s.aoMudar((ev) => {
      if (ev.ids.includes(historiaId)) ler();
    });
    return () => {
      vivo = false;
      p1();
      p2();
    };
  }, [s, historiaId]);
  return m;
}

/** Quem está online na história e em cada cena visível (agrupado por pessoa; `null` fora do núcleo). */
export function usePresencaHistoria(historiaId: string | null | undefined): PresencaNaHistoria | null {
  const s = useSessao();
  const [p, setP] = useState<PresencaNaHistoria | null>(null);
  useEffect(() => {
    const n = s.nucleo;
    if (!n || !s.conta || !historiaId) {
      setP(null);
      return;
    }
    let vivo = true;
    const ler = () => {
      void n
        .presencaDaHistoria(historiaId)
        .then((x) => vivo && setP(x))
        .catch(() => vivo && setP(null));
    };
    ler();
    const p1 = n.aoMudarPresenca((id) => id === historiaId && ler());
    const p2 = n.aoMudarMembros((id) => id === historiaId && ler());
    return () => {
      vivo = false;
      p1();
      p2();
    };
  }, [s, historiaId]);
  return p;
}

/** Quantas mensagens da conversa dos autores ainda não foram lidas neste aparelho (0 fora do núcleo ou sem acesso). */
export function useNaoLidas(historiaId: string | null | undefined, ativo: boolean): number {
  const s = useSessao();
  const [n, setN] = useState(0);
  useEffect(() => {
    const nuc = s.nucleo;
    if (!nuc || !s.conta || !historiaId || !ativo) {
      setN(0);
      return;
    }
    let vivo = true;
    const ler = () => {
      void nuc
        .naoLidas(historiaId)
        .then((x) => vivo && setN(x))
        .catch(() => vivo && setN(0));
    };
    ler();
    const p1 = s.aoMudar((ev) => {
      if (ev.ids.includes(historiaId)) ler();
    });
    const p2 = nuc.aoMudarMembros((id) => id === historiaId && ler());
    pulsos.add(ler);
    return () => {
      vivo = false;
      p1();
      p2();
      pulsos.delete(ler);
    };
  }, [s, historiaId, ativo]);
  return n;
}
