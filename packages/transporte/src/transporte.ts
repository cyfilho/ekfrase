// SPDX-License-Identifier: MPL-2.0

/**
 * A INTERFACE de todo caminho (ARQUITETURA §7.1): o mesmo envelope (`docs/protocolo/envelopes/`) anda pelo mesmo
 * aparelho, pela ponte, pelo pendrive e, depois, pelo servidor da rede, pelo WebRTC e pelo rádio. Cada adaptador diz se
 * existe naquela hora e o porquê (`capacidade()`): o que não existe não aparece nas telas dos apps.
 */
import type { ListaDoEspaco } from './lista.ts';
import type { Poda, RecusaDoCiclo } from '@ekfrase/sincronia';
import type { Resumo } from './troca.ts';

/** Por que um caminho está (ou não) ligado. Cada um tem texto na tela "Rede e aparelhos" (`conta.rede.porque.*`). */
export type PorqueDoTransporte =
  /** ligado e funcionando */
  | 'ligado'
  /** ligado, e o servidor avisa na hora (X13-5) */
  | 'ao-vivo'
  /** ligado, mas sem o ao vivo: a chave do servidor não é a que este aparelho guardou */
  | 'servidor-mudou'
  /** ligado, mas sem o ao vivo: o servidor não reconheceu este aparelho */
  | 'aparelho-recusado'
  /** este navegador não tem o canal entre as abas (cada aba vive sozinha) */
  | 'sem-canal'
  /** sem internet agora */
  | 'sem-internet'
  /** sem conta (ou a sessão acabou): a nuvem só com conta */
  | 'sem-conta'
  /** o servidor não conhece as rotas `docs/*` */
  | 'servidor-antigo'
  /** o servidor está sem o sodium (não confere assinatura) */
  | 'sem-sodium'
  /** outra aba deste aparelho cuida da rede por todas */
  | 'outra-aba'
  /** só quando a pessoa pede (o pendrive: "Levar" e "Trazer") */
  | 'pela-tela'
  /** a ligação com o outro aparelho caiu (ou ainda não abriu) */
  | 'sem-ligacao'
  /** o servidor da rede está ligado, mas não guarda este documento: quem o criou não está nele (X13-8) */
  | 'nao-e-dali'
  /** o servidor respondeu com erro; tenta de novo sozinho */
  | 'erro'
  | 'fechado';

export interface Capacidade {
  readonly disponivel: boolean;
  readonly porque: PorqueDoTransporte;
}

/**
 * O que um caminho aguenta (§7.7). Na banda estreita (rádio, LoRa): envelopes pequenos, sem presença e sem bases
 * (só as mudanças); o que passa do tamanho não vai por ali (vai por outro caminho, quando houver).
 */
export interface Limite {
  /** O maior envelope que vai por este caminho, em bytes. */
  readonly maxEnvelope: number;
  readonly presenca: boolean;
  readonly bases: boolean;
  /** A velocidade, quando se sabe (para a tela e para o par não encher a fila). */
  readonly bitsPorSegundo?: number;
}

/** O protocolo inteiro (o envelope chega a 32 MiB + 64 KiB). */
export const SEM_LIMITE: Limite = { maxEnvelope: 32 * 1024 * 1024 + 64 * 1024, presenca: true, bases: true };

/** O rádio (LoRa, 1,2 kbit/s): o padrão da banda estreita; cada adaptador pode mudar. */
export const BANDA_ESTREITA: Limite = { maxEnvelope: 2048, presenca: false, bases: false, bitsPorSegundo: 1200 };

/** O envelope passa por este caminho? (O tipo vem do segundo byte: 2 = base, 4 = presença; docs/protocolo/envelopes §1.) */
export function cabe(limite: Limite, envelope: Uint8Array): boolean {
  if (envelope.length > limite.maxEnvelope) return false;
  if (envelope[1] === 2 && !limite.bases) return false;
  if (envelope[1] === 4 && !limite.presenca) return false;
  return true;
}

