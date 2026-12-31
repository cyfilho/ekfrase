// SPDX-License-Identifier: MPL-2.0

/**
 * O `packages/sincronia` (X3): o envelope, o porteiro e o `Documento` de ponta a ponta. Sem transporte ainda (é a X4):
 * os "aparelhos" são armazéns em memória e trocam os envelopes à mão. O "pronto" da X3:
 * - dois aparelhos convergem em qualquer ordem e com repetição;
 * - duas abas no mesmo armazém não se atropelam;
 * - envelope de aparelho revogado ou com assinatura errada é recusado.
 * A bateria dos armazéns e os casos congelados ficam em `sincronia-conformidade.test.ts`.
 */
import 'fake-indexeddb/auto';
import { afterAll, describe, expect, it } from 'vitest';
import {
  apresentarAparelho,
  conferirCertificado,
  emitirCertificado,
  Chaveiro,
  novaChaveDeDocumento,
  novaPessoa,
  novoAparelho,
  revogarAparelho,
  type Identidade,
} from '../packages/identidade/src/index.ts';
import {
  abrirConteudo,
  ArmazemIndexedDB,
  ArmazemMemoria,
  canalDoNavegador,
  Documento,
  ErroDeSincronia,
  lerEnvelope,
  Lider,
  clienteDe,
  montarConteudoDeMudanca,
  montarEnvelope,
  nomeDasAbas,
  paraATela,
  PAPEIS_QUE_COMENTAM,
  PorteiroSimples,
  contarForaDaBase,
  refazerBaseSeLonga,
  refazerBaseSeRevogado,
  temAparelhoRevogado,
  Y,
  type Armazem,
  type CanalDeAbas,
  type Envelope,
  type OpcoesDoDocumento,
  type Recebido,
} from '../packages/sincronia/src/index.ts';

// --- o mundo dos testes: três pessoas, cinco aparelhos ---------------------------------------------------------------

const ana = novaPessoa().identidade;
const bia = novaPessoa().identidade;
const caio = novaPessoa().identidade;
const AP = {
  anaPC: novoAparelho().identidade,
  anaCel: novoAparelho().identidade,
  bia: novoAparelho().identidade,
  caio: novoAparelho().identidade,
  ladrao: novoAparelho().identidade,
};
const CERTS = [
  apresentarAparelho(ana, AP.anaPC, 'PC da Ana'),
  apresentarAparelho(ana, AP.anaCel, 'Celular da Ana'),
  apresentarAparelho(bia, AP.bia, 'Notebook da Bia'),
  apresentarAparelho(caio, AP.caio, 'Celular do Caio'),
];

function porteiro(): PorteiroSimples {
  const p = new PorteiroSimples();
  for (const c of CERTS) expect(p.apresentar(c)).toBe(true);
  p.definirPapel(ana.endereco, 'dono');
  p.definirPapel(bia.endereco, 'escritor');
  p.definirPapel(caio.endereco, 'leitor');
  return p;
}

let numero = 0;
function novoDoc(): { id: string; chaveiro: () => Chaveiro } {
  const id = `019a0000-0000-7000-8000-${String(++numero).padStart(12, '0')}`;
  const chave = novaChaveDeDocumento(id);
  return {
    id,
    chaveiro: () => {
      const c = new Chaveiro(id);
      c.guardar(chave);
      return c;
    },
  };
}

type Extra = Partial<Omit<OpcoesDoDocumento, 'id' | 'tipo' | 'identidade'>>;
const abertos: Documento[] = [];
async function abrir(doc: ReturnType<typeof novoDoc>, identidade: Identidade, extra: Extra = {}): Promise<Documento> {
  const d = await Documento.abrir({
    id: doc.id,
    tipo: 'nota',
    armazem: extra.armazem ?? new ArmazemMemoria(),
    identidade,
    chaveiro: extra.chaveiro ?? doc.chaveiro(),
    porteiro: extra.porteiro ?? porteiro(),
    agrupar: 5,
    ...extra,
  });
  abertos.push(d);
  return d;
}
afterAll(async () => {
  for (const d of abertos) await d.fechar().catch(() => undefined);
});

const texto = (d: Documento) => d.y.getText('t').toString();
async function escrever(d: Documento, onde: number, o: string): Promise<void> {
  d.mudar((y) => y.getText('t').insert(Math.min(onde, y.getText('t').length), o));
  await d.descarregar();
}
const motivos = (rs: readonly Recebido[]) => rs.filter((r) => r.r === 'recusado').map((r) => (r.r === 'recusado' ? r.motivo : ''));

/** Embaralha com semente (o mesmo teste dá sempre a mesma ordem). */
function embaralhar<T>(lista: readonly T[], semente: number): T[] {
  const a = [...lista];
  let s = semente;
  for (let i = a.length - 1; i > 0; i--) {
    s = (s * 1103515245 + 12345) % 2 ** 31;
    const j = s % (i + 1);
    [a[i], a[j]] = [a[j] as T, a[i] as T];
  }
  return a;
}

const esperar = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function ate(condicao: () => boolean | Promise<boolean>, ms = 3000): Promise<void> {
  const fim = Date.now() + ms;
  while (!(await condicao())) {
    if (Date.now() > fim) throw new Error('não chegou a tempo');
    await esperar(10);
  }
}

// --- o envelope -----------------------------------------------------------------------------------------------------

