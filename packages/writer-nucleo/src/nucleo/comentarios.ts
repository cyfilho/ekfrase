// SPDX-License-Identifier: MPL-2.0

/**
 * COMENTÁRIOS, SUGESTÕES ANCORADAS (`Y.RelativePosition`) E CONVERSA DOS AUTORES (X9-2; `docs/writer/PLANO.md` §15.4, §15.5).
 */
import { assinar, conferirAssinatura, conferirCertificado, doBase64url, paraBase64url, type Identidade } from '@ekfrase/identidade';
import { acharTrechoPerto, gravarRico, intervaloNoDoc, lerRico, limparMarkdown, posicaoAbsoluta, posicaoRelativa, recolocarDoMarkdown, textoEntre, trocarTrecho } from '@ekfrase/rico';
import { Y, type Papel } from '@ekfrase/sincronia';
import { cenaRica } from './itens.ts';

export const MAX_TRECHO = 2000;
export const MAX_TEXTO_COMENTARIO = 10_000;
export const MAX_SUGESTAO = 10_000;
export const MAX_TEXTO_MENSAGEM = 10_000;

export type TipoComentario = 'comentario' | 'sugestao';
export type EstadoComentario = 'aberto' | 'resolvido' | 'aceita' | 'recusada';

export interface RespostaComentario {
  readonly id: string;
  /** Quem escreveu, conferido pelo selo (RA-2/M1); `''` quando não confere. */
  readonly autor: string;
  readonly texto: string;
  readonly criado_em: number;
  /** O selo bate com o autor e o texto? Se não, a tela mostra "não confere" e o `autor` vem vazio. */
  readonly confere: boolean;
  /** Escrita por outro comentador ou leitor e lida por um deles: a tela mostra "Comentador", sem o nome (DEC-P097). */
  readonly comentador?: true;
}

export interface FioDeComentario {
  readonly id: string;
  readonly cena: string;
  readonly tipo: TipoComentario;
  /** Quem abriu, conferido pelo selo (RA-2/M1); `''` quando não confere. */
  readonly autor: string;
  readonly criado_em: number;
  readonly de: string;
  readonly ate: string;
  readonly trecho: string;
  readonly texto: string;
  readonly sugestao: string | null;
  readonly estado: EstadoComentario;
  readonly resolvido_por: string | null;
  readonly resolvido_em: number | null;
  readonly respostas: readonly RespostaComentario[];
  /** O selo bate com o autor e o conteúdo? Se não, a tela mostra "não confere" e o `autor` vem vazio. */
  readonly confere: boolean;
  /** Aberto por outro comentador ou leitor e lido por um deles: a tela mostra "Comentador", sem o nome (DEC-P097). */
  readonly comentador?: true;
}

export interface PosicaoAncorada {
  readonly de: number;
  readonly ate: number;
  readonly textoAtual: string;
  readonly igual: boolean;
  readonly apagado: boolean;
}

export type ResultadoAceitarSugestao =
  | { readonly ok: true; readonly fio: FioDeComentario }
  | {
      readonly ok: false;
      readonly motivo: 'mudou' | 'apagado';
      readonly original: string;
      readonly atual: string;
      readonly sugerido: string;
      readonly de: number;
      readonly ate: number;
    };

export interface MensagemDaConversa {
  readonly id: string;
  /** Quem escreveu, conferido pelo selo (RA-2/M1); `''` quando não confere. */
  readonly autor: string;
  readonly texto: string;
  readonly criado_em: number;
  readonly confere: boolean;
  /** Escrita por outro comentador e lida por um deles: a tela mostra "Comentador", sem o nome (DEC-P097). */
  readonly comentador?: true;
}

/** Marca, no fio e em cada resposta, quem não pode ter o nome mostrado a quem lê (`esconde`: o endereço → sim ou não). */
export function marcarComentadores(f: FioDeComentario, esconde: (pessoa: string) => boolean): FioDeComentario {
  return {
    ...f,
    ...(esconde(f.autor) ? { comentador: true as const } : {}),
    respostas: f.respostas.map((r) => (esconde(r.autor) ? { ...r, comentador: true as const } : r)),
  };
}

