// SPDX-License-Identifier: MPL-2.0

/**
 * ENTRAR NA CONTA POR UMA MÍDIA (M1, `docs/ARQUITETURA.md` §7.6.1; o formato em `docs/protocolo/identidade/README.md` §16):
 * um aparelho que nunca vê a internet pede para entrar, um aparelho da pessoa aprova, e a resposta volta. Sem tela e sem disco:
 * quem grava e lê os arquivos é o app.
 *
 * 1. O aparelho novo faz a FICHA (as públicas dele e o nome, assinadas por ele) e o PEDIDO: a ficha e uma prova feita com o
 *    CÓDIGO, que aparece só na tela dele e nunca vai na mídia.
 * 2. No aparelho com internet, a pessoa digita o código e a senha. Com a semente aberta por instantes, sai a RESPOSTA: o
 *    certificado que a pessoa assina e, numa caixa que só o aparelho novo abre, as gerações da chave de caixa e o que o app
 *    precisar (a conta). A semente da pessoa não vai, nem na caixa.
 * 3. O aparelho novo confere, põe a própria assinatura no certificado (a posse) e está na conta.
 *
 * - **O código vale nos dois sentidos.** Quem troca o pedido na mídia não faz a prova dele, e quem inventa uma resposta não põe o
 *   aparelho na conta de outra pessoa. As duas provas saem da mesma chave com rótulos diferentes.
 * - **Quem tem a mídia testa códigos sem limite,** no computador dele. Por isso são 10 letras de 31 (uns 49 bits) e um Argon2id
 *   mais pesado que o da senha, e não os 6 algarismos do `codigoDoAparelho`, em que o servidor conta as tentativas.
 * - O dado de fora estragado vira `null` ou `{ok: false}`, nunca exceção.
 */
import { hkdf } from '@noble/hashes/hkdf.js';
import { hmac } from '@noble/hashes/hmac.js';
import { sha256 } from '@noble/hashes/sha2.js';
import { apagar, doBase64url, doBase64urlCom, iguais, paraBase64url, randomBytes, utf8ToBytes } from './bytes.ts';
import { abrirCaixa, fecharCaixa } from './caixa.ts';
import { bytesCanonicos, type ValorCanonico } from './canonico.ts';
import { completarCertificado, conferirCertificado, conferirPorCompletar, emitirPorCompletar, nomeDeAparelho, type CertificadoPorCompletar, type CertificadoV2 } from './certificado.ts';
import { assinar, conferirAssinatura, enderecoDe, identidadeDaSemente, publicasDoJson, publicasParaJson, type ChavesPublicas, type ChavesPublicasJson, type Identidade } from './chaves.ts';
import { derivarDaSenha, parametrosValidos, type ChavesDaSenha, type OpcoesDaSenha, type ParametrosDaSenha } from './cofre.ts';
import { chaveDeCaixa, conferirDeclaracaoDeCaixa, declararCaixa, GERACAO_MAXIMA, publicaDaGeracao, type DeclaracaoDeCaixa } from './geracoes.ts';

export const CONTEXTO_FICHA = 'ficha-de-entrada';
/** O contexto da caixa da resposta (HPKE). */
export const CAIXA_DA_ENTRADA = 'entrada-por-midia';

// ---------- o código ----------

/** Sem as letras e os números que se confundem (I, L, O, 0, 1): o mesmo alfabeto do código do cadastro. */
const ALFABETO = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
export const LETRAS_DO_CODIGO = 10;
/** O Argon2id do código: mais pesado que o da senha, porque aqui ninguém limita as tentativas. */
export const ARGON2ID_DO_CODIGO = { m: 65536, t: 3, p: 1 } as const;

/** Um código novo, para mostrar: "KQ7M3-XPA4R". */
export function novoCodigoDeEntrada(): string {
  let s = '';
  // 248 = 8 × 31: acima disso o byte é jogado fora, para toda letra ter a mesma chance
  while (s.length < LETRAS_DO_CODIGO) for (const b of randomBytes(16)) if (b < 248 && s.length < LETRAS_DO_CODIGO) s += ALFABETO[b % ALFABETO.length];
  return `${s.slice(0, 5)}-${s.slice(5)}`;
}

/** O que a pessoa digitou, sem espaços nem traços e em maiúsculas; `null` se não é um código. */
export function lerCodigoDeEntrada(texto: string): string | null {
  const s = texto.toUpperCase().replace(/[\s\-\u2010-\u2015]/g, '');
  return s.length === LETRAS_DO_CODIGO && [...s].every((c) => ALFABETO.includes(c)) ? s : null;
}

