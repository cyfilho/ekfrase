// SPDX-License-Identifier: MPL-2.0

/**
 * Os CASOS CONGELADOS da lista de membros (`docs/protocolo/membros/casos.json`, `npm run conformidade`): uma lista inteira
 * (dono, convite, aceita, papel, sai, epoca, cancela) feita com sementes fixas, o estado que sai dela, as entradas
 * recusadas com o erro de cada uma, o link do convite e as épocas do dono (identidade §14.1). Quem fizer uma
 * implementação em outra linguagem confere com o mesmo arquivo.
 *
 * Com `EKFRASE_GERAR_CASOS=1`, o arquivo é escrito de novo (só quando o formato mudar de propósito: é contrato).
 */
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  apresentarAparelho,
  bytesCanonicos,
  chaveDeCaixa,
  chaveDoDono,
  chaveDeDocumento,
  declararCaixa,
  EPOCAS_POR_GERACAO,
  epocaSeguinte,
  identidadeDaSemente,
  paraBase64url,
  publicasParaJson,
  type Identidade,
} from '../packages/identidade/src/index.ts';
import {
  cabeNoRegistro,
  chaveAbertos,
  chaveDeCapituloFechado,
  chaveDeEscopoDoDono,
  chaveDoDocNoEscopo,
  codigoDoSegredo,
  derivarDoEscopoAberto,
  entregarEscopo,
  escopoDoDoc,
  escreverLink,
  escreverLinkV2,
  idDaEntrada,
  lerLink,
  lerLinkV2,
  lerRegistro,
  montarEntrada,
  montarEntradaV2,
  nomeDoEspacoDe,
  type EntradaDeMembros,
  type EntradaDeMembrosV2,
} from '../packages/sincronia/src/index.ts';
import { bytesToHex, hexToBytes } from '@noble/hashes/utils.js';

const ARQUIVO = new URL('../docs/protocolo/membros/casos.json', import.meta.url);
const ARQUIVO_V2 = new URL('../docs/protocolo/membros/casos-v2.json', import.meta.url);
const semente = (n: number, b: number) => new Uint8Array(n).map((_, i) => (b + i) & 0xff);

