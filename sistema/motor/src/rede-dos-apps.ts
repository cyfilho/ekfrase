// SPDX-License-Identifier: MPL-2.0

/**
 * A REDE DOS APPS (D5; docs/ARQUITETURA.md §11.8): todo app do Desktop fala com o servidor escolhido, e com mais nada. A
 * página continua sem internet (o `onBeforeRequest` da sessão dela só deixa `app://<id>/`); ela pede `/api/…`, e o processo
 * principal leva pela `Rede` da casca, uma por app, com sessão só na memória, presa à origem do servidor. Aqui entra mais
 * uma trava: só a API dele (`destinoPermitido`). O Writer tem a `Rede` dele no `writer.ts` (os cookies no cofre da pasta).
 */
import { session } from 'electron';
import { baseDoServidor, conferirServidor } from '@ekfrase/writer-nucleo';
import { cookiesParaGuardar } from '../../writer-os/casca/src/motor/cookies.ts';
import { anotar } from '../../writer-os/casca/src/motor/janela.ts';
import { origemDe, Rede } from '../../writer-os/casca/src/motor/rede.ts';
import type { ContasDosApps } from './contas.ts';
import { quemE, type DaRede } from './servidor-da-rede.ts';
import { destinoPermitido, respostaDaApi, type ServidorDoDesktop } from './servidor.ts';

export type ServidorConferido = Awaited<ReturnType<typeof conferirServidor>> | { ok: false; erro: 'recusado' };

/** O servidor da rede que respondeu, ou por que não serve (X13-8; `antigo`: um servidor de antes, sem o caminho da rede). */
export type RedeConferida = { readonly ok: true; readonly rede: DaRede } | { readonly ok: false; readonly erro: string };

/** A pergunta do Desktop (uma janela do sistema, fora do alcance da página): pode falar com esta origem? Para a conta, ou como o da rede. */
export type PerguntarOrigem = (origem: string, app: string, para: 'conta' | 'rede') => Promise<boolean>;

interface RedeDoApp {
  rede: Rede;
  /** Os cookies guardados já voltaram à sessão (nenhum pedido sai antes). */
  pronta: Promise<unknown>;
  relogio: ReturnType<typeof setTimeout> | null;
}

export class RedeDosApps {
  readonly #servidor: ServidorDoDesktop;
  readonly #contas: ContasDosApps;
  readonly #redes = new Map<string, RedeDoApp>();
  readonly #perguntar: PerguntarOrigem;
  #conferencia: Rede | null = null;
  #perguntando = false;

  constructor(servidor: ServidorDoDesktop, contas: ContasDosApps, perguntar: PerguntarOrigem) {
    this.#perguntar = perguntar;
    this.#servidor = servidor;
    this.#contas = contas;
  }