/** As duas chaves do código (32 bytes cada): a prova do pedido e a da resposta. */
export interface ChavesDoCodigo {
  readonly pedido: Uint8Array;
  readonly resposta: Uint8Array;
}

type Derivar = (senha: string, k: ParametrosDaSenha, o?: OpcoesDaSenha) => Promise<ChavesDaSenha>;

export interface OpcoesDoCodigo extends OpcoesDaSenha {
  /** Quem faz o Argon2id (o app usa o worker dele); sem isto, aqui mesmo. */
  readonly derivar?: Derivar;
}

/** Do código, as duas chaves. `null` se o código não estiver bem escrito ou o `kdf` for mais fraco que o nosso. */
export async function chavesDoCodigo(codigo: string, kdf: unknown, o: OpcoesDoCodigo = {}): Promise<ChavesDoCodigo | null> {
  const c = lerCodigoDeEntrada(codigo);
  if (c === null || !kdfDoCodigo(kdf)) return null;
  const { derivar = derivarDaSenha, ...resto } = o;
  const k = await derivar(c, kdf, resto);
  try {
    return { pedido: hkdf(sha256, k.cofre, undefined, utf8ToBytes('ekfrase/midia/pedido'), 32), resposta: hkdf(sha256, k.cofre, undefined, utf8ToBytes('ekfrase/midia/resposta'), 32) };
  } finally {
    apagar(k.entrar, k.cofre);
  }
}

const kdfDoCodigo = (k: unknown): k is ParametrosDaSenha => parametrosValidos(k) && k.m === ARGON2ID_DO_CODIGO.m && k.t === ARGON2ID_DO_CODIGO.t && k.p === ARGON2ID_DO_CODIGO.p;

// ---------- a ficha e o pedido ----------

/** Quem pede, assinado pelo próprio aparelho: é também o que o servidor confere ao registrá-lo antes de ele voltar. */
export type FichaDeEntrada = {
  readonly v: 1;
  readonly aparelho: ChavesPublicasJson;
  readonly nome: string;
  readonly criado: number;
  readonly assinatura: string;
};

export type PedidoDeEntrada = {
  readonly v: 1;
  readonly ficha: FichaDeEntrada;
  readonly kdf: ParametrosDaSenha;
  /** HMAC-SHA256 com a chave `pedido` do código, base64url. */
  readonly prova: string;
};

const ehObjeto = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x);
const soEstes = (o: Record<string, unknown>, campos: readonly string[]): boolean => Object.keys(o).length === campos.length && campos.every((c) => Object.hasOwn(o, c));
const dataValida = (n: unknown): n is number => typeof n === 'number' && Number.isSafeInteger(n) && n >= 0;
const provar = (chave: Uint8Array, corpo: ValorCanonico): Uint8Array => hmac(sha256, chave, bytesCanonicos(corpo));

export function fazerFicha(aparelho: Identidade, nome: string, criado: number = Date.now()): FichaDeEntrada {
  const n = nomeDeAparelho(nome);
  if (n === null || !dataValida(criado)) throw new RangeError('ficha inválida');
  const corpo = { v: 1, aparelho: publicasParaJson(aparelho.publicas), nome: n, criado } as const;
  return { ...corpo, assinatura: paraBase64url(assinar(aparelho, CONTEXTO_FICHA, bytesCanonicos(corpo))) };
}

export interface FichaConferida {
  readonly aparelho: string;
  readonly publicas: ChavesPublicas;
  readonly nome: string;
  readonly criado: number;
}

/** Confere a ficha (o formato e a assinatura do aparelho); `null` se não servir. */
export function conferirFicha(f: unknown): FichaConferida | null {
  if (!ehObjeto(f) || !soEstes(f, ['v', 'aparelho', 'nome', 'criado', 'assinatura']) || f['v'] !== 1) return null;
  const { nome, criado } = f;
  const publicas = publicasDoJson(f['aparelho']);
  const assinatura = doBase64urlCom(f['assinatura'], 64);
  if (!publicas || !assinatura || typeof nome !== 'string' || nomeDeAparelho(nome) !== nome || !dataValida(criado)) return null;
  if (!conferirAssinatura(publicas.assinar, CONTEXTO_FICHA, bytesCanonicos({ v: 1, aparelho: publicasParaJson(publicas), nome, criado }), assinatura)) return null;
  return { aparelho: enderecoDe(publicas), publicas, nome, criado };
}

