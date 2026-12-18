// SPDX-License-Identifier: MPL-2.0

/**
 * W1: as posições no texto rico sem tela (`src/posicoes.ts`; `docs/writer/PLANO.md` §16.4). A posição do ProseMirror vira
 * relativa no `Y.XmlFragment` e volta igual; acompanha o que outro aparelho escreve antes e depois; o trecho e a troca
 * (aceitar uma sugestão) nos blocos e nas marcas.
 */
import { Y } from '@ekfrase/sincronia';
import { describe, expect, it } from 'vitest';
import { gravarRico, intervaloNoDoc, lerRico, markdownParaRico, posicaoAbsoluta, posicaoRelativa, ricoParaMarkdown, textoEntre, trocarTrecho } from '../src/index.ts';

// "uma linha, um bloco" (o Markdown do pacote): a linha em branco seria um parágrafo vazio
const TEXTO = [
  '# A chegada',
  'Era uma **noite** escura, e a _chuva_ caía.',
  '> Quem bate à porta?',
  '---',
  '- primeiro',
  '- segundo com ~~risco~~',
  '',
  '1. um',
  '2. dois',
  'Fim da cena.',
].join('\n');

function docCom(md: string): Y.Doc {
  const y = new Y.Doc();
  y.transact(() => gravarRico(y, markdownParaRico(md)));
  return y;
}

function sincronizar(a: Y.Doc, b: Y.Doc): void {
  Y.applyUpdate(b, Y.encodeStateAsUpdate(a, Y.encodeStateVector(b)));
  Y.applyUpdate(a, Y.encodeStateAsUpdate(b, Y.encodeStateVector(a)));
}

/** A posição do começo de `trecho` no documento rico (procura no texto de cada bloco). */
function posDe(y: Y.Doc, trecho: string): number {
  let achou = -1;
  lerRico(y).descendants((n, pos) => {
    if (achou >= 0 || !n.isText) return achou < 0;
    const i = n.text!.indexOf(trecho);
    if (i >= 0) achou = pos + i;
    return false;
  });
  if (achou < 0) throw new Error(`não achei ${trecho}`);
  return achou;
}

describe('posições no texto rico (W1)', () => {
  it('toda posição do documento vai e volta igual (títulos, marcas, citação, régua, listas)', () => {
    const y = docCom(TEXTO);
    const doc = lerRico(y);
    for (let p = 0; p <= doc.content.size; p++) {
      expect(posicaoAbsoluta(y, posicaoRelativa(y, p)), `posição ${p}`).toBe(p);
    }
  });

  it('a âncora acompanha o que o outro aparelho escreve antes, depois e dentro de outros blocos', () => {
    const a = docCom(TEXTO);
    const b = new Y.Doc();
    sincronizar(a, b);
    const de = posDe(a, 'chuva');
    const relDe = posicaoRelativa(a, de);
    const relAte = posicaoRelativa(a, de + 'chuva'.length);

    // o outro aparelho põe um parágrafo no começo, muda o título e escreve no fim do mesmo parágrafo (uma mudança de cada
    // vez, como o editor faz: a troca do documento inteiro alinha os blocos do meio como o formato 1 troca o meio do texto)
    const mudarB = (de: string, para: string) => {
      const md = ricoParaMarkdown(lerRico(b)).replace(de, para);
      b.transact(() => gravarRico(b, markdownParaRico(md)));
    };
    mudarB('# A chegada', '# A chegada\nUm parágrafo novo antes de tudo.');
    mudarB('# A chegada', '# A chegada à casa');
    mudarB('caía.', 'caía sem parar.');
    // e este, ao mesmo tempo, escreve antes da âncora no mesmo parágrafo
    const md2 = ricoParaMarkdown(lerRico(a)).replace('Era uma', 'Naquela hora, era uma');
    a.transact(() => gravarRico(a, markdownParaRico(md2)));
    sincronizar(a, b);

    expect(ricoParaMarkdown(lerRico(a))).toBe(ricoParaMarkdown(lerRico(b)));
    for (const y of [a, b]) {
      const pa = posicaoAbsoluta(y, relDe)!;
      const pb = posicaoAbsoluta(y, relAte)!;
      expect(textoEntre(lerRico(y), pa, pb)).toBe('chuva');
      expect(pa).toBe(posDe(y, 'chuva'));
    }
    expect(lerRico(a).textContent).toContain('Naquela hora, era uma noite escura, e a chuva caía sem parar.');
  });

  it('a âncora num item de lista e depois da régua', () => {
    const y = docCom(TEXTO);
    const de = posDe(y, 'risco');
    const rel = [posicaoRelativa(y, de), posicaoRelativa(y, de + 5)] as const;
    const md = ricoParaMarkdown(lerRico(y)).replace('- primeiro', '- zero\n- primeiro');
    y.transact(() => gravarRico(y, markdownParaRico(md)));
    expect(textoEntre(lerRico(y), posicaoAbsoluta(y, rel[0])!, posicaoAbsoluta(y, rel[1])!)).toBe('risco');
  });

  it('o trecho apagado fica com as duas pontas juntas', () => {
    const y = docCom(TEXTO);
    const de = posDe(y, 'noite');
    const rel = [posicaoRelativa(y, de), posicaoRelativa(y, de + 5)] as const;
    const md = ricoParaMarkdown(lerRico(y)).replace('uma **noite** escura', 'uma escura');
    y.transact(() => gravarRico(y, markdownParaRico(md)));
    expect(posicaoAbsoluta(y, rel[0])).toBe(posicaoAbsoluta(y, rel[1]));
  });

  it('a posição relativa de outro documento não se resolve aqui', () => {
    const a = docCom('Um.');
    const b = docCom('Outro.');
    expect(posicaoAbsoluta(b, posicaoRelativa(a, 2))).toBeNull();
  });

  it('o trecho entre blocos vem com quebra de linha', () => {
    const y = docCom('Primeiro parágrafo.\nSegundo parágrafo.');
    const doc = lerRico(y);
    expect(textoEntre(doc, posDe(y, 'parágrafo.'), posDe(y, 'Segundo') + 7)).toBe('parágrafo.\nSegundo');
    expect(intervaloNoDoc(doc, 999, -3)).toEqual([0, doc.content.size]);
  });

  it('trocar o trecho: o texto novo leva as marcas; várias linhas viram parágrafos; vazio apaga', () => {
    const doc = markdownParaRico('Era uma **noite escura** e fria.');
    const de = 'Era uma '.length + 1; // +1: a abertura do parágrafo
    const um = trocarTrecho(doc, de, de + 'noite'.length, 'madrugada');
    expect(ricoParaMarkdown(um)).toBe('Era uma **madrugada escura** e fria.');
    const varias = trocarTrecho(doc, de, de + 'noite escura'.length, 'noite.\nE escura');
    expect(ricoParaMarkdown(varias)).toBe('Era uma **noite.**\n**E escura** e fria.');
    const apagou = trocarTrecho(doc, de - 1, de + 'noite escura'.length, '');
    expect(ricoParaMarkdown(apagou)).toBe('Era uma e fria.');
    const noTitulo = trocarTrecho(markdownParaRico('# Título\n\nTexto.'), 1, 7, 'Nome\nquebrado');
    noTitulo.check();
  });
});
