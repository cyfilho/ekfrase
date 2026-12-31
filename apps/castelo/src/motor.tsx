// SPDX-License-Identifier: MPL-2.0

/**
 * O CASTELO NO MOTOR desktop (X12-3; docs/ARQUITETURA.md §11.2 e §11.8). No site, nada daqui liga: sem
 * `window.ekfraseMotor` (que só o preload do Motor põe, e só na janela do castelo), `ponteDoMotor()` é `null` e o castelo
 * segue igual.
 *
 * No Motor, o castelo é a casa: os links para um app (`/<app>/…`) não navegam (a janela travada não deixa). Eles vão ao
 * Motor: o app instalado abre na janela dele (a entrada do app, `/<app>/`, vira o próprio app, `/<app>/app`: no
 * computador não há o que escolher), e o que não está instalado mostra o balcão "Instalar" (o pacote na pasta: o botão
 * instala; só no catálogo ou em nenhum: o texto diz por quê).
 */
import { PAGINAS_DO_SITE, abrirMenuDoDesktop } from '@ekfrase/interface';
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';

/** Um app que a pasta de pacotes ou o catálogo oferece e que ainda não está instalado. */
export interface AppOferecido {
  readonly id: string;
  readonly versao: string;
  /** O pacote está na pasta: dá para instalar agora. */
  readonly naPasta: boolean;
}

/** Uma linha da tela dos apps (D2b; `AppNaLista` do `sistema/motor/src/castelo.ts`). */
export interface AppNaLista {
  readonly id: string;
  /** a versão instalada, ou `null` */
  readonly versao: string | null;
  /** em bytes: no disco (instalado) ou o pacote (para instalar); `null` = não se sabe */
  readonly tamanho: number | null;
  /** não instalado: a versão para instalar; instalado: a versão nova */
  readonly oferta: string | null;
  /** o castelo: sem Desinstalar */
  readonly casa: boolean;
}

/** O que o Motor diz ao castelo: os apps instalados (o id e a versão de cada manifesto) e o que dá para instalar. */
export interface ListaDoMotor {
  readonly instalados: ReadonlyArray<{ readonly id: string; readonly versao: string }>;
  readonly oferecidos: readonly AppOferecido[];
  /** a tela dos apps (D2b) */
  readonly apps: readonly AppNaLista[];
}

export type MotivoDaRecusa = 'conferencia' | 'sem-pacote' | 'nada-novo' | 'disco' | 'id';

/** A ponte que o preload do Motor põe na janela do castelo (`sistema/motor/src/preload.ts`). */
export interface PonteDoMotor {
  apps(): Promise<unknown>;
  abrir(id: string, caminho?: string): Promise<unknown>;
  instalar(id: string): Promise<unknown>;
  atualizacoes(): Promise<unknown>;
  procurar(): Promise<unknown>;
  atualizar(id: string): Promise<unknown>;
  /** X12-6: baixar (só a diferença quando há `.blockmap` e base) e preparar a atualização do próprio Motor. */
  atualizarPrograma?(): Promise<unknown>;
  /** X12-6: fechar o Writer salvando tudo, aplicar a atualização pronta do Motor e reiniciar. */
  reiniciarPrograma?(): Promise<unknown>;
  usarModo(m: string): Promise<unknown>;
  aoMudar(f: () => void): () => void;
  /** D2: o diálogo do sistema para abrir um `.ekfr` e a entrega ao app dono (`ResultadoDoArquivo` do Motor). */
  abrirArquivo?(): Promise<unknown>;
  /** D2: outro app pediu as atualizações (ou, D2b, `apps`) pelo menu do Desktop. */
  aoMostrarAtualizacoes?(f: (parte: string) => void): () => void;
  /** D2b: desinstalar um app (nunca o castelo); `guardar` = os dados ficam. */
  desinstalar?(id: string, guardar: boolean): Promise<unknown>;
  /** D2c: o que aconteceu com o `.ekfr` do duplo clique que não abriu (uma vez), e o aviso de que há um. */
  recadoDoArquivo?(): Promise<unknown>;
  aoRecado?(f: () => void): () => void;
  /** D5: a barra de instalar, atualizar e desinstalar (`Andamento` do Motor). */
  aoAndar?(f: (a: unknown) => void): () => void;
  /** 30/12/2026: as mídias USB que recebem as atualizações (`MidiaNaTela` do Motor). */
  midias?(reler: boolean): Promise<unknown>;
  /** O que dá para levar (`OpcaoDaMidia` do Motor), ou `null` sem internet. O Desktop de antes da 0.1.32 não tem: leva só o Writer OS. */
  opcoesDaMidia?(): Promise<unknown>;
  escolherMidia?(id: string, itens?: string[]): Promise<unknown>;
  largarMidia?(id: string): Promise<unknown>;
  aoMudarMidias?(f: (m: unknown) => void): () => void;
  /** M3: abrir a janela do Gravador do Writer OS (a partir do Desktop 0.1.33). */
  gravador?(): Promise<unknown>;
}

export type SituacaoDaMidia = 'livre' | 'esperando' | 'levando' | 'em-dia' | 'erro';
const SITUACOES_DA_MIDIA: readonly SituacaoDaMidia[] = ['livre', 'esperando', 'levando', 'em-dia', 'erro'];
export type ErroDaMidia = 'sem-rede' | 'lacre' | 'sem-espaco' | 'falhou';

/** Um item que vai para uma mídia: `writer-os`, `writer-os-imagem`, `desktop-windows`, `gravador-linux`, `app-notas`… */
const ITEM = /^(?:writer-os(?:-imagem)?|(desktop|gravador|writer)-(windows|linux)|app-([a-z][a-z0-9-]{1,31}))$/;
const SO_WRITER_OS: readonly string[] = ['writer-os'];
export interface ItemLevado {
  readonly item: string;
  readonly versao: string;
}
export interface OpcaoDaMidia extends ItemLevado {
  readonly tamanho: number;
}

/** Uma mídia USB ligada (`sistema/motor/src/midia.ts`). */
export interface MidiaNaTela {
  readonly id: string;
  readonly nome: string;
  readonly situacao: SituacaoDaMidia;
  readonly itens: readonly string[];
  readonly item: string | null;
  readonly versao: string | null;
  readonly levados: readonly ItemLevado[];
  readonly feito: number;
  readonly total: number;
  readonly erro: ErroDaMidia | null;
}

export type FaseDoAndamento = 'baixando' | 'conferindo' | 'instalando' | 'tirando' | 'fim' | 'erro';
const FASES: readonly FaseDoAndamento[] = ['baixando', 'conferindo', 'instalando', 'tirando', 'fim', 'erro'];

/** Onde está a instalação (ou a desinstalação) de um app (D5; `sistema/motor/src/andamento.ts`). */
export interface Andamento {
  readonly id: string;
  readonly fase: FaseDoAndamento;
  readonly pct: number;
  readonly feito: number;
  readonly total: number;
}

export type ModoDoMotor = 'automaticas' | 'perguntar' | 'manual';
export const MODOS: readonly ModoDoMotor[] = ['automaticas', 'perguntar', 'manual'];

export type SituacaoDoPrograma = 'em-dia' | 'disponivel' | 'baixando' | 'aplicando' | 'pronta' | 'erro';
export type ErroDoPrograma = 'sem-rede' | 'lacre' | 'sem-espaco' | 'falhou';

/** O estado da atualização do próprio Ekfrase Desktop (X12-6; `sistema/motor/src/programa.ts`). */
export interface EstadoDoPrograma {
  readonly versao: string;
  readonly situacao: SituacaoDoPrograma;
  readonly nova: string | null;
  readonly feito: number;
  readonly total: number;
  readonly diferencial: boolean;
  readonly erro: ErroDoPrograma | null;
}

