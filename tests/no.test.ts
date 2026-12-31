// SPDX-License-Identifier: MPL-2.0

/**
 * O DESCRITOR DE NÓ (X13-7; `docs/protocolo/nos/`): os casos congelados (`casos.json`) e o que o `packages/identidade` faz com eles.
 *
 * Com `EKFRASE_GERAR_CASOS=1`, só neste arquivo, os casos são escritos de novo (só quando o formato mudar de propósito: é contrato).
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { bytesToHex, hexToBytes } from '@noble/hashes/utils.js';
import { describe, expect, it } from 'vitest';
import {
  assinar,
  assinarDescritor,
  bytesCanonicos,
  canonico,
  CONTEXTO_NO,
  descritorMaisNovo,
  identidadeDaSemente,
  lerDescritor,
  noAberto,
  noVencido,
  paraBase64url,
  publicasParaJson,
  VALIDADE_DO_DESCRITOR,
  type DadosDoNo,
  type JanelaDoNo,
  type ValorCanonico,
} from '../packages/identidade/src/index.ts';

const ARQUIVO = new URL('../docs/protocolo/nos/casos.json', import.meta.url);
const T = 1_798_700_000_000;
const DIA = 86_400_000;
const semente = (b: number) => new Uint8Array(32).map((_, i) => (b + i) & 0xff);

/** Um corpo qualquer, assinado de verdade: o que se recusa é a forma, não a assinatura. */
function assinado(b: number, corpo: Record<string, unknown>): Record<string, unknown> {
  return { ...corpo, assinatura: paraBase64url(assinar(identidadeDaSemente(semente(b)), CONTEXTO_NO, bytesCanonicos(corpo as ValorCanonico))) };
}

