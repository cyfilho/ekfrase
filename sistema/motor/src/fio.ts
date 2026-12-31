// SPDX-License-Identifier: MPL-2.0

/**
 * O AO VIVO DOS APPS (X13-5; `docs/protocolo/transporte/README.md` §4.1), sem Electron: a página de um app não abre a rede, então o
 * processo principal abre o WebSocket até o servidor do Desktop e leva os bytes de um lado ao outro sem ler. A cifra e a conferência
 * são da página: aqui só passa o que já vem cifrado para o servidor.
 *
 * A página nunca diz o endereço, só qual dos fios quer (`QualFio`): o do servidor da conta ou, desde a X13-8, o do servidor da rede e o
 * balcão dele. O WebSocket sai sem cookie nenhum.
 */
import { CODIGOS_DO_FIO, MENSAGEM_DO_NOISE, soqueteWeb, type Soquete } from '@ekfrase/transporte';

/** Um app usa um fio com cada servidor e, às vezes, o balcão; a folga é para o que está fechando enquanto o seguinte abre. */
const POR_APP = 6;

/**
 * Os fios que uma página pode pedir: o do servidor da `conta`, o do servidor da `rede`, o `balcao` dele (onde a pessoa apresenta os
 * aparelhos) e o `balcao-novo`, o do servidor que a pessoa acabou de conferir e ainda não escolheu.
 */
export type QualFio = 'conta' | 'rede' | 'balcao' | 'balcao-novo';
const QUAIS: readonly unknown[] = ['conta', 'rede', 'balcao', 'balcao-novo'] satisfies QualFio[];
/** A maior mensagem: a do Noise, com os dois bytes da frente da primeira. */
const MAIOR = MENSAGEM_DO_NOISE + 2;
/** Com bytes esperando para sair, a página sabe quanto falta de tanto em tanto tempo (ms). */
const CONTAR = 500;

/** O que o processo principal diz à página sobre um fio dela (`n`). */
export type AvisoDoFio =
  | readonly [n: number, tipo: 'abriu']
  | readonly [n: number, tipo: 'chegou', bytes: Uint8Array]
  /** quantos bytes da página já chegaram aqui, e quantos deles ainda não saíram */
  | readonly [n: number, tipo: 'saindo', recebidos: number, esperando: number]
  | readonly [n: number, tipo: 'fechou', codigo: number];

interface Fio {
  readonly soquete: Soquete;
  recebidos: number;
  relogio: ReturnType<typeof setInterval> | null;
}

/** O fio de um servidor, a partir da base da API (`https://ekfrase.com/api/v1/` → `wss://ekfrase.com/api/v1/fio`), ou o balcão dele. */
export function enderecoDoFio(base: string, qual: QualFio = 'conta'): string {
  const u = new URL(qual === 'balcao' || qual === 'balcao-novo' ? 'rede/entrar' : 'fio', base);
  u.protocol = u.protocol === 'http:' ? 'ws:' : 'wss:';
  return u.href;
}

const codigoValido = (c: unknown): number => (typeof c === 'number' && Number.isInteger(c) && c >= 4000 && c <= 4999 ? c : CODIGOS_DO_FIO.normal);

export class FiosDosApps {
  readonly #base: (app: string, qual: QualFio) => string | null;
  readonly #abrir: (endereco: string) => Soquete;
  readonly #apps = new Map<string, Map<number, Fio>>();

  /** `base`: a API do servidor desse fio agora, ou `null` se não há, ou se este app não pode falar com ele neste momento. */
  constructor(o: { base: (app: string, qual: QualFio) => string | null; abrir?: (endereco: string) => Soquete }) {
    this.#base = o.base;
    this.#abrir = o.abrir ?? soqueteWeb;
  }

  /** O que a página de um app pediu. O que não tem a forma certa é ignorado. */
  pedido(app: string, avisar: (a: AvisoDoFio) => void, n: unknown, acao: unknown, dado?: unknown): void {
    if (typeof n !== 'number' || !Number.isSafeInteger(n)) return;
    const fio = this.#apps.get(app)?.get(n);
    if (acao === 'abrir') {
      // (a página de um app de antes da X13-8 não diz qual)
      const qual = dado === undefined ? 'conta' : dado;
      if (!fio && QUAIS.includes(qual)) this.#novo(app, n, qual as QualFio, avisar);
    } else if (!fio) return;
    else if (acao === 'fechar') {
      // some da conta já: numa rede que caiu, a despedida do WebSocket pode não ter resposta
      const codigo = codigoValido(dado);
      this.#largar(app, n, fio);
      fio.soquete.fechar(codigo);
      avisar([n, 'fechou', codigo]);
    } else if (acao === 'mandar' && dado instanceof Uint8Array && dado.length <= MAIOR) {
      fio.recebidos += dado.length;
      fio.soquete.mandar(dado);
      this.#contar(fio, n, avisar);
    }
  }

  /** A janela do app fechou, ou carregou outra página: ninguém mais ouve os fios dela. */
  fecharDoApp(app: string): void {
    const fios = this.#apps.get(app);
    this.#apps.delete(app);
    for (const f of fios?.values() ?? []) {
      this.#parar(f);
      f.soquete.fechar(CODIGOS_DO_FIO.normal);
    }
  }

  /** O servidor mudou: nada mais vai ao de antes. */
  fecharTudo(): void {
    for (const app of [...this.#apps.keys()]) this.fecharDoApp(app);
  }

  /** Quantos fios estão abertos (para os testes). */
  quantos(): number {
    return [...this.#apps.values()].reduce((s, m) => s + m.size, 0);
  }

  #novo(app: string, n: number, qual: QualFio, avisar: (a: AvisoDoFio) => void): void {
    const base = this.#base(app, qual);
    const fios = this.#apps.get(app) ?? new Map<number, Fio>();
    if (base === null || fios.size >= POR_APP) return avisar([n, 'fechou', CODIGOS_DO_FIO.normal]);
    let soquete: Soquete;
    try {
      soquete = this.#abrir(enderecoDoFio(base, qual));
    } catch {
      return avisar([n, 'fechou', CODIGOS_DO_FIO.normal]);
    }
    const fio: Fio = { soquete, recebidos: 0, relogio: null };
    this.#apps.set(app, fios.set(n, fio));
    const meu = () => this.#apps.get(app)?.get(n) === fio;
    soquete.aoAbrir(() => {
      if (meu()) avisar([n, 'abriu']);
    });
    soquete.aoChegar((bytes) => {
      if (!meu()) return;
      if (bytes.length > MAIOR) soquete.fechar(CODIGOS_DO_FIO.formato);
      else avisar([n, 'chegou', bytes]);
    });
    soquete.aoFechar((codigo) => {
      if (!meu()) return;
      this.#largar(app, n, fio);
      avisar([n, 'fechou', codigo]);
    });
  }

  #contar(fio: Fio, n: number, avisar: (a: AvisoDoFio) => void): void {
    const dizer = () => {
      const esperando = fio.soquete.esperando();
      avisar([n, 'saindo', fio.recebidos, esperando]);
      if (esperando === 0) this.#parar(fio);
    };
    if (fio.relogio) return;
    fio.relogio = setInterval(dizer, CONTAR);
  }

  #largar(app: string, n: number, fio: Fio): void {
    this.#parar(fio);
    this.#apps.get(app)?.delete(n);
  }

  #parar(fio: Fio): void {
    if (fio.relogio) clearInterval(fio.relogio);
    fio.relogio = null;
  }
}
