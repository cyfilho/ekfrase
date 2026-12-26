// SPDX-License-Identifier: MPL-2.0

/**
 * O PORTEIRO (ARQUITETURA §6.3): quem pode mudar um documento. O Yjs sozinho não tem permissão nenhuma; ela vem daqui.
 * Todo aparelho confere, antes de aplicar uma mudança, que o envelope veio de um aparelho apresentado por uma pessoa
 * (o certificado do `packages/identidade`), que esse aparelho não foi revogado e que a pessoa tem um papel que escreve.
 *
 * O `PorteiroSimples` guarda os certificados, as revogações e os papéis que o app lhe passa. A lista de membros
 * assinada dos Espaços (que só cresce, §6.3) vem depois e implementa a mesma interface.
 */
import { conferirCertificado, conferirRevogacao, type ChavesPublicas } from '@ekfrase/identidade';
import { ehDocDoEspaco, type TipoDoCiclo } from './envelope.ts';
import type { Limite } from './marco.ts';

/**
 * Os papéis. O `admin` (o Administrador, B7) só existe na lista `v: 2`: cuida da história inteira como o dono, menos
 * do próprio dono e dos outros administradores (`docs/protocolo/membros/README.md` §6.7).
 */
export const PAPEIS = ['dono', 'admin', 'escritor', 'editor', 'comentador', 'leitor'] as const;
export type Papel = (typeof PAPEIS)[number];

/**
 * Os papéis que mudam o documento por padrão. O comentador só escreve em documentos abertos com
 * `papeisQueEscrevem: PAPEIS_QUE_COMENTAM` (`comentarios` e `conversa`, X9), nunca no texto da cena. Na `v: 2`, o
 * porteiro devolve `escritor` para o `editor` antigo (B7): o `editor` daqui é o do Maker.
 */
export const PAPEIS_QUE_ESCREVEM: ReadonlySet<Papel> = new Set<Papel>(['dono', 'admin', 'escritor', 'editor']);

/** Os papéis que comentam (documentos `comentarios` e `conversa`, X9): o comentador escreve ali, nunca no texto. */
export const PAPEIS_QUE_COMENTAM: ReadonlySet<Papel> = new Set<Papel>(['dono', 'admin', 'editor', 'escritor', 'comentador']);

/**
 * Os papéis que fazem BASE (R2e A4): a base diz "o documento inteiro é isto", então só quem cuida do documento a faz. O
 * escritor manda mudanças. No espaço de uma pessoa só, ela é a dona. Na `v: 2`, o dono e o administrador (o `editor`
 * antigo vale como escritor, B7).
 */
export const PAPEIS_QUE_FAZEM_BASE: ReadonlySet<Papel> = new Set<Papel>(['dono', 'admin', 'editor']);

/** Dois certificados dizendo que o mesmo aparelho é de pessoas diferentes: ficou o primeiro (R2e M4). */
export interface ConflitoDeAparelho {
  readonly aparelho: string;
  /** A pessoa que ficou. */
  readonly pessoa: string;
  /** A que um certificado de fora tentou pôr no lugar. */
  readonly outra: string;
}

export type AparelhoDoPorteiro =
  | { readonly ok: true; readonly pessoa: string; readonly publicas: ChavesPublicas }
  | { readonly ok: false; readonly erro: 'desconhecido' | 'revogado' };

export interface Porteiro {
  /** O aparelho pelo endereço: de que pessoa é e com que chave assina, ou por que não vale. */
  aparelho(endereco: string): AparelhoDoPorteiro;
  /**
   * O papel da pessoa (endereço) no documento; `null` = não é membro. Com a `epoca` (a do envelope que chegou), o papel
   * que ela tinha quando aquela época valia: quem saiu de um espaço (X6b) continua valendo no que escreveu antes.
   */
  papel(pessoa: string, doc: string, epoca?: number): Papel | null;
  /**
   * O papel da pessoa no ESPAÇO, sem olhar documento nenhum (o coautor, que no documento do espaço só lê). Quem não o
   * tem (o `PorteiroSimples`) responde pelo `papel`.
   */
  papelNoEspaco?(pessoa: string, epoca?: number): Papel | null;
  /**
   * A pessoa já teve no espaço, agora ou antes, um dos `PAPEIS_QUE_ESCREVEM`? Quem já teve guarda a cópia do espaço apagado,
   * qualquer que seja o papel de agora (Alcy, 25/12/2026). Quem não o sabe responder conta só o papel de agora.
   */
  jaEscreveu?(pessoa: string): boolean;
  /** De que pessoa é (ou era) o aparelho, também o que já saiu da conta dela. Só diz quem foi: para valer, é o `aparelho`. */
  pessoaDoAparelho?(endereco: string): string | null;
  /**
   * Só a dona encerra e restaura também cada documento, e não só o espaço (`docs/protocolo/ciclo/` §3)? É assim na lista
   * `v: 1` (o Maker), em que o documento é o espaço todo: um editor que o encerrasse levaria o mundo da dona sem ela saber.
   */
  soADonaApaga?(): boolean;
  /** Até onde vale o que o aparelho desta pessoa escreveu no documento (o marco da saída, X13-6); `null` = sem limite. */
  limite?(pessoa: string, aparelho: string, doc: string): Limite | null;
  /** Há algum marco valendo agora? `false` poupa de olhar documento por documento. */
  temMarco?(): boolean;
}

/** O envelope do ciclo que se quer conferir (ou fazer). */
export interface PedidoDoCiclo {
  readonly tipo: TipoDoCiclo;
  readonly doc: string;
  readonly epoca?: number;
  /** A pessoa já tem envelope deste aparelho no documento (no envelope que chega: o `seq` dele é maior que 1). */
  readonly temEnvelope: boolean;
}

