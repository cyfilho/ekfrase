// SPDX-License-Identifier: MPL-2.0

/**
 * AP-3: o que as telas do ciclo dizem (`packages/interface/src/ciclo-textos.ts`), com os textos de verdade dos dois idiomas.
 * As telas em si, no navegador: `packages/interface/conferir/ciclo/roteiro.ts`.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { criarTradutor } from '../packages/nucleo/src/index.ts';
import { coisaDoApp, horasQueFaltam, juntarLotes, sumiu, textoDaPergunta, textoDoPrazo } from '../packages/interface/src/ciclo-textos.ts';
import type { DetalhesDaPergunta, NaLixeira, Pergunta } from '../packages/sincronia/src/index.ts';

const HORA = 3_600_000;
const T0 = Date.UTC(2026, 11, 25, 15, 0);
const ler = (idioma: string) => Object.fromEntries(Object.entries(JSON.parse(readFileSync(new URL(`../locales/${idioma}/nucleo.json`, import.meta.url), 'utf8')) as Record<string, string>).map(([k, v]) => [`nucleo.${k}`, v]));
const tr = criarTradutor({ 'pt-BR': ler('pt-BR'), en: ler('en') });
const t = tr.t;

const base: Pergunta = { fim: 'f1', aparelho: 'cel', doc: 'd', espaco: 'e', app: 'notas', nome: 'O porto', tipo: 'conflito', manter: 'restaurar', porque: 'editou', quando: T0 };
const detalhes: DetalhesDaPergunta = { apagou: { aparelho: 'pc', pessoa: 'ana', quando: T0 - 10 * HORA }, restaurou: null, editado: T0 - 5 * HORA };
const nomes = { aparelhos: { pc: 'Notebook', cel: 'iPhone', tab: 'Tablet' }, pessoas: { bia: 'Bia' } };
const dizer = (p: Partial<Pergunta> = {}, d: Partial<DetalhesDaPergunta> = {}, n: typeof nomes | object = nomes) =>
  textoDaPergunta({ t, idioma: 'pt-BR', pergunta: { ...base, ...p }, detalhes: { ...detalhes, ...d }, nomes: n, eu: 'ana' });
/** Nenhuma chave nem parâmetro sobrou no texto. */
const inteiro = (x: string) => expect(x).not.toMatch(/nucleo\.|\{\w+\}|undefined/);

describe('"Resolver conflitos": o texto certo para cada caso', () => {
  it('a mesma pessoa apagou num aparelho e voltou a editar noutro (o texto do Alcy)', () => {
    const { pergunta, dica } = dizer();
    expect(pergunta).toMatch(/^Você apagou “O porto” no aparelho “Notebook” em .+, mas voltou a editá-lo neste aparelho \(“iPhone”\) em .+\. Manter ou apagar definitivamente\?$/);
    expect(dica).toContain('volta em todos os aparelhos');
    inteiro(pergunta);
  });

  it('a edição é de antes de apagar (o aparelho estava sem internet): não diz "voltou a editar"', () => {
    const { pergunta } = dizer({}, { editado: T0 - 20 * HORA });
    expect(pergunta).toContain('sem ver o que tinha escrito neste aparelho');
    expect(pergunta).not.toContain('voltou');
  });

  it('outra pessoa apagou: diz quem, e "Outra pessoa" quando não se sabe o nome', () => {
    const bia = { apagou: { aparelho: 'x', pessoa: 'bia', quando: T0 } };
    expect(dizer({}, bia).pergunta).toMatch(/^Bia apagou “O porto”/);
    expect(dizer({}, bia, {}).pergunta).toMatch(/^Outra pessoa apagou “O porto”.*neste aparelho em/);
  });

  it('outro aparelho já tinha restaurado', () => {
    expect(dizer({ porque: 'restaurado', manter: 'novo' }, { restaurou: 'tab' })).toMatchObject({ pergunta: expect.stringContaining('depois restaurado no aparelho “Tablet”'), dica: expect.stringContaining('cópia nova') });
    expect(dizer({ porque: 'restaurado' }).pergunta).toContain('depois restaurado em outro aparelho');
  });

  it('quem apagou já saiu do espaço; o aparelho da própria pessoa que saiu da conta', () => {
    expect(dizer({ porque: 'saiu' }, { apagou: { aparelho: 'x', pessoa: 'bia', quando: T0 } }).pergunta).toMatch(/^Bia apagou .*já não tem permissão/);
    expect(dizer({ porque: 'saiu' }, { apagou: { aparelho: 'tab', pessoa: null, quando: T0 } }).pergunta).toContain('no aparelho “Tablet”, que já saiu da sua conta');
    expect(dizer({ porque: 'saiu' }, { apagou: { aparelho: 'x', pessoa: null, quando: T0 } }).pergunta).toMatch(/^Outra pessoa/);
  });

  it('uma ponte de antes apagou sem um fim assinado, e o documento não tem nome', () => {
    const { nome, pergunta } = dizer({ nome: '', manter: 'novo' }, { apagou: null });
    expect(nome).toBe('Documento sem nome');
    expect(pergunta).toContain('ainda não tinha subido para a nuvem');
  });

  it('a cópia do coautor chama a coisa pelo nome dela: a história, o mundo', () => {
    const p = { tipo: 'perguntar-copia', manter: null, porque: null } as const;
    const bia = { apagou: { aparelho: 'x', pessoa: 'bia', quando: T0 } };
    expect(dizer({ ...p, app: 'writer' }, bia).pergunta).toMatch(/^Bia apagou a história “O porto”/);
    expect(dizer({ ...p, app: 'maker' }, bia).pergunta).toMatch(/^Bia apagou o mundo “O porto”/);
    expect(dizer({ ...p, app: 'teste' }, bia).pergunta).toMatch(/^Bia apagou “O porto”/);
    expect(['writer', 'maker', 'notas'].map(coisaDoApp)).toEqual(['historia', 'mundo', 'outro']);
  });

  it('nenhum texto fica com um pedaço por preencher, nos dois idiomas', () => {
    for (const idioma of ['pt-BR', 'en'] as const) {
      tr.trocarIdioma(idioma);
      for (const porque of ['editou', 'restaurado', 'saiu'] as const)
        for (const pessoa of ['ana', 'bia', null])
          for (const editado of [T0, T0 - 90 * HORA, null])
            for (const aparelho of ['pc', 'x']) inteiro(dizer({ porque }, { editado, apagou: { aparelho, pessoa, quando: T0 - HORA } }).pergunta);
      for (const app of ['writer', 'maker', 'x']) for (const count of [1, 3]) inteiro(t(`nucleo.ciclo.apagar.escreveram.${coisaDoApp(app)}`, { count }));
    }
    tr.trocarIdioma('pt-BR');
    expect(t('nucleo.ciclo.apagar.escreveram.historia', { count: 3 })).toBe('3 pessoas escreveram nesta história e poderão guardar uma cópia.');
  });
});

