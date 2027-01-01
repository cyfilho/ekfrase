// SPDX-License-Identifier: MPL-2.0

/**
 * OS DADOS DO WRITER no processo principal: a pasta escolhida, o cofre (a senha), um armazém
 * SQLite cifrado por dono e o espelho `.md`. Não depende do Electron (os testes usam direto); o
 * `main.ts` liga isto às mensagens da página.
 *
 * Fluxo: pasta (a sugerida ou outra) → senha (criar, numa pasta nova; abrir, numa com textos) →
 * pergunta do espelho (a cada pasta aberta, menos quando a resposta foi "sempre neste") → o app.
 *
 * **Os documentos do núcleo** (X7-3: as notas do Notas): um `ArmazemSQL` do `@ekfrase/sincronia` por pessoa, no arquivo
 * `dados/docs-<pessoa>.db` da mesma pasta, cifrado com a mesma senha; a página fala com ele pelo `ArmazemPelaPonte`.
 *
 * **O Writer no núcleo (X8-3, `docs/writer/PLANO.md` §14.8 e §14.9):** os textos do Writer também vão ao `docs-<pessoa>.db`.
 * Quando a página diz que um dono passou (`espelharDoNucleo`: a pessoa e o id da estante), o espelho `.md` dele passa a ser
 * lido dos documentos (`lerNucleo`: o estado fica em claro dentro do banco cifrado, sem precisar das chaves), e não mais do
 * `textos-<dono>.db`; os arquivos saem iguais. 30 dias depois, a página confere e pede `apagarArmazem` (o banco de antes sai).
 */
