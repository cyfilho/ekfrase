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
 * - **O MARCO DA SAÍDA E A LISTA POR QUALQUER CAMINHO (X13-6):** ao tirar alguém, a lista diz até onde vão os envelopes de cada
 *   aparelho dessa pessoa, e o que passa disso não entra por caminho nenhum. A lista anda também entre aparelhos; de dois ramos fica o
 *   que a base escolhe, e o dono refaz no que ficou o que tinha pedido no outro.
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
  type ConviteDaPonte,
  type DIAS_DO_CONVITE,
  docDoEspaco,
  Documento,
  ehDoCiclo,
  entregarEpoca,
  entregarParaMim,
  epocaDosRamos,
  escreverLink,
  espacoDoDocDoEspaco,
  finsValendo,
  geracaoMaisNova,
  guardarPerdidas,
  IndiceDoCiclo,
  juntarMarcos,
  lerCiclo,
  lerEntrada,
  lerEnvelope,
  lerLink,
  lerListaDaPonte,
  lerPerdidas,
  linhasDoMarco,
  membrosSemAChave,
  montarEntrada,
  nomeDasAbas,
  nomeDoEspacoDe,
  novoSegredoDeConvite,
  oQueRefazer,
  PorteiroComLista,
  preencherChaveiro,
  preencherChaveiroDoCiclo,
  TIPO_DO_INDICE_DO_CICLO,
  Y,
  type AcaoDeMembros,
  type Armazem,
  type CamposDaEntrada,
  type CanalDeAbas,
  type ConflitoDeAparelho,
  type Entrega,
  type EntradaDeMembros,
  type EstadoDosMembros,
  type GuardaDeTextos,
  type Lider,
  type LinhaDoMarco,
  type ListaDaPonte,
  type ListaJuntada,
  type Papel,
  type Pergunta,
  type PonteDosMembros,
  type Porteiro,
  type RespostaDaEntrada,
  type RespostaDaPessoa,
  type TipoDeRaiz,
} from '@ekfrase/sincronia';

// a lista de membros pela ponte e o guardado dela são da base desde a AP-7 (`lista-de-membros.ts` da sincronia)
export { DIAS_DO_CONVITE, type GuardaDeTextos as Guardado, type PonteDosMembros } from '@ekfrase/sincronia';
import {
  baixouTudo,
  ficarEmDia,
  foiRevogado,
  nomeDoEspaco,
  novoEspaco,
  resumoDoArmazem,
  Sincronizador,
  subiuTudo,
  TransporteAparelho,
  Visitas,
  type AppNaMidia,
  type EmDia,
  type EstadoDaRede,
  type Espaco,
  type ListaDoEspaco,
  type ResumoDaNuvem,
  type Transporte,
} from '@ekfrase/transporte';
import { ehDaNuvem } from '@ekfrase/transporte/caminhos';
import { bytesToHex, randomBytes } from '@noble/hashes/utils.js';

/** O tipo do documento de um mundo (o `donoDe` do `ekfrase.app.json`). */
export const TIPO_MUNDO = 'mundo';
export const TIPO_INDICE = 'maker-mundos';
const DIA = 86_400_000;
/** As raízes do Y.Doc de um mundo (`packages/maker-doc`), para a cópia: todas são mapas. */
const RAIZES_DO_MUNDO: Readonly<Record<string, TipoDeRaiz>> = { meta: 'mapa', world: 'mapa', edits: 'mapa', entities: 'mapa', features: 'mapa', annotations: 'mapa', plugins: 'mapa' };
/** O primeiro passeio espera a tela abrir o mundo dela. */
const ANTES_DO_PASSEIO = 5_000;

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
  readonly guardado?: GuardaDeTextos;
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
  readonly porteiro: PorteiroComLista;
  ciclo: CicloDoEspaco;
  doc: Documento | null;
  ligacao: Ligacao | null;
  lista: ListaDaPonte | null;
  estado: EstadoDosMembros | null;
  fora: boolean;
  ultimaBusca: number;
  buscando: Promise<void> | null;
  vigia: ReturnType<typeof setInterval> | null;
  /**
   * O `#completar` de quando o mundo abriu na tela (`null` = fechado, ou só em visita). A base depois da revogação (RA-5/S1)
   * espera por ele, para sair na época nova do dono; por isso o porteiro das bases só vale com o `completo`.
   */
  completando: Promise<void> | null;
  completo: boolean;
}

