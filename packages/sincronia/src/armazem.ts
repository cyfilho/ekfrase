// SPDX-License-Identifier: MPL-2.0

/**
 * O ARMAZÉM LOCAL dos documentos (ARQUITETURA §6.7): o original mora aqui, no aparelho.
 *
 * Por documento ele guarda:
 * - os PEDAÇOS do estado (mudanças Yjs em claro, só neste aparelho), de onde o `Documento` se monta ao abrir;
 * - o REGISTRO: os envelopes (cifrados e assinados) de todos os aparelhos, um por `(aparelho, seq)`, que é o que viaja;
 * - os CLIENTES: cada `clientID` do Yjs é calculado do aparelho e da sessão (`clienteDe`); aqui fica de quem é cada um e
 *   a sessão que o calcula (para a base dizer), e um cliente nunca troca de aparelho;
 * - os MARCOS das bases (até onde cada base diz cobrir a cadeia de cada aparelho), conferidos com cada envelope que chega;
 * - as PROVAS (R2e M7): o aparelho que assinou duas histórias, a base que diz outra coisa da cadeia de alguém;
 * - os aparelhos SEM COBERTURA (revogados ou com prova): as bases deles deixam de contar na fronteira;
 * - as VERSÕES (o histórico, §6.5) e a ficha do documento, com o que este aparelho anota do ciclo de vida dele (AP-1).
 *
 * A interface `Armazem` só recebe e devolve DADOS (nada de função), para passar pela ponte da casca do computador
 * (preload ↔ processo principal) como o `ArmazemPonte` do Writer. A lógica fica no `ArmazemComum`, que todo adaptador
 * estende implementando só `transacao` (as primitivas dentro de uma transação): memória, IndexedDB e SQL. Gravar o
 * envelope, o pedaço e os clientes é UMA transação: duas abas no mesmo armazém não se atropelam.
 *
 * A bateria que todo armazém passa: `tests/sincronia-conformidade.test.ts` (`npm run conformidade`).
 */
import { ehDoCiclo, type Marco, type TipoDeEnvelope, type Vinculo } from './envelope.ts';

/** A ficha de um documento. */
export interface InfoDoDocumento {
  readonly id: string;
  /** O tipo do app (`historia`, `cena`, `nota`, `mundo`…). */
  readonly tipo: string;
  /** A versão do esquema do app. */
  readonly esquema: number;
  readonly criado: number;
  /** Só no documento que já teve um envelope do ciclo de vida (o fim, a volta, o ciente). */
  readonly ciclo?: FichaDoCiclo;
}

/** O que ESTE aparelho anota do ciclo de vida de um documento (`docs/protocolo/ciclo/`). O resto está nos envelopes. */
export interface FichaDoCiclo {
  /** O espaço do documento: o app pode já tê-lo tirado das listas dele, e o fim ainda tem de andar. */
  readonly espaco?: string;
  /** Os fins que a nuvem disse definitivos: nenhuma volta os desfaz mais. */
  readonly definitivos?: readonly string[];
  /** O conteúdo já saiu deste aparelho (`limparConteudo`). */
  readonly limpo?: boolean;
  /** Só no documento do espaço: de cada documento, a última mudança deste aparelho que já foi tratada. */
  readonly tratados?: Readonly<Record<string, number>>;
  /** Uma ponte de antes (sem o fim assinado) recusou o que este aparelho escreveu: falta perguntar, ou já se respondeu. */
  readonly recusado?: 'perguntar' | 'tratado';
}

/** O que muda na ficha do ciclo: o que não vem fica como está; `definitivo` entra na lista e `tratados` se juntam. */
export interface NotaDoCiclo {
  readonly espaco?: string;
  readonly definitivo?: string;
  readonly limpo?: boolean;
  readonly tratados?: Readonly<Record<string, number>>;
  readonly recusado?: 'perguntar' | 'tratado';
}

/** Um envelope guardado (os campos do cabeçalho ficam à parte para consultar sem abrir). */
export interface Registro {
  readonly doc: string;
  readonly aparelho: string;
  readonly seq: number;
  readonly id: string;
  /** '' no primeiro. */
  readonly anterior: string;
  readonly tipo: Exclude<TipoDeEnvelope, 'presenca'>;
  readonly epoca: number;
  /** Vazio só no toco (`limparConteudo`), que não sai do armazém. */
  readonly bytes: Uint8Array;
  /** Os clientes do Yjs que este envelope traz e de onde vêm (na atualização, deste aparelho; na base, o mapa dela). */
  readonly vinculos: readonly Vinculo[];
  /** Até onde a base cobre cada aparelho; no `fim`, o retrato dele (com os ids vazios). */
  readonly cobre: readonly Marco[];
  /** As bases em que esta base se apoia (só na `base`). */
  readonly apoios: readonly string[];
  /** Quando chegou a este aparelho. */
  readonly recebido: number;
}

/**
 * A prova de que um aparelho não é confiável (R2e M7), guardada e mostrada na "Rede e aparelhos".
 * - `bifurcacao`: o aparelho assinou duas histórias (`a` e `b`, os dois assinados por ele: o mesmo lugar da cadeia com
 *   ids diferentes, ou um depois do outro sem bater). Qualquer um confere, sem a chave do documento.
 * - `base`: uma base do aparelho (`a`) diz que a cadeia de outro aparelho é uma coisa, e o envelope desse outro (`b`,
 *   assinado por ele) diz outra. A cobertura daquela base sai. Confere quem tem a chave do documento.
 */
