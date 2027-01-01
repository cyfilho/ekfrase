// SPDX-License-Identifier: MPL-2.0

/**
 * O WRITER NO NÚCLEO (X8-1; `docs/writer/PLANO.md` §14). A `EscritaNoNucleo` tem os MESMOS métodos e devolve os MESMOS tipos
 * da `Escrita` (`dominio.ts`), mas por cima dos documentos do `@ekfrase/sincronia`, cifrados de ponta a ponta. Sem tela e
 * sem o navegador: o que é do navegador (o armazém, a ponte, as travas) chega pelas `DependenciasDoWriter`.
 *
 * - **A ESTANTE** (`writer-estante`): o documento-índice só da pessoa (id, espaço e chaves das gerações, `indiceDaPessoa(g1,
 *   'writer')`). Em `historias`, o resumo de cada história (os campos da ficha, as palavras, `mudou`, `doc` e o espaço dela):
 *   a estante não abre as histórias. Em `migradas[t]`, as histórias que a tentativa `t` da passagem ao núcleo montou; em
 *   `migracao[t]`, a tentativa (o aparelho, quando, o documento das ideias soltas e `feita`). SÓ VALE a tentativa feita
 *   (`tentativa`): o que uma tentativa que caiu deixou fica de fora e é apagado. Em `porCima`, os aparelhos que já puseram
 *   por cima o que tinham do formato de antes.
 * - **AS IDEIAS SOLTAS** num documento `writer-ideias` no espaço da estante (o da tentativa feita).
 * - **CADA HISTÓRIA** é um documento `historia` num espaço só dela (sorteado; as chaves pelas gerações, como os mundos do
 *   Maker: pronto para compartilhar na X9): a `ficha` e os mapas `capitulos`, `cenas` (sem o texto), `personagens` e `ideias`
 *   (as da história). Cada item: id → `Y.Map` com os campos, `apagado` e `_v` (`itens.ts`).
 * - **CADA CENA** tem o texto num documento `cena` (`Y.Text` `texto`), no espaço da história, com as versões (o histórico) só
 *   no aparelho.
 * - **Os ids de tudo continuam os de antes** (a história, o capítulo, a cena, a ideia, o personagem); os documentos têm ids
 *   próprios, sorteados (o item diz qual em `doc`): dois aparelhos nunca escrevem o mesmo documento sem se ver.
 * - **A REDE:** a estante e as ideias ficam ligadas o tempo todo (um `Sincronizador` no espaço da estante); a história aberta
 *   (`ligarHistoria`) também; as outras são visitadas por um passeio de fundo, uma de cada vez (ao ligar e a cada 10 min), e
 *   uma história mexida sem estar ligada é visitada logo depois (o que mudou sobe).
 */
import { FORMATO_RICO, gravarRico, lerRico } from '@ekfrase/rico';
import { Chaveiro, chaveiroDaPessoa, enderecoDe, epocaSeguinte, geracaoDaEpoca, indiceDaPessoa, paraBase64url, publicaDaGeracao, publicasParaJson, type ChavesPublicasJson, type Identidade } from '@ekfrase/identidade';
import {
  abrirConteudo,
  ArmazemMemoria,
  arvoreDaEpoca,
  chaveiroDoEspaco,
  CicloDoEspaco,
  codigoDoSegredo,
  cuidaDaLista,
  docDoEspaco,
  Documento,
  ehDocDoEspaco,
  espacoDoDocDoEspaco,
  ehDoCiclo,
  entregarEscopoParaMim,
  epocaAtualDoEscopo,
  epocaDosRamos,
  ErroDeSincronia,
  escopoDoDoc,
  escreverLinkV2,
  finsValendo,
  guardarPerdidas,
  IndiceDoCiclo,
  juntarMarcos,
  lerCiclo,
  lerEntrada,
  lerEnvelope,
  lerLinkV2,
  lerPerdidas,
  lerRegistro,
  linhasDoMarco,
  membrosSemAChave,
  montarEntradaComArvore,
  montarEntradaV2,
  nomeDasAbas,
  nomeDoEspacoDe,
  novoSegredoDeConvite,
  oQueRefazer,
  PAPEIS_QUE_COMENTAM,
  PAPEIS_QUE_ESCREVEM,
  papelNoEspaco,
  podeVerDoc,
  PorteiroComLista,
  preencherChaveiro,
  primeiraEpocaDosRamos,
  rotacoesPendentes,
  TIPO_DO_INDICE_DO_CICLO,
  Y,
  type AcaoDeMembros,
  type Armazem as ArmazemDeDocs,
  type CamposDaEntrada,
  type CanalDeAbas,
  type ConflitoDeAparelho,
  type EntradaDeMembros,
  type EstadoDosMembros,
  type Lider,
  type LinhaDoMarco,
  type ListaJuntada,
  type Papel,
  type Porteiro,
  type RespostaDaEntrada,
  type Versao,
} from '@ekfrase/sincronia';
import { antecessoresDe, comoLevar, gravarTroca, intocadaDesde, levarTrocas, limposDe, trocasDe, type TrocaDaCena, type ValeACitacao } from './trocas.ts';
import {
  baixouTudo,
  faltaAqui,
  ficarEmDia,
  foiRevogado,
  intervalosDe,
  nomeDoEspaco,
  NOS_DOIS_SENTIDOS,
  novoEspaco,
  REDE,
  resumoDoArmazem,
  Sincronizador,
  subiuTudo,
  TransporteAparelho,
  Visitas,
  type EmDia,
  type Espaco,
  type EstadoDaRede,
  type ListaDoEspaco,
  type AppNaMidia,
  type PorqueDoTransporte,
  type ResumoDaNuvem,
  type Sentido,
  type Transporte,
} from '@ekfrase/transporte';
import { bytesToHex, randomBytes } from '@noble/hashes/utils.js';
import type { Mudanca } from '../armazem.ts';
import { copiaDeConflito, mesclar } from '../conflito.ts';
import {
  camposConfiaveis,
  diaLocal,
  ErroEscrita,
  INTERVALO_DE_VERSAO,
  lugar,
  MAX_VERSOES_POR_CENA,
  type Arvore,
  type DiaDeEscrita,
  type Direcao,
  type DirecaoDaCena,
  type HistoriaCompleta,
  type HistoriaImportada,
  type LugarDaCena,
  type Totais,
} from '../dominio.ts';
import { ehHlc, partesHlc, Relogio } from '../hlc.ts';
import { bemFormado, iguais, padroes, STATUS_CENA, versoesDe, type Campos, type CamposCena, type Capitulo, type Cena, type Colecao, type Dados, type Entidade, type EscritaDia, type Historia, type Ideia, type Personagem, type Registro, type StatusCena, type VersaoCena, type VersoesDeCampo, type Virou } from '../modelo.ts';
import { ehOrdem, porOrdem, variasEntre } from '../ordem.ts';
import { uuidv7 } from '../uuid.ts';
import {
  ancorarTrecho,
  camposDaLapide,
  camposDaMensagemNova,
  camposDaRespostaNova,
  camposDoEstado,
  camposDoFioNovo,
  fioApagado,
  gravarCampos,
  lerFio,
  lerFios,
  lerMensagens,
  marcarComentadores,
  MAX_SUGESTAO,
  MAX_TEXTO_COMENTARIO,
  MAX_TEXTO_MENSAGEM,
  mensagemApagada,
  recolocarFio,
  resolverAncora,
  trocarNaCena,
  type ConferenciaDosComentarios,
  type FioDeComentario,
  type MensagemDaConversa,
  type QuemSela,
  type ResultadoAceitarSugestao,
} from './comentarios.ts';
import {
  camposDoItem,
  cenaRica,
  copiarItem,
  docDaCena,
  docNovoDaCenaComo,
  escritoEmVoltaDoAviso,
  reporAviso,
  docDeCapitulo,
  docDeCenaNoCapitulo,
  docDeCenaSolta,
  docDeComentarios,
  docDeConversa,
  docDePlanejamento,
  docDoEscondido,
  ehDocDeCapitulo,
  ehDocDeCena,
  ehDocDePlanejamento,
  ehDocDoEscondido,
  entidadeDoItem,
  estadoDeTexto,
  FORMATO_DO_ITEM,
  gravarNoItem,
  iniciarCenaRica,
  itemRico,
  levarTexto,
  lugarDoEscondido,
  marcaDoTexto,
  mudarTexto,
  novaTagDeCapitulo,
  novoItem,
  palavrasDe,
  palavrasDoTexto,
  porVersoes,
  tagDerivadaDeCapitulo,
  tagDoCapitulo,
  textoDe,
  textoDoEstado,
  textoNormalizado,
  yDoEstado,
  TIPO_CAPITULO,
  TIPO_CENA,
  TIPO_COMENTARIOS,
  TIPO_CONVERSA,
  TIPO_ESTANTE,
  TIPO_HISTORIA,
  TIPO_IDEIAS_SOLTAS,
  TIPO_LUGAR,
  TIPO_PLANEJAMENTO,
  uuidDerivado,
  versoesDoItem,
} from './itens.ts';
import type { LocalDoAparelho } from './local.ts';
import {
  agruparAlteracoes,
  chavesParaEscopos,
  DIAS_DO_CONVITE,
  entregasParaCapitulo,
  entregasParaEpocaGlobal,
  entregasParaEscopos,
  entregasQueFaltam,
  escondeONome,
  escoposPadrao,
  extrairFragmentoConvite,
  geracaoMaisNova,
  lerListaDaPonte,
  normalizarEscopos,
  papelMostrado,
  type AlteracaoDaHistoria,
  type CapituloComEscopo,
  type CapituloFechadoComLinha,
  type ConviteDaPonte,
  type EventoDoCiclo,
  type FonteDeAlteracoesDoc,
  type Guardado,
  type ListaDaPonte,
  type MembroDaHistoria,
  type MembrosDaHistoria,
  type PapelDeConvite,
  type PessoaPresente,
  type PonteDosMembros,
  type PresencaNaHistoria,
  type PreviaDoConvite,
  type ResumoCompartilhamento,
} from './membros.ts';

const MINUTO = 60_000;
const DIA = 86_400_000;
/** Quantas vezes um resgate espera a cena nova chegar antes de pôr o texto numa cena à parte. */
const TENTATIVAS_DO_RESGATE = 5;
/** Na ideia que ficou solta porque a história dela foi apagada: de qual ela veio. */
const VEIO_DA_HISTORIA = '_veioDe';
const LISTA = 'ekfrase.writer.membros.';
/** O mesmo, com as entradas do ramo que perdeu (X13-6). */
const PERDIDAS = 'ekfrase.writer.membros-perdidas.';

/** No `LocalDoAparelho`: as cópias do que não subiu num capítulo que se fechou (X13-6). */
const COPIAS_DE_CAPITULO = 'copias-de-capitulo';

/** Uma história só da pessoa, com as cenas de um capítulo que se fechou antes de o que ela escreveu subir. */
export interface CopiaDeCapitulo {
  /** A história nova. */
  readonly id: string;
  /** O título da história de onde veio. */
  readonly historia: string;
  readonly capitulo: string;
}

function lerCopiasDeCapitulo(x: unknown): Array<CopiaDeCapitulo & { readonly marca: string; readonly vista: boolean }> {
  return Array.isArray(x) ? (x as Array<CopiaDeCapitulo & { marca: string; vista: boolean }>) : [];
}

type CamposDaLista = Omit<CamposDaEntrada, 'v' | 'arvore'> | null;
/** No cantinho do aparelho: a base do esqueleto desta história já foi feita sem o que foi apagado dele. */
const BASE_LIMPA = 'base-limpa:';
const ENDERECO = /^[0-9a-f]{32}$/;
const DA_HISTORIA = ['capitulos', 'cenas', 'personagens'] as const;
const MAPAS_DA_HISTORIA = ['capitulos', 'cenas', 'personagens', 'ideias'] as const;
type MapaDaHistoria = (typeof MAPAS_DA_HISTORIA)[number];
/** Quem escreve o esqueleto da história (B7): no `historia` o porteiro já o diz; no `k.<tag>.i`, isto. */
const PAPEIS_DO_ESQUELETO: ReadonlySet<Papel> = new Set<Papel>(['dono', 'admin']);

/** Os documentos de cena de uma lista guardada num item (`_anterioresVelhos`); o que vier estragado fica de fora. */
/** O documento dos comentários de uma cena (só na história compartilhada; o UUID de antes não tem). */
function comentariosDe(docCena: string): string | null {
  return ehDocDeCapitulo(docCena) || ehDocDePlanejamento(docCena) ? docDeComentarios(docCena) : null;
}

/** O documento já acabou (outro aparelho o trocou ou apagou antes): não há mais o que encerrar. Os outros erros seguem. */
function aceitarFim(e: unknown): void {
  if (!(e instanceof ErroDeSincronia && e.codigo === 'fim')) throw e;
}

const textoDoCampo = (v: unknown): string => (typeof v === 'string' ? v : '');

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export interface DependenciasDoWriter {
  /** O endereço da pessoa. */
  readonly pessoa: string;
  /** O par deste aparelho (assina os envelopes). */
  readonly identidade: Identidade;
  /** As gerações da chave de caixa que este aparelho tem (sem conta: as de uma identidade só deste aparelho). */
  readonly geracoes: () => ReadonlyMap<number, Uint8Array>;
  /** O armazém dos documentos (o mesmo do Notas e do Maker: `ekfrase-docs:<pessoa>`). */
  readonly armazem: ArmazemDeDocs;
  /** O porteiro da conta: os aparelhos da própria pessoa. */
  readonly porteiro: Porteiro;
  readonly canal: CanalDeAbas | null;
  /** Os caminhos de fora de um sincronizador novo (no navegador, a ponte com o `grava`; sem conta, nenhum). */
  readonly caminhos: () => Transporte[];
  /** A trava de líder entre as abas; `null` = esta aba sozinha. */
  readonly lider: (nome: string) => Lider | null;
  /** O que a nuvem tem de um espaço (`docs/fronteira`); `null` = sem resposta. Sem isto, não há nuvem para conferir. */
  readonly nuvem?: (espaco: Espaco) => Promise<ResumoDaNuvem | null>;
  /** Apaga um espaço na nuvem (`docs/apagar`; o que uma tentativa que caiu deixou). */
  readonly apagarEspaco?: (espaco: string) => Promise<boolean>;
  /** Apaga um documento de um espaço na nuvem (`docs/apagar` com `doc`). */
  readonly apagarDoc?: (espaco: string, doc: string) => Promise<boolean>;
  /** O que fica só neste aparelho: a meta do dia, a escrita de cada dia (`local.ts`). */
  readonly local: LocalDoAparelho;
  /** O `dono` das entidades (como no Writer de hoje: o id da conta, ou `local`). */
  readonly dono: string;
  readonly conflitos?: () => readonly ConflitoDeAparelho[];
  readonly agora?: () => number;
  /** O dia (`AAAA-MM-DD`) de um instante, no fuso do aparelho. */
  readonly dia?: (ms: number) => string;
  /** Quantas cenas ficam abertas na memória, fora as que a tela abriu (30). */
  readonly cenasAbertasMax?: number;
  /** De quanto em quanto tempo o passeio de fundo visita as histórias (10 min; 0 = só quando pedido). */
  readonly passeioACada?: number;
  /** Quanto esperar a nuvem dizer que tem tudo (ou que este aparelho tem tudo dela) num espaço (60 s). */
  readonly esperaDaNuvem?: number;
  /** De quanto em quanto tempo perguntar à nuvem enquanto espera (500 ms). */
  readonly perguntarACada?: number;
  /** As públicas da pessoa (vão na entrada `dono` e no `aceita` da lista de membros). */
  readonly publicas?: ChavesPublicasJson;
  /** O certificado deste aparelho (vai dentro de cada entrada da lista de membros). */
  readonly certificado?: unknown;
  /** As rotas da lista de membros (X9); sem isto, nada de compartilhar. */
  readonly membros?: PonteDosMembros;
  /** Onde guardar a lista de membros para abrir sem internet. */
  readonly guardado?: Guardado;
  /** Intervalo mínimo entre leituras da lista por aparelho desconhecido (ms; 10 s). */
  readonly intervaloDaLista?: number;
  /** De quanto em quanto tempo ler a lista de uma história compartilhada ligada (ms; 60 s; 0 = nunca sozinho). */
  readonly vigiarLista?: number;
  /**
   * A cena nova nasce rica (W1, `docs/writer/PLANO.md` §16.2: o `Y.XmlFragment` `rico`, `meta.formato = 2` e `_formato: 2` no
   * item). Desligado (o padrão) até a W5: nada muda para quem usa. A cena rica que já existe continua rica em qualquer caso.
   */
  readonly rico?: boolean;
  /** O aviso que a cena rica guarda no `Y.Text` para o app antigo (§16.3; no idioma do aparelho, vem do app). */
  readonly avisoDaCenaRica?: string;
  /** Quanto esperar a cena ficar em dia com a nuvem antes de convertê-la (W2; 3 s). Sem resposta, ela espera a próxima vez. */
  readonly esperaDaConversao?: number;
}

export type CodigoDoNucleo =
  | 'sem-geracao'
  | 'sem-migracao'
  | 'fechado'
  | 'sem-rede'
  | 'so-dono'
  | 'so-membro'
  | 'sem-permissao'
  | 'nao-compartilhada'
  | 'link'
  | 'convite'
  | 'proprio'
  | 'recusado'
  | 'muitas-chaves';

/** Erro do núcleo do Writer (o texto vem dos idiomas do app). Os erros de uso continuam `ErroEscrita`. */
export class ErroDoNucleo extends Error {
  readonly codigo: CodigoDoNucleo;
  constructor(codigo: CodigoDoNucleo) {
    super(codigo);
    this.name = 'ErroDoNucleo';
    this.codigo = codigo;
  }
}

/** O que o "por cima" (e a migração) fez. */
export interface ResultadoDeAplicar {
  /** Os ids que entraram novos. */
  readonly novos: string[];
  /** Os ids em que algum campo mudou. */
  readonly mudaram: string[];
  /** As cópias de conflito criadas (cenas novas). */
  readonly copias: string[];
}

/** Uma entidade lida de volta (a conferência). */
export interface Lido {
  readonly colecao: Colecao;
  readonly entidade: Entidade<Colecao>;
  /** As versões de cada campo (o `_v` do item). */
  readonly versoes: VersoesDeCampo;
}

interface Entrada {
  readonly id: string;
  readonly m: Y.Map<unknown>;
  readonly doc: string;
  readonly espaco: Espaco;
  readonly dono: string;
  readonly donoNome: string | null;
  readonly papel: Papel | null;
}

/** O que uma tentativa montou. */
interface Resto {
  readonly historias: readonly Entrada[];
  readonly ideias: string | null;
}

interface HistoriaNaMemoria {
  readonly id: string;
  readonly dono: string;
  readonly doc: Documento;
  /** O ciclo de vida dos documentos desta história (AP-5): apagar, restaurar e trocar passam por ele. */
  readonly ciclo: CicloDoEspaco;
  readonly espaco: Espaco;
  readonly chaveiros: Map<string, Chaveiro>;
  readonly porteiro: PorteiroComLista;
  readonly capDocs: Map<string, Documento>;
  /** B7: os `k.<tag>.i` abertos (a tag → o lugar de um capítulo que saiu do esqueleto). */
  readonly escondidos: Map<string, Documento>;
  /** Capítulos fora do esqueleto já conferidos com a lista de agora (`#capituloNaoExiste`). */
  readonly semCapitulo: Set<string>;
  readonly comentariosDocs: Map<string, Documento>;
  planDoc: Documento | null;
  conversaDoc: Documento | null;
  anuncioDoc: Documento | null;
  /** Conta os anúncios de presença: o que ainda procurava a cena não vale depois de um mais novo (RA-2/B5). */
  anuncioVez: number;
  lista: ListaDaPonte | null;
  estado: EstadoDosMembros | null;
  fora: boolean;
  ultimaBusca: number;
  buscando: Promise<void> | null;
  vigia: ReturnType<typeof setInterval> | null;
  /** RA-2/B3: os capítulos (`cap:<tag>`) que esta pessoa perdeu e que já saíram do aparelho nesta sessão. */
  readonly esquecidos: Set<string>;
  /** W2: a conversão das cenas desta história em andamento (uma por vez). */
  convertendo: Promise<ResultadoDaConversao> | null;
  /** Quantas vezes o resgate de cada documento que acabou já falhou (`#tentarDeNovo`). */
  readonly falhas: Map<string, number>;
  /** Os itens (capítulos e cenas) que o ciclo tem por apagados, para dizer à tela só o que mudou. */
  mortos: ReadonlySet<string>;
  /** O `#arrumar` em andamento, e se pediram outro enquanto ele rodava. */
  arrumando: Promise<void> | null;
  arrumarDeNovo: boolean;
  /** O `#arrumar` marcado para daqui a pouco (um capítulo cujos fins ainda estão chegando). */
  maisTarde: ReturnType<typeof setTimeout> | null;
}

/** Um capítulo do `formato: 2`: a entrada dele no esqueleto (o `historia`) ou, escondido (B7), o lugar no `k.<tag>.i`. */
interface NoEsqueleto {
  readonly capId: string;
  readonly esq: Y.Map<unknown>;
  /** O documento em que `esq` mora: é nele que a ordem e o apagado do capítulo mudam. */
  readonly esqDoc: Documento;
  readonly escondido: boolean;
}

/** Uma exclusão na lixeira de uma história: a cena, ou o capítulo com as cenas dele. */
export interface ItemDaLixeira {
  readonly lote: string;
  readonly tipo: 'cena' | 'capitulo';
  readonly nome: string;
  readonly quando: number;
  /** Quem apagou; vazia se o aparelho não é conhecido. */
  readonly pessoa: string;
  readonly nomeDePessoa: string;
  /** Os documentos que voltam juntos. */
  readonly docs: readonly string[];
}

/** Onde um item mora: o documento, o mapa e, num capítulo do `formato: 2`, a entrada dele no esqueleto. */
interface Onde {
  readonly h: HistoriaNaMemoria;
  readonly doc: Documento;
  readonly m: Y.Map<unknown>;
  readonly capId?: string;
  readonly esq?: Y.Map<unknown>;
  readonly esqDoc?: Documento;
}

interface Aberto {
  readonly doc: Documento;
  /** O espaço do documento (o nome). */
  readonly espaco: string;
  readonly cena: string | null;
  usado: number;
}

interface Ligacao {
  readonly espaco: Espaco;
  readonly sinc: Sincronizador;
  readonly lider: Lider | null;
  readonly parar: Array<() => void>;
  readonly vigiados: Map<string, () => void>;
  documentos: string;
  refazer: ReturnType<typeof setTimeout> | null;
}

const dormir = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
const ehEspaco = (v: unknown): v is Espaco =>
  typeof v === 'object' && v !== null && typeof (v as Espaco).nome === 'string' && typeof (v as Espaco).sal === 'string';

/** Resumo curto do núcleo para diagnóstico (sem texto, título nem chave). */
export interface DiagnosticoDoNucleo {
  readonly espaco: string;
  readonly fronteira: 'nao-consultada' | 'sem-resposta' | 'vazia' | 'ok';
  readonly docsNaFronteira: number;
  readonly recusados: Readonly<Record<string, number>>;
  readonly tentativas: readonly number[];
  readonly pronta: boolean;
  readonly rede: EstadoDaRede | null;
}

/** Progresso de envio e recebimento na nuvem (FB-0054). */
export interface ProgressoDaNuvem {
  readonly enviando: number;
  readonly pendentes: number;
  readonly recebendo: number;
  /** As mudanças grandes que a nuvem recusou (RA-1/M3): ficam só neste aparelho, e a Nuvem mostra o problema. */
  readonly naoSubiram: number;
  readonly historiasConcluidas: number;
  readonly historiasTotal: number;
  readonly passeando: boolean;
  readonly ultimaVez: number | null;
}

/**
 * O maior estado (em bytes) de uma cena convertida para o texto rico (W2, §16.6): o mesmo teto do texto de uma cena que se
 * importa (`MAX_TEXTO_CENA`, 4 MB, do `importar.ts`, que o núcleo não puxa). A cena que passaria dele fica no formato de antes.
 */
export const MAX_ESTADO_DA_CENA_RICA = 4 * 1024 * 1024;

/** Como ficou a tentativa de converter uma cena (W2). */
export type SituacaoDaConversao =
  /** Convertida agora, por este aparelho. */
  | 'convertida'
  /** Já era rica. */
  | 'rica'
  /** Sem `rico` (até a W5). */
  | 'desligada'
  /** Não deu agora (sem resposta da nuvem, o texto ainda não chegou, a cena mudou no meio): tenta de novo depois. */
  | 'espera'
  /** A folha de antes está nela (converte quando fechar). */
  | 'aberta'
  /** Quem não escreve nela (ou não lê os comentários dela) não converte. */
  | 'sem-permissao'
  /** Passaria do limite: fica no formato de antes. */
  | 'grande';

/** O que a conversão das cenas de uma história fez (W2). */
export interface ResultadoDaConversao {
  readonly convertidas: number;
  readonly ricas: number;
  /** As que ficaram no formato de antes (por agora: sem rede, abertas, sem permissão; ou para sempre: `grandes`). */
  readonly faltam: number;
  /** As cenas que passariam do limite (ficam no formato de antes, com aviso na tela). */
  readonly grandes: readonly string[];
}

/** Um UUID v4 (o id de um documento novo). */
export function idDeDocumento(): string {
  const b = randomBytes(16);
  b[6] = (b[6]! & 0x0f) | 0x40;
  b[8] = (b[8]! & 0x3f) | 0x80;
  const h = bytesToHex(b);
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

/**
 * RA-2/B2: os ids que o `compartilhar` escolheu, gravados no `meta.preparando` da história antes de nascer qualquer documento
 * (o planejamento; a tag e o documento de cada capítulo; o documento de cada cena). Some no fim, junto com o `formato: 2`.
 */
export interface Preparo {
  readonly plan: string;
  readonly caps: Readonly<Record<string, { readonly tag: string; readonly doc: string }>>;
  readonly cenas: Readonly<Record<string, string>>;
}

const TAG_DO_PREPARO = /^[0-9a-f]{16}$/;

/** O `meta.preparando` como veio (de outro aparelho do dono, talvez); o que não tem a forma certa fica de fora. */
export function lerPreparo(v: unknown): Preparo | null {
  if (!v || typeof v !== 'object') return null;
  const o = v as Record<string, unknown>;
  if (typeof o.plan !== 'string' || !ehDocDePlanejamento(o.plan)) return null;
  const caps: Record<string, { tag: string; doc: string }> = {};
  if (o.caps && typeof o.caps === 'object') {
    for (const [capId, c] of Object.entries(o.caps as Record<string, unknown>)) {
      const { tag, doc } = (c ?? {}) as Record<string, unknown>;
      if (typeof tag !== 'string' || !TAG_DO_PREPARO.test(tag) || typeof doc !== 'string' || !ehDocDeCapitulo(doc) || !doc.startsWith(`k.${tag}.`)) continue;
      caps[capId] = { tag, doc };
    }
  }
  const cenas: Record<string, string> = {};
  if (o.cenas && typeof o.cenas === 'object') {
    for (const [cenaId, d] of Object.entries(o.cenas as Record<string, unknown>)) {
      if (typeof d === 'string' && (ehDocDeCapitulo(d) || ehDocDePlanejamento(d))) cenas[cenaId] = d;
    }
  }
  return { plan: o.plan, caps, cenas };
}

/**
 * Os ids para preparar a história `y` agora: os da vez de antes (`antes`) quando ainda servem (o capítulo existe; a cena
 * continua no mesmo capítulo, ou solta), e novos, sorteados, para o resto (o que entrou depois, a cena que mudou de lugar).
 * `mortos`: os itens na lixeira, que ficam de fora.
 */
export function montarPreparo(y: Y.Doc, antes: Preparo | null, mortos: ReadonlySet<string> = new Set()): Preparo {
  const caps: Record<string, { tag: string; doc: string }> = {};
  for (const [capId, m] of y.getMap<Y.Map<unknown>>('capitulos').entries()) {
    if (!(m instanceof Y.Map) || mortos.has(capId)) continue;
    const ja = antes?.caps[capId];
    if (ja) caps[capId] = ja;
    else {
      const tag = novaTagDeCapitulo();
      caps[capId] = { tag, doc: docDeCapitulo(tag, idDeDocumento()) };
    }
  }
  const cenas: Record<string, string> = {};
  for (const [cenaId, m] of y.getMap<Y.Map<unknown>>('cenas').entries()) {
    if (!(m instanceof Y.Map) || mortos.has(cenaId)) continue;
    const capId = m.get('capitulo');
    const cap = typeof capId === 'string' ? caps[capId] : undefined;
    const ja = antes?.cenas[cenaId];
    const serve = ja !== undefined && (cap ? ja.startsWith(`k.${cap.tag}.`) : ehDocDePlanejamento(ja));
    cenas[cenaId] = serve ? ja : cap ? docDeCenaNoCapitulo(cap.tag, idDeDocumento()) : docDeCenaSolta(idDeDocumento());
  }
  return { plan: antes?.plan ?? docDePlanejamento(idDeDocumento()), caps, cenas };
}

/** Todos os documentos de um preparo. */
export function docsDoPreparo(p: Preparo): string[] {
  return [p.plan, ...Object.values(p.caps).map((c) => c.doc), ...Object.values(p.cenas)];
}

/** Uma chave entre duas, tolerando vizinhos com ordem repetida ou estragada (como em `dominio.ts`). */
function ordemNoFim(irmaos: readonly { ordem: string }[]): string {
  return lugar(
    irmaos.filter((i) => ehOrdem(i.ordem)).map((i, n) => ({ id: String(n), ordem: i.ordem })),
    {},
  );
}

export class EscritaNoNucleo {
  readonly pessoa: string;
  /** O endereço deste aparelho. */
  readonly eu: string;
  readonly dono: string;
  readonly estante: Documento;
  readonly espacoDaEstante: Espaco;
  /** O que a pessoa apagou em todos os apps e as perguntas de cada aparelho (AP-5), num espaço só dele. */
  readonly indiceDoCiclo: IndiceDoCiclo;
  readonly #espacoDoCiclo: Espaco;
  /** O ciclo de cada história aberta, pelo nome do espaço (existe antes de o documento dela abrir). */
  readonly #ciclos = new Map<string, CicloDoEspaco>();
  /** Os espaços que já acabaram neste aparelho, abertos ou não (`#lerCiclosDoAparelho`; depois, cada ciclo avisa). */
  readonly #acabadas = new Set<string>();
  /** Os espaços com algum envelope do ciclo neste aparelho: sem rede, é aqui que as 48 h deles andam (`#pronta`). */
  readonly #comCiclo = new Set<string>();
  readonly #d: DependenciasDoWriter;
  readonly #agora: () => number;
  readonly #dia: (ms: number) => string;
  readonly #relogio: Relogio;
  /** A tentativa que vale (a feita), ou a que este aparelho está montando. */
  #tentativa: number | null = null;
  #montando: number | null = null;
  /** As tentativas deste aparelho que ficaram no meio (`#lembrarRestos`). */
  readonly #restos = new Map<number, Resto>();
  readonly #historias = new Map<string, HistoriaNaMemoria>();
  readonly #abrindoHistoria = new Map<string, Promise<HistoriaNaMemoria>>();
  readonly #abertos = new Map<string, Aberto>();
  readonly #abrindo = new Map<string, Promise<Documento>>();
  readonly #presas = new Map<string, number>();
  /** W2: a conversão de cada cena em andamento (abrir e o passeio de fundo não convertem a mesma duas vezes). */
  readonly #convertendo = new Map<string, Promise<SituacaoDaConversao>>();
  /** W2: as cenas que passariam do limite se convertidas (ficam no formato de antes). */
  readonly #grandes = new Set<string>();
  /** Os documentos de antes de que este aparelho já levou o que tinha e que ele não encerra (outro o faz). */
  readonly #semPendencia = new Set<string>();
  readonly #ligacoes = new Map<string, Ligacao>();
  #indice: Ligacao | null = null;
  #ligada: string | null = null;
  /** A fila das histórias mexidas sem estarem ligadas (o que mudou sobe em 1 s) e o passeio de fundo. */
  readonly #visitas = new Visitas({
    visitar: async (id, sentidos, sinal) => this.#ligada === id || this.#visitarHistoria(id, sentidos, 20_000, sinal),
    passeio: (sinal) => this.#umPasseio(sinal),
    aoAcabarOPasseio: () => this.#avisarProgresso(),
    demora: 1000,
  });
  /** As histórias que estavam na lixeira do índice na última vez (o documento do espaço de cada uma). */
  #naLixeira: ReadonlySet<string> = new Set();
  #fechado = false;
  /** Há caminhos para fora (com conta); sem eles, nada de passeio nem de visita. */
  #comRede = false;
  readonly #ouvintes = new Set<(m: Mudanca) => void>();
  readonly #ouvintesDaRede = new Set<(e: EstadoDaRede) => void>();
  readonly #ouvintesDoProgresso = new Set<(p: ProgressoDaNuvem) => void>();
  readonly #ouvintesDosMembros = new Set<(historia: string) => void>();
  readonly #ouvintesDaPresenca = new Set<(historia: string) => void>();
  readonly #recusados: Record<string, number>;
  #fronteira: DiagnosticoDoNucleo['fronteira'] = 'nao-consultada';
  #docsNaFronteira = 0;
  /**
   * O progresso de cada caminho que ainda tem algo a dizer (FB-0054). Cada história tem a sua ponte (`caminhos()` a cada
   * ligação): as contas se somam, e o caminho parado e sem recusa sai daqui (RA-1/M3: senão o aviso de uma piscava).
   */
  readonly #progressoPorCaminho = new Map<unknown, { readonly enviando: number; readonly recebendo: number; readonly naoSubiram: number }>();
  #ultimaVez: number | null = null;
  #historiasConcluidas = 0;
  #historiasTotal = 0;

  private constructor(d: DependenciasDoWriter, estante: Documento, espaco: Espaco, ciclo: { readonly documento: Documento; readonly espaco: Espaco }, recusados: Record<string, number>) {
    this.#d = d;
    this.indiceDoCiclo = new IndiceDoCiclo(ciclo.documento);
    this.#espacoDoCiclo = ciclo.espaco;
    this.#recusados = recusados;
    this.pessoa = d.pessoa;
    this.eu = d.identidade.endereco;
    this.dono = d.dono;
    this.estante = estante;
    this.espacoDaEstante = espaco;
    this.#agora = d.agora ?? Date.now;
    this.#dia = d.dia ?? diaLocal;
    this.#relogio = new Relogio({ aparelho: this.eu.slice(0, 8), agora: this.#agora });
    estante.y.on('afterTransaction', (tr: Y.Transaction) => this.#mudouEstante(tr));
  }

  /**
   * Liga o Writer no núcleo: abre a estante (do armazém), sincroniza o espaço dela (espera a primeira volta com a nuvem se
   * esta aba for a líder) e, se já há uma tentativa feita, abre as ideias soltas, limpa o que tentativas que caíram
   * deixaram e começa o passeio. Sem tentativa feita (`pronta` falso), só a migração (`migracao.ts`) usa esta escrita.
   */
  static async ligar(d: DependenciasDoWriter): Promise<EscritaNoNucleo> {
    const g1 = d.geracoes().get(1);
    if (!g1) throw new ErroDoNucleo('sem-geracao');
    // RA-3/M2: só os envelopes recusados de verdade (no `receber` de cada documento), nunca as consultas ao porteiro
    const recusados: Record<string, number> = {};
    const daPessoa = async (app: string, tipo: string): Promise<{ readonly documento: Documento; readonly espaco: Espaco }> => {
      const { doc, sal } = indiceDaPessoa(g1, app);
      const nome = nomeDoEspaco(d.pessoa, sal);
      if (!nome) throw new ErroDoNucleo('sem-geracao');
      const documento = await Documento.abrir({
        id: doc,
        tipo,
        armazem: d.armazem,
        identidade: d.identidade,
        chaveiro: chaveiroDaPessoa(doc, d.geracoes()),
        porteiro: d.porteiro,
        canal: d.canal,
        aoRecusar: (m) => void (recusados[m] = (recusados[m] ?? 0) + 1),
      });
      return { documento, espaco: { nome, sal } };
    };
    const estante = await daPessoa('writer', TIPO_ESTANTE);
    const ciclo = await daPessoa('ciclo', TIPO_DO_INDICE_DO_CICLO);
    const w = new EscritaNoNucleo(d, estante.documento, estante.espaco, ciclo, recusados);
    w.#lembrarRestos();
    await w.#lerCiclosDoAparelho();
    w.#naLixeira = new Set(w.indiceDoCiclo.lixeira().map((x) => x.doc));
    w.indiceDoCiclo.aoMudar(() => w.#mudouOIndiceDoCiclo());
    w.#indice = await w.#ligar('indice', w.espacoDaEstante, () => w.#docsDoIndice(), (id) => w.#paraReceberNoIndice(id));
    w.#tentativa = w.#tentativaFeita();
    if (w.#tentativa !== null) await w.#pronta();
    return w;
  }

  // ---------- a tentativa (a passagem ao núcleo) ----------

  /** Já há uma tentativa feita: as operações da `Escrita` funcionam. */
  get pronta(): boolean {
    return this.#tentativa !== null && this.#montando === null;
  }

  /** A tentativa que vale (a feita), ou `null`. */
  get tentativa(): number | null {
    return this.#montando === null ? this.#tentativa : null;
  }

  get #migracao(): Y.Map<Y.Map<unknown>> {
    return this.estante.y.getMap('migracao');
  }

  get #migradas(): Y.Map<Y.Map<Y.Map<unknown>>> {
    return this.estante.y.getMap('migradas');
  }

  get #resumos(): Y.Map<Y.Map<unknown>> {
    return this.estante.y.getMap('historias');
  }

  /** A tentativa com a marca `feita` (só a ponte deixa uma tentativa chegar lá; se houvesse duas, a mais nova). */
  #tentativaFeita(): number | null {
    let t: number | null = null;
    for (const [k, m] of this.#migracao.entries()) {
      const n = Number(k);
      if (m instanceof Y.Map && typeof m.get('feita') === 'number' && Number.isSafeInteger(n) && n > 0 && (t === null || n > t)) t = n;
    }
    return t;
  }

  /** As tentativas que a estante conhece. */
  tentativas(): Array<{ readonly tentativa: number; readonly aparelho: string; readonly feita: number | null }> {
    const saida: Array<{ tentativa: number; aparelho: string; feita: number | null }> = [];
    for (const [k, m] of this.#migracao.entries()) {
      const n = Number(k);
      if (!(m instanceof Y.Map) || !Number.isSafeInteger(n)) continue;
      const feita = m.get('feita');
      saida.push({ tentativa: n, aparelho: typeof m.get('aparelho') === 'string' ? (m.get('aparelho') as string) : '', feita: typeof feita === 'number' ? feita : null });
    }
    return saida.sort((a, b) => a.tentativa - b.tentativa);
  }

  /**
   * A ponte disse que a conta está no núcleo com a tentativa `t` (`GET escrita/migracao`): passa a valer `t`. Se a estante
   * ainda não tem a marca `feita` dela (o aparelho que migrou caiu logo depois da ponte), põe. Devolve se a estante já
   * conhece a tentativa (senão, ela ainda não chegou: sincronizar e tentar de novo).
   */
  async definirTentativa(t: number): Promise<boolean> {
    this.#vivo();
    const m = this.#migracao.get(String(t));
    if (!(m instanceof Y.Map)) return false;
    if (typeof m.get('feita') !== 'number' && this.estante.podeEscrever) this.estante.mudar(() => m.set('feita', this.#agora()));
    const mudou = this.#tentativa !== t;
    this.#tentativa = t;
    if (mudou || this.#montando === null) await this.#pronta();
    return true;
  }

  async #pronta(): Promise<void> {
    await this.#ideiasDoc().catch(() => undefined);
    await this.#limparVelhas().catch(() => undefined);
    if (this.#comRede) this.#visitas.passearACada(this.#d.passeioACada ?? 10 * MINUTO);
    // sem rede não há passeio, e é este aparelho que conta as 48 h do que foi apagado
    if (!this.#comRede) void this.#conferirCiclos().catch(() => undefined);
  }

  async #conferirCiclos(): Promise<void> {
    for (const e of this.#aVisitar()) if (this.#comCiclo.has(e.espaco.nome) && !this.#fechado) await this.#visitarHistoria(e.id, ['subir'], 1).catch(() => false);
  }

  /**
   * Recuperação explícita pelo dono (FB-0058): depois de baixar a estante e marcar os aparelhos revogados como sem
   * cobertura, gera uma base limpa assinada por este aparelho ativo na estante, nas ideias e nas histórias da pessoa.
   * Devolve, como o `sincronizarTudo`, se a estante (com as ideias) ficou em dia e as histórias da pessoa que NÃO ficaram
   * (RA-3/B3): quem chama diz quantas faltaram e oferece tentar de novo. Só faz base do que baixou em dia e do documento que
   * tem algo no aparelho (RA-3/B5): a base de um documento que não chegou não cobre nada e ocupa a vaga deste aparelho.
   *
   * `aoAndamento(feitos, total)` (FB-0063): a estante conta 1 e cada história da pessoa conta 1; chamado no começo (0) e a
   * cada parte que acaba, dê certo ou não (a tela mostra "Recuperando textos… 2 de 5").
   */
  async reassinarTudoParaAparelhoAtual(o: { readonly aoAndamento?: (feitos: number, total: number) => void } = {}): Promise<{ readonly estante: boolean; readonly historias: string[] }> {
    this.#vivo();
    const andar = (feitos: number, total: number) => {
      try {
        o.aoAndamento?.(feitos, total);
      } catch {
        // quem ouve não derruba a recuperação
      }
    };
    andar(0, 1 + this.#vivas().filter((e) => e.dono === this.pessoa).length);
    await this.descarregar();
    // as esperas da recuperação, com a `esperaDaNuvem` como teto quando dada (os testes)
    const ate = (ms: number) => Math.min(ms, this.#d.esperaDaNuvem ?? ms);
    const baseSeTem = async (doc: Documento | null): Promise<boolean> => {
      if (!doc || !doc.podeFazerBase) return true;
      if (!(await doc.envelopes().catch(() => [])).length) return true;
      return doc.fazerBase().then(
        () => true,
        () => false,
      );
    };
    // a estante e as ideias soltas moram no mesmo espaço: só com ele baixado em dia
    let estante = await this.#esperarEmDia(this.espacoDaEstante, () => this.#docsDoIndice(), ['baixar'], ate(10_000)).catch(() => false);
    if (estante) {
      if (!(await baseSeTem(this.estante))) estante = false;
      if (!(await baseSeTem(await this.#ideiasDoc().catch(() => null)))) estante = false;
      const subiu = await this.sincronizarTudo({ sentidos: ['subir'], espera: ate(20_000), soEstante: true }).catch(() => null);
      if (!subiu?.estante) estante = false;
    }
    const faltam: string[] = [];
    // a estante baixada agora pode ter mais histórias do que a de antes: o total é refeito aqui
    const minhas = this.#vivas().filter((e) => e.dono === this.pessoa);
    const total = 1 + minhas.length;
    andar(1, total);
    let feitos = 1;
    const umaHistoria = async (id: string): Promise<boolean> => {
      if (this.#fechado) return false;
      if (!(await this.#visitarHistoria(id, ['baixar'], ate(15_000)).catch(() => false))) return false;
      const h = await this.#historia(id).catch(() => null);
      if (!h) return false;
      let todas = true;
      for (const docId of this.#docsDaHistoria(h)) {
        const doc = docId === h.doc.id ? h.doc : await this.#paraReceberNaHistoria(h, docId).catch(() => null);
        if (!(await baseSeTem(doc))) todas = false;
      }
      return (await this.#visitarHistoria(id, ['subir'], ate(20_000)).catch(() => false)) && todas;
    };
    for (const e of minhas) {
      if (!(await umaHistoria(e.id))) faltam.push(e.id);
      andar(++feitos, total);
    }
    if (!this.#fechado) await this.descarregar();
    return { estante, historias: faltam };
  }

  /** PARA A MIGRAÇÃO (`migracao.ts`): começa a montar a tentativa `t` (a estante a registra; ainda não vale). */
  async comecarMontagem(t: number): Promise<void> {
    this.#vivo();
    if (!Number.isSafeInteger(t) || t <= 0) throw new ErroEscrita('invalido');
    const ideias = idDeDocumento();
    this.estante.mudar(() => {
      const m = new Y.Map<unknown>();
      this.#migracao.set(String(t), m);
      m.set('aparelho', this.eu);
      m.set('em', this.#agora());
      m.set('ideias', ideias);
      this.#migradas.set(String(t), new Y.Map<Y.Map<unknown>>());
    });
    this.#montando = t;
    await this.#refazerIndice();
  }

  /** PARA A MIGRAÇÃO: a tentativa `t` foi feita (a ponte disse `feita`, ou sem conta): passa a valer. */
  async concluirMontagem(t: number): Promise<void> {
    if (this.#montando !== t) throw new ErroEscrita('invalido');
    this.#montando = null;
    const m = this.#migracao.get(String(t));
    if (m instanceof Y.Map) this.estante.mudar(() => m.set('feita', this.#agora()));
    this.#tentativa = t;
    await this.#pronta();
  }

  /** PARA A MIGRAÇÃO: a tentativa caiu (ou não passou na conferência): sai daqui e da nuvem. */
  async desfazerMontagem(t: number): Promise<void> {
    if (this.#montando === t) this.#montando = null;
    this.#tentativa = this.#tentativaFeita();
    await this.#apagarTentativa(t);
  }

  /** As histórias de uma tentativa (na estante). */
  #migradasDe(t: number | null): Y.Map<Y.Map<unknown>> | null {
    if (t === null) return null;
    const m = this.#migradas.get(String(t));
    return m instanceof Y.Map ? m : null;
  }

  /** A tentativa que se lê agora (a que está sendo montada, ou a feita). */
  get #vista(): number | null {
    return this.#montando ?? this.#tentativa;
  }

  /** Apaga daqui (e da nuvem) o que uma tentativa deixou, e tira a tentativa da estante. */
  async #apagarTentativa(t: number): Promise<void> {
    await this.#apagarRestos(this.#restoDe(t));
    this.#restos.delete(t);
    if (this.estante.podeEscrever && !this.#fechado) {
      this.estante.mudar(() => {
        this.#migradas.delete(String(t));
        this.#migracao.delete(String(t));
      });
    }
  }

  /** O que a tentativa `t` montou, pela estante de agora (as histórias e o documento das ideias). */
  #restoDe(t: number): Resto {
    const historias: Entrada[] = [];
    for (const [id, m] of this.#migradasDe(t)?.entries() ?? []) {
      const e = m instanceof Y.Map ? this.#lerEntrada(id, m) : null;
      if (e) historias.push(e);
    }
    const mig = this.#migracao.get(String(t));
    const ideias = mig instanceof Y.Map && typeof mig.get('ideias') === 'string' ? (mig.get('ideias') as string) : null;
    const guardado = this.#restos.get(t);
    return { historias: [...historias, ...(guardado?.historias.filter((g) => !historias.some((h) => h.doc === g.doc)) ?? [])], ideias: ideias ?? guardado?.ideias ?? null };
  }

  /**
   * Apaga daqui e da nuvem os documentos de uma tentativa que não vale: as histórias, o texto de cada cena (lido do
   * armazém, mesmo sem abrir) e as ideias soltas.
   */
  async #apagarRestos(r: Resto): Promise<void> {
    const docs: string[] = [];
    for (const e of r.historias) {
      docs.push(e.doc, ...(await this.#cenasNoArmazem(e.doc)));
      if (this.#historias.get(e.id)?.doc.id === e.doc) await this.#soltarHistoria(e.id);
    }
    if (r.ideias) docs.push(r.ideias);
    for (const doc of docs.filter((x) => UUID.test(x))) {
      await this.#fecharDoc(doc);
      await this.#d.armazem.apagarDocumento(doc).catch(() => undefined);
    }
    for (const e of r.historias) await this.#d.apagarEspaco?.(e.espaco.nome).catch(() => false);
    if (r.ideias) await this.#d.apagarDoc?.(this.espacoDaEstante.nome, r.ideias).catch(() => false);
  }

  /** Os documentos de texto das cenas de uma história, lidos do armazém (sem abrir a história). */
  async #cenasNoArmazem(doc: string): Promise<string[]> {
    const y = new Y.Doc();
    try {
      for (const p of await this.#d.armazem.pedacos(doc)) Y.applyUpdate(y, p.bytes);
      return [...y.getMap<Y.Map<unknown>>('cenas').entries()].filter(([, m]) => m instanceof Y.Map).map(([id, m]) => docDaCena(id, m));
    } catch {
      return [];
    } finally {
      y.destroy();
    }
  }

  /**
   * As tentativas que ESTE aparelho começou e não terminou, como a estante daqui as tem ao abrir (antes de chegar a de
   * outro aparelho, que pode já tê-las tirado): para apagar o que elas deixaram neste aparelho.
   */
  #lembrarRestos(): void {
    for (const [k, m] of this.#migracao.entries()) {
      const t = Number(k);
      if (!(m instanceof Y.Map) || m.get('aparelho') !== this.eu || typeof m.get('feita') === 'number' || !Number.isSafeInteger(t)) continue;
      this.#restos.set(t, this.#restoDe(t));
    }
  }

  /** O que tentativas que caíram deixaram sai (só quando já se sabe qual vale). */
  async #limparVelhas(): Promise<void> {
    const vale = this.#tentativa;
    if (vale === null) return;
    for (const { tentativa } of this.tentativas()) {
      if (tentativa === vale || tentativa === this.#montando) continue;
      await this.#apagarTentativa(tentativa);
    }
    for (const [t, r] of [...this.#restos]) {
      if (t === vale || t === this.#montando) continue;
      this.#restos.delete(t);
      await this.#apagarRestos(r);
    }
  }

  // ---------- a estante ----------

  #lerEntrada(id: string, m: Y.Map<unknown>): Entrada | null {
    const espaco = m.get('espaco');
    const doc = m.get('doc');
    const d = m.get('dono');
    const dono = typeof d === 'string' && ENDERECO.test(d) ? d : this.pessoa;
    if (!ehEspaco(espaco) || nomeDoEspaco(dono, espaco.sal) !== espaco.nome || typeof doc !== 'string' || !UUID.test(doc)) return null;
    const donoNome = m.get('donoNome');
    const papel = m.get('papel');
    return {
      id,
      m,
      doc,
      espaco: { nome: espaco.nome, sal: espaco.sal },
      dono,
      donoNome: dono !== this.pessoa && typeof donoNome === 'string' ? donoNome.slice(0, 60) : null,
      papel: typeof papel === 'string' ? (papel as Papel) : null,
    };
  }

  /** As histórias da tentativa que vale (as montadas por ela e as que nasceram depois). */
  #entradas(): Entrada[] {
    const saida = new Map<string, Entrada>();
    for (const fonte of [this.#migradasDe(this.#vista), this.#resumos]) {
      for (const [id, m] of fonte?.entries() ?? []) {
        if (!(m instanceof Y.Map) || saida.has(id)) continue;
        const e = this.#lerEntrada(id, m);
        if (e) saida.set(id, e);
      }
    }
    return [...saida.values()];
  }

  /**
   * A história acabou? Pelo fim do espaço dela, pela lixeira da pessoa (que chega antes, de outro aparelho) ou pela marca de
   * antes da AP-5, que também é a do toco (`#fazerToco`).
   */
  #morta(e: Entrada): boolean {
    if (e.m.get('apagado') === true || this.#acabadas.has(e.espaco.nome)) return true;
    const doc = docDoEspaco(e.espaco.nome);
    return this.indiceDoCiclo.lixeira().some((x) => x.doc === doc);
  }

  #vivas(): Entrada[] {
    return this.#entradas().filter((e) => !this.#morta(e));
  }

  /** As que o passeio e o Sair conferem: as vivas e as que acabaram e ainda têm o que subir, baixar ou limpar. */
  #aVisitar(): Entrada[] {
    return this.#entradas().filter((e) => e.m.get('saiu') !== true);
  }

  #entrada(id: string): Entrada | null {
    for (const fonte of [this.#migradasDe(this.#vista), this.#resumos]) {
      const m = fonte?.get(id);
      if (m instanceof Y.Map) {
        const e = this.#lerEntrada(id, m);
        if (e) return e;
      }
    }
    return null;
  }

  /** Uma história nova na estante (e o documento dela). `migrar`: entra na tentativa que está sendo montada. */
  async #novaHistoria(id: string, migrar: boolean): Promise<HistoriaNaMemoria> {
    const espaco = novoEspaco(this.pessoa);
    const doc = idDeDocumento();
    const lista = migrar ? this.#migradasDe(this.#montando) : this.#resumos;
    if (!lista) throw new ErroDoNucleo('sem-migracao');
    this.estante.mudar(() => {
      const m = new Y.Map<unknown>();
      lista.set(id, m);
      m.set('doc', doc);
      m.set('espaco', { nome: espaco.nome, sal: espaco.sal });
      m.set('mudou', this.#agora());
      m.set('_v', new Y.Map<unknown>());
    });
    return this.#historia(id);
  }

  /** O resumo da história na estante acompanha a ficha e as palavras visíveis (quem escreve atualiza; `mudou` = agora). */
  #tocarResumo(id: string, mudou = true): void {
    const e = this.#entrada(id);
    const h = this.#historias.get(id);
    if (!e || !h || !h.ciclo || !this.estante.podeEscrever || this.#fechado || e.m.get('saiu') === true) return;
    const ficha = h.doc.y.getMap<unknown>('ficha');
    if (ficha.size === 0) return;
    let palavras = 0;
    if (this.#ehV2(h)) {
      if (h.planDoc && this.#podeVer(h, h.planDoc.id)) {
        for (const [k, c] of h.planDoc.y.getMap<Y.Map<unknown>>('cenas').entries()) {
          if (c instanceof Y.Map && !this.#cenaMorta(h, k, c) && typeof c.get('palavras') === 'number') palavras += c.get('palavras') as number;
        }
      }
      for (const { capId, esq } of this.#esqueleto(h)) {
        if (this.#capituloMorto(h, capId, esq)) continue;
        const capDoc = h.capDocs.get(capId);
        if (!capDoc || !this.#podeVer(h, capDoc.id)) continue;
        const capFicha = capDoc.y.getMap<unknown>('ficha');
        if (capFicha.get('apagado') === true) continue;
        for (const [k, c] of capDoc.y.getMap<Y.Map<unknown>>('cenas').entries()) {
          if (c instanceof Y.Map && !this.#cenaMorta(h, k, c) && typeof c.get('palavras') === 'number') palavras += c.get('palavras') as number;
        }
      }
    } else {
      for (const [k, c] of h.doc.y.getMap<Y.Map<unknown>>('cenas').entries()) {
        if (c instanceof Y.Map && !this.#cenaMorta(h, k, c) && typeof c.get('palavras') === 'number') palavras += c.get('palavras') as number;
      }
    }
    const v = versoesDoItem(ficha);
    const iguaisJa =
      camposDoItem('historias').every((c) => iguais(e.m.get(c), ficha.get(c))) &&
      (e.m.get('apagado') === true) === (ficha.get('apagado') === true) &&
      e.m.get('palavras') === palavras &&
      iguais(versoesDoItem(e.m), v);
    if (iguaisJa && !mudou) return;
    this.estante.mudar(() => {
      for (const c of camposDoItem('historias')) {
        const x = ficha.get(c);
        if (x !== undefined && !iguais(e.m.get(c), x)) e.m.set(c, x !== null && typeof x === 'object' ? structuredClone(x) : x);
      }
      if ((e.m.get('apagado') === true) !== (ficha.get('apagado') === true)) e.m.set('apagado', ficha.get('apagado') === true);
      if (e.m.get('palavras') !== palavras) e.m.set('palavras', palavras);
      porVersoes(e.m, v);
      if (mudou) e.m.set('mudou', this.#agora());
    });
  }

  // ---------- os documentos ----------

  #ehV2(h: HistoriaNaMemoria): boolean {
    return Boolean(h.doc) && h.doc.y.getMap<unknown>('meta').get('formato') === 2;
  }

  #historiaCanonica(h: HistoriaNaMemoria): string {
    const v = h.doc.y.getMap<unknown>('meta').get('historia');
    return typeof v === 'string' && UUID.test(v) ? v : h.id;
  }

  #docDoPlanejamento(h: HistoriaNaMemoria): string | null {
    const v = h.doc.y.getMap<unknown>('meta').get('planejamento');
    return typeof v === 'string' && ehDocDePlanejamento(v) ? v : null;
  }

  /**
   * Os capítulos que esta pessoa conhece numa história `formato: 2`: os do esqueleto e, dos que saíram dele (B7), os que ela
   * pode ver, pelo lugar guardado em cada `k.<tag>.i`. O que está no esqueleto vale mais do que um lugar antigo (o capítulo
   * reaberto). Os apagados vêm também: quem lê é que os pula.
   */
  #esqueleto(h: HistoriaNaMemoria): NoEsqueleto[] {
    const saida: NoEsqueleto[] = [];
    for (const [capId, esq] of h.doc.y.getMap<Y.Map<unknown>>('capitulos').entries()) {
      if (esq instanceof Y.Map) saida.push({ capId, esq, esqDoc: h.doc, escondido: false });
    }
    const ja = new Set(saida.map((x) => x.capId));
    for (const [tag, doc] of h.escondidos) {
      const l = lugarDoEscondido(doc.y, tag);
      if (!l || ja.has(l.capId) || !this.#podeVer(h, doc.id)) continue;
      ja.add(l.capId);
      saida.push({ capId: l.capId, esq: l.m, esqDoc: doc, escondido: true });
    }
    return saida;
  }

  /** As tags dos capítulos que já foram fechados, não estão no esqueleto e esta pessoa pode ver: o lugar está no `k.<tag>.i`. */
  #tagsForaDoEsqueleto(h: HistoriaNaMemoria): string[] {
    const s = h.estado;
    if (!s || s.versao !== 2 || s.epocasDeEscopo.size === 0 || !this.#ehV2(h)) return [];
    const dentro = new Set<string | null>();
    for (const esq of h.doc.y.getMap<Y.Map<unknown>>('capitulos').values()) if (esq instanceof Y.Map) dentro.add(tagDoCapitulo(esq.get('doc')));
    return [...s.epocasDeEscopo.keys()].map((escopo) => escopo.slice(4)).filter((tag) => !dentro.has(tag) && this.#podeVer(h, docDoEscondido(tag)));
  }

  /** Abre o lugar de um capítulo escondido. Só o dono e o administrador escrevem nele, como no esqueleto. */
  async #abrirEscondido(h: HistoriaNaMemoria, tag: string): Promise<Documento | null> {
    const docId = docDoEscondido(tag);
    const ja = h.escondidos.get(tag);
    if (ja) return ja;
    if (!this.#podeVer(h, docId)) return null;
    if (h.fora && (await this.#d.armazem.pedacos(docId)).length === 0) return null;
    const doc = await this.#abrirDoc(
      docId,
      TIPO_LUGAR,
      h.espaco.nome,
      this.#chaveiroDe(h, docId),
      null,
      (d) => {
        d.y.getMap<unknown>('lugar').observeDeep((_e, tr) => {
          const capId = lugarDoEscondido(d.y, tag)?.capId;
          if (!tr.local) void this.#sincronizarSubdocs(h).catch(() => undefined);
          if (capId) this.#avisar({ origem: tr.local ? 'local' : 'servidor', ids: [capId] });
        });
      },
      h.porteiro,
      PAPEIS_DO_ESQUELETO,
    );
    h.escondidos.set(tag, doc);
    return doc;
  }

  /** Muda entradas do esqueleto, cada uma no documento em que mora. */
  #mudarEsqueleto(h: HistoriaNaMemoria, quais: readonly NoEsqueleto[], f: (esq: Y.Map<unknown>) => void, tocar = true): void {
    for (const doc of new Set(quais.map((x) => x.esqDoc))) {
      this.#mudar(
        doc,
        h,
        () => {
          for (const x of quais) if (x.esqDoc === doc) f(x.esq);
        },
        tocar,
      );
    }
  }

  #chaveiroDe(h: HistoriaNaMemoria, docId: string): Chaveiro {
    const ja = h.chaveiros.get(docId);
    if (ja) return ja;
    const c = chaveiroDoEspaco(docId, h.estado, this.pessoa, this.#d.geracoes());
    h.chaveiros.set(docId, c);
    return c;
  }

  #podeVer(h: HistoriaNaMemoria, docId: string): boolean {
    if (h.dono === this.pessoa) return true;
    if (!h.estado) return false;
    if (h.estado.versao === 1) return true;
    const m = h.estado.membros.get(this.pessoa);
    if (m) return podeVerDoc(docId, m.papel, m.escopos, h.estado.fechados);
    if (h.fora && h.estado.saidas.has(this.pessoa)) return this.#chaveiroDe(h, docId).epocas().length > 0;
    return false;
  }

  #papelEm(h: HistoriaNaMemoria, docId: string): Papel | null {
    if (h.dono === this.pessoa) return 'dono';
    if (!h.estado || h.fora) return null;
    return h.porteiro.papel(this.pessoa, docId);
  }

  /** O papel de outra pessoa num documento da história, hoje (`null` = não é membro). */
  #papelDe(h: HistoriaNaMemoria, pessoa: string, docId: string): Papel | null {
    if (pessoa === h.dono) return 'dono';
    if (!h.estado) return null;
    return h.porteiro.papel(pessoa, docId);
  }

  /** RA-2/M1: o que a leitura dos comentários de uma cena confere (quem apaga, quem resolve e aceita). */
  #conferencia(h: HistoriaNaMemoria, docCom: string, docCena: string): ConferenciaDosComentarios {
    return {
      papelNoDoc: (p) => this.#papelDe(h, p, docCom),
      escreveNaCena: (p) => {
        const x = this.#papelDe(h, p, docCena);
        return x !== null && PAPEIS_QUE_ESCREVEM.has(x);
      },
    };
  }

  /** RA-2/M1: quem sela o que este aparelho escreve nos comentários e na conversa. Sem certificado, `sem-rede`. */
  #quemSela(): QuemSela {
    if (!this.#d.certificado) throw new ErroDoNucleo('sem-rede');
    return { identidade: this.#d.identidade, certificado: this.#d.certificado };
  }

  #lerGuardadoLista(espaco: string): unknown {
    try {
      return JSON.parse(this.#d.guardado?.ler(LISTA + espaco) ?? 'null');
    } catch {
      return null;
    }
  }

  /**
   * Junta à lista daqui uma que chegou, por qualquer caminho (X13-6), e passa a usar a que vale. `null` = a que chegou não
   * confere, e nada muda.
   */
  #usarLista(h: HistoriaNaMemoria, r: ListaDaPonte, doServidor = true): ListaJuntada | null {
    const antes = `${h.estado?.ultimo.id ?? ''}|${h.estado?.atual ?? 0}`;
    const j = h.porteiro.juntar(h.espaco.nome, h.lista, h.estado, r, doServidor, this.#agora());
    if (!j) return null;
    const s = j.estado;
    h.lista = j.lista;
    h.estado = s;
    if (s) h.fora = h.dono !== this.pessoa && !s.membros.has(this.pessoa);
    guardarPerdidas(this.#d.guardado, PERDIDAS + h.espaco.nome, j);
    const doOutroRamo = j.mudou ? primeiraEpocaDosRamos(j.perdidas) : null;
    for (const c of h.chaveiros.values()) {
      if (doOutroRamo !== null) c.esquecerDesde(doOutroRamo);
      preencherChaveiro(c, s, this.pessoa, this.#d.geracoes());
    }
    if (s && this.estante.podeEscrever) {
      const e = this.#entrada(h.id);
      if (e) {
        if (h.dono === this.pessoa) {
          const nMembros = 1 + s.membros.size;
          if (e.m.get('compartilhada') !== true || e.m.get('membros') !== nMembros) {
            this.estante.mudar(() => {
              e.m.set('compartilhada', true);
              e.m.set('membros', nMembros);
            });
          }
        } else {
          const papelAgora = h.fora ? null : (papelNoEspaco(s, this.pessoa) ?? null);
          const donoNome = (r.nomes[h.dono] ?? '').slice(0, 60);
          if ((papelAgora && e.m.get('papel') !== papelAgora) || (donoNome && e.m.get('donoNome') !== donoNome) || h.fora !== (e.m.get('fora') === true)) {
            this.estante.mudar(() => {
              if (papelAgora) e.m.set('papel', papelAgora);
              if (donoNome) e.m.set('donoNome', donoNome);
              if (h.fora !== (e.m.get('fora') === true)) e.m.set('fora', h.fora);
            });
          }
        }
      }
    }
    const depois = `${h.estado?.ultimo.id ?? ''}|${h.estado?.atual ?? 0}`;
    if (antes !== depois) {
      if (this.#ehV2(h)) void this.#sincronizarSubdocs(h).catch(() => undefined);
      this.#avisar({ origem: 'servidor', ids: [h.id] });
      // os outros caminhos a levam adiante, e o que passou do marco de quem saiu sai daqui
      void this.#ligacoes.get(h.espaco.nome)?.sinc.listaMudou(h.espaco.nome).catch(() => undefined);
    }
    this.#avisarMembros(h.id);
    return j;
  }

  #guardarLista(h: HistoriaNaMemoria): void {
    this.#d.guardado?.gravar(LISTA + h.espaco.nome, JSON.stringify(h.lista));
  }

  /** A lista veio por outro caminho (o pendrive, outro aparelho). A nuvem fica para depois: quem entregou espera por isto. */
  async #recebeuLista(h: HistoriaNaMemoria, lista: ListaDoEspaco): Promise<void> {
    const r = lerListaDaPonte({ ...lista, nomes: {} });
    if (!r || !this.#usarLista(h, r, false)?.mudou) return;
    this.#guardarLista(h);
    void this.#atualizarLista(h, true);
  }

  /** Pede a lista à ponte; `false` = não deu para falar com ela (a de antes continua). */
  async #carregarLista(h: HistoriaNaMemoria): Promise<boolean> {
    const p = this.#d.membros;
    if (!p) return false;
    h.ultimaBusca = this.#agoraReal();
    const r = await p.listar(h.espaco.nome).catch(() => null);
    if (r === null) return false;
    if (r === 'fora') {
      if (h.dono !== this.pessoa && !h.fora) {
        h.fora = true;
        const e = this.#entrada(h.id);
        if (e && this.estante.podeEscrever && e.m.get('fora') !== true) {
          this.estante.mudar(() => e.m.set('fora', true));
        }
        this.#avisarMembros(h.id);
        this.#avisar({ origem: 'servidor', ids: [h.id] });
      }
      return true;
    }
    h.fora = false;
    const j = this.#usarLista(h, r);
    if (j) this.#guardarLista(h);
    // a nuvem ficou para trás do que chegou por outro caminho
    if (j?.atrasada && !h.fora) await p.levar?.(h.espaco.nome, j.lista.registro).catch(() => false);
    return true;
  }

  /** `mudou` = a lista já mudou antes desta chamada. */
  #atualizarLista(h: HistoriaNaMemoria, mudou = false): Promise<void> {
    if (h.buscando) return mudou ? h.buscando.then(() => this.#atualizarLista(h, true)) : h.buscando;
    const antes = mudou ? null : `${h.estado?.ultimo.id ?? ''}|${h.chaveiros.get(h.doc.id)?.epocas().length ?? 0}`;
    h.buscando = (async () => {
      try {
        await this.#carregarLista(h);
        if (this.#ehV2(h)) await this.#sincronizarSubdocs(h).catch(() => undefined);
        if (this.#historias.get(h.id) === h && `${h.estado?.ultimo.id ?? ''}|${h.chaveiros.get(h.doc.id)?.epocas().length ?? 0}` !== antes) {
          const l = this.#ligacoes.get(h.espaco.nome);
          if (l) await l.sinc.abrirEspaco(h.espaco.nome, async () => this.#docsDaHistoria(h), h.espaco.sal).catch(() => undefined);
          await this.#completar(h).catch(() => undefined);
        }
      } finally {
        h.buscando = null;
      }
    })();
    return h.buscando;
  }

  #desconhecidoNaHistoria(h: HistoriaNaMemoria): void {
    if (this.#historias.get(h.id) !== h || h.buscando) return;
    if (this.#agoraReal() - h.ultimaBusca < (this.#d.intervaloDaLista ?? 10_000)) return;
    void this.#atualizarLista(h);
  }

  /** Esta pessoa cuida da história (B7)? O dono sempre; o administrador, enquanto está na lista. */
  #cuidoDe(h: HistoriaNaMemoria): boolean {
    return h.dono === this.pessoa || (!h.fora && !!h.estado && cuidaDaLista(h.estado, this.pessoa));
  }

  /**
   * A época que a entrada seguinte abre. O dono usa a geração mais nova da chave de caixa dele; o administrador segue na
   * geração da época de agora (a do dono), porque a chave é sorteada e a geração do número não diz nada da caixa dele.
   */
  #epocaNova(h: HistoriaNaMemoria): number | null {
    const s = h.estado;
    if (!s) return null;
    const maior = Math.max(s.atual, epocaDosRamos(this.#perdidas(h)));
    const g = h.dono === this.pessoa ? geracaoMaisNova(this.#d.geracoes()) : geracaoDaEpoca(maior);
    return g === null ? null : epocaSeguinte(maior, g);
  }

  /** As entradas do ramo da lista que perdeu e que este aparelho ainda não tratou (X13-6); `soAsDaqui` = as que ele pode refazer. */
  #perdidas(h: HistoriaNaMemoria, soAsDaqui = false): readonly EntradaDeMembros[] {
    return lerPerdidas(this.#d.guardado, PERDIDAS + h.espaco.nome, soAsDaqui);
  }

  #declaracoes(h: HistoriaNaMemoria): readonly unknown[] {
    return h.lista?.declaracoes ?? [];
  }

  /** A árvore das chaves de uma época que esta entrada abre: 2 com o campo `arvore`. */
  #arvoreNova(h: HistoriaNaMemoria, comArvore = false): 1 | 2 {
    return comArvore || h.estado?.comArvore ? 2 : 1;
  }

  /**
   * Escreve a entrada seguinte da lista. O campo `arvore` (B7) vai quando a lista já o tem ou quando a entrada precisa dele
   * (`comArvore`: um administrador, o escopo `caps`): o app de computador de antes não lê uma lista com o campo, então ele só
   * entra quando alguém usa o que é novo.
   */
  async #escreverLista(h: HistoriaNaMemoria, acao: AcaoDeMembros, campos: () => CamposDaLista | Promise<CamposDaLista>, comArvore = false, faltam?: (linhas: readonly LinhaDoMarco[]) => void): Promise<string> {
    const p = this.#d.membros;
    if (!p || !this.#d.certificado) return 'rede';
    for (let i = 0; i < 3; i++) {
      const c = await campos();
      if (!c) return 'ok';
      const montar = comArvore || h.estado?.comArvore ? montarEntradaComArvore : montarEntradaV2;
      const e = montar({ identidade: this.#d.identidade, certificado: this.#d.certificado }, h.espaco.nome, h.estado?.ultimo ?? null, acao, c, this.#agora());
      const r: RespostaDaEntrada = await p.escrever(h.espaco.nome, e).catch(() => ({ ok: false, erro: 'rede' }));
      if (r.ok) {
        const base = h.lista ?? { registro: [], aparelhos: [], declaracoes: [], nomes: {} };
        this.#usarLista(h, { ...base, registro: [...base.registro, e] });
        await this.#carregarLista(h);
        return 'ok';
      }
      if (r.erro === 'atrasado' && faltam) faltam(r.linhas ?? []);
      else if (r.erro !== 'ordem') return r.erro;
      else await this.#carregarLista(h);
    }
    return 'ordem';
  }

  /**
   * O marco da saída (X13-6): até onde valem as cadeias de quem saiu e de quem ficou de fora de um capítulo fechado. O que a nuvem tem
   * a mais entra na conta. Sem conseguir, a lista diz que ele falta e o `#completar` tenta de novo.
   */
  async #marcar(h: HistoriaNaMemoria): Promise<void> {
    let daNuvem: readonly LinhaDoMarco[] = [];
    const campos = async () => {
      const daqui = h.estado && (await linhasDoMarco(this.#d.armazem, h.porteiro, h.estado, [...this.#docsDaHistoria(h), ...h.ciclo.documentosDoCiclo(), docDoEspaco(h.espaco.nome)]));
      return daqui && { marco: juntarMarcos(daqui, daNuvem) };
    };
    await this.#escreverLista(h, 'marco', campos, true, (linhas) => void (daNuvem = juntarMarcos(daNuvem, linhas))).catch(() => undefined);
  }

  /**
   * O que este aparelho tinha assinado num ramo da lista que perdeu para outro (X13-6; membros §9): pede de novo o que ainda faz
   * sentido. Sem rede, fica para a próxima. As bases vão depois, porque só este aparelho abre o que foi escrito naquele ramo.
   */
  async #refazerPerdidas(h: HistoriaNaMemoria): Promise<void> {
    if (this.#perdidas(h).length === 0 || !h.estado || !this.#d.membros) return;
    let caiu = false;
    const escrever = async (acao: AcaoDeMembros, campos: () => CamposDaLista) => void ((await this.#escreverLista(h, acao, campos)) === 'rede' && (caiu = true));
    for (const x of oQueRefazer(h.estado, this.#perdidas(h, true), enderecoDe(this.#d.identidade.publicas))) {
      if (x.acao === 'aceita') {
        if (x.entrada.v !== 2) continue;
        const { pessoa, papel, escopos, alvo, segredo, chaves } = x.entrada;
        await escrever('aceita', () => (h.fora ? { pessoa, papel, escopos, alvo, segredo, chaves } as CamposDaLista : null));
      } else if (!this.#cuidoDe(h)) continue;
      else if (x.acao === 'sai') await this.tirar(h.id, x.pessoa).catch((e: unknown) => void (e instanceof ErroDoNucleo && e.codigo === 'sem-rede' && (caiu = true)));
      else if (x.acao === 'escopo') await this.#marcarFechado(h, x.escopo.slice(4), x.fechado).catch((e: unknown) => void (e instanceof ErroDoNucleo && e.codigo === 'sem-rede' && (caiu = true)));
      else if (x.acao === 'cancela') await escrever('cancela', () => ({ alvo: x.alvo }));
      else if (x.acao === 'guarda') await escrever('guarda', () => ({ guarda: x.guarda }));
      else if (x.acao === 'papel') {
        await escrever('papel', () => {
          const s = h.estado;
          const m = s?.membros.get(x.pessoa);
          if (!s || !m || !x.escopos) return null;
          return { pessoa: publicasParaJson(m.publicas), papel: x.papel, escopos: x.escopos, chaves: entregasParaEscopos(s, this.#declaracoes(h), this.#d.geracoes(), x.pessoa, x.escopos, { eu: this.pessoa, papel: x.papel }) };
        });
      }
    }
    if (caiu || (await this.#trocarChaves(h)) === 'rede') return;
    this.#d.guardado?.gravar(PERDIDAS + h.espaco.nome, null);
    if (this.#cuidoDe(h)) await this.#fazerBasesDaHistoria(h);
  }

  /** O erro de uma escrita na lista, no código que a tela conhece. */
  #conferirEscrita(r: string): void {
    if (r !== 'ok') throw new ErroDoNucleo(r === 'rede' ? 'sem-rede' : r === 'sem-geracao' ? 'sem-geracao' : 'recusado');
  }

  /**
   * Troca as chaves que pedem troca (RA-1/M1): a época global quando chegou geração nova, quando alguém saiu por conta
   * própria ou quando um membro ainda guarda a chave de agora de um escopo que perdeu; e uma entrada `escopo` com época
   * nova para cada capítulo fechado que alguém perdeu. Depois de cada troca que tira alguém, as bases. Devolve `'ok'` ou o
   * primeiro erro; o que não deu fica pendente na lista e o `#completar` tenta de novo na próxima abertura. Também no
   * aparelho de um administrador (B7), que sorteia as chaves; a geração nova da caixa do dono só o dono troca.
   */
  async #trocarChaves(h: HistoriaNaMemoria): Promise<string> {
    if (!h.estado) return 'ok';
    const ger = this.#d.geracoes();
    const g = geracaoMaisNova(ger);
    const souDono = h.dono === this.pessoa;
    // o ramo da lista que perdeu pode ter dado o mesmo número a outra chave: a época de agora tem de ser maior
    const perdida = epocaDosRamos(this.#perdidas(h));
    const precisaGlobal = (s: EstadoDosMembros) => (souDono && g > (geracaoDaEpoca(s.atual) ?? g)) || rotacoesPendentes(s).global || (perdida > 0 && (s.epocasGlobais.at(-1) ?? 0) <= perdida);
    if (precisaGlobal(h.estado) && this.#epocaNova(h) !== null) {
      const tira = rotacoesPendentes(h.estado).global;
      const res = await this.#escreverLista(h, 'epoca', () => {
        const s = h.estado;
        if (!s || !precisaGlobal(s)) return null;
        const nova = this.#epocaNova(h);
        if (nova === null) return null;
        return { epoca: nova, chaves: entregasParaEpocaGlobal(s, this.#declaracoes(h), ger, nova, { eu: this.pessoa, arvore: this.#arvoreNova(h) }) };
      });
      if (res !== 'ok') return res;
      if (tira) await this.#fazerBasesDaHistoria(h);
    }
    for (const escopo of h.estado ? rotacoesPendentes(h.estado).fechados : []) {
      if (souDono && !ger.has(g)) return 'sem-geracao';
      const res = await this.#escreverLista(h, 'escopo', () => {
        const s = h.estado;
        if (!s || !rotacoesPendentes(s).fechados.includes(escopo)) return null;
        const nova = this.#epocaNova(h);
        if (nova === null) return null;
        return { escopo, fechado: true, epoca: nova, chaves: entregasParaCapitulo(s, this.#declaracoes(h), ger, escopo, true, nova, { eu: this.pessoa, arvore: this.#arvoreNova(h) }) };
      });
      if (res !== 'ok') return res;
      const capId = this.#esqueleto(h).find((x) => `cap:${tagDoCapitulo(x.esq.get('doc'))}` === escopo)?.capId;
      if (capId) await this.#fazerBasesDaHistoria(h, capId);
    }
    return 'ok';
  }

  /**
   * Põe a lista em ordem no aparelho de quem cuida dela (o dono ou um administrador, B7): as chaves que pedem troca e as que
   * faltam a alguém. Dois aparelhos ao mesmo tempo não brigam: a ponte aceita o primeiro, o outro relê e vê que já está feito.
   */
  async #completar(h: HistoriaNaMemoria): Promise<void> {
    await this.#refazerPerdidas(h);
    if (!this.#cuidoDe(h) || !h.estado || !this.#d.membros) return;
    const ger = this.#d.geracoes();
    await this.#trocarChaves(h);
    await this.#marcar(h);
    if (!h.estado) return;
    for (const x of membrosSemAChave(h.estado)) {
      await this.#escreverLista(h, 'papel', () => {
        const s = h.estado;
        const agora = s?.membros.get(x.endereco);
        if (!s || !agora || !agora.escopos) return null;
        const chaves = entregasQueFaltam(s, this.#declaracoes(h), ger, x.endereco, this.pessoa);
        return chaves.length ? { pessoa: publicasParaJson(agora.publicas), papel: agora.papel, escopos: agora.escopos, chaves } : null;
      });
    }
    // B7: o capítulo reaberto na lista que não voltou ao esqueleto (o app fechou no meio): sem isto, só quem cuida o veria
    for (const no of this.#esqueleto(h)) {
      const tag = tagDoCapitulo(no.esq.get('doc'));
      if (!no.escondido || tag === null || h.estado.fechados.has(`cap:${tag}`) || no.esq.get('apagado') === true) continue;
      await this.#mostrarCapitulo(h, no, tag, false);
      await this.#fazerBasesDaHistoria(h, no.capId);
    }
    await this.#refazerBaseDeAntes(h);
  }

  /**
   * B7-3: as bases do esqueleto feitas antes de 24/12/2026 levavam também o que já tinha sido apagado dele: os títulos e os
   * resumos dos capítulos e das cenas, os personagens e as ideias de antes de compartilhar (`estadoDeAgora`, na sincronia). Uma
   * vez por história, cada aparelho que faz base refaz a dele, e o servidor troca a de antes: quem entrar depois não recebe mais
   * aquilo. O que alguém já baixou não volta.
   */
  async #refazerBaseDeAntes(h: HistoriaNaMemoria): Promise<void> {
    const chave = BASE_LIMPA + h.doc.id;
    if (!this.#ehV2(h) || !h.doc.podeFazerBase || (await this.#d.local.lerConfig(chave)) === true) return;
    await h.doc.fazerBase();
    await this.#d.local.gravarConfig(chave, true);
  }

  /**
   * B7: antes do primeiro administrador ou do primeiro escopo `caps`, a história precisa de uma época da árvore 2 (é nela que
   * a chave de todos os capítulos abertos existe). Abre uma, entregue a todos, e grava as bases nela.
   */
  async #garantirArvore2(h: HistoriaNaMemoria): Promise<void> {
    const falta = (s: EstadoDosMembros) => arvoreDaEpoca(s, epocaAtualDoEscopo(s, 'abertos')) !== 2;
    if (!h.estado || !falta(h.estado)) return;
    const ger = this.#d.geracoes();
    const r = await this.#escreverLista(
      h,
      'epoca',
      () => {
        const s = h.estado;
        if (!s || !falta(s)) return null;
        const nova = this.#epocaNova(h);
        if (nova === null) throw new ErroDoNucleo('sem-geracao');
        return { epoca: nova, chaves: entregasParaEpocaGlobal(s, this.#declaracoes(h), ger, nova, { eu: this.pessoa, arvore: 2 }) };
      },
      true,
    );
    this.#conferirEscrita(r);
    await this.#fazerBasesDaHistoria(h);
  }

  /** O documento da história (abre do armazém na primeira vez e fica na memória: é pequeno, sem os textos). */
  #historia(id: string): Promise<HistoriaNaMemoria> {
    const ja = this.#historias.get(id);
    if (ja) return Promise.resolve(ja);
    const abrindo = this.#abrindoHistoria.get(id);
    if (abrindo) return abrindo;
    const p = (async () => {
      this.#vivo();
      const e = this.#entrada(id);
      if (!e) throw new ErroEscrita('nao-existe');
      let h!: HistoriaNaMemoria;
      const porteiro = new PorteiroComLista(this.#d.porteiro, this.pessoa, e.dono, () => this.#desconhecidoNaHistoria(h));
      h = {
        id,
        dono: e.dono,
        doc: null as unknown as Documento,
        ciclo: null as unknown as CicloDoEspaco,
        espaco: e.espaco,
        chaveiros: new Map(),
        porteiro,
        capDocs: new Map(),
        escondidos: new Map(),
        semCapitulo: new Set(),
        comentariosDocs: new Map(),
        planDoc: null,
        conversaDoc: null,
        anuncioDoc: null,
        anuncioVez: 0,
        lista: null,
        estado: null,
        fora: false,
        ultimaBusca: 0,
        buscando: null,
        vigia: null,
        esquecidos: new Set(),
        convertendo: null,
        falhas: new Map(),
        mortos: new Set(),
        arrumando: null,
        arrumarDeNovo: false,
        maisTarde: null,
      };
      const guardada = lerListaDaPonte(this.#lerGuardadoLista(e.espaco.nome));
      if (guardada) this.#usarLista(h, guardada);
      if (this.#d.membros) await this.#carregarLista(h).catch(() => undefined);
      const ciclo = await this.#abrirCiclo(h, e.doc);
      (h as { ciclo: CicloDoEspaco }).ciclo = ciclo;
      this.#ciclos.set(e.espaco.nome, ciclo);
      const doc = await Documento.abrir({
        id: e.doc,
        tipo: TIPO_HISTORIA,
        armazem: this.#d.armazem,
        identidade: this.#d.identidade,
        chaveiro: this.#chaveiroDe(h, e.doc),
        porteiro: h.porteiro,
        canal: this.#d.canal,
        ciclo,
        aoRecusar: (m) => this.#contarRecusa(m),
        ...(this.#d.agora ? { agora: this.#d.agora } : {}),
      }).catch(async (erro: unknown) => {
        this.#ciclos.delete(e.espaco.nome);
        await ciclo.fechar();
        throw erro;
      });
      (h as { doc: Documento }).doc = doc;
      this.#historias.set(id, h);
      this.#abertos.set(doc.id, { doc, espaco: e.espaco.nome, cena: null, usado: Number.MAX_SAFE_INTEGER });
      this.#ligacoes.get(e.espaco.nome)?.vigiados.set(doc.id, this.#ligacoes.get(e.espaco.nome)!.sinc.vigiar(doc, e.espaco.nome));
      this.#observarHistoria(h);
      if (this.#ehV2(h)) await this.#sincronizarSubdocs(h);
      // agora os documentos da história são conhecidos: o que cada um tem do ciclo
      await ciclo.atualizar();
      this.#mudouOCiclo(h);
      ciclo.aoMudar(() => this.#mudouOCiclo(h));
      if (h.estado) void this.#completar(h).catch(() => undefined);
      return h;
    })().finally(() => this.#abrindoHistoria.delete(id));
    this.#abrindoHistoria.set(id, p);
    return p;
  }

  async #soltarHistoria(id: string): Promise<void> {
    const h = this.#historias.get(id);
    if (!h) return;
    if (h.vigia) clearInterval(h.vigia);
    h.vigia = null;
    if (h.maisTarde) clearTimeout(h.maisTarde);
    h.maisTarde = null;
    this.#historias.delete(id);
    this.#ciclos.delete(h.espaco.nome);
    await h.ciclo.fechar().catch(() => undefined);
    if (h.planDoc) await this.#fecharDoc(h.planDoc.id);
    if (h.conversaDoc) await this.#fecharDoc(h.conversaDoc.id);
    for (const d of h.capDocs.values()) await this.#fecharDoc(d.id);
    for (const d of h.escondidos.values()) await this.#fecharDoc(d.id);
    for (const d of h.comentariosDocs.values()) await this.#fecharDoc(d.id);
    await this.#fecharDoc(h.doc.id);
  }

  async #abrirPlanDoc(h: HistoriaNaMemoria): Promise<Documento | null> {
    const docId = this.#docDoPlanejamento(h);
    if (!docId || !this.#podeVer(h, docId)) return null;
    if (h.planDoc && h.planDoc.id === docId) return h.planDoc;
    if (h.fora && (await this.#d.armazem.pedacos(docId)).length === 0) return null;
    const doc = await this.#abrirDoc(docId, TIPO_PLANEJAMENTO, h.espaco.nome, this.#chaveiroDe(h, docId), null, (d) => {
      this.#observarSubdoc(h, d, ['cenas', 'personagens', 'ideias']);
    }, h.porteiro);
    h.planDoc = doc;
    void this.#arrumar(h);
    return doc;
  }

  async #abrirCapDoc(h: HistoriaNaMemoria, capId: string, docId: string): Promise<Documento | null> {
    if (!ehDocDeCapitulo(docId) || !this.#podeVer(h, docId)) return null;
    const ja = h.capDocs.get(capId);
    if (ja && ja.id === docId) return ja;
    if (h.fora && (await this.#d.armazem.pedacos(docId)).length === 0) return null;
    const doc = await this.#abrirDoc(docId, TIPO_CAPITULO, h.espaco.nome, this.#chaveiroDe(h, docId), null, (d) => {
      this.#observarSubdoc(h, d, ['ficha', 'cenas']);
    }, h.porteiro);
    h.capDocs.set(capId, doc);
    void this.#arrumar(h);
    return doc;
  }

  async #sincronizarSubdocs(h: HistoriaNaMemoria): Promise<void> {
    if (!this.#ehV2(h) || this.#fechado) return;
    await this.#abrirPlanDoc(h).catch(() => null);
    for (const tag of this.#tagsForaDoEsqueleto(h)) await this.#abrirEscondido(h, tag).catch(() => null);
    for (const { capId, esq } of this.#esqueleto(h)) {
      const docId = esq.get('doc');
      if (typeof docId === 'string' && this.#podeVer(h, docId)) await this.#abrirCapDoc(h, capId, docId).catch(() => null);
    }
    // quem perdeu a vista de um capítulo não segue com ele aberto, esteja ele no esqueleto ou não (B7)
    for (const abertos of [h.capDocs, h.escondidos]) {
      for (const [chave, doc] of [...abertos]) {
        if (this.#podeVer(h, doc.id)) continue;
        abertos.delete(chave);
        await this.#fecharDoc(doc.id);
      }
    }
    await this.#esquecerSemVista(h).catch(() => undefined);
    this.#refazerHistoria(h);
    void this.#arrumar(h);
  }

  /**
   * RA-2/B3: quem perdeu a vista de um capítulo (o dono o fechou ou tirou o escopo) não guarda mais nada dele no aparelho:
   * o documento do capítulo, as cenas e os `c.*` com a tag dele saem do armazém, NUNCA da ponte (lá continuam para quem vê;
   * se a vista voltar, baixam de novo). O do capítulo sai primeiro: sem ele, o `lerNucleo` (o espelho `.md`) já pula o
   * capítulo e as cenas, mesmo que o resto fique para a próxima vez. Só para quem está na lista com restrição: o dono, quem
   * está fora (o `sairDaHistoria` cuida) e a lista que ainda não chegou não apagam nada.
   */
  async #esquecerSemVista(h: HistoriaNaMemoria): Promise<void> {
    const s = h.estado;
    if (h.dono === this.pessoa || h.fora || this.#fechado || !s || s.versao !== 2 || !s.membros.has(this.pessoa)) return;
    const perdidos = new Map<string, string>(); // `cap:<tag>` → o documento que sai primeiro
    for (const esq of h.doc.y.getMap<Y.Map<unknown>>('capitulos').values()) {
      if (!(esq instanceof Y.Map)) continue;
      const docId = esq.get('doc');
      if (typeof docId !== 'string' || !ehDocDeCapitulo(docId)) continue;
      const escopo = escopoDoDoc(docId);
      if (!escopo?.startsWith('cap:')) continue;
      if (this.#podeVer(h, docId)) h.esquecidos.delete(escopo);
      else if (!h.esquecidos.has(escopo)) perdidos.set(escopo, docId);
    }
    // B7: o que saiu do esqueleto, pela lista. O lugar (`k.<tag>.i`) sai primeiro: sem ele, o `lerNucleo` não acha o resto.
    for (const escopo of s.fechados) {
      if (perdidos.has(escopo)) continue;
      const docDoLugar = docDoEscondido(escopo.slice(4));
      if (this.#podeVer(h, docDoLugar)) h.esquecidos.delete(escopo);
      else if (!h.esquecidos.has(escopo)) perdidos.set(escopo, docDoLugar);
    }
    if (perdidos.size === 0) return;
    const noAparelho = (await this.#d.armazem.documentos()).map((i) => i.id);
    let saiu = false;
    for (const [escopo, primeiro] of perdidos) {
      const docs = noAparelho.filter((id) => escopoDoDoc(id) === escopo).sort((a, b) => Number(b === primeiro) - Number(a === primeiro));
      if (!(await this.#guardarOQueNaoSubiu(h, escopo, docs))) continue;
      if (docs.length > 0) saiu = true;
      let tudo = true;
      for (const id of docs) {
        await this.#fecharDoc(id);
        h.comentariosDocs.delete(id);
        for (const [capId, d] of h.capDocs) if (d.id === id) h.capDocs.delete(capId);
        for (const [tag, d] of h.escondidos) if (d.id === id) h.escondidos.delete(tag);
        await this.#d.armazem.apagarDocumento(id).catch(() => {
          tudo = false;
        });
      }
      if (tudo) h.esquecidos.add(escopo);
    }
    if (saiu) this.#avisar({ origem: 'servidor', ids: [h.id] });
  }

  /**
   * X13-6: o capítulo foi fechado enquanto a pessoa escrevia sem internet, e o que ela escreveu não sobe mais. As cenas em que há algo
   * assim (o que passa do marco do capítulo) viram uma história só dela, como ela as via, antes de o capítulo sair do aparelho.
   * `false` = ainda não dá para saber (o marco vem logo atrás do fechamento) ou a cópia falhou: o capítulo espera.
   */
  async #guardarOQueNaoSubiu(h: HistoriaNaMemoria, escopo: string, docs: readonly string[]): Promise<boolean> {
    const s = h.estado;
    if (!s?.fechados.has(escopo)) return true;
    const eu = enderecoDe(this.#d.identidade.publicas);
    const minhas = new Map<string, number>();
    const doCapitulo: string[] = [];
    for (const doc of docs) {
      const tipo = (await this.#d.armazem.info(doc))?.tipo;
      if (tipo === TIPO_CAPITULO) doCapitulo.push(doc);
      const u = tipo === TIPO_CENA ? await this.#d.armazem.ultimo(doc, eu) : null;
      if (u) minhas.set(doc, u.seq);
    }
    if (minhas.size === 0) return true;
    if (!s.marcosDeCapitulo.has(escopo)) return false;
    for (const [doc, seq] of minhas) if (seq <= (h.porteiro.limite(this.pessoa, eu, doc)?.seq ?? seq)) minhas.delete(doc);
    if (minhas.size === 0) return true;
    const marca = [...minhas].map(([doc, seq]) => `${doc}:${seq}`).sort().join(' ');
    const guardadas = lerCopiasDeCapitulo(await this.#d.local.lerConfig(COPIAS_DE_CAPITULO));
    if (guardadas.some((c) => c.marca === marca)) return true;
    const abertos: Array<{ readonly fim: () => void }> = [];
    let id: string | null = null;
    try {
      const abrir = async (doc: string): Promise<Y.Doc | null> => {
        const x = await this.#yDoAparelho(doc);
        if (x) abertos.push(x);
        return x?.y ?? null;
      };
      const camposDe = (colecao: Colecao, m: Y.Map<unknown>) => Object.fromEntries(camposDoItem(colecao).flatMap((c) => (c === 'apagado' || m.get(c) === undefined ? [] : [[c, m.get(c)]])));
      let capitulo: Record<string, unknown> = {};
      const cenas: Array<{ readonly id: string; readonly ordem: string; readonly campos: Record<string, unknown> }> = [];
      for (const doc of doCapitulo) {
        const y = await abrir(doc);
        for (const [cenaId, m] of y?.getMap<Y.Map<unknown>>('cenas').entries() ?? []) {
          const docCena = m instanceof Y.Map ? docDaCena(cenaId, m) : '';
          if (!minhas.has(docCena) || cenas.some((c) => c.id === cenaId)) continue;
          const texto = await abrir(docCena);
          if (!texto) continue;
          if (y!.getMap('ficha').size > 0) capitulo = camposDe('capitulos', y!.getMap('ficha'));
          cenas.push({ id: cenaId, ordem: typeof m.get('ordem') === 'string' ? (m.get('ordem') as string) : '', campos: { ...camposDe('cenas', m), texto: textoDe(texto) } });
        }
      }
      if (cenas.length === 0) return true;
      const nome = (x: unknown): string => (typeof x === 'string' ? x.trim() : '');
      const historia = nome(this.#ficha(h).get('titulo'));
      const tituloDoCapitulo = nome(capitulo['titulo']);
      id = await this.importar({
        campos: { titulo: tituloDoCapitulo ? `${historia} (${tituloDoCapitulo})` : historia },
        soltas: [],
        capitulos: [{ campos: capitulo, cenas: cenas.sort(porOrdem).map((c) => c.campos) }],
        personagens: [],
        ideias: [],
      });
      await this.descarregar();
      await this.#d.local.gravarConfig(COPIAS_DE_CAPITULO, [...guardadas, { id, historia, capitulo: tituloDoCapitulo, marca, vista: false }]);
      this.#avisar({ origem: 'local', ids: [id] });
      return true;
    } catch {
      if (id !== null) this.estante.mudar(() => void this.#resumos.delete(id!));
      return false;
    } finally {
      for (const x of abertos) x.fim();
    }
  }

  /** As cópias feitas quando um capítulo se fechou enquanto a pessoa escrevia sem internet, e que ela ainda não viu (só deste aparelho). */
  async copiasDeCapitulo(): Promise<CopiaDeCapitulo[]> {
    this.#pronto();
    const vivas = new Set(this.#vivas().map((e) => e.id));
    return lerCopiasDeCapitulo(await this.#d.local.lerConfig(COPIAS_DE_CAPITULO)).filter((c) => !c.vista && vivas.has(c.id)).map(({ id, historia, capitulo }) => ({ id, historia, capitulo }));
  }

  /** A pessoa viu o aviso; a cópia fica na estante. */
  async dispensarCopiaDeCapitulo(id: string): Promise<void> {
    const todas = lerCopiasDeCapitulo(await this.#d.local.lerConfig(COPIAS_DE_CAPITULO));
    await this.#d.local.gravarConfig(COPIAS_DE_CAPITULO, todas.map((c) => (c.id === id ? { ...c, vista: true } : c)));
    this.#avisar({ origem: 'local', ids: [id] });
  }

  #observarSubdoc(h: HistoriaNaMemoria, doc: Documento, mapas: readonly string[]): void {
    const avisar = (ids: string[], tr: Y.Transaction) => {
      if (ids.length) this.#avisar({ origem: tr.local ? 'local' : 'servidor', ids });
    };
    for (const nome of mapas) {
      const mapa = doc.y.getMap<Y.Map<unknown>>(nome);
      mapa.observeDeep((eventos, tr) => {
        const ids = new Set<string>();
        if (nome === 'ficha') ids.add(h.id);
        for (const ev of eventos) {
          if (ev.target === mapa) for (const k of ev.keys.keys()) ids.add(k);
          else if (typeof ev.path[0] === 'string') ids.add(ev.path[0]);
        }
        if (nome === 'cenas' || nome === 'ficha') {
          if (!tr.local) this.#tocarResumo(h.id, false);
          if (nome === 'cenas') {
            this.#refazerHistoria(h);
            if (!tr.local) void this.#arrumar(h);
          }
        }
        avisar([...ids], tr);
      });
    }
    doc.presenca.aoMudar(() => this.#avisarPresenca(h.id));
  }

  #observarHistoria(h: HistoriaNaMemoria): void {
    const y = h.doc.y;
    const avisar = (ids: string[], tr: Y.Transaction) => {
      if (ids.length) this.#avisar({ origem: tr.local ? 'local' : 'servidor', ids });
    };
    y.getMap('meta').observeDeep((_e, tr) => {
      if (!tr.local && this.#ehV2(h)) {
        void this.#sincronizarSubdocs(h).catch(() => undefined);
        avisar([h.id], tr);
      }
    });
    y.getMap('ficha').observeDeep((_e, tr) => {
      if (!tr.local) this.#tocarResumo(h.id, false);
      avisar([h.id], tr);
    });
    for (const nome of MAPAS_DA_HISTORIA) {
      const mapa = y.getMap<Y.Map<unknown>>(nome);
      mapa.observeDeep((eventos, tr) => {
        const ids = new Set<string>();
        for (const ev of eventos) {
          if (ev.target === mapa) for (const k of ev.keys.keys()) ids.add(k);
          else if (typeof ev.path[0] === 'string') ids.add(ev.path[0]);
        }
        if (nome === 'cenas') {
          if (!tr.local) this.#tocarResumo(h.id, false);
          this.#refazerHistoria(h);
          // uma troca de outro aparelho: o que este tem do documento de antes
          if (!tr.local && !this.#ehV2(h)) void this.#arrumar(h);
        }
        if (nome === 'capitulos' && !tr.local && this.#ehV2(h)) {
          void this.#sincronizarSubdocs(h).catch(() => undefined);
        }
        // RA-2/S3: entrada nos mapas da X8 (de um aparelho do dono que ainda não sabia do `formato: 2`)
        if (nome !== 'capitulos' && !tr.local && this.#ehV2(h) && mapa.size > 0) void this.#arrumar(h);
        avisar([...ids], tr);
      });
    }
    h.doc.presenca.aoMudar(() => this.#avisarPresenca(h.id));
  }

  /** O documento das ideias soltas da tentativa que se lê agora. */
  #idDasIdeias(): string | null {
    const t = this.#vista;
    const m = t === null ? null : this.#migracao.get(String(t));
    const id = m instanceof Y.Map ? m.get('ideias') : null;
    return typeof id === 'string' && UUID.test(id) ? id : null;
  }

  async #ideiasDoc(): Promise<Documento> {
    const id = this.#idDasIdeias();
    if (!id) throw new ErroDoNucleo('sem-migracao');
    const ja = this.#abertos.get(id);
    if (ja) return ja.doc;
    return this.#abrirDoc(id, TIPO_IDEIAS_SOLTAS, this.espacoDaEstante.nome, chaveiroDaPessoa(id, this.#d.geracoes()), null, (doc) => {
      doc.y.getMap<Y.Map<unknown>>('ideias').observeDeep((eventos, tr) => {
        const ids = new Set<string>();
        for (const ev of eventos) {
          if (ev.path.length === 0) for (const k of ev.keys.keys()) ids.add(k);
          else if (typeof ev.path[0] === 'string') ids.add(ev.path[0]);
        }
        if (ids.size) this.#avisar({ origem: tr.local ? 'local' : 'servidor', ids: [...ids] });
      });
    });
  }

  /** Abre (ou devolve o aberto) um documento, e o põe sob o sincronizador do espaço dele, se ligado. */
  #abrirDoc(
    id: string,
    tipo: string,
    espaco: string,
    chaveiro: Chaveiro,
    cena: string | null,
    aoAbrir?: (doc: Documento) => void,
    porteiro: Porteiro = this.#d.porteiro,
    papeisQueEscrevem?: ReadonlySet<Papel>,
  ): Promise<Documento> {
    const a = this.#abertos.get(id);
    if (a) {
      if (a.usado !== Number.MAX_SAFE_INTEGER) a.usado = this.#agora();
      return Promise.resolve(a.doc);
    }
    const ja = this.#abrindo.get(id);
    if (ja) return ja;
    const p = (async () => {
      this.#vivo();
      const doc = await Documento.abrir({
        id,
        tipo,
        armazem: this.#d.armazem,
        identidade: this.#d.identidade,
        chaveiro,
        porteiro,
        canal: this.#d.canal,
        ...(this.#ciclos.has(espaco) ? { ciclo: this.#ciclos.get(espaco)! } : {}),
        aoRecusar: (m) => this.#contarRecusa(m),
        ...(papeisQueEscrevem ? { papeisQueEscrevem } : {}),
        ...(tipo === TIPO_CENA ? { versaoACada: INTERVALO_DE_VERSAO, maximoDeVersoes: MAX_VERSOES_POR_CENA } : {}),
        ...(this.#d.agora ? { agora: this.#d.agora } : {}),
      });
      this.#abertos.set(id, { doc, espaco, cena, usado: cena === null ? Number.MAX_SAFE_INTEGER : this.#agora() });
      const l = this.#ligacoes.get(espaco);
      if (l) l.vigiados.set(id, l.sinc.vigiar(doc, espaco));
      if (cena !== null) {
        doc.y.on('update', (_u: Uint8Array, _o: unknown, _y: Y.Doc, tr: Y.Transaction) => this.#avisar({ origem: tr.local ? 'local' : 'servidor', ids: [cena] }));
      }
      aoAbrir?.(doc);
      this.#podar();
      return doc;
    })().finally(() => this.#abrindo.delete(id));
    this.#abrindo.set(id, p);
    return p;
  }

  async #fecharDoc(id: string): Promise<void> {
    const a = this.#abertos.get(id);
    if (!a) return;
    this.#abertos.delete(id);
    this.#presas.delete(id);
    for (const l of this.#ligacoes.values()) {
      l.vigiados.get(id)?.();
      l.vigiados.delete(id);
    }
    await a.doc.fechar().catch(() => undefined);
  }

  /** Fecha as cenas que passaram do máximo (as usadas há mais tempo; as que a tela abriu ficam). */
  #podar(): void {
    const max = this.#d.cenasAbertasMax ?? 30;
    const livres = [...this.#abertos.entries()].filter(([id, a]) => a.cena !== null && !this.#presas.has(id));
    if (livres.length <= max) return;
    livres.sort((a, b) => a[1].usado - b[1].usado);
    for (const [id] of livres.slice(0, livres.length - max)) void this.#fecharDoc(id);
  }

  /** Onde mora o item numa história (`formato: 1` ou `formato: 2`, apenas documentos visíveis). */
  async #ondeEsta(colecao: MapaDaHistoria, id: string): Promise<Onde | null> {
    const procurar = async (): Promise<Onde | null> => {
      for (const h of this.#historias.values()) {
        if (!this.#ehV2(h)) {
          const m = h.doc.y.getMap<Y.Map<unknown>>(colecao).get(id);
          if (m instanceof Y.Map) return { h, doc: h.doc, m };
          continue;
        }
        if (colecao === 'capitulos') {
          const no = this.#esqueleto(h).find((x) => x.capId === id);
          if (no) {
            const docId = no.esq.get('doc');
            const capDoc = typeof docId === 'string' ? await this.#abrirCapDoc(h, id, docId) : null;
            if (capDoc) {
              const ficha = capDoc.y.getMap<unknown>('ficha');
              if (ficha.size > 0 || h.dono === this.pessoa) return { h, doc: capDoc, m: ficha, capId: id, esq: no.esq, esqDoc: no.esqDoc };
            }
          }
          continue;
        }
        if (colecao === 'personagens' || colecao === 'ideias') {
          const plan = await this.#abrirPlanDoc(h);
          const m = plan?.y.getMap<Y.Map<unknown>>(colecao).get(id);
          if (plan && m instanceof Y.Map) return { h, doc: plan, m };
          continue;
        }
        if (colecao === 'cenas') {
          const plan = await this.#abrirPlanDoc(h);
          const ms = plan?.y.getMap<Y.Map<unknown>>('cenas').get(id);
          if (plan && ms instanceof Y.Map && this.#noLugar(h, plan, id, ms)) return { h, doc: plan, m: ms };
          for (const { capId, esq, esqDoc } of this.#esqueleto(h)) {
            const docId = esq.get('doc');
            const capDoc = typeof docId === 'string' ? await this.#abrirCapDoc(h, capId, docId) : null;
            const mc = capDoc?.y.getMap<Y.Map<unknown>>('cenas').get(id);
            if (capDoc && mc instanceof Y.Map && this.#noLugar(h, capDoc, id, mc)) return { h, doc: capDoc, m: mc, capId, esq, esqDoc };
          }
        }
      }
      return null;
    };
    const achou = await procurar();
    if (achou) return achou;
    await this.#todasAsHistorias();
    return procurar();
  }

  async #todasAsHistorias(): Promise<HistoriaNaMemoria[]> {
    const saida: HistoriaNaMemoria[] = [];
    for (const e of this.#vivas()) {
      const h = await this.#historia(e.id).catch(() => null);
      if (h) saida.push(h);
    }
    return saida;
  }

  /** O documento do texto de uma cena (abre se preciso). */
  #docDaCena(h: HistoriaNaMemoria, id: string, m: Y.Map<unknown>): Promise<Documento> {
    const doc = docDaCena(id, m);
    return this.#abrirDoc(
      doc,
      TIPO_CENA,
      h.espaco.nome,
      this.#chaveiroDe(h, doc),
      id,
      (d) => {
        // a cena trocada cujo documento novo ainda não chegou: quando chegar, o que ficou no de antes acha o lugar
        let vazia = antecessoresDe(id, m).length > 0 && d.y.getText('texto').length === 0 && !cenaRica(d);
        if (vazia) {
          d.y.on('update', (_u: Uint8Array, _o: unknown, _y: Y.Doc, tr: Y.Transaction) => {
            if (tr.local || !vazia) return;
            vazia = d.y.getText('texto').length === 0 && !cenaRica(d);
            if (!vazia) void this.#arrumar(h);
          });
        }
        // W2: um app antigo que escreve no `Y.Text` da cena rica, em volta do aviso
        d.y.getText('texto').observe((_e, tr) => {
          if (!tr.local && cenaRica(d)) void this.#arrumar(h);
        });
        if (escritoEmVoltaDoAviso(d.y) !== null) void this.#arrumar(h);
      },
      h.porteiro,
    );
  }

  /** O texto da cena: do documento aberto, ou lido do armazém sem abrir (a árvore e o exportar não abrem cada cena). */
  async #texto(h: HistoriaNaMemoria, id: string, m: Y.Map<unknown>): Promise<string> {
    const doc = docDaCena(id, m);
    const aberto = this.#abertos.get(doc) ?? (this.#abrindo.has(doc) ? { doc: await this.#abrindo.get(doc)! } : null);
    if (aberto) return textoDe(aberto.doc);
    void h;
    const pedacos = await this.#d.armazem.pedacos(doc);
    return textoDoEstado(pedacos.map((p) => p.bytes)) ?? '';
  }

  // ---------- a rede ----------

  /** Os documentos do espaço da estante: ela e as ideias soltas da tentativa que se lê (e da que está sendo montada). */
  #docsDoIndice(): string[] {
    const ids = [this.estante.id];
    for (const t of new Set([this.#tentativa, this.#montando])) {
      const m = t === null ? null : this.#migracao.get(String(t));
      const id = m instanceof Y.Map ? m.get('ideias') : null;
      if (typeof id === 'string' && UUID.test(id)) ids.push(id);
    }
    return ids;
  }

  async #paraReceberNoIndice(id: string): Promise<Documento | null> {
    if (id === this.estante.id) return this.estante;
    if (this.#fechado || !this.#docsDoIndice().includes(id)) return null;
    const ja = this.#abertos.get(id);
    if (ja) return ja.doc;
    if (id === this.#idDasIdeias()) return this.#ideiasDoc().catch(() => null);
    return this.#abrirDoc(id, TIPO_IDEIAS_SOLTAS, this.espacoDaEstante.nome, chaveiroDaPessoa(id, this.#d.geracoes()), null).catch(() => null);
  }

  /** Os documentos de antes de uma cena que ainda não acabaram: o que este aparelho tem deles sobe, e o que falta desce. */
  #deAntes(h: HistoriaNaMemoria, id: string, m: Y.Map<unknown>): string[] {
    const limpos = limposDe(m);
    // os de antes de compartilhar têm a chave só do dono
    const vale = (d: string) => !limpos.has(d) && !h.ciclo?.acabou(d) && !(this.#ehV2(h) && UUID.test(d) && h.dono !== this.pessoa);
    return antecessoresDe(id, m).filter(vale);
  }

  /** Os documentos do espaço de uma história visíveis a esta pessoa. */
  #docsDaHistoria(h: HistoriaNaMemoria): string[] {
    const ids = new Set<string>([h.doc.id]);
    const podeComentar = (docCom: string) => {
      const p = this.#papelEm(h, docCom);
      return p !== null && PAPEIS_QUE_COMENTAM.has(p);
    };
    if (!this.#ehV2(h)) {
      for (const [id, m] of h.doc.y.getMap<Y.Map<unknown>>('cenas').entries()) if (m instanceof Y.Map) {
        ids.add(docDaCena(id, m));
        for (const d of this.#deAntes(h, id, m)) ids.add(d);
      }
      return [...ids];
    }
    // o papel na conversa (`c.*`), não na capa: fora dos `c.*` o comentador é leitor (RA-1/B5)
    const docConv = docDeConversa(h.doc.id);
    if (h.estado && podeComentar(docConv)) ids.add(docConv);
    const planId = this.#docDoPlanejamento(h);
    if (planId && this.#podeVer(h, planId)) {
      ids.add(planId);
      if (h.planDoc) {
        for (const [id, m] of h.planDoc.y.getMap<Y.Map<unknown>>('cenas').entries()) {
          if (!(m instanceof Y.Map)) continue;
          const dc = docDaCena(id, m);
          ids.add(dc);
          const dcom = docDeComentarios(dc);
          if (h.estado && podeComentar(dcom)) ids.add(dcom);
          for (const d of this.#deAntes(h, id, m)) {
            if (this.#podeVer(h, d)) ids.add(d);
            const comDeAntes = comentariosDe(d);
            if (h.estado && comDeAntes && !h.ciclo?.acabou(comDeAntes) && podeComentar(comDeAntes)) ids.add(comDeAntes);
          }
        }
      }
    }
    // B7: o lugar dos escondidos, também o que este aparelho já abriu (o do capítulo reaberto ainda tem a marca dele a subir)
    for (const tag of new Set([...this.#tagsForaDoEsqueleto(h), ...h.escondidos.keys()])) {
      const docDoLugar = docDoEscondido(tag);
      if (this.#podeVer(h, docDoLugar)) ids.add(docDoLugar);
    }
    for (const { capId, esq } of this.#esqueleto(h)) {
      const capDocId = esq.get('doc');
      if (typeof capDocId !== 'string' || !this.#podeVer(h, capDocId)) continue;
      ids.add(capDocId);
      const capDoc = h.capDocs.get(capId);
      if (capDoc) {
        for (const [id, m] of capDoc.y.getMap<Y.Map<unknown>>('cenas').entries()) {
          if (!(m instanceof Y.Map)) continue;
          const dc = docDaCena(id, m);
          ids.add(dc);
          const dcom = docDeComentarios(dc);
          if (h.estado && podeComentar(dcom)) ids.add(dcom);
          for (const d of this.#deAntes(h, id, m)) {
            if (this.#podeVer(h, d)) ids.add(d);
            const comDeAntes = comentariosDe(d);
            if (h.estado && comDeAntes && !h.ciclo?.acabou(comDeAntes) && podeComentar(comDeAntes)) ids.add(comDeAntes);
          }
        }
      }
    }
    return [...ids];
  }

  async #paraReceberNaHistoria(h: HistoriaNaMemoria, doc: string): Promise<Documento | null> {
    if (doc === h.doc.id) return h.doc;
    if (this.#fechado) return null;
    if (!this.#ehV2(h)) {
      for (const [id, m] of h.doc.y.getMap<Y.Map<unknown>>('cenas').entries()) {
        if (m instanceof Y.Map && docDaCena(id, m) === doc) return this.#docDaCena(h, id, m).catch(() => null);
      }
      return this.#abrirSolto(h, doc).catch(() => null);
    }
    if (!this.#podeVer(h, doc)) return null;
    const planId = this.#docDoPlanejamento(h);
    if (planId && doc === planId) return this.#abrirPlanDoc(h).catch(() => null);
    if (doc === docDeConversa(h.doc.id)) {
      const p = this.#papelEm(h, doc);
      if (!p || !PAPEIS_QUE_COMENTAM.has(p)) return null;
      return this.#abrirDocConversa(h).catch(() => null);
    }
    if (ehDocDoEscondido(doc)) {
      const tag = doc.slice(2, 18);
      return h.escondidos.has(tag) || this.#tagsForaDoEsqueleto(h).includes(tag) ? this.#abrirEscondido(h, tag).catch(() => null) : null;
    }
    if (ehDocDeCapitulo(doc)) {
      for (const { capId, esq } of this.#esqueleto(h)) {
        if (esq.get('doc') === doc) return this.#abrirCapDoc(h, capId, doc).catch(() => null);
      }
    }
    const buscarCena = (mapa: Y.Map<Y.Map<unknown>>): { id: string; m: Y.Map<unknown>; dc: string } | null => {
      for (const [id, m] of mapa.entries()) {
        if (!(m instanceof Y.Map)) continue;
        const dc = docDaCena(id, m);
        if (dc === doc || docDeComentarios(dc) === doc) return { id, m, dc };
      }
      return null;
    };
    const plan = h.planDoc ?? (await this.#abrirPlanDoc(h).catch(() => null));
    const achouPlan = plan ? buscarCena(plan.y.getMap<Y.Map<unknown>>('cenas')) : null;
    if (achouPlan) {
      if (doc === achouPlan.dc) return this.#docDaCena(h, achouPlan.id, achouPlan.m).catch(() => null);
      return this.#abrirDocComentarios(h, achouPlan.id, achouPlan.dc).catch(() => null);
    }
    for (const { capId, esq } of this.#esqueleto(h)) {
      const docCapId = esq.get('doc');
      if (typeof docCapId !== 'string' || !this.#podeVer(h, docCapId)) continue;
      const capDoc = h.capDocs.get(capId) ?? (await this.#abrirCapDoc(h, capId, docCapId).catch(() => null));
      const achou = capDoc ? buscarCena(capDoc.y.getMap<Y.Map<unknown>>('cenas')) : null;
      if (achou) {
        if (doc === achou.dc) return this.#docDaCena(h, achou.id, achou.m).catch(() => null);
        return this.#abrirDocComentarios(h, achou.id, achou.dc).catch(() => null);
      }
    }
    return this.#abrirSolto(h, doc).catch(() => null);
  }

  async #ligar(nome: string, espaco: Espaco, documentos: () => string[], abrir: (doc: string) => Promise<Documento | null>): Promise<Ligacao> {
    const lider = this.#d.lider(`${nomeDasAbas(this.pessoa)}:writer:${nome}`);
    const daEstante = espaco.nome === this.espacoDaEstante.nome;
    const transportes = this.#d.caminhos();
    if (transportes.length > 0) this.#comRede = true;
    const sinc = new Sincronizador({
      armazem: this.#d.armazem,
      abrir: async (id, esp) => (esp === espaco.nome ? abrir(id) : daEstante && esp === this.#espacoDoCiclo.nome && id === this.indiceDoCiclo.documento.id ? this.indiceDoCiclo.documento : null),
      ciclo: (esp) => (esp === espaco.nome ? (this.#ciclos.get(esp) ?? null) : null),
      transportes,
      aparelho: new TransporteAparelho(this.#d.canal),
      lider,
      ...(this.#d.conflitos ? { conflitos: this.#d.conflitos } : {}),
      // a base depois da revogação (RA-5/S1 e RA-3/M1) nos documentos abertos; a que começou numa visita acaba depois dela
      bases: { porteiro: (esp) => (esp === espaco.nome ? this.#porteiroDoEspaco(espaco) : this.#d.porteiro), nuvem: this.#d.nuvem, espera: 10_000, parar: () => this.#fechado },
      listas: {
        eu: enderecoDe(this.#d.identidade.publicas),
        porteiro: (esp) => this.#historiaDoEspaco(esp)?.porteiro ?? null,
        ler: async (esp) => {
          const h = this.#historiaDoEspaco(esp);
          return h?.estado && h.lista && !h.fora ? { registro: h.lista.registro as EntradaDeMembros[], aparelhos: h.lista.aparelhos, declaracoes: h.lista.declaracoes } : null;
        },
        recebeu: async (esp, lista) => {
          const h = this.#historiaDoEspaco(esp);
          if (h) await this.#recebeuLista(h, lista);
        },
        nuvemMudou: (esp) => {
          const h = this.#historiaDoEspaco(esp);
          // (a busca que já ia pode ter lido a lista de antes)
          if (h) void (h.buscando ?? Promise.resolve()).then(() => this.#atualizarLista(h)).catch(() => undefined);
        },
      },
    });
    const l: Ligacao = { espaco, sinc, lider, parar: [], vigiados: new Map(), documentos: documentos().join(','), refazer: null };
    this.#ligacoes.set(espaco.nome, l);
    l.parar.push(
      sinc.aoMudar((e) => {
        for (const f of this.#ouvintesDaRede) f(e);
      }),
    );
    if (daEstante) for (const d of [this.estante, this.indiceDoCiclo.documento]) l.vigiados.set(d.id, sinc.vigiar(d));
    for (const [id, a] of this.#abertos) if (a.espaco === espaco.nome) l.vigiados.set(id, sinc.vigiar(a.doc, espaco.nome));
    if (lider && !lider.ehLider) await Promise.race([lider.quandoLider(), dormir(1500)]);
    await Promise.all([
      sinc.abrirEspaco(espaco.nome, async () => documentos(), espaco.sal),
      ...(daEstante ? [sinc.abrirEspaco(this.#espacoDoCiclo.nome, async () => [this.indiceDoCiclo.documento.id], this.#espacoDoCiclo.sal)] : []),
    ]);
    return l;
  }

  async #desligar(l: Ligacao | null): Promise<void> {
    if (!l) return;
    if (this.#ligacoes.get(l.espaco.nome) === l) this.#ligacoes.delete(l.espaco.nome);
    if (l.refazer) clearTimeout(l.refazer);
    for (const f of l.vigiados.values()) f();
    for (const f of l.parar) f();
    await l.sinc.fechar().catch(() => undefined);
    l.lider?.soltar();
  }

  /** Documento novo num espaço ligado (uma cena nova, de outro aparelho): a troca "o que eu tenho" de novo. */
  #refazer(l: Ligacao, documentos: () => string[]): void {
    const ids = documentos().join(',');
    if (ids === l.documentos) return;
    l.documentos = ids;
    if (l.refazer) return;
    l.refazer = setTimeout(() => {
      l.refazer = null;
      if (!this.#fechado && this.#ligacoes.get(l.espaco.nome) === l) void l.sinc.abrirEspaco(l.espaco.nome, async () => documentos(), l.espaco.sal).catch(() => undefined);
    }, 300);
  }

  async #refazerIndice(): Promise<void> {
    if (this.#indice) this.#refazer(this.#indice, () => this.#docsDoIndice());
  }

  #refazerHistoria(h: HistoriaNaMemoria): void {
    const l = this.#ligacoes.get(h.espaco.nome);
    if (l) this.#refazer(l, () => this.#docsDaHistoria(h));
  }

  #historiaDoEspaco(espaco: string): HistoriaNaMemoria | null {
    for (const h of this.#historias.values()) if (h.espaco.nome === espaco) return h;
    return null;
  }

  async #ligarDaHistoria(h: HistoriaNaMemoria): Promise<Ligacao> {
    const ja = this.#ligacoes.get(h.espaco.nome);
    if (ja) return ja;
    return this.#ligar(`historia:${h.id}`, h.espaco, () => this.#docsDaHistoria(h), (doc) => this.#paraReceberNaHistoria(h, doc));
  }

  /** A história aberta na tela fica ligada à rede o tempo todo (a que estava antes volta ao passeio). */
  async ligarHistoria(id: string): Promise<void> {
    this.#vivo();
    if (this.#ligada === id) return;
    const antes = this.#ligada;
    this.#ligada = id;
    if (antes) {
      const hAntes = this.#historias.get(antes);
      if (hAntes) {
        if (hAntes.vigia) {
          clearInterval(hAntes.vigia);
          hAntes.vigia = null;
        }
        await this.anunciarPresenca(antes, null).catch(() => undefined);
        await this.#desligar(this.#ligacoes.get(hAntes.espaco.nome) ?? null);
      }
    }
    const h = await this.#historia(id);
    await this.#ligarDaHistoria(h);
    const vigiar = this.#d.vigiarLista ?? 60_000;
    if (vigiar > 0 && this.#d.membros && !h.vigia) h.vigia = setInterval(() => void this.#atualizarLista(h), vigiar);
    // W2: a história inteira vira rica em segundo plano (com `rico`); o `#arrumar` roda sempre, no fim
    void this.#converterHistoria(h).catch(() => undefined);
  }

  /** Nenhuma história aberta na tela. */
  async soltarHistoria(): Promise<void> {
    const antes = this.#ligada;
    this.#ligada = null;
    const h = antes ? this.#historias.get(antes) : undefined;
    if (h) {
      if (h.vigia) {
        clearInterval(h.vigia);
        h.vigia = null;
      }
      await this.anunciarPresenca(antes!, null).catch(() => undefined);
      await this.#desligar(this.#ligacoes.get(h.espaco.nome) ?? null);
    }
  }

  /**
   * Este aparelho e a nuvem estão iguais num espaço? `subir`: a nuvem tem tudo o que este aparelho tem; `baixar`: este
   * aparelho tem tudo o que a nuvem tem. Sem `nuvem` nas dependências, sim (não há o que conferir); sem resposta, não.
   */
  #contarRecusa(motivo: string): void {
    this.#recusados[motivo] = (this.#recusados[motivo] ?? 0) + 1;
  }

  /**
   * O porteiro de quem escreve num espaço (RA-3/M2): o da história (`h.porteiro`, que conhece os aparelhos dos membros) no
   * espaço de uma história; o da conta na estante.
   */
  #porteiroDoEspaco(espaco: Espaco): Porteiro {
    for (const h of this.#historias.values()) if (h.espaco.nome === espaco.nome) return h.porteiro;
    return this.#d.porteiro;
  }

  /** Os fins e as voltas que este aparelho fez já estão na nuvem? */
  async #cicloSubiu(ciclo: CicloDoEspaco, nuvem: ResumoDaNuvem): Promise<boolean> {
    for (const d of new Set([ciclo.doc, ...ciclo.documentosDoCiclo()])) {
      if (!ciclo.pode('fim', d) || (d !== ciclo.doc && ciclo.estado(d).estado === 'definitivo')) continue;
      const tem = intervalosDe(nuvem.docs[d], this.eu);
      for (const r of await this.#d.armazem.registros(d, { aparelho: this.eu })) {
        if ((r.tipo === 'fim' || r.tipo === 'volta') && !tem.some(([a, b]) => a <= r.seq && b >= r.seq)) return false;
      }
    }
    return true;
  }

  async #emDia(espaco: Espaco, docs: readonly string[], sentido: Sentido): Promise<EmDia> {
    if (!this.#d.nuvem) return 'sim';
    const daEstante = espaco.nome === this.espacoDaEstante.nome;
    const ciclo = this.#ciclos.get(espaco.nome);
    // a história acabou de vez: a nuvem não tem mais nada dela, nem aceita
    if (ciclo?.estadoDoEspaco().estado === 'definitivo') return 'sim';
    const nuvem = await this.#d.nuvem(espaco).catch(() => null);
    if (!nuvem) {
      if (daEstante) {
        this.#fronteira = 'sem-resposta';
        this.#docsNaFronteira = 0;
      }
      return 'sem-resposta';
    }
    if (daEstante) {
      const n = Object.keys(nuvem.docs).length;
      this.#docsNaFronteira = n;
      this.#fronteira = n === 0 ? 'vazia' : 'ok';
    }
    // o conteúdo do que acabou não sobe nem desce mais; o fim e a volta dele, sim
    const contam = ciclo ? docs.filter((d) => !ciclo.acabou(d)) : docs;
    const olhar = ciclo && sentido === 'baixar' ? [...contam, ciclo.doc] : contam;
    const meu = await resumoDoArmazem(this.#d.armazem, olhar);
    if (sentido === 'subir') return subiuTudo(meu, nuvem, contam) && (!ciclo || (await this.#cicloSubiu(ciclo, nuvem))) ? 'sim' : 'nao';
    // só os documentos que valem (o de uma tentativa que caiu pode estar lá até alguém apagar); a lista cresce quando a
    // história chega com cenas novas, e a pergunta se repete. Se um documento já tem estado válido no aparelho cobrindo os
    // aparelhos ativos, envelopes residuais de aparelho revogado não prendem a espera. Só `revogado` é `nunca`
    // (RA-3/M2): o aparelho `desconhecido` (de um coautor, ou um aparelho novo da pessoa que este ainda não conhece) espera,
    // e o porteiro pede a lista de novo.
    if (!baixouTudo(meu, nuvem, olhar, foiRevogado(this.#porteiroDoEspaco(espaco)))) return 'nao';
    // o que falta agora é só de aparelho revogado: prende o documento que este aparelho não tem de jeito nenhum
    const semNada = olhar.some((d) => nuvem.docs[d] && !meu.docs[d] && faltaAqui(undefined, nuvem.docs[d]));
    if (!semNada) return 'sim';
    return (this.#recusados['revogado'] ?? 0) > 0 ? 'nunca' : 'nao';
  }

  #esperarEmDia(espaco: Espaco, docs: () => readonly string[], sentidos: readonly Sentido[], espera = this.#d.esperaDaNuvem ?? MINUTO, sinal?: AbortSignal): Promise<boolean> {
    const soBaixar = sentidos.length === 1 && sentidos[0] === 'baixar';
    return ficarEmDia({
      espera,
      cada: this.#d.perguntarACada,
      parar: () => this.#fechado,
      sinal,
      antes: () => Promise.all([...this.#abertos.values()].filter((a) => a.espaco === espaco.nome).map((a) => a.doc.descarregar().catch(() => undefined))),
      conferir: async () => {
        const rs: EmDia[] = [];
        for (const s of sentidos) rs.push(await this.#emDia(espaco, docs(), s));
        if (rs.every((r) => r === 'sim')) return 'sim';
        // a nuvem que não respondeu ainda pode responder dentro do prazo
        return soBaixar && rs[0] === 'nunca' ? 'nunca' : 'nao';
      },
    });
  }

  #agoraReal(): number {
    return Date.now();
  }

  /**
   * Visita o espaço de uma história que não está ligada (liga, espera ficar em dia com a nuvem nos dois sentidos, desliga).
   * Devolve se ficou em dia. `quais` restringe a conferência a alguns documentos da história (que têm de estar entre os
   * que ela recebe, senão não chegam nunca).
   */
  async #visitarHistoria(id: string, sentidos: readonly Sentido[] = NOS_DOIS_SENTIDOS, espera?: number, sinal?: AbortSignal, quais?: readonly string[]): Promise<boolean> {
    if (sinal?.aborted) return false;
    const h = await this.#historia(id).catch(() => null);
    if (!h || this.#fechado || sinal?.aborted) return false;
    const docs = () => {
      const todos = this.#docsDaHistoria(h);
      if (!quais) return todos;
      const recebe = new Set(todos);
      return quais.filter((d) => recebe.has(d));
    };
    const ja = this.#ligacoes.get(h.espaco.nome);
    if (ja) return this.#esperarEmDia(h.espaco, docs, sentidos, espera, sinal);
    const l = await this.#ligarDaHistoria(h);
    try {
      return await this.#esperarEmDia(h.espaco, docs, sentidos, espera, sinal);
    } finally {
      if (this.#ligada !== id && !this.#naMidia.has(id)) await this.#desligar(l);
    }
  }

  /** As histórias que estão recebendo o que veio numa mídia: a visita que acaba no meio não as desliga. */
  readonly #naMidia = new Set<string>();

  /**
   * O Writer inteiro numa mídia (M1, `docs/ARQUITETURA.md` §7.6.1): a estante primeiro, que é quem conta das histórias, e cada história, também as
   * fechadas e as que acabaram (o fim ainda tem de andar). Uma história de que a pessoa saiu não vai.
   */
  paraAMidia(): AppNaMidia {
    const daEstante = async () => (await this.#indice?.sinc.espacosParaLevar()) ?? [];
    return {
      app: 'writer',
      armazem: this.#d.armazem,
      descarregar: () => this.descarregar(),
      contar: (docs) => {
        const vistos = new Set(docs.map((d) => d.espaco));
        return this.#aVisitar().filter((e) => vistos.has(e.espaco.nome)).length;
      },
      espacos: async () => {
        const saida = await daEstante();
        for (const e of this.#aVisitar()) {
          const h = await this.#historia(e.id).catch(() => null);
          if (!h || h.fora) continue;
          const { lista } = h;
          saida.push({
            espaco: h.espaco.nome,
            docs: [...new Set([...this.#docsDaHistoria(h), h.ciclo.doc, ...h.ciclo.documentosDoCiclo()])],
            lista: h.estado && lista ? { registro: lista.registro as EntradaDeMembros[], aparelhos: lista.aparelhos, declaracoes: lista.declaracoes } : null,
          });
        }
        return saida;
      },
      comEspaco: async (espaco, f) => {
        if (this.#fechado) return false;
        if ((await daEstante()).some((e) => e.espaco === espaco)) {
          if (!this.#indice) return false;
          await f(this.#indice.sinc);
          await this.descarregar();
          return true;
        }
        const e = this.#aVisitar().find((x) => x.espaco.nome === espaco);
        const h = e ? await this.#historia(e.id).catch(() => null) : null;
        if (!h) return false;
        this.#naMidia.add(h.id);
        try {
          const l = await this.#ligarDaHistoria(h);
          await f(l.sinc);
          await this.descarregar();
        } finally {
          this.#naMidia.delete(h.id);
          if (this.#ligada !== h.id) {
            await this.#desligar(this.#ligacoes.get(h.espaco.nome) ?? null);
            // com uma nuvem, o que a mídia trouxe sobe logo
            this.#agendarVisita(h.id);
          }
        }
        return true;
      },
    };
  }

  /** Este aparelho sabe pela nuvem os fins definitivos? */
  get temNuvem(): boolean {
    return this.#indice?.sinc.temNuvem ?? false;
  }

  /** O servidor passou a conhecer um aparelho que ele recusava: a troca de novo, no que está ligado. */
  trocarDeNovo(): void {
    for (const l of this.#ligacoes.values()) l.sinc.trocarDeNovo();
  }

  /** Uma história mexida sem estar ligada: o que mudou sobe logo (numa visita curta, uma de cada vez). */
  #agendarVisita(id: string): void {
    if (this.#ligada === id || this.#fechado || this.#montando !== null || !this.#comRede) return;
    void this.#visitas.visitar(id, ['subir']);
  }

  /** O passeio de fundo: visita o espaço de cada história (uma de cada vez), para ter tudo mesmo sem abrir. */
  passear(): Promise<void> {
    return this.#visitas.passear();
  }

  /** As visitas do passeio não entram na fila das mexidas: o que a pessoa muda sobe sem esperar por elas. */
  async #umPasseio(sinal: AbortSignal): Promise<void> {
    try {
      const lista = this.#vivas().filter((e) => this.#ligada !== e.id);
      this.#historiasTotal = lista.length;
      this.#historiasConcluidas = 0;
      this.#avisarProgresso();
      for (const e of lista) {
        if (this.#fechado) return;
        await this.#visitarHistoria(e.id, NOS_DOIS_SENTIDOS, 20_000, sinal).catch(() => false);
        this.#historiasConcluidas++;
        this.#avisarProgresso();
      }
      // as que acabaram não contam para a pessoa, mas o fim delas ainda tem de subir, chegar aos outros aparelhos e limpar
      for (const e of this.#aVisitar()) {
        if (this.#fechado) return;
        if (this.#morta(e) && this.#ligada !== e.id) await this.#visitarHistoria(e.id, NOS_DOIS_SENTIDOS, 20_000, sinal).catch(() => false);
      }
      this.#ultimaVez = Date.now();
    } finally {
      this.#historiasTotal = 0;
      this.#historiasConcluidas = 0;
    }
  }

  /**
   * Tudo igual à nuvem, nos dois sentidos (a estante, as ideias e cada história)? Espera até `espera` ms. É o que o Sair
   * do site confere antes de apagar (§14.5) e o que a migração confere antes de dizer `feita` (§14.6, passo 6).
   * Devolve as histórias que não ficaram em dia (vazio = tudo certo).
   */
  async sincronizarTudo(o: { readonly sentidos?: readonly Sentido[]; readonly espera?: number; readonly soEstante?: boolean; readonly sinal?: AbortSignal } = {}): Promise<{ readonly estante: boolean; readonly historias: string[] }> {
    this.#vivo();
    if (o.sinal?.aborted) return { estante: false, historias: [] };
    const sentidos = o.sentidos ?? NOS_DOIS_SENTIDOS;
    await this.descarregar();
    const estante = await this.#esperarEmDia(this.espacoDaEstante, () => this.#docsDoIndice(), sentidos, o.espera, o.sinal);
    // FB-0049/0052: quem chega a uma conta que já passou só precisa da estante (as histórias vêm pelo passeio, por trás)
    if (o.soEstante || o.sinal?.aborted) return { estante, historias: [] };
    const faltam: string[] = [];
    const apenasSubir = sentidos.length === 1 && sentidos[0] === 'subir';
    for (const e of this.#aVisitar()) {
      if (apenasSubir && e.dono !== this.pessoa) {
        const fora = e.m.get('fora') === true || this.#historias.get(e.id)?.fora === true;
        const papel = this.#historias.get(e.id)?.estado?.membros.get(this.pessoa)?.papel ?? e.papel;
        if (fora || papel === 'leitor') continue;
      }
      if (!(await this.#visitarHistoria(e.id, sentidos, o.espera, o.sinal))) faltam.push(e.id);
    }
    return { estante, historias: faltam };
  }

  diagnostico(): DiagnosticoDoNucleo {
    return {
      espaco: this.espacoDaEstante.nome.slice(0, 8),
      fronteira: this.#fronteira,
      docsNaFronteira: this.#docsNaFronteira,
      recusados: { ...this.#recusados },
      tentativas: this.tentativas().map((x) => x.tentativa),
      pronta: this.pronta,
      rede: this.estadoDaRede(),
    };
  }

  estadoDaRede(): EstadoDaRede | null {
    return this.#indice?.sinc.estado() ?? null;
  }

  /**
   * Como está o servidor da rede (X13-8) para a estante e o que está aberto: `ao-vivo` só se todos estão em dia por ele. `null` = não há, ou
   * outra aba cuida.
   */
  servidorDaRede(): PorqueDoTransporte | null {
    let pior: PorqueDoTransporte | null = null;
    for (const l of this.#ligacoes.values()) {
      const e = l.sinc.estado();
      const c = e.lider ? e.caminhos.find((x) => x.id === REDE)?.capacidade : undefined;
      if (!c) return null;
      if (pior === null || pior === 'ao-vivo') pior = c.porque;
    }
    return pior;
  }

  aoMudarRede(f: (e: EstadoDaRede) => void): () => void {
    this.#ouvintesDaRede.add(f);
    return () => void this.#ouvintesDaRede.delete(f);
  }

  progressoDaNuvem(): ProgressoDaNuvem {
    let enviando = 0;
    let recebendo = 0;
    let naoSubiram = 0;
    for (const c of this.#progressoPorCaminho.values()) {
      enviando += c.enviando;
      recebendo += c.recebendo;
      naoSubiram += c.naoSubiram;
    }
    return {
      enviando,
      pendentes: enviando + this.#visitas.pendentes,
      recebendo,
      naoSubiram,
      historiasConcluidas: this.#historiasConcluidas,
      historiasTotal: this.#historiasTotal,
      passeando: this.#visitas.passeando,
      ultimaVez: this.#ultimaVez,
    };
  }

  aoMudarProgresso(f: (p: ProgressoDaNuvem) => void): () => void {
    this.#ouvintesDoProgresso.add(f);
    return () => void this.#ouvintesDoProgresso.delete(f);
  }

  /**
   * O progresso de um caminho; `de` = quem avisa (a ponte de cada história; sem ele, um caminho só). `naoSubiram`
   * (RA-1/M3): as mudanças grandes que a nuvem recusou, que a Nuvem mostra como problema.
   */
  registrarProgressoTransporte(p: { readonly enviando: number; readonly recebendo: number; readonly ultimaVez: number | null; readonly naoSubiram?: number }, de: unknown = null): void {
    const naoSubiram = p.naoSubiram ?? 0;
    if (p.enviando > 0 || p.recebendo > 0 || naoSubiram > 0) this.#progressoPorCaminho.set(de, { enviando: p.enviando, recebendo: p.recebendo, naoSubiram });
    else this.#progressoPorCaminho.delete(de);
    if (p.ultimaVez !== null) this.#ultimaVez = Math.max(this.#ultimaVez ?? 0, p.ultimaVez);
    this.#avisarProgresso();
  }

  #avisarProgresso(): void {
    const p = this.progressoDaNuvem();
    for (const f of [...this.#ouvintesDoProgresso]) f(p);
  }

  /** O porteiro aprendeu certificados ou revogações: os avisos e as bases são conferidos de novo. Devolve quantas bases fez. */
  async porteiroMudou(): Promise<number> {
    const feitas = await Promise.all([...this.#ligacoes.values()].map((l) => l.sinc.porteiroMudou()));
    return feitas.reduce((a, b) => a + b, 0);
  }

  /** Avisa a cada mudança (daqui, de outra aba ou de outro aparelho), com os ids que mudaram (como o armazém de hoje). */
  aoMudar(f: (m: Mudanca) => void): () => void {
    this.#ouvintes.add(f);
    return () => void this.#ouvintes.delete(f);
  }

  #avisar(m: Mudanca): void {
    for (const f of [...this.#ouvintes]) {
      try {
        f(m);
      } catch {
        // um ouvinte com defeito não derruba a gravação
      }
    }
  }

  #mudouEstante(tr: Y.Transaction): void {
    if (this.#fechado) return;
    const ids = new Set<string>();
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    type Tipo = Y.AbstractType<any>;
    const resumos = this.#resumos as Tipo;
    const migradas = this.#migradas as Tipo;
    const ehLista = (t: Tipo | null) => t !== null && (t === resumos || t.parent === migradas);
    for (const [tipo, chaves] of tr.changed) {
      const t = tipo as Tipo;
      if (ehLista(t)) {
        for (const k of chaves) if (k) ids.add(k);
        continue;
      }
      // a mudança dentro de uma entrada: sobe até a entrada (a filha de uma lista)
      for (let x: Tipo | null = t; x?.parent; x = x.parent as Tipo) {
        if (ehLista(x.parent as Tipo)) {
          const k = x._item?.parentSub;
          if (k) ids.add(k);
          break;
        }
      }
    }
    // outro aparelho terminou a migração (ou a marca chegou agora)
    if (!tr.local && this.#montando === null) {
      const feita = this.#tentativaFeita();
      if (feita !== null && feita !== this.#tentativa) {
        this.#tentativa = feita;
        void this.#pronta().catch(() => undefined);
      }
    }
    void this.#refazerIndice();
    if (ids.size) this.#avisar({ origem: tr.local ? 'local' : 'servidor', ids: [...ids] });
  }

  /** Grava agora o que estava esperando (sair da página). */
  async descarregar(): Promise<void> {
    await Promise.all([this.estante, this.indiceDoCiclo.documento, ...[...this.#abertos.values()].map((a) => a.doc)].map((d) => d.descarregar().catch(() => undefined)));
  }

  async fechar(): Promise<void> {
    if (this.#fechado) return;
    await this.descarregar();
    this.#fechado = true;
    for (const h of this.#historias.values()) {
      if (h.vigia) {
        clearInterval(h.vigia);
        h.vigia = null;
      }
      if (h.maisTarde) clearTimeout(h.maisTarde);
      h.maisTarde = null;
    }
    await this.#visitas.fechar();
    // a conversão (W2) e o `#arrumar` que estavam no meio terminam antes de os documentos fecharem
    await Promise.all([...this.#convertendo.values(), ...[...this.#historias.values()].flatMap((h) => [h.convertendo, h.arrumando])].map((p) => p?.catch(() => undefined)));
    await Promise.all([...this.#abrindo.values(), ...this.#abrindoHistoria.values()].map((p) => p.catch(() => undefined)));
    for (const l of [...this.#ligacoes.values()]) await this.#desligar(l);
    for (const c of this.#ciclos.values()) await c.fechar().catch(() => undefined);
    this.#ciclos.clear();
    for (const id of [...this.#abertos.keys()]) await this.#fecharDoc(id);
    this.#historias.clear();
    await this.estante.fechar().catch(() => undefined);
    await this.indiceDoCiclo.documento.fechar().catch(() => undefined);
    this.#ouvintes.clear();
    this.#ouvintesDaRede.clear();
    this.#ouvintesDoProgresso.clear();
    this.#ouvintesDosMembros.clear();
    this.#ouvintesDaPresenca.clear();
  }

  #vivo(): void {
    if (this.#fechado) throw new ErroDoNucleo('fechado');
  }

  #pronto(): void {
    this.#vivo();
    if (this.#vista === null) throw new ErroDoNucleo('sem-migracao');
  }

  // ---------- o básico (as entidades) ----------

  /** A próxima versão (HLC), nunca atrás das que o item já tem. */
  #carimbo(...itens: Array<Y.Map<unknown> | null | undefined>): string {
    for (const m of itens) for (const v of Object.values(m ? versoesDoItem(m) : {})) if (ehHlc(v)) this.#relogio.absorver(v);
    return this.#relogio.agora();
  }

  #ficha(h: HistoriaNaMemoria): Y.Map<unknown> {
    return h.doc.y.getMap<unknown>('ficha');
  }

  async #entidade<C extends Colecao>(colecao: C, id: string, h: HistoriaNaMemoria | null, m: Y.Map<unknown>, esq?: Y.Map<unknown>): Promise<Entidade<C>> {
    const texto = colecao === 'cenas' && h ? await this.#texto(h, id, m) : '';
    const ent = entidadeDoItem(colecao, id, m, this.dono, texto) as unknown as Record<string, unknown>;
    if (h && colecao !== 'historias' && typeof ent['historia'] === 'string') ent['historia'] = h.id;
    if (colecao === 'capitulos' && esq) {
      const ordem = esq.get('ordem');
      if (typeof ordem === 'string') ent['ordem'] = ordem;
      if (esq.get('apagado') === true) ent['apagado'] = true;
    }
    if (h && ((colecao === 'cenas' && this.#cenaMorta(h, id, m)) || (colecao === 'capitulos' && this.#capituloMorto(h, id, esq ?? m)))) ent['apagado'] = true;
    return ent as unknown as Entidade<C>;
  }

  /** A história: da ficha, ou do resumo da estante se a ficha ainda não chegou a este aparelho. */
  async #lerHistoria(id: string, comApagadas = false): Promise<Historia> {
    const e = this.#entrada(id);
    if (!e) throw new ErroEscrita('nao-existe');
    const h = await this.#historia(id);
    const ficha = this.#ficha(h);
    const ent = entidadeDoItem('historias', id, ficha.size > 0 ? ficha : e.m, this.dono);
    const morta = ent.apagado || this.#morta(e);
    if (morta && !comApagadas) throw new ErroEscrita('nao-existe');
    return morta ? { ...ent, apagado: true } : ent;
  }

  /** Um item de uma história (capítulo, cena, personagem) ou uma ideia: onde ele está. */
  async #achar(colecao: Exclude<Colecao, 'historias'>, id: string): Promise<(Omit<Onde, 'h'> & { readonly h: HistoriaNaMemoria | null }) | null> {
    if (colecao === 'ideias') {
      const ideias = await this.#ideiasDoc();
      const m = ideias.y.getMap<Y.Map<unknown>>('ideias').get(id);
      if (m instanceof Y.Map) return { h: null, doc: ideias, m };
    }
    return this.#ondeEsta(colecao, id);
  }

  async #um<C extends Exclude<Colecao, 'historias'>>(colecao: C, id: string, comApagados = false): Promise<Omit<Onde, 'h'> & { readonly h: HistoriaNaMemoria | null; readonly e: Entidade<C> }> {
    this.#pronto();
    const a = await this.#achar(colecao, id);
    if (!a) throw new ErroEscrita('nao-existe');
    const e = await this.#entidade(colecao, id, a.h, a.m, a.esq);
    if (e.apagado && !comApagados) throw new ErroEscrita('nao-existe');
    return { ...a, e };
  }

  /** Os itens visíveis de um mapa de uma história (sem os apagados, a não ser que peça). */
  async #lista<C extends MapaDaHistoria>(colecao: C, h: HistoriaNaMemoria, comApagados = false, comTexto = true): Promise<Entidade<C>[]> {
    const saida: Entidade<C>[] = [];
    const morto = (id: string, m: Y.Map<unknown>): boolean =>
      colecao === 'cenas' ? this.#cenaMorta(h, id, m) : colecao === 'capitulos' ? this.#capituloMorto(h, id, m) : m.get('apagado') === true;
    if (!this.#ehV2(h)) {
      for (const [id, m] of h.doc.y.getMap<Y.Map<unknown>>(colecao).entries()) {
        if (!(m instanceof Y.Map) || (!comApagados && morto(id, m))) continue;
        saida.push(comTexto ? await this.#entidade(colecao, id, h, m) : entidadeDoItem(colecao, id, m, this.dono));
      }
      return saida;
    }
    if (colecao === 'capitulos') {
      for (const { capId, esq } of this.#esqueleto(h)) {
        if (!comApagados && this.#capituloMorto(h, capId, esq)) continue;
        const docId = esq.get('doc');
        const capDoc = typeof docId === 'string' ? await this.#abrirCapDoc(h, capId, docId) : null;
        if (!capDoc) continue;
        const ficha = capDoc.y.getMap<unknown>('ficha');
        if (ficha.size === 0 && h.dono !== this.pessoa) continue;
        if (!comApagados && ficha.get('apagado') === true) continue;
        saida.push((await this.#entidade('capitulos', capId, h, ficha, esq)) as unknown as Entidade<C>);
      }
      return saida;
    }
    if (colecao === 'personagens' || colecao === 'ideias') {
      const plan = await this.#abrirPlanDoc(h);
      if (!plan) return saida;
      for (const [id, m] of plan.y.getMap<Y.Map<unknown>>(colecao).entries()) {
        if (!(m instanceof Y.Map) || (!comApagados && m.get('apagado') === true)) continue;
        const ent = entidadeDoItem(colecao, id, m, this.dono) as unknown as Record<string, unknown>;
        ent['historia'] = h.id;
        saida.push(ent as unknown as Entidade<C>);
      }
      return saida;
    }
    // cenas (sem o texto, o `apagado` também tem de dizer o que o ciclo diz)
    const plan = await this.#abrirPlanDoc(h);
    if (plan) {
      for (const [id, m] of plan.y.getMap<Y.Map<unknown>>('cenas').entries()) {
        if (!(m instanceof Y.Map) || !this.#noLugar(h, plan, id, m) || (!comApagados && morto(id, m))) continue;
        if (comTexto) {
          saida.push((await this.#entidade('cenas', id, h, m)) as unknown as Entidade<C>);
        } else {
          const ent = entidadeDoItem('cenas', id, m, this.dono) as unknown as Record<string, unknown>;
          ent['historia'] = h.id;
          if (morto(id, m)) ent['apagado'] = true;
          saida.push(ent as unknown as Entidade<C>);
        }
      }
    }
    for (const { capId, esq } of this.#esqueleto(h)) {
      if (!comApagados && this.#capituloMorto(h, capId, esq)) continue;
      const docId = esq.get('doc');
      const capDoc = typeof docId === 'string' ? await this.#abrirCapDoc(h, capId, docId) : null;
      if (!capDoc) continue;
      const ficha = capDoc.y.getMap<unknown>('ficha');
      if (ficha.size === 0 && h.dono !== this.pessoa) continue;
      if (!comApagados && ficha.get('apagado') === true) continue;
      for (const [id, m] of capDoc.y.getMap<Y.Map<unknown>>('cenas').entries()) {
        if (!(m instanceof Y.Map) || !this.#noLugar(h, capDoc, id, m) || (!comApagados && morto(id, m))) continue;
        if (comTexto) {
          saida.push((await this.#entidade('cenas', id, h, m)) as unknown as Entidade<C>);
        } else {
          const ent = entidadeDoItem('cenas', id, m, this.dono) as unknown as Record<string, unknown>;
          ent['historia'] = h.id;
          if (morto(id, m)) ent['apagado'] = true;
          saida.push(ent as unknown as Entidade<C>);
        }
      }
    }
    return saida;
  }

  /** Muda itens de um documento numa transação, e avisa a estante e a rede. */
  #mudar(doc: Documento, h: HistoriaNaMemoria | null, f: () => void, tocar = true): void {
    if (!doc.podeEscrever) throw new ErroDoNucleo('sem-permissao');
    doc.mudar(f);
    if (h) {
      if (tocar) this.#tocarResumo(h.id);
      this.#agendarVisita(h.id);
    }
  }

  /** A ficha da história e o esqueleto dos capítulos são do dono e do administrador (B7); o coautor só os lê. */
  #exigirEscritaFicha(h: HistoriaNaMemoria): void {
    const papel = this.#papelEm(h, h.doc.id);
    if (papel !== 'dono' && papel !== 'admin') throw new ErroDoNucleo('sem-permissao');
  }

  /**
   * Traz de volta um item apagado. Uma história volta com tudo o que foi apagado junto com ela, e só pelo dono, como o
   * `apagarHistoria` (RA-2/B4: quem está fora de um capítulo fechado traria o esqueleto sem aquele capítulo). Desde a AP-5,
   * pela base, nas 48 h (depois, `definitivo`); a marca de antes da AP-5 continua sendo tirada como sempre foi.
   */
  async restaurar(colecao: Colecao, id: string): Promise<void> {
    this.#pronto();
    if (colecao === 'historias') {
      const h = await this.#historia(id);
      if (h.dono !== this.pessoa) throw new ErroDoNucleo('so-dono');
      // o índice diz que outro aparelho a apagou, e o fim ainda não chegou aqui: sem ele não há o que desfazer
      if (h.ciclo.estadoDoEspaco().estado === 'vivo' && this.indiceDoCiclo.lixeira().some((x) => x.doc === h.ciclo.doc)) {
        if (this.#ligada !== h.id) await this.#visitarHistoria(h.id, ['baixar'], 20_000).catch(() => false);
        if (h.ciclo.estadoDoEspaco().estado === 'vivo') throw new ErroDoNucleo('sem-rede');
      }
      if (h.ciclo.estadoDoEspaco().estado !== 'vivo') {
        await h.ciclo.restaurarEspaco();
        this.#mudouOCiclo(h);
        await this.#trazerIdeias(h);
        this.#agendarVisita(h.id);
      }
      const ficha = this.#ficha(h);
      if (ficha.get('apagado') !== true) return;
      const quando = versoesDoItem(ficha)['apagado'];
      if (this.#ehV2(h)) {
        const v = this.#carimbo(ficha);
        const nos = this.#esqueleto(h);
        const voltar = (esq: Y.Map<unknown>) => {
          if (esq.get('apagado') === true && versoesDoItem(esq)['apagado'] === quando) gravarNoItem(esq, { apagado: false }, v);
        };
        this.#mudar(h.doc, h, () => {
          gravarNoItem(ficha, { apagado: false }, v);
          for (const x of nos) if (!x.escondido) voltar(x.esq);
        });
        this.#mudarEsqueleto(h, nos.filter((x) => x.escondido), voltar);
        const plan = await this.#abrirPlanDoc(h);
        if (plan && plan.podeEscrever) {
          this.#mudar(plan, h, () => {
            for (const c of ['cenas', 'personagens'] as const) {
              for (const [, m] of plan.y.getMap<Y.Map<unknown>>(c).entries()) {
                if (m instanceof Y.Map && m.get('apagado') === true && versoesDoItem(m)['apagado'] === quando) gravarNoItem(m, { apagado: false }, v);
              }
            }
          });
        }
        for (const { capId, esq } of nos) {
          const docId = esq.get('doc');
          const capDoc = typeof docId === 'string' ? await this.#abrirCapDoc(h, capId, docId) : null;
          if (!capDoc || !capDoc.podeEscrever) continue;
          const capFicha = capDoc.y.getMap<unknown>('ficha');
          this.#mudar(capDoc, h, () => {
            if (capFicha.get('apagado') === true && versoesDoItem(capFicha)['apagado'] === quando) gravarNoItem(capFicha, { apagado: false }, v);
            for (const [, m] of capDoc.y.getMap<Y.Map<unknown>>('cenas').entries()) {
              if (m instanceof Y.Map && m.get('apagado') === true && versoesDoItem(m)['apagado'] === quando) gravarNoItem(m, { apagado: false }, v);
            }
          });
        }
        return;
      }
      this.#mudar(h.doc, h, () => {
        const v = this.#carimbo(ficha);
        gravarNoItem(ficha, { apagado: false }, v);
        for (const c of DA_HISTORIA) {
          for (const [, m] of h.doc.y.getMap<Y.Map<unknown>>(c).entries()) {
            if (m instanceof Y.Map && m.get('apagado') === true && versoesDoItem(m)['apagado'] === quando) gravarNoItem(m, { apagado: false }, v);
          }
        }
      });
      return;
    }
    const a = await this.#achar(colecao, id);
    if (!a) throw new ErroEscrita('nao-existe');
    if (a.h && (colecao === 'capitulos' || colecao === 'cenas')) {
      const doc = colecao === 'cenas' ? docDaCena(id, a.m) : this.#docDoCapitulo(id, a.esq);
      if (this.#apagadoNoCiclo(a.h, doc)) await this.#restaurarDocs(a.h, colecao === 'cenas' ? [doc] : this.#doMesmoLote(a.h, doc));
    }
    if (colecao === 'capitulos' && a.h && this.#ehV2(a.h)) {
      this.#exigirEscritaFicha(a.h);
      if (a.m.get('apagado') !== true && a.esq?.get('apagado') !== true) return;
      const quando = versoesDoItem(a.m)['apagado'] ?? (a.esq ? versoesDoItem(a.esq)['apagado'] : undefined);
      const v = this.#carimbo(a.m, a.esq);
      if (a.esq) this.#mudar(a.esqDoc ?? a.h.doc, a.h, () => void gravarNoItem(a.esq!, { apagado: false }, v), false);
      this.#mudar(a.doc, a.h, () => {
        if (a.m.get('apagado') === true) gravarNoItem(a.m, { apagado: false }, v);
        for (const [, m] of a.doc.y.getMap<Y.Map<unknown>>('cenas').entries()) {
          if (m instanceof Y.Map && m.get('capitulo') === id && m.get('apagado') === true && versoesDoItem(m)['apagado'] === quando) gravarNoItem(m, { apagado: false }, v);
        }
      });
      return;
    }
    if (a.m.get('apagado') !== true) return;
    const quando = versoesDoItem(a.m)['apagado'];
    this.#mudar(a.doc, a.h, () => {
      const v = this.#carimbo(a.m);
      gravarNoItem(a.m, { apagado: false }, v);
      if (colecao === 'capitulos' && a.h) {
        for (const [, m] of a.h.doc.y.getMap<Y.Map<unknown>>('cenas').entries()) {
          if (m instanceof Y.Map && m.get('capitulo') === id && m.get('apagado') === true && versoesDoItem(m)['apagado'] === quando) gravarNoItem(m, { apagado: false }, v);
        }
      }
    });
  }

  // ---------- histórias ----------

  /** As histórias, da mais nova para a mais antiga (do resumo da estante: não abre as histórias). */
  async historias(): Promise<Historia[]> {
    this.#pronto();
    return this.#vivas()
      .map((e) => {
        const h = this.#historias.get(e.id);
        const ficha = h ? this.#ficha(h) : null;
        return entidadeDoItem('historias', e.id, ficha && ficha.size > 0 ? ficha : e.m, this.dono);
      })
      .filter((h) => !h.apagado)
      .sort((a, b) => (a.id < b.id ? 1 : -1));
  }

  /** Quando cada história viva mudou pela última vez (ms; o `mudou` do resumo, que quem escreve atualiza): a ordem da estante. */
  async ultimasEdicoes(): Promise<Record<string, number>> {
    this.#pronto();
    const ultima: Record<string, number> = {};
    for (const e of this.#vivas()) {
      const mudou = e.m.get('mudou');
      ultima[e.id] = Math.max(partesHlc(entidadeDoItem('historias', e.id, e.m, this.dono).versao).tempo, typeof mudou === 'number' ? mudou : 0);
    }
    return ultima;
  }

  historia(id: string): Promise<Historia> {
    this.#pronto();
    return this.#lerHistoria(id);
  }

  async criarHistoria(campos: Partial<Campos['historias']> = {}): Promise<Historia> {
    this.#pronto();
    const id = uuidv7(this.#agora());
    const h = await this.#novaHistoria(id, false);
    const ficha = this.#ficha(h);
    this.#mudar(h.doc, h, () => {
      gravarNoItem(ficha, { ...padroes('historias'), ...campos, apagado: false } as Dados, this.#carimbo());
    });
    return this.#lerHistoria(id);
  }

  async editarHistoria(id: string, campos: Partial<Campos['historias']>): Promise<Historia> {
    await this.#lerHistoria(id);
    const h = await this.#historia(id);
    this.#exigirEscritaFicha(h);
    const ficha = this.#ficha(h);
    this.#mudar(h.doc, h, () => void gravarNoItem(ficha, campos as Dados, this.#carimbo(ficha)));
    return this.#lerHistoria(id);
  }

  /**
   * Apaga a história: o fim do espaço dela (AP-5), com tudo dentro. Fica 48 h na lixeira da pessoa. Só o dono, e quem escreveu
   * nela guarda uma cópia. As ideias ligadas a ela ficam, soltas.
   */
  async apagarHistoria(id: string): Promise<void> {
    const { titulo } = await this.#lerHistoria(id);
    const h = await this.#historia(id);
    if (h.dono !== this.pessoa) throw new ErroDoNucleo('so-dono');
    if (this.#ehV2(h)) await this.#sincronizarSubdocs(h);
    await this.#soltarIdeias(h);
    await this.descarregar();
    await h.ciclo.apagarEspaco(titulo);
    this.#mudouOCiclo(h);
    this.#agendarVisita(id);
  }

  /** As ideias vivas de uma história que vai ser apagada vão para as soltas (a ideia não acaba com ela). */
  async #soltarIdeias(h: HistoriaNaMemoria): Promise<void> {
    const de = this.#ehV2(h) ? await this.#abrirPlanDoc(h) : h.doc;
    if (!de?.podeEscrever) return;
    const mapa = de.y.getMap<Y.Map<unknown>>('ideias');
    const vivas = [...mapa.entries()].filter(([, m]) => m instanceof Y.Map && m.get('apagado') !== true);
    if (vivas.length === 0) return;
    const soltas = await this.#ideiasDoc();
    if (!soltas.podeEscrever) return;
    const para = soltas.y.getMap<Y.Map<unknown>>('ideias');
    this.#mudar(soltas, null, () => {
      for (const [id, m] of vivas) {
        if (para.has(id)) continue;
        const n = novoItem(para, id);
        copiarItem(m, n, camposDoItem('ideias'));
        gravarNoItem(n, { historia: null }, this.#carimbo(m));
        n.set(VEIO_DA_HISTORIA, h.id);
      }
    });
    await soltas.descarregar();
    this.#mudar(de, h, () => vivas.forEach(([id]) => mapa.delete(id)), false);
  }

  /** A história voltou da lixeira: as ideias que saíram com ela voltam, menos a que a pessoa já apagou ou levou para outra. */
  async #trazerIdeias(h: HistoriaNaMemoria): Promise<void> {
    const soltas = (await this.#ideiasDoc()).y.getMap<Y.Map<unknown>>('ideias');
    const dela = [...soltas.entries()].filter(([, m]) => m instanceof Y.Map && m.get(VEIO_DA_HISTORIA) === h.id && m.get('apagado') !== true);
    for (const [id] of dela) await this.editarIdeia(id, { historia: h.id }).catch(() => undefined);
  }

  // ---------- capítulos ----------

  async capitulos(historia: string): Promise<Capitulo[]> {
    await this.#lerHistoria(historia, true);
    return (await this.#lista('capitulos', await this.#historia(historia))).sort(porOrdem);
  }

  /**
   * Um capítulo novo. `fechado` (B7, numa história compartilhada) o cria já fechado: com `'nada'`, nem o lugar dele passa pela
   * história, e quem não tem acesso não acha rastro nenhum; com `'linha'`, fica a linha "Capítulo fechado".
   */
  async criarCapitulo(
    historia: string,
    campos: Omit<Partial<Campos['capitulos']>, 'historia' | 'ordem'> = {},
    onde: { depoisDe?: string } = {},
    o: { readonly fechado?: 'nada' | 'linha' } = {},
  ): Promise<Capitulo> {
    await this.#lerHistoria(historia);
    const h = await this.#historia(historia);
    if (o.fechado) {
      this.#exigirCuidado(h);
      if (!h.estado || !this.#ehV2(h)) await this.compartilhar(historia);
    }
    const ordem = lugar(await this.capitulos(historia), onde);
    const id = uuidv7(this.#agora());
    if (this.#ehV2(h)) {
      this.#exigirEscritaFicha(h);
      const tag = novaTagDeCapitulo();
      // a chave só dele antes de qualquer documento: nada deste capítulo sai com a chave dos abertos
      if (o.fechado) await this.#marcarFechado(h, tag, true);
      const docCap = docDeCapitulo(tag, idDeDocumento());
      const v = this.#carimbo();
      const capDoc = await this.#abrirCapDoc(h, id, docCap);
      if (!capDoc) throw new ErroDoNucleo('sem-permissao');
      this.#mudar(capDoc, h, () => {
        const ficha = capDoc.y.getMap<unknown>('ficha');
        gravarNoItem(ficha, { historia: this.#historiaCanonica(h), titulo: campos.titulo ?? '', resumo: campos.resumo ?? '', apagado: false } as Dados, v);
      }, false);
      if (o.fechado === 'nada') {
        await this.#gravarLugar(h, tag, { capId: id, doc: docCap, ordem, apagado: false });
      } else {
        this.#mudar(h.doc, h, () => {
          const esq = novoItem(h.doc.y.getMap<Y.Map<unknown>>('capitulos'), id);
          esq.set('tag', tag);
          esq.set('doc', docCap);
          esq.set('fechado', o.fechado !== undefined);
          if (o.fechado) esq.set('linha', true);
          gravarNoItem(esq, { ordem, apagado: false } as Dados, v);
        });
      }
      this.#refazerHistoria(h);
      return (await this.#um('capitulos', id)).e;
    }
    this.#mudar(h.doc, h, () => {
      const m = novoItem(h.doc.y.getMap<Y.Map<unknown>>('capitulos'), id);
      gravarNoItem(m, { ...padroes('capitulos'), ...campos, historia, ordem, apagado: false } as Dados, this.#carimbo());
    });
    return (await this.#um('capitulos', id)).e;
  }

  async editarCapitulo(id: string, campos: Omit<Partial<Campos['capitulos']>, 'historia'>): Promise<Capitulo> {
    const a = await this.#um('capitulos', id);
    if (a.h && this.#ehV2(a.h)) {
      this.#exigirEscritaFicha(a.h);
      const { ordem, ...fichaCampos } = campos as Dados;
      const v = this.#carimbo(a.m, a.esq);
      if (Object.keys(fichaCampos).length > 0) this.#mudar(a.doc, a.h, () => void gravarNoItem(a.m, fichaCampos, v), false);
      if (ordem !== undefined && a.esq) this.#mudar(a.esqDoc ?? a.h.doc, a.h, () => void gravarNoItem(a.esq!, { ordem }, v), false);
      return (await this.#um('capitulos', id)).e;
    }
    this.#mudar(a.doc, a.h, () => void gravarNoItem(a.m, campos as Dados, this.#carimbo(a.m)), false);
    return (await this.#um('capitulos', id)).e;
  }

  /** Apaga o capítulo e as cenas dele: os fins dos documentos, num lote (AP-5). Fica 48 h na lixeira. */
  async apagarCapitulo(id: string): Promise<void> {
    const a = await this.#um('capitulos', id);
    const h = a.h!;
    const v2 = this.#ehV2(h);
    if (v2) this.#exigirEscritaFicha(h);
    const doc = this.#docDoCapitulo(id, a.esq);
    const tag = v2 ? tagDoCapitulo(doc) : null;
    const itens: Array<{ doc: string; nome: string; junto?: boolean }> = [{ doc, nome: a.e.titulo }];
    if (tag !== null && h.escondidos.has(tag)) itens.push({ doc: docDoEscondido(tag), nome: '', junto: true });
    for (const c of (await this.#lista('cenas', h, false, false)).filter((x) => x.capitulo === id)) {
      const m = this.#cenaAqui(h, c.id)?.m;
      if (m) itens.push({ doc: docDaCena(c.id, m), nome: c.titulo });
    }
    await this.#apagarDocs(h, itens);
  }

  async moverCapitulo(id: string, direcao: Direcao): Promise<Capitulo> {
    const { e: capitulo } = await this.#um('capitulos', id);
    const irmaos = await this.capitulos(capitulo.historia);
    const i = irmaos.findIndex((c) => c.id === id);
    if (direcao === 'cima') {
      if (i <= 0) return capitulo;
      return this.moverCapituloPara(id, { antesDe: irmaos[i - 1]!.id });
    }
    if (i < 0 || i >= irmaos.length - 1) return capitulo;
    return this.moverCapituloPara(id, { depoisDe: irmaos[i + 1]!.id });
  }

  async moverCapituloPara(id: string, onde: { antesDe?: string; depoisDe?: string } = {}): Promise<Capitulo> {
    const a = await this.#um('capitulos', id);
    const irmaos = (await this.capitulos(a.e.historia)).filter((c) => c.id !== id);
    const ordem = lugar(irmaos, onde);
    if (a.h && this.#ehV2(a.h) && a.esq) {
      this.#exigirEscritaFicha(a.h);
      this.#mudar(a.esqDoc ?? a.h.doc, a.h, () => void gravarNoItem(a.esq!, { ordem }, this.#carimbo(a.esq)), false);
      return (await this.#um('capitulos', id)).e;
    }
    this.#mudar(a.doc, a.h, () => void gravarNoItem(a.m, { ordem }, this.#carimbo(a.m)), false);
    return (await this.#um('capitulos', id)).e;
  }

  // ---------- cenas ----------

  async cenas(historia: string): Promise<Cena[]> {
    await this.#lerHistoria(historia, true);
    return (await this.#lista('cenas', await this.#historia(historia))).sort(porOrdem);
  }

  async cena(id: string): Promise<Cena> {
    return (await this.#um('cenas', id)).e;
  }

  async #grupo(h: HistoriaNaMemoria, capitulo: string | null, menos?: string): Promise<Cena[]> {
    return (await this.#lista('cenas', h, false, false)).filter((c) => c.capitulo === capitulo && c.id !== menos).sort(porOrdem);
  }

  /** Grava uma cena nova (o item e o documento do texto) na história `h`. */
  async #gravarCenaNova(h: HistoriaNaMemoria, id: string, campos: Dados, texto: string, versao: string, versoes?: VersoesDeCampo): Promise<void> {
    // W1: com `rico`, a cena nasce rica (o documento sempre, mesmo sem texto: é ele que diz o formato)
    const rico = this.#d.rico === true;
    const limpo = textoNormalizado(texto, rico);
    const nascer = async (mapa: Y.Map<Y.Map<unknown>>): Promise<void> => {
      if (!limpo && !rico) return;
      const cena = await this.#docDaCena(h, id, mapa.get(id)!);
      if (rico) iniciarCenaRica(cena, limpo, this.#d.avisoDaCenaRica ?? '');
      else mudarTexto(cena, limpo);
      cena.semVersaoDoQueMudou();
    };
    if (this.#ehV2(h)) {
      const capId = typeof campos['capitulo'] === 'string' ? (campos['capitulo'] as string) : null;
      let destino: Documento | null = null;
      let docCena = '';
      if (capId === null) {
        destino = await this.#abrirPlanDoc(h);
        docCena = docDeCenaSolta(idDeDocumento());
      } else {
        const capDocId = this.#esqueleto(h).find((x) => x.capId === capId)?.esq.get('doc');
        const tag = tagDoCapitulo(capDocId);
        if (tag !== null && typeof capDocId === 'string') {
          destino = await this.#abrirCapDoc(h, capId, capDocId);
          docCena = docDeCenaNoCapitulo(tag, idDeDocumento());
        }
      }
      if (!destino || !destino.podeEscrever) throw new ErroDoNucleo('sem-permissao');
      const tudo: Dados = { ...campos, historia: this.#historiaCanonica(h) };
      delete tudo['texto'];
      this.#mudar(destino, h, () => {
        const m = novoItem(destino.y.getMap<Y.Map<unknown>>('cenas'), id);
        m.set('doc', docCena);
        m.set('_t', marcaDoTexto(limpo));
        if (rico) m.set(FORMATO_DO_ITEM, FORMATO_RICO);
        gravarNoItem(m, tudo, versao, versoes);
        porVersoes(m, { texto: versoes?.['texto'] ?? versao });
      });
      this.#refazerHistoria(h);
      await nascer(destino.y.getMap<Y.Map<unknown>>('cenas'));
      return;
    }
    const doc = idDeDocumento();
    this.#mudar(h.doc, h, () => {
      const m = novoItem(h.doc.y.getMap<Y.Map<unknown>>('cenas'), id);
      m.set('doc', doc);
      m.set('_t', marcaDoTexto(limpo));
      if (rico) m.set(FORMATO_DO_ITEM, FORMATO_RICO);
      const tudo = { ...campos };
      delete tudo['texto'];
      gravarNoItem(m, tudo, versao, versoes);
      porVersoes(m, { texto: versoes?.['texto'] ?? versao });
    });
    await nascer(h.doc.y.getMap<Y.Map<unknown>>('cenas'));
  }

  async #novaCena(historia: string, campos: Omit<Partial<CamposCena>, 'historia' | 'ordem' | 'palavras'>, onde: { depoisDe?: string }): Promise<string> {
    await this.#lerHistoria(historia);
    const h = await this.#historia(historia);
    let capitulo = campos.capitulo ?? null;
    let depois: string | undefined;
    if (onde.depoisDe) {
      const { e: vizinha } = await this.#um('cenas', onde.depoisDe);
      capitulo = vizinha.capitulo;
      depois = vizinha.id;
    }
    if (capitulo !== null && (await this.#um('capitulos', capitulo)).e.historia !== historia) throw new ErroEscrita('invalido');
    const ordem = lugar(await this.#grupo(h, capitulo), depois ? { depoisDe: depois } : {});
    const texto = campos.texto ?? '';
    const id = uuidv7(this.#agora());
    await this.#gravarCenaNova(h, id, { ...padroes('cenas'), ...campos, historia, capitulo, ordem, palavras: palavrasDoTexto(texto, this.#d.rico === true), apagado: false } as Dados, texto, this.#carimbo());
    return id;
  }

  async criarCena(historia: string, campos: Omit<Partial<CamposCena>, 'historia' | 'ordem' | 'palavras'> = {}, onde: { depoisDe?: string } = {}): Promise<Cena> {
    return this.cena(await this.#novaCena(historia, campos, onde));
  }

  /** Edita os dados da cena (título, notas, status…). Para o texto, use `gravarTexto`. */
  async editarCena(id: string, campos: Omit<Partial<CamposCena>, 'historia' | 'capitulo' | 'ordem' | 'palavras' | 'texto'>): Promise<Cena> {
    const a = await this.#um('cenas', id);
    const limpos = { ...(campos as Dados) };
    delete limpos['texto'];
    this.#mudar(a.doc, a.h, () => void gravarNoItem(a.m, limpos, this.#carimbo(a.m)), false);
    return this.cena(id);
  }

  /** Apaga a cena: o fim do documento dela e dos comentários (AP-5). Fica 48 h na lixeira. */
  async apagarCena(id: string): Promise<void> {
    const a = await this.#um('cenas', id);
    await this.#apagarDocs(a.h!, [{ doc: docDaCena(id, a.m), nome: a.e.titulo }]);
  }

  async arvore(historia: string): Promise<Arvore> {
    const h = await this.#lerHistoria(historia);
    const todas = await this.cenas(historia);
    const capitulos = (await this.capitulos(historia)).map((capitulo) => ({ capitulo, cenas: todas.filter((c) => c.capitulo === capitulo.id) }));
    const conhecidos = new Set(capitulos.map((c) => c.capitulo.id));
    return { historia: h, soltas: todas.filter((c) => c.capitulo === null || !conhecidos.has(c.capitulo)), capitulos };
  }

  async moverCenaPara(id: string, onde: LugarDaCena): Promise<Cena> {
    const a = await this.#um('cenas', id);
    if (onde.capitulo !== null && (await this.#um('capitulos', onde.capitulo)).e.historia !== a.e.historia) throw new ErroEscrita('invalido');
    const h = a.h!;
    const ordem = lugar(await this.#grupo(h, onde.capitulo, id), onde);
    if (this.#ehV2(h) && onde.capitulo !== a.e.capitulo) {
      if (!a.doc.podeEscrever) throw new ErroDoNucleo('sem-permissao');
      const antigoDocCena = docDaCena(id, a.m);
      const antigoDocCom = docDeComentarios(antigoDocCena);
      // RA-2/S2: antes de copiar, o texto e os comentários da cena em dia com a nuvem (o que outro membro escreveu e subiu)
      if (this.#comRede || this.#d.nuvem) {
        const emDia = await this.#visitarHistoria(h.id, ['baixar'], undefined, undefined, [antigoDocCena, antigoDocCom]).catch(() => false);
        if (!emDia) throw new ErroDoNucleo('sem-rede');
      }
      let destDoc: Documento | null = null;
      let novoDocCena = '';
      if (onde.capitulo === null) {
        destDoc = await this.#abrirPlanDoc(h);
        novoDocCena = docDeCenaSolta(idDeDocumento());
      } else {
        const capDocId = this.#esqueleto(h).find((x) => x.capId === onde.capitulo)?.esq.get('doc');
        const tag = tagDoCapitulo(capDocId);
        if (tag !== null && typeof capDocId === 'string') {
          destDoc = await this.#abrirCapDoc(h, onde.capitulo, capDocId);
          novoDocCena = docDeCenaNoCapitulo(tag, idDeDocumento());
        }
      }
      if (!destDoc || !destDoc.podeEscrever) throw new ErroDoNucleo('sem-permissao');
      const novoDocCom = docDeComentarios(novoDocCena);
      const oldCenaDoc = await this.#docDaCena(h, id, a.m);
      const texto = textoDe(oldCenaDoc);
      const versoesLocais = await oldCenaDoc.versoes();
      const novoCenaDoc = await this.#abrirDoc(novoDocCena, TIPO_CENA, h.espaco.nome, this.#chaveiroDe(h, novoDocCena), id, undefined, h.porteiro);
      // W1: a cena rica vai rica (o `rico`, o aviso); a de antes, pelo Markdown
      levarTexto(oldCenaDoc.y, novoCenaDoc);
      novoCenaDoc.semVersaoDoQueMudou();
      for (const vs of versoesLocais) {
        const yv = await oldCenaDoc.abrirVersao(vs.id);
        if (yv) {
          await novoCenaDoc.guardarVersaoDe(Y.encodeStateAsUpdate(yv), { motivo: vs.motivo, quando: vs.quando });
          yv.destroy();
        }
      }
      if (novoCenaDoc.podeFazerBase) await novoCenaDoc.fazerBase().catch(() => undefined);

      // Migra comentários re-ancorados no novo documento de cena, se houver
      const pedCom = h.comentariosDocs.has(antigoDocCom) ? [1] : await this.#d.armazem.pedacos(antigoDocCom);
      if (pedCom.length > 0 && this.#podeVer(h, antigoDocCom) && this.#podeVer(h, novoDocCom)) {
        const oldCom = await this.#abrirDocComentarios(h, id, antigoDocCena);
        const fios = lerFios(oldCom.y, id, this.#conferencia(h, antigoDocCom, antigoDocCena));
        if (fios.length > 0) {
          const newCom = await this.#abrirDocComentarios(h, id, novoDocCena);
          this.#copiarFios(newCom, oldCom.y, fios, oldCenaDoc.y, novoCenaDoc.y);
          if (newCom.podeFazerBase) await newCom.fazerBase().catch(() => undefined);
        }
      }

      // se alguém deixa de ver a cena com a mudança (o destino é mais fechado), o documento de antes sai de vez, sem lixeira;
      // senão, é trocado pelo novo, e quem escreveu nele sem internet acha a cena por ele
      const estreita = this.#alguemDeixaDeVer(h, antigoDocCena, novoDocCena);
      const marca = marcaDoTexto(texto);
      const titulo = a.e.titulo;
      const v = this.#carimbo(a.m);
      const vale = this.#citacaoPassa(h, a.doc, id, a.m);
      this.#mudar(destDoc, h, () => {
        const m = novoItem(destDoc!.y.getMap<Y.Map<unknown>>('cenas'), id);
        copiarItem(a.m, m, camposDoItem('cenas'));
        m.set('doc', novoDocCena);
        m.set('_t', marca);
        levarTrocas(id, a.m, m, vale);
        gravarTroca(m, { doc: novoDocCena, de: antigoDocCena, t: marca, tNovo: marcaDoTexto(textoDe(novoCenaDoc)), em: this.#agora(), ...(estreita ? { fechou: true } : {}) });
        gravarNoItem(m, { historia: this.#historiaCanonica(h), capitulo: onde.capitulo, ordem }, v);
      });
      this.#mudar(a.doc, h, () => a.doc.y.getMap<Y.Map<unknown>>('cenas').delete(id), false);
      this.#refazerHistoria(h);

      // o novo e o item gravados antes do fim do de antes; o que não der agora, o `#acabarTrocas` termina
      await this.descarregar();
      if (estreita) await this.#descartar(h, [antigoDocCena, antigoDocCom]);
      else await this.#encerrarTrocado(h, id, antigoDocCena, titulo).catch(() => undefined);
      await this.#fecharDoc(antigoDocCena);
      return this.cena(id);
    }
    this.#mudar(a.doc, a.h, () => void gravarNoItem(a.m, { capitulo: onde.capitulo, ordem }, this.#carimbo(a.m)), false);
    return this.cena(id);
  }

  /** Move a cena pelo teclado (a mesma regra da `Escrita`). */
  async moverCena(id: string, direcao: DirecaoDaCena): Promise<Cena> {
    const { e: cena } = await this.#um('cenas', id);
    const arvore = await this.arvore(cena.historia);
    const grupos: { capitulo: string | null; cenas: Cena[] }[] = [{ capitulo: null, cenas: arvore.soltas }, ...arvore.capitulos.map((c) => ({ capitulo: c.capitulo.id, cenas: c.cenas }))];
    const g = grupos.findIndex((x) => x.cenas.some((c) => c.id === id));
    const grupo = grupos[g];
    if (!grupo) return cena;
    const i = grupo.cenas.findIndex((c) => c.id === id);
    if (direcao === 'fora') return cena.capitulo === null ? cena : this.moverCenaPara(id, { capitulo: null });
    if (direcao === 'dentro') {
      const primeiro = grupos[1];
      if (grupo.capitulo !== null || !primeiro) return cena;
      const cabeca = primeiro.cenas[0];
      return this.moverCenaPara(id, { capitulo: primeiro.capitulo, ...(cabeca ? { antesDe: cabeca.id } : {}) });
    }
    if (direcao === 'cima') {
      if (i > 0) return this.moverCenaPara(id, { capitulo: grupo.capitulo, antesDe: grupo.cenas[i - 1]!.id });
      const anterior = grupos[g - 1];
      return anterior ? this.moverCenaPara(id, { capitulo: anterior.capitulo }) : cena;
    }
    if (i < grupo.cenas.length - 1) return this.moverCenaPara(id, { capitulo: grupo.capitulo, depoisDe: grupo.cenas[i + 1]!.id });
    const seguinte = grupos[g + 1];
    if (!seguinte) return cena;
    const cabeca = seguinte.cenas[0];
    return this.moverCenaPara(id, { capitulo: seguinte.capitulo, ...(cabeca ? { antesDe: cabeca.id } : {}) });
  }

  // ---------- o texto e o histórico ----------

  /**
   * O documento do texto da cena, para a folha (o `y-codemirror.next`, X8-2): fica aberto até `fecharCena`. A história
   * dela fica ligada à rede.
   */
  async abrirCena(id: string): Promise<Documento> {
    // W2: com `rico`, a cena de antes vira rica antes de abrir (se der agora: em dia com a nuvem, quem escreve nela)
    if (this.#d.rico === true) await this.#converterCena(id).catch(() => undefined);
    const a = await this.#um('cenas', id, true);
    const doc = await this.#docDaCena(a.h!, id, a.m);
    this.#presas.set(doc.id, (this.#presas.get(doc.id) ?? 0) + 1);
    return doc;
  }

  /**
   * O formato da cena (W1, `docs/writer/PLANO.md` §16.2): 2 = rica (o item diz `_formato: 2`, ou o documento aberto é rico),
   * 1 = o Markdown no `Y.Text`. Pelo item, a folha sabe qual editor abrir antes de o documento chegar.
   */
  async formatoDaCena(id: string): Promise<1 | 2> {
    const a = await this.#um('cenas', id, true);
    if (itemRico(a.m)) return 2;
    const aberto = this.#abertos.get(docDaCena(id, a.m));
    return aberto && cenaRica(aberto.doc) ? 2 : 1;
  }

  /** O documento em que o texto da cena mora agora (muda quando ela é trocada por outra: a folha aberta confere). */
  async documentoDaCena(id: string): Promise<string | null> {
    const a = await this.#achar('cenas', id);
    return a ? docDaCena(id, a.m) : null;
  }

  /**
   * A folha fechou a cena: guarda a versão de "ao sair" (se mudou) e solta o documento. `aberto`: o que o `abrirCena` deu. Sem
   * ele, a cena trocada de documento com a folha aberta soltaria o novo, e o de antes ficaria preso até fechar o app.
   */
  async fecharCena(id: string, aberto?: string): Promise<void> {
    await this.sairDaCena(id).catch(() => undefined);
    const a = aberto === undefined ? await this.#achar('cenas', id) : null;
    const doc = aberto ?? (a ? docDaCena(id, a.m) : null);
    if (doc === null) return;
    const n = (this.#presas.get(doc) ?? 0) - 1;
    if (n > 0) this.#presas.set(doc, n);
    else this.#presas.delete(doc);
    this.#podar();
    // o documento de antes, que a folha aberta segurava: agora o que há nele pode ir para a cena
    const h = [...this.#historias.values()].find((x) => x.espaco.nome === this.#abertos.get(doc)?.espaco);
    if (h && h.ciclo.acabou(doc)) void this.#arrumar(h);
  }

  /**
   * O texto mudou pela folha (ligada direto ao `Y.Text`): conta as palavras, grava no item e no resumo da estante e soma
   * no dia. O app chama a cada pausa (400 ms).
   */
  async contarPalavrasDaCena(id: string): Promise<Cena> {
    const a = await this.#um('cenas', id);
    const doc = await this.#docDaCena(a.h!, id, a.m);
    const palavras = palavrasDe(doc);
    const antes = typeof a.m.get('palavras') === 'number' ? (a.m.get('palavras') as number) : 0;
    if (palavras !== antes) {
      this.#mudar(a.doc, a.h, () => void gravarNoItem(a.m, { palavras }, this.#carimbo(a.m)));
      await this.#d.local.somarDia(this.#dia(this.#agora()), palavras - antes);
    }
    return this.cena(id);
  }

  async gravarTexto(id: string, texto: string): Promise<Cena> {
    return (await this.gravarTextoSobre(id, texto)).cena;
  }

  /**
   * Grava o texto da cena (troca só o meio que difere). Com `antes` (o que a folha tinha) e o texto já diferente (outra
   * aba mudou pelo caminho de antes), o texto de agora vai ao histórico e `outro` volta `true`.
   */
  gravarTextoSobre(id: string, texto: string, antes?: string): Promise<{ cena: Cena; outro: boolean }> {
    return this.#escrever(id, texto, antes, true);
  }

  /** O texto novo da cena; `noDia`: soma as palavras na escrita do dia (como na `Escrita`, só o que a folha grava). */
  async #escrever(id: string, texto: string, antes: string | undefined, noDia: boolean): Promise<{ cena: Cena; outro: boolean }> {
    const a = await this.#um('cenas', id);
    const doc = await this.#docDaCena(a.h!, id, a.m);
    const atual = textoDe(doc);
    if (bemFormado(texto) === atual) return { cena: a.e, outro: false };
    const outro = antes !== undefined && atual !== antes;
    if (outro && atual.trim() !== '') await this.#guardarVersao(doc, atual, 'manual');
    const palavrasAntes = palavrasDe(doc);
    mudarTexto(doc, texto);
    const palavras = palavrasDe(doc);
    this.#mudar(a.doc, a.h, () => {
      const v = this.#carimbo(a.m);
      gravarNoItem(a.m, { palavras }, v);
      porVersoes(a.m, { texto: v });
    });
    if (noDia) await this.#d.local.somarDia(this.#dia(this.#agora()), palavras - palavrasAntes);
    return { cena: await this.cena(id), outro };
  }

  async #guardarVersao(doc: Documento, texto: string, motivo: 'manual' | 'antiga', quando?: number): Promise<void> {
    await doc.guardarVersaoDe(estadoDeTexto(texto, cenaRica(doc)), { motivo, ...(quando !== undefined ? { quando } : {}) });
  }

  /** O texto de uma versão. */
  async #textoDaVersao(doc: Documento, v: Versao): Promise<string> {
    const y = await doc.abrirVersao(v.id);
    if (!y) return '';
    const t = textoDe(y);
    y.destroy();
    return t;
  }

  /** Ao sair da cena: guarda uma versão no histórico, se o texto mudou desde a última. */
  async sairDaCena(id: string): Promise<void> {
    const a = await this.#um('cenas', id, true);
    const doc = await this.#docDaCena(a.h!, id, a.m);
    await doc.descarregar().catch(() => undefined);
    const texto = textoDe(doc);
    const ultima = (await doc.versoes()).at(-1);
    if (texto.trim() === '' || (ultima && (await this.#textoDaVersao(doc, ultima)) === texto)) return;
    await doc.marcarVersao('fechar');
  }

  /** Guarda um texto no histórico da cena sem mexer no texto dela (o rascunho que sobrou de uma aba fechada às pressas). */
  async guardarNoHistorico(id: string, texto: string): Promise<void> {
    const a = await this.#um('cenas', id, true);
    const doc = await this.#docDaCena(a.h!, id, a.m);
    const ultima = (await doc.versoes()).at(-1);
    if (texto.trim() === '' || (ultima && (await this.#textoDaVersao(doc, ultima)) === texto)) return;
    await this.#guardarVersao(doc, texto, 'manual');
  }

  /** O histórico da cena, da versão mais nova para a mais antiga (as versões do documento, só deste aparelho). */
  async historicoDaCena(id: string): Promise<VersaoCena[]> {
    const a = await this.#um('cenas', id, true);
    const doc = await this.#docDaCena(a.h!, id, a.m);
    const saida: VersaoCena[] = [];
    const rico = cenaRica(doc);
    for (const v of await doc.versoes()) {
      const texto = await this.#textoDaVersao(doc, v);
      saida.push({ id: `${id}:${v.id}`, cena: id, texto, palavras: palavrasDoTexto(texto, rico), criado_em: v.quando });
    }
    return saida.sort((x, y) => y.criado_em - x.criado_em || (x.id < y.id ? 1 : -1));
  }

  /** Volta o texto da cena a uma versão do histórico (o texto de agora vira versão: dá para desfazer). */
  async restaurarVersao(idDaVersao: string): Promise<Cena> {
    const [cena, versao] = idDaVersao.split(':');
    if (!cena || !versao) throw new ErroEscrita('nao-existe');
    const a = await this.#um('cenas', cena);
    const doc = await this.#docDaCena(a.h!, cena, a.m);
    const v = (await doc.versoes()).find((x) => x.id === versao);
    if (!v) throw new ErroEscrita('nao-existe');
    const texto = await this.#textoDaVersao(doc, v);
    const atual = textoDe(doc);
    if (atual === texto) return a.e;
    const ultima = (await doc.versoes()).at(-1);
    if (atual.trim() !== '' && (!ultima || (await this.#textoDaVersao(doc, ultima)) !== atual)) await this.#guardarVersao(doc, atual, 'manual');
    return (await this.#escrever(cena, texto, undefined, false)).cena;
  }

  // ---------- cópias de conflito ----------

  async copiasDeConflito(historia?: string): Promise<Cena[]> {
    this.#pronto();
    const hs = historia ? [await this.#historia(historia)] : await this.#todasAsHistorias();
    const saida: Cena[] = [];
    for (const h of hs) for (const c of await this.#lista('cenas', h)) if (c.conflito_de !== null) saida.push(c);
    return saida.sort(porOrdem);
  }

  async dispensarConflito(id: string): Promise<Cena> {
    const a = await this.#um('cenas', id);
    this.#mudar(a.doc, a.h, () => void gravarNoItem(a.m, { conflito_de: null, conflito_aparelho: null, conflito_em: null }, this.#carimbo(a.m)), false);
    return this.cena(id);
  }

  // ---------- ideias ----------

  /** As ideias: fixadas primeiro, depois da mais nova para a mais antiga. `historia: null` = só as soltas. */
  async ideias(filtro: { historia?: string | null } = {}): Promise<Ideia[]> {
    this.#pronto();
    const todas: Ideia[] = [];
    if (filtro.historia === undefined || filtro.historia === null) {
      const soltas = await this.#ideiasDoc();
      for (const [id, m] of soltas.y.getMap<Y.Map<unknown>>('ideias').entries()) if (m instanceof Y.Map && m.get('apagado') !== true) todas.push(entidadeDoItem('ideias', id, m, this.dono));
    }
    const hs = typeof filtro.historia === 'string' ? (this.#entrada(filtro.historia) ? [await this.#historia(filtro.historia)] : []) : filtro.historia === null ? [] : await this.#todasAsHistorias();
    for (const h of hs) todas.push(...(await this.#lista('ideias', h)));
    return todas
      .filter((i) => filtro.historia === undefined || i.historia === filtro.historia)
      .sort((a, b) => Number(b.fixada) - Number(a.fixada) || (a.id < b.id ? 1 : -1));
  }

  /** O documento e o mapa onde uma ideia com esta história mora. */
  async #casaDaIdeia(historia: string | null): Promise<{ h: HistoriaNaMemoria | null; doc: Documento; mapa: Y.Map<Y.Map<unknown>>; historiaId: string | null }> {
    if (historia !== null && this.#entrada(historia)) {
      const h = await this.#historia(historia);
      if (this.#ehV2(h)) {
        const plan = await this.#abrirPlanDoc(h);
        if (!plan || !plan.podeEscrever) throw new ErroDoNucleo('sem-permissao');
        return { h, doc: plan, mapa: plan.y.getMap<Y.Map<unknown>>('ideias'), historiaId: this.#historiaCanonica(h) };
      }
      return { h, doc: h.doc, mapa: h.doc.y.getMap<Y.Map<unknown>>('ideias'), historiaId: h.id };
    }
    const doc = await this.#ideiasDoc();
    return { h: null, doc, mapa: doc.y.getMap<Y.Map<unknown>>('ideias'), historiaId: historia };
  }

  async #gravarIdeiaNova(id: string, campos: Dados, versao: string, versoes?: VersoesDeCampo): Promise<void> {
    const historia = typeof campos['historia'] === 'string' ? (campos['historia'] as string) : null;
    const casa = await this.#casaDaIdeia(historia);
    const tudo = casa.historiaId !== null ? { ...campos, historia: casa.historiaId } : campos;
    this.#mudar(casa.doc, casa.h, () => {
      const m = novoItem(casa.mapa, id);
      gravarNoItem(m, tudo, versao, versoes);
    }, false);
  }

  async criarIdeia(campos: Omit<Partial<Campos['ideias']>, 'virou_tipo' | 'virou_id'> = {}): Promise<Ideia> {
    this.#pronto();
    const id = uuidv7(this.#agora());
    await this.#gravarIdeiaNova(id, { ...padroes('ideias'), ...campos, apagado: false } as Dados, this.#carimbo());
    return (await this.#um('ideias', id)).e;
  }

  /** Edita a ideia. Mudar a história dela troca de documento: nasce no novo com o mesmo id e sai do antigo. */
  async editarIdeia(id: string, campos: Omit<Partial<Campos['ideias']>, 'virou_tipo' | 'virou_id'>): Promise<Ideia> {
    const a = await this.#um('ideias', id);
    const nova = campos.historia;
    const casaNova = nova !== undefined && nova !== a.e.historia ? await this.#casaDaIdeia(nova) : null;
    if (casaNova && casaNova.doc !== a.doc) {
      const versoes = versoesDoItem(a.m);
      const tudo: Dados = {};
      for (const c of [...camposDoItem('ideias'), 'apagado']) if (a.m.get(c) !== undefined) tudo[c] = a.m.get(c);
      const novosCampos = casaNova.historiaId !== null ? { ...(campos as Dados), historia: casaNova.historiaId } : (campos as Dados);
      this.#mudar(casaNova.doc, casaNova.h, () => {
        const m = novoItem(casaNova.mapa, id);
        gravarNoItem(m, tudo, a.e.versao, versoes);
        gravarNoItem(m, novosCampos, this.#carimbo(a.m));
      }, false);
      this.#mudar(a.doc, a.h, () => a.doc.y.getMap<Y.Map<unknown>>('ideias').delete(id), false);
    } else {
      this.#mudar(a.doc, a.h, () => void gravarNoItem(a.m, campos as Dados, this.#carimbo(a.m)), false);
    }
    return (await this.#um('ideias', id)).e;
  }

  async apagarIdeia(id: string): Promise<void> {
    const a = await this.#um('ideias', id);
    this.#mudar(a.doc, a.h, () => void gravarNoItem(a.m, { apagado: true }, this.#carimbo(a.m)), false);
  }

  /** Transforma a ideia em história, cena ou personagem (a ideia continua e guarda em que virou). */
  async transformarIdeia(id: string, em: Virou, onde: { historia?: string; capitulo?: string | null } = {}): Promise<{ ideia: Ideia; tipo: Virou; id: string }> {
    const { e: ideia } = await this.#um('ideias', id);
    let criado: string;
    if (em === 'historia') {
      criado = (await this.criarHistoria({ titulo: ideia.titulo, sinopse: ideia.texto })).id;
    } else {
      const historia = onde.historia ?? ideia.historia;
      if (!historia) throw new ErroEscrita('sem-historia');
      if (em === 'cena') {
        criado = await this.#novaCena(historia, { titulo: ideia.titulo, resumo: ideia.texto, status: 'ideia', capitulo: onde.capitulo ?? null }, {});
      } else {
        criado = (await this.criarPersonagem(historia, { nome: ideia.titulo, notas: ideia.texto })).id;
      }
    }
    const a = await this.#um('ideias', id);
    this.#mudar(a.doc, a.h, () => void gravarNoItem(a.m, { virou_tipo: em, virou_id: criado }, this.#carimbo(a.m)), false);
    return { ideia: (await this.#um('ideias', id)).e, tipo: em, id: criado };
  }

  // ---------- personagens ----------

  async personagens(historia: string): Promise<Personagem[]> {
    await this.#lerHistoria(historia, true);
    return (await this.#lista('personagens', await this.#historia(historia))).sort((a, b) => a.nome.localeCompare(b.nome) || (a.id < b.id ? -1 : 1));
  }

  async criarPersonagem(historia: string, campos: Omit<Partial<Campos['personagens']>, 'historia'> = {}): Promise<Personagem> {
    await this.#lerHistoria(historia);
    const h = await this.#historia(historia);
    const id = uuidv7(this.#agora());
    if (this.#ehV2(h)) {
      const plan = await this.#abrirPlanDoc(h);
      if (!plan || !plan.podeEscrever) throw new ErroDoNucleo('sem-permissao');
      this.#mudar(plan, h, () => {
        const m = novoItem(plan.y.getMap<Y.Map<unknown>>('personagens'), id);
        gravarNoItem(m, { ...padroes('personagens'), ...campos, historia: this.#historiaCanonica(h), apagado: false } as Dados, this.#carimbo());
      }, false);
      return (await this.#um('personagens', id)).e;
    }
    this.#mudar(h.doc, h, () => {
      const m = novoItem(h.doc.y.getMap<Y.Map<unknown>>('personagens'), id);
      gravarNoItem(m, { ...padroes('personagens'), ...campos, historia, apagado: false } as Dados, this.#carimbo());
    }, false);
    return (await this.#um('personagens', id)).e;
  }

  async editarPersonagem(id: string, campos: Omit<Partial<Campos['personagens']>, 'historia'>): Promise<Personagem> {
    const a = await this.#um('personagens', id);
    this.#mudar(a.doc, a.h, () => void gravarNoItem(a.m, campos as Dados, this.#carimbo(a.m)), false);
    return (await this.#um('personagens', id)).e;
  }

  async apagarPersonagem(id: string): Promise<void> {
    const a = await this.#um('personagens', id);
    this.#mudar(a.doc, a.h, () => void gravarNoItem(a.m, { apagado: true }, this.#carimbo(a.m)), false);
  }

  // ---------- exportar e importar ----------

  async completa(historia: string): Promise<HistoriaCompleta> {
    return { ...(await this.arvore(historia)), personagens: await this.personagens(historia), ideias: await this.ideias({ historia }) };
  }

  /** Cria uma história a partir do que veio de um arquivo: itens NOVOS. Devolve o id. */
  async importar(hi: HistoriaImportada): Promise<string> {
    this.#pronto();
    const id = uuidv7(this.#agora());
    const h = await this.#novaHistoria(id, false);
    const v = this.#carimbo();
    this.#mudar(h.doc, h, () => void gravarNoItem(this.#ficha(h), { ...padroes('historias'), ...camposConfiaveis('historias', hi.campos), apagado: false } as Dados, v));
    const cenas = async (lista: readonly Record<string, unknown>[], capitulo: string | null): Promise<void> => {
      const ordens = variasEntre(null, null, lista.length);
      for (const [i, bruto] of lista.entries()) {
        const campos = camposConfiaveis('cenas', bruto);
        const texto = campos.texto ?? '';
        await this.#gravarCenaNova(h, uuidv7(this.#agora()), { ...padroes('cenas'), ...campos, historia: id, capitulo, ordem: ordens[i]!, palavras: palavrasDoTexto(texto, this.#d.rico === true), apagado: false } as Dados, texto, v);
      }
    };
    await cenas(hi.soltas, null);
    const ordens = variasEntre(null, null, hi.capitulos.length);
    for (const [i, c] of hi.capitulos.entries()) {
      const cap = uuidv7(this.#agora());
      this.#mudar(h.doc, h, () => {
        const m = novoItem(h.doc.y.getMap<Y.Map<unknown>>('capitulos'), cap);
        gravarNoItem(m, { ...padroes('capitulos'), ...camposConfiaveis('capitulos', c.campos), historia: id, ordem: ordens[i]!, apagado: false } as Dados, v);
      }, false);
      await cenas(c.cenas, cap);
    }
    this.#mudar(h.doc, h, () => {
      for (const p of hi.personagens) gravarNoItem(novoItem(h.doc.y.getMap<Y.Map<unknown>>('personagens'), uuidv7(this.#agora())), { ...padroes('personagens'), ...camposConfiaveis('personagens', p), historia: id, apagado: false } as Dados, v);
      for (const i of hi.ideias) gravarNoItem(novoItem(h.doc.y.getMap<Y.Map<unknown>>('ideias'), uuidv7(this.#agora())), { ...padroes('ideias'), ...camposConfiaveis('ideias', i), historia: id, apagado: false } as Dados, v);
    });
    return id;
  }

  /** Cria ideias a partir do que veio de um arquivo (soltas, ou de uma história). Devolve quantas. */
  async importarIdeias(ideias: readonly Record<string, unknown>[], historia: string | null = null): Promise<number> {
    this.#pronto();
    if (historia !== null) await this.#lerHistoria(historia);
    const v = this.#carimbo();
    for (const i of ideias) await this.#gravarIdeiaNova(uuidv7(this.#agora()), { ...padroes('ideias'), ...camposConfiaveis('ideias', i), historia, apagado: false } as Dados, v);
    return ideias.length;
  }

  // ---------- palavras e metas ----------

  async totais(historia: string): Promise<Totais> {
    const h = await this.#lerHistoria(historia);
    const cenas = await this.#lista('cenas', await this.#historia(historia), false, false);
    const porStatus = Object.fromEntries(STATUS_CENA.map((s) => [s, 0])) as Record<StatusCena, number>;
    for (const c of cenas) if (c.status in porStatus) porStatus[c.status] += 1;
    return { palavras: cenas.reduce((n, c) => n + c.palavras, 0), cenas: cenas.length, capitulos: (await this.capitulos(historia)).length, meta: h.meta_palavras, porStatus };
  }

  /** As palavras de cada história (do resumo da estante) e o total geral. */
  async palavrasPorHistoria(): Promise<{ total: number; porHistoria: Record<string, number> }> {
    this.#pronto();
    const porHistoria: Record<string, number> = {};
    let total = 0;
    for (const e of this.#vivas()) {
      const h = this.#historias.get(e.id);
      const n = h && this.#ficha(h).size > 0 ? (await this.#lista('cenas', h, false, false)).reduce((s, c) => s + c.palavras, 0) : typeof e.m.get('palavras') === 'number' ? (e.m.get('palavras') as number) : 0;
      porHistoria[e.id] = n;
      total += n;
    }
    return { total, porHistoria };
  }

  async metaDoDia(): Promise<number> {
    const m = await this.#d.local.lerConfig('meta_dia');
    return typeof m === 'number' && m > 0 ? m : 0;
  }

  async definirMetaDoDia(palavras: number): Promise<void> {
    await this.#d.local.gravarConfig('meta_dia', Math.max(0, Math.floor(palavras)));
  }

  #comMeta(d: EscritaDia, meta: number): DiaDeEscrita {
    const palavras = Math.max(0, d.palavras);
    return { data: d.data, palavras, meta, cumprida: meta > 0 && palavras >= meta };
  }

  async escritaDoDia(data: string = this.#dia(this.#agora())): Promise<DiaDeEscrita> {
    return this.#comMeta((await this.#d.local.lerDia(data)) ?? { data, palavras: 0 }, await this.metaDoDia());
  }

  async diasDeEscrita(): Promise<DiaDeEscrita[]> {
    const meta = await this.metaDoDia();
    return (await this.#d.local.dias()).map((d) => this.#comMeta(d, meta));
  }

  // ---------- a migração e o "por cima" (`migracao.ts` chama) ----------

  /**
   * PARA A MIGRAÇÃO E O "POR CIMA" (§14.6). Põe os registros do formato de antes nos documentos.
   * - `migrar` (passo 4, na tentativa que está sendo montada): cada registro entra como ele é (os campos, `apagado`, as
   *   versões de campo, o texto), e as `versoes_cena` deste aparelho viram versões `antiga` de cada cena. O que não tem
   *   história (um capítulo, uma cena ou um personagem de uma história que não existe) entra numa história apagada com
   *   aquele id: nada fica de fora.
   * - `porCima` (a regra 4, na tentativa feita): o que é novo entra com o mesmo id; o que existe é juntado campo a campo
   *   pela versão (o `mesclar` de hoje); o texto da cena que já mudou no núcleo fica, e o daqui vira cópia de conflito; uma
   *   lápide mais nova apaga; a história volta junto (`reviverDonas`).
   */
  async aplicarRegistros(
    registros: readonly (Registro & { baseV?: VersoesDeCampo | null })[],
    o: { readonly modo: 'migrar' | 'porCima'; readonly versoes?: readonly VersaoCena[] },
  ): Promise<ResultadoDeAplicar> {
    this.#vivo();
    if (o.modo === 'migrar' ? this.#montando === null : this.#tentativa === null || this.#montando !== null) throw new ErroDoNucleo('sem-migracao');
    const migrar = o.modo === 'migrar';
    const r: ResultadoDeAplicar = { novos: [], mudaram: [], copias: [] };
    const versoesDe_ = new Map<string, VersaoCena[]>();
    for (const v of o.versoes ?? []) versoesDe_.set(v.cena, [...(versoesDe_.get(v.cena) ?? []), v]);
    const ordem: Colecao[] = ['historias', 'capitulos', 'cenas', 'personagens', 'ideias'];
    const tocadas = new Set<string>();
    for (const colecao of ordem) {
      for (const reg of registros.filter((x) => x.colecao === colecao)) {
        if (colecao === 'historias') {
          await this.#aplicarHistoria(reg, migrar, r);
          tocadas.add(reg.id);
        } else if (colecao === 'ideias') {
          await this.#aplicarIdeia(reg, migrar, r);
        } else {
          const historia = typeof reg.dados['historia'] === 'string' ? (reg.dados['historia'] as string) : null;
          if (!historia || !UUID.test(historia)) continue;
          if (!this.#entrada(historia)) await this.#historiaQueFalta(historia, migrar, r);
          await this.#aplicarDaHistoria(colecao as (typeof DA_HISTORIA)[number], reg, migrar, r, versoesDe_.get(reg.id) ?? []);
          tocadas.add(historia);
        }
      }
    }
    // as versões de cenas que não vieram na fila (no "por cima", as cenas que este aparelho não mexeu)
    if (!migrar) {
      const ja = new Set(registros.filter((x) => x.colecao === 'cenas').map((x) => x.id));
      for (const [cena, vs] of versoesDe_) if (!ja.has(cena)) await this.#versoesAntigas(cena, vs);
    }
    if (!migrar) for (const h of tocadas) this.#reviverDonas(h, r);
    for (const h of tocadas) this.#tocarResumo(h, !migrar);
    return r;
  }

  /** Uma história que a fila cita mas que não existe: entra como história apagada (nada fica de fora). */
  async #historiaQueFalta(id: string, migrar: boolean, r: ResultadoDeAplicar): Promise<void> {
    const h = await this.#novaHistoria(id, migrar);
    this.#mudar(h.doc, h, () => {
      const ficha = this.#ficha(h);
      for (const c of camposDoItem('historias')) ficha.set(c, (padroes('historias') as unknown as Record<string, unknown>)[c]);
      ficha.set('apagado', true);
    }, false);
    r.novos.push(id);
  }

  /** O registro de antes num item: os campos e as versões dele, como ele é (a migração; ou um item novo no "por cima"). */
  #copiarRegistro(m: Y.Map<unknown>, colecao: Colecao, reg: Registro): void {
    for (const c of camposDoItem(colecao)) if (reg.dados[c] !== undefined) m.set(c, bemFormado(structuredClone(reg.dados[c])));
    m.set('apagado', reg.apagado);
    const v = { ...versoesDe(reg.dados) };
    if (colecao === 'cenas' && v['texto'] === undefined && reg.dados['texto'] !== undefined) v['texto'] = reg.versao;
    porVersoes(m, v);
  }

  /** Junta o registro de antes com o item (campo a campo pela versão, como o `mesclar`; sem o texto). Devolve se mudou. */
  #juntarRegistro(m: Y.Map<unknown>, colecao: Colecao, reg: Registro): boolean {
    const campos: Dados = {};
    for (const c of camposDoItem(colecao)) if (m.get(c) !== undefined) campos[c] = m.get(c);
    // o texto (e as palavras, que andam com ele) a cena decide à parte (`#juntarTexto`)
    const fora = colecao === 'cenas' ? ['texto', 'palavras'] : [];
    const vAqui = versoesDoItem(m);
    const vLocal = { ...versoesDe(reg.dados) };
    const dadosLocal: Dados = { ...reg.dados };
    for (const c of fora) {
      delete campos[c];
      delete vAqui[c];
      delete vLocal[c];
      delete dadosLocal[c];
    }
    dadosLocal['_v'] = vLocal;
    const servidor: Registro = { id: reg.id, colecao, versao: reg.versao, apagado: m.get('apagado') === true, dados: { ...campos, _v: vAqui } };
    const s = mesclar({ local: { ...reg, dados: dadosLocal }, servidor, baseV: null });
    if (s.igualAoServidor) return false;
    let mudou = false;
    for (const c of camposDoItem(colecao)) {
      const x = s.dados[c];
      if (fora.includes(c)) continue;
      if (x !== undefined && !iguais(m.get(c), x)) {
        m.set(c, structuredClone(x));
        mudou = true;
      }
    }
    if ((m.get('apagado') === true) !== s.apagado) {
      m.set('apagado', s.apagado);
      mudou = true;
    }
    porVersoes(m, versoesDe(s.dados));
    return mudou;
  }

  async #aplicarHistoria(reg: Registro, migrar: boolean, r: ResultadoDeAplicar): Promise<void> {
    const existe = this.#entrada(reg.id);
    const h = existe ? await this.#historia(reg.id) : await this.#novaHistoria(reg.id, migrar);
    const ficha = this.#ficha(h);
    if (!existe || ficha.size === 0) {
      this.#mudar(h.doc, h, () => this.#copiarRegistro(ficha, 'historias', reg), false);
      if (!existe) r.novos.push(reg.id);
      return;
    }
    let mudou = false;
    this.#mudar(h.doc, h, () => (mudou = this.#juntarRegistro(ficha, 'historias', reg)), false);
    if (mudou) r.mudaram.push(reg.id);
  }

  async #aplicarIdeia(reg: Registro, migrar: boolean, r: ResultadoDeAplicar): Promise<void> {
    const historia = typeof reg.dados['historia'] === 'string' ? (reg.dados['historia'] as string) : null;
    const achada = migrar ? null : await this.#achar('ideias', reg.id);
    if (achada) {
      let mudou = false;
      this.#mudar(achada.doc, achada.h, () => (mudou = this.#juntarRegistro(achada.m, 'ideias', reg)), false);
      if (mudou) r.mudaram.push(reg.id);
      return;
    }
    const casa = await this.#casaDaIdeia(historia);
    this.#mudar(casa.doc, casa.h, () => this.#copiarRegistro(novoItem(casa.mapa, reg.id), 'ideias', reg), false);
    r.novos.push(reg.id);
  }

  async #aplicarDaHistoria(colecao: (typeof DA_HISTORIA)[number], reg: Registro & { baseV?: VersoesDeCampo | null }, migrar: boolean, r: ResultadoDeAplicar, versoes: readonly VersaoCena[]): Promise<void> {
    const h = await this.#historia(reg.dados['historia'] as string);
    const mapa = h.doc.y.getMap<Y.Map<unknown>>(colecao);
    const m = mapa.get(reg.id);
    const texto = bemFormado(typeof reg.dados['texto'] === 'string' ? (reg.dados['texto'] as string) : '');
    if (!(m instanceof Y.Map)) {
      if (colecao === 'cenas') {
        const doc = idDeDocumento();
        this.#mudar(h.doc, h, () => {
          const n = novoItem(mapa, reg.id);
          n.set('doc', doc);
          n.set('_t', marcaDoTexto(texto));
          this.#copiarRegistro(n, 'cenas', reg);
        }, false);
        if (texto) {
          const cena = await this.#docDaCena(h, reg.id, mapa.get(reg.id)!);
          mudarTexto(cena, texto);
          cena.semVersaoDoQueMudou();
        }
        await this.#versoesAntigas(reg.id, versoes);
      } else {
        this.#mudar(h.doc, h, () => this.#copiarRegistro(novoItem(mapa, reg.id), colecao, reg), false);
      }
      r.novos.push(reg.id);
      return;
    }
    if (migrar) return;
    let mudou = false;
    this.#mudar(h.doc, h, () => (mudou = this.#juntarRegistro(m, colecao, reg)), false);
    if (colecao === 'cenas') {
      if (await this.#juntarTexto(h, m, reg, r)) mudou = true;
      await this.#versoesAntigas(reg.id, versoes);
    }
    if (mudou) r.mudaram.push(reg.id);
  }

  /**
   * O texto da cena no "por cima" (§14.6): se o texto do núcleo ainda é o que a migração (ou outro "por cima") deixou, decide
   * como o `mesclar` (vence a versão maior; o que perde vira cópia quando os dois mudaram desde a base, em aparelhos
   * diferentes); se já mudou no núcleo, ele fica, e o texto daqui vira cópia de conflito. Nada se perde e nada duplica.
   */
  async #juntarTexto(h: HistoriaNaMemoria, m: Y.Map<unknown>, reg: Registro & { baseV?: VersoesDeCampo | null }, r: ResultadoDeAplicar): Promise<boolean> {
    if (typeof reg.dados['texto'] !== 'string') return false;
    const tl = versoesDe(reg.dados)['texto'] ?? reg.versao;
    const daqui = bemFormado(reg.dados['texto'] as string);
    const doc = await this.#docDaCena(h, reg.id, m);
    const atual = textoDe(doc);
    if (daqui === atual) return false;
    const ts = versoesDoItem(m)['texto'] ?? '';
    const tb = reg.baseV?.['texto'] ?? '';
    const mexidoNoNucleo = m.get('_t') !== marcaDoTexto(atual);
    const osDoisMudaram = tl !== ts && tl !== tb && ts !== tb;
    const mesmoAparelho = ehHlc(tl) && ehHlc(ts) && partesHlc(tl).aparelho === partesHlc(ts).aparelho;
    const conflito = mexidoNoNucleo || (osDoisMudaram && !mesmoAparelho);
    const cena = entidadeDoItem('cenas', reg.id, m, this.dono, atual);
    if (!mexidoNoNucleo && tl > ts) {
      // o daqui é o mais novo: entra; o de lá vira cópia se os dois mudaram
      if (conflito && atual.trim() !== '' && cena.apagado !== true) {
        const perdedor: Registro = { id: reg.id, colecao: 'cenas', versao: ts, apagado: false, dados: { ...this.#camposDaCena(cena), texto: atual, _v: { ...versoesDoItem(m), texto: ts } } };
        await this.#entrarCopia(h, copiaDeConflito(perdedor), r);
      }
      mudarTexto(doc, daqui);
      doc.semVersaoDoQueMudou();
      const palavras = palavrasDe(doc);
      const ficou = textoDe(doc); // na cena rica, o Markdown normalizado (é sobre ele a `_t`)
      this.#mudar(h.doc, h, () => {
        m.set('_t', marcaDoTexto(ficou));
        porVersoes(m, { texto: tl });
        if (m.get('palavras') !== palavras) m.set('palavras', palavras);
      }, false);
      return true;
    }
    if (conflito && daqui.trim() !== '' && !reg.apagado) {
      const perdedor: Registro = { ...reg, dados: { ...reg.dados, texto: daqui, _v: { ...versoesDe(reg.dados), texto: tl } } };
      await this.#entrarCopia(h, copiaDeConflito(perdedor), r);
    }
    return false;
  }

  #camposDaCena(c: Cena): Dados {
    const saida: Dados = {};
    for (const k of camposDoItem('cenas')) saida[k] = (c as unknown as Record<string, unknown>)[k];
    return saida;
  }

  /** A cópia de conflito entra como cena nova (se ainda não existe: o id dela é determinístico). */
  async #entrarCopia(h: HistoriaNaMemoria, copia: Registro, r: ResultadoDeAplicar): Promise<void> {
    if (h.doc.y.getMap<Y.Map<unknown>>('cenas').has(copia.id)) return;
    const texto = typeof copia.dados['texto'] === 'string' ? (copia.dados['texto'] as string) : '';
    await this.#gravarCenaNova(h, copia.id, { ...padroes('cenas'), ...copia.dados, apagado: false } as Dados, texto, copia.versao, versoesDe(copia.dados));
    r.copias.push(copia.id);
  }

  /** As `versoes_cena` deste aparelho entram como versões `antiga` (com a data de antes; a repetida não entra). */
  async #versoesAntigas(cena: string, versoes: readonly VersaoCena[]): Promise<void> {
    if (!versoes.length) return;
    const a = await this.#achar('cenas', cena);
    if (!a || !a.h) return;
    const doc = await this.#docDaCena(a.h, cena, a.m);
    const chave = (quando: number, texto: string) => `${quando}:${marcaDoTexto(texto)}`;
    const ja = new Set<string>();
    for (const v of await doc.versoes()) if (v.motivo === 'antiga') ja.add(chave(v.quando, await this.#textoDaVersao(doc, v)));
    for (const v of [...versoes].sort((x, y) => x.criado_em - y.criado_em)) {
      const k = chave(v.criado_em, bemFormado(v.texto));
      if (ja.has(k)) continue;
      await this.#guardarVersao(doc, v.texto, 'antiga', v.criado_em);
      ja.add(k);
    }
  }

  /** Capítulo, cena ou personagem vivo numa história apagada traz a história de volta, com o que saiu junto (o v1 faz igual). */
  #reviverDonas(id: string, r: ResultadoDeAplicar): void {
    const h = this.#historias.get(id);
    if (!h) return;
    const ficha = this.#ficha(h);
    if (ficha.get('apagado') !== true) return;
    const vivo = DA_HISTORIA.some((c) => [...h.doc.y.getMap<Y.Map<unknown>>(c).values()].some((m) => m instanceof Y.Map && m.get('apagado') !== true));
    if (!vivo) return;
    const quando = versoesDoItem(ficha)['apagado'];
    this.#mudar(h.doc, h, () => {
      const v = this.#carimbo(ficha);
      gravarNoItem(ficha, { apagado: false }, v);
      if (quando !== undefined) {
        for (const c of DA_HISTORIA) {
          for (const [, m] of h.doc.y.getMap<Y.Map<unknown>>(c).entries()) {
            if (m instanceof Y.Map && m.get('apagado') === true && versoesDoItem(m)['apagado'] === quando) gravarNoItem(m, { apagado: false }, v);
          }
        }
      }
    }, false);
    r.mudaram.push(id);
  }

  /**
   * PARA A CONFERÊNCIA: tudo o que a tentativa que se lê tem (também o apagado), com o texto de cada cena. `soDaPessoa`
   * (RA-3/M3): só as histórias de que a pessoa é dona (e as ideias soltas), para as cópias que saem da conta; as
   * compartilhadas por outras pessoas ficam só no armazém da conta. `so`: só estas histórias (e as ideias soltas).
   */
  async lerTudo(o?: { readonly soDaPessoa?: boolean; readonly so?: ReadonlySet<string> }): Promise<Map<string, Lido>> {
    this.#pronto();
    const saida = new Map<string, Lido>();
    const por = (colecao: Colecao, entidade: Entidade<Colecao>, m: Y.Map<unknown>) => {
      if (saida.has(entidade.id)) throw new ErroEscrita('invalido'); // o mesmo id em dois lugares: duplicou
      saida.set(entidade.id, { colecao, entidade, versoes: versoesDoItem(m) });
    };
    for (const e of this.#entradas()) {
      // do toco (a história que acabou de vez) não há o que ler
      if ((o?.soDaPessoa && e.dono !== this.pessoa) || (o?.so && !o.so.has(e.id)) || e.m.get('saiu') === true) continue;
      const h = await this.#historia(e.id);
      const ent = entidadeDoItem('historias', e.id, this.#ficha(h), this.dono);
      por('historias', this.#morta(e) ? { ...ent, apagado: true } : ent, this.#ficha(h));
      for (const c of MAPAS_DA_HISTORIA) {
        for (const ent of await this.#lista(c, h, true, true)) {
          const onde = await this.#ondeEsta(c, ent.id);
          if (onde) por(c, ent, onde.m);
        }
      }
    }
    const soltas = await this.#ideiasDoc();
    for (const [id, m] of soltas.y.getMap<Y.Map<unknown>>('ideias').entries()) if (m instanceof Y.Map) por('ideias', entidadeDoItem('ideias', id, m, this.dono), m);
    return saida;
  }

  /** A história está na estante e é de outra pessoa (compartilhada com esta)? (RA-3/M3: o "levar para a conta" não mexe nela.) */
  historiaDeOutraPessoa(id: string): boolean {
    const e = this.#entrada(id);
    return !!e && e.dono !== this.pessoa;
  }

  /**
   * Como uma história está nesta estante (W-LEVAR), sem abri-la. `apagada` = na lixeira ou acabada de vez: nada mais entra nela.
   * `junta` = compartilhada ou que já foi (o `formato: 2`): o `aplicarRegistros`, que é do formato de antes, não sabe escrever nela.
   */
  async situacaoDaHistoria(id: string): Promise<'nao-ha' | 'viva' | 'junta' | 'apagada' | 'de-outra'> {
    this.#pronto();
    const e = this.#entrada(id);
    if (!e) return 'nao-ha';
    if (e.dono !== this.pessoa) return 'de-outra';
    if (this.#morta(e)) return 'apagada';
    const h = await this.#historia(id);
    if (h.ciclo.estadoDoEspaco().estado !== 'vivo' || this.#ficha(h).get('apagado') === true) return 'apagada';
    return this.#ehV2(h) ? 'junta' : 'viva';
  }

  /** Só a estante e as ideias soltas (`null`), ou uma história: baixa e diz se este aparelho ficou em dia com a nuvem. */
  async baixar(id: string | null, espera?: number): Promise<boolean> {
    this.#vivo();
    if (id !== null) return this.#visitarHistoria(id, ['baixar'], espera);
    return (await this.sincronizarTudo({ sentidos: ['baixar'], soEstante: true, ...(espera !== undefined ? { espera } : {}) })).estante;
  }

  /** Uma ideia, solta ou numa história, também a apagada; `null` = não está aqui. */
  async lerIdeia(id: string): Promise<Lido | null> {
    this.#pronto();
    const a = await this.#achar('ideias', id);
    return a ? { colecao: 'ideias', entidade: await this.#entidade('ideias', id, a.h, a.m), versoes: versoesDoItem(a.m) } : null;
  }

  /**
   * As cenas de uma história em que ninguém escreveu desde que o texto entrou aqui por uma cópia ou pela passagem (a `_t` ainda é a do texto):
   * numa cópia que a conta deixou ao sair, o texto delas é um que a conta já teve.
   */
  async cenasIntactas(historia: string): Promise<Set<string>> {
    this.#pronto();
    const h = await this.#historia(historia);
    const saida = new Set<string>();
    for (const { cenaId, m } of this.#itensDeCena(h)) if (m.get('_t') === marcaDoTexto(await this.#texto(h, cenaId, m))) saida.add(cenaId);
    return saida;
  }

  /**
   * SÓ SEM CONTA: tira deste aparelho uma história (os documentos e a entrada na estante) ou uma ideia solta, sem deixar marca. Não é
   * apagar (isso é do ciclo de vida): a estante de sem conta não anda para lugar nenhum, e a mesma história pode voltar a ser copiada para cá.
   */
  async esquecerDaqui(id: string): Promise<void> {
    this.#pronto();
    if (this.#d.nuvem || this.#d.membros) throw new ErroDoNucleo('sem-permissao');
    const e = this.#entrada(id);
    if (e) {
      await this.#tirarHistoriaDaqui(await this.#historia(id));
      return;
    }
    const soltas = await this.#ideiasDoc();
    const mapa = soltas.y.getMap<Y.Map<unknown>>('ideias');
    if (mapa.has(id)) this.#mudar(soltas, null, () => void mapa.delete(id), false);
    await soltas.descarregar();
  }

  /** PARA A CONFERÊNCIA: as versões `antiga` de uma cena (o texto e a data). */
  async versoesAntigasDa(cena: string): Promise<Array<{ readonly texto: string; readonly quando: number }>> {
    const a = await this.#achar('cenas', cena);
    if (!a || !a.h) return [];
    const doc = await this.#docDaCena(a.h, cena, a.m);
    const saida: Array<{ texto: string; quando: number }> = [];
    for (const v of await doc.versoes()) if (v.motivo === 'antiga') saida.push({ texto: await this.#textoDaVersao(doc, v), quando: v.quando });
    return saida;
  }

  /** Marca na estante que este aparelho já pôs por cima o que tinha do formato de antes. */
  marcarPorCima(): void {
    if (!this.estante.podeEscrever) return;
    this.estante.mudar((y) => y.getMap('porCima').set(this.eu, this.#agora()));
  }

  /** Este aparelho já pôs por cima? */
  get pos(): boolean {
    return typeof this.estante.y.getMap('porCima').get(this.eu) === 'number';
  }

  /** Quando este aparelho pôs por cima (`null` = ainda não). */
  quandoPorCima(): number | null {
    const v = this.estante.y.getMap('porCima').get(this.eu);
    return typeof v === 'number' ? v : null;
  }

  // ---------- colaboração X9-2: compartilhar, membros, comentários, conversa, alterações e presença ----------

  #avisarMembros(historia: string): void {
    for (const f of [...this.#ouvintesDosMembros]) {
      try {
        f(historia);
      } catch {
        // ouvinte com defeito não derruba
      }
    }
  }

  #avisarPresenca(historia: string): void {
    for (const f of [...this.#ouvintesDaPresenca]) {
      try {
        f(historia);
      } catch {
        // ouvinte com defeito não derruba
      }
    }
  }

  aoMudarMembros(f: (historia: string) => void): () => void {
    this.#ouvintesDosMembros.add(f);
    return () => void this.#ouvintesDosMembros.delete(f);
  }

  aoMudarPresenca(f: (historia: string) => void): () => void {
    this.#ouvintesDaPresenca.add(f);
    return () => void this.#ouvintesDaPresenca.delete(f);
  }

  async atualizarMembros(historiaId: string): Promise<void> {
    this.#pronto();
    const h = await this.#historia(historiaId);
    await this.#atualizarLista(h);
  }

  #doDono(h: HistoriaNaMemoria): void {
    if (h.dono !== this.pessoa) throw new ErroDoNucleo('so-dono');
    if (!this.#d.membros || !this.#d.publicas || !this.#d.certificado) throw new ErroDoNucleo('sem-rede');
  }

  /** Só quem cuida da história (o dono ou um administrador, B7) mexe na lista. */
  #exigirCuidado(h: HistoriaNaMemoria): void {
    if (!this.#cuidoDe(h)) throw new ErroDoNucleo('so-dono');
    if (!this.#d.membros || !this.#d.publicas || !this.#d.certificado) throw new ErroDoNucleo('sem-rede');
  }

  /** Fazer, mudar ou tirar um administrador é só do dono (B7). */
  #exigirDonoSe(h: HistoriaNaMemoria, tocaAdministrador: boolean): void {
    if (tocaAdministrador && h.dono !== this.pessoa) throw new ErroDoNucleo('so-dono');
  }

  async #fazerBasesDaHistoria(h: HistoriaNaMemoria, apenasCapitulo?: string): Promise<void> {
    if (!apenasCapitulo) {
      if (h.doc.podeFazerBase) await h.doc.fazerBase().catch(() => undefined);
      if (h.planDoc) {
        if (h.planDoc.podeFazerBase) await h.planDoc.fazerBase().catch(() => undefined);
        for (const [id, m] of h.planDoc.y.getMap<Y.Map<unknown>>('cenas').entries()) {
          if (!(m instanceof Y.Map)) continue;
          const dc = await this.#docDaCena(h, id, m).catch(() => null);
          if (dc?.podeFazerBase) await dc.fazerBase().catch(() => undefined);
          const dcomId = docDeComentarios(docDaCena(id, m));
          if (h.comentariosDocs.has(dcomId) || (await this.#d.armazem.pedacos(dcomId)).length > 0) {
            const dcom = await this.#abrirDocComentarios(h, id, docDaCena(id, m)).catch(() => null);
            if (dcom?.podeFazerBase) await dcom.fazerBase().catch(() => undefined);
          }
        }
      }
      if (h.conversaDoc?.podeFazerBase) await h.conversaDoc.fazerBase().catch(() => undefined);
    }
    for (const { capId, esq, esqDoc, escondido } of this.#esqueleto(h)) {
      if (apenasCapitulo && capId !== apenasCapitulo) continue;
      if (escondido && esqDoc.podeFazerBase) await esqDoc.fazerBase().catch(() => undefined);
      const capDocId = esq.get('doc');
      if (typeof capDocId !== 'string') continue;
      const capDoc = await this.#abrirCapDoc(h, capId, capDocId).catch(() => null);
      if (!capDoc) continue;
      if (capDoc.podeFazerBase) await capDoc.fazerBase().catch(() => undefined);
      for (const [id, m] of capDoc.y.getMap<Y.Map<unknown>>('cenas').entries()) {
        if (!(m instanceof Y.Map)) continue;
        const dc = await this.#docDaCena(h, id, m).catch(() => null);
        if (dc?.podeFazerBase) await dc.fazerBase().catch(() => undefined);
        const dcomId = docDeComentarios(docDaCena(id, m));
        if (h.comentariosDocs.has(dcomId) || (await this.#d.armazem.pedacos(dcomId)).length > 0) {
          const dcom = await this.#abrirDocComentarios(h, id, docDaCena(id, m)).catch(() => null);
          if (dcom?.podeFazerBase) await dcom.fazerBase().catch(() => undefined);
        }
      }
    }
  }

  /**
   * Prepara uma história X8 para colaboração (`formato: 2`) e assina a entrada `dono` `v: 2` na lista de membros:
   * cria `planejamento` (`p.<uuid>`), `capitulo` (`k.<tag>.<uuid>`), `cena` (`k.<tag>.<uuid>` / `p.<uuid>`) com
   * a troca anotada e grava bases na época `e1`. RA-2/S1: antes de copiar, baixa a história (o que outro aparelho do dono
   * escreveu e subiu); sem conseguir, `sem-rede` e nada muda. Os docs antigos da época 0 são trocados pelos novos (o ciclo da
   * base, sem o nome da cena). O que está na lixeira não é copiado.
   */
  async compartilhar(historiaId: string): Promise<void> {
    this.#pronto();
    await this.#lerHistoria(historiaId);
    const h = await this.#historia(historiaId);
    this.#doDono(h);
    const ger = this.#d.geracoes();
    const g = geracaoMaisNova(ger);
    if (g < 1) throw new ErroDoNucleo('sem-geracao');
    await this.#carregarLista(h).catch(() => undefined);
    if (h.estado && this.#ehV2(h)) return;

    if (!this.#ehV2(h) && (this.#comRede || this.#d.nuvem)) {
      const emDia = await this.#visitarHistoria(h.id, ['baixar']).catch(() => false);
      if (!emDia) throw new ErroDoNucleo('sem-rede');
    }

    if (!h.estado) {
      const e1 = epocaSeguinte(0, g);
      if (e1 === null) throw new ErroDoNucleo('sem-geracao');
      const escreverDono = () => this.#escreverLista(h, 'dono', () => (h.estado ? null : { pessoa: this.#d.publicas!, papel: 'dono', sal: h.espaco.sal, epoca: e1 }));
      let r = await escreverDono();
      if (r === 'espaco' && (this.#comRede || this.#d.nuvem || this.#d.caminhos().length > 0)) {
        await this.#visitarHistoria(h.id, ['subir'], 10_000).catch(() => false);
        r = await escreverDono();
      }
      if (r !== 'ok') throw new ErroDoNucleo(r === 'rede' ? 'sem-rede' : 'recusado');
    }

    const trocadas: Array<{ readonly cenaId: string; readonly de: string }> = [];
    const novosDocs: Documento[] = [h.doc];
    let sobras: string[] = [];
    if (!this.#ehV2(h)) {
      // RA-2/B2: os ids escolhidos ficam no `meta` (`preparando`) ANTES de nascer qualquer documento; se o app cai no meio, a
      // próxima vez reaproveita os mesmos, e nada fica solto no armazém nem na ponte
      const antes = lerPreparo(h.doc.y.getMap<unknown>('meta').get('preparando'));
      const prep = montarPreparo(h.doc.y, antes, h.mortos);
      h.doc.mudar(() => {
        h.doc.y.getMap<unknown>('meta').set('preparando', prep);
      });
      await h.doc.descarregar();
      if (antes) {
        const usados = new Set(docsDoPreparo(prep));
        sobras = docsDoPreparo(antes).filter((d) => !usados.has(d));
      }

      const docPlan = prep.plan;
      const planDoc = await this.#abrirDoc(docPlan, TIPO_PLANEJAMENTO, h.espaco.nome, this.#chaveiroDe(h, docPlan), null, (d) => {
        this.#observarSubdoc(h, d, ['cenas', 'personagens', 'ideias']);
      }, h.porteiro);
      h.planDoc = planDoc;
      novosDocs.push(planDoc);

      const capTags = new Map<string, { tag: string; doc: Documento; docId: string }>();
      for (const [capId, m] of h.doc.y.getMap<Y.Map<unknown>>('capitulos').entries()) {
        if (!(m instanceof Y.Map)) continue;
        if (!prep.caps[capId]) continue; // na lixeira
        const { tag, doc: docCap } = prep.caps[capId]!;
        const capDoc = await this.#abrirCapDoc(h, capId, docCap);
        if (!capDoc) throw new ErroDoNucleo('sem-permissao');
        capDoc.mudar(() => {
          const ficha = capDoc.y.getMap<unknown>('ficha');
          copiarItem(m, ficha, ['historia', 'titulo', 'resumo']);
          if (!ficha.has('historia')) ficha.set('historia', h.id);
        });
        capTags.set(capId, { tag, doc: capDoc, docId: docCap });
        novosDocs.push(capDoc);
      }

      planDoc.mudar(() => {
        for (const col of ['personagens', 'ideias'] as const) {
          const dest = planDoc.y.getMap<Y.Map<unknown>>(col);
          for (const [id, m] of h.doc.y.getMap<Y.Map<unknown>>(col).entries()) {
            if (!(m instanceof Y.Map)) continue;
            const n = novoItem(dest, id);
            copiarItem(m, n, camposDoItem(col));
          }
        }
      });

      const camposCena = camposDoItem('cenas');
      for (const [cenaId, m] of h.doc.y.getMap<Y.Map<unknown>>('cenas').entries()) {
        if (!(m instanceof Y.Map) || !prep.cenas[cenaId]) continue;
        const oldDoc = docDaCena(cenaId, m);
        trocadas.push({ cenaId, de: oldDoc });
        const aberto = this.#abertos.get(oldDoc);
        const versoesLocais = await this.#d.armazem.versoes(oldDoc);
        const capId = typeof m.get('capitulo') === 'string' ? (m.get('capitulo') as string) : null;
        const alvoCap = capId ? capTags.get(capId) : undefined;
        const destDoc = alvoCap ? alvoCap.doc : planDoc;
        const newDoc = prep.cenas[cenaId]!;

        // W1: a cena vai no formato em que está (a rica vai rica, pelo `levarTexto`)
        const yFora = aberto ? null : yDoEstado((await this.#d.armazem.pedacos(oldDoc)).map((p) => p.bytes));
        let cenaDoc: Documento;
        try {
          const yOrigem = aberto ? aberto.doc.y : yFora;
          const texto = yOrigem ? textoDe(yOrigem) : '';
          destDoc.mudar(() => {
            const n = novoItem(destDoc.y.getMap<Y.Map<unknown>>('cenas'), cenaId);
            copiarItem(m, n, camposCena);
            if (!alvoCap && capId !== null) n.set('capitulo', null);
            n.set('doc', newDoc);
            n.set('_t', marcaDoTexto(texto));
            levarTrocas(cenaId, m, n);
            gravarTroca(n, { doc: newDoc, de: oldDoc, t: marcaDoTexto(texto), tNovo: marcaDoTexto(texto), em: this.#agora() });
          });
          cenaDoc = await this.#abrirDoc(newDoc, TIPO_CENA, h.espaco.nome, this.#chaveiroDe(h, newDoc), cenaId, undefined, h.porteiro);
          if (yOrigem && (texto || cenaRica(yOrigem))) {
            levarTexto(yOrigem, cenaDoc);
            cenaDoc.semVersaoDoQueMudou();
          }
        } finally {
          yFora?.destroy();
        }
        // RA-2/B2: o documento pode vir de uma vez que caiu no meio, já com parte das versões
        const jaCopiadas = new Set((await cenaDoc.versoes()).map((v) => `${v.motivo}:${v.quando}`));
        for (const vs of versoesLocais) {
          if (jaCopiadas.has(`${vs.motivo}:${vs.quando}`)) continue;
          const full = await this.#d.armazem.versao(oldDoc, vs.id);
          if (full) await cenaDoc.guardarVersaoDe(full.estado, { motivo: full.motivo, quando: full.quando });
        }
        novosDocs.push(cenaDoc);
      }

      h.doc.mudar(() => {
        const meta = h.doc.y.getMap<unknown>('meta');
        meta.set('formato', 2);
        meta.set('planejamento', docPlan);
        meta.set('historia', h.id);
        meta.set('compartilhadaEm', this.#agora());
        meta.delete('preparando');
        const caps = h.doc.y.getMap<Y.Map<unknown>>('capitulos');
        // o que está na lixeira não deixa o título à vista de quem entrar (o nome dele vai no fim, com a chave do dono)
        for (const capId of [...caps.keys()]) if (!capTags.has(capId)) caps.delete(capId);
        for (const [capId, info] of capTags) {
          const m = caps.get(capId);
          if (!(m instanceof Y.Map)) continue;
          m.set('tag', info.tag);
          m.set('doc', info.docId);
          m.set('fechado', false);
          m.delete('titulo');
          m.delete('resumo');
          m.delete('historia');
        }
        h.doc.y.getMap('cenas').clear();
        h.doc.y.getMap('personagens').clear();
        h.doc.y.getMap('ideias').clear();
      });
    }

    for (const d of novosDocs) {
      await d.descarregar().catch(() => undefined);
      if (!d.podeFazerBase) continue;
      const fez = await d.fazerBase().then(() => true, () => false);
      if (fez && d === h.doc) await this.#d.local.gravarConfig(BASE_LIMPA + d.id, true);
    }
    // o texto já está na cópia, gravado: os de antes acabam, sem o nome (os membros novos leem o fim). O que não der agora, o
    // `#acabarTrocas` termina
    for (const { cenaId, de } of trocadas) {
      if ((await this.#d.armazem.registros(de).catch(() => [])).length > 0) await this.#encerrarTrocado(h, cenaId, de, '').catch(() => undefined);
      await this.#fecharDoc(de);
    }
    this.#refazerHistoria(h);
    if (this.#ligada === h.id) {
      const l = this.#ligacoes.get(h.espaco.nome);
      if (l) await l.sinc.abrirEspaco(h.espaco.nome, async () => this.#docsDaHistoria(h), h.espaco.sal).catch(() => undefined);
    }
    if (this.#comRede || this.#d.nuvem) {
      await this.#visitarHistoria(h.id, ['subir']).catch(() => false);
    }
    // RA-2/B2: o que a vez de antes escolheu e não serve mais (a cena que mudou de capítulo no meio) sai de vez
    for (const [capId, cd] of [...h.capDocs]) if (sobras.includes(cd.id)) h.capDocs.delete(capId);
    await this.#descartar(h, sobras);
    this.#tocarResumo(h.id);
    this.#avisarMembros(h.id);
  }

  /**
   * Um capítulo que não está no esqueleto pode estar escondido (B7) sem este aparelho saber ainda: a lista de membros que ele
   * tem é de antes, ou o `k.<tag>.i` não chegou. Só com a lista de agora e o lugar de todo escondido o capítulo não existe mesmo.
   */
  async #capituloNaoExiste(h: HistoriaNaMemoria, capId: string): Promise<boolean> {
    if (!h.semCapitulo.has(capId)) {
      if (!(await this.#carregarLista(h))) return false;
      h.semCapitulo.add(capId);
    }
    return this.#tagsForaDoEsqueleto(h).every((tag) => {
      const doc = h.escondidos.get(tag);
      return doc !== undefined && lugarDoEscondido(doc.y, tag) !== null;
    });
  }

  /**
   * RA-2/S3: um aparelho do dono, sem internet e sem saber que a história virou `formato: 2`, escreve nos mapas da X8 do
   * `historia`, que ninguém lê mais: cena, personagem, ideia ou capítulo novos. Cada entrada que aparece ali vai para o
   * planejamento ou para o capítulo certo e sai dali; o capítulo ganha tag e documento, e a cena aponta o documento dela
   * como o de antes (o texto vem pelo `#acabarTrocas`, no aparelho que o tem). Os ids novos saem do id do item, iguais em
   * todo aparelho do dono, que podem fazer isto ao mesmo tempo. Limite: a mudança num item que já existia antes do
   * compartilhar (título, resumo, estado) caiu num mapa apagado, e o Yjs a descarta; o texto dela volta pela troca.
   */
  async #levarMapasX8(h: HistoriaNaMemoria): Promise<void> {
    if (h.dono !== this.pessoa || !h.doc.podeEscrever || this.#fechado) return;
    const y = h.doc.y;
    const caps = y.getMap<Y.Map<unknown>>('capitulos');
    const capsX8 = [...caps.entries()].filter(([, m]) => m instanceof Y.Map && typeof m.get('doc') !== 'string');
    if (capsX8.length === 0 && (['cenas', 'personagens', 'ideias'] as const).every((c) => y.getMap(c).size === 0)) return;
    const plan = await this.#abrirPlanDoc(h);
    if (!plan?.podeEscrever) return;

    for (const [capId, m] of capsX8) {
      if (this.#fechado) return;
      if (this.#capituloMorto(h, capId, m)) {
        this.#mudar(h.doc, h, () => caps.delete(capId), false);
        continue;
      }
      const tag = tagDerivadaDeCapitulo(capId);
      const docCap = docDeCapitulo(tag, uuidDerivado('capitulo', capId));
      const capDoc = await this.#abrirCapDoc(h, capId, docCap);
      if (!capDoc?.podeEscrever) return;
      this.#mudar(capDoc, h, () => {
        const ficha = capDoc.y.getMap<unknown>('ficha');
        copiarItem(m, ficha, ['historia', 'titulo', 'resumo']);
        if (!ficha.has('historia')) ficha.set('historia', h.id);
      }, false);
      this.#mudar(h.doc, h, () => {
        m.set('tag', tag);
        m.set('doc', docCap);
        m.set('fechado', false);
        m.delete('titulo');
        m.delete('resumo');
        m.delete('historia');
      }, false);
    }

    const cenas = y.getMap<Y.Map<unknown>>('cenas');
    for (const [cenaId, m] of [...cenas.entries()]) {
      if (this.#fechado) return;
      if (m instanceof Y.Map && !this.#cenaMorta(h, cenaId, m)) {
        const capId = typeof m.get('capitulo') === 'string' ? (m.get('capitulo') as string) : null;
        // pelo esqueleto inteiro: a cena de um capítulo escondido (B7) não pode cair no planejamento, que mais gente lê
        const esq = capId !== null ? this.#esqueleto(h).find((x) => x.capId === capId)?.esq : undefined;
        // sem achar o capítulo, ela espera onde está até ter certeza de que ele não é um escondido que ainda não chegou
        if (capId !== null && !esq && !(await this.#capituloNaoExiste(h, capId))) continue;
        const docCapId = esq?.get('doc');
        const tag = tagDoCapitulo(docCapId);
        let dest: Documento = plan;
        let docCena = docDeCenaSolta(uuidDerivado('cena', cenaId));
        let noCapitulo = false;
        if (capId !== null && tag !== null && typeof docCapId === 'string') {
          const capDoc = await this.#abrirCapDoc(h, capId, docCapId);
          if (!capDoc?.podeEscrever) continue;
          dest = capDoc;
          docCena = docDeCenaNoCapitulo(tag, uuidDerivado('cena', cenaId));
          noCapitulo = true;
        }
        const mapa = dest.y.getMap<Y.Map<unknown>>('cenas');
        if (!mapa.has(cenaId)) {
          const antigo = docDaCena(cenaId, m);
          this.#mudar(dest, h, () => {
            const n = novoItem(mapa, cenaId);
            copiarItem(m, n, camposDoItem('cenas'));
            if (!noCapitulo) n.set('capitulo', null);
            n.set('doc', docCena);
            n.set('_t', marcaDoTexto(''));
            // o documento novo nasce vazio: o texto vem pelo `#acabarTrocas`, no aparelho que o tem
            gravarTroca(n, { doc: docCena, de: antigo, t: marcaDoTexto(''), tNovo: marcaDoTexto(''), em: this.#agora() });
          }, false);
        }
      }
      this.#mudar(h.doc, h, () => cenas.delete(cenaId), false);
    }

    for (const col of ['personagens', 'ideias'] as const) {
      const velho = y.getMap<Y.Map<unknown>>(col);
      const novo = plan.y.getMap<Y.Map<unknown>>(col);
      for (const [id, m] of [...velho.entries()]) {
        if (m instanceof Y.Map && m.get('apagado') !== true && !novo.has(id)) {
          this.#mudar(plan, h, () => copiarItem(m, novoItem(novo, id), camposDoItem(col)), false);
        }
        this.#mudar(h.doc, h, () => velho.delete(id), false);
      }
    }
    this.#refazerHistoria(h);
  }

  /** Os fios (ou as respostas deles) de `fios` que ainda não estão nos comentários `com`. */
  #faltamFios(com: Documento, fios: readonly FioDeComentario[]): FioDeComentario[] {
    const mapa = com.y.getMap<Y.Map<unknown>>('fios');
    return fios.filter((f) => {
      const ja = mapa.get(f.id);
      if (!(ja instanceof Y.Map)) return true;
      const resps = ja.get('respostas');
      return f.respostas.some((r) => !(resps instanceof Y.Map) || !resps.has(r.id));
    });
  }

  /**
   * Copia para os comentários `destCom` os fios que faltam (as âncoras refeitas de `yAntigo` para `yNovo`, o texto da cena
   * de antes e o de agora) e, nos fios que já estão lá, as respostas que faltam. Não mexe no que já está lá. Copia os
   * campos como estão em `origem` (RA-2/M1: os selos vão junto, e o autor continua conferindo depois da cópia).
   */
  #copiarFios(destCom: Documento, origem: Y.Doc, fios: readonly FioDeComentario[], yAntigo: Y.Doc, yNovo: Y.Doc): void {
    const faltam = this.#faltamFios(destCom, fios);
    if (faltam.length === 0) return;
    const fiosDeOrigem = origem.getMap<Y.Map<unknown>>('fios');
    const copia = (de: Y.Map<unknown>, pular: ReadonlySet<string> = new Set()): Y.Map<unknown> => {
      const para = new Y.Map<unknown>();
      for (const [k, v] of de.entries()) {
        if (pular.has(k)) continue;
        if (v instanceof Y.Map) para.set(k, copia(v));
        else if (!(v instanceof Y.AbstractType)) para.set(k, v);
      }
      return para;
    };
    destCom.mudar(() => {
      const mapaFios = destCom.y.getMap<Y.Map<unknown>>('fios');
      for (const f of faltam) {
        const fonte = fiosDeOrigem.get(f.id);
        if (!(fonte instanceof Y.Map)) continue;
        const respsFonte = fonte.get('respostas');
        const ja = mapaFios.get(f.id);
        if (ja instanceof Y.Map) {
          let rm = ja.get('respostas');
          if (!(rm instanceof Y.Map)) {
            rm = new Y.Map<unknown>();
            ja.set('respostas', rm);
          }
          for (const r of f.respostas) {
            const rf = respsFonte instanceof Y.Map ? respsFonte.get(r.id) : undefined;
            if (rf instanceof Y.Map && !(rm as Y.Map<unknown>).has(r.id)) (rm as Y.Map<unknown>).set(r.id, copia(rf));
          }
          continue;
        }
        // W2: do Markdown ao rico, pela linha e pelas letras visíveis (`recolocarFio`); a âncora que não vale fica como estava,
        // e a que não vale num documento de outro formato fica recolhida ("Trecho apagado ou alterado")
        const outroFormato = cenaRica(yAntigo) !== cenaRica(yNovo);
        const anc = recolocarFio(yAntigo, yNovo, f) ?? (outroFormato ? ancorarTrecho(yNovo, 0, 0) : { de: f.de, ate: f.ate });
        const fm = copia(fonte, new Set(['de', 'ate', 'respostas']));
        fm.set('de', anc.de);
        fm.set('ate', anc.ate);
        const rm = new Y.Map<unknown>();
        for (const r of f.respostas) {
          const rf = respsFonte instanceof Y.Map ? respsFonte.get(r.id) : undefined;
          if (rf instanceof Y.Map) rm.set(r.id, copia(rf));
        }
        fm.set('respostas', rm);
        mapaFios.set(f.id, fm);
      }
    });
  }

  // ---------- a conversão das cenas de antes para o texto rico (W2, 18/12/2026; `docs/writer/PLANO.md` §16.3) ----------
  //
  // Atrás de `rico: true` (desligado até a W5). A cena de formato 1 vira rica num documento NOVO (`#tentarConverter`): o texto
  // convertido e o aviso para o app antigo, as versões deste aparelho, os comentários com a âncora recolocada; no item, de uma
  // vez, o `doc` novo, o `_formato: 2` e a troca (`_conv.<doc>`, em `trocas.ts`). Depois, o fim `trocado` do de antes.
  // Quem converte: só quem escreve na cena, com ela em dia com a nuvem (até 3 s). Quando: a cena aberta, na hora (`abrirCena`),
  // e a história inteira em segundo plano quando alguém que escreve a abre (`ligarHistoria`, uma cena de cada vez). Depois,
  // em todo aparelho (com ou sem `rico`), o `#arrumar`: o que este aparelho escreveu no documento de antes sem saber, a
  // conversão que perdeu (dois aparelhos ao mesmo tempo) e o que um app antigo escreveu em volta do aviso.
  // Nada some: o que não entra na cena vira cópia de conflito.

  /** Converte a cena, se der agora (uma conversão por cena de cada vez neste aparelho). */
  #converterCena(id: string): Promise<SituacaoDaConversao> {
    const ja = this.#convertendo.get(id);
    if (ja) return ja;
    const p = this.#tentarConverter(id)
      .catch((): SituacaoDaConversao => 'espera')
      .finally(() => this.#convertendo.delete(id));
    this.#convertendo.set(id, p);
    return p;
  }

  /** A cena (e os comentários dela) em dia com a nuvem: sem nuvem, sim; sem resposta em `esperaDaConversao` (3 s), não. */
  async #emDiaParaConverter(h: HistoriaNaMemoria, docs: readonly string[]): Promise<boolean> {
    if (!this.#d.nuvem) return true;
    return this.#visitarHistoria(h.id, ['baixar'], this.#d.esperaDaConversao ?? 3000, undefined, docs).catch(() => false);
  }

  /** Fecha e tira do armazém deste aparelho (nunca da nuvem) um documento de cena ou de comentários. */
  async #tirarDoAparelho(h: HistoriaNaMemoria, doc: string): Promise<void> {
    await this.#fecharDoc(doc);
    h.comentariosDocs.delete(doc);
    await this.#d.armazem.apagarDocumento(doc).catch(() => undefined);
  }

  async #tentarConverter(id: string): Promise<SituacaoDaConversao> {
    if (this.#d.rico !== true || this.#fechado) return 'desligada';
    const a = await this.#achar('cenas', id);
    if (!a?.h) return 'espera';
    const h = a.h;
    if (itemRico(a.m)) return 'rica';
    if (!a.doc.podeEscrever) return 'sem-permissao';
    const antigo = docDaCena(id, a.m);
    if (h.ciclo.acabou(antigo)) return 'espera';
    // a folha de antes está nela agora: converte quando ela fechar (ou na próxima vez que a cena abrir)
    if (this.#presas.has(antigo)) return 'aberta';
    const comAntigo = ehDocDeCapitulo(antigo) || ehDocDePlanejamento(antigo) ? docDeComentarios(antigo) : null;
    if (!(await this.#emDiaParaConverter(h, comAntigo ? [antigo, comAntigo] : [antigo]))) return 'espera';

    // enquanto esperava, a cena pode ter mudado (outro aparelho converteu, ela foi movida, apagada ou aberta)
    const b = await this.#achar('cenas', id);
    if (!b?.h || b.h !== h) return 'espera';
    if (itemRico(b.m)) return 'rica';
    if (docDaCena(id, b.m) !== antigo || !b.doc.podeEscrever || this.#presas.has(antigo)) return 'espera';
    const velho = await this.#docDaCena(h, id, b.m);
    if (cenaRica(velho)) {
      // o documento já é rico (o item é que não sabia)
      this.#mudar(b.doc, h, () => b.m.set(FORMATO_DO_ITEM, FORMATO_RICO), false);
      return 'rica';
    }
    if (!velho.podeEscrever) return 'sem-permissao';
    const texto = textoDe(velho);
    // o texto que o item conhece ainda não chegou: converter agora faria uma cena vazia
    const palavrasDoItem = b.m.get('palavras');
    if (texto.trim() === '' && typeof palavrasDoItem === 'number' && palavrasDoItem > 0) return 'espera';
    // a cena que passaria do limite fica no formato de antes (§16.6)
    if (estadoDeTexto(texto, true).length > MAX_ESTADO_DA_CENA_RICA) {
      this.#grandes.add(id);
      return 'grande';
    }
    this.#grandes.delete(id);

    const novoId = docNovoDaCenaComo(antigo, idDeDocumento());
    const novoCom = comAntigo ? docDeComentarios(novoId) : null;
    const desistir = async (): Promise<void> => {
      await this.#descartar(h, novoCom ? [novoId, novoCom] : [novoId]);
    };
    let ficou = '';
    let titulo = '';
    try {
      const novo = await this.#abrirDoc(novoId, TIPO_CENA, h.espaco.nome, this.#chaveiroDe(h, novoId), id, undefined, h.porteiro);
      if (!novo.podeEscrever) {
        await desistir();
        return 'sem-permissao';
      }
      ficou = iniciarCenaRica(novo, texto, this.#d.avisoDaCenaRica ?? '');
      novo.semVersaoDoQueMudou();
      // as versões deste aparelho vão junto (o histórico lê os dois formatos)
      for (const vs of await velho.versoes()) {
        const yv = await velho.abrirVersao(vs.id);
        if (yv) {
          await novo.guardarVersaoDe(Y.encodeStateAsUpdate(yv), { motivo: vs.motivo, quando: vs.quando });
          yv.destroy();
        }
      }
      // os comentários, com a âncora recolocada no texto rico (os selos vão como estão: não assinam a âncora)
      if (comAntigo && novoCom && (h.comentariosDocs.has(comAntigo) || (await this.#d.armazem.pedacos(comAntigo)).length > 0)) {
        const papel = this.#papelEm(h, comAntigo);
        if (papel === null || !PAPEIS_QUE_COMENTAM.has(papel)) {
          // quem não lê os comentários não os leva: não converte
          await desistir();
          return 'sem-permissao';
        }
        const oldCom = await this.#abrirDocComentarios(h, id, antigo);
        const fios = lerFios(oldCom.y, id, this.#conferencia(h, comAntigo, antigo));
        if (fios.length > 0) {
          const newCom = await this.#abrirDocComentarios(h, id, novoId);
          if (!newCom.podeEscrever) {
            await desistir();
            return 'sem-permissao';
          }
          this.#copiarFios(newCom, oldCom.y, fios, velho.y, novo.y);
          if (newCom.podeFazerBase) await newCom.fazerBase().catch(() => undefined);
          await newCom.descarregar().catch(() => undefined);
        }
      }
      if (novo.podeFazerBase) await novo.fazerBase().catch(() => undefined);
      await novo.descarregar().catch(() => undefined);

      // a troca no item, se a cena ainda é a de antes (senão, outro aparelho converteu, ou alguém escreveu no meio)
      const c = await this.#achar('cenas', id);
      if (!c?.h || c.h !== h || itemRico(c.m) || docDaCena(id, c.m) !== antigo || !c.doc.podeEscrever || textoDe(velho) !== texto || this.#presas.has(antigo)) {
        await desistir();
        return c && itemRico(c.m) ? 'rica' : 'espera';
      }
      const agora = this.#agora();
      const tAntes = marcaDoTexto(texto);
      const tNovo = marcaDoTexto(ficou);
      titulo = textoDoCampo(c.m.get('titulo'));
      const palavras = palavrasDe(novo);
      this.#mudar(
        c.doc,
        h,
        () => {
          const m = c.m;
          gravarTroca(m, { doc: novoId, de: antigo, t: tAntes, tNovo, em: agora });
          m.set('doc', novoId);
          m.set(FORMATO_DO_ITEM, FORMATO_RICO);
          // a `_t` (o texto que a migração ou o "por cima" deixaram) é recalculada só se ninguém mexeu nele depois
          if (m.get('_t') === tAntes) m.set('_t', tNovo);
          if (m.get('palavras') !== palavras) gravarNoItem(m, { palavras }, this.#carimbo(m));
        },
        false,
      );
    } catch (e) {
      await desistir();
      throw e;
    }
    this.#refazerHistoria(h);
    // o novo e o item gravados antes do fim do de antes; o que não der agora, o `#acabarTrocas` termina
    await this.descarregar();
    await this.#encerrarTrocado(h, id, antigo, titulo).catch(() => undefined);
    return 'convertida';
  }

  /** Os itens de cena de uma história que estão na memória (o mapa da X8, ou o planejamento e os capítulos abertos). */
  #itensDeCena(h: HistoriaNaMemoria): Array<{ readonly contDoc: Documento; readonly cenaId: string; readonly m: Y.Map<unknown> }> {
    const saida: Array<{ contDoc: Documento; cenaId: string; m: Y.Map<unknown> }> = [];
    const conts = this.#ehV2(h) ? [...(h.planDoc ? [h.planDoc] : []), ...h.capDocs.values()] : [h.doc];
    for (const contDoc of conts) {
      for (const [cenaId, m] of contDoc.y.getMap<Y.Map<unknown>>('cenas').entries()) if (m instanceof Y.Map && this.#noLugar(h, contDoc, cenaId, m)) saida.push({ contDoc, cenaId, m });
    }
    return saida;
  }

  // Quem escreve num documento da história põe nele o que quiser: um item com o documento de um capítulo que não vê, uma troca
  // que nunca houve, a mesma cena de outro lugar. O aparelho do dono e o do administrador arrumam a história sozinhos e podem
  // mais do que quem escreveu; por isso só seguem o que foi gravado por quem podia fazer aquilo no documento atingido (a
  // revisão de segurança da AP-5, 25/12/2026).

  /** A história nunca foi compartilhada: tudo o que há nela é da própria pessoa. */
  #soMinha(h: HistoriaNaMemoria): boolean {
    return !this.#ehV2(h) && !h.estado && h.dono === this.pessoa;
  }

  /** O documento da cena é do lugar em que o item está (o planejamento, ou o mesmo capítulo)? */
  #noLugar(h: HistoriaNaMemoria, contDoc: Documento, cenaId: string, m: Y.Map<unknown>): boolean {
    const doc = docDaCena(cenaId, m);
    return !this.#ehV2(h) || UUID.test(doc) || escopoDoDoc(doc) === escopoDoDoc(contDoc.id);
  }

  /** A pessoa cujo aparelho gravou o valor de agora de uma chave (`null` = não se sabe). */
  #quemGravou(h: HistoriaNaMemoria, doc: Documento, mapa: Y.Map<unknown>, chave: string): string | null {
    const aparelho = doc.aparelhoDaChave(mapa, chave);
    return aparelho === null ? null : aparelho === this.eu ? this.pessoa : h.porteiro.pessoaDoAparelho(aparelho);
  }

  #escreveEm(h: HistoriaNaMemoria, pessoa: string | null, doc: string): boolean {
    const papel = pessoa === null ? null : this.#papelDe(h, pessoa, doc);
    return papel !== null && PAPEIS_QUE_ESCREVEM.has(papel);
  }

  /**
   * O item pode citar `doc` como um documento de antes? Sim, se é do mesmo lugar do item, se os fins assinados levam de `doc` ao
   * documento da cena, ou se quem gravou a citação escreve em `doc`. Os de antes de compartilhar (um UUID) só o dono abre, e só
   * os conhece quem já lia a cena.
   */
  #citacaoVale(h: HistoriaNaMemoria, contDoc: Documento, cenaId: string, m: Y.Map<unknown>): ValeACitacao {
    if (this.#soMinha(h)) return () => true;
    const atual = docDaCena(cenaId, m);
    return (doc, chave) => {
      if (UUID.test(doc) || escopoDoDoc(doc) === escopoDoDoc(contDoc.id)) return true;
      let d: string | null = doc;
      for (let i = 0; d !== null && i < 32; i++) {
        const e: { readonly estado: string; readonly motivo?: string | null; readonly sucessor?: string | null } = h.ciclo.estadoProprio(d);
        d = e.estado !== 'vivo' && e.motivo === 'trocado' ? (e.sucessor ?? null) : null;
        if (d === atual) return true;
      }
      return this.#escreveEm(h, this.#quemGravou(h, contDoc, m, chave), doc);
    };
  }

  /** Para `levarTrocas`: o que não vale só é barrado por quem escreve em `doc`; na mão dos outros, copiar não lhe dá valor. */
  #citacaoPassa(h: HistoriaNaMemoria, contDoc: Documento, cenaId: string, m: Y.Map<unknown>): ValeACitacao {
    const vale = this.#citacaoVale(h, contDoc, cenaId, m);
    return (doc, chave) => vale(doc, chave) || !this.#escreveEm(h, this.pessoa, doc);
  }

  #antecessores(h: HistoriaNaMemoria, x: { readonly contDoc: Documento; readonly cenaId: string; readonly m: Y.Map<unknown> }): string[] {
    return antecessoresDe(x.cenaId, x.m, this.#citacaoVale(h, x.contDoc, x.cenaId, x.m));
  }

  #trocas(h: HistoriaNaMemoria, x: { readonly contDoc: Documento; readonly cenaId: string; readonly m: Y.Map<unknown> }): TrocaDaCena[] {
    const vale = this.#citacaoVale(h, x.contDoc, x.cenaId, x.m);
    return trocasDe(x.cenaId, x.m).filter((t) => vale(t.doc, t.chave!) && (t.de === null || vale(t.de, t.chave!)));
  }

  /**
   * Converte as cenas de antes de uma história (W2), uma de cada vez: o que a W5 liga quando alguém que escreve abre a
   * história. As que não dão agora (sem rede, abertas na folha de antes, sem permissão) ficam para a próxima vez.
   */
  async converterCenas(historia: string): Promise<ResultadoDaConversao> {
    this.#pronto();
    const h = await this.#historia(historia);
    return this.#converterHistoria(h);
  }

  #converterHistoria(h: HistoriaNaMemoria): Promise<ResultadoDaConversao> {
    if (h.convertendo) return h.convertendo;
    const p = (async (): Promise<ResultadoDaConversao> => {
      let convertidas = 0;
      let ricas = 0;
      let faltam = 0;
      const grandes: string[] = [];
      if (this.#d.rico === true) {
        for (const c of await this.#lista('cenas', h, false, false)) {
          if (this.#fechado) break;
          const s = await this.#converterCena(c.id);
          if (s === 'convertida') convertidas++;
          else if (s === 'rica') ricas++;
          else {
            faltam++;
            if (s === 'grande') grandes.push(c.id);
          }
        }
      }
      await this.#arrumar(h);
      return { convertidas, ricas, faltam, grandes };
    })().finally(() => (h.convertendo = null));
    h.convertendo = p;
    return p;
  }

  /** O documento como este aparelho o tem (o aberto, ou lido do armazém sem abrir); `null` se não está aqui. */
  async #yDoAparelho(doc: string): Promise<{ readonly y: Y.Doc; readonly fim: () => void } | null> {
    const aberto = this.#abertos.get(doc);
    if (aberto) return { y: aberto.doc.y, fim: () => undefined };
    const pedacos = await this.#d.armazem.pedacos(doc).catch(() => []);
    if (pedacos.length === 0) return null;
    const y = yDoEstado(pedacos.map((p) => p.bytes));
    return y ? { y, fim: () => y.destroy() } : null;
  }

  /**
   * Uma cópia de conflito da cena com `texto`, ao lado dela (ou no capítulo `capId`). Com versão nova (não colide com outra
   * cópia da mesma cena); a cópia com o mesmo texto que já existe não se repete (o que roda de novo depois de cair no meio).
   * `forcar`: sem lugar em que a pessoa escreva, vira uma história só dela. `false` = não deu, tentar depois.
   */
  async #copiaDeTexto(h: HistoriaNaMemoria, cenaId: string, m: Y.Map<unknown>, texto: string, o: { readonly de: string; readonly capId?: string | null; readonly forcar?: boolean }): Promise<boolean> {
    const rico = this.#d.rico === true;
    const alvo = textoNormalizado(texto, rico);
    for (const { cenaId: id, m: x } of this.#itensDeCena(h)) {
      if (x.get('conflito_de') !== cenaId || this.#cenaMorta(h, id, x)) continue;
      const t = await this.#texto(h, id, x).catch(() => null);
      if (t !== null && textoNormalizado(t, rico) === alvo) return true;
    }
    const capDaCena = typeof m.get('capitulo') === 'string' ? (m.get('capitulo') as string) : null;
    const capId = await this.#lugarDoResgate(h, o.capId !== undefined ? o.capId : capDaCena, o.de);
    if (capId === undefined && !o.forcar) return false;
    const cena = entidadeDoItem('cenas', cenaId, m, this.dono, texto);
    if (capId === undefined) {
      await this.importar({ campos: { titulo: cena.titulo }, soltas: [{ ...this.#camposDaCena(cena), texto }], capitulos: [], personagens: [], ideias: [] });
      return true;
    }
    const ts = this.#carimbo(m);
    const perdedor: Registro = {
      id: cenaId,
      colecao: 'cenas',
      versao: ts,
      apagado: false,
      dados: { ...this.#camposDaCena(cena), capitulo: capId, texto, _v: { ...versoesDoItem(m), texto: ts } },
    };
    const copia = copiaDeConflito(perdedor);
    try {
      await this.#gravarCenaNova(h, copia.id, { ...padroes('cenas'), ...copia.dados, capitulo: capId, apagado: false } as Dados, texto, copia.versao, versoesDe(copia.dados));
      return true;
    } catch {
      return false;
    }
  }

  /** Os fios (e as respostas) de um documento de comentários que saiu que faltam nos da cena. Devolve se terminou. */
  async #levarFios(h: HistoriaNaMemoria, cenaId: string, yCom: Y.Doc, docCom: string, docCenaDeles: string, yCenaDeles: Y.Doc | null): Promise<'feito' | 'espera' | 'nao'> {
    const fios = lerFios(yCom, cenaId, this.#conferencia(h, docCom, docCenaDeles));
    if (fios.length === 0) return 'feito';
    const a = await this.#achar('cenas', cenaId);
    if (!a?.h) return 'feito';
    const docAtual = docDaCena(cenaId, a.m);
    const papel = this.#papelEm(h, docDeComentarios(docAtual));
    if (papel === null || !PAPEIS_QUE_COMENTAM.has(papel)) return 'nao';
    const cenaAtual = await this.#docDaCena(h, cenaId, a.m);
    const com = await this.#abrirDocComentarios(h, cenaId, docAtual);
    // sem o texto e os comentários de agora, as âncoras cairiam no começo, por cima das que quem trocou já pôs
    if ((await this.#aindaNaoChegou(cenaId, a.m, cenaAtual)) || (await this.#emDia(h.espaco, [docAtual, docDeComentarios(docAtual)], 'baixar')) !== 'sim') return 'espera';
    if (!com.podeEscrever) return this.#faltamFios(com, fios).length === 0 ? 'feito' : 'nao';
    const yCena = yCenaDeles ?? new Y.Doc();
    try {
      this.#copiarFios(com, yCom, fios, yCena, cenaAtual.y);
    } finally {
      if (!yCenaDeles) yCena.destroy();
    }
    return 'feito';
  }

  /**
   * Um app antigo (que não conhece a cena rica) escreveu no `Y.Text` dela, em volta do aviso: o que ele escreveu vira cópia de
   * conflito (sem o aviso) e o `Y.Text` volta ao aviso.
   */
  async #guardarOQueOAppAntigoEscreveu(h: HistoriaNaMemoria, cenaId: string, doc: Documento): Promise<void> {
    const escrito = escritoEmVoltaDoAviso(doc.y);
    if (escrito === null || !doc.podeEscrever) return;
    const a = await this.#achar('cenas', cenaId);
    if (!a?.h || docDaCena(cenaId, a.m) !== doc.id || !a.doc.podeEscrever) return;
    if (escrito !== '' && !(await this.#copiaDeTexto(h, cenaId, a.m, escrito, { de: doc.id }))) return;
    doc.mudar(() => reporAviso(doc.y, this.#d.avisoDaCenaRica));
  }

  // ---------- o ciclo de vida dos documentos (AP-5, 25/12/2026; `docs/ARQUITETURA.md` §6.8) ----------
  //
  // Apagar uma história é o fim do espaço dela; apagar um capítulo ou uma cena, o fim dos documentos (o do capítulo, o de cada
  // cena e os comentários dela, num lote). Compartilhar, mudar de capítulo e virar rica trocam o documento da cena por outro.
  // Quem guarda, pergunta, resgata e limpa é o `CicloDoEspaco` da base; daqui saem os ganchos (onde cada cópia entra) e o
  // `#arrumar`, que deixa os itens de acordo com o que o ciclo diz. O item fica no mapa até o fim ser definitivo: quem o
  // esconde é o ciclo, e nenhuma marca de apagado nova é gravada (a de antes da AP-5 continua lida).

  /** Os espaços que têm ciclo neste aparelho, e os que já acabaram (sem abrir história nenhuma). */
  async #lerCiclosDoAparelho(): Promise<void> {
    for (const i of await this.#d.armazem.documentos().catch(() => [])) {
      if (!i.ciclo) continue;
      const doEspaco = espacoDoDocDoEspaco(i.id);
      const espaco = doEspaco ?? i.ciclo.espaco;
      if (espaco) this.#comCiclo.add(espaco);
      if (doEspaco && finsValendo(await lerCiclo(this.#d.armazem, i.id, null)).length > 0) this.#acabadas.add(doEspaco);
    }
  }

  #abrirCiclo(h: HistoriaNaMemoria, docHistoria: string): Promise<CicloDoEspaco> {
    return CicloDoEspaco.abrir({
      espaco: h.espaco.nome,
      app: 'writer',
      armazem: this.#d.armazem,
      identidade: this.#d.identidade,
      pessoa: this.pessoa,
      dona: h.dono,
      porteiro: h.porteiro,
      chaveiroDe: (doc) => this.#chaveiroDe(h, doc),
      // enquanto a história abre, `h.doc` ainda não existe, e nenhum documento dela pode abrir antes dele
      abrir: async (doc) => (h.doc ? (this.#abertos.get(doc)?.doc ?? (await this.#paraReceberNaHistoria(h, doc))) : null),
      documentos: () => (h.doc ? this.#docsDaHistoria(h) : [docHistoria]),
      indice: this.indiceDoCiclo,
      temNuvem: () => (this.#ligacoes.get(h.espaco.nome) ?? this.#indice)?.sinc.temNuvem ?? false,
      canal: this.#d.canal,
      ...(this.#d.agora ? { agora: this.#d.agora } : {}),
      ganchos: {
        novoDocumento: () => this.#rascunho(),
        aoResgatar: (copia, de, sucessor) => this.#resgatar(h, copia, de, sucessor).finally(() => copia.fechar()),
        aoManterNovo: (copia, de) => this.#manterComoNova(h, copia, de).finally(() => copia.fechar()),
        aoGuardarCopia: (origem) => this.#guardarCopiaDaHistoria(h, origem),
        semPergunta: (doc) => this.#soAcompanha(h, doc),
        raizes: (doc) =>
          doc.startsWith('c.') ? { fios: 'mapa' } : this.#capituloDoDoc(h, doc) !== null ? { ficha: 'mapa', cenas: 'mapa' } : { texto: 'texto', rico: 'xml', meta: 'mapa' },
        aoFalhar: (doc) => this.#tentarDeNovo(h, doc),
      },
    });
  }

  /** O documento que recebe a cópia de um resgate: só na memória e só desta pessoa, até o texto entrar na história. */
  #rascunho(): Promise<Documento> {
    const id = idDeDocumento();
    return Documento.abrir({
      id,
      tipo: TIPO_CENA,
      armazem: new ArmazemMemoria(),
      identidade: this.#d.identidade,
      chaveiro: chaveiroDaPessoa(id, this.#d.geracoes()),
      porteiro: this.#d.porteiro,
      canal: null,
    });
  }

  /** O resgate que não deu (a cena nova ainda não chegou) tenta de novo, com esperas que dobram até um minuto. */
  #tentarDeNovo(h: HistoriaNaMemoria, doc: string): void {
    const n = (h.falhas.get(doc) ?? 0) + 1;
    h.falhas.set(doc, n);
    if (this.#fechado) return;
    setTimeout(() => {
      if (!this.#fechado && this.#historias.get(h.id) === h) void h.ciclo.conferir().catch(() => undefined);
    }, Math.min(MINUTO, (this.#d.perguntarACada ?? 2000) * 2 ** Math.min(n - 1, 10)));
  }

  /**
   * O documento para onde a cena foi ainda não está aqui: quem a trocou não o subiu, ou ele vem a caminho. Escrever nele agora
   * faria uma cópia à toa e poria os comentários no começo da cena. Depois de um dia, não se espera mais.
   */
  async #aindaNaoChegou(cenaId: string, m: Y.Map<unknown>, doc: Documento): Promise<boolean> {
    const troca = trocasDe(cenaId, m).find((x) => x.doc === doc.id);
    if (!troca || this.#agora() - troca.em > DIA) return false;
    if (cenaRica(doc)) return false;
    // a cena que nasceu vazia da troca não tem nada para chegar
    if (!itemRico(m) && troca.tNovo === marcaDoTexto('')) return false;
    return itemRico(m) || (doc.y.getText('texto').length === 0 && (await this.#d.armazem.pedacos(doc.id)).length === 0);
  }

  /** O que a base já disse desta história mudou: a tela, as palavras, a rede e os itens acompanham. */
  #mudouOCiclo(h: HistoriaNaMemoria): void {
    if (this.#fechado || this.#historias.get(h.id) !== h) return;
    const nome = h.espaco.nome;
    if (h.ciclo.estadoDoEspaco().estado === 'vivo') this.#acabadas.delete(nome);
    else this.#acabadas.add(nome);
    const antes = h.mortos;
    h.mortos = this.#itensMortos(h);
    const mudaram = [...new Set([...antes, ...h.mortos])].filter((id) => antes.has(id) !== h.mortos.has(id));
    if (mudaram.length > 0) this.#tocarResumo(h.id, false);
    this.#refazerHistoria(h);
    void this.#arrumar(h);
    this.#avisar({ origem: 'servidor', ids: [h.id, ...mudaram] });
  }

  /**
   * Outro aparelho da pessoa apagou ou restaurou uma história: o índice chega antes do fim ou da volta, que estão no espaço da
   * história. Sem a visita, a estante deste aparelho só mudaria no passeio seguinte.
   */
  #mudouOIndiceDoCiclo(): void {
    if (this.#fechado) return;
    const antes = this.#naLixeira;
    const docs = new Set(this.indiceDoCiclo.lixeira().map((x) => x.doc));
    this.#naLixeira = docs;
    for (const e of this.#entradas()) {
      const doc = docDoEspaco(e.espaco.nome);
      const acabada = docs.has(doc);
      // a que saiu da lixeira foi restaurada ou apagada de vez: só a visita diz qual dos dois
      if (acabada === this.#acabadas.has(e.espaco.nome) || (!acabada && !antes.has(doc))) continue;
      // só com rede: o índice pode subir antes do fim ou da volta, e a visita se repete até chegar
      if (this.#comRede && this.#montando === null) {
        this.#visitas.esperarOAnunciado(e.id, () => this.#entrada(e.id) !== null && this.#acabadas.has(e.espaco.nome) !== acabada);
      }
    }
    this.#avisar({ origem: 'servidor', ids: this.#entradas().filter((e) => this.#morta(e)).map((e) => e.id) });
  }

  /** O documento foi apagado (o trocado não conta: a cena segue no sucessor)? */
  #apagadoNoCiclo(h: HistoriaNaMemoria, doc: unknown): boolean {
    if (typeof doc !== 'string' || !h.ciclo) return false;
    // o fim da história inteira não conta: quem a restaura acha cada cena como ela estava
    const e = h.ciclo.estadoProprio(doc);
    return e.estado !== 'vivo' && e.motivo === 'apagado';
  }

  /** O documento que diz se um capítulo vive: o dele no `formato: 2`; no 1, um documento vazio com o id do capítulo. */
  #docDoCapitulo(capId: string, esq?: Y.Map<unknown>): string {
    const doc = esq?.get('doc');
    return typeof doc === 'string' ? doc : capId;
  }

  /** O capítulo cujo documento é `doc`, se for de um capítulo. */
  #capituloDoDoc(h: HistoriaNaMemoria, doc: string): string | null {
    if (!h.doc) return null;
    if (!this.#ehV2(h)) return h.doc.y.getMap('capitulos').has(doc) ? doc : null;
    return this.#esqueleto(h).find((x) => x.esq.get('doc') === doc)?.capId ?? null;
  }

  #itensMortos(h: HistoriaNaMemoria): Set<string> {
    const saida = new Set<string>();
    for (const { cenaId, m } of this.#itensDeCena(h)) if (this.#apagadoNoCiclo(h, docDaCena(cenaId, m))) saida.add(cenaId);
    for (const { capId, esq } of this.#capitulosDaHistoria(h)) if (this.#apagadoNoCiclo(h, this.#docDoCapitulo(capId, esq))) saida.add(capId);
    return saida;
  }

  /** Os capítulos nos dois formatos (no 1, o próprio item). */
  #capitulosDaHistoria(h: HistoriaNaMemoria): NoEsqueleto[] {
    if (this.#ehV2(h)) return this.#esqueleto(h);
    const saida: NoEsqueleto[] = [];
    for (const [capId, esq] of h.doc.y.getMap<Y.Map<unknown>>('capitulos').entries()) if (esq instanceof Y.Map) saida.push({ capId, esq, esqDoc: h.doc, escondido: false });
    return saida;
  }

  /** O capítulo saiu da vista (pela marca de antes ou pelo ciclo)? */
  #capituloMorto(h: HistoriaNaMemoria, capId: string, esq: Y.Map<unknown>): boolean {
    return esq.get('apagado') === true || this.#apagadoNoCiclo(h, this.#docDoCapitulo(capId, esq));
  }

  /** A cena saiu da vista (pela marca de antes ou pelo ciclo)? */
  #cenaMorta(h: HistoriaNaMemoria, id: string, m: Y.Map<unknown>): boolean {
    return m.get('apagado') === true || this.#apagadoNoCiclo(h, docDaCena(id, m));
  }

  /** O item de uma cena nos documentos já abertos (a viva, se um capítulo apagado ainda tiver a de antes). */
  #cenaAqui(h: HistoriaNaMemoria, cenaId: string): { readonly contDoc: Documento; readonly m: Y.Map<unknown> } | null {
    const achados = this.#itensDeCena(h).filter((x) => x.cenaId === cenaId);
    return achados.find((x) => !this.#cenaMorta(h, cenaId, x.m)) ?? achados[0] ?? null;
  }

  /**
   * Os documentos que nunca são perguntados: os comentários (acompanham a cena), o lugar de um capítulo escondido e o
   * capítulo que ainda dá para restaurar e tem uma cena viva ou em dúvida (ele volta com ela, no `#acompanhar`).
   */
  #soAcompanha(h: HistoriaNaMemoria, doc: string): boolean {
    if (doc.startsWith('c.') || ehDocDoEscondido(doc)) return true;
    const capId = this.#capituloDoDoc(h, doc);
    if (capId === null || h.ciclo.estado(doc).estado !== 'lixeira' || !h.ciclo.pode('volta', doc)) return false;
    const perguntas = new Set(h.ciclo.perguntas().map((p) => p.doc));
    return this.#itensDeCena(h).some(({ contDoc, cenaId, m }) => {
      if (m.get('apagado') === true || (this.#ehV2(h) ? contDoc.id !== doc : m.get('capitulo') !== capId)) return false;
      const dc = docDaCena(cenaId, m);
      return perguntas.has(dc) || !h.ciclo.acabou(dc);
    });
  }

  /**
   * Um documento do espaço que nenhum item aponta mais: o de antes de uma troca, ou o que a base ainda acompanha. Só abre o
   * que um item cita, o que o ciclo conhece ou o que este aparelho já tem com as chaves daqui: um id de fora não abre nada.
   */
  async #abrirSolto(h: HistoriaNaMemoria, doc: string): Promise<Documento | null> {
    const aberto = this.#abertos.get(doc);
    if (aberto) return aberto.espaco === h.espaco.nome ? aberto.doc : null;
    if (ehDocDoEspaco(doc) || this.#fechado) return null;
    // os de antes de compartilhar têm a chave só do dono
    if (this.#ehV2(h) && UUID.test(doc) && h.dono !== this.pessoa) return null;
    const info = await this.#d.armazem.info(doc);
    // o capítulo do `formato: 1` é só um item da história: o documento dele nasce vazio, com o fim, quando ele é apagado
    const capitulo = !this.#ehV2(h) && this.#capituloDoDoc(h, doc) !== null;
    const citado =
      capitulo ||
      h.ciclo.documentosDoCiclo().includes(doc) || this.#itensDeCena(h).some(({ cenaId, m }) => antecessoresDe(cenaId, m).some((d) => d === doc || comentariosDe(d) === doc));
    if (!citado && !(info && (await this.#ehDaqui(h, doc, info.ciclo?.espaco)))) return null;
    const tipo = info?.tipo ?? (capitulo ? TIPO_CAPITULO : doc.startsWith('c.') ? TIPO_COMENTARIOS : TIPO_CENA);
    const papeis = doc.startsWith('c.') ? PAPEIS_QUE_COMENTAM : ehDocDoEscondido(doc) ? PAPEIS_DO_ESQUELETO : undefined;
    return this.#abrirDoc(doc, tipo, h.espaco.nome, this.#chaveiroDe(h, doc), doc, undefined, h.porteiro, papeis);
  }

  async #ehDaqui(h: HistoriaNaMemoria, doc: string, espaco: string | undefined): Promise<boolean> {
    if (espaco !== undefined) return espaco === h.espaco.nome;
    const ultimo = (await this.#d.armazem.registros(doc)).filter((r) => r.bytes.length > 0 && !ehDoCiclo(r.tipo)).at(-1);
    const e = ultimo && lerEnvelope(ultimo.bytes);
    const chave = e && this.#chaveiroDe(h, doc).daEpoca(e.epoca);
    return Boolean(e && chave && abrirConteudo(e, chave));
  }

  // --- os ganchos: onde entra o que este aparelho escreveu num documento que acabou. Rodam dentro da fila do ciclo desta
  // história e não esperam por nenhum método dele; o que falha (lança) é tentado de novo, e nada some.

  /**
   * Um documento foi trocado, e este aparelho tinha nele o que quem trocou não viu. Vai para a cena que o cita (ou que está
   * no sucessor). Sem achar a cena com a história em dia, o texto vira uma cena nova.
   */
  async #resgatar(h: HistoriaNaMemoria, copia: Documento, de: string, sucessor: string): Promise<void> {
    const deComentarios = de.startsWith('c.');
    const cita = (x: { readonly contDoc: Documento; readonly cenaId: string; readonly m: Y.Map<unknown> }): boolean =>
      this.#antecessores(h, x).some((d) => d === de || comentariosDe(d) === de);
    const aponta = (x: { readonly cenaId: string; readonly m: Y.Map<unknown> }): boolean => {
      const dc = docDaCena(x.cenaId, x.m);
      return dc === sucessor || comentariosDe(dc) === sucessor;
    };
    const itens = this.#itensDeCena(h);
    const item = itens.find(cita) ?? itens.find(aponta) ?? null;
    const insistir = (h.falhas.get(de) ?? 0) < TENTATIVAS_DO_RESGATE;
    const semResposta = async (docs: readonly string[]): Promise<boolean> => (await this.#emDia(h.espaco, docs, 'baixar')) !== 'sim';

    if (deComentarios) {
      if (!item) {
        if (insistir || (await semResposta(this.#docsDaHistoria(h)))) throw new ErroDoNucleo('sem-rede');
        return;
      }
      // a âncora de cada fio só faz sentido com a cena de antes ao lado: os originais, não a cópia
      const com = await this.#yDoAparelho(de);
      if (!com) return;
      const cenaDeles = [docDaCena(item.cenaId, item.m), ...this.#antecessores(h, item)].find((d) => comentariosDe(d) === de) ?? '';
      const cena = cenaDeles ? await this.#yDoAparelho(cenaDeles) : null;
      try {
        const r = await this.#levarFios(h, item.cenaId, com.y, de, cenaDeles, cena?.y ?? null);
        if (r === 'espera' || (r === 'nao' && insistir)) throw new ErroDoNucleo('sem-rede');
      } finally {
        com.fim();
        cena?.fim();
      }
      await this.descarregar();
      return;
    }

    const texto = bemFormado(textoDe(copia));
    if (item) {
      const r = await this.#levarDoAntigo(h, item.cenaId, de, copia.y, { falta: await this.#faltaDoRetrato(h, de), noGancho: true });
      if (r === 'espera' || (r === 'falta' && insistir)) throw new ErroDoNucleo('sem-rede');
      if (r === 'falta') await this.#cenaResgatada(h, {}, texto, null, de);
    } else {
      if (insistir || (await semResposta(this.#docsDaHistoria(h)))) throw new ErroDoNucleo('sem-rede');
      if (texto.trim() !== '') await this.#cenaResgatada(h, { titulo: this.#nomeDoAcabado(h, de) }, texto, null, de);
    }
    await this.descarregar();
  }

  /** Este aparelho não tem tudo o que o retrato do fim cita: o texto daqui está incompleto e não pode cobrir o da cena. */
  async #faltaDoRetrato(h: HistoriaNaMemoria, doc: string): Promise<boolean> {
    const meu = (await resumoDoArmazem(this.#d.armazem, [doc])).docs[doc];
    return Object.entries(h.ciclo.estado(doc).retrato).some(([ap, seq]) => seq > 0 && !intervalosDe(meu, ap).some(([a, b]) => a <= 1 && b >= seq));
  }

  #nomeDoAcabado(h: HistoriaNaMemoria, doc: string): string {
    return h.ciclo.acabados().find((x) => x.doc === doc)?.nome ?? '';
  }

  /** "Manter" quando a nuvem já apagou de vez: o conteúdo volta como um item novo, perto de onde estava. */
  async #manterComoNova(h: HistoriaNaMemoria, copia: Documento, de: string): Promise<void> {
    const capId = this.#capituloDoDoc(h, de);
    if (capId !== null || copia.y.getMap('ficha').size > 0) {
      await this.#manterCapitulo(h, copia, de);
      return;
    }
    const item = this.#itensDeCena(h).find((x) => docDaCena(x.cenaId, x.m) === de || this.#antecessores(h, x).includes(de));
    const campos: Dados = {};
    if (item) for (const c of camposDoItem('cenas')) if (item.m.get(c) !== undefined) campos[c] = item.m.get(c);
    const cap = item && typeof item.m.get('capitulo') === 'string' ? (item.m.get('capitulo') as string) : null;
    await this.#cenaResgatada(h, item ? campos : { titulo: this.#nomeDoAcabado(h, de) }, bemFormado(textoDe(copia)), cap, de);
    await this.descarregar();
  }

  async #manterCapitulo(h: HistoriaNaMemoria, copia: Documento, de: string): Promise<void> {
    const ficha = copia.y.getMap<unknown>('ficha');
    const titulo = typeof ficha.get('titulo') === 'string' ? (ficha.get('titulo') as string) : this.#nomeDoAcabado(h, de);
    const resumo = typeof ficha.get('resumo') === 'string' ? (ficha.get('resumo') as string) : '';
    // as cenas que só este capítulo tinha e que ninguém apagou
    const vivas: Array<{ campos: Dados; texto: string }> = [];
    for (const [cenaId, m] of copia.y.getMap<Y.Map<unknown>>('cenas').entries()) {
      if (!(m instanceof Y.Map) || this.#cenaMorta(h, cenaId, m)) continue;
      const campos: Dados = {};
      for (const c of camposDoItem('cenas')) if (m.get(c) !== undefined) campos[c] = m.get(c);
      vivas.push({ campos, texto: await this.#texto(h, cenaId, m) });
    }
    const fechado = escopoDoDoc(de)?.startsWith('cap:') === true && h.estado?.fechados.has(escopoDoDoc(de)!) === true;
    const papel = this.#papelEm(h, h.doc.id);
    if ((papel === 'dono' || papel === 'admin') && !fechado) {
      const novo = (await this.criarCapitulo(h.id, { titulo, resumo })).id;
      for (const v of vivas) await this.#cenaResgatada(h, v.campos, v.texto, novo, de);
    } else {
      await this.importar({ campos: { titulo }, soltas: [], capitulos: [{ campos: { titulo, resumo }, cenas: vivas.map((v) => ({ ...v.campos, texto: v.texto })) }], personagens: [], ideias: [] });
    }
    await this.descarregar();
  }

  /**
   * Onde uma cena resgatada fica: no capítulo dela, se ele vive e a pessoa escreve nele; senão nas soltas, a não ser que o
   * documento seja de um capítulo fechado, que mais gente leria ali; `undefined` = em nenhum lugar desta história.
   */
  async #lugarDoResgate(h: HistoriaNaMemoria, capId: string | null, de: string): Promise<string | null | undefined> {
    const no = capId === null ? undefined : this.#capitulosDaHistoria(h).find((x) => x.capId === capId);
    // o capítulo que o item diz é lido por quem não lia o documento de antes: o texto não vai para lá
    const abre = no !== undefined && this.#ehV2(h) && !UUID.test(de) && this.#alguemDeixaDeVer(h, this.#docDoCapitulo(no.capId, no.esq), de);
    if (no && !abre && !this.#capituloMorto(h, no.capId, no.esq)) {
      if (!this.#ehV2(h)) return h.doc.podeEscrever ? capId : undefined;
      const capDoc = await this.#abrirCapDoc(h, no.capId, this.#docDoCapitulo(no.capId, no.esq)).catch(() => null);
      if (capDoc?.podeEscrever) return capId;
    }
    if (!this.#ehV2(h)) return h.doc.podeEscrever ? null : undefined;
    const escopo = escopoDoDoc(de);
    if (escopo?.startsWith('cap:') && h.estado?.fechados.has(escopo)) return undefined;
    return (await this.#abrirPlanDoc(h).catch(() => null))?.podeEscrever ? null : undefined;
  }

  /** Uma cena nova com o texto que ficou; sem lugar na história (a pessoa já não escreve nela), numa história só da pessoa. */
  async #cenaResgatada(h: HistoriaNaMemoria, campos: Dados, texto: string, capId: string | null, de: string): Promise<string | null> {
    const onde = await this.#lugarDoResgate(h, capId, de);
    if (onde === undefined) {
      const titulo = typeof campos['titulo'] === 'string' ? campos['titulo'] : '';
      await this.importar({ campos: { titulo }, soltas: [{ ...campos, texto }], capitulos: [], personagens: [], ideias: [] });
      return null;
    }
    const id = uuidv7(this.#agora());
    const ordem = lugar(await this.#grupo(h, onde), {});
    const palavras = palavrasDoTexto(texto, this.#d.rico === true);
    await this.#gravarCenaNova(h, id, { ...padroes('cenas'), ...campos, historia: h.id, capitulo: onde, ordem, palavras, apagado: false } as Dados, texto, this.#carimbo());
    return id;
  }

  /**
   * A cópia da história para quem escreveu nela (o coautor, o administrador), quando o dono a apagou: uma história nova da
   * pessoa, com ids novos, sem os comentários e a conversa, e só com o que ela podia ver.
   */
  async #guardarCopiaDaHistoria(h: HistoriaNaMemoria, origem: { readonly documentos: readonly string[]; abrir(doc: string): Promise<Y.Doc | null> }): Promise<void> {
    const apagados = new Set(h.ciclo.acabados().filter((x) => x.motivo === 'apagado').map((x) => x.doc));
    const abertos: Y.Doc[] = [];
    const abrir = async (doc: string): Promise<Y.Doc | null> => {
      const y = await origem.abrir(doc);
      if (y) abertos.push(y);
      return y;
    };
    let id: string | null = null;
    try {
      const raiz = await abrir(h.doc.id);
      if (!raiz) throw new ErroDoNucleo('sem-permissao');
      const v2 = raiz.getMap('meta').get('formato') === 2;
      const planId = raiz.getMap('meta').get('planejamento');
      const plan = v2 ? (typeof planId === 'string' ? await abrir(planId) : null) : raiz;
      // antes da AP-5, apagar a história marcava também tudo o que havia nela, com o carimbo da ficha: isso a cópia leva; o que
      // já estava apagado antes dela tem outro carimbo, e fica de fora
      const fichaDe = raiz.getMap<unknown>('ficha');
      const comEla = fichaDe.get('apagado') === true ? versoesDoItem(fichaDe)['apagado'] : undefined;
      const foraDaCopia = (m: Y.Map<unknown>): boolean => m.get('apagado') === true && (comEla === undefined || versoesDoItem(m)['apagado'] !== comEla);
      const vivo = (m: unknown): m is Y.Map<unknown> => m instanceof Y.Map && !foraDaCopia(m);
      const camposDe = (colecao: Colecao, m: Y.Map<unknown>): Record<string, unknown> => {
        const saida: Record<string, unknown> = {};
        for (const c of camposDoItem(colecao)) if (c !== 'apagado' && m.get(c) !== undefined) saida[c] = m.get(c);
        return saida;
      };
      const ordemDe = (m: Y.Map<unknown>): string => (typeof m.get('ordem') === 'string' ? (m.get('ordem') as string) : '');
      const cenasDe = async (y: Y.Doc | null, quais: (m: Y.Map<unknown>) => boolean): Promise<Record<string, unknown>[]> => {
        const saida: Array<{ id: string; ordem: string; campos: Record<string, unknown> }> = [];
        for (const [cenaId, m] of y?.getMap<Y.Map<unknown>>('cenas').entries() ?? []) {
          if (!vivo(m) || !quais(m) || apagados.has(docDaCena(cenaId, m))) continue;
          const yc = await abrir(docDaCena(cenaId, m));
          saida.push({ id: cenaId, ordem: ordemDe(m), campos: { ...camposDe('cenas', m), texto: yc ? textoDe(yc) : '' } });
        }
        return saida.sort(porOrdem).map((x) => x.campos);
      };
      const capitulos: Array<{ id: string; ordem: string; campos: Record<string, unknown>; cenas: Record<string, unknown>[] }> = [];
      for (const { capId, esq } of this.#capitulosDaHistoria(h)) {
        const doc = this.#docDoCapitulo(capId, esq);
        if (foraDaCopia(esq) || apagados.has(doc)) continue;
        if (!v2) {
          capitulos.push({ id: capId, ordem: ordemDe(esq), campos: camposDe('capitulos', esq), cenas: await cenasDe(raiz, (m) => m.get('capitulo') === capId) });
          continue;
        }
        const y = await abrir(doc);
        if (!y || foraDaCopia(y.getMap<unknown>('ficha'))) continue;
        capitulos.push({ id: capId, ordem: ordemDe(esq), campos: camposDe('capitulos', y.getMap('ficha')), cenas: await cenasDe(y, () => true) });
      }
      const comCapitulo = new Set(capitulos.map((c) => c.id));
      const listaDe = (colecao: 'personagens' | 'ideias'): Record<string, unknown>[] => [...(plan?.getMap<Y.Map<unknown>>(colecao).values() ?? [])].filter(vivo).map((m) => camposDe(colecao, m));
      const e = this.#entrada(h.id);
      id = await this.importar({
        campos: camposDe('historias', raiz.getMap('ficha').size > 0 || !e ? raiz.getMap('ficha') : e.m),
        soltas: await cenasDe(plan, (m) => v2 || typeof m.get('capitulo') !== 'string' || !comCapitulo.has(m.get('capitulo') as string)),
        capitulos: capitulos.sort(porOrdem).map(({ campos, cenas }) => ({ campos, cenas })),
        personagens: listaDe('personagens'),
        ideias: listaDe('ideias'),
      });
      await this.descarregar();
    } catch (erro) {
      // a pergunta continua aberta e a cópia recomeça do zero: a metade que ficou não pode virar uma segunda história
      if (id !== null) this.estante.mudar(() => void this.#resumos.delete(id!));
      throw erro;
    } finally {
      for (const y of abertos) y.destroy();
    }
  }

  // --- as trocas: o documento de uma cena que virou outro

  /** O documento novo e o item já estão gravados: o de antes acaba, e o que chegou nele nesse meio-tempo vai atrás. */
  async #encerrarTrocado(h: HistoriaNaMemoria, cenaId: string, de: string, nome: string): Promise<void> {
    const x = this.#cenaAqui(h, cenaId);
    if (!x) return;
    const para = docDaCena(cenaId, x.m);
    if (para === de) return;
    // se outro aparelho já o tinha encerrado, quem resgata o que ficou é a base
    const fimDaqui = await h.ciclo.trocar(de, para, nome).then(
      () => true,
      (e: unknown) => (aceitarFim(e), false),
    );
    const velho = await this.#yDoAparelho(de);
    try {
      if (velho) await this.#levarDoAntigo(h, cenaId, de, velho.y, { falta: false, fimDaqui });
      const com = comentariosDe(de);
      const comPara = comentariosDe(para);
      const yCom = com && comPara ? await this.#yDoAparelho(com) : null;
      if (com && comPara && yCom) {
        try {
          if (h.ciclo.pode('fim', com)) await h.ciclo.trocar(com, comPara, nome).catch(aceitarFim);
          await this.#levarFios(h, cenaId, yCom.y, com, de, velho?.y ?? null);
        } finally {
          yCom.fim();
        }
        if (!this.#presas.has(com)) {
          h.comentariosDocs.delete(com);
          await this.#fecharDoc(com);
        }
      }
    } finally {
      velho?.fim();
    }
    if (!this.#presas.has(de)) await this.#fecharDoc(de);
  }

  /** O documento sai de vez, sem lixeira (o rascunho de uma conversão desistida, a cena que foi para um capítulo fechado). */
  async #descartar(h: HistoriaNaMemoria, docs: readonly string[]): Promise<void> {
    const comEnvelope: string[] = [];
    for (const doc of docs) {
      if ((await this.#d.armazem.registros(doc).catch(() => [])).length > 0 && h.ciclo.pode('fim', doc)) comEnvelope.push(doc);
      else await this.#tirarDoAparelho(h, doc);
    }
    if (comEnvelope.length === 0) return;
    try {
      await h.ciclo.apagar(comEnvelope.map((doc) => ({ doc, nome: '', junto: true })));
      await h.ciclo.apagarDeVez(comEnvelope);
    } catch {
      for (const doc of comEnvelope) await this.#tirarDoAparelho(h, doc);
      return;
    }
    for (const doc of comEnvelope) {
      h.comentariosDocs.delete(doc);
      await this.#fecharDoc(doc);
    }
  }

  /**
   * Leva para a cena o texto que ficou num documento de antes (`comoLevar`, em `trocas.ts`): entra na cena se ninguém mexeu
   * nela desde a troca; senão, vira uma cópia ao lado. `falta`: este aparelho não tem tudo o que já houve no de antes, e o
   * texto dele não pode tomar o lugar do da cena. `espera` = sem resposta da nuvem; `falta` = a cena nova ainda não chegou,
   * ou a pessoa não escreve nela. `fimDaqui`: foi esta chamada que encerrou o de antes; o fim já conta como visto o que chegou no
   * meio da troca, a base não o resgata, e só este caminho o leva.
   */
  async #levarDoAntigo(h: HistoriaNaMemoria, cenaId: string, de: string, y: Y.Doc, o: { readonly falta: boolean; readonly noGancho?: boolean; readonly fimDaqui?: boolean }): Promise<'feito' | 'espera' | 'falta'> {
    const a = this.#cenaAqui(h, cenaId);
    if (!a) return 'falta';
    const texto = bemFormado(textoDe(y));
    const marca = marcaDoTexto(texto);
    // o que a troca já tinha lido: nem precisa abrir a cena
    if (comoLevar(cenaId, a.m, de, marca, '') === 'nada') return 'feito';
    const docId = docDaCena(cenaId, a.m);
    const doc = await this.#docDaCena(h, cenaId, a.m);
    const emDia = o.noGancho ? (await this.#emDia(h.espaco, [docId], 'baixar')) === 'sim' : await this.#emDiaParaConverter(h, [docId]);
    if (!emDia) return 'espera';
    const b = this.#cenaAqui(h, cenaId);
    if (!b || docDaCena(cenaId, b.m) !== docId) return 'falta';
    const vazia = doc.y.getText('texto').length === 0 && !cenaRica(doc);
    // a cena rica cujo documento ainda não subiu; a que nasceu vazia do `#levarMapasX8` espera justamente por este texto
    const esperaTexto = vazia && trocasDe(cenaId, b.m).some((t) => t.doc === docId && t.tNovo === marcaDoTexto(''));
    if (!esperaTexto && (await this.#aindaNaoChegou(cenaId, b.m, doc))) return 'espera';
    // o fim do de antes chegou de outro aparelho enquanto se esperava: a base já resgata o que só este aparelho escreveu, e sabe o que falta aqui.
    // Levar também por este caminho poria o texto velho no lugar do da cena
    if (!o.noGancho && !o.fimDaqui && h.ciclo.acabou(de) && !h.ciclo.perguntas().some((p) => p.doc === de)) return 'feito';
    if (itemRico(b.m) && !cenaRica(doc) && !esperaTexto) return 'falta';
    const atual = textoDe(doc);
    if (atual === textoNormalizado(texto, cenaRica(doc))) return 'feito';
    const como = comoLevar(cenaId, b.m, de, marca, marcaDoTexto(atual));
    if (como === 'nada') return 'feito';
    // o de antes era de um capítulo que alguém que lê a cena de agora não vê: o texto não vai para lá
    const abriu = this.#alguemDeixaDeVer(h, docId, de);
    if (como === 'entra' && !o.falta && !abriu && !this.#cenaMorta(h, cenaId, b.m) && doc.podeEscrever && b.contDoc.podeEscrever) {
      if (cenaRica(y) && cenaRica(doc)) doc.mudar(() => gravarRico(doc.y, lerRico(y)));
      else if (cenaRica(y) && vazia) levarTexto(y, doc);
      else mudarTexto(doc, texto);
      doc.semVersaoDoQueMudou();
      const palavras = palavrasDe(doc);
      const ficou = textoDe(doc);
      const rica = cenaRica(doc);
      this.#mudar(b.contDoc, h, () => {
        const v = this.#carimbo(b.m);
        gravarNoItem(b.m, { palavras }, v);
        b.m.set('_t', marcaDoTexto(ficou));
        if (rica && !itemRico(b.m)) b.m.set(FORMATO_DO_ITEM, FORMATO_RICO);
        porVersoes(b.m, { texto: v });
      });
      return 'feito';
    }
    if (texto.trim() === '') return 'feito';
    const capId = abriu ? (this.#capitulosDaHistoria(h).find((x) => escopoDoDoc(this.#docDoCapitulo(x.capId, x.esq)) === escopoDoDoc(de))?.capId ?? null) : undefined;
    return (await this.#copiaDeTexto(h, cenaId, b.m, texto, { de: UUID.test(de) ? docId : de, ...(capId !== undefined ? { capId } : {}), forcar: o.noGancho === true })) ? 'feito' : 'falta';
  }

  /** Deixa os itens de uma história de acordo com o ciclo (uma vez de cada vez; pediram no meio, roda de novo no fim). */
  #arrumar(h: HistoriaNaMemoria): Promise<void> {
    if (this.#fechado || this.#montando !== null) return Promise.resolve();
    if (h.arrumando) {
      h.arrumarDeNovo = true;
      return h.arrumando;
    }
    const p = (async () => {
      do {
        h.arrumarDeNovo = false;
        await this.#arrumarUmaVez(h).catch(() => undefined);
      } while (h.arrumarDeNovo && !this.#fechado && this.#historias.get(h.id) === h);
    })().finally(() => (h.arrumando = null));
    h.arrumando = p;
    return p;
  }

  async #arrumarUmaVez(h: HistoriaNaMemoria): Promise<void> {
    // só uma aba decide: duas fariam duas cópias
    const lider = (this.#ligacoes.get(h.espaco.nome) ?? this.#indice)?.lider;
    if ((lider && !lider.ehLider) || h.fora) return;
    await this.#acabarMarcada(h);
    const espaco = h.ciclo.estadoDoEspaco().estado;
    if (espaco !== 'vivo') {
      if (espaco === 'definitivo') await this.#fazerToco(h);
      return;
    }
    if (this.#ehV2(h)) await this.#levarMapasX8(h).catch(() => undefined);
    this.#juntarRepetidas(h);
    await this.#acompanhar(h);
    await this.#acabarTrocas(h);
    for (const { cenaId, m } of this.#itensDeCena(h)) {
      const aberto = itemRico(m) ? this.#abertos.get(docDaCena(cenaId, m)) : undefined;
      if (aberto && escritoEmVoltaDoAviso(aberto.doc.y) !== null) await this.#guardarOQueOAppAntigoEscreveu(h, cenaId, aberto.doc).catch(() => undefined);
    }
    this.#tirarDefinitivos(h);
    await this.#acolherSemItem(h);
  }

  /**
   * MIGRAÇÃO: a história apagada antes da AP-5 (a marca na ficha) acaba pela base. Se tudo nela estava apagado, sai de vez,
   * sem passar pela lixeira. Se um aparelho escreveu nela depois (há cena viva), fica as 48 h, e ainda dá para restaurar.
   */
  async #acabarMarcada(h: HistoriaNaMemoria): Promise<void> {
    const marcada = () => this.#ficha(h).get('apagado') === true;
    if (h.dono !== this.pessoa || !marcada() || h.ciclo.estadoDoEspaco().estado !== 'vivo' || !h.ciclo.pode('fim', h.ciclo.doc)) return;
    if (!(await this.#visitarHistoria(h.id, ['baixar'], this.#d.esperaDaConversao ?? 3000).catch(() => false)) || !marcada()) return;
    const ficha = this.#ficha(h);
    const quem = this.#soMinha(h) ? this.pessoa : this.#quemGravou(h, h.doc, ficha, 'apagado');
    if (quem !== this.pessoa) {
      // só o dono apaga a história: a marca que outra pessoa pôs na ficha não vale, e sai (sem saber de quem é, fica como está)
      if (quem !== null && h.doc.podeEscrever) this.#mudar(h.doc, h, () => gravarNoItem(ficha, { apagado: false }, this.#carimbo(ficha)));
      return;
    }
    const algumaViva = this.#itensDeCena(h).some(({ m }) => m.get('apagado') !== true);
    const titulo = this.#ficha(h).get('titulo');
    await this.#soltarIdeias(h);
    await h.ciclo.apagarEspaco(typeof titulo === 'string' ? titulo : '');
    if (!algumaViva) await h.ciclo.apagarDeVez([h.ciclo.doc]);
    // o fim nasceu com a visita que o descobriu já no fim: sobe na próxima, sem esperar o passeio
    this.#agendarVisita(h.id);
  }

  /**
   * O fim da história é definitivo e não há nada a perguntar aqui: da entrada dela na estante só fica o que outro aparelho da
   * pessoa precisa para achar o espaço (o toco), sem o título nem a sinopse. Não conta, não aparece e não é mais visitada.
   */
  async #fazerToco(h: HistoriaNaMemoria): Promise<void> {
    const e = this.#entrada(h.id);
    if (!e || e.m.get('saiu') === true || h.ciclo.perguntas().length > 0 || !this.estante.podeEscrever) return;
    // o limpar da base vem depois do aviso da nuvem: só quando ele acabou
    await h.ciclo.atualizar().catch(() => undefined);
    if (this.#fechado || h.ciclo.estadoDoEspaco().estado !== 'definitivo') return;
    this.estante.mudar(() => {
      for (const k of [...e.m.keys()]) if (k !== 'doc' && k !== 'espaco' && k !== 'dono') e.m.delete(k);
      e.m.set('apagado', true);
      e.m.set('saiu', true);
    });
  }

  /**
   * Dois aparelhos levaram a mesma cena para capítulos diferentes ao mesmo tempo, e ela está nos dois. Fica onde a mudança é a
   * mais nova; a outra entrada sai, e o documento dela passa a ser um de antes, que o `#acabarTrocas` encerra. Uma entrada só
   * tira a outra se quem a pôs escreve onde a outra está; se nenhuma pode, ficam as duas.
   */
  #juntarRepetidas(h: HistoriaNaMemoria): void {
    if (!this.#ehV2(h)) return;
    const porCena = new Map<string, Array<{ contDoc: Documento; m: Y.Map<unknown> }>>();
    for (const { contDoc, cenaId, m } of this.#itensDeCena(h)) if (!this.#cenaMorta(h, cenaId, m)) porCena.set(cenaId, [...(porCena.get(cenaId) ?? []), { contDoc, m }]);
    for (const [cenaId, lista] of porCena) {
      if (lista.length < 2 || !lista.every((x) => x.contDoc.podeEscrever)) continue;
      const v = (x: { contDoc: Documento; m: Y.Map<unknown> }) => `${versoesDoItem(x.m)['capitulo'] ?? ''}|${x.contDoc.id}`;
      const pode = (a: (typeof lista)[number], b: (typeof lista)[number]) =>
        this.#escreveEm(h, this.#quemGravou(h, a.contDoc, a.contDoc.y.getMap<unknown>('cenas'), cenaId), b.contDoc.id);
      const fica = [...lista].sort((a, b) => (v(a) < v(b) ? 1 : -1)).find((a) => lista.every((b) => a === b || pode(a, b)));
      if (!fica) continue;
      for (const x of lista) {
        if (x === fica) continue;
        const vale = this.#citacaoPassa(h, x.contDoc, cenaId, x.m);
        const doc = docDaCena(cenaId, x.m);
        this.#mudar(
          fica.contDoc,
          h,
          () => {
            levarTrocas(cenaId, x.m, fica.m, vale);
            // sem nenhuma troca que o cite, o texto da que sai ficaria sem dono: vira uma cópia ao lado
            if (doc !== docDaCena(cenaId, fica.m) && !antecessoresDe(cenaId, fica.m).includes(doc)) gravarTroca(fica.m, { doc, de: null, t: null, tNovo: null, em: this.#agora() });
          },
          false,
        );
        this.#mudar(x.contDoc, h, () => x.contDoc.y.getMap<Y.Map<unknown>>('cenas').delete(cenaId), false);
      }
    }
  }

  /** O que anda junto: o capítulo com a cena viva, os comentários com a cena, a cena convertida com a de antes. */
  async #acompanhar(h: HistoriaNaMemoria): Promise<void> {
    const c = h.ciclo;
    const conhecidos = new Set(c.documentosDoCiclo());
    const voltar = async (docs: ReadonlyArray<string | null>): Promise<void> => {
      const lista = docs.filter((d): d is string => d !== null && c.estado(d).estado === 'lixeira' && c.estado(d).motivo === 'apagado' && c.pode('volta', d));
      if (lista.length > 0) await c.restaurar(lista).catch(() => undefined);
    };
    for (const { contDoc, cenaId, m } of this.#itensDeCena(h)) {
      if (this.#fechado) return;
      if (m.get('apagado') === true) continue;
      const doc = docDaCena(cenaId, m);
      const com = comentariosDe(doc);
      const troca = trocasDe(cenaId, m).find((t) => t.doc === doc);
      const veio = troca && !troca.fechou ? troca.de : null;
      if (c.acabou(doc)) {
        // a pessoa restaurou a cena num aparelho que ainda não sabia que ela tinha mudado de documento
        if (veio && conhecidos.has(veio) && !c.acabou(veio)) await voltar([doc, com]);
        continue;
      }
      if (veio && !conhecidos.has(doc) && c.acabou(veio) && (await this.#apagaramAntes(h, veio))) {
        const y = await this.#yDoAparelho(doc);
        const marca = y ? marcaDoTexto(textoDe(y.y)) : null;
        y?.fim();
        if (marca !== null && intocadaDesde(cenaId, m, doc, marca) && c.pode('fim', doc)) {
          await this.#apagarDocs(h, [{ doc, nome: textoDoCampo(m.get('titulo')) }]).catch(() => undefined);
          continue;
        }
      }
      if (com) await voltar([com]);
      const docCap = this.#ehV2(h) ? (contDoc === h.planDoc ? null : contDoc.id) : typeof m.get('capitulo') === 'string' ? (m.get('capitulo') as string) : null;
      if (!docCap || !this.#apagadoNoCiclo(h, docCap)) continue;
      // os fins de um capítulo chegam um a um: a cena que ainda parece viva pode só não ter recebido o dela. A que voltou da
      // lixeira depois do fim do capítulo não espera: alguém a quis de volta
      const quando = Math.max(0, ...finsValendo(await lerCiclo(this.#d.armazem, docCap, null)).map((f) => f.recebido));
      const voltou = conhecidos.has(doc) && (await lerCiclo(this.#d.armazem, doc, null)).voltas.some((v) => v.recebido >= quando);
      if (!voltou && this.#agora() - quando < MINUTO) {
        h.maisTarde ??= setTimeout(() => {
          h.maisTarde = null;
          if (this.#historias.get(h.id) === h) void this.#arrumar(h);
        }, MINUTO);
        continue;
      }
      const tag = this.#ehV2(h) ? tagDoCapitulo(docCap) : null;
      await voltar([docCap, tag !== null && h.escondidos.has(tag) ? docDoEscondido(tag) : null]);
    }
  }

  /** Alguém APAGOU este documento (e não só o trocou por outro)? */
  async #apagaramAntes(h: HistoriaNaMemoria, doc: string): Promise<boolean> {
    return finsValendo(await lerCiclo(this.#d.armazem, doc, this.#chaveiroDe(h, doc))).some((f) => f.motivo === 'apagado');
  }

  /**
   * Os documentos de antes que nenhum fim encerrou: as trocas feitas antes da AP-5 e as que pararam no meio. O que este
   * aparelho escreveu neles sem saber vai para a cena, e só então o de antes acaba. Também a troca feita por dois aparelhos ao
   * mesmo tempo, que deixa dois sucessores e, para quem escreveu no de antes, uma pergunta que o app sabe responder.
   */
  async #acabarTrocas(h: HistoriaNaMemoria): Promise<void> {
    const noAparelho = new Set((await this.#d.armazem.documentos().catch(() => [])).map((i) => i.id));
    const perguntas = h.ciclo.perguntas();
    const pendentes: Array<{ cenaId: string; de: string }> = [];
    for (const { contDoc, cenaId, m } of this.#itensDeCena(h)) {
      if (this.#cenaMorta(h, cenaId, m)) continue;
      for (const de of this.#antecessores(h, { contDoc, cenaId, m })) {
        if (this.#presas.has(de) || this.#semPendencia.has(de) || (this.#ehV2(h) && UUID.test(de) && h.dono !== this.pessoa)) continue;
        const com = comentariosDe(de);
        const falta = (d: string) => (!h.ciclo.acabou(d) && noAparelho.has(d)) || perguntas.some((p) => p.doc === d);
        if (falta(de) || (com !== null && falta(com))) pendentes.push({ cenaId, de });
      }
    }
    if (pendentes.length === 0) return;
    const docs = pendentes.flatMap(({ de }) => [de, comentariosDe(de)]).filter((d): d is string => d !== null);
    if (!(await this.#emDiaParaConverter(h, docs))) return;
    for (const { cenaId, de } of pendentes) {
      if (this.#fechado) return;
      await this.#acabarTroca(h, cenaId, de).catch(() => undefined);
    }
  }

  async #acabarTroca(h: HistoriaNaMemoria, cenaId: string, de: string): Promise<void> {
    const a = this.#cenaAqui(h, cenaId);
    if (!a || docDaCena(cenaId, a.m) === de || this.#presas.has(de) || !this.#antecessores(h, { ...a, cenaId }).includes(de)) return;
    const com = comentariosDe(de);
    const pergunta = h.ciclo.perguntas().find((p) => p.doc === de);
    // apagaram mesmo a cena de antes (e não porque ela foi para um lugar mais fechado): aí quem responde é a pessoa
    const fechou = this.#trocas(h, { ...a, cenaId }).some((t) => t.de === de && t.fechou === true);
    if (pergunta && !fechou && (await this.#apagaramAntes(h, de))) return;
    const velho = await this.#yDoAparelho(de);
    try {
      if (velho) {
        const lido = comoLevar(cenaId, a.m, de, marcaDoTexto(bemFormado(textoDe(velho.y))), '') === 'nada';
        if (!lido && !pergunta && !(await this.#souQuemLeva(h, { ...a, cenaId }, de))) return;
        const falta = pergunta ? await this.#faltaDoRetrato(h, de) : false;
        if ((await this.#levarDoAntigo(h, cenaId, de, velho.y, { falta })) !== 'feito') return;
      }
      const yCom = com ? await this.#yDoAparelho(com) : null;
      if (com && yCom) {
        try {
          if ((await this.#levarFios(h, cenaId, yCom.y, com, de, velho?.y ?? null)) !== 'feito') return;
        } finally {
          yCom.fim();
        }
      }
    } finally {
      velho?.fim();
    }
    const b = this.#cenaAqui(h, cenaId);
    if (!b) return;
    const para = docDaCena(cenaId, b.m);
    const comPara = comentariosDe(para);
    // a limpeza de 30 dias de antes da AP-5 já o tirou da nuvem, que não aceitaria mais nada dele
    if (limposDe(b.m).has(de)) {
      await this.#tirarDoAparelho(h, de);
      if (com) await this.#tirarDoAparelho(h, com);
      this.#semPendencia.add(de);
      return;
    }
    if (pergunta) await h.ciclo.responder(pergunta, 'apagar');
    const encerrar = async (doc: string, sucessor: string | null): Promise<void> => {
      if (h.ciclo.acabou(doc) || sucessor === null || !(await this.#d.armazem.info(doc))) return;
      // quem só comenta não encerra os comentários: outro aparelho o faz, e aqui não há mais o que levar
      if (h.ciclo.pode('fim', doc)) await h.ciclo.trocar(doc, sucessor, '').catch(aceitarFim);
      else this.#semPendencia.add(de);
    };
    await encerrar(de, para);
    if (com) await encerrar(com, comPara);
    if (!this.#presas.has(de)) await this.#fecharDoc(de);
  }

  /**
   * O texto que ficou no documento de antes entra na cena por um aparelho só: o que escreveu nele sem saber da troca (tinha o
   * documento antes dela). Se em um dia ele não o levou, qualquer um leva.
   */
  async #souQuemLeva(h: HistoriaNaMemoria, x: { readonly contDoc: Documento; readonly cenaId: string; readonly m: Y.Map<unknown> }, de: string): Promise<boolean> {
    const rs = (await this.#d.armazem.registros(de)).filter((r) => r.tipo === 'atualizacao' || r.tipo === 'base');
    if (rs.length === 0) return true;
    const quando = h.doc.y.getMap<unknown>('meta').get('compartilhadaEm');
    const em = this.#trocas(h, x).find((t) => t.de === de || t.doc === de)?.em || (typeof quando === 'number' ? quando : Number.POSITIVE_INFINITY);
    const info = await this.#d.armazem.info(de);
    if (info && info.criado <= em && rs.some((r) => r.aparelho === this.eu)) return true;
    return this.#agora() - Math.max(...rs.map((r) => r.recebido)) > DIA;
  }

  /** O que acabou de vez e não tem pergunta aqui sai dos mapas (com o título e as notas), por quem escreve neles. */
  #tirarDefinitivos(h: HistoriaNaMemoria): void {
    const c = h.ciclo;
    const perguntas = new Set(c.perguntas().map((p) => p.doc));
    const deVez = (doc: string) => this.#apagadoNoCiclo(h, doc) && c.estado(doc).estado === 'definitivo' && !perguntas.has(doc);
    const saem = new Map<Documento, Array<() => void>>();
    const tirar = (doc: Documento, f: () => void) => {
      if (doc.podeEscrever) saem.set(doc, [...(saem.get(doc) ?? []), f]);
    };
    for (const { contDoc, cenaId, m } of this.#itensDeCena(h)) {
      if (deVez(docDaCena(cenaId, m))) tirar(contDoc, () => contDoc.y.getMap('cenas').delete(cenaId));
    }
    for (const { capId, esq, esqDoc, escondido } of this.#capitulosDaHistoria(h)) {
      if (!escondido && deVez(this.#docDoCapitulo(capId, esq))) tirar(esqDoc, () => esqDoc.y.getMap('capitulos').delete(capId));
    }
    for (const [doc, fs] of saem) this.#mudar(doc, h, () => fs.forEach((f) => f()), false);
  }

  /**
   * A pessoa restaurou, neste aparelho, um documento que nenhum item aponta mais (a história foi compartilhada com a cena na
   * lixeira, ou ela tinha ido para um capítulo fechado): ele volta como uma cena nova, ou um capítulo com o mesmo nome.
   */
  async #acolherSemItem(h: HistoriaNaMemoria): Promise<void> {
    const candidatos = async (): Promise<Array<{ doc: string; nome: string }>> => {
      const citados = new Set<string>([h.doc.id, ...this.#capitulosDaHistoria(h).map((x) => this.#docDoCapitulo(x.capId, x.esq))]);
      const plan = this.#docDoPlanejamento(h);
      if (plan) citados.add(plan);
      for (const { cenaId, m } of this.#itensDeCena(h)) for (const d of [docDaCena(cenaId, m), ...antecessoresDe(cenaId, m)]) citados.add(d);
      const saida: Array<{ doc: string; nome: string }> = [];
      for (const doc of h.ciclo.documentosDoCiclo()) {
        if (!ehDocDeCena(doc) || citados.has(doc) || h.ciclo.acabou(doc) || !h.ciclo.pode('fim', doc)) continue;
        const d = await lerCiclo(this.#d.armazem, doc, this.#chaveiroDe(h, doc));
        if (d.voltas.some((v) => v.aparelho === this.eu)) saida.push({ doc, nome: d.fins.at(-1)?.nome ?? '' });
      }
      return saida;
    };
    if ((await candidatos()).length === 0) return;
    // com um capítulo por chegar, o item pode estar nele
    if (!(await this.#visitarHistoria(h.id, ['baixar'], this.#d.esperaDaConversao ?? 3000).catch(() => false))) return;
    for (const { doc, nome } of await candidatos()) {
      if (this.#fechado) return;
      if ((await this.#d.armazem.info(doc))?.tipo === TIPO_CAPITULO) {
        const cap = (await this.criarCapitulo(h.id, { titulo: nome })).id;
        const no = this.#capitulosDaHistoria(h).find((x) => x.capId === cap);
        await this.descarregar();
        if (no) await h.ciclo.trocar(doc, this.#docDoCapitulo(cap, no.esq), '').catch(aceitarFim);
        continue;
      }
      const y = await this.#yDoAparelho(doc);
      const texto = y ? bemFormado(textoDe(y.y)) : '';
      y?.fim();
      const id = await this.#cenaResgatada(h, { titulo: nome }, texto, null, doc);
      const x = id === null ? null : this.#cenaAqui(h, id);
      if (id === null || !x) {
        await this.descarregar();
        await this.#descartar(h, [doc]);
        continue;
      }
      const novo = docDaCena(id, x.m);
      const marca = marcaDoTexto(textoDe(await this.#docDaCena(h, id, x.m)));
      this.#mudar(x.contDoc, h, () => gravarTroca(x.m, { doc: novo, de: doc, t: marcaDoTexto(texto), tNovo: marca, em: this.#agora() }), false);
      await this.descarregar();
      await this.#encerrarTrocado(h, id, doc, '');
    }
  }

  /** Tudo o que foi apagado de uma vez com este documento (o capítulo e as cenas dele). */
  #doMesmoLote(h: HistoriaNaMemoria, doc: string): string[] {
    const todos = h.ciclo.acabados().filter((x) => x.motivo === 'apagado');
    const lote = todos.find((x) => x.doc === doc)?.lote;
    return [doc, ...todos.filter((x) => x.doc !== doc && lote !== undefined && x.lote === lote).map((x) => x.doc)];
  }

  /** Restaura documentos, com os comentários de cada cena. O capítulo de uma cena que volta sozinha volta no `#acompanhar`. */
  async #restaurarDocs(h: HistoriaNaMemoria, docs: readonly string[]): Promise<void> {
    const todos = new Set(docs);
    for (const d of docs) {
      const com = comentariosDe(d);
      if (com) todos.add(com);
    }
    const c = h.ciclo;
    await c.restaurar([...todos].filter((d) => docs[0] === d || (c.acabou(d) && c.estado(d).motivo === 'apagado' && c.pode('volta', d))));
    this.#mudouOCiclo(h);
    this.#tocarResumo(h.id);
    this.#agendarVisita(h.id);
    await this.#arrumar(h);
  }

  /**
   * A lixeira de uma história: o que qualquer pessoa apagou nela e ainda dá para restaurar, cada exclusão uma vez (o capítulo
   * com as cenas dele), da mais nova para a mais antiga. Só o que quem pergunta pode restaurar.
   */
  async lixeiraDaHistoria(historiaId: string): Promise<ItemDaLixeira[]> {
    this.#pronto();
    const h = await this.#historia(historiaId);
    if (h.fora || h.ciclo.estadoDoEspaco().estado !== 'vivo') return [];
    const capitulos = new Map(this.#capitulosDaHistoria(h).map((x) => [this.#docDoCapitulo(x.capId, x.esq), x.capId]));
    const cenas = new Map(this.#itensDeCena(h).map((x) => [docDaCena(x.cenaId, x.m), x.cenaId]));
    const lotes = new Map<string, ItemDaLixeira & { readonly docs: string[] }>();
    for (const x of h.ciclo.acabados()) {
      if (x.estado !== 'lixeira' || x.motivo !== 'apagado' || x.doc.startsWith('c.') || ehDocDoEscondido(x.doc) || !h.ciclo.pode('volta', x.doc)) continue;
      const capId = capitulos.get(x.doc);
      const cenaId = cenas.get(x.doc);
      // sem item e sem nome: o que a base descartou (a cena que foi para um capítulo mais fechado), e não o que alguém apagou
      if (capId === undefined && cenaId === undefined && x.nome === '') continue;
      const chave = `${x.pessoa ?? ''}:${x.lote}`;
      const ja = lotes.get(chave);
      const novo = { lote: x.lote, tipo: capId !== undefined ? ('capitulo' as const) : ('cena' as const), nome: x.nome, quando: x.quando, ...this.#quemFez(h, x.pessoa) };
      if (!ja) lotes.set(chave, { ...novo, docs: [x.doc] });
      else if (capId !== undefined && ja.tipo !== 'capitulo') lotes.set(chave, { ...novo, docs: [x.doc, ...ja.docs] });
      else ja.docs.push(x.doc);
    }
    return [...lotes.values()].sort((a, b) => b.quando - a.quando);
  }

  /** Restaura uma exclusão inteira da lixeira da história (o `docs` de um `ItemDaLixeira`). */
  async restaurarDaLixeira(historiaId: string, docs: readonly string[]): Promise<void> {
    this.#pronto();
    if (docs.length === 0) return;
    await this.#restaurarDocs(await this.#historia(historiaId), docs);
  }

  /** Quem apagou, como a pessoa daqui pode ver (DEC-P097: entre comentadores e leitores, sem o nome). */
  #quemFez(h: HistoriaNaMemoria, pessoa: string | null): { readonly pessoa: string; readonly nomeDePessoa: string } {
    if (pessoa === null) return { pessoa: '', nomeDePessoa: '' };
    return { pessoa, nomeDePessoa: pessoa === this.pessoa || escondeONome(h.estado, this.pessoa, pessoa) ? '' : (h.lista?.nomes[pessoa] ?? '') };
  }

  // --- o que as telas comuns pedem (`Ciclo.tsx`)

  /** O ciclo de uma história, para o aviso de apagar. */
  async cicloDaHistoria(historiaId: string): Promise<CicloDoEspaco> {
    this.#pronto();
    return (await this.#historia(historiaId)).ciclo;
  }

  /** Os ciclos das histórias abertas na memória. As que têm perguntas ou estão na lixeira, o `abrirPendentes` abre. */
  ciclosAbertos(): CicloDoEspaco[] {
    return [...this.#historias.values()].map((h) => h.ciclo);
  }

  /** Os mesmos, com a história de cada um, para as telas dizerem de onde é a cena. */
  historiasComCiclo(): Array<{ readonly id: string; readonly titulo: string; readonly ciclo: CicloDoEspaco }> {
    return [...this.#historias.values()].map((h) => {
      const titulo = this.#ficha(h).get('titulo');
      return { id: h.id, titulo: typeof titulo === 'string' ? titulo : '', ciclo: h.ciclo };
    });
  }

  /** Os nomes de quem está nas histórias abertas (endereço → nome), para as perguntas do ciclo dizerem quem apagou. */
  nomesDasPessoas(): Record<string, string> {
    const nomes: Record<string, string> = {};
    for (const h of this.#historias.values()) {
      const doDono = h.lista?.nomes[h.dono] ?? this.#entrada(h.id)?.donoNome;
      if (doDono) nomes[h.dono] = doDono;
      for (const [pessoa, nome] of Object.entries(h.lista?.nomes ?? {})) {
        if (nome && !escondeONome(h.estado, this.pessoa, pessoa)) nomes[pessoa] = nome;
      }
    }
    return nomes;
  }

  /** Abre as histórias com uma pergunta deste aparelho e as da lixeira da pessoa, para as telas da estante. */
  async abrirPendentes(): Promise<void> {
    if (this.#fechado || this.#vista === null) return;
    const espacos = new Set([
      ...this.indiceDoCiclo.perguntas().filter((p) => p.app === 'writer' && p.aparelho === this.eu).map((p) => p.espaco),
      ...this.indiceDoCiclo.lixeira().filter((x) => x.app === 'writer').map((x) => x.espaco),
    ]);
    for (const e of this.#entradas()) if (espacos.has(e.espaco.nome) && e.m.get('saiu') !== true) await this.#historia(e.id).catch(() => null);
  }

  /** Apaga cenas ou capítulos pelo ciclo, com os comentários de cada um junto. */
  async #apagarDocs(h: HistoriaNaMemoria, itens: ReadonlyArray<{ readonly doc: string; readonly nome: string; readonly junto?: boolean }>): Promise<void> {
    const todos: Array<{ doc: string; nome: string; junto?: boolean }> = [];
    for (const x of itens) {
      todos.push({ ...x });
      const com = this.#capituloDoDoc(h, x.doc) === null && !x.junto ? comentariosDe(x.doc) : null;
      if (com && h.ciclo.pode('fim', com) && (h.comentariosDocs.has(com) || (await this.#d.armazem.info(com)))) todos.push({ doc: com, nome: '', junto: true });
    }
    await this.descarregar();
    await h.ciclo.apagar(todos);
    this.#mudouOCiclo(h);
    this.#tocarResumo(h.id);
    this.#agendarVisita(h.id);
  }

  /**
   * RA-2/S2: mover de `de` para `para` tira a cena de alguém? Um membro de hoje que vê um e não o outro, ou quem entrar
   * com `*` (o destino é um capítulo fechado).
   */
  #alguemDeixaDeVer(h: HistoriaNaMemoria, de: string, para: string): boolean {
    const s = h.estado;
    if (!s) return false;
    const perde = (papel: Papel, escopos: readonly string[] | null) => podeVerDoc(de, papel, escopos, s.fechados) && !podeVerDoc(para, papel, escopos, s.fechados);
    if (perde('editor', ['*'])) return true;
    for (const [p, mb] of s.membros) if (p !== h.dono && perde(mb.papel, mb.escopos)) return true;
    for (const c of s.convites.values()) if (!c.cancelado && c.usado === null && perde(c.papel, c.escopos)) return true;
    return false;
  }

  /** Resumo rápido de compartilhamento por história (só lê o índice da estante e listas guardadas, sem abrir histórias). */
  resumoCompartilhamento(): Record<string, ResumoCompartilhamento> {
    this.#pronto();
    const saida: Record<string, ResumoCompartilhamento> = {};
    for (const e of this.#vivas()) {
      const h = this.#historias.get(e.id);
      const souDono = e.dono === this.pessoa;
      if (souDono) {
        let compartilhada = Boolean(h?.estado || e.m.get('compartilhada') === true);
        let membros = h?.estado ? 1 + h.estado.membros.size : typeof e.m.get('membros') === 'number' ? (e.m.get('membros') as number) : 1;
        if (!compartilhada) {
          const guardada = lerListaDaPonte(this.#lerGuardadoLista(e.espaco.nome));
          if (guardada && guardada.registro.length > 0) {
            const lido = lerRegistro(e.espaco.nome, guardada.registro);
            if (lido.ok && lido.estado) {
              compartilhada = true;
              membros = 1 + lido.estado.membros.size;
            }
          }
        }
        saida[e.id] = { dono: e.dono, donoNome: '', souDono: true, papel: 'dono', compartilhada, membros, fora: false };
      } else {
        const fora = Boolean(h?.fora || e.m.get('fora') === true);
        const cru = fora ? null : (h?.estado?.membros.get(this.pessoa)?.papel ?? e.papel ?? null);
        const papel = cru && papelMostrado(cru);
        const donoNome = (h?.lista?.nomes[e.dono] ?? e.donoNome ?? '').slice(0, 60);
        const s = h?.estado;
        const membros = s
          ? 1 + [...s.membros.keys()].filter((p) => !escondeONome(s, this.pessoa, p)).length
          : typeof e.m.get('membros') === 'number'
            ? (e.m.get('membros') as number)
            : 1;
        saida[e.id] = { dono: e.dono, donoNome, souDono: false, papel, compartilhada: true, membros, fora };
      }
    }
    return saida;
  }

  /** Os capítulos visíveis da história com `tag` e estado `fechado` (para a tela Compartilhar). */
  async capitulosComEscopo(historiaId: string): Promise<CapituloComEscopo[]> {
    this.#pronto();
    const caps = await this.capitulos(historiaId);
    const h = await this.#historia(historiaId);
    const v2 = this.#ehV2(h);
    const nos = new Map(this.#esqueleto(h).map((x) => [x.capId, x]));
    return caps.map((c) => {
      const no = nos.get(c.id);
      const tag = v2 ? tagDoCapitulo(no?.esq.get('doc')) : null;
      if (!no || tag === null) return { id: c.id, titulo: c.titulo, tag: null, fechado: false, escondido: false, comLinha: false };
      const fechado = h.estado ? h.estado.fechados.has(`cap:${tag}`) : no.esq.get('fechado') === true;
      return { id: c.id, titulo: c.titulo, tag, fechado, escondido: fechado && no.escondido, comLinha: fechado && !no.escondido && no.esq.get('linha') === true };
    });
  }

  /**
   * B7: os capítulos fechados que o dono quis deixar à vista para quem não tem acesso (a linha "Capítulo fechado"): só o id e
   * o lugar, nunca o título. Os escondidos e os fechados sem a linha não aparecem aqui.
   */
  async capitulosFechadosComLinha(historiaId: string): Promise<CapituloFechadoComLinha[]> {
    this.#pronto();
    const h = await this.#historia(historiaId);
    if (!this.#ehV2(h) || h.fora) return [];
    return this.#esqueleto(h)
      .filter(({ capId, esq, escondido }) => {
        const doc = esq.get('doc');
        return !escondido && esq.get('linha') === true && !this.#capituloMorto(h, capId, esq) && typeof doc === 'string' && ehDocDeCapitulo(doc) && !this.#podeVer(h, doc);
      })
      .map(({ capId, esq }) => ({ id: capId, ordem: typeof esq.get('ordem') === 'string' ? (esq.get('ordem') as string) : '' }))
      .sort(porOrdem);
  }

  /** Identidade verificada (pessoa + nome da lista assinada) de um aparelho numa história aberta (R2e B4). */
  identidadeDoAparelho(historiaId: string, aparelho: string): { readonly pessoa: string; readonly nome: string } | null {
    const h = this.#historias.get(historiaId);
    if (!h) return null;
    const ap = h.porteiro.aparelho(aparelho);
    if (!ap.ok) return null;
    return { pessoa: ap.pessoa, nome: this.#nomeDe(h, ap.pessoa) };
  }

  /** O nome de uma pessoa pela lista; vazio se quem lê é comentador ou leitor e ela também é (DEC-P097). */
  #nomeDe(h: HistoriaNaMemoria, pessoa: string): string {
    return escondeONome(h.estado, this.pessoa, pessoa) ? '' : (h.lista?.nomes[pessoa] ?? '');
  }

  /** O fio como esta pessoa pode vê-lo: os outros comentadores sem o nome (DEC-P097). */
  #fioParaMim(h: HistoriaNaMemoria, f: FioDeComentario): FioDeComentario {
    return marcarComentadores(f, (p) => p !== '' && escondeONome(h.estado, this.pessoa, p));
  }

  /**
   * Quem está na história. O dono e o administrador (B7) veem tudo; os outros, só o nome e o papel de cada um, sem os escopos
   * alheios, os convites e os capítulos fechados; e o comentador e o leitor não veem os outros comentadores e leitores
   * (DEC-P097).
   */
  async membros(historiaId: string): Promise<MembrosDaHistoria> {
    this.#pronto();
    const e = this.#entrada(historiaId);
    if (!e) throw new ErroEscrita('nao-existe');
    const h = await this.#historia(historiaId);
    const s = h.estado;
    const nomes = h.lista?.nomes ?? {};
    const agora = this.#agora();
    const cuido = this.#cuidoDe(h);
    const membros: MembroDaHistoria[] = [{ endereco: h.dono, nome: nomes[h.dono] ?? e.donoNome ?? '', papel: 'dono', escopos: ['*'] }];
    for (const x of s ? [...s.membros.values()].sort((a, b) => a.n - b.n) : []) {
      if (escondeONome(s, this.pessoa, x.endereco)) continue;
      const vejo = cuido || x.endereco === this.pessoa;
      membros.push({
        endereco: x.endereco,
        nome: nomes[x.endereco] ?? '',
        papel: papelMostrado(x.papel),
        escopos: vejo ? x.escopos : null,
        ...(vejo && x.papel === 'editor' ? { eraEditor: true as const } : {}),
      });
    }
    const convites =
      s && cuido
        ? [...s.convites.values()].filter((c) => !c.usado && !c.cancelado && c.ate >= agora).map((c) => ({ n: c.n, papel: papelMostrado(c.papel), escopos: c.escopos, ate: c.ate }))
        : [];
    const souDono = h.dono === this.pessoa;
    const meuMembro = s?.membros.get(this.pessoa);
    const cru = souDono ? 'dono' : h.fora ? null : (meuMembro?.papel ?? e.papel ?? null);
    const escopos = souDono ? (['*'] as const) : (meuMembro?.escopos ?? null);
    // o capítulo escondido não conta: esta pessoa nem sabe que ele existe (B7)
    const temFechadoAVista = () =>
      this.#ehV2(h) && this.#esqueleto(h).some(({ capId, esq }) => !this.#capituloMorto(h, capId, esq) && typeof esq.get('doc') === 'string' && !this.#podeVer(h, esq.get('doc') as string));
    const acessoParcial = !souDono && (h.fora || (cru !== 'admin' && (!escopos || !escopos.includes('*') || temFechadoAVista())));
    return {
      id: h.id,
      dono: h.dono,
      donoNome: nomes[h.dono] ?? e.donoNome ?? '',
      souDono,
      cuido,
      papel: cru && papelMostrado(cru),
      ...(meuMembro?.papel === 'editor' ? { eraEditor: true as const } : {}),
      escopos,
      acessoParcial,
      compartilhada: !!s,
      fora: h.fora,
      membros,
      convites,
      fechados: s && cuido ? [...s.fechados] : [],
    };
  }

  /**
   * Cria um convite `v: 2` para a história (na primeira vez, prepara a história em `formato: 2` e grava a entrada `dono`).
   * Devolve o fragmento do link (`2~<espaco>~...`). O administrador (B7) também convida, com as chaves que recebeu; convidar
   * outro administrador é só do dono. `todosOsCapitulos`: o comentador e o leitor veem também os capítulos que vierem (`caps`).
   */
  async convidar(
    historiaId: string,
    o: {
      readonly papel: PapelDeConvite;
      readonly dias: (typeof DIAS_DO_CONVITE)[number];
      readonly escopos?: readonly string[];
      readonly capituloIds?: readonly string[];
      readonly incluirPlan?: boolean;
      readonly todosOsCapitulos?: boolean;
    },
  ): Promise<string> {
    this.#pronto();
    const h = await this.#historia(historiaId);
    this.#exigirCuidado(h);
    this.#exigirDonoSe(h, o.papel === 'admin');
    if (!h.estado || !this.#ehV2(h)) await this.compartilhar(historiaId);
    const s = h.estado;
    if (!s) throw new ErroDoNucleo('recusado');
    const tagsDe = new Map<string, string>();
    for (const { capId, esq } of this.#esqueleto(h)) {
      const tag = tagDoCapitulo(esq.get('doc'));
      if (tag !== null && esq.get('apagado') !== true) tagsDe.set(capId, tag);
    }
    let escopos: string[];
    if (o.papel === 'admin') {
      escopos = ['*'];
    } else if (o.escopos) {
      escopos = normalizarEscopos(o.escopos);
    } else if (o.capituloIds) {
      const escolhidas = o.capituloIds.flatMap((id) => (tagsDe.has(id) ? [`cap:${tagsDe.get(id)!}`] : []));
      escopos = normalizarEscopos(['capa', ...(o.incluirPlan ? ['plan'] : []), ...(o.todosOsCapitulos ? ['caps'] : []), ...escolhidas]);
    } else {
      const abertas = [...tagsDe.values()].filter((tag) => !s.fechados.has(`cap:${tag}`));
      escopos = normalizarEscopos([...escoposPadrao(o.papel, abertas, o.todosOsCapitulos), ...(o.incluirPlan ? ['plan'] : [])]);
    }
    const comArvore = o.papel === 'admin' || escopos.includes('caps');
    if (comArvore) await this.#garantirArvore2(h);
    const papel = o.papel;
    const chaves = chavesParaEscopos(h.estado!, this.#d.geracoes(), escopos, { eu: this.pessoa, papel });
    if (chaves.length === 0 || chaves.length > 64) throw new ErroDoNucleo(chaves.length > 64 ? 'muitas-chaves' : 'sem-geracao');

    const { segredo, codigo } = novoSegredoDeConvite();
    const ate = this.#agora() + o.dias * DIA;
    this.#conferirEscrita(await this.#escreverLista(h, 'convite', () => ({ papel, escopos, codigo, ate }), comArvore));
    const c = [...(h.estado?.convites.values() ?? [])].find((x) => x.codigo === codigo);
    if (!c) throw new ErroDoNucleo('recusado');
    return escreverLinkV2({ espaco: h.espaco.nome, n: c.n, segredo, doc: h.doc.id, chaves });
  }

  async cancelarConvite(historiaId: string, n: number): Promise<void> {
    this.#pronto();
    const h = await this.#historia(historiaId);
    this.#exigirCuidado(h);
    this.#exigirDonoSe(h, h.estado?.convites.get(n)?.papel === 'admin');
    const r = await this.#escreverLista(h, 'cancela', () => {
      const c = h.estado?.convites.get(n);
      return c && !c.usado && !c.cancelado ? { alvo: n } : null;
    });
    this.#conferirEscrita(r);
  }

  /**
   * Muda o papel de um membro. Fazer um administrador (B7, só o dono) dá a ele a história toda, também os capítulos fechados;
   * rebaixá-lo troca as chaves dos fechados, que ele guardava.
   */
  async mudarPapel(historiaId: string, pessoa: string, papel: PapelDeConvite): Promise<void> {
    this.#pronto();
    const h = await this.#historia(historiaId);
    this.#exigirCuidado(h);
    const antes = h.estado?.membros.get(pessoa)?.papel;
    this.#exigirDonoSe(h, papel === 'admin' || antes === 'admin');
    if (papel === 'admin' && antes !== undefined) await this.#garantirArvore2(h);
    const r = await this.#escreverLista(
      h,
      'papel',
      () => {
        const s = h.estado;
        const m = s?.membros.get(pessoa);
        if (!s || !m || !m.escopos || m.papel === papel) return null;
        const escopos = papel === 'admin' ? ['*'] : m.escopos;
        const chaves = papel === 'admin' ? entregasParaEscopos(s, this.#declaracoes(h), this.#d.geracoes(), pessoa, escopos, { eu: this.pessoa, papel }) : [];
        return { pessoa: publicasParaJson(m.publicas), papel, escopos, chaves };
      },
      papel === 'admin',
    );
    this.#conferirEscrita(r);
    if (antes === 'admin') this.#conferirEscrita(await this.#trocarChaves(h));
  }

  /**
   * Altera os escopos (capítulos e planejamento) de um membro: entrega chaves novas ao ampliar, rotaciona ao reduzir. O
   * administrador (B7) vê tudo: para restringi-lo, o dono muda o papel dele antes.
   */
  async mudarEscopos(historiaId: string, pessoa: string, escoposNovos: readonly string[]): Promise<void> {
    this.#pronto();
    const h = await this.#historia(historiaId);
    this.#exigirCuidado(h);
    const escopos = normalizarEscopos(escoposNovos);
    const antes = h.estado?.membros.get(pessoa);
    if (!antes || !antes.escopos) throw new ErroDoNucleo('nao-compartilhada');
    if (antes.papel === 'admin') throw new ErroDoNucleo(h.dono === this.pessoa ? 'recusado' : 'so-dono');
    if (this.#epocaNova(h) === null) throw new ErroDoNucleo('sem-geracao');
    const comArvore = escopos.includes('caps');
    if (comArvore) await this.#garantirArvore2(h);

    const r = await this.#escreverLista(
      h,
      'papel',
      () => {
        const s = h.estado;
        const m = s?.membros.get(pessoa);
        if (!s || !m || m.papel === 'admin') return null;
        // o `editor` antigo só fica como está; mudar os escopos dele numa lista com o campo novo o faz coautor (B7)
        const papel = m.papel === 'editor' && (comArvore || s.comArvore) ? 'escritor' : m.papel;
        return { pessoa: publicasParaJson(m.publicas), papel, escopos, chaves: entregasParaEscopos(s, this.#declaracoes(h), this.#d.geracoes(), pessoa, escopos, { eu: this.pessoa, papel }) };
      },
      comArvore,
    );
    this.#conferirEscrita(r);

    // Ao reduzir, troca as chaves que a pessoa não pode mais ter (RA-1/M1). Se falhar, a lista guarda a pendência
    // (`rotacoesPendentes`) e o `#completar` tenta de novo na próxima abertura.
    this.#conferirEscrita(await this.#trocarChaves(h));
  }

  /**
   * Fecha ou abre um capítulo (a chave só dele e bases novas). Ao fechar, `aosOutros` diz o que fica para quem não tem
   * acesso (B7): `'nada'` tira o capítulo do esqueleto (o lugar vai para o `k.<tag>.i`, que só quem tem acesso abre) e
   * `'linha'` deixa uma linha "Capítulo fechado" no lugar. Sem dizer, fica como estava: no esqueleto, sem linha. Num
   * capítulo que já está fechado, só muda essa escolha. Aberto de novo, ele volta ao esqueleto.
   */
  async fecharCapitulo(historiaId: string, capituloId: string, fechado: boolean, o: { readonly aosOutros?: 'nada' | 'linha' } = {}): Promise<void> {
    this.#pronto();
    const h = await this.#historia(historiaId);
    this.#exigirCuidado(h);
    if (!h.estado || !this.#ehV2(h)) await this.compartilhar(historiaId);
    const no = this.#esqueleto(h).find((x) => x.capId === capituloId);
    const tag = tagDoCapitulo(no?.esq.get('doc'));
    if (!no || tag === null) throw new ErroEscrita('nao-existe');
    await this.#marcarFechado(h, tag, fechado);
    let falhou: unknown = null;
    if (no.escondido && (!fechado || o.aosOutros === 'linha')) {
      await this.#mostrarCapitulo(h, no, tag, fechado);
    } else if (!no.escondido) {
      this.#mudar(h.doc, h, () => {
        no.esq.set('fechado', fechado);
        if (!fechado) no.esq.delete('linha');
        else if (o.aosOutros === 'linha') no.esq.set('linha', true);
      }, false);
      // sem conseguir esconder (a internet caiu), ele segue fechado, com as bases na chave nova, e o erro vai à tela
      if (fechado && o.aosOutros === 'nada') await this.#esconderCapitulo(h, capituloId, tag).catch((e: unknown) => (falhou = e));
    }
    this.#refazerHistoria(h);
    await this.#fazerBasesDaHistoria(h, capituloId);
    // o esqueleto sem (ou de novo com) a entrada: a base nova não leva o que saiu dele (só o id do capítulo, com a marca de
    // apagado). Limite: os envelopes desta época continuam no servidor, e neles quem entrar depois ainda acha, com ferramenta, a
    // tag de um capítulo que já esteve aberto (a lista de membros também a tem) e a ordem dele, se foi criado ou movido depois de
    // compartilhar; nunca título nem texto, que não passam por aqui
    if (no.escondido !== (this.#esqueleto(h).find((x) => x.capId === capituloId)?.escondido ?? false) && h.doc.podeFazerBase) await h.doc.fazerBase().catch(() => undefined);
    if (falhou !== null) throw falhou;
  }

  /** A entrada `escopo` que fecha ou abre um capítulo, com a chave nova só dele; se ele já está assim, nada. */
  async #marcarFechado(h: HistoriaNaMemoria, tag: string, fechado: boolean): Promise<void> {
    const escopo = `cap:${tag}`;
    const ger = this.#d.geracoes();
    if (this.#epocaNova(h) === null) throw new ErroDoNucleo('sem-geracao');
    const r = await this.#escreverLista(h, 'escopo', () => {
      const s = h.estado;
      if (!s || s.fechados.has(escopo) === fechado) return null;
      const nova = this.#epocaNova(h);
      if (nova === null) throw new ErroDoNucleo('sem-geracao');
      return { escopo, fechado, epoca: nova, chaves: entregasParaCapitulo(s, this.#declaracoes(h), ger, escopo, fechado, nova, { eu: this.pessoa, arvore: this.#arvoreNova(h) }) };
    });
    this.#conferirEscrita(r);
    if (fechado) await this.#marcar(h);
  }

  /** Grava o lugar de um capítulo no `k.<tag>.i` dele. */
  async #gravarLugar(h: HistoriaNaMemoria, tag: string, l: { readonly capId: string; readonly doc: string; readonly ordem: unknown; readonly apagado: boolean }): Promise<void> {
    const doc = await this.#abrirEscondido(h, tag);
    if (!doc?.podeEscrever) throw new ErroDoNucleo('sem-permissao');
    const m = doc.y.getMap<unknown>('lugar');
    this.#mudar(doc, h, () => {
      m.set('id', l.capId);
      m.set('historia', h.doc.id);
      m.set('doc', l.doc);
      gravarNoItem(m, { ordem: l.ordem, apagado: l.apagado } as Dados, this.#carimbo(m));
    }, false);
    await doc.descarregar();
    this.#refazerHistoria(h);
  }

  /**
   * Tira um capítulo fechado do esqueleto (B7). O lugar sobe ANTES de a entrada sair: se a internet cair no meio, o capítulo
   * segue no esqueleto, fechado, e tentar de novo termina; nunca fica um capítulo que ninguém acha.
   */
  async #esconderCapitulo(h: HistoriaNaMemoria, capId: string, tag: string): Promise<void> {
    const caps = h.doc.y.getMap<Y.Map<unknown>>('capitulos');
    const esq = caps.get(capId);
    if (!(esq instanceof Y.Map)) return;
    await this.#gravarLugar(h, tag, { capId, doc: esq.get('doc') as string, ordem: esq.get('ordem'), apagado: esq.get('apagado') === true });
    // a pessoa espera com a janela aberta: 20 s bastam para um documento pequeno, e tentar de novo termina o que faltou
    const espera = Math.min(this.#d.esperaDaNuvem ?? MINUTO, 20_000);
    if ((this.#comRede || this.#d.nuvem) && !(await this.#visitarHistoria(h.id, ['subir'], espera, undefined, [docDoEscondido(tag)]).catch(() => false))) {
      throw new ErroDoNucleo('sem-rede');
    }
    this.#mudar(h.doc, h, () => caps.delete(capId), false);
  }

  /**
   * Devolve ao esqueleto um capítulo escondido; o lugar dele no `k.<tag>.i` fica marcado como apagado. Reaberto, o `k.<tag>.i`
   * ganha uma base na chave nova: quem passa a ver o capítulo não abre o que está na antiga, e ficaria esperando por ela.
   */
  async #mostrarCapitulo(h: HistoriaNaMemoria, no: NoEsqueleto, tag: string, fechado: boolean): Promise<void> {
    const v = this.#carimbo(no.esq);
    this.#mudar(h.doc, h, () => {
      const esq = novoItem(h.doc.y.getMap<Y.Map<unknown>>('capitulos'), no.capId);
      esq.set('tag', tag);
      esq.set('doc', no.esq.get('doc'));
      esq.set('fechado', fechado);
      if (fechado) esq.set('linha', true);
      gravarNoItem(esq, { ordem: no.esq.get('ordem'), apagado: no.esq.get('apagado') === true } as Dados, v);
    }, false);
    this.#mudar(no.esqDoc, h, () => void gravarNoItem(no.esq, { apagado: true }, v), false);
    if (!fechado && no.esqDoc.podeFazerBase) await no.esqDoc.fazerBase().catch(() => undefined);
  }

  /**
   * Remove um membro da história (`sai` `v: 2` com nova época global entregue só a quem fica + novas bases). Tirar um
   * administrador é só do dono (B7).
   */
  async tirar(historiaId: string, pessoa: string): Promise<void> {
    this.#pronto();
    const h = await this.#historia(historiaId);
    this.#exigirCuidado(h);
    this.#exigirDonoSe(h, h.estado?.membros.get(pessoa)?.papel === 'admin');
    if (h.estado && this.#epocaNova(h) === null) throw new ErroDoNucleo('sem-geracao');
    const ger = this.#d.geracoes();
    const r = await this.#escreverLista(h, 'sai', () => {
      const s = h.estado;
      const alvo = s?.membros.get(pessoa);
      if (!s || !alvo) return null;
      const nova = this.#epocaNova(h);
      if (nova === null) throw new ErroDoNucleo('sem-geracao');
      return {
        pessoa: publicasParaJson(alvo.publicas),
        epoca: nova,
        chaves: entregasParaEpocaGlobal(s, this.#declaracoes(h), ger, nova, { eu: this.pessoa, arvore: this.#arvoreNova(h), excluir: pessoa }),
      };
    });
    this.#conferirEscrita(r);
    await this.#marcar(h);
    await this.#fazerBasesDaHistoria(h);
  }

  async #verificarConvite(texto: string) {
    this.#pronto();
    const p = this.#d.membros;
    if (!p || !this.#d.publicas || !this.#d.certificado) throw new ErroDoNucleo('sem-rede');
    const frag = extrairFragmentoConvite(texto);
    const l = lerLinkV2(frag);
    if (!l) throw new ErroDoNucleo('link');
    const segredo = paraBase64url(l.segredo);
    const r = await p.convite(l.espaco, l.n, segredo).catch(() => null);
    if (!r) throw new ErroDoNucleo('convite');
    const d = lerEntrada(r.dono);
    const c = lerEntrada(r.convite);
    if (!d.ok || !c.ok || d.e.v !== 2 || c.e.v !== 2) throw new ErroDoNucleo('convite');
    const de = d.e;
    const ce = c.e;
    const confere =
      de.acao === 'dono' &&
      de.espaco === l.espaco &&
      nomeDoEspacoDe(d.autor, de.sal as string) === l.espaco &&
      ce.acao === 'convite' &&
      ce.espaco === l.espaco &&
      ce.n === l.n &&
      // B7: um administrador também convida, menos outro administrador. Aqui só se vê a entrada; se quem a assinou cuida mesmo
      // da história, a ponte e a lista inteira conferem ao aceitar (`cabeNoRegistro`)
      (c.autor === d.autor || (ce.arvore !== undefined && ce.papel !== 'admin')) &&
      ce.codigo === codigoDoSegredo(l.segredo) &&
      Array.isArray(ce.escopos);
    if (!confere) throw new ErroDoNucleo('convite');
    if (d.autor === this.pessoa) throw new ErroDoNucleo('proprio');

    const ja = this.#entrada(l.doc);
    if (ja && (ja.dono !== d.autor || ja.espaco.nome !== l.espaco)) throw new ErroDoNucleo('convite');
    return { p, l, segredo, r, d, de, ce, ja, deAdministrador: c.autor !== d.autor };
  }

  /** Confere um convite e devolve quem convidou, o papel e os escopos (sem aceitar ainda: para a tela de confirmação). */
  async verConvite(texto: string): Promise<PreviaDoConvite> {
    const { l, r, d, ce, ja, deAdministrador } = await this.#verificarConvite(texto);
    return {
      doc: l.doc,
      espaco: l.espaco,
      dono: d.autor,
      donoNome: r.nome.slice(0, 60),
      papel: papelMostrado(ce.papel as Papel),
      escopos: ce.escopos!,
      jaMembro: r.membro !== null || Boolean(ja),
      ...(deAdministrador ? { deAdministrador: true as const } : {}),
    };
  }

  /** Aceita um convite `v: 2` (link completo ou fragmento `#2~...`), grava na estante e devolve o id da história. */
  async aceitarConvite(texto: string): Promise<string> {
    const checked = await this.#verificarConvite(texto);
    const { p, l, segredo, d, de, ce, ja } = checked;
    let r = checked.r;
    // B7: quem entra não vê a lista, então não sabe se ela já tem o campo `arvore`. Tem, se o convite o tem; se o convite é
    // de antes e a lista ganhou o campo depois, a ponte diz `regra`, e a entrada vai do outro jeito uma vez.
    let comArvore = ce.arvore !== undefined;
    let trocou = false;

    for (let i = 0; r.membro === null; i++) {
      const ger = this.#d.geracoes();
      const g = geracaoMaisNova(ger);
      const publica = g > 0 ? publicaDaGeracao(ger.get(g) as Uint8Array) : null;
      if (!publica) throw new ErroDoNucleo('sem-geracao');
      const ultimo = r.ultimo;
      if (!ultimo || !Number.isSafeInteger(ultimo.n) || typeof ultimo.id !== 'string') throw new ErroDoNucleo('convite');
      const e = (comArvore ? montarEntradaComArvore : montarEntradaV2)(
        { identidade: this.#d.identidade, certificado: this.#d.certificado },
        l.espaco,
        ultimo,
        'aceita',
        {
          pessoa: this.#d.publicas!,
          papel: ce.papel as Papel,
          escopos: ce.escopos!,
          alvo: l.n,
          segredo,
          chaves: l.chaves.map((k) => entregarEscopoParaMim(k, this.pessoa, g, publica)),
        },
        this.#agora(),
      );
      const w = await p.escrever(l.espaco, e).catch(() => ({ ok: false as const, erro: 'rede' }));
      if (w.ok) break;
      if (w.erro === 'regra' && !trocou && !comArvore) {
        trocou = true;
        comArvore = true;
        i--;
        continue;
      }
      if (w.erro !== 'ordem' || i >= 2) throw new ErroDoNucleo(w.erro === 'rede' ? 'sem-rede' : 'recusado');
      const proximo = await p.convite(l.espaco, l.n, segredo).catch(() => null);
      if (!proximo) throw new ErroDoNucleo('convite');
      r = proximo;
    }

    if (!ja) {
      const agora = this.#agora();
      this.estante.mudar(() => {
        const m = new Y.Map<unknown>();
        m.set('doc', l.doc);
        m.set('espaco', { nome: l.espaco, sal: de.sal as string });
        m.set('mudou', agora);
        m.set('dono', d.autor);
        m.set('donoNome', (r as ConviteDaPonte).nome.slice(0, 60));
        m.set('papel', ce.papel);
        m.set('_v', new Y.Map<unknown>());
        this.#resumos.set(l.doc, m);
      });
      await this.estante.descarregar().catch(() => undefined);
    }
    return l.doc;
  }

  /**
   * Sai de uma história compartilhada de outra pessoa (`sair` `v: 2` assinado pelo próprio membro + limpeza local).
   * RA-2/M2: quem ainda é membro só sai com a nuvem respondendo. Antes, o que esta pessoa escreveu sobe (depois do `sair`
   * a ponte não aceitaria mais); depois, o `sair` na lista; só então os documentos saem do aparelho. Sem internet, ou se
   * algo não subiu, `sem-rede` e nada muda (nem a lista, nem o aparelho): a pessoa tenta de novo quando a internet voltar.
   * Recusar, em vez de guardar o `sair` para depois: a pessoa continuaria membro (recebendo as chaves novas) sem saber, e
   * apagar antes de subir é justamente o que perde texto. Quem já está `fora` (tirada pelo dono) sai sem rede: nada dela
   * subiria mais.
   */
  async sairDaHistoria(historiaId: string): Promise<void> {
    this.#pronto();
    const e = this.#entrada(historiaId);
    if (!e) throw new ErroEscrita('nao-existe');
    if (e.dono === this.pessoa) throw new ErroDoNucleo('so-membro');
    const h = await this.#historia(historiaId);
    const comLista = !!(this.#d.membros && this.#d.publicas && this.#d.certificado);
    if (comLista && !h.fora) await this.#carregarLista(h).catch(() => undefined);
    const membro = !h.fora && (!h.estado || h.estado.membros.has(this.pessoa));
    if (membro) {
      // sem a lista (não carregou), o `sair` não teria como ser escrito: o `#escreverLista` daria `ok` sem gravar nada
      if (!comLista || !this.#d.nuvem || !h.estado) throw new ErroDoNucleo('sem-rede');
      // a nuvem nem responde: recusa logo, sem esperar o prazo da subida
      if (!(await this.#d.nuvem(h.espaco).catch(() => null))) throw new ErroDoNucleo('sem-rede');
      const papel = h.estado.membros.get(this.pessoa)?.papel ?? e.m.get('papel');
      if (papel !== 'leitor') {
        const subiu = await this.#visitarHistoria(h.id, ['subir']).catch(() => false);
        if (!subiu) throw new ErroDoNucleo('sem-rede');
      }
      const r = await this.#escreverLista(h, 'sair', () => {
        if (!h.estado?.membros.has(this.pessoa)) return null;
        return { pessoa: this.#d.publicas! };
      });
      if (r === 'rede') throw new ErroDoNucleo('sem-rede');
      if (r !== 'ok') throw new ErroDoNucleo('recusado');
    }

    await this.#tirarHistoriaDaqui(h);
  }

  /** Os documentos de uma história e a entrada dela na estante saem deste aparelho. Nada é apagado na nuvem. */
  async #tirarHistoriaDaqui(h: HistoriaNaMemoria): Promise<void> {
    const docsParaApagar = new Set<string>([h.doc.id, docDeConversa(h.doc.id)]);
    const planId = this.#docDoPlanejamento(h);
    if (planId) docsParaApagar.add(planId);
    for (const d of this.#docsDaHistoria(h)) docsParaApagar.add(d);
    for (const d of h.comentariosDocs.keys()) docsParaApagar.add(d);
    for (const d of h.capDocs.values()) docsParaApagar.add(d.id);
    for (const d of h.escondidos.values()) docsParaApagar.add(d.id);
    for (const d of h.ciclo.documentosDoCiclo()) docsParaApagar.add(d);

    if (this.#ligada === h.id) this.#ligada = null;
    await this.#desligar(this.#ligacoes.get(h.espaco.nome) ?? null);
    await this.#soltarHistoria(h.id);

    this.estante.mudar(() => {
      this.#resumos.delete(h.id);
      this.#migradasDe(this.#tentativa)?.delete(h.id);
    });
    await this.estante.descarregar().catch(() => undefined);
    this.#d.guardado?.gravar(LISTA + h.espaco.nome, null);
    this.#d.guardado?.gravar(PERDIDAS + h.espaco.nome, null);
    for (const docId of docsParaApagar) {
      await this.#fecharDoc(docId);
      await this.#d.armazem.apagarDocumento(docId).catch(() => undefined);
    }
  }

  // ---------- comentários e sugestões ancorados (`Y.RelativePosition`) ----------

  async #abrirDocComentarios(h: HistoriaNaMemoria, cenaId: string, docCena: string): Promise<Documento> {
    const docCom = docDeComentarios(docCena);
    const ja = h.comentariosDocs.get(docCom);
    if (ja) return ja;
    const papel = this.#papelEm(h, docCom);
    if (papel === null || !PAPEIS_QUE_COMENTAM.has(papel)) throw new ErroDoNucleo('sem-permissao');
    const doc = await this.#abrirDoc(
      docCom,
      TIPO_COMENTARIOS,
      h.espaco.nome,
      this.#chaveiroDe(h, docCom),
      null,
      (d) => {
        d.y.getMap<Y.Map<unknown>>('fios').observeDeep((_ev, tr) => {
          this.#avisar({ origem: tr.local ? 'local' : 'servidor', ids: [cenaId] });
        });
      },
      h.porteiro,
      PAPEIS_QUE_COMENTAM,
    );
    h.comentariosDocs.set(docCom, doc);
    this.#refazerHistoria(h);
    return doc;
  }

  async abrirComentarios(cenaId: string): Promise<Documento> {
    const a = await this.#um('cenas', cenaId, true);
    const h = a.h!;
    if (!this.#ehV2(h)) throw new ErroDoNucleo('nao-compartilhada');
    const papel = this.#papelEm(h, docDeComentarios(docDaCena(cenaId, a.m)));
    if (papel === null || !PAPEIS_QUE_COMENTAM.has(papel)) throw new ErroDoNucleo('sem-permissao');
    return this.#abrirDocComentarios(h, cenaId, docDaCena(cenaId, a.m));
  }

  async comentarios(cenaId: string): Promise<FioDeComentario[]> {
    const a = await this.#um('cenas', cenaId, true);
    const h = a.h!;
    if (!this.#ehV2(h)) return [];
    const docCena = docDaCena(cenaId, a.m);
    const docCom = docDeComentarios(docCena);
    const papel = this.#papelEm(h, docCom);
    if (papel === null || !PAPEIS_QUE_COMENTAM.has(papel)) return [];
    const conf = this.#conferencia(h, docCom, docCena);
    const ja = h.comentariosDocs.get(docCom);
    const ler = (doc: Documento) => lerFios(doc.y, cenaId, conf).map((f) => this.#fioParaMim(h, f));
    if (ja) return ler(ja);
    const pedacos = await this.#d.armazem.pedacos(docCom);
    if (pedacos.length === 0) return [];
    const doc = await this.#abrirDocComentarios(h, cenaId, docCena);
    return ler(doc);
  }

  async comentar(
    cenaId: string,
    o: { readonly de: number; readonly ate: number; readonly texto: string; readonly sugestao?: string | null },
  ): Promise<FioDeComentario> {
    const a = await this.#um('cenas', cenaId);
    const h = a.h!;
    if (!this.#ehV2(h)) throw new ErroDoNucleo('nao-compartilhada');
    const docCena = await this.#docDaCena(h, cenaId, a.m);
    const docCom = await this.#abrirDocComentarios(h, cenaId, docCena.id);
    if (!docCom.podeEscrever) throw new ErroDoNucleo('sem-permissao');
    const quem = this.#quemSela();
    const ancora = ancorarTrecho(docCena.y, o.de, o.ate);
    const id = uuidv7(this.#agora());
    const tipo = o.sugestao !== undefined && o.sugestao !== null ? 'sugestao' : 'comentario';
    const texto = bemFormado(o.texto).slice(0, MAX_TEXTO_COMENTARIO);
    const sugestao = o.sugestao !== undefined && o.sugestao !== null ? bemFormado(o.sugestao).slice(0, MAX_SUGESTAO) : null;
    const agora = this.#agora();
    this.#mudar(docCom, h, () => {
      const fios = docCom.y.getMap<Y.Map<unknown>>('fios');
      const m = new Y.Map<unknown>();
      gravarCampos(m, camposDoFioNovo(quem, cenaId, id, { tipo, autor: this.pessoa, criado_em: agora, de: ancora.de, ate: ancora.ate, trecho: ancora.trecho, texto, sugestao }));
      m.set('respostas', new Y.Map<unknown>());
      fios.set(id, m);
    }, false);
    const criado = docCom.y.getMap<Y.Map<unknown>>('fios').get(id)!;
    return this.#fioParaMim(h, lerFio(id, cenaId, criado, this.#conferencia(h, docCom.id, docCena.id)));
  }

  async responder(cenaId: string, fioId: string, texto: string): Promise<FioDeComentario> {
    const a = await this.#um('cenas', cenaId);
    const h = a.h!;
    const docCom = await this.abrirComentarios(cenaId);
    if (!docCom.podeEscrever) throw new ErroDoNucleo('sem-permissao');
    const conf = this.#conferencia(h, docCom.id, docDaCena(cenaId, a.m));
    const fio = docCom.y.getMap<Y.Map<unknown>>('fios').get(fioId);
    if (!(fio instanceof Y.Map) || fioApagado(fioId, cenaId, fio, conf)) throw new ErroEscrita('nao-existe');
    const quem = this.#quemSela();
    const respId = uuidv7(this.#agora());
    const limpo = bemFormado(texto).slice(0, MAX_TEXTO_COMENTARIO);
    const agora = this.#agora();
    this.#mudar(docCom, h, () => {
      let resps = fio.get('respostas');
      if (!(resps instanceof Y.Map)) {
        resps = new Y.Map<unknown>();
        fio.set('respostas', resps);
      }
      const r = new Y.Map<unknown>();
      gravarCampos(r, camposDaRespostaNova(quem, cenaId, fioId, respId, { autor: this.pessoa, texto: limpo, criado_em: agora }));
      (resps as Y.Map<unknown>).set(respId, r);
    }, false);
    return this.#fioParaMim(h, lerFio(fioId, cenaId, fio, conf));
  }

  async resolverComentario(cenaId: string, fioId: string, resolvido = true): Promise<FioDeComentario> {
    const a = await this.#um('cenas', cenaId);
    const h = a.h!;
    const docCena = await this.#docDaCena(h, cenaId, a.m);
    const docCom = await this.abrirComentarios(cenaId);
    const conf = this.#conferencia(h, docCom.id, docCena.id);
    const fio = docCom.y.getMap<Y.Map<unknown>>('fios').get(fioId);
    if (!(fio instanceof Y.Map) || fioApagado(fioId, cenaId, fio, conf)) throw new ErroEscrita('nao-existe');
    if (!docCena.podeEscrever && lerFio(fioId, cenaId, fio, conf).autor !== this.pessoa) throw new ErroDoNucleo('sem-permissao');
    const quem = this.#quemSela();
    const agora = this.#agora();
    this.#mudar(docCom, h, () => {
      gravarCampos(fio, camposDoEstado(quem, cenaId, fioId, { estado: resolvido ? 'resolvido' : 'aberto', resolvido_por: resolvido ? this.pessoa : null, resolvido_em: resolvido ? agora : null }));
    }, false);
    return this.#fioParaMim(h, lerFio(fioId, cenaId, fio, conf));
  }

  async aceitarSugestao(cenaId: string, fioId: string, opcoes: { readonly forcar?: boolean } = {}): Promise<ResultadoAceitarSugestao> {
    const a = await this.#um('cenas', cenaId);
    const h = a.h!;
    const docCena = await this.#docDaCena(h, cenaId, a.m);
    if (!docCena.podeEscrever) throw new ErroDoNucleo('sem-permissao');
    const docCom = await this.abrirComentarios(cenaId);
    const conf = this.#conferencia(h, docCom.id, docCena.id);
    const fioMap = docCom.y.getMap<Y.Map<unknown>>('fios').get(fioId);
    if (!(fioMap instanceof Y.Map) || fioApagado(fioId, cenaId, fioMap, conf)) throw new ErroEscrita('nao-existe');
    const fio = lerFio(fioId, cenaId, fioMap, conf);
    const quem = this.#quemSela();
    if (fio.tipo !== 'sugestao' || fio.sugestao === null) throw new ErroEscrita('invalido');
    const pos = resolverAncora(docCena.y, fio);
    if (!pos) {
      return { ok: false, motivo: 'apagado', original: fio.trecho, atual: '', sugerido: fio.sugestao, de: 0, ate: 0 };
    }
    if (!opcoes.forcar) {
      if (pos.apagado) {
        return { ok: false, motivo: 'apagado', original: fio.trecho, atual: pos.textoAtual, sugerido: fio.sugestao, de: pos.de, ate: pos.ate };
      }
      if (!pos.igual) {
        return { ok: false, motivo: 'mudou', original: fio.trecho, atual: pos.textoAtual, sugerido: fio.sugestao, de: pos.de, ate: pos.ate };
      }
    }

    await docCena.marcarVersao('manual');
    // RA-4/M1: durante o `await`, o Yjs pode ter aplicado uma mudança de outro aparelho; as posições absolutas de antes
    // já não valem. A âncora se resolve de novo (pelas posições relativas) na mesma transação que troca o texto.
    const palavrasAntes = palavrasDe(docCena);
    let recusa = null as ResultadoAceitarSugestao | null;
    docCena.mudar(() => {
      const agoraPos = resolverAncora(docCena.y, fio);
      if (!agoraPos) {
        recusa = { ok: false, motivo: 'apagado', original: fio.trecho, atual: '', sugerido: fio.sugestao!, de: 0, ate: 0 };
        return;
      }
      if (!opcoes.forcar && (agoraPos.apagado || !agoraPos.igual)) {
        const motivo = agoraPos.apagado ? 'apagado' : 'mudou';
        recusa = { ok: false, motivo, original: fio.trecho, atual: agoraPos.textoAtual, sugerido: fio.sugestao!, de: agoraPos.de, ate: agoraPos.ate };
        return;
      }
      // W1: nos dois formatos (na cena rica, as posições do ProseMirror e o `rico`)
      trocarNaCena(docCena.y, agoraPos.de, agoraPos.ate, fio.sugestao!);
    });
    if (recusa) return recusa;
    const palavras = palavrasDe(docCena);
    this.#mudar(a.doc, h, () => {
      const v = this.#carimbo(a.m);
      gravarNoItem(a.m, { palavras }, v);
      porVersoes(a.m, { texto: v });
    });
    await this.#d.local.somarDia(this.#dia(this.#agora()), palavras - palavrasAntes);
    const agora = this.#agora();
    this.#mudar(docCom, h, () => {
      gravarCampos(fioMap, camposDoEstado(quem, cenaId, fioId, { estado: 'aceita', resolvido_por: this.pessoa, resolvido_em: agora }));
    }, false);
    return { ok: true, fio: this.#fioParaMim(h, lerFio(fioId, cenaId, fioMap, conf)) };
  }

  async recusarSugestao(cenaId: string, fioId: string): Promise<FioDeComentario> {
    const a = await this.#um('cenas', cenaId);
    const h = a.h!;
    const docCena = await this.#docDaCena(h, cenaId, a.m);
    const docCom = await this.abrirComentarios(cenaId);
    const conf = this.#conferencia(h, docCom.id, docCena.id);
    const fio = docCom.y.getMap<Y.Map<unknown>>('fios').get(fioId);
    if (!(fio instanceof Y.Map) || fioApagado(fioId, cenaId, fio, conf)) throw new ErroEscrita('nao-existe');
    if (fio.get('tipo') !== 'sugestao') throw new ErroEscrita('invalido');
    if (!docCena.podeEscrever && lerFio(fioId, cenaId, fio, conf).autor !== this.pessoa) throw new ErroDoNucleo('sem-permissao');
    const quem = this.#quemSela();
    const agora = this.#agora();
    this.#mudar(docCom, h, () => {
      gravarCampos(fio, camposDoEstado(quem, cenaId, fioId, { estado: 'recusada', resolvido_por: this.pessoa, resolvido_em: agora }));
    }, false);
    return this.#fioParaMim(h, lerFio(fioId, cenaId, fio, conf));
  }

  async apagarComentario(cenaId: string, fioId: string): Promise<void> {
    const a = await this.#um('cenas', cenaId);
    const h = a.h!;
    const docCom = await this.abrirComentarios(cenaId);
    const conf = this.#conferencia(h, docCom.id, docDaCena(cenaId, a.m));
    const fio = docCom.y.getMap<Y.Map<unknown>>('fios').get(fioId);
    if (!(fio instanceof Y.Map) || fioApagado(fioId, cenaId, fio, conf)) throw new ErroEscrita('nao-existe');
    const papel = this.#papelEm(h, docCom.id);
    if (lerFio(fioId, cenaId, fio, conf).autor !== this.pessoa && papel !== 'dono' && papel !== 'admin') throw new ErroDoNucleo('sem-permissao');
    const quem = this.#quemSela();
    this.#mudar(docCom, h, () => gravarCampos(fio, camposDaLapide(quem, cenaId, fioId)), false);
  }

  // ---------- conversa dos autores ----------

  async #abrirDocConversa(h: HistoriaNaMemoria): Promise<Documento> {
    const docConv = docDeConversa(h.doc.id);
    if (h.conversaDoc && h.conversaDoc.id === docConv) return h.conversaDoc;
    const papel = this.#papelEm(h, docConv);
    if (papel === null || !PAPEIS_QUE_COMENTAM.has(papel)) throw new ErroDoNucleo('sem-permissao');
    const doc = await this.#abrirDoc(
      docConv,
      TIPO_CONVERSA,
      h.espaco.nome,
      this.#chaveiroDe(h, docConv),
      null,
      (d) => {
        d.y.getMap<Y.Map<unknown>>('mensagens').observeDeep((_ev, tr) => {
          this.#avisar({ origem: tr.local ? 'local' : 'servidor', ids: [h.id] });
        });
      },
      h.porteiro,
      PAPEIS_QUE_COMENTAM,
    );
    h.conversaDoc = doc;
    this.#refazerHistoria(h);
    return doc;
  }

  async abrirConversa(historiaId: string): Promise<Documento> {
    this.#pronto();
    const h = await this.#historia(historiaId);
    if (!this.#ehV2(h) || !h.estado) throw new ErroDoNucleo('nao-compartilhada');
    return this.#abrirDocConversa(h);
  }

  async mensagens(historiaId: string): Promise<MensagemDaConversa[]> {
    this.#pronto();
    const h = await this.#historia(historiaId);
    if (!this.#ehV2(h) || !h.estado) return [];
    const docConv = docDeConversa(h.doc.id);
    const papel = this.#papelEm(h, docConv);
    if (papel === null || !PAPEIS_QUE_COMENTAM.has(papel)) return [];
    const conf = { papelNoDoc: (p: string) => this.#papelDe(h, p, docConv) };
    const ler = (doc: Documento) =>
      lerMensagens(doc.y, docConv, conf).map((m) => (m.autor !== '' && escondeONome(h.estado, this.pessoa, m.autor) ? { ...m, comentador: true as const } : m));
    if (h.conversaDoc) return ler(h.conversaDoc);
    const pedacos = await this.#d.armazem.pedacos(docConv);
    if (pedacos.length === 0) return [];
    const doc = await this.#abrirDocConversa(h);
    return ler(doc);
  }

  async enviarMensagem(historiaId: string, texto: string): Promise<MensagemDaConversa> {
    const h = await this.#historia(historiaId);
    const doc = await this.abrirConversa(historiaId);
    if (!doc.podeEscrever) throw new ErroDoNucleo('sem-permissao');
    const quem = this.#quemSela();
    const id = uuidv7(this.#agora());
    const limpo = bemFormado(texto).slice(0, MAX_TEXTO_MENSAGEM);
    const agora = this.#agora();
    this.#mudar(doc, h, () => {
      const m = new Y.Map<unknown>();
      gravarCampos(m, camposDaMensagemNova(quem, doc.id, id, { autor: this.pessoa, texto: limpo, criado_em: agora }));
      doc.y.getMap<Y.Map<unknown>>('mensagens').set(id, m);
    }, false);
    await this.marcarConversaLida(historiaId, agora);
    return { id, autor: this.pessoa, texto: limpo, criado_em: agora, confere: true };
  }

  async apagarMensagem(historiaId: string, msgId: string): Promise<void> {
    const h = await this.#historia(historiaId);
    const doc = await this.abrirConversa(historiaId);
    const conf = { papelNoDoc: (p: string) => this.#papelDe(h, p, doc.id) };
    const m = doc.y.getMap<Y.Map<unknown>>('mensagens').get(msgId);
    if (!(m instanceof Y.Map) || mensagemApagada(doc.id, msgId, m, conf)) throw new ErroEscrita('nao-existe');
    const papel = this.#papelEm(h, doc.id);
    const autor = lerMensagens(doc.y, doc.id, conf).find((x) => x.id === msgId)?.autor ?? '';
    if (autor !== this.pessoa && papel !== 'dono' && papel !== 'admin') throw new ErroDoNucleo('sem-permissao');
    const quem = this.#quemSela();
    this.#mudar(doc, h, () => gravarCampos(m, camposDaLapide(quem, doc.id, msgId)), false);
  }

  async naoLidas(historiaId: string): Promise<number> {
    this.#pronto();
    const h = await this.#historia(historiaId);
    if (!this.#ehV2(h) || !h.estado) return 0;
    const papel = this.#papelEm(h, docDeConversa(h.doc.id));
    if (papel === null || !PAPEIS_QUE_COMENTAM.has(papel)) return 0;
    const raw = await this.#d.local.lerConfig(`conversa-lida:${historiaId}`);
    const lida = typeof raw === 'number' && Number.isFinite(raw) ? raw : 0;
    const lista = await this.mensagens(historiaId);
    return lista.filter((m) => m.criado_em > lida && m.autor !== this.pessoa).length;
  }

  async marcarConversaLida(historiaId: string, ate?: number): Promise<void> {
    const lista = await this.mensagens(historiaId).catch(() => []);
    const ult = lista.at(-1)?.criado_em ?? 0;
    const marca = Math.max(ate ?? this.#agora(), ult);
    await this.#d.local.gravarConfig(`conversa-lida:${historiaId}`, marca);
  }

  // ---------- alterações (agrupadas por 30 min) ----------

  async alteracoes(historiaId: string): Promise<AlteracaoDaHistoria[]> {
    this.#pronto();
    const h = await this.#historia(historiaId);
    const docs: FonteDeAlteracoesDoc[] = [];
    const fichaHist = this.#ficha(h);
    const tituloHist = typeof fichaHist.get('titulo') === 'string' ? (fichaHist.get('titulo') as string) : '';
    docs.push({
      tipo: 'historia',
      doc: h.doc.id,
      itemId: h.id,
      titulo: tituloHist,
      registros: await this.#d.armazem.registros(h.doc.id),
    });

    if (this.#ehV2(h)) {
      const plan = await this.#abrirPlanDoc(h);
      if (plan) {
        docs.push({
          tipo: 'planejamento',
          doc: plan.id,
          itemId: null,
          titulo: '',
          registros: await this.#d.armazem.registros(plan.id),
        });
        for (const [id, m] of plan.y.getMap<Y.Map<unknown>>('cenas').entries()) {
          if (!(m instanceof Y.Map)) continue;
          const dc = docDaCena(id, m);
          const tit = typeof m.get('titulo') === 'string' ? (m.get('titulo') as string) : '';
          docs.push({ tipo: 'cena', doc: dc, itemId: this.#cenaMorta(h, id, m) ? null : id, titulo: tit, registros: await this.#d.armazem.registros(dc) });
          const dcom = docDeComentarios(dc);
          const pCom = this.#papelEm(h, dcom);
          if (pCom && PAPEIS_QUE_COMENTAM.has(pCom)) {
            const regs = await this.#d.armazem.registros(dcom);
            if (regs.length) docs.push({ tipo: 'comentarios', doc: dcom, itemId: this.#cenaMorta(h, id, m) ? null : id, titulo: tit, registros: regs });
          }
        }
      }
      for (const { capId, esq } of this.#esqueleto(h)) {
        const capDocId = esq.get('doc');
        if (typeof capDocId !== 'string') continue;
        const capDoc = await this.#abrirCapDoc(h, capId, capDocId);
        if (!capDoc) continue;
        const capFicha = capDoc.y.getMap<unknown>('ficha');
        if (capFicha.size === 0 && h.dono !== this.pessoa) continue;
        const titCap = typeof capFicha.get('titulo') === 'string' ? (capFicha.get('titulo') as string) : '';
        docs.push({ tipo: 'capitulo', doc: capDoc.id, itemId: capId, titulo: titCap, registros: await this.#d.armazem.registros(capDoc.id) });
        for (const [id, m] of capDoc.y.getMap<Y.Map<unknown>>('cenas').entries()) {
          if (!(m instanceof Y.Map)) continue;
          const dc = docDaCena(id, m);
          const tit = typeof m.get('titulo') === 'string' ? (m.get('titulo') as string) : '';
          docs.push({ tipo: 'cena', doc: dc, itemId: this.#cenaMorta(h, id, m) ? null : id, titulo: tit, registros: await this.#d.armazem.registros(dc) });
          const dcom = docDeComentarios(dc);
          const pCom = this.#papelEm(h, dcom);
          if (pCom && PAPEIS_QUE_COMENTAM.has(pCom)) {
            const regs = await this.#d.armazem.registros(dcom);
            if (regs.length) docs.push({ tipo: 'comentarios', doc: dcom, itemId: this.#cenaMorta(h, id, m) ? null : id, titulo: tit, registros: regs });
          }
        }
      }
      const dConv = docDeConversa(h.doc.id);
      const pConv = this.#papelEm(h, dConv);
      if (pConv && PAPEIS_QUE_COMENTAM.has(pConv)) {
        const regs = await this.#d.armazem.registros(dConv);
        if (regs.length) docs.push({ tipo: 'conversa', doc: dConv, itemId: h.id, titulo: tituloHist, registros: regs });
      }
    } else {
      for (const [id, m] of h.doc.y.getMap<Y.Map<unknown>>('cenas').entries()) {
        if (!(m instanceof Y.Map)) continue;
        const dc = docDaCena(id, m);
        const tit = typeof m.get('titulo') === 'string' ? (m.get('titulo') as string) : '';
        docs.push({ tipo: 'cena', doc: dc, itemId: this.#cenaMorta(h, id, m) ? null : id, titulo: tit, registros: await this.#d.armazem.registros(dc) });
      }
    }

    return agruparAlteracoes({
      docs,
      ciclo: await this.#alteracoesDoCiclo(h),
      registro: h.lista?.registro ?? [],
      aparelhos: h.lista?.aparelhos ?? [],
      nomes: h.lista?.nomes ?? {},
      eu: this.pessoa,
      conta: this.#d.porteiro,
      estado: h.estado,
    });
  }

  /**
   * AP-5: o que foi apagado e restaurado na história, uma linha por gesto (o capítulo leva as cenas dele), também depois de o
   * item sair de vez: o nome está no fim. O que só trocou de documento e o que a base descartou não aparecem.
   */
  async #alteracoesDoCiclo(h: HistoriaNaMemoria): Promise<EventoDoCiclo[]> {
    const itens = new Map<string, { readonly tipo: 'capitulo' | 'cena'; readonly id: string; readonly titulo: string; readonly morto: boolean }>();
    for (const { cenaId, m } of this.#itensDeCena(h)) itens.set(docDaCena(cenaId, m), { tipo: 'cena', id: cenaId, titulo: textoDoCampo(m.get('titulo')), morto: this.#cenaMorta(h, cenaId, m) });
    for (const { capId, esq } of this.#capitulosDaHistoria(h)) {
      const ficha = this.#ehV2(h) ? h.capDocs.get(capId)?.y.getMap<unknown>('ficha') : esq;
      itens.set(this.#docDoCapitulo(capId, esq), { tipo: 'capitulo', id: capId, titulo: textoDoCampo(ficha?.get('titulo')), morto: this.#capituloMorto(h, capId, esq) });
    }
    const gestos = new Map<string, EventoDoCiclo[]>();
    for (const doc of h.ciclo.documentosDoCiclo()) {
      if (ehDocDoEspaco(doc) || doc.startsWith('c.') || ehDocDoEscondido(doc) || !this.#podeVer(h, doc)) continue;
      const item = itens.get(doc);
      const lido = await lerCiclo(this.#d.armazem, doc, this.#chaveiroDe(h, doc));
      const tipo = item?.tipo ?? ((await this.#d.armazem.info(doc))?.tipo === TIPO_CAPITULO ? ('capitulo' as const) : ('cena' as const));
      const juntar = (chave: string, e: Pick<EventoDoCiclo, 'id' | 'acao' | 'aparelho' | 'quando'>, nome: string): void => {
        const lista = gestos.get(chave) ?? [];
        // um documento conta uma vez por gesto, mesmo se a pessoa o restaurou desfazendo dois fins
        if (!lista.some((x) => x.doc === doc)) lista.push({ ...e, tipo, doc, itemId: item && !item.morto ? item.id : null, titulo: item?.titulo || nome });
        gestos.set(chave, lista);
      };
      for (const f of lido.fins) {
        if (f.motivo !== 'apagado' || (!item && f.nome === '')) continue;
        const lote = `${f.aparelho}.${f.quando ?? f.recebido}`;
        juntar(`apagar ${lote}`, { id: `fim:${f.id}`, acao: 'apagar', aparelho: f.aparelho, quando: f.recebido }, f.nome);
        for (const v of lido.voltas.filter((x) => x.fim === f.id)) juntar(`restaurar ${v.aparelho} ${lote}`, { id: `volta:${v.id}`, acao: 'restaurar', aparelho: v.aparelho, quando: v.recebido }, f.nome);
      }
    }
    return [...gestos.values()].flatMap((g) => {
      const capitulo = g.find((x) => x.tipo === 'capitulo');
      return capitulo ? [capitulo] : g;
    });
  }

  // ---------- presença na história (sem vazar capítulo fechado) ----------

  #temRestricao(h: HistoriaNaMemoria): boolean {
    const s = h.estado;
    if (!s) return false;
    if (s.fechados.size > 0) return true;
    for (const m of s.membros.values()) if (m.escopos && !m.escopos.includes('*')) return true;
    return false;
  }

  /**
   * Anuncia onde esta pessoa está na história (`historia.presenca` + `capitulo.presenca` sem vazar capítulo restrito).
   * Ao fechar a folha, o app anuncia `{ onde: 'arvore' }` (não `null`): a pessoa continua na história para os outros; sair
   * dela é o `soltarHistoria` (ou o `ligarHistoria` de outra), que limpa tudo (RA-2/B5). Um anúncio que ainda procurava o
   * documento da cena não vale depois de um mais novo: senão a pessoa voltava à cena que já deixou.
   */
  async anunciarPresenca(historiaId: string, estado: { readonly onde: string; readonly cena?: string | null } | null): Promise<void> {
    const h = this.#historias.get(historiaId);
    if (!h || this.#fechado) return;
    const vez = ++h.anuncioVez;
    if (!estado) {
      h.doc.presenca.definir(null);
      if (h.anuncioDoc) {
        h.anuncioDoc.presenca.definir(null);
        h.anuncioDoc = null;
      }
      return;
    }
    const restrito = this.#temRestricao(h);
    const cenaId = estado.cena ?? null;
    if (restrito && cenaId) {
      h.doc.presenca.definir({ onde: 'historia', cena: null });
    } else {
      h.doc.presenca.definir({ onde: estado.onde, cena: restrito ? null : cenaId });
    }
    let alvoDoc: Documento | null = null;
    if (cenaId && this.#ehV2(h)) {
      const onde = await this.#ondeEsta('cenas', cenaId).catch(() => null);
      if (vez !== h.anuncioVez || this.#fechado) return;
      if (onde && onde.doc !== h.doc) alvoDoc = onde.doc;
    }
    if (h.anuncioDoc && h.anuncioDoc !== alvoDoc) {
      h.anuncioDoc.presenca.definir(null);
      h.anuncioDoc = null;
    }
    if (alvoDoc && cenaId) {
      alvoDoc.presenca.definir({ cena: cenaId });
      h.anuncioDoc = alvoDoc;
    }
  }

  /** Quem está na história e em cada cena visível (agrupado por pessoa; sem vazar capítulos fechados). */
  async presencaDaHistoria(historiaId: string): Promise<PresencaNaHistoria> {
    this.#pronto();
    const h = await this.#historia(historiaId);
    const porPessoa = new Map<string, { pessoa: string; nome: string; onde: string; cena: string | null }>();

    const registrar = (p: { aparelho: string; estado: Readonly<Record<string, unknown>> }, deCapitulo: boolean) => {
      const ap = h.porteiro.aparelho(p.aparelho);
      if (!ap.ok) return;
      const pessoa = ap.pessoa;
      // só o nome da lista assinada; o que o aparelho anuncia na presença não vale (RA-4/B1): sem nome, a tela diz "Alguém"
      const nome = this.#nomeDe(h, pessoa);
      const cenaRaw = typeof p.estado['cena'] === 'string' ? (p.estado['cena'] as string) : null;
      const ondeRaw = typeof p.estado['onde'] === 'string' ? (p.estado['onde'] as string) : deCapitulo ? 'cena' : 'historia';
      const atual = porPessoa.get(pessoa);
      if (deCapitulo) {
        if (cenaRaw) porPessoa.set(pessoa, { pessoa, nome, onde: 'cena', cena: cenaRaw });
      } else if (!atual) {
        porPessoa.set(pessoa, { pessoa, nome, onde: ondeRaw, cena: cenaRaw });
      } else if (!atual.cena && cenaRaw) {
        porPessoa.set(pessoa, { pessoa, nome, onde: ondeRaw, cena: cenaRaw });
      }
    };

    for (const p of h.doc.presenca.outros()) registrar(p, false);
    if (h.planDoc && this.#podeVer(h, h.planDoc.id)) {
      for (const p of h.planDoc.presenca.outros()) registrar(p, true);
    }
    for (const capDoc of h.capDocs.values()) {
      if (this.#podeVer(h, capDoc.id)) {
        for (const p of capDoc.presenca.outros()) registrar(p, true);
      }
    }

    const pessoas = [...porPessoa.values()].sort((a, b) => a.nome.localeCompare(b.nome) || (a.pessoa < b.pessoa ? -1 : 1));
    const porCena: Record<string, PessoaPresente[]> = {};
    for (const p of pessoas) {
      if (!p.cena) continue;
      porCena[p.cena] = [...(porCena[p.cena] ?? []), p];
    }
    return { pessoas, porCena };
  }

  /** As ordens das cenas e capítulos novos ficam no fim (usado pelo importar e pelos testes). */
  static ordemNoFim = ordemNoFim;
}
