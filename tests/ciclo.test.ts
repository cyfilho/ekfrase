// SPDX-License-Identifier: MPL-2.0

/**
 * O CICLO DE VIDA DE UM DOCUMENTO (AP-1; `docs/ARQUITETURA.md` §6.8, `docs/protocolo/ciclo/`):
 * - os casos de `ciclo/casos.json`, que também valem para outras implementações (`npm run conformidade`): a decisão pelas
 *   funções puras e os envelopes 5, 6 e 7 em bytes;
 * - aparelhos na memória, sem rede: um apaga, um escreveu sem internet, um só lê. Nada some, e só o que escreveu pergunta;
 * - o espaço inteiro, a troca, a lixeira, as 48 h, as quedas no meio e as duas abas;
 * - pela rede (o pacote, o par e uma ponte de mentira): a recusa não conta como enviada, e a volta manda tudo de novo.
 *
 * Com `EKFRASE_GERAR_CASOS=1` os casos em bytes são escritos de novo (só quando o formato mudar de propósito: é contrato).
 */
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  apresentarAparelho,
  assinar,
  chaveDeDocumento,
  Chaveiro,
  chaveiroDaPessoa,
  cifrarComChave,
  doBase64url,
  identidadeDaSemente,
  indiceDaPessoa,
  novaChaveDeDocumento,
  novaPessoa,
  novoAparelho,
  paraBase64url,
  revogarAparelho,
  type ChaveDeDocumento,
  type Identidade,
} from '../packages/identidade/src/index.ts';
import {
  abrirConteudo,
  aparelhoSumido,
  ArmazemMemoria,
  canalDoNavegador,
  CicloDoEspaco,
  conferirEnvelope,
  copiarDocumento,
  decidirFim,
  docDoEspaco,
  Documento,
  ehDocDoEspaco,
  ehDoCiclo,
  espacoDoDocDoEspaco,
  estadoDoFim,
  HORAS_NA_LIXEIRA,
  IndiceDoCiclo,
  lapidePodeSair,
  lerCiclo,
  lerConteudoDaVolta,
  lerConteudoDoCiente,
  lerConteudoDoFim,
  lerEnvelope,
  Memoria,
  montarConteudoDaVolta,
  montarConteudoDoCiente,
  montarConteudoDoFim,
  montarEnvelope,
  orfaos,
  PAPEIS_QUE_COMENTAM,
  piorDecisao,
  podeNoCiclo,
  PorteiroSimples,
  preencherChaveiroDoCiclo,
  provaDe,
  TIPO_DO_INDICE_DO_CICLO,
  Y,
  type Armazem,
  type CanalDeAbas,
  type ClaroDoCiclo,
  type Envelope,
  type GanchosDoCiclo,
  type Papel,
  type Pergunta,
  type Porteiro,
  type Recebido,
  type RetratoComProva,
  type TipoDoCiclo,
} from '../packages/sincronia/src/index.ts';
import {
  ligacaoNaMemoria,
  resumoDoArmazem,
  Sincronizador,
  soAPessoa,
  TransporteAparelho,
  TransportePacote,
  TransportePar,
  TransportePonte,
  faltaAqui,
  montarPacote,
  type PedirAPonte,
  type Recusa,
} from '../packages/transporte/src/index.ts';

// --- 1. os casos da especificação ------------------------------------------------------------------------------------

interface Caso {
  readonly nome: string;
  readonly entra: Record<string, unknown>;
  readonly sai: Record<string, unknown>;
}
interface CasoEmBytes {
  readonly nome: string;
  readonly envelope: string;
  readonly id: string;
  readonly tipo: TipoDoCiclo;
  readonly doc: string;
  readonly seq: number;
  readonly anterior: string;
  readonly claro: Record<string, unknown>;
  readonly conteudo: Record<string, unknown>;
}
interface CasosEmBytes {
  readonly nota: string;
  readonly aparelho: { readonly semente: string; readonly endereco: string };
  readonly chaves: ReadonlyArray<{ readonly doc: string; readonly epoca: number; readonly chave: string }>;
  readonly casos: readonly CasoEmBytes[];
  readonly recusados: ReadonlyArray<{ readonly nome: string; readonly envelope: string; readonly erro: 'formato' | 'assinatura' | 'conteudo' }>;
  /** A chave do reservado num espaço de lista `v: 1` (§3.1). */
  readonly chaveDoReservado: { readonly de: { readonly doc: string; readonly epoca: number; readonly chave: string }; readonly doc: string; readonly chave: string };
}

// cada teste monta vários aparelhos com chaves de verdade: com o computador cheio, os 5 s de sempre estouram sem nada errado
vi.setConfig({ testTimeout: 30_000 });

const ARQUIVO = fileURLToPath(new URL('../docs/protocolo/ciclo/casos.json', import.meta.url));
const hex = (h: string) => Uint8Array.from(h.match(/../g) ?? [], (x) => parseInt(x, 16));
const emHex = (b: Uint8Array) => Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
const u = (n: number, tamanho: number) => Uint8Array.from({ length: tamanho }, (_, i) => Math.floor(n / 256 ** (tamanho - 1 - i)) % 256);
const juntos = (...p: Uint8Array[]) => {
  const saida = new Uint8Array(p.reduce((n, x) => n + x.length, 0));
  p.reduce((i, x) => (saida.set(x, i), i + x.length), 0);
  return saida;
};

/** Monta um envelope do ciclo com a parte em claro que se quiser (também a errada), cifrado e assinado de verdade. */
function forjar(o: { identidade: Identidade; chave: ChaveDeDocumento; tipo: number; seq: number; anterior?: string; claro: Uint8Array; conteudo: Uint8Array }): Uint8Array {
  const doc = new TextEncoder().encode(o.chave.doc);
  const cabecalho = juntos(new Uint8Array([1, o.tipo, doc.length]), doc, u(o.chave.epoca, 4), hex(o.identidade.endereco), u(o.seq, 4), o.anterior ? (doBase64url(o.anterior) as Uint8Array) : new Uint8Array(32));
  const cifrado = cifrarComChave(o.chave, juntos(new Uint8Array([0]), u(o.conteudo.length, 4), o.conteudo), cabecalho);
  const assinado = juntos(cabecalho, u(o.claro.length + cifrado.length, 4), o.claro, cifrado);
  return juntos(assinado, assinar(o.identidade, 'envelope-doc', assinado));
}
const retratoEmBytes = (...linhas: Array<[string, number]>) => juntos(u(linhas.length, 2), ...linhas.map(([a, s]) => juntos(hex(a), u(s, 4), hex(PROVA))));
/** Uma prova qualquer, para os casos em que ninguém a confere. */
const PROVA = '0123456789abcdef';
const visto = (seq: number, prova = PROVA) => ({ seq, prova });

function gerarBytes(): CasosEmBytes {
  const semente = Array.from({ length: 32 }, (_, i) => (i * 7 + 3) % 256);
  const ap = identidadeDaSemente(Uint8Array.from(semente));
  const outro = 'b'.repeat(32);
  const doc = '019b0000-0000-7000-8000-00000000c1c0';
  const sucessor = '019b0000-0000-7000-8000-00000000c1c1';
  const reservado = docDoEspaco('historia-dos-casos');
  const chave = chaveDeDocumento(doc, 0, Uint8Array.from({ length: 32 }, (_, i) => i + 1));
  const chaveR = chaveDeDocumento(reservado, 0, Uint8Array.from({ length: 32 }, (_, i) => 200 - i));
  const quando = 1_798_000_000_000;
  const anterior = paraBase64url(Uint8Array.from({ length: 32 }, (_, i) => 32 - i));
  const montar = (c: ChaveDeDocumento, tipo: TipoDoCiclo, seq: number, ant: string, claro: ClaroDoCiclo, conteudo: Uint8Array) =>
    montarEnvelope({ tipo, doc: c.doc, epoca: c.epoca, aparelho: ap.endereco, seq, anterior: ant, chave: c, identidade: ap, conteudo, claro });
  const fim = { motivo: 'apagado', sucessor: null, quando, nome: 'Capítulo 3: a ponte' } as const;
  const e1 = montar(chave, 'fim', 4, anterior, { tipo: 'fim', retrato: { [ap.endereco]: visto(3, provaDe(anterior)), [outro]: visto(7) }, documentos: null }, montarConteudoDoFim(fim, doc));
  const e2 = montar(chave, 'volta', 5, e1.id, { tipo: 'volta', fim: e1.id }, montarConteudoDaVolta(quando + 60_000));
  const trocado = { motivo: 'trocado', sucessor, quando: quando + 120_000, nome: 'Nota' } as const;
  const e3 = montar(chave, 'fim', 6, e2.id, { tipo: 'fim', retrato: { [ap.endereco]: visto(5, provaDe(e2.id)) }, documentos: null }, montarConteudoDoFim(trocado, doc));
  const e4 = montar(chave, 'ciente', 7, e3.id, { tipo: 'ciente', fim: e3.id }, montarConteudoDoCiente('resgatou'));
  const documentos = new Map<string, RetratoComProva>([
    [doc, { [ap.endereco]: visto(7, provaDe(e4.id)), [outro]: visto(7) }],
    [sucessor, { [outro]: visto(1) }],
  ]);
  const doEspaco = { motivo: 'apagado', sucessor: null, quando, nome: 'A história' } as const;
  const e5 = montar(chaveR, 'fim', 1, '', { tipo: 'fim', retrato: null, documentos }, montarConteudoDoFim(doEspaco, reservado));
  const e6 = montar(chave, 'fim', 1, '', { tipo: 'fim', retrato: {}, documentos: null }, montarConteudoDoFim({ ...fim, nome: '' }, doc));
  const caso = (nome: string, e: Envelope, claro: Record<string, unknown>, conteudo: Record<string, unknown>): CasoEmBytes => ({
    nome,
    envelope: paraBase64url(e.bytes),
    id: e.id,
    tipo: e.tipo as TipoDoCiclo,
    doc: e.doc,
    seq: e.seq,
    anterior: e.anterior,
    claro,
    conteudo,
  });
  const ruim = (nome: string, erro: 'formato' | 'conteudo', f: Partial<Parameters<typeof forjar>[0]>) => ({
    nome,
    erro,
    envelope: paraBase64url(forjar({ identidade: ap, chave, tipo: 5, seq: 4, anterior, claro: retratoEmBytes([ap.endereco, 3]), conteudo: montarConteudoDoFim(fim, doc), ...f })),
  });
  const mexido = e1.bytes.slice();
  // o último byte do primeiro seq do retrato: a parte em claro é coberta pela assinatura
  const noRetrato = 3 + doc.length + 4 + 16 + 4 + 32 + 4 + 2 + 19;
  mexido[noRetrato] = 2;
  const docEmBytes = (id: string) => juntos(new Uint8Array([id.length]), new TextEncoder().encode(id), retratoEmBytes([outro, 1]));
  const umDoc = docEmBytes(doc);
  const deMapa = (chaveDoMilho: Uint8Array) => ({ chave: chaveR, claro: chaveDoMilho, seq: 1, anterior: '', conteudo: montarConteudoDoFim(doEspaco, reservado) });
  const chaveDoUnico = chaveDeDocumento(doc, 2, Uint8Array.from({ length: 32 }, (_, i) => 7 * i + 5));
  const c = new Chaveiro(reservado);
  const de = new Chaveiro(doc);
  de.guardar(chaveDoUnico);
  preencherChaveiroDoCiclo(c, de);
  return {
    nota: 'Os envelopes 5 (fim), 6 (volta) e 7 (ciente) montados e assinados (§2). O nonce é sorteado: os bytes mudam a cada geração, o que se lê deles não.',
    aparelho: { semente: emHex(Uint8Array.from(semente)), endereco: ap.endereco },
    chaves: [chave, chaveR].map((k) => ({ doc: k.doc, epoca: k.epoca, chave: emHex(k.chave) })),
    casos: [
      caso('o fim de um documento apagado, com o retrato de dois aparelhos', e1, { retrato: { [ap.endereco]: visto(3, provaDe(anterior)), [outro]: visto(7) } }, fim),
      caso('a volta que o desfaz', e2, { fim: e1.id }, { quando: quando + 60_000 }),
      caso('o fim de um documento trocado, com o sucessor', e3, { retrato: { [ap.endereco]: visto(5, provaDe(e2.id)) } }, trocado),
      caso('o ciente de quem resgatou o que era só dele', e4, { fim: e3.id }, { resposta: 'resgatou' }),
      caso('o fim de um espaço inteiro, com um retrato por documento', e5, { documentos: Object.fromEntries(documentos) }, doEspaco),
      caso('o fim de um documento em que ninguém escreveu: retrato e nome vazios', e6, { retrato: {} }, { ...fim, nome: '' }),
    ],
    recusados: [
      ruim('o retrato repete um aparelho', 'formato', { claro: retratoEmBytes([outro, 1], [outro, 2]) }),
      ruim('o retrato fora de ordem', 'formato', { claro: retratoEmBytes([outro, 1], ['a'.repeat(32), 2]) }),
      ruim('o retrato com seq 0', 'formato', { claro: retratoEmBytes([outro, 0]) }),
      ruim('o retrato de 65 aparelhos', 'formato', { claro: retratoEmBytes(...Array.from({ length: 65 }, (_, i): [string, number] => [i.toString(16).padStart(32, '0'), 1])) }),
      ruim('o retrato diz do próprio autor o seq do fim', 'formato', { claro: retratoEmBytes([ap.endereco, 4]) }),
      ruim('o retrato promete mais linhas do que traz', 'formato', { claro: u(9, 2) }),
      ruim('a volta sem dizer que fim', 'formato', { tipo: 6, claro: new Uint8Array(32), conteudo: montarConteudoDaVolta(quando) }),
      ruim('o fim de um espaço repete um documento', 'formato', deMapa(juntos(u(2, 2), umDoc, umDoc))),
      ruim('o fim de um espaço com os documentos fora de ordem', 'formato', deMapa(juntos(u(2, 2), docEmBytes(sucessor), umDoc))),
      ruim('o fim de um espaço com mais de 5000 documentos', 'formato', deMapa(u(5001, 2))),
      ruim('uma atualização no documento reservado do espaço', 'formato', { chave: chaveR, tipo: 1, seq: 1, anterior: '', claro: new Uint8Array(0), conteudo: new Uint8Array([0]) }),
      { nome: 'o retrato mexido no caminho', erro: 'assinatura' as const, envelope: paraBase64url(mexido) },
      ruim('trocado sem sucessor', 'conteudo', { conteudo: juntos(new Uint8Array([2, 0]), u(quando, 8), u(0, 2)) }),
      ruim('apagado com sucessor', 'conteudo', { conteudo: juntos(new Uint8Array([1, 1, 0x61]), u(quando, 8), u(0, 2)) }),
      ruim('o sucessor é o próprio documento', 'conteudo', { conteudo: juntos(new Uint8Array([2, doc.length]), new TextEncoder().encode(doc), u(quando, 8), u(0, 2)) }),
      ruim('o nome com mais de 512 bytes', 'conteudo', { conteudo: juntos(new Uint8Array([1, 0]), u(quando, 8), u(513, 2), new Uint8Array(513).fill(0x61)) }),
      ruim('um motivo que não existe', 'conteudo', { conteudo: juntos(new Uint8Array([3, 0]), u(quando, 8), u(0, 2)) }),
      ruim('um ciente com uma resposta que não existe', 'conteudo', { tipo: 7, claro: doBase64url(e1.id) as Uint8Array, conteudo: new Uint8Array([6]) }),
    ],
    chaveDoReservado: { de: { doc, epoca: 2, chave: emHex(chaveDoUnico.chave) }, doc: reservado, chave: emHex(c.daEpoca(2)?.chave ?? new Uint8Array(0)) },
  };
}

if (process.env['EKFRASE_GERAR_CASOS'] === '1') {
  // os casos da decisão são escritos à mão e ficam como estão; os em bytes são a última chave do arquivo
  const antes = readFileSync(ARQUIVO, 'utf8');
  const marca = ',\n  "bytes": ';
  const corte = antes.indexOf(marca);
  const cabeca = corte >= 0 ? antes.slice(0, corte) : antes.replace(/\n\}\s*$/, '');
  writeFileSync(ARQUIVO, `${cabeca}${marca}${JSON.stringify(gerarBytes(), null, 2).replaceAll('\n', '\n  ')}\n}\n`);
}
const CASOS = JSON.parse(readFileSync(ARQUIVO, 'utf8')) as Record<'estado' | 'decidir' | 'espaco' | 'lapide' | 'sumido' | 'orfaos', { casos: Caso[] }> & { bytes: CasosEmBytes };

