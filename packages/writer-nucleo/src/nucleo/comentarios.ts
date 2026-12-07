// SPDX-License-Identifier: MPL-2.0

/**
 * COMENTÁRIOS, SUGESTÕES ANCORADAS (`Y.RelativePosition`) E CONVERSA DOS AUTORES (X9-2; `docs/writer/PLANO.md` §15.4, §15.5).
 */
import { doBase64url, paraBase64url } from '@ekfrase/identidade';
import { Y } from '@ekfrase/sincronia';

export const MAX_TRECHO = 2000;
export const MAX_TEXTO_COMENTARIO = 10_000;
export const MAX_SUGESTAO = 10_000;
export const MAX_TEXTO_MENSAGEM = 10_000;

export type TipoComentario = 'comentario' | 'sugestao';
export type EstadoComentario = 'aberto' | 'resolvido' | 'aceita' | 'recusada';

export interface RespostaComentario {
  readonly id: string;
  readonly autor: string;
  readonly texto: string;
  readonly criado_em: number;
}

export interface FioDeComentario {
  readonly id: string;
  readonly cena: string;
  readonly tipo: TipoComentario;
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
  readonly autor: string;
  readonly texto: string;
  readonly criado_em: number;
}

/** Cria âncoras `Y.RelativePosition` em base64url no `Y.Text('texto')` da cena para `[de, ate]`. */
export function ancorarTrecho(yCena: Y.Doc, de: number, ate: number): { readonly de: string; readonly ate: string; readonly trecho: string } {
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

const str = (v: unknown, padrao = ''): string => (typeof v === 'string' ? v : padrao);
const num = (v: unknown, padrao = 0): number => (typeof v === 'number' && Number.isFinite(v) ? v : padrao);

export function lerFio(id: string, cena: string, m: Y.Map<unknown>): FioDeComentario {
  const tipo = m.get('tipo') === 'sugestao' ? 'sugestao' : 'comentario';
  const est = m.get('estado');
  const estado: EstadoComentario = est === 'resolvido' || est === 'aceita' || est === 'recusada' ? est : 'aberto';
  const sug = m.get('sugestao');
  const resps: RespostaComentario[] = [];
  const mapResps = m.get('respostas');
  if (mapResps instanceof Y.Map) {
    for (const [rid, rm] of mapResps.entries()) {
      if (!(rm instanceof Y.Map) || rm.get('apagado') === true) continue;
      resps.push({
        id: rid,
        autor: str(rm.get('autor')),
        texto: str(rm.get('texto')),
        criado_em: num(rm.get('criado_em')),
      });
    }
  }
  resps.sort((a, b) => a.criado_em - b.criado_em || (a.id < b.id ? -1 : 1));
  const resPor = m.get('resolvido_por');
  const resEm = m.get('resolvido_em');
  return {
    id,
    cena,
    tipo,
    autor: str(m.get('autor')),
    criado_em: num(m.get('criado_em')),
    de: str(m.get('de')),
    ate: str(m.get('ate')),
    trecho: str(m.get('trecho')),
    texto: str(m.get('texto')),
    sugestao: typeof sug === 'string' ? sug : null,
    estado,
    resolvido_por: typeof resPor === 'string' ? resPor : null,
    resolvido_em: typeof resEm === 'number' && Number.isFinite(resEm) ? resEm : null,
    respostas: resps,
  };
}

export function lerFios(docCom: Y.Doc, cena: string): FioDeComentario[] {
  const saida: FioDeComentario[] = [];
  for (const [id, m] of docCom.getMap<Y.Map<unknown>>('fios').entries()) {
    if (!(m instanceof Y.Map) || m.get('apagado') === true) continue;
    saida.push(lerFio(id, cena, m));
  }
  return saida.sort((a, b) => a.criado_em - b.criado_em || (a.id < b.id ? -1 : 1));
}

export function lerMensagens(docConv: Y.Doc): MensagemDaConversa[] {
  const saida: MensagemDaConversa[] = [];
  for (const [id, m] of docConv.getMap<Y.Map<unknown>>('mensagens').entries()) {
    if (!(m instanceof Y.Map) || m.get('apagado') === true) continue;
    saida.push({
      id,
      autor: str(m.get('autor')),
      texto: str(m.get('texto')),
      criado_em: num(m.get('criado_em')),
    });
  }
  return saida.sort((a, b) => a.criado_em - b.criado_em || (a.id < b.id ? -1 : 1));
}
