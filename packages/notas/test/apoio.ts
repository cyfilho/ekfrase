// SPDX-License-Identifier: MPL-2.0

/**
 * O apoio dos testes do Notas: uma "nuvem" na memória que guarda os envelopes por espaço (com
 * `horas`, conta as 48 h da lixeira como a ponte; sem ele, quem conta é o `relogio` dos aparelhos) e que pode ser PAUSADA (o que chega fica retido até `soltar`: dois aparelhos mudam sem se ver);
 * e uma pessoa com três aparelhos (A, B e C).
 */
import { apresentarAparelho, chaveDeCaixa, identidadeDaSemente, novoAparelho, novoKit, type Identidade } from '@ekfrase/identidade';
import { ArmazemMemoria, lerEnvelope, Memoria, PorteiroSimples } from '@ekfrase/sincronia';
import { Avisos, ligado, RESUMO_VAZIO, SEM_LIMITE, type Chegada, type Fonte, type Transporte } from '@ekfrase/transporte';
import { NotasNoNucleo, type Dependencias } from '../src/index.ts';

export class Nuvem {
  readonly espacos = new Map<string, Uint8Array[]>();
  readonly ligacoes = new Set<LigacaoDaNuvem>();
  /** Os que uma versão de antes apagou pelo `docs/apagar`: a nuvem não os aceita mais. */
  readonly apagados = new Set<string>();
  /** O relógio da nuvem, quando é ela que conta as 48 h; e quando cada fim chegou. */
  horas: (() => number) | null = null;
  readonly #chegou = new Map<string, number>();
  #retidos: Array<[string, readonly Uint8Array[], LigacaoDaNuvem]> | null = null;
  /** O que chega daqui em diante fica retido (nem guardado, nem entregue) até `soltar`. */
  pausar(): void {
    this.#retidos ??= [];
  }
  soltar(): void {
    const r = this.#retidos ?? [];
    this.#retidos = null;
    for (const [e, envs, de] of r) this.guardar(e, envs, de);
  }
  guardar(espaco: string, envs: readonly Uint8Array[], de: LigacaoDaNuvem): void {
    if (this.#retidos) return void this.#retidos.push([espaco, envs, de]);
    const lista = this.espacos.get(espaco) ?? [];
    const acabou = new Set(this.definitivos(espaco).map((d) => d.doc));
    const novos = envs.filter((b) => !acabou.has(lerEnvelope(b)?.doc ?? '') && !this.apagados.has(lerEnvelope(b)?.doc ?? '') && !lista.some((x) => x.length === b.length && x.every((v, i) => v === b[i])));
    lista.push(...novos);
    for (const e of novos.map(lerEnvelope)) if (e?.tipo === 'fim') this.#chegou.set(e.id, this.horas?.() ?? 0);
    this.espacos.set(espaco, lista);
    if (novos.length) for (const l of this.ligacoes) if (l !== de && l.abertos.has(espaco)) l.avisos.chegou({ de: 'nuvem', espaco, envelopes: novos });
  }
  /** Os fins que passaram das 48 h sem uma volta (o último envelope do ciclo do documento é o fim). */
  definitivos(espaco: string): Array<{ readonly espaco: string; readonly doc: string; readonly fim: string }> {
    const agora = this.horas?.();
    if (agora === undefined) return [];
    const ultimo = new Map<string, { readonly id: string; readonly fim: boolean }>();
    for (const e of (this.espacos.get(espaco) ?? []).map(lerEnvelope)) if (e?.tipo === 'fim' || e?.tipo === 'volta') ultimo.set(e.doc, { id: e.id, fim: e.tipo === 'fim' });
    return [...ultimo].filter(([, u]) => u.fim && agora - (this.#chegou.get(u.id) ?? 0) >= 48 * 3_600_000).map(([doc, u]) => ({ espaco, doc, fim: u.id }));
  }
  docs(): Set<string> {
    return new Set([...this.espacos.values()].flat().map((b) => lerEnvelope(b)?.doc ?? ''));
  }
}

export class LigacaoDaNuvem implements Transporte {
  readonly id = 'ponte';
  readonly limite = SEM_LIMITE;
  readonly avisos = new Avisos(ligado);
  readonly abertos = new Set<string>();
  readonly #nuvem: Nuvem;
  constructor(nuvem: Nuvem) {
    this.#nuvem = nuvem;
    nuvem.ligacoes.add(this);
  }
  capacidade() {
    return this.avisos.capacidade;
  }
  aoMudar(f: Parameters<Transporte['aoMudar']>[0]) {
    return this.avisos.aoMudar(f);
  }
  aoReceber(f: (c: Chegada) => void) {
    return this.avisos.aoReceber(f);
  }
  aoDefinitivo(f: Parameters<NonNullable<Transporte['aoDefinitivo']>>[0]) {
    return this.avisos.aoDefinitivo(f);
  }
  contaAsHoras(): boolean {
    return this.#nuvem.horas !== null;
  }
  async abrir(espaco: string, fonte: Fonte): Promise<void> {
    this.abertos.add(espaco);
    const la = this.#nuvem.espacos.get(espaco) ?? [];
    if (la.length) this.avisos.chegou({ de: 'nuvem', espaco, envelopes: la });
    for (const d of this.#nuvem.definitivos(espaco)) this.avisos.definitivo(d);
    this.#nuvem.guardar(espaco, await fonte.faltaNoOutro(espaco, RESUMO_VAZIO, SEM_LIMITE), this);
    await dormir(5);
  }
  async enviar(espaco: string, envs: readonly Uint8Array[]): Promise<void> {
    this.#nuvem.guardar(espaco, envs, this);
  }
  presenca(): void {}
  async fechar(): Promise<void> {
    this.abertos.clear();
    this.#nuvem.ligacoes.delete(this);
    this.avisos.limpar();
  }
}

/** As 48 h da lixeira da base, e um pouco. */
export const DOIS_DIAS = 48 * 3_600_000 + 60_000;

/** O conteúdo do documento está neste armazém (fora os envelopes do ciclo, que ficam)? */
export const temConteudo = async (arm: ArmazemMemoria, doc: string): Promise<boolean> =>
  (await arm.pedacos(doc)).length > 0 || (await arm.registros(doc)).some((r) => r.tipo === 'atualizacao' || r.tipo === 'base');

export const dormir = (ms: number) => new Promise((r) => setTimeout(r, ms));
export async function ate(f: () => boolean | Promise<boolean>, ms = 4000): Promise<void> {
  const fim = Date.now() + ms;
  while (!(await f())) {
    if (Date.now() > fim) throw new Error('não aconteceu a tempo');
    await dormir(10);
  }
}

/** O que muda na ligação de um aparelho (o `rico`, sem internet: `caminhos: () => []`). */
export type Extra = Partial<Pick<Dependencias, 'rico' | 'caminhos' | 'nuvem' | 'esperaDaConversao' | 'geracoes' | 'aoRecusar'>>;

/** Uma pessoa com três aparelhos (A, B e C), as gerações e a nuvem; `relogio` muda a hora de todos. */
export function cena() {
  const kit = novoKit('pt');
  const pessoa = identidadeDaSemente(kit.semente);
  const geracoes = new Map([[1, chaveDeCaixa(kit.semente, 1).segredo]]);
  const nuvem = new Nuvem();
  const relogio = { agora: Date.now() };
  const ids = [novoAparelho().identidade, novoAparelho().identidade, novoAparelho().identidade] as const;
  const certificados = ids.map((id, i) => apresentarAparelho(pessoa, id, 'ABC'[i]!));
  const aparelho = (id: Identidade) => {
    const porteiro = new PorteiroSimples();
    for (const c of certificados) porteiro.apresentar(c);
    porteiro.definirPapel(pessoa.endereco, 'dono');
    const armazem = new ArmazemMemoria(new Memoria());
    return {
      armazem,
      ligar: (extra: Extra = {}) =>
        NotasNoNucleo.ligar({
          pessoa: pessoa.endereco,
          identidade: id,
          geracoes: () => geracoes,
          armazem,
          porteiro,
          canal: null,
          caminhos: () => [new LigacaoDaNuvem(nuvem)],
          lider: () => null,
          agora: () => relogio.agora,
          fecharTrancaEm: 0,
          ...extra,
        }),
    };
  };
  return { nuvem, relogio, kit, geracoes, a: aparelho(ids[0]), b: aparelho(ids[1]), c: aparelho(ids[2]) };
}