describe('o envelope', () => {
  const doc = novoDoc();
  const chave = doc.chaveiro().atual()!;
  const comum = { doc: doc.id, epoca: 0, aparelho: AP.bia.endereco, chave, identidade: AP.bia };

  it('montar e ler dão o mesmo cabeçalho; o id é o SHA-256 dos bytes', () => {
    const e = montarEnvelope({ ...comum, tipo: 'atualizacao', seq: 1, anterior: '', conteudo: new Uint8Array([1, 2, 3]) });
    const l = lerEnvelope(e.bytes)!;
    expect({ tipo: l.tipo, doc: l.doc, epoca: l.epoca, aparelho: l.aparelho, seq: l.seq, anterior: l.anterior, id: l.id }).toEqual({
      tipo: 'atualizacao',
      doc: doc.id,
      epoca: 0,
      aparelho: AP.bia.endereco,
      seq: 1,
      anterior: '',
      id: e.id,
    });
    const e2 = montarEnvelope({ ...comum, tipo: 'atualizacao', seq: 2, anterior: e.id, conteudo: new Uint8Array(0) });
    expect(lerEnvelope(e2.bytes)?.anterior).toBe(e.id);
  });

  it('o pedido errado é erro nosso (lança); o dado de fora estragado é só null', () => {
    expect(() => montarEnvelope({ ...comum, tipo: 'presenca', seq: 1, anterior: '', conteudo: new Uint8Array(0) })).toThrow();
    expect(() => montarEnvelope({ ...comum, tipo: 'atualizacao', seq: 2, anterior: '', conteudo: new Uint8Array(0) })).toThrow();
    expect(() => montarEnvelope({ ...comum, aparelho: AP.anaPC.endereco, tipo: 'atualizacao', seq: 1, anterior: '', conteudo: new Uint8Array(0) })).toThrow();
    for (const lixo of [null, 'texto', new Uint8Array(0), new Uint8Array(300), [1, 2, 3]]) expect(lerEnvelope(lixo)).toBeNull();
  });

  it('o texto repetido vai comprimido (o envelope fica bem menor que o conteúdo)', () => {
    const grande = new TextEncoder().encode('a mesma frase de novo. '.repeat(400));
    const e = montarEnvelope({ ...comum, tipo: 'atualizacao', seq: 1, anterior: '', conteudo: grande });
    expect(e.bytes.length).toBeLessThan(grande.length / 10);
  });
});

// --- o pronto da X3 -------------------------------------------------------------------------------------------------

describe('dois aparelhos convergem em qualquer ordem e com repetição', () => {
  for (const semente of [1, 2, 3, 4, 5]) {
    it(`a ordem embaralhada nº ${semente}`, async () => {
      const doc = novoDoc();
      const a = await abrir(doc, AP.anaPC);
      const b = await abrir(doc, AP.bia);
      // cada um escreve sem ver o outro (sem rede), em vários envelopes
      for (let i = 0; i < 6; i++) {
        await escrever(a, i * 3, `A${i}`);
        await escrever(b, 0, `b${i}`);
        if (i % 2 === 0) {
          a.mudar((y) => y.getMap('m').set(`chave${i}`, `da ana ${i}`));
          b.mudar((y) => y.getMap('m').set(`chave${i}`, `da bia ${i}`));
          await Promise.all([a.descarregar(), b.descarregar()]);
        }
      }
      const deA = await a.envelopes();
      const deB = await b.envelopes();
      expect(deA.length).toBeGreaterThan(6);
      // tudo embaralhado, com repetição (cada um duas vezes), e ainda os do próprio aparelho de volta (o eco do servidor)
      const paraB = embaralhar([...deA, ...deA, ...deB], semente);
      const paraA = embaralhar([...deB, ...deA, ...deB], semente + 100);
      expect(motivos(await b.receber(paraB))).toEqual([]);
      expect(motivos(await a.receber(paraA))).toEqual([]);
      expect(texto(a)).toBe(texto(b));
      expect(a.y.getMap('m').toJSON()).toEqual(b.y.getMap('m').toJSON());
      expect(Y.encodeStateVector(a.y)).toEqual(Y.encodeStateVector(b.y));
      for (let i = 0; i < 6; i++) expect(texto(a)).toContain(`A${i}`), expect(texto(a)).toContain(`b${i}`);
      expect(await a.lacunas()).toEqual([]);
      expect(await a.fronteira()).toEqual(await b.fronteira());

      // um terceiro, recebendo um de cada vez na ordem contrária, chega no mesmo lugar
      const c = await abrir(doc, AP.anaCel);
      for (const e of [...deA, ...deB].reverse()) await c.receber([e]);
      expect(texto(c)).toBe(texto(a));
    });
  }

  it('fechar e abrir de novo do armazém dá o mesmo documento (e junta os pedaços)', async () => {
    const doc = novoDoc();
    const armazem = new ArmazemMemoria();
    const a = await abrir(doc, AP.anaPC, { armazem, pedacosParaJuntar: 3 });
    for (let i = 0; i < 5; i++) await escrever(a, 999, ` ${i}`);
    const antes = texto(a);
    await a.fechar();
    expect((await armazem.pedacos(doc.id)).length).toBe(5);
    const de = await abrir(doc, AP.anaPC, { armazem, pedacosParaJuntar: 3 });
    expect(texto(de)).toBe(antes);
    expect((await armazem.pedacos(doc.id)).length).toBe(1);
    await escrever(de, 0, '>');
    expect((await armazem.registros(doc.id)).map((r) => r.seq)).toEqual([1, 2, 3, 4, 5, 6]);
  });

  it('abrir com outro tipo é erro', async () => {
    const doc = novoDoc();
    const armazem = new ArmazemMemoria();
    await abrir(doc, AP.anaPC, { armazem });
    await expect(Documento.abrir({ id: doc.id, tipo: 'mundo', armazem, identidade: AP.anaPC, chaveiro: doc.chaveiro(), porteiro: porteiro() })).rejects.toThrow(ErroDeSincronia);
  });
});