/** O estado das atualizações dos apps e do programa no Motor (X12-4 e X12-6; `sistema/motor/src/atualizacoes.ts`). */
export interface EstadoDasAtualizacoes {
  readonly modo: ModoDoMotor;
  readonly procurando: boolean;
  readonly ultimaBusca: number | null;
  readonly disponiveis: ReadonlyArray<{ readonly id: string; readonly de: string; readonly para: string }>;
  readonly erro: 'sem-rede' | 'catalogo' | null;
  /** 30/12/2026: sem internet, a última busca foi nas mídias ligadas. */
  readonly daMidia: boolean;
  readonly voltas: ReadonlyArray<{ readonly id: string; readonly falhou: string; readonly versao: string }>;
  readonly programa?: EstadoDoPrograma;
  /** D4: sem a lista do Release, o que a tela dos apps diz no lugar dela; `null` = há lista */
  readonly semLista: SemLista;
}

export type SemLista = 'procurando' | 'sem-rede' | 'catalogo' | 'manual' | null;
const SEM_LISTA: readonly SemLista[] = ['procurando', 'sem-rede', 'catalogo', 'manual'];

const ID = /^[a-z][a-z0-9-]{1,31}$/;
const VERSAO = /^\d{1,4}\.\d{1,5}\.\d{1,6}$/;

/** A ponte do Motor, se o castelo está rodando nele; no site, `null`. */
export function ponteDoMotor(): PonteDoMotor | null {
  const p = (globalThis as { ekfraseMotor?: Partial<PonteDoMotor> }).ekfraseMotor;
  const funcoes = ['apps', 'abrir', 'instalar', 'atualizacoes', 'procurar', 'atualizar', 'usarModo', 'aoMudar'] as const;
  return p && funcoes.every((f) => typeof p[f] === 'function') ? (p as PonteDoMotor) : null;
}

/** A lista que chegou do Motor, conferida (o que não tem a forma certa fica de fora). */
export function lerLista(x: unknown): ListaDoMotor {
  const o = (x ?? {}) as { instalados?: unknown; oferecidos?: unknown; apps?: unknown };
  const instalados = (Array.isArray(o.instalados) ? o.instalados : [])
    .filter((m): m is { id: string; versao: string } => !!m && typeof m.id === 'string' && ID.test(m.id) && typeof m.versao === 'string' && VERSAO.test(m.versao))
    .map((m) => ({ id: m.id, versao: m.versao }));
  const oferecidos = (Array.isArray(o.oferecidos) ? o.oferecidos : [])
    .filter((a): a is AppOferecido => !!a && typeof a.id === 'string' && ID.test(a.id) && typeof a.versao === 'string' && VERSAO.test(a.versao) && typeof a.naPasta === 'boolean')
    .map((a) => ({ id: a.id, versao: a.versao, naPasta: a.naPasta }));
  const tamanho = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : null);
  const apps = (Array.isArray(o.apps) ? o.apps : [])
    .filter((a): a is AppNaLista => !!a && typeof a.id === 'string' && ID.test(a.id) && (a.versao === null || (typeof a.versao === 'string' && VERSAO.test(a.versao))) && (a.oferta === null || (typeof a.oferta === 'string' && VERSAO.test(a.oferta))))
    .map((a) => ({ id: a.id, versao: a.versao, tamanho: tamanho(a.tamanho), oferta: a.oferta, casa: a.casa === true }));
  return { instalados, oferecidos, apps };
}

/**
 * O app de um endereço do castelo (`/<app>/…`), entre os `ids` conhecidos, com a tela onde abrir; `null` = não é link de
 * app (uma página do castelo, outro site, um app que o castelo não conhece). A entrada do app (`/<app>/`) vira o app
 * (`/<app>/app`): no computador, as formas de usar não fazem sentido.
 */
export function appDoEndereco(url: string, ids: ReadonlySet<string>, aqui: string): { id: string; caminho: string } | null {
  let u: URL;
  let base: URL;
  try {
    base = new URL(aqui);
    u = new URL(url, base);
  } catch {
    return null;
  }
  if (u.protocol !== base.protocol || u.host !== base.host) return null;
  const partes = u.pathname.split('/').filter(Boolean);
  const id = partes[0];
  if (!id || id === 'castelo' || (PAGINAS_DO_SITE as readonly string[]).includes(id) || !ids.has(id)) return null;
  const caminho = partes.length === 1 ? `/${id}/app` : u.pathname;
  return { id, caminho: caminho + u.search + u.hash };
}

const versao = (v: unknown): v is string => typeof v === 'string' && VERSAO.test(v);
const id = (v: unknown): v is string => typeof v === 'string' && ID.test(v);

const SITUACOES_PROGRAMA: readonly SituacaoDoPrograma[] = ['em-dia', 'disponivel', 'baixando', 'aplicando', 'pronta', 'erro'];
const ERROS_PROGRAMA: readonly ErroDoPrograma[] = ['sem-rede', 'lacre', 'sem-espaco', 'falhou'];

function lerPrograma(x: unknown): EstadoDoPrograma | undefined {
  const o = (x ?? null) as Record<string, unknown> | null;
  if (!o || !versao(o['versao']) || !(SITUACOES_PROGRAMA as readonly unknown[]).includes(o['situacao'])) return undefined;
  const nova = o['nova'] === null ? null : versao(o['nova']) ? o['nova'] : undefined;
  if (nova === undefined) return undefined;
  const num = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : 0);
  const erro = (ERROS_PROGRAMA as readonly unknown[]).includes(o['erro']) ? (o['erro'] as ErroDoPrograma) : null;
  return {
    versao: o['versao'],
    situacao: o['situacao'] as SituacaoDoPrograma,
    nova,
    feito: num(o['feito']),
    total: num(o['total']),
    diferencial: o['diferencial'] === true,
    erro,
  };
}

/** O estado das atualizações que chegou do Motor, conferido; `null` se não tem a forma certa. */
export function lerEstado(x: unknown): EstadoDasAtualizacoes | null {
  const o = (x ?? null) as Record<string, unknown> | null;
  if (!o || !(MODOS as readonly unknown[]).includes(o['modo'])) return null;
  const disponiveis = (Array.isArray(o['disponiveis']) ? o['disponiveis'] : []).filter((d): d is { id: string; de: string; para: string } => !!d && id(d.id) && versao(d.de) && versao(d.para)).map((d) => ({ id: d.id, de: d.de, para: d.para }));
  const voltas = (Array.isArray(o['voltas']) ? o['voltas'] : []).filter((d): d is { id: string; falhou: string; versao: string } => !!d && id(d.id) && versao(d.falhou) && versao(d.versao)).map((d) => ({ id: d.id, falhou: d.falhou, versao: d.versao }));
  const programa = lerPrograma(o['programa']);
  return {
    modo: o['modo'] as ModoDoMotor,
    procurando: o['procurando'] === true,
    ultimaBusca: typeof o['ultimaBusca'] === 'number' && Number.isFinite(o['ultimaBusca']) ? o['ultimaBusca'] : null,
    disponiveis,
    erro: o['erro'] === 'sem-rede' || o['erro'] === 'catalogo' ? o['erro'] : null,
    daMidia: o['daMidia'] === true,
    voltas,
    ...(programa ? { programa } : {}),
    semLista: (SEM_LISTA as readonly unknown[]).includes(o['semLista']) ? (o['semLista'] as SemLista) : null,
  };
}

/** O andamento que chegou do Motor, conferido; `null` se não tem a forma certa. */
export function lerAndamento(x: unknown): Andamento | null {
  const o = (x ?? null) as Record<string, unknown> | null;
  if (!o || !id(o['id']) || !(FASES as readonly unknown[]).includes(o['fase'])) return null;
  const num = (v: unknown, max: number): number => (typeof v === 'number' && Number.isFinite(v) ? Math.min(max, Math.max(0, v)) : 0);
  return { id: o['id'], fase: o['fase'] as FaseDoAndamento, pct: Math.floor(num(o['pct'], 100)), feito: num(o['feito'], Number.MAX_SAFE_INTEGER), total: num(o['total'], Number.MAX_SAFE_INTEGER) };
}

const ehItem = (x: unknown): x is string => typeof x === 'string' && ITEM.test(x);
const lerLevados = (x: unknown): ItemLevado[] =>
  (Array.isArray(x) ? (x as Record<string, unknown>[]) : []).flatMap((l) => (!!l && ehItem(l['item']) && versao(l['versao']) ? [{ item: l['item'], versao: l['versao'] }] : []));

