// SPDX-License-Identifier: MPL-2.0

/**
 * A LISTA DE MEMBROS NO APP (AP-7; era igual no Maker e no Writer): o que a ponte responde sobre a lista de um espaço, por
 * onde o app a lê e escreve (`PonteDosMembros`; no navegador, o `membrosPelaPonte` do `@ekfrase/interface`) e o PORTEIRO de um
 * espaço que pode ter outras pessoas. As regras da lista em si são do `membros.ts`.
 */
import { canonico, conferirCertificado, conferirDeclaracaoDeCaixa, conferirRevogacao, enderecoDe, publicasDoJson, type ValorCanonico } from '@ekfrase/identidade';
import { pessoaDe } from './adocao.ts';
import type { Armazem } from './armazem.ts';
import { lerMarco, montarMarco, type FimDeCadeia, type Limite, type LinhaDoMarco } from './marco.ts';
import { cabeNoRegistro, contaNoMarco, ENTRADAS_MAXIMO, faltaMarco, idDaEntrada, PorteiroDoEspaco, relerRegistroGuardado, type EntradaDeMembros, type EstadoDosMembros } from './membros.ts';
import type { AparelhoDoPorteiro, Papel, Porteiro } from './porteiro.ts';
import { escolherRamo, quantasValem, type PassoDaLista } from './ramos.ts';

/** Os dias que um convite pode valer. */
export const DIAS_DO_CONVITE = [1, 7] as const;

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

/** O que a ponte respondeu a uma entrada; com `atrasado` (só no `marco`), as linhas do que ela tem a mais. */
export type RespostaDaEntrada = { readonly ok: true } | { readonly ok: false; readonly erro: string; readonly linhas?: readonly LinhaDoMarco[] };

/** As rotas da lista de membros (no navegador, a ponte; no teste, a memória). */
export interface PonteDosMembros {
  /** A lista; `'fora'` = esta conta não é membro (ou o espaço ainda não existe lá); `null` = sem resposta. */
  listar(espaco: string): Promise<ListaDaPonte | 'fora' | null>;
  /** A entrada seguinte; o erro é o código da ponte (`ordem`: outro escreveu antes; `rede`: sem resposta). */
  escrever(espaco: string, entrada: EntradaDeMembros): Promise<RespostaDaEntrada>;
  /**
   * A lista inteira (X13-6), quando a daqui ganha da do servidor: ela veio de outro caminho, e ele ficou para trás. `false` = não ficou
   * com ela, ou não conhece a rota.
   */
  levar?(espaco: string, registro: readonly unknown[]): Promise<boolean>;
  /** O convite que ainda vale (`null` = não vale, ou sem resposta). */
  convite(espaco: string, n: number, segredo: string): Promise<ConviteDaPonte | null>;
}

/**
 * Onde o app guarda textos pequenos deste aparelho (a lista de cada espaço, para abrir sem internet; as marcas; a identidade sem
 * conta): o `localStorage` no navegador, o cofre da pasta na casca, um mapa nos testes.
 */
export interface GuardaDeTextos {
  ler(chave: string): string | null;
  /** `null` apaga. */
  gravar(chave: string, valor: string | null): void;
}

const ENDERECO = /^[0-9a-f]{32}$/;
const ehObjeto = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x);

/** A lista que veio da ponte (ou do guardado) com a forma certa; `null` se não. O conteúdo é conferido depois (`lerRegistro`). */
export function lerListaDaPonte(x: unknown): ListaDaPonte | null {
  if (!ehObjeto(x) || !Array.isArray(x['registro']) || !Array.isArray(x['aparelhos']) || !Array.isArray(x['declaracoes'])) return null;
  const aparelhos = (x['aparelhos'] as unknown[]).filter(ehObjeto).map((a) => ({ certificado: a['certificado'], revogacao: a['revogacao'] ?? null }));
  const nomes: Record<string, string> = {};
  if (ehObjeto(x['nomes'])) for (const [k, v] of Object.entries(x['nomes'])) if (ENDERECO.test(k) && typeof v === 'string') nomes[k] = v.slice(0, 60);
  return { registro: x['registro'] as unknown[], aparelhos, declaracoes: x['declaracoes'] as unknown[], nomes };
}

/** As linhas de um `atrasado` da ponte (nenhuma, se a forma não confere). */
export const linhasDaPonte = (x: unknown): readonly LinhaDoMarco[] => lerMarco(x) ?? [];

// ---------- a lista por qualquer caminho (X13-6) ----------

