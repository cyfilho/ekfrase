// SPDX-License-Identifier: MPL-2.0

/**
 * AS ATUALIZAÇÕES NUMA MÍDIA, SOZINHAS (pedidos do Alcy em 30/12/2026; docs/ATUALIZACOES.md §9), sem Electron.
 *
 * A pessoa escolhe a mídia USB uma vez, na tela Atualizações, e o que vai para ela: o Writer OS, o Desktop, o Gravador e
 * cada app. A marca da escolha é a própria pasta `Ekfrase-Atualizacoes` (com o `escolha.json` do `levar.ts`): daí em diante,
 * toda mídia ligada que a tenha recebe a última versão estável do que foi escolhido (ao ligar a mídia, ao abrir o Desktop e
 * a cada busca), sem pedir nada. Numa mídia sem a pasta nada se grava. No modo "Só quando eu mandar", o Desktop
 * não fala com servidor nenhum sozinho: a mídia espera a pessoa apertar.
 *
 * A página nunca recebe nem manda um caminho do disco: só o `id` de uma mídia da lista daqui.
 */
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { ErroBaixar, ErroManifesto, gravarEscolha, ITEM_WRITER_OS, itensValidos, lerEscolha, midiasComAtualizacoes, tirarDaMidia, type ItemLevado, type LevarParaAMidia, type OpcaoDaMidia } from '@ekfrase/atualizacoes';
import type { MidiaLigada } from '../../writer-os/gravador/src/nucleo/midias.ts';

export { midiasDosDiscos, nomeDaMidia } from '../../writer-os/gravador/src/nucleo/midias.ts';
export type { MidiaLigada };

export type SituacaoDaMidia = 'livre' | 'esperando' | 'levando' | 'em-dia' | 'erro';
export type ErroDaMidia = 'sem-rede' | 'lacre' | 'sem-espaco' | 'falhou';

/** O que a página recebe de cada mídia. */
export interface MidiaNaTela {
  readonly id: string;
  readonly nome: string;
  /** `livre`: não foi escolhida; `esperando`: escolhida, ainda sem conferir (ou na fila) */
  readonly situacao: SituacaoDaMidia;
  /** o que a pessoa escolheu para ela (`writer-os`, `desktop-windows`, `app-notas`…); vazio na `livre` */
  readonly itens: readonly string[];
  /** o item que está indo agora */
  readonly item: string | null;
  /** a versão que está indo ou, com um item só, a que já está lá */
  readonly versao: string | null;
  /** o que já está lá, na última conferência */
  readonly levados: readonly ItemLevado[];
  readonly feito: number;
  readonly total: number;
  readonly erro: ErroDaMidia | null;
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
  itens: string[];
  item: string | null;
  versao: string | null;
  levados: readonly ItemLevado[];
  feito: number;
  total: number;
  erro: ErroDaMidia | null;
  /** o que já foi lido inteiro desde que a mídia foi ligada */
  conferidos: Set<string>;
  parar: AbortController | null;
}

export interface OpcoesDaMidia {
  /** As mídias USB montadas agora. */
  listar: () => Promise<readonly MidiaLigada[]>;
  /** O `levarParaAMidia` com a rede e as chaves do Desktop. */
  levar: (o: Pick<LevarParaAMidia, 'raiz' | 'itens' | 'aoAndar' | 'rapido' | 'conferidos' | 'sinal' | 'aoComecar'>) => Promise<{ jaEstava: boolean; levados: ItemLevado[] }>;
  /** O `opcoesDaMidia` com a rede e as chaves do Desktop. */
  opcoes: () => Promise<OpcaoDaMidia[]>;
  /** O Desktop pode procurar sozinho (não está no "Só quando eu mandar")? */
  sozinho: () => boolean;
  aoMudar: (midias: MidiaNaTela[]) => void;
  /** Algo novo acabou de chegar inteiro a uma mídia: já dá para tirar. */
  aoTerminar?: (nome: string, levados: readonly ItemLevado[]) => void;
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
  #opcoes: { em: number; lista: OpcaoDaMidia[] } | null = null;