describe('a base: quem chega novo baixa a base e o que veio depois', () => {
  it('o novo fica igual, sem lacuna, sem ter visto os envelopes que a base cobre', async () => {
    const doc = novoDoc();
    const a = await abrir(doc, AP.anaPC);
    const b = await abrir(doc, AP.bia);
    for (let i = 0; i < 4; i++) await escrever(a, 999, `a${i} `), await escrever(b, 0, `b${i} `);
    await a.receber(await b.envelopes());
    const base = await a.fazerBase();
    expect(base.tipo).toBe('base');
    expect(base.seq).toBe(5);
    await escrever(a, 0, 'depois da base ');
    const depois = (await a.envelopes()).filter((bytes) => (lerEnvelope(bytes)?.seq ?? 0) > base.seq);
    expect(depois.length).toBe(1);

    const novo = await abrir(doc, AP.anaCel);
    expect(motivos(await novo.receber([...depois, base.bytes]))).toEqual([]);
    expect(texto(novo)).toBe(texto(a));
    expect(await novo.lacunas()).toEqual([]);
    expect((await novo.fronteira()).find((m) => m.aparelho === AP.bia.endereco)?.seq).toBe(4);
    // um envelope antigo que a base já cobria ainda entra (e não muda nada)
    const velho = (await b.envelopes())[0] as Uint8Array;
    expect((await novo.receber([velho]))[0]?.r).toBe('aceito');
    expect(texto(novo)).toBe(texto(a));
  });

  it('B7-3: a base não leva o que foi apagado, e misturada com os envelopes crus, em qualquer ordem, dá o mesmo documento', async () => {
    const doc = novoDoc();
    const a = await abrir(doc, AP.anaPC);
    const b = await abrir(doc, AP.bia);
    const itens = (d: Documento) => d.y.getMap<Y.Map<unknown>>('itens');
    a.mudar(() => {
      itens(a).set('fica', new Y.Map(Object.entries({ titulo: 'título que fica', resumo: 'RESUMO-APAGADO' })));
      itens(a).set('sai', new Y.Map(Object.entries({ titulo: 'TITULO-APAGADO', ordem: 'a0' })));
    });
    await escrever(a, 0, 'texto que fica TEXTO-APAGADO');
    await b.receber(await a.envelopes());
    await escrever(b, 0, 'da Bia ');
    b.mudar(() => itens(b).get('sai')!.set('titulo', 'OUTRO-APAGADO'));
    await b.descarregar();
    await a.receber(await b.envelopes());
    a.mudar((y) => {
      itens(a).get('fica')!.delete('resumo');
      itens(a).delete('sai');
      const t = y.getText('t');
      t.delete(t.toString().indexOf('TEXTO-APAGADO'), 'TEXTO-APAGADO'.length);
    });
    await a.descarregar();
    const base = await a.fazerBase();

    const armazem = new ArmazemMemoria();
    const novo = await abrir(doc, AP.anaCel, { armazem });
    expect(motivos(await novo.receber([base.bytes]))).toEqual([]);
    const ver = (d: Documento) => JSON.stringify([itens(d).toJSON(), texto(d)]);
    expect(ver(novo)).toBe(ver(a));
    expect(await novo.lacunas()).toEqual([]);
    const crus = (await armazem.pedacos(doc.id)).map((p) => Buffer.from(p.bytes).toString('utf8')).join('');
    expect(crus).toContain('título que fica');
    expect(crus).not.toContain('APAGADO');

    // quem já tinha os envelopes crus, ou os recebe depois da base, chega ao mesmo lugar, também ao abrir de novo
    const todos = [...(await a.envelopes()), ...(await b.envelopes()), base.bytes];
    for (let semente = 1; semente <= 8; semente++) {
      const guarda = new ArmazemMemoria();
      const x = await abrir(doc, AP.anaCel, { armazem: guarda });
      for (const e of embaralhar(todos, semente)) await x.receber([e]);
      expect(ver(x)).toBe(ver(a));
      await x.fechar();
      const y = await abrir(doc, AP.anaCel, { armazem: guarda });
      expect(ver(y)).toBe(ver(a));
      expect(await y.lacunas()).toEqual([]);
    }
  });

  it('sem a base, o buraco aparece nas lacunas', async () => {
    const doc = novoDoc();
    const b = await abrir(doc, AP.bia);
    for (let i = 0; i < 4; i++) await escrever(b, 0, `${i}`);
    const [e1, , , e4] = await b.envelopes();
    const a = await abrir(doc, AP.anaPC);
    await a.receber([e4 as Uint8Array, e1 as Uint8Array]);
    expect(await a.lacunas()).toEqual([{ aparelho: AP.bia.endereco, de: 2, ate: 3 }]);
  });
});

describe('duas abas no mesmo armazém não se atropelam', () => {
  const canais: CanalDeAbas[] = [];
  afterAll(() => {
    for (const c of canais) c.fechar();
  });

  it('as duas escrevem juntas: a cadeia do aparelho sai inteira, as duas se veem pelo canal e a terceira abre tudo', async () => {
    const doc = novoDoc();
    const pessoa = `ana-${numero}`;
    const canal = () => {
      const c = canalDoNavegador(nomeDasAbas(pessoa));
      expect(c).not.toBeNull();
      canais.push(c as CanalDeAbas);
      return c as CanalDeAbas;
    };
    const aba1 = await abrir(doc, AP.anaPC, { armazem: await ArmazemIndexedDB.abrir(pessoa), canal: canal() });
    const aba2 = await abrir(doc, AP.anaPC, { armazem: await ArmazemIndexedDB.abrir(pessoa), canal: canal() });
    const saiu1 = new Set<string>();
    aba1.aoSair((e) => void saiu1.add(e.id));

    for (let i = 0; i < 10; i++) {
      aba1.mudar((y) => y.getText('t').insert(0, `[1:${i}]`));
      aba2.mudar((y) => y.getText('t').insert(0, `[2:${i}]`));
      await Promise.all([aba1.descarregar(), aba2.descarregar()]);
    }
    await ate(() => texto(aba1) === texto(aba2) && texto(aba1).length === 100);
    for (let i = 0; i < 10; i++) expect(texto(aba1)).toContain(`[1:${i}]`), expect(texto(aba1)).toContain(`[2:${i}]`);

    const armazem = await ArmazemIndexedDB.abrir(pessoa);
    const cadeia = await armazem.registros(doc.id, { aparelho: AP.anaPC.endereco });
    expect(cadeia.map((r) => r.seq)).toEqual(Array.from({ length: 20 }, (_, i) => i + 1));
    for (let i = 1; i < cadeia.length; i++) expect(cadeia[i]?.anterior).toBe(cadeia[i - 1]?.id);
    // a aba líder (aqui, a 1) fica sabendo de tudo o que o aparelho mandou, também o que a outra aba fez
    await ate(() => saiu1.size === 20);
    expect(saiu1).toEqual(new Set(cadeia.map((r) => r.id)));

    const aba3 = await abrir(doc, AP.anaPC, { armazem });
    expect(texto(aba3)).toBe(texto(aba1));
  });

  it('o líder: uma aba só tem a trava; ao soltar, a outra assume; sem travas, cada aba é líder de si', async () => {
    const nome = `lider-teste-${numero++}`;
    const l1 = new Lider(nome);
    await l1.quandoLider();
    const l2 = new Lider(nome);
    await esperar(30);
    expect(l1.ehLider).toBe(true);
    expect(l2.ehLider).toBe(false);
    const mudou: boolean[] = [];
    l1.aoMudar((l) => mudou.push(l));
    l1.soltar();
    await l2.quandoLider();
    expect(l2.ehLider).toBe(true);
    expect(l1.ehLider).toBe(false);
    expect(mudou).toEqual([false]);
    l2.soltar();
    const sozinha = new Lider(nome, null);
    expect(sozinha.sozinha && sozinha.ehLider).toBe(true);
  });
});

