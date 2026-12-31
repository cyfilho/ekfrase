// SPDX-License-Identifier: MPL-2.0

/**
 * AS ATUALIZAÇÕES NUMA MÍDIA (pendrive, SSD, cartão; pedido do Alcy em 30/12/2026, docs/ATUALIZACOES.md §9): um
 * computador com internet leva os lançamentos numa pasta da mídia, e outro, sem internet, se atualiza por ela.
 *
 *   <mídia>/Ekfrase-Atualizacoes/<tag>/<os arquivos do Release, com os mesmos nomes>
 *
 * A mídia não é de confiança, como a internet também não é: quem lê passa pelo mesmo caminho do download (`lancamentos`,
 * o lacre do manifesto, o SHA-256 de cada arquivo, nunca para trás). O `buscarDaMidia` só responde no lugar do GitHub.
 * Quem grava na mídia é o `levar.ts`.
 */
import { closeSync, createReadStream, fsyncSync, lstatSync, openSync, readdirSync, realpathSync, rmdirSync, unlinkSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { Readable } from 'node:stream';
import { baixarTexto, type Buscar } from './baixar.ts';
import { lerManifesto } from './manifesto.ts';
import { arquivoDe, lancamentos, type Lancamento } from './releases.ts';
import { ehDeTeste, ehVersao } from './versoes.ts';

export const PASTA_NA_MIDIA = 'Ekfrase-Atualizacoes';
/** O endereço que só o `buscarDaMidia` atende (`.invalid` nunca existe na internet). */
export const API_DA_MIDIA = 'https://midia.ekfrase.invalid';

export const TAG_NA_MIDIA = /^[a-z][a-z-]{0,30}-v(\d{1,6}\.\d{1,6}\.\d{1,6}(?:-teste\.\d{1,6})?)$/;
const NOME = /^[A-Za-z0-9][A-Za-z0-9._-]{0,150}$/;

/** Um arquivo comum (nunca um link), ou `null`. */
export function tamanhoNaMidia(caminho: string): number | null {
  try {
    const s = lstatSync(caminho);
    return s.isFile() ? s.size : null;
  } catch {
    return null;
  }
}

/**
 * Uma pasta comum, no lugar onde parece estar. O `lstat` sozinho não basta no Windows: a junção feita pelo nome do volume
 * (`\\?\Volume{…}`) se diz pasta. Por isso o caminho de verdade tem de ser o da pasta de cima com este nome.
 */
export const ehPastaComum = (caminho: string): boolean => {
  try {
    if (!lstatSync(caminho).isDirectory()) return false;
    const igual = (x: string) => (process.platform === 'win32' ? x.toLowerCase() : x);
    return igual(realpathSync.native(caminho)) === igual(join(realpathSync.native(dirname(caminho)), basename(caminho)));
  } catch {
    return false;
  }
};

/**
 * Apaga da mídia um arquivo ou uma pasta de versão, que só tem arquivos dentro. NUNCA `rmSync(…, { recursive: true })`
 * aqui: no Electron do Windows ele entra nas junções e apaga o que está do outro lado, neste computador (medido em
 * 30/12/2026 no Electron 45.5.0; o Node puro não faz isso, e por isso quem confere é o `motor:roteiro`). O `rmdir` e o
 * `unlink` tiram só a junção. Uma pasta com outra cheia dentro não é nossa: fica, com erro.
 */
export function apagarNaMidia(caminho: string): void {
  const tirarUm = (c: string) => {
    if (lstatSync(c).isDirectory()) return rmdirSync(c);
    try {
      unlinkSync(c);
    } catch (e) {
      // a junção, no Windows, sai como pasta
      if (!lstatSync(c).isSymbolicLink()) throw e;
      rmdirSync(c);
    }
  };
  try {
    lstatSync(caminho);
  } catch {
    return; // já não existe
  }
  if (ehPastaComum(caminho)) for (const x of readdirSync(caminho)) tirarUm(join(caminho, x));
  tirarUm(caminho);
}

/** Das raízes de mídia, as que têm a pasta de atualizações. */
export const midiasComAtualizacoes = (raizes: readonly string[]): string[] => raizes.filter((r) => ehPastaComum(join(r, PASTA_NA_MIDIA)));

/** Responde como o GitHub (a lista dos Releases e os arquivos, com `Range`) a partir das pastas das mídias. */
export function buscarDaMidia(raizes: readonly string[]): Buscar {
  const listar = (): unknown[] => {
    const saida: unknown[] = [];
    raizes.forEach((raiz, i) => {
      const pasta = join(raiz, PASTA_NA_MIDIA);
      let tags: string[];
      try {
        tags = ehPastaComum(pasta) ? readdirSync(pasta) : [];
      } catch {
        return;
      }
      for (const tag of tags) {
        const versao = TAG_NA_MIDIA.exec(tag)?.[1];
        if (!versao || !ehVersao(versao) || !ehPastaComum(join(pasta, tag))) continue;
        let nomes: string[];
        try {
          nomes = readdirSync(join(pasta, tag));
        } catch {
          continue;
        }
        const assets = nomes.flatMap((name) => {
          const size = NOME.test(name) ? tamanhoNaMidia(join(pasta, tag, name)) : null;
          return size === null ? [] : [{ name, size, browser_download_url: `${API_DA_MIDIA}/${i}/${tag}/${name}` }];
        });
        saida.push({ tag_name: tag, draft: false, prerelease: ehDeTeste(versao), assets });
      }
    });
    return saida;
  };
  return (url, init) => {
    const u = new URL(url);
    if (u.origin !== API_DA_MIDIA) return Promise.reject(new Error('fora da mídia'));
    if (/^\/repos\/[^/]+\/[^/]+\/releases$/.test(u.pathname)) return Promise.resolve(Response.json(listar()));
    const [i, tag, nome, ...resto] = u.pathname.slice(1).split('/');
    const raiz = /^\d{1,3}$/.test(i ?? '') ? raizes[Number(i)] : undefined;
    if (raiz === undefined || !tag || !nome || resto.length || !TAG_NA_MIDIA.test(tag) || !NOME.test(nome)) return Promise.resolve(new Response(null, { status: 404 }));
    const caminho = join(raiz, PASTA_NA_MIDIA, tag, nome);
    const tamanho = tamanhoNaMidia(caminho);
    if (tamanho === null) return Promise.resolve(new Response(null, { status: 404 }));
    const inicio = Number(/^bytes=(\d{1,15})-$/.exec(new Headers(init?.headers).get('range') ?? '')?.[1] ?? 0);
    if (inicio > 0 && inicio >= tamanho) return Promise.resolve(new Response(null, { status: 416 }));
    const corpo = Readable.toWeb(createReadStream(caminho, { start: inicio, highWaterMark: 1 << 20, ...(init?.signal ? { signal: init.signal } : {}) }));
    return Promise.resolve(new Response(corpo as unknown as ReadableStream<Uint8Array>, { status: inicio ? 206 : 200, headers: { 'content-length': String(tamanho - inicio) } }));
  };
}

/** Os lançamentos que as mídias trazem, do mais novo para o mais velho. */
export const lancamentosDaMidia = (raizes: readonly string[], o: { prefixo: string; canal: 'estavel' | 'teste' }): Promise<Lancamento[]> => lancamentos(buscarDaMidia(raizes), { ...o, api: API_DA_MIDIA });

/**
 * Por onde buscar cada endereço quando os lançamentos podem vir da internet ou de uma mídia: o da mídia só a pasta responde,
 * o resto só a rede.
 */
export function buscarNosDois(raizes: readonly string[], rede: Buscar): Buscar {
  const daMidia = buscarDaMidia(raizes);
  return (url, init) => (ehDaMidia(url) ? daMidia(url, init) : rede(url, init));
}
export const ehDaMidia = (url: string): boolean => url.startsWith(`${API_DA_MIDIA}/`);

/**
 * O lançamento da mídia traz o arquivo deste sistema? A pessoa escolhe o que vai, e o manifesto do Windows é o mesmo do
 * Linux. Só olha: quem baixa confere o lacre. Um manifesto que não se lê conta como "traz", para a recusa aparecer.
 */
export async function trazOPapel(buscar: Buscar, l: Lancamento, manifesto: string, papel: string): Promise<boolean> {
  try {
    const m = lerManifesto(await baixarTexto(buscar, arquivoDe(l, manifesto)!.url, { maximo: 65536 }));
    const a = m.arquivos.find((x) => x.papel === papel);
    return !!a && !!arquivoDe(l, a.nome);
  } catch {
    return true;
  }
}

/** O que foi gravado desce de verdade ao disco (sem isto, tirar a mídia logo depois perderia o que ainda está na memória). */
export function descerAoDisco(caminho: string, pasta = false): void {
  try {
    const fd = openSync(caminho, pasta ? 'r' : 'r+');
    try {
      fsyncSync(fd);
    } finally {
      closeSync(fd);
    }
  } catch (e) {
    // o Windows não deixa fazer isso com uma pasta (e lá a mídia que se tira grava na hora)
    if (!pasta) throw e;
  }
}
