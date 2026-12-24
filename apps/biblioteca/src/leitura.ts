// SPDX-License-Identifier: MPL-2.0

/**
 * A LEITURA NO NÚCLEO (X10; `docs/ARQUITETURA.md` §6.2 e §12.2): cada livro do inventário tem um documento `leitura`
 * cifrado no núcleo (Yjs), com o capítulo/fração onde a pessoa parou e as anotações por `id`, sincronizado entre os
 * aparelhos da pessoa num espaço único da Biblioteca (`biblioteca`).
 *
 * O inventário em si (`livros` + contagem pública de leitores) continua na ponte porque é público; os dados privados
 * da leitura (onde parou e anotações) moram aqui e migram silenciosamente da ponte (`inventario/item`) na primeira vez.
 *
 * UM SINCRONIZADOR POR PESSOA (RA-5/M2): o espaço `biblioteca` é um só para todos os livros, então quem cuida dele é a
 * `BibliotecaNoNucleo` (um `Sincronizador` e um líder entre as abas), como o caderno do Notas. O que chega de qualquer
 * livro abre o documento dele na hora e fica no armazém, com o livro aberto na tela ou não; nada é jogado fora, e o
 * cursor do espaço na ponte só anda sobre o que ficou guardado. O `LeituraNoNucleo` é só o documento de um livro.
 */
import { chaveiroDaPessoa, indiceDaPessoa, type Identidade } from '@ekfrase/identidade';
import { contarForaDaBase, Documento, MAX_SEM_BASE, nomeDasAbas, refazerBaseSeLonga, refazerBaseSeRevogado, temAparelhoRevogado, Y, type Armazem, type CanalDeAbas, type ConflitoDeAparelho, type Lider, type Porteiro } from '@ekfrase/sincronia';
import { esperarBaixar, nomeDoEspaco, resumoDoArmazem, Sincronizador, subiuTudo, TransporteAparelho, type Espaco, type EstadoDaRede, type ResumoDaNuvem, type Transporte } from '@ekfrase/transporte';
import { lerDados, type Anotacao, type DadosLivro } from './anotacoes.ts';

export const TIPO_LEITURA = 'leitura';

export interface DependenciasDaLeitura {
  readonly pessoa: string;
  readonly identidade: Identidade;
  readonly geracoes: () => ReadonlyMap<number, Uint8Array>;
  readonly armazem: Armazem;
  readonly porteiro: Porteiro;
  readonly canal: CanalDeAbas | null;
  readonly caminhos: () => Transporte[];
  readonly lider: (nome: string) => Lider | null;
  readonly conflitos?: () => readonly ConflitoDeAparelho[];
  readonly agora?: () => number;
  /** Os livros do inventário (os ids do catálogo): os documentos deles entram na troca do espaço (RA-5/M2). */
  readonly livros?: () => readonly string[];
  /** Quantos documentos de livros que a tela não segura ficam abertos na memória (os usados há mais tempo fecham). */
  readonly abertosMax?: number;
  /**
   * O que a nuvem tem do espaço (a `docs/fronteira`); `null` = a ponte não respondeu. Sem isto (só no aparelho), não há
   * nuvem para conferir, e a marca da migração não vai à ponte (RA-5/S2).
   */
  readonly nuvem?: (espaco: Espaco) => Promise<ResumoDaNuvem | null>;
  /** Quanto esperar a nuvem antes da base depois da revogação (ms; 10 s). Sem ficar em dia, a base fica para depois (RA-5/S1). */
  readonly esperaDaNuvem?: number;
  /**
   * Quanto a fração rolada no mesmo capítulo espera para ir ao documento (ms; 3 min, RA-5/B2): cada rolagem viraria um
   * envelope para sempre. O capítulo novo, o `descarregar` e o `fechar` levam na hora.
   */
  readonly esperaDaPosicao?: number;
  /** Quantos envelopes sem base um livro aguenta antes de ganhar uma ao abrir a biblioteca (200, RA-5/B2). */
  readonly maxSemBase?: number;
}

/**
 * A MARCA DA MIGRAÇÃO NA PONTE (RA-5/S2; §12.1, regras 1 e 4): depois de o documento `leitura` migrado estar na nuvem,
 * o `inventario/item` passa a ser `{ migrado: <data ISO>, antes: <os dados de antes> | null }`. Com a marca, nenhum
 * aparelho migra de novo (espera o documento descer); o `antes` fica 30 dias e depois sai.
 */
export interface MarcaDaPonte {
  readonly migrado: string;
  readonly antes: DadosLivro | null;
}

/** O `inventario/item` lido: a marca (se já migrado) e os dados de antes (os do `antes`, ou os do item sem marca). */
export interface ItemDaPonte {
  readonly marca: MarcaDaPonte | null;
  readonly dados: DadosLivro | null;
  /** Quando o livro entrou no inventário (o `adicionado_em` da ponte): mais novo que o `desde` do documento = saiu e voltou (RA-5/M3). */
  readonly adicionadoEm?: string;
}

export const DIAS_DO_ANTES = 30;
const DIA = 24 * 60 * 60 * 1000;

/** Lê os `dados` do `inventario/item` (com a marca ou do jeito de antes) e, se veio, o `adicionado_em` do item. */
export function lerItemDaPonte(dados: unknown, adicionadoEm?: unknown): ItemDaPonte {
  const quando = typeof adicionadoEm === 'string' && instanteDaPonte(adicionadoEm) !== null ? { adicionadoEm } : {};
  if (!dados || typeof dados !== 'object') return { marca: null, dados: null, ...quando };
  const d = dados as Record<string, unknown>;
  if (typeof d['migrado'] === 'string' && Number.isFinite(Date.parse(d['migrado']))) {
    const antes = d['antes'] && typeof d['antes'] === 'object' ? lerDados(d['antes']) : null;
    return { marca: { migrado: d['migrado'], antes }, dados: antes, ...quando };
  }
  return { marca: null, dados: lerDados(dados), ...quando };
}

