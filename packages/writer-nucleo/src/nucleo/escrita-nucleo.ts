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
import { Chaveiro, chaveiroDaPessoa, conferirCertificado, epocaSeguinte, geracaoDaEpoca, indiceDaPessoa, paraBase64url, publicaDaGeracao, publicasParaJson, type ChavesPublicasJson, type Identidade } from '@ekfrase/identidade';
import {
  arvoreDaEpoca,
  chaveiroDoEspaco,
  codigoDoSegredo,
  cuidaDaLista,
  Documento,
  entregarEscopoParaMim,
  epocaAtualDoEscopo,
  escopoDoDoc,
  escreverLinkV2,
  lerEntrada,
  lerLinkV2,
  lerRegistro,
  membrosSemAChave,
  montarEntradaComArvore,
  montarEntradaV2,
  nomeDasAbas,
  nomeDoEspacoDe,
  novoSegredoDeConvite,
  PAPEIS_QUE_COMENTAM,
  PAPEIS_QUE_ESCREVEM,
  papelNoEspaco,
  podeVerDoc,
  preencherChaveiro,
  refazerBaseSeRevogado,
  rotacoesPendentes,
  Y,
  type AcaoDeMembros,
  type Armazem as ArmazemDeDocs,
  type CamposDaEntrada,
  type CanalDeAbas,
  type ConflitoDeAparelho,
  type EstadoDosMembros,
  type Lider,
  type Papel,
  type Porteiro,
  type Versao,
} from '@ekfrase/sincronia';
import { faltaAqui, intervalosDe, nomeDoEspaco, novoEspaco, resumoDoArmazem, Sincronizador, TransporteAparelho, type Espaco, type EstadoDaRede, type Resumo, type Transporte } from '@ekfrase/transporte';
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
  compararComVetor,
  CONVERSAO_DO_ITEM,
  copiarItem,
  docDaCena,
  docNovoDaCenaComo,
  escritoEmVoltaDoAviso,
  lerConversao,
  reporAviso,
  TENTATIVA_DO_ITEM,
  tentativasDe,
  vetorDe,
  type ConversaoDaCena,
  type TentativaDeConversao,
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
  PorteiroDaHistoria,
  type AlteracaoDaHistoria,
  type CapituloComEscopo,
  type CapituloFechadoComLinha,
  type ConviteDaPonte,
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
const LISTA = 'ekfrase.writer.membros.';
/** No cantinho do aparelho: a base do esqueleto desta história já foi feita sem o que foi apagado dele. */
const BASE_LIMPA = 'base-limpa:';
const ENDERECO = /^[0-9a-f]{32}$/;
const DA_HISTORIA = ['capitulos', 'cenas', 'personagens'] as const;
const MAPAS_DA_HISTORIA = ['capitulos', 'cenas', 'personagens', 'ideias'] as const;
type MapaDaHistoria = (typeof MAPAS_DA_HISTORIA)[number];
/** Quem escreve o esqueleto da história (B7): no `historia` o porteiro já o diz; no `k.<tag>.i`, isto. */
const PAPEIS_DO_ESQUELETO: ReadonlySet<Papel> = new Set<Papel>(['dono', 'admin']);

/** Os documentos de cena de uma lista guardada num item (`_anterioresVelhos`); o que vier estragado fica de fora. */
function docsDaLista(v: unknown): string[] {
  return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string' && ehDocDeCena(x)) : [];
}

/** Cada documento de cena e, no formato 2, o dos comentários dela (o da X8, um UUID, não tinha comentários). */
function docsComComentarios(docs: readonly string[]): string[] {
  return docs.flatMap((d) => (ehDocDeCapitulo(d) || ehDocDePlanejamento(d) ? [d, docDeComentarios(d)] : [d]));
}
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
  readonly nuvem?: (espaco: Espaco) => Promise<Resumo | null>;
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
  readonly espaco: Espaco;
  readonly chaveiros: Map<string, Chaveiro>;
  readonly porteiro: PorteiroDaHistoria;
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
  reconciliando: boolean;
  /** Pediram a reconciliação enquanto ela rodava: roda mais uma vez no fim. */
  reconciliarDeNovo: boolean;
  /** RA-2/B3: os capítulos (`cap:<tag>`) que esta pessoa perdeu e que já saíram do aparelho nesta sessão. */
  readonly esquecidos: Set<string>;
  /** W2: a conversão das cenas desta história em andamento (uma por vez). */
  convertendo: Promise<ResultadoDaConversao> | null;
  /** W2: a reconciliação das cenas ricas em andamento, e se pediram outra enquanto ela rodava. */
  ricas: Promise<void> | null;
  ricasDeNovo: boolean;
}

