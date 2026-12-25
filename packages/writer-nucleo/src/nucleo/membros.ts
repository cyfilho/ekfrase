// SPDX-License-Identifier: MPL-2.0

/**
 * MEMBROS, ESCOPOS E ALTERAÇÕES DA HISTÓRIA NO WRITER (X9-2; `docs/writer/PLANO.md` §15.1, §15.2, §15.5).
 * Usa o protocolo `v: 2` de `@ekfrase/sincronia` (`membros.ts`), mantendo as interfaces de ponte (`PonteDosMembros`,
 * `Guardado`) compatíveis com o Maker (`apps/maker/src/nucleo.ts`).
 */
import { abrirCaixaComSegredo, conferirCertificado, conferirDeclaracaoDeCaixa, doBase64url, geracaoDaEpoca, type ChavesPublicasJson } from '@ekfrase/identidade';
import {
  arvoreDaEpoca,
  chaveDeEscopoDoDono,
  contextoDaEntregaDeEscopo,
  cuidaDaLista,
  derivarChaveDeEscopo,
  entregarEscopo,
  ehDoCiclo,
  escoposFaltando,
  escoposPedidos,
  lerEntrada,
  PorteiroDoEspaco,
  sortearChaveDeEscopo,
  temAcessoAoEscopo,
  type AparelhoDoPorteiro,
  type Arvore,
  type ChaveDeEscopo,
  type EntradaDeMembros,
  type EntregaV2,
  type EscopoPedido,
  type EstadoDosMembros,
  type Papel,
  type Porteiro,
  type Registro as RegistroDeDoc,
} from '@ekfrase/sincronia';

/** Os dias que um convite pode valer. */
export const DIAS_DO_CONVITE = [1, 7] as const;

/**
 * Os papéis de um convite. `admin` (B7) só o dono dá. O `editor` de antes deixou de existir: quem já o tinha aparece como
 * `escritor` (o coautor), com `eraEditor`.
 */
export type PapelDeConvite = 'admin' | 'escritor' | 'comentador' | 'leitor';

/** Janela para agrupar edições seguidas da mesma pessoa no mesmo documento (30 minutos). */
export const JANELA_ALTERACOES_MS = 30 * 60_000;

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

/** Onde guardar a lista de cada espaço para abrir sem internet (no navegador, o `localStorage` ou cofre da casca). */
export interface Guardado {
  ler(chave: string): string | null;
  gravar(chave: string, valor: string | null): void;
}

export interface MembroDaHistoria {
  readonly endereco: string;
  readonly nome: string;
  /** O papel. O `editor` de antes da B7 aparece como `escritor` (é o que ele pode fazer), com `eraEditor`. */
  readonly papel: Papel;
  /** Os escopos dele; `null` para quem não cuida da história (só o dono e o administrador veem os dos outros). */
  readonly escopos: readonly string[] | null;
  /** Entrou como `editor`, antes da B7: a tela diz que o papel mudou e o dono pode fazê-lo administrador. */
  readonly eraEditor?: true;
}

export interface ConviteDaHistoria {
  readonly n: number;
  readonly papel: Papel;
  readonly escopos: readonly string[] | null;
  readonly ate: number;
}

export interface MembrosDaHistoria {
  readonly id: string;
  readonly dono: string;
  readonly donoNome: string;
  readonly souDono: boolean;
  /** Esta pessoa cuida da história (B7): o dono ou um administrador. */
  readonly cuido: boolean;
  /** O papel desta pessoa na história (`null` = não é mais membro). O `editor` de antes da B7 aparece como `escritor`. */
  readonly papel: Papel | null;
  /** Esta pessoa entrou como `editor`, antes da B7. */
  readonly eraEditor?: true;
  /** Os escopos desta pessoa (`['*']` para o dono ou acesso amplo). */
  readonly escopos: readonly string[] | null;
  /** `true` quando esta pessoa tem acesso restrito (não vê tudo). */
  readonly acessoParcial: boolean;
  readonly compartilhada: boolean;
  readonly fora: boolean;
  /** O dono primeiro, depois os membros pela ordem de entrada; o comentador e o leitor não veem os outros deles (DEC-P097). */
  readonly membros: readonly MembroDaHistoria[];
  /** Os convites abertos; vazio para quem não cuida da história. */
  readonly convites: readonly ConviteDaHistoria[];
  /** Escopos de capítulo atualmente marcados como fechados (`cap:<tag>`); vazio para quem não cuida da história. */
  readonly fechados: readonly string[];
}

