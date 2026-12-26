// SPDX-License-Identifier: MPL-2.0

/**
 * O MARCO DA SAÍDA e os DOIS RAMOS da lista (X13-6; `docs/protocolo/membros/README.md` §8 e §9, `../envelopes/README.md` §2.2).
 * Os casos congelados (que a ponte e o servidor também leem) são os do `membros-conformidade.test.ts`.
 */
import { describe, expect, it } from 'vitest';
import {
  apresentarAparelho,
  Chaveiro,
  chaveDeCaixa,
  declararCaixa,
  epocaSeguinte,
  novaChaveDeDocumento,
  novaPessoa,
  novoAparelho,
  paraBase64url,
  publicasParaJson,
} from '../packages/identidade/src/index.ts';
import {
  alemDoMarco,
  ArmazemMemoria,
  cabeNoRegistro,
  chaveiroDoEspaco,
  contaNoMarco,
  docNoMarco,
  Documento,
  epocaDosRamos,
  escolherRamo,
  faltaMarco,
  guardarPerdidas,
  idDaEntrada,
  juntarListas,
  juntarMarcos,
  lerEntrada,
  lerEnvelope,
  lerMarco,
  lerPerdidas,
  lerRegistro,
  limiteDe,
  limiteNoMarco,
  LINHAS_NO_MARCO,
  linhasDoMarco,
  montarEntrada,
  montarEntradaV2,
  montarEntradaComArvore,
  montarMarco,
  nomeDoEspacoDe,
  novoSegredoDeConvite,
  oQueRefazer,
  PorteiroDoEspaco,
  primeiraEpocaDosRamos,
  provaDe,
  SEQ_NO_MARCO,
  tabelaDoMarco,
  type CamposDaEntrada,
  type EntradaDeMembros,
  type EstadoDosMembros,
  type LinhaDoMarco,
  type ListaDaPonte,
  type Marco,
  type OpcoesDeJuntar,
  type Papel,
  type Recebido,
} from '../packages/sincronia/src/index.ts';

function pessoa(nome: string) {
  const p = novaPessoa();
  const ap = novoAparelho().identidade;
  return {
    nome,
    endereco: p.identidade.endereco,
    publicas: publicasParaJson(p.identidade.publicas),
    ap,
    cert: apresentarAparelho(p.identidade, ap, `PC ${nome}`),
    geracoes: new Map<number, Uint8Array>([[1, chaveDeCaixa(p.kit.semente, 1).segredo]]),
    declaracao: declararCaixa(p.kit.semente, 1),
  };
}
type Pessoa = ReturnType<typeof pessoa>;

const ana = pessoa('Ana');
const bia = pessoa('Bia');
const caio = pessoa('Caio');
const davi = pessoa('Davi');
const TODOS = [ana, bia, caio, davi];
const SAL = paraBase64url(new Uint8Array(16).fill(9));
const ESPACO = nomeDoEspacoDe(ana.endereco, SAL) as string;
const HIST = '019f0000-0000-4000-8000-000000000001';
const TAG = '0011223344556677';
const CENA = `k.${TAG}.019f0000-0000-4000-8000-000000000011`;
const E1 = epocaSeguinte(0, 1) as number;
const E2 = E1 + 1;
const E3 = E2 + 1;

type Forma = 1 | 2;
class Lista {
  readonly entradas: EntradaDeMembros[];
  readonly forma: Forma;
  constructor(forma: Forma, entradas: readonly EntradaDeMembros[] = []) {
    this.forma = forma;
    this.entradas = [...entradas];
    if (entradas.length === 0) this.por(ana, 'dono', { pessoa: ana.publicas, papel: 'dono', sal: SAL, epoca: E1 });
  }
  montar(quem: Pessoa, acao: EntradaDeMembros['acao'], campos: CamposDaEntrada = {}, quando = 1_000): EntradaDeMembros {
    const u = this.entradas.at(-1);
    const ultimo = u ? { n: u.n, id: idDaEntrada(u) } : null;
    const assina = { identidade: quem.ap, certificado: quem.cert };
    return this.forma === 1 ? montarEntrada(assina, ESPACO, ultimo, acao, campos, quando) : montarEntradaComArvore(assina, ESPACO, ultimo, acao, campos as never, quando);
  }
  por(quem: Pessoa, acao: EntradaDeMembros['acao'], campos: CamposDaEntrada = {}, quando = 1_000): this {
    this.entradas.push(this.montar(quem, acao, campos, quando));
    return this;
  }
  entrar(quem: Pessoa, papel: Papel, escopos: readonly string[] = ['*'], por = ana): this {
    const { segredo, codigo } = novoSegredoDeConvite();
    const daV2 = this.forma === 2 ? { escopos } : {};
    this.por(por, 'convite', { papel, codigo, ate: 5_000, ...daV2 });
    return this.por(quem, 'aceita', { pessoa: quem.publicas, papel, alvo: this.entradas.length, segredo: paraBase64url(segredo), ...daV2 });
  }
  copia(): Lista {
    return new Lista(this.forma, this.entradas);
  }
  estado(): EstadoDosMembros {
    const r = lerRegistro(ESPACO, this.entradas);
    if (!r.ok) throw new Error(`lista recusada: ${r.erro} na ${r.n}`);
    return r.estado as EstadoDosMembros;
  }
  cabe(quem: Pessoa, acao: EntradaDeMembros['acao'], campos: CamposDaEntrada = {}): string {
    const e = this.montar(quem, acao, campos);
    const l = lerEntrada(e);
    if (!l.ok) return l.erro;
    const r = cabeNoRegistro(this.estado(), ESPACO, e);
    return r.ok ? 'ok' : r.erro;
  }
}

