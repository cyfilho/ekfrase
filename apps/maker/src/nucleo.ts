// SPDX-License-Identifier: MPL-2.0

/**
 * O MAKER NO NÚCLEO (X6; `docs/ARQUITETURA.md` §12.2): cada mundo é um documento do `@ekfrase/sincronia` (tipo
 * `mundo`), num espaço só dele, que mora no aparelho (o armazém) e anda em envelopes cifrados e assinados pelos caminhos
 * do `@ekfrase/transporte` (a ponte ao vivo, as outras abas). Sem tela e sem o navegador: o que é do navegador (o
 * IndexedDB, a ponte, as travas) chega pelas `Dependencias`, e o teste usa as da memória.
 *
 * - **O ÍNDICE** (`maker-mundos`): o documento só da pessoa com a lista dos mundos (o nome, o espaço, o dono, quando
 *   nasceu e mudou, de que mundo da nuvem antiga veio). O id, o espaço e as chaves dele saem das gerações da pessoa
 *   (identidade §14): o aparelho novo o acha sozinho na nuvem. Os mundos dos outros (X6b) ficam nele com o `dono`.
 * - **AS CHAVES DOS MUNDOS** saem das gerações (§14) enquanto o mundo é só da pessoa; compartilhado, da lista de membros
 *   (`docs/protocolo/membros/`): o dono refaz as épocas pelas gerações, quem entrou recebe cada época numa caixa.
 * - **O PORTEIRO DE CADA MUNDO** (X6b) é o `PorteiroDoEspaco` com a lista (`GET docs/membros`, guardada no navegador para
 *   abrir sem internet): só valem os aparelhos das pessoas da lista. Um aparelho desconhecido faz ler a lista de novo
 *   (no máximo a cada 10 s) e a troca "o que eu tenho" refaz o que foi recusado.
 * - **UM SINCRONIZADOR POR ESPAÇO ABERTO** (o índice e o mundo aberto), cada um com a sua trava de líder entre as abas
 *   (`<pessoa>:maker:indice`, `<pessoa>:maker:mundo:<id>`).
 * - **COMPARTILHAR** (só o dono): a entrada `dono` na primeira vez, os convites por link (editor ou leitor, 1 ou 7 dias),
 *   cancelar, mudar o papel, tirar alguém (a época nova, entregue só a quem fica, e uma base nela). Ao abrir, o dono
 *   completa as chaves de quem não tem a época de agora e abre uma época nova se revogou um aparelho dele.
 * - **APAGAR** o próprio mundo o marca no índice, apaga o espaço na ponte e o documento do armazém daqui; o mundo dos
 *   outros só sai do índice e deste aparelho.
 */
import {
  Chaveiro,
  chaveDoDono,
  chaveiroDaPessoa,
  conferirCertificado,
  conferirDeclaracaoDeCaixa,
  epocaSeguinte,
  geracaoDaEpoca,
  indiceDaPessoa,
  paraBase64url,
  publicaDaGeracao,
  publicasParaJson,
  type ChaveDeDocumento,
  type ChavesPublicasJson,
  type Identidade,
} from '@ekfrase/identidade';
import { DocStore } from '@ekfrase/maker-doc';
import {
  chaveiroDoEspaco,
  codigoDoSegredo,
  Documento,
  entregarEpoca,
  entregarParaMim,
  escreverLink,
  lerEntrada,
  lerLink,
  lerRegistro,
  membrosSemAChave,
  montarEntrada,
  nomeDasAbas,
  nomeDoEspacoDe,
  novoSegredoDeConvite,
  PorteiroDoEspaco,
  preencherChaveiro,
  refazerBaseSeRevogado,
  Y,
  type AcaoDeMembros,
  type AparelhoDoPorteiro,
  type Armazem,
  type CamposDaEntrada,
  type CanalDeAbas,
  type ConflitoDeAparelho,
  type EntradaDeMembros,
  type Entrega,
  type EstadoDosMembros,
  type Lider,
  type Papel,
  type Porteiro,
} from '@ekfrase/sincronia';
import { esperarBaixar, nomeDoEspaco, novoEspaco, Sincronizador, TransporteAparelho, type EstadoDaRede, type Espaco, type Resumo, type Transporte } from '@ekfrase/transporte';
import { bytesToHex, randomBytes } from '@noble/hashes/utils.js';

/** O tipo do documento de um mundo (o `donoDe` do `ekfrase.app.json`). */
export const TIPO_MUNDO = 'mundo';
export const TIPO_INDICE = 'maker-mundos';
/** Os dias que um convite pode valer. */
export const DIAS_DO_CONVITE = [1, 7] as const;
const DIA = 86_400_000;

/** O que a ponte diz da lista de um espaço (`GET docs/membros`). */
export interface ListaDaPonte {
  readonly registro: readonly unknown[];
  readonly aparelhos: readonly { readonly certificado: unknown; readonly revogacao: unknown }[];
  readonly declaracoes: readonly unknown[];
  /** O endereço da pessoa → o nome da conta dela. */
  readonly nomes: Readonly<Record<string, string>>;
}