function gerar() {
  const escola: DadosDoNo = {
    nome: 'Escola Estadual João Guimarães',
    caminhos: [
      { tipo: 'http', rede: 'local', url: 'http://192.168.0.10:8080/' },
      { tipo: 'http', rede: 'internet', url: 'https://escola.exemplo/ekfrase/' },
      { tipo: 'reticulum', destino: '00112233445566778899aabbccddeeff' },
    ],
    servicos: ['guardar', 'repassar'],
    horario: [[600, 1320], [2040, 2760], [10020, 10080]],
    quando: T,
    validade: 30 * DIA,
  };
  const minimo: DadosDoNo = { nome: 'Nó', servicos: [], quando: T, validade: 1 };
  const no = (b: number) => identidadeDaSemente(semente(b));
  const base = { ...assinarDescritor(no(0x11), escola) } as Record<string, unknown>;
  const { assinatura: _, ...corpo } = base;
  const doFuturo = assinado(0x11, { ...corpo, caminhos: [{ tipo: 'laser', cor: 'verde', forca: 3 }, ...(corpo['caminhos'] as unknown[])], servicos: ['cozinhar', 'guardar'] });
  const validos = [
    { nome: 'uma escola', semente: 0x11, descritor: base },
    { nome: 'o mínimo', semente: 0x22, descritor: assinarDescritor(no(0x22), minimo) },
    { nome: 'um tipo de caminho e um serviço que esta versão não conhece', semente: 0x11, descritor: doFuturo },
    { nome: 'um campo a mais dentro de um caminho desconhecido', semente: 0x11, descritor: assinado(0x11, { ...corpo, caminhos: [{ tipo: 'http3', rede: 'x', url: 7, mais: [null, { a: true }] }] }) },
    { nome: 'a semana inteira numa janela', semente: 0x11, descritor: assinado(0x11, { ...corpo, horario: [[0, 10080]] }) },
    { nome: 'a validade de um ano e um dia', semente: 0x11, descritor: assinado(0x11, { ...corpo, ate: T + VALIDADE_DO_DESCRITOR }) },
  ].map((c) => {
    const l = lerDescritor(c.descritor);
    if (!l) throw new Error(`o caso "${c.nome}" não se lê`);
    return {
      nome: c.nome,
      semente: bytesToHex(semente(c.semente)),
      canonico: canonico(c.descritor as ValorCanonico),
      lido: { endereco: l.endereco, nome: l.nome, quando: l.quando, ate: l.ate, caminhos: l.caminhos, servicos: l.servicos, horario: l.horario, id: l.id },
    };
  });

  const recusados: { nome: string; descritor: unknown }[] = [];
  const r = (nome: string, muda: Record<string, unknown>) => recusados.push({ nome, descritor: assinado(0x11, { ...corpo, ...muda }) });
  const http = (url: unknown, rede: unknown = 'local') => ({ caminhos: [{ tipo: 'http', rede, url }] });
  recusados.push({ nome: 'o nome mexido depois de assinado', descritor: { ...base, nome: 'Outra escola' } });
  recusados.push({ nome: 'assinado por outro nó', descritor: { ...corpo, assinatura: assinado(0x22, corpo)['assinatura'] } });
  recusados.push({ nome: 'sem assinatura', descritor: corpo });
  recusados.push({ nome: 'a chave de cifrar trocada', descritor: { ...base, no: { assinar: publicasParaJson(no(0x11).publicas).assinar, cifrar: publicasParaJson(no(0x22).publicas).cifrar } } });
  r('v 2', { v: 2 });
  r('um campo a mais', { extra: null });
  r('um campo a mais nas chaves', { no: { ...(corpo['no'] as object), mais: 1 } });
  r('o nome vazio', { nome: '' });
  r('o nome com espaço na ponta', { nome: 'Escola ' });
  r('o nome com 61 letras', { nome: 'a'.repeat(61) });
  r('a validade de um dia a mais que um ano', { ate: T + VALIDADE_DO_DESCRITOR + 1 });
  r('vence antes de começar', { ate: T });
  r('a data negativa', { quando: -1 });
  r('17 caminhos', { caminhos: Array.from({ length: 17 }, (_x, i) => ({ tipo: 'http', rede: 'local', url: `http://10.0.0.${i + 1}/` })) });
  r('um caminho sem tipo', { caminhos: [{ url: 'https://a.exemplo/' }] });
  r('o tipo em maiúsculas', { caminhos: [{ tipo: 'HTTP', rede: 'local', url: 'http://10.0.0.1/' }] });
  r('um campo a mais num caminho conhecido', { caminhos: [{ tipo: 'reticulum', destino: '00112233445566778899aabbccddeeff', porta: 1 }] });
  r('o destino do Reticulum em maiúsculas', { caminhos: [{ tipo: 'reticulum', destino: '00112233445566778899AABBCCDDEEFF' }] });
  r('internet sem https', http('http://escola.exemplo/', 'internet'));
  r('uma rede que não existe', http('http://10.0.0.1/', 'vizinhança'));
  r('sem a barra do fim', http('http://10.0.0.1/ekfrase'));
  r('com usuário e senha', http('http://ana:segredo@10.0.0.1/'));
  r('com busca', http('http://10.0.0.1/?a=/'));
  r('com a busca vazia', http('http://10.0.0.1/?'));
  r('com #', http('http://10.0.0.1/#/'));
  r('o endereço em maiúsculas', http('http://ESCOLA.exemplo/'));
  r('a porta que já é a de sempre', http('http://10.0.0.1:80/'));
  r('outro protocolo', http('javascript:alert(1)/'));
  r('um arquivo do computador', http('file:///C:/'));
  r('um endereço com mais de 300 letras', http(`http://10.0.0.1/${'a'.repeat(300)}/`));
  r('os serviços fora de ordem', { servicos: ['repassar', 'guardar'] });
  r('um serviço repetido', { servicos: ['guardar', 'guardar'] });
  r('um serviço que não é texto', { servicos: [1] });
  r('17 serviços', { servicos: Array.from({ length: 17 }, (_x, i) => `s${String(i).padStart(2, '0')}`) });
  r('o horário vazio', { horario: [] });
  r('uma janela ao contrário', { horario: [[600, 500]] });
  r('uma janela sem tamanho', { horario: [[600, 600]] });
  r('as janelas fora de ordem', { horario: [[600, 700], [100, 200]] });
  r('duas janelas que se tocam', { horario: [[600, 700], [700, 800]] });
  r('uma janela depois da semana', { horario: [[10000, 10081]] });
  r('29 janelas', { horario: Array.from({ length: 29 }, (_x, i) => [i * 10, i * 10 + 5]) });
  r('mais de 8 KiB', { caminhos: [{ tipo: 'outro', texto: 'a'.repeat(8192) }] });

  // 2026-12-28 foi uma segunda-feira
  const SEGUNDA = Date.UTC(2026, 11, 28);
  const horas = (
    [
      ['sempre', null, 0],
      ['segunda, antes de abrir', [[600, 1320]], 599],
      ['no minuto em que abre', [[600, 1320]], 600],
      ['no último minuto', [[600, 1320]], 1319],
      ['no minuto em que fecha', [[600, 1320]], 1320],
      ['a segunda janela', [[600, 1320], [2040, 2760]], 2100],
      ['o fim do domingo', [[0, 60], [10020, 10080]], 10079],
      ['a segunda seguinte', [[0, 60], [10020, 10080]], 10080],
      ['a segunda seguinte, fechado', [[0, 60], [10020, 10080]], 10080 + 60],
    ] as [string, JanelaDoNo[] | null, number][]
  ).map(([nome, horario, minuto]) => ({ nome, horario, agora: SEGUNDA + minuto * 60_000 + 59_999, aberto: noAberto({ horario }, SEGUNDA + minuto * 60_000 + 59_999) }));

  return {
    versao: 1,
    nota: 'As sementes são de teste. `canonico` é o texto exato do descritor inteiro; `lido` é o que uma implementação tira dele. Os recusados têm a assinatura certa, menos os quatro primeiros.',
    contexto: CONTEXTO_NO,
    validos,
    recusados,
    horas,
  };
}

