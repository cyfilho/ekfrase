// SPDX-License-Identifier: MPL-2.0

/**
 * N1: o esquema rico e o Markdown de ida e volta (`docs/notas/PLANO.md` §11.2 e §11.5). Cada bloco e cada marca vão ao
 * Markdown e voltam iguais; as notas de antes (as dos testes da X7) viram o rico linha a linha; e um sorteio de
 * documentos confere a ida e volta em muitos casos misturados.
 */
import { describe, expect, it } from 'vitest';
import { docDeJson, docVazio, esquemaDasNotas as s, markdownParaRico, ricoParaMarkdown, textoPlano, type No } from '../src/index.ts';

const t = (texto: string, ...marcas: string[]) => s.text(texto, marcas.map((m) => (m.startsWith('link:') ? s.marks['link']!.create({ href: m.slice(5) }) : s.marks[m]!.create())));
const p = (...c: No[]) => s.node('paragrafo', null, c);
const h = (nivel: number, ...c: No[]) => s.node('titulo', { nivel }, c);
const doc = (...c: No[]) => s.node('doc', null, c);
const lista = (tipo: string, itens: No[], inicio = 1) => s.node('lista', { tipo, inicio }, itens);
const item = (...c: No[]) => s.node('item', null, c);
const caixa = (feita: boolean, ...c: No[]) => s.node('caixa', { feita }, c);
const celula = (tipo: 'cabeca' | 'celula', texto: string, alinhamento: string | null = null) => s.node(tipo, { alinhamento }, texto ? [t(texto)] : []);

/** A ida e volta: o mesmo documento, e o Markdown que ele vira é estável. */
function idaEVolta(d: No): string {
  d.check();
  const m = ricoParaMarkdown(d);
  const volta = markdownParaRico(m);
  if (!volta.eq(d)) expect(JSON.stringify(volta.toJSON()), `o Markdown:\n${m}\n`).toBe(JSON.stringify(d.toJSON()));
  expect(ricoParaMarkdown(volta)).toBe(m);
  return m;
}

