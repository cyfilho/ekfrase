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
 *
 * O CICLO DE VIDA (AP-1; `docs/protocolo/ciclo/` §2): o fim (a lápide), a volta e o ciente entram na mesma cadeia. Neles o
 * campo de `m` bytes é o CORPO: uma parte em claro, que o servidor lê (o retrato, ou o id do fim), e o cifrado de sempre.
 */
import { sha256 } from '@noble/hashes/sha2.js';
import { bytesToHex, concatBytes, hexToBytes } from '@noble/hashes/utils.js';
import { deflateSync, inflateSync } from 'fflate';
import { assinar, cifrarComChave, conferirAssinatura, decifrarComChave, doBase64url, enderecoValido, paraBase64url, valemComCerteza, type ChaveDeDocumento, type Identidade } from '@ekfrase/identidade';

export const VERSAO_DO_ENVELOPE = 1;
export const CONTEXTO_ENVELOPE = 'envelope-doc';

/** Os tipos de envelope. `membros` fica reservado para a lista assinada dos Espaços (§6.3): ainda não se aceita. */
export const TIPOS = ['atualizacao', 'base', 'membros', 'presenca', 'fim', 'volta', 'ciente'] as const;
export type TipoDeEnvelope = (typeof TIPOS)[number];
const CODIGO_DO_TIPO: Readonly<Record<TipoDeEnvelope, number>> = { atualizacao: 1, base: 2, membros: 3, presenca: 4, fim: 5, volta: 6, ciente: 7 };

/** Os tipos do ciclo de vida (`docs/protocolo/ciclo/`): apagar ou trocar, restaurar e "este aparelho já tratou". */
export type TipoDoCiclo = 'fim' | 'volta' | 'ciente';
export const ehDoCiclo = (tipo: TipoDeEnvelope): tipo is TipoDoCiclo => tipo === 'fim' || tipo === 'volta' || tipo === 'ciente';

/** O maior conteúdo (descomprimido) e o maior envelope aceitos. */
export const CONTEUDO_MAXIMO = 32 * 1024 * 1024;
export const ENVELOPE_MAXIMO = CONTEUDO_MAXIMO + 64 * 1024;
const SEQ_MAXIMA = 0xffffffff;
const ID_DE_DOC = /^[A-Za-z0-9._-]{1,128}$/;
/** Os bytes são de um envelope do ciclo? Só olha o tipo (para saber se vale ler o resto). */
export const ehEnvelopeDoCiclo = (b: Uint8Array): boolean => b[0] === VERSAO_DO_ENVELOPE && (b[1] ?? 0) >= CODIGO_DO_TIPO.fim && (b[1] ?? 0) <= CODIGO_DO_TIPO.ciente;
/** É uma volta? Ela vai (e se lê) antes do resto da leva: a mudança que ela libera seria recusada com `fim`. */
export const ehEnvelopeDeVolta = (b: Uint8Array): boolean => b[0] === VERSAO_DO_ENVELOPE && b[1] === CODIGO_DO_TIPO.volta;

const ZEROS = new Uint8Array(32);
const NONCE_E_TAG = 24 + 16;

/**
 * O documento reservado do ciclo de um espaço inteiro (a história do Writer, o mundo do Maker): `_espaco.<nome do espaço>`.
 * O nome vai no id para a assinatura valer só naquele espaço (senão o fim de um espaço, repetido noutro, o apagaria também)
 * e para dois espaços não dividirem o mesmo documento no armazém. Ele só leva o fim, a volta e o ciente.
 */
const PREFIXO_DO_ESPACO = '_espaco.';
const DOC_DO_ESPACO = /^_espaco\.[A-Za-z0-9_-]{1,64}$/;
export function docDoEspaco(espaco: string): string {
  const doc = PREFIXO_DO_ESPACO + espaco;
  if (!DOC_DO_ESPACO.test(doc)) throw new RangeError(`espaço inválido: "${espaco}"`);
  return doc;
}
export const ehDocDoEspaco = (doc: string): boolean => doc.startsWith(PREFIXO_DO_ESPACO);
/** De que espaço é o `_espaco.<nome>`; `null` se o documento não é um. */
export const espacoDoDocDoEspaco = (doc: string): string | null => (DOC_DO_ESPACO.test(doc) ? doc.slice(PREFIXO_DO_ESPACO.length) : null);