const id = (n: number) => paraBase64url(new Uint8Array(32).fill(n));
const linha = (doc: string, quem: Pessoa, seq: number, n: number): LinhaDoMarco => [docNoMarco(ESPACO, doc), quem.ap.endereco, seq, provaDe(id(n))];

for (const forma of [1, 2] as const) {
  describe(`a ação marco na lista v: ${forma}`, () => {
    const base = () => new Lista(forma).entrar(bia, forma === 1 ? 'editor' : 'escritor').entrar(caio, forma === 1 ? 'editor' : 'escritor');

    it('só cabe quando alguém saiu, e só quem cuida da lista a assina', () => {
      const l = base();
      expect(l.cabe(ana, 'marco', { marco: [] })).toBe('regra');
      l.por(ana, 'sai', { pessoa: bia.publicas, epoca: E2 });
      expect(faltaMarco(l.estado()).pessoas).toEqual([bia.endereco]);
      expect(l.cabe(caio, 'marco', { marco: [] })).toBe('quem');
      expect(l.cabe(ana, 'marco', { marco: [linha(HIST, bia, 3, 3)] })).toBe('ok');
      l.por(ana, 'marco', { marco: [linha(HIST, bia, 3, 3)] });
      expect(faltaMarco(l.estado())).toEqual({ pessoas: [], capitulos: [] });
      expect(l.cabe(ana, 'marco', { marco: [] })).toBe('regra');
      expect(limiteDe(l.estado(), bia.endereco, bia.ap.endereco, HIST)).toEqual({ seq: 3, prova: provaDe(id(3)) });
      // o que não está na tabela vale zero; quem está dentro e quem é dono não têm limite
      expect(limiteDe(l.estado(), bia.endereco, bia.ap.endereco, CENA)).toEqual({ seq: 0, prova: '' });
      expect(limiteDe(l.estado(), caio.endereco, caio.ap.endereco, HIST)).toBeNull();
      expect(limiteDe(l.estado(), ana.endereco, ana.ap.endereco, HIST)).toBeNull();
    });

    it('a forma: em ordem, sem repetir, seq de 1 a 2^24, prova de 16 letras; e o campo só nesta ação', () => {
      const l = base().por(ana, 'sai', { pessoa: bia.publicas, epoca: E2 });
      const boa = linha(HIST, bia, 3, 3);
      const outra = linha(CENA, bia, 1, 4);
      const emOrdem = [boa, outra].sort((a, b) => (`${a[0]}:${a[1]}` < `${b[0]}:${b[1]}` ? -1 : 1));
      expect(l.cabe(ana, 'marco', { marco: emOrdem })).toBe('ok');
      for (const ruim of [
        [...emOrdem].reverse(),
        [boa, boa],
        [[boa[0], boa[1], 0, boa[3]]],
        [[boa[0], boa[1], 2 ** 24 + 1, boa[3]]],
        [[boa[0], boa[1], 1, 'x']],
        [[boa[0], 'x', 1, boa[3]]],
        [['x', boa[1], 1, boa[3]]],
        [[boa[0], boa[1], 1]],
        {},
        null,
      ]) {
        expect(l.cabe(ana, 'marco', { marco: ruim as never }), JSON.stringify(ruim)).toBe('formato');
      }
      expect(l.cabe(ana, 'marco')).toBe('formato');
      expect(l.cabe(ana, 'epoca', { epoca: E3, marco: [boa] })).toBe('formato');
    });

    it('quem volta escreve sem limite, e quem sai de novo ganha outro marco', () => {
      const l = base()
        .por(ana, 'sai', { pessoa: bia.publicas, epoca: E2 })
        .por(ana, 'marco', { marco: [linha(HIST, bia, 3, 3)] })
        .entrar(bia, forma === 1 ? 'editor' : 'escritor');
      expect(limiteDe(l.estado(), bia.endereco, bia.ap.endereco, HIST)).toBeNull();
      l.por(ana, 'sai', { pessoa: bia.publicas, epoca: E3 });
      expect(limiteDe(l.estado(), bia.endereco, bia.ap.endereco, HIST)).toBeNull();
      expect(faltaMarco(l.estado()).pessoas).toEqual([bia.endereco]);
      l.por(ana, 'marco', { marco: [linha(HIST, bia, 9, 9)] });
      expect(limiteDe(l.estado(), bia.endereco, bia.ap.endereco, HIST)?.seq).toBe(9);
    });
  });
}

