// SPDX-License-Identifier: MPL-2.0

/**
 * W4: as peças sem tela da folha a dois (`docs/writer/PLANO.md` §16.4). O só leitura navegável recusa toda mudança da
 * pessoa e deixa passar a seleção e o que chega de fora; a mudança que chega no modo `leitura` troca só o pedaço que mudou
 * (a seleção de quem lê fica no lugar); a medida única do fragmento dá as mesmas posições do `posicaoAbsoluta`.
 */
import { Y } from '@ekfrase/sincronia';
import { EditorState, TextSelection } from 'prosemirror-state';
import { describe, expect, it } from 'vitest';
import { esquemaRico as s, gravarRico, lerRico, markdownParaRico, medirPosicoes, posicaoAbsoluta, posicaoRelativa, textoEntre } from '../src/index.ts';
import { DE_FORA, lendo, ligarSoLeitura, soLeituraNavegavel, trocarPelaDiferenca } from '../src/tela/index.ts';

const TEXTO = ['Era uma **noite** escura.', '> Quem bate à porta?', '---', '- primeiro', '- segundo', 'Fim da cena.'].join('\n');

function estado(md: string, de: number, ate = de): EditorState {
  const doc = markdownParaRico(md);
  return EditorState.create({ doc, plugins: [soLeituraNavegavel()], selection: TextSelection.create(doc, de, ate) });
}

describe('o só leitura navegável', () => {
  it('a seleção anda (Shift+Setas), o texto não muda', () => {
    const st = estado(TEXTO, 1);
    const andou = st.apply(st.tr.setSelection(TextSelection.create(st.doc, 1, 8)));
    expect(textoEntre(andou.doc, andou.selection.from, andou.selection.to)).toBe('Era uma');
    expect(andou.doc.eq(st.doc)).toBe(true);
  });

  it('digitar, apagar, marcar e colar são recusados', () => {
    const st = estado(TEXTO, 1, 8);
    for (const tr of [st.tr.insertText('X'), st.tr.deleteSelection(), st.tr.addMark(1, 8, s.marks['negrito']!.create()), st.tr.replaceSelectionWith(s.text('colado'))]) {
      expect(st.apply(tr)).toBe(st);
    }
  });

  it('liga e desliga sem montar de novo (o papel mudou): desligado, a pessoa escreve', () => {
    const doc = markdownParaRico(TEXTO);
    const escrevendo = EditorState.create({ doc, plugins: [soLeituraNavegavel(false)], selection: TextSelection.create(doc, 1) });
    expect(lendo(escrevendo)).toBe(false);
    expect(escrevendo.apply(escrevendo.tr.insertText('X')).doc.textContent).toContain('XEra');
    const lendoAgora = escrevendo.apply(ligarSoLeitura(escrevendo, true));
    expect(lendo(lendoAgora)).toBe(true);
    expect(lendoAgora.apply(lendoAgora.tr.insertText('X'))).toBe(lendoAgora);
    const deVolta = lendoAgora.apply(ligarSoLeitura(lendoAgora, false));
    expect(deVolta.apply(deVolta.tr.insertText('X')).doc.textContent).toContain('XEra');
  });

  it('o que chega de fora (o documento relido) entra', () => {
    const st = estado(TEXTO, 1);
    const novo = markdownParaRico(TEXTO.replace('Fim da cena.', 'Fim da cena. Mais.'));
    const tr = trocarPelaDiferenca(st, novo)!;
    const depois = st.apply(tr.setMeta(DE_FORA, true));
    expect(depois.doc.eq(novo)).toBe(true);
  });
});

describe('a mudança que chega troca só o pedaço que mudou', () => {
  const casos: readonly (readonly [string, string])[] = [
    ['no fim', TEXTO.replace('Fim da cena.', 'Fim da cena, enfim.')],
    ['no começo', 'Agora ' + TEXTO],
    ['um bloco novo no meio', TEXTO.replace('---', '---\nUm parágrafo novo.')],
    ['um bloco a menos', TEXTO.replace('> Quem bate à porta?\n', '')],
    ['a letra repetida (o começo e o fim se cruzam)', TEXTO.replace('escura', 'escuura')],
    ['uma marca nova', TEXTO.replace('escura', '_escura_')],
    ['tudo diferente', 'Outro texto.\nNada igual.'],
  ];
  for (const [nome, md] of casos) {
    it(`${nome}: o documento fica igual ao novo`, () => {
      const st = estado(TEXTO, 1);
      const tr = trocarPelaDiferenca(st, markdownParaRico(md));
      expect(tr).not.toBeNull();
      expect(st.apply(tr!.setMeta(DE_FORA, true)).doc.eq(markdownParaRico(md))).toBe(true);
    });
  }

  it('a seleção de quem lê fica no mesmo trecho quando o outro escreve antes dele', () => {
    // "Fim da cena." selecionado; o outro escreve no primeiro parágrafo
    const doc = markdownParaRico(TEXTO);
    let inicio = 0;
    doc.forEach((b, pos) => {
      if (b.textContent === 'Fim da cena.') inicio = pos + 1;
    });
    const st = estado(TEXTO, inicio, inicio + 'Fim da cena.'.length);
    const depois = st.apply(trocarPelaDiferenca(st, markdownParaRico(TEXTO.replace('Era uma', 'Era, de novo, uma')))!.setMeta(DE_FORA, true));
    expect(textoEntre(depois.doc, depois.selection.from, depois.selection.to)).toBe('Fim da cena.');
  });

  it('nada mudou: nada a fazer', () => {
    const st = estado(TEXTO, 1);
    expect(trocarPelaDiferenca(st, markdownParaRico(TEXTO))).toBeNull();
  });
});

describe('a medida única do fragmento', () => {
  it('dá as mesmas posições do posicaoAbsoluta e do posicaoRelativa, e segue o que outro aparelho escreve', () => {
    const y = new Y.Doc();
    y.transact(() => gravarRico(y, markdownParaRico(TEXTO)));
    const doc = lerRico(y);
    const medida = medirPosicoes(y);
    const rels = [];
    for (let p = 0; p <= doc.content.size; p++) {
      const rel = medida.relativa(p);
      expect(Y.encodeRelativePosition(rel)).toEqual(Y.encodeRelativePosition(posicaoRelativa(y, p)));
      expect(medida.absoluta(rel)).toBe(posicaoAbsoluta(y, rel));
      rels.push(rel);
    }
    // o outro aparelho escreve no começo: uma medida nova acompanha, como o posicaoAbsoluta
    y.transact(() => gravarRico(y, markdownParaRico('Antes de tudo.\n' + TEXTO)));
    const nova = medirPosicoes(y);
    for (const rel of rels) expect(nova.absoluta(rel)).toBe(posicaoAbsoluta(y, rel));
  });

  it('a posição de outro documento não vale', () => {
    const a = new Y.Doc();
    const b = new Y.Doc();
    a.transact(() => gravarRico(a, markdownParaRico(TEXTO)));
    b.transact(() => gravarRico(b, markdownParaRico(TEXTO)));
    expect(medirPosicoes(b).absoluta(medirPosicoes(a).relativa(5))).toBeNull();
  });
});