/**
 * O instante de uma data da ponte (o `DATETIME` do MySQL, `AAAA-MM-DD HH:MM:SS`, ou ISO), em ms. O `DATETIME` vem sem
 * fuso: é lido como UTC, o que basta, porque só é comparado com outro da mesma coluna (RA-5/M3).
 */
export function instanteDaPonte(s: string): number | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2}):(\d{2})(?:\.\d+)?$/.exec(s.trim());
  const t = m ? Date.UTC(+m[1]!, +m[2]! - 1, +m[3]!, +m[4]!, +m[5]!, +m[6]!) : Date.parse(s);
  return Number.isFinite(t) ? t : null;
}

/** O que o leitor mostra e grava sem o núcleo ligado (o cofre trancado ou a falha ao ligar). */
export interface SemNucleo {
  /** Os dados para mostrar (`null` = nada: o livro sem resposta da ponte). */
  readonly dados: DadosLivro | null;
  /** Com a marca na ponte, nada é gravado no `inventario/item` (RA-5/M1). */
  readonly soLer: boolean;
  /** Grava no `inventario/item` (do jeito de antes) só sem a marca; devolve se gravou. */
  readonly gravar: (d: DadosLivro) => boolean;
}

/**
 * O caminho de antes, sem o núcleo (RA-5/M1). Sem a marca (ninguém migrou ainda), segue como antes: mostra e grava os
 * dados do `inventario/item`. Com a marca, o documento `leitura` é o que vale: gravar ali sumiria quando o cofre abrisse
 * (e deixaria o texto da pessoa em claro no servidor, contra a §6.2), então fica só leitura, com o `antes` à vista.
 */
export function semNucleo(item: ItemDaPonte | undefined, gravarNaPonte: (d: DadosLivro) => unknown): SemNucleo {
  if (item?.marca) return { dados: item.dados ?? { capitulo: 1, fracao: 0, anotacoes: [] }, soLer: true, gravar: () => false };
  return {
    dados: item?.dados ?? null,
    soLer: false,
    gravar: (d) => {
      gravarNaPonte(d);
      return true;
    },
  };
}

export interface OpcoesDaMarca {
  /** Grava a marca no `inventario/item` (`true` = a ponte gravou). */
  readonly gravarMarca: (m: MarcaDaPonte) => Promise<boolean>;
  readonly agora?: () => number;
  /** Quanto esperar o documento chegar à nuvem antes de desistir da marca nesta abertura (ms). */
  readonly espera?: number;
  /** De quanto em quanto tempo perguntar à nuvem enquanto espera (ms). */
  readonly intervalo?: number;
}

export interface ResultadoDaMarca {
  readonly migrou: boolean;
  /**
   * A migração foi conferida (RA-5/B4): na memória e lida de volta do armazém. `false` = não conferiu, e a marca não vai à
   * ponte (os outros aparelhos não podem parar de migrar por uma migração que não se sabe se ficou); o app anota no
   * diagnóstico. `true` também quando não havia o que migrar.
   */
  readonly conferido: boolean;
  /**
   * A marca na ponte (gravada, ou regravada sem o `antes`): `true` quando a ponte gravou. Corre à parte, porque espera o
   * documento chegar à nuvem; a tela não espera por ela.
   */
  readonly marca: Promise<boolean>;
}

/**
 * Abre a leitura de um livro com a migração da §12.1 (RA-5/S2):
 * - `item` `undefined` = a ponte não respondeu: nada (RA-5/S3);
 * - com a marca, ninguém migra: o documento desce da nuvem; depois de 30 dias (e com o documento aqui e na nuvem), o
 *   `antes` sai da marca;
 * - sem a marca, migra só se a nuvem respondeu e não tem o documento (outro aparelho já migrou e ainda não marcou: espera
 *   descer), ou se não há nuvem (só no aparelho). Depois, com o documento na nuvem, grava a marca. O aparelho que migrou
 *   antes deste conserto (o documento já marcado, a ponte sem a marca) também grava.
 *
 * Depois, o `desde` (RA-5/M3): se o livro saiu do inventário e voltou, as anotações e a posição de antes saem.
 */
export async function migrarComMarca(leitura: LeituraNoNucleo, item: ItemDaPonte | undefined, o: OpcoesDaMarca): Promise<ResultadoDaMarca> {
  if (item) leitura.lembrarItem(item.adicionadoEm);
  const r = await migrar(leitura, item, o);
  if (item) leitura.conferirDesde(item.adicionadoEm);
  return r;
}

