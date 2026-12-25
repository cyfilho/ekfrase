// SPDX-License-Identifier: AGPL-3.0-or-later

/**
 * O Servidor Ekfrase: atende `/api/v1/…` com o mesmo protocolo da ponte (`docs/ARQUITETURA.md` §11.9). Quem chama escolhe o
 * endereço em que ele escuta; sem escolher, só este computador o alcança.
 */
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { Banco } from './banco.ts';
import { codigoDoServidor, trocarCodigo } from './codigo.ts';
import * as conta from './conta.ts';
import { lerCookies, lerCorpo, Recusa, type Corpo } from './http.ts';
import { Sessao, Sessoes } from './sessao.ts';

export const VERSAO = '0.1.0';
/** A mesma `VERSAO_PROTOCOLO` do `packages/writer-nucleo` (o teste confere). */
export const VERSAO_PROTOCOLO = 1;
const PREFIXO = '/api/v1/';
const CORPO_MAXIMO = 256 * 1024;

export interface Opcoes {
  /** O arquivo do banco. */
  readonly arquivo: string;
  /** O nome que os apps mostram. */
  readonly nome: string;
  readonly sessoes?: Sessoes;
  /** Um erro inesperado (o cliente só vê `servidor`). */
  readonly aoErrar?: (e: unknown, rota: string) => void;
}

export interface Servidor {
  /** Começa a escutar; devolve o endereço. `porta` 0 = uma livre. */
  ligar(porta: number, endereco?: string): Promise<{ readonly endereco: string; readonly porta: number }>;
  desligar(): Promise<void>;
  /** O código que se passa a quem vai criar conta. */
  codigo(): string;
  trocarCodigo(): string;
}

type RotaAberta = (o: Opcoes) => Corpo;
type RotaComSessao = (p: conta.Pedido) => Corpo;

/** As que não abrem sessão nem mandam cookie: servem para outro programa conferir o servidor. */
const ABERTAS: ReadonlyMap<string, RotaAberta> = new Map<string, RotaAberta>([
  ['GET saude', () => ({ versao: VERSAO, sodium: true })],
  // `nucleo` e `migracao` ficam desligados até ele guardar documentos (X13-3 e X13-4): o Writer não passa para cá antes
  ['GET escrita/servidor', (o) => ({ nome: o.nome, versaoProtocolo: VERSAO_PROTOCOLO, aceitaCadastro: true, nucleo: false, migracao: 0 })],
]);

/** Todo POST daqui exige o token CSRF. */
const COM_SESSAO: ReadonlyMap<string, RotaComSessao> = new Map<string, RotaComSessao>([
  ['GET conta/eu', conta.eu],
  ['POST conta/parametros', conta.parametros],
  ['POST conta/criar', conta.criar],
  ['POST conta/entrar', conta.entrar],
  ['POST conta/sair', conta.sair],
]);

function rotaDo(req: IncomingMessage): string {
  const caminho = (req.url ?? '').split('?', 1)[0]!;
  return caminho.startsWith(PREFIXO) ? `${req.method} ${caminho.slice(PREFIXO.length).replace(/\/$/, '')}` : '';
}

function responder(res: ServerResponse, status: number, corpo: Corpo, cookies: readonly string[] = [], fechar = false): void {
  if (res.headersSent || res.destroyed) return;
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    ...(cookies.length > 0 ? { 'Set-Cookie': [...cookies] } : {}),
    ...(fechar ? { Connection: 'close' } : {}),
  });
  res.end(JSON.stringify(corpo));
}

export function criarServidor(o: Opcoes): Servidor {
  const b = new Banco(o.arquivo);
  const sessoes = o.sessoes ?? new Sessoes();
  const aoErrar = o.aoErrar ?? ((e, rota) => console.error(`[ekfrase-servidor] ${rota}:`, e));

  async function atender(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const rota = rotaDo(req);
    let sessao: Sessao | null = null;
    try {
      const aberta = ABERTAS.get(rota);
      if (aberta) return responder(res, 200, { ok: true, ...aberta(o) });
      const comSessao = COM_SESSAO.get(rota);
      if (!comSessao) throw new Recusa('rota', 404);
      const corpo = req.method === 'POST' ? await lerCorpo(req, CORPO_MAXIMO) : {};
      // daqui até a resposta nada espera: a rota inteira roda sem outro pedido no meio
      sessao = new Sessao(b, sessoes, lerCookies(req.headers.cookie));
      if (req.method === 'POST') sessao.exigirCsrf(req.headers['x-csrf-token']);
      const dados = comSessao({ b, s: sessao, corpo, ip: req.socket.remoteAddress ?? '' });
      responder(res, 200, { ok: true, ...dados }, sessao.cabecalhos());
    } catch (e) {
      const cookies = sessao?.cabecalhos() ?? [];
      if (e instanceof Recusa) return responder(res, e.status, { ok: false, erro: e.erro, ...e.extra }, cookies, e.status === 413);
      if (req.destroyed && !req.complete) return; // quem pediu foi embora no meio
      aoErrar(e, rota);
      responder(res, 500, { ok: false, erro: 'servidor' }, cookies);
    }
  }

  const http = createServer((req, res) => void atender(req, res));

  return {
    ligar: (porta, endereco = '127.0.0.1') =>
      new Promise((ok, falhou) => {
        http.once('error', falhou);
        http.listen(porta, endereco, () => {
          http.off('error', falhou);
          const a = http.address() as AddressInfo;
          ok({ endereco: a.address, porta: a.port });
        });
      }),
    desligar: async () => {
      if (http.listening) {
        await new Promise<void>((ok) => {
          http.close(() => ok());
          http.closeIdleConnections();
          setTimeout(() => http.closeAllConnections(), 2000).unref();
        });
      }
      b.fechar();
    },
    codigo: () => codigoDoServidor(b),
    trocarCodigo: () => trocarCodigo(b),
  };
}
