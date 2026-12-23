// SPDX-License-Identifier: MPL-2.0

/**
 * A LISTA DE MEMBROS DE UM ESPAÇO (X6b; `docs/protocolo/membros/README.md`): as entradas assinadas, as regras de cada
 * ação, as chaves das épocas (o dono refaz, o membro recebe), o link do convite e o `PorteiroDoEspaco` com documentos de
 * verdade (o editor escreve, o leitor não, quem saiu vale no que escreveu antes).
 */
import { describe, expect, it } from 'vitest';
import {
  apresentarAparelho,
  chaveDaPessoa,
  chaveDeCaixa,
  chaveDoDono,
  declararCaixa,
  EPOCAS_POR_GERACAO,
  epocaSeguinte,
  geracaoDaEpoca,
  novaPessoa,
  novoAparelho,
  type ChaveDeDocumento,
} from '../packages/identidade/src/index.ts';
import {
  ArmazemMemoria,
  arvoreDaEpoca,
  cabeNoRegistro,
  cuidaDaLista,
  derivarChaveDeEscopo,
  derivarDeCaps,
  chaveAbertos,
  chaveDeCapituloFechado,
  chaveDeEscopoDoDono,
  chaveDoDocNoEscopo,
  chaveiroDoEspaco,
  derivarDoEscopoAberto,
  Documento,
  entregarEpoca,
  entregarEscopo,
  entregarEscopoParaMim,
  entregarParaMim,
  epocaAtualDoEscopo,
  escopoDoDoc,
  escoposFaltando,
  escreverLink,
  escreverLinkV2,
  lerEntrada,
  lerLink,
  lerLinkV2,
  lerRegistro,
  membrosSemAChave,
  montarEntrada,
  montarEntradaComArvore,
  montarEntradaV2,
  nomeDoEspacoDe,
  novoSegredoDeConvite,
  PAPEIS_QUE_COMENTAM,
  PorteiroDoEspaco,
  idDaEntrada,
  podeEscreverDoc,
  podeVerDoc,
  precisaNovaEpoca,
  preencherChaveiro,
  rotacoesPendentes,
  sortearChaveDeEscopo,
  type ChaveDeEscopo,
  type EntradaDeMembros,
  type EntradaDeMembrosV2,
  type EstadoDosMembros,
  type Papel,
  type Porteiro,
} from '../packages/sincronia/src/index.ts';
import { paraBase64url, publicasParaJson } from '../packages/identidade/src/index.ts';

function pessoa(nome: string) {
  const p = novaPessoa();
  const ap = novoAparelho().identidade;
  const ap2 = novoAparelho().identidade;
  const g1 = chaveDeCaixa(p.kit.semente, 1);
  return {
    nome,
    id: p.identidade,
    semente: p.kit.semente,
    endereco: p.identidade.endereco,
    publicas: publicasParaJson(p.identidade.publicas),
    ap,
    ap2,
    cert: apresentarAparelho(p.identidade, ap, `PC ${nome}`),
    cert2: apresentarAparelho(p.identidade, ap2, `Celular ${nome}`),
    geracoes: new Map<number, Uint8Array>([[1, g1.segredo]]),
    g1,
    declaracao: declararCaixa(p.kit.semente, 1),
  };
}

const ana = pessoa('Ana');
const bia = pessoa('Bia');
const caio = pessoa('Caio');
const SAL = paraBase64url(new Uint8Array(16).fill(7));
const ESPACO = nomeDoEspacoDe(ana.endereco, SAL) as string;
const DOC = '019a0000-0000-4000-8000-000000000001';
const anaAssina = { identidade: ana.ap, certificado: ana.cert };

/** Vai montando a lista como o app faz: cada entrada continua a última. */
class Lista {
  readonly entradas: EntradaDeMembros[] = [];
  get ultimo() {
    const e = this.entradas[this.entradas.length - 1];
    return e ? { n: e.n, id: idDaEntrada(e) } : null;
  }
  por(quem: { identidade: typeof ana.ap; certificado: unknown }, acao: Parameters<typeof montarEntrada>[3], campos: Parameters<typeof montarEntrada>[4] = {}, quando = 1_000): EntradaDeMembros {
    const e = montarEntrada(quem, ESPACO, this.ultimo, acao, campos, quando);
    this.entradas.push(e);
    return e;
  }
  estado(): EstadoDosMembros {
    const r = lerRegistro(ESPACO, this.entradas);
    if (!r.ok) throw new Error(`lista recusada: ${r.erro} na ${r.n}`);
    return r.estado as EstadoDosMembros;
  }
}

function compartilhado() {
  const l = new Lista();
  l.por(anaAssina, 'dono', { pessoa: ana.publicas, papel: 'dono', sal: SAL, epoca: 0 });
  return l;
}

/** O convite e o aceite de `quem` com o papel; o link leva as chaves que a Ana tem. */
function convidar(l: Lista, quem: typeof bia, papel: 'editor' | 'leitor', ate = 5_000) {
  const { segredo, codigo } = novoSegredoDeConvite();
  const convite = l.por(anaAssina, 'convite', { papel, codigo, ate });
  const chavesDaAna = chaveiroDoEspaco(DOC, l.estado(), ana.endereco, ana.geracoes);
  const link = escreverLink({ espaco: ESPACO, n: convite.n, segredo, doc: DOC, chaves: chavesDaAna.epocas().map((e) => chavesDaAna.daEpoca(e) as ChaveDeDocumento) });
  const lido = lerLink(`#${link}`);
  expect(lido).not.toBeNull();
  l.por({ identidade: quem.ap, certificado: quem.cert }, 'aceita', {
    pessoa: quem.publicas,
    papel,
    alvo: convite.n,
    segredo: paraBase64url(segredo),
    chaves: lido!.chaves.map((k) => entregarParaMim(k, quem.endereco, 1, quem.g1.publica)),
  });
  return { convite, segredo, link };
}

describe('as épocas do dono (identidade §14.1)', () => {
  it('a época nova é g × 2²⁰ + k, e a chave sai só das gerações', () => {
    expect(epocaSeguinte(0, 1)).toBe(EPOCAS_POR_GERACAO);
    expect(epocaSeguinte(EPOCAS_POR_GERACAO, 1)).toBe(EPOCAS_POR_GERACAO + 1);
    expect(epocaSeguinte(EPOCAS_POR_GERACAO + 1, 2)).toBe(2 * EPOCAS_POR_GERACAO);
    // outro aparelho já abriu uma época na geração 2: este, só com a 1, não abre outra
    expect(epocaSeguinte(2 * EPOCAS_POR_GERACAO, 1)).toBeNull();
    expect(geracaoDaEpoca(0)).toBe(1);
    expect(geracaoDaEpoca(3 * EPOCAS_POR_GERACAO + 5)).toBe(3);
    const e = EPOCAS_POR_GERACAO + 1;
    const a = chaveDoDono(ana.g1.segredo, DOC, e);
    const b = chaveDoDono(chaveDeCaixa(ana.semente, 1).segredo, DOC, e);
    expect(paraBase64url(a.chave)).toBe(paraBase64url(b.chave));
    // abaixo de 2²⁰, a do §14 (o mundo de antes de compartilhar continua abrindo)
    expect(paraBase64url(chaveDoDono(ana.g1.segredo, DOC, 0).chave)).toBe(paraBase64url(chaveDaPessoa(ana.g1.segredo, DOC, 0).chave));
  });
});