/**
 * O pedido, com um código novo. O `codigo` vai para a tela, e as `chaves` ficam no aparelho até a resposta chegar (só a
 * `resposta` é usada depois): o código não precisa ser guardado nem digitado de novo.
 */
export async function pedirEntrada(aparelho: Identidade, nome: string, o: OpcoesDoCodigo & { readonly criado?: number } = {}): Promise<{ readonly pedido: PedidoDeEntrada; readonly codigo: string; readonly chaves: ChavesDoCodigo }> {
  const { criado, ...opcoes } = o;
  const ficha = fazerFicha(aparelho, nome, criado);
  const codigo = novoCodigoDeEntrada();
  const kdf: ParametrosDaSenha = { alg: 'argon2id', ...ARGON2ID_DO_CODIGO, sal: paraBase64url(randomBytes(16)) };
  const chaves = (await chavesDoCodigo(codigo, kdf, opcoes))!;
  const corpo = { v: 1, ficha, kdf } as const;
  return { pedido: { ...corpo, prova: paraBase64url(provar(chaves.pedido, corpo)) }, codigo, chaves };
}

/** Lê um pedido de fora: a forma e a assinatura da ficha. Falta o código (`conferirCodigo`). `null` se não servir. */
export function lerPedidoDeEntrada(p: unknown): { readonly pedido: PedidoDeEntrada; readonly ficha: FichaConferida } | null {
  if (!ehObjeto(p) || !soEstes(p, ['v', 'ficha', 'kdf', 'prova']) || p['v'] !== 1 || !kdfDoCodigo(p['kdf']) || !doBase64urlCom(p['prova'], 32)) return null;
  const ficha = conferirFicha(p['ficha']);
  return ficha ? { pedido: p as unknown as PedidoDeEntrada, ficha } : null;
}

/** O código digitado é o deste pedido? Devolve as chaves dele, ou `null`. */
export async function conferirCodigo(pedido: PedidoDeEntrada, digitado: string, o: OpcoesDoCodigo = {}): Promise<ChavesDoCodigo | null> {
  const chaves = await chavesDoCodigo(digitado, pedido.kdf, o);
  const prova = doBase64urlCom(pedido.prova, 32);
  if (!chaves) return null;
  if (prova && iguais(prova, provar(chaves.pedido, { v: 1, ficha: pedido.ficha, kdf: pedido.kdf }))) return chaves;
  apagar(chaves.pedido, chaves.resposta);
  return null;
}

// ---------- a resposta ----------

export type RespostaDeEntrada = {
  readonly v: 1;
  /** O SHA-256 do JSON canônico do pedido que ela responde, base64url. */
  readonly pedido: string;
  /** Assinado pela pessoa; falta a assinatura do aparelho, que ele põe ao receber. */
  readonly certificado: CertificadoPorCompletar;
  /** HPKE para o aparelho novo: as gerações, a declaração da atual e os dados do app. */
  readonly caixa: string;
  /** HMAC-SHA256 com a chave `resposta` do código, base64url. */
  readonly prova: string;
};

const marcaDoPedido = (p: PedidoDeEntrada): string => paraBase64url(sha256(bytesCanonicos(p)));

/**
 * A resposta, com a semente da pessoa aberta (quem chama a apaga). O `pedido` já passou pelo `lerPedidoDeEntrada`, e as
 * `chaves` vieram do `conferirCodigo`. `geracao` é a de agora; vão todas até ela, e nenhuma depois: com uma geração futura na mão, o
 * aparelho tirado da conta continuaria lendo. `dados` é do app (a conta, o servidor) e vai cifrado.
 */
export function responderEntrada(d: {
  readonly semente: Uint8Array;
  readonly pedido: PedidoDeEntrada;
  readonly chaves: ChavesDoCodigo;
  readonly geracao: number;
  readonly dados: unknown;
  readonly agora?: number;
}): RespostaDeEntrada {
  const ficha = conferirFicha(d.pedido.ficha);
  if (!ficha) throw new RangeError('ficha inválida');
  const certificado = emitirPorCompletar(identidadeDaSemente(d.semente), ficha.publicas, ficha.nome, ficha.criado);
  const geracoes: Record<string, string> = {};
  for (let g = 1; g <= d.geracao; g++) {
    const c = chaveDeCaixa(d.semente, g);
    geracoes[String(g)] = paraBase64url(c.segredo);
    apagar(c.segredo);
  }
  const dentro = utf8ToBytes(JSON.stringify({ v: 1, geracoes, declaracao: declararCaixa(d.semente, d.geracao, d.agora), dados: d.dados ?? null }));
  const caixa = paraBase64url(fecharCaixa(ficha.publicas.cifrar, CAIXA_DA_ENTRADA, dentro));
  apagar(dentro);
  const corpo = { v: 1, pedido: marcaDoPedido(d.pedido), certificado, caixa } as const;
  return { ...corpo, prova: paraBase64url(provar(d.chaves.resposta, corpo)) };
}