// ---------- os selos (RA-2/M1) ----------
//
// Quem pode escrever no documento de comentários (o comentador, por exemplo) muda qualquer campo dele: um app mexido
// poria um comentário "do dono", trocaria o texto de outro, apagaria ou marcaria uma sugestão como aceita. Por isso cada
// comentário, resposta e mensagem leva o SELO do aparelho de quem escreveu (o certificado do aparelho e a assinatura dele
// sobre o conteúdo), e cada mudança de estado e cada lápide leva o selo de quem mudou. Ao ler, o que não confere não conta:
// o autor vem vazio (`confere: false`), o estado volta a `aberto` e a lápide é ignorada. O selo vai junto quando a cena
// muda de capítulo e os comentários são copiados por outra pessoa (por isso uma assinatura, e não o `clientID` de quem
// gravou). Formato: `docs/protocolo/membros/README.md` §6.6.

/** O contexto da assinatura do selo (`identidade` §2). */
export const CONTEXTO_SELO = 'writer-comentario';

/** O selo: o certificado do aparelho que assinou e a assinatura dele (64 bytes em base64url). */
export interface Selo {
  readonly certificado: unknown;
  readonly assinatura: string;
}

/** Quem assina: a identidade deste aparelho e o certificado dele. */
export interface QuemSela {
  readonly identidade: Identidade;
  readonly certificado: unknown;
}

/** O que se assina: uma lista de textos, números e `null`, em JSON (o texto do comentário pode ter quebra de linha). */
export type CorpoDoSelo = readonly (string | number | null)[];

const corpoDoFio = (cena: string, id: string, f: { tipo: string; autor: string; criado_em: number; trecho: string; texto: string; sugestao: string | null }): CorpoDoSelo => [
  'fio',
  cena,
  id,
  f.tipo,
  f.autor,
  f.criado_em,
  f.trecho,
  f.texto,
  f.sugestao,
];
const corpoDaResposta = (cena: string, fio: string, id: string, r: { autor: string; texto: string; criado_em: number }): CorpoDoSelo => [
  'resposta',
  cena,
  fio,
  id,
  r.autor,
  r.texto,
  r.criado_em,
];
const corpoDoEstado = (cena: string, fio: string, e: { estado: string; resolvido_por: string | null; resolvido_em: number | null }): CorpoDoSelo => [
  'estado',
  cena,
  fio,
  e.estado,
  e.resolvido_por,
  e.resolvido_em,
];
const corpoDaMensagem = (conversa: string, id: string, m: { autor: string; texto: string; criado_em: number }): CorpoDoSelo => [
  'mensagem',
  conversa,
  id,
  m.autor,
  m.texto,
  m.criado_em,
];
/** A lápide: `onde` é a cena (ou a conversa); `ids`, o fio (e a resposta) ou a mensagem. */
const corpoDaLapide = (onde: string, ...ids: string[]): CorpoDoSelo => ['apagado', onde, ...ids];

const bytesDoCorpo = (c: CorpoDoSelo): Uint8Array => new TextEncoder().encode(JSON.stringify(c));

export function selar(q: QuemSela, corpo: CorpoDoSelo): Selo {
  return { certificado: q.certificado, assinatura: paraBase64url(assinar(q.identidade, CONTEXTO_SELO, bytesDoCorpo(corpo))) };
}

// Conferir custa três assinaturas (as duas do certificado e a do selo): o resultado fica guardado, porque a gaveta lê
// a lista inteira a cada mudança.
const CONFERIDOS_MAXIMO = 4096;
const certificadosConferidos = new Map<string, { pessoa: string; assinar: Uint8Array } | null>();
const selosConferidos = new Map<string, string | null>();
const guardar = <T>(m: Map<string, T>, k: string, v: T): T => {
  if (m.size >= CONFERIDOS_MAXIMO) m.clear();
  m.set(k, v);
  return v;
};

function conferirCert(cert: unknown): { pessoa: string; assinar: Uint8Array } | null {
  let k: string;
  try {
    k = JSON.stringify(cert);
  } catch {
    return null;
  }
  if (typeof k !== 'string') return null;
  const ja = certificadosConferidos.get(k);
  if (ja !== undefined) return ja;
  const c = conferirCertificado(cert);
  return guardar(certificadosConferidos, k, c.ok ? { pessoa: c.pessoa, assinar: c.publicas.assinar } : null);
}

