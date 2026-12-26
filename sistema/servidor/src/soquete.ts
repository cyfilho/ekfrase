// SPDX-License-Identifier: AGPL-3.0-or-later

/**
 * O lado do servidor de um WebSocket (RFC 6455), só no que o fio ao vivo usa: mensagens binárias pequenas (as do Noise, de
 * até 65535 bytes), sem compressão nem subprotocolo. Feito aqui para o servidor continuar sem pacote de fora; quem fala do
 * outro lado é o WebSocket do navegador ou o do Node.
 *
 * O que chega fora da regra fecha a ligação com o código da RFC. Com muita coisa esperando para sair, ele para de ler até a
 * fila andar: quem pede e não lê a resposta não enche a memória.
 */
import { createHash } from 'node:crypto';
import type { IncomingMessage } from 'node:http';
import type { Duplex } from 'node:stream';
import { MENSAGEM_DO_NOISE, type Soquete } from '@ekfrase/transporte';

const GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';
const [CONTINUA, TEXTO, BINARIA, FECHAR, PING, PONG] = [0, 1, 2, 8, 9, 10] as const;
/** Com isto na fila de saída, a leitura para. */
const FILA_MAXIMA = 4 * 1024 * 1024;
/** Quanto se espera o outro lado fechar antes de cortar. */
const DESPEDIDA_MS = 2000;

/** Este pedido quer virar um WebSocket? Sem isso, `null`; com isso, o que o `Sec-WebSocket-Accept` responde. */
export function chaveDoSoquete(req: IncomingMessage): string | null {
  const h = req.headers;
  const chave = h['sec-websocket-key'];
  const quer = req.method === 'GET' && h.upgrade?.toLowerCase() === 'websocket' && /\bupgrade\b/i.test(h.connection ?? '') && h['sec-websocket-version'] === '13';
  if (!quer || typeof chave !== 'string' || !/^[A-Za-z0-9+/]{22}==$/.test(chave)) return null;
  return createHash('sha1').update(chave + GUID).digest('base64');
}

/** Um código que pode vir num quadro de fechar. */
const codigoValido = (c: number): boolean => (c >= 1000 && c <= 1014 && ![1004, 1005, 1006].includes(c)) || (c >= 3000 && c <= 4999);

export class SoqueteDoServidor implements Soquete {
  readonly #s: Duplex;
  /** O que chegou e ainda não virou quadro. */
  #pedacos: Buffer[] = [];
  #tem = 0;
  /** Quanto falta chegar para valer a pena olhar de novo. */
  #precisa = 2;
  #mensagem: Buffer[] | null = null;
  #tamanho = 0;
  #codigo = 1006;
  #fechando = false;
  #fechou = false;
  #parado = false;
  #aoChegar: (b: Uint8Array) => void = () => undefined;
  #aoFechar: (codigo: number) => void = () => undefined;

