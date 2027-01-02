// SPDX-License-Identifier: AGPL-3.0-or-later

/**
 * A sessão, o token CSRF, o desafio que o aparelho assina e o "lembrar" (o mesmo desenho do `Sessao` da ponte,
 * `ponte/src/Conta.php`). As sessões ficam na memória: quando o servidor liga de novo, o cookie do "lembrar" põe a pessoa
 * de volta na conta. O banco guarda só o SHA-256 do validador desse cookie.
 */
import type { Banco } from './banco.ts';
import { aparelhoForaDaConta } from './chaves.ts';
import { escreverCookie, Recusa } from './http.ts';
import { mesmoTexto, sha256, sortear } from './segredo.ts';

export const COOKIE = 'ekfrase';
export const COOKIE_LEMBRAR = 'ekfrase_lembrar';
/** O máximo que o Chrome aceita para um cookie. Renovado a cada volta. */
export const LEMBRAR_DIAS = 400;
/** A sessão parada por este tempo acaba. */
const PARADA_MS = 4 * 60 * 60 * 1000;
/** Quantas sessões cabem: acima disso sai a mais parada, primeiro as sem conta. */
export const SESSOES_MAXIMO = 5000;
/** Quanto vale o desafio do pedido que um aparelho assina sem sessão na conta. */
const DESAFIO_DO_PEDIDO_MS = 5 * 60 * 1000;
/** Quantos pedidos de "confirme no outro aparelho" esta sessão lembra como dela. */
const PEDIDOS_LEMBRADOS = 5;

interface Dados {
  conta: number | null;
  versao: number;
  aparelho: string | null;
  csrf: string;
  desafio: string;
  usada: number;
  /** Os pedidos (`id_pedidos`) que esta sessão abriu: só ela lê a resposta deles. */
  pedidos: readonly number[];
  /** O desafio do `chaves/assinado`: vale uma vez. */
  doPedido: { readonly valor: string; readonly vence: number } | null;
}

const vazia = (agora: number): Dados => ({
  conta: null,
  versao: 0,
  aparelho: null,
  csrf: sortear(32),
  desafio: sortear(32),
  usada: agora,
  pedidos: [],
  doPedido: null,
});

/** As sessões abertas, da mais parada para a mais recente (a ordem do `Map`). */
export class Sessoes {
  private readonly abertas = new Map<string, Dados>();
  private readonly maximo: number;
  private readonly relogio: () => number;
  constructor(maximo = SESSOES_MAXIMO, relogio: () => number = Date.now) {
    this.maximo = maximo;
    this.relogio = relogio;
  }

  get quantas(): number {
    return this.abertas.size;
  }

  /** Só o id que este servidor deu vale: um id inventado (ou plantado por outra página) não abre nada. */
  achar(id: string | undefined): Dados | null {
    const d = id === undefined ? undefined : this.abertas.get(id);
    if (!d) return null;
    this.abertas.delete(id!);
    const agora = this.relogio();
    if (agora - d.usada > PARADA_MS) return null;
    d.usada = agora;
    this.abertas.set(id!, d);
    return d;
  }

  guardar(d: Dados): string {
    const id = sortear(32);
    this.abertas.set(id, d);
    if (this.abertas.size > this.maximo) this.tirarUma(id);
    return id;
  }

  apagar(id: string): void {
    this.abertas.delete(id);
  }

  nova(): Dados {
    return vazia(this.agora());
  }

  agora(): number {
    return this.relogio();
  }

  private tirarUma(menos: string): void {
    for (const [id, d] of this.abertas) {
      if (d.conta === null && id !== menos) return void this.abertas.delete(id);
    }
    const primeira = this.abertas.keys().next().value;
    if (primeira !== undefined) this.abertas.delete(primeira);
  }
}

/** Nenhum aparelho volta sozinho a esta conta. */
export const esquecerTodos = (b: Banco, conta: number): void => void b.executar('DELETE FROM lembrancas WHERE conta_id = ?', conta);

const subirVersao = (b: Banco, conta: number): void => void b.executar('UPDATE contas SET sessao_versao = sessao_versao + 1 WHERE id = ?', conta);

/** Todas as sessões da conta caem, esta também, e nenhum aparelho volta sozinho. */
export function derrubarTodas(b: Banco, conta: number): void {
  subirVersao(b, conta);
  esquecerTodos(b, conta);
}

