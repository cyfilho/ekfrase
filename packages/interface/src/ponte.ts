// SPDX-License-Identifier: MPL-2.0

/**
 * Conversa mínima com a ponte (`/api/v1/…`), comum a todos os apps: quem sou eu, sair, esqueci a senha, feedback e
 * os documentos na nuvem. Entrar, criar conta e redefinir a senha estão no `chaves.ts` (X2: a senha não vai à ponte).
 * Guarda o token CSRF; falha de rede vira o código `rede`. O erro é sempre um
 * CÓDIGO: o texto sai dos idiomas (`nucleo.erro.<código>`). O servidor que se cala também vira `rede` (o prazo está em
 * `packages/transporte/src/prazo.ts`): nenhum pedido fica sem resposta, e nenhum lança.
 *
 * A conta fica num lugar só (`contaAtual`, `aoMudarConta`): o topo, a entrada do
 * app e o castelo veem a mesma coisa, e entrar num lugar vale para todos.
 */

import { comPrazo, lerBytes, lerJson, PrazoVencido, SEM_RESPOSTA, tamanhoDoCorpo } from '@ekfrase/transporte/prazo';
import { contaLembrada, contaQueEntrouPorMidia, esquecerChavesDesteAparelho, esquecerConta, lembrarConta, type ContaDaMidia } from './aparelho.ts';
import { ponteDoDesktop } from './motor.ts';
import { servidorDeAgora } from './servidor-de-agora.ts';

export interface Conta {
  id: number;
  nome: string;
  email: string;
  papeis: string[];
  organizacoes: { id: number; nome: string; papeis: string[] }[];
  /** Quem cuida do site Ekfrase (lê os feedbacks). */
  equipe: boolean;
  /** X2c-2: o e-mail foi confirmado (pelo link ou pelo código). Uma ponte de antes não diz. */
  email_confirmado?: boolean;
}

/** Para o app que fala com a ponte por conta própria (o Vernákula). */
export { comPrazo, lerJson } from '@ekfrase/transporte/prazo';

export type Resposta<T = object> = ({ ok: true } & T) | { ok: false; erro: string; [extra: string]: unknown };

const BASE = '/api/v1/';
let csrf = '';

/**
 * A TROCA POR UMA MÍDIA NÃO ESPERA A REDE (M1d, 31/12/2026). Ela existe para quem está com a internet ruim, e um servidor que aceita a ligação
 * e nunca responde segurava cada pergunta dela por 45 s. O que se pede com pressa desiste em `PRESSA`; desistiu, as perguntas seguintes nem
 * saem por um minuto. Sem resposta vale o que este aparelho lembra, como sem internet.
 *
 * A pressa é dos pedidos da troca, e não da página: o que a pessoa faz ao mesmo tempo (aprovar um aparelho, entrar) espera o prazo de sempre.
 * Por isso quem pede diz que tem pressa (o `pressa` do `pedir`). O `semEsperarARede` é só para abrir um app, que pergunta por baixo de várias
 * camadas: vale para as leituras, nunca para o que grava, e para nada enquanto a pessoa aprova (`esperandoARede`).
 */
const PRESSA = 6_000;
const MUDO = 60_000;
let comPressa = 0;
let comCalma = 0;
let mudoAte = 0;
/** A página que o Desktop abriu escondida só existe para a troca: nela, tudo tem pressa. */
const temPressa = (metodo: 'GET' | 'POST'): boolean => (metodo === 'GET' && comPressa > 0 && comCalma === 0) || ponteDoDesktop()?.escondida === true;

/** O que a pessoa pediu e está olhando: a troca que corre ao mesmo tempo não encurta o prazo. */
export async function esperandoARede<T>(f: () => Promise<T>): Promise<T> {
  comCalma++;
  try {
    return await f();
  } finally {
    comCalma--;
  }
}

/** Abre um app para a troca sem deixar que um servidor mudo a segure. */
export async function semEsperarARede<T>(f: () => Promise<T>): Promise<T> {
  comPressa++;
  try {
    return await f();
  } finally {
    comPressa--;
  }
}

