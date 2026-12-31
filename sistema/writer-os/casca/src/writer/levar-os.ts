// SPDX-License-Identifier: MPL-2.0

/**
 * UM WRITER OS LEVA A ATUALIZAÇÃO A OUTRO (30/12/2026; docs/ATUALIZACOES.md §9): com internet, grava a última versão estável
 * do Writer OS num disco USB que a pessoa escolhe na tela Atualizações. No outro, "Procurar agora" com a mídia ligada.
 *
 * Só quando a pessoa manda, uma mídia por vez. Cuida apenas das pastas `writer-os-v*`: o Desktop e os apps que o Ekfrase
 * Desktop pôs na mesma mídia ficam como estão, e a escolha dele só cresce. O Gravador mora na pasta do Writer OS: se estava
 * na escolha, vai junto na versão nova. A página manda o `id` de um disco da lista do sistema, nunca um caminho.
 */
import { ErroBaixar, ErroManifesto, gravarEscolha, ITEM_WRITER_OS, lerEscolha, levarParaAMidia, midiasComAtualizacoes, type GuardaDeChaves, type LevarParaAMidia } from '@ekfrase/atualizacoes';
import type { ErroDeLevar, EstadoDeLevar } from '@ekfrase/writer-nucleo';
import type { Sistema } from '../motor/sistema.ts';
import { PREFIXO_OS } from './atualizacoes-os.ts';

export interface OpcoesDeLevar {
  sistema: Pick<Sistema, 'discos' | 'montar'>;
  guarda: GuardaDeChaves;
  buscar: LevarParaAMidia['buscar'];
  api?: string;
  /** Como baixar os arquivos grandes (na casca, num processo à parte). */
  baixar?: LevarParaAMidia['baixar'];
  aoMudar: (e: EstadoDeLevar) => void;
}

const PARADO: EstadoDeLevar = { situacao: 'parado', disco: null, versao: null, feito: 0, total: 0, erro: null };

function erroDe(e: unknown): ErroDeLevar {
  if (e instanceof ErroBaixar) return e.codigo === 'sem-espaco' ? 'sem-espaco' : 'sem-rede';
  if (e instanceof ErroManifesto) return 'lacre';
  return (e as NodeJS.ErrnoException | null)?.code === 'ENOSPC' ? 'sem-espaco' : 'falhou';
}

export class LevarAOutro {
  readonly #o: OpcoesDeLevar;
  #e: EstadoDeLevar = PARADO;
  #parar: AbortController | null = null;
  #avisou = 0;

  constructor(o: OpcoesDeLevar) {
    this.#o = o;
  }

  estado(): EstadoDeLevar {
    return { ...this.#e };
  }

  /** Começa a gravar no disco `id`; o andamento vai pelo `aoMudar`. Com outra indo, nada muda. */
  comecar(id: unknown): EstadoDeLevar {
    if (!this.#parar && typeof id === 'string') void this.#levar(id);
    return this.estado();
  }

  /** Para no meio: o que já veio fica na mídia e continua na próxima vez. */
  parar(): EstadoDeLevar {
    this.#parar?.abort();
    return this.estado();
  }

  async #levar(id: string): Promise<void> {
    const parar = new AbortController();
    this.#parar = parar;
    this.#mudar({ ...PARADO, situacao: 'levando', disco: id });
    try {
      const disco = (await this.#o.sistema.discos()).find((d) => d.id === id);
      const raiz = disco && (disco.montado ?? (await this.#o.sistema.montar(disco.id)));
      if (!raiz) throw new Error('o disco não está ligado');
      const jaTinha = midiasComAtualizacoes([raiz]).length > 0;
      const antes = jaTinha ? lerEscolha(raiz) : [];
      const itens = [ITEM_WRITER_OS, ...antes.filter((i) => i !== ITEM_WRITER_OS)];
      if (!antes.includes(ITEM_WRITER_OS)) gravarEscolha(raiz, itens);
      const { levados } = await levarParaAMidia({
        raiz,
        itens,
        prefixos: [PREFIXO_OS],
        rapido: true,
        sinal: parar.signal,
        buscar: this.#o.buscar,
        guarda: this.#o.guarda,
        ...(this.#o.api ? { api: this.#o.api } : {}),
        ...(this.#o.baixar ? { baixar: this.#o.baixar } : {}),
        aoComecar: ({ versao }) => this.#mudar({ versao }),
        aoAndar: ({ versao }, feito, total) => this.#mudar({ versao, feito, total }, feito < total),
      });
      this.#mudar({ situacao: 'pronto', versao: levados[0]?.versao ?? null });
    } catch (e) {
      this.#mudar(parar.signal.aborted ? PARADO : { situacao: 'erro', erro: erroDe(e) });
    } finally {
      this.#parar = null;
    }
  }

  /** Durante o download, no máximo duas vezes por segundo. */
  #mudar(m: Partial<EstadoDeLevar>, andando = false): void {
    this.#e = { ...this.#e, ...m };
    if (andando && Date.now() - this.#avisou < 500) return;
    this.#avisou = Date.now();
    this.#o.aoMudar(this.estado());
  }
}
