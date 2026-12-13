// SPDX-License-Identifier: MPL-2.0

/**
 * MEMBROS, ESCOPOS E ALTERAÇÕES DA HISTÓRIA NO WRITER (X9-2; `docs/writer/PLANO.md` §15.1, §15.2, §15.5).
 * Usa o protocolo `v: 2` de `@ekfrase/sincronia` (`membros.ts`), mantendo as interfaces de ponte (`PonteDosMembros`,
 * `Guardado`) compatíveis com o Maker (`apps/maker/src/nucleo.ts`).
 */
import { conferirCertificado, conferirDeclaracaoDeCaixa, geracaoDaEpoca, type ChavesPublicasJson } from '@ekfrase/identidade';
import {
  chaveDeEscopoDoDono,
  entregarEscopo,
  epocaAtualDoEscopo,
  lerEntrada,
  PorteiroDoEspaco,
  type AparelhoDoPorteiro,
  type ChaveDeEscopo,
  type EntradaDeMembros,
  type EntregaV2,
  type EstadoDosMembros,
  type Papel,
  type Porteiro,
  type Registro as RegistroDeDoc,
} from '@ekfrase/sincronia';

/** Os dias que um convite pode valer. */
export const DIAS_DO_CONVITE = [1, 7] as const;

export type PapelDeConvite = 'editor' | 'escritor' | 'comentador' | 'leitor';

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
  readonly papel: Papel;
  readonly escopos: readonly string[] | null;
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
  /** O papel desta pessoa na história (`null` = não é mais membro). */
  readonly papel: Papel | null;
  /** Os escopos desta pessoa (`['*']` para o dono ou acesso amplo). */
  readonly escopos: readonly string[] | null;
  /** `true` quando esta pessoa tem acesso restrito (não vê tudo). */
  readonly acessoParcial: boolean;
  readonly compartilhada: boolean;
  readonly fora: boolean;
  /** O dono primeiro, depois os membros pela ordem de entrada. */
  readonly membros: readonly MembroDaHistoria[];
  readonly convites: readonly ConviteDaHistoria[];
  /** Escopos de capítulo atualmente marcados como fechados (`cap:<tag>`). */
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
}

export interface PreviaDoConvite {
  readonly doc: string;
  readonly espaco: string;
  readonly dono: string;
  readonly donoNome: string;
  readonly papel: Papel;
  readonly escopos: readonly string[];
  readonly jaMembro: boolean;
}

const ENDERECO = /^[0-9a-f]{32}$/;
/** Os escopos de um membro (RA-1/B4): só `*`, `capa`, `plan` e `cap:<tag>` (16 hex). */
const ESCOPO_LISTA = /^(?:\*|capa|plan|cap:[0-9a-f]{16})$/;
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
}

/** Remove duplicatas e garante `'capa'` quando a lista não contém `'*'`. */
export function normalizarEscopos(escopos: readonly string[]): string[] {
  const limpos: string[] = [];
  for (const s of escopos) {
    if (ESCOPO_LISTA.test(s) && !limpos.includes(s)) limpos.push(s);
  }
  if (!limpos.includes('*') && !limpos.includes('capa')) limpos.unshift('capa');
  return limpos;
}

/** Escopos padrão ao convidar segundo DEC-P089 #4 (`editor`/`escritor` amplo; `comentador`/`leitor` só capítulos abertos, sem `plan`). */
export function escoposPadrao(papel: PapelDeConvite, tagsAbertas: readonly string[]): string[] {
  if (papel === 'editor' || papel === 'escritor') return ['*'];
  return ['capa', ...tagsAbertas.map((t) => `cap:${t}`)];
}

/** As chaves de escopo atuais que dão acesso ao conjunto `escopos` (para colocar no link do convite ou entregar a um membro). */
export function chavesParaEscopos(
  estado: EstadoDosMembros,
  geracoes: ReadonlyMap<number, Uint8Array>,
  escopos: readonly string[],
): ChaveDeEscopo[] {
  const saida: ChaveDeEscopo[] = [];
  const pegar = (escopo: string, epoca: number, fechado: boolean) => {
    const g = geracaoDaEpoca(epoca);
    const segredo = g !== null ? geracoes.get(g) : undefined;
    if (!segredo) return;
    saida.push(chaveDeEscopoDoDono(segredo, estado.espaco, escopo, epoca, fechado));
  };
  if (escopos.includes('*')) {
    const eGlobal = epocaAtualDoEscopo(estado, 'abertos');
    pegar('abertos', eGlobal, false);
    for (const [tag, hist] of estado.epocasDeEscopo) {
      const ult = hist[hist.length - 1];
      if (!ult) continue;
      if (ult.fechado) {
        if (escopos.includes(tag)) pegar(tag, Math.max(eGlobal, ult.epoca), true);
      } else if (ult.epoca > eGlobal) {
        pegar(tag, ult.epoca, false);
      }
    }
    return saida;
  }
  for (const s of escopos) {
    if (s !== 'capa' && s !== 'plan' && !s.startsWith('cap:')) continue;
    pegar(s, epocaAtualDoEscopo(estado, s), estado.fechados.has(s));
  }
  return saida;
}

