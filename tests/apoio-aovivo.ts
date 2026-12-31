// SPDX-License-Identifier: MPL-2.0
/** Um aparelho com o fio ao vivo aberto num Servidor Ekfrase, à mão (não é um arquivo de teste). */
import type { Identidade } from '@ekfrase/identidade';
import { escreverRecado, FioCifrado, lerRecado, soqueteWeb, type FimDoFio, type Recado } from '@ekfrase/transporte';

export const enderecoDoFio = (raiz: string): string => `${raiz.replace(/^http/, 'ws')}fio`;
export const bytesDoEndereco = (hex: string): Uint8Array => new Uint8Array(Buffer.from(hex, 'hex'));

export class AparelhoAoVivo {
  readonly fio: FioCifrado;
  readonly recados: Recado[] = [];
  readonly #respostas = new Map<number, (r: { status: number; dados: Record<string, unknown> }) => void>();
  readonly #aoFechar: Promise<FimDoFio>;
  #n = 0;

  /** `como` = o que ele apresenta (para se passar por outro). */
  constructor(raiz: string, quem: Identidade, como: { readonly endereco?: string; readonly doOutro?: Uint8Array; readonly rota?: string } = {}) {
    this.fio = new FioCifrado({
      soquete: soqueteWeb(como.rota ? enderecoDoFio(raiz).replace(/fio$/, como.rota) : enderecoDoFio(raiz)),
      comeca: true,
      chave: { segredo: quem.segredos.cifrar, publica: quem.publicas.cifrar },
      apresentar: bytesDoEndereco(como.endereco ?? quem.endereco),
      ...(como.doOutro ? { doOutro: como.doOutro } : {}),
      conferir: () => ({ aparelho: 'servidor', pessoa: '' }),
      maximo: 32 * 1024 * 1024,
    });
    this.#aoFechar = new Promise((ok) => this.fio.aoMudar((aberto) => void (aberto || ok(this.fio.fim()!))));
    this.fio.aoChegar((b) => {
      const r = lerRecado(b);
      if (r?.tipo === 'resposta') this.#respostas.get(r.n)?.({ status: r.status, dados: { ...r.corpo } });
      else if (r) this.recados.push(r);
    });
  }

  /** Espera abrir, ou diz por que não abriu. */
  abrir(): Promise<'aberto' | FimDoFio> {
    if (this.fio.aberto()) return Promise.resolve('aberto');
    return Promise.race([new Promise<'aberto'>((ok) => this.fio.aoMudar((a) => void (a && ok('aberto')))), this.#aoFechar]);
  }

  fechou(): Promise<FimDoFio> {
    return this.#aoFechar;
  }

  /** O mesmo que o `Cliente.pedir`, pelo fio. */
  pedir(metodo: 'GET' | 'POST', rota: string, corpo?: unknown): Promise<{ status: number; dados: Record<string, unknown> }> {
    const n = ++this.#n;
    return new Promise((ok, falhou) => {
      this.#respostas.set(n, ok);
      void this.#aoFechar.then((fim) => falhou(new Error(`o fio fechou (${fim}) antes da resposta de ${rota}`)));
      this.fio.mandar(escreverRecado({ tipo: 'pedido', n, metodo, rota, ...(corpo === undefined ? {} : { corpo }) }));
    });
  }

  /** Um pedido de ida e volta depois do `ouvir`: o servidor já o leu. */
  async ouvir(...espacos: string[]): Promise<void> {
    this.fio.mandar(escreverRecado({ tipo: 'ouvir', espacos }));
    await this.pedir('GET', 'docs/espacos');
  }

  /** Os recados que chegaram até agora, com tudo o que já estava a caminho. */
  async ateAgora(): Promise<Recado[]> {
    await this.pedir('GET', 'docs/espacos');
    return this.recados.splice(0);
  }
}
