// SPDX-License-Identifier: MPL-2.0

/**
 * Os CASOS CONGELADOS da lista de membros (`docs/protocolo/membros/casos.json`, `npm run conformidade`): uma lista inteira
 * (dono, convite, aceita, papel, sai, epoca, cancela) feita com sementes fixas, o estado que sai dela, as entradas
 * recusadas com o erro de cada uma, o link do convite e as épocas do dono (identidade §14.1). Quem fizer uma
 * implementação em outra linguagem confere com o mesmo arquivo.
 *
 * Com `EKFRASE_GERAR_CASOS=1`, o arquivo é escrito de novo (só quando o formato mudar de propósito: é contrato).
 *
 * `casos-v2.json` é a lista `v: 2` da X9-1 e `casos-v2-admin.json` a da B7 (o administrador e a árvore 2); os dois
 * primeiros não mudam com a B7.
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
  arvoreDaEpoca,
  cabeNoRegistro,
  chaveAbertos,
  chaveDeCapituloFechado,
  chaveDeEscopoDoDono,
  chaveDoDocNoEscopo,
  codigoDoSegredo,
  derivarDeCaps,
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
  montarEntradaComArvore,
  montarEntradaV2,
  nomeDoEspacoDe,
  papelNoDoc,
  relerRegistroGuardado,
  type EntradaDeMembros,
  type EntradaDeMembrosV2,
  type EstadoDosMembros,
  type Papel,
} from '../packages/sincronia/src/index.ts';
import { bytesToHex, hexToBytes } from '@noble/hashes/utils.js';

const ARQUIVO = new URL('../docs/protocolo/membros/casos.json', import.meta.url);
const ARQUIVO_V2 = new URL('../docs/protocolo/membros/casos-v2.json', import.meta.url);
const ARQUIVO_V2_ADMIN = new URL('../docs/protocolo/membros/casos-v2-admin.json', import.meta.url);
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

/**
 * B7 (`casos-v2-admin.json`): o administrador, as épocas sorteadas, o escopo `caps` e a árvore 2, com o campo `arvore`. As
 * caixas das entregas são bytes fixos: a lista confere para quem vai cada chave, de que escopo e época, e nunca abre a
 * caixa (a cifra sorteia bytes a cada vez, e o arquivo precisa sair igual). Abrir as caixas é dos testes de unidade.
 */
