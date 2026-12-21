// SPDX-License-Identifier: MPL-2.0

/**
 * AS ATUALIZAÇÕES DOS APPS do Motor desktop (X12-4; docs/ARQUITETURA.md §11.4 e §11.8; docs/ATUALIZACOES.md), sem
 * Electron, para os testes rodarem no Vitest.
 *
 * - De onde: o Release `motor-v*` mais novo do público (`cyfilho/ekfrase`), com o `catalogo-apps.json`, o `.minisig` e os
 *   `<id>-<versão>.ekfr`. O catálogo e os pacotes baixam para `<raiz>/baixados/` (com retomada: a internet pode cair) e
 *   passam pela mesma conferência da pasta de pacotes (o `Gerenciador`: o lacre da Ekfrase, o tamanho, o SHA-256, o
 *   pacote, o manifesto). Nunca para trás, nunca uma versão que já falhou ao abrir.
 * - Os modos (§11.4): "Automáticas" (procura ao ligar e a cada 6 horas e instala), "Perguntar antes" (procura sozinho,
 *   instala quando a pessoa manda) e "Só quando eu mandar" (não fala com servidor nenhum até a pessoa procurar).
 * - A versão nova vai ao lado da de agora (o gerenciador guarda a anterior) e vale quando o app abrir de novo; se ela não
 *   disser que abriu, o Motor volta à anterior (a `VigiaDaAbertura` e o `voltar` do gerenciador), e as voltas ficam aqui
 *   para o castelo contar.
 * - As chaves (X12-5; docs/ATUALIZACOES.md §7): antes de conferir o catálogo baixado, os avisos de chave nova do mesmo
 *   Release passam pela `guarda` (a `GuardaDeChaves`, a mesma do Writer). Um aviso que não fecha a cadeia não entra e
 *   não derruba a busca; o catálogo só confere com uma chave em que o Motor já confia.
 */
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { arquivoDe, baixarArquivo, ErroBaixar, lancamentos, proximaBusca, INTERVALO_MS, type Buscar, type Lancamento } from '@ekfrase/atualizacoes';
import { compararVersoes, escolherVersao, type CatalogoDosApps } from '@ekfrase/motor';
import { CATALOGO, LACRE, type Gerenciador, type ResultadoDaInstalacao } from './gerenciador.ts';

export type ModoDoMotor = 'automaticas' | 'perguntar' | 'manual';
export const MODOS: readonly ModoDoMotor[] = ['automaticas', 'perguntar', 'manual'];
export const ehModoDoMotor = (m: unknown): m is ModoDoMotor => (MODOS as readonly unknown[]).includes(m);

/** O prefixo das tags dos Releases do Motor no público. */
export const PREFIXO = 'motor-v';

export interface AtualizacaoDisponivel {
  readonly id: string;
  /** a versão instalada */
  readonly de: string;
  /** a versão do catálogo */
  readonly para: string;
}

/** Um app que o Release oferece e que não está instalado (D2b): a tela dos apps mostra com "Instalar". */
export interface AppNoRelease {
  readonly id: string;
  readonly versao: string;
  /** o tamanho do pacote, em bytes (o do catálogo) */
  readonly tamanho: number;
}

/** Uma volta atrás: a versão nova não abriu e o app voltou à anterior. */
export interface VoltaAtras {
  readonly id: string;
  readonly falhou: string;
  readonly versao: string;
}

export interface EstadoDasAtualizacoes {
  readonly modo: ModoDoMotor;
  readonly procurando: boolean;
  /** quando procurou pela última vez (ms desde 1970), ou `null` */
  readonly ultimaBusca: number | null;
  readonly disponiveis: readonly AtualizacaoDisponivel[];
  /** os apps que o Release oferece e não estão instalados (D2b), da última busca que deu certo */
  readonly novos: readonly AppNoRelease[];
  /** o que deu errado na última busca: sem rede (ou o GitHub não respondeu) ou o catálogo baixado não conferiu */
  readonly erro: 'sem-rede' | 'catalogo' | null;
  readonly voltas: readonly VoltaAtras[];
}

