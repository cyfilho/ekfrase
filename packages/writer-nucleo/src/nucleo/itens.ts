// SPDX-License-Identifier: MPL-2.0

/**
 * OS ITENS DO WRITER NOS DOCUMENTOS (X8, `docs/writer/PLANO.md` §14.2). Cada história, capítulo, cena, personagem e ideia é
 * um `Y.Map` com os campos de hoje (os de `modelo.ts`), `apagado` (a lixeira de hoje) e `_v` (um `Y.Map` campo → HLC: as
 * versões de cada campo, como o `dados._v` dos registros v1; a migração copia as do registro, e cada gravação no núcleo
 * carimba as suas). É pelo `_v` que o "por cima" (§14.6) decide campo a campo, como o `mesclar` de hoje. O texto de uma
 * cena NÃO fica no item: fica no documento `cena` (`Y.Text` `texto`), e o item guarda `doc` (o id dele) e `_t` (a marca
 * do texto que a migração ou o "por cima" deixaram: se o texto ainda tem essa marca, ninguém o mexeu no núcleo).
 */
import { FORMATO_RICO, formatoDoY, gravarRico, lerRico, markdownParaRico, ricoParaMarkdown, textoPlano } from '@ekfrase/rico';
import { doBase64url, paraBase64url } from '@ekfrase/identidade';
import { Y, type Documento } from '@ekfrase/sincronia';
import { bytesToHex, randomBytes } from '@noble/hashes/utils.js';
import { maiorHlc, montarHlc } from '../hlc.ts';
import { bemFormado, iguais, padroes, type Colecao, type Dados, type Entidade, type VersoesDeCampo } from '../modelo.ts';
import { contarPalavras } from '../palavras.ts';
import { sha256 } from '../uuid.ts';

export const TIPO_ESTANTE = 'writer-estante';
export const TIPO_IDEIAS_SOLTAS = 'writer-ideias';
export const TIPO_HISTORIA = 'historia';
export const TIPO_CENA = 'cena';
export const TIPO_PLANEJAMENTO = 'planejamento';
export const TIPO_CAPITULO = 'capitulo';
/** B7: o lugar de um capítulo escondido (`k.<tag>.i`), que saiu do esqueleto da história. */
export const TIPO_LUGAR = 'lugar';
export const TIPO_COMENTARIOS = 'comentarios';
export const TIPO_CONVERSA = 'conversa';

export const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
/** A tag de um capítulo: 16 hex (RA-1/B3; a mesma do `TAG_DE_CAPITULO` do `@ekfrase/sincronia`). */
export const TAG_CAPITULO = /^[0-9a-f]{16}$/;