function gerarV2Admin() {
  const pessoa = (b: number) => identidadeDaSemente(semente(16, b));
  const aparelho = (b: number) => identidadeDaSemente(semente(32, b));
  const ana = pessoa(0x12);
  const bia = pessoa(0x23);
  const caio = pessoa(0x34);
  const davi = pessoa(0x45);
  const erik = pessoa(0x56);
  const g1Ana = chaveDeCaixa(semente(16, 0x12), 1);
  const quem = (p: Identidade, a: Identidade, nome: string) => ({ identidade: a, certificado: apresentarAparelho(p, a, nome, 1_796_000_000_000) });
  const qa = quem(ana, aparelho(0x52), 'PC da Ana');
  const qb = quem(bia, aparelho(0x62), 'Notebook da Bia');
  const qc = quem(caio, aparelho(0x72), 'Celular do Caio');
  const qd = quem(davi, aparelho(0x82), 'Tablet do Davi');
  const qe = quem(erik, aparelho(0x92), 'PC do Erik');
  const sal = paraBase64url(semente(16, 0x93));
  const espaco = nomeDoEspacoDe(ana.endereco, sal) as string;
  const segredos = [0xa2, 0xb2, 0xc2, 0xd2, 0xe2, 0xf2, 0x13, 0x24].map((b) => semente(32, b));
  const T = 1_796_300_000_000;
  const TAG = '0011223344556677';
  const CAP = `cap:${TAG}`;
  const DOC_HIST = '019e0000-0000-4000-8000-000000000001';
  const DOC_PLAN = `p.${DOC_HIST}`;
  const DOC_CENA = `k.${TAG}.019e0000-0000-4000-8000-000000000011`;
  const DOC_COM = `c.${TAG}.019e0000-0000-4000-8000-000000000011`;
  const CAIXA = paraBase64url(semente(80, 0xe7));
  const ent = (p: Identidade, escopo: string, epoca: number) => ({ para: p.endereco, escopo, epoca, geracao: 1, caixa: CAIXA });
  const pub = (p: Identidade) => publicasParaJson(p.publicas);
  const e1 = EPOCAS_POR_GERACAO;
  const [e2, e3, e4, e5, e6] = [1, 2, 3, 4, 5].map((i) => e1 + i) as [number, number, number, number, number];
  type Campos = Parameters<typeof montarEntradaComArvore>[4];

  // a lista principal: a Bia administra, o Davi entra como segundo administrador, o Caio comenta nos capítulos (`caps`)
  const reg: EntradaDeMembrosV2[] = [];
  const ult = (r: EntradaDeMembrosV2[]) => (r.length ? { n: r.length, id: idDaEntrada(r[r.length - 1] as EntradaDeMembros) } : null);
  const por = (q: typeof qa, acao: Parameters<typeof montarEntradaComArvore>[3], c: Campos) => {
    const e = montarEntradaComArvore(q, espaco, ult(reg), acao, c, T + reg.length * 1000);
    reg.push(e);
    return e;
  };
  const ate = T + 86_400_000;
  por(qa, 'dono', { pessoa: pub(ana), papel: 'dono', sal, epoca: e1 });
  const c1 = por(qa, 'convite', { papel: 'admin', escopos: ['*'], codigo: codigoDoSegredo(segredos[0]!), ate });
  por(qb, 'aceita', { pessoa: pub(bia), papel: 'admin', escopos: ['*'], alvo: c1.n, segredo: paraBase64url(segredos[0]!), chaves: [ent(bia, 'abertos', e1)] });
  const c2 = por(qb, 'convite', { papel: 'escritor', escopos: ['caps'], codigo: codigoDoSegredo(segredos[1]!), ate });
  por(qc, 'aceita', { pessoa: pub(caio), papel: 'escritor', escopos: ['caps'], alvo: c2.n, segredo: paraBase64url(segredos[1]!), chaves: [ent(caio, 'caps', e1)] });
  const c3 = por(qb, 'convite', { papel: 'leitor', escopos: ['capa'], codigo: codigoDoSegredo(segredos[2]!), ate });
  por(qb, 'cancela', { alvo: c3.n });
  por(qb, 'papel', { pessoa: pub(caio), papel: 'comentador', escopos: ['capa', 'caps'], chaves: [ent(caio, 'capa', e1)] });
  // a Bia fecha o capítulo: época sorteada, a chave vai também à Ana
  por(qb, 'escopo', { escopo: CAP, fechado: true, epoca: e2, chaves: [ent(ana, CAP, e2), ent(bia, CAP, e2)] });
  const c4 = por(qb, 'convite', { papel: 'leitor', escopos: ['capa'], codigo: codigoDoSegredo(segredos[3]!), ate });
  por(qe, 'aceita', { pessoa: pub(erik), papel: 'leitor', escopos: ['capa'], alvo: c4.n, segredo: paraBase64url(segredos[3]!), chaves: [ent(erik, 'capa', e1)] });
  // a Bia tira o Erik: época global sorteada (abertos e o capítulo fechado vão à Ana)
  por(qb, 'sai', {
    pessoa: pub(erik),
    epoca: e3,
    chaves: [ent(ana, 'abertos', e3), ent(bia, 'abertos', e3), ent(ana, CAP, e3), ent(bia, CAP, e3), ent(caio, 'capa', e3), ent(caio, 'caps', e3)],
  });
  const c5 = por(qa, 'convite', { papel: 'admin', escopos: ['*'], codigo: codigoDoSegredo(segredos[4]!), ate });
  por(qd, 'aceita', { pessoa: pub(davi), papel: 'admin', escopos: ['*'], alvo: c5.n, segredo: paraBase64url(segredos[4]!), chaves: [ent(davi, 'abertos', e3)] });
  // a Bia completa as chaves do Davi (o papel não muda)
  por(qb, 'papel', { pessoa: pub(davi), papel: 'admin', escopos: ['*'], chaves: [ent(davi, CAP, e3)] });
  // a Ana abre uma época global: sai do segredo dela, e ela não recebe nada
  por(qa, 'epoca', {
    epoca: e4,
    chaves: [ent(bia, 'abertos', e4), ent(davi, 'abertos', e4), ent(bia, CAP, e4), ent(davi, CAP, e4), ent(caio, 'capa', e4), ent(caio, 'caps', e4)],
  });
  // a Bia reabre o capítulo: sorteada; o Caio, com `caps`, recebe
  por(qb, 'escopo', { escopo: CAP, fechado: false, epoca: e5, chaves: [ent(ana, CAP, e5), ent(bia, CAP, e5), ent(davi, CAP, e5), ent(caio, CAP, e5)] });
  const c6 = por(qa, 'convite', { papel: 'admin', escopos: ['*'], codigo: codigoDoSegredo(segredos[5]!), ate });

  // a migração de uma lista da X9-1 (sem o campo), com um editor antigo
  const mig: EntradaDeMembrosV2[] = [];
  const porV2 = (q: typeof qa, acao: Parameters<typeof montarEntradaV2>[3], c: Parameters<typeof montarEntradaV2>[4]) => {
    const e = montarEntradaV2(q, espaco, ult(mig), acao, c, T + mig.length * 1000);
    mig.push(e);
    return e;
  };
  const porMig = (q: typeof qa, acao: Parameters<typeof montarEntradaComArvore>[3], c: Campos) => {
    const e = montarEntradaComArvore(q, espaco, ult(mig), acao, c, T + mig.length * 1000);
    mig.push(e);
    return e;
  };
  porV2(qa, 'dono', { pessoa: pub(ana), papel: 'dono', sal, epoca: e1 });
  const m1 = porV2(qa, 'convite', { papel: 'editor', escopos: ['*'], codigo: codigoDoSegredo(segredos[6]!), ate });
  porV2(qb, 'aceita', { pessoa: pub(bia), papel: 'editor', escopos: ['*'], alvo: m1.n, segredo: paraBase64url(segredos[6]!), chaves: [ent(bia, 'abertos', e1)] });
  porMig(qa, 'convite', { papel: 'leitor', escopos: ['capa'], codigo: codigoDoSegredo(segredos[2]!), ate });
  const antesDaArvore2 = mig.length;
  porMig(qa, 'epoca', { epoca: e2, chaves: [ent(bia, 'abertos', e2)] });
  const m2 = porMig(qa, 'convite', { papel: 'leitor', escopos: ['caps'], codigo: codigoDoSegredo(segredos[7]!), ate });
  porMig(qa, 'papel', { pessoa: pub(bia), papel: 'editor', escopos: ['*'], chaves: [ent(bia, 'abertos', e2)] });

  // B7-3: os convites abertos de quem deixa de ser administrador caem com ele (tirado, rebaixado ou por conta própria)
  const cai: EntradaDeMembrosV2[] = [];
  const porCai = (q: typeof qa, acao: Parameters<typeof montarEntradaComArvore>[3], c: Campos) => {
    const e = montarEntradaComArvore(q, espaco, ult(cai), acao, c, T + cai.length * 1000);
    cai.push(e);
    return e;
  };
  const novoConvite = (q: typeof qa, papel: Papel, escopos: string[], i: number) => porCai(q, 'convite', { papel, escopos, codigo: codigoDoSegredo(segredos[i]!), ate });
  const entra = (q: typeof qa, p: Identidade, cv: EntradaDeMembrosV2, i: number, chaves: NonNullable<Campos>['chaves']) =>
    porCai(q, 'aceita', { pessoa: pub(p), papel: cv.papel as Papel, escopos: cv.escopos!, alvo: cv.n, segredo: paraBase64url(segredos[i]!), chaves: chaves! });
  porCai(qa, 'dono', { pessoa: pub(ana), papel: 'dono', sal, epoca: e1 });
  entra(qb, bia, novoConvite(qa, 'admin', ['*'], 0), 0, [ent(bia, 'abertos', e1)]);
  const daBia = novoConvite(qb, 'escritor', ['*'], 1);
  const daAna = novoConvite(qa, 'leitor', ['capa'], 2);
  porCai(qa, 'sai', { pessoa: pub(bia), epoca: e2, chaves: [] });
  entra(qc, caio, daAna, 2, [ent(caio, 'capa', e2)]);
  entra(qd, davi, novoConvite(qa, 'admin', ['*'], 3), 3, [ent(davi, 'abertos', e2)]);
  const doDavi = novoConvite(qd, 'leitor', ['capa'], 4);
  porCai(qa, 'papel', { pessoa: pub(davi), papel: 'escritor', escopos: ['*'], chaves: [] });
  entra(qe, erik, novoConvite(qa, 'admin', ['*'], 5), 5, [ent(erik, 'abertos', e2)]);
  const doErik = novoConvite(qe, 'escritor', ['*'], 6);
  porCai(qe, 'sair', { pessoa: pub(erik) });
  const abertoDaAna = novoConvite(qa, 'leitor', ['capa'], 7);

  const recusadas: Array<{ nome: string; lista: 'principal' | 'migracao' | 'convites'; ate: number | null; entrada: unknown; erro: string }> = [];
  const T2 = T + 60_000;
  const r = (nome: string, entrada: unknown, erro: string) => recusadas.push({ nome, lista: 'principal', ate: null, entrada, erro });
  const fim = ult(reg);
  const comArvore = (q: typeof qa, acao: Parameters<typeof montarEntradaComArvore>[3], c: Campos) => montarEntradaComArvore(q, espaco, fim, acao, c, T2);
  const conv = (papel: Papel, escopos: string[]) => ({ papel, escopos, codigo: codigoDoSegredo(segredos[2]!), ate: T * 2 });
  r('o administrador convida outro administrador', comArvore(qb, 'convite', conv('admin', ['*'])), 'quem');
  r('o administrador cancela o convite de um administrador', comArvore(qb, 'cancela', { alvo: c6.n }), 'quem');
  r('o administrador promove a administrador', comArvore(qb, 'papel', { pessoa: pub(caio), papel: 'admin', escopos: ['*'], chaves: [] }), 'quem');
  r('o administrador rebaixa outro administrador', comArvore(qb, 'papel', { pessoa: pub(davi), papel: 'escritor', escopos: ['*'], chaves: [] }), 'quem');
  r('o administrador muda o próprio papel', comArvore(qb, 'papel', { pessoa: pub(bia), papel: 'escritor', escopos: ['*'], chaves: [] }), 'quem');
  r('o administrador tira outro administrador', comArvore(qb, 'sai', { pessoa: pub(davi), epoca: e6, chaves: [ent(ana, 'abertos', e6), ent(bia, 'abertos', e6)] }), 'quem');
  r('o administrador tira a si mesmo (sai)', comArvore(qb, 'sai', { pessoa: pub(bia), epoca: e6, chaves: [ent(ana, 'abertos', e6)] }), 'quem');
  r('quem não cuida da lista convida', comArvore(qc, 'convite', conv('leitor', ['capa'])), 'quem');
  r('o dono como alvo de papel', comArvore(qb, 'papel', { pessoa: pub(ana), papel: 'leitor', escopos: ['capa'], chaves: [] }), 'regra');
  r('o administrador com escopo estreito', comArvore(qa, 'convite', conv('admin', ['capa'])), 'regra');
  r('o administrador com * e mais um escopo', comArvore(qa, 'convite', conv('admin', ['*', CAP])), 'regra');
  r('convite de editor na árvore 2', comArvore(qa, 'convite', conv('editor', ['*'])), 'regra');
  r('época sorteada sem a chave do dono', comArvore(qb, 'epoca', { epoca: e6, chaves: [ent(bia, 'abertos', e6), ent(davi, 'abertos', e6)] }), 'regra');
  r('capítulo fechado pelo administrador sem a chave do dono', comArvore(qb, 'escopo', { escopo: CAP, fechado: true, epoca: e6, chaves: [ent(bia, CAP, e6)] }), 'regra');
  r('o dono recebe chave na época que ele abre', comArvore(qa, 'epoca', { epoca: e6, chaves: [ent(ana, 'abertos', e6)] }), 'regra');
  r('capítulo fechado entregue a quem só tem caps', comArvore(qa, 'escopo', { escopo: CAP, fechado: true, epoca: e6, chaves: [ent(caio, CAP, e6)] }), 'regra');
  r('a chave de caps numa época de capítulo', comArvore(qb, 'papel', { pessoa: pub(caio), papel: 'comentador', escopos: ['capa', 'caps'], chaves: [ent(caio, 'caps', e5)] }), 'regra');
  r('a chave abertos a quem só tem caps', comArvore(qa, 'epoca', { epoca: e6, chaves: [ent(caio, 'abertos', e6)] }), 'regra');
  r('papel com a chave de uma época que ainda não existe', comArvore(qb, 'papel', { pessoa: pub(caio), papel: 'comentador', escopos: ['capa', 'caps'], chaves: [ent(caio, 'capa', e6)] }), 'regra');
  r('papel com a chave abertos numa época só de capítulo', comArvore(qb, 'papel', { pessoa: pub(davi), papel: 'admin', escopos: ['*'], chaves: [ent(davi, 'abertos', e5)] }), 'regra');
  r(
    'aceite com a chave de uma época que ainda não existe',
    comArvore(qe, 'aceita', { pessoa: pub(erik), papel: 'admin', escopos: ['*'], alvo: c6.n, segredo: paraBase64url(segredos[5]!), chaves: [ent(erik, 'abertos', e6)] }),
    'regra',
  );
  r('época sorteada sem a chave de quem assina', comArvore(qb, 'epoca', { epoca: e6, chaves: [ent(ana, 'abertos', e6), ent(davi, 'abertos', e6)] }), 'regra');
  r('capítulo fechado pelo administrador sem a chave de quem assina', comArvore(qb, 'escopo', { escopo: CAP, fechado: true, epoca: e6, chaves: [ent(ana, CAP, e6)] }), 'regra');
  r('entrada sem o campo arvore depois dele', montarEntradaV2(qa, espaco, fim, 'cancela', { alvo: c6.n }, T2), 'regra');
  r('o campo arvore 2 numa ação que não abre época', { ...comArvore(qa, 'cancela', { alvo: c6.n }), arvore: 2 }, 'formato');
  r('o campo arvore 1', { ...comArvore(qa, 'epoca', { epoca: e6 }), arvore: 1 }, 'formato');
  r('o campo arvore null numa ação que abre época', { ...comArvore(qa, 'epoca', { epoca: e6 }), arvore: null }, 'formato');
  r('o administrador sem o campo arvore', montarEntradaV2(qa, espaco, fim, 'convite', conv('admin', ['*']), T2), 'formato');
  r('o escopo caps sem o campo arvore', montarEntradaV2(qa, espaco, fim, 'convite', conv('leitor', ['caps']), T2), 'formato');
  r('a chave caps sem o campo arvore', montarEntradaV2(qa, espaco, fim, 'epoca', { epoca: e6, chaves: [ent(caio, 'caps', e6)] }, T2), 'formato');
  const rm = (nome: string, ateN: number | null, entrada: unknown, erro: string) => recusadas.push({ nome, lista: 'migracao', ate: ateN, entrada, erro });
  const naMig = (n: number) => ({ n, id: idDaEntrada(mig[n - 1] as EntradaDeMembros) });
  rm('caps com a época global da árvore 1', antesDaArvore2, montarEntradaComArvore(qa, espaco, naMig(antesDaArvore2), 'convite', conv('leitor', ['caps']), T2), 'regra');
  rm('sem o campo arvore depois da migração', antesDaArvore2, montarEntradaV2(qa, espaco, naMig(antesDaArvore2), 'epoca', { epoca: e2 }, T2), 'regra');
  rm(
    'a chave caps numa época da árvore 1',
    null,
    montarEntradaComArvore(qc, espaco, ult(mig), 'aceita', { pessoa: pub(caio), papel: 'leitor', escopos: ['caps'], alvo: m2.n, segredo: paraBase64url(segredos[7]!), chaves: [ent(caio, 'caps', e1)] }, T2),
    'regra',
  );
  rm('o editor antigo muda de escopos', null, montarEntradaComArvore(qa, espaco, ult(mig), 'papel', { pessoa: pub(bia), papel: 'editor', escopos: ['capa'], chaves: [] }, T2), 'regra');
  const rc = (nome: string, q: typeof qa, p: Identidade, cv: EntradaDeMembrosV2, i: number, chaves: NonNullable<Campos>['chaves']) =>
    recusadas.push({
      nome,
      lista: 'convites',
      ate: null,
      entrada: montarEntradaComArvore(q, espaco, ult(cai), 'aceita', { pessoa: pub(p), papel: cv.papel as Papel, escopos: cv.escopos!, alvo: cv.n, segredo: paraBase64url(segredos[i]!), chaves: chaves! }, T2),
      erro: 'regra',
    });
  rc('o administrador tirado volta pelo convite que ele fez', qb, bia, daBia, 1, [ent(bia, 'abertos', e2)]);
  rc('alguém entra pelo convite do administrador rebaixado', qb, bia, doDavi, 4, [ent(bia, 'capa', e2)]);
  rc('o administrador que saiu volta pelo convite que ele fez', qe, erik, doErik, 6, [ent(erik, 'abertos', e2)]);
  recusadas.push({ nome: 'cancelar o convite que já caiu', lista: 'convites', ate: null, entrada: montarEntradaComArvore(qa, espaco, ult(cai), 'cancela', { alvo: daBia.n }, T2), erro: 'regra' });
  rm('um editor novo na árvore 2', null, montarEntradaComArvore(qa, espaco, ult(mig), 'convite', conv('editor', ['*']), T2), 'regra');

  const kAb = chaveAbertos(g1Ana.segredo, espaco, e1);
  const kCaps = derivarDoEscopoAberto(kAb, 'caps', 2);
  const kCap = derivarDeCaps(kCaps, CAP);
  return {
    versao: 2,
    nota: 'As caixas das entregas são bytes fixos: a lista não abre caixa (README de membros §6.7).',
    pessoas: Object.fromEntries(
      (
        [
          ['ana', ana, 0x12],
          ['bia', bia, 0x23],
          ['caio', caio, 0x34],
          ['davi', davi, 0x45],
          ['erik', erik, 0x56],
        ] as const
      ).map(([nome, p, b]) => [nome, { semente: bytesToHex(semente(16, b)), endereco: p.endereco }]),
    ),
    espaco,
    sal,
    registro: reg,
    ids: reg.map(idDaEntrada),
    estado: {
      dono: ana.endereco,
      membros: {
        [bia.endereco]: { papel: 'admin', escopos: ['*'] },
        [caio.endereco]: { papel: 'comentador', escopos: ['capa', 'caps'] },
        [davi.endereco]: { papel: 'admin', escopos: ['*'] },
      },
      saidas: { [erik.endereco]: { papel: 'leitor', epoca: e3 } },
      fechados: [] as string[],
      epocas: [e1, e2, e3, e4, e5],
      epocasGlobais: [e1, e3, e4],
      epocasSorteadas: [e2, e3, e5],
      epocasArvore2: [e1, e2, e3, e4, e5],
      atual: e5,
    },
    // o papel de cada pessoa em cada documento, com a lista inteira (`papelNoDoc`); `epoca` = a do envelope
    papeisNosDocs: [
      { pessoa: ana.endereco, doc: DOC_HIST, epoca: null, papel: 'dono' },
      { pessoa: bia.endereco, doc: DOC_HIST, epoca: null, papel: 'admin' },
      { pessoa: bia.endereco, doc: DOC_CENA, epoca: null, papel: 'admin' },
      { pessoa: davi.endereco, doc: DOC_PLAN, epoca: null, papel: 'admin' },
      { pessoa: caio.endereco, doc: DOC_HIST, epoca: null, papel: 'leitor' },
      { pessoa: caio.endereco, doc: `c.${DOC_HIST}`, epoca: null, papel: 'comentador' },
      { pessoa: caio.endereco, doc: DOC_CENA, epoca: null, papel: 'leitor' },
      { pessoa: caio.endereco, doc: DOC_COM, epoca: null, papel: 'comentador' },
      { pessoa: caio.endereco, doc: DOC_COM, epoca: e4, papel: null },
      { pessoa: caio.endereco, doc: DOC_PLAN, epoca: null, papel: null },
      { pessoa: erik.endereco, doc: DOC_HIST, epoca: e1, papel: 'leitor' },
      { pessoa: erik.endereco, doc: DOC_HIST, epoca: e3, papel: null },
    ] as Array<{ pessoa: string; doc: string; epoca: number | null; papel: Papel | null }>,
    migracao: {
      registro: mig,
      ids: mig.map(idDaEntrada),
      estado: {
        membros: { [bia.endereco]: { papel: 'editor', escopos: ['*'] } },
        epocasGlobais: [e1, e2],
        epocasArvore2: [e2],
      },
      // o editor antigo vale como escritor, e no `historia` só lê
      papeisNosDocs: [
        { pessoa: bia.endereco, doc: DOC_HIST, epoca: null, papel: 'leitor' },
        { pessoa: bia.endereco, doc: `c.${DOC_HIST}`, epoca: null, papel: 'escritor' },
        { pessoa: bia.endereco, doc: DOC_CENA, epoca: null, papel: 'escritor' },
        { pessoa: bia.endereco, doc: DOC_PLAN, epoca: null, papel: 'escritor' },
      ] as Array<{ pessoa: string; doc: string; epoca: number | null; papel: Papel | null }>,
    },
    // B7-3: `convites` diz como cada convite ficou no fim (o `n` da entrada): `usado`, `caiu` ou `aberto`
    convites: {
      registro: cai,
      ids: cai.map(idDaEntrada),
      estado: {
        membros: { [caio.endereco]: { papel: 'leitor', escopos: ['capa'] }, [davi.endereco]: { papel: 'escritor', escopos: ['*'] } },
        convites: Object.fromEntries(
          cai.filter((e) => e.acao === 'convite').map((e) => [String(e.n), [daBia.n, doDavi.n, doErik.n].includes(e.n) ? 'caiu' : e.n === abertoDaAna.n ? 'aberto' : 'usado']),
        ),
      },
    },
    recusadas,
    // a árvore 2: K_caps de K_abertos, o capítulo aberto de K_caps (na árvore 1, o capítulo saía direto de K_abertos)
    chavesArvore2: {
      geracao1: bytesToHex(g1Ana.segredo),
      epoca: e1,
      tag: TAG,
      kAbertos: bytesToHex(kAb),
      kCaps: bytesToHex(kCaps),
      kCapa: bytesToHex(derivarDoEscopoAberto(kAb, 'capa', 2)),
      kPlan: bytesToHex(derivarDoEscopoAberto(kAb, 'plan', 2)),
      kCap: bytesToHex(kCap),
      kCapArvore1: bytesToHex(derivarDoEscopoAberto(kAb, CAP, 1)),
      kCapFechado: bytesToHex(chaveDeEscopoDoDono(g1Ana.segredo, espaco, CAP, e1, true, 2).chave),
      docs: [
        { doc: DOC_CENA, chave: bytesToHex(chaveDoDocNoEscopo(kCap, DOC_CENA, e1).chave) },
        { doc: DOC_COM, chave: bytesToHex(chaveDoDocNoEscopo(kCap, DOC_COM, e1).chave) },
      ],
    },
    linkV2: {
      texto: escreverLinkV2({ espaco, n: c2.n, segredo: segredos[1]!, doc: DOC_HIST, chaves: [{ espaco, escopo: 'caps', epoca: e1, chave: kCaps }] }),
      chaves: [{ escopo: 'caps', epoca: e1, chave: paraBase64url(kCaps) }],
    },
  };
}