async function bruto<T>(metodo: 'GET' | 'POST', rota: string, corpo?: unknown, apressado = false): Promise<Resposta<T>> {
  const pressa = apressado || temPressa(metodo);
  if (pressa && Date.now() < mudoAte) return { ok: false, erro: 'rede' };
  try {
    const multipart = corpo instanceof FormData;
    const body = corpo === undefined ? undefined : multipart ? corpo : JSON.stringify(corpo);
    const lido = await comPrazo(tamanhoDoCorpo(body), async (signal, andou) => {
      const r = await fetch(BASE + rota, {
        method: metodo,
        credentials: 'same-origin',
        headers: {
          Accept: 'application/json',
          ...(metodo === 'POST' ? { 'X-CSRF-Token': csrf } : {}),
          ...(metodo === 'POST' && !multipart ? { 'Content-Type': 'application/json' } : {}),
        },
        ...(body === undefined ? {} : { body }),
        signal,
      });
      andou();
      try {
        return (await lerJson(r, andou)) as Record<string, unknown>;
      } catch (e) {
        if (!(e instanceof SyntaxError)) throw e; // a rede caiu no meio da resposta
        return r.status === 413 ? 'grande' : 'servidor';
      }
    }, pressa ? PRESSA : SEM_RESPOSTA);
    mudoAte = 0;
    if (typeof lido === 'string') return { ok: false, erro: lido };
    const dados = lido;
    if (typeof dados['csrf'] === 'string') csrf = dados['csrf'];
    if (rota === 'conta/eu' && dados['ok'] === true) aprenderServicos(dados['servicos']);
    return dados as Resposta<T>;
  } catch (e) {
    if (e instanceof PrazoVencido) mudoAte = Date.now() + MUDO;
    return { ok: false, erro: 'rede' };
  }
}

/** Pede; se o token CSRF venceu, pega outro e tenta de novo uma vez. `pressa` = a troca por uma mídia pede, e desiste logo. */
export async function pedir<T = object>(metodo: 'GET' | 'POST', rota: string, corpo?: unknown, pressa = false): Promise<Resposta<T>> {
  if (metodo === 'POST' && !csrf) await eu();
  const r = await bruto<T>(metodo, rota, corpo, pressa);
  if (!r.ok && r.erro === 'csrf') return bruto<T>(metodo, rota, corpo, pressa);
  return r;
}

// ---------- o que este servidor oferece (X13-4) ----------

const SERVICOS = 'ekfrase.servicos';
/** As rotas (ou começos de rota) que o servidor diz ter; `null` = ele não diz: é a ponte, que oferece tudo. */
let servicos: readonly string[] | null = lerServicos();
const ouvintesDosServicos = new Set<() => void>();

/** A lista de um servidor, só com o que tem forma de rota; qualquer outra coisa = ele não disse. */
function listaDeServicos(x: unknown): readonly string[] | null {
  return Array.isArray(x) ? x.filter((s): s is string => typeof s === 'string' && /^[a-z][a-z/-]{0,39}$/.test(s)).slice(0, 100) : null;
}

function lerServicos(): readonly string[] | null {
  try {
    return listaDeServicos(JSON.parse(localStorage.getItem(SERVICOS) ?? 'null'));
  } catch {
    return null;
  }
}

/** O `conta/eu` respondeu. Fica lembrado: sem internet, o app abre já sabendo o que o servidor dele tem. */
function aprenderServicos(x: unknown): void {
  const novos = listaDeServicos(x);
  if (JSON.stringify(novos) === JSON.stringify(servicos)) return;
  servicos = novos;
  try {
    if (novos) localStorage.setItem(SERVICOS, JSON.stringify(novos));
    else localStorage.removeItem(SERVICOS);
  } catch {
    // sem armazenamento: vale só nesta página
  }
  for (const f of ouvintesDosServicos) f();
}

/** O servidor de agora tem esta rota? (`oferece('feedback')`). O que ele não tem não aparece na tela. */
export const oferece = (rota: string): boolean => servicos === null || servicos.some((s) => rota === s || rota.startsWith(s + '/'));

/** Quem responde é um Servidor Ekfrase (que diz o que tem), e não o ekfrase.com? */
export const noServidorEkfrase = (): boolean => servicos !== null;