/** Um capítulo do `formato: 2`: a entrada dele no esqueleto (o `historia`) ou, escondido (B7), o lugar no `k.<tag>.i`. */
interface NoEsqueleto {
  readonly capId: string;
  readonly esq: Y.Map<unknown>;
  /** O documento em que `esq` mora: é nele que a ordem e o apagado do capítulo mudam. */
  readonly esqDoc: Documento;
  readonly escondido: boolean;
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
const dormirComSinal = (ms: number, sinal?: AbortSignal): Promise<void> => {
  if (!sinal) return dormir(ms);
  if (sinal.aborted) return Promise.resolve();
  return new Promise((r) => {
    const t = setTimeout(() => {
      sinal.removeEventListener('abort', parar);
      r();
    }, ms);
    const parar = () => {
      clearTimeout(t);
      r();
    };
    sinal.addEventListener('abort', parar, { once: true });
  });
};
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
 */
export function montarPreparo(y: Y.Doc, antes: Preparo | null): Preparo {
  const caps: Record<string, { tag: string; doc: string }> = {};
  for (const [capId, m] of y.getMap<Y.Map<unknown>>('capitulos').entries()) {
    if (!(m instanceof Y.Map)) continue;
    const ja = antes?.caps[capId];
    if (ja) caps[capId] = ja;
    else {
      const tag = novaTagDeCapitulo();
      caps[capId] = { tag, doc: docDeCapitulo(tag, idDeDocumento()) };
    }
  }
  const cenas: Record<string, string> = {};
  for (const [cenaId, m] of y.getMap<Y.Map<unknown>>('cenas').entries()) {
    if (!(m instanceof Y.Map)) continue;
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
  /** W2: os documentos de antes que este aparelho já viu que não tem (a reconciliação não pergunta ao armazém de novo). */
  readonly #foraDoAparelho = new Set<string>();
  readonly #ligacoes = new Map<string, Ligacao>();
  #indice: Ligacao | null = null;
  #ligada: string | null = null;
  readonly #visitar = new Set<string>();
  #visitando: Promise<void> | null = null;
  #relogioDaVisita: ReturnType<typeof setTimeout> | null = null;
  #relogioDoPasseio: ReturnType<typeof setInterval> | null = null;
  #passeando: Promise<void> | null = null;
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

  private constructor(d: DependenciasDoWriter, estante: Documento, espaco: Espaco, recusados: Record<string, number>) {
    this.#d = d;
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
    const { doc, sal } = indiceDaPessoa(g1, 'writer');
    const nome = nomeDoEspaco(d.pessoa, sal);
    if (!nome) throw new ErroDoNucleo('sem-geracao');
    // RA-3/M2: só os envelopes recusados de verdade (no `receber` de cada documento), nunca as consultas ao porteiro
    const recusados: Record<string, number> = {};
    const estante = await Documento.abrir({
      id: doc,
      tipo: TIPO_ESTANTE,
      armazem: d.armazem,
      identidade: d.identidade,
      chaveiro: chaveiroDaPessoa(doc, d.geracoes()),
      porteiro: d.porteiro,
      canal: d.canal,
      aoRecusar: (m) => void (recusados[m] = (recusados[m] ?? 0) + 1),
    });
    const w = new EscritaNoNucleo(d, estante, { nome, sal }, recusados);
    w.#lembrarRestos();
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
    void this.#reassinarSeRevogado(this.estante, this.espacoDaEstante.nome);
    const cada = this.#d.passeioACada ?? 10 * MINUTO;
    if (cada > 0 && this.#relogioDoPasseio === null && this.#comRede) {
      this.#relogioDoPasseio = setInterval(() => void this.passear().catch(() => undefined), cada);
      void this.passear().catch(() => undefined);
    }
  }

  /**
   * A base depois da revogação (RA-5/S1 e RA-3/M1, o ajudante comum `refazerBaseSeRevogado`): só depois de baixar o
   * documento (não ao abrir), e uma vez por revogação. Sem ficar em dia, fica para a próxima abertura.
   */
  async #reassinarSeRevogado(doc: Documento, espaco: string): Promise<void> {
    if (this.#fechado || !doc.podeFazerBase) return;
    const esp = espaco === this.espacoDaEstante.nome ? this.espacoDaEstante : [...this.#historias.values()].find((h) => h.espaco.nome === espaco)?.espaco;
    if (!esp) return;
    await refazerBaseSeRevogado(doc, { emDia: () => this.#esperarEmDia(esp, () => [doc.id], ['baixar'], 10_000) });
  }

  /**
   * Quando chegam revogações novas, confere os documentos abertos e refaz a base dos que tinham envelopes do revogado.
   */
  async conferirRevogacoes(): Promise<void> {
    if (this.#fechado) return;
    await this.#reassinarSeRevogado(this.estante, this.espacoDaEstante.nome);
    for (const a of this.#abertos.values()) await this.#reassinarSeRevogado(a.doc, a.espaco);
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
    andar(0, 1 + this.#entradas().filter((e) => e.dono === this.pessoa).length);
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
    const minhas = this.#entradas().filter((e) => e.dono === this.pessoa);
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
    if (!e || !h || !this.estante.podeEscrever || this.#fechado) return;
    const ficha = h.doc.y.getMap<unknown>('ficha');
    if (ficha.size === 0) return;
    let palavras = 0;
    if (this.#ehV2(h)) {
      if (h.planDoc && this.#podeVer(h, h.planDoc.id)) {
        for (const [, c] of h.planDoc.y.getMap<Y.Map<unknown>>('cenas').entries()) {
          if (c instanceof Y.Map && c.get('apagado') !== true && typeof c.get('palavras') === 'number') palavras += c.get('palavras') as number;
        }
      }
      for (const { capId, esq } of this.#esqueleto(h)) {
        if (esq.get('apagado') === true) continue;
        const capDoc = h.capDocs.get(capId);
        if (!capDoc || !this.#podeVer(h, capDoc.id)) continue;
        const capFicha = capDoc.y.getMap<unknown>('ficha');
        if (capFicha.get('apagado') === true) continue;
        for (const [, c] of capDoc.y.getMap<Y.Map<unknown>>('cenas').entries()) {
          if (c instanceof Y.Map && c.get('apagado') !== true && typeof c.get('palavras') === 'number') palavras += c.get('palavras') as number;
        }
      }
    } else {
      for (const [, c] of h.doc.y.getMap<Y.Map<unknown>>('cenas').entries()) {
        if (c instanceof Y.Map && c.get('apagado') !== true && typeof c.get('palavras') === 'number') palavras += c.get('palavras') as number;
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

  #usarLista(h: HistoriaNaMemoria, r: ListaDaPonte): boolean {
    const lido = lerRegistro(h.espaco.nome, r.registro);
    if (!lido.ok) return false;
    const s = lido.estado;
    if (s && s.dono.endereco !== h.dono) return false;
    if (h.estado && (!s || s.ultimo.n < h.estado.ultimo.n)) return false;
    const antes = `${h.estado?.ultimo.id ?? ''}|${h.estado?.atual ?? 0}`;
    const pessoas = new Set(s ? [s.dono.endereco, ...s.membros.keys(), ...s.saidas.keys()] : [h.dono]);
    for (const a of r.aparelhos) {
      const c = conferirCertificado(a.certificado);
      if (!c.ok || !pessoas.has(c.pessoa)) continue;
      h.porteiro.espaco.apresentar(a.certificado);
      if (a.revogacao) h.porteiro.espaco.revogar(a.revogacao);
    }
    h.lista = r;
    h.estado = s;
    h.porteiro.espaco.usarLista(s);
    for (const c of h.chaveiros.values()) preencherChaveiro(c, s, this.pessoa, this.#d.geracoes());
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
          if ((papelAgora && e.m.get('papel') !== papelAgora) || (donoNome && e.m.get('donoNome') !== donoNome) || (!h.fora && e.m.get('fora') === true)) {
            this.estante.mudar(() => {
              if (papelAgora) e.m.set('papel', papelAgora);
              if (donoNome) e.m.set('donoNome', donoNome);
              if (!h.fora && e.m.get('fora') === true) e.m.set('fora', false);
            });
          }
        }
      }
    }
    const depois = `${h.estado?.ultimo.id ?? ''}|${h.estado?.atual ?? 0}`;
    if (antes !== depois) {
      if (this.#ehV2(h)) void this.#sincronizarSubdocs(h).catch(() => undefined);
      this.#avisar({ origem: 'servidor', ids: [h.id] });
    }
    this.#avisarMembros(h.id);
    return true;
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
    if (this.#usarLista(h, r)) this.#d.guardado?.gravar(LISTA + h.espaco.nome, JSON.stringify(r));
    return true;
  }

  #atualizarLista(h: HistoriaNaMemoria): Promise<void> {
    if (h.buscando) return h.buscando;
    const antes = `${h.estado?.ultimo.id ?? ''}|${h.chaveiros.get(h.doc.id)?.epocas().length ?? 0}`;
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
    const g = h.dono === this.pessoa ? geracaoMaisNova(this.#d.geracoes()) : geracaoDaEpoca(s.atual);
    return g === null ? null : epocaSeguinte(s.atual, g);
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
  async #escreverLista(h: HistoriaNaMemoria, acao: AcaoDeMembros, campos: () => Omit<CamposDaEntrada, 'v' | 'arvore'> | null, comArvore = false): Promise<string> {
    const p = this.#d.membros;
    if (!p || !this.#d.certificado) return 'rede';
    for (let i = 0; i < 3; i++) {
      const c = campos();
      if (!c) return 'ok';
      const montar = comArvore || h.estado?.comArvore ? montarEntradaComArvore : montarEntradaV2;
      const e = montar({ identidade: this.#d.identidade, certificado: this.#d.certificado }, h.espaco.nome, h.estado?.ultimo ?? null, acao, c, this.#agora());
      const r = await p.escrever(h.espaco.nome, e).catch(() => ({ ok: false as const, erro: 'rede' }));
      if (r.ok) {
        const base = h.lista ?? { registro: [], aparelhos: [], declaracoes: [], nomes: {} };
        this.#usarLista(h, { ...base, registro: [...base.registro, e] });
        await this.#carregarLista(h);
        return 'ok';
      }
      if (r.erro !== 'ordem') return r.erro;
      await this.#carregarLista(h);
    }
    return 'ordem';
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
    const precisaGlobal = (s: EstadoDosMembros) => (souDono && g > (geracaoDaEpoca(s.atual) ?? g)) || rotacoesPendentes(s).global;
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
    if (!this.#cuidoDe(h) || !h.estado || !this.#d.membros) return;
    const ger = this.#d.geracoes();
    await this.#trocarChaves(h);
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
      const porteiro = new PorteiroDaHistoria(this.#d.porteiro, this.pessoa, e.dono, () => this.#desconhecidoNaHistoria(h));
      h = {
        id,
        dono: e.dono,
        doc: null as unknown as Documento,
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
        reconciliando: false,
        reconciliarDeNovo: false,
        esquecidos: new Set(),
        convertendo: null,
        ricas: null,
        ricasDeNovo: false,
      };
      const guardada = lerListaDaPonte(this.#lerGuardadoLista(e.espaco.nome));
      if (guardada) this.#usarLista(h, guardada);
      if (this.#d.membros) await this.#carregarLista(h).catch(() => undefined);
      const doc = await Documento.abrir({
        id: e.doc,
        tipo: TIPO_HISTORIA,
        armazem: this.#d.armazem,
        identidade: this.#d.identidade,
        chaveiro: this.#chaveiroDe(h, e.doc),
        porteiro: h.porteiro,
        canal: this.#d.canal,
        aoRecusar: (m) => this.#contarRecusa(m),
        ...(this.#d.agora ? { agora: this.#d.agora } : {}),
      });
      (h as { doc: Documento }).doc = doc;
      this.#historias.set(id, h);
      this.#abertos.set(doc.id, { doc, espaco: e.espaco.nome, cena: null, usado: Number.MAX_SAFE_INTEGER });
      this.#ligacoes.get(e.espaco.nome)?.vigiados.set(doc.id, this.#ligacoes.get(e.espaco.nome)!.sinc.vigiar(doc));
      this.#observarHistoria(h);
      void this.#reassinarSeRevogado(doc, e.espaco.nome);
      if (this.#ehV2(h)) await this.#sincronizarSubdocs(h);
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
    this.#historias.delete(id);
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
    void this.#reconciliarFormato2(h);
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
    void this.#reconciliarFormato2(h);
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
    void this.#reconciliarFormato2(h);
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
            if (!tr.local) void this.#reconciliarFormato2(h);
            if (!tr.local) void this.#reconciliarRicas(h);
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
          // W2: uma conversão de outro aparelho (a reconciliação do que este tem do documento de antes)
          if (!tr.local && !this.#ehV2(h)) void this.#reconciliarRicas(h);
        }
        if (nome === 'capitulos' && !tr.local && this.#ehV2(h)) {
          void this.#sincronizarSubdocs(h).catch(() => undefined);
        }
        // RA-2/S3: entrada nos mapas da X8 (de um aparelho do dono que ainda não sabia do `formato: 2`)
        if (nome !== 'capitulos' && !tr.local && this.#ehV2(h) && mapa.size > 0) void this.#reconciliarFormato2(h);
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
        aoRecusar: (m) => this.#contarRecusa(m),
        ...(papeisQueEscrevem ? { papeisQueEscrevem } : {}),
        ...(tipo === TIPO_CENA ? { versaoACada: INTERVALO_DE_VERSAO, maximoDeVersoes: MAX_VERSOES_POR_CENA } : {}),
        ...(this.#d.agora ? { agora: this.#d.agora } : {}),
      });
      this.#abertos.set(id, { doc, espaco, cena, usado: cena === null ? Number.MAX_SAFE_INTEGER : this.#agora() });
      const l = this.#ligacoes.get(espaco);
      if (l) l.vigiados.set(id, l.sinc.vigiar(doc));
      if (cena !== null) {
        doc.y.on('update', (_u: Uint8Array, _o: unknown, _y: Y.Doc, tr: Y.Transaction) => this.#avisar({ origem: tr.local ? 'local' : 'servidor', ids: [cena] }));
      }
      aoAbrir?.(doc);
      void this.#reassinarSeRevogado(doc, espaco);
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
          if (plan && ms instanceof Y.Map) return { h, doc: plan, m: ms };
          for (const { capId, esq, esqDoc } of this.#esqueleto(h)) {
            const docId = esq.get('doc');
            const capDoc = typeof docId === 'string' ? await this.#abrirCapDoc(h, capId, docId) : null;
            const mc = capDoc?.y.getMap<Y.Map<unknown>>('cenas').get(id);
            if (capDoc && mc instanceof Y.Map) return { h, doc: capDoc, m: mc, capId, esq, esqDoc };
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
    for (const e of this.#entradas()) {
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
        if (this.#ehV2(h) && typeof m.get('docAnterior') === 'string') {
          d.y.on('update', (_u: Uint8Array, _o: unknown, _y: Y.Doc, tr: Y.Transaction) => {
            if (!tr.local) void this.#reconciliarFormato2(h);
          });
          void this.#reconciliarFormato2(h);
        }
        // W2: um app antigo que escreve no `Y.Text` da cena rica, em volta do aviso
        d.y.getText('texto').observe((_e, tr) => {
          if (!tr.local && cenaRica(d)) void this.#reconciliarRicas(h);
        });
        if (escritoEmVoltaDoAviso(d.y) !== null) void this.#reconciliarRicas(h);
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

  /** Os documentos do espaço de uma história visíveis a esta pessoa. */
  #docsDaHistoria(h: HistoriaNaMemoria): string[] {
    const ids = new Set<string>([h.doc.id]);
    const podeComentar = (docCom: string) => {
      const p = this.#papelEm(h, docCom);
      return p !== null && PAPEIS_QUE_COMENTAM.has(p);
    };
    if (!this.#ehV2(h)) {
      for (const [id, m] of h.doc.y.getMap<Y.Map<unknown>>('cenas').entries()) if (m instanceof Y.Map) ids.add(docDaCena(id, m));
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
      return null;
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
    return null;
  }

  async #ligar(nome: string, espaco: Espaco, documentos: () => string[], abrir: (doc: string) => Promise<Documento | null>): Promise<Ligacao> {
    const lider = this.#d.lider(`${nomeDasAbas(this.pessoa)}:writer:${nome}`);
    const transportes = this.#d.caminhos();
    if (transportes.length > 0) this.#comRede = true;
    const sinc = new Sincronizador({
      armazem: this.#d.armazem,
      abrir: async (id, esp) => (esp === espaco.nome ? abrir(id) : null),
      transportes,
      aparelho: new TransporteAparelho(this.#d.canal),
      lider,
      ...(this.#d.conflitos ? { conflitos: this.#d.conflitos } : {}),
    });
    const l: Ligacao = { espaco, sinc, lider, parar: [], vigiados: new Map(), documentos: documentos().join(','), refazer: null };
    this.#ligacoes.set(espaco.nome, l);
    l.parar.push(
      sinc.aoMudar((e) => {
        for (const f of this.#ouvintesDaRede) f(e);
      }),
    );
    if (espaco.nome === this.espacoDaEstante.nome) l.vigiados.set(this.estante.id, sinc.vigiar(this.estante));
    for (const [id, a] of this.#abertos) if (a.espaco === espaco.nome) l.vigiados.set(id, sinc.vigiar(a.doc));
    if (lider && !lider.ehLider) await Promise.race([lider.quandoLider(), dormir(1500)]);
    await sinc.abrirEspaco(espaco.nome, async () => documentos(), espaco.sal);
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
    if (this.#ehV2(h)) void this.#reconciliarFormato2(h);
    // W2: a história inteira vira rica em segundo plano (com `rico`); a reconciliação das ricas roda sempre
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

  async #emDia(espaco: Espaco, docs: readonly string[], sentido: 'subir' | 'baixar'): Promise<{ readonly ok: boolean; readonly soRevogados: boolean }> {
    if (!this.#d.nuvem) return { ok: true, soRevogados: false };
    const daEstante = espaco.nome === this.espacoDaEstante.nome;
    const nuvem = await this.#d.nuvem(espaco).catch(() => null);
    if (!nuvem) {
      if (daEstante) {
        this.#fronteira = 'sem-resposta';
        this.#docsNaFronteira = 0;
      }
      return { ok: false, soRevogados: false };
    }
    if (daEstante) {
      const n = Object.keys(nuvem.docs).length;
      this.#docsNaFronteira = n;
      this.#fronteira = n === 0 ? 'vazia' : 'ok';
    }
    const meu = await resumoDoArmazem(this.#d.armazem, docs);
    if (sentido === 'subir') return { ok: docs.every((d) => !meu.docs[d] || !faltaAqui(nuvem.docs[d], meu.docs[d]!)), soRevogados: false };
    // só os documentos que valem (o de uma tentativa que caiu pode estar lá até alguém apagar); a lista cresce quando a
    // história chega com cenas novas, e a pergunta se repete. Se um documento já tem estado válido no aparelho cobrindo os
    // aparelhos ativos, envelopes residuais de aparelho revogado não prendem a espera. Só `revogado` é "nunca vai chegar"
    // (RA-3/M2): o aparelho `desconhecido` (de um coautor, ou um aparelho novo da pessoa que este ainda não conhece) espera,
    // e o porteiro pede a lista de novo.
    const porteiro = this.#porteiroDoEspaco(espaco);
    let faltaAtivo = false;
    let faltaRevogadoSemLocal = false;
    for (const d of docs) {
      const rNuvem = nuvem.docs[d];
      if (!rNuvem) continue;
      const rMeu = meu.docs[d];
      if (!faltaAqui(rMeu, rNuvem)) continue;
      const aps = new Set<string>([...rNuvem.ultimos, ...rNuvem.fronteira, ...rNuvem.lacunas].map((x) => x.aparelho));
      let docFaltaAtivo = false;
      let docFaltaRevogado = false;
      for (const ap of aps) {
        const tem = intervalosDe(rMeu, ap);
        const falta = intervalosDe(rNuvem, ap).some(([a, b]) => !tem.some(([ea, eb]) => ea <= a && eb >= b));
        if (!falta) continue;
        const est = porteiro.aparelho(ap);
        if (!est.ok && est.erro === 'revogado') docFaltaRevogado = true;
        else docFaltaAtivo = true;
      }
      if (docFaltaAtivo) faltaAtivo = true;
      else if (docFaltaRevogado && !rMeu) faltaRevogadoSemLocal = true;
    }
    const ok = !faltaAtivo && !faltaRevogadoSemLocal;
    const soRevogados = !ok && !faltaAtivo && faltaRevogadoSemLocal && (this.#recusados['revogado'] ?? 0) > 0;
    return { ok, soRevogados };
  }

  async #esperarEmDia(espaco: Espaco, docs: () => readonly string[], sentidos: ReadonlyArray<'subir' | 'baixar'>, espera = this.#d.esperaDaNuvem ?? MINUTO, sinal?: AbortSignal): Promise<boolean> {
    const fim = this.#agoraReal() + espera;
    const cada = this.#d.perguntarACada ?? 500;
    const apenasBaixar = sentidos.length === 1 && sentidos[0] === 'baixar';
    for (;;) {
      if (sinal?.aborted) return false;
      await Promise.all([...this.#abertos.values()].filter((a) => a.espaco === espaco.nome).map((a) => a.doc.descarregar().catch(() => undefined)));
      if (sinal?.aborted) return false;
      let ok = true;
      let soRevogados = false;
      for (const s of sentidos) {
        const r = await this.#emDia(espaco, docs(), s);
        if (!r.ok) ok = false;
        if (s === 'baixar' && r.soRevogados) soRevogados = true;
      }
      if (ok) return true;
      if (apenasBaixar && soRevogados) return false;
      if (this.#fechado || sinal?.aborted || this.#agoraReal() >= fim) return false;
      await dormirComSinal(cada, sinal);
    }
  }

  #agoraReal(): number {
    return Date.now();
  }

  /**
   * Visita o espaço de uma história que não está ligada (liga, espera ficar em dia com a nuvem nos dois sentidos, desliga).
   * Devolve se ficou em dia. `quais` restringe a conferência a alguns documentos da história (que têm de estar entre os
   * que ela recebe, senão não chegam nunca).
   */
  async #visitarHistoria(id: string, sentidos: ReadonlyArray<'subir' | 'baixar'> = ['subir', 'baixar'], espera?: number, sinal?: AbortSignal, quais?: readonly string[]): Promise<boolean> {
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
      if (this.#ligada !== id) await this.#desligar(l);
    }
  }

  /** Uma história mexida sem estar ligada: o que mudou sobe logo (numa visita curta, uma de cada vez). */
  #agendarVisita(id: string): void {
    if (this.#ligada === id || this.#fechado || this.#montando !== null || !this.#comRede) return;
    this.#visitar.add(id);
    if (this.#relogioDaVisita) return;
    this.#relogioDaVisita = setTimeout(() => {
      this.#relogioDaVisita = null;
      this.#visitando ??= (async () => {
        while (this.#visitar.size && !this.#fechado) {
          const [proxima] = this.#visitar;
          this.#visitar.delete(proxima!);
          if (this.#ligada !== proxima) await this.#visitarHistoria(proxima!, ['subir'], 20_000).catch(() => false);
        }
      })().finally(() => (this.#visitando = null));
    }, 1000);
  }

  /** O passeio de fundo: visita o espaço de cada história (uma de cada vez), para ter tudo mesmo sem abrir. */
  passear(): Promise<void> {
    this.#passeando ??= (async () => {
      const lista = this.#entradas().filter((e) => this.#ligada !== e.id);
      this.#historiasTotal = lista.length;
      this.#historiasConcluidas = 0;
      this.#avisarProgresso();
      for (const e of lista) {
        if (this.#fechado) return;
        await this.#visitarHistoria(e.id, ['subir', 'baixar'], 20_000).catch(() => false);
        this.#historiasConcluidas++;
        this.#avisarProgresso();
      }
      this.#ultimaVez = Date.now();
    })().finally(() => {
      this.#passeando = null;
      this.#historiasTotal = 0;
      this.#historiasConcluidas = 0;
      this.#avisarProgresso();
    });
    return this.#passeando;
  }

  /**
   * Tudo igual à nuvem, nos dois sentidos (a estante, as ideias e cada história)? Espera até `espera` ms. É o que o Sair
   * do site confere antes de apagar (§14.5) e o que a migração confere antes de dizer `feita` (§14.6, passo 6).
   * Devolve as histórias que não ficaram em dia (vazio = tudo certo).
   */
  async sincronizarTudo(o: { readonly sentidos?: ReadonlyArray<'subir' | 'baixar'>; readonly espera?: number; readonly soEstante?: boolean; readonly sinal?: AbortSignal } = {}): Promise<{ readonly estante: boolean; readonly historias: string[] }> {
    this.#vivo();
    if (o.sinal?.aborted) return { estante: false, historias: [] };
    const sentidos = o.sentidos ?? ['subir', 'baixar'];
    await this.descarregar();
    const estante = await this.#esperarEmDia(this.espacoDaEstante, () => this.#docsDoIndice(), sentidos, o.espera, o.sinal);
    // FB-0049/0052: quem chega a uma conta que já passou só precisa da estante (as histórias vêm pelo passeio, por trás)
    if (o.soEstante || o.sinal?.aborted) return { estante, historias: [] };
    const faltam: string[] = [];
    const apenasSubir = sentidos.length === 1 && sentidos[0] === 'subir';
    for (const e of this.#entradas()) {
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
      pendentes: enviando + this.#visitar.size,
      recebendo,
      naoSubiram,
      historiasConcluidas: this.#historiasConcluidas,
      historiasTotal: this.#historiasTotal,
      passeando: this.#passeando !== null,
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

  /** O app mostrou certificados novos ao porteiro: os avisos olham de novo. */
  olharAvisos(): void {
    for (const l of this.#ligacoes.values()) void l.sinc.olharAvisos();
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
    await Promise.all([this.estante, ...[...this.#abertos.values()].map((a) => a.doc)].map((d) => d.descarregar().catch(() => undefined)));
  }

  async fechar(): Promise<void> {
    if (this.#fechado) return;
    await this.descarregar();
    this.#fechado = true;
    if (this.#relogioDoPasseio) clearInterval(this.#relogioDoPasseio);
    if (this.#relogioDaVisita) clearTimeout(this.#relogioDaVisita);
    for (const h of this.#historias.values()) {
      if (h.vigia) {
        clearInterval(h.vigia);
        h.vigia = null;
      }
    }
    await Promise.all([this.#passeando, this.#visitando].map((p) => p?.catch(() => undefined)));
    // W2: a conversão e a reconciliação que estavam no meio terminam antes de os documentos fecharem
    await Promise.all([...this.#convertendo.values(), ...[...this.#historias.values()].flatMap((h) => [h.convertendo, h.ricas])].map((p) => p?.catch(() => undefined)));
    await Promise.all([...this.#abrindo.values(), ...this.#abrindoHistoria.values()].map((p) => p.catch(() => undefined)));
    for (const l of [...this.#ligacoes.values()]) await this.#desligar(l);
    for (const id of [...this.#abertos.keys()]) await this.#fecharDoc(id);
    this.#historias.clear();
    await this.estante.fechar().catch(() => undefined);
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
    return ent as unknown as Entidade<C>;
  }

  /** A história: da ficha, ou do resumo da estante se a ficha ainda não chegou a este aparelho. */
  async #lerHistoria(id: string, comApagadas = false): Promise<Historia> {
    const e = this.#entrada(id);
    if (!e) throw new ErroEscrita('nao-existe');
    const h = await this.#historia(id);
    const ficha = this.#ficha(h);
    const ent = entidadeDoItem('historias', id, ficha.size > 0 ? ficha : e.m, this.dono);
    if (ent.apagado && !comApagadas) throw new ErroEscrita('nao-existe');
    return ent;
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
    if (!this.#ehV2(h)) {
      for (const [id, m] of h.doc.y.getMap<Y.Map<unknown>>(colecao).entries()) {
        if (!(m instanceof Y.Map) || (!comApagados && m.get('apagado') === true)) continue;
        saida.push(comTexto ? await this.#entidade(colecao, id, h, m) : entidadeDoItem(colecao, id, m, this.dono));
      }
      return saida;
    }
    if (colecao === 'capitulos') {
      for (const { capId, esq } of this.#esqueleto(h)) {
        if (!comApagados && esq.get('apagado') === true) continue;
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
    // cenas
    const plan = await this.#abrirPlanDoc(h);
    if (plan) {
      for (const [id, m] of plan.y.getMap<Y.Map<unknown>>('cenas').entries()) {
        if (!(m instanceof Y.Map) || (!comApagados && m.get('apagado') === true)) continue;
        if (comTexto) {
          saida.push((await this.#entidade('cenas', id, h, m)) as unknown as Entidade<C>);
        } else {
          const ent = entidadeDoItem('cenas', id, m, this.dono) as unknown as Record<string, unknown>;
          ent['historia'] = h.id;
          saida.push(ent as unknown as Entidade<C>);
        }
      }
    }
    for (const { capId, esq } of this.#esqueleto(h)) {
      if (!comApagados && esq.get('apagado') === true) continue;
      const docId = esq.get('doc');
      const capDoc = typeof docId === 'string' ? await this.#abrirCapDoc(h, capId, docId) : null;
      if (!capDoc) continue;
      const ficha = capDoc.y.getMap<unknown>('ficha');
      if (ficha.size === 0 && h.dono !== this.pessoa) continue;
      if (!comApagados && ficha.get('apagado') === true) continue;
      for (const [id, m] of capDoc.y.getMap<Y.Map<unknown>>('cenas').entries()) {
        if (!(m instanceof Y.Map) || (!comApagados && m.get('apagado') === true)) continue;
        if (comTexto) {
          saida.push((await this.#entidade('cenas', id, h, m)) as unknown as Entidade<C>);
        } else {
          const ent = entidadeDoItem('cenas', id, m, this.dono) as unknown as Record<string, unknown>;
          ent['historia'] = h.id;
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
   * `apagarHistoria` (RA-2/B4: quem está fora de um capítulo fechado traria o esqueleto sem aquele capítulo).
   */
  async restaurar(colecao: Colecao, id: string): Promise<void> {
    this.#pronto();
    if (colecao === 'historias') {
      const h = await this.#historia(id);
      if (h.dono !== this.pessoa) throw new ErroDoNucleo('so-dono');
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
    return this.#entradas()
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
    for (const e of this.#entradas()) {
      if (e.m.get('apagado') === true) continue;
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

  /** Apaga a história e, junto, os capítulos, as cenas e os personagens dela. As ideias ficam. Só o dono apaga história compartilhada. */
  async apagarHistoria(id: string): Promise<void> {
    await this.#lerHistoria(id);
    const h = await this.#historia(id);
    if (h.dono !== this.pessoa) throw new ErroDoNucleo('so-dono');
    const ficha = this.#ficha(h);
    if (this.#ehV2(h)) {
      const v = this.#carimbo(ficha);
      const nos = this.#esqueleto(h);
      const apagar = (esq: Y.Map<unknown>) => {
        if (esq.get('apagado') !== true) gravarNoItem(esq, { apagado: true }, v);
      };
      this.#mudar(h.doc, h, () => {
        gravarNoItem(ficha, { apagado: true }, v);
        for (const x of nos) if (!x.escondido) apagar(x.esq);
      });
      this.#mudarEsqueleto(h, nos.filter((x) => x.escondido), apagar);
      const plan = await this.#abrirPlanDoc(h);
      if (plan) {
        this.#mudar(plan, h, () => {
          for (const c of ['cenas', 'personagens'] as const) {
            for (const [, m] of plan.y.getMap<Y.Map<unknown>>(c).entries()) {
              if (m instanceof Y.Map && m.get('apagado') !== true) gravarNoItem(m, { apagado: true }, v);
            }
          }
        });
      }
      for (const { capId, esq } of nos) {
        const docId = esq.get('doc');
        const capDoc = typeof docId === 'string' ? await this.#abrirCapDoc(h, capId, docId) : null;
        if (!capDoc) continue;
        const capFicha = capDoc.y.getMap<unknown>('ficha');
        this.#mudar(capDoc, h, () => {
          if (capFicha.get('apagado') !== true) gravarNoItem(capFicha, { apagado: true }, v);
          for (const [, m] of capDoc.y.getMap<Y.Map<unknown>>('cenas').entries()) {
            if (m instanceof Y.Map && m.get('apagado') !== true) gravarNoItem(m, { apagado: true }, v);
          }
        });
      }
      return;
    }
    this.#mudar(h.doc, h, () => {
      const v = this.#carimbo(ficha);
      gravarNoItem(ficha, { apagado: true }, v);
      for (const c of DA_HISTORIA) {
        for (const [, m] of h.doc.y.getMap<Y.Map<unknown>>(c).entries()) if (m instanceof Y.Map && m.get('apagado') !== true) gravarNoItem(m, { apagado: true }, v);
      }
    });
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

  /** Apaga o capítulo e as cenas dele. */
  async apagarCapitulo(id: string): Promise<void> {
    const a = await this.#um('capitulos', id);
    if (a.h && this.#ehV2(a.h)) {
      this.#exigirEscritaFicha(a.h);
      const v = this.#carimbo(a.m, a.esq);
      if (a.esq) this.#mudar(a.esqDoc ?? a.h.doc, a.h, () => void gravarNoItem(a.esq!, { apagado: true }, v));
      this.#mudar(a.doc, a.h, () => {
        gravarNoItem(a.m, { apagado: true }, v);
        for (const [, m] of a.doc.y.getMap<Y.Map<unknown>>('cenas').entries()) {
          if (m instanceof Y.Map && m.get('apagado') !== true) gravarNoItem(m, { apagado: true }, v);
        }
      });
      return;
    }
    this.#mudar(a.doc, a.h, () => {
      const v = this.#carimbo(a.m);
      gravarNoItem(a.m, { apagado: true }, v);
      for (const [, m] of a.doc.y.getMap<Y.Map<unknown>>('cenas').entries()) {
        if (m instanceof Y.Map && m.get('capitulo') === id && m.get('apagado') !== true) gravarNoItem(m, { apagado: true }, v);
      }
    });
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

  async apagarCena(id: string): Promise<void> {
    const a = await this.#um('cenas', id);
    this.#mudar(a.doc, a.h, () => void gravarNoItem(a.m, { apagado: true }, this.#carimbo(a.m)));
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

      // RA-2/S2: o item novo guarda o documento antigo (`docAnterior`), para que quem escreveu nele sem internet reconcilie
      // ao voltar; na nuvem o antigo fica 30 dias (`#limparAnteriores`), salvo se alguém deixa de ver a cena com a mudança
      // (o destino é mais fechado): aí sai na hora, como o PLANO §15 promete.
      const estreita = this.#alguemDeixaDeVer(h, antigoDocCena, novoDocCena);
      const anterior = a.m.get('docAnterior');
      const velhos = [...docsDaLista(a.m.get('_anterioresVelhos')), ...(typeof anterior === 'string' && ehDocDeCena(anterior) && a.m.get('_anteriorLimpo') !== true ? [anterior] : [])];
      const v = this.#carimbo(a.m);
      this.#mudar(destDoc, h, () => {
        const m = novoItem(destDoc!.y.getMap<Y.Map<unknown>>('cenas'), id);
        copiarItem(a.m, m, camposDoItem('cenas'));
        m.set('doc', novoDocCena);
        m.set('_t', marcaDoTexto(texto));
        m.set('docAnterior', antigoDocCena);
        m.set('_tAnterior', marcaDoTexto(texto));
        m.set('_anteriorEm', estreita ? 0 : this.#agora());
        if (velhos.length > 0) m.set('_anterioresVelhos', velhos);
        gravarNoItem(m, { historia: this.#historiaCanonica(h), capitulo: onde.capitulo, ordem }, v);
      });
      this.#mudar(a.doc, h, () => a.doc.y.getMap<Y.Map<unknown>>('cenas').delete(id), false);
      this.#refazerHistoria(h);

      await this.#fecharDoc(antigoDocCena);
      await this.#d.armazem.apagarDocumento(antigoDocCena).catch(() => undefined);
      if (h.comentariosDocs.has(antigoDocCom)) {
        h.comentariosDocs.delete(antigoDocCom);
        await this.#fecharDoc(antigoDocCom);
      }
      await this.#d.armazem.apagarDocumento(antigoDocCom).catch(() => undefined);
      if (estreita) {
        for (const d of docsComComentarios([antigoDocCena, ...velhos])) await this.#d.apagarDoc?.(h.espaco.nome, d).catch(() => false);
      }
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

  /** A folha fechou a cena: guarda a versão de "ao sair" (se mudou) e solta o documento. */
  async fecharCena(id: string): Promise<void> {
    await this.sairDaCena(id).catch(() => undefined);
    const a = await this.#achar('cenas', id);
    if (!a) return;
    const doc = docDaCena(id, a.m);
    const n = (this.#presas.get(doc) ?? 0) - 1;
    if (n > 0) this.#presas.set(doc, n);
    else this.#presas.delete(doc);
    this.#podar();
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
    for (const e of this.#entradas()) {
      if (e.m.get('apagado') === true) continue;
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
   * compartilhadas por outras pessoas ficam só no armazém da conta.
   */
  async lerTudo(o?: { readonly soDaPessoa?: boolean }): Promise<Map<string, Lido>> {
    this.#pronto();
    const saida = new Map<string, Lido>();
    const por = (colecao: Colecao, entidade: Entidade<Colecao>, m: Y.Map<unknown>) => {
      if (saida.has(entidade.id)) throw new ErroEscrita('invalido'); // o mesmo id em dois lugares: duplicou
      saida.set(entidade.id, { colecao, entidade, versoes: versoesDoItem(m) });
    };
    for (const e of this.#entradas()) {
      if (o?.soDaPessoa && e.dono !== this.pessoa) continue;
      const h = await this.#historia(e.id);
      por('historias', entidadeDoItem('historias', e.id, this.#ficha(h), this.dono), this.#ficha(h));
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
   * `docAnterior` e grava bases na época `e1`. RA-2/S1: antes de copiar, baixa a história (o que outro aparelho do dono
   * escreveu e subiu); sem conseguir, `sem-rede` e nada muda. Os docs antigos da época 0 saem deste aparelho, mas na
   * nuvem só 30 dias depois (`#limparAnteriores`).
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

    const docsAntigos: string[] = [];
    const novosDocs: Documento[] = [h.doc];
    let sobras: string[] = [];
    if (!this.#ehV2(h)) {
      // RA-2/B2: os ids escolhidos ficam no `meta` (`preparando`) ANTES de nascer qualquer documento; se o app cai no meio, a
      // próxima vez reaproveita os mesmos, e nada fica solto no armazém nem na ponte
      const antes = lerPreparo(h.doc.y.getMap<unknown>('meta').get('preparando'));
      const prep = montarPreparo(h.doc.y, antes);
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
        if (!(m instanceof Y.Map)) continue;
        const oldDoc = docDaCena(cenaId, m);
        docsAntigos.push(oldDoc);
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
            n.set('docAnterior', oldDoc);
            n.set('_tAnterior', marcaDoTexto(texto));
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
    this.#refazerHistoria(h);
    if (this.#ligada === h.id) {
      const l = this.#ligacoes.get(h.espaco.nome);
      if (l) await l.sinc.abrirEspaco(h.espaco.nome, async () => this.#docsDaHistoria(h), h.espaco.sal).catch(() => undefined);
    }
    if (this.#comRede || this.#d.nuvem) {
      await this.#visitarHistoria(h.id, ['subir']).catch(() => false);
    }
    // RA-2/S1: daqui sim (o texto já está na cópia); da nuvem, só na limpeza dos 30 dias, para que nenhum aparelho do dono
    // perca o que mandou para o documento antigo antes de saber do `formato: 2`
    for (const oldDoc of docsAntigos) {
      await this.#fecharDoc(oldDoc);
      await this.#d.armazem.apagarDocumento(oldDoc).catch(() => undefined);
    }
    // RA-2/B2: o que a vez de antes escolheu e não serve mais (a cena que mudou de capítulo no meio) sai do aparelho e da nuvem
    for (const d of sobras) {
      for (const [capId, cd] of h.capDocs) if (cd.id === d) h.capDocs.delete(capId);
      await this.#fecharDoc(d);
      await this.#d.armazem.apagarDocumento(d).catch(() => undefined);
      if (this.#d.apagarDoc && (this.#comRede || this.#d.nuvem)) await this.#d.apagarDoc(h.espaco.nome, d).catch(() => false);
    }
    this.#tocarResumo(h.id);
    this.#avisarMembros(h.id);
  }

  /**
   * RA-2/S1 e S2: 30 dias depois do compartilhar (`meta.compartilhadaEm`) ou de mover a cena (`_anteriorEm`), um aparelho do
   * dono apaga da nuvem o documento antigo da cena (`docAnterior`, os `_anterioresVelhos` e os comentários deles) e marca o
   * item com `_anteriorLimpo`. O `docAnterior` continua no item: quem volta depois disso ainda reconcilia o que tem no aparelho.
   */
  async #limparAnteriores(h: HistoriaNaMemoria): Promise<void> {
    if (h.dono !== this.pessoa || !this.#d.apagarDoc || !(this.#comRede || this.#d.nuvem)) return;
    const desde = h.doc.y.getMap<unknown>('meta').get('compartilhadaEm');
    const agora = this.#agora();
    for (const contDoc of [h.planDoc, ...h.capDocs.values()]) {
      if (!contDoc?.podeEscrever) continue;
      for (const [, m] of [...contDoc.y.getMap<Y.Map<unknown>>('cenas').entries()]) {
        if (!(m instanceof Y.Map) || m.get('_anteriorLimpo') === true) continue;
        const old = m.get('docAnterior');
        if (typeof old !== 'string' || !ehDocDeCena(old)) continue;
        const marcado = m.get('_anteriorEm');
        const em = typeof marcado === 'number' ? marcado : desde;
        if (typeof em !== 'number' || agora - em < 30 * DIA) continue;
        let todos = true;
        for (const d of docsComComentarios([old, ...docsDaLista(m.get('_anterioresVelhos'))])) {
          if (this.#fechado) return;
          if (!(await this.#d.apagarDoc(h.espaco.nome, d).catch(() => false))) todos = false;
        }
        if (todos && !this.#fechado) {
          this.#mudar(contDoc, h, () => {
            m.set('_anteriorLimpo', true);
            m.delete('_anterioresVelhos');
          }, false);
        }
      }
    }
  }

  /**
   * Reconcilia o que este aparelho escreveu no documento antigo de uma cena (`docAnterior`) sem saber que ela mudou de
   * documento: no compartilhar (a história virou `formato: 2`, RA-2/S1) ou ao mover de capítulo (RA-2/S2). Vale para
   * qualquer membro que escreve (não só o dono). O texto entra na cena se ninguém mexeu nela depois (senão vira cópia de
   * conflito); os comentários e as respostas que faltam vão para os comentários novos. O antigo só sai do aparelho
   * quando tudo isso entrou; sem permissão para escrever, fica.
   */
  async #reconciliarFormato2(h: HistoriaNaMemoria): Promise<void> {
    if (!this.#ehV2(h) || this.#fechado) return;
    if (h.reconciliando) {
      h.reconciliarDeNovo = true;
      return;
    }
    h.reconciliando = true;
    try {
      do {
        h.reconciliarDeNovo = false;
        await this.#levarMapasX8(h).catch(() => undefined);
        const docs: Array<{ doc: Documento; capId: string | null }> = [];
        if (h.planDoc) docs.push({ doc: h.planDoc, capId: null });
        for (const [capId, capDoc] of h.capDocs) docs.push({ doc: capDoc, capId });
        for (const { doc: contDoc, capId } of docs) {
          for (const [cenaId, m] of [...contDoc.y.getMap<Y.Map<unknown>>('cenas').entries()]) {
            if (this.#fechado) return;
            if (!(m instanceof Y.Map)) continue;
            const oldDoc = m.get('docAnterior');
            if (typeof oldDoc !== 'string' || !ehDocDeCena(oldDoc) || oldDoc === docDaCena(cenaId, m)) continue;
            await this.#reconciliarCena(h, contDoc, capId, cenaId, m, oldDoc).catch(() => undefined);
          }
        }
        await this.#limparAnteriores(h).catch(() => undefined);
      } while (h.reconciliarDeNovo && !this.#fechado);
    } finally {
      h.reconciliando = false;
    }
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
   * como `docAnterior` (o texto vem pela reconciliação, no aparelho que o tem). Os ids novos saem do id do item, iguais em
   * todo aparelho do dono, que podem fazer isto ao mesmo tempo. Limite: a mudança num item que já existia antes do
   * compartilhar (título, resumo, estado) caiu num mapa apagado, e o Yjs a descarta; o texto dela volta pelo `docAnterior`.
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
      if (m.get('apagado') === true) {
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
      if (m instanceof Y.Map && m.get('apagado') !== true) {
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
            n.set('docAnterior', antigo);
            n.set('_tAnterior', marcaDoTexto(''));
            n.set('_anteriorEm', this.#agora());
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

  async #reconciliarCena(h: HistoriaNaMemoria, contDoc: Documento, capId: string | null, cenaId: string, m: Y.Map<unknown>, oldDoc: string): Promise<void> {
    const pedOld = await this.#d.armazem.pedacos(oldDoc);
    const oldCom = ehDocDeCapitulo(oldDoc) || ehDocDePlanejamento(oldDoc) ? docDeComentarios(oldDoc) : null;
    const pedOldCom = oldCom ? await this.#d.armazem.pedacos(oldCom) : [];
    if (pedOld.length === 0 && pedOldCom.length === 0) return;
    const newDocId = docDaCena(cenaId, m);
    const baseT = typeof m.get('_tAnterior') === 'string' ? (m.get('_tAnterior') as string) : '';
    const aberto = this.#abertos.get(newDocId);
    const chegou = (await this.#d.armazem.pedacos(newDocId)).length > 0 || (aberto !== undefined && textoDe(aberto.doc) !== '');
    // o documento novo ainda não chegou: espera (a não ser que a cena estivesse vazia)
    if (!chegou && baseT !== marcaDoTexto('')) return;

    const yOld = new Y.Doc();
    try {
      for (const p of pedOld) Y.applyUpdate(yOld, p.bytes);
      let textoFeito = true;
      if (pedOld.length > 0) {
        const localTexto = bemFormado(textoDe(yOld));
        if (marcaDoTexto(localTexto) !== baseT) {
          const docNew = await this.#docDaCena(h, cenaId, m);
          const atual = textoDe(docNew);
          if (localTexto === atual) {
            // já está lá
          } else if (marcaDoTexto(atual) === baseT) {
            if (docNew.podeEscrever && contDoc.podeEscrever) {
              // W1: a cena rica que chega a um documento ainda vazio vai rica (o `#levarMapasX8` deixa o novo vazio)
              if (cenaRica(yOld) && !cenaRica(docNew) && docNew.y.getText('texto').length === 0) levarTexto(yOld, docNew);
              else mudarTexto(docNew, localTexto);
              docNew.semVersaoDoQueMudou();
              const palavras = palavrasDe(docNew);
              const ficou = textoDe(docNew);
              const rica = cenaRica(docNew);
              this.#mudar(contDoc, h, () => {
                const v = this.#carimbo(m);
                gravarNoItem(m, { palavras }, v);
                m.set('_t', marcaDoTexto(ficou));
                if (rica && !itemRico(m)) m.set(FORMATO_DO_ITEM, FORMATO_RICO);
                porVersoes(m, { texto: v });
              });
            } else textoFeito = false;
          } else if (localTexto.trim() !== '') {
            textoFeito = await this.#copiaDoAnterior(h, contDoc, capId, cenaId, m, localTexto);
          }
        }
      }

      let comFeito = true;
      if (pedOldCom.length > 0) {
        const yOldCom = new Y.Doc();
        try {
          for (const p of pedOldCom) Y.applyUpdate(yOldCom, p.bytes);
          const fios = lerFios(yOldCom, cenaId, this.#conferencia(h, docDeComentarios(oldDoc), oldDoc));
          if (fios.length > 0) {
            const papel = this.#papelEm(h, docDeComentarios(newDocId));
            if (papel === null || !PAPEIS_QUE_COMENTAM.has(papel)) comFeito = false;
            else {
              const docNew = await this.#docDaCena(h, cenaId, m);
              const newCom = await this.#abrirDocComentarios(h, cenaId, newDocId);
              if (newCom.podeEscrever) this.#copiarFios(newCom, yOldCom, fios, yOld, docNew.y);
              else comFeito = this.#faltamFios(newCom, fios).length === 0;
            }
          }
        } finally {
          yOldCom.destroy();
        }
      }

      if (textoFeito && comFeito) {
        await this.#fecharDoc(oldDoc);
        await this.#d.armazem.apagarDocumento(oldDoc).catch(() => undefined);
        if (oldCom) {
          if (h.comentariosDocs.has(oldCom)) {
            h.comentariosDocs.delete(oldCom);
            await this.#fecharDoc(oldCom);
          }
          await this.#d.armazem.apagarDocumento(oldCom).catch(() => undefined);
        }
      }
    } finally {
      yOld.destroy();
    }
  }

  /** O texto deste aparelho no documento antigo, quando a cena também mudou depois: vira cópia de conflito (ao lado dela). */
  async #copiaDoAnterior(h: HistoriaNaMemoria, contDoc: Documento, capId: string | null, cenaId: string, m: Y.Map<unknown>, localTexto: string): Promise<boolean> {
    const cena = entidadeDoItem('cenas', cenaId, m, this.dono, localTexto);
    const ts = versoesDoItem(m)['texto'] ?? this.#carimbo(m);
    const perdedor: Registro = {
      id: cenaId,
      colecao: 'cenas',
      versao: ts,
      apagado: false,
      dados: { ...this.#camposDaCena(cena), capitulo: capId, texto: localTexto, _v: { ...versoesDoItem(m), texto: ts } },
    };
    const copia = copiaDeConflito(perdedor);
    if (contDoc.y.getMap<Y.Map<unknown>>('cenas').has(copia.id)) return true;
    try {
      await this.#gravarCenaNova(h, copia.id, { ...padroes('cenas'), ...copia.dados, capitulo: capId, apagado: false } as Dados, localTexto, copia.versao, versoesDe(copia.dados));
      return true;
    } catch {
      return false;
    }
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
  // vez, o `doc` novo, o `_formato: 2`, a conversão (`_rico`: o de antes, as marcas e o `vetor`) e a tentativa (`_conv.<doc>`).
  // Quem converte: só quem escreve na cena, com ela em dia com a nuvem (até 3 s). Quando: a cena aberta, na hora (`abrirCena`),
  // e a história inteira em segundo plano quando alguém que escreve a abre (`ligarHistoria`, uma cena de cada vez). Depois,
  // em todo aparelho (com ou sem `rico`), `#reconciliarRicas`: o que este aparelho escreveu no documento de antes sem saber
  // (pelo `vetor`), a conversão que perdeu (dois aparelhos ao mesmo tempo) e o que um app antigo escreveu em volta do aviso.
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
    this.#foraDoAparelho.add(doc);
  }

  /** Tira um documento deste aparelho e da nuvem (o documento novo de uma conversão desistida, a tentativa que perdeu). */
  async #tirarDeTodoLugar(h: HistoriaNaMemoria, doc: string): Promise<void> {
    await this.#tirarDoAparelho(h, doc);
    if (this.#d.apagarDoc && (this.#comRede || this.#d.nuvem)) await this.#d.apagarDoc(h.espaco.nome, doc).catch(() => false);
  }

  async #tentarConverter(id: string): Promise<SituacaoDaConversao> {
    if (this.#d.rico !== true || this.#fechado) return 'desligada';
    const a = await this.#achar('cenas', id);
    if (!a?.h) return 'espera';
    const h = a.h;
    if (itemRico(a.m)) return 'rica';
    if (!a.doc.podeEscrever) return 'sem-permissao';
    const antigo = docDaCena(id, a.m);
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

    const vetorDoAntigo = vetorDe(velho.y);
    const novoId = docNovoDaCenaComo(antigo, idDeDocumento());
    const novoCom = comAntigo ? docDeComentarios(novoId) : null;
    const desistir = async (): Promise<void> => {
      for (const d of novoCom ? [novoId, novoCom] : [novoId]) await this.#tirarDeTodoLugar(h, d);
    };
    let ficou = '';
    let vetorNovo = '';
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
      vetorNovo = vetorDe(novo.y);

      // a troca no item, se a cena ainda é a de antes (senão, outro aparelho converteu, ou alguém escreveu no meio)
      const c = await this.#achar('cenas', id);
      if (!c?.h || c.h !== h || itemRico(c.m) || docDaCena(id, c.m) !== antigo || !c.doc.podeEscrever || textoDe(velho) !== texto || this.#presas.has(antigo)) {
        await desistir();
        return c && itemRico(c.m) ? 'rica' : 'espera';
      }
      const agora = this.#agora();
      const tAntes = marcaDoTexto(texto);
      const tNovo = marcaDoTexto(ficou);
      const conversao: ConversaoDaCena = { doc: novoId, de: antigo, t: tAntes, vetor: vetorDoAntigo, tNovo, em: agora };
      const palavras = palavrasDe(novo);
      this.#mudar(
        c.doc,
        h,
        () => {
          const m = c.m;
          m.set(TENTATIVA_DO_ITEM + novoId, { vetor: vetorNovo, tNovo, em: agora });
          m.set(CONVERSAO_DO_ITEM, { ...conversao });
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
    // o de antes sai deste aparelho; na nuvem fica 30 dias (quem escreveu nele sem internet ainda reconcilia)
    await this.#tirarDoAparelho(h, antigo);
    if (comAntigo) await this.#tirarDoAparelho(h, comAntigo);
    return 'convertida';
  }

  /** Os itens de cena de uma história que estão na memória (o mapa da X8, ou o planejamento e os capítulos abertos). */
  #itensDeCena(h: HistoriaNaMemoria): Array<{ readonly contDoc: Documento; readonly cenaId: string; readonly m: Y.Map<unknown> }> {
    const saida: Array<{ contDoc: Documento; cenaId: string; m: Y.Map<unknown> }> = [];
    const conts = this.#ehV2(h) ? [...(h.planDoc ? [h.planDoc] : []), ...h.capDocs.values()] : [h.doc];
    for (const contDoc of conts) {
      for (const [cenaId, m] of contDoc.y.getMap<Y.Map<unknown>>('cenas').entries()) if (m instanceof Y.Map) saida.push({ contDoc, cenaId, m });
    }
    return saida;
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
      await this.#reconciliarRicas(h).catch(() => undefined);
      return { convertidas, ricas, faltam, grandes };
    })().finally(() => (h.convertendo = null));
    h.convertendo = p;
    return p;
  }

  /** A reconciliação das cenas ricas (W2) de uma história: roda de novo no fim se pediram enquanto rodava. */
  #reconciliarRicas(h: HistoriaNaMemoria): Promise<void> {
    if (this.#fechado) return Promise.resolve();
    if (h.ricas) {
      h.ricasDeNovo = true;
      return h.ricas;
    }
    const p = (async () => {
      do {
        h.ricasDeNovo = false;
        await this.#reconciliarRicasUmaVez(h).catch(() => undefined);
      } while (h.ricasDeNovo && !this.#fechado);
    })().finally(() => (h.ricas = null));
    h.ricas = p;
    return p;
  }

  async #reconciliarRicasUmaVez(h: HistoriaNaMemoria): Promise<void> {
    const itens = this.#itensDeCena(h).filter((x) => itemRico(x.m) || lerConversao(x.m) !== null || tentativasDe(x.m).length > 0);
    if (itens.length === 0) return;
    let noAparelho: Set<string> | null = null;
    const tem = async (doc: string): Promise<boolean> => {
      if (this.#abertos.has(doc)) return true;
      if (this.#foraDoAparelho.has(doc)) return false;
      noAparelho ??= new Set((await this.#d.armazem.documentos().catch(() => [])).map((i) => i.id));
      if (noAparelho.has(doc)) return true;
      this.#foraDoAparelho.add(doc);
      return false;
    };
    for (const { contDoc, cenaId, m } of itens) {
      if (this.#fechado) return;
      const conv = lerConversao(m);
      if (conv && conv.de !== docDaCena(cenaId, m)) {
        const comDe = ehDocDeCapitulo(conv.de) || ehDocDePlanejamento(conv.de) ? docDeComentarios(conv.de) : null;
        if ((await tem(conv.de)) || (comDe !== null && (await tem(comDe)))) await this.#reconciliarAntesDoRico(h, cenaId, conv).catch(() => undefined);
      }
      for (const t of tentativasDe(m)) {
        if (this.#fechado) return;
        if (t.doc !== docDaCena(cenaId, m) && (await tem(t.doc))) await this.#resolverTentativa(h, cenaId, t).catch(() => undefined);
      }
      if (itemRico(m)) {
        const aberto = this.#abertos.get(docDaCena(cenaId, m));
        if (aberto && escritoEmVoltaDoAviso(aberto.doc.y) !== null) await this.#guardarOQueOAppAntigoEscreveu(h, cenaId, aberto.doc).catch(() => undefined);
      }
      void contDoc;
    }
    await this.#limparConversoes(h).catch(() => undefined);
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
   * Leva para a cena um texto que este aparelho tem num documento que saiu dela: entra na cena se `pode(docDaCena)` (ninguém
   * mexeu na cena de um jeito que o texto apagaria); senão, vira cópia de conflito ao lado dela. `rico`: o mesmo texto já rico
   * (vai sem passar pelo Markdown). Devolve se terminou (`false`: tentar de novo depois, com a cena em dia).
   */
  async #levarParaACena(h: HistoriaNaMemoria, cenaId: string, texto: string, rico: Y.Doc | null, pode: (doc: Documento) => boolean): Promise<boolean> {
    const a = await this.#achar('cenas', cenaId);
    if (!a?.h) return true;
    const doc = await this.#docDaCena(h, cenaId, a.m);
    if (!(await this.#emDiaParaConverter(h, [doc.id]))) return false;
    const b = await this.#achar('cenas', cenaId);
    if (!b?.h || docDaCena(cenaId, b.m) !== doc.id) return false;
    // a cena rica que ainda não chegou a este aparelho (quem converteu ainda não subiu o documento): espera por ela (o
    // observador do texto chama a reconciliação de novo quando chegar), em vez de comparar com um documento vazio
    if (itemRico(b.m) && !cenaRica(doc)) return false;
    const atual = textoDe(doc);
    if (atual === textoNormalizado(texto, cenaRica(doc))) return true;
    if (pode(doc) && doc.podeEscrever && b.doc.podeEscrever) {
      if (rico && cenaRica(rico) && cenaRica(doc)) doc.mudar(() => gravarRico(doc.y, lerRico(rico)));
      else mudarTexto(doc, texto);
      const palavras = palavrasDe(doc);
      const ficou = textoDe(doc);
      this.#mudar(b.doc, h, () => {
        const v = this.#carimbo(b.m);
        gravarNoItem(b.m, { palavras }, v);
        b.m.set('_t', marcaDoTexto(ficou));
        porVersoes(b.m, { texto: v });
      });
      return true;
    }
    if (texto.trim() === '') return true;
    return this.#copiaDeTexto(h, b.doc, cenaId, b.m, texto);
  }

  /**
   * Uma cópia de conflito da cena com `texto` (ao lado dela). Com versão nova (não colide com outra cópia da mesma cena); a
   * cópia com o mesmo texto que já existe não se repete (a reconciliação que roda de novo depois de cair no meio).
   */
  async #copiaDeTexto(h: HistoriaNaMemoria, contDoc: Documento, cenaId: string, m: Y.Map<unknown>, texto: string): Promise<boolean> {
    const rico = this.#d.rico === true;
    const alvo = textoNormalizado(texto, rico);
    for (const [id, x] of contDoc.y.getMap<Y.Map<unknown>>('cenas').entries()) {
      if (x instanceof Y.Map && x.get('conflito_de') === cenaId && x.get('apagado') !== true) {
        const t = await this.#texto(h, id, x).catch(() => null);
        if (t !== null && textoNormalizado(t, rico) === alvo) return true;
      }
    }
    const capId = typeof m.get('capitulo') === 'string' ? (m.get('capitulo') as string) : null;
    const cena = entidadeDoItem('cenas', cenaId, m, this.dono, texto);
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

  /**
   * Este aparelho tem o documento de antes de uma cena que outro converteu (escreveu nele sem internet, ou não chegou a saber
   * da conversão). Pelo `vetor` da conversão: o que ele tem além do que a conversão viu entra na cena se ele tem também tudo o
   * que ela viu e ninguém mexeu na cena rica desde então; senão, vira cópia de conflito. Os comentários que faltam vão para os
   * da cena. Só depois disso o de antes sai do aparelho.
   */
  async #reconciliarAntesDoRico(h: HistoriaNaMemoria, cenaId: string, conv: ConversaoDaCena): Promise<void> {
    if (this.#presas.has(conv.de)) return; // a folha de antes ainda está nele
    const comDe = ehDocDeCapitulo(conv.de) || ehDocDePlanejamento(conv.de) ? docDeComentarios(conv.de) : null;
    const velho = await this.#yDoAparelho(conv.de);
    try {
      let textoFeito = true;
      if (velho) {
        const cmp = compararComVetor(velho.y, conv.vetor);
        const local = bemFormado(textoDe(velho.y));
        if (cmp.alem && marcaDoTexto(local) !== conv.t) {
          textoFeito = await this.#levarParaACena(h, cenaId, local, null, (doc) => !cmp.falta && marcaDoTexto(textoDe(doc)) === conv.tNovo);
        }
      }
      let comFeito = true;
      if (comDe) {
        const velhoCom = await this.#yDoAparelho(comDe);
        if (velhoCom) {
          try {
            comFeito = await this.#levarFios(h, cenaId, velhoCom.y, comDe, conv.de, velho?.y ?? null);
          } finally {
            velhoCom.fim();
          }
        }
      }
      if (!textoFeito || !comFeito) return;
    } finally {
      velho?.fim();
    }
    await this.#tirarDoAparelho(h, conv.de);
    if (comDe) await this.#tirarDoAparelho(h, comDe);
  }

  /** Os fios (e as respostas) de um documento de comentários que saiu que faltam nos da cena. Devolve se terminou. */
  async #levarFios(h: HistoriaNaMemoria, cenaId: string, yCom: Y.Doc, docCom: string, docCenaDeles: string, yCenaDeles: Y.Doc | null): Promise<boolean> {
    const fios = lerFios(yCom, cenaId, this.#conferencia(h, docCom, docCenaDeles));
    if (fios.length === 0) return true;
    const a = await this.#achar('cenas', cenaId);
    if (!a?.h) return true;
    const docAtual = docDaCena(cenaId, a.m);
    const papel = this.#papelEm(h, docDeComentarios(docAtual));
    if (papel === null || !PAPEIS_QUE_COMENTAM.has(papel)) return false;
    const cenaAtual = await this.#docDaCena(h, cenaId, a.m);
    const com = await this.#abrirDocComentarios(h, cenaId, docAtual);
    if (!com.podeEscrever) return this.#faltamFios(com, fios).length === 0;
    const yCena = yCenaDeles ?? new Y.Doc();
    try {
      this.#copiarFios(com, yCom, fios, yCena, cenaAtual.y);
    } finally {
      if (!yCenaDeles) yCena.destroy();
    }
    return true;
  }

  /**
   * Uma conversão que perdeu (dois aparelhos converteram a mesma cena ao mesmo tempo; o item ficou com a outra), e este
   * aparelho tem o documento dela. Se tem o mesmo texto da cena, ou nada além do que a conversão pôs (partindo do mesmo texto
   * de antes), sai. Se alguém escreveu nela e ninguém mexeu na que ficou (as duas partindo do mesmo texto), o escrito entra na
   * que ficou. Senão, vira cópia de conflito. Depois sai deste aparelho e da nuvem (com os comentários, que vão para a cena).
   */
  async #resolverTentativa(h: HistoriaNaMemoria, cenaId: string, t: TentativaDeConversao): Promise<void> {
    if (this.#presas.has(t.doc)) return;
    const a = await this.#achar('cenas', cenaId);
    if (!a?.h || docDaCena(cenaId, a.m) === t.doc) return;
    const perdeu = await this.#yDoAparelho(t.doc);
    if (!perdeu) return;
    try {
      const vencedor = docDaCena(cenaId, a.m);
      const tVencedor = tentativasDe(a.m).find((x) => x.doc === vencedor);
      // as duas partiram do mesmo texto de antes (a marca do texto logo depois de convertido)
      const mesmoComeco = t.tNovo !== undefined && t.tNovo === tVencedor?.tNovo;
      const texto = textoDe(perdeu.y);
      const semNada = !compararComVetor(perdeu.y, t.vetor).alem;
      let feito = true;
      if (!(semNada && mesmoComeco)) {
        feito = await this.#levarParaACena(h, cenaId, texto, perdeu.y, (doc) => mesmoComeco && tVencedor !== undefined && !compararComVetor(doc.y, tVencedor.vetor).alem);
      }
      const comDela = ehDocDeCapitulo(t.doc) || ehDocDePlanejamento(t.doc) ? docDeComentarios(t.doc) : null;
      if (comDela) {
        const yCom = await this.#yDoAparelho(comDela);
        if (yCom) {
          try {
            if (!(await this.#levarFios(h, cenaId, yCom.y, comDela, t.doc, perdeu.y))) feito = false;
          } finally {
            yCom.fim();
          }
        }
      }
      if (!feito) return;
    } finally {
      perdeu.fim();
    }
    await this.#tirarDeTodoLugar(h, t.doc);
    const comDela = ehDocDeCapitulo(t.doc) || ehDocDePlanejamento(t.doc) ? docDeComentarios(t.doc) : null;
    if (comDela) await this.#tirarDeTodoLugar(h, comDela);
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
    if (escrito !== '' && !(await this.#copiaDeTexto(h, a.doc, cenaId, a.m, escrito))) return;
    doc.mudar(() => reporAviso(doc.y, this.#d.avisoDaCenaRica));
  }

  /**
   * Um aparelho do dono, 30 dias depois da conversão, tira da nuvem o documento de antes (e os comentários dele) e marca a
   * conversão `limpo`; 90 dias depois, as tentativas que perderam saem do item (como o `vetor` das notas convertidas).
   */
  async #limparConversoes(h: HistoriaNaMemoria): Promise<void> {
    if (h.dono !== this.pessoa || this.#fechado) return;
    const agora = this.#agora();
    for (const { contDoc, cenaId, m } of this.#itensDeCena(h)) {
      if (this.#fechado || !contDoc.podeEscrever) return;
      const conv = lerConversao(m);
      if (conv && !conv.limpo && agora - conv.em >= 30 * DIA && this.#d.apagarDoc && (this.#comRede || this.#d.nuvem)) {
        const comDe = ehDocDeCapitulo(conv.de) || ehDocDePlanejamento(conv.de) ? docDeComentarios(conv.de) : null;
        let todos = true;
        for (const d of comDe ? [conv.de, comDe] : [conv.de]) if (!(await this.#d.apagarDoc(h.espaco.nome, d).catch(() => false))) todos = false;
        if (todos && !this.#fechado && lerConversao(m)?.doc === conv.doc) this.#mudar(contDoc, h, () => m.set(CONVERSAO_DO_ITEM, { ...conv, limpo: true }), false);
      }
      const velhas = tentativasDe(m).filter((t) => t.doc !== docDaCena(cenaId, m) && agora - t.em >= 90 * DIA);
      if (velhas.length > 0) this.#mudar(contDoc, h, () => velhas.forEach((t) => m.delete(TENTATIVA_DO_ITEM + t.doc)), false);
    }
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
    for (const e of this.#entradas()) {
      if (e.m.get('apagado') === true) continue;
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
      .filter(({ esq, escondido }) => {
        const doc = esq.get('doc');
        return !escondido && esq.get('linha') === true && esq.get('apagado') !== true && typeof doc === 'string' && ehDocDeCapitulo(doc) && !this.#podeVer(h, doc);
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
      this.#ehV2(h) && this.#esqueleto(h).some(({ esq }) => esq.get('apagado') !== true && typeof esq.get('doc') === 'string' && !this.#podeVer(h, esq.get('doc') as string));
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
    // o editor deixou de existir (B7): na lista que já tem o campo novo, o convite dele é o do coautor
    const papel = o.papel === 'editor' && h.estado!.comArvore ? 'escritor' : o.papel;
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
        const novo = papel === 'editor' && s?.comArvore ? 'escritor' : papel;
        if (!s || !m || !m.escopos || m.papel === novo) return null;
        const escopos = novo === 'admin' ? ['*'] : m.escopos;
        const chaves = novo === 'admin' ? entregasParaEscopos(s, this.#declaracoes(h), this.#d.geracoes(), pessoa, escopos, { eu: this.pessoa, papel: novo }) : [];
        return { pessoa: publicasParaJson(m.publicas), papel: novo, escopos, chaves };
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
    if ((this.#comRede || this.#d.nuvem) && !(await this.#visitarHistoria(h.id, ['subir'], undefined, undefined, [docDoEscondido(tag)]).catch(() => false))) {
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

    const docsParaApagar = new Set<string>([h.doc.id, docDeConversa(h.doc.id)]);
    const planId = this.#docDoPlanejamento(h);
    if (planId) docsParaApagar.add(planId);
    for (const d of this.#docsDaHistoria(h)) docsParaApagar.add(d);
    for (const d of h.comentariosDocs.keys()) docsParaApagar.add(d);
    for (const d of h.capDocs.values()) docsParaApagar.add(d.id);
    for (const d of h.escondidos.values()) docsParaApagar.add(d.id);

    if (this.#ligada === historiaId) this.#ligada = null;
    await this.#desligar(this.#ligacoes.get(h.espaco.nome) ?? null);
    await this.#soltarHistoria(historiaId);

    this.estante.mudar(() => {
      this.#resumos.delete(historiaId);
      this.#migradasDe(this.#tentativa)?.delete(historiaId);
    });
    await this.estante.descarregar().catch(() => undefined);
    this.#d.guardado?.gravar(LISTA + h.espaco.nome, null);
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
          docs.push({ tipo: 'cena', doc: dc, itemId: id, titulo: tit, registros: await this.#d.armazem.registros(dc) });
          const dcom = docDeComentarios(dc);
          const pCom = this.#papelEm(h, dcom);
          if (pCom && PAPEIS_QUE_COMENTAM.has(pCom)) {
            const regs = await this.#d.armazem.registros(dcom);
            if (regs.length) docs.push({ tipo: 'comentarios', doc: dcom, itemId: id, titulo: tit, registros: regs });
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
          docs.push({ tipo: 'cena', doc: dc, itemId: id, titulo: tit, registros: await this.#d.armazem.registros(dc) });
          const dcom = docDeComentarios(dc);
          const pCom = this.#papelEm(h, dcom);
          if (pCom && PAPEIS_QUE_COMENTAM.has(pCom)) {
            const regs = await this.#d.armazem.registros(dcom);
            if (regs.length) docs.push({ tipo: 'comentarios', doc: dcom, itemId: id, titulo: tit, registros: regs });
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
        docs.push({ tipo: 'cena', doc: dc, itemId: id, titulo: tit, registros: await this.#d.armazem.registros(dc) });
      }
    }

    return agruparAlteracoes({
      docs,
      registro: h.lista?.registro ?? [],
      aparelhos: h.lista?.aparelhos ?? [],
      nomes: h.lista?.nomes ?? {},
      eu: this.pessoa,
      conta: this.#d.porteiro,
      estado: h.estado,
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
