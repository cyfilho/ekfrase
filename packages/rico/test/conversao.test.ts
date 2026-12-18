// SPDX-License-Identifier: MPL-2.0

/**
 * W2: um trecho do Markdown no texto rico (`src/conversao.ts`; `docs/writer/PLANO.md` §16.3). A âncora de um comentário
 * passa das posições do `Y.Text` às do ProseMirror pela linha (o bloco), pelas letras visíveis da linha e, se a linha mudou de
 * forma, pelo trecho procurado no documento; o que não se acha é `null` ("Trecho apagado ou alterado").
 */
import { describe, expect, it } from 'vitest';
import { limparMarkdown, markdownParaRico, recolocarDoMarkdown } from '../src/index.ts';

/** O trecho `alvo` (a `vez`-ésima ocorrência no Markdown) recolocado no texto rico: o texto que caiu lá, ou `null`. */
function recolocado(md: string, alvo: string, vez = 1): string | null {
  let i = -1;
  for (let k = 0; k < vez; k++) i = md.indexOf(alvo, i + 1);
  if (i < 0) throw new Error(`não achei "${alvo}"`);
  const doc = markdownParaRico(md);
  const p = recolocarDoMarkdown(md, i, i + alvo.length, doc);
  return p ? doc.textBetween(p.de, p.ate, '\n') : null;
}

const TEXTO = [
  '# A chegada',
  'Era uma **noite** escura, e a _chuva_ caía.',
  '> Quem bate à <u>porta</u>?',
  '***',
  '- primeiro item',
  '- segundo com ~~risco~~ e [um link](https://exemplo.com/longe)',
  '1. Um',
  '2. 1990 foi o ano',
  '',
  '— Oi, disse ela. — Tudo bem?',
  '- [x] feito',
  '```',
  'código *sem* marca',
  '  com recuo',
  '```',
  'Depois do código, **fim**.',
].join('\n');

describe('W2: o trecho do Markdown no texto rico', () => {
  it('cada trecho cai nas mesmas letras, com os símbolos fora da conta', () => {
    expect(recolocado(TEXTO, 'chegada')).toBe('chegada');
    expect(recolocado(TEXTO, 'noite** escura')).toBe('noite escura');
    expect(recolocado(TEXTO, '**noite**')).toBe('noite');
    expect(recolocado(TEXTO, '_chuva_ caía')).toBe('chuva caía');
    expect(recolocado(TEXTO, 'bate à <u>porta</u>')).toBe('bate à porta');
    expect(recolocado(TEXTO, 'primeiro')).toBe('primeiro');
    expect(recolocado(TEXTO, '~~risco~~ e [um link]')).toBe('risco e um link');
    expect(recolocado(TEXTO, '1990 foi')).toBe('1990 foi');
    expect(recolocado(TEXTO, 'Oi, disse ela')).toBe('Oi, disse ela');
    expect(recolocado(TEXTO, 'feito')).toBe('feito');
    expect(recolocado(TEXTO, '*sem* marca')).toBe('*sem* marca'); // no trecho fixo, o asterisco é letra
    expect(recolocado(TEXTO, 'com recuo')).toBe('com recuo');
    expect(recolocado(TEXTO, '**fim**')).toBe('fim');
  });

  it('o trecho de várias linhas leva os blocos separados por quebra de linha', () => {
    expect(recolocado(TEXTO, 'escura, e a _chuva_ caía.\n> Quem bate')).toBe('escura, e a chuva caía.\nQuem bate');
    expect(recolocado(TEXTO, 'item\n- segundo')).toBe('item\nsegundo');
  });

  it('o trecho vazio (o cursor) fica no lugar; o que não está no texto rico é `null`', () => {
    const md = 'Um **dois** três.';
    const doc = markdownParaRico(md);
    const i = md.indexOf('três');
    const p = recolocarDoMarkdown(md, i, i, doc);
    expect(p).not.toBeNull();
    expect(p!.de).toBe(p!.ate);
    expect(doc.textBetween(1, p!.de)).toBe('Um dois ');
    // o texto rico de outro Markdown (a linha mudou de forma): procura o trecho; sem ele, `null`
    const outro = markdownParaRico('Linha nova.\nUm dois três.');
    const q = recolocarDoMarkdown(md, md.indexOf('dois'), md.indexOf('dois') + 4, outro);
    expect(q && outro.textBetween(q.de, q.ate)).toBe('dois');
    expect(recolocarDoMarkdown(md, md.indexOf('dois'), md.indexOf('dois') + 4, markdownParaRico('Nada a ver.'))).toBeNull();
  });

  it('as linhas depois de uma tabela continuam no bloco certo; o trecho na tabela é procurado', () => {
    const md = ['Antes.', '| a | b |', '|---|---|', '| um | dois |', 'Depois da **tabela**.'].join('\n');
    expect(recolocado(md, 'Depois da **tabela**')).toBe('Depois da tabela');
    expect(recolocado(md, 'dois')).toBe('dois');
  });

  it('o texto visível de um pedaço de Markdown', () => {
    expect(limparMarkdown('noite** escura, e a _chuva_')).toBe('noite escura, e a chuva');
    expect(limparMarkdown('> - [ ] com [link](https://x.y/z) e <u>s</u> e \\*estrela\\*')).toBe('com link e s e *estrela*');
    expect(limparMarkdown('snake_case_aqui')).toBe('snake_case_aqui');
  });
});