/**
 * De onde instalar um app novo (D2b): a pasta de pacotes (sem baixar nada) quando ela tem a versão do Release ou uma mais
 * nova; senão, o Release. `release`: a versão que o Release oferece, ou `null` (sem internet, sem busca, ou não está lá).
 */
export function origemDaInstalacao(pasta: string | null, release: string | null): 'pasta' | 'release' | null {
  if (pasta === null) return release === null ? null : 'release';
  if (release === null) return 'pasta';
  return compararVersoes(pasta, release) >= 0 ? 'pasta' : 'release';
}

export type ResultadoDaAtualizacao = ResultadoDaInstalacao | { readonly ok: false; readonly motivo: 'sem-rede' | 'sem-catalogo' };

interface Ajustes {
  v: 1;
  modo: ModoDoMotor;
  ultimaBusca: number | null;
  falhas: number;
}

export interface OpcoesDasAtualizacoes {
  /** a pasta do Motor (a mesma do gerenciador) */
  raiz: string;
  gerenciador: Gerenciador;
  buscar: Buscar;
  /** a API do GitHub (os testes põem um servidor local) */
  api?: string;
  repositorio?: string;
  agora?: () => number;
  /** A confiança nas chaves (a `GuardaDeChaves`): aprende os avisos de chave nova de cada Release antes do catálogo. */
  guarda?: { doLancamento(l: { arquivos: readonly { nome: string; url: string }[] }, buscar: Buscar): Promise<number> };
}

export class AtualizacoesDoMotor {
  readonly #o: OpcoesDasAtualizacoes;
  #ajustes: Ajustes = { v: 1, modo: 'automaticas', ultimaBusca: null, falhas: 0 };
  #procurando: Promise<EstadoDasAtualizacoes> | null = null;
  #disponiveis: AtualizacaoDisponivel[] = [];
  #novos: AppNoRelease[] = [];
  #erro: EstadoDasAtualizacoes['erro'] = null;
  #voltas: VoltaAtras[] = [];
  /** o Release e o catálogo da última busca que deu certo (de onde se baixam os pacotes) */
  #ultimo: { lancamento: Lancamento; catalogo: CatalogoDosApps } | null = null;
  readonly #ouvintes = new Set<() => void>();
  #fila: Promise<void> = Promise.resolve();
  #gravando: Promise<void> = Promise.resolve();

  constructor(o: OpcoesDasAtualizacoes) {
    this.#o = o;
  }

  get #arquivo(): string {
    return join(this.#o.raiz, 'atualizacoes.json');
  }

  get #baixados(): string {
    return join(this.#o.raiz, 'baixados');
  }

  #agora(): number {
    return (this.#o.agora ?? Date.now)();
  }

  #mudou(): void {
    for (const f of this.#ouvintes) f();
  }

  /** Avisa a cada mudança do estado (o castelo pede de novo). */
  aoMudar(f: () => void): () => void {
    this.#ouvintes.add(f);
    return () => void this.#ouvintes.delete(f);
  }

  /** Lê os ajustes guardados (o modo, a última busca). */
  async abrir(): Promise<void> {
    try {
      const x = JSON.parse(await readFile(this.#arquivo, 'utf8')) as Partial<Ajustes>;
      this.#ajustes = {
        v: 1,
        modo: ehModoDoMotor(x.modo) ? x.modo : 'automaticas',
        ultimaBusca: typeof x.ultimaBusca === 'number' && Number.isFinite(x.ultimaBusca) ? x.ultimaBusca : null,
        falhas: typeof x.falhas === 'number' && x.falhas >= 0 ? Math.min(x.falhas, 100) : 0,
      };
    } catch {
      // primeiro uso: automáticas
    }
  }

  /** Uma gravação por vez (a do fim da busca não é esperada e podia cruzar com a de trocar o modo no mesmo `.tmp`). */
  #gravar(): Promise<void> {
    const vez = this.#gravando.then(() => this.#gravarJa());
    this.#gravando = vez.catch(() => undefined);
    return vez;
  }

