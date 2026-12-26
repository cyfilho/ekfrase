// SPDX-License-Identifier: MPL-2.0

/**
 * A CONVERSA ENTRE DOIS APARELHOS (`docs/protocolo/transporte/README.md` §4): o que andam por qualquer fio que leve
 * bytes de um lado ao outro (o canal de dados do WebRTC na X15, o WebSocket do Servidor Ekfrase na X13, o LXMF do
 * Reticulum na X18; aqui, a ligação na memória dos testes). Ao abrir um espaço, cada lado diz "o que eu tenho" e o
 * outro manda só o que falta; depois, cada envelope novo vai na hora. Na banda estreita, um envelope por mensagem.
 *
 * As mensagens (binárias): `v (1) = 1 ‖ tipo (1) ‖ n (1) ‖ espaço (n) ‖ corpo`, com o tipo
 *   1 "tenho": o resumo (§2) em JSON canônico, comprimido (DEFLATE cru);
 *   2 "envelopes": `k (2) ‖ k × (tamanho (4) ‖ envelope)`;
 *   3 "presença": um envelope de presença;
 *   4 "tenho em pedaços": `i (1) ‖ total (1) ‖ parte do resumo comprimida` (o "tenho" que não cabe no limite do fio);
 *   5 "minha lista" (X13-6): `n (4) ‖ id (32)`, onde está a lista de membros deste lado (zeros = não tem);
 *   6 "lista": `i (2) ‖ total (2) ‖ pedaço dos bytes comprimidos` da lista de membros (`lista.ts`).
 *
 * QUEM ESTÁ DO OUTRO LADO (R2e M5): o fio diz quem é (`outro()`, já autenticado por ele: o Noise, §13.3 da arquitetura)
 * e o par só fala de um espaço com quem é membro dele, depois de saber quem é. Um "tenho" do outro lado é atendido no
 * máximo a cada 30 s por espaço (o que chega antes espera; fica só o último).
 */
import { bytesCanonicos } from '@ekfrase/identidade';
import { doBase64url, paraBase64url } from '@ekfrase/identidade';
import { idDaEntrada } from '@ekfrase/sincronia';
import { concatBytes } from '@noble/hashes/utils.js';
import { deflateSync, inflateSync } from 'fflate';
import { comprimirLista, descomprimirLista, juntarParte, LISTA_MAXIMA, pontaDaLista, type ListaDoEspaco, type PontaDaLista } from './lista.ts';
import { lerResumo, type Resumo, type ResumoDoDoc } from './troca.ts';
import { Avisos, cabe, desligado, ligado, SEM_LIMITE, type Capacidade, type Chegada, type Fonte, type Limite, type Transporte } from './transporte.ts';
import type { ValorCanonico } from '@ekfrase/identidade';

/** Quem está do outro lado do fio: o aparelho (endereço) e a pessoa dele, já conferidos pelo fio. */
export interface OutroLado {
  readonly aparelho: string;
  readonly pessoa: string;
}

/** Um fio que leva bytes de um lado ao outro, inteiros e na ordem (cada `mandar` chega como um `aoChegar`). */
export interface CanalBruto {
  mandar(bytes: Uint8Array): void;
  aoChegar(f: (bytes: Uint8Array) => void): () => void;
  aberto(): boolean;
  aoMudar(f: (aberto: boolean) => void): () => void;
  fechar(): void;
  /**
   * Quem está do outro lado, AUTENTICADO pelo próprio fio (o aparelho provou ter a chave; o certificado diz a pessoa).
   * `null` enquanto não se sabe: o par fica calado e não ouve. Não muda enquanto o fio está aberto.
   */
  outro(): OutroLado | null;
}