function gerar() {
  const pessoa = (b: number) => identidadeDaSemente(semente(16, b));
  const aparelho = (b: number) => identidadeDaSemente(semente(32, b));
  const ana = pessoa(0x10);
  const bia = pessoa(0x20);
  const caio = pessoa(0x30);
  const quem = (p: Identidade, a: Identidade, nome: string) => ({ identidade: a, certificado: apresentarAparelho(p, a, nome, 1_796_000_000_000) });
  const qa = quem(ana, aparelho(0x40), 'PC da Ana');
  const qb = quem(bia, aparelho(0x50), 'Notebook da Bia');
  const qc = quem(caio, aparelho(0x60), 'Celular do Caio');
  const sal = paraBase64url(semente(16, 0x70));
  const espaco = nomeDoEspacoDe(ana.endereco, sal) as string;
  const segredos = [semente(32, 0x80), semente(32, 0x90), semente(32, 0xa0)];
  const T = 1_796_300_000_000;
  const reg: EntradaDeMembros[] = [];
  const ult = () => (reg.length ? { n: reg.length, id: idDaEntrada(reg[reg.length - 1] as EntradaDeMembros) } : null);
  const por = (q: typeof qa, acao: Parameters<typeof montarEntrada>[3], c: Parameters<typeof montarEntrada>[4]) => {
    const e = montarEntrada(q, espaco, ult(), acao, c, T + reg.length * 1000);
    reg.push(e);
    return e;
  };
  por(qa, 'dono', { pessoa: publicasParaJson(ana.publicas), papel: 'dono', sal, epoca: 0 });
  const c1 = por(qa, 'convite', { papel: 'editor', codigo: codigoDoSegredo(segredos[0]!), ate: T + 86_400_000 });
  por(qb, 'aceita', { pessoa: publicasParaJson(bia.publicas), papel: 'editor', alvo: c1.n, segredo: paraBase64url(segredos[0]!) });
  const c2 = por(qa, 'convite', { papel: 'leitor', codigo: codigoDoSegredo(segredos[1]!), ate: T + 86_400_000 });
  por(qc, 'aceita', { pessoa: publicasParaJson(caio.publicas), papel: 'leitor', alvo: c2.n, segredo: paraBase64url(segredos[1]!) });
  por(qa, 'papel', { pessoa: publicasParaJson(caio.publicas), papel: 'editor' });
  por(qa, 'sai', { pessoa: publicasParaJson(bia.publicas), epoca: 1 << 20 });
  por(qa, 'epoca', { epoca: 2 << 20 });
  const c3 = por(qa, 'convite', { papel: 'leitor', codigo: codigoDoSegredo(segredos[2]!), ate: T + 86_400_000 });
  por(qa, 'cancela', { alvo: c3.n });

  const depois = { n: reg.length, id: idDaEntrada(reg[reg.length - 1] as EntradaDeMembros) };
  const recusadas: Array<{ nome: string; entrada: unknown; erro: string }> = [];
  const r = (nome: string, entrada: unknown, erro: string) => recusadas.push({ nome, entrada, erro });
  r('o Caio convida (não é o dono)', montarEntrada(qc, espaco, depois, 'convite', { papel: 'leitor', codigo: codigoDoSegredo(segredos[2]!), ate: T * 2 }, T + 20_000), 'quem');
  r('o convite cancelado', montarEntrada(qb, espaco, depois, 'aceita', { pessoa: publicasParaJson(bia.publicas), papel: 'leitor', alvo: c3.n, segredo: paraBase64url(segredos[2]!) }, T + 20_000), 'regra');
  r('o convite usado', montarEntrada(qb, espaco, depois, 'aceita', { pessoa: publicasParaJson(bia.publicas), papel: 'editor', alvo: c1.n, segredo: paraBase64url(segredos[0]!) }, T + 20_000), 'regra');
  r('a época que não cresce', montarEntrada(qa, espaco, depois, 'epoca', { epoca: 2 << 20 }, T + 20_000), 'regra');
  r('tirar quem já saiu', montarEntrada(qa, espaco, depois, 'sai', { pessoa: publicasParaJson(bia.publicas), epoca: (2 << 20) + 1 }, T + 20_000), 'regra');
  r('o número errado', montarEntrada(qa, espaco, { n: depois.n + 1, id: depois.id }, 'cancela', { alvo: c2.n }, T + 20_000), 'ordem');
  r('o anterior errado', montarEntrada(qa, espaco, { n: depois.n, id: idDaEntrada(reg[0] as EntradaDeMembros) }, 'cancela', { alvo: c2.n }, T + 20_000), 'ordem');
  r('mexida depois de assinada', { ...montarEntrada(qa, espaco, depois, 'papel', { pessoa: publicasParaJson(caio.publicas), papel: 'leitor' }, T + 20_000), papel: 'editor' }, 'assinatura');
  r('um campo que a ação não usa', { ...montarEntrada(qa, espaco, depois, 'cancela', { alvo: c2.n }, T + 20_000), sal }, 'formato');
  r('o certificado estragado', { ...montarEntrada(qa, espaco, depois, 'cancela', { alvo: c2.n }, T + 20_000), certificado: { ...(qa.certificado as object), nome: 'Outro' } }, 'certificado');

  const g1 = chaveDeCaixa(semente(16, 0x10), 1).segredo;
  const g2 = chaveDeCaixa(semente(16, 0x10), 2).segredo;
  const doc = '019a0000-0000-4000-8000-0000000000aa';
  const chaves = [chaveDoDono(g1, doc, 0), chaveDoDono(g1, doc, 1 << 20), chaveDoDono(g2, doc, 2 << 20)];
  return {
    versao: 1,
    pessoas: { ana: { semente: bytesToHex(semente(16, 0x10)), endereco: ana.endereco }, bia: { semente: bytesToHex(semente(16, 0x20)), endereco: bia.endereco }, caio: { semente: bytesToHex(semente(16, 0x30)), endereco: caio.endereco } },
    espaco,
    sal,
    registro: reg,
    ids: reg.map(idDaEntrada),
    estado: {
      dono: ana.endereco,
      membros: { [caio.endereco]: 'editor' },
      saidas: { [bia.endereco]: { papel: 'editor', epoca: 1 << 20 } },
      epocas: [0, 1 << 20, 2 << 20],
      atual: 2 << 20,
    },
    recusadas,
    epocas: [
      { atual: 0, geracao: 1, seguinte: 1 << 20 },
      { atual: 1 << 20, geracao: 1, seguinte: (1 << 20) + 1 },
      { atual: (1 << 20) + 1, geracao: 2, seguinte: 2 << 20 },
      { atual: 2 << 20, geracao: 1, seguinte: null },
    ],
    chavesDoDono: chaves.map((k, i) => ({ geracao: i < 2 ? 1 : 2, segredo: bytesToHex(i < 2 ? g1 : g2), doc, epoca: k.epoca, chave: bytesToHex(k.chave) })),
    link: {
      texto: escreverLink({ espaco, n: c1.n, segredo: segredos[0]!, doc, chaves: [chaves[0]!] }),
      espaco,
      n: c1.n,
      segredo: paraBase64url(segredos[0]!),
      doc,
      chaves: [{ epoca: 0, chave: paraBase64url(chaves[0]!.chave) }],
    },
  };
}

