// SPDX-License-Identifier: MPL-2.0

/**
 * AS ATUALIZAÇÕES DOS APPS E DO PRÓPRIO PROGRAMA do Motor desktop (X12-4 e X12-6; docs/ARQUITETURA.md §11.4 e §11.8;
 * docs/ATUALIZACOES.md §5 e §7), sem Electron, para os testes rodarem no Vitest.
 *
 * - De onde: o Release `motor-v*` mais novo do público (`cyfilho/ekfrase`), numa única busca:
 *   1. os apps: `catalogo-apps.json`, o `.minisig` e os `<id>-<versão>.ekfr` (instalados pelo `Gerenciador`, ao lado da
 *      versão anterior, com a volta atrás da X12-4);
 *   2. o próprio Motor (X12-6, quando `programa` está ligado): `ekfrase-motor-<v>.atualizacao.json` + `.minisig`
 *      (comentário `Ekfrase <v> atualizacao`), o instalador/AppImage e o `.blockmap`. Com uma cópia local de base, baixa
 *      só os blocos que mudaram (`baixarComBlockmap`), conferindo o `.blockmap` pelo SHA-256 do manifesto, cada bloco pelo
 *      BLAKE2b e o arquivo final inteiro pelo SHA-256; sem base ou sem HTTP 206, baixa o arquivo inteiro com retomada.
 * - Os modos (§11.4): "Automáticas" (procura ao ligar e a cada 6 horas, instala os apps e deixa a atualização do Motor
 *   baixada e pronta), "Perguntar antes" (procura sozinho, só baixa quando a pessoa manda) e "Só quando eu mandar" (não
 *   fala com servidor nenhum até a pessoa procurar).
 * - As chaves (X12-5; docs/ATUALIZACOES.md §7): antes de conferir o manifesto ou o catálogo, os avisos de chave nova do
 *   mesmo Release passam pela `guarda` (`GuardaDeChaves`).
 * - Sem internet (30/12/2026; docs/ATUALIZACOES.md §9), a busca olha as mídias ligadas (`midias`), que respondem no lugar
 *   do GitHub com o mesmo caminho, o mesmo lacre e a mesma regra de nunca voltar versão. Com internet vale a internet: ela
 *   tem todos os apps e baixa o Desktop só pela diferença.
 */
import { existsSync, readFileSync, statSync } from 'node:fs';
import { mkdir, readdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import {
  aindaConfere,
  arquivoDe,
  baixarArquivo,
  baixarComBlockmap,
  baixarTexto,
  buscarNosDois,
  conferirManifesto,
  ehDaMidia,
  ehVersao,
  ErroAviso,
  ErroBaixar,
  ErroBlockmap,
  ErroManifesto,
  INTERVALO_MS,
  lancamentos,
  lancamentosDaMidia,
  maisNova,
  nomeDoManifesto,
  proximaBusca,
  sha256DoArquivo,
  trazOPapel,
  type ArquivoDaAtualizacao,
  type Buscar,
  type Lancamento,
  type Manifesto,
} from '@ekfrase/atualizacoes';
import { compararVersoes, escolherVersao, type CatalogoDosApps } from '@ekfrase/motor';
import { AndamentoDoApp, type Andamento } from './andamento.ts';
import { CATALOGO, LACRE, type Gerenciador, type ResultadoDaInstalacao } from './gerenciador.ts';
import { APP_PROGRAMA, NOME_PROGRAMA, type ConfigProgramaDoMotor, type ErroDoPrograma, type EstadoDoPrograma, type ProntaDoPrograma } from './programa.ts';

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
  /** a última busca não teve internet e valeu pelas mídias ligadas */
  readonly daMidia: boolean;
  readonly voltas: readonly VoltaAtras[];
  /** o próprio programa do Motor (X12-6); `null` fora do instalador (sem o simulado). */
  readonly programa: EstadoDoPrograma | null;
  /**
   * Sem a lista do Release (o primeiro uso, ou quem vem de antes da 0.1.5), o que a tela dos apps diz no lugar dela (D4):
   * `procurando` (a primeira busca corre ou vai correr assim que o castelo desenhar), `sem-rede`, `catalogo` (o catálogo
   * baixado não conferiu) ou `manual` (no "Só quando eu mandar", só procura quando a pessoa pede). `null` = há lista (ou a
   * busca terminou e o Release não oferece nada).
   */
  readonly semLista: 'procurando' | 'sem-rede' | 'catalogo' | 'manual' | null;
}

/**
 * Quanto esperar pela próxima busca sozinha (D4). Ao ligar, a busca esperava sempre ao menos 15 s (a janela primeiro). Sem a
 * lista guardada, a tela dos apps ficava só com o castelo nesse tempo (o print do Alcy às 12:57 de 23/12/2026): então,
 * sem lista e com o castelo já desenhado, procura já. Nunca mais que um dia de uma vez (o relógio do Node não passa de ~24 dias).
 */
export function esperaDaBusca(em: number, semLista: boolean, casteloDesenhou: boolean): number {
  const ja = semLista && casteloDesenhou ? Math.max(em, 0) : Math.max(em, 15_000);
  return Math.min(ja, 24 * 60 * 60 * 1000);
}

