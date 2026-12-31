// SPDX-License-Identifier: MPL-2.0

/**
 * O DOCUMENTO (ARQUITETURA §6.2): a camada fina sobre o Yjs, como o `DocStore` do Maker, para todo app. Um `Documento`
 * é um Y.Doc com id, tipo e versão do esquema, que:
 *
 * - se monta do armazém local ao abrir (o original mora no aparelho) e grava cada mudança antes de ela sair;
 * - agrupa as mudanças seguidas (a cada ~300 ms digitando, ou ao parar) num ENVELOPE cifrado com a chave da época e
 *   assinado por este aparelho, na cadeia dele (`seq`, `anterior`), e o entrega a quem leva (`aoSair`; o transporte
 *   é a X4);
 * - recebe envelopes de fora em qualquer ordem e com repetição, e recusa o que não vale: o aparelho desconhecido ou
 *   revogado, a assinatura errada, quem não escreve, a época sem chave, a cadeia bifurcada, o cliente de outro;
 * - passa tudo às outras abas do aparelho pelo canal, faz as BASES, guarda as VERSÕES (o histórico) e avisa da
 *   MISTURA GRANDE (§6.5), e leva a PRESENÇA (§6.6);
 * - conhece o CICLO DE VIDA (AP-1, §6.8): com um fim valendo (deste documento ou do espaço inteiro) não muda mais e avisa
 *   (`aoFim`). Ele só faz e recebe os envelopes; quem decide o que fazer com um fim é o `CicloDoEspaco`.
 *
 * O app mexe no `y` (o Y.Doc) pelos tipos do Yjs; o `Y` sai daqui (`export { Y }`), porque só a sincronia importa o
 * `yjs` (§4). Quem não escreve (o leitor) pode abrir e ver; o que ele mudar não é gravado nem sai (`aoRecusarLocal`).
 */
import { bytesToHex, randomBytes } from '@noble/hashes/utils.js';
import { iguais, paraBase64url, type Chaveiro, type Identidade } from '@ekfrase/identidade';
import * as Y from 'yjs';
import type { CanalDeAbas } from './abas.ts';
import { alemDoMarco } from './adocao.ts';
import { contarForaDaBase } from './base-por-revogacao.ts';
import { precisaDeBasePropria } from './poda.ts';
import type { Armazem, Lacuna, MotivoDaVersao, Registro, Versao } from './armazem.ts';
import { fimValendo, lerCiclo, retratoDe, SEM_CICLO, type DadosDoCiclo, type FimValendo } from './ciclo-do-documento.ts';
import {
  abrirConteudo,
  clienteDe,
  conferirEnvelope,
  envelopesQueValem,
  ehAdocao,
  ehDocDoEspaco,
  ehDoCiclo,
  lerConteudoDaVolta,
  lerConteudoDeAdocao,
  lerConteudoDeBase,
  lerConteudoDeMudanca,
  lerConteudoDePresenca,
  lerConteudoDoCiente,
  lerConteudoDoFim,
  lerEnvelope,
  montarConteudoDaVolta,
  montarConteudoDeAdocao,
  montarConteudoDeBase,
  montarConteudoDeMudanca,
  montarConteudoDePresenca,
  montarConteudoDoCiente,
  montarConteudoDoFim,
  montarEnvelope,
  SESSAO_BYTES,
  vinculoDe,
  type ClaroDoCiclo,
  type Envelope,
  type Marco,
  type MotivoDoFim,
  type RespostaDoCiente,
  type RetratoComProva,
  type TipoDeEnvelope,
  type TipoDoCiclo,
  type Vinculo,
} from './envelope.ts';
import { passaDoLimite } from './marco.ts';
import { PAPEIS_QUE_ESCREVEM, PAPEIS_QUE_FAZEM_BASE, podeNoCiclo, type Papel, type Porteiro } from './porteiro.ts';
import { clientesDoAviso, Presenca } from './presenca.ts';

export type MotivoDaRecusa =
  | 'formato'
  | 'outro-documento'
  | 'tipo'
  | 'desconhecido'
  | 'revogado'
  | 'assinatura'
  | 'sem-permissao'
  | 'sem-chave'
  | 'decifrar'
  | 'conteudo'
  | 'bifurcacao'
  | 'cliente-alheio'
  /** O documento (ou o espaço dele) acabou: o que passa do retrato do fim não entra (AP-1; `docs/protocolo/ciclo/` §3). */
  | 'fim'
  /** Quem fez já saiu do espaço, ou perdeu o capítulo, e isto passa do marco dele (X13-6; `docs/protocolo/membros/` §8). */
  | 'marco';

export type Recebido =
  | { readonly r: 'aceito'; readonly id: string; readonly tipo: TipoDeEnvelope }
  | { readonly r: 'repetido'; readonly id: string; readonly tipo: TipoDeEnvelope }
  | { readonly r: 'recusado'; readonly motivo: MotivoDaRecusa };

export class ErroDeSincronia extends Error {
  /**
   * - `sem-sessao`: o estado tem um cliente de que este aparelho não sabe a sessão (a base não pode dizer de quem é);
   * - `incompleta`: o estado da base não tem tudo o que está guardado aqui (ela não é feita);
   * - `fim`: o documento acabou (foi apagado ou trocado) e não muda mais;
   * - `definitivo`: passaram as 48 h, e não dá mais para restaurar.
   */
  readonly codigo: 'tipo' | 'sem-chave' | 'sem-permissao' | 'cliente-alheio' | 'sem-sessao' | 'incompleta' | 'ocupado' | 'fechado' | 'fim' | 'definitivo';
  constructor(codigo: ErroDeSincronia['codigo']) {
    super(`sincronia: ${codigo}`);
    this.codigo = codigo;
  }
}

/** O que o documento precisa saber do espaço dele: o fim do espaço inteiro vale para todos (o `CicloDoEspaco` é um). */
export interface CicloDoDocumento {
  /** O fim do espaço, com o retrato deste documento; `null` = o espaço está vivo. */
  fimDoEspaco(doc: string): FimValendo | null;
  /** O documento abriu: o espaço o avisa quando algo muda (`conferirFim`). Devolve como desligar. */
  ligar(documento: Documento): () => void;
}

export interface OpcoesDoDocumento {
  readonly id: string;
  /** O tipo do app (`cena`, `nota`, `mundo`…): abrir com outro tipo é erro. */
  readonly tipo: string;
  readonly esquema?: number;
  readonly armazem: Armazem;
  /** As chaves DESTE aparelho (assinam os envelopes). */
  readonly identidade: Identidade;
  /** As chaves do documento, por época (a atual cifra; as outras abrem o que veio antes). */
  readonly chaveiro: Chaveiro;
  readonly porteiro: Porteiro;
  /** O canal entre as abas (`canalDoNavegador`); `null` = esta aba sozinha. */
  readonly canal?: CanalDeAbas | null;
  /** Milissegundos para juntar as mudanças seguidas num envelope (300). */
  readonly agrupar?: number;
  readonly agora?: () => number;
  /** Uma versão a cada tanto de escrita (10 min). */
  readonly versaoACada?: number;
  /** Quantas versões ficam (50, como as `versoes_cena` do Writer). */
  readonly maximoDeVersoes?: number;
  /** A partir de quantos bytes uma mudança de fora, chegando sobre escrita local ainda sem versão, é "mistura grande". */
  readonly misturaGrande?: number;
  /** A partir de quantos pedaços o armazém junta tudo num só ao abrir. */
  readonly pedacosParaJuntar?: number;
  /** Papéis que podem gravar atualizações neste documento (padrão: `PAPEIS_QUE_ESCREVEM`). Em comentários/conversa (X9): `PAPEIS_QUE_COMENTAM`. */
  readonly papeisQueEscrevem?: ReadonlySet<Papel>;
  /**
   * Só para olhar: chamado uma vez por envelope de fora que o `receber` recusou, com o motivo (o diagnóstico do app conta
   * os recusados de verdade, não as consultas ao porteiro). Não muda o que o documento faz.
   */
  readonly aoRecusar?: (motivo: MotivoDaRecusa) => void;
  /** O ciclo de vida do espaço (`CicloDoEspaco`); sem ele, só o fim do próprio documento conta. */
  readonly ciclo?: CicloDoDocumento;
}

/** Quantos envelopes têm a assinatura conferida juntos, e a partir de quantos vale a pena pedir ao WebCrypto. */
const LEVA_DE_CONFERENCIA = 200;
const LEVA_MINIMA = 4;

