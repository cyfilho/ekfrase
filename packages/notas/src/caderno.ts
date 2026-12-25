// SPDX-License-Identifier: MPL-2.0

/**
 * O NOTAS NO NÚCLEO (X7-1; `docs/notas/PLANO.md` §10, DEC-P083). Sem tela e sem o navegador: o que é do navegador (o
 * IndexedDB, a ponte, as travas entre as abas) chega pelas `Dependencias`, e o teste usa as da memória.
 *
 * - **O CADERNO** (`notas-caderno`): o documento-índice só da pessoa (id, espaço e chaves tirados da geração 1, como o
 *   `maker-mundos`), com as pastas, as tranças (os cofres da senha das trancadas) e, de cada nota, o título, a prévia, a
 *   pasta, fixada, a cor, as horas e a ideia que ela virou.
 * - **CADA NOTA** é um documento `nota` (UUID v4): o texto num `Y.Text` (`texto`); a trancada, só o cifrado no `Y.Map`
 *   `tranca`. As chaves saem das gerações da pessoa (`chaveiroDaPessoa`).
 * - **UM ESPAÇO SÓ** (o do caderno) para o caderno e todas as notas (a ponte aceita 100 espaços por conta e 5.000
 *   documentos por espaço) e **UM SINCRONIZADOR**, com a trava `<pessoa>:notas` entre as abas. A nota de que chega um
 *   envelope abre na hora (e fica entre as `abertasMax` mais recentes na memória).
 * - **APAGAR, RESTAURAR E TROCAR** (AP-4, 25/12/2026) são da base: o `CicloDoEspaco` do `packages/sincronia`
 *   (`docs/protocolo/ciclo/`; a lixeira de 48 h). Aqui não há marca nem prazo: a nota que `acabou` some das listas, e a
 *   entrada dela no caderno fica até o fim ser definitivo, porque restaurar precisa da pasta e da cor.
 * - **TRANCAR** uma nota faz um documento NOVO só com o cifrado e TROCA o de antes por ele; destrancar de vez faz o
 *   contrário. O texto em claro de antes sai dos aparelhos e da nuvem com as 48 h da base. A chave aberta da tranca fica
 *   só na memória e se fecha sozinha depois de `fecharTrancaEm` sem usar.
 * - **O TEXTO RICO** (N1; `docs/notas/PLANO.md` §11, DEC-P091), com a opção `rico` das `Dependencias`: a nota nova nasce
 *   rica (`formato: 2`, o `Y.XmlFragment` `rico`); a nota de antes (o Markdown no `Y.Text`) vira, ao ser aberta, uma nota
 *   rica NOVA (`#converter`, §11.4), que guarda de qual veio (`migradaDe`). Dois aparelhos que convertem juntos: fica a de
 *   menor id; a outra é trocada por ela se ninguém escreveu nela, ou fica como `copia` (`juntarConvertidas`).
 * - **AS MARCAS DE ANTES** (até a AP-4): `apagada` (a lixeira de 30 dias) e `removida` (saiu de vez, com a `migradaPara` e
 *   o `vetor` da conversão). Ninguém mais as escreve, mas continuam lidas, porque há cadernos com elas e pode haver um
 *   aparelho sem atualizar: a nota na lixeira de antes completa os 30 dias (P-AP1) e a `removida` sai daqui sem levar o
 *   que só este aparelho tinha (`#sairDeAntes`).
 */
import { chaveiroDaPessoa, doBase64url, indiceDaPessoa, lerCofre, type Cofre, type Identidade, type OpcoesDaSenha } from '@ekfrase/identidade';
import {
  CicloDoEspaco,
  copiarDocumento,
  Documento,
  ErroDeSincronia,
  IndiceDoCiclo,
  nomeDasAbas,
  refazerBaseSeRevogado,
  temAparelhoRevogado,
  TIPO_DO_INDICE_DO_CICLO,
  Y,
  type Armazem,
  type CanalDeAbas,
  type ConflitoDeAparelho,
  type Lider,
  type MotivoDaRecusa,
  type Porteiro,
  type Registro,
} from '@ekfrase/sincronia';
import { esperarBaixar, nomeDoEspaco, Sincronizador, TransporteAparelho, type EstadoDaRede, type Espaco, type Resumo, type Transporte } from '@ekfrase/transporte';
import { sha256 } from '@noble/hashes/sha2.js';
import { bytesToHex, randomBytes } from '@noble/hashes/utils.js';
import { lerNotasDoEkfr, notasParaEkfr, type NotaNoArquivo, type PastaNoArquivo } from './arquivo.ts';
import { docDeJson, docVazio, formatoDoY, gravarRico, lerRico, markdownParaRico, ricoParaMarkdown, textoPlano, type JsonDoRico, type No } from '@ekfrase/rico';
import { casa, previaDe, previaDoPlano, TEXTO_MAX, tituloDe, tituloDoPlano } from './texto.ts';
import { abrirTranca, apagarChave, cifrarNota, cifrarNotaRica, criarTranca, decifrarConteudo, trocarSenhaDaTranca, type ConteudoTrancado } from './tranca.ts';

