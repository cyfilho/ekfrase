// SPDX-License-Identifier: MPL-2.0

/**
 * OS DADOS PESSOAIS NO NÚCLEO (X10; `docs/ARQUITETURA.md` §6.2 e §12.2): preferências e dados privados da pessoa
 * (`tema`, `idioma`, `passeio`, `faixa`, `zoom`, `onde`), guardados no documento `pessoal` cifrado em Yjs e
 * sincronizados entre os aparelhos da conta.
 *
 * Perfil, foto e inventário permanecem na ponte porque são públicos. Não há migração pesada: quando o documento nasce
 * vazio, ele é semeado de forma leve com a SEMENTE (RA-5/B1): o que este aparelho mudou com esta conta
 * (`ekfrase.pessoal.semente.<conta>`), nunca as chaves soltas do navegador, que outra conta pode ter gravado; e só se a
 * nuvem respondeu e não tem o documento (sem nuvem, semeia), para a semente nunca passar por cima da conta.
 */
import { chaveiroDaPessoa, indiceDaPessoa, type Identidade } from '@ekfrase/identidade';
import { Documento, nomeDasAbas, refazerBaseSeLonga, refazerBaseSeRevogado, Y, type Armazem, type CanalDeAbas, type ConflitoDeAparelho, type Lider, type Porteiro } from '@ekfrase/sincronia';
import { esperarBaixar, nomeDoEspaco, Sincronizador, TransporteAparelho, type Espaco, type EstadoDaRede, type Resumo, type Transporte } from '@ekfrase/transporte';

export const TIPO_PESSOAL = 'pessoal';

export interface OndeNoCastelo {
  readonly cena: string;
  readonly x: number;
  readonly y: number;
}

export interface PreferenciasPessoais {
  readonly tema?: 'claro' | 'escuro' | 'sistema';
  readonly idioma?: string;
  readonly passeio?: 'sim' | 'nao';
  readonly faixa?: boolean;
  readonly zoom?: number;
  readonly onde?: OndeNoCastelo | null;
}

export interface DependenciasDoPessoal {
  readonly pessoa: string;
  readonly identidade: Identidade;
  readonly geracoes: () => ReadonlyMap<number, Uint8Array>;
  readonly armazem: Armazem;
  readonly porteiro: Porteiro;
  readonly canal: CanalDeAbas | null;
  readonly caminhos: () => Transporte[];
  readonly lider: (nome: string) => Lider | null;
  readonly conflitos?: () => readonly ConflitoDeAparelho[];
  /** O que a nuvem tem do espaço (a `docs/fronteira`); `null` = a ponte não respondeu. Sem isto (só no aparelho), não há nuvem. */
  readonly nuvem?: (espaco: Espaco) => Promise<Resumo | null>;
  /** Quanto esperar a nuvem antes da base depois da revogação (ms; 10 s). Sem ficar em dia, a base fica para depois (RA-5/S1). */
  readonly esperaDaNuvem?: number;
  /**
   * Quanto o `onde` na mesma cena espera para ir ao documento (ms; 3 min, RA-5/B2): cada parada no castelo viraria um
   * envelope para sempre. A troca de cena, o `descarregar` e o `fechar` levam na hora.
   */
  readonly esperaDoOnde?: number;
}

const dormir = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
const TEMAS = new Set(['claro', 'escuro', 'sistema']);
const IDIOMA = /^[a-z]{2}(-[A-Z]{2})?$/;

function lerOnde(v: unknown): OndeNoCastelo | null | undefined {
  if (v === undefined) return undefined;
  if (v === null) return null;
  if (typeof v !== 'object') return undefined;
  const o = v as Partial<OndeNoCastelo>;
  if (typeof o.cena === 'string' && o.cena.length <= 64 && Number.isInteger(o.x) && Number.isInteger(o.y)) {
    return { cena: o.cena, x: o.x!, y: o.y! };
  }
  return undefined;
}

/** As preferências válidas de um objeto qualquer (do documento ou da semente). */
function limpar(get: (k: string) => unknown): PreferenciasPessoais {
  const out: {
    tema?: 'claro' | 'escuro' | 'sistema';
    idioma?: string;
    passeio?: 'sim' | 'nao';
    faixa?: boolean;
    zoom?: number;
    onde?: OndeNoCastelo | null;
  } = {};
  const tema = get('tema');
  if (typeof tema === 'string' && TEMAS.has(tema)) out.tema = tema as 'claro' | 'escuro' | 'sistema';
  const idioma = get('idioma');
  if (typeof idioma === 'string' && IDIOMA.test(idioma)) out.idioma = idioma;
  const passeio = get('passeio');
  if (passeio === 'sim' || passeio === 'nao') out.passeio = passeio;
  const faixa = get('faixa');
  if (typeof faixa === 'boolean') out.faixa = faixa;
  const zoom = get('zoom');
  if (typeof zoom === 'number' && Number.isInteger(zoom) && zoom >= 0 && zoom <= 12) out.zoom = zoom;
  const onde = lerOnde(get('onde'));
  if (onde !== undefined) out.onde = onde;
  return out;
}