/** A pessoa (endereço) cujo aparelho assinou `corpo` com este selo; `null` se não confere. */
export function quemSelou(selo: unknown, corpo: CorpoDoSelo): string | null {
  if (typeof selo !== 'object' || selo === null || Array.isArray(selo)) return null;
  const s = selo as Record<string, unknown>;
  const assinatura = s['assinatura'];
  if (typeof assinatura !== 'string') return null;
  const c = conferirCert(s['certificado']);
  if (!c) return null;
  const k = `${c.pessoa}\u0000${assinatura}\u0000${JSON.stringify(corpo)}`;
  const ja = selosConferidos.get(k);
  if (ja !== undefined) return ja;
  const a = doBase64url(assinatura);
  const ok = a !== null && a.length === 64 && conferirAssinatura(c.assinar, CONTEXTO_SELO, bytesDoCorpo(corpo), a);
  return guardar(selosConferidos, k, ok ? c.pessoa : null);
}

/** O que a leitura precisa saber da história para conferir quem pode mudar o estado e apagar. */
export interface ConferenciaDosComentarios {
  /** O papel de `pessoa` no documento de comentários (ou de conversa); `null` = não é membro hoje. */
  papelNoDoc(pessoa: string): Papel | null;
  /** `pessoa` escreve no texto desta cena (resolve, recusa e aceita qualquer fio)? */
  escreveNaCena(pessoa: string): boolean;
}

const apagaTudo = (p: Papel | null): boolean => p === 'dono' || p === 'admin';

/** Os campos de um fio novo, já com o selo (o `comentar` grava estes). */
export function camposDoFioNovo(
  q: QuemSela,
  cena: string,
  id: string,
  f: { tipo: TipoComentario; autor: string; criado_em: number; de: string; ate: string; trecho: string; texto: string; sugestao: string | null },
): Record<string, unknown> {
  return {
    tipo: f.tipo,
    autor: f.autor,
    criado_em: f.criado_em,
    de: f.de,
    ate: f.ate,
    trecho: f.trecho,
    texto: f.texto,
    sugestao: f.sugestao,
    selo: selar(q, corpoDoFio(cena, id, f)),
    estado: 'aberto',
    resolvido_por: null,
    resolvido_em: null,
    apagado: false,
  };
}

/** Os campos de uma resposta nova, já com o selo. */
export function camposDaRespostaNova(q: QuemSela, cena: string, fio: string, id: string, r: { autor: string; texto: string; criado_em: number }): Record<string, unknown> {
  return { autor: r.autor, texto: r.texto, criado_em: r.criado_em, apagado: false, selo: selar(q, corpoDaResposta(cena, fio, id, r)) };
}

/** Os campos de uma mudança de estado do fio, já com o selo de quem mudou. */
export function camposDoEstado(
  q: QuemSela,
  cena: string,
  fio: string,
  e: { estado: EstadoComentario; resolvido_por: string | null; resolvido_em: number | null },
): Record<string, unknown> {
  return { estado: e.estado, resolvido_por: e.resolvido_por, resolvido_em: e.resolvido_em, selo_estado: selar(q, corpoDoEstado(cena, fio, e)) };
}

/** Os campos de uma mensagem nova da conversa, já com o selo. */
export function camposDaMensagemNova(q: QuemSela, conversa: string, id: string, m: { autor: string; texto: string; criado_em: number }): Record<string, unknown> {
  return { autor: m.autor, texto: m.texto, criado_em: m.criado_em, apagado: false, selo: selar(q, corpoDaMensagem(conversa, id, m)) };
}

/** Os campos da lápide (`apagado: true`), com o selo de quem apagou. `onde` é a cena (ou a conversa). */
export function camposDaLapide(q: QuemSela, onde: string, ...ids: string[]): Record<string, unknown> {
  return { apagado: true, selo_apagado: selar(q, corpoDaLapide(onde, ...ids)) };
}

/** Grava `campos` no `Y.Map` (dentro da transação de quem chama). */
export function gravarCampos(m: Y.Map<unknown>, campos: Record<string, unknown>): void {
  for (const [k, v] of Object.entries(campos)) m.set(k, v);
}

/**
 * Cria âncoras `Y.RelativePosition` em base64url para `[de, ate]`: na cena de antes, no `Y.Text('texto')` (posições do
 * Markdown); na cena rica (W1, `docs/writer/PLANO.md` §16.4), no `Y.XmlFragment` `rico` (posições do ProseMirror, as do
 * `lerRico`), com o `trecho` no texto visível, os blocos separados por quebra de linha.
 */
