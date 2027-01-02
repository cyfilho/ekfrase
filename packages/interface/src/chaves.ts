// SPDX-License-Identifier: MPL-2.0

/**
 * A conta Ekfrase com chaves, do lado do app (X2, `docs/ARQUITETURA.md` §5.2 e §5.6; o formato em
 * `docs/protocolo/identidade/` §8 a §12). **Sem tela:** as telas comuns (`Conta.tsx`, `Chaves.tsx`) e as dos apps
 * chamam estas funções. O contrato com a ponte é o bloco "X2" do `tests/ponte.test.ts`.
 *
 * - **A senha não vai à ponte.** Dela sai (Argon2id + HKDF, no `senha-worker.ts`) a chave de ENTRAR, que vai, e a do
 *   COFRE, que nunca sai daqui. A ponte devolve o cofre, e só este aparelho o abre.
 * - **A semente da pessoa não mora em aparelho nenhum.** Ela abre por instantes (entrar num aparelho novo, trocar a
 *   senha, revogar, refazer o cofre, ver o kit) e é apagada logo. Este aparelho guarda só o par DELE, a cópia
 *   cifrada da semente (a guarda fica na ponte) e as gerações da chave de caixa (`aparelho.ts`).
 * - **A senha nunca vai em claro** (M3, X2c-2: as contas de antes acabaram em 27/11/2026): nem se a ponte disser que a
 *   conta é "antiga", nem se ela não souber as rotas novas. Quem sobrou sem chaves entra pelo "esqueci a senha".
 * - **Criar conta é em dois passos** num servidor com e-mail (`modoDoCadastro` "email"): `pedirCadastro` (nome e
 *   e-mail; a resposta é sempre a mesma), e o link ou o código que chega (`verCadastro`, `terminarCadastro`: a senha, e
 *   a pessoa nasce aqui). Sem e-mail no servidor ("direto"), com o código dele ("codigo", o Servidor Ekfrase) ou com o
 *   convite de escola, `criarConta` cria na hora.
 * - Dado de fora estragado vira `{ok:false, erro}`, nunca exceção. Os códigos de erro novos têm texto em
 *   `nucleo.conta.erro.<código>`.
 */
import {
  abrirCaixa,
  abrirCofre,
  abrirGuardado,
  apagar,
  apresentarAparelho,
  assinarCofre,
  chaveDeCaixa,
  codigoDoAparelho,
  conferirAparelho,
  conferirDeclaracaoDeCaixa,
  contextoDeGeracao,
  declararCaixa,
  derivarDaSenha,
  doBase64url,
  fecharCaixa,
  fecharCofre,
  guardarSemente,
  identidadeDaSemente,
  idiomaDoKit,
  iguais,
  levarSemente,
  novaPessoa,
  novoAparelho,
  novosParametros,
  palavrasDaSemente,
  paraBase64url,
  parametrosValidos,
  pessoaDoKit,
  assinarPedido,
  assinarPedidoDeConta,
  assinarSenhaPeloKit,
  nomeDeServidorValido,
  nomePeloEndereco,
  provarSessao,
  publicaDaGeracao,
  publicasDoJson,
  publicasParaJson,
  receberSemente,
  revogarAparelho,
  separarPalavras,
  type ChavesDaSenha,
  type ChavesPublicas,
  type DeclaracaoDeCaixa,
  type Identidade,
  type IdiomaDoKit,
  type ParametrosDaSenha,
} from '@ekfrase/identidade';
import { sha256 } from '@noble/hashes/sha2.js';
import { bytesToHex, utf8ToBytes } from '@noble/hashes/utils.js';
import {
  apagarAparelho,
  apagarPendente,
  estadoLembrado,
  gravarAparelho,
  gravarTexto,
  guardarPendente,
  lembrarContaComChaves,
  manterConta,
  lembrarEstadoDasChaves,
  lerAparelho,
  lerPendente,
  lerTexto,
  marcarPessoaAtual,
  marcarServidorDoAparelho,
  pessoaDesteAparelho,
  pessoaDoServidor,
  servidoresDoAparelho,
  type AparelhoGuardado,
} from './aparelho.ts';
import { aparelhoDo, aparelhoTirado, juntarPor, lembrarDeclaracoes, lerLembrado } from './lembrado-da-midia.ts';
import { contaAtual, mudarConta, pedir as pedirNaPonte, type Conta, type Resposta } from './ponte.ts';
import { servidorDeAgora } from './servidor-de-agora.ts';

// ---------- o que a ponte diz das chaves da conta (o `estado` do Chaves.php) ----------

export interface EstadoDasChaves {
  /** A conta de antes da X2 (sem chaves ainda). */
  readonly antiga: boolean;
  readonly kdf: unknown;
  readonly pessoa: { readonly endereco: string; readonly assinar: string; readonly cifrar: string } | null;
  readonly cofre: unknown;
  /** A senha foi redefinida pelo e-mail: o cofre ainda é o da senha de antes (abre com o kit ou outro aparelho). */
  readonly trancado: boolean;
  /** Quando a senha foi redefinida pelo e-mail (milissegundos; só com o cofre trancado). */
  readonly redefinidaEm: number | null;
  /**
   * M1c (X2c-4): até quando a ponte espera (72 h depois de redefinir) para entregar a guarda e aceitar a pessoa nova;
   * `null` = não espera. O kit abre na hora.
   */
  readonly esperaAte: number | null;
  readonly caixa: unknown;
  readonly geracao: number;
  readonly kit_conferido: boolean;
  /** O aparelho ligado a esta sessão (endereço), ou `null`. */
  readonly aparelho: string | null;
  readonly desafio: string;
}

/** Como a conta ficou neste aparelho depois de entrar. */
export type Situacao =
  /**
   * Tudo aberto. `kit` = a pessoa nasceu agora (conta nova, a conta de antes que trocou, a pessoa nova): as 12
   * palavras para a tela do kit, que as esquece ao fechar. `aviso` = entrou, mas este aparelho não se apresentou
   * (o código do erro; a conta funciona, só as coisas cifradas esperam).
   */
  | { readonly tipo: 'aberto'; readonly kitConferido: boolean; readonly kit?: KitParaMostrar; readonly aviso?: string }
  /** O cofre está trancado: abrir com o kit, com a cópia deste aparelho (`temCopia`) ou pedir a outro aparelho. */
  | { readonly tipo: 'trancado'; readonly temCopia: boolean }
  /** Um servidor de antes (sem as chaves): entrou do jeito de sempre. */
  | { readonly tipo: 'antiga' };

export interface KitParaMostrar {
  readonly palavras: readonly string[];
  readonly idioma: IdiomaDoKit;
}

export interface Opcoes {
  /** De 0 a 1, enquanto a senha é protegida (a barra). */
  readonly aoProgredir?: (fracao: number) => void;
  /** O idioma da interface (o kit sai nele: pt ou en). */
  readonly idioma?: string;
  /** Manter a sessão lembrada neste aparelho (FB-0059; padrão: sim). */
  readonly lembrar?: boolean;
}

export type Pedir = <T = object>(metodo: 'GET' | 'POST', rota: string, corpo?: unknown, pressa?: boolean) => Promise<Resposta<T>>;

let pedir: Pedir = pedirNaPonte;
let nomeDado: string | null = null;
/**
 * Troca o caminho até a ponte (o teste usa um cliente com o cookie dele; a casca, o servidor escolhido). `nome` = o nome do servidor
 * (identidade §17), quando o caminho não deixa ver o endereço dele: o teste fala em `http` com uma ponte configurada para um site em `https`.
 */
export function usarPonte(p: Pedir | null, nome: string | null = null): void {
  pedir = p ?? pedirNaPonte;
  nomeDado = nome;
}

let nomeDoAparelho: string | (() => string) | null = null;
/**
 * O nome com que este aparelho se apresenta ("Writer no computador"); sem isto, o navegador e o sistema. Uma função
 * é chamada na hora de se apresentar (o nome sai no idioma da tela daquele momento).
 */
export function definirNomeDoAparelho(n: string | (() => string) | null): void {
  nomeDoAparelho = n;
}

const b64 = paraBase64url;
const falha = (erro: string, extra: Record<string, unknown> = {}): { ok: false; erro: string; [k: string]: unknown } => ({ ok: false, erro, ...extra });

/** O nome que o aparelho leva no certificado: "Firefox · Android", "Chrome · Windows". */
export function nomePadraoDoAparelho(): string {
  const dado = typeof nomeDoAparelho === 'function' ? nomeDoAparelho() : nomeDoAparelho;
  if (dado?.trim()) return dado.trim().slice(0, 60);
  const ua = typeof navigator === 'undefined' ? '' : navigator.userAgent;
  const nav = /Edg\//.test(ua) ? 'Edge' : /OPR\//.test(ua) ? 'Opera' : /Firefox\//.test(ua) ? 'Firefox' : /Chrome\//.test(ua) ? 'Chrome' : /Safari\//.test(ua) ? 'Safari' : '';
  const so = /Android/.test(ua) ? 'Android' : /iPhone|iPad/.test(ua) ? 'iOS' : /CrOS/.test(ua) ? 'ChromeOS' : /Windows/.test(ua) ? 'Windows' : /Mac OS X/.test(ua) ? 'macOS' : /Linux/.test(ua) ? 'Linux' : '';
  return [nav, so].filter(Boolean).join(' · ') || 'Ekfrase';
}

const hashDoEmail = (email: string) => bytesToHex(sha256(utf8ToBytes(`ekfrase/email:${email.trim().toLowerCase()}`)));

// ---------- a senha: o Argon2id num Worker (com a barra) ----------

let workerQuebrado = false;

/**
 * As duas chaves da senha. Num Worker (a página não trava e a barra anda); sem Worker (o teste, um navegador que
 * barra), na própria página: o resultado é o mesmo. Lança `RangeError` com parâmetros fora do aceito.
 */
export async function derivar(senha: string, kdf: ParametrosDaSenha, aoProgredir?: (f: number) => void): Promise<ChavesDaSenha> {
  if (!parametrosValidos(kdf)) throw new RangeError('parâmetros da senha fora do aceito');
  if (typeof Worker !== 'undefined' && !workerQuebrado) {
    try {
      return await new Promise<ChavesDaSenha>((resolver, recusar) => {
        const w = new Worker(new URL('./senha-worker.ts', import.meta.url), { type: 'module' });
        w.onmessage = (e: MessageEvent<{ progresso?: number; entrar?: Uint8Array; cofre?: Uint8Array; erro?: string }>) => {
          const d = e.data;
          if (typeof d.progresso === 'number') return aoProgredir?.(d.progresso);
          w.terminate();
          if (d.entrar instanceof Uint8Array && d.cofre instanceof Uint8Array) resolver({ entrar: d.entrar, cofre: d.cofre });
          else recusar(new RangeError(d.erro ?? 'kdf'));
        };
        w.onerror = (e) => {
          e.preventDefault();
          w.terminate();
          recusar(new Error('worker'));
        };
        w.postMessage({ senha, kdf });
      });
    } catch (e) {
      if (e instanceof RangeError) throw e;
      workerQuebrado = true; // o Worker não sobe aqui (CSP, navegador velho): na página daqui em diante
    }
  }
  return derivarDaSenha(senha, kdf, aoProgredir ? { aoProgredir } : {});
}