/** O servidor atende ao vivo (X13-5)? Só quem diz ter o fio; o `oferece` não serve, porque a ponte, que não diz nada, não o tem. */
export const temOFio = (): boolean => servicos?.includes('fio') ?? false;

export function aoMudarServicos(f: () => void): () => void {
  ouvintesDosServicos.add(f);
  return () => ouvintesDosServicos.delete(f);
}

// ---------- a conta, num lugar só ----------

/**
 * `semServidor` (M1): ninguém entrou no servidor, e a conta é a de quem entrou neste aparelho por uma mídia. `erro` com uma conta (X13-8, só no
 * computador): o servidor não respondeu, e vale a que estava aberta aqui da última vez.
 */
type EstadoConta = { carregando: true } | { carregando: false; conta: Conta | null; erro?: string; semServidor?: true };
let estado: EstadoConta = { carregando: true };
let pedido: Promise<EstadoConta> | null = null;
const ouvintes = new Set<() => void>();

function mudar(novo: EstadoConta): void {
  estado = novo;
  for (const f of ouvintes) f();
}

export function contaAtual(): EstadoConta {
  return estado;
}

export function aoMudarConta(f: () => void): () => void {
  ouvintes.add(f);
  return () => ouvintes.delete(f);
}

const comoConta = (c: ContaDaMidia | null): Conta | null => (c ? { ...c, papeis: [...c.papeis], organizacoes: [], equipe: false } : null);

/** No computador, a conta aberta fica lembrada para quando o servidor não responder; se ele diz que ninguém entrou, ela sai. */
async function guardarConta(conta: Conta | null): Promise<void> {
  const base = (await servidorDeAgora())?.base;
  if (!conta) esquecerConta();
  else if (base) lembrarConta(base, conta);
}

const DE_NOVO = 30_000;
let marcado: ReturnType<typeof setTimeout> | null = null;
/** O app abriu com a conta lembrada: pergunta ao servidor de tempo em tempo, e na hora quando a internet volta. */
function perguntarDeNovo(): void {
  if (marcado !== null) return;
  const perguntar = (): void => {
    if (marcado !== null) clearTimeout(marcado);
    marcado = null;
    globalThis.removeEventListener?.('online', perguntar);
    void eu(true);
  };
  marcado = setTimeout(perguntar, DE_NOVO);
  globalThis.addEventListener?.('online', perguntar);
}

/** Pergunta à ponte quem está logado (uma vez; `forcar` pergunta de novo). */
export function eu(forcar = false): Promise<EstadoConta> {
  if (!pedido || forcar) {
    pedido = bruto<{ conta: Conta | null }>('GET', 'conta/eu').then(async (r) => {
      const daMidia = r.ok && r.conta ? null : contaQueEntrouPorMidia();
      const semResposta = !r.ok && (r.erro === 'rede' || r.erro === 'servidor');
      const lembrada = !daMidia && semResposta ? contaLembrada((await servidorDeAgora())?.base ?? '') : null;
      const conta = r.ok && r.conta ? r.conta : comoConta(daMidia ?? lembrada);
      const novo: EstadoConta = { carregando: false, conta, ...(r.ok ? {} : { erro: r.erro }), ...(daMidia ? { semServidor: true as const } : {}) };
      if (r.ok) await guardarConta(r.conta);
      if (lembrada) perguntarDeNovo();
      // perguntou de novo e o servidor segue sem responder: para as telas, nada mudou
      if (!lembrada || estado.carregando || estado.conta?.id !== lembrada.id) mudar(novo);
      if (r.ok && r.conta) avisarAppAberto(r.conta.id);
      return novo;
    });
  }
  return pedido;
}

/**
 * Os apps que contam no painel da equipe (P1; os mesmos de `Painel::APPS` na ponte). O app é a pasta do endereço
 * (`ekfrase.com/<app>/…`); no castelo e nas páginas do site, nada vai.
 */
const APPS_CONTADOS = ['vernakula', 'maker', 'biblioteca', 'writer', 'notas'];

/**
 * Diz à ponte que a pessoa abriu este app (uma vez por aba e por conta). A ponte guarda só a ORDEM dos apps de cada
 * pessoa (um contador), nunca quando: o painel da equipe mostra os apps que ela usa, o último primeiro.
 */