describe('o que não vale é recusado', () => {
  it('o aparelho revogado: o que ele manda depois não entra; o que já tinha entrado fica', async () => {
    const doc = novoDoc();
    const pa = porteiro();
    const a = await abrir(doc, AP.anaPC, { porteiro: pa });
    const cel = await abrir(doc, AP.anaCel);
    await escrever(cel, 0, 'antes do roubo. ');
    expect(motivos(await a.receber(await cel.envelopes()))).toEqual([]);
    expect(pa.revogar(revogarAparelho(ana, AP.anaCel.endereco))).toBe(true);
    await escrever(cel, 0, 'o ladrão escreveu. ');
    const novos = await cel.envelopes();
    const r = await a.receber([novos[1] as Uint8Array]);
    expect(motivos(r)).toEqual(['revogado']);
    expect(texto(a)).toBe('antes do roubo. ');
    // uma revogação que não é da dona do aparelho não vale
    expect(pa.revogar(revogarAparelho(bia, AP.anaPC.endereco))).toBe(true);
    expect(pa.aparelho(AP.anaPC.endereco).ok).toBe(true);
  });

  it('a assinatura errada: um byte mexido em qualquer lugar, ou outro aparelho se passando por um que vale', async () => {
    const doc = novoDoc();
    const b = await abrir(doc, AP.bia);
    await escrever(b, 0, 'oi');
    const [e] = await b.envelopes();
    // -1 e -70: a assinatura; 120: o cifrado; 42: a época (o 43 já é o endereço, e aí o aparelho é outro)
    const mexer = (i: number) => {
      const c = (e as Uint8Array).slice();
      c[i < 0 ? c.length + i : i]! ^= 1;
      return c;
    };
    const a = await abrir(doc, AP.anaPC);
    expect(motivos(await a.receber([mexer(-1), mexer(-70), mexer(120), mexer(42)]))).toEqual(['assinatura', 'assinatura', 'assinatura', 'assinatura']);
    // o ladrão assina com a chave dele e põe o endereço da Bia no cabeçalho
    const falso = montarEnvelope({ tipo: 'atualizacao', doc: doc.id, epoca: 0, aparelho: AP.ladrao.endereco, seq: 1, anterior: '', chave: doc.chaveiro().atual()!, identidade: AP.ladrao, conteudo: new Uint8Array([0, 0]) }).bytes;
    expect(motivos(await a.receber([falso]))).toEqual(['desconhecido']);
    const comEndereco = falso.slice();
    const pos = 3 + doc.id.length + 4;
    comEndereco.set(Uint8Array.from(AP.bia.endereco.match(/../g)!, (x) => parseInt(x, 16)), pos);
    expect(motivos(await a.receber([comEndereco]))).toEqual(['assinatura']);
    expect(texto(a)).toBe('');
    expect(motivos(await a.receber([e as Uint8Array]))).toEqual([]);
    expect(texto(a)).toBe('oi');
  });

  it('o leitor: abre e vê, mas o que ele muda não é gravado nem sai, e o que ele mandar é recusado; a presença dele vale', async () => {
    const doc = novoDoc();
    const armazem = new ArmazemMemoria();
    const leitor = await abrir(doc, AP.caio, { armazem });
    expect(leitor.papel).toBe('leitor');
    expect(leitor.podeEscrever).toBe(false);
    expect(() => leitor.mudar((y) => y.getText('t').insert(0, 'x'))).toThrow(ErroDeSincronia);
    let recusadas = 0;
    leitor.aoRecusarLocal(() => recusadas++);
    leitor.y.getText('t').insert(0, 'direto no Y.Doc');
    await leitor.descarregar();
    expect(recusadas).toBe(1);
    expect(await armazem.registros(doc.id)).toEqual([]);
    // um envelope assinado pelo leitor (feito à mão) não entra
    const doLeitor = montarEnvelope({ tipo: 'atualizacao', doc: doc.id, epoca: 0, aparelho: AP.caio.endereco, seq: 1, anterior: '', chave: doc.chaveiro().atual()!, identidade: AP.caio, conteudo: Y.encodeStateAsUpdate(leitor.y) });
    const a = await abrir(doc, AP.anaPC);
    expect(motivos(await a.receber([doLeitor.bytes]))).toEqual(['sem-permissao']);
    const presenca: Envelope[] = [];
    leitor.aoSair((e) => void presenca.push(e));
    leitor.presenca.definir({ lendo: 'capítulo 2' });
    expect(presenca.length).toBe(1);
    expect(motivos(await a.receber([presenca[0]!.bytes]))).toEqual([]);
    expect(a.presenca.outros().map((p) => [p.aparelho, p.estado])).toEqual([[AP.caio.endereco, { lendo: 'capítulo 2' }]]);
  });

  it('o resto: lixo, outro documento, a época sem chave, a bifurcação, o cliente de outro, o tipo reservado', async () => {
    const doc = novoDoc();
    const outroDoc = novoDoc();
    const a = await abrir(doc, AP.anaPC);
    await escrever(a, 0, 'meu');
    const chave0 = doc.chaveiro().atual()!;
    // a Bia monta à mão, com uma sessão dela (o cliente sai do aparelho e da sessão)
    const SB = 'b1b1b1b1b1b1b1b1';
    const dela = () => Object.assign(new Y.Doc(), { clientID: clienteDe(AP.bia.endereco, doc.id, SB) });
    const deBia = (seq: number, anterior: string, mudanca: Uint8Array, extra: Partial<Parameters<typeof montarEnvelope>[0]> = {}) =>
      montarEnvelope({ tipo: 'atualizacao', doc: doc.id, epoca: 0, aparelho: AP.bia.endereco, seq, anterior, chave: chave0, identidade: AP.bia, conteudo: montarConteudoDeMudanca([SB], mudanca), ...extra });
    const yb = dela();
    yb.getText('t').insert(0, 'da bia');
    const u = Y.encodeStateAsUpdate(yb);

    const b = await abrir(outroDoc, AP.bia);
    await escrever(b, 0, 'outro');
    const [doOutro] = await b.envelopes();
    expect(motivos(await a.receber([new Uint8Array([1, 2, 3]), doOutro as Uint8Array]))).toEqual(['formato', 'outro-documento']);

    // a Bia está numa época nova que a Ana ainda não recebeu
    const ch = doc.chaveiro();
    const chave1 = ch.novaEpoca();
    expect(motivos(await a.receber([deBia(1, '', u, { epoca: 1, chave: chave1 }).bytes]))).toEqual(['sem-chave']);

    // bifurcação: a Bia assina duas coisas diferentes como o seu envelope 1
    const e1 = deBia(1, '', u);
    const yb2 = dela();
    yb2.getText('t').insert(0, 'outra coisa');
    expect(motivos(await a.receber([e1.bytes, deBia(1, '', Y.encodeStateAsUpdate(yb2)).bytes]))).toEqual(['bifurcacao']);
    expect(texto(a)).toContain('da bia');
    expect(texto(a)).not.toContain('outra coisa');

    // o cliente de outro: a Bia escreve "em nome" do clientID da Ana
    const finge = new Y.Doc();
    finge.clientID = a.y.clientID;
    finge.getText('t').insert(0, 'fingindo');
    const fingido = deBia(2, e1.id, Y.encodeStateAsUpdate(finge));
    expect(motivos(await a.receber([fingido.bytes]))).toEqual(['cliente-alheio']);
    // e um terceiro, que já tem o envelope da Ana, também recusa
    const c = await abrir(doc, AP.anaCel);
    await c.receber(await a.envelopes());
    expect(motivos(await c.receber([fingido.bytes]))).toEqual(['cliente-alheio']);

    // o tipo `membros` ainda não se aceita; o conteúdo que não é Yjs também não
    expect(motivos(await a.receber([deBia(2, e1.id, u, { tipo: 'membros' }).bytes, deBia(2, e1.id, new Uint8Array([9, 9, 9])).bytes]))).toEqual(['tipo', 'conteudo']);
  });
});