type Casos = ReturnType<typeof gerar>;

describe('a lista de membros: os casos congelados (docs/protocolo/membros/casos.json)', () => {
  it('o arquivo existe (ou é gerado com EKFRASE_GERAR_CASOS=1) e o mesmo código dá os mesmos bytes', () => {
    const novo = gerar();
    if (process.env['EKFRASE_GERAR_CASOS'] === '1' || !existsSync(ARQUIVO)) writeFileSync(ARQUIVO, `${JSON.stringify(novo, null, 2)}\n`);
    const c = JSON.parse(readFileSync(ARQUIVO, 'utf8')) as Casos;
    expect(new TextDecoder().decode(bytesCanonicos(c.registro as never))).toBe(new TextDecoder().decode(bytesCanonicos(novo.registro as never)));
  });

  const c = (): Casos => JSON.parse(readFileSync(ARQUIVO, 'utf8')) as Casos;

  it('a lista confere e dá o estado do arquivo', () => {
    const k = c();
    expect(k.registro.map((e) => idDaEntrada(e as EntradaDeMembros))).toEqual(k.ids);
    const r = lerRegistro(k.espaco, k.registro);
    expect(r.ok).toBe(true);
    if (!r.ok || !r.estado) return;
    expect(r.estado.dono.endereco).toBe(k.estado.dono);
    expect(Object.fromEntries([...r.estado.membros].map(([e, m]) => [e, m.papel]))).toEqual(k.estado.membros);
    expect(Object.fromEntries([...r.estado.saidas].map(([e, s]) => [e, { papel: s.papel, epoca: s.epoca }]))).toEqual(k.estado.saidas);
    expect(r.estado.epocas).toEqual(k.estado.epocas);
    expect(r.estado.atual).toBe(k.estado.atual);
  });

  it('cada entrada recusada dá o erro do arquivo', () => {
    const k = c();
    const r = lerRegistro(k.espaco, k.registro);
    if (!r.ok) throw new Error('lista');
    for (const x of k.recusadas) expect([x.nome, cabeNoRegistro(r.estado, k.espaco, x.entrada)]).toEqual([x.nome, { ok: false, erro: x.erro }]);
  });

  it('as épocas e as chaves do dono, e o link', () => {
    const k = c();
    for (const e of k.epocas) expect(epocaSeguinte(e.atual, e.geracao)).toBe(e.seguinte);
    for (const x of k.chavesDoDono) expect(bytesToHex(chaveDoDono(hexToBytes(x.segredo), x.doc, x.epoca).chave)).toBe(x.chave);
    const l = lerLink(k.link.texto);
    expect(l && { espaco: l.espaco, n: l.n, segredo: paraBase64url(l.segredo), doc: l.doc, chaves: l.chaves.map((x) => ({ epoca: x.epoca, chave: paraBase64url(x.chave) })) }).toEqual({
      espaco: k.link.espaco,
      n: k.link.n,
      segredo: k.link.segredo,
      doc: k.link.doc,
      chaves: k.link.chaves,
    });
    expect(chaveDeDocumento(k.link.doc, 0, hexToBytes(k.chavesDoDono[0]!.chave)).epoca).toBe(0);
  });
});

