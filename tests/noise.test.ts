// SPDX-License-Identifier: MPL-2.0

/**
 * O Noise do fio ao vivo (`packages/transporte/src/noise.ts`) contra os vetores oficiais (`tests/noise/vetores.json`: o
 * cacophony e o snow, duas implementações que não são nossas) e o que ele tem de recusar.
 */
import { readFileSync } from 'node:fs';
import { x25519 } from '@noble/curves/ed25519.js';
import { bytesToHex, hexToBytes } from '@noble/hashes/utils.js';
import { describe, expect, it } from 'vitest';
import { ApertoDeMao, CifraDoNoise, ErroDoNoise, novoParX25519, type PadraoDoNoise, type ParX25519 } from '../packages/transporte/src/noise.ts';

interface Vetor {
  fonte: string;
  protocol_name: string;
  init_prologue: string;
  init_static: string;
  init_ephemeral: string;
  init_remote_static?: string;
  resp_prologue: string;
  resp_static: string;
  resp_ephemeral: string;
  handshake_hash?: string;
  messages: Array<{ payload: string; ciphertext: string }>;
}
const { vetores } = JSON.parse(readFileSync(new URL('./noise/vetores.json', import.meta.url), 'utf8')) as { vetores: Vetor[] };

const par = (segredo: string): ParX25519 => ({ segredo: hexToBytes(segredo), publica: x25519.getPublicKey(hexToBytes(segredo)) });
const texto = (t: string) => new TextEncoder().encode(t);

/** Os dois lados de um aperto novo, com chaves sorteadas. */
function lados(padrao: PadraoDoNoise, o: { prologoB?: Uint8Array; chaveDeB?: Uint8Array } = {}) {
  const fixaA = novoParX25519();
  const fixaB = novoParX25519();
  const prologo = texto('ekfrase');
  const a = new ApertoDeMao({ padrao, comeca: true, prologo, fixa: fixaA, ...(padrao === 'IK' ? { doOutro: o.chaveDeB ?? fixaB.publica } : {}) });
  const b = new ApertoDeMao({ padrao, comeca: false, prologo: o.prologoB ?? prologo, fixa: fixaB });
  return { a, b, fixaA, fixaB };
}

describe('Noise: os vetores oficiais', () => {
  it('são quatro: XX e IK, de duas fontes', () => {
    expect(vetores.map((v) => `${v.fonte} ${v.protocol_name}`)).toEqual([
      'cacophony Noise_XX_25519_ChaChaPoly_SHA256',
      'cacophony Noise_IK_25519_ChaChaPoly_SHA256',
      'snow Noise_XX_25519_ChaChaPoly_SHA256',
      'snow Noise_IK_25519_ChaChaPoly_SHA256',
    ]);
  });

  it.each(vetores.map((v) => [`${v.fonte} ${v.protocol_name}`, v] as const))('%s: byte a byte, nos dois sentidos', (_nome, v) => {
    const padrao = v.protocol_name.split('_')[1] as PadraoDoNoise;
    const a = new ApertoDeMao({
      padrao,
      comeca: true,
      prologo: hexToBytes(v.init_prologue),
      fixa: par(v.init_static),
      passageira: par(v.init_ephemeral),
      ...(v.init_remote_static ? { doOutro: hexToBytes(v.init_remote_static) } : {}),
    });
    const b = new ApertoDeMao({ padrao, comeca: false, prologo: hexToBytes(v.resp_prologue), fixa: par(v.resp_static), passageira: par(v.resp_ephemeral) });
    let i = 0;
    while (!a.pronto || !b.pronto) {
      const m = v.messages[i++]!;
      const [de, para] = a.minhaVez ? [a, b] : [b, a];
      const cifrado = de.escrever(hexToBytes(m.payload));
      expect(bytesToHex(cifrado)).toBe(m.ciphertext);
      expect(bytesToHex(para.ler(cifrado))).toBe(m.payload);
    }
    expect(i).toBe(padrao === 'XX' ? 3 : 2);
    if (v.handshake_hash) expect(bytesToHex(a.resumo)).toBe(v.handshake_hash);
    expect(bytesToHex(b.resumo)).toBe(bytesToHex(a.resumo));
    expect(bytesToHex(a.doOutro!)).toBe(bytesToHex(par(v.resp_static).publica));
    expect(bytesToHex(b.doOutro!)).toBe(bytesToHex(par(v.init_static).publica));
    const ca = a.separar();
    const cb = b.separar();
    expect(v.messages.length).toBeGreaterThan(i);
    // as mensagens de depois do aperto seguem alternando, a começar de quem não falou por último
    for (; i < v.messages.length; i++) {
      const m = v.messages[i]!;
      const [de, para] = i % 2 === 0 ? [ca, cb] : [cb, ca];
      const cifrado = de.mandar.cifrar(hexToBytes(m.payload));
      expect(bytesToHex(cifrado)).toBe(m.ciphertext);
      expect(bytesToHex(para.receber.decifrar(cifrado))).toBe(m.payload);
    }
  });
});

