// SPDX-License-Identifier: MPL-2.0

/**
 * O ANFITRIÃO DA CAIXA (ARQUITETURA §8.4; especificação §7): abre `/motor/caixa.html` num `iframe sandbox="allow-scripts"`
 * (sem `allow-same-origin`: a caixa roda numa origem vazia e não enxerga o IndexedDB, os cookies nem as chaves do site),
 * manda o código do plugin e uma porta, e passa cada pedido do plugin pelo Correio em nome de `plugin:<id>` (a caixa não
 * fala em nome de outro). Um plugin por caixa; a chamada que passa do tempo fecha a caixa.
 *
 * O código que chega aqui já foi conferido (`conferirDoCatalogo` ou `conferirDeAutor`) e o plugin já está instalado no
 * Correio, só com as permissões concedidas.
 */
import type { Correio } from './correio.ts';
import type { ManifestoPlugin } from './manifesto.ts';
import { copiaJson } from './mensagem.ts';
import type { Quem } from './nomes.ts';

export interface OpcoesDaCaixa {
  /** O endereço da caixa (padrão `/motor/caixa.html`; no Motor desktop, `app://caixa/caixa.html`). */
  readonly endereco?: string;
  /** Quanto uma chamada ao plugin pode durar (ms; padrão 10 s). Passou: a caixa fecha. */
  readonly tempoMaximo?: number;
  /** Quanto a caixa pode levar para abrir (ms; padrão 10 s). */
  readonly tempoParaAbrir?: number;
  /** Onde o iframe (escondido) entra; padrão `document.body`. */
  readonly onde?: HTMLElement;
}

export type ErroDaCaixa = 'demorou' | 'falhou' | 'fechada' | 'grande-demais' | 'formato';
export type RespostaDaCaixa = { ok: true; valor: unknown } | { ok: false; erro: ErroDaCaixa; motivo?: string };

/** Quantos pedidos do plugin podem esperar resposta ao mesmo tempo. */
const PEDIDOS_DE_UMA_VEZ = 64;

export class Caixa {
  readonly quem: Quem;
  readonly #iframe: HTMLIFrameElement;
  readonly #porta: MessagePort;
  readonly #tempo: number;
  readonly #chamadas = new Map<number, { resolver: (r: RespostaDaCaixa) => void; relogio: ReturnType<typeof setTimeout> }>();
  #n = 0;
  #pedidos = 0;
  #fechada = false;

  private constructor(quem: Quem, iframe: HTMLIFrameElement, porta: MessagePort, correio: Correio, tempo: number) {
    this.quem = quem;
    this.#iframe = iframe;
    this.#porta = porta;
    this.#tempo = tempo;
    porta.onmessage = (e) => this.#chegou(e.data, correio);
  }

  /** Abre uma caixa para um plugin de lógica. Resolve quando o Worker do plugin existe; rejeita se a caixa não abrir. */
  static abrir(correio: Correio, plugin: ManifestoPlugin, codigo: string, opcoes: OpcoesDaCaixa = {}): Promise<Caixa> {
    if (plugin.tipo !== 'logica') return Promise.reject(new Error('tipo'));
    const quem: Quem = `plugin:${plugin.id}`;
    const iframe = document.createElement('iframe');
    iframe.setAttribute('sandbox', 'allow-scripts');
    iframe.setAttribute('referrerpolicy', 'no-referrer');
    iframe.setAttribute('allow', '');
    iframe.hidden = true;
    iframe.src = opcoes.endereco ?? '/motor/caixa.html';
    const canal = new MessageChannel();
    return new Promise<Caixa>((resolver, rejeitar) => {
      const desistir = (motivo: string) => {
        clearTimeout(relogio);
        removeEventListener('message', aoAbrir);
        canal.port1.close();
        iframe.remove();
        rejeitar(new Error(motivo));
      };
      const relogio = setTimeout(() => desistir('demorou'), opcoes.tempoParaAbrir ?? 10_000);
      // A origem da caixa é vazia ("null"): quem ela é se sabe pela janela, não pelo endereço.
      const aoAbrir = (e: MessageEvent) => {
        if (e.source !== iframe.contentWindow || (e.data as { ekfrase?: unknown })?.ekfrase !== 'caixa-pronta') return;
        removeEventListener('message', aoAbrir);
        canal.port1.onmessage = (m) => {
          const t = (m.data as { t?: unknown })?.t;
          if (t !== 'pronta') return desistir('falhou');
          clearTimeout(relogio);
          resolver(new Caixa(quem, iframe, canal.port1, correio, opcoes.tempoMaximo ?? 10_000));
        };
        // Semgrep: de propósito, o iframe da caixa não tem origem (sandbox sem allow-same-origin), então o destino só pode ser '*'; o código do plugin não é segredo e a resposta vem pelo MessageChannel
        // nosemgrep: javascript.browser.security.wildcard-postmessage-configuration.wildcard-postmessage-configuration
        iframe.contentWindow!.postMessage({ ekfrase: 'caixa-iniciar', id: plugin.id, codigo }, '*', [canal.port2]);
      };
      addEventListener('message', aoAbrir);
      (opcoes.onde ?? document.body).append(iframe);
    });
  }