const dormir = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
const ENDERECO = /^[0-9a-f]{32}$/;
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const LISTA = 'ekfrase.maker.membros.';
/** O mesmo, com as entradas do ramo da lista que perdeu (X13-6). */
const PERDIDAS = 'ekfrase.maker.membros-perdidas.';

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
  readonly #visitas = new Visitas({ visitar: (id, _sentidos, sinal) => this.#visitar(id, sinal), passeio: () => this.#umPasseio() });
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
    m.#ligacaoDoIndice = await m.#sincronizar('indice', [indice, ciclo], () => d.porteiro);
    const cada = d.passeio ?? 600_000;
    m.#visitas.passearACada(cada, Math.min(cada, ANTES_DO_PASSEIO));
    return m;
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
      await this.#visitas.parar(id);
      const m = await this.#montar(id);
      this.#renovarChaves(m);
      await this.#carregarLista(m);
      const doc = await this.#abrirDoc(m);
      this.#mundo = m;
      await this.#ligar(m, doc);
      const vigiar = this.#d.vigiarLista ?? 60_000;
      if (vigiar > 0 && this.#d.membros) m.vigia = setInterval(() => void this.#atualizar(m), vigiar);
      m.completando = this.#completar(m)
        .catch(() => undefined)
        .then(() => {
          m.completo = this.#mundo === m;
          if (m.completo) void m.ligacao?.sinc.conferirRevogacoes();
        });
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
    m.completando = null;
    m.completo = false;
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
    if (this.#mundo?.id !== id) await this.#visitas.visitar(id);
    const m = await this.#montar(id);
    await m.ciclo.apagarEspaco(w.nome);
    // o que não estava na tela já ganhou a visita dele no `#mudouOCiclo`
    if (this.#mundo !== m) return;
    await this.fecharMundo();
    void this.#visitas.visitar(id);
  }

  /** O que a pergunta antes de apagar (`ApagarEspaco`) precisa: quem mais escreveu no mundo, e apagar. */
  paraApagar(id: string): Pick<CicloDoEspaco, 'escritores' | 'apagarEspaco'> {
    return {
      escritores: async () => {
        const m = await this.#montar(id);
        const emDia = this.#mundo === m ? (await this.#emDia(m)) === 'sim' : await this.#visitas.visitar(id);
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
        void this.#visitas.visitar(id);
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
    return this.#visitas.passear();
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
   * Por onde o mundo aberto anda, para os cursores (a nota do RA-4/B1): `nuvem` se um dos caminhos é a nuvem da conta (a ponte ou um Servidor
   * Ekfrase, onde a lista assinada diz o nome de cada um); `local` se só há caminhos sem nuvem (a rede local, o par), onde
   * só o nome do aparelho aparece. Sem mundo aberto, `nuvem`.
   */
  modoDosCursores(): 'nuvem' | 'local' {
    const t = this.#mundo?.ligacao?.transportes;
    return !t || t.some((x) => ehDaNuvem(x.id)) ? 'nuvem' : 'local';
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
    await this.#porPapel(this.#doDono(), pessoa, papel);
  }

  async #porPapel(m: MundoMontado, pessoa: string, papel: 'editor' | 'leitor'): Promise<void> {
    const r = await this.#escrever(m, 'papel', () => {
      const x = m.estado?.membros.get(pessoa);
      return x && x.papel !== papel ? { pessoa: publicasParaJson(x.publicas), papel, chaves: [] } : null;
    });
    if (r !== 'ok') throw new ErroDoMaker(r === 'rede' ? 'sem-rede' : 'recusado');
  }

  /**
   * Tira alguém do mundo aberto (só o dono): a época nova (a da geração mais nova deste aparelho), entregue só a quem fica, o marco da
   * saída e uma base na época nova. O que a pessoa já viu fica com ela.
   */
  async tirar(pessoa: string): Promise<void> {
    const m = this.#doDono();
    await this.#tirarDaLista(m, pessoa);
    await this.#marcar(m);
    // a época nova já está no chaveiro (o #usarLista a refez): uma base nela, para quem fica ler sem a história de antes
    if (m.doc && !m.doc.y.isDestroyed) await m.doc.fazerBase().catch(() => undefined);
  }

  async #tirarDaLista(m: MundoMontado, pessoa: string): Promise<void> {
    const r = await this.#escrever(m, 'sai', () => {
      const s = m.estado;
      const alvo = s?.membros.get(pessoa);
      if (!s || !alvo) return null;
      const ger = this.#d.geracoes();
      const g = geracaoMaisNova(ger);
      const nova = epocaSeguinte(Math.max(s.atual, epocaDosRamos(this.#perdidas(m))), g);
      if (nova === null) throw new ErroDoMaker('sem-geracao');
      const chave = chaveDoDono(ger.get(g) as Uint8Array, m.id, nova);
      const ficam = [...s.membros.keys()].filter((p) => p !== pessoa);
      return { pessoa: publicasParaJson(alvo.publicas), epoca: nova, chaves: this.#entregas(m, chave, ficam) };
    });
    if (r !== 'ok') throw new ErroDoMaker(r === 'rede' ? 'sem-rede' : 'recusado');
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

  /** O porteiro aprendeu certificados ou revogações: os avisos e as bases são conferidos de novo. Devolve quantas bases fez. */
  async porteiroMudou(): Promise<number> {
    const m = this.#mundo;
    const feitas = await Promise.all([this.#ligacaoDoIndice?.sinc.porteiroMudou(), Promise.resolve(m?.completando).then(() => m?.ligacao?.sinc.porteiroMudou())]);
    return feitas.reduce<number>((a, b) => a + (b ?? 0), 0);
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
    await this.fecharMundo();
    await this.#visitas.fechar();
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
   * Junta à lista daqui uma que chegou (da ponte, a guardada, ou por outro caminho com `doServidor` falso), passa a usar a que vale e
   * completa o chaveiro. `null` = a que chegou não confere, e nada muda. Na lista `v: 1` só o dono abre épocas, e a chave de cada uma
   * sai da geração dele: o mesmo número em dois ramos é a mesma chave, e nenhuma precisa ser esquecida.
   */
  #usarLista(m: MundoMontado, r: ListaDaPonte, doServidor = true): ListaJuntada | null {
    const j = m.porteiro.juntar(m.espaco.nome, m.lista, m.estado, r, doServidor, this.#agora());
    if (!j) return null;
    m.lista = j.lista;
    m.estado = j.estado;
    if (j.estado) m.fora = m.dono !== this.pessoa && !j.estado.membros.has(this.pessoa);
    guardarPerdidas(this.#d.guardado, PERDIDAS + m.espaco.nome, j);
    this.#renovarChaves(m);
    // os outros caminhos a levam adiante, e o que passou do marco de quem saiu sai daqui
    if (j.mudou) void m.ligacao?.sinc.listaMudou(m.espaco.nome).catch(() => undefined);
    this.#avisarMembros();
    return j;
  }

  #guardarLista(m: MundoMontado): void {
    this.#d.guardado?.gravar(LISTA + m.espaco.nome, JSON.stringify(m.lista));
  }

  /** A lista veio por outro caminho (o pendrive, outro aparelho). A nuvem fica para depois: quem entregou espera por isto. */
  async #recebeuLista(m: MundoMontado, lista: ListaDoEspaco): Promise<void> {
    const r = lerListaDaPonte({ ...lista, nomes: {} });
    if (!r || !this.#usarLista(m, r, false)?.mudou) return;
    this.#guardarLista(m);
    void this.#atualizar(m, true);
  }

  /** As entradas do ramo da lista que perdeu e que este aparelho ainda não tratou; `soAsDaqui` = as que ele pode refazer. */
  #perdidas(m: MundoMontado, soAsDaqui = false): readonly EntradaDeMembros[] {
    return lerPerdidas(this.#d.guardado, PERDIDAS + m.espaco.nome, soAsDaqui);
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
    const j = this.#usarLista(m, r);
    if (j) this.#guardarLista(m);
    // a nuvem ficou para trás do que chegou por outro caminho
    if (j?.atrasada && !m.fora) await p.levar?.(m.espaco.nome, j.lista.registro).catch(() => false);
  }

  /** Lê a lista de novo; se ela mudou (uma pessoa, uma época), a troca refaz o que foi recusado. `mudou` = já tinha mudado antes. */
  #atualizar(m: MundoMontado, mudou = false): Promise<void> {
    if (m.buscando) return mudou ? m.buscando.then(() => this.#atualizar(m, true)) : m.buscando;
    const antes = mudou ? null : `${m.estado?.ultimo.id ?? ''}|${m.chaveiro.epocas().length}`;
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
   * (`null` = não precisa mais): outro aparelho escreveu antes (`ordem`) → lê a lista e assina outra vez; a nuvem tem envelopes que o
   * marco não conta (`atrasado`) → `faltam` recebe as linhas. `'ok'` ou o código da recusa (`rede` = sem resposta).
   */
  async #escrever(m: MundoMontado, acao: AcaoDeMembros, campos: () => CamposDaEntrada | null | Promise<CamposDaEntrada | null>, faltam?: (linhas: readonly LinhaDoMarco[]) => void): Promise<string> {
    const p = this.#d.membros;
    if (!p) return 'rede';
    for (let i = 0; i < 3; i++) {
      const c = await campos();
      if (!c) return 'ok';
      const e = montarEntrada({ identidade: this.#d.identidade, certificado: this.#d.certificado }, m.espaco.nome, m.estado?.ultimo ?? null, acao, c, this.#agora());
      const r: RespostaDaEntrada = await p.escrever(m.espaco.nome, e).catch(() => ({ ok: false, erro: 'rede' }));
      if (r.ok) {
        const base = m.lista ?? { registro: [], aparelhos: [], declaracoes: [], nomes: {} };
        this.#usarLista(m, { ...base, registro: [...base.registro, e] });
        await this.#carregarLista(m);
        return 'ok';
      }
      if (r.erro === 'atrasado' && faltam) faltam(r.linhas ?? []);
      else if (r.erro !== 'ordem') return r.erro;
      else await this.#carregarLista(m);
    }
    return 'ordem';
  }

  /**
   * O marco da saída: até onde valem as cadeias de quem saiu, pelo que há aqui e na nuvem. Sem conseguir, a lista diz que ele falta e o
   * `#completar` tenta de novo.
   */
  async #marcar(m: MundoMontado): Promise<void> {
    let daNuvem: readonly LinhaDoMarco[] = [];
    const campos = async () => {
      const daqui = m.estado && (await linhasDoMarco(this.#d.armazem, m.porteiro, m.estado, [m.id, ...m.ciclo.documentosDoCiclo(), m.ciclo.doc]));
      return daqui && { marco: juntarMarcos(daqui, daNuvem) };
    };
    await this.#escrever(m, 'marco', campos, (linhas) => void (daNuvem = juntarMarcos(daNuvem, linhas))).catch(() => undefined);
  }

  /**
   * O que este aparelho tinha assinado num ramo da lista que perdeu para outro (membros §9): pede de novo o que ainda faz sentido. Sem
   * rede, fica para a próxima.
   */
  async #refazerPerdidas(m: MundoMontado): Promise<void> {
    if (this.#perdidas(m).length === 0 || !m.estado || !this.#d.membros) return;
    let caiu = false;
    const escrever = async (acao: AcaoDeMembros, campos: () => CamposDaEntrada | null) => void ((await this.#escrever(m, acao, campos)) === 'rede' && (caiu = true));
    const seCaiu = (e: unknown) => void (e instanceof ErroDoMaker && e.codigo === 'sem-rede' && (caiu = true));
    for (const x of oQueRefazer(m.estado, this.#perdidas(m, true), this.eu)) {
      if (x.acao === 'aceita') {
        const { pessoa, papel, alvo, segredo, chaves } = x.entrada;
        await escrever('aceita', () => (m.fora ? ({ pessoa, papel, alvo, segredo, chaves } as CamposDaEntrada) : null));
      } else if (m.dono !== this.pessoa) continue;
      else if (x.acao === 'sai') await this.#tirarDaLista(m, x.pessoa).catch(seCaiu);
      else if (x.acao === 'papel') await this.#porPapel(m, x.pessoa, x.papel as 'editor' | 'leitor').catch(seCaiu);
      else if (x.acao === 'cancela') await escrever('cancela', () => ({ alvo: x.alvo }));
      else if (x.acao === 'guarda') await escrever('guarda', () => ({ guarda: x.guarda }));
    }
    if (caiu || (await this.#trocarAChave(m)) === 'rede') return;
    this.#d.guardado?.gravar(PERDIDAS + m.espaco.nome, null);
  }

  /** A época nova que falta: o dono revogou um aparelho dele, ou o ramo da lista que perdeu entregou uma época a quem não está na de agora. */
  async #trocarAChave(m: MundoMontado): Promise<string> {
    if (m.dono !== this.pessoa) return 'ok';
    const ger = this.#d.geracoes();
    const g = geracaoMaisNova(ger);
    return this.#escrever(m, 'epoca', () => {
      const s = m.estado;
      const perdida = epocaDosRamos(this.#perdidas(m));
      if (!s || (g <= (geracaoDaEpoca(s.atual) ?? g) && (perdida === 0 || s.atual > perdida))) return null;
      const nova = epocaSeguinte(Math.max(s.atual, perdida), g);
      if (nova === null) return null;
      return { epoca: nova, chaves: this.#entregas(m, chaveDoDono(ger.get(g) as Uint8Array, m.id, nova), [...s.membros.keys()]) };
    });
  }

  /**
   * O que o dono faz ao abrir um mundo compartilhado: uma geração mais nova que a da época de agora (revogou um aparelho
   * dele) → a época nova (`epoca`), entregue a todos os membros; o marco de quem saiu sem um; um membro sem a chave da época de agora
   * (entrou por um link de antes dela) → a entrada `papel` com o mesmo papel e a entrega. Antes, para todos, o que se perdeu num ramo.
   */
  async #completar(m: MundoMontado): Promise<void> {
    if (!m.estado || !this.#d.membros || m.ciclo.estadoDoEspaco().estado !== 'vivo') return;
    await this.#refazerPerdidas(m);
    if (m.dono !== this.pessoa) return;
    await this.#trocarAChave(m);
    await this.#marcar(m);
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
   * que chega vem pelo canal. O `porteiro` é o das bases depois da revogação (`null` = agora nenhuma).
   */
  async #sincronizar(nome: string, partes: readonly Parte[], porteiro: () => Porteiro | null, mundo: MundoMontado | null = null): Promise<Ligacao> {
    const lider = this.#d.lider(`${nomeDasAbas(this.pessoa)}:maker:${nome}`);
    const transportes = this.#d.caminhos();
    const sinc = new Sincronizador({
      armazem: this.#d.armazem,
      abrir: async (id, esp) => partes.find((p) => p.doc.id === id && p.espaco.nome === esp)?.doc ?? null,
      ciclo: (esp) => (mundo?.espaco.nome === esp ? mundo.ciclo : null),
      transportes,
      aparelho: new TransporteAparelho(this.#d.canal),
      lider,
      ...(this.#d.conflitos ? { conflitos: this.#d.conflitos } : {}),
      bases: { porteiro, nuvem: this.#d.nuvem, espera: this.#d.esperaDaNuvem, parar: () => this.#fechado },
      ...(mundo
        ? {
            listas: {
              eu: this.eu,
              porteiro: () => mundo.porteiro,
              ler: async () => (mundo.estado && mundo.lista && !mundo.fora ? { registro: mundo.lista.registro as EntradaDeMembros[], aparelhos: mundo.lista.aparelhos, declaracoes: mundo.lista.declaracoes } : null),
              recebeu: (_, lista) => this.#recebeuLista(mundo, lista),
              // (a busca que já ia pode ter lido a lista de antes)
              nuvemMudou: () => void (mundo.buscando ?? Promise.resolve()).then(() => this.#atualizar(mundo)).catch(() => undefined),
            },
          }
        : {}),
    });
    const parar = [...partes.map((p) => sinc.vigiar(p.doc)), sinc.aoMudar(() => this.#avisarRede())];
    if (lider && !lider.ehLider) await Promise.race([lider.quandoLider(), dormir(1500)]);
    for (const { espaco, doc } of partes) await sinc.abrirEspaco(espaco.nome, async () => [doc.id], espaco.sal);
    return { sinc, transportes, lider, parar };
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
      porteiro: new PorteiroComLista(this.#d.porteiro, this.pessoa, dono, () => this.#desconhecido(m)),
      ciclo: null as unknown as CicloDoEspaco,
      doc: null,
      ligacao: null,
      lista: null,
      estado: null,
      fora: false,
      ultimaBusca: 0,
      buscando: null,
      vigia: null,
      completando: null,
      completo: false,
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
    m.ligacao = await this.#sincronizar(`mundo:${m.id}`, [{ doc, espaco: m.espaco }], () => (m.completo ? m.porteiro : null), m);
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
      if (!m.ligacao) void this.#visitas.visitar(m.id);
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
      if (acabou !== antes.has(doc) && acabou !== this.#acabados.has(w.espaco.nome)) {
        this.#visitas.esperarOAnunciado(w.id, () => this.#naLixeira.has(doc) === acabou && this.#acabados.has(w.espaco.nome) !== acabou);
      }
    }
    this.#avisarIndice();
  }

  /** Uma volta pelos mundos que não estão na tela. */
  async #umPasseio(): Promise<void> {
    for (const w of this.#entradas()) {
      if (this.#fechado) return;
      // o mundo de outra pessoa que saiu da lista antes da AP-6 fica como está
      if (w.apagado && (w.dono !== this.pessoa || w.saiu)) continue;
      if (w.apagado) await this.#acabarAntigo(w).catch(() => undefined);
      else if (!w.saiu || (await this.#temConteudo(w.id))) await this.#visitas.visitar(w.id);
    }
  }

  /** A visita de um mundo (quem a chama é o `Visitas`, uma por vez). O da tela já está ligado: só troca de novo. */
  async #visitar(id: string, sinal: AbortSignal): Promise<boolean> {
    if (this.#fechado || this.#abrindo === id) return false;
    const daMidia = this.#daMidia.get(id);
    this.#daMidia.delete(id);
    if (this.#mundo?.id === id) {
      if (this.#mundo.ligacao) await daMidia?.(this.#mundo.ligacao.sinc);
      await this.#trocar(this.#mundo);
      return true;
    }
    const m = await this.#montar(id);
    this.#renovarChaves(m);
    await this.#carregarLista(m);
    if (sinal.aborted) return false;
    // quem foi tirado do mundo não recebe nem manda mais nada
    if (m.fora) return true;
    if (!daMidia) {
      const antes = await this.#emDia(m);
      if (antes === 'sem-resposta') return false;
      // vivo e igual ao da nuvem: não há o que fazer, e nem é preciso abrir o mundo
      if (antes === 'sim' && this.#d.nuvem && m.ciclo.estadoDoEspaco().estado === 'vivo') return true;
    }
    try {
      const doc = await this.#abrirDoc(m);
      await this.#ligar(m, doc);
      if (daMidia && m.ligacao) {
        await daMidia(m.ligacao.sinc);
        await doc.descarregar();
        this.#nomear(m, doc);
      }
      const emDia = await ficarEmDia({
        antes: async () => {
          // a líder decide o que chegou (outra aba pode ter a vez); o que ela escrever ainda tem de subir
          if (!m.ligacao?.lider || m.ligacao.lider.ehLider) await m.ciclo.conferir().catch(() => undefined);
          await Promise.all([doc.descarregar(), this.indiceDoCiclo.documento.descarregar()].map((p) => p.catch(() => undefined)));
        },
        conferir: () => this.#emDia(m),
        espera: this.#d.esperaDaNuvem ?? 10_000,
        cada: this.#d.perguntarACada,
        sinal,
      });
      if (!emDia) return false;
      this.#nomear(m, doc);
      this.#fazerToco(m);
      return true;
    } finally {
      await this.#desligarMundo(m);
    }
  }

  /** O que veio numa mídia para cada mundo: entra na visita dele, que é uma por vez e já sabe abrir e fechar. */
  readonly #daMidia = new Map<string, (s: Sincronizador) => Promise<void>>();

  /** O Maker inteiro numa mídia (M1, `docs/ARQUITETURA.md` §7.6.1): os índices primeiro e cada mundo, também os que acabaram. */
  paraAMidia(): AppNaMidia {
    const dosIndices = async () => (await this.#ligacaoDoIndice?.sinc.espacosParaLevar()) ?? [];
    return {
      app: 'maker',
      armazem: this.#d.armazem,
      descarregar: () => this.descarregar(),
      contar: (docs) => {
        const vistos = new Set(docs.map((d) => d.espaco));
        return this.#entradas().filter((w) => vistos.has(w.espaco.nome)).length;
      },
      espacos: async () => {
        const saida = await dosIndices();
        for (const w of this.#entradas()) {
          if (w.saiu) continue;
          const m = await this.#montar(w.id).catch(() => null);
          if (!m || m.fora) continue;
          const { lista } = m;
          saida.push({
            espaco: m.espaco.nome,
            docs: [...new Set([m.id, m.ciclo.doc, ...m.ciclo.documentosDoCiclo()])],
            lista: m.estado && lista ? { registro: lista.registro as EntradaDeMembros[], aparelhos: lista.aparelhos, declaracoes: lista.declaracoes } : null,
          });
        }
        return saida;
      },
      comEspaco: async (espaco, f) => {
        if ((await dosIndices()).some((e) => e.espaco === espaco)) {
          if (!this.#ligacaoDoIndice) return false;
          await f(this.#ligacaoDoIndice.sinc);
          await this.descarregar();
          return true;
        }
        const w = this.#entradas().find((x) => x.espaco.nome === espaco);
        if (!w || this.#fechado) return false;
        let feito = false;
        const receber = async (s: Sincronizador) => {
          await f(s);
          feito = true;
        };
        // a pessoa está abrindo este mundo, e ele pode estar esperando justamente o que a mídia trouxe
        for (let vez = 0; this.#abrindo === w.id && vez < 100; vez++) {
          const l = this.#mundo?.id === w.id ? this.#mundo.ligacao : null;
          if (l) {
            await receber(l.sinc);
            return true;
          }
          await dormir(100);
        }
        this.#daMidia.set(w.id, receber);
        await this.#visitas.visitar(w.id);
        this.#daMidia.delete(w.id);
        return feito;
      },
    };
  }

  /** Este aparelho sabe pela nuvem os fins definitivos? */
  get temNuvem(): boolean {
    return this.#ligacaoDoIndice?.sinc.temNuvem ?? false;
  }

  /** O mundo que está no índice sem nome (o que voltou depois do toco) o ganha de volta do conteúdo. */
  #nomear(m: MundoMontado, doc: Documento): void {
    const w = this.mundo(m.id);
    const nome = DocStore.hasWorld(doc.y) ? doc.y.getMap('meta').get('name') : null;
    if (w?.nome === '' && typeof nome === 'string' && nome !== '') this.tocar(m.id, nome);
  }

  /** Este aparelho e a nuvem têm o mesmo do mundo? Do que acabou, só conta o reservado: o conteúdo não anda mais. */
  async #emDia(m: MundoMontado): Promise<EmDia> {
    const perguntar = this.#d.nuvem;
    if (!perguntar) return 'sim';
    const nuvem = await perguntar(m.espaco).catch(() => null);
    if (!nuvem) return 'sem-resposta';
    const { estado } = m.ciclo.estadoDoEspaco();
    // depois das 48 h, quando todos responderam, a nuvem não guarda nem o fim
    if (estado === 'definitivo' && !nuvem.docs[m.ciclo.doc]) return 'sim';
    const docs = estado === 'vivo' ? [m.id, m.ciclo.doc] : [m.ciclo.doc];
    const meu = await resumoDoArmazem(this.#d.armazem, docs);
    return baixouTudo(meu, nuvem, docs, foiRevogado(m.porteiro)) && subiuTudo(meu, nuvem, docs) ? 'sim' : 'nao';
  }

  async #temConteudo(id: string): Promise<boolean> {
    const i = await this.#d.armazem.info(id);
    return i !== null && i !== undefined && !i.ciclo?.limpo;
  }

  /** O mundo de outra pessoa sai da lista desta e deste aparelho; no de quem o fez, nada muda. */
  async #sairDoMundo(id: string): Promise<void> {
    const m = await this.#montar(id);
    if (this.#mundo === m) await this.fecharMundo();
    await this.#visitas.parar(id);
    this.indice.mudar(() => this.#mundos.delete(id));
    await this.indice.descarregar().catch(() => undefined);
    for (const k of [LISTA, PERDIDAS]) this.#d.guardado?.gravar(k + m.espaco.nome, null);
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
      await this.#visitas.visitar(w.id);
      if (m.ciclo.estadoDoEspaco().estado !== 'vivo') return;
      await m.ciclo.apagarEspaco(w.nome);
      await m.ciclo.apagarDeVez([m.ciclo.doc]);
      await this.#visitas.visitar(w.id);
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
    void this.#visitas.visitar(id);
  }
}