/** Há atualização esperando a pessoa (para a bolinha discreta na engrenagem do topo, X12-6)? */
export function haAvisoDeAtualizacao(e: Pick<EstadoDasAtualizacoes, 'disponiveis' | 'programa'>): boolean {
  return e.disponiveis.length > 0 || e.programa?.situacao === 'disponivel' || e.programa?.situacao === 'pronta';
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
export type ResultadoDoPrograma =
  | { readonly ok: true; readonly pronta: ProntaDoPrograma }
  | { readonly ok: false; readonly motivo: 'nada-novo' | 'lacre' | 'sem-rede' | 'sem-espaco' | 'falhou' };

interface Ajustes {
  v: 1;
  modo: ModoDoMotor;
  ultimaBusca: number | null;
  falhas: number;
  /**
   * O Release da última busca que deu certo, só com o catálogo, o lacre e os `.ekfr` (de onde baixar). Com o catálogo que
   * ficou em `baixados/`, refaz ao ligar a lista do que dá para instalar sem esperar a próxima busca (que pode estar a
   * até 6 horas, ou nunca, no "Só quando eu mandar"). Antes, a lista só existia na memória: o Desktop aberto de novo
   * logo depois de uma busca não oferecia nada, nem o app que acabou de sair (Alcy, 22/12/2026).
   */
  release: Lancamento | null;
}

/** Só o que a lista dos apps precisa do Release (o catálogo, o lacre e os pacotes); o resto não vai ao disco. */
function releaseParaGuardar(l: Lancamento): Lancamento {
  return { tag: l.tag, versao: l.versao, arquivos: l.arquivos.filter((a) => a.nome === CATALOGO || a.nome === LACRE || a.nome.endsWith('.ekfr')).map((a) => ({ nome: a.nome, url: a.url, tamanho: a.tamanho })) };
}

/** O Release guardado em `atualizacoes.json`, conferido campo a campo (o arquivo pode ser velho ou ter sido mexido). */
export function lerReleaseGuardado(x: unknown): Lancamento | null {
  if (!x || typeof x !== 'object') return null;
  const r = x as { tag?: unknown; versao?: unknown; arquivos?: unknown };
  if (typeof r.tag !== 'string' || typeof r.versao !== 'string' || !ehVersao(r.versao) || r.tag !== `${PREFIXO}${r.versao}` || !Array.isArray(r.arquivos)) return null;
  const arquivos: Lancamento['arquivos'] = [];
  for (const a of r.arquivos.slice(0, 200) as unknown[]) {
    const b = a as { nome?: unknown; url?: unknown; tamanho?: unknown } | null;
    if (!b || typeof b.nome !== 'string' || typeof b.url !== 'string' || typeof b.tamanho !== 'number' || !Number.isFinite(b.tamanho) || b.tamanho < 0) return null;
    arquivos.push({ nome: b.nome, url: b.url, tamanho: b.tamanho });
  }
  return { tag: r.tag, versao: r.versao, arquivos };
}

export interface OpcoesDasAtualizacoes {
  /** a pasta do Motor (a mesma do gerenciador) */
  raiz: string;
  gerenciador: Gerenciador;
  buscar: Buscar;
  /** a API do GitHub (os testes põem um servidor local) */
  api?: string;
  repositorio?: string;
  /** As raízes das mídias ligadas agora. */
  midias?: () => Promise<readonly string[]>;
  agora?: () => number;
  /** A confiança nas chaves (`GuardaDeChaves`): aprende os avisos de chave nova de cada Release antes do catálogo/manifesto. */
  guarda?: {
    doLancamento(l: { arquivos: readonly { nome: string; url: string }[] }, buscar: Buscar): Promise<number>;
    chaves?(papel?: 'lancamentos' | 'avisos'): string[];
  };
  /** Chaves públicas (texto minisign) aceitas para o manifesto do próprio Motor (além das da `guarda`). */
  chavesDoPrograma?: () => readonly string[];
  /** O andamento de instalar e atualizar cada app (D5; a barra da tela dos apps). */
  aoAndar?: (a: Andamento) => void;
  /** O próprio programa do Motor (X12-6): quando presente, procura e baixa a atualização diferencial dele. */
  programa?: ConfigProgramaDoMotor | null;
}

interface AchadoDoPrograma {
  lancamento: Lancamento;
  manifesto: Manifesto;
  arquivo: ArquivoDaAtualizacao;
  mapa: ArquivoDaAtualizacao | null;
  textoManifesto: string;
  sigManifesto: string;
}

export class AtualizacoesDoMotor {
  readonly #o: OpcoesDasAtualizacoes;
  #ajustes: Ajustes = { v: 1, modo: 'automaticas', ultimaBusca: null, falhas: 0, release: null };
  #procurando: Promise<EstadoDasAtualizacoes> | null = null;
  #disponiveis: AtualizacaoDisponivel[] = [];
  #novos: AppNoRelease[] = [];
  #erro: EstadoDasAtualizacoes['erro'] = null;
  #voltas: VoltaAtras[] = [];
  #daMidia = false;
  /** Por onde se baixa: a internet e, nos endereços delas, as mídias da última busca. */
  #buscar: Buscar;
  /** o Release e o catálogo da última busca que deu certo (de onde se baixam os pacotes) */
  #ultimo: { lancamento: Lancamento; catalogo: CatalogoDosApps } | null = null;
  /** já procurou desde que o Motor ligou (a busca de quem não tem a lista guardada é uma só por sessão) */
  #buscouNestaSessao = false;
  #estadoPrograma: EstadoDoPrograma | null;
  #achadoPrograma: AchadoDoPrograma | null = null;
  #prontaPrograma: ProntaDoPrograma | null = null;
  readonly #ouvintes = new Set<() => void>();
  #fila: Promise<void> = Promise.resolve();
  #gravando: Promise<void> = Promise.resolve();

  constructor(o: OpcoesDasAtualizacoes) {
    this.#o = o;
    this.#buscar = o.buscar;
    this.#estadoPrograma = o.programa
      ? { versao: o.programa.versao, situacao: 'em-dia', nova: null, feito: 0, total: 0, diferencial: false, erro: null }
      : null;
  }

  get #arquivo(): string {
    return join(this.#o.raiz, 'atualizacoes.json');
  }

  get #baixados(): string {
    return join(this.#o.raiz, 'baixados');
  }

  get #pastaPrograma(): string {
    return join(this.#o.raiz, 'atualizacao-programa');
  }

  #agora(): number {
    return (this.#o.agora ?? Date.now)();
  }

  #mudou(): void {
    for (const f of this.#ouvintes) f();
  }

  #mudarPrograma(parcial: Partial<EstadoDoPrograma>): void {
    if (!this.#estadoPrograma) return;
    this.#estadoPrograma = { ...this.#estadoPrograma, ...parcial };
    this.#mudou();
  }

  #chavesPrograma(): string[] {
    const daGuarda = this.#o.guarda?.chaves?.('lancamentos') ?? [];
    const extras = this.#o.chavesDoPrograma?.() ?? [];
    return [...new Set([...daGuarda, ...extras])];
  }

  /** Avisa a cada mudança do estado (o castelo e a engrenagem do topo pedem de novo). */
  aoMudar(f: () => void): () => void {
    this.#ouvintes.add(f);
    return () => void this.#ouvintes.delete(f);
  }

  /** Lê os ajustes guardados e limpa (ou reaproveita, no Windows) atualizações do programa de sessões anteriores. */
  async abrir(): Promise<void> {
    try {
      const x = JSON.parse(await readFile(this.#arquivo, 'utf8')) as Partial<Ajustes>;
      this.#ajustes = {
        v: 1,
        modo: ehModoDoMotor(x.modo) ? x.modo : 'automaticas',
        ultimaBusca: typeof x.ultimaBusca === 'number' && Number.isFinite(x.ultimaBusca) ? x.ultimaBusca : null,
        falhas: typeof x.falhas === 'number' && x.falhas >= 0 ? Math.min(x.falhas, 100) : 0,
        release: lerReleaseGuardado(x.release),
      };
    } catch {
      // primeiro uso: automáticas
    }
    await this.#retomarUltimaBusca();
    await this.#limparOuRetomarPrograma();
  }

  /**
   * A lista do que dá para instalar (e as versões novas) da última busca que deu certo, sem rede: o Release guardado e o
   * catálogo que ficou em `baixados/`, conferido de novo pelo gerenciador (o lacre da Ekfrase). Sem um dos dois, ou se não
   * conferir, a lista espera a próxima busca, como antes.
   */
  async #retomarUltimaBusca(): Promise<void> {
    const l = this.#ajustes.release;
    if (!l || !l.arquivos.every((a) => this.#urlAceita(a.url))) return;
    try {
      const c = await this.#o.gerenciador.catalogoDaPasta(this.#baixados);
      if (!c.ok) return;
      this.#ultimo = { lancamento: l, catalogo: c.catalogo };
      await this.#usarCatalogo(l, c.catalogo);
    } catch {
      // a pasta sumiu ou não deu para ler: a próxima busca refaz
    }
  }

  /** As versões novas dos instalados e os apps que dá para instalar, pelo catálogo conferido de um Release. */
  async #usarCatalogo(l: Lancamento, catalogo: CatalogoDosApps): Promise<void> {
    const disponiveis: AtualizacaoDisponivel[] = [];
    const instalados = await this.#o.gerenciador.instalados();
    for (const a of instalados) {
      const item = escolherVersao(catalogo, a.id, a.versao, new Set(a.naoTentar));
      if (item && arquivoDe(l, `${item.id}-${item.versao}.ekfr`)) disponiveis.push({ id: a.id, de: a.versao, para: item.versao });
    }
    this.#disponiveis = disponiveis;
    this.#novos = this.#novosDe(catalogo, l, new Set(instalados.map((a) => a.id)));
  }

  async #limparOuRetomarPrograma(): Promise<void> {
    const prog = this.#o.programa;
    if (!prog || !existsSync(this.#pastaPrograma)) return;
    let entradas: string[] = [];
    try {
      entradas = await readdir(this.#pastaPrograma);
    } catch {
      return;
    }
    const maiores: string[] = [];
    for (const nome of entradas) {
      if (!ehVersao(nome) || !maisNova(nome, prog.versao)) {
        await rm(join(this.#pastaPrograma, nome), { recursive: true, force: true }).catch(() => undefined);
      } else {
        maiores.push(nome);
      }
    }
    // No AppImage o arquivo já foi trocado no lugar ao preparar; no Windows/simulado, se a pessoa escolheu "Só sair" ontem,
    // a versão mais nova já baixada e conferida continua pronta sem precisar baixar de novo.
    if (prog.jeito === 'appimage' || maiores.length === 0) return;
    maiores.sort((a, b) => compararVersoes(b, a));
    const v = maiores[0]!;
    for (const outra of maiores.slice(1)) await rm(join(this.#pastaPrograma, outra), { recursive: true, force: true }).catch(() => undefined);
    try {
      const pasta = join(this.#pastaPrograma, v);
      const nomeMan = nomeDoManifesto(APP_PROGRAMA, v);
      const texto = await readFile(join(pasta, nomeMan), 'utf8');
      const sig = await readFile(join(pasta, `${nomeMan}.minisig`), 'utf8');
      const m = conferirManifesto(texto, sig, { chaves: this.#chavesPrograma(), app: APP_PROGRAMA, nome: NOME_PROGRAMA, versao: v });
      const arq = m.arquivos.find((x) => x.papel === prog.papel);
      if (!arq) return;
      const caminho = join(pasta, arq.nome);
      if (await aindaConfere(caminho, arq)) {
        this.#prontaPrograma = { versao: v, arquivo: caminho, sha256: arq.sha256, tamanho: arq.tamanho, diferencial: false, baixados: 0 };
        this.#estadoPrograma = { versao: prog.versao, situacao: 'pronta', nova: v, feito: 0, total: 0, diferencial: false, erro: null };
      }
    } catch {
      // se faltou o manifesto ou não conferiu, a próxima busca refaz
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
      daMidia: this.#daMidia,
      voltas: [...this.#voltas],
      programa: this.#estadoPrograma ? { ...this.#estadoPrograma } : null,
      semLista: this.#semLista(),
    };
  }

  /** Há a lista do Release (da última busca que deu certo, ou guardada de outra sessão)? */
  temLista(): boolean {
    return this.#ultimo !== null;
  }

  #semLista(): EstadoDasAtualizacoes['semLista'] {
    if (this.#ultimo) return null;
    if (this.#procurando) return 'procurando';
    if (this.#erro) return this.#erro;
    if (this.#buscouNestaSessao) return null;
    return this.#ajustes.modo === 'manual' ? 'manual' : 'procurando';
  }

  /** A atualização do próprio Motor já baixada, conferida e preparada, ou `null`. */
  prontaDoPrograma(): ProntaDoPrograma | null {
    return this.#prontaPrograma ? { ...this.#prontaPrograma } : null;
  }

  /** O arquivo pronto sumiu ou mudou no disco antes de aplicar: limpa a marca e apaga a pasta para baixar de novo. */
  invalidarPrograma(): void {
    if (!this.#estadoPrograma) return;
    const v = this.#prontaPrograma?.versao;
    this.#prontaPrograma = null;
    if (v) void rm(join(this.#pastaPrograma, v), { recursive: true, force: true }).catch(() => undefined);
    this.#mudarPrograma({ situacao: 'erro', nova: null, feito: 0, total: 0, diferencial: false, erro: 'lacre' });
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
    this.#procurando ??= this.#naFila(() => this.#procurar())
      .finally(() => {
        this.#procurando = null;
        this.#mudou();
      })
      .then(() => this.estado());
    this.#mudou();
    return this.#procurando;
  }

  /** Só aceita baixar do GitHub (https), de uma mídia desta busca ou, nos testes, do mesmo endereço da API configurada. */
  #urlAceita(url: string): boolean {
    try {
      const u = new URL(url);
      if (u.protocol === 'https:') return true;
      return this.#o.api !== undefined && u.origin === new URL(this.#o.api).origin;
    } catch {
      return false;
    }
  }

  #temManifestoPrograma(l: Lancamento): boolean {
    const n = nomeDoManifesto(APP_PROGRAMA, l.versao);
    return !!arquivoDe(l, n) && !!arquivoDe(l, `${n}.minisig`);
  }

  async #procurarPrograma(lista: readonly Lancamento[], jaAprendeuDe: Lancamento | null): Promise<void> {
    const prog = this.#o.programa;
    if (!prog || !this.#estadoPrograma) return;
    const pronta = this.#prontaPrograma?.versao ?? null;
    const comManifesto = lista.filter((x) => this.#temManifestoPrograma(x));
    // da internet, o mais novo; de uma mídia, todos os que trazem o arquivo deste sistema (um estragado não segura o outro)
    const candidatos: Lancamento[] = [];
    for (const x of this.#daMidia ? comManifesto : comManifesto.slice(0, 1)) {
      if (!maisNova(x.versao, prog.versao) || (pronta && !maisNova(x.versao, pronta))) break;
      if (!this.#daMidia || (await trazOPapel(this.#buscar, x, nomeDoManifesto(APP_PROGRAMA, x.versao), prog.papel))) candidatos.push(x);
    }
    this.#achadoPrograma = null;
    if (!candidatos.length) {
      this.#estadoPrograma = pronta
        ? { versao: prog.versao, situacao: 'pronta', nova: pronta, feito: 0, total: 0, diferencial: this.#prontaPrograma!.diferencial, erro: null }
        : { versao: prog.versao, situacao: 'em-dia', nova: null, feito: 0, total: 0, diferencial: false, erro: null };
      return;
    }
    for (const lp of candidatos) {
      try {
        this.#achadoPrograma = await this.#lerPrograma(lp, prog, lp === jaAprendeuDe);
        this.#estadoPrograma = { versao: prog.versao, situacao: 'disponivel', nova: lp.versao, feito: 0, total: this.#achadoPrograma.arquivo.tamanho, diferencial: false, erro: null };
        return;
      } catch (e) {
        const motivo: ErroDoPrograma = e instanceof ErroManifesto || e instanceof ErroAviso ? 'lacre' : e instanceof ErroBaixar && !this.#daMidia ? 'sem-rede' : 'falhou';
        this.#estadoPrograma = { versao: prog.versao, situacao: 'erro', nova: null, feito: 0, total: 0, diferencial: false, erro: motivo };
      }
    }
  }

  /** O manifesto do próprio Motor num lançamento, com o lacre conferido, e o arquivo deste sistema. */
  async #lerPrograma(lp: Lancamento, prog: ConfigProgramaDoMotor, jaAprendeu: boolean): Promise<AchadoDoPrograma> {
    if (this.#o.guarda && !jaAprendeu) {
      await this.#o.guarda.doLancamento({ arquivos: lp.arquivos.filter((a) => this.#urlAceita(a.url)) }, this.#buscar).catch(() => 0);
    }
    const nomeMan = nomeDoManifesto(APP_PROGRAMA, lp.versao);
    const aMan = arquivoDe(lp, nomeMan)!;
    const aSig = arquivoDe(lp, `${nomeMan}.minisig`)!;
    if (!this.#urlAceita(aMan.url) || !this.#urlAceita(aSig.url)) throw new ErroBaixar('sem-rede', 'endereço recusado');
    const texto = await baixarTexto(this.#buscar, aMan.url, { maximo: 65536, agente: 'Ekfrase-Desktop' });
    const sig = await baixarTexto(this.#buscar, aSig.url, { maximo: 4096, agente: 'Ekfrase-Desktop' });
    const m = conferirManifesto(texto, sig, { chaves: this.#chavesPrograma(), app: APP_PROGRAMA, nome: NOME_PROGRAMA, versao: lp.versao });
    const arq = m.arquivos.find((x) => x.papel === prog.papel);
    if (!arq || !arquivoDe(lp, arq.nome)) throw new ErroManifesto('formato', `sem o arquivo de ${prog.papel}`);
    if (!this.#urlAceita(arquivoDe(lp, arq.nome)!.url)) throw new ErroBaixar('sem-rede', 'endereço recusado');
    const mapa = m.arquivos.find((x) => x.papel === `${prog.papel}.blockmap`) ?? null;
    return { lancamento: lp, manifesto: m, arquivo: arq, mapa, textoManifesto: texto, sigManifesto: sig };
  }

  /** Os lançamentos do público ou, sem internet, os das mídias ligadas. Sem um nem outro, o erro é o da internet. */
  async #lancamentosDeAgora(): Promise<Lancamento[]> {
    this.#daMidia = false;
    this.#buscar = this.#o.buscar;
    try {
      return await lancamentos(this.#o.buscar, { prefixo: PREFIXO, canal: 'estavel', ...(this.#o.api ? { api: this.#o.api } : {}), ...(this.#o.repositorio ? { repositorio: this.#o.repositorio } : {}) });
    } catch (e) {
      const raizes = (await this.#o.midias?.().catch(() => [])) ?? [];
      const lista = await lancamentosDaMidia(raizes, { prefixo: PREFIXO, canal: 'estavel' }).catch(() => []);
      if (!lista.length) throw e;
      this.#daMidia = true;
      this.#buscar = buscarNosDois(raizes, this.#o.buscar);
      return lista;
    }
  }

  async #procurar(): Promise<EstadoDasAtualizacoes> {
    try {
      const lista = await this.#lancamentosDeAgora();
      const comCatalogo = lista.filter((x) => (arquivoDe(x, CATALOGO)?.tamanho ?? Infinity) <= 1 << 20 && (arquivoDe(x, LACRE)?.tamanho ?? Infinity) <= 4096);
      const candidatos = this.#daMidia ? comCatalogo : comCatalogo.slice(0, 1);
      const [primeiro] = candidatos;
      if (primeiro) await this.#aprenderChaves(primeiro);
      await this.#procurarPrograma(lista, primeiro ?? null);
      let recusado = false;
      for (const l of candidatos) {
        if (l !== primeiro) await this.#aprenderChaves(l);
        await rm(this.#baixados, { recursive: true, force: true });
        await mkdir(this.#baixados, { recursive: true });
        for (const nome of [CATALOGO, LACRE]) {
          const a = arquivoDe(l, nome)!;
          if (!this.#urlAceita(a.url)) throw new ErroBaixar('sem-rede', 'endereço recusado');
          await baixarArquivo(this.#buscar, a.url, join(this.#baixados, nome), { tentativas: this.#daMidia ? 2 : 3, parado: 30_000 });
        }
        const c = await this.#o.gerenciador.catalogoDaPasta(this.#baixados);
        if (!c.ok) {
          // um catálogo mais velho que o já aceito não é erro: só não traz nada novo
          recusado ||= !(c.motivo === 'catalogo' && c.detalhe === 'mais-velho');
          continue;
        }
        this.#ultimo = { lancamento: l, catalogo: c.catalogo };
        // o endereço de uma mídia só vale enquanto ela está ligada: ao abrir de novo, a busca refaz a lista
        this.#ajustes.release = this.#daMidia ? null : releaseParaGuardar(l);
        await this.#usarCatalogo(l, c.catalogo);
        this.#fim(null, this.#disponiveis);
        return this.estado();
      }
      this.#fim(recusado ? 'catalogo' : null, []);
    } catch {
      // sem rede, o GitHub fora do ar, uma resposta estranha, a mídia que saiu: tudo é "não deu para procurar agora"
      if (this.#estadoPrograma && this.#estadoPrograma.situacao !== 'pronta') {
        this.#estadoPrograma = { ...this.#estadoPrograma, situacao: 'erro', erro: 'sem-rede', feito: 0, total: 0 };
      }
      this.#daMidia = false;
      this.#fim('sem-rede', this.#disponiveis);
    }
    return this.estado();
  }

  async #aprenderChaves(l: Lancamento): Promise<void> {
    await this.#o.guarda?.doLancamento({ arquivos: l.arquivos.filter((a) => this.#urlAceita(a.url)) }, this.#buscar).catch(() => 0);
  }

  /**
   * Baixa (só a diferença quando há `.blockmap` e cópia local de base; senão o arquivo inteiro com retomada), confere o
   * SHA-256 contra o manifesto assinado e prepara a atualização do próprio Motor (X12-6).
   */
  atualizarPrograma(): Promise<ResultadoDoPrograma> {
    return this.#naFila(() => this.#atualizarPrograma());
  }

  async #atualizarPrograma(): Promise<ResultadoDoPrograma> {
    const prog = this.#o.programa;
    if (!prog || !this.#estadoPrograma) return { ok: false, motivo: 'nada-novo' };
    if (!this.#achadoPrograma && this.#estadoPrograma.situacao !== 'disponivel') {
      await this.#procurar();
    }
    const alvo = this.#achadoPrograma;
    if (!alvo || this.#estadoPrograma.situacao !== 'disponivel') return { ok: false, motivo: 'nada-novo' };

    const versao = alvo.lancamento.versao;
    const pasta = join(this.#pastaPrograma, versao);
    const destino = join(pasta, alvo.arquivo.nome);
    const url = arquivoDe(alvo.lancamento, alvo.arquivo.nome)?.url;
    if (!url || !this.#urlAceita(url)) return { ok: false, motivo: 'sem-rede' };

    this.#mudarPrograma({ situacao: 'baixando', nova: versao, feito: 0, total: alvo.arquivo.tamanho, diferencial: false, erro: null });

    let usouDiferencial = false;
    let bytesBaixados = alvo.arquivo.tamanho;

    try {
      await mkdir(pasta, { recursive: true });
      for (const p of await readdir(this.#pastaPrograma)) {
        if (p !== versao && p !== this.#prontaPrograma?.versao) {
          await rm(join(this.#pastaPrograma, p), { recursive: true, force: true });
        }
      }
      const nomeMan = nomeDoManifesto(APP_PROGRAMA, versao);
      await writeFile(join(pasta, nomeMan), alvo.textoManifesto);
      await writeFile(join(pasta, `${nomeMan}.minisig`), alvo.sigManifesto);

      const jaPronto = existsSync(destino) && statSync(destino).size === alvo.arquivo.tamanho && (await sha256DoArquivo(destino)) === alvo.arquivo.sha256;
      if (jaPronto) {
        bytesBaixados = 0;
      } else {
        await rm(destino, { force: true });
        const base = prog.baseLocal();
        const urlMapa = alvo.mapa ? arquivoDe(alvo.lancamento, alvo.mapa.nome)?.url : undefined;
        let baixouPorBlocos = false;

        if (alvo.mapa && urlMapa && this.#urlAceita(urlMapa) && base && existsSync(base)) {
          const caminhoMapa = join(pasta, alvo.mapa.nome);
          await rm(caminhoMapa, { force: true });
          await baixarArquivo(this.#buscar, urlMapa, caminhoMapa, { tamanho: alvo.mapa.tamanho, tentativas: 4, agente: 'Ekfrase-Desktop' });
          if ((await sha256DoArquivo(caminhoMapa)) !== alvo.mapa.sha256) {
            await rm(caminhoMapa, { force: true });
            throw new ErroManifesto('lacre', alvo.mapa.nome);
          }
          try {
            const res = await baixarComBlockmap(this.#buscar, {
              url,
              destino,
              tamanho: alvo.arquivo.tamanho,
              sha256: alvo.arquivo.sha256,
              blockmapGz: readFileSync(caminhoMapa),
              baseLocal: base,
              agente: 'Ekfrase-Desktop',
              aoPlano: (plano) => this.#mudarPrograma({ feito: 0, total: plano.bytesRemotos, diferencial: true }),
              aoBaixar: (feito, total) => this.#mudarPrograma({ feito, total, diferencial: true }),
            });
            baixouPorBlocos = true;
            usouDiferencial = true;
            bytesBaixados = res.baixados;
          } catch (e) {
            // Bloco remoto adulterado ou formato inválido no blockmap assinado = falha de integridade;
            // já sem HTTP 206, base alterada ou diferença > 85% = cai para o download inteiro com retomada.
            if (e instanceof ErroBlockmap && (e.motivo === 'integridade' || e.motivo === 'formato')) {
              throw new ErroManifesto('lacre', alvo.arquivo.nome);
            }
            if (e instanceof ErroBaixar && e.codigo === 'sem-espaco') throw e;
            if (!(e instanceof ErroBlockmap)) throw e;
          }
        }

        if (!baixouPorBlocos) {
          this.#mudarPrograma({ feito: 0, total: alvo.arquivo.tamanho, diferencial: false });
          let ultimo = 0;
          await baixarArquivo(this.#buscar, url, destino, {
            tamanho: alvo.arquivo.tamanho,
            agente: 'Ekfrase-Desktop',
            ...(ehDaMidia(url) ? { tentativas: 2 } : {}),
            aoBaixar: (feito) => {
              if (feito - ultimo >= 1 << 20 || feito === alvo.arquivo.tamanho) {
                ultimo = feito;
                this.#mudarPrograma({ feito, total: alvo.arquivo.tamanho, diferencial: false });
              }
            },
          });
          if ((await sha256DoArquivo(destino)) !== alvo.arquivo.sha256) {
            await rm(destino, { force: true });
            throw new ErroManifesto('lacre', alvo.arquivo.nome);
          }
          usouDiferencial = false;
          bytesBaixados = alvo.arquivo.tamanho;
        }
      }
    } catch (e) {
      let motivo: ErroDoPrograma = 'falhou';
      if (e instanceof ErroManifesto || e instanceof ErroAviso) {
        await rm(pasta, { recursive: true, force: true }).catch(() => undefined);
        motivo = 'lacre';
      } else if (e instanceof ErroBaixar) {
        motivo = e.codigo === 'sem-espaco' ? 'sem-espaco' : ehDaMidia(url) ? 'falhou' : 'sem-rede';
      } else if ((e as NodeJS.ErrnoException).code === 'ENOSPC') {
        motivo = 'sem-espaco';
      }
      this.#mudarPrograma({ situacao: 'erro', erro: motivo, feito: 0, total: 0 });
      return { ok: false, motivo };
    }

    this.#mudarPrograma({ situacao: 'aplicando', feito: 0, total: 0 });
    try {
      await prog.preparar(destino, versao, alvo.arquivo.sha256, { diferencial: usouDiferencial, baixados: bytesBaixados, tamanho: alvo.arquivo.tamanho });
    } catch (e) {
      const motivo: ErroDoPrograma = (e as NodeJS.ErrnoException).code === 'ENOSPC' ? 'sem-espaco' : 'falhou';
      this.#mudarPrograma({ situacao: 'erro', erro: motivo, feito: 0, total: 0 });
      return { ok: false, motivo };
    }

    if (this.#prontaPrograma && this.#prontaPrograma.versao !== versao) {
      await rm(join(this.#pastaPrograma, this.#prontaPrograma.versao), { recursive: true, force: true }).catch(() => undefined);
    }
    const pronta: ProntaDoPrograma = {
      versao,
      arquivo: destino,
      sha256: alvo.arquivo.sha256,
      tamanho: alvo.arquivo.tamanho,
      diferencial: usouDiferencial,
      baixados: bytesBaixados,
    };
    this.#prontaPrograma = pronta;
    this.#achadoPrograma = null;
    this.#mudarPrograma({ situacao: 'pronta', nova: versao, feito: 0, total: 0, diferencial: usouDiferencial, erro: null });
    return { ok: true, pronta };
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
    return this.#andando(id, (a) => this.#instalarNovo(id, pasta, a));
  }

  /** Um pedido com a barra (D5): o andamento do começo ao fim, com o erro no lugar do fim. */
  async #andando(id: string, f: (a: AndamentoDoApp) => Promise<ResultadoDaAtualizacao>): Promise<ResultadoDaAtualizacao> {
    const a = new AndamentoDoApp(id, (x) => this.#o.aoAndar?.(x));
    let ok = false;
    try {
      const r = await f(a);
      ok = r.ok;
      return r;
    } finally {
      a.fim(ok);
    }
  }

  async #instalarNovo(id: string, pasta: string | null, andamento: AndamentoDoApp): Promise<ResultadoDaAtualizacao> {
    if ((await this.#o.gerenciador.instalados()).some((a) => a.id === id)) return { ok: false, motivo: 'nada-novo' };
    if (!this.#ultimo) await this.procurar();
    const daPasta = pasta ? (await this.#o.gerenciador.oferecidos(pasta)).find((a) => a.id === id && a.naPasta) : undefined;
    const doRelease = this.#novos.find((a) => a.id === id);
    if (daPasta && pasta && origemDaInstalacao(daPasta.versao, doRelease?.versao ?? null) === 'pasta') return this.#daPasta(pasta, id, andamento);
    if (!doRelease) return daPasta && pasta ? this.#daPasta(pasta, id, andamento) : { ok: false, motivo: this.#erro === 'sem-rede' ? 'sem-rede' : 'sem-catalogo' };
    const r = await this.#naFila(() => this.#baixarEInstalar(id, doRelease.versao, andamento));
    // a rede caiu no meio: a pasta, se tiver o app
    if (!r.ok && r.motivo === 'sem-rede' && daPasta && pasta) return this.#daPasta(pasta, id, andamento);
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

  async #daPasta(pasta: string, id: string, andamento: AndamentoDoApp): Promise<ResultadoDaInstalacao> {
    const r = await this.#o.gerenciador.instalar(pasta, id, new Set(), andamento);
    if (r.ok) this.#novos = this.#novos.filter((x) => x.id !== id);
    this.#mudou();
    return r;
  }

  #fim(erro: EstadoDasAtualizacoes['erro'], disponiveis: AtualizacaoDisponivel[]): void {
    this.#erro = erro;
    this.#disponiveis = disponiveis;
    this.#buscouNestaSessao = true;
    this.#ajustes.ultimaBusca = this.#agora();
    // pela mídia também conta como falta de internet: a busca volta logo, para achar o resto quando ela voltar
    this.#ajustes.falhas = erro === 'sem-rede' || this.#daMidia ? this.#ajustes.falhas + 1 : 0;
    void this.#gravar().catch(() => undefined);
  }

  /** Baixa (com retomada) e instala a versão nova de um app, da última busca. Vale quando o app abrir de novo. */
  atualizar(id: string): Promise<ResultadoDaAtualizacao> {
    return this.#andando(id, (a) => this.#naFila(() => this.#atualizar(id, a)));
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

  async #atualizar(id: string, andamento: AndamentoDoApp): Promise<ResultadoDaAtualizacao> {
    const d = this.#disponiveis.find((x) => x.id === id);
    if (!this.#ultimo || !d) return { ok: false, motivo: 'nada-novo' };
    return this.#baixarEInstalar(id, d.para, andamento);
  }

  /** Baixa (com retomada) o `.ekfr` de uma versão do Release da última busca e instala pelo gerenciador (que confere tudo). */
  async #baixarEInstalar(id: string, versao: string, andamento: AndamentoDoApp): Promise<ResultadoDaAtualizacao> {
    const u = this.#ultimo;
    if (!u) return { ok: false, motivo: 'sem-catalogo' };
    const nome = `${id}-${versao}.ekfr`;
    const a = arquivoDe(u.lancamento, nome);
    const item = u.catalogo.apps.find((x) => x.id === id && x.versao === versao);
    if (!a || !item) return { ok: false, motivo: 'sem-catalogo' };
    if (!this.#urlAceita(a.url)) return { ok: false, motivo: 'sem-rede' };
    andamento.baixando(0, item.tamanho);
    try {
      await baixarArquivo(this.#buscar, a.url, join(this.#baixados, nome), { tamanho: item.tamanho, tentativas: ehDaMidia(a.url) ? 2 : 5, aoBaixar: (feito) => andamento.baixando(feito, item.tamanho) });
    } catch (e) {
      return { ok: false, motivo: e instanceof ErroBaixar && e.codigo === 'sem-espaco' ? 'disco' : 'sem-rede' };
    }
    const r = await this.#o.gerenciador.instalar(this.#baixados, id, new Set(), andamento);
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
    // sem a lista da última busca (o `atualizacoes.json` de antes da 0.1.5, ou o `baixados/` que sumiu), procura já ao
    // ligar, uma vez nesta sessão: senão a tela dos apps ficaria sem nada para instalar até a busca das 6 horas
    if (!this.#ultimo && !this.#buscouNestaSessao && this.#ajustes.falhas === 0) return 0;
    const intervalo = this.#ajustes.falhas > 0 ? proximaBusca(this.#ajustes.falhas) : INTERVALO_MS;
    return Math.max(0, u + intervalo - this.#agora());
  }

  /** A volta do relógio: procura se está na hora e, nas "Automáticas", instala os apps e prepara a atualização do Motor. `ja`: sem esperar a hora (entrou uma mídia). */
  async ciclo(ja = false): Promise<void> {
    const em = this.proximaEm();
    if (em === null || (em > 0 && !ja)) return;
    await this.procurar();
    if (this.#ajustes.modo !== 'automaticas') return;
    for (const d of [...this.#disponiveis]) await this.atualizar(d.id);
    if (this.#estadoPrograma?.situacao === 'disponivel') await this.atualizarPrograma();
  }
}