/** O que a ponte diz de um convite (`POST docs/convite`). */
export interface ConviteDaPonte {
  readonly dono: unknown;
  readonly convite: unknown;
  readonly ultimo: { readonly n: number; readonly id: string };
  /** O nome da conta dona. */
  readonly nome: string;
  /** O papel desta conta no espaço, se já é membro. */
  readonly membro: string | null;
}

/** As rotas da lista de membros (no navegador, a ponte; no teste, a memória). */
export interface PonteDosMembros {
  /** A lista; `'fora'` = esta conta não é membro (ou o espaço ainda não existe lá); `null` = sem resposta. */
  listar(espaco: string): Promise<ListaDaPonte | 'fora' | null>;
  /** A entrada seguinte; o erro é o código da ponte (`ordem`: outro escreveu antes; `rede`: sem resposta). */
  escrever(espaco: string, entrada: EntradaDeMembros): Promise<{ readonly ok: true } | { readonly ok: false; readonly erro: string }>;
  /** O convite que ainda vale (`null` = não vale, ou sem resposta). */
  convite(espaco: string, n: number, segredo: string): Promise<ConviteDaPonte | null>;
}

/** Onde guardar a lista de cada espaço para abrir sem internet (no navegador, o `localStorage`). */
export interface Guardado {
  ler(chave: string): string | null;
  gravar(chave: string, valor: string | null): void;
}

export interface Dependencias {
  readonly pessoa: string;
  /** As públicas da pessoa (vão na entrada `dono` e no `aceita`). */
  readonly publicas: ChavesPublicasJson;
  /** O par deste aparelho (assina os envelopes e as entradas da lista). */
  readonly identidade: Identidade;
  /** O certificado deste aparelho (vai dentro de cada entrada da lista). */
  readonly certificado: unknown;
  /** As gerações da chave de caixa que este aparelho tem (o `geracoesDesteAparelho` do `packages/interface`). */
  readonly geracoes: () => ReadonlyMap<number, Uint8Array>;
  readonly armazem: Armazem;
  /** O porteiro da conta: os aparelhos da própria pessoa (o índice usa este; os mundos, o da lista). */
  readonly porteiro: Porteiro;
  readonly canal: CanalDeAbas | null;
  /** Os caminhos de fora de um sincronizador novo (no navegador, a ponte). */
  readonly caminhos: () => Transporte[];
  /** A trava de líder entre as abas (no navegador, `new Lider(nome)`); `null` = esta aba sozinha. */
  readonly lider: (nome: string) => Lider | null;
  /** Apaga o espaço na nuvem (`docs/apagar`); sem isto, só daqui. */
  readonly apagarEspaco?: (espaco: string) => Promise<boolean>;
  /** A lista de membros (X6b); sem isto, nada de compartilhar. */
  readonly membros?: PonteDosMembros;
  readonly guardado?: Guardado;
  /** O que a nuvem tem de um espaço (a `docs/fronteira`); `null` = a ponte não respondeu. Sem isto (só no aparelho), nada a esperar. */
  readonly nuvem?: (espaco: Espaco) => Promise<Resumo | null>;
  /** Quanto esperar a nuvem antes da base depois da revogação (ms; 10 s). Sem ficar em dia, a base fica para depois (RA-5/S1). */
  readonly esperaDaNuvem?: number;
  readonly conflitos?: () => readonly ConflitoDeAparelho[];
  readonly agora?: () => number;
  /** Quanto esperar, ao abrir, por um mundo que ainda não chegou a este aparelho (ms). */
  readonly espera?: number;
  /** O intervalo mínimo entre duas leituras da lista por um aparelho desconhecido (ms; 10 s). */
  readonly intervaloDaLista?: number;
  /** De quanto em quanto tempo ler a lista de um mundo compartilhado aberto (ms; 60 s; 0 = nunca sozinho). */
  readonly vigiarLista?: number;
}

export interface MundoNoIndice {
  readonly id: string;
  readonly nome: string;
  readonly espaco: Espaco;
  readonly criado: number;
  readonly mudou: number;
  /** O documento da nuvem antiga (`documentos/*`) de que este mundo veio; `null` = nasceu no núcleo. */
  readonly nuvem: number | null;
  /** O endereço da pessoa dona (a própria pessoa, nos mundos dela). */
  readonly dono: string;
  /** O nome da conta dona, nos mundos dos outros (o que o convite disse). */
  readonly donoNome: string | null;
}

/** Quem está num mundo e os convites abertos (a tela "Compartilhar"). */
export interface MembrosDoMundo {
  readonly id: string;
  readonly dono: string;
  readonly souDono: boolean;
  /** O papel desta pessoa no mundo (`null` = não é mais). */
  readonly papel: Papel | null;
  /** A lista já tem a entrada `dono` (o mundo foi compartilhado). */
  readonly compartilhado: boolean;
  /** Esta pessoa foi tirada do mundo (o que já viu fica com ela). */
  readonly fora: boolean;
  /** O dono primeiro, depois os membros pela ordem de entrada. */
  readonly membros: readonly { readonly endereco: string; readonly nome: string; readonly papel: Papel }[];
  readonly convites: readonly { readonly n: number; readonly papel: Papel; readonly ate: number }[];
}

