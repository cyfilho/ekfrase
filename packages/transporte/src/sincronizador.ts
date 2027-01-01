// SPDX-License-Identifier: MPL-2.0

/**
 * O SINCRONIZADOR: liga os documentos de um aparelho aos caminhos (§7.3). Só a aba LÍDER (o `Lider` da X3) liga os
 * caminhos de fora; nas outras, eles aparecem como `outra-aba` e tudo anda pelo canal do aparelho.
 *
 * - O que sai: todo envelope deste aparelho (o `aoSair` dos documentos que ele vigia, e o que as outras abas gravaram,
 *   que chega pelo caminho `aparelho`) vai a cada caminho ligado, se couber no limite dele.
 * - O que chega: passa pelo `Documento` (a mesma conferência para todo caminho, §6.3) e o que foi aceito segue para os
 *   OUTROS caminhos (o que veio do pendrive vai à nuvem, e o contrário).
 * - Ao ligar um caminho (e quando ele volta), a troca "o que eu tenho" (`Fonte`): cada lado manda só o que falta.
 * - Usar vários caminhos ao mesmo tempo é normal: o CRDT ignora o que chega repetido.
 * - UM DOCUMENTO PERTENCE A UM ESPAÇO (R2e M2): o que chega por um espaço para um documento de outro é ignorado; o
 *   documento novo fica do espaço por onde chegou o primeiro envelope aceito; o que sai vai só pelo espaço dele.
 * - O CICLO DE VIDA (AP-1): com o `CicloDoEspaco` do app, o documento reservado do espaço (`_espaco.<espaço>`) e os que
 *   acabaram também andam; o fim, a volta e o ciente que chegam fazem o ciclo conferir; o que a nuvem recusou porque o
 *   documento acabou vai a ele; e depois de uma volta a troca é feita de novo, com o que tinha sido recusado.
 * - A BASE DEPOIS DA REVOGAÇÃO (RA-5/S1, RA-3/M1; aqui desde a AP-7): com a opção `bases`, cada espaço que abre é conferido
 *   uma vez, à parte: o documento com envelopes de um aparelho revogado (e, com `maxSemBase`, o de cadeia longa) ganha uma
 *   base deste aparelho depois de baixar o que a nuvem tem dele. Confere de novo quando o app diz `porteiroMudou()`. Toda aba
 *   confere o que tem aberto, não só a líder: a líder pode ainda não saber da revogação.
 * - O QUE CHEGOU CEDO (X13-5): o texto de um aparelho que o porteiro ainda não conhece é recusado, e o cursor da nuvem já
 *   passou por ele. O Sincronizador pergunta ao porteiro (`bases.porteiro`) de tempos em tempos e, quando ele conhece o
 *   aparelho, faz a troca do espaço de novo, uma vez por aparelho.
 * - A LISTA DE MEMBROS E O MARCO (X13-6): com a opção `listas`, a lista de cada espaço vai no pacote e no fio entre aparelhos, e a que
 *   chega vai ao app antes dos envelopes. Quando a lista muda (`listaMudou`) e ao abrir um espaço, antes da troca, o que passou do marco
 *   de quem saiu e já estava aqui é adotado ou descartado (`Documento.conferirMarco`), só na aba líder.
 */
import {
  alemDoMarco,
  contarForaDaBase,
  ehDocDoEspaco,
  ehDoCiclo,
  ehEnvelopeDeVolta,
  ehEnvelopeDoCiclo,
  ErroDeSincronia,
  espacoDoDocDoEspaco,
  lerEnvelope,
  MAX_SEM_BASE,
  MUDANCAS_POR_BASE,
  podaDe,
  refazerBaseSeLonga,
  refazerBaseSeRevogado,
  temAparelhoRevogado,
  type Armazem,
  type CicloDoEspaco,
  type ConflitoDeAparelho,
  type Documento,
  type Lider,
  type Porteiro,
  type Recebido,
} from '@ekfrase/sincronia';
import type { CertificadoDeAparelho } from '@ekfrase/identidade';
import type { TransporteAparelho } from './aparelho.ts';
import type { Espaco } from './espaco.ts';
import type { ListaDoEspaco } from './lista.ts';
import { lerPacote, montarPacote, type DaPessoaNoPacote, type ErroDoPacote, type EspacoNoPacote, type PacoteLido, type Vetores } from './pacote.ts';
import { esperarBaixar, faltaNoOutro, foiRevogado, resumoDoArmazem, type Resumo } from './troca.ts';
import { cabe, desligado, type Capacidade, type Chegada, type Definitivo, type Fonte, type Limite, type Recusa, type Transporte } from './transporte.ts';
import type { Identidade } from '@ekfrase/identidade';

/** O que o Sincronizador usa do `CicloDoEspaco`. */
export type CicloNaRede = Pick<CicloDoEspaco, 'doc' | 'reservado' | 'documentosDoCiclo' | 'conferir' | 'recusou' | 'nuvemDisse' | 'temFim' | 'acabou'>;

/** Como o Sincronizador faz a base depois da revogação (e a da cadeia longa) nos documentos do app. */
export interface OpcoesDasBases {
  /** Quem escreve no espaço: é ele que diz qual aparelho foi revogado. `null` = agora não (este espaço fica sem base). */
  readonly porteiro: (espaco: string) => Porteiro | null;
  /**
   * O que a nuvem tem do espaço (`null` = não respondeu): a base espera o documento baixar tudo. Sem isto não há nuvem, e o
   * documento já está em dia.
   */
  readonly nuvem?: ((espaco: Espaco) => Promise<Resumo | null>) | null | undefined;
  /** Quanto esperar a nuvem, por documento (ms; 10 s). Sem ficar em dia, a base fica para a próxima abertura. */
  readonly espera?: number | undefined;
  /** `abertos` (o padrão) = só os documentos vigiados; `todos` = abre também os outros do espaço, um de cada vez. */
  readonly quais?: 'abertos' | 'todos';
  /** Também a base da cadeia longa (RA-5/B2), passando de tantos envelopes sem base; `true` = 200. */
  readonly maxSemBase?: number | true;
  /** O app fechou: desistir. Sem isto, vale o `fechar()` do Sincronizador. */
  readonly parar?: () => boolean;
}