describe('o marco de um capítulo fechado (v: 2)', () => {
  const base = () => new Lista(2).entrar(bia, 'escritor', ['caps']).entrar(caio, 'escritor', ['caps', `cap:${TAG}`]);

  it('quem ficou de fora para no marco; quem tem o capítulo por nome, não; reaberto, acaba', () => {
    const l = base().por(ana, 'escopo', { escopo: `cap:${TAG}`, fechado: true, epoca: E2 });
    expect(faltaMarco(l.estado())).toEqual({ pessoas: [], capitulos: [TAG].map((t) => `cap:${t}`) });
    const falta = faltaMarco(l.estado());
    expect(contaNoMarco(l.estado(), falta, caio.endereco, CENA)).toBe(true);
    expect(contaNoMarco(l.estado(), falta, ana.endereco, CENA)).toBe(false);
    expect(contaNoMarco(l.estado(), falta, bia.endereco, HIST)).toBe(false);
    l.por(ana, 'marco', { marco: montarMarco(ESPACO, [{ doc: CENA, aparelho: bia.ap.endereco, seq: 4, id: id(4) }, { doc: CENA, aparelho: caio.ap.endereco, seq: 2, id: id(2) }]) });
    const s = l.estado();
    expect(limiteDe(s, bia.endereco, bia.ap.endereco, CENA)?.seq).toBe(4);
    expect(limiteDe(s, bia.endereco, bia.ap.endereco, HIST)).toBeNull();
    expect(limiteDe(s, caio.endereco, caio.ap.endereco, CENA)).toBeNull();
    // o Caio seguiu escrevendo no capítulo e o perde depois: o marco de quando fechou não conta isso, e a lista pede outro
    l.por(ana, 'papel', { pessoa: caio.publicas, papel: 'escritor', escopos: ['caps'] });
    expect(faltaMarco(l.estado()).capitulos).toEqual([`cap:${TAG}`]);
    expect(limiteDe(l.estado(), caio.endereco, caio.ap.endereco, CENA)).toBeNull();
    l.por(ana, 'marco', { marco: montarMarco(ESPACO, [{ doc: CENA, aparelho: bia.ap.endereco, seq: 4, id: id(4) }, { doc: CENA, aparelho: caio.ap.endereco, seq: 6, id: id(6) }]) });
    expect(limiteDe(l.estado(), caio.endereco, caio.ap.endereco, CENA)?.seq).toBe(6);
    expect(limiteDe(l.estado(), bia.endereco, bia.ap.endereco, CENA)?.seq).toBe(4);
    // mudar o papel de quem não tinha o capítulo não mexe no marco
    l.por(ana, 'papel', { pessoa: bia.publicas, papel: 'comentador', escopos: ['caps'] });
    expect(faltaMarco(l.estado()).capitulos).toEqual([]);
    l.por(ana, 'escopo', { escopo: `cap:${TAG}`, fechado: false, epoca: E3 });
    expect(limiteDe(l.estado(), bia.endereco, bia.ap.endereco, CENA)).toBeNull();
    expect(faltaMarco(l.estado()).capitulos).toEqual([]);
  });

  it('juntar dois marcos fica com o que vai mais longe em cada cadeia', () => {
    const a = montarMarco(ESPACO, [{ doc: HIST, aparelho: bia.ap.endereco, seq: 4, id: id(4) }, { doc: CENA, aparelho: bia.ap.endereco, seq: 1, id: id(1) }]);
    const b = montarMarco(ESPACO, [{ doc: HIST, aparelho: bia.ap.endereco, seq: 2, id: id(2) }, { doc: CENA, aparelho: bia.ap.endereco, seq: 7, id: id(7) }]);
    expect(juntarMarcos(a, b)).toEqual(juntarMarcos(b, a));
    expect(new Map(juntarMarcos(a, b).map((l) => [l[0], l[2]]))).toEqual(new Map([[docNoMarco(ESPACO, HIST), 4], [docNoMarco(ESPACO, CENA), 7]]));
  });

  it('quem encheu o espaço ou pulou números antes de sair não impede o marco de ser assinado', () => {
    const cheio = Array.from({ length: LINHAS_NO_MARCO + 40 }, (_, i) => ({ doc: `cheio-${i}`, aparelho: bia.ap.endereco, seq: 1, id: id(1) }));
    const m = montarMarco(ESPACO, [...cheio, { doc: HIST, aparelho: bia.ap.endereco, seq: 40, id: id(4) }, { doc: CENA, aparelho: bia.ap.endereco, seq: SEQ_NO_MARCO + 1, id: id(5) }]);
    expect(m.length).toBe(LINHAS_NO_MARCO);
    expect(lerMarco(m)).toBe(m);
    // a cadeia mais longa fica; a que passa do teto não entra, e com isso vale zero
    const t = tabelaDoMarco(m);
    expect(limiteNoMarco(t, ESPACO, HIST, bia.ap.endereco)).toEqual({ seq: 40, prova: provaDe(id(4)) });
    expect(limiteNoMarco(t, ESPACO, CENA, bia.ap.endereco).seq).toBe(0);
    // juntar com o que falta também cabe
    const mais = montarMarco(ESPACO, [{ doc: 'outro', aparelho: bia.ap.endereco, seq: 9, id: id(9) }]);
    const junto = juntarMarcos(m, mais);
    expect(lerMarco(junto)?.length).toBe(LINHAS_NO_MARCO);
    expect(limiteNoMarco(tabelaDoMarco(junto), ESPACO, 'outro', bia.ap.endereco).seq).toBe(9);
    const l = base().por(ana, 'sai', { pessoa: bia.publicas, epoca: E2 });
    expect(l.cabe(ana, 'marco', { marco: junto })).toBe('ok');
  });
});