  async #gravarJa(): Promise<void> {
    await mkdir(this.#o.raiz, { recursive: true });
    const tmp = `${this.#arquivo}.tmp`;
    await writeFile(tmp, `${JSON.stringify(this.#ajustes, null, 2)}\n`);
    await rename(tmp, this.#arquivo);
  }

  estado(): EstadoDasAtualizacoes {
    return {
      modo: this.#ajustes.modo,
      procurando: this.#procurando !== null,
      ultimaBusca: this.#ajustes.ultimaBusca,
      disponiveis: [...this.#disponiveis],
      novos: [...this.#novos],
      erro: this.#erro,
      voltas: [...this.#voltas],
    };
  }

  async usarModo(m: unknown): Promise<boolean> {
    if (!ehModoDoMotor(m)) return false;
    this.#ajustes.modo = m;
    await this.#gravar();
    this.#mudou();
    return true;
  }

  /** Uma versão nova não abriu e o app voltou (a vigia do `main.ts` avisa); fica para o castelo contar. */
  anotarVolta(v: VoltaAtras): void {
    this.#voltas = [...this.#voltas.filter((x) => x.id !== v.id), v].slice(-10);
    this.#disponiveis = this.#disponiveis.filter((d) => d.id !== v.id);
    this.#mudou();
  }

  /** Procura no Release do público (uma busca por vez). */
  procurar(): Promise<EstadoDasAtualizacoes> {
    // o estado devolvido é o de depois da busca (já sem o "procurando"); espera um download em andamento (a busca limpa
    // a pasta dos baixados)
    this.#procurando ??= this.#naFila(() => this.#procurar())
      .finally(() => {
        this.#procurando = null;
        this.#mudou();
      })
      .then(() => this.estado());
    this.#mudou();
    return this.#procurando;
  }

  /** Só aceita baixar do GitHub (https) ou, nos testes, do mesmo endereço da API configurada. */
  #urlAceita(url: string): boolean {
    try {
      const u = new URL(url);
      if (u.protocol === 'https:') return true;
      return this.#o.api !== undefined && u.origin === new URL(this.#o.api).origin;
    } catch {
      return false;
    }
  }

  async #procurar(): Promise<EstadoDasAtualizacoes> {
    try {
      const lista = await lancamentos(this.#o.buscar, { prefixo: PREFIXO, canal: 'estavel', ...(this.#o.api ? { api: this.#o.api } : {}), ...(this.#o.repositorio ? { repositorio: this.#o.repositorio } : {}) });
      const l = lista.find((x) => arquivoDe(x, CATALOGO) && arquivoDe(x, LACRE));
      if (!l) {
        this.#fim(null, []);
        return this.estado();
      }
      // os avisos de chave nova primeiro (a chave que assinou este catálogo pode ser nova); um aviso ruim fica de fora
      if (this.#o.guarda) await this.#o.guarda.doLancamento({ arquivos: l.arquivos.filter((a) => this.#urlAceita(a.url)) }, this.#o.buscar).catch(() => 0);
      await rm(this.#baixados, { recursive: true, force: true });
      await mkdir(this.#baixados, { recursive: true });
      for (const nome of [CATALOGO, LACRE]) {
        const a = arquivoDe(l, nome)!;
        if (!this.#urlAceita(a.url)) throw new ErroBaixar('sem-rede', 'endereço recusado');
        await baixarArquivo(this.#o.buscar, a.url, join(this.#baixados, nome), { tentativas: 3, parado: 30_000 });
      }
      const c = await this.#o.gerenciador.catalogoDaPasta(this.#baixados);
      if (!c.ok) {
        // um catálogo mais velho que o já aceito não é erro: só não traz nada novo
        if (c.motivo === 'catalogo' && c.detalhe === 'mais-velho') this.#fim(null, []);
        else this.#fim('catalogo', []);
        return this.estado();
      }
      this.#ultimo = { lancamento: l, catalogo: c.catalogo };
      const disponiveis: AtualizacaoDisponivel[] = [];
      const instalados = await this.#o.gerenciador.instalados();
      for (const a of instalados) {
        const item = escolherVersao(c.catalogo, a.id, a.versao, new Set(a.naoTentar));
        if (item && arquivoDe(l, `${item.id}-${item.versao}.ekfr`)) disponiveis.push({ id: a.id, de: a.versao, para: item.versao });
      }
      this.#novos = this.#novosDe(c.catalogo, l, new Set(instalados.map((a) => a.id)));
      this.#fim(null, disponiveis);
    } catch {
      // sem rede, o GitHub fora do ar, uma resposta estranha: tudo é "não deu para procurar agora"
      this.#fim('sem-rede', this.#disponiveis);
    }
    return this.estado();
  }

  /** Os apps do catálogo que não estão instalados e têm o `.ekfr` no Release, na versão que este Motor atende. */
  #novosDe(catalogo: CatalogoDosApps, l: Lancamento, instalados: ReadonlySet<string>): AppNoRelease[] {
    const lista: AppNoRelease[] = [];
    for (const id of new Set(catalogo.apps.map((a) => a.id))) {
      if (instalados.has(id)) continue;
      const item = escolherVersao(catalogo, id, null);
      if (item && arquivoDe(l, `${item.id}-${item.versao}.ekfr`)) lista.push({ id, versao: item.versao, tamanho: item.tamanho });
    }
    return lista.sort((a, b) => a.id.localeCompare(b.id));
  }

  /**
   * Instalar um app que não está instalado (D2b, a tela dos apps): do Release (o catálogo assinado da última busca; sem busca
   * ainda, procura antes) ou da pasta de pacotes (`pasta`: a que veio com o instalador). Vale a versão mais nova das duas; na
   * mesma versão, a pasta (não baixa nada). Sem internet, a pasta, se tiver o app. Vale também para o app que saiu e volta.
   */
  async instalar(id: string, pasta: string | null): Promise<ResultadoDaAtualizacao> {
    if ((await this.#o.gerenciador.instalados()).some((a) => a.id === id)) return { ok: false, motivo: 'nada-novo' };
    if (!this.#ultimo) await this.procurar();
    const daPasta = pasta ? (await this.#o.gerenciador.oferecidos(pasta)).find((a) => a.id === id && a.naPasta) : undefined;
    const doRelease = this.#novos.find((a) => a.id === id);
    if (daPasta && pasta && origemDaInstalacao(daPasta.versao, doRelease?.versao ?? null) === 'pasta') return this.#daPasta(pasta, id);
    if (!doRelease) return daPasta && pasta ? this.#daPasta(pasta, id) : { ok: false, motivo: this.#erro === 'sem-rede' ? 'sem-rede' : 'sem-catalogo' };
    const r = await this.#naFila(() => this.#baixarEInstalar(id, doRelease.versao));
    // a rede caiu no meio: a pasta, se tiver o app
    if (!r.ok && r.motivo === 'sem-rede' && daPasta && pasta) return this.#daPasta(pasta, id);
    return r;
  }

  /**
   * Um app saiu (D2b, Desinstalar): a lista dos que o Release oferece se refaz com o que está instalado agora (o app que
   * saiu volta a ter "Instalar"), e a atualização dele some. Sem busca nenhuma: só a última.
   */
  async reler(): Promise<void> {
    const instalados = await this.#o.gerenciador.instalados();
    const ids = new Set(instalados.map((a) => a.id));
    this.#disponiveis = this.#disponiveis.filter((d) => ids.has(d.id));
    if (this.#ultimo) this.#novos = this.#novosDe(this.#ultimo.catalogo, this.#ultimo.lancamento, ids);
    this.#mudou();
  }

  async #daPasta(pasta: string, id: string): Promise<ResultadoDaInstalacao> {
    const r = await this.#o.gerenciador.instalar(pasta, id);
    if (r.ok) this.#novos = this.#novos.filter((x) => x.id !== id);
    this.#mudou();
    return r;
  }

  #fim(erro: EstadoDasAtualizacoes['erro'], disponiveis: AtualizacaoDisponivel[]): void {
    this.#erro = erro;
    this.#disponiveis = disponiveis;
    this.#ajustes.ultimaBusca = this.#agora();
    this.#ajustes.falhas = erro === 'sem-rede' ? this.#ajustes.falhas + 1 : 0;
    void this.#gravar().catch(() => undefined);
  }

  /** Baixa (com retomada) e instala a versão nova de um app, da última busca. Vale quando o app abrir de novo. */
  atualizar(id: string): Promise<ResultadoDaAtualizacao> {
    return this.#naFila(() => this.#atualizar(id));
  }

  /** Uma coisa por vez na pasta dos baixados: a busca e os downloads entram numa fila. */
  #naFila<T>(f: () => Promise<T>): Promise<T> {
    const vez = this.#fila.then(f, f);
    this.#fila = vez.then(
      () => undefined,
      () => undefined,
    );
    return vez;
  }

  async #atualizar(id: string): Promise<ResultadoDaAtualizacao> {
    const d = this.#disponiveis.find((x) => x.id === id);
    if (!this.#ultimo || !d) return { ok: false, motivo: 'nada-novo' };
    return this.#baixarEInstalar(id, d.para);
  }

  /** Baixa (com retomada) o `.ekfr` de uma versão do Release da última busca e instala pelo gerenciador (que confere tudo). */
  async #baixarEInstalar(id: string, versao: string): Promise<ResultadoDaAtualizacao> {
    const u = this.#ultimo;
    if (!u) return { ok: false, motivo: 'sem-catalogo' };
    const nome = `${id}-${versao}.ekfr`;
    const a = arquivoDe(u.lancamento, nome);
    const item = u.catalogo.apps.find((x) => x.id === id && x.versao === versao);
    if (!a || !item) return { ok: false, motivo: 'sem-catalogo' };
    if (!this.#urlAceita(a.url)) return { ok: false, motivo: 'sem-rede' };
    try {
      await baixarArquivo(this.#o.buscar, a.url, join(this.#baixados, nome), { tamanho: item.tamanho, tentativas: 5 });
    } catch (e) {
      return { ok: false, motivo: e instanceof ErroBaixar && e.codigo === 'sem-espaco' ? 'disco' : 'sem-rede' };
    }
    const r = await this.#o.gerenciador.instalar(this.#baixados, id);
    await rm(join(this.#baixados, nome), { force: true });
    if (r.ok) {
      this.#disponiveis = this.#disponiveis.filter((x) => x.id !== id);
      this.#novos = this.#novos.filter((x) => x.id !== id);
    }
    this.#mudou();
    return r;
  }

  /**
   * Em quantos milissegundos a próxima busca sozinha (`null` = no "Só quando eu mandar" nunca): ao ligar, já; depois, a
   * cada 6 horas; sem internet, 1, 2, 4… minutos até 30.
   */
  proximaEm(): number | null {
    if (this.#ajustes.modo === 'manual') return null;
    const u = this.#ajustes.ultimaBusca;
    if (u === null) return 0;
    const intervalo = this.#ajustes.falhas > 0 ? proximaBusca(this.#ajustes.falhas) : INTERVALO_MS;
    return Math.max(0, u + intervalo - this.#agora());
  }

  /** A volta do relógio: procura se está na hora e, nas "Automáticas", instala o que achou. */
  async ciclo(): Promise<void> {
    const em = this.proximaEm();
    if (em === null || em > 0) return;
    await this.procurar();
    if (this.#ajustes.modo !== 'automaticas') return;
    for (const d of [...this.#disponiveis]) await this.atualizar(d.id);
  }
}
