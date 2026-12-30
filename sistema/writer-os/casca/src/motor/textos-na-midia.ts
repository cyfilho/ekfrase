// SPDX-License-Identifier: MPL-2.0

/**
 * OS ARQUIVOS DA SINCRONIA NUMA MÍDIA (M1; docs/ARQUITETURA.md §7.6.1), sem Electron: o lado do processo principal, o mesmo no Ekfrase
 * Desktop e no Writer OS. Aqui só se lista, lê, grava e apaga; quem cifra, confere e aplica é a página (`troca-por-midia.ts` do
 * `packages/interface`), que é onde as chaves moram.
 *
 * - **A escolha é a pasta:** a pessoa escolhe a mídia uma vez, e isso cria `Ekfrase/sincronia/` nela. Daí em diante, toda mídia ligada que a
 *   tenha é trocada sozinha. Numa mídia sem a pasta nada se grava sem a pessoa mandar.
 * - **O arquivo que veio pelo navegador** costuma ficar solto na raiz da mídia. Ele também aparece na lista.
 * - **A página nunca recebe nem manda um caminho:** só o `id` da mídia e o nome de um arquivo que passe no `NOME`.
 * - **Tudo o que está na mídia é de fora:** só arquivos e pastas comuns (nunca links nem junções), com teto de tamanho e de quantidade.
 */
import { createHash, randomBytes } from 'node:crypto';
import { lstatSync, mkdirSync, readdirSync, rmdirSync, unlinkSync } from 'node:fs';
import { open, rename, unlink } from 'node:fs/promises';
import { join } from 'node:path';
import { descerAoDisco, ehPastaComum } from '@ekfrase/atualizacoes';

/** Uma mídia ligada e montada. A `raiz` não sai do processo principal. */
export interface MidiaMontada {
  readonly nome: string;
  readonly raiz: string;
}

export interface ArquivoNaMidia {
  readonly nome: string;
  readonly tamanho: number;
  /** Quando mudou, em ms. */
  readonly mudou: number;
}

/** O que a página recebe de cada mídia. */
export interface MidiaDosTextos {
  readonly id: string;
  readonly nome: string;
  /** Tem a pasta: troca sozinha. */
  readonly escolhida: boolean;
  readonly arquivos: readonly ArquivoNaMidia[];
}

export type Gravou = 'ok' | 'sem-espaco' | 'saiu' | 'falhou';

const DE_CIMA = 'Ekfrase';
const DENTRO = 'sincronia';
/** `ekfrase-writer-ab12cd34.ekfr`; o navegador põe " (1)" no nome repetido. */
const NOME = /^ekfrase-[a-z0-9-]{1,80}(?: ?\(\d{1,3}\))?\.ekfr$/;
/** O teto do `lerPacote` (`PACOTE_MAXIMO`). */
const MAXIMO = 512 * 1024 * 1024;
const QUANTOS = 200;

export const idDaMidia = (m: MidiaMontada): string => createHash('sha256').update(`textos\0${m.raiz}\0${m.nome}`).digest('hex').slice(0, 16);

const pastaDe = (raiz: string): string => join(raiz, DE_CIMA, DENTRO);
const temPasta = (raiz: string): boolean => ehPastaComum(join(raiz, DE_CIMA)) && ehPastaComum(pastaDe(raiz));

function arquivosEm(pasta: string): ArquivoNaMidia[] {
  const saida: ArquivoNaMidia[] = [];
  try {
    for (const nome of readdirSync(pasta)) {
      if (!NOME.test(nome) || saida.length >= QUANTOS) continue;
      const s = lstatSync(join(pasta, nome));
      if (s.isFile() && s.size > 0 && s.size <= MAXIMO) saida.push({ nome, tamanho: s.size, mudou: Math.round(s.mtimeMs) });
    }
  } catch {
    // a mídia saiu no meio, ou não deixa ler: fica o que deu
  }
  return saida;
}

