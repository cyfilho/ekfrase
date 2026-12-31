// SPDX-License-Identifier: MPL-2.0

/**
 * Os casos congelados do transporte (`docs/protocolo/transporte/casos.json`; `npm run conformidade`): o pacote do
 * pendrive feito com os envelopes congelados da X3 (o mesmo aparelho e a mesma chave), as mensagens da conversa entre
 * pares, o resumo que sai da `docs/fronteira`, o fio cifrado (§4.1) e os recados (§5.11). Outra implementação está conforme
 * quando lê o pacote e chega aos mesmos campos, recusa cada pacote mexido com o erro dito e monta as mesmas mensagens, byte a byte.
 *
 * Com `EKFRASE_GERAR_CASOS=1`, o arquivo é escrito de novo (só quando o formato mudar de propósito: é contrato).
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { inflateSync, unzipSync } from 'fflate';
import { x25519 } from '@noble/curves/ed25519.js';
import { sha256 } from '@noble/hashes/sha2.js';
import { concatBytes } from '@noble/hashes/utils.js';
import { abrirCaixa, abrirCaixaComSegredo, assinar, bytesCanonicos, chaveDeCaixa, chaveDeDocumento, Chaveiro, contextoDeGeracao, declararCaixa, doBase64url, emitirCertificado, fecharCaixa, identidadeDaSemente, novoAparelho, paraBase64url, revogarAparelho, type CertificadoDeAparelho, type Identidade, type Revogacao } from '../packages/identidade/src/index.ts';
import { ArmazemMemoria, Documento, PorteiroSimples, type Armazem } from '../packages/sincronia/src/index.ts';
import { ApertoDeMao, bytesDaLista, CAIXA_DA_CONTA, CONTEXTO_PACOTE, escreverRecado, faltaAqui, FioCifrado, juntarResumos, lerMensagem, lerPacote, lerRecado, lerResumo, listaDosBytes, mensagemEnvelopes, mensagemMinhaLista, mensagemTenho, mensagemTenhoPedaco, mensagensLista, montarPacote, nomeDoEspaco, pontaDaLista, resumoDoArmazem, resumoDoServidor, type CaixasDoPacote, type ContaNoPacote, type ListaDoEspaco, type PadraoDoNoise, type ParX25519, type PontaDaLista, type Recado, type Resumo } from '../packages/transporte/src/index.ts';
import { gravarEkfr } from '../packages/arquivo/src/ekfr.ts';
import { soquetesNaMemoria } from './apoio-fio.ts';

const ARQUIVO = new URL('../docs/protocolo/transporte/casos.json', import.meta.url);
const ENVELOPES = JSON.parse(readFileSync(new URL('../docs/protocolo/envelopes/envelopes.json', import.meta.url), 'utf8')) as {
  aparelho: { semente: string };
  chave: { doc: string; epoca: number; chave: string };
  casos: Array<{ envelope: string; tipo: string }>;
};
const hex = (h: string) => Uint8Array.from(h.match(/../g) ?? [], (x) => parseInt(x, 16));
const bytes = (t: string) => doBase64url(t) as Uint8Array;

const PESSOA = '101112131415161718191a1b1c1d1e1f';
const ESPACO = 'espaco-dos-casos';
const CRIADO = 1798761600000; // 2027-01-01
const APRESENTADO = 1767225600000; // 2026-01-01

interface Casos {
  sobre: string;
  pessoa: { semente: string; endereco: string };
  aparelho: { semente: string; endereco: string };
  certificado: unknown;
  pacote: { espaco: string; criado: number; ekfr: string; sha256: string; arquivos: string[]; vetores: Record<string, Resumo>; assinatura: string };
  recusados: Array<{ nome: string; ekfr: string; erro: string }>;
  mensagens: Array<{ nome: string; bytes: string; tipo: string; espaco: string; resumo?: Resumo; envelopes?: string[]; i?: number; total?: number }>;
  fronteira: { docs: unknown; resumo: Resumo };
  /** O nome do espaço preso à pessoa (§5.1): o `nome` que sai da pessoa e do sal; `null` = recusado. */
  espacos: Array<{ pessoa: string; sal: string; nome: string | null }>;
  /** A troca por intervalos (§2, R2e A3): `juntos` = juntarResumos(a, b); `falta` = b tem algo que a não tem. */
  trocas: Array<{ nome: string; a: Resumo; b: Resumo; juntos: Resumo; falta: boolean }>;
  /** Resumos de fora que têm de ser recusados inteiros (§2). */
  resumosRecusados: Array<{ nome: string; resumo: unknown }>;
  /** O fio cifrado (§4.1). Tudo em hex. */
  fio: {
    /** Quem começa: a chave é a X25519 do aparelho dos casos. */
    app: { segredo: string; publica: string; passageira: string; endereco: string };
    servidor: { segredo: string; publica: string; passageira: string };
    /** Cada mensagem do WebSocket, na ordem; `conversa` = o que ela carrega depois do aperto, sem o `continua`. */
    conversas: Array<{ padrao: PadraoDoNoise; mensagens: Array<{ de: 'app' | 'servidor'; bytes: string; conversa?: string }>; grande: { tamanho: number; partes: Array<{ tamanho: number; sha256: string }> } }>;
    /** A primeira mensagem que o servidor recusa, e o código com que fecha. */
    recusadas: Array<{ nome: string; primeira: string; codigo: number }>;
  };
  /** Os recados dentro do fio (§5.11), em hex; `recado: null` = ignorado. */
  recados: Array<{ nome: string; bytes: string; recado: Recado | null }>;
  /** O pacote de um aparelho da pessoa para outro (M1; §3). A semente do `outro` e a geração 2, em hex. */
  daPessoa: {
    outro: { semente: string; endereco: string };
    tirado: string;
    levou: { certificados: CertificadoDeAparelho[]; revogacoes: Revogacao[]; caixas: CaixasDoPacote; conta: ContaNoPacote };
    geracao2: string;
    dados: unknown;
    pacote: { ekfr: string; sha256: string; arquivos: string[]; para: string[]; definitivos: unknown };
    recusados: Array<{ nome: string; ekfr: string; erro: string }>;
  };
  /** A lista de membros pelo pendrive e pelo fio (X13-6; §3 e §4.2). */
  listas: {
    espaco: string;
    lista: ListaDoEspaco;
    ponta: PontaDaLista;
    pacote: { ekfr: string; sha256: string; arquivo: string };
    /** Pacotes bem assinados com um `membros/<espaço>.json` que não serve. */
    recusados: Array<{ nome: string; ekfr: string; erro: string }>;
    /** `partes` = as mensagens da lista, na ordem; juntas e descomprimidas, dizem as entradas depois da `desde`. */
    mensagens: { minha: string; semLista: string; partes: Array<{ desde: number; bytes: string[] }>; recusadas: Array<{ nome: string; bytes: string }> };
  };
}