/** O que dá para levar, conferido; `null` = o Motor não conseguiu ver (sem internet). */
export function lerOpcoesDaMidia(x: unknown): OpcaoDaMidia[] | null {
  if (!Array.isArray(x)) return null;
  return (x as Record<string, unknown>[]).flatMap((o) => {
    const [l] = lerLevados([o]);
    const n = o?.['tamanho'];
    return l && typeof n === 'number' && Number.isFinite(n) && n >= 0 ? [{ ...l, tamanho: n }] : [];
  });
}

/** As mídias que chegaram do Motor, conferidas (a que não tem a forma certa fica de fora). */
export function lerMidias(x: unknown): MidiaNaTela[] {
  const num = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : 0);
  return (Array.isArray(x) ? (x as Record<string, unknown>[]) : [])
    .filter((m) => !!m && typeof m['id'] === 'string' && /^[0-9a-f]{16}$/.test(m['id']) && typeof m['nome'] === 'string' && (SITUACOES_DA_MIDIA as readonly unknown[]).includes(m['situacao']))
    .map((m) => ({
      id: m['id'] as string,
      nome: (m['nome'] as string).slice(0, 200),
      situacao: m['situacao'] as SituacaoDaMidia,
      // o Desktop de antes da 0.1.32 só leva o Writer OS e não diz os itens
      itens: Array.isArray(m['itens']) ? (m['itens'] as unknown[]).filter(ehItem) : m['situacao'] === 'livre' ? [] : [...SO_WRITER_OS],
      item: ehItem(m['item']) ? m['item'] : null,
      versao: versao(m['versao']) ? m['versao'] : null,
      levados: Array.isArray(m['levados']) ? lerLevados(m['levados']) : lerLevados([{ item: 'writer-os', versao: m['versao'] }]),
      feito: num(m['feito']),
      total: num(m['total']),
      erro: typeof m['erro'] === 'string' && Object.hasOwn(ERROS_DA_MIDIA, m['erro']) ? (m['erro'] as ErroDaMidia) : null,
    }));
}

const ERROS_DA_MIDIA: Readonly<Record<ErroDaMidia, string>> = {
  'sem-rede': 'castelo.motor.midia.erro.sem_rede',
  lacre: 'castelo.motor.midia.erro.lacre',
  'sem-espaco': 'castelo.motor.midia.erro.sem_espaco',
  falhou: 'castelo.motor.midia.erro.falhou',
};

// ---------- o estado (um só, para a casca inteira) ----------

let ponte: PonteDoMotor | null = null;
let lista: ListaDoMotor = { instalados: [], oferecidos: [], apps: [] };
/** O balcão aberto: o app pedido e a tela onde abrir depois de instalar. */
let balcao: { id: string; caminho: string } | null = null;
let midias: MidiaNaTela[] = [];
const ouvintes = new Set<() => void>();
const mudou = () => {
  for (const f of ouvintes) f();
};

let atualizacoes: EstadoDasAtualizacoes | null = null;
/** Os apps que estão sendo instalados, atualizados ou desinstalados agora (D5), por id. */
const andamentos = new Map<string, Andamento>();

function andou(x: unknown): void {
  const a = lerAndamento(x);
  if (!a) return;
  // no fim, a barra cheia fica até a lista nova chegar; no erro, quem pediu mostra o motivo no lugar dela
  if (a.fase === 'erro') andamentos.delete(a.id);
  else andamentos.set(a.id, a);
  mudou();
  if (a.fase === 'fim') void lerDoMotor().then(() => andamentos.get(a.id) === a && andamentos.delete(a.id) && mudou());
}

async function lerDoMotor(): Promise<void> {
  if (!ponte) return;
  try {
    lista = lerLista(await ponte.apps());
  } catch {
    lista = { instalados: [], oferecidos: [], apps: [] };
  }
  try {
    atualizacoes = lerEstado(await ponte.atualizacoes());
  } catch {
    atualizacoes = null;
  }
  mudou();
}

export const estaInstalado = (id: string): boolean => lista.instalados.some((a) => a.id === id);
export const oferecido = (id: string): AppOferecido | undefined => lista.oferecidos.find((a) => a.id === id);
/** D2b: dá para instalar agora (o pacote na pasta ou no Release)? */
export const daParaInstalar = (id: string): boolean => lista.apps.some((a) => a.id === id && a.versao === null && a.oferta !== null);

/** Abre um app pelo Motor (o instalado) ou o balcão "Instalar" (o que não está). */
async function abrirNoMotor(alvo: { id: string; caminho: string }): Promise<void> {
  if (!ponte) return;
  if (estaInstalado(alvo.id) && (await ponte.abrir(alvo.id, alvo.caminho).catch(() => false)) === true) return;
  balcao = alvo;
  mudou();
}

/**
 * Liga o castelo ao Motor, se estiver rodando nele (no site, não faz nada e devolve `false`). `ids()`: os apps que o
 * castelo conhece (as torres); os da lista do Motor entram também.
 */
export function ligarMotor(ids: () => Iterable<string>): boolean {
  ponte = ponteDoMotor();
  if (!ponte) return false;
  void lerDoMotor();
  ponte.aoMudar(() => void lerDoMotor());
  ponte.aoAndar?.(andou);
  const chegaramMidias = (m: unknown) => {
    midias = lerMidias(m);
    mudou();
  };
  ponte.aoMudarMidias?.(chegaramMidias);
  void ponte.midias?.(false).then(chegaramMidias, () => undefined);
  // D2: as atualizações ficam no menu do Desktop; outro app as pede (aviso) ou o castelo abre já com elas (`?atualizacoes`)
  ponte.aoMostrarAtualizacoes?.((parte) => abrirMenuDoDesktop(parte === 'apps' ? 'apps' : 'atualizacoes'));
  const busca = new URLSearchParams(location.search);
  const pedida = busca.has('apps') ? 'apps' : busca.has('atualizacoes') ? 'atualizacoes' : null;
  if (pedida) {
    history.replaceState(history.state, '', location.pathname + location.hash);
    abrirMenuDoDesktop(pedida);
  }
  const conhecidos = () => new Set([...ids(), ...lista.instalados.map((a) => a.id), ...lista.oferecidos.map((a) => a.id), ...lista.apps.map((a) => a.id)]);
  // antes de qualquer outro (fase de captura): um link de app não navega, vai ao Motor
  document.addEventListener(
    'click',
    (e) => {
      if (e.defaultPrevented || e.button !== 0) return;
      const a = (e.target as Element | null)?.closest?.('a[href]') as HTMLAnchorElement | null;
      if (!a || a.hasAttribute('download')) return;
      const alvo = appDoEndereco(a.href, conhecidos(), location.href);
      if (!alvo) return;
      e.preventDefault();
      void abrirNoMotor(alvo);
    },
    true,
  );
  abrirEnderecoNoMotor = (url) => {
    const alvo = appDoEndereco(url, conhecidos(), location.href);
    if (!alvo) return false;
    void abrirNoMotor(alvo);
    return true;
  };
  return true;
}

let abrirEnderecoNoMotor: ((url: string) => boolean) | null = null;

/** Vai a um endereço de app: no Motor, pelo Motor; no site, abre de verdade (o `location.href` de sempre). */
export function abrirEndereco(url: string): void {
  if (abrirEnderecoNoMotor?.(url)) return;
  location.href = url;
}

/** O castelo está rodando no Motor? */
export const noMotor = (): boolean => ponte !== null;

/** A lista do Motor, que se atualiza sozinha (instalou ou tirou um app). */
export function useListaDoMotor(): ListaDoMotor {
  const [, setN] = useState(0);
  useEffect(() => {
    const f = () => setN((n) => n + 1);
    ouvintes.add(f);
    return () => void ouvintes.delete(f);
  }, []);
  return lista;
}

type T = (chave: string, vars?: Record<string, string | number>) => string;

/**
 * A barra de instalar, atualizar e desinstalar (D5): a fase em palavras (ao baixar, quanto do pacote já chegou) e o número,
 * que o leitor de tela lê pelo `progressbar`. Antes do primeiro aviso do Motor, "Começando…".
 */