export interface Prova {
  readonly doc: string;
  /** O aparelho de que se fala (quem assinou duas histórias; quem fez a base). */
  readonly aparelho: string;
  readonly tipo: 'bifurcacao' | 'base';
  readonly a: Uint8Array;
  readonly b: Uint8Array;
  /** Na `base`, o id dela; '' na `bifurcacao`. */
  readonly base: string;
  readonly quando: number;
}

/** Por que as bases de um aparelho deixaram de cobrir. */
export type MotivoSemCobertura = 'revogado' | 'bifurcacao';

/** Um marco de uma base guardada: "a base `base` (de `autor`, no `autorSeq` dele) diz que (`aparelho`, `seq`) é `id`". */
export interface MarcoDeBase {
  readonly doc: string;
  readonly aparelho: string;
  readonly seq: number;
  readonly id: string;
  readonly base: string;
  readonly autor: string;
  readonly autorSeq: number;
}

/** O que não conta na fronteira: as bases dos aparelhos sem cobertura e as bases que mentiram. */
export interface Exclusoes {
  readonly aparelhos: ReadonlySet<string>;
  readonly bases: ReadonlySet<string>;
}
const SEM_EXCLUSOES: Exclusoes = { aparelhos: new Set(), bases: new Set() };

/** Uma versão do histórico (§6.5): o estado inteiro num momento marcado. */
export interface Versao {
  readonly doc: string;
  readonly id: string;
  readonly quando: number;
  readonly motivo: MotivoDaVersao;
  /** O aparelho que marcou. */
  readonly aparelho: string;
  readonly tamanho: number;
}
export interface VersaoComEstado extends Versao {
  readonly estado: Uint8Array;
}
/**
 * Por que a versão foi guardada. `antiga` (X8): o histórico de antes do núcleo (as `versoes_cena` do Writer v1), que
 * entra com a data de antes em cada aparelho que passa ao núcleo.
 */
export type MotivoDaVersao = 'manual' | 'fechar' | 'tempo' | 'mistura' | 'antiga';

export interface Pedaco {
  readonly n: number;
  readonly bytes: Uint8Array;
}

/** O resultado de gravar um envelope. */
export type Gravou =
  | { readonly r: 'novo' }
  | { readonly r: 'repetido' }
  /** O aparelho assinou duas coisas diferentes no mesmo lugar da cadeia: o segundo fica de fora. */
  | { readonly r: 'bifurcacao' }
  /** Um `clientID` do envelope já é de outro aparelho: nada foi gravado. */
  | { readonly r: 'cliente-alheio'; readonly cliente: number }
  /** (só `anexar`) Outra aba gravou antes: monte de novo depois deste. */
  | { readonly r: 'fora-de-ordem'; readonly ultimo: Marco | null };

/** Um buraco na cadeia de um aparelho: faltam os envelopes `de` a `ate` (inclusive). */
export interface Lacuna {
  readonly aparelho: string;
  readonly de: number;
  readonly ate: number;
}

export interface FiltroDeRegistros {
  readonly aparelho?: string;
  /** Só os de `seq` maior que esta (com `aparelho`). */
  readonly depoisDe?: number;
}

export interface Armazem {
  /** O nome (para as mensagens e para a bateria). */
  readonly nome: string;
  info(doc: string): Promise<InfoDoDocumento | null>;
  guardarInfo(info: InfoDoDocumento): Promise<void>;
  documentos(): Promise<InfoDoDocumento[]>;
  /** Apaga tudo de um documento (os outros ficam). */
  apagarDocumento(doc: string): Promise<void>;
  /** Junta uma nota à ficha do ciclo do documento, numa transação só. Sem ficha, não faz nada. */
  anotarCiclo(doc: string, nota: NotaDoCiclo): Promise<void>;
  /**
   * Tira o conteúdo de um documento que acabou: os pedaços, as versões, os clientes, as mudanças e as bases. Ficam a
   * ficha (`limpo`), as provas, o fim, a volta e os cientes, e um TOCO do último envelope de cada aparelho, sem os bytes:
   * a cadeia deste aparelho continua dali, e a troca sabe o que não pedir. O toco nunca aparece em `registros`.
   */
  limparConteudo(doc: string): Promise<void>;

  /** Os pedaços do estado, na ordem em que entraram. */
  pedacos(doc: string): Promise<Pedaco[]>;
  /** Guarda um pedaço que não veio de envelope (ex.: o que um leitor tem só no aparelho, a migração). */
  guardarPedaco(doc: string, bytes: Uint8Array): Promise<void>;
  /** Troca os pedaços `ns` por um só (a junção deles). Os que entraram depois ficam. */
  trocarPedacos(doc: string, ns: readonly number[], junto: Uint8Array): Promise<void>;

