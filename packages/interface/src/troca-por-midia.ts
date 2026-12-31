// SPDX-License-Identifier: MPL-2.0

/**
 * A TROCA POR UMA MÍDIA (M1, `docs/ARQUITETURA.md` §7.6.1), entre a tela (`PorMidia.tsx`) e o `por-midia.ts`. Uma por página.
 *
 * - **Os apps se oferecem** (`oferecerApp`): a página do Writer tem dois (o Writer e as notas), as outras um. `abrir` só é chamado na hora
 *   de trocar, porque há app que não fica com tudo aberto (a Biblioteca).
 * - **No Ekfrase Desktop e no Writer OS** (`window.ekfraseMidia`), a mídia que a pessoa escolheu é trocada sozinha: ao ser ligada, ao abrir o
 *   app e, com ela ligada, a cada minuto se algo mudou. Primeiro traz, depois leva, e só então a tela diz que já pode tirar.
 * - **No site**, a página só abre e baixa arquivos quando a pessoa manda.
 * - **O arquivo de cada aparelho tem nome fixo** na mídia escolhida (`ekfrase-<app>-<aparelho>.ekfr`): o novo substitui o de antes, e ele
 *   leva tudo o que os outros ainda não provaram ter.
 */
import { bytesToHex, utf8ToBytes } from '@noble/hashes/utils.js';
import { sha256 } from '@noble/hashes/sha2.js';
import type { PedidoDeEntrada } from '@ekfrase/identidade';
import { lerPacote, marcaDoApp, oQueEh, type AppNaMidia, type PacoteLido } from '@ekfrase/transporte';
import { gravarTexto, lerTexto } from './aparelho.ts';
import * as chaves from './chaves.ts';
import type { NucleoDoNavegador } from './nucleo-no-navegador.ts';
import {
  abrirSemInternet,
  aprovarEntrada,
  contaPorMidia,
  esquecerPedido,
  entrarPelasPalavras,
  entregarOsQueFaltam,
  esteSaiuDaConta,
  foiCancelado,
  levarParaAMidia,
  marcaDaConta,
  ouCancelar,
  pedidoEsperando,
  receberEntrada,
  trazerDaMidia,
  type AppDaMidia,
  type ArquivoPronto,
  type OpcoesDeAprovar,
  type TrouxeDaMidia,
} from './por-midia.ts';
import { aoMudarConta, contaAtual, eu, type Conta, type Resposta } from './ponte.ts';

const GRAVADO_POR = 'ekfrase-midia@1';
const falha = (erro: string): { ok: false; erro: string } => ({ ok: false, erro });

// ---------- o computador (o Ekfrase Desktop e o Writer OS) ----------

export interface ArquivoNaMidia {
  readonly nome: string;
  readonly tamanho: number;
  readonly mudou: number;
}

export interface MidiaLigada {
  readonly id: string;
  readonly nome: string;
  /** A pessoa escolheu esta mídia (ela tem a pasta `Ekfrase/sincronia/`). */
  readonly escolhida: boolean;
  readonly arquivos: readonly ArquivoNaMidia[];
}

/** `window.ekfraseMidia`: quem põe é o preload (`sistema/writer-os/casca/src/motor/ponte-dos-textos.ts`). */
export interface PonteDaMidia {
  midias(reler?: boolean): Promise<readonly MidiaLigada[]>;
  escolher(id: string): Promise<boolean>;
  largar(id: string): Promise<boolean>;
  ler(id: string, nome: string): Promise<Uint8Array | null>;
  gravar(id: string, nome: string, bytes: Uint8Array): Promise<'ok' | 'sem-espaco' | 'saiu' | 'falhou'>;
  apagar(id: string, nome: string): Promise<boolean>;
  aoMudar(f: (midias: readonly MidiaLigada[]) => void): () => void;
}

export const ponteDaMidia = (): PonteDaMidia | null => (globalThis as { ekfraseMidia?: PonteDaMidia }).ekfraseMidia ?? null;

// ---------- os apps desta página ----------

export interface AppDaTroca extends AppDaMidia {
  /** Este aparelho sabe pela nuvem os fins definitivos? */
  temNuvem(): boolean;
  /** O servidor passou a conhecer um aparelho: a troca com a nuvem de novo. */
  trocarDeNovo(): void;
}

export interface AppOferecido {
  readonly app: string;
  /** `null` = agora não dá (as chaves não estão abertas aqui). */
  abrir(): Promise<{ readonly troca: AppDaTroca; soltar(): Promise<void> } | null>;
}

