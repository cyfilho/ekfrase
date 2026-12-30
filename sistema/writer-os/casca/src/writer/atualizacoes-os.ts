// SPDX-License-Identifier: MPL-2.0

/**
 * O WRITER OS SE ATUALIZA (DEC-P072, docs/ATUALIZACOES.md §1 e §4, U1): a casca (usuário writer) procura no Release
 * `writer-os-v*` do público, baixa para a partição de dados (`/dados/Ekfrase Writer/.atualizacao/<versão>/`, com
 * retomada) e confere o lacre do manifesto e o SHA-256 de cada arquivo; depois pede ao `ekfrase-atualizar.service`
 * (root) que grave a versão na cópia de reserva do sistema. Ele confere tudo DE NOVO antes de gravar. A nova vale na
 * próxima vez que ligar; quando a janela abre por ela, a casca confirma (`confirmar`). Se a nova não ligar duas vezes,
 * o GRUB volta para a de antes e o estado diz `voltou`.
 *
 * SÓ O APP (U3, §8): quando o Release traz o pacote do app (`ekfrase-writer-os-<v>.app.json`) e a base dele é a deste
 * sistema (`/etc/ekfrase/base`), baixa só o `app.asar` para `.atualizacao/app-<versão>/` e pede `aplicar-app`; a nova
 * fica `pronta` com `tipo: 'app'` e vale quando o Writer reabre (`main.ts`: "Reabrir agora", ou sozinho com o teclado
 * parado 2 minutos no modo automáticas). Base diferente: a imagem inteira, como antes (`tipo: 'sistema'`).
 *
 * SEM INTERNET (§9, 30/12/2026): toda busca olha também a pasta `Ekfrase-Atualizacoes` das mídias ligadas ao computador
 * ("Procurar agora" monta as que faltam; a busca sozinha só vê as já montadas). O caminho é o mesmo do download, com o
 * mesmo lacre: a mídia só responde no lugar do GitHub. Com a mesma versão nos dois lugares, vale a da mídia.
 *
 * "Automáticas" (o padrão): procura 20 s depois de abrir e a cada 6 horas (sem internet, tenta de novo mais cedo);
 * achou, baixa e deixa pronta, sem perguntar e sem reiniciar. "Perguntar": achou = `disponivel`, e só baixa no
 * "Instalar". Nunca para trás: só uma versão MAIOR que a de agora, e nunca de novo a que já não ligou.
 */