/**
 * A pessoa pode fazer este envelope do ciclo (`docs/protocolo/ciclo/` §3)?
 * - o fim e a volta de um documento: quem escreve nele. O comentador não apaga nem os comentários dele: `papeis` são os
 *   do documento, mas o papel tem de ser também um dos `PAPEIS_QUE_ESCREVEM`;
 * - o fim e a volta do espaço inteiro, e os do documento único de uma lista `v: 1` (`soADonaApaga`): só a pessoa dona;
 * - o ciente: quem escreve (no documento ou, no do espaço, em algum lugar dele) ou já tem envelope ali.
 */
export function podeNoCiclo(porteiro: Porteiro, pessoa: string, e: PedidoDoCiclo, papeis: ReadonlySet<Papel> = PAPEIS_QUE_ESCREVEM): boolean {
  const papel = porteiro.papel(pessoa, e.doc, e.epoca);
  if (papel === null) return false;
  const doEspaco = ehDocDoEspaco(e.doc);
  if (e.tipo === 'ciente') {
    const p = doEspaco ? (porteiro.papelNoEspaco?.(pessoa, e.epoca) ?? papel) : papel;
    return e.temEnvelope || (PAPEIS_QUE_ESCREVEM.has(p) && (doEspaco || papeis.has(p)));
  }
  return doEspaco || porteiro.soADonaApaga?.() ? papel === 'dono' : PAPEIS_QUE_ESCREVEM.has(papel) && papeis.has(papel);
}

export class PorteiroSimples implements Porteiro {
  readonly #aparelhos = new Map<string, { pessoa: string; publicas: ChavesPublicas; posse: boolean }>();
  /** `pessoa` → os aparelhos que ela revogou. */
  readonly #revogados = new Map<string, Set<string>>();
  /** `doc` → `pessoa` → papel (`*` vale para todo documento). */
  readonly #papeis = new Map<string, Map<string, Papel>>();
  /** Quem já teve um papel de escrever, mesmo que ele tenha mudado depois. */
  readonly #jaEscreveram = new Set<string>();
  readonly #conflitos: ConflitoDeAparelho[] = [];

  /**
   * Guarda o certificado de um aparelho; `false` se o certificado não vale ou se o aparelho já é de outra pessoa (R2e
   * M4: um endereço que já tem dono não troca de pessoa; fica o primeiro e o conflito vai para `conflitos()`). A única
   * troca aceita é a de um certificado sem a prova de posse (versão 1) por um com ela (versão 2): esse o próprio aparelho
   * assinou, e ninguém faz um assim para o aparelho de outro.
   */
  apresentar(certificado: unknown): boolean {
    const c = conferirCertificado(certificado);
    if (!c.ok) return false;
    const antes = this.#aparelhos.get(c.aparelho);
    if (antes && antes.pessoa !== c.pessoa && (antes.posse || !c.posse)) {
      if (!this.#conflitos.some((x) => x.aparelho === c.aparelho && x.outra === c.pessoa)) this.#conflitos.push({ aparelho: c.aparelho, pessoa: antes.pessoa, outra: c.pessoa });
      return false;
    }
    if (antes && antes.pessoa !== c.pessoa) this.#conflitos.push({ aparelho: c.aparelho, pessoa: c.pessoa, outra: antes.pessoa });
    if (!antes || !antes.posse || c.posse) this.#aparelhos.set(c.aparelho, { pessoa: c.pessoa, publicas: c.publicas, posse: c.posse });
    return true;
  }

  /** Os certificados recusados porque o aparelho já era de outra pessoa (a tela avisa). */
  conflitos(): readonly ConflitoDeAparelho[] {
    return [...this.#conflitos];
  }

  /** Guarda uma revogação assinada pela pessoa; `false` se não vale. */
  revogar(revogacao: unknown): boolean {
    const r = conferirRevogacao(revogacao);
    if (!r) return false;
    const s = this.#revogados.get(r.pessoa) ?? new Set<string>();
    s.add(r.aparelho);
    this.#revogados.set(r.pessoa, s);
    return true;
  }

  /** Dá um papel à pessoa num documento (ou em todos, com `doc` omitido); `null` tira. */
  definirPapel(pessoa: string, papel: Papel | null, doc = '*'): void {
    const m = this.#papeis.get(doc) ?? new Map<string, Papel>();
    if (papel === null) m.delete(pessoa);
    else m.set(pessoa, papel);
    this.#papeis.set(doc, m);
    if (papel !== null && PAPEIS_QUE_ESCREVEM.has(papel)) this.#jaEscreveram.add(pessoa);
  }

  jaEscreveu(pessoa: string): boolean {
    return this.#jaEscreveram.has(pessoa);
  }

  pessoaDoAparelho(endereco: string): string | null {
    return this.#aparelhos.get(endereco)?.pessoa ?? null;
  }

  aparelho(endereco: string): AparelhoDoPorteiro {
    const a = this.#aparelhos.get(endereco);
    if (!a) return { ok: false, erro: 'desconhecido' };
    if (this.#revogados.get(a.pessoa)?.has(endereco)) return { ok: false, erro: 'revogado' };
    return { ok: true, pessoa: a.pessoa, publicas: a.publicas };
  }

  papel(pessoa: string, doc: string): Papel | null {
    return this.#papeis.get(doc)?.get(pessoa) ?? this.#papeis.get('*')?.get(pessoa) ?? null;
  }
}