  /**
   * Grava um envelope, os clientes dele (`registro.vinculos`) e o pedaço que ele traz (`null` = nenhum), na mesma
   * transação.
   * - `anexar` (um envelope deste aparelho): só se `seq` for o seguinte ao último e `anterior` for o id dele; senão
   *   `fora-de-ordem`, com o último (outra aba passou na frente).
   * - `receber` (de fora, em qualquer ordem): o repetido não muda nada; o que contradiz a cadeia já guardada é
   *   `bifurcacao` (e a prova fica guardada); a base cujo marco contradiz um envelope guardado também; o envelope que
   *   contradiz o marco de uma base guardada entra, e a base fica com a prova (a cobertura dela sai). A base que tinha
   *   entrado só com os clientes do autor, e agora vem com os dos outros, se completa (`novo`).
   */
  gravar(registro: Registro, pedaco: Uint8Array | null, modo: 'anexar' | 'receber'): Promise<Gravou>;
  /** Guarda de quem são uns clientes (a presença assinada, R2e M3); um cliente de outro aparelho é `cliente-alheio`. */
  vincular(doc: string, vinculos: readonly Vinculo[]): Promise<Gravou>;
  /**
   * Tira os envelopes de um aparelho com `seq` maior que `depoisDe` (o que passa do marco de quem saiu, X13-6). O estado não muda:
   * quem chama já o adotou ou o refaz. Se saiu o único fim de um documento já limpo, o conteúdo volta a ser pedido.
   */
  descartar(doc: string, aparelho: string, depoisDe: number): Promise<void>;
  /** Os envelopes, por aparelho e `seq` (sem os tocos). */
  registros(doc: string, filtro?: FiltroDeRegistros): Promise<Registro[]>;
  /** O último envelope de cada aparelho. */
  ultimos(doc: string): Promise<Marco[]>;
  ultimo(doc: string, aparelho: string): Promise<Marco | null>;
  /** Os aparelhos que têm envelope no documento. */
  aparelhos(doc: string): Promise<string[]>;
  /**
   * Os pedaços e a fronteira lidos JUNTOS (para a base cobrir só o que o estado tem): para cada aparelho, até onde a
   * cadeia dele está aqui sem buraco, contando o que as bases que valem cobrem; e as bases usadas (os `apoios`).
   */
  retrato(doc: string): Promise<{ readonly pedacos: Pedaco[]; readonly fronteira: Marco[]; readonly apoios: string[] }>;
  /** Os buracos de cada cadeia (o que outro aparelho fez e ainda não chegou), depois da fronteira. */
  lacunas(doc: string): Promise<Lacuna[]>;
  /** De quem é cada cliente do Yjs (e a sessão que o calcula). */
  clientes(doc: string): Promise<Vinculo[]>;
  /** As provas guardadas (de um documento ou de todos). */
  provas(doc?: string): Promise<Prova[]>;
  /** Os aparelhos cujas bases não cobrem mais (revogados, ou que assinaram duas histórias). */
  semCobertura(): Promise<Array<{ readonly aparelho: string; readonly motivo: MotivoSemCobertura }>>;
  /** As bases deste aparelho deixam de cobrir (para sempre): as lacunas que elas escondiam voltam a ser pedidas. */
  tirarCobertura(aparelho: string, motivo: MotivoSemCobertura): Promise<void>;

  /** Guarda uma versão; passando de `maximo`, as mais antigas saem. */
  guardarVersao(versao: VersaoComEstado, maximo: number): Promise<void>;
  /** As versões, da mais antiga à mais nova (sem o estado). */
  versoes(doc: string): Promise<Versao[]>;
  versao(doc: string, id: string): Promise<VersaoComEstado | null>;
  apagarVersao(doc: string, id: string): Promise<void>;

  fechar(): void;
}

/** As primitivas que cada adaptador oferece dentro de uma transação. */
export interface Transacao {
  info(doc: string): Promise<InfoDoDocumento | undefined>;
  porInfo(info: InfoDoDocumento): Promise<void>;
  todasAsInfos(): Promise<InfoDoDocumento[]>;
  pedacos(doc: string): Promise<Pedaco[]>;
  porPedaco(doc: string, bytes: Uint8Array): Promise<void>;
  tirarPedaco(doc: string, n: number): Promise<void>;
  registro(doc: string, aparelho: string, seq: number): Promise<Registro | undefined>;
  /** O de `seq` maior do aparelho. */
  ultimoRegistro(doc: string, aparelho: string): Promise<Registro | undefined>;
  /** Os de um documento (ou de um aparelho dele), por aparelho e `seq`. */
  registros(doc: string, aparelho?: string): Promise<Registro[]>;
  /** Os aparelhos que têm envelope no documento. */
  aparelhos(doc: string): Promise<string[]>;
  porRegistro(r: Registro): Promise<void>;
  tirarRegistro(doc: string, aparelho: string, seq: number): Promise<void>;
  cliente(doc: string, cliente: number): Promise<Vinculo | undefined>;
  porCliente(doc: string, v: Vinculo): Promise<void>;
  clientes(doc: string): Promise<Vinculo[]>;
  /** Os marcos guardados que falam de (`aparelho`, `seq`). */
  marcos(doc: string, aparelho: string, seq: number): Promise<MarcoDeBase[]>;
  porMarco(m: MarcoDeBase): Promise<void>;
  provas(doc?: string): Promise<Prova[]>;
  /** Guarda a prova se ainda não há uma do mesmo tipo, aparelho e base. */
  porProva(p: Prova): Promise<void>;
  semCobertura(): Promise<Array<{ readonly aparelho: string; readonly motivo: MotivoSemCobertura }>>;
  porSemCobertura(aparelho: string, motivo: MotivoSemCobertura): Promise<void>;
  versoes(doc: string): Promise<VersaoComEstado[]>;
  versao(doc: string, id: string): Promise<VersaoComEstado | undefined>;
  porVersao(v: VersaoComEstado): Promise<void>;
  tirarVersao(doc: string, id: string): Promise<void>;
  apagarDocumento(doc: string): Promise<void>;
}