/** O aparelho está na conta com a senha de agora: o fio ao vivo dele vale (`aovivo.ts`). */
export const aparelhoEmDia = (b: Banco, conta: number, aparelho: string | null): void =>
  void b.executar('UPDATE id_aparelhos SET sessao_versao = (SELECT sessao_versao FROM contas WHERE id = ?1) WHERE conta_id = ?1 AND endereco = ?2', conta, aparelho);

/** O aparelho foi revogado ou tirado: ele não volta sozinho. */
export const esquecerAparelho = (b: Banco, conta: number, aparelho: string): void =>
  void b.executar('DELETE FROM lembrancas WHERE conta_id = ? AND aparelho = ?', conta, aparelho);

/** A sessão de um pedido. */
export class Sessao {
  private readonly b: Banco;
  private readonly todas: Sessoes;
  private readonly cookies: ReadonlyMap<string, string>;
  /** Os cookies a mandar na resposta, um por nome (o último vale). */
  private readonly mandar = new Map<string, string>();
  private id: string;
  private d: Dados;

  constructor(b: Banco, todas: Sessoes, cookies: ReadonlyMap<string, string>) {
    this.b = b;
    this.todas = todas;
    this.cookies = cookies;
    const id = cookies.get(COOKIE);
    const achada = todas.achar(id);
    if (achada) {
      this.id = id!;
      this.d = achada;
    } else {
      this.d = todas.nova();
      this.id = '';
      this.trocarId();
    }
    if (this.contaId() === null && this.d.conta === null && cookies.has(COOKIE_LEMBRAR)) this.restaurar();
  }

  cabecalhos(): string[] {
    return [...this.mandar.values()];
  }

  get csrf(): string {
    return this.d.csrf;
  }

  /** O desafio desta sessão, que o aparelho assina para provar que é ele (`sessao-aparelho`). */
  get desafio(): string {
    return this.d.desafio;
  }

  get aparelho(): string | null {
    return this.d.aparelho;
  }

  get pedidos(): readonly number[] {
    return this.d.pedidos;
  }

  guardarPedido(id: number): void {
    this.d.pedidos = [...this.d.pedidos, id].slice(-PEDIDOS_LEMBRADOS);
  }

  /** Um desafio para um pedido assinado (o de antes deixa de valer). */
  novoDesafioDoPedido(): string {
    const valor = sortear(32);
    this.d.doPedido = { valor, vence: this.todas.agora() + DESAFIO_DO_PEDIDO_MS };
    return valor;
  }

  /** Tira o desafio guardado, dê certo ou não o que vem depois. */
  gastarDesafioDoPedido(): string | null {
    const d = this.d.doPedido;
    this.d.doPedido = null;
    return d && d.vence >= this.todas.agora() ? d.valor : null;
  }

  exigirCsrf(enviado: string | string[] | undefined): void {
    if (typeof enviado !== 'string' || enviado === '' || !mesmoTexto(enviado, this.d.csrf)) throw new Recusa('csrf', 403, { csrf: this.d.csrf });
  }

  /**
   * De quem é a sessão. Ela cai quando a conta sumiu ou pediu exclusão, quando a senha (ou a pessoa) mudou depois que ela
   * abriu, e quando o aparelho dela saiu da conta. A conta que passou a outro servidor (X13-9) já não abre aqui, mas a sessão
   * continua sabendo de quem era, para dizer aonde ela foi (`mudouPara`).
   */
  contaId(): number | null {
    const id = this.d.conta;
    if (id === null) return null;
    const c = this.b.linha('SELECT sessao_versao, exclusao_pedida_em, pela_rede FROM contas WHERE id = ?', id);
    const vale =
      c !== null && c['exclusao_pedida_em'] === null && Number(c['sessao_versao']) === this.d.versao && (this.d.aparelho === null || !aparelhoForaDaConta(this.b, id, this.d.aparelho));
    if (vale) return c['pela_rede'] === 1 ? null : id;
    this.d.conta = null;
    this.d.aparelho = null;
    return null;
  }

  /** O endereço do servidor para onde foi a conta desta sessão, ou `null`. */
  mudouPara(): string | null {
    if (this.contaId() !== null || this.d.conta === null) return null;
    const para = this.b.valor('SELECT para FROM contas_mudadas WHERE conta_id = ?', this.d.conta);
    return typeof para === 'string' ? para : null;
  }

  /** Entra numa conta: outro id, outro CSRF e outro desafio (uma prova de antes não vale nesta conta). */
  comecarConta(id: number, aparelho: string | null): void {
    this.recomecar();
    this.d.conta = id;
    this.d.versao = this.versaoDa(id);
    this.d.aparelho = aparelho;
    aparelhoEmDia(this.b, id, aparelho);
  }