describe('a lista de membros', () => {
  it('a primeira entrada é a do dono, com o sal que faz o nome do espaço', () => {
    const l = compartilhado();
    const s = l.estado();
    expect(s.dono.endereco).toBe(ana.endereco);
    expect(s.atual).toBe(0);
    // o espaço de outra pessoa (o sal não bate com a Ana)
    const outro = new Lista();
    const e = montarEntrada(anaAssina, nomeDoEspacoDe(bia.endereco, SAL) as string, null, 'dono', { pessoa: ana.publicas, papel: 'dono', sal: SAL, epoca: 0 });
    expect(lerRegistro(e.espaco, [e])).toMatchObject({ ok: false, erro: 'regra', n: 1 });
    // assinada pelo aparelho da Bia, dizendo que a dona é a Ana
    expect(lerRegistro(ESPACO, [montarEntrada({ identidade: bia.ap, certificado: bia.cert }, ESPACO, null, 'dono', { pessoa: ana.publicas, papel: 'dono', sal: SAL, epoca: 0 })])).toMatchObject({ ok: false, erro: 'quem' });
    expect(outro.entradas).toHaveLength(0);
  });

  it('o convite: quem tem o link entra com o papel, uma vez só, e só dentro da validade', () => {
    const l = compartilhado();
    const { convite, segredo } = convidar(l, bia, 'editor');
    const s = l.estado();
    expect(s.membros.get(bia.endereco)?.papel).toBe('editor');
    expect(s.convites.get(convite.n)?.usado).toBe(bia.endereco);
    // o mesmo convite de novo (o Caio achou o link): não
    const outra = montarEntrada({ identidade: caio.ap, certificado: caio.cert }, ESPACO, l.ultimo, 'aceita', { pessoa: caio.publicas, papel: 'editor', alvo: convite.n, segredo: paraBase64url(segredo)  }, 1_000);
    expect(cabeNoRegistro(s, ESPACO, outra)).toMatchObject({ ok: false, erro: 'regra' });
    // um convite vencido, outro cancelado, outro com o segredo errado
    const l2 = compartilhado();
    const c = novoSegredoDeConvite();
    const cv = l2.por(anaAssina, 'convite', { papel: 'leitor', codigo: c.codigo, ate: 2_000 });
    const tarde = montarEntrada({ identidade: caio.ap, certificado: caio.cert }, ESPACO, l2.ultimo, 'aceita', { pessoa: caio.publicas, papel: 'leitor', alvo: cv.n, segredo: paraBase64url(c.segredo) }, 2_001);
    expect(cabeNoRegistro(l2.estado(), ESPACO, tarde)).toMatchObject({ ok: false, erro: 'regra' });
    const errado = montarEntrada({ identidade: caio.ap, certificado: caio.cert }, ESPACO, l2.ultimo, 'aceita', { pessoa: caio.publicas, papel: 'leitor', alvo: cv.n, segredo: paraBase64url(new Uint8Array(32))  }, 1_000);
    expect(cabeNoRegistro(l2.estado(), ESPACO, errado)).toMatchObject({ ok: false, erro: 'regra' });
    const papelErrado = montarEntrada({ identidade: caio.ap, certificado: caio.cert }, ESPACO, l2.ultimo, 'aceita', { pessoa: caio.publicas, papel: 'editor', alvo: cv.n, segredo: paraBase64url(c.segredo)  }, 1_000);
    expect(cabeNoRegistro(l2.estado(), ESPACO, papelErrado)).toMatchObject({ ok: false, erro: 'regra' });
    l2.por(anaAssina, 'cancela', { alvo: cv.n });
    const cancelado = montarEntrada({ identidade: caio.ap, certificado: caio.cert }, ESPACO, l2.ultimo, 'aceita', { pessoa: caio.publicas, papel: 'leitor', alvo: cv.n, segredo: paraBase64url(c.segredo)  }, 1_000);
    expect(cabeNoRegistro(l2.estado(), ESPACO, cancelado)).toMatchObject({ ok: false, erro: 'regra' });
    // aceitar em nome de outra pessoa (o aparelho do Caio dizendo que é a Bia)
    const l3 = compartilhado();
    const c3 = novoSegredoDeConvite();
    const cv3 = l3.por(anaAssina, 'convite', { papel: 'leitor', codigo: c3.codigo, ate: 9_000 });
    const falso = montarEntrada({ identidade: caio.ap, certificado: caio.cert }, ESPACO, l3.ultimo, 'aceita', { pessoa: bia.publicas, papel: 'leitor', alvo: cv3.n, segredo: paraBase64url(c3.segredo)  }, 1_000);
    expect(cabeNoRegistro(l3.estado(), ESPACO, falso)).toMatchObject({ ok: false, erro: 'quem' });
  });

  it('só o dono convida, muda papel e tira; a lista mexida não confere', () => {
    const l = compartilhado();
    convidar(l, bia, 'editor');
    const s = l.estado();
    const pelaBia = montarEntrada({ identidade: bia.ap, certificado: bia.cert }, ESPACO, l.ultimo, 'convite', { papel: 'editor', codigo: novoSegredoDeConvite().codigo, ate: 9_000 });
    expect(cabeNoRegistro(s, ESPACO, pelaBia)).toMatchObject({ ok: false, erro: 'quem' });
    // o outro aparelho da Ana também pode
    const peloCelular = montarEntrada({ identidade: ana.ap2, certificado: ana.cert2 }, ESPACO, l.ultimo, 'papel', { pessoa: bia.publicas, papel: 'leitor' });
    expect(cabeNoRegistro(s, ESPACO, peloCelular)).toMatchObject({ ok: true });
    // fora de ordem, outro anterior, campo mexido
    expect(cabeNoRegistro(s, ESPACO, montarEntrada(anaAssina, ESPACO, { n: 1, id: l.ultimo!.id }, 'cancela', { alvo: 2 }))).toMatchObject({ ok: false, erro: 'ordem' });
    expect(cabeNoRegistro(s, ESPACO, montarEntrada(anaAssina, ESPACO, { n: l.ultimo!.n, id: idDaEntrada(l.entradas[0]!) }, 'cancela', { alvo: 2 }))).toMatchObject({ ok: false, erro: 'ordem' });
    const mexida = { ...l.entradas[1]!, papel: 'leitor' as const };
    expect(lerRegistro(ESPACO, [l.entradas[0], mexida, l.entradas[2]])).toMatchObject({ ok: false, erro: 'assinatura', n: 2 });
    expect(lerRegistro(ESPACO, [l.entradas[0], l.entradas[2]])).toMatchObject({ ok: false, erro: 'ordem', n: 2 });
    // o campo que a ação não usa
    const sobra = { ...montarEntrada(anaAssina, ESPACO, l.ultimo, 'cancela', { alvo: 2 }), sal: SAL };
    expect(cabeNoRegistro(s, ESPACO, sobra)).toMatchObject({ ok: false, erro: 'formato' });
  });

  it('as chaves: o membro abre as que o link trouxe; quem sai não tem a época nova', () => {
    const l = compartilhado();
    convidar(l, bia, 'editor');
    convidar(l, caio, 'leitor');
    let s = l.estado();
    expect(chaveiroDoEspaco(DOC, s, bia.endereco, bia.geracoes).epocas()).toEqual([0]);
    expect(membrosSemAChave(s)).toEqual([]);
    // a Ana tira o Caio: época nova, entregue só à Bia
    const nova = epocaSeguinte(s.atual, 1) as number;
    const chave = chaveDoDono(ana.g1.segredo, DOC, nova);
    l.por(anaAssina, 'sai', { pessoa: caio.publicas, epoca: nova, chaves: [entregarEpoca(chave, bia.declaracao)!] });
    s = l.estado();
    expect(s.atual).toBe(nova);
    expect(s.membros.has(caio.endereco)).toBe(false);
    expect(chaveiroDoEspaco(DOC, s, bia.endereco, bia.geracoes).atual()?.epoca).toBe(nova);
    expect(chaveiroDoEspaco(DOC, s, caio.endereco, caio.geracoes).atual()?.epoca).toBe(0);
    // os dois aparelhos da Ana refazem a mesma chave, sem entrega nenhuma
    const doCelular = chaveiroDoEspaco(DOC, s, ana.endereco, new Map([[1, chaveDeCaixa(ana.semente, 1).segredo]]));
    expect(paraBase64url(doCelular.daEpoca(nova)!.chave)).toBe(paraBase64url(chave.chave));
    // entregar a época nova a quem saiu não cabe
    const paraQuemSaiu = montarEntrada(anaAssina, ESPACO, l.ultimo, 'epoca', { epoca: nova + 1, chaves: [entregarEpoca(chaveDoDono(ana.g1.segredo, DOC, nova + 1), caio.declaracao)!] });
    expect(cabeNoRegistro(s, ESPACO, paraQuemSaiu)).toMatchObject({ ok: false, erro: 'regra' });
    // a época que não cresce
    expect(cabeNoRegistro(s, ESPACO, montarEntrada(anaAssina, ESPACO, l.ultimo, 'epoca', { epoca: nova }))).toMatchObject({ ok: false, erro: 'regra' });
    // a entrega feita por outro membro não vale (só a do dono ou da própria pessoa)
    expect(s.entregas.every((x) => x.para === bia.endereco || x.para === caio.endereco)).toBe(true);
  });

  it('o link: o que vai depois do # volta igual; o estragado é null', () => {
    const k = chaveDoDono(ana.g1.segredo, DOC, 0);
    const { segredo } = novoSegredoDeConvite();
    const t = escreverLink({ espaco: ESPACO, n: 3, segredo, doc: DOC, chaves: [k] });
    const l = lerLink(t);
    expect(l?.n).toBe(3);
    expect(paraBase64url(l!.chaves[0]!.chave)).toBe(paraBase64url(k.chave));
    for (const ruim of ['', '#', `${ESPACO}~0~x~${DOC}~0.x`, t.replace('~3~', '~a~'), `${t}~mais`, t.slice(0, -3)]) expect(lerLink(ruim)).toBeNull();
  });
});

describe('o PorteiroDoEspaco com documentos', () => {
  async function abrir(quem: typeof ana, ap: typeof ana.ap, porteiro: Porteiro, estado: EstadoDosMembros | null) {
    const p = await Documento.abrir({
      id: DOC,
      tipo: 'teste',
      armazem: new ArmazemMemoria(),
      identidade: ap,
      chaveiro: chaveiroDoEspaco(DOC, estado, quem.endereco, quem.geracoes),
      porteiro,
      canal: null,
    });
    return p;
  }
  function porteiroCom(estado: EstadoDosMembros | null) {
    const p = new PorteiroDoEspaco(ana.endereco);
    for (const c of [ana.cert, ana.cert2, bia.cert, caio.cert]) p.apresentar(c);
    p.usarLista(estado);
    return p;
  }
  async function escrever(d: Documento, chave: string, valor: string): Promise<Uint8Array[]> {
    const saiu: Uint8Array[] = [];
    const parar = d.aoSair((e) => saiu.push(e.bytes));
    d.mudar((y) => y.getMap('m').set(chave, valor));
    await d.descarregar();
    parar();
    return saiu;
  }

  it('sem lista, só o dono; com a lista, o editor escreve e o leitor só lê', async () => {
    expect(porteiroCom(null).aparelho(bia.ap.endereco)).toEqual({ ok: false, erro: 'desconhecido' });
    const l = compartilhado();
    convidar(l, bia, 'editor');
    convidar(l, caio, 'leitor');
    const s = l.estado();
    const daAna = await abrir(ana, ana.ap, porteiroCom(s), s);
    const daBia = await abrir(bia, bia.ap, porteiroCom(s), s);
    const doCaio = await abrir(caio, caio.ap, porteiroCom(s), s);
    expect(daBia.podeEscrever).toBe(true);
    expect(doCaio.podeEscrever).toBe(false);
    expect(() => doCaio.mudar((y) => y.getMap('m').set('x', 'caio'))).toThrow();

    const daAnaSaiu = await escrever(daAna, 'nome', 'Terra');
    expect((await daBia.receber(daAnaSaiu)).map((r) => r.r)).toEqual(['aceito']);
    const daBiaSaiu = await escrever(daBia, 'rio', 'Grande');
    expect((await daAna.receber(daBiaSaiu)).map((r) => r.r)).toEqual(['aceito']);
    expect((await doCaio.receber([...daAnaSaiu, ...daBiaSaiu])).map((r) => r.r)).toEqual(['aceito', 'aceito']);
    expect(doCaio.y.getMap('m').get('rio')).toBe('Grande');

    // um leitor que forja uma mudança (fora do Documento): recusada como sem-permissao
    const comoEditor = await abrir(caio, caio.ap, (() => {
      const p = porteiroCom(s);
      return { aparelho: (e: string) => p.aparelho(e), papel: () => 'editor' as const };
    })(), s);
    const forjada = await escrever(comoEditor, 'rio', 'Seco');
    expect((await daAna.receber(forjada)).map((r) => (r.r === 'recusado' ? r.motivo : r.r))).toEqual(['sem-permissao']);
    expect(daAna.y.getMap('m').get('rio')).toBe('Grande');
    for (const d of [daAna, daBia, doCaio, comoEditor]) await d.fechar();
  });

  it('quem saiu vale no que escreveu antes de sair, e não depois', async () => {
    const l = compartilhado();
    convidar(l, bia, 'editor');
    const antes = l.estado();
    const daBia = await abrir(bia, bia.ap, porteiroCom(antes), antes);
    const velho = await escrever(daBia, 'ilha', 'Verde');
    const nova = epocaSeguinte(antes.atual, 1) as number;
    l.por(anaAssina, 'sai', { pessoa: bia.publicas, epoca: nova });
    const depois = l.estado();
    const p = porteiroCom(depois);
    expect(p.papel(bia.endereco, DOC)).toBeNull();
    expect(p.papel(bia.endereco, DOC, 0)).toBe('editor');
    expect(p.papel(bia.endereco, DOC, nova)).toBeNull();
    const daAna = await abrir(ana, ana.ap, p, depois);
    expect((await daAna.receber(velho)).map((r) => r.r)).toEqual(['aceito']);
    // a Ana escreve na época nova; a Bia não tem a chave
    expect(chaveiroDoEspaco(DOC, depois, ana.endereco, ana.geracoes).atual()?.epoca).toBe(nova);
    const novo = await escrever(daAna, 'ilha', 'Azul');
    const biaDepois = await abrir(bia, bia.ap, porteiroCom(depois), depois);
    expect((await biaDepois.receber(novo)).map((r) => (r.r === 'recusado' ? r.motivo : r.r))).toEqual(['sem-chave']);
    for (const d of [daBia, daAna, biaDepois]) await d.fechar();
  });
});