/** Os tetos de um fim: documentos no do espaço e aparelhos por documento. */
export const DOCUMENTOS_NO_FIM = 5000;
export const APARELHOS_NO_RETRATO = 64;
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
  /** O que vai em claro no fim, na volta e no ciente (coberto pela assinatura); `null` nos outros tipos. */
  readonly claro: ClaroDoCiclo | null;
}

/** O retrato de um documento: aparelho → o último `seq` que quem fez o fim tinha dele. Aparelho fora da lista vale 0. */
export type Retrato = Readonly<Record<string, number>>;

/** O que um fim leva de cada aparelho: até que `seq` quem o fez tinha, e a prova de que tinha mesmo (`provaDe`). */
export interface Visto {
  readonly seq: number;
  readonly prova: string;
}
export type RetratoComProva = Readonly<Record<string, Visto>>;
/** Só os números, que é o que as decisões e a ponte usam. */
export const numerosDe = (r: RetratoComProva): Retrato => Object.fromEntries(Object.entries(r).map(([aparelho, v]) => [aparelho, v.seq]));

/** A parte em claro de um envelope do ciclo. No fim de um espaço, um retrato por documento; na volta e no ciente, o fim. */
export type ClaroDoCiclo =
  | { readonly tipo: 'fim'; readonly retrato: RetratoComProva; readonly documentos: null }
  | { readonly tipo: 'fim'; readonly retrato: null; readonly documentos: ReadonlyMap<string, RetratoComProva> }
  | { readonly tipo: 'volta' | 'ciente'; readonly fim: string };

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
  if (ehDocDoEspaco(c.doc) && (!DOC_DO_ESPACO.test(c.doc) || !ehDoCiclo(c.tipo))) throw new RangeError('o documento do espaço só leva o fim, a volta e o ciente');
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
  /** O conteúdo em claro (a mudança Yjs, a base, a presença, o que o fim leva cifrado). */
  readonly conteudo: Uint8Array;
  /** O que vai em claro (só no fim, na volta e no ciente, e ali é obrigatório). */
  readonly claro?: ClaroDoCiclo;
}

/** Monta, cifra e assina um envelope. Lança se o pedido estiver errado (é código nosso, não dado de fora). */
export function montarEnvelope(m: MontarEnvelope): Envelope {
  if (m.identidade.endereco !== m.aparelho) throw new RangeError('o envelope é assinado pelo próprio aparelho');
  if (m.chave.doc !== m.doc || m.chave.epoca !== m.epoca) throw new RangeError('a chave é de outro documento ou de outra época');
  const claro = m.claro ?? null;
  if (ehDoCiclo(m.tipo) ? claro?.tipo !== m.tipo : claro !== null) throw new RangeError('só o fim, a volta e o ciente levam uma parte em claro, a deles');
  const cabecalho = montarCabecalho(m);
  const emClaro = claro ? montarClaro(claro, m) : new Uint8Array(0);
  const cifrado = cifrarComChave(m.chave, embrulhar(m.conteudo), cabecalho);
  const assinado = concatBytes(cabecalho, u32(emClaro.length + cifrado.length), emClaro, cifrado);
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
    claro,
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
  if (ehDocDoEspaco(doc) && (!DOC_DO_ESPACO.test(doc) || !ehDoCiclo(tipo))) return null;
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
  let claro: ClaroDoCiclo | null = null;
  let emClaro = 0;
  if (ehDoCiclo(tipo)) {
    const lido = lerClaro(b.subarray(p, p + m), { tipo, doc, aparelho, seq });
    if (!lido || m - lido.tamanho < NONCE_E_TAG) return null;
    claro = lido.claro;
    emClaro = lido.tamanho;
  }
  const cabecalho = b.slice(0, fimDoCabecalho);
  const cifrado = b.slice(p + emClaro, p + m);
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
    claro,
  };
}

/** A assinatura do envelope bate com a pública de `assinar` do aparelho? (É o que o servidor confere.) */
export function conferirEnvelope(e: Envelope, publicaDeAssinar: Uint8Array): boolean {
  return conferirAssinatura(publicaDeAssinar, CONTEXTO_ENVELOPE, e.assinado, e.assinatura);
}

/**
 * O mesmo para muitos de uma vez, pelo WebCrypto. `true` = vale; `false` = não se sabe, e o `conferirEnvelope` decide. As públicas têm de
 * ser as de um certificado conferido (as que o porteiro dá).
 */
