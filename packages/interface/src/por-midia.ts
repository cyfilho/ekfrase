// SPDX-License-Identifier: MPL-2.0

/**
 * A CONTA POR UMA MÍDIA, SEM INTERNET (M1, `docs/ARQUITETURA.md` §7.6.1), do lado do app e **sem tela**. A cifra está em
 * `packages/identidade` (`por-midia.ts`), os arquivos e os documentos em `packages/transporte` (`entrada.ts`, `pacote.ts`,
 * `midia.ts`); aqui se decide de quem aceitar o quê e se guarda o que cada aparelho provou que tem. O app importa por
 * `@ekfrase/interface/por-midia.ts`.
 *
 * - **Entrar:** `pedirEntrada` faz o arquivo do pedido e o código, `aprovarEntrada` (com internet, o código e a senha) faz o da
 *   resposta, `receberEntrada` põe este aparelho na conta. Ou `entrarPelasPalavras`, na hora, com as 12 palavras do kit.
 * - **Trocar:** `levarParaAMidia` e `trazerDaMidia`, com o app inteiro (`AppNaMidia`).
 * - **Só um aparelho DESTA pessoa**, que não saiu da conta, ensina revogação, geração da chave de caixa, dados da conta e fim
 *   definitivo. O pacote de outra pessoa só traz documentos, e quem decide se eles valem é o porteiro de cada espaço.
 * - **O servidor antes dos documentos:** quem tem internet entrega a ele o certificado de quem trouxe (`chaves/aparelhos/trazer`) antes de
 *   aplicar o pacote, porque os envelopes de um aparelho que ele não conhece são recusados. Sem internet, a entrega fica guardada
 *   (`entregarOsQueFaltam`).
 */
import {
  abrirCaixa,
  abrirCaixaComSegredo,
  apagar,
  apresentarAparelho,
  conferirAparelho,
  conferirCodigo,
  conferirDeclaracaoDeCaixa,
  contextoDeGeracao,
  doBase64url,
  fecharCaixa,
  identidadeDaSemente,
  iguais,
  lerPedidoDeEntrada,
  novoAparelho,
  paraBase64url,
  pedirEntrada as pedirNaIdentidade,
  pessoaDoKit,
  publicaDaGeracao,
  receberResposta,
  responderEntrada,
  type CertificadoDeAparelho,
  type ChavesPublicasJson,
  type DeclaracaoDeCaixa,
  type OpcoesDoCodigo,
  type PedidoDeEntrada,
  type Revogacao,
} from '@ekfrase/identidade';
import {
  CAIXA_DA_CONTA,
  gravarPedidoDeEntrada,
  gravarRespostaDeEntrada,
  lerPacote,
  levarTudo,
  nomeDaResposta,
  nomeDoPacote,
  nomeDoPedido,
  trazerTudo,
  type AppNaMidia,
  type CaixasDoPacote,
  type ContaNoPacote,
  type DocNaMidia,
  type PacoteLido,
  type TrouxeTudo,
} from '@ekfrase/transporte';
import { CONTA_DO_WRITER, gravarAparelho, gravarTexto, lembrarEstadoDasChaves, lerAparelho, lerTexto, marcarServidorDoAparelho, pessoaDesteAparelho, tirarTexto } from './aparelho.ts';
import * as chaves from './chaves.ts';
import { aparelhoDo, aparelhoTirado, juntarPor, lembrarDeclaracoes, lerLembrado, mudarLembrado, type DadosDaConta } from './lembrado-da-midia.ts';
import { contaAtual, esperandoARede, type Resposta } from './ponte.ts';
import { servidorDeAgora } from './servidor-de-agora.ts';

export type { DadosDaConta } from './lembrado-da-midia.ts';

const { abrirComSenhaAtual, comGeracoes, declararPara, erroDoKit, mudar, pedir, sementeDoAparelho } = chaves.paraAMidia;
const falha = (erro: string, extra: Record<string, unknown> = {}): { ok: false; erro: string; [k: string]: unknown } => ({ ok: false, erro, ...extra });
const b64 = paraBase64url;
/** 32 bytes em base64url, ou `null`. */
const de32 = (t: unknown): Uint8Array | null => {
  const b = typeof t === 'string' ? doBase64url(t) : null;
  return b?.length === 32 ? b : null;
};
const GRAVADO_POR = 'ekfrase-midia@1';

/** Um arquivo pronto para gravar na mídia. */
export interface ArquivoPronto {
  readonly nome: string;
  readonly bytes: Uint8Array;
}

