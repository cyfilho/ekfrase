// SPDX-License-Identifier: MPL-2.0

/**
 * O apoio dos testes do Notas: uma "nuvem" na memória que guarda os envelopes por espaço e apaga um documento (como
 * `docs/apagar` com `doc`), e que pode ser PAUSADA (o que chega fica retido até `soltar`: dois aparelhos mudam sem se ver);
 * e uma pessoa com três aparelhos (A, B e C).
 */
import { apresentarAparelho, chaveDeCaixa, identidadeDaSemente, novoAparelho, novoKit, type Identidade } from '@ekfrase/identidade';
import { ArmazemMemoria, lerEnvelope, Memoria, PorteiroSimples } from '@ekfrase/sincronia';
import { Avisos, ligado, RESUMO_VAZIO, SEM_LIMITE, type Chegada, type Fonte, type Transporte } from '@ekfrase/transporte';
import { NotasNoNucleo, type Dependencias } from '../src/index.ts';

export class Nuvem {
  readonly espacos = new Map<string, Uint8Array[]>();
  readonly ligacoes = new Set<LigacaoDaNuvem>();
  readonly apagados = new Set<string>();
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
    const novos = envs.filter((b) => !this.apagados.has(lerEnvelope(b)?.doc ?? '') && !lista.some((x) => x.length === b.length && x.every((v, i) => v === b[i])));
    lista.push(...novos);
    this.espacos.set(espaco, lista);
    if (novos.length) for (const l of this.ligacoes) if (l !== de && l.abertos.has(espaco)) l.avisos.chegou({ de: 'nuvem', espaco, envelopes: novos });
  }
  apagarDoc(espaco: string, doc: string): boolean {
    this.apagados.add(doc);
    this.espacos.set(espaco, (this.espacos.get(espaco) ?? []).filter((b) => lerEnvelope(b)?.doc !== doc));
    return true;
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
  async abrir(espaco: string, fonte: Fonte): Promise<void> {
    this.abertos.add(espaco);
    const la = this.#nuvem.espacos.get(espaco) ?? [];
    if (la.length) this.avisos.chegou({ de: 'nuvem', espaco, envelopes: la });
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
          apagarDoc: async (e, d) => nuvem.apagarDoc(e, d),
          agora: () => relogio.agora,
          fecharTrancaEm: 0,
          ...extra,
        }),
    };
  };
  return { nuvem, relogio, kit, geracoes, a: aparelho(ids[0]), b: aparelho(ids[1]), c: aparelho(ids[2]) };
}
