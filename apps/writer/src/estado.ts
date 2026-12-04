// SPDX-License-Identifier: MPL-2.0

import { ponte, type Conta } from '@ekfrase/interface';
import type { EstadoDaRede } from '@ekfrase/transporte';
import { ArmazemIndexedDB, ArmazemMemoria, DONO_LOCAL, Escrita, Sincronizador, TransporteHttp, adotar, type Armazem, type EstadoSinc, type Mudanca } from '@ekfrase/writer-nucleo';
import { levarMetaEDias, levarParaAConta, migrar, passosDoV1, porCima, type EscritaNoNucleo, type LocalDoAparelho, type PassosV1 } from '@ekfrase/writer-nucleo/nucleo';
import { createContext } from 'preact';
import { useContext, useEffect, useRef, useState } from 'preact/hooks';
import { avisarQueLevou, avisarQuePassa, ligarAbas } from './abas.ts';
import { antesDeTrancar, armazemDaCasca, naCasca } from './computador/casca.ts';
import {
  apagarSemConta,
  arbitroDaPonte,
  ligarDaConta,
  ligarSemConta,
  LocalNoNavegador,
  marcarQuePassou,
  marcarQuePassouSemConta,
  passouSemConta,
  portaDaConta,
  portaSemConta,
} from './nucleo.ts';
import { ligarAHistoriaDeAgora } from './pedidos.ts';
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
 * o núcleo está aberto a todos. Na casca do computador e no Writer OS, por enquanto, sempre o de antes (X8-3).
 */
export type Operacoes = Omit<Escrita, 'armazem'>;

/** A nuvem como o indicador a vê: o `Sincronizador` de antes, ou o do núcleo traduzido. */
export interface NuvemDaSessao {
  readonly estado: EstadoSinc;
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
}

/** Como a sessão avisa a tela enquanto abre (a passagem ao núcleo). */
export interface AoAbrir {
  /** A passagem ao núcleo começou ou andou (1 a 7): a tela "Passando os seus textos para o formato novo". */
  readonly aoPasso?: (passo: number) => void;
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
  let pendente = false;
  if (!naCasca) {
    const n = await abrirNoNucleo(conta, dono, o).catch(() => null);
    if (n && 'sessao' in n) return n.sessao;
    pendente = n?.pendente === true;
  }
  return abrirNoFormatoDeAntes(conta, dono, pendente);
}

async function abrirNoFormatoDeAntes(conta: Conta | null, dono: string, passagemPendente: boolean): Promise<Sessao> {
  const { armazem, soMemoria } = await abrirArmazem(dono);
  const sinc = new Sincronizador({ armazem, transporte: conta ? new TransporteHttp() : null });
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
    const parar = s.pararAbas;
    s.pararAbas = () => {
      antesDeTrancar.delete(gravarAntes);
      parar();
    };
  }
  sinc.ligar();
  return s;
}

// ---------- o núcleo ----------

type NoNucleo = { sessao: Sessao } | { pendente: boolean };

/**
 * A porta e a passagem (§14.5 e §14.6). `null` = fica o formato de antes (a porta fechada); `pendente` = a porta abriu, mas
 * a passagem ficou para depois.
 */