// ---------- o estado, num lugar só ----------

let estadoAtual: EstadoDasChaves | null = null;
/** O que fica na memória (nunca no disco) enquanto o cofre está trancado: as chaves da senha de AGORA. */
let pendente: { kdf: ParametrosDaSenha; entrar: Uint8Array; cofre: Uint8Array; pessoa: string } | null = null;
const ouvintes = new Set<() => void>();

export function estadoDasChaves(): EstadoDasChaves | null {
  return estadoAtual;
}

export function aoMudarChaves(f: () => void): () => void {
  ouvintes.add(f);
  return () => ouvintes.delete(f);
}

/**
 * Depois de entrar (e de redefinir a senha), a conta muda ANTES de este aparelho ser ligado (a ponte ainda responde ao
 * `chaves/aparelhos`): quem abre os documentos do núcleo logo que a conta aparece (o Writer, X8-2) espera por isto, senão
 * acha que as chaves não estão aqui.
 */
let preparo: Promise<void> | null = null;

function preparando<T>(f: () => Promise<T>): Promise<T> {
  let soltar = (): void => undefined;
  const p = new Promise<void>((r) => (soltar = r));
  preparo = p;
  const fim = () => {
    soltar();
    if (preparo === p) preparo = null;
  };
  try {
    const x = f();
    x.then(fim, fim);
    return x;
  } catch (e) {
    fim();
    throw e;
  }
}

/** Resolve quando este aparelho terminou de ser ligado depois de entrar (na hora, se nada está em curso). */
export function aparelhoPronto(): Promise<void> {
  return preparo ?? Promise.resolve();
}

function lerEstado(x: unknown): EstadoDasChaves | null {
  if (!x || typeof x !== 'object') return null;
  const e = x as Record<string, unknown>;
  const p = e['pessoa'] as Record<string, unknown> | null | undefined;
  const pessoa = p && typeof p['endereco'] === 'string' && /^[0-9a-f]{32}$/.test(p['endereco']) ? { endereco: p['endereco'], assinar: String(p['assinar'] ?? ''), cifrar: String(p['cifrar'] ?? '') } : null;
  return {
    antiga: e['antiga'] === true || pessoa === null,
    kdf: e['kdf'],
    pessoa,
    cofre: e['cofre'],
    trancado: e['trancado'] === true,
    redefinidaEm: milissegundos(e['redefinida_em']),
    esperaAte: milissegundos(e['espera_ate']),
    caixa: e['caixa'],
    geracao: typeof e['geracao'] === 'number' && Number.isSafeInteger(e['geracao']) ? e['geracao'] : 0,
    kit_conferido: e['kit_conferido'] === true,
    aparelho: typeof e['aparelho'] === 'string' ? e['aparelho'] : null,
    desafio: typeof e['desafio'] === 'string' ? e['desafio'] : '',
  };
}

const milissegundos = (x: unknown): number | null => (typeof x === 'number' && Number.isSafeInteger(x) && x > 0 ? x : null);

function mudar(e: EstadoDasChaves | null, lembrado = false): EstadoDasChaves | null {
  estadoAtual = e;
  if (e?.pessoa) marcarPessoaAtual(e.pessoa.endereco);
  // o que o Writer precisa para abrir sem rede (§14.5 do PLANO do Writer): nada secreto
  const agora = contaAtual();
  const conta = agora.carregando ? undefined : agora.conta?.id;
  if (!lembrado && e?.pessoa && !e.antiga && typeof conta === 'number') {
    lembrarEstadoDasChaves(conta, { pessoa: e.pessoa, trancado: e.trancado, geracao: e.geracao, kit: e.kit_conferido, aparelho: e.aparelho });
  }
  if (!e?.trancado && pendente) esquecerPendente();
  for (const f of ouvintes) f();
  return e;
}

/** A semente da pessoa se abriu aqui, com este servidor: o aparelho é dele (só no computador). Antes de gravar o aparelho. */
async function marcarServidor(pessoa: string): Promise<void> {
  const s = await servidorDeAgora();
  if (s) marcarServidorDoAparelho(pessoa, s.base);
}

/**
 * O servidor de agora pode falar pelo aparelho guardado desta pessoa (receber um pedido assinado por ele, dizer que as chaves não
 * servem mais)? No site, sempre. No computador, só o servidor em que ele se abriu: outro responde que não o conhece, e as
 * chaves sumiam daqui; e um mal-intencionado repassaria a assinatura ao verdadeiro. O aparelho de antes da X13-5 não diz de quem
 * é e vale como do servidor padrão; em outro, a senha pedida uma vez (`ligarAparelho`) põe a marca.
 */
async function servidorDoAparelhoEhEste(pessoa: string): Promise<boolean> {
  const s = await servidorDeAgora();
  if (!s) return true;
  const dele = servidoresDoAparelho(pessoa);
  return dele.length === 0 ? s.padrao : dele.includes(s.base);
}

function esquecerPendente(): void {
  if (pendente) apagar(pendente.entrar, pendente.cofre);
  pendente = null;
}

/**
 * SEM REDE (X8-2, `docs/writer/PLANO.md` §14.5): se a ponte não respondeu e não há estado, vale o último estado das chaves
 * desta conta neste aparelho (o endereço da pessoa e se está trancado; nada secreto), até a ponte responder. As chaves do
 * aparelho (a semente, as gerações) já moram aqui; só faltava saber de quem são. Devolve se há estado.
 */
export function usarChavesLembradas(conta: number): boolean {
  if (estadoAtual) return true;
  const j = estadoLembrado(conta);
  const p = j?.['pessoa'] as Record<string, unknown> | undefined;
  if (!j || !p || typeof p['endereco'] !== 'string' || !/^[0-9a-f]{32}$/.test(p['endereco'])) return false;
  const geracao = j['geracao'];
  mudar(
    {
      antiga: false,
      kdf: null,
      pessoa: { endereco: p['endereco'], assinar: String(p['assinar'] ?? ''), cifrar: String(p['cifrar'] ?? '') },
      cofre: null,
      trancado: j['trancado'] === true,
      redefinidaEm: null,
      esperaAte: null,
      caixa: null,
      geracao: typeof geracao === 'number' && Number.isSafeInteger(geracao) ? geracao : 0,
      kit_conferido: j['kit'] === true,
      aparelho: typeof j['aparelho'] === 'string' ? j['aparelho'] : null,
      desafio: '',
    },
    true,
  );
  return true;
}

/** Pergunta à ponte como estão as chaves da conta (e guarda). */
export async function verChaves(): Promise<Resposta<{ chaves: EstadoDasChaves }>> {
  const r = await pedir<{ chaves: unknown }>('GET', 'chaves/eu');
  if (!r.ok) return r;
  const e = lerEstado(r.chaves);
  if (!e) return falha('servidor');
  adotarPendente(e);
  mudar(e);
  await ficarEmDia(e);
  return { ok: true, chaves: estadoAtual ?? e };
}

/** A maior geração da chave de caixa que um aparelho guardado tem (0 = nenhuma). */
function maiorGeracao(a: AparelhoGuardado): number {
  let g = 0;
  for (const k of Object.keys(a.caixas)) if (Number(k) > g) g = Number(k);
  return g;
}

let ficando: Promise<void> | null = null;

/**
 * FB-0070: este aparelho fica em dia com a conta sem precisar entrar de novo. Com o "manter conectado" (FB-0059) a sessão
 * volta sozinha e o `ligarAparelho` (que lê a caixa de entrada) não roda: a geração nova da chave de caixa, a que nasce
 * quando outro aparelho é tirado, ficava esperando na caixa, e o que os outros aparelhos escreveram depois não abria aqui
 * (a nota do computador que não aparecia no celular). A cada `verChaves`:
 * - a sessão não está ligada a este aparelho: liga de novo (o certificado e a prova); o aparelho revogado perde as chaves
 *   daqui, e o app pede a senha (`abrirNesteAparelho`);
 * - falta aqui a geração de agora: lê a caixa.
 * Nunca no meio de entrar (`preparando`, o aparelho novo); uma vez por vez. Nada quebra sem rede.
 */
function ficarEmDia(e: EstadoDasChaves): Promise<void> {
  if (preparo || pedindoAparelho > 0 || e.trancado || e.antiga || !e.pessoa) return Promise.resolve();
  ficando ??= (async () => {
    const pessoa = e.pessoa!.endereco;
    const local = lerAparelho(pessoa);
    const ap = local ? sementeDoAparelho(local) : null;
    if (!local || !ap || !(await servidorDoAparelhoEhEste(pessoa))) return;
    if (e.aparelho !== ap.endereco) {
      const r = await pedir<{ chaves: unknown }>('POST', 'chaves/aparelhos', { certificado: local.certificado, prova: provarSessao(ap, e.desafio) });
      if (!r.ok) {
        if (r.erro === 'revogado' || r.erro === 'outra_pessoa' || r.erro === 'aparelho_alheio') {
          apagarAparelho(pessoa);
          mudar(estadoAtual);
        }
        return;
      }
      mudar(lerEstado(r.chaves) ?? e);
    }
    const antes = maiorGeracao(local);
    if (antes >= (estadoAtual?.geracao ?? 0)) return;
    await lerCaixaDeEntrada();
    const depois = lerAparelho(pessoa);
    if (depois && maiorGeracao(depois) > antes) mudar(estadoAtual);
  })()
    .catch(() => undefined)
    .finally(() => (ficando = null));
  return ficando;
}

/** Como estão as chaves da conta NESTE aparelho (o app escolhe o aviso): sem a pessoa, trancado, sem o aparelho ou aberto. */
export type ChavesAqui = 'sem-pessoa' | 'trancado' | 'sem-aparelho' | 'aberto';

export function chavesAqui(): ChavesAqui {
  const e = estadoAtual;
  if (!e?.pessoa || e.antiga) return 'sem-pessoa';
  if (e.trancado) return 'trancado';
  return aparelhoParaDocumentos() ? 'aberto' : 'sem-aparelho';
}

/** Este aparelho tem a geração de agora da chave de caixa (`false` = o que os outros escreveram depois não abre aqui)? */
export function temAGeracaoDeAgora(): boolean {
  const p = estadoAtual?.pessoa?.endereco;
  const local = p ? lerAparelho(p) : null;
  return local !== null && maiorGeracao(local) >= (estadoAtual?.geracao ?? 0);
}

/** Um aparelho novo está indo à ponte nesta página (o pendente dele é deste pedido, não de uma página que saiu). */
let pedindoAparelho = 0;

/**
 * O aparelho novo cuja resposta se perdeu (a página saiu no meio do `chaves/aparelhos`; X8-2): se a ponte diz que a sessão
 * é dele, passa a ser o deste navegador; senão, sai.
 */