type CasosV2Admin = ReturnType<typeof gerarV2Admin>;

describe('B7: o administrador e a árvore 2, os casos congelados (docs/protocolo/membros/casos-v2-admin.json)', () => {
  it('o arquivo existe (ou é gerado com EKFRASE_GERAR_CASOS=1) e o mesmo código dá os mesmos bytes', () => {
    const novo = gerarV2Admin();
    if (process.env['EKFRASE_GERAR_CASOS'] === '1' || !existsSync(ARQUIVO_V2_ADMIN)) writeFileSync(ARQUIVO_V2_ADMIN, `${JSON.stringify(novo, null, 2)}\n`);
    const c = JSON.parse(readFileSync(ARQUIVO_V2_ADMIN, 'utf8')) as CasosV2Admin;
    const txt = (x: unknown) => new TextDecoder().decode(bytesCanonicos(x as never));
    expect(txt(c.registro)).toBe(txt(novo.registro));
    expect(txt(c.migracao.registro)).toBe(txt(novo.migracao.registro));
    expect(txt(c.recusadas)).toBe(txt(novo.recusadas));
  });

  const k3 = (): CasosV2Admin => JSON.parse(readFileSync(ARQUIVO_V2_ADMIN, 'utf8')) as CasosV2Admin;
  const ler = (espaco: string, registro: readonly unknown[]): EstadoDosMembros => {
    const r = lerRegistro(espaco, registro);
    if (!r.ok || !r.estado) throw new Error(`lista recusada: ${r.ok ? 'vazia' : `${r.erro} na ${r.n}`}`);
    return r.estado;
  };

  it('a lista confere e dá o estado do arquivo: papéis, épocas sorteadas e árvore', () => {
    const k = k3();
    expect(k.registro.map((e) => idDaEntrada(e as EntradaDeMembros))).toEqual(k.ids);
    const s = ler(k.espaco, k.registro);
    expect(s.comArvore).toBe(true);
    expect(s.dono.endereco).toBe(k.estado.dono);
    expect(Object.fromEntries([...s.membros].map(([e, m]) => [e, { papel: m.papel, escopos: m.escopos }]))).toEqual(k.estado.membros);
    expect(Object.fromEntries([...s.saidas].map(([e, x]) => [e, { papel: x.papel, epoca: x.epoca }]))).toEqual(k.estado.saidas);
    expect([...s.fechados]).toEqual(k.estado.fechados);
    expect(s.epocas).toEqual(k.estado.epocas);
    expect(s.epocasGlobais).toEqual(k.estado.epocasGlobais);
    expect([...s.epocasSorteadas].sort((a, b) => a - b)).toEqual(k.estado.epocasSorteadas);
    expect([...s.epocasArvore2].sort((a, b) => a - b)).toEqual(k.estado.epocasArvore2);
    expect(s.atual).toBe(k.estado.atual);
    for (const x of k.papeisNosDocs) expect([x.pessoa, x.doc, x.epoca, papelNoDoc(s, x.pessoa, x.doc, x.epoca ?? undefined)]).toEqual([x.pessoa, x.doc, x.epoca, x.papel]);

    const m = ler(k.espaco, k.migracao.registro);
    expect(k.migracao.registro.map((e) => idDaEntrada(e as EntradaDeMembros))).toEqual(k.migracao.ids);
    expect(Object.fromEntries([...m.membros].map(([e, x]) => [e, { papel: x.papel, escopos: x.escopos }]))).toEqual(k.migracao.estado.membros);
    expect(m.epocasGlobais).toEqual(k.migracao.estado.epocasGlobais);
    expect([...m.epocasArvore2]).toEqual(k.migracao.estado.epocasArvore2);
    expect(m.epocasGlobais.map((e) => arvoreDaEpoca(m, e))).toEqual([1, 2]);
    for (const x of k.migracao.papeisNosDocs) expect([x.pessoa, x.doc, papelNoDoc(m, x.pessoa, x.doc, x.epoca ?? undefined)]).toEqual([x.pessoa, x.doc, x.papel]);

    const c = ler(k.espaco, k.convites.registro);
    expect(k.convites.registro.map((e) => idDaEntrada(e as EntradaDeMembros))).toEqual(k.convites.ids);
    expect(Object.fromEntries([...c.membros].map(([e, x]) => [e, { papel: x.papel, escopos: x.escopos }]))).toEqual(k.convites.estado.membros);
    expect(Object.fromEntries([...c.convites.values()].map((x) => [String(x.n), x.usado ? 'usado' : x.cancelado ? 'caiu' : 'aberto']))).toEqual(k.convites.estado.convites);
  });

  it('cada entrada recusada dá o erro do arquivo', () => {
    const k = k3();
    expect(k.recusadas.length).toBeGreaterThan(20);
    // cada lista (e cada tamanho dela) é lida uma vez só: conferir as assinaturas de novo a cada recusada passava do tempo no CI
    const lidas = new Map<string, ReturnType<typeof ler>>();
    for (const x of k.recusadas) {
      const chave = `${x.lista}:${x.ate}`;
      let s = lidas.get(chave);
      if (!s) {
        const registro = x.lista === 'principal' ? k.registro : k[x.lista].registro;
        s = ler(k.espaco, x.ate === null ? registro : registro.slice(0, x.ate));
        lidas.set(chave, s);
      }
      expect([x.nome, cabeNoRegistro(s, k.espaco, x.entrada)]).toEqual([x.nome, { ok: false, erro: x.erro }]);
    }
  });

  it('as chaves da árvore 2 e o link com caps', () => {
    const k = k3();
    const c = k.chavesArvore2;
    const g1 = hexToBytes(c.geracao1);
    const ab = chaveAbertos(g1, k.espaco, c.epoca);
    const cap = `cap:${c.tag}`;
    expect(bytesToHex(ab)).toBe(c.kAbertos);
    expect(bytesToHex(derivarDoEscopoAberto(ab, 'caps', 2))).toBe(c.kCaps);
    expect(bytesToHex(derivarDoEscopoAberto(ab, 'capa', 2))).toBe(c.kCapa);
    expect(bytesToHex(derivarDoEscopoAberto(ab, 'plan', 2))).toBe(c.kPlan);
    expect(bytesToHex(derivarDeCaps(hexToBytes(c.kCaps), cap))).toBe(c.kCap);
    expect(bytesToHex(derivarDoEscopoAberto(ab, cap, 2))).toBe(c.kCap);
    expect(bytesToHex(derivarDoEscopoAberto(ab, cap, 1))).toBe(c.kCapArvore1);
    expect(c.kCap).not.toBe(c.kCapArvore1);
    expect(bytesToHex(chaveDeEscopoDoDono(g1, k.espaco, cap, c.epoca, true, 2).chave)).toBe(c.kCapFechado);
    for (const d of c.docs) expect(bytesToHex(chaveDoDocNoEscopo(hexToBytes(c.kCap), d.doc, c.epoca).chave)).toBe(d.chave);
    const l = lerLinkV2(k.linkV2.texto);
    expect(l?.chaves.map((x) => ({ escopo: x.escopo, epoca: x.epoca, chave: paraBase64url(x.chave) }))).toEqual(k.linkV2.chaves);
  });
});