describe('N1: o Markdown de cada bloco e de cada marca', () => {
  it('os blocos: parágrafos linha a linha, os títulos, o fixo, a régua, a citação', () => {
    expect(idaEVolta(doc(h(1, t('Compras')), p(t('queijo')), p(), p(t('pão'))))).toBe('# Compras\nqueijo\n\npão');
    expect(idaEVolta(doc(h(2, t('Cabeçalho')), h(3, t('Subtítulo')), p()))).toBe('## Cabeçalho\n### Subtítulo\n');
    expect(idaEVolta(doc(s.node('fixo', null, [t('let a = 1;\n\n  ``` dentro')])))).toBe('````\nlet a = 1;\n\n  ``` dentro\n````');
    expect(idaEVolta(doc(s.node('fixo', { info: 'js' }), s.node('regua'), p(t('fim'))))).toBe('```js\n```\n---\nfim');
    expect(idaEVolta(doc(s.node('citacao', null, [p(t('dito')), p(), lista('tracos', [item(p(t('a')))])]), p(t('fora'))))).toBe('> dito\n>\n> - a\nfora');
    expect(idaEVolta(doc(p()))).toBe('');
    expect(idaEVolta(docVazio())).toBe('');
  });

  it('as listas: traços, marcadores, numerada com o começo, as caixinhas e o que fica dentro do item', () => {
    const d = doc(
      lista('tracos', [item(p(t('um'))), item(p(t('dois')), lista('marcadores', [item(p(t('dentro')))]))]),
      lista('marcadores', [item(p(t('outro')))]),
      lista('numerada', [item(p(t('sete'))), item(p(t('oito')), p(t('continua')), p(), p(t('depois do vazio'))), item(p())], 7),
      lista('tracos', [caixa(false, p(t('pão'))), caixa(true, p(t('leite'))), caixa(false, p())]),
    );
    expect(idaEVolta(d)).toBe(
      ['- um', '- dois', '  * dentro', '* outro', '7. sete', '8. oito', '   continua', '   ', '   depois do vazio', '9.', '- [ ] pão', '- [x] leite', '- [ ]'].join('\n'),
    );
    // duas listas iguais coladas: o separador
    expect(idaEVolta(doc(lista('tracos', [item(p(t('a')))]), lista('tracos', [item(p(t('b')))])))).toBe('- a\n<!-- -->\n- b');
    // a lista, uma linha vazia e outra lista igual: sem separador
    expect(idaEVolta(doc(lista('tracos', [item(p(t('a')))]), p(), lista('tracos', [item(p(t('b')))])))).toBe('- a\n\n- b');
    // o item que termina num parágrafo vazio
    idaEVolta(doc(lista('tracos', [item(p(t('a')), p())]), p(t('b'))));
    // o parágrafo recuado depois de uma lista não entra nela
    idaEVolta(doc(lista('tracos', [item(p(t('a')))]), p(), p(t('    recuado'))));
    idaEVolta(doc(lista('numerada', [item(p(t('  começa com espaço')))])));
  });

  it('a tabela, com o alinhamento e o que vem colado depois', () => {
    const tab = s.node('tabela', null, [
      s.node('linha', null, [celula('cabeca', 'Nome', 'esquerda'), celula('cabeca', 'Valor', 'direita')]),
      s.node('linha', null, [celula('celula', 'a | b', 'esquerda'), celula('celula', '3', 'direita')]),
      s.node('linha', null, [celula('celula', '', 'esquerda'), celula('celula', '', 'direita')]),
    ]);
    expect(idaEVolta(doc(tab))).toBe('| Nome   | Valor |\n| :----- | ----: |\n| a \\| b | 3     |\n|        |       |');
    expect(idaEVolta(doc(tab, p(t('x | y'))))).toContain('\n<!-- -->\nx | y');
    idaEVolta(doc(tab, tab));
    idaEVolta(doc(p(t('a | b')), p(t('--- | ---'))));
  });

  it('as marcas: negrito, itálico, sublinhado, riscado, o trecho fixo e o link', () => {
    expect(idaEVolta(doc(p(t('a '), t('negrito', 'negrito'), t(' e '), t('itálico', 'italico'), t(' e '), t('sub', 'sublinhado'), t(' e '), t('risco', 'riscado'))))).toBe(
      'a **negrito** e *itálico* e <u>sub</u> e ~~risco~~',
    );
    expect(idaEVolta(doc(p(t('use '), t('npm `x`', 'codigo'))))).toBe('use `` npm `x` ``');
    expect(idaEVolta(doc(p(t('o '), t('site', 'link:https://ekfrase.com/ação'), t(' e '), t('https://ekfrase.com', 'link:https://ekfrase.com'))))).toBe(
      'o [site](https://ekfrase.com/ação) e <https://ekfrase.com>',
    );
    idaEVolta(doc(p(t('com espaço', 'link:https://x.com/a b(c)'))));
    idaEVolta(doc(p(t('tudo', 'negrito', 'italico', 'sublinhado', 'riscado'), t(' junto'))));
    idaEVolta(doc(p(t('a', 'italico'), t('b', 'negrito'), t('c', 'italico'))));
    idaEVolta(doc(h(1, t('Título '), t('forte', 'negrito'))));
  });

  it('o texto que parece marcação continua texto', () => {
    for (const linha of ['# não é título', '- não é lista', '* nem esta', '+ nem esta', '1. nem numerada', '2026) também não', '> nem citação', '---', '***', '_ _ _', '```', '~~~', '<!-- -->', '[ ] não é caixinha', '<u>não</u> é sublinhado', 'a &amp; b', 'C:\\pasta\\*', '| a | b |', '    quatro espaços', '\tcom tab', '  # dois espaços', '<https://x.com>', 'fim com #', '*a* _b_ ~~c~~ `d`'])
      idaEVolta(doc(p(t(linha))));
    idaEVolta(doc(h(1, t('C #'))));
    idaEVolta(doc(h(2, t(' espaço nas pontas '))));
    idaEVolta(doc(lista('tracos', [item(p(t('[ ] não é caixinha'))), item(p(t('# x')))])));
    idaEVolta(doc(p(t('   '))));
  });
});