describe('o histórico: as versões e a mistura grande', () => {
  it('marcar, abrir uma versão, a de 10 em 10 minutos, a do fechar e o máximo', async () => {
    const doc = novoDoc();
    let agora = 1_000_000;
    const armazem: Armazem = new ArmazemMemoria();
    const a = await abrir(doc, AP.anaPC, { armazem, agora: () => agora, versaoACada: 10 * 60_000, maximoDeVersoes: 3 });
    await escrever(a, 0, 'primeira');
    const v1 = await a.marcarVersao();
    expect(v1.motivo).toBe('manual');
    await escrever(a, 999, ' e segunda');
    expect((await a.abrirVersao(v1.id))?.getText('t').toString()).toBe('primeira');
    expect(await a.abrirVersao('nao-existe')).toBeNull();
    agora += 10 * 60_000;
    await escrever(a, 999, ' e terceira');
    expect((await a.versoes()).map((v) => v.motivo)).toEqual(['manual', 'tempo']);
    agora += 1000;
    await escrever(a, 999, '.');
    await a.fechar();
    const vs = await armazem.versoes(doc.id);
    expect(vs.map((v) => v.motivo)).toEqual(['manual', 'tempo', 'fechar']);
    const b = await abrir(doc, AP.anaPC, { armazem, maximoDeVersoes: 3 });
    await b.marcarVersao();
    expect((await b.versoes()).map((v) => v.motivo)).toEqual(['tempo', 'fechar', 'manual']);
  });

  it('a mistura grande: chegando muito de fora sobre escrita local sem versão, a versão de antes fica guardada e o app é avisado', async () => {
    const doc = novoDoc();
    const a = await abrir(doc, AP.anaPC, { misturaGrande: 200 });
    const b = await abrir(doc, AP.bia);
    await escrever(a, 0, 'o meu parágrafo, escrito sem rede.');
    await escrever(b, 0, 'Um capítulo inteiro da Bia. '.repeat(20));
    const avisos: string[] = [];
    a.aoMisturar((v) => void avisos.push(v.id));
    await a.receber(await b.envelopes());
    expect(avisos.length).toBe(1);
    const antes = await a.abrirVersao(avisos[0] as string);
    expect(antes?.getText('t').toString()).toBe('o meu parágrafo, escrito sem rede.');
    expect(texto(a)).toContain('Um capítulo inteiro da Bia.');
    // uma mudança pequena de fora não é mistura grande
    await escrever(a, 0, 'mais. ');
    await escrever(b, 0, '!');
    await a.receber(await b.envelopes());
    expect(avisos.length).toBe(1);
  });
});

