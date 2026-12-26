// SPDX-License-Identifier: MPL-2.0

/**
 * O NOISE do fio ao vivo (`docs/protocolo/transporte/README.md` §4.1): os padrões XX e IK do Noise Protocol Framework
 * (revisão 34, https://noiseprotocol.org/noise.html), só na suíte `25519_ChaChaPoly_SHA256`, sobre as peças do `@noble`
 * que a identidade já usa. É a máquina de estados da especificação e mais nada; os nomes entre parênteses são os dela.
 *
 * Conferido pelos vetores do cacophony e do snow (`tests/noise/vetores.json`). As bibliotecas prontas em JavaScript
 * ficaram de fora: as que têm XX e IK trazem módulo nativo e só o BLAKE2b, e a do libp2p não faz o IK.
 *
 * Depois de um erro ao ler, o aperto de mão e a cifra não servem mais: quem usa fecha a ligação.
 */
import { chacha20poly1305 } from '@noble/ciphers/chacha.js';
import { x25519 } from '@noble/curves/ed25519.js';
import { expand, extract } from '@noble/hashes/hkdf.js';
import { sha256 } from '@noble/hashes/sha2.js';
import { concatBytes, utf8ToBytes } from '@noble/hashes/utils.js';

export type PadraoDoNoise = 'XX' | 'IK';

/** Um par X25519 (32 bytes cada). */
export interface ParX25519 {
  readonly segredo: Uint8Array;
  readonly publica: Uint8Array;
}

/** O maior tamanho de uma mensagem do Noise, já cifrada. */
export const MENSAGEM_DO_NOISE = 65535;
/** Quanto a cifra acrescenta a um texto. */
export const SOBRA_DO_NOISE = 16;
const CHAVE = 32;

export class ErroDoNoise extends Error {
  constructor(motivo: string) {
    super(`noise: ${motivo}`);
    this.name = 'ErroDoNoise';
  }
}

export function novoParX25519(): ParX25519 {
  const segredo = x25519.utils.randomSecretKey();
  return { segredo, publica: x25519.getPublicKey(segredo) };
}

/** O acordo de chaves; a pública de ordem pequena (o resultado zero) é recusada. */
function dh(par: ParX25519, outra: Uint8Array): Uint8Array {
  try {
    return x25519.getSharedSecret(par.segredo, outra);
  } catch {
    throw new ErroDoNoise('chave');
  }
}

/** A cifra de um sentido (`CipherState`): a chave e o contador, que nunca se repete com a mesma chave. */
export class CifraDoNoise {
  #chave: Uint8Array | null;
  #n = 0;
  #apagada = false;

  constructor(chave: Uint8Array | null) {
    this.#chave = chave;
  }

  get temChave(): boolean {
    return this.#chave !== null;
  }

