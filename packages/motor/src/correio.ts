// SPDX-License-Identifier: MPL-2.0

/**
 * O CORREIO INTERNO (ARQUITETURA §8.1 e §8.5; especificação §4): os apps, os serviços do núcleo e os plugins conversam
 * só por aqui. Cada pedido é conferido antes de chegar ao dono:
 * 1. a mensagem está na regra e vem de quem diz vir (`entregar(msg, origem)`: a caixa não fala em nome de outro);
 * 2. alguém oferece a ação (um app que a tem no manifesto, ou um serviço do núcleo ligado);
 * 3. quem pede tem a permissão (o app no `pede` do manifesto ou nos próprios tipos de dado; o plugin só no que lhe foi
 *    concedido); os tipos sensíveis pedem confirmação à parte; a rede vem desligada para plugins.
 * Os `dados` passam copiados como JSON: um app nunca recebe um objeto vivo de outro.
 */
import { copiaJson, lerMensagem, novoId, type ErroDoCorreio, type Mensagem, type Resposta } from './mensagem.ts';
import type { ManifestoApp, ManifestoPlugin } from './manifesto.ts';
import { donoDaAcao, ehServicoDoNucleo, lerQuem, SERVICOS_COM_TIPO, type Quem, type ServicoDoNucleo } from './nomes.ts';
import { lerPermissao, perigoDe, permissaoDoPedido } from './permissoes.ts';

export type Atendente = (pedido: Mensagem) => unknown;

export interface OpcoesDoCorreio {
  /** Plugins podem receber `rede:<domínio>`? Desligado por padrão; no Writer OS, sempre desligado. */
  readonly redeParaPlugins?: boolean;
  /** Pergunta à pessoa se `quem` pode usar uma permissão sensível (a cada uso novo). Sem isto, a resposta é não. */
  readonly confirmarSensivel?: (quem: Quem, permissao: string) => Promise<boolean>;
  /** O tempo máximo de uma resposta (ms). */
  readonly tempoMaximo?: number;
}

export class ErroDeRegistro extends Error {
  constructor(readonly codigo: 'dono-repetido' | 'app-repetido' | 'acao-repetida' | 'permissao-nao-pedida' | 'nao-existe') {
    super(codigo);
  }
}

interface Participante {
  readonly quem: Quem;
  readonly app?: ManifestoApp;
  readonly plugin?: ManifestoPlugin;
  readonly concedidas: Set<string>;
}

type Ouvinte = (evento: Mensagem) => void;

export class Correio {
  readonly #opcoes: OpcoesDoCorreio;
  readonly #participantes = new Map<Quem, Participante>();
  readonly #atendentes = new Map<string, { quem: Quem; atender: Atendente }>();
  readonly #donos = new Map<string, string>();
  readonly #ouvintes = new Map<string, Set<{ quem: Quem; ouvir: Ouvinte }>>();
  readonly #confirmadas = new Set<string>();

  constructor(opcoes: OpcoesDoCorreio = {}) {
    this.#opcoes = opcoes;
  }