describe('a lixeira', () => {
  const item = (doc: string, lote: string, quando: number, mais: Partial<NaLixeira> = {}): NaLixeira => ({ doc, espaco: 'e', app: 'writer', nome: doc, fim: `f-${doc}`, quando, lote, ...mais });

  it('o que foi apagado junto fica numa linha só, com o nome do primeiro', () => {
    const lotes = juntarLotes([item('cena-1', 'L', 5, { ordem: 1 }), item('capitulo', 'L', 5, { ordem: 0 }), item('nota', 'M', 9), item('outra-historia', 'L', 7, { espaco: 'e2' })]);
    expect(lotes.map((l) => [l.nome, [...l.docs].sort()])).toEqual([
      ['nota', ['nota']],
      ['outra-historia', ['outra-historia']],
      ['capitulo', ['capitulo', 'cena-1']],
    ]);
  });

  it('as horas que faltam das 48, para cima', () => {
    expect([0, 0.5, 1, 47, 47.5, 48, 50].map((h) => horasQueFaltam(T0, T0 + h * HORA))).toEqual([48, 48, 47, 1, 0, null, null]);
    // o relógio de quem apagou estava adiantado
    expect(horasQueFaltam(T0 + 5 * HORA, T0)).toBe(48);
    expect([textoDoPrazo(t, T0, T0 + 47 * HORA), textoDoPrazo(t, T0, T0 + 20 * HORA)]).toEqual(['sai de vez em 1 hora', 'sai de vez em 28 horas']);
  });
});

describe('o aparelho sumido', () => {
  const a = { criado: Date.UTC(2026, 0, 10), vistoEm: null as string | null, este: false };
  it('avisa depois de 365 dias, contando de quando apareceu ou, se nunca, de quando entrou', () => {
    const hoje = Date.UTC(2027, 11, 26, 15);
    expect(sumiu({ ...a, vistoEm: '2026-12-25 10:00:00' }, hoje)).toBe(true);
    expect(sumiu({ ...a, vistoEm: '2026-12-26 10:00:00' }, hoje)).toBe(false);
    expect(sumiu(a, hoje)).toBe(true);
    expect(sumiu({ ...a, criado: Date.UTC(2027, 5, 1) }, hoje)).toBe(false);
  });
  it('nunca avisa deste aparelho nem de um sem data nenhuma', () => {
    const hoje = Date.UTC(2030, 0, 1);
    expect(sumiu({ ...a, este: true }, hoje)).toBe(false);
    expect(sumiu({ ...a, criado: 0 }, hoje)).toBe(false);
  });
});
