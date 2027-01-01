// SPDX-License-Identifier: MPL-2.0

/**
 * SINCRONIZAR PELO DESKTOP LEVA TUDO (M1d, 31/12/2026; `docs/ARQUITETURA.md` §7.6.1): o que a página de cada app, o castelo e o processo
 * principal do Ekfrase Desktop dizem uns aos outros. Sem tela e sem nada pesado, porque o processo principal também importa daqui
 * (`sistema/motor/src/troca-de-todos.ts`).
 *
 * O castelo pede que todos os apps instalados troquem com uma mídia. O processo principal passa o pedido a cada app, um por vez, e abre
 * escondido o que está fechado. Cada app troca o que é dele, com as chaves dele, e conta só o que aconteceu: a situação e quantas coisas
 * foram e vieram. Nenhum texto, nome de arquivo ou chave passa por aqui.
 */

/** Os apps que guardam documentos no núcleo e se oferecem à troca, na ordem da fila: o Writer grava também as notas, e o Notas lê em seguida. */
export const APPS_DA_TROCA = ['writer', 'notas', 'maker', 'biblioteca'] as const;

/** Os dados que a página de cada app leva: o Writer também tem notas dentro dele (são as que o Writer OS usa). */
export const dadosDoApp = (app: string): readonly string[] => (app === 'writer' ? ['writer', 'notas'] : [app]);

/** `sozinha` = só o que mudou. `levar` = grava de novo, com tudo. `trazer` = lê de novo o que já leu. */
export type ModoDaTroca = 'sozinha' | 'levar' | 'trazer';

export interface PedidoDeTroca {
  readonly n: number;
  readonly midia: string;
  readonly modo: ModoDaTroca;
}

/** Como a troca de um app acabou, dito pela página dele. `sem-conta` = ninguém entrou neste app. `sem-chaves` = entrou, e as chaves não estão neste aparelho. */
export type FimNoApp = 'pronto' | 'sem-conta' | 'sem-chaves' | 'sem-espaco' | 'falhou' | 'este_saiu';

/** Quantas coisas que a pessoa reconhece, por tipo de dado (`{ notas: 3 }`). */
export type Contagem = Readonly<Record<string, number>>;

export interface RelatoDoApp {
  /** O pedido a que isto responde; `null` = o app aberto trocou sozinho. */
  readonly n: number | null;
  readonly midia: string;
  readonly situacao: 'trocando' | FimNoApp;
  readonly foi: Contagem;
  readonly veio: Contagem;
  /** O endereço da pessoa da conta deste app: cada app do Desktop tem a sua (DEC-P099). */
  readonly pessoa: string | null;
  /** O app está fechando, e nada muda nele depois disto. */
  readonly ultimo?: boolean;
}

/**
 * `espera` = na fila. `trancado` = o Writer está com a senha da pasta. `sem-pasta` = a pasta dos textos do Writer não foi achada.
 * `sem-resposta` = o app abriu e não respondeu. `parou` = a pessoa mandou parar, ou a mídia saiu antes.
 */
export type SituacaoDoApp = 'espera' | 'trocando' | FimNoApp | 'trancado' | 'sem-pasta' | 'sem-resposta' | 'parou';

export interface LinhaDoApp {
  readonly app: string;
  readonly situacao: SituacaoDoApp;
  /** A janela do app está na tela. */
  readonly aberto: boolean;
  readonly foi: Contagem;
  readonly veio: Contagem;
  readonly pessoa: string | null;
}

/** O que o processo principal conta ao castelo sobre uma mídia. */
export interface TrocaNaMidia {
  readonly midia: string;
  readonly nome: string;
  /** Ela foi tirada antes de acabar: a linha fica para dizer o que faltou. */
  readonly saiu: boolean;
  readonly apps: readonly LinhaDoApp[];
}

/** `window.ekfraseMotor`, na parte da troca: só o castelo a tem, e o Desktop de antes da 0.1.38 não. */
export interface PonteDeTodos {
  /** Pede a troca a todos os apps instalados. Volta com a fila feita; `false` = a mídia não está mais ligada. */
  trocarTodos(midia: string, modo: ModoDaTroca): Promise<boolean>;
  /** A senha da pasta do Writer, para esta vez. */
  trocarWriter(midia: string, senha: string): Promise<{ readonly ok: true } | { readonly ok: false; readonly erro: ErroDaSenhaDoWriter }>;
  pararTroca(midia: string): Promise<unknown>;
  trocaDeTodos(): Promise<readonly TrocaNaMidia[]>;
  aoMudarTrocaDeTodos(f: (estado: readonly TrocaNaMidia[]) => void): () => void;
  /** Abre a janela de um app instalado, na entrada dele ou no endereço pedido. */
  abrir(app: string, caminho?: string): Promise<unknown>;
}

/** O Writer trancado: a senha não abriu. `aberto` = a janela do Writer está na tela, e é nela que se digita. */
export type ErroDaSenhaDoWriter = 'senha' | 'em-uso' | 'pasta' | 'nao-abre' | 'aberto' | 'midia';