/** O que ficou de duas listas do mesmo espaço. */
export interface ListaJuntada {
  /** O registro que vale, com os aparelhos e as declarações das duas. Os nomes são os da nuvem (só ela os diz, DEC-P097). */
  readonly lista: ListaDaPonte;
  readonly estado: EstadoDosMembros | null;
  /** O registro é outro. */
  readonly mudou: boolean;
  /** O registro que chegou ficou para trás (é mais curto, ou é o ramo que perdeu): quem o mandou precisa do daqui. */
  readonly atrasada: boolean;
  /** As entradas do ramo que perdeu; vazio quando uma lista é o começo da outra. */
  readonly perdidas: readonly EntradaDeMembros[];
}

function comecoIgual(a: readonly unknown[], b: readonly unknown[]): number {
  let n = 0;
  try {
    while (n < a.length && n < b.length && idDaEntrada(a[n] as EntradaDeMembros) === idDaEntrada(b[n] as EntradaDeMembros)) n++;
  } catch {
    // uma entrada que nem se lê não é igual à daqui
  }
  return n;
}

/** O mesmo certificado pode vir com os campos noutra ordem; o que nem se escreve no JSON canônico não vai conferir depois. */
function chaveDo(certificado: unknown): string {
  try {
    return canonico(certificado as ValorCanonico);
  } catch {
    return '';
  }
}

/** Os certificados das pessoas da lista e a declaração mais nova de cada uma. O que já estava na daqui não se confere de novo. */
function juntarPessoas(minha: ListaDaPonte | null, outra: ListaDaPonte, estado: EstadoDosMembros | null, dono: string): Pick<ListaDaPonte, 'aparelhos' | 'declaracoes'> {
  const pessoas = new Set(estado ? [estado.dono.endereco, ...estado.membros.keys(), ...estado.saidas.keys()] : [dono]);
  const aparelhos = new Map((minha?.aparelhos ?? []).map((a) => [chaveDo(a.certificado), a]));
  for (const { certificado, revogacao } of outra.aparelhos) {
    const chave = chaveDo(certificado);
    const ja = aparelhos.get(chave);
    if (ja && (ja.revogacao || !revogacao)) continue;
    const c = conferirCertificado(certificado);
    if (c.ok && pessoas.has(c.pessoa)) aparelhos.set(chave, { certificado, revogacao: revogacao && conferirRevogacao(revogacao)?.aparelho === c.aparelho ? revogacao : null });
  }
  const declaracoes = new Map<string, { readonly geracao: number; readonly d: unknown }>();
  for (const d of [...outra.declaracoes, ...(minha?.declaracoes ?? [])]) {
    const c = conferirDeclaracaoDeCaixa(d);
    if (c && pessoas.has(c.pessoa) && (declaracoes.get(c.pessoa)?.geracao ?? 0) < c.geracao) declaracoes.set(c.pessoa, { geracao: c.geracao, d });
  }
  return { aparelhos: [...aparelhos.values()], declaracoes: [...declaracoes.values()].map((x) => x.d) };
}

/** O que quem junta duas listas sabe sobre o caminho por onde uma delas chegou. */
export interface OpcoesDeJuntar {
  /** Veio do servidor, que só aceita uma entrada de aparelho que vale na hora. Sem isto, veio do pendrive ou de outro aparelho. */
  readonly doServidor?: boolean;
  /** O aparelho está revogado, pelo que se sabe aqui. */
  readonly revogado?: (aparelho: string) => boolean;
  /** A pessoa deste aparelho: o que ela mesma assinou não precisa de mais ninguém que responda (`quantasValem`). */
  readonly eu?: string;
  /** O relógio daqui, para o convite que já venceu. */
  readonly agora?: number;
}

/**
 * Confere a lista que chegou, a partir das `comum` primeiras, que são iguais às daqui e já foram conferidas (o id é o resumo da entrada
 * inteira, com a assinatura). `null` = não confere.
 */
function lerODepois(espaco: string, registro: readonly unknown[], comum: number): { readonly estado: EstadoDosMembros; readonly passos: readonly PassoDaLista[] } | null {
  if (registro.length > ENTRADAS_MAXIMO) return null;
  const comeco = relerRegistroGuardado(espaco, registro.slice(0, comum));
  if (!comeco.ok) return null;
  let estado = comeco.estado;
  const passos: PassoDaLista[] = [];
  for (const e of registro.slice(comum)) {
    const r = cabeNoRegistro(estado, espaco, e);
    if (!r.ok) return null;
    passos.push({ e: e as EntradaDeMembros, autor: r.autor, antes: estado });
    estado = r.estado;
  }
  return estado && { estado, passos };
}

const aparelhoDe = (e: unknown): string => {
  const p = publicasDoJson((e as { certificado?: { aparelho?: unknown } } | null)?.certificado?.aparelho);
  return p ? enderecoDe(p) : '';
};