function gerarV2() {
  const pessoa = (b: number) => identidadeDaSemente(semente(16, b));
  const aparelho = (b: number) => identidadeDaSemente(semente(32, b));
  const ana = pessoa(0x11);
  const bia = pessoa(0x22);
  const caio = pessoa(0x33);
  const davi = pessoa(0x44);
  const g1Ana = chaveDeCaixa(semente(16, 0x11), 1);
  const decBia = declararCaixa(semente(16, 0x22), 1);
  const quem = (p: Identidade, a: Identidade, nome: string) => ({ identidade: a, certificado: apresentarAparelho(p, a, nome, 1_796_000_000_000) });
  const qa = quem(ana, aparelho(0x51), 'PC da Ana');
  const qb = quem(bia, aparelho(0x61), 'Notebook da Bia');
  const qc = quem(caio, aparelho(0x71), 'Celular do Caio');
  const qd = quem(davi, aparelho(0x81), 'Tablet do Davi');
  const sal = paraBase64url(semente(16, 0x91));
  const espaco = nomeDoEspacoDe(ana.endereco, sal) as string;
  const segredos = [semente(32, 0xa1), semente(32, 0xb1), semente(32, 0xc1), semente(32, 0xd1)];
  const T = 1_796_300_000_000;
  const TAG = '0011223344556677';
  const ESCOPO_CAP = `cap:${TAG}`;
  const DOC_HIST = '019d0000-0000-4000-8000-000000000001';
  const DOC_PLAN = `p.${DOC_HIST}`;
  const DOC_CENA = `k.${TAG}.019d0000-0000-4000-8000-000000000011`;
  const DOC_COM = `c.${TAG}.019d0000-0000-4000-8000-000000000011`;

  const reg: EntradaDeMembrosV2[] = [];
  const ult = () => (reg.length ? { n: reg.length, id: idDaEntrada(reg[reg.length - 1] as EntradaDeMembros) } : null);
  const por = (q: typeof qa, acao: Parameters<typeof montarEntradaV2>[3], c: Parameters<typeof montarEntradaV2>[4]) => {
    const e = montarEntradaV2(q, espaco, ult(), acao, c, T + reg.length * 1000);
    reg.push(e);
    return e;
  };
  const e1 = EPOCAS_POR_GERACAO;
  por(qa, 'dono', { pessoa: publicasParaJson(ana.publicas), papel: 'dono', sal, epoca: e1 });
  const kAb1 = chaveDeEscopoDoDono(g1Ana.segredo, espaco, 'abertos', e1);
  const c1 = por(qa, 'convite', { papel: 'escritor', escopos: ['*'], codigo: codigoDoSegredo(segredos[0]!), ate: T + 86_400_000 });
  por(qb, 'aceita', {
    pessoa: publicasParaJson(bia.publicas),
    papel: 'escritor',
    escopos: ['*'],
    alvo: c1.n,
    segredo: paraBase64url(segredos[0]!),
  });
  const c2 = por(qa, 'convite', { papel: 'comentador', escopos: ['capa', ESCOPO_CAP], codigo: codigoDoSegredo(segredos[1]!), ate: T + 86_400_000 });
  por(qc, 'aceita', {
    pessoa: publicasParaJson(caio.publicas),
    papel: 'comentador',
    escopos: ['capa', ESCOPO_CAP],
    alvo: c2.n,
    segredo: paraBase64url(segredos[1]!),
  });
  por(qa, 'papel', { pessoa: publicasParaJson(caio.publicas), papel: 'leitor', escopos: ['capa', ESCOPO_CAP] });
  const e2 = e1 + 1;
  por(qa, 'escopo', {
    escopo: ESCOPO_CAP,
    fechado: true,
    epoca: e2,
  });
  por(qc, 'sair', { pessoa: publicasParaJson(caio.publicas) });
  const e3 = e2 + 1;
  por(qa, 'epoca', { epoca: e3 });
  const e4 = e3 + 1;
  por(qa, 'escopo', { escopo: ESCOPO_CAP, fechado: false, epoca: e4 });
  const c3 = por(qa, 'convite', { papel: 'leitor', escopos: ['capa'], codigo: codigoDoSegredo(segredos[2]!), ate: T + 86_400_000 });
  por(qa, 'cancela', { alvo: c3.n });
  const c4 = por(qa, 'convite', { papel: 'escritor', escopos: ['*'], codigo: codigoDoSegredo(segredos[3]!), ate: T + 86_400_000 });
  por(qd, 'aceita', { pessoa: publicasParaJson(davi.publicas), papel: 'escritor', escopos: ['*'], alvo: c4.n, segredo: paraBase64url(segredos[3]!) });
  const e5 = e4 + 1;
  por(qa, 'sai', { pessoa: publicasParaJson(davi.publicas), epoca: e5 });

  const depois = { n: reg.length, id: idDaEntrada(reg[reg.length - 1] as EntradaDeMembros) };
  const recusadas: Array<{ nome: string; entrada: unknown; erro: string }> = [];
  const r = (nome: string, entrada: unknown, erro: string) => recusadas.push({ nome, entrada, erro });
  r('misturar entrada v1 em lista v2', montarEntrada(qa, espaco, depois, 'cancela', { alvo: c3.n }, T + 30_000), 'regra');
  r('sair assinado pelo dono em nome do membro', montarEntradaV2(qa, espaco, depois, 'sair', { pessoa: publicasParaJson(bia.publicas) }, T + 30_000), 'quem');
  r('escopo assinado por quem não é o dono', montarEntradaV2(qb, espaco, depois, 'escopo', { escopo: ESCOPO_CAP, fechado: true, epoca: e5 + 1 }, T + 30_000), 'quem');
  const kCap6F = chaveDeEscopoDoDono(g1Ana.segredo, espaco, ESCOPO_CAP, e5 + 1, true);
  r('escopo fechado entregue a quem só tem *', montarEntradaV2(qa, espaco, depois, 'escopo', { escopo: ESCOPO_CAP, fechado: true, epoca: e5 + 1, chaves: [entregarEscopo(kCap6F, decBia)!] }, T + 30_000), 'regra');
  r('escopos vazio', { ...montarEntradaV2(qa, espaco, depois, 'convite', { papel: 'leitor', escopos: ['capa'], codigo: codigoDoSegredo(segredos[2]!), ate: T * 2 }, T + 30_000), escopos: [] }, 'formato');
  r('convite cancelado', montarEntradaV2(qc, espaco, depois, 'aceita', { pessoa: publicasParaJson(caio.publicas), papel: 'leitor', escopos: ['capa'], alvo: c3.n, segredo: paraBase64url(segredos[2]!) }, T + 30_000), 'regra');
  // RA-1/B3 e B4: a tag tem 16 hex e os escopos de um membro são só `*`, `capa`, `plan` e `cap:<tag>`
  const conviteCom = (escopos: unknown) => ({ ...montarEntradaV2(qa, espaco, depois, 'convite', { papel: 'leitor', escopos: ['capa'], codigo: codigoDoSegredo(segredos[2]!), ate: T * 2 }, T + 30_000), escopos });
  r('escopos com um nome inventado (abertos)', conviteCom(['capa', 'abertos']), 'formato');
  r('escopos com cap: sem tag', conviteCom(['capa', 'cap:']), 'formato');
  r('escopos com x*y', conviteCom(['x*y']), 'formato');
  r('escopos com a tag p (o planejamento)', conviteCom(['capa', 'cap:p']), 'formato');
  r('escopos com a tag em maiúsculas', conviteCom(['capa', 'cap:AABBCCDDEEFF0011']), 'formato');
  r('escopos com a tag curta', conviteCom(['capa', 'cap:00112233']), 'formato');
  r('ação escopo com a tag p', { ...montarEntradaV2(qa, espaco, depois, 'escopo', { escopo: ESCOPO_CAP, fechado: true, epoca: e5 + 1 }, T + 30_000), escopo: 'cap:p' }, 'formato');
  r('dono v2 com época menor que 2^20', montarEntradaV2(qa, espaco, null, 'dono', { pessoa: publicasParaJson(ana.publicas), papel: 'dono', sal, epoca: 0 }, T), 'regra_inicial');

  const hkdfAbertos = chaveAbertos(g1Ana.segredo, espaco, e1);
  const hkdfCapa = derivarDoEscopoAberto(hkdfAbertos, 'capa');
  const hkdfPlan = derivarDoEscopoAberto(hkdfAbertos, 'plan');
  const hkdfCap = derivarDoEscopoAberto(hkdfAbertos, ESCOPO_CAP);
  const hkdfCapFechado = chaveDeCapituloFechado(g1Ana.segredo, espaco, TAG, e1);
  return {
    versao: 2,
    pessoas: {
      ana: { semente: bytesToHex(semente(16, 0x11)), endereco: ana.endereco },
      bia: { semente: bytesToHex(semente(16, 0x22)), endereco: bia.endereco },
      caio: { semente: bytesToHex(semente(16, 0x33)), endereco: caio.endereco },
      davi: { semente: bytesToHex(semente(16, 0x44)), endereco: davi.endereco },
    },
    espaco,
    sal,
    registro: reg,
    ids: reg.map(idDaEntrada),
    estado: {
      versao: 2,
      dono: ana.endereco,
      membros: { [bia.endereco]: { papel: 'escritor', escopos: ['*'] } },
      saidas: {
        [caio.endereco]: { papel: 'leitor', epoca: e2 + 1 },
        [davi.endereco]: { papel: 'escritor', epoca: e5 },
      },
      fechados: [],
      epocas: [e1, e2, e3, e4, e5],
      atual: e5,
    },
    recusadas,
    // o escopo de cada documento (RA-1/B3: `k.p.<uuid>` não é capítulo; `c.p.<uuid>` é sempre o planejamento)
    escoposDosDocs: [
      { doc: DOC_HIST, escopo: 'capa' },
      { doc: `c.${DOC_HIST}`, escopo: 'capa' },
      { doc: DOC_PLAN, escopo: 'plan' },
      { doc: `c.p.${DOC_HIST}`, escopo: 'plan' },
      { doc: DOC_CENA, escopo: ESCOPO_CAP },
      { doc: DOC_COM, escopo: ESCOPO_CAP },
      { doc: `k.p.${DOC_HIST}`, escopo: null },
      { doc: `k.abc.${DOC_HIST}`, escopo: null },
      { doc: `k.AABBCCDDEEFF0011.${DOC_HIST}`, escopo: null },
      { doc: `c.abc.${DOC_HIST}`, escopo: null },
      { doc: 'k.', escopo: null },
      { doc: 'p.', escopo: null },
    ] as Array<{ doc: string; escopo: string | null }>,
    chavesDeEscopo: {
      geracao1: bytesToHex(g1Ana.segredo),
      epoca: e1,
      tag: TAG,
      kAbertos: bytesToHex(hkdfAbertos),
      kCapa: bytesToHex(hkdfCapa),
      kPlan: bytesToHex(hkdfPlan),
      kCap: bytesToHex(hkdfCap),
      kCapFechado: bytesToHex(hkdfCapFechado),
      docs: [
        { doc: DOC_HIST, escopo: 'capa', chave: bytesToHex(chaveDoDocNoEscopo(hkdfCapa, DOC_HIST, e1).chave) },
        { doc: DOC_PLAN, escopo: 'plan', chave: bytesToHex(chaveDoDocNoEscopo(hkdfPlan, DOC_PLAN, e1).chave) },
        { doc: DOC_CENA, escopo: ESCOPO_CAP, chave: bytesToHex(chaveDoDocNoEscopo(hkdfCap, DOC_CENA, e1).chave) },
        { doc: DOC_COM, escopo: ESCOPO_CAP, chave: bytesToHex(chaveDoDocNoEscopo(hkdfCap, DOC_COM, e1).chave) },
      ],
    },
    linkV2: {
      texto: escreverLinkV2({ espaco, n: c1.n, segredo: segredos[0]!, doc: DOC_HIST, chaves: [kAb1] }),
      espaco,
      n: c1.n,
      segredo: paraBase64url(segredos[0]!),
      doc: DOC_HIST,
      chaves: [{ escopo: 'abertos', epoca: e1, chave: paraBase64url(kAb1.chave) }],
    },
  };
}