async function migrar(leitura: LeituraNoNucleo, item: ItemDaPonte | undefined, o: OpcoesDaMarca): Promise<ResultadoDaMarca> {
  const agora = o.agora ?? Date.now;
  const nada: ResultadoDaMarca = { migrou: false, conferido: true, marca: Promise.resolve(false) };
  const naoConferiu = (migrou: boolean): ResultadoDaMarca => ({ migrou, conferido: false, marca: Promise.resolve(false) });
  if (item === undefined) return nada;
  if (item.marca) {
    const { migrado, antes } = item.marca;
    if (!antes || agora() - Date.parse(migrado) <= DIAS_DO_ANTES * DIA || !leitura.jaMigrado()) return nada;
    const marca = (async () => {
      const n = await leitura.naNuvem();
      if (typeof n !== 'object' || !n.emDia) return false;
      return o.gravarMarca({ migrado, antes: null }).catch(() => false);
    })();
    return { migrou: false, conferido: true, marca };
  }
  let migrou = false;
  if (!leitura.jaMigrado()) {
    const n = await leitura.naNuvem();
    if (n === 'sem-resposta') return nada;
    if (typeof n === 'object' && n.tem) return nada;
    const res = leitura.migrarDaPonte(item.dados);
    if (!res.conferido) return naoConferiu(res.migrou);
    migrou = res.migrou;
    await leitura.descarregar();
    // §12.1, regra 1: lido de volta do armazém, não da memória (RA-5/B4)
    if (!(await leitura.conferirNoArmazem(migrou ? item.dados : null))) return naoConferiu(migrou);
  } else {
    // migrado antes e ainda sem a marca: o `migrado` tem de estar no armazém (as anotações podem ter mudado desde então)
    await leitura.descarregar();
    if (!(await leitura.conferirNoArmazem(null))) return naoConferiu(false);
  }
  // a marca só vai à ponte com o documento lá (senão os outros aparelhos esperariam o que nunca desce)
  const marca = (async () => {
    const fim = agora() + (o.espera ?? 30_000);
    for (;;) {
      const n = await leitura.naNuvem();
      if (n === 'sem-nuvem') return false;
      if (typeof n === 'object' && n.tem && n.emDia) break;
      if (agora() >= fim) return false;
      await dormir(o.intervalo ?? 1000);
    }
    return o.gravarMarca({ migrado: new Date(agora()).toISOString(), antes: item.dados }).catch(() => false);
  })();
  return { migrou, conferido: true, marca };
}

/** A mesma anotação (cada campo que a migração copia). */
function mesmaAnotacao(x: Partial<Anotacao> | undefined, a: Anotacao): boolean {
  return Boolean(x && x.capitulo === a.capitulo && x.inicio === a.inicio && x.fim === a.fim && x.texto === a.texto && x.nota === a.nota && x.cor === a.cor && x.criada === a.criada);
}

/**
 * UMA ABERTURA SÓ (RA-5/B3): o `Leitor` abre o livro no começo e de novo quando o inventário muda, e as duas podiam correr
 * juntas, cada uma com o seu `LeituraNoNucleo`, e uma nunca fechava (o líder preso na aba, a ponte consultada a cada
 * 20 s). Aqui quem chama enquanto abre espera a mesma promessa; `fechar` sobe a geração, e a abertura que termina numa
 * geração velha fecha o que abriu e devolve `undefined` (quem chamou não faz nada). `null` = não abriu (pode tentar de novo).
 */
export class UmaAbertura<T extends { fechar(): Promise<void> }> {
  #geracao = 0;
  #abrindo: Promise<T | null | undefined> | null = null;
  #aberto: T | null = null;

  /** O que está aberto (nesta geração). */
  get aberto(): T | null {
    return this.#aberto;
  }

  abrir(f: () => Promise<T | null>): Promise<T | null | undefined> {
    if (this.#aberto) return Promise.resolve(this.#aberto);
    const g = this.#geracao;
    this.#abrindo ??= (async () => {
      const r = await f().catch(() => null);
      if (g !== this.#geracao) {
        if (r) void r.fechar().catch(() => undefined);
        return undefined;
      }
      this.#abrindo = null;
      this.#aberto = r;
      return r;
    })();
    return this.#abrindo;
  }

  /** Fecha o que está aberto; o que ainda abre fecha sozinho ao terminar. */
  fechar(): void {
    this.#geracao++;
    this.#abrindo = null;
    const a = this.#aberto;
    this.#aberto = null;
    if (a) void a.fechar().catch(() => undefined);
  }
}

/** O documento na nuvem (`naNuvem`). */
export type NaNuvem = 'sem-nuvem' | 'sem-resposta' | { readonly tem: boolean; readonly emDia: boolean };

export interface ResultadoDaMigracao {
  readonly migrou: boolean;
  readonly conferido: boolean;
}

const dormir = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

function nomeDoDocDeLeitura(livroId: string): string {
  const limpo = livroId.toLowerCase().replace(/[^a-z0-9.-]/g, '-').replace(/^-+|-+$/g, '') || 'livro';
  if (limpo.length <= 55 && /^[a-z0-9][a-z0-9.-]{0,54}$/.test(limpo)) return `leitura.${limpo}`;
  let h1 = 0x811c9dc5;
  let h2 = 0x811c9dc5;
  for (let i = 0; i < livroId.length; i++) {
    const c = livroId.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 0x01000193) >>> 0;
    h2 = Math.imul(h2 ^ (c + i), 0x01000193) >>> 0;
  }
  return `leitura.${limpo.slice(0, 36)}.${h1.toString(16).padStart(8, '0')}${h2.toString(16).padStart(8, '0')}`;
}

