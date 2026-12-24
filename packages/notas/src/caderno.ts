// SPDX-License-Identifier: MPL-2.0

/**
 * O NOTAS NO NÚCLEO (X7-1; `docs/notas/PLANO.md` §10, DEC-P083). Sem tela e sem o navegador: o que é do navegador (o
 * IndexedDB, a ponte, as travas entre as abas) chega pelas `Dependencias`, e o teste usa as da memória.
 *
 * - **O CADERNO** (`notas-caderno`): o documento-índice só da pessoa (id, espaço e chaves tirados da geração 1, como o
 *   `maker-mundos`), com as pastas, as tranças (os cofres da senha das trancadas) e, de cada nota, o título, a prévia, a
 *   pasta, fixada, a cor, as horas, a ideia que ela virou, a lixeira (`apagada`) e a marca `removida` (saiu de vez: cada
 *   aparelho, ao vê-la, apaga a nota dele).
 * - **CADA NOTA** é um documento `nota` (UUID v4): o texto num `Y.Text` (`texto`); a trancada, só o cifrado no `Y.Map`
 *   `tranca`. As chaves saem das gerações da pessoa (`chaveiroDaPessoa`).
 * - **UM ESPAÇO SÓ** (o do caderno) para o caderno e todas as notas (a ponte aceita 100 espaços por conta e 5.000
 *   documentos por espaço) e **UM SINCRONIZADOR**, com a trava `<pessoa>:notas` entre as abas. A nota de que chega um
 *   envelope abre na hora (e fica entre as `abertasMax` mais recentes na memória).
 * - **TRANCAR** uma nota faz um documento NOVO só com o cifrado e apaga o de antes inteiro (as versões em claro), aqui e
 *   na nuvem (`apagarDoc`); destrancar de vez faz o contrário. A chave aberta da tranca fica só na memória e se fecha
 *   sozinha depois de `fecharTrancaEm` sem usar.
 * - **O TEXTO RICO** (N1; `docs/notas/PLANO.md` §11, DEC-P091), só com a opção `rico` das `Dependencias` (a tela de hoje
 *   não a liga até a N2): a nota nova nasce rica (`formato: 2`, o `Y.XmlFragment` `rico`); a nota de antes (o Markdown no
 *   `Y.Text`) vira, ao ser aberta, uma nota rica NOVA (`#converter`, §11.4), e a de antes sai de todo lugar com a marca
 *   `migradaPara` e o `vetor` (o vetor de estado do Yjs que a conversão viu). Dois aparelhos que convertem juntos: fica a
 *   da `migradaPara` que o caderno guardou; a outra sai se ninguém escreveu nela (`#resolverMigracoes`), ou fica como
 *   `copia`. O aparelho que escreveu na nota de antes sem internet guarda o que só ele tem como uma nota nova (`copia`)
 *   antes de apagá-la (`#resgatar`, pelo `vetor`). Nada some.
 */
import { chaveiroDaPessoa, doBase64url, indiceDaPessoa, lerCofre, paraBase64url, type Cofre, type Identidade, type OpcoesDaSenha } from '@ekfrase/identidade';
import { Documento, nomeDasAbas, refazerBaseSeRevogado, temAparelhoRevogado, Y, type Armazem, type CanalDeAbas, type ConflitoDeAparelho, type Lider, type MotivoDaRecusa, type Porteiro } from '@ekfrase/sincronia';
import { esperarBaixar, nomeDoEspaco, Sincronizador, TransporteAparelho, type EstadoDaRede, type Espaco, type Resumo, type Transporte } from '@ekfrase/transporte';
import { sha256 } from '@noble/hashes/sha2.js';
import { bytesToHex, randomBytes } from '@noble/hashes/utils.js';
import { lerNotasDoEkfr, notasParaEkfr, type NotaNoArquivo, type PastaNoArquivo } from './arquivo.ts';
import { docDeJson, docVazio, formatoDoY, gravarRico, lerRico, markdownParaRico, ricoParaMarkdown, textoPlano, type JsonDoRico, type No } from '@ekfrase/rico';
import { casa, previaDe, previaDoPlano, TEXTO_MAX, tituloDe, tituloDoPlano } from './texto.ts';
import { abrirTranca, apagarChave, cifrarNota, cifrarNotaRica, criarTranca, decifrarConteudo, trocarSenhaDaTranca, type ConteudoTrancado } from './tranca.ts';

export const TIPO_NOTA = 'nota';
export const TIPO_CADERNO = 'notas-caderno';
/** Quanto a nota fica na lixeira antes de sair de vez. */
export const DIAS_NA_LIXEIRA = 30;
/** As cores de uma nota (a tela tira o tom de cada uma dos tokens do Guia de Arte). */
export const CORES = ['amarelo', 'verde', 'azul', 'rosa', 'roxo', 'cinza'] as const;
export type Cor = (typeof CORES)[number];
const DIA = 86_400_000;
/** Por quanto tempo a marca da nota convertida guarda o `vetor` (o aparelho que volta depois disso não guarda cópia). */
export const DIAS_DO_VETOR = 90;
const ID =/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

export interface Dependencias {
  readonly pessoa: string;
  /** O par deste aparelho (assina os envelopes). */
  readonly identidade: Identidade;
  /** As gerações da chave de caixa que este aparelho tem (sem conta: as de uma identidade só deste aparelho). */
  readonly geracoes: () => ReadonlyMap<number, Uint8Array>;
  readonly armazem: Armazem;
  /** O porteiro da conta: os aparelhos da própria pessoa. */
  readonly porteiro: Porteiro;
  readonly canal: CanalDeAbas | null;
  /** Os caminhos de fora (no navegador, a ponte; sem conta ou sem o `grava`, nenhum). */
  readonly caminhos: () => Transporte[];
  /** A trava de líder entre as abas; `null` = esta aba sozinha. */
  readonly lider: (nome: string) => Lider | null;
  /** Apaga um documento do espaço na nuvem (`docs/apagar` com `doc`); sem isto, só daqui. */
  readonly apagarDoc?: (espaco: string, doc: string) => Promise<boolean>;
  /** O que a nuvem tem do espaço (a `docs/fronteira`); `null` = a ponte não respondeu. Sem isto (só no aparelho), nada a esperar. */
  readonly nuvem?: (espaco: Espaco) => Promise<Resumo | null>;
  /** Quanto esperar a nuvem antes da base depois da revogação (ms; 10 s). Sem ficar em dia, a base fica para depois (RA-5/S1). */
  readonly esperaDaNuvem?: number;
  readonly conflitos?: () => readonly ConflitoDeAparelho[];
  readonly agora?: () => number;
  /** Em quanto tempo sem usar a tranca aberta se fecha (ms; 5 min; 0 = só ao fechar). */
  readonly fecharTrancaEm?: number;
  /** Quantas notas ficam abertas na memória para receber o que chega, fora as que a tela abriu (30). */
  readonly abertasMax?: number;
  /**
   * O texto rico (N1, §11): a nota nova nasce rica, a de antes vira rica ao abrir, a trancada é gravada no formato novo.
   * Sem isto (o padrão até a N2), tudo como antes; o que outro aparelho já fez rico continua lido e guardado sem perda.
   */
  readonly rico?: boolean;
  /** Quanto a conversão de uma nota de antes espera ficar em dia com a nuvem (ms; 3 s). Sem ficar, abre a de antes. */
  readonly esperaDaConversao?: number;
  /**
   * Só para olhar (FB-0070): cada envelope de fora que o caderno ou uma nota recusou, com o motivo (`sem-chave` = falta
   * aqui a chave daquela geração). O app conta, avisa e põe no diagnóstico do feedback.
   */
  readonly aoRecusar?: (motivo: MotivoDaRecusa) => void;
}

export interface NotaNoCaderno {
  readonly id: string;
  readonly titulo: string;
  /** O começo do texto depois do título (vazia na trancada). */
  readonly previa: string;
  readonly pasta: string | null;
  readonly fixada: boolean;
  readonly cor: Cor | null;
  readonly criada: number;
  readonly mudou: number;
  readonly trancada: boolean;
  /** A ideia do Writer que esta nota virou (P3: a nota fica). */
  readonly ideia: string | null;
  /** Na lixeira desde (ms); `null` = fora dela. */
  readonly apagada: number | null;
  /** O formato que o caderno sabe: 2 (rica) ou 1 (o Markdown de antes; a que ainda não foi convertida). */
  readonly formato: 1 | 2;
  /** A cópia que um aparelho guardou do que só ele tinha (§11.4; a tela diz "cópia de outro aparelho" no título). */
  readonly copia: boolean;
}

export interface Pasta {
  readonly id: string;
  readonly nome: string;
  readonly ordem: number;
  /** A cor da pasta (N4); `null` = sem cor. */
  readonly cor: Cor | null;
}

