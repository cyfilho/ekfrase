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
import { acervo, type FormatoLivro, type Livro } from '@ekfrase/interface';

export type ModoAtualizacaoLivro = 'substituir' | 'manter-antiga';

export interface SelecaoArquivosLivro {
  /** Incluir os arquivos internos de leitura no aplicativo (capítulos JSON, imagens, dados de livro-app). */
  readonly leitor?: boolean;
  /** Formatos legíveis a baixar na pasta do livro (ex.: `['md']`, `['epub', 'pdf', 'txt', 'md']`). */
  readonly formatos?: readonly FormatoLivro[];
}

export interface LivroBaixadoLocal {
  readonly id: string;
  readonly titulo: string;
  readonly pastaLivro: string;
  readonly versaoHash: string;
  readonly baixadoEm: string;
  /** Formatos legíveis presentes na pasta local neste momento (verificados no disco). */
  readonly formatos: readonly FormatoLivro[];
  /** Formatos que tinham sido baixados, mas não foram mais encontrados na pasta local. */
  readonly formatosAusentes?: readonly FormatoLivro[];
  /** Todos os arquivos internos do leitor/livro-app existem no disco? */
  readonly leitorPresente?: boolean;
  /** O leitor interno tinha sido baixado, mas algum arquivo sumiu do disco? */
  readonly leitorAusente?: boolean;
  /** Algum arquivo já baixado deste livro sumiu da pasta local? */
  readonly temAusentes?: boolean;
}

export interface LivroAusenteLocal {
  readonly id: string;
  readonly titulo: string;
  readonly formatosAusentes: readonly FormatoLivro[];
  readonly leitorAusente: boolean;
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
  readonly ausentesNoDisco?: readonly LivroAusenteLocal[];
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

export interface ResultadoExclusaoDesktop {
  readonly ok: boolean;
  readonly excluidos: number;
  readonly estado?: EstadoBibliotecaDesktop;
  readonly erro?: string;
}

export interface FonteDeAcervo {
  readonly transporte: 'nuvem' | 'p2p';
  estadoLocal(): Promise<EstadoBibliotecaDesktop>;
  sincronizarCatalogo(): Promise<ResultadoSincroniaDesktop>;
  escolherPasta(): Promise<{ readonly ok: boolean; readonly pasta: string | null; readonly estado?: EstadoBibliotecaDesktop }>;
  baixarLivros(
    ids: readonly string[],
    modo?: ModoAtualizacaoLivro,
    selecao?: Readonly<Record<string, SelecaoArquivosLivro>>,
  ): Promise<ResultadoDownloadDesktop>;
  excluirArquivos?(livroId: string, selecao: SelecaoArquivosLivro): Promise<ResultadoExclusaoDesktop>;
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

export interface GrupoFormatoLivro {
  readonly formato: FormatoLivro;
  readonly quantidade: number;
  readonly bytes: number;
}

export interface ResumoPacoteLivro {
  readonly leitor: { readonly quantidade: number; readonly bytes: number };
  readonly formatos: readonly GrupoFormatoLivro[];
  readonly porFormato: Readonly<Partial<Record<FormatoLivro, GrupoFormatoLivro>>>;
}

const FORMATOS_SET = new Set<string>(acervo.FORMATOS);

/** Agrupa os arquivos do `pacoteOffline` de um livro entre leitor interno e cada formato legível (EPUB/PDF/DOCX/TXT/MD). */
export function resumirArquivosDoLivro(livro: Pick<Livro, 'pacoteOffline'>): ResumoPacoteLivro {
  let leitorQtd = 0;
  let leitorBytes = 0;
  const cont = new Map<FormatoLivro, { quantidade: number; bytes: number }>();

  for (const arq of livro.pacoteOffline ?? []) {
    const ext = arq.salvarComo ? arq.salvarComo.split('.').pop()?.toLowerCase() : undefined;
    if (ext && FORMATOS_SET.has(ext)) {
      const f = ext as FormatoLivro;
      const atual = cont.get(f) ?? { quantidade: 0, bytes: 0 };
      cont.set(f, { quantidade: atual.quantidade + 1, bytes: atual.bytes + arq.bytes });
    } else {
      leitorQtd += 1;
      leitorBytes += arq.bytes;
    }
  }

  const formatos: GrupoFormatoLivro[] = [];
  const porFormato: Partial<Record<FormatoLivro, GrupoFormatoLivro>> = {};
  for (const f of acervo.FORMATOS) {
    const g = cont.get(f);
    if (!g) continue;
    const grupo: GrupoFormatoLivro = { formato: f, quantidade: g.quantidade, bytes: g.bytes };
    formatos.push(grupo);
    porFormato[f] = grupo;
  }

  return {
    leitor: { quantidade: leitorQtd, bytes: leitorBytes },
    formatos,
    porFormato,
  };
}