export type ErroDaResposta =
  /** falta peça, ou uma delas não fecha */
  | 'formato'
  /** responde a outro pedido (um de antes, ou de outro aparelho) */
  | 'outro-pedido'
  /** não foi feita por quem digitou o código deste pedido, ou foi mexida */
  | 'prova'
  /** o certificado não é da pessoa, ou não é deste aparelho */
  | 'certificado';

export interface EntradaFeita {
  readonly ok: true;
  readonly pessoa: string;
  /** Completo: com a assinatura da pessoa e a deste aparelho. */
  readonly certificado: CertificadoV2;
  readonly geracoes: ReadonlyMap<number, Uint8Array>;
  readonly declaracao: DeclaracaoDeCaixa;
  /** O que o app do outro lado mandou; quem lê confere. */
  readonly dados: unknown;
}

/** O aparelho novo recebe a resposta ao pedido DELE, com a chave `resposta` que guardou ao pedir. */
export function receberResposta(aparelho: Identidade, pedido: PedidoDeEntrada, chaveDaResposta: Uint8Array, r: unknown): EntradaFeita | { readonly ok: false; readonly erro: ErroDaResposta } {
  const falha = (erro: ErroDaResposta) => ({ ok: false as const, erro });
  if (!ehObjeto(r) || !soEstes(r, ['v', 'pedido', 'certificado', 'caixa', 'prova']) || r['v'] !== 1) return falha('formato');
  const prova = doBase64urlCom(r['prova'], 32);
  const caixa = typeof r['caixa'] === 'string' ? doBase64url(r['caixa']) : null;
  if (!prova || !caixa || typeof r['pedido'] !== 'string') return falha('formato');
  if (r['pedido'] !== marcaDoPedido(pedido)) return falha('outro-pedido');
  const parcial = conferirPorCompletar(r['certificado']);
  if (!parcial) return falha('certificado');
  const certificado = r['certificado'] as CertificadoPorCompletar;
  if (!iguais(prova, provar(chaveDaResposta, { v: 1, pedido: r['pedido'], certificado, caixa: r['caixa'] as string }))) return falha('prova');
  if (parcial.aparelho !== aparelho.endereco || parcial.nome !== pedido.ficha.nome || parcial.criado !== pedido.ficha.criado) return falha('certificado');
  const completo = completarCertificado(certificado, aparelho);
  if (!conferirCertificado(completo).ok) return falha('certificado');
  const bytes = abrirCaixa(aparelho, CAIXA_DA_ENTRADA, caixa);
  if (!bytes) return falha('formato');
  let j: unknown;
  try {
    j = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
  } catch {
    return falha('formato');
  } finally {
    apagar(bytes);
  }
  if (!ehObjeto(j) || j['v'] !== 1 || !ehObjeto(j['geracoes'])) return falha('formato');
  const declarada = conferirDeclaracaoDeCaixa(j['declaracao']);
  if (!declarada || declarada.pessoa !== parcial.pessoa) return falha('certificado');
  const geracoes = new Map<number, Uint8Array>();
  for (const [g, s] of Object.entries(j['geracoes'])) {
    const segredo = doBase64urlCom(s, 32);
    if (!/^[1-9][0-9]{0,6}$/.test(g) || Number(g) > Math.min(declarada.geracao, GERACAO_MAXIMA) || !segredo) return falha('formato');
    geracoes.set(Number(g), segredo);
  }
  // a de agora tem de ser a que a pessoa declarou, assinada
  const atual = geracoes.get(declarada.geracao);
  const publica = atual ? publicaDaGeracao(atual) : null;
  if (!publica || !iguais(publica, declarada.cifrar)) return falha('formato');
  return { ok: true, pessoa: parcial.pessoa, certificado: completo, geracoes, declaracao: j['declaracao'] as DeclaracaoDeCaixa, dados: j['dados'] };
}