  get fechada(): boolean {
    return this.#fechada;
  }

  /** Chama o plugin (o `ekfrase.atender` dele) com `dados`; a resposta volta copiada. */
  chamar(dados: unknown = null): Promise<RespostaDaCaixa> {
    if (this.#fechada) return Promise.resolve({ ok: false, erro: 'fechada' });
    const copia = copiaJson(dados);
    if (!copia.ok) return Promise.resolve({ ok: false, erro: copia.erro });
    const n = ++this.#n;
    return new Promise((resolver) => {
      const relogio = setTimeout(() => {
        this.#chamadas.delete(n);
        resolver({ ok: false, erro: 'demorou' });
        this.fechar();
      }, this.#tempo);
      this.#chamadas.set(n, { resolver, relogio });
      this.#porta.postMessage({ t: 'chamar', n, dados: copia.valor });
    });
  }

  /** Fecha a caixa: o iframe sai (o Worker morre junto) e as chamadas que esperavam voltam `fechada`. */
  fechar(): void {
    if (this.#fechada) return;
    this.#fechada = true;
    this.#porta.close();
    this.#iframe.remove();
    for (const { resolver, relogio } of this.#chamadas.values()) {
      clearTimeout(relogio);
      resolver({ ok: false, erro: 'fechada' });
    }
    this.#chamadas.clear();
  }

  #chegou(m: unknown, correio: Correio): void {
    if (this.#fechada || m === null || typeof m !== 'object') return;
    const d = m as Record<string, unknown>;
    if (d['t'] === 'erro') return this.fechar();
    if (typeof d['n'] !== 'number') return;
    const n = d['n'];
    if (d['t'] === 'retorno') {
      const c = this.#chamadas.get(n);
      if (!c) return;
      this.#chamadas.delete(n);
      clearTimeout(c.relogio);
      if (d['ok'] !== true) return c.resolver({ ok: false, erro: 'falhou', motivo: typeof d['erro'] === 'string' ? d['erro'].slice(0, 200) : '' });
      const valor = copiaJson(d['valor']);
      return c.resolver(valor.ok ? { ok: true, valor: valor.valor } : { ok: false, erro: valor.erro });
    }
    if (d['t'] !== 'pedido') return;
    const responder = (resposta: unknown) => {
      if (!this.#fechada) this.#porta.postMessage({ t: 'resposta', n, resposta });
    };
    if (typeof d['acao'] !== 'string') return responder({ ok: false, erro: 'formato' });
    if (this.#pedidos >= PEDIDOS_DE_UMA_VEZ) return responder({ ok: false, erro: 'grande-demais' });
    this.#pedidos++;
    // O `de` é sempre o desta caixa: o Correio confere a permissão de `plugin:<id>`, nunca a de quem a mensagem disser.
    void correio
      .pedir(this.quem, d['acao'], d['dados'])
      .then(responder, () => responder({ ok: false, erro: 'falhou' }))
      .finally(() => this.#pedidos--);
  }
}