function adotarPendente(e: EstadoDasChaves): void {
  const pessoa = e.pessoa?.endereco;
  if (!pessoa || pedindoAparelho > 0) return;
  const p = lerPendente(pessoa);
  if (!p) return;
  apagarPendente(pessoa);
  const ap = sementeDoAparelho(p);
  const cert = ap ? conferirAparelho(p.certificado, { pessoa }) : null;
  if (!ap || !cert?.ok || cert.aparelho !== ap.endereco || e.aparelho !== ap.endereco) return;
  const ja = lerAparelho(pessoa);
  if (ja && sementeDoAparelho(ja)?.endereco === ap.endereco) return;
  gravarAparelho(pessoa, p);
}

/** O que a pessoa assina junto do pedido: para qual servidor é, e o desafio da sessão. */
interface ParaAssinar {
  readonly desafio: string;
  readonly servidor: string;
}

/**
 * O desafio e o NOME deste servidor (X13-9; identidade §17). Sem o nome, um servidor em que a pessoa entra repassaria a outro, onde ela também tem
 * conta, o que ela assinou para ele. Num endereço `https`, o nome é o endereço que esta página vê, e não o que o servidor diz. Em `http` não há
 * certificado, e vale o que ele responde; mas ali ele não pode dizer que é um endereço `https`.
 */
async function sessaoDoServidor(): Promise<Resposta<ParaAssinar>> {
  const r = await pedir<{ desafio?: unknown; servidor?: unknown }>('GET', 'conta/eu');
  if (!r.ok) return r;
  if (typeof r.desafio !== 'string' || !/^[0-9a-f]{64}$/.test(r.desafio)) return falha('servidor');
  if (!nomeDeServidorValido(r.servidor)) return falha('servidor_antigo');
  const s = await servidorDeAgora();
  const daqui = nomeDado ?? nomePeloEndereco(s ? s.base : typeof location === 'undefined' ? '' : location.origin);
  if (daqui === null && r.servidor.startsWith('https:')) return falha('outro_servidor');
  return { ok: true, desafio: r.desafio, servidor: daqui ?? r.servidor };
}

/** Um desafio à parte, para um pedido assinado sem sessão (`chaves/assinado`, `conta/recuperar`): vale uma vez. */
async function desafioNovo(): Promise<Resposta<ParaAssinar>> {
  const s = await sessaoDoServidor();
  if (!s.ok) return s;
  const d = await pedir<{ desafio?: unknown }>('POST', 'chaves/desafio', {});
  if (!d.ok) return d;
  if (typeof d.desafio !== 'string' || !/^[0-9a-f]{64}$/.test(d.desafio)) return falha('servidor');
  return { ok: true, desafio: d.desafio, servidor: s.servidor };
}

// ---------- o pacote das chaves de uma pessoa que nasce ----------

function sementeDoAparelho(a: AparelhoGuardado): Identidade | null {
  const s = doBase64url(a.semente);
  if (!s || s.length !== 32) return null;
  try {
    return identidadeDaSemente(s);
  } finally {
    apagar(s);
  }
}

/** As gerações que o aparelho guarda (as últimas 256: a conta revoga poucos aparelhos na vida). */
const GERACOES_GUARDADAS = 256;
function comGeracoes(a: AparelhoGuardado, semente: Uint8Array, ate: number): AparelhoGuardado {
  const caixas: Record<string, string> = { ...a.caixas };
  for (let g = Math.max(1, ate - GERACOES_GUARDADAS + 1); g <= ate; g++) {
    if (!caixas[String(g)]) {
      const c = chaveDeCaixa(semente, g);
      caixas[String(g)] = b64(c.segredo);
      apagar(c.segredo);
    }
  }
  return { ...a, caixas };
}

/** Com a semente aberta: as declarações de todas as gerações, para as mídias (M1). Só quem tem a semente as assina. */
function declararPara(pessoa: string, semente: Uint8Array, ate: number): void {
  const tem = lerLembrado(pessoa).declaracoes;
  const novas: DeclaracaoDeCaixa[] = [];
  for (let g = Math.max(1, ate - GERACOES_GUARDADAS + 1); g <= ate; g++) if (!tem[String(g)]) novas.push(declararCaixa(semente, g));
  lembrarDeclaracoes(pessoa, novas);
}

/**
 * O pacote que a ponte confere ao nascer uma pessoa (criar conta, a conta de antes que troca, redefinir a de antes,
 * a pessoa nova): o cofre com a senha, assinado; a geração 1; este aparelho apresentado, com a guarda e a prova. O `pedido`
 * (X13-9, identidade §18) é a pessoa assinando o pacote inteiro para este servidor.
 */
function fazerPacote(semente: Uint8Array, senha: ChavesDaSenha, kdf: ParametrosDaSenha, { desafio, servidor }: ParaAssinar) {
  const pessoa = identidadeDaSemente(semente);
  const cofre = fecharCofre(semente, senha.cofre, kdf);
  const ap = novoAparelho();
  const certificado = apresentarAparelho(pessoa, ap.identidade, nomePadraoDoAparelho());
  const { guarda, guardado } = guardarSemente(semente, ap.identidade.endereco);
  const pacote = {
    entrar: b64(senha.entrar),
    cofre,
    assinatura_cofre: assinarCofre(pessoa, cofre),
    caixa: declararCaixa(semente, 1),
    certificado,
    guarda: b64(guarda),
    prova: provarSessao(ap.identidade, desafio),
  };
  const chaves = { ...pacote, pedido: assinarPedidoDeConta(pessoa, { servidor, pacote, desafio }) };
  apagar(guarda);
  const local = comGeracoes({ v: 1, semente: b64(ap.semente), certificado, guardado, caixas: {} }, semente, 1);
  apagar(ap.semente);
  return { chaves, local, pessoa: pessoa.endereco };
}

function kitDe(semente: Uint8Array, idioma: IdiomaDoKit): KitParaMostrar {
  return { palavras: palavrasDaSemente(semente, idioma), idioma };
}

// ---------- este aparelho: apresentar-se, guardar as gerações, ler a caixa de entrada ----------

/**
 * Com a semente da pessoa aberta: liga esta sessão ao aparelho que já existe aqui (ou apresenta um novo), guarda as
 * gerações da chave de caixa e lê a caixa de entrada. `novaGuarda` = a guarda deste aparelho saiu da ponte (ao abrir
 * a cópia ou atender um pedido): troca por outra.
 */
async function ligarAparelho(semente: Uint8Array, e: EstadoDasChaves, novaGuarda = false): Promise<Resposta<{ chaves: EstadoDasChaves }>> {
  const pessoa = identidadeDaSemente(semente);
  await marcarServidor(pessoa.endereco);
  let estado = e;
  let local = lerAparelho(pessoa.endereco);
  const ap = local ? sementeDoAparelho(local) : null;
  const cert = local && ap ? conferirAparelho(local.certificado, { pessoa: pessoa.endereco }) : null;
  if (!cert?.ok || cert.aparelho !== ap?.endereco) local = null; // estragado ou de outro par: começa de novo
  // X4c-3 (R2e M4): o certificado de antes (a versão 1, sem a prova de posse) vira a 2 agora que a semente está aberta
  const v2 = local && ap && cert?.ok && !cert.posse ? apresentarAparelho(pessoa, ap, cert.nome) : null;
  // quem entrou por uma mídia (M1) não tem a cópia da semente: nasce agora, na primeira vez que fala com a ponte
  if (local && !local.guardado) novaGuarda = true;
  if (local && ap && (estado.aparelho !== ap.endereco || novaGuarda || v2)) {
    const g = novaGuarda ? guardarSemente(semente, ap.endereco) : null;
    const r = await pedir<{ chaves: unknown }>('POST', 'chaves/aparelhos', {
      certificado: v2 ?? local.certificado,
      ...(g ? { guarda: b64(g.guarda) } : {}),
      prova: provarSessao(ap, estado.desafio),
    });
    if (g) apagar(g.guarda);
    if (r.ok) {
      estado = lerEstado(r.chaves) ?? estado;
      if (g) local = { ...local, guardado: g.guardado };
      if (v2) local = { ...local, certificado: v2 };
    } else if (r.erro === 'revogado' || r.erro === 'outra_pessoa' || r.erro === 'aparelho_alheio') {
      apagarAparelho(pessoa.endereco); // revogado: as chaves daqui não servem mais; o aparelho entra como novo
      await marcarServidor(pessoa.endereco);
      local = null;
    } else return r;
  }
  if (!local) {
    const novo = novoAparelho();
    const certificado = apresentarAparelho(pessoa, novo.identidade, nomePadraoDoAparelho());
    const { guarda, guardado } = guardarSemente(semente, novo.identidade.endereco);
    const pronto: AparelhoGuardado = { v: 1, semente: b64(novo.semente), certificado, guardado, caixas: {} };
    apagar(novo.semente);
    // X8-2: PENDENTE enquanto a ponte responde. Se a página sair no meio (o app navega logo depois de entrar), a ponte pode
    // ter ligado a sessão a este aparelho: o próximo `verChaves` o adota (`adotarPendente`); senão ele sai
    guardarPendente(pessoa.endereco, comGeracoes(pronto, semente, Math.max(1, estado.geracao)));
    pedindoAparelho++;
    let r: Resposta<{ chaves: unknown }>;
    try {
      r = await pedir<{ chaves: unknown }>('POST', 'chaves/aparelhos', { certificado, guarda: b64(guarda), prova: provarSessao(novo.identidade, estado.desafio) });
    } finally {
      pedindoAparelho--;
      apagarPendente(pessoa.endereco);
      apagar(guarda);
    }
    if (!r.ok) return r;
    estado = lerEstado(r.chaves) ?? estado;
    local = pronto;
  }
  local = comGeracoes(local, semente, Math.max(1, estado.geracao));
  gravarAparelho(pessoa.endereco, local);
  declararPara(pessoa.endereco, semente, Math.max(1, estado.geracao));
  mudar(estado);
  await lerCaixaDeEntrada();
  return { ok: true, chaves: estado };
}

/**
 * Lê as caixas que esperam por este aparelho e guarda as gerações novas da chave de caixa (quem revogou um aparelho
 * as mandou). As outras caixas (as chaves de documento, X4) ficam para quem as usa. Nada quebra sem rede.
 */
