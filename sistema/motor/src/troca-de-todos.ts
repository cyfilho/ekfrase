// SPDX-License-Identifier: MPL-2.0

/**
 * O DESKTOP SINCRONIZA TODOS OS APPS POR UMA MÍDIA (M1d, 31/12/2026; `docs/ARQUITETURA.md` §7.6.1). Sem Electron, para os testes rodarem
 * no Vitest: o `main.ts` dá as janelas, as mídias e o Writer.
 *
 * Quem troca é sempre a página de cada app, com as chaves dela. Aqui só se decide a vez: um app de cada vez, na janela que já está aberta ou
 * numa escondida, que fecha no fim. O processo principal continua sem ver texto nem chave.
 *
 * - **Só o castelo pede** (`trocar`). A troca `sozinha` não abre quem não tem o que fazer: guarda, por mídia e app fechado, como estavam os
 *   arquivos dele na última vez que ficou em dia, e um app fechado não muda.
 * - **O Writer trancado** espera a senha da pasta (`trocarWriter`). Ela abre os textos na hora, não fica guardada, e o Writer tranca no fim.
 * - **O que outro app deste computador gravou não é novidade para um app fechado** (o Writer e o Notas gravam notas, cada um no seu arquivo):
 *   já está na mídia, e o outro computador lê os dois. Sem isto, escrever uma nota no Writer abriria o Notas a cada minuto.
 * - **Nada espera para sempre:** a janela que não diz que ouve, a página que se cala e a troca longa demais viram `sem-resposta`.
 */
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { mkdir, rename, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import {
  APPS_DA_TROCA,
  dadosDoApp,
  type Contagem,
  type ErroDaSenhaDoWriter,
  type FimNoApp,
  type LinhaDoApp,
  type ModoDaTroca,
  type PedidoDeTroca,
  type RelatoDoApp,
  type SituacaoDoApp,
  type TrocaNaMidia,
} from '@ekfrase/interface/troca-de-todos.ts';

const WRITER = 'writer';

export interface MidiaDaTroca {
  readonly id: string;
  readonly nome: string;
  readonly escolhida: boolean;
  readonly arquivos: ReadonlyArray<{ readonly nome: string; readonly tamanho: number; readonly mudou: number }>;
}

/** O Writer visto daqui: `sem-uso` = nunca teve pasta ou senha neste computador. */
export interface WriterNaTroca {
  estado(): 'sem-uso' | 'sem-pasta' | 'trancado' | 'aberto';
  abrir(senha: string): Promise<{ readonly ok: true } | { readonly ok: false; readonly erro: ErroDaSenhaDoWriter }>;
  trancar(): Promise<unknown>;
  /** Como está a pasta trancada: ela muda se outro programa, ou outro computador, escrever nela. */
  marca(): Promise<string>;
}

export interface Prazos {
  /** Até a página dizer que ouve. */
  readonly ouvir: number;
  /** O maior silêncio (a página avisa a cada 5 s que continua). */
  readonly silencio: number;
  readonly teto: number;
}

export interface OpcoesDaTrocaDeTodos {
  instalados(): readonly string[];
  midias(): Promise<readonly MidiaDaTroca[]>;
  /** A janela do app. `escondida` = aberta só para trocar. */
  janela(app: string): 'fechada' | 'aberta' | 'escondida';
  /** A janela do castelo está aberta? Sem ela, nenhum app se abre escondido. */
  castelo(): boolean;
  abrirEscondida(app: string): boolean;
  /** Fecha a janela, se for a escondida. Volta quando ela saiu (no Writer, com os textos trancados). */
  fecharEscondida(app: string): Promise<void>;
  pedir(app: string, p: PedidoDeTroca): void;
  readonly writer: WriterNaTroca;
  /** Onde fica guardado o que já está em dia. */
  readonly arquivo: string;
  aoMudar(estado: readonly TrocaNaMidia[]): void;
  readonly prazos?: Partial<Prazos>;
}

interface Linha {
  situacao: SituacaoDoApp;
  foi: Contagem;
  veio: Contagem;
  pessoa: string | null;
  /** Como estavam os arquivos quando a situação valeu. */
  marca: string;
  /** Alguma coisa pode ter mudado desde então. */
  velha: boolean;
  /** Leu e gravou tudo (o "Trazer" só lê). */
  inteira: boolean;
  /** O app disse isto fechando. */
  ultimo: boolean;
  /** O que a pessoa pediu enquanto o Writer estava trancado. */
  modo: ModoDaTroca;
  /** Quantas vezes já voltou à fila sem ninguém pedir. */
  voltas: number;
}
interface Entrada {
  readonly id: string;
  nome: string;
  escolhida: boolean;
  saiu: boolean;
  readonly linhas: Map<string, Linha>;
}
interface Tarefa {
  readonly n: number;
  readonly app: string;
  readonly midia: string;
  modo: ModoDaTroca;
}

interface Guardado {
  readonly v: 1;
  /** Arquivo da sincronia → o app deste computador que o gravou. */
  nossos: Record<string, string>;
  /** Mídia → app → a marca de quando ele ficou em dia. Só de app fechado. */
  emDia: Record<string, Record<string, string>>;
}

const PRAZOS: Prazos = { ouvir: 45_000, silencio: 30_000, teto: 15 * 60_000 };
const MIDIAS_GUARDADAS = 20;
const ARQUIVOS_GUARDADOS = 100;
const VOLTAS = 2;
const MODOS: ReadonlySet<unknown> = new Set<ModoDaTroca>(['sozinha', 'levar', 'trazer']);
const FINS: ReadonlySet<unknown> = new Set<FimNoApp>(['pronto', 'sem-conta', 'sem-chaves', 'sem-espaco', 'falhou', 'este_saiu']);

/** O Writer que não estava com os textos abertos numa conta. */
const SEM_ABRIR: ReadonlySet<SituacaoDoApp> = new Set<SituacaoDoApp>(['trancado', 'sem-pasta', 'sem-conta']);

const nova = (situacao: SituacaoDoApp, o: Partial<Linha> = {}): Linha => ({ situacao, foi: {}, veio: {}, pessoa: null, marca: '', velha: false, inteira: false, ultimo: false, modo: 'sozinha', voltas: 0, ...o });

const objeto = (x: unknown): Record<string, unknown> => (x && typeof x === 'object' && !Array.isArray(x) ? (x as Record<string, unknown>) : {});

/** O que a página de um app contou, conferido: só os dados dela, e só números. */
export function lerRelato(app: string, x: unknown): RelatoDoApp | null {
  const r = objeto(x);
  const { n, midia, situacao, pessoa } = r;
  if (n !== null && !Number.isSafeInteger(n)) return null;
  if (typeof midia !== 'string' || midia.length === 0 || midia.length > 100) return null;
  if (situacao !== 'trocando' && !FINS.has(situacao)) return null;
  const contagem = (c: unknown): Contagem =>
    Object.fromEntries(
      dadosDoApp(app).flatMap((d) => {
        const v = objeto(c)[d];
        return Number.isSafeInteger(v) && (v as number) >= 0 ? [[d, Math.min(v as number, 1_000_000)]] : [];
      }),
    );
  return {
    n: n as number | null,
    midia,
    situacao: situacao as RelatoDoApp['situacao'],
    foi: contagem(r['foi']),
    veio: contagem(r['veio']),
    pessoa: typeof pessoa === 'string' && /^[0-9a-f]{32}$/.test(pessoa) ? pessoa : null,
    ultimo: r['ultimo'] === true,
  };
}

const somar = (a: Contagem, b: Contagem): Contagem => {
  const s = { ...a };
  for (const [k, v] of Object.entries(b)) s[k] = (s[k] ?? 0) + v;
  return s;
};
const total = (c: Contagem): number => Object.values(c).reduce((s, v) => s + v, 0);

function lerGuardado(arquivo: string): Guardado {
  const limpo = (x: unknown): Record<string, string> => Object.fromEntries(Object.entries(objeto(x)).filter((p): p is [string, string] => typeof p[1] === 'string'));
  try {
    const g = objeto(JSON.parse(readFileSync(arquivo, 'utf8')));
    if (g['v'] !== 1) throw new Error('versao');
    return { v: 1, nossos: limpo(g['nossos']), emDia: Object.fromEntries(Object.entries(objeto(g['emDia'])).map(([m, a]) => [m, limpo(a)])) };
  } catch {
    // sem o arquivo, ou estragado: os apps se abrem uma vez a mais
    return { v: 1, nossos: {}, emDia: {} };
  }
}

export class TrocaDeTodos {
  readonly #o: OpcoesDaTrocaDeTodos;
  readonly #prazos: Prazos;
  readonly #entradas = new Map<string, Entrada>();
  /** As páginas que já ouvem os pedidos. */
  readonly #ouvindo = new Set<string>();
  #fila: Tarefa[] = [];
  /** `fechando`: já terminou, e a janela está saindo. `selada`: já se guardou como a mídia ficou para ele. */
  #atual: (Tarefa & { fechando?: boolean; selada?: boolean }) | null = null;
  #n = 0;
  #silencio: ReturnType<typeof setTimeout> | null = null;
  #teto: ReturnType<typeof setTimeout> | null = null;
  #abrindoWriter = false;
  /** A última troca, até a janela escondida fechar. */
  #acabando: Promise<void> = Promise.resolve();
  /** O que as páginas abertas contam e as janelas que fecham, um de cada vez: o último recado de um app chega antes de ele fechar. */
  #recados: Promise<void> = Promise.resolve();
  readonly #guardado: Guardado;
  #gravando: Promise<unknown> = Promise.resolve();

  constructor(o: OpcoesDaTrocaDeTodos) {
    this.#o = o;
    this.#prazos = { ...PRAZOS, ...o.prazos };
    this.#guardado = lerGuardado(o.arquivo);
  }

  estado(): TrocaNaMidia[] {
    const apps = this.#apps();
    return [...this.#entradas.values()].map((e) => ({
      midia: e.id,
      nome: e.nome,
      saiu: e.saiu,
      apps: apps.flatMap((app): LinhaDoApp[] => {
        const l = e.linhas.get(app);
        return l ? [{ app, situacao: this.#acabandoAgora(app, e.id) && l.situacao !== 'parou' ? 'trocando' : l.situacao, aberto: this.#o.janela(app) === 'aberta', foi: l.foi, veio: l.veio, pessoa: l.pessoa }] : [];
      }),
    }));
  }

  /** Terminou, mas ainda falta ver se sobrou algo para outro app ou outra mídia. Até lá não se diz que acabou: "Já pode tirar" piscaria cedo. */
  #acabandoAgora(app: string, midia: string): boolean {
    const a = this.#atual;
    return !!a?.fechando && a.app === app && a.midia === midia;
  }

  // ---------- o que o castelo pede ----------

  /** Todos os apps instalados com esta mídia. Volta logo, com a fila feita: o andamento chega pelo `aoMudar`. */
  async trocar(midia: unknown, modo: unknown): Promise<boolean> {
    if (!MODOS.has(modo)) return false;
    const m = await this.#midia(midia);
    if (!m || (!m.escolhida && modo !== 'trazer')) return false;
    const e = this.#entrada(m);
    for (const l of e.linhas.values()) l.voltas = 0;
    for (const app of this.#apps()) await this.#avaliar(e, m, app, modo as ModoDaTroca);
    this.#avisar();
    void this.#andar();
    return true;
  }

  /** A senha da pasta, digitada na tela do Desktop. Vale para esta vez: o Writer troca sem janela e tranca no fim. */
  async trocarWriter(midia: unknown, senha: unknown): Promise<{ ok: true } | { ok: false; erro: ErroDaSenhaDoWriter }> {
    const m = await this.#midia(midia);
    if (!m?.escolhida || !this.#apps().includes(WRITER)) return { ok: false, erro: 'midia' };
    if (typeof senha !== 'string' || senha.length === 0 || senha.length > 1024) return { ok: false, erro: 'senha' };
    if (this.#o.janela(WRITER) === 'aberta') return { ok: false, erro: 'aberto' };
    if (this.#abrindoWriter || this.#atual?.app === WRITER) return { ok: false, erro: 'em-uso' };
    this.#abrindoWriter = true;
    try {
      if (this.#o.writer.estado() !== 'aberto') {
        const r = await this.#o.writer.abrir(senha);
        if (!r.ok) return r;
        // a tela que pediu fechou, ou a mídia saiu, enquanto a pasta abria
        if (!this.#o.castelo() || !(await this.#midia(m.id))) {
          this.#abrindoWriter = false;
          await this.#trancarOWriter();
          return { ok: false, erro: 'midia' };
        }
      }
      this.#porNaFila(this.#entrada(m), WRITER, this.#entrada(m).linhas.get(WRITER)?.modo ?? 'sozinha', true);
      // com os textos abertos, as outras mídias ligadas que esperavam a mesma senha vão junto
      for (const e of this.#entradas.values()) if (e.id !== m.id && e.linhas.get(WRITER)?.situacao === 'trancado') this.#porNaFila(e, WRITER, 'sozinha');
    } finally {
      this.#abrindoWriter = false;
    }
    this.#avisar();
    void this.#andar();
    return { ok: true };
  }

  /** A pessoa mandou parar, ou fechou o aviso da mídia que saiu. */
  async parar(midia: unknown): Promise<void> {
    const e = this.#entradas.get(String(midia));
    if (!e) return;
    if (e.saiu) this.#entradas.delete(e.id);
    else {
      const m = await this.#midia(e.id);
      for (const app of this.#largar(e)) e.linhas.set(app, nova('parou', { marca: m ? await this.#marca(app, m) : '' }));
    }
    this.#avisar();
    await this.#interromper((t) => t.midia === midia);
  }

  /** O castelo fechou, ou o Desktop vai mexer nas janelas: nada fica aberto por trás. */
  async pararTudo(): Promise<void> {
    for (const e of this.#entradas.values()) for (const app of this.#largar(e)) e.linhas.delete(app);
    this.#avisar();
    await this.#interromper(() => true);
  }

  /** O servidor mudou: cada app passou a outra conta, e o que estava em dia era da de antes. */
  esquecer(): void {
    this.#guardado.emDia = {};
    this.#guardar();
    for (const e of this.#entradas.values()) for (const l of e.linhas.values()) l.velha = true;
  }

  // ---------- o que as janelas e as mídias contam ----------

  /** A lista das mídias mudou. */
  mudaramAsMidias(midias: readonly MidiaDaTroca[]): void {
    let mudou = false;
    for (const e of [...this.#entradas.values()]) {
      const m = midias.find((x) => x.id === e.id);
      // ligou de novo depois de sair no meio, ou a pessoa parou de usá-la
      if (m && (e.saiu || (e.escolhida && !m.escolhida))) {
        this.#largar(e);
        this.#entradas.delete(e.id);
        mudou = true;
      }
      if (m || e.saiu) continue;
      const faltavam = this.#largar(e);
      if (faltavam.length > 0) {
        e.saiu = true;
        for (const app of faltavam) e.linhas.set(app, nova('parou'));
      } else this.#entradas.delete(e.id);
      mudou = true;
    }
    if (!mudou) return;
    this.#avisar();
    void this.#interromper((t) => !midias.some((m) => m.id === t.midia) || !this.#entradas.has(t.midia));
  }

  /** A página de um app avisa que ouve os pedidos (ao abrir, e de novo se recarregar). */
  ouvir(app: string): void {
    this.#ouvindo.add(app);
    const a = this.#atual;
    if (a?.app !== app || a.fechando) return;
    this.#vigiar(this.#prazos.silencio);
    this.#o.pedir(app, { n: a.n, midia: a.midia, modo: a.modo });
  }

  /** A página do app vai carregar de novo. */
  recarregou(app: string): void {
    this.#ouvindo.delete(app);
    if (this.#atual?.app === app && !this.#atual.fechando) this.#vigiar(this.#prazos.ouvir);
  }

  /** O que a página de um app contou. */
  async contar(app: string, bruto: unknown): Promise<void> {
    const r = lerRelato(app, bruto);
    if (!r) return;
    const a = this.#atual;
    if (r.n === null) return this.#emOrdem(() => this.#daPagina(app, r));
    if (!a || a.fechando || r.n !== a.n || a.app !== app || a.midia !== r.midia) return;
    if (r.situacao === 'trocando') return this.#vigiar(this.#prazos.silencio);
    await this.#concluir(r.situacao, r);
  }

  /** Um app deste computador gravou um arquivo da sincronia. */
  gravou(app: string, nome: string): void {
    if (this.#guardado.nossos[nome] === app) return;
    delete this.#guardado.nossos[nome];
    this.#guardado.nossos = Object.fromEntries([...Object.entries(this.#guardado.nossos).slice(1 - ARQUIVOS_GUARDADOS), [nome, app]]);
    this.#guardar();
  }

  /** A pessoa abriu a janela do app: ele pode mudar, e o que estava em dia deixa de valer. */
  apareceu(app: string): void {
    this.#largarOEmDia(app);
    for (const e of this.#entradas.values()) {
      const l = e.linhas.get(app);
      if (l) l.velha = true;
    }
    this.#avisar();
  }

  /** A janela do app saiu. */
  fechou(app: string, escondida: boolean): Promise<void> {
    this.#ouvindo.delete(app);
    return this.#emOrdem(() => this.#saiuDaTela(app, escondida));
  }

  #emOrdem(f: () => Promise<void>): Promise<void> {
    return (this.#recados = this.#recados.then(f).catch(() => undefined));
  }

  async #saiuDaTela(app: string, escondida: boolean): Promise<void> {
    const a = this.#atual;
    if (a?.app === app && !a.fechando) {
      // a escondida caiu no meio; a que a pessoa fechou no meio volta à fila, agora sem janela
      if (escondida) return this.#concluir('falhou');
      this.#soltar();
      this.#fila.unshift(a);
      if (app === WRITER) this.#tirarDaFila((t) => t.app === WRITER);
    }
    if (escondida) return;
    for (const e of this.#entradas.values()) {
      const l = e.linhas.get(app);
      if (l && !l.ultimo) l.velha = true;
    }
    await this.#selar(app);
    await this.#reavaliar();
    this.#avisar();
    void this.#andar();
  }

  /** O app foi desinstalado, ou vai ser. */
  async tirou(app: string): Promise<void> {
    this.#largarOEmDia(app);
    this.#tirarDaFila((t) => t.app === app);
    for (const e of this.#entradas.values()) e.linhas.delete(app);
    this.#avisar();
    await this.#interromper((t) => t.app === app);
  }

  // ---------- a fila ----------

  #apps(): string[] {
    const instalados = new Set(this.#o.instalados());
    return APPS_DA_TROCA.filter((a) => instalados.has(a));
  }

  async #midia(id: unknown): Promise<MidiaDaTroca | null> {
    return typeof id === 'string' ? ((await this.#o.midias()).find((m) => m.id === id) ?? null) : null;
  }

  #entrada(m: MidiaDaTroca): Entrada {
    let e = this.#entradas.get(m.id);
    if (!e || e.saiu) this.#entradas.set(m.id, (e = { id: m.id, nome: m.nome, escolhida: m.escolhida, saiu: false, linhas: new Map() }));
    e.nome = m.nome;
    e.escolhida = m.escolhida;
    return e;
  }

  #temTarefa(app: string, midia: string): boolean {
    const a = this.#atual;
    return (!!a && !a.fechando && a.app === app && a.midia === midia) || this.#fila.some((t) => t.app === app && t.midia === midia);
  }

  /** Decide o que fazer com um app nesta mídia: nada, a fila, ou dizer por que não dá. */
  async #avaliar(e: Entrada, m: MidiaDaTroca, app: string, modo: ModoDaTroca): Promise<void> {
    const marca = await this.#marca(app, m);
    if (this.#temTarefa(app, m.id)) {
      if (modo !== 'sozinha') this.#porNaFila(e, app, modo);
      return;
    }
    // o app acabou de gravar, e é isso que acorda o castelo: sem a marca nova, ele pareceria mudado e abriria outra vez
    const a = this.#atual;
    if (modo === 'sozinha' && a?.fechando && !a.selada && a.app === app && a.midia === m.id) return;
    const l = e.linhas.get(app);
    if (modo === 'sozinha') {
      if (this.#o.janela(app) === 'aberta') {
        // a página aberta troca sozinha e conta; o pedido é só para saber a primeira vez. O Writer pode ter acabado de receber a senha
        if (l && !l.velha && !(app === WRITER && SEM_ABRIR.has(l.situacao))) return;
      } else if (this.#guardado.emDia[m.id]?.[app] === marca) {
        if (l?.situacao !== 'pronto') e.linhas.set(app, nova('pronto', { marca, inteira: true }));
        else Object.assign(l, { marca, velha: false, inteira: true });
        return;
      } else if (l && !l.velha && l.marca === marca && l.situacao !== 'trancado') return;
    }
    if (app === WRITER) {
      const w = this.#o.writer.estado();
      if (w !== 'aberto') {
        const antes = l?.situacao === 'trancado' ? l.modo : 'sozinha';
        e.linhas.set(app, nova(w === 'sem-uso' ? 'sem-conta' : w, { marca, modo: modo === 'sozinha' ? antes : modo }));
        return;
      }
    }
    this.#porNaFila(e, app, modo);
  }

  #porNaFila(e: Entrada, app: string, modo: ModoDaTroca, naFrente = false): void {
    const ja = this.#fila.find((t) => t.app === app && t.midia === e.id);
    if (ja) ja.modo = modo;
    else this.#fila[naFrente ? 'unshift' : 'push']({ n: ++this.#n, app, midia: e.id, modo });
    // a que está trocando agora continua dizendo isso; o pedido novo vem depois dela
    if (this.#atual?.app === app && this.#atual.midia === e.id && !this.#atual.fechando) return;
    const l = e.linhas.get(app);
    e.linhas.set(app, nova('espera', { voltas: l?.voltas ?? 0, pessoa: l?.pessoa ?? null, ...(modo === 'sozinha' && l ? { foi: l.foi, veio: l.veio } : {}) }));
  }

  async #andar(): Promise<void> {
    if (this.#atual) return;
    // a escondida que ainda está aberta tem a vez: ela não precisa fechar e abrir de novo
    const i = this.#fila.findIndex((t) => this.#o.janela(t.app) === 'escondida');
    const t = this.#fila.splice(Math.max(i, 0), 1)[0];
    if (!t) return this.#trancarOWriter();
    const l = this.#entradas.get(t.midia)?.linhas.get(t.app);
    if (!l) return this.#andar();
    if (t.app === WRITER && this.#o.writer.estado() !== 'aberto') {
      l.situacao = 'trancado';
      l.modo = t.modo;
      this.#avisar();
      return this.#andar();
    }
    this.#atual = t;
    l.situacao = 'trocando';
    this.#avisar();
    this.#teto = setTimeout(() => void this.#concluir('sem-resposta'), this.#prazos.teto);
    if (this.#o.janela(t.app) !== 'fechada' && this.#ouvindo.has(t.app)) return this.ouvir(t.app);
    this.#vigiar(this.#prazos.ouvir);
    if (this.#o.janela(t.app) !== 'fechada') return;
    if (this.#o.abrirEscondida(t.app)) this.#abriuEscondida(t);
    else await this.#concluir('falhou');
  }

  /** Aberto, o app também recebe o que veio pela internet: o que estava em dia nas outras mídias pode não estar mais. */
  #abriuEscondida(t: Tarefa): void {
    this.#largarOEmDia(t.app);
    for (const e of this.#entradas.values()) if (e.id !== t.midia && !e.saiu && e.escolhida && e.linhas.has(t.app)) this.#porNaFila(e, t.app, 'sozinha');
  }

  #vigiar(ms: number): void {
    if (this.#silencio) clearTimeout(this.#silencio);
    this.#silencio = setTimeout(() => void this.#concluir('sem-resposta'), ms);
  }

  #soltar(): void {
    if (this.#silencio) clearTimeout(this.#silencio);
    if (this.#teto) clearTimeout(this.#teto);
    this.#silencio = this.#teto = null;
    this.#atual = null;
  }

  /** A troca de um app acabou. */
  async #concluir(fim: SituacaoDoApp, r?: RelatoDoApp): Promise<void> {
    const a = this.#atual;
    if (!a || a.fechando) return;
    a.fechando = true;
    const e = this.#entradas.get(a.midia);
    const l = e?.linhas.get(a.app);
    if (e && l) {
      this.#anotar(e, a.app, l, fim, r);
      l.inteira = fim === 'pronto' && a.modo !== 'trazer';
      // o que o "Trazer" pôs aqui ainda não foi levado
      if (a.modo === 'trazer' && e.escolhida && total(l.veio) > 0) l.velha = true;
      if (this.#fila.some((t) => t.app === a.app && t.midia === a.midia)) l.situacao = 'espera';
    }
    this.#avisar();
    await (this.#acabando = this.#acabar(a));
  }

  /** Fecha a escondida, guarda como tudo ficou e passa ao próximo. */
  async #acabar(a: Tarefa & { selada?: boolean }): Promise<void> {
    if (this.#silencio) clearTimeout(this.#silencio);
    if (this.#teto) clearTimeout(this.#teto);
    if (!this.#fila.some((t) => t.app === a.app)) await this.#o.fecharEscondida(a.app);
    await this.#selar(a.app);
    a.selada = true;
    await this.#reavaliar();
    if (this.#atual === a) this.#soltar();
    this.#avisar();
    await this.#andar();
  }

  #anotar(e: Entrada, app: string, l: Linha, fim: SituacaoDoApp, r?: RelatoDoApp): void {
    Object.assign(l, { situacao: fim, velha: false, ultimo: r?.ultimo === true });
    if (!r) return;
    l.pessoa = r.pessoa;
    l.foi = { ...l.foi, ...r.foi };
    l.veio = somar(l.veio, r.veio);
    // o que chegou por esta mídia ainda não está nas outras
    if (total(r.veio) > 0) for (const x of this.#entradas.values()) if (x !== e && x.linhas.has(app)) x.linhas.get(app)!.velha = true;
  }

  /** O app aberto trocou sozinho. */
  async #daPagina(app: string, r: RelatoDoApp): Promise<void> {
    if (this.#o.janela(app) !== 'aberta' && !r.ultimo) return;
    const m = await this.#midia(r.midia);
    if (!m?.escolhida) return;
    const e = this.#entrada(m);
    let l = e.linhas.get(app);
    if (this.#temTarefa(app, m.id)) {
      if (l && r.situacao !== 'trocando') Object.assign(l, { foi: { ...l.foi, ...r.foi }, veio: somar(l.veio, r.veio) });
      return;
    }
    if (!l) e.linhas.set(app, (l = nova('trocando')));
    if (r.situacao === 'trocando') l.situacao = 'trocando';
    else {
      this.#anotar(e, app, l, r.situacao, r);
      l.inteira = r.situacao === 'pronto';
      await this.#reavaliar();
    }
    this.#avisar();
    void this.#andar();
  }

  /** O que mudou desde que cada app terminou: a pessoa abriu e fechou um, ou chegou algo por outra mídia. */
  async #reavaliar(): Promise<void> {
    if (!this.#o.castelo()) return;
    for (const m of await this.#o.midias()) {
      const e = this.#entradas.get(m.id);
      if (!e || e.saiu || !m.escolhida) continue;
      for (const app of this.#apps()) {
        const l = e.linhas.get(app);
        if (!l || l.situacao === 'parou' || l.voltas >= VOLTAS || this.#temTarefa(app, m.id)) continue;
        await this.#avaliar(e, m, app, 'sozinha');
        if (this.#temTarefa(app, m.id)) e.linhas.get(app)!.voltas++;
      }
    }
  }

  /** Tira da fila o que é desta mídia. Devolve os apps que ainda não tinham terminado. */
  #largar(e: Entrada): string[] {
    const faltavam = [...e.linhas].filter(([app, l]) => this.#temTarefa(app, e.id) || l.situacao === 'trocando' || l.situacao === 'espera').map(([app]) => app);
    this.#tirarDaFila((t) => t.midia === e.id);
    return faltavam;
  }

  #tirarDaFila(qual: (t: Tarefa) => boolean): void {
    this.#fila = this.#fila.filter((t) => {
      if (!qual(t)) return true;
      const l = this.#entradas.get(t.midia)?.linhas.get(t.app);
      if (l?.situacao === 'espera' || l?.situacao === 'trocando') l.velha = true;
      return false;
    });
  }

  /** A troca que está em andamento não vale mais. */
  async #interromper(qual: (t: Tarefa) => boolean): Promise<void> {
    const a = this.#atual;
    if (a && !a.fechando && qual(a)) {
      a.fechando = true;
      this.#acabando = this.#acabar(a);
    } else if (!a) await this.#andar();
    await this.#acabando;
  }

  /** Ninguém mais precisa do Writer que a senha abriu. */
  async #trancarOWriter(): Promise<void> {
    if (this.#abrindoWriter || this.#o.janela(WRITER) !== 'fechada' || this.#o.writer.estado() !== 'aberto') return;
    await this.#o.writer.trancar();
  }

  // ---------- o que fica guardado ----------

  /** Como estão, na mídia, os arquivos que este app lê e grava, menos os que outro app deste computador gravou. */
  async #marca(app: string, m: MidiaDaTroca): Promise<string> {
    const comecos = dadosDoApp(app).map((d) => `ekfrase-${d}-`);
    const { nossos } = this.#guardado;
    const linhas = m.arquivos
      .filter((a) => comecos.some((c) => a.nome.startsWith(c)) && (nossos[a.nome] ?? app) === app)
      .map((a) => `${a.nome} ${a.tamanho} ${a.mudou}`)
      .sort();
    if (app === WRITER) linhas.push(await this.#o.writer.marca());
    return createHash('sha256').update(linhas.join('\n')).digest('hex').slice(0, 32);
  }

  /** Um app acabou de trocar ou de fechar: guarda como a mídia ficou para ele. */
  async #selar(app: string): Promise<void> {
    const fechada = this.#o.janela(app) === 'fechada';
    if (!fechada) this.#largarOEmDia(app);
    for (const m of await this.#o.midias()) {
      const l = this.#entradas.get(m.id)?.linhas.get(app);
      if (!l || l.velha || this.#temTarefa(app, m.id)) continue;
      l.marca = await this.#marca(app, m);
      if (!fechada || !m.escolhida || l.situacao !== 'pronto' || !l.inteira) continue;
      const { emDia } = this.#guardado;
      emDia[m.id] = { ...emDia[m.id], [app]: l.marca };
      this.#guardado.emDia = Object.fromEntries(Object.entries(emDia).slice(-MIDIAS_GUARDADAS));
      this.#guardar();
    }
  }

  #largarOEmDia(app: string): void {
    let mudou = false;
    for (const apps of Object.values(this.#guardado.emDia)) {
      mudou ||= app in apps;
      delete apps[app];
    }
    if (mudou) this.#guardar();
  }

  #guardar(): void {
    const texto = JSON.stringify(this.#guardado);
    const { arquivo } = this.#o;
    this.#gravando = this.#gravando
      .then(async () => {
        await mkdir(dirname(arquivo), { recursive: true });
        await writeFile(`${arquivo}.novo`, texto);
        await rename(`${arquivo}.novo`, arquivo);
      })
      .catch(() => undefined);
  }

  /** O que faltava gravar no disco (os testes, e ao sair). */
  guardado(): Promise<unknown> {
    return this.#gravando;
  }

  #avisar(): void {
    this.#o.aoMudar(this.estado());
  }
}
