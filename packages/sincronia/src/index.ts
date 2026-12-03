// SPDX-License-Identifier: MPL-2.0

/**
 * @ekfrase/sincronia — os documentos da família Ekfrase em Yjs (`docs/ARQUITETURA.md` §6, etapa X3). O formato do
 * envelope, para quem fizer uma implementação em outra linguagem: `docs/protocolo/envelopes/README.md`.
 */
export { canalDoNavegador, Lider, nomeDasAbas, type CanalDeAbas, type MensagemDeAba, type Travas } from './abas.ts';
export {
  ArmazemComum,
  ArmazemMemoria,
  fronteiraDe,
  Memoria,
  type Armazem,
  type FiltroDeRegistros,
  type Gravou,
  type InfoDoDocumento,
  type Exclusoes,
  type Lacuna,
  type MarcoDeBase,
  type MotivoSemCobertura,
  type Prova,
  type MotivoDaVersao,
  type Pedaco,
  type Registro,
  type Transacao,
  type Versao,
  type VersaoComEstado,
} from './armazem.ts';
export { ArmazemIndexedDB, nomeDoBancoDeDocs } from './armazem-idb.ts';
export { ArmazemPelaPonte, ehMetodoDocs, METODOS_DOCS, servirArmazemDeDocs, type CanalDeDocs, type MetodoDocs, type RespostaDocs } from './armazem-ponte.ts';
export { ArmazemSQL, ESQUEMA_SQL, type BancoSQL, type LinhaSQL, type ValorSQL } from './armazem-sql.ts';
export { Documento, ErroDeSincronia, Y, type MotivoDaRecusa, type OpcoesDoDocumento, type Recebido } from './documento.ts';
export {
  abrirConteudo,
  clienteDe,
  conferirEnvelope,
  CONTEUDO_MAXIMO,
  CONTEXTO_ENVELOPE,
  ENVELOPE_MAXIMO,
  idDoEnvelope,
  lerConteudoDeBase,
  lerConteudoDeMudanca,
  lerConteudoDePresenca,
  lerEnvelope,
  montarConteudoDeBase,
  montarConteudoDeMudanca,
  montarConteudoDePresenca,
  montarEnvelope,
  SESSAO_BYTES,
  TIPOS,
  vinculoDe,
  VERSAO_DO_ENVELOPE,
  type CabecalhoDoEnvelope,
  type ConteudoDeBase,
  type Envelope,
  type Marco,
  type MontarEnvelope,
  type TipoDeEnvelope,
  type Vinculo,
} from './envelope.ts';
export {
  ACOES_DE_MEMBROS,
  cabeNoRegistro,
  chaveiroDoEspaco,
  codigoDoSegredo,
  CONTEXTO_MEMBROS,
  ENTRADAS_MAXIMO,
  entregarEpoca,
  entregarParaMim,
  escreverLink,
  idDaEntrada,
  lerEntrada,
  lerLink,
  lerRegistro,
  membrosSemAChave,
  montarEntrada,
  nomeDoEspacoDe,
  novoSegredoDeConvite,
  PAPEIS_DE_CONVITE,
  papelNoEspaco,
  preencherChaveiro,
  PorteiroDoEspaco,
  type AcaoDeMembros,
  type Assinante,
  type CamposDaEntrada,
  type ConviteDoEspaco,
  type EntradaDeMembros,
  type Entrega,
  type ErroDosMembros,
  type EstadoDosMembros,
  type LinkDoConvite,
  type MembroDoEspaco,
  type RegistroLido,
} from './membros.ts';
export { PAPEIS, PAPEIS_QUE_ESCREVEM, PAPEIS_QUE_FAZEM_BASE, PorteiroSimples, type AparelhoDoPorteiro, type ConflitoDeAparelho, type Papel, type Porteiro } from './porteiro.ts';
export { clientesDoAviso, NOME_NA_PRESENCA, paraATela, Presenca, PRESENCA_MAXIMA, type OpcoesDaPresenca, type ParaATela, type Presente } from './presenca.ts';
