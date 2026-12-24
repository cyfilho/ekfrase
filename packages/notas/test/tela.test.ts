// SPDX-License-Identifier: MPL-2.0

/**
 * As telas do Notas (X7-2), o que não precisa do navegador: o `delta` do Yjs nas mudanças do CodeMirror (as duas mãos
 * dão o mesmo texto), a caixinha que se marca, o nome do arquivo exportado e a hora curta da lista.
 */
import { Y } from '@ekfrase/sincronia';
import { describe, expect, it } from 'vitest';
import { caminhoDaVista, deltaParaMudancas, escreverRecolhidas, horaCurta, lerRecolhidas, nomeDeArquivo, vistaDoCaminho, type Mudanca, type Vista } from '../src/tela/puro.ts';

/** Aplica as mudanças do CodeMirror (todas em relação ao texto de antes, como o `dispatch`). */
function aplicar(texto: string, mudancas: readonly Mudanca[]): string {
  let saida = '';
  let pos = 0;
  for (const m of [...mudancas].sort((a, b) => a.from - b.from)) {
    saida += texto.slice(pos, m.from) + (m.insert ?? '');
    pos = m.to ?? m.from;
  }
  return saida + texto.slice(pos);
}

describe('X7-2: o Yjs no editor', () => {
  it('o delta de outro aparelho vira as mudanças do editor e dá o mesmo texto', () => {
    const a = new Y.Doc();
    const b = new Y.Doc();
    a.getText('texto').insert(0, '# Compras\n- [ ] pão\n- [ ] leite');
    Y.applyUpdate(b, Y.encodeStateAsUpdate(a));
    let editor = b.getText('texto').toString();
    b.getText('texto').observe((ev) => {
      editor = aplicar(editor, deltaParaMudancas(ev.delta as never));
    });
    a.transact(() => {
      const t = a.getText('texto');
      t.delete(2, 7);
      t.insert(2, 'Feira');
      t.insert(t.length, '\n- [x] ovos');
      t.delete(t.toString().indexOf('pão'), 3);
      t.insert(t.toString().indexOf('- [ ] \n') + 6, 'café');
    });
    Y.applyUpdate(b, Y.encodeStateAsUpdate(a, Y.encodeStateVector(b)));
    expect(b.getText('texto').toString()).toBe('# Feira\n- [ ] café\n- [ ] leite\n- [x] ovos');
    expect(editor).toBe(b.getText('texto').toString());
  });
});

describe('N4: a vista no endereço', () => {
  const id = '0b8f6c1e-3a52-4d7b-9c11-5f2e8a7d6c40';

  it('vai e volta: o começo, uma pasta, todas, sem pasta, uma nota e a lixeira', () => {
    const vistas: Vista[] = [{ tela: 'lista' }, { tela: 'lista', pasta: id }, { tela: 'lista', pasta: 'todas' }, { tela: 'lista', pasta: 'sem' }, { tela: 'nota', id }, { tela: 'lixeira' }];
    for (const v of vistas) expect(vistaDoCaminho(caminhoDaVista(v))).toEqual(v);
    expect(caminhoDaVista({ tela: 'lista', pasta: id })).toBe(`pasta/${id}`);
  });

  it('o que não é endereço das notas vira o começo', () => {
    for (const c of ['', 'pasta', 'pasta/', 'pasta/x', 'pasta/lixeira', 'qualquer', `${id}x`]) expect(vistaDoCaminho(c)).toEqual({ tela: 'lista' });
  });
});

describe('as colunas recolhidas', () => {
  it('o guardado vai e volta, e o que não se entende é nada recolhido', () => {
    for (const pastas of [true, false]) for (const lista of [true, false]) expect(lerRecolhidas(escreverRecolhidas({ pastas, lista }))).toEqual({ pastas, lista });
    for (const x of [null, '', 'lixo', '{}']) expect(lerRecolhidas(x)).toEqual({ pastas: false, lista: false });
  });
});

describe('X7-2: as contas das telas', () => {
  it('o nome do arquivo tira as letras proibidas e tem um padrão', () => {
    expect(nomeDeArquivo('Compras: a/b*?', 'md', 'nota')).toBe('Compras ab.md');
    expect(nomeDeArquivo('   ', 'ekfr', 'Notas')).toBe('Notas.ekfr');
  });

  it('a hora curta: hoje só a hora, este ano o dia', () => {
    const agora = new Date(2026, 11, 3, 15, 0).getTime();
    expect(horaCurta(new Date(2026, 11, 3, 9, 5).getTime(), 'pt-BR', agora)).toBe('09:05');
    expect(horaCurta(new Date(2026, 4, 1).getTime(), 'pt-BR', agora)).toMatch(/1/);
    expect(horaCurta(new Date(2025, 4, 1).getTime(), 'pt-BR', agora)).toMatch(/2025/);
    expect(horaCurta(0, 'pt-BR', agora)).toBe('');
  });
});