export interface AlteracaoDaHistoria {
  readonly id: string;
  readonly tipo: 'historia' | 'planejamento' | 'capitulo' | 'cena' | 'comentarios' | 'conversa' | 'membros';
  readonly doc: string;
  readonly itemId: string | null;
  readonly titulo: string;
  /** Quem fez; vazia quando o aparelho que assinou é `desconhecido`. */
  readonly pessoa: string;
  readonly nome: string;
  /** O aparelho que assinou não está na lista nem (sendo da própria pessoa) no porteiro da conta (RA-2/B1). */
  readonly desconhecido?: true;
  /** Outro comentador ou leitor, visto por um deles: o nome não vem (DEC-P097). */
  readonly comentador?: true;
  /** Nos `membros`, a ação da lista; num capítulo ou numa cena, `apagar` ou `restaurar` (AP-5). */
  readonly acao?: string;
  readonly inicio: number;
  readonly fim: number;
  readonly envelopes: number;
  readonly bytes: number;
}

export interface PessoaPresente {
  readonly pessoa: string;
  readonly nome: string;
  readonly onde: string;
  readonly cena: string | null;
}

export interface PresencaNaHistoria {
  readonly pessoas: readonly PessoaPresente[];
  readonly porCena: Readonly<Record<string, readonly PessoaPresente[]>>;
}

export interface ResumoCompartilhamento {
  readonly dono: string;
  readonly donoNome: string;
  readonly souDono: boolean;
  readonly papel: Papel | null;
  readonly compartilhada: boolean;
  readonly membros: number;
  readonly fora: boolean;
}

export interface CapituloComEscopo {
  readonly id: string;
  readonly titulo: string;
  readonly tag: string | null;
  readonly fechado: boolean;
  /** Fechado e fora do esqueleto da história (B7): quem não tem acesso não acha nem o lugar dele. */
  readonly escondido: boolean;
  /** Fechado, mas quem não tem acesso vê que há um capítulo ali (sem o título). */
  readonly comLinha: boolean;
}

/** Um capítulo fechado que o dono deixou aparecer para quem não tem acesso: só o lugar (B7, DEC-P097). */
export interface CapituloFechadoComLinha {
  readonly id: string;
  readonly ordem: string;
}

export interface PreviaDoConvite {
  readonly doc: string;
  readonly espaco: string;
  readonly dono: string;
  readonly donoNome: string;
  readonly papel: Papel;
  readonly escopos: readonly string[];
  readonly jaMembro: boolean;
  /** Quem fez o convite foi um administrador (B7), não o dono. */
  readonly deAdministrador?: true;
}

const ENDERECO = /^[0-9a-f]{32}$/;
/** Os escopos de um membro (RA-1/B4 e B7): só `*`, `capa`, `plan`, `caps` e `cap:<tag>` (16 hex). */
const ESCOPO_LISTA = /^(?:\*|capa|plan|caps|cap:[0-9a-f]{16})$/;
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
export function geracaoMaisNova(g: ReadonlyMap<number, Uint8Array>): number {
  let m = 0;
  for (const k of g.keys()) if (k > m) m = k;
  return m;
}

/**
 * O porteiro de uma história aberta: o `PorteiroDoEspaco` com a lista (os aparelhos das pessoas dela) e, para os
 * aparelhos da própria pessoa, o porteiro da conta (que sabe dos aparelhos novos e das revogações dela antes da lista).
 */
export class PorteiroDaHistoria implements Porteiro {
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

  papelNoEspaco(pessoa: string, epoca?: number): Papel | null {
    return this.espaco.papelNoEspaco(pessoa, epoca);
  }

  jaEscreveu(pessoa: string): boolean {
    return this.espaco.jaEscreveu(pessoa);
  }

  /** O aparelho da própria pessoa que saiu da conta antes de a lista o conhecer: quem sabe dele é o porteiro da conta. */
  pessoaDoAparelho(endereco: string): string | null {
    const p = this.espaco.pessoaDoAparelho(endereco);
    if (p !== null) return p;
    return this.#conta.pessoaDoAparelho?.(endereco) === this.#eu && this.#souDaLista() ? this.#eu : null;
  }
}