function BarraDoAndamento({ t, app, nome, idioma }: { t: T; app: string; nome: string; idioma: string }) {
  const a = andamentos.get(app);
  const pct = a?.pct ?? 0;
  const texto = !a
    ? t('castelo.motor.andamento.comecando')
    : a.fase === 'baixando'
      ? t('castelo.motor.andamento.baixando', { feito: tamanhoEmMB(a.feito, idioma) ?? '', total: tamanhoEmMB(a.total, idioma) ?? '' })
      : t(`castelo.motor.andamento.${a.fase === 'fim' ? 'terminando' : a.fase}`);
  return (
    <div class="andamento-motor" data-teste={`andamento-${app}`} data-fase={a?.fase ?? 'comecando'}>
      <span>{texto}</span>
      <span aria-hidden="true">{pct}%</span>
      <div class="ekf-barra" role="progressbar" aria-label={nome} aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct} aria-valuetext={`${pct}%. ${texto}`}>
        <span style={{ width: `${pct}%` }} />
      </div>
    </div>
  );
}

// ---------- o balcão "Instalar" ----------

const ERROS: Readonly<Record<MotivoDaRecusa, string>> = {
  conferencia: 'castelo.motor.erro.conferencia',
  'sem-pacote': 'castelo.motor.erro.sem_pacote',
  disco: 'castelo.motor.erro.disco',
  'nada-novo': 'castelo.motor.erro.outro',
  id: 'castelo.motor.erro.outro',
};

/** O balcão "Instalar" do Motor (no site, nunca aparece). `nome(id)`: o nome do app. */
export function BalcaoDoMotor({ t, nome, idioma }: { t: T; nome: (id: string) => string; idioma: string }) {
  useListaDoMotor();
  const [instalando, setInstalando] = useState(false);
  const [erro, setErro] = useState('');
  const caixa = useRef<HTMLElement>(null);
  const alvo = balcao;
  const fechar = () => {
    balcao = null;
    setErro('');
    setInstalando(false);
    mudou();
  };
  // logo depois de desenhar (não no quadro seguinte): o Esc já vale assim que o balcão aparece
  useLayoutEffect(() => {
    if (!alvo) return;
    caixa.current?.querySelector<HTMLElement>('button')?.focus();
    const tecla = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        fechar();
      }
    };
    addEventListener('keydown', tecla, true);
    return () => removeEventListener('keydown', tecla, true);
  }, [alvo?.id]);
  if (!alvo || !ponte) return null;
  const n = nome(alvo.id);
  const o = oferecido(alvo.id);
  // D2b: o que o Release oferece também se instala daqui (o Motor baixa e confere)
  const pode = !!o?.naPasta || daParaInstalar(alvo.id);
  const texto = o?.naPasta ? 'castelo.motor.na_pasta' : pode ? 'castelo.motor.no_release' : o ? 'castelo.motor.no_catalogo' : 'castelo.motor.sem_pacote';
  const instalar = async () => {
    if (!ponte || instalando) return;
    setErro('');
    setInstalando(true);
    let r: { ok?: unknown; motivo?: unknown } = {};
    try {
      r = ((await ponte.instalar(alvo.id)) ?? {}) as typeof r;
    } catch {
      r = { ok: false, motivo: 'id' };
    }
    await lerDoMotor();
    if (r.ok === true && (await ponte.abrir(alvo.id, alvo.caminho).catch(() => false)) === true) return fechar();
    setInstalando(false);
    const motivo = (typeof r.motivo === 'string' && r.motivo in ERROS ? r.motivo : 'id') as MotivoDaRecusa;
    setErro(t(r.ok === true ? 'castelo.motor.erro.outro' : r.motivo === 'sem-rede' ? 'castelo.motor.apps.sem_rede' : ERROS[motivo], { nome: n }));
  };
  return (
    <div class="balcao-motor-fundo" onClick={(e) => e.target === e.currentTarget && fechar()}>
      <section ref={caixa} class="balcao-motor painel" role="dialog" aria-modal="true" aria-labelledby="balcao-motor-titulo" data-teste="balcao-motor">
        <h2 id="balcao-motor-titulo">{n}</h2>
        <p>{t(texto, { nome: n })}</p>
        {instalando && <BarraDoAndamento t={t} app={alvo.id} nome={n} idioma={idioma} />}
        {erro && (
          <p class="erro" role="alert">
            {erro}
          </p>
        )}
        <div class="acoes">
          {pode && (
            <button type="button" class="botao principal" disabled={instalando} onClick={() => void instalar()}>
              {t(instalando ? 'castelo.motor.instalando' : erro ? 'castelo.motor.andamento.tentar' : 'castelo.motor.instalar')}
            </button>
          )}
          <button type="button" class="botao" onClick={fechar}>
            {t('castelo.fechar')}
          </button>
        </div>
      </section>
    </div>
  );
}

// ---------- as atualizações (X12-4) ----------

const ERROS_DE_ATUALIZAR: Readonly<Record<string, string>> = { ...ERROS, 'sem-rede': 'castelo.motor.atualizacoes.sem_rede' };
const ERROS_DO_PROGRAMA: Readonly<Record<ErroDoPrograma, string>> = {
  'sem-rede': 'castelo.motor.atualizacoes.sem_rede',
  lacre: 'castelo.motor.atualizacoes.desktop.erro.lacre',
  'sem-espaco': 'castelo.motor.atualizacoes.desktop.erro.sem_espaco',
  falhou: 'castelo.motor.atualizacoes.desktop.erro.falhou',
};

/**
 * As atualizações dos apps e do próprio Desktop no Motor (no menu do Desktop; no site nunca aparece): os três modos,
 * "Procurar agora", a atualização diferencial do Ekfrase Desktop (com "Reiniciar para atualizar"), as versões novas dos
 * apps com "Atualizar" e as voltas atrás (a versão que não abriu).
 */