export class ErroDoMaker extends Error {
  readonly codigo:
    | 'sem-geracao'
    | 'nao-existe'
    | 'nao-chegou'
    /** sem a ponte da lista, ou ela não respondeu */
    | 'sem-rede'
    /** só o dono muda a lista */
    | 'so-dono'
    /** o link não é um convite */
    | 'link'
    /** o convite não vale (usado, cancelado, vencido) ou não confere */
    | 'convite'
    /** o convite é para um mundo da própria pessoa */
    | 'proprio'
    /** a ponte recusou a entrada */
    | 'recusado';
  constructor(codigo: ErroDoMaker['codigo']) {
    super(`maker: ${codigo}`);
    this.codigo = codigo;
  }
}

interface Ligacao {
  readonly sinc: Sincronizador;
  /** Os caminhos de fora deste sincronizador (os cursores: pela ponte, a nuvem com conta). */
  readonly transportes: readonly Transporte[];
  readonly lider: Lider | null;
  readonly parar: Array<() => void>;
}

interface MundoAberto {
  readonly id: string;
  readonly dono: string;
  readonly espaco: Espaco;
  readonly chaveiro: Chaveiro;
  porteiro: PorteiroDoMundo;
  doc: Documento | null;
  ligacao: Ligacao | null;
  lista: ListaDaPonte | null;
  estado: EstadoDosMembros | null;
  fora: boolean;
  ultimaBusca: number;
  buscando: Promise<void> | null;
  vigia: ReturnType<typeof setInterval> | null;
  /** A base depois da revogação ao abrir (RA-5/S1; depois do `#completar` do dono, para sair na época nova). */
  revogacao: Promise<boolean> | null;
}

const dormir = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
const ENDERECO = /^[0-9a-f]{32}$/;
const LISTA = 'ekfrase.maker.membros.';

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

const ehObjeto = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x);

/** A lista que veio da ponte (ou do guardado) com a forma certa; `null` se não. O conteúdo é conferido depois. */
export function lerListaDaPonte(x: unknown): ListaDaPonte | null {
  if (!ehObjeto(x) || !Array.isArray(x['registro']) || !Array.isArray(x['aparelhos']) || !Array.isArray(x['declaracoes'])) return null;
  const aparelhos = (x['aparelhos'] as unknown[]).filter(ehObjeto).map((a) => ({ certificado: a['certificado'], revogacao: a['revogacao'] ?? null }));
  const nomes: Record<string, string> = {};
  if (ehObjeto(x['nomes'])) for (const [k, v] of Object.entries(x['nomes'])) if (ENDERECO.test(k) && typeof v === 'string') nomes[k] = v.slice(0, 60);
  return { registro: x['registro'] as unknown[], aparelhos, declaracoes: x['declaracoes'] as unknown[], nomes };
}

/** A maior geração que este aparelho tem (0 = nenhuma). */
function geracaoMaisNova(g: ReadonlyMap<number, Uint8Array>): number {
  let m = 0;
  for (const k of g.keys()) if (k > m) m = k;
  return m;
}

/**
 * O porteiro de um mundo aberto: o `PorteiroDoEspaco` com a lista (os aparelhos das pessoas dela) e, para os aparelhos da
 * própria pessoa, o porteiro da conta (que sabe dos aparelhos novos e das revogações dela antes da lista). Um aparelho
 * que nenhum dos dois conhece faz ler a lista de novo (`aoDesconhecido`).
 */
class PorteiroDoMundo implements Porteiro {
  readonly espaco: PorteiroDoEspaco;
  readonly #conta: Porteiro;
  readonly #eu: string;
  readonly #dono: string;
  readonly #aoDesconhecido: () => void;

  constructor(conta: Porteiro, eu: string, dono: string, aoDesconhecido: () => void) {
    this.espaco = new PorteiroDoEspaco(dono);
    this.#conta = conta;
    this.#eu = eu;
    this.#dono = dono;
    this.#aoDesconhecido = aoDesconhecido;
  }