/** Remove duplicatas e garante `'capa'` quando a lista não contém `'*'`. */
export function normalizarEscopos(escopos: readonly string[]): string[] {
  const limpos: string[] = [];
  for (const s of escopos) {
    if (ESCOPO_LISTA.test(s) && !limpos.includes(s)) limpos.push(s);
  }
  // o `*` já traz todos os capítulos abertos; com os dois, a lista só ficaria maior
  if (limpos.includes('*')) return limpos.filter((x) => x !== 'caps');
  if (!limpos.includes('capa')) limpos.unshift('capa');
  return limpos;
}

/**
 * Escopos padrão ao convidar segundo DEC-P089 #4: `*` para o administrador e o coautor; para o comentador e o leitor, os
 * capítulos abertos, sem o planejamento. Com `caps` (B7), o convite vale também para os capítulos que vierem depois.
 */
export function escoposPadrao(papel: PapelDeConvite, tagsAbertas: readonly string[], caps = false): string[] {
  if (papel === 'admin' || papel === 'escritor') return ['*'];
  return caps ? ['capa', 'caps'] : ['capa', ...tagsAbertas.map((t) => `cap:${t}`)];
}

/** Os papéis que só leem ou comentam: entre eles, um não vê o nome do outro (DEC-P097). */
export const ehComentadorOuLeitor = (papel: Papel | null | undefined): boolean => papel === 'comentador' || papel === 'leitor';

/** O papel como a história o mostra: o `editor` de antes da B7 é o coautor (`escritor`). */
export const papelMostrado = (papel: Papel): Papel => (papel === 'editor' ? 'escritor' : papel);

/** O papel desta pessoa ou, se ela já saiu, o que ela tinha. */
export function papelDeAgoraOuDeAntes(estado: EstadoDosMembros, pessoa: string): Papel | null {
  if (pessoa === estado.dono.endereco) return 'dono';
  return estado.membros.get(pessoa)?.papel ?? estado.saidas.get(pessoa)?.papel ?? null;
}

/**
 * `outro` é um comentador ou leitor (também o que já saiu) visto por outro comentador ou leitor? Então o nome dele não
 * aparece (DEC-P097). Quem nem está na lista não é escondido: não há papel que o diga.
 */
export function escondeONome(estado: EstadoDosMembros | null, eu: string, outro: string): boolean {
  if (!estado || eu === outro) return false;
  return ehComentadorOuLeitor(papelDeAgoraOuDeAntes(estado, eu)) && ehComentadorOuLeitor(papelDeAgoraOuDeAntes(estado, outro));
}

// ---------- as chaves que esta pessoa pode entregar ----------

/**
 * As chaves de escopo que a pessoa `eu` tem de cada época, para entregar a outro. O dono refaz as das épocas dele pelo
 * segredo da geração (na árvore da época); a de uma época sorteada por um administrador (B7) e todas as de um administrador
 * vêm das caixas entregues a `eu`, a do próprio escopo ou, para o que é aberto, derivada de `caps` ou de `abertos`.
 */
export function chavesEmMaos(
  estado: EstadoDosMembros,
  geracoes: ReadonlyMap<number, Uint8Array>,
  eu: string = estado.dono.endereco,
): (pedido: EscopoPedido) => ChaveDeEscopo | null {
  const abertas = new Map<string, ChaveDeEscopo | null>();
  const daCaixa = (escopo: string, epoca: number): ChaveDeEscopo | null => {
    const id = `${escopo}@${epoca}`;
    const ja = abertas.get(id);
    if (ja !== undefined) return ja;
    let achada: ChaveDeEscopo | null = null;
    for (const en of estado.entregas) {
      if (en.para !== eu || en.escopo !== escopo || en.epoca !== epoca) continue;
      const segredo = geracoes.get(en.geracao);
      const caixa = doBase64url(en.caixa);
      const k = segredo && caixa ? abrirCaixaComSegredo(segredo, contextoDaEntregaDeEscopo(estado.espaco, escopo, epoca), caixa) : null;
      if (k && k.length === 32) {
        achada = { espaco: estado.espaco, escopo, epoca, chave: k };
        break;
      }
    }
    abertas.set(id, achada);
    return achada;
  };
  return ({ escopo, epoca, fechado }) => {
    const arvore = arvoreDaEpoca(estado, epoca);
    if (escopo === 'caps' && arvore !== 2) return null;
    if (eu === estado.dono.endereco && !estado.epocasSorteadas.has(epoca)) {
      const g = geracaoDaEpoca(epoca);
      const segredo = g !== null ? geracoes.get(g) : undefined;
      return segredo ? chaveDeEscopoDoDono(segredo, estado.espaco, escopo, epoca, fechado, arvore) : null;
    }
    const exata = daCaixa(escopo, epoca);
    if (exata) return exata;
    for (const de of fechado ? [] : ['caps', 'abertos']) {
      const k = daCaixa(de, epoca);
      const chave = k ? derivarChaveDeEscopo(k, escopo, arvore) : null;
      if (chave) return { espaco: estado.espaco, escopo, epoca, chave };
    }
    return null;
  };
}

