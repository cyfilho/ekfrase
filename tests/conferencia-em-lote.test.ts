// SPDX-License-Identifier: MPL-2.0

/**
 * A CONFERÊNCIA EM LOTE (X13-7): o WebCrypto do aparelho confere as assinaturas de uma leva de envelopes, e só o que ele aceita com
 * certeza deixa de passar pelo JavaScript. O que se prova aqui: ele nunca aceita o que o `conferirAssinatura` recusaria, sem ele nada
 * muda, e o documento recusa o mesmo que recusava.
 */
import { ed25519 } from '@noble/curves/ed25519.js';
import { sha512 } from '@noble/hashes/sha2.js';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  apresentarAparelho,
  assinar,
  Chaveiro,
  conferirAssinatura,
  identidadeDaSemente,
  novaChaveDeDocumento,
  novaPessoa,
  novoAparelho,
  valemComCerteza,
  type ParaConferir,
} from '../packages/identidade/src/index.ts';
import { ArmazemMemoria, Documento, PorteiroSimples } from '../packages/sincronia/src/index.ts';

const eu = identidadeDaSemente(new Uint8Array(32).fill(7));
const CONTEXTO = 'envelope-doc';
const msg = new TextEncoder().encode('uma mudança');
const item = (assinatura: Uint8Array, mensagem = msg, contexto = CONTEXTO, publica = eu.publicas.assinar): ParaConferir => ({ publicaDeAssinar: publica, contexto, mensagem, assinatura });
const pelaRegra = (x: ParaConferir) => conferirAssinatura(x.publicaDeAssinar, x.contexto, x.mensagem, x.assinatura);

const L = ed25519.Point.Fn.ORDER;
const numero = (b: Uint8Array) => b.reduceRight((n, x) => (n << 8n) | BigInt(x), 0n);
const bytes32 = (n: bigint) => new Uint8Array(32).map((_, i) => Number((n >> BigInt(8 * i)) & 0xffn));
const comPrefixo = (m: Uint8Array) => new Uint8Array([...new TextEncoder().encode(`ekfrase/${CONTEXTO}`), 0, ...m]);

/** Uma assinatura feita à mão, com o `R` que se quiser: `S = r + k·a`. */
function comR(R: Uint8Array, r: bigint): Uint8Array {
  const a = ed25519.utils.getExtendedPublicKey(eu.segredos.assinar).scalar;
  const k = numero(sha512(new Uint8Array([...R, ...eu.publicas.assinar, ...comPrefixo(msg)]))) % L;
  return new Uint8Array([...R, ...bytes32((r + k * a) % L)]);
}

afterEach(() => void vi.unstubAllGlobals());

describe('valemComCerteza', () => {
  it('aceita as certas, e do que não vale diz só que não sabe', async () => {
    const boa = assinar(eu, CONTEXTO, msg);
    const mexida = boa.slice();
    mexida[3]! ^= 1;
    const outro = novoAparelho().identidade;
    const itens = [item(boa), item(mexida), item(boa, new Uint8Array([1])), item(boa, msg, 'membros-espaco'), item(boa, msg, CONTEXTO, outro.publicas.assinar), item(boa.subarray(1)), item(boa, msg, CONTEXTO, new Uint8Array(3)), item(assinar(outro, CONTEXTO, msg), msg, CONTEXTO, outro.publicas.assinar)];
    expect(await valemComCerteza(itens)).toEqual([true, false, false, false, false, false, false, true]);
    expect(itens.map(pelaRegra)).toEqual([true, false, false, false, false, false, false, true]);
    expect(await valemComCerteza([])).toEqual([]);
  });

  it('nas assinaturas de propósito tortas, nunca aceita o que a regra recusa', async () => {
    const boa = assinar(eu, CONTEXTO, msg);
    const maior = new Uint8Array([...boa.subarray(0, 32), ...bytes32(numero(boa.subarray(32)) + L)]); // o S somado de L
    const r = 12345n;
    const R = ed25519.Point.BASE.multiply(r);
    // os oito pontos de ordem pequena: sozinhos (r = 0) e somados ao R certo
    const pequenos: Uint8Array[] = [];
    const T = ed25519.Point.fromHex('c7176a703d4dd84fba3c0b760d10670f2a2053fa2c39ccc64ec7fd7792ac037a');
    let p = ed25519.Point.ZERO;
    for (let i = 0; i < 8; i++) {
      pequenos.push(comR(p.toBytes(), 0n), comR(R.add(p).toBytes(), r));
      p = p.add(T);
    }
    // a identidade escrita com o y passando de p
    const torta = bytes32(2n ** 255n - 19n + 1n);
    const itens = [maior, ...pequenos, comR(torta, 0n)].map((x) => item(x));
    const valem = await valemComCerteza(itens);
    for (const [i, x] of itens.entries()) if (valem[i]) expect(pelaRegra(x), `a ${i}`).toBe(true);
    expect(valem[2]).toBe(true); // o R certo, sem nada somado: a conta deste teste está certa
    expect(valem[0]).toBe(false);
  });

  it('sem o WebCrypto, ou sem Ed25519 nele, tudo é "não sei"', async () => {
    const boa = [item(assinar(eu, CONTEXTO, msg)), item(assinar(eu, CONTEXTO, msg))];
    vi.stubGlobal('crypto', { getRandomValues: (x: Uint8Array) => x });
    expect(await valemComCerteza(boa)).toEqual([false, false]);
    const importKey = vi.fn(() => Promise.reject(new DOMException('não tem', 'NotSupportedError')));
    vi.stubGlobal('crypto', { subtle: { importKey } });
    expect(await valemComCerteza(boa)).toEqual([false, false]);
    expect(importKey).toHaveBeenCalledTimes(1);
    vi.stubGlobal('crypto', { subtle: { importKey: () => Promise.resolve({}), verify: () => Promise.reject(new Error('caiu')) } });
    expect(await valemComCerteza(boa)).toEqual([false, false]);
  });
});

