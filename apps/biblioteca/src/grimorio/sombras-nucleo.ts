// SPDX-License-Identifier: MPL-2.0

/**
 * O LIVRO DAS SOMBRAS NO NÚCLEO (`apps/biblioteca/src/grimorio/sombras-nucleo.ts`):
 * segue a arquitetura de documentos cifrados em Yjs da plataforma (`@ekfrase/sincronia` + `@ekfrase/transporte`
 * + `@ekfrase/interface/nucleo-no-navegador.ts`), idêntica à do `@ekfrase/notas`:
 *
 * - **O ÍNDICE** (`sombras-indice`, derivado de `indiceDaPessoa(g1, 'sombras')`): guarda os feitiços salvos do
 *   Grimório Ekfrase (`salvos`, com favorito e anotação pessoal) e os cabeçalhos dos rituais próprios (`proprios`).
 * - **CADA RITUAL PRÓPRIO** (`sombra`, UUID v4): um documento Yjs próprio no mesmo espaço, gerido pelo
 *   `CicloDoEspaco` + `IndiceDoCiclo` (Regra 11 de `CLAUDE.md`: lixeira de 48 h, restauração, exclusão definitiva e
 *   resolução de conflitos entre aparelhos via `Ciclo.tsx`, nunca flags próprias de exclusão).
 * - **COM E SEM CONTA:** funciona 100% offline sem conta (`semConta`, com identidade local deste aparelho no IndexedDB)
 *   e, quando a pessoa entra na conta Ekfrase com o cofre aberto, sincroniza cifrado ponta a ponta entre os aparelhos
 *   dela (ao vivo pelo `fio` quando disponível) e leva automaticamente o que foi escrito sem conta (`levarParaAConta`),
 *   além de migrar uma única vez o `localStorage` antigo, se existir.
 */
import { chaveiroDaPessoa, indiceDaPessoa, type Identidade } from '@ekfrase/identidade';
import {
  chavesDaConta,
  contaGrava,
  guardaDoNavegador,
  lembrancaEm,
  lembrarQueGrava,
  ligarNucleoNoNavegador,
  semConta,
  type OpcoesSemConta,
} from '@ekfrase/interface/nucleo-no-navegador.ts';
import {
  CicloDoEspaco,
  copiarDocumento,
  Documento,
  ErroDeSincronia,
  IndiceDoCiclo,
  nomeDasAbas,
  TIPO_DO_INDICE_DO_CICLO,
  Y,
  type Armazem,
  type CanalDeAbas,
  type ConflitoDeAparelho,
  type Lider,
  type Porteiro,
} from '@ekfrase/sincronia';
import { nomeDoEspaco, Sincronizador, TransporteAparelho, type Espaco, type EstadoDaRede, type ResumoDaNuvem, type Transporte } from '@ekfrase/transporte';
import { bytesToHex, randomBytes } from '@noble/hashes/utils.js';
import { chaveCaderno } from './dados.ts';
import { lerLivroSombrasLegado, limparLivroSombrasLegado, sanitizarProprio, type FeiticoPessoal, type FeiticoSalvo, type LivroSombras } from './sombras.ts';

export const TIPO_SOMBRAS_INDICE = 'sombras-indice';
export const TIPO_SOMBRA = 'sombra';

const RAIZES = { ritual: 'mapa' } as const;
const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