  constructor(o: OpcoesDaMidia) {
    this.#o = o;
  }

  estado(): MidiaNaTela[] {
    return [...this.#linhas].map(([id, l]) => ({ id, nome: l.midia.nome, situacao: l.situacao, itens: [...l.itens], item: l.item, versao: l.versao, levados: [...l.levados], feito: l.feito, total: l.total, erro: l.erro }));
  }

  /** O que dá para levar agora, com a versão e o tamanho de cada item; `null` = sem internet. Vale por 10 minutos. */
  async opcoes(): Promise<OpcaoDaMidia[] | null> {
    if (!this.#opcoes || Date.now() - this.#opcoes.em > 600_000) {
      const lista = await this.#o.opcoes().catch(() => null);
      if (!lista) return null;
      this.#opcoes = { em: Date.now(), lista };
    }
    return this.#opcoes.lista;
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
      this.#linhas.set(id, { midia, situacao: escolhida ? 'esperando' : 'livre', itens: escolhida ? lerEscolha(midia.raiz) : [], item: null, versao: null, levados: [], feito: 0, total: 0, erro: null, conferidos: new Set(), parar: null });
      if (escolhida && this.#o.sozinho()) void this.#porNaFila(id);
    }
    this.#mudou();
  }

  /** Uma busca nova (a de 6 em 6 horas ou a que a pessoa pediu): confere todas as mídias escolhidas. */
  async conferir(pedida = false): Promise<void> {
    if (!pedida && !this.#o.sozinho()) return;
    await Promise.all([...this.#linhas].filter(([, l]) => l.situacao !== 'livre' && !l.parar).map(([id]) => this.#porNaFila(id)));
  }

  /**
   * A pessoa escolheu a mídia, mudou o que vai para ela ou, sem `itens`, mandou tentar de novo: guarda a escolha na própria
   * mídia, que é a marca, e leva já. O que estava indo para, e o que já veio dele continua depois.
   */
  async escolher(id: unknown, itens?: unknown): Promise<boolean> {
    const l = typeof id === 'string' ? this.#linhas.get(id) : undefined;
    if (!l) return false;
    if (itens === undefined && l.parar) return true;
    const novos = itens === undefined ? (l.itens.length ? l.itens : [ITEM_WRITER_OS]) : itensValidos(itens);
    if (!novos.length) return false;
    l.parar?.abort();
    // depois do que está na fila: o arquivo aberto precisa fechar antes de a escolha mudar
    const r = this.#fila.then(() => {
      try {
        gravarEscolha(l.midia.raiz, novos);
      } catch (e) {
        Object.assign(l, { situacao: 'erro', erro: erroDe(e) });
        this.#mudou();
        return false;
      }
      Object.assign(l, { itens: novos, situacao: 'esperando', levados: [], versao: null });
      return true;
    });
    this.#fila = r.then(() => undefined);
    const ok = await r;
    if (ok && this.#linhas.get(id as string) === l) void this.#porNaFila(id as string);
    return ok;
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
      Object.assign(l, ok ? { situacao: 'livre', erro: null, itens: [], item: null, versao: null, levados: [], feito: 0, total: 0 } : { situacao: 'erro', erro: 'falhou' });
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
        itens: l.itens,
        rapido: true,
        conferidos: l.conferidos,
        sinal,
        aoComecar: (primeiro) => {
          mexeu = true;
          Object.assign(l, { situacao: 'levando', ...primeiro, feito: 0, total: 0, erro: null });
          this.#mudou();
        },
        aoAndar: (agora, feito, total) => {
          Object.assign(l, { ...agora, feito, total });
          this.#mudou(true);
        },
      });
      // o castelo vai junto com o Desktop: não é uma escolha, e não aparece
      const levados = r.levados.filter((x) => l.itens.includes(x.item));
      Object.assign(l, { situacao: 'em-dia', item: null, levados, versao: levados.length === 1 ? levados[0]!.versao : null, erro: null });
      this.#falhas = 0;
      if (mexeu) this.#o.aoTerminar?.(l.midia.nome, levados);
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