/** Os sais dos casos do nome do espaço (os dois últimos são recusados: curto e com a letra que sobra). */
const MAX = 0xffffffff;
const AA = 'a'.repeat(32);
const BB = 'b'.repeat(32);
/** Um resumo de um documento só (`d`). */
const um = (d: { fronteira?: unknown[]; lacunas?: unknown[]; ultimos?: unknown[] }): Resumo => ({ v: 1, docs: { d: { fronteira: [], lacunas: [], ultimos: [], ...d } as never } });
/** Os casos da troca por intervalos: o nome, o que um lado tem e o que o outro tem. */
const TROCAS: Array<[string, Resumo, Resumo]> = [
  ['as lacunas de um lado tapadas pelo outro', um({ fronteira: [{ aparelho: AA, seq: 2, id: '' }], lacunas: [{ aparelho: AA, de: 3, ate: 4 }], ultimos: [{ aparelho: AA, seq: 6 }] }), um({ fronteira: [{ aparelho: AA, seq: 3, id: '' }, { aparelho: BB, seq: 1, id: '' }], ultimos: [{ aparelho: AA, seq: 3 }, { aparelho: BB, seq: 1 }] })],
  ['o maior seq sozinho do outro lado', um({ fronteira: [{ aparelho: AA, seq: 5, id: '' }], ultimos: [{ aparelho: AA, seq: 5 }] }), um({ fronteira: [{ aparelho: AA, seq: 2, id: '' }], lacunas: [{ aparelho: AA, de: 3, ate: MAX - 1 }], ultimos: [{ aparelho: AA, seq: MAX }] })],
  ['nada a mais do outro lado', um({ fronteira: [{ aparelho: AA, seq: 9, id: '' }], ultimos: [{ aparelho: AA, seq: 9 }] }), um({ fronteira: [{ aparelho: AA, seq: 4, id: '' }], lacunas: [{ aparelho: AA, de: 5, ate: 7 }], ultimos: [{ aparelho: AA, seq: 8 }] })],
];

const emHex = (b: Uint8Array) => Buffer.from(b).toString('hex');
/** As chaves fixas do fio dos casos: uma sequência de bytes seguidos para cada uma. */
const parX25519 = (segredo: Uint8Array) => ({ segredo, publica: x25519.getPublicKey(segredo) });
const seguidos = (de: number) => Uint8Array.from({ length: 32 }, (_, i) => de + i);
const FIO = { servidor: parX25519(seguidos(0x40)), passageiraDoApp: parX25519(seguidos(0x60)), passageiraDoServidor: parX25519(seguidos(0x80)) };
/** Maior que uma mensagem do Noise: vai em duas partes. */
const GRANDE = Uint8Array.from({ length: 70_000 }, (_, i) => i % 251);
const RECADOS: Array<[string, Recado]> = [
  ['um pedido sem corpo', { tipo: 'pedido', n: 1, metodo: 'GET', rota: `docs/mudancas?espaco=${ESPACO}&desde=0` }],
  ['um pedido com corpo', { tipo: 'pedido', n: 2, metodo: 'POST', rota: 'docs/enviar', corpo: { espaco: ESPACO, envelopes: ['AAEC'] } }],
  ['a resposta', { tipo: 'resposta', n: 2, status: 200, corpo: { ok: true, resultados: [{ r: 'repetido', id: 'AAEC', seq: 7 }] } }],
  ['a resposta de um erro', { tipo: 'resposta', n: 3, status: 404, corpo: { ok: false, erro: 'espaco' } }],
  ['o que ouvir', { tipo: 'ouvir', espacos: [ESPACO, 'outro-espaco'] }],
  ['há o que ler', { tipo: 'mudou', espaco: ESPACO }],
  ['uma presença', { tipo: 'presenca', espaco: ESPACO, b: 'AAEC' }],
  ['a lista de membros mudou', { tipo: 'lista', espaco: ESPACO }],
];
const cru = (tipo: number, texto: string) => new Uint8Array([tipo, ...new TextEncoder().encode(texto)]);
const RECADOS_IGNORADOS: Array<[string, Uint8Array]> = [
  ['um tipo que não existe', cru(7, '{"espaco":"espaco-dos-casos"}')],
  ['vazio', new Uint8Array(0)],
  ['JSON cortado', cru(4, '{"espaco":')],
  ['um método que não é GET nem POST', cru(1, '{"n":1,"metodo":"PUT","rota":"docs/enviar"}')],
  ['um espaço com nome que não vale', cru(4, '{"espaco":"a/b"}')],
  ['UTF-8 estragado', new Uint8Array([4, 0x22, 0xff, 0x22])],
];