describe('X9: a lista de membros v2, escopos por capítulo e árvore HKDF', () => {
  const HIST = '019d0000-0000-4000-8000-000000000001';
  const PLAN = `p.${HIST}`;
  const CONVERSA = `c.${HIST}`;
  const TAG1 = '0011223344556677';
  const TAG2 = '8899aabbccddeeff';
  const CAP1 = `k.${TAG1}.019d0000-0000-4000-8000-000000000010`;
  const CENA1 = `k.${TAG1}.019d0000-0000-4000-8000-000000000011`;
  const COM1 = `c.${TAG1}.019d0000-0000-4000-8000-000000000011`;
  const CENA2 = `k.${TAG2}.019d0000-0000-4000-8000-000000000021`;
  const COM2 = `c.${TAG2}.019d0000-0000-4000-8000-000000000021`;

  class ListaV2 {
    readonly entradas: EntradaDeMembrosV2[] = [];
    get ultimo() {
      const e = this.entradas[this.entradas.length - 1];
      return e ? { n: e.n, id: idDaEntrada(e) } : null;
    }
    por(quem: { identidade: typeof ana.ap; certificado: unknown }, acao: Parameters<typeof montarEntradaV2>[3], campos: Parameters<typeof montarEntradaV2>[4] = {}, quando = 1_000): EntradaDeMembrosV2 {
      const e = montarEntradaV2(quem, ESPACO, this.ultimo, acao, campos, quando);
      this.entradas.push(e);
      return e;
    }
    estado(): EstadoDosMembros {
      const r = lerRegistro(ESPACO, this.entradas);
      if (!r.ok) throw new Error(`lista v2 recusada: ${r.erro} na ${r.n}`);
      return r.estado as EstadoDosMembros;
    }
  }

  function compartilhadoV2() {
    const l = new ListaV2();
    const e1 = epocaSeguinte(0, 1) as number;
    l.por(anaAssina, 'dono', { pessoa: ana.publicas, papel: 'dono', sal: SAL, epoca: e1 });
    return { l, e1 };
  }

  function convidarV2(l: ListaV2, quem: typeof bia, papel: Papel, escopos: readonly string[], chavesDoLink: readonly ChaveDeEscopo[], ate = 5_000) {
    const { segredo, codigo } = novoSegredoDeConvite();
    const convite = l.por(anaAssina, 'convite', { papel, escopos, codigo, ate });
    const link = escreverLinkV2({ espaco: ESPACO, n: convite.n, segredo, doc: HIST, chaves: chavesDoLink });
    const lido = lerLinkV2(`#${link}`);
    expect(lido).not.toBeNull();
    l.por({ identidade: quem.ap, certificado: quem.cert }, 'aceita', {
      pessoa: quem.publicas,
      papel,
      escopos,
      alvo: convite.n,
      segredo: paraBase64url(segredo),
      chaves: lido!.chaves.map((k) => entregarEscopoParaMim(k, quem.endereco, 1, quem.g1.publica)),
    });
    return { convite, segredo, link };
  }

  it('mapeia documentos para escopos e valida permissões de leitura e escrita', () => {
    expect(escopoDoDoc(HIST)).toBe('capa');
    expect(escopoDoDoc(CONVERSA)).toBe('capa');
    expect(escopoDoDoc(PLAN)).toBe('plan');
    expect(escopoDoDoc(`c.p.${HIST}`)).toBe('plan');
    expect(escopoDoDoc(CAP1)).toBe(`cap:${TAG1}`);
    expect(escopoDoDoc(COM1)).toBe(`cap:${TAG1}`);
    expect(escopoDoDoc('k.')).toBeNull();
    expect(escopoDoDoc('p.')).toBeNull();
    expect(escopoDoDoc('c.')).toBeNull();

    const fechados = new Set([`cap:${TAG2}`]);
    // leitora beta só nos Capítulos 1: vê capa e cap:1, nunca escreve
    expect(podeVerDoc(HIST, 'leitor', ['capa', `cap:${TAG1}`], fechados)).toBe(true);
    expect(podeVerDoc(CENA1, 'leitor', ['capa', `cap:${TAG1}`], fechados)).toBe(true);
    expect(podeVerDoc(PLAN, 'leitor', ['capa', `cap:${TAG1}`], fechados)).toBe(false);
    expect(podeVerDoc(CENA2, 'leitor', ['capa', `cap:${TAG1}`], fechados)).toBe(false);
    expect(podeEscreverDoc(CENA1, 'leitor', ['capa', `cap:${TAG1}`], fechados)).toBe(false);
    // comentador: escreve só em c.* nos seus escopos
    expect(podeEscreverDoc(COM1, 'comentador', ['capa', `cap:${TAG1}`], fechados)).toBe(true);
    expect(podeEscreverDoc(CONVERSA, 'comentador', ['capa', `cap:${TAG1}`], fechados)).toBe(true);
    expect(podeEscreverDoc(CENA1, 'comentador', ['capa', `cap:${TAG1}`], fechados)).toBe(false);
    expect(podeEscreverDoc(COM2, 'comentador', ['*'], fechados)).toBe(false);
    // escritor restrito: não escreve na capa da história, mas escreve nas cenas e comentários dos seus capítulos
    expect(podeEscreverDoc(HIST, 'escritor', ['capa', `cap:${TAG1}`], fechados)).toBe(false);
    expect(podeEscreverDoc(CONVERSA, 'escritor', ['capa', `cap:${TAG1}`], fechados)).toBe(true);
    expect(podeEscreverDoc(CENA1, 'escritor', ['capa', `cap:${TAG1}`], fechados)).toBe(true);
    expect(podeEscreverDoc(CENA1, 'escritor', ['*'], fechados)).toBe(true);
    // B7: o `historia` é só do dono e do administrador, nem o escritor com `*` escreve ali
    expect(podeEscreverDoc(HIST, 'escritor', ['*'], fechados)).toBe(false);
  });

  it('árvore HKDF: K_abertos deriva abertos sem vazar capítulo fechado; K_cap_fechado é isolado', () => {
    const e1 = EPOCAS_POR_GERACAO;
    const kAb = chaveAbertos(ana.g1.segredo, ESPACO, e1);
    const kCapa = derivarDoEscopoAberto(kAb, 'capa');
    const kPlan = derivarDoEscopoAberto(kAb, 'plan');
    const kCap1 = derivarDoEscopoAberto(kAb, `cap:${TAG1}`);
    const kCap2Fechado = chaveDeCapituloFechado(ana.g1.segredo, ESPACO, TAG2, e1);
    const kCap2Aberto = derivarDoEscopoAberto(kAb, `cap:${TAG2}`);
    expect(paraBase64url(kCap2Fechado)).not.toBe(paraBase64url(kCap2Aberto));
    expect(paraBase64url(chaveDeEscopoDoDono(ana.g1.segredo, ESPACO, 'capa', e1).chave)).toBe(paraBase64url(kCapa));
    expect(paraBase64url(chaveDeEscopoDoDono(ana.g1.segredo, ESPACO, 'plan', e1).chave)).toBe(paraBase64url(kPlan));
    expect(paraBase64url(chaveDeEscopoDoDono(ana.g1.segredo, ESPACO, `cap:${TAG1}`, e1).chave)).toBe(paraBase64url(kCap1));
    expect(paraBase64url(chaveDeEscopoDoDono(ana.g1.segredo, ESPACO, `cap:${TAG2}`, e1, true).chave)).toBe(paraBase64url(kCap2Fechado));
    // chave do documento no escopo é determinística e muda por doc e época
    const kd1 = chaveDoDocNoEscopo(kCap1, CENA1, e1);
    const kd2 = chaveDoDocNoEscopo(kCap1, COM1, e1);
    expect(paraBase64url(kd1.chave)).not.toBe(paraBase64url(kd2.chave));
  });

  it('lista v2: 4 papéis, escopos, ação escopo (fechar/abrir sem quebrar abertos), ação sair e validações', () => {
    const { l, e1 } = compartilhadoV2();
    const kAb1 = chaveDeEscopoDoDono(ana.g1.segredo, ESPACO, 'abertos', e1);
    const kCapa1 = chaveDeEscopoDoDono(ana.g1.segredo, ESPACO, 'capa', e1);
    const kCap1_1 = chaveDeEscopoDoDono(ana.g1.segredo, ESPACO, `cap:${TAG1}`, e1);

    // Bia entra como escritora ampla ['*'] (recebe só K_abertos), Caio como comentador restrito ['capa', 'cap:TAG1']
    convidarV2(l, bia, 'escritor', ['*'], [kAb1]);
    convidarV2(l, caio, 'comentador', ['capa', `cap:${TAG1}`], [kCapa1, kCap1_1]);

    let s = l.estado();
    expect(s.versao).toBe(2);
    expect(s.membros.get(bia.endereco)?.papel).toBe('escritor');
    expect(s.membros.get(caio.endereco)?.papel).toBe('comentador');
    expect(membrosSemAChave(s)).toEqual([]);

    // Dono fecha cap:TAG2 (só Bia recebe? Não! Bia tem ['*'] sem 'cap:TAG2' explícito, então não recebe!)
    const e2 = epocaSeguinte(s.atual, 1) as number;
    l.por(anaAssina, 'escopo', { escopo: `cap:${TAG2}`, fechado: true, epoca: e2, chaves: [] });
    s = l.estado();
    expect(s.fechados.has(`cap:${TAG2}`)).toBe(true);
    expect(epocaAtualDoEscopo(s, 'capa')).toBe(e1); // capa continua em e1!
    expect(epocaAtualDoEscopo(s, `cap:${TAG2}`)).toBe(e2);
    // Bia ainda tem chaves completas porque ela não está no cap:TAG2 fechado
    expect(membrosSemAChave(s)).toEqual([]);
    // Chaveiro da Ana e da Bia para CENA2 (cap:TAG2): Ana tem 0 (pessoal), e1 (aberta antes) e e2 (fechada); Bia só tem e1!
    expect(chaveiroDoEspaco(CENA2, s, ana.endereco, ana.geracoes).epocas()).toEqual([0, e1, e2]);
    expect(chaveiroDoEspaco(CENA2, s, bia.endereco, bia.geracoes).epocas()).toEqual([e1]);
    expect(chaveiroDoEspaco(HIST, s, caio.endereco, caio.geracoes).epocas()).toEqual([e1]);
    expect(chaveiroDoEspaco(PLAN, s, caio.endereco, caio.geracoes).epocas()).toEqual([]);
    expect(escoposFaltando(s, bia.endereco)).toEqual([]);

    // Tentativa de entregar cap:TAG2 fechado para quem só tem ['*'] dá 'regra'
    const e2Ruim = epocaSeguinte(s.atual, 1) as number;
    const kCap2F = chaveDeEscopoDoDono(ana.g1.segredo, ESPACO, `cap:${TAG2}`, e2Ruim, true);
    expect(
      cabeNoRegistro(s, ESPACO, montarEntradaV2(anaAssina, ESPACO, l.ultimo, 'escopo', { escopo: `cap:${TAG2}`, fechado: true, epoca: e2Ruim, chaves: [entregarEscopo(kCap2F, bia.declaracao)!] })),
    ).toMatchObject({ ok: false, erro: 'regra' });

    // Reabrir cap:TAG2: Bia recebe a chave de cap:TAG2 em e3 (mesmo tendo ['*']), e preencherChaveiro atualiza o chaveiro já aberto
    const chBiaCena2 = chaveiroDoEspaco(CENA2, s, bia.endereco, bia.geracoes);
    expect(chBiaCena2.atual()?.epoca).toBe(e1);
    const e3 = epocaSeguinte(s.atual, 1) as number;
    const kCap2A = chaveDeEscopoDoDono(ana.g1.segredo, ESPACO, `cap:${TAG2}`, e3, false);
    l.por(anaAssina, 'escopo', { escopo: `cap:${TAG2}`, fechado: false, epoca: e3, chaves: [entregarEscopo(kCap2A, bia.declaracao)!] });
    s = l.estado();
    expect(s.fechados.has(`cap:${TAG2}`)).toBe(false);
    preencherChaveiro(chBiaCena2, s, bia.endereco, bia.geracoes);
    expect(chBiaCena2.atual()?.epoca).toBe(e3);

    // Caio sai por conta própria (sair): não precisa de entrada do dono; precisaNovaEpoca vira true
    const sairOutro = montarEntradaV2(anaAssina, ESPACO, l.ultimo, 'sair', { pessoa: caio.publicas });
    expect(cabeNoRegistro(s, ESPACO, sairOutro)).toMatchObject({ ok: false, erro: 'quem' });
    l.por({ identidade: caio.ap, certificado: caio.cert }, 'sair', { pessoa: caio.publicas });
    s = l.estado();
    expect(s.membros.has(caio.endereco)).toBe(false);
    expect(precisaNovaEpoca(s)).toBe(true);
    // O que Caio escreveu antes (época e1) continua válido no porteiro; na nova época e4, não vale mais
    const pAntes = new PorteiroDoEspaco(ana.endereco);
    for (const c of [ana.cert, bia.cert, caio.cert]) pAntes.apresentar(c);
    pAntes.usarLista(s);
    expect(pAntes.papel(caio.endereco, COM1)).toBeNull();
    expect(pAntes.papel(caio.endereco, COM1, e1)).toBe('comentador');

    const e4 = epocaSeguinte(s.atual, 1) as number;
    const kAb4 = chaveDeEscopoDoDono(ana.g1.segredo, ESPACO, 'abertos', e4);
    l.por(anaAssina, 'epoca', { epoca: e4, chaves: [entregarEscopo(kAb4, bia.declaracao)!] });
    s = l.estado();
    expect(precisaNovaEpoca(s)).toBe(false);
    pAntes.usarLista(s);
    expect(pAntes.papel(caio.endereco, COM1, e4)).toBeNull();
    expect(pAntes.papel(caio.endereco, COM1, e1)).toBe('comentador');

    // Misturar entrada v1 em lista v2 dá 'regra'; lerEntrada em v1 e v2 continua válido
    const v1Misturada = montarEntrada(anaAssina, ESPACO, l.ultimo, 'epoca', { epoca: epocaSeguinte(s.atual, 1) as number });
    expect(lerEntrada(v1Misturada).ok).toBe(true);
    expect(cabeNoRegistro(s, ESPACO, v1Misturada)).toMatchObject({ ok: false, erro: 'regra' });
  });

  it('RA-1/M1: tirar escopo pede troca de chave (global ao perder `*` ou capítulo aberto; `escopo` ao perder capítulo fechado)', () => {
    const { l, e1 } = compartilhadoV2();
    const nada = { global: false, fechados: [] };
    const chave = (escopo: string, epoca: number, fechado = false) => chaveDeEscopoDoDono(ana.g1.segredo, ESPACO, escopo, epoca, fechado);
    convidarV2(l, bia, 'escritor', ['*'], [chave('abertos', e1)]);
    convidarV2(l, caio, 'comentador', ['capa', `cap:${TAG1}`], [chave('capa', e1), chave(`cap:${TAG1}`, e1)]);
    expect(rotacoesPendentes(l.estado())).toEqual(nada);

    // Bia perde o `*`: ainda tem K_abertos de e1, que decifra capa, plan e todos os capítulos abertos → época global
    l.por(anaAssina, 'papel', { pessoa: bia.publicas, papel: 'escritor', escopos: ['capa', `cap:${TAG1}`], chaves: [] });
    let s = l.estado();
    expect(rotacoesPendentes(s)).toEqual({ global: true, fechados: [] });
    const e2 = epocaSeguinte(s.atual, 1) as number;
    l.por(anaAssina, 'epoca', {
      epoca: e2,
      chaves: [bia, caio].flatMap((p) => [entregarEscopo(chave('capa', e2), p.declaracao)!, entregarEscopo(chave(`cap:${TAG1}`, e2), p.declaracao)!]),
    });
    s = l.estado();
    expect(rotacoesPendentes(s)).toEqual(nada);
    expect(chaveiroDoEspaco(CENA2, s, bia.endereco, bia.geracoes).epocas()).toEqual([e1]); // o que vier em e2 no cap:TAG2, não lê
    expect(chaveiroDoEspaco(CENA1, s, bia.endereco, bia.geracoes).epocas()).toEqual([e1, e2]);

    // Bia volta ao `*` com o cap:TAG2, que fecha; depois perde o cap:TAG2 fechado (mantém o `*`) → só a entrada `escopo`
    l.por(anaAssina, 'papel', { pessoa: bia.publicas, papel: 'escritor', escopos: ['*', `cap:${TAG2}`], chaves: [entregarEscopo(chave('abertos', e2), bia.declaracao)!] });
    const e3 = epocaSeguinte(l.estado().atual, 1) as number;
    l.por(anaAssina, 'escopo', { escopo: `cap:${TAG2}`, fechado: true, epoca: e3, chaves: [entregarEscopo(chave(`cap:${TAG2}`, e3, true), bia.declaracao)!] });
    expect(rotacoesPendentes(l.estado())).toEqual(nada);
    l.por(anaAssina, 'papel', { pessoa: bia.publicas, papel: 'escritor', escopos: ['*'], chaves: [] });
    s = l.estado();
    expect(rotacoesPendentes(s)).toEqual({ global: false, fechados: [`cap:${TAG2}`] });
    const e4 = epocaSeguinte(s.atual, 1) as number;
    l.por(anaAssina, 'escopo', { escopo: `cap:${TAG2}`, fechado: true, epoca: e4, chaves: [] });
    s = l.estado();
    expect(rotacoesPendentes(s)).toEqual(nada);
    expect(chaveiroDoEspaco(CENA2, s, bia.endereco, bia.geracoes).epocas()).toEqual([e1, e2, e3]); // e4 não

    // Caio perde o cap:TAG1 aberto (chave derivada de K_abertos) → época global; mudar só o papel não pede nada
    l.por(anaAssina, 'papel', { pessoa: caio.publicas, papel: 'leitor', escopos: ['capa', `cap:${TAG1}`], chaves: [] });
    expect(rotacoesPendentes(l.estado())).toEqual(nada);
    l.por(anaAssina, 'papel', { pessoa: caio.publicas, papel: 'leitor', escopos: ['capa'], chaves: [] });
    expect(rotacoesPendentes(l.estado())).toEqual({ global: true, fechados: [] });

    // a época global cobre também o capítulo fechado perdido junto
    l.por(anaAssina, 'papel', { pessoa: bia.publicas, papel: 'escritor', escopos: ['*', `cap:${TAG2}`], chaves: [] });
    l.por(anaAssina, 'papel', { pessoa: caio.publicas, papel: 'leitor', escopos: ['capa', `cap:${TAG2}`], chaves: [] });
    s = l.estado();
    const e5 = epocaSeguinte(s.atual, 1) as number;
    l.por(anaAssina, 'epoca', {
      epoca: e5,
      chaves: [
        entregarEscopo(chave('abertos', e5), bia.declaracao)!,
        entregarEscopo(chave(`cap:${TAG2}`, e5, true), bia.declaracao)!,
        entregarEscopo(chave('capa', e5), caio.declaracao)!,
        entregarEscopo(chave(`cap:${TAG2}`, e5, true), caio.declaracao)!,
      ],
    });
    expect(rotacoesPendentes(l.estado())).toEqual(nada);
    l.por(anaAssina, 'papel', { pessoa: bia.publicas, papel: 'escritor', escopos: ['capa'], chaves: [] });
    expect(rotacoesPendentes(l.estado())).toEqual({ global: true, fechados: [] });

    // quem sai por conta própria continua pedindo a época global
    l.por({ identidade: caio.ap, certificado: caio.cert }, 'sair', { pessoa: caio.publicas });
    expect(rotacoesPendentes(l.estado()).global).toBe(true);
  });

  it('RA-1/M2: depois de um `sair`, fechar ou abrir um capítulo não apaga o pedido de época global', () => {
    const { l, e1 } = compartilhadoV2();
    const chave = (escopo: string, epoca: number, fechado = false) => chaveDeEscopoDoDono(ana.g1.segredo, ESPACO, escopo, epoca, fechado);
    convidarV2(l, bia, 'escritor', ['*', `cap:${TAG2}`], [chave('abertos', e1)]);
    convidarV2(l, caio, 'escritor', ['*'], [chave('abertos', e1)]);

    // Caio sai: a saída fica em atual + 1 e pede a época global
    l.por({ identidade: caio.ap, certificado: caio.cert }, 'sair', { pessoa: caio.publicas });
    let s = l.estado();
    expect(precisaNovaEpoca(s)).toBe(true);

    // Antes de a época global sair, o dono fecha o cap:TAG2 (época nova só desse escopo): o `atual` passa a saída, mas o
    // K_abertos de e1 que o Caio guarda continua vigente na capa, no planejamento e nos capítulos abertos
    const e2 = epocaSeguinte(s.atual, 1) as number;
    l.por(anaAssina, 'escopo', { escopo: `cap:${TAG2}`, fechado: true, epoca: e2, chaves: [entregarEscopo(chave(`cap:${TAG2}`, e2, true), bia.declaracao)!] });
    s = l.estado();
    expect(s.atual).toBeGreaterThanOrEqual(s.saidas.get(caio.endereco)!.epoca);
    expect(epocaAtualDoEscopo(s, 'abertos')).toBe(e1);
    expect(precisaNovaEpoca(s)).toBe(true);
    expect(rotacoesPendentes(s)).toEqual({ global: true, fechados: [] });

    // reabrir o capítulo também não apaga
    const e3 = epocaSeguinte(s.atual, 1) as number;
    l.por(anaAssina, 'escopo', { escopo: `cap:${TAG2}`, fechado: false, epoca: e3, chaves: [entregarEscopo(chave(`cap:${TAG2}`, e3), bia.declaracao)!] });
    expect(precisaNovaEpoca(l.estado())).toBe(true);

    // só a época global atende
    const e4 = epocaSeguinte(l.estado().atual, 1) as number;
    l.por(anaAssina, 'epoca', { epoca: e4, chaves: [entregarEscopo(chave('abertos', e4), bia.declaracao)!] });
    s = l.estado();
    expect(precisaNovaEpoca(s)).toBe(false);
    expect(rotacoesPendentes(s)).toEqual({ global: false, fechados: [] });
  });

  it('PorteiroDoEspaco com Documento: comentador só comenta, escritor restrito não edita capa, leitor lê só o que pode', async () => {
    const { l, e1 } = compartilhadoV2();
    const kCapa1 = chaveDeEscopoDoDono(ana.g1.segredo, ESPACO, 'capa', e1);
    const kCap1_1 = chaveDeEscopoDoDono(ana.g1.segredo, ESPACO, `cap:${TAG1}`, e1);

    // Bia: escritora restrita (capa + cap:1); Caio: comentador restrito (capa + cap:1)
    convidarV2(l, bia, 'escritor', ['capa', `cap:${TAG1}`], [kCapa1, kCap1_1]);
    convidarV2(l, caio, 'comentador', ['capa', `cap:${TAG1}`], [kCapa1, kCap1_1]);
    const s = l.estado();

    const porteiro = new PorteiroDoEspaco(ana.endereco);
    for (const c of [ana.cert, bia.cert, caio.cert]) porteiro.apresentar(c);
    porteiro.usarLista(s);

    const abrirDoc = (docId: string, quem: typeof ana, extra: { papeisQueEscrevem?: ReadonlySet<Papel> } = {}) =>
      Documento.abrir({
        id: docId,
        tipo: 'teste',
        armazem: new ArmazemMemoria(),
        identidade: quem.ap,
        chaveiro: chaveiroDoEspaco(docId, s, quem.endereco, quem.geracoes),
        porteiro,
        canal: null,
        ...extra,
      });

    // Capa (`historia`): Bia (escritor restrito) lê, mas não escreve nem faz base
    const histAna = await abrirDoc(HIST, ana);
    const histBia = await abrirDoc(HIST, bia);
    expect(histBia.podeEscrever).toBe(false);
    expect(histBia.podeFazerBase).toBe(false);
    expect(() => histBia.mudar((y) => y.getMap('m').set('titulo', 'Outro'))).toThrow();

    // Capítulo 1: Bia escreve (mas não faz base); Caio (comentador) NÃO escreve em CENA1, só em COM1
    const cenaBia = await abrirDoc(CENA1, bia);
    const cenaCaio = await abrirDoc(CENA1, caio);
    const comAna = await abrirDoc(COM1, ana, { papeisQueEscrevem: PAPEIS_QUE_COMENTAM });
    const comCaio = await abrirDoc(COM1, caio, { papeisQueEscrevem: PAPEIS_QUE_COMENTAM });
    expect(cenaBia.podeEscrever).toBe(true);
    expect(cenaBia.podeFazerBase).toBe(false);
    expect(cenaCaio.podeEscrever).toBe(false);
    expect(comCaio.podeEscrever).toBe(true);
    expect(comCaio.podeFazerBase).toBe(false);

    const saiuCom: Uint8Array[] = [];
    comCaio.aoSair((e) => saiuCom.push(e.bytes));
    comCaio.mudar((y) => y.getMap('fios').set('f1', 'Bom trecho'));
    await comCaio.descarregar();
    expect((await comAna.receber(saiuCom)).map((r) => r.r)).toEqual(['aceito']);
    expect(comAna.y.getMap('fios').get('f1')).toBe('Bom trecho');

    for (const d of [histAna, histBia, cenaBia, cenaCaio, comAna, comCaio]) await d.fechar();
  });

  it('RA-1/B5: fora de `c.*` o comentador é leitor, mesmo num documento de texto aberto com `PAPEIS_QUE_COMENTAM` por engano', async () => {
    const { l, e1 } = compartilhadoV2();
    const kCapa1 = chaveDeEscopoDoDono(ana.g1.segredo, ESPACO, 'capa', e1);
    const kCap1_1 = chaveDeEscopoDoDono(ana.g1.segredo, ESPACO, `cap:${TAG1}`, e1);
    convidarV2(l, caio, 'comentador', ['capa', `cap:${TAG1}`], [kCapa1, kCap1_1]);
    const s = l.estado();

    const porteiro = new PorteiroDoEspaco(ana.endereco);
    for (const c of [ana.cert, caio.cert]) porteiro.apresentar(c);
    porteiro.usarLista(s);

    // o papel por documento: comentador só nos `c.*` (comentários e conversa); na capa e na cena, leitor; fora do escopo, nada
    expect(porteiro.papel(caio.endereco, COM1)).toBe('comentador');
    expect(porteiro.papel(caio.endereco, `c.${HIST}`)).toBe('comentador');
    expect(porteiro.papel(caio.endereco, HIST)).toBe('leitor');
    expect(porteiro.papel(caio.endereco, CENA1)).toBe('leitor');
    expect(porteiro.papel(caio.endereco, CENA1, e1)).toBe('leitor');
    expect(porteiro.papel(caio.endereco, CENA2)).toBeNull();

    // o app que abre a cena com `PAPEIS_QUE_COMENTAM` por engano: o Caio não escreve nela
    const abrirDoc = (docId: string, quem: typeof ana, p: Porteiro = porteiro) =>
      Documento.abrir({
        id: docId,
        tipo: 'teste',
        armazem: new ArmazemMemoria(),
        identidade: quem.ap,
        chaveiro: chaveiroDoEspaco(docId, s, quem.endereco, quem.geracoes),
        porteiro: p,
        canal: null,
        papeisQueEscrevem: PAPEIS_QUE_COMENTAM,
      });
    const cenaCaio = await abrirDoc(CENA1, caio);
    expect(cenaCaio.podeEscrever).toBe(false);
    expect(() => cenaCaio.mudar((y) => y.getText('texto').insert(0, 'Mexi'))).toThrow();

    // e a mudança que ele mandar mesmo assim (um app com o porteiro de antes, que o via como comentador) é recusada
    const porteiroDeAntes: Porteiro = { aparelho: (e) => porteiro.aparelho(e), papel: (p, d, ep) => porteiro.papel(p, d, ep) && 'comentador' };
    const cenaCaioAntes = await abrirDoc(CENA1, caio, porteiroDeAntes);
    const cenaAna = await abrirDoc(CENA1, ana);
    const saiu: Uint8Array[] = [];
    cenaCaioAntes.aoSair((e) => saiu.push(e.bytes));
    cenaCaioAntes.mudar((y) => y.getText('texto').insert(0, 'Mexi'));
    await cenaCaioAntes.descarregar();
    expect(saiu.length).toBeGreaterThan(0);
    expect((await cenaAna.receber(saiu)).map((r) => r.r)).toEqual(['recusado']);
    expect(cenaAna.y.getText('texto').toString()).toBe('');

    for (const d of [cenaCaio, cenaCaioAntes, cenaAna]) await d.fechar();
  });

  it('link v2: escreve, lê e recusa os formatos inválidos', () => {
    const e1 = EPOCAS_POR_GERACAO;
    const kAb = chaveDeEscopoDoDono(ana.g1.segredo, ESPACO, 'abertos', e1);
    const { segredo } = novoSegredoDeConvite();
    const txt = escreverLinkV2({ espaco: ESPACO, n: 4, segredo, doc: HIST, chaves: [kAb] });
    const lido = lerLinkV2(`#${txt}`);
    expect(lido?.n).toBe(4);
    expect(lido?.chaves).toHaveLength(1);
    expect(lido?.chaves[0]?.escopo).toBe('abertos');
    expect(lido?.chaves[0]?.epoca).toBe(e1);
    expect(paraBase64url(lido!.chaves[0]!.chave)).toBe(paraBase64url(kAb.chave));
    for (const ruim of ['', '#', txt.replace(/^2~/, '3~'), txt.replace(`.${e1}.`, '.0.'), `${txt}~x`, txt.slice(0, -3)]) {
      expect(lerLinkV2(ruim)).toBeNull();
    }
  });
});