/**
 * B7-2 (ponte 0.24.0): a ponte confere as mesmas listas. O `Membros::ler` e o `Membros::aplicar` do PHP leem os três
 * arquivos congelados (a `v: 1` do Maker, a `v: 2` da X9-1 e a da B7) e dão o mesmo estado, e cada entrada recusada dá o
 * mesmo erro que o `cabeNoRegistro` do packages/sincronia. Pulado sem PHP com sodium (o Ubuntu do CI do público confere).
 */
describe('B7-2: a ponte (PHP) confere as listas congeladas como o packages/sincronia', () => {
  const php = existsSync('C:/xampp/php/php.exe') ? 'C:/xampp/php/php.exe' : 'php';
  // o Membros.php confere as assinaturas pelo sodium; o PHP que vem no Windows do GitHub não o tem ligado
  const temSodium = (() => {
    const r = spawnSync(php, ['-r', "exit(extension_loaded('sodium') ? 0 : 1);"], { encoding: 'utf8' });
    return !r.error && r.status === 0;
  })();
  const src = (f: string) => fileURLToPath(new URL(`../ponte/src/${f}`, import.meta.url)).replace(/\\/g, '/');
  const codigo = `
    foreach (['Nucleo.php', 'Chaves.php', 'Ciclo.php', 'Marco.php', 'Sincronia.php', 'Membros.php'] as $f) { require '${src('')}' . $f; }
    use Ekfrase\\Ponte\\Membros;
    $in = json_decode(stream_get_contents(STDIN), true);
    $lerLista = function (string $espaco, array $registro) {
      $s = null;
      foreach ($registro as $i => $x) {
        $l = Membros::ler($x);
        $s = is_string($l) ? $l : Membros::aplicar($s, $l, $espaco);
        if (is_string($s)) { return ['erro' => $s, 'n' => $i + 1]; }
      }
      return $s;
    };
    $resumo = function ($s) {
      if (!is_array($s) || isset($s['erro'])) { return $s; }
      $sorteadas = $s['sorteadas']; sort($sorteadas);
      $arvore2 = $s['arvore2']; sort($arvore2);
      return ['dono' => $s['dono'], 'membros' => (object) $s['membros'], 'saidas' => (object) $s['saidas'], 'fechados' => $s['fechados'],
        'epocas' => $s['epocas'], 'globais' => $s['globais'], 'sorteadas' => $sorteadas, 'arvore2' => $arvore2,
        'convites' => (object) array_map(static fn (array $c): string => $c['usado'] !== null ? 'usado' : ($c['cancelado'] ? 'caiu' : 'aberto'), $s['convites'])];
    };
    $saida = [];
    foreach ($in as $caso) {
      $estados = [];
      $r = ['estados' => [], 'recusadas' => []];
      foreach ($caso['listas'] as $nome => $registro) { $estados[$nome] = $lerLista($caso['espaco'], $registro); $r['estados'][$nome] = $resumo($estados[$nome]); }
      foreach ($caso['recusadas'] as $x) {
        $s = $x['ate'] === null ? $estados[$x['lista']] : $lerLista($caso['espaco'], array_slice($caso['listas'][$x['lista']], 0, $x['ate']));
        if ($x['inicial']) { $s = null; }
        $l = Membros::ler($x['entrada']);
        $a = is_string($l) ? $l : Membros::aplicar($s, $l, $caso['espaco']);
        $r['recusadas'][] = is_string($a) ? $a : 'aceita';
      }
      $saida[] = $r;
    }
    echo json_encode($saida);`;

  type Recusada = { nome: string; entrada: unknown; erro: string; lista?: string; ate?: number | null };
  const casos = () => {
    const k1 = JSON.parse(readFileSync(ARQUIVO, 'utf8')) as Casos;
    const k2 = JSON.parse(readFileSync(ARQUIVO_V2, 'utf8')) as CasosV2;
    const k3 = JSON.parse(readFileSync(ARQUIVO_V2_ADMIN, 'utf8')) as CasosV2Admin;
    const rec = (xs: readonly Recusada[]) =>
      xs.map((x) => ({ lista: x.lista ?? 'principal', ate: x.ate ?? null, inicial: x.erro === 'regra_inicial', entrada: x.entrada }));
    return {
      k1,
      k2,
      k3,
      entrada: [
        { espaco: k1.espaco, listas: { principal: k1.registro }, recusadas: rec(k1.recusadas as Recusada[]) },
        { espaco: k2.espaco, listas: { principal: k2.registro }, recusadas: rec(k2.recusadas as Recusada[]) },
        { espaco: k3.espaco, listas: { principal: k3.registro, migracao: k3.migracao.registro, convites: k3.convites.registro }, recusadas: rec(k3.recusadas as Recusada[]) },
      ],
    };
  };

  it.skipIf(!temSodium)('o mesmo estado e os mesmos erros nas três listas', () => {
    const { k1, k2, k3, entrada } = casos();
    const r = spawnSync(php, ['-r', codigo], { input: JSON.stringify(entrada), encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
    if (r.error) return; // sem PHP neste computador: o CI do público confere
    expect(r.stderr).toBe('');
    type Resumo = { dono: string; membros: Record<string, { papel: string; escopos: string[] | null }>; saidas: Record<string, string>; fechados: string[]; epocas: number[]; globais: number[]; sorteadas: number[]; arvore2: number[]; convites: Record<string, string> };
    const [s1, s2, s3] = JSON.parse(r.stdout) as Array<{ estados: Record<string, Resumo>; recusadas: string[] }>;
    if (!s1 || !s2 || !s3) throw new Error(r.stdout);
    const papeis = (o: Record<string, { papel: string }>) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, v.papel]));
    // a v: 1 (o Maker): a mesma de antes
    const e1 = s1.estados['principal'] as Resumo;
    expect(e1.dono).toBe(k1.estado.dono);
    expect(papeis(e1.membros)).toEqual(k1.estado.membros);
    expect(e1.saidas).toEqual(papeis(k1.estado.saidas as Record<string, { papel: string }>));
    expect(e1.epocas).toEqual(k1.estado.epocas);
    // a v: 2 da X9-1
    const e2 = s2.estados['principal'] as Resumo;
    expect(e2.membros).toEqual(k2.estado.membros);
    expect(e2.saidas).toEqual(papeis(k2.estado.saidas as Record<string, { papel: string }>));
    expect(e2.fechados).toEqual(k2.estado.fechados);
    expect(e2.epocas).toEqual(k2.estado.epocas);
    // a da B7: o administrador, as épocas sorteadas e a árvore 2
    const e3 = s3.estados['principal'] as Resumo;
    expect(e3.dono).toBe(k3.estado.dono);
    expect(e3.membros).toEqual(k3.estado.membros);
    expect(e3.saidas).toEqual(papeis(k3.estado.saidas as Record<string, { papel: string }>));
    expect(e3.fechados).toEqual(k3.estado.fechados);
    expect(e3.epocas).toEqual(k3.estado.epocas);
    expect(e3.globais).toEqual(k3.estado.epocasGlobais);
    expect(e3.sorteadas).toEqual(k3.estado.epocasSorteadas);
    expect(e3.arvore2).toEqual(k3.estado.epocasArvore2);
    const m3 = s3.estados['migracao'] as Resumo;
    expect(m3.membros).toEqual(k3.migracao.estado.membros);
    expect(m3.globais).toEqual(k3.migracao.estado.epocasGlobais);
    expect(m3.arvore2).toEqual(k3.migracao.estado.epocasArvore2);
    const c3 = s3.estados['convites'] as Resumo;
    expect(c3.membros).toEqual(k3.convites.estado.membros);
    expect(c3.convites).toEqual(k3.convites.estado.convites);
    // cada recusada, o mesmo erro
    const esperado = (xs: readonly Recusada[]) => xs.map((x) => [x.nome, x.erro === 'regra_inicial' ? 'regra' : x.erro]);
    expect(k1.recusadas.map((x, i) => [x.nome, s1.recusadas[i]])).toEqual(esperado(k1.recusadas as Recusada[]));
    expect(k2.recusadas.map((x, i) => [x.nome, s2.recusadas[i]])).toEqual(esperado(k2.recusadas as Recusada[]));
    expect(k3.recusadas.map((x, i) => [x.nome, s3.recusadas[i]])).toEqual(esperado(k3.recusadas as Recusada[]));
  });
});