export const TIPO_NOTA = 'nota';
export const TIPO_CADERNO = 'notas-caderno';
/** As cores de uma nota (a tela tira o tom de cada uma dos tokens do Guia de Arte). */
export const CORES = ['amarelo', 'verde', 'azul', 'rosa', 'roxo', 'cinza'] as const;
export type Cor = (typeof CORES)[number];
const DIA = 86_400_000;
/** Quantos dias fica na lixeira a nota que foi para lá antes da AP-4 (P-AP1; as de agora seguem as 48 h da base). */
const DIAS_DE_ANTES = 30;
/** O tipo das raízes de uma nota, para as cópias da base. */
const RAIZES = { texto: 'texto', rico: 'xml', meta: 'mapa', tranca: 'mapa' } as const;
const ID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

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
  /** Na lixeira de antes da AP-4 desde (ms); `null` = fora dela. A que a base apagou não aparece no caderno. */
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

/**
 * MIGRAÇÃO das marcas de antes da AP-4: na nota que outro aparelho tirou (`removida`), há aqui algo que ele não viu? Com o
 * `vetor` da conversão, pela comparação do Yjs; sem ele, pelo que este aparelho escreveu depois da marca.
 */
function temAlemDaMarca(doc: Documento, m: Y.Map<unknown>, registros: readonly Registro[], eu: string): boolean {
  const vetor = m.get('vetor');
  if (typeof vetor !== 'string') return registros.some((r) => r.aparelho === eu && r.tipo === 'atualizacao' && r.recebido > (num(m.get('removida')) ?? 0));
  let deles: Map<number, number>;
  try {
    deles = Y.decodeStateVector(doBase64url(vetor) ?? new Uint8Array());
  } catch {
    deles = new Map();
  }
  return [...Y.decodeStateVector(Y.encodeStateVector(doc.y))].some(([c, n]) => n > (deles.get(c) ?? 0));
}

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

/** O documento acabou por outro aparelho no mesmo instante: a troca já não tem o que encerrar. Os outros erros seguem. */
function aceitarFim(e: unknown): void {
  if (!(e instanceof ErroDeSincronia && e.codigo === 'fim')) throw e;
}

