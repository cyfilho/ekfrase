// SPDX-License-Identifier: MPL-2.0

/**
 * O CAMINHO `ponte` (§7.2, §7.4, §7.5): a nuvem da Hostinger por consultas curtas às rotas `docs/*`. A ponte é uma
 * caixa postal cega: guarda os envelopes cifrados e os repassa. Só a aba líder liga este caminho (o `Sincronizador`
 * cuida disso): as outras abas recebem pelo canal do aparelho.
 *
 * - Ao abrir um espaço (e sempre que a ligação volta), a troca "o que eu tenho": `docs/fronteira` diz o que o servidor
 *   tem; o aparelho manda o que falta lá e, se o servidor tem o que falta aqui, lê tudo de novo desde o começo.
 * - Depois, `docs/mudancas` a cada 2 s quando há mais alguém no espaço (a presença) e a cada 20 s sozinho.
 * - A mudança maior que o pedaço do servidor (1 MiB) não vai como atualização: vai uma BASE nova, em pedaços, que a
 *   cobre. O aparelho que não tem um pedaço da cadeia coberto por uma base do servidor baixa a base.
 */
import { idDoEnvelope, lerEnvelope } from '@ekfrase/sincronia';
import { doBase64url, paraBase64url } from '@ekfrase/identidade';
import { faltaAqui, intervalosDoServidor, RESUMO_VAZIO, resumoDeIntervalos, temNoResumo, type Intervalo, type Resumo, type ResumoDoDoc } from './troca.ts';
import { Avisos, desligado, ligado, SEM_LIMITE, type Capacidade, type Chegada, type Fonte, type Limite, type PorqueDoTransporte, type Transporte } from './transporte.ts';

/** A resposta da ponte: `{ok: true, …}` ou `{ok: false, erro}`. */
export type RespostaDaPonte = { ok: true; [k: string]: unknown } | { ok: false; erro: string; [k: string]: unknown };
/** Pede à ponte (o `pedir` do `packages/interface`, com a sessão e o CSRF). Falha de rede: `{ok: false, erro: 'rede'}` ou exceção. */
export type PedirAPonte = (metodo: 'GET' | 'POST', rota: string, corpo?: unknown) => Promise<RespostaDaPonte>;

/** Onde o caminho guarda o cursor de cada espaço (o `localStorage` no navegador; a memória nos testes). */
export interface Lembranca {
  ler(chave: string): string | null;
  gravar(chave: string, valor: string): void;
}

export function lembrancaNaMemoria(): Lembranca {
  const m = new Map<string, string>();
  return { ler: (c) => m.get(c) ?? null, gravar: (c, v) => void m.set(c, v) };
}

export interface ProgressoDaPonte {
  readonly enviando: number;
  readonly recebendo: number;
  readonly ultimaVez: number | null;
}

export interface OpcoesDaPonte {
  readonly pedir: PedirAPonte;
  /** O endereço DESTE aparelho (a própria presença não conta como "mais alguém"). */
  readonly eu: string;
  /** Há uma conta? (Sem conta, o caminho nem tenta.) */
  readonly temConta: () => boolean;
  /** Há internet? (`navigator.onLine`; sem, nem tenta.) */
  readonly online?: () => boolean;
  readonly lembranca?: Lembranca;
  /** De quanto em quanto tempo olha as mudanças (ms). */
  readonly acompanhado?: number;
  readonly sozinho?: number;
  /** Quanto espera depois de um erro antes de tentar de novo (ms). */
  readonly depoisDoErro?: number;
  /**
   * O aparelho é da própria pessoa? (R2e A4: quem recebe prefere a base de um aparelho seu: ela desce e entra antes das
   * dos outros.) Sem isto, só este aparelho conta como da pessoa.
   */
  readonly daPessoa?: (aparelho: string) => boolean;
  /** Avisa quando envelopes estão subindo/descendo ou quando uma volta termina (FB-0054). */
  readonly aoProgredir?: (p: ProgressoDaPonte) => void;
}

const ERROS_QUE_DESLIGAM: Readonly<Record<string, Exclude<PorqueDoTransporte, 'ligado'>>> = {
  rede: 'sem-internet',
  login: 'sem-conta',
  rota: 'servidor-antigo',
  sem_sodium: 'sem-sodium',
  antiga: 'sem-conta',
};

