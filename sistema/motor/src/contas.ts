// SPDX-License-Identifier: MPL-2.0

/**
 * AS CONTAS DOS APPS (D5), sem Electron: os cookies de cada app (menos o Writer, que guarda os dele no cofre da pasta dos
 * textos) e o último e-mail que entrou, num arquivo só, cifrado pelo sistema (o `safeStorage`: a conta do Windows, o
 * chaveiro no Linux). Cada app tem os seus cookies, porque cada app é um aparelho da conta (as chaves moram na página dele)
 * e a sessão do servidor é de um aparelho só: com os cookies juntos, sair de um app derrubaria os outros.
 *
 * Num computador sem cifra do sistema (um Linux sem chaveiro), nada vai ao disco: a pessoa entra de novo a cada vez que o
 * Desktop abre.
 */
import { readFileSync, rmSync } from 'node:fs';
import { gravarInteiro } from '../../writer-os/casca/src/motor/pastas.ts';

/** A cifra do sistema (o `safeStorage` do Electron). */
export interface CifraDoSistema {
  pode(): boolean;
  cifrar(texto: string): Uint8Array;
  decifrar(dado: Uint8Array): string;
}

interface Guardado {
  /** por app: o mapa de cookies por origem (o JSON do `cookies.ts` da casca) */
  cookies: Record<string, string>;
  /** por origem do servidor: o último e-mail que entrou */
  emails: Record<string, string>;
}

const textos = (x: unknown): Record<string, string> =>
  Object.fromEntries(x && typeof x === 'object' && !Array.isArray(x) ? Object.entries(x).filter((e): e is [string, string] => typeof e[1] === 'string') : []);

/** Um e-mail do tamanho e do jeito de um e-mail (o que a página manda guardar para preencher nos outros apps). */
const EMAIL = /^[^\s@<>"]{1,64}@[^\s@<>"]{1,190}$/;

export class ContasDosApps {
  readonly #arquivo: string;
  readonly #cifra: CifraDoSistema;
  #g: Guardado | null = null;

  constructor(arquivo: string, cifra: CifraDoSistema) {
    this.#arquivo = arquivo;
    this.#cifra = cifra;
  }

  #ler(): Guardado {
    if (this.#g) return this.#g;
    this.#g = { cookies: {}, emails: {} };
    try {
      if (this.#cifra.pode()) {
        const j = JSON.parse(this.#cifra.decifrar(readFileSync(this.#arquivo))) as { cookies?: unknown; emails?: unknown };
        this.#g = { cookies: textos(j.cookies), emails: textos(j.emails) };
      }
    } catch {
      // não existe, ou é de outra conta do computador: começa vazio
    }
    return this.#g;
  }

  #gravar(): void {
    const g = this.#ler();
    try {
      if (!Object.keys(g.cookies).length && !Object.keys(g.emails).length) return rmSync(this.#arquivo, { force: true });
      if (!this.#cifra.pode()) return;
      gravarInteiro(this.#arquivo, this.#cifra.cifrar(JSON.stringify({ v: 1, ...g })));
    } catch {
      // o disco não deixou: a conta vale até o Desktop fechar
    }
  }

  cookies(app: string): string | null {
    return this.#ler().cookies[app] ?? null;
  }

  guardarCookies(app: string, json: string | null): void {
    const g = this.#ler();
    if (json === null || json === '{}') delete g.cookies[app];
    else g.cookies[app] = json;
    this.#gravar();
  }

  /** O e-mail da última conta que entrou neste servidor, ou ''. */
  email(origem: string): string {
    return this.#ler().emails[origem] ?? '';
  }

  lembrarEmail(origem: string, email: unknown): void {
    const g = this.#ler();
    if (email === null) delete g.emails[origem];
    else if (typeof email === 'string' && EMAIL.test(email)) g.emails[origem] = email;
    else return;
    this.#gravar();
  }
}