/** Monta todas as entregas `v: 2` numa nova época global (`sai` ou `epoca`) respeitando escopos e capítulos fechados. */
export function entregasParaEpocaGlobal(
  estado: EstadoDosMembros,
  declaracoes: readonly unknown[],
  geracoes: ReadonlyMap<number, Uint8Array>,
  epoca: number,
  excluirPessoa?: string,
): EntregaV2[] {
  const g = geracaoDaEpoca(epoca);
  const segredo = g !== null ? geracoes.get(g) : undefined;
  if (!segredo) return [];
  const saida: EntregaV2[] = [];
  const entregar = (escopo: string, fechado: boolean, decl: unknown) => {
    const en = entregarEscopo(chaveDeEscopoDoDono(segredo, estado.espaco, escopo, epoca, fechado), decl);
    if (en) saida.push(en);
  };
  const porPessoa = new Map<string, unknown>();
  for (const x of declaracoes) {
    const d = conferirDeclaracaoDeCaixa(x);
    if (d && !porPessoa.has(d.pessoa)) porPessoa.set(d.pessoa, x);
  }
  for (const [pessoa, m] of estado.membros) {
    if (pessoa === excluirPessoa || !m.escopos) continue;
    const d = porPessoa.get(pessoa);
    if (!d) continue;
    if (m.escopos.includes('*')) {
      entregar('abertos', false, d);
      for (const tag of estado.fechados) {
        if (m.escopos.includes(tag)) entregar(tag, true, d);
      }
    } else {
      for (const s of m.escopos) {
        if (s !== 'capa' && s !== 'plan' && !s.startsWith('cap:')) continue;
        entregar(s, estado.fechados.has(s), d);
      }
    }
  }
  return saida;
}

/** Entrega as chaves atuais para uma lista específica de escopos de um membro (`papel` / `mudarEscopos` / `#completar`). */
export function entregasParaEscopos(
  estado: EstadoDosMembros,
  declaracoes: readonly unknown[],
  geracoes: ReadonlyMap<number, Uint8Array>,
  pessoa: string,
  escopos: readonly string[],
): EntregaV2[] {
  const d = declaracoes.find((x) => conferirDeclaracaoDeCaixa(x)?.pessoa === pessoa);
  if (!d) return [];
  const saida: EntregaV2[] = [];
  for (const k of chavesParaEscopos(estado, geracoes, escopos)) {
    const en = entregarEscopo(k, d);
    if (en) saida.push(en);
  }
  return saida;
}

/** Entrega a chave de um único capítulo (`escopo` fechar/abrir) aos membros autorizados. */
export function entregasParaCapitulo(
  estado: EstadoDosMembros,
  declaracoes: readonly unknown[],
  segredo: Uint8Array,
  escopoCap: string,
  fechado: boolean,
  epoca: number,
): EntregaV2[] {
  const chave = chaveDeEscopoDoDono(segredo, estado.espaco, escopoCap, epoca, fechado);
  const saida: EntregaV2[] = [];
  const porPessoa = new Map<string, unknown>();
  for (const x of declaracoes) {
    const d = conferirDeclaracaoDeCaixa(x);
    if (d && !porPessoa.has(d.pessoa)) porPessoa.set(d.pessoa, x);
  }
  for (const [pessoa, m] of estado.membros) {
    if (!m.escopos) continue;
    const autorizado = fechado ? m.escopos.includes(escopoCap) : m.escopos.includes('*') || m.escopos.includes(escopoCap);
    if (!autorizado) continue;
    const d = porPessoa.get(pessoa);
    if (!d) continue;
    const en = entregarEscopo(chave, d);
    if (en) saida.push(en);
  }
  return saida;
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

/**
 * Agrupa registros assinados do armazém local (apenas documentos visíveis) e entradas da lista de membros em janelas
 * de 30 minutos por pessoa + documento, do mais recente ao mais antigo.
 *
 * De quem é cada registro (RA-2/B1): o aparelho que o assinou, pelos certificados da lista e, para os aparelhos da
 * própria pessoa (`eu`), pelo porteiro da conta, que sabe do aparelho novo antes da lista. Um aparelho que nenhum dos
 * dois conhece fica como `desconhecido` (com `pessoa` vazia), um grupo por aparelho; nunca vira o dono.
 */
export function agruparAlteracoes(o: {
  readonly docs: readonly FonteDeAlteracoesDoc[];
  readonly registro: readonly unknown[];
  readonly aparelhos: readonly { readonly certificado: unknown }[];
  readonly nomes: Readonly<Record<string, string>>;
  /** A pessoa deste aparelho. */
  readonly eu: string;
  /** O porteiro da conta: os aparelhos da própria pessoa. */
  readonly conta: Porteiro;
}): AlteracaoDaHistoria[] {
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
    eventosMembros.push({
      id: `membros:${l.e.n}`,
      tipo: 'membros',
      doc: l.e.espaco,
      itemId: null,
      titulo: '',
      pessoa: l.autor,
      nome: o.nomes[l.autor] ?? '',
      acao: l.e.acao,
      inicio: l.e.quando,
      fim: l.e.quando,
      envelopes: 1,
      bytes: 0,
    });
  }

  const saida: AlteracaoDaHistoria[] = [...eventosMembros];
  for (const d of o.docs) {
    const ordenados = [...d.registros].sort((a, b) => a.recebido - b.recebido || a.seq - b.seq);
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
        nome: atual.pessoa === null ? '' : (o.nomes[atual.pessoa] ?? ''),
        ...(atual.pessoa === null ? { desconhecido: true as const } : {}),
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