describe('a presença', () => {
  it('quem está e onde; nunca guardada; o de outro aparelho não fala por ninguém; ao fechar, sai', async () => {
    const doc = novoDoc();
    const armB = new ArmazemMemoria();
    const a = await abrir(doc, AP.anaPC);
    const b = await abrir(doc, AP.bia, { armazem: armB });
    const pendentes: Array<Promise<Recebido[]>> = [];
    a.aoSair((e) => void (e.tipo === 'presenca' && pendentes.push(b.receber([e.bytes]))));
    a.presenca.definir({ cursor: 3, nome: 'Ana' });
    await Promise.all(pendentes);
    expect(b.presenca.outros()).toEqual([{ cliente: a.y.clientID, aparelho: AP.anaPC.endereco, estado: { cursor: 3, nome: 'Ana' }, tela: { nome: 'Ana', cor: null } }]);
    a.presenca.definirCampo('cursor', 9);
    await Promise.all(pendentes);
    expect(b.presenca.outros()[0]?.estado).toEqual({ cursor: 9, nome: 'Ana' });
    expect(await armB.registros(doc.id)).toEqual([]);

    // a Bia (aparelho que vale) tenta falar pelo cliente da Ana
    const c = await abrir(doc, AP.anaCel);
    const deA: Envelope[] = [];
    a.aoSair((e) => void (e.tipo === 'presenca' && deA.push(e)));
    a.presenca.definirCampo('cursor', 1);
    await c.receber([deA[0]!.bytes]);
    const roubada = montarEnvelope({ tipo: 'presenca', doc: doc.id, epoca: 0, aparelho: AP.bia.endereco, seq: 0, anterior: '', chave: doc.chaveiro().atual()!, identidade: AP.bia, conteudo: abrirConteudo(deA[0]!, doc.chaveiro().atual()!)! });
    expect(motivos(await c.receber([roubada.bytes]))).toEqual(['cliente-alheio']);

    await a.fechar();
    await Promise.all(pendentes);
    expect(b.presenca.outros()).toEqual([]);
  });
});

// --- X4c-3: os consertos da R2e na sincronia e no certificado ---------------------------------------------------------