class ErroDaPonte extends Error {
  readonly codigo: string;
  constructor(codigo: string) {
    super(`ponte: ${codigo}`);
    this.codigo = codigo;
  }
}

interface FronteiraDoServidor {
  readonly docs: Array<{
    readonly doc: string;
    readonly aparelhos: Array<{ readonly aparelho: string; readonly ate: number; readonly n: number; readonly seqs?: number[] }>;
    /** As bases que valem no servidor: uma por aparelho (a de agora de cada um). */
    readonly bases: ReadonlyArray<{ readonly id: string; readonly aparelho: string; readonly seq: number; readonly tamanho: number; readonly partes: number }>;
  }>;
  readonly pedaco: number;
  readonly envelopes_por_pedido: number;
  readonly bytes_por_pedido: number;
}

/**
 * O que o servidor tem, no formato da troca (§2), sempre por intervalos (R2e A3): um `ate` de 2³² − 1 custa o mesmo que
 * um de 5. A entrada que não fecha ou passa do teto (`NUMEROS_POR_APARELHO`) fica de fora: o servidor "não tem" nada
 * daquele aparelho, e este manda tudo dele de novo (o repetido não faz mal).
 */
export function resumoDoServidor(f: FronteiraDoServidor): Resumo {
  const docs: Record<string, ResumoDoDoc> = {};
  for (const d of Array.isArray(f.docs) ? f.docs : []) {
    if (!ehObjeto(d) || typeof d.doc !== 'string' || !DOC.test(d.doc) || !Array.isArray(d.aparelhos) || d.aparelhos.length > 10_000) continue;
    const tem = new Map<string, readonly Intervalo[]>();
    const ultimos = new Map<string, number>();
    for (const a of d.aparelhos) {
      if (!ehObjeto(a) || typeof a.aparelho !== 'string' || !ENDERECO.test(a.aparelho) || tem.has(a.aparelho)) continue;
      const i = intervalosDoServidor(a);
      if (!i) continue;
      tem.set(a.aparelho, i);
      ultimos.set(a.aparelho, a.ate);
    }
    docs[d.doc] = resumoDeIntervalos(tem, ultimos);
  }
  return { v: 1, docs };
}

/**
 * O que a nuvem tem de um espaço (`docs/fronteira`, em páginas), para o app saber se já baixou tudo (RA-5/S1) ou se a
 * nuvem já tem um documento (RA-5/S2). O espaço que ainda não existe lá = vazio; sem resposta = `null`.
 */
export async function nuvemDoEspaco(pedir: PedirAPonte, espaco: string): Promise<Resumo | null> {
  const q = encodeURIComponent(espaco);
  const docs: Array<FronteiraDoServidor['docs'][number]> = [];
  let depois = '';
  for (let pagina = 0; pagina < 1000; pagina++) {
    const r = await pedir('GET', `docs/fronteira?espaco=${q}${depois ? `&depois=${encodeURIComponent(depois)}` : ''}`).catch(() => null);
    if (!r) return null;
    if (!r.ok) return r.erro === 'espaco' ? RESUMO_VAZIO : null;
    if (Array.isArray(r['docs'])) docs.push(...(r['docs'] as Array<FronteiraDoServidor['docs'][number]>));
    const proximo = typeof r['depois'] === 'string' ? r['depois'] : '';
    if (r['mais'] !== true || !proximo || proximo <= depois) break;
    depois = proximo;
  }
  return resumoDoServidor({ docs, pedaco: 0, envelopes_por_pedido: 0, bytes_por_pedido: 0 });
}

const ENDERECO = /^[0-9a-f]{32}$/;
const DOC = /^[A-Za-z0-9._-]{1,128}$/;
const ID = /^[A-Za-z0-9_-]{43}$/;
const ehObjeto = <T>(x: T): x is T & object => typeof x === 'object' && x !== null && !Array.isArray(x);
/** Uma base vem em no máximo tantas partes (§5.6); a inteira não passa do maior envelope. */
const PARTES_MAXIMAS = 64;