  /** O contador em 12 bytes: 4 zeros e o número em 64 bits, o byte menor primeiro. */
  #nonce(): Uint8Array {
    if (this.#apagada) throw new ErroDoNoise('acabou');
    if (this.#n >= Number.MAX_SAFE_INTEGER) throw new ErroDoNoise('contador');
    const b = new Uint8Array(12);
    new DataView(b.buffer).setBigUint64(4, BigInt(this.#n), true);
    return b;
  }

  cifrar(texto: Uint8Array, junto: Uint8Array = new Uint8Array(0)): Uint8Array {
    if (!this.#chave) return texto.slice();
    const b = chacha20poly1305(this.#chave, this.#nonce(), junto).encrypt(texto);
    this.#n++;
    return b;
  }

  decifrar(cifrado: Uint8Array, junto: Uint8Array = new Uint8Array(0)): Uint8Array {
    if (!this.#chave) return cifrado.slice();
    const nonce = this.#nonce();
    let texto: Uint8Array;
    try {
      texto = chacha20poly1305(this.#chave, nonce, junto).decrypt(cifrado);
    } catch {
      throw new ErroDoNoise('cifra');
    }
    this.#n++;
    return texto;
  }

  /** Esquece a chave (a ligação acabou): daqui em diante, nada se cifra nem se abre. */
  apagar(): void {
    this.#chave?.fill(0);
    this.#apagada = true;
  }
}

/** O estado simétrico do aperto de mão (`SymmetricState`): a chave encadeada, o resumo e a cifra. */
class Simetrico {
  #ck: Uint8Array;
  h: Uint8Array;
  #cifra = new CifraDoNoise(null);

  constructor(nome: string) {
    const n = utf8ToBytes(nome);
    // (`InitializeSymmetric`: o nome de até 32 bytes entra com zeros no fim; o maior, resumido)
    if (n.length <= 32) {
      this.h = new Uint8Array(32);
      this.h.set(n);
    } else this.h = sha256(n);
    this.#ck = this.h.slice();
  }

  misturarResumo(b: Uint8Array): void {
    this.h = sha256(concatBytes(this.h, b));
  }

  #hkdf(entrada: Uint8Array): [Uint8Array, Uint8Array] {
    const b = expand(sha256, extract(sha256, entrada, this.#ck), new Uint8Array(0), 64);
    return [b.slice(0, 32), b.slice(32)];
  }

  misturarChave(entrada: Uint8Array): void {
    const [ck, k] = this.#hkdf(entrada);
    this.#ck = ck;
    this.#cifra = new CifraDoNoise(k);
  }

  get temChave(): boolean {
    return this.#cifra.temChave;
  }

  cifrarEResumir(texto: Uint8Array): Uint8Array {
    const c = this.#cifra.cifrar(texto, this.h);
    this.misturarResumo(c);
    return c;
  }

  decifrarEResumir(cifrado: Uint8Array): Uint8Array {
    const t = this.#cifra.decifrar(cifrado, this.h);
    this.misturarResumo(cifrado);
    return t;
  }

  separar(): [CifraDoNoise, CifraDoNoise] {
    const [a, b] = this.#hkdf(new Uint8Array(0));
    return [new CifraDoNoise(a), new CifraDoNoise(b)];
  }
}

type Passo = 'e' | 's' | 'ee' | 'es' | 'se' | 'ss';
/** As mensagens de cada padrão, na ordem; a primeira é de quem começa. */
const MENSAGENS: Readonly<Record<PadraoDoNoise, ReadonlyArray<readonly Passo[]>>> = {
  XX: [['e'], ['e', 'ee', 's', 'es'], ['s', 'se']],
  IK: [
    ['e', 'es', 's', 'ss'],
    ['e', 'ee', 'se'],
  ],
};

export interface OpcoesDoAperto {
  readonly padrao: PadraoDoNoise;
  /** Este lado começa a conversa? */
  readonly comeca: boolean;
  /** O que os dois lados já sabem e tem de ser igual (entra no resumo, sem viajar). */
  readonly prologo: Uint8Array;
  /** A chave fixa deste lado. */
  readonly fixa: ParX25519;
  /** A pública fixa do outro lado, se já se sabe (o IK de quem começa precisa dela). */
  readonly doOutro?: Uint8Array;
  /** Só para os casos congelados: a chave de uma vez só, que fora dos testes é sempre sorteada. */
  readonly passageira?: ParX25519;
}

/** O aperto de mão (`HandshakeState`): `escrever` e `ler` alternam até o `pronto`, e então `separar`. */
export class ApertoDeMao {
  readonly #s: Simetrico;
  readonly #padrao: ReadonlyArray<readonly Passo[]>;
  readonly #comeca: boolean;
  readonly #fixa: ParX25519;
  readonly #passageira: ParX25519;
  #re: Uint8Array | null = null;
  #rs: Uint8Array | null;
  #vez = 0;

  constructor(o: OpcoesDoAperto) {
    if (o.padrao === 'IK' && o.comeca && !o.doOutro) throw new ErroDoNoise('falta a chave do outro lado');
    this.#s = new Simetrico(`Noise_${o.padrao}_25519_ChaChaPoly_SHA256`);
    this.#padrao = MENSAGENS[o.padrao];
    this.#comeca = o.comeca;
    this.#fixa = o.fixa;
    this.#passageira = o.passageira ?? novoParX25519();
    this.#rs = o.padrao === 'IK' && o.comeca ? o.doOutro!.slice() : null;
    this.#s.misturarResumo(o.prologo);
    // (a mensagem de antes do IK, `<- s`: quem começa já conhece a chave de quem responde)
    if (o.padrao === 'IK') this.#s.misturarResumo(o.comeca ? this.#rs! : o.fixa.publica);
  }

  get pronto(): boolean {
    return this.#vez >= this.#padrao.length;
  }

  /** É a vez de este lado escrever? */
  get minhaVez(): boolean {
    return !this.pronto && (this.#vez % 2 === 0) === this.#comeca;
  }

  /** A pública fixa do outro lado, provada pela mensagem que a trouxe; `null` antes dela. */
  get doOutro(): Uint8Array | null {
    return this.#rs;
  }

  /** O resumo do aperto inteiro (`GetHandshakeHash`), igual nos dois lados e diferente em cada ligação. */
  get resumo(): Uint8Array {
    return this.#s.h;
  }

  #acordo(p: Passo): Uint8Array {
    const re = () => this.#re ?? falta();
    const rs = () => this.#rs ?? falta();
    switch (p) {
      case 'ee':
        return dh(this.#passageira, re());
      // a primeira letra é de quem começa, a segunda de quem responde
      case 'es':
        return this.#comeca ? dh(this.#passageira, rs()) : dh(this.#fixa, re());
      case 'se':
        return this.#comeca ? dh(this.#fixa, re()) : dh(this.#passageira, rs());
      default:
        return dh(this.#fixa, rs());
    }
  }

  escrever(carga: Uint8Array = new Uint8Array(0)): Uint8Array {
    if (!this.minhaVez) throw new ErroDoNoise('fora da vez');
    const partes: Uint8Array[] = [];
    for (const p of this.#padrao[this.#vez]!) {
      if (p === 'e') {
        partes.push(this.#passageira.publica);
        this.#s.misturarResumo(this.#passageira.publica);
      } else if (p === 's') partes.push(this.#s.cifrarEResumir(this.#fixa.publica));
      else this.#s.misturarChave(this.#acordo(p));
    }
    partes.push(this.#s.cifrarEResumir(carga));
    const m = concatBytes(...partes);
    if (m.length > MENSAGEM_DO_NOISE) throw new ErroDoNoise('tamanho');
    this.#vez++;
    return m;
  }

  /** Lê a mensagem do outro lado e devolve a carga dela. Qualquer byte errado lança `ErroDoNoise`. */
  ler(mensagem: Uint8Array): Uint8Array {
    if (this.pronto || this.minhaVez) throw new ErroDoNoise('fora da vez');
    if (mensagem.length > MENSAGEM_DO_NOISE) throw new ErroDoNoise('tamanho');
    let i = 0;
    const tirar = (n: number): Uint8Array => {
      if (i + n > mensagem.length) throw new ErroDoNoise('tamanho');
      return mensagem.slice(i, (i += n));
    };
    for (const p of this.#padrao[this.#vez]!) {
      if (p === 'e') {
        this.#re = tirar(CHAVE);
        this.#s.misturarResumo(this.#re);
      } else if (p === 's') this.#rs = this.#s.decifrarEResumir(tirar(CHAVE + (this.#s.temChave ? SOBRA_DO_NOISE : 0)));
      else this.#s.misturarChave(this.#acordo(p));
    }
    const carga = this.#s.decifrarEResumir(mensagem.slice(i));
    this.#vez++;
    return carga;
  }

  /** As duas cifras da conversa. */
  separar(): { readonly mandar: CifraDoNoise; readonly receber: CifraDoNoise } {
    if (!this.pronto) throw new ErroDoNoise('antes da hora');
    const [a, b] = this.#s.separar();
    return this.#comeca ? { mandar: a, receber: b } : { mandar: b, receber: a };
  }
}

function falta(): never {
  throw new ErroDoNoise('ordem');
}