/** Uma conversa inteira entre o app e o servidor dos casos, com as chaves passageiras fixas. */
async function conversar(padrao: PadraoDoNoise, app: { par: ParX25519; endereco: Uint8Array }): Promise<Casos['fio']['conversas'][number]> {
  const [a, b] = soquetesNaMemoria();
  const tudo: Array<{ de: 'app' | 'servidor'; bytes: Uint8Array }> = [];
  a.noCaminho = (x) => (tudo.push({ de: 'app', bytes: x }), [x]);
  b.noCaminho = (x) => (tudo.push({ de: 'servidor', bytes: x }), [x]);
  const quem = { aparelho: emHex(app.endereco), pessoa: '' };
  const doApp = new FioCifrado({ soquete: a, comeca: true, chave: app.par, apresentar: app.endereco, ...(padrao === 'IK' ? { doOutro: FIO.servidor.publica } : {}), conferir: () => ({ aparelho: 'servidor', pessoa: '' }), maximo: 1 << 20, passageira: FIO.passageiraDoApp });
  const doServidor = new FioCifrado({ soquete: b, comeca: false, chave: FIO.servidor, conferir: (_c, apresentou) => (emHex(apresentou) === quem.aparelho ? quem : null), maximo: 1 << 20, passageira: FIO.passageiraDoServidor });
  const esvaziar = () => new Promise<void>((ok) => setTimeout(ok, 0));
  const chegou: string[] = [];
  doServidor.aoChegar((x) => chegou.push(emHex(x)));
  doApp.aoChegar((x) => chegou.push(emHex(x)));
  a.abrir();
  await esvaziar();
  expect([doApp.aberto(), doServidor.aberto()]).toEqual([true, true]);
  // no XX quem confirma é o servidor; no IK, o app
  const doAperto = tudo.length - 1;
  const [pedido, resposta] = [escreverRecado(RECADOS[0]![1]), escreverRecado(RECADOS[3]![1])];
  doApp.mandar(pedido);
  await esvaziar();
  doServidor.mandar(resposta);
  await esvaziar();
  const mensagens = tudo.map((m, i) => ({ de: m.de, bytes: emHex(m.bytes), ...(i < doAperto ? {} : { conversa: i === doAperto ? '' : emHex(i === doAperto + 1 ? pedido : resposta) }) }));
  const antes = tudo.length;
  doApp.mandar(GRANDE);
  await esvaziar();
  expect(chegou).toEqual([emHex(pedido), emHex(resposta), emHex(GRANDE)]);
  const partes = tudo.slice(antes).map((m) => ({ tamanho: m.bytes.length, sha256: emHex(sha256(m.bytes)) }));
  doApp.fechar();
  doServidor.fechar();
  return { padrao, mensagens, grande: { tamanho: GRANDE.length, partes } };
}

/** Com que código o servidor dos casos fecha a quem começa assim. */
async function recusa(primeira: Uint8Array): Promise<number | null> {
  const [a, b] = soquetesNaMemoria();
  const fio = new FioCifrado({ soquete: b, comeca: false, chave: FIO.servidor, conferir: () => null, maximo: 1 << 20, passageira: FIO.passageiraDoServidor });
  a.mandar(primeira);
  await new Promise<void>((ok) => setTimeout(ok, 0));
  const codigo = b.codigo;
  fio.fechar();
  return codigo;
}

async function gerarFio(aparelho: ReturnType<typeof identidadeDaSemente>): Promise<Casos['fio']> {
  const app = { par: { segredo: aparelho.segredos.cifrar, publica: aparelho.publicas.cifrar }, endereco: hex(aparelho.endereco) };
  const conversas = [await conversar('XX', app), await conversar('IK', app)];
  const [xx, ik] = conversas.map((c) => hex(c.mensagens[0]!.bytes)) as [Uint8Array, Uint8Array];
  const com = (b: Uint8Array, i: number, v: number) => Uint8Array.from(b, (x, j) => (j === i ? v : x));
  const recusadas: Array<[string, Uint8Array]> = [
    ['outra versão do fio', com(xx, 0, 2)],
    ['um padrão que não existe', com(xx, 1, 3)],
    ['o XX anunciado como IK', com(xx, 1, 2)],
    ['o IK com um byte trocado', com(ik, 40, ik[40]! ^ 1)],
    ['o IK de um aparelho que o servidor não conhece', ik],
    ['curta demais', xx.subarray(0, 20)],
    ['maior que 1024 bytes', new Uint8Array(1025).fill(1)],
  ];
  return {
    app: { segredo: emHex(app.par.segredo), publica: emHex(app.par.publica), passageira: emHex(FIO.passageiraDoApp.segredo), endereco: aparelho.endereco },
    servidor: { segredo: emHex(FIO.servidor.segredo), publica: emHex(FIO.servidor.publica), passageira: emHex(FIO.passageiraDoServidor.segredo) },
    conversas,
    recusadas: await Promise.all(recusadas.map(async ([nome, primeira]) => ({ nome, primeira: emHex(primeira), codigo: (await recusa(primeira)) ?? 0 }))),
  };
}

/** O mesmo pacote com um arquivo (ou o manifesto) trocado e assinado de novo: a assinatura vale, e só aquilo está errado. */
function assinarDeNovo(aparelho: Identidade, ekfr: Uint8Array, trocar: (arquivos: Record<string, Uint8Array>) => void, noManifesto: object = {}): string {
  const { mimetype: _m, 'ekfr.json': _j, 'pacote.json': antes, 'pacote.sig': _s, ...arquivos } = unzipSync(ekfr);
  trocar(arquivos);
  const manifesto = JSON.parse(new TextDecoder().decode(antes)) as object;
  const corpo = bytesCanonicos({ ...manifesto, arquivos: Object.fromEntries(Object.keys(arquivos).sort().map((n) => [n, paraBase64url(sha256(arquivos[n]!))])), ...noManifesto } as never);
  return paraBase64url(gravarEkfr({ app: 'nucleo', tipo: 'pacote', formato: '2.0.0', gravadoPor: 'casos@1.0.0' }, { ...arquivos, 'pacote.json': corpo, 'pacote.sig': assinar(aparelho, CONTEXTO_PACOTE, corpo) }));
}