/** Onde a semente mora (o `localStorage` no navegador; um mapa nos testes). */
export interface Guardado {
  getItem(chave: string): string | null;
  setItem(chave: string, valor: string): void;
}

export const SEMENTE = 'ekfrase.pessoal.semente.';

/** A semente da conta: o que este aparelho mudou com ela (RA-5/B1). Vazia se não há, ou se está estragada. */
export function lerSemente(guardado: Guardado, conta: string): PreferenciasPessoais {
  try {
    const o = JSON.parse(guardado.getItem(SEMENTE + conta) ?? 'null') as Record<string, unknown> | null;
    if (!o || typeof o !== 'object' || Array.isArray(o)) return {};
    return limpar((k) => (Object.prototype.hasOwnProperty.call(o, k) ? o[k] : undefined));
  } catch {
    return {};
  }
}

/** Junta à semente da conta o que este aparelho acabou de mudar com ela (o que não vale fica de fora). */
export function gravarNaSemente(guardado: Guardado, conta: string, parcial: Partial<PreferenciasPessoais>): void {
  if (!conta) return;
  const novo = limpar((k) => (parcial as Record<string, unknown>)[k]);
  if (Object.keys(novo).length === 0) return;
  try {
    guardado.setItem(SEMENTE + conta, JSON.stringify({ ...lerSemente(guardado, conta), ...novo }));
  } catch {
    // sem armazenamento
  }
}

function mesmoOnde(a: OndeNoCastelo | null | undefined, b: OndeNoCastelo | null | undefined): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  return a.cena === b.cena && a.x === b.x && a.y === b.y;
}

export class PessoalNoNucleo {
  readonly pessoa: string;
  readonly doc: Documento;
  readonly espaco: Espaco;
  readonly #d: DependenciasDoPessoal;
  #sinc: Sincronizador | null = null;
  #lider: Lider | null = null;
  readonly #parar: Array<() => void> = [];
  readonly #ouvintes = new Set<(p: PreferenciasPessoais) => void>();
  readonly #ouvintesDaRede = new Set<(e: EstadoDaRede) => void>();
  #fechado = false;
  /** O `onde` na mesma cena que ainda não foi ao documento (RA-5/B2), e o relógio que o leva. */
  #ondeGuardado: OndeNoCastelo | null = null;
  #relogioDoOnde: ReturnType<typeof setTimeout> | null = null;

