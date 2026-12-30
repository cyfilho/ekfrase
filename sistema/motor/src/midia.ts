// SPDX-License-Identifier: MPL-2.0

/**
 * AS ATUALIZAÇÕES DO WRITER OS NUMA MÍDIA, SOZINHAS (pedido do Alcy em 30/12/2026; docs/ATUALIZACOES.md §9), sem Electron.
 *
 * A pessoa escolhe a mídia USB uma vez, na tela Atualizações. A marca da escolha é a própria pasta `Ekfrase-Atualizacoes`:
 * daí em diante, toda mídia ligada que a tenha recebe a última versão estável do Writer OS (ao ligar a mídia, ao abrir o
 * Desktop e a cada busca), sem pedir nada. Numa mídia sem a pasta nada se grava. No modo "Só quando eu mandar", o Desktop
 * não fala com servidor nenhum sozinho: a mídia espera a pessoa apertar.
 *
 * A página nunca recebe nem manda um caminho do disco: só o `id` de uma mídia da lista daqui.
 */
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { ErroBaixar, ErroManifesto, midiasComAtualizacoes, PASTA_NA_MIDIA, tirarDaMidia, type LevarParaAMidia } from '@ekfrase/atualizacoes';
import type { Disco } from '../../writer-os/gravador/src/nucleo/discos.ts';

/** Uma mídia ligada, com a pasta onde ela está montada (que não sai do processo principal). */
export interface MidiaLigada {
  readonly nome: string;
  readonly raiz: string;
}

export type SituacaoDaMidia = 'livre' | 'esperando' | 'levando' | 'em-dia' | 'erro';
export type ErroDaMidia = 'sem-rede' | 'lacre' | 'sem-espaco' | 'falhou';

/** O que a página recebe de cada mídia. */
export interface MidiaNaTela {
  readonly id: string;
  readonly nome: string;
  /** `livre`: não foi escolhida; `esperando`: escolhida, ainda sem conferir (ou na fila) */
  readonly situacao: SituacaoDaMidia;
  /** a versão que está indo ou que já está lá */
  readonly versao: string | null;
  readonly feito: number;
  readonly total: number;
  readonly erro: ErroDaMidia | null;
}

/** O nome que aparece na tela: o do disco e, entre parênteses, o rótulo e a letra. Vem de fora: sem controles, curto. */
export function nomeDaMidia(disco: string, rotulo: string | null, letra: string | null): string {
  const limpo = (t: string) => t.replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2066-\u2069]/g, '').trim().slice(0, 60);
  const dentro = [rotulo, letra].map((x) => (x ? limpo(x) : '')).filter(Boolean).join(', ');
  return `${limpo(disco) || 'USB'}${dentro ? ` (${dentro})` : ''}`;
}

/** Dos discos USB que o Gravador lista, as partições montadas onde cabe uma pasta: nunca o disco do sistema nem a de ligar. */
export function midiasDosDiscos(discos: readonly Disco[], plataforma: NodeJS.Platform): MidiaLigada[] {
  return discos
    .filter((d) => d.recusa !== 'sistema' && d.recusa !== 'somente-leitura' && !d.somenteLeitura)
    .flatMap((d) =>
      d.particoes.flatMap((p) => {
        const montagem = p.montagens.find((m) => (plataforma === 'win32' ? /^[a-z]:\\?$/i.test(m) : m.startsWith('/')));
        if (!montagem || !p.sistema || p.rotulo === 'EKFR-BOOT' || p.tipoGpt === 'C12A7328-F81F-11D2-BA4B-00A0C93EC93B') return [];
        const letra = plataforma === 'win32' ? montagem.slice(0, 2).toUpperCase() : null;
        return [{ nome: nomeDaMidia(d.nome, p.rotulo, letra), raiz: letra ? `${letra}\\` : montagem }];
      }),
    );
}

const idDe = (m: MidiaLigada): string => createHash('sha256').update(`${m.raiz}\0${m.nome}`).digest('hex').slice(0, 16);

