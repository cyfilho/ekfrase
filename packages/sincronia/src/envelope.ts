// SPDX-License-Identifier: MPL-2.0

/**
 * O ENVELOPE (ARQUITETURA §6.4): o que viaja de um documento. Cada mudança Yjs, cada base e cada aviso de presença sai
 * daqui cifrado com a chave da época do documento e assinado pelo aparelho que o fez. O servidor (a ponte, o Servidor
 * Ekfrase, o pendrive) guarda e repassa sem abrir: ele confere só a assinatura, que cobre o cabeçalho e o cifrado.
 *
 * O formato, byte a byte, para outras linguagens: `docs/protocolo/envelopes/README.md` (casos em `envelopes.json`).
 *
 *     v (1) · tipo (1) · n (1) · doc (n, ASCII) · época (4) · aparelho (16) · seq (4) · anterior (32)
 *     · m (4) · cifrado (m) · assinatura (64)
 *
 * Números em big-endian. A assinatura é Ed25519 com o contexto `envelope-doc` sobre tudo o que vem antes dela. O
 * cifrado é `cifrarComChave` do `packages/identidade` (XChaCha20-Poly1305, `nonce ‖ cifrado`), com o CABEÇALHO (tudo
 * antes de `m`) como dado associado. Por dentro, o conteúdo leva `formato (1) · tamanho (4) · dados`: formato 0 = cru,
 * 1 = deflate (RFC 1951); o tamanho é o de depois de descomprimir, conferido (nada de "bomba").
 *
 * A cadeia: `seq` conta os envelopes de um aparelho NUM documento (1, 2, 3…) e `anterior` é o SHA-256 do envelope
 * `seq - 1` inteiro (com a assinatura). O primeiro leva 32 zeros. A presença não entra na cadeia: `seq` 0 e zeros.
 * O id de um envelope é o SHA-256 dele em base64url.
 */
import { sha256 } from '@noble/hashes/sha2.js';
import { bytesToHex, concatBytes, hexToBytes } from '@noble/hashes/utils.js';
import { deflateSync, inflateSync } from 'fflate';
import { assinar, cifrarComChave, conferirAssinatura, decifrarComChave, doBase64url, enderecoValido, paraBase64url, type ChaveDeDocumento, type Identidade } from '@ekfrase/identidade';

export const VERSAO_DO_ENVELOPE = 1;
export const CONTEXTO_ENVELOPE = 'envelope-doc';

/** Os tipos de envelope. `membros` fica reservado para a lista assinada dos Espaços (§6.3): ainda não se aceita. */
export const TIPOS = ['atualizacao', 'base', 'membros', 'presenca'] as const;
export type TipoDeEnvelope = (typeof TIPOS)[number];
const CODIGO_DO_TIPO: Readonly<Record<TipoDeEnvelope, number>> = { atualizacao: 1, base: 2, membros: 3, presenca: 4 };

/** O maior conteúdo (descomprimido) e o maior envelope aceitos. */
export const CONTEUDO_MAXIMO = 32 * 1024 * 1024;
export const ENVELOPE_MAXIMO = CONTEUDO_MAXIMO + 64 * 1024;
const SEQ_MAXIMA = 0xffffffff;
const ID_DE_DOC = /^[A-Za-z0-9._-]{1,128}$/;
const ZEROS = new Uint8Array(32);
const NONCE_E_TAG = 24 + 16;
/** Abaixo disto não vale comprimir. */
const COMPRIMIR_A_PARTIR = 64;

export interface CabecalhoDoEnvelope {
  readonly tipo: TipoDeEnvelope;
  readonly doc: string;
  readonly epoca: number;
  /** O endereço do aparelho (32 letras hex). */
  readonly aparelho: string;
  /** 1, 2, 3… na cadeia do aparelho; 0 na presença. */
  readonly seq: number;
  /** O id do envelope anterior do mesmo aparelho ('' no primeiro e na presença). */
  readonly anterior: string;
}

export interface Envelope extends CabecalhoDoEnvelope {
  /** O SHA-256 do envelope inteiro, em base64url (43 letras). */
  readonly id: string;
  readonly bytes: Uint8Array;
  /** O que a assinatura cobre (tudo antes dela). */
  readonly assinado: Uint8Array;
  /** O cabeçalho (o dado associado da cifra). */
  readonly cabecalho: Uint8Array;
  readonly cifrado: Uint8Array;
  readonly assinatura: Uint8Array;
}