describe('os casos da decisão (docs/protocolo/ciclo/casos.json)', () => {
  const contas: Record<string, (e: never) => unknown> = {
    estado: estadoDoFim,
    decidir: decidirFim,
    espaco: (e: { documentos: Array<'esconder'> }) => ({ resultado: piorDecisao(e.documentos.map((resultado) => ({ resultado }))).resultado }),
    lapide: lapidePodeSair,
    sumido: aparelhoSumido,
    orfaos,
  };
  for (const [grupo, conta] of Object.entries(contas)) {
    for (const c of CASOS[grupo as 'estado'].casos) it(`${grupo}: ${c.nome}`, () => expect(conta(c.entra as never)).toEqual(c.sai));
  }
});

describe('os casos em bytes: os envelopes 5, 6 e 7', () => {
  const { bytes: B } = CASOS;
  const ap = identidadeDaSemente(hex(B.aparelho.semente));
  const chaveDo = (doc: string) => {
    const k = B.chaves.find((x) => x.doc === doc);
    return chaveDeDocumento(doc, k?.epoca ?? 0, hex(k?.chave ?? ''));
  };
  const lerConteudo = (e: Envelope, b: Uint8Array): unknown => (e.tipo === 'fim' ? lerConteudoDoFim(b, e.doc) : e.tipo === 'volta' ? lerConteudoDaVolta(b) : lerConteudoDoCiente(b));

  it('o aparelho dos casos é o que a semente diz', () => expect(ap.endereco).toBe(B.aparelho.endereco));

  for (const c of B.casos) {
    it(`lê, confere e abre: ${c.nome}`, () => {
      const e = lerEnvelope(doBase64url(c.envelope)) as Envelope;
      expect({ id: e.id, tipo: e.tipo, doc: e.doc, seq: e.seq, anterior: e.anterior }).toEqual({ id: c.id, tipo: c.tipo, doc: c.doc, seq: c.seq, anterior: c.anterior });
      expect(conferirEnvelope(e, ap.publicas.assinar)).toBe(true);
      const claro = e.claro as ClaroDoCiclo;
      expect(claro.tipo).toBe(c.tipo);
      expect(claro.tipo !== 'fim' ? { fim: claro.fim } : claro.documentos ? { documentos: Object.fromEntries(claro.documentos) } : { retrato: claro.retrato }).toEqual(c.claro);
      expect(lerConteudo(e, abrirConteudo(e, chaveDo(c.doc)) as Uint8Array)).toEqual(c.conteudo);
    });
  }
  for (const c of B.recusados) {
    it(`recusa: ${c.nome} (${c.erro})`, () => {
      const e = lerEnvelope(doBase64url(c.envelope));
      if (c.erro === 'formato') return void expect(e).toBeNull();
      expect(conferirEnvelope(e as Envelope, ap.publicas.assinar)).toBe(c.erro !== 'assinatura');
      if (c.erro === 'conteudo') expect(lerConteudo(e as Envelope, abrirConteudo(e as Envelope, chaveDo((e as Envelope).doc)) as Uint8Array)).toBeNull();
    });
  }

  it('a ponte (PHP) lê e recusa os mesmos envelopes', () => {
    const php = existsSync('C:/xampp/php/php.exe') ? 'C:/xampp/php/php.exe' : 'php';
    const rodar = (codigo: string, entrada = '') => spawnSync(php, ['-r', codigo], { input: entrada, encoding: 'utf8', maxBuffer: 1 << 26 });
    // sem PHP com o sodium neste computador: o ponte.test.ts e o CI conferem
    if (rodar("exit(extension_loaded('sodium') ? 0 : 1);").status !== 0) return;
    const src = fileURLToPath(new URL('../ponte/src/', import.meta.url)).replace(/\\/g, '/');
    const r = rodar(
      `foreach (['Nucleo.php', 'Chaves.php', 'Ciclo.php', 'Sincronia.php'] as $f) { require '${src}' . $f; }
       $in = json_decode(stream_get_contents(STDIN), true);
       echo json_encode(array_map(function ($b64) use ($in) {
         $e = Ekfrase\\Ponte\\EnvelopeDoc::ler(base64_decode(strtr($b64, '-_', '+/')));
         if ($e === null) { return null; }
         return ['id' => $e['id'], 'tipo' => $e['tipo'], 'doc' => $e['doc'], 'seq' => $e['seq'], 'anterior' => $e['anterior'], 'claro' => $e['claro'],
           'assinatura' => Ekfrase\\Ponte\\EnvelopeDoc::conferir($e, hex2bin($in['publica']))];
       }, $in['envelopes']));`,
      JSON.stringify({ publica: emHex(ap.publicas.assinar), envelopes: [...B.casos, ...B.recusados].map((c) => c.envelope) }),
    );
    expect(r.stderr).toBe('');
    type Lido = { id: string; tipo: string; doc: string; seq: number; anterior: string; claro: Record<string, unknown>; assinatura: boolean } | null;
    const lidos = JSON.parse(r.stdout) as Lido[];
    /** O retrato do JSON dos casos no jeito do PHP (aparelho → [seq, prova]; o vazio vira a lista vazia). */
    const vistos = (x: unknown) => {
      const pares = Object.entries(x as Record<string, { seq: number; prova: string }>).map(([a, v]) => [a, [v.seq, v.prova]] as const);
      return pares.length ? Object.fromEntries(pares) : [];
    };
    B.casos.forEach((c, i) => {
      const claro =
        'fim' in c.claro ? c.claro : 'documentos' in c.claro ? { vistos: null, documentos: Object.fromEntries(Object.entries(c.claro['documentos'] as object).map(([d, x]) => [d, vistos(x)])) } : { vistos: vistos(c.claro['retrato']), documentos: null };
      expect(lidos[i], c.nome).toEqual({ id: c.id, tipo: c.tipo, doc: c.doc, seq: c.seq, anterior: c.anterior, claro, assinatura: true });
    });
    // o cifrado a ponte não abre: o que só está errado lá dentro passa por ela, e quem recusa é o aparelho
    B.recusados.forEach((c, i) => {
      const l = lidos[B.casos.length + i];
      expect(l === null ? 'formato' : l?.assinatura ? 'conteudo' : 'assinatura', c.nome).toBe(c.erro);
    });
  });

  it('a chave do documento reservado sai da do documento único (lista v: 1), época por época', () => {
    const { de, doc, chave } = B.chaveDoReservado;
    const doDocumento = new Chaveiro(de.doc);
    doDocumento.guardar(chaveDeDocumento(de.doc, de.epoca, hex(de.chave)));
    const c = new Chaveiro(doc);
    preencherChaveiroDoCiclo(c, doDocumento);
    expect(c.epocas()).toEqual([de.epoca]);
    expect(emHex(c.daEpoca(de.epoca)?.chave as Uint8Array)).toBe(chave);
    // a época nova entra depois; a que já estava não muda
    doDocumento.guardar(novaChaveDeDocumento(de.doc, de.epoca + 1));
    preencherChaveiroDoCiclo(c, doDocumento);
    expect(c.epocas()).toEqual([de.epoca, de.epoca + 1]);
    expect(emHex(c.daEpoca(de.epoca)?.chave as Uint8Array)).toBe(chave);
  });

  it('o nome comprido é cortado sem partir uma letra; o montador recusa o que o leitor recusaria', () => {
    const lido = lerConteudoDoFim(montarConteudoDoFim({ motivo: 'apagado', sucessor: null, quando: 1, nome: 'é🌳'.repeat(300) }, 'd'), 'd');
    expect(new TextEncoder().encode(lido?.nome).length).toBeLessThanOrEqual(512);
    expect('é🌳'.repeat(300).startsWith(lido?.nome as string)).toBe(true);
    expect(lido?.nome.length).toBeGreaterThan(200);
    expect(() => montarConteudoDoFim({ motivo: 'trocado', sucessor: 'd', quando: 1, nome: '' }, 'd')).toThrow(RangeError);
    expect(() => docDoEspaco('com espaço')).toThrow(RangeError);
    expect([ehDocDoEspaco('_espaco.x'), espacoDoDocDoEspaco('_espaco.x'), espacoDoDocDoEspaco('_espaco.'), ehDocDoEspaco('nota')]).toEqual([true, 'x', null, false]);
  });
});

// --- 2. o mundo dos testes -------------------------------------------------------------------------------------------

const PESSOAS = { ana: novaPessoa().identidade, bia: novaPessoa().identidade, caio: novaPessoa().identidade };
type Quem = keyof typeof PESSOAS;
/** O segredo da geração 1 de cada pessoa (dele saem o índice `ciclo` e a chave dele). */
const GERACAO: Record<Quem, Uint8Array> = { ana: crypto.getRandomValues(new Uint8Array(32)), bia: crypto.getRandomValues(new Uint8Array(32)), caio: crypto.getRandomValues(new Uint8Array(32)) };
const APARELHOS = {
  pc: { quem: 'ana', id: novoAparelho().identidade },
  cel: { quem: 'ana', id: novoAparelho().identidade },
  tab: { quem: 'ana', id: novoAparelho().identidade },
  bia: { quem: 'bia', id: novoAparelho().identidade },
  biaCel: { quem: 'bia', id: novoAparelho().identidade },
  caio: { quem: 'caio', id: novoAparelho().identidade },
} as const satisfies Record<string, { quem: Quem; id: Identidade }>;
type Nome = keyof typeof APARELHOS;
const CERTS = Object.fromEntries(Object.entries(APARELHOS).map(([n, a]) => [n, apresentarAparelho(PESSOAS[a.quem], a.id, n)])) as Record<Nome, ReturnType<typeof apresentarAparelho>>;

const ESPACO = 'espaco-da-ana';
const RESERVADO = docDoEspaco(ESPACO);
const T0 = 1_798_000_000_000;
const HORA = 3_600_000;

const chaves = new Map<string, ChaveDeDocumento>();
/** Os documentos que são do espaço (as cópias não são). */
let doEspaco = new Set<string>();
let numero = 0;
function novoId(noEspaco = true): string {
  const id = `019b0000-0000-7000-8000-${String(++numero).padStart(12, '0')}`;
  chaves.set(id, novaChaveDeDocumento(id));
  if (noEspaco) doEspaco.add(id);
  return id;
}
chaves.set(RESERVADO, novaChaveDeDocumento(RESERVADO));

const PAPEIS: Partial<Record<Quem, Papel>> = { ana: 'dono', bia: 'escritor', caio: 'comentador' };

interface OpcoesDoAparelho {
  armazem?: Armazem;
  canal?: CanalDeAbas | null;
  papeis?: Partial<Record<Quem, Papel>>;
  temNuvem?: boolean;
  /** Quanto o agrupar das mudanças espera (alto = a mudança fica por gravar). */
  agrupar?: number;
}

class Aparelho {
  readonly nome: Nome;
  readonly identidade: Identidade;
  readonly quem: Quem;
  readonly pessoa: string;
  readonly armazem: Armazem;
  readonly canal: CanalDeAbas | null;
  readonly porteiro = new PorteiroSimples();
  /** O porteiro do que é só da pessoa. */
  readonly soEla = new PorteiroSimples();
  readonly abertos = new Map<string, Documento>();
  readonly #abrindo = new Map<string, Promise<Documento>>();
  readonly temNuvem: boolean;
  readonly agrupar: number;
  /** O relógio deste aparelho. */
  hora = T0;
  ciclo!: CicloDoEspaco;
  indice!: IndiceDoCiclo;
  readonly resgates: Array<{ texto: string; de: string; sucessor: string }> = [];
  readonly mantidos: Array<{ texto: string; de: string }> = [];
  readonly copias: Array<Record<string, string>> = [];
  readonly falhas: string[] = [];
  /** O gancho com este nome falha (uma queda no meio). */
  quebrado: keyof GanchosDoCiclo | null = null;
  readonly semPergunta = new Set<string>();
  sinc: Sincronizador | null = null;

  constructor(nome: Nome, o: OpcoesDoAparelho = {}) {
    this.nome = nome;
    this.identidade = APARELHOS[nome].id;
    this.quem = APARELHOS[nome].quem;
    this.pessoa = PESSOAS[this.quem].endereco;
    this.armazem = o.armazem ?? new ArmazemMemoria();
    this.canal = o.canal ?? null;
    this.temNuvem = o.temNuvem ?? false;
    this.agrupar = o.agrupar ?? 5;
    for (const c of Object.values(CERTS)) for (const p of [this.porteiro, this.soEla]) p.apresentar(c);
    this.soEla.definirPapel(this.pessoa, 'dono');
    for (const [q, papel] of Object.entries(o.papeis ?? PAPEIS)) this.porteiro.definirPapel(PESSOAS[q as Quem].endereco, papel);
  }

  async ligar(): Promise<this> {
    const { doc } = indiceDaPessoa(GERACAO[this.quem], 'ciclo');
    this.indice = new IndiceDoCiclo(
      await Documento.abrir({
        id: doc,
        tipo: TIPO_DO_INDICE_DO_CICLO,
        armazem: this.armazem,
        identidade: this.identidade,
        chaveiro: chaveiroDaPessoa(doc, new Map([[1, GERACAO[this.quem]]])),
        porteiro: this.soEla,
        canal: this.canal,
        agrupar: 5,
      }),
    );
    const quebrar = (g: keyof GanchosDoCiclo) => {
      if (this.quebrado === g) throw new Error(`queda em ${g}`);
    };
    this.ciclo = await CicloDoEspaco.abrir({
      espaco: ESPACO,
      app: 'teste',
      armazem: this.armazem,
      identidade: this.identidade,
      pessoa: this.pessoa,
      dona: PESSOAS.ana.endereco,
      porteiro: this.porteiro,
      chaveiroDe: (id) => this.chaveiro(id),
      abrir: (id) => this.abrir(id),
      documentos: () => this.documentos(),
      indice: this.indice,
      ganchos: {
        novoDocumento: (_de, porque) => (quebrar('novoDocumento'), this.abrir(`${novoId(false)}`, porque)),
        aoResgatar: async (copia, de, sucessor) => (quebrar('aoResgatar'), void this.resgates.push({ texto: copia.y.getText('t').toString(), de, sucessor })),
        aoManterNovo: async (copia, de) => (quebrar('aoManterNovo'), void this.mantidos.push({ texto: copia.y.getText('t').toString(), de })),
        aoGuardarCopia: async ({ documentos, abrir }) => {
          quebrar('aoGuardarCopia');
          const copia: Record<string, string> = {};
          for (const d of documentos) copia[d] = (await abrir(d))?.getText('t').toString() ?? '?';
          this.copias.push(copia);
        },
        semPergunta: (doc) => this.semPergunta.has(doc),
        aoFalhar: (doc, e) => void this.falhas.push(`${doc}: ${String(e)}`),
      },
      temNuvem: () => this.temNuvem || (this.sinc?.temNuvem ?? false),
      canal: this.canal,
      agora: () => this.hora,
    });
    return this;
  }

  chaveiro(id: string): Chaveiro {
    const c = new Chaveiro(id);
    const k = chaves.get(id);
    if (k) c.guardar(k);
    return c;
  }

  documentos = async () => (await this.armazem.documentos()).map((i) => i.id).filter((id) => doEspaco.has(id));

  async abrir(id: string, tipo = 'nota'): Promise<Documento> {
    const ja = this.abertos.get(id) ?? this.#abrindo.get(id);
    if (ja) return ja;
    const p = Documento.abrir({
      id,
      tipo: doEspaco.has(id) ? 'nota' : tipo,
      armazem: this.armazem,
      identidade: this.identidade,
      chaveiro: this.chaveiro(id),
      // a cópia é só da pessoa: nela, o papel no espaço não conta
      porteiro: doEspaco.has(id) ? this.porteiro : this.soEla,
      canal: this.canal,
      agrupar: this.agrupar,
      agora: () => this.hora,
      ...(doEspaco.has(id) ? { ciclo: this.ciclo } : {}),
    }).then((d) => {
      this.abertos.set(id, d);
      this.#abrindo.delete(id);
      this.sinc?.vigiar(d);
      return d;
    });
    this.#abrindo.set(id, p);
    return p;
  }

  async escrever(id: string, texto: string): Promise<void> {
    const d = await this.abrir(id);
    d.mudar((y) => y.getText('t').insert(y.getText('t').length, texto));
    await d.descarregar();
  }

  /** O que está guardado (não o que está na tela). */
  async guardado(id: string): Promise<string> {
    const y = new Y.Doc();
    for (const p of await this.armazem.pedacos(id)) Y.applyUpdate(y, p.bytes);
    return y.getText('t').toString();
  }