/** O núcleo de um app como a troca o usa. */
export function paraATroca(nucleo: { paraAMidia(): AppNaMidia; readonly temNuvem: boolean; trocarDeNovo(): unknown }, nav: Pick<NucleoDoNavegador, 'conhecer'>): AppDaTroca {
  return { ...nucleo.paraAMidia(), conhecer: (a) => nav.conhecer(a), temNuvem: () => nucleo.temNuvem, trocarDeNovo: () => void nucleo.trocarDeNovo() };
}

/** O app que fica aberto enquanto a página está. */
export const sempreAberto = (troca: AppDaTroca): AppOferecido => ({ app: troca.app, abrir: async () => ({ troca, soltar: async () => undefined }) });

const ofertas = new Map<string, AppOferecido>();
const ouvintes = new Set<() => void>();

export function oferecerApp(o: AppOferecido): () => void {
  ofertas.set(o.app, o);
  void usarOsQueEsperam();
  acordar();
  avisar();
  return () => {
    if (ofertas.get(o.app) !== o) return;
    ofertas.delete(o.app);
    avisar();
  };
}

export const appsOferecidos = (): readonly string[] => [...ofertas.keys()];

/** Uma troca por vez nesta página, e uma por app entre as abas e as janelas. */
let fila: Promise<unknown> = Promise.resolve();
function naVez<T>(f: () => Promise<T>): Promise<T> {
  const r = fila.then(f);
  fila = r.catch(() => undefined);
  return r;
}

function comApp<T>(app: string, f: (a: AppDaTroca, vale: () => boolean) => Promise<T>): Promise<T | null> {
  const o = ofertas.get(app);
  if (!o) return Promise.resolve(null);
  const fazer = async (): Promise<T | null> => {
    const a = await o.abrir();
    if (!a) return null;
    try {
      // a página pode ter fechado o app no meio (saiu da conta): o que se leu dele depois disso não vale
      return await f(a.troca, () => ofertas.get(app) === o);
    } finally {
      await a.soltar();
    }
  };
  const travas = (globalThis.navigator as Navigator | undefined)?.locks;
  return travas ? (travas.request(`ekfrase-troca-${app}`, fazer) as Promise<T | null>) : fazer();
}

// ---------- levar e trazer (o site e os botões) ----------

/** O arquivo de um app. `tudo` = também o que os outros aparelhos já têm (para um aparelho novo). */
export const levarApp = (app: string, tudo = false): Promise<Resposta<{ arquivo: ArquivoPronto }>> =>
  naVez(async () => (await comApp(app, (a, vale) => levarDe(a, vale, tudo))) ?? falha('sem_aparelho'));

async function levarDe(a: AppDaTroca, vale: () => boolean, tudo: boolean): Promise<Resposta<{ arquivo: ArquivoPronto }>> {
  const r = await levarParaAMidia(a, { gravadoPor: GRAVADO_POR, temNuvem: a.temNuvem(), tudo });
  return vale() ? r : falha('sem_aparelho');
}

export type Trouxe = TrouxeDaMidia & { readonly app: string };

/** Aplica um pacote no app dele, se ele estiver nesta página (`outro_app`, com `app`, se não estiver). */
export async function trazerPacote(bytes: Uint8Array): Promise<Resposta<Trouxe>> {
  const l = lerPacote(bytes);
  if (!l.ok) return falha(l.erro);
  const { app } = l.pacote;
  if (!ofertas.has(app)) return { ok: false, erro: 'outro_app', app };
  return naVez(async () => (await comApp(app, (a) => trazerPara(a, bytes))) ?? falha('sem_aparelho'));
}

async function trazerPara(a: AppDaTroca, bytes: Uint8Array): Promise<Resposta<Trouxe>> {
  const r = await trazerDaMidia(bytes, a);
  if (!r.ok) return r;
  if (r.entregue && a.temNuvem()) a.trocarDeNovo();
  // quem entrou pelas 12 palavras fica sabendo aqui qual é a conta
  const c = contaAtual();
  const daMidia = contaPorMidia();
  if (daMidia && !c.carregando && c.semServidor && c.conta?.id !== daMidia.conta.id) void eu(true);
  return { ...r, app: a.app };
}

/** Os pacotes que a pessoa abriu junto com a entrada: esperam o app abrir. */
let esperando: Uint8Array[] = [];
const aoTrazer = new Set<(r: Resposta<Trouxe>) => void>();

