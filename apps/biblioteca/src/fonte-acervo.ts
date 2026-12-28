// SPDX-License-Identifier: MPL-2.0

/**
 * Contrato de acesso ao acervo offline/remoto da Biblioteca do Ekfrase.
 *
 * No navegador web, `fonteDesktop()` devolve `null` (os livros vêm direto do servidor HTTP).
 * No Ekfrase Desktop, `window.ekfraseBibliotecaDesktop` (exposto apenas a `app://biblioteca/`)
 * implementa `FonteDeAcervo` falando com o processo principal do Motor — hoje sobre a nuvem
 * escolhida no Desktop (`transporte: 'nuvem'`), já desenhado para acoplar uma fonte P2P futura
 * (`transporte: 'p2p'`) sem trocar a interface da Biblioteca.
 */
import type { FormatoLivro, Livro } from '@ekfrase/interface';

export type ModoAtualizacaoLivro = 'substituir' | 'manter-antiga';

export interface LivroBaixadoLocal {
  readonly id: string;
  readonly titulo: string;
  readonly pastaLivro: string;
  readonly versaoHash: string;
  readonly baixadoEm: string;
  readonly formatos: readonly FormatoLivro[];
}

export interface AtualizacaoDeLivro {
  readonly id: string;
  readonly titulo: string;
  readonly versaoLocal: string;
  readonly versaoNuvem: string;
  readonly tamanhoTotal: number;
}

export interface EstadoBibliotecaDesktop {
  readonly transporte: 'nuvem' | 'p2p';
  readonly pasta: string | null;
  readonly atualizadoEm: string | null;
  readonly baixados: readonly LivroBaixadoLocal[];
  readonly atualizacoes: readonly AtualizacaoDeLivro[];
}

export interface AndamentoDownloadDesktop {
  readonly id: string;
  readonly titulo: string;
  readonly feitos: number;
  readonly total: number;
  readonly fase: 'baixando' | 'concluido' | 'erro';
}

export interface ResultadoSincroniaDesktop {
  readonly ok: boolean;
  readonly catalogo?: readonly Livro[];
  readonly estado?: EstadoBibliotecaDesktop;
  readonly erro?: string;
}

export interface ResultadoDownloadDesktop {
  readonly ok: boolean;
  readonly baixados: readonly string[];
  readonly estado?: EstadoBibliotecaDesktop;
  readonly erro?: string;
}

export interface FonteDeAcervo {
  readonly transporte: 'nuvem' | 'p2p';
  estadoLocal(): Promise<EstadoBibliotecaDesktop>;
  sincronizarCatalogo(): Promise<ResultadoSincroniaDesktop>;
  escolherPasta(): Promise<{ readonly ok: boolean; readonly pasta: string | null; readonly estado?: EstadoBibliotecaDesktop }>;
  baixarLivros(ids: readonly string[], modo?: ModoAtualizacaoLivro): Promise<ResultadoDownloadDesktop>;
  abrirPasta(livroId?: string): Promise<boolean>;
  abrirArquivo(livroId: string, formato: FormatoLivro): Promise<boolean>;
  aoAndar(f: (a: AndamentoDownloadDesktop) => void): () => void;
}

declare global {
  interface Window {
    ekfraseBibliotecaDesktop?: FonteDeAcervo;
  }
}

export function fonteDesktop(): FonteDeAcervo | null {
  return typeof window !== 'undefined' && window.ekfraseBibliotecaDesktop ? window.ekfraseBibliotecaDesktop : null;
}

export function formatarTamanho(bytes: number | undefined): string {
  if (!bytes || bytes <= 0) return '0 KB';
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1).replace('.', ',')} MB`;
}