describe('dois ramos da mesma lista', () => {
  const ambos = (a: Lista, b: Lista) => {
    const x = escolherRamo(a.entradas, b.entradas);
    const y = escolherRamo(b.entradas, a.entradas);
    expect(y.fica).toBe(x.fica === 'a' ? 'b' : x.fica === 'b' ? 'a' : 'igual');
    return x.fica;
  };
  const base = () => new Lista(2).entrar(bia, 'admin').entrar(caio, 'escritor');

  it('a maior quando uma é o começo da outra; igual quando são a mesma', () => {
    const a = base();
    expect(ambos(a, a.copia())).toBe('igual');
    expect(ambos(a, a.copia().por(caio, 'sair', { pessoa: caio.publicas }))).toBe('b');
  });

  it('quem foi tirado pelo dono não desfaz a saída com um ramo mais comprido', () => {
    const a = base();
    const daBia = a.copia().por(bia, 'convite', { papel: 'escritor', escopos: ['*'], codigo: novoSegredoDeConvite().codigo, ate: 5_000 }).por(bia, 'sai', { pessoa: caio.publicas, epoca: E2 }).entrar(davi, 'escritor', ['*'], bia);
    a.por(ana, 'sai', { pessoa: bia.publicas, epoca: E2 });
    expect(ambos(a, daBia)).toBe('a');
  });

  it('quem cuida vence quem só sai ou aceita; dois do mesmo peso, o menor id', () => {
    const doAdmin = base().por(bia, 'sai', { pessoa: caio.publicas, epoca: E2 });
    const saiu = new Lista(2, doAdmin.entradas.slice(0, -1)).por(caio, 'sair', { pessoa: caio.publicas });
    expect(ambos(doAdmin, saiu)).toBe('a');
    const outro = new Lista(2, doAdmin.entradas.slice(0, -1)).por(bia, 'epoca', { epoca: E2 });
    const ids = [doAdmin, outro].map((l) => idDaEntrada(l.entradas.at(-1) as EntradaDeMembros));
    expect(ambos(doAdmin, outro)).toBe((ids[0] as string) < (ids[1] as string) ? 'a' : 'b');
  });

  it('a escolha não depende da ordem em que três ramos aparecem', () => {
    const tronco = base();
    const ramos = [
      tronco.copia().por(ana, 'epoca', { epoca: E2 }),
      tronco.copia().por(caio, 'sair', { pessoa: caio.publicas }).por(ana, 'epoca', { epoca: E2 }),
      tronco.copia().por(bia, 'epoca', { epoca: E2 }).por(bia, 'epoca', { epoca: E3 }),
      tronco.copia().por(caio, 'sair', { pessoa: caio.publicas }),
    ];
    const melhor = (ordem: number[]) => ordem.reduce((m, i) => (escolherRamo((ramos[m] as Lista).entradas, (ramos[i] as Lista).entradas).fica === 'b' ? i : m));
    const respostas = [[0, 1, 2, 3], [3, 2, 1, 0], [1, 3, 0, 2], [2, 0, 3, 1]].map(melhor);
    expect(new Set(respostas).size).toBe(1);
  });

  it('o aparelho refaz o que assinou no ramo que perdeu, só o que ainda faz sentido', () => {
    const comum = base().entrar(davi, 'comentador');
    const daBia = comum.copia().por(bia, 'sai', { pessoa: caio.publicas, epoca: E3 }).por(bia, 'escopo', { escopo: `cap:${TAG}`, fechado: true, epoca: E3 + 1 });
    const daAna = comum.copia().por(ana, 'epoca', { epoca: E2 });
    expect(ambos(daAna, daBia)).toBe('a');
    const { comum: ate } = escolherRamo(daAna.entradas, daBia.entradas);
    const perdidas = daBia.entradas.slice(ate);
    expect(oQueRefazer(daAna.estado(), perdidas, bia.ap.endereco)).toEqual([
      { acao: 'sai', pessoa: caio.endereco },
      { acao: 'escopo', escopo: `cap:${TAG}`, fechado: true },
    ]);
    expect(oQueRefazer(daAna.estado(), perdidas, ana.ap.endereco)).toEqual([]);
    expect(epocaDosRamos(perdidas)).toBe(E3 + 1);
    // já feito no ramo que ficou: nada a refazer
    expect(oQueRefazer(daAna.copia().por(ana, 'sai', { pessoa: caio.publicas, epoca: E3 }).estado(), perdidas.slice(0, 1), bia.ap.endereco)).toEqual([]);
  });
});