export async function lerCaixaDeEntrada(): Promise<void> {
  const pessoa = estadoAtual?.pessoa?.endereco;
  const local = pessoa ? lerAparelho(pessoa) : null;
  const ap = local ? sementeDoAparelho(local) : null;
  if (!pessoa || !local || !ap || estadoAtual?.aparelho !== ap.endereco) return;
  const r = await pedir<{ caixas: { id: number; contexto: string; caixa: string }[]; declaracoes?: Record<string, unknown> }>('GET', `chaves/caixa?para=${ap.endereco}`);
  if (!r.ok || !Array.isArray(r.caixas)) return;
  const caixas: Record<string, string> = { ...local.caixas };
  const lidas: number[] = [];
  for (const x of r.caixas) {
    const m = /^caixa-da-pessoa:([1-9][0-9]{0,6})$/.exec(String(x?.contexto ?? ''));
    if (!m) continue;
    const g = m[1]!;
    // M9: uma geração que este aparelho já tem não é trocada (a que ele tem veio da semente ou de uma caixa conferida)
    if (caixas[g]) {
      if (Number.isSafeInteger(x.id)) lidas.push(x.id);
      continue;
    }
    const bytes = typeof x.caixa === 'string' ? doBase64url(x.caixa) : null;
    const segredo = bytes ? abrirCaixa(ap, x.contexto, bytes) : null;
    if (!segredo) continue;
    // M9: o segredo tem de ser o da declaração daquela geração, assinada pela pessoa da conta
    const d = conferirDeclaracaoDeCaixa(r.declaracoes?.[g]);
    const publica = publicaDaGeracao(segredo);
    if (d && d.pessoa === pessoa && String(d.geracao) === g && publica && iguais(publica, d.cifrar)) {
      caixas[g] = b64(segredo);
      lembrarDeclaracoes(pessoa, [r.declaracoes?.[g] as DeclaracaoDeCaixa]);
      if (Number.isSafeInteger(x.id)) lidas.push(x.id);
    }
    apagar(segredo);
  }
  if (lidas.length === 0) return;
  gravarAparelho(pessoa, { ...local, caixas });
  await pedir('POST', 'chaves/caixa/apagar', { ids: lidas });
}

/** O cofre abriu: confere a pessoa, liga o aparelho e apaga a semente. */
async function comSementeAberta<T>(e: EstadoDasChaves, semente: Uint8Array | null, depois: (s: Uint8Array) => Promise<T>): Promise<T | { ok: false; erro: string }> {
  if (!semente) return falha('cofre');
  try {
    if (!e.pessoa || identidadeDaSemente(semente).endereco !== e.pessoa.endereco) return falha('cofre');
    return await depois(semente);
  } finally {
    apagar(semente);
  }
}

/** Depois de entrar com a senha (as chaves dela na mão): abre o cofre e prepara este aparelho, ou fica trancado. */
async function depoisDeEntrar(e: EstadoDasChaves, senha: ChavesDaSenha): Promise<Situacao> {
  mudar(e);
  if (e.antiga || !e.pessoa) return { tipo: 'antiga' };
  if (e.trancado) {
    if (!parametrosValidos(e.kdf)) return { tipo: 'trancado', temCopia: false };
    esquecerPendente();
    pendente = { kdf: e.kdf, entrar: senha.entrar.slice(), cofre: senha.cofre.slice(), pessoa: e.pessoa.endereco };
    return { tipo: 'trancado', temCopia: await ligarCopia(e) };
  }
  const r = await comSementeAberta(e, abrirCofre(e.cofre, senha.cofre), (s) => ligarAparelho(s, e));
  return r.ok ? { tipo: 'aberto', kitConferido: e.kit_conferido } : { tipo: 'aberto', kitConferido: e.kit_conferido, aviso: r.erro };
}

/**
 * Cofre trancado: se este aparelho tem a cópia da pessoa, liga a sessão a ele (com a prova), para a ponte poder
 * entregar a guarda. `true` = a cópia está aqui e a sessão ficou ligada.
 */
async function ligarCopia(e: EstadoDasChaves): Promise<boolean> {
  const local = e.pessoa ? lerAparelho(e.pessoa.endereco) : null;
  const ap = local ? sementeDoAparelho(local) : null;
  if (!local || !ap || !e.pessoa || !(await servidorDoAparelhoEhEste(e.pessoa.endereco))) return false;
  if (e.aparelho === ap.endereco) return true;
  const r = await pedir<{ chaves: unknown }>('POST', 'chaves/aparelhos', { certificado: local.certificado, prova: provarSessao(ap, e.desafio) });
  if (!r.ok) {
    if (r.erro === 'revogado' || r.erro === 'outra_pessoa') apagarAparelho(e.pessoa.endereco);
    return false;
  }
  mudar(lerEstado(r.chaves) ?? e);
  return true;
}

// ---------- entrar, criar conta, redefinir ----------

type ComConta = Resposta<{ conta: Conta; situacao: Situacao }>;

/**
 * Entra com e-mail e senha. A ponte diz os parâmetros da conta (`conta/parametros`) e recebe só a chave de entrar. A
 * senha nunca vai em claro (M3): um servidor de antes, sem as rotas novas, recebe só o erro.
 */
export async function entrar(email: string, senha: string, o: Opcoes = {}): Promise<ComConta> {
  const e = email.trim().toLowerCase();
  if (!e || !senha) return falha('vazio');
  const p = await pedir<{ kdf: unknown }>('POST', 'conta/parametros', { email: e });
  if (!p.ok) return p.erro === 'rota' ? falha('servidor_antigo') : p;
  if (!parametrosValidos(p.kdf)) return falha('kdf');
  let k: ChavesDaSenha;
  try {
    k = await derivar(senha, p.kdf, o.aoProgredir);
  } catch {
    return falha('kdf');
  }
  try {
    const r = await pedir<{ conta: Conta; chaves: unknown }>('POST', 'conta/entrar', { email: e, entrar: b64(k.entrar), lembrar: o.lembrar !== false });
    if (!r.ok) return r;
    const est = lerEstado(r.chaves);
    manterConta(o.lembrar !== false);
    lembrarContaComChaves(hashDoEmail(e));
    const situacao = await preparando<Situacao>(async () => {
      mudarConta(r.conta);
      return est ? depoisDeEntrar(est, k) : { tipo: 'antiga' };
    });
    return { ok: true, conta: r.conta, situacao };
  } finally {
    apagar(k.entrar, k.cofre);
  }
}

/**
 * Cria a conta NA HORA: num servidor sem e-mail (`modoDoCadastro()` "direto") ou com o `convite` de escola (o código do
 * link, que já provou o e-mail). A pessoa nasce aqui (o kit volta para a tela mostrar). A senha não vai; vai o pacote.
 * Num servidor com e-mail e sem convite, a ponte responde `versao`: o caminho é o `pedirCadastro`.
 */
export async function criarConta(d: { nome: string; email: string; senha: string; idioma: string; site?: string; convite?: string; codigo?: string; app?: string }, o: Opcoes = {}): Promise<ComConta> {
  const email = d.email.trim().toLowerCase();
  if (!d.nome.trim() || !email || !d.senha) return falha('vazio');
  if (d.senha.length < 8) return falha('senha_curta');
  const sessao = await sessaoDoServidor();
  if (!sessao.ok) return sessao;
  const kdf = novosParametros();
  const k = await derivar(d.senha, kdf, o.aoProgredir);
  const nova = novaPessoa(idiomaDoKit(o.idioma ?? d.idioma));
  const pac = fazerPacote(nova.kit.semente, k, kdf, sessao);
  apagar(k.entrar, k.cofre);
  const kit = kitDe(nova.kit.semente, nova.kit.idioma);
  apagar(nova.kit.semente);
  const r = await pedir<{ conta: Conta; chaves: unknown }>('POST', 'conta/criar', {
    nome: d.nome.trim(),
    email,
    idioma: d.idioma,
    site: d.site ?? '',
    ...(d.app ? { app: d.app } : {}),
    ...(d.convite ? { convite: d.convite } : {}),
    ...(d.codigo ? { codigo: d.codigo } : {}),
    chaves: pac.chaves,
  });
  if (!r.ok) return r;
  return depoisDeNascer(r, pac, kit, email);
}

/** A conta nasceu (criar conta, o cadastro pelo e-mail): guarda o par deste aparelho e liga a conta. */
async function depoisDeNascer(r: { conta: Conta; chaves: unknown }, pac: ReturnType<typeof fazerPacote>, kit: KitParaMostrar, email: string): Promise<ComConta> {
  await marcarServidor(pac.pessoa);
  gravarAparelho(pac.pessoa, pac.local);
  lembrarContaComChaves(hashDoEmail(email));
  mudar(lerEstado(r.chaves));
  mudarConta(r.conta);
  return { ok: true, conta: r.conta, situacao: { tipo: 'aberto', kitConferido: false, kit } };
}

// ---------- criar conta pelo e-mail (X2c-2, `docs/revisao/seguranca-chaves.md` §5) ----------

/** "email" (em dois passos, pelo e-mail), "direto" (na hora) ou "codigo" (na hora, com o código do Servidor Ekfrase). */
export type ModoDoCadastro = 'email' | 'direto' | 'codigo';

/** Como este servidor cria conta. Diz o `conta/eu`. */
export async function modoDoCadastro(): Promise<Resposta<{ modo: ModoDoCadastro }>> {
  const r = await pedir<{ cadastro?: unknown }>('GET', 'conta/eu');
  if (!r.ok) return r;
  // um servidor de antes não diz: ele cria na hora
  return { ok: true, modo: r.cadastro === 'email' || r.cadastro === 'codigo' ? r.cadastro : 'direto' };
}

/**
 * Passo 1: o nome e o e-mail. A ponte responde sempre igual (`modo` "email"), tenha ou não conta o e-mail; o e-mail leva
 * o link e o código de 8 letras (ou o "você já tem conta"). `app` = o app de onde a pessoa veio (o link abre nele).
 */
export async function pedirCadastro(d: { nome: string; email: string; idioma: string; app: string; site?: string }): Promise<Resposta<{ modo: 'email' | 'direto' }>> {
  const email = d.email.trim().toLowerCase();
  if (!d.nome.trim() || !email) return falha('vazio');
  const r = await pedir<{ modo?: unknown }>('POST', 'conta/criar', { nome: d.nome.trim(), email, idioma: d.idioma, app: d.app, site: d.site ?? '' });
  if (!r.ok) return r;
  return { ok: true, modo: r.modo === 'email' ? 'email' : 'direto' };
}

/** O que o link (ou o código) leva: o cadastro da conta nova, ou o e-mail confirmado, trocado ou devolvido. */
export type Cadastro =
  | { readonly tipo: 'conta'; readonly nome: string; readonly email: string; readonly app: string }
  | { readonly tipo: 'confirmar' | 'email' | 'desfazer'; readonly email: string };

/** O código do link (64 hex) ou o e-mail com o código de 8 letras que a pessoa digitou. */
export type CodigoDoCadastro = { readonly codigo: string } | { readonly email: string; readonly codigo: string };

const pedidoDoCodigo = (c: CodigoDoCadastro) => ('email' in c ? { email: c.email.trim().toLowerCase(), codigo: c.codigo.trim() } : { codigo: c.codigo.trim() });

/**
 * Abre o link (ou confere o código digitado). Na conta nova, só mostra (o nome e o e-mail; a tela pede a senha); no
 * confirmar, no trocar e no desfazer, já termina. O código errado dá `codigo_invalido` (com `restam`, se digitado).
 */
