// SPDX-License-Identifier: MPL-2.0

/**
 * A CÓPIA DE UM DOCUMENTO (AP-1; `docs/protocolo/ciclo/` §6): recria o conteúdo num documento novo, escrito por ESTE
 * aparelho. Não se copia o estado do Yjs: ele traz os clientes dos outros aparelhos, que o porteiro do espaço novo
 * recusaria. Serve ao "Manter" depois das 48 h, ao resgate de um trocado e à cópia do coautor.
 *
 * O que não passa: o histórico de versões e as posições relativas do Yjs (as âncoras dos comentários apontam para as
 * letras do documento antigo; quem as usa procura o trecho de novo, `acharTrechoPerto` no `packages/rico`).
 */
import * as Y from 'yjs';
import type { Documento } from './documento.ts';

/** O tipo de uma raiz do Y.Doc. */
export type TipoDeRaiz = 'mapa' | 'lista' | 'texto' | 'xml';

/**
 * O tipo de uma raiz que ninguém abriu ainda (o Yjs não o guarda), pelo conteúdo vivo dela. `null` = nada para copiar.
 * Uma lista cujo primeiro item é um texto XML se lê como `xml`: é o que os editores guardam.
 */
function tipoDaRaiz(r: Y.AbstractType<unknown>): TipoDeRaiz | null {
  if (r instanceof Y.Map) return 'mapa';
  if (r instanceof Y.Array) return 'lista';
  if (r instanceof Y.XmlFragment) return 'xml';
  if (r instanceof Y.Text) return 'texto';
  for (let i = r._start; i; i = i.right) {
    if (i.deleted) continue;
    const c = i.content;
    if (c instanceof Y.ContentString || c instanceof Y.ContentFormat || c instanceof Y.ContentEmbed) return 'texto';
    if (c instanceof Y.ContentType) return c.type instanceof Y.XmlElement || c.type instanceof Y.XmlText || c.type instanceof Y.XmlFragment ? 'xml' : 'lista';
    return 'lista';
  }
  return [...r._map.values()].some((i) => !i.deleted) ? 'mapa' : null;
}

const clonar = (v: unknown): unknown => {
  // nenhum app usa um Y.Doc dentro de outro: perder um calado seria pior do que parar
  if (v instanceof Y.Doc) throw new RangeError('a cópia não leva um documento dentro de outro');
  return v instanceof Y.AbstractType ? v.clone() : v;
};

export interface OpcoesDaCopia {
  /** O tipo das raízes que o app conhece (as outras são reconhecidas pelo conteúdo). */
  readonly raizes?: Readonly<Record<string, TipoDeRaiz>>;
}

/** Copia todo o conteúdo de `origem` para `destino` (vazio) numa transação, e espera ele ficar gravado. */
export async function copiarDocumento(origem: Y.Doc, destino: Documento, o: OpcoesDaCopia = {}): Promise<void> {
  destino.mudar((y) => {
    for (const [nome, raiz] of origem.share) {
      const tipo = o.raizes?.[nome] ?? tipoDaRaiz(raiz as Y.AbstractType<unknown>);
      if (tipo === 'mapa') {
        const para = y.getMap(nome);
        for (const [k, v] of origem.getMap(nome).entries()) para.set(k, clonar(v));
      } else if (tipo === 'lista') {
        const itens = origem.getArray(nome).toArray().map(clonar);
        if (itens.length > 0) y.getArray(nome).insert(0, itens);
      } else if (tipo === 'texto') {
        const delta = origem.getText(nome).toDelta() as Array<{ insert: unknown; attributes?: object }>;
        if (delta.length > 0) y.getText(nome).applyDelta(delta.map((d) => ({ ...d, insert: clonar(d.insert) })));
      } else if (tipo === 'xml') {
        const itens = origem.getXmlFragment(nome).toArray().map(clonar) as Array<Y.XmlElement | Y.XmlText>;
        if (itens.length > 0) y.getXmlFragment(nome).insert(0, itens);
      }
    }
  });
  await destino.descarregar();
}