type CasosV2 = ReturnType<typeof gerarV2>;

describe('a lista de membros v2: os casos congelados (docs/protocolo/membros/casos-v2.json)', () => {
  it('o arquivo existe (ou é gerado com EKFRASE_GERAR_CASOS=1) e o mesmo código dá os mesmos bytes', () => {
    const novo = gerarV2();
    if (process.env['EKFRASE_GERAR_CASOS'] === '1' || !existsSync(ARQUIVO_V2)) writeFileSync(ARQUIVO_V2, `${JSON.stringify(novo, null, 2)}\n`);
    const c = JSON.parse(readFileSync(ARQUIVO_V2, 'utf8')) as CasosV2;
    expect(new TextDecoder().decode(bytesCanonicos(c.registro as never))).toBe(new TextDecoder().decode(bytesCanonicos(novo.registro as never)));
  });

  const c2 = (): CasosV2 => JSON.parse(readFileSync(ARQUIVO_V2, 'utf8')) as CasosV2;

  it('a lista v2 confere e dá o estado do arquivo', () => {
    const k = c2();
    expect(k.registro.map((e) => idDaEntrada(e as EntradaDeMembros))).toEqual(k.ids);
    const r = lerRegistro(k.espaco, k.registro);
    expect(r.ok).toBe(true);
    if (!r.ok || !r.estado) return;
    expect(r.estado.versao).toBe(2);
    expect(r.estado.dono.endereco).toBe(k.estado.dono);
    expect(Object.fromEntries([...r.estado.membros].map(([e, m]) => [e, { papel: m.papel, escopos: m.escopos }]))).toEqual(k.estado.membros);
    expect(Object.fromEntries([...r.estado.saidas].map(([e, s]) => [e, { papel: s.papel, epoca: s.epoca }]))).toEqual(k.estado.saidas);
    expect([...r.estado.fechados]).toEqual(k.estado.fechados);
    expect(r.estado.epocas).toEqual(k.estado.epocas);
    expect(r.estado.atual).toBe(k.estado.atual);
  });

  it('cada entrada recusada v2 dá o erro do arquivo', () => {
    const k = c2();
    const r = lerRegistro(k.espaco, k.registro);
    if (!r.ok) throw new Error('lista v2');
    for (const x of k.recusadas) {
      if (x.erro === 'regra_inicial') expect([x.nome, cabeNoRegistro(null, k.espaco, x.entrada)]).toEqual([x.nome, { ok: false, erro: 'regra' }]);
      else expect([x.nome, cabeNoRegistro(r.estado, k.espaco, x.entrada)]).toEqual([x.nome, { ok: false, erro: x.erro }]);
    }
  });

  it('o escopo de cada documento (RA-1/B3), no TS e na ponte (PHP)', () => {
    const k = c2();
    expect(k.escoposDosDocs.length).toBeGreaterThan(0);
    for (const x of k.escoposDosDocs) expect([x.doc, escopoDoDoc(x.doc)]).toEqual([x.doc, x.escopo]);
    const php = existsSync('C:/xampp/php/php.exe') ? 'C:/xampp/php/php.exe' : 'php';
    const sincronia = fileURLToPath(new URL('../ponte/src/Sincronia.php', import.meta.url)).replace(/\\/g, '/');
    const r = spawnSync(php, ['-r', `require '${sincronia}'; echo json_encode(array_map(fn ($d) => \\Ekfrase\\Ponte\\Docs::escopoDoDoc($d), json_decode(stream_get_contents(STDIN), true)));`], {
      input: JSON.stringify(k.escoposDosDocs.map((x) => x.doc)),
      encoding: 'utf8',
    });
    if (r.error) return; // sem PHP neste computador: o ponte.test.ts e o CI conferem
    expect(r.stderr).toBe('');
    expect(JSON.parse(r.stdout)).toEqual(k.escoposDosDocs.map((x) => x.escopo));
  });

  it('as chaves HKDF por escopo e o link v2', () => {
    const k = c2();
    const g1 = hexToBytes(k.chavesDeEscopo.geracao1);
    const ab = chaveAbertos(g1, k.espaco, k.chavesDeEscopo.epoca);
    expect(bytesToHex(ab)).toBe(k.chavesDeEscopo.kAbertos);
    expect(bytesToHex(derivarDoEscopoAberto(ab, 'capa'))).toBe(k.chavesDeEscopo.kCapa);
    expect(bytesToHex(derivarDoEscopoAberto(ab, 'plan'))).toBe(k.chavesDeEscopo.kPlan);
    expect(bytesToHex(derivarDoEscopoAberto(ab, `cap:${k.chavesDeEscopo.tag}`))).toBe(k.chavesDeEscopo.kCap);
    expect(bytesToHex(chaveDeCapituloFechado(g1, k.espaco, k.chavesDeEscopo.tag, k.chavesDeEscopo.epoca))).toBe(k.chavesDeEscopo.kCapFechado);
    for (const d of k.chavesDeEscopo.docs) {
      const kEsc = d.escopo === 'capa' ? derivarDoEscopoAberto(ab, 'capa') : d.escopo === 'plan' ? derivarDoEscopoAberto(ab, 'plan') : derivarDoEscopoAberto(ab, d.escopo);
      expect(bytesToHex(chaveDoDocNoEscopo(kEsc, d.doc, k.chavesDeEscopo.epoca).chave)).toBe(d.chave);
    }
    const l = lerLinkV2(k.linkV2.texto);
    expect(l && { espaco: l.espaco, n: l.n, segredo: paraBase64url(l.segredo), doc: l.doc, chaves: l.chaves.map((x) => ({ escopo: x.escopo, epoca: x.epoca, chave: paraBase64url(x.chave) })) }).toEqual({
      espaco: k.linkV2.espaco,
      n: k.linkV2.n,
      segredo: k.linkV2.segredo,
      doc: k.linkV2.doc,
      chaves: k.linkV2.chaves,
    });
  });
});
