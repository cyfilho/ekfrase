// SPDX-License-Identifier: MPL-2.0

/**
 * O MAKER NO NÚCLEO (X6, parte 1; `docs/ARQUITETURA.md` §12.2): cada mundo é um documento do `@ekfrase/sincronia`
 * (tipo `mundo`), num espaço só dele, que mora no aparelho (o armazém) e anda em envelopes cifrados e assinados pelos
 * caminhos do `@ekfrase/transporte` (a ponte ao vivo, as outras abas). Sem tela e sem o navegador: o que é do navegador
 * (o IndexedDB, a ponte, as travas) chega pelas `Dependencias`, e o teste usa as da memória.
 *
 * - **O ÍNDICE** (`maker-mundos`): o documento só da pessoa com a lista dos mundos (o nome, o espaço, quando nasceu e
 *   mudou, de que mundo da nuvem antiga veio). O id, o espaço e as chaves dele saem das gerações da pessoa (identidade
 *   §14): o aparelho novo o acha sozinho na nuvem.
 * - **AS CHAVES DOS MUNDOS** também saem das gerações (§14): revogar um aparelho abre a época seguinte sozinho, e dois
 *   aparelhos nunca chegam a chaves diferentes para a mesma época.
 * - **UM SINCRONIZADOR POR ESPAÇO ABERTO** (o índice e o mundo aberto), cada um com a sua trava de líder entre as abas
 *   (`<pessoa>:maker:indice`, `<pessoa>:maker:mundo:<id>`): a aba que tem o mundo aberto cuida dele, mesmo que outra aba
 *   cuide de outro mundo.
 * - **APAGAR** marca o mundo no índice (os outros aparelhos o tiram da lista), apaga o espaço na ponte e o documento do
 *   armazém daqui.
 */
import { chaveiroDaPessoa, indiceDaPessoa, type Identidade } from '@ekfrase/identidade';
import { DocStore } from '@ekfrase/maker-doc';
import { Documento, nomeDasAbas, Y, type Armazem, type CanalDeAbas, type ConflitoDeAparelho, type Lider, type Porteiro } from '@ekfrase/sincronia';
import { nomeDoEspaco, novoEspaco, Sincronizador, TransporteAparelho, type EstadoDaRede, type Espaco, type Transporte } from '@ekfrase/transporte';
import { bytesToHex, randomBytes } from '@noble/hashes/utils.js';

/** O tipo do documento de um mundo (o `donoDe` do `ekfrase.app.json`). */
export const TIPO_MUNDO = 'mundo';
export const TIPO_INDICE = 'maker-mundos';

export interface Dependencias {
  readonly pessoa: string;
  /** O par deste aparelho (assina os envelopes). */
  readonly identidade: Identidade;
  /** As gerações da chave de caixa que este aparelho tem (o `geracoesDesteAparelho` do `packages/interface`). */
  readonly geracoes: () => ReadonlyMap<number, Uint8Array>;
  readonly armazem: Armazem;
  readonly porteiro: Porteiro;
  readonly canal: CanalDeAbas | null;
  /** Os caminhos de fora de um sincronizador novo (no navegador, a ponte). */
  readonly caminhos: () => Transporte[];
  /** A trava de líder entre as abas (no navegador, `new Lider(nome)`); `null` = esta aba sozinha. */
  readonly lider: (nome: string) => Lider | null;
  /** Apaga o espaço na nuvem (`docs/apagar`); sem isto, só daqui. */
  readonly apagarEspaco?: (espaco: string) => Promise<boolean>;
  readonly conflitos?: () => readonly ConflitoDeAparelho[];
  readonly agora?: () => number;
  /** Quanto esperar, ao abrir, por um mundo que ainda não chegou a este aparelho (ms). */
  readonly espera?: number;
}

export interface MundoNoIndice {
  readonly id: string;
  readonly nome: string;
  readonly espaco: Espaco;
  readonly criado: number;
  readonly mudou: number;
  /** O documento da nuvem antiga (`documentos/*`) de que este mundo veio; `null` = nasceu no núcleo. */
  readonly nuvem: number | null;
}

export class ErroDoMaker extends Error {
  readonly codigo: 'sem-geracao' | 'nao-existe' | 'nao-chegou';
  constructor(codigo: ErroDoMaker['codigo']) {
    super(`maker: ${codigo}`);
    this.codigo = codigo;
  }
}

interface Ligacao {
  readonly sinc: Sincronizador;
  readonly lider: Lider | null;
  readonly parar: Array<() => void>;
}

interface MundoAberto {
  readonly id: string;
  readonly doc: Documento;
  ligacao: Ligacao | null;
}

