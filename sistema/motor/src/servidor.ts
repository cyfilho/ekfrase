// SPDX-License-Identifier: MPL-2.0

/**
 * O SERVIDOR DO DESKTOP (D5; docs/ARQUITETURA.md §11.8), sem Electron: um só para todos os apps, o ekfrase.com até a pessoa
 * escolher outro. Fica em `<userData>/motor/servidor.json`. Na primeira vez, vale a escolha que a pessoa já tinha feito no
 * Writer (o `casca.json` dele). Só entra aqui um endereço que já respondeu como servidor Ekfrase nesta sessão (`conferido`), e
 * nenhum endereço novo é procurado sem a pessoa autorizar numa pergunta do próprio Desktop (`autorizada`): a página sozinha não
 * manda os apps a um servidor qualquer, nem usa a conferência para mandar dados para fora.
 */
import { existsSync, readFileSync } from 'node:fs';
import { baseDoServidor } from '@ekfrase/writer-nucleo';
import { gravarInteiro } from '../../writer-os/casca/src/motor/pastas.ts';
import { destinoDaApi } from '../../writer-os/casca/src/motor/destino.ts';

export const SERVIDOR_PADRAO = 'https://ekfrase.com/api/v1/';

/**
 * O endereço de um pedido da página ao `/api/`, ou `null` se ele sairia da API do servidor. A página escolhe o caminho, e
 * `..`, uma barra invertida ou um endereço inteiro levariam a outro lugar do mesmo servidor (ou a outro servidor).
 */
export function destinoPermitido(caminhoDaApi: string, base: string): string | null {
  try {
    const d = destinoDaApi(caminhoDaApi, base);
    return d.startsWith(base) ? d : null;
  } catch {
    return null;
  }
}

/**
 * A resposta do servidor, para a página: um dado, nunca uma página nem um script. O endereço dela é do próprio app
 * (`app://<id>/api/…`), e sem isto um texto do servidor poderia ser carregado como parte dele.
 */
export function respostaDaApi(r: Response): Response {
  if (r.type === 'error') return r;
  r.headers.set('x-content-type-options', 'nosniff');
  r.headers.set('content-security-policy', "default-src 'none'; sandbox");
  return r;
}

/** Um endereço http de outro computador: a sessão viaja sem cifra. */
export const semCifraNoCaminho = (origem: string): boolean => origem.startsWith('http://') && !/^http:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/.test(origem);

export class ServidorDoDesktop {
  readonly #arquivo: string;
  readonly padrao: string;
  readonly #conferidos = new Set<string>();
  readonly #autorizadas = new Set<string>();
  #base: string;

  /** `herdar`: o servidor que o Writer lembrava (só se este arquivo ainda não existe). */
  constructor(o: { arquivo: string; padrao: string; herdar: () => string | null }) {
    this.#arquivo = o.arquivo;
    this.padrao = o.padrao;
    if (existsSync(o.arquivo)) {
      this.#base = this.#ler() ?? o.padrao;
      return;
    }
    this.#base = baseDoServidor(o.herdar() ?? '') ?? o.padrao;
    // disco cheio ou só de leitura: vale nesta sessão, e a próxima herda de novo
    try {
      this.#gravar(this.#base);
    } catch {
      /* sem gravar */
    }
  }

  #ler(): string | null {
    try {
      const j = JSON.parse(readFileSync(this.#arquivo, 'utf8')) as { servidor?: unknown };
      return typeof j.servidor === 'string' ? baseDoServidor(j.servidor) : null;
    } catch {
      return null;
    }
  }

  #gravar(base: string): void {
    gravarInteiro(this.#arquivo, `${JSON.stringify({ v: 1, servidor: base === this.padrao ? null : base }, null, 2)}\n`);
  }

  /** A base da API de agora (`https://ekfrase.com/api/v1/`). */
  get base(): string {
    return this.#base;
  }

  /**
   * A pessoa já deixou o Desktop falar com esta origem, para isto? (O padrão e o servidor de agora não precisam de pergunta.) Deixar para a
   * rede não vale para a conta: a pergunta é outra, porque ali vão a senha e a sessão.
   */
  autorizada(origem: string, para: 'conta' | 'rede' = 'conta'): boolean {
    return this.#autorizadas.has(origem) || (para === 'rede' && this.#autorizadas.has(`rede ${origem}`)) || origem === new URL(this.padrao).origin || origem === new URL(this.#base).origin;
  }

  autorizar(origem: string, para: 'conta' | 'rede' = 'conta'): void {
    this.#autorizadas.add(para === 'rede' ? `rede ${origem}` : origem);
  }

  /** Este endereço respondeu como servidor Ekfrase: pode ser escolhido. */
  conferido(base: string): void {
    this.#conferidos.add(base);
  }

  /** A base que a página pode escolher (`null` = o padrão), ou `null` se o endereço não foi conferido. */
  escolhivel(pedida: unknown): string | null {
    if (pedida === null) return this.padrao;
    const b = typeof pedida === 'string' ? baseDoServidor(pedida) : null;
    return b && (b === this.padrao || b === this.#base || this.#conferidos.has(b)) ? b : null;
  }

  /** Grava antes de valer: se o disco não deixar, lança, e o servidor de antes continua. */
  usar(base: string): void {
    this.#gravar(base);
    this.#base = base;
  }
}
