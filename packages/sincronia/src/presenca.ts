// SPDX-License-Identifier: MPL-2.0

/**
 * A PRESENÇA (ARQUITETURA §6.6): quem está no documento e onde (o cursor, a cena aberta). É o `y-protocols/awareness`
 * (MIT), o mesmo que o `y-codemirror.next` usa para os cursores dos outros, mas o que viaja vai num envelope do tipo
 * `presenca`: cifrado como o resto e assinado pelo aparelho. NUNCA é guardada; cada estado vale 30 s e se renova
 * sozinho enquanto o documento está aberto. Ao fechar, sai um "fui embora".
 *
 * Cada aparelho só fala por si: um aviso que traga o `clientID` de outro aparelho é recusado (o `Documento` diz de
 * quem é cada cliente).
 */
import * as decoding from 'lib0/decoding';
import { applyAwarenessUpdate, Awareness, encodeAwarenessUpdate } from 'y-protocols/awareness';
import type * as Y from 'yjs';

/** O maior aviso de presença aceito. */
export const PRESENCA_MAXIMA = 64 * 1024;

export interface Presente {
  readonly cliente: number;
  readonly aparelho: string;
  readonly estado: Readonly<Record<string, unknown>>;
  /** O que pode ir à tela (R2e B4): só o nome e a cor que passam pela regra. */
  readonly tela: ParaATela;
}

/** O nome e a cor de quem está aqui, conferidos: o que o editor (o `y-codemirror.next`, na X9) pode desenhar. */
export interface ParaATela {
  readonly nome: string | null;
  readonly cor: string | null;
}

export const NOME_NA_PRESENCA = 60;
const COR = /^#[0-9a-fA-F]{6}$/;
/** Caractere de controle, ou separador de linha e de parágrafo (U+2028 e U+2029). */
const controle = (c: string): boolean => {
  const x = c.codePointAt(0) ?? 0;
  return x <= 0x1f || (x >= 0x7f && x <= 0x9f) || x === 0x2028 || x === 0x2029;
};

/**
 * A regra da presença para a tela (R2e B4, para a X9): o `nome` só se for texto de 1 a 60 caracteres sem caractere de
 * controle (em NFC, sem espaço nas pontas); a `cor` só se for `#rrggbb`. O resto do estado nunca vai a um estilo nem ao
 * HTML. Vale para o `user` do `y-codemirror.next` (`{ user: { name, color } }`) e para `nome`/`cor` diretos.
 */
export function paraATela(estado: unknown): ParaATela {
  const o = typeof estado === 'object' && estado !== null && !Array.isArray(estado) ? (estado as Record<string, unknown>) : {};
  const user = typeof o['user'] === 'object' && o['user'] !== null ? (o['user'] as Record<string, unknown>) : {};
  const nome0 = o['nome'] ?? user['name'];
  const cor0 = o['cor'] ?? user['color'];
  let nome: string | null = null;
  if (typeof nome0 === 'string') {
    const n = nome0.normalize('NFC').trim();
    if (n.length > 0 && [...n].length <= NOME_NA_PRESENCA && ![...n].some(controle)) nome = n;
  }
  return { nome, cor: typeof cor0 === 'string' && COR.test(cor0) ? cor0.toLowerCase() : null };
}

export interface OpcoesDaPresenca {
  /** Manda o aviso deste aparelho (o `Documento` põe no envelope). */
  enviar(conteudo: Uint8Array): void;
  /** De que aparelho é o cliente (`undefined` = ainda de ninguém). */
  donoDoCliente(cliente: number): string | undefined;
  /** Este cliente passa a ser deste aparelho (na sessão). */
  vincular(cliente: number, aparelho: string): void;
}

/** Os `clientID` de um aviso, ou `null` se o formato não fecha. */
export function clientesDoAviso(conteudo: Uint8Array): number[] | null {
  try {
    const d = decoding.createDecoder(conteudo);
    const n = decoding.readVarUint(d);
    if (n > 64) return null;
    const clientes: number[] = [];
    for (let i = 0; i < n; i++) {
      clientes.push(decoding.readVarUint(d));
      decoding.readVarUint(d); // o relógio
      const estado = JSON.parse(decoding.readVarString(d)) as unknown;
      if (estado !== null && (typeof estado !== 'object' || Array.isArray(estado))) return null;
    }
    return decoding.hasContent(d) ? null : clientes;
  } catch {
    return null;
  }
}

export class Presenca {
  /** Para o `y-codemirror.next` e afins. */
  readonly awareness: Awareness;
  readonly #o: OpcoesDaPresenca;
  readonly #ouvintes = new Set<() => void>();

  constructor(ydoc: Y.Doc, opcoes: OpcoesDaPresenca) {
    this.#o = opcoes;
    this.awareness = new Awareness(ydoc);
    // começa "não estou" ANTES de ouvir: abrir não manda aviso nenhum
    this.awareness.setLocalState(null);
    this.awareness.on('update', ({ added, updated, removed }: { added: number[]; updated: number[]; removed: number[] }, origem: unknown) => {
      const eu = this.awareness.clientID;
      if (origem === 'local' && [...added, ...updated, ...removed].includes(eu)) this.#o.enviar(encodeAwarenessUpdate(this.awareness, [eu]));
    });
    this.awareness.on('change', () => {
      for (const f of this.#ouvintes) f();
    });
  }

  /** O estado deste aparelho (`null` = não estou). */
  definir(estado: Record<string, unknown> | null): void {
    this.awareness.setLocalState(estado);
  }

  definirCampo(campo: string, valor: unknown): void {
    this.awareness.setLocalStateField(campo, valor);
  }

  /** Os outros que estão aqui agora. */
  outros(): Presente[] {
    const saida: Presente[] = [];
    for (const [cliente, estado] of this.awareness.getStates()) {
      const aparelho = this.#o.donoDoCliente(cliente);
      if (cliente !== this.awareness.clientID && aparelho) saida.push({ cliente, aparelho, estado, tela: paraATela(estado) });
    }
    return saida.sort((a, b) => a.cliente - b.cliente);
  }

  aoMudar(f: () => void): () => void {
    this.#ouvintes.add(f);
    return () => void this.#ouvintes.delete(f);
  }

  /** Um aviso que chegou (já conferido e aberto pelo `Documento`). */
  receber(conteudo: Uint8Array, aparelho: string): 'aceito' | 'conteudo' | 'cliente-alheio' {
    if (conteudo.length > PRESENCA_MAXIMA) return 'conteudo';
    const clientes = clientesDoAviso(conteudo);
    if (!clientes) return 'conteudo';
    for (const c of clientes) {
      const dono = c === this.awareness.clientID ? '\u0000eu' : this.#o.donoDoCliente(c);
      if (dono !== undefined && dono !== aparelho) return 'cliente-alheio';
    }
    for (const c of clientes) if (this.#o.donoDoCliente(c) === undefined) this.#o.vincular(c, aparelho);
    applyAwarenessUpdate(this.awareness, conteudo, 'remoto');
    return 'aceito';
  }

  /** Avisa que saiu e para de renovar. */
  fechar(): void {
    this.awareness.destroy();
    this.#ouvintes.clear();
  }
}