export function aoTrazerOsQueEsperam(f: (r: Resposta<Trouxe>) => void): () => void {
  aoTrazer.add(f);
  return () => void aoTrazer.delete(f);
}

async function usarOsQueEsperam(): Promise<void> {
  const agora = esperando;
  esperando = [];
  for (const b of agora) {
    const r = await trazerPacote(b);
    if (!r.ok && (r.erro === 'outro_app' || r.erro === 'sem_aparelho')) esperando.push(b);
    else for (const f of [...aoTrazer]) f(r);
  }
}

// ---------- entrar ----------

/** Um arquivo que a pessoa abriu, já reconhecido. */
export type Aberto =
  | { readonly tipo: 'pacote'; readonly bytes: Uint8Array }
  | { readonly tipo: 'pedido'; readonly pedido: PedidoDeEntrada; readonly nome: string }
  | { readonly tipo: 'resposta'; readonly resposta: unknown }
  | { readonly tipo: 'nenhum'; readonly erro: string };

export function reconhecer(bytes: Uint8Array): Aberto {
  const a = oQueEh(bytes);
  if (a.tipo === 'pacote') return { tipo: 'pacote', bytes };
  if (a.tipo === 'pedido') return { tipo: 'pedido', pedido: a.pedido, nome: a.ficha.nome };
  return a;
}

/** A resposta chegou. Os pacotes que vieram junto entram assim que o app abrir. */
export async function entrarComResposta(resposta: unknown, pacotes: readonly Uint8Array[] = []): Promise<Resposta> {
  const r = await receberEntrada(resposta);
  if (!r.ok) return r;
  esperando.push(...pacotes);
  await eu(true);
  return { ok: true };
}

export async function entrarComPalavras(palavras: string, pacotes: readonly Uint8Array[] = []): Promise<Resposta<{ conferido: boolean }>> {
  const lidos: PacoteLido[] = [];
  for (const b of pacotes) {
    const l = lerPacote(b);
    if (l.ok) lidos.push(l.pacote);
  }
  // o que declara mais gerações primeiro: é o que deixa ler mais
  lidos.sort((a, b) => Object.keys(b.caixas?.declaracoes ?? {}).length - Object.keys(a.caixas?.declaracoes ?? {}).length);
  const r = await entrarPelasPalavras(palavras, lidos[0] ? { pacote: lidos[0] } : {});
  if (!r.ok) return r;
  esperando.push(...pacotes);
  await eu(true);
  return { ok: true, conferido: r.conferido };
}

// ---------- a troca sozinha (o Desktop e o Writer OS) ----------

export type FaseDaMidia = 'parada' | 'trocando' | 'pronta' | 'sem-espaco' | 'falhou' | 'este_saiu';

export interface MidiaNaTela extends MidiaLigada {
  readonly fase: FaseDaMidia;
  /** Quantos arquivos de outros aparelhos entraram desde que ela foi ligada. */
  readonly trouxe: number;
}

export interface PedidoNaMidia {
  readonly midia: string;
  readonly arquivo: string;
  readonly pedido: PedidoDeEntrada;
  /** O nome do aparelho que pede. */
  readonly nome: string;
}

export interface EstadoDaTroca {
  readonly midias: readonly MidiaNaTela[];
  readonly pedidos: readonly PedidoNaMidia[];
}

let ligadas: readonly MidiaLigada[] = [];
let pedidos: readonly PedidoNaMidia[] = [];
const fases = new Map<string, { fase: FaseDaMidia; trouxe: number }>();
let estado: EstadoDaTroca = { midias: [], pedidos: [] };

export const estadoDaTroca = (): EstadoDaTroca => estado;
export function aoMudarTroca(f: () => void): () => void {
  ouvintes.add(f);
  return () => void ouvintes.delete(f);
}

function avisar(): void {
  estado = { midias: ligadas.map((m) => ({ ...m, ...(fases.get(m.id) ?? { fase: 'parada', trouxe: 0 }) })), pedidos };
  for (const f of [...ouvintes]) f();
}

function porFase(id: string, fase: FaseDaMidia, trouxe = 0): void {
  const antes = fases.get(id);
  if (antes?.fase === fase && trouxe === 0) return;
  fases.set(id, { fase, trouxe: (antes?.trouxe ?? 0) + trouxe });
  avisar();
}

/** O que esta página já leu e gravou, por app e pessoa. */
interface Guardado {
  /** Os arquivos já lidos (a mídia, o nome, o tamanho e a data). */
  readonly vistos: readonly string[];
  /** Mídia → a marca do que foi gravado nela por último. */
  readonly gravado: Readonly<Record<string, string>>;
}
const CHAVE = 'ekfrase.troca-por-midia.';
const VISTOS = 100;

