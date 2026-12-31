// SPDX-License-Identifier: MPL-2.0

/**
 * O `packages/transporte` (X4): os caminhos dos documentos. O "pronto" da X4 que roda sem a ponte:
 * - o teste do PENDRIVE: dois aparelhos sem rede nenhuma convergem só pelo pacote, e o segundo pacote leva só o que falta;
 * - o da BANDA ESTREITA: dois aparelhos por um fio de 1,2 kbit/s com 5 s de atraso convergem, sem presença, sem base e
 *   sem o envelope grande;
 * - a troca "o que eu tenho", a conversa entre pares, o canal entre as abas (a líder leva o que a outra aba fez).
 * O contrato da ponte (`docs/*`) e o caminho `ponte` contra ela ficam no `ponte.test.ts` (bloco "X4").
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { strToU8, unzipSync, zipSync } from 'fflate';
import { apresentarAparelho, Chaveiro, doBase64url, novaChaveDeDocumento, novaPessoa, novoAparelho, paraBase64url, revogarAparelho, type CertificadoDeAparelho, type ChaveDeDocumento, type Identidade } from '../packages/identidade/src/index.ts';
import { ArmazemMemoria, canalDoNavegador, Documento, idDoEnvelope, lerEnvelope, Lider, Memoria, PorteiroSimples, type Armazem, type Travas } from '../packages/sincronia/src/index.ts';
import {
  BANDA_ESTREITA,
  cabe,
  ARQUIVOS_NO_PACOTE,
  PACOTE_MAXIMO,
  faltaAqui,
  intervalosDe,
  juntarResumos,
  lerMensagem,
  lerPacote,
  lerResumo,
  ligacaoNaMemoria,
  ligado,
  mensagemEnvelopes,
  mensagemTenho,
  mensagensTenho,
  montarPacote,
  NUMEROS_POR_APARELHO,
  PEDACOS_DO_TENHO,
  resumoDoArmazem,
  resumoDoServidor,
  subiuTudo,
  SEM_LIMITE,
  soAPessoa,
  Sincronizador,
  temNoResumo,
  TransporteAparelho,
  TransportePacote,
  TransportePar,
  TransportePonte,
  type AvisoDaRede,
  type Chegada,
  type Fonte,
  type PedirAPonte,
  type Resumo,
  type ResumoDoDoc,
  type Transporte,
  type CicloNaRede,
} from '../packages/transporte/src/index.ts';
import { ErroArquivo, gravarEkfr, lerEkfr } from '../packages/arquivo/src/ekfr.ts';

// --- o mundo dos testes ------------------------------------------------------------------------------------------------

const ana = novaPessoa().identidade;
const bia = novaPessoa().identidade;
const AP = { anaPC: novoAparelho().identidade, anaCel: novoAparelho().identidade, bia: novoAparelho().identidade };
const CERT = {
  anaPC: apresentarAparelho(ana, AP.anaPC, 'PC da Ana'),
  anaCel: apresentarAparelho(ana, AP.anaCel, 'Celular da Ana'),
  bia: apresentarAparelho(bia, AP.bia, 'Notebook da Bia'),
};
const ESPACO = 'espaco-da-ana-01';
/** Quem está em cada ponta de um fio (o `outro()` que o fio de verdade autentica). */
const QUEM = {
  anaPC: { aparelho: AP.anaPC.endereco, pessoa: ana.endereco },
  anaCel: { aparelho: AP.anaCel.endereco, pessoa: ana.endereco },
  bia: { aparelho: AP.bia.endereco, pessoa: bia.endereco },
};
const fioEntre = (a: keyof typeof QUEM, b: keyof typeof QUEM, o: { bitsPorSegundo?: number; atraso?: number } = {}) => ligacaoNaMemoria({ ...o, quem: { a: QUEM[a], b: QUEM[b] } });

let numero = 0;
const chaves = new Map<string, ChaveDeDocumento>();
function novoId(): string {
  const id = `019b0000-0000-7000-8000-${String(++numero).padStart(12, '0')}`;
  chaves.set(id, novaChaveDeDocumento(id));
  return id;
}

/** Um aparelho dos testes: o armazém, os documentos abertos e o sincronizador. */
class Aparelho {
  readonly armazem: Armazem;
  readonly porteiro = new PorteiroSimples();
  readonly abertos = new Map<string, Documento>();
  readonly identidade: Identidade;
  sinc!: Sincronizador;

  constructor(identidade: Identidade, o: { armazem?: Armazem; conhece?: readonly (keyof typeof CERT)[] } = {}) {
    this.identidade = identidade;
    this.armazem = o.armazem ?? new ArmazemMemoria();
    for (const c of o.conhece ?? (['anaPC', 'anaCel', 'bia'] as const)) this.porteiro.apresentar(CERT[c]);
    this.porteiro.definirPapel(ana.endereco, 'dono');
    this.porteiro.definirPapel(bia.endereco, 'escritor');
  }

  /** A abertura em andamento conta (como o `#abrindo` do Writer): duas levas que chegam juntas abrem um documento só. */
  readonly #abrindo = new Map<string, Promise<Documento>>();

