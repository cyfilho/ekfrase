// SPDX-License-Identifier: AGPL-3.0-or-later

/**
 * O Servidor Ekfrase: atende `/api/v1/…` com o mesmo protocolo da ponte (`docs/ARQUITETURA.md` §11.9). Quem chama escolhe o
 * endereço em que ele escuta; sem escolher, só este computador o alcança.
 */
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import type { AddressInfo, Socket } from 'node:net';
import type { CaminhoDoNo } from '@ekfrase/identidade';
import type { TemposDoFio } from '@ekfrase/transporte';
import { AoVivo, chaveDoServidor, type Atender, type AtenderNoBalcao, type Avisar } from './aovivo.ts';
import * as aparelhos from './aparelhos.ts';
import { Banco } from './banco.ts';
import * as cadastro from './cadastro.ts';
import * as caixas from './caixas.ts';
import * as chaves from './chaves.ts';
import { codigoDoServidor, trocarCodigo } from './codigo.ts';
import * as conta from './conta.ts';
import { Correio, type OpcoesDeEmail } from './correio.ts';
import * as documentos from './documentos.ts';
import { lerCookies, lerCorpo, Recusa, type Corpo } from './http.ts';
import * as inventario from './inventario.ts';
import * as membros from './membros.ts';
import { NoDoServidor } from './no.ts';
import * as passagem from './passagem.ts';
import { exigirConta, type Pedido, type PedidoDosDocs } from './pedido.ts';
import * as perfil from './perfil.ts';
import * as rede from './rede.ts';
import * as redefinir from './redefinir.ts';
import { SERVICOS } from './servicos.ts';
import { Sessao, Sessoes } from './sessao.ts';

export const VERSAO = '0.10.0';
/** A mesma `VERSAO_PROTOCOLO` do `packages/writer-nucleo` (o teste confere). */
export const VERSAO_PROTOCOLO = 1;
const PREFIXO = '/api/v1/';
const CORPO_MAXIMO = 256 * 1024;
/** O pacote de uma pessoa que já existe traz até 200 aparelhos e as declarações dela, e quem cria a conta ainda não está em nenhuma. */
const CORPO_SEM_LOGIN: ReadonlyMap<string, number> = new Map([['POST conta/criar', 1024 * 1024]]);
/** O endereço do fio ao vivo: um WebSocket, e nada mais. */
const FIO = 'GET fio';
/** O balcão: também um WebSocket, para o aparelho que este servidor ainda não conhece (`rede.ts`). */
const BALCAO = 'GET rede/entrar';
/** As rotas com corpo grande. Nelas, a sessão é conferida antes de o corpo ficar na memória. */
const CORPO_GRANDE: ReadonlyMap<string, number> = new Map([
  ['POST docs/enviar', 8 * 1024 * 1024],
  ['POST docs/base', 2 * 1024 * 1024],
  ['POST docs/membros', 8 * 1024 * 1024],
  ['POST avatar', 1024 * 1024],
  ['POST inventario/item', 2 * 1024 * 1024],
]);

export interface Opcoes {
  /** O arquivo do banco. */
  readonly arquivo: string;
  /** O nome que os apps mostram. */
  readonly nome: string;
  readonly sessoes?: Sessoes;
  /** Sem isto, o servidor não manda e-mail, e a senha esquecida se resolve pelo kit de recuperação. */
  readonly email?: OpcoesDeEmail;
  /**
   * Por onde se chega a este servidor, para o descritor dele (`GET no`). Sem isto, ele não diz nenhum. Atrás de um HTTPS, o endereço `https` tem de
   * estar aqui: é o nome que o app assina ali, e sem ele ninguém cria conta por esse endereço (`outro_servidor`).
   */
  readonly caminhos?: () => readonly CaminhoDoNo[];
  /** Os tempos do fio ao vivo (os testes encurtam). */
  readonly temposDoFio?: Partial<TemposDoFio>;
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
  /** Quantos aparelhos estão com o fio ao vivo aberto. */
  aoVivo(): number;
}