describe('juntar a lista daqui com a que chegou', () => {
  const base = () => new Lista(2).entrar(bia, 'admin').entrar(caio, 'escritor');
  const lista = (l: Lista, mais: Partial<ListaDaPonte> = {}): ListaDaPonte => ({ registro: l.entradas, aparelhos: [], declaracoes: [], nomes: {}, ...mais });
  const juntar = (a: Lista | null, b: ListaDaPonte, daqui: Partial<ListaDaPonte> = {}, o: OpcoesDeJuntar = {}) =>
    juntarListas(ESPACO, ana.endereco, a && lista(a, daqui), a && a.estado(), b, { agora: 1_000, ...o });

  it('a primeira, a mais nova, a mesma e a que ficou para trás', () => {
    const velha = base();
    const nova = velha.copia().por(ana, 'epoca', { epoca: E2 });
    expect(juntar(null, lista(velha))).toMatchObject({ mudou: true, atrasada: false, perdidas: [] });
    expect(juntar(velha, lista(nova))).toMatchObject({ mudou: true, atrasada: false, perdidas: [] });
    expect(juntar(velha, lista(nova))?.estado?.ultimo.n).toBe(nova.entradas.length);
    expect(juntar(nova, lista(nova.copia()))).toMatchObject({ mudou: false, atrasada: false });
    const atras = juntar(nova, lista(velha));
    expect(atras).toMatchObject({ mudou: false, atrasada: true, perdidas: [] });
    expect(atras?.lista.registro).toEqual(nova.entradas);
  });

  it('dois ramos: os dois lados ficam com o mesmo, e cada um sabe o que se perdeu', () => {
    const daAna = base().por(ana, 'epoca', { epoca: E2 });
    const daBia = new Lista(2, daAna.entradas.slice(0, -1)).por(bia, 'convite', { papel: 'leitor', escopos: ['*'], codigo: novoSegredoDeConvite().codigo, ate: 5_000 });
    const naAna = juntar(daAna, lista(daBia));
    const naBia = juntar(daBia, lista(daAna));
    expect(naAna).toMatchObject({ mudou: false, atrasada: true });
    expect(naBia).toMatchObject({ mudou: true, atrasada: false });
    expect(naBia?.lista.registro).toEqual(naAna?.lista.registro);
    expect(naAna?.perdidas.map((e) => e.acao)).toEqual(['convite']);
    expect(naBia?.perdidas.map((e) => e.acao)).toEqual(['convite']);
  });

  it('a que não confere, ou é de outra pessoa dona, não entra', () => {
    const l = base();
    const mexida = structuredClone(l.entradas) as unknown as Array<Record<string, unknown>>;
    (mexida.at(-1) as Record<string, unknown>)['papel'] = 'admin';
    expect(juntar(null, lista(l, { registro: mexida as never }))).toBeNull();
    expect(juntar(l, lista(l, { registro: [...l.entradas, { lixo: 1 }] as never }))).toBeNull();
    expect(juntarListas(ESPACO, bia.endereco, null, null, lista(l))).toBeNull();
  });

  it('o convite que já venceu: a data de quem entrou não basta, alguém tem de responder por ela', () => {
    // o Caio só lê, e guarda um link antigo de coautor que nunca usou
    const { segredo, codigo } = novoSegredoDeConvite();
    const tronco = new Lista(2).entrar(bia, 'admin').por(ana, 'convite', { papel: 'escritor', escopos: ['*'], codigo, ate: 5_000 });
    const alvo = tronco.entradas.length;
    tronco.entrar(caio, 'leitor');
    // vencido, ele põe na entrada uma data de antes e leva a lista no pendrive
    const comTruque = tronco.copia().por(caio, 'sair', { pessoa: caio.publicas }).por(caio, 'aceita', { pessoa: caio.publicas, papel: 'escritor', escopos: ['*'], alvo, segredo: paraBase64url(segredo) });
    const papel = (l: Lista, o: OpcoesDeJuntar) => juntar(tronco, lista(l), {}, o)?.estado?.membros.get(caio.endereco)?.papel ?? null;
    const n = (l: Lista, o: OpcoesDeJuntar) => juntar(tronco, lista(l), {}, o)?.lista.registro.length;
    const depois = { agora: 5_001 };
    expect(papel(comTruque, { agora: 5_000 })).toBe('escritor');
    expect([papel(comTruque, depois), n(comTruque, depois)]).toEqual([null, comTruque.entradas.length - 1]);
    // o que ele assina em cima não responde por ele; o que a dona ou a administradora assina, sim
    expect(n(comTruque.copia().por(caio, 'sair', { pessoa: caio.publicas }), depois)).toBe(comTruque.entradas.length - 1);
    for (const quem of [ana, bia]) expect(papel(comTruque.copia().por(quem, 'papel', { pessoa: caio.publicas, papel: 'escritor', escopos: ['*'] }), depois)).toBe('escritor');
    // o servidor conferiu na hora, e o aparelho dele mesmo sabe quando aceitou
    expect(papel(comTruque, { ...depois, doServidor: true })).toBe('escritor');
    expect(papel(comTruque, { ...depois, eu: caio.endereco })).toBe('escritor');
    expect(papel(comTruque, { ...depois, eu: bia.endereco })).toBeNull();

    // cortada, ela pode nem ter nada de novo
    const semSair = tronco.copia().entrar(davi, 'leitor');
    const j = juntar(new Lista(2, semSair.entradas.slice(0, -1)), lista(semSair), {}, depois);
    expect(j).toMatchObject({ mudou: false, atrasada: false, perdidas: [] });
    // num aparelho que ainda não tem lista, ela entra até ali
    const primeira = juntar(null, lista(semSair), {}, { ...depois, eu: caio.endereco });
    expect(primeira?.lista.registro).toHaveLength(semSair.entradas.length - 1);
    expect(primeira?.estado?.membros.get(caio.endereco)?.papel).toBe('leitor');
  });

  it('o que um aparelho revogado assinou não entra pelo pendrive, e perde para a lista do servidor', () => {
    const tronco = base();
    const doServidor = tronco.copia().por(bia, 'convite', { papel: 'leitor', escopos: ['*'], codigo: novoSegredoDeConvite().codigo, ate: 5_000 });
    // o aparelho roubado da Ana ainda assina, e o ramo da dona ganharia de qualquer outro
    const doLadrao = tronco.copia().por(ana, 'sai', { pessoa: bia.publicas, epoca: E2 });
    expect(escolherRamo(doServidor.entradas, doLadrao.entradas).fica).toBe('b');
    const revogado = (a: string) => a === ana.ap.endereco;
    const com = (minha: Lista, chegou: Lista, o: { doServidor?: boolean }) => juntarListas(ESPACO, ana.endereco, lista(minha), minha.estado(), lista(chegou), { agora: 1_000, ...o, revogado });
    expect(com(doServidor, doLadrao, {})).toBeNull();
    // o que ela assinou antes, e já está nas duas, não atrapalha
    expect(com(tronco, doServidor, {})).toMatchObject({ mudou: true });
    expect(com(doServidor, tronco, {})).toMatchObject({ mudou: false, atrasada: true });
    // já tinha entrado aqui antes de se saber da revogação: a do servidor fica, e o que se perdeu não é dela para refazer
    const volta = com(doLadrao, doServidor, { doServidor: true });
    expect(volta).toMatchObject({ mudou: true, atrasada: false });
    expect(volta?.lista.registro).toEqual(doServidor.entradas);
    expect(com(doLadrao, tronco, { doServidor: true })?.lista.registro).toEqual(tronco.entradas);
    // o servidor aceitou antes da revogação: vale
    expect(com(tronco, doLadrao, { doServidor: true })?.lista.registro).toEqual(doLadrao.entradas);
  });

  it('as pessoas se somam: só aparelhos de gente da lista, a revogação que confere e a declaração mais nova', () => {
    const l = base();
    const daqui = { aparelhos: [{ certificado: bia.cert, revogacao: null }], declaracoes: [bia.declaracao], nomes: { [bia.endereco]: 'Bia' } };
    const j = juntar(l, lista(l, { aparelhos: [{ certificado: bia.cert, revogacao: { falsa: true } }, { certificado: caio.cert, revogacao: null }, { certificado: davi.cert, revogacao: null }], declaracoes: [davi.declaracao, caio.declaracao, { lixo: 1 }] }), daqui);
    expect(j?.lista.aparelhos).toEqual([{ certificado: bia.cert, revogacao: null }, { certificado: caio.cert, revogacao: null }]);
    expect(new Set(j?.lista.declaracoes)).toEqual(new Set([bia.declaracao, caio.declaracao]));
    // só a nuvem diz os nomes: o que veio sem eles fica com os daqui
    expect(j?.lista.nomes).toEqual(daqui.nomes);
  });

  const guardaDeTextos = () => {
    const m = new Map<string, string>();
    return { m, ler: (k: string) => m.get(k) ?? null, gravar: (k: string, v: string | null) => void (v === null ? m.delete(k) : m.set(k, v)) };
  };

  it('o ramo que perdeu, trazido de novo por qualquer um, não faz o aparelho assinar outra vez o pedido velho', () => {
    const tronco = base();
    const rebaixa = { pessoa: caio.publicas, papel: 'leitor' as Papel, escopos: ['*'] };
    const daBia = tronco.copia().por(bia, 'papel', rebaixa);
    const daAna = tronco.copia().por(ana, 'epoca', { epoca: E2 });
    const guarda = guardaDeTextos();
    const aRefazer = (l: Lista) => oQueRefazer(l.estado(), lerPerdidas(guarda, 'x', true), bia.ap.endereco);
    // o ramo da Bia perdeu, e o aparelho dela refaz
    guardarPerdidas(guarda, 'x', juntar(daBia, lista(daAna))!);
    expect(aRefazer(daAna)).toEqual([{ acao: 'papel', pessoa: caio.endereco, papel: 'leitor', escopos: ['*'] }]);
    guarda.gravar('x', null);
    // a Ana devolve o papel ao Caio, e alguém traz o ramo antigo num pendrive
    const agora = daAna.copia().por(bia, 'papel', rebaixa).por(ana, 'papel', { ...rebaixa, papel: 'escritor' });
    guardarPerdidas(guarda, 'x', juntar(agora, lista(daBia))!);
    expect(aRefazer(agora)).toEqual([]);
    // as épocas dele ainda contam para abrir uma maior
    expect(lerPerdidas(guarda, 'x')).toEqual(daBia.entradas.slice(-1));
    // e a mesma entrada, se um dia o ramo daqui perder com ela, volta a contar
    guardarPerdidas(guarda, 'x', juntar(daBia, lista(daAna))!);
    expect([lerPerdidas(guarda, 'x').length, aRefazer(daAna).length]).toEqual([1, 1]);
  });

  it('as entradas perdidas ficam guardadas uma vez só, e as épocas delas em diante se esquecem', () => {
    const daBia = base().por(bia, 'epoca', { epoca: E2 }).por(bia, 'epoca', { epoca: E3 });
    const perdidas = daBia.entradas.slice(-2);
    const guarda = guardaDeTextos();
    guardarPerdidas(guarda, 'x', { mudou: true, perdidas: [] });
    expect(guarda.m.size).toBe(0);
    guardarPerdidas(guarda, 'x', { mudou: true, perdidas: perdidas.slice(0, 1) });
    guardarPerdidas(guarda, 'x', { mudou: false, perdidas });
    expect(lerPerdidas(guarda, 'x')).toEqual(perdidas);
    expect(lerPerdidas(guarda, 'x', true)).toEqual(perdidas.slice(0, 1));
    guarda.gravar('y', '{lixo');
    expect(lerPerdidas(guarda, 'y')).toEqual([]);
    expect(primeiraEpocaDosRamos(perdidas)).toBe(E2);
    expect(primeiraEpocaDosRamos([])).toBeNull();
    const c = new Chaveiro(HIST);
    for (const e of [E1, E2, E3]) c.guardar(novaChaveDeDocumento(HIST, e));
    c.esquecerDesde(E2);
    expect(c.epocas()).toEqual([E1]);
  });

  it('as linhas do marco saem do que este aparelho tem, só de quem falta', async () => {
    const l = base();
    const p = new PorteiroDoEspaco(ana.endereco);
    for (const x of TODOS) p.apresentar(x.cert);
    p.usarLista(l.estado());
    const u = (quem: Pessoa, seq: number) => ({ aparelho: quem.ap.endereco, seq, id: id(seq) });
    const armazem = { ultimos: async () => [u(bia, 2), u(caio, 5)], retrato: async () => ({ fronteira: [u(caio, 7)] }) } as never;
    expect(await linhasDoMarco(armazem, p, l.estado(), [HIST])).toBeNull();
    const s = l.por(ana, 'sai', { pessoa: caio.publicas, epoca: E2 }).estado();
    // a base cobre mais do que os envelopes que ficaram
    expect(await linhasDoMarco(armazem, p, s, [HIST, HIST])).toEqual([linha(HIST, caio, 7, 7)]);
  });
});