  async abrir(id: string): Promise<Documento> {
    const ja = this.abertos.get(id) ?? this.#abrindo.get(id);
    if (ja) return ja;
    const p = (async () => {
      const chaveiro = new Chaveiro(id);
      chaveiro.guardar(chaves.get(id) as ChaveDeDocumento);
      const d = await Documento.abrir({ id, tipo: 'nota', armazem: this.armazem, identidade: this.identidade, chaveiro, porteiro: this.porteiro, agrupar: 5 });
      this.abertos.set(id, d);
      this.sinc?.vigiar(d);
      return d;
    })().finally(() => this.#abrindo.delete(id));
    this.#abrindo.set(id, p);
    return p;
  }

  documentos = async () => (await this.armazem.documentos()).map((i) => i.id);

  async ligar(transportes: ConstructorParameters<typeof Sincronizador>[0]['transportes'], extra: Partial<ConstructorParameters<typeof Sincronizador>[0]> = {}) {
    this.sinc = new Sincronizador({
      armazem: this.armazem,
      abrir: (id) => this.abrir(id),
      transportes,
      aoConhecer: (cs) => cs.forEach((c) => this.porteiro.apresentar(c)),
      ...extra,
    });
    for (const d of this.abertos.values()) this.sinc.vigiar(d);
    await this.sinc.abrirEspaco(ESPACO, this.documentos);
    return this.sinc;
  }

  async escrever(id: string, o: string): Promise<void> {
    const d = await this.abrir(id);
    d.mudar((y) => y.getText('t').insert(y.getText('t').length, o));
    await d.descarregar();
  }

  async texto(id: string): Promise<string> {
    return (await this.abrir(id)).y.getText('t').toString();
  }

  async fechar() {
    await this.sinc?.fechar();
    for (const d of this.abertos.values()) await d.fechar().catch(() => undefined);
  }
}

const vivos: Aparelho[] = [];
function aparelho(...a: ConstructorParameters<typeof Aparelho>): Aparelho {
  const x = new Aparelho(...a);
  vivos.push(x);
  return x;
}
afterEach(async () => {
  vi.useRealTimers();
  for (const a of vivos.splice(0)) await a.fechar();
});

/** Um respiro para o que sairia por engano. */
const umRespiro = () => new Promise((r) => setTimeout(r, 60));

/** Os nomes dos arquivos de envelope de um pacote. */
const envelopesDo = (pacote: Uint8Array) => Object.keys(unzipSync(pacote)).filter((n) => n.startsWith('envelopes/'));

// --- o pendrive ---------------------------------------------------------------------------------------------------------

describe('o pendrive: dois aparelhos sem rede convergem só pelo pacote', () => {
  it('vai e volta; o segundo pacote leva só o que falta; o certificado chega junto', async () => {
    const pc = aparelho(AP.anaPC);
    // o celular nunca viu o PC: o certificado chega no pacote
    const cel = aparelho(AP.anaCel, { conhece: ['anaCel', 'bia'] });
    const nota = novoId();
    const outra = novoId();
    await pc.ligar([new TransportePacote()]);
    await cel.ligar([new TransportePacote()]);
    await pc.escrever(nota, 'Do PC. ');
    await pc.escrever(nota, 'Mais do PC. ');
    await pc.escrever(outra, 'Outra nota.');

    const levar = { app: 'notas', identidade: AP.anaPC, certificado: CERT.anaPC, certificados: [CERT.anaPC], gravadoPor: 'teste@0.0.0' };
    const ida = await pc.sinc.levar(levar);
    expect(envelopesDo(ida)).toHaveLength(3);
    const lido = lerPacote(ida);
    expect(lido.ok && lido.pacote.aparelho).toBe(AP.anaPC.endereco);
    expect(lido.ok && lido.pacote.pessoa).toBe(ana.endereco);

    const t1 = await cel.sinc.trazer(ida);
    expect(t1).toMatchObject({ ok: true, aceitos: 3, repetidos: 0, recusados: 0 });
    expect(await cel.texto(nota)).toBe('Do PC. Mais do PC. ');
    expect(await cel.texto(outra)).toBe('Outra nota.');
    // trazer de novo não muda nada
    expect(await cel.sinc.trazer(ida)).toMatchObject({ ok: true, aceitos: 0, repetidos: 3 });

    // o celular escreve e leva de volta: sabe o que o PC tinha (os vetores do pacote dele), e põe só o novo
    await cel.escrever(nota, 'Do celular.');
    const volta = await cel.sinc.levar({ app: 'notas', identidade: AP.anaCel, certificado: CERT.anaCel, gravadoPor: 'teste@0.0.0', jaTem: t1.ok ? { [AP.anaPC.endereco]: t1.pacote.vetores } : {} });
    expect(envelopesDo(volta)).toEqual([`envelopes/${ESPACO}/${nota}/${AP.anaCel.endereco}-1.env`]);
    expect(await pc.sinc.trazer(volta)).toMatchObject({ ok: true, aceitos: 1 });
    expect(await pc.texto(nota)).toBe(await cel.texto(nota));
    expect(await pc.texto(nota)).toContain('Do celular.');

    // sem saber o que o outro tem, vai tudo (e o repetido não faz mal)
    const tudo = await cel.sinc.levar({ app: 'notas', identidade: AP.anaCel, certificado: CERT.anaCel, gravadoPor: 'teste@0.0.0' });
    expect(envelopesDo(tudo)).toHaveLength(4);
    expect(await pc.sinc.trazer(tudo)).toMatchObject({ ok: true, aceitos: 0, repetidos: 4 });
  });

  it('a mudança feita dos dois lados ao mesmo tempo se junta sem perder nada', async () => {
    const pc = aparelho(AP.anaPC);
    const bi = aparelho(AP.bia);
    const nota = novoId();
    await pc.ligar([]);
    await bi.ligar([]);
    await pc.escrever(nota, 'A');
    await bi.sinc.trazer(await pc.sinc.levar({ app: 'notas', identidade: AP.anaPC, certificado: CERT.anaPC, gravadoPor: 't@0' }));
    await pc.escrever(nota, 'B');
    await bi.escrever(nota, 'C');
    const dePc = await pc.sinc.levar({ app: 'notas', identidade: AP.anaPC, certificado: CERT.anaPC, gravadoPor: 't@0' });
    const deBia = await bi.sinc.levar({ app: 'notas', identidade: AP.bia, certificado: CERT.bia, gravadoPor: 't@0' });
    await pc.sinc.trazer(deBia);
    await bi.sinc.trazer(dePc);
    expect(await pc.texto(nota)).toBe(await bi.texto(nota));
    expect([...(await pc.texto(nota))].sort().join('')).toBe('ABC');
  });

  it('o pacote mexido, o de outra assinatura, o que não é pacote e o lixo são recusados', async () => {
    const pc = aparelho(AP.anaPC);
    const nota = novoId();
    await pc.ligar([]);
    await pc.escrever(nota, 'texto');
    const bom = await pc.sinc.levar({ app: 'notas', identidade: AP.anaPC, certificado: CERT.anaPC, gravadoPor: 't@0' });
    const z = unzipSync(bom);
    const remontar = (troca: (e: Record<string, Uint8Array>) => void) => {
      const e = { ...z };
      troca(e);
      const { mimetype: _m, 'ekfr.json': _j, ...resto } = e;
      return gravarEkfr({ app: 'nucleo', tipo: 'pacote', formato: '1.0.0', gravadoPor: 't@0' }, resto);
    };
    const nomeEnv = Object.keys(z).find((n) => n.startsWith('envelopes/')) as string;
    // um envelope trocado por outro qualquer
    expect(lerPacote(remontar((e) => (e[nomeEnv] = new Uint8Array([1, 2, 3]))))).toEqual({ ok: false, erro: 'mexido' });
    // um arquivo a mais, um a menos
    expect(lerPacote(remontar((e) => (e['envelopes/x/y/' + '0'.repeat(32) + '-1.env'] = new Uint8Array(1))))).toEqual({ ok: false, erro: 'mexido' });
    expect(lerPacote(remontar((e) => delete e['vetores.json']))).toEqual({ ok: false, erro: 'mexido' });
    // a assinatura de outro aparelho
    expect(lerPacote(remontar((e) => (e['pacote.sig'] = new Uint8Array(64))))).toEqual({ ok: false, erro: 'assinatura' });
    // um mundo do Maker não é pacote; um ZIP qualquer nem é .ekfr
    expect(lerPacote(gravarEkfr({ app: 'maker', tipo: 'mundo', formato: '1.0.0', gravadoPor: 't@0' }, { 'doc.crdt': new Uint8Array(1) }))).toEqual({ ok: false, erro: 'nao-e-pacote' });
    expect(lerPacote(new Uint8Array([1, 2, 3]))).toEqual({ ok: false, erro: 'nao-e-ekfr' });
    expect(lerPacote(zipSync({ 'a.txt': strToU8('oi') }))).toEqual({ ok: false, erro: 'nao-e-ekfr' });
    expect(await pc.sinc.trazer(new Uint8Array(10))).toEqual({ ok: false, erro: 'nao-e-ekfr' });
  });

  it('o envelope de um aparelho que o porteiro não conhece não entra, mesmo dentro de um pacote bem assinado', async () => {
    const pc = aparelho(AP.anaPC);
    // a Bia nunca viu o PC e o pacote não traz o certificado: o envelope é recusado ("desconhecido")
    const bi = aparelho(AP.bia, { conhece: ['bia'] });
    const nota = novoId();
    await pc.ligar([]);
    await bi.ligar([]);
    await pc.escrever(nota, 'segredo');
    const r = await bi.sinc.trazer(await pc.sinc.levar({ app: 'notas', identidade: AP.anaPC, certificado: CERT.anaPC, gravadoPor: 't@0' }));
    expect(r).toMatchObject({ ok: true, aceitos: 0, recusados: 1 });
    expect(await bi.texto(nota)).toBe('');
  });
});

// --- a banda estreita ----------------------------------------------------------------------------------------------

describe('a banda estreita: 1,2 kbit/s com 5 s de atraso', () => {
  it('converge; sem presença, sem base, sem o envelope grande; a troca abre com o "tenho"', async () => {
    vi.useFakeTimers();
    const fio = fioEntre('anaPC', 'anaCel', { bitsPorSegundo: 1200, atraso: 5000 });
    const pc = aparelho(AP.anaPC);
    const cel = aparelho(AP.anaCel);
    const nota = novoId();
    // o PC já escreveu antes de o fio existir: vai na troca
    await pc.escrever(nota, 'Antes do rádio. ');
    const mandadas: Uint8Array[] = [];
    const espiar = fio.a.mandar.bind(fio.a);
    fio.a.mandar = (b) => (mandadas.push(b), espiar(b));
    await pc.ligar([new TransportePar({ nome: 'radio', canal: fio.a, limite: BANDA_ESTREITA, ehMembro: soAPessoa(ana.endereco) })]);
    await cel.ligar([new TransportePar({ nome: 'radio', canal: fio.b, limite: BANDA_ESTREITA, ehMembro: soAPessoa(ana.endereco) })]);
    const inicio = Date.now();
    // 4,9 s depois ainda não chegou nada (o atraso é de 5 s)
    await vi.advanceTimersByTimeAsync(4900);
    expect(await cel.texto(nota)).toBe('');
    await vi.advanceTimersByTimeAsync(20_000);
    expect(await cel.texto(nota)).toBe('Antes do rádio. ');

    // uma mudança ao vivo
    await pc.escrever(nota, 'Ao vivo.');
    await vi.advanceTimersByTimeAsync(30_000);
    expect(await cel.texto(nota)).toBe('Antes do rádio. Ao vivo.');

    // a presença não vai pelo rádio, nem a base, nem a mudança grande demais
    const d = await pc.abrir(nota);
    d.presenca.definir({ cursor: 3 });
    await d.fazerBase();
    // um texto que não se comprime (o envelope comprime antes de cifrar)
    const grande = Array.from({ length: 6000 }, (_, i) => String.fromCharCode(0x4e00 + ((i * 7919) % 20000))).join('');
    await pc.escrever(nota, grande);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(mandadas.map((m) => lerMensagem(m)?.tipo)).not.toContain('presenca');
    for (const m of mandadas) {
      const l = lerMensagem(m);
      if (l?.tipo === 'envelopes') for (const e of l.envelopes) expect(cabe(BANDA_ESTREITA, e)).toBe(true);
      // na banda estreita, um envelope por mensagem
      if (l?.tipo === 'envelopes') expect(l.envelopes).toHaveLength(1);
    }
    expect(await cel.texto(nota)).toBe('Antes do rádio. Ao vivo.');
    // o que passou pelo fio cabe na conta da velocidade: bits / 1200 por segundo
    expect(fio.estatistica.bytes * 8).toBeLessThan((Date.now() - inicio) * 1.2);
  });

  it('o fio que cai e volta troca de novo e manda o que ficou para trás', async () => {
    vi.useFakeTimers();
    const fio = fioEntre('anaPC', 'anaCel', { bitsPorSegundo: 1200, atraso: 5000 });
    const pc = aparelho(AP.anaPC);
    const cel = aparelho(AP.anaCel);
    const nota = novoId();
    const tp = new TransportePar({ nome: 'radio', canal: fio.a, limite: BANDA_ESTREITA, ehMembro: soAPessoa(ana.endereco) });
    await pc.ligar([tp]);
    await cel.ligar([new TransportePar({ nome: 'radio', canal: fio.b, limite: BANDA_ESTREITA, ehMembro: soAPessoa(ana.endereco) })]);
    await vi.advanceTimersByTimeAsync(15_000);
    fio.cortar();
    expect(tp.capacidade()).toEqual({ disponivel: false, porque: 'sem-ligacao' });
    expect(pc.sinc.estado().caminhos.find((c) => c.id === 'par:radio')?.capacidade.porque).toBe('sem-ligacao');
    await pc.escrever(nota, 'Escrito sem rádio.');
    await vi.advanceTimersByTimeAsync(30_000);
    expect(await cel.texto(nota)).toBe('');
    fio.religar();
    await vi.advanceTimersByTimeAsync(40_000);
    expect(tp.capacidade().disponivel).toBe(true);
    expect(await cel.texto(nota)).toBe('Escrito sem rádio.');
  });
});

// --- o canal entre as abas ---------------------------------------------------------------------------------------------

describe('o caminho "aparelho": a aba líder leva o que a outra aba fez', () => {
  it('a mudança feita na aba que não é líder chega ao outro aparelho pela líder', async () => {
    const nome = `ekfrase-docs:teste-${Math.random()}`;
    const memoria = new Memoria();
    // as duas abas no mesmo armazém e no mesmo canal; só a primeira ganha a trava
    let dona: (() => void) | null = null;
    const travas: Travas = {
      request: (_n, _o, f) => {
        if (dona) return new Promise(() => undefined);
        const p = f();
        dona = () => undefined;
        return p;
      },
    };
    const canalLider = canalDoNavegador(nome);
    const canalOutra = canalDoNavegador(nome);
    const lider = aparelho(AP.anaPC, { armazem: new ArmazemMemoria(memoria) });
    const outra = aparelho(AP.anaPC, { armazem: new ArmazemMemoria(memoria) });
    const cel = aparelho(AP.anaCel);
    const fio = fioEntre('anaPC', 'anaCel');
    const nota = novoId();
    const lLider = new Lider(nome, travas);
    const lOutra = new Lider(nome, travas);
    expect([lLider.ehLider, lOutra.ehLider]).toEqual([true, false]);
    // a aba que não é líder abre o documento com o canal; a líder nem o abriu
    const d = await Documento.abrir({
      id: nota,
      tipo: 'nota',
      armazem: outra.armazem,
      identidade: AP.anaPC,
      chaveiro: (() => {
        const c = new Chaveiro(nota);
        c.guardar(chaves.get(nota) as ChaveDeDocumento);
        return c;
      })(),
      porteiro: outra.porteiro,
      canal: canalOutra,
      agrupar: 5,
    });
    outra.abertos.set(nota, d);
    await lider.ligar([new TransportePar({ nome: 'a', canal: fio.a, ehMembro: soAPessoa(ana.endereco) })], { aparelho: new TransporteAparelho(canalLider), lider: lLider });
    await outra.ligar([new TransportePar({ nome: 'b', canal: fioEntre('anaPC', 'anaCel').a, ehMembro: soAPessoa(ana.endereco) })], { aparelho: new TransporteAparelho(canalOutra), lider: lOutra });
    await cel.ligar([new TransportePar({ nome: 'c', canal: fio.b, ehMembro: soAPessoa(ana.endereco) })]);
    expect(outra.sinc.estado().caminhos.find((c) => c.id === 'par:b')?.capacidade.porque).toBe('outra-aba');
    expect(lider.sinc.estado()).toMatchObject({ lider: true, caminhos: [{ id: 'aparelho', capacidade: { disponivel: true } }, { id: 'par:a', capacidade: { disponivel: true } }] });
    d.mudar((y) => y.getText('t').insert(0, 'Escrito na outra aba.'));
    await d.descarregar();
    await vi.waitFor(async () => expect(await cel.texto(nota)).toBe('Escrito na outra aba.'), { timeout: 3000 });
    canalLider?.fechar();
    canalOutra?.fechar();
  });

  it('sem o BroadcastChannel o caminho diz "sem-canal"', () => {
    expect(new TransporteAparelho(null).capacidade()).toEqual({ disponivel: false, porque: 'sem-canal' });
    expect(new TransportePacote().capacidade()).toEqual({ disponivel: false, porque: 'pela-tela' });
  });
});

// --- a troca "o que eu tenho" --------------------------------------------------------------------------------------------

describe('a troca "o que eu tenho"', () => {
  const A = 'a'.repeat(32);
  const B = 'b'.repeat(32);
  const doc = (d: Partial<ResumoDoDoc>): ResumoDoDoc => ({ fronteira: [], lacunas: [], ultimos: [], ...d });

  it('temNoResumo: a fronteira, as lacunas e o que passa do último', () => {
    const r = doc({ fronteira: [{ aparelho: A, seq: 3, id: '' }], lacunas: [{ aparelho: A, de: 4, ate: 5 }], ultimos: [{ aparelho: A, seq: 7 }] });
    expect([1, 2, 3, 4, 5, 6, 7, 8].map((s) => temNoResumo(r, A, s))).toEqual([true, true, true, false, false, true, true, false]);
    expect(temNoResumo(r, B, 1)).toBe(false);
    expect(temNoResumo(undefined, A, 1)).toBe(false);
  });

  it('juntar dois resumos e saber se falta algo aqui', () => {
    const x: Resumo = { v: 1, docs: { d: doc({ fronteira: [{ aparelho: A, seq: 2, id: '' }], lacunas: [{ aparelho: A, de: 3, ate: 4 }], ultimos: [{ aparelho: A, seq: 6 }] }) } };
    const y: Resumo = { v: 1, docs: { d: doc({ fronteira: [{ aparelho: A, seq: 3, id: '' }, { aparelho: B, seq: 1, id: '' }], ultimos: [{ aparelho: A, seq: 3 }, { aparelho: B, seq: 1 }] }) } };
    const j = juntarResumos(x, y).docs['d'] as ResumoDoDoc;
    expect(j.fronteira).toEqual([{ aparelho: A, seq: 3, id: '' }, { aparelho: B, seq: 1, id: '' }]);
    expect(j.lacunas).toEqual([{ aparelho: A, de: 4, ate: 4 }]);
    expect(faltaAqui(x.docs['d'], y.docs['d'] as ResumoDoDoc)).toBe(true);
    expect(faltaAqui(j, y.docs['d'] as ResumoDoDoc)).toBe(false);
    expect(faltaAqui(y.docs['d'], doc({ fronteira: [{ aparelho: A, seq: 2, id: '' }], ultimos: [{ aparelho: A, seq: 2 }] }))).toBe(false);
  });

  it('o resumo de fora estragado é null; o bom volta igual', async () => {
    const pc = aparelho(AP.anaPC);
    const nota = novoId();
    await pc.escrever(nota, 'oi');
    const r = await resumoDoArmazem(pc.armazem, [nota, 'nao-existe']);
    expect(Object.keys(r.docs)).toEqual([nota]);
    expect(lerResumo(JSON.parse(JSON.stringify(r)))).toEqual(r);
    for (const ruim of [null, 1, { v: 2, docs: {} }, { v: 1, docs: { 'a b': r.docs[nota] } }, { v: 1, docs: { d: { fronteira: [{ aparelho: 'x', seq: 1, id: '' }], lacunas: [], ultimos: [] } } }, { v: 1, docs: { d: { fronteira: [], lacunas: [{ aparelho: A, de: 3, ate: 2 }], ultimos: [] } } }, { v: 1, docs: { d: { fronteira: [], lacunas: [], ultimos: [{ aparelho: A, seq: 0 }] } } }]) {
      expect(lerResumo(ruim)).toBeNull();
    }
  });

  it('a fronteira do servidor (docs/fronteira) vira o mesmo resumo', () => {
    const r = resumoDoServidor({
      docs: [{ doc: 'd', aparelhos: [{ aparelho: A, ate: 3, n: 3 }, { aparelho: B, ate: 6, n: 4, seqs: [1, 2, 5, 6] }, { aparelho: 'c'.repeat(32), ate: 9000, n: 10 }], bases: [] }],
      pedaco: 1,
      envelopes_por_pedido: 1,
      bytes_por_pedido: 1,
    });
    const d = r.docs['d'] as ResumoDoDoc;
    expect(d.fronteira).toEqual([{ aparelho: A, seq: 3, id: '' }, { aparelho: B, seq: 2, id: '' }]);
    expect(d.lacunas).toEqual([{ aparelho: B, de: 3, ate: 4 }, { aparelho: 'c'.repeat(32), de: 1, ate: 9000 }]);
    // sem a lista dos números, o servidor "não tem" nada daquele aparelho: o aparelho manda tudo de novo
    expect(temNoResumo(d, 'c'.repeat(32), 5)).toBe(false);
  });

  it('as mensagens do par: as boas voltam iguais, o lixo é null', async () => {
    const r: Resumo = { v: 1, docs: { d: doc({ ultimos: [{ aparelho: A, seq: 1 }] }) } };
    expect(lerMensagem(mensagemTenho('esp', r))).toEqual({ tipo: 'tenho', espaco: 'esp', resumo: r });
    const envs = [new Uint8Array([1, 2]), new Uint8Array(300)];
    expect(lerMensagem(mensagemEnvelopes('esp', envs))).toEqual({ tipo: 'envelopes', espaco: 'esp', envelopes: envs });
    const m = mensagemEnvelopes('esp', envs);
    for (const ruim of [new Uint8Array(0), new Uint8Array([2, 1, 0]), m.subarray(0, m.length - 1), new Uint8Array([1, 9, 1, 65]), new Uint8Array([1, 1, 3, 101, 115, 112, 0])]) expect(lerMensagem(ruim)).toBeNull();
    expect(cabe(SEM_LIMITE, new Uint8Array(10))).toBe(true);
  });

  it('o pacote de um armazém vazio leva só o resumo e é lido', async () => {
    const pc = aparelho(AP.anaPC);
    const p = await montarPacote({ app: 'notas', identidade: AP.anaPC, certificado: CERT.anaPC, armazem: pc.armazem, espacos: [{ espaco: ESPACO, docs: [] }], gravadoPor: 't@0', agora: 1 });
    expect(lerPacote(p)).toMatchObject({ ok: true, pacote: { criado: 1, envelopes: [], vetores: { [ESPACO]: { v: 1, docs: {} } } } });
  });
});

// --- os consertos da R2e (X4c-2) -------------------------------------------------------------------------------------------

describe('os consertos da R2e no transporte (X4c-2)', () => {
  const A = 'a'.repeat(32);
  const B = 'b'.repeat(32);
  const X = 'c'.repeat(32);
  const MAX = 0xffffffff;
  const doc = (d: Partial<ResumoDoDoc>): ResumoDoDoc => ({ fronteira: [], lacunas: [], ultimos: [], ...d });
  const hexAoAcaso = () => Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join('');

  /** Um servidor de mentira para o caminho `ponte`: diz a fronteira que se quiser e devolve `lixo` em toda base. */
  function servidorDeMentira(fronteira: unknown[], lixo = new Uint8Array(0)) {
    const pedidos: string[] = [];
    const pedir: PedirAPonte = async (metodo, rota) => {
      const r = rota.split('?')[0] as string;
      pedidos.push(`${metodo} ${r}`);
      if (r === 'docs/fronteira') return { ok: true, docs: fronteira, mais: false, pedaco: 1 << 20, envelopes_por_pedido: 200, bytes_por_pedido: 4 << 20 };
      if (r === 'docs/mudancas') return { ok: true, envelopes: [], cursor: 0, mais: false, bases: [] };
      if (r === 'docs/presenca') return { ok: true, presenca: [] };
      if (r === 'docs/base') return { ok: true, b: paraBase64url(lixo) };
      if (r === 'docs/enviar') return { ok: true, resultados: [] };
      return { ok: false, erro: 'rota' };
    };
    return { pedir, pedidos, ponte: new TransportePonte({ pedir, eu: AP.anaPC.endereco, temConta: () => true, sozinho: 60_000 }) };
  }
  const fonteFixa = (r: Resumo, docs = Object.keys(r.docs)): Fonte => ({ documentos: async () => docs, resumo: async () => r, faltaNoOutro: async () => [], fazerBase: async () => null });

  /** Um caminho que só anota por qual espaço saiu cada envelope. */
  class Espiao implements Transporte {
    readonly id = 'espiao';
    readonly limite = SEM_LIMITE;
    readonly saidas: Array<{ espaco: string; doc: string }> = [];
    capacidade() {
      return ligado;
    }
    aoMudar() {
      return () => undefined;
    }
    aoReceber(_f: (c: Chegada) => void) {
      return () => undefined;
    }
    async abrir() {}
    async enviar(espaco: string, envelopes: readonly Uint8Array[]) {
      for (const b of envelopes) this.saidas.push({ espaco, doc: lerEnvelope(b)?.doc ?? '?' });
    }
    presenca() {}
    async fechar() {}
  }

  it('A3: o seq 4294967295 no servidor e a troca em menos de 100 ms (por intervalos, nunca número por número)', async () => {
    const meu: Resumo = { v: 1, docs: { d: doc({ fronteira: [{ aparelho: A, seq: 3, id: '' }], ultimos: [{ aparelho: A, seq: 3 }] }) } };
    // um envelope sozinho com o seq enorme; e um aparelho sem a lista
    const fronteira = [{ doc: 'd', aparelhos: [{ aparelho: A, ate: 3, n: 3 }, { aparelho: X, ate: MAX, n: 1, seqs: [MAX] }, { aparelho: B, ate: MAX, n: 2 }], bases: [] }];
    const { ponte, pedidos } = servidorDeMentira(fronteira);
    const inicio = performance.now();
    const servidor = resumoDoServidor({ docs: fronteira as never, pedaco: 1, envelopes_por_pedido: 1, bytes_por_pedido: 1 });
    const d = servidor.docs['d'] as ResumoDoDoc;
    expect(intervalosDe(d, X)).toEqual([[MAX, MAX]]);
    expect(d.lacunas).toEqual([
      { aparelho: B, de: 1, ate: MAX },
      { aparelho: X, de: 1, ate: MAX - 1 },
    ]);
    expect(faltaAqui(meu.docs['d'], d)).toBe(true);
    const j = juntarResumos(meu, servidor);
    expect(temNoResumo(j.docs['d'], X, MAX)).toBe(true);
    expect(temNoResumo(j.docs['d'], X, MAX - 1)).toBe(false);
    expect(lerResumo(JSON.parse(JSON.stringify(j)))).toEqual(j);
    expect(faltaAqui(j.docs['d'], d)).toBe(false);
    // a troca de verdade pelo caminho "ponte"
    await ponte.abrir('espaco-dos-testes', fonteFixa(meu));
    await ponte.fechar();
    expect(performance.now() - inicio).toBeLessThan(100);
    expect(pedidos).toContain('GET docs/fronteira');
  });

  it('A3: os tetos — ninguém diz ter mais de 2²⁴ de um aparelho; o servidor que mente perde o aparelho, não a troca', () => {
    const muito = doc({ fronteira: [{ aparelho: A, seq: NUMEROS_POR_APARELHO + 1, id: '' }], ultimos: [{ aparelho: A, seq: NUMEROS_POR_APARELHO + 1 }] });
    expect(lerResumo({ v: 1, docs: { d: muito } })).toBeNull();
    // o último enorme com o buraco antes custa 1 número: passa
    const um = doc({ lacunas: [{ aparelho: A, de: 1, ate: MAX - 1 }], ultimos: [{ aparelho: A, seq: MAX }] });
    expect(lerResumo({ v: 1, docs: { d: um } })).toEqual({ v: 1, docs: { d: um } });
    // o servidor que diz ter de 1 a 2³² − 1: aquele aparelho fica de fora (este manda tudo dele de novo)
    const r = resumoDoServidor({ docs: [{ doc: 'd', aparelhos: [{ aparelho: A, ate: MAX, n: MAX }, { aparelho: B, ate: 2, n: 2 }, { aparelho: 'x', ate: 1, n: 1 }], bases: [] }] as never, pedaco: 1, envelopes_por_pedido: 1, bytes_por_pedido: 1 });
    expect(r.docs['d']).toEqual(doc({ fronteira: [{ aparelho: B, seq: 2, id: '' }], ultimos: [{ aparelho: B, seq: 2 }] }));
  });

  it('M2: o envelope de um documento de outro espaço é ignorado; um documento nunca fica em dois espaços', async () => {
    const cel = aparelho(AP.anaCel);
    const pc = aparelho(AP.anaPC);
    const x = novoId();
    const y = novoId();
    await cel.escrever(x, 'X é do S2.');
    await cel.escrever(y, 'Y é novo.');
    const levar = (espaco: string, docs: string[]) => montarPacote({ app: 'notas', identidade: AP.anaCel, certificado: CERT.anaCel, armazem: cel.armazem, espacos: [{ espaco, docs }], gravadoPor: 't@0' });
    const espiao = new Espiao();
    pc.sinc = new Sincronizador({ armazem: pc.armazem, abrir: (id) => pc.abrir(id), transportes: [espiao] });
    await pc.sinc.abrirEspaco('espaco-s1', async () => []);
    // o app diz que X é do S2 (o índice dele), mesmo antes de ter X
    await pc.sinc.abrirEspaco('espaco-s2', async () => [x]);
    // X chegando pelo S1 nem é aberto
    expect(await pc.sinc.trazer(await levar('espaco-s1', [x]))).toMatchObject({ ok: true, aceitos: 0, repetidos: 0, recusados: 0 });
    expect(Object.keys((await pc.sinc.fonte.resumo('espaco-s1')).docs)).toEqual([]);
    expect(await pc.sinc.trazer(await levar('espaco-s2', [x]))).toMatchObject({ ok: true, aceitos: 1 });
    expect(await pc.texto(x)).toBe('X é do S2.');
    // Y, que nenhuma lista tem, fica do espaço do primeiro envelope aceito; pelo outro, não entra mais
    expect(await pc.sinc.trazer(await levar('espaco-s1', [y]))).toMatchObject({ ok: true, aceitos: 1 });
    await cel.escrever(y, ' Mais.');
    expect(await pc.sinc.trazer(await levar('espaco-s2', [y]))).toMatchObject({ ok: true, aceitos: 0, recusados: 0 });
    expect(await pc.texto(y)).toBe('Y é novo.');
    // o que o PC escreve sai só pelo espaço de cada documento
    espiao.saidas.length = 0;
    await pc.escrever(x, ' Do PC.');
    await pc.escrever(y, ' Do PC.');
    await vi.waitFor(() => expect(espiao.saidas.length).toBeGreaterThanOrEqual(2));
    for (const s of espiao.saidas) expect(s.espaco).toBe(s.doc === x ? 'espaco-s2' : 'espaco-s1');
    expect(Object.keys((await pc.sinc.fonte.resumo('espaco-s2')).docs)).toEqual([x]);
    expect(await pc.sinc.fonte.fazerBase('espaco-s1', x)).toBeNull();
  });

  it('X13-7: o documento que fecha no instante em que o texto chega não derruba a leva; o texto entra na próxima', async () => {
    const cel = aparelho(AP.anaCel);
    const pc = aparelho(AP.anaPC);
    const x = novoId();
    const y = novoId();
    await cel.escrever(x, 'Este fechou.');
    await cel.escrever(y, 'Este está aberto.');
    const pacote = await montarPacote({ app: 'notas', identidade: AP.anaCel, certificado: CERT.anaCel, armazem: cel.armazem, espacos: [{ espaco: ESPACO, docs: [x, y] }], gravadoPor: 't@0' });
    await pc.ligar([]);
    await (await pc.abrir(x)).fechar();
    expect(await pc.sinc.trazer(pacote)).toMatchObject({ ok: true, aceitos: 1 });
    expect(await pc.texto(y)).toBe('Este está aberto.');
    pc.abertos.delete(x);
    expect(await pc.sinc.trazer(pacote)).toMatchObject({ ok: true, aceitos: 1, repetidos: 1 });
    expect(await pc.texto(x)).toBe('Este fechou.');
  });

  it('M5: o par recusa quem não é membro (nada vai, nada se ouve) e fica calado sem saber quem é', async () => {
    const pc = aparelho(AP.anaPC);
    const bi = aparelho(AP.bia);
    const nota = novoId();
    await pc.escrever(nota, 'Só da Ana.');
    const fio = fioEntre('anaPC', 'bia');
    const doPc: Uint8Array[] = [];
    const mandar = fio.a.mandar.bind(fio.a);
    fio.a.mandar = (b) => (doPc.push(b), mandar(b));
    await pc.ligar([new TransportePar({ nome: 'a', canal: fio.a, ehMembro: soAPessoa(ana.endereco) })]);
    // a Bia diz que todo mundo é membro, pede tudo ("tenho") e manda o que escreve
    await bi.ligar([new TransportePar({ nome: 'b', canal: fio.b, ehMembro: () => true })]);
    await bi.escrever(nota, 'Da Bia.');
    await new Promise((r) => setTimeout(r, 50));
    expect(doPc).toHaveLength(0);
    expect(await bi.texto(nota)).toBe('Da Bia.');
    expect(await pc.texto(nota)).toBe('Só da Ana.');

    // dois aparelhos da Ana, mas o fio não diz quem está do outro lado: ninguém fala
    const cego = ligacaoNaMemoria();
    const cel = aparelho(AP.anaCel);
    const pc2 = aparelho(AP.anaPC, { armazem: pc.armazem });
    await pc2.ligar([new TransportePar({ nome: 'cego', canal: cego.a, ehMembro: soAPessoa(ana.endereco) })]);
    await cel.ligar([new TransportePar({ nome: 'cego', canal: cego.b, ehMembro: soAPessoa(ana.endereco) })]);
    await new Promise((r) => setTimeout(r, 50));
    expect(cego.estatistica.mensagens).toBe(0);
    expect(await cel.texto(nota)).toBe('');
  });

  it('M5: um "tenho" do outro lado por espaço a cada 30 s; o que chega antes espera (só o último)', async () => {
    vi.useFakeTimers();
    const pc = aparelho(AP.anaPC);
    const nota = novoId();
    await pc.escrever(nota, 'texto');
    const fio = fioEntre('anaPC', 'anaCel');
    await pc.ligar([new TransportePar({ nome: 'a', canal: fio.a, ehMembro: soAPessoa(ana.endereco) })]);
    const chegou: string[] = [];
    fio.b.aoChegar((b) => chegou.push(lerMensagem(b)?.tipo ?? '?'));
    const vazio = mensagemTenho(ESPACO, { v: 1, docs: {} });
    for (let i = 0; i < 5; i++) fio.b.mandar(vazio);
    await vi.advanceTimersByTimeAsync(1000);
    const envelopes = () => chegou.filter((t) => t === 'envelopes').length;
    expect(envelopes()).toBe(1);
    await vi.advanceTimersByTimeAsync(30_000);
    expect(envelopes()).toBe(2);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(envelopes()).toBe(2);
  });

  it('M5: na banda estreita o "tenho" grande vai em pedaços que cabem, e juntos são o resumo', () => {
    const docs: Record<string, ResumoDoDoc> = {};
    for (let i = 0; i < 200; i++) {
      const ap = hexAoAcaso();
      docs[`doc-${i}`] = doc({ fronteira: [{ aparelho: ap, seq: i + 1, id: '' }], lacunas: [{ aparelho: ap, de: i + 3, ate: i + 4 }], ultimos: [{ aparelho: ap, seq: i + 9 }] });
    }
    const r: Resumo = { v: 1, docs };
    expect(mensagemTenho('esp', r).length).toBeGreaterThan(BANDA_ESTREITA.maxEnvelope);
    const ms = mensagensTenho('esp', r, BANDA_ESTREITA.maxEnvelope);
    expect(ms.length).toBeGreaterThan(1);
    expect(ms.length).toBeLessThanOrEqual(PEDACOS_DO_TENHO);
    const juntos: Record<string, ResumoDoDoc> = {};
    ms.forEach((m, i) => {
      expect(m.length).toBeLessThanOrEqual(BANDA_ESTREITA.maxEnvelope);
      const l = lerMensagem(m);
      expect(l).toMatchObject({ tipo: 'tenho-pedaco', espaco: 'esp', i, total: ms.length });
      if (l?.tipo === 'tenho-pedaco') Object.assign(juntos, l.resumo.docs);
    });
    expect(juntos).toEqual(docs);
    // o que cabe vai inteiro, como antes
    expect(mensagensTenho('esp', { v: 1, docs: {} }, BANDA_ESTREITA.maxEnvelope).map((m) => lerMensagem(m)?.tipo)).toEqual(['tenho']);
    // o pedaço que não fecha (i >= total, total 0, sem corpo)
    for (const ruim of [
      [1, 4, 1, 101, 3, 2, 0],
      [1, 4, 1, 101, 0, 0, 0],
      [1, 4, 1, 101, 0],
    ])
      expect(lerMensagem(new Uint8Array(ruim))).toBeNull();
  });

  it('M5: no rádio, com o "tenho" em pedaços, quem já tem tudo não recebe nada de novo', async () => {
    vi.useFakeTimers();
    const pc = aparelho(AP.anaPC);
    const cel = aparelho(AP.anaCel);
    const ids = Array.from({ length: 100 }, () => novoId());
    for (const id of ids) await pc.escrever(id, 'x');
    const fio = fioEntre('anaPC', 'anaCel', { bitsPorSegundo: 1200, atraso: 5000 });
    fio.cortar();
    const mandadas: Uint8Array[] = [];
    for (const lado of [fio.a, fio.b]) {
      const mandar = lado.mandar.bind(lado);
      lado.mandar = (b) => (mandadas.push(b), mandar(b));
    }
    await pc.ligar([new TransportePar({ nome: 'radio', canal: fio.a, limite: BANDA_ESTREITA, ehMembro: soAPessoa(ana.endereco) })]);
    await cel.ligar([new TransportePar({ nome: 'radio', canal: fio.b, limite: BANDA_ESTREITA, ehMembro: soAPessoa(ana.endereco) })]);
    // o celular já tem tudo (veio pelo pendrive enquanto o rádio estava desligado)
    expect(await cel.sinc.trazer(await montarPacote({ app: 'notas', identidade: AP.anaPC, certificado: CERT.anaPC, armazem: pc.armazem, espacos: [{ espaco: ESPACO, docs: ids }], gravadoPor: 't@0' }))).toMatchObject({ aceitos: 100 });
    fio.religar();
    await vi.advanceTimersByTimeAsync(180_000);
    const tipos = mandadas.map((m) => lerMensagem(m)?.tipo);
    expect(tipos).toContain('tenho-pedaco');
    expect(tipos).not.toContain('tenho');
    expect(tipos).not.toContain('envelopes');
    for (const m of mandadas) expect(m.length).toBeLessThanOrEqual(BANDA_ESTREITA.maxEnvelope);
  });

  it('B1: a base recusada não desce de novo ao reconectar; ao reabrir o espaço (X9), #basesVistas limpa', async () => {
    const lixo = crypto.getRandomValues(new Uint8Array(300));
    const fronteira = [
      {
        doc: 'd',
        aparelhos: [{ aparelho: B, ate: 9, n: 9 }],
        bases: [
          // o SHA-256 bate, mas não é um envelope: o Documento recusaria
          { id: idDoEnvelope(lixo), aparelho: B, seq: 9, tamanho: 300, partes: 1 },
          // o servidor devolve outra coisa no lugar desta
          { id: idDoEnvelope(new Uint8Array(5)), aparelho: X, seq: 4, tamanho: 300, partes: 1 },
          // partes demais: nem é pedida
          { id: idDoEnvelope(new Uint8Array(6)), aparelho: 'e'.repeat(32), seq: 4, tamanho: 1, partes: 65 },
        ],
      },
    ];
    let conectado = true;
    const { pedir, pedidos } = servidorDeMentira(fronteira, lixo);
    const ponte = new TransportePonte({ pedir, eu: AP.anaPC.endereco, temConta: () => true, online: () => conectado, sozinho: 60_000 });
    const chegadas: Chegada[] = [];
    ponte.aoReceber((c) => chegadas.push(c));
    const meu: Resumo = { v: 1, docs: { d: doc({ fronteira: [{ aparelho: A, seq: 1, id: '' }], ultimos: [{ aparelho: A, seq: 1 }] }) } };
    const bases = () => pedidos.filter((p) => p === 'GET docs/base').length;
    await ponte.abrir('espaco-dos-testes', fonteFixa(meu));
    expect(bases()).toBe(2);
    expect(chegadas.map((c) => c.envelopes.map((e) => idDoEnvelope(e)))).toEqual([[idDoEnvelope(lixo)]]);
    // ao cair e voltar a conexão, a troca roda de novo sem rebaixar as bases recusadas
    conectado = false;
    ponte.acordar();
    await vi.waitFor(() => expect(ponte.capacidade()).toEqual({ disponivel: false, porque: 'sem-internet' }));
    conectado = true;
    ponte.acordar();
    await vi.waitFor(() => expect(pedidos.filter((p) => p === 'GET docs/fronteira').length).toBe(2));
    expect(bases()).toBe(2);
    // ao reabrir o mesmo espaço (chave/escopo novo na X9), #basesVistas é limpa e a base pode descer novamente
    await ponte.abrir('espaco-dos-testes', fonteFixa(meu));
    expect(pedidos.filter((p) => p === 'GET docs/fronteira').length).toBe(3);
    expect(bases()).toBe(4);
    await ponte.fechar();
  });

  it('B7-4: o documento conhecido que ainda está vazio aqui é pedido de novo (o envelope chegou cedo e foi recusado); o desconhecido, não', async () => {
    const base = (n: number) => ({ id: idDoEnvelope(new Uint8Array([n])), aparelho: B, seq: 2, tamanho: 1, partes: 1 });
    const fronteira = ['conversa', 'de-outro'].map((d, i) => ({ doc: d, aparelhos: [{ aparelho: B, ate: 2, n: 2 }], bases: [base(i)] }));
    const { pedir } = servidorDeMentira(fronteira);
    const abrir = async (conhecidos: string[]) => {
      const rotas: URLSearchParams[] = [];
      const espiar: PedirAPonte = (metodo, rota, corpo) => {
        if (/^docs\/(base|mudancas)/.test(rota)) rotas.push(new URLSearchParams(rota.split('?')[1]));
        return pedir(metodo, rota, corpo);
      };
      const cursor = new Map<string, string>();
      const ponte = new TransportePonte({
        pedir: espiar,
        eu: AP.anaPC.endereco,
        temConta: () => true,
        sozinho: 60_000,
        // o cursor já passou pelo envelope recusado
        lembranca: { ler: (c) => cursor.get(c) ?? '17', gravar: (c, v) => void cursor.set(c, v) },
      });
      await ponte.abrir('espaco-dos-testes', fonteFixa({ v: 1, docs: {} }, conhecidos));
      await ponte.fechar();
      return { bases: rotas.filter((r) => r.has('id')).map((r) => r.get('doc')), desde: rotas.find((r) => r.has('desde'))?.get('desde') };
    };
    expect(await abrir(['conversa'])).toEqual({ bases: ['conversa'], desde: '0' });
    expect(await abrir([])).toEqual({ bases: [], desde: '17' });
  });

  it('B7-4: subiuTudo: a base que o servidor trocou por outra do mesmo aparelho não fica faltando para sempre', () => {
    // o servidor tem 1, 3, 4 e 5 do A: a base 2 saiu quando a base 4 chegou
    const nuvem = { v: 1 as const, docs: { d: doc({ fronteira: [{ aparelho: A, seq: 1, id: '' }], lacunas: [{ aparelho: A, de: 2, ate: 2 }], ultimos: [{ aparelho: A, seq: 5 }] }) } };
    const aqui = (seq: number): Resumo => ({ v: 1, docs: { d: doc({ fronteira: [{ aparelho: A, seq, id: '' }], ultimos: [{ aparelho: A, seq }] }) } });
    expect(subiuTudo(aqui(5), { ...nuvem, bases: { d: [{ aparelho: A, seq: 4 }] } }, ['d'])).toBe(true);
    // o que veio depois da base, a base de outro aparelho e a falta de base não cobrem nada
    expect(subiuTudo(aqui(6), { ...nuvem, bases: { d: [{ aparelho: A, seq: 4 }] } }, ['d'])).toBe(false);
    expect(subiuTudo(aqui(5), { ...nuvem, bases: { d: [{ aparelho: B, seq: 4 }] } }, ['d'])).toBe(false);
    expect(subiuTudo(aqui(5), nuvem, ['d'])).toBe(false);
    expect(subiuTudo(aqui(1), { v: 1, docs: {} }, ['d'])).toBe(false);
    expect(subiuTudo({ v: 1, docs: {} }, nuvem, ['d'])).toBe(true);
  });

  it('X4c-3 (A4): a base de um aparelho da própria pessoa desce primeiro', async () => {
    const base = (n: number, aparelho: string) => ({ id: idDoEnvelope(new Uint8Array([n])), aparelho, seq: 9, tamanho: 1, partes: 1 });
    const fronteira = [{ doc: 'd', aparelhos: [{ aparelho: B, ate: 9, n: 9 }, { aparelho: X, ate: 9, n: 9 }], bases: [base(1, B), base(2, X)] }];
    const ordem: string[] = [];
    const { pedir } = servidorDeMentira(fronteira);
    const espiar: PedirAPonte = (metodo, rota, corpo) => {
      if (rota.startsWith('docs/base')) ordem.push(new URLSearchParams(rota.split('?')[1]).get('id') ?? '');
      return pedir(metodo, rota, corpo);
    };
    const ponte = new TransportePonte({ pedir: espiar, eu: AP.anaPC.endereco, temConta: () => true, sozinho: 60_000, daPessoa: (a) => a === X });
    const meu: Resumo = { v: 1, docs: { d: doc({ fronteira: [{ aparelho: A, seq: 1, id: '' }], ultimos: [{ aparelho: A, seq: 1 }] }) } };
    await ponte.abrir('espaco-dos-testes', fonteFixa(meu));
    await ponte.fechar();
    expect(ordem).toEqual([base(2, X).id, base(1, B).id]);
  });

  it('X4c-3 (M7, M4): a bifurcação e o certificado em conflito viram avisos no estado, depois de cada leva', async () => {
    const nota = novoId();
    // o mesmo celular (as mesmas chaves) em dois armazéns: duas histórias diferentes no mesmo lugar da cadeia
    const cel1 = aparelho(AP.anaCel);
    const cel2 = aparelho(AP.anaCel);
    await cel1.escrever(nota, 'Uma história.');
    await cel2.escrever(nota, 'Outra história.');
    const pc = aparelho(AP.anaPC);
    await pc.ligar([], { conflitos: () => pc.porteiro.conflitos() });
    const vistos: AvisoDaRede[][] = [];
    pc.sinc.aoMudar((e) => vistos.push([...e.avisos]));
    expect(pc.sinc.estado().avisos).toEqual([]);
    const levar = (de: Aparelho, certificados: CertificadoDeAparelho[] = []) =>
      montarPacote({ app: 'notas', identidade: AP.anaCel, certificado: CERT.anaCel, certificados, armazem: de.armazem, espacos: [{ espaco: ESPACO, docs: [nota] }], gravadoPor: 't@0' });
    expect(await pc.sinc.trazer(await levar(cel1))).toMatchObject({ ok: true, aceitos: 1 });
    expect(pc.sinc.estado().avisos).toEqual([]);
    // a segunda história, com um certificado da Bia dizendo que o celular da Ana é dela
    const daBia = apresentarAparelho(bia, AP.anaCel, 'Celular da Bia');
    expect(await pc.sinc.trazer(await levar(cel2, [daBia]))).toMatchObject({ ok: true, aceitos: 0, recusados: 1 });
    expect(await pc.texto(nota)).toBe('Uma história.');
    const avisos = pc.sinc.estado().avisos;
    expect(avisos).toContainEqual(expect.objectContaining({ tipo: 'bifurcacao', aparelho: AP.anaCel.endereco, docs: [nota] }));
    expect(avisos).toContainEqual({ tipo: 'certificado', aparelho: AP.anaCel.endereco, docs: [], pessoa: ana.endereco, outra: bia.endereco, quando: 0 });
    expect(vistos.at(-1)).toEqual(avisos);
    // olhar de novo sem nada novo não avisa a tela
    const antes = vistos.length;
    await pc.sinc.olharAvisos();
    expect(vistos.length).toBe(antes);
  });

  it('B5: o pacote com arquivos demais ou grande demais é recusado antes de abrir tudo', () => {
    const codigo = (f: () => unknown) => {
      try {
        f();
        return null;
      } catch (e) {
        return e instanceof ErroArquivo ? e.codigo : 'outro';
      }
    };
    const z = gravarEkfr({ app: 'nucleo', tipo: 'pacote', formato: '1.0.0', gravadoPor: 't@0' }, { a: new Uint8Array(100), b: new Uint8Array(100) });
    expect(codigo(() => lerEkfr(z, { total: 150 }))).toBe('grande');
    expect(codigo(() => lerEkfr(z, { arquivos: 3 }))).toBe('grande');
    expect(codigo(() => lerEkfr(z, { total: 10_000, arquivos: 4 }))).toBeNull();
    // um pacote que diz ter 3 arquivos de 200 MiB (cada um abaixo dos 256 MiB por arquivo; juntos, acima dos 512 MiB do
    // pacote): o tamanho dito no diretório central do ZIP basta para recusar, sem descomprimir nada
    const p = gravarEkfr({ app: 'nucleo', tipo: 'pacote', formato: '1.0.0', gravadoPor: 't@0' }, { 'membros/1': new Uint8Array(10), 'membros/2': new Uint8Array(10), 'membros/3': new Uint8Array(10) });
    const v = new DataView(p.buffer, p.byteOffset, p.length);
    let mexidos = 0;
    for (let i = 0; i + 46 < p.length; i++) {
      if (v.getUint32(i, true) !== 0x02014b50) continue;
      const nome = new TextDecoder().decode(p.subarray(i + 46, i + 46 + v.getUint16(i + 28, true)));
      if (nome.startsWith('membros/')) (v.setUint32(i + 24, 200 * 1024 * 1024, true), mexidos++);
    }
    expect(mexidos).toBe(3);
    expect(3 * 200 * 1024 * 1024).toBeGreaterThan(PACOTE_MAXIMO);
    expect(lerPacote(p)).toEqual({ ok: false, erro: 'grande' });
    expect(ARQUIVOS_NO_PACOTE).toBe(100_000);
  });
});

// --- RA-1/M3: a mudança grande de quem não faz base ----------------------------------------------------------------------

describe('AP-7: a base depois da revogação é do Sincronizador', () => {
  const basesDe = async (a: Aparelho, doc: string) => (await a.armazem.registros(doc)).filter((r) => r.tipo === 'base' && r.aparelho === a.identidade.endereco).length;
  /** O PC da Ana com `n` notas que o celular escreveu; depois o celular é revogado. As notas ficam fechadas. */
  const comRevogado = async (n: number) => {
    const cel = aparelho(AP.anaCel);
    const pc = aparelho(AP.anaPC);
    const ids: string[] = [];
    for (let i = 0; i < n; i++) {
      const id = novoId();
      ids.push(id);
      await cel.escrever(id, 'do celular');
      await (await pc.abrir(id)).receber((await cel.armazem.registros(id)).map((r) => r.bytes));
    }
    for (const d of pc.abertos.values()) await d.fechar();
    pc.abertos.clear();
    expect(pc.porteiro.revogar(revogarAparelho(ana, AP.anaCel.endereco))).toBe(true);
    return { pc, ids };
  };

  it('os abertos: ao abrir o espaço, ao vigiar depois dele e só quando o porteiro do espaço vale; sem a opção, nenhuma', async () => {
    const { pc, ids } = await comRevogado(3);
    const [a, b, c] = ids as [string, string, string];
    await pc.abrir(a);
    await pc.ligar([]);
    expect(await pc.sinc.porteiroMudou()).toBe(0);
    await pc.sinc.fechar();

    let vale = false;
    await pc.ligar([], { bases: { porteiro: () => (vale ? pc.porteiro : null) } });
    expect(await pc.sinc.conferirRevogacoes()).toBe(0);
    vale = true;
    expect(await pc.sinc.conferirRevogacoes()).toBe(1);
    expect(await pc.sinc.conferirRevogacoes()).toBe(0);
    expect([await basesDe(pc, a), await basesDe(pc, b)]).toEqual([1, 0]);
    // o que abre depois é conferido ao ser vigiado; o que fica fechado, não
    await pc.abrir(b);
    await vi.waitFor(async () => expect(await basesDe(pc, b)).toBe(1));
    expect(await basesDe(pc, c)).toBe(0);
    await pc.sinc.fechar();

    // e sozinho, ao abrir o espaço
    await pc.abrir(c);
    await pc.ligar([], { bases: { porteiro: () => pc.porteiro } });
    await vi.waitFor(async () => expect(await basesDe(pc, c)).toBe(1));
  });

  it('todos: abre só os que precisam, pula o que acabou e, sem a nuvem em dia, não faz nenhuma', async () => {
    const { pc, ids } = await comRevogado(2);
    const [a, b] = ids as [string, string];
    const limpo = novoId();
    await pc.escrever(limpo, 'só do PC');
    await pc.abertos.get(limpo)?.fechar();
    pc.abertos.clear();
    const perguntas: string[] = [];
    await pc.ligar([], { bases: { quais: 'todos', porteiro: () => pc.porteiro, espera: 30, nuvem: async (e) => (perguntas.push(e.nome), null) } });
    expect(await pc.sinc.conferirRevogacoes()).toBe(0);
    expect(new Set(perguntas)).toEqual(new Set([ESPACO]));
    expect(pc.abertos.has(limpo)).toBe(false);
    await pc.sinc.fechar();

    const ciclo = { doc: 'x', reservado: null, documentosDoCiclo: () => [b], conferir: async () => undefined, acabou: (d: string) => d === b };
    await pc.ligar([], { ciclo: () => ciclo as unknown as CicloNaRede, bases: { quais: 'todos', porteiro: () => pc.porteiro } });
    await pc.sinc.conferirRevogacoes();
    expect([await basesDe(pc, a), await basesDe(pc, b), await basesDe(pc, limpo)]).toEqual([1, 0, 0]);
  });

  it('a cadeia longa, com `maxSemBase`; e o app que fechou não faz mais base', async () => {
    const pc = aparelho(AP.anaPC);
    const id = novoId();
    for (let i = 0; i < 6; i++) await pc.escrever(id, String(i));
    await pc.ligar([], { bases: { porteiro: () => pc.porteiro, maxSemBase: 6 } });
    expect(await pc.sinc.conferirRevogacoes()).toBe(0);
    await pc.sinc.fechar();
    await pc.ligar([], { bases: { porteiro: () => pc.porteiro, maxSemBase: 5, parar: () => true } });
    expect(await pc.sinc.conferirRevogacoes()).toBe(0);
    await pc.sinc.fechar();
    await pc.ligar([], { bases: { porteiro: () => pc.porteiro, maxSemBase: 5 } });
    await pc.sinc.conferirRevogacoes();
    expect(await basesDe(pc, id)).toBe(1);
  });
});

describe('RA-1/M3: a mudança grande do escritor sobe ela mesma, em pedaços (ponte 0.23.0)', () => {
  const PEDACO = 4096;
  /** Um texto que não se comprime (o envelope comprime antes de cifrar). */
  const textoAleatorio = (n: number) => {
    let x = 12345;
    return Array.from({ length: n }, () => ((x = (Math.imul(x, 1664525) + 1013904223) >>> 0), String.fromCharCode(0x4e00 + ((x >>> 16) % 20000)))).join('');
  };
  type Corpo = { tipo?: string; id: string; parte: number; partes: number; b: string; envelopes?: string[] };
  /** Os envelopes que um aparelho fez num documento, na ordem da cadeia dele. */
  const daCadeia = async (a: Aparelho, doc: string) => (await a.armazem.registros(doc)).filter((r) => r.aparelho === a.identidade.endereco).sort((x, y) => x.seq - y.seq).map((r) => r.bytes);

  /**
   * Uma nuvem de mentira com o pedaço pequeno. A de agora junta os pedaços de `docs/base` e confere o envelope inteiro (o
   * id e o tipo pedido); a `antiga` (antes da 0.23.0) só deixa quem faz base usar `docs/base`: o escritor leva `sem-permissao`.
   */
  function nuvem(o: { antiga?: boolean } = {}) {
    const pedidos: Array<{ rota: string; corpo: Partial<Corpo> }> = [];
    const guardados = new Map<string, Uint8Array>();
    const chegando = new Map<string, Uint8Array[]>();
    const enviados: string[] = [];
    const pedir: PedirAPonte = async (metodo, rota, corpo) => {
      const r = rota.split('?')[0] as string;
      pedidos.push({ rota: `${metodo} ${r}`, corpo: (corpo ?? {}) as Partial<Corpo> });
      if (r === 'docs/fronteira') return { ok: true, docs: [], mais: false, pedaco: PEDACO, envelopes_por_pedido: 200, bytes_por_pedido: 4 << 20 };
      if (r === 'docs/mudancas') return { ok: true, envelopes: [], cursor: 0, mais: false, bases: [] };
      if (r === 'docs/presenca') return { ok: true, presenca: [] };
      if (r === 'docs/enviar') {
        const ids = ((corpo as Corpo).envelopes ?? []).map((b) => idDoEnvelope(doBase64url(b) as Uint8Array));
        enviados.push(...ids);
        return { ok: true, resultados: ids.map((id) => ({ r: 'aceito', id, seq: 1 })) };
      }
      if (r === 'docs/base' && metodo === 'POST') {
        if (o.antiga) return { ok: false, erro: 'sem-permissao' };
        const c = corpo as Corpo;
        const lista = chegando.get(c.id) ?? new Array<Uint8Array>(c.partes);
        lista[c.parte] = doBase64url(c.b) as Uint8Array;
        chegando.set(c.id, lista);
        if (lista.filter(Boolean).length < c.partes) return { ok: true, completa: false };
        const inteiro = new Uint8Array(lista.reduce((n, p) => n + p.length, 0));
        lista.reduce((i, p) => (inteiro.set(p, i), i + p.length), 0);
        if (idDoEnvelope(inteiro) !== c.id || lerEnvelope(inteiro)?.tipo !== (c.tipo ?? 'base')) return { ok: true, completa: true, r: 'recusado', motivo: 'tipo' };
        guardados.set(c.id, inteiro);
        return { ok: true, completa: true, r: 'aceito', id: c.id, seq: 2 };
      }
      return { ok: false, erro: 'rota' };
    };
    const tentativas = () => pedidos.filter((p) => p.rota === 'POST docs/base');
    return { pedir, pedidos, guardados, enviados, tentativas };
  }

  it('o escritor manda a própria atualização em pedaços, com tipo "atualizacao" (nenhuma base); as pequenas seguem por docs/enviar', async () => {
    const n = nuvem();
    // a Bia é escritora (o porteiro do `Aparelho`): não faz base (R2e A4)
    const bi = aparelho(AP.bia);
    const nota = novoId();
    await bi.escrever(nota, 'Começo. ');
    const ponte = new TransportePonte({ pedir: n.pedir, eu: AP.bia.endereco, temConta: () => true, sozinho: 60_000 });
    await bi.ligar([ponte]);
    await bi.escrever(nota, textoAleatorio(5000));
    await bi.escrever(nota, ' Fim.');
    const [p1, grande, p2] = (await daCadeia(bi, nota)) as [Uint8Array, Uint8Array, Uint8Array];
    expect(grande.length).toBeGreaterThan(PEDACO);
    const id = idDoEnvelope(grande);
    await vi.waitFor(() => expect(n.guardados.get(id)).toEqual(grande));
    await vi.waitFor(() => expect(n.enviados).toEqual(expect.arrayContaining([idDoEnvelope(p1), idDoEnvelope(p2)])));
    expect(n.enviados).not.toContain(id);
    expect(n.tentativas()).toHaveLength(Math.ceil(grande.length / PEDACO));
    expect(n.tentativas().every((p) => p.corpo.tipo === 'atualizacao' && p.corpo.id === id)).toBe(true);
    expect(ponte.progresso().naoSubiram).toBe(0);
  });

  it('no servidor de antes (sem-permissao) vira o aviso sem derrubar o caminho; não sobe a cada troca; sobe de novo ao reabrir; fechado, sai da conta', async () => {
    const n = nuvem({ antiga: true });
    let conectado = true;
    const avisos: number[] = [];
    const ponte = new TransportePonte({ pedir: n.pedir, eu: AP.bia.endereco, temConta: () => true, online: () => conectado, sozinho: 60_000, aoProgredir: (p) => avisos.push(p.naoSubiram) });
    const bi = aparelho(AP.bia);
    const nota = novoId();
    await bi.escrever(nota, 'Começo. ');
    await bi.ligar([ponte]);
    await bi.escrever(nota, textoAleatorio(5000));
    await vi.waitFor(() => expect(ponte.progresso().naoSubiram).toBe(1));
    expect(ponte.capacidade()).toEqual({ disponivel: true, porque: 'ligado' });
    expect(n.tentativas()).toHaveLength(1);
    // a pequena que vem depois continua subindo
    await bi.escrever(nota, ' Fim.');
    const fim = idDoEnvelope((await daCadeia(bi, nota))[2] as Uint8Array);
    await vi.waitFor(() => expect(n.enviados).toContain(fim));
    // a troca seguinte (a internet caiu e voltou) não manda a grande de novo
    const trocas = () => n.pedidos.filter((p) => p.rota === 'GET docs/fronteira').length;
    conectado = false;
    ponte.acordar();
    await vi.waitFor(() => expect(ponte.capacidade()).toEqual({ disponivel: false, porque: 'sem-internet' }));
    conectado = true;
    ponte.acordar();
    await vi.waitFor(() => expect([trocas(), ponte.capacidade().disponivel]).toEqual([2, true]));
    expect(n.tentativas()).toHaveLength(1);
    expect(ponte.progresso().naoSubiram).toBe(1);
    // reaberto o espaço (o papel ou o servidor podem ter mudado), ela tenta de novo
    avisos.length = 0;
    await ponte.abrir(ESPACO, bi.sinc.fonte);
    expect(n.tentativas()).toHaveLength(2);
    expect(avisos[0]).toBe(0);
    expect(ponte.progresso().naoSubiram).toBe(1);
    // a ponte fechada (a história fechada) tira a recusa dela da conta
    await ponte.fechar();
    expect(ponte.progresso().naoSubiram).toBe(0);
    expect(avisos.at(-1)).toBe(0);
  });

  it('a atualização grande que docs/mudancas lista sem "b" desce em pedaços, no lugar dela, e o texto chega inteiro', async () => {
    const bi = aparelho(AP.bia);
    const nota = novoId();
    const grandeTexto = textoAleatorio(5000);
    await bi.escrever(nota, 'Antes. ');
    await bi.escrever(nota, grandeTexto);
    await bi.escrever(nota, ' Depois.');
    const [p1, g, p2] = (await daCadeia(bi, nota)) as [Uint8Array, Uint8Array, Uint8Array];
    const id = idDoEnvelope(g);
    const partes = Math.ceil(g.length / PEDACO);
    expect(partes).toBeGreaterThan(1);
    const pedir: PedirAPonte = async (_metodo, rota) => {
      const [r, q] = rota.split('?') as [string, string | undefined];
      const p = new URLSearchParams(q);
      if (r === 'docs/fronteira') return { ok: true, docs: [], mais: false, pedaco: PEDACO, envelopes_por_pedido: 200, bytes_por_pedido: 4 << 20 };
      if (r === 'docs/mudancas' && p.get('desde') === '0')
        return { ok: true, envelopes: [{ seq: 1, b: paraBase64url(p1) }, { seq: 2, doc: nota, id, aparelho: AP.bia.endereco, aseq: 2, tamanho: g.length, partes }, { seq: 3, b: paraBase64url(p2) }], cursor: 3, mais: false, bases: [] };
      if (r === 'docs/mudancas') return { ok: true, envelopes: [], cursor: 3, mais: false, bases: [] };
      if (r === 'docs/base' && p.get('id') === id) {
        const parte = Number(p.get('parte'));
        return { ok: true, b: paraBase64url(g.subarray(parte * PEDACO, (parte + 1) * PEDACO)) };
      }
      if (r === 'docs/presenca') return { ok: true, presenca: [] };
      if (r === 'docs/enviar') return { ok: true, resultados: [] };
      return { ok: false, erro: 'rota' };
    };
    const ponte = new TransportePonte({ pedir, eu: AP.anaPC.endereco, temConta: () => true, sozinho: 60_000 });
    const ordem: string[] = [];
    ponte.aoReceber((c) => c.envelopes.forEach((b) => ordem.push(idDoEnvelope(b))));
    const pc = aparelho(AP.anaPC);
    await pc.ligar([ponte]);
    await vi.waitFor(async () => expect(await pc.texto(nota)).toBe(`Antes. ${grandeTexto} Depois.`));
    expect(ordem).toEqual([idDoEnvelope(p1), id, idDoEnvelope(p2)]);
  });
});
describe('a base feita sem a nuvem sobe na troca seguinte (X13-4)', () => {
  type Listada = { doc: string; aparelhos: unknown[]; bases: Array<{ id: string; aparelho: string; seq: number; tamanho: number; partes: number }> };
  /** Uma nuvem que guarda as bases (uma por aparelho, como a de verdade) e as lista na fronteira; `recusa` = o que ela responde a uma base. */
  function nuvem(recusa?: Record<string, unknown>) {
    const subiram: string[] = [];
    const docs = new Map<string, Listada>();
    let trocas = 0;
    const pedir: PedirAPonte = async (_metodo, rota, corpo) => {
      const r = rota.split('?')[0] as string;
      if (r === 'docs/fronteira') return trocas++, { ok: true, docs: [...docs.values()], mais: false, pedaco: 1 << 20, envelopes_por_pedido: 200, bytes_por_pedido: 4 << 20 };
      if (r === 'docs/mudancas') return { ok: true, envelopes: [], cursor: 0, mais: false, bases: [] };
      if (r === 'docs/presenca') return { ok: true, presenca: [] };
      if (r === 'docs/enviar') return { ok: true, resultados: (corpo as { envelopes: string[] }).envelopes.map((b) => ({ r: 'aceito', id: idDoEnvelope(doBase64url(b) as Uint8Array), seq: 1 })) };
      if (r !== 'docs/base') return { ok: false, erro: 'rota' };
      const env = lerEnvelope(doBase64url((corpo as { b: string }).b) as Uint8Array);
      if (!env) return { ok: false, erro: 'dados' };
      subiram.push(env.id);
      if (recusa) return recusa as Awaited<ReturnType<PedirAPonte>>;
      docs.set(env.doc, { doc: env.doc, aparelhos: [], bases: [{ id: env.id, aparelho: env.aparelho, seq: env.seq, tamanho: 1, partes: 1 }] });
      return { ok: true, completa: true, r: 'aceito', id: env.id, seq: 1 };
    };
    return { pedir, subiram, trocas: () => trocas };
  }
  /** Um PC com uma nota e duas bases feitas antes de o espaço se ligar; `caiu` faz a internet cair e voltar. */
  async function comBases(n: ReturnType<typeof nuvem>) {
    const pc = aparelho(AP.anaPC);
    const nota = novoId();
    await pc.escrever(nota, 'um');
    const antes = (await (await pc.abrir(nota)).fazerBase()).id;
    await pc.escrever(nota, ' dois');
    const nova = (await (await pc.abrir(nota)).fazerBase()).id;
    let conectado = true;
    const novaPonte = () => new TransportePonte({ pedir: n.pedir, eu: AP.anaPC.endereco, temConta: () => true, online: () => conectado, sozinho: 60_000 });
    const ponte = novaPonte();
    await pc.ligar([ponte]);
    const caiu = async () => {
      const t = n.trocas();
      conectado = false;
      ponte.acordar();
      await vi.waitFor(() => expect(ponte.capacidade().disponivel).toBe(false));
      conectado = true;
      ponte.acordar();
      await vi.waitFor(() => expect([n.trocas(), ponte.capacidade().disponivel]).toEqual([t + 1, true]));
    };
    return { pc, nota, antes, nova, ponte, novaPonte, caiu };
  }

  it('só a mais nova, uma vez; a que a nuvem já lista não sobe de novo, nem ao abrir outra vez', async () => {
    const n = nuvem();
    const { pc, nova, caiu, novaPonte } = await comBases(n);
    await vi.waitFor(() => expect(n.subiram).toEqual([nova]));
    await caiu();
    await pc.sinc.fechar();
    await pc.ligar([novaPonte()]);
    await vi.waitFor(() => expect(n.trocas()).toBe(3));
    await umRespiro();
    expect(n.subiram).toEqual([nova]);
  });

  it.each([
    ['o motivo', { ok: true, completa: true, r: 'recusado', motivo: 'tipo' }],
    ['o erro', { ok: false, erro: 'sem-permissao' }],
  ])('a recusada (%s) não derruba o caminho nem volta a cada troca', async (_nome, resposta) => {
    const n = nuvem(resposta);
    const { nova, caiu, ponte } = await comBases(n);
    await vi.waitFor(() => expect(n.subiram).toEqual([nova]));
    await caiu();
    await umRespiro();
    expect(n.subiram).toEqual([nova]);
    expect(ponte.capacidade()).toEqual({ disponivel: true, porque: 'ligado' });
    expect(ponte.progresso().naoSubiram).toBe(0);
  });

  it.each([
    ['não sobe se a nuvem já tem o que ela cobre', true],
    ['sobe, uma vez, se só ela traz o que falta lá (X13-8)', false],
  ])('a base que outro aparelho fez %s', async (_nome, tem) => {
    const n = nuvem();
    const cel = aparelho(AP.anaCel);
    const nota = novoId();
    await cel.escrever(nota, 'do celular');
    const base = await (await cel.abrir(nota)).fazerBase();
    const pedir: PedirAPonte = async (metodo, rota, corpo) => {
      const r = await n.pedir(metodo, rota, corpo);
      const la = { doc: nota, aparelhos: [{ aparelho: AP.anaCel.endereco, ate: base.seq - 1, n: base.seq - 1 }], bases: [] };
      return tem && rota.startsWith('docs/fronteira') ? { ...r, docs: [la] } : r;
    };
    const pc = aparelho(AP.anaPC);
    const d = await pc.abrir(nota);
    await d.receber((await cel.armazem.registros(nota)).map((r) => r.bytes));
    expect(await pc.texto(nota)).toBe('do celular');
    await pc.ligar([new TransportePonte({ pedir, eu: AP.anaPC.endereco, temConta: () => true, sozinho: 60_000 })]);
    await umRespiro();
    expect(n.trocas()).toBe(1);
    expect(n.subiram).toEqual(tem ? [] : [base.id]);
  });

  it('a mudança grande que a base já cobre não faz outra base; num espaço que acaba de nascer, a base vai no pedaço que o servidor diz', async () => {
    const PEDACO = 4096;
    const pc = aparelho(AP.anaPC);
    const nota = novoId();
    await pc.escrever(nota, 'um ');
    const grande = Array.from(crypto.getRandomValues(new Uint8Array(9000)), (x) => String.fromCharCode(0x4e00 + x * 37)).join('');
    await pc.escrever(nota, grande);
    const base = await (await pc.abrir(nota)).fazerBase();
    expect(base.bytes.length).toBeGreaterThan(PEDACO);
    const [pequena, , ...mais] = (await pc.armazem.registros(nota)).filter((r) => r.tipo !== 'base').map((r) => idDoEnvelope(r.bytes));
    expect(mais).toEqual([]);
    const enviados: string[] = [];
    const pedacos: Array<{ id: string; tamanho: number }> = [];
    const pedir: PedirAPonte = async (_metodo, rota, corpo) => {
      const r = rota.split('?')[0] as string;
      if (r === 'docs/fronteira') return enviados.length === 0 ? { ok: false, erro: 'espaco' } : { ok: true, docs: [], mais: false, pedaco: PEDACO, envelopes_por_pedido: 200, bytes_por_pedido: 4 << 20 };
      if (r === 'docs/mudancas') return { ok: true, envelopes: [], cursor: 0, mais: false, bases: [] };
      if (r === 'docs/presenca') return { ok: true, presenca: [] };
      if (r === 'docs/enviar') {
        const ids = (corpo as { envelopes: string[] }).envelopes.map((b) => idDoEnvelope(doBase64url(b) as Uint8Array));
        enviados.push(...ids);
        return { ok: true, resultados: ids.map((id) => ({ r: 'aceito', id, seq: 1 })) };
      }
      if (r !== 'docs/base') return { ok: false, erro: 'rota' };
      const c = corpo as { id: string; parte: number; partes: number; b: string };
      const tamanho = (doBase64url(c.b) as Uint8Array).length;
      if (tamanho > PEDACO) return { ok: false, erro: 'dados' };
      pedacos.push({ id: c.id, tamanho });
      return c.parte === c.partes - 1 ? { ok: true, completa: true, r: 'aceito', id: c.id, seq: 2 } : { ok: true, completa: false };
    };
    const opcoes = { pedir, eu: AP.anaPC.endereco, temConta: () => true, sozinho: 60_000 };
    await pc.ligar([new TransportePonte(opcoes)]);
    const partes = Math.ceil(base.bytes.length / PEDACO);
    await vi.waitFor(() => expect(pedacos).toHaveLength(partes));
    await umRespiro();
    expect(enviados).toContain(pequena);
    expect(new Set(pedacos.map((p) => p.id))).toEqual(new Set([base.id]));
    expect(pedacos).toHaveLength(partes);

    // num espaço que já existia, o mesmo: uma base só
    pedacos.length = 0;
    await pc.sinc.fechar();
    await pc.ligar([new TransportePonte(opcoes)]);
    await vi.waitFor(() => expect(pedacos).toHaveLength(partes));
    await umRespiro();
    expect(new Set(pedacos.map((p) => p.id))).toEqual(new Set([base.id]));
    expect((await pc.armazem.registros(nota)).filter((r) => r.tipo === 'base')).toHaveLength(1);
  });
});

// --- o que veio de um aparelho que este ainda não conhece (X13-5) -----------------------------------------------------------

describe('a internet que cai e volta entre duas voltas do caminho (X13-7)', () => {
  it('o que se escreveu nesse meio sobe na volta seguinte', async () => {
    const subiram: string[] = [];
    let trocas = 0;
    const pedir: PedirAPonte = async (_metodo, rota, corpo) => {
      const r = rota.split('?')[0] as string;
      if (r === 'docs/fronteira') return trocas++, { ok: true, docs: [], mais: false, pedaco: 1 << 20, envelopes_por_pedido: 200, bytes_por_pedido: 4 << 20 };
      if (r === 'docs/mudancas') return { ok: true, envelopes: [], cursor: 0, mais: false, bases: [] };
      if (r !== 'docs/enviar') return { ok: true, presenca: [] };
      const ids = (corpo as { envelopes: string[] }).envelopes.map((b) => idDoEnvelope(doBase64url(b) as Uint8Array));
      subiram.push(...ids);
      return { ok: true, resultados: ids.map((id) => ({ r: 'aceito', id, seq: 1 })) };
    };
    const pc = aparelho(AP.anaPC);
    const nota = novoId();
    await pc.escrever(nota, 'com internet');
    let conectado = true;
    const ponte = new TransportePonte({ pedir, eu: AP.anaPC.endereco, temConta: () => true, online: () => conectado, sozinho: 60_000 });
    await pc.ligar([ponte]);
    await vi.waitFor(() => expect(subiram).toHaveLength(1));
    // nenhuma volta roda enquanto a internet está fora
    conectado = false;
    await pc.escrever(nota, ', sem internet');
    await umRespiro();
    conectado = true;
    expect(subiram).toHaveLength(1);
    ponte.acordar();
    await vi.waitFor(() => expect(subiram).toHaveLength(2));
    expect(trocas).toBe(2);
    // e o que já subiu não faz a troca de novo
    ponte.acordar();
    await umRespiro();
    expect([trocas, subiram.length]).toEqual([2, 2]);
  });
});

describe('a poda (X13-7): a base da própria cadeia e o pedido ao servidor', () => {
  /** Uma nuvem que guarda os envelopes e poda; `poda: false` = o servidor de antes; `recusas` = o que ela responde antes de aceitar a poda. */
  function nuvem(o: { poda?: boolean; recusas?: string[] } = {}) {
    const guardados = new Map<string, NonNullable<ReturnType<typeof lerEnvelope>>>();
    const podou = new Map<string, number>();
    const pedidos: Array<{ doc: string; base: string; sai: [number, number][] }> = [];
    let trocas = 0;
    const guardar = (b64: string) => {
      const e = lerEnvelope(doBase64url(b64) as Uint8Array);
      if (!e) throw new Error('envelope');
      const repetido = guardados.has(e.id);
      guardados.set(e.id, e);
      return { r: repetido ? 'repetido' : 'aceito', id: e.id, seq: guardados.size };
    };
    const fronteira = () =>
      [...new Set([...guardados.values()].map((e) => e.doc))].map((doc) => {
        const eu = AP.anaPC.endereco;
        const p = podou.get(doc) ?? 0;
        const seqs = [...guardados.values()].filter((e) => e.doc === doc && e.tipo !== 'base').map((e) => e.seq).filter((s) => s > p).sort((a, b) => a - b);
        const base = [...guardados.values()].filter((e) => e.doc === doc && e.tipo === 'base').at(-1);
        return {
          doc,
          aparelhos: [{ aparelho: eu, ate: Math.max(p, ...seqs), n: p + seqs.length, ...(p ? { podou: p } : {}), seqs }],
          bases: base ? [{ id: base.id, aparelho: eu, seq: base.seq, tamanho: base.bytes.length, partes: 1 }] : [],
        };
      });
    const pedir: PedirAPonte = async (_metodo, rota, corpo) => {
      const r = rota.split('?')[0] as string;
      if (r === 'docs/fronteira') return trocas++, { ok: true, docs: fronteira(), mais: false, ...(o.poda === false ? {} : { poda: 1 }), pedaco: 1 << 20, envelopes_por_pedido: 200, bytes_por_pedido: 4 << 20 };
      if (r === 'docs/mudancas') return { ok: true, envelopes: [], cursor: 0, mais: false, bases: [] };
      if (r === 'docs/presenca') return { ok: true, presenca: [] };
      if (r === 'docs/enviar') return { ok: true, resultados: (corpo as { envelopes: string[] }).envelopes.map(guardar) };
      if (r === 'docs/base') return { ok: true, completa: true, ...guardar((corpo as { b: string }).b) };
      if (r !== 'docs/podar') return { ok: false, erro: 'rota' };
      const p = corpo as (typeof pedidos)[number];
      pedidos.push(p);
      const recusa = o.recusas?.shift();
      if (recusa) return { ok: false, erro: recusa };
      const base = guardados.get(p.base);
      if (!base) return { ok: false, erro: 'base' };
      for (const [id, e] of guardados) if (e.doc === p.doc && p.sai.some(([de, ate]) => e.seq >= de && e.seq <= ate)) guardados.delete(id);
      podou.set(p.doc, base.seq - 1);
      return { ok: true, podou: base.seq - 1 };
    };
    return { pedir, pedidos, guardados, trocas: () => trocas };
  }
  const ponteDe = (n: ReturnType<typeof nuvem>, online = () => true) => new TransportePonte({ pedir: n.pedir, eu: AP.anaPC.endereco, temConta: () => true, online, sozinho: 60_000 });
  async function escreverVezes(pc: Aparelho, nota: string, vezes: number) {
    for (let i = 0; i < vezes; i++) await pc.escrever(nota, `${i} `);
  }

  it('a cada tantas mudanças faz a base, sobe e só então pede a poda; o que saiu não sobe de novo', async () => {
    const n = nuvem();
    const pc = aparelho(AP.anaPC);
    const nota = novoId();
    await pc.escrever(nota, 'começo ');
    const ponte = ponteDe(n);
    await pc.ligar([ponte], { mudancasPorBase: 5 });
    await vi.waitFor(() => expect(n.guardados.size).toBe(1));
    expect(ponte.sabePodar()).toBe(true);
    await escreverVezes(pc, nota, 5);
    await vi.waitFor(() => expect([...n.guardados.values()].some((e) => e.tipo === 'base')).toBe(true));
    // o pedido sai na volta seguinte do caminho
    ponte.acordar();
    await vi.waitFor(() => expect(n.pedidos).toHaveLength(1));
    const base = n.guardados.get(n.pedidos[0]?.base as string);
    expect(base?.tipo).toBe('base');
    expect(n.pedidos[0]?.sai).toEqual([[1, (base?.seq as number) - 1]]);
    await vi.waitFor(() => expect([...n.guardados.values()].every((e) => e.seq >= (base?.seq as number))).toBe(true));
    // aberto outra vez: a fronteira diz o que foi podado, e nada daquilo volta nem é podado de novo
    await pc.sinc.fechar();
    const antes = [...n.guardados.keys()];
    await pc.ligar([ponteDe(n)], { mudancasPorBase: 5 });
    await vi.waitFor(() => expect(n.trocas()).toBe(2));
    await umRespiro();
    expect([...n.guardados.keys()]).toEqual(antes);
    expect(n.pedidos).toHaveLength(1);
  });

  it('o servidor de antes não recebe a base da própria cadeia nem o pedido', async () => {
    const n = nuvem({ poda: false });
    const pc = aparelho(AP.anaPC);
    const nota = novoId();
    await pc.escrever(nota, 'começo ');
    const ponte = ponteDe(n);
    await pc.ligar([ponte], { mudancasPorBase: 3 });
    await vi.waitFor(() => expect(n.guardados.size).toBe(1));
    await escreverVezes(pc, nota, 8);
    await vi.waitFor(() => expect(n.guardados.size).toBe(9));
    await umRespiro();
    expect(ponte.sabePodar()).toBe(false);
    expect([...n.guardados.values()].some((e) => e.tipo === 'base')).toBe(false);
    expect(n.pedidos).toEqual([]);
  });

  it('a poda recusada não derruba o caminho e é pedida de novo na troca seguinte', async () => {
    const n = nuvem({ recusas: ['falta'] });
    const pc = aparelho(AP.anaPC);
    const nota = novoId();
    await escreverVezes(pc, nota, 3);
    await (await pc.abrir(nota)).fazerBase();
    let conectado = true;
    const ponte = ponteDe(n, () => conectado);
    await pc.ligar([ponte]);
    await vi.waitFor(() => expect(n.pedidos).toHaveLength(1));
    expect(ponte.capacidade()).toEqual({ disponivel: true, porque: 'ligado' });
    expect(n.guardados.size).toBe(4);
    conectado = false;
    ponte.acordar();
    await vi.waitFor(() => expect(ponte.capacidade().disponivel).toBe(false));
    conectado = true;
    ponte.acordar();
    await vi.waitFor(() => expect(n.pedidos).toHaveLength(2));
    await vi.waitFor(() => expect(n.guardados.size).toBe(1));
  });
});

describe('o texto que chega antes do certificado de quem o escreveu (X13-5)', () => {
  /** Um caminho que entrega o que o teste mandar; pedir de novo entrega tudo outra vez, como a nuvem. */
  class Nuvem implements Transporte {
    readonly id = 'nuvem';
    readonly limite = SEM_LIMITE;
    readonly tudo: Uint8Array[] = [];
    pedidosDeNovo = 0;
    #ouvinte: ((c: Chegada) => void) | null = null;
    capacidade() {
      return { disponivel: true, porque: 'ligado' } as const;
    }
    aoMudar() {
      return () => undefined;
    }
    aoReceber(f: (c: Chegada) => void) {
      this.#ouvinte = f;
      return () => undefined;
    }
    async abrir() {}
    async enviar() {}
    presenca() {}
    async fechar() {}
    chegou(...envelopes: Uint8Array[]) {
      this.tudo.push(...envelopes);
      this.#ouvinte?.({ de: this.id, espaco: ESPACO, envelopes });
    }
    trocarDeNovo() {
      this.pedidosDeNovo++;
      this.#ouvinte?.({ de: this.id, espaco: ESPACO, envelopes: this.tudo });
    }
  }

  /** O PC da Ana com uma nota aberta, sem saber do celular dela, e o que o celular escreveu. */
  async function mundo() {
    const cel = new Aparelho(AP.anaCel);
    const nota = novoId();
    await cel.escrever(nota, 'Do celular novo.');
    const doCelular = async () => (await cel.armazem.registros(nota)).map((x) => x.bytes);
    const pc = new Aparelho(AP.anaPC, { conhece: ['anaPC'] });
    await pc.abrir(nota);
    const nuvem = new Nuvem();
    await pc.ligar([nuvem], { bases: { porteiro: () => pc.porteiro } });
    return { cel, pc, nota, nuvem, doCelular };
  }
  const texto = async (a: Aparelho, id: string) => (await a.abrir(id)).y.getText('t').toString();

  it('é pedido de novo quando o aparelho é apresentado, uma vez só', async () => {
    vi.useFakeTimers();
    const { pc, nota, nuvem, doCelular, cel } = await mundo();
    nuvem.chegou(...(await doCelular()));
    await vi.advanceTimersByTimeAsync(3000);
    expect([await texto(pc, nota), nuvem.pedidosDeNovo]).toEqual(['', 0]);
    pc.porteiro.apresentar(CERT.anaCel);
    await vi.advanceTimersByTimeAsync(5000);
    expect([await texto(pc, nota), nuvem.pedidosDeNovo]).toEqual(['Do celular novo.', 1]);
    // dali em diante o que ele escreve entra direto
    await cel.escrever(nota, ' Mais.');
    nuvem.chegou((await doCelular()).at(-1)!);
    await vi.advanceTimersByTimeAsync(60_000);
    expect([await texto(pc, nota), nuvem.pedidosDeNovo]).toEqual(['Do celular novo. Mais.', 1]);
    await pc.sinc.fechar();
  });

  it('de quem ninguém apresenta, a espera acaba; o próximo texto dele a recomeça; fechar larga o relógio', async () => {
    vi.useFakeTimers();
    const { pc, nota, nuvem, doCelular, cel } = await mundo();
    const perguntas = vi.spyOn(pc.porteiro, 'aparelho');
    nuvem.chegou(...(await doCelular()));
    await vi.advanceTimersByTimeAsync(120_000);
    const ate = perguntas.mock.calls.length;
    await vi.advanceTimersByTimeAsync(600_000);
    expect([perguntas.mock.calls.length, nuvem.pedidosDeNovo]).toEqual([ate, 0]);
    pc.porteiro.apresentar(CERT.anaCel);
    await cel.escrever(nota, ' Mais.');
    // agora ele é conhecido, mas falta o começo: a troca de sempre é que o pede
    nuvem.chegou(...(await doCelular()));
    await vi.advanceTimersByTimeAsync(1000);
    expect(await texto(pc, nota)).toBe('Do celular novo. Mais.');

    const outro = await mundo();
    outro.nuvem.chegou(...(await outro.doCelular()));
    await vi.advanceTimersByTimeAsync(100);
    await outro.pc.sinc.fechar();
    outro.pc.porteiro.apresentar(CERT.anaCel);
    await vi.advanceTimersByTimeAsync(120_000);
    expect(outro.nuvem.pedidosDeNovo).toBe(0);
    await pc.sinc.fechar();
  });

  it('a presença de um aparelho desconhecido não pede nada', async () => {
    vi.useFakeTimers();
    const { pc, nota, nuvem, cel } = await mundo();
    const saiu: Uint8Array[] = [];
    (await cel.abrir(nota)).aoSair((e) => void saiu.push(e.bytes));
    (await cel.abrir(nota)).presenca.definir({ pos: 1 });
    await vi.advanceTimersByTimeAsync(1000);
    const presencas = saiu.filter((b) => lerEnvelope(b)?.tipo === 'presenca');
    expect(presencas.length).toBeGreaterThan(0);
    nuvem.chegou(...presencas);
    pc.porteiro.apresentar(CERT.anaCel);
    await vi.advanceTimersByTimeAsync(120_000);
    expect(nuvem.pedidosDeNovo).toBe(0);
    await pc.sinc.fechar();
  });
});
