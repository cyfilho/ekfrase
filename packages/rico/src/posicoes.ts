// SPDX-License-Identifier: MPL-2.0

/**
 * AS POSIÇÕES NO TEXTO RICO, SEM TELA (W1, 18/12/2026; `docs/writer/PLANO.md` §16.4). Os comentários e as sugestões do
 * Writer ficam presos a um trecho da cena por `Y.RelativePosition` (acompanham o que os outros escrevem antes e depois).
 * Na cena rica, o trecho é dado em posições do ProseMirror (as do documento que o `lerRico` monta, que são as mesmas do
 * editor), e a posição relativa fica no `Y.XmlFragment` `rico`.
 *
 * As contas são as do próprio `y-prosemirror` (`absolutePositionToRelativePosition` e `relativePositionToAbsolutePosition`,
 * as que o cursor dele usa), que só precisam do tamanho de cada nó: aqui ele é medido andando pelo fragmento, sem editor
 * (o tamanho de um nó do ProseMirror: 1 na folha, como a régua; 2 mais o de dentro nos outros; o texto, o comprimento).
 * Assim o núcleo ancora, resolve e troca um trecho fora da tela (nos testes, no núcleo, ao aceitar uma sugestão).
 */
import { Y } from '@ekfrase/sincronia';
import { Fragment, Slice, type Mark } from 'prosemirror-model';
import { Transform } from 'prosemirror-transform';
import { absolutePositionToRelativePosition, relativePositionToAbsolutePosition } from 'y-prosemirror';
import { esquemaDasNotas as s, type No } from './esquema.ts';

/** Até que fundo a medida desce (o mesmo limite do `lerRico`). */
const FUNDO_MAX = 64;

type Mapeamento = Parameters<typeof absolutePositionToRelativePosition>[2];

/** O tamanho de cada elemento do fragmento (o `nodeSize` do ProseMirror), como o `y-prosemirror` o tira do editor. */
function tamanhos(f: Y.XmlFragment): Mapeamento {
  const mapa = new Map<Y.XmlElement, { readonly nodeSize: number }>();
  const medir = (el: Y.XmlElement, fundo: number): number => {
    let n: number;
    if (s.nodes[el.nodeName]?.isLeaf) n = 1;
    else {
      let dentro = 0;
      if (fundo <= FUNDO_MAX) for (const c of el.toArray()) dentro += c instanceof Y.XmlElement ? medir(c, fundo + 1) : c instanceof Y.XmlText ? c.length : 0;
      n = dentro + 2;
    }
    mapa.set(el, { nodeSize: n });
    return n;
  };
  for (const c of f.toArray()) if (c instanceof Y.XmlElement) medir(c, 0);
  return mapa as unknown as Mapeamento;
}

/** A posição `pos` (do documento rico) como posição relativa no fragmento `rico` de `y`. */
export function posicaoRelativa(y: Y.Doc, pos: number): Y.RelativePosition {
  const f = y.getXmlFragment('rico');
  return absolutePositionToRelativePosition(Math.max(0, Math.floor(pos)), f, tamanhos(f)) as Y.RelativePosition;
}

/** A posição (no documento rico de agora) de uma posição relativa; `null` se ela não é do fragmento `rico` de `y`. */
export function posicaoAbsoluta(y: Y.Doc, rel: Y.RelativePosition): number | null {
  const f = y.getXmlFragment('rico');
  try {
    const p = relativePositionToAbsolutePosition(y, f, rel, tamanhos(f));
    return typeof p === 'number' && Number.isFinite(p) ? Math.max(0, p) : null;
  } catch {
    return null;
  }
}

/** `[de, ate]` em ordem, dentro do documento. */
export function intervaloNoDoc(doc: No, de: number, ate: number): readonly [number, number] {
  const fim = doc.content.size;
  const a = Math.max(0, Math.min(fim, Math.floor(Math.min(de, ate))));
  const b = Math.max(a, Math.min(fim, Math.floor(Math.max(de, ate))));
  return [a, b];
}

/** O texto visível entre duas posições, os blocos separados por quebra de linha (o `trecho` de um comentário). */
export function textoEntre(doc: No, de: number, ate: number): string {
  const [a, b] = intervaloNoDoc(doc, de, ate);
  return doc.textBetween(a, b, '\n');
}

/**
 * O documento com o trecho `[de, ate]` trocado por `texto` (aceitar uma sugestão): o texto novo leva as marcas da primeira
 * letra do trecho (ou as de onde ele começa, no trecho vazio), e cada quebra de linha começa um parágrafo novo dentro do
 * bloco em que o trecho está.
 */
export function trocarTrecho(doc: No, de: number, ate: number, texto: string): No {
  const [a, b] = intervaloNoDoc(doc, de, ate);
  const primeira = a < b ? doc.nodeAt(a) : null;
  const marcas: readonly Mark[] = primeira?.isText ? primeira.marks : doc.resolve(a).marks();
  const linhas = texto.replace(/\r\n?/g, '\n').split('\n');
  const tr = new Transform(doc);
  try {
    if (linhas.length === 1) {
      if (linhas[0]) tr.replaceWith(a, b, s.text(linhas[0], marcas));
      else if (b > a) tr.delete(a, b);
    } else {
      const ps = linhas.map((l) => s.node('paragrafo', null, l ? [s.text(l, marcas)] : []));
      tr.replace(a, b, new Slice(Fragment.from(ps), 1, 1));
    }
    tr.doc.check();
    return tr.doc;
  } catch {
    // o que não couber como blocos entra como texto corrido, numa linha
    const t = new Transform(doc);
    const corrido = linhas.join(' ');
    if (corrido) t.replaceWith(a, b, s.text(corrido, marcas));
    else if (b > a) t.delete(a, b);
    return t.doc;
  }
}