export function ancorarTrecho(yCena: Y.Doc, de: number, ate: number): { readonly de: string; readonly ate: string; readonly trecho: string } {
  if (cenaRica(yCena)) {
    const doc = lerRico(yCena);
    const [a, b] = intervaloNoDoc(doc, de, ate);
    return {
      de: paraBase64url(Y.encodeRelativePosition(posicaoRelativa(yCena, a))),
      ate: paraBase64url(Y.encodeRelativePosition(posicaoRelativa(yCena, b))),
      trecho: textoEntre(doc, a, b).slice(0, MAX_TRECHO),
    };
  }
  const ytexto = yCena.getText('texto');
  const tam = ytexto.length;
  const a = Math.max(0, Math.min(tam, Math.floor(Math.min(de, ate))));
  const b = Math.max(a, Math.min(tam, Math.floor(Math.max(de, ate))));
  const relA = Y.createRelativePositionFromTypeIndex(ytexto, a);
  const relB = Y.createRelativePositionFromTypeIndex(ytexto, b);
  return {
    de: paraBase64url(Y.encodeRelativePosition(relA)),
    ate: paraBase64url(Y.encodeRelativePosition(relB)),
    trecho: ytexto.toString().slice(a, b).slice(0, MAX_TRECHO),
  };
}

/** Resolve um fio ancorado no estado atual do `Y.Doc` da cena; `null` se a âncora for inválida. */
export function resolverAncora(yCena: Y.Doc, fio: Pick<FioDeComentario, 'de' | 'ate' | 'trecho'>): PosicaoAncorada | null {
  try {
    const bDe = doBase64url(fio.de);
    const bAte = doBase64url(fio.ate);
    if (!bDe || !bAte) return null;
    const relDe = Y.decodeRelativePosition(bDe);
    const relAte = Y.decodeRelativePosition(bAte);
    if (cenaRica(yCena)) {
      const pa = posicaoAbsoluta(yCena, relDe);
      const pb = posicaoAbsoluta(yCena, relAte);
      const doc = lerRico(yCena);
      const perdida = pa === null || pb === null;
      let [de, ate] = perdida ? [0, 0] : intervaloNoDoc(doc, pa, pb);
      // W4: o Enter ou o Backspace na folha rica levaram o trecho a um texto novo (o `y-prosemirror` reescreve a parte que
      // muda de bloco): a âncora fechou num ponto ou sumiu; o trecho é procurado ali perto (`acharTrechoPerto`)
      if (fio.trecho && (perdida || de === ate)) {
        const onde = perdida ? null : de;
        const achado = acharTrechoPerto(doc, onde, fio.trecho) ?? acharTrechoPerto(doc, onde, limparMarkdown(fio.trecho));
        if (achado) [de, ate] = achado;
        else if (perdida) return null;
      } else if (perdida) return null;
      const textoAtual = textoEntre(doc, de, ate);
      const apagado = fio.trecho.length > 0 && de === ate;
      // W2: o fio que veio de uma cena de antes guarda o trecho em Markdown (o selo o assina como está): vale o texto visível dele
      const igual = !apagado && (textoAtual === fio.trecho || textoAtual === limparMarkdown(fio.trecho));
      return { de, ate, textoAtual, igual, apagado };
    }
    const absDe = Y.createAbsolutePositionFromRelativePosition(relDe, yCena);
    const absAte = Y.createAbsolutePositionFromRelativePosition(relAte, yCena);
    if (!absDe || !absAte) return null;
    const de = Math.min(absDe.index, absAte.index);
    const ate = Math.max(absDe.index, absAte.index);
    const textoAtual = yCena.getText('texto').toString().slice(de, ate);
    const apagado = fio.trecho.length > 0 && de === ate;
    const igual = !apagado && textoAtual === fio.trecho;
    return { de, ate, textoAtual, igual, apagado };
  } catch {
    return null;
  }
}

/**
 * A âncora de um fio levada de um documento da cena (`yAntigo`) a outro (`yNovo`): mover de capítulo, compartilhar, a
 * reconciliação e a conversão (W2, §16.3). No mesmo formato, as mesmas posições (o texto é o mesmo). Do Markdown ao rico, a
 * posição passa pela linha e pelas letras visíveis (`recolocarDoMarkdown`); o trecho que não se acha no texto rico fica
 * recolhido no começo (o fio mostra "Trecho apagado ou alterado", com a citação de antes). `null`: a âncora de antes não vale.
 */