export function envelopesQueValem(lista: readonly { readonly e: Envelope; readonly publica: Uint8Array }[]): Promise<boolean[]> {
  return valemComCerteza(lista.map(({ e, publica }) => ({ publicaDeAssinar: publica, contexto: CONTEXTO_ENVELOPE, mensagem: e.assinado, assinatura: e.assinatura })));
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
  if (sessoes.length >= ADOCAO || sessoes.some((s) => !SESSAO_HEX.test(s))) throw new RangeError('sessões inválidas');
  return concatBytes(new Uint8Array([sessoes.length]), ...sessoes.map((s) => hexToBytes(s)), mudanca);
}

export function lerConteudoDeMudanca(b: Uint8Array): { readonly sessoes: string[]; readonly mudanca: Uint8Array } | null {
  if (b.length < 1) return null;
  const s = b[0] as number;
  if (s === ADOCAO || b.length < 1 + s * SESSAO_BYTES) return null;
  const sessoes: string[] = [];
  for (let i = 0; i < s; i++) sessoes.push(lerSessao(b, 1 + i * SESSAO_BYTES));
  if (new Set(sessoes).size !== sessoes.length) return null;
  return { sessoes, mudanca: b.slice(1 + s * SESSAO_BYTES) };
}

/** O primeiro byte da atualização que ADOTA (X13-6, §2.2): por isso uma atualização comum traz no máximo 254 sessões. */
const ADOCAO = 0xff;

export const ehAdocao = (conteudo: Uint8Array): boolean => conteudo[0] === ADOCAO;

/** O conteúdo que adota: `0xff · n (2) · n × (tamanho (4) · envelope)`, os envelopes de quem saiu, inteiros. */
export function montarConteudoDeAdocao(envelopes: readonly Uint8Array[]): Uint8Array {
  if (envelopes.length < 1 || envelopes.length > 0xffff) throw new RangeError('adoção inválida');
  return concatBytes(new Uint8Array([ADOCAO]), u16(envelopes.length), ...envelopes.flatMap((e) => [u32(e.length), e]));
}