const marco = (r: Registro): Marco => ({ aparelho: r.aparelho, seq: r.seq, id: r.id });
const ehToco = (r: Registro): boolean => r.bytes.length === 0;

/**
 * A fronteira e as lacunas de um documento a partir dos envelopes guardados. Para cada aparelho, o ponto de partida é
 * o que a base mais alta QUE VALE cobre dele (o estado dela está nos pedaços); daí a cadeia anda enquanto o envelope
 * seguinte estiver aqui. O que existe além de um buraco são as lacunas.
 *
 * Uma base não vale (R2e A4) se quem a fez está sem cobertura (revogado, ou assinou duas histórias) ou se ela mentiu (uma
 * prova `base`). E uma base que se apoia (`apoios`) numa base que não vale perde os marcos dos aparelhos que vieram de
 * lá (menos o do próprio autor, que fala da cadeia dele). Os `apoios` que saem são as bases que deram o ponto de partida.
 *
 * Num documento `limpo` (AP-1), o que já passou por aqui e o que o retrato do fim diz contam como vistos: nada disso faz
 * falta, e não se pede. Se ele voltar (`limpo` desligado), o que saiu com a limpeza vira lacuna, até o toco inclusive.
 */
export function fronteiraDe(
  registros: readonly Registro[],
  excluir: Exclusoes = SEM_EXCLUSOES,
  limpo = false,
): { readonly fronteira: Marco[]; readonly lacunas: Lacuna[]; readonly apoios: string[] } {
  const seqs = new Map<string, Map<number, Registro>>();
  const bases = new Map<string, Registro>();
  for (const r of registros) {
    const m = seqs.get(r.aparelho) ?? new Map<number, Registro>();
    m.set(r.seq, r);
    seqs.set(r.aparelho, m);
    if (r.tipo === 'base' || (limpo && r.tipo === 'fim')) bases.set(r.id, r);
  }
  const caiu = (b: Registro) => excluir.aparelhos.has(b.aparelho) || excluir.bases.has(b.id);
  const suspeitos = new Map<string, Set<string>>();
  const suspeitosDe = (b: Registro, caminho: Set<string>): Set<string> => {
    const ja = suspeitos.get(b.id);
    if (ja) return ja;
    const s = new Set<string>();
    caminho.add(b.id);
    for (const id of b.apoios) {
      const x = bases.get(id);
      if (!x || caminho.has(id)) continue;
      if (caiu(x)) for (const c of x.cobre) s.add(c.aparelho);
      for (const y of suspeitosDe(x, caminho)) s.add(y);
    }
    suspeitos.set(b.id, s);
    return s;
  };
  const coberto = new Map<string, { readonly m: Marco; readonly base: string }>();
  for (const b of bases.values()) {
    if (caiu(b)) continue;
    const s = suspeitosDe(b, new Set());
    for (const c of b.cobre) {
      if (c.aparelho !== b.aparelho && s.has(c.aparelho)) continue;
      if ((coberto.get(c.aparelho)?.m.seq ?? 0) < c.seq) coberto.set(c.aparelho, { m: c, base: b.id });
    }
  }
  const fronteira: Marco[] = [];
  const lacunas: Lacuna[] = [];
  const apoios = new Set<string>();
  for (const a of [...new Set([...seqs.keys(), ...coberto.keys()])].sort()) {
    const m = seqs.get(a) ?? new Map<number, Registro>();
    const c = coberto.get(a);
    if (c) apoios.add(c.base);
    let ponto: Marco | null = c?.m ?? null;
    for (let r = m.get((ponto?.seq ?? 0) + 1); r && (limpo || !ehToco(r)); r = m.get(r.seq + 1)) ponto = marco(r);
    const acima = [...m.keys()].filter((s) => s > (ponto?.seq ?? 0)).sort((x, y) => x - y);
    const ultimo = acima.at(-1);
    if (limpo && ultimo !== undefined) {
      fronteira.push(marco(m.get(ultimo) as Registro));
      continue;
    }
    if (ponto) fronteira.push(ponto);
    let de = (ponto?.seq ?? 0) + 1;
    for (const s of acima) {
      const falta = ehToco(m.get(s) as Registro) ? s : s - 1;
      if (falta >= de) lacunas.push({ aparelho: a, de, ate: falta });
      de = s + 1;
    }
  }
  return { fronteira, lacunas, apoios: [...apoios].sort() };
}
const semEstado = ({ estado: _e, ...v }: VersaoComEstado): Versao => v;
const porQuando = (a: Versao, b: Versao) => a.quando - b.quando || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

export abstract class ArmazemComum implements Armazem {
  abstract readonly nome: string;