import {
  API_GITHUB,
  arquivoDe,
  baixarArquivo,
  buscarDaMidia,
  baixarArquivoEmProcesso,
  baixarTexto,
  compararVersoes,
  conferirManifesto,
  ErroAviso,
  ErroBaixar,
  ErroManifesto,
  ehVersao,
  gravarPastaDeAvisos,
  GuardaDeChaves,
  INTERVALO_MS,
  lancamentos,
  lancamentosDaMidia,
  maisNova,
  nomeDoManifesto,
  nomeDoManifestoApp,
  proximaBusca,
  sha256DoArquivo,
  type Buscar,
  type Lancamento,
  type Manifesto,
} from '@ekfrase/atualizacoes';
import type { ErroAtualizacao, EstadoAtualizacoes, ModoAtualizacoes } from '@ekfrase/writer-nucleo';
import { existsSync, mkdirSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { EstadoBoot, Sistema } from '../motor/sistema.ts';

export const PREFIXO_OS = 'writer-os-v';
export const APP_OS = 'ekfrase-writer-os';
export const NOME_OS = 'Ekfrase Writer OS';

export interface OpcoesAtualizacoesOS {
  sistema: Sistema;
  /** Onde baixar (`/dados/Ekfrase Writer/.atualizacao`); `null` = sem a partição de dados. */
  pasta: () => string | null;
  /** As raízes das mídias ligadas ao computador (`montar`: monta antes as que faltam). */
  midias?: (montar: boolean) => Promise<string[]>;
  modo: () => ModoAtualizacoes;
  gravarModo: (m: ModoAtualizacoes) => void;
  buscar?: Buscar;
  api?: string;
  /**
   * A confiança (docs/ATUALIZACOES.md §7): a gênese e os avisos de chave nova (os de fábrica e os que o serviço root
   * guardou na partição de boot). Sem ela, a de fábrica.
   */
  guarda?: GuardaDeChaves;
  /** Chaves de lançamentos a mais (só os testes e o sistema simulado). */
  chaves?: readonly string[];
  /** A primeira busca depois de abrir (padrão 20 s: a rede tem tempo de conectar). */
  atrasoInicial?: number;
  intervalo?: number;
  /** Só o teste da volta (qemu.py teste_voltar): a casca não confirma a cópia nova. */
  naoConfirmar?: boolean;
}

/** O que a nova troca: só o app (U3) ou a imagem inteira. */
type Tipo = 'app' | 'sistema';
const temArquivo = (l: Lancamento, nome: string): boolean => !!arquivoDe(l, nome) && !!arquivoDe(l, `${nome}.minisig`);

/** A cada quantos bytes o download desce ao disco (`baixarArquivo`, `gravarACada`). */
export const GRAVAR_A_CADA = 16 << 20;

const vazio = (): EstadoAtualizacoes => ({ modo: 'automaticas', versao: '?', canal: 'estavel', situacao: 'parado', nova: null, feito: 0, total: 0, erro: null, ultimaBusca: null, voltou: null });

export class AtualizacoesOS {
  private readonly o: OpcoesAtualizacoesOS;
  private readonly guarda: GuardaDeChaves;
  private e: EstadoAtualizacoes = vazio();
  private boot: EstadoBoot | null = null;
  private achada: Lancamento | null = null;
  private tipoAchada: Tipo = 'sistema';
  private emCurso: Promise<void> | null = null;
  private relogio: ReturnType<typeof setTimeout> | null = null;
  private falhas = 0;
  /** Os lançamentos que vieram de uma mídia, com quem responde por eles no lugar da internet. */
  private readonly daMidia = new WeakMap<Lancamento, Buscar>();
  /** As versões da mídia com o lacre errado: até o próximo "Procurar agora", não tomam o lugar das da internet. */
  private readonly recusadas = new Set<string>();
  private readonly ouvintes = new Set<(e: EstadoAtualizacoes) => void>();
  /** Só o agente de teste: uma linha por mudança de situação (`atualizacao …`). */
  aoRelatar: ((linha: string) => void) | null = null;

  constructor(o: OpcoesAtualizacoesOS) {
    this.o = o;
    this.guarda = o.guarda ?? new GuardaDeChaves();
    this.e.modo = o.modo();
    this.e.versao = o.sistema.versao();
    this.e.canal = o.sistema.canal();
  }

  /** Lê as duas cópias e marca a primeira busca. */
  async iniciar(): Promise<void> {
    await this.lerBoot();
    this.relatar(`atualizacao confianca ${this.guarda.agora().n}`);
    this.relatar(`atualizacao boot ${this.boot ? `${this.boot.lado} ${this.boot.versao} atual=${this.boot.atual} novo=${this.boot.novo?.lado ?? '-'} falhou=${this.boot.falhou?.lado ?? '-'}` : 'sem-servico'}`);
    const app = this.boot?.app;
    if (app) this.relatar(`atualizacao app ${app.versao ?? 'imagem'} ${app.situacao} novo=${app.novo ?? '-'} falhou=${app.falhou ?? '-'}`);
    if (this.e.voltou) this.relatar(`atualizacao voltou${this.e.voltou.tipo === 'app' ? '-app' : ''} ${this.e.voltou.de} ${this.e.voltou.para}`);
    this.marcar(this.o.atrasoInicial ?? 20_000);
  }

  parar(): void {
    if (this.relogio) clearTimeout(this.relogio);
    this.relogio = null;
  }

  estado(): EstadoAtualizacoes {
    return structuredClone(this.e);
  }

  aoMudar(f: (e: EstadoAtualizacoes) => void): () => void {
    this.ouvintes.add(f);
    return () => void this.ouvintes.delete(f);
  }

  /** "Procurar agora": com o modo automáticas, achou = já baixa e deixa pronta. */
  async procurar(): Promise<EstadoAtualizacoes> {
    await this.vez(() => this.buscar(this.o.modo() === 'automaticas', true));
    return this.estado();
  }

  /** "Instalar" (o modo perguntar): baixa e aplica a que foi achada. */
  async instalar(): Promise<EstadoAtualizacoes> {
    await this.vez(async () => {
      if (!this.achada || this.e.situacao !== 'disponivel') await this.buscar(false);
      if (this.achada && this.e.situacao === 'disponivel') await this.instalarEsta(this.achada, this.tipoAchada);
    });
    return this.estado();
  }

  usarModo(m: ModoAtualizacoes): EstadoAtualizacoes {
    if (m !== 'automaticas' && m !== 'perguntar') return this.estado();
    this.o.gravarModo(m);
    this.mudar({ modo: m });
    // passou para automáticas com uma esperando: instala já
    if (m === 'automaticas' && this.e.situacao === 'disponivel' && this.achada) {
      const l = this.achada;
      const tipo = this.tipoAchada;
      void this.vez(() => this.instalarEsta(l, tipo));
    }
    return this.estado();
  }

  /**
   * A janela do Writer abriu (a sessão está pronta): se ligou por uma cópia nova, ela passa a valer. Sem isto, o GRUB
   * volta para a de antes depois de duas tentativas.
   */
  async confirmar(): Promise<void> {
    if (!this.boot) await this.lerBoot();
    const b = this.boot;
    if (!b) return;
    // só o app (U3): abriu pelo app novo em teste
    if (b.app?.situacao === 'tentando' && b.app.versao) {
      if (this.o.naoConfirmar) this.relatar(`atualizacao app-sem-confirmar ${b.app.versao}`);
      else {
        const ok = await this.o.sistema.confirmarApp();
        this.relatar(`atualizacao app-${ok ? 'confirmado' : 'nao-confirmou'} ${b.app.versao}`);
      }
    }
    const precisa = b.novo?.lado === b.lado || b.atual !== b.lado;
    if (!precisa) {
      if (b.app?.situacao === 'tentando') await this.lerBoot();
      return;
    }
    if (this.o.naoConfirmar) {
      this.relatar(`atualizacao sem-confirmar ${b.lado}`);
      return;
    }
    const ok = await this.o.sistema.confirmarBoot();
    this.relatar(`atualizacao ${ok ? 'confirmada' : 'nao-confirmou'} ${b.lado} ${b.versao}`);
    await this.lerBoot();
  }

  // ---------- por dentro ----------

  private relatar(l: string): void {
    this.aoRelatar?.(l);
  }

  private mudar(m: Partial<EstadoAtualizacoes>): void {
    const antes = this.e.situacao;
    this.e = { ...this.e, ...m };
    if (this.e.situacao !== antes || m.erro !== undefined) this.relatar(`atualizacao ${this.e.situacao} ${this.e.nova ?? '-'} ${this.e.erro ?? '-'}`);
    const copia = this.estado();
    for (const f of [...this.ouvintes]) {
      try {
        f(copia);
      } catch {
        // um ouvinte com defeito não derruba os outros
      }
    }
  }

  /** Uma coisa por vez (a busca automática e o botão não se atropelam). */
  private async vez(f: () => Promise<void>): Promise<void> {
    while (this.emCurso) await this.emCurso.catch(() => undefined);
    const p = f().finally(() => {
      if (this.emCurso === p) this.emCurso = null;
    });
    this.emCurso = p;
    await p.catch(() => undefined);
  }

  private marcar(ms: number): void {
    if (this.relogio) clearTimeout(this.relogio);
    this.relogio = setTimeout(() => {
      this.relogio = null;
      void this.vez(() => this.buscar(this.o.modo() === 'automaticas')).finally(() => {
        if (!this.relogio) this.marcar(proximaBusca(this.falhas, this.o.intervalo ?? INTERVALO_MS));
      });
    }, ms);
    (this.relogio as { unref?: () => void }).unref?.();
  }

  private async lerBoot(): Promise<void> {
    const b = await this.o.sistema.estadoBoot();
    this.boot = b;
    // a versão de agora: a do pacote do app no lugar (U3), senão a da cópia que ligou (o arquivo versao dela), senão a do sistema
    const daCopia = b && ehVersao(b.versao) ? b.versao : this.o.sistema.versao();
    const versao = b?.app?.versao && b.app.situacao !== 'imagem' && maisNova(b.app.versao, daCopia) ? b.app.versao : daCopia;
    const voltou =
      b?.falhou && b.falhou.lado !== b.lado
        ? { de: b.falhou.versao, para: versao }
        : b?.app?.falhou && maisNova(b.app.falhou, versao)
          ? { de: b.app.falhou, para: versao, tipo: 'app' as const }
          : null;
    this.mudar({ versao, voltou });
  }

  /** O Release mais novo que vale instalar (ou `null`: em dia). */
  private escolher(lista: Lancamento[]): Lancamento | null {
    const falhou = this.e.voltou?.de;
    for (const l of lista) {
      if (!maisNova(l.versao, this.e.versao)) return null;
      // a que não ligou não volta (só uma maior que ela)
      if (falhou && !maisNova(l.versao, falhou)) return null;
      if (temArquivo(l, nomeDoManifesto(APP_OS, l.versao)) || temArquivo(l, nomeDoManifestoApp(APP_OS, l.versao))) return l;
    }
    return null;
  }

  private buscarDe(l: Lancamento): Buscar {
    return this.daMidia.get(l) ?? this.o.buscar ?? fetch;
  }

  private async lerMidias(montar: boolean): Promise<Lancamento[]> {
    if (!this.o.midias) return [];
    try {
      const raizes = await this.o.midias(montar);
      const buscar = buscarDaMidia(raizes);
      const lista = await lancamentosDaMidia(raizes, { prefixo: PREFIXO_OS, canal: this.e.canal });
      for (const l of lista) this.daMidia.set(l, buscar);
      return lista;
    } catch {
      return [];
    }
  }

  private async buscar(instalar: boolean, montar = false): Promise<void> {
    if (this.e.situacao === 'baixando' || this.e.situacao === 'aplicando') return;
    this.mudar({ situacao: 'procurando', erro: null });
    if (montar) this.recusadas.clear();
    const nasMidias = (await this.lerMidias(montar)).filter((l) => !this.recusadas.has(l.versao));
    let lista: Lancamento[] = [];
    let semRede: unknown = null;
    try {
      lista = await lancamentos(this.o.buscar ?? fetch, { prefixo: PREFIXO_OS, canal: this.e.canal, api: this.o.api ?? API_GITHUB, agente: 'Ekfrase-Writer-OS' });
      this.falhas = 0;
    } catch (e) {
      this.falhas++;
      semRede = e;
    }
    // a ordenação não troca a ordem das iguais: com a mesma versão nos dois lugares, a da mídia (não baixa nada)
    const l = this.escolher([...nasMidias, ...lista].sort((a, b) => compararVersoes(b.versao, a.versao)));
    // a imagem inteira que espera ligar vale mais que tudo; depois, o app que espera a vez de abrir
    const prontaSistema = this.boot?.novo && this.boot.novo.lado !== this.boot.lado ? this.boot.novo.versao : null;
    // o app novo que já está aberto (em teste, antes de confirmar) não espera a vez: é este
    const a = this.boot?.app;
    const prontaApp = !prontaSistema && a?.novo && !(a.situacao === 'tentando' && a.versao === a.novo) ? a.novo : null;
    // uma maior que a que espera: com a imagem inteira esperando o boot, só outra imagem inteira (o app novo seria da base
    // de antes); senão, só o app ou a imagem pela base
    const nova = l && l.versao !== prontaSistema && l.versao !== prontaApp ? l : null;
    const tipo = !nova ? null : prontaSistema ? (temArquivo(nova, nomeDoManifesto(APP_OS, nova.versao)) ? 'sistema' : null) : await this.qualTipo(nova);
    if (!l || !tipo) {
      this.achada = null;
      if (prontaSistema) this.mudar({ situacao: 'pronta', nova: prontaSistema, tipo: 'sistema', ultimaBusca: Date.now() });
      else if (prontaApp) this.mudar({ situacao: 'pronta', nova: prontaApp, tipo: 'app', ultimaBusca: Date.now() });
      else if (semRede && !nasMidias.length) this.mudar({ situacao: 'erro', erro: montar && this.o.midias ? 'sem-midia' : 'sem-rede', ultimaBusca: Date.now() });
      else this.mudar({ situacao: 'em-dia', nova: null, daMidia: !!semRede, ultimaBusca: Date.now() });
      return;
    }
    this.achada = l;
    this.tipoAchada = tipo;
    this.mudar({ situacao: 'disponivel', nova: l.versao, tipo, daMidia: this.daMidia.has(l), ultimaBusca: Date.now() });
    if (instalar) await this.instalarEsta(l, tipo);
  }

  /** Baixa e aplica; se a da mídia não tem o lacre da Ekfrase, tenta a que há fora dela (a mídia falsa não segura as de verdade). */
  private async instalarEsta(l: Lancamento, tipo: Tipo): Promise<void> {
    await this.baixarEAplicar(l, tipo);
    if (!this.daMidia.has(l) || this.e.situacao !== 'erro' || this.e.erro !== 'lacre') return;
    this.recusadas.add(l.versao);
    const antes = this.estado();
    await this.buscar(this.o.modo() === 'automaticas');
    // sem outra para pôr no lugar, a pessoa precisa saber que a mídia foi recusada
    const depois = this.estado();
    if (depois.situacao === 'em-dia' || (depois.situacao === 'erro' && depois.erro !== 'lacre')) this.mudar({ situacao: 'erro', erro: 'lacre', nova: antes.nova, daMidia: true });
  }

  /**
   * Só o app ou a imagem inteira (U3)? Só o app quando o Release traz o pacote e a base dele (o manifesto, conferido o
   * lacre) é a deste sistema; senão a imagem inteira, se o Release a traz. `null`: nenhum dos dois serve.
   */
  private async qualTipo(l: Lancamento): Promise<Tipo | null> {
    const base = this.o.sistema.base();
    const nome = nomeDoManifestoApp(APP_OS, l.versao);
    if (base && temArquivo(l, nome)) {
      try {
        const buscar = this.buscarDe(l);
        const texto = await baixarTexto(buscar, arquivoDe(l, nome)!.url, { maximo: 65536 });
        const sig = await baixarTexto(buscar, arquivoDe(l, `${nome}.minisig`)!.url, { maximo: 4096 });
        await this.guarda.doLancamento(l, buscar, 'Ekfrase-Writer-OS');
        const m = conferirManifesto(texto, sig, { chaves: [...this.guarda.chaves(), ...(this.o.chaves ?? [])], app: APP_OS, nome: NOME_OS, versao: l.versao, tipo: 'app' });
        if (m.base === base) return 'app';
        this.relatar(`atualizacao app-outra-base ${l.versao}`);
      } catch (e) {
        this.relatar(`atualizacao app-recusado ${l.versao} ${e instanceof ErroManifesto || e instanceof ErroAviso ? e.motivo : e instanceof ErroBaixar ? e.codigo : '-'}`);
      }
    }
    return temArquivo(l, nomeDoManifesto(APP_OS, l.versao)) ? 'sistema' : null;
  }

  private falhar(erro: ErroAtualizacao): void {
    this.mudar({ situacao: 'erro', erro, feito: 0, total: 0 });
  }

  private async baixarEAplicar(l: Lancamento, tipo: Tipo): Promise<void> {
    const raiz = this.o.pasta();
    if (!raiz) return this.falhar('sem-dados');
    const buscar = this.buscarDe(l);
    const daMidia = this.daMidia.has(l);
    // só o app vai para app-<versão>/ (o serviço root procura lá), a imagem para <versão>/
    const subpasta = tipo === 'app' ? `app-${l.versao}` : l.versao;
    const pasta = join(raiz, subpasta);
    this.mudar({ situacao: 'baixando', nova: l.versao, tipo, daMidia, feito: 0, total: 0, erro: null });
    let m: Manifesto;
    try {
      mkdirSync(pasta, { recursive: true });
      // as versões que ficaram de outras vezes saem (cada imagem tem ~560 MB)
      for (const p of readdirSync(raiz)) if (p !== subpasta) rmSync(join(raiz, p), { recursive: true, force: true });
      const nome = tipo === 'app' ? nomeDoManifestoApp(APP_OS, l.versao) : nomeDoManifesto(APP_OS, l.versao);
      const texto = await baixarTexto(buscar, arquivoDe(l, nome)!.url, { maximo: 65536 });
      const sig = await baixarTexto(buscar, arquivoDe(l, `${nome}.minisig`)!.url, { maximo: 4096 });
      // os avisos de chave nova do Release entram antes (o manifesto pode ser de uma chave que um deles anuncia)
      const novas = await this.guarda.doLancamento(l, buscar, 'Ekfrase-Writer-OS');
      if (novas) this.relatar(`atualizacao chaves ${this.guarda.agora().n}`);
      m = conferirManifesto(texto, sig, { chaves: [...this.guarda.chaves(), ...(this.o.chaves ?? [])], app: APP_OS, nome: NOME_OS, versao: l.versao, tipo: tipo === 'app' ? 'app' : 'atualizacao' });
      // o app de outra base não abre neste sistema (o serviço root também confere)
      if (tipo === 'app' && m.base !== this.o.sistema.base()) throw new ErroManifesto('formato', 'base');
      writeFileSync(join(pasta, nome), texto);
      writeFileSync(join(pasta, `${nome}.minisig`), sig);
      // o serviço root confere a cadeia de novo, a partir da gênese dele: os avisos que não vieram com o sistema vão junto
      gravarPastaDeAvisos(pasta, this.guarda.alemDaFabrica());
      const total = m.arquivos.reduce((s, a) => s + a.tamanho, 0);
      let antes = 0;
      this.mudar({ total });
      for (const a of m.arquivos) {
        const destino = join(pasta, a.nome);
        const url = arquivoDe(l, a.nome)?.url;
        if (!url) throw new ErroManifesto('formato', `falta ${a.nome} no Release`);
        // já baixado de outra vez (a casca fechou no meio): só confere
        const pronto = existsSync(destino) && statSync(destino).size === a.tamanho && (await sha256DoArquivo(destino)) === a.sha256;
        if (!pronto) {
          rmSync(destino, { force: true });
          let ultimo = 0;
          const inicio = Date.now();
          this.relatar(`baixar inicio ${a.nome} ${a.tamanho}`);
          // a vigia do download (U2, parte 3): parado 10 s no mesmo passo, diz qual (se nem isto sai, o processo inteiro parou)
          let passo = 'pedir';
          let desde = Date.now();
          let feitoAgora = 0;
          const vigia = setInterval(() => {
            const s = Math.round((Date.now() - desde) / 1000);
            if (s >= 10) this.relatar(`baixar parado ${a.nome} ${passo} ${s}s ${feitoAgora}`);
          }, 10_000);
          (vigia as { unref?: () => void }).unref?.();
          let soma = '';
          try {
            // em produção o download roda num processo à parte: se o processo principal travar (a trava intermitente da
            // writer-os-v0.2.0-teste.7/.8/.10), só o filho é morto e outro recomeça; o `buscar` dos testes fica no processo
            const script = join(__dirname, 'baixador.cjs');
            const emFilho = !this.o.buscar && !daMidia && process.env.EKFRASE_CASCA_SEM_FILHO !== '1' && existsSync(script);
            type Op = Parameters<typeof baixarArquivo>[3];
            const baixar = (op: Op) => (emFilho ? baixarArquivoEmProcesso(script, url, destino, { ...op, reserva: () => baixarArquivo(buscar, url, destino, op) }) : baixarArquivo(buscar, url, destino, op));
            await baixar({
              tamanho: a.tamanho,
              // a mídia tirada no meio não volta sozinha: nada de esperar como se fosse a internet
              ...(daMidia ? { tentativas: 2 } : {}),
              agente: 'Ekfrase-Writer-OS',
              // o que veio desce ao disco a cada 16 MB: os ~560 MB não ficam na memória para descer de uma vez no fim,
              // com o banco dos textos (no mesmo disco) esperando junto (a trava da writer-os-v0.2.0-teste.7)
              gravarACada: GRAVAR_A_CADA,
              aoTentarDeNovo: (n, feito, motivo) => this.relatar(`baixar de-novo ${a.nome} ${n} ${feito} ${motivo.replace(/\s+/g, '_').slice(0, 80)}`),
              aoPasso: (p) => {
                if (p !== passo) desde = Date.now();
                passo = p;
              },
              aoBaixar: (feito) => {
                feitoAgora = feito;
                desde = Date.now();
                // o andamento vai à página a cada 4 MB (não a cada pedaço)
                if (feito - ultimo >= 4 << 20 || feito === a.tamanho) {
                  ultimo = feito;
                  this.mudar({ feito: antes + feito });
                }
              },
            });
            this.relatar(`baixar fim ${a.nome} ${statSync(destino).size} ${Date.now() - inicio}ms`);
            passo = 'conferir';
            desde = Date.now();
            soma = await sha256DoArquivo(destino);
          } finally {
            clearInterval(vigia);
          }
          if (soma !== a.sha256) {
            rmSync(destino, { force: true });
            throw new ErroManifesto('lacre', a.nome);
          }
          this.relatar(`baixar conferido ${a.nome}`);
        } else this.relatar(`baixar ja-estava ${a.nome}`);
        antes += a.tamanho;
        this.mudar({ feito: antes });
      }
    } catch (e) {
      this.relatar(`baixar erro ${e instanceof ErroBaixar ? e.codigo : e instanceof ErroManifesto || e instanceof ErroAviso ? e.motivo : ((e as NodeJS.ErrnoException).code ?? '-')} ${String((e as Error).message ?? e).replace(/\s+/g, '_').slice(0, 120)}`);
      if (e instanceof ErroManifesto || e instanceof ErroAviso) {
        rmSync(pasta, { recursive: true, force: true });
        return this.falhar('lacre');
      }
      if (e instanceof ErroBaixar) return this.falhar(e.codigo === 'sem-espaco' ? 'sem-espaco' : daMidia ? 'midia' : 'sem-rede');
      if ((e as NodeJS.ErrnoException).code === 'ENOSPC') return this.falhar('sem-espaco');
      return this.falhar('falhou');
    }

    // a cópia de reserva, ou o app na partição de boot (o serviço root confere tudo de novo antes de gravar)
    this.mudar({ situacao: 'aplicando', feito: 0, total: 0 });
    const aoPasso = (passo: string, feito: number, total: number) => {
      if (passo === 'copiar') this.mudar({ feito, total });
    };
    const r = tipo === 'app' ? await this.o.sistema.aplicarApp(m.versao, aoPasso) : await this.o.sistema.aplicarAtualizacao(m.versao, aoPasso);
    if (!r.ok) {
      this.relatar(`atualizacao aplicar-erro ${r.erro}`);
      if (r.erro === 'lacre' || r.erro === 'conferir' || r.erro === 'arquivos') rmSync(pasta, { recursive: true, force: true });
      return this.falhar(r.erro === 'pendente' ? 'pendente' : r.erro === 'sem-espaco' ? 'sem-espaco' : r.erro === 'lacre' || r.erro === 'conferir' || r.erro === 'base' ? 'lacre' : 'falhou');
    }
    // já está na partição de boot: o que foi baixado sai da partição de dados
    rmSync(pasta, { recursive: true, force: true });
    this.achada = null;
    await this.lerBoot();
    this.mudar({ situacao: 'pronta', nova: m.versao, tipo, feito: 0, total: 0, erro: null });
  }

  /** Há um app novo pronto para abrir (U3): o `main.ts` reabre o Writer por ele. */
  appPronto(): boolean {
    return this.e.situacao === 'pronta' && this.e.tipo === 'app';
  }
}