const VERSAO = 1;
const TENHO = 1;
const ENVELOPES = 2;
const PRESENCA = 3;
const TENHO_PEDACO = 4;
const MINHA_LISTA = 5;
const LISTA = 6;
/** O resumo descomprimido não passa disto. */
const RESUMO_MAXIMO = 8 * 1024 * 1024;
/** Em quantos pedaços, no máximo, vai um "tenho" (e cada pedaço, descomprimido, até 128 KiB). */
export const PEDACOS_DO_TENHO = 64;
const PEDACO_MAXIMO = RESUMO_MAXIMO / PEDACOS_DO_TENHO;
/** O DEFLATE não passa de ~1032 vezes: o tamanho que vale reservar para descomprimir. */
const RAZAO_DO_DEFLATE = 1040;
/** Quanto uma mensagem de envelopes junta (fora da banda estreita). */
const MENSAGEM_ALVO = 256 * 1024;
/** O menor tempo entre dois "tenho" do outro lado atendidos no mesmo espaço. */
const INTERVALO_DO_TENHO = 30_000;
/** Os "tenho" que esperam o espaço abrir (de espaços diferentes). */
const PENDENTES_MAXIMOS = 16;
const ESPACO = /^[A-Za-z0-9_-]{1,64}$/;

const u32 = (n: number): Uint8Array => {
  const b = new Uint8Array(4);
  new DataView(b.buffer).setUint32(0, n);
  return b;
};

function mensagem(tipo: number, espaco: string, corpo: Uint8Array): Uint8Array {
  const e = new TextEncoder().encode(espaco);
  return concatBytes(new Uint8Array([VERSAO, tipo, e.length]), e, corpo);
}

const comprimir = (resumo: Resumo): Uint8Array => deflateSync(bytesCanonicos(resumo as unknown as ValorCanonico), { level: 9 });

/** A mensagem "tenho" de um espaço. */
export function mensagemTenho(espaco: string, resumo: Resumo): Uint8Array {
  return mensagem(TENHO, espaco, comprimir(resumo));
}

/** Um pedaço do "tenho" (`i` de 0 a `total` − 1): o resumo de uma parte dos documentos. */
export function mensagemTenhoPedaco(espaco: string, i: number, total: number, resumo: Resumo): Uint8Array {
  if (!Number.isInteger(total) || total < 1 || total > PEDACOS_DO_TENHO || !Number.isInteger(i) || i < 0 || i >= total) throw new RangeError('pedaço inválido');
  return mensagem(TENHO_PEDACO, espaco, concatBytes(new Uint8Array([i, total]), comprimir(resumo)));
}

/** Só a fronteira de um documento: diz ter menos do que tem (o outro manda um pouco a mais), e é bem menor. */
const soAFronteira = (d: ResumoDoDoc): ResumoDoDoc => ({ fronteira: d.fronteira, lacunas: [], ultimos: d.fronteira.map((m) => ({ aparelho: m.aparelho, seq: m.seq })) });

/**
 * O "tenho" de um espaço em mensagens de até `teto` bytes: uma só, se couber; senão, em pedaços por documento (tipo 4).
 * O documento que não cabe sozinho vai só com a fronteira; o que nem assim cabe, e o que passa de 64 pedaços, fica de
 * fora (o outro lado acha que este não tem nada dele e manda tudo: custa banda, nunca dado).
 */
export function mensagensTenho(espaco: string, resumo: Resumo, teto = Number.POSITIVE_INFINITY): Uint8Array[] {
  const inteira = mensagemTenho(espaco, resumo);
  if (inteira.length <= teto) return [inteira];
  const medir = (docs: Record<string, ResumoDoDoc>) => mensagemTenhoPedaco(espaco, 0, 1, { v: 1, docs }).length;
  const grupos: Record<string, ResumoDoDoc>[] = [];
  let atual: Record<string, ResumoDoDoc> = {};
  for (const [doc, r] of Object.entries(resumo.docs)) {
    let d = r;
    if (medir({ [doc]: d }) > teto) d = soAFronteira(d);
    if (medir({ [doc]: d }) > teto) continue;
    if (Object.keys(atual).length > 0 && medir({ ...atual, [doc]: d }) > teto) {
      grupos.push(atual);
      atual = {};
    }
    atual[doc] = d;
  }
  if (Object.keys(atual).length > 0 || grupos.length === 0) grupos.push(atual);
  const total = Math.min(grupos.length, PEDACOS_DO_TENHO);
  return grupos.slice(0, total).map((docs, i) => mensagemTenhoPedaco(espaco, i, total, { v: 1, docs }));
}

