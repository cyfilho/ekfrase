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
 * - **UM SINCRONIZADOR** para os índices (o dos mundos e o `ciclo` da pessoa) e um por mundo aberto ou em visita, cada um com
 *   a sua trava de líder entre as abas (`<pessoa>:maker:indice`, `<pessoa>:maker:mundo:<id>`).
 * - **COMPARTILHAR** (só o dono): a entrada `dono` na primeira vez, os convites por link (editor ou leitor, 1 ou 7 dias),
 *   cancelar, mudar o papel, tirar alguém (a época nova, entregue só a quem fica, e uma base nela). Ao abrir, o dono
 *   completa as chaves de quem não tem a época de agora e abre uma época nova se revogou um aparelho dele.
 * - **APAGAR E RESTAURAR (AP-6)** são da base (`CicloDoEspaco`, `docs/protocolo/ciclo/`): apagar o próprio mundo é o fim do
 *   espaço dele, que fica 48 h na lixeira da pessoa; quem escreveu no mundo pode guardar uma cópia, que entra no índice como um
 *   mundo dela. O mundo dos outros só sai do índice e deste aparelho. Depois das 48 h sobra no índice um toco (`saiu`, com o
 *   espaço e o dono), para o aparelho que ainda tem texto por mandar achar o mundo e perguntar.
 * - **O PASSEIO:** os mundos que não estão na tela são visitados um de cada vez (ao ligar, a cada 10 min e logo depois de
 *   apagar, restaurar ou copiar): é assim que o fim, a volta e o que se escreveu sem internet andam.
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
  abrirConteudo,
  ArmazemMemoria,
  chaveiroDoEspaco,
  CicloDoEspaco,
  codigoDoSegredo,
  copiarDocumento,
  docDoEspaco,
  Documento,
  ehDoCiclo,
  entregarEpoca,
  entregarParaMim,
  escreverLink,
  espacoDoDocDoEspaco,
  finsValendo,
  IndiceDoCiclo,
  lerCiclo,
  lerEntrada,
  lerEnvelope,
  lerLink,
  lerRegistro,
  membrosSemAChave,
  montarEntrada,
  nomeDasAbas,
  nomeDoEspacoDe,
  novoSegredoDeConvite,
  PorteiroDoEspaco,
  preencherChaveiro,
  preencherChaveiroDoCiclo,
  refazerBaseSeRevogado,
  TIPO_DO_INDICE_DO_CICLO,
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
  type Pergunta,
  type Porteiro,
  type RespostaDaPessoa,
  type TipoDeRaiz,
} from '@ekfrase/sincronia';
import {
  baixouTudo,
  esperarBaixar,
  nomeDoEspaco,
  novoEspaco,
  resumoDoArmazem,
  Sincronizador,
  subiuTudo,
  TransporteAparelho,
  type EstadoDaRede,
  type Espaco,
  type ResumoDaNuvem,
  type Transporte,
} from '@ekfrase/transporte';
import { bytesToHex, randomBytes } from '@noble/hashes/utils.js';

/** O tipo do documento de um mundo (o `donoDe` do `ekfrase.app.json`). */
export const TIPO_MUNDO = 'mundo';
export const TIPO_INDICE = 'maker-mundos';
/** Os dias que um convite pode valer. */
export const DIAS_DO_CONVITE = [1, 7] as const;
const DIA = 86_400_000;
/** As raízes do Y.Doc de um mundo (`packages/maker-doc`), para a cópia: todas são mapas. */
const RAIZES_DO_MUNDO: Readonly<Record<string, TipoDeRaiz>> = { meta: 'mapa', world: 'mapa', edits: 'mapa', entities: 'mapa', features: 'mapa', annotations: 'mapa', plugins: 'mapa' };
/** O índice da pessoa chega antes do fim ou da volta que ele anuncia: quanto esperar entre uma visita e outra. */
const ESPERAS_DO_INDICE = [3_000, 10_000, 30_000];
/** O primeiro passeio espera a tela abrir o mundo dela. */
const ANTES_DO_PASSEIO = 5_000;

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
  /** A lista de membros (X6b); sem isto, nada de compartilhar. */
  readonly membros?: PonteDosMembros;
  readonly guardado?: Guardado;
  /** O que a nuvem tem de um espaço (a `docs/fronteira`); `null` = a ponte não respondeu. Sem isto (só no aparelho), nada a esperar. */
  readonly nuvem?: (espaco: Espaco) => Promise<ResumoDaNuvem | null>;
  /** Quanto esperar a nuvem numa visita e antes da base depois da revogação (ms; 10 s). Sem ficar em dia, fica para depois (RA-5/S1). */
  readonly esperaDaNuvem?: number;
  readonly conflitos?: () => readonly ConflitoDeAparelho[];
  readonly agora?: () => number;
  /** Quanto esperar, ao abrir, por um mundo que ainda não chegou a este aparelho (ms). */
  readonly espera?: number;
  /** O intervalo mínimo entre duas leituras da lista por um aparelho desconhecido (ms; 10 s). */
  readonly intervaloDaLista?: number;
  /** De quanto em quanto tempo ler a lista de um mundo compartilhado aberto (ms; 60 s; 0 = nunca sozinho). */
  readonly vigiarLista?: number;
  /** De quanto em quanto tempo visitar os mundos que não estão na tela (ms; 10 min; 0 = só quando pedido). */
  readonly passeio?: number;
  /** Quanto esperar entre uma pergunta à nuvem e outra numa visita (ms; 500). */
  readonly perguntarACada?: number;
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

/** O que o índice guarda de um mundo, também do que já saiu da lista. */
interface EntradaDoIndice extends MundoNoIndice {
  /** A marca de antes da AP-6 (o mundo apagado que nunca foi à lixeira). Nenhum código a grava mais. */
  readonly apagado: boolean;
  /** Acabou de vez: só sobrou o toco. */
  readonly saiu: boolean;
}