/** A lista de membros de cada espaço (X13-6), para os caminhos sem servidor e para o marco de quem saiu. */
export interface OpcoesDasListas {
  /** O endereço deste aparelho. */
  readonly eu: string;
  /** Quem escreve no espaço (o mesmo das `bases`); `null` = agora não. */
  readonly porteiro: (espaco: string) => Porteiro | null;
  /** A lista que vale aqui; `null` = o espaço não é compartilhado. */
  readonly ler: (espaco: string) => Promise<ListaDoEspaco | null>;
  /** Chegou uma lista: conferir (`lerRegistro`), ficar com o ramo que vale (`escolherRamo`) e, se mudou, chamar `listaMudou`. */
  readonly recebeu: (espaco: string, lista: ListaDoEspaco) => Promise<unknown>;
  /** A nuvem avisou que a lista mudou lá (X13-8): lê-la de novo, como ao abrir o espaço. */
  readonly nuvemMudou?: (espaco: string) => unknown;
}

export interface OpcoesDoSincronizador {
  readonly armazem: Armazem;
  /**
   * Abre o documento (ou devolve o que já está aberto) para aplicar o que chega POR ESTE ESPAÇO; `null` = este aparelho
   * não o abre ali (o app sabe a que espaço cada documento pertence: R2e M2). Um documento que a lista `documentos()` de
   * outro espaço já tem nem chega a ser pedido.
   */
  readonly abrir: (doc: string, espaco: string) => Promise<Documento | null>;
  /** Os caminhos de fora (ponte, par, …). */
  readonly transportes: readonly Transporte[];
  /** O canal entre as abas (o ouvido da líder). */
  readonly aparelho?: TransporteAparelho | null;
  /** Sem líder = esta aba é a única (o Motor, os testes). */
  readonly lider?: Lider | null;
  /** Certificados de aparelhos que chegaram (num pacote): o app os passa ao porteiro. */
  readonly aoConhecer?: (certificados: readonly CertificadoDeAparelho[]) => void;
  /** Os conflitos de certificado do porteiro do app (`PorteiroSimples.conflitos`, R2e M4): vão para os avisos. */
  readonly conflitos?: () => readonly ConflitoDeAparelho[];
  /** O ciclo de vida de um espaço aberto (AP-1); sem ele (`null`), os envelopes do espaço inteiro são ignorados. */
  readonly ciclo?: (espaco: string) => CicloNaRede | null;
  /** Um caminho recusou envelopes porque o documento acabou (o `ciclo` já recebe; isto é para o app que ainda não tem um). */
  readonly aoRecusar?: (r: Recusa) => void;
  /** A base depois da revogação; sem isto, o Sincronizador não faz nenhuma. */
  readonly bases?: OpcoesDasBases;
  /** De quantas em quantas mudanças o aparelho faz a base da cadeia dele, para o servidor podar (200). */
  readonly mudancasPorBase?: number;
  /** As listas de membros; sem isto, nenhuma anda por aqui e o marco não é conferido no que já estava guardado. */
  readonly listas?: OpcoesDasListas;
}

/**
 * Um aviso da "Rede e aparelhos" (X4c-3): um aparelho em que não dá para confiar, com o porquê.
 * - `bifurcacao`: o aparelho assinou duas histórias diferentes (a prova está guardada; R2e M7);
 * - `base`: uma base que o aparelho fez não bate com o que outro aparelho assinou (a cobertura dela caiu; R2e A4);
 * - `certificado`: dois certificados dizem que o aparelho é de pessoas diferentes; ficou a primeira (R2e M4).
 */
export interface AvisoDaRede {
  readonly tipo: 'bifurcacao' | 'base' | 'certificado';
  readonly aparelho: string;
  /** Os documentos em que aconteceu (na `bifurcacao` e na `base`). */
  readonly docs: readonly string[];
  /** No `certificado`: a pessoa que ficou e a que o certificado de fora tentou pôr. */
  readonly pessoa?: string;
  readonly outra?: string;
  /** Quando foi visto (ms; 0 no `certificado`). */
  readonly quando: number;
}

export interface CaminhoNoEstado {
  readonly id: string;
  readonly capacidade: Capacidade;
  readonly limite: Limite;
}

/** O que a tela "Rede e aparelhos" mostra: cada caminho, ligado ou não, e o porquê. */
export interface EstadoDaRede {
  readonly lider: boolean;
  readonly caminhos: readonly CaminhoNoEstado[];
  /** Os aparelhos em que não dá para confiar (as provas do armazém e os conflitos do porteiro), um por aparelho e tipo. */
  readonly avisos: readonly AvisoDaRede[];
}

export interface Levar {
  readonly app: string;
  readonly identidade: Identidade;
  readonly certificado: CertificadoDeAparelho;
  readonly certificados?: readonly CertificadoDeAparelho[];
  readonly gravadoPor: string;
  /** O que cada destino tinha (os `vetores` do último pacote que veio dele), por aparelho. */
  readonly jaTem?: Readonly<Record<string, Vetores>>;
  readonly daPessoa?: DaPessoaNoPacote;
  readonly limite?: Limite;
  /** Cada documento de que vai alguma coisa. */
  readonly aoLevar?: (espaco: string, doc: string) => void;
}