function lerGuardado(chave: string): Guardado {
  try {
    const g = JSON.parse(lerTexto(CHAVE + chave) ?? 'null') as Partial<Guardado> | null;
    return { vistos: Array.isArray(g?.vistos) ? g.vistos : [], gravado: g?.gravado && typeof g.gravado === 'object' ? g.gravado : {} };
  } catch {
    return { vistos: [], gravado: {} };
  }
}
const mudarGuardado = (chave: string, f: (g: Guardado) => Partial<Guardado>): void => {
  const g = lerGuardado(chave);
  gravarTexto(CHAVE + chave, JSON.stringify({ ...g, ...f(g) }));
};

const marcaDoArquivo = (m: MidiaLigada, a: ArquivoNaMidia): string => `${m.id} ${a.nome} ${a.tamanho} ${a.mudou}`;
const nomeFixo = (app: string, aparelho: string): string => `ekfrase-${app}-${aparelho.slice(0, 8)}.ekfr`;

/** Os pacotes deste app que outros aparelhos gravaram, do mais antigo ao mais novo. */
export function pacotesDosOutros(m: MidiaLigada, app: string, aparelho: string): ArquivoNaMidia[] {
  const comeco = `ekfrase-${app}-`;
  return m.arquivos.filter((a) => a.nome.startsWith(comeco) && !a.nome.startsWith(comeco + aparelho.slice(0, 8))).sort((a, b) => a.mudou - b.mudou);
}

interface Forcar {
  readonly id: string;
  /** `levar` = grava de novo, com tudo. `trazer` = lê de novo o que já leu, também de uma mídia que a pessoa não escolheu. */
  readonly o: 'levar' | 'trazer';
}

async function trocarCom(p: PonteDaMidia, m: MidiaLigada, forcar?: Forcar['o']): Promise<void> {
  const ap = chaves.aparelhoParaDocumentos();
  if (!ap || (!m.escolhida && forcar !== 'trazer')) return;
  if (esteSaiuDaConta()) return porFase(m.id, 'este_saiu');
  const eu = ap.identidade.endereco;
  let fim: FaseDaMidia = 'pronta';
  for (const app of appsOferecidos()) {
    const f = await comApp(app, async (a, vale): Promise<FaseDaMidia> => {
      const chave = `${app}.${ap.pessoa}`;
      const { vistos } = lerGuardado(chave);
      for (const x of forcar === 'levar' ? [] : pacotesDosOutros(m, app, eu)) {
        const marca = marcaDoArquivo(m, x);
        if (forcar !== 'trazer' && vistos.includes(marca)) continue;
        porFase(m.id, 'trocando');
        const bytes = await p.ler(m.id, x.nome);
        if (!bytes) return 'falhou';
        const r = await trazerPara(a, bytes);
        if (!r.ok && r.erro === 'este_saiu') return 'este_saiu';
        // o que não entrou por estar estragado, ou por ser de quem saiu da conta, não melhora lendo de novo
        mudarGuardado(chave, (g) => ({ vistos: [...g.vistos.filter((v) => v !== marca), marca].slice(-VISTOS) }));
        if (r.ok) porFase(m.id, 'trocando', 1);
      }
      if (!m.escolhida || forcar === 'trazer') return 'pronta';
      const marca = bytesToHex(sha256(utf8ToBytes(`${marcaDaConta()}\n${await marcaDoApp(a)}`))).slice(0, 32);
      const nome = nomeFixo(app, eu);
      if (!forcar && lerGuardado(chave).gravado[m.id] === marca && m.arquivos.some((x) => x.nome === nome)) return 'pronta';
      porFase(m.id, 'trocando');
      const r = await levarDe(a, vale, forcar === 'levar');
      if (!r.ok) return r.erro === 'este_saiu' ? 'este_saiu' : 'falhou';
      const g = await p.gravar(m.id, nome, r.arquivo.bytes);
      if (g !== 'ok') return g === 'sem-espaco' ? 'sem-espaco' : 'falhou';
      mudarGuardado(chave, (x) => ({ gravado: { ...Object.fromEntries(Object.entries(x.gravado).slice(-20)), [m.id]: marca } }));
      return 'pronta';
    }).catch((): FaseDaMidia => 'falhou');
    if (f && f !== 'pronta') fim = f;
  }
  if (appsOferecidos().length > 0 && ligadas.some((x) => x.id === m.id)) porFase(m.id, fim);
}