/** Grava o cifrado feito para esta nota (a cópia deixa de precisar do id da de antes). */
function porCifrado(doc: Documento, cifrado: string): void {
  doc.mudar((y) => {
    y.getMap('tranca').set('cifrado', cifrado);
    y.getMap('tranca').delete('de');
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
  /** O ciclo de vida das notas (apagar, restaurar, trocar; AP-4): as telas comuns o recebem (`Ciclo.tsx` do `packages/interface`). */
  #ciclo!: CicloDoEspaco;
  /** O índice do ciclo da pessoa (a lixeira e as perguntas de todos os apps), um documento num espaço só dele. */
  readonly indiceDoCiclo: IndiceDoCiclo;
  readonly #espacoDoIndice: Espaco;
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
  #juntando: Promise<void> | null = null;
  #juntarDeNovo = false;
  /** As notas ricas vazias de verdade que o `refazerTitulos` já olhou (o `mudou` de quando olhou). */
  readonly #semTitulo = new Map<string, number>();
  readonly #ouvintes = new Set<() => void>();
  readonly #ouvintesDaRede = new Set<(e: EstadoDaRede) => void>();

  private constructor(d: Dependencias, caderno: Documento, espaco: Espaco, indice: IndiceDoCiclo, espacoDoIndice: Espaco) {
    this.#d = d;
    this.pessoa = d.pessoa;
    this.eu = d.identidade.endereco;
    this.caderno = caderno;
    this.espaco = espaco;
    this.indiceDoCiclo = indice;
    this.#espacoDoIndice = espacoDoIndice;
    this.#agora = d.agora ?? Date.now;
  }

  /**
   * Liga o Notas no núcleo: abre o caderno, o índice do ciclo e o ciclo das notas (do armazém), liga o sincronizador (espera
   * a primeira volta com a nuvem se esta aba for a líder) e acerta o que ficou das marcas de antes.
   */
  static async ligar(d: Dependencias): Promise<NotasNoNucleo> {
    const g1 = d.geracoes().get(1);
    if (!g1) throw new ErroDasNotas('sem-geracao');
    /** Um documento só da pessoa, com o espaço dele. */
    const daPessoa = async (qual: string, tipo: string) => {
      const { doc, sal } = indiceDaPessoa(g1, qual);
      const nome = nomeDoEspaco(d.pessoa, sal);
      if (!nome) throw new ErroDasNotas('sem-geracao');
      const documento = await Documento.abrir({
        id: doc,
        tipo,
        armazem: d.armazem,
        identidade: d.identidade,
        chaveiro: chaveiroDaPessoa(doc, d.geracoes()),
        porteiro: d.porteiro,
        canal: d.canal,
        ...(d.aoRecusar ? { aoRecusar: d.aoRecusar } : {}),
      });
      return { documento, espaco: { nome, sal } };
    };
    const caderno = await daPessoa('notas', TIPO_CADERNO);
    const indice = await daPessoa('ciclo', TIPO_DO_INDICE_DO_CICLO);
    const n = new NotasNoNucleo(d, caderno.documento, caderno.espaco, new IndiceDoCiclo(indice.documento), indice.espaco);
    await n.#ligarCiclo();
    await n.#ligarRede();
    n.#apagarRemovidas();
    void n.limparLixeiraDeAntes().catch(() => undefined);
    void n.conferirRevogacoes();
    void n
      .#acabarTrocas()
      .catch(() => undefined)
      .then(() => n.juntarConvertidas());
    void n.#tirarAcabadas();
    return n;
  }

  /** O ciclo de vida das notas, para as telas comuns (a lixeira e os conflitos). */
  get ciclo(): CicloDoEspaco {
    return this.#ciclo;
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
    if (!ID.test(id) || m.get('removida') !== undefined || this.#ciclo.acabou(id)) return null;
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

  /** Uma nota do caderno (também a da lixeira de antes), ou `null` se não existe ou acabou. */
  nota(id: string): NotaNoCaderno | null {
    const m = this.#notas.get(id);
    return m instanceof Y.Map ? this.#ler(id, m) : null;
  }

  /**
   * Onde está agora a nota que virou outra (convertida, trancada, destrancada): o id dela; `null` se a nota ainda está aqui
   * ou foi apagada. A tela segue por aqui.
   */
  migradaPara(id: string): string | null {
    let atual = id;
    for (let passo = 0; passo < 16; passo++) {
      if (this.nota(atual)) return atual === id ? null : atual;
      const m = this.#notas.get(atual);
      // a marca de antes da AP-4, o sucessor do fim, ou (dois aparelhos trocaram juntos) a que ficou das duas
      const para = (m instanceof Y.Map ? m.get('migradaPara') : undefined) ?? this.#ciclo.estado(atual).sucessor ?? this.#vindasDe(atual)[0];
      if (typeof para !== 'string' || !ID.test(para)) return null;
      atual = para;
    }
    return null;
  }

  /** As notas de agora que vieram de `id`, a que fica primeiro: a trancada antes, depois a de menor id (igual em todo aparelho). */
  #vindasDe(id: string): string[] {
    const saida: NotaNoCaderno[] = [];
    for (const [de, m] of this.#notas.entries()) {
      const n = m instanceof Y.Map && m.get('migradaDe') === id ? this.#ler(de, m) : null;
      if (n) saida.push(n);
    }
    return saida.sort((a, b) => Number(b.trancada) - Number(a.trancada) || (a.id < b.id ? -1 : 1)).map((n) => n.id);
  }

  /**
   * As notas (as fixadas primeiro, depois da que mudou por último), ou só as da lixeira de antes da AP-4 (da apagada por
   * último; as de agora estão no `ciclo.lixeira()`). `pasta`: só as daquela pasta (`null` = as sem pasta); sem ela, todas.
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
    if (!(await this.#emDia(id, this.#d.esperaDaConversao ?? 3000))) return this.migradaPara(id) ?? id;
    // enquanto esperava, outro aparelho pode ter convertido (ou trancado, ou apagado)
    const agora = this.nota(id);
    if (!agora) return this.migradaPara(id) ?? id;
    if (agora.trancada || agora.formato === 2 || formatoDe(velha) === 2) return id;
    // se não der para converter (o armazém cheio), a nota abre como era; a próxima vez tenta de novo
    return this.#converter(id, velha).catch(() => this.migradaPara(id) ?? id);
  }

  /**
   * A conversão: uma nota rica NOVA com o conteúdo da de antes, que toma o lugar dela (a pasta, a cor, fixada, as horas e a
   * ideia vão junto) e guarda o `hashDoTexto` do que foi convertido. Devolve o id novo.
   */
  async #converter(id: string, velha: Documento): Promise<string> {
    const novo = uuid4();
    const doc = await this.#doc(novo);
    const texto = textoDe(velha);
    const por = (md: string, m: Y.Map<unknown>) => {
      const rico = markdownParaRico(md);
      doc.mudar((y) => gravarRico(y, rico));
      const plano = textoPlano(rico);
      m.set('formato', 2);
      m.set('titulo', tituloDoPlano(plano));
      m.set('previa', previaDoPlano(plano));
      m.set('hashDoTexto', resumoDe(ricoParaMarkdown(rico)));
    };
    await this.#trocar(id, doc, (m) => por(texto, m), {
      mudou: false,
      conferir: (m) => {
        const agora = textoDe(velha);
        if (agora !== texto) por(agora, m);
      },
    });
    return novo;
  }

  /** O documento tem o que a nuvem tem dele? Sem nuvem (só neste aparelho), sim; sem resposta da nuvem, não (na hora). */
  async #emDia(id: string, espera: number): Promise<boolean> {
    const nuvem = this.#d.nuvem;
    // o que acabou não tem o que esperar: o que passa do retrato nunca sobe nem desce
    if (!nuvem || this.#ciclo.acabou(id)) return true;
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
      parar: () => this.#fechado || this.#ciclo.acabou(id),
    });
  }

  /**
   * Dois aparelhos trocaram a mesma nota sem se ver (cada um fez a sua nova). Os dois fins apontam sucessores diferentes, e a
   * base não escolhe entre eles; aqui fica a primeira do `#vindasDe`. A outra é trocada por ela se ninguém escreveu nela
   * depois (o texto dá o mesmo `hashDoTexto`); se escreveram, ou não dá para saber, fica como uma nota a mais (`copia`).
   * Roda ao ligar e quando o caderno ou o ciclo mudam; devolve quando acabou.
   */
  juntarConvertidas(): Promise<void> {
    if (this.#juntando) {
      this.#juntarDeNovo = true;
      return this.#juntando;
    }
    this.#juntando = (async () => {
      do {
        this.#juntarDeNovo = false;
        await this.#juntar().catch(() => undefined);
      } while (this.#juntarDeNovo && !this.#fechado);
    })().finally(() => (this.#juntando = null));
    return this.#juntando;
  }

  /** As notas a mais que vieram da mesma, com a que fica no lugar delas. */
  #repetidas(): Array<{ readonly id: string; readonly fica: string }> {
    const saida: Array<{ id: string; fica: string }> = [];
    const origens = new Set<string>();
    for (const m of this.#notas.values()) if (m instanceof Y.Map && typeof m.get('migradaDe') === 'string') origens.add(m.get('migradaDe') as string);
    for (const de of origens) {
      const vindas = this.#vindasDe(de);
      // a de antes da AP-4 já tinha escolhido, na marca `migradaPara`
      const origem = this.#notas.get(de);
      const marcada = origem instanceof Y.Map ? origem.get('migradaPara') : undefined;
      const fica = vindas.find((x) => x === marcada) ?? vindas[0];
      for (const id of vindas) if (fica && id !== fica) saida.push({ id, fica });
    }
    return saida;
  }

  async #juntar(): Promise<void> {
    if (!this.caderno.podeEscrever) return;
    for (const { id, fica } of this.#repetidas()) {
      if (this.#fechado) return;
      // só com o documento inteiro aqui (o que ainda não chegou não é "ninguém escreveu")
      if (!(await this.#emDia(id, this.#d.esperaDaConversao ?? 3000))) continue;
      const doc = await this.#doc(id).catch(() => null);
      const n = this.nota(id);
      if (!doc || !n || this.#fechado || (!n.trancada && doc.y.getXmlFragment('rico').length === 0)) continue;
      if (!this.#repetidas().some((x) => x.id === id && x.fica === fica)) continue;
      const hash = this.#notas.get(id)?.get('hashDoTexto');
      const intacta = () => !n.trancada && typeof hash === 'string' && resumoDe(textoDe(doc)) === hash;
      if (intacta()) {
        await this.#ciclo.trocar(id, fica, n.titulo).catch(aceitarFim);
        // o que chegou de outro aparelho entre a conferência e o fim está no retrato: ninguém mais o guardaria
        if (!intacta()) await this.#copiar(doc, id, fica);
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
   * O app fechou entre pôr a nota nova no caderno e o fim da de antes: a troca acaba agora, se o texto da de antes é o mesmo
   * que foi convertido. Se não for (ou na trancada, em que não dá para comparar), as duas ficam à vista.
   */
  async #acabarTrocas(): Promise<void> {
    if (!this.caderno.podeEscrever) return;
    for (const [, m] of [...this.#notas.entries()]) {
      const [de, hash] = m instanceof Y.Map ? [m.get('migradaDe'), m.get('hashDoTexto')] : [];
      const n = typeof de === 'string' && typeof hash === 'string' ? this.nota(de) : null;
      if (!n || n.trancada || this.#fechado) continue;
      const doc = await this.#doc(n.id).catch(() => null);
      const fica = this.#vindasDe(n.id)[0];
      if (doc && fica && formatoDe(doc) === 1 && resumoDe(ricoParaMarkdown(ricoDe(doc))) === hash) await this.#ciclo.trocar(n.id, fica, n.titulo).catch(aceitarFim);
    }
  }

  // ---------- as cópias (os ganchos da base e a migração) ----------

  /** Copia o que está em `doc` para uma nota nova ao lado de `fica`. */
  async #copiar(doc: Documento, de: string, fica: string | null): Promise<void> {
    const copia = await this.#doc(uuid4());
    await copiarDocumento(doc.y, copia, { raizes: RAIZES });
    await this.#porCopia(copia, de, fica);
  }

  /**
   * Põe no caderno a nota que recebeu a cópia de `de`. No resgate, ao lado da `fica` (a pasta, a cor e fixada dela), com o
   * aviso de `copia`; no "Manter" (`fica` = `null`), no lugar da própria `de`. Só volta com o caderno gravado: a base diz que
   * tratou o fim logo depois. Não espera por nenhum método do ciclo (ele está esperando por aqui).
   */
  async #porCopia(copia: Documento, de: string, fica: string | null): Promise<void> {
    const tranca = copia.y.getMap('tranca');
    const trancada = typeof tranca.get('cifrado') === 'string';
    // o cifrado é preso ao id da nota em que foi feito: a cópia guarda qual era, até a próxima gravação
    if (trancada && tranca.get('de') === undefined) copia.mudar(() => tranca.set('de', de));
    await copia.descarregar();
    // no resgate, a nota vazia não vira cópia
    if (fica !== null && !trancada && textoPlanoDe(copia).trim() === '') return void this.#jogarFora(copia.id).catch(() => undefined);
    const origem = this.#notas.get(de);
    const antes = (k: string): unknown => (origem instanceof Y.Map ? origem.get(k) : undefined);
    const destino = fica === null ? null : (this.nota(fica) ?? this.nota(this.migradaPara(fica) ?? ''));
    const { titulo, previa } = trancada ? { titulo: typeof antes('titulo') === 'string' ? antes('titulo') : '', previa: '' } : tituloEPrevia(copia);
    const agora = this.#agora();
    this.caderno.mudar(() => {
      const m = new Y.Map<unknown>();
      m.set('titulo', titulo);
      m.set('previa', previa);
      m.set('pasta', destino ? destino.pasta : this.#pastaValida(antes('pasta')));
      m.set('fixada', destino ? destino.fixada : antes('fixada') === true);
      m.set('cor', destino ? destino.cor : ehCor(antes('cor')) ? antes('cor') : null);
      m.set('criada', (fica === null ? num(antes('criada')) : null) ?? agora);
      m.set('mudou', agora);
      if (fica === null && typeof antes('ideia') === 'string') m.set('ideia', antes('ideia'));
      if (trancada) {
        m.set('trancada', true);
        m.set('tranca', antes('tranca') ?? this.#atual);
      }
      if (trancada ? antes('formato') === 2 : formatoDe(copia) === 2) m.set('formato', 2);
      if (fica !== null) m.set('copia', true);
      this.#notas.set(copia.id, m);
    });
    await this.caderno.descarregar();
  }

  /** Apaga de vez, sem passar pela lixeira da pessoa (a nota nova que ficou vazia, a que os 30 dias de antes venceram). */
  async #jogarFora(id: string, nome = ''): Promise<void> {
    await this.#ciclo.apagar([{ doc: id, nome }]);
    await this.#ciclo.apagarDeVez([id]);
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
    await this.#ciclo.apagar([{ doc: id, nome: '' }]);
    // o texto de outro aparelho que chegou nesse meio tempo está no retrato do fim: a nota volta
    if (textoPlanoDe(doc).trim() !== '') {
      await this.#ciclo.restaurar([id]);
      return false;
    }
    await this.#ciclo.apagarDeVez([id]);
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

  /** Manda a nota para a lixeira da base (48 h). */
  async apagarNota(id: string): Promise<void> {
    // o título do que a pessoa acabou de escrever (é o nome na lixeira)
    this.tocar(id);
    const n = this.nota(id);
    if (!n || n.apagada !== null) return;
    await this.#ciclo.apagar([{ doc: id, nome: n.titulo }]);
  }

  /** Tira a nota da lixeira (a de agora ou a de antes). Lança `definitivo` se as 48 h já passaram. */
  async restaurarNota(id: string): Promise<void> {
    if (this.#ciclo.acabou(id)) return this.#ciclo.restaurar([id]);
    const n = this.nota(id);
    if (!n || n.apagada === null) return;
    this.#mudarNota(id, (m) => {
      m.delete('apagada');
      m.set('pasta', n.pasta);
    });
  }

  /** Apaga a nota sem volta: ela não aparece na lixeira, e o conteúdo sai dos aparelhos e da nuvem com as 48 h da base. */
  async removerDeVez(id: string): Promise<void> {
    const n = this.nota(id);
    if (!n) return this.#ciclo.apagarDeVez([id]);
    this.#presas.delete(id);
    await this.#jogarFora(id, n.titulo);
    // a marca de antes sai: se um conflito trouxer a nota de volta, ela não volta para a lixeira de 30 dias
    const m = this.#notas.get(id);
    if (m instanceof Y.Map && m.get('apagada') !== undefined) this.caderno.mudar(() => m.delete('apagada'));
  }

  /** As notas que já estavam na lixeira antes da AP-4, com os dias que faltam para completar os 30 (P-AP1). */
  lixeiraDeAntes(): Array<{ readonly nota: NotaNoCaderno; readonly dias: number }> {
    return this.notas({ lixeira: true }).map((nota) => ({ nota, dias: Math.max(0, Math.ceil(DIAS_DE_ANTES - (this.#agora() - nota.apagada!) / DIA)) }));
  }

  /** Quantas notas há na lixeira (as de agora e as de antes). */
  quantasNaLixeira(): number {
    return this.#ciclo.lixeira().length + this.notas({ lixeira: true }).length;
  }

  /** Tira de vez as notas da lixeira de antes que completaram os 30 dias (sozinho ao ligar), só em dia com a nuvem. */
  async limparLixeiraDeAntes(): Promise<void> {
    const vencidas = () => this.lixeiraDeAntes().filter((x) => x.dias === 0);
    // outro aparelho pode ter restaurado: sem o caderno em dia, fica para a próxima vez
    if (!this.caderno.podeEscrever || vencidas().length === 0 || !(await this.#baixou(this.caderno.id))) return;
    for (const { nota } of vencidas()) if (!this.#fechado) await this.removerDeVez(nota.id);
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
   * Tranca a nota: um documento NOVO só com o cifrado, que toma o lugar dela no caderno; o de antes, com o texto em claro,
   * é trocado por ele e sai dos aparelhos e da nuvem com as 48 h da base. Devolve o id novo. Pede a tranca aberta.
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
    const novo = uuid4();
    const doc = await this.#doc(novo);
    const texto = textoDe(atual);
    const por = (m: Y.Map<unknown>) => {
      // com o texto rico (ou a nota que já é rica), o cifrado é o do formato 2
      const conteudo = this.rico || formatoDe(atual) === 2 ? ricoDe(atual) : null;
      doc.mudar((y) => y.getMap('tranca').set('cifrado', conteudo ? cifrarNotaRica(chave, novo, conteudo) : cifrarNota(chave, novo, textoDe(atual))));
      m.set('trancada', true);
      m.set('tranca', tranca);
      m.set('titulo', conteudo ? tituloDoPlano(textoPlano(conteudo)) : tituloDe(textoDe(atual)));
      m.set('previa', '');
      if (conteudo) m.set('formato', 2);
      else m.delete('formato');
    };
    await this.#trocar(id, doc, por, { conferir: (m) => void (textoDe(atual) !== texto && por(m)) });
    this.#usouTranca();
    return novo;
  }

  /** O que a nota trancada guarda (pede a tranca aberta); `null` = ainda não chegou a este aparelho. */
  async #conteudoTrancado(id: string): Promise<ConteudoTrancado | null> {
    const { chave } = this.#daTrancada(id);
    const tranca = (await this.#doc(id)).y.getMap('tranca');
    const cifrado = tranca.get('cifrado');
    this.#usouTranca();
    if (cifrado === undefined) return null;
    // a cópia de uma trancada (`#porCopia`) guarda o id da nota em que o cifrado foi feito
    const de = tranca.get('de');
    const c = decifrarConteudo(chave, typeof de === 'string' && ID.test(de) ? de : id, cifrado);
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
    porCifrado(doc, cifrarNota(chave, id, texto));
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
    porCifrado(doc, cifrarNotaRica(chave, id, conteudo));
    const titulo = tituloDoPlano(plano);
    this.#mudarNota(id, (m) => {
      if (m.get('titulo') !== titulo) m.set('titulo', titulo);
      if (m.get('formato') !== 2) m.set('formato', 2);
    });
    this.#usouTranca();
  }

  /** Destranca a nota de vez: um documento novo com o texto em claro (rico, se ela era ou se a opção `rico`) no lugar do cifrado. Devolve o id novo. */
  async destrancarNota(id: string): Promise<string> {
    const { chave } = this.#daTrancada(id);
    const c = await this.#conteudoTrancado(id);
    // o cifrado ainda não chegou a este aparelho: destrancar agora faria uma nota vazia
    if (c === null) throw new ErroDasNotas('estragada');
    const tranca = (await this.#doc(id)).y.getMap('tranca');
    const novo = uuid4();
    const doc = await this.#doc(novo);
    const cifrado = tranca.get('cifrado');
    const por = (c: ConteudoTrancado, m: Y.Map<unknown>) => {
      const conteudo = c.formato === 2 ? c.doc : this.rico ? markdownParaRico(c.texto) : null;
      if (conteudo) doc.mudar((y) => gravarRico(y, conteudo));
      else mudarTexto(doc, c.formato === 1 ? c.texto : '');
      const { titulo, previa } = tituloEPrevia(doc);
      m.delete('trancada');
      m.delete('tranca');
      m.set('titulo', titulo);
      m.set('previa', previa);
      if (conteudo) m.set('formato', 2);
      else m.delete('formato');
    };
    await this.#trocar(id, doc, (m) => por(c, m), {
      conferir: (m) => {
        const agora = tranca.get('cifrado');
        if (agora === cifrado) return;
        const de = tranca.get('de');
        const novoConteudo = decifrarConteudo(chave, typeof de === 'string' && ID.test(de) ? de : id, agora);
        if (novoConteudo) por(novoConteudo, m);
      },
    });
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
      if (destino.#notas.has(n.id) || destino.#ciclo.acabou(n.id)) continue;
      const de = await this.#doc(n.id);
      const para = await destino.#doc(n.id);
      const rica = !n.trancada && formatoDe(de) === 2;
      if (n.trancada) {
        for (const k of ['cifrado', 'de']) {
          const v = de.y.getMap('tranca').get(k);
          if (typeof v === 'string') para.mudar((y) => y.getMap('tranca').set(k, v));
        }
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
    await this.#abrirEspacos();
  }

  /** Grava agora o que estava esperando (sair da página). */
  async descarregar(): Promise<void> {
    await Promise.all([this.caderno, this.indiceDoCiclo.documento, ...[...this.#abertas.values()].map((a) => a.doc)].map((d) => d.descarregar().catch(() => undefined)));
  }

  async fechar(): Promise<void> {
    if (this.#fechado) return;
    this.#fechado = true;
    this.fecharTranca();
    if (this.#refazer) clearTimeout(this.#refazer);
    // a conversão que já começou termina (a espera pela nuvem desiste ao ver o fechado)
    await Promise.all([...this.#convertendo.values(), this.#juntando ?? Promise.resolve()].map((p) => p.catch(() => undefined)));
    // o ciclo acaba o que está fazendo (ele abre notas) antes de elas fecharem
    await this.#ciclo.fechar().catch(() => undefined);
    await Promise.all([...this.#abrindo.values()].map((p) => p.catch(() => undefined)));
    for (const [id] of this.#abertas) await this.#fecharDoc(id);
    await this.caderno.fechar().catch(() => undefined);
    await this.indiceDoCiclo.documento.fechar().catch(() => undefined);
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
      if (this.#ciclo.acabou(id)) continue;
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
      parar: () => this.#fechado || this.#ciclo.acabou(doc),
    });
  }

  #mudarNota(id: string, f: (m: Y.Map<unknown>) => void, mudou = true): void {
    const m = this.#notas.get(id);
    if (!(m instanceof Y.Map) || m.get('removida') !== undefined || this.#ciclo.acabou(id) || !this.caderno.podeEscrever) return;
    this.caderno.mudar(() => {
      f(m);
      if (mudou) m.set('mudou', this.#agora());
    });
  }

  /**
   * A nota `nova` (já criada) toma o lugar da `velha`: a entrada dela no caderno (os dados da `velha`, mais o que `por` põe,
   * que também grava o conteúdo) e, só depois de gravada, o fim `trocado` da base. O que chegou de outro aparelho entre a
   * leitura e o fim está no retrato dele, e quem escreveu não o guardaria: o `conferir` o leva para a nova. `mudou: false`
   * guarda a hora de antes (a conversão não é uma mudança de quem escreve).
   */
  async #trocar(velha: string, nova: Documento, por: (m: Y.Map<unknown>) => void, o: { readonly mudou?: boolean; readonly conferir: (m: Y.Map<unknown>) => void }): Promise<void> {
    const v = this.#notas.get(velha)!;
    const nome = this.nota(velha)?.titulo ?? '';
    const m = new Y.Map<unknown>();
    this.caderno.mudar(() => {
      this.#notas.set(nova.id, m);
      for (const k of ['pasta', 'fixada', 'cor', 'criada', 'mudou', 'ideia', 'trancada', 'tranca', 'formato', 'copia']) if (v.get(k) !== undefined) m.set(k, v.get(k));
      por(m);
      m.set('migradaDe', velha);
      if (o.mudou !== false || num(v.get('mudou')) === null) m.set('mudou', this.#agora());
    });
    await nova.descarregar();
    await this.caderno.descarregar();
    try {
      await this.#ciclo.trocar(velha, nova.id, nome).catch(aceitarFim);
    } catch (e) {
      // sem o fim, a de antes continua valendo, e a nova não fica como uma segunda
      this.caderno.mudar(() => this.#notas.delete(nova.id));
      void this.#jogarFora(nova.id).catch(() => undefined);
      throw e;
    }
    this.caderno.mudar(() => o.conferir(m));
    await nova.descarregar();
    const presa = this.#presas.get(velha);
    if (presa) {
      this.#presas.delete(velha);
      this.#presas.set(nova.id, presa);
    }
  }

  /**
   * MIGRAÇÃO das marcas de antes da AP-4: a nota `removida` por um aparelho que ainda não tinha o ciclo da base sai deste
   * também, e antes o que só este aparelho tinha dela vira uma nota `copia`. A nuvem já a apagou.
   */
  #apagarRemovidas(): void {
    for (const [id, m] of this.#notas.entries()) {
      if (!(m instanceof Y.Map) || m.get('removida') === undefined || this.#apagadasAqui.has(id)) continue;
      this.#apagadasAqui.add(id);
      this.#presas.delete(id);
      // se a cópia falhar, nada sai: a próxima vez que o app ligar tenta de novo
      void this.#sairDeAntes(id, m).catch(() => undefined);
    }
  }

  async #sairDeAntes(id: string, m: Y.Map<unknown>): Promise<void> {
    if (this.#ciclo.acabou(id)) return;
    const { armazem } = this.#d;
    const registros = await armazem.registros(id);
    if (registros.length > 0 && !this.#fechado) {
      const doc = await this.#doc(id);
      const para = m.get('migradaPara');
      if (temAlemDaMarca(doc, m, registros, this.eu)) await this.#copiar(doc, id, typeof para === 'string' ? para : '');
    }
    await this.#fecharDoc(id);
    await armazem.apagarDocumento(id);
  }

  /** As notas cujo fim é definitivo saem do caderno (com o título e a prévia), menos a que ainda espera uma resposta aqui. */
  async #tirarAcabadas(): Promise<void> {
    if (this.#lider && !this.#lider.ehLider) return;
    // depois do que o ciclo está fazendo: o "Manter" tarde demais ainda lê a pasta e a cor da entrada
    await this.#ciclo.atualizar().catch(() => undefined);
    if (this.#fechado || !this.caderno.podeEscrever) return;
    const comPergunta = new Set(this.#ciclo.perguntas().map((p) => p.doc));
    const saem = [...this.#notas.keys()].filter((id) => !comPergunta.has(id) && this.#ciclo.estado(id).estado === 'definitivo');
    if (saem.length > 0) this.caderno.mudar(() => saem.forEach((id) => this.#notas.delete(id)));
  }

  /** O ciclo das notas: o que a base precisa saber e onde ela põe cada cópia. */
  async #ligarCiclo(): Promise<void> {
    const { armazem, identidade, porteiro, canal } = this.#d;
    this.#ciclo = await CicloDoEspaco.abrir({
      espaco: this.espaco.nome,
      app: 'notas',
      armazem,
      identidade,
      pessoa: this.pessoa,
      dona: this.pessoa,
      porteiro,
      chaveiroDe: (id) => chaveiroDaPessoa(id, this.#d.geracoes()),
      abrir: (id) => (id === this.caderno.id ? Promise.resolve(this.caderno) : ID.test(id) ? this.#doc(id).catch(() => null) : Promise.resolve(null)),
      documentos: () => this.#documentosDaqui(),
      indice: this.indiceDoCiclo,
      ganchos: {
        novoDocumento: () => this.#doc(uuid4()),
        aoResgatar: (copia, de, sucessor) => this.#porCopia(copia, de, sucessor),
        aoManterNovo: (copia, de) => this.#porCopia(copia, de, null),
        // o espaço do Notas é um índice da pessoa, que nenhuma tela apaga inteiro: falhar deixa a pergunta aberta
        aoGuardarCopia: () => Promise.reject(new Error('o caderno não se apaga inteiro')),
        raizes: () => RAIZES,
      },
      temNuvem: () => this.#sinc?.temNuvem ?? false,
      canal,
      agora: this.#agora,
    });
    const mudouCaderno = () => this.#mudouCaderno();
    this.caderno.y.on('update', mudouCaderno);
    this.#parar.push(
      this.#ciclo.aoMudar(() => {
        if (this.#fechado) return;
        if (this.#repetidas().length) void this.juntarConvertidas();
        void this.#tirarAcabadas();
        this.#avisar();
      }),
      this.indiceDoCiclo.aoMudar(() => this.#avisar()),
    );
  }

  #avisar(): void {
    if (!this.#fechado) for (const f of this.#ouvintes) f();
  }

  #mudouCaderno(): void {
    if (this.#fechado) return;
    this.#apagarRemovidas();
    if (this.#repetidas().length) void this.juntarConvertidas();
    // uma nota nova (de outro aparelho) entra na troca do espaço: o que dela ainda falta aqui é pedido de novo
    const ids = this.#documentos().join(',');
    if (ids !== this.#ids) {
      const antes = this.#ids;
      this.#ids = ids;
      if (antes && this.#sinc && !this.#refazer) {
        this.#refazer = setTimeout(() => {
          this.#refazer = null;
          if (!this.#fechado) void this.#abrirEspacos().catch(() => undefined);
        }, 300);
      }
    }
    this.#avisar();
  }

  /** Os documentos do espaço: o caderno e as notas que não saíram de vez. */
  #documentos(): string[] {
    const ids = [this.caderno.id];
    for (const [id, m] of this.#notas.entries()) if (m instanceof Y.Map && m.get('removida') === undefined && ID.test(id)) ids.push(id);
    return ids;
  }

  /**
   * Os mesmos, mais as notas guardadas aqui que o caderno já não tem: outro aparelho as trocou, e o que só este escreveu
   * nelas ainda tem de encontrar o fim. (As `removida` de antes não: a nuvem as apagou.)
   */
  async #documentosDaqui(): Promise<string[]> {
    const ids = new Set(this.#documentos());
    for (const { id, tipo } of await this.#d.armazem.documentos()) if (tipo === TIPO_NOTA && ID.test(id) && !this.#removida(id)) ids.add(id);
    return [...ids];
  }

  #removida(id: string): boolean {
    const m = this.#notas.get(id);
    return this.#apagadasAqui.has(id) || (m instanceof Y.Map && m.get('removida') !== undefined);
  }

  /** Abre (ou refaz a troca de) os dois espaços: o das notas e o do índice do ciclo. */
  async #abrirEspacos(): Promise<void> {
    const indice = this.#espacoDoIndice;
    await Promise.all([
      this.#sinc?.abrirEspaco(indice.nome, async () => [this.indiceDoCiclo.documento.id], indice.sal),
      this.#sinc?.abrirEspaco(this.espaco.nome, () => this.#documentosDaqui(), this.espaco.sal),
    ]);
  }

  async #ligarRede(): Promise<void> {
    const lider = this.#d.lider(`${nomeDasAbas(this.pessoa)}:notas`);
    this.#lider = lider;
    const sinc = new Sincronizador({
      armazem: this.#d.armazem,
      abrir: async (id, esp) => {
        if (esp === this.#espacoDoIndice.nome) return id === this.indiceDoCiclo.documento.id ? this.indiceDoCiclo.documento : null;
        return esp === this.espaco.nome ? this.#paraReceber(id) : null;
      },
      ciclo: (esp) => (esp === this.espaco.nome ? this.#ciclo : null),
      transportes: this.#d.caminhos(),
      aparelho: new TransporteAparelho(this.#d.canal),
      lider,
      ...(this.#d.conflitos ? { conflitos: this.#d.conflitos } : {}),
    });
    this.#sinc = sinc;
    this.#parar.push(
      sinc.vigiar(this.caderno),
      sinc.vigiar(this.indiceDoCiclo.documento),
      sinc.aoMudar((e) => {
        for (const f of this.#ouvintesDaRede) f(e);
      }),
    );
    for (const a of this.#abertas.values()) this.#parar.push(sinc.vigiar(a.doc));
    this.#ids = this.#documentos().join(',');
    if (lider && !lider.ehLider) await Promise.race([lider.quandoLider(), dormir(1500)]);
    await this.#abrirEspacos();
  }

  /** O documento a que chegou um envelope: o caderno, ou a nota (aberta na hora, também a que acabou); a `removida` de antes, não. */
  async #paraReceber(id: string): Promise<Documento | null> {
    if (id === this.caderno.id) return this.caderno;
    if (this.#fechado || !ID.test(id) || this.#removida(id)) return null;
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
        ciclo: this.#ciclo,
        agora: this.#agora,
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