  /** Sai: a sessão recomeça sem conta. */
  recomecar(): void {
    this.d = this.todas.nova();
    this.trocarId();
  }

  /** Esta sessão é deste aparelho (ele provou), e o "lembrar" dela também. */
  ligarAparelho(aparelho: string): void {
    this.d.aparelho = aparelho;
    const conta = this.contaId();
    if (conta !== null) aparelhoEmDia(this.b, conta, aparelho);
    const c = this.lerLembrar();
    if (c) this.b.executar('UPDATE lembrancas SET aparelho = ? WHERE seletor = ? AND validador_hash = ?', aparelho, c.seletor, sha256(c.validador));
  }

  /** Todas as sessões abertas da conta caem, em qualquer aparelho, menos esta (se for dela). */
  derrubarAsOutras(conta: number): void {
    const era = this.contaId() === conta;
    subirVersao(this.b, conta);
    if (!era) return;
    this.d.versao = this.versaoDa(conta);
    aparelhoEmDia(this.b, conta, this.d.aparelho);
  }

  /** A mesma sessão com outro id: um cookie copiado antes deixa de valer. */
  trocarCookie(): void {
    this.trocarId();
  }

  /** Cria o "lembrar" deste aparelho. */
  lembrar(conta: number): void {
    const seletor = sortear(12);
    const validador = sortear(32);
    this.limparVencidas();
    this.apagarLembranca();
    this.b.executar('INSERT INTO lembrancas (conta_id, seletor, validador_hash, aparelho) VALUES (?, ?, ?, ?)', conta, seletor, sha256(validador), this.d.aparelho);
    this.mandarLembrar(`${seletor}:${validador}`);
  }

  /** Esquece este aparelho. */
  esquecer(): void {
    this.apagarLembranca();
    if (this.cookies.has(COOKIE_LEMBRAR)) this.mandarLembrar('');
  }

  private versaoDa(id: number): number {
    return Number(this.b.valor('SELECT sessao_versao FROM contas WHERE id = ?', id));
  }

  private trocarId(): void {
    if (this.id !== '') this.todas.apagar(this.id);
    this.id = this.todas.guardar(this.d);
    this.mandar.set(COOKIE, escreverCookie(COOKIE, this.id, null));
  }

  private lerLembrar(): { readonly seletor: string; readonly validador: string } | null {
    const m = /^([0-9a-f]{24}):([0-9a-f]{64})$/.exec(this.cookies.get(COOKIE_LEMBRAR) ?? '');
    return m ? { seletor: m[1]!, validador: m[2]! } : null;
  }

  private mandarLembrar(valor: string): void {
    this.mandar.set(COOKIE_LEMBRAR, escreverCookie(COOKIE_LEMBRAR, valor, valor === '' ? 0 : LEMBRAR_DIAS * 86400));
  }

  private limparVencidas(): void {
    this.b.executar(`DELETE FROM lembrancas WHERE usado_em <= datetime('now', ?)`, `-${LEMBRAR_DIAS} days`);
  }

  /** Apaga a linha do cookie que veio, só se o validador dele também confere. */
  private apagarLembranca(): void {
    const c = this.lerLembrar();
    if (c) this.b.executar('DELETE FROM lembrancas WHERE seletor = ? AND validador_hash = ?', c.seletor, sha256(c.validador));
  }

  /** A sessão venceu, mas o aparelho foi lembrado: entra de novo sozinho. */
  private restaurar(): void {
    this.limparVencidas();
    const c = this.lerLembrar();
    const l = c && this.b.linha('SELECT conta_id, validador_hash, aparelho FROM lembrancas WHERE seletor = ?', c.seletor);
    if (!c || !l || !mesmoTexto(String(l['validador_hash']), sha256(c.validador))) {
      // seletor certo e validador errado: cookie forjado ou roubado; a linha não vale mais
      if (c && l) this.b.executar('DELETE FROM lembrancas WHERE seletor = ?', c.seletor);
      this.mandarLembrar('');
      return;
    }
    const id = Number(l['conta_id']);
    this.b.executar(`UPDATE lembrancas SET usado_em = datetime('now') WHERE seletor = ?`, c.seletor);
    this.b.executar(`UPDATE contas SET ultimo_acesso = datetime('now') WHERE id = ?`, id);
    this.comecarConta(id, typeof l['aparelho'] === 'string' ? l['aparelho'] : null);
    // o mesmo valor, com o prazo renovado: trocar o validador derrubaria os pedidos que chegam juntos com o de antes
    this.mandarLembrar(`${c.seletor}:${c.validador}`);
  }
}