/** Quem entrega (o dono, se não disser) e com que papel entra quem vai receber. */
export interface OpcoesDasChaves {
  /** A pessoa deste aparelho: o dono ou um administrador. */
  readonly eu?: string;
  /** O papel de quem recebe (o administrador recebe também os capítulos fechados). */
  readonly papel?: Papel;
}

/** As chaves de escopo atuais que dão acesso ao conjunto `escopos` (para colocar no link do convite ou entregar a um membro). */
export function chavesParaEscopos(
  estado: EstadoDosMembros,
  geracoes: ReadonlyMap<number, Uint8Array>,
  escopos: readonly string[],
  o: OpcoesDasChaves = {},
): ChaveDeEscopo[] {
  const emMaos = chavesEmMaos(estado, geracoes, o.eu);
  return escoposPedidos(estado, { papel: o.papel ?? 'leitor', escopos })
    .map(emMaos)
    .filter((k): k is ChaveDeEscopo => k !== null);
}

/** A declaração de caixa que vale de cada pessoa (a primeira, como a ponte manda). */
function declaracoesPorPessoa(declaracoes: readonly unknown[]): Map<string, unknown> {
  const porPessoa = new Map<string, unknown>();
  for (const x of declaracoes) {
    const d = conferirDeclaracaoDeCaixa(x);
    if (d && !porPessoa.has(d.pessoa)) porPessoa.set(d.pessoa, x);
  }
  return porPessoa;
}

/** Como uma época nova é aberta. */
export interface OpcoesDaEpoca {
  /** Quem abre: o dono (o padrão) ou um administrador, que sorteia as chaves e as entrega também ao dono e a si mesmo (B7). */
  readonly eu?: string;
  /** A árvore das chaves dela: 2 numa entrada com o campo `arvore` (a do administrador é sempre 2). */
  readonly arvore?: Arvore;
  /** A pessoa que sai nesta entrada. */
  readonly excluir?: string;
}

/**
 * As entregas de uma época global nova (`sai` ou `epoca`), respeitando os escopos e os capítulos fechados: `abertos` a quem
 * tem `*`, os fechados a quem os tem por nome, e tudo ao administrador. Aberta por um administrador, `abertos` e cada
 * fechado são sorteados aqui, e o dono e ele recebem os dois (senão o dono deixaria de ler a própria história).
 */
