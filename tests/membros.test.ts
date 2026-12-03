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
  chaveiroDoEspaco,
  Documento,
  entregarEpoca,
  entregarParaMim,
  escreverLink,
  lerLink,
  lerRegistro,
  membrosSemAChave,
  montarEntrada,
  nomeDoEspacoDe,
  novoSegredoDeConvite,
  PorteiroDoEspaco,
  idDaEntrada,
  type EntradaDeMembros,
  type EstadoDosMembros,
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