  /** Os cientes deste aparelho num documento. */
  async cientes(id: string): Promise<string[]> {
    const { cientes } = await lerCiclo(this.armazem, id, this.chaveiro(id));
    return cientes.filter((c) => c.aparelho === this.identidade.endereco).map((c) => c.resposta ?? '?');
  }

  /** O documento por que um envelope de fora entra (o do espaço, o reservado ou o índice da pessoa). */
  async destino(id: string): Promise<Documento | null> {
    if (id === RESERVADO) return this.ciclo.reservado;
    if (id === this.indice.documento.id) return this.indice.documento;
    return doEspaco.has(id) ? this.abrir(id) : null;
  }

  /** A única pergunta aberta (falha se houver outra coisa). */
  pergunta(): Pergunta {
    const [p, ...mais] = this.ciclo.perguntas();
    expect(p).toBeDefined();
    expect(mais).toEqual([]);
    return p as Pergunta;
  }

  async fechar(): Promise<void> {
    await this.sinc?.fechar();
    for (const d of this.abertos.values()) await d.fechar().catch(() => undefined);
    await this.ciclo?.fechar().catch(() => undefined);
    await this.indice?.documento.fechar().catch(() => undefined);
  }
}

const vivos: Aparelho[] = [];
async function aparelho(nome: Nome, o: OpcoesDoAparelho = {}): Promise<Aparelho> {
  const a = new Aparelho(nome, o);
  vivos.push(a);
  return a.ligar();
}
afterEach(async () => {
  vi.useRealTimers();
  for (const a of vivos.splice(0)) await a.fechar();
  doEspaco = new Set();
});

/** Passa à mão tudo o que `de` tem para `para` (sem rede), e `para` confere o ciclo, como o `Sincronizador` faz. */
async function passar(de: Aparelho, para: Aparelho, so: (e: Envelope) => boolean = () => true): Promise<Recebido[]> {
  for (const d of [...de.abertos.values(), de.indice.documento]) await d.descarregar();
  const saida: Recebido[] = [];
  for (const info of await de.armazem.documentos()) {
    const d = await para.destino(info.id);
    const envelopes = (await de.armazem.registros(info.id)).map((r) => r.bytes).filter((b) => so(lerEnvelope(b) as Envelope));
    if (d && envelopes.length > 0) saida.push(...(await d.receber(envelopes)));
  }
  await para.ciclo.conferir();
  return saida;
}
/** Todos com todos, até ninguém ter mais nada de novo. */
async function juntar(...todos: Aparelho[]): Promise<void> {
  let novos: string[] = [];
  for (let volta = 0; volta < 10; volta++) {
    novos = [];
    for (const a of todos) for (const b of todos) if (a !== b) for (const r of await passar(a, b)) if (r.r === 'aceito') novos.push(`${a.nome} → ${b.nome}: ${r.tipo} ${r.id.slice(0, 6)}`);
    if (novos.length === 0) return;
  }
  throw new Error(`os aparelhos não param de mandar:\n${novos.join('\n')}`);
}
const recusas = (rs: readonly Recebido[]) => rs.flatMap((r) => (r.r === 'recusado' ? [r.motivo] : []));

// --- 3. um documento -------------------------------------------------------------------------------------------------

describe('três aparelhos: um apaga, um escreveu sem internet, um só lê', () => {
  /** O PC apaga a nota em que o celular, sem internet, escreveu mais; o tablet só lê; a Bia escreveu antes. */
  async function apagada() {
    const [pc, cel, tab, bia] = [await aparelho('pc'), await aparelho('cel'), await aparelho('tab'), await aparelho('bia')];
    const nota = novoId();
    await pc.escrever(nota, 'Era uma vez.');
    await juntar(pc, cel, tab, bia);
    await bia.escrever(nota, ' Da Bia.');
    await juntar(pc, cel, tab, bia);
    await cel.escrever(nota, ' Do celular.');
    await pc.ciclo.apagar([{ doc: nota, nome: 'Minha nota' }]);
    return { pc, cel, tab, bia, nota };
  }

  it('todos escondem, nada some, e só o que escreveu sem internet pergunta', async () => {
    const { pc, cel, tab, bia, nota } = await apagada();
    const vistos: string[] = [];
    (await tab.abrir(nota)).aoFim((f) => vistos.push(f ? f.nome : 'vivo'));
    await juntar(pc, tab, bia, cel);
    for (const a of [pc, cel, tab, bia]) {
      expect(a.ciclo.estado(nota).estado, a.nome).toBe('lixeira');
      expect((await a.abrir(nota)).fim?.nome, a.nome).toBe('Minha nota');
      expect(a.falhas, a.nome).toEqual([]);
    }
    expect(vistos).toEqual(['Minha nota']);
    for (const a of [pc, tab, bia]) expect(a.ciclo.perguntas(), a.nome).toEqual([]);
    expect(cel.pergunta()).toMatchObject({ doc: nota, espaco: ESPACO, app: 'teste', nome: 'Minha nota', tipo: 'conflito', manter: 'restaurar' });
    // o texto continua guardado em todos, e o que só o celular tem não saiu dele
    expect(await cel.guardado(nota)).toBe('Era uma vez. Da Bia. Do celular.');
    for (const a of [pc, tab, bia]) expect(await a.guardado(nota), a.nome).toBe('Era uma vez. Da Bia.');
    // quem escreveu e não tem nada além do retrato já disse que tratou; quem só lê não precisa dizer nada
    expect([await bia.cientes(nota), await tab.cientes(nota), await cel.cientes(nota), await pc.cientes(nota)]).toEqual([['escondeu'], ['escondeu'], [], []]);
    // conferir de novo não muda nada
    const antes = (await cel.armazem.registros(nota)).length;
    await cel.ciclo.conferir();
    await bia.ciclo.conferir();
    expect((await cel.armazem.registros(nota)).length).toBe(antes);
    expect(await bia.cientes(nota)).toEqual(['escondeu']);
  });

  it('com o fim valendo o documento não muda: aqui recusa a tela, e recusa o que chega além do retrato', async () => {
    const { pc, cel, nota } = await apagada();
    const d = await pc.abrir(nota);
    expect([d.podeEscrever, d.podeFazerBase]).toEqual([false, false]);
    expect(() => d.mudar(() => undefined)).toThrow('sincronia: fim');
    await expect(d.fazerBase()).rejects.toThrow('sincronia: fim');
    await expect(d.fazerFim({ motivo: 'apagado', nome: '' })).rejects.toThrow('sincronia: fim');
    let recusou = 0;
    d.aoRecusarLocal(() => recusou++);
    d.y.getText('t').insert(0, 'por fora');
    await d.descarregar();
    expect(recusou).toBe(1);
    const rs = await passar(cel, pc);
    expect(recusas(rs)).toEqual(['fim']);
    // o que ele já tinha volta como repetido, não como recusa
    expect(rs.filter((r) => r.r === 'repetido').length).toBeGreaterThan(0);
    // a presença também não entra nem sai
    const presencas: Envelope[] = [];
    const b = await cel.abrir(nota);
    b.aoSair((e) => e.tipo === 'presenca' && presencas.push(e));
    b.presenca.definir({ cursor: 1 });
    expect(recusas(await d.receber(presencas.map((e) => e.bytes)))).toEqual(['fim']);
    const minhas: Envelope[] = [];
    d.aoSair((e) => minhas.push(e));
    d.presenca.definir({ cursor: 2 });
    expect(minhas).toEqual([]);
  });

  it('Manter, nas 48 h: volta para todos, com o que cada um escreveu', async () => {
    const { pc, cel, tab, bia, nota } = await apagada();
    await juntar(pc, tab, bia, cel);
    await cel.ciclo.responder(cel.pergunta(), 'manter');
    await juntar(pc, cel, tab, bia);
    for (const a of [pc, cel, tab, bia]) {
      expect(a.ciclo.estado(nota).estado, a.nome).toBe('vivo');
      expect((await a.abrir(nota)).fim, a.nome).toBeNull();
      expect(await a.guardado(nota), a.nome).toBe('Era uma vez. Da Bia. Do celular.');
      expect(a.ciclo.perguntas(), a.nome).toEqual([]);
      expect(a.indice.lixeira(), a.nome).toEqual([]);
    }
    await pc.escrever(nota, ' E segue.');
    await juntar(pc, cel, tab, bia);
    expect(await bia.guardado(nota)).toBe('Era uma vez. Da Bia. Do celular. E segue.');
    // apagada de novo: o fim novo tem o retrato novo, e ninguém pergunta
    await cel.ciclo.apagar([{ doc: nota, nome: 'De novo' }]);
    await juntar(pc, cel, tab, bia);
    for (const a of [pc, cel, tab, bia]) expect([a.ciclo.acabou(nota), a.ciclo.perguntas().length], a.nome).toEqual([true, 0]);
  });

  it('Apagar definitivamente: ninguém mais pergunta, e a lápide pode sair quando todos trataram', async () => {
    const { pc, cel, tab, bia, nota } = await apagada();
    await juntar(pc, tab, bia, cel);
    const podemEscrever = [pc, cel, tab, bia].map((a) => a.identidade.endereco);
    const lapide = async () => {
      const d = await lerCiclo(pc.armazem, nota, pc.chaveiro(nota));
      return lapidePodeSair({ podemEscrever, revogados: [], cientes: [...d.cientes, ...d.fins].map((x) => x.aparelho), voltas: d.voltas.map((x) => x.aparelho) });
    };
    expect(await lapide()).toEqual({ sai: false, esperando: [cel.identidade.endereco] });
    await cel.ciclo.responder(cel.pergunta(), 'apagar');
    expect(cel.ciclo.perguntas()).toEqual([]);
    expect(await cel.cientes(nota)).toEqual(['apagou']);
    await juntar(pc, cel, tab, bia);
    expect(await lapide()).toEqual({ sai: true, esperando: [] });
  });

  it('sem nuvem, 48 h depois o conteúdo sai de cada um; quem ainda não respondeu guarda, e Manter faz um documento novo', async () => {
    const { pc, cel, tab, bia, nota } = await apagada();
    await juntar(pc, tab, bia, cel);
    for (const a of [pc, cel, tab, bia]) a.hora += HORAS_NA_LIXEIRA * HORA - 1;
    for (const a of [pc, cel, tab, bia]) await a.ciclo.conferir();
    expect(await pc.guardado(nota)).toBe('Era uma vez. Da Bia.');
    for (const a of [pc, cel, tab, bia]) a.hora += 1;
    for (const a of [pc, cel, tab, bia]) await a.ciclo.conferir();
    for (const a of [pc, tab, bia]) {
      expect(await a.armazem.pedacos(nota), a.nome).toEqual([]);
      expect(await a.armazem.versoes(nota), a.nome).toEqual([]);
      // só o ciclo fica: o fim ainda tem de chegar a quem não o viu
      expect((await a.armazem.registros(nota)).every((r) => ehDoCiclo(r.tipo)), a.nome).toBe(true);
      expect(a.ciclo.estado(nota).estado, a.nome).toBe('definitivo');
      expect(a.ciclo.lixeira(), a.nome).toEqual([]);
    }
    await expect(pc.ciclo.restaurar([nota])).rejects.toThrow('sincronia: definitivo');
    // a tela que ficou aberta não devolve o conteúdo ao fechar
    await (await pc.abrir(nota)).fechar();
    expect([await pc.armazem.pedacos(nota), await pc.armazem.versoes(nota)]).toEqual([[], []]);
    pc.abertos.delete(nota);

    expect(await cel.guardado(nota)).toBe('Era uma vez. Da Bia. Do celular.');
    expect(cel.pergunta().manter).toBe('novo');
    await cel.ciclo.responder(cel.pergunta(), 'manter');
    expect(cel.mantidos).toEqual([{ texto: 'Era uma vez. Da Bia. Do celular.', de: nota }]);
    expect(await cel.cientes(nota)).toEqual(['novo']);
    expect([cel.ciclo.perguntas(), await cel.armazem.pedacos(nota)]).toEqual([[], []]);
    await juntar(pc, cel, tab, bia);
    for (const a of [pc, cel, tab, bia]) expect(a.ciclo.estado(nota).estado, a.nome).toBe('definitivo');
  });

  it('o que a pessoa ainda digitava quando o fim chegou entra antes dele: pergunta, não some', async () => {
    const pc = await aparelho('pc');
    const cel = await aparelho('cel', { agrupar: 60_000 });
    const nota = novoId();
    await pc.escrever(nota, 'Um.');
    await juntar(pc, cel);
    (await cel.abrir(nota)).mudar((y) => y.getText('t').insert(3, ' Digitando agora.'));
    await pc.ciclo.apagar([{ doc: nota, nome: 'N' }]);
    await passar(pc, cel);
    expect(await cel.guardado(nota)).toBe('Um. Digitando agora.');
    expect(cel.pergunta()).toMatchObject({ doc: nota, tipo: 'conflito' });
  });

  it('fora de ordem: o fim chega antes; o que ele conhecia ainda entra, e quem restaura tem tudo', async () => {
    const [pc, tab] = [await aparelho('pc'), await aparelho('tab')];
    const nota = novoId();
    await pc.escrever(nota, 'Um. ');
    await pc.escrever(nota, 'Dois.');
    await pc.ciclo.apagar([{ doc: nota, nome: 'N' }]);
    expect(recusas(await passar(pc, tab, (e) => e.tipo === 'fim' || e.doc !== nota))).toEqual([]);
    expect([tab.ciclo.acabou(nota), await tab.guardado(nota)]).toEqual([true, '']);
    expect(recusas(await passar(pc, tab))).toEqual([]);
    expect(await tab.guardado(nota)).toBe('Um. Dois.');
    await tab.ciclo.restaurar([nota]);
    expect(tab.ciclo.acabou(nota)).toBe(false);
    await juntar(pc, tab);
    expect(pc.ciclo.acabou(nota)).toBe(false);
  });

  it('dois apagam ao mesmo tempo, e uma volta desfaz os dois', async () => {
    const [pc, cel, tab] = [await aparelho('pc'), await aparelho('cel'), await aparelho('tab')];
    const nota = novoId();
    await pc.escrever(nota, 'Um.');
    await juntar(pc, cel, tab);
    await pc.ciclo.apagar([{ doc: nota, nome: 'N' }]);
    await cel.ciclo.apagar([{ doc: nota, nome: 'N' }]);
    await juntar(pc, cel, tab);
    expect((await tab.abrir(nota)).fim?.ids).toHaveLength(2);
    await tab.ciclo.restaurar([nota]);
    await juntar(pc, cel, tab);
    for (const a of [pc, cel, tab]) expect([a.ciclo.acabou(nota), a.indice.lixeira()], a.nome).toEqual([false, []]);
  });

  it('a pessoa respondeu num aparelho: o outro dela segue, a não ser que ele também tenha texto que ninguém viu', async () => {
    const { pc, cel, tab, nota } = await apagada();
    const outra = novoId();
    // o tablet também escreveu na nota apagada; o celular, em outra
    await tab.escrever(nota, ' Do tablet.');
    await juntar(pc, cel, tab);
    expect([cel.ciclo.perguntas().length, tab.ciclo.perguntas().length]).toEqual([1, 1]);
    await cel.ciclo.responder(cel.pergunta(), 'apagar');
    await juntar(pc, cel, tab);
    // a resposta do celular não viu o texto do tablet
    expect(tab.pergunta().doc).toBe(nota);
    expect(await tab.guardado(nota)).toContain('Do tablet.');
    await pc.escrever(outra, 'x');
    expect(pc.ciclo.acabou(outra)).toBe(false);
  });

  it('dois aparelhos apagam o mesmo documento: quem escreveu sem internet recebe uma pergunta só, e uma resposta basta', async () => {
    const [pc, cel, tab] = [await aparelho('pc'), await aparelho('cel'), await aparelho('tab')];
    const nota = novoId();
    await pc.escrever(nota, 'O texto.');
    await juntar(pc, cel, tab);
    await tab.escrever(nota, ' Do tablet.');
    await pc.ciclo.apagar([{ doc: nota, nome: 'N' }]);
    await cel.ciclo.apagar([{ doc: nota, nome: 'N' }]);
    await juntar(pc, tab);
    const antes = tab.pergunta();
    await juntar(cel, tab);
    expect((await tab.abrir(nota)).fim?.ids).toHaveLength(2);
    expect(tab.pergunta()).toEqual(antes);
    await tab.ciclo.responder(tab.pergunta(), 'manter');
    await juntar(pc, cel, tab);
    for (const a of [pc, cel, tab]) expect([a.ciclo.acabou(nota), a.ciclo.perguntas(), await a.guardado(nota)], a.nome).toEqual([false, [], 'O texto. Do tablet.']);
  });

  it('o retrato que mente sobre o que este aparelho escreveu não esconde nada calado, nem com o número certo', async () => {
    const [pc, bia] = [await aparelho('pc'), await aparelho('bia')];
    const nota = novoId();
    await pc.escrever(nota, 'O que a Bia viu.');
    await juntar(pc, bia);
    const eu = pc.identidade.endereco;
    const daBia = await pc.armazem.ultimo(nota, eu);
    await pc.escrever(nota, ' O que ela não viu.');
    const meu = (await pc.armazem.ultimo(nota, eu)) as { seq: number; id: string };
    let ultimo = await bia.armazem.ultimo(nota, bia.identidade.endereco);
    /** A Bia assina à mão um fim que diz ter visto do PC o que ela quiser. */
    const mentir = async (seq: number, prova: string) => {
      const fim = montarEnvelope({
        tipo: 'fim',
        doc: nota,
        epoca: 0,
        aparelho: bia.identidade.endereco,
        seq: (ultimo?.seq ?? 0) + 1,
        anterior: ultimo?.id ?? '',
        chave: chaves.get(nota) as ChaveDeDocumento,
        identidade: bia.identidade,
        conteudo: montarConteudoDoFim({ motivo: 'apagado', sucessor: null, quando: 1, nome: 'N' }, nota),
        claro: { tipo: 'fim', retrato: { [eu]: visto(seq, prova) }, documentos: null },
      });
      ultimo = { aparelho: fim.aparelho, seq: fim.seq, id: fim.id };
      expect((await (await pc.abrir(nota)).receber([fim.bytes]))[0]?.r).toBe('aceito');
      await pc.ciclo.conferir();
    };
    // mil mudanças que ele nunca fez; o número certo sem a prova; o número certo com a prova do que ela viu
    for (const [seq, prova] of [[1000, PROVA], [meu.seq, PROVA], [meu.seq, provaDe(daBia?.id ?? '')]] as const) {
      await mentir(seq, prova);
      expect(pc.pergunta()).toMatchObject({ doc: nota, tipo: 'conflito', porque: 'editou' });
    }
    // com a prova certa ela viu mesmo, e não há o que perguntar
    await mentir(meu.seq, provaDe(meu.id));
    expect(pc.ciclo.perguntas()).toEqual([]);
  });

  it('quem apagou já saiu do espaço: não some calado, e quem escreve decide por todos', async () => {
    const [pc, cel, bia, caio] = [await aparelho('pc'), await aparelho('cel'), await aparelho('bia'), await aparelho('caio')];
    const nota = novoId();
    await pc.escrever(nota, 'O texto.');
    await juntar(pc, cel, bia, caio);
    await bia.ciclo.apagar([{ doc: nota, nome: 'N' }]);
    // o fim chega assinado como de quando ela ainda escrevia, mas ela já saiu
    const fim = (await bia.armazem.registros(nota, { aparelho: bia.identidade.endereco })).map((r) => r.bytes);
    for (const a of [pc, cel, caio]) {
      await (await a.abrir(nota)).receber(fim);
      a.porteiro.definirPapel(PESSOAS.bia.endereco, null);
      await a.ciclo.conferir();
      expect(a.ciclo.acabou(nota), a.nome).toBe(true);
    }
    expect(caio.ciclo.perguntas()).toEqual([]);
    for (const a of [pc, cel]) expect(a.pergunta(), a.nome).toMatchObject({ doc: nota, tipo: 'conflito', manter: 'restaurar', porque: 'saiu' });
    // passado o prazo sem resposta, quem escreve ainda tem tudo
    cel.hora += 49 * HORA;
    await cel.ciclo.conferir();
    expect([cel.pergunta().manter, await cel.guardado(nota)]).toEqual(['novo', 'O texto.']);
    cel.hora -= 49 * HORA;
    await pc.ciclo.responder(pc.pergunta(), 'manter');
    await juntar(pc, cel, caio);
    for (const a of [pc, cel, caio]) expect([a.ciclo.acabou(nota), a.ciclo.perguntas(), await a.guardado(nota)], a.nome).toEqual([false, [], 'O texto.']);
  });

  it('quem comenta não apaga nada; quem só lê também não; o papel é o do porteiro', async () => {
    const [pc, bia, caio] = [await aparelho('pc'), await aparelho('bia'), await aparelho('caio')];
    const nota = novoId();
    await pc.escrever(nota, 'Um.');
    await juntar(pc, bia, caio);
    expect([caio.ciclo.pode('fim', nota), bia.ciclo.pode('fim', nota), bia.ciclo.pode('fim', RESERVADO), pc.ciclo.pode('fim', RESERVADO)]).toEqual([false, true, false, true]);
    await expect(caio.ciclo.apagar([{ doc: nota, nome: 'N' }])).rejects.toThrow('sincronia: sem-permissao');
    await expect(bia.ciclo.apagarEspaco('A história')).rejects.toThrow('sincronia: sem-permissao');
    // mesmo num documento em que ele comenta (os papéis do documento o deixam escrever)
    const p = pc.porteiro;
    const comenta = { tipo: 'fim', doc: 'c.x', temEnvelope: true } as const;
    expect(podeNoCiclo(p, PESSOAS.caio.endereco, comenta, PAPEIS_QUE_COMENTAM)).toBe(false);
    expect(podeNoCiclo(p, PESSOAS.caio.endereco, { ...comenta, tipo: 'ciente' }, PAPEIS_QUE_COMENTAM)).toBe(true);
    expect(podeNoCiclo(p, PESSOAS.caio.endereco, { ...comenta, tipo: 'ciente', temEnvelope: false }, PAPEIS_QUE_COMENTAM)).toBe(false);
    // e o envelope de quem não pode é recusado por quem recebe, também no documento do espaço
    const falso = (doc: string, claro: ClaroDoCiclo, de: Aparelho) =>
      montarEnvelope({ tipo: 'fim', doc, epoca: 0, aparelho: de.identidade.endereco, seq: 1, anterior: '', chave: chaves.get(doc) as ChaveDeDocumento, identidade: de.identidade, conteudo: montarConteudoDoFim({ motivo: 'apagado', sucessor: null, quando: 1, nome: '' }, doc), claro }).bytes;
    expect(recusas(await (await pc.abrir(nota)).receber([falso(nota, { tipo: 'fim', retrato: {}, documentos: null }, caio)]))).toEqual(['sem-permissao']);
    expect(recusas(await (pc.ciclo.reservado as Documento).receber([falso(RESERVADO, { tipo: 'fim', retrato: null, documentos: new Map() }, bia)]))).toEqual(['sem-permissao']);
    expect([pc.ciclo.acabou(nota), pc.ciclo.acabou(RESERVADO)]).toEqual([false, false]);
    // na lista `v: 1` (o Maker) o documento é o espaço todo: nem quem edita o encerra ou restaura
    const unico: Porteiro = { aparelho: (e) => p.aparelho(e), papel: (x, d) => p.papel(x, d), soADonaApaga: () => true };
    for (const tipo of ['fim', 'volta'] as const) {
      expect(podeNoCiclo(unico, PESSOAS.bia.endereco, { tipo, doc: nota, temEnvelope: true })).toBe(false);
      expect(podeNoCiclo(unico, PESSOAS.ana.endereco, { tipo, doc: nota, temEnvelope: true })).toBe(true);
    }
    expect(podeNoCiclo(unico, PESSOAS.bia.endereco, { tipo: 'ciente', doc: nota, temEnvelope: true })).toBe(true);
  });
});