/** O arquivo com este nome: o da pasta vale antes do que está solto na raiz. */
function ondeEsta(raiz: string, nome: string): string | null {
  for (const pasta of [...(temPasta(raiz) ? [pastaDe(raiz)] : []), raiz]) {
    try {
      if (lstatSync(join(pasta, nome)).isFile()) return join(pasta, nome);
    } catch {
      // não está aqui
    }
  }
  return null;
}

export interface OpcoesDosTextos {
  /** As mídias montadas agora. */
  listar(): Promise<readonly MidiaMontada[]>;
  /** A lista mudou (uma mídia entrou ou saiu, ou outra janela gravou nela). */
  aoMudar(midias: readonly MidiaDosTextos[]): void;
}

export class TextosNaMidia {
  readonly #o: OpcoesDosTextos;
  #midias = new Map<string, MidiaMontada>();
  #lendo: Promise<void> | null = null;
  #lerDeNovo = false;
  #disse = '';

  constructor(o: OpcoesDosTextos) {
    this.#o = o;
  }

  estado(): MidiaDosTextos[] {
    return [...this.#midias].map(([id, m]) => {
      const escolhida = temPasta(m.raiz);
      const dentro = escolhida ? arquivosEm(pastaDe(m.raiz)) : [];
      const nomes = new Set(dentro.map((a) => a.nome));
      return { id, nome: m.nome, escolhida, arquivos: [...dentro, ...arquivosEm(m.raiz).filter((a) => !nomes.has(a.nome))] };
    });
  }

  /** Relê o que está ligado. Dois pedidos juntos viram um, e o que chegou no meio lê de novo. */
  ler(): Promise<void> {
    if (this.#lendo) {
      this.#lerDeNovo = true;
      return this.#lendo;
    }
    this.#lendo = (async () => {
      try {
        do {
          this.#lerDeNovo = false;
          const lista = await this.#o.listar().catch(() => null);
          if (lista) this.#midias = new Map(lista.map((m) => [idDaMidia(m), m]));
        } while (this.#lerDeNovo);
      } finally {
        this.#lendo = null;
      }
      this.#mudou();
    })();
    return this.#lendo;
  }

  /** A pessoa escolheu esta mídia. */
  escolher(id: unknown): boolean {
    const raiz = this.#raiz(id);
    if (raiz === null) return false;
    try {
      // uma de cada vez: a de cima não pode ser um link para fora da mídia
      for (const p of [join(raiz, DE_CIMA), pastaDe(raiz)]) {
        if (!ehPastaComum(p)) mkdirSync(p);
        if (!ehPastaComum(p)) return false;
      }
    } catch {
      return false;
    }
    this.#mudou();
    return true;
  }

  /** A pessoa não quer mais: saem os arquivos da sincronia e as pastas que ficarem vazias. */
  largar(id: unknown): boolean {
    const raiz = this.#raiz(id);
    if (raiz === null) return false;
    let ok = true;
    if (temPasta(raiz)) {
      try {
        for (const nome of readdirSync(pastaDe(raiz))) if ((NOME.test(nome) || ehSobra(nome)) && lstatSync(join(pastaDe(raiz), nome)).isFile()) unlinkSync(join(pastaDe(raiz), nome));
        rmdirSync(pastaDe(raiz));
      } catch {
        // sobrou algo que não é nosso, ou a mídia não deixa apagar
        ok = false;
      }
      try {
        if (ok) rmdirSync(join(raiz, DE_CIMA));
      } catch {
        // a pasta de cima tem outras coisas: fica
      }
    }
    this.#mudou();
    return ok;
  }

  async lerArquivo(id: unknown, nome: unknown): Promise<Uint8Array | null> {
    const raiz = this.#raiz(id);
    const onde = raiz !== null && typeof nome === 'string' && NOME.test(nome) ? ondeEsta(raiz, nome) : null;
    if (!onde) return null;
    try {
      const f = await open(onde, 'r');
      try {
        const s = await f.stat();
        if (!s.isFile() || s.size > MAXIMO) return null;
        return new Uint8Array(await f.readFile());
      } finally {
        await f.close();
      }
    } catch {
      return null;
    }
  }

  /** Grava na pasta da mídia. Só devolve `ok` com tudo no disco: dali em diante já pode tirar. */
  async gravar(id: unknown, nome: unknown, bytes: unknown): Promise<Gravou> {
    const raiz = this.#raiz(id);
    if (raiz === null) return 'saiu';
    if (typeof nome !== 'string' || !NOME.test(nome) || !(bytes instanceof Uint8Array) || bytes.length === 0 || bytes.length > MAXIMO || !temPasta(raiz)) return 'falhou';
    const pasta = pastaDe(raiz);
    const temp = join(pasta, `.${nome}.${randomBytes(4).toString('hex')}.parte`);
    try {
      const f = await open(temp, 'wx');
      try {
        await f.writeFile(bytes);
        await f.sync();
      } finally {
        await f.close();
      }
      await rename(temp, join(pasta, nome));
      descerAoDisco(pasta, true);
      // o que uma mídia tirada no meio deixou pela metade
      for (const x of readdirSync(pasta)) if (ehSobra(x) && x.startsWith(`.${nome}.`)) unlinkSync(join(pasta, x));
    } catch (e) {
      await unlink(temp).catch(() => undefined);
      if ((e as NodeJS.ErrnoException).code === 'ENOSPC') return 'sem-espaco';
      return temPasta(raiz) ? 'falhou' : 'saiu';
    }
    this.#mudou();
    return 'ok';
  }

  /** Tira um arquivo que já serviu (o pedido aprovado, a resposta recebida, o pacote de antes). */
  apagar(id: unknown, nome: unknown): boolean {
    const raiz = this.#raiz(id);
    const onde = raiz !== null && typeof nome === 'string' && NOME.test(nome) ? ondeEsta(raiz, nome) : null;
    if (!onde) return false;
    try {
      unlinkSync(onde);
    } catch {
      return false;
    }
    this.#mudou();
    return true;
  }

  #raiz(id: unknown): string | null {
    return (typeof id === 'string' ? this.#midias.get(id)?.raiz : undefined) ?? null;
  }

  #mudou(): void {
    const e = this.estado();
    const agora = JSON.stringify(e);
    if (agora === this.#disse) return;
    this.#disse = agora;
    this.#o.aoMudar(e);
  }
}