  private constructor(d: DependenciasDoPessoal, doc: Documento, espaco: Espaco) {
    this.#d = d;
    this.pessoa = d.pessoa;
    this.doc = doc;
    this.espaco = espaco;
    doc.y.on('update', () => {
      if (this.#fechado) return;
      const atual = this.ler();
      for (const f of this.#ouvintes) f(atual);
    });
  }

  /** Abre o documento `pessoal` da pessoa e liga a sincronia. */
  static async abrir(d: DependenciasDoPessoal): Promise<PessoalNoNucleo> {
    const g1 = d.geracoes().get(1);
    if (!g1) throw new Error('sem-geracao');
    const { doc: docId, sal } = indiceDaPessoa(g1, 'pessoal');
    const nome = nomeDoEspaco(d.pessoa, sal);
    if (!nome) throw new Error('sem-geracao');
    const doc = await Documento.abrir({
      id: docId,
      tipo: TIPO_PESSOAL,
      esquema: 1,
      armazem: d.armazem,
      identidade: d.identidade,
      chaveiro: chaveiroDaPessoa(docId, d.geracoes()),
      porteiro: d.porteiro,
      canal: d.canal,
    });
    const p = new PessoalNoNucleo(d, doc, { nome, sal });
    await p.#ligarRede();
    // o porteiro aprende as revogações ao abrir: a base depois delas corre à parte (espera baixar); depois, a da cadeia
    // longa (RA-5/B2)
    void p.conferirRevogacoes().then((fez) => (fez ? false : p.conferirCadeia()));
    return p;
  }

  /**
   * A base depois da revogação (RA-5/S1): com envelopes de um aparelho revogado no documento, depois de baixar o que a
   * nuvem tem dele, uma base deste aparelho, uma vez por revogação (`refazerBaseSeRevogado`); sem ela, o aparelho novo
   * recusa o que o revogado escreveu e não lê as preferências que vieram depois. Devolve se fez.
   */
  conferirRevogacoes(): Promise<boolean> {
    const nuvem = this.#d.nuvem;
    const emDia = nuvem
      ? () =>
          esperarBaixar({
            armazem: this.#d.armazem,
            docs: [this.doc.id],
            nuvem: () => nuvem(this.espaco),
            revogado: (ap) => {
              const x = this.#d.porteiro.aparelho(ap);
              return !x.ok && x.erro === 'revogado';
            },
            espera: this.#d.esperaDaNuvem ?? 10_000,
            parar: () => this.#fechado,
          })
      : undefined;
    if (this.#fechado) return Promise.resolve(false);
    return refazerBaseSeRevogado(this.doc, emDia ? { emDia } : {});
  }

  /**
   * A base da cadeia longa (RA-5/B2): passando de `max` envelopes sem base (200), depois de baixar, uma base deste
   * aparelho; sem ela, todo aparelho novo baixa a cadeia inteira. Devolve se fez.
   */
  conferirCadeia(max?: number): Promise<boolean> {
    const nuvem = this.#d.nuvem;
    if (this.#fechado) return Promise.resolve(false);
    const emDia = nuvem
      ? () =>
          esperarBaixar({
            armazem: this.#d.armazem,
            docs: [this.doc.id],
            nuvem: () => nuvem(this.espaco),
            revogado: (ap) => {
              const x = this.#d.porteiro.aparelho(ap);
              return !x.ok && x.erro === 'revogado';
            },
            espera: this.#d.esperaDaNuvem ?? 10_000,
            parar: () => this.#fechado,
          })
      : undefined;
    return refazerBaseSeLonga(this.doc, { ...(emDia ? { emDia } : {}), ...(max !== undefined ? { max } : {}) });
  }

  get #prefs(): Y.Map<unknown> {
    return this.doc.y.getMap('preferencias');
  }

  /** O mapa de preferências ainda está vazio? */
  vazio(): boolean {
    return this.#prefs.size === 0;
  }

  /** Lê e valida as preferências privadas do documento. */
  ler(): PreferenciasPessoais {
    const m = this.#prefs;
    const lido = limpar((k) => m.get(k));
    // o `onde` que ainda espera é o deste aparelho agora (o documento só não o tem ainda)
    return this.#ondeGuardado ? { ...lido, onde: this.#ondeGuardado } : lido;
  }

  /** Atualiza apenas as preferências que mudaram (cada chave independente no CRDT). */
  atualizar(parcial: Partial<PreferenciasPessoais>): void {
    if (this.#fechado || !this.doc.podeEscrever) return;
    const atual = this.ler();
    const mudancas: Array<[string, unknown]> = [];
    if (parcial.tema !== undefined && TEMAS.has(parcial.tema) && parcial.tema !== atual.tema) mudancas.push(['tema', parcial.tema]);
    if (parcial.idioma !== undefined && IDIOMA.test(parcial.idioma) && parcial.idioma !== atual.idioma) mudancas.push(['idioma', parcial.idioma]);
    if (parcial.passeio !== undefined && (parcial.passeio === 'sim' || parcial.passeio === 'nao') && parcial.passeio !== atual.passeio)
      mudancas.push(['passeio', parcial.passeio]);
    if (parcial.faixa !== undefined && typeof parcial.faixa === 'boolean' && parcial.faixa !== atual.faixa) mudancas.push(['faixa', parcial.faixa]);
    if (parcial.zoom !== undefined && Number.isInteger(parcial.zoom) && parcial.zoom >= 0 && parcial.zoom <= 12 && parcial.zoom !== atual.zoom)
      mudancas.push(['zoom', parcial.zoom]);
    if (parcial.onde !== undefined && !mesmoOnde(parcial.onde, atual.onde)) {
      const limpo = lerOnde(parcial.onde);
      const noDoc = lerOnde(this.#prefs.get('onde'));
      // RA-5/B2: na mesma cena do documento, só o `onde` espera (vai junto com a próxima mudança, ou depois)
      if (limpo && noDoc && limpo.cena === noDoc.cena && mudancas.length === 0) {
        this.#guardarOnde(limpo);
        return;
      }
      if (limpo !== undefined) mudancas.push(['onde', limpo]);
    } else if (this.#ondeGuardado && mudancas.length > 0) {
      mudancas.push(['onde', this.#ondeGuardado]);
    }
    if (mudancas.length === 0) return;
    this.#soltarOnde();
    this.doc.mudar(() => {
      for (const [k, v] of mudancas) this.#prefs.set(k, v);
    });
  }

  /** Guarda o `onde` na mesma cena; o relógio leva ao documento depois de `esperaDoOnde`. */
  #guardarOnde(onde: OndeNoCastelo): void {
    this.#ondeGuardado = onde;
    this.#relogioDoOnde ??= setTimeout(() => {
      this.#relogioDoOnde = null;
      this.#levarOnde();
    }, this.#d.esperaDoOnde ?? 180_000);
  }

  #soltarOnde(): void {
    if (this.#relogioDoOnde) clearTimeout(this.#relogioDoOnde);
    this.#relogioDoOnde = null;
    this.#ondeGuardado = null;
  }

  /** Leva ao documento o `onde` que espera (o relógio, o `descarregar`, o `fechar`). */
  #levarOnde(): void {
    const onde = this.#ondeGuardado;
    this.#soltarOnde();
    if (!onde || this.#fechado || !this.doc.podeEscrever || mesmoOnde(onde, lerOnde(this.#prefs.get('onde')))) return;
    this.doc.mudar(() => this.#prefs.set('onde', onde));
  }

  /** Semeia de forma leve apenas se o documento ainda estiver vazio (sem sobrescrever dados já sincronizados). */
  semearSeVazio(local: PreferenciasPessoais): boolean {
    if (!this.vazio() || this.#fechado || !this.doc.podeEscrever) return false;
    const antes = this.#prefs.size;
    this.atualizar(local);
    return this.#prefs.size > antes;
  }

  /**
   * A semeadura ao abrir (RA-5/B1): com o documento vazio, semeia a semente da conta só se a nuvem respondeu e não tem o
   * documento (tendo, ele desce: a semente não pode passar por cima do que a conta já escolheu nos outros aparelhos); sem
   * resposta, não semeia (fica para a próxima abertura); sem nuvem (só no aparelho), semeia. Devolve se semeou.
   */
  async semearSeNaoHaNaNuvem(semente: PreferenciasPessoais): Promise<boolean> {
    if (!this.vazio() || this.#fechado || Object.keys(semente).length === 0) return false;
    const nuvem = this.#d.nuvem;
    if (nuvem) {
      const r = await nuvem(this.espaco).catch(() => null);
      if (!r || r.docs[this.doc.id]) return false;
    }
    if (!this.semearSeVazio(semente)) return false;
    await this.descarregar();
    return true;
  }

  aoMudar(f: (p: PreferenciasPessoais) => void): () => void {
    this.#ouvintes.add(f);
    return () => void this.#ouvintes.delete(f);
  }

  aoMudarRede(f: (e: EstadoDaRede) => void): () => void {
    this.#ouvintesDaRede.add(f);
    return () => void this.#ouvintesDaRede.delete(f);
  }

  async sincronizarAgora(): Promise<void> {
    await this.descarregar();
    await this.#sinc?.abrirEspaco(this.espaco.nome, async () => [this.doc.id], this.espaco.sal);
  }

  async descarregar(): Promise<void> {
    this.#levarOnde();
    await this.doc.descarregar().catch(() => undefined);
  }

  async fechar(): Promise<void> {
    if (this.#fechado) return;
    this.#levarOnde();
    this.#fechado = true;
    await this.doc.fechar().catch(() => undefined);
    for (const f of this.#parar) f();
    this.#parar.length = 0;
    await this.#sinc?.fechar().catch(() => undefined);
    this.#lider?.soltar();
    this.#ouvintes.clear();
    this.#ouvintesDaRede.clear();
  }

  async #ligarRede(): Promise<void> {
    const lider = this.#d.lider(`${nomeDasAbas(this.pessoa)}:pessoal`);
    this.#lider = lider;
    const sinc = new Sincronizador({
      armazem: this.#d.armazem,
      abrir: async (id, esp) => (!this.#fechado && esp === this.espaco.nome && id === this.doc.id ? this.doc : null),
      transportes: this.#d.caminhos(),
      aparelho: new TransporteAparelho(this.#d.canal),
      lider,
      ...(this.#d.conflitos ? { conflitos: this.#d.conflitos } : {}),
    });
    this.#sinc = sinc;
    this.#parar.push(
      sinc.vigiar(this.doc),
      sinc.aoMudar((e) => {
        for (const f of this.#ouvintesDaRede) f(e);
      }),
    );
    if (lider && !lider.ehLider) await Promise.race([lider.quandoLider(), dormir(1500)]);
    await sinc.abrirEspaco(this.espaco.nome, async () => [this.doc.id], this.espaco.sal);
  }
}