describe('B7: o administrador, as épocas sorteadas, o escopo caps e a árvore 2', () => {
  const davi = pessoa('Davi');
  const HIST = '019e0000-0000-4000-8000-000000000001';
  const PLAN = `p.${HIST}`;
  const TAG1 = '0011223344556677';
  const TAG2 = '8899aabbccddeeff';
  const TAG3 = 'aabbccddeeff0011';
  const CENA1 = `k.${TAG1}.019e0000-0000-4000-8000-000000000011`;
  const CENA2 = `k.${TAG2}.019e0000-0000-4000-8000-000000000021`;
  const CENA3 = `k.${TAG3}.019e0000-0000-4000-8000-000000000031`;
  const assina = (p: typeof ana) => ({ identidade: p.ap, certificado: p.cert });
  /** A chave que a Ana deriva do segredo dela, na árvore 2. */
  const daAna = (escopo: string, epoca: number, fechado = false) => chaveDeEscopoDoDono(ana.g1.segredo, ESPACO, escopo, epoca, fechado, 2);
  const para = (k: ChaveDeEscopo, ...quem: (typeof ana)[]) => quem.map((p) => entregarEscopo(k, p.declaracao)!);
  const b64 = (k: Uint8Array | undefined) => (k ? paraBase64url(k) : null);

  /** A lista como o app da B7 escreve: toda entrada com o campo `arvore`. */
  class ListaB7 {
    readonly entradas: EntradaDeMembrosV2[] = [];
    get ultimo() {
      const e = this.entradas[this.entradas.length - 1];
      return e ? { n: e.n, id: idDaEntrada(e) } : null;
    }
    montar(quem: typeof ana, acao: Parameters<typeof montarEntradaComArvore>[3], campos: Parameters<typeof montarEntradaComArvore>[4] = {}): EntradaDeMembrosV2 {
      return montarEntradaComArvore(assina(quem), ESPACO, this.ultimo, acao, campos, 1_000);
    }
    por(quem: typeof ana, acao: Parameters<typeof montarEntradaComArvore>[3], campos: Parameters<typeof montarEntradaComArvore>[4] = {}): EntradaDeMembrosV2 {
      const e = this.montar(quem, acao, campos);
      this.entradas.push(e);
      return e;
    }
    /** A entrada cabe (sem entrar na lista)? */
    cabe(quem: typeof ana, acao: Parameters<typeof montarEntradaComArvore>[3], campos: Parameters<typeof montarEntradaComArvore>[4] = {}) {
      return cabeNoRegistro(this.estado(), ESPACO, this.montar(quem, acao, campos));
    }
    estado(): EstadoDosMembros {
      const r = lerRegistro(ESPACO, this.entradas);
      if (!r.ok) throw new Error(`lista B7 recusada: ${r.erro} na ${r.n}`);
      return r.estado as EstadoDosMembros;
    }
    proxima(): number {
      return epocaSeguinte(this.estado().atual, 1) as number;
    }
  }

  function novaLista() {
    const l = new ListaB7();
    const e1 = epocaSeguinte(0, 1) as number;
    l.por(ana, 'dono', { pessoa: ana.publicas, papel: 'dono', sal: SAL, epoca: e1 });
    return { l, e1 };
  }

  /** O convite (de `por`) e o aceite de `quem`, com as chaves que o link levaria. */
  function entrar(l: ListaB7, quem: typeof ana, papel: Papel, escopos: readonly string[], chaves: readonly ChaveDeEscopo[], por = ana) {
    const { segredo, codigo } = novoSegredoDeConvite();
    const convite = l.por(por, 'convite', { papel, escopos, codigo, ate: 5_000 });
    l.por(quem, 'aceita', {
      pessoa: quem.publicas,
      papel,
      escopos,
      alvo: convite.n,
      segredo: paraBase64url(segredo),
      chaves: chaves.map((k) => entregarEscopoParaMim(k, quem.endereco, 1, quem.g1.publica)),
    });
    return convite;
  }

  const convite = (papel: Papel, escopos: readonly string[]) => ({ papel, escopos, codigo: novoSegredoDeConvite().codigo, ate: 5_000 });
  const recusa = (erro: string) => ({ ok: false, erro });

  it('o campo arvore: 2 nas ações que abrem época e null nas outras; sem ele não há administrador nem caps; depois dele, toda entrada o tem', () => {
    const { l, e1 } = novaLista();
    const s = l.estado();
    expect(s.comArvore).toBe(true);
    expect(arvoreDaEpoca(s, e1)).toBe(2);
    expect(l.entradas[0]!.arvore).toBe(2);
    expect(l.montar(ana, 'convite', convite('leitor', ['capa'])).arvore).toBeNull();

    // o valor errado do campo é formato
    expect(lerEntrada(montarEntradaV2(anaAssina, ESPACO, l.ultimo, 'convite', { ...convite('leitor', ['capa']), arvore: 2 })).ok).toBe(false);
    expect(lerEntrada(montarEntradaV2(anaAssina, ESPACO, l.ultimo, 'epoca', { epoca: l.proxima(), arvore: null })).ok).toBe(false);
    expect(lerEntrada(montarEntradaV2(anaAssina, ESPACO, l.ultimo, 'epoca', { epoca: l.proxima(), arvore: 2 })).ok).toBe(true);

    // sem o campo (o formato da X9-1), o administrador e o caps não existem
    expect(lerEntrada(montarEntradaV2(anaAssina, ESPACO, l.ultimo, 'convite', convite('admin', ['*'])))).toMatchObject(recusa('formato'));
    expect(lerEntrada(montarEntradaV2(anaAssina, ESPACO, l.ultimo, 'convite', convite('leitor', ['caps'])))).toMatchObject(recusa('formato'));
    expect(lerEntrada(montarEntradaV2(anaAssina, ESPACO, l.ultimo, 'epoca', { epoca: l.proxima(), chaves: para(daAna('caps', l.proxima()), bia) }))).toMatchObject(recusa('formato'));

    // depois da primeira entrada com o campo, uma sem ele não cabe
    expect(cabeNoRegistro(s, ESPACO, montarEntradaV2(anaAssina, ESPACO, l.ultimo, 'convite', convite('leitor', ['capa'])))).toMatchObject(recusa('regra'));

    // a lista da X9-1 passa à árvore 2 com uma entrada nova (aqui a `epoca` da Ana); a época de antes continua na árvore 1
    const x9: EntradaDeMembrosV2[] = [montarEntradaV2(anaAssina, ESPACO, null, 'dono', { pessoa: ana.publicas, papel: 'dono', sal: SAL, epoca: e1 })];
    const ult = () => ({ n: x9[x9.length - 1]!.n, id: idDaEntrada(x9[x9.length - 1]!) });
    let r = lerRegistro(ESPACO, x9);
    expect(r.ok && r.estado?.comArvore).toBe(false);
    // na lista ainda da árvore 1, o caps não cabe nem com o campo (a época global é da árvore 1); o administrador cabe
    const sX9 = (r as { estado: EstadoDosMembros }).estado;
    expect(cabeNoRegistro(sX9, ESPACO, montarEntradaComArvore(anaAssina, ESPACO, ult(), 'convite', convite('leitor', ['caps'])))).toMatchObject(recusa('regra'));
    expect(cabeNoRegistro(sX9, ESPACO, montarEntradaComArvore(anaAssina, ESPACO, ult(), 'convite', convite('admin', ['*'])))).toMatchObject({ ok: true });
    const e2 = epocaSeguinte(e1, 1) as number;
    x9.push(montarEntradaComArvore(anaAssina, ESPACO, ult(), 'epoca', { epoca: e2 }));
    r = lerRegistro(ESPACO, x9);
    expect(r.ok).toBe(true);
    const sMig = (r as { estado: EstadoDosMembros }).estado;
    expect([arvoreDaEpoca(sMig, e1), arvoreDaEpoca(sMig, e2)]).toEqual([1, 2]);
    // a Ana deriva cada época na árvore dela
    const kAb1 = chaveAbertos(ana.g1.segredo, ESPACO, e1);
    const kAb2 = chaveAbertos(ana.g1.segredo, ESPACO, e2);
    const ch = chaveiroDoEspaco(CENA1, sMig, ana.endereco, ana.geracoes);
    expect(b64(ch.daEpoca(e1)?.chave)).toBe(b64(chaveDoDocNoEscopo(derivarDoEscopoAberto(kAb1, `cap:${TAG1}`, 1), CENA1, e1).chave));
    expect(b64(ch.daEpoca(e2)?.chave)).toBe(b64(chaveDoDocNoEscopo(derivarDoEscopoAberto(kAb2, `cap:${TAG1}`, 2), CENA1, e2).chave));
    // agora o caps cabe; a chave de caps só vale numa época global da árvore 2
    const c = novoSegredoDeConvite();
    x9.push(montarEntradaComArvore(anaAssina, ESPACO, ult(), 'convite', { papel: 'leitor', escopos: ['caps'], codigo: c.codigo, ate: 5_000 }));
    const sConv = (lerRegistro(ESPACO, x9) as { estado: EstadoDosMembros }).estado;
    const aceite = (k: ChaveDeEscopo) =>
      montarEntradaComArvore({ identidade: caio.ap, certificado: caio.cert }, ESPACO, ult(), 'aceita', {
        pessoa: caio.publicas,
        papel: 'leitor',
        escopos: ['caps'],
        alvo: x9.length,
        segredo: paraBase64url(c.segredo),
        chaves: [entregarEscopoParaMim(k, caio.endereco, 1, caio.g1.publica)],
      }, 1_000);
    expect(cabeNoRegistro(sConv, ESPACO, aceite({ espaco: ESPACO, escopo: 'caps', epoca: e1, chave: derivarDoEscopoAberto(kAb1, 'capa') }))).toMatchObject(recusa('regra'));
    expect(cabeNoRegistro(sConv, ESPACO, aceite(daAna('caps', e2)))).toMatchObject({ ok: true });
    // e a entrada sem o campo, depois da migração, não cabe
    expect(cabeNoRegistro(sConv, ESPACO, montarEntradaV2(anaAssina, ESPACO, ult(), 'cancela', { alvo: x9.length }))).toMatchObject(recusa('regra'));
  });

  it('o administrador cuida da lista: convida, cancela, muda papel, tira e sai; o que toca outro administrador é só do dono', () => {
    const { l, e1 } = novaLista();
    entrar(l, bia, 'admin', ['*'], [daAna('abertos', e1)]);
    expect(l.estado().membros.get(bia.endereco)?.papel).toBe('admin');
    expect(cuidaDaLista(l.estado(), bia.endereco)).toBe(true);
    expect(cuidaDaLista(l.estado(), ana.endereco)).toBe(true);
    // o administrador tem `*` e só `*`
    expect(l.cabe(ana, 'convite', convite('admin', ['capa']))).toMatchObject(recusa('regra'));
    expect(l.cabe(ana, 'convite', convite('admin', ['*', `cap:${TAG1}`]))).toMatchObject(recusa('regra'));

    // a Bia convida o Caio (escritor só nos capítulos) e cancela um convite dela
    entrar(l, caio, 'escritor', ['caps'], [daAna('caps', e1)], bia);
    expect(cuidaDaLista(l.estado(), caio.endereco)).toBe(false);
    const dela = l.por(bia, 'convite', convite('leitor', ['capa']));
    l.por(bia, 'cancela', { alvo: dela.n });
    // quem não cuida da lista não convida
    expect(l.cabe(caio, 'convite', convite('leitor', ['capa']))).toMatchObject(recusa('quem'));

    // convidar, cancelar o convite de um administrador: só o dono
    expect(l.cabe(bia, 'convite', convite('admin', ['*']))).toMatchObject(recusa('quem'));
    const deAdmin = l.por(ana, 'convite', convite('admin', ['*']));
    expect(l.cabe(bia, 'cancela', { alvo: deAdmin.n })).toMatchObject(recusa('quem'));
    l.por(ana, 'cancela', { alvo: deAdmin.n });
    entrar(l, davi, 'admin', ['*'], [daAna('abertos', e1)]);

    // a Bia muda o papel do Caio, mas não o promove
    l.por(bia, 'papel', { pessoa: caio.publicas, papel: 'comentador', escopos: ['caps'], chaves: [] });
    expect(l.estado().membros.get(caio.endereco)?.papel).toBe('comentador');
    expect(l.cabe(bia, 'papel', { pessoa: caio.publicas, papel: 'admin', escopos: ['*'], chaves: [] })).toMatchObject(recusa('quem'));
    // no outro administrador, a Bia só completa as chaves (nada muda)
    l.por(bia, 'papel', { pessoa: davi.publicas, papel: 'admin', escopos: ['*'], chaves: para(daAna('abertos', e1), davi) });
    expect(l.cabe(bia, 'papel', { pessoa: davi.publicas, papel: 'escritor', escopos: ['*'], chaves: [] })).toMatchObject(recusa('quem'));
    expect(l.cabe(bia, 'papel', { pessoa: bia.publicas, papel: 'escritor', escopos: ['*'], chaves: [] })).toMatchObject(recusa('quem'));
    expect(l.cabe(bia, 'sai', { pessoa: davi.publicas, epoca: l.proxima(), chaves: [] })).toMatchObject(recusa('quem'));
    expect(l.cabe(bia, 'sai', { pessoa: bia.publicas, epoca: l.proxima(), chaves: [] })).toMatchObject(recusa('quem'));
    // o dono não é membro: ninguém muda o papel dele
    expect(l.cabe(bia, 'papel', { pessoa: ana.publicas, papel: 'leitor', escopos: ['capa'], chaves: [] })).toMatchObject(recusa('regra'));

    // a Bia tira o Caio: a época nova é sorteada e vai também à Ana
    const e2 = l.proxima();
    const kAb2 = sortearChaveDeEscopo(ESPACO, 'abertos', e2);
    expect(l.cabe(bia, 'sai', { pessoa: caio.publicas, epoca: e2, chaves: para(kAb2, caio, ana) })).toMatchObject(recusa('regra'));
    l.por(bia, 'sai', { pessoa: caio.publicas, epoca: e2, chaves: para(kAb2, ana, bia, davi) });
    let s = l.estado();
    expect(s.membros.has(caio.endereco)).toBe(false);
    expect(s.epocasSorteadas.has(e2)).toBe(true);
    expect(arvoreDaEpoca(s, e2)).toBe(2);
    // o Caio não cuida mais de nada; a Bia sai por conta própria e depois também não
    l.por(bia, 'sair', { pessoa: bia.publicas });
    s = l.estado();
    expect(cuidaDaLista(s, bia.endereco)).toBe(false);
    expect(precisaNovaEpoca(s)).toBe(true);
    expect(l.cabe(bia, 'convite', convite('leitor', ['capa']))).toMatchObject(recusa('quem'));
    // o dono tira o outro administrador
    l.por(ana, 'sai', { pessoa: davi.publicas, epoca: l.proxima(), chaves: [] });
    expect(l.estado().membros.size).toBe(0);
  });

  it('a época que o administrador abre é sorteada, vai também ao dono, e o dono lê tudo pela entrega', () => {
    const { l, e1 } = novaLista();
    entrar(l, bia, 'admin', ['*'], [daAna('abertos', e1)]);
    entrar(l, caio, 'escritor', ['*', `cap:${TAG2}`], [daAna('abertos', e1)]);
    // a Ana fecha o Capítulo 2 (a chave dele sai do segredo dela)
    const e2 = l.proxima();
    l.por(ana, 'escopo', { escopo: `cap:${TAG2}`, fechado: true, epoca: e2, chaves: para(daAna(`cap:${TAG2}`, e2, true), bia, caio) });

    // a Bia abre a época global e3: sorteia `abertos` e a chave do capítulo fechado; as duas vão à Ana
    const e3 = l.proxima();
    const kAb3 = sortearChaveDeEscopo(ESPACO, 'abertos', e3);
    const kT2e3 = sortearChaveDeEscopo(ESPACO, `cap:${TAG2}`, e3);
    const base = [...para(kAb3, bia, caio), ...para(kT2e3, bia, caio)];
    expect(l.cabe(bia, 'epoca', { epoca: e3, chaves: base })).toMatchObject(recusa('regra'));
    expect(l.cabe(bia, 'epoca', { epoca: e3, chaves: [...base, ...para(kAb3, ana)] })).toMatchObject(recusa('regra'));
    l.por(bia, 'epoca', { epoca: e3, chaves: [...base, ...para(kAb3, ana), ...para(kT2e3, ana)] });
    let s = l.estado();
    expect([...s.epocasSorteadas]).toEqual([e3]);
    expect(rotacoesPendentes(s)).toEqual({ global: false, fechados: [] });

    // o capítulo aberto: a Ana deriva e1 e lê e3 pela entrega; a mesma chave do Caio
    const anaCena1 = chaveiroDoEspaco(CENA1, s, ana.endereco, ana.geracoes);
    const caioCena1 = chaveiroDoEspaco(CENA1, s, caio.endereco, caio.geracoes);
    expect(anaCena1.epocas()).toEqual([0, e1, e3]);
    expect(caioCena1.epocas()).toEqual([e1, e3]);
    for (const e of [e1, e3]) expect(b64(anaCena1.daEpoca(e)?.chave)).toBe(b64(caioCena1.daEpoca(e)?.chave));
    // o capítulo fechado: a Ana tem e1 (aberto), e2 (dela) e e3 (sorteada); o Caio também
    const anaCena2 = chaveiroDoEspaco(CENA2, s, ana.endereco, ana.geracoes);
    const caioCena2 = chaveiroDoEspaco(CENA2, s, caio.endereco, caio.geracoes);
    expect(anaCena2.epocas()).toEqual([0, e1, e2, e3]);
    expect(caioCena2.epocas()).toEqual([e1, e2, e3]);
    for (const e of [e1, e2, e3]) expect(b64(anaCena2.daEpoca(e)?.chave)).toBe(b64(caioCena2.daEpoca(e)?.chave));
    expect(b64(anaCena2.daEpoca(e3)?.chave)).toBe(b64(chaveDoDocNoEscopo(kT2e3.chave, CENA2, e3).chave));
    // e a capa da e3 sai de `abertos` na árvore 2
    expect(b64(chaveiroDoEspaco(HIST, s, ana.endereco, ana.geracoes).daEpoca(e3)?.chave)).toBe(b64(chaveDoDocNoEscopo(derivarDoEscopoAberto(kAb3.chave, 'capa', 2), HIST, e3).chave));

    // o dono só recebe chave na época sorteada: na época que ele mesmo abre, não
    const e4 = l.proxima();
    expect(l.cabe(ana, 'epoca', { epoca: e4, chaves: para(daAna('abertos', e4), ana) })).toMatchObject(recusa('regra'));

    // a Bia reabre o Capítulo 2: a chave da época do capítulo é sorteada e vai à Ana
    const kT2e4 = sortearChaveDeEscopo(ESPACO, `cap:${TAG2}`, e4);
    expect(l.cabe(bia, 'escopo', { escopo: `cap:${TAG2}`, fechado: false, epoca: e4, chaves: para(kT2e4, bia, caio) })).toMatchObject(recusa('regra'));
    l.por(bia, 'escopo', { escopo: `cap:${TAG2}`, fechado: false, epoca: e4, chaves: para(kT2e4, bia, caio, ana) });
    s = l.estado();
    preencherChaveiro(anaCena2, s, ana.endereco, ana.geracoes);
    expect(anaCena2.atual()?.epoca).toBe(e4);
    expect(b64(anaCena2.daEpoca(e4)?.chave)).toBe(b64(chaveDoDocNoEscopo(kT2e4.chave, CENA2, e4).chave));

    // a Bia tira o Caio: sem capítulo fechado, só `abertos` vai à Ana; a quem sai, nada
    const e5 = l.proxima();
    const kAb5 = sortearChaveDeEscopo(ESPACO, 'abertos', e5);
    expect(l.cabe(bia, 'sai', { pessoa: caio.publicas, epoca: e5, chaves: para(kAb5, bia) })).toMatchObject(recusa('regra'));
    l.por(bia, 'sai', { pessoa: caio.publicas, epoca: e5, chaves: para(kAb5, bia, ana) });
    s = l.estado();
    expect(chaveiroDoEspaco(CENA1, s, ana.endereco, ana.geracoes).epocas()).toEqual([0, e1, e3, e5]);
    expect(chaveiroDoEspaco(CENA1, s, caio.endereco, caio.geracoes).epocas()).toEqual([e1, e3]);
    // a época que o dono abre depois volta a sair do segredo dele
    const e6 = l.proxima();
    l.por(ana, 'epoca', { epoca: e6, chaves: para(daAna('abertos', e6), bia) });
    s = l.estado();
    expect(s.epocasSorteadas.has(e6)).toBe(false);
    expect(b64(chaveiroDoEspaco(CENA1, s, ana.endereco, ana.geracoes).daEpoca(e6)?.chave)).toBe(b64(chaveiroDoEspaco(CENA1, s, bia.endereco, bia.geracoes).daEpoca(e6)?.chave));
  });

  it('a entrega de papel e de aceita só cita época que já existe; a época sorteada vai também a quem assina, e o rebaixado pede troca', () => {
    const { l, e1 } = novaLista();
    entrar(l, bia, 'admin', ['*'], [daAna('abertos', e1)]);
    entrar(l, caio, 'escritor', ['*', `cap:${TAG2}`], [daAna('abertos', e1)]);
    const e2 = l.proxima();
    l.por(ana, 'escopo', { escopo: `cap:${TAG2}`, fechado: true, epoca: e2, chaves: para(daAna(`cap:${TAG2}`, e2, true), bia, caio) });

    // uma época que ainda não existe (a próxima, ou uma de geração alta) não entra pelo papel, nem do dono
    const mesmo = { pessoa: caio.publicas, papel: 'escritor' as Papel, escopos: ['*', `cap:${TAG2}`] };
    const futura = l.proxima();
    const alta = epocaSeguinte(l.estado().atual, 4095) as number;
    expect(l.cabe(bia, 'papel', { ...mesmo, chaves: para(sortearChaveDeEscopo(ESPACO, 'abertos', futura), caio) })).toMatchObject(recusa('regra'));
    expect(l.cabe(bia, 'papel', { ...mesmo, chaves: para(sortearChaveDeEscopo(ESPACO, 'abertos', alta), caio) })).toMatchObject(recusa('regra'));
    expect(l.cabe(ana, 'papel', { ...mesmo, chaves: para(daAna('abertos', futura), caio) })).toMatchObject(recusa('regra'));
    // a época tem de ser do escopo: e2 é só do Capítulo 2, não de `abertos`
    expect(l.cabe(bia, 'papel', { ...mesmo, chaves: para(daAna('abertos', e2), caio) })).toMatchObject(recusa('regra'));
    expect(l.cabe(bia, 'papel', { ...mesmo, chaves: para(daAna(`cap:${TAG2}`, e2, true), caio) })).toMatchObject({ ok: true });
    expect(l.cabe(bia, 'papel', { ...mesmo, chaves: para(daAna('abertos', e1), caio) })).toMatchObject({ ok: true });
    // nem pelo aceite
    const { segredo, codigo } = novoSegredoDeConvite();
    const conv = l.por(bia, 'convite', { papel: 'leitor', escopos: ['capa'], codigo, ate: 5_000 });
    const aceite = (k: ChaveDeEscopo) =>
      l.cabe(davi, 'aceita', {
        pessoa: davi.publicas,
        papel: 'leitor',
        escopos: ['capa'],
        alvo: conv.n,
        segredo: paraBase64url(segredo),
        chaves: [entregarEscopoParaMim(k, davi.endereco, 1, davi.g1.publica)],
      });
    expect(aceite(daAna('capa', futura))).toMatchObject(recusa('regra'));
    expect(aceite(daAna('capa', e1))).toMatchObject({ ok: true });

    // a Bia abre a época e3 sem entregar a si mesma: não cabe
    const e3 = futura;
    const kAb3 = sortearChaveDeEscopo(ESPACO, 'abertos', e3);
    const kT2e3 = sortearChaveDeEscopo(ESPACO, `cap:${TAG2}`, e3);
    const semEla = [...para(kAb3, ana, caio), ...para(kT2e3, ana, caio)];
    expect(l.cabe(bia, 'epoca', { epoca: e3, chaves: semEla })).toMatchObject(recusa('regra'));
    expect(l.cabe(bia, 'epoca', { epoca: e3, chaves: [...semEla, ...para(kAb3, bia)] })).toMatchObject(recusa('regra'));
    l.por(bia, 'epoca', { epoca: e3, chaves: [...semEla, ...para(kAb3, bia), ...para(kT2e3, bia)] });
    expect(rotacoesPendentes(l.estado())).toEqual({ global: false, fechados: [] });
    // e no `escopo` também: fechar o Capítulo 3 entrega a chave a ela
    const e4 = l.proxima();
    const kT3e4 = sortearChaveDeEscopo(ESPACO, `cap:${TAG3}`, e4);
    expect(l.cabe(bia, 'escopo', { escopo: `cap:${TAG3}`, fechado: true, epoca: e4, chaves: para(kT3e4, ana) })).toMatchObject(recusa('regra'));
    l.por(bia, 'escopo', { escopo: `cap:${TAG3}`, fechado: true, epoca: e4, chaves: para(kT3e4, ana, bia) });

    // a Ana rebaixa a Bia a leitora de tudo menos os fechados: as chaves dos dois capítulos fechados pedem troca
    l.por(ana, 'papel', { pessoa: bia.publicas, papel: 'leitor', escopos: ['*'], chaves: [] });
    expect(rotacoesPendentes(l.estado())).toEqual({ global: false, fechados: [`cap:${TAG2}`, `cap:${TAG3}`] });
    // e a leitora só da capa pede a época global
    l.por(ana, 'papel', { pessoa: bia.publicas, papel: 'leitor', escopos: ['capa'], chaves: [] });
    expect(rotacoesPendentes(l.estado())).toEqual({ global: true, fechados: [] });
  });

  it('o administrador recebe as chaves dos capítulos fechados, pede as que faltam e lê e escreve em tudo', () => {
    const { l, e1 } = novaLista();
    entrar(l, bia, 'admin', ['*'], [daAna('abertos', e1)]);
    entrar(l, caio, 'escritor', ['*'], [daAna('abertos', e1)]);
    const e2 = l.proxima();
    const kT2e2 = daAna(`cap:${TAG2}`, e2, true);
    l.por(ana, 'escopo', { escopo: `cap:${TAG2}`, fechado: true, epoca: e2, chaves: [] });
    let s = l.estado();
    expect(escoposFaltando(s, bia.endereco)).toEqual([{ escopo: `cap:${TAG2}`, epoca: e2, fechado: true }]);
    expect(escoposFaltando(s, caio.endereco)).toEqual([]);
    expect(membrosSemAChave(s).map((m) => m.endereco)).toEqual([bia.endereco]);
    // o capítulo fechado vai ao administrador, não a quem tem só `*`
    expect(l.cabe(ana, 'papel', { pessoa: caio.publicas, papel: 'escritor', escopos: ['*'], chaves: para(kT2e2, caio) })).toMatchObject(recusa('regra'));
    l.por(ana, 'papel', { pessoa: bia.publicas, papel: 'admin', escopos: ['*'], chaves: para(kT2e2, bia) });
    s = l.estado();
    expect(escoposFaltando(s, bia.endereco)).toEqual([]);
    expect(rotacoesPendentes(s)).toEqual({ global: false, fechados: [] });
    const biaCena2 = chaveiroDoEspaco(CENA2, s, bia.endereco, bia.geracoes);
    expect(biaCena2.epocas()).toEqual([e1, e2]);
    expect(b64(biaCena2.daEpoca(e2)?.chave)).toBe(b64(chaveiroDoEspaco(CENA2, s, ana.endereco, ana.geracoes).daEpoca(e2)?.chave));

    // o papel por documento: o administrador é admin em tudo, também no capítulo fechado
    const porteiro = new PorteiroDoEspaco(ana.endereco);
    for (const c of [ana.cert, bia.cert, caio.cert]) porteiro.apresentar(c);
    porteiro.usarLista(s);
    for (const doc of [HIST, PLAN, CENA1, CENA2, `c.${HIST}`]) expect(porteiro.papel(bia.endereco, doc)).toBe('admin');
    expect(porteiro.papel(caio.endereco, CENA2)).toBeNull();
    expect(porteiro.papel(caio.endereco, CENA2, e1)).toBe('escritor');
    expect(podeVerDoc(CENA2, 'admin', ['*'], s.fechados)).toBe(true);
    expect(podeEscreverDoc(HIST, 'admin', ['*'], s.fechados)).toBe(true);
    expect(podeEscreverDoc(CENA2, 'admin', ['*'], s.fechados)).toBe(true);

    // a época global nova: o administrador pede `abertos` e o capítulo fechado
    const e3 = l.proxima();
    l.por(ana, 'epoca', { epoca: e3, chaves: [...para(daAna('abertos', e3), bia, caio)] });
    s = l.estado();
    expect(escoposFaltando(s, bia.endereco)).toEqual([{ escopo: `cap:${TAG2}`, epoca: e3, fechado: true }]);
    l.por(ana, 'papel', { pessoa: bia.publicas, papel: 'admin', escopos: ['*'], chaves: para(daAna(`cap:${TAG2}`, e3, true), bia) });
    expect(escoposFaltando(l.estado(), bia.endereco)).toEqual([]);

    // rebaixado, o administrador guarda chaves que não são mais dele: pede época global
    l.por(ana, 'papel', { pessoa: bia.publicas, papel: 'escritor', escopos: ['capa'], chaves: [] });
    expect(rotacoesPendentes(l.estado())).toEqual({ global: true, fechados: [] });
  });

  it('caps: vê todo capítulo aberto, também os que vierem, e não o fechado', () => {
    const { l, e1 } = novaLista();
    entrar(l, caio, 'leitor', ['capa', 'caps'], [daAna('capa', e1), daAna('caps', e1)]);
    let s = l.estado();
    expect(escoposFaltando(s, caio.endereco)).toEqual([]);
    for (const doc of [CENA1, CENA3, HIST]) {
      const doCaio = chaveiroDoEspaco(doc, s, caio.endereco, caio.geracoes);
      expect(doCaio.epocas()).toEqual([e1]);
      expect(b64(doCaio.daEpoca(e1)?.chave)).toBe(b64(chaveiroDoEspaco(doc, s, ana.endereco, ana.geracoes).daEpoca(e1)?.chave));
    }
    expect(chaveiroDoEspaco(PLAN, s, caio.endereco, caio.geracoes).epocas()).toEqual([]);
    const porteiro = new PorteiroDoEspaco(ana.endereco);
    for (const c of [ana.cert, caio.cert]) porteiro.apresentar(c);
    porteiro.usarLista(s);
    expect(porteiro.papel(caio.endereco, CENA3)).toBe('leitor');
    expect(porteiro.papel(caio.endereco, PLAN)).toBeNull();

    // o capítulo fechado sai do caps: nem a chave dele cabe ao Caio
    const e2 = l.proxima();
    l.por(ana, 'escopo', { escopo: `cap:${TAG2}`, fechado: true, epoca: e2, chaves: [] });
    s = l.estado();
    expect(l.cabe(ana, 'papel', { pessoa: caio.publicas, papel: 'leitor', escopos: ['capa', 'caps'], chaves: para(daAna(`cap:${TAG2}`, e2, true), caio) })).toMatchObject(recusa('regra'));
    expect(chaveiroDoEspaco(CENA2, s, caio.endereco, caio.geracoes).epocas()).toEqual([e1]);
    porteiro.usarLista(s);
    expect(porteiro.papel(caio.endereco, CENA2)).toBeNull();
    expect(porteiro.papel(caio.endereco, CENA2, e1)).toBe('leitor');
    expect(escoposFaltando(s, caio.endereco)).toEqual([]);

    // a época global nova pede capa e caps
    const e3 = l.proxima();
    l.por(ana, 'epoca', { epoca: e3, chaves: [] });
    expect(escoposFaltando(l.estado(), caio.endereco)).toEqual([
      { escopo: 'capa', epoca: e3, fechado: false },
      { escopo: 'caps', epoca: e3, fechado: false },
    ]);
    l.por(ana, 'papel', { pessoa: caio.publicas, papel: 'leitor', escopos: ['capa', 'caps'], chaves: [...para(daAna('capa', e3), caio), ...para(daAna('caps', e3), caio)] });
    expect(escoposFaltando(l.estado(), caio.endereco)).toEqual([]);
    expect(chaveiroDoEspaco(CENA3, l.estado(), caio.endereco, caio.geracoes).epocas()).toEqual([e1, e3]);

    // reaberto depois da última época global, o capítulo pede a chave dele
    const e4 = l.proxima();
    l.por(ana, 'escopo', { escopo: `cap:${TAG2}`, fechado: false, epoca: e4, chaves: [] });
    expect(escoposFaltando(l.estado(), caio.endereco)).toEqual([{ escopo: `cap:${TAG2}`, epoca: e4, fechado: false }]);
    l.por(ana, 'papel', { pessoa: caio.publicas, papel: 'leitor', escopos: ['capa', 'caps'], chaves: para(daAna(`cap:${TAG2}`, e4), caio) });
    s = l.estado();
    expect(escoposFaltando(s, caio.endereco)).toEqual([]);
    // a e3 não: o capítulo estava fechado nela
    expect(chaveiroDoEspaco(CENA2, s, caio.endereco, caio.geracoes).epocas()).toEqual([e1, e4]);
    expect(b64(chaveiroDoEspaco(CENA2, s, caio.endereco, caio.geracoes).daEpoca(e4)?.chave)).toBe(b64(chaveiroDoEspaco(CENA2, s, ana.endereco, ana.geracoes).daEpoca(e4)?.chave));

    // perder o caps pede época global
    l.por(ana, 'papel', { pessoa: caio.publicas, papel: 'leitor', escopos: ['capa'], chaves: [] });
    expect(rotacoesPendentes(l.estado())).toEqual({ global: true, fechados: [] });
  });

  it('a árvore 2: K_caps sai de K_abertos e o capítulo aberto sai de K_caps; a época sorteada não tem relação com o segredo do dono', () => {
    const e1 = EPOCAS_POR_GERACAO;
    const kAb = chaveAbertos(ana.g1.segredo, ESPACO, e1);
    const kCaps = derivarDoEscopoAberto(kAb, 'caps', 2);
    const cap1 = `cap:${TAG1}`;
    expect(b64(derivarDeCaps(kCaps, cap1))).toBe(b64(derivarDoEscopoAberto(kAb, cap1, 2)));
    expect(b64(derivarDoEscopoAberto(kAb, cap1, 2))).not.toBe(b64(derivarDoEscopoAberto(kAb, cap1, 1)));
    expect(b64(derivarDoEscopoAberto(kAb, 'capa', 2))).toBe(b64(derivarDoEscopoAberto(kAb, 'capa', 1)));
    expect(b64(derivarDoEscopoAberto(kAb, 'plan', 2))).toBe(b64(derivarDoEscopoAberto(kAb, 'plan', 1)));
    expect(() => derivarDoEscopoAberto(kAb, 'caps', 1)).toThrow();
    expect(() => derivarDeCaps(kCaps, 'capa')).toThrow();
    expect(b64(chaveDeEscopoDoDono(ana.g1.segredo, ESPACO, 'caps', e1, false, 2).chave)).toBe(b64(kCaps));
    expect(() => chaveDeEscopoDoDono(ana.g1.segredo, ESPACO, 'caps', e1, false, 1)).toThrow();
    // o fechado não depende da árvore
    expect(b64(chaveDeEscopoDoDono(ana.g1.segredo, ESPACO, cap1, e1, true, 2).chave)).toBe(b64(chaveDeCapituloFechado(ana.g1.segredo, ESPACO, TAG1, e1)));

    // derivarChaveDeEscopo: a própria, de `abertos`, de `caps`; nada do fechado, de outra árvore ou de um escopo estreito
    const de = (escopo: string, chave: Uint8Array): ChaveDeEscopo => ({ espaco: ESPACO, escopo, epoca: e1, chave });
    expect(b64(derivarChaveDeEscopo(de('caps', kCaps), cap1, 2) ?? undefined)).toBe(b64(derivarDeCaps(kCaps, cap1)));
    expect(b64(derivarChaveDeEscopo(de('abertos', kAb), 'caps', 2) ?? undefined)).toBe(b64(kCaps));
    expect(b64(derivarChaveDeEscopo(de('abertos', kAb), cap1, 1) ?? undefined)).toBe(b64(derivarDoEscopoAberto(kAb, cap1, 1)));
    expect(derivarChaveDeEscopo(de('abertos', kAb), cap1, 2, true)).toBeNull();
    expect(derivarChaveDeEscopo(de('caps', kCaps), cap1, 1)).toBeNull();
    expect(derivarChaveDeEscopo(de('abertos', kAb), 'caps', 1)).toBeNull();
    expect(derivarChaveDeEscopo(de('caps', kCaps), 'capa', 2)).toBeNull();
    expect(derivarChaveDeEscopo(de('capa', derivarDoEscopoAberto(kAb, 'capa')), cap1, 2)).toBeNull();

    // a sorteada: 32 bytes novos a cada vez, só `abertos` ou um capítulo
    const a = sortearChaveDeEscopo(ESPACO, 'abertos', e1);
    const b = sortearChaveDeEscopo(ESPACO, 'abertos', e1);
    expect(a.chave).toHaveLength(32);
    expect(b64(a.chave)).not.toBe(b64(b.chave));
    expect(b64(a.chave)).not.toBe(b64(kAb));
    expect(() => sortearChaveDeEscopo(ESPACO, 'capa', e1)).toThrow();
    expect(() => sortearChaveDeEscopo(ESPACO, 'caps', e1)).toThrow();
    expect(() => sortearChaveDeEscopo(ESPACO, 'abertos', 5)).toThrow();
    expect(sortearChaveDeEscopo(ESPACO, cap1, e1).escopo).toBe(cap1);

    // o link leva a chave de caps
    const { segredo } = novoSegredoDeConvite();
    const lido = lerLinkV2(escreverLinkV2({ espaco: ESPACO, n: 3, segredo, doc: HIST, chaves: [de('caps', kCaps)] }));
    expect(lido?.chaves[0]?.escopo).toBe('caps');
    expect(b64(lido?.chaves[0]?.chave)).toBe(b64(kCaps));
  });

  it('o Coautor e o editor antigo não escrevem no historia; o editor antigo vale como escritor e não entra mais', async () => {
    const f = new Set<string>();
    expect(podeEscreverDoc(HIST, 'escritor', ['*'], f)).toBe(false);
    expect(podeEscreverDoc(HIST, 'editor', ['*'], f)).toBe(false);
    expect(podeEscreverDoc(`c.${HIST}`, 'escritor', ['*'], f)).toBe(true);
    expect(podeEscreverDoc(CENA1, 'editor', ['*'], f)).toBe(true);
    expect(podeEscreverDoc(PLAN, 'escritor', ['*'], f)).toBe(true);

    // a lista da X9-1 com um editor: ele vale como escritor e só lê o `historia`
    const e1 = epocaSeguinte(0, 1) as number;
    const x9: EntradaDeMembrosV2[] = [montarEntradaV2(anaAssina, ESPACO, null, 'dono', { pessoa: ana.publicas, papel: 'dono', sal: SAL, epoca: e1 })];
    const ult = () => ({ n: x9[x9.length - 1]!.n, id: idDaEntrada(x9[x9.length - 1]!) });
    const c = novoSegredoDeConvite();
    x9.push(montarEntradaV2(anaAssina, ESPACO, ult(), 'convite', { papel: 'editor', escopos: ['*'], codigo: c.codigo, ate: 5_000 }));
    x9.push(
      montarEntradaV2({ identidade: caio.ap, certificado: caio.cert }, ESPACO, ult(), 'aceita', {
        pessoa: caio.publicas,
        papel: 'editor',
        escopos: ['*'],
        alvo: 2,
        segredo: paraBase64url(c.segredo),
        chaves: [entregarEscopoParaMim(chaveDeEscopoDoDono(ana.g1.segredo, ESPACO, 'abertos', e1), caio.endereco, 1, caio.g1.publica)],
      }, 1_000),
    );
    const estado = () => {
      const r = lerRegistro(ESPACO, x9);
      if (!r.ok) throw new Error(`recusada: ${r.erro} na ${r.n}`);
      return r.estado as EstadoDosMembros;
    };
    const porteiro = new PorteiroDoEspaco(ana.endereco);
    for (const cert of [ana.cert, bia.cert, caio.cert]) porteiro.apresentar(cert);
    porteiro.usarLista(estado());
    expect(porteiro.papel(caio.endereco, CENA1)).toBe('escritor');
    expect(porteiro.papel(caio.endereco, HIST)).toBe('leitor');
    expect(porteiro.papel(caio.endereco, `c.${HIST}`)).toBe('escritor');

    // a lista passa à árvore 2: o editor antigo fica, recebe as chaves, mas não há editor novo nem mudança para editor
    const e2 = epocaSeguinte(e1, 1) as number;
    x9.push(montarEntradaComArvore(anaAssina, ESPACO, ult(), 'epoca', { epoca: e2, chaves: para(daAna('abertos', e2), caio) }));
    const s = estado();
    expect(s.membros.get(caio.endereco)?.papel).toBe('editor');
    const novo = (acao: Parameters<typeof montarEntradaComArvore>[3], campos: Parameters<typeof montarEntradaComArvore>[4]) => cabeNoRegistro(s, ESPACO, montarEntradaComArvore(anaAssina, ESPACO, ult(), acao, campos));
    expect(novo('convite', convite('editor', ['*']))).toMatchObject(recusa('regra'));
    expect(novo('papel', { pessoa: caio.publicas, papel: 'editor', escopos: ['*'], chaves: para(daAna('abertos', e2), caio) })).toMatchObject({ ok: true });
    expect(novo('papel', { pessoa: caio.publicas, papel: 'editor', escopos: ['capa'], chaves: [] })).toMatchObject(recusa('regra'));
    expect(novo('papel', { pessoa: caio.publicas, papel: 'escritor', escopos: ['*'], chaves: [] })).toMatchObject({ ok: true });

    // com documentos: o Coautor (`*`) não escreve no `historia`, nem mandando a mudança à mão; o administrador escreve e faz base
    const { l, e1: f1 } = novaLista();
    entrar(l, bia, 'admin', ['*'], [daAna('abertos', f1)]);
    entrar(l, caio, 'escritor', ['*'], [daAna('abertos', f1)]);
    const sl = l.estado();
    const p2 = new PorteiroDoEspaco(ana.endereco);
    for (const cert of [ana.cert, bia.cert, caio.cert]) p2.apresentar(cert);
    p2.usarLista(sl);
    const abrir = (doc: string, quem: typeof ana, p: Porteiro = p2) =>
      Documento.abrir({ id: doc, tipo: 'teste', armazem: new ArmazemMemoria(), identidade: quem.ap, chaveiro: chaveiroDoEspaco(doc, sl, quem.endereco, quem.geracoes), porteiro: p, canal: null });
    const histAna = await abrir(HIST, ana);
    const histBia = await abrir(HIST, bia);
    const histCaio = await abrir(HIST, caio);
    const cenaCaio = await abrir(CENA1, caio);
    expect(histCaio.podeEscrever).toBe(false);
    expect(histCaio.podeFazerBase).toBe(false);
    expect(() => histCaio.mudar((y) => y.getMap('ficha').set('titulo', 'Outro'))).toThrow();
    expect(cenaCaio.podeEscrever).toBe(true);
    expect(cenaCaio.podeFazerBase).toBe(false);
    expect(histBia.podeEscrever).toBe(true);
    expect(histBia.podeFazerBase).toBe(true);

    const daBia: Uint8Array[] = [];
    histBia.aoSair((e) => daBia.push(e.bytes));
    histBia.mudar((y) => y.getMap('ficha').set('titulo', 'O título da Bia'));
    await histBia.descarregar();
    expect((await histAna.receber(daBia)).map((r) => r.r)).toEqual(['aceito']);
    expect(histAna.y.getMap('ficha').get('titulo')).toBe('O título da Bia');

    // o app com o porteiro de antes, que deixava o Coautor com `*` escrever: a Ana recusa
    const deAntes: Porteiro = { aparelho: (e) => p2.aparelho(e), papel: (p, d, ep) => (p === caio.endereco ? 'escritor' : p2.papel(p, d, ep)) };
    const histCaioAntes = await abrir(HIST, caio, deAntes);
    const doCaio: Uint8Array[] = [];
    histCaioAntes.aoSair((e) => doCaio.push(e.bytes));
    histCaioAntes.mudar((y) => y.getMap('ficha').set('titulo', 'O título do Caio'));
    await histCaioAntes.descarregar();
    expect(doCaio.length).toBeGreaterThan(0);
    expect((await histAna.receber(doCaio)).map((r) => r.r)).toEqual(['recusado']);
    expect(histAna.y.getMap('ficha').get('titulo')).toBe('O título da Bia');

    for (const d of [histAna, histBia, histCaio, cenaCaio, histCaioAntes]) await d.fechar();
  });
});