  #souDaLista(): boolean {
    const s = this.espaco.estado;
    return this.#eu === this.#dono || (!!s && (s.membros.has(this.#eu) || s.saidas.has(this.#eu)));
  }

  aparelho(endereco: string): AparelhoDoPorteiro {
    const a = this.espaco.aparelho(endereco);
    if (a.ok || a.erro !== 'desconhecido') return a;
    const c = this.#conta.aparelho(endereco);
    if (c.ok && c.pessoa === this.#eu && this.#souDaLista()) return c;
    if (!c.ok && c.erro === 'revogado') return c;
    this.#aoDesconhecido();
    return a;
  }

  papel(pessoa: string, doc: string, epoca?: number): Papel | null {
    return this.espaco.papel(pessoa, doc, epoca);
  }
}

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
  readonly #ouvintesDosMembros = new Set<() => void>();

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
    void m.#baseSeRevogado(indice, m.espacoDoIndice, d.porteiro);
    return m;
  }

  /**
   * A base depois da revogação (RA-5/S1): o índice e o mundo aberto, se têm envelopes de um aparelho revogado, depois de
   * baixar o que a nuvem tem deles, ganham uma base deste aparelho, uma vez por revogação (`refazerBaseSeRevogado`); sem
   * ela, o aparelho novo recusa o que o revogado escreveu e não lê nada do que veio depois. Roda sozinho ao ligar e ao
   * abrir um mundo; isto espera essas vezes e confere de novo. Devolve quantas bases fez.
   */
  async conferirRevogacoes(): Promise<number> {
    const m = this.#mundo;
    const feitas = await Promise.all([
      this.#baseSeRevogado(this.indice, this.espacoDoIndice, this.#d.porteiro),
      m?.doc ? (m.revogacao ?? Promise.resolve(false)).then(async (a) => (await this.#baseSeRevogado(m.doc!, m.espaco, m.porteiro)) || a) : false,
    ]);
    return feitas.filter(Boolean).length;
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
    const d = m.get('dono');
    const dono = typeof d === 'string' && ENDERECO.test(d) ? d : this.pessoa;
    if (m.get('apagado') !== undefined || !ehEspaco(espaco) || nomeDoEspaco(dono, espaco.sal) !== espaco.nome) return null;
    const num = (k: string) => (typeof m.get(k) === 'number' ? (m.get(k) as number) : 0);
    const nuvem = m.get('nuvem');
    const donoNome = m.get('donoNome');
    return {
      id,
      nome: typeof m.get('nome') === 'string' ? (m.get('nome') as string) : '',
      espaco,
      criado: num('criado'),
      mudou: num('mudou'),
      nuvem: typeof nuvem === 'number' ? nuvem : null,
      dono,
      donoNome: dono !== this.pessoa && typeof donoNome === 'string' ? donoNome.slice(0, 60) : null,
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
   * Abre um mundo do índice (fecha o que estava aberto). Lê a lista de membros (a guardada e a da ponte), liga o
   * sincronizador do espaço dele e, se o mundo ainda não chegou a este aparelho (`esperar`), espera ele chegar da nuvem
   * ou de outra aba; não chegou: `nao-chegou`.
   */
  async abrirMundo(id: string, esperar = true): Promise<Documento> {
    const w = this.mundo(id);
    if (!w) throw new ErroDoMaker('nao-existe');
    await this.fecharMundo();
    const meu = w.dono === this.pessoa;
    const m: MundoAberto = {
      id,
      dono: w.dono,
      espaco: w.espaco,
      chaveiro: meu ? chaveiroDoEspaco(id, null, this.pessoa, this.#d.geracoes()) : new Chaveiro(id),
      porteiro: null as unknown as PorteiroDoMundo,
      doc: null,
      ligacao: null,
      lista: null,
      estado: null,
      fora: false,
      ultimaBusca: 0,
      buscando: null,
      vigia: null,
      revogacao: null,
    };
    m.porteiro = new PorteiroDoMundo(this.#d.porteiro, this.pessoa, w.dono, () => this.#desconhecido(m));
    const guardada = lerListaDaPonte(this.#lerGuardado(w.espaco.nome));
    if (guardada) this.#usarLista(m, guardada);
    await this.#carregarLista(m);
    const doc = await Documento.abrir({
      id,
      tipo: TIPO_MUNDO,
      armazem: this.#d.armazem,
      identidade: this.#d.identidade,
      chaveiro: m.chaveiro,
      porteiro: m.porteiro,
      canal: this.#d.canal,
    });
    m.doc = doc;
    this.#mundo = m;
    m.ligacao = await this.#sincronizar(`mundo:${id}`, w.espaco, doc);
    const vigiar = this.#d.vigiarLista ?? 60_000;
    if (vigiar > 0 && this.#d.membros) m.vigia = setInterval(() => void this.#atualizar(m), vigiar);
    const completou = meu ? this.#completar(m).catch(() => undefined) : Promise.resolve();
    m.revogacao = completou.then(() => this.#baseSeRevogado(doc, w.espaco, m.porteiro));
    if (esperar && !DocStore.hasWorld(doc.y)) {
      const chegou = await this.#esperarMundo(doc);
      if (!chegou) {
        if (this.#mundo === m) await this.fecharMundo();
        throw new ErroDoMaker('nao-chegou');
      }
    }
    this.#avisarMembros();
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
    if (m.vigia) clearInterval(m.vigia);
    await m.doc?.fechar().catch(() => undefined);
    await this.#desligar(m.ligacao);
    this.#avisarRede();
    this.#avisarMembros();
  }

  /**
   * Apaga o mundo deste aparelho e do índice (em todos os aparelhos da pessoa). O próprio sai também da nuvem; o de outra
   * pessoa continua lá (só sai da lista desta).
   */
  async apagarMundo(id: string): Promise<void> {
    const w = this.mundo(id);
    if (!w) return;
    if (this.#mundo?.id === id) await this.fecharMundo();
    this.indice.mudar(() => {
      const m = this.#mundos.get(id);
      if (m instanceof Y.Map) m.set('apagado', this.#agora());
    });
    await this.indice.descarregar().catch(() => undefined);
    if (w.dono === this.pessoa) await this.#d.apagarEspaco?.(w.espaco.nome).catch(() => false);
    this.#d.guardado?.gravar(LISTA + w.espaco.nome, null);
    await this.#d.armazem.apagarDocumento(id).catch(() => undefined);
  }

  // ---------- compartilhar (X6b) ----------

  /** Quem está no mundo aberto e os convites abertos; `null` sem mundo aberto. */
  membrosDoAberto(): MembrosDoMundo | null {
    const m = this.#mundo;
    if (!m) return null;
    const s = m.estado;
    const nomes = m.lista?.nomes ?? {};
    const agora = this.#agora();
    const membros: { endereco: string; nome: string; papel: Papel }[] = [{ endereco: m.dono, nome: nomes[m.dono] ?? '', papel: 'dono' }];
    if (s) for (const x of [...s.membros.values()].sort((a, b) => a.n - b.n)) membros.push({ endereco: x.endereco, nome: nomes[x.endereco] ?? '', papel: x.papel });
    const convites = s ? [...s.convites.values()].filter((c) => !c.usado && !c.cancelado && c.ate >= agora).map((c) => ({ n: c.n, papel: c.papel, ate: c.ate })) : [];
    return { id: m.id, dono: m.dono, souDono: m.dono === this.pessoa, papel: m.doc?.papel ?? null, compartilhado: !!s, fora: m.fora, membros, convites };
  }

  /**
   * Por onde o mundo aberto anda, para os cursores (a nota do RA-4/B1): `nuvem` se um dos caminhos é a ponte (a nuvem com
   * conta, onde a lista assinada diz o nome de cada um); `local` se só há caminhos sem nuvem (a rede local, o par), onde
   * só o nome do aparelho aparece. Sem mundo aberto, `nuvem`.
   */
  modoDosCursores(): 'nuvem' | 'local' {
    const t = this.#mundo?.ligacao?.transportes;
    return !t || t.some((x) => x.id === 'ponte') ? 'nuvem' : 'local';
  }

  /** De quem é um aparelho no mundo aberto (o porteiro dele) e o nome dessa pessoa na lista (`''` se a lista não tem). */
  identidadeDoAparelho(aparelho: string): { readonly pessoa: string; readonly nome: string } | null {
    const m = this.#mundo;
    if (!m) return null;
    const ap = m.porteiro.aparelho(aparelho);
    if (!ap.ok) return null;
    return { pessoa: ap.pessoa, nome: m.lista?.nomes[ap.pessoa] ?? '' };
  }

  aoMudarMembros(f: () => void): () => void {
    this.#ouvintesDosMembros.add(f);
    return () => void this.#ouvintesDosMembros.delete(f);
  }

  /** Lê a lista do mundo aberto de novo (a tela "Compartilhar" abriu, a página voltou a ficar à vista). */
  async atualizarMembros(): Promise<void> {
    const m = this.#mundo;
    if (m) await this.#atualizar(m);
  }

  /**
   * Um convite para o mundo aberto (só o dono): na primeira vez, a entrada `dono`. Devolve o que vai depois do `#` do
   * link (o espaço, o convite, o segredo e as chaves de todas as épocas que o dono tem).
   */
  async convidar(papel: 'editor' | 'leitor', dias: (typeof DIAS_DO_CONVITE)[number]): Promise<string> {
    const m = this.#doDono();
    if (!m.estado) {
      const r = await this.#escrever(m, 'dono', () => (m.estado ? null : { pessoa: this.#d.publicas, papel: 'dono', sal: m.espaco.sal, epoca: m.chaveiro.atual()?.epoca ?? 0 }));
      if (r !== 'ok') throw new ErroDoMaker(r === 'rede' ? 'sem-rede' : 'recusado');
    }
    const { segredo, codigo } = novoSegredoDeConvite();
    const ate = this.#agora() + dias * DIA;
    const r = await this.#escrever(m, 'convite', () => ({ papel, codigo, ate }));
    if (r !== 'ok') throw new ErroDoMaker(r === 'rede' ? 'sem-rede' : 'recusado');
    const c = [...(m.estado?.convites.values() ?? [])].find((x) => x.codigo === codigo);
    if (!c) throw new ErroDoMaker('recusado');
    const chaves = m.chaveiro.epocas().slice(-64).map((e) => m.chaveiro.daEpoca(e) as ChaveDeDocumento);
    return escreverLink({ espaco: m.espaco.nome, n: c.n, segredo, doc: m.id, chaves });
  }

  /** O convite `n` não vale mais (só o dono). */
  async cancelarConvite(n: number): Promise<void> {
    const m = this.#doDono();
    const r = await this.#escrever(m, 'cancela', () => {
      const c = m.estado?.convites.get(n);
      return c && !c.usado && !c.cancelado ? { alvo: n } : null;
    });
    if (r !== 'ok') throw new ErroDoMaker(r === 'rede' ? 'sem-rede' : 'recusado');
  }

  /** Muda o papel de um membro (só o dono). */
  async mudarPapel(pessoa: string, papel: 'editor' | 'leitor'): Promise<void> {
    const m = this.#doDono();
    const r = await this.#escrever(m, 'papel', () => {
      const x = m.estado?.membros.get(pessoa);
      return x && x.papel !== papel ? { pessoa: publicasParaJson(x.publicas), papel, chaves: [] } : null;
    });
    if (r !== 'ok') throw new ErroDoMaker(r === 'rede' ? 'sem-rede' : 'recusado');
  }

  /**
   * Tira alguém do mundo aberto (só o dono): a época nova (a da geração mais nova deste aparelho), entregue só a quem fica,
   * e uma base nela. O que a pessoa já viu fica com ela.
   */
  async tirar(pessoa: string): Promise<void> {
    const m = this.#doDono();
    const r = await this.#escrever(m, 'sai', () => {
      const s = m.estado;
      const alvo = s?.membros.get(pessoa);
      if (!s || !alvo) return null;
      const ger = this.#d.geracoes();
      const g = geracaoMaisNova(ger);
      const nova = epocaSeguinte(s.atual, g);
      if (nova === null) throw new ErroDoMaker('sem-geracao');
      const chave = chaveDoDono(ger.get(g) as Uint8Array, m.id, nova);
      const ficam = [...s.membros.keys()].filter((p) => p !== pessoa);
      return { pessoa: publicasParaJson(alvo.publicas), epoca: nova, chaves: this.#entregas(m, chave, ficam) };
    });
    if (r !== 'ok') throw new ErroDoMaker(r === 'rede' ? 'sem-rede' : 'recusado');
    // a época nova já está no chaveiro (o #usarLista a refez): uma base nela, para quem fica ler sem a história de antes
    if (m.doc && !m.doc.y.isDestroyed) await m.doc.fazerBase().catch(() => undefined);
  }

  /**
   * Entra num mundo de outra pessoa pelo que veio depois do `#` do link: pergunta à ponte pelo convite, confere a entrada
   * do dono e a do convite, assina o `aceita` com as chaves do link refechadas para a geração mais nova desta pessoa e põe
   * o mundo no índice. Devolve o id do mundo (para abrir).
   */
  async aceitarConvite(texto: string): Promise<string> {
    const p = this.#d.membros;
    if (!p) throw new ErroDoMaker('sem-rede');
    const l = lerLink(texto);
    if (!l) throw new ErroDoMaker('link');
    const segredo = paraBase64url(l.segredo);
    let r = await p.convite(l.espaco, l.n, segredo).catch(() => null);
    if (!r) throw new ErroDoMaker('convite');
    const d = lerEntrada(r.dono);
    const c = lerEntrada(r.convite);
    if (!d.ok || !c.ok) throw new ErroDoMaker('convite');
    const de = d.e;
    const ce = c.e;
    const confere =
      de.acao === 'dono' &&
      de.espaco === l.espaco &&
      nomeDoEspacoDe(d.autor, de.sal as string) === l.espaco &&
      ce.acao === 'convite' &&
      ce.espaco === l.espaco &&
      ce.n === l.n &&
      c.autor === d.autor &&
      ce.codigo === codigoDoSegredo(l.segredo);
    if (!confere) throw new ErroDoMaker('convite');
    if (d.autor === this.pessoa) throw new ErroDoMaker('proprio');
    const ja = this.mundo(l.doc);
    if (ja && (ja.dono !== d.autor || ja.espaco.nome !== l.espaco)) throw new ErroDoMaker('convite');
    for (let i = 0; r.membro === null; i++) {
      const ger = this.#d.geracoes();
      const g = geracaoMaisNova(ger);
      const publica = g > 0 ? publicaDaGeracao(ger.get(g) as Uint8Array) : null;
      if (!publica) throw new ErroDoMaker('sem-geracao');
      const ultimo = r.ultimo;
      if (!ultimo || !Number.isSafeInteger(ultimo.n) || typeof ultimo.id !== 'string') throw new ErroDoMaker('convite');
      const e = montarEntrada(
        { identidade: this.#d.identidade, certificado: this.#d.certificado },
        l.espaco,
        ultimo,
        'aceita',
        { pessoa: this.#d.publicas, papel: ce.papel as Papel, alvo: l.n, segredo, chaves: l.chaves.map((k) => entregarParaMim(k, this.pessoa, g, publica)) },
        this.#agora(),
      );
      const w = await p.escrever(l.espaco, e).catch(() => ({ ok: false as const, erro: 'rede' }));
      if (w.ok) break;
      if (w.erro !== 'ordem' || i >= 2) throw new ErroDoMaker(w.erro === 'rede' ? 'sem-rede' : 'recusado');
      r = await p.convite(l.espaco, l.n, segredo).catch(() => null);
      if (!r) throw new ErroDoMaker('convite');
    }
    if (!ja) {
      const agora = this.#agora();
      this.indice.mudar(() => {
        const m = new Y.Map<unknown>();
        m.set('nome', '');
        m.set('espaco', { nome: l.espaco, sal: de.sal as string });
        m.set('criado', agora);
        m.set('mudou', agora);
        m.set('nuvem', null);
        m.set('dono', d.autor);
        m.set('donoNome', (r as ConviteDaPonte).nome.slice(0, 60));
        this.#mundos.set(l.doc, m);
      });
      await this.indice.descarregar().catch(() => undefined);
    }
    return l.doc;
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
    if (!m?.ligacao || !m.doc) return;
    await m.doc.descarregar().catch(() => undefined);
    await m.ligacao.sinc.abrirEspaco(m.espaco.nome, async () => [m.id], m.espaco.sal);
  }

  /**
   * A troca "o que eu tenho" de novo, no índice e no mundo aberto. Para depois que o porteiro aprendeu um aparelho novo
   * (da pessoa ou da lista) ou o chaveiro ganhou uma época: o que veio antes foi recusado, e a troca acha a falta e lê de
   * novo.
   */
  async trocarDeNovo(): Promise<void> {
    const l = this.#ligacaoDoIndice;
    if (l) await l.sinc.abrirEspaco(this.espacoDoIndice.nome, async () => [this.indice.id], this.espacoDoIndice.sal);
    await this.sincronizarAgora();
  }

  /** Grava agora o que estava esperando (sair da página, Ctrl+S). */
  async descarregar(): Promise<void> {
    await Promise.all([this.indice.descarregar(), this.#mundo?.doc?.descarregar()].map((p) => p?.catch(() => undefined)));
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
    this.#ouvintesDosMembros.clear();
  }

  // ---------- por dentro ----------

  #avisarRede(): void {
    const e = this.estadoDaRede();
    if (e) for (const f of this.#ouvintesDaRede) f(e);
  }

  #avisarMembros(): void {
    for (const f of this.#ouvintesDosMembros) f();
  }

  #doDono(): MundoAberto {
    const m = this.#mundo;
    if (!m) throw new ErroDoMaker('nao-existe');
    if (m.dono !== this.pessoa) throw new ErroDoMaker('so-dono');
    if (!this.#d.membros) throw new ErroDoMaker('sem-rede');
    return m;
  }

  #lerGuardado(espaco: string): unknown {
    try {
      return JSON.parse(this.#d.guardado?.ler(LISTA + espaco) ?? 'null');
    } catch {
      return null;
    }
  }

  /**
   * Usa uma lista (da ponte ou a guardada): confere tudo (`lerRegistro`), mostra ao porteiro só os certificados das
   * pessoas da lista e completa o chaveiro. `false` = a lista não confere (fica a de antes).
   */
  #usarLista(m: MundoAberto, r: ListaDaPonte): boolean {
    const lido = lerRegistro(m.espaco.nome, r.registro);
    if (!lido.ok) return false;
    const s = lido.estado;
    if (s && s.dono.endereco !== m.dono) return false;
    // a lista só cresce: uma mais curta (a guardada velha, uma resposta atrasada) não volta atrás
    if (m.estado && (!s || s.ultimo.n < m.estado.ultimo.n)) return false;
    const pessoas = new Set(s ? [s.dono.endereco, ...s.membros.keys(), ...s.saidas.keys()] : [m.dono]);
    for (const a of r.aparelhos) {
      const c = conferirCertificado(a.certificado);
      if (!c.ok || !pessoas.has(c.pessoa)) continue;
      m.porteiro.espaco.apresentar(a.certificado);
      if (a.revogacao) m.porteiro.espaco.revogar(a.revogacao);
    }
    m.lista = r;
    m.estado = s;
    m.porteiro.espaco.usarLista(s);
    preencherChaveiro(m.chaveiro, s, this.pessoa, this.#d.geracoes());
    this.#avisarMembros();
    return true;
  }

  /** Lê a lista na ponte e a guarda. Sem resposta, fica a guardada; `fora` = esta pessoa não está mais no mundo. */
  async #carregarLista(m: MundoAberto): Promise<void> {
    const p = this.#d.membros;
    if (!p) return;
    m.ultimaBusca = this.#agora();
    const r = await p.listar(m.espaco.nome).catch(() => null);
    if (r === null) return;
    if (r === 'fora') {
      if (m.dono !== this.pessoa && !m.fora) {
        m.fora = true;
        this.#avisarMembros();
      }
      return;
    }
    m.fora = false;
    if (this.#usarLista(m, r)) this.#d.guardado?.gravar(LISTA + m.espaco.nome, JSON.stringify(r));
  }

  /** Lê a lista de novo; se ela mudou (uma pessoa, uma época), a troca refaz o que foi recusado. */
  #atualizar(m: MundoAberto): Promise<void> {
    if (m.buscando) return m.buscando;
    const antes = `${m.estado?.ultimo.id ?? ''}|${m.chaveiro.epocas().length}`;
    m.buscando = (async () => {
      try {
        await this.#carregarLista(m);
        if (this.#mundo === m && `${m.estado?.ultimo.id ?? ''}|${m.chaveiro.epocas().length}` !== antes) {
          await this.sincronizarAgora().catch(() => undefined);
          if (m.dono === this.pessoa) await this.#completar(m).catch(() => undefined);
        }
      } finally {
        m.buscando = null;
      }
    })();
    return m.buscando;
  }

  /** Um aparelho que ninguém conhece mandou algo: a lista de novo, no máximo a cada `intervaloDaLista`. */
  #desconhecido(m: MundoAberto): void {
    if (this.#mundo !== m || m.buscando) return;
    if (this.#agora() - m.ultimaBusca < (this.#d.intervaloDaLista ?? 10_000)) return;
    void this.#atualizar(m);
  }

  /** As entregas de uma chave às pessoas (pela última declaração de caixa de cada uma, que a ponte mandou). */
  #entregas(m: MundoAberto, chave: ChaveDeDocumento, pessoas: readonly string[]): Entrega[] {
    const saida: Entrega[] = [];
    for (const p of pessoas) {
      const d = (m.lista?.declaracoes ?? []).find((x) => conferirDeclaracaoDeCaixa(x)?.pessoa === p);
      const e = d ? entregarEpoca(chave, d) : null;
      if (e) saida.push(e);
    }
    return saida;
  }

  /**
   * Escreve a entrada seguinte da lista (só a conta dona, menos o `aceita`). `campos` é chamado de novo a cada volta
   * (`null` = não precisa mais): outro aparelho escreveu antes (`ordem`) → lê a lista e assina outra vez. `'ok'` ou o
   * código da recusa (`rede` = sem resposta).
   */
  async #escrever(m: MundoAberto, acao: AcaoDeMembros, campos: () => CamposDaEntrada | null): Promise<string> {
    const p = this.#d.membros;
    if (!p) return 'rede';
    for (let i = 0; i < 3; i++) {
      const c = campos();
      if (!c) return 'ok';
      const e = montarEntrada({ identidade: this.#d.identidade, certificado: this.#d.certificado }, m.espaco.nome, m.estado?.ultimo ?? null, acao, c, this.#agora());
      const r = await p.escrever(m.espaco.nome, e).catch(() => ({ ok: false as const, erro: 'rede' }));
      if (r.ok) {
        const base = m.lista ?? { registro: [], aparelhos: [], declaracoes: [], nomes: {} };
        this.#usarLista(m, { ...base, registro: [...base.registro, e] });
        await this.#carregarLista(m);
        return 'ok';
      }
      if (r.erro !== 'ordem') return r.erro;
      await this.#carregarLista(m);
    }
    return 'ordem';
  }

  /**
   * O que o dono faz ao abrir um mundo compartilhado: uma geração mais nova que a da época de agora (revogou um aparelho
   * dele) → a época nova (`epoca`), entregue a todos os membros; um membro sem a chave da época de agora (entrou por um
   * link de antes dela) → a entrada `papel` com o mesmo papel e a entrega.
   */
  async #completar(m: MundoAberto): Promise<void> {
    if (m.dono !== this.pessoa || !m.estado || !this.#d.membros) return;
    const ger = this.#d.geracoes();
    const g = geracaoMaisNova(ger);
    if (g > (geracaoDaEpoca(m.estado.atual) ?? g)) {
      await this.#escrever(m, 'epoca', () => {
        const s = m.estado;
        const nova = s && g > (geracaoDaEpoca(s.atual) ?? g) ? epocaSeguinte(s.atual, g) : null;
        if (!s || nova === null) return null;
        return { epoca: nova, chaves: this.#entregas(m, chaveDoDono(ger.get(g) as Uint8Array, m.id, nova), [...s.membros.keys()]) };
      });
    }
    for (const x of membrosSemAChave(m.estado)) {
      await this.#escrever(m, 'papel', () => {
        const s = m.estado;
        const chave = s ? m.chaveiro.daEpoca(s.atual) : undefined;
        const agora = s?.membros.get(x.endereco);
        if (!s || !chave || !agora || !membrosSemAChave(s).some((y) => y.endereco === x.endereco)) return null;
        const chaves = this.#entregas(m, chave, [x.endereco]);
        return chaves.length ? { pessoa: publicasParaJson(agora.publicas), papel: agora.papel, chaves } : null;
      });
    }
  }

  /**
   * O sincronizador de um espaço com um documento só. Se esta aba ganha a trava (em até 1,5 s), espera a primeira volta
   * com a nuvem (a troca e a leitura); se outra aba a tem, aquela cuida e o que chega vem pelo canal.
   */
  async #sincronizar(nome: string, espaco: Espaco, doc: Documento): Promise<Ligacao> {
    const lider = this.#d.lider(`${nomeDasAbas(this.pessoa)}:maker:${nome}`);
    const transportes = this.#d.caminhos();
    const sinc = new Sincronizador({
      armazem: this.#d.armazem,
      abrir: async (id, esp) => (id === doc.id && esp === espaco.nome ? doc : null),
      transportes,
      aparelho: new TransporteAparelho(this.#d.canal),
      lider,
      ...(this.#d.conflitos ? { conflitos: this.#d.conflitos } : {}),
    });
    const parar = [sinc.vigiar(doc), sinc.aoMudar(() => this.#avisarRede())];
    if (lider && !lider.ehLider) await Promise.race([lider.quandoLider(), dormir(1500)]);
    await sinc.abrirEspaco(espaco.nome, async () => [doc.id], espaco.sal);
    return { sinc, transportes, lider, parar };
  }

  /** A base depois da revogação de um documento (o porteiro dele diz quem foi revogado). */
  #baseSeRevogado(doc: Documento, espaco: Espaco, porteiro: Porteiro): Promise<boolean> {
    return refazerBaseSeRevogado(doc, { emDia: () => this.#baixou(doc.id, espaco, porteiro) });
  }

  /** O documento já tem o que a nuvem tem dele (o de aparelho revogado não conta)? Sem nuvem, sim. */
  #baixou(doc: string, espaco: Espaco, porteiro: Porteiro): Promise<boolean> {
    const nuvem = this.#d.nuvem;
    if (!nuvem) return Promise.resolve(true);
    return esperarBaixar({
      armazem: this.#d.armazem,
      docs: [doc],
      nuvem: () => nuvem(espaco),
      revogado: (ap) => {
        const x = porteiro.aparelho(ap);
        return !x.ok && x.erro === 'revogado';
      },
      espera: this.#d.esperaDaNuvem ?? 10_000,
      parar: () => this.#fechado,
    });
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