describe('a releitura do servidor (relerRegistroGuardado, X13-4)', () => {
  const listas = ['casos.json', 'casos-v2.json', 'casos-v2-admin.json'].map((nome) => JSON.parse(readFileSync(new URL(`../docs/protocolo/membros/${nome}`, import.meta.url), 'utf8')) as { espaco: string; registro: unknown[] });

  it('dá o mesmo estado que a leitura inteira', () => {
    for (const l of listas) {
      const inteira = lerRegistro(l.espaco, l.registro);
      expect(inteira.ok).toBe(true);
      expect(relerRegistroGuardado(l.espaco, l.registro)).toEqual(inteira);
    }
  });

  it('só pula as assinaturas: a mexida passa nela e em mais ninguém; a forma, a ordem e as regras valem nas duas', () => {
    const { espaco, registro } = listas[0]!;
    const primeira = registro[0] as Record<string, unknown>;
    const outraAssinatura = [{ ...primeira, assinatura: (registro[1] as Record<string, unknown>)['assinatura'] }];
    expect(lerRegistro(espaco, outraAssinatura)).toMatchObject({ ok: false, erro: 'assinatura' });
    expect(relerRegistroGuardado(espaco, outraAssinatura).ok).toBe(true);
    expect(relerRegistroGuardado(espaco, [{ ...primeira, sobra: 1 }])).toMatchObject({ ok: false, erro: 'formato' });
    expect(relerRegistroGuardado(espaco, [registro[0], registro[2]])).toMatchObject({ ok: false, erro: 'ordem' });
  });
});