export async function verCadastro(c: CodigoDoCadastro): Promise<Resposta<{ cadastro: Cadastro }>> {
  if (!c.codigo.trim()) return falha('vazio');
  const r = await pedir<{ cadastro?: unknown }>('POST', 'conta/cadastro', pedidoDoCodigo(c));
  if (!r.ok) return r;
  const x = r.cadastro as Record<string, unknown> | undefined;
  if (!x || typeof x['email'] !== 'string') return falha('servidor');
  if (x['tipo'] === 'conta') return { ok: true, cadastro: { tipo: 'conta', nome: String(x['nome'] ?? ''), email: x['email'], app: String(x['app'] ?? '') } };
  if (x['tipo'] === 'confirmar' || x['tipo'] === 'email' || x['tipo'] === 'desfazer') {
    const agora = contaAtual();
    if (x['tipo'] !== 'desfazer' && !agora.carregando && agora.conta) mudarConta({ ...agora.conta, email: x['email'], email_confirmado: true });
    return { ok: true, cadastro: { tipo: x['tipo'], email: x['email'] } };
  }
  return falha('servidor');
}

/** Passo 2: a senha. As chaves nascem aqui, a conta nasce com o e-mail confirmado e já entra (o kit volta). */
export async function terminarCadastro(c: CodigoDoCadastro, senha: string, o: Opcoes = {}): Promise<ComConta> {
  if (!senha) return falha('vazio');
  if (senha.length < 8) return falha('senha_curta');
  const sessao = await sessaoDoServidor();
  if (!sessao.ok) return sessao;
  const kdf = novosParametros();
  const k = await derivar(senha, kdf, o.aoProgredir);
  const nova = novaPessoa(idiomaDoKit(o.idioma ?? 'pt-BR'));
  const pac = fazerPacote(nova.kit.semente, k, kdf, sessao);
  apagar(k.entrar, k.cofre);
  const kit = kitDe(nova.kit.semente, nova.kit.idioma);
  apagar(nova.kit.semente);
  const r = await pedir<{ conta: Conta; chaves: unknown }>('POST', 'conta/cadastro', { ...pedidoDoCodigo(c), chaves: pac.chaves });
  if (!r.ok) return r;
  return depoisDeNascer(r, pac, kit, r.conta.email);
}

/** A conta de antes do e-mail confirmado: manda o link "Confirme o seu e-mail" (`confirmado` = já estava). */
export async function pedirConfirmacaoDoEmail(app: string, idioma: string): Promise<Resposta<{ confirmado: boolean }>> {
  const r = await pedir<{ confirmado?: unknown }>('POST', 'conta/confirmar-email', { app, idioma });
  if (!r.ok) return r;
  return { ok: true, confirmado: r.confirmado === true };
}

/**
 * O primeiro acesso de um site recém-instalado (o Vernákula: a conta de administração e a escola, com o código de
 * instalação). Como criar conta: a pessoa nasce aqui e a senha não vai, vai o pacote.
 */
export async function primeiroAcesso(
  d: { codigo: string; organizacao: string; nome: string; email: string; senha: string; idioma: string },
  o: Opcoes = {},
): Promise<ComConta> {
  const email = d.email.trim().toLowerCase();
  if (!d.codigo || !d.organizacao.trim() || !d.nome.trim() || !email || !d.senha) return falha('vazio');
  if (d.senha.length < 8) return falha('senha_curta');
  const sessao = await sessaoDoServidor();
  if (!sessao.ok) return sessao;
  const kdf = novosParametros();
  const k = await derivar(d.senha, kdf, o.aoProgredir);
  const nova = novaPessoa(idiomaDoKit(o.idioma ?? d.idioma));
  const pac = fazerPacote(nova.kit.semente, k, kdf, sessao);
  apagar(k.entrar, k.cofre);
  const kit = kitDe(nova.kit.semente, nova.kit.idioma);
  apagar(nova.kit.semente);
  const r = await pedir<{ conta: Conta; chaves: unknown }>('POST', 'conta/primeira', {
    codigo: d.codigo,
    organizacao: d.organizacao.trim(),
    nome: d.nome.trim(),
    email,
    chaves: pac.chaves,
  });
  if (!r.ok) return r;
  return depoisDeNascer(r, pac, kit, email);
}

/**
 * A senha nova pelo link do e-mail. Manda sempre o pacote feito com ela: a conta de antes o usa (a pessoa nasce, e o
 * kit volta); a conta que já tinha chaves fica com o cofre TRANCADO (abre com o kit, a cópia deste aparelho ou outro
 * aparelho seu).
 */
export async function redefinir(codigo: string, nova: string, o: Opcoes = {}): Promise<ComConta> {
  if (!nova) return falha('vazio');
  if (nova.length < 8) return falha('senha_curta');
  const sessao = await sessaoDoServidor();
  if (!sessao.ok) return sessao;
  const kdf = novosParametros();
  const k = await derivar(nova, kdf, o.aoProgredir);
  const pessoa = novaPessoa(idiomaDoKit(o.idioma ?? 'pt-BR'));
  const pac = fazerPacote(pessoa.kit.semente, k, kdf, sessao);
  const kit = kitDe(pessoa.kit.semente, pessoa.kit.idioma);
  apagar(pessoa.kit.semente);
  try {
    const r = await pedir<{ conta: Conta; chaves: unknown }>('POST', 'conta/redefinir', { codigo, entrar: b64(k.entrar), kdf, chaves: pac.chaves });
    if (!r.ok) return r;
    const est = lerEstado(r.chaves);
    lembrarContaComChaves(hashDoEmail(r.conta.email));
    const situacao = await preparando<Situacao>(async () => {
      mudarConta(r.conta);
      if (est && !est.antiga && !est.trancado && est.pessoa?.endereco === pac.pessoa) {
        await marcarServidor(pac.pessoa);
        gravarAparelho(pac.pessoa, pac.local);
        mudar(est);
        await lerCaixaDeEntrada();
        return { tipo: 'aberto', kitConferido: false, kit };
      }
      return est ? depoisDeEntrar(est, k) : { tipo: 'antiga' };
    });
    return { ok: true, conta: r.conta, situacao };
  } finally {
    apagar(k.entrar, k.cofre);
  }
}

/**
 * A senha nova só com o kit, num servidor sem e-mail (o `esqueciSenha` responde `email_desligado` com `kit`). A pessoa das 12
 * palavras assina a chave de entrar e o cofre novos, e o servidor acha a conta por ela: a tela não pergunta o e-mail.
 */
export async function redefinirComKit(palavras: string, nova: string, o: Opcoes = {}): Promise<ComConta> {
  if (!palavras.trim() || !nova) return falha('vazio');
  if (nova.length < 8) return falha('senha_curta');
  const kit = pessoaDoKit(palavras);
  if (!kit.ok) return falha(erroDoKit(kit.erro));
  try {
    const kdf = novosParametros();
    const k = await derivar(nova, kdf, o.aoProgredir);
    try {
      const d = await desafioNovo();
      if (!d.ok) return d;
      const pedido = assinarSenhaPeloKit(kit.identidade, { servidor: d.servidor, entrar: b64(k.entrar), cofre: fecharCofre(kit.semente, k.cofre, kdf), desafio: d.desafio });
      const r = await pedir<{ conta: Conta; chaves: unknown }>('POST', 'conta/recuperar', { pedido });
      if (!r.ok) return r;
      const est = lerEstado(r.chaves);
      if (!est) return falha('servidor');
      lembrarContaComChaves(hashDoEmail(r.conta.email));
      const situacao = await preparando<Situacao>(async () => {
        mudarConta(r.conta);
        return depoisDeEntrar(est, k);
      });
      return { ok: true, conta: r.conta, situacao };
    } finally {
      apagar(k.entrar, k.cofre);
    }
  } catch {
    return falha('kdf');
  } finally {
    apagar(kit.semente);
  }
}

// ---------- o cofre trancado ----------

/** Trancado e sem as chaves da senha na memória (a página recarregou): as ações abaixo pedem a senha de novo. */
export function precisaDaSenha(): boolean {
  return pendente === null;
}

/** Este aparelho guarda a cópia cifrada da pessoa da conta (o `abrirComCopia` e o `aprovarPedido` precisam dela). */
export function temCopiaDesteAparelho(): boolean {
  const p = estadoAtual?.pessoa?.endereco;
  const local = p ? lerAparelho(p) : null;
  return !!local?.guardado && sementeDoAparelho(local) !== null;
}

/** O código de erro do kit lido (`kit_quantidade`, `kit_palavra` com as posições, `kit_conferencia`). */
const erroDoKit = (erro: string) => (erro === 'quantidade' ? 'kit_quantidade' : erro === 'palavra-desconhecida' ? 'kit_palavra' : 'kit_conferencia');

async function garantirPendente(senha: string | undefined, o: Opcoes): Promise<Resposta<{ estado: EstadoDasChaves }>> {
  const v = await verChaves();
  if (!v.ok) return v;
  const e = v.chaves;
  if (!e.pessoa || e.antiga) return falha('antiga');
  if (!e.trancado) return falha('nao_trancado');
  if (pendente && pendente.pessoa === e.pessoa.endereco) return { ok: true, estado: e };
  if (!senha) return falha('senha_atual');
  if (!parametrosValidos(e.kdf)) return falha('kdf');
  const k = await derivar(senha, e.kdf, o.aoProgredir);
  pendente = { kdf: e.kdf, entrar: k.entrar, cofre: k.cofre, pessoa: e.pessoa.endereco };
  return { ok: true, estado: e };
}

/** Refaz o cofre com a senha de agora (a semente veio do kit, da cópia ou de outro aparelho) e destranca. */
async function refazerCofre(semente: Uint8Array, e: EstadoDasChaves, novaGuarda: boolean): Promise<Resposta<{ chaves: EstadoDasChaves }>> {
  if (!pendente) return falha('senha_atual');
  const pessoa = identidadeDaSemente(semente);
  const cofre = fecharCofre(semente, pendente.cofre, pendente.kdf);
  const r = await pedir<{ chaves: unknown }>('POST', 'chaves/cofre', { cofre, assinatura: assinarCofre(pessoa, cofre) });
  if (!r.ok) return r;
  const est = lerEstado(r.chaves) ?? { ...e, trancado: false, esperaAte: null };
  mudar(est);
  const l = await ligarAparelho(semente, est, novaGuarda);
  if (l.ok) await revogarOsTirados(semente);
  return l;
}

/** Abre o cofre trancado com as 12 palavras. `senha` só quando `precisaDaSenha()`. */
export async function abrirComKit(palavras: string | readonly string[], senha?: string, o: Opcoes = {}): Promise<Resposta<{ chaves: EstadoDasChaves }>> {
  const k = pessoaDoKit(palavras);
  if (!k.ok) return falha(erroDoKit(k.erro), k.posicoes ? { posicoes: k.posicoes } : {});
  try {
    const p = await garantirPendente(senha, o);
    if (!p.ok) return p;
    if (k.identidade.endereco !== p.estado.pessoa?.endereco) return falha('kit_outra_pessoa');
    return await refazerCofre(k.semente, p.estado, false);
  } finally {
    apagar(k.semente);
  }
}