/** O que é da pessoa (M1): os aparelhos dela, um deles tirado, a geração 2 para quem ficou, a conta e um fim definitivo. */
async function gerarDaPessoa(aparelho: Identidade, certificado: CertificadoDeAparelho, armazem: Armazem): Promise<Casos['daPessoa']> {
  const semente = hex(PESSOA);
  const pessoa = identidadeDaSemente(semente);
  const [outro, tirado] = [identidadeDaSemente(seguidos(0xa0)), identidadeDaSemente(seguidos(0xc0))];
  const g2 = chaveDeCaixa(semente, 2);
  const dados = { v: 1, conta: { id: 7, nome: 'Pessoa dos casos' } };
  // a caixa tem uma chave sorteada dentro: as congeladas ficam as mesmas
  const antes = existsSync(ARQUIVO) ? (JSON.parse(readFileSync(ARQUIVO, 'utf8')) as Partial<Casos>).daPessoa : undefined;
  const caixas: CaixasDoPacote = antes?.levou.caixas ?? {
    tem: [1, 2],
    declaracoes: { 2: declararCaixa(semente, 2, CRIADO) },
    para: { [outro.endereco]: { 2: paraBase64url(fecharCaixa(outro.publicas.cifrar, contextoDeGeracao(2), g2.segredo)) } },
  };
  const conta: ContaNoPacote = antes?.levou.conta ?? { geracao: 2, caixa: paraBase64url(fecharCaixa(g2.publica, CAIXA_DA_CONTA, new TextEncoder().encode(JSON.stringify(dados)))) };
  const levou = {
    certificados: [certificado, emitirCertificado(pessoa, outro, 'O que fica', APRESENTADO), emitirCertificado(pessoa, tirado, 'O que saiu', APRESENTADO)],
    revogacoes: [revogarAparelho(pessoa, tirado.endereco, CRIADO)],
    caixas,
    conta,
  };
  const { doc } = ENVELOPES.chave;
  const fim = paraBase64url(sha256(new TextEncoder().encode('um fim')));
  await armazem.anotarCiclo(doc, { definitivo: fim });
  const jaTem = { [outro.endereco]: { [ESPACO]: await resumoDoArmazem(armazem, [doc]) } };
  const ekfr = await montarPacote({ app: 'writer', identidade: aparelho, certificado, armazem, espacos: [{ espaco: ESPACO, docs: [doc] }], jaTem, daPessoa: levou, temNuvem: true, gravadoPor: 'casos@1.0.0', agora: CRIADO });
  const canonico = (x: unknown) => bytesCanonicos(x as never);
  const trocar = (nome: string, x: unknown, novo = nome) => assinarDeNovo(aparelho, ekfr, (a) => (delete a[nome], (a[novo] = canonico(x))));
  const alheia = identidadeDaSemente(new Uint8Array(16).fill(9));
  const revogacao = `revogacoes/${tirado.endereco}.json`;
  const decl2 = caixas.declaracoes['2'];
  return {
    outro: { semente: emHex(seguidos(0xa0)), endereco: outro.endereco },
    tirado: tirado.endereco,
    levou,
    geracao2: emHex(g2.segredo),
    dados,
    pacote: { ekfr: paraBase64url(ekfr), sha256: paraBase64url(sha256(ekfr)), arquivos: Object.keys(unzipSync(ekfr)).sort(), para: [outro.endereco], definitivos: { [ESPACO]: { [doc]: [fim] } } },
    recusados: [
      { nome: 'a revogação assinada por outra pessoa', ekfr: trocar(revogacao, revogarAparelho(alheia, tirado.endereco, CRIADO)), erro: 'formato' },
      { nome: 'a revogação com o nome de outro aparelho', ekfr: trocar(revogacao, levou.revogacoes[0], `revogacoes/${outro.endereco}.json`), erro: 'formato' },
      { nome: 'a declaração de outra pessoa', ekfr: trocar('caixas.json', { v: 2, ...caixas, declaracoes: { 2: declararCaixa(new Uint8Array(16).fill(9), 2, CRIADO) } }), erro: 'formato' },
      { nome: 'a declaração com o número de outra geração', ekfr: trocar('caixas.json', { v: 2, tem: [1, 2], declaracoes: { 3: decl2 }, para: {} }), erro: 'formato' },
      { nome: 'a caixa de uma geração sem declaração', ekfr: trocar('caixas.json', { v: 2, ...caixas, declaracoes: {} }), erro: 'formato' },
      { nome: 'a conta sem a geração', ekfr: trocar('conta.json', { v: 2, caixa: conta.caixa }), erro: 'formato' },
      { nome: 'o fim definitivo que não é um id', ekfr: trocar('definitivos.json', { v: 2, espacos: { [ESPACO]: { [doc]: ['curto'] } } }), erro: 'formato' },
      { nome: 'sem dizer o app', ekfr: assinarDeNovo(aparelho, ekfr, () => undefined, { app: 'Writer' }), erro: 'formato' },
      { nome: 'o destino que não é um aparelho', ekfr: assinarDeNovo(aparelho, ekfr, () => undefined, { para: ['eu'] }), erro: 'formato' },
      { nome: 'o manifesto da versão 1', ekfr: assinarDeNovo(aparelho, ekfr, () => undefined, { v: 1 }), erro: 'formato' },
      { nome: 'o manifesto de uma versão maior', ekfr: assinarDeNovo(aparelho, ekfr, () => undefined, { v: 3 }), erro: 'versao-nova' },
    ],
  };
}

