// SPDX-License-Identifier: MPL-2.0

/**
 * N3, o botão Markdown (`docs/notas/PLANO.md` §11.7d): a comparação por linhas (`diferencas`) e o vínculo do editor em
 * Markdown com a nota (`VinculoDoMarkdown`): o que chega de fora entra só onde mudou, sem apagar o que esta pessoa escreveu
 * e ainda não gravou, e sem tirar o cursor do lugar; com dois aparelhos de verdade (a nuvem na memória).
 */
import { ChangeSet, Text } from '@codemirror/state';
import { describe, expect, it } from 'vitest';
import { esquemaDasNotas as s, markdownParaRico, mudarRico, ricoParaMarkdown, textoDe } from '../src/index.ts';
import { diferencas } from '../src/tela/puro.ts';
import { fonteDaNota, VinculoDoMarkdown, type FonteDoMarkdown } from '../src/tela/vinculo.ts';
import { ate, cena } from './apoio.ts';

const txt = (s: string) => Text.of(s.split('\n'));
const aplicar = (a: string, b: string) => ChangeSet.of(diferencas(a, b), a.length).apply(txt(a)).toString();

/** Um editor de mentira: o texto, o cursor e o vínculo (como o `markdown.ts` faz com o CodeMirror). */
function editor(fonte: FonteDoMarkdown) {
  const v = new VinculoDoMarkdown(fonte);
  let doc = txt(v.inicial);
  let cursor = doc.length;
  return {
    v,
    get texto() {
      return doc.toString();
    },
    get cursor() {
      return cursor;
    },
    escrever(em: number, insert: string, ate = em) {
      const m = ChangeSet.of({ from: em, to: ate, insert }, doc.length);
      doc = m.apply(doc);
      // como no editor: o cursor fica depois do que se escreveu
      cursor = em + insert.length;
      v.local(m);
    },
    pôrCursor(p: number) {
      cursor = p;
    },
    trazer() {
      const m = v.chegou();
      if (!m) return false;
      doc = m.apply(doc);
      cursor = m.mapPos(cursor);
      return true;
    },
    gravar() {
      this.trazer();
      return v.gravar(doc.toString());
    },
  };
}

/** A nota na memória, guardada como o núcleo guarda (o rico), lida e gravada pelo Markdown. */
function notaNaMemoria(md: string) {
  let rico = markdownParaRico(md);
  return {
    fonte: { ler: () => ricoParaMarkdown(rico), gravar: (t: string) => void (rico = markdownParaRico(t)) } satisfies FonteDoMarkdown,
    get md() {
      return ricoParaMarkdown(rico);
    },
    /** Outro aparelho muda a nota. */
    mudar(f: (md: string) => string) {
      rico = markdownParaRico(f(ricoParaMarkdown(rico)));
    },
  };
}

describe('diferencas', () => {
  it('leva um texto ao outro, mudando só onde difere', () => {
    expect(diferencas('igual', 'igual')).toEqual([]);
    expect(aplicar('', 'novo')).toBe('novo');
    expect(aplicar('velho', '')).toBe('');
    // a mesma linha repetida: a mudança cai na linha certa, não num bloco grande
    const a = 'x\nx\nmeio\nx\nx\nfim';
    const b = 'x\nx\nmeio mudado\nx\nx\nfim\nlinha nova';
    expect(diferencas(a, b)).toEqual([
      { from: 8, insert: ' mudado' },
      { from: 16, insert: '\nlinha nova' },
    ]);
    // duas mudanças longe uma da outra: duas mudanças pequenas
    const c = Array.from({ length: 40 }, (_, i) => `linha ${i}`).join('\n');
    const d = c.replace('linha 3', 'linha três').replace('linha 35', 'linha trinta e cinco');
    const m = diferencas(c, d);
    expect(m).toHaveLength(2);
    expect(aplicar(c, d)).toBe(d);
  });

  it('acerta em textos sorteados (as mudanças em ordem, sem se cruzar)', () => {
    let semente = 7;
    const sortear = (n: number) => ((semente = (semente * 1103515245 + 12345) % 2 ** 31), semente % n);
    const pedacos = ['a', 'b', '\n', 'linha', ' ', '**', '\n\n', 'ç', '😀'];
    const texto = () => Array.from({ length: sortear(60) }, () => pedacos[sortear(pedacos.length)]).join('');
    for (let i = 0; i < 400; i++) {
      const a = texto();
      const b = sortear(3) === 0 ? texto() : a.slice(0, sortear(a.length + 1)) + texto() + a.slice(sortear(a.length + 1));
      const m = diferencas(a, b);
      for (let k = 1; k < m.length; k++) expect(m[k]!.from).toBeGreaterThanOrEqual(m[k - 1]!.to ?? m[k - 1]!.from);
      expect(aplicar(a, b)).toBe(b);
    }
  });

  it('o texto enorme vai num pedaço só (sem travar)', () => {
    const a = Array.from({ length: 3000 }, (_, i) => `a${i}`).join('\n');
    const b = Array.from({ length: 3000 }, (_, i) => `b${i}`).join('\n');
    expect(diferencas(a, b)).toHaveLength(1);
    expect(aplicar(a, b)).toBe(b);
  });
});