function erroDe(e: unknown): ErroDaMidia {
  if (e instanceof ErroBaixar) return e.codigo === 'sem-espaco' ? 'sem-espaco' : 'sem-rede';
  if (e instanceof ErroManifesto) return 'lacre';
  return (e as NodeJS.ErrnoException | null)?.code === 'ENOSPC' ? 'sem-espaco' : 'falhou';
}

interface Linha {
  midia: MidiaLigada;
  situacao: SituacaoDaMidia;
  versao: string | null;
  feito: number;
  total: number;
  erro: ErroDaMidia | null;
  parar: AbortController | null;
}

export interface OpcoesDaMidia {
  /** As mídias USB montadas agora. */
  listar: () => Promise<readonly MidiaLigada[]>;
  /** O `levarWriterOS` com a rede e as chaves do Desktop. */
  levar: (o: Pick<LevarParaAMidia, 'raiz' | 'aoAndar' | 'rapido' | 'sinal' | 'aoComecar'>) => Promise<{ versao: string; jaEstava: boolean }>;
  /** O Desktop pode procurar sozinho (não está no "Só quando eu mandar")? */
  sozinho: () => boolean;
  aoMudar: (midias: MidiaNaTela[]) => void;
  /** Uma versão nova acabou de chegar inteira a uma mídia: já dá para tirar. */
  aoTerminar?: (nome: string, versao: string) => void;
  /** Quanto esperar para tentar de novo sem internet (ms); dobra a cada vez, até uma hora. */
  esperaSemRede?: number;
}

export class AtualizacoesNaMidia {
  readonly #o: OpcoesDaMidia;
  readonly #linhas = new Map<string, Linha>();
  #fila: Promise<void> = Promise.resolve();
  #lendo: Promise<void> | null = null;
  #lerDeNovo = false;
  #tentar: ReturnType<typeof setTimeout> | null = null;
  #falhas = 0;
  #avisou = 0;

  constructor(o: OpcoesDaMidia) {
    this.#o = o;
  }

  estado(): MidiaNaTela[] {
    return [...this.#linhas].map(([id, l]) => ({ id, nome: l.midia.nome, situacao: l.situacao, versao: l.versao, feito: l.feito, total: l.total, erro: l.erro }));
  }

  /** Relê o que está ligado: a mídia que saiu some (e o que ia para ela para); a que chegou com a pasta recebe a versão nova. */
  ler(): Promise<void> {
    if (this.#lendo) {
      // algo mudou no meio da leitura: lê mais uma vez no fim
      this.#lerDeNovo = true;
      return this.#lendo;
    }
    this.#lendo = (async () => {
      do {
        this.#lerDeNovo = false;
        await this.#lerUma();
      } while (this.#lerDeNovo);
    })().finally(() => {
      this.#lendo = null;
    });
    return this.#lendo;
  }