/** Abre o cofre trancado com a cópia deste aparelho (a ponte entrega a guarda e avisa por e-mail). */
export async function abrirComCopia(senha?: string, o: Opcoes = {}): Promise<Resposta<{ chaves: EstadoDasChaves }>> {
  const p = await garantirPendente(senha, o);
  if (!p.ok) return p;
  const e = p.estado;
  const local = e.pessoa ? lerAparelho(e.pessoa.endereco) : null;
  const ap = local ? sementeDoAparelho(local) : null;
  if (!local || !ap || !(await ligarCopia(e))) return falha('sem_copia');
  const g = await pedir<{ guarda: string }>('POST', 'chaves/guarda', {});
  if (!g.ok) return g;
  const guarda = doBase64url(g.guarda);
  const semente = guarda ? abrirGuardado(local.guardado, guarda, ap.endereco) : null;
  if (guarda) apagar(guarda);
  return comSementeAberta(e, semente, (s) => refazerCofre(s, estadoAtual ?? e, true));
}

export interface PedidoAoOutroAparelho {
  /** Os 6 algarismos ("123 456") que o outro aparelho também mostra. */
  readonly codigo: string;
  /** Espera o outro aparelho aprovar (até 15 min); destranca e liga este aparelho. */
  esperar(): Promise<Resposta<{ chaves: EstadoDasChaves }>>;
  /** Desiste de esperar. */
  cancelar(): void;
}

/**
 * "Confirme no outro aparelho": este aparelho (novo) pede a um aparelho seu já aberto que lhe entregue a semente.
 * Mostra o código; no outro aparelho, a pessoa digita esse código e aprova (`aprovarPedido`, M8).
 */
export async function pedirAoOutroAparelho(senha?: string, o: Opcoes & { intervalo?: number } = {}): Promise<Resposta<{ pedido: PedidoAoOutroAparelho }>> {
  const p = await garantirPendente(senha, o);
  if (!p.ok) return p;
  const novo = novoAparelho();
  const r = await pedir<{ pedido: { id: number } }>('POST', 'chaves/pedidos', { publicas: publicasParaJson(novo.identidade.publicas), nome: nomePadraoDoAparelho() });
  if (!r.ok) {
    apagar(novo.semente);
    return r;
  }
  let parar = false;
  const intervalo = o.intervalo ?? 3000;
  const ate = Date.now() + 15 * 60_000;
  const esperar = async (): Promise<Resposta<{ chaves: EstadoDasChaves }>> => {
    try {
      while (!parar && Date.now() < ate) {
        const c = await pedir<{ caixas: { contexto: string; caixa: string }[] }>('GET', `chaves/caixa?para=${novo.identidade.endereco}`);
        const x = c.ok && Array.isArray(c.caixas) ? c.caixas.find((y) => y?.contexto === 'semente-da-pessoa') : undefined;
        const bytes = x && typeof x.caixa === 'string' ? doBase64url(x.caixa) : null;
        if (bytes) {
          const semente = receberSemente(novo.identidade, bytes);
          const e = estadoAtual ?? p.estado;
          // a semente nova chegou: este aparelho se apresenta com o par do pedido
          if (semente && e.pessoa && identidadeDaSemente(semente).endereco === e.pessoa.endereco) {
            const cert = apresentarAparelho(identidadeDaSemente(semente), novo.identidade, nomePadraoDoAparelho());
            gravarAparelho(e.pessoa.endereco, { v: 1, semente: b64(novo.semente), certificado: cert, guardado: guardarSemente(semente, novo.identidade.endereco).guardado, caixas: {} });
            // o guardado acima é provisório: o `ligarAparelho` troca a guarda (vai à ponte junto do certificado)
          }
          return await comSementeAberta(e, semente, (s) => refazerCofre(s, e, true));
        }
        if (!c.ok && c.erro !== 'rede') return c;
        await new Promise((ok) => setTimeout(ok, intervalo));
      }
      return falha(parar ? 'cancelado' : 'pedido_vencido');
    } finally {
      apagar(novo.semente);
    }
  };
  return {
    ok: true,
    pedido: {
      codigo: codigoDoAparelho(novo.identidade.publicas),
      esperar,
      cancelar: () => {
        parar = true;
      },
    },
  };
}

/**
 * Sem kit e sem outro aparelho: a conta recomeça com uma pessoa nova. O que estava cifrado para a pessoa de antes não
 * abre mais, e os aparelhos de antes saem (a tela avisa antes). O kit novo volta para a tela mostrar.
 */
export async function comecarPessoaNova(senha?: string, o: Opcoes = {}): Promise<Resposta<{ chaves: EstadoDasChaves; kit: KitParaMostrar }>> {
  const p = await garantirPendente(senha, o);
  if (!p.ok) return p;
  const sessao = await sessaoDoServidor();
  if (!sessao.ok) return sessao;
  if (!pendente) return falha('senha_atual');
  const antes = p.estado.pessoa?.endereco ?? '';
  const nova = novaPessoa(idiomaDoKit(o.idioma ?? 'pt-BR'));
  const pac = fazerPacote(nova.kit.semente, { entrar: pendente.entrar, cofre: pendente.cofre }, pendente.kdf, sessao);
  const kit = kitDe(nova.kit.semente, nova.kit.idioma);
  apagar(nova.kit.semente);
  const r = await pedir<{ chaves: unknown }>('POST', 'chaves/pessoa', { entrar: pac.chaves.entrar, chaves: pac.chaves });
  if (!r.ok) return r;
  if (await servidorDoAparelhoEhEste(antes)) apagarAparelho(antes);
  await marcarServidor(pac.pessoa);
  gravarAparelho(pac.pessoa, pac.local);
  const est = lerEstado(r.chaves);
  if (!est) return falha('servidor');
  mudar(est);
  return { ok: true, chaves: est, kit };
}

// ---------- com a conta aberta: a prova da senha, trocar a senha, o kit ----------

/** Abre o cofre com a senha (o estado vem da ponte agora). Devolve a semente: quem chama a apaga. */
async function abrirComSenhaAtual(senha: string, o: Opcoes): Promise<Resposta<{ estado: EstadoDasChaves; senha: ChavesDaSenha; semente: Uint8Array | null }>> {
  const v = await verChaves();
  if (!v.ok) return v;
  const e = v.chaves;
  if (e.antiga || !e.pessoa) return falha('antiga');
  if (!parametrosValidos(e.kdf)) return falha('kdf');
  const k = await derivar(senha, e.kdf, o.aoProgredir);
  const semente = e.trancado ? null : abrirCofre(e.cofre, k.cofre);
  if (!e.trancado && (!semente || identidadeDaSemente(semente).endereco !== e.pessoa.endereco)) {
    if (semente) apagar(semente);
    apagar(k.entrar, k.cofre);
    return falha('senha_atual'); // a senha errada não abre o cofre
  }
  return { ok: true, estado: e, senha: k, semente };
}

/**
 * FB-0066: a conta está aberta, mas este aparelho não tem as chaves dela (o app instalado no iPhone leva só a sessão do
 * Safari; o navegador que apagou os dados; o aparelho que foi tirado da conta): abre o cofre com a senha e liga este
 * aparelho, com todas as gerações da chave de caixa (também o que faltava aqui, FB-0070). Os ouvintes do
 * `aoMudarChaves` ficam sabendo (o app liga os documentos). Com o cofre trancado: `trancado` (o kit ou outro aparelho).
 */
export async function abrirNesteAparelho(senha: string, o: Opcoes = {}): Promise<Resposta<{ chaves: EstadoDasChaves }>> {
  if (!senha) return falha('vazio');
  const a = await abrirComSenhaAtual(senha, o);
  if (!a.ok) return a;
  try {
    if (a.estado.trancado || !a.semente) return falha('trancado');
    const semente = a.semente;
    return await preparando(() => ligarAparelho(semente, a.estado));
  } finally {
    if (a.semente) apagar(a.semente);
    apagar(a.senha.entrar, a.senha.cofre);
  }
}

/**
 * Os campos que provam a senha de agora para a ponte (excluir a conta, trocar o e-mail): `entrar_atual`. A conta de
 * antes (sem chaves) não tem como provar sem mandar a senha em claro (M3): `antiga` (a tela leva ao "esqueci a senha").
 */
export async function provaDaSenha(senha: string, o: Opcoes = {}): Promise<Resposta<{ campos: { entrar_atual: string } }>> {
  if (!senha) return falha('senha_atual');
  const v = await verChaves();
  if (!v.ok) return v.erro === 'rota' ? falha('servidor_antigo') : v;
  if (v.chaves.antiga) return falha('antiga');
  if (!parametrosValidos(v.chaves.kdf)) return falha('kdf');
  const k = await derivar(senha, v.chaves.kdf, o.aoProgredir);
  const campos = { entrar_atual: b64(k.entrar) };
  apagar(k.entrar, k.cofre);
  return { ok: true, campos };
}

/** Troca a senha: o cofre é refeito com a nova (assinado pela pessoa). Com o cofre trancado, só os parâmetros mudam. */
export async function trocarSenha(atual: string, nova: string, o: Opcoes = {}): Promise<Resposta<{ chaves: EstadoDasChaves }>> {
  if (!atual) return falha('senha_atual');
  if (!nova) return falha('vazio');
  if (nova.length < 8) return falha('senha_curta');
  const v = await verChaves();
  if (!v.ok) return v;
  const kdf = novosParametros();
  if (v.chaves.antiga) return falha('antiga'); // M3: a conta de antes troca pelo "esqueci a senha"
  const a = await abrirComSenhaAtual(atual, o);
  if (!a.ok) return a;
  const k = await derivar(nova, kdf, o.aoProgredir);
  try {
    const base = { entrar_atual: b64(a.senha.entrar), entrar: b64(k.entrar) };
    let corpo: object;
    if (a.semente) {
      const cofre = fecharCofre(a.semente, k.cofre, kdf);
      corpo = { ...base, cofre, assinatura: assinarCofre(identidadeDaSemente(a.semente), cofre) };
    } else corpo = { ...base, kdf };
    const r = await pedir<{ chaves: unknown }>('POST', 'conta/senha', corpo);
    if (!r.ok) return r;
    const est = lerEstado(r.chaves);
    if (!est) return falha('servidor');
    if (est.trancado && est.pessoa && parametrosValidos(est.kdf)) {
      esquecerPendente();
      pendente = { kdf: est.kdf, entrar: k.entrar.slice(), cofre: k.cofre.slice(), pessoa: est.pessoa.endereco };
    }
    mudar(est);
    return { ok: true, chaves: est };
  } finally {
    if (a.semente) apagar(a.semente);
    apagar(a.senha.entrar, a.senha.cofre, k.entrar, k.cofre);
  }
}