// --- 4. a lixeira e a troca ------------------------------------------------------------------------------------------

describe('a lixeira da pessoa', () => {
  it('é a mesma em todos os aparelhos dela; o que foi apagado junto volta junto, de qualquer um', async () => {
    const [pc, cel, bia] = [await aparelho('pc'), await aparelho('cel'), await aparelho('bia')];
    const [cena1, cena2, outra] = [novoId(), novoId(), novoId()];
    for (const d of [cena1, cena2, outra]) await pc.escrever(d, d.slice(-2));
    await juntar(pc, cel, bia);
    const lote = await pc.ciclo.apagar([
      { doc: cena1, nome: 'Cena 1' },
      { doc: cena2, nome: 'Cena 2' },
    ]);
    pc.hora += 1000;
    await pc.ciclo.apagar([{ doc: outra, nome: 'Outra' }]);
    await juntar(pc, cel, bia);
    expect(cel.indice.lixeira().map((x) => [x.nome, x.app, x.espaco, x.lote === lote])).toEqual([
      ['Outra', 'teste', ESPACO, false],
      ['Cena 1', 'teste', ESPACO, true],
      ['Cena 2', 'teste', ESPACO, true],
    ].sort((a, b) => Number(b[3] === false) - Number(a[3] === false)));
    // a lixeira é de quem apagou
    expect(bia.indice.lixeira()).toEqual([]);
    await cel.ciclo.restaurarLote(lote);
    await juntar(pc, cel, bia);
    for (const a of [pc, cel, bia]) expect([a.ciclo.acabou(cena1), a.ciclo.acabou(cena2), a.ciclo.acabou(outra)], a.nome).toEqual([false, false, true]);
    expect(pc.indice.lixeira().map((x) => x.nome)).toEqual(['Outra']);
  });

  it('apagar de vez: sai da lixeira em todos os aparelhos, não volta a ela, e o conteúdo sai só com as 48 h', async () => {
    const [pc, cel] = [await aparelho('pc'), await aparelho('cel')];
    const [nota, fica] = [novoId(), novoId()];
    for (const d of [nota, fica]) await pc.escrever(d, 'x');
    await juntar(pc, cel);
    // os dois aparelhos apagam sem saber um do outro: um não pode pôr de volta o que o outro tirou
    await pc.ciclo.apagar([{ doc: nota, nome: 'N' }, { doc: fica, nome: 'F' }]);
    await cel.ciclo.apagar([{ doc: nota, nome: 'N' }]);
    await juntar(pc, cel);
    expect(pc.ciclo.lixeira().map((x) => x.nome).sort()).toEqual(['F', 'N']);
    await pc.ciclo.apagarDeVez([nota]);
    for (let i = 0; i < 2; i++) {
      await juntar(pc, cel);
      for (const a of [pc, cel]) expect([a.ciclo.lixeira().map((x) => x.nome), a.ciclo.acabou(nota), await a.guardado(nota)], a.nome).toEqual([['F'], true, 'x']);
    }
    for (const a of [pc, cel]) {
      a.hora += 49 * HORA;
      await a.ciclo.conferir();
      expect([await a.guardado(nota), a.ciclo.perguntas(), a.falhas], a.nome).toEqual(['', [], []]);
    }
  });

  it('apagar de vez não responde por cima de uma pergunta: o texto que ninguém viu continua esperando', async () => {
    const [pc, cel] = [await aparelho('pc'), await aparelho('cel')];
    const nota = novoId();
    await pc.escrever(nota, 'Um.');
    await juntar(pc, cel);
    await cel.escrever(nota, ' No ônibus.');
    await pc.ciclo.apagar([{ doc: nota, nome: 'N' }]);
    await passar(pc, cel);
    const p = cel.pergunta();
    await cel.ciclo.apagarDeVez([nota]);
    expect([cel.ciclo.perguntas(), cel.ciclo.lixeira().length]).toEqual([[p], 1]);
    // no outro aparelho a pessoa pode abrir mão; quem tem o texto que falta continua perguntando
    await pc.ciclo.apagarDeVez([nota]);
    await juntar(pc, cel);
    expect([cel.pergunta().fim, cel.ciclo.lixeira(), await cel.guardado(nota)]).toEqual([p.fim, [], 'Um. No ônibus.']);
    await cel.ciclo.responder(cel.pergunta(), 'manter');
    await juntar(pc, cel);
    expect([pc.ciclo.acabou(nota), await pc.guardado(nota)]).toEqual([false, 'Um. No ônibus.']);
  });

  it('os detalhes de uma pergunta: quem apagou, em que aparelho e quando, e a última edição daqui', async () => {
    const [pc, bia] = [await aparelho('pc'), await aparelho('bia')];
    const nota = novoId();
    await pc.escrever(nota, 'Um.');
    await juntar(pc, bia);
    bia.hora = T0 + 2 * HORA;
    await bia.escrever(nota, ' Dois.');
    pc.hora = T0 + HORA;
    await pc.ciclo.apagar([{ doc: nota, nome: 'N' }]);
    bia.hora = T0 + 5 * HORA;
    await passar(pc, bia);
    expect(await bia.ciclo.detalhes(bia.pergunta())).toEqual({ apagou: { aparelho: pc.identidade.endereco, pessoa: pc.pessoa, quando: T0 + HORA }, restaurou: null, editado: T0 + 2 * HORA });
  });

  it('a queda entre o fim e o índice: o que este aparelho apagou aparece na lixeira na próxima conferência', async () => {
    const pc = await aparelho('pc');
    const nota = novoId();
    await pc.escrever(nota, 'x');
    await (await pc.abrir(nota)).fazerFim({ motivo: 'apagado', nome: 'Quase' });
    expect(pc.indice.lixeira()).toEqual([]);
    await pc.ciclo.conferir();
    expect(pc.indice.lixeira()).toMatchObject([{ doc: nota, nome: 'Quase' }]);
  });

  it('sem nuvem, com os relógios diferentes: um aparelho não tira o que o outro ainda pode restaurar, e ninguém fica escrevendo', async () => {
    const [pc, cel] = [await aparelho('pc'), await aparelho('cel')];
    const nota = novoId();
    await pc.escrever(nota, 'x');
    await juntar(pc, cel);
    await pc.ciclo.apagar([{ doc: nota, nome: 'N' }]);
    await cel.ciclo.apagar([{ doc: nota, nome: 'N' }]);
    cel.hora += 49 * HORA;
    // o `juntar` falha se um deles não parar de mudar o índice
    await juntar(pc, cel);
    expect([pc.ciclo.lixeira().length, cel.ciclo.lixeira().length]).toEqual([1, 0]);
    pc.hora += 49 * HORA;
    await pc.ciclo.conferir();
    await juntar(pc, cel);
    expect([pc.indice.lixeira(), cel.indice.lixeira()]).toEqual([[], []]);
  });

  it('um item estragado do índice fica de fora sem derrubar o resto', async () => {
    const pc = await aparelho('pc');
    const nota = novoId();
    await pc.escrever(nota, 'x');
    await pc.ciclo.apagar([{ doc: nota, nome: 'Boa' }]);
    pc.indice.documento.mudar((y) => {
      y.getMap('lixeira').set('a', { doc: 1 });
      y.getMap('lixeira').set('b', 'texto');
      y.getMap('perguntas').set('c', { fim: 'x', aparelho: 'y', tipo: 'outra' });
      y.getMap('respostas').set('d', { fim: 'x', aparelho: 'y', resposta: 'talvez', quando: 1 });
    });
    expect(pc.indice.lixeira().map((x) => x.nome)).toEqual(['Boa']);
    expect([pc.indice.perguntas(), pc.indice.respostaPara(['x'])]).toEqual([[], null]);
  });

  it('com nuvem, o relógio daqui não decide: só o "definitivo" dela tira o conteúdo; a volta tardia vira documento novo sozinha', async () => {
    const [pc, cel] = [await aparelho('pc', { temNuvem: true }), await aparelho('cel', { temNuvem: true })];
    const nota = novoId();
    await pc.escrever(nota, 'Guardado.');
    await juntar(pc, cel);
    await pc.ciclo.apagar([{ doc: nota, nome: 'N' }]);
    await juntar(pc, cel);
    pc.hora += 1000 * HORA;
    cel.hora += 1000 * HORA;
    await pc.ciclo.conferir();
    expect([pc.ciclo.estado(nota).estado, await pc.guardado(nota)]).toEqual(['lixeira', 'Guardado.']);
    // o celular restaura sem saber que as 48 h da nuvem já passaram, e ela recusa a volta
    await cel.ciclo.restaurar([nota]);
    expect(cel.ciclo.acabou(nota)).toBe(false);
    const { voltas } = await lerCiclo(cel.armazem, nota, cel.chaveiro(nota));
    const volta = (await cel.armazem.registros(nota)).find((r) => r.id === voltas[0]?.id);
    await cel.ciclo.recusou({ doc: nota, motivo: 'definitivo', envelopes: [volta?.bytes as Uint8Array] });
    expect(cel.mantidos).toEqual([{ texto: 'Guardado.', de: nota }]);
    expect([cel.ciclo.estado(nota).estado, await cel.cientes(nota), await cel.armazem.pedacos(nota)]).toEqual(['definitivo', ['escondeu', 'novo'], []]);
    await cel.ciclo.conferir();
    expect(cel.mantidos).toHaveLength(1);
    // no PC, a palavra da nuvem basta
    const fim = (await lerCiclo(pc.armazem, nota, null)).fins[0]?.id as string;
    await pc.ciclo.nuvemDisse(nota, fim);
    expect([pc.ciclo.estado(nota).estado, await pc.armazem.pedacos(nota)]).toEqual(['definitivo', []]);
    // e a volta tardia do celular não desfaz mais nada ali
    await passar(cel, pc);
    expect(pc.ciclo.estado(nota).estado).toBe('definitivo');
  });

  it('a nuvem que diz "definitivo" contra uma volta assinada não apaga nada calada', async () => {
    const [pc, cel, tab] = [await aparelho('pc', { temNuvem: true }), await aparelho('cel', { temNuvem: true }), await aparelho('tab', { temNuvem: true })];
    const nota = novoId();
    await pc.escrever(nota, 'O texto.');
    await cel.escrever(nota, '');
    await juntar(pc, cel, tab);
    await pc.ciclo.apagar([{ doc: nota, nome: 'N' }]);
    const fim = (pc.ciclo.lixeira()[0] as { fim: string }).fim;
    await juntar(pc, cel, tab);
    await pc.ciclo.restaurar([nota]);
    await juntar(pc, cel, tab);
    for (const a of [pc, cel, tab]) expect(a.ciclo.acabou(nota), a.nome).toBe(false);
    // o celular e o tablet já tinham tratado o fim, calados; só a palavra da nuvem o traz de volta
    for (const a of [cel, tab]) {
      await a.ciclo.nuvemDisse(nota, fim);
      expect(a.pergunta(), a.nome).toMatchObject({ doc: nota, tipo: 'conflito', manter: 'novo', porque: 'restaurado' });
      expect(await a.guardado(nota), a.nome).toBe('O texto.');
    }
    // o tablet responde; conferir de novo não pergunta outra vez
    await tab.ciclo.responder(tab.pergunta(), 'manter');
    await tab.ciclo.conferir();
    expect([tab.mantidos.map((m) => m.texto), tab.ciclo.perguntas(), await tab.guardado(nota), (await tab.cientes(nota)).at(-1)]).toEqual([['O texto.'], [], '', 'novo']);
    // quem restaurou faz o documento novo sozinho quando ouvir o mesmo, e o celular não precisa mais perguntar
    await pc.ciclo.nuvemDisse(nota, fim);
    expect(pc.mantidos.map((m) => m.texto)).toEqual(['O texto.']);
    await passar(pc, cel, (e) => e.doc === nota);
    expect([cel.ciclo.perguntas(), await cel.guardado(nota)]).toEqual([[], '']);
  });

  it('restaurado depois de limpo num aparelho (o relógio dele adiantado): ele pede tudo de volta, também o que era dele', async () => {
    const [pc, cel] = [await aparelho('pc'), await aparelho('cel')];
    const nota = novoId();
    await pc.escrever(nota, 'Do PC. ');
    await juntar(pc, cel);
    await cel.escrever(nota, 'Do celular.');
    await juntar(pc, cel);
    await pc.ciclo.apagar([{ doc: nota, nome: 'N' }]);
    await juntar(pc, cel);
    cel.hora += 49 * HORA;
    await cel.ciclo.conferir();
    expect(await cel.armazem.pedacos(nota)).toEqual([]);
    const resumo = async (a: Aparelho) => (await resumoDoArmazem(a.armazem, [nota])).docs[nota];
    // limpo, ele não pede o que já deixou sair
    expect(faltaAqui(await resumo(cel), (await resumo(pc)) as NonNullable<Awaited<ReturnType<typeof resumo>>>)).toBe(false);
    await pc.ciclo.restaurar([nota]);
    await passar(pc, cel, (e) => e.tipo === 'volta');
    expect(cel.ciclo.acabou(nota)).toBe(false);
    expect(faltaAqui(await resumo(cel), (await resumo(pc)) as NonNullable<Awaited<ReturnType<typeof resumo>>>)).toBe(true);
    await juntar(pc, cel);
    expect(await cel.guardado(nota)).toBe('Do PC. Do celular.');
    await cel.escrever(nota, ' De novo.');
    await juntar(pc, cel);
    expect(await pc.guardado(nota)).toBe('Do PC. Do celular. De novo.');
    expect([await pc.armazem.provas(), await cel.armazem.provas()]).toEqual([[], []]);
  });

  it('a ponte de antes, que apaga sem um fim assinado: não esconde nem limpa; quem escreveu responde', async () => {
    const cel = await aparelho('cel', { temNuvem: true });
    const [nota, outra] = [novoId(), novoId()];
    for (const d of [nota, outra]) await cel.escrever(d, 'Só aqui.');
    const recusada = async (doc: string, motivo: 'apagado' | 'fim' = 'apagado') => ({ doc, motivo, envelopes: (await cel.armazem.registros(doc)).map((r) => r.bytes) });
    // a recusa `fim` antes de o fim chegar aqui não decide nada
    await cel.ciclo.recusou(await recusada(nota, 'fim'));
    expect(cel.ciclo.perguntas()).toEqual([]);
    await cel.ciclo.recusou(await recusada(nota));
    await cel.ciclo.recusou(await recusada(nota));
    expect(cel.pergunta()).toMatchObject({ fim: `apagado.${nota}`, doc: nota, tipo: 'conflito', manter: 'novo' });
    expect([cel.ciclo.acabou(nota), await cel.guardado(nota)]).toEqual([false, 'Só aqui.']);
    await cel.ciclo.responder(cel.pergunta(), 'manter');
    expect(cel.mantidos).toEqual([{ texto: 'Só aqui.', de: nota }]);
    expect([cel.ciclo.acabou(nota), cel.ciclo.perguntas()]).toEqual([true, []]);
    await cel.ciclo.recusou(await recusada(outra));
    await cel.ciclo.responder(cel.pergunta(), 'apagar');
    await cel.ciclo.recusou(await recusada(outra));
    expect([cel.ciclo.acabou(outra), cel.ciclo.perguntas(), cel.mantidos.length]).toEqual([true, [], 1]);
  });
});