describe('VinculoDoMarkdown', () => {
  it('grava o que se escreve; o eco da própria gravação não volta ao editor', () => {
    const nota = notaNaMemoria('# Compras\nleite');
    const e = editor(nota.fonte);
    expect(e.texto).toBe('# Compras\nleite');
    expect(e.gravar()).toBe(false);
    e.escrever(e.texto.length, '\n**pão**');
    expect(e.v.pendente).toBe(true);
    expect(e.gravar()).toBe(true);
    expect(nota.md).toBe('# Compras\nleite\n**pão**');
    expect(e.trazer()).toBe(false);
  });

  it('o que chega de fora entra sem apagar o que não foi gravado e sem tirar o cursor do lugar', () => {
    const nota = notaNaMemoria('# Viagem\nmala\nescova');
    const e = editor(nota.fonte);
    // esta pessoa escreve no fim, e ainda não gravou
    e.escrever(e.texto.length, ' de dentes');
    const antes = e.cursor;
    // outro aparelho põe uma linha no começo e muda a do meio
    nota.mudar((md) => md.replace('# Viagem\n', '# Viagem\npassaporte\n').replace('mala', 'mala grande'));
    expect(e.trazer()).toBe(true);
    expect(e.texto).toBe('# Viagem\npassaporte\nmala grande\nescova de dentes');
    expect(e.cursor).toBe(antes + 'passaporte\n'.length + ' grande'.length);
    expect(e.texto.slice(e.cursor - ' de dentes'.length, e.cursor)).toBe(' de dentes');
    // e a gravação leva as duas coisas
    expect(e.gravar()).toBe(true);
    expect(nota.md).toBe('# Viagem\npassaporte\nmala grande\nescova de dentes');
  });

  it('as duas pessoas escrevem na mesma linha: as duas mudanças ficam', () => {
    const nota = notaNaMemoria('café com leite');
    const e = editor(nota.fonte);
    e.escrever(0, 'um ');
    nota.mudar((md) => md + ' e pão');
    e.trazer();
    expect(e.texto).toBe('um café com leite e pão');
    e.gravar();
    expect(nota.md).toBe('um café com leite e pão');
  });

  it('o jeito de escrever de quem digita fica (a nota normaliza; o editor, não)', () => {
    const nota = notaNaMemoria('# Lista');
    const e = editor(nota.fonte);
    e.escrever(e.texto.length, '\n+ ovos\n#### pequeno');
    e.gravar();
    // a nota guardou como lista com marcadores e subtítulo (o Markdown dela é outro)
    expect(nota.md).toBe('# Lista\n* ovos\n### pequeno');
    // chega uma mudança de fora: o "+ " e o "#### " da pessoa continuam como ela escreveu
    nota.mudar((md) => md.replace('# Lista', '# Lista da feira'));
    e.trazer();
    expect(e.texto).toBe('# Lista da feira\n+ ovos\n#### pequeno');
    // escrever e gravar de novo: nada se perde
    e.escrever(e.texto.length, '\nfim');
    e.gravar();
    expect(nota.md).toBe('# Lista da feira\n* ovos\n### pequeno\nfim');
  });

  it('a gravação que falha deixa tudo pendente', () => {
    let falhar = true;
    let guardado = 'a';
    const e = editor({
      ler: () => guardado,
      gravar: (t) => {
        if (falhar) throw new Error('grande');
        guardado = t;
      },
    });
    e.escrever(1, 'b');
    expect(() => e.gravar()).toThrow();
    expect(e.v.pendente).toBe(true);
    falhar = false;
    expect(e.gravar()).toBe(true);
    expect(guardado).toBe('ab');
  });
});

describe('o botão Markdown com dois aparelhos', () => {
  it('um escreve em Markdown, o outro no texto formatado, ao mesmo tempo: nada se perde', async () => {
    const { a, b } = cena();
    const na = await a.ligar({ rico: true });
    const doc = await na.criarNota({ texto: '# Receita\nfarinha\nágua' });
    const nb = await b.ligar({ rico: true });
    await ate(() => nb.nota(doc.id) !== null);
    const db = await nb.abrirNota(doc.id);
    await ate(() => textoDe(db).includes('água'));

    // A edita em Markdown (o editor de mentira, pela mesma fonte da tela)
    const e = editor(fonteDaNota(doc, true));
    e.escrever(e.texto.length, '\n**sal**');
    // B, no texto formatado, muda o título e a do meio
    mudarRico(db, s.node('doc', null, [s.node('titulo', { nivel: 1 }, [s.text('Receita de pão')]), s.node('paragrafo', null, [s.text('farinha integral')]), s.node('paragrafo', null, [s.text('água')])]));
    await ate(() => textoDe(doc).startsWith('# Receita de pão'));

    // a pausa: o que chegou entra, e então grava
    expect(e.gravar()).toBe(true);
    expect(e.texto).toBe('# Receita de pão\nfarinha integral\nágua\n**sal**');
    await ate(() => textoDe(db) === '# Receita de pão\nfarinha integral\nágua\n**sal**');
    expect(textoDe(doc)).toBe(textoDe(db));
    await na.fecharNota(doc.id);
    await nb.fecharNota(db.id);
  });
});
