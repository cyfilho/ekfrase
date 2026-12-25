// SPDX-License-Identifier: AGPL-3.0-or-later

/** O pedido e a resposta, no formato da ponte: JSON, `{ok:true, …}` ou `{ok:false, erro:'código'}`. */
import type { IncomingMessage } from 'node:http';

export type Corpo = Readonly<Record<string, unknown>>;

/** Para a rota com um erro do protocolo. O erro é um código curto: o texto para a pessoa sai dos idiomas do app. */
export class Recusa extends Error {
  readonly erro: string;
  readonly status: number;
  readonly extra: Corpo;
  constructor(erro: string, status = 400, extra: Corpo = {}) {
    super(erro);
    this.name = 'Recusa';
    this.erro = erro;
    this.status = status;
    this.extra = extra;
  }
}

/**
 * O corpo do pedido. JSON que não é objeto vira vazio, como na ponte; acima do limite, `grande`. Sem `guardar`, ele é lido e
 * jogado fora: responder antes de quem pede acabar de mandar cortaria a conexão, e a resposta se perderia.
 */
export function lerCorpo(req: IncomingMessage, limite: number, guardar = true): Promise<Corpo> {
  return new Promise((ok, falhou) => {
    const partes: Buffer[] = [];
    let tamanho = 0;
    const passou = () => {
      req.removeAllListeners('data');
      req.resume(); // o resto é jogado fora; a resposta fecha a conexão
      falhou(new Recusa('grande', 413, { limite_bytes: limite }));
    };
    if (Number(req.headers['content-length'] ?? 0) > limite) return passou();
    req.on('data', (p: Buffer) => {
      tamanho += p.length;
      if (tamanho > limite) passou();
      else if (guardar) partes.push(p);
    });
    req.on('error', falhou);
    req.on('end', () => {
      try {
        const j: unknown = JSON.parse(Buffer.concat(partes).toString('utf8'));
        ok(typeof j === 'object' && j !== null && !Array.isArray(j) ? (j as Corpo) : {});
      } catch {
        ok({});
      }
    });
  });
}

/** Um texto do corpo: aparado e cortado no máximo; o que não é texto vira vazio. */
export function texto(corpo: Corpo, campo: string, maximo = 500): string {
  const v = Object.hasOwn(corpo, campo) ? corpo[campo] : '';
  if (typeof v !== 'string') return '';
  const t = v.trim();
  return t.length <= maximo ? t : [...t].slice(0, maximo).join('');
}

export function lerCookies(cabecalho: string | undefined): ReadonlyMap<string, string> {
  const m = new Map<string, string>();
  for (const par of (cabecalho ?? '').split(';')) {
    const i = par.indexOf('=');
    if (i < 0) continue;
    const nome = par.slice(0, i).trim();
    if (m.has(nome)) continue;
    try {
      m.set(nome, decodeURIComponent(par.slice(i + 1).trim()));
    } catch {
      // um `%` malformado: o cookie não é nosso
    }
  }
  return m;
}

/** Um cookie nosso: a página não lê (HttpOnly) e outro site não manda (SameSite). `segundos` nulo = até fechar o navegador. */
export function escreverCookie(nome: string, valor: string, segundos: number | null): string {
  return `${nome}=${valor}; Path=/; HttpOnly; SameSite=Lax${segundos === null ? '' : `; Max-Age=${segundos}`}`;
}