/**
 * Junta a lista daqui (`minha`, já conferida, com o `estado` dela) com a que chegou por qualquer caminho: confere a que chegou, fica
 * com o ramo que vale (`escolherRamo`) e soma as pessoas. `null` = a que chegou não confere, ou é de outra pessoa dona.
 *
 * O aparelho revogado ainda tem a chave com que assinava. O que ele assinou e só chega por fora do servidor não vale (`null`), e o
 * que já tinha entrado aqui assim perde para a lista do servidor, que não o aceitou. Também só por fora do servidor, a lista que chegou
 * vale até a primeira pessoa que entrou por um convite vencido sem ninguém que responda por ela (`quantasValem`).
 */
export function juntarListas(espaco: string, dono: string, minha: ListaDaPonte | null, estado: EstadoDosMembros | null, outra: ListaDaPonte, o: OpcoesDeJuntar = {}): ListaJuntada | null {
  const daqui = estado ? (minha?.registro ?? []) : [];
  const comum = comecoIgual(daqui, outra.registro);
  const doRevogado = (l: readonly unknown[]) => !!o.revogado && l.slice(comum).some((e) => o.revogado?.(aparelhoDe(e)));
  if (!o.doServidor && doRevogado(outra.registro)) return null;
  const fora = !!o.doServidor && outra.registro.length > 0 && doRevogado(daqui);
  let [b, estadoDaOutra] = [outra.registro as readonly EntradaDeMembros[], null as EstadoDosMembros | null];
  if (comum < b.length || fora) {
    const lido = lerODepois(espaco, b, comum);
    if (!lido || lido.estado.dono.endereco !== dono) return null;
    const valem = o.doServidor ? lido.passos.length : quantasValem(lido.passos, o.agora ?? Date.now(), { eu: o.eu });
    estadoDaOutra = lido.passos[valem]?.antes ?? lido.estado;
    b = b.slice(0, comum + valem);
  }
  let fica = { registro: daqui, estado, mudou: false, atrasada: b.length < daqui.length, perdidas: [] as readonly EntradaDeMembros[] };
  if (comum < b.length || fora) {
    const a = daqui as EntradaDeMembros[];
    const ganhou = daqui.length === 0 || fora || escolherRamo(a, b).fica === 'b';
    const perdidas = comum === daqui.length ? [] : (ganhou ? a : b).slice(comum);
    fica = ganhou ? { registro: b, estado: estadoDaOutra, mudou: true, atrasada: false, perdidas } : { ...fica, atrasada: true, perdidas };
  }
  const lista = { registro: fica.registro, ...juntarPessoas(minha, outra, fica.estado, dono), nomes: Object.keys(outra.nomes).length > 0 ? outra.nomes : (minha?.nomes ?? {}) };
  return { lista, estado: fica.estado, mudou: fica.mudou, atrasada: fica.atrasada, perdidas: fica.perdidas };
}

/** Uma entrada perdida, e se ela estava na lista deste aparelho (1) ou só na que chegou (0). */
type Perdida = readonly [entrada: EntradaDeMembros, daqui: 0 | 1];

function perdidasGuardadas(guarda: GuardaDeTextos | null | undefined, chave: string): Perdida[] {
  try {
    const l = JSON.parse(guarda?.ler(chave) ?? '[]') as unknown;
    return Array.isArray(l) && l.every((x) => Array.isArray(x) && ehObjeto(x[0])) ? (l as Perdida[]) : [];
  } catch {
    return [];
  }
}

/**
 * As entradas perdidas que este aparelho ainda não tratou, guardadas entre uma abertura e outra. As épocas olham todas. Para refazer
 * (`oQueRefazer`), `soAsDaqui`: as que estavam na lista deste aparelho. Um ramo que perdeu pode chegar de novo a qualquer hora, pelas mãos
 * de qualquer membro, e o que este aparelho assinou nele há meses não é um pedido de agora.
 */
export const lerPerdidas = (guarda: GuardaDeTextos | null | undefined, chave: string, soAsDaqui = false): EntradaDeMembros[] =>
  perdidasGuardadas(guarda, chave).flatMap(([e, daqui]) => (daqui || !soAsDaqui ? [e] : []));

/** Guarda o que se perdeu ao juntar duas listas. Se a lista mudou, quem perdeu foi o ramo daqui. */
export function guardarPerdidas(guarda: GuardaDeTextos | null | undefined, chave: string, j: Pick<ListaJuntada, 'mudou' | 'perdidas'>): void {
  if (j.perdidas.length === 0) return;
  const todas = new Map(perdidasGuardadas(guarda, chave).map((x) => [idDaEntrada(x[0]), x]));
  for (const e of j.perdidas) if (j.mudou || !todas.has(idDaEntrada(e))) todas.set(idDaEntrada(e), [e, j.mudou ? 1 : 0]);
  guarda?.gravar(chave, JSON.stringify([...todas.values()]));
}