/** "Ver o meu kit": as 12 palavras de novo, com a senha (o cofre abre, a semente some logo). */
export async function verKit(senha: string, o: Opcoes = {}): Promise<Resposta<{ kit: KitParaMostrar }>> {
  const a = await abrirComSenhaAtual(senha, o);
  if (!a.ok) return a;
  apagar(a.senha.entrar, a.senha.cofre);
  if (!a.semente) return falha('trancado');
  try {
    return { ok: true, kit: kitDe(a.semente, idiomaDoKit(o.idioma ?? 'pt-BR')) };
  } finally {
    apagar(a.semente);
  }
}

/** Confere as palavras que a pessoa escreveu nas posições pedidas (0 a 11). */
export function conferirPalavras(kit: KitParaMostrar, posicoes: readonly number[], respostas: readonly string[]): boolean {
  return posicoes.length > 0 && posicoes.every((p, i) => {
    const certa = kit.palavras[p];
    const dada = separarPalavras(respostas[i] ?? '');
    const c = certa === undefined ? '' : (separarPalavras(certa)[0] ?? '');
    const d = dada.length === 1 ? dada[0]! : '';
    return c !== '' && (d === c || (d.length >= 4 && c.startsWith(d)));
  });
}

/** Três posições diferentes, sorteadas, para conferir o kit. */
export function posicoesParaConferir(): number[] {
  const todas = Array.from({ length: 12 }, (_, i) => i);
  const r = new Uint32Array(12);
  crypto.getRandomValues(r);
  for (let i = 11; i > 0; i--) {
    const j = r[i]! % (i + 1);
    [todas[i], todas[j]] = [todas[j]!, todas[i]!];
  }
  return todas.slice(0, 3).sort((a, b) => a - b);
}

/** A pessoa conferiu o kit (as 3 palavras): o lembrete some. */
export async function marcarKitConferido(): Promise<Resposta> {
  const r = await pedir('POST', 'chaves/kit', {});
  if (r.ok && estadoAtual) mudar({ ...estadoAtual, kit_conferido: true });
  return r;
}

// ---------- "Seus aparelhos" ----------

export interface Aparelho {
  readonly endereco: string;
  readonly nome: string;
  readonly criado: number;
  readonly vistoEm: string | null;
  readonly revogado: boolean;
  /** Tirado por outro aparelho da pessoa, sem a senha (X2c-4): sai de vez (a revogação) quando o cofre abrir. */
  readonly tirado: boolean;
  /** É este aparelho (o da sessão). */
  readonly este: boolean;
  /** O certificado confere (assinado pela pessoa da conta). Um aparelho que não confere não recebe nada. */
  readonly confere: boolean;
  readonly publicas: ChavesPublicas | null;
  /** Aprovado por uma mídia (M1), e ela ainda não voltou: já pode ser tirado, e o servidor não lhe entrega nada (`publicas: null`). */
  readonly esperando: boolean;
}

export async function listarAparelhos(): Promise<Resposta<{ aparelhos: Aparelho[] }>> {
  const v = estadoAtual?.pessoa ? { ok: true as const, chaves: estadoAtual } : await verChaves();
  if (!v.ok) return v;
  const pessoa = v.chaves.pessoa?.endereco;
  const r = await pedir<{ aparelhos: Record<string, unknown>[]; esperando?: Record<string, unknown>[] }>('GET', 'chaves/aparelhos');
  if (!r.ok) return r;
  const aparelhos = (Array.isArray(r.aparelhos) ? r.aparelhos : []).map((a): Aparelho => {
    const c = pessoa ? conferirAparelho(a['certificado'], { pessoa }) : null;
    const confere = c?.ok === true && c.aparelho === a['endereco'];
    return {
      endereco: String(a['endereco'] ?? ''),
      nome: String(a['nome'] ?? ''),
      criado: Number(a['criado'] ?? 0),
      vistoEm: typeof a['visto_em'] === 'string' ? a['visto_em'] : null,
      revogado: a['revogacao'] !== null && a['revogacao'] !== undefined,
      tirado: typeof a['tirado_em'] === 'string',
      este: a['este'] === true,
      confere,
      publicas: confere && c?.ok ? c.publicas : null,
      esperando: false,
    };
  });
  const esperando = (Array.isArray(r.esperando) ? r.esperando : []).map(
    (a): Aparelho => ({
      endereco: String(a['endereco'] ?? ''),
      nome: String(a['nome'] ?? ''),
      criado: Number(a['criado'] ?? 0),
      vistoEm: null,
      revogado: a['revogacao'] !== null && a['revogacao'] !== undefined,
      tirado: false,
      este: false,
      confere: false,
      publicas: null,
      esperando: true,
    }),
  );
  return { ok: true, aparelhos: [...aparelhos, ...esperando] };
}

/**
 * Revoga um aparelho (com a senha, que abre o cofre): nasce a geração seguinte da chave de caixa, entregue só aos
 * aparelhos que ficam e cujo certificado confere; o revogado sai da conta.
 */
export async function revogar(endereco: string, senha: string, o: Opcoes = {}): Promise<Resposta<{ chaves: EstadoDasChaves }>> {
  const a = await abrirComSenhaAtual(senha, o);
  if (!a.ok) return a;
  apagar(a.senha.entrar, a.senha.cofre);
  if (!a.semente) return falha('trancado');
  const semente = a.semente;
  try {
    return await revogarComSemente(semente, a.estado, endereco);
  } finally {
    apagar(semente);
  }
}

/**
 * Os aparelhos tirados sem a senha (X2c-4) saem de vez quando o cofre abre: cada um é revogado (a geração nova vai só
 * para quem fica). Falhar aqui não desfaz o cofre aberto: o tirado já não tem guarda nem sessão.
 */
async function revogarOsTirados(semente: Uint8Array): Promise<void> {
  const l = await listarAparelhos();
  if (!l.ok) return;
  for (const x of l.aparelhos.filter((y) => y.tirado && !y.revogado)) {
    const e = estadoAtual;
    if (!e || e.trancado) return;
    const r = await revogarComSemente(semente, e, x.endereco);
    if (!r.ok) return;
  }
}

/** Revoga com a semente já aberta (quem chama a apaga). */
async function revogarComSemente(semente: Uint8Array, estado: EstadoDasChaves, endereco: string): Promise<Resposta<{ chaves: EstadoDasChaves }>> {
  const l = await listarAparelhos();
  if (!l.ok) return l;
  const g = estado.geracao + 1;
  const nova = chaveDeCaixa(semente, g);
  const pessoa = identidadeDaSemente(semente);
  const entregas = l.aparelhos
    .filter((x) => !x.revogado && !x.tirado && x.endereco !== endereco && x.confere && x.publicas)
    .map((x) => ({ para: x.endereco, caixa: b64(fecharCaixa(x.publicas!.cifrar, contextoDeGeracao(g), nova.segredo)) }));
  const r = await pedir<{ chaves: unknown }>('POST', 'chaves/aparelhos/revogar', { revogacao: revogarAparelho(pessoa, endereco), caixa: declararCaixa(semente, g), entregas });
  apagar(nova.segredo);
  if (!r.ok) return r;
  const est = lerEstado(r.chaves) ?? estado;
  mudar(est);
  const local = lerAparelho(pessoa.endereco);
  if (local) gravarAparelho(pessoa.endereco, comGeracoes(local, semente, est.geracao));
  declararPara(pessoa.endereco, semente, est.geracao);
  await lerCaixaDeEntrada();
  return { ok: true, chaves: est };
}

// ---------- o pedido assinado por este aparelho, sem a senha e sem sessão (X2c-4: M1c e M1d) ----------

/** Um aparelho da conta, visto pelo pedido assinado (`ver`). */
export interface AparelhoDoAviso {
  readonly endereco: string;
  readonly nome: string;
  readonly criado: number;
  readonly vistoEm: string | null;
  readonly tirado: boolean;
  /** É este aparelho (o que assinou). */
  readonly este: boolean;
}

/** O que a ponte diz a um aparelho da pessoa, sem sessão: a senha redefinida, a espera e os aparelhos da conta. */
export interface AvisoDoAparelho {
  readonly trancado: boolean;
  readonly redefinidaEm: number | null;
  readonly esperaAte: number | null;
  /** A senha de antes ainda pode voltar (cancelar a redefinição). */
  readonly podeCancelar: boolean;
  readonly aparelhos: readonly AparelhoDoAviso[];
}

/** Este navegador tem as chaves de um aparelho de alguma conta (o par e o certificado)? Sem cifra, sem pedido. */
export function temAparelhoGuardado(): boolean {
  const p = pessoaDesteAparelho();
  return p !== null && lerAparelho(p) !== null;
}

/**
 * Assina e manda um pedido (§13 da especificação): o desafio da ponte, a assinatura do par deste aparelho. O
 * aparelho que a ponte não reconhece mais (revogado, tirado, de outra pessoa) dá `assinatura`, e as chaves daqui,
 * que não servem mais, são apagadas. No computador, só o servidor em que o aparelho foi ligado recebe o pedido.
 */
async function pedidoAssinado<T extends object>(acao: 'ver' | 'tirar' | 'cancelar', alvo: string | null): Promise<Resposta<T>> {
  const servidor = await servidorDeAgora();
  const pessoa = (servidor ? pessoaDoServidor(servidor.base) : null) ?? pessoaDesteAparelho();
  const local = pessoa ? lerAparelho(pessoa) : null;
  const ap = local ? sementeDoAparelho(local) : null;
  if (!pessoa || !ap || !(await servidorDoAparelhoEhEste(pessoa))) return falha('sem_aparelho');
  const d = await desafioNovo();
  if (!d.ok) return d;
  let pedido;
  try {
    pedido = assinarPedido(ap, pessoa, acao, alvo, d.desafio, d.servidor);
  } catch {
    return falha('nao_existe'); // o alvo mal escrito ou este mesmo aparelho
  }
  const r = await pedir<T>('POST', 'chaves/assinado', { pedido });
  if (!r.ok && r.erro === 'assinatura') apagarAparelho(pessoa);
  return r;
}

/** `ver`: o aviso da senha redefinida (para os aparelhos da pessoa que ficaram sem sessão). */
export async function verAvisoDoAparelho(): Promise<Resposta<{ aviso: AvisoDoAparelho }>> {
  const r = await pedidoAssinado<Record<string, unknown>>('ver', null);
  if (!r.ok) return r;
  const lista = Array.isArray(r['aparelhos']) ? (r['aparelhos'] as Record<string, unknown>[]) : [];
  return {
    ok: true,
    aviso: {
      trancado: r['trancado'] === true,
      redefinidaEm: milissegundos(r['redefinida_em']),
      esperaAte: milissegundos(r['espera_ate']),
      podeCancelar: r['pode_cancelar'] === true,
      aparelhos: lista.map((a) => ({
        endereco: String(a['endereco'] ?? ''),
        nome: String(a['nome'] ?? ''),
        criado: Number(a['criado'] ?? 0),
        vistoEm: typeof a['visto_em'] === 'string' ? a['visto_em'] : null,
        tirado: a['tirado'] === true,
        este: a['este'] === true,
      })),
    },
  };
}