const ehSobra = (nome: string): boolean => nome.startsWith('.ekfrase-') && nome.endsWith('.parte');

/** Os canais entre a página e o processo principal, os mesmos no Desktop e no Writer OS. */
export const CANAIS_DOS_TEXTOS = {
  midias: 'textos-midia:midias',
  escolher: 'textos-midia:escolher',
  largar: 'textos-midia:largar',
  ler: 'textos-midia:ler',
  gravar: 'textos-midia:gravar',
  apagar: 'textos-midia:apagar',
  mudou: 'textos-midia:mudou',
} as const;

/** O que cada canal faz. Quem liga confere antes que o pedido veio da página do app. */
export const pedidosDosTextos = (t: TextosNaMidia): Record<string, (...a: unknown[]) => unknown> => ({
  [CANAIS_DOS_TEXTOS.midias]: async (reler) => {
    if (reler === true) await t.ler();
    return t.estado();
  },
  [CANAIS_DOS_TEXTOS.escolher]: (id) => t.escolher(id),
  [CANAIS_DOS_TEXTOS.largar]: (id) => t.largar(id),
  [CANAIS_DOS_TEXTOS.ler]: (id, nome) => t.lerArquivo(id, nome),
  [CANAIS_DOS_TEXTOS.gravar]: (id, nome, bytes) => t.gravar(id, nome, bytes),
  [CANAIS_DOS_TEXTOS.apagar]: (id, nome) => t.apagar(id, nome),
});
