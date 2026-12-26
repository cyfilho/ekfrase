// SPDX-License-Identifier: MPL-2.0

/**
 * Os CASOS CONGELADOS do marco da saída e dos dois ramos da lista (`docs/protocolo/membros/casos-marco.json`, `npm run
 * conformidade`; README de membros §8 e §9): duas listas inteiras com marcos (`v: 1` e `v: 2`), quem falta depois de cada entrada,
 * até onde vale o que cada aparelho escreveu, as entradas recusadas, qual ramo fica e quem responde por um convite vencido. O `packages/sincronia` (o app e o Servidor
 * Ekfrase) e a ponte em PHP dão as mesmas respostas.
 *
 * Com `EKFRASE_GERAR_CASOS=1`, só neste arquivo, os casos são escritos de novo (só quando o formato mudar de propósito: é contrato).
 */
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { apresentarAparelho, bytesCanonicos, EPOCAS_POR_GERACAO, identidadeDaSemente, paraBase64url, publicasParaJson } from '../packages/identidade/src/index.ts';
import {
  cabeNoRegistro,
  codigoDoSegredo,
  docNoMarco,
  escolherRamo,
  faltaMarco,
  idDaEntrada,
  lerMarco,
  lerRegistro,
  limiteDe,
  montarEntrada,
  montarEntradaComArvore,
  montarMarco,
  nomeDoEspacoDe,
  provaDe,
  quantasValem,
  relerRegistroGuardado,
  SEQ_NO_MARCO,
  type CamposDaEntrada,
  type EntradaDeMembros,
  type EstadoDosMembros,
  type LinhaDoMarco,
  type Papel,
  type PassoDaLista,
} from '../packages/sincronia/src/index.ts';
import { bytesToHex } from '@noble/hashes/utils.js';

const ARQUIVO = new URL('../docs/protocolo/membros/casos-marco.json', import.meta.url);
const semente = (n: number, b: number) => new Uint8Array(n).map((_, i) => (b + i) & 0xff);

interface Recusada {
  nome: string;
  lista: 'v1' | 'v2';
  ate: number;
  entrada: unknown;
  erro: string;
}
interface CasoDeLimite {
  lista: 'v1' | 'v2';
  ate: number;
  pessoa: string;
  aparelho: string;
  doc: string;
  /** `null` = não há limite. */
  limite: [seq: number, prova: string] | null;
}