/** O ciclo de um mundo como as telas comuns o pedem (`CicloNasTelas` do `packages/interface`). */
export type CicloDoMundo = Pick<CicloDoEspaco, 'espaco' | 'lixeira' | 'perguntas' | 'detalhes' | 'responder' | 'restaurar' | 'apagarDeVez' | 'aoMudar'>;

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

/** Um documento e o espaço dele. */
interface Parte {
  readonly doc: Documento;
  readonly espaco: Espaco;
}

interface Ligacao {
  readonly sinc: Sincronizador;
  /** Os caminhos de fora deste sincronizador (os cursores: pela ponte, a nuvem com conta). */
  readonly transportes: readonly Transporte[];
  readonly lider: Lider | null;
  readonly parar: Array<() => void>;
}

/**
 * Um mundo montado: as chaves, o porteiro, a lista e o ciclo dele. O documento (`doc`) e a rede (`ligacao`) só existem
 * enquanto ele está na tela ou em visita; o resto fica até fechar.
 */
interface MundoMontado {
  readonly id: string;
  readonly dono: string;
  readonly espaco: Espaco;
  readonly chaveiro: Chaveiro;
  /** As chaves do documento reservado do espaço, que saem das do mundo (também no mundo só da pessoa). */
  readonly chaveiroDoCiclo: Chaveiro;
  readonly porteiro: PorteiroDoMundo;
  ciclo: CicloDoEspaco;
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
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const LISTA = 'ekfrase.maker.membros.';

/** Um UUID versão 4 sorteado (sem o `crypto.randomUUID`, que a página `http://` da rede local não tem). */
export function uuid4(): string {
  const b = randomBytes(16);
  b[6] = ((b[6] as number) & 0x0f) | 0x40;
  b[8] = ((b[8] as number) & 0x3f) | 0x80;
  const h = bytesToHex(b);
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

const ehRevogado = (porteiro: Porteiro) => (aparelho: string): boolean => {
  const x = porteiro.aparelho(aparelho);
  return !x.ok && x.erro === 'revogado';
};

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

  // sem estes quatro, a base só veria o papel de agora: quem já foi editor ficaria sem a cópia, e um editor encerraria o mundo
  papelNoEspaco(pessoa: string, epoca?: number): Papel | null {
    return this.espaco.papelNoEspaco(pessoa, epoca);
  }

  jaEscreveu(pessoa: string): boolean {
    return this.espaco.jaEscreveu(pessoa);
  }

  soADonaApaga(): boolean {
    return this.espaco.soADonaApaga();
  }

  pessoaDoAparelho(endereco: string): string | null {
    const p = this.espaco.pessoaDoAparelho(endereco);
    if (p !== null) return p;
    return this.#souDaLista() && this.#conta.pessoaDoAparelho?.(endereco) === this.#eu ? this.#eu : null;
  }
}

export class MakerNoNucleo {
  readonly pessoa: string;
  readonly eu: string;
  readonly indice: Documento;
  readonly espacoDoIndice: Espaco;
  /** A lixeira e as perguntas da pessoa, as mesmas em todos os apps. */
  readonly indiceDoCiclo: IndiceDoCiclo;
  readonly #espacoDoCiclo: Espaco;
  readonly #d: Dependencias;
  readonly #agora: () => number;
  #ligacaoDoIndice: Ligacao | null = null;
  /** O mundo da tela. */
  #mundo: MundoMontado | null = null;
  /** O mundo que está abrindo para a tela: nenhuma visita começa nele. */
  #abrindo: string | null = null;
  readonly #montando = new Map<string, Promise<MundoMontado>>();
  readonly #montados = new Map<string, MundoMontado>();
  /** Os espaços que acabaram (na lixeira ou de vez), pelo que este aparelho já leu. */
  readonly #acabados = new Set<string>();
  /** Os reservados que estavam na lixeira da pessoa da última vez que o índice mudou. */
  #naLixeira = new Set<string>();
  #visitando: { readonly id: string; parar: boolean; readonly fim: Promise<unknown> } | null = null;
  #filaDeVisitas: Promise<unknown> = Promise.resolve();
  #passeando: Promise<void> | null = null;
  readonly #relogios = new Set<ReturnType<typeof setTimeout>>();
  #fechado = false;
  readonly #ouvintesDoIndice = new Set<() => void>();
  readonly #ouvintesDaRede = new Set<(e: EstadoDaRede) => void>();
  readonly #ouvintesDosMembros = new Set<() => void>();

  private constructor(d: Dependencias, indice: Parte, ciclo: Parte) {
    this.#d = d;
    this.pessoa = d.pessoa;
    this.eu = d.identidade.endereco;
    this.indice = indice.doc;
    this.espacoDoIndice = indice.espaco;
    this.indiceDoCiclo = new IndiceDoCiclo(ciclo.doc);
    this.#espacoDoCiclo = ciclo.espaco;
    this.#agora = d.agora ?? Date.now;
    indice.doc.y.on('update', () => this.#avisarIndice());
  }

  /**
   * Liga o Maker no núcleo: abre o índice (do armazém) e o sincroniza (espera a primeira volta com a nuvem, se esta aba
   * for a líder do índice). Sem a geração 1 (a conta sem chaves de caixa), `sem-geracao`.
   */
  static async ligar(d: Dependencias): Promise<MakerNoNucleo> {
    const g1 = d.geracoes().get(1);
    if (!g1) throw new ErroDoMaker('sem-geracao');
    const daPessoa = async (app: string, tipo: string): Promise<Parte> => {
      const { doc, sal } = indiceDaPessoa(g1, app);
      const nome = nomeDoEspaco(d.pessoa, sal);
      if (!nome) throw new ErroDoMaker('sem-geracao');
      const aberto = await Documento.abrir({ id: doc, tipo, armazem: d.armazem, identidade: d.identidade, chaveiro: chaveiroDaPessoa(doc, d.geracoes()), porteiro: d.porteiro, canal: d.canal });
      return { doc: aberto, espaco: { nome, sal } };
    };
    const indice = await daPessoa('maker', TIPO_INDICE);
    const ciclo = await daPessoa('ciclo', TIPO_DO_INDICE_DO_CICLO);
    const m = new MakerNoNucleo(d, indice, ciclo);
    await m.#lerCiclosDoAparelho();
    m.#naLixeira = new Set(m.indiceDoCiclo.lixeira().map((x) => x.doc));
    m.indiceDoCiclo.aoMudar(() => m.#mudouOIndiceDoCiclo());
    m.#ligacaoDoIndice = await m.#sincronizar('indice', [indice, ciclo]);
    void m.#baseSeRevogado(indice.doc, indice.espaco, d.porteiro);
    void m.#baseSeRevogado(ciclo.doc, ciclo.espaco, d.porteiro);
    const cada = d.passeio ?? 600_000;
    if (cada > 0) m.#daquiA(Math.min(cada, ANTES_DO_PASSEIO), () => m.#passearSempre(cada));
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
      this.#baseSeRevogado(this.indiceDoCiclo.documento, this.#espacoDoCiclo, this.#d.porteiro),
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

  #ler(id: string, m: Y.Map<unknown>): EntradaDoIndice | null {
    const espaco = m.get('espaco');
    const d = m.get('dono');
    const dono = typeof d === 'string' && ENDERECO.test(d) ? d : this.pessoa;
    if (!ehEspaco(espaco) || nomeDoEspaco(dono, espaco.sal) !== espaco.nome) return null;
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
      apagado: m.get('apagado') !== undefined,
      saiu: m.get('saiu') === true,
    };
  }

  /** O que o índice tem de um mundo, vivo ou não. */
  #entrada(id: string): EntradaDoIndice | null {
    const m = this.#mundos.get(id);
    return m instanceof Y.Map ? this.#ler(id, m) : null;
  }

