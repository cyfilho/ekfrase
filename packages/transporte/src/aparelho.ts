// SPDX-License-Identifier: MPL-2.0

/**
 * O CAMINHO `aparelho` (§7.2): o canal entre as abas e os apps do mesmo aparelho (o `canalDoNavegador` da X3; no
 * Motor, o IPC). Os documentos já conversam por ele sozinhos (cada `Documento` posta o que grava e aplica o que chega);
 * este adaptador é o ouvido da aba LÍDER: tudo o que as outras abas gravaram (o que escreveram, o que trouxeram do
 * pendrive) chega aqui, e o `Sincronizador` leva aos outros caminhos. Mandar por ele é postar no canal.
 */
import { lerEnvelope, type CanalDeAbas } from '@ekfrase/sincronia';
import { Avisos, desligado, ligado, SEM_LIMITE, type Capacidade, type Chegada, type Fonte, type Limite, type Transporte } from './transporte.ts';

export class TransporteAparelho implements Transporte {
  readonly id = 'aparelho';
  readonly limite: Limite = SEM_LIMITE;
  readonly #canal: CanalDeAbas | null;
  readonly #avisos: Avisos;
  readonly #tirar: (() => void) | null;

  /** `canal` = `null`: o navegador não tem `BroadcastChannel` (cada aba sozinha; o armazém continua o mesmo). */
  constructor(canal: CanalDeAbas | null) {
    this.#canal = canal;
    this.#avisos = new Avisos(canal ? ligado : desligado('sem-canal'));
    this.#tirar = canal?.aoReceber((m) => this.#avisos.chegou({ de: this.id, espaco: null, envelopes: [m.envelope] })) ?? null;
  }

  capacidade(): Capacidade {
    return this.#avisos.capacidade;
  }

  aoMudar(f: (c: Capacidade) => void): () => void {
    return this.#avisos.aoMudar(f);
  }

  /** As abas usam o mesmo armazém: não há o que trocar. */
  abrir(_espaco: string, _fonte: Fonte): Promise<void> {
    return Promise.resolve();
  }

  enviar(_espaco: string, envelopes: readonly Uint8Array[]): Promise<void> {
    for (const b of envelopes) this.#postar(b);
    return Promise.resolve();
  }

  presenca(_espaco: string, envelope: Uint8Array): void {
    this.#postar(envelope);
  }

  aoReceber(f: (c: Chegada) => void): () => void {
    return this.#avisos.aoReceber(f);
  }

  fechar(): Promise<void> {
    this.#tirar?.();
    this.#avisos.mudar(desligado('fechado'));
    this.#avisos.limpar();
    return Promise.resolve();
  }

  #postar(b: Uint8Array): void {
    const e = lerEnvelope(b);
    if (e && this.#canal) this.#canal.postar({ doc: e.doc, envelope: b });
  }
}
