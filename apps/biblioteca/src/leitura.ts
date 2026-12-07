// SPDX-License-Identifier: MPL-2.0

/**
 * A LEITURA NO NÚCLEO (X10; `docs/ARQUITETURA.md` §6.2 e §12.2): cada livro do inventário tem um documento `leitura`
 * cifrado no núcleo (Yjs), com o capítulo/fração onde a pessoa parou e as anotações por `id`, sincronizado entre os
 * aparelhos da pessoa num espaço único da Biblioteca (`biblioteca`).
 *
 * O inventário em si (`livros` + contagem pública de leitores) continua na ponte porque é público; os dados privados
 * da leitura (onde parou e anotações) moram aqui e migram silenciosamente da ponte (`inventario/item`) na primeira vez.
 */
import { chaveiroDaPessoa, indiceDaPessoa, type Identidade } from '@ekfrase/identidade';
import { Documento, nomeDasAbas, Y, type Armazem, type CanalDeAbas, type ConflitoDeAparelho, type Lider, type Porteiro } from '@ekfrase/sincronia';
import { nomeDoEspaco, Sincronizador, TransporteAparelho, type Espaco, type EstadoDaRede, type Transporte } from '@ekfrase/transporte';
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
}

export interface ResultadoDaMigracao {
  readonly migrou: boolean;
  readonly conferido: boolean;
}

const dormir = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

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

export class LeituraNoNucleo {
  readonly livroId: string;
  readonly pessoa: string;
  readonly doc: Documento;
  readonly espaco: Espaco;
  readonly #d: DependenciasDaLeitura;
  readonly #agora: () => number;
  #sinc: Sincronizador | null = null;
  #lider: Lider | null = null;
  readonly #parar: Array<() => void> = [];
  readonly #ouvintes = new Set<(d: DadosLivro) => void>();
  readonly #ouvintesDaRede = new Set<(e: EstadoDaRede) => void>();
  #fechado = false;

  private constructor(livroId: string, d: DependenciasDaLeitura, doc: Documento, espaco: Espaco) {
    this.livroId = livroId;
    this.#d = d;
    this.pessoa = d.pessoa;
    this.doc = doc;
    this.espaco = espaco;
    this.#agora = d.agora ?? Date.now;
    doc.y.on('update', () => {
      if (this.#fechado) return;
      const atual = this.ler();
      for (const f of this.#ouvintes) f(atual);
    });
  }

  /** Abre o documento `leitura` do livro para a pessoa e liga a sincronia do espaço da Biblioteca. */
  static async abrir(livroId: string, d: DependenciasDaLeitura): Promise<LeituraNoNucleo> {
    const g1 = d.geracoes().get(1);
    if (!g1) throw new Error('sem-geracao');
    const { sal } = indiceDaPessoa(g1, 'biblioteca');
    const nome = nomeDoEspaco(d.pessoa, sal);
    if (!nome) throw new Error('sem-geracao');
    const { doc: docId } = indiceDaPessoa(g1, nomeDoDocDeLeitura(livroId));
    const doc = await Documento.abrir({
      id: docId,
      tipo: TIPO_LEITURA,
      esquema: 1,
      armazem: d.armazem,
      identidade: d.identidade,
      chaveiro: chaveiroDaPessoa(docId, d.geracoes()),
      porteiro: d.porteiro,
      canal: d.canal,
    });
    const l = new LeituraNoNucleo(livroId, d, doc, { nome, sal });
    await l.#ligarRede();
    return l;
  }

  get #estado(): Y.Map<unknown> {
    return this.doc.y.getMap('estado');
  }

  get #anotacoes(): Y.Map<unknown> {
    return this.doc.y.getMap('anotacoes');
  }