  /** Roda `f` numa transação (de escrita se `escreve`): tudo ou nada. */
  protected abstract transacao<T>(escreve: boolean, f: (t: Transacao) => Promise<T>): Promise<T>;
  abstract fechar(): void;

  async info(doc: string): Promise<InfoDoDocumento | null> {
    return (await this.transacao(false, (t) => t.info(doc))) ?? null;
  }
  guardarInfo(info: InfoDoDocumento): Promise<void> {
    return this.transacao(true, async (t) => {
      const ciclo = info.ciclo ?? (await t.info(info.id))?.ciclo;
      await t.porInfo(ciclo ? { ...info, ciclo } : info);
    });
  }
  async documentos(): Promise<InfoDoDocumento[]> {
    return (await this.transacao(false, (t) => t.todasAsInfos())).sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  }
  apagarDocumento(doc: string): Promise<void> {
    return this.transacao(true, (t) => t.apagarDocumento(doc));
  }
  anotarCiclo(doc: string, { definitivo, tratados, ...resto }: NotaDoCiclo): Promise<void> {
    return this.transacao(true, async (t) => {
      const info = await t.info(doc);
      if (!info) return;
      const antes = info.ciclo ?? {};
      await t.porInfo({
        ...info,
        ciclo: {
          ...antes,
          ...resto,
          ...(definitivo ? { definitivos: [...new Set([...(antes.definitivos ?? []), definitivo])] } : {}),
          ...(tratados ? { tratados: { ...antes.tratados, ...tratados } } : {}),
        },
      });
    });
  }
  limparConteudo(doc: string): Promise<void> {
    return this.transacao(true, async (t) => {
      const info = await t.info(doc);
      const registros = await t.registros(doc);
      const provas = await t.provas(doc);
      await t.apagarDocumento(doc);
      if (!info) return;
      await t.porInfo({ ...info, ciclo: { ...info.ciclo, limpo: true } });
      const ultimos = new Map(registros.map((r) => [r.aparelho, r.seq] as const));
      for (const r of registros) {
        if (ehDoCiclo(r.tipo)) await t.porRegistro(r);
        else if (ultimos.get(r.aparelho) === r.seq) await t.porRegistro({ ...r, bytes: new Uint8Array(0), vinculos: [], cobre: [], apoios: [] });
      }
      for (const p of provas) await t.porProva(p);
    });
  }

  pedacos(doc: string): Promise<Pedaco[]> {
    return this.transacao(false, (t) => t.pedacos(doc));
  }
  guardarPedaco(doc: string, bytes: Uint8Array): Promise<void> {
    return this.transacao(true, (t) => t.porPedaco(doc, bytes));
  }
  trocarPedacos(doc: string, ns: readonly number[], junto: Uint8Array): Promise<void> {
    return this.transacao(true, async (t) => {
      const existem = new Set((await t.pedacos(doc)).map((p) => p.n));
      // se outra aba já juntou estes, não junta de novo (o conteúdo seria repetido, o que o Yjs aceita, mas pesa)
      if (ns.length === 0 || !ns.every((n) => existem.has(n))) return;
      for (const n of ns) await t.tirarPedaco(doc, n);
      await t.porPedaco(doc, junto);
    });
  }