import { Escrita, servirArmazem, type DestinoOS, type EscolhaEspelho, type EstadoCasca, type MetodoArmazem, type Mudanca, type RespostaArmazem, type RespostaCasca, type SituacaoEspelho, SENHA_MINIMA, DONO_LOCAL } from '@ekfrase/writer-nucleo';
import { lerNucleo } from '@ekfrase/writer-nucleo/nucleo';
import { ArmazemSQL, servirArmazemDeDocs, type RespostaDocs } from '@ekfrase/sincronia';
import { existsSync, readdirSync, renameSync, rmSync } from 'node:fs';
import { readdir, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { abrirBanco, ErroDoBanco, type Banco } from '../motor/banco.ts';
import { bancoSQL } from '../motor/banco-sql.ts';
import { Cofre } from '../motor/cofre.ts';
import { EspelhoDePasta } from '../motor/espelho.ts';
import { ehPasta, FORMATO, gravarLembrado, gravarMarcador, lerLembrado, lerMarcador, pastaDoApp, pastaGravavel, tomarPasta, type Lembrado, type Tranca } from '../motor/pastas.ts';
import { ArmazemSQLite, arquivoDoDono } from './armazem-sqlite.ts';
import { arquivosDoEspelho } from './espelho-md.ts';

export const NOME_DA_PASTA = 'Ekfrase Writer';
export const APP = 'writer';

export interface OpcoesDados {
  /** O arquivo do que este computador lembra (`userData/casca.json`). */
  lembrado: string;
  /** A pasta sugerida (Documentos). A pasta do app fica dentro dela. */
  sugerida: string;
  nativo?: string;
  /** O servidor em uso: para separar, no disco, as contas de servidores diferentes. */
  servidor: () => { base: string; padrao: boolean };
  /** Uma mudança num armazém aberto (a casca manda para a página). */
  aoMudar?: (alca: string, m: Mudanca) => void;
  /** Quanto o espelho espera depois de uma gravação (ms; PLANO §4.5: 5 s). */
  atrasoDoEspelho?: number;
  /** No Writer OS: o modo e onde os textos estão (no computador, nada). */
  os?: () => { destino: DestinoOS | null };
  /** Ciclo de vida do cofre (FB-0056/0059: restaurar, salvar e limpar os cookies persistentes da sessão de rede). */
  aoAbrirCofre?: (cofre: Cofre) => Promise<void> | void;
  antesDeTrancarCofre?: (cofre: Cofre) => Promise<void> | void;
  depoisDeTrancarCofre?: () => Promise<void> | void;
  /**
   * O nome deste programa na marca de pasta em uso (X12-5: `Ekfrase Writer` na casca, `Ekfrase` no Motor). Com outro
   * programa com a pasta aberta, abrir e criar a senha respondem `em-uso`.
   */
  programa?: string;
}

interface Aberto {
  armazem: ArmazemSQLite;
  alcas: Set<string>;
  parar: () => void;
}

interface DocsAbertos {
  banco: Banco;
  armazem: ArmazemSQL;
  alcas: Set<string>;
}

/** O endereço de uma pessoa do núcleo (`@ekfrase/identidade`: 32 letras hex) vira o nome do arquivo. */
const PESSOA = /^[0-9a-f]{32}$/;
/** O id de um documento (a estante do Writer). */
const DOC = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
/** Os métodos do armazém de documentos que mudam o que o espelho mostra. */
const MUDAM_O_TEXTO = new Set(['gravar', 'guardarPedaco', 'trocarPedacos', 'apagarDocumento']);

/** Onde o Writer de um dono mora no núcleo (o que a página disse em `espelharDoNucleo`). */
interface NoNucleo {
  readonly pessoa: string;
  readonly dono: string;
  readonly estante: string;
}
/** O arquivo dos documentos de uma pessoa, dentro de `dados/`. */
export const arquivoDosDocs = (pessoa: string): string => `docs-${pessoa}.db`;

/** A pasta do espelho de cada dono, dentro da pasta do app. */
export const pastaDoEspelho = (dono: string): string => (dono === DONO_LOCAL ? 'espelho' : `espelho-conta-${dono.replace(/[^A-Za-z0-9_-]/g, '_')}`);

export class DadosDoWriter {
  private readonly o: OpcoesDados;
  private pasta: string | null = null;
  private sumiu: string | null = null;
  private cofre: Cofre | null = null;
  /** A marca de que esta pasta está aberta aqui (solta ao trancar). */
  private tranca: Tranca | null = null;
  private espelho: SituacaoEspelho = 'perguntar';
  private readonly abertos = new Map<string, Aberto>();
  private readonly alcas = new Map<string, string>();
  private seq = 0;
  private readonly agendados = new Map<string, ReturnType<typeof setTimeout>>();
  private readonly escrevendo = new Map<string, Promise<void>>();
  private espelhoEmDia = true;
  private readonly docs = new Map<string, DocsAbertos>();
  private readonly alcasDocs = new Map<string, string>();
  /** O dono no disco → onde o Writer dele mora no núcleo (o espelho é lido de lá). */
  private readonly noNucleo = new Map<string, NoNucleo>();

  constructor(o: OpcoesDados) {
    this.o = o;
    const l = lerLembrado(o.lembrado);
    if (l.pasta && ehPasta(l.pasta) && lerMarcador(l.pasta)) this.pasta = l.pasta;
    else if (l.pasta) this.sumiu = l.pasta;
  }

  private lembrado(): Lembrado {
    return lerLembrado(this.o.lembrado);
  }

  get pastaDoApp(): string | null {
    return this.pasta;
  }

  get aberta(): boolean {
    return !!this.cofre?.aberto;
  }

  estado(): EstadoCasca {
    const s = this.o.servidor();
    const ligado = this.espelho === 'sim' || this.espelho === 'sempre';
    return {
      pasta: this.pasta,
      sugerida: pastaDoApp(this.o.sugerida, NOME_DA_PASTA),
      temSenha: !!this.pasta && existsSync(join(this.pasta, 'dados', 'cofre.db')),
      sumiu: this.sumiu,
      aberta: this.aberta,
      espelho: this.espelho,
      pastaEspelho: this.pasta && ligado ? this.pasta : null,
      espelhoEmDia: !ligado || (this.espelhoEmDia && this.agendados.size === 0 && this.escrevendo.size === 0),
      servidor: s.base,
      servidorPadrao: s.padrao,
      modo: this.o.os ? 'os' : 'computador',
      destino: this.o.os ? this.o.os().destino : null,
    };
  }

  /** O cofre aberto (o Writer OS guarda nele as redes Wi-Fi e o que a página lembra). */
  get cofreAberto(): Cofre | null {
    return this.cofre?.aberto ? this.cofre : null;
  }

  /** O armazém aberto de um dono (o agente de teste do Writer OS confere a integridade). */
  armazemAberto(dono: string): ArmazemSQLite | null {
    return this.abertos.get(this.donoNoDisco(dono))?.armazem ?? null;
  }

  /** Usa esta pasta (a escolhida; a pasta do app fica dentro dela, se ela já não for a do app). */
  async usarPasta(escolhida: string): Promise<RespostaCasca> {
    if (!escolhida) return { ok: false, erro: 'pasta' };
    const pasta = pastaDoApp(escolhida, NOME_DA_PASTA);
    if (!pastaGravavel(pasta)) return { ok: false, erro: 'pasta' };
    await this.trancar();
    this.pasta = pasta;
    this.sumiu = null;
    this.espelho = 'perguntar';
    gravarLembrado(this.o.lembrado, { ...this.lembrado(), pasta });
    return { ok: true, estado: this.estado() };
  }

  private depoisDeAbrir(): void {
    const m = this.pasta ? lerMarcador(this.pasta) : null;
    this.espelho = m?.espelho === 'sempre' ? 'sempre' : 'perguntar';
  }

  /** Marca a pasta como aberta por este programa (já marcada por ele, segue). `false` = outro programa está com ela. */
  private tomar(): boolean {
    if (this.tranca) return true;
    if (!this.pasta) return false;
    this.tranca = tomarPasta(this.pasta, this.o.programa ?? NOME_DA_PASTA);
    return this.tranca !== null;
  }

  private soltar(): void {
    this.tranca?.soltar();
    this.tranca = null;
  }

  /** Pasta nova: cria a senha (DEC-P063: obrigatória) e abre. */
  async criarSenha(senha: string): Promise<RespostaCasca> {
    if (!this.pasta) return { ok: false, erro: 'pasta' };
    if (typeof senha !== 'string' || senha.length < SENHA_MINIMA) return { ok: false, erro: 'senha-curta' };
    const cofre = new Cofre(this.pasta, this.o.nativo);
    if (cofre.temSenha) return { ok: false, erro: 'nao-abre' };
    if (!this.tomar()) return { ok: false, erro: 'em-uso' };
    try {
      cofre.criar(senha);
      gravarMarcador(this.pasta, { formato: FORMATO, app: APP, espelho: null });
    } catch {
      cofre.fechar();
      this.soltar();
      return { ok: false, erro: 'pasta' };
    }
    this.cofre = cofre;
    this.depoisDeAbrir();
    try {
      await this.o.aoAbrirCofre?.(cofre);
    } catch {
      // falha ao restaurar segredos opcionais não bloqueia o cofre
    }
    return { ok: true, estado: this.estado() };
  }

  /** Pasta com textos: abre com a senha. */
  async abrir(senha: string): Promise<RespostaCasca> {
    if (!this.pasta) return { ok: false, erro: 'pasta' };
    if (!this.tomar()) return { ok: false, erro: 'em-uso' };
    const cofre = new Cofre(this.pasta, this.o.nativo);
    try {
      cofre.abrir(typeof senha === 'string' ? senha : '');
    } catch (e) {
      cofre.fechar();
      this.soltar();
      return { ok: false, erro: e instanceof ErroDoBanco && (e.codigo === 'senha' || e.codigo === 'sem-senha') ? 'senha' : 'nao-abre' };
    }
    this.cofre = cofre;
    this.depoisDeAbrir();
    try {
      await this.o.aoAbrirCofre?.(cofre);
    } catch {
      // falha ao restaurar segredos opcionais não bloqueia o cofre
    }
    return { ok: true, estado: this.estado() };
  }

  /**
   * "Esqueci a senha" (FB-0064): sem a senha, nada desta pasta abre de novo; então apaga os textos cifrados dela (a pasta
   * `dados/`: o cofre, os bancos de cada dono e os documentos do núcleo, com as redes e a sessão guardadas no cofre) e os
   * feedbacks selados com a chave dela (`feedbacks/`), e a tela volta a "Crie a senha". Só com os textos FECHADOS (é a
   * tela da senha que pede; aberta, a pessoa sabe a senha). A cópia em Markdown (o espelho, que não é cifrado) não é
   * apagada: cada pasta `espelho*` ganha o sufixo `-antes-<data>`, para o espelho novo não escrever por cima dela. O que
   * estava na nuvem volta ao entrar na conta.
   */
  async esquecerSenha(): Promise<RespostaCasca> {
    if (!this.pasta) return { ok: false, erro: 'pasta' };
    if (this.cofre?.aberto) return { ok: false, erro: 'nao-abre' };
    await this.trancar();
    const pasta = this.pasta;
    try {
      rmSync(join(pasta, 'dados'), { recursive: true, force: true });
      rmSync(join(pasta, 'feedbacks'), { recursive: true, force: true });
      const dia = new Date().toISOString().slice(0, 10);
      for (const nome of readdirSync(pasta)) {
        if (!/^espelho(-conta-[A-Za-z0-9_.-]+)?$/.test(nome) || !ehPasta(join(pasta, nome))) continue;
        let destino = join(pasta, `${nome}-antes-${dia}`);
        for (let n = 2; existsSync(destino); n++) destino = join(pasta, `${nome}-antes-${dia}-${n}`);
        renameSync(join(pasta, nome), destino);
      }
      const m = lerMarcador(pasta);
      gravarMarcador(pasta, { ...(m ?? { formato: FORMATO, app: APP }), espelho: null });
    } catch {
      return { ok: false, erro: 'pasta' };
    }
    return { ok: true, estado: this.estado() };
  }

  /** Fecha os textos: o espelho termina, os bancos fecham, a senha sai da memória. */
  async trancar(): Promise<EstadoCasca> {
    await this.descarregar();
    if (this.cofre?.aberto) {
      try {
        await this.o.antesDeTrancarCofre?.(this.cofre);
      } catch {
        // segue fechando o cofre
      }
    }
    for (const [dono, a] of this.abertos) {
      a.parar();
      a.armazem.fechar();
      await a.armazem.terminar();
      this.abertos.delete(dono);
    }
    this.alcas.clear();
    this.noNucleo.clear();
    this.fecharDocs();
    this.cofre?.fechar();
    this.cofre = null;
    this.soltar();
    try {
      await this.o.depoisDeTrancarCofre?.();
    } catch {
      // segue trancado
    }
    this.espelho = 'perguntar';
    return this.estado();
  }

  async responderEspelho(escolha: EscolhaEspelho): Promise<EstadoCasca> {
    if (escolha !== 'sim' && escolha !== 'sempre' && escolha !== 'nao') return this.estado();
    this.espelho = escolha;
    if (this.pasta) {
      const m = lerMarcador(this.pasta) ?? { formato: FORMATO, app: APP, espelho: null };
      const sempre = escolha === 'sempre' ? 'sempre' : null;
      if (m.espelho !== sempre) gravarMarcador(this.pasta, { ...m, espelho: sempre });
    }
    if (escolha !== 'nao') for (const dono of this.abertos.keys()) this.agendar(dono, 0);
    return this.estado();
  }

  /** M1d: os textos se abriram sem janela, e o "não" ao espelho foi do Motor. A pessoa abriu a janela: a pergunta é dela. */
  perguntarDoEspelho(): void {
    if (this.espelho === 'nao') this.espelho = 'perguntar';
  }

  /** M1d: muda quando algum texto desta pasta foi escrito. Não precisa da senha. O cofre fica de fora: ele guarda a sessão, e não textos. */
  async marcaDosTextos(): Promise<string> {
    if (!this.pasta) return '';
    const dados = join(this.pasta, 'dados');
    const nomes = (await readdir(dados).catch(() => [])).filter((n) => /\.db(-wal)?$/.test(n) && !n.startsWith('cofre.')).sort();
    const linhas = await Promise.all(nomes.map((n) => stat(join(dados, n)).then((s) => `${n} ${s.size} ${Math.trunc(s.mtimeMs)}`, () => '')));
    return linhas.join('\n');
  }

  // ---------- os armazéns ----------

  /** O dono como fica no disco: a conta de outro servidor não se mistura com a do ekfrase.com. */
  private donoNoDisco(dono: string): string {
    const s = this.o.servidor();
    if (dono === DONO_LOCAL || s.padrao) return dono;
    let host = 'outro';
    try {
      host = new URL(s.base).host;
    } catch {
      // fica "outro"
    }
    return `${host}-${dono}`;
  }

  async abrirArmazem(dono: string): Promise<string> {
    if (!this.cofre?.aberto || !this.pasta) throw new ErroDoBanco('sem-senha');
    if (typeof dono !== 'string' || !dono) throw new Error('dono');
    const disco = this.donoNoDisco(dono);
    let a = this.abertos.get(disco);
    if (!a) {
      const armazem = await ArmazemSQLite.abrir({ pasta: this.cofre.pastaDosBancos, senha: this.cofre.senha, dono: disco, ...(this.o.nativo ? { nativo: this.o.nativo } : {}) });
      const aberto: Aberto = { armazem, alcas: new Set(), parar: () => undefined };
      aberto.parar = armazem.aoMudar((m) => {
        for (const alca of aberto.alcas) this.o.aoMudar?.(alca, m);
        this.agendar(disco);
      });
      a = aberto;
      this.abertos.set(disco, a);
      this.agendar(disco);
    }
    const alca = `${disco}#${++this.seq}`;
    a.alcas.add(alca);
    this.alcas.set(alca, disco);
    return alca;
  }

  async chamar(alca: string, metodo: MetodoArmazem, args: unknown[]): Promise<RespostaArmazem> {
    const disco = this.alcas.get(alca);
    const a = disco ? this.abertos.get(disco) : undefined;
    if (!a) return { ok: false, nome: 'Error', codigo: 'fechado', id: null, mensagem: 'armazém fechado' };
    return servirArmazem(a.armazem, metodo, args);
  }

  fecharAlca(alca: string): void {
    const disco = this.alcas.get(alca);
    this.alcas.delete(alca);
    const a = disco ? this.abertos.get(disco) : undefined;
    if (!a || !disco) return;
    a.alcas.delete(alca);
    // o banco fica aberto até trancar: abrir de novo (trocar de conta e voltar) é imediato
  }

  // ---------- os documentos do núcleo (X7-3) ----------

  /** Abre os documentos de uma pessoa (cria o arquivo na primeira vez); devolve a alça. */
  async abrirDocs(pessoa: string): Promise<string> {
    if (!this.cofre?.aberto || !this.pasta) throw new ErroDoBanco('sem-senha');
    if (typeof pessoa !== 'string' || !PESSOA.test(pessoa)) throw new Error('pessoa');
    let d = this.docs.get(pessoa);
    if (!d) {
      const banco = abrirBanco(join(this.cofre.pastaDosBancos, arquivoDosDocs(pessoa)), this.cofre.senha, this.o.nativo ? { nativo: this.o.nativo } : {});
      try {
        d = { banco, armazem: await ArmazemSQL.abrir(bancoSQL(banco), `SQL ${pessoa.slice(0, 8)}`), alcas: new Set() };
      } catch (e) {
        banco.close();
        throw e;
      }
      this.docs.set(pessoa, d);
    }
    const alca = `docs:${pessoa}#${++this.seq}`;
    d.alcas.add(alca);
    this.alcasDocs.set(alca, pessoa);
    return alca;
  }

  async chamarDocs(alca: string, metodo: unknown, args: unknown[]): Promise<RespostaDocs> {
    const pessoa = this.alcasDocs.get(alca);
    const d = pessoa ? this.docs.get(pessoa) : undefined;
    if (!d) return { ok: false, codigo: 'fechado', mensagem: 'armazém fechado' };
    const r = await servirArmazemDeDocs(d.armazem, metodo, args);
    // o Writer desta pessoa mudou: o espelho dele espera os 5 s de sempre
    if (r.ok && typeof metodo === 'string' && MUDAM_O_TEXTO.has(metodo)) for (const [disco, n] of this.noNucleo) if (n.pessoa === pessoa) this.agendar(disco);
    return r;
  }

  /**
   * X8-3: o Writer deste dono passou ao núcleo, nos documentos desta pessoa, com esta estante: daí em diante (até trancar),
   * o espelho dele é lido do núcleo. Os documentos da pessoa têm de estar abertos (a página os abriu antes).
   */
  async espelharDoNucleo(pessoa: string, dono: string, estante: string): Promise<void> {
    if (!this.cofre?.aberto || !PESSOA.test(pessoa) || !DOC.test(estante) || typeof dono !== 'string' || !dono || !this.docs.has(pessoa)) return;
    const disco = this.donoNoDisco(dono);
    this.noNucleo.set(disco, { pessoa, dono, estante });
    this.agendar(disco);
  }

  /**
   * X8-3 (§14.9): apaga o banco do formato de antes de um dono (o `textos-<dono>.db`, com o `-wal` e o `-shm`), fechando-o se
   * estiver aberto. Só a página pede, 30 dias depois de passar ao núcleo e depois de conferir de novo.
   */
  async apagarArmazem(dono: string): Promise<void> {
    if (!this.cofre?.aberto || typeof dono !== 'string' || !dono) return;
    const disco = this.donoNoDisco(dono);
    const a = this.abertos.get(disco);
    if (a) {
      a.parar();
      a.armazem.fechar();
      await a.armazem.terminar();
      this.abertos.delete(disco);
      for (const alca of a.alcas) this.alcas.delete(alca);
    }
    const arquivo = join(this.cofre.pastaDosBancos, arquivoDoDono(disco));
    for (const f of [arquivo, `${arquivo}-wal`, `${arquivo}-shm`]) rmSync(f, { force: true });
  }

  fecharAlcaDocs(alca: string): void {
    const pessoa = this.alcasDocs.get(alca);
    this.alcasDocs.delete(alca);
    if (pessoa) this.docs.get(pessoa)?.alcas.delete(alca);
    // o banco fica aberto até trancar (como os do Writer)
  }

  /**
   * Apaga os documentos de uma pessoa (as notas ou os textos de sem conta, depois de levados à conta ou apagados daqui). O espelho lido
   * deles esvazia junto (W-LEVAR): um `.md` que ficasse seria o texto em claro de algo que não existe mais aqui.
   */
  async apagarDocs(pessoa: string): Promise<void> {
    if (!this.cofre?.aberto || typeof pessoa !== 'string' || !PESSOA.test(pessoa)) return;
    const d = this.docs.get(pessoa);
    for (const [disco, n] of [...this.noNucleo]) {
      if (n.pessoa !== pessoa) continue;
      this.noNucleo.delete(disco);
      clearTimeout(this.agendados.get(disco));
      this.agendados.delete(disco);
      await this.escrevendo.get(disco);
      this.esvaziarEspelho(disco);
    }
    if (d) {
      for (const a of d.alcas) this.alcasDocs.delete(a);
      d.banco.close();
      this.docs.delete(pessoa);
    }
    const arquivo = join(this.cofre.pastaDosBancos, arquivoDosDocs(pessoa));
    for (const f of [arquivo, `${arquivo}-wal`, `${arquivo}-shm`]) rmSync(f, { force: true });
  }

  private fecharDocs(): void {
    for (const d of this.docs.values()) {
      try {
        d.banco.close();
      } catch {
        // já fechado
      }
    }
    this.docs.clear();
    this.alcasDocs.clear();
  }

  // ---------- o rascunho de emergência ----------

  porRascunho(chave: string, valor: string): boolean {
    return typeof chave === 'string' && typeof valor === 'string' && !!this.cofre?.porRascunho(chave, valor);
  }
  tirarRascunho(chave: string): void {
    if (typeof chave === 'string') this.cofre?.tirarRascunho(chave);
  }
  rascunhos(): Record<string, string> {
    return this.cofre?.rascunhos() ?? {};
  }

  // ---------- o espelho ----------

  private get espelhoLigado(): boolean {
    return this.espelho === 'sim' || this.espelho === 'sempre';
  }

  private agendar(disco: string, atraso = this.o.atrasoDoEspelho ?? 5000): void {
    if (!this.espelhoLigado) return;
    const antes = this.agendados.get(disco);
    if (antes) clearTimeout(antes);
    this.agendados.set(
      disco,
      setTimeout(() => {
        this.agendados.delete(disco);
        void this.escreverEspelho(disco);
      }, atraso),
    );
  }

  private escreverEspelho(disco: string): Promise<void> {
    const anterior = this.escrevendo.get(disco) ?? Promise.resolve();
    const agora = anterior.then(async () => {
      if (!this.pasta || !this.espelhoLigado) return;
      try {
        // no núcleo (X8-3), lido dos documentos; senão, do banco de antes
        const n = this.noNucleo.get(disco);
        const d = n ? this.docs.get(n.pessoa) : undefined;
        const a = n ? undefined : this.abertos.get(disco);
        const escrita = n ? (d ? await lerNucleo({ fonte: d.armazem, estante: n.estante, pessoa: n.pessoa, dono: n.dono }) : null) : a ? new Escrita(a.armazem) : null;
        if (!escrita) return;
        const arquivos = await arquivosDoEspelho(escrita);
        new EspelhoDePasta(join(this.pasta, pastaDoEspelho(disco))).sincronizar(arquivos);
        this.espelhoEmDia = true;
      } catch {
        // pendrive saiu, disco cheio…: fica marcado e tenta de novo na próxima gravação
        this.espelhoEmDia = false;
      }
    });
    const fim = agora.finally(() => {
      if (this.escrevendo.get(disco) === fim) this.escrevendo.delete(disco);
    });
    this.escrevendo.set(disco, fim);
    return fim;
  }

  /** Tira da pasta do espelho o que ele mesmo escreveu (o que a pessoa pôs lá fica). Desligado, não mexe em nada. */
  private esvaziarEspelho(disco: string): void {
    if (!this.pasta || !this.espelhoLigado) return;
    const pasta = join(this.pasta, pastaDoEspelho(disco));
    if (!existsSync(pasta)) return;
    try {
      new EspelhoDePasta(pasta).sincronizar({});
    } catch {
      this.espelhoEmDia = false;
    }
  }

  /** Escreve AGORA o espelho que estava esperando (antes de fechar, de trancar, e nos testes). */
  async descarregar(): Promise<void> {
    const esperando = [...this.agendados.keys()];
    for (const d of esperando) {
      clearTimeout(this.agendados.get(d));
      this.agendados.delete(d);
      void this.escreverEspelho(d);
    }
    await Promise.allSettled([...this.escrevendo.values()]);
  }
}