  /** Um app entra no correio com o manifesto e, se oferece ações, quem as atende. */
  registrarApp(app: ManifestoApp, atender?: Atendente): void {
    const quem: Quem = `app:${app.id}`;
    if (this.#participantes.has(quem)) throw new ErroDeRegistro('app-repetido');
    for (const t of app.donoDe) if (this.#donos.has(t)) throw new ErroDeRegistro('dono-repetido');
    for (const a of app.oferece) if (this.#atendentes.has(a)) throw new ErroDeRegistro('acao-repetida');
    for (const t of app.donoDe) this.#donos.set(t, app.id);
    if (atender) for (const a of app.oferece) this.#atendentes.set(a, { quem, atender });
    this.#participantes.set(quem, { quem, app, concedidas: new Set(app.pede) });
  }

  /** Um serviço do núcleo atende as ações que começam com o nome dele (`documentos.ler`, `tema.atual`). */
  registrarServico(servico: ServicoDoNucleo, acoes: readonly string[], atender: Atendente): void {
    for (const a of acoes) {
      if (donoDaAcao(a) !== servico) throw new ErroDeRegistro('nao-existe');
      if (this.#atendentes.has(a)) throw new ErroDeRegistro('acao-repetida');
    }
    for (const a of acoes) this.#atendentes.set(a, { quem: `nucleo:${servico}`, atender });
  }

  /**
   * Um plugin entra com as permissões que a pessoa concedeu (só as que o manifesto pede; a rede, só se o correio deixa).
   * Devolve as que ficaram.
   */
  instalarPlugin(plugin: ManifestoPlugin, concedidas: readonly string[]): string[] {
    const quem: Quem = `plugin:${plugin.id}`;
    for (const p of concedidas) if (!plugin.permissoes.includes(p)) throw new ErroDeRegistro('permissao-nao-pedida');
    const ficam = concedidas.filter((p) => {
      const l = lerPermissao(p);
      return l !== null && (l.forma !== 'rede' || this.#opcoes.redeParaPlugins === true);
    });
    this.#participantes.set(quem, { quem, plugin, concedidas: new Set(ficam) });
    return ficam;
  }

  /** Tira uma permissão (a tela "Plugins"); vale já para o próximo pedido e o próximo evento. */
  revogar(quem: Quem, permissao: string): void {
    this.#participantes.get(quem)?.concedidas.delete(permissao);
    for (const c of [...this.#confirmadas]) if (c === `${quem} ${permissao}`) this.#confirmadas.delete(c);
  }

  desinstalar(quem: Quem): void {
    if (lerQuem(quem)?.tipo !== 'plugin') return;
    this.#participantes.delete(quem);
    for (const s of this.#ouvintes.values()) for (const o of [...s]) if (o.quem === quem) s.delete(o);
  }

  permissoesDe(quem: Quem): string[] {
    return [...(this.#participantes.get(quem)?.concedidas ?? [])].sort();
  }

  /** Quem é o dono de um tipo de dado (o app). */
  donoDe(tipo: string): string | null {
    return this.#donos.get(tipo) ?? null;
  }

  /** Um pedido feito aqui dentro (o app que já está na página). */
  pedir(de: Quem, acao: string, dados: unknown = null): Promise<Resposta> {
    const dono = donoDaAcao(acao);
    const para: Quem = ehServicoDoNucleo(dono) ? `nucleo:${dono}` : `app:${dono}`;
    return this.entregar({ v: 1, id: novoId(), de, para, tipo: 'pedido', acao, dados }, de);
  }

  /**
   * Um pedido que chega de fora (a caixa, outra aba). `origem` é quem o canal garante que mandou (a caixa de tal plugin):
   * se a mensagem diz outro `de`, é recusada.
   */
  async entregar(bruta: unknown, origem: Quem): Promise<Resposta> {
    const msg = lerMensagem(bruta);
    if (!msg || msg.tipo !== 'pedido') return falha(copiaJson(bruta).ok ? 'formato' : 'grande-demais', bruta);
    if (msg.de !== origem) return { ok: false, erro: 'remetente-falso' };
    const quem = this.#participantes.get(msg.de);
    if (!quem) return { ok: false, erro: 'desconhecido' };
    const atendente = this.#atendentes.get(msg.acao);
    if (!atendente || atendente.quem !== msg.para) return { ok: false, erro: 'sem-dono' };
    const permitido = await this.#pode(quem, msg.acao, msg.dados);
    if (permitido !== true) return { ok: false, erro: permitido };
    return this.#chamar(atendente.atender, msg);
  }

  /** O dono manda um evento (só os que estão no `emite` do manifesto dele). Chega a quem tem `evento:<acao>`. */
  emitir(de: Quem, acao: string, dados: unknown = null): boolean {
    const app = this.#participantes.get(de)?.app;
    const ehNucleo = lerQuem(de)?.tipo === 'nucleo' && donoDaAcao(acao) === lerQuem(de)?.id;
    if (!ehNucleo && (!app || !app.emite.includes(acao))) return false;
    const copia = copiaJson(dados);
    if (!copia.ok) return false;
    for (const o of this.#ouvintes.get(acao) ?? []) {
      const p = this.#participantes.get(o.quem);
      if (!p || !this.#podeOuvir(p, acao)) continue;
      const evento: Mensagem = { v: 1, id: novoId(), de, para: o.quem, tipo: 'evento', acao, dados: JSON.parse(JSON.stringify(copia.valor)) as unknown };
      try {
        o.ouvir(evento);
      } catch {
        // um ouvinte que falha não derruba os outros
      }
    }
    return true;
  }

  /** Ouvir um evento; `null` sem a permissão. Devolve como parar. */
  ouvir(quem: Quem, acao: string, ouvir: Ouvinte): (() => void) | null {
    const p = this.#participantes.get(quem);
    if (!p || !this.#podeOuvir(p, acao)) return null;
    const item = { quem, ouvir };
    const s = this.#ouvintes.get(acao) ?? new Set();
    s.add(item);
    this.#ouvintes.set(acao, s);
    return () => void s.delete(item);
  }

  #podeOuvir(p: Participante, acao: string): boolean {
    if (p.app && donoDaAcao(acao) === p.app.id) return true;
    return p.concedidas.has(`evento:${acao}`);
  }

  async #pode(p: Participante, acao: string, dados: unknown): Promise<true | ErroDoCorreio> {
    const dono = donoDaAcao(acao);
    if (p.app && dono === p.app.id) return true;
    const precisa = permissaoDoPedido(acao, dados);
    if (precisa === null) return 'formato';
    const servicoComTipo = ehServicoDoNucleo(dono) && SERVICOS_COM_TIPO.includes(dono as ServicoDoNucleo);
    const tipo = servicoComTipo ? precisa.slice(precisa.lastIndexOf(':') + 1) : null;
    // os próprios dados do app (o Writer lê e escreve as suas histórias sem pedir)
    const proprio = p.app !== undefined && tipo !== null && this.#donos.get(tipo) === p.app.id;
    if (!proprio && !p.concedidas.has(precisa)) return 'sem-permissao';
    const l = lerPermissao(precisa);
    if (!proprio && l && perigoDe(l) === 'sensivel') {
      const chave = `${p.quem} ${precisa}`;
      if (!this.#confirmadas.has(chave)) {
        const sim = (await this.#opcoes.confirmarSensivel?.(p.quem, precisa)) === true;
        if (!sim) return 'sem-confirmacao';
        this.#confirmadas.add(chave);
      }
    }
    return true;
  }

  async #chamar(atender: Atendente, msg: Mensagem): Promise<Resposta> {
    const tempo = this.#opcoes.tempoMaximo ?? 10_000;
    let relogio: ReturnType<typeof setTimeout> | undefined;
    try {
      const valor = await Promise.race([
        Promise.resolve().then(() => atender(msg)),
        new Promise<never>((_, nao) => {
          relogio = setTimeout(() => nao(new Error('demorou')), tempo);
        }),
      ]);
      const copia = copiaJson(valor);
      return copia.ok ? { ok: true, valor: copia.valor } : { ok: false, erro: copia.erro };
    } catch (e) {
      return { ok: false, erro: e instanceof Error && e.message === 'demorou' ? 'demorou' : 'falhou' };
    } finally {
      clearTimeout(relogio);
    }
  }
}

function falha(erro: ErroDoCorreio, _bruta: unknown): Resposta {
  return { ok: false, erro };
}