  #nova(particao: string, aoMudarCookie?: () => void): Rede {
    return new Rede({
      sessao: session.fromPartition(particao),
      base: this.#servidor.base,
      aoBloquear: (url, onde) => anotar({ tipo: onde === 'pagina' ? 'rede-pagina' : 'rede', alvo: url }),
      ...(aoMudarCookie ? { aoMudarCookie } : {}),
    });
  }

  #de(id: string): RedeDoApp {
    const ja = this.#redes.get(id);
    if (ja) return ja;
    const r: RedeDoApp = {
      rede: this.#nova(`ekfrase-rede-${id}`, () => {
        if (r.relogio) clearTimeout(r.relogio);
        r.relogio = setTimeout(() => void this.#guardar(id, r), 100);
      }),
      pronta: Promise.resolve(),
      relogio: null,
    };
    r.pronta = r.rede.trocarCookies(this.#contas.cookies(id)).catch(() => 0);
    this.#redes.set(id, r);
    return r;
  }

  async #guardar(id: string, r: RedeDoApp): Promise<void> {
    if (r.relogio) clearTimeout(r.relogio);
    r.relogio = null;
    const origem = origemDe(r.rede.servidor);
    const lista = await r.rede.exportarCookies().catch(() => null);
    // o servidor mudou (ou o app saiu) enquanto a sessão respondia: a lista já não é desta origem
    if (!origem || !lista || origem !== origemDe(r.rede.servidor) || this.#redes.get(id) !== r) return;
    const novo = cookiesParaGuardar(this.#contas.cookies(id), origem, lista);
    if (novo !== null) this.#contas.guardarCookies(id, novo);
  }

  /** Um pedido da página de um app a `app://<id>/api/…` (`caminho`: o que vem depois de `/api/`, com a busca). */
  async levar(id: string, pedido: Request, caminho: string): Promise<Response> {
    const r = this.#de(id);
    await r.pronta;
    if (!destinoPermitido(caminho, r.rede.servidor)) {
      anotar({ tipo: 'rede', alvo: caminho });
      return Response.error();
    }
    return respostaDaApi(await r.rede.levar(pedido, caminho));
  }

  /**
   * O endereço é de um servidor Ekfrase? Se for, pode ser escolhido (`ServidorDoDesktop.escolhivel`). Antes do primeiro
   * contato com uma origem nova, a pessoa autoriza (uma pergunta por vez); sem isso, nada sai do computador.
   */
  async conferir(endereco: string, app: string): Promise<ServidorConferido> {
    const r = await this.#comLicenca(endereco, app, 'conta', (buscar) => conferirServidor(endereco, buscar));
    if (r.ok) this.#servidor.conferido(r.base);
    return r;
  }

  /** O mesmo, para o servidor da rede (X13-8): ele também tem de dizer quem é, com a assinatura. Não vira escolha para a conta. */
  conferirRede(endereco: string, app: string): Promise<RedeConferida> {
    return this.#comLicenca(endereco, app, 'rede', async (buscar): Promise<RedeConferida> => {
      const r = await conferirServidor(endereco, buscar);
      if (!r.ok) return r;
      const rede = await quemE(r.base, buscar);
      return rede ? { ok: true, rede } : { ok: false, erro: 'antigo' };
    });
  }

  async #comLicenca<R>(endereco: string, app: string, para: 'conta' | 'rede', conferir: (buscar: typeof fetch) => Promise<R>): Promise<R | { ok: false; erro: 'endereco' | 'recusado' }> {
    this.#conferencia ??= this.#nova('ekfrase-rede-conferir');
    const base = baseDoServidor(endereco);
    const origem = base ? origemDe(base) : null;
    if (!origem) return { ok: false, erro: 'endereco' };
    if (!this.#servidor.autorizada(origem, para)) {
      if (this.#perguntando) return { ok: false, erro: 'recusado' };
      this.#perguntando = true;
      const sim = await this.#perguntar(origem, app, para)
        .catch(() => false)
        .finally(() => (this.#perguntando = false));
      if (!sim) return { ok: false, erro: 'recusado' };
      this.#servidor.autorizar(origem, para);
    }
    return this.#conferencia.conferir(origem, conferir);
  }

  /** O servidor mudou: os cookies do servidor de antes ficam guardados, e a sessão passa a ter só os do novo. */
  async mudarServidor(): Promise<void> {
    for (const [id, r] of this.#redes) {
      await r.pronta;
      await this.#guardar(id, r);
      r.rede.usar(this.#servidor.base);
      r.pronta = r.rede.trocarCookies(this.#contas.cookies(id)).catch(() => 0);
      await r.pronta;
    }
  }

  /** O app foi desinstalado sem guardar os dados: a conta dele sai deste computador. */
  async esquecer(id: string): Promise<void> {
    const r = this.#redes.get(id);
    this.#redes.delete(id);
    if (r?.relogio) clearTimeout(r.relogio);
    await r?.rede.limparCookies().catch(() => undefined);
    this.#contas.guardarCookies(id, null);
  }
}