export function entregasParaEpocaGlobal(
  estado: EstadoDosMembros,
  declaracoes: readonly unknown[],
  geracoes: ReadonlyMap<number, Uint8Array>,
  epoca: number,
  o: OpcoesDaEpoca = {},
): EntregaV2[] {
  const dono = estado.dono.endereco;
  const doDono = (o.eu ?? dono) === dono;
  const arvore: Arvore = doDono ? (o.arvore ?? 1) : 2;
  const chaves = new Map<string, ChaveDeEscopo>();
  if (doDono) {
    const g = geracaoDaEpoca(epoca);
    const segredo = g !== null ? geracoes.get(g) : undefined;
    if (!segredo) return [];
    chaves.set('abertos', chaveDeEscopoDoDono(segredo, estado.espaco, 'abertos', epoca, false, arvore));
    for (const tag of estado.fechados) chaves.set(tag, chaveDeEscopoDoDono(segredo, estado.espaco, tag, epoca, true, arvore));
  } else {
    for (const escopo of ['abertos', ...estado.fechados]) chaves.set(escopo, sortearChaveDeEscopo(estado.espaco, escopo, epoca));
  }
  const chaveDe = (escopo: string): ChaveDeEscopo | null => {
    const ja = chaves.get(escopo);
    if (ja) return ja;
    const chave = derivarChaveDeEscopo(chaves.get('abertos')!, escopo, arvore);
    if (!chave) return null;
    const nova = { espaco: estado.espaco, escopo, epoca, chave };
    chaves.set(escopo, nova);
    return nova;
  };
  const saida: EntregaV2[] = [];
  const porPessoa = declaracoesPorPessoa(declaracoes);
  const entregar = (pessoa: string, escopos: readonly string[]) => {
    const d = porPessoa.get(pessoa);
    if (!d) return;
    for (const escopo of escopos) {
      const k = chaveDe(escopo);
      const en = k ? entregarEscopo(k, d) : null;
      if (en) saida.push(en);
    }
  };
  if (!doDono) entregar(dono, ['abertos', ...estado.fechados]);
  for (const [pessoa, m] of estado.membros) {
    if (pessoa === o.excluir || !m.escopos) continue;
    const admin = m.papel === 'admin';
    if (admin || m.escopos.includes('*')) {
      entregar(pessoa, ['abertos', ...[...estado.fechados].filter((tag) => admin || m.escopos!.includes(tag))]);
      continue;
    }
    const comCaps = arvore === 2 && m.escopos.includes('caps');
    entregar(
      pessoa,
      m.escopos.filter((e) => e === 'capa' || e === 'plan' || (e === 'caps' && comCaps) || (e.startsWith('cap:') && (!comCaps || estado.fechados.has(e)))),
    );
  }
  return saida;
}

/** Entrega a `pessoa` as chaves atuais de uma lista de escopos (`papel`, `mudarEscopos`); as que já foram entregues não vão de novo. */
export function entregasParaEscopos(
  estado: EstadoDosMembros,
  declaracoes: readonly unknown[],
  geracoes: ReadonlyMap<number, Uint8Array>,
  pessoa: string,
  escopos: readonly string[],
  o: OpcoesDasChaves = {},
): EntregaV2[] {
  const d = declaracoesPorPessoa(declaracoes).get(pessoa);
  if (!d) return [];
  const papel = o.papel ?? estado.membros.get(pessoa)?.papel ?? 'leitor';
  return chavesParaEscopos(estado, geracoes, escopos, { ...o, papel })
    .filter((k) => !estado.entregas.some((en) => en.para === pessoa && en.escopo === k.escopo && en.epoca === k.epoca))
    .map((k) => entregarEscopo(k, d))
    .filter((en): en is EntregaV2 => en !== null);
}

/** Só o que falta a um membro (`escoposFaltando`) e que `eu` tem como entregar; vazio = nada a escrever. */
export function entregasQueFaltam(
  estado: EstadoDosMembros,
  declaracoes: readonly unknown[],
  geracoes: ReadonlyMap<number, Uint8Array>,
  pessoa: string,
  eu: string = estado.dono.endereco,
): EntregaV2[] {
  const faltam = escoposFaltando(estado, pessoa);
  const d = faltam.length > 0 ? declaracoesPorPessoa(declaracoes).get(pessoa) : undefined;
  if (!d) return [];
  const emMaos = chavesEmMaos(estado, geracoes, eu);
  return faltam
    .map(emMaos)
    .map((k) => (k ? entregarEscopo(k, d) : null))
    .filter((en): en is EntregaV2 => en !== null);
}

/**
 * Entrega a chave de um capítulo numa época nova só dele (`escopo`, fechar ou abrir) a quem pode lê-lo depois da entrada.
 * Aberta por um administrador (B7), a chave é sorteada e vai também ao dono.
 */