export function AtualizacoesNoMotor({ t, nome, idioma }: { t: T; nome: (id: string) => string; idioma: string }) {
  useListaDoMotor();
  const [ocupado, setOcupado] = useState<string | null>(null);
  const [erro, setErro] = useState('');
  const [pronto, setPronto] = useState<string | null>(null);
  const e = atualizacoes;
  if (!ponte || !e) return null;
  const p = ponte;
  const prog = e.programa;
  const procurando = e.procurando || ocupado === 'procurar';
  const pctProg = prog && prog.total > 0 ? Math.min(100, Math.floor((prog.feito / prog.total) * 100)) : 0;
  const procurar = async () => {
    setErro('');
    setOcupado('procurar');
    try {
      await p.procurar();
    } finally {
      setOcupado(null);
      await lerDoMotor();
    }
  };
  const atualizar = async (app: string) => {
    setErro('');
    setPronto(null);
    setOcupado(app);
    let r: { ok?: unknown; motivo?: unknown } = {};
    try {
      r = ((await p.atualizar(app)) ?? {}) as typeof r;
    } catch {
      r = { ok: false, motivo: 'id' };
    }
    setOcupado(null);
    await lerDoMotor();
    if (r.ok === true) return setPronto(app);
    const chave = typeof r.motivo === 'string' && r.motivo in ERROS_DE_ATUALIZAR ? ERROS_DE_ATUALIZAR[r.motivo]! : ERROS.id;
    setErro(t(chave, { nome: nome(app) }));
  };
  const atualizarDesktop = async () => {
    if (!p.atualizarPrograma) return;
    setErro('');
    setOcupado('desktop');
    try {
      await p.atualizarPrograma();
    } finally {
      setOcupado(null);
      await lerDoMotor();
    }
  };
  const reiniciarDesktop = async () => {
    if (!p.reiniciarPrograma) return;
    setErro('');
    setOcupado('reiniciar');
    try {
      await p.reiniciarPrograma();
    } finally {
      setOcupado(null);
      await lerDoMotor();
    }
  };
  const programaEmDia = !prog || prog.situacao === 'em-dia';
  return (
    <section class="painel atualizacoes-motor" aria-labelledby="atualizacoes-motor-titulo" data-teste="atualizacoes-motor">
      <h2 id="atualizacoes-motor-titulo">{t('castelo.motor.atualizacoes.titulo')}</h2>
      <fieldset>
        <legend class="so-leitor">{t('castelo.motor.atualizacoes.titulo')}</legend>
        {MODOS.map((m) => (
          <label key={m} class="modo-motor">
            <input type="radio" name="modo-motor" value={m} checked={e.modo === m} onChange={() => void p.usarModo(m).then(() => lerDoMotor())} />
            <span>
              <strong>{t(`castelo.motor.atualizacoes.${m}`)}</strong>
              <small>{t(`castelo.motor.atualizacoes.${m}.texto`)}</small>
            </span>
          </label>
        ))}
      </fieldset>
      <div class="acoes">
        <button type="button" class="botao" disabled={procurando} onClick={() => void procurar()}>
          {t(procurando ? 'castelo.motor.atualizacoes.procurando' : 'castelo.motor.atualizacoes.procurar')}
        </button>
      </div>
      {prog && prog.situacao === 'disponivel' && prog.nova && (
        <div class="atualizacoes-lista" data-teste="atualizacao-desktop">
          <div class="atualizacao-desktop-linha">
            <span>{t('castelo.motor.atualizacoes.desktop.disponivel', { para: prog.nova, de: prog.versao })}</span>
            {p.atualizarPrograma && (
              <button type="button" class="botao pequeno principal" data-teste="atualizar-desktop" disabled={ocupado !== null} onClick={() => void atualizarDesktop()}>
                {t(ocupado === 'desktop' ? 'castelo.motor.instalando' : 'castelo.motor.atualizacoes.atualizar')}
              </button>
            )}
          </div>
        </div>
      )}
      {prog && (prog.situacao === 'baixando' || prog.situacao === 'aplicando') && (
        <div class="atualizacoes-lista" data-teste="atualizacao-desktop">
          <p role="status">
            {prog.situacao === 'aplicando'
              ? t('castelo.motor.atualizacoes.desktop.aplicando', { para: prog.nova ?? '' })
              : t(prog.diferencial ? 'castelo.motor.atualizacoes.desktop.baixando_diferenca' : 'castelo.motor.atualizacoes.desktop.baixando', { para: prog.nova ?? '', pct: pctProg })}
          </p>
          {prog.situacao === 'baixando' && <progress max={100} value={pctProg} />}
        </div>
      )}
      {prog && prog.situacao === 'pronta' && prog.nova && (
        <div class="atualizacoes-lista" data-teste="atualizacao-desktop">
          <p class="aviso-ok" role="status">
            {t('castelo.motor.atualizacoes.desktop.pronta', { para: prog.nova })}
          </p>
          {p.reiniciarPrograma && (
            <div class="acoes">
              <button type="button" class="botao pequeno principal" data-teste="reiniciar-desktop" disabled={ocupado !== null} onClick={() => void reiniciarDesktop()}>
                {t('castelo.motor.atualizacoes.desktop.reiniciar')}
              </button>
            </div>
          )}
        </div>
      )}
      {prog && prog.situacao === 'erro' && prog.erro && !(prog.erro === 'sem-rede' && e.erro === 'sem-rede') && (
        <p class="erro" role="alert" data-teste="atualizacao-desktop-erro">
          {t(ERROS_DO_PROGRAMA[prog.erro])}
        </p>
      )}
      {!procurando && e.erro && (
        <p class="erro" role="alert">
          {t(e.erro === 'catalogo' ? 'castelo.motor.atualizacoes.erro_catalogo' : 'castelo.motor.atualizacoes.sem_rede')}
        </p>
      )}
      {!procurando && e.daMidia && (
        <p class="dica" role="status" data-teste="atualizacoes-da-midia">
          {t('castelo.motor.atualizacoes.da_midia')} {!e.erro && e.disponiveis.length === 0 && programaEmDia && t('castelo.motor.atualizacoes.em_dia_midia')}
        </p>
      )}
      {!procurando && !e.erro && !e.daMidia && e.ultimaBusca !== null && e.disponiveis.length === 0 && programaEmDia && <p class="dica">{t('castelo.motor.atualizacoes.em_dia')}</p>}
      {e.disponiveis.length > 0 && (
        <ul class="atualizacoes-lista">
          {e.disponiveis.map((d) => (
            <li key={d.id}>
              <span>{t('castelo.motor.atualizacoes.nova', { nome: nome(d.id), para: d.para, de: d.de })}</span>
              <button type="button" class="botao pequeno principal" disabled={ocupado !== null || andamentos.has(d.id)} onClick={() => void atualizar(d.id)}>
                {t(ocupado === d.id || andamentos.has(d.id) ? 'castelo.motor.instalando' : 'castelo.motor.atualizacoes.atualizar')}
              </button>
              {(ocupado === d.id || andamentos.has(d.id)) && <BarraDoAndamento t={t} app={d.id} nome={nome(d.id)} idioma={idioma} />}
            </li>
          ))}
        </ul>
      )}
      {pronto && <p class="aviso-ok">{t('castelo.motor.atualizacoes.vale', { nome: nome(pronto) })}</p>}
      {erro && (
        <p class="erro" role="alert">
          {erro}
        </p>
      )}
      {e.voltas.map((v) => (
        <p key={v.id} class="dica" data-teste="volta-motor">
          {t('castelo.motor.atualizacoes.voltou', { nome: nome(v.id), falhou: v.falhou, versao: v.versao })}
        </p>
      ))}
      {p.midias && p.escolherMidia && <MidiasNoMotor t={t} nome={nome} idioma={idioma} manual={e.modo === 'manual'} />}
    </section>
  );
}

/** O nome de um item na tela. */
function nomeDoItem(t: T, item: string, nome: (id: string) => string): string {
  const [, programa, sistema, app] = ITEM.exec(item) ?? [];
  if (app) return nome(app);
  return programa ? t(`castelo.motor.midia.item.${programa}`, { sistema: sistema === 'windows' ? 'Windows' : 'Linux' }) : t(item === 'writer-os-imagem' ? 'castelo.motor.midia.item.imagem' : 'castelo.motor.midia.item.writer_os');
}

/** O que está acontecendo com uma mídia, em palavras, e a barra enquanto grava. */
function SituacaoNaMidia({ t, m, nome, idioma }: { t: T; m: MidiaNaTela; nome: (id: string) => string; idioma: string }) {
  const v = { item: nomeDoItem(t, m.item ?? 'writer-os', nome), versao: m.versao ?? '' };
  const lista = m.situacao === 'em-dia' ? m.levados.map((l) => `${nomeDoItem(t, l.item, nome)} ${l.versao}`) : m.itens.map((x) => nomeDoItem(t, x, nome));
  if (m.situacao === 'livre') return null;
  if (m.situacao === 'erro') {
    return (
      <p class="erro" role="alert">
        {t(ERROS_DA_MIDIA[m.erro ?? 'falhou'])}
      </p>
    );
  }
  if (m.situacao !== 'levando') {
    return (
      <p class={m.situacao === 'em-dia' ? 'aviso-ok' : 'dica'} role="status">
        {t(m.situacao === 'em-dia' ? 'castelo.motor.midia.em_dia' : 'castelo.motor.midia.esperando', { lista: lista.join(', ') })}
      </p>
    );
  }
  const pct = m.total > 0 ? Math.min(100, Math.floor((m.feito / m.total) * 100)) : 0;
  const texto = m.total > 0 ? t('castelo.motor.midia.levando', { ...v, feito: tamanhoEmMB(m.feito, idioma) ?? '', total: tamanhoEmMB(m.total, idioma) ?? '' }) : t('castelo.motor.midia.comecando', v);
  return (
    <div class="andamento-motor">
      <span>{texto}</span>
      <span aria-hidden="true">{pct}%</span>
      <div class="ekf-barra" role="progressbar" aria-label={m.nome} aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct} aria-valuetext={`${pct}%. ${texto}`}>
        <span style={{ width: `${pct}%` }} />
      </div>
    </div>
  );
}