  gravar(r: Registro, pedaco: Uint8Array | null, modo: 'anexar' | 'receber'): Promise<Gravou> {
    return this.transacao(true, async (t): Promise<Gravou> => {
      if (modo === 'anexar') {
        const u = await t.ultimoRegistro(r.doc, r.aparelho);
        if ((u?.seq ?? 0) + 1 !== r.seq || (u?.id ?? '') !== r.anterior) return { r: 'fora-de-ordem', ultimo: u ? marco(u) : null };
      } else {
        const provar = (p: Omit<Prova, 'doc' | 'quando'>) => t.porProva({ ...p, doc: r.doc, quando: r.recebido });
        // duas histórias assinadas pelo mesmo aparelho: a prova fica, e as bases dele deixam de cobrir (M7)
        const bifurcou = async (a: Registro, b: Registro): Promise<Gravou> => {
          // um toco não prova nada (os bytes dele já saíram)
          if (ehToco(a) || ehToco(b)) return { r: 'bifurcacao' };
          await provar({ aparelho: r.aparelho, tipo: 'bifurcacao', a: a.bytes, b: b.bytes, base: '' });
          await t.porSemCobertura(r.aparelho, 'bifurcacao');
          return { r: 'bifurcacao' };
        };
        const ja = await t.registro(r.doc, r.aparelho, r.seq);
        if (ja && ja.id !== r.id) return bifurcou(ja, r);
        // o envelope de verdade de um toco entra no lugar dele: o documento voltou, e o conteúdo ainda falta aqui
        // e a base que tinha entrado só com a parte do autor se completa (`vinculos` só dela mesma, e agora vêm os dos outros)
        const completa = ja?.tipo === 'base' && r.vinculos.length > ja.vinculos.length && ja.vinculos.every((v) => v.aparelho === ja.aparelho);
        if (ja && !ehToco(ja) && !completa) return { r: 'repetido' };
        const antes = r.seq > 1 ? await t.registro(r.doc, r.aparelho, r.seq - 1) : undefined;
        if (antes && antes.id !== r.anterior) return bifurcou(antes, r);
        const depois = await t.registro(r.doc, r.aparelho, r.seq + 1);
        if (depois && depois.anterior !== r.id) return bifurcou(r, depois);
        // a base cujo marco contradiz um envelope guardado não entra (A4, item 2)
        if (r.tipo === 'base') {
          for (const c of r.cobre) {
            const x = await t.registro(r.doc, c.aparelho, c.seq);
            const y = await t.registro(r.doc, c.aparelho, c.seq + 1);
            const contra = x && x.id !== c.id ? x : y && y.anterior !== c.id ? y : undefined;
            if (contra) {
              await provar({ aparelho: r.aparelho, tipo: 'base', a: r.bytes, b: contra.bytes, base: r.id });
              return { r: 'bifurcacao' };
            }
          }
        }
        // o envelope verdadeiro que contradiz o marco de uma base guardada: a base mentiu (a cobertura dela sai)
        for (const [seq, id] of [[r.seq, r.id], [r.seq - 1, r.anterior]] as const) {
          if (seq < 1) continue;
          for (const m of await t.marcos(r.doc, r.aparelho, seq)) {
            if (m.id === id) continue;
            const base = await t.registro(r.doc, m.autor, m.autorSeq);
            if (base) await provar({ aparelho: m.autor, tipo: 'base', a: base.bytes, b: r.bytes, base: m.base });
          }
        }
      }
      const novos: Vinculo[] = [];
      for (const v of r.vinculos) {
        const dono = await t.cliente(r.doc, v.cliente);
        if (dono !== undefined && dono.aparelho !== v.aparelho) return { r: 'cliente-alheio', cliente: v.cliente };
        if (dono === undefined) novos.push(v);
      }
      for (const v of novos) await t.porCliente(r.doc, v);
      await t.porRegistro(r);
      for (const c of r.tipo === 'base' ? r.cobre : []) await t.porMarco({ doc: r.doc, aparelho: c.aparelho, seq: c.seq, id: c.id, base: r.id, autor: r.aparelho, autorSeq: r.seq });
      if (pedaco) await t.porPedaco(r.doc, pedaco);
      if (ehDoCiclo(r.tipo)) {
        const info = await t.info(r.doc);
        if (info && !info.ciclo) await t.porInfo({ ...info, ciclo: {} });
      }
      return { r: 'novo' };
    });
  }

  vincular(doc: string, vinculos: readonly Vinculo[]): Promise<Gravou> {
    return this.transacao(true, async (t): Promise<Gravou> => {
      const novos: Vinculo[] = [];
      for (const v of vinculos) {
        const dono = await t.cliente(doc, v.cliente);
        if (dono !== undefined && dono.aparelho !== v.aparelho) return { r: 'cliente-alheio', cliente: v.cliente };
        if (dono === undefined) novos.push(v);
      }
      for (const v of novos) await t.porCliente(doc, v);
      return { r: novos.length > 0 ? 'novo' : 'repetido' };
    });
  }

  aparelhos(doc: string): Promise<string[]> {
    return this.transacao(false, async (t) => (await t.aparelhos(doc)).sort());
  }

  provas(doc?: string): Promise<Prova[]> {
    return this.transacao(false, (t) => t.provas(doc));
  }

  semCobertura(): Promise<Array<{ readonly aparelho: string; readonly motivo: MotivoSemCobertura }>> {
    return this.transacao(false, (t) => t.semCobertura());
  }

  tirarCobertura(aparelho: string, motivo: MotivoSemCobertura): Promise<void> {
    return this.transacao(true, (t) => t.porSemCobertura(aparelho, motivo));
  }