export function entregasParaCapitulo(
  estado: EstadoDosMembros,
  declaracoes: readonly unknown[],
  geracoes: ReadonlyMap<number, Uint8Array>,
  escopoCap: string,
  fechado: boolean,
  epoca: number,
  o: Omit<OpcoesDaEpoca, 'excluir'> = {},
): EntregaV2[] {
  const dono = estado.dono.endereco;
  const doDono = (o.eu ?? dono) === dono;
  const g = geracaoDaEpoca(epoca);
  const segredo = g !== null ? geracoes.get(g) : undefined;
  if (doDono && !segredo) return [];
  const chave = doDono
    ? chaveDeEscopoDoDono(segredo!, estado.espaco, escopoCap, epoca, fechado, o.arvore ?? 1)
    : sortearChaveDeEscopo(estado.espaco, escopoCap, epoca);
  const fechados = new Set(estado.fechados);
  if (fechado) fechados.add(escopoCap);
  else fechados.delete(escopoCap);
  const quem = doDono ? [] : [dono];
  for (const [pessoa, m] of estado.membros) {
    if (m.papel === 'admin' || (m.escopos && temAcessoAoEscopo(escopoCap, m.escopos, fechados))) quem.push(pessoa);
  }
  const porPessoa = declaracoesPorPessoa(declaracoes);
  return quem
    .map((pessoa) => (porPessoa.has(pessoa) ? entregarEscopo(chave, porPessoa.get(pessoa)) : null))
    .filter((en): en is EntregaV2 => en !== null);
}

/**
 * Extrai o fragmento de convite (aceita `#2~...`, `2~...` ou URL inteira com `#2~...`). O código para colar (RA-4/B3) é o
 * próprio fragmento; um código comprido que chega quebrado em linhas (num e-mail, numa mensagem) volta inteiro: o convite
 * não tem espaço nenhum, então todo espaço e toda quebra de linha saem.
 */
export function extrairFragmentoConvite(texto: string): string {
  const limpo = texto.replace(/\s+/g, '');
  const i = limpo.indexOf('#');
  return i >= 0 ? limpo.slice(i + 1) : limpo;
}

export function publicasDe(pessoa: ChavesPublicasJson | null): ChavesPublicasJson | null {
  return pessoa;
}

export interface FonteDeAlteracoesDoc {
  readonly tipo: Exclude<AlteracaoDaHistoria['tipo'], 'membros'>;
  readonly doc: string;
  readonly itemId: string | null;
  readonly titulo: string;
  readonly registros: readonly RegistroDeDoc[];
}

/** Uma exclusão ou uma restauração (AP-5), já lida do ciclo: uma por gesto, e não uma por documento. */
export interface EventoDoCiclo {
  readonly id: string;
  readonly acao: 'apagar' | 'restaurar';
  readonly tipo: 'capitulo' | 'cena';
  readonly doc: string;
  readonly itemId: string | null;
  readonly titulo: string;
  readonly aparelho: string;
  readonly quando: number;
}

/**
 * Agrupa registros assinados do armazém local (apenas documentos visíveis) e entradas da lista de membros em janelas
 * de 30 minutos por pessoa + documento, do mais recente ao mais antigo.
 *
 * De quem é cada registro (RA-2/B1): o aparelho que o assinou, pelos certificados da lista e, para os aparelhos da
 * própria pessoa (`eu`), pelo porteiro da conta, que sabe do aparelho novo antes da lista. Um aparelho que nenhum dos
 * dois conhece fica como `desconhecido` (com `pessoa` vazia), um grupo por aparelho; nunca vira o dono.
 *
 * Os envelopes do ciclo de vida (AP-5) não contam como mudança de texto: apagar e restaurar vêm em `ciclo`, uma linha cada.
 */