async function abrirNoNucleo(conta: Conta | null, dono: string, o: AoAbrir): Promise<NoNucleo | null> {
  if (conta ? !(await portaDaConta(conta.id)) : !(await portaSemConta())) return null;
  const local = new LocalNoNavegador(dono);
  const w = conta ? await ligarDaConta(dono, local) : await ligarSemConta(dono, local);
  if (!w.pronta) {
    const r = await comTrava(`ekfrase-writer-passagem:${w.pessoa}`, () => passar(w, conta, dono, local, o));
    if (r !== 'pronta') {
      await w.fechar().catch(() => undefined);
      return { pendente: r === 'depois' };
    }
  }
  if (conta) marcarQuePassou(w.pessoa);
  else marcarQuePassouSemConta();
  return { sessao: await sessaoDoNucleo(w, conta, dono, local) };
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
async function passar(w: EscritaNoNucleo, conta: Conta | null, dono: string, local: LocalDoAparelho, o: AoAbrir): Promise<'pronta' | 'depois' | 'nunca'> {
  // outra aba já passou enquanto esta esperava a trava
  if (w.pronta) return 'pronta';
  // as abas deste dono no formato de antes guardam o que falta e recarregam (abrem no núcleo depois)
  avisarQuePassa(dono);
  const { armazem } = await abrirArmazem(dono);
  const sinc = conta ? new Sincronizador({ armazem, transporte: new TransporteHttp() }) : null;
  const v1: PassosV1 = sinc ? passosDoV1(armazem, sinc) : { armazem, sincronizar: async () => true, puxar: async () => true };
  try {
    const r = await migrar({ escrita: w, v1, arbitro: conta ? arbitroDaPonte() : null, local, ...(o.aoPasso ? { aoPasso: o.aoPasso } : {}) });
    if (r.resultado === 'migrou' || r.resultado === 'ja-migrou') return 'pronta';
    if (r.resultado === 'conferencia') console.warn('[ekfrase-writer] a passagem ao núcleo não conferiu:', r.diferencas);
    return r.resultado === 'conferencia' ? 'nunca' : 'depois';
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
 */
function porCimaPorTras(w: EscritaNoNucleo, dono: string, local: LocalDoAparelho): () => void {
  let vivo = true;
  let relogio: ReturnType<typeof setTimeout> | null = null;
  const tentar = async () => {
    relogio = null;
    if (!vivo || w.pos) return;
    let armazem: Armazem | null = null;
    try {
      armazem = (await abrirArmazem(dono)).armazem;
      // um navegador que nunca usou o formato de antes não tem o que pôr: só marca
      const nada = (await armazem.pendentesComBase()).length === 0 && (await armazem.listar('cenas', { apagados: true })).length === 0;
      if (nada) {
        await levarMetaEDias(armazem, local);
        w.marcarPorCima();
        return;
      }
      const r = await porCima({ escrita: w, v1: armazem, local });
      if (r.feito || r.motivo === 'ja') return;
    } catch {
      // a sessão fechou no meio, ou o armazém: tenta de novo depois
    } finally {
      armazem?.fechar();
    }
    if (vivo) relogio = setTimeout(() => void tentar(), 5 * MINUTO);
  };
  void tentar();
  return () => {
    vivo = false;
    if (relogio) clearTimeout(relogio);
  };
}

/** O estado da rede do núcleo, no formato do indicador da nuvem (`Nuvem.tsx`). */
function estadoDoNucleo(e: EstadoDaRede | null, comConta: boolean): EstadoSinc {
  const vazio = { pendentes: 0, recusados: 0, erro: null, ultimaVez: null, proximaTentativa: null, copias: 0 };
  if (!comConta) return { ...vazio, situacao: 'sem-conta' };
  // as outras abas recebem pelo canal (só a líder fala com a ponte)
  if (e && !e.lider) return { ...vazio, situacao: 'em-dia' };
  const c = e?.caminhos.find((x) => x.id === 'ponte');
  if (!c) return { ...vazio, situacao: 'enviando' };
  if (c.capacidade.disponivel) return { ...vazio, situacao: 'em-dia', ultimaVez: Date.now() };
  if (c.capacidade.porque === 'sem-internet') return { ...vazio, situacao: 'sem-rede' };
  if (c.capacidade.porque === 'sem-conta') return { ...vazio, situacao: 'sem-conta' };
  return { ...vazio, situacao: 'erro', erro: c.capacidade.porque };
}

function nuvemDoNucleo(w: EscritaNoNucleo, comConta: boolean): NuvemDaSessao {
  return {
    get estado() {
      return estadoDoNucleo(w.estadoDaRede(), comConta);
    },
    aoMudar: (f) => w.aoMudarRede((e) => f(estadoDoNucleo(e, comConta))),
    sincronizar: () => w.passear(),
    desligar: () => undefined,
  };
}

/** Os rascunhos guardados antes de a aba recarregar no núcleo entram aqui, como no formato de antes. */
async function sessaoDoNucleo(w: EscritaNoNucleo, conta: Conta | null, dono: string, local: LocalDoAparelho): Promise<Sessao> {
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
  };
  const pararAbas = ligarAbas(dono, null, () => recarregar(s));
  const pararPorCima = porCimaPorTras(w, dono, local);
  const pararHistoria = ligarAHistoriaDeAgora(w);
  // §14.5: antes de a conta sair, a folha grava e a nuvem tem de ter tudo
  const pararSair = conta ? ponte.aoPedirSair(() => conferirAntesDeSair(s)) : () => undefined;
  s.pararAbas = () => {
    pararAbas();
    pararPorCima();
    pararHistoria();
    pararSair();
  };
  await recuperarRascunhos(s).catch(() => 0);
  return s;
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

// ---------- os textos escritos sem conta ----------

/** O armazém de quem escreve sem conta (no computador, o banco cifrado da pasta). */
const abrirLocal = (): Promise<Armazem> => (naCasca ? armazemDaCasca(DONO_LOCAL) : ArmazemIndexedDB.abrir({ dono: DONO_LOCAL }));

/** Os textos de sem conta: no formato de antes, ou no núcleo de sem conta (o que este navegador usou). */
async function comOsLocais<T>(f: (de: { v1: Armazem } | { nucleo: EscritaNoNucleo; local: LocalNoNavegador }) => Promise<T>): Promise<T> {
  if (!naCasca && passouSemConta()) {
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

/** Quantas histórias e ideias estão guardadas só neste aparelho (escritas sem conta). */
export async function textosLocais(): Promise<{ historias: number; ideias: number }> {
  try {
    return await comOsLocais(async (de) =>
      'v1' in de
        ? { historias: (await de.v1.listar('historias')).length, ideias: (await de.v1.listar('ideias')).length }
        : { historias: de.nucleo.pronta ? (await de.nucleo.historias()).length : 0, ideias: de.nucleo.pronta ? (await de.nucleo.ideias()).length : 0 },
    );
  } catch {
    return { historias: 0, ideias: 0 };
  }
}

/**
 * Leva tudo o que foi escrito sem conta para a conta (§14.6, as duas portas): a conta no formato de antes recebe pelo
 * `adotar` de sempre (e sobe na sincronização); a conta no núcleo recebe como o "por cima" (os mesmos ids, nada duplica),
 * e a cópia de sem conta sai daqui. `false` = sem rede para baixar o que a conta já tem antes (tentar de novo).
 */
export async function levarLocais(s: Sessao): Promise<boolean> {
  if (!s.conta) return false;
  const levou = await comOsLocais(async (de) => {
    if (s.modo === 'v1' && s.armazem) {
      if (!('v1' in de)) return false;
      await adotar(de.v1, s.armazem);
      return true;
    }
    if (!s.nucleo) return false;
    const conta = new LocalNoNavegador(s.dono);
    const r = 'v1' in de ? await levarParaAConta(de.v1, s.nucleo, { de: de.v1, para: conta }) : await levarParaAConta(de.nucleo, s.nucleo, { de: de.local, para: conta });
    if (!r.feito) return false;
    // o que levou sai daqui, como no `adotar`
    if ('v1' in de) await de.v1.esquecer(await de.v1.despejar());
    else de.local.apagar();
    return true;
  });
  if (!levou) return false;
  if (s.modo === 'nucleo' && passouSemConta()) await apagarSemConta();
  // uma aba que ainda escreve sem conta passa a escrever na conta
  avisarQueLevou();
  void s.sinc.sincronizar();
  return true;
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