/** A lista de membros congelada (as três primeiras entradas dela), pelo pacote e pelo fio. */
async function gerarListas(aparelho: Identidade, certificado: CertificadoDeAparelho): Promise<Casos['listas']> {
  const membros = JSON.parse(readFileSync(new URL('../docs/protocolo/membros/casos.json', import.meta.url), 'utf8')) as { espaco: string; registro: unknown[] };
  const lista: ListaDoEspaco = { registro: membros.registro.slice(0, 3) as ListaDoEspaco['registro'], aparelhos: [{ certificado, revogacao: null }], declaracoes: [] };
  const { espaco } = membros;
  const ekfr = await montarPacote({ app: 'notas', identidade: aparelho, certificado, armazem: new ArmazemMemoria(), espacos: [{ espaco, docs: [], lista }], gravadoPor: 'casos@1.0.0', agora: CRIADO });
  const arquivo = `membros/${espaco}.json`;
  const utf8 = (x: string) => new TextEncoder().encode(x);
  /** O mesmo pacote com outro arquivo da lista, assinado de novo: só a lista está errada. */
  const assinado = (nome: string, conteudo: Uint8Array) => assinarDeNovo(aparelho, ekfr, (a) => (delete a[arquivo], (a[nome] = conteudo)));
  const outra = (x: object) => utf8(JSON.stringify({ ...(JSON.parse(new TextDecoder().decode(bytesDaLista(lista))) as object), ...x }));
  const inteira = mensagensLista(espaco, lista);
  const cabeca = inteira[0]!.subarray(0, 3 + espaco.length);
  const com = (tipo: number, corpo: number[]) => paraBase64url(Uint8Array.from([cabeca[0]!, tipo, ...cabeca.subarray(2), ...corpo]));
  return {
    espaco,
    lista,
    ponta: pontaDaLista(lista),
    pacote: { ekfr: paraBase64url(ekfr), sha256: paraBase64url(sha256(ekfr)), arquivo },
    recusados: [
      { nome: 'só um pedaço da lista (desde 1)', ekfr: assinado(arquivo, bytesDaLista(lista, 1)), erro: 'formato' },
      { nome: 'o registro que não é uma lista', ekfr: assinado(arquivo, outra({ registro: {} })), erro: 'formato' },
      { nome: 'de outra versão', ekfr: assinado(arquivo, outra({ v: 2 })), erro: 'formato' },
      { nome: 'o que não é JSON', ekfr: assinado(arquivo, utf8('{')), erro: 'formato' },
      { nome: 'o nome que não é de um espaço', ekfr: assinado('membros/a b.json', bytesDaLista(lista)), erro: 'formato' },
    ],
    mensagens: {
      minha: paraBase64url(mensagemMinhaLista(espaco, pontaDaLista(lista))),
      semLista: paraBase64url(mensagemMinhaLista(espaco, pontaDaLista(null))),
      partes: [
        { desde: 0, bytes: inteira.map(paraBase64url) },
        { desde: 2, bytes: mensagensLista(espaco, lista, 2, 400).map(paraBase64url) },
      ],
      recusadas: [
        { nome: 'a ponta curta', bytes: com(5, [0, 0, 0, 3]) },
        { nome: 'a ponta comprida', bytes: com(5, Array.from({ length: 37 }, () => 0)) },
        { nome: 'o pedaço 2 de 2 (conta do zero)', bytes: com(6, [0, 2, 0, 2, 1]) },
        { nome: 'nenhum pedaço', bytes: com(6, [0, 0, 0, 0, 1]) },
        { nome: 'o pedaço vazio', bytes: com(6, [0, 0, 0, 1]) },
      ],
    },
  };
}

const SAIS = ['AAECAwQFBgcICQoLDA0ODw', '_____________________w', 'AAECAwQFBgcICQoLDA0O', 'AAECAwQFBgcICQoLDA0ODx'];