/** O Argon2id do código no worker (o `chaves.ts` tem o dele com outra ordem de argumentos). */
const noWorker = (aoProgredir?: (f: number) => void): OpcoesDoCodigo => ({
  derivar: (senha, kdf, o) => chaves.derivar(senha, kdf, o?.aoProgredir),
  ...(aoProgredir ? { aoProgredir } : {}),
});

// ---------- pedir para entrar (o aparelho sem internet) ----------

const PEDIDO = 'ekfrase.entrada-por-midia';

/** O pedido que espera a resposta. A semente é a do aparelho novo, que ainda não é de ninguém. */
interface PedidoGuardado {
  readonly v: 1;
  readonly semente: string;
  readonly pedido: PedidoDeEntrada;
  readonly resposta: string;
  /** Para mostrar de novo: quem aprova pode estar em outra sala. Só vale para este pedido. */
  readonly codigo: string;
}

export interface PedidoFeito {
  /** "KQ7M3-XPA4R": aparece só nesta tela, e a pessoa o digita no outro aparelho. */
  readonly codigo: string;
  readonly nome: string;
  readonly arquivo: ArquivoPronto;
}

function lerPedidoGuardado(): PedidoGuardado | null {
  try {
    const g = JSON.parse(lerTexto(PEDIDO) ?? 'null') as PedidoGuardado | null;
    return g?.v === 1 && typeof g.codigo === 'string' && de32(g.semente) && de32(g.resposta) && lerPedidoDeEntrada(g.pedido) ? g : null;
  } catch {
    return null;
  }
}

function pedidoFeito(g: PedidoGuardado): PedidoFeito {
  const { ficha } = lerPedidoDeEntrada(g.pedido)!;
  return { codigo: g.codigo, nome: ficha.nome, arquivo: { nome: nomeDoPedido(ficha.aparelho), bytes: gravarPedidoDeEntrada(g.pedido, GRAVADO_POR) } };
}

/** O pedido que ainda espera a resposta (o código e o arquivo, para gravar de novo), ou `null`. */
export function pedidoEsperando(): PedidoFeito | null {
  const g = lerPedidoGuardado();
  return g ? pedidoFeito(g) : null;
}

export const esquecerPedido = (): void => tirarTexto(PEDIDO);

/** Faz um pedido novo (o de antes deixa de valer). */
export async function pedirEntrada(o: { readonly nome?: string; readonly aoProgredir?: (f: number) => void } = {}): Promise<Resposta<{ pedido: PedidoFeito }>> {
  if (chaves.chavesAqui() === 'aberto') return falha('ja_na_conta');
  const novo = novoAparelho();
  try {
    const p = await pedirNaIdentidade(novo.identidade, o.nome?.trim() || chaves.nomePadraoDoAparelho(), noWorker(o.aoProgredir));
    const g: PedidoGuardado = { v: 1, semente: b64(novo.semente), pedido: p.pedido, resposta: b64(p.chaves.resposta), codigo: p.codigo };
    apagar(p.chaves.pedido, p.chaves.resposta);
    // sem guardar, a resposta não teria como ser aberta depois
    if (!gravarTexto(PEDIDO, JSON.stringify(g))) return falha('sem_armazenamento');
    return { ok: true, pedido: pedidoFeito(g) };
  } catch (e) {
    if (e instanceof RangeError) return falha('nome');
    throw e;
  } finally {
    apagar(novo.semente);
  }
}

// ---------- aprovar (o aparelho com internet) ----------

/** Onde a aprovação está: a senha (com a barra), a conversa com o servidor, a gravação da resposta e, no fim, os textos. */
export type PassoDaAprovacao = 'senha' | 'servidor' | 'gravar' | 'textos';

export interface OpcoesDeAprovar extends chaves.Opcoes {
  readonly aoPasso?: (p: PassoDaAprovacao) => void;
  /** A pessoa cancelou: devolve `cancelado` na hora, com `registrado` se o servidor já pode conhecer o aparelho. */
  readonly sinal?: AbortSignal;
}

class Cancelado extends Error {}

/** Espera `p`, ou para de esperar quando a pessoa cancela. O que já saiu daqui segue sozinho até o fim. */
export function ouCancelar<T>(p: Promise<T>, sinal: AbortSignal | undefined): Promise<T> {
  if (!sinal) return p;
  return new Promise<T>((resolver, recusar) => {
    const parar = () => recusar(new Cancelado());
    if (sinal.aborted) parar();
    sinal.addEventListener('abort', parar, { once: true });
    p.then(resolver, recusar).finally(() => sinal.removeEventListener('abort', parar));
  });
}
export const foiCancelado = (e: unknown): boolean => e instanceof Cancelado;