/** O que chegou por um caminho. `espaco` = `null` quando o caminho não sabe (o canal entre as abas). */
export interface Chegada {
  readonly de: string;
  readonly espaco: string | null;
  readonly envelopes: readonly Uint8Array[];
}

/**
 * O outro lado não aceitou envelopes porque o documento acabou (AP-1; `docs/protocolo/ciclo/` §8). Não é um "enviado":
 * vai ao `CicloDoEspaco`, que decide o que fazer com o que ficou só neste aparelho.
 */
export interface Recusa extends RecusaDoCiclo {
  readonly de: string;
  readonly espaco: string;
}

/** A nuvem diz que as 48 h de um fim passaram (`docs/protocolo/ciclo/` §8). */
export interface Definitivo {
  readonly espaco: string;
  readonly doc: string;
  /** O id do envelope do fim. */
  readonly fim: string;
}

/**
 * O que este aparelho tem, para a troca "o que eu tenho" (§7.1): o caminho pergunta à fonte, compara com o que o outro
 * lado tem e manda só o que falta.
 */
export interface Fonte {
  /**
   * Os documentos deste espaço que este aparelho conhece, também os que ainda não têm nada aqui (o `resumo` os omite): o
   * que chegou cedo demais e foi recusado (a pessoa ainda fora da lista, o capítulo antes da história) é pedido de novo.
   */
  documentos(espaco: string): Promise<readonly string[]>;
  /** O resumo dos documentos deste espaço aqui (a fronteira, as lacunas e o último de cada aparelho). Um documento pertence a um espaço só. */
  resumo(espaco: string): Promise<Resumo>;
  /** Os envelopes deste espaço que o outro lado (pelo resumo dele) ainda não tem e que cabem no limite. */
  faltaNoOutro(espaco: string, doOutro: Resumo, limite: Limite): Promise<Uint8Array[]>;
  /**
   * Uma base nova do documento (o estado inteiro), para o caminho que não leva uma mudança grande demais: a base
   * cobre a mudança. `null` = este aparelho não escreve, não tem o documento ou o documento não é deste espaço.
   */
  fazerBase(espaco: string, doc: string): Promise<Uint8Array | null>;
  /** O que o aparelho `eu` pode pedir para podar da cadeia dele no documento (X13-7); `null` = nada. */
  poda?(espaco: string, doc: string, eu: string): Promise<Poda | null>;
  /** O fim `fim`, que barrou um envelope do documento, está guardado aqui (no próprio documento ou no reservado do espaço)? */
  temFim?(espaco: string, doc: string, fim: string): Promise<boolean>;
  /** A lista de membros que vale aqui (X13-6), para o caminho que não passa por um servidor; `null` = o espaço não tem uma. */
  lista?(espaco: string): Promise<ListaDoEspaco | null>;
  /** Chegou uma lista por este caminho: o app a confere e fica com a que vale. Vem antes dos envelopes. */
  chegouLista?(espaco: string, lista: ListaDoEspaco): Promise<void>;
  /** A nuvem avisou que a lista de membros deste espaço mudou lá: o app a lê de novo (os nomes só ela diz). */
  nuvemMudouALista?(espaco: string): void;
}