  /** Os dados atuais da leitura (posição e anotações validadas). */
  ler(): DadosLivro {
    return lerDados({
      capitulo: this.#estado.get('capitulo'),
      fracao: this.#estado.get('fracao'),
      anotacoes: [...this.#anotacoes.values()],
    });
  }

  /** A migração silenciosa a partir do `inventario/item` da ponte já foi feita/conferida? */
  jaMigrado(): boolean {
    return this.#estado.get('migrado') === true;
  }

  /** Atualiza onde a pessoa parou no livro. */
  definirPosicao(capitulo: number, fracao: number): void {
    if (this.#fechado || !this.doc.podeEscrever) return;
    const cap = Number.isInteger(capitulo) && capitulo > 0 ? capitulo : 1;
    const f = typeof fracao === 'number' && Number.isFinite(fracao) ? Math.min(1, Math.max(0, fracao)) : 0;
    const atualCap = this.#estado.get('capitulo');
    const atualFrac = this.#estado.get('fracao');
    if (atualCap === cap && typeof atualFrac === 'number' && Math.abs(atualFrac - f) <= 0.0005) return;
    this.doc.mudar(() => {
      this.#estado.set('capitulo', cap);
      this.#estado.set('fracao', f);
      this.#estado.set('atualizado', this.#agora());
    });
  }

  /** Cria ou atualiza uma anotação pelo seu `id`. */
  salvarAnotacao(a: Anotacao): void {
    if (this.#fechado || !this.doc.podeEscrever) return;
    this.doc.mudar(() => {
      this.#anotacoes.set(a.id, { ...a });
      this.#estado.set('atualizado', this.#agora());
    });
  }

  /** Apaga uma anotação pelo seu `id`. */
  apagarAnotacao(id: string): void {
    if (this.#fechado || !this.doc.podeEscrever) return;
    if (!this.#anotacoes.has(id)) return;
    this.doc.mudar(() => {
      this.#anotacoes.delete(id);
      this.#estado.set('atualizado', this.#agora());
    });
  }

  /**
   * Migração silenciosa a partir do `inventario/item` antigo na ponte (§12.1 e §12.2):
   * nunca sobrescreve progresso já gravado nem duplica anotações, marca `migrado: true` para não ressuscitar
   * anotações apagadas depois, e confere de volta que todos os dados antigos ficaram intactos.
   */
  migrarDaPonte(antigo: DadosLivro | null): ResultadoDaMigracao {
    if (this.jaMigrado()) return { migrou: false, conferido: true };
    if (!this.doc.podeEscrever) return { migrou: false, conferido: false };
    const vazio = !antigo || (antigo.capitulo === 1 && antigo.fracao === 0 && antigo.anotacoes.length === 0);
    if (vazio) {
      this.doc.mudar(() => {
        this.#estado.set('migrado', true);
      });
      return { migrou: false, conferido: true };
    }
    const tinhaCapitulo = this.#estado.has('capitulo');
    this.doc.mudar(() => {
      if (!tinhaCapitulo) {
        this.#estado.set('capitulo', antigo.capitulo);
        this.#estado.set('fracao', antigo.fracao);
        this.#estado.set('atualizado', this.#agora());
      }
      for (const a of antigo.anotacoes) {
        if (!this.#anotacoes.has(a.id)) this.#anotacoes.set(a.id, { ...a });
      }
      this.#estado.set('migrado', true);
    });
    const lido = this.ler();
    const porId = new Map(lido.anotacoes.map((a) => [a.id, a]));
    const notasOk = antigo.anotacoes.every((a) => {
      const x = porId.get(a.id);
      return Boolean(x && x.capitulo === a.capitulo && x.inicio === a.inicio && x.fim === a.fim && x.texto === a.texto && x.nota === a.nota && x.cor === a.cor && x.criada === a.criada);
    });
    const posOk = tinhaCapitulo || (lido.capitulo === antigo.capitulo && Math.abs(lido.fracao - antigo.fracao) < 1e-6);
    return { migrou: true, conferido: notasOk && posOk && this.jaMigrado() };
  }

  aoMudar(f: (d: DadosLivro) => void): () => void {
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
    await this.doc.descarregar().catch(() => undefined);
  }

  async fechar(): Promise<void> {
    if (this.#fechado) return;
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
    const lider = this.#d.lider(`${nomeDasAbas(this.pessoa)}:biblioteca:${this.livroId}`);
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