/** Os dados da conta como o servidor os diz agora; sem ele, os últimos que se sabe. */
async function dadosDeAgora(pessoa: string, pressa = false): Promise<DadosDaConta | null> {
  const antes = lerLembrado(pessoa).dados;
  const agora = contaAtual();
  const c = agora.carregando || agora.semServidor ? null : agora.conta;
  if (!c) return antes;
  const [e, m] = await Promise.all([pedir<{ grava?: unknown }>('GET', 'docs/espacos', undefined, pressa), pedir<{ estado?: unknown }>('GET', 'escrita/migracao', undefined, pressa)]);
  if ([e, m].some((r) => !r.ok && (r.erro === 'rede' || r.erro === 'servidor' || r.erro === 'login'))) return antes;
  const s = await servidorDeAgora();
  const dados: DadosDaConta = {
    v: 1,
    conta: { id: c.id, nome: c.nome, email: c.email, papeis: [...c.papeis], equipe: c.equipe === true },
    servidor: s ? s.base || null : typeof location === 'undefined' ? null : new URL('/api/v1', location.href).href,
    grava: e.ok && e.grava === true,
    writer: m.ok && m.estado === 'nucleo',
    quando: Date.now(),
  };
  mudarLembrado(pessoa, () => ({ dados }));
  return dados;
}

/**
 * "Este código é o que aparece no outro aparelho?" e a senha da conta: registra o aparelho novo no servidor como quem ainda vai
 * voltar e faz o arquivo da resposta. O servidor vem antes: sem o registro, o aparelho não poderia ser tirado se a mídia se perdesse.
 *
 * **Pode ser repetida:** se o servidor registrou e a resposta dele se perdeu (`rede`), a pessoa aprova de novo e o registro é o mesmo.
 */
export const aprovarEntrada = (pedido: PedidoDeEntrada, codigo: string, senha: string, o: OpcoesDeAprovar = {}) => esperandoARede(() => aprovar(pedido, codigo, senha, o));

async function aprovar(pedido: PedidoDeEntrada, codigo: string, senha: string, o: OpcoesDeAprovar): Promise<Resposta<{ arquivo: ArquivoPronto; aparelho: string; nome: string }>> {
  const lido = lerPedidoDeEntrada(pedido);
  if (!lido) return falha('formato');
  if (!senha) return falha('vazio');
  const { sinal } = o;
  let passo: PassoDaAprovacao | null = null;
  const noPasso = (p: PassoDaAprovacao) => {
    if (p === passo || sinal?.aborted) return;
    passo = p;
    o.aoPasso?.(p);
  };
  const metade = (de: number) => (f: number) => {
    if (sinal?.aborted) return;
    noPasso('senha');
    o.aoProgredir?.(de + f / 2);
  };
  // o que a pessoa não esperou ainda vai chegar, e tem segredos: apaga ao chegar
  let deixados: (() => void) | null = null;
  const segredos: Uint8Array[] = [];
  let registrado = false;
  try {
    noPasso('senha');
    const conferindo = conferirCodigo(lido.pedido, codigo, noWorker(metade(0)));
    deixados = () => void conferindo.then((c) => c && apagar(c.pedido, c.resposta), () => undefined);
    const doCodigo = await ouCancelar(conferindo, sinal);
    if (!doCodigo) return falha('codigo_errado');
    segredos.push(doCodigo.pedido, doCodigo.resposta);
    // o cofre vem do servidor antes de a senha o abrir: a segunda metade da barra só anda depois disto
    noPasso('servidor');
    const abrindo = abrirComSenhaAtual(senha, { ...o, aoProgredir: metade(0.5) });
    deixados = () => void abrindo.then((x) => x.ok && apagar(x.senha.entrar, x.senha.cofre, ...(x.semente ? [x.semente] : [])), () => undefined);
    const a = await ouCancelar(abrindo, sinal);
    deixados = null;
    if (!a.ok) return a;
    apagar(a.senha.entrar, a.senha.cofre);
    if (a.semente) segredos.push(a.semente);
    const pessoa = a.estado.pessoa?.endereco;
    if (!a.semente || !pessoa) return falha('trancado');
    noPasso('servidor');
    const dados = await ouCancelar(dadosDeAgora(pessoa), sinal);
    if (!dados) return falha('rede');
    const geracao = Math.max(1, a.estado.geracao);
    const resposta = responderEntrada({ semente: a.semente, pedido: lido.pedido, chaves: doCodigo, geracao, dados });
    // daqui em diante o servidor pode ter registrado, mesmo que a resposta dele não chegue
    registrado = true;
    const r = await ouCancelar(pedir('POST', 'chaves/aparelhos/esperar', { ficha: lido.pedido.ficha, certificado: resposta.certificado }), sinal);
    if (!r.ok) return r.erro === 'rota' ? falha('servidor_antigo') : r;
    declararPara(pessoa, a.semente, geracao);
    const { aparelho, publicas, nome } = lido.ficha;
    mudarLembrado(pessoa, (l) => ({ aprovados: { ...l.aprovados, [aparelho]: b64(publicas.cifrar) } }));
    return { ok: true, arquivo: { nome: nomeDaResposta(aparelho), bytes: gravarRespostaDeEntrada(resposta, GRAVADO_POR) }, aparelho, nome };
  } catch (e) {
    if (!foiCancelado(e)) throw e;
    deixados?.();
    return falha('cancelado', { registrado });
  } finally {
    apagar(...segredos);
  }
}

