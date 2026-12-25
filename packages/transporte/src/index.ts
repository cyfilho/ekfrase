// SPDX-License-Identifier: MPL-2.0

/**
 * @ekfrase/transporte — os caminhos dos documentos da família Ekfrase (`docs/ARQUITETURA.md` §7, etapa X4). A
 * especificação, para quem fizer uma implementação em outra linguagem: `docs/protocolo/transporte/README.md`.
 */
export { TransporteAparelho } from './aparelho.ts';
export { espacoDaPessoa, nomeDoEspaco, novoEspaco, type Espaco } from './espaco.ts';
export {
  assinaturaDoPacote,
  CONTEXTO_PACOTE,
  FORMATO_DO_PACOTE,
  ARQUIVOS_NO_PACOTE,
  lerPacote,
  montarPacote,
  nomeDoPacote,
  PACOTE_MAXIMO,
  TransportePacote,
  VERSAO_DO_PACOTE,
  type EspacoNoPacote,
  type ErroDoPacote,
  type MontarPacote,
  type PacoteLido,
} from './pacote.ts';
export {
  lerMensagem,
  ligacaoNaMemoria,
  mensagemEnvelopes,
  mensagemTenho,
  mensagemTenhoPedaco,
  mensagensTenho,
  PEDACOS_DO_TENHO,
  soAPessoa,
  TransportePar,
  type CanalBruto,
  type LigacaoNaMemoria,
  type MensagemDoPar,
  type OpcoesDaLigacao,
  type OpcoesDoPar,
  type OutroLado,
} from './par.ts';
export { lembrancaNaMemoria, nuvemDoEspaco, resumoDoServidor, TransportePonte, type Lembranca, type OpcoesDaPonte, type PedirAPonte, type ProgressoDaPonte, type RespostaDaPonte } from './ponte.ts';
export { Sincronizador, type AvisoDaRede, type CaminhoNoEstado, type CicloNaRede, type EstadoDaRede, type Levar, type OpcoesDasBases, type OpcoesDoSincronizador, type Trouxe } from './sincronizador.ts';
export {
  baixouTudo,
  esperarBaixar,
  faltaAqui,
  faltaNoOutro,
  foiRevogado,
  intervalosDe,
  intervalosDoServidor,
  juntarResumos,
  lerResumo,
  NUMEROS_POR_APARELHO,
  resumoDoArmazem,
  RESUMO_VAZIO,
  subiuTudo,
  temNoResumo,
  type Intervalo,
  type OpcoesDoBaixar,
  type Resumo,
  type ResumoDaNuvem,
  type ResumoDoDoc,
} from './troca.ts';
export {
  Avisos,
  BANDA_ESTREITA,
  cabe,
  desligado,
  ligado,
  SEM_LIMITE,
  type Capacidade,
  type Chegada,
  type Fonte,
  type Limite,
  type PorqueDoTransporte,
  type Definitivo,
  type Recusa,
  type Transporte,
} from './transporte.ts';
export {
  ESPERAS_DO_ANUNCIADO,
  ficarEmDia,
  NOS_DOIS_SENTIDOS,
  Visitas,
  type EmDia,
  type OpcoesDasVisitas,
  type OpcoesDoFicarEmDia,
  type Sentido,
} from './visitas.ts';