export function lerConteudoDeAdocao(b: Uint8Array): Uint8Array[] | null {
  if (b.length < 3 || !ehAdocao(b)) return null;
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const envelopes: Uint8Array[] = [];
  let i = 3;
  for (let n = v.getUint16(1); n > 0; n--) {
    if (i + 4 > b.length) return null;
    const fim = i + 4 + v.getUint32(i);
    if (fim > b.length) return null;
    envelopes.push(b.slice(i + 4, fim));
    i = fim;
  }
  return i === b.length && envelopes.length > 0 ? envelopes : null;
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

// --- o ciclo de vida: o fim, a volta e o ciente (docs/protocolo/ciclo/ §2) -------------------------------------------

const u16 = (n: number): Uint8Array => new Uint8Array([n >> 8, n & 0xff]);

const PROVA_BYTES = 8;
/**
 * A prova de quem viu um envelope: os 8 primeiros bytes do id dele, em hex. O `seq` sozinho não prova nada: quem quisesse
 * esconder calado o texto de outro bastaria acertar o número.
 */
export const provaDe = (id: string): string => bytesToHex(idParaBytes(id).subarray(0, PROVA_BYTES));
const PROVA = /^[0-9a-f]{16}$/;

function montarRetrato(r: RetratoComProva): Uint8Array {
  const lista = Object.entries(r).sort(([a], [b]) => (a < b ? -1 : 1));
  if (lista.length > APARELHOS_NO_RETRATO) throw new RangeError('aparelhos demais num retrato');
  return concatBytes(
    u16(lista.length),
    ...lista.map(([aparelho, { seq, prova }]) => {
      if (!enderecoValido(aparelho) || !Number.isSafeInteger(seq) || seq < 1 || seq > SEQ_MAXIMA || !PROVA.test(prova)) throw new RangeError('retrato inválido');
      return concatBytes(hexToBytes(aparelho), u32(seq), hexToBytes(prova));
    }),
  );
}

function montarClaro(c: ClaroDoCiclo, e: Pick<CabecalhoDoEnvelope, 'doc' | 'aparelho' | 'seq'>): Uint8Array {
  if (c.tipo !== 'fim') {
    if (c.fim === '') throw new RangeError('a volta e o ciente citam um fim');
    return idParaBytes(c.fim);
  }
  if ((c.documentos !== null) !== ehDocDoEspaco(e.doc)) throw new RangeError('o retrato por documento é só do fim de um espaço');
  if (c.documentos === null) {
    if ((c.retrato[e.aparelho]?.seq ?? 0) >= e.seq) throw new RangeError('o retrato diz do próprio autor mais do que veio antes do fim');
    return montarRetrato(c.retrato);
  }
  const docs = [...c.documentos].sort(([a], [b]) => (a < b ? -1 : 1));
  if (docs.length > DOCUMENTOS_NO_FIM) throw new RangeError('documentos demais num fim');
  return concatBytes(
    u16(docs.length),
    ...docs.map(([doc, r]) => {
      if (!ID_DE_DOC.test(doc) || ehDocDoEspaco(doc)) throw new RangeError(`id de documento inválido: "${doc}"`);
      return concatBytes(new Uint8Array([doc.length]), new TextEncoder().encode(doc), montarRetrato(r));
    }),
  );
}

/** Lê o que vem em claro no começo do corpo e diz quantos bytes ocupa; `null` se o formato não fecha. */
function lerClaro(b: Uint8Array, e: { readonly tipo: TipoDoCiclo; readonly doc: string; readonly aparelho: string; readonly seq: number }): { readonly claro: ClaroDoCiclo; readonly tamanho: number } | null {
  if (e.tipo !== 'fim') {
    const id = b.subarray(0, 32);
    if (id.length < 32 || id.every((x) => x === 0)) return null;
    return { claro: { tipo: e.tipo, fim: paraBase64url(id) }, tamanho: 32 };
  }
  const v = new DataView(b.buffer, b.byteOffset, b.length);
  let p = 0;
  // sempre em ordem crescente (e por isso sem repetir): o mesmo retrato tem um jeito só de ser escrito
  const lerRetrato = (): Record<string, Visto> | null => {
    if (b.length < p + 2) return null;
    const r = v.getUint16(p);
    p += 2;
    if (r > APARELHOS_NO_RETRATO || b.length < p + r * (20 + PROVA_BYTES)) return null;
    const saida: Record<string, Visto> = {};
    let antes = '';
    for (let i = 0; i < r; i++, p += 20 + PROVA_BYTES) {
      const aparelho = bytesToHex(b.subarray(p, p + 16));
      const seq = v.getUint32(p + 16);
      if (seq < 1 || aparelho <= antes) return null;
      saida[aparelho] = { seq, prova: bytesToHex(b.subarray(p + 20, p + 20 + PROVA_BYTES)) };
      antes = aparelho;
    }
    return saida;
  };
  if (!ehDocDoEspaco(e.doc)) {
    const retrato = lerRetrato();
    // ninguém tem, da própria cadeia, mais do que o que veio antes do fim
    if (!retrato || (retrato[e.aparelho]?.seq ?? 0) >= e.seq) return null;
    return { claro: { tipo: 'fim', retrato, documentos: null }, tamanho: p };
  }
  if (b.length < 2) return null;
  const d = v.getUint16(0);
  p = 2;
  if (d > DOCUMENTOS_NO_FIM) return null;
  const documentos = new Map<string, RetratoComProva>();
  let docAntes = '';
  for (let i = 0; i < d; i++) {
    const n = b[p] ?? 0;
    // o id é ASCII: o que não for cai na conferência do padrão
    const doc = String.fromCharCode(...b.subarray(p + 1, p + 1 + n));
    p += 1 + n;
    if (doc.length !== n || !ID_DE_DOC.test(doc) || ehDocDoEspaco(doc) || doc <= docAntes) return null;
    docAntes = doc;
    const retrato = lerRetrato();
    if (!retrato) return null;
    documentos.set(doc, retrato);
  }
  return { claro: { tipo: 'fim', retrato: null, documentos }, tamanho: p };
}

/** Por que um documento acabou: foi para a lixeira, ou continua noutro (o sucessor). */
export type MotivoDoFim = 'apagado' | 'trocado';
/** O maior nome (em bytes UTF-8) que um fim leva; o `montarConteudoDoFim` corta o que passar. */
export const NOME_NO_FIM = 512;

export interface ConteudoDoFim {
  readonly motivo: MotivoDoFim;
  /** O documento que continua este (só no `trocado`; nunca o próprio). */
  readonly sucessor: string | null;
  /** O relógio de quem fez (ms). Só para a tela: nenhuma decisão olha para ele. */
  readonly quando: number;
  /** O nome que a tela mostra ("Capítulo 3", o título da nota). */
  readonly nome: string;
}

function montarQuando(ms: number): Uint8Array {
  if (!Number.isSafeInteger(ms) || ms < 0) throw new RangeError('data inválida');
  const b = new Uint8Array(8);
  new DataView(b.buffer).setBigUint64(0, BigInt(ms));
  return b;
}

function lerQuando(b: Uint8Array, p: number): number | null {
  if (b.length < p + 8) return null;
  const n = Number(new DataView(b.buffer, b.byteOffset, b.length).getBigUint64(p));
  return Number.isSafeInteger(n) ? n : null;
}

/** O nome em UTF-8 até `NOME_NO_FIM` bytes, sem partir uma letra ao meio. */
function cortarNome(nome: string): Uint8Array {
  const letras = [...nome];
  let b = new TextEncoder().encode(letras.join(''));
  while (b.length > NOME_NO_FIM) {
    letras.length = Math.min(letras.length - 1, NOME_NO_FIM);
    b = new TextEncoder().encode(letras.join(''));
  }
  return b;
}

/** `motivo (1) · n (1) · sucessor (n) · quando (8) · t (2) · nome (t)`. O fim de um espaço é sempre `apagado`. */
export function montarConteudoDoFim(c: ConteudoDoFim, doc: string): Uint8Array {
  if ((c.motivo === 'trocado') !== (c.sucessor !== null)) throw new RangeError('só o trocado tem sucessor, e sempre tem');
  if (c.sucessor !== null && (!ID_DE_DOC.test(c.sucessor) || c.sucessor === doc || ehDocDoEspaco(c.sucessor) || ehDocDoEspaco(doc))) throw new RangeError('sucessor inválido');
  const sucessor = new TextEncoder().encode(c.sucessor ?? '');
  const nome = cortarNome(c.nome);
  return concatBytes(new Uint8Array([c.motivo === 'apagado' ? 1 : 2, sucessor.length]), sucessor, montarQuando(c.quando), u16(nome.length), nome);
}

/** Lê o conteúdo de um fim do documento `doc`; `null` se não fecha. */
export function lerConteudoDoFim(b: Uint8Array, doc: string): ConteudoDoFim | null {
  if (b.length < 2 || (b[0] !== 1 && b[0] !== 2)) return null;
  const motivo: MotivoDoFim = b[0] === 1 ? 'apagado' : 'trocado';
  const n = b[1] as number;
  const quando = lerQuando(b, 2 + n);
  const p = 2 + n + 8;
  if (quando === null || b.length < p + 2) return null;
  const t = ((b[p] as number) << 8) | (b[p + 1] as number);
  if (t > NOME_NO_FIM || b.length !== p + 2 + t) return null;
  if ((motivo === 'trocado') !== (n > 0)) return null;
  const sucessor = n > 0 ? String.fromCharCode(...b.subarray(2, 2 + n)) : null;
  if (sucessor !== null && (!ID_DE_DOC.test(sucessor) || sucessor === doc || ehDocDoEspaco(sucessor) || ehDocDoEspaco(doc))) return null;
  try {
    return { motivo, sucessor, quando, nome: new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(b.subarray(p + 2)) };
  } catch {
    return null;
  }
}

/** O conteúdo de uma volta: `quando (8)`. */
export const montarConteudoDaVolta = (quando: number): Uint8Array => montarQuando(quando);
export function lerConteudoDaVolta(b: Uint8Array): { readonly quando: number } | null {
  const quando = b.length === 8 ? lerQuando(b, 0) : null;
  return quando === null ? null : { quando };
}

/** O que o aparelho fez com o fim (o código do ciente é o lugar na lista, a partir de 1). */
export const RESPOSTAS_DO_CIENTE = ['escondeu', 'novo', 'copia', 'apagou', 'resgatou'] as const;
export type RespostaDoCiente = (typeof RESPOSTAS_DO_CIENTE)[number];

/** O conteúdo de um ciente: `resposta (1)`. */
export const montarConteudoDoCiente = (r: RespostaDoCiente): Uint8Array => new Uint8Array([RESPOSTAS_DO_CIENTE.indexOf(r) + 1]);
export function lerConteudoDoCiente(b: Uint8Array): { readonly resposta: RespostaDoCiente } | null {
  const resposta = b.length === 1 ? RESPOSTAS_DO_CIENTE[(b[0] as number) - 1] : undefined;
  return resposta ? { resposta } : null;
}