  #entradas(): EntradaDoIndice[] {
    return [...this.#mundos.keys()].map((id) => this.#entrada(id)).filter((w) => w !== null);
  }

  /** O mundo está na lista? O apagado sai dela assim que o fim chega, ou antes, quando a lixeira da pessoa já o tem. */
  #vivo(w: EntradaDoIndice): boolean {
    return !w.apagado && !w.saiu && !this.#acabados.has(w.espaco.nome) && !this.#naLixeira.has(docDoEspaco(w.espaco.nome));
  }

  /** Um mundo do índice (não apagado), ou `null`. */
  mundo(id: string): MundoNoIndice | null {
    const w = this.#entrada(id);
    return w && this.#vivo(w) ? w : null;
  }

  /**
   * Os mundos, do que mudou por último ao mais antigo. Dois aparelhos que migraram o mesmo mundo da nuvem antiga ao
   * mesmo tempo (sem se ver) deixam duas entradas: fica a que o `migrados` aponta, e a outra só aparece se mudou depois.
   */
  mundos(): MundoNoIndice[] {
    const saida: MundoNoIndice[] = [];
    for (const w of this.#entradas()) {
      if (!this.#vivo(w)) continue;
      const { id } = w;
      const vencedor = w.nuvem !== null ? this.#migrados.get(String(w.nuvem)) : undefined;
      if (vencedor !== undefined && vencedor !== id && w.mudou <= w.criado) continue;
      saida.push(w);
    }
    return saida.sort((a, b) => b.mudou - a.mudou || (a.id < b.id ? -1 : 1));
  }

  /** O mundo que veio do documento `nuvem` da nuvem antiga, se já foi migrado (por este ou por outro aparelho), mesmo que já apagado. */
  migrado(nuvem: number): string | null {
    const id = this.#migrados.get(String(nuvem));
    return typeof id === 'string' && this.#mundos.has(id) ? id : null;
  }

  /** A lista de mundos mudou (o índice, a lixeira da pessoa ou um mundo que acabou ou voltou). */
  aoMudarIndice(f: () => void): () => void {
    this.#ouvintesDoIndice.add(f);
    return () => void this.#ouvintesDoIndice.delete(f);
  }

  /** O mundo mudou (ou ganhou nome): o índice guarda o nome e a hora, para a lista. */
  tocar(id: string, nome: string): void {
    const m = this.#mundos.get(id);
    if (!(m instanceof Y.Map) || !this.mundo(id) || !this.indice.podeEscrever) return;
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
    this.#porNoIndice(id, novoEspaco(this.pessoa), '', nuvem);
    return this.abrirMundo(id, false);
  }

  /** Um mundo desta pessoa entra no índice. */
  #porNoIndice(id: string, espaco: Espaco, nome: string, nuvem: number | null): void {
    const agora = this.#agora();
    this.indice.mudar(() => {
      const m = new Y.Map<unknown>();
      m.set('nome', nome.slice(0, 200));
      m.set('espaco', { nome: espaco.nome, sal: espaco.sal });
      m.set('criado', agora);
      m.set('mudou', agora);
      m.set('nuvem', nuvem);
      this.#mundos.set(id, m);
      if (nuvem !== null) this.#migrados.set(String(nuvem), id);
    });
  }