describe('trocar um documento por outro (converter, trancar, mudar de capítulo)', () => {
  it('o que outro aparelho escreveu no antigo sem ver a troca vira uma cópia ao lado do sucessor, sem perguntar', async () => {
    const [pc, cel, tab] = [await aparelho('pc'), await aparelho('cel'), await aparelho('tab')];
    const [velha, nova] = [novoId(), novoId()];
    await pc.escrever(velha, 'Um.');
    await juntar(pc, cel, tab);
    await cel.escrever(velha, ' Sem internet.');
    await pc.escrever(nova, 'Um.');
    await pc.ciclo.trocar(velha, nova, 'A nota');
    await juntar(pc, tab, cel);
    expect(cel.resgates).toEqual([{ texto: 'Um. Sem internet.', de: velha, sucessor: nova }]);
    expect([await cel.cientes(velha), await tab.cientes(velha)]).toEqual([['resgatou'], ['escondeu']]);
    for (const a of [pc, cel, tab]) {
      expect(a.ciclo.estado(velha), a.nome).toMatchObject({ estado: 'lixeira', motivo: 'trocado', sucessor: nova });
      // a troca não é um apagar: não aparece na lixeira nem pergunta
      expect([a.indice.lixeira(), a.ciclo.perguntas(), a.ciclo.acabou(nova)], a.nome).toEqual([[], [], false]);
    }
    await juntar(pc, tab, cel);
    expect(cel.resgates).toHaveLength(1);
  });

  it('a queda no meio do resgate: tenta de novo, e o ciente só sai depois da cópia', async () => {
    const [pc, cel] = [await aparelho('pc'), await aparelho('cel')];
    const [velha, nova] = [novoId(), novoId()];
    await pc.escrever(velha, 'Um.');
    await juntar(pc, cel);
    await cel.escrever(velha, ' Dois.');
    await pc.escrever(nova, 'Um.');
    await pc.ciclo.trocar(velha, nova, 'N');
    cel.quebrado = 'aoResgatar';
    await passar(pc, cel);
    expect([cel.resgates, await cel.cientes(velha), await cel.guardado(velha)]).toEqual([[], [], 'Um. Dois.']);
    expect(cel.falhas[0]).toContain('queda em aoResgatar');
    cel.quebrado = null;
    await cel.ciclo.conferir();
    expect([cel.resgates.length, await cel.cientes(velha)]).toEqual([1, ['resgatou']]);
  });
});

// --- 5. o espaço inteiro ---------------------------------------------------------------------------------------------