type RotaAberta = (o: Opcoes, b: Banco, busca: URLSearchParams, no: NoDoServidor) => Corpo;
type RotaComSessao = (p: Pedido) => Corpo;
type RotaDosDocs = (p: PedidoDosDocs) => Corpo;

/** As que não abrem sessão nem mandam cookie. */
const ABERTAS: ReadonlyMap<string, RotaAberta> = new Map<string, RotaAberta>([
  ['GET saude', () => ({ versao: VERSAO, sodium: true, servicos: SERVICOS })],
  ['GET escrita/servidor', (o) => ({ nome: o.nome, versaoProtocolo: VERSAO_PROTOCOLO, aceitaCadastro: true, nucleo: true, migracao: 1, servicos: SERVICOS })],
  ['GET inventario/contagem', (_, b, busca) => inventario.contagem(b, busca)],
  ['GET no', (_, _b, _busca, no) => ({ descritor: no.descritor() })],
]);

/** As que atendem também pelo fio, onde quem pede é o aparelho, sem sessão. */
const DOCS: ReadonlyMap<string, RotaDosDocs> = new Map<string, RotaDosDocs>([
  ['GET docs/espacos', documentos.espacos],
  ['POST docs/enviar', documentos.enviar],
  ['GET docs/mudancas', documentos.mudancas],
  ['GET docs/fronteira', documentos.fronteira],
  ['GET docs/base', documentos.base],
  ['POST docs/base', documentos.enviarBase],
  ['GET docs/presenca', documentos.presenca],
  ['POST docs/presenca', documentos.avisarPresenca],
  ['POST docs/podar', documentos.podar],
  ['GET docs/aparelhos', rede.aparelhos],
  ['GET docs/membros', membros.listar],
  ['POST docs/membros', membros.escrever],
]);

/** Todo POST daqui exige o token CSRF. Um número no meio do endereço vira `<id>`. */
const COM_SESSAO: ReadonlyMap<string, RotaComSessao> = new Map<string, RotaComSessao>([
  ['GET conta/eu', conta.eu],
  ['POST conta/parametros', conta.parametros],
  ['POST conta/criar', conta.criar],
  ['POST conta/entrar', conta.entrar],
  ['POST conta/sair', conta.sair],
  ['POST conta/perfil', conta.perfil],
  ['POST conta/senha', conta.senha],
  ['POST conta/excluir', conta.excluir],
  ['POST conta/mudar', conta.mudar],
  ['POST conta/esqueci', redefinir.esqueci],
  ['POST conta/redefinir', redefinir.redefinir],
  ['POST conta/recuperar', redefinir.recuperar],
  ['POST conta/confirmar-email', cadastro.confirmarEmail],
  ['POST conta/cadastro', cadastro.terminar],
  ['GET chaves/eu', chaves.eu],
  ['POST chaves/cofre', chaves.cofre],
  ['POST chaves/pessoa', chaves.pessoaNova],
  ['POST chaves/kit', chaves.kitConferido],
  ['GET chaves/aparelhos', aparelhos.listar],
  ['POST chaves/aparelhos', aparelhos.apresentar],
  ['POST chaves/aparelhos/revogar', aparelhos.revogar],
  ['POST chaves/aparelhos/esperar', aparelhos.esperar],
  ['POST chaves/aparelhos/trazer', aparelhos.trazer],
  ['POST chaves/desafio', aparelhos.desafio],
  ['POST chaves/assinado', aparelhos.assinado],
  ['GET chaves/caixa', caixas.esperando],
  ['POST chaves/caixa', caixas.deixar],
  ['POST chaves/caixa/apagar', caixas.apagar],
  ['GET chaves/pedidos', caixas.pedidos],
  ['POST chaves/pedidos', caixas.pedir],
  ['POST chaves/pedidos/<id>/recusar', caixas.recusar],
  ['POST chaves/guarda', caixas.guarda],
  ...DOCS,
  ['POST docs/apagar', documentos.apagar],
  ['POST docs/convite', membros.verConvite],
  ['GET escrita/migracao', passagem.ver],
  ['POST escrita/migracao', passagem.mudar],
  ['GET avatar', perfil.ver],
  ['POST avatar', perfil.salvar],
  ['GET inventario', inventario.listar],
  ['POST inventario', inventario.por],
  ['POST inventario/tirar', inventario.tirar],
  ['GET inventario/item', inventario.ver],
  ['POST inventario/item', inventario.gravar],
]);