/** O id de um envelope (SHA-256 em base64url). */
export const idDoEnvelope = (bytes: Uint8Array): string => paraBase64url(sha256(bytes));

const u32 = (n: number): Uint8Array => {
  const b = new Uint8Array(4);
  new DataView(b.buffer).setUint32(0, n);
  return b;
};

function idParaBytes(id: string): Uint8Array {
  if (id === '') return ZEROS;
  const b = doBase64url(id);
  if (!b || b.length !== 32) throw new RangeError('anterior inválido');
  return b;
}

function montarCabecalho(c: CabecalhoDoEnvelope): Uint8Array {
  if (!ID_DE_DOC.test(c.doc)) throw new RangeError(`id de documento inválido: "${c.doc}"`);
  if (!Number.isSafeInteger(c.epoca) || c.epoca < 0 || c.epoca > 0xffffffff) throw new RangeError('época inválida');
  if (!enderecoValido(c.aparelho)) throw new RangeError('endereço de aparelho inválido');
  if (!Number.isSafeInteger(c.seq) || c.seq < 0 || c.seq > SEQ_MAXIMA) throw new RangeError('seq inválida');
  if ((c.tipo === 'presenca') !== (c.seq === 0)) throw new RangeError('a presença (e só ela) leva seq 0');
  if ((c.seq <= 1) !== (c.anterior === '')) throw new RangeError('só o primeiro envelope (e a presença) vem sem anterior');
  const doc = new TextEncoder().encode(c.doc);
  return concatBytes(
    new Uint8Array([VERSAO_DO_ENVELOPE, CODIGO_DO_TIPO[c.tipo], doc.length]),
    doc,
    u32(c.epoca),
    hexToBytes(c.aparelho),
    u32(c.seq),
    idParaBytes(c.anterior),
  );
}

/** Embrulha o conteúdo: comprime quando ganha, e diz o tamanho de depois. */
function embrulhar(conteudo: Uint8Array): Uint8Array {
  if (conteudo.length > CONTEUDO_MAXIMO) throw new RangeError('conteúdo grande demais');
  if (conteudo.length >= COMPRIMIR_A_PARTIR) {
    const z = deflateSync(conteudo, { level: 6 });
    if (z.length < conteudo.length) return concatBytes(new Uint8Array([1]), u32(conteudo.length), z);
  }
  return concatBytes(new Uint8Array([0]), u32(conteudo.length), conteudo);
}

function desembrulhar(b: Uint8Array): Uint8Array | null {
  if (b.length < 5) return null;
  const formato = b[0];
  const tamanho = new DataView(b.buffer, b.byteOffset, b.length).getUint32(1);
  if (tamanho > CONTEUDO_MAXIMO) return null;
  const dados = b.subarray(5);
  if (formato === 0) return dados.length === tamanho ? dados.slice() : null;
  if (formato !== 1) return null;
  try {
    // um a mais: se o comprimido renderia mais do que diz, o tamanho não fecha (o fflate para no fim do buffer)
    const saida = inflateSync(dados, { out: new Uint8Array(tamanho + 1) });
    return saida.length === tamanho ? saida.slice() : null;
  } catch {
    return null;
  }
}

export interface MontarEnvelope extends CabecalhoDoEnvelope {
  /** A chave da época do cabeçalho. */
  readonly chave: ChaveDeDocumento;
  /** As chaves do aparelho do cabeçalho. */
  readonly identidade: Identidade;
  /** O conteúdo em claro (a mudança Yjs, a base, a presença). */
  readonly conteudo: Uint8Array;
}