export function recolocarFio(yAntigo: Y.Doc, yNovo: Y.Doc, fio: Pick<FioDeComentario, 'de' | 'ate' | 'trecho'>): { readonly de: string; readonly ate: string } | null {
  const pos = resolverAncora(yAntigo, fio);
  if (!pos) return null;
  if (!cenaRica(yAntigo) && cenaRica(yNovo)) {
    const p = recolocarDoMarkdown(yAntigo.getText('texto').toString(), pos.de, pos.ate, lerRico(yNovo));
    const a = ancorarTrecho(yNovo, p ? p.de : 0, p ? p.ate : 0);
    return { de: a.de, ate: a.ate };
  }
  const a = ancorarTrecho(yNovo, pos.de, pos.ate);
  return { de: a.de, ate: a.ate };
}

/**
 * Troca o trecho `[de, ate]` (as posições do `resolverAncora`) por `texto`, nos dois formatos (aceitar uma sugestão). Na cena
 * rica, o texto novo leva as marcas do trecho e cada quebra de linha começa um parágrafo (`trocarTrecho`). Chamar dentro do
 * `mudar` de quem chama.
 */
export function trocarNaCena(yCena: Y.Doc, de: number, ate: number, texto: string): void {
  if (cenaRica(yCena)) {
    gravarRico(yCena, trocarTrecho(lerRico(yCena), de, ate, texto));
    return;
  }
  const t = yCena.getText('texto');
  if (ate > de) t.delete(de, ate - de);
  if (texto.length > 0) t.insert(de, texto);
}

const str = (v: unknown, padrao = ''): string => (typeof v === 'string' ? v : padrao);
const num = (v: unknown, padrao = 0): number => (typeof v === 'number' && Number.isFinite(v) ? v : padrao);

/** A lápide vale? Quem apagou é o autor (conferido), o dono ou um administrador. */
function lapideVale(m: Y.Map<unknown>, autor: string, conf: ConferenciaDosComentarios, corpo: CorpoDoSelo): boolean {
  if (m.get('apagado') !== true) return false;
  const quem = quemSelou(m.get('selo_apagado'), corpo);
  return quem !== null && ((autor !== '' && quem === autor) || apagaTudo(conf.papelNoDoc(quem)));
}

/** A resposta (sem olhar a lápide). */
function lerResposta(cena: string, fio: string, id: string, rm: Y.Map<unknown>): RespostaComentario {
  const r = { autor: str(rm.get('autor')), texto: str(rm.get('texto')), criado_em: num(rm.get('criado_em')) };
  const confere = r.autor !== '' && quemSelou(rm.get('selo'), corpoDaResposta(cena, fio, id, r)) === r.autor;
  return { id, ...r, autor: confere ? r.autor : '', confere };
}

/**
 * Lê um fio conferindo os selos (RA-2/M1): o autor e o conteúdo pelo selo de quem abriu; o estado pelo selo de quem o
 * mudou (o autor do fio resolve, reabre e recusa; quem escreve na cena, tudo, e só ele aceita). O estado que não confere
 * volta a `aberto`. As respostas apagadas com lápide válida ficam de fora.
 */