  /**
   * Abre um mundo do índice (fecha o que estava aberto). Lê a lista de membros (a guardada e a da ponte), liga o
   * sincronizador do espaço dele e, se o mundo ainda não chegou a este aparelho (`esperar`), espera ele chegar da nuvem
   * ou de outra aba; não chegou: `nao-chegou`.
   */
  async abrirMundo(id: string, esperar = true): Promise<Documento> {
    if (!this.mundo(id)) throw new ErroDoMaker('nao-existe');
    await this.fecharMundo();
    this.#abrindo = id;
    try {
      const visita = this.#visitando;
      if (visita?.id === id) {
        visita.parar = true;
        await visita.fim;
      }
      const m = await this.#montar(id);
      this.#renovarChaves(m);
      await this.#carregarLista(m);
      const doc = await this.#abrirDoc(m);
      this.#mundo = m;
      await this.#ligar(m, doc);
      const vigiar = this.#d.vigiarLista ?? 60_000;
      if (vigiar > 0 && this.#d.membros) m.vigia = setInterval(() => void this.#atualizar(m), vigiar);
      m.revogacao = this.#completar(m)
        .catch(() => undefined)
        .then(() => this.#baseSeRevogado(doc, m.espaco, m.porteiro));
      if (esperar && !DocStore.hasWorld(doc.y) && !(await this.#esperarMundo(m, doc))) {
        if (this.#mundo === m) await this.fecharMundo();
        throw new ErroDoMaker(this.mundo(id) ? 'nao-chegou' : 'nao-existe');
      }
      this.#avisarMembros();
      return doc;
    } finally {
      if (this.#abrindo === id) this.#abrindo = null;
    }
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
    m.vigia = null;
    await this.#desligarMundo(m);
    this.#avisarRede();
    this.#avisarMembros();
  }

  // ---------- apagar, restaurar e os conflitos (AP-6; a base é o `CicloDoEspaco`) ----------

  /**
   * Apaga um mundo. O próprio vai para a lixeira da pessoa por 48 h, em todos os aparelhos dela e de quem está nele (quem
   * escreveu pode guardar uma cópia). O de outra pessoa continua lá: só sai da lista desta.
   */
  async apagarMundo(id: string): Promise<void> {
    const w = this.mundo(id);
    if (!w) return;
    if (w.dono !== this.pessoa) return this.#sairDoMundo(id);
    // o fim diz o que este aparelho já viu: o que os outros escreveram e já está na nuvem entra na conta
    if (this.#mundo?.id !== id) await this.#visitar(id);
    const m = await this.#montar(id);
    await m.ciclo.apagarEspaco(w.nome);
    // o que não estava na tela já ganhou a visita dele no `#mudouOCiclo`
    if (this.#mundo !== m) return;
    await this.fecharMundo();
    void this.#visitar(id);
  }

  /** O que a pergunta antes de apagar (`ApagarEspaco`) precisa: quem mais escreveu no mundo, e apagar. */
  paraApagar(id: string): Pick<CicloDoEspaco, 'escritores' | 'apagarEspaco'> {
    return {
      escritores: async () => {
        const m = await this.#montar(id);
        const emDia = this.#mundo === m ? (await this.#emDia(m)) === 'sim' : await this.#visitar(id);
        // sem a nuvem, num mundo compartilhado, não se sabe se alguém escreveu: a tela diz isso
        if (!emDia && m.estado) throw new ErroDoMaker('sem-rede');
        return m.ciclo.escritores();
      },
      apagarEspaco: () => this.apagarMundo(id),
    };
  }

  /** Os mundos com uma pergunta deste aparelho ou na lixeira da pessoa ficam montados, para as telas. */
  async montarPendentes(): Promise<void> {
    const espacos = new Set([
      ...this.indiceDoCiclo.perguntas().filter((p) => p.app === 'maker' && p.aparelho === this.eu).map((p) => p.espaco),
      ...this.indiceDoCiclo.lixeira().filter((x) => x.app === 'maker').map((x) => x.espaco),
    ]);
    for (const w of this.#entradas()) if (!this.#fechado && espacos.has(w.espaco.nome)) await this.#montar(w.id).catch(() => null);
  }

  /** Os ciclos dos mundos montados, para a faixa de conflitos e a lixeira. O que se faz por eles sobe logo. */
  ciclosParaAsTelas(): CicloDoMundo[] {
    return [...this.#montados.values()].map(({ id, ciclo }) => ({
      espaco: ciclo.espaco,
      lixeira: () => ciclo.lixeira(),
      perguntas: () => ciclo.perguntas(),
      detalhes: (p: Pergunta) => ciclo.detalhes(p),
      responder: async (p: Pergunta, r: RespostaDaPessoa) => {
        await ciclo.responder(p, r);
        void this.#visitar(id);
      },
      restaurar: (docs: readonly string[]) => ciclo.restaurar(docs),
      apagarDeVez: (docs: readonly string[]) => ciclo.apagarDeVez(docs),
      aoMudar: (f: () => void) => ciclo.aoMudar(f),
    }));
  }

  /** Os nomes de quem está nos mundos montados (endereço → nome), para as perguntas dizerem quem apagou. */
  nomesDasPessoas(): Record<string, string> {
    const nomes: Record<string, string> = {};
    for (const m of this.#montados.values()) {
      const doDono = this.#entrada(m.id)?.donoNome;
      if (doDono) nomes[m.dono] = doDono;
      for (const [pessoa, nome] of Object.entries(m.lista?.nomes ?? {})) if (nome) nomes[pessoa] = nome;
    }
    return nomes;
  }

  /** Visita agora todos os mundos que não estão na tela, um de cada vez. */
  passear(): Promise<void> {
    this.#passeando ??= (async () => {
      for (const w of this.#entradas()) {
        if (this.#fechado) return;
        // o mundo de outra pessoa que saiu da lista antes da AP-6 fica como está
        if (w.apagado && (w.dono !== this.pessoa || w.saiu)) continue;
        if (w.apagado) await this.#acabarAntigo(w).catch(() => undefined);
        else if (!w.saiu || (await this.#temConteudo(w.id))) await this.#visitar(w.id);
      }
    })().finally(() => (this.#passeando = null));
    return this.#passeando;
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
    // o id do mundo vem de quem convida: ele não pode ser o de outro documento desta pessoa
    if (!UUID.test(l.doc)) throw new ErroDoMaker('convite');
    const antes = this.#entrada(l.doc);
    if (this.#mundos.has(l.doc) && (!antes || antes.saiu || antes.dono !== d.autor || antes.espaco.nome !== l.espaco)) throw new ErroDoMaker('convite');
    const ja = antes !== null && !antes.apagado;
    if (!ja) {
      const doLink = new Chaveiro(l.doc);
      for (const k of l.chaves) doLink.guardar(k);
      if (!(await this.#soDesteEspaco(l.doc, doLink))) throw new ErroDoMaker('convite');
    }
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
    if (this.#mundo) await this.#trocar(this.#mundo);
  }

  async #trocar(m: MundoMontado): Promise<void> {
    if (!m.ligacao || !m.doc) return;
    await m.doc.descarregar().catch(() => undefined);
    await m.ligacao.sinc.abrirEspaco(m.espaco.nome, async () => [m.id], m.espaco.sal);
  }

  /**
   * A troca "o que eu tenho" de novo, nos índices e no mundo aberto. Para depois que o porteiro aprendeu um aparelho novo
   * (da pessoa ou da lista) ou o chaveiro ganhou uma época: o que veio antes foi recusado, e a troca acha a falta e lê de
   * novo.
   */
  async trocarDeNovo(): Promise<void> {
    const l = this.#ligacaoDoIndice;
    if (l) {
      await l.sinc.abrirEspaco(this.espacoDoIndice.nome, async () => [this.indice.id], this.espacoDoIndice.sal);
      await l.sinc.abrirEspaco(this.#espacoDoCiclo.nome, async () => [this.indiceDoCiclo.documento.id], this.#espacoDoCiclo.sal);
    }
    await this.sincronizarAgora();
  }

  /** Grava agora o que estava esperando (sair da página, Ctrl+S). */
  async descarregar(): Promise<void> {
    await Promise.all([this.indice.descarregar(), this.indiceDoCiclo.documento.descarregar(), this.#mundo?.doc?.descarregar()].map((p) => p?.catch(() => undefined)));
  }

  async fechar(): Promise<void> {
    if (this.#fechado) return;
    this.#fechado = true;
    for (const r of this.#relogios) clearTimeout(r);
    this.#relogios.clear();
    await this.fecharMundo();
    if (this.#visitando) this.#visitando.parar = true;
    await this.#filaDeVisitas;
    await Promise.all([...this.#montando.values()].map((p) => p.then((m) => m.ciclo.fechar()).catch(() => undefined)));
    await this.indiceDoCiclo.documento.fechar().catch(() => undefined);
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

  #avisarIndice(): void {
    for (const f of this.#ouvintesDoIndice) f();
  }

  #avisarMembros(): void {
    for (const f of this.#ouvintesDosMembros) f();
  }

  #doDono(): MundoMontado {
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
  #usarLista(m: MundoMontado, r: ListaDaPonte): boolean {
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
    this.#renovarChaves(m);
    this.#avisarMembros();
    return true;
  }

  /** Lê a lista na ponte e a guarda. Sem resposta, fica a guardada; `fora` = esta pessoa não está mais no mundo. */
  async #carregarLista(m: MundoMontado): Promise<void> {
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
  #atualizar(m: MundoMontado): Promise<void> {
    if (m.buscando) return m.buscando;
    const antes = `${m.estado?.ultimo.id ?? ''}|${m.chaveiro.epocas().length}`;
    m.buscando = (async () => {
      try {
        await this.#carregarLista(m);
        if (m.ligacao && `${m.estado?.ultimo.id ?? ''}|${m.chaveiro.epocas().length}` !== antes) {
          await this.#trocar(m).catch(() => undefined);
          if (this.#mundo === m) await this.#completar(m).catch(() => undefined);
        }
      } finally {
        m.buscando = null;
      }
    })();
    return m.buscando;
  }

  /** Um aparelho que ninguém conhece mandou algo: a lista de novo, no máximo a cada `intervaloDaLista`. */
  #desconhecido(m: MundoMontado): void {
    if (!m.ligacao || m.buscando) return;
    if (this.#agora() - m.ultimaBusca < (this.#d.intervaloDaLista ?? 10_000)) return;
    void this.#atualizar(m);
  }

  /** As entregas de uma chave às pessoas (pela última declaração de caixa de cada uma, que a ponte mandou). */
  #entregas(m: MundoMontado, chave: ChaveDeDocumento, pessoas: readonly string[]): Entrega[] {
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
  async #escrever(m: MundoMontado, acao: AcaoDeMembros, campos: () => CamposDaEntrada | null): Promise<string> {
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
  async #completar(m: MundoMontado): Promise<void> {
    if (m.dono !== this.pessoa || !m.estado || !this.#d.membros || m.ciclo.estadoDoEspaco().estado !== 'vivo') return;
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
   * O sincronizador de um ou mais espaços, cada um com um documento só (e, no mundo, o ciclo dele). Se esta aba ganha a
   * trava (em até 1,5 s), espera a primeira volta com a nuvem (a troca e a leitura); se outra aba a tem, aquela cuida e o
   * que chega vem pelo canal.
   */
  async #sincronizar(nome: string, partes: readonly Parte[], ciclo: CicloDoEspaco | null = null): Promise<Ligacao> {
    const lider = this.#d.lider(`${nomeDasAbas(this.pessoa)}:maker:${nome}`);
    const transportes = this.#d.caminhos();
    const sinc = new Sincronizador({
      armazem: this.#d.armazem,
      abrir: async (id, esp) => partes.find((p) => p.doc.id === id && p.espaco.nome === esp)?.doc ?? null,
      ciclo: (esp) => (ciclo?.espaco === esp ? ciclo : null),
      transportes,
      aparelho: new TransporteAparelho(this.#d.canal),
      lider,
      ...(this.#d.conflitos ? { conflitos: this.#d.conflitos } : {}),
    });
    const parar = [...partes.map((p) => sinc.vigiar(p.doc)), sinc.aoMudar(() => this.#avisarRede())];
    if (lider && !lider.ehLider) await Promise.race([lider.quandoLider(), dormir(1500)]);
    for (const { espaco, doc } of partes) await sinc.abrirEspaco(espaco.nome, async () => [doc.id], espaco.sal);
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
      revogado: ehRevogado(porteiro),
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

  /** Espera o mundo aparecer no Y.Doc (da nuvem, de outra aba). `false` = não veio a tempo, ou acabou. */
  #esperarMundo(m: MundoMontado, doc: Documento): Promise<boolean> {
    return new Promise((resolve) => {
      const parar = (r: boolean) => {
        clearTimeout(relogio);
        doc.y.off('update', ver);
        pararCiclo();
        resolve(r);
      };
      const ver = () => {
        if (DocStore.hasWorld(doc.y)) parar(true);
        else if (m.ciclo.estadoDoEspaco().estado !== 'vivo') parar(false);
      };
      const relogio = setTimeout(() => parar(DocStore.hasWorld(doc.y)), this.#d.espera ?? 20_000);
      doc.y.on('update', ver);
      const pararCiclo = m.ciclo.aoMudar(ver);
      ver();
    });
  }

  // ---------- os mundos montados e as visitas ----------

  /** Monta um mundo do índice (as chaves, o porteiro, a lista guardada e o ciclo), uma vez só. */
  async #montar(id: string): Promise<MundoMontado> {
    const w = this.#entrada(id);
    if (!w || this.#fechado) throw new ErroDoMaker('nao-existe');
    const ja = this.#montando.get(id);
    if (ja) {
      const m = await ja;
      if (m.espaco.nome === w.espaco.nome) return m;
      await this.#desmontar(id);
      return this.#montar(id);
    }
    const p = this.#montarDeNovo(w);
    this.#montando.set(id, p);
    p.catch(() => this.#montando.delete(id));
    return p;
  }

  async #montarDeNovo(w: MundoNoIndice): Promise<MundoMontado> {
    const { id, espaco, dono } = w;
    const m: MundoMontado = {
      id,
      dono,
      espaco,
      chaveiro: new Chaveiro(id),
      chaveiroDoCiclo: new Chaveiro(docDoEspaco(espaco.nome)),
      porteiro: new PorteiroDoMundo(this.#d.porteiro, this.pessoa, dono, () => this.#desconhecido(m)),
      ciclo: null as unknown as CicloDoEspaco,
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
    this.#renovarChaves(m);
    const guardada = lerListaDaPonte(this.#lerGuardado(espaco.nome));
    if (guardada) this.#usarLista(m, guardada);
    m.ciclo = await CicloDoEspaco.abrir({
      espaco: espaco.nome,
      app: 'maker',
      armazem: this.#d.armazem,
      identidade: this.#d.identidade,
      pessoa: this.pessoa,
      dona: dono,
      porteiro: m.porteiro,
      chaveiroDe: (doc) => (doc === id ? m.chaveiro : doc === m.chaveiroDoCiclo.doc ? m.chaveiroDoCiclo : null),
      abrir: async (doc) => (doc === id ? m.doc : null),
      documentos: () => [id],
      indice: this.indiceDoCiclo,
      temNuvem: () => (m.ligacao ?? this.#ligacaoDoIndice)?.sinc.temNuvem ?? false,
      canal: this.#d.canal,
      agora: this.#agora,
      ganchos: {
        novoDocumento: () => this.#rascunho(),
        // o mundo nunca é trocado por outro; se um dia for, o que sobrou aqui vira um mundo à parte
        aoResgatar: (copia) => this.#copiaVira(m, copia),
        aoManterNovo: (copia) => this.#copiaVira(m, copia),
        aoGuardarCopia: async (origem) => {
          const y = await origem.abrir(id);
          try {
            await this.#mundoNovoDe(m, y);
          } finally {
            y?.destroy();
          }
        },
        raizes: () => RAIZES_DO_MUNDO,
      },
    });
    this.#montados.set(id, m);
    m.ciclo.aoMudar(() => this.#mudouOCiclo(m));
    this.#mudouOCiclo(m);
    return m;
  }

  async #desmontar(id: string): Promise<void> {
    const m = await this.#montando.get(id)?.catch(() => null);
    this.#montando.delete(id);
    this.#montados.delete(id);
    if (!m) return;
    await this.#desligarMundo(m);
    await m.ciclo.fechar().catch(() => undefined);
  }

  /** As chaves que faltam (uma geração nova da pessoa, uma época nova da lista), do mundo e do reservado dele. */
  #renovarChaves(m: MundoMontado): void {
    // sem a lista, só o mundo da própria pessoa tem chaves: as das gerações dela não abrem o de outra
    if (m.estado || m.dono === this.pessoa) preencherChaveiro(m.chaveiro, m.estado, this.pessoa, this.#d.geracoes());
    preencherChaveiroDoCiclo(m.chaveiroDoCiclo, m.chaveiro);
  }

  async #abrirDoc(m: MundoMontado): Promise<Documento> {
    // o convite foi conferido no aparelho que o aceitou; neste, o id do mundo de outra pessoa pode ser o de um documento de outro app
    if (m.dono !== this.pessoa) {
      const info = await this.#d.armazem.info(m.id);
      if (info && info.tipo !== TIPO_MUNDO) throw new ErroDoMaker('convite');
    }
    m.doc = await Documento.abrir({
      id: m.id,
      tipo: TIPO_MUNDO,
      armazem: this.#d.armazem,
      identidade: this.#d.identidade,
      chaveiro: m.chaveiro,
      porteiro: m.porteiro,
      canal: this.#d.canal,
      ciclo: m.ciclo,
    });
    return m.doc;
  }

  async #ligar(m: MundoMontado, doc: Documento): Promise<void> {
    m.ligacao = await this.#sincronizar(`mundo:${m.id}`, [{ doc, espaco: m.espaco }], m.ciclo);
  }

  async #desligarMundo(m: MundoMontado): Promise<void> {
    const { doc, ligacao } = m;
    await doc?.fechar().catch(() => undefined);
    m.doc = null;
    m.ligacao = null;
    await this.#desligar(ligacao);
  }

  /** Os espaços que já acabaram, pelos fins guardados neste aparelho: a lista de mundos não espera por nenhuma visita. */
  async #lerCiclosDoAparelho(): Promise<void> {
    for (const i of await this.#d.armazem.documentos()) {
      const espaco = i.ciclo ? espacoDoDocDoEspaco(i.id) : null;
      if (espaco && finsValendo(await lerCiclo(this.#d.armazem, i.id, null)).length > 0) this.#acabados.add(espaco);
    }
  }

  /** Um mundo acabou ou voltou: a lista, a entrada dele no índice e, se ele não está ligado, a visita que leva isso à nuvem. */
  #mudouOCiclo(m: MundoMontado): void {
    if (this.#fechado || this.#montados.get(m.id) !== m) return;
    const { nome } = m.espaco;
    const vivo = m.ciclo.estadoDoEspaco().estado === 'vivo';
    if (vivo === this.#acabados.has(nome)) {
      if (vivo) this.#acabados.delete(nome);
      else this.#acabados.add(nome);
      const x = this.#mundos.get(m.id);
      if (vivo && x instanceof Y.Map && x.get('saiu') === true && this.indice.podeEscrever) this.indice.mudar(() => x.delete('saiu'));
      if (!m.ligacao) void this.#visitar(m.id);
      this.#avisarIndice();
    }
    this.#fazerToco(m);
  }

  /** Acabou de vez e nada aqui espera resposta: do mundo fica só o espaço e o dono (`EntradaDoIndice.saiu`). */
  #fazerToco(m: MundoMontado): void {
    const x = this.#mundos.get(m.id);
    if (!(x instanceof Y.Map) || x.get('saiu') === true || !this.indice.podeEscrever) return;
    if (m.ciclo.estadoDoEspaco().estado !== 'definitivo' || m.ciclo.perguntas().length > 0) return;
    this.indice.mudar(() => {
      for (const k of ['nome', 'criado', 'mudou', 'donoNome']) x.delete(k);
      x.set('saiu', true);
    });
  }

  /** Outro aparelho da pessoa apagou ou restaurou um mundo: o índice chega antes do fim ou da volta, que estão no espaço dele. */
  #mudouOIndiceDoCiclo(): void {
    if (this.#fechado) return;
    const antes = this.#naLixeira;
    this.#naLixeira = new Set(this.indiceDoCiclo.lixeira().map((x) => x.doc));
    for (const w of this.#entradas()) {
      const doc = docDoEspaco(w.espaco.nome);
      const acabou = this.#naLixeira.has(doc);
      if (acabou !== antes.has(doc) && acabou !== this.#acabados.has(w.espaco.nome)) this.#esperarOFim(w, acabou, 0);
    }
    this.#avisarIndice();
  }

  /** Visita até o fim (ou a volta) anunciado chegar, com esperas que crescem; depois, fica para o passeio. */
  #esperarOFim(w: MundoNoIndice, acabou: boolean, vez: number): void {
    void this.#visitar(w.id).then(() => {
      const espera = ESPERAS_DO_INDICE[vez];
      if (this.#fechado || espera === undefined || this.#acabados.has(w.espaco.nome) === acabou || this.#naLixeira.has(docDoEspaco(w.espaco.nome)) !== acabou) return;
      this.#daquiA(espera, () => this.#esperarOFim(w, acabou, vez + 1));
    });
  }

  #daquiA(ms: number, f: () => void): void {
    if (this.#fechado) return;
    const r = setTimeout(() => {
      this.#relogios.delete(r);
      f();
    }, ms);
    this.#relogios.add(r);
  }

  #passearSempre(cada: number): void {
    void this.passear().then(() => this.#daquiA(cada, () => this.#passearSempre(cada)));
  }

  /**
   * Visita um mundo: liga, espera ficar em dia com a nuvem nos dois sentidos e desliga. Uma visita por vez. O da tela já está
   * ligado: só troca de novo. Devolve se ficou em dia.
   */
  #visitar(id: string): Promise<boolean> {
    const vez = this.#filaDeVisitas.then(async () => {
      if (this.#fechado || this.#abrindo === id) return false;
      if (this.#mundo?.id === id) {
        await this.#trocar(this.#mundo);
        return true;
      }
      const visita = { id, parar: false, fim: null as unknown as Promise<unknown> };
      const fim = this.#fazerVisita(id, () => visita.parar || this.#fechado);
      visita.fim = fim.catch(() => undefined);
      this.#visitando = visita;
      try {
        return await fim;
      } finally {
        this.#visitando = null;
      }
    });
    this.#filaDeVisitas = vez.catch(() => undefined);
    return vez.catch(() => false);
  }

  async #fazerVisita(id: string, parar: () => boolean): Promise<boolean> {
    const m = await this.#montar(id);
    this.#renovarChaves(m);
    await this.#carregarLista(m);
    if (parar()) return false;
    // quem foi tirado do mundo não recebe nem manda mais nada
    if (m.fora) return true;
    const antes = await this.#emDia(m);
    if (antes === 'sem-resposta') return false;
    // vivo e igual ao da nuvem: não há o que fazer, e nem é preciso abrir o mundo
    if (antes === 'sim' && this.#d.nuvem && m.ciclo.estadoDoEspaco().estado === 'vivo') return true;
    try {
      const doc = await this.#abrirDoc(m);
      await this.#ligar(m, doc);
      const fim = Date.now() + (this.#d.esperaDaNuvem ?? 10_000);
      for (;;) {
        // a líder decide o que chegou (outra aba pode ter a vez); o que ela escrever ainda tem de subir
        if (!m.ligacao?.lider || m.ligacao.lider.ehLider) await m.ciclo.conferir().catch(() => undefined);
        await Promise.all([doc.descarregar(), this.indiceDoCiclo.documento.descarregar()].map((p) => p.catch(() => undefined)));
        const agora = await this.#emDia(m);
        if (agora === 'sim') {
          this.#nomear(m, doc);
          this.#fazerToco(m);
          return true;
        }
        if (agora === 'sem-resposta' || parar() || Date.now() >= fim) return false;
        await dormir(this.#d.perguntarACada ?? 500);
      }
    } finally {
      await this.#desligarMundo(m);
    }
  }

  /** O mundo que está no índice sem nome (o que voltou depois do toco) o ganha de volta do conteúdo. */
  #nomear(m: MundoMontado, doc: Documento): void {
    const w = this.mundo(m.id);
    const nome = DocStore.hasWorld(doc.y) ? doc.y.getMap('meta').get('name') : null;
    if (w?.nome === '' && typeof nome === 'string' && nome !== '') this.tocar(m.id, nome);
  }

  /** Este aparelho e a nuvem têm o mesmo do mundo? Do que acabou, só conta o reservado: o conteúdo não anda mais. */
  async #emDia(m: MundoMontado): Promise<'sim' | 'nao' | 'sem-resposta'> {
    const perguntar = this.#d.nuvem;
    if (!perguntar) return 'sim';
    const nuvem = await perguntar(m.espaco).catch(() => null);
    if (!nuvem) return 'sem-resposta';
    const { estado } = m.ciclo.estadoDoEspaco();
    // depois das 48 h, quando todos responderam, a nuvem não guarda nem o fim
    if (estado === 'definitivo' && !nuvem.docs[m.ciclo.doc]) return 'sim';
    const docs = estado === 'vivo' ? [m.id, m.ciclo.doc] : [m.ciclo.doc];
    const meu = await resumoDoArmazem(this.#d.armazem, docs);
    return baixouTudo(meu, nuvem, docs, ehRevogado(m.porteiro)) && subiuTudo(meu, nuvem, docs) ? 'sim' : 'nao';
  }

  async #temConteudo(id: string): Promise<boolean> {
    const i = await this.#d.armazem.info(id);
    return i !== null && i !== undefined && !i.ciclo?.limpo;
  }

  /** O mundo de outra pessoa sai da lista desta e deste aparelho; no de quem o fez, nada muda. */
  async #sairDoMundo(id: string): Promise<void> {
    const m = await this.#montar(id);
    if (this.#mundo === m) await this.fecharMundo();
    const visita = this.#visitando;
    if (visita?.id === id) {
      visita.parar = true;
      await visita.fim;
    }
    this.indice.mudar(() => this.#mundos.delete(id));
    await this.indice.descarregar().catch(() => undefined);
    this.#d.guardado?.gravar(LISTA + m.espaco.nome, null);
    const so = await this.#soDesteEspaco(id, m.chaveiro);
    await this.#desmontar(id);
    if (!so) return;
    for (const doc of [id, m.ciclo.doc]) await this.#d.armazem.apagarDocumento(doc).catch(() => undefined);
  }

  /**
   * O que há neste aparelho com este id é um mundo que abre com estas chaves (ou não há nada)? O armazém é um só para todos os
   * documentos da pessoa, de todos os apps, e o id de um mundo dos outros veio de um link.
   */
  async #soDesteEspaco(id: string, chaveiro: Chaveiro): Promise<boolean> {
    const info = await this.#d.armazem.info(id);
    if (!info) return true;
    if (info.tipo !== TIPO_MUNDO) return false;
    for (const r of await this.#d.armazem.registros(id)) {
      if (r.bytes.length === 0 || ehDoCiclo(r.tipo)) continue;
      const e = lerEnvelope(r.bytes);
      const chave = e && chaveiro.daEpoca(e.epoca);
      if (!e || !chave || !abrirConteudo(e, chave)) return false;
    }
    return true;
  }

  /**
   * O mundo apagado antes da AP-6. O `docs/apagar` de então pode ter falhado: se a nuvem ainda tem o mundo, ele acaba agora
   * pela base, sem passar pela lixeira (a pessoa já o tinha apagado). Se não tem, sobra só o toco.
   */
  async #acabarAntigo(w: EntradaDoIndice): Promise<void> {
    const nuvem = this.#d.nuvem ? await this.#d.nuvem(w.espaco).catch(() => null) : null;
    if (!nuvem) return;
    if (nuvem.docs[w.id]) {
      const m = await this.#montar(w.id);
      await this.#visitar(w.id);
      if (m.ciclo.estadoDoEspaco().estado !== 'vivo') return;
      await m.ciclo.apagarEspaco(w.nome);
      await m.ciclo.apagarDeVez([m.ciclo.doc]);
      await this.#visitar(w.id);
      return;
    }
    const x = this.#mundos.get(w.id);
    if (x instanceof Y.Map && this.indice.podeEscrever) this.indice.mudar(() => x.set('saiu', true));
  }

  // ---------- as cópias ----------

  /** O documento que recebe uma cópia enquanto ela não vira um mundo: só na memória. */
  #rascunho(): Promise<Documento> {
    const id = uuid4();
    return Documento.abrir({
      id,
      tipo: TIPO_MUNDO,
      armazem: new ArmazemMemoria(),
      identidade: this.#d.identidade,
      chaveiro: chaveiroDaPessoa(id, this.#d.geracoes()),
      porteiro: this.#d.porteiro,
      canal: null,
    });
  }

  async #copiaVira(m: MundoMontado, copia: Documento): Promise<void> {
    try {
      await this.#mundoNovoDe(m, copia.y);
    } finally {
      await copia.fechar().catch(() => undefined);
    }
  }

  /**
   * Um mundo novo desta pessoa com o conteúdo de `y`, sem trocar o da tela. Só entra no índice depois de gravado; se algo
   * falha, a pergunta continua aberta. Quem chama é o ciclo de `m`, que está esperando: nada aqui espera por ele.
   */
  async #mundoNovoDe(m: MundoMontado, y: Y.Doc | null): Promise<void> {
    if (!y || !DocStore.hasWorld(y)) throw new ErroDoMaker('nao-chegou');
    const id = uuid4();
    const espaco = novoEspaco(this.pessoa);
    const nome = y.getMap('meta').get('name');
    const doc = await Documento.abrir({
      id,
      tipo: TIPO_MUNDO,
      armazem: this.#d.armazem,
      identidade: this.#d.identidade,
      chaveiro: chaveiroDoEspaco(id, null, this.pessoa, this.#d.geracoes()),
      porteiro: this.#d.porteiro,
      canal: null,
    });
    try {
      await copiarDocumento(y, doc, { raizes: RAIZES_DO_MUNDO });
    } catch (e) {
      await doc.fechar().catch(() => undefined);
      await this.#d.armazem.apagarDocumento(id).catch(() => undefined);
      throw e;
    }
    await doc.fechar();
    this.#porNoIndice(id, espaco, typeof nome === 'string' && nome !== '' ? nome : (this.#entrada(m.id)?.nome ?? ''), null);
    await this.indice.descarregar();
    void this.#visitar(id);
  }
}