/** O que entrou de um pacote. */
export interface Aplicado {
  readonly aceitos: number;
  readonly repetidos: number;
  readonly recusados: number;
  /** Os documentos em que entrou alguma coisa. */
  readonly docs: readonly string[];
}

export interface OpcoesDoAplicar {
  /** Só estes espaços (os outros esperam a vez deles); sem isto, todos os abertos. */
  readonly espacos?: readonly string[];
  /** Quem fez o pacote é outro aparelho desta mesma pessoa, que vale: a palavra dele sobre o que a nuvem deu por definitivo conta (M1). */
  readonly daPessoa?: boolean;
}

export type Trouxe =
  | ({ readonly ok: true; readonly pacote: PacoteLido } & Aplicado)
  | { readonly ok: false; readonly erro: ErroDoPacote };

const MEMORIA_DE_IDS = 20_000;
/** As recusas que o resto do mesmo pacote pode resolver: falta o certificado ou a chave, que vêm noutro documento. */
const PODE_PASSAR: ReadonlySet<string> = new Set(['desconhecido', 'sem-chave']);
/** De quanto em quanto tempo se pergunta ao porteiro por um aparelho que ele não conhecia (ms); depois da última, desiste. */
const ESPERAS_DO_DESCONHECIDO: readonly number[] = [500, 1000, 2000, 4000, 8000, 15_000, 30_000];

/** Os aparelhos de que chegou texto num espaço antes de o porteiro os conhecer. */
interface Cedo {
  readonly esperando: Set<string>;
  /** Por estes a troca já foi feita de novo. */
  readonly pedidos: Set<string>;
  passo: number;
  relogio: ReturnType<typeof setTimeout> | null;
}

export class Sincronizador {
  readonly #o: OpcoesDoSincronizador;
  readonly #espacos = new Map<string, { documentos: () => Promise<readonly string[]>; sal?: string }>();
  /**
   * De que espaço é cada documento (R2e M2): da lista `documentos()` de um espaço (a verdade; o primeiro que o lista
   * fica com ele) ou de um envelope ACEITO que chegou por um espaço. Nunca de dois espaços.
   */
  readonly #donos = new Map<string, string>();
  /** O documento sem dono que está recebendo agora por um espaço (o outro espaço espera a vez). */
  readonly #chegando = new Map<string, string>();
  readonly #ouvintes = new Set<(e: EstadoDaRede) => void>();
  readonly #tirar: Array<() => void> = [];
  readonly #vistos = new Set<string>();
  /** Os documentos reservados que este Sincronizador já vigia. */
  readonly #reservados = new Set<Documento>();
  /** Os documentos vigiados e o espaço de cada um, se o app disse. */
  readonly #vigiados = new Map<Documento, string | undefined>();
  /** A conferência das bases de cada espaço que já abriu: a de agora (`null` = nenhuma) e se é para repetir. */
  readonly #conferencias = new Map<string, { agora: Promise<number> | null; deNovo: boolean }>();
  /** Os fins que a nuvem disse definitivos e que ainda não chegaram aqui: espaço → id do fim → documento. */
  readonly #definitivos = new Map<string, Map<string, string>>();
  readonly #cedo = new Map<string, Cedo>();
  /** A conferência do marco de cada espaço, uma de cada vez. */
  readonly #marcos = new Map<string, Promise<unknown>>();
  #ligado = false;
  #fechado = false;
  #avisos: readonly AvisoDaRede[] = [];
  #olhando: Promise<void> | null = null;
  #olharDeNovo = false;
  readonly fonte: Fonte;