/** Para o teste conferir que `SERVICOS` diz a verdade. */
export const ROTAS: readonly string[] = [...ABERTAS.keys(), ...COM_SESSAO.keys(), FIO, BALCAO];

function lerEndereco(req: Pick<IncomingMessage, 'url' | 'method'>): { readonly rota: string; readonly id: number; readonly busca: URLSearchParams } {
  const [caminho = '', busca = ''] = (req.url ?? '').split(/\?(.*)/s, 2);
  let id = 0;
  const rota = caminho.startsWith(PREFIXO)
    ? `${req.method} ${caminho
        .slice(PREFIXO.length)
        .replace(/\/$/, '')
        .replace(/\/([1-9][0-9]{0,14})(?=\/|$)/, (_, n: string) => ((id = Number(n)), '/<id>'))}`
    : '';
  return { rota, id, busca: new URLSearchParams(busca) };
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

/** O que barra o pedido antes de ler o corpo: o CSRF errado ou a falta de conta. */
function recusaSemLogin(sessao: Sessao, req: IncomingMessage): Recusa | null {
  try {
    sessao.exigirCsrf(req.headers['x-csrf-token']);
    exigirConta({ s: sessao });
    return null;
  } catch (e) {
    if (e instanceof Recusa) return e;
    throw e;
  }
}

export function criarServidor(o: Opcoes): Servidor {
  const b = new Banco(o.arquivo);
  const sessoes = o.sessoes ?? new Sessoes();
  const aoErrar = o.aoErrar ?? ((e, rota) => console.error(`[ekfrase-servidor] ${rota}:`, e));
  const correio = o.email ? new Correio(o.email, o.nome, (e) => aoErrar(e, 'e-mail')) : null;

  const fio = chaveDoServidor(b);
  const no = new NoDoServidor(b, fio, o.nome, o.caminhos ?? (() => []));
  const vivo: AoVivo = new AoVivo({ b, chave: fio, atender: atenderNoFio, noBalcao, aoErrar: (e) => aoErrar(e, 'fio'), ...(o.temposDoFio ? { tempos: o.temposDoFio } : {}) });

  /** O que toda rota recebe além de quem pede, e a lista do que ela deixou para depois da resposta. */
  function preparar(rota: string, ip: string, avisar: Avisar) {
    const paraDepois: (() => void)[] = [];
    return {
      comum: { b, ip, servidores: no.nomes(), correio, avisar, depois: (f: () => void) => void paraDepois.push(f), registrar: (e: unknown) => aoErrar(e, rota) },
      /** No mesmo passo, sem outro pedido no meio; uma tarefa pode pedir outra. */
      depois: () => {
        for (const fazer of paraDepois) {
          try {
            fazer();
          } catch (e) {
            aoErrar(e, `${rota} (depois da resposta)`);
          }
        }
      },
    };
  }

  async function atender(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const { rota, id, busca } = lerEndereco(req);
    let sessao: Sessao | null = null;
    try {
      const aberta = ABERTAS.get(rota);
      if (aberta) return responder(res, 200, { ok: true, ...aberta(o, b, busca, no) });
      // o fio é só para WebSocket (o `upgrade`, abaixo)
      if (rota === FIO || rota === BALCAO) throw new Recusa('websocket', 426);
      const comSessao = COM_SESSAO.get(rota);
      if (!comSessao) throw new Recusa('rota', 404);
      const abrir = (): Sessao => new Sessao(b, sessoes, lerCookies(req.headers.cookie));
      const grande = CORPO_GRANDE.get(rota);
      let antes: Recusa | null = null;
      if (grande !== undefined) {
        sessao = abrir();
        antes = recusaSemLogin(sessao, req);
      }
      const corpo = req.method === 'POST' ? await lerCorpo(req, grande ?? CORPO_SEM_LOGIN.get(rota) ?? CORPO_MAXIMO, antes === null) : {};
      if (antes) throw antes;
      // daqui até a resposta nada espera: a rota inteira roda sem outro pedido no meio
      sessao = abrir();
      if (req.method === 'POST') sessao.exigirCsrf(req.headers['x-csrf-token']);
      const { comum, depois } = preparar(rota, req.socket.remoteAddress ?? '', vivo.avisar());
      try {
        const dados = comSessao({ ...comum, s: sessao, corpo, busca, id });
        responder(res, 200, { ok: true, ...dados }, sessao.cabecalhos());
        depois();
      } finally {
        // quem saiu da conta, ou ficou com a senha de antes, sai do fio na mesma hora (também se a rota falhou no meio)
        if (/^POST (conta|chaves)\//.test(rota)) vivo.rever();
      }
    } catch (e) {
      const cookies = sessao?.cabecalhos() ?? [];
      if (e instanceof Recusa) return responder(res, e.status, { ok: false, erro: e.erro, ...e.extra }, cookies, e.status === 413);
      if (req.destroyed && !req.complete) return; // quem pediu foi embora no meio
      aoErrar(e, rota);
      responder(res, 500, { ok: false, erro: 'servidor' }, cookies);
    }
  }

  /** Um pedido que veio pelo fio: as rotas dos documentos, com o mesmo status e o mesmo corpo do HTTP. */
  function atenderNoFio({ quem, metodo, rota: endereco, corpo, ip, avisar }: Parameters<Atender>[0]): ReturnType<Atender> {
    const { rota, busca } = lerEndereco({ method: metodo, url: PREFIXO + endereco });
    const { comum, depois } = preparar(rota, ip, avisar);
    try {
      const fazer = DOCS.get(rota);
      if (!fazer) throw new Recusa('rota', 404);
      return { status: 200, corpo: { ok: true, ...fazer({ ...comum, s: quem, corpo, busca, id: 0 }) }, depois };
    } catch (e) {
      const nada = () => undefined;
      if (e instanceof Recusa) return { status: e.status, corpo: { ok: false, erro: e.erro, ...e.extra }, depois: nada };
      aoErrar(e, `${rota} (fio)`);
      return { status: 500, corpo: { ok: false, erro: 'servidor' }, depois: nada };
    }
  }

  /** O pedido de quem chegou ao balcão: entrar neste servidor como segundo caminho. */
  function noBalcao(o: Parameters<AtenderNoBalcao>[0]): ReturnType<AtenderNoBalcao> {
    try {
      return { status: 200, corpo: { ok: true, ...rede.entrar({ b, ...o }) } };
    } catch (e) {
      if (e instanceof Recusa) return { status: e.status, corpo: { ok: false, erro: e.erro, ...e.extra } };
      aoErrar(e, BALCAO);
      return { status: 500, corpo: { ok: false, erro: 'servidor' } };
    } finally {
      // uma revogação que chegou por aqui derruba o fio de quem ela tira
      vivo.rever();
    }
  }

  const http = createServer((req, res) => void atender(req, res));
  http.on('upgrade', (req, socket: Socket, resto) => {
    const { rota } = lerEndereco(req);
    if (rota === FIO || rota === BALCAO) return vivo.aceitar(req, socket, resto, rota === BALCAO);
    socket.on('error', () => socket.destroy());
    socket.write('HTTP/1.1 404 Not Found\r\nConnection: close\r\nContent-Length: 0\r\n\r\n');
    socket.destroySoon();
  });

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
      vivo.fechar();
      if (http.listening) {
        await new Promise<void>((ok) => {
          http.close(() => ok());
          http.closeIdleConnections();
          setTimeout(() => http.closeAllConnections(), 2000).unref();
        });
      }
      await correio?.terminar();
      b.fechar();
    },
    codigo: () => codigoDoServidor(b),
    trocarCodigo: () => trocarCodigo(b),
    aoVivo: () => vivo.quantas,
  };
}