/** Os pedidos e as respostas valem em qualquer mídia ligada: quem os confere é o código. */
async function verEntradas(p: PonteDaMidia): Promise<void> {
  const naConta = chaves.aparelhoParaDocumentos() !== null;
  const meu = pedidoEsperando();
  const achados: PedidoNaMidia[] = [];
  for (const m of ligadas) {
    for (const x of m.arquivos) {
      if (!naConta && meu && x.nome.startsWith('ekfrase-resposta-')) {
        const bytes = await p.ler(m.id, x.nome);
        const a = bytes ? reconhecer(bytes) : null;
        if (a?.tipo !== 'resposta' || !(await entrarComResposta(a.resposta)).ok) continue;
        await p.apagar(m.id, x.nome);
        await p.apagar(m.id, meu.arquivo.nome);
        return;
      }
      if (!naConta || !x.nome.startsWith('ekfrase-pedido-')) continue;
      const antes = pedidos.find((q) => q.midia === m.id && q.arquivo === x.nome);
      const bytes = antes ? null : await p.ler(m.id, x.nome);
      const a = bytes ? reconhecer(bytes) : null;
      if (antes) achados.push(antes);
      else if (a?.tipo === 'pedido') achados.push({ midia: m.id, arquivo: x.nome, pedido: a.pedido, nome: a.nome });
    }
  }
  if (achados.length !== pedidos.length || achados.some((a) => !pedidos.includes(a))) {
    pedidos = achados;
    avisar();
  }
}

async function reler(p: PonteDaMidia, daMidia = false): Promise<void> {
  ligadas = await p.midias(daMidia).catch(() => []);
  for (const id of [...fases.keys()]) if (!ligadas.some((m) => m.id === id)) fases.delete(id);
  avisar();
}

const rodar = (forcar?: Forcar): Promise<void> =>
  naVez(async () => {
    const p = ponteDaMidia();
    if (!p) return;
    await reler(p);
    await verEntradas(p);
    for (const m of ligadas) if (!forcar || forcar.id === m.id) await trocarCom(p, m, forcar?.o);
  });

let acordado: ReturnType<typeof setTimeout> | null = null;
/** Alguma coisa mudou: troca daqui a pouco (duas mudanças juntas viram uma troca). */
function acordar(): void {
  if (!ponteDaMidia() || !ligou || acordado !== null) return;
  acordado = setTimeout(() => {
    acordado = null;
    void rodar();
  }, 400);
}

let ligou = false;

async function entregar(): Promise<void> {
  const e = await entregarOsQueFaltam().catch(() => null);
  if (!e?.feitos) return;
  for (const app of appsOferecidos()) await comApp(app, async (a) => a.trocarDeNovo());
}

/** Liga a troca nesta página (uma vez): conta ao servidor os aparelhos que esperavam e olha as mídias. */
export function ligarTroca(o: { readonly intervalo?: number } = {}): void {
  if (ligou) return;
  ligou = true;
  const comInternet = () => void naVez(entregar);
  globalThis.addEventListener?.('online', comInternet);
  // as chaves abrem depois da página: a entrega e a troca esperam por elas
  let comChaves = false;
  const olhar = () => {
    const agora = chaves.aparelhoParaDocumentos() !== null;
    if (agora && !comChaves) {
      comInternet();
      acordar();
    }
    comChaves = agora;
  };
  chaves.aoMudarChaves(olhar);
  olhar();
  // há página que só lê as chaves ao abrir um documento (a estante da Biblioteca): sem elas, quem está na conta veria "Pedir para entrar"
  let pedidas: Conta['id'] | null = null;
  const pedirChaves = () => {
    const c = contaAtual();
    const id = c.carregando ? null : (c.conta?.id ?? null);
    if (id === pedidas) return;
    pedidas = id;
    if (id === null) return;
    setTimeout(() => {
      if (pedidas !== id || chaves.estadoDasChaves()) return;
      void chaves.verChaves().then((r) => r.ok || abrirSemInternet());
    }, 1000);
  };
  aoMudarConta(pedirChaves);
  pedirChaves();
  const p = ponteDaMidia();
  if (!p) return;
  p.aoMudar(() => acordar());
  void naVez(() => reler(p, true)).then(acordar);
  setInterval(() => ligadas.some((m) => m.escolhida) && void rodar(), o.intervalo ?? 60_000);
}