describe('o Documento com o marco', () => {
  const motivo = (r: Recebido) => (r.r === 'recusado' ? r.motivo : r.r);

  /** A Ana compartilha com os outros, na lista `v: 1` (o documento é o espaço todo). */
  function mundo(papelDoCaio: 'editor' | 'leitor' = 'editor') {
    const l = new Lista(1).entrar(bia, 'editor').entrar(caio, papelDoCaio);
    const antes = l.estado();
    const porteiro = (s: EstadoDosMembros) => {
      const p = new PorteiroDoEspaco(ana.endereco);
      for (const x of TODOS) p.apresentar(x.cert);
      p.usarLista(s);
      return p;
    };
    /** Todos com as chaves das épocas (como se cada um já tivesse recebido as dele). */
    const abrir = async (quem: Pessoa, s: EstadoDosMembros, armazem = new ArmazemMemoria(), epocas = [E1, E2]) => {
      const todas = chaveiroDoEspaco(HIST, s, ana.endereco, ana.geracoes);
      const dele = chaveiroDoEspaco(HIST, s, quem.endereco, quem.geracoes);
      for (const e of epocas) {
        const k = todas.daEpoca(e);
        if (k) dele.guardar(k);
      }
      const p = porteiro(s);
      return { d: await Documento.abrir({ id: HIST, tipo: 't', armazem, identidade: quem.ap, chaveiro: dele, porteiro: p, canal: null }), armazem, p };
    };
    return { l, antes, abrir };
  }
  async function escrever(d: Documento, chave: string, valor: string): Promise<Uint8Array[]> {
    const saiu: Uint8Array[] = [];
    const parar = d.aoSair((e) => saiu.push(e.bytes));
    d.y.getText('t').insert(d.y.getText('t').length, valor);
    d.y.getMap('m').set(chave, valor);
    await d.descarregar();
    parar();
    return saiu;
  }
  const texto = (d: Documento) => d.y.getText('t').toString();
  const fim = async (a: ArmazemMemoria, quem: Pessoa): Promise<Marco> => (await a.ultimo(HIST, quem.ap.endereco)) as Marco;

  it('o que passa do marco é recusado, também numa época antiga; o de antes entra', async () => {
    const { l, antes, abrir } = mundo();
    const b = await abrir(bia, antes);
    const velho = await escrever(b.d, 'a', 'um ');
    const marco = montarMarco(ESPACO, [{ doc: HIST, ...(await fim(b.armazem, bia)) }]);
    const novo = await escrever(b.d, 'b', 'dois ');
    const s = l.por(ana, 'sai', { pessoa: bia.publicas, epoca: E2 }).por(ana, 'marco', { marco }).estado();
    const a = await abrir(ana, s);
    expect((await a.d.receber([...velho, ...novo])).map(motivo)).toEqual(['aceito', 'marco']);
    expect(texto(a.d)).toBe('um ');
    // outra história no lugar do último: a prova não bate
    const falsa = await abrir(bia, antes);
    const trocado = await escrever(falsa.d, 'a', 'outro ');
    const a2 = await abrir(ana, s);
    expect((await a2.d.receber(trocado)).map(motivo)).toEqual(['marco']);
    // a cópia de quem saiu fica inteira, e nada dela sai do registro
    const copia = await abrir(bia, s, b.armazem);
    expect(texto(copia.d)).toBe('um dois ');
    expect(await copia.d.conferirMarco()).toBe(0);
    expect((await b.armazem.registros(HIST)).length).toBe(2);
    for (const x of [a, a2, b, falsa, copia]) await x.d.fechar();
  });

  it('quem continua e escreve adota o que já tinha: o texto fica, e o que ele escreveu em cima aparece para todos', async () => {
    const { l, antes, abrir } = mundo();
    const b = await abrir(bia, antes);
    const c = await abrir(caio, antes);
    const velho = await escrever(b.d, 'a', 'um ');
    const marco = montarMarco(ESPACO, [{ doc: HIST, ...(await fim(b.armazem, bia)) }]);
    const novo = await escrever(b.d, 'b', 'dois ');
    await c.d.receber([...velho, ...novo]);
    const doCaio = await escrever(c.d, 'c', 'três ');
    await c.d.fechar();

    const s = l.por(ana, 'sai', { pessoa: bia.publicas, epoca: E2 }).por(ana, 'marco', { marco }).estado();
    const a = await abrir(ana, s);
    expect((await a.d.receber([...velho, ...novo, ...doCaio])).map(motivo)).toEqual(['aceito', 'marco', 'aceito']);
    expect(texto(a.d)).toBe('um '); // o do Caio espera pelo da Bia

    const c2 = await abrir(caio, s, c.armazem);
    expect((await alemDoMarco(c.armazem, c2.p, HIST, caio.ap.endereco)).map((r) => r.seq)).toEqual([2]);
    const saiu: Uint8Array[] = [];
    c2.d.aoSair((e) => saiu.push(e.bytes));
    expect(await c2.d.conferirMarco()).toBe(1);
    expect(await c2.d.conferirMarco()).toBe(0);
    expect(saiu.length).toBe(1);
    expect(lerEnvelope(saiu[0] as Uint8Array)?.aparelho).toBe(caio.ap.endereco);
    expect(texto(c2.d)).toBe('um dois três ');
    expect((await c.armazem.registros(HIST, { aparelho: bia.ap.endereco })).length).toBe(1);

    const daAna: Uint8Array[] = [];
    a.d.aoSair((e) => daAna.push(e.bytes));
    expect((await a.d.receber(saiu)).map(motivo)).toEqual(['aceito']);
    expect(texto(a.d)).toBe('um dois três ');
    // de quem é o valor continua certo: foi a Bia que escreveu
    expect(a.d.aparelhoDaChave(a.d.y.getMap('m'), 'b')).toBe(bia.ap.endereco);

    // o Davi entrou depois e só tem a chave nova: lê pela base que a Ana fez ao receber a adoção
    expect(daAna.map((x) => lerEnvelope(x)?.tipo)).toEqual(['base']);
    const s2 = l.entrar(davi, 'editor').estado();
    const d = await abrir(davi, s2, new ArmazemMemoria(), [E2]);
    expect((await d.d.receber([...saiu, ...daAna])).map(motivo)).toEqual(['sem-chave', 'aceito']);
    expect(texto(d.d)).toBe('um dois três ');
    // e a cópia do Caio abre igual depois de reabrir
    await c2.d.fechar();
    const c3 = await abrir(caio, s2, c.armazem);
    expect(texto(c3.d)).toBe('um dois três ');
    for (const x of [a, b, c3, d]) await x.d.fechar();
  });

  it('quem só lê descarta: o texto some dali, como não existe para os outros', async () => {
    const { l, antes, abrir } = mundo('leitor');
    const b = await abrir(bia, antes);
    const c = await abrir(caio, antes);
    const velho = await escrever(b.d, 'a', 'um ');
    const marco = montarMarco(ESPACO, [{ doc: HIST, ...(await fim(b.armazem, bia)) }]);
    await c.d.receber([...velho, ...(await escrever(b.d, 'b', 'dois '))]);
    expect(texto(c.d)).toBe('um dois ');
    await c.d.fechar();
    const s = l.por(ana, 'sai', { pessoa: bia.publicas, epoca: E2 }).por(ana, 'marco', { marco }).estado();
    const c2 = await abrir(caio, s, c.armazem);
    expect(await c2.d.conferirMarco()).toBe(1);
    await c2.d.fechar();
    const c3 = await abrir(caio, s, c.armazem);
    expect(texto(c3.d)).toBe('um ');
    for (const x of [b, c3]) await x.d.fechar();
  });

  it('a adoção só vale com os envelopes de quem saiu inteiros e assinados', async () => {
    const { l, antes, abrir } = mundo();
    const b = await abrir(bia, antes);
    const marco = montarMarco(ESPACO, []);
    const [dela] = await escrever(b.d, 'a', 'um ');
    const s = l.por(ana, 'sai', { pessoa: bia.publicas, epoca: E2 }).por(ana, 'marco', { marco }).estado();
    const { montarConteudoDeAdocao, montarEnvelope } = await import('../packages/sincronia/src/envelope.ts');
    const forjar = async (dentro: Uint8Array[]) => {
      const chave = chaveiroDoEspaco(HIST, s, ana.endereco, ana.geracoes).daEpoca(E2)!;
      const env = montarEnvelope({ tipo: 'atualizacao', doc: HIST, epoca: E2, aparelho: caio.ap.endereco, seq: 1, anterior: '', chave, identidade: caio.ap, conteudo: montarConteudoDeAdocao(dentro) });
      const a = await abrir(ana, s);
      const r = motivo((await a.d.receber([env.bytes]))[0] as Recebido);
      await a.d.fechar();
      return r;
    };
    const mexido = (dela as Uint8Array).slice();
    mexido[mexido.length - 1] = (mexido[mexido.length - 1] as number) ^ 1;
    expect(await forjar([dela as Uint8Array])).toBe('aceito');
    expect(await forjar([mexido])).toBe('assinatura');
    expect(await forjar([(dela as Uint8Array).slice(0, 50)])).toBe('conteudo');
    await b.d.fechar();
  });
});

// a lista da X9-1 (sem o campo `arvore`) não tem a ação
it('a entrada v: 2 sem a árvore não leva marco', () => {
  const l = new Lista(2);
  const u = l.entradas[0] as EntradaDeMembros;
  const e = montarEntradaV2({ identidade: ana.ap, certificado: ana.cert }, ESPACO, { n: u.n, id: idDaEntrada(u) }, 'marco', { marco: [] } as never, 1_000);
  expect(lerEntrada(e)).toMatchObject({ ok: false, erro: 'formato' });
});