/** O que vai para uma mídia: cada programa e cada app com a versão, o tamanho e a soma do que está marcado. */
function EscolhaDaMidia({ t, m, nome, idioma, gravar, cancelar }: { t: T; m: MidiaNaTela; nome: (id: string) => string; idioma: string; gravar: (itens: string[]) => void; cancelar: () => void }) {
  const [opcoes, setOpcoes] = useState<OpcaoDaMidia[] | null | 'vendo'>('vendo');
  const [marcados, setMarcados] = useState<ReadonlySet<string>>(() => new Set(m.itens.length ? m.itens : SO_WRITER_OS));
  const caixa = useRef<HTMLDivElement>(null);
  const ver = async () => {
    setOpcoes('vendo');
    setOpcoes(lerOpcoesDaMidia(await ponte!.opcoesDaMidia!().catch(() => null)));
  };
  useEffect(() => void ver(), []);
  // a lista chegou: quem usa o teclado segue nela
  useEffect(() => {
    if (opcoes !== 'vendo') caixa.current?.querySelector<HTMLElement>('input, button')?.focus();
  }, [opcoes]);
  if (opcoes === 'vendo') {
    return (
      <p class="dica" role="status">
        {t('castelo.motor.midia.escolha.carregando')}
      </p>
    );
  }
  if (!opcoes) {
    return (
      <div class="andamento-motor-erro" ref={caixa}>
        <p role="alert">{t('castelo.motor.midia.escolha.sem_rede')}</p>
        <button type="button" class="botao pequeno" onClick={() => void ver()}>
          {t('castelo.motor.andamento.tentar')}
        </button>
        <button type="button" class="botao pequeno" onClick={cancelar}>
          {t('nucleo.cancelar')}
        </button>
      </div>
    );
  }
  // o castelo é a tela do próprio Desktop e vai junto com ele; o que já estava escolhido e não se achou agora continua à vista
  const linhas = new Map<string, OpcaoDaMidia | null>(opcoes.filter((o) => o.item !== 'app-castelo').map((o) => [o.item, o]));
  for (const i of m.itens) if (!linhas.has(i)) linhas.set(i, null);
  const marcar = (item: string, sim: boolean) => {
    const novos = new Set(marcados);
    if (sim) novos.add(item);
    else novos.delete(item);
    setMarcados(novos);
  };
  const vao = [...linhas.keys()].filter((i) => marcados.has(i));
  const total = vao.reduce((n, i) => n + (linhas.get(i)?.tamanho ?? 0), 0);
  const grupo = (titulo: string, itens: string[]) =>
    itens.length > 0 && (
      <fieldset>
        <legend>{titulo}</legend>
        {itens.map((i) => {
          const o = linhas.get(i);
          return (
            <label key={i} class="midias-item">
              <input type="checkbox" data-item={i} checked={marcados.has(i)} onChange={(e) => marcar(i, e.currentTarget.checked)} />
              <span>
                {nomeDoItem(t, i, nome)} {o?.versao}
              </span>
              <span class="dica">{o ? tamanhoEmMB(o.tamanho, idioma) : t('castelo.motor.midia.escolha.indisponivel')}</span>
            </label>
          );
        })}
      </fieldset>
    );
  const ids = [...linhas.keys()];
  return (
    <div class="midias-escolha" role="group" aria-label={t('castelo.motor.midia.escolha')} data-teste="midia-escolha" ref={caixa}>
      <p>{t('castelo.motor.midia.escolha')}</p>
      {grupo(t('castelo.motor.midia.escolha.programas'), ids.filter((i) => !i.startsWith('app-')))}
      {grupo(t('castelo.motor.midia.escolha.apps'), ids.filter((i) => i.startsWith('app-')))}
      <p class="dica">{t('castelo.motor.midia.escolha.apps.dica')}</p>
      <p role="status" data-teste="midia-total">
        {t('castelo.motor.midia.escolha.total', { total: vao.length ? (tamanhoEmMB(total, idioma) ?? '') : '0 MB' })}
      </p>
      <span class="midias-botoes">
        <button type="button" class="botao pequeno principal" data-teste="midia-gravar" disabled={!vao.length} onClick={() => gravar(vao)}>
          {t('castelo.motor.midia.escolha.gravar')}
        </button>
        <button type="button" class="botao pequeno" onClick={cancelar}>
          {t('nucleo.cancelar')}
        </button>
      </span>
    </div>
  );
}

/**
 * As atualizações numa mídia USB (30/12/2026; docs/ATUALIZACOES.md §9): a pessoa escolhe a mídia e o que vai nela uma vez, e
 * o Desktop a mantém em dia sozinho. O caminho no disco nunca chega aqui, só o nome e um id.
 */