/** Antes de fechar o app: o que mudou no último minuto vai para a mídia que estiver ligada. Nunca segura mais que `ms`. */
export async function trocarAntesDeFechar(ms: number): Promise<void> {
  if (!ligadas.some((m) => m.escolhida)) return;
  await Promise.race([rodar().catch(() => undefined), new Promise((r) => setTimeout(r, ms))]);
}

// ---------- os botões, com a mídia ligada no computador ----------

/** A pessoa escolheu a mídia: daí em diante ela é trocada sozinha. */
export async function usarMidia(id: string): Promise<boolean> {
  const p = ponteDaMidia();
  if (!p || !(await p.escolher(id))) return false;
  await rodar();
  return true;
}

export async function largarMidia(id: string): Promise<boolean> {
  const p = ponteDaMidia();
  if (!p) return false;
  const ok = await naVez(() => p.largar(id));
  fases.delete(id);
  await naVez(() => reler(p));
  return ok;
}

export const levarParaMidia = (id: string): Promise<void> => rodar({ id, o: 'levar' });
export const trazerDeMidia = (id: string): Promise<void> => rodar({ id, o: 'trazer' });

/**
 * O pedido e a resposta não esperam a vez na `fila` (M1c): são arquivos só deles, e uma troca parada (um pedido sem resposta, um disco que
 * não responde) segurava a aprovação por minutos.
 */
async function gravarNaEscolhida(p: PonteDaMidia, id: string, a: ArquivoPronto): Promise<Resposta> {
  const g = await p.escolher(id).then((sim) => (sim ? p.gravar(id, a.nome, a.bytes) : 'falhou')).catch(() => 'falhou' as const);
  return g === 'ok' ? { ok: true } : falha(g === 'sem-espaco' ? 'midia_sem_espaco' : 'midia_falhou');
}

/** Grava o pedido deste aparelho na mídia. A resposta que voltar nela entra sozinha. */
export async function gravarPedidoNaMidia(id: string): Promise<Resposta> {
  const p = ponteDaMidia();
  const meu = pedidoEsperando();
  if (!p || !meu) return falha('sem_pedido');
  const r = await gravarNaEscolhida(p, id, meu.arquivo);
  await reler(p);
  return r;
}

/** A pessoa desistiu: o pedido sai daqui e das mídias ligadas, para nenhum aparelho continuar oferecendo a aprovação. */
export async function desistirDoPedido(): Promise<void> {
  const nome = pedidoEsperando()?.arquivo.nome;
  esquecerPedido();
  const p = ponteDaMidia();
  if (!p || !nome) return;
  await naVez(async () => {
    for (const m of await p.midias()) if (m.arquivos.some((x) => x.nome === nome)) await p.apagar(m.id, nome);
    await reler(p);
  });
}

/** Quantas respostas já foram gravar: a que a pessoa cancelou não apaga a resposta que uma mais nova gravou. */
let aprovacoes = 0;

/**
 * Aprova o pedido que está na mídia, grava nela a resposta e os textos desta página. `levou: false` = a pessoa fechou depois de a resposta
 * estar gravada, e os textos ainda vão. Cancelada antes disso, a resposta que ainda chegar à mídia sai dela.
 */
export async function aprovarNaMidia(q: PedidoNaMidia, codigo: string, senha: string, o: OpcoesDeAprovar = {}): Promise<Resposta<{ levou: boolean }>> {
  const p = ponteDaMidia();
  if (!p) return falha('midia_falhou');
  const { sinal } = o;
  const r = await aprovarEntrada(q.pedido, codigo, senha, o);
  if (!r.ok) return r;
  o.aoPasso?.('gravar');
  const esta = ++aprovacoes;
  const gravando = gravarNaEscolhida(p, q.midia, r.arquivo);
  try {
    const g = await ouCancelar(gravando, sinal);
    if (!g.ok) return g;
  } catch (e) {
    if (!foiCancelado(e)) throw e;
    void gravando.then((g) => g.ok && esta === aprovacoes && p.apagar(q.midia, r.arquivo.nome)).catch(() => undefined);
    return { ok: false, erro: 'cancelado', registrado: true };
  }
  // aprovado: o que falhar daqui em diante a lista das mídias mostra
  o.aoPasso?.('textos');
  const levando = p
    .apagar(q.midia, q.arquivo)
    .catch(() => false)
    .then(() => levarParaMidia(q.midia))
    .catch(() => undefined);
  return ouCancelar(levando, sinal).then(
    () => ({ ok: true, levou: true }),
    () => ({ ok: true, levou: false }),
  );
}