describe('N1: as notas de antes (formato 1) viram o rico', () => {
  const antigas = [
    '# Lista do mercado\nqueijo e pão',
    '# Compras\n- [ ] pão\n\n| item | qtd |\n| --- | --: |\n| ovo | 12 |',
    '\n\n# Compras da semana\n- [ ] pão\n- [x] **leite**\n',
    'Reunião\nA pauta tem orçamento',
    'Segredo\nA senha do cofre é 1234',
    '| Nome | Idade |\n|---|---|\n| Ana | 30 |',
    'Antes\n\n| a | b |\n|---|---|\n| 1 | 2 |\n\nDepois',
    '1. um\n2. dois\n\n   continua o dois\n3. três',
    '- a\n  - b\n    - c\n- d',
    '* a\n+ b\n- c',
    '```\ncódigo **sem** marca\n```\ndepois',
    '```js\nsem fim',
    '#### quatro\n##### cinco',
    '> citação\ncolada',
    'linha com espaço no fim  \n\ttab no começo',
    '[link](https://ekfrase.com) e <https://ekfrase.com> e ![imagem](a.png) e [mau](javascript:alert(1))',
  ];

  it('linha a linha: o título, as linhas vazias, as caixinhas e a tabela', () => {
    const d = markdownParaRico('# Lista do mercado\nqueijo e pão\n\n- [ ] pão\n- [x] **leite**\n\n| item | qtd |\n| --- | --: |\n| ovo | 12 |');
    expect(d.childCount).toBe(6);
    expect(d.child(0).type.name).toBe('titulo');
    expect(d.child(1).textContent).toBe('queijo e pão');
    expect(d.child(2).childCount).toBe(0);
    const cx = d.child(3);
    expect(cx.attrs).toMatchObject({ tipo: 'tracos' });
    expect(cx.child(0).type.name).toBe('caixa');
    expect(cx.child(1).attrs['feita']).toBe(true);
    expect(cx.child(1).firstChild!.firstChild!.marks.map((m) => m.type.name)).toEqual(['negrito']);
    const tab = d.child(5);
    expect(tab.type.name).toBe('tabela');
    expect(tab.child(0).child(1).attrs['alinhamento']).toBe('direita');
    expect(textoPlano(d)).toBe('Lista do mercado\nqueijo e pão\n\npão\nleite\n\nitem qtd\novo 12');
  });

  it('cada nota de antes: o texto inteiro fica, e a segunda volta é igual à primeira', () => {
    for (const md of antigas) {
      const d = markdownParaRico(md);
      d.check();
      const m = ricoParaMarkdown(d);
      expect(markdownParaRico(m).eq(d)).toBe(true);
      // nenhuma palavra some
      const palavras = (x: string) => x.match(/[\p{L}\d]+/gu) ?? [];
      const plano = textoPlano(d);
      for (const w of palavras(md.replace(/\b(https|javascript|png|js)\b/g, ''))) expect(plano.includes(w) || m.includes(w)).toBe(true);
    }
  });

  it('o link que roda código continua texto; o que não está no esquema, também', () => {
    const d = markdownParaRico('[mau](javascript:alert(1)) ![img](a.png)');
    expect(d.textContent).toBe('[mau](javascript:alert(1)) ![img](a.png)');
    expect(d.firstChild!.firstChild!.marks).toEqual([]);
  });
});

describe('N1: o JSON de fora', () => {
  it('conferido contra o esquema; o que não serve vira texto (ou null, estrito)', () => {
    const bom = doc(h(1, t('Oi')), p(t('x', 'negrito'))).toJSON();
    expect(docDeJson(bom)!.eq(doc(h(1, t('Oi')), p(t('x', 'negrito'))))).toBe(true);
    const ruins = [
      { type: 'doc', content: [] },
      { type: 'doc', content: [{ type: 'titulo', attrs: { nivel: 9 }, content: [{ type: 'text', text: 'nove' }] }] },
      { type: 'doc', content: [{ type: 'paragrafo', content: [{ type: 'text', text: 'perigo', marks: [{ type: 'link', attrs: { href: 'javascript:x' } }] }] }] },
      { type: 'doc', content: [{ type: 'imagem', content: [{ type: 'text', text: 'futuro' }] }] },
      { type: 'paragrafo' },
      'lixo',
      null,
    ];
    for (const r of ruins) {
      expect(docDeJson(r, { estrito: true })).toBeNull();
      const brando = docDeJson(r)!;
      brando.check();
    }
    expect(textoPlano(docDeJson(ruins[1])!)).toBe('nove');
    expect(textoPlano(docDeJson(ruins[2])!)).toBe('perigo');
    expect(textoPlano(docDeJson(ruins[3])!)).toBe('futuro');
  });
});

