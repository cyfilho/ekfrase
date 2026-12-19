// SPDX-License-Identifier: MPL-2.0

/**
 * W3: os comandos que a folha rica do Writer usa (`src/tela/editor.ts`; `docs/writer/PLANO.md` §16.9): a quebra de cena
 * (o botão e o Enter numa linha de `***`), a citação de ida e volta, o Corpo e as regras do Markdown sem título.
 */
import { EditorState, TextSelection, type Command } from 'prosemirror-state';
import { describe, expect, it } from 'vitest';
import { esquemaRico, markdownParaRico, ricoParaMarkdown } from '../src/index.ts';
import { alternarCitacao, corpo, inserirRegua, naCitacao, regrasDoMarkdown, reguaAoEnter } from '../src/tela/index.ts';

/** O estado com o cursor no fim do bloco `n` (contado de 0). */
function estadoNoBloco(md: string, n: number): EditorState {
  const doc = markdownParaRico(md);
  let pos = 0;
  for (let i = 0; i < n; i++) pos += doc.child(i).nodeSize;
  const bloco = doc.child(n);
  const $p = doc.resolve(pos + 1);
  const fim = bloco.isTextblock ? pos + 1 + bloco.content.size : TextSelection.near($p).from;
  return EditorState.create({ doc, selection: TextSelection.near(doc.resolve(fim)) });
}

function aplicar(st: EditorState, c: Command): { ok: boolean; st: EditorState } {
  let novo = st;
  const ok = c(st, (tr) => {
    novo = st.apply(tr);
  });
  return { ok, st: novo };
}

describe('a quebra de cena', () => {
  it('entra depois do bloco do cursor, com um parágrafo depois para continuar', () => {
    const { ok, st } = aplicar(estadoNoBloco('Primeira cena.', 0), inserirRegua);
    expect(ok).toBe(true);
    expect(ricoParaMarkdown(st.doc)).toBe('Primeira cena.\n---\n');
    expect(st.selection.$from.parent.type.name).toBe('paragrafo');
    expect(st.selection.$from.index(0)).toBe(2);
  });

  it('o parágrafo vazio dá lugar a ela, e o parágrafo de depois é aproveitado', () => {
    const { st } = aplicar(estadoNoBloco('Antes.\n\nDepois.', 1), inserirRegua);
    expect(ricoParaMarkdown(st.doc)).toBe('Antes.\n---\nDepois.');
  });

  it('Enter numa linha só com ***, * * *, ___, --- ou —- vira quebra de cena', () => {
    for (const linha of ['***', '* * *', '___', '---', '—-']) {
      const doc = esquemaRico.node('doc', null, [esquemaRico.node('paragrafo', null, esquemaRico.text('Fim.')), esquemaRico.node('paragrafo', null, esquemaRico.text(linha))]);
      const antes = EditorState.create({ doc, selection: TextSelection.atEnd(doc) });
      const { ok, st } = aplicar(antes, reguaAoEnter);
      expect(ok, linha).toBe(true);
      expect(st.doc.child(1).type.name, linha).toBe('regua');
    }
  });

  it('Enter numa linha de texto comum, ou dentro de lista, segue normal', () => {
    expect(aplicar(estadoNoBloco('Fim ***', 0), reguaAoEnter).ok).toBe(false);
    expect(aplicar(estadoNoBloco('- um', 0), reguaAoEnter).ok).toBe(false);
  });
});

describe('a citação e o Corpo', () => {
  it('a citação entra e sai pelo mesmo comando', () => {
    const dentro = aplicar(estadoNoBloco('Quem bate à porta?', 0), alternarCitacao).st;
    expect(naCitacao(dentro)).toBe(true);
    expect(ricoParaMarkdown(dentro.doc)).toBe('> Quem bate à porta?');
    const fora = aplicar(dentro, alternarCitacao).st;
    expect(naCitacao(fora)).toBe(false);
    expect(ricoParaMarkdown(fora.doc)).toBe('Quem bate à porta?');
  });

  it('o Corpo tira da citação e faz do título um parágrafo', () => {
    expect(ricoParaMarkdown(aplicar(estadoNoBloco('> Uma fala.', 0), corpo).st.doc)).toBe('Uma fala.');
    expect(ricoParaMarkdown(aplicar(estadoNoBloco('# Veio de fora', 0), corpo).st.doc)).toBe('Veio de fora');
  });

  it('no Corpo, o comando não muda nada e diz que já está', () => {
    const st = estadoNoBloco('Texto.', 0);
    const r = aplicar(st, corpo);
    expect(r.ok).toBe(true);
    expect(r.st.doc.eq(st.doc)).toBe(true);
  });
});

describe('as regras do Markdown da folha', () => {
  it('sem opções, as do Notas; a folha tira título, bloco fixo, caixinha e código', () => {
    const todas = regrasDoMarkdown();
    const folha = regrasDoMarkdown({ titulos: false, fixo: false, caixas: false, codigo: false });
    expect(todas.length - folha.length).toBe(4);
    const casa = (rs: typeof todas, t: string) => rs.some((r) => (r as unknown as { match: RegExp }).match.test(t));
    expect(casa(todas, '# ')).toBe(true);
    expect(casa(folha, '# ')).toBe(false);
    expect(casa(folha, '```')).toBe(false);
    expect(casa(folha, '[ ] ')).toBe(false);
    expect(casa(folha, '- ')).toBe(true);
    expect(casa(folha, '> ')).toBe(true);
  });
});