/** Um envelope já lido e a pública com que a assinatura dele valeu. */
interface Conferido {
  readonly e: Envelope;
  readonly publica: Uint8Array;
}

const ORIGEM_ARMAZEM = Symbol('ekfrase:armazem');
const ORIGEM_REMOTA = Symbol('ekfrase:remota');

/** Os `clientID` que uma mudança Yjs traz; `null` se não é uma mudança Yjs. */
function clientesDaMudanca(u: Uint8Array): number[] | null {
  try {
    return [...Y.parseUpdateMeta(u).from.keys()].sort((a, b) => a - b);
  } catch {
    return null;
  }
}

const semEstado = <T extends { estado: Uint8Array }>({ estado: _e, ...v }: T): Omit<T, 'estado'> => v;

const mesmosClientes = (a: readonly number[], b: readonly number[]): boolean => {
  const x = [...new Set(a)].sort((p, q) => p - q);
  const y = [...new Set(b)].sort((p, q) => p - q);
  return x.length === y.length && x.every((c, i) => c === y[i]) && y.length === b.length;
};

/**
 * O estado de uma base: o de agora, SEM o conteúdo do que foi apagado (B7-3). Juntar os pedaços com `Y.mergeUpdates` não basta:
 * ele só acrescenta a marca de apagado, e a base levaria a quem entra depois o texto que alguém apagou, o título de um capítulo
 * que saiu dali, tudo. Aplicado num `Y.Doc`, o Yjs joga fora o conteúdo apagado e guarda só o lugar dele (o que falta chegar,
 * numa cadeia com buraco, continua no estado). Os clientes são os mesmos, então os vínculos da base não mudam.
 */
function estadoDeAgora(pedacos: readonly Uint8Array[]): Uint8Array {
  const y = new Y.Doc();
  if (pedacos.length > 0) Y.applyUpdate(y, Y.mergeUpdates([...pedacos]));
  const estado = Y.encodeStateAsUpdate(y);
  y.destroy();
  return estado;
}

/** O retrato de um fim como os marcos de uma base, sem os ids (o `cobre` do registro dele). */
const marcosDoFim = (c: ClaroDoCiclo): Marco[] => (c.tipo === 'fim' && c.retrato ? Object.entries(c.retrato).map(([aparelho, { seq }]) => ({ aparelho, seq, id: '' })) : []);

/** De um estado, só o que estes clientes escreveram, com tudo o que foi apagado (as marcas de apagado não têm autor). */
function soDosClientes(estado: Uint8Array, clientes: ReadonlySet<number>): Uint8Array {
  const alheios = new Map([...Y.parseUpdateMeta(estado).to].filter(([c]) => !clientes.has(c)));
  return Y.diffUpdate(estado, Y.encodeStateVector(alheios));
}

/** O estado tem tudo o que os pedaços têm? Um aparelho só apaga o que a base cobre depois desta conferência. */
function temTudo(estado: Uint8Array, pedacos: readonly Uint8Array[]): boolean {
  const tem = Y.parseUpdateMeta(estado).to;
  return pedacos.every((p) => [...Y.parseUpdateMeta(p).to].every(([c, ate]) => (tem.get(c) ?? 0) >= ate));
}

/** Uma base que entrou só com a parte do autor: até onde ela vai em cada cliente dos outros. */
interface BaseEmParte {
  readonly aparelho: string;
  readonly seq: number;
  readonly alheios: ReadonlyArray<{ readonly aparelho: string; readonly cliente: number; readonly ate: number }>;
}

/** Um envelope que adota leva mais ou menos estes bytes de cada vez (cabe no pedaço do servidor). */
const BYTES_POR_ADOCAO = 512 * 1024;

export class Documento {
  readonly id: string;
  readonly tipo: string;
  readonly esquema: number;
  /** O Y.Doc do app. */
  readonly y: Y.Doc;
  readonly presenca: Presenca;

  readonly #o: OpcoesDoDocumento;
  readonly #eu: string;
  /** A sessão desta abertura (16 letras hex): o `clientID` deste Y.Doc sai dela (`clienteDe`). */
  readonly #sessao: string;
  readonly #agora: () => number;
  readonly #vinculos: Map<number, string>;
  /** As bases de que só a parte do autor entrou, por id; `null` = ainda não se olhou o que está guardado. */
  #emParte: Map<string, BaseEmParte> | null = null;
  /** Os aparelhos que este já marcou sem cobertura no armazém (para não gravar de novo). */
  readonly #semCobertura = new Set<string>();
  #fila: Uint8Array[] = [];
  #relogio: ReturnType<typeof setTimeout> | null = null;
  #vez: Promise<unknown> = Promise.resolve();
  #fechado = false;
  #ultimaVersao: number;
  #editadoDesdeVersao = false;
  readonly #aoSair = new Set<(e: Envelope) => void>();
  readonly #aoMisturar = new Set<(v: Versao) => void>();
  readonly #aoRecusarLocal = new Set<() => void>();
  readonly #aoFim = new Set<(fim: FimValendo | null) => void>();
  readonly #tirarDoCanal: (() => void) | null;
  readonly #tirarDoCiclo: (() => void) | null;
  #ciclo: DadosDoCiclo = SEM_CICLO;
  /** Chegou uma adoção: quem faz base faz uma, para quem entrou depois e não tem a chave da época de quem saiu. */
  #adotaram = false;
  /** O fim que vale agora (deste documento ou do espaço). */
  #fim: FimValendo | null = null;
  readonly #papeisQueEscrevem: ReadonlySet<Papel>;