async function gerar(): Promise<Casos> {
  const pessoa = identidadeDaSemente(hex(PESSOA));
  const aparelho = identidadeDaSemente(hex(ENVELOPES.aparelho.semente));
  const certificado = emitirCertificado(pessoa, aparelho.publicas, 'Aparelho dos casos', APRESENTADO);
  // um aparelho qualquer recebe os envelopes congelados (as atualizações e a base) num armazém
  const armazem = new ArmazemMemoria();
  const porteiro = new PorteiroSimples();
  porteiro.apresentar(certificado);
  porteiro.definirPapel(pessoa.endereco, 'dono');
  const chaveiro = new Chaveiro(ENVELOPES.chave.doc);
  chaveiro.guardar(chaveDeDocumento(ENVELOPES.chave.doc, ENVELOPES.chave.epoca, hex(ENVELOPES.chave.chave)));
  const d = await Documento.abrir({ id: ENVELOPES.chave.doc, tipo: 'nota', armazem, identidade: novoAparelho().identidade, chaveiro, porteiro });
  const rs = await d.receber(ENVELOPES.casos.filter((c) => c.tipo !== 'presenca').map((c) => bytes(c.envelope)));
  expect(rs.every((r) => r.r === 'aceito')).toBe(true);
  await d.fechar();
  const ekfr = await montarPacote({ app: 'notas', identidade: aparelho, certificado, armazem, espacos: [{ espaco: ESPACO, docs: [ENVELOPES.chave.doc] }], certificados: [certificado], gravadoPor: 'casos@1.0.0', agora: CRIADO });
  const lido = lerPacote(ekfr);
  if (!lido.ok) throw new Error(lido.erro);
  const z = unzipSync(ekfr);
  // os recusados: cada um mexe numa coisa só
  const remontar = (troca: (e: Record<string, Uint8Array>) => void) => {
    const { mimetype: _m, 'ekfr.json': _j, ...resto } = z;
    troca(resto);
    return paraBase64url(gravarEkfr({ app: 'nucleo', tipo: 'pacote', formato: '2.0.0', gravadoPor: 'casos@1.0.0' }, resto));
  };
  const umEnvelope = Object.keys(z).find((n) => n.startsWith('envelopes/')) as string;
  const sig = (z['pacote.sig'] as Uint8Array).slice();
  sig[0] = (sig[0] as number) ^ 1;
  const recusados: Casos['recusados'] = [
    { nome: 'um envelope trocado depois de assinado', ekfr: remontar((e) => (e[umEnvelope] = new Uint8Array([1, 2, 3]))), erro: 'mexido' },
    { nome: 'um arquivo a mais', ekfr: remontar((e) => (e['membros/x.json'] = new Uint8Array([1]))), erro: 'mexido' },
    { nome: 'sem o vetores.json', ekfr: remontar((e) => delete e['vetores.json']), erro: 'mexido' },
    { nome: 'a assinatura mexida', ekfr: remontar((e) => (e['pacote.sig'] = sig)), erro: 'assinatura' },
    { nome: 'sem a assinatura', ekfr: remontar((e) => delete e['pacote.sig']), erro: 'formato' },
    { nome: 'um .ekfr de outro tipo', ekfr: paraBase64url(gravarEkfr({ app: 'maker', tipo: 'mundo', formato: '1.0.0', gravadoPor: 'casos@1.0.0' }, { 'doc.crdt': new Uint8Array(1) })), erro: 'nao-e-pacote' },
    { nome: 'de uma versão maior do pacote', ekfr: paraBase64url(gravarEkfr({ app: 'nucleo', tipo: 'pacote', formato: '3.0.0', gravadoPor: 'casos@1.0.0' }, {})), erro: 'versao-nova' },
  ];
  const resumo = await resumoDoArmazem(armazem, [ENVELOPES.chave.doc]);
  const envs = ENVELOPES.casos.slice(0, 2).map((c) => bytes(c.envelope));
  const fronteiraDocs = [
    {
      doc: 'd',
      aparelhos: [
        { aparelho: 'a'.repeat(32), ate: 3, n: 3 },
        { aparelho: 'b'.repeat(32), ate: 6, n: 4, seqs: [1, 2, 5, 6] },
        { aparelho: 'c'.repeat(32), ate: 9000, n: 10 },
        // um envelope sozinho com o maior seq (R2e A3): um intervalo, nunca 2³² − 1 números
        { aparelho: 'd'.repeat(32), ate: MAX, n: 1, seqs: [MAX] },
        // o servidor que diz ter mais de 2²⁴: o aparelho fica de fora do resumo
        { aparelho: 'e'.repeat(32), ate: MAX, n: MAX },
      ],
      bases: [],
    },
  ];
  return {
    sobre:
      'Casos congelados do transporte (docs/protocolo/transporte/README.md). O pacote usa os envelopes congelados de ../envelopes/envelopes.json (o mesmo aparelho e a mesma chave). Tudo em base64url sem "=", menos as sementes (hex).',
    pessoa: { semente: PESSOA, endereco: pessoa.endereco },
    aparelho: { semente: ENVELOPES.aparelho.semente, endereco: aparelho.endereco },
    certificado,
    pacote: {
      espaco: ESPACO,
      criado: CRIADO,
      ekfr: paraBase64url(ekfr),
      sha256: paraBase64url(sha256(ekfr)),
      arquivos: Object.keys(z).sort(),
      vetores: lido.pacote.vetores as Record<string, Resumo>,
      assinatura: paraBase64url(z['pacote.sig'] as Uint8Array),
    },
    recusados,
    mensagens: [
      { nome: '"tenho" com o resumo do pacote', bytes: paraBase64url(mensagemTenho(ESPACO, resumo)), tipo: 'tenho', espaco: ESPACO, resumo },
      { nome: '"envelopes" com as duas atualizações', bytes: paraBase64url(mensagemEnvelopes(ESPACO, envs)), tipo: 'envelopes', espaco: ESPACO, envelopes: envs.map(paraBase64url) },
      { nome: '"tenho" em pedaços: o segundo de dois', bytes: paraBase64url(mensagemTenhoPedaco(ESPACO, 1, 2, resumo)), tipo: 'tenho-pedaco', espaco: ESPACO, resumo, i: 1, total: 2 },
    ],
    fronteira: { docs: fronteiraDocs, resumo: resumoDoServidor({ docs: fronteiraDocs as never, pedaco: 0, envelopes_por_pedido: 0, bytes_por_pedido: 0 }) },
    espacos: [pessoa.endereco, aparelho.endereco].flatMap((p, i) => (i === 0 ? SAIS : SAIS.slice(0, 1)).map((sal) => ({ pessoa: p, sal, nome: nomeDoEspaco(p, sal) }))),
    trocas: TROCAS.map(([nome, a, b]) => ({ nome, a, b, juntos: juntarResumos(a, b), falta: faltaAqui(a.docs['d'], b.docs['d'] as never) })),
    resumosRecusados: [
      { nome: 'mais de 2²⁴ números de um aparelho', resumo: um({ fronteira: [{ aparelho: AA, seq: 2 ** 24 + 1, id: '' }], ultimos: [{ aparelho: AA, seq: 2 ** 24 + 1 }] }) },
      { nome: 'mais de 2²⁴ somando os trechos', resumo: um({ fronteira: [{ aparelho: AA, seq: 2 ** 23, id: '' }], lacunas: [{ aparelho: AA, de: 2 ** 23 + 1, ate: 2 ** 23 + 1 }], ultimos: [{ aparelho: AA, seq: 2 ** 24 + 2 }] }) },
      { nome: 'seq acima de 2³² − 1', resumo: um({ ultimos: [{ aparelho: AA, seq: MAX + 1 }] }) },
    ],
    fio: await gerarFio(aparelho),
    recados: [...RECADOS.map(([nome, recado]) => ({ nome, bytes: emHex(escreverRecado(recado)), recado })), ...RECADOS_IGNORADOS.map(([nome, b]) => ({ nome, bytes: emHex(b), recado: null }))],
    listas: await gerarListas(aparelho, certificado),
    daPessoa: await gerarDaPessoa(aparelho, certificado, armazem),
  };
}

