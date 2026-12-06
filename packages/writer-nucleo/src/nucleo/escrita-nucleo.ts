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
import { chaveiroDaPessoa, indiceDaPessoa, type Identidade } from '@ekfrase/identidade';
import { chaveiroDoEspaco, Documento, nomeDasAbas, Y, type Armazem as ArmazemDeDocs, type CanalDeAbas, type ConflitoDeAparelho, type Lider, type Porteiro, type Versao } from '@ekfrase/sincronia';
import { faltaAqui, nomeDoEspaco, novoEspaco, resumoDoArmazem, Sincronizador, TransporteAparelho, type Espaco, type EstadoDaRede, type Resumo, type Transporte } from '@ekfrase/transporte';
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
import { contarPalavras } from '../palavras.ts';
import { uuidv7 } from '../uuid.ts';
import {
  camposDoItem,
  docDaCena,
  entidadeDoItem,
  estadoDeTexto,
  gravarNoItem,
  marcaDoTexto,
  mudarTexto,
  novoItem,
  porVersoes,
  textoDe,
  textoDoEstado,
  TIPO_CENA,
  TIPO_ESTANTE,
  TIPO_HISTORIA,
  TIPO_IDEIAS_SOLTAS,
  versoesDoItem,
} from './itens.ts';
import type { LocalDoAparelho } from './local.ts';

const MINUTO = 60_000;
const DA_HISTORIA = ['capitulos', 'cenas', 'personagens'] as const;
const MAPAS_DA_HISTORIA = ['capitulos', 'cenas', 'personagens', 'ideias'] as const;
type MapaDaHistoria = (typeof MAPAS_DA_HISTORIA)[number];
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
}

export type CodigoDoNucleo = 'sem-geracao' | 'sem-migracao' | 'fechado';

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
}

/** O que uma tentativa montou. */
interface Resto {
  readonly historias: readonly Entrada[];
  readonly ideias: string | null;
}