describe('os consertos da R2e (X4c-3)', () => {
  it('M3: o cliente sai do aparelho e da sessão, e a presença deixa o cliente guardado', async () => {
    const doc = novoDoc();
    const a = await abrir(doc, AP.anaPC);
    expect(a.y.clientID).toBe(clienteDe(AP.anaPC.endereco, doc.id, a.sessao));
    expect((await abrir(doc, AP.anaPC)).sessao).not.toBe(a.sessao);
    const armazem = new ArmazemMemoria();
    const c = await abrir(doc, AP.anaCel, { armazem });
    const avisos: Envelope[] = [];
    a.aoSair((e) => void (e.tipo === 'presenca' && avisos.push(e)));
    a.presenca.definir({ cursor: 1 });
    expect(motivos(await c.receber([avisos[0]!.bytes]))).toEqual([]);
    expect((await armazem.clientes(doc.id)).map((v) => [v.cliente, v.aparelho, v.sessao])).toEqual([[a.y.clientID, AP.anaPC.endereco, a.sessao]]);
  });

  it('A4: só o dono e o editor fazem a base inteira; da de um escritor só entra o que é dele', async () => {
    const doc = novoDoc();
    const b = await abrir(doc, AP.bia);
    await escrever(b, 0, 'da bia');
    await expect(b.fazerBase()).rejects.toMatchObject({ codigo: 'sem-permissao' });
    const comoDona = porteiro();
    comoDona.definirPapel(bia.endereco, 'dono');
    const b2 = await abrir(doc, AP.bia, { porteiro: comoDona });
    await escrever(b2, 0, 'x');
    const base = await b2.fazerBase();
    const pc = await abrir(doc, AP.anaPC);
    expect(motivos(await pc.receber([base.bytes]))).toEqual([]);
    expect(texto(pc)).toBe('x');
  });

  it('A4: a base não traz de outro aparelho mais do que este tem, e o resto dela entra quando o que falta chega; quem chega novo aceita', async () => {
    const doc = novoDoc();
    const cel = await abrir(doc, AP.anaCel);
    await escrever(cel, 0, 'um');
    await escrever(cel, 2, ' dois');
    const [c1, c2] = await cel.envelopes();
    const pc = await abrir(doc, AP.anaPC);
    await pc.receber([c1!, c2!]);
    const base = await pc.fazerBase();
    // quem já tem o 1 do celular: a base traz mais do celular do que ele tem
    const x = await abrir(doc, AP.caio);
    await x.receber([c1!]);
    expect(motivos(await x.receber([base.bytes]))).toEqual([]);
    expect(await x.fronteira()).toContainEqual({ aparelho: AP.anaCel.endereco, seq: 1, id: lerEnvelope(c1!)!.id });
    expect(texto(x)).toBe('um');
    await x.receber([c2!]);
    expect(texto(x)).toBe('um dois');
    expect(await x.fronteira()).toContainEqual({ aparelho: AP.anaPC.endereco, seq: 1, id: base.id });
    // na mesma leva, em qualquer ordem: a base aparece como aceita
    const z = await abrir(doc, AP.caio);
    await z.receber([c1!]);
    expect((await z.receber([base.bytes, c2!])).map((r) => r.r)).toEqual(['aceito', 'aceito']);
    // quem chega novo aceita na hora (e a base cobre o celular)
    const novo = await abrir(doc, AP.caio);
    expect(motivos(await novo.receber([base.bytes]))).toEqual([]);
    expect(texto(novo)).toBe('um dois');
    expect(await novo.fronteira()).toContainEqual({ aparelho: AP.anaCel.endereco, seq: 2, id: lerEnvelope(c2!)!.id });
  });

  it('A4: a cobertura da base cai quando quem a fez é revogado', async () => {
    const doc = novoDoc();
    const cel = await abrir(doc, AP.anaCel);
    await escrever(cel, 0, 'um');
    const pc = await abrir(doc, AP.anaPC);
    await pc.receber(await cel.envelopes());
    const base = await pc.fazerBase();
    const p = porteiro();
    const novo = await abrir(doc, AP.caio, { porteiro: p });
    await novo.receber([base.bytes]);
    expect((await novo.fronteira()).map((m) => m.aparelho)).toContain(AP.anaCel.endereco);
    expect(p.revogar(revogarAparelho(ana, AP.anaPC.endereco))).toBe(true);
    await novo.conferirRevogacoes();
    expect((await novo.fronteira()).map((m) => m.aparelho)).not.toContain(AP.anaCel.endereco);
  });

  it('precisaBasePorRevogacao: aparelho sobrevivente refaz a base após revogação e aparelho novo recebe tudo', async () => {
    const doc = novoDoc();
    const pB = porteiro();
    const a = await abrir(doc, AP.anaCel, { porteiro: pB });
    await escrever(a, 0, 'texto antes da revogação');
    const b = await abrir(doc, AP.anaPC, { porteiro: pB });
    await b.receber(await a.envelopes());
    expect(await b.precisaBasePorRevogacao()).toBe(false);
    expect(pB.revogar(revogarAparelho(ana, AP.anaCel.endereco))).toBe(true);
    expect(await b.precisaBasePorRevogacao()).toBe(true);
    const novaBase = await b.fazerBase();
    expect(await b.precisaBasePorRevogacao()).toBe(false);
    // aparelho novo C entra com o mesmo porteiro (A revogado) e recebe o texto pela base de B
    const c = await abrir(doc, AP.caio, { porteiro: pB });
    expect(motivos(await c.receber(await a.envelopes()))).toEqual(['revogado']);
    expect(motivos(await c.receber([novaBase.bytes]))).toEqual([]);
    expect(texto(c)).toBe('texto antes da revogação');
  });

  it('RA-3/M1: com um buraco na cadeia do revogado, no máximo uma base em três aberturas, e o aparelho novo lê tudo', async () => {
    const doc = novoDoc();
    const R = novoAparelho().identidade;
    const N = novoAparelho().identidade;
    const p = porteiro();
    expect(p.apresentar(apresentarAparelho(ana, R, 'Revogado'))).toBe(true);
    expect(p.apresentar(apresentarAparelho(ana, N, 'Novo'))).toBe(true);
    // R: atualização 1, base 2, atualização 3, base 4, atualização 5
    const r = await abrir(doc, R, { porteiro: p });
    await escrever(r, 99, 'um');
    const base2 = await r.fazerBase();
    await escrever(r, 99, ' três');
    await r.fazerBase();
    await escrever(r, 99, ' cinco');
    expect((await r.envelopes()).map((b) => lerEnvelope(b)!.seq)).toEqual([1, 2, 3, 4, 5]);
    // B recebe tudo menos a base 2 (a ponte a tirou quando chegou a 4) e fica com a cadeia de R furada
    const armB = new ArmazemMemoria();
    const b = await abrir(doc, AP.anaPC, { porteiro: p, armazem: armB });
    await b.receber((await r.envelopes()).filter((x) => lerEnvelope(x)!.id !== base2.id));
    expect(texto(b)).toBe('um três cinco');
    expect(p.revogar(revogarAparelho(ana, R.endereco))).toBe(true);
    expect(await temAparelhoRevogado(armB, p, doc.id)).toBe(true);
    // três aberturas em B: uma base só
    const feitas: boolean[] = [];
    for (let vez = 0; vez < 3; vez++) {
      const aberto = await abrir(doc, AP.anaPC, { porteiro: p, armazem: armB });
      feitas.push(await refazerBaseSeRevogado(aberto));
      await aberto.fechar();
    }
    expect(feitas).toEqual([true, false, false]);
    const basesDeB = (await armB.registros(doc.id)).filter((x) => x.tipo === 'base' && x.aparelho === AP.anaPC.endereco);
    expect(basesDeB).toHaveLength(1);
    // o aparelho novo recusa o que é de R e lê o texto inteiro pela base de B
    const novo = await abrir(doc, N, { porteiro: p });
    const rs = await novo.receber(await b.envelopes());
    expect(motivos(rs).every((m) => m === 'revogado')).toBe(true);
    expect(texto(novo)).toBe('um três cinco');
  });

  it('RA-5/S1: o ajudante espera baixar (sem ficar em dia, nenhuma base) e duas chamadas ao mesmo tempo fazem uma base só', async () => {
    const doc = novoDoc();
    const p = porteiro();
    const cel = await abrir(doc, AP.anaCel, { porteiro: p });
    await escrever(cel, 0, 'antes');
    const armPC = new ArmazemMemoria();
    const pc = await abrir(doc, AP.anaPC, { porteiro: p, armazem: armPC });
    await pc.receber(await cel.envelopes());
    // sem revogação, nada
    expect(await refazerBaseSeRevogado(pc)).toBe(false);
    expect(p.revogar(revogarAparelho(ana, AP.anaCel.endereco))).toBe(true);
    // a nuvem ainda não respondeu: nenhuma base agora
    expect(await refazerBaseSeRevogado(pc, { emDia: async () => false })).toBe(false);
    expect((await armPC.registros(doc.id)).some((x) => x.tipo === 'base')).toBe(false);
    // em dia: duas chamadas juntas, uma base
    let perguntas = 0;
    const emDia = async () => {
      perguntas++;
      return true;
    };
    expect(await Promise.all([refazerBaseSeRevogado(pc, { emDia }), refazerBaseSeRevogado(pc, { emDia })])).toEqual([true, false]);
    expect(perguntas).toBe(1);
    expect((await armPC.registros(doc.id)).filter((x) => x.tipo === 'base')).toHaveLength(1);
    // o leitor não faz base
    const caio = await abrir(doc, AP.caio, { porteiro: p, armazem: armPC });
    expect(await refazerBaseSeRevogado(caio)).toBe(false);
  });

  it('M4: o certificado com a prova de posse; o porteiro não troca a pessoa de um aparelho (a versão 2 vence a 1)', () => {
    const v2 = apresentarAparelho(ana, AP.anaCel, 'Celular da Ana');
    expect(v2.v).toBe(2);
    expect(conferirCertificado(v2)).toMatchObject({ ok: true, posse: true });
    expect(conferirCertificado({ ...v2, posse: (v2 as { assinatura: string }).assinatura })).toEqual({ ok: false, erro: 'posse' });
    // a Bia diz, sem a posse, que o PC da Ana é dela: o primeiro fica
    const p = porteiro();
    const falso = emitirCertificado(bia, AP.anaPC.publicas, 'PC da Bia');
    expect(conferirCertificado(falso)).toMatchObject({ ok: true, posse: false });
    expect(p.apresentar(falso)).toBe(false);
    expect(p.aparelho(AP.anaPC.endereco)).toMatchObject({ ok: true, pessoa: ana.endereco });
    expect(p.conflitos()).toEqual([{ aparelho: AP.anaPC.endereco, pessoa: ana.endereco, outra: bia.endereco }]);
    // se o falso chegou primeiro, o certificado com a posse o tira
    const q = new PorteiroSimples();
    expect(q.apresentar(emitirCertificado(bia, AP.anaCel.publicas, 'Celular da Bia'))).toBe(true);
    expect(q.apresentar(v2)).toBe(true);
    expect(q.aparelho(AP.anaCel.endereco)).toMatchObject({ ok: true, pessoa: ana.endereco });
  });

  it('B4: da presença, só o nome (até 60, sem controle) e a cor #rrggbb vão à tela', () => {
    expect(paraATela({ user: { name: '  Ana ', color: '#A0522D' }, extra: '<b>' })).toEqual({ nome: 'Ana', cor: '#a0522d' });
    expect(paraATela({ nome: 'x'.repeat(61), cor: 'red; background:url(x)' })).toEqual({ nome: null, cor: null });
    expect(paraATela({ nome: 'linha\nquebrada', cor: '#12345' })).toEqual({ nome: null, cor: null });
    expect(paraATela(null)).toEqual({ nome: null, cor: null });
  });

  it('X9: PAPEIS_QUE_COMENTAM e OpcoesDoDocumento.papeisQueEscrevem (comentador só em comentários/conversa)', async () => {
    const com = novaPessoa().identidade;
    const apCom = novoAparelho().identidade;
    const p = porteiro();
    expect(p.apresentar(apresentarAparelho(com, apCom, 'Tablet do Comentador'))).toBe(true);
    p.definirPapel(com.endereco, 'comentador');

    // documento padrão (cena): comentador e leitor não escrevem; atualizações do comentador são recusadas
    const docCena = novoDoc();
    const cenaAna = await abrir(docCena, AP.anaPC, { porteiro: p });
    const cenaCom = await abrir(docCena, apCom, { porteiro: p });
    expect(cenaCom.podeEscrever).toBe(false);
    expect(() => cenaCom.mudar((y) => y.getMap('m').set('x', '1'))).toThrow();

    // documento com PAPEIS_QUE_COMENTAM (comentarios / conversa): comentador escreve e converge, leitor não; base continua só dono/editor
    const docCom = novoDoc();
    const fiosAna = await abrir(docCom, AP.anaPC, { porteiro: p, papeisQueEscrevem: PAPEIS_QUE_COMENTAM });
    const fiosCom = await abrir(docCom, apCom, { porteiro: p, papeisQueEscrevem: PAPEIS_QUE_COMENTAM });
    const fiosLeitor = await abrir(docCom, AP.caio, { porteiro: p, papeisQueEscrevem: PAPEIS_QUE_COMENTAM });
    expect(fiosCom.podeEscrever).toBe(true);
    expect(fiosCom.podeFazerBase).toBe(false);
    expect(fiosLeitor.podeEscrever).toBe(false);
    await expect(fiosCom.fazerBase()).rejects.toMatchObject({ codigo: 'sem-permissao' });
    await escrever(fiosCom, 0, 'Sugiro trocar este trecho.');
    const envsCom = await fiosCom.envelopes();
    expect((await fiosAna.receber(envsCom)).map((r) => r.r)).toEqual(['aceito']);
    expect(texto(fiosAna)).toBe('Sugiro trocar este trecho.');
    // o mesmo envelope (se forjado/enviado a um doc sem PAPEIS_QUE_COMENTAM, ou outro comentador forçando cena) é recusado
    const cenaForjada = montarEnvelope({
      tipo: 'atualizacao',
      doc: docCena.id,
      epoca: 0,
      aparelho: apCom.endereco,
      seq: 1,
      anterior: '',
      chave: docCena.chaveiro().atual()!,
      identidade: apCom,
      conteudo: montarConteudoDeMudanca([], new Uint8Array([0, 0])),
    });
    expect(motivos(await cenaAna.receber([cenaForjada.bytes]))).toEqual(['sem-permissao']);
  });
});