export function uuidSombra(): string {
  const b = randomBytes(16);
  b[6] = (b[6]! & 0x0f) | 0x40;
  b[8] = (b[8]! & 0x3f) | 0x80;
  const h = bytesToHex(b);
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

export const ehUuidSombra = (id: string): boolean => UUID_V4.test(id);

export interface DependenciasDasSombras {
  readonly pessoa: string;
  readonly identidade: Identidade;
  readonly geracoes: () => ReadonlyMap<number, Uint8Array>;
  readonly armazem: Armazem;
  readonly porteiro: Porteiro;
  readonly canal: CanalDeAbas | null;
  readonly caminhos: () => Transporte[];
  readonly lider: (nome: string) => Lider | null;
  readonly conflitos?: () => readonly ConflitoDeAparelho[];
  readonly nuvem?: (espaco: Espaco) => Promise<ResumoDaNuvem | null>;
  readonly esperaDaNuvem?: number;
  readonly agora?: () => number;
}

interface Aberta {
  readonly doc: Documento;
  readonly parar: () => void;
}

function aceitarFim(e: unknown): void {
  if (!(e instanceof ErroDeSincronia && e.codigo === 'fim')) throw e;
}

const dormir = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

function gravarRitualNoMapa(mapa: Y.Map<unknown>, f: FeiticoPessoal): void {
  mapa.set('id', f.id);
  mapa.set('titulo', f.titulo);
  mapa.set('tituloOriginal', f.tituloOriginal);
  mapa.set('categoria', f.categoria);
  mapa.set('momentoRitual', f.momentoRitual);
  mapa.set('fonte', f.fonte);
  mapa.set('origemGrimorio', f.origemGrimorio ?? null);
  mapa.set('entidades', [...f.entidades]);
  mapa.set('tags', [...f.tags]);
  mapa.set('materiaisTexto', f.materiaisTexto);
  mapa.set('passosTexto', f.passosTexto);
  mapa.set('encantamentoTexto', f.encantamentoTexto);
  mapa.set('notasPessoais', f.notasPessoais);
  mapa.set('criadoEm', f.criadoEm);
  mapa.set('atualizadoEm', f.atualizadoEm);
}

function lerRitualDoDoc(id: string, doc: Documento, resumo?: Y.Map<unknown>): FeiticoPessoal | null {
  const mapa = doc.y.getMap('ritual');
  const raw: Record<string, unknown> = { id };
  for (const [k, v] of mapa.entries()) raw[k] = v;
  if (typeof raw['titulo'] !== 'string' && resumo) {
    for (const [k, v] of resumo.entries()) if (raw[k] === undefined) raw[k] = v;
  }
  if (typeof raw['titulo'] !== 'string') return null;
  return sanitizarProprio({ ...raw, id });
}

export class SombrasNoNucleo {
  readonly pessoa: string;
  readonly eu: string;
  readonly indice: Documento;
  readonly espaco: Espaco;
  readonly indiceDoCiclo: IndiceDoCiclo;
  readonly #espacoDoIndice: Espaco;
  readonly #d: DependenciasDasSombras;
  readonly #agora: () => number;
  #ciclo!: CicloDoEspaco;
  #sinc: Sincronizador | null = null;
  #lider: Lider | null = null;
  readonly #abertas = new Map<string, Aberta>();
  readonly #abrindo = new Map<string, Promise<Documento>>();
  readonly #parar: Array<() => void> = [];
  readonly #ouvintes = new Set<() => void>();
  readonly #ouvintesDaRede = new Set<(e: EstadoDaRede) => void>();
  #ids = '';
  #refazer: ReturnType<typeof setTimeout> | null = null;
  #fechado = false;

  private constructor(d: DependenciasDasSombras, indice: Documento, espaco: Espaco, indiceCiclo: IndiceDoCiclo, espacoIndice: Espaco) {
    this.#d = d;
    this.pessoa = d.pessoa;
    this.eu = d.identidade.endereco;
    this.indice = indice;
    this.espaco = espaco;
    this.indiceDoCiclo = indiceCiclo;
    this.#espacoDoIndice = espacoIndice;
    this.#agora = d.agora ?? Date.now;
  }

  static async ligar(d: DependenciasDasSombras): Promise<SombrasNoNucleo> {
    const g1 = d.geracoes().get(1);
    if (!g1) throw new Error('sem-geracao');
    const daPessoa = async (qual: string, tipo: string) => {
      const { doc, sal } = indiceDaPessoa(g1, qual);
      const nome = nomeDoEspaco(d.pessoa, sal);
      if (!nome) throw new Error('sem-geracao');
      const documento = await Documento.abrir({
        id: doc,
        tipo,
        armazem: d.armazem,
        identidade: d.identidade,
        chaveiro: chaveiroDaPessoa(doc, d.geracoes()),
        porteiro: d.porteiro,
        canal: d.canal,
      });
      return { documento, espaco: { nome, sal } };
    };
    const indice = await daPessoa('sombras', TIPO_SOMBRAS_INDICE);
    const cicloIndice = await daPessoa('ciclo', TIPO_DO_INDICE_DO_CICLO);
    const s = new SombrasNoNucleo(d, indice.documento, indice.espaco, new IndiceDoCiclo(cicloIndice.documento), cicloIndice.espaco);
    await s.#ligarCiclo();
    await s.#ligarRede();
    await s.#abrirPropriosVivos();
    void s.#tirarAcabados();
    return s;
  }

  get ciclo(): CicloDoEspaco {
    return this.#ciclo;
  }

  get fechado(): boolean {
    return this.#fechado;
  }

  get #salvos(): Y.Map<Y.Map<unknown>> {
    return this.indice.y.getMap('salvos');
  }

  get #proprios(): Y.Map<Y.Map<unknown>> {
    return this.indice.y.getMap('proprios');
  }

  /** Estado completo do Livro das Sombras para a interface (apenas rituais vivos fora da lixeira). */
  ler(): LivroSombras {
    const salvos: Record<string, FeiticoSalvo> = {};
    for (const [k, m] of this.#salvos.entries()) {
      if (!(m instanceof Y.Map)) continue;
      const obraSlug = m.get('obraSlug');
      const feiticoId = m.get('feiticoId');
      if (typeof obraSlug !== 'string' || typeof feiticoId !== 'string') continue;
      const chave = chaveCaderno(obraSlug, feiticoId);
      salvos[chave] = {
        chave: k || chave,
        obraSlug,
        obraTitulo: typeof m.get('obraTitulo') === 'string' ? (m.get('obraTitulo') as string) : obraSlug,
        feiticoId,
        feiticoTitulo: typeof m.get('feiticoTitulo') === 'string' ? (m.get('feiticoTitulo') as string) : feiticoId,
        favorito: Boolean(m.get('favorito')),
        nota: typeof m.get('nota') === 'string' ? (m.get('nota') as string) : '',
        atualizadoEm: typeof m.get('atualizadoEm') === 'string' ? (m.get('atualizadoEm') as string) : new Date(this.#agora()).toISOString(),
      };
    }

    const proprios: FeiticoPessoal[] = [];
    for (const [id, resumo] of this.#proprios.entries()) {
      if (!UUID_V4.test(id) || !(resumo instanceof Y.Map) || this.#ciclo.acabou(id)) continue;
      const aberta = this.#abertas.get(id);
      if (aberta) {
        const lido = lerRitualDoDoc(id, aberta.doc, resumo);
        if (lido) proprios.push(lido);
      } else {
        const raw: Record<string, unknown> = { id };
        for (const [rk, rv] of resumo.entries()) raw[rk] = rv;
        const p = sanitizarProprio(raw);
        if (p) proprios.push(p);
      }
    }
    proprios.sort((a, b) => b.atualizadoEm.localeCompare(a.atualizadoEm));
    return { salvos, proprios };
  }

  quantosNaLixeira(): number {
    return this.#ciclo.lixeira().length;
  }

  aoMudar(f: () => void): () => void {
    this.#ouvintes.add(f);
    return () => void this.#ouvintes.delete(f);
  }

  aoMudarRede(f: (e: EstadoDaRede) => void): () => void {
    this.#ouvintesDaRede.add(f);
    return () => void this.#ouvintesDaRede.delete(f);
  }

  /** Guarda, atualiza ou remove um feitiço favoritado/anotado do Grimório Ekfrase. */
  salvarFeiticoDoGrimorio(item: {
    obraSlug: string;
    obraTitulo: string;
    feiticoId: string;
    feiticoTitulo: string;
    favorito: boolean;
    nota: string;
    atualizadoEm?: string;
  }): void {
    if (this.#fechado || !this.indice.podeEscrever) return;
    const chave = chaveCaderno(item.obraSlug, item.feiticoId);
    const notaLimpa = item.nota;
    if (!item.favorito && notaLimpa.trim() === '') {
      if (this.#salvos.has(chave)) this.indice.mudar(() => this.#salvos.delete(chave));
      return;
    }
    const iso = item.atualizadoEm ?? new Date(this.#agora()).toISOString();
    this.indice.mudar(() => {
      let m = this.#salvos.get(chave);
      if (!(m instanceof Y.Map)) {
        m = new Y.Map<unknown>();
        this.#salvos.set(chave, m);
      }
      m.set('obraSlug', item.obraSlug);
      m.set('obraTitulo', item.obraTitulo);
      m.set('feiticoId', item.feiticoId);
      m.set('feiticoTitulo', item.feiticoTitulo);
      m.set('favorito', item.favorito);
      m.set('nota', notaLimpa);
      m.set('atualizadoEm', iso);
    });
  }

  removerSalvo(chave: string): void {
    if (this.#fechado || !this.indice.podeEscrever) return;
    if (this.#salvos.has(chave)) this.indice.mudar(() => this.#salvos.delete(chave));
  }

  /** Cria ou atualiza um feitiço/ritual próprio (garantindo UUID v4 para o documento Yjs). */
  async salvarProprio(registro: FeiticoPessoal): Promise<FeiticoPessoal> {
    if (this.#fechado || !this.indice.podeEscrever) throw new Error('fechado');
    const id = UUID_V4.test(registro.id) ? registro.id : uuidSombra();
    const normalizado: FeiticoPessoal = { ...registro, id };
    const doc = await this.#doc(id);
    doc.mudar((y) => gravarRitualNoMapa(y.getMap('ritual'), normalizado));
    this.indice.mudar(() => {
      let m = this.#proprios.get(id);
      if (!(m instanceof Y.Map)) {
        m = new Y.Map<unknown>();
        this.#proprios.set(id, m);
      }
      m.set('titulo', normalizado.titulo);
      m.set('tituloOriginal', normalizado.tituloOriginal);
      m.set('categoria', normalizado.categoria);
      m.set('momentoRitual', normalizado.momentoRitual);
      m.set('criadoEm', normalizado.criadoEm);
      m.set('atualizadoEm', normalizado.atualizadoEm);
    });
    await Promise.all([doc.descarregar(), this.indice.descarregar()]);
    this.#avisar();
    return normalizado;
  }

  /** Move um ritual próprio para a lixeira de 48 horas do `CicloDoEspaco` (Regra 11). */
  async apagarProprio(id: string): Promise<void> {
    if (this.#fechado || !UUID_V4.test(id) || this.#ciclo.acabou(id)) return;
    const resumo = this.#proprios.get(id);
    const nome = resumo instanceof Y.Map && typeof resumo.get('titulo') === 'string' ? (resumo.get('titulo') as string) : '';
    await this.#ciclo.apagar([{ doc: id, nome }]).catch(aceitarFim);
  }

  /** Restaura um ritual próprio da lixeira de 48 horas. */
  async restaurarProprio(id: string): Promise<void> {
    if (this.#fechado || !UUID_V4.test(id)) return;
    if (this.#ciclo.acabou(id)) {
      await this.#ciclo.restaurar([id]);
      await this.#doc(id).catch(() => null);
      this.#avisar();
    }
  }

  /** Mescla um `LivroSombras` completo (ex.: importação de `.ekfr` ou migração do `localStorage` legado). */
  async mesclarLivro(livro: LivroSombras): Promise<{ salvos: number; proprios: number }> {
    let salvos = 0;
    let proprios = 0;
    for (const s of Object.values(livro.salvos)) {
      this.salvarFeiticoDoGrimorio(s);
      salvos++;
    }
    for (const p of livro.proprios) {
      await this.salvarProprio(p);
      proprios++;
    }
    await this.descarregar();
    return { salvos, proprios };
  }

  /** Copia os feitiços salvos e os rituais próprios vivos para `destino` (ao entrar na conta). */
  async copiarPara(destino: SombrasNoNucleo): Promise<number> {
    await this.#abrirPropriosVivos();
    const estado = this.ler();
    let copiados = 0;
    for (const s of Object.values(estado.salvos)) {
      if (!destino.#salvos.has(s.chave)) {
        destino.salvarFeiticoDoGrimorio(s);
        copiados++;
      }
    }
    for (const p of estado.proprios) {
      if (destino.#proprios.has(p.id) || destino.#ciclo.acabou(p.id)) continue;
      await destino.salvarProprio(p);
      copiados++;
    }
    await destino.descarregar();
    return copiados;
  }

  async porteiroMudou(): Promise<number> {
    return (await this.#sinc?.porteiroMudou()) ?? 0;
  }

  async sincronizarAgora(): Promise<void> {
    await this.descarregar();
    await this.#abrirEspacos();
  }

  async descarregar(): Promise<void> {
    await Promise.all([
      this.indice.descarregar().catch(() => undefined),
      this.indiceDoCiclo.documento.descarregar().catch(() => undefined),
      ...[...this.#abertas.values()].map((a) => a.doc.descarregar().catch(() => undefined)),
    ]);
  }

  async fechar(): Promise<void> {
    if (this.#fechado) return;
    this.#fechado = true;
    if (this.#refazer) clearTimeout(this.#refazer);
    await this.#ciclo.fechar().catch(() => undefined);
    await Promise.all([...this.#abrindo.values()].map((p) => p.catch(() => undefined)));
    for (const [id] of [...this.#abertas]) await this.#fecharDoc(id);
    await this.indice.fechar().catch(() => undefined);
    await this.indiceDoCiclo.documento.fechar().catch(() => undefined);
    for (const f of this.#parar) f();
    this.#parar.length = 0;
    await this.#sinc?.fechar().catch(() => undefined);
    this.#lider?.soltar();
    this.#ouvintes.clear();
    this.#ouvintesDaRede.clear();
  }

  // ---------- por dentro ----------

  async #abrirPropriosVivos(): Promise<void> {
    const ids = [...this.#proprios.keys()].filter((id) => UUID_V4.test(id) && !this.#ciclo.acabou(id));
    await Promise.all(ids.map((id) => this.#doc(id).catch(() => null)));
  }

  async #porCopia(copia: Documento, de: string): Promise<void> {
    await copia.descarregar();
    const origem = this.#proprios.get(de);
    const lido = lerRitualDoDoc(copia.id, copia, origem instanceof Y.Map ? origem : undefined);
    const agoraIso = new Date(this.#agora()).toISOString();
    if (!lido || (!lido.titulo.trim() && !lido.materiaisTexto.trim() && !lido.passosTexto.trim() && !lido.encantamentoTexto.trim())) {
      await this.#ciclo.apagar([{ doc: copia.id, nome: '' }]).catch(() => undefined);
      await this.#ciclo.apagarDeVez([copia.id]).catch(() => undefined);
      return;
    }
    copia.mudar((y) => gravarRitualNoMapa(y.getMap('ritual'), { ...lido, id: copia.id, atualizadoEm: agoraIso }));
    await copia.descarregar();
    this.indice.mudar(() => {
      const m = new Y.Map<unknown>();
      m.set('titulo', lido.titulo);
      m.set('tituloOriginal', lido.tituloOriginal);
      m.set('categoria', lido.categoria);
      m.set('momentoRitual', lido.momentoRitual);
      m.set('criadoEm', lido.criadoEm);
      m.set('atualizadoEm', agoraIso);
      this.#proprios.set(copia.id, m);
    });
    await this.indice.descarregar();
  }

  async #tirarAcabados(): Promise<void> {
    if (this.#lider && !this.#lider.ehLider) return;
    await this.#ciclo.atualizar().catch(() => undefined);
    if (this.#fechado || !this.indice.podeEscrever) return;
    const comPergunta = new Set(this.#ciclo.perguntas().map((p) => p.doc));
    const saem = [...this.#proprios.keys()].filter((id) => !comPergunta.has(id) && this.#ciclo.estado(id).estado === 'definitivo');
    if (saem.length > 0) this.indice.mudar(() => saem.forEach((id) => this.#proprios.delete(id)));
  }

  async #ligarCiclo(): Promise<void> {
    const { armazem, identidade, porteiro, canal } = this.#d;
    this.#ciclo = await CicloDoEspaco.abrir({
      espaco: this.espaco.nome,
      app: 'biblioteca',
      armazem,
      identidade,
      pessoa: this.pessoa,
      dona: this.pessoa,
      porteiro,
      chaveiroDe: (id) => chaveiroDaPessoa(id, this.#d.geracoes()),
      abrir: (id) => (id === this.indice.id ? Promise.resolve(this.indice) : UUID_V4.test(id) ? this.#doc(id).catch(() => null) : Promise.resolve(null)),
      documentos: () => this.#documentosDaqui(),
      indice: this.indiceDoCiclo,
      ganchos: {
        novoDocumento: () => this.#doc(uuidSombra()),
        aoResgatar: (copia, de) => this.#porCopia(copia, de),
        aoManterNovo: (copia, de) => this.#porCopia(copia, de),
        aoGuardarCopia: () => Promise.reject(new Error('o Livro das Sombras não se apaga inteiro')),
        raizes: () => RAIZES,
      },
      temNuvem: () => this.#sinc?.temNuvem ?? false,
      canal,
      agora: this.#agora,
    });
    const aoMudarIndice = () => {
      if (this.#fechado) return;
      void this.#abrirPropriosVivos().then(() => this.#avisar());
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
    };
    this.indice.y.on('update', aoMudarIndice);
    this.#parar.push(
      () => this.indice.y.off('update', aoMudarIndice),
      this.#ciclo.aoMudar(() => {
        if (this.#fechado) return;
        void this.#tirarAcabados();
        this.#avisar();
      }),
      this.indiceDoCiclo.aoMudar(() => this.#avisar()),
    );
  }

  #avisar(): void {
    if (!this.#fechado) for (const f of this.#ouvintes) f();
  }

  #documentos(): string[] {
    const ids = [this.indice.id];
    for (const id of this.#proprios.keys()) if (UUID_V4.test(id)) ids.push(id);
    return ids;
  }

  async #documentosDaqui(): Promise<string[]> {
    const ids = new Set(this.#documentos());
    for (const { id, tipo } of await this.#d.armazem.documentos()) if (tipo === TIPO_SOMBRA && UUID_V4.test(id)) ids.add(id);
    return [...ids];
  }

  async #abrirEspacos(): Promise<void> {
    const ind = this.#espacoDoIndice;
    await Promise.all([
      this.#sinc?.abrirEspaco(ind.nome, async () => [this.indiceDoCiclo.documento.id], ind.sal),
      this.#sinc?.abrirEspaco(this.espaco.nome, () => this.#documentosDaqui(), this.espaco.sal),
    ]);
  }

  async #ligarRede(): Promise<void> {
    const lider = this.#d.lider(`${nomeDasAbas(this.pessoa)}:sombras`);
    this.#lider = lider;
    const sinc = new Sincronizador({
      armazem: this.#d.armazem,
      abrir: async (id, esp) => {
        if (esp === this.#espacoDoIndice.nome) return id === this.indiceDoCiclo.documento.id ? this.indiceDoCiclo.documento : null;
        if (esp !== this.espaco.nome) return null;
        if (id === this.indice.id) return this.indice;
        return !this.#fechado && UUID_V4.test(id) ? this.#doc(id).catch(() => null) : null;
      },
      ciclo: (esp) => (esp === this.espaco.nome ? this.#ciclo : null),
      transportes: this.#d.caminhos(),
      aparelho: new TransporteAparelho(this.#d.canal),
      lider,
      ...(this.#d.conflitos ? { conflitos: this.#d.conflitos } : {}),
      bases: { porteiro: () => this.#d.porteiro, nuvem: this.#d.nuvem, espera: this.#d.esperaDaNuvem, quais: 'todos', parar: () => this.#fechado },
    });
    this.#sinc = sinc;
    this.#parar.push(
      sinc.vigiar(this.indice),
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

  #doc(id: string): Promise<Documento> {
    const a = this.#abertas.get(id);
    if (a) return Promise.resolve(a.doc);
    const ja = this.#abrindo.get(id);
    if (ja) return ja;
    const p = (async () => {
      const doc = await Documento.abrir({
        id,
        tipo: TIPO_SOMBRA,
        armazem: this.#d.armazem,
        identidade: this.#d.identidade,
        chaveiro: chaveiroDaPessoa(id, this.#d.geracoes()),
        porteiro: this.#d.porteiro,
        canal: this.#d.canal,
        ciclo: this.#ciclo,
        agora: this.#agora,
      });
      const avisarDoc = () => this.#avisar();
      doc.y.on('update', avisarDoc);
      const pararSinc = this.#sinc ? this.#sinc.vigiar(doc) : () => undefined;
      this.#abertas.set(id, {
        doc,
        parar: () => {
          doc.y.off('update', avisarDoc);
          pararSinc();
        },
      });
      return doc;
    })().finally(() => this.#abrindo.delete(id));
    this.#abrindo.set(id, p);
    return p;
  }

  async #fecharDoc(id: string): Promise<void> {
    const a = this.#abertas.get(id);
    if (!a) return;
    this.#abertas.delete(id);
    a.parar();
    await a.doc.fechar().catch(() => undefined);
  }
}

// ---------- Ligação no navegador (com conta + offline sem conta + migração silenciosa) ----------

export type OndeSombras = 'nuvem' | 'aparelho' | 'sem-conta';

export interface SombrasLigadas {
  readonly sombras: SombrasNoNucleo;
  readonly onde: OndeSombras;
}

const GRAVOU = 'ekfrase.sombras.grava.';
const CURSOR = 'ekfrase.sombras.cursor.';
const LOCAL = 'ekfrase.sombras.local';

async function migrarLegadoSeHouver(sombras: SombrasNoNucleo): Promise<void> {
  const legado = lerLivroSombrasLegado();
  if (!legado) return;
  if (Object.keys(legado.salvos).length > 0 || legado.proprios.length > 0) {
    await sombras.mesclarLivro(legado);
  }
  limparLivroSombrasLegado();
}

export async function ligarSombrasSemConta(o: OpcoesSemConta = {}): Promise<SombrasLigadas> {
  const d = (await semConta(LOCAL, o).dependencias(true))!;
  const sombras = await SombrasNoNucleo.ligar(d);
  await migrarLegadoSeHouver(sombras);
  return { sombras, onde: 'sem-conta' };
}

export async function levarSombrasParaAConta(conta: SombrasNoNucleo, o: OpcoesSemConta = {}): Promise<number> {
  const sc = semConta(LOCAL, o);
  const d = await sc.dependencias(false);
  if (!d) return 0;
  const local = await SombrasNoNucleo.ligar(d);
  let n = 0;
  try {
    n = await local.copiarPara(conta);
    await conta.descarregar();
  } finally {
    await local.fechar();
  }
  await sc.apagar();
  return n;
}

/**
 * Abre o Livro das Sombras ligado à conta Ekfrase (se as chaves da conta estiverem abertas aqui),
 * levando automaticamente tudo o que estava guardado sem conta neste aparelho; se não houver conta
 * ou o cofre estiver trancado, abre a identidade offline deste aparelho (`semConta`), garantindo
 * funcionamento offline em qualquer situação.
 */
export async function ligarSombrasNoNavegador(o: OpcoesSemConta = {}): Promise<SombrasLigadas> {
  try {
    const abertas = await chavesDaConta();
    if (abertas) {
      const { pessoa } = abertas.ap;
      const { grava } = await contaGrava(GRAVOU, pessoa);
      const nav = await ligarNucleoNoNavegador(abertas, {
        grava,
        abrirArmazem: o.abrirArmazem,
        lembranca: lembrancaEm(o.guarda ?? guardaDoNavegador, CURSOR),
      });
      const sombras = await SombrasNoNucleo.ligar(nav.dependencias);
      nav.aoAprender(() => {
        void sombras.porteiroMudou();
        void sombras.sincronizarAgora().catch(() => undefined);
      });
      if (grava) lembrarQueGrava(GRAVOU, pessoa);
      await migrarLegadoSeHouver(sombras);
      await levarSombrasParaAConta(sombras, o).catch(() => 0);
      return { sombras, onde: grava ? 'nuvem' : 'aparelho' };
    }
  } catch {
    // sem chaves da conta abertas: cai no modo offline sem conta abaixo
  }
  return ligarSombrasSemConta(o);
}

// Re-exporta `copiarDocumento` para facilitar testes de conformidade se necessário
export { copiarDocumento };