  constructor(socket: Duplex, aceite: string, resto: Buffer) {
    this.#s = socket;
    socket.on('data', (b: Buffer) => this.#dados(b));
    socket.on('drain', () => this.#seguir());
    socket.on('error', () => socket.destroy());
    socket.on('end', () => socket.destroy());
    socket.on('close', () => this.#acabou());
    socket.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${aceite}\r\n\r\n`);
    // (o que veio colado no pedido só se lê depois de alguém ouvir)
    if (resto.length > 0) setImmediate(() => this.#dados(resto));
  }

  aoAbrir(f: () => void): void {
    f();
  }

  aoChegar(f: (b: Uint8Array) => void): void {
    this.#aoChegar = f;
  }

  aoFechar(f: (codigo: number) => void): void {
    this.#aoFechar = f;
  }

  esperando(): number {
    return this.#s.writableLength;
  }

  mandar(bytes: Uint8Array): void {
    if (!this.#fechando) this.#quadro(BINARIA, bytes);
  }

  fechar(codigo: number): void {
    if (this.#fechando) return;
    this.#fechando = true;
    this.#codigo = codigo;
    const b = Buffer.alloc(2);
    b.writeUInt16BE(codigo);
    this.#quadro(FECHAR, b);
    this.#s.end();
    this.#pedacos = [];
    setTimeout(() => this.#s.destroy(), DESPEDIDA_MS).unref();
  }

  /** Corta sem se despedir. */
  cortar(): void {
    this.#s.destroy();
  }

  // ---------- por dentro ----------

  #acabou(): void {
    if (this.#fechou) return;
    this.#fechou = this.#fechando = true;
    this.#pedacos = [];
    this.#mensagem = null;
    this.#aoFechar(this.#codigo);
  }

  #quadro(tipo: number, dados: Uint8Array): void {
    if (this.#s.destroyed || this.#s.writableEnded) return;
    const n = dados.length;
    const cabeca = Buffer.alloc(n < 126 ? 2 : n < 65536 ? 4 : 10);
    cabeca[0] = 0x80 | tipo;
    if (n < 126) cabeca[1] = n;
    else if (n < 65536) {
      cabeca[1] = 126;
      cabeca.writeUInt16BE(n, 2);
    } else {
      cabeca[1] = 127;
      cabeca.writeBigUInt64BE(BigInt(n), 2);
    }
    this.#s.write(Buffer.concat([cabeca, dados]));
  }

  #dados(b: Buffer): void {
    if (this.#fechando) return;
    this.#pedacos.push(b);
    this.#tem += b.length;
    this.#ler();
  }

  #seguir(): void {
    if (!this.#parado) return;
    this.#parado = false;
    this.#s.resume();
    this.#ler();
  }

  /** Os quadros inteiros que já chegaram, um por vez. */
  #ler(): void {
    while (!this.#fechando && !this.#parado && this.#tem >= this.#precisa) {
      if (this.#s.writableLength > FILA_MAXIMA) {
        this.#parado = true;
        this.#s.pause();
        return;
      }
      const b = this.#pedacos.length === 1 ? this.#pedacos[0]! : Buffer.concat(this.#pedacos);
      this.#pedacos = [b];
      const usou = this.#umQuadro(b);
      if (usou === 0) continue; // falta mais: `#precisa` diz quanto
      this.#pedacos = usou < b.length ? [b.subarray(usou)] : [];
      this.#tem = b.length - usou;
      this.#precisa = 2;
    }
  }

  /** Lê um quadro do começo de `b` e devolve quantos bytes ele ocupou; 0 = ainda falta. */
  #umQuadro(b: Buffer): number {
    const [um, dois] = [b[0]!, b[1]!];
    const fim = (um & 0x80) !== 0;
    const tipo = um & 0x0f;
    let n = dois & 0x7f;
    // sem extensão combinada, os três bits são zero; e o que vem do cliente vem sempre com máscara
    if ((um & 0x70) !== 0 || (dois & 0x80) === 0) return this.#errado(1002);
    if (tipo >= FECHAR && (!fim || n > 125)) return this.#errado(1002);
    let i = 2;
    if (n === 126) {
      if (b.length < 4) return this.#falta(4);
      n = b.readUInt16BE(2);
      if (n < 126) return this.#errado(1002);
      i = 4;
    } else if (n === 127) return this.#errado(1009);
    if (this.#tamanho + (tipo < FECHAR ? n : 0) > MENSAGEM_DO_NOISE) return this.#errado(1009);
    if (b.length < i + 4 + n) return this.#falta(i + 4 + n);
    const mascara = b.subarray(i, i + 4);
    const dados = Buffer.allocUnsafe(n);
    for (let j = 0; j < n; j++) dados[j] = b[i + 4 + j]! ^ mascara[j & 3]!;
    this.#tratar(tipo, fim, dados);
    return i + 4 + n;
  }

  #falta(quanto: number): 0 {
    this.#precisa = quanto;
    return 0;
  }

  #errado(codigo: number): number {
    this.fechar(codigo);
    return 0;
  }

  #tratar(tipo: number, fim: boolean, dados: Buffer): void {
    switch (tipo) {
      case PING:
        return this.#quadro(PONG, dados);
      case PONG:
        return;
      case FECHAR: {
        const codigo = dados.length >= 2 ? dados.readUInt16BE(0) : 1005;
        this.fechar(dados.length === 0 ? 1000 : dados.length >= 2 && codigoValido(codigo) ? codigo : 1002);
        return;
      }
      case TEXTO:
        return void this.#errado(1003);
      case BINARIA:
      case CONTINUA:
        // uma mensagem nova só começa depois de a de antes acabar, e a continuação precisa de uma começada
        if ((tipo === BINARIA) !== (this.#mensagem === null)) return void this.#errado(1002);
        this.#mensagem ??= [];
        if (this.#mensagem.length >= 1024) return void this.#errado(1009);
        this.#mensagem.push(dados);
        this.#tamanho += dados.length;
        if (!fim) return;
        {
          const inteira = this.#mensagem.length === 1 ? this.#mensagem[0]! : Buffer.concat(this.#mensagem);
          this.#mensagem = null;
          this.#tamanho = 0;
          this.#aoChegar(new Uint8Array(inteira.buffer, inteira.byteOffset, inteira.byteLength));
        }
        return;
      default:
        return void this.#errado(1002);
    }
  }
}
