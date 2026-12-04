// SPDX-License-Identifier: MPL-2.0

/**
 * Onde as chaves DESTE aparelho ficam no navegador (X2, `docs/ARQUITETURA.md` §5.6). Sem cifra nenhuma aqui: só ler,
 * gravar e apagar, para que o `ponte.ts` (que todo app importa) apague as chaves ao sair sem carregar o
 * `@ekfrase/identidade`. Quem cria e usa as chaves é o `chaves.ts`.
 *
 * `ekfrase.aparelho.<endereço da pessoa>` = {semente do aparelho, certificado, guardado, caixas por geração}.
 * **Nunca a semente da pessoa.** `ekfrase.aparelho-pendente.<endereço da pessoa>` = o mesmo, do aparelho novo enquanto a
 * ponte não respondeu (X8-2). `ekfrase.aparelho.atual` = o endereço da pessoa da conta que entrou aqui (para o
 * "Sair" saber o que apagar). `ekfrase.contas-com-chaves` = o SHA-256 dos e-mails que já entraram com chaves neste
 * navegador (um servidor não rebaixa o login deles para a senha em claro); só o hash, nunca o e-mail.
 */

export interface AparelhoGuardado {
  readonly v: 1;
  /** A semente do aparelho (32 bytes, base64url). */
  readonly semente: string;
  /** O certificado que a pessoa assinou para este aparelho (como foi à ponte). */
  readonly certificado: unknown;
  /** A cópia cifrada da semente da pessoa (a guarda fica só na ponte). */
  readonly guardado: unknown;
  /** As gerações da chave de caixa que este aparelho tem: geração → segredo (base64url). */
  readonly caixas: Readonly<Record<string, string>>;
}

/** O pedaço do `Storage` que usamos (no teste, um objeto em memória). */
export type Armazem = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

const PREFIXO = 'ekfrase.aparelho.';
const ATUAL = 'ekfrase.aparelho.atual';
const LEMBRADOS = 'ekfrase.contas-com-chaves';
const ENDERECO = /^[0-9a-f]{32}$/;

let armazem: Armazem | null | undefined;

/** Troca o armazém (o teste usa um em memória por "aparelho"); `null` = sem armazém. */
export function usarArmazem(a: Armazem | null): void {
  armazem = a;
}

function onde(): Armazem | null {
  if (armazem !== undefined) return armazem;
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null; // navegador que barra o armazenamento
  }
}

function ler(chave: string): string | null {
  try {
    return onde()?.getItem(chave) ?? null;
  } catch {
    return null;
  }
}

function gravar(chave: string, valor: string): boolean {
  try {
    const a = onde();
    if (!a) return false;
    a.setItem(chave, valor);
    return true;
  } catch {
    return false; // cheio ou barrado
  }
}

function tirar(chave: string): void {
  try {
    onde()?.removeItem(chave);
  } catch {
    // nada a fazer
  }
}

/** As chaves deste aparelho para a pessoa, ou `null`. Nunca lança com dado estragado. */
export function lerAparelho(pessoa: string): AparelhoGuardado | null {
  return ENDERECO.test(pessoa) ? lerGuardado(PREFIXO + pessoa) : null;
}

function lerGuardado(chave: string): AparelhoGuardado | null {
  const bruto = ler(chave);
  if (!bruto) return null;
  try {
    const j = JSON.parse(bruto) as Record<string, unknown>;
    const caixas = j['caixas'];
    if (j['v'] !== 1 || typeof j['semente'] !== 'string' || !caixas || typeof caixas !== 'object' || Array.isArray(caixas)) return null;
    const limpas: Record<string, string> = {};
    for (const [g, s] of Object.entries(caixas as Record<string, unknown>)) if (/^[1-9][0-9]{0,6}$/.test(g) && typeof s === 'string') limpas[g] = s;
    return { v: 1, semente: j['semente'], certificado: j['certificado'], guardado: j['guardado'], caixas: limpas };
  } catch {
    return null;
  }
}

export function gravarAparelho(pessoa: string, a: AparelhoGuardado): boolean {
  if (!ENDERECO.test(pessoa)) return false;
  const ok = gravar(PREFIXO + pessoa, JSON.stringify(a));
  if (ok) gravar(ATUAL, pessoa);
  return ok;
}