  constructor(o: OpcoesDoSincronizador) {
    this.#o = o;
    this.fonte = {
      documentos: (espaco) => this.#docs(espaco),
      resumo: async (espaco) => resumoDoArmazem(o.armazem, await this.#docs(espaco)),
      faltaNoOutro: async (espaco, doOutro, limite) => {
        const saida: Uint8Array[] = [];
        for (const doc of await this.#docs(espaco)) for (const r of faltaNoOutro(await o.armazem.registros(doc), doOutro.docs[doc], limite)) saida.push(r.bytes);
        return saida;
      },
      fazerBase: async (espaco, doc) => {
        if ((await this.#espacoDe(doc)) !== espaco) return null;
        const d = await o.abrir(doc, espaco);
        if (!d || !d.podeFazerBase) return null;
        return (await d.fazerBase()).bytes;
      },
      poda: async (espaco, doc, eu) => ((await this.#espacoDe(doc)) === espaco ? podaDe(await o.armazem.registros(doc, { aparelho: eu }), eu) : null),
      temFim: async (espaco, doc, fim) => (await this.#ciclo(espaco)?.temFim(doc, fim).catch(() => false)) ?? false,
      ...(o.listas
        ? {
            lista: async (espaco: string) => (this.#espacos.has(espaco) ? ((await o.listas?.ler(espaco).catch(() => null)) ?? null) : null),
            chegouLista: async (espaco: string, lista: ListaDoEspaco) => void (this.#espacos.has(espaco) && (await o.listas?.recebeu(espaco, lista).catch(() => undefined))),
            nuvemMudouALista: (espaco: string) => void (this.#espacos.has(espaco) && o.listas?.nuvemMudou?.(espaco)),
          }
        : {}),
    };
    for (const t of o.transportes) {
      this.#tirar.push(
        t.aoReceber((c) => void this.#chegou(t, c)),
        t.aoMudar(() => this.#avisar()),
      );
      const parar = t.aoRecusar?.((r) => this.#recusado(r));
      if (parar) this.#tirar.push(parar);
      const pararDefinitivo = t.aoDefinitivo?.((d) => void this.#definitivo(d));
      if (pararDefinitivo) this.#tirar.push(pararDefinitivo);
    }
    if (o.aparelho) this.#tirar.push(o.aparelho.aoReceber((c) => void this.#dasAbas(c)));
    const lider = o.lider ?? null;
    if (!lider) void this.#ligar();
    else {
      this.#tirar.push(lider.aoMudar((l) => void (l ? this.#ligar() : this.#desligar())));
      if (lider.ehLider) void this.#ligar();
    }
  }

  /** Esta aba cuida da rede agora? */
  get ligado(): boolean {
    return this.#ligado;
  }

  /**
   * Há uma nuvem que conta as 48 h da lixeira (AP-2)? É o que o app passa em `OpcoesDoCiclo.temNuvem`: com ela, o prazo é o
   * do servidor; sem (sem conta, ou a ponte de antes), vale o relógio deste aparelho.
   */
  get temNuvem(): boolean {
    return this.#o.transportes.some((t) => t.contaAsHoras?.() === true);
  }

  /**
   * A base da própria cadeia (X13-7), com que o servidor apaga as mudanças deste aparelho. Só com um caminho que sabe podar: um
   * servidor de antes não aceita a base de quem só escreve. A que falha fica para a próxima.
   */
  async #basePropria(doc: Documento, espaco: string | undefined): Promise<void> {
    if (this.#parou() || ehDocDoEspaco(doc.id) || !this.#o.transportes.some((t) => t.sabePodar?.() === true)) return;
    try {
      const e = espaco ?? (await this.#espacoDe(doc.id));
      if (e && !(this.#ciclo(e)?.acabou(doc.id) ?? false)) await doc.basePropria(this.#o.mudancasPorBase ?? MUDANCAS_POR_BASE);
    } catch {
      // o documento fechou no meio, ou este aparelho deixou de escrever nele
    }
  }

  /**
   * Cuida de um espaço: os caminhos trocam "o que eu tenho" dele e passam a levar e trazer. O `sal` é o do
   * `novoEspaco` (a ponte confere o nome com ele quando o espaço nasce lá; §5.1).
   */
  async abrirEspaco(espaco: string, documentos: () => Promise<readonly string[]>, sal?: string): Promise<void> {
    this.#espacos.set(espaco, { documentos, ...(sal ? { sal } : {}) });
    await this.#docs(espaco);
    if (this.#ligado) await this.#abrirNosCaminhos(espaco, sal);
    if (!this.#conferencias.has(espaco)) void this.#conferirBases(espaco);
  }

  /** O que este aparelho já pode decidir sozinho (o prazo que venceu, o ciente que faltou) vem antes da troca. */
  async #abrirNosCaminhos(espaco: string, sal: string | undefined): Promise<void> {
    await this.#conferirMarco(espaco);
    await this.#conferirCiclo(espaco);
    await Promise.all(this.#o.transportes.map((t) => t.abrir(espaco, this.fonte, sal)));
  }

  /**
   * Vigia um documento aberto: o que ele grava sai pelos caminhos. Devolve o "parar de vigiar". O `espaco` é para o documento
   * que a lista `documentos()` pode ainda não ter; sem ele, a lista diz de que espaço é.
   */
  vigiar(doc: Documento, espaco?: string): () => void {
    this.#vigiados.set(doc, espaco);
    if (this.#o.bases && this.#o.bases.quais !== 'todos') void this.#conferirAoVigiar(doc);
    const cada = this.#o.mudancasPorBase ?? MUDANCAS_POR_BASE;
    let mudancas = 0;
    const parar = doc.aoSair((e) => {
      void this.#sair(e.bytes, null);
      if (e.tipo !== 'atualizacao' || ++mudancas < cada) return;
      mudancas = 0;
      void this.#basePropria(doc, espaco);
    });
    void this.#basePropria(doc, espaco);
    return () => {
      this.#vigiados.delete(doc);
      parar();
    };
  }

  /**
   * O porteiro do app aprendeu certificados ou revogações: os avisos são olhados de novo e os documentos do aparelho que acabou
   * de ser revogado ganham a base. Devolve quantas bases fez.
   */
  porteiroMudou(): Promise<number> {
    void this.olharAvisos();
    return this.conferirRevogacoes();
  }

  /** A lista de membros do espaço mudou aqui (o app chama também quando a mudança veio do servidor ou dele mesmo). */
  async listaMudou(espaco: string): Promise<void> {
    if (!this.#espacos.has(espaco) || !this.#ligado) return;
    for (const t of this.#o.transportes) t.listaMudou?.(espaco);
    await this.#conferirMarco(espaco);
  }

  /**
   * Confere agora as bases de todos os espaços abertos (ver `OpcoesDasBases`) e devolve quantas foram feitas. Roda sozinho ao
   * abrir cada espaço e no `porteiroMudou`; se uma conferência já está andando, espera por ela e confere de novo.
   */
  async conferirRevogacoes(): Promise<number> {
    const feitas = await Promise.all([...this.#espacos.keys()].map((e) => this.#conferirBases(e)));
    return feitas.reduce((a, b) => a + b, 0);
  }

  estado(): EstadoDaRede {
    const lista: CaminhoNoEstado[] = [];
    if (this.#o.aparelho) lista.push({ id: this.#o.aparelho.id, capacidade: this.#o.aparelho.capacidade(), limite: this.#o.aparelho.limite });
    for (const t of this.#o.transportes) {
      const c = t.capacidade();
      lista.push({ id: t.id, capacidade: this.#ligado || c.porque === 'pela-tela' ? c : desligado('outra-aba'), limite: t.limite });
    }
    return { lider: this.#ligado, caminhos: lista, avisos: this.#avisos };
  }

  /**
   * Olha de novo as provas do armazém e os conflitos do porteiro e avisa a tela se mudou. O Sincronizador chama sozinho
   * depois de cada leva que chega e ao ligar; o app chama quando passa certificados novos ao porteiro.
   */
  olharAvisos(): Promise<void> {
    if (this.#olhando) {
      this.#olharDeNovo = true;
      return this.#olhando;
    }
    this.#olhando = (async () => {
      do {
        this.#olharDeNovo = false;
        const novos = await this.#lerAvisos();
        if (JSON.stringify(novos) !== JSON.stringify(this.#avisos)) {
          this.#avisos = novos;
          this.#avisar();
        }
      } while (this.#olharDeNovo && !this.#fechado);
    })().finally(() => void (this.#olhando = null));
    return this.#olhando;
  }

  async #lerAvisos(): Promise<AvisoDaRede[]> {
    const porChave = new Map<string, { tipo: AvisoDaRede['tipo']; aparelho: string; docs: Set<string>; quando: number; pessoa?: string; outra?: string }>();
    let provas: Awaited<ReturnType<Armazem['provas']>> = [];
    try {
      provas = await this.#o.armazem.provas();
    } catch {
      // o armazém fechado (a aba que sai) não derruba a tela
    }
    for (const p of provas) {
      const chave = `${p.tipo}:${p.aparelho}`;
      const a = porChave.get(chave) ?? { tipo: p.tipo, aparelho: p.aparelho, docs: new Set<string>(), quando: p.quando };
      a.docs.add(p.doc);
      a.quando = Math.max(a.quando, p.quando);
      porChave.set(chave, a);
    }
    for (const c of this.#o.conflitos?.() ?? []) {
      porChave.set(`certificado:${c.aparelho}:${c.outra}`, { tipo: 'certificado', aparelho: c.aparelho, docs: new Set(), quando: 0, pessoa: c.pessoa, outra: c.outra });
    }
    return [...porChave.values()]
      .map((a) => ({ tipo: a.tipo, aparelho: a.aparelho, docs: [...a.docs].sort(), quando: a.quando, ...(a.pessoa ? { pessoa: a.pessoa, outra: a.outra } : {}) }))
      .sort((x, y) => y.quando - x.quando || (x.tipo + x.aparelho < y.tipo + y.aparelho ? -1 : 1));
  }

  aoMudar(f: (e: EstadoDaRede) => void): () => void {
    this.#ouvintes.add(f);
    return () => void this.#ouvintes.delete(f);
  }

  /** Os espaços abertos aqui, como vão num pacote. */
  async espacosParaLevar(): Promise<EspacoNoPacote[]> {
    const espacos: EspacoNoPacote[] = [];
    for (const espaco of this.#espacos.keys()) espacos.push({ espaco, docs: await this.#docs(espaco), lista: (await this.fonte.lista?.(espaco)) ?? null });
    return espacos;
  }

  /** O pacote dos espaços ABERTOS (só o que falta aos destinos, se se sabe). O app inteiro vai pelo `levarTudo` (`midia.ts`). */
  async levar(l: Levar): Promise<Uint8Array> {
    return montarPacote({ ...l, armazem: this.#o.armazem, espacos: await this.espacosParaLevar(), temNuvem: this.temNuvem });
  }

  /** Confere um pacote e aplica o que é dos espaços ABERTOS. O app inteiro traz pelo `trazerTudo` (`midia.ts`). */
  async trazer(bytes: Uint8Array, o: OpcoesDoAplicar = {}): Promise<Trouxe> {
    const r = lerPacote(bytes);
    return r.ok ? { ok: true, pacote: r.pacote, ...(await this.aplicar(r.pacote, o)) } : r;
  }

  /** Aplica o que um pacote já lido tem dos espaços abertos e leva adiante o que era novo. */
  async aplicar(pacote: PacoteLido, o: OpcoesDoAplicar = {}): Promise<Aplicado> {
    if (pacote.certificados.length > 0) this.#o.aoConhecer?.(pacote.certificados);
    const meu = (espaco: string) => this.#espacos.has(espaco) && (o.espacos?.includes(espaco) ?? true);
    // (os avisos: os conflitos dos certificados que chegaram e as provas do que entrou; olhados no fim)
    const soma = { aceitos: 0, repetidos: 0, recusados: 0 };
    const entraram = new Set<string>();
    const porEspaco = new Map<string, Uint8Array[]>();
    for (const [espaco, lista] of Object.entries(pacote.listas)) if (meu(espaco)) await this.fonte.chegouLista?.(espaco, lista);
    for (const e of pacote.envelopes) {
      if (!meu(e.espaco)) continue;
      const deste = porEspaco.get(e.espaco);
      if (deste) deste.push(e.bytes);
      else porEspaco.set(e.espaco, [e.bytes]);
    }
    for (const [espaco, todos] of porEspaco) {
      // no pacote os documentos vêm em qualquer ordem: a cena pode vir antes da história que diz que ela existe. O que sobrou
      // tenta de novo enquanto cada volta deixar menos
      for (let faltam = todos; ; ) {
        const sobrou: Uint8Array[] = [];
        const rs = await this.#receber(null, espaco, faltam, sobrou, entraram);
        const ultima = sobrou.length === 0 || sobrou.length === faltam.length;
        for (const x of rs) {
          if (x.r === 'aceito') soma.aceitos++;
          else if (x.r === 'repetido') soma.repetidos++;
          else if (ultima || !PODE_PASSAR.has(x.motivo)) soma.recusados++;
        }
        if (ultima) break;
        faltam = sobrou;
      }
    }
    if (o.daPessoa && pacote.definitivos) {
      for (const t of this.#o.transportes) t.soubeDaNuvem?.();
      for (const [espaco, docs] of Object.entries(pacote.definitivos)) {
        if (!meu(espaco)) continue;
        for (const [doc, fins] of Object.entries(docs)) for (const fim of fins) await this.#definitivo({ espaco, doc, fim });
      }
    }
    await this.olharAvisos();
    return { ...soma, docs: [...entraram] };
  }

  /** A troca com cada caminho de novo, em todo espaço aberto (o servidor passou a conhecer um aparelho que ele recusava). */
  trocarDeNovo(): void {
    if (this.#ligado) for (const espaco of this.#espacos.keys()) for (const t of this.#o.transportes) t.trocarDeNovo?.(espaco);
  }

  async fechar(): Promise<void> {
    this.#fechado = true;
    for (const c of this.#cedo.values()) if (c.relogio) clearTimeout(c.relogio);
    this.#cedo.clear();
    for (const t of this.#tirar.splice(0)) t();
    await this.#desligar();
    this.#ouvintes.clear();
  }

  // ---------- por dentro ----------

  #parou(): boolean {
    return (this.#o.bases?.parar ?? (() => this.#fechado))();
  }

  /** O que passou do marco de quem saiu e já estava aqui. Só abre os documentos que têm algo assim. */
  #conferirMarco(espaco: string): Promise<unknown> {
    const l = this.#o.listas;
    if (!l) return Promise.resolve();
    const vez = (this.#marcos.get(espaco) ?? Promise.resolve()).then(async () => {
      const porteiro = l.porteiro(espaco);
      if (!porteiro || porteiro.temMarco?.() === false) return;
      for (const id of await this.#docs(espaco)) {
        if (this.#fechado || !this.#ligado) return;
        if (ehDocDoEspaco(id) || (await alemDoMarco(this.#o.armazem, porteiro, id, l.eu)).length === 0) continue;
        await (await this.#o.abrir(id, espaco))?.conferirMarco();
      }
    });
    const quieta = vez.catch(() => undefined);
    this.#marcos.set(espaco, quieta);
    return quieta;
  }

  #conferirBases(espaco: string): Promise<number> {
    if (!this.#o.bases || this.#parou()) return Promise.resolve(0);
    const c = this.#conferencias.get(espaco) ?? { agora: null, deNovo: false };
    this.#conferencias.set(espaco, c);
    if (c.agora) {
      c.deNovo = true;
      return c.agora;
    }
    c.agora = (async () => {
      let feitas = 0;
      do {
        c.deNovo = false;
        feitas += await this.#umaVezNasBases(espaco).catch(() => 0);
      } while (c.deNovo && !this.#parou());
      return feitas;
    })().finally(() => void (c.agora = null));
    return c.agora;
  }

  async #umaVezNasBases(espaco: string): Promise<number> {
    if (this.#o.bases?.quais !== 'todos') {
      const docs = await Promise.all([...this.#vigiados].map(async ([doc, e]) => ((e ?? (await this.#espacoDe(doc.id))) === espaco ? doc : null)));
      const feitas = await Promise.all(docs.map((doc) => (doc ? this.#baseDe(doc.id, espaco, async () => doc) : false)));
      return feitas.filter(Boolean).length;
    }
    let feitas = 0;
    for (const id of await this.#docs(espaco)) {
      if (this.#parou()) break;
      if (await this.#baseDe(id, espaco, () => this.#o.abrir(id, espaco))) feitas++;
    }
    return feitas;
  }

  /** O documento que o app abre depois de o espaço já ter sido conferido. */
  async #conferirAoVigiar(doc: Documento): Promise<void> {
    const espaco = this.#vigiados.get(doc) ?? (await this.#espacoDe(doc.id).catch(() => null));
    if (espaco && this.#conferencias.has(espaco)) await this.#baseDe(doc.id, espaco, async () => doc);
  }

  /** A base de um documento, se precisa. Só abre (`abrir`) o que precisa. Nunca lança: o que falhar fica para a próxima vez. */
  async #baseDe(id: string, espaco: string, abrir: () => Promise<Documento | null>): Promise<boolean> {
    const b = this.#o.bases;
    const porteiro = b?.porteiro(espaco);
    if (!b || !porteiro || ehDocDoEspaco(id)) return false;
    const acabou = () => this.#parou() || (this.#ciclo(espaco)?.acabou(id) ?? false);
    const { armazem } = this.#o;
    try {
      if (acabou()) return false;
      const max = b.maxSemBase === true ? MAX_SEM_BASE : b.maxSemBase;
      // o aberto se confere sozinho nas duas; o fechado só é aberto se o armazém diz que uma delas vale
      const revogado = b.quais !== 'todos' || (await temAparelhoRevogado(armazem, porteiro, id));
      if (!revogado && (max === undefined || (await contarForaDaBase(armazem, porteiro, id)) <= max)) return false;
      const doc = await abrir();
      if (!doc) return false;
      const nuvem = b.nuvem;
      const emDia = () =>
        nuvem
          ? esperarBaixar({
              armazem,
              docs: [id],
              nuvem: () => nuvem({ nome: espaco, sal: this.#espacos.get(espaco)?.sal ?? '' }),
              revogado: foiRevogado(porteiro),
              espera: b.espera ?? 10_000,
              parar: acabou,
            })
          : Promise.resolve(true);
      if (revogado && (await refazerBaseSeRevogado(doc, { emDia }))) return true;
      return max !== undefined && (await refazerBaseSeLonga(doc, { max, emDia }));
    } catch {
      return false;
    }
  }

  /**
   * Os documentos do espaço (a lista do app e os que têm ciclo de vida: o fim de um documento que o app já tirou da lista
   * ainda precisa andar), menos os que já são de outro espaço.
   */
  async #docs(espaco: string): Promise<readonly string[]> {
    const e = this.#espacos.get(espaco);
    if (!e) return [];
    const saida: string[] = [];
    const ciclo = this.#ciclo(espaco);
    for (const d of new Set([...(await e.documentos()).filter((x) => !ehDocDoEspaco(x)), ...(ciclo?.documentosDoCiclo() ?? [])])) {
      const dono = this.#donos.get(d);
      if (dono !== undefined && dono !== espaco) continue;
      if (dono === undefined) this.#donos.set(d, espaco);
      saida.push(d);
    }
    return saida;
  }

  /** O ciclo do espaço, com o documento reservado dele já vigiado. */
  #ciclo(espaco: string): CicloNaRede | null {
    const c = this.#espacos.has(espaco) ? (this.#o.ciclo?.(espaco) ?? null) : null;
    const reservado = c?.reservado;
    if (reservado && !this.#reservados.has(reservado)) {
      this.#reservados.add(reservado);
      this.#tirar.push(this.vigiar(reservado));
    }
    return c;
  }

  /**
   * O ciclo decide o que falta, só na aba líder (duas abas decidindo fariam duas cópias). A falha dele não para o
   * transporte: ele tenta de novo na próxima vez.
   */
  async #conferirCiclo(espaco: string): Promise<void> {
    if (!this.#ligado) return;
    await this.#ciclo(espaco)
      ?.conferir()
      .catch(() => undefined);
  }

  /** Um documento voltou: o que tinha sido recusado com `fim` (daqui para lá e de lá para cá) vale de novo. */
  async #voltou(espaco: string): Promise<void> {
    await this.#conferirCiclo(espaco);
    if (this.#ligado) for (const t of this.#o.transportes) t.trocarDeNovo?.(espaco);
  }

  /** Veio um texto de um aparelho que o porteiro não conhece: ele pode conhecê-lo daqui a pouco (um aparelho novo, um membro novo). */
  #chegouCedo(espaco: string, aparelho: string): void {
    if (!this.#o.bases || this.#fechado) return;
    const c = this.#cedo.get(espaco) ?? { esperando: new Set<string>(), pedidos: new Set<string>(), passo: 0, relogio: null };
    this.#cedo.set(espaco, c);
    if (c.pedidos.has(aparelho)) return;
    if (!c.esperando.has(aparelho)) c.passo = 0;
    c.esperando.add(aparelho);
    if (!c.relogio) this.#perguntarDepois(espaco, c);
  }

  #perguntarDepois(espaco: string, c: Cedo): void {
    const espera = ESPERAS_DO_DESCONHECIDO[c.passo++];
    // ninguém o apresentou: o próximo texto dele recomeça a contagem
    if (espera === undefined) return void c.esperando.clear();
    c.relogio = setTimeout(() => {
      c.relogio = null;
      if (this.#cedo.get(espaco) !== c) return;
      // (a pergunta também faz o porteiro procurar por ele)
      const porteiro = this.#o.bases?.porteiro(espaco);
      const agora = [...c.esperando].filter((a) => porteiro?.aparelho(a).ok);
      for (const a of agora) {
        c.esperando.delete(a);
        c.pedidos.add(a);
      }
      if (agora.length > 0 && this.#ligado) for (const t of this.#o.transportes) t.trocarDeNovo?.(espaco);
      if (c.esperando.size > 0) this.#perguntarDepois(espaco, c);
    }, espera);
  }

  #recusado(r: Recusa): void {
    this.#o.aoRecusar?.(r);
    void this.#ciclo(r.espaco)
      ?.recusou(r)
      .catch(() => undefined);
  }

  /** A nuvem diz que as 48 h de um fim passaram. O aviso pode chegar antes do próprio fim: aí ele espera por ele. */
  async #definitivo({ espaco, doc, fim }: Definitivo): Promise<void> {
    const ciclo = this.#ciclo(espaco);
    if (!ciclo) return;
    const esperam = this.#definitivos.get(espaco) ?? new Map<string, string>();
    this.#definitivos.set(espaco, esperam);
    esperam.set(fim, doc);
    if (await ciclo.nuvemDisse(doc, fim).catch(() => false)) esperam.delete(fim);
  }

  /** De que espaço é o documento (o dono guardado ou, sem, o que a lista de algum espaço diz). */
  async #espacoDe(doc: string): Promise<string | null> {
    // o reservado diz no próprio nome de que espaço é
    if (ehDocDoEspaco(doc)) {
      const espaco = espacoDoDocDoEspaco(doc);
      return espaco && this.#espacos.has(espaco) ? espaco : null;
    }
    const dono = this.#donos.get(doc);
    if (dono !== undefined) return dono;
    for (const espaco of this.#espacos.keys()) if ((await this.#docs(espaco)).includes(doc)) return espaco;
    return null;
  }

  async #ligar(): Promise<void> {
    if (this.#ligado || this.#fechado) return;
    this.#ligado = true;
    this.#avisar();
    void this.olharAvisos();
    for (const [espaco, e] of this.#espacos) await this.#abrirNosCaminhos(espaco, e.sal);
  }

  async #desligar(): Promise<void> {
    if (!this.#ligado) return;
    this.#ligado = false;
    await Promise.all(this.#o.transportes.map((t) => t.fechar()));
    this.#avisar();
  }

  #avisar(): void {
    const e = this.estado();
    for (const f of this.#ouvintes) f(e);
  }

  /** Um envelope (deste aparelho ou aceito de fora) vai a cada caminho ligado, menos o de onde veio. */
  async #sair(bytes: Uint8Array, de: Transporte | null, espacoDado?: string): Promise<void> {
    if (!this.#ligado) return;
    const e = lerEnvelope(bytes);
    if (!e) return;
    // a presença se renova: não entra na memória dos já mandados
    if (e.tipo !== 'presenca') {
      if (this.#vistos.has(e.id)) return;
      this.#vistos.add(e.id);
      if (this.#vistos.size > MEMORIA_DE_IDS) this.#vistos.delete(this.#vistos.values().next().value as string);
    }
    const espaco = espacoDado ?? (await this.#espacoDe(e.doc));
    if (!espaco) return;
    // ao mesmo tempo: a internet que morreu calada não segura o que vai pela rede da casa
    await Promise.all(
      this.#o.transportes.map(async (t) => {
        if (t === de || !cabe(t.limite, bytes)) return;
        if (!t.capacidade().disponivel) {
          if (e.tipo !== 'presenca') t.ficouParaTras?.(espaco);
        } else if (e.tipo === 'presenca') t.presenca(espaco, bytes);
        else await t.enviar(espaco, [bytes]).catch(() => undefined);
      }),
    );
    // a volta deste aparelho (a que chegou de fora já foi tratada em `#receber`)
    if (e.tipo === 'volta' && de === null && espacoDado === undefined) await this.#voltou(espaco);
  }

  /** O que outra aba gravou: segue para fora (a outra aba já aplicou, e o documento aberto aqui também ouve o canal). */
  async #dasAbas(c: Chegada): Promise<void> {
    for (const b of c.envelopes) {
      // o que outra aba fez no ciclo já está no armazém; quem decide é esta
      const doc = ehEnvelopeDoCiclo(b) ? lerEnvelope(b)?.doc : undefined;
      const espaco = doc ? await this.#espacoDe(doc) : null;
      await this.#sair(b, null);
      if (espaco) await this.#conferirCiclo(espaco);
    }
  }

  async #chegou(t: Transporte, c: Chegada): Promise<void> {
    const espaco = c.espaco ?? null;
    if (!espaco || !this.#espacos.has(espaco)) return;
    const rs = await this.#receber(t, espaco, c.envelopes);
    // depois de cada leva: uma recusa pode ter virado prova (a bifurcação, a base que mentiu)
    if (rs.some((x) => x.r === 'recusado' || x.tipo !== 'presenca')) await this.olharAvisos();
  }

  /** `sobrou` recebe os envelopes que não tinham onde entrar ainda (o app não abriu o documento) ou caíram num `PODE_PASSAR`. */
  async #receber(de: Transporte | null, espaco: string, envelopes: readonly Uint8Array[], sobrou?: Uint8Array[], entraram?: Set<string>): Promise<Recebido[]> {
    const porDoc = new Map<string, Uint8Array[]>();
    for (const b of [...envelopes.filter(ehEnvelopeDeVolta), ...envelopes.filter((x) => !ehEnvelopeDeVolta(x))]) {
      const e = lerEnvelope(b);
      if (!e) continue;
      porDoc.set(e.doc, [...(porDoc.get(e.doc) ?? []), b]);
    }
    const saida: Recebido[] = [];
    const ciclo = this.#ciclo(espaco);
    let mexeuNoCiclo = false;
    let voltou = false;
    // o fim do espaço vem antes: ele vale para todos os documentos que chegaram com ele
    for (const [doc, lista] of [...porDoc].sort(([a], [b]) => Number(ehDocDoEspaco(b)) - Number(ehDocDoEspaco(a)))) {
      // o reservado de outro espaço (ou de um app que ainda não tem o ciclo) não entra em lugar nenhum
      if (ehDocDoEspaco(doc) && (doc !== ciclo?.doc || !ciclo.reservado)) continue;
      // o envelope de um documento de outro espaço é ignorado e não muda o dono (R2e M2)
      const dono = await this.#espacoDe(doc);
      if (dono !== null && dono !== espaco) continue;
      const vez = this.#chegando.get(doc);
      if (dono === null && vez !== undefined && vez !== espaco) continue;
      if (dono === null) this.#chegando.set(doc, espaco);
      let rs: Recebido[];
      try {
        const d = doc === ciclo?.doc ? ciclo.reservado : await this.#o.abrir(doc, espaco);
        if (!d) {
          sobrou?.push(...lista);
          continue;
        }
        const lidos = await d.receber(lista).catch((e: unknown) => {
          // fechou entre o `abrir` e aqui: vale como o que o app não abriu, e a próxima troca pede de novo
          if (e instanceof ErroDeSincronia && e.codigo === 'fechado') return null;
          throw e;
        });
        if (!lidos) {
          sobrou?.push(...lista);
          continue;
        }
        rs = lidos;
        // o documento novo fica deste espaço só depois de um envelope aceito
        if (dono === null && !this.#donos.has(doc) && rs.some((x) => x.r === 'aceito' && x.tipo !== 'presenca')) this.#donos.set(doc, espaco);
      } finally {
        if (dono === null && this.#chegando.get(doc) === espaco) this.#chegando.delete(doc);
      }
      saida.push(...rs);
      if (rs.some((x) => x.r === 'aceito')) entraram?.add(doc);
      rs.forEach((x, i) => {
        if (x.r === 'recusado' && PODE_PASSAR.has(x.motivo)) sobrou?.push(lista[i] as Uint8Array);
        const e = x.r === 'recusado' && x.motivo === 'desconhecido' ? lerEnvelope(lista[i] as Uint8Array) : null;
        if (e && e.tipo !== 'presenca') this.#chegouCedo(espaco, e.aparelho);
      });
      for (const x of rs) {
        if (x.r === 'recusado' || !ehDoCiclo(x.tipo)) continue;
        mexeuNoCiclo = true;
        if (x.r === 'aceito' && x.tipo === 'volta') voltou = true;
      }
      // o que era novo aqui segue para os outros caminhos (a presença dos outros, não: cada um manda a sua)
      for (let i = 0; i < rs.length; i++) {
        const x = rs[i] as Recebido;
        if (x.r === 'aceito' && x.tipo !== 'presenca') await this.#sair(lista[i] as Uint8Array, de, espaco);
      }
    }
    for (const [fim, doc] of this.#definitivos.get(espaco) ?? []) if (porDoc.has(doc)) await this.#definitivo({ espaco, doc, fim });
    if (voltou) await this.#voltou(espaco);
    else if (mexeuNoCiclo) await this.#conferirCiclo(espaco);
    return saida;
  }
}