describe('o documento que recebe uma leva', () => {
  const ana = novaPessoa().identidade;
  const [pc, cel] = [novoAparelho().identidade, novoAparelho().identidade];
  const id = '019a0000-0000-7000-9000-0000000000aa';
  const chave = novaChaveDeDocumento(id);
  const abrir = (identidade: typeof pc, porteiro = new PorteiroSimples()) => {
    for (const [a, nome] of [[pc, 'PC'], [cel, 'Celular']] as const) porteiro.apresentar(apresentarAparelho(ana, a, nome));
    porteiro.definirPapel(ana.endereco, 'dono');
    const chaveiro = new Chaveiro(id);
    chaveiro.guardar(chave);
    return Documento.abrir({ id, tipo: 'nota', armazem: new ArmazemMemoria(), identidade, chaveiro, porteiro, agrupar: 60_000 });
  };
  async function leva(n: number): Promise<Uint8Array[]> {
    const d = await abrir(pc);
    for (let i = 0; i < n; i++) {
      d.mudar((y) => y.getText('t').insert(y.getText('t').length, `${i} `));
      await d.descarregar();
    }
    const saida = await d.envelopes();
    await d.fechar();
    return saida;
  }

  it('recusa a mesma assinatura estragada e aceita o resto, com o WebCrypto e sem ele', async () => {
    const es = await leva(12);
    const estragado = es[5]!.slice();
    estragado[estragado.length - 1]! ^= 1;
    es[5] = estragado;
    const dois: unknown[] = [];
    for (const sem of [false, true]) {
      if (sem) vi.stubGlobal('crypto', { getRandomValues: globalThis.crypto.getRandomValues.bind(globalThis.crypto) });
      const d = await abrir(cel);
      const rs = await d.receber(es);
      expect(rs[5]).toEqual({ r: 'recusado', motivo: 'assinatura' });
      expect(rs.filter((r) => r.r === 'aceito')).toHaveLength(11);
      dois.push(rs);
      await d.fechar();
    }
    expect(dois[0]).toEqual(dois[1]);
  });

  it('o aparelho revogado enquanto a leva era conferida não entra', async () => {
    const es = await leva(6);
    const porteiro = new PorteiroSimples();
    const d = await abrir(cel, porteiro);
    let revogado = false;
    const de = porteiro.aparelho.bind(porteiro);
    vi.spyOn(porteiro, 'aparelho').mockImplementation((e) => (revogado && e === pc.endereco ? { ok: false, erro: 'revogado' } : de(e)));
    const verify = globalThis.crypto.subtle.verify.bind(globalThis.crypto.subtle) as (...a: unknown[]) => Promise<boolean>;
    const espia = vi.spyOn(globalThis.crypto.subtle, 'verify').mockImplementation(((...a: unknown[]) => {
      revogado = true;
      return verify(...a);
    }) as never);
    const rs = await d.receber(es);
    espia.mockRestore();
    expect(revogado).toBe(true);
    expect(rs.every((r) => r.r === 'recusado' && r.motivo === 'revogado')).toBe(true);
    await d.fechar();
  });

  it('se a pública do aparelho mudou no meio, a conferência de antes não serve', async () => {
    const es = await leva(6);
    const porteiro = new PorteiroSimples();
    const d = await abrir(cel, porteiro);
    const de = porteiro.aparelho.bind(porteiro);
    let vezes = 0;
    vi.spyOn(porteiro, 'aparelho').mockImplementation((e) => {
      const a = de(e);
      return a.ok && e === pc.endereco && vezes++ > 0 ? { ...a, publicas: novoAparelho().identidade.publicas } : a;
    });
    const rs = await d.receber(es);
    expect(rs.every((r) => r.r === 'recusado' && r.motivo === 'assinatura')).toBe(true);
    await d.fechar();
  });
});