/** Monta, cifra e assina um envelope. Lança se o pedido estiver errado (é código nosso, não dado de fora). */
export function montarEnvelope(m: MontarEnvelope): Envelope {
  if (m.identidade.endereco !== m.aparelho) throw new RangeError('o envelope é assinado pelo próprio aparelho');
  if (m.chave.doc !== m.doc || m.chave.epoca !== m.epoca) throw new RangeError('a chave é de outro documento ou de outra época');
  const cabecalho = montarCabecalho(m);
  const cifrado = cifrarComChave(m.chave, embrulhar(m.conteudo), cabecalho);
  const assinado = concatBytes(cabecalho, u32(cifrado.length), cifrado);
  const assinatura = assinar(m.identidade, CONTEXTO_ENVELOPE, assinado);
  const bytes = concatBytes(assinado, assinatura);
  return {
    tipo: m.tipo,
    doc: m.doc,
    epoca: m.epoca,
    aparelho: m.aparelho,
    seq: m.seq,
    anterior: m.anterior,
    id: idDoEnvelope(bytes),
    bytes,
    assinado,
    cabecalho,
    cifrado,
    assinatura,
  };
}

/**
 * Lê um envelope de fora (sem conferir a assinatura: isso pede a pública do aparelho, `conferirEnvelope`). `null` se o
 * formato não fecha: versão ou tipo desconhecidos, tamanhos que não batem, a presença com seq, o primeiro com anterior.
 * Nunca lança.
 */
export function lerEnvelope(entrada: unknown): Envelope | null {
  if (!(entrada instanceof Uint8Array)) return null;
  const b = entrada;
  if (b.length > ENVELOPE_MAXIMO || b.length < 3) return null;
  if (b[0] !== VERSAO_DO_ENVELOPE) return null;
  const tipo = TIPOS.find((t) => CODIGO_DO_TIPO[t] === b[1]);
  if (!tipo) return null;
  const n = b[2] ?? 0;
  const fimDoCabecalho = 3 + n + 4 + 16 + 4 + 32;
  if (b.length < fimDoCabecalho + 4 + NONCE_E_TAG + 64) return null;
  const v = new DataView(b.buffer, b.byteOffset, b.length);
  let doc: string;
  try {
    doc = new TextDecoder('utf-8', { fatal: true }).decode(b.subarray(3, 3 + n));
  } catch {
    return null;
  }
  if (!ID_DE_DOC.test(doc)) return null;
  let p = 3 + n;
  const epoca = v.getUint32(p);
  p += 4;
  const aparelho = bytesToHex(b.subarray(p, p + 16));
  p += 16;
  const seq = v.getUint32(p);
  p += 4;
  const anteriorBytes = b.subarray(p, p + 32);
  p += 32;
  const semAnterior = anteriorBytes.every((x) => x === 0);
  if ((tipo === 'presenca') !== (seq === 0)) return null;
  if ((seq <= 1) !== semAnterior) return null;
  const m = v.getUint32(p);
  p += 4;
  if (m < NONCE_E_TAG || p + m + 64 !== b.length) return null;
  const cabecalho = b.slice(0, fimDoCabecalho);
  const cifrado = b.slice(p, p + m);
  const assinado = b.slice(0, p + m);
  const assinatura = b.slice(p + m);
  const bytes = b.slice();
  return {
    tipo,
    doc,
    epoca,
    aparelho,
    seq,
    anterior: semAnterior ? '' : paraBase64url(anteriorBytes),
    id: idDoEnvelope(bytes),
    bytes,
    assinado,
    cabecalho,
    cifrado,
    assinatura,
  };
}

/** A assinatura do envelope bate com a pública de `assinar` do aparelho? (É o que o servidor confere.) */
export function conferirEnvelope(e: Envelope, publicaDeAssinar: Uint8Array): boolean {
  return conferirAssinatura(publicaDeAssinar, CONTEXTO_ENVELOPE, e.assinado, e.assinatura);
}

/** Decifra e descomprime o conteúdo; `null` se a chave não for a da época, se foi mexido ou se o tamanho não fecha. */
export function abrirConteudo(e: Envelope, chave: ChaveDeDocumento): Uint8Array | null {
  if (chave.doc !== e.doc || chave.epoca !== e.epoca) return null;
  const embrulhado = decifrarComChave(chave, e.cifrado, e.cabecalho);
  return embrulhado ? desembrulhar(embrulhado) : null;
}

// --- o cliente do Yjs: calculado do aparelho e da sessão (R2e M3) ---------------------------------------------------