  private constructor(o: OpcoesDoDocumento, y: Y.Doc, vinculos: Map<number, string>, ultimaVersao: number, sessao: string) {
    this.#o = o;
    this.id = o.id;
    this.tipo = o.tipo;
    this.esquema = o.esquema ?? 1;
    this.y = y;
    this.#eu = o.identidade.endereco;
    this.#sessao = sessao;
    this.#agora = o.agora ?? Date.now;
    this.#vinculos = vinculos;
    this.#ultimaVersao = ultimaVersao;
    this.#papeisQueEscrevem = o.papeisQueEscrevem ?? PAPEIS_QUE_ESCREVEM;
    y.on('update', (u: Uint8Array, origem: unknown) => {
      if (origem === ORIGEM_ARMAZEM || origem === ORIGEM_REMOTA || this.#fechado) return;
      if (!this.podeEscrever) {
        for (const f of this.#aoRecusarLocal) f();
        return;
      }
      this.#fila.push(u);
      this.#editadoDesdeVersao = true;
      this.#agendar();
    });
    this.presenca = new Presenca(y, {
      enviar: (c) => this.#enviarPresenca(c),
      donoDoCliente: (c) => (c === y.clientID ? this.#eu : this.#vinculos.get(c)),
      vincular: (c, a) => void this.#vinculos.set(c, a),
    });
    this.#tirarDoCanal =
      o.canal?.aoReceber((m) => {
        if (m.doc === this.id && !this.#fechado) void this.#naVez(() => this.#receberUm(m.envelope, true));
      }) ?? null;
    this.#fim = o.ciclo?.fimDoEspaco(o.id) ?? null;
    this.#tirarDoCiclo = o.ciclo?.ligar(this) ?? null;
  }

  /** Abre (ou cria) o documento a partir do armazém. */
  static async abrir(o: OpcoesDoDocumento): Promise<Documento> {
    const agora = o.agora ?? Date.now;
    const info = await o.armazem.info(o.id);
    if (info && info.tipo !== o.tipo) throw new ErroDeSincronia('tipo');
    if (!info) await o.armazem.guardarInfo({ id: o.id, tipo: o.tipo, esquema: o.esquema ?? 1, criado: agora() });

    const y = new Y.Doc();
    const pedacos = await o.armazem.pedacos(o.id);
    let juntos: Uint8Array | null = null;
    try {
      juntos = pedacos.length > 1 ? Y.mergeUpdates(pedacos.map((p) => p.bytes)) : (pedacos[0]?.bytes ?? null);
      if (juntos) Y.applyUpdate(y, juntos, ORIGEM_ARMAZEM);
    } catch {
      // um pedaço estragado não leva os outros junto
      juntos = null;
      for (const p of pedacos) {
        try {
          Y.applyUpdate(y, p.bytes, ORIGEM_ARMAZEM);
        } catch {
          // fica de fora
        }
      }
    }
    if (juntos && pedacos.length >= (o.pedacosParaJuntar ?? 64)) await o.armazem.trocarPedacos(o.id, pedacos.map((p) => p.n), juntos);

    const vinculos = new Map((await o.armazem.clientes(o.id)).map((v) => [v.cliente, v.aparelho] as const));
    // o cliente deste Y.Doc sai do aparelho e de uma sessão nova (R2e M3), e não pode ser um que já existe aqui
    let sessao = '';
    do {
      sessao = bytesToHex(randomBytes(SESSAO_BYTES));
      y.clientID = clienteDe(o.identidade.endereco, o.id, sessao);
    } while (vinculos.has(y.clientID));

    const versoes = await o.armazem.versoes(o.id);
    const d = new Documento(o, y, vinculos, versoes.at(-1)?.quando ?? agora(), sessao);
    await d.#conferirRevogados();
    if (info?.ciclo) await d.#relerCiclo();
    return d;
  }

  /** A sessão desta abertura (16 letras hex; o `clientID` do `y` sai dela e do aparelho). */
  get sessao(): string {
    return this.#sessao;
  }

  /** O papel deste aparelho (da pessoa dele) no documento; `null` = não é membro ou o aparelho não vale. */
  get papel(): Papel | null {
    const a = this.#o.porteiro.aparelho(this.#eu);
    return a.ok ? this.#o.porteiro.papel(a.pessoa, this.id) : null;
  }

  /** Escreve quem tem o papel, enquanto o documento não acabou. No documento do espaço ninguém escreve: só o ciclo dele anda. */
  get podeEscrever(): boolean {
    const p = this.papel;
    return p !== null && this.#papeisQueEscrevem.has(p) && this.#fim === null && !ehDocDoEspaco(this.id);
  }

  /** O fim que vale neste documento (o dele ou o do espaço inteiro); `null` = está vivo. */
  get fim(): FimValendo | null {
    return this.#fim;
  }

  /**
   * De que aparelho é o valor de agora de uma chave de um mapa deste documento (`null` = não se sabe). O vínculo de cada
   * `clientID` com o aparelho é conferido na chegada de cada envelope: ninguém grava em nome de outro. É o que um app usa antes
   * de obedecer, sozinho, a um campo que qualquer pessoa que escreve no documento pode ter posto.
   */
  aparelhoDaChave(mapa: Y.Map<unknown>, chave: string): string | null {
    const item = mapa.doc === this.y ? mapa._map.get(chave) : undefined;
    if (!item) return null;
    return item.id.client === this.y.clientID ? this.#eu : (this.#vinculos.get(item.id.client) ?? null);
  }

  /** Pode fazer base (o dono e o editor; o escritor manda mudanças, R2e A4)? */
  get podeFazerBase(): boolean {
    const p = this.papel;
    return p !== null && PAPEIS_QUE_FAZEM_BASE.has(p) && this.#fim === null && !ehDocDoEspaco(this.id);
  }

  /** Muda o documento (numa transação do Yjs). Lança `sem-permissao` para quem não escreve e `fim` se ele acabou. */
  mudar(f: (y: Y.Doc) => void): void {
    if (this.#fechado) throw new ErroDeSincronia('fechado');
    if (this.#fim) throw new ErroDeSincronia('fim');
    if (!this.podeEscrever) throw new ErroDeSincronia('sem-permissao');
    this.y.transact(() => f(this.y));
  }

  /** Cada envelope DESTE aparelho que precisa sair (feito nesta aba ou em outra): o transporte (X4) leva. */
  aoSair(f: (e: Envelope) => void): () => void {
    this.#aoSair.add(f);
    return () => void this.#aoSair.delete(f);
  }

  /** Uma mistura grande: a versão de antes ficou guardada ("Misturei as duas versões; ver as duas"). */
  aoMisturar(f: (v: Versao) => void): () => void {
    this.#aoMisturar.add(f);
    return () => void this.#aoMisturar.delete(f);
  }

  /**
   * O documento acabou (com o fim que vale) ou voltou (`null`). O que a pessoa digitou até aqui já está gravado: o app
   * fecha a tela dele, e o `CicloDoEspaco` cuida do resto.
   */
  aoFim(f: (fim: FimValendo | null) => void): () => void {
    this.#aoFim.add(f);
    return () => void this.#aoFim.delete(f);
  }

  /** Quem não escreve (ou escreve num documento que acabou) mudou o Y.Doc: a mudança não foi gravada nem sai. */
  aoRecusarLocal(f: () => void): () => void {
    this.#aoRecusarLocal.add(f);
    return () => void this.#aoRecusarLocal.delete(f);
  }

  /** Grava e manda agora o que estava esperando para juntar. */
  descarregar(): Promise<void> {
    if (this.#relogio !== null) {
      clearTimeout(this.#relogio);
      this.#relogio = null;
    }
    return this.#naVez(() => this.#descarregar());
  }

  /** Envelopes que chegaram de fora (de outro aparelho, do servidor, do pendrive), em qualquer ordem. */
  receber(envelopes: readonly Uint8Array[]): Promise<Recebido[]> {
    if (this.#fechado) return Promise.reject(new ErroDeSincronia('fechado'));
    return this.#naVez(async () => {
      const saida: Recebido[] = [];
      for (let i = 0; i < envelopes.length; i += LEVA_DE_CONFERENCIA) {
        const leva = envelopes.slice(i, i + LEVA_DE_CONFERENCIA);
        const conferidos = await this.#conferirLeva(leva);
        for (const [k, b] of leva.entries()) saida.push(await this.#receberUm(b, false, conferidos.get(k)));
      }
      if (saida.some((x) => x.r === 'aceito' && x.tipo !== 'presenca')) await this.#completarBases();
      if (this.#adotaram) {
        this.#adotaram = false;
        if (this.podeFazerBase && this.#fim === null) await this.#fazerBase().catch(() => undefined);
      }
      const aoRecusar = this.#o.aoRecusar;
      if (aoRecusar) {
        for (const x of saida) {
          if (x.r !== 'recusado') continue;
          try {
            aoRecusar(x.motivo);
          } catch {
            // quem olha não atrapalha o receber
          }
        }
      }
      return saida;
    });
  }

  /**
   * A revogação que chegou depois (o app passou ao porteiro): as bases dos aparelhos revogados deixam de cobrir, e o que
   * elas escondiam volta a ser lacuna (R2e A4). O documento confere sozinho ao abrir, ao dar a fronteira e as lacunas e ao
   * fazer base.
   */
  conferirRevogacoes(): Promise<void> {
    return this.#naVez(async () => {
      await this.#conferirRevogados();
      await this.#completarBases();
    });
  }

  /**
   * Há envelopes ou bases de um aparelho revogado neste documento ainda sem uma base válida de aparelho ativo cobrindo-os?
   * Quando um aparelho que sobreviveu descobre a revogação, refazer a base garante que aparelhos novos recebam o estado
   * sem esbarrar em `revogado` nem perder cobertura.
   */
  async precisaBasePorRevogacao(): Promise<boolean> {
    if (this.#fechado || !this.podeFazerBase) return false;
    return this.#naVez(async () => {
      await this.#conferirRevogados();
      const regs = await this.#o.armazem.registros(this.id);
      if (regs.length === 0) return false;
      const todosSemCob = await this.#o.armazem.semCobertura();
      const semCob = new Set(todosSemCob.map((x) => x.aparelho));
      const revogados = new Set(todosSemCob.filter((x) => x.motivo === 'revogado').map((x) => x.aparelho));
      for (const r of regs) {
        const ap = this.#o.porteiro.aparelho(r.aparelho);
        if (!ap.ok && ap.erro === 'revogado') revogados.add(r.aparelho);
      }
      for (const v of await this.#o.armazem.clientes(this.id)) {
        const ap = this.#o.porteiro.aparelho(v.aparelho);
        if (!ap.ok && ap.erro === 'revogado') revogados.add(v.aparelho);
      }
      if (revogados.size === 0) return false;
      const basesRevogadas = new Set(regs.filter((r) => r.tipo === 'base' && revogados.has(r.aparelho)).map((r) => r.id));
      let maxBaseRevogada = 0;
      for (const r of regs) if (basesRevogadas.has(r.id)) maxBaseRevogada = Math.max(maxBaseRevogada, r.recebido);
      // só o que uma base nova consegue cobrir (RA-3/M1): ela cobre a fronteira de agora, então o que está acima de um
      // buraco da cadeia do revogado (que só uma base dele, que não vale mais, preenchia) nunca seria coberto, e a base se
      // repetiria a cada abertura. O estado desses envelopes já está nos pedaços: a base nova o leva do mesmo jeito.
      const ate = new Map((await this.#o.armazem.retrato(this.id)).fronteira.map((m) => [m.aparelho, m.seq] as const));
      const updatesRevogados = regs.filter((r) => r.tipo === 'atualizacao' && revogados.has(r.aparelho) && r.seq <= (ate.get(r.aparelho) ?? 0));
      const temBaseAtivaLimpa = regs.some((b) => {
        if (b.tipo !== 'base' || revogados.has(b.aparelho) || semCob.has(b.aparelho)) return false;
        const ap = this.#o.porteiro.aparelho(b.aparelho);
        if (!ap.ok || !this.#fazBaseInteira(ap.pessoa)) return false;
        if (b.apoios.some((id) => basesRevogadas.has(id))) return false;
        if (basesRevogadas.size > 0 && b.recebido < maxBaseRevogada) return false;
        return updatesRevogados.every((u) => b.cobre.some((c) => c.aparelho === u.aparelho && c.seq >= u.seq));
      });
      return !temBaseAtivaLimpa;
    });
  }

  /** Quantos envelopes deste documento nenhuma base que vale cobre (RA-5/B2; `refazerBaseSeLonga`). */
  async envelopesForaDaBase(): Promise<number> {
    if (this.#fechado) return 0;
    return this.#naVez(async () => {
      await this.#conferirRevogados();
      return contarForaDaBase(this.#o.armazem, this.#o.porteiro, this.id);
    });
  }

  /**
   * Os envelopes guardados depois da fronteira dada (o que o outro lado ainda não tem). Sem fronteira, todos. A
   * fronteira é a `fronteira()` do outro lado.
   */
  async envelopes(depoisDe: readonly Marco[] = []): Promise<Uint8Array[]> {
    const ate = new Map(depoisDe.map((m) => [m.aparelho, m.seq]));
    return (await this.#o.armazem.registros(this.id)).filter((r) => r.seq > (ate.get(r.aparelho) ?? 0)).map((r) => r.bytes);
  }

  /** Até onde este aparelho tem a cadeia de cada aparelho sem buraco (contando o que as bases cobrem). */
  async fronteira(): Promise<Marco[]> {
    await this.#naVez(() => this.#conferirRevogados());
    return (await this.#o.armazem.retrato(this.id)).fronteira;
  }

  /** Os buracos: envelopes que outro aparelho fez e que ainda não chegaram (e que nenhuma base que vale cobre). */
  async lacunas(): Promise<Lacuna[]> {
    await this.#naVez(() => this.#conferirRevogados());
    return this.#o.armazem.lacunas(this.id);
  }

  /**
   * Faz uma BASE (§6.5): o estado inteiro, cifrado, dizendo até onde cobre a cadeia de cada aparelho, em que bases se
   * apoia e de que aparelho e sessão é cada cliente. Quem chega novo baixa a base e o que veio depois; o servidor pode
   * apagar o que ela cobre. Só o dono e o editor fazem base (R2e A4). O que já foi apagado não vai nela (`estadoDeAgora`).
   */
  async fazerBase(): Promise<Envelope> {
    if (this.#fim) throw new ErroDeSincronia('fim');
    if (!this.podeFazerBase) throw new ErroDeSincronia('sem-permissao');
    await this.descarregar();
    return this.#naVez(() => this.#fazerBase());
  }

  /**
   * A base da própria cadeia (X13-7): o que faz a poda valer a pena. Só quando há pelo menos `minimo` mudanças deste aparelho
   * depois da última base dele, e elas já pesam tanto quanto ela: assim, o que sobe em bases nunca passa muito do que subiu em
   * mudanças. Quem faz base inteira faz a inteira; quem só escreve leva nela a própria parte. `null` = não precisa.
   */
  async basePropria(minimo: number): Promise<Envelope | null> {
    if (this.#fechado || !this.podeEscrever) return null;
    await this.descarregar();
    return this.#naVez(async () => {
      if (!this.podeEscrever || !(await precisaDeBasePropria(this.#o.armazem, this.id, this.#eu, minimo))) return null;
      return this.#fazerBase(!this.podeFazerBase);
    });
  }

  /**
   * O marco de quem saiu chegou (X13-6): o que passa dele e já está neste aparelho deixa de contar. Quem escreve no documento o
   * ADOTA antes (envelopes §2.2): o texto continua, em nome de quem adotou, e o que se escreveu em cima dele não se perde. Para quem
   * só lê, o texto sai do estado guardado (a tela aberta o mostra até abrir de novo). Devolve quantos envelopes saíram do registro.
   */
  conferirMarco(): Promise<number> {
    if (this.#fechado) return Promise.resolve(0);
    return this.#naVez(async () => {
      await this.#descarregar().catch(() => undefined);
      const fora = await alemDoMarco(this.#o.armazem, this.#o.porteiro, this.id, this.#eu);
      // com um fim valendo ninguém escreve: fica como está até o documento voltar
      if (fora.length === 0 || this.#fim) return 0;
      if (this.podeEscrever) await this.#adotar(fora);
      else if (!(await this.#refazerSem(new Set(fora.map((r) => r.id))))) return 0;
      const desde = new Map<string, number>();
      for (const r of fora) desde.set(r.aparelho, Math.min(desde.get(r.aparelho) ?? r.seq, r.seq));
      for (const [aparelho, seq] of desde) await this.#o.armazem.descartar(this.id, aparelho, seq - 1);
      // a base que sai podia ser a única cópia do que o autor escreveu antes do marco (a poda): o texto segue numa base daqui
      if (fora.some((r) => r.tipo === 'base') && this.podeFazerBase) await this.#fazerBase().catch(() => undefined);
      if (fora.some((r) => ehDoCiclo(r.tipo))) await this.#relerCiclo();
      return fora.length;
    });
  }

  /**
   * Encerra o documento (AP-1): apagado, ou trocado por um `sucessor` que o continua. O que estava para gravar entra antes,
   * e o fim leva o RETRATO do que este aparelho tem de cada um: é por ele que quem escreveu além disso descobre que
   * precisa perguntar. No documento do espaço, `documentos` traz o retrato de cada um.
   */
  async fazerFim(o: { readonly motivo: MotivoDoFim; readonly nome: string; readonly sucessor?: string; readonly documentos?: ReadonlyMap<string, RetratoComProva>; readonly quando?: number }): Promise<Envelope> {
    if (this.#fechado) throw new ErroDeSincronia('fechado');
    if (ehDocDoEspaco(this.id) !== (o.documentos !== undefined)) throw new RangeError('o retrato por documento é só do fim de um espaço');
    await this.descarregar();
    return this.#naVez(async () => {
      if (this.#fim) throw new ErroDeSincronia('fim');
      const conteudo = montarConteudoDoFim({ motivo: o.motivo, sucessor: o.sucessor ?? null, quando: o.quando ?? this.#agora(), nome: o.nome }, this.id);
      const retrato = o.documentos ? null : await retratoDe(this.#o.armazem, this.id, this.#o.porteiro);
      return this.#fazerDoCiclo('fim', retrato ? { tipo: 'fim', retrato, documentos: null } : { tipo: 'fim', retrato: null, documentos: o.documentos ?? new Map() }, conteudo);
    });
  }

  /** Desfaz um fim (restaurar, ou o "Manter" de um conflito). */
  fazerVolta(fim: string): Promise<Envelope> {
    if (this.#fechado) return Promise.reject(new ErroDeSincronia('fechado'));
    return this.#naVez(() => this.#fazerDoCiclo('volta', { tipo: 'volta', fim }, montarConteudoDaVolta(this.#agora())));
  }

  /** Diz que este aparelho já tratou um fim, e como. */
  fazerCiente(fim: string, resposta: RespostaDoCiente): Promise<Envelope> {
    if (this.#fechado) return Promise.reject(new ErroDeSincronia('fechado'));
    return this.#naVez(() => this.#fazerDoCiclo('ciente', { tipo: 'ciente', fim }, montarConteudoDoCiente(resposta)));
  }

  /** O que se sabe do ciclo mudou fora daqui (o fim do espaço, o que a nuvem disse): grava o que falta e olha de novo. */
  conferirFim(): Promise<void> {
    if (this.#fechado) return Promise.resolve();
    return this.#naVez(async () => {
      await this.#descarregar().catch(() => undefined);
      await this.#relerCiclo();
    });
  }

  /** Marca uma versão agora (ex.: o botão "Guardar uma versão"). */
  async marcarVersao(motivo: MotivoDaVersao = 'manual'): Promise<Versao> {
    await this.descarregar();
    return this.#naVez(() => this.#marcar(motivo));
  }

  /**
   * Guarda como versão um estado que NÃO é o de agora (X8): o histórico de antes do núcleo (`antiga`, com a data dele) ou
   * um texto que ficou de fora (o rascunho de uma aba fechada às pressas). O documento não muda; a versão fica só neste
   * aparelho, como as outras. A conta das versões por tempo não anda.
   */
  async guardarVersaoDe(estado: Uint8Array, o: { readonly motivo: MotivoDaVersao; readonly quando?: number }): Promise<Versao> {
    if (this.#fechado) throw new ErroDeSincronia('fechado');
    const v = { doc: this.id, id: paraBase64url(randomBytes(16)), quando: o.quando ?? this.#agora(), motivo: o.motivo, aparelho: this.#eu, tamanho: estado.length, estado };
    await this.#naVez(() => this.#o.armazem.guardarVersao(v, this.#o.maximoDeVersoes ?? 50));
    return semEstado(v);
  }

  /**
   * O que mudou até agora não precisa virar versão, nem por tempo nem ao fechar (X8: o texto que a migração ou o "por
   * cima" acabou de pôr, que já traz o histórico dele; senão a versão a mais empurraria a mais antiga para fora).
   */
  semVersaoDoQueMudou(): void {
    this.#editadoDesdeVersao = false;
  }

  versoes(): Promise<Versao[]> {
    return this.#o.armazem.versoes(this.id);
  }

  /** Uma versão aberta num Y.Doc à parte (para ver, comparar ou copiar de volta). `null` se não existe. */
  async abrirVersao(id: string): Promise<Y.Doc | null> {
    const v = await this.#o.armazem.versao(this.id, id);
    if (!v) return null;
    const d = new Y.Doc();
    Y.applyUpdate(d, v.estado);
    return d;
  }

  /** Grava o que falta, marca a versão de "ao fechar" (se mudou), avisa que saiu e solta o Y.Doc. */
  async fechar(): Promise<void> {
    if (this.#fechado) return;
    await this.descarregar();
    // a versão de um documento cujo conteúdo já saiu do aparelho seria o conteúdo de volta
    if (this.#editadoDesdeVersao && !this.#ciclo.ficha?.limpo) await this.#naVez(() => this.#marcar('fechar'));
    this.presenca.fechar();
    this.#fechado = true;
    this.#tirarDoCanal?.();
    this.#tirarDoCiclo?.();
    this.y.destroy();
  }

  // --- por dentro ----------------------------------------------------------------------------------------------------

  /** `soMinha`: só o que este aparelho escreveu, e só o marco dele (a base de quem não faz a inteira). */
  async #fazerBase(soMinha = false): Promise<Envelope> {
    await this.#conferirRevogados();
    for (let tentativa = 0; tentativa < 50; tentativa++) {
      const { pedacos, ...retrato } = await this.#o.armazem.retrato(this.id);
      const fronteira = soMinha ? retrato.fronteira.filter((m) => m.aparelho === this.#eu) : retrato.fronteira;
      const apoios = soMinha ? [] : retrato.apoios;
      const inteiro = estadoDeAgora(pedacos.map((p) => p.bytes));
      if (!temTudo(inteiro, pedacos.map((p) => p.bytes))) throw new ErroDeSincronia('incompleta');
      const meus = new Set((await this.#o.armazem.clientes(this.id)).filter((v) => v.aparelho === this.#eu).map((v) => v.cliente));
      const estado = soMinha ? soDosClientes(inteiro, meus) : inteiro;
      const deQuem = new Map((await this.#o.armazem.clientes(this.id)).map((v) => [v.cliente, v] as const));
      const vinculos: Vinculo[] = [];
      for (const c of clientesDaMudanca(estado) ?? []) {
        const v = deQuem.get(c);
        if (!v || !v.sessao) throw new ErroDeSincronia('sem-sessao');
        vinculos.push(v);
      }
      const meu = await this.#o.armazem.ultimo(this.id, this.#eu);
      const env = this.#montar('base', montarConteudoDeBase({ cobre: fronteira, apoios, vinculos, estado }), meu);
      const g = await this.#o.armazem.gravar(this.#registro(env, vinculos, fronteira, apoios), null, 'anexar');
      if (g.r === 'novo') return this.#saiu(env);
      if (g.r !== 'fora-de-ordem') throw new ErroDeSincronia('cliente-alheio');
    }
    throw new ErroDeSincronia('ocupado');
  }

  /** Põe em nome deste aparelho as mudanças de quem saiu (as bases e o ciclo dele não: não são texto). */
  async #adotar(fora: readonly Registro[]): Promise<void> {
    const dentro: Uint8Array[] = [];
    for (const r of fora) {
      const e = r.tipo === 'atualizacao' && this.#o.porteiro.aparelho(r.aparelho).ok ? lerEnvelope(r.bytes) : null;
      const chave = e && this.#o.chaveiro.daEpoca(e.epoca);
      const conteudo = e && chave ? abrirConteudo(e, chave) : null;
      // o que quem saiu já tinha adotado de outro vai direto, sem uma adoção dentro da outra
      if (conteudo) dentro.push(...(ehAdocao(conteudo) ? (lerConteudoDeAdocao(conteudo) ?? []) : [r.bytes]));
    }
    for (let i = 0; i < dentro.length; ) {
      const leva: Uint8Array[] = [];
      for (let bytes = 0; i < dentro.length && leva.length < 0xffff && (leva.length === 0 || bytes + (dentro[i] as Uint8Array).length <= BYTES_POR_ADOCAO); i++) {
        leva.push(dentro[i] as Uint8Array);
        bytes += (dentro[i] as Uint8Array).length;
      }
      const a = this.#abrirAdotados(this.#eu, leva);
      // um que os outros recusariam não segura os que vêm depois
      if (typeof a !== 'string') await this.#gravarMeu(montarConteudoDeAdocao(leva), a.vinculos, a.estado);
      else if (leva.length > 1) for (const e of leva) await this.#adotarUm(e);
    }
  }

  async #adotarUm(envelope: Uint8Array): Promise<void> {
    const a = this.#abrirAdotados(this.#eu, [envelope]);
    if (typeof a !== 'string') await this.#gravarMeu(montarConteudoDeAdocao([envelope]), a.vinculos, a.estado);
  }

  /**
   * Os envelopes dentro de uma adoção, conferidos um a um como se tivessem chegado sozinhos, menos o marco: a assinatura de quem os
   * fez, o papel na época deles, a chave e os clientes. O estado é a junção das mudanças.
   */
  #abrirAdotados(autor: string, envelopes: readonly Uint8Array[]): { readonly vinculos: Vinculo[]; readonly estado: Uint8Array } | MotivoDaRecusa {
    if (envelopes.length === 0) return 'conteudo';
    const vinculos = new Map<number, Vinculo>();
    const mudancas: Uint8Array[] = [];
    for (const bytes of envelopes) {
      const e = lerEnvelope(bytes);
      if (!e || e.doc !== this.id || e.tipo !== 'atualizacao' || e.aparelho === autor) return 'conteudo';
      const ap = this.#o.porteiro.aparelho(e.aparelho);
      if (!ap.ok) return ap.erro;
      if (!conferirEnvelope(e, ap.publicas.assinar)) return 'assinatura';
      const papel = this.#o.porteiro.papel(ap.pessoa, this.id, e.epoca);
      if (papel === null || !this.#papeisQueEscrevem.has(papel)) return 'sem-permissao';
      const chave = this.#o.chaveiro.daEpoca(e.epoca);
      if (!chave) return 'sem-chave';
      const conteudo = abrirConteudo(e, chave);
      if (!conteudo) return 'decifrar';
      const m = this.#abrirMudanca(e.aparelho, conteudo);
      if (typeof m === 'string') return m;
      for (const v of m.vinculos) vinculos.set(v.cliente, v);
      mudancas.push(m.estado);
    }
    try {
      return { vinculos: [...vinculos.values()], estado: mudancas.length === 1 ? (mudancas[0] as Uint8Array) : Y.mergeUpdates(mudancas) };
    } catch {
      return 'conteudo';
    }
  }

  /** Uma mudança comum: os clientes dela são exatamente os que as sessões do aparelho calculam (R2e M3). */
  #abrirMudanca(aparelho: string, conteudo: Uint8Array): { readonly vinculos: Vinculo[]; readonly estado: Uint8Array } | MotivoDaRecusa {
    const m = lerConteudoDeMudanca(conteudo);
    const cs = m ? clientesDaMudanca(m.mudanca) : null;
    if (!m || !cs) return 'conteudo';
    const vinculos = m.sessoes.map((s) => vinculoDe(aparelho, this.id, s));
    return mesmosClientes(cs, vinculos.map((v) => v.cliente)) ? { vinculos, estado: m.mudanca } : 'cliente-alheio';
  }

  /**
   * Refaz o estado guardado pelos envelopes, sem os que saem. Se algum não abre mais neste aparelho, não mexe em nada (`false`): o
   * texto de mais é melhor do que o texto perdido.
   */
  async #refazerSem(saem: ReadonlySet<string>): Promise<boolean> {
    const { pedacos } = await this.#o.armazem.retrato(this.id);
    const estados: Uint8Array[] = [];
    for (const r of await this.#o.armazem.registros(this.id)) {
      if (saem.has(r.id) || ehDoCiclo(r.tipo)) continue;
      const e = lerEnvelope(r.bytes);
      const chave = e && this.#o.chaveiro.daEpoca(e.epoca);
      const conteudo = e && chave ? abrirConteudo(e, chave) : null;
      if (!conteudo) return false;
      const dentro = ehAdocao(conteudo) ? this.#abrirAdotados(r.aparelho, lerConteudoDeAdocao(conteudo) ?? []) : null;
      const estado = r.tipo === 'base' ? lerConteudoDeBase(conteudo, this.id)?.estado : dentro ? (typeof dentro === 'string' ? null : dentro.estado) : lerConteudoDeMudanca(conteudo)?.mudanca;
      if (!estado) return false;
      estados.push(estado);
    }
    const junto = estados.length > 0 ? Y.mergeUpdates(estados) : Y.encodeStateAsUpdate(new Y.Doc());
    await this.#o.armazem.trocarPedacos(this.id, pedacos.map((p) => p.n), junto);
    return true;
  }

  #naVez<T>(f: () => Promise<T>): Promise<T> {
    const vez = this.#vez.then(f, f);
    this.#vez = vez.catch(() => undefined);
    return vez;
  }

  #agendar(): void {
    if (this.#relogio !== null) return;
    this.#relogio = setTimeout(() => {
      this.#relogio = null;
      void this.#naVez(() => this.#descarregar()).catch(() => undefined);
    }, this.#o.agrupar ?? 300);
  }

  async #descarregar(): Promise<void> {
    if (this.#fila.length === 0) return;
    const fila = this.#fila;
    this.#fila = [];
    const u = fila.length === 1 ? (fila[0] as Uint8Array) : Y.mergeUpdates(fila);
    try {
      await this.#anexar(u);
    } catch (e) {
      this.#fila = [...fila, ...this.#fila];
      throw e;
    }
    if (this.#editadoDesdeVersao && this.#agora() - this.#ultimaVersao >= (this.#o.versaoACada ?? 10 * 60_000)) await this.#marcar('tempo');
  }

  async #anexar(u: Uint8Array): Promise<Envelope> {
    const clientes = clientesDaMudanca(u) ?? [this.y.clientID];
    // a mudança local só traz o cliente desta sessão (ou nenhum, quando só apaga)
    if (clientes.some((c) => c !== this.y.clientID)) throw new ErroDeSincronia('cliente-alheio');
    const vinculos = clientes.map((): Vinculo => ({ cliente: this.y.clientID, aparelho: this.#eu, sessao: this.#sessao }));
    return this.#gravarMeu(montarConteudoDeMudanca(vinculos.length > 0 ? [this.#sessao] : [], u), vinculos, u);
  }

  /** Uma atualização deste aparelho, no fim da cadeia dele (outra aba pode passar na frente: monta de novo depois dela). */
  async #gravarMeu(conteudo: Uint8Array, vinculos: readonly Vinculo[], u: Uint8Array): Promise<Envelope> {
    for (let tentativa = 0; tentativa < 50; tentativa++) {
      const ultimo = await this.#o.armazem.ultimo(this.id, this.#eu);
      const env = this.#montar('atualizacao', conteudo, ultimo);
      const g = await this.#o.armazem.gravar(this.#registro(env, vinculos, [], []), u, 'anexar');
      if (g.r === 'novo') {
        for (const v of vinculos) this.#vinculos.set(v.cliente, v.aparelho);
        return this.#saiu(env);
      }
      if (g.r === 'fora-de-ordem') continue;
      throw new ErroDeSincronia('cliente-alheio');
    }
    throw new ErroDeSincronia('ocupado');
  }

  /** Um envelope do ciclo na cadeia deste aparelho, como qualquer outro. */
  async #fazerDoCiclo(tipo: TipoDoCiclo, claro: ClaroDoCiclo, conteudo: Uint8Array): Promise<Envelope> {
    const ap = this.#o.porteiro.aparelho(this.#eu);
    for (let tentativa = 0; tentativa < 50; tentativa++) {
      const ultimo = await this.#o.armazem.ultimo(this.id, this.#eu);
      if (!ap.ok || !podeNoCiclo(this.#o.porteiro, ap.pessoa, { tipo, doc: this.id, temEnvelope: ultimo !== null }, this.#papeisQueEscrevem)) throw new ErroDeSincronia('sem-permissao');
      const env = this.#montar(tipo, conteudo, ultimo, claro);
      const g = await this.#o.armazem.gravar(this.#registro(env, [], marcosDoFim(claro), []), null, 'anexar');
      if (g.r === 'novo') {
        await this.#relerCiclo();
        return this.#saiu(env);
      }
      if (g.r !== 'fora-de-ordem') throw new ErroDeSincronia('cliente-alheio');
    }
    throw new ErroDeSincronia('ocupado');
  }

  /** Lê de novo o ciclo do armazém e avisa se o documento acabou, voltou ou acabou por outro fim. */
  async #relerCiclo(): Promise<void> {
    this.#ciclo = await lerCiclo(this.#o.armazem, this.id, this.#o.chaveiro);
    const antes = this.#fim;
    this.#fim = this.#o.ciclo?.fimDoEspaco(this.id) ?? fimValendo(this.#ciclo);
    if ((antes === null) === (this.#fim === null) && antes?.ids.join() === this.#fim?.ids.join()) return;
    for (const f of this.#aoFim) f(this.#fim);
  }

  #montar(tipo: Exclude<TipoDeEnvelope, 'membros' | 'presenca'>, conteudo: Uint8Array, ultimo: Marco | null, claro?: ClaroDoCiclo): Envelope {
    const chave = this.#o.chaveiro.atual();
    if (!chave) throw new ErroDeSincronia('sem-chave');
    return montarEnvelope({
      tipo,
      doc: this.id,
      epoca: chave.epoca,
      aparelho: this.#eu,
      seq: (ultimo?.seq ?? 0) + 1,
      anterior: ultimo?.id ?? '',
      chave,
      identidade: this.#o.identidade,
      conteudo,
      ...(claro ? { claro } : {}),
    });
  }

  #registro(e: Envelope, vinculos: readonly Vinculo[], cobre: readonly Marco[], apoios: readonly string[]): Registro {
    return {
      doc: e.doc,
      aparelho: e.aparelho,
      seq: e.seq,
      id: e.id,
      anterior: e.anterior,
      tipo: e.tipo as Registro['tipo'],
      epoca: e.epoca,
      bytes: e.bytes,
      vinculos,
      cobre,
      apoios,
      recebido: this.#agora(),
    };
  }

  /** Um envelope deste aparelho acabou de ser gravado: vai às outras abas e a quem leva. */
  #saiu(e: Envelope): Envelope {
    this.#o.canal?.postar({ doc: this.id, envelope: e.bytes });
    for (const f of this.#aoSair) f(e);
    return e;
  }

  #enviarPresenca(conteudo: Uint8Array): void {
    const chave = this.#o.chaveiro.atual();
    if (!chave || this.papel === null || this.#fim || ehDocDoEspaco(this.id)) return;
    const e = montarEnvelope({
      tipo: 'presenca',
      doc: this.id,
      epoca: chave.epoca,
      aparelho: this.#eu,
      seq: 0,
      anterior: '',
      chave,
      identidade: this.#o.identidade,
      conteudo: montarConteudoDePresenca(this.#sessao, conteudo),
    });
    this.#saiu(e);
  }

  async #marcar(motivo: MotivoDaVersao): Promise<Versao> {
    const estado = Y.encodeStateAsUpdate(this.y);
    const v = { doc: this.id, id: paraBase64url(randomBytes(16)), quando: this.#agora(), motivo, aparelho: this.#eu, tamanho: estado.length, estado };
    await this.#o.armazem.guardarVersao(v, this.#o.maximoDeVersoes ?? 50);
    this.#ultimaVersao = v.quando;
    this.#editadoDesdeVersao = false;
    return semEstado(v);
  }

  /**
   * As assinaturas de uma leva, pelo WebCrypto: só as que valem com certeza entram na resposta, cada uma com a pública que a conferiu.
   * Uma mudança sozinha (o ao vivo) não passa por aqui.
   */
  async #conferirLeva(leva: readonly Uint8Array[]): Promise<Map<number, Conferido>> {
    const certos = new Map<number, Conferido>();
    if (leva.length < LEVA_MINIMA) return certos;
    const lista: (Conferido & { readonly k: number })[] = [];
    const publicas = new Map<string, Uint8Array | null>();
    for (const [k, bytes] of leva.entries()) {
      const e = lerEnvelope(bytes);
      if (!e || e.doc !== this.id) continue;
      let publica = publicas.get(e.aparelho);
      if (publica === undefined) {
        const ap = this.#o.porteiro.aparelho(e.aparelho);
        publica = ap.ok ? ap.publicas.assinar : null;
        publicas.set(e.aparelho, publica);
      }
      if (publica) lista.push({ k, e, publica });
    }
    const valem = await envelopesQueValem(lista);
    for (const [i, { k, e, publica }] of lista.entries()) if (valem[i]) certos.set(k, { e, publica });
    return certos;
  }

  /** `conferido`: o envelope já lido destes mesmos bytes e a pública com que a assinatura dele valeu (`#conferirLeva`). */
  async #receberUm(bytes: Uint8Array, daAba: boolean, conferido?: Conferido): Promise<Recebido> {
    const recusa = (motivo: MotivoDaRecusa): Recebido => ({ r: 'recusado', motivo });
    const e = conferido?.e ?? lerEnvelope(bytes);
    if (!e) return recusa('formato');
    if (e.doc !== this.id) return recusa('outro-documento');
    if (e.tipo === 'membros') return recusa('tipo');
    const ap = this.#o.porteiro.aparelho(e.aparelho);
    if (!ap.ok) {
      if (ap.erro === 'revogado') await this.#marcarSemCobertura(e.aparelho);
      return recusa(ap.erro);
    }
    // o porteiro pode ter mudado desde a leva: a conferência de antes só serve para a mesma pública
    if (!(conferido && iguais(conferido.publica, ap.publicas.assinar)) && !conferirEnvelope(e, ap.publicas.assinar)) return recusa('assinatura');
    // o papel NA ÉPOCA do envelope (X6b): quem saiu continua valendo no que escreveu antes de sair
    const papel = this.#o.porteiro.papel(ap.pessoa, this.id, e.epoca);
    const papeis = e.tipo === 'base' || e.tipo === 'atualizacao' ? this.#papeisQueEscrevem : null;
    if (papel === null || (papeis && !papeis.has(papel))) return recusa('sem-permissao');
    // o marco da saída (X13-6): quem saiu ainda tem as chaves de antes, e o que passa do marco não entra em época nenhuma
    const limite = e.aparelho === this.#eu ? null : (this.#o.porteiro.limite?.(ap.pessoa, e.aparelho, this.id) ?? null);
    if (limite && passaDoLimite(limite, e)) return (await this.#jaTenho(e)) ? { r: 'repetido', id: e.id, tipo: e.tipo } : recusa('marco');
    const doCiclo = ehDoCiclo(e.tipo);
    if (doCiclo && !podeNoCiclo(this.#o.porteiro, ap.pessoa, { tipo: e.tipo as TipoDoCiclo, doc: this.id, epoca: e.epoca, temEnvelope: e.seq > 1 }, this.#papeisQueEscrevem)) return recusa('sem-permissao');
    if (!doCiclo && this.#fim && !(daAba && e.aparelho === this.#eu) && !this.#cabeNoRetrato(e, this.#fim)) {
      return (await this.#jaTenho(e)) ? { r: 'repetido', id: e.id, tipo: e.tipo } : recusa('fim');
    }
    const chave = this.#o.chaveiro.daEpoca(e.epoca);
    if (!chave) return recusa('sem-chave');
    const conteudo = abrirConteudo(e, chave);
    if (!conteudo) return recusa('decifrar');
    const meu = e.aparelho === this.#eu;

    if (e.tipo === 'presenca') {
      // o cliente do aviso é o que a sessão calcula, e fica guardado como deste aparelho (R2e M3)
      const p = lerConteudoDePresenca(conteudo);
      const cs = p ? clientesDoAviso(p.aviso) : null;
      if (!p || !cs) return recusa('conteudo');
      const v = vinculoDe(e.aparelho, this.id, p.sessao);
      if (cs.length !== 1 || cs[0] !== v.cliente || (!meu && v.cliente === this.y.clientID)) return recusa('cliente-alheio');
      const dono = this.#vinculos.get(v.cliente);
      if (dono !== undefined && dono !== e.aparelho) return recusa('cliente-alheio');
      if (dono === undefined) {
        if ((await this.#o.armazem.vincular(this.id, [v])).r === 'cliente-alheio') return recusa('cliente-alheio');
        this.#vinculos.set(v.cliente, e.aparelho);
      }
      const r = this.presenca.receber(p.aviso, e.aparelho);
      if (r !== 'aceito') return recusa(r);
      if (daAba && meu) for (const f of this.#aoSair) f(e);
      else if (!daAba) this.#o.canal?.postar({ doc: this.id, envelope: e.bytes });
      return { r: 'aceito', id: e.id, tipo: e.tipo };
    }

    if (e.claro) {
      const vale = e.tipo === 'fim' ? lerConteudoDoFim(conteudo, this.id) : e.tipo === 'volta' ? lerConteudoDaVolta(conteudo) : lerConteudoDoCiente(conteudo);
      if (!vale) return recusa('conteudo');
      // o que a pessoa ainda digitava entra ANTES do fim: é o que faz este aparelho perguntar em vez de esconder
      if (e.tipo === 'fim') await this.#descarregar().catch(() => undefined);
      const g = await this.#o.armazem.gravar(this.#registro(e, [], marcosDoFim(e.claro), []), null, 'receber');
      if (g.r === 'bifurcacao' || g.r === 'cliente-alheio') return recusa(g.r);
      await this.#relerCiclo();
      if (daAba && meu) for (const f of this.#aoSair) f(e);
      if (g.r === 'novo' && !daAba) this.#o.canal?.postar({ doc: this.id, envelope: e.bytes });
      return { r: g.r === 'novo' ? 'aceito' : 'repetido', id: e.id, tipo: e.tipo };
    }

    let estado: Uint8Array;
    let vinculos: readonly Vinculo[];
    let cobre: readonly Marco[] = [];
    let apoios: readonly string[] = [];
    if (e.tipo === 'atualizacao') {
      const m = ehAdocao(conteudo) ? this.#abrirAdotados(e.aparelho, lerConteudoDeAdocao(conteudo) ?? []) : this.#abrirMudanca(e.aparelho, conteudo);
      if (typeof m === 'string') return recusa(m);
      ({ vinculos, estado } = m);
    } else {
      const b = lerConteudoDeBase(conteudo, this.id);
      const cs = b ? clientesDaMudanca(b.estado) : null;
      if (!b || !cs) return recusa('conteudo');
      // a base não fala da cadeia do próprio autor além do envelope de antes dela, e o marco dele bate com o `anterior`
      if (b.cobre.some((c) => c.aparelho === e.aparelho && (c.seq >= e.seq || (c.seq === e.seq - 1 && c.id !== e.anterior)))) return recusa('conteudo');
      // cada cliente do estado tem o aparelho e a sessão que o calculam (R2e A4, item 1)
      if (!mesmosClientes(cs, b.vinculos.map((v) => v.cliente))) return recusa('cliente-alheio');
      const inteira = PAPEIS_QUE_FAZEM_BASE.has(papel as Papel);
      const alheios = meu ? [] : this.#alheiosDaBase(e.aparelho, b.vinculos, b.estado);
      if (!meu && (!inteira || (await this.#cedo(alheios)))) {
        // cada aparelho responde pela própria cadeia: a parte do autor entra já, e o resto quando der para conferir
        vinculos = b.vinculos.filter((v) => v.aparelho === e.aparelho);
        cobre = b.cobre.filter((c) => c.aparelho === e.aparelho);
        estado = alheios.length > 0 ? soDosClientes(b.estado, new Set(vinculos.map((v) => v.cliente))) : b.estado;
        if (inteira) (await this.#basesEmParte()).set(e.id, { aparelho: e.aparelho, seq: e.seq, alheios });
      } else ({ vinculos, cobre, apoios, estado } = b);
    }
    // o cliente deste Y.Doc é deste aparelho, mesmo antes de ele escrever (a base de outro pode trazê-lo como nosso)
    if (vinculos.some((v) => v.cliente === this.y.clientID && v.aparelho !== this.#eu)) return recusa('cliente-alheio');
    const g = await this.#o.armazem.gravar(this.#registro(e, vinculos, cobre, apoios), estado, 'receber');
    if (g.r === 'bifurcacao' || g.r === 'cliente-alheio') return recusa(g.r);
    for (const v of vinculos) this.#vinculos.set(v.cliente, v.aparelho);

    if (g.r === 'novo' && !meu && this.#editadoDesdeVersao && estado.length >= (this.#o.misturaGrande ?? 2048)) {
      const v = await this.#marcar('mistura');
      for (const f of this.#aoMisturar) f(v);
    }
    try {
      Y.applyUpdate(this.y, estado, ORIGEM_REMOTA);
    } catch {
      return recusa('conteudo');
    }
    if (daAba && meu) for (const f of this.#aoSair) f(e);
    if (g.r === 'novo' && !daAba) this.#o.canal?.postar({ doc: this.id, envelope: e.bytes });
    if (g.r === 'novo' && !daAba && !meu && e.tipo === 'atualizacao' && ehAdocao(conteudo)) this.#adotaram = true;
    return { r: g.r === 'novo' ? 'aceito' : 'repetido', id: e.id, tipo: e.tipo };
  }

  async #jaTenho(e: Envelope): Promise<boolean> {
    return e.tipo !== 'presenca' && (await this.#o.armazem.registros(this.id, { aparelho: e.aparelho, depoisDe: e.seq - 1 }))[0]?.id === e.id;
  }

  /**
   * Com um fim valendo, ainda entra o que o fim já conhecia (chega fora de ordem, e quem restaurar vai precisar), nunca
   * o que passa do retrato nem a presença. Depois que o conteúdo saiu daqui, mais nada.
   */
  #cabeNoRetrato(e: Envelope, fim: FimValendo): boolean {
    return e.tipo !== 'presenca' && !this.#ciclo.ficha?.limpo && e.seq <= (fim.retrato[e.aparelho] ?? 0);
  }

  /** Até onde a base vai em cada cliente que não é do autor dela. */
  #alheiosDaBase(autor: string, vinculos: readonly Vinculo[], estado: Uint8Array): BaseEmParte['alheios'] {
    const ate = Y.parseUpdateMeta(estado).to;
    return vinculos.filter((v) => v.aparelho !== autor).map((v) => ({ aparelho: v.aparelho, cliente: v.cliente, ate: ate.get(v.cliente) ?? 0 }));
  }

  /**
   * A regra da base para os clientes de OUTROS aparelhos (R2e A4, item 1): de um aparelho que este já conhece (tem
   * envelope dele aqui ou um cliente dele guardado), a base não pode trazer de um cliente mais do que este aparelho já tem
   * (o vetor de estado do Yjs); isso tem de chegar pelo que aquele aparelho assinou. Quem chega novo (nada daquele aparelho
   * aqui) aceita, e também o que é de um aparelho revogado ou de quem saiu: dele não chega mais nada, e só uma base pode
   * trazer o que falta. `true` = cedo demais (da base entra só a parte do autor).
   */
  async #cedo(alheios: BaseEmParte['alheios']): Promise<boolean> {
    if (alheios.length === 0) return false;
    const conhecidos = new Set([...(await this.#o.armazem.aparelhos(this.id)), ...(await this.#o.armazem.clientes(this.id)).map((v) => v.aparelho)]);
    const tenho = Y.decodeStateVector(Y.encodeStateVector(this.y));
    return alheios.some((v) => conhecidos.has(v.aparelho) && v.ate > (tenho.get(v.cliente) ?? 0) && !this.#jaNaoEscreve(v.aparelho));
  }

  /** O aparelho foi revogado, ou é de quem saiu ou perdeu o documento (há um marco dele)? */
  #jaNaoEscreve(aparelho: string): boolean {
    const { porteiro } = this.#o;
    const a = porteiro.aparelho(aparelho);
    if (!a.ok) return a.erro === 'revogado';
    return (porteiro.limite?.(a.pessoa, aparelho, this.id) ?? null) !== null;
  }

  #fazBaseInteira(pessoa: string): boolean {
    const papel = this.#o.porteiro.papel(pessoa, this.id);
    return papel !== null && PAPEIS_QUE_FAZEM_BASE.has(papel);
  }

  /** As bases guardadas de que só a parte do autor entrou, também as de antes de o documento abrir. */
  async #basesEmParte(): Promise<Map<string, BaseEmParte>> {
    if (this.#emParte) return this.#emParte;
    const achadas = new Map<string, BaseEmParte>();
    this.#emParte = achadas;
    for (const r of await this.#o.armazem.registros(this.id)) {
      if (r.tipo !== 'base' || r.aparelho === this.#eu || r.vinculos.some((v) => v.aparelho !== r.aparelho)) continue;
      const b = this.#abrirBase(r);
      const alheios = b ? this.#alheiosDaBase(r.aparelho, b.vinculos, b.estado) : [];
      if (alheios.length > 0) achadas.set(r.id, { aparelho: r.aparelho, seq: r.seq, alheios });
    }
    return achadas;
  }

  /** O conteúdo de uma base inteira já conferida e guardada; `null` se não abre aqui ou se quem a fez só responde pela sua parte. */
  #abrirBase(r: Registro): ReturnType<typeof lerConteudoDeBase> {
    const e = lerEnvelope(r.bytes);
    const a = this.#o.porteiro.aparelho(r.aparelho);
    const papel = e && a.ok ? this.#o.porteiro.papel(a.pessoa, this.id, e.epoca) : null;
    const chave = e && papel !== null && PAPEIS_QUE_FAZEM_BASE.has(papel) ? this.#o.chaveiro.daEpoca(e.epoca) : null;
    const conteudo = e && chave ? abrirConteudo(e, chave) : null;
    return conteudo ? lerConteudoDeBase(conteudo, this.id) : null;
  }

  /** O resto das bases que entraram em parte, quando já dá para conferir (até nenhuma andar). */
  async #completarBases(): Promise<void> {
    const emParte = await this.#basesEmParte();
    for (let andou = true; andou && emParte.size > 0; ) {
      andou = false;
      for (const [id, x] of [...emParte]) {
        if (await this.#cedo(x.alheios)) continue;
        emParte.delete(id);
        const r = (await this.#o.armazem.registros(this.id, { aparelho: x.aparelho, depoisDe: x.seq - 1 }))[0];
        const b = r?.id === id ? this.#abrirBase(r) : null;
        if (!r || !b || b.vinculos.some((v) => v.cliente === this.y.clientID && v.aparelho !== this.#eu)) continue;
        if ((await this.#o.armazem.gravar({ ...r, vinculos: b.vinculos, cobre: b.cobre, apoios: b.apoios }, b.estado, 'receber')).r !== 'novo') continue;
        for (const v of b.vinculos) this.#vinculos.set(v.cliente, v.aparelho);
        Y.applyUpdate(this.y, b.estado, ORIGEM_REMOTA);
        andou = true;
      }
    }
  }

  async #marcarSemCobertura(aparelho: string): Promise<void> {
    if (this.#semCobertura.has(aparelho)) return;
    await this.#o.armazem.tirarCobertura(aparelho, 'revogado');
    this.#semCobertura.add(aparelho);
  }

  /** As bases dos aparelhos que o porteiro diz revogados deixam de cobrir (R2e A4, item 3). */
  async #conferirRevogados(): Promise<void> {
    if (this.#semCobertura.size === 0) for (const x of await this.#o.armazem.semCobertura()) this.#semCobertura.add(x.aparelho);
    for (const a of await this.#o.armazem.aparelhos(this.id)) {
      const x = this.#o.porteiro.aparelho(a);
      if (!x.ok && x.erro === 'revogado') await this.#marcarSemCobertura(a);
    }
  }
}

export { Y };
