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
 */
import { chaveiroDaPessoa, indiceDaPessoa, lerCofre, type Cofre, type Identidade, type OpcoesDaSenha } from '@ekfrase/identidade';
import { Documento, nomeDasAbas, refazerBaseSeRevogado, temAparelhoRevogado, Y, type Armazem, type CanalDeAbas, type ConflitoDeAparelho, type Lider, type Porteiro } from '@ekfrase/sincronia';
import { esperarBaixar, nomeDoEspaco, Sincronizador, TransporteAparelho, type EstadoDaRede, type Espaco, type Resumo, type Transporte } from '@ekfrase/transporte';
import { bytesToHex, randomBytes } from '@noble/hashes/utils.js';
import { lerNotasDoEkfr, notasParaEkfr, type NotaNoArquivo, type PastaNoArquivo } from './arquivo.ts';
import { casa, previaDe, TEXTO_MAX, tituloDe } from './texto.ts';
import { abrirTranca, apagarChave, cifrarNota, criarTranca, decifrarNota, trocarSenhaDaTranca } from './tranca.ts';

export const TIPO_NOTA = 'nota';
export const TIPO_CADERNO = 'notas-caderno';
/** Quanto a nota fica na lixeira antes de sair de vez. */
export const DIAS_NA_LIXEIRA = 30;
/** As cores de uma nota (a tela tira o tom de cada uma dos tokens do Guia de Arte). */
export const CORES = ['amarelo', 'verde', 'azul', 'rosa', 'roxo', 'cinza'] as const;
export type Cor = (typeof CORES)[number];
const DIA = 86_400_000;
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
}

export interface Pasta {
  readonly id: string;
  readonly nome: string;
  readonly ordem: number;
}