export function lerFio(id: string, cena: string, m: Y.Map<unknown>, conf: ConferenciaDosComentarios): FioDeComentario {
  const tipo = m.get('tipo') === 'sugestao' ? 'sugestao' : 'comentario';
  const sug = m.get('sugestao');
  const base = {
    tipo,
    autor: str(m.get('autor')),
    criado_em: num(m.get('criado_em')),
    trecho: str(m.get('trecho')),
    texto: str(m.get('texto')),
    sugestao: typeof sug === 'string' ? sug : null,
  } as const;
  const confere = base.autor !== '' && quemSelou(m.get('selo'), corpoDoFio(cena, id, base)) === base.autor;
  const autor = confere ? base.autor : '';

  const resps: RespostaComentario[] = [];
  const mapResps = m.get('respostas');
  if (mapResps instanceof Y.Map) {
    for (const [rid, rm] of mapResps.entries()) {
      if (!(rm instanceof Y.Map)) continue;
      const r = lerResposta(cena, id, rid, rm);
      if (lapideVale(rm, r.autor, conf, corpoDaLapide(cena, id, rid))) continue;
      resps.push(r);
    }
  }
  resps.sort((a, b) => a.criado_em - b.criado_em || (a.id < b.id ? -1 : 1));

  const est = m.get('estado');
  const resPor = m.get('resolvido_por');
  const resEm = m.get('resolvido_em');
  let estado: EstadoComentario = est === 'resolvido' || est === 'aceita' || est === 'recusada' ? est : 'aberto';
  let resolvido_por = typeof resPor === 'string' ? resPor : null;
  let resolvido_em = typeof resEm === 'number' && Number.isFinite(resEm) ? resEm : null;
  // o `aberto` do começo vem no selo do fio; qualquer outro estado (e o `aberto` de quem reabriu) tem o selo de quem mudou
  const doComeco = estado === 'aberto' && resolvido_por === null && resolvido_em === null;
  if (!doComeco) {
    const quem = quemSelou(m.get('selo_estado'), corpoDoEstado(cena, id, { estado, resolvido_por, resolvido_em }));
    const escreve = quem !== null && conf.escreveNaCena(quem);
    const doAutor = quem !== null && autor !== '' && quem === autor;
    const vale =
      quem !== null &&
      (estado === 'aberto' ? resolvido_por === null : resolvido_por === quem) &&
      (estado === 'aceita' ? escreve && tipo === 'sugestao' : estado === 'recusada' ? (escreve || doAutor) && tipo === 'sugestao' : escreve || doAutor);
    if (!vale) {
      estado = 'aberto';
      resolvido_por = null;
      resolvido_em = null;
    }
  }

  return {
    id,
    cena,
    ...base,
    autor,
    de: str(m.get('de')),
    ate: str(m.get('ate')),
    estado,
    resolvido_por,
    resolvido_em,
    respostas: resps,
    confere,
  };
}

/** O fio está apagado (lápide de quem pode)? */
export function fioApagado(id: string, cena: string, m: Y.Map<unknown>, conf: ConferenciaDosComentarios): boolean {
  if (m.get('apagado') !== true) return false;
  return lapideVale(m, lerFio(id, cena, m, conf).autor, conf, corpoDaLapide(cena, id));
}

export function lerFios(docCom: Y.Doc, cena: string, conf: ConferenciaDosComentarios): FioDeComentario[] {
  const saida: FioDeComentario[] = [];
  for (const [id, m] of docCom.getMap<Y.Map<unknown>>('fios').entries()) {
    if (!(m instanceof Y.Map)) continue;
    const f = lerFio(id, cena, m, conf);
    if (lapideVale(m, f.autor, conf, corpoDaLapide(cena, id))) continue;
    saida.push(f);
  }
  return saida.sort((a, b) => a.criado_em - b.criado_em || (a.id < b.id ? -1 : 1));
}

/** Lê a mensagem conferindo o selo (sem olhar a lápide). */
function lerMensagem(conversa: string, id: string, m: Y.Map<unknown>): MensagemDaConversa {
  const b = { autor: str(m.get('autor')), texto: str(m.get('texto')), criado_em: num(m.get('criado_em')) };
  const confere = b.autor !== '' && quemSelou(m.get('selo'), corpoDaMensagem(conversa, id, b)) === b.autor;
  return { id, ...b, autor: confere ? b.autor : '', confere };
}

/** A mensagem está apagada (lápide do autor, do dono ou de um administrador)? */
export function mensagemApagada(conversa: string, id: string, m: Y.Map<unknown>, conf: Pick<ConferenciaDosComentarios, 'papelNoDoc'>): boolean {
  if (m.get('apagado') !== true) return false;
  return lapideVale(m, lerMensagem(conversa, id, m).autor, { ...conf, escreveNaCena: () => false }, corpoDaLapide(conversa, id));
}

/** `conversa` é o id do documento de conversa (`c.<docHistoria>`), que entra no selo. */
export function lerMensagens(docConv: Y.Doc, conversa: string, conf: Pick<ConferenciaDosComentarios, 'papelNoDoc'>): MensagemDaConversa[] {
  const saida: MensagemDaConversa[] = [];
  for (const [id, m] of docConv.getMap<Y.Map<unknown>>('mensagens').entries()) {
    if (!(m instanceof Y.Map) || mensagemApagada(conversa, id, m, conf)) continue;
    saida.push(lerMensagem(conversa, id, m));
  }
  return saida.sort((a, b) => a.criado_em - b.criado_em || (a.id < b.id ? -1 : 1));
}