/**
 * "Tirar este aparelho" por outro aparelho da pessoa, sem a senha (só com o cofre trancado): o tirado perde a guarda,
 * as sessões e o "lembrar"; sai de vez (a revogação) quando o cofre abrir.
 */
export async function tirarAparelho(endereco: string): Promise<Resposta> {
  return pedidoAssinado('tirar', endereco);
}

/**
 * "Não fui eu": cancela a redefinição da senha pelo e-mail. A senha de antes volta a valer, quem redefiniu sai da
 * conta (todas as sessões caem) e a pessoa recebe um e-mail.
 */
export async function cancelarRedefinicao(): Promise<Resposta> {
  return pedidoAssinado('cancelar', null);
}

export interface PedidoAberto {
  readonly id: number;
  readonly aparelho: string;
  readonly nome: string;
  readonly criadoEm: string;
  /** O código que o aparelho novo mostra; a pessoa confere antes de aprovar. */
  readonly codigo: string;
  readonly publicas: ChavesPublicas;
}

/** Os pedidos de aparelhos novos esperando por este (o cofre está trancado e alguém pediu num aparelho novo). */
export async function listarPedidos(): Promise<Resposta<{ pedidos: PedidoAberto[] }>> {
  const r = await pedir<{ pedidos: Record<string, unknown>[] }>('GET', 'chaves/pedidos');
  if (!r.ok) return r;
  const pedidos: PedidoAberto[] = [];
  for (const p of Array.isArray(r.pedidos) ? r.pedidos : []) {
    const publicas = publicasDoJson(p['publicas']);
    if (!publicas || typeof p['id'] !== 'number') continue;
    pedidos.push({ id: p['id'], aparelho: String(p['aparelho'] ?? ''), nome: String(p['nome'] ?? ''), criadoEm: String(p['criado_em'] ?? ''), codigo: codigoDoAparelho(publicas), publicas });
  }
  return { ok: true, pedidos };
}

/** Os erros do código digitado, por pedido (3 erros recusam o pedido: M8). */
const errosDoCodigo = new Map<number, number>();
export const TENTATIVAS_DO_CODIGO = 3;

/**
 * Aprova o pedido: a pessoa DIGITA aqui os 6 algarismos que o aparelho novo mostra (M8: só quem está com o aparelho
 * novo na mão sabe o código; comparar e clicar não protegia de quem pediu com o e-mail da pessoa). Código certo: abre a
 * cópia deste aparelho (a ponte entrega a guarda e avisa por e-mail) e leva a semente ao novo. Três erros recusam o
 * pedido (`codigo_recusado`); antes disso, `codigo_errado` com `restam`.
 */
export async function aprovarPedido(p: PedidoAberto, digitado: string): Promise<Resposta<{ restam?: number }>> {
  const limpo = digitado.replace(/\D/g, '');
  const certo = p.codigo.replace(/\D/g, '');
  if (limpo.length !== certo.length || !iguais(utf8ToBytes(limpo), utf8ToBytes(certo))) {
    const erros = (errosDoCodigo.get(p.id) ?? 0) + 1;
    errosDoCodigo.set(p.id, erros);
    if (erros >= TENTATIVAS_DO_CODIGO) {
      errosDoCodigo.delete(p.id);
      await recusarPedido(p.id);
      return falha('codigo_recusado');
    }
    return { ok: false, erro: 'codigo_errado', restam: TENTATIVAS_DO_CODIGO - erros };
  }
  errosDoCodigo.delete(p.id);
  const e = estadoAtual?.pessoa ? estadoAtual : (await verChaves()).ok ? estadoAtual : null;
  const local = e?.pessoa ? lerAparelho(e.pessoa.endereco) : null;
  const ap = local ? sementeDoAparelho(local) : null;
  if (!e || !local || !ap) return falha('sem_copia');
  if (!(await ligarCopia(e))) return falha('sem_copia');
  const g = await pedir<{ guarda: string }>('POST', 'chaves/guarda', { pedido: p.id });
  if (!g.ok) return g;
  const guarda = doBase64url(g.guarda);
  const semente = guarda ? abrirGuardado(local.guardado, guarda, ap.endereco) : null;
  if (guarda) apagar(guarda);
  return comSementeAberta(estadoAtual ?? e, semente, async (s) => {
    const r = await pedir('POST', 'chaves/caixa', { para: p.aparelho, contexto: 'semente-da-pessoa', caixa: b64(levarSemente(s, p.publicas.cifrar)) });
    if (!r.ok) return r;
    // a guarda deste aparelho saiu da ponte: troca por outra
    await ligarAparelho(s, estadoAtual ?? e, true);
    return { ok: true };
  });
}

export const recusarPedido = (id: number) => pedir('POST', `chaves/pedidos/${id}/recusar`, {});

// ---------- o que o resto do app precisa saber ----------

/** O que os documentos do núcleo precisam deste aparelho (X6): a pessoa, o par (assina os envelopes) e o certificado. */
export interface AparelhoParaDocumentos {
  readonly pessoa: string;
  readonly identidade: Identidade;
  readonly certificado: unknown;
}

/**
 * As chaves deste aparelho para os documentos, se a conta que entrou tem chaves aqui e o cofre está aberto; senão
 * `null` (o app segue sem o núcleo). Não pede nada à ponte.
 */
export function aparelhoParaDocumentos(): AparelhoParaDocumentos | null {
  const e = estadoAtual;
  const pessoa = e?.pessoa?.endereco;
  if (!e || !pessoa || e.trancado) return null;
  const local = lerAparelho(pessoa);
  const identidade = local ? sementeDoAparelho(local) : null;
  if (!local || !identidade) return null;
  const c = conferirAparelho(local.certificado, { pessoa });
  if (!c.ok || c.aparelho !== identidade.endereco) return null;
  return { pessoa, identidade, certificado: local.certificado };
}

/**
 * O que, nas chaves deste aparelho, obriga um app a ligar os documentos de novo: o aparelho e as gerações que ele tem ('' = as chaves
 * não estão abertas aqui). O `aoMudarChaves` avisa a cada resposta da ponte, também quando nada mudou, e ligar pergunta à ponte
 * (`verChaves`): quem religa a cada aviso não para mais (o castelo e o leitor da Biblioteca pediam `chaves/eu` umas 3 vezes por
 * segundo, até a AP-7). Guardar esta marca e religar só quando ela muda.
 */
export function marcaDasChavesDaqui(): string {
  const ap = aparelhoParaDocumentos();
  return ap ? `${ap.pessoa}:${ap.identidade.endereco}:${[...geracoesDesteAparelho().keys()].sort((a, b) => a - b).join(',')}` : '';
}

/** Os certificados e as revogações dos aparelhos da conta (o porteiro dos documentos confere com eles) e os nomes. */
export interface AparelhosDaConta {
  readonly certificados: readonly unknown[];
  readonly revogacoes: readonly unknown[];
  /** Endereço → nome ("Chrome · Windows"), para a tela "Rede e aparelhos". */
  readonly nomes: Readonly<Record<string, string>>;
}

const CERTIFICADOS = 'ekfrase.certificados.';

/** Os aparelhos da conta que o servidor disse da última vez, sem os das mídias. */
export function aparelhosDoServidor(pessoa: string): AparelhosDaConta {
  try {
    const j = JSON.parse(lerTexto(CERTIFICADOS + pessoa) ?? 'null') as AparelhosDaConta | null;
    if (j && Array.isArray(j.certificados) && Array.isArray(j.revogacoes) && j.nomes && typeof j.nomes === 'object') return j;
  } catch {
    // estragado: como se ele não tivesse dito
  }
  return { certificados: [], revogacoes: [], nomes: {} };
}

/** O que este aparelho sabe agora, sem perguntar a ninguém: o que o servidor disse e o que veio pelas mídias (M1). */
export const aparelhosGuardados = (pessoa: string): AparelhosDaConta => comOsDasMidias(pessoa, aparelhosDoServidor(pessoa));

function comOsDasMidias(pessoa: string, s: AparelhosDaConta): AparelhosDaConta {
  const m = lerLembrado(pessoa);
  if (m.certificados.length === 0 && m.revogacoes.length === 0) return s;
  const nomes: Record<string, string> = {};
  for (const c of m.certificados) {
    const x = conferirAparelho(c, { pessoa });
    if (x.ok) nomes[x.aparelho] = x.nome;
  }
  return { certificados: juntarPor(aparelhoDo(pessoa), s.certificados, m.certificados), revogacoes: juntarPor(aparelhoTirado(pessoa), s.revogacoes, m.revogacoes), nomes: { ...nomes, ...s.nomes } };
}

/**
 * Os aparelhos da conta para o porteiro dos documentos (X6): da ponte (`chaves/aparelhos`) e guardados neste navegador
 * para quando não houver internet. Quem confere cada certificado é o porteiro (`PorteiroSimples.apresentar`), nunca isto.
 */
export async function aparelhosDaConta(pessoa: string, pressa = false): Promise<AparelhosDaConta> {
  const r = await pedir<{ aparelhos: Record<string, unknown>[]; esperando?: Record<string, unknown>[] }>('GET', 'chaves/aparelhos', undefined, pressa);
  if (!r.ok || !Array.isArray(r.aparelhos)) return aparelhosGuardados(pessoa);
  const certificados: unknown[] = [];
  const revogacoes: unknown[] = [];
  const nomes: Record<string, string> = {};
  for (const a of r.aparelhos) {
    if (a['certificado']) certificados.push(a['certificado']);
    if (a['revogacao']) revogacoes.push(a['revogacao']);
    if (typeof a['endereco'] === 'string') nomes[a['endereco']] = String(a['nome'] ?? '').slice(0, 60);
  }
  // quem foi tirado antes de voltar (M1): o que ele ainda trouxer por uma mídia não entra
  for (const a of Array.isArray(r.esperando) ? r.esperando : []) if (a['revogacao']) revogacoes.push(a['revogacao']);
  const novo = { certificados, revogacoes, nomes };
  gravarTexto(CERTIFICADOS + pessoa, JSON.stringify(novo));
  return comOsDasMidias(pessoa, novo);
}

/** As gerações da chave de caixa que este aparelho tem (para abrir as entregas, X4). */
export function geracoesDesteAparelho(): ReadonlyMap<number, Uint8Array> {
  const p = estadoAtual?.pessoa?.endereco;
  const local = p ? lerAparelho(p) : null;
  const m = new Map<number, Uint8Array>();
  for (const [g, s] of Object.entries(local?.caixas ?? {})) {
    const b = doBase64url(s);
    if (b && b.length === 32) m.set(Number(g), b);
  }
  return m;
}

/** Só para o `por-midia.ts` (M1): o que ele precisa daqui de dentro. */
export const paraAMidia = {
  abrirComSenhaAtual,
  comGeracoes,
  declararPara,
  erroDoKit,
  mudar,
  sementeDoAparelho,
  pedir: ((metodo, rota, corpo, pressa) => pedir(metodo, rota, corpo, pressa)) as Pedir,
};