function avisarAppAberto(conta: number): void {
  if (typeof location === 'undefined' || typeof sessionStorage === 'undefined') return;
  // o Desktop abriu o app sozinho, para sincronizar (M1d)
  if (ponteDoDesktop()?.escondida) return;
  const app = location.pathname.split('/')[1] ?? '';
  if (!APPS_CONTADOS.includes(app) || !oferece('equipe')) return;
  const marca = `ekfrase.app-aberto.${app}`;
  try {
    if (sessionStorage.getItem(marca) === String(conta)) return;
    sessionStorage.setItem(marca, String(conta));
  } catch {
    return;
  }
  void pedir('POST', 'conta/app', { app });
}

/**
 * A conta mudou por outro caminho (entrar, criar conta e redefinir são do `chaves.ts`, X2: a senha não vai à ponte).
 */
export function mudarConta(conta: Conta | null): void {
  mudar({ carregando: false, conta });
  void guardarConta(conta);
  // D5: no Desktop, os outros apps já abrem com este e-mail no formulário de entrar
  if (conta) void ponteDoDesktop()?.lembrarEmail?.(conta.email).catch(() => undefined);
  if (conta) avisarAppAberto(conta.id);
}

/**
 * Pede a exclusão da conta (7 dias para se arrepender). Já sai da conta neste aparelho e apaga as chaves dele.
 * `prova` = os campos de `provaDaSenha` (do `chaves.ts`): `entrar_atual` (a senha nunca vai em claro).
 */
export async function excluirConta(prova: { entrar_atual: string }, confirmacao: string): Promise<Resposta<{ ate: string }>> {
  const r = await pedir<{ ate: string }>('POST', 'conta/excluir', { ...prova, confirmacao });
  if (r.ok) {
    esquecerChavesDesteAparelho((await servidorDeAgora())?.base ?? null);
    mudar({ carregando: false, conta: null });
  }
  return r;
}

export const esqueciSenha = (email: string, app: string, idioma: string) => pedir('POST', 'conta/esqueci', { email, app, idioma });

const antesDeSair = new Set<() => Promise<boolean>>();

/**
 * Um app que guarda textos no navegador confere antes de a conta sair (X8-2: o Writer descarrega a folha e vê se a nuvem
 * tem tudo; se falta, pergunta). `false` = a pessoa preferiu ficar. Devolve como desligar.
 */
export function aoPedirSair(f: () => Promise<boolean>): () => void {
  antesDeSair.add(f);
  return () => antesDeSair.delete(f);
}

/** O botão Sair pergunta antes a quem pediu (`aoPedirSair`). Um erro lá não prende ninguém na conta. */
export async function podeSair(): Promise<boolean> {
  for (const f of [...antesDeSair]) if (!(await f().catch(() => true))) return false;
  return true;
}

/** Sai da conta: a ponte tira este aparelho da conta, e as chaves dele somem daqui (no computador da escola, nada fica). */
export async function sair(): Promise<void> {
  await pedir('POST', 'conta/sair', {});
  esquecerChavesDesteAparelho((await servidorDeAgora())?.base ?? null);
  void ponteDoDesktop()?.lembrarEmail?.(null).catch(() => undefined);
  mudar({ carregando: false, conta: null });
}

// ---------- feedback ----------

export const limiteFeedback = () => pedir<{ restam: number | null; volta_em: string | null }>('GET', 'feedback/limite');
/**
 * Onde guardar o feedback quando não há internet (o Writer OS: `Ekfrase Writer/feedbacks`, no pendrive/SSD). Sem isto
 * (o site), o aviso de "sem rede" aparece como sempre.
 */
export interface FilaDeFeedback {
  guardar(campos: Record<string, string>, arquivos: { campo: string; nome: string; tipo: string; bytes: Uint8Array }[]): Promise<boolean>;
  listar(): Promise<{ id: string; campos: Record<string, string>; arquivos: { campo: string; nome: string; tipo: string; bytes: Uint8Array }[] }[]>;
  apagar(id: string): Promise<void>;
}

let fila: FilaDeFeedback | null = null;
let avisoDaFila: ((pendentes: number) => void) | null = null;