/** A mensagem que diz onde está a lista de membros deste lado. */
export function mensagemMinhaLista(espaco: string, ponta: PontaDaLista): Uint8Array {
  return mensagem(MINHA_LISTA, espaco, concatBytes(u32(ponta.n), (ponta.n > 0 && doBase64url(ponta.id)) || new Uint8Array(32)));
}

/** A lista de membros (as entradas depois da `desde`) em mensagens de até `teto` bytes; vazio = não cabe. */
export function mensagensLista(espaco: string, lista: ListaDoEspaco, desde = 0, teto = Number.POSITIVE_INFINITY): Uint8Array[] {
  const bytes = comprimirLista(lista, desde);
  const cabe = Math.min(teto, MENSAGEM_ALVO) - (7 + espaco.length);
  const total = Math.ceil(bytes.length / cabe);
  if (cabe < 1 || total > 0xffff) return [];
  return Array.from({ length: total }, (_, i) => mensagem(LISTA, espaco, concatBytes(new Uint8Array([i >> 8, i & 0xff, total >> 8, total & 0xff]), bytes.subarray(i * cabe, (i + 1) * cabe))));
}

/** A mensagem com estes envelopes. */
export function mensagemEnvelopes(espaco: string, envelopes: readonly Uint8Array[]): Uint8Array {
  const partes: Uint8Array[] = [new Uint8Array([envelopes.length >> 8, envelopes.length & 0xff])];
  for (const b of envelopes) partes.push(u32(b.length), b);
  return mensagem(ENVELOPES, espaco, concatBytes(...partes));
}

export type MensagemDoPar =
  | { readonly tipo: 'tenho'; readonly espaco: string; readonly resumo: Resumo }
  | { readonly tipo: 'tenho-pedaco'; readonly espaco: string; readonly i: number; readonly total: number; readonly resumo: Resumo }
  | { readonly tipo: 'envelopes'; readonly espaco: string; readonly envelopes: Uint8Array[] }
  | { readonly tipo: 'presenca'; readonly espaco: string; readonly envelope: Uint8Array }
  | { readonly tipo: 'minha-lista'; readonly espaco: string; readonly ponta: PontaDaLista }
  | { readonly tipo: 'lista-pedaco'; readonly espaco: string; readonly i: number; readonly total: number; readonly bytes: Uint8Array };

/** Descomprime e lê um resumo, sem reservar mais memória do que o DEFLATE consegue dar. */
function resumoComprimido(corpo: Uint8Array, maximo: number): Resumo | null {
  try {
    const j = inflateSync(corpo, { out: new Uint8Array(Math.min(maximo + 1, corpo.length * RAZAO_DO_DEFLATE + 1024)) });
    if (j.length > maximo) return null;
    return lerResumo(JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(j)));
  } catch {
    return null;
  }
}