describe('Noise: o que ele recusa', () => {
  it('um byte mudado em qualquer mensagem do aperto', () => {
    for (const padrao of ['XX', 'IK'] as const) {
      const total = padrao === 'XX' ? 3 : 2;
      for (let qual = 0; qual < total; qual++) {
        const { a, b } = lados(padrao);
        let falhou = false;
        try {
          for (let i = 0; i < total; i++) {
            const [de, para] = i % 2 === 0 ? [a, b] : [b, a];
            const m = de.escrever(texto('oi'));
            if (i === qual) m[m.length - 1]! ^= 1;
            para.ler(m);
          }
        } catch (x) {
          expect(x).toBeInstanceOf(ErroDoNoise);
          falhou = true;
        }
        // a primeira mensagem do XX vai em claro: a troca dela aparece na segunda
        expect([padrao, qual, falhou]).toEqual([padrao, qual, true]);
      }
    }
  });

  it('o prólogo diferente e, no IK, a chave de outro servidor', () => {
    const x = lados('XX', { prologoB: texto('outra coisa') });
    x.b.ler(x.a.escrever());
    expect(() => x.a.ler(x.b.escrever())).toThrow(ErroDoNoise);
    const y = lados('IK', { chaveDeB: novoParX25519().publica });
    expect(() => y.b.ler(y.a.escrever())).toThrow(ErroDoNoise);
  });

  it('a chave que zera o acordo, a mensagem curta, a vez errada e a comprida demais', () => {
    const { a, b } = lados('XX');
    expect(() => b.escrever()).toThrow('fora da vez');
    expect(() => a.ler(new Uint8Array(40))).toThrow('fora da vez');
    expect(() => a.separar()).toThrow('antes da hora');
    expect(() => b.ler(new Uint8Array(31))).toThrow('tamanho');
    const { b: outro } = lados('XX');
    outro.ler(new Uint8Array(32)); // uma pública toda zero
    expect(() => outro.escrever()).toThrow('chave');
    expect(() => lados('XX').a.escrever(new Uint8Array(65535))).toThrow('tamanho');
  });

  it('a mensagem repetida, a fora de ordem e a que falta', () => {
    const { a, b } = lados('IK');
    b.ler(a.escrever());
    a.ler(b.escrever());
    const ca = a.separar();
    const cb = b.separar();
    const [m1, m2, m3] = ['um', 'dois', 'três'].map((t) => ca.mandar.cifrar(texto(t))) as [Uint8Array, Uint8Array, Uint8Array];
    expect(new TextDecoder().decode(cb.receber.decifrar(m1))).toBe('um');
    expect(() => cb.receber.decifrar(m1)).toThrow(ErroDoNoise);
    expect(() => cb.receber.decifrar(m3)).toThrow(ErroDoNoise);
    expect(new TextDecoder().decode(cb.receber.decifrar(m2))).toBe('dois');
    // e o que um lado manda não se lê com a cifra do mesmo lado
    expect(() => ca.receber.decifrar(m3)).toThrow(ErroDoNoise);
  });

  it('a cifra apagada não abre mais nada', () => {
    const chave = novoParX25519().segredo;
    const de = new CifraDoNoise(chave.slice());
    const para = new CifraDoNoise(chave.slice());
    const m = de.cifrar(texto('oi'));
    para.apagar();
    de.apagar();
    expect(() => para.decifrar(m)).toThrow('acabou');
    expect(() => de.cifrar(texto('oi'))).toThrow('acabou');
  });
});