/** A sessão: 8 bytes sorteados a cada vez que um aparelho abre um documento (vai no conteúdo, em hex: 16 letras). */
export const SESSAO_BYTES = 8;
const SESSAO_HEX = /^[0-9a-f]{16}$/;
const ROTULO_DO_CLIENTE = new TextEncoder().encode('ekfrase/cliente/v1');

/**
 * O `clientID` do Yjs de uma sessão: `u32 big-endian dos 4 primeiros bytes de SHA-256(utf8("ekfrase/cliente/v1") ‖ 0x00
 * ‖ aparelho (16) ‖ sessão (8) ‖ utf8(doc))`. Quem recebe refaz a conta: o número deixa de ser de quem o usa primeiro e
 * passa a ser de quem pode prová-lo (para imitar o de outro, uns 4 bilhões de tentativas, e a imitação ainda é recusada
 * onde o verdadeiro chegou antes).
 */
export function clienteDe(aparelho: string, doc: string, sessao: string): number {
  if (!enderecoValido(aparelho) || !SESSAO_HEX.test(sessao)) throw new RangeError('aparelho ou sessão inválidos');
  const h = sha256(concatBytes(ROTULO_DO_CLIENTE, new Uint8Array([0]), hexToBytes(aparelho), hexToBytes(sessao), new TextEncoder().encode(doc)));
  return new DataView(h.buffer, h.byteOffset, 4).getUint32(0);
}

/** Um cliente do Yjs e de onde ele vem: o aparelho e a sessão que o calculam. */
export interface Vinculo {
  readonly cliente: number;
  readonly aparelho: string;
  /** 16 letras hex. */
  readonly sessao: string;
}

export const vinculoDe = (aparelho: string, doc: string, sessao: string): Vinculo => ({ cliente: clienteDe(aparelho, doc, sessao), aparelho, sessao });

const lerSessao = (b: Uint8Array, p: number): string => bytesToHex(b.subarray(p, p + SESSAO_BYTES));

/**
 * O conteúdo de uma atualização: `s (1) · s × sessão (8) · mudança Yjs`. As sessões são as DESTE aparelho cujos clientes
 * a mudança traz (em geral uma; nenhuma numa mudança que só apaga). Quem recebe confere que os clientes da mudança são
 * exatamente os que as sessões calculam.
 */
export function montarConteudoDeMudanca(sessoes: readonly string[], mudanca: Uint8Array): Uint8Array {
  if (sessoes.length > 0xff || sessoes.some((s) => !SESSAO_HEX.test(s))) throw new RangeError('sessões inválidas');
  return concatBytes(new Uint8Array([sessoes.length]), ...sessoes.map((s) => hexToBytes(s)), mudanca);
}

export function lerConteudoDeMudanca(b: Uint8Array): { readonly sessoes: string[]; readonly mudanca: Uint8Array } | null {
  if (b.length < 1) return null;
  const s = b[0] as number;
  if (b.length < 1 + s * SESSAO_BYTES) return null;
  const sessoes: string[] = [];
  for (let i = 0; i < s; i++) sessoes.push(lerSessao(b, 1 + i * SESSAO_BYTES));
  if (new Set(sessoes).size !== sessoes.length) return null;
  return { sessoes, mudanca: b.slice(1 + s * SESSAO_BYTES) };
}

/** O conteúdo de um aviso de presença: `sessão (8) · aviso do y-protocols/awareness` (só com o cliente da sessão). */
export function montarConteudoDePresenca(sessao: string, aviso: Uint8Array): Uint8Array {
  if (!SESSAO_HEX.test(sessao)) throw new RangeError('sessão inválida');
  return concatBytes(hexToBytes(sessao), aviso);
}

export function lerConteudoDePresenca(b: Uint8Array): { readonly sessao: string; readonly aviso: Uint8Array } | null {
  return b.length < SESSAO_BYTES ? null : { sessao: lerSessao(b, 0), aviso: b.slice(SESSAO_BYTES) };
}

// --- a base: a fronteira que ela cobre, as bases em que se apoia, os clientes e o estado inteiro --------------------

/** Até onde uma base cobre a cadeia de um aparelho. */
export interface Marco {
  readonly aparelho: string;
  readonly seq: number;
  readonly id: string;
}

