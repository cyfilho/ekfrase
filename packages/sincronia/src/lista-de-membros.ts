// SPDX-License-Identifier: MPL-2.0

/**
 * A LISTA DE MEMBROS NO APP (AP-7; era igual no Maker e no Writer): o que a ponte responde sobre a lista de um espaço, por
 * onde o app a lê e escreve (`PonteDosMembros`; no navegador, o `membrosPelaPonte` do `@ekfrase/interface`) e o PORTEIRO de um
 * espaço que pode ter outras pessoas. As regras da lista em si são do `membros.ts`.
 */
import { PorteiroDoEspaco, type EntradaDeMembros } from './membros.ts';
import type { AparelhoDoPorteiro, Papel, Porteiro } from './porteiro.ts';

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

/** As rotas da lista de membros (no navegador, a ponte; no teste, a memória). */
export interface PonteDosMembros {
  /** A lista; `'fora'` = esta conta não é membro (ou o espaço ainda não existe lá); `null` = sem resposta. */
  listar(espaco: string): Promise<ListaDaPonte | 'fora' | null>;
  /** A entrada seguinte; o erro é o código da ponte (`ordem`: outro escreveu antes; `rede`: sem resposta). */
  escrever(espaco: string, entrada: EntradaDeMembros): Promise<{ readonly ok: true } | { readonly ok: false; readonly erro: string }>;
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

  // sem estes quatro, a base só veria o papel de agora: quem já foi editor ficaria sem a cópia, e na lista `v: 1` um editor
  // encerraria o documento da dona
  papelNoEspaco(pessoa: string, epoca?: number): Papel | null {
    return this.espaco.papelNoEspaco(pessoa, epoca);
  }

  jaEscreveu(pessoa: string): boolean {
    return this.espaco.jaEscreveu(pessoa);
  }

  soADonaApaga(): boolean {
    return this.espaco.soADonaApaga();
  }

  pessoaDoAparelho(endereco: string): string | null {
    const p = this.espaco.pessoaDoAparelho(endereco);
    if (p !== null) return p;
    return this.#souDaLista() && this.#conta.pessoaDoAparelho?.(endereco) === this.#eu ? this.#eu : null;
  }
}