/** Lê uma mensagem do par; `null` se o formato não fecha. Nunca lança. */
export function lerMensagem(b: Uint8Array): MensagemDoPar | null {
  if (!(b instanceof Uint8Array) || b.length < 3 || b[0] !== VERSAO) return null;
  const n = b[2] as number;
  if (b.length < 3 + n) return null;
  let espaco: string;
  try {
    espaco = new TextDecoder('utf-8', { fatal: true }).decode(b.subarray(3, 3 + n));
  } catch {
    return null;
  }
  if (!ESPACO.test(espaco)) return null;
  const corpo = b.subarray(3 + n);
  if (b[1] === TENHO) {
    const resumo = resumoComprimido(corpo, RESUMO_MAXIMO);
    return resumo ? { tipo: 'tenho', espaco, resumo } : null;
  }
  if (b[1] === TENHO_PEDACO) {
    if (corpo.length < 3) return null;
    const i = corpo[0] as number;
    const total = corpo[1] as number;
    if (total < 1 || total > PEDACOS_DO_TENHO || i >= total) return null;
    const resumo = resumoComprimido(corpo.subarray(2), PEDACO_MAXIMO);
    return resumo ? { tipo: 'tenho-pedaco', espaco, i, total, resumo } : null;
  }
  if (b[1] === ENVELOPES) {
    if (corpo.length < 2) return null;
    const v = new DataView(corpo.buffer, corpo.byteOffset, corpo.length);
    const k = v.getUint16(0);
    const envelopes: Uint8Array[] = [];
    let p = 2;
    for (let i = 0; i < k; i++) {
      if (p + 4 > corpo.length) return null;
      const t = v.getUint32(p);
      p += 4;
      if (p + t > corpo.length) return null;
      envelopes.push(corpo.slice(p, p + t));
      p += t;
    }
    return p === corpo.length ? { tipo: 'envelopes', espaco, envelopes } : null;
  }
  if (b[1] === MINHA_LISTA) {
    if (corpo.length !== 36) return null;
    const n = new DataView(corpo.buffer, corpo.byteOffset, corpo.length).getUint32(0);
    return { tipo: 'minha-lista', espaco, ponta: n > 0 ? { n, id: paraBase64url(corpo.subarray(4)) } : { n: 0, id: '' } };
  }
  if (b[1] === LISTA) {
    if (corpo.length < 5) return null;
    const v = new DataView(corpo.buffer, corpo.byteOffset, corpo.length);
    const [i, total] = [v.getUint16(0), v.getUint16(2)];
    return i < total ? { tipo: 'lista-pedaco', espaco, i, total, bytes: corpo.slice(4) } : null;
  }
  if (b[1] === PRESENCA) return corpo.length > 0 ? { tipo: 'presenca', espaco, envelope: corpo.slice() } : null;
  return null;
}

export interface OpcoesDoPar {
  /** `par:<nome>` na tela. */
  readonly nome: string;
  readonly canal: CanalBruto;
  readonly limite?: Limite;
  /**
   * O outro lado é membro deste espaço? O par só fala de um espaço (o "tenho", os envelopes, a presença) com quem é
   * membro dele, e ignora o que chega de quem não é. Na versão 1, só a própria pessoa: `soAPessoa(pessoa)`.
   */
  readonly ehMembro: (espaco: string, outro: OutroLado) => boolean | Promise<boolean>;
  /** O menor tempo entre dois "tenho" do outro lado atendidos no mesmo espaço (ms; 30 s). */
  readonly intervaloDoTenho?: number;
}

/** A regra da versão 1: os espaços são de uma pessoa, e só os aparelhos dela se encontram. */
export const soAPessoa =
  (pessoa: string) =>
  (_espaco: string, outro: OutroLado): boolean =>
    outro.pessoa === pessoa;

/** O caminho entre dois aparelhos por um fio de bytes. */
export class TransportePar implements Transporte {
  readonly id: string;
  readonly limite: Limite;
  readonly #canal: CanalBruto;
  readonly #ehMembro: OpcoesDoPar['ehMembro'];
  readonly #intervalo: number;
  readonly #avisos: Avisos;
  readonly #fontes = new Map<string, Fonte>();
  /** O "tenho" que chegou antes de este lado abrir o espaço (de quem é membro). */
  readonly #pendentes = new Map<string, Resumo>();
  /** Os espaços em que este lado já disse "tenho" desde que o fio abriu. */
  readonly #disse = new Set<string>();
  /** O outro é membro? (Por espaço, enquanto o fio está aberto; `#sabido` é o já respondido, para a presença.) */
  readonly #membro = new Map<string, Promise<boolean>>();
  readonly #sabido = new Map<string, boolean>();
  /** Muda a cada vez que o fio abre ou fecha (a resposta de antes não vale para o fio de agora). */
  #geracao = 0;
  /** Quando foi atendido o último "tenho" de cada espaço, e o que espera a vez. */
  readonly #ultimoTenho = new Map<string, number>();
  readonly #adiados = new Map<string, { resumo: Resumo; relogio: ReturnType<typeof setTimeout> }>();
  /** Os pedaços de um "tenho" que ainda estão chegando. */
  readonly #pedacos = new Map<string, { total: number; partes: Map<number, Resumo> }>();
  /** Os pedaços de uma lista de membros que ainda está chegando, e a última que este lado mandou, por espaço. */
  readonly #listas = new Map<string, { total: number; partes: Map<number, Uint8Array>; bytes: number }>();
  readonly #listaMandada = new Map<string, string>();
  /** Onde está a lista do outro lado, pelo que ele disse ou mandou. */
  readonly #pontas = new Map<string, PontaDaLista>();
  /** O que chega é tratado na ordem: a lista de membros vale antes dos envelopes que vieram depois dela. */
  #vez: Promise<unknown> = Promise.resolve();
  readonly #tirar: Array<() => void>;