describe('apagar o espaço inteiro (a história, o mundo)', () => {
  /** Uma história de dois capítulos: a Bia (coautora) escreveu no segundo; o Caio só comenta. */
  async function historia() {
    const [pc, cel, bia, caio] = [await aparelho('pc'), await aparelho('cel'), await aparelho('bia'), await aparelho('caio')];
    const [c1, c2] = [novoId(), novoId()];
    await pc.escrever(c1, 'Capítulo um.');
    await juntar(pc, cel, bia, caio);
    await bia.escrever(c2, 'Capítulo dois, da Bia.');
    await juntar(pc, cel, bia, caio);
    return { pc, cel, bia, caio, c1, c2 };
  }

  it('a coautora pode guardar uma cópia; quem comenta e os outros aparelhos da dona não são perguntados', async () => {
    const { pc, cel, bia, caio, c1, c2 } = await historia();
    const biaCel = await aparelho('biaCel');
    await juntar(bia, biaCel, pc);
    await pc.ciclo.apagarEspaco('A ponte');
    await juntar(pc, cel, bia, caio);
    for (const a of [pc, cel, bia, caio]) {
      expect([a.ciclo.estadoDoEspaco().estado, a.ciclo.acabou(c1), a.ciclo.acabou(c2)], a.nome).toEqual(['lixeira', true, true]);
      expect((await a.abrir(c1)).fim, a.nome).toMatchObject({ espaco: true, nome: 'A ponte' });
      expect(a.falhas, a.nome).toEqual([]);
    }
    for (const a of [pc, cel, caio]) expect(a.ciclo.perguntas(), a.nome).toEqual([]);
    expect(pc.indice.lixeira()).toMatchObject([{ doc: RESERVADO, nome: 'A ponte' }]);
    const p = bia.pergunta();
    expect(p).toMatchObject({ doc: RESERVADO, tipo: 'perguntar-copia', manter: null, nome: 'A ponte' });
    await expect(bia.ciclo.responder(p, 'manter')).rejects.toThrow(RangeError);
    await expect(bia.ciclo.restaurarEspaco()).rejects.toThrow('sincronia: sem-permissao');
    // a cópia que falha deixa a pergunta aberta e o conteúdo no lugar
    bia.quebrado = 'aoGuardarCopia';
    await expect(bia.ciclo.responder(p, 'copia')).rejects.toThrow('queda');
    expect([bia.ciclo.perguntas().length, await bia.cientes(RESERVADO)]).toEqual([1, []]);
    bia.quebrado = null;
    await bia.ciclo.responder(p, 'copia');
    expect(bia.copias).toEqual([{ [c1]: 'Capítulo um.', [c2]: 'Capítulo dois, da Bia.' }]);
    expect([bia.ciclo.perguntas(), await bia.cientes(RESERVADO)]).toEqual([[], ['copia']]);
    // o outro aparelho dela já sabe a resposta
    await juntar(pc, bia, biaCel);
    expect([biaCel.ciclo.acabou(c2), biaCel.ciclo.perguntas(), biaCel.copias]).toEqual([true, [], []]);
    // 48 h depois, sai tudo de quem já tratou
    for (const a of [pc, cel, bia, caio]) {
      a.hora += 49 * HORA;
      await a.ciclo.conferir();
      expect([await a.armazem.pedacos(c1), await a.armazem.pedacos(c2), a.falhas], a.nome).toEqual([[], [], []]);
    }
    await bia.ciclo.conferir();
    expect(bia.copias).toHaveLength(1);
  });

  it('quantas pessoas escreveram: conta quem pode guardar a cópia, não quem comenta nem a própria dona', async () => {
    const { pc, bia, c1 } = await historia();
    expect(await pc.ciclo.escritores()).toEqual([bia.pessoa]);
    // um espaço em que só a dona escreveu
    const so = await aparelho('tab');
    await passar(pc, so, (e) => e.doc === c1);
    expect(await so.ciclo.escritores()).toEqual([]);
  });

  it('AP-5: quem já foi coautor guarda a cópia, qualquer que seja o papel de agora; quem só comentou, não', async () => {
    const { pc, bia, caio, c1, c2 } = await historia();
    await caio.abrir(c1);
    for (const papel of ['leitor', 'comentador'] as const) {
      for (const a of [pc, bia]) a.porteiro.definirPapel(PESSOAS.bia.endereco, papel);
      expect(await pc.ciclo.escritores(), papel).toEqual([bia.pessoa]);
    }
    await pc.ciclo.apagarEspaco('A ponte');
    await juntar(pc, bia, caio);
    expect(caio.ciclo.perguntas()).toEqual([]);
    expect(bia.pergunta().tipo).toBe('perguntar-copia');
    await bia.ciclo.responder(bia.pergunta(), 'copia');
    expect(bia.copias).toEqual([{ [c1]: 'Capítulo um.', [c2]: 'Capítulo dois, da Bia.' }]);
    // hoje ela só comenta e não manda ciente, mas não é perguntada de novo, e o conteúdo sai com as 48 h
    expect(await bia.cientes(RESERVADO)).toEqual([]);
    await bia.ciclo.conferir();
    bia.hora += 49 * HORA;
    await bia.ciclo.conferir();
    expect([bia.ciclo.perguntas(), bia.copias.length, await bia.armazem.pedacos(c2)]).toEqual([[], 1, []]);
  });

  it('AP-5: a coautora que virou leitora, com texto que não subiu: pergunta uma vez, e "Deixar apagar" basta', async () => {
    const { pc, bia, c2 } = await historia();
    await bia.escrever(c2, ' No trem.');
    for (const a of [pc, bia]) a.porteiro.definirPapel(PESSOAS.bia.endereco, 'leitor');
    await pc.ciclo.apagarEspaco('A ponte');
    await passar(pc, bia);
    await bia.ciclo.responder(bia.pergunta(), 'deixar');
    await bia.ciclo.conferir();
    expect(bia.ciclo.perguntas()).toEqual([]);
  });

  it('AP-5: num documento só, ela pergunta, e "Manter" faz um documento novo, porque hoje ela não pode restaurar', async () => {
    const { pc, bia, c2 } = await historia();
    await bia.escrever(c2, ' No trem.');
    for (const a of [pc, bia]) a.porteiro.definirPapel(PESSOAS.bia.endereco, 'leitor');
    await pc.ciclo.apagar([{ doc: c2, nome: 'Dois' }]);
    await passar(pc, bia);
    expect(bia.pergunta()).toMatchObject({ doc: c2, tipo: 'conflito', manter: 'novo' });
    await bia.ciclo.responder(bia.pergunta(), 'manter');
    expect(bia.mantidos).toEqual([{ texto: 'Capítulo dois, da Bia. No trem.', de: c2 }]);
  });

  it('AP-5: conta também o que ela escreveu num aparelho que já saiu da conta', async () => {
    const { pc, bia, c2 } = await historia();
    const biaCel = await aparelho('biaCel');
    await juntar(pc, biaCel);
    const fora = revogarAparelho(PESSOAS.bia, bia.identidade.endereco);
    for (const a of [pc, biaCel]) expect(a.porteiro.revogar(fora)).toBe(true);
    expect(await pc.ciclo.escritores()).toEqual([bia.pessoa]);
    await pc.ciclo.apagarEspaco('A ponte');
    await passar(pc, biaCel);
    expect(biaCel.pergunta().tipo).toBe('perguntar-copia');
    await biaCel.ciclo.responder(biaCel.pergunta(), 'copia');
    expect(biaCel.copias[0]?.[c2]).toBe('Capítulo dois, da Bia.');
  });

  it('AP-5: o aparelho que perdeu a própria cadeia não manda um ciente que repetiria um número', async () => {
    const { pc, bia, c2 } = await historia();
    await pc.ciclo.apagar([{ doc: c2, nome: 'Dois' }]);
    // o documento tinha saído deste aparelho, e só o fim chega
    await (bia.abertos.get(c2) as Documento).fechar();
    bia.abertos.delete(c2);
    await bia.armazem.apagarDocumento(c2);
    await passar(pc, bia, (e) => e.doc !== c2 || e.tipo === 'fim');
    expect([bia.ciclo.acabou(c2), bia.ciclo.perguntas(), await bia.cientes(c2)]).toEqual([true, [], []]);
    await juntar(pc, bia);
    expect([await bia.cientes(c2), await pc.armazem.provas()]).toEqual([['escondeu'], []]);
  });

  it('AP-5: os acabados de quem quer que seja, com o lote, e o que só acompanha outro', async () => {
    const { pc, bia, c1, c2 } = await historia();
    const fios = novoId();
    await pc.escrever(fios, 'Comentário.');
    await juntar(pc, bia);
    bia.semPergunta.add(fios);
    await bia.escrever(fios, ' Outro.');
    await pc.ciclo.apagar([{ doc: c2, nome: 'Dois' }, { doc: fios, nome: 'Dois', junto: true }]);
    await juntar(pc, bia);
    // a Bia comentou depois, e mesmo assim não é perguntada
    expect([bia.ciclo.acabou(fios), bia.ciclo.perguntas()]).toEqual([true, []]);
    expect(pc.indice.lixeira().map((x) => [x.doc, x.junto]).sort()).toEqual([[c2, undefined], [fios, true]].sort());
    const dela = bia.ciclo.acabados();
    expect(dela.map((x) => [x.doc, x.estado, x.motivo, x.nome, x.pessoa]).sort()).toEqual([[c2, 'lixeira', 'apagado', 'Dois', pc.pessoa], [fios, 'lixeira', 'apagado', 'Dois', pc.pessoa]].sort());
    expect(new Set(dela.map((x) => x.lote)).size).toBe(1);
    // apagar de vez o que outra pessoa apagou só o tira da vista desta; quem apagou ainda restaura
    await bia.ciclo.apagarDeVez([c2, fios]);
    expect([bia.ciclo.acabados(), pc.ciclo.acabados().length]).toEqual([[], 2]);
    await pc.ciclo.restaurar([c2, fios]);
    await juntar(pc, bia);
    expect([bia.ciclo.acabou(c2), await pc.guardado(fios), bia.ciclo.acabou(c1)]).toEqual([false, 'Comentário. Outro.', false]);
  });

  it('o aparelho novo só recebe a base: quem escreveu continua contando, e a coautora continua podendo guardar a cópia', async () => {
    const { pc, bia, c2 } = await historia();
    const base = await (await pc.abrir(c2)).fazerBase();
    const soABase = (e: Envelope) => e.doc !== c2 || e.id === base?.id;
    const [tab, biaCel] = [await aparelho('tab'), await aparelho('biaCel')];
    await passar(pc, tab, soABase);
    expect([await tab.guardado(c2), await tab.ciclo.escritores()]).toEqual(['Capítulo dois, da Bia.', [bia.pessoa]]);
    await passar(pc, biaCel, soABase);
    await pc.ciclo.apagarEspaco('A ponte');
    await passar(pc, biaCel, soABase);
    expect(biaCel.pergunta().tipo).toBe('perguntar-copia');
  });

  it('enquanto a coautora não responde, ela guarda tudo, mesmo passadas as 48 h', async () => {
    const { pc, bia, c1, c2 } = await historia();
    await pc.ciclo.apagarEspaco('A ponte');
    await juntar(pc, bia);
    bia.hora += 400 * HORA;
    await bia.ciclo.conferir();
    expect([bia.ciclo.estadoDoEspaco().estado, await bia.guardado(c1), await bia.guardado(c2)]).toEqual(['definitivo', 'Capítulo um.', 'Capítulo dois, da Bia.']);
    await bia.ciclo.responder(bia.pergunta(), 'deixar');
    expect([await bia.cientes(RESERVADO), await bia.armazem.pedacos(c1), await bia.armazem.pedacos(c2)]).toEqual([['apagou'], [], []]);
  });

  it('a dona restaura: volta para todos, a pergunta da coautora some, e quem já tinha limpado recebe tudo de novo', async () => {
    const { pc, cel, bia, caio, c1, c2 } = await historia();
    await pc.ciclo.apagarEspaco('A ponte');
    await juntar(pc, cel, bia, caio);
    caio.hora += 49 * HORA;
    await caio.ciclo.conferir();
    expect(await caio.armazem.pedacos(c1)).toEqual([]);
    await cel.ciclo.restaurarEspaco();
    await juntar(pc, cel, bia, caio);
    for (const a of [pc, cel, bia, caio]) {
      expect([a.ciclo.estadoDoEspaco().estado, a.ciclo.acabou(c1), a.ciclo.perguntas()], a.nome).toEqual(['vivo', false, []]);
      expect([await a.guardado(c1), await a.guardado(c2)], a.nome).toEqual(['Capítulo um.', 'Capítulo dois, da Bia.']);
      expect(a.indice.lixeira(), a.nome).toEqual([]);
    }
    await bia.escrever(c2, ' Mais.');
    await juntar(pc, bia);
    expect(await pc.guardado(c2)).toBe('Capítulo dois, da Bia. Mais.');
  });

  it('outro aparelho da dona escreveu sem internet: ele pergunta uma vez, pelo espaço inteiro, e Manter desfaz para todos', async () => {
    const { pc, cel, bia, c1, c2 } = await historia();
    await cel.escrever(c1, ' No ônibus.');
    const novo = novoId();
    await cel.escrever(novo, 'Um capítulo que ninguém viu.');
    await pc.ciclo.apagarEspaco('A ponte');
    await passar(pc, cel);
    expect(cel.pergunta()).toMatchObject({ doc: RESERVADO, tipo: 'conflito', manter: 'restaurar' });
    await cel.ciclo.responder(cel.pergunta(), 'manter');
    await juntar(pc, cel, bia);
    expect([pc.ciclo.acabou(c1), await pc.guardado(c1), await pc.guardado(novo), await bia.guardado(c2)]).toEqual([false, 'Capítulo um. No ônibus.', 'Um capítulo que ninguém viu.', 'Capítulo dois, da Bia.']);
  });

  it('o mesmo depois das 48 h: Manter guarda uma cópia do espaço, sem o que já estava na lixeira', async () => {
    const { pc, cel, c1, c2 } = await historia();
    await pc.ciclo.apagar([{ doc: c2, nome: 'Dois' }]);
    await juntar(pc, cel);
    await cel.escrever(c1, ' No ônibus.');
    await pc.ciclo.apagarEspaco('A ponte');
    await passar(pc, cel);
    cel.hora += 49 * HORA;
    await cel.ciclo.conferir();
    expect(cel.pergunta().manter).toBe('novo');
    await cel.ciclo.responder(cel.pergunta(), 'manter');
    expect(cel.copias).toEqual([{ [c1]: 'Capítulo um. No ônibus.' }]);
    expect([await cel.armazem.pedacos(c1), await cel.cientes(RESERVADO)]).toEqual([[], ['novo']]);
    // limpo, ele não pede o conteúdo de volta na conferência seguinte: só a volta do espaço o traz (AP-6)
    await cel.ciclo.conferir();
    await cel.ciclo.conferir();
    expect((await cel.armazem.info(c1))?.ciclo?.limpo).toBe(true);
  });

  it('a dona não alcança o que é de outro espaço da coautora, nem citando no fim, nem pondo na lista do app', async () => {
    const [pc, bia] = [await aparelho('pc'), await aparelho('bia')];
    const cena = novoId();
    await pc.escrever(cena, 'A cena.');
    // duas notas só da Bia, no mesmo armazém
    const [citada, listada] = [novoId(false), novoId(false)];
    for (const d of [citada, listada]) await bia.escrever(d, 'Só meu.');
    await juntar(pc, bia);
    // a dona sabe os ids. Uma ela põe na lista do espaço, onde as chaves são outras
    await (bia.abertos.get(listada) as Documento).fechar();
    bia.abertos.delete(listada);
    chaves.set(listada, novaChaveDeDocumento(listada));
    doEspaco.add(listada);
    // trocada por outra: sem a conferência, o "resgate" levaria a nota para dentro da história
    await (await pc.abrir(listada)).fazerFim({ motivo: 'trocado', sucessor: cena, nome: '' });
    await juntar(pc, bia);
    expect([bia.ciclo.acabou(listada), bia.resgates, bia.ciclo.perguntas()]).toEqual([true, [], []]);
    // e o espaço apagado, citando as duas com o número e a prova certos
    const retrato = async (d: string) => {
      const m = (await bia.armazem.ultimo(d, bia.identidade.endereco)) as { seq: number; id: string };
      return { [bia.identidade.endereco]: visto(m.seq, provaDe(m.id)) };
    };
    await (pc.ciclo.reservado as Documento).fazerFim({ motivo: 'apagado', nome: 'H', documentos: new Map([[cena, {}], [citada, await retrato(citada)], [listada, await retrato(listada)]]) });
    await pc.ciclo.atualizar();
    await juntar(pc, bia);
    bia.hora += 49 * HORA;
    for (const p of bia.ciclo.perguntas()) await bia.ciclo.responder(p, 'copia');
    await bia.ciclo.conferir();
    expect(bia.copias.flatMap((c) => Object.keys(c)).filter((d) => d !== cena)).toEqual([]);
    expect([await bia.guardado(cena), await bia.guardado(citada), await bia.guardado(listada)]).toEqual(['', 'Só meu.', 'Só meu.']);
  });

  it('o documento reservado não leva texto, e o fim de um espaço não vale em outro', async () => {
    const { pc, cel } = await historia();
    const reservado = pc.ciclo.reservado as Documento;
    expect(() => reservado.mudar(() => undefined)).toThrow('sincronia: sem-permissao');
    reservado.y.getText('t').insert(0, 'x');
    reservado.presenca.definir({ cursor: 1 });
    await reservado.descarregar();
    expect(await pc.armazem.registros(RESERVADO)).toEqual([]);
    await expect(reservado.fazerBase()).rejects.toThrow('sincronia: sem-permissao');
    await pc.ciclo.apagarEspaco('A ponte');
    const fim = (await pc.armazem.registros(RESERVADO))[0]?.bytes as Uint8Array;
    const outro = await Documento.abrir({ id: docDoEspaco('outro-espaco'), tipo: 'espaco', armazem: cel.armazem, identidade: cel.identidade, chaveiro: cel.chaveiro(RESERVADO), porteiro: cel.porteiro });
    expect(recusas(await outro.receber([fim]))).toEqual(['outro-documento']);
    await outro.fechar();
  });
});

describe('ao acaso: nada que alguém escreveu some sem que alguém o tenha visto e apagado', () => {
  /** Sorteio com semente (mulberry32): a sequência que falhar se repete pelo número dela. */
  function sorteio(semente: number) {
    let x = semente >>> 0;
    const n = () => {
      x = (x + 0x6d2b79f5) >>> 0;
      let t = x;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32;
    };
    return { ate: (m: number) => Math.floor(n() * m), um: <T,>(l: readonly T[]) => l[Math.floor(n() * l.length)] as T };
  }

  const SEMENTES = Number(process.env['EKFRASE_CICLO_SEMENTES'] ?? 12);
  const DESDE = Number(process.env['EKFRASE_CICLO_DESDE'] ?? 1);
  const PASSOS = 40;

  it(`${SEMENTES} histórias de ${PASSOS} passos, com três aparelhos da dona e a coautora`, { timeout: 600_000 }, async () => {
    for (let semente = DESDE; semente < DESDE + SEMENTES; semente++) {
      const { ate, um } = sorteio(semente);
      const todos = [await aparelho('pc'), await aparelho('cel'), await aparelho('tab'), await aparelho('bia')];
      const docs = [novoId(), novoId()];
      /** Os pedaços de texto que quem apagou tinha à vista (ou de que a pessoa abriu mão ao responder). */
      const vistos = new Set<string>();
      const escritos: Array<{ t: string; doc: string; de: Aparelho }> = [];
      const passos: string[] = [];
      const tokens = (texto: string) => texto.match(/\[\d+\]/g) ?? [];
      const ver = async (a: Aparelho, ds: readonly string[]) => {
        for (const d of ds) for (const t of tokens(await a.guardado(d))) vistos.add(t);
      };
      const conferir = async () => {
        for (const { t, doc, de } of escritos) {
          if (vistos.has(t)) continue;
          const lugares = [await de.guardado(doc), ...de.mantidos.map((m) => m.texto), ...de.resgates.map((m) => m.texto), ...de.copias.flatMap((c) => Object.values(c))];
          if (!lugares.some((l) => l.includes(t))) throw new Error(`semente ${semente}: ${t}, escrito no ${de.nome}, sumiu\n${passos.join('\n')}`);
        }
      };
      for (let i = 0; i < PASSOS; i++) {
        const a = um(todos);
        const doc = um(docs);
        const acao = ate(20);
        if (acao < 6) {
          if (a.ciclo.acabou(doc)) continue;
          const t = `[${semente * 1000 + i}]`;
          passos.push(`${a.nome} escreve ${t} em ${doc.slice(-2)}`);
          await a.escrever(doc, t);
          escritos.push({ t, doc, de: a });
        } else if (acao < 13) {
          const b = um(todos.filter((x) => x !== a));
          // às vezes só uma parte chega, fora de ordem
          const parte = ate(3) === 0;
          passos.push(`${a.nome} manda ${parte ? 'uma parte ' : ''}a ${b.nome}`);
          await passar(a, b, parte ? () => ate(2) === 0 : undefined);
        } else if (acao < 15) {
          if (a.ciclo.acabou(doc) || !(await a.documentos()).includes(doc)) continue;
          passos.push(`${a.nome} apaga ${doc.slice(-2)}`);
          await a.ciclo.apagar([{ doc, nome: 'N' }]);
          await ver(a, [doc]);
        } else if (acao === 15) {
          if (a.quem !== 'ana' || a.ciclo.acabou(RESERVADO)) continue;
          passos.push(`${a.nome} apaga o espaço`);
          await a.ciclo.apagarEspaco('Tudo');
          await ver(a, docs);
        } else if (acao < 18) {
          const doQue = a.ciclo.perguntas();
          if (doQue.length > 0) {
            const p = um(doQue);
            const r = p.tipo === 'conflito' ? um(['manter', 'manter', 'apagar'] as const) : um(['copia', 'copia', 'deixar'] as const);
            passos.push(`${a.nome} responde ${r} (${p.doc === RESERVADO ? 'espaço' : p.doc.slice(-2)})`);
            if (r === 'apagar' || r === 'deixar') await ver(a, p.doc === RESERVADO ? docs : [p.doc]);
            await a.ciclo.responder(p, r);
          } else {
            const naLixeira = [RESERVADO, doc].find((d) => a.ciclo.estado(d).estado === 'lixeira' && a.ciclo.pode('volta', d));
            if (!naLixeira || (naLixeira !== RESERVADO && a.ciclo.acabou(RESERVADO))) continue;
            passos.push(`${a.nome} restaura ${naLixeira === RESERVADO ? 'o espaço' : naLixeira.slice(-2)}`);
            await a.ciclo.restaurar([naLixeira]);
          }
        } else {
          passos.push(`${a.nome}: passam horas`);
          a.hora += (1 + ate(30)) * HORA;
          await a.ciclo.conferir();
        }
        await conferir();
      }
      // no fim todos se encontram: os aparelhos concordam sobre o que acabou, e o que está vivo é igual em todos
      await juntar(...todos).catch((e: Error) => {
        throw new Error(`semente ${semente}: ${e.message}\n${passos.join('\n')}`);
      });
      await conferir();
      const retrato = (a: Aparelho) => docs.map((d) => a.ciclo.acabou(d));
      for (const a of todos.slice(1)) expect(retrato(a), `semente ${semente}, ${a.nome}\n${passos.join('\n')}`).toEqual(retrato(todos[0] as Aparelho));
      for (const d of docs) {
        if (todos[0]?.ciclo.acabou(d)) continue;
        const textos = await Promise.all(todos.map(async (a) => tokens(await a.guardado(d)).sort().join('')));
        expect(new Set(textos).size, `semente ${semente}, ${d.slice(-2)}: ${textos.join(' | ')}\n${passos.join('\n')}`).toBe(1);
      }
      for (const a of todos) expect(a.falhas, `semente ${semente}, ${a.nome}`).toEqual([]);
      for (const a of vivos.splice(0)) await a.fechar();
    }
  });
});