// ---------- entrar sem internet ----------

/** Os dados de fora, conferidos: vieram numa caixa da pessoa, mas quem os usa grava nas chaves do app. */
function lerDados(x: unknown): DadosDaConta | null {
  const d = x as Partial<DadosDaConta> | null;
  const c = d?.conta;
  if (d?.v !== 1 || !c || !Number.isSafeInteger(c.id) || c.id < 1 || typeof c.nome !== 'string' || typeof c.email !== 'string' || !Array.isArray(c.papeis)) return null;
  const { servidor, quando } = d;
  if (servidor !== null && (typeof servidor !== 'string' || !/^https?:\/\//.test(servidor))) return null;
  return {
    v: 1,
    conta: { id: c.id, nome: c.nome, email: c.email, papeis: c.papeis.filter((p) => typeof p === 'string'), equipe: c.equipe === true },
    servidor,
    grava: d.grava === true,
    writer: d.writer === true,
    quando: Number.isSafeInteger(quando) ? (quando as number) : 0,
  };
}

/** Neste aparelho, que entrou sem internet: a conta passa a ser a que os apps abrem sem perguntar ao servidor. */
function usarDados(pessoa: string, dados: DadosDaConta): void {
  if (dados.quando < (lerLembrado(pessoa).dados?.quando ?? 0)) return;
  const { entrou } = mudarLembrado(pessoa, () => ({ dados }));
  if (!entrou) return;
  if (dados.servidor) marcarServidorDoAparelho(pessoa, dados.servidor);
  gravarTexto(CONTA_DO_WRITER, JSON.stringify(dados.conta));
  const passou = `ekfrase.writer.nucleo.${pessoa}`;
  if (dados.writer && lerTexto(passou) === null) gravarTexto(passou, String(Date.now()));
  lembrarEstado(pessoa);
}

/** O estado das chaves de quem nunca perguntou ao servidor, tirado do que está guardado aqui. */
function estadoDaqui(pessoa: string): chaves.EstadoDasChaves | null {
  const local = lerAparelho(pessoa);
  const ap = local ? sementeDoAparelho(local) : null;
  const c = local ? conferirAparelho(local.certificado, { pessoa }) : null;
  if (!local || !ap || !c?.ok || c.aparelho !== ap.endereco) return null;
  const { assinar, cifrar } = (local.certificado as { pessoa: ChavesPublicasJson }).pessoa;
  return {
    antiga: false,
    kdf: null,
    pessoa: { endereco: pessoa, assinar, cifrar },
    cofre: null,
    trancado: false,
    redefinidaEm: null,
    esperaAte: null,
    caixa: null,
    geracao: Math.max(0, ...Object.keys(local.caixas).map(Number)),
    kit_conferido: true,
    aparelho: ap.endereco,
    desafio: '',
  };
}

function lembrarEstado(pessoa: string): void {
  const e = estadoDaqui(pessoa);
  const conta = lerLembrado(pessoa).dados?.conta.id;
  if (e && conta) lembrarEstadoDasChaves(conta, { pessoa: e.pessoa, trancado: false, geracao: e.geracao, kit: true, aparelho: e.aparelho });
}

/** Este aparelho entrou na conta sem internet? A conta dele, ou `null` (também pelo kit, enquanto nenhum pacote trouxe a conta). */
export function contaPorMidia(): DadosDaConta | null {
  const l = lembradoDaqui();
  return l?.entrou ? l.dados : null;
}
export const entrouPorMidia = (): boolean => !!lembradoDaqui()?.entrou;

function lembradoDaqui() {
  const pessoa = pessoaDesteAparelho();
  return pessoa ? lerLembrado(pessoa) : null;
}

/** Ao abrir o app sem o servidor: as chaves de quem entrou por uma mídia. Devolve se há chaves abertas. */
export function abrirSemInternet(): boolean {
  if (chaves.estadoDasChaves()) return true;
  const pessoa = pessoaDesteAparelho();
  const e = pessoa && lerLembrado(pessoa).entrou ? estadoDaqui(pessoa) : null;
  if (!e) return false;
  mudar(e, true);
  return true;
}

/** Outro aparelho tirou este da conta (soube-se por uma mídia ou pelo servidor)? O que está aqui fica, e nada mais entra na conta. */
export function esteSaiuDaConta(): boolean {
  const ap = chaves.aparelhoParaDocumentos();
  return ap !== null && saiu(ap.pessoa, ap.identidade.endereco);
}
const saiu = (pessoa: string, aparelho: string): boolean => chaves.aparelhosGuardados(pessoa).revogacoes.some((r) => aparelhoTirado(pessoa)(r) === aparelho);

/** A resposta chegou: confere, guarda as chaves e entra. Um erro não gasta o pedido. */
export async function receberEntrada(resposta: unknown): Promise<Resposta<{ pessoa: string; dados: DadosDaConta }>> {
  const g = lerPedidoGuardado();
  if (!g) return falha('sem_pedido');
  const semente = doBase64url(g.semente)!;
  const aparelho = identidadeDaSemente(semente);
  apagar(semente);
  const r = receberResposta(aparelho, g.pedido, doBase64url(g.resposta)!, resposta);
  if (!r.ok) return falha(r.erro === 'outro-pedido' ? 'outro_pedido' : r.erro);
  const dados = lerDados(r.dados);
  if (!dados) return falha('formato');
  const caixas = Object.fromEntries([...r.geracoes].map(([n, s]) => [String(n), b64(s)]));
  if (!gravarAparelho(r.pessoa, { v: 1, semente: g.semente, certificado: r.certificado, guardado: null, caixas })) return falha('sem_armazenamento');
  mudarLembrado(r.pessoa, () => ({ entrou: 'pedido' }));
  lembrarDeclaracoes(r.pessoa, [r.declaracao]);
  usarDados(r.pessoa, dados);
  esquecerPedido();
  mudar(estadoDaqui(r.pessoa), true);
  return { ok: true, pessoa: r.pessoa, dados };
}

/**
 * Entra com as 12 palavras do kit, sem internet e sem ninguém aprovar. `pacote` = um que esteja na mídia: diz até que geração a chave de
 * caixa chegou. Sem ele, só a primeira. Nunca uma que a pessoa ainda não declarou: se o servidor também não a conhece, quem a tivesse
 * continuaria lendo depois de ser tirado. `conferido` = as palavras são da pessoa do pacote; sem pacote, um erro que por acaso dê outras 12
 * palavras válidas abriria uma conta que não é a dela, e a tela avisa.
 */
export async function entrarPelasPalavras(palavras: string | readonly string[], o: { readonly pacote?: PacoteLido; readonly nome?: string } = {}): Promise<Resposta<{ pessoa: string; conferido: boolean }>> {
  if (chaves.chavesAqui() === 'aberto') return falha('ja_na_conta');
  const k = pessoaDoKit(palavras);
  if (!k.ok) return falha(erroDoKit(k.erro), k.posicoes ? { posicoes: k.posicoes } : {});
  const novo = novoAparelho();
  try {
    const pessoa = k.identidade.endereco;
    if (o.pacote && o.pacote.pessoa !== pessoa) return falha('kit_outra_pessoa');
    const declaracoes = Object.values(o.pacote?.caixas?.declaracoes ?? {});
    const geracao = Math.max(1, ...declaracoes.map((d) => d.geracao));
    const certificado = apresentarAparelho(k.identidade, novo.identidade, o.nome?.trim() || chaves.nomePadraoDoAparelho());
    const local = comGeracoes({ v: 1, semente: b64(novo.semente), certificado, guardado: null, caixas: {} }, k.semente, geracao);
    if (!gravarAparelho(pessoa, local)) return falha('sem_armazenamento');
    mudarLembrado(pessoa, () => ({ entrou: 'kit' }));
    declararPara(pessoa, k.semente, geracao);
    esquecerPedido();
    mudar(estadoDaqui(pessoa), true);
    return { ok: true, pessoa, conferido: o.pacote !== undefined };
  } finally {
    apagar(k.semente, novo.semente);
  }
}

// ---------- levar ----------

export interface OpcoesDeLevar {
  readonly gravadoPor: string;
  /** Este app sabe os fins definitivos pela nuvem (`Sincronizador.temNuvem`). */
  readonly temNuvem: boolean;
  /** Tudo, mesmo o que os outros aparelhos já provaram ter (uma mídia para um aparelho novo). */
  readonly tudo?: boolean;
}

/** O arquivo com tudo o que os outros aparelhos da conta ainda não têm deste app. */
export async function levarParaAMidia(a: AppNaMidia, o: OpcoesDeLevar): Promise<Resposta<{ arquivo: ArquivoPronto; para: readonly string[]; foram: readonly DocNaMidia[] }>> {
  const ap = chaves.aparelhoParaDocumentos();
  if (!ap) return falha('sem_aparelho');
  const eu = ap.identidade.endereco;
  const [conta, dados] = await Promise.all([chaves.aparelhosDaConta(ap.pessoa, true), dadosDeAgora(ap.pessoa, true)]);
  if (saiu(ap.pessoa, eu)) return falha('este_saiu');
  // a geração de agora vem declarada no estado do servidor
  const atual = chaves.estadoDasChaves()?.caixa;
  if (conferirDeclaracaoDeCaixa(atual)?.pessoa === ap.pessoa) lembrarDeclaracoes(ap.pessoa, [atual as DeclaracaoDeCaixa]);

  const l = lerLembrado(ap.pessoa);
  const tirados = new Set(conta.revogacoes.map(aparelhoTirado(ap.pessoa)));
  // quem usa a mídia: quem já mandou um pacote e quem foi aprovado e ainda não voltou. Se um deles não provou nada neste app, vai tudo
  const destinos = [...new Set([...Object.keys(l.outros), ...Object.keys(l.aprovados)])].filter((x) => x !== eu && !tirados.has(x));
  const soOQueFalta = !o.tudo && destinos.length > 0 && destinos.every((x) => l.outros[x]?.apps[a.app]);
  const jaTem = soOQueFalta ? Object.fromEntries(destinos.map((x) => [x, l.outros[x]!.apps[a.app]!])) : undefined;

  const cifrar = new Map<string, Uint8Array>();
  for (const [x, p] of Object.entries(l.aprovados)) {
    const publica = de32(p);
    if (publica) cifrar.set(x, publica);
  }
  const certificados = juntarPor(aparelhoDo(ap.pessoa), [ap.certificado], conta.certificados) as CertificadoDeAparelho[];
  for (const c of certificados) {
    const x = conferirAparelho(c, { pessoa: ap.pessoa });
    if (x.ok) cifrar.set(x.aparelho, x.publicas.cifrar);
  }
  for (const x of [eu, ...tirados]) if (x) cifrar.delete(x);
  const geracoes = chaves.geracoesDesteAparelho();
  const caixas = fecharGeracoes(geracoes, l.declaracoes, cifrar, (x) => l.outros[x]?.tem ?? []);

  const foram: DocNaMidia[] = [];
  const bytes = await levarTudo(a, {
    aoLevar: (espaco, doc) => void foram.push({ espaco, doc }),
    identidade: ap.identidade,
    certificado: ap.certificado as CertificadoDeAparelho,
    certificados,
    daPessoa: { certificados, revogacoes: conta.revogacoes as Revogacao[], caixas, ...(dados ? fecharConta(geracoes, dados) : {}) },
    temNuvem: o.temNuvem,
    gravadoPor: o.gravadoPor,
    ...(jaTem ? { jaTem } : {}),
  });
  return { ok: true, arquivo: { nome: nomeDoPacote(a.app, eu), bytes }, para: jaTem ? destinos : [], foram };
}

/** Cada geração declarada, fechada para cada aparelho que continua na conta e não provou que a tem. */
function fecharGeracoes(geracoes: ReadonlyMap<number, Uint8Array>, declaradas: Readonly<Record<string, DeclaracaoDeCaixa>>, cifrar: ReadonlyMap<string, Uint8Array>, tem: (aparelho: string) => readonly number[]): CaixasDoPacote {
  const declaracoes: Record<string, DeclaracaoDeCaixa> = {};
  const para: Record<string, Record<string, string>> = {};
  for (const [g, segredo] of geracoes) {
    const d = declaradas[String(g)];
    if (!d) continue;
    declaracoes[String(g)] = d;
    for (const [aparelho, publica] of cifrar) if (!tem(aparelho).includes(g)) (para[aparelho] ??= {})[String(g)] = b64(fecharCaixa(publica, contextoDeGeracao(g), segredo));
  }
  return { tem: [...geracoes.keys()].sort((x, y) => x - y), declaracoes, para };
}

function fecharConta(geracoes: ReadonlyMap<number, Uint8Array>, dados: DadosDaConta): { conta?: ContaNoPacote } {
  const geracao = Math.max(0, ...geracoes.keys());
  const segredo = geracoes.get(geracao);
  const publica = segredo ? publicaDaGeracao(segredo) : null;
  return publica ? { conta: { geracao, caixa: b64(fecharCaixa(publica, CAIXA_DA_CONTA, new TextEncoder().encode(JSON.stringify(dados)))) } } : {};
}

// ---------- trazer ----------

/** O app inteiro e o porteiro dele. */
export interface AppDaMidia extends AppNaMidia {
  /** Os aparelhos que chegaram passam a valer nos documentos abertos (`NucleoDoNavegador.conhecer`). */
  conhecer(a: { readonly certificados: readonly unknown[]; readonly revogacoes: readonly unknown[] }): void;
}

export interface TrouxeDaMidia extends TrouxeTudo {
  readonly de: { readonly aparelho: string; readonly nome: string; readonly criado: number };
  /** Veio de outro aparelho desta conta (e não de outra pessoa)? */
  readonly daPessoa: boolean;
  /** Foi feito para outros aparelhos: pode faltar o que estes já tinham e este não. */
  readonly paraOutros: boolean;
  /** O servidor já conhece todos os aparelhos que apareceram (`false` = a entrega espera a internet). */
  readonly entregue: boolean;
}

/**
 * Aplica um pacote. Erros: os do `lerPacote`, `outro_app` (com `app`), `deste_aparelho` (foi feito aqui mesmo), `revogado` (quem fez já
 * saiu da conta) e `este_saiu` (o pacote conta que ESTE aparelho saiu). Em nenhum deles entra documento.
 */
export async function trazerDaMidia(bytes: Uint8Array, a: AppDaMidia): Promise<Resposta<TrouxeDaMidia>> {
  const ap = chaves.aparelhoParaDocumentos();
  if (!ap) return falha('sem_aparelho');
  const r = lerPacote(bytes);
  if (!r.ok) return falha(r.erro);
  const p = r.pacote;
  const eu = ap.identidade.endereco;
  if (p.app !== a.app) return falha('outro_app', { app: p.app });
  if (p.aparelho === eu) return falha('deste_aparelho');
  if (saiu(ap.pessoa, p.aparelho)) return falha('revogado');
  const daPessoa = p.pessoa === ap.pessoa;
  let entregue = true;
  if (daPessoa) {
    aprender(ap.pessoa, p);
    if (saiu(ap.pessoa, eu)) return falha('este_saiu');
    aprenderGeracoes(ap, p);
    aprenderConta(ap.pessoa, p);
    const e = await entregarOsQueFaltam(true);
    entregue = e.falta === 0;
    // o servidor pode saber de uma saída que este aparelho ainda não sabia
    if (e.recusados[p.aparelho] === 'revogado' || saiu(ap.pessoa, p.aparelho)) return falha('revogado');
  }
  const conta = chaves.aparelhosGuardados(ap.pessoa);
  a.conhecer({ certificados: [...conta.certificados, p.certificado, ...p.certificados], revogacoes: conta.revogacoes });
  const t = await trazerTudo(a, p, { daPessoa });
  if (daPessoa) {
    // vale sempre o último que chegou, sem comparar as datas: o relógio de um aparelho sem internet pode estar errado
    mudarLembrado(ap.pessoa, (l) => {
      const { [p.aparelho]: _voltou, ...aprovados } = l.aprovados;
      return { aprovados, outros: { ...l.outros, [p.aparelho]: { tem: p.caixas?.tem ?? [], apps: { ...l.outros[p.aparelho]?.apps, [p.app]: p.vetores } } } };
    });
  }
  return { ok: true, ...t, de: { aparelho: p.aparelho, nome: p.nome, criado: p.criado }, daPessoa, paraOutros: p.para.length > 0 && !p.para.includes(eu), entregue };
}

/** Os aparelhos e as saídas que um aparelho da pessoa contou (o `lerPacote` já conferiu as assinaturas). */
function aprender(pessoa: string, p: PacoteLido): void {
  const dela = [p.certificado, ...p.certificados].filter((c) => conferirAparelho(c, { pessoa }).ok);
  const servidor = new Set(chaves.aparelhosDoServidor(pessoa).certificados.map(aparelhoDo(pessoa)));
  mudarLembrado(pessoa, (l) => {
    const novos = dela.map(aparelhoDo(pessoa)).filter((x): x is string => x !== null && !servidor.has(x));
    const revogacoes = juntarPor(aparelhoTirado(pessoa), l.revogacoes, p.revogacoes);
    const tirados = new Set(revogacoes.map(aparelhoTirado(pessoa)));
    return {
      certificados: juntarPor(aparelhoDo(pessoa), l.certificados, dela),
      revogacoes,
      // o de quem trouxe vai sempre: é também o "visto em" dele
      aEntregar: [...new Set([...l.aEntregar, p.aparelho, ...novos])].filter((x) => !tirados.has(x)),
      outros: Object.fromEntries(Object.entries(l.outros).filter(([x]) => !tirados.has(x))),
    };
  });
}

/** As gerações que faltam aqui, cada uma conferida com a declaração assinada pela pessoa. */
function aprenderGeracoes(ap: chaves.AparelhoParaDocumentos, p: PacoteLido): void {
  if (!p.caixas) return;
  lembrarDeclaracoes(ap.pessoa, Object.values(p.caixas.declaracoes));
  const local = lerAparelho(ap.pessoa);
  if (!local) return;
  const caixas: Record<string, string> = { ...local.caixas };
  let novas = 0;
  for (const [g, caixa] of Object.entries(p.caixas.para[ap.identidade.endereco] ?? {})) {
    if (caixas[g]) continue;
    const segredo = abrirCaixa(ap.identidade, contextoDeGeracao(Number(g)), doBase64url(caixa) ?? new Uint8Array());
    const publica = segredo ? publicaDaGeracao(segredo) : null;
    const d = conferirDeclaracaoDeCaixa(p.caixas.declaracoes[g]);
    if (segredo && publica && d && iguais(publica, d.cifrar)) {
      caixas[g] = b64(segredo);
      novas++;
    }
    if (segredo) apagar(segredo);
  }
  if (novas === 0) return;
  gravarAparelho(ap.pessoa, { ...local, caixas });
  const e = chaves.estadoDasChaves();
  if (!e) return;
  mudar({ ...e, geracao: Math.max(e.geracao, ...Object.keys(caixas).map(Number)) }, true);
  if (lerLembrado(ap.pessoa).entrou) lembrarEstado(ap.pessoa);
}

function aprenderConta(pessoa: string, p: PacoteLido): void {
  const segredo = p.conta ? chaves.geracoesDesteAparelho().get(p.conta.geracao) : undefined;
  const b = p.conta && segredo ? abrirCaixaComSegredo(segredo, CAIXA_DA_CONTA, doBase64url(p.conta.caixa) ?? new Uint8Array()) : null;
  if (!b) return;
  try {
    const dados = lerDados(JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(b)));
    if (dados) usarDados(pessoa, dados);
  } catch {
    // estragado: fica a conta de antes
  }
}

/** Muda quando há algo novo da conta para contar aos outros aparelhos, mesmo sem documento novo. */
export function marcaDaConta(): string {
  const l = lembradoDaqui();
  const c = chaves.aparelhosGuardados(pessoaDesteAparelho() ?? '');
  return JSON.stringify([c.certificados.length, c.revogacoes.length, Object.keys(l?.aprovados ?? {}).sort(), [...chaves.geracoesDesteAparelho().keys()].sort(), l?.dados?.conta ?? null]);
}

export interface Entrega {
  /** Quantos o servidor passou a conhecer: com algum, o app troca de novo com a nuvem (`Sincronizador.trocarDeNovo`). */
  readonly feitos: number;
  /** Os que esperam a internet (ou a pessoa entrar). */
  readonly falta: number;
  /** Aparelho → por que o servidor não o quis (`revogado`, `muitos`…). */
  readonly recusados: Readonly<Record<string, string>>;
}

/** As falhas que passam: a entrega continua guardada. */
const TENTAR_DEPOIS = new Set(['rede', 'login', 'servidor', 'csrf', 'rota', 'sem_sodium']);

/** Conta ao servidor os aparelhos que vieram pelas mídias. O app chama também ao abrir e quando a internet volta. */
export async function entregarOsQueFaltam(pressa = false): Promise<Entrega> {
  const pessoa = chaves.aparelhoParaDocumentos()?.pessoa;
  const l = pessoa ? lerLembrado(pessoa) : null;
  if (!pessoa || !l) return { feitos: 0, falta: 0, recusados: {} };
  const recusados: Record<string, string> = {};
  const resolvidos = new Set<string>();
  let feitos = 0;
  for (const aparelho of l.aEntregar) {
    const certificado = l.certificados.find((c) => aparelhoDo(pessoa)(c) === aparelho);
    const r: Resposta = certificado ? await pedir('POST', 'chaves/aparelhos/trazer', { certificado }, pressa) : { ok: true };
    if (!r.ok && TENTAR_DEPOIS.has(r.erro)) break;
    resolvidos.add(aparelho);
    if (r.ok) feitos++;
    else recusados[aparelho] = r.erro;
  }
  if (resolvidos.size > 0) {
    mudarLembrado(pessoa, (x) => ({ aEntregar: x.aEntregar.filter((e) => !resolvidos.has(e)) }));
    // a lista guardada aqui passa a ter os que entraram, e as saídas que só o servidor sabia
    await chaves.aparelhosDaConta(pessoa, pressa);
  }
  return { feitos, falta: lerLembrado(pessoa).aEntregar.length, recusados };
}