function gerar() {
  const pessoa = (b: number) => identidadeDaSemente(semente(16, b));
  const ap = (b: number) => identidadeDaSemente(semente(32, b));
  const gente = { ana: pessoa(0x15), bia: pessoa(0x26), caio: pessoa(0x37), davi: pessoa(0x48) };
  const aparelhos = { ana: ap(0x55), bia: ap(0x65), caio: ap(0x75), davi: ap(0x85) };
  type Nome = keyof typeof gente;
  const quem = (n: Nome) => ({ identidade: aparelhos[n], certificado: apresentarAparelho(gente[n], aparelhos[n], `PC de ${n}`, 1_796_000_000_000) });
  const q = { ana: quem('ana'), bia: quem('bia'), caio: quem('caio'), davi: quem('davi') };
  const pub = (n: Nome) => publicasParaJson(gente[n].publicas);
  const sal = paraBase64url(semente(16, 0x95));
  const espaco = nomeDoEspacoDe(gente.ana.endereco, sal) as string;
  const T = 1_798_200_000_000;
  const ate = T + 86_400_000;
  const segredo = (i: number) => semente(32, 0xa0 + i);
  const ponta = (l: readonly EntradaDeMembros[]) => (l.length ? { n: l.length, id: idDaEntrada(l.at(-1)!) } : null);
  type Acao = EntradaDeMembros['acao'];
  const montar = (v: 1 | 2, l: readonly EntradaDeMembros[], de: Nome, acao: Acao, c: CamposDaEntrada, quando = T + l.length * 1000) =>
    (v === 1 ? montarEntrada : montarEntradaComArvore)(q[de], espaco, ponta(l), acao as never, c as never, quando) as EntradaDeMembros;
  const CAIXA = paraBase64url(semente(80, 0xe7));
  const ent = (n: Nome, escopo: string, epoca: number) => ({ para: gente[n].endereco, escopo, epoca, geracao: 1, caixa: CAIXA });

  const [D1, D2] = ['019f0000-0000-4000-8000-000000000001', '019f0000-0000-4000-8000-000000000002'];
  const TAG = '0011223344556677';
  const CAP = `cap:${TAG}`;
  const [CENA, COM] = [`k.${TAG}.${D2}`, `c.${TAG}.${D2}`];
  /** O fim de uma cadeia, com um id qualquer mas fixo. */
  const cadeia = (n: Nome, doc: string, seq: number) => ({ doc, aparelho: aparelhos[n].endereco, seq, id: paraBase64url(semente(32, seq * 7 + doc.length)) });
  const provaDa = (n: Nome, doc: string, seq: number) => provaDe(cadeia(n, doc, seq).id);

  // a lista v: 1
  const v1: EntradaDeMembros[] = [];
  const um = (de: Nome, acao: Acao, c: CamposDaEntrada) => void v1.push(montar(1, v1, de, acao, c));
  const entra1 = (n: Nome, papel: Papel, i: number) => {
    um('ana', 'convite', { papel, codigo: codigoDoSegredo(segredo(i)), ate });
    um(n, 'aceita', { pessoa: pub(n), papel, alvo: v1.length, segredo: paraBase64url(segredo(i)) });
  };
  const g = EPOCAS_POR_GERACAO;
  um('ana', 'dono', { pessoa: pub('ana'), papel: 'dono', sal, epoca: 0 });
  entra1('bia', 'editor', 0);
  entra1('caio', 'editor', 1);
  um('ana', 'sai', { pessoa: pub('bia'), epoca: g }); // 6
  um('ana', 'marco', { marco: montarMarco(espaco, [cadeia('bia', D1, 3), cadeia('bia', D2, 1)]) }); // 7
  entra1('bia', 'editor', 2); // 8 e 9: voltou
  um('ana', 'sai', { pessoa: pub('bia'), epoca: g + 1 }); // 10
  um('ana', 'sai', { pessoa: pub('caio'), epoca: g + 2 }); // 11
  um('ana', 'marco', { marco: montarMarco(espaco, [cadeia('bia', D1, 9)]) }); // 12: cobre os dois

  // a lista v: 2, com um capítulo que se fecha
  const v2: EntradaDeMembros[] = [];
  const dois = (de: Nome, acao: Acao, c: CamposDaEntrada) => void v2.push(montar(2, v2, de, acao, c));
  const entra2 = (n: Nome, papel: Papel, escopos: string[], i: number) => {
    dois('ana', 'convite', { papel, escopos, codigo: codigoDoSegredo(segredo(i)), ate });
    dois(n, 'aceita', { pessoa: pub(n), papel, escopos, alvo: v2.length, segredo: paraBase64url(segredo(i)) });
  };
  dois('ana', 'dono', { pessoa: pub('ana'), papel: 'dono', sal, epoca: g });
  entra2('bia', 'admin', ['*'], 3);
  entra2('caio', 'escritor', ['*'], 4);
  entra2('davi', 'escritor', ['capa', CAP], 5);
  dois('bia', 'escopo', { escopo: CAP, fechado: true, epoca: g + 1, chaves: [ent('ana', CAP, g + 1), ent('bia', CAP, g + 1), ent('davi', CAP, g + 1)] }); // 8
  dois('bia', 'marco', { marco: montarMarco(espaco, [cadeia('caio', CENA, 2), cadeia('davi', CENA, 5)]) }); // 9
  dois('ana', 'papel', { pessoa: pub('davi'), papel: 'escritor', escopos: ['capa'] }); // 10: o Davi perde o capítulo, e o marco dele cai
  dois('ana', 'marco', { marco: montarMarco(espaco, [cadeia('caio', CENA, 2), cadeia('davi', CENA, 8)]) }); // 11
  dois('ana', 'sai', { pessoa: pub('caio'), epoca: g + 2 }); // 12
  dois('davi', 'sair', { pessoa: pub('davi') }); // 13
  dois('ana', 'marco', { marco: montarMarco(espaco, [cadeia('caio', D1, 4)]) }); // 14
  dois('ana', 'escopo', { escopo: CAP, fechado: false, epoca: g + 3 }); // 15

  const limites: CasoDeLimite[] = [];
  const lim = (lista: 'v1' | 'v2', ateN: number, n: Nome, doc: string, seq: number | null) =>
    limites.push({ lista, ate: ateN, pessoa: gente[n].endereco, aparelho: aparelhos[n].endereco, doc, limite: seq === null ? null : [seq, seq === 0 ? '' : provaDa(n, doc, seq)] });
  lim('v1', 6, 'bia', D1, null); // saiu, e o marco ainda não veio
  lim('v1', 7, 'bia', D1, 3);
  lim('v1', 7, 'bia', D2, 1);
  lim('v1', 7, 'bia', 'outro-documento', 0);
  lim('v1', 7, 'caio', D1, null);
  lim('v1', 7, 'ana', D1, null);
  lim('v1', 9, 'bia', D1, null); // voltou: sem limite
  lim('v1', 10, 'bia', D1, null); // saiu de novo: o marco de antes não vale mais
  lim('v1', 12, 'bia', D1, 9);
  lim('v1', 12, 'bia', D2, 0);
  lim('v1', 12, 'caio', D1, 0);
  lim('v2', 8, 'caio', CENA, null);
  lim('v2', 9, 'caio', CENA, 2);
  lim('v2', 9, 'caio', COM, 0);
  lim('v2', 9, 'caio', D1, null); // o esqueleto não é do capítulo
  lim('v2', 9, 'davi', CENA, null); // tem o capítulo pelo nome
  lim('v2', 9, 'bia', CENA, null);
  lim('v2', 9, 'ana', CENA, null);
  lim('v2', 10, 'caio', CENA, null); // o marco do capítulo caiu e espera outro
  lim('v2', 11, 'davi', CENA, 8);
  lim('v2', 12, 'caio', CENA, 2); // saiu sem marco, mas o do capítulo vale
  lim('v2', 12, 'caio', D1, null);
  lim('v2', 14, 'caio', D1, 4);
  lim('v2', 14, 'caio', CENA, 0); // o da saída manda
  lim('v2', 14, 'davi', D1, 0);
  lim('v2', 15, 'davi', CENA, 0);

  const recusadas: Recusada[] = [];
  const r = (nome: string, lista: 'v1' | 'v2', ateN: number, entrada: unknown, erro: string) => recusadas.push({ nome, lista, ate: ateN, entrada, erro });
  const marco = (v: 1 | 2, ateN: number, de: Nome, linhas: readonly LinhaDoMarco[] = []) => montar(v, (v === 1 ? v1 : v2).slice(0, ateN), de, 'marco', { marco: linhas });
  const certo = marco(1, 6, 'ana', montarMarco(espaco, [cadeia('bia', D1, 3), cadeia('bia', D2, 1)]));
  const linhas = certo.marco!;
  const [x, y] = [linhas[0]!, linhas[1]!];
  const com = (m: unknown) => ({ ...certo, marco: m });
  r('ninguém saiu', 'v1', 5, marco(1, 5, 'ana'), 'regra');
  r('já tem marco', 'v1', 7, marco(1, 7, 'ana'), 'regra');
  r('um editor assina', 'v1', 6, marco(1, 6, 'caio'), 'quem');
  r('quem saiu assina', 'v1', 6, marco(1, 6, 'bia'), 'quem');
  r('a tabela mexida depois de assinada', 'v1', 6, com([x]), 'assinatura');
  r('fora de ordem', 'v1', 6, com([y, x]), 'formato');
  r('a mesma linha duas vezes', 'v1', 6, com([x, x]), 'formato');
  r('seq 0', 'v1', 6, com([[x[0], x[1], 0, x[3]]]), 'formato');
  r('seq acima de 2^24', 'v1', 6, com([[x[0], x[1], SEQ_NO_MARCO + 1, x[3]]]), 'formato');
  r('seq que não é inteiro', 'v1', 6, com([[x[0], x[1], '3', x[3]]]), 'formato');
  r('a prova curta', 'v1', 6, com([[x[0], x[1], x[2], x[3].slice(1)]]), 'formato');
  r('a prova em maiúsculas', 'v1', 6, com([[x[0], x[1], x[2], 'ABCDEF0123456789']]), 'formato');
  r('o documento sem o resumo', 'v1', 6, com([[D1, x[1], x[2], x[3]]]), 'formato');
  r('o aparelho que não é um endereço', 'v1', 6, com([[x[0], 'bia', x[2], x[3]]]), 'formato');
  r('a linha com um campo a mais', 'v1', 6, com([[...x, 0]]), 'formato');
  r('marco que não é uma lista', 'v1', 6, com('nada'), 'formato');
  r('a ação marco sem a tabela', 'v1', 6, (({ marco: _, ...resto }) => resto)(certo as unknown as Record<string, unknown>), 'formato');
  r('a tabela noutra ação', 'v1', 6, { ...montar(1, v1.slice(0, 6), 'ana', 'epoca', { epoca: g + 5 }), marco: [] }, 'formato');
  r('um campo de outra ação junto', 'v1', 6, { ...certo, epoca: g + 5 }, 'formato');
  r('v: 2 sem o campo arvore', 'v2', 8, (({ arvore: _, ...resto }) => resto)(marco(2, 8, 'ana') as unknown as Record<string, unknown>), 'formato');
  r('v: 2 com a árvore 2', 'v2', 8, { ...marco(2, 8, 'ana'), arvore: 2 }, 'formato');
  r('um coautor assina', 'v2', 8, marco(2, 8, 'caio'), 'quem');
  r('nada pendente na v: 2', 'v2', 9, marco(2, 9, 'bia'), 'regra');
  r('v: 1 numa lista v: 2', 'v2', 8, montarEntrada(q.ana, espaco, ponta(v2.slice(0, 8)), 'marco', { marco: [] }, T), 'regra');

  // os ramos: todos saem das 7 primeiras entradas da lista v: 2 (a Ana, a Bia administradora, o Caio e o Davi)
  const base = v2.slice(0, 7);
  const seguir = (...passos: ((l: EntradaDeMembros[]) => EntradaDeMembros)[]) => passos.reduce<EntradaDeMembros[]>((l, f) => [...l, f(l)], [...base]).slice(base.length);
  const convite = (de: Nome, i: number) => (l: EntradaDeMembros[]) => montar(2, l, de, 'convite', { papel: 'leitor', escopos: ['capa'], codigo: codigoDoSegredo(segredo(i)), ate });
  const tira = (de: Nome, alvo: Nome, epoca: number) => (l: EntradaDeMembros[]) =>
    montar(2, l, de, 'sai', { pessoa: pub(alvo), epoca, chaves: de === 'ana' ? [] : [ent('ana', 'abertos', epoca), ent(de, 'abertos', epoca)] });
  const sai = (de: Nome) => (l: EntradaDeMembros[]) => montar(2, l, de, 'sair', { pessoa: pub(de) });
  const restos: Record<string, EntradaDeMembros[]> = {
    nada: [],
    dona: seguir(tira('ana', 'bia', g + 1)),
    donaMaior: seguir(tira('ana', 'bia', g + 1), convite('ana', 6)),
    administradora: seguir(convite('bia', 7), convite('bia', 8), convite('bia', 9)),
    administradoraEDona: seguir(convite('bia', 10), convite('ana', 11)),
    outroDaAdministradora: seguir(tira('bia', 'caio', g + 1)),
    membro: seguir(sai('davi')),
    membroEDona: seguir(sai('davi'), convite('ana', 12)),
  };
  const inteira = (n: string) => [...base, ...restos[n]!];
  const pares: { a: string; b: string; fica: 'a' | 'b' | 'igual'; comum: number }[] = [];
  const nomes = Object.keys(restos);
  for (const a of nomes) for (const b of nomes) if (a <= b) pares.push({ a, b, ...escolherRamo(inteira(a), inteira(b)) });

  // o convite vencido, numa lista que chega inteira: também a partir das 7 primeiras. O Davi guardou um link que não usou
  const vencidos: { nome: string; novas: EntradaDeMembros[]; agora: number; eu: string | null; traz: string | null; valem: number }[] = [];
  const link = (papel: Papel, i: number) => (l: EntradaDeMembros[]) => montar(2, l, 'ana', 'convite', { papel, escopos: ['*'], codigo: codigoDoSegredo(segredo(i)), ate });
  const entra = (n: Nome, papel: Papel, alvo: number, i: number) => (l: EntradaDeMembros[]) =>
    montar(2, l, n, 'aceita', { pessoa: pub(n), papel, escopos: ['*'], alvo, segredo: paraBase64url(segredo(i)) });
  const vencido = (nome: string, valem: number, novas: EntradaDeMembros[], o: { agora?: number; eu?: Nome; traz?: Nome } = {}) =>
    vencidos.push({ nome, novas, agora: o.agora ?? ate + 1, eu: o.eu ? gente[o.eu].endereco : null, traz: o.traz ? gente[o.traz].endereco : null, valem });
  const volta = (papel: Papel) => [link(papel, 20), sai('davi'), entra('davi', papel, 8, 20)];
  const [coautor, admin] = [seguir(...volta('escritor')), seguir(...volta('admin'))];
  vencido('no último instante', 3, coautor, { agora: ate });
  vencido('vencido, sem ninguém que responda', 2, coautor);
  vencido('quem só escreve a traz', 2, coautor, { traz: 'caio' });
  vencido('quem entrou a traz', 2, coautor, { traz: 'davi' });
  vencido('a administradora a traz', 3, coautor, { traz: 'bia' });
  vencido('a dona a traz', 3, coautor, { traz: 'ana' });
  vencido('no aparelho de quem entrou', 3, coautor, { eu: 'davi' });
  vencido('no aparelho de outra pessoa', 2, coautor, { eu: 'caio' });
  vencido('com uma entrada de quem só escreve em cima', 2, seguir(...volta('escritor'), sai('caio')));
  vencido('a mesma, no aparelho dele', 4, seguir(...volta('escritor'), sai('caio')), { eu: 'caio' });
  vencido('com uma entrada da administradora em cima', 4, seguir(...volta('escritor'), convite('bia', 21)));
  vencido('com uma entrada da dona em cima', 4, seguir(...volta('escritor'), convite('ana', 21)));
  vencido('entrou de administrador, e ele mesmo assina em cima', 2, seguir(...volta('admin'), convite('davi', 21)));
  vencido('entrou de administrador, e outra administradora assina em cima', 2, seguir(...volta('admin'), convite('bia', 21)));
  vencido('entrou de administrador, e a administradora a traz', 2, admin, { traz: 'bia' });
  vencido('entrou de administrador, e a dona a traz', 3, admin, { traz: 'ana' });
  const doisLinks = seguir(link('escritor', 20), link('escritor', 22), sai('davi'), sai('caio'), entra('davi', 'escritor', 8, 20), entra('caio', 'escritor', 9, 22), convite('bia', 21));
  vencido('dois convites, e a administradora em cima dos dois', 7, doisLinks);
  vencido('dois convites, sem a entrada dela', 4, doisLinks.slice(0, -1));
  vencido('nenhuma entrada nova', 0, []);

  const faltas = (l: readonly EntradaDeMembros[]) =>
    l.map((_, i) => {
      const s = lerRegistro(espaco, l.slice(0, i + 1));
      if (!s.ok || !s.estado) throw new Error(`a lista não confere na ${i + 1}: ${s.ok ? 'vazia' : s.erro}`);
      return faltaMarco(s.estado);
    });
  return {
    versao: 1,
    nota: 'As caixas das entregas e os ids das cadeias são bytes fixos: a lista não abre caixa nem vê envelope (README de membros §8 e §9).',
    pessoas: Object.fromEntries((Object.keys(gente) as Nome[]).map((n, i) => [n, { semente: bytesToHex(semente(16, 0x15 + i * 0x11)), endereco: gente[n].endereco, aparelho: aparelhos[n].endereco }])),
    espaco,
    sal,
    docNoMarco: [D1, D2, CENA, COM, 'história'].map((doc) => ({ doc, resumo: docNoMarco(espaco, doc) })),
    // `falta[i]`: quem está fora e os capítulos fechados sem marco depois da entrada i + 1
    listas: { v1: { registro: v1, ids: v1.map(idDaEntrada), falta: faltas(v1) }, v2: { registro: v2, ids: v2.map(idDaEntrada), falta: faltas(v2) } },
    limites,
    recusadas,
    // cada ramo é `comeco` e mais o `restos[nome]`
    ramos: { comeco: base.length, restos, pares },
    // `valem`: quantas das `novas` valem, depois das mesmas `ramos.comeco` primeiras (README de membros §9.4)
    vencidos,
  };
}