describe('N1: o sorteio (muitos documentos misturados vão e voltam)', () => {
  /** Um sorteio repetível (mulberry32). */
  function sorteio(semente: number) {
    let a = semente;
    const r = () => {
      a = (a + 0x6d2b79f5) | 0;
      let x = Math.imul(a ^ (a >>> 15), 1 | a);
      x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x;
      return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
    };
    const um = <T>(l: readonly T[]): T => l[Math.floor(r() * l.length)]!;
    return { r, um };
  }
  const PEDACOS = ['casa', 'ação', '1.', '#', '*', '_', '~', '`', '[', ']', '(', ')', '<', '>', '&amp;', '|', '\\', '!', '-', '+', '😀', 'x_y', '**', '<u>', 'http://a.b'];
  const MARCAS = ['negrito', 'italico', 'sublinhado', 'riscado'];

  it('500 documentos', () => {
    const { r, um } = sorteio(20261217);
    const palavra = () => (r() < 0.6 ? um(['casa', 'ação', 'pão', 'x', 'nota', 'Ekfrase']) : um(PEDACOS));
    const linha = (marcas = true): No[] => {
      const nos: No[] = [];
      const n = 1 + Math.floor(r() * 5);
      for (let i = 0; i < n; i++) {
        if (i > 0) nos.push(t(' '));
        if (marcas && r() < 0.3) {
          // a marca abre e fecha em letras (os limites conhecidos ficam de fora)
          const ms = MARCAS.filter(() => r() < 0.4);
          nos.push(t(`a${palavra()}b`, ...(ms.length ? ms : ['negrito'])));
        } else if (marcas && r() < 0.08) nos.push(t('cod`igo', 'codigo'));
        else if (marcas && r() < 0.05) nos.push(t('aqui', 'link:https://ekfrase.com/a(b)'));
        else nos.push(t(palavra()));
      }
      return nos;
    };
    const bloco = (fundo: number): No => {
      const x = r();
      if (x < 0.35) return p(...(r() < 0.15 ? [] : linha()));
      if (x < 0.45) return h(1 + Math.floor(r() * 3), ...linha());
      if (x < 0.5) return s.node('fixo', null, r() < 0.5 ? [t('a\n```\n  b')] : []);
      if (x < 0.53) return s.node('regua');
      if (x < 0.6 && fundo < 2) return s.node('citacao', null, Array.from({ length: 1 + Math.floor(r() * 3) }, () => bloco(fundo + 1)));
      if (x < 0.85 && fundo < 3) {
        const tipo = um(['marcadores', 'tracos', 'numerada']);
        const itens = Array.from({ length: 1 + Math.floor(r() * 3) }, () => {
          const filhos = [p(...linha()), ...Array.from({ length: Math.floor(r() * 2) }, () => bloco(fundo + 1))];
          return r() < 0.3 ? caixa(r() < 0.5, ...filhos) : item(...filhos);
        });
        return lista(tipo, itens, tipo === 'numerada' ? Math.floor(r() * 20) : 1);
      }
      const cols = 1 + Math.floor(r() * 3);
      const al = Array.from({ length: cols }, () => um(['esquerda', 'centro', 'direita', null]));
      const lin = (tipo: 'cabeca' | 'celula') => s.node('linha', null, al.map((a) => s.node(tipo, { alinhamento: a }, r() < 0.2 ? [] : [t(`c${palavra()}d`)])));
      return s.node('tabela', null, [lin('cabeca'), ...Array.from({ length: Math.floor(r() * 3) }, () => lin('celula'))]);
    };
    for (let k = 0; k < 500; k++) idaEVolta(doc(...Array.from({ length: 1 + Math.floor(r() * 6) }, () => bloco(0))));
  });
});