// --- 6. duas abas ----------------------------------------------------------------------------------------------------

describe('duas abas do mesmo aparelho', () => {
  it('apagar numa aba fecha o documento na outra; o texto que a outra digitava não some', async () => {
    const memoria = new Memoria();
    const canal = () => canalDoNavegador('ciclo-duas-abas');
    const [a, b] = [await aparelho('pc', { armazem: new ArmazemMemoria(memoria), canal: canal() }), await aparelho('pc', { armazem: new ArmazemMemoria(memoria), canal: canal(), agrupar: 60_000 })];
    const nota = novoId();
    await a.escrever(nota, 'Um.');
    const naOutra = await b.abrir(nota);
    expect(naOutra.y.getText('t').toString()).toBe('Um.');
    naOutra.mudar((y) => y.getText('t').insert(3, ' Na outra aba.'));
    await a.ciclo.apagar([{ doc: nota, nome: 'N' }]);
    await vi.waitFor(() => expect([naOutra.fim?.nome, b.ciclo.acabou(nota)]).toEqual(['N', true]));
    await b.ciclo.conferir();
    // o que a outra aba tinha por gravar entrou, passa do retrato, e a pessoa decide
    expect(await b.guardado(nota)).toBe('Um. Na outra aba.');
    expect(b.pergunta()).toMatchObject({ doc: nota, tipo: 'conflito' });
    await b.ciclo.responder(b.pergunta(), 'manter');
    await vi.waitFor(() => expect([a.ciclo.acabou(nota), a.abertos.get(nota)?.fim]).toEqual([false, null]));
    await vi.waitFor(() => expect(a.abertos.get(nota)?.y.getText('t').toString()).toBe('Um. Na outra aba.'));
  });

  it('o fim do espaço chega aos documentos abertos na outra aba', async () => {
    const memoria = new Memoria();
    const canal = () => canalDoNavegador('ciclo-espaco-abas');
    const [a, b] = [await aparelho('pc', { armazem: new ArmazemMemoria(memoria), canal: canal() }), await aparelho('pc', { armazem: new ArmazemMemoria(memoria), canal: canal() })];
    const nota = novoId();
    await a.escrever(nota, 'Um.');
    const naOutra = await b.abrir(nota);
    await a.ciclo.apagarEspaco('Tudo');
    await vi.waitFor(() => expect([naOutra.fim?.espaco, naOutra.podeEscrever]).toEqual([true, false]));
    await a.ciclo.restaurarEspaco();
    await vi.waitFor(() => expect([naOutra.fim, naOutra.podeEscrever]).toEqual([null, true]));
  });
});

// --- 7. a cópia ------------------------------------------------------------------------------------------------------

describe('copiarDocumento', () => {
  it('recria mapas, listas, texto com formato e XML, com clientes só deste aparelho', async () => {
    const [pc, bia] = [await aparelho('pc'), await aparelho('bia')];
    const nota = novoId();
    const d = await bia.abrir(nota);
    d.mudar((y) => {
      const m = y.getMap('ficha');
      m.set('titulo', 'A ponte');
      m.set('n', 3);
      const dentro = new Y.Map<unknown>();
      dentro.set('cor', '#aabbcc');
      const lista = new Y.Array<unknown>();
      lista.push(['a', { b: 1 }]);
      dentro.set('lista', lista);
      m.set('dentro', dentro);
      m.set('some', 1);
      m.delete('some');
      y.getArray('ordem').push(['c1', 'c2']);
      y.getText('t').insert(0, 'negrito e normal');
      y.getText('t').format(0, 7, { bold: true });
      const p = new Y.XmlElement('paragraph');
      p.setAttribute('largura', '3');
      p.insert(0, [new Y.XmlText('Olá')]);
      y.getXmlFragment('rico').insert(0, [p]);
      y.getMap('vazio');
    });
    await d.descarregar();
    await juntar(pc, bia);
    // o PC lê do armazém, sem que ninguém tenha dito o tipo das raízes
    const origem = new Y.Doc();
    for (const p of await pc.armazem.pedacos(nota)) Y.applyUpdate(origem, p.bytes);
    const copia = await pc.abrir(novoId(false));
    await copiarDocumento(origem, copia);
    expect(copia.y.getMap('ficha').toJSON()).toEqual({ titulo: 'A ponte', n: 3, dentro: { cor: '#aabbcc', lista: ['a', { b: 1 }] } });
    expect(copia.y.getArray('ordem').toJSON()).toEqual(['c1', 'c2']);
    expect(copia.y.getText('t').toDelta()).toEqual([{ insert: 'negrito', attributes: { bold: true } }, { insert: ' e normal' }]);
    expect(copia.y.getXmlFragment('rico').toString()).toBe('<paragraph largura="3">Olá</paragraph>');
    expect((await pc.armazem.clientes(copia.id)).map((c) => c.aparelho)).toEqual([pc.identidade.endereco]);
    // e a base da cópia sai (todo cliente dela tem sessão)
    await expect(copia.fazerBase()).resolves.toMatchObject({ tipo: 'base' });
    // a raiz com o tipo dito, quando o conteúdo não basta para saber
    const y = new Y.Doc();
    y.getXmlFragment('folha').insert(0, [new Y.XmlText('solto')]);
    const outra = await pc.abrir(novoId(false));
    await copiarDocumento(y, outra, { raizes: { folha: 'xml' } });
    expect(outra.y.getXmlFragment('folha').toString()).toBe('solto');
  });
});

// --- 8. pela rede ----------------------------------------------------------------------------------------------------

/** A ponte de mentira com as regras da AP-2 (§8): com um fim valendo, recusa o que passa do retrato. */
class Nuvem {
  readonly guardados: Envelope[] = [];
  readonly pedidos: string[] = [];
  definitivos = new Set<string>();
  /** Os fins que a nuvem ainda não entrega (o cursor de alguém passou por cima, ou ela esconde). */
  escondidos = new Set<string>();
  /** A de antes: não conhece os tipos novos e apaga sem fim. */
  apagados = new Set<string>();
  semRede = new Set<string>();
  pedaco = 1 << 20;
  readonly #chegando = new Map<string, Uint8Array[]>();