export class ErroDasNotas extends Error {
  readonly codigo: 'sem-geracao' | 'nao-existe' | 'trancada' | 'nao-trancada' | 'sem-tranca' | 'ja-tem-tranca' | 'tranca-fechada' | 'estragada' | 'grande' | 'fechado';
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

/** O texto da nota (o `Y.Text`). */
export function textoDe(doc: Documento): string {
  return doc.y.getText('texto').toString();
}

/**
 * Troca o texto da nota pelo `novo` mudando só o pedaço do meio que difere (o começo e o fim iguais ficam: o que outro
 * aparelho escreveu ali ao mesmo tempo não se perde).
 */
export function mudarTexto(doc: Documento, novo: string): void {
  if (novo.length > TEXTO_MAX) throw new ErroDasNotas('grande');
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
    });
    const n = new NotasNoNucleo(d, caderno, { nome, sal });
    await n.#ligarRede();
    n.#apagarRemovidas();
    await n.limparLixeira();
    void n.conferirRevogacoes();
    return n;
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
    };
  }

  /** Uma nota do caderno (também da lixeira), ou `null`. */
  nota(id: string): NotaNoCaderno | null {
    const m = this.#notas.get(id);
    return m instanceof Y.Map ? this.#ler(id, m) : null;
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
      saida.push({ id, nome, ordem: num(m.get('ordem')) ?? 0 });
    }
    return saida.sort((a, b) => a.ordem - b.ordem || a.nome.localeCompare(b.nome) || (a.id < b.id ? -1 : 1));
  }

  /** Avisa a cada mudança do caderno (daqui, de outra aba ou de outro aparelho). */
  aoMudar(f: () => void): () => void {
    this.#ouvintes.add(f);
    return () => void this.#ouvintes.delete(f);
  }

  // ---------- as notas ----------

  /** Uma nota nova (com o texto, se vier) e aberta. */
  async criarNota(o: { readonly texto?: string; readonly pasta?: string | null } = {}): Promise<Documento> {
    this.#vivo();
    const texto = o.texto ?? '';
    if (texto.length > TEXTO_MAX) throw new ErroDasNotas('grande');
    const id = uuid4();
    const agora = this.#agora();
    this.caderno.mudar(() => {
      const m = new Y.Map<unknown>();
      m.set('titulo', tituloDe(texto));
      m.set('previa', previaDe(texto));
      m.set('pasta', this.#pastaValida(o.pasta ?? null));
      m.set('fixada', false);
      m.set('criada', agora);
      m.set('mudou', agora);
      this.#notas.set(id, m);
    });
    const doc = await this.abrirNota(id);
    if (texto) mudarTexto(doc, texto);
    return doc;
  }

  /** Abre uma nota (não trancada) para a tela; fica na memória até `fecharNota`. */
  async abrirNota(id: string): Promise<Documento> {
    this.#vivo();
    const n = this.nota(id);
    if (!n) throw new ErroDasNotas('nao-existe');
    if (n.trancada) throw new ErroDasNotas('trancada');
    this.#presas.set(id, (this.#presas.get(id) ?? 0) + 1);
    try {
      return await this.#doc(id);
    } catch (e) {
      this.#soltar(id);
      throw e;
    }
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
    if (textoDe(doc).trim() !== '') return false;
    this.#presas.delete(id);
    await this.#remover(id);
    return true;
  }

  /** O texto da nota mudou: o caderno guarda o título, a prévia e a hora (a tela chama a cada pausa). */
  tocar(id: string): void {
    const n = this.nota(id);
    const a = this.#abertas.get(id);
    if (!n || n.trancada || !a || !this.caderno.podeEscrever) return;
    const texto = textoDe(a.doc);
    const titulo = tituloDe(texto);
    const previa = previaDe(texto);
    if (titulo === n.titulo && previa === n.previa) return;
    this.#mudarNota(id, (m) => {
      m.set('titulo', titulo);
      m.set('previa', previa);
    });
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
        if (doc && casa(busca, textoDe(doc))) saida.push(n);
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
    const texto = textoDe(await this.#doc(id));
    const novo = uuid4();
    const doc = await this.#doc(novo);
    doc.mudar((y) => y.getMap('tranca').set('cifrado', cifrarNota(chave, novo, texto)));
    await doc.descarregar();
    this.#trocarNoCaderno(id, novo, (m) => {
      m.set('trancada', true);
      m.set('tranca', tranca);
      m.set('titulo', tituloDe(texto));
      m.set('previa', '');
    });
    await this.#apagarDoc(id);
    this.#usouTranca();
    return novo;
  }

  /** O texto da nota trancada (pede a tranca aberta). A que ainda não chegou a este aparelho volta vazia. */
  async lerTrancada(id: string): Promise<string> {
    const { chave } = this.#daTrancada(id);
    const cifrado = (await this.#doc(id)).y.getMap('tranca').get('cifrado');
    this.#usouTranca();
    if (cifrado === undefined) return '';
    const texto = decifrarNota(chave, id, cifrado);
    if (texto === null) throw new ErroDasNotas('estragada');
    return texto;
  }

  /** Grava o texto da nota trancada (cifrado inteiro: vale a última gravação) e o título no caderno. */
  async gravarTrancada(id: string, texto: string): Promise<void> {
    if (texto.length > TEXTO_MAX) throw new ErroDasNotas('grande');
    const { chave } = this.#daTrancada(id);
    const doc = await this.#doc(id);
    doc.mudar((y) => y.getMap('tranca').set('cifrado', cifrarNota(chave, id, texto)));
    const titulo = tituloDe(texto);
    this.#mudarNota(id, (m) => {
      if (m.get('titulo') !== titulo) m.set('titulo', titulo);
    });
    this.#usouTranca();
  }

  /** Destranca a nota de vez: um documento novo com o texto em claro; o cifrado sai. Devolve o id novo. */
  async destrancarNota(id: string): Promise<string> {
    const texto = await this.lerTrancada(id);
    const novo = uuid4();
    const doc = await this.#doc(novo);
    if (texto) mudarTexto(doc, texto);
    await doc.descarregar();
    this.#trocarNoCaderno(id, novo, (m) => {
      m.delete('trancada');
      m.delete('tranca');
      m.set('titulo', tituloDe(texto));
      m.set('previa', previaDe(texto));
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
      const texto = n.trancada ? await this.lerTrancada(n.id) : textoDe(await this.#doc(n.id));
      const p = n.pasta ? pastas.get(n.pasta) : undefined;
      if (p) usadas.set(p.id, { nome: p.nome, ordem: p.ordem });
      notas.push({ texto, pasta: p?.nome ?? null, fixada: n.fixada, cor: n.cor, criada: n.criada || null, mudou: n.mudou || null });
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
      if (id) porNome.set(p.nome, id);
    }
    let entraram = 0;
    for (const x of dados.notas) {
      const doc = await this.criarNota({ texto: x.texto, pasta: x.pasta ? (porNome.get(x.pasta) ?? null) : null });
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
        destino.#pastas.set(p.id, m);
      }
      for (const t of this.#cofres()) if (!destino.#trancas.has(t.id)) destino.#trancas.set(t.id, { cofre: t.cofre, criada: t.criada });
    });
    let copiadas = 0;
    for (const n of this.notas()) {
      if (destino.#notas.has(n.id)) continue;
      const de = await this.#doc(n.id);
      const para = await destino.#doc(n.id);
      if (n.trancada) {
        const cifrado = de.y.getMap('tranca').get('cifrado');
        if (typeof cifrado === 'string') para.mudar((y) => y.getMap('tranca').set('cifrado', cifrado));
      } else mudarTexto(para, textoDe(de));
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

  /** No caderno, a nota `velha` dá lugar à `nova` (os dados dela, mais `f`) e fica com a marca `removida`. */
  #trocarNoCaderno(velha: string, nova: string, f: (m: Y.Map<unknown>) => void): void {
    const v = this.#notas.get(velha)!;
    this.caderno.mudar(() => {
      const m = new Y.Map<unknown>();
      for (const k of ['pasta', 'fixada', 'cor', 'criada', 'ideia', 'apagada', 'trancada', 'tranca']) if (v.get(k) !== undefined) m.set(k, v.get(k));
      f(m);
      m.set('mudou', this.#agora());
      this.#notas.set(nova, m);
      this.#marcarRemovida(v);
    });
    const presa = this.#presas.get(velha);
    if (presa) {
      this.#presas.delete(velha);
      this.#presas.set(nova, presa);
    }
  }

  /** A marca `removida` (só a hora: o título e a prévia saem do caderno). */
  #marcarRemovida(m: Y.Map<unknown>): void {
    for (const k of [...m.keys()]) m.delete(k);
    m.set('removida', this.#agora());
  }

  async #remover(id: string): Promise<void> {
    const m = this.#notas.get(id);
    if (!(m instanceof Y.Map)) return;
    this.caderno.mudar(() => this.#marcarRemovida(m));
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

  /** As notas que outro aparelho removeu saem deste também. */
  #apagarRemovidas(): void {
    for (const [id, m] of this.#notas.entries()) {
      if (!(m instanceof Y.Map) || m.get('removida') === undefined || this.#apagadasAqui.has(id)) continue;
      this.#apagadasAqui.add(id);
      this.#presas.delete(id);
      void this.#fecharDoc(id).then(() => this.#d.armazem.apagarDocumento(id).catch(() => undefined));
    }
  }

  #mudouCaderno(): void {
    if (this.#fechado) return;
    this.#apagarRemovidas();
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