  /** O que não conta na fronteira deste documento (lido na mesma transação). */
  async #exclusoes(t: Transacao, doc: string): Promise<Exclusoes> {
    return {
      aparelhos: new Set((await t.semCobertura()).map((x) => x.aparelho)),
      bases: new Set((await t.provas(doc)).filter((p) => p.tipo === 'base').map((p) => p.base)),
    };
  }

  descartar(doc: string, aparelho: string, depoisDe: number): Promise<void> {
    return this.transacao(true, async (t) => {
      const saem = (await t.registros(doc, aparelho)).filter((r) => r.seq > depoisDe);
      for (const r of saem) await t.tirarRegistro(doc, aparelho, r.seq);
      if (!saem.some((r) => r.tipo === 'fim')) return;
      const info = await t.info(doc);
      if (info?.ciclo?.limpo && !(await t.registros(doc)).some((r) => r.tipo === 'fim')) await t.porInfo({ ...info, ciclo: { ...info.ciclo, limpo: false } });
    });
  }

  registros(doc: string, filtro: FiltroDeRegistros = {}): Promise<Registro[]> {
    return this.transacao(false, async (t) => {
      const lista = await t.registros(doc, filtro.aparelho);
      return lista.filter((r) => !ehToco(r) && r.seq > (filtro.depoisDe ?? 0));
    });
  }

  ultimos(doc: string): Promise<Marco[]> {
    return this.transacao(false, (t) => this.#ultimos(t, doc));
  }

  async #ultimos(t: Transacao, doc: string): Promise<Marco[]> {
    const saida: Marco[] = [];
    for (const a of (await t.aparelhos(doc)).sort()) {
      const u = await t.ultimoRegistro(doc, a);
      if (u) saida.push(marco(u));
    }
    return saida;
  }

  async ultimo(doc: string, aparelho: string): Promise<Marco | null> {
    const u = await this.transacao(false, (t) => t.ultimoRegistro(doc, aparelho));
    return u ? marco(u) : null;
  }

  retrato(doc: string): Promise<{ readonly pedacos: Pedaco[]; readonly fronteira: Marco[]; readonly apoios: string[] }> {
    return this.transacao(false, async (t) => {
      const { fronteira, apoios } = await this.#fronteira(t, doc);
      return { pedacos: await t.pedacos(doc), fronteira, apoios };
    });
  }

  lacunas(doc: string): Promise<Lacuna[]> {
    return this.transacao(false, async (t) => (await this.#fronteira(t, doc)).lacunas);
  }

  async #fronteira(t: Transacao, doc: string): Promise<ReturnType<typeof fronteiraDe>> {
    return fronteiraDe(await t.registros(doc), await this.#exclusoes(t, doc), (await t.info(doc))?.ciclo?.limpo === true);
  }

  async clientes(doc: string): Promise<Vinculo[]> {
    return (await this.transacao(false, (t) => t.clientes(doc))).sort((a, b) => a.cliente - b.cliente);
  }

  guardarVersao(v: VersaoComEstado, maximo: number): Promise<void> {
    return this.transacao(true, async (t) => {
      await t.porVersao(v);
      const todas = (await t.versoes(v.doc)).sort(porQuando);
      for (const velha of todas.slice(0, Math.max(0, todas.length - Math.max(1, maximo)))) await t.tirarVersao(v.doc, velha.id);
    });
  }
  async versoes(doc: string): Promise<Versao[]> {
    return (await this.transacao(false, (t) => t.versoes(doc))).sort(porQuando).map(semEstado);
  }
  async versao(doc: string, id: string): Promise<VersaoComEstado | null> {
    return (await this.transacao(false, (t) => t.versao(doc, id))) ?? null;
  }
  apagarVersao(doc: string, id: string): Promise<void> {
    return this.transacao(true, (t) => t.tirarVersao(doc, id));
  }
}

// --- na memória ------------------------------------------------------------------------------------------------------

/** O que um armazém em memória guarda. Duas instâncias com o mesmo `Memoria` são duas abas no mesmo armazém. */
export class Memoria {
  readonly infos = new Map<string, InfoDoDocumento>();
  readonly pedacos = new Map<number, { doc: string; bytes: Uint8Array }>();
  proximoPedaco = 1;
  /** `doc\0aparelho\0seq` */
  readonly registros = new Map<string, Registro>();
  /** `doc\0cliente` */
  readonly clientes = new Map<string, Vinculo>();
  /** `doc\0aparelho\0seq\0base` */
  readonly marcos = new Map<string, MarcoDeBase>();
  /** `doc\0aparelho\0tipo\0base` */
  readonly provas = new Map<string, Prova>();
  /** aparelho → motivo */
  readonly semCobertura = new Map<string, MotivoSemCobertura>();
  /** `doc\0id` */
  readonly versoes = new Map<string, VersaoComEstado>();
  /** As transações passam uma de cada vez. */
  fila: Promise<unknown> = Promise.resolve();
}

const chave = (...partes: Array<string | number>) => partes.join('\u0000');
const copia = (b: Uint8Array) => b.slice();
const porAparelhoESeq = (a: Registro, b: Registro) => (a.aparelho < b.aparelho ? -1 : a.aparelho > b.aparelho ? 1 : a.seq - b.seq);

/**
 * O armazém em memória: some ao fechar a página. Serve aos testes, ao modo sem armazenamento (navegação privada que
 * barra o IndexedDB) e de modelo para os outros adaptadores. As cópias na entrada e na saída imitam o que o IndexedDB faz.
 */
export class ArmazemMemoria extends ArmazemComum {
  readonly nome = 'memória';
  readonly #m: Memoria;

  constructor(memoria: Memoria = new Memoria()) {
    super();
    this.#m = memoria;
  }

  protected transacao<T>(escreve: boolean, f: (t: Transacao) => Promise<T>): Promise<T> {
    const m = this.#m;
    const desfazer: Array<() => void> = [];
    const por = <K, V>(mapa: Map<K, V>, k: K, v: V) => {
      const tinha = mapa.has(k);
      const antes = mapa.get(k);
      desfazer.push(() => (tinha ? mapa.set(k, antes as V) : mapa.delete(k)));
      mapa.set(k, v);
    };
    const tirar = <K, V>(mapa: Map<K, V>, k: K) => {
      if (!mapa.has(k)) return;
      const antes = mapa.get(k) as V;
      desfazer.push(() => mapa.set(k, antes));
      mapa.delete(k);
    };
    const soEscrita = () => {
      if (!escreve) throw new Error('transação só de leitura');
    };
    const regs = (doc: string) => [...m.registros.values()].filter((r) => r.doc === doc);
    const t: Transacao = {
      info: async (doc) => m.infos.get(doc),
      porInfo: async (i) => (soEscrita(), por(m.infos, i.id, { ...i })),
      todasAsInfos: async () => [...m.infos.values()].map((i) => ({ ...i })),
      pedacos: async (doc) =>
        [...m.pedacos.entries()].filter(([, p]) => p.doc === doc).map(([n, p]) => ({ n, bytes: copia(p.bytes) })).sort((a, b) => a.n - b.n),
      porPedaco: async (doc, bytes) => {
        soEscrita();
        const n = m.proximoPedaco++;
        por(m.pedacos, n, { doc, bytes: copia(bytes) });
      },
      tirarPedaco: async (doc, n) => {
        soEscrita();
        if (m.pedacos.get(n)?.doc === doc) tirar(m.pedacos, n);
      },
      registro: async (doc, aparelho, seq) => clonar(m.registros.get(chave(doc, aparelho, seq))),
      ultimoRegistro: async (doc, aparelho) => clonar(regs(doc).filter((r) => r.aparelho === aparelho).sort((a, b) => b.seq - a.seq)[0]),
      registros: async (doc, aparelho) =>
        regs(doc)
          .filter((r) => aparelho === undefined || r.aparelho === aparelho)
          .sort(porAparelhoESeq)
          .map((r) => clonar(r) as Registro),
      aparelhos: async (doc) => [...new Set(regs(doc).map((r) => r.aparelho))],
      porRegistro: async (r) => (soEscrita(), por(m.registros, chave(r.doc, r.aparelho, r.seq), clonar(r) as Registro)),
      tirarRegistro: async (doc, aparelho, seq) => (soEscrita(), tirar(m.registros, chave(doc, aparelho, seq))),
      cliente: async (doc, c) => {
        const v = m.clientes.get(chave(doc, c));
        return v ? { ...v } : undefined;
      },
      porCliente: async (doc, v) => (soEscrita(), por(m.clientes, chave(doc, v.cliente), { cliente: v.cliente, aparelho: v.aparelho, sessao: v.sessao })),
      clientes: async (doc) => [...m.clientes.entries()].filter(([k]) => k.startsWith(`${doc}\u0000`)).map(([, v]) => ({ ...v })),
      marcos: async (doc, aparelho, seq) => [...m.marcos.values()].filter((x) => x.doc === doc && x.aparelho === aparelho && x.seq === seq).map((x) => ({ ...x })),
      porMarco: async (x) => (soEscrita(), por(m.marcos, chave(x.doc, x.aparelho, x.seq, x.base), { ...x })),
      provas: async (doc) => [...m.provas.values()].filter((p) => doc === undefined || p.doc === doc).map((p) => ({ ...p, a: copia(p.a), b: copia(p.b) })),
      porProva: async (p) => {
        soEscrita();
        const k = chave(p.doc, p.aparelho, p.tipo, p.base);
        if (!m.provas.has(k)) por(m.provas, k, { ...p, a: copia(p.a), b: copia(p.b) });
      },
      semCobertura: async () => [...m.semCobertura].map(([aparelho, motivo]) => ({ aparelho, motivo })),
      porSemCobertura: async (aparelho, motivo) => {
        soEscrita();
        if (!m.semCobertura.has(aparelho)) por(m.semCobertura, aparelho, motivo);
      },
      versoes: async (doc) => [...m.versoes.values()].filter((v) => v.doc === doc).map((v) => ({ ...v, estado: copia(v.estado) })),
      versao: async (doc, id) => {
        const v = m.versoes.get(chave(doc, id));
        return v ? { ...v, estado: copia(v.estado) } : undefined;
      },
      porVersao: async (v) => (soEscrita(), por(m.versoes, chave(v.doc, v.id), { ...v, estado: copia(v.estado) })),
      tirarVersao: async (doc, id) => (soEscrita(), tirar(m.versoes, chave(doc, id))),
      apagarDocumento: async (doc) => {
        soEscrita();
        tirar(m.infos, doc);
        for (const [n, p] of [...m.pedacos]) if (p.doc === doc) tirar(m.pedacos, n);
        for (const r of regs(doc)) tirar(m.registros, chave(r.doc, r.aparelho, r.seq));
        for (const k of [...m.clientes.keys()]) if (k.startsWith(`${doc}\u0000`)) tirar(m.clientes, k);
        for (const [k, x] of [...m.marcos]) if (x.doc === doc) tirar(m.marcos, k);
        for (const [k, p] of [...m.provas]) if (p.doc === doc) tirar(m.provas, k);
        for (const [k, v] of [...m.versoes]) if (v.doc === doc) tirar(m.versoes, k);
      },
    };
    const rodar = async () => {
      try {
        return await f(t);
      } catch (e) {
        for (const d of desfazer.reverse()) d();
        throw e;
      }
    };
    // as de leitura também esperam a vez: no meio de uma escrita (que tem `await`) veriam metade dela
    const vez = m.fila.then(rodar, rodar);
    m.fila = vez.catch(() => undefined);
    return vez;
  }

  fechar(): void {
    // nada a fechar
  }
}

function clonar(r: Registro | undefined): Registro | undefined {
  return r ? { ...r, bytes: r.bytes.slice(), vinculos: r.vinculos.map((v) => ({ ...v })), cobre: r.cobre.map((c) => ({ ...c })), apoios: [...r.apoios] } : undefined;
}