export function apagarAparelho(pessoa: string): void {
  if (!ENDERECO.test(pessoa)) return;
  tirar(PREFIXO + pessoa);
  if (ler(ATUAL) === pessoa) tirar(ATUAL);
}

const PENDENTE = 'ekfrase.aparelho-pendente.';

/**
 * O APARELHO NOVO A CAMINHO (X8-2): guardado à parte enquanto a ponte responde ao `chaves/aparelhos`. Se a página sair no
 * meio (o app navega logo depois de entrar), a ponte pode ter ligado a sessão a ele; o próximo `verChaves` o adota se a
 * ponte disser que a sessão é dele (senão, ele sai). Ninguém usa o pendente para os documentos.
 */
export function guardarPendente(pessoa: string, a: AparelhoGuardado): boolean {
  return ENDERECO.test(pessoa) && gravar(PENDENTE + pessoa, JSON.stringify(a));
}

export function lerPendente(pessoa: string): AparelhoGuardado | null {
  return ENDERECO.test(pessoa) ? lerGuardado(PENDENTE + pessoa) : null;
}

export function apagarPendente(pessoa: string): void {
  if (ENDERECO.test(pessoa)) tirar(PENDENTE + pessoa);
}

const LEMBRADO = 'ekfrase.chaves.lembradas';

/**
 * O último estado das chaves da conta neste aparelho (X8-2, `docs/writer/PLANO.md` §14.5): a conta, o endereço da pessoa,
 * se está trancado. **Nada secreto** (o cofre e os parâmetros da senha ficam de fora). Serve para o Writer abrir e
 * escrever sem rede; o "Sair" apaga.
 */
export function lembrarEstadoDasChaves(conta: number, estado: Readonly<Record<string, unknown>>): void {
  gravar(LEMBRADO, JSON.stringify({ v: 1, conta, ...estado }));
}

/** O estado lembrado, se é desta conta; senão `null`. */
export function estadoLembrado(conta: number): Readonly<Record<string, unknown>> | null {
  try {
    const j = JSON.parse(ler(LEMBRADO) ?? 'null') as Record<string, unknown> | null;
    return j && j['v'] === 1 && j['conta'] === conta ? j : null;
  } catch {
    return null;
  }
}

/** A pessoa da conta que entrou neste navegador (o "Sair" apaga as chaves dela). */
export function marcarPessoaAtual(pessoa: string): void {
  if (ENDERECO.test(pessoa)) gravar(ATUAL, pessoa);
}

/** O endereço da pessoa que entrou por último neste navegador (o aviso da senha redefinida, X2c-4), ou `null`. */
export function pessoaDesteAparelho(): string | null {
  const p = ler(ATUAL);
  return p && ENDERECO.test(p) ? p : null;
}

/**
 * Sair (ou excluir a conta): as chaves da pessoa que estava aqui somem do navegador, e com elas os documentos do núcleo
 * guardados aqui (X6: o banco `ekfrase-docs:<pessoa>` do `ArmazemIndexedDB`, com o estado em claro) e a lista dos
 * certificados. No computador da escola, nada fica; os documentos voltam da nuvem quando a pessoa entrar de novo.
 */
export function esquecerChavesDesteAparelho(): void {
  const p = ler(ATUAL);
  if (p && ENDERECO.test(p)) {
    tirar(PREFIXO + p);
    tirar(PENDENTE + p);
    tirar(`ekfrase.certificados.${p}`);
    try {
      globalThis.indexedDB?.deleteDatabase(`ekfrase-docs:${p}`);
    } catch {
      // sem IndexedDB: nada guardado
    }
  }
  tirar(ATUAL);
  tirar(LEMBRADO);
}

function lembrados(): string[] {
  try {
    const l = JSON.parse(ler(LEMBRADOS) ?? '[]') as unknown;
    return Array.isArray(l) ? l.filter((x): x is string => typeof x === 'string' && /^[0-9a-f]{64}$/.test(x)) : [];
  } catch {
    return [];
  }
}

/** Guarda que este e-mail já entrou com chaves (o hash dele; até 20). */
export function lembrarContaComChaves(hashDoEmail: string): void {
  const l = lembrados().filter((x) => x !== hashDoEmail);
  gravar(LEMBRADOS, JSON.stringify([hashDoEmail, ...l].slice(0, 20)));
}

export function contaComChavesLembrada(hashDoEmail: string): boolean {
  return lembrados().includes(hashDoEmail);
}