export interface ConteudoDeBase {
  /** Até onde a base cobre a cadeia de cada aparelho (um aparelho no máximo uma vez). */
  readonly cobre: readonly Marco[];
  /** Os ids das bases cuja cobertura esta copiou (R2e A4: se uma delas mentiu, o que veio dela também cai). */
  readonly apoios: readonly string[];
  /** De que aparelho e sessão é cada cliente do estado: exatamente os clientes que o estado traz. */
  readonly vinculos: readonly Vinculo[];
  /** O estado inteiro do documento (um update Yjs). */
  readonly estado: Uint8Array;
}

/**
 * O conteúdo de uma base: `k (2) · k × (aparelho 16 · seq 4 · id 32) · a (1) · a × id (32) · c (4) · c × (aparelho 16
 * · sessão 8) · estado Yjs`.
 */
export function montarConteudoDeBase(b: Omit<ConteudoDeBase, 'vinculos'> & { readonly vinculos: readonly Omit<Vinculo, 'cliente'>[] }): Uint8Array {
  if (b.cobre.length > 0xffff || b.apoios.length > 0xff) throw new RangeError('aparelhos ou apoios demais numa base');
  const k = new Uint8Array(2);
  new DataView(k.buffer).setUint16(0, b.cobre.length);
  const marcos = b.cobre.map((m) => {
    if (!enderecoValido(m.aparelho) || !Number.isSafeInteger(m.seq) || m.seq < 1 || m.seq > SEQ_MAXIMA) throw new RangeError('marco inválido');
    return concatBytes(hexToBytes(m.aparelho), u32(m.seq), idParaBytes(m.id));
  });
  const apoios = b.apoios.map((id) => {
    if (id === '') throw new RangeError('apoio inválido');
    return idParaBytes(id);
  });
  const vinculos = b.vinculos.map((v) => {
    if (!enderecoValido(v.aparelho) || !SESSAO_HEX.test(v.sessao)) throw new RangeError('vínculo inválido');
    return concatBytes(hexToBytes(v.aparelho), hexToBytes(v.sessao));
  });
  return concatBytes(k, ...marcos, new Uint8Array([apoios.length]), ...apoios, u32(vinculos.length), ...vinculos, b.estado);
}

/** Lê o conteúdo de uma base (o `cliente` de cada vínculo já calculado); `null` se não fecha ou se repete algo. */
export function lerConteudoDeBase(b: Uint8Array, doc: string): ConteudoDeBase | null {
  if (b.length < 2) return null;
  const v = new DataView(b.buffer, b.byteOffset, b.length);
  const k = v.getUint16(0);
  let p = 2 + k * 52;
  if (b.length < p + 1) return null;
  const cobre: Marco[] = [];
  const vistos = new Set<string>();
  for (let i = 0; i < k; i++) {
    const q = 2 + i * 52;
    const aparelho = bytesToHex(b.subarray(q, q + 16));
    const seq = v.getUint32(q + 16);
    const id = b.subarray(q + 20, q + 52);
    if (seq < 1 || id.every((x) => x === 0) || vistos.has(aparelho)) return null;
    vistos.add(aparelho);
    cobre.push({ aparelho, seq, id: paraBase64url(id) });
  }
  const a = b[p] as number;
  p += 1;
  if (b.length < p + a * 32 + 4) return null;
  const apoios: string[] = [];
  for (let i = 0; i < a; i++) {
    const id = b.subarray(p + i * 32, p + i * 32 + 32);
    if (id.every((x) => x === 0)) return null;
    apoios.push(paraBase64url(id));
  }
  if (new Set(apoios).size !== apoios.length) return null;
  p += a * 32;
  const c = v.getUint32(p);
  p += 4;
  if (c > (b.length - p) / 24) return null;
  const vinculos: Vinculo[] = [];
  const clientes = new Set<number>();
  for (let i = 0; i < c; i++) {
    const q = p + i * 24;
    const x = vinculoDe(bytesToHex(b.subarray(q, q + 16)), doc, lerSessao(b, q + 16));
    if (clientes.has(x.cliente)) return null;
    clientes.add(x.cliente);
    vinculos.push(x);
  }
  return { cobre, apoios, vinculos, estado: b.slice(p + c * 24) };
}