function MidiasNoMotor({ t, nome, idioma, manual }: { t: T; nome: (id: string) => string; idioma: string; manual: boolean }) {
  const p = ponte!;
  const [escolhendo, setEscolhendo] = useState<string | null>(null);
  const [olhando, setOlhando] = useState(true);
  const [ocupada, setOcupada] = useState<string | null>(null);
  const [perguntando, setPerguntando] = useState<string | null>(null);
  useEffect(() => {
    let vivo = true;
    void p.midias!(true)
      .then((m) => {
        midias = lerMidias(m);
        mudou();
      }, () => undefined)
      .finally(() => vivo && setOlhando(false));
    return () => {
      vivo = false;
    };
  }, []);
  // a escolha fechou: quem usa o teclado volta ao botão da mesma mídia, que muda de nome quando ela passa a ser usada
  const caixa = useRef<HTMLDivElement>(null);
  const voltarA = useRef<string | null>(null);
  useEffect(() => {
    if (escolhendo || ocupada || !voltarA.current) return;
    const i = midias.findIndex((m) => m.id === voltarA.current);
    voltarA.current = null;
    caixa.current?.querySelectorAll('li')[i]?.querySelector<HTMLElement>('[data-teste="midia-usar"], [data-teste="midia-mudar"]')?.focus();
  }, [escolhendo, ocupada]);
  const fechar = (id: string) => {
    voltarA.current = id;
    setEscolhendo(null);
  };
  const fazer = async (id: string, f: ((id: string) => Promise<unknown>) | undefined) => {
    setPerguntando(null);
    setEscolhendo(null);
    setOcupada(id);
    try {
      await f?.(id);
    } catch {
      // o que aconteceu vem no estado da mídia
    } finally {
      setOcupada(null);
    }
  };
  return (
    <div class="midias-motor" aria-busy={olhando} data-teste="midias-motor" ref={caixa}>
      <h3>{t('castelo.motor.midia.titulo')}</h3>
      <p>{t('castelo.motor.midia.texto')}</p>
      <p class="dica">{t('castelo.motor.midia.pasta')}</p>
      {manual && <p class="dica">{t('castelo.motor.midia.manual')}</p>}
      {midias.length === 0 && (
        <p class="dica" role="status" data-teste="midias-nenhuma">
          {t(olhando ? 'castelo.motor.midia.olhando' : 'castelo.motor.midia.nenhuma')}
        </p>
      )}
      {midias.length > 0 && (
        <ul class="atualizacoes-lista">
          {midias.map((m) => (
            <li key={m.id} data-teste="midia" data-situacao={m.situacao}>
              <strong>{m.nome}</strong>
              <span class="midias-botoes">
                {m.situacao === 'livre' && (
                  <button type="button" class="botao pequeno principal" data-teste="midia-usar" disabled={ocupada !== null || escolhendo === m.id} onClick={() => (p.opcoesDaMidia ? setEscolhendo(m.id) : void fazer(m.id, p.escolherMidia))}>
                    {t('castelo.motor.midia.usar')}
                  </button>
                )}
                {m.situacao === 'erro' && (
                  <button type="button" class="botao pequeno" disabled={ocupada !== null} onClick={() => void fazer(m.id, (id) => p.escolherMidia!(id))}>
                    {t('castelo.motor.andamento.tentar')}
                  </button>
                )}
                {m.situacao !== 'livre' && p.opcoesDaMidia && (
                  <button type="button" class="botao pequeno" data-teste="midia-mudar" disabled={ocupada !== null || escolhendo === m.id} onClick={() => (setPerguntando(null), setEscolhendo(m.id))}>
                    {t('castelo.motor.midia.mudar')}
                  </button>
                )}
                {m.situacao !== 'livre' && perguntando !== m.id && (
                  <button type="button" class="botao pequeno" data-teste="midia-parar" disabled={ocupada !== null} onClick={() => (setEscolhendo(null), setPerguntando(m.id))}>
                    {t('castelo.motor.midia.parar')}
                  </button>
                )}
              </span>
              <div class="midias-situacao">
                {perguntando === m.id ? (
                  <div class="andamento-motor-erro" role="group" aria-label={t('castelo.motor.midia.parar')}>
                    <p>{t('castelo.motor.midia.parar.pergunta')}</p>
                    <button type="button" class="botao pequeno" data-teste="midia-parar-sim" onClick={() => void fazer(m.id, p.largarMidia)}>
                      {t('castelo.motor.midia.parar.sim')}
                    </button>
                    <button type="button" class="botao pequeno" onClick={() => setPerguntando(null)}>
                      {t('nucleo.cancelar')}
                    </button>
                  </div>
                ) : (
                  <SituacaoNaMidia t={t} m={m} nome={nome} idioma={idioma} />
                )}
                {escolhendo === m.id && <EscolhaDaMidia t={t} m={m} nome={nome} idioma={idioma} gravar={(itens) => (fechar(m.id), void fazer(m.id, (id) => p.escolherMidia!(id, itens)))} cancelar={() => fechar(m.id)} />}
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
/**
 * "Abrir arquivo .ekfr" no modo normal do Ekfrase Desktop (D2): o diálogo do sistema é do processo principal, que lê o
 * envelope, acha no registro o app dono e entrega o arquivo a ele (a janela dele abre ou vem para a frente). Aqui só se
 * mostra o que aconteceu: o app que abriu, ou por que não abriu (e qual app abre).
 */
export function AbrirArquivoNoMotor({ t, nome }: { t: T; nome: (id: string) => string }) {
  const [recado, setRecado] = useState<{ texto: string; erro: boolean } | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const p = ponte;
  // D2c: o .ekfr do duplo clique que não abriu chega como recado (ao abrir a página e a cada aviso do Motor)
  useEffect(() => {
    if (!p?.recadoDoArquivo) return;
    const pedir = () => void p.recadoDoArquivo!().then((r) => r && mostrar(r as Resultado), () => undefined);
    pedir();
    return p.aoRecado?.(pedir);
  }, [p]);
  if (!p?.abrirArquivo) return null;
  type Resultado = { ok?: unknown; motivo?: unknown; app?: unknown; erro?: unknown };
  const abrir = async () => {
    setOcupado(true);
    setRecado(null);
    const r = (await p.abrirArquivo!().catch(() => null)) as Resultado | null;
    setOcupado(false);
    mostrar(r);
  };
  function mostrar(r: Resultado | null): void {
    if (!r || r.motivo === 'cancelou') return;
    const app = typeof r.app === 'string' && ID.test(r.app) ? r.app : '';
    if (r.ok === true) return setRecado({ texto: t('castelo.motor.arquivo.abriu', { nome: nome(app) }), erro: false });
    if (r.motivo === 'importar') return setRecado({ texto: t('castelo.motor.arquivo.importar', { nome: nome(app) }), erro: false });
    if (r.motivo === 'nao-instalado') return setRecado({ texto: t('castelo.motor.arquivo.nao_instalado', { nome: nome(app) }), erro: true });
    // D4: o atalho de um app que saiu
    if (r.motivo === 'atalho' && app) return setRecado({ texto: t('castelo.motor.arquivo.atalho', { nome: nome(app) }), erro: true });
    if (r.motivo === 'grande' || r.motivo === 'ilegivel') return setRecado({ texto: t(`castelo.motor.arquivo.${r.motivo}`), erro: true });
    if (r.motivo === 'versao-nova' || r.erro === 'envelope-novo') return setRecado({ texto: t('castelo.motor.arquivo.versao_nova', { nome: app ? nome(app) : 'Ekfrase' }), erro: true });
    if (r.motivo === 'arquivo' && typeof r.erro === 'string' && /^[a-z-]{1,40}$/.test(r.erro)) return setRecado({ texto: t(`castelo.arquivo.erro.${r.erro}`), erro: true });
    if (r.motivo === 'app-desconhecido' || r.motivo === 'tipo-desconhecido') return setRecado({ texto: t(`castelo.arquivo.erro.${r.motivo}`, { app }), erro: true });
    setRecado({ texto: t('castelo.motor.arquivo.ilegivel'), erro: true });
  }
  return (
    <div class="abrir-arquivo">
      <button type="button" class="botao" data-teste="motor-abrir-arquivo" disabled={ocupado} aria-busy={ocupado} onClick={() => void abrir()}>
        {t('castelo.motor.arquivo.botao')}
      </button>
      {recado && (
        <p class={recado.erro ? 'erro' : 'aviso-ok'} role="status">
          {recado.texto}
        </p>
      )}
    </div>
  );
}

// ---------- a tela dos apps (D2b) ----------

/** O tamanho em MB, com uma casa (o idioma da página); `null` = nada. */
export function tamanhoEmMB(bytes: number | null, idioma: string): string | null {
  if (bytes === null) return null;
  const mb = Math.max(bytes / 1_000_000, 0.1);
  return `${mb.toLocaleString(idioma, { minimumFractionDigits: 1, maximumFractionDigits: 1 })} MB`;
}

/**
 * Os apps do Ekfrase Desktop, como no Creative Cloud (D2b): no menu do Desktop e na lista `/apps` do modo normal. Cada app
 * com a versão, o tamanho e os botões: Instalar (do Release ou da pasta; o Motor confere o lacre e o pacote), Abrir,
 * Atualizar (há versão nova) e Desinstalar (pergunta antes, com "Guardar meus dados" marcado). O castelo é a casa: fica.
 */
export function AppsNoMotor({ t, nome, idioma }: { t: T; nome: (id: string) => string; idioma: string }) {
  const l = useListaDoMotor();
  const [ocupado, setOcupado] = useState<string | null>(null);
  const [recado, setRecado] = useState<{ texto: string; erro: boolean } | null>(null);
  const [tirando, setTirando] = useState<string | null>(null);
  // D5: o erro de um app fica na linha dele, no lugar da barra, com o "Tentar de novo"
  const [falha, setFalha] = useState<{ id: string; texto: string; repetir: () => void } | null>(null);
  const [reiniciando, setReiniciando] = useState(false);
  const [buscando, setBuscando] = useState(false);
  if (!ponte) return null;
  const p = ponte;
  // D4: sem a lista do Release (o primeiro uso), a tela diz o que está acontecendo, nunca uma lista vazia calada
  const semLista = buscando ? 'procurando' : (atualizacoes?.semLista ?? null);
  const daPasta = l.apps.some((a) => a.versao === null && a.oferta !== null);
  const procurar = async (): Promise<void> => {
    setBuscando(true);
    try {
      await p.procurar();
    } catch {
      // o estado que volta do Motor diz o que houve
    } finally {
      setBuscando(false);
      await lerDoMotor();
    }
  };
  const fazer = async (id: string, f: () => Promise<unknown>, ok: string): Promise<void> => {
    setRecado(null);
    setFalha(null);
    setOcupado(id);
    let r: { ok?: unknown; motivo?: unknown } = {};
    try {
      r = ((await f()) ?? {}) as typeof r;
    } catch {
      r = { ok: false, motivo: 'id' };
    }
    setOcupado(null);
    await lerDoMotor();
    if (r.ok === true) return setRecado({ texto: t(ok, { nome: nome(id) }), erro: false });
    const chave = r.motivo === 'sem-rede' ? 'castelo.motor.apps.sem_rede' : typeof r.motivo === 'string' && r.motivo in ERROS ? ERROS[r.motivo as MotivoDaRecusa] : ERROS.id;
    setFalha({ id, texto: t(chave, { nome: nome(id) }), repetir: () => void fazer(id, f, ok) });
  };
  const programa = atualizacoes?.programa;
  const reiniciar = async (): Promise<void> => {
    setReiniciando(true);
    try {
      await p.reiniciarPrograma!();
    } catch {
      // o estado que volta do Motor diz o que houve
    } finally {
      setReiniciando(false);
      await lerDoMotor();
    }
  };
  const abrir = (id: string) => void p.abrir(id, `/${id}/app`).catch(() => false);
  return (
    <section class="apps-motor" aria-label={t('castelo.motor.apps.titulo')} aria-busy={semLista === 'procurando'} data-teste="apps-motor">
      {programa?.situacao === 'pronta' && programa.nova && p.reiniciarPrograma && (
        <div class="apps-motor-faixa" role="status" data-teste="faixa-reiniciar">
          <span>{t('castelo.motor.atualizacoes.desktop.pronta', { para: programa.nova })}</span>
          <button type="button" class="botao pequeno" data-teste="faixa-reiniciar-botao" disabled={reiniciando} onClick={() => void reiniciar()}>
            {t('castelo.motor.atualizacoes.desktop.reiniciar')}
          </button>
        </div>
      )}
      {midias
        .filter((m) => m.situacao === 'levando' || m.situacao === 'em-dia')
        .map((m) => (
          <div key={m.id} class="apps-motor-faixa faixa-midia" data-teste="faixa-midia">
            <strong>{m.nome}</strong>
            <SituacaoNaMidia t={t} m={m} nome={nome} idioma={idioma} />
          </div>
        ))}
      {semLista === 'procurando' && (
        <p class="dica apps-motor-procurando" role="status" data-teste="apps-motor-procurando">
          <span class="apps-motor-roda" aria-hidden="true" />
          {t('castelo.motor.apps.procurando')}
        </p>
      )}
      {semLista !== null && semLista !== 'procurando' && (
        <div class="apps-motor-sem-lista" data-teste={`apps-motor-${semLista}`}>
          <p class={semLista === 'manual' ? 'dica' : 'erro'} role="status">
            {t(semLista === 'manual' ? 'castelo.motor.apps.manual' : semLista === 'catalogo' ? 'castelo.motor.apps.erro_catalogo' : daPasta ? 'castelo.motor.apps.sem_rede_pasta' : 'castelo.motor.apps.sem_rede_lista')}
          </p>
          <button type="button" class="botao pequeno" data-teste="apps-motor-procurar" onClick={() => void procurar()}>
            {t('castelo.motor.atualizacoes.procurar')}
          </button>
        </div>
      )}
      {l.apps.length === 0 && semLista === null && <p class="dica">{t('castelo.motor.apps.vazio')}</p>}
      <ul class="apps-motor-lista">
        {l.apps.map((a) => {
          const tamanho = tamanhoEmMB(a.tamanho, idioma);
          const versao = a.versao ?? a.oferta ?? '';
          // o Motor também atualiza sozinho (o modo automático): a barra aparece e os botões travam do mesmo jeito
          const andando = ocupado === a.id || andamentos.has(a.id);
          return (
            <li key={a.id} class="painel" data-teste={`app-motor-${a.id}`}>
              <div class="apps-motor-nome">
                <h3>{nome(a.id)}</h3>
                <small>
                  {t(a.versao === null ? 'castelo.motor.apps.para_instalar' : 'castelo.motor.apps.instalado', { versao, tamanho: tamanho ?? '' })}
                  {a.versao !== null && a.oferta !== null && ` · ${t('castelo.motor.apps.nova', { versao: a.oferta })}`}
                </small>
                {a.casa && <small>{t('castelo.motor.apps.casa')}</small>}
              </div>
              <div class="acoes">
                {a.versao === null && (
                  <button type="button" class="botao pequeno principal" disabled={ocupado !== null || andando} aria-busy={andando} onClick={() => void fazer(a.id, () => p.instalar(a.id), 'castelo.motor.apps.instalou')}>
                    {t(andando ? 'castelo.motor.instalando' : 'castelo.motor.instalar')}
                  </button>
                )}
                {a.versao !== null && a.oferta !== null && (
                  <button type="button" class="botao pequeno principal" disabled={ocupado !== null || andando} aria-busy={andando} onClick={() => void fazer(a.id, () => p.atualizar(a.id), 'castelo.motor.atualizacoes.vale')}>
                    {t(andando ? 'castelo.motor.instalando' : 'castelo.motor.atualizacoes.atualizar')}
                  </button>
                )}
                {a.versao !== null && !a.casa && (
                  <button type="button" class="botao pequeno" disabled={andamentos.get(a.id)?.fase === 'tirando'} onClick={() => abrir(a.id)}>
                    {t('castelo.motor.balcao.abrir')}
                  </button>
                )}
                {a.versao !== null && !a.casa && p.desinstalar && (
                  <button type="button" class="botao pequeno" disabled={ocupado !== null || andando} onClick={() => setTirando(a.id)}>
                    {t('castelo.motor.apps.desinstalar')}
                  </button>
                )}
              </div>
              {andando && <BarraDoAndamento t={t} app={a.id} nome={nome(a.id)} idioma={idioma} />}
              {!andando && falha?.id === a.id && (
                <div class="andamento-motor-erro" data-teste={`falha-${a.id}`}>
                  <p class="erro" role="alert">
                    {falha.texto}
                  </p>
                  <button type="button" class="botao pequeno" disabled={ocupado !== null} onClick={falha.repetir}>
                    {t('castelo.motor.andamento.tentar')}
                  </button>
                </div>
              )}
            </li>
          );
        })}
      </ul>
      {p.gravador && (
        <div class="apps-motor-ferramenta painel" data-teste="gravador-no-motor">
          <div class="apps-motor-nome">
            <h3>{t('castelo.motor.gravador.titulo')}</h3>
            <small>{t('castelo.motor.gravador.texto')}</small>
          </div>
          <div class="acoes">
            <button type="button" class="botao pequeno" onClick={() => void p.gravador!().catch(() => false)}>
              {t('castelo.motor.gravador.abrir')}
            </button>
          </div>
        </div>
      )}
      {recado && (
        <p class={recado.erro ? 'erro' : 'aviso-ok'} role="status">
          {recado.texto}
        </p>
      )}
      {tirando && (
        <Desinstalar
          t={t}
          id={tirando}
          nome={nome(tirando)}
          fechar={() => setTirando(null)}
          confirmar={(guardar) => {
            const id = tirando;
            setTirando(null);
            void fazer(id, async () => ({ ok: (await p.desinstalar!(id, guardar)) === true }), guardar ? 'castelo.motor.apps.saiu' : 'castelo.motor.apps.saiu_tudo');
          }}
        />
      )}
    </section>
  );
}

/** A pergunta antes de desinstalar (D2b): "Guardar meus dados" marcado; a pasta dos textos do Writer nunca sai. */
function Desinstalar({ t, id, nome, fechar, confirmar }: { t: T; id: string; nome: string; fechar: () => void; confirmar: (guardar: boolean) => void }) {
  const [guardar, setGuardar] = useState(true);
  const caixa = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    caixa.current?.querySelector<HTMLElement>('input')?.focus();
    const tecla = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.preventDefault();
      e.stopPropagation();
      fechar();
    };
    addEventListener('keydown', tecla, true);
    return () => removeEventListener('keydown', tecla, true);
  }, []);
  return (
    <div class="balcao-motor-fundo" onClick={(e) => e.target === e.currentTarget && fechar()}>
      <section ref={caixa} class="balcao-motor painel" role="dialog" aria-modal="true" aria-labelledby="desinstalar-titulo" data-teste="desinstalar-motor">
        <h2 id="desinstalar-titulo">{t('castelo.motor.apps.desinstalar.titulo', { nome })}</h2>
        <p>{t('castelo.motor.apps.desinstalar.texto', { nome })}</p>
        <label class="modo-motor">
          <input type="checkbox" checked={guardar} data-teste="desinstalar-guardar" onChange={(e) => setGuardar(e.currentTarget.checked)} />
          <span>
            <strong>{t('castelo.motor.apps.desinstalar.guardar')}</strong>
            <small>{t('castelo.motor.apps.desinstalar.guardar.texto')}</small>
          </span>
        </label>
        {id === 'writer' && <p class="dica">{t('castelo.motor.apps.desinstalar.writer')}</p>}
        <div class="acoes">
          <button type="button" class="botao principal" data-teste="desinstalar-confirmar" onClick={() => confirmar(guardar)}>
            {t('castelo.motor.apps.desinstalar')}
          </button>
          <button type="button" class="botao" onClick={fechar}>
            {t('castelo.fechar')}
          </button>
        </div>
      </section>
    </div>
  );
}