  #fins(doc: string): Envelope[] {
    const doDoc = this.guardados.filter((e) => e.doc === doc);
    const desfeitos = new Set(doDoc.flatMap((e) => (e.claro?.tipo === 'volta' ? [e.claro.fim] : [])));
    return doDoc.filter((e) => e.tipo === 'fim' && !desfeitos.has(e.id));
  }
  /** As 48 h do fim passaram: o conteúdo do documento sai, e a nuvem passa a dizer. */
  passaram(doc: string): void {
    for (const f of this.#fins(doc)) this.definitivos.add(f.id);
    // o contador da ponte nunca volta: o conteúdo deixa de ser entregue, sem mexer no lugar dos outros
    for (const e of this.guardados) if (e.doc === doc && !ehDoCiclo(e.tipo)) this.escondidos.add(e.id);
  }
  #retrato(doc: string, aparelho: string): number | null {
    const fins = [...this.#fins(doc), ...this.#fins(RESERVADO)];
    if (fins.length === 0) return null;
    return Math.max(...fins.map((f) => (f.claro?.tipo === 'fim' ? ((f.claro.retrato ?? f.claro.documentos?.get(doc) ?? {})[aparelho]?.seq ?? 0) : 0)));
  }
  #receber(b: Uint8Array): Record<string, unknown> {
    const e = lerEnvelope(b) as Envelope;
    if (this.guardados.some((x) => x.id === e.id)) return { r: 'repetido', id: e.id, ...(this.definitivos.has(e.id) ? { definitivo: true } : {}) };
    if (this.apagados.has(e.doc)) return { r: 'recusado', motivo: 'apagado' };
    if (e.claro?.tipo === 'volta' && this.definitivos.has(e.claro.fim)) return { r: 'recusado', motivo: 'definitivo' };
    const ate = ehDoCiclo(e.tipo) ? null : this.#retrato(e.doc, e.aparelho);
    if (ate !== null && e.seq > ate) return { r: 'recusado', motivo: 'fim', fim: [...this.#fins(e.doc), ...this.#fins(RESERVADO)].at(-1)?.id };
    this.guardados.push(e);
    return { r: 'aceito', id: e.id };
  }
  pedirDe(quem: Aparelho): PedirAPonte {
    return async (metodo, rota, corpo) => {
      if (this.semRede.has(quem.nome)) return { ok: false, erro: 'rede' };
      const r = rota.split('?')[0] as string;
      this.pedidos.push(`${quem.nome} ${metodo} ${r}`);
      if (r === 'docs/fronteira') {
        const docs = new Map<string, Map<string, number[]>>();
        for (const e of this.guardados) {
          const m = docs.get(e.doc) ?? new Map<string, number[]>();
          m.set(e.aparelho, [...(m.get(e.aparelho) ?? []), e.seq].sort((x, y) => x - y));
          docs.set(e.doc, m);
        }
        return {
          ok: true,
          docs: [...docs].map(([doc, m]) => ({ doc, aparelhos: [...m].map(([aparelho, s]) => ({ aparelho, ate: s.at(-1), n: s.length, ...(s.length < (s.at(-1) ?? 0) ? { seqs: s } : {}) })), bases: [], definitivo: this.#fins(doc).filter((f) => this.definitivos.has(f.id)).map((f) => f.id) })),
          ciclo: 1,
          mais: false,
          pedaco: this.pedaco,
          envelopes_por_pedido: 200,
          bytes_por_pedido: 4 << 20,
        };
      }
      if (r === 'docs/mudancas') {
        const desde = Number(new URLSearchParams(rota.split('?')[1]).get('desde'));
        return { ok: true, envelopes: this.guardados.slice(desde).filter((e) => e.tipo !== 'base' && !this.escondidos.has(e.id)).map((e) => ({ b: paraBase64url(e.bytes) })), cursor: this.guardados.length, mais: false, bases: [], definitivos: this.guardados.filter((e) => this.definitivos.has(e.id)).map((e) => ({ doc: e.doc, fim: e.id })) };
      }
      if (r === 'docs/presenca') return { ok: true, presenca: [] };
      if (r === 'docs/enviar') return { ok: true, resultados: (corpo as { envelopes: string[] }).envelopes.map((b) => this.#receber(doBase64url(b) as Uint8Array)) };
      if (r === 'docs/base' && metodo === 'POST') {
        const c = corpo as { id: string; parte: number; partes: number; b: string; tipo?: string };
        this.pedidos.push(`${quem.nome} em pedaços ${c.tipo ?? 'base'}`);
        const partes = this.#chegando.get(c.id) ?? [];
        partes[c.parte] = doBase64url(c.b) as Uint8Array;
        this.#chegando.set(c.id, partes);
        return partes.filter(Boolean).length < c.partes ? { ok: true, completa: false } : { ok: true, completa: true, ...this.#receber(juntos(...partes)) };
      }
      return { ok: false, erro: 'rota' };
    };
  }
  /** Os envelopes que o aparelho tem no documento e a nuvem não (os tipos). */
  tem = async (a: Aparelho, doc: string) => {
    const ids = new Set(this.guardados.map((e) => e.id));
    return (await a.armazem.registros(doc)).filter((r) => !ids.has(r.id)).map((r) => r.tipo);
  };
}

async function ligarNaRede(a: Aparelho, transportes: ConstructorParameters<typeof Sincronizador>[0]['transportes'], extra: Partial<ConstructorParameters<typeof Sincronizador>[0]> = {}): Promise<Recusa[]> {
  const recusadas: Recusa[] = [];
  a.sinc = new Sincronizador({
    armazem: a.armazem,
    abrir: (id) => (doEspaco.has(id) ? a.abrir(id) : Promise.resolve(null)),
    transportes,
    ciclo: (espaco) => (espaco === ESPACO ? a.ciclo : null),
    aoRecusar: (r) => recusadas.push(r),
    ...extra,
  });
  for (const d of a.abertos.values()) a.sinc.vigiar(d);
  await a.sinc.abrirEspaco(ESPACO, a.documentos);
  return recusadas;
}

describe('pela ponte: a recusa não conta como enviada', () => {
  async function naNuvem(...nomes: Nome[]) {
    const nuvem = new Nuvem();
    const pontes = new Map<Nome, TransportePonte>();
    const recusadas = new Map<Nome, Recusa[]>();
    const saida: Aparelho[] = [];
    for (const nome of nomes) {
      const a = await aparelho(nome);
      const t = new TransportePonte({ pedir: nuvem.pedirDe(a), eu: a.identidade.endereco, temConta: () => true, sozinho: 60_000, acompanhado: 20, depoisDoErro: 60_000 });
      pontes.set(nome, t);
      recusadas.set(nome, await ligarNaRede(a, [t]));
      saida.push(a);
    }
    const voltaPara = (nome: Nome) => {
      nuvem.semRede.delete(nome);
      pontes.get(nome)?.acordar();
    };
    return { nuvem, pontes, recusadas, voltaPara, aparelhos: saida };
  }

  it('o que o celular escreveu sem internet é recusado, ele pergunta, e a volta manda tudo de novo', async () => {
    const { nuvem, recusadas, voltaPara, pontes, aparelhos } = await naNuvem('pc', 'cel');
    const [pc, cel] = aparelhos as [Aparelho, Aparelho];
    const nota = novoId();
    await pc.escrever(nota, 'Um.');
    await vi.waitFor(async () => expect(await nuvem.tem(pc, nota)).toEqual([]));
    voltaPara('cel');
    await vi.waitFor(async () => expect(await cel.guardado(nota)).toBe('Um.'));
    nuvem.semRede.add('cel');
    await cel.escrever(nota, ' Sem internet.');
    await pc.ciclo.apagar([{ doc: nota, nome: 'N' }]);
    await vi.waitFor(async () => expect(await nuvem.tem(pc, nota)).toEqual([]));
    voltaPara('cel');
    await vi.waitFor(() => expect(cel.pergunta()).toMatchObject({ doc: nota, tipo: 'conflito', manter: 'restaurar' }));
    expect(recusadas.get('cel')).toMatchObject([{ de: 'ponte', espaco: ESPACO, doc: nota, motivo: 'fim' }]);
    expect(await nuvem.tem(cel, nota)).toEqual(['atualizacao']);
    // não fica tentando a cada volta
    const antes = nuvem.pedidos.filter((p) => p === 'cel POST docs/enviar').length;
    pontes.get('cel')?.acordar();
    await vi.waitFor(() => expect(nuvem.pedidos.filter((p) => p === 'cel GET docs/mudancas').length).toBeGreaterThan(1));
    expect(nuvem.pedidos.filter((p) => p === 'cel POST docs/enviar').length).toBe(antes);

    await cel.ciclo.responder(cel.pergunta(), 'manter');
    await vi.waitFor(async () => expect(await nuvem.tem(cel, nota)).toEqual([]));
    voltaPara('pc');
    await vi.waitFor(async () => expect(await pc.guardado(nota)).toBe('Um. Sem internet.'));
    expect(pc.ciclo.acabou(nota)).toBe(false);
  });

  it('a mudança grande, que sobe como base em pedaços, também é recusada sem contar como enviada nem como falha', async () => {
    const { nuvem, voltaPara, recusadas, pontes, aparelhos } = await naNuvem('pc', 'cel');
    const [pc, cel] = aparelhos as [Aparelho, Aparelho];
    const nota = novoId();
    await pc.escrever(nota, 'Um.');
    await vi.waitFor(async () => expect(await nuvem.tem(pc, nota)).toEqual([]));
    voltaPara('cel');
    await vi.waitFor(async () => expect(await cel.guardado(nota)).toBe('Um.'));
    nuvem.semRede.add('cel');
    nuvem.pedaco = 4096;
    // um texto que não se comprime
    const grande = Array.from(crypto.getRandomValues(new Uint16Array(9000)), (x) => String.fromCharCode(0x4e00 + (x % 20000))).join('');
    await cel.escrever(nota, grande);
    await pc.ciclo.apagar([{ doc: nota, nome: 'N' }]);
    await vi.waitFor(async () => expect(await nuvem.tem(pc, nota)).toEqual([]));
    voltaPara('cel');
    await vi.waitFor(() => expect(cel.pergunta()).toMatchObject({ doc: nota, manter: 'restaurar' }));
    expect(new Set(recusadas.get('cel')?.map((r) => r.motivo))).toEqual(new Set(['fim']));
    expect(pontes.get('cel')?.progresso().naoSubiram).toBe(0);
    await cel.ciclo.responder(cel.pergunta(), 'manter');
    // a base que cobre a mudança sobe, agora aceita
    await vi.waitFor(() => expect(nuvem.guardados.some((e) => e.doc === nota && e.tipo === 'base' && e.aparelho === cel.identidade.endereco)).toBe(true));
  });

  it('respondeu "Manter" sem internet: a volta vai antes do texto que ela libera', async () => {
    const { nuvem, voltaPara, recusadas, aparelhos } = await naNuvem('pc', 'cel');
    const [pc, cel] = aparelhos as [Aparelho, Aparelho];
    const nota = novoId();
    await pc.escrever(nota, 'Um.');
    await vi.waitFor(async () => expect(await nuvem.tem(pc, nota)).toEqual([]));
    voltaPara('cel');
    await vi.waitFor(async () => expect(await cel.guardado(nota)).toBe('Um.'));
    nuvem.semRede.add('cel');
    await cel.escrever(nota, ' Sem internet.');
    await pc.ciclo.apagar([{ doc: nota, nome: 'N' }]);
    await vi.waitFor(async () => expect(await nuvem.tem(pc, nota)).toEqual([]));
    // o fim chega por outro caminho (um pendrive), e a resposta é dada antes de a rede voltar
    await passar(pc, cel);
    await cel.ciclo.responder(cel.pergunta(), 'manter');
    voltaPara('cel');
    await vi.waitFor(async () => expect(await nuvem.tem(cel, nota)).toEqual([]));
    expect(recusadas.get('cel')).toEqual([]);
  });

  it('a nuvem diz que as 48 h passaram: a volta é recusada, e o texto fica num documento novo', async () => {
    const { nuvem, aparelhos } = await naNuvem('pc');
    const [pc] = aparelhos as [Aparelho];
    const nota = novoId();
    await pc.escrever(nota, 'Um.');
    await pc.ciclo.apagar([{ doc: nota, nome: 'N' }]);
    await vi.waitFor(async () => expect(await nuvem.tem(pc, nota)).toEqual([]));
    nuvem.definitivos.add(nuvem.guardados.find((e) => e.tipo === 'fim')?.id as string);
    await pc.ciclo.restaurar([nota]);
    await vi.waitFor(() => expect(pc.mantidos).toEqual([{ texto: 'Um.', de: nota }]));
    expect(pc.ciclo.estado(nota).estado).toBe('definitivo');
  });

  it('a nuvem conta as 48 h: o relógio do aparelho não vale, e com a palavra dela o conteúdo sai de todos', async () => {
    const { nuvem, voltaPara, aparelhos } = await naNuvem('pc', 'cel');
    const [pc, cel] = aparelhos as [Aparelho, Aparelho];
    expect(pc.sinc?.temNuvem).toBe(true);
    const nota = novoId();
    await pc.escrever(nota, 'Um.');
    await vi.waitFor(async () => expect(await nuvem.tem(pc, nota)).toEqual([]));
    voltaPara('cel');
    await vi.waitFor(async () => expect(await cel.guardado(nota)).toBe('Um.'));
    nuvem.semRede.add('cel');
    await pc.ciclo.apagar([{ doc: nota, nome: 'N' }]);
    await vi.waitFor(async () => expect(await nuvem.tem(pc, nota)).toEqual([]));
    pc.hora = T0 + 100 * HORA;
    await pc.ciclo.conferir();
    expect([pc.ciclo.estado(nota).estado, await pc.guardado(nota)]).toEqual(['lixeira', 'Um.']);
    nuvem.passaram(nota);
    voltaPara('pc');
    await vi.waitFor(async () => expect([pc.ciclo.estado(nota).estado, await pc.guardado(nota)]).toEqual(['definitivo', '']));
    // o celular ficou fora o tempo todo: o fim e o aviso de que ele é definitivo chegam juntos, e o aviso espera por ele
    voltaPara('cel');
    await vi.waitFor(async () => expect([cel.ciclo.estado(nota).estado, await cel.guardado(nota)]).toEqual(['definitivo', '']));
    expect(cel.ciclo.perguntas()).toEqual([]);
  });

  it('a recusa cita um fim que não está aqui: as mudanças são lidas de novo, e sem ele a mudança conta como não enviada', async () => {
    const { nuvem, pontes, voltaPara, aparelhos } = await naNuvem('pc', 'cel');
    const [pc, cel] = aparelhos as [Aparelho, Aparelho];
    const nota = novoId();
    await pc.escrever(nota, 'Um.');
    await vi.waitFor(async () => expect(await nuvem.tem(pc, nota)).toEqual([]));
    voltaPara('cel');
    await vi.waitFor(async () => expect(await cel.guardado(nota)).toBe('Um.'));
    nuvem.semRede.add('cel');
    await cel.escrever(nota, ' Sem internet.');
    await pc.ciclo.apagar([{ doc: nota, nome: 'N' }]);
    await vi.waitFor(async () => expect(await nuvem.tem(pc, nota)).toEqual([]));
    const fim = nuvem.guardados.find((e) => e.tipo === 'fim')?.id as string;
    nuvem.escondidos.add(fim);
    voltaPara('cel');
    await vi.waitFor(() => expect(pontes.get('cel')?.progresso().naoSubiram).toBe(1));
    expect([cel.ciclo.perguntas(), await cel.guardado(nota)]).toEqual([[], 'Um. Sem internet.']);
    // o fim aparece: vira a pergunta de sempre, e o aviso de que algo não subiu sai
    nuvem.escondidos.clear();
    nuvem.semRede.add('cel');
    pontes.get('cel')?.trocarDeNovo(ESPACO);
    voltaPara('cel');
    await vi.waitFor(() => expect(cel.pergunta()).toMatchObject({ doc: nota, tipo: 'conflito' }));
    await vi.waitFor(() => expect(pontes.get('cel')?.progresso().naoSubiram).toBe(0));
  });

  it('o fim de um espaço grande sobe em pedaços, como fim', async () => {
    const { nuvem, aparelhos } = await naNuvem('pc');
    const [pc] = aparelhos as [Aparelho];
    const docs = Array.from({ length: 12 }, () => novoId());
    for (const d of docs) await pc.escrever(d, 'x');
    await vi.waitFor(async () => expect((await Promise.all(docs.map((d) => nuvem.tem(pc, d)))).flat()).toEqual([]));
    nuvem.pedaco = 512;
    await pc.sinc?.abrirEspaco(ESPACO, pc.documentos);
    await pc.ciclo.apagarEspaco('A história');
    await vi.waitFor(() => expect(nuvem.guardados.find((e) => e.doc === RESERVADO)?.tipo).toBe('fim'));
    expect(nuvem.pedidos).toContain('pc em pedaços fim');
    expect(nuvem.pedidos).not.toContain('pc em pedaços atualizacao');
  });

  it('a ponte de antes apagou o documento: a pergunta aparece, e o texto continua aqui', async () => {
    const { nuvem, aparelhos } = await naNuvem('cel');
    const [cel] = aparelhos as [Aparelho];
    const nota = novoId();
    nuvem.apagados.add(nota);
    await cel.escrever(nota, 'Só aqui.');
    await vi.waitFor(() => expect(cel.pergunta()).toMatchObject({ doc: nota, manter: 'novo' }));
    expect([cel.ciclo.acabou(nota), await cel.guardado(nota), await nuvem.tem(cel, nota)]).toEqual([false, 'Só aqui.', ['atualizacao']]);
  });

  it('o fim do espaço anda pelo documento reservado, e a lixeira do espaço volta pela rede', async () => {
    const { nuvem, voltaPara, aparelhos } = await naNuvem('pc', 'bia');
    const [pc, bia] = aparelhos as [Aparelho, Aparelho];
    const [c1, c2] = [novoId(), novoId()];
    await pc.escrever(c1, 'Um.');
    await vi.waitFor(async () => expect(await nuvem.tem(pc, c1)).toEqual([]));
    voltaPara('bia');
    await vi.waitFor(async () => expect(await bia.guardado(c1)).toBe('Um.'));
    await bia.escrever(c2, 'Dois.');
    await vi.waitFor(async () => expect(await nuvem.tem(bia, c2)).toEqual([]));
    voltaPara('pc');
    await vi.waitFor(async () => expect(await pc.guardado(c2)).toBe('Dois.'));
    await pc.ciclo.apagarEspaco('A história');
    await vi.waitFor(() => expect(nuvem.guardados.some((e) => e.doc === RESERVADO && e.tipo === 'fim')).toBe(true));
    voltaPara('bia');
    await vi.waitFor(() => expect(bia.pergunta()).toMatchObject({ doc: RESERVADO, tipo: 'perguntar-copia' }));
    await pc.ciclo.restaurarEspaco();
    await vi.waitFor(() => expect(nuvem.guardados.some((e) => e.tipo === 'volta')).toBe(true));
    voltaPara('bia');
    await vi.waitFor(() => expect([bia.ciclo.acabou(c2), bia.ciclo.perguntas()]).toEqual([false, []]));
  });
});

describe('pelo pendrive, pelo par e entre as abas', () => {
  it('o pacote leva o fim, a volta e o ciente; sem o ciclo do app, o do espaço não entra em lugar nenhum', async () => {
    const [pc, cel] = [await aparelho('pc'), await aparelho('cel')];
    const [nota, outra] = [novoId(), novoId()];
    await pc.escrever(nota, 'Um.');
    await pc.escrever(outra, 'Outra.');
    await ligarNaRede(pc, [new TransportePacote()]);
    await ligarNaRede(cel, [new TransportePacote()]);
    const pacote = (a: Aparelho, nome: Nome) => (a.sinc as Sincronizador).levar({ app: 'notas', identidade: a.identidade, certificado: CERTS[nome], certificados: Object.values(CERTS), gravadoPor: 'teste@0.0.0' });
    await cel.sinc?.trazer(await pacote(pc, 'pc'));
    await cel.escrever(nota, ' Do celular.');
    await pc.ciclo.apagar([{ doc: nota, nome: 'N' }]);
    await pc.ciclo.apagarEspaco('Tudo');
    await cel.sinc?.trazer(await pacote(pc, 'pc'));
    expect(cel.ciclo.acabou(outra)).toBe(true);
    // com o espaço apagado, a resposta é uma só
    expect(cel.pergunta()).toMatchObject({ doc: RESERVADO });
    const daVolta = await pc.sinc?.trazer(await pacote(cel, 'cel'));
    expect(daVolta).toMatchObject({ ok: true, recusados: 1 });
    await cel.ciclo.responder(cel.pergunta(), 'manter');
    // o espaço voltou, e a nota (apagada antes) faz a pergunta dela
    await vi.waitFor(() => expect(cel.pergunta()).toMatchObject({ doc: nota }));
    await cel.ciclo.responder(cel.pergunta(), 'manter');
    await pc.sinc?.trazer(await pacote(cel, 'cel'));
    expect([pc.ciclo.acabou(nota), pc.ciclo.acabou(outra), await pc.guardado(nota)]).toEqual([false, false, 'Um. Do celular.']);

    // um app que ainda não tem o ciclo ignora o reservado e segue a vida
    const tab = await aparelho('tab');
    await pc.ciclo.apagarEspaco('Tudo');
    await ligarNaRede(tab, [new TransportePacote()], { ciclo: () => null });
    await tab.sinc?.trazer(await pacote(pc, 'pc'));
    expect(await tab.armazem.registros(RESERVADO)).toEqual([]);
    expect(await tab.guardado(outra)).toBe('Outra.');
  });

  it('o fim que a nuvem deu por definitivo chega pelo pacote, só de um aparelho da pessoa, e quem nunca vê a nuvem passa a esperar por ela', async () => {
    const [pc, cel] = [await aparelho('pc', { temNuvem: true }), await aparelho('cel')];
    const nota = novoId();
    await pc.escrever(nota, 'Um.');
    await ligarNaRede(pc, [new TransportePacote()]);
    // o caminho da nuvem existe no celular, mas nunca respondeu: quem conta as 48 h, até aqui, é o relógio dele
    const semRede = new TransportePonte({ pedir: (async () => ({ ok: false, erro: 'rede' })) as unknown as PedirAPonte, eu: cel.identidade.endereco, temConta: () => false, sozinho: 60_000, acompanhado: 60_000, depoisDoErro: 60_000 });
    await ligarNaRede(cel, [new TransportePacote(), semRede]);
    await pc.ciclo.apagar([{ doc: nota, nome: 'N' }]);
    const fim = (await pc.armazem.registros(nota)).at(-1)?.id as string;
    const pacote = async (temNuvem: boolean) =>
      montarPacote({ app: 'notas', identidade: pc.identidade, certificado: CERTS.pc, certificados: [CERTS.pc], armazem: pc.armazem, espacos: await (pc.sinc as Sincronizador).espacosParaLevar(), temNuvem, gravadoPor: 't@0' });
    await cel.sinc?.trazer(await pacote(false), { daPessoa: true });
    expect([cel.ciclo.estado(nota).estado, cel.sinc?.temNuvem]).toEqual(['lixeira', false]);
    await pc.ciclo.nuvemDisse(nota, fim);
    const definitivo = await pacote(true);
    // de outra pessoa, a palavra não vale
    await cel.sinc?.trazer(definitivo);
    expect([cel.ciclo.estado(nota).estado, cel.sinc?.temNuvem]).toEqual(['lixeira', false]);
    await cel.sinc?.trazer(definitivo, { daPessoa: true });
    expect([cel.ciclo.estado(nota).estado, cel.sinc?.temNuvem]).toEqual(['definitivo', true]);
  });

  it('o par: o fim chega ao vivo, e a volta faz a troca de novo com o que foi recusado', async () => {
    const [pc, cel] = [await aparelho('pc'), await aparelho('cel')];
    const nota = novoId();
    await pc.escrever(nota, 'Um.');
    await juntar(pc, cel);
    await cel.escrever(nota, ' Do celular.');
    await pc.ciclo.apagar([{ doc: nota, nome: 'N' }]);
    vi.useFakeTimers();
    const quem = (a: Aparelho) => ({ aparelho: a.identidade.endereco, pessoa: a.pessoa });
    const fio = ligacaoNaMemoria({ quem: { a: quem(pc), b: quem(cel) } });
    const par = (canal: typeof fio.a) => new TransportePar({ nome: 'fio', canal, ehMembro: soAPessoa(PESSOAS.ana.endereco) });
    await ligarNaRede(pc, [par(fio.a)]);
    await ligarNaRede(cel, [par(fio.b)]);
    await vi.advanceTimersByTimeAsync(1000);
    expect(cel.pergunta()).toMatchObject({ doc: nota, tipo: 'conflito' });
    expect(await pc.guardado(nota)).toBe('Um.');
    await cel.ciclo.responder(cel.pergunta(), 'manter');
    // o "tenho" de novo espera a vez dele (um a cada 30 s)
    await vi.advanceTimersByTimeAsync(70_000);
    expect([pc.ciclo.acabou(nota), await pc.guardado(nota)]).toEqual([false, 'Um. Do celular.']);
  });

  it('a outra aba apaga: a líder manda para fora e decide; a que não é líder não decide nada', async () => {
    const memoria = new Memoria();
    const nome = 'ciclo-lider';
    const [a, b] = [await aparelho('pc', { armazem: new ArmazemMemoria(memoria), canal: canalDoNavegador(nome) }), await aparelho('pc', { armazem: new ArmazemMemoria(memoria), canal: canalDoNavegador(nome) })];
    const cel = await aparelho('cel');
    const nota = novoId();
    await a.escrever(nota, 'Um.');
    await juntar(a, cel);
    const quem = (x: Aparelho) => ({ aparelho: x.identidade.endereco, pessoa: x.pessoa });
    const fio = ligacaoNaMemoria({ quem: { a: quem(a), b: quem(cel) } });
    const lider = { ehLider: true, aoMudar: () => () => undefined };
    await ligarNaRede(a, [new TransportePar({ nome: 'fio', canal: fio.a, ehMembro: soAPessoa(PESSOAS.ana.endereco) })], { aparelho: new TransporteAparelho(canalDoNavegador(nome)), lider: lider as never });
    await ligarNaRede(cel, [new TransportePar({ nome: 'fio', canal: fio.b, ehMembro: soAPessoa(PESSOAS.ana.endereco) })]);
    // a troca do começo já aconteceu: daqui em diante só anda o que sai ao vivo
    await new Promise((r) => setTimeout(r, 50));
    await b.ciclo.apagar([{ doc: nota, nome: 'Da outra aba' }]);
    await vi.waitFor(() => expect(cel.ciclo.acabou(nota)).toBe(true));
    expect(a.ciclo.acabou(nota)).toBe(true);
  });
});
