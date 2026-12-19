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

/** As posições do fragmento `rico` de um documento como ele está agora, medido uma vez (W4: muitos cursores e destaques). */
export interface PosicoesDoRico {
  /** A posição `pos` (do documento rico) como posição relativa no fragmento. */
  relativa(pos: number): Y.RelativePosition;
  /** A posição de agora de uma posição relativa; `null` se ela não é do fragmento `rico` deste documento. */
  absoluta(rel: Y.RelativePosition): number | null;
}

/**
 * Mede o fragmento `rico` de `y` uma vez e devolve as duas contas. Vale enquanto o documento não muda: a folha (W4) mede de
 * novo a cada mudança que chega, e com uma medida só resolve todos os cursores e destaques (o `posicaoAbsoluta` mede a cada
 * chamada).
 */
export function medirPosicoes(y: Y.Doc): PosicoesDoRico {
  const f = y.getXmlFragment('rico');
  const mapa = tamanhos(f);
  return {
    relativa: (pos) => absolutePositionToRelativePosition(Math.max(0, Math.floor(pos)), f, mapa) as Y.RelativePosition,
    absoluta(rel) {
      try {
        const p = relativePositionToAbsolutePosition(y, f, rel, mapa);
        return typeof p === 'number' && Number.isFinite(p) ? Math.max(0, p) : null;
      } catch {
        return null;
      }
    },
  };
}

/** A posição `pos` (do documento rico) como posição relativa no fragmento `rico` de `y`. */
export function posicaoRelativa(y: Y.Doc, pos: number): Y.RelativePosition {
  return medirPosicoes(y).relativa(pos);
}

/** A posição (no documento rico de agora) de uma posição relativa; `null` se ela não é do fragmento `rico` de `y`. */
export function posicaoAbsoluta(y: Y.Doc, rel: Y.RelativePosition): number | null {
  return medirPosicoes(y).absoluta(rel);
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

/**
 * O trecho que a âncora perdeu, procurado perto de onde ela se fechou (W4, `docs/writer/PLANO.md` §16.4). O `y-prosemirror`
 * grava o Enter no meio de um parágrafo como a parte de depois num texto novo, e o Backspace que junta dois parágrafos como o
 * de baixo reescrito no de cima: as âncoras de um comentário naquela parte apontam para o texto que saiu. No Enter elas se
 * fecham num ponto só (`pos`, o fim do bloco de cima), e o texto foi para o próximo bloco com letras (pulando os vazios: dois
 * Enters seguidos); no Backspace o bloco delas sumiu (`pos` é `null`).
 *
 * Com `pos`: a primeira vez que `trecho` aparece a partir de `pos`, até o fim do próximo bloco com letras; senão, a última que
 * termina até `pos`, desde o começo do bloco com letras de antes. Sem `pos`: só se `trecho` aparece uma vez na cena inteira.
 * Só o trecho de um bloco (sem quebra de linha) e com 2 letras ou mais; `null` se não está ali (aí ele foi apagado mesmo).
 */
export function acharTrechoPerto(doc: No, pos: number | null, trecho: string): readonly [number, number] | null {
  if (trecho.length < 2 || trecho.includes('\n')) return null;
  const blocos: { readonly de: number; readonly texto: string }[] = [];
  doc.descendants((n, p) => {
    if (!n.isTextblock) return true;
    // só os blocos cujo conteúdo é todo texto: aí a letra i do texto é a posição de + i
    let soTexto = true;
    n.forEach((f) => {
      if (!f.isText) soTexto = false;
    });
    if (soTexto && n.content.size > 0) blocos.push({ de: p + 1, texto: n.textContent });
    return false;
  });
  const achado = (b: { de: number }, j: number): readonly [number, number] => [b.de + j, b.de + j + trecho.length];
  if (pos === null) {
    let unico: readonly [number, number] | null = null;
    for (const b of blocos) {
      let j = b.texto.indexOf(trecho);
      while (j >= 0) {
        if (unico) return null;
        unico = achado(b, j);
        j = b.texto.indexOf(trecho, j + 1);
      }
    }
    return unico;
  }
  // o primeiro bloco com letras que termina em `pos` ou depois (o da âncora, ou o seguinte)
  let i = blocos.findIndex((b) => pos <= b.de + b.texto.length);
  if (i < 0) i = blocos.length;
  for (const k of [i, i + 1]) {
    const b = blocos[k];
    if (!b) continue;
    const j = b.texto.indexOf(trecho, Math.max(0, pos - b.de));
    if (j >= 0) return achado(b, j);
  }
  for (const k of [i, i - 1]) {
    const b = blocos[k];
    if (!b) continue;
    const ate = Math.min(b.texto.length, pos - b.de) - trecho.length;
    if (ate < 0) continue;
    const j = b.texto.lastIndexOf(trecho, ate);
    if (j >= 0) return achado(b, j);
  }
  return null;
}