/** Liga a fila e passa a reenviar sozinho o que ficou guardado (ao ligar, a cada volta da internet e de minuto em minuto). */
export function usarFilaDeFeedback(f: FilaDeFeedback): void {
  fila = f;
  void enviarGuardados();
  addEventListener('online', () => void enviarGuardados());
  setInterval(() => void enviarGuardados(), 60_000);
}

export const aoMudarFilaDeFeedback = (f: ((pendentes: number) => void) | null) => void (avisoDaFila = f);

let reenviando = false;

/** Envia o que ficou guardado, um por um, na ordem. Para no primeiro que falhar por falta de internet. Devolve quantos enviou. */
export async function enviarGuardados(): Promise<number> {
  if (!fila || reenviando || !oferece('feedback')) return 0;
  reenviando = true;
  let enviados = 0;
  try {
    for (const g of await fila.listar()) {
      const d = new FormData();
      for (const [k, v] of Object.entries(g.campos)) d.append(k, v);
      for (const a of g.arquivos) d.append(a.campo, new Blob([new Uint8Array(a.bytes)], { type: a.tipo }), a.nome);
      const r = await bruto<{ numero: string }>('POST', 'feedback', d);
      if (r.ok || (!r.ok && !['rede', 'servidor', 'limite', 'csrf', 'rota'].includes(r.erro))) {
        // chegou, ou o servidor recusou de vez (vazio, tipo, grande…): não adianta guardar de novo
        await fila.apagar(g.id);
        enviados++;
      } else if (!r.ok && r.erro === 'csrf') {
        await eu();
        break;
      } else break;
    }
    avisoDaFila?.((await fila.listar()).length);
  } finally {
    reenviando = false;
  }
  return enviados;
}

export async function enviarFeedback(dados: FormData): Promise<Resposta<{ numero: string; guardado?: boolean }>> {
  const r = await pedir<{ numero: string }>('POST', 'feedback', dados);
  if (r.ok || r.erro !== 'rede' || !fila) return r;
  const campos: Record<string, string> = {};
  const arquivos: { campo: string; nome: string; tipo: string; bytes: Uint8Array }[] = [];
  for (const [k, v] of dados.entries()) {
    if (typeof v === 'string') campos[k] = v;
    else arquivos.push({ campo: k, nome: v.name, tipo: v.type, bytes: new Uint8Array(await v.arrayBuffer()) });
  }
  if (!(await fila.guardar(campos, arquivos))) return r;
  void fila.listar().then((l) => avisoDaFila?.(l.length));
  return { ok: true, numero: '', guardado: true };
}

// ---------- documentos na nuvem ----------

export interface Documento {
  id: number;
  nome: string;
  tamanho: number;
  atualizado_em: string;
}

export const listarDocumentos = (app: string) =>
  pedir<{ documentos: Documento[]; usado: number; cota: number }>('GET', `documentos?app=${encodeURIComponent(app)}`);

export function salvarDocumento(app: string, nome: string, bytes: Uint8Array, id?: number) {
  const f = new FormData();
  f.append('arquivo', new Blob([new Uint8Array(bytes)]), 'documento');
  f.append('app', app);
  f.append('nome', nome);
  if (id) f.append('id', String(id));
  return pedir<{ documento: Documento }>('POST', 'documentos', f);
}

export async function abrirDocumento(id: number): Promise<Uint8Array | null> {
  try {
    return await comPrazo(0, async (signal, andou) => {
      const r = await fetch(`${BASE}documentos/${id}`, { credentials: 'same-origin', signal });
      andou();
      return r.ok ? await lerBytes(r, andou) : null;
    });
  } catch {
    return null;
  }
}

export const apagarDocumento = (id: number) => pedir('POST', `documentos/${id}/apagar`, {});

// ---------- os documentos do núcleo na nuvem (docs/*; docs/protocolo/transporte/ §5.2.1) ----------

/** Apaga um espaço inteiro do núcleo na nuvem (só a conta dona; X6: o mundo do Maker). `true` = apagou. */
export const apagarEspacoDoNucleo = async (espaco: string): Promise<boolean> => (await pedir('POST', 'docs/apagar', { espaco })).ok;

