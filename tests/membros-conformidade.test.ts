// SPDX-License-Identifier: MPL-2.0

/**
 * Os CASOS CONGELADOS da lista de membros (`docs/protocolo/membros/casos.json`, `npm run conformidade`): uma lista inteira
 * (dono, convite, aceita, papel, sai, epoca, cancela) feita com sementes fixas, o estado que sai dela, as entradas
 * recusadas com o erro de cada uma, o link do convite e as épocas do dono (identidade §14.1). Quem fizer uma
 * implementação em outra linguagem confere com o mesmo arquivo.
 *
 * Com `EKFRASE_GERAR_CASOS=1`, o arquivo é escrito de novo (só quando o formato mudar de propósito: é contrato).
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  apresentarAparelho,
  bytesCanonicos,
  chaveDeCaixa,
  chaveDoDono,
  chaveDeDocumento,
  epocaSeguinte,
  identidadeDaSemente,
  paraBase64url,
  publicasParaJson,
  type Identidade,
} from '../packages/identidade/src/index.ts';
import { cabeNoRegistro, codigoDoSegredo, escreverLink, idDaEntrada, lerLink, lerRegistro, montarEntrada, nomeDoEspacoDe, type EntradaDeMembros } from '../packages/sincronia/src/index.ts';
import { bytesToHex, hexToBytes } from '@noble/hashes/utils.js';

const ARQUIVO = new URL('../docs/protocolo/membros/casos.json', import.meta.url);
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
