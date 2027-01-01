// SPDX-License-Identifier: MPL-2.0

/** O Web Worker dos ladrilhos (§12: geração fora da página): o desenhista de `tile-draw.ts`, com o bitmap transferido (sem cópia). */

import { criarDesenhista, type FromWorker, type ToWorker } from './tile-draw';

interface WorkerScope {
  onmessage: ((e: MessageEvent<ToWorker>) => void) | null;
  postMessage(message: FromWorker, transfer?: Transferable[]): void;
}

const scope = self as unknown as WorkerScope;
const desenhar = criarDesenhista((message, transfer) => scope.postMessage(message, transfer));
scope.onmessage = (e) => desenhar(e.data);