/** O documento `leitura` de um livro, aberto pela `BibliotecaNoNucleo` da pessoa (que cuida da rede do espaço). */
export class LeituraNoNucleo {
  readonly livroId: string;
  readonly pessoa: string;
  readonly doc: Documento;
  readonly espaco: Espaco;
  readonly biblioteca: BibliotecaNoNucleo;
  readonly #agora: () => number;
  readonly #soltar: () => Promise<void>;
  readonly #aoAtualizar: () => void;
  readonly #ouvintes = new Set<(d: DadosLivro) => void>();
  /** O `adicionado_em` do item visto por último (RA-5/M3), para conferir de novo o que chega dos outros aparelhos. */
  #adicionadoEm: number | null = null;
  #fechado = false;
  readonly #espera: number;
  /** A posição no mesmo capítulo que ainda não foi ao documento (RA-5/B2), e o relógio que a leva. */
  #posicaoGuardada: { readonly capitulo: number; readonly fracao: number } | null = null;
  #relogio: ReturnType<typeof setTimeout> | null = null;

  /** Só a `BibliotecaNoNucleo` cria (`biblioteca.livro(id)`). */
  constructor(livroId: string, biblioteca: BibliotecaNoNucleo, doc: Documento, agora: () => number, soltar: () => Promise<void>, espera = 180_000) {
    this.#espera = espera;
    this.livroId = livroId;
    this.biblioteca = biblioteca;
    this.pessoa = biblioteca.pessoa;
    this.doc = doc;
    this.espaco = biblioteca.espaco;
    this.#agora = agora;
    this.#soltar = soltar;
    this.#aoAtualizar = () => {
      if (this.#fechado) return;
      // o documento de antes de o livro sair pode descer depois de aberto: confere fora do evento do Yjs (só limpa; o
      // documento chega em pedaços, então a falta do `desde` aqui não quer dizer documento de antes do conserto)
      if (this.#voltou() || this.#temVelho()) queueMicrotask(() => (this.#voltou() ? this.#limpar() : this.#tirarVelho()));
      const atual = this.ler();
      for (const f of this.#ouvintes) f(atual);
    };
    doc.y.on('update', this.#aoAtualizar);
  }

  /**
   * Abre o documento `leitura` do livro numa `BibliotecaNoNucleo` só dele, que fecha junto com ele (os testes, um livro
   * de cada vez). O app abre uma biblioteca por pessoa e os livros por ela.
   */
  static async abrir(livroId: string, d: DependenciasDaLeitura): Promise<LeituraNoNucleo> {
    const b = await BibliotecaNoNucleo.abrir(d, { fecharSemLivros: true });
    try {
      return await b.livro(livroId);
    } catch (x) {
      await b.fechar();
      throw x;
    }
  }

  get #estado(): Y.Map<unknown> {
    return this.doc.y.getMap('estado');
  }

  get #anotacoes(): Y.Map<unknown> {
    return this.doc.y.getMap('anotacoes');
  }

  /** O período (o `desde`) em que cada anotação foi escrita, pelo `id` (RA-5/M3). */
  get #periodos(): Y.Map<unknown> {
    return this.doc.y.getMap('periodos');
  }

  /** Os dados atuais da leitura (posição e anotações validadas; nada do que é de antes de o livro voltar). */
  ler(): DadosLivro {
    const posicaoVelha = this.#posicaoVelha();
    // a posição que ainda espera é a deste aparelho agora (o documento só não a tem ainda)
    const g = this.#posicaoGuardada;
    return lerDados({
      capitulo: g ? g.capitulo : posicaoVelha ? 1 : this.#estado.get('capitulo'),
      fracao: g ? g.fracao : posicaoVelha ? 0 : this.#estado.get('fracao'),
      anotacoes: [...this.#anotacoes.entries()].filter(([id]) => !this.#anotacaoVelha(id)).map(([, a]) => a),
    });
  }

  /** A migração silenciosa a partir do `inventario/item` da ponte já foi feita/conferida? */
  jaMigrado(): boolean {
    return this.#estado.get('migrado') === true;
  }

  /**
   * O livro saiu do inventário e voltou? (RA-5/M3) "Tirar do inventário" apaga só os dados da ponte; o documento fica
   * no aparelho e na nuvem. Por isso o documento guarda `desde` (o `adicionado_em` do item quando ele foi visto): um
   * item mais novo que o `desde` é o livro posto de novo, e a leitura de antes (anotações e posição) sai; fica o
   * `migrado`. Vale de qualquer app e aparelho que tire o livro, sem pendência guardada.
   *
   * O `desde` entra junto com o `migrado` (`migrarDaPonte`, na mesma mudança): quem recebe o documento em pedaços
   * nunca vê um sem o outro. Só o documento migrado conta (o vazio de um aparelho que ainda não baixou não ganha
   * `desde`); o documento de antes, quando descer, é conferido de novo (`aoAtualizar`). O documento de antes deste
   * conserto (migrado, sem `desde`) ganha o do item ao abrir, sem limpar. Devolve se limpou.
   *
   * No Yjs, apagar só apaga o que o aparelho já tem: a anotação de antes que chega depois da limpeza (de um aparelho que
   * ainda não tinha mandado) sobreviveria. Por isso cada anotação e a posição guardam o período em que foram escritas
   * (o `desde` de então), e a limpeza grava `limpo`: o que é de um período anterior não aparece (`ler`) e sai quando
   * chega (`aoAtualizar`).
   */
  conferirDesde(adicionadoEm: string | undefined): boolean {
    this.lembrarItem(adicionadoEm);
    if (this.#fechado || !this.doc.podeEscrever || this.#adicionadoEm === null || !this.jaMigrado()) return false;
    if (typeof this.#estado.get('desde') !== 'number') {
      const t = this.#adicionadoEm;
      this.doc.mudar(() => this.#estado.set('desde', t));
      return false;
    }
    return this.#voltou() && this.#limpar();
  }

  /** Guarda o `adicionado_em` do item (o mais novo visto), sem mudar o documento: a migração o grava como `desde`. */
  lembrarItem(adicionadoEm: string | undefined): void {
    const t = adicionadoEm === undefined ? null : instanteDaPonte(adicionadoEm);
    if (t !== null && (this.#adicionadoEm === null || t > this.#adicionadoEm)) this.#adicionadoEm = t;
  }

  /** O item é mais novo que o `desde` do documento migrado? */
  #voltou(): boolean {
    const desde = this.#estado.get('desde');
    return this.#adicionadoEm !== null && this.jaMigrado() && typeof desde === 'number' && this.#adicionadoEm > desde;
  }

  /** O período de agora (o `desde`), para marcar o que se escreve. */
  #periodo(): number | undefined {
    const d = this.#estado.get('desde');
    return typeof d === 'number' ? d : undefined;
  }

  #limpo(): number | undefined {
    const l = this.#estado.get('limpo');
    return typeof l === 'number' ? l : undefined;
  }

  #anotacaoVelha(id: string): boolean {
    const limpo = this.#limpo();
    if (limpo === undefined) return false;
    const p = this.#periodos.get(id);
    return typeof p !== 'number' || p < limpo;
  }

  #posicaoVelha(): boolean {
    const limpo = this.#limpo();
    if (limpo === undefined || !this.#estado.has('capitulo')) return false;
    const p = this.#estado.get('posicaoDesde');
    return typeof p !== 'number' || p < limpo;
  }

  /** Há algo de antes da última limpeza (chegou depois dela)? */
  #temVelho(): boolean {
    return this.#limpo() !== undefined && (this.#posicaoVelha() || [...this.#anotacoes.keys()].some((id) => this.#anotacaoVelha(id)));
  }

