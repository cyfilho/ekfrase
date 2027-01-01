// SPDX-License-Identifier: MPL-2.0

/**
 * @ekfrase/transporte — os caminhos dos documentos da família Ekfrase (`docs/ARQUITETURA.md` §7, etapa X4). A
 * especificação, para quem fizer uma implementação em outra linguagem: `docs/protocolo/transporte/README.md`.
 */
export { TransporteAparelho } from './aparelho.ts';
export { enderecoDoServidor, LigacaoAoVivo, type OpcoesDaLigacaoAoVivo, type OuvinteDaLigacao, type SituacaoDaLigacao, type UsoDaLigacao } from './ao-vivo.ts';
export { entrarNaRede, type OpcoesDoBalcao, type PedidoDeEntradaNaRede } from './balcao.ts';
export { ehDaNuvem, REDE, type CaminhoDaNuvem } from './caminhos.ts';
export { CODIGOS_DO_FIO, FioCifrado, prologoDoFio, TEMPOS_DO_FIO, VERSAO_DO_FIO, type FimDoFio, type OpcoesDoFio, type Soquete, type TemposDoFio } from './fio.ts';
export { ApertoDeMao, CifraDoNoise, ErroDoNoise, MENSAGEM_DO_NOISE, novoParX25519, SOBRA_DO_NOISE, type OpcoesDoAperto, type PadraoDoNoise, type ParX25519 } from './noise.ts';
export { escreverRecado, ESPACOS_OUVIDOS, lerRecado, type MetodoDoPedido, type Recado } from './recados.ts';
export { soqueteWeb } from './soquete-web.ts';
export { espacoDaPessoa, nomeDoEspaco, novoEspaco, type Espaco } from './espaco.ts';
export {
  assinaturaDoPacote,
  CAIXA_DA_CONTA,
  CONTEXTO_PACOTE,
  FORMATO_DO_PACOTE,
  ARQUIVOS_NO_PACOTE,
  lerPacote,
  montarPacote,
  nomeDoPacote,
  PACOTE_MAXIMO,
  TransportePacote,
  VERSAO_DO_PACOTE,
  type CaixasDoPacote,
  type ContaNoPacote,
  type DaPessoaNoPacote,
  type EspacoNoPacote,
  type ErroDoPacote,
  type MontarPacote,
  type PacoteLido,
  type Vetores,
} from './pacote.ts';
export { gravarPedidoDeEntrada, gravarRespostaDeEntrada, nomeDaResposta, nomeDoPedido, oQueEh, type ArquivoDaMidia } from './entrada.ts';
export { appDeUmSincronizador, juntarNumApp, levarTudo, marcaDoApp, trazerTudo, type AppNaMidia, type DocNaMidia, type LevarTudo, type TrouxeTudo } from './midia.ts';
export { bytesDaLista, juntarParte, lerListaDoEspaco, listaDosBytes, pontaDaLista, type ListaDoEspaco, type ParteDaLista, type PontaDaLista } from './lista.ts';
export {
  lerMensagem,
  ligacaoNaMemoria,
  mensagemEnvelopes,
  mensagemMinhaLista,
  mensagensLista,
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
export { Sincronizador, type Aplicado, type AvisoDaRede, type CaminhoNoEstado, type CicloNaRede, type EstadoDaRede, type Levar, type OpcoesDasBases, type OpcoesDasListas, type OpcoesDoAplicar, type OpcoesDoSincronizador, type Trouxe } from './sincronizador.ts';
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