/**
 * As linhas do marco que falta na lista, pelo que este aparelho tem de cada documento do espaço (também os que acabaram e o
 * reservado). A cadeia que só se conhece por uma base conta até onde a base cobre. Nada falta = `null`.
 */
export async function linhasDoMarco(armazem: Pick<Armazem, 'ultimos' | 'retrato'>, porteiro: Porteiro, estado: EstadoDosMembros, docs: Iterable<string>): Promise<LinhaDoMarco[] | null> {
  const falta = faltaMarco(estado);
  if (falta.pessoas.length === 0 && falta.capitulos.length === 0) return null;
  const cadeias: FimDeCadeia[] = [];
  for (const doc of new Set(docs)) {
    for (const u of [...(await armazem.ultimos(doc)), ...(await armazem.retrato(doc)).fronteira]) {
      const pessoa = pessoaDe(porteiro, u.aparelho);
      if (pessoa !== null && contaNoMarco(estado, falta, pessoa, doc)) cadeias.push({ doc, aparelho: u.aparelho, seq: u.seq, id: u.id });
    }
  }
  return montarMarco(estado.espaco, cadeias);
}

/** A maior geração que este aparelho tem (0 = nenhuma). */
export function geracaoMaisNova(g: ReadonlyMap<number, Uint8Array>): number {
  let m = 0;
  for (const k of g.keys()) if (k > m) m = k;
  return m;
}

/**
 * O PORTEIRO DE UM ESPAÇO COM LISTA: o `PorteiroDoEspaco` (os aparelhos das pessoas da lista) e, só para os aparelhos da
 * própria pessoa, o porteiro da conta, que sabe dos aparelhos novos e das revogações dela antes da lista. De quem é um
 * aparelho: a lista, depois a conta; nunca se supõe que é do dono (RA-2/B1). O aparelho que nenhum dos dois conhece faz ler a
 * lista de novo (`aoDesconhecido`).
 */
export class PorteiroComLista implements Porteiro {
  /** A parte da lista (`usarLista`, `apresentar`, `revogar`). */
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

  /**
   * Junta à lista daqui a que chegou por qualquer caminho (`juntarListas`) e passa a valer a que ficou. Sem `doServidor`, ela veio do
   * pendrive ou de outro aparelho. `null` = a que chegou não confere, e nada muda.
   */
  juntar(espaco: string, minha: ListaDaPonte | null, estado: EstadoDosMembros | null, outra: ListaDaPonte, doServidor: boolean, agora = Date.now()): ListaJuntada | null {
    // a revogação pode chegar junto com a lista
    if (doServidor) this.#conhecer(outra.aparelhos);
    const j = juntarListas(espaco, this.#dono, minha, estado, outra, { doServidor, revogado: (aparelho) => this.#revogado(aparelho), eu: this.#eu, agora });
    if (!j) return null;
    this.#conhecer(j.lista.aparelhos);
    this.espaco.usarLista(j.estado);
    return j;
  }

  /** Dos aparelhos da própria pessoa, a conta sabe da revogação antes da lista. */
  #revogado(endereco: string): boolean {
    const a = this.espaco.aparelho(endereco);
    const quem = (a.ok ? a.pessoa === this.#eu : a.erro === 'desconhecido') ? this.#conta.aparelho(endereco) : a;
    return !quem.ok && quem.erro === 'revogado';
  }

  #conhecer(aparelhos: ListaDaPonte['aparelhos']): void {
    for (const a of aparelhos) {
      this.espaco.apresentar(a.certificado);
      if (a.revogacao) this.espaco.revogar(a.revogacao);
    }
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

  // sem estes seis, a base só veria o papel de agora: quem já foi editor ficaria sem a cópia, e na lista `v: 1` um editor
  // encerraria o documento da dona, e o marco da saída não valeria
  papelNoEspaco(pessoa: string, epoca?: number): Papel | null {
    return this.espaco.papelNoEspaco(pessoa, epoca);
  }

  jaEscreveu(pessoa: string): boolean {
    return this.espaco.jaEscreveu(pessoa);
  }

  soADonaApaga(): boolean {
    return this.espaco.soADonaApaga();
  }

  limite(pessoa: string, aparelho: string, doc: string): Limite | null {
    return this.espaco.limite(pessoa, aparelho, doc);
  }

  temMarco(): boolean {
    return this.espaco.temMarco();
  }

  pessoaDoAparelho(endereco: string): string | null {
    const p = this.espaco.pessoaDoAparelho(endereco);
    if (p !== null) return p;
    return this.#souDaLista() && this.#conta.pessoaDoAparelho?.(endereco) === this.#eu ? this.#eu : null;
  }
}
