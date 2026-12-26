// SPDX-License-Identifier: MPL-2.0

/** O `WebSocket` do navegador (e do Node) como o soquete do fio cifrado: só mensagens binárias, sem subprotocolo. */
import { CODIGOS_DO_FIO, type Soquete } from './fio.ts';

/** Lança se o endereço não serve ou se a página não pode abri-lo (`ws:` numa página `https:`). */
export function soqueteWeb(endereco: string): Soquete {
  const ws = new WebSocket(endereco);
  ws.binaryType = 'arraybuffer';
  return {
    mandar: (bytes) => {
      if (ws.readyState === WebSocket.OPEN) ws.send(new Uint8Array(bytes));
    },
    esperando: () => ws.bufferedAmount,
    aoAbrir: (f) => {
      if (ws.readyState === WebSocket.OPEN) f();
      else ws.addEventListener('open', () => f());
    },
    aoChegar: (f) => {
      ws.addEventListener('message', (e: MessageEvent<unknown>) => {
        // o fio só fala em bytes: um texto fecha
        if (e.data instanceof ArrayBuffer) f(new Uint8Array(e.data));
        else ws.close(CODIGOS_DO_FIO.formato);
      });
    },
    aoFechar: (f) => ws.addEventListener('close', (e) => f(e.code)),
    fechar: (codigo) => ws.close(codigo),
  };
}