describe('os casos congelados do transporte (docs/protocolo/transporte/casos.json)', () => {
  it('o arquivo existe (ou é gerado com EKFRASE_GERAR_CASOS=1)', async () => {
    if (process.env['EKFRASE_GERAR_CASOS'] === '1' || !existsSync(ARQUIVO)) {
      mkdirSync(new URL('.', ARQUIVO), { recursive: true });
      writeFileSync(ARQUIVO, `${JSON.stringify(await gerar(), null, 2)}\n`);
    }
    expect(existsSync(ARQUIVO)).toBe(true);
  });

  it('o mesmo pedido gera o mesmo pacote, byte a byte (o .ekfr, a assinatura e as mensagens)', async () => {
    const casos = JSON.parse(readFileSync(ARQUIVO, 'utf8')) as Casos;
    const novo = await gerar();
    expect(novo.pacote).toEqual(casos.pacote);
    expect(novo.mensagens).toEqual(casos.mensagens);
    expect(novo.fronteira).toEqual(casos.fronteira);
    expect(novo.certificado).toEqual(casos.certificado);
    expect(novo.espacos).toEqual(casos.espacos);
    expect(novo.trocas).toEqual(casos.trocas);
    expect(novo.resumosRecusados).toEqual(casos.resumosRecusados);
    expect(novo.fio).toEqual(casos.fio);
    expect(novo.recados).toEqual(casos.recados);
    expect(novo.listas).toEqual(casos.listas);
    expect(novo.daPessoa).toEqual(casos.daPessoa);
  });

  it('o nome do espaço sai da pessoa e do sal (§5.1)', () => {
    const casos = JSON.parse(readFileSync(ARQUIVO, 'utf8')) as Casos;
    expect(casos.espacos.filter((e) => e.nome !== null)).toHaveLength(3);
    for (const e of casos.espacos) expect(nomeDoEspaco(e.pessoa, e.sal), e.sal).toBe(e.nome);
  });

  it('o pacote congelado é lido: quem fez, quando, o que sabia, os envelopes e o certificado', () => {
    const casos = JSON.parse(readFileSync(ARQUIVO, 'utf8')) as Casos;
    const r = lerPacote(bytes(casos.pacote.ekfr));
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.pacote.aparelho).toBe(casos.aparelho.endereco);
    expect(r.pacote.pessoa).toBe(casos.pessoa.endereco);
    expect(r.pacote.criado).toBe(casos.pacote.criado);
    expect(r.pacote.vetores).toEqual(casos.pacote.vetores);
    expect(r.pacote.envelopes.map((e) => paraBase64url(e.bytes)).sort()).toEqual(ENVELOPES.casos.filter((c) => c.tipo !== 'presenca').map((c) => c.envelope).sort());
    expect(r.pacote.certificados).toEqual([casos.certificado]);
    expect(casos.pacote.arquivos).toContain(`envelopes/${ESPACO}/${ENVELOPES.chave.doc}/${casos.aparelho.endereco}-1.env`);
  });

  it('cada pacote recusado dá o erro dito', () => {
    const casos = JSON.parse(readFileSync(ARQUIVO, 'utf8')) as Casos;
    for (const c of casos.recusados) expect(lerPacote(bytes(c.ekfr)), c.nome).toEqual({ ok: false, erro: c.erro });
  });

  it('as mensagens do par são lidas como dito', () => {
    const casos = JSON.parse(readFileSync(ARQUIVO, 'utf8')) as Casos;
    for (const m of casos.mensagens) {
      const l = lerMensagem(bytes(m.bytes));
      expect(l?.tipo, m.nome).toBe(m.tipo);
      expect(l?.espaco).toBe(m.espaco);
      if (l?.tipo === 'tenho') expect(l.resumo).toEqual(m.resumo);
      if (l?.tipo === 'envelopes') expect(l.envelopes.map(paraBase64url)).toEqual(m.envelopes);
      if (l?.tipo === 'tenho-pedaco') expect({ resumo: l.resumo, i: l.i, total: l.total }).toEqual({ resumo: m.resumo, i: m.i, total: m.total });
    }
  });

  it('o que é da pessoa vai no pacote: os aparelhos, o tirado, a geração para quem ficou, a conta e os fins definitivos (§3)', () => {
    const { daPessoa: p } = JSON.parse(readFileSync(ARQUIVO, 'utf8')) as Casos;
    const r = lerPacote(bytes(p.pacote.ekfr));
    if (!r.ok) throw new Error(r.erro);
    expect(r.pacote).toMatchObject({ app: 'writer', para: p.pacote.para, revogacoes: p.levou.revogacoes, caixas: p.levou.caixas, conta: p.levou.conta, definitivos: p.pacote.definitivos });
    expect(r.pacote.certificados).toHaveLength(3);
    // o destino já tinha tudo: nenhum envelope vai, e o resto vai igual
    expect(r.pacote.envelopes).toEqual([]);
    const outro = identidadeDaSemente(hex(p.outro.semente));
    expect(emHex(abrirCaixa(outro, contextoDeGeracao(2), bytes(p.levou.caixas.para[outro.endereco]!['2']!))!)).toBe(p.geracao2);
    expect(JSON.parse(new TextDecoder().decode(abrirCaixaComSegredo(hex(p.geracao2), CAIXA_DA_CONTA, bytes(p.levou.conta.caixa))!))).toEqual(p.dados);
    expect(p.levou.caixas.para[p.tirado]).toBeUndefined();
    for (const c of p.recusados) expect(lerPacote(bytes(c.ekfr)), c.nome).toEqual({ ok: false, erro: c.erro });
  });

  it('a lista de membros pelo pacote e pelo fio (§3 e §4.2)', () => {
    const { listas: l } = JSON.parse(readFileSync(ARQUIVO, 'utf8')) as Casos;
    const r = lerPacote(bytes(l.pacote.ekfr));
    expect(r.ok && r.pacote.listas).toEqual({ [l.espaco]: l.lista });
    expect(Object.keys(unzipSync(bytes(l.pacote.ekfr)))).toContain(l.pacote.arquivo);
    for (const c of l.recusados) expect(lerPacote(bytes(c.ekfr)), c.nome).toEqual({ ok: false, erro: c.erro });

    expect(lerMensagem(bytes(l.mensagens.minha))).toEqual({ tipo: 'minha-lista', espaco: l.espaco, ponta: l.ponta });
    expect(lerMensagem(bytes(l.mensagens.semLista))).toEqual({ tipo: 'minha-lista', espaco: l.espaco, ponta: { n: 0, id: '' } });
    for (const p of l.mensagens.partes) {
      const lidas = p.bytes.map((b) => lerMensagem(bytes(b)));
      expect(lidas).toMatchObject(p.bytes.map((_, i) => ({ tipo: 'lista-pedaco', espaco: l.espaco, i, total: p.bytes.length })));
      const junto = inflateSync(concatBytes(...lidas.map((m) => (m as { bytes: Uint8Array }).bytes)));
      expect(listaDosBytes(junto)).toEqual({ desde: p.desde, ...l.lista, registro: l.lista.registro.slice(p.desde) });
    }
    expect(l.mensagens.partes[1]!.bytes.length).toBeGreaterThan(1);
    for (const m of l.mensagens.recusadas) expect(lerMensagem(bytes(m.bytes)), m.nome).toBeNull();
  });

  it('a troca por intervalos: juntar e faltar dão o dito, e o resumo que passa do teto é recusado (§2)', () => {
    const casos = JSON.parse(readFileSync(ARQUIVO, 'utf8')) as Casos;
    for (const t of casos.trocas) {
      expect(juntarResumos(t.a, t.b), t.nome).toEqual(t.juntos);
      expect(faltaAqui(t.a.docs['d'], t.b.docs['d'] as never), t.nome).toBe(t.falta);
      expect(lerResumo(t.juntos), t.nome).toEqual(t.juntos);
    }
    for (const r of casos.resumosRecusados) expect(lerResumo(r.resumo), r.nome).toBeNull();
  });

  it('o fio cifrado: o Noise puro, só com as chaves dos casos, chega às mesmas mensagens (§4.1)', () => {
    const { fio } = JSON.parse(readFileSync(ARQUIVO, 'utf8')) as Casos;
    expect(fio.conversas.map((c) => c.padrao)).toEqual(['XX', 'IK']);
    for (const c of fio.conversas) {
      const prologo = new Uint8Array([...new TextEncoder().encode('ekfrase/fio'), 0, 1, c.padrao === 'XX' ? 1 : 2]);
      const lado = (comeca: boolean) => {
        const k = comeca ? fio.app : fio.servidor;
        return new ApertoDeMao({ padrao: c.padrao, comeca, prologo, fixa: parX25519(hex(k.segredo)), passageira: parX25519(hex(k.passageira)), ...(comeca && c.padrao === 'IK' ? { doOutro: hex(fio.servidor.publica) } : {}) });
      };
      const lados = { app: lado(true), servidor: lado(false) };
      // o endereço do aparelho vai na mensagem que leva a chave fixa dele: a primeira do IK, a terceira do XX
      const comOEndereco = c.padrao === 'IK' ? 0 : 2;
      const doAperto = c.mensagens.filter((m) => m.conversa === undefined);
      doAperto.forEach((m, i) => {
        const carga = i === comOEndereco ? hex(fio.app.endereco) : new Uint8Array(0);
        const frente = i === 0 ? [1, c.padrao === 'XX' ? 1 : 2] : [];
        const escrita = lados[m.de].escrever(carga);
        expect(emHex(new Uint8Array([...frente, ...escrita])), `${c.padrao}, mensagem ${i + 1}`).toBe(m.bytes);
        expect(emHex(lados[m.de === 'app' ? 'servidor' : 'app'].ler(escrita))).toBe(emHex(carga));
      });
      const cifras = { app: lados.app.separar(), servidor: lados.servidor.separar() };
      for (const m of c.mensagens.slice(doAperto.length)) {
        const texto = cifras[m.de === 'app' ? 'servidor' : 'app'].receber.decifrar(hex(m.bytes));
        expect(emHex(texto)).toBe(`00${m.conversa}`);
      }
      expect(c.grande.partes.map((p) => p.tamanho)).toEqual([65_535, GRANDE.length + 2 * 17 - 65_535]);
    }
    expect(fio.recusadas.map((r) => r.codigo)).toEqual([4400, 4400, 4400, 4400, 4401, 4400, 4400]);
  });

  it('os recados são lidos como dito, e o que não se entende é ignorado (§5.11)', () => {
    const { recados } = JSON.parse(readFileSync(ARQUIVO, 'utf8')) as Casos;
    expect(recados.filter((r) => r.recado === null)).toHaveLength(RECADOS_IGNORADOS.length);
    for (const r of recados) expect(lerRecado(hex(r.bytes)), r.nome).toEqual(r.recado);
  });
});
