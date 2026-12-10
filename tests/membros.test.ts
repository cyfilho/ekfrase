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
  cabeNoRegistro,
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
    expect(podeEscreverDoc(HIST, 'escritor', ['*'], fechados)).toBe(true);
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
