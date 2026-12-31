// SPDX-License-Identifier: MPL-2.0

/** O contrato entre a página do Gravador e o processo principal (o preload põe em `window.gravador`). */
import type { EstadoDoAtualizador, ModoAtualizacoes } from '@ekfrase/atualizacoes';
import { SEGUNDOS_PARA_REINICIAR, type InfoComputador } from './nucleo/computador-regras.ts';

export type { EstadoDoAtualizador, ModoAtualizacoes };
import type { Recusa } from './nucleo/discos.ts';

export type { InfoComputador };
export { SEGUNDOS_PARA_REINICIAR };

export interface DiscoNaTela {
  id: string;
  nome: string;
  tamanho: number;
  tipo: 'pendrive' | 'externo';
  setor: number;
  recusa: Recusa | null;
  writerOS: boolean;
  /** Para mostrar antes de apagar. */
  conteudo: { particoes: number; usado: number | null; rotulos: string[] };
}

/** `daMidia`: a imagem está numa mídia USB ligada e não precisa ser baixada. */
export type InfoLancamento = { ok: true; versao: string; tamanho: number; daMidia: boolean } | { ok: false; erro: 'sem-release' | 'sem-rede' };

export type ImagemEscolhida = { ok: true; arquivo: string; nome: string; lacre: 'ekfrase' | 'ausente'; comentario: string | null } | { ok: false; erro: string } | null;

export type FaseTela = 'baixar' | 'conferir-imagem' | 'permissao' | 'conferir' | 'preparar' | 'gravar' | 'verificar' | 'dados' | 'pronto' | 'computador';

export interface Progresso {
  fase: FaseTela;
  feito?: number | undefined;
  total?: number | undefined;
  /** Na fase `baixar`: a imagem está vindo de uma mídia ligada, e não da internet. */
  daMidia?: boolean | undefined;
  /** Na fase `computador`: `preparar`, `copiar`, `entrada`, `remover`, `devolver`. */
  etapa?: string | undefined;
}

/** O que o preparar deste computador deu (depois de gravar o pendrive). */
export type ResultadoPreparar = { ok: true; livre: number } | { ok: false; erro: string; maximo?: number };

export type ResultadoRemover = { ok: true; copiado: string | null; espaco: 'devolvido' | 'solto' } | { ok: false; erro: string; detalhe?: string };

/** "Reiniciar no Writer OS": `segundos` = o tempo que a pessoa tem para cancelar. */
export type ResultadoReiniciar = { ok: true; segundos: number } | { ok: false; erro: string; detalhe?: string };

/** Atalho "Reiniciar no Writer OS" na área de trabalho do Windows. */
export type ResultadoAtalho = { ok: true; caminho: string } | { ok: false; erro: string; detalhe?: string };

export interface PedidoGravar {
  modo: 'criar' | 'atualizar';
  disco: string;
  /** O nome do disco, como a pessoa digitou (o processo principal confere de novo). */
  confirmacao: string;
  origem: 'release' | 'arquivo';
  /** Sem o lacre: a pessoa leu o aviso vermelho e digitou a frase. */
  semLacreConfirmado: boolean;
  /** Limite da EKFRASE-DADOS, em GB (null = o resto do disco). */
  limiteGb: number | null;
  /** "Também preparar este computador" (PLANO §8c): o espaço do Writer OS, em GB (8, 16 ou 32); null = não. */
  prepararGb?: number | null;
}

export type ResultadoGravar = { ok: true; dados: string | null; preparar?: ResultadoPreparar } | { ok: false; erro: string; detalhe?: string };

export interface PonteGravador {
  estado(): Promise<{ versao: string; plataforma: string; simulado: boolean }>;
  /** O disco deste computador (só no Windows): para preparar ou remover o Writer OS. */
  computador(): Promise<InfoComputador>;
  /** Remove o Writer OS deste computador; `copiar` = os textos vão antes para os Documentos. */
  remover(copiar: boolean): Promise<ResultadoRemover>;
  /** Reinicia o computador ligando no Writer OS (um UAC; depois `shutdown /r /t 5`). */
  reiniciar(): Promise<ResultadoReiniciar>;
  /** Cancela o reinício que `reiniciar` começou (`shutdown /a`). */
  cancelarReinicio(): Promise<{ ok: boolean }>;
  /** Cria na área de trabalho do Windows o atalho "Reiniciar no Writer OS" (lê a entrada do firmware com UAC). */
  criarAtalho(op: { nome: string; descricao: string }): Promise<ResultadoAtalho>;
  discos(): Promise<DiscoNaTela[]>;
  lancamento(): Promise<InfoLancamento>;
  escolherImagem(): Promise<ImagemEscolhida>;
  gravar(p: PedidoGravar): Promise<ResultadoGravar>;
  cancelar(): Promise<void>;
  ejetar(disco: string): Promise<{ ok: boolean; erro?: string }>;
  aoProgresso(f: (p: Progresso) => void): () => void;
  aoTentarFechar(f: () => void): () => void;
  /** As atualizações do próprio Gravador (U2): `null` = este Gravador não se atualiza (o `npm run gravador`). */
  atualizacoes: AtualizacoesDoGravador;
}

export interface AtualizacoesDoGravador {
  estado(): Promise<EstadoDoAtualizador | null>;
  procurar(): Promise<EstadoDoAtualizador | null>;
  instalar(): Promise<EstadoDoAtualizador | null>;
  usarModo(m: ModoAtualizacoes): Promise<EstadoDoAtualizador | null>;
  aoMudar(f: (e: EstadoDoAtualizador) => void): () => void;
}

/** O nome do disco como a pessoa digita: sem diferença de maiúsculas e espaços. */
export const nomeNormalizado = (s: string): string => s.normalize('NFC').trim().replace(/\s+/g, ' ').toLocaleLowerCase('pt-BR');