describe('RA-5/B2: a cadeia longa ganha uma base', () => {
  it('passando do máximo, espera baixar e faz uma base; o que ela cobre não conta mais, e o aparelho novo lê tudo por ela', async () => {
    const doc = novoDoc();
    const p = porteiro();
    const arm = new ArmazemMemoria();
    const pc = await abrir(doc, AP.anaPC, { porteiro: p, armazem: arm });
    for (let i = 0; i < 6; i++) await escrever(pc, 999, `${i}`);
    expect(await contarForaDaBase(arm, p, doc.id)).toBe(6);
    expect(await pc.envelopesForaDaBase()).toBe(6);
    // abaixo do máximo, nada
    expect(await refazerBaseSeLonga(pc, { max: 6 })).toBe(false);
    await escrever(pc, 999, '6');
    // acima, mas sem ficar em dia com a nuvem: nada agora
    expect(await refazerBaseSeLonga(pc, { max: 6, emDia: async () => false })).toBe(false);
    expect((await arm.registros(doc.id)).some((x) => x.tipo === 'base')).toBe(false);
    // em dia: duas chamadas juntas, uma base
    let perguntas = 0;
    const emDia = async () => {
      perguntas++;
      return true;
    };
    expect(await Promise.all([refazerBaseSeLonga(pc, { max: 6, emDia }), refazerBaseSeLonga(pc, { max: 6, emDia })])).toEqual([true, false]);
    expect(perguntas).toBe(1);
    expect(await contarForaDaBase(arm, p, doc.id)).toBe(0);
    // o que vem depois conta de novo, a partir da base
    await escrever(pc, 999, '7');
    expect(await pc.envelopesForaDaBase()).toBe(1);
    // a base de um aparelho revogado não vale: tudo volta a contar
    const p2 = porteiro();
    expect(p2.revogar(revogarAparelho(ana, AP.anaPC.endereco))).toBe(true);
    expect(await contarForaDaBase(arm, p2, doc.id)).toBe(8);
    // o aparelho novo lê tudo pela base e pelo que veio depois
    const cel = await abrir(doc, AP.anaCel, { porteiro: p });
    const base = (await arm.registros(doc.id)).find((x) => x.tipo === 'base')!;
    await cel.receber([base.bytes, ...(await pc.envelopes(base.cobre))]);
    expect(texto(cel)).toBe('01234567');
    // o leitor não faz base
    const leitor = await abrir(doc, AP.caio, { porteiro: p, armazem: arm });
    expect(await refazerBaseSeLonga(leitor, { max: 0 })).toBe(false);
  });
});