const DOC_CAP_OU_CENA = /^k\.([0-9a-f]{16})\.([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/;
const DOC_PLAN_OU_SOLTA = /^p\.([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/;
const DOC_LUGAR = /^k\.([0-9a-f]{16})\.i$/;
const DOC_COMENTARIO_CAP = /^c\.([0-9a-f]{16})\.([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/;
const DOC_COMENTARIO_SOLTA = /^c\.p\.([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/;

/** Gera uma tag opaca de capítulo (8 bytes em hex = 16 caracteres). */
export function novaTagDeCapitulo(): string {
  return bytesToHex(randomBytes(8));
}

/**
 * RA-2/S3: para o que um aparelho do dono criou sem internet nos mapas da X8 depois do `formato: 2`, a tag do capítulo e o
 * uuid dos documentos saem do id do item (e não do sorteio): dois aparelhos do dono que levam a mesma entrada ao mesmo
 * tempo chegam aos mesmos documentos, em vez de um deixar o outro solto. Não diz nada do título (o id já está no esqueleto).
 */
function derivado(rotulo: string, id: string): Uint8Array {
  return sha256(new TextEncoder().encode(`ekfrase/writer/x8-depois/${rotulo}/${id}`));
}

export function tagDerivadaDeCapitulo(capId: string): string {
  return bytesToHex(derivado('tag', capId).slice(0, 8));
}

export function uuidDerivado(rotulo: string, id: string): string {
  const b = derivado(rotulo, id).slice(0, 16);
  b[6] = (b[6]! & 0x0f) | 0x40;
  b[8] = (b[8]! & 0x3f) | 0x80;
  const h = bytesToHex(b);
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

export function docDePlanejamento(uuid: string): string {
  return `p.${uuid}`;
}

export function docDeCapitulo(tag: string, uuid: string): string {
  return `k.${tag}.${uuid}`;
}

/**
 * B7 (`docs/writer/PLANO.md` §15.13.6): o documento com o lugar de um capítulo escondido. É determinístico pela tag, e a
 * chave é a do próprio capítulo: quem tem acesso o acha pela tag; quem não tem não acha nem o lugar.
 */
export function docDoEscondido(tag: string): string {
  return `k.${tag}.i`;
}

export function ehDocDoEscondido(doc: string): boolean {
  return DOC_LUGAR.test(doc);
}

/** A tag de um documento de capítulo ou de cena (`k.<tag>.<uuid>`); `null` se não é um. */
export function tagDoCapitulo(doc: unknown): string | null {
  return (typeof doc === 'string' ? DOC_CAP_OU_CENA.exec(doc)?.[1] : null) ?? null;
}

/**
 * O lugar que o `k.<tag>.i` guarda, se vale: o id do capítulo e o documento dele, da MESMA tag (o de outra tag seria um
 * capítulo com outra chave). `null` = vazio ou estragado.
 */
export function lugarDoEscondido(y: Y.Doc, tag: string): { readonly capId: string; readonly doc: string; readonly m: Y.Map<unknown> } | null {
  const m = y.getMap<unknown>('lugar');
  const capId = m.get('id');
  const doc = m.get('doc');
  if (typeof capId !== 'string' || !UUID_REGEX.test(capId) || typeof doc !== 'string' || tagDoCapitulo(doc) !== tag) return null;
  return { capId, doc, m };
}

export function docDeCenaNoCapitulo(tag: string, uuid: string): string {
  return `k.${tag}.${uuid}`;
}

export function docDeCenaSolta(uuid: string): string {
  return `p.${uuid}`;
}

/** Id determinístico do documento de comentários de uma cena (`k.<tag>.<uuid>` → `c.<tag>.<uuid>`; `p.<uuid>` → `c.p.<uuid>`). */
export function docDeComentarios(docCena: string): string {
  if (docCena.startsWith('k.')) return `c.${docCena.slice(2)}`;
  return `c.${docCena}`;
}

/** Id determinístico da conversa dos autores (`c.<docHistoria>`). */
export function docDeConversa(docHistoria: string): string {
  return `c.${docHistoria}`;
}

export function ehDocDeCena(doc: string): boolean {
  return UUID_REGEX.test(doc) || DOC_CAP_OU_CENA.test(doc) || DOC_PLAN_OU_SOLTA.test(doc);
}

export function ehDocDeCapitulo(doc: string): boolean {
  return DOC_CAP_OU_CENA.test(doc);
}

export function ehDocDePlanejamento(doc: string): boolean {
  return DOC_PLAN_OU_SOLTA.test(doc);
}

export function ehDocDeComentarios(doc: string): boolean {
  return DOC_COMENTARIO_CAP.test(doc) || DOC_COMENTARIO_SOLTA.test(doc);
}

/** A versão de um item que nunca teve campo carimbado (a menor que existe). */
export const HLC_ZERO = montarHlc(0, 0, '00000000');

/** Os campos que vivem no item (todos os de `modelo.ts`, menos o texto da cena, que tem documento próprio). */
export function camposDoItem(colecao: Colecao): string[] {
  return Object.keys(padroes(colecao)).filter((c) => !(colecao === 'cenas' && c === 'texto'));
}

/** Um valor do Yjs para o app (objetos e listas copiados: o do Yjs não pode ser mexido por fora). */
function paraFora(v: unknown): unknown {
  return v !== null && typeof v === 'object' ? structuredClone(v) : v;
}

/** O valor de um campo com o tipo do padrão (o que vier estragado de outro aparelho vira o padrão). */
export function comTipo(valor: unknown, padrao: unknown): unknown {
  if (valor === undefined) return padrao;
  if (padrao === null) return valor === null || typeof valor === 'string' || typeof valor === 'number' || (typeof valor === 'object' && !Array.isArray(valor)) ? valor : null;
  if (Array.isArray(padrao)) return Array.isArray(valor) ? valor : padrao;
  return typeof valor === typeof padrao ? valor : padrao;
}

/** As versões de campo do item (o `_v`), como objeto. */
export function versoesDoItem(m: Y.Map<unknown>): VersoesDeCampo {
  const v = m.get('_v');
  const saida: VersoesDeCampo = {};
  if (v instanceof Y.Map) for (const [k, x] of v.entries()) if (typeof x === 'string') saida[k] = x;
  return saida;
}

/** O item como ENTIDADE do app (os mesmos campos e tipos da `Escrita` de hoje). `texto`: o da cena, se for cena. */
export function entidadeDoItem<C extends Colecao>(colecao: C, id: string, m: Y.Map<unknown>, dono: string, texto = ''): Entidade<C> {
  const modelo = padroes(colecao) as unknown as Record<string, unknown>;
  const campos: Record<string, unknown> = {};
  for (const [c, padrao] of Object.entries(modelo)) campos[c] = paraFora(comTipo(m.get(c), padrao));
  if (colecao === 'cenas') campos['texto'] = texto;
  const versoes = Object.values(versoesDoItem(m));
  return { ...(campos as object), id, versao: versoes.length ? maiorHlc(...versoes) : HLC_ZERO, apagado: m.get('apagado') === true, dono } as Entidade<C>;
}

/** O `_v` do item (cria se faltar). Chamar dentro de uma transação. */
function vDoItem(m: Y.Map<unknown>): Y.Map<unknown> {
  let v = m.get('_v');
  if (!(v instanceof Y.Map)) {
    v = new Y.Map<unknown>();
    m.set('_v', v);
  }
  return v as Y.Map<unknown>;
}

/**
 * Grava campos no item: só os que MUDAM de valor, cada um com a sua versão (`versoes[campo]` ou `versao`). `apagado`
 * também é campo (com versão). Devolve os campos que mudaram. Chamar dentro de `doc.mudar`.
 */
export function gravarNoItem(m: Y.Map<unknown>, campos: Dados, versao: string, versoes: VersoesDeCampo = {}): string[] {
  const v = vDoItem(m);
  const mudaram: string[] = [];
  for (const [campo, bruto] of Object.entries(campos)) {
    if (campo === '_v' || campo === '_t' || campo === 'doc' || bruto === undefined) continue;
    const valor = campo === 'apagado' ? bruto === true : bemFormado(bruto);
    const atual = campo === 'apagado' ? m.get('apagado') === true : m.get(campo);
    if (m.has(campo) && iguais(atual, valor)) continue;
    m.set(campo, paraFora(valor));
    v.set(campo, versoes[campo] ?? versao);
    mudaram.push(campo);
  }
  return mudaram;
}

/**
 * Põe as versões no `_v` sem mexer nos valores (a migração e o "por cima": o valor que ficou com a versão que ele tinha).
 * Chamar dentro de `doc.mudar`.
 */
export function porVersoes(m: Y.Map<unknown>, versoes: VersoesDeCampo): void {
  const v = vDoItem(m);
  for (const [c, x] of Object.entries(versoes)) if (v.get(c) !== x) v.set(c, x);
}

/** Um item novo no mapa (dentro de `doc.mudar`). */
export function novoItem(mapa: Y.Map<Y.Map<unknown>>, id: string): Y.Map<unknown> {
  const m = new Y.Map<unknown>();
  mapa.set(id, m);
  m.set('_v', new Y.Map<unknown>());
  return m;
}

/** Copia valores e `_v` de um `Y.Map` para outro dentro de uma transação Yjs (e o `_formato` da cena rica, W1). */
export function copiarItem(origem: Y.Map<unknown>, destino: Y.Map<unknown>, campos: readonly string[]): void {
  for (const c of campos) {
    const val = origem.get(c);
    if (val !== undefined) destino.set(c, paraFora(val));
  }
  if (itemRico(origem)) destino.set(FORMATO_DO_ITEM, FORMATO_RICO);
  // W2: a conversão e as tentativas vão junto (quem escreveu no documento de antes ainda reconcilia depois de mover)
  for (const [k, v] of origem.entries()) if (k === CONVERSAO_DO_ITEM || k.startsWith(TENTATIVA_DO_ITEM)) destino.set(k, paraFora(v));
  destino.set('apagado', origem.get('apagado') === true);
  porVersoes(destino, versoesDoItem(origem));
}

/** O id do documento do texto de uma cena (X8: UUID; X9: `k.<tag>.<uuid>` ou `p.<uuid>`). */
export function docDaCena(id: string, m: Y.Map<unknown>): string {
  const d = m.get('doc');
  return typeof d === 'string' && ehDocDeCena(d) ? d : id;
}

// ---------- o texto ----------
// A cena de formato 1 tem o Markdown no `Y.Text` `texto`. A cena rica (W1, 18/12/2026; `docs/writer/PLANO.md` §16.2) tem o
// `Y.XmlFragment` `rico` e `meta.formato = 2`, como a nota rica (o mesmo `@ekfrase/rico`), e o `Y.Text` guarda só o aviso para
// o app antigo (nunca é lido como o texto da cena). Os pontos abaixo falam Markdown nos dois formatos: quem está por cima (o
// histórico, o espelho `.md`, exportar, importar, a cópia de conflito, o "por cima") não muda. O item da cena rica leva
// `_formato: 2` (`FORMATO_DO_ITEM`): quem abre a cena antes de o documento chegar já sabe qual folha usar.

/** O campo do item que diz que a cena é rica (o documento diz também, pelo `meta.formato`). */
export const FORMATO_DO_ITEM = '_formato';

const yDe = (doc: Documento | Y.Doc): Y.Doc => (doc instanceof Y.Doc ? doc : doc.y);

/** O documento da cena é rico (formato 2)? */
export function cenaRica(doc: Documento | Y.Doc): boolean {
  return formatoDoY(yDe(doc)) === FORMATO_RICO;
}

/** O item diz que a cena é rica (o `_formato: 2`)? */
export function itemRico(m: Y.Map<unknown>): boolean {
  return m.get(FORMATO_DO_ITEM) === FORMATO_RICO;
}

/** O texto da cena, em Markdown: o `rico` convertido na cena rica, o `Y.Text` na de antes. */
export function textoDe(doc: Documento | Y.Doc): string {
  const y = yDe(doc);
  return formatoDoY(y) === FORMATO_RICO ? ricoParaMarkdown(lerRico(y)) : y.getText('texto').toString();
}

/** As palavras da cena: na rica, as do texto visível (`textoPlano`, sem os símbolos); na de antes, as do Markdown, como sempre. */
export function palavrasDe(doc: Documento | Y.Doc): number {
  const y = yDe(doc);
  return contarPalavras(formatoDoY(y) === FORMATO_RICO ? textoPlano(lerRico(y)) : y.getText('texto').toString());
}

/** As palavras de um texto em Markdown, pela regra do formato (`rico`: o texto visível dele). */
export function palavrasDoTexto(texto: string, rico: boolean): number {
  return contarPalavras(rico ? textoPlano(markdownParaRico(bemFormado(texto))) : texto);
}

/** O Markdown como a cena desse formato o devolve (a rica normaliza: `***` vira `---`, por exemplo); é sobre ele a `_t`. */
export function textoNormalizado(texto: string, rico: boolean): string {
  const limpo = bemFormado(texto);
  return rico ? ricoParaMarkdown(markdownParaRico(limpo)) : limpo;
}

/**
 * Começa a cena rica num documento novo (vazio): o `markdown` no `rico`, `meta.formato = 2` (mesmo sem texto: o documento
 * nasce rico) e, no `Y.Text`, o `aviso` para o app antigo, com a marca dele em `meta.aviso` (a W2 vê se alguém escreveu em
 * volta). Devolve o Markdown que ficou (o normalizado: é sobre ele a `_t`).
 */
export function iniciarCenaRica(doc: Documento, markdown: string, aviso: string): string {
  const y = doc.y;
  const avisoLimpo = bemFormado(aviso);
  doc.mudar(() => {
    gravarRico(y, markdownParaRico(bemFormado(markdown)));
    const t = y.getText('texto');
    if (avisoLimpo && t.length === 0) {
      t.insert(0, avisoLimpo);
      y.getMap('meta').set('aviso', marcaDoTexto(avisoLimpo));
      // W2: o texto do aviso, para tirar dele o que um app antigo escreveu em volta
      y.getMap('meta').set('avisoTexto', avisoLimpo);
    }
  });
  return textoDe(doc);
}

/**
 * O que um app antigo escreveu no `Y.Text` de uma cena rica, em volta do aviso (W2, §16.3): `null` se o `Y.Text` ainda é o
 * aviso (ou está vazio sem aviso nenhum); senão, o texto sem o aviso (pode dar `''`, quando só apagaram um pedaço dele).
 */
export function escritoEmVoltaDoAviso(y: Y.Doc): string | null {
  if (formatoDoY(y) !== FORMATO_RICO) return null;
  const t = y.getText('texto').toString();
  const meta = y.getMap('meta');
  const marca = meta.get('aviso');
  if (typeof marca === 'string' ? marcaDoTexto(t) === marca : t === '') return null;
  const aviso = meta.get('avisoTexto');
  const sem = typeof aviso === 'string' && aviso !== '' && t.includes(aviso) ? t.replace(aviso, '') : t;
  return sem.trim();
}

/**
 * Devolve o `Y.Text` da cena rica ao aviso (depois de guardar o que o app antigo escreveu). `reserva`: o aviso de agora, para a
 * cena rica sem o `meta.avisoTexto` (as de antes da W2). Chamar dentro de `doc.mudar`.
 */
export function reporAviso(y: Y.Doc, reserva?: string): void {
  const t = y.getText('texto');
  const meta = y.getMap('meta');
  const aviso = meta.get('avisoTexto');
  const texto = typeof aviso === 'string' ? aviso : (reserva ?? '').trim();
  if (typeof aviso !== 'string' && texto) meta.set('avisoTexto', texto);
  if (t.toString() === texto) return;
  if (t.length > 0) t.delete(0, t.length);
  if (texto) t.insert(0, texto);
  meta.set('aviso', marcaDoTexto(texto));
}

// ---------- a conversão das cenas de antes (W2, 18/12/2026; `docs/writer/PLANO.md` §16.3) ----------
// A cena de formato 1 vira rica num documento NOVO. O item guarda, num valor só (`_rico`, gravado de uma vez: dois aparelhos
// que convertem juntos nunca misturam os campos de um com os do outro), o documento novo e o de antes, a marca do texto de
// antes e do de depois e o `vetor` (o vetor de estado do Yjs que a conversão viu no documento de antes: quem escreveu nele
// sem internet sabe se tem algo além). E cada conversão deixa a sua tentativa (`_conv.<doc novo>`, uma chave por documento,
// sem conflito), com o vetor do documento novo logo depois de convertido: a que perdeu (dois aparelhos ao mesmo tempo) é
// achada e resolvida por quem a tem no aparelho.

/** A conversão que vale, no item da cena (um valor só). */
export const CONVERSAO_DO_ITEM = '_rico';
/** O começo da chave de cada tentativa de conversão (`_conv.<doc novo>`). */
export const TENTATIVA_DO_ITEM = '_conv.';

export interface ConversaoDaCena {
  /** O documento novo (rico) desta conversão. */
  readonly doc: string;
  /** O documento de antes (formato 1). */
  readonly de: string;
  /** A marca do texto de antes, como a conversão o viu. */
  readonly t: string;
  /** O vetor de estado do documento de antes, como a conversão o viu (base64url). */
  readonly vetor: string;
  /** A marca do texto do documento novo logo depois da conversão (o Markdown normalizado). */
  readonly tNovo: string;
  readonly em: number;
  /** O documento de antes já saiu da nuvem (30 dias depois). */
  readonly limpo?: boolean;
}

export interface TentativaDeConversao {
  readonly doc: string;
  /** O vetor de estado do documento novo logo depois de convertido (base64url). */
  readonly vetor: string;
  /** A marca do texto do documento novo logo depois de convertido (duas tentativas que partiram do mesmo texto têm a mesma). */
  readonly tNovo?: string;
  readonly em: number;
}

const ehTexto = (v: unknown): v is string => typeof v === 'string';

/** A conversão que vale da cena; `null` se ela nunca foi convertida (ou o valor veio estragado). */
export function lerConversao(m: Y.Map<unknown>): ConversaoDaCena | null {
  const v = m.get(CONVERSAO_DO_ITEM);
  if (typeof v !== 'object' || v === null || Array.isArray(v)) return null;
  const c = v as Record<string, unknown>;
  if (!ehTexto(c['doc']) || !ehDocDeCena(c['doc']) || !ehTexto(c['de']) || !ehDocDeCena(c['de']) || !ehTexto(c['t']) || !ehTexto(c['vetor']) || !ehTexto(c['tNovo'])) return null;
  const em = typeof c['em'] === 'number' && Number.isFinite(c['em']) ? c['em'] : 0;
  return { doc: c['doc'], de: c['de'], t: c['t'], vetor: c['vetor'], tNovo: c['tNovo'], em, ...(c['limpo'] === true ? { limpo: true } : {}) };
}

/** As tentativas de conversão da cena (a que vale e as que perderam). */
export function tentativasDe(m: Y.Map<unknown>): TentativaDeConversao[] {
  const saida: TentativaDeConversao[] = [];
  for (const [k, v] of m.entries()) {
    if (!k.startsWith(TENTATIVA_DO_ITEM)) continue;
    const doc = k.slice(TENTATIVA_DO_ITEM.length);
    if (!ehDocDeCena(doc) || typeof v !== 'object' || v === null) continue;
    const r = v as Record<string, unknown>;
    if (!ehTexto(r['vetor'])) continue;
    saida.push({ doc, vetor: r['vetor'], ...(ehTexto(r['tNovo']) ? { tNovo: r['tNovo'] } : {}), em: typeof r['em'] === 'number' ? r['em'] : 0 });
  }
  return saida;
}

/** O vetor de estado do Yjs de um documento (o que este aparelho tem dele), em base64url. */
export function vetorDe(y: Y.Doc): string {
  return paraBase64url(Y.encodeStateVector(y));
}

/**
 * O documento comparado com um vetor de estado: `alem` = tem algo que o vetor não tinha (alguém escreveu depois); `falta` = o
 * vetor tinha algo que este documento ainda não tem (este aparelho está atrasado). O vetor estragado conta como vazio.
 */
export function compararComVetor(y: Y.Doc, vetor: string): { readonly alem: boolean; readonly falta: boolean } {
  let deles: Map<number, number>;
  try {
    deles = Y.decodeStateVector(doBase64url(vetor) ?? new Uint8Array());
  } catch {
    deles = new Map();
  }
  const meu = Y.decodeStateVector(Y.encodeStateVector(y));
  const alem = [...meu].some(([c, n]) => n > (deles.get(c) ?? 0));
  const falta = [...deles].some(([c, n]) => n > (meu.get(c) ?? 0));
  return { alem, falta };
}

/** O id de um documento novo de cena no mesmo lugar do `antigo` (o mesmo capítulo; solta; ou o UUID da história só do dono). */
export function docNovoDaCenaComo(antigo: string, sorteado: string): string {
  const k = DOC_CAP_OU_CENA.exec(antigo);
  if (k) return docDeCenaNoCapitulo(k[1]!, sorteado);
  if (DOC_PLAN_OU_SOLTA.test(antigo)) return docDeCenaSolta(sorteado);
  return sorteado;
}

/**
 * Leva o texto de uma cena ao documento novo dela (mover de capítulo, compartilhar): a rica vai rica (o `rico`, o aviso e a
 * marca dele, como estão); a de antes, pelo `mudarTexto`. O documento `para` é novo (vazio).
 */
export function levarTexto(de: Y.Doc, para: Documento): void {
  if (formatoDoY(de) !== FORMATO_RICO) {
    const texto = de.getText('texto').toString();
    if (texto) mudarTexto(para, texto);
    return;
  }
  const y = para.y;
  const aviso = de.getText('texto').toString();
  const marca = de.getMap('meta').get('aviso');
  const avisoTexto = de.getMap('meta').get('avisoTexto');
  para.mudar(() => {
    gravarRico(y, lerRico(de));
    const t = y.getText('texto');
    if (aviso && t.length === 0) t.insert(0, aviso);
    if (typeof marca === 'string') y.getMap('meta').set('aviso', marca);
    if (typeof avisoTexto === 'string') y.getMap('meta').set('avisoTexto', avisoTexto);
  });
}

/** Um `Y.Doc` de passagem com os pedaços de um estado guardado (o armazém, uma versão); `null` se não dá para ler. Destruir depois. */
export function yDoEstado(pedacos: readonly Uint8Array[]): Y.Doc | null {
  const y = new Y.Doc();
  try {
    for (const p of pedacos) Y.applyUpdate(y, p);
    return y;
  } catch {
    y.destroy();
    return null;
  }
}

/**
 * Troca o texto pelo `novo` mudando só o pedaço do meio que difere (o começo e o fim iguais ficam: o que outra aba ou
 * outro aparelho escreveu ali ao mesmo tempo não se perde). O meio emoji solto vira U+FFFD (como no v1). Na cena rica, o
 * Markdown vira o documento rico, e só os blocos que mudaram mudam (o `prosemirrorToYXmlFragment`, como no Notas).
 */
export function mudarTexto(doc: Documento, bruto: string): void {
  const novo = bemFormado(bruto);
  if (cenaRica(doc)) {
    if (textoDe(doc) === novo) return;
    doc.mudar(() => gravarRico(doc.y, markdownParaRico(novo)));
    return;
  }
  const t = doc.y.getText('texto');
  const velho = t.toString();
  if (velho === novo) return;
  const max = Math.min(velho.length, novo.length);
  let i = 0;
  while (i < max && velho.charCodeAt(i) === novo.charCodeAt(i)) i++;
  // não cortar no meio de um emoji (as duas metades de um par ficam juntas)
  if (i > 0 && i < max && /[\uD800-\uDBFF]/.test(velho[i - 1]!)) i--;
  let j = 0;
  while (j < max - i && velho.charCodeAt(velho.length - 1 - j) === novo.charCodeAt(novo.length - 1 - j)) j++;
  if (j > 0 && /[\uDC00-\uDFFF]/.test(velho[velho.length - j]!)) j--;
  doc.mudar(() => {
    if (velho.length - i - j > 0) t.delete(i, velho.length - i - j);
    if (novo.length - i - j > 0) t.insert(i, novo.slice(i, novo.length - j));
  });
}

/**
 * O estado de um documento de cena só com este texto (uma versão guardada só no aparelho). `rico`: o estado da cena rica
 * (o Markdown no `rico`, sem o aviso: a versão não sai do aparelho). O `textoDoEstado` lê os dois.
 */
export function estadoDeTexto(texto: string, rico = false): Uint8Array {
  const y = new Y.Doc();
  if (rico) y.transact(() => gravarRico(y, markdownParaRico(bemFormado(texto))));
  else y.getText('texto').insert(0, bemFormado(texto));
  const estado = Y.encodeStateAsUpdate(y);
  y.destroy();
  return estado;
}

/** O texto (em Markdown, nos dois formatos) que um estado guardado tem (os pedaços do armazém, uma versão); `null` se não dá para ler. */
export function textoDoEstado(pedacos: readonly Uint8Array[]): string | null {
  const y = yDoEstado(pedacos);
  if (!y) return null;
  try {
    return textoDe(y);
  } catch {
    return null;
  } finally {
    y.destroy();
  }
}

/** A marca de um texto (16 bytes do SHA-256, em hex): a `_t` da cena. */
export function marcaDoTexto(texto: string): string {
  return [...sha256(new TextEncoder().encode(bemFormado(texto))).slice(0, 16)].map((b) => b.toString(16).padStart(2, '0')).join('');
}