interface EspacoAberto {
  readonly fonte: Fonte;
  /** O sal do nome (§5.1): vai em `docs/enviar` e `docs/base`, para o espaço nascer no servidor. */
  readonly sal?: string;
  precisaTroca: boolean;
  /** Os ids que o servidor já disse ter (para não mandar de novo). */
  readonly mandados: Set<string>;
  /** Os documentos em que já se pediu uma base por causa de uma mudança grande. */
  readonly basesPedidas: Set<string>;
  acompanhado: boolean;
  /** A presença que espera para ir (a última de cada documento). */
  readonly presencas: Map<string, Uint8Array>;
  ultimaPresenca: number;
}

export class TransportePonte implements Transporte {
  readonly id = 'ponte';
  /** O maior pedaço (e a maior atualização) que o servidor recebe; ele diz na `docs/fronteira`. */
  #pedaco = 1024 * 1024;
  #porPedido = 200;
  #bytesPorPedido = 4 * 1024 * 1024;
  readonly #o: OpcoesDaPonte;
  readonly #lembranca: Lembranca;
  readonly #avisos: Avisos;
  readonly #espacos = new Map<string, EspacoAberto>();
  #fechado = false;
  #relogio: ReturnType<typeof setTimeout> | null = null;
  #rodando: Promise<void> | null = null;
  #acordar: (() => void) | null = null;
  readonly #aoTerminarVolta: Array<() => void> = [];
  readonly #subindo = new Set<string>();
  /** As bases já baixadas, por espaço (aceitas ou recusadas: não descem de novo; R2e B1). */
  readonly #basesVistas = new Map<string, Set<string>>();
  #enviando = 0;
  #recebendo = 0;
  #ultimaVez: number | null = null;

  constructor(o: OpcoesDaPonte) {
    this.#o = o;
    this.#lembranca = o.lembranca ?? lembrancaNaMemoria();
    this.#avisos = new Avisos(this.#antes() ?? ligado);
  }

  progresso(): ProgressoDaPonte {
    return { enviando: this.#enviando, recebendo: this.#recebendo, ultimaVez: this.#ultimaVez };
  }

  #avisarProgresso(): void {
    this.#o.aoProgredir?.(this.progresso());
  }

  /** Leva tudo: a atualização maior que o pedaço do servidor vira uma base nova, que vai em pedaços. */
  readonly limite: Limite = SEM_LIMITE;

  capacidade(): Capacidade {
    const antes = this.#antes();
    return antes ?? this.#avisos.capacidade;
  }

  aoMudar(f: (c: Capacidade) => void): () => void {
    return this.#avisos.aoMudar(f);
  }

  aoReceber(f: (c: Chegada) => void): () => void {
    return this.#avisos.aoReceber(f);
  }

  abrir(espaco: string, fonte: Fonte, sal?: string): Promise<void> {
    // ao reabrir o espaço com chave/escopo novo (X9), bases antes recusadas por `sem-chave` podem voltar a descer
    this.#basesVistas.delete(espaco);
    this.#espacos.set(espaco, { fonte, ...(sal ? { sal } : {}), precisaTroca: true, mandados: new Set(), basesPedidas: new Set(), acompanhado: false, presencas: new Map(), ultimaPresenca: 0 });
    return this.#rodarAgora();
  }