const dormir = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/** Um UUID versão 4 sorteado (sem o `crypto.randomUUID`, que a página `http://` da rede local não tem). */
export function uuid4(): string {
  const b = randomBytes(16);
  b[6] = ((b[6] as number) & 0x0f) | 0x40;
  b[8] = ((b[8] as number) & 0x3f) | 0x80;
  const h = bytesToHex(b);
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

const ehEspaco = (x: unknown): x is Espaco =>
  !!x && typeof x === 'object' && typeof (x as Espaco).nome === 'string' && typeof (x as Espaco).sal === 'string';

export class MakerNoNucleo {
  readonly pessoa: string;
  readonly eu: string;
  readonly indice: Documento;
  readonly espacoDoIndice: Espaco;
  readonly #d: Dependencias;
  readonly #agora: () => number;
  #ligacaoDoIndice: Ligacao | null = null;
  #mundo: MundoAberto | null = null;
  #fechado = false;
  readonly #ouvintesDoIndice = new Set<() => void>();
  readonly #ouvintesDaRede = new Set<(e: EstadoDaRede) => void>();

  private constructor(d: Dependencias, indice: Documento, espaco: Espaco) {
    this.#d = d;
    this.pessoa = d.pessoa;
    this.eu = d.identidade.endereco;
    this.indice = indice;
    this.espacoDoIndice = espaco;
    this.#agora = d.agora ?? Date.now;
    indice.y.on('update', () => {
      for (const f of this.#ouvintesDoIndice) f();
    });
  }

  /**
   * Liga o Maker no núcleo: abre o índice (do armazém) e o sincroniza (espera a primeira volta com a nuvem, se esta aba
   * for a líder do índice). Sem a geração 1 (a conta sem chaves de caixa), `sem-geracao`.
   */
  static async ligar(d: Dependencias): Promise<MakerNoNucleo> {
    const g1 = d.geracoes().get(1);
    if (!g1) throw new ErroDoMaker('sem-geracao');
    const { doc, sal } = indiceDaPessoa(g1, 'maker');
    const nome = nomeDoEspaco(d.pessoa, sal);
    if (!nome) throw new ErroDoMaker('sem-geracao');
    const indice = await Documento.abrir({
      id: doc,
      tipo: TIPO_INDICE,
      armazem: d.armazem,
      identidade: d.identidade,
      chaveiro: chaveiroDaPessoa(doc, d.geracoes()),
      porteiro: d.porteiro,
      canal: d.canal,
    });
    const m = new MakerNoNucleo(d, indice, { nome, sal });
    m.#ligacaoDoIndice = await m.#sincronizar('indice', m.espacoDoIndice, indice);
    return m;
  }

  // ---------- o índice ----------

  get #mundos(): Y.Map<Y.Map<unknown>> {
    return this.indice.y.getMap('mundos');
  }

  get #migrados(): Y.Map<string> {
    return this.indice.y.getMap('migrados');
  }

  #ler(id: string, m: Y.Map<unknown>): MundoNoIndice | null {
    const espaco = m.get('espaco');
    if (m.get('apagado') !== undefined || !ehEspaco(espaco) || nomeDoEspaco(this.pessoa, espaco.sal) !== espaco.nome) return null;
    const num = (k: string) => (typeof m.get(k) === 'number' ? (m.get(k) as number) : 0);
    const nuvem = m.get('nuvem');
    return {
      id,
      nome: typeof m.get('nome') === 'string' ? (m.get('nome') as string) : '',
      espaco,
      criado: num('criado'),
      mudou: num('mudou'),
      nuvem: typeof nuvem === 'number' ? nuvem : null,
    };
  }

  /** Um mundo do índice (não apagado), ou `null`. */
  mundo(id: string): MundoNoIndice | null {
    const m = this.#mundos.get(id);
    return m instanceof Y.Map ? this.#ler(id, m) : null;
  }

  /**
   * Os mundos, do que mudou por último ao mais antigo. Dois aparelhos que migraram o mesmo mundo da nuvem antiga ao
   * mesmo tempo (sem se ver) deixam duas entradas: fica a que o `migrados` aponta, e a outra só aparece se mudou depois.
   */
  mundos(): MundoNoIndice[] {
    const saida: MundoNoIndice[] = [];
    for (const [id, m] of this.#mundos.entries()) {
      if (!(m instanceof Y.Map)) continue;
      const w = this.#ler(id, m);
      if (!w) continue;
      const vencedor = w.nuvem !== null ? this.#migrados.get(String(w.nuvem)) : undefined;
      if (vencedor !== undefined && vencedor !== id && w.mudou <= w.criado) continue;
      saida.push(w);
    }
    return saida.sort((a, b) => b.mudou - a.mudou || (a.id < b.id ? -1 : 1));
  }

  /** O mundo que veio do documento `nuvem` da nuvem antiga, se já foi migrado (por este ou por outro aparelho). */
  migrado(nuvem: number): string | null {
    const id = this.#migrados.get(String(nuvem));
    return typeof id === 'string' && this.#mundos.has(id) ? id : null;
  }

  aoMudarIndice(f: () => void): () => void {
    this.#ouvintesDoIndice.add(f);
    return () => void this.#ouvintesDoIndice.delete(f);
  }

  /** O mundo mudou (ou ganhou nome): o índice guarda o nome e a hora, para a lista. */
  tocar(id: string, nome: string): void {
    const m = this.#mundos.get(id);
    if (!(m instanceof Y.Map) || m.get('apagado') !== undefined || !this.indice.podeEscrever) return;
    const limpo = nome.slice(0, 200);
    this.indice.mudar(() => {
      if (m.get('nome') !== limpo) m.set('nome', limpo);
      m.set('mudou', this.#agora());
    });
  }

  // ---------- os mundos ----------

  /**
   * Um mundo novo: entra no índice (num espaço novo) e abre. Quem chama preenche o `y` (o `DocStore.create` ou o
   * `fromSnapshot`) e depois chama `tocar`. `nuvem` = o documento da nuvem antiga de que ele vem (a migração).
   */
  async criarMundo(nuvem: number | null = null): Promise<Documento> {
    const id = uuid4();
    const espaco = novoEspaco(this.pessoa);
    const agora = this.#agora();
    this.indice.mudar(() => {
      const m = new Y.Map<unknown>();
      m.set('nome', '');
      m.set('espaco', { nome: espaco.nome, sal: espaco.sal });
      m.set('criado', agora);
      m.set('mudou', agora);
      m.set('nuvem', nuvem);
      this.#mundos.set(id, m);
      if (nuvem !== null) this.#migrados.set(String(nuvem), id);
    });
    return this.abrirMundo(id, false);
  }

  /**
   * Abre um mundo do índice (fecha o que estava aberto). Liga o sincronizador do espaço dele e, se o mundo ainda não
   * chegou a este aparelho (`esperar`), espera ele chegar da nuvem ou de outra aba; não chegou: `nao-chegou`.
   */
  async abrirMundo(id: string, esperar = true): Promise<Documento> {
    const w = this.mundo(id);
    if (!w) throw new ErroDoMaker('nao-existe');
    await this.fecharMundo();
    const doc = await Documento.abrir({
      id,
      tipo: TIPO_MUNDO,
      armazem: this.#d.armazem,
      identidade: this.#d.identidade,
      chaveiro: chaveiroDaPessoa(id, this.#d.geracoes()),
      porteiro: this.#d.porteiro,
      canal: this.#d.canal,
    });
    const aberto: MundoAberto = { id, doc, ligacao: null };
    this.#mundo = aberto;
    aberto.ligacao = await this.#sincronizar(`mundo:${id}`, w.espaco, doc);
    if (esperar && !DocStore.hasWorld(doc.y)) {
      const chegou = await this.#esperarMundo(doc);
      if (!chegou) {
        if (this.#mundo === aberto) await this.fecharMundo();
        throw new ErroDoMaker('nao-chegou');
      }
    }
    return doc;
  }

  /** O mundo aberto agora (o documento), ou `null`. */
  get aberto(): Documento | null {
    return this.#mundo?.doc ?? null;
  }

  async fecharMundo(): Promise<void> {
    const m = this.#mundo;
    if (!m) return;
    this.#mundo = null;
    await m.doc.fechar().catch(() => undefined);
    await this.#desligar(m.ligacao);
    this.#avisarRede();
  }

  /** Apaga o mundo: sai do índice (em todos os aparelhos), da nuvem e deste armazém. */
  async apagarMundo(id: string): Promise<void> {
    const w = this.mundo(id);
    if (!w) return;
    if (this.#mundo?.id === id) await this.fecharMundo();
    this.indice.mudar(() => {
      const m = this.#mundos.get(id);
      if (m instanceof Y.Map) m.set('apagado', this.#agora());
    });
    await this.indice.descarregar().catch(() => undefined);
    await this.#d.apagarEspaco?.(w.espaco.nome).catch(() => false);
    await this.#d.armazem.apagarDocumento(id).catch(() => undefined);
  }

  // ---------- a rede ----------

  /** O estado da "Rede e aparelhos": o do mundo aberto (ou o do índice, sem mundo). */
  estadoDaRede(): EstadoDaRede | null {
    return (this.#mundo?.ligacao ?? this.#ligacaoDoIndice)?.sinc.estado() ?? null;
  }

  aoMudarRede(f: (e: EstadoDaRede) => void): () => void {
    this.#ouvintesDaRede.add(f);
    return () => void this.#ouvintesDaRede.delete(f);
  }

  /** O app mostrou certificados novos ao porteiro: os avisos olham de novo. */
  olharAvisos(): void {
    void this.#ligacaoDoIndice?.sinc.olharAvisos();
    void this.#mundo?.ligacao?.sinc.olharAvisos();
  }

  /**
   * Uma volta inteira com a nuvem agora, para o mundo aberto (a troca "o que eu tenho": manda tudo o que falta lá). A
   * migração espera por ela antes de passar ao mundo seguinte. Sem efeito se outra aba cuida deste mundo.
   */
  async sincronizarAgora(): Promise<void> {
    const m = this.#mundo;
    const w = m ? this.mundo(m.id) : null;
    if (!m?.ligacao || !w) return;
    await m.doc.descarregar().catch(() => undefined);
    await m.ligacao.sinc.abrirEspaco(w.espaco.nome, async () => [m.id], w.espaco.sal);
  }

  /**
   * A troca "o que eu tenho" de novo, no índice e no mundo aberto. Para depois que o porteiro aprendeu um aparelho novo
   * da pessoa: o que veio dele antes foi recusado (`desconhecido`), e a troca acha a falta e lê de novo.
   */
  async trocarDeNovo(): Promise<void> {
    const l = this.#ligacaoDoIndice;
    if (l) await l.sinc.abrirEspaco(this.espacoDoIndice.nome, async () => [this.indice.id], this.espacoDoIndice.sal);
    await this.sincronizarAgora();
  }

  /** Grava agora o que estava esperando (sair da página, Ctrl+S). */
  async descarregar(): Promise<void> {
    await Promise.all([this.indice.descarregar(), this.#mundo?.doc.descarregar()].map((p) => p?.catch(() => undefined)));
  }

  async fechar(): Promise<void> {
    if (this.#fechado) return;
    this.#fechado = true;
    await this.fecharMundo();
    await this.indice.fechar().catch(() => undefined);
    await this.#desligar(this.#ligacaoDoIndice);
    this.#ligacaoDoIndice = null;
    this.#ouvintesDoIndice.clear();
    this.#ouvintesDaRede.clear();
  }

  // ---------- por dentro ----------

  #avisarRede(): void {
    const e = this.estadoDaRede();
    if (e) for (const f of this.#ouvintesDaRede) f(e);
  }

  /**
   * O sincronizador de um espaço com um documento só. Se esta aba ganha a trava (em até 1,5 s), espera a primeira volta
   * com a nuvem (a troca e a leitura); se outra aba a tem, aquela cuida e o que chega vem pelo canal.
   */
  async #sincronizar(nome: string, espaco: Espaco, doc: Documento): Promise<Ligacao> {
    const lider = this.#d.lider(`${nomeDasAbas(this.pessoa)}:maker:${nome}`);
    const sinc = new Sincronizador({
      armazem: this.#d.armazem,
      abrir: async (id, esp) => (id === doc.id && esp === espaco.nome ? doc : null),
      transportes: this.#d.caminhos(),
      aparelho: new TransporteAparelho(this.#d.canal),
      lider,
      ...(this.#d.conflitos ? { conflitos: this.#d.conflitos } : {}),
    });
    const parar = [sinc.vigiar(doc), sinc.aoMudar(() => this.#avisarRede())];
    if (lider && !lider.ehLider) await Promise.race([lider.quandoLider(), dormir(1500)]);
    await sinc.abrirEspaco(espaco.nome, async () => [doc.id], espaco.sal);
    return { sinc, lider, parar };
  }

  async #desligar(l: Ligacao | null): Promise<void> {
    if (!l) return;
    for (const f of l.parar) f();
    await l.sinc.fechar().catch(() => undefined);
    l.lider?.soltar();
  }

  /** Espera o mundo aparecer no Y.Doc (da nuvem, de outra aba). */
  #esperarMundo(doc: Documento): Promise<boolean> {
    if (DocStore.hasWorld(doc.y)) return Promise.resolve(true);
    return new Promise((resolve) => {
      const ver = () => {
        if (!DocStore.hasWorld(doc.y)) return;
        clearTimeout(relogio);
        doc.y.off('update', ver);
        resolve(true);
      };
      const relogio = setTimeout(() => {
        doc.y.off('update', ver);
        resolve(DocStore.hasWorld(doc.y));
      }, this.#d.espera ?? 20_000);
      doc.y.on('update', ver);
    });
  }
}