type Casos = ReturnType<typeof gerar>;
const casos = (): Casos => JSON.parse(readFileSync(ARQUIVO, 'utf8')) as Casos;
const texto = (x: unknown) => new TextDecoder().decode(bytesCanonicos(x as never));

describe('o marco da saída e os dois ramos: os casos congelados (docs/protocolo/membros/casos-marco.json)', () => {
  it('o arquivo existe (ou é gerado com EKFRASE_GERAR_CASOS=1) e o mesmo código dá os mesmos bytes', () => {
    const novo = gerar();
    if (process.env['EKFRASE_GERAR_CASOS'] === '1' || !existsSync(ARQUIVO)) writeFileSync(ARQUIVO, `${JSON.stringify(novo, null, 2)}\n`);
    expect(texto(casos())).toBe(texto(JSON.parse(JSON.stringify(novo))));
  });

  const estados = new Map<string, EstadoDosMembros>();
  const estado = (k: Casos, lista: 'v1' | 'v2', ate: number): EstadoDosMembros => {
    const chave = `${lista}:${ate}`;
    const ja = estados.get(chave);
    if (ja) return ja;
    const s = lerRegistro(k.espaco, k.listas[lista].registro.slice(0, ate));
    if (!s.ok || !s.estado) throw new Error(`${chave}: ${s.ok ? 'vazia' : s.erro}`);
    estados.set(chave, s.estado);
    return s.estado;
  };

  it('quem falta depois de cada entrada, e a releitura do servidor dá o mesmo', () => {
    const k = casos();
    for (const lista of ['v1', 'v2'] as const) {
      const { registro, ids, falta } = k.listas[lista];
      expect(registro.map((e) => idDaEntrada(e as EntradaDeMembros))).toEqual(ids);
      registro.forEach((_, i) => expect([lista, i + 1, faltaMarco(estado(k, lista, i + 1))]).toEqual([lista, i + 1, falta[i]]));
      expect(relerRegistroGuardado(k.espaco, registro)).toEqual(lerRegistro(k.espaco, registro));
    }
    // o que a lista de cima conta, dito por extenso
    const { ana: _, bia, caio, davi } = k.pessoas as Record<string, { endereco: string }>;
    const [f1, f2] = [k.listas.v1.falta, k.listas.v2.falta];
    expect([f1[5], f1[6], f1[8], f1[9]].map((f) => f!.pessoas)).toEqual([[bia!.endereco], [], [], [bia!.endereco]]);
    expect(f1[10]!.pessoas).toEqual([bia!.endereco, caio!.endereco].sort());
    expect([f2[7], f2[8], f2[9], f2[10]].map((f) => f!.capitulos)).toEqual([['cap:0011223344556677'], [], ['cap:0011223344556677'], []]);
    expect(f2[12]!.pessoas).toEqual([caio!.endereco, davi!.endereco].sort());
    expect([f1[11], f2[13], f2[14]]).toEqual(Array.from({ length: 3 }, () => ({ pessoas: [], capitulos: [] })));
  });

  it('o resumo do documento e até onde vale cada cadeia', () => {
    const k = casos();
    for (const d of k.docNoMarco) expect(docNoMarco(k.espaco, d.doc)).toBe(d.resumo);
    for (const x of k.limites) {
      const l = limiteDe(estado(k, x.lista, x.ate), x.pessoa, x.aparelho, x.doc);
      expect([x.lista, x.ate, x.doc, l && [l.seq, l.prova]]).toEqual([x.lista, x.ate, x.doc, x.limite]);
    }
  });

  it('cada entrada recusada dá o erro do arquivo', () => {
    const k = casos();
    for (const x of k.recusadas) expect([x.nome, cabeNoRegistro(estado(k, x.lista, x.ate), k.espaco, x.entrada)]).toEqual([x.nome, { ok: false, erro: x.erro }]);
    expect(lerMarco(k.listas.v1.registro[6]!.marco)).not.toBeNull();
  });

  it('qual ramo fica, na ordem em que vierem', () => {
    const k = casos();
    const inteira = (n: string) => [...k.listas.v2.registro.slice(0, k.ramos.comeco), ...k.ramos.restos[n]!] as EntradaDeMembros[];
    for (const n of Object.keys(k.ramos.restos)) expect([n, lerRegistro(k.espaco, inteira(n)).ok]).toEqual([n, true]);
    const troca = { a: 'b', b: 'a', igual: 'igual' } as const;
    for (const p of k.ramos.pares) {
      expect([p.a, p.b, escolherRamo(inteira(p.a), inteira(p.b))]).toEqual([p.a, p.b, { fica: p.fica, comum: p.comum }]);
      expect([p.b, p.a, escolherRamo(inteira(p.b), inteira(p.a))]).toEqual([p.b, p.a, { fica: troca[p.fica], comum: p.comum }]);
    }
    // o que importa, dito por extenso: o ramo da dona vence o da administradora mais comprido, e o dela vence o de quem só saiu
    const fica = (a: string, b: string) => {
      const p = k.ramos.pares.find((x) => (x.a === a && x.b === b) || (x.a === b && x.b === a))!;
      return p.fica === 'igual' ? 'igual' : p[p.fica];
    };
    expect([fica('dona', 'administradora'), fica('administradora', 'membro'), fica('nada', 'membro'), fica('dona', 'donaMaior'), fica('dona', 'administradoraEDona')]).toEqual([
      'dona',
      'administradora',
      'membro',
      'donaMaior',
      'dona',
    ]);
  });

  it('o convite vencido vale até onde alguém responde por ele', () => {
    const k = casos();
    for (const x of k.vencidos) {
      let antes: EstadoDosMembros | null = estado(k, 'v2', k.ramos.comeco);
      const passos: PassoDaLista[] = x.novas.map((e) => {
        const r = cabeNoRegistro(antes, k.espaco, e);
        if (!r.ok) throw new Error(`${x.nome}: ${r.erro}`);
        const passo = { e: e as EntradaDeMembros, autor: r.autor, antes };
        antes = r.estado;
        return passo;
      });
      expect([x.nome, quantasValem(passos, x.agora, { eu: x.eu ?? undefined, traz: x.traz ?? undefined })]).toEqual([x.nome, x.valem]);
    }
  });

  const php = existsSync('C:/xampp/php/php.exe') ? 'C:/xampp/php/php.exe' : 'php';
  const temSodium = (() => {
    const r = spawnSync(php, ['-r', "exit(extension_loaded('sodium') ? 0 : 1);"], { encoding: 'utf8' });
    return !r.error && r.status === 0;
  })();
  const src = fileURLToPath(new URL('../ponte/src/', import.meta.url)).replace(/\\/g, '/');
  it.skipIf(!temSodium)('a ponte (PHP) dá as mesmas respostas', () => {
    const k = casos();
    const codigo = `
      foreach (['Nucleo.php', 'Chaves.php', 'Ciclo.php', 'Marco.php', 'Sincronia.php', 'Membros.php'] as $f) { require '${src}' . $f; }
      use Ekfrase\\Ponte\\{Marco, Membros};
      $k = json_decode(stream_get_contents(STDIN), true);
      $estados = [];
      foreach ($k['listas'] as $nome => $l) {
        $s = null;
        foreach ($l['registro'] as $i => $x) {
          $lida = Membros::ler($x);
          $s = is_string($lida) ? $lida : Membros::aplicar($s, $lida, $k['espaco']);
          if (is_string($s)) { exit("$nome na " . ($i + 1) . ": $s"); }
          $estados[$nome][$i + 1] = $s;
        }
      }
      $ramo = static fn (string $n): array => [...array_slice($k['listas']['v2']['registro'], 0, $k['ramos']['comeco']), ...$k['ramos']['restos'][$n]];
      echo json_encode([
        'falta' => array_map(static fn (array $ss): array => array_map(static fn (array $s): array => Marco::falta($s), array_values($ss)), $estados),
        'docs' => array_map(static fn (array $d): string => Marco::doc($k['espaco'], $d['doc']), $k['docNoMarco']),
        'limites' => array_map(static fn (array $x): ?array => Marco::limite($estados[$x['lista']][$x['ate']], $x['pessoa'], $x['aparelho'], $x['doc']), $k['limites']),
        'recusadas' => array_map(static function (array $x) use ($estados, $k) {
          $l = Membros::ler($x['entrada']);
          $s = is_string($l) ? $l : Membros::aplicar($estados[$x['lista']][$x['ate']], $l, $k['espaco']);
          return is_string($s) ? $s : 'aceita';
        }, $k['recusadas']),
        'ramos' => array_map(static fn (array $p): array => [Marco::escolherRamo($ramo($p['a']), $ramo($p['b'])), Marco::escolherRamo($ramo($p['b']), $ramo($p['a']))], $k['ramos']['pares']),
        // a ponte não é o aparelho de ninguém: os casos com 'eu' são só do app
        'vencidos' => array_map(static function (array $x) use ($estados, $k): ?int {
          if ($x['eu'] !== null) { return null; }
          $s = $estados['v2'][$k['ramos']['comeco']];
          $passos = [];
          foreach ($x['novas'] as $e) {
            $l = Membros::ler($e);
            $passos[] = ['e' => $l['e'], 'autor' => $l['autor'], 'antes' => $s];
            $s = Membros::aplicar($s, $l, $k['espaco']);
          }
          return Marco::quantasValem($passos, $x['agora'], $x['traz']);
        }, $k['vencidos']),
      ]);`;
    const r = spawnSync(php, ['-r', codigo], { input: JSON.stringify(k), encoding: 'utf8', maxBuffer: 1 << 26 });
    expect(r.stderr).toBe('');
    const s = JSON.parse(r.stdout) as { falta: Record<string, unknown>; docs: string[]; limites: unknown[]; recusadas: string[]; ramos: unknown[]; vencidos: unknown[] };
    expect(s.falta).toEqual({ v1: k.listas.v1.falta, v2: k.listas.v2.falta });
    expect(s.docs).toEqual(k.docNoMarco.map((d) => d.resumo));
    expect(s.limites).toEqual(k.limites.map((x) => x.limite));
    expect(k.recusadas.map((x, i) => [x.nome, s.recusadas[i]])).toEqual(k.recusadas.map((x) => [x.nome, x.erro]));
    expect(s.vencidos).toEqual(k.vencidos.map((x) => (x.eu === null ? x.valem : null)));
    const troca = { a: 'b', b: 'a', igual: 'igual' } as const;
    expect(s.ramos).toEqual(k.ramos.pares.map((p) => [{ fica: p.fica, comum: p.comum }, { fica: troca[p.fica], comum: p.comum }]));
  });
});