const gerando = process.env['EKFRASE_GERAR_CASOS'] === '1';
if (gerando) writeFileSync(ARQUIVO, `${JSON.stringify(gerar(), null, 1)}\n`);

describe.runIf(existsSync(ARQUIVO))('o descritor de nó: os casos congelados', () => {
  const casos = JSON.parse(readFileSync(ARQUIVO, 'utf8')) as ReturnType<typeof gerar>;

  it('os que valem dão sempre o mesmo', () => {
    expect(casos.validos.length).toBeGreaterThan(4);
    for (const c of casos.validos) {
      const d = JSON.parse(c.canonico) as ValorCanonico;
      expect(canonico(d), c.nome).toBe(c.canonico);
      const { publicas, ...lido } = lerDescritor(d)!;
      expect(lido, c.nome).toEqual(c.lido);
      expect(publicas).toEqual(identidadeDaSemente(hexToBytes(c.semente)).publicas);
    }
  });

  it('os tortos não valem', () => {
    expect(casos.recusados.length).toBeGreaterThan(35);
    for (const c of casos.recusados) expect(lerDescritor(c.descritor), c.nome).toBeNull();
  });

  it('as horas em que ele atende', () => {
    expect(casos.horas.map((h) => h.aberto)).toEqual([true, false, true, true, false, true, true, true, false]);
    for (const h of casos.horas) expect(noAberto(h, h.agora), h.nome).toBe(h.aberto);
  });

  it('refeitos, são os mesmos do arquivo', () => {
    expect(JSON.parse(JSON.stringify(gerar()))).toEqual(casos);
  });
});

describe('o descritor de nó', () => {
  const eu = identidadeDaSemente(semente(0x33));
  const dados: DadosDoNo = { nome: 'Nó', servicos: ['repassar', 'guardar'], quando: T, validade: DIA };

  it('dado de fora de qualquer jeito é `null`, nunca exceção', () => {
    const certo = assinarDescritor(eu, dados);
    expect(lerDescritor(certo)).not.toBeNull();
    const fundo: unknown[] = [];
    let p = fundo;
    for (let i = 0; i < 50_000; i++) p.push((p = []));
    for (const x of [undefined, null, 1, 'x', [], {}, new Map(), { ...certo, no: null }, { ...certo, quando: 1.5 }, { ...certo, nome: '\u0000' }, { ...certo, caminhos: { length: 1 } }, { ...certo, horario: [[0]] }, { ...certo, caminhos: [{ tipo: 'fundo', fundo }] }])
      expect(lerDescritor(x)).toBeNull();
  });

  it('quem assina errado ouve na hora', () => {
    expect(assinarDescritor(eu, dados).servicos).toEqual(['guardar', 'repassar']);
    for (const torto of [{ nome: '' }, { validade: 0 }, { validade: VALIDADE_DO_DESCRITOR + 1 }, { horario: [] }, { caminhos: [{ tipo: 'http', rede: 'internet', url: 'http://a.exemplo/' }] }] as Partial<DadosDoNo>[])
      expect(() => assinarDescritor(eu, { ...dados, ...torto })).toThrow(RangeError);
  });

  it('entre dois do mesmo nó vale o mais novo, e o empate se resolve igual dos dois lados', () => {
    const ler = (mais: Partial<DadosDoNo>, quem = eu) => lerDescritor(assinarDescritor(quem, { ...dados, ...mais }))!;
    const [a, b, c] = [ler({}), ler({ quando: T + 1 }), ler({ nome: 'Outro nome' })];
    expect(descritorMaisNovo(a, b)).toBe(b);
    expect(descritorMaisNovo(b, a)).toBe(b);
    expect(descritorMaisNovo(a, c)).toBe(descritorMaisNovo(c, a));
    expect(descritorMaisNovo(a, ler({}, identidadeDaSemente(semente(0x44))))).toBeNull();
    expect([noVencido(a, T + DIA - 1), noVencido(a, T + DIA)]).toEqual([false, true]);
  });
});