interface HistoriaNaMemoria {
  readonly id: string;
  readonly doc: Documento;
  readonly espaco: Espaco;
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

/** Um UUID v4 (o id de um documento novo). */
export function idDeDocumento(): string {
  const b = randomBytes(16);
  b[6] = (b[6]! & 0x0f) | 0x40;
  b[8] = (b[8]! & 0x3f) | 0x80;
  const h = bytesToHex(b);
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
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
  readonly #recusados: Record<string, number>;
  #fronteira: DiagnosticoDoNucleo['fronteira'] = 'nao-consultada';
  #docsNaFronteira = 0;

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
    const recusados: Record<string, number> = {};
    const porteiro: Porteiro = {
      aparelho: (e) => {
        const r = d.porteiro.aparelho(e);
        if (!r.ok) recusados[r.erro] = (recusados[r.erro] ?? 0) + 1;
        return r;
      },
      papel: (p, docId) => d.porteiro.papel(p, docId),
    };
    const estante = await Documento.abrir({
      id: doc,
      tipo: TIPO_ESTANTE,
      armazem: d.armazem,
      identidade: d.identidade,
      chaveiro: chaveiroDaPessoa(doc, d.geracoes()),
      porteiro,
      canal: d.canal,
    });
    const w = new EscritaNoNucleo({ ...d, porteiro }, estante, { nome, sal }, recusados);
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
    const cada = this.#d.passeioACada ?? 10 * MINUTO;
    if (cada > 0 && this.#relogioDoPasseio === null && this.#comRede) {
      this.#relogioDoPasseio = setInterval(() => void this.passear().catch(() => undefined), cada);
      void this.passear().catch(() => undefined);
    }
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
    if (!ehEspaco(espaco) || nomeDoEspaco(this.pessoa, espaco.sal) !== espaco.nome || typeof doc !== 'string' || !UUID.test(doc)) return null;
    return { id, m, doc, espaco: { nome: espaco.nome, sal: espaco.sal } };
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

  /** O resumo da história na estante acompanha a ficha e as palavras (quem escreve atualiza; `mudou` = agora). */
  #tocarResumo(id: string, mudou = true): void {
    const e = this.#entrada(id);
    const h = this.#historias.get(id);
    if (!e || !h || !this.estante.podeEscrever || this.#fechado) return;
    const ficha = h.doc.y.getMap<unknown>('ficha');
    if (ficha.size === 0) return;
    let palavras = 0;
    for (const [, c] of h.doc.y.getMap<Y.Map<unknown>>('cenas').entries()) {
      if (c instanceof Y.Map && c.get('apagado') !== true && typeof c.get('palavras') === 'number') palavras += c.get('palavras') as number;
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
      const doc = await Documento.abrir({
        id: e.doc,
        tipo: TIPO_HISTORIA,
        armazem: this.#d.armazem,
        identidade: this.#d.identidade,
        chaveiro: chaveiroDoEspaco(e.doc, null, this.pessoa, this.#d.geracoes()),
        porteiro: this.#d.porteiro,
        canal: this.#d.canal,
      });
      const h: HistoriaNaMemoria = { id, doc, espaco: e.espaco };
      this.#historias.set(id, h);
      this.#abertos.set(doc.id, { doc, espaco: e.espaco.nome, cena: null, usado: Number.MAX_SAFE_INTEGER });
      this.#ligacoes.get(e.espaco.nome)?.vigiados.set(doc.id, this.#ligacoes.get(e.espaco.nome)!.sinc.vigiar(doc));
      this.#observarHistoria(h);
      return h;
    })().finally(() => this.#abrindoHistoria.delete(id));
    this.#abrindoHistoria.set(id, p);
    return p;
  }

  async #soltarHistoria(id: string): Promise<void> {
    const h = this.#historias.get(id);
    if (!h) return;
    this.#historias.delete(id);
    await this.#fecharDoc(h.doc.id);
  }

  #observarHistoria(h: HistoriaNaMemoria): void {
    const y = h.doc.y;
    const avisar = (ids: string[], tr: Y.Transaction) => {
      if (ids.length) this.#avisar({ origem: tr.local ? 'local' : 'servidor', ids });
    };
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
        }
        avisar([...ids], tr);
      });
    }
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
  #abrirDoc(id: string, tipo: string, espaco: string, chaveiro: ReturnType<typeof chaveiroDaPessoa>, cena: string | null, aoAbrir?: (doc: Documento) => void): Promise<Documento> {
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
        porteiro: this.#d.porteiro,
        canal: this.#d.canal,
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

  /** Onde mora a cena: a história e o item. */
  async #ondeEsta(colecao: MapaDaHistoria, id: string): Promise<{ h: HistoriaNaMemoria; m: Y.Map<unknown> } | null> {
    const procurar = (): { h: HistoriaNaMemoria; m: Y.Map<unknown> } | null => {
      for (const h of this.#historias.values()) {
        const m = h.doc.y.getMap<Y.Map<unknown>>(colecao).get(id);
        if (m instanceof Y.Map) return { h, m };
      }
      return null;
    };
    const achou = procurar();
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
    return this.#abrirDoc(doc, TIPO_CENA, h.espaco.nome, chaveiroDoEspaco(doc, null, this.pessoa, this.#d.geracoes()), id);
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

  /** Os documentos do espaço de uma história: ela e o texto de cada cena. */
  #docsDaHistoria(h: HistoriaNaMemoria): string[] {
    const ids = [h.doc.id];
    for (const [id, m] of h.doc.y.getMap<Y.Map<unknown>>('cenas').entries()) if (m instanceof Y.Map) ids.push(docDaCena(id, m));
    return ids;
  }

  async #paraReceberNaHistoria(h: HistoriaNaMemoria, doc: string): Promise<Documento | null> {
    if (doc === h.doc.id) return h.doc;
    if (this.#fechado) return null;
    for (const [id, m] of h.doc.y.getMap<Y.Map<unknown>>('cenas').entries()) {
      if (m instanceof Y.Map && docDaCena(id, m) === doc) return this.#docDaCena(h, id, m).catch(() => null);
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
      const h = this.#historias.get(antes);
      if (h) await this.#desligar(this.#ligacoes.get(h.espaco.nome) ?? null);
    }
    await this.#ligarDaHistoria(await this.#historia(id));
  }

  /** Nenhuma história aberta na tela. */
  async soltarHistoria(): Promise<void> {
    const antes = this.#ligada;
    this.#ligada = null;
    const h = antes ? this.#historias.get(antes) : undefined;
    if (h) await this.#desligar(this.#ligacoes.get(h.espaco.nome) ?? null);
  }

  /**
   * Este aparelho e a nuvem estão iguais num espaço? `subir`: a nuvem tem tudo o que este aparelho tem; `baixar`: este
   * aparelho tem tudo o que a nuvem tem. Sem `nuvem` nas dependências, sim (não há o que conferir); sem resposta, não.
   */
  async #emDia(espaco: Espaco, docs: readonly string[], sentido: 'subir' | 'baixar'): Promise<boolean> {
    if (!this.#d.nuvem) return true;
    const daEstante = espaco.nome === this.espacoDaEstante.nome;
    const nuvem = await this.#d.nuvem(espaco).catch(() => null);
    if (!nuvem) {
      if (daEstante) {
        this.#fronteira = 'sem-resposta';
        this.#docsNaFronteira = 0;
      }
      return false;
    }
    if (daEstante) {
      const n = Object.keys(nuvem.docs).length;
      this.#docsNaFronteira = n;
      this.#fronteira = n === 0 ? 'vazia' : 'ok';
    }
    const meu = await resumoDoArmazem(this.#d.armazem, docs);
    if (sentido === 'subir') return docs.every((d) => !meu.docs[d] || !faltaAqui(nuvem.docs[d], meu.docs[d]!));
    // só os documentos que valem (o de uma tentativa que caiu pode estar lá até alguém apagar); a lista cresce quando a
    // história chega com cenas novas, e a pergunta se repete
    return docs.every((d) => !nuvem.docs[d] || !faltaAqui(meu.docs[d], nuvem.docs[d]!));
  }

  async #esperarEmDia(espaco: Espaco, docs: () => readonly string[], sentidos: ReadonlyArray<'subir' | 'baixar'>, espera = this.#d.esperaDaNuvem ?? MINUTO, sinal?: AbortSignal): Promise<boolean> {
    const fim = this.#agoraReal() + espera;
    const cada = this.#d.perguntarACada ?? 500;
    for (;;) {
      if (sinal?.aborted) return false;
      await Promise.all([...this.#abertos.values()].filter((a) => a.espaco === espaco.nome).map((a) => a.doc.descarregar().catch(() => undefined)));
      if (sinal?.aborted) return false;
      let ok = true;
      for (const s of sentidos) if (!(await this.#emDia(espaco, docs(), s))) ok = false;
      if (ok) return true;
      if (this.#fechado || sinal?.aborted || this.#agoraReal() >= fim) return false;
      await dormirComSinal(cada, sinal);
    }
  }

  #agoraReal(): number {
    return Date.now();
  }

  /**
   * Visita o espaço de uma história que não está ligada (liga, espera ficar em dia com a nuvem nos dois sentidos, desliga).
   * Devolve se ficou em dia.
   */
  async #visitarHistoria(id: string, sentidos: ReadonlyArray<'subir' | 'baixar'> = ['subir', 'baixar'], espera?: number, sinal?: AbortSignal): Promise<boolean> {
    if (sinal?.aborted) return false;
    const h = await this.#historia(id).catch(() => null);
    if (!h || this.#fechado || sinal?.aborted) return false;
    const ja = this.#ligacoes.get(h.espaco.nome);
    if (ja) return this.#esperarEmDia(h.espaco, () => this.#docsDaHistoria(h), sentidos, espera, sinal);
    const l = await this.#ligarDaHistoria(h);
    try {
      return await this.#esperarEmDia(h.espaco, () => this.#docsDaHistoria(h), sentidos, espera, sinal);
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
      for (const e of this.#entradas()) {
        if (this.#fechado) return;
        if (this.#ligada === e.id) continue;
        await this.#visitarHistoria(e.id, ['subir', 'baixar'], 20_000).catch(() => false);
      }
    })().finally(() => (this.#passeando = null));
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
    for (const e of this.#entradas()) if (!(await this.#visitarHistoria(e.id, sentidos, o.espera, o.sinal))) faltam.push(e.id);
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
    await Promise.all([this.#passeando, this.#visitando].map((p) => p?.catch(() => undefined)));
    await Promise.all([...this.#abrindo.values(), ...this.#abrindoHistoria.values()].map((p) => p.catch(() => undefined)));
    for (const l of [...this.#ligacoes.values()]) await this.#desligar(l);
    for (const id of [...this.#abertos.keys()]) await this.#fecharDoc(id);
    this.#historias.clear();
    await this.estante.fechar().catch(() => undefined);
    this.#ouvintes.clear();
    this.#ouvintesDaRede.clear();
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

  async #entidade<C extends Colecao>(colecao: C, id: string, h: HistoriaNaMemoria | null, m: Y.Map<unknown>): Promise<Entidade<C>> {
    const texto = colecao === 'cenas' && h ? await this.#texto(h, id, m) : '';
    return entidadeDoItem(colecao, id, m, this.dono, texto);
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
  async #achar(colecao: Exclude<Colecao, 'historias'>, id: string): Promise<{ h: HistoriaNaMemoria | null; doc: Documento; m: Y.Map<unknown> } | null> {
    if (colecao === 'ideias') {
      const ideias = await this.#ideiasDoc();
      const m = ideias.y.getMap<Y.Map<unknown>>('ideias').get(id);
      if (m instanceof Y.Map) return { h: null, doc: ideias, m };
    }
    const onde = await this.#ondeEsta(colecao, id);
    return onde ? { h: onde.h, doc: onde.h.doc, m: onde.m } : null;
  }

  async #um<C extends Exclude<Colecao, 'historias'>>(colecao: C, id: string, comApagados = false): Promise<{ h: HistoriaNaMemoria | null; doc: Documento; m: Y.Map<unknown>; e: Entidade<C> }> {
    this.#pronto();
    const a = await this.#achar(colecao, id);
    if (!a) throw new ErroEscrita('nao-existe');
    const e = await this.#entidade(colecao, id, a.h, a.m);
    if (e.apagado && !comApagados) throw new ErroEscrita('nao-existe');
    return { ...a, e };
  }

  /** Os itens de um mapa de uma história (sem os apagados, a não ser que peça). */
  async #lista<C extends MapaDaHistoria>(colecao: C, h: HistoriaNaMemoria, comApagados = false, comTexto = true): Promise<Entidade<C>[]> {
    const saida: Entidade<C>[] = [];
    for (const [id, m] of h.doc.y.getMap<Y.Map<unknown>>(colecao).entries()) {
      if (!(m instanceof Y.Map) || (!comApagados && m.get('apagado') === true)) continue;
      saida.push(comTexto ? await this.#entidade(colecao, id, h, m) : entidadeDoItem(colecao, id, m, this.dono));
    }
    return saida;
  }

  /** Muda itens de um documento numa transação, e avisa a estante e a rede. */
  #mudar(doc: Documento, h: HistoriaNaMemoria | null, f: () => void, tocar = true): void {
    doc.mudar(f);
    if (h) {
      if (tocar) this.#tocarResumo(h.id);
      this.#agendarVisita(h.id);
    }
  }

  /** Traz de volta um item apagado. Uma história volta com tudo o que foi apagado junto com ela. */
  async restaurar(colecao: Colecao, id: string): Promise<void> {
    this.#pronto();
    if (colecao === 'historias') {
      const h = await this.#historia(id);
      const ficha = this.#ficha(h);
      if (ficha.get('apagado') !== true) return;
      const quando = versoesDoItem(ficha)['apagado'];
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
    const ficha = this.#ficha(h);
    this.#mudar(h.doc, h, () => void gravarNoItem(ficha, campos as Dados, this.#carimbo(ficha)));
    return this.#lerHistoria(id);
  }

  /** Apaga a história e, junto, os capítulos, as cenas e os personagens dela. As ideias ficam. */
  async apagarHistoria(id: string): Promise<void> {
    await this.#lerHistoria(id);
    const h = await this.#historia(id);
    const ficha = this.#ficha(h);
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

  async criarCapitulo(historia: string, campos: Omit<Partial<Campos['capitulos']>, 'historia' | 'ordem'> = {}, onde: { depoisDe?: string } = {}): Promise<Capitulo> {
    await this.#lerHistoria(historia);
    const h = await this.#historia(historia);
    const ordem = lugar(await this.capitulos(historia), onde);
    const id = uuidv7(this.#agora());
    this.#mudar(h.doc, h, () => {
      const m = novoItem(h.doc.y.getMap<Y.Map<unknown>>('capitulos'), id);
      gravarNoItem(m, { ...padroes('capitulos'), ...campos, historia, ordem, apagado: false } as Dados, this.#carimbo());
    });
    return (await this.#um('capitulos', id)).e;
  }

  async editarCapitulo(id: string, campos: Omit<Partial<Campos['capitulos']>, 'historia'>): Promise<Capitulo> {
    const a = await this.#um('capitulos', id);
    this.#mudar(a.doc, a.h, () => void gravarNoItem(a.m, campos as Dados, this.#carimbo(a.m)), false);
    return (await this.#um('capitulos', id)).e;
  }

  /** Apaga o capítulo e as cenas dele. */
  async apagarCapitulo(id: string): Promise<void> {
    const a = await this.#um('capitulos', id);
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
    const doc = idDeDocumento();
    const limpo = bemFormado(texto);
    this.#mudar(h.doc, h, () => {
      const m = novoItem(h.doc.y.getMap<Y.Map<unknown>>('cenas'), id);
      m.set('doc', doc);
      m.set('_t', marcaDoTexto(limpo));
      const tudo = { ...campos };
      delete tudo['texto'];
      gravarNoItem(m, tudo, versao, versoes);
      porVersoes(m, { texto: versoes?.['texto'] ?? versao });
    });
    if (limpo) {
      const cena = await this.#docDaCena(h, id, h.doc.y.getMap<Y.Map<unknown>>('cenas').get(id)!);
      mudarTexto(cena, limpo);
      cena.semVersaoDoQueMudou();
    }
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
    await this.#gravarCenaNova(h, id, { ...padroes('cenas'), ...campos, historia, capitulo, ordem, palavras: contarPalavras(texto), apagado: false } as Dados, texto, this.#carimbo());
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
    const ordem = lugar(await this.#grupo(a.h!, onde.capitulo, id), onde);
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
    const a = await this.#um('cenas', id, true);
    const doc = await this.#docDaCena(a.h!, id, a.m);
    this.#presas.set(doc.id, (this.#presas.get(doc.id) ?? 0) + 1);
    return doc;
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
    const palavras = contarPalavras(textoDe(doc));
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
    mudarTexto(doc, texto);
    const palavras = contarPalavras(textoDe(doc));
    this.#mudar(a.doc, a.h, () => {
      const v = this.#carimbo(a.m);
      gravarNoItem(a.m, { palavras }, v);
      porVersoes(a.m, { texto: v });
    });
    if (noDia) await this.#d.local.somarDia(this.#dia(this.#agora()), palavras - contarPalavras(atual));
    return { cena: await this.cena(id), outro };
  }

  async #guardarVersao(doc: Documento, texto: string, motivo: 'manual' | 'antiga', quando?: number): Promise<void> {
    await doc.guardarVersaoDe(estadoDeTexto(texto), { motivo, ...(quando !== undefined ? { quando } : {}) });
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
    for (const v of await doc.versoes()) {
      const texto = await this.#textoDaVersao(doc, v);
      saida.push({ id: `${id}:${v.id}`, cena: id, texto, palavras: contarPalavras(texto), criado_em: v.quando });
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
    const soltas = await this.#ideiasDoc();
    for (const [id, m] of soltas.y.getMap<Y.Map<unknown>>('ideias').entries()) if (m instanceof Y.Map && m.get('apagado') !== true) todas.push(entidadeDoItem('ideias', id, m, this.dono));
    const hs = typeof filtro.historia === 'string' ? (this.#entrada(filtro.historia) ? [await this.#historia(filtro.historia)] : []) : filtro.historia === null ? [] : await this.#todasAsHistorias();
    for (const h of hs) todas.push(...(await this.#lista('ideias', h)));
    return todas
      .filter((i) => filtro.historia === undefined || i.historia === filtro.historia)
      .sort((a, b) => Number(b.fixada) - Number(a.fixada) || (a.id < b.id ? 1 : -1));
  }

  /** O documento e o mapa onde uma ideia com esta história mora. */
  async #casaDaIdeia(historia: string | null): Promise<{ h: HistoriaNaMemoria | null; doc: Documento; mapa: Y.Map<Y.Map<unknown>> }> {
    if (historia !== null && this.#entrada(historia)) {
      const h = await this.#historia(historia);
      return { h, doc: h.doc, mapa: h.doc.y.getMap<Y.Map<unknown>>('ideias') };
    }
    const doc = await this.#ideiasDoc();
    return { h: null, doc, mapa: doc.y.getMap<Y.Map<unknown>>('ideias') };
  }

  async #gravarIdeiaNova(id: string, campos: Dados, versao: string, versoes?: VersoesDeCampo): Promise<void> {
    const historia = typeof campos['historia'] === 'string' ? (campos['historia'] as string) : null;
    const casa = await this.#casaDaIdeia(historia);
    this.#mudar(casa.doc, casa.h, () => {
      const m = novoItem(casa.mapa, id);
      gravarNoItem(m, campos, versao, versoes);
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
      this.#mudar(casaNova.doc, casaNova.h, () => {
        const m = novoItem(casaNova.mapa, id);
        gravarNoItem(m, tudo, a.e.versao, versoes);
        gravarNoItem(m, campos as Dados, this.#carimbo(a.m));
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
        await this.#gravarCenaNova(h, uuidv7(this.#agora()), { ...padroes('cenas'), ...campos, historia: id, capitulo, ordem: ordens[i]!, palavras: contarPalavras(texto), apagado: false } as Dados, texto, v);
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
      const palavras = contarPalavras(daqui);
      this.#mudar(h.doc, h, () => {
        m.set('_t', marcaDoTexto(daqui));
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

  /** PARA A CONFERÊNCIA: tudo o que a tentativa que se lê tem (também o apagado), com o texto de cada cena. */
  async lerTudo(): Promise<Map<string, Lido>> {
    this.#pronto();
    const saida = new Map<string, Lido>();
    const por = (colecao: Colecao, entidade: Entidade<Colecao>, m: Y.Map<unknown>) => {
      if (saida.has(entidade.id)) throw new ErroEscrita('invalido'); // o mesmo id em dois lugares: duplicou
      saida.set(entidade.id, { colecao, entidade, versoes: versoesDoItem(m) });
    };
    for (const e of this.#entradas()) {
      const h = await this.#historia(e.id);
      por('historias', entidadeDoItem('historias', e.id, this.#ficha(h), this.dono), this.#ficha(h));
      for (const c of MAPAS_DA_HISTORIA) {
        for (const [id, m] of h.doc.y.getMap<Y.Map<unknown>>(c).entries()) if (m instanceof Y.Map) por(c, await this.#entidade(c, id, h, m), m);
      }
    }
    const soltas = await this.#ideiasDoc();
    for (const [id, m] of soltas.y.getMap<Y.Map<unknown>>('ideias').entries()) if (m instanceof Y.Map) por('ideias', entidadeDoItem('ideias', id, m, this.dono), m);
    return saida;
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

  /** As ordens das cenas e capítulos novos ficam no fim (usado pelo importar e pelos testes). */
  static ordemNoFim = ordemNoFim;
}