  /** O livro voltou: tudo sai, e o período novo começa (`desde` e `limpo` = o item). */
  #limpar(): boolean {
    if (this.#fechado || !this.doc.podeEscrever) return false;
    const t = this.#adicionadoEm!;
    this.doc.mudar(() => {
      for (const id of [...this.#anotacoes.keys()]) this.#anotacoes.delete(id);
      for (const id of [...this.#periodos.keys()]) this.#periodos.delete(id);
      this.#estado.delete('capitulo');
      this.#estado.delete('fracao');
      this.#estado.delete('posicaoDesde');
      this.#estado.set('atualizado', this.#agora());
      this.#estado.set('desde', t);
      this.#estado.set('limpo', t);
    });
    return true;
  }

  /** Tira o que é de antes da limpeza e chegou depois dela. */
  #tirarVelho(): void {
    if (this.#fechado || !this.doc.podeEscrever || !this.#temVelho()) return;
    this.doc.mudar(() => {
      for (const id of [...this.#anotacoes.keys()]) {
        if (!this.#anotacaoVelha(id)) continue;
        this.#anotacoes.delete(id);
        this.#periodos.delete(id);
      }
      if (this.#posicaoVelha()) {
        this.#estado.delete('capitulo');
        this.#estado.delete('fracao');
        this.#estado.delete('posicaoDesde');
      }
    });
  }

  #marcarPosicao(): void {
    const p = this.#periodo();
    if (p !== undefined) this.#estado.set('posicaoDesde', p);
  }

  #marcarAnotacao(id: string): void {
    const p = this.#periodo();
    if (p !== undefined) this.#periodos.set(id, p);
  }

  /** Atualiza onde a pessoa parou no livro. */
  definirPosicao(capitulo: number, fracao: number): void {
    if (this.#fechado || !this.doc.podeEscrever) return;
    const cap = Number.isInteger(capitulo) && capitulo > 0 ? capitulo : 1;
    const f = typeof fracao === 'number' && Number.isFinite(fracao) ? Math.min(1, Math.max(0, fracao)) : 0;
    const atual = this.ler();
    if (atual.capitulo === cap && Math.abs(atual.fracao - f) <= 0.0005) return;
    // RA-5/B2: no mesmo capítulo do documento, a fração espera (o capítulo novo vai na hora)
    if (!this.#posicaoVelha() && this.#estado.get('capitulo') === cap) {
      this.#posicaoGuardada = { capitulo: cap, fracao: f };
      this.#relogio ??= setTimeout(() => {
        this.#relogio = null;
        this.#levarPosicao();
      }, this.#espera);
      return;
    }
    this.#posicaoGuardada = { capitulo: cap, fracao: f };
    this.#levarPosicao();
  }

  /** Leva ao documento a posição que espera (o capítulo novo, o relógio, o `descarregar`, o `fechar`). */
  #levarPosicao(): void {
    const g = this.#posicaoGuardada;
    if (this.#relogio) clearTimeout(this.#relogio);
    this.#relogio = null;
    this.#posicaoGuardada = null;
    if (!g || this.#fechado || !this.doc.podeEscrever) return;
    this.doc.mudar(() => {
      this.#estado.set('capitulo', g.capitulo);
      this.#estado.set('fracao', g.fracao);
      this.#marcarPosicao();
      this.#estado.set('atualizado', this.#agora());
    });
  }

  /** Cria ou atualiza uma anotação pelo seu `id`. */
  salvarAnotacao(a: Anotacao): void {
    if (this.#fechado || !this.doc.podeEscrever) return;
    this.doc.mudar(() => {
      this.#anotacoes.set(a.id, { ...a });
      this.#marcarAnotacao(a.id);
      this.#estado.set('atualizado', this.#agora());
    });
  }

  /** Apaga uma anotação pelo seu `id`. */
  apagarAnotacao(id: string): void {
    if (this.#fechado || !this.doc.podeEscrever) return;
    if (!this.#anotacoes.has(id)) return;
    this.doc.mudar(() => {
      this.#anotacoes.delete(id);
      this.#periodos.delete(id);
      this.#estado.set('atualizado', this.#agora());
    });
  }

  /**
   * Migração silenciosa a partir do `inventario/item` antigo na ponte (§12.1 e §12.2):
   * nunca sobrescreve progresso já gravado nem duplica anotações, marca `migrado: true` para não ressuscitar
   * anotações apagadas depois, e confere de volta que todos os dados antigos ficaram intactos.
   *
   * `antigo` distingue "não sei" de "não há" (RA-5/S3): `undefined` quer dizer que a ponte não respondeu (sem internet,
   * erro) e então nada é marcado, para migrar na próxima abertura com rede; `null` (ou dados vazios) quer dizer que a
   * ponte respondeu `ok` sem nada a trazer, e só então o documento fica marcado como migrado.
   */
  migrarDaPonte(antigo: DadosLivro | null | undefined): ResultadoDaMigracao {
    if (this.jaMigrado()) return { migrou: false, conferido: true };
    if (antigo === undefined) return { migrou: false, conferido: false };
    if (!this.doc.podeEscrever) return { migrou: false, conferido: false };
    const vazio = !antigo || (antigo.capitulo === 1 && antigo.fracao === 0 && antigo.anotacoes.length === 0);
    if (vazio) {
      this.doc.mudar(() => {
        this.#estado.set('migrado', true);
        this.#marcarDesde();
      });
      return { migrou: false, conferido: true };
    }
    const tinhaCapitulo = this.#estado.has('capitulo');
    this.doc.mudar(() => {
      this.#marcarDesde();
      if (!tinhaCapitulo) {
        this.#estado.set('capitulo', antigo.capitulo);
        this.#estado.set('fracao', antigo.fracao);
        this.#marcarPosicao();
        this.#estado.set('atualizado', this.#agora());
      }
      for (const a of antigo.anotacoes) {
        if (this.#anotacoes.has(a.id)) continue;
        this.#anotacoes.set(a.id, { ...a });
        this.#marcarAnotacao(a.id);
      }
      this.#estado.set('migrado', true);
    });
    const lido = this.ler();
    const porId = new Map(lido.anotacoes.map((a) => [a.id, a]));
    const notasOk = antigo.anotacoes.every((a) => mesmaAnotacao(porId.get(a.id), a));
    const posOk = tinhaCapitulo || (lido.capitulo === antigo.capitulo && Math.abs(lido.fracao - antigo.fracao) < 1e-6);
    return { migrou: true, conferido: notasOk && posOk && this.jaMigrado() };
  }

  /**
   * Confere a migração lendo de volta do armazém (RA-5/B4; §12.1, regra 1), não da memória: os pedaços guardados num
   * `Y.Doc` novo. O `migrado` tem de estar lá; com `antigo` (o que acabou de migrar), também cada anotação dele e a
   * posição de agora. Chamar depois do `descarregar`.
   */
  async conferirNoArmazem(antigo: DadosLivro | null | undefined): Promise<boolean> {
    const y = await this.biblioteca.lerDoArmazem(this.doc.id);
    if (!y) return false;
    try {
      const estado = y.getMap('estado');
      if (estado.get('migrado') !== true) return false;
      if (!antigo) return true;
      if (estado.get('capitulo') !== this.#estado.get('capitulo') || estado.get('fracao') !== this.#estado.get('fracao')) return false;
      const notas = y.getMap('anotacoes');
      return antigo.anotacoes.every((a) => mesmaAnotacao(notas.get(a.id) as Partial<Anotacao> | undefined, a));
    } catch {
      return false;
    } finally {
      y.destroy();
    }
  }

  /** O `desde` junto com o `migrado` (RA-5/M3), se o item já foi visto. */
  #marcarDesde(): void {
    if (this.#adicionadoEm !== null && typeof this.#estado.get('desde') !== 'number') this.#estado.set('desde', this.#adicionadoEm);
  }

  aoMudar(f: (d: DadosLivro) => void): () => void {
    this.#ouvintes.add(f);
    return () => void this.#ouvintes.delete(f);
  }

  aoMudarRede(f: (e: EstadoDaRede) => void): () => void {
    return this.biblioteca.aoMudarRede(f);
  }

  sincronizarAgora(): Promise<void> {
    return this.biblioteca.sincronizarAgora();
  }

  /** O documento na nuvem: se ela o tem e se tem tudo o que este aparelho tem dele (RA-5/S2). */
  naNuvem(): Promise<NaNuvem> {
    return this.biblioteca.naNuvem(this.doc.id);
  }

  async descarregar(): Promise<void> {
    this.#levarPosicao();
    await this.doc.descarregar().catch(() => undefined);
  }

  /** A tela largou o livro: grava o que falta e solta o documento (que a biblioteca fecha quando quiser). */
  async fechar(): Promise<void> {
    if (this.#fechado) return;
    this.#levarPosicao();
    this.#fechado = true;
    this.doc.y.off('update', this.#aoAtualizar);
    this.#ouvintes.clear();
    await this.descarregar();
    await this.#soltar();
  }
}

interface Aberto {
  readonly doc: Documento;
  usado: number;
  /** Quantos `LeituraNoNucleo` a tela segura deste documento. */
  presas: number;
  readonly parar: () => void;
}

/**
 * A Biblioteca da pessoa no núcleo (RA-5/M2): um `Sincronizador` e um líder entre as abas para o espaço `biblioteca`,
 * com os documentos de todos os livros. A lista da troca (`documentos()`) é a dos livros do inventário, mais os
 * documentos `leitura` que já estão no armazém e os abertos; o envelope de um livro que a tela não abriu abre o
 * documento dele na hora (como as notas no caderno do Notas) e fica guardado.
 */
export class BibliotecaNoNucleo {
  readonly pessoa: string;
  readonly espaco: Espaco;
  readonly #d: DependenciasDaLeitura;
  readonly #g1: Uint8Array;
  readonly #agora: () => number;
  readonly #fecharSemLivros: boolean;
  readonly #abertos = new Map<string, Aberto>();
  readonly #abrindo = new Map<string, Promise<Aberto>>();
  readonly #parar: Array<() => void> = [];
  readonly #ouvintesDaRede = new Set<(e: EstadoDaRede) => void>();
  #sinc: Sincronizador | null = null;
  #lider: Lider | null = null;
  #conferindo: Promise<number> | null = null;
  #fechado = false;

  private constructor(d: DependenciasDaLeitura, g1: Uint8Array, espaco: Espaco, fecharSemLivros: boolean) {
    this.#d = d;
    this.#g1 = g1;
    this.pessoa = d.pessoa;
    this.espaco = espaco;
    this.#agora = d.agora ?? Date.now;
    this.#fecharSemLivros = fecharSemLivros;
  }

  /**
   * Liga a sincronia do espaço da Biblioteca da pessoa. Com `fecharSemLivros`, ela fecha sozinha quando a tela solta o
   * último livro.
   */
  static async abrir(d: DependenciasDaLeitura, o: { readonly fecharSemLivros?: boolean } = {}): Promise<BibliotecaNoNucleo> {
    const g1 = d.geracoes().get(1);
    if (!g1) throw new Error('sem-geracao');
    const { sal } = indiceDaPessoa(g1, 'biblioteca');
    const nome = nomeDoEspaco(d.pessoa, sal);
    if (!nome) throw new Error('sem-geracao');
    const b = new BibliotecaNoNucleo(d, g1, { nome, sal }, o.fecharSemLivros === true);
    await b.#ligarRede();
    // o porteiro aprende as revogações ao abrir: a base depois delas corre à parte (espera baixar)
    void b.conferirRevogacoes();
    return b;
  }

  get fechado(): boolean {
    return this.#fechado;
  }

  /** O id do documento `leitura` de um livro (derivado da geração 1: o servidor não sabe de que livro é). */
  idDoLivro(livroId: string): string {
    return indiceDaPessoa(this.#g1, nomeDoDocDeLeitura(livroId)).doc;
  }

  /** Abre o documento do livro para a tela (o mesmo que a sincronia já tem aberto, se tiver). */
  async livro(livroId: string): Promise<LeituraNoNucleo> {
    if (this.#fechado) throw new Error('fechado');
    const id = this.idDoLivro(livroId);
    const a = await this.#doc(id);
    if (this.#fechado) throw new Error('fechado');
    a.presas++;
    a.usado = this.#agora();
    let solto = false;
    return new LeituraNoNucleo(livroId, this, a.doc, this.#agora, async () => {
      if (solto) return;
      solto = true;
      a.presas = Math.max(0, a.presas - 1);
      if (this.#fecharSemLivros && ![...this.#abertos.values()].some((x) => x.presas > 0)) await this.fechar();
      else this.#podar();
    }, this.#d.esperaDaPosicao);
  }

  aoMudarRede(f: (e: EstadoDaRede) => void): () => void {
    this.#ouvintesDaRede.add(f);
    return () => void this.#ouvintesDaRede.delete(f);
  }

  /**
   * O que a nuvem tem de um documento do espaço: `sem-nuvem` (só no aparelho), `sem-resposta` (a ponte não respondeu) ou
   * se ela o tem e se tem tudo o que este aparelho tem dele (`emDia`).
   */
  async naNuvem(doc: string): Promise<NaNuvem> {
    if (!this.#d.nuvem) return 'sem-nuvem';
    const nuvem = await this.#d.nuvem(this.espaco).catch(() => null);
    if (!nuvem) return 'sem-resposta';
    const la = nuvem.docs[doc];
    const meu = (await resumoDoArmazem(this.#d.armazem, [doc])).docs[doc];
    return { tem: Boolean(la), emDia: Boolean(la) && subiuTudo({ v: 1, docs: meu ? { [doc]: meu } : {} }, nuvem, [doc]) };
  }

  /**
   * A base depois da revogação (RA-5/S1): cada livro com envelopes de um aparelho revogado, depois de baixar o que a nuvem
   * tem dele, ganha uma base deste aparelho, uma vez por revogação (`refazerBaseSeRevogado`); sem ela, o aparelho novo
   * recusa o que o revogado escreveu e não lê nada do que veio depois. E a da cadeia longa (RA-5/B2): o livro com mais de
   * `maxSemBase` envelopes sem base (200) ganha uma, também depois de baixar (`refazerBaseSeLonga`). Roda ao abrir;
   * devolve quantas bases fez.
   */
  conferirRevogacoes(): Promise<number> {
    this.#conferindo ??= this.#conferir().finally(() => (this.#conferindo = null));
    return this.#conferindo;
  }

  /** O documento como está no armazém (os pedaços num `Y.Doc` novo; quem chama o destrói), ou `null` sem nada lá (RA-5/B4). */
  async lerDoArmazem(doc: string): Promise<Y.Doc | null> {
    const pedacos = await this.#d.armazem.pedacos(doc).catch(() => null);
    if (!pedacos || pedacos.length === 0) return null;
    const y = new Y.Doc();
    try {
      Y.applyUpdate(y, Y.mergeUpdates(pedacos.map((p) => p.bytes)));
    } catch {
      y.destroy();
      return null;
    }
    return y;
  }

  /** A troca "o que eu tenho" de novo (depois de o porteiro aprender um aparelho novo, ou para mandar tudo agora). */
  async sincronizarAgora(): Promise<void> {
    await this.descarregar();
    await this.#sinc?.abrirEspaco(this.espaco.nome, () => this.#documentos(), this.espaco.sal);
  }

  async descarregar(): Promise<void> {
    await Promise.all([...this.#abertos.values()].map((a) => a.doc.descarregar().catch(() => undefined)));
  }

  async fechar(): Promise<void> {
    if (this.#fechado) return;
    this.#fechado = true;
    await Promise.all([...this.#abrindo.values()].map((p) => p.catch(() => undefined)));
    for (const id of [...this.#abertos.keys()]) await this.#fecharDoc(id);
    for (const f of this.#parar) f();
    this.#parar.length = 0;
    await this.#sinc?.fechar().catch(() => undefined);
    this.#lider?.soltar();
    this.#ouvintesDaRede.clear();
  }

  // ---------- por dentro ----------

  async #conferir(): Promise<number> {
    const { armazem, porteiro } = this.#d;
    let feitas = 0;
    for (const i of await armazem.documentos().catch(() => [])) {
      if (this.#fechado) break;
      if (i.tipo !== TIPO_LEITURA) continue;
      const max = this.#d.maxSemBase ?? MAX_SEM_BASE;
      const revogado = await temAparelhoRevogado(armazem, porteiro, i.id).catch(() => false);
      if (!revogado && (await contarForaDaBase(armazem, porteiro, i.id).catch(() => 0)) <= max) continue;
      const a = await this.#doc(i.id).catch(() => null);
      if (!a) continue;
      const emDia = () => this.#baixou(i.id);
      if ((revogado && (await refazerBaseSeRevogado(a.doc, { emDia }))) || (await refazerBaseSeLonga(a.doc, { max, emDia }))) feitas++;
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

  /** Os documentos do espaço: os livros do inventário, os `leitura` do armazém e os abertos. */
  async #documentos(): Promise<string[]> {
    const ids = new Set<string>(this.#abertos.keys());
    for (const l of this.#d.livros?.() ?? []) ids.add(this.idDoLivro(l));
    for (const i of await this.#d.armazem.documentos().catch(() => [])) if (i.tipo === TIPO_LEITURA) ids.add(i.id);
    return [...ids];
  }

  async #ligarRede(): Promise<void> {
    const lider = this.#d.lider(`${nomeDasAbas(this.pessoa)}:biblioteca`);
    this.#lider = lider;
    const sinc = new Sincronizador({
      armazem: this.#d.armazem,
      abrir: async (id, esp) => (!this.#fechado && esp === this.espaco.nome && UUID.test(id) ? this.#doc(id).then((a) => a.doc).catch(() => null) : null),
      transportes: this.#d.caminhos(),
      aparelho: new TransporteAparelho(this.#d.canal),
      lider,
      ...(this.#d.conflitos ? { conflitos: this.#d.conflitos } : {}),
    });
    this.#sinc = sinc;
    this.#parar.push(
      sinc.aoMudar((e) => {
        for (const f of this.#ouvintesDaRede) f(e);
      }),
    );
    if (lider && !lider.ehLider) await Promise.race([lider.quandoLider(), dormir(1500)]);
    await sinc.abrirEspaco(this.espaco.nome, () => this.#documentos(), this.espaco.sal);
  }

  /** O documento aberto na memória (abre do armazém se preciso, e a sincronia passa a vigiá-lo). */
  #doc(id: string): Promise<Aberto> {
    const a = this.#abertos.get(id);
    if (a) {
      a.usado = this.#agora();
      return Promise.resolve(a);
    }
    const ja = this.#abrindo.get(id);
    if (ja) return ja;
    const p = (async () => {
      if (this.#fechado) throw new Error('fechado');
      const doc = await Documento.abrir({
        id,
        tipo: TIPO_LEITURA,
        esquema: 1,
        armazem: this.#d.armazem,
        identidade: this.#d.identidade,
        chaveiro: chaveiroDaPessoa(id, this.#d.geracoes()),
        porteiro: this.#d.porteiro,
        canal: this.#d.canal,
      });
      const novo: Aberto = { doc, usado: this.#agora(), presas: 0, parar: this.#sinc ? this.#sinc.vigiar(doc) : () => undefined };
      this.#abertos.set(id, novo);
      this.#podar();
      return novo;
    })().finally(() => this.#abrindo.delete(id));
    this.#abrindo.set(id, p);
    return p;
  }

  /** Fecha os documentos que passaram de `abertosMax` (os usados há mais tempo; os que a tela segura ficam). */
  #podar(): void {
    const max = this.#d.abertosMax ?? 20;
    const livres = [...this.#abertos.entries()].filter(([, a]) => a.presas === 0);
    if (livres.length <= max) return;
    livres.sort((x, y) => x[1].usado - y[1].usado);
    for (const [id] of livres.slice(0, livres.length - max)) void this.#fecharDoc(id);
  }

  async #fecharDoc(id: string): Promise<void> {
    const a = this.#abertos.get(id);
    if (!a) return;
    this.#abertos.delete(id);
    a.parar();
    await a.doc.fechar().catch(() => undefined);
  }
}