export function agruparAlteracoes(o: {
  readonly docs: readonly FonteDeAlteracoesDoc[];
  readonly ciclo?: readonly EventoDoCiclo[];
  readonly registro: readonly unknown[];
  readonly aparelhos: readonly { readonly certificado: unknown }[];
  readonly nomes: Readonly<Record<string, string>>;
  /** A pessoa deste aparelho. */
  readonly eu: string;
  /** O porteiro da conta: os aparelhos da própria pessoa. */
  readonly conta: Porteiro;
  /** A lista de agora: diz quem é outro comentador ou leitor (sem o nome, DEC-P097) e quem cuida da história. */
  readonly estado?: EstadoDosMembros | null;
}): AlteracaoDaHistoria[] {
  const estado = o.estado ?? null;
  // fechar e abrir capítulo só interessa a quem cuida; aos outros, contaria que existe um capítulo que não veem (B7)
  const cuido = !estado || cuidaDaLista(estado, o.eu);
  const comNome = (pessoa: string) =>
    escondeONome(estado, o.eu, pessoa) ? { nome: '', comentador: true as const } : { nome: o.nomes[pessoa] ?? '' };
  const aparelhoParaPessoa = new Map<string, string>();
  const registrarCert = (cert: unknown) => {
    const c = conferirCertificado(cert);
    if (c.ok) aparelhoParaPessoa.set(c.aparelho, c.pessoa);
  };
  for (const a of o.aparelhos) registrarCert(a.certificado);
  /** A pessoa do aparelho, ou `null` se nem a lista nem o porteiro da conta o conhecem. */
  const pessoaDe = (aparelho: string): string | null => {
    const daLista = aparelhoParaPessoa.get(aparelho);
    if (daLista) return daLista;
    const c = o.conta.aparelho(aparelho);
    return c.ok && c.pessoa === o.eu ? o.eu : null;
  };
  const eventosMembros: AlteracaoDaHistoria[] = [];
  for (const raw of o.registro) {
    const l = lerEntrada(raw);
    if (!l.ok) continue;
    registrarCert(l.e.certificado);
    if (l.e.acao === 'escopo' && !cuido) continue;
    eventosMembros.push({
      id: `membros:${l.e.n}`,
      tipo: 'membros',
      doc: l.e.espaco,
      itemId: null,
      titulo: '',
      pessoa: l.autor,
      ...comNome(l.autor),
      acao: l.e.acao,
      inicio: l.e.quando,
      fim: l.e.quando,
      envelopes: 1,
      bytes: 0,
    });
  }

  const saida: AlteracaoDaHistoria[] = [...eventosMembros];
  for (const c of o.ciclo ?? []) {
    const pessoa = pessoaDe(c.aparelho);
    saida.push({
      id: c.id,
      tipo: c.tipo,
      doc: c.doc,
      itemId: c.itemId,
      titulo: c.titulo,
      pessoa: pessoa ?? '',
      ...(pessoa === null ? { nome: '', desconhecido: true as const } : comNome(pessoa)),
      acao: c.acao,
      inicio: c.quando,
      fim: c.quando,
      envelopes: 1,
      bytes: 0,
    });
  }
  for (const d of o.docs) {
    const ordenados = d.registros.filter((r) => !ehDoCiclo(r.tipo) && r.bytes.length > 0).sort((a, b) => a.recebido - b.recebido || a.seq - b.seq);
    let atual: {
      /** A pessoa ou, para o aparelho desconhecido, `?<aparelho>` (um grupo por aparelho). */
      chave: string;
      pessoa: string | null;
      inicio: number;
      fim: number;
      envelopes: number;
      bytes: number;
      seqInicio: number;
    } | null = null;
    const fechar = () => {
      if (!atual) return;
      saida.push({
        id: `${d.doc}:${atual.chave}:${atual.inicio}:${atual.seqInicio}`,
        tipo: d.tipo,
        doc: d.doc,
        itemId: d.itemId,
        titulo: d.titulo,
        pessoa: atual.pessoa ?? '',
        ...(atual.pessoa === null ? { nome: '', desconhecido: true as const } : comNome(atual.pessoa)),
        inicio: atual.inicio,
        fim: atual.fim,
        envelopes: atual.envelopes,
        bytes: atual.bytes,
      });
      atual = null;
    };
    for (const r of ordenados) {
      const pessoa = pessoaDe(r.aparelho);
      const chave = pessoa ?? `?${r.aparelho}`;
      if (atual && atual.chave === chave && r.recebido - atual.fim <= JANELA_ALTERACOES_MS) {
        atual.fim = Math.max(atual.fim, r.recebido);
        atual.envelopes += 1;
        atual.bytes += r.bytes.length;
      } else {
        fechar();
        atual = {
          chave,
          pessoa,
          inicio: r.recebido,
          fim: r.recebido,
          envelopes: 1,
          bytes: r.bytes.length,
          seqInicio: r.seq,
        };
      }
    }
    fechar();
  }

  return saida.sort((a, b) => b.fim - a.fim || (a.id < b.id ? -1 : 1));
}