  async #lerUma(): Promise<void> {
    const midias = await this.#o.listar().catch(() => null);
    if (!midias) return; // o sistema não respondeu: fica como estava
    const agora = new Map(midias.map((m) => [idDe(m), m]));
    for (const [id, l] of this.#linhas) {
      if (agora.has(id)) continue;
      l.parar?.abort();
      this.#linhas.delete(id);
    }
    for (const [id, midia] of agora) {
      if (this.#linhas.has(id)) continue;
      const escolhida = midiasComAtualizacoes([midia.raiz]).length > 0;
      this.#linhas.set(id, { midia, situacao: escolhida ? 'esperando' : 'livre', versao: null, feito: 0, total: 0, erro: null, parar: null });
      if (escolhida && this.#o.sozinho()) void this.#porNaFila(id);
    }
    this.#mudou();
  }

  /** Uma busca nova (a de 6 em 6 horas ou a que a pessoa pediu): confere todas as mídias escolhidas. */
  async conferir(pedida = false): Promise<void> {
    if (!pedida && !this.#o.sozinho()) return;
    await Promise.all([...this.#linhas].filter(([, l]) => l.situacao !== 'livre' && !l.parar).map(([id]) => this.#porNaFila(id)));
  }

  /** A pessoa escolheu a mídia (ou mandou tentar de novo): cria a pasta, que é a marca, e leva já. */
  escolher(id: unknown): boolean {
    const l = typeof id === 'string' ? this.#linhas.get(id) : undefined;
    if (!l) return false;
    if (l.parar) return true;
    try {
      mkdirSync(join(l.midia.raiz, PASTA_NA_MIDIA), { recursive: true });
      if (!midiasComAtualizacoes([l.midia.raiz]).length) throw new Error('não é uma pasta comum');
    } catch (e) {
      Object.assign(l, { situacao: 'erro', erro: erroDe(e) });
      this.#mudou();
      return false;
    }
    void this.#porNaFila(id as string);
    return true;
  }

  /** A pessoa não quer mais: para o que estiver indo e tira da mídia o que o Ekfrase pôs nela. */
  async largar(id: unknown): Promise<boolean> {
    const l = typeof id === 'string' ? this.#linhas.get(id) : undefined;
    if (!l) return false;
    l.parar?.abort();
    // depois do que está na fila: o arquivo aberto precisa fechar antes de sair
    const r = this.#fila.then(() => {
      let ok = false;
      try {
        ok = tirarDaMidia(l.midia.raiz);
      } catch {
        // a mídia não deixou apagar
      }
      Object.assign(l, ok ? { situacao: 'livre', erro: null, versao: null, feito: 0, total: 0 } : { situacao: 'erro', erro: 'falhou' });
      this.#mudou();
      return ok;
    });
    this.#fila = r.then(() => undefined);
    return r;
  }

  /** O Desktop vai fechar: para tudo (o que já baixou fica e continua na próxima vez). */
  fechar(): void {
    if (this.#tentar) clearTimeout(this.#tentar);
    this.#tentar = null;
    for (const l of this.#linhas.values()) l.parar?.abort();
  }

  /** Uma mídia por vez: duas ao mesmo tempo só dividiriam a mesma internet. */
  #porNaFila(id: string): Promise<void> {
    const l = this.#linhas.get(id);
    if (!l || l.parar) return Promise.resolve();
    const parar = new AbortController();
    l.parar = parar;
    if (l.situacao !== 'em-dia') Object.assign(l, { situacao: 'esperando', erro: null });
    this.#mudou();
    const vez = this.#fila.then(() => this.#levar(l, parar.signal));
    this.#fila = vez;
    return vez;
  }

  async #levar(l: Linha, sinal: AbortSignal): Promise<void> {
    try {
      if (sinal.aborted) return;
      let mexeu = false;
      const r = await this.#o.levar({
        raiz: l.midia.raiz,
        rapido: true,
        sinal,
        aoComecar: (versao) => {
          mexeu = true;
          Object.assign(l, { situacao: 'levando', versao, feito: 0, total: 0, erro: null });
          this.#mudou();
        },
        aoAndar: (_nome, feito, total) => {
          Object.assign(l, { feito, total });
          this.#mudou(true);
        },
      });
      Object.assign(l, { situacao: 'em-dia', versao: r.versao, erro: null });
      this.#falhas = 0;
      if (mexeu) this.#o.aoTerminar?.(l.midia.nome, r.versao);
    } catch (e) {
      // parou porque a mídia saiu, a pessoa desistiu ou o Desktop vai fechar: não é erro
      if (sinal.aborted) Object.assign(l, { situacao: 'esperando', feito: 0, total: 0 });
      else if (!existsSync(l.midia.raiz)) void this.ler();
      else {
        const erro = erroDe(e);
        Object.assign(l, { situacao: 'erro', erro });
        if (erro === 'sem-rede') this.#tentarDeNovo();
      }
    } finally {
      l.parar = null;
      this.#mudou();
    }
  }

  #tentarDeNovo(): void {
    if (this.#tentar || !this.#o.sozinho()) return;
    const espera = Math.min((this.#o.esperaSemRede ?? 60_000) * 2 ** this.#falhas++, 3_600_000);
    this.#tentar = setTimeout(() => {
      this.#tentar = null;
      void this.conferir();
    }, espera);
    this.#tentar.unref?.();
  }

  /** Avisa a página; durante o download, no máximo duas vezes por segundo. */
  #mudou(andando = false): void {
    const agora = Date.now();
    if (andando && agora - this.#avisou < 500) return;
    this.#avisou = agora;
    this.#o.aoMudar(this.estado());
  }
}