/**
 * Apaga UM documento de um espaço do núcleo na nuvem (só a conta dona; X7-1b, ponte 0.18.0: a nota que saiu de vez, a
 * nota de antes de trancar). Depois disso a nuvem recusa esse documento (`apagado`). `true` = apagou.
 */
export const apagarDocDoNucleo = async (espaco: string, doc: string): Promise<boolean> =>
  (await pedir('POST', 'docs/apagar', { espaco, doc })).ok;

// ---------- perfil: o personagem do modo jogo e a foto (DEC-P050) ----------

/** As escolhas do personagem (a ponte aceita só estes campos). Sem campo = o padrão. */
export interface Avatar {
  pele?: string;
  cabelo?: string;
  roupa?: string;
  calca?: string;
  /** Sem capa = sem o campo. */
  capa?: string;
  penteado?: 'curto' | 'longo' | 'coque' | 'cacheado' | 'raspado';
  chapeu?: 'nenhum' | 'capuz' | 'bruxo' | 'boina';
  traje?: 'tunica' | 'vestido';
  barba?: boolean;
  oculos?: boolean;
}

export interface Perfil {
  avatar: Avatar | null;
  foto: string | null;
}

let perfil: Promise<Perfil | null> | null = null;
const ouvintesPerfil = new Set<(p: Perfil | null) => void>();

/** O perfil de quem entrou (uma vez por página; sem conta, null). */
export function verPerfil(forcar = false): Promise<Perfil | null> {
  if (!perfil || forcar) {
    perfil = eu().then(async (e) => {
      if (e.carregando || !e.conta) return null;
      const r = await pedir<Perfil>('GET', 'avatar');
      return r.ok ? { avatar: r.avatar, foto: r.foto } : null;
    });
  }
  return perfil;
}

export function aoMudarPerfil(f: (p: Perfil | null) => void): () => void {
  ouvintesPerfil.add(f);
  return () => ouvintesPerfil.delete(f);
}

/** Grava o personagem e/ou a foto (`foto: null` tira a foto). */
export async function salvarPerfil(d: { avatar?: Avatar | null; foto?: string | null }): Promise<Resposta<Perfil>> {
  const r = await pedir<Perfil>('POST', 'avatar', d);
  if (r.ok) {
    const p = { avatar: r.avatar, foto: r.foto };
    perfil = Promise.resolve(p);
    for (const f of ouvintesPerfil) f(p);
  }
  return r;
}

aoMudarConta(() => {
  // entrou ou saiu: o perfil é outro (só pergunta de novo se alguém está mostrando o perfil)
  perfil = null;
  if (ouvintesPerfil.size === 0) return;
  void verPerfil().then((p) => {
    for (const f of ouvintesPerfil) f(p);
  });
});

// ---------- inventário (DEC-P049/P050) ----------

export interface ItemInventario {
  secao: string;
  item: string;
  adicionado_em: string;
  atualizado_em: string;
}

const ouvintesInventario = new Set<() => void>();
export function aoMudarInventario(f: () => void): () => void {
  ouvintesInventario.add(f);
  return () => ouvintesInventario.delete(f);
}
const avisarInventario = <R>(r: R): R => {
  for (const f of ouvintesInventario) f();
  return r;
};

export const listarInventario = () => pedir<{ itens: ItemInventario[] }>('GET', 'inventario');
export const porNoInventario = (secao: string, item: string) => pedir('POST', 'inventario', { secao, item }).then(avisarInventario);
export const tirarDoInventario = (secao: string, item: string) => pedir('POST', 'inventario/tirar', { secao, item }).then(avisarInventario);
export const dadosDoItem = <D>(secao: string, item: string) =>
  pedir<{ item: { dados: D | null; adicionado_em?: string } }>('GET', `inventario/item?secao=${encodeURIComponent(secao)}&item=${encodeURIComponent(item)}`);
export const gravarDadosDoItem = (secao: string, item: string, dados: object) => pedir('POST', 'inventario/item', { secao, item, dados });
export const contagemInventario = (secao: string) =>
  pedir<{ contagem: Record<string, number> }>('GET', `inventario/contagem?secao=${encodeURIComponent(secao)}`);