  async enviar(espaco: string, envelopes: readonly Uint8Array[]): Promise<void> {
    const e = this.#espacos.get(espaco);
    if (!e || this.#antes()) return;
    try {
      await this.#mandar(espaco, e, envelopes);
    } catch (x) {
      this.#falhou(e, x);
    }
  }

  presenca(espaco: string, envelope: Uint8Array): void {
    const e = this.#espacos.get(espaco);
    const env = lerEnvelope(envelope);
    if (!e || !env || env.tipo !== 'presenca') return;
    e.presencas.set(env.doc, envelope);
    // no máximo uma ida a cada 5 s por espaço; o resto espera a próxima volta
    if (Date.now() - e.ultimaPresenca >= 5000) void this.#mandarPresencas(espaco, e);
  }

  /** Olha agora (o app voltou a ficar à vista, a internet voltou). */
  acordar(): void {
    this.#acordar?.();
  }

  async fechar(): Promise<void> {
    this.#fechado = true;
    if (this.#relogio) clearTimeout(this.#relogio);
    this.#acordar?.();
    await this.#rodando?.catch(() => undefined);
    this.#avisos.mudar(desligado('fechado'));
    this.#avisos.limpar();
  }

  // ---------- por dentro ----------

  /** O que impede de tentar, antes de qualquer pedido. */
  #antes(): Capacidade | null {
    if (this.#fechado) return desligado('fechado');
    if (this.#o.online && !this.#o.online()) return desligado('sem-internet');
    if (!this.#o.temConta()) return desligado('sem-conta');
    return null;
  }

  async #pedir(metodo: 'GET' | 'POST', rota: string, corpo?: unknown): Promise<Record<string, unknown>> {
    let r: RespostaDaPonte;
    try {
      r = await this.#o.pedir(metodo, rota, corpo);
    } catch {
      throw new ErroDaPonte('rede');
    }
    if (!r.ok) throw new ErroDaPonte(String(r.erro));
    return r;
  }

  #falhou(e: EspacoAberto | null, x: unknown): void {
    const codigo = x instanceof ErroDaPonte ? x.codigo : 'erro';
    this.#avisos.mudar(desligado(ERROS_QUE_DESLIGAM[codigo] ?? 'erro'));
    if (e) e.precisaTroca = true;
    else for (const esp of this.#espacos.values()) esp.precisaTroca = true;
  }

  /** Resolve quando a próxima volta inteira terminar (a troca e a leitura feitas). */
  #proximaVolta(): Promise<void> {
    return new Promise((r) => this.#aoTerminarVolta.push(r));
  }

  #rodarAgora(): Promise<void> {
    const pronto = this.#proximaVolta();
    if (this.#rodando) this.#acordar?.();
    else this.#rodando = this.#volta().finally(() => (this.#rodando = null));
    return pronto;
  }

  async #volta(): Promise<void> {
    while (!this.#fechado) {
      let espera = this.#o.sozinho ?? 20_000;
      const antes = this.#antes();
      if (antes) {
        this.#avisos.mudar(antes);
        for (const e of this.#espacos.values()) e.precisaTroca = true;
      } else {
        let falhou = false;
        for (const [espaco, e] of this.#espacos) {
          try {
            if (e.precisaTroca) await this.#trocar(espaco, e);
            await this.#ler(espaco, e);
            await this.#mandarPresencas(espaco, e);
            if (e.acompanhado) espera = Math.min(espera, this.#o.acompanhado ?? 2000);
          } catch (x) {
            falhou = true;
            this.#falhou(e, x);
          }
        }
        if (!falhou) {
          this.#avisos.mudar(ligado);
          this.#ultimaVez = Date.now();
          this.#avisarProgresso();
        } else espera = this.#o.depoisDoErro ?? 10_000;
      }
      for (const f of this.#aoTerminarVolta.splice(0)) f();
      if (this.#fechado) break;
      await new Promise<void>((resolve) => {
        this.#acordar = () => {
          this.#acordar = null;
          if (this.#relogio) clearTimeout(this.#relogio);
          this.#relogio = null;
          resolve();
        };
        this.#relogio = setTimeout(() => this.#acordar?.(), espera);
      });
    }
    for (const f of this.#aoTerminarVolta.splice(0)) f();
  }

  /** A troca "o que eu tenho" com o servidor. */
  async #trocar(espaco: string, e: EspacoAberto): Promise<void> {
    let servidor: Resumo = RESUMO_VAZIO;
    let f: FronteiraDoServidor | null = null;
    try {
      f = await this.#fronteira(espaco);
      servidor = resumoDoServidor(f);
      this.#pedaco = f.pedaco;
      this.#porPedido = f.envelopes_por_pedido;
      this.#bytesPorPedido = f.bytes_por_pedido;
    } catch (x) {
      // o espaço ainda não existe no servidor: nasce no primeiro envio
      if (!(x instanceof ErroDaPonte && x.codigo === 'espaco')) throw x;
    }
    const meu = await e.fonte.resumo(espaco);
    // o servidor tem o que falta aqui (de um documento que este aparelho conhece): lê tudo de novo desde o começo
    if (Object.entries(servidor.docs).some(([doc, r]) => meu.docs[doc] && faltaAqui(meu.docs[doc], r))) this.#lembranca.gravar(this.#chaveDoCursor(espaco), '0');
    // as bases do servidor que cobrem o que falta aqui
    for (const d of f?.docs ?? []) {
      if (!meu.docs[d.doc]) continue;
      for (const b of this.#primeiroAsDaPessoa(Array.isArray(d.bases) ? d.bases : [])) {
        if (!ehObjeto(b) || typeof b.aparelho !== 'string' || typeof b.seq !== 'number') continue;
        if (!temNoResumo(meu.docs[d.doc], b.aparelho, b.seq)) await this.#baixarBase(espaco, d.doc, b.id, b.partes);
      }
    }
    // tudo o que falta lá (sem limite de tamanho: o que passa do pedaço vira base em #mandar)
    const falta = await e.fonte.faltaNoOutro(espaco, servidor, { maxEnvelope: Number.MAX_SAFE_INTEGER, presenca: false, bases: false });
    await this.#mandar(espaco, e, falta);
    e.precisaTroca = false;
  }

  /** A `docs/fronteira` inteira: ela vem em páginas por documento (`depois=`, `mais`; §5.5), e o app pede a seguinte. */
  async #fronteira(espaco: string): Promise<FronteiraDoServidor> {
    const q = encodeURIComponent(espaco);
    const docs: FronteiraDoServidor['docs'][number][] = [];
    let depois = '';
    for (let pagina = 0; ; pagina++) {
      const f = (await this.#pedir('GET', `docs/fronteira?espaco=${q}${depois ? `&depois=${encodeURIComponent(depois)}` : ''}`)) as unknown as FronteiraDoServidor & { mais?: unknown; depois?: unknown };
      docs.push(...(Array.isArray(f.docs) ? f.docs : []));
      // o servidor que não anda (ou não pagina) não prende a troca
      const proximo = typeof f.depois === 'string' ? f.depois : '';
      if (f.mais !== true || !proximo || proximo <= depois || pagina >= 1000) return { ...f, docs };
      depois = proximo;
    }
  }

  /**
   * Baixa uma base que cobre o que falta aqui (R2e B1): no máximo 64 partes, o envelope inteiro até o maior envelope, e o
   * SHA-256 conferido com o `id` antes de entregar. Cada base é baixada uma vez por espaço: se o `Documento` a recusa (o
   * aparelho que a fez foi revogado, falta a chave), ela não vem de novo a cada troca. Só a falha de rede tenta de novo.
   */
  async #baixarBase(espaco: string, doc: string, id: unknown, partes: unknown): Promise<void> {
    if (typeof id !== 'string' || !ID.test(id) || typeof partes !== 'number' || !Number.isSafeInteger(partes) || partes < 1 || partes > PARTES_MAXIMAS) return;
    let vistas = this.#basesVistas.get(espaco);
    if (!vistas) this.#basesVistas.set(espaco, (vistas = new Set()));
    if (vistas.has(id)) return;
    const pedacos: Uint8Array[] = [];
    let total = 0;
    this.#recebendo++;
    this.#avisarProgresso();
    try {
      for (let p = 0; p < partes; p++) {
        // a falha de rede sobe (e a base é tentada de novo); o resto conta como vista
        const r = await this.#pedir('GET', `docs/base?espaco=${encodeURIComponent(espaco)}&doc=${encodeURIComponent(doc)}&id=${encodeURIComponent(id)}&parte=${p}`);
        const b = typeof r['b'] === 'string' ? doBase64url(r['b']) : null;
        total += b?.length ?? 0;
        if (!b || total > SEM_LIMITE.maxEnvelope) {
          vistas.add(id);
          return;
        }
        pedacos.push(b);
      }
      vistas.add(id);
      const inteiro = new Uint8Array(total);
      let o = 0;
      for (const b of pedacos) {
        inteiro.set(b, o);
        o += b.length;
      }
      if (idDoEnvelope(inteiro) !== id) return;
      this.#avisos.chegou({ de: this.id, espaco, envelopes: [inteiro] });
    } finally {
      this.#recebendo = Math.max(0, this.#recebendo - 1);
      this.#avisarProgresso();
    }
  }

  /** As bases dos aparelhos da própria pessoa primeiro (R2e A4), na ordem em que vieram. */
  #primeiroAsDaPessoa<B>(bases: readonly B[]): B[] {
    const daPessoa = (b: B) => {
      const a = ehObjeto(b) ? (b as { aparelho?: unknown }).aparelho : undefined;
      return typeof a === 'string' && (a === this.#o.eu || this.#o.daPessoa?.(a) === true);
    };
    return [...bases.filter(daPessoa), ...bases.filter((b) => !daPessoa(b))];
  }

  #chaveDoCursor(espaco: string): string {
    return `ekfrase.docs.cursor:${this.#o.eu}:${espaco}`;
  }

  async #ler(espaco: string, e: EspacoAberto): Promise<void> {
    const q = encodeURIComponent(espaco);
    this.#recebendo++;
    this.#avisarProgresso();
    try {
      for (let volta = 0; volta < 100; volta++) {
        const desde = Number(this.#lembranca.ler(this.#chaveDoCursor(espaco)) ?? '0') || 0;
        let r: Record<string, unknown>;
        try {
          r = await this.#pedir('GET', `docs/mudancas?espaco=${q}&desde=${desde}`);
        } catch (x) {
          if (x instanceof ErroDaPonte && x.codigo === 'espaco') return;
          throw x;
        }
        const lista = Array.isArray(r['envelopes']) ? (r['envelopes'] as Array<{ b?: unknown }>) : [];
        const envelopes = lista.map((x) => (typeof x.b === 'string' ? doBase64url(x.b) : null)).filter((b): b is Uint8Array => b !== null);
        for (const b of envelopes) {
          const env = lerEnvelope(b);
          if (env) e.mandados.add(env.id);
        }
        this.#avisos.chegou({ de: this.id, espaco, envelopes });
        // uma base nova que cobre o que falta aqui (a mudança grande de outro aparelho)
        const bases = Array.isArray(r['bases']) ? (r['bases'] as Array<{ doc?: unknown; id?: unknown; aparelho?: unknown; seq?: unknown; partes?: unknown }>) : [];
        if (bases.length > 0) {
          const meu = await e.fonte.resumo(espaco);
          for (const x of this.#primeiroAsDaPessoa(bases)) {
            if (typeof x.doc !== 'string' || typeof x.id !== 'string' || typeof x.aparelho !== 'string' || typeof x.seq !== 'number' || typeof x.partes !== 'number' || x.aparelho === this.#o.eu) continue;
            if (!temNoResumo(meu.docs[x.doc], x.aparelho, x.seq)) await this.#baixarBase(espaco, x.doc, x.id, x.partes);
          }
        }
        if (typeof r['cursor'] === 'number') this.#lembranca.gravar(this.#chaveDoCursor(espaco), String(r['cursor']));
        if (r['mais'] !== true) break;
      }
    } finally {
      this.#recebendo = Math.max(0, this.#recebendo - 1);
      this.#avisarProgresso();
    }
    // a presença dos outros
    try {
      const p = await this.#pedir('GET', `docs/presenca?espaco=${q}`);
      const lista = Array.isArray(p['presenca']) ? (p['presenca'] as Array<{ aparelho?: unknown; b?: unknown }>) : [];
      const outros = lista.filter((x) => x.aparelho !== this.#o.eu);
      e.acompanhado = outros.length > 0;
      const envs = outros.map((x) => (typeof x.b === 'string' ? doBase64url(x.b) : null)).filter((b): b is Uint8Array => b !== null);
      this.#avisos.chegou({ de: this.id, espaco, envelopes: envs });
    } catch (x) {
      if (!(x instanceof ErroDaPonte && x.codigo === 'espaco')) throw x;
    }
  }

  async #mandar(espaco: string, e: EspacoAberto, envelopes: readonly Uint8Array[]): Promise<void> {
    const pequenos: Uint8Array[] = [];
    for (const b of envelopes) {
      const env = lerEnvelope(b);
      if (!env || e.mandados.has(env.id)) continue;
      if (env.tipo === 'presenca') {
        e.presencas.set(env.doc, b);
        continue;
      }
      if (env.tipo === 'base') {
        await this.#mandarBase(espaco, e, b, env.id);
        continue;
      }
      if (b.length > this.#pedaco) {
        // a mudança grande vai dentro de uma base nova, uma vez por documento a cada volta
        if (!e.basesPedidas.has(env.doc)) {
          e.basesPedidas.add(env.doc);
          const base = await e.fonte.fazerBase(espaco, env.doc);
          const lida = base ? lerEnvelope(base) : null;
          if (base && lida) await this.#mandarBase(espaco, e, base, lida.id);
        }
        continue;
      }
      pequenos.push(b);
    }
    let lote: Uint8Array[] = [];
    let soma = 0;
    const ir = async () => {
      if (lote.length === 0) return;
      const quantos = lote.length;
      this.#enviando += quantos;
      this.#avisarProgresso();
      try {
        const r = await this.#pedir('POST', 'docs/enviar', { espaco, ...(e.sal ? { sal: e.sal } : {}), envelopes: lote.map((b) => paraBase64url(b)) });
        const resultados = Array.isArray(r['resultados']) ? (r['resultados'] as Array<{ r?: unknown; id?: unknown; motivo?: unknown }>) : [];
        resultados.forEach((x, i) => {
          if ((x.r === 'aceito' || x.r === 'repetido') && typeof x.id === 'string') e.mandados.add(x.id);
          // o documento que a dona apagou (X7-1b): a nuvem nunca vai aceitar; não sobe de novo a cada volta
          else if (x.r === 'recusado' && x.motivo === 'apagado') {
            const b = lote[i];
            if (b) e.mandados.add(idDoEnvelope(b));
          }
        });
      } finally {
        this.#enviando = Math.max(0, this.#enviando - quantos);
        this.#avisarProgresso();
      }
      lote = [];
      soma = 0;
    };
    for (const b of pequenos) {
      if (lote.length >= this.#porPedido || soma + b.length > this.#bytesPorPedido) await ir();
      lote.push(b);
      soma += b.length;
    }
    await ir();
    e.basesPedidas.clear();
  }

  async #mandarBase(espaco: string, e: EspacoAberto, b: Uint8Array, id: string): Promise<void> {
    // a base feita aqui sai também pelo `aoSair` do documento: uma subida só
    if (e.mandados.has(id) || this.#subindo.has(id)) return;
    this.#subindo.add(id);
    try {
      await this.#subirBase(espaco, e, b, id);
    } finally {
      this.#subindo.delete(id);
    }
  }

  async #subirBase(espaco: string, e: EspacoAberto, b: Uint8Array, id: string): Promise<void> {
    const tamanho = this.#pedaco;
    const partes = Math.max(1, Math.ceil(b.length / tamanho));
    this.#enviando++;
    this.#avisarProgresso();
    try {
      for (let p = 0; p < partes; p++) {
        const r = await this.#pedir('POST', 'docs/base', { espaco, ...(e.sal ? { sal: e.sal } : {}), id, parte: p, partes, b: paraBase64url(b.subarray(p * tamanho, (p + 1) * tamanho)) });
        if (r['completa'] === true && (r['r'] === 'aceito' || r['r'] === 'repetido' || r['motivo'] === 'apagado')) e.mandados.add(id);
      }
    } finally {
      this.#enviando = Math.max(0, this.#enviando - 1);
      this.#avisarProgresso();
    }
  }

  async #mandarPresencas(espaco: string, e: EspacoAberto): Promise<void> {
    if (e.presencas.size === 0) return;
    const lista = [...e.presencas.values()];
    e.presencas.clear();
    e.ultimaPresenca = Date.now();
    for (const b of lista) {
      try {
        await this.#pedir('POST', 'docs/presenca', { espaco, envelope: paraBase64url(b) });
      } catch (x) {
        // a presença é descartável; só a falta de rede ou de conta desliga
        if (x instanceof ErroDaPonte && ERROS_QUE_DESLIGAM[x.codigo]) throw x;
      }
    }
  }
}