export class ErroDasNotas extends Error {
  readonly codigo: 'sem-geracao' | 'nao-existe' | 'trancada' | 'nao-trancada' | 'sem-tranca' | 'ja-tem-tranca' | 'tranca-fechada' | 'estragada' | 'grande' | 'fechado' | 'formato';
  constructor(codigo: ErroDasNotas['codigo']) {
    super(codigo);
    this.name = 'ErroDasNotas';
    this.codigo = codigo;
  }
}

/** Um UUID v4 (o id de uma nota, de uma pasta ou de uma tranca). */
export function uuid4(): string {
  const b = randomBytes(16);
  b[6] = (b[6]! & 0x0f) | 0x40;
  b[8] = (b[8]! & 0x3f) | 0x80;
  const h = bytesToHex(b);
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

/** O formato da nota: 2 (rica, o `Y.XmlFragment` `rico`) ou 1 (o Markdown no `Y.Text` `texto`). */
export function formatoDe(doc: Documento): 1 | 2 {
  return formatoDoY(doc.y);
}

/** O documento rico da nota (a de formato 1, lida do Markdown, sem mudar nada). */
export function ricoDe(doc: Documento): No {
  return formatoDe(doc) === 2 ? lerRico(doc.y) : markdownParaRico(doc.y.getText('texto').toString());
}

/** O texto da nota em Markdown (o `Y.Text` da de formato 1; o Markdown do rico, na de formato 2). */
export function textoDe(doc: Documento): string {
  return formatoDe(doc) === 2 ? ricoParaMarkdown(lerRico(doc.y)) : doc.y.getText('texto').toString();
}

/** O texto corrido (a busca e a nota vazia): o do rico, uma linha por bloco; na de formato 1, o próprio texto. */
export function textoPlanoDe(doc: Documento): string {
  return formatoDe(doc) === 2 ? textoPlano(lerRico(doc.y)) : doc.y.getText('texto').toString();
}

/** O título e a prévia que o caderno guarda. */
function tituloEPrevia(doc: Documento): { readonly titulo: string; readonly previa: string } {
  if (formatoDe(doc) === 1) {
    const texto = textoDe(doc);
    return { titulo: tituloDe(texto), previa: previaDe(texto) };
  }
  const plano = textoPlanoDe(doc);
  return { titulo: tituloDoPlano(plano), previa: previaDoPlano(plano) };
}

/** O resumo de um Markdown (a nota convertida: dois aparelhos sabem se alguém escreveu nela depois). */
const resumoDe = (md: string) => bytesToHex(sha256(new TextEncoder().encode(md)));
/** O vetor de estado do Yjs da nota (o que este aparelho tem dela), em base64url. */
const vetorDe = (doc: Documento) => paraBase64url(Y.encodeStateVector(doc.y));

/**
 * Troca o documento rico da nota pelo `novo`, mudando só o que difere (o `y-prosemirror` compara bloco a bloco e, no bloco
 * que mudou, letra a letra). Só na nota rica (ou na nova, ainda vazia): a de formato 1 vira rica por `NotasNoNucleo`, numa
 * nota nova (§11.4).
 */
export function mudarRico(doc: Documento, novo: No): void {
  if (textoPlano(novo).length > TEXTO_MAX) throw new ErroDasNotas('grande');
  if (formatoDe(doc) === 1 && doc.y.getText('texto').length > 0) throw new ErroDasNotas('formato');
  novo.check();
  doc.mudar((y) => gravarRico(y, novo));
}

/**
 * Troca o texto da nota pelo `novo` (Markdown). Na de formato 1, muda só o pedaço do meio que difere (o começo e o fim
 * iguais ficam: o que outro aparelho escreveu ali ao mesmo tempo não se perde); na rica, pelo `markdownParaRico` e o
 * `mudarRico`.
 */
export function mudarTexto(doc: Documento, novo: string): void {
  if (novo.length > TEXTO_MAX) throw new ErroDasNotas('grande');
  if (formatoDe(doc) === 2) {
    if (textoDe(doc) !== novo) mudarRico(doc, markdownParaRico(novo));
    return;
  }
  const t = doc.y.getText('texto');
  const velho = t.toString();
  if (velho === novo) return;
  const max = Math.min(velho.length, novo.length);
  let i = 0;
  while (i < max && velho.charCodeAt(i) === novo.charCodeAt(i)) i++;
  let j = 0;
  while (j < max - i && velho.charCodeAt(velho.length - 1 - j) === novo.charCodeAt(novo.length - 1 - j)) j++;
  doc.mudar(() => {
    if (velho.length - i - j > 0) t.delete(i, velho.length - i - j);
    if (novo.length - i - j > 0) t.insert(i, novo.slice(i, novo.length - j));
  });
}

const dormir = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const ehCor = (v: unknown): v is Cor => typeof v === 'string' && (CORES as readonly string[]).includes(v);

interface Aberta {
  readonly doc: Documento;
  usado: number;
  readonly parar: () => void;
}

export class NotasNoNucleo {
  readonly pessoa: string;
  readonly eu: string;
  readonly caderno: Documento;
  readonly espaco: Espaco;
  readonly #d: Dependencias;
  readonly #agora: () => number;
  #sinc: Sincronizador | null = null;
  #lider: Lider | null = null;
  readonly #parar: Array<() => void> = [];
  readonly #abertas = new Map<string, Aberta>();
  readonly #abrindo = new Map<string, Promise<Documento>>();
  /** As notas que a tela abriu (não saem da memória enquanto abertas). */
  readonly #presas = new Map<string, number>();
  /** As chaves abertas de cada tranca (só na memória). */
  readonly #chaves = new Map<string, Uint8Array>();
  #relogioDaTranca: ReturnType<typeof setTimeout> | null = null;
  readonly #apagadasAqui = new Set<string>();
  #ids = '';
  #refazer: ReturnType<typeof setTimeout> | null = null;
  #fechado = false;
  #conferindo: Promise<number> | null = null;
  /** A conversão de cada nota de antes em andamento (abrir duas vezes não converte duas). */
  readonly #convertendo = new Map<string, Promise<string>>();
  #resolvendo: Promise<void> | null = null;
  #resolverDeNovo = false;
  /** As notas ricas vazias de verdade que o `refazerTitulos` já olhou (o `mudou` de quando olhou). */
  readonly #semTitulo = new Map<string, number>();
  readonly #ouvintes = new Set<() => void>();
  readonly #ouvintesDaRede = new Set<(e: EstadoDaRede) => void>();

  private constructor(d: Dependencias, caderno: Documento, espaco: Espaco) {
    this.#d = d;
    this.pessoa = d.pessoa;
    this.eu = d.identidade.endereco;
    this.caderno = caderno;
    this.espaco = espaco;
    this.#agora = d.agora ?? Date.now;
    caderno.y.on('update', () => this.#mudouCaderno());
  }

  /**
   * Liga o Notas no núcleo: abre o caderno (do armazém), liga o sincronizador do espaço (espera a primeira volta com a
   * nuvem se esta aba for a líder), apaga daqui o que outro aparelho removeu e esvazia a lixeira vencida.
   */
  static async ligar(d: Dependencias): Promise<NotasNoNucleo> {
    const g1 = d.geracoes().get(1);
    if (!g1) throw new ErroDasNotas('sem-geracao');
    const { doc, sal } = indiceDaPessoa(g1, 'notas');
    const nome = nomeDoEspaco(d.pessoa, sal);
    if (!nome) throw new ErroDasNotas('sem-geracao');
    const caderno = await Documento.abrir({
      id: doc,
      tipo: TIPO_CADERNO,
      armazem: d.armazem,
      identidade: d.identidade,
      chaveiro: chaveiroDaPessoa(doc, d.geracoes()),
      porteiro: d.porteiro,
      canal: d.canal,
      ...(d.aoRecusar ? { aoRecusar: d.aoRecusar } : {}),
    });
    const n = new NotasNoNucleo(d, caderno, { nome, sal });
    await n.#ligarRede();
    n.#apagarRemovidas();
    await n.limparLixeira();
    n.#limparVetores();
    void n.conferirRevogacoes();
    void n.resolverMigracoes();
    return n;
  }

  /** O texto rico está ligado neste núcleo (a opção `rico`)? */
  get rico(): boolean {
    return this.#d.rico === true;
  }

  /**
   * A base depois da revogação (RA-5/S1): o caderno e cada nota com envelopes de um aparelho revogado, depois de baixar o
   * que a nuvem tem deles, ganham uma base deste aparelho, uma vez por revogação (`refazerBaseSeRevogado`); sem ela, o
   * aparelho novo recusa o que o revogado escreveu e não lê nada do que veio depois. Roda ao ligar; devolve quantas bases fez.
   */
  conferirRevogacoes(): Promise<number> {
    this.#conferindo ??= this.#conferir().finally(() => (this.#conferindo = null));
    return this.#conferindo;
  }

  // ---------- o caderno ----------

  get #notas(): Y.Map<Y.Map<unknown>> {
    return this.caderno.y.getMap('notas');
  }

  get #pastas(): Y.Map<Y.Map<unknown>> {
    return this.caderno.y.getMap('pastas');
  }

  get #trancas(): Y.Map<unknown> {
    return this.caderno.y.getMap('trancas');
  }

  #pastaValida(p: unknown): string | null {
    if (typeof p !== 'string') return null;
    const m = this.#pastas.get(p);
    return m instanceof Y.Map && m.get('apagada') === undefined ? p : null;
  }

  #ler(id: string, m: Y.Map<unknown>): NotaNoCaderno | null {
    if (!ID.test(id) || m.get('removida') !== undefined) return null;
    const texto = (k: string, max: number) => (typeof m.get(k) === 'string' ? (m.get(k) as string).slice(0, max) : '');
    const trancada = m.get('trancada') === true;
    const ideia = m.get('ideia');
    return {
      id,
      titulo: texto('titulo', 200),
      previa: trancada ? '' : texto('previa', 160),
      pasta: this.#pastaValida(m.get('pasta')),
      fixada: m.get('fixada') === true,
      cor: ehCor(m.get('cor')) ? (m.get('cor') as Cor) : null,
      criada: num(m.get('criada')) ?? 0,
      mudou: num(m.get('mudou')) ?? 0,
      trancada,
      ideia: typeof ideia === 'string' && ideia.length <= 64 ? ideia : null,
      apagada: num(m.get('apagada')),
      formato: m.get('formato') === 2 ? 2 : 1,
      copia: m.get('copia') === true,
    };
  }

  /** Uma nota do caderno (também da lixeira), ou `null`. */
  nota(id: string): NotaNoCaderno | null {
    const m = this.#notas.get(id);
    return m instanceof Y.Map ? this.#ler(id, m) : null;
  }

  /**
   * Onde está agora a nota que saiu do caderno por ter virado outra (convertida, trancada, destrancada, ou a cópia que sobrou
   * de uma conversão em dois aparelhos): o id dela; `null` se a nota ainda está aqui ou saiu de vez. A tela segue por aqui.
   */
  migradaPara(id: string): string | null {
    let atual = id;
    for (let passo = 0; passo < 16; passo++) {
      const m = this.#notas.get(atual);
      if (!(m instanceof Y.Map)) return null;
      if (m.get('removida') === undefined) return atual === id ? null : atual;
      const para = m.get('migradaPara');
      if (typeof para !== 'string' || !ID.test(para)) return null;
      atual = para;
    }
    return null;
  }

  /**
   * As notas: fora da lixeira (as fixadas primeiro, depois da que mudou por último), ou só as da lixeira (da apagada por
   * último). `pasta`: só as daquela pasta (`null` = as sem pasta); sem ela, todas.
   */
  notas(o: { readonly pasta?: string | null; readonly lixeira?: boolean } = {}): NotaNoCaderno[] {
    const saida: NotaNoCaderno[] = [];
    for (const [id, m] of this.#notas.entries()) {
      if (!(m instanceof Y.Map)) continue;
      const n = this.#ler(id, m);
      if (!n || (n.apagada !== null) !== (o.lixeira === true)) continue;
      if (o.pasta !== undefined && n.pasta !== o.pasta) continue;
      saida.push(n);
    }
    if (o.lixeira) return saida.sort((a, b) => b.apagada! - a.apagada! || (a.id < b.id ? -1 : 1));
    return saida.sort((a, b) => Number(b.fixada) - Number(a.fixada) || b.mudou - a.mudou || (a.id < b.id ? -1 : 1));
  }

  /** As pastas, na ordem (depois pelo nome). */
  pastas(): Pasta[] {
    const saida: Pasta[] = [];
    for (const [id, m] of this.#pastas.entries()) {
      if (!(m instanceof Y.Map) || m.get('apagada') !== undefined) continue;
      const nome = typeof m.get('nome') === 'string' ? (m.get('nome') as string).slice(0, 100) : '';
      saida.push({ id, nome, ordem: num(m.get('ordem')) ?? 0, cor: ehCor(m.get('cor')) ? (m.get('cor') as Cor) : null });
    }
    return saida.sort((a, b) => a.ordem - b.ordem || a.nome.localeCompare(b.nome) || (a.id < b.id ? -1 : 1));
  }

  /** Avisa a cada mudança do caderno (daqui, de outra aba ou de outro aparelho). */
  aoMudar(f: () => void): () => void {
    this.#ouvintes.add(f);
    return () => void this.#ouvintes.delete(f);
  }

  // ---------- as notas ----------

  /**
   * Uma nota nova e aberta, com o texto (Markdown) ou o `rico`, se vierem. Com a opção `rico`, nasce rica (o `rico`, ou o
   * texto lido pelo `markdownParaRico`, ou a nota vazia); sem ela, o Markdown no `Y.Text` (o `rico` vira Markdown).
   */
  async criarNota(o: { readonly texto?: string; readonly rico?: No; readonly pasta?: string | null } = {}): Promise<Documento> {
    this.#vivo();
    const rica = this.rico;
    const texto = o.texto ?? (o.rico && !rica ? ricoParaMarkdown(o.rico) : '');
    if (texto.length > TEXTO_MAX) throw new ErroDasNotas('grande');
    const conteudo = rica ? (o.rico ?? (texto ? markdownParaRico(texto) : docVazio())) : null;
    if (conteudo) conteudo.check();
    if (conteudo && textoPlano(conteudo).length > TEXTO_MAX) throw new ErroDasNotas('grande');
    const plano = conteudo ? textoPlano(conteudo) : '';
    const id = uuid4();
    const agora = this.#agora();
    this.caderno.mudar(() => {
      const m = new Y.Map<unknown>();
      m.set('titulo', conteudo ? tituloDoPlano(plano) : tituloDe(texto));
      m.set('previa', conteudo ? previaDoPlano(plano) : previaDe(texto));
      m.set('pasta', this.#pastaValida(o.pasta ?? null));
      m.set('fixada', false);
      m.set('criada', agora);
      m.set('mudou', agora);
      if (conteudo) m.set('formato', 2);
      this.#notas.set(id, m);
    });
    const doc = await this.abrirNota(id);
    // a nota rica guarda já o parágrafo vazio: dois aparelhos que a abrem juntos não criam dois
    if (conteudo) doc.mudar((y) => gravarRico(y, conteudo));
    else if (texto) mudarTexto(doc, texto);
    return doc;
  }

  /**
   * Abre uma nota (não trancada) para a tela; fica na memória até `fecharNota`. Com a opção `rico`, a nota de antes
   * (formato 1) vira uma nota rica NOVA (§11.4) e é ela que abre: o id muda (o do documento que volta). Se não der para
   * converter agora (sem poder gravar, sem ficar em dia com a nuvem, o texto que ainda não chegou), abre a de antes.
   */
  async abrirNota(id: string): Promise<Documento> {
    this.#vivo();
    const n = this.nota(id);
    if (!n) throw new ErroDasNotas('nao-existe');
    if (n.trancada) throw new ErroDasNotas('trancada');
    const alvo = this.rico && n.formato === 1 ? await this.#converterAoAbrir(id) : id;
    if (!this.nota(alvo)) throw new ErroDasNotas('nao-existe');
    this.#presas.set(alvo, (this.#presas.get(alvo) ?? 0) + 1);
    try {
      return await this.#doc(alvo);
    } catch (e) {
      this.#soltar(alvo);
      throw e;
    }
  }

  // ---------- as notas de antes viram ricas (N1, §11.4) ----------

  #converterAoAbrir(id: string): Promise<string> {
    const ja = this.#convertendo.get(id);
    if (ja) return ja;
    const p = this.#tentarConverter(id).finally(() => this.#convertendo.delete(id));
    this.#convertendo.set(id, p);
    return p;
  }

  async #tentarConverter(id: string): Promise<string> {
    if (!this.caderno.podeEscrever) return id;
    const velha = await this.#doc(id);
    if (formatoDe(velha) === 2) {
      // já é rica (a entrada do caderno é que não sabia)
      this.#mudarNota(id, (m) => m.set('formato', 2), false);
      return id;
    }
    const n = this.nota(id);
    // o texto que o caderno conhece ainda não chegou: converter agora faria uma nota vazia
    if (!n || (textoDe(velha).trim() === '' && (n.titulo !== '' || n.previa !== ''))) return id;
    if (!(await this.#emDia(id, this.#d.esperaDaConversao ?? 3000))) return id;
    // enquanto esperava, outro aparelho pode ter convertido (ou trancado, ou apagado)
    const agora = this.nota(id);
    if (!agora) return this.migradaPara(id) ?? id;
    if (agora.trancada || agora.formato === 2 || formatoDe(velha) === 2) return id;
    return this.#converter(id, velha);
  }

  /**
   * A conversão: uma nota rica NOVA com o conteúdo da de antes; no caderno, a nova toma o lugar (a pasta, a cor, fixada, as
   * horas e a ideia vão junto; `migradaDe` e o `hashDoTexto` do que foi convertido) e a de antes fica com a marca
   * `migradaPara` e o `vetor`; a de antes sai deste aparelho e da nuvem. Devolve o id novo.
   */
  async #converter(id: string, velha: Documento): Promise<string> {
    const rico = markdownParaRico(textoDe(velha));
    const vetor = vetorDe(velha);
    const novo = uuid4();
    const doc = await this.#doc(novo);
    doc.mudar((y) => gravarRico(y, rico));
    await doc.descarregar();
    const plano = textoPlano(rico);
    this.#trocarNoCaderno(
      id,
      novo,
      (m) => {
        m.set('formato', 2);
        m.set('titulo', tituloDoPlano(plano));
        m.set('previa', previaDoPlano(plano));
        m.set('migradaDe', id);
        m.set('hashDoTexto', resumoDe(ricoParaMarkdown(rico)));
      },
      { mudou: false, marca: { vetor } },
    );
    await this.caderno.descarregar().catch(() => undefined);
    await this.#apagarDoc(id);
    return novo;
  }

  /** O documento tem o que a nuvem tem dele? Sem nuvem (só neste aparelho), sim; sem resposta da nuvem, não (na hora). */
  async #emDia(id: string, espera: number): Promise<boolean> {
    const nuvem = this.#d.nuvem;
    if (!nuvem) return true;
    if ((await nuvem(this.espaco).catch(() => null)) === null) return false;
    return esperarBaixar({
      armazem: this.#d.armazem,
      docs: [id],
      nuvem: () => nuvem(this.espaco),
      revogado: (ap) => {
        const x = this.#d.porteiro.aparelho(ap);
        return !x.ok && x.erro === 'revogado';
      },
      espera,
      intervalo: 200,
      parar: () => this.#fechado,
    });
  }

  /**
   * Dois aparelhos converteram a mesma nota de antes (cada um fez a sua nova): vale a da `migradaPara` que o caderno
   * guardou. A outra sai, com a marca e o `vetor`, se ninguém escreveu nela depois (o texto dá o mesmo `hashDoTexto`); se
   * escreveram, fica como uma nota a mais (`copia`). Roda ao ligar e quando o caderno muda; devolve quando acabou.
   */
  resolverMigracoes(): Promise<void> {
    if (this.#resolvendo) {
      this.#resolverDeNovo = true;
      return this.#resolvendo;
    }
    this.#resolvendo = (async () => {
      do {
        this.#resolverDeNovo = false;
        await this.#resolver().catch(() => undefined);
      } while (this.#resolverDeNovo && !this.#fechado);
    })().finally(() => (this.#resolvendo = null));
    return this.#resolvendo;
  }

  /** As notas novas de uma conversão que perderam (a de antes aponta para outra). */
  #perdedoras(): Array<{ readonly id: string; readonly vencedora: string }> {
    const saida: Array<{ id: string; vencedora: string }> = [];
    for (const [id, m] of this.#notas.entries()) {
      if (!(m instanceof Y.Map) || m.get('removida') !== undefined) continue;
      const de = m.get('migradaDe');
      const origem = typeof de === 'string' ? this.#notas.get(de) : undefined;
      const vencedora = origem instanceof Y.Map ? origem.get('migradaPara') : undefined;
      if (typeof vencedora === 'string' && vencedora !== id && ID.test(vencedora)) saida.push({ id, vencedora });
    }
    return saida;
  }

  async #resolver(): Promise<void> {
    if (!this.caderno.podeEscrever) return;
    for (const { id, vencedora } of this.#perdedoras()) {
      if (this.#fechado) return;
      // só com o documento inteiro aqui (o que ainda não chegou não é "ninguém escreveu")
      if (!(await this.#emDia(id, this.#d.esperaDaConversao ?? 3000))) continue;
      const doc = await this.#doc(id).catch(() => null);
      if (!doc || this.#fechado || doc.y.getXmlFragment('rico').length === 0) continue;
      const m = this.#notas.get(id);
      if (!(m instanceof Y.Map) || m.get('removida') !== undefined || !this.#perdedoras().some((x) => x.id === id)) continue;
      const hash = m.get('hashDoTexto');
      if (typeof hash === 'string' && resumoDe(textoDe(doc)) === hash) {
        this.#presas.delete(id);
        await this.#remover(id, { migradaPara: vencedora, vetor: vetorDe(doc) });
      } else
        this.#mudarNota(
          id,
          (x) => {
            x.delete('migradaDe');
            x.delete('hashDoTexto');
            x.set('copia', true);
          },
          false,
        );
    }
  }

  /**
   * Antes de apagar daqui a nota que outro aparelho tirou com o `vetor` (a convertida, a perdedora): se este aparelho tem
   * dela o que o outro não viu (escrito sem internet), guarda isso numa nota nova (`copia`), com a pasta, a cor e fixada da
   * nota para onde ela foi.
   */
  async #resgatar(id: string, vetor: string, para: unknown): Promise<void> {
    if (!this.caderno.podeEscrever || this.#fechado) return;
    if (!this.#abertas.has(id) && (await this.#d.armazem.registros(id).catch(() => [])).length === 0) return;
    const doc = await this.#doc(id).catch(() => null);
    if (!doc) return;
    let deles: Map<number, number>;
    try {
      deles = Y.decodeStateVector(doBase64url(vetor) ?? new Uint8Array());
    } catch {
      deles = new Map();
    }
    const meu = Y.decodeStateVector(Y.encodeStateVector(doc.y));
    if (![...meu].some(([c, n]) => n > (deles.get(c) ?? 0))) return;
    const rica = this.rico || formatoDe(doc) === 2;
    const conteudo = rica ? ricoDe(doc) : null;
    if (conteudo ? textoPlano(conteudo).trim() === '' : textoDe(doc).trim() === '') return;
    const destino = typeof para === 'string' ? this.nota(para) : null;
    const nova = rica ? await this.#criarCopia({ rico: conteudo! }) : await this.#criarCopia({ texto: textoDe(doc) });
    this.#mudarNota(
      nova,
      (m) => {
        m.set('copia', true);
        if (destino) {
          m.set('pasta', destino.pasta);
          m.set('fixada', destino.fixada);
          m.set('cor', destino.cor);
        }
      },
      false,
    );
  }

  /** Uma nota nova no formato de quem a fez (a cópia de um resgate), fechada. */
  async #criarCopia(o: { readonly rico?: No; readonly texto?: string }): Promise<string> {
    const id = uuid4();
    const agora = this.#agora();
    const doc = await this.#doc(id);
    if (o.rico) doc.mudar((y) => gravarRico(y, o.rico!));
    else mudarTexto(doc, o.texto ?? '');
    await doc.descarregar();
    const { titulo, previa } = tituloEPrevia(doc);
    this.caderno.mudar(() => {
      const m = new Y.Map<unknown>();
      m.set('titulo', titulo);
      m.set('previa', previa);
      m.set('pasta', null);
      m.set('fixada', false);
      m.set('criada', agora);
      m.set('mudou', agora);
      if (o.rico) m.set('formato', 2);
      this.#notas.set(id, m);
    });
    return id;
  }

  /** O `vetor` das marcas mais velhas que `DIAS_DO_VETOR` sai (o caderno não cresce para sempre). */
  #limparVetores(): void {
    if (!this.caderno.podeEscrever) return;
    const limite = this.#agora() - DIAS_DO_VETOR * DIA;
    const velhas: Y.Map<unknown>[] = [];
    for (const [, m] of this.#notas.entries()) if (m instanceof Y.Map && m.get('vetor') !== undefined && (num(m.get('removida')) ?? 0) <= limite) velhas.push(m);
    if (velhas.length) this.caderno.mudar(() => velhas.forEach((m) => m.delete('vetor')));
  }

  /** A tela fechou a nota: o caderno guarda o título e a prévia de agora. */
  async fecharNota(id: string): Promise<void> {
    this.tocar(id);
    this.#soltar(id);
    await this.#abertas.get(id)?.doc.descarregar().catch(() => undefined);
    this.#podar();
  }

  /**
   * A nota nova que ficou vazia (P2: ao levantar do banco, ao fechar a janela) sai de vez; devolve se saiu. A nota que
   * virou ideia, a trancada e a da lixeira ficam.
   */
  async descartarSeVazia(id: string): Promise<boolean> {
    const n = this.nota(id);
    if (!n || n.trancada || n.ideia !== null || n.apagada !== null) return false;
    const doc = this.#abertas.get(id)?.doc ?? (await this.#doc(id));
    if (textoPlanoDe(doc).trim() !== '') return false;
    this.#presas.delete(id);
    await this.#remover(id);
    return true;
  }

  /** O texto da nota mudou: o caderno guarda o título, a prévia e a hora (a tela chama a cada pausa). */
  tocar(id: string): void {
    const n = this.nota(id);
    const a = this.#abertas.get(id);
    if (!n || n.trancada || !a || !this.caderno.podeEscrever) return;
    const { titulo, previa } = tituloEPrevia(a.doc);
    const formato = formatoDe(a.doc);
    if (titulo === n.titulo && previa === n.previa && formato === n.formato) return;
    this.#mudarNota(id, (m) => {
      m.set('titulo', titulo);
      m.set('previa', previa);
      if (formato === 2) m.set('formato', 2);
    });
  }

  /**
   * Refaz o título e a prévia das notas ricas que estão sem os dois no caderno (N2, `docs/notas/PLANO.md` §11.7b: a tela de
   * antes da N1, numa casca velha ou numa aba velha, vê a nota rica vazia e, ao fechá-la, apaga os dois). Só as de formato 2,
   * não trancadas; a que de fato está vazia é olhada de novo só quando muda. A tela chama ao abrir e quando o caderno muda.
   * Devolve quantas refez.
   */
  async refazerTitulos(): Promise<number> {
    if (this.#fechado || !this.caderno.podeEscrever) return 0;
    let refeitas = 0;
    for (const n of [...this.notas(), ...this.notas({ lixeira: true })]) {
      if (n.formato !== 2 || n.trancada || n.titulo !== '' || n.previa !== '' || this.#semTitulo.get(n.id) === n.mudou) continue;
      const doc = await this.#doc(n.id).catch(() => null);
      if (!doc || this.#fechado) break;
      const { titulo, previa } = tituloEPrevia(doc);
      const agora = this.nota(n.id);
      if (!agora || agora.titulo !== '' || agora.previa !== '') continue;
      if (titulo === '' && previa === '') {
        // vazia de verdade (ou o texto ainda não chegou: volta a olhar quando ela mudar)
        if (doc.y.getXmlFragment('rico').length > 0) this.#semTitulo.set(n.id, n.mudou);
        continue;
      }
      this.#mudarNota(
        n.id,
        (m) => {
          m.set('titulo', titulo);
          m.set('previa', previa);
        },
        false,
      );
      refeitas++;
    }
    this.#podar();
    return refeitas;
  }

  fixar(id: string, sim: boolean): void {
    this.#mudarNota(id, (m) => m.set('fixada', sim), false);
  }

  colorir(id: string, cor: Cor | null): void {
    if (cor !== null && !ehCor(cor)) return;
    this.#mudarNota(id, (m) => m.set('cor', cor), false);
  }

  /** Muda a nota de pasta (`null` = sem pasta). */
  moverNota(id: string, pasta: string | null): void {
    const p = this.#pastaValida(pasta);
    this.#mudarNota(id, (m) => m.set('pasta', p), false);
  }

  /** "Virar ideia" (P3: copia e marca): a nota fica, com a ideia que ela virou (`null` desfaz a marca). */
  marcarIdeia(id: string, ideia: string | null): void {
    if (ideia !== null && (typeof ideia !== 'string' || ideia.length === 0 || ideia.length > 64)) return;
    this.#mudarNota(id, (m) => m.set('ideia', ideia), false);
  }

  /**
   * A busca (sem acento e sem maiúsculas; toda palavra tem de aparecer): no título, na prévia e no texto inteiro das
   * notas não trancadas. Fora da lixeira, na ordem da lista.
   */
  async buscar(busca: string): Promise<NotaNoCaderno[]> {
    const saida: NotaNoCaderno[] = [];
    for (const n of this.notas()) {
      if (casa(busca, n.titulo, n.previa)) saida.push(n);
      else if (!n.trancada) {
        const doc = await this.#doc(n.id).catch(() => null);
        if (doc && casa(busca, textoPlanoDe(doc))) saida.push(n);
      }
    }
    this.#podar();
    return saida;
  }

  // ---------- a lixeira ----------

  /** Manda a nota para a lixeira (sai de vez em `DIAS_NA_LIXEIRA`). */
  apagarNota(id: string): void {
    const n = this.nota(id);
    if (!n || n.apagada !== null) return;
    this.#mudarNota(id, (m) => m.set('apagada', this.#agora()), false);
  }

  /** Tira a nota da lixeira (a pasta apagada nesse meio tempo vira "sem pasta"). */
  restaurarNota(id: string): void {
    const n = this.nota(id);
    if (!n || n.apagada === null) return;
    this.#mudarNota(id, (m) => {
      m.delete('apagada');
      m.set('pasta', n.pasta);
    });
  }

  /** Tira a nota de vez: do caderno (a marca `removida`), deste aparelho e da nuvem. */
  async removerDeVez(id: string): Promise<void> {
    if (!this.nota(id)) return;
    this.#presas.delete(id);
    await this.#remover(id);
  }

  async esvaziarLixeira(): Promise<void> {
    for (const n of this.notas({ lixeira: true })) await this.removerDeVez(n.id);
  }

  /** Tira de vez as notas que passaram de `DIAS_NA_LIXEIRA` na lixeira (sozinho ao ligar). */
  async limparLixeira(): Promise<void> {
    if (!this.caderno.podeEscrever) return;
    const limite = this.#agora() - DIAS_NA_LIXEIRA * DIA;
    for (const n of this.notas({ lixeira: true })) if (n.apagada! <= limite) await this.removerDeVez(n.id);
  }

  // ---------- as pastas ----------

  /** Uma pasta nova no fim; `null` se o nome estiver vazio. */
  criarPasta(nome: string): string | null {
    const limpo = nome.trim().slice(0, 100);
    if (!limpo) return null;
    const id = uuid4();
    const ordem = Math.max(0, ...this.pastas().map((p) => p.ordem)) + 1;
    this.caderno.mudar(() => {
      const m = new Y.Map<unknown>();
      m.set('nome', limpo);
      m.set('ordem', ordem);
      this.#pastas.set(id, m);
    });
    return id;
  }

  renomearPasta(id: string, nome: string): void {
    const limpo = nome.trim().slice(0, 100);
    const m = this.#pastas.get(id);
    if (!limpo || !(m instanceof Y.Map) || m.get('apagada') !== undefined) return;
    this.caderno.mudar(() => m.set('nome', limpo));
  }

  /** A cor da pasta (`null` = sem cor). */
  colorirPasta(id: string, cor: Cor | null): void {
    const m = this.#pastas.get(id);
    if (!(m instanceof Y.Map) || m.get('apagada') !== undefined) return;
    this.caderno.mudar(() => m.set('cor', cor));
  }

  /** Apaga a pasta; as notas dela ficam, sem pasta. */
  apagarPasta(id: string): void {
    const m = this.#pastas.get(id);
    if (!(m instanceof Y.Map) || m.get('apagada') !== undefined) return;
    this.caderno.mudar(() => {
      m.set('apagada', this.#agora());
      for (const [, n] of this.#notas.entries()) if (n instanceof Y.Map && n.get('pasta') === id) n.set('pasta', null);
    });
  }

  // ---------- a tranca (P5) ----------

  #cofres(): Array<{ readonly id: string; readonly cofre: Cofre; readonly criada: number }> {
    const saida: Array<{ id: string; cofre: Cofre; criada: number }> = [];
    for (const [id, v] of this.#trancas.entries()) {
      const o = typeof v === 'object' && v !== null ? (v as Record<string, unknown>) : null;
      const cofre = o ? lerCofre(o['cofre']) : null;
      if (cofre && ID.test(id)) saida.push({ id, cofre, criada: num(o!['criada']) ?? 0 });
    }
    return saida.sort((a, b) => a.criada - b.criada || (a.id < b.id ? -1 : 1));
  }

  /** A pessoa já criou a senha das notas trancadas? */
  get temTranca(): boolean {
    return this.#cofres().length > 0;
  }

  /**
   * A tranca de agora: a mais antiga (dois aparelhos que criaram a senha sem se ver deixam duas; as notas de cada uma
   * continuam abrindo com a senha dela).
   */
  get #atual(): string | null {
    return this.#cofres()[0]?.id ?? null;
  }

  /** A tranca está aberta neste aparelho agora? */
  get trancaAberta(): boolean {
    const a = this.#atual;
    return a !== null && this.#chaves.has(a);
  }

  /** Cria a senha das notas trancadas (só a primeira vez) e deixa a tranca aberta. */
  async criarSenha(senha: string, opcoes: OpcoesDaSenha = {}): Promise<void> {
    this.#vivo();
    if (this.temTranca) throw new ErroDasNotas('ja-tem-tranca');
    const { cofre, chave } = await criarTranca(senha, opcoes);
    const id = uuid4();
    this.caderno.mudar(() => this.#trancas.set(id, { cofre, criada: this.#agora() }));
    this.#chaves.set(id, chave);
    this.#usouTranca();
  }

  /** Abre a tranca com a senha (todas as que ela abrir); devolve se abriu alguma. */
  async abrirTranca(senha: string, opcoes: OpcoesDaSenha = {}): Promise<boolean> {
    let abriu = false;
    for (const t of this.#cofres()) {
      if (this.#chaves.has(t.id)) {
        abriu = true;
        continue;
      }
      const chave = await abrirTranca(t.cofre, senha, opcoes);
      if (chave) {
        this.#chaves.set(t.id, chave);
        abriu = true;
      }
    }
    if (abriu) this.#usouTranca();
    return abriu;
  }

  /** Fecha a tranca neste aparelho (zera as chaves da memória). */
  fecharTranca(): void {
    for (const c of this.#chaves.values()) apagarChave(c);
    this.#chaves.clear();
    if (this.#relogioDaTranca) clearTimeout(this.#relogioDaTranca);
    this.#relogioDaTranca = null;
  }

  /** Troca a senha (refaz os cofres que a antiga abre; as notas não mudam); devolve se trocou. */
  async trocarSenha(antiga: string, nova: string, opcoes: OpcoesDaSenha = {}): Promise<boolean> {
    const novos: Array<[string, Cofre, number]> = [];
    for (const t of this.#cofres()) {
      const c = await trocarSenhaDaTranca(t.cofre, antiga, nova, opcoes);
      if (c) novos.push([t.id, c, t.criada]);
    }
    if (novos.length === 0) return false;
    this.caderno.mudar(() => {
      for (const [id, cofre, criada] of novos) this.#trancas.set(id, { cofre, criada });
    });
    return true;
  }

  /**
   * Tranca a nota: um documento NOVO só com o cifrado, que toma o lugar dela no caderno; o de antes (com as versões em
   * claro) sai de vez, daqui e da nuvem. Devolve o id novo. Pede a tranca aberta.
   */
  async trancarNota(id: string): Promise<string> {
    const n = this.nota(id);
    if (!n) throw new ErroDasNotas('nao-existe');
    if (n.trancada) throw new ErroDasNotas('trancada');
    const tranca = this.#atual;
    if (!tranca) throw new ErroDasNotas('sem-tranca');
    const chave = this.#chaves.get(tranca);
    if (!chave) throw new ErroDasNotas('tranca-fechada');
    const atual = await this.#doc(id);
    // com o texto rico (ou a nota que já é rica), o cifrado é o do formato 2
    const rica = this.rico || formatoDe(atual) === 2;
    const conteudo = rica ? ricoDe(atual) : null;
    const texto = conteudo ? '' : textoDe(atual);
    const titulo = conteudo ? tituloDoPlano(textoPlano(conteudo)) : tituloDe(texto);
    const novo = uuid4();
    const doc = await this.#doc(novo);
    doc.mudar((y) => y.getMap('tranca').set('cifrado', conteudo ? cifrarNotaRica(chave, novo, conteudo) : cifrarNota(chave, novo, texto)));
    await doc.descarregar();
    this.#trocarNoCaderno(id, novo, (m) => {
      m.set('trancada', true);
      m.set('tranca', tranca);
      m.set('titulo', titulo);
      m.set('previa', '');
      if (conteudo) m.set('formato', 2);
      else m.delete('formato');
    });
    await this.#apagarDoc(id);
    this.#usouTranca();
    return novo;
  }

  /** O que a nota trancada guarda (pede a tranca aberta); `null` = ainda não chegou a este aparelho. */
  async #conteudoTrancado(id: string): Promise<ConteudoTrancado | null> {
    const { chave } = this.#daTrancada(id);
    const cifrado = (await this.#doc(id)).y.getMap('tranca').get('cifrado');
    this.#usouTranca();
    if (cifrado === undefined) return null;
    const c = decifrarConteudo(chave, id, cifrado);
    if (c === null) throw new ErroDasNotas('estragada');
    return c;
  }

  /** O texto da nota trancada em Markdown (pede a tranca aberta). A que ainda não chegou a este aparelho volta vazia. */
  async lerTrancada(id: string): Promise<string> {
    const c = await this.#conteudoTrancado(id);
    return c === null ? '' : c.formato === 1 ? c.texto : ricoParaMarkdown(c.doc);
  }

  /**
   * O documento rico da nota trancada (pede a tranca aberta; a que ainda não chegou volta vazia). Com a opção `rico`, a
   * trancada de antes (o Markdown) é gravada já no formato novo (§11.4: a trancada não tem colaboração, vale a última).
   */
  async lerTrancadaRica(id: string): Promise<No> {
    const c = await this.#conteudoTrancado(id);
    if (c === null) return docVazio();
    if (c.formato === 2) return c.doc;
    const doc = markdownParaRico(c.texto);
    if (this.rico && this.caderno.podeEscrever) await this.gravarTrancadaRica(id, doc);
    return doc;
  }

  /** Grava o texto (Markdown) da nota trancada (cifrado inteiro: vale a última gravação) e o título no caderno. */
  async gravarTrancada(id: string, texto: string): Promise<void> {
    if (texto.length > TEXTO_MAX) throw new ErroDasNotas('grande');
    if (this.rico) return this.gravarTrancadaRica(id, markdownParaRico(texto));
    const { chave } = this.#daTrancada(id);
    const doc = await this.#doc(id);
    doc.mudar((y) => y.getMap('tranca').set('cifrado', cifrarNota(chave, id, texto)));
    const titulo = tituloDe(texto);
    this.#mudarNota(id, (m) => {
      if (m.get('titulo') !== titulo) m.set('titulo', titulo);
      if (m.get('formato') !== undefined) m.delete('formato');
    });
    this.#usouTranca();
  }

  /** Grava o documento rico da nota trancada (o formato 2, cifrado inteiro) e o título no caderno. */
  async gravarTrancadaRica(id: string, conteudo: No): Promise<void> {
    conteudo.check();
    const plano = textoPlano(conteudo);
    if (plano.length > TEXTO_MAX) throw new ErroDasNotas('grande');
    const { chave } = this.#daTrancada(id);
    const doc = await this.#doc(id);
    doc.mudar((y) => y.getMap('tranca').set('cifrado', cifrarNotaRica(chave, id, conteudo)));
    const titulo = tituloDoPlano(plano);
    this.#mudarNota(id, (m) => {
      if (m.get('titulo') !== titulo) m.set('titulo', titulo);
      if (m.get('formato') !== 2) m.set('formato', 2);
    });
    this.#usouTranca();
  }

  /** Destranca a nota de vez: um documento novo com o texto em claro (rico, se ela era ou se a opção `rico`); o cifrado sai. Devolve o id novo. */
  async destrancarNota(id: string): Promise<string> {
    const c = await this.#conteudoTrancado(id);
    const conteudo = c?.formato === 2 ? c.doc : this.rico ? markdownParaRico(c?.texto ?? '') : null;
    const texto = c?.formato === 1 ? c.texto : '';
    const novo = uuid4();
    const doc = await this.#doc(novo);
    if (conteudo) doc.mudar((y) => gravarRico(y, conteudo));
    else if (texto) mudarTexto(doc, texto);
    await doc.descarregar();
    const { titulo, previa } = tituloEPrevia(doc);
    this.#trocarNoCaderno(id, novo, (m) => {
      m.delete('trancada');
      m.delete('tranca');
      m.set('titulo', titulo);
      m.set('previa', previa);
      if (conteudo) m.set('formato', 2);
      else m.delete('formato');
    });
    await this.#apagarDoc(id);
    return novo;
  }

  #daTrancada(id: string): { readonly chave: Uint8Array } {
    const n = this.nota(id);
    if (!n) throw new ErroDasNotas('nao-existe');
    if (!n.trancada) throw new ErroDasNotas('nao-trancada');
    const tranca = this.#notas.get(id)!.get('tranca');
    const chave = typeof tranca === 'string' ? this.#chaves.get(tranca) : undefined;
    if (!chave) throw new ErroDasNotas('tranca-fechada');
    return { chave };
  }

  #usouTranca(): void {
    const ms = this.#d.fecharTrancaEm ?? 300_000;
    if (this.#relogioDaTranca) clearTimeout(this.#relogioDaTranca);
    this.#relogioDaTranca = ms > 0 ? setTimeout(() => this.fecharTranca(), ms) : null;
  }

  // ---------- levar as notas para a conta ----------

  // ---------- o arquivo .ekfr (X7-1b; `arquivo.ts`) ----------

  /**
   * As notas `ids` (sem `ids`: todas fora da lixeira) num `.ekfr` do tipo `notas`, com as pastas que elas usam. A
   * trancada só entra com `trancadas: true` e a tranca aberta, e sai EM CLARO (a tela avisa antes); sem isso, fica de fora.
   */
  async exportar(o: { readonly ids?: readonly string[]; readonly trancadas?: boolean; readonly titulo?: string } = {}): Promise<Uint8Array> {
    this.#vivo();
    const lista = o.ids
      ? o.ids.map((id) => this.nota(id)).filter((n): n is NotaNoCaderno => n !== null && n.apagada === null)
      : this.notas();
    const pastas = new Map(this.pastas().map((p) => [p.id, p]));
    const usadas = new Map<string, PastaNoArquivo>();
    const notas: NotaNoArquivo[] = [];
    for (const n of lista) {
      if (n.trancada && !o.trancadas) continue;
      let texto: string;
      let rico: No | null = null;
      if (n.trancada) {
        const c = await this.#conteudoTrancado(n.id);
        if (c?.formato === 2) rico = c.doc;
        texto = c === null ? '' : c.formato === 1 ? c.texto : ricoParaMarkdown(c.doc);
      } else {
        const doc = await this.#doc(n.id);
        if (formatoDe(doc) === 2) rico = lerRico(doc.y);
        texto = rico ? ricoParaMarkdown(rico) : textoDe(doc);
      }
      const p = n.pasta ? pastas.get(n.pasta) : undefined;
      if (p) usadas.set(p.id, { nome: p.nome, ordem: p.ordem, ...(p.cor ? { cor: p.cor } : {}) });
      notas.push({ texto, ...(rico ? { rico: rico.toJSON() as JsonDoRico } : {}), pasta: p?.nome ?? null, fixada: n.fixada, cor: n.cor, criada: n.criada || null, mudou: n.mudou || null });
    }
    this.#podar();
    const ordem = [...usadas.values()].sort((a, b) => a.ordem - b.ordem);
    return notasParaEkfr({ pastas: ordem, notas }, { ...(o.titulo ? { titulo: o.titulo } : {}), agora: this.#agora() });
  }

  /**
   * Traz as notas de um `.ekfr` do tipo `notas` como notas NOVAS, nas pastas daqui com o mesmo nome (a que falta nasce),
   * com a cor, fixada e as horas do arquivo. `null` = o arquivo não serve (`lerNotasDoEkfr`); senão, quantas entraram.
   */
  async importar(bytes: Uint8Array): Promise<number | null> {
    this.#vivo();
    const dados = lerNotasDoEkfr(bytes);
    if (!dados) return null;
    const porNome = new Map<string, string>();
    for (const p of this.pastas()) if (!porNome.has(p.nome)) porNome.set(p.nome, p.id);
    for (const p of dados.pastas) {
      if (porNome.has(p.nome) || !dados.notas.some((n) => n.pasta === p.nome)) continue;
      const id = this.criarPasta(p.nome);
      if (!id) continue;
      porNome.set(p.nome, id);
      if (p.cor) this.colorirPasta(id, p.cor);
    }
    let entraram = 0;
    for (const x of dados.notas) {
      // a nota rica do arquivo entra rica (com a opção `rico`); sem ela, ou sem o `rico`, pelo Markdown
      const rico = this.rico && x.rico ? docDeJson(x.rico, { estrito: true }) : null;
      const doc = await this.criarNota({ ...(rico ? { rico } : { texto: x.texto }), pasta: x.pasta ? (porNome.get(x.pasta) ?? null) : null });
      await this.fecharNota(doc.id);
      this.#mudarNota(
        doc.id,
        (m) => {
          m.set('fixada', x.fixada);
          if (x.cor) m.set('cor', x.cor);
          if (x.criada !== null) m.set('criada', x.criada);
          if (x.mudou !== null) m.set('mudou', x.mudou);
        },
        false,
      );
      entraram++;
    }
    return entraram;
  }

  /**
   * Copia as notas daqui (fora da lixeira), as pastas e as trancas para `destino` (as notas de sem conta indo para a
   * conta, ao entrar). Os ids ficam os mesmos (o cifrado da trancada é preso ao id); a nota que o destino já tem fica
   * como está. Devolve quantas notas copiou.
   */
  async copiarPara(destino: NotasNoNucleo): Promise<number> {
    destino.caderno.mudar(() => {
      for (const p of this.pastas()) {
        if (destino.#pastas.has(p.id)) continue;
        const m = new Y.Map<unknown>();
        m.set('nome', p.nome);
        m.set('ordem', p.ordem);
        if (p.cor) m.set('cor', p.cor);
        destino.#pastas.set(p.id, m);
      }
      for (const t of this.#cofres()) if (!destino.#trancas.has(t.id)) destino.#trancas.set(t.id, { cofre: t.cofre, criada: t.criada });
    });
    let copiadas = 0;
    for (const n of this.notas()) {
      if (destino.#notas.has(n.id)) continue;
      const de = await this.#doc(n.id);
      const para = await destino.#doc(n.id);
      const rica = !n.trancada && formatoDe(de) === 2;
      if (n.trancada) {
        const cifrado = de.y.getMap('tranca').get('cifrado');
        if (typeof cifrado === 'string') para.mudar((y) => y.getMap('tranca').set('cifrado', cifrado));
      } else if (rica) para.mudar((y) => gravarRico(y, lerRico(de.y)));
      else mudarTexto(para, textoDe(de));
      await para.descarregar();
      const tranca = this.#notas.get(n.id)?.get('tranca');
      destino.caderno.mudar(() => {
        const m = new Y.Map<unknown>();
        m.set('titulo', n.titulo);
        m.set('previa', n.previa);
        m.set('pasta', n.pasta);
        m.set('fixada', n.fixada);
        m.set('cor', n.cor);
        m.set('criada', n.criada);
        m.set('mudou', n.mudou);
        if (n.trancada) {
          m.set('trancada', true);
          m.set('tranca', tranca);
        }
        if (n.ideia) m.set('ideia', n.ideia);
        if (rica || (n.trancada && n.formato === 2)) m.set('formato', 2);
        if (n.copia) m.set('copia', true);
        destino.#notas.set(n.id, m);
      });
      copiadas++;
      this.#podar();
      destino.#podar();
    }
    return copiadas;
  }

  // ---------- a rede ----------

  estadoDaRede(): EstadoDaRede | null {
    return this.#sinc?.estado() ?? null;
  }

  aoMudarRede(f: (e: EstadoDaRede) => void): () => void {
    this.#ouvintesDaRede.add(f);
    return () => void this.#ouvintesDaRede.delete(f);
  }

  /** O app mostrou certificados novos ao porteiro: os avisos olham de novo. */
  olharAvisos(): void {
    void this.#sinc?.olharAvisos();
  }

  /** A troca "o que eu tenho" de novo (depois de o porteiro aprender um aparelho novo, ou para mandar tudo agora). */
  async sincronizarAgora(): Promise<void> {
    await this.descarregar();
    await this.#sinc?.abrirEspaco(this.espaco.nome, async () => this.#documentos(), this.espaco.sal);
  }

  /** Grava agora o que estava esperando (sair da página). */
  async descarregar(): Promise<void> {
    await Promise.all([this.caderno, ...[...this.#abertas.values()].map((a) => a.doc)].map((d) => d.descarregar().catch(() => undefined)));
  }

  async fechar(): Promise<void> {
    if (this.#fechado) return;
    this.#fechado = true;
    this.fecharTranca();
    if (this.#refazer) clearTimeout(this.#refazer);
    // a conversão que já começou termina (a espera pela nuvem desiste ao ver o fechado)
    await Promise.all([...this.#convertendo.values(), this.#resolvendo ?? Promise.resolve()].map((p) => p.catch(() => undefined)));
    await Promise.all([...this.#abrindo.values()].map((p) => p.catch(() => undefined)));
    for (const [id] of this.#abertas) await this.#fecharDoc(id);
    await this.caderno.fechar().catch(() => undefined);
    for (const f of this.#parar) f();
    this.#parar.length = 0;
    await this.#sinc?.fechar().catch(() => undefined);
    this.#lider?.soltar();
    this.#ouvintes.clear();
    this.#ouvintesDaRede.clear();
  }

  // ---------- por dentro ----------

  #vivo(): void {
    if (this.#fechado) throw new ErroDasNotas('fechado');
  }

  async #conferir(): Promise<number> {
    const { armazem, porteiro } = this.#d;
    let feitas = 0;
    for (const id of this.#documentos()) {
      if (this.#fechado) break;
      if (!(await temAparelhoRevogado(armazem, porteiro, id).catch(() => false))) continue;
      const doc = id === this.caderno.id ? this.caderno : await this.#doc(id).catch(() => null);
      if (doc && (await refazerBaseSeRevogado(doc, { emDia: () => this.#baixou(id) }))) feitas++;
    }
    return feitas;
  }

  /** O documento já tem o que a nuvem tem dele (o de aparelho revogado não conta)? Sem nuvem, sim. */
  #baixou(doc: string): Promise<boolean> {
    const nuvem = this.#d.nuvem;
    if (!nuvem) return Promise.resolve(true);
    return esperarBaixar({
      armazem: this.#d.armazem,
      docs: [doc],
      nuvem: () => nuvem(this.espaco),
      revogado: (ap) => {
        const x = this.#d.porteiro.aparelho(ap);
        return !x.ok && x.erro === 'revogado';
      },
      espera: this.#d.esperaDaNuvem ?? 10_000,
      parar: () => this.#fechado,
    });
  }

  #mudarNota(id: string, f: (m: Y.Map<unknown>) => void, mudou = true): void {
    const m = this.#notas.get(id);
    if (!(m instanceof Y.Map) || m.get('removida') !== undefined || !this.caderno.podeEscrever) return;
    this.caderno.mudar(() => {
      f(m);
      if (mudou) m.set('mudou', this.#agora());
    });
  }

  /**
   * No caderno, a nota `velha` dá lugar à `nova` (os dados dela, mais `f`) e fica com a marca `removida` e a `migradaPara`
   * (a tela de outro aparelho segue a nota), mais a `marca` (o `vetor` da conversão). `mudou: false` guarda a hora de antes
   * (a conversão não é uma mudança de quem escreve).
   */
  #trocarNoCaderno(velha: string, nova: string, f: (m: Y.Map<unknown>) => void, o: { readonly mudou?: boolean; readonly marca?: Record<string, unknown> } = {}): void {
    const v = this.#notas.get(velha)!;
    this.caderno.mudar(() => {
      const m = new Y.Map<unknown>();
      for (const k of ['pasta', 'fixada', 'cor', 'criada', 'mudou', 'ideia', 'apagada', 'trancada', 'tranca', 'formato', 'copia']) if (v.get(k) !== undefined) m.set(k, v.get(k));
      f(m);
      // (o `m` ainda não está no documento: o `get` dele não vê o que se pôs; a hora de antes vem da `v`)
      if (o.mudou !== false || num(v.get('mudou')) === null) m.set('mudou', this.#agora());
      this.#notas.set(nova, m);
      this.#marcarRemovida(v, { ...o.marca, migradaPara: nova });
    });
    const presa = this.#presas.get(velha);
    if (presa) {
      this.#presas.delete(velha);
      this.#presas.set(nova, presa);
    }
  }

  /** A marca `removida` (a hora, e o que vier em `extra`: a `migradaPara`, o `vetor`; o título e a prévia saem do caderno). */
  #marcarRemovida(m: Y.Map<unknown>, extra: Record<string, unknown> = {}): void {
    for (const k of [...m.keys()]) m.delete(k);
    m.set('removida', this.#agora());
    for (const [k, v] of Object.entries(extra)) if (v !== undefined) m.set(k, v);
  }

  async #remover(id: string, extra?: Record<string, unknown>): Promise<void> {
    const m = this.#notas.get(id);
    if (!(m instanceof Y.Map)) return;
    this.caderno.mudar(() => this.#marcarRemovida(m, extra));
    await this.caderno.descarregar().catch(() => undefined);
    await this.#apagarDoc(id);
  }

  /** Apaga o documento da nota daqui e da nuvem. */
  async #apagarDoc(id: string): Promise<void> {
    this.#apagadasAqui.add(id);
    await this.#fecharDoc(id);
    await this.#d.armazem.apagarDocumento(id).catch(() => undefined);
    await this.#d.apagarDoc?.(this.espaco.nome, id).catch(() => false);
  }

  /**
   * As notas que outro aparelho removeu saem deste também; a que saiu com o `vetor` (convertida, ou a perdedora de uma
   * conversão) antes guarda o que só este aparelho tinha dela (`#resgatar`).
   */
  #apagarRemovidas(): void {
    for (const [id, m] of this.#notas.entries()) {
      if (!(m instanceof Y.Map) || m.get('removida') === undefined || this.#apagadasAqui.has(id)) continue;
      this.#apagadasAqui.add(id);
      this.#presas.delete(id);
      const vetor = m.get('vetor');
      const antes = typeof vetor === 'string' ? this.#resgatar(id, vetor, m.get('migradaPara')).catch(() => undefined) : Promise.resolve();
      void antes.then(() => this.#fecharDoc(id)).then(() => this.#d.armazem.apagarDocumento(id).catch(() => undefined));
    }
  }

  #mudouCaderno(): void {
    if (this.#fechado) return;
    this.#apagarRemovidas();
    if (this.#perdedoras().length) void this.resolverMigracoes();
    // uma nota nova (de outro aparelho) entra na troca do espaço: o que dela ainda falta aqui é pedido de novo
    const ids = this.#documentos().join(',');
    if (ids !== this.#ids) {
      const antes = this.#ids;
      this.#ids = ids;
      if (antes && this.#sinc && !this.#refazer) {
        this.#refazer = setTimeout(() => {
          this.#refazer = null;
          if (!this.#fechado) void this.#sinc?.abrirEspaco(this.espaco.nome, async () => this.#documentos(), this.espaco.sal).catch(() => undefined);
        }, 300);
      }
    }
    for (const f of this.#ouvintes) f();
  }

  /** Os documentos do espaço: o caderno e as notas que não saíram de vez. */
  #documentos(): string[] {
    const ids = [this.caderno.id];
    for (const [id, m] of this.#notas.entries()) if (m instanceof Y.Map && m.get('removida') === undefined && ID.test(id)) ids.push(id);
    return ids;
  }

  async #ligarRede(): Promise<void> {
    const lider = this.#d.lider(`${nomeDasAbas(this.pessoa)}:notas`);
    this.#lider = lider;
    const sinc = new Sincronizador({
      armazem: this.#d.armazem,
      abrir: async (id, esp) => (esp === this.espaco.nome ? this.#paraReceber(id) : null),
      transportes: this.#d.caminhos(),
      aparelho: new TransporteAparelho(this.#d.canal),
      lider,
      ...(this.#d.conflitos ? { conflitos: this.#d.conflitos } : {}),
    });
    this.#sinc = sinc;
    this.#parar.push(
      sinc.vigiar(this.caderno),
      sinc.aoMudar((e) => {
        for (const f of this.#ouvintesDaRede) f(e);
      }),
    );
    for (const a of this.#abertas.values()) this.#parar.push(sinc.vigiar(a.doc));
    this.#ids = this.#documentos().join(',');
    if (lider && !lider.ehLider) await Promise.race([lider.quandoLider(), dormir(1500)]);
    await sinc.abrirEspaco(this.espaco.nome, async () => this.#documentos(), this.espaco.sal);
  }

  /** O documento a que chegou um envelope: o caderno, ou a nota (aberta na hora); a que saiu de vez, não. */
  async #paraReceber(id: string): Promise<Documento | null> {
    if (id === this.caderno.id) return this.caderno;
    if (this.#fechado || !ID.test(id) || this.#apagadasAqui.has(id)) return null;
    const m = this.#notas.get(id);
    if (m instanceof Y.Map && m.get('removida') !== undefined) return null;
    return this.#doc(id).catch(() => null);
  }

  /** A nota aberta na memória (abre se preciso). */
  #doc(id: string): Promise<Documento> {
    const a = this.#abertas.get(id);
    if (a) {
      a.usado = this.#agora();
      return Promise.resolve(a.doc);
    }
    const ja = this.#abrindo.get(id);
    if (ja) return ja;
    const p = (async () => {
      const doc = await Documento.abrir({
        id,
        tipo: TIPO_NOTA,
        armazem: this.#d.armazem,
        identidade: this.#d.identidade,
        chaveiro: chaveiroDaPessoa(id, this.#d.geracoes()),
        porteiro: this.#d.porteiro,
        canal: this.#d.canal,
        ...(this.#d.aoRecusar ? { aoRecusar: this.#d.aoRecusar } : {}),
      });
      this.#abertas.set(id, { doc, usado: this.#agora(), parar: this.#sinc ? this.#sinc.vigiar(doc) : () => undefined });
      this.#podar();
      return doc;
    })().finally(() => this.#abrindo.delete(id));
    this.#abrindo.set(id, p);
    return p;
  }

  #soltar(id: string): void {
    const n = (this.#presas.get(id) ?? 0) - 1;
    if (n > 0) this.#presas.set(id, n);
    else this.#presas.delete(id);
  }

  /** Fecha as notas que passaram de `abertasMax` (as usadas há mais tempo; as que a tela abriu ficam). */
  #podar(): void {
    const max = this.#d.abertasMax ?? 30;
    const livres = [...this.#abertas.entries()].filter(([id]) => !this.#presas.has(id));
    if (livres.length <= max) return;
    livres.sort((a, b) => a[1].usado - b[1].usado);
    for (const [id] of livres.slice(0, livres.length - max)) void this.#fecharDoc(id);
  }

  async #fecharDoc(id: string): Promise<void> {
    const a = this.#abertas.get(id);
    if (!a) return;
    this.#abertas.delete(id);
    a.parar();
    await a.doc.fechar().catch(() => undefined);
  }
}