export interface Transporte {
  /** `aparelho`, `ponte`, `servidor`, `rede`, `pacote`, `par:<nome>`… */
  readonly id: string;
  readonly limite: Limite;
  capacidade(): Capacidade;
  /** Chamado quando a capacidade muda (ligou, caiu, a conta saiu). */
  aoMudar(f: (c: Capacidade) => void): () => void;
  /**
   * Começa a cuidar de um espaço: troca "o que eu tenho" com o outro lado e passa a receber. O `sal` (de `novoEspaco`)
   * vai à ponte, que o confere no primeiro envio (§5.1); os outros caminhos não precisam dele.
   */
  abrir(espaco: string, fonte: Fonte, sal?: string): Promise<void>;
  /** Manda envelopes (atualizações e bases) deste espaço. */
  enviar(espaco: string, envelopes: readonly Uint8Array[]): Promise<void>;
  /** Uma mudança deste espaço não foi por este caminho, porque ele estava fora: quando voltar, ele faz a troca de novo. */
  ficouParaTras?(espaco: string): void;
  /** Manda um aviso de presença (vale 30 s; pode ser descartado). */
  presenca(espaco: string, envelope: Uint8Array): void;
  aoReceber(f: (c: Chegada) => void): () => void;
  /** O outro lado recusou envelopes por causa do ciclo de vida (só o caminho que recebe uma resposta). */
  aoRecusar?(f: (r: Recusa) => void): () => void;
  /** O outro lado conta as 48 h da lixeira e diz quando um fim ficou definitivo (AP-2; só a nuvem). */
  aoDefinitivo?(f: (d: Definitivo) => void): () => void;
  /** As 48 h são contadas do outro lado (a ponte nova), e não pelo relógio deste aparelho? Vale também sem internet. */
  contaAsHoras?(): boolean;
  /** O outro lado aceita a base de quem só escreve e apaga o que ela cobre (X13-7)? Vale também sem internet. */
  sabePodar?(): boolean;
  /** Outro aparelho da pessoa disse, por uma mídia, que há uma nuvem que conta as 48 h: vale como se ela mesma tivesse dito (M1). */
  soubeDaNuvem?(): void;
  /**
   * Faz de novo a troca "o que eu tenho" deste espaço, esquecendo o que foi recusado: um documento voltou, e o que o fim
   * barrou (daqui para lá e de lá para cá) vale outra vez.
   */
  trocarDeNovo?(espaco: string): void;
  /** A lista de membros do espaço mudou aqui: o caminho entre aparelhos conta ao outro lado. */
  listaMudou?(espaco: string): void;
  fechar(): Promise<void>;
}

/** Um pedacinho que todo adaptador usa: os ouvintes e a capacidade de agora. */
export class Avisos {
  #capacidade: Capacidade;
  readonly #aoMudar = new Set<(c: Capacidade) => void>();
  readonly #aoReceber = new Set<(c: Chegada) => void>();
  readonly #aoRecusar = new Set<(r: Recusa) => void>();
  readonly #aoDefinitivo = new Set<(d: Definitivo) => void>();

  constructor(inicial: Capacidade) {
    this.#capacidade = inicial;
  }

  get capacidade(): Capacidade {
    return this.#capacidade;
  }

  mudar(c: Capacidade): void {
    if (c.disponivel === this.#capacidade.disponivel && c.porque === this.#capacidade.porque) return;
    this.#capacidade = c;
    for (const f of this.#aoMudar) f(c);
  }

  aoMudar(f: (c: Capacidade) => void): () => void {
    this.#aoMudar.add(f);
    return () => void this.#aoMudar.delete(f);
  }

  aoReceber(f: (c: Chegada) => void): () => void {
    this.#aoReceber.add(f);
    return () => void this.#aoReceber.delete(f);
  }

  aoRecusar(f: (r: Recusa) => void): () => void {
    this.#aoRecusar.add(f);
    return () => void this.#aoRecusar.delete(f);
  }

  recusou(r: Recusa): void {
    for (const f of this.#aoRecusar) f(r);
  }

  aoDefinitivo(f: (d: Definitivo) => void): () => void {
    this.#aoDefinitivo.add(f);
    return () => void this.#aoDefinitivo.delete(f);
  }

  definitivo(d: Definitivo): void {
    for (const f of this.#aoDefinitivo) f(d);
  }

  chegou(c: Chegada): void {
    if (c.envelopes.length === 0) return;
    for (const f of this.#aoReceber) f(c);
  }

  limpar(): void {
    this.#aoMudar.clear();
    this.#aoReceber.clear();
    this.#aoRecusar.clear();
    this.#aoDefinitivo.clear();
  }
}

export const ligado: Capacidade = { disponivel: true, porque: 'ligado' };
export const desligado = (porque: Exclude<PorqueDoTransporte, 'ligado'>): Capacidade => ({ disponivel: false, porque });