  constructor(o: OpcoesDoPar) {
    this.id = `par:${o.nome}`;
    this.limite = o.limite ?? SEM_LIMITE;
    this.#canal = o.canal;
    this.#ehMembro = o.ehMembro;
    this.#intervalo = o.intervaloDoTenho ?? INTERVALO_DO_TENHO;
    this.#avisos = new Avisos(o.canal.aberto() ? ligado : desligado('sem-ligacao'));
    this.#tirar = [
      o.canal.aoChegar((b) => void (this.#vez = this.#vez.then(() => this.#chegou(b)).catch(() => undefined))),
      o.canal.aoMudar((aberto) => {
        this.#avisos.mudar(aberto ? ligado : desligado('sem-ligacao'));
        this.#esquecerOFio();
        // o fio voltou: troca de novo
        if (aberto) for (const espaco of this.#fontes.keys()) void this.#dizerTenho(espaco);
      }),
    ];
  }

  /** O maior "tenho" que vai (e que se aceita) por este fio: o limite dele. */
  get #teto(): number {
    return this.limite.maxEnvelope;
  }

  capacidade(): Capacidade {
    return this.#avisos.capacidade;
  }

  aoMudar(f: (c: Capacidade) => void): () => void {
    return this.#avisos.aoMudar(f);
  }

  aoReceber(f: (c: Chegada) => void): () => void {
    return this.#avisos.aoReceber(f);
  }

  async abrir(espaco: string, fonte: Fonte): Promise<void> {
    this.#fontes.set(espaco, fonte);
    await this.#dizerTenho(espaco);
    // o que o outro lado disse antes de este espaço abrir: a lista vai antes dos envelopes
    const ponta = this.#pontas.get(espaco);
    if (ponta && (await this.#podeFalar(espaco))) await this.#mandarLista(espaco, ponta);
    const p = this.#pendentes.get(espaco);
    if (p) {
      this.#pendentes.delete(espaco);
      await this.#recebeuTenho(espaco, p);
    }
  }

  async enviar(espaco: string, envelopes: readonly Uint8Array[]): Promise<void> {
    if (!(await this.#podeFalar(espaco))) return;
    const cabem = envelopes.filter((b) => cabe(this.limite, b));
    const estreita = this.limite.bitsPorSegundo !== undefined;
    let lote: Uint8Array[] = [];
    let soma = 0;
    for (const b of cabem) {
      if (lote.length > 0 && (estreita || soma + b.length > MENSAGEM_ALVO || lote.length === 0xffff)) {
        this.#canal.mandar(mensagemEnvelopes(espaco, lote));
        lote = [];
        soma = 0;
      }
      lote.push(b);
      soma += b.length;
    }
    if (lote.length > 0) this.#canal.mandar(mensagemEnvelopes(espaco, lote));
  }

  presenca(espaco: string, envelope: Uint8Array): void {
    // a presença é descartável: sem a resposta do "é membro?" ainda, esta não vai (a próxima vai)
    if (this.#sabido.get(espaco) !== true) {
      void this.#podeFalar(espaco);
      return;
    }
    if (this.#canal.aberto() && cabe(this.limite, envelope)) this.#canal.mandar(mensagem(PRESENCA, espaco, envelope));
  }

  trocarDeNovo(espaco: string): void {
    this.#disse.delete(espaco);
    void this.#dizerTenho(espaco);
  }

  listaMudou(espaco: string): void {
    const ponta = this.#pontas.get(espaco);
    // quem acabou de sair ainda recebe a lista que diz isso (vale a resposta de antes); as seguintes, só quem está nela
    const falava = this.#podeFalar(espaco);
    this.#membro.delete(espaco);
    this.#sabido.delete(espaco);
    void falava.then((x) => (!x ? undefined : ponta ? this.#mandarLista(espaco, ponta, true) : this.#dizerMinhaLista(espaco)));
  }

  fechar(): Promise<void> {
    for (const t of this.#tirar) t();
    this.#esquecerOFio();
    this.#avisos.mudar(desligado('fechado'));
    this.#avisos.limpar();
    this.#fontes.clear();
    return Promise.resolve();
  }

  /** O fio abriu ou fechou: o que se sabia do outro lado não vale mais (o intervalo do "tenho", sim). */
  #esquecerOFio(): void {
    this.#geracao++;
    this.#disse.clear();
    this.#membro.clear();
    this.#sabido.clear();
    this.#pendentes.clear();
    this.#pedacos.clear();
    this.#listas.clear();
    this.#listaMandada.clear();
    this.#pontas.clear();
    for (const a of this.#adiados.values()) clearTimeout(a.relogio);
    this.#adiados.clear();
  }

  /** O fio está aberto, se sabe quem está do outro lado e ele é membro do espaço. */
  #podeFalar(espaco: string): Promise<boolean> {
    const outro = this.#canal.aberto() ? this.#canal.outro() : null;
    if (!outro) return Promise.resolve(false);
    let p = this.#membro.get(espaco);
    if (!p) {
      const geracao = this.#geracao;
      p = Promise.resolve()
        .then(() => this.#ehMembro(espaco, outro))
        .then(
          (x) => x === true,
          () => false,
        );
      this.#membro.set(espaco, p);
      void p.then((x) => {
        if (geracao === this.#geracao && this.#membro.get(espaco) === p) this.#sabido.set(espaco, x);
      });
    }
    return p;
  }

  async #dizerTenho(espaco: string): Promise<void> {
    const fonte = this.#fontes.get(espaco);
    if (!fonte || this.#disse.has(espaco) || !(await this.#podeFalar(espaco)) || this.#disse.has(espaco)) return;
    this.#disse.add(espaco);
    await this.#dizerMinhaLista(espaco);
    for (const m of mensagensTenho(espaco, await fonte.resumo(espaco), this.#teto)) this.#canal.mandar(m);
  }

  /** Só quem tem a opção das listas fala delas (o espaço sem lista diz que não tem, e o outro lado manda a dele). */
  async #dizerMinhaLista(espaco: string): Promise<void> {
    const fonte = this.#fontes.get(espaco);
    if (!fonte?.lista || !(await this.#podeFalar(espaco))) return;
    this.#canal.mandar(mensagemMinhaLista(espaco, pontaDaLista(await fonte.lista(espaco))));
  }

  /**
   * Manda a lista deste lado se o outro não a tem: só o que vem depois, quando a dele é o começo desta. Se a dele é maior, quem
   * manda é ele, e este lado responde depois se a sua valer mais (`#recebeuLista`). Quem chama já perguntou se o outro é membro.
   */
  async #mandarLista(espaco: string, doOutro: PontaDaLista, tambemSeMenor = false): Promise<void> {
    const minha = (await this.#fontes.get(espaco)?.lista?.(espaco)) ?? null;
    const { n, id } = pontaDaLista(minha);
    if (!minha || n === 0 || (n === doOutro.n && id === doOutro.id) || (doOutro.n > n && !tambemSeMenor) || this.#listaMandada.get(espaco) === id) return;
    const noLugar = doOutro.n > 0 && doOutro.n < n ? minha.registro[doOutro.n - 1] : undefined;
    this.#listaMandada.set(espaco, id);
    for (const m of mensagensLista(espaco, minha, noLugar && idDaEntrada(noLugar) === doOutro.id ? doOutro.n : 0, this.#teto)) this.#canal.mandar(m);
  }

  async #recebeuLista(espaco: string, i: number, total: number, bytes: Uint8Array): Promise<void> {
    const fonte = this.#fontes.get(espaco);
    if (!fonte?.lista || !fonte.chegouLista) return;
    let p = this.#listas.get(espaco);
    if (!p || i === 0 || p.total !== total) {
      p = { total, partes: new Map(), bytes: 0 };
      this.#listas.set(espaco, p);
    }
    if (p.partes.has(i)) return;
    p.partes.set(i, bytes);
    p.bytes += bytes.length;
    if (p.bytes > LISTA_MAXIMA) return void this.#listas.delete(espaco);
    if (p.partes.size < total) return;
    this.#listas.delete(espaco);
    const { partes } = p;
    const parte = descomprimirLista(concatBytes(...Array.from({ length: total }, (_, k) => partes.get(k) as Uint8Array)));
    const inteira = parte && juntarParte(await fonte.lista(espaco), parte);
    if (!inteira) return;
    this.#pontas.set(espaco, pontaDaLista(inteira));
    await fonte.chegouLista(espaco, inteira);
    // a deste lado valeu mais: o outro também precisa dela
    await this.#mandarLista(espaco, pontaDaLista(inteira), true);
  }

  async #mandarOQueFalta(espaco: string, doOutro: Resumo): Promise<void> {
    const fonte = this.#fontes.get(espaco);
    if (!fonte) return;
    await this.enviar(espaco, await fonte.faltaNoOutro(espaco, doOutro, this.limite));
  }

  /** Um "tenho" inteiro do outro lado (já de um membro): espera o espaço abrir e a vez (30 s por espaço). */
  async #recebeuTenho(espaco: string, resumo: Resumo): Promise<void> {
    if (!this.#fontes.has(espaco)) {
      this.#pendentes.delete(espaco);
      this.#pendentes.set(espaco, resumo);
      while (this.#pendentes.size > PENDENTES_MAXIMOS) this.#pendentes.delete(this.#pendentes.keys().next().value as string);
      return;
    }
    const espera = (this.#ultimoTenho.get(espaco) ?? Number.NEGATIVE_INFINITY) + this.#intervalo - Date.now();
    if (espera > 0) {
      const ja = this.#adiados.get(espaco);
      if (ja) {
        ja.resumo = resumo;
        return;
      }
      const adiado = {
        resumo,
        relogio: setTimeout(() => {
          this.#adiados.delete(espaco);
          void this.#recebeuTenho(espaco, adiado.resumo);
        }, espera),
      };
      this.#adiados.set(espaco, adiado);
      return;
    }
    this.#ultimoTenho.set(espaco, Date.now());
    await this.#dizerTenho(espaco);
    await this.#mandarOQueFalta(espaco, resumo);
  }

  /** Junta os pedaços de um "tenho"; com o último, devolve o resumo inteiro. */
  #juntarPedaco(espaco: string, i: number, total: number, resumo: Resumo): Resumo | null {
    let p = this.#pedacos.get(espaco);
    if (!p || i === 0 || p.total !== total) {
      p = { total, partes: new Map() };
      this.#pedacos.set(espaco, p);
    }
    p.partes.set(i, resumo);
    if (p.partes.size < p.total) return null;
    this.#pedacos.delete(espaco);
    const docs: Record<string, ResumoDoDoc> = {};
    for (let k = 0; k < p.total; k++) Object.assign(docs, p.partes.get(k)?.docs);
    return { v: 1, docs };
  }

  async #chegou(b: Uint8Array): Promise<void> {
    // sem saber quem está do outro lado, nada se ouve
    if (!this.#canal.outro()) return;
    const m = lerMensagem(b);
    if (!m) return;
    if ((m.tipo === 'tenho' || m.tipo === 'tenho-pedaco') && b.length > this.#teto) return;
    if (!(await this.#podeFalar(m.espaco))) return;
    if (m.tipo === 'tenho' || m.tipo === 'tenho-pedaco') {
      const inteiro = m.tipo === 'tenho' ? m.resumo : this.#juntarPedaco(m.espaco, m.i, m.total, m.resumo);
      if (inteiro) await this.#recebeuTenho(m.espaco, inteiro);
      return;
    }
    if (m.tipo === 'minha-lista') {
      // o espaço que ainda não abriu aqui fica com o que o outro disse, e o `abrir` responde
      if (this.#fontes.has(m.espaco) || this.#pontas.has(m.espaco) || this.#pontas.size < this.#fontes.size + PENDENTES_MAXIMOS) this.#pontas.set(m.espaco, m.ponta);
      return this.#mandarLista(m.espaco, m.ponta);
    }
    if (!this.#fontes.has(m.espaco)) return;
    if (m.tipo === 'lista-pedaco') return this.#recebeuLista(m.espaco, m.i, m.total, m.bytes);
    const envelopes = m.tipo === 'envelopes' ? m.envelopes : [m.envelope];
    this.#avisos.chegou({ de: this.id, espaco: m.espaco, envelopes });
  }
}

export interface OpcoesDaLigacao {
  /** A velocidade do fio (sem = na hora). */
  readonly bitsPorSegundo?: number;
  /** Quanto cada mensagem leva para chegar, além do tempo de passar pelo fio (ms). */
  readonly atraso?: number;
  /** Quem está em cada ponta (o `outro()` de `a` é o `b`, e o contrário); sem = ninguém se sabe e o par fica calado. */
  readonly quem?: { readonly a: OutroLado | null; readonly b: OutroLado | null };
}

export interface LigacaoNaMemoria {
  readonly a: CanalBruto;
  readonly b: CanalBruto;
  /** O que passou pelo fio, nos dois sentidos. */
  readonly estatistica: { mensagens: number; bytes: number };
  /** Corta e religa o fio. */
  cortar(): void;
  religar(): void;
}

/**
 * Dois aparelhos ligados por um fio na memória, com a velocidade e o atraso que se quiser (o teste da banda estreita:
 * 1,2 kbit/s e 5 s). Cada sentido é uma fila: uma mensagem só começa a passar quando a anterior terminou.
 */
export function ligacaoNaMemoria(o: OpcoesDaLigacao = {}): LigacaoNaMemoria {
  let aberto = true;
  const estatistica = { mensagens: 0, bytes: 0 };
  type Lado = { chegar: Set<(b: Uint8Array) => void>; mudar: Set<(a: boolean) => void>; livreEm: number };
  const lados: [Lado, Lado] = [
    { chegar: new Set(), mudar: new Set(), livreEm: 0 },
    { chegar: new Set(), mudar: new Set(), livreEm: 0 },
  ];
  const canal = (eu: 0 | 1): CanalBruto => {
    const sai = lados[eu];
    const outro = lados[eu === 0 ? 1 : 0];
    const quem = (eu === 0 ? o.quem?.b : o.quem?.a) ?? null;
    return {
      mandar(bytes) {
        if (!aberto) return;
        const copia = bytes.slice();
        estatistica.mensagens++;
        estatistica.bytes += copia.length;
        const agora = Date.now();
        const passa = o.bitsPorSegundo ? (copia.length * 8 * 1000) / o.bitsPorSegundo : 0;
        sai.livreEm = Math.max(agora, sai.livreEm) + passa;
        setTimeout(() => {
          if (aberto) for (const f of outro.chegar) f(copia);
        }, sai.livreEm - agora + (o.atraso ?? 0));
      },
      aoChegar: (f) => (sai.chegar.add(f), () => void sai.chegar.delete(f)),
      aberto: () => aberto,
      aoMudar: (f) => (sai.mudar.add(f), () => void sai.mudar.delete(f)),
      fechar() {
        aberto = false;
        for (const l of lados) for (const f of l.mudar) f(false);
      },
      outro: () => (aberto ? quem : null),
    };
  };
  const mudar = (a: boolean) => {
    aberto = a;
    for (const l of lados) {
      l.livreEm = 0;
      for (const f of l.mudar) f(a);
    }
  };
  return { a: canal(0), b: canal(1), estatistica, cortar: () => mudar(false), religar: () => mudar(true) };
}
