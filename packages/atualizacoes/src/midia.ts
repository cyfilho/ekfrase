// SPDX-License-Identifier: MPL-2.0

/**
 * AS ATUALIZAÇÕES NUMA MÍDIA (pendrive, SSD, cartão; pedido do Alcy em 30/12/2026, docs/ATUALIZACOES.md §9): um
 * computador com internet leva os lançamentos numa pasta da mídia, e outro, sem internet, se atualiza por ela.
 *
 *   <mídia>/Ekfrase-Atualizacoes/<tag>/<os arquivos do Release, com os mesmos nomes>
 *
 * A mídia não é de confiança, como a internet também não é: quem lê passa pelo mesmo caminho do download (`lancamentos`,
 * o lacre do manifesto, o SHA-256 de cada arquivo, nunca para trás). O `buscarDaMidia` só responde no lugar do GitHub.
 */
import { closeSync, createReadStream, fsyncSync, lstatSync, mkdirSync, openSync, readdirSync, readFileSync, realpathSync, renameSync, rmdirSync, rmSync, statfsSync, unlinkSync, writeFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { Readable } from 'node:stream';
import { RE_NOME_AVISO } from './aviso.ts';
import { baixarArquivo, baixarTexto, ErroBaixar, type Buscar } from './baixar.ts';
import type { GuardaDeChaves } from './confianca.ts';
import { conferirManifesto, ErroManifesto, nomeDoManifesto, nomeDoManifestoApp, type Manifesto } from './manifesto.ts';
import { sha256DoArquivo } from './minisign.ts';
import { arquivoDe, lancamentos, type Lancamento } from './releases.ts';
import { ehDeTeste, ehVersao } from './versoes.ts';

export const PASTA_NA_MIDIA = 'Ekfrase-Atualizacoes';
/** O endereço que só o `buscarDaMidia` atende (`.invalid` nunca existe na internet). */
export const API_DA_MIDIA = 'https://midia.ekfrase.invalid';

const TAG = /^[a-z][a-z-]{0,30}-v(\d{1,6}\.\d{1,6}\.\d{1,6}(?:-teste\.\d{1,6})?)$/;
const NOME = /^[A-Za-z0-9][A-Za-z0-9._-]{0,150}$/;

/** Um arquivo comum (nunca um link), ou `null`. */
function tamanhoDe(caminho: string): number | null {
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
function apagar(caminho: string): void {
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
        const versao = TAG.exec(tag)?.[1];
        if (!versao || !ehVersao(versao) || !ehPastaComum(join(pasta, tag))) continue;
        let nomes: string[];
        try {
          nomes = readdirSync(join(pasta, tag));
        } catch {
          continue;
        }
        const assets = nomes.flatMap((name) => {
          const size = NOME.test(name) ? tamanhoDe(join(pasta, tag, name)) : null;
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
    if (raiz === undefined || !tag || !nome || resto.length || !TAG.test(tag) || !NOME.test(nome)) return Promise.resolve(new Response(null, { status: 404 }));
    const caminho = join(raiz, PASTA_NA_MIDIA, tag, nome);
    const tamanho = tamanhoDe(caminho);
    if (tamanho === null) return Promise.resolve(new Response(null, { status: 404 }));
    const inicio = Number(/^bytes=(\d{1,15})-$/.exec(new Headers(init?.headers).get('range') ?? '')?.[1] ?? 0);
    if (inicio > 0 && inicio >= tamanho) return Promise.resolve(new Response(null, { status: 416 }));
    const corpo = Readable.toWeb(createReadStream(caminho, { start: inicio, highWaterMark: 1 << 20, ...(init?.signal ? { signal: init.signal } : {}) }));
    return Promise.resolve(new Response(corpo as unknown as ReadableStream<Uint8Array>, { status: inicio ? 206 : 200, headers: { 'content-length': String(tamanho - inicio) } }));
  };
}

/** Os lançamentos que as mídias trazem, do mais novo para o mais velho. */
export const lancamentosDaMidia = (raizes: readonly string[], o: { prefixo: string; canal: 'estavel' | 'teste' }): Promise<Lancamento[]> => lancamentos(buscarDaMidia(raizes), { ...o, api: API_DA_MIDIA });

export interface LevarParaAMidia {
  /** A raiz da mídia (`E:\`, `/media/…`). */
  raiz: string;
  buscar: Buscar;
  guarda: GuardaDeChaves;
  api?: string;
  /** O arquivo de agora e quanto já foi do total (de todos os arquivos). */
  aoAndar?: (nome: string, feito: number, total: number) => void;
  /** Com a versão já na mídia, olha só os nomes e os tamanhos, sem ler tudo de novo (quem recebe confere o lacre). */
  rapido?: boolean;
  /** Parar no meio (a mídia saiu): o que já veio fica no `.parte` e continua na próxima vez. */
  sinal?: AbortSignal;
  /** A versão que vai ser levada, assim que se sabe que ela ainda não está lá. */
  aoComecar?: (versao: string) => void;
}

const WRITER_OS = { prefixo: 'writer-os-v', app: 'ekfrase-writer-os', nome: 'Ekfrase Writer OS' };

/** As pastas de versões do Writer OS numa mídia, menos a `tag` (as inacabadas também). */
const outrasVersoes = (base: string, tag: string): string[] => readdirSync(base).filter((x) => x !== tag && x !== `${tag}.parte` && x.startsWith(WRITER_OS.prefixo) && TAG.test(x.replace(/\.parte$/, '')));

function tirarOutras(base: string, tag: string): void {
  for (const x of outrasVersoes(base, tag)) {
    try {
      apagar(join(base, x));
    } catch {
      // aberta em outro programa, ou com algo que não é nosso: fica
    }
  }
}

/** A versão que está pronta na mídia tem todos os arquivos, do tamanho certo? (sem ler o conteúdo) */
function completaNaMidia(l: Lancamento, pasta: string): boolean {
  let quantos = 0;
  for (const nome of [nomeDoManifesto(WRITER_OS.app, l.versao), nomeDoManifestoApp(WRITER_OS.app, l.versao)]) {
    const doRelease = [arquivoDe(l, nome), arquivoDe(l, `${nome}.minisig`)];
    if (!doRelease[0] || !doRelease[1]) continue;
    if (doRelease.some((a) => tamanhoDe(join(pasta, a!.nome)) !== a!.tamanho)) return false;
    try {
      const { arquivos } = JSON.parse(readFileSync(join(pasta, nome), 'utf8')) as { arquivos: { nome: string; tamanho: number }[] };
      if (!arquivos.length || arquivos.some((a) => !NOME.test(a.nome) || tamanhoDe(join(pasta, a.nome)) !== a.tamanho)) return false;
    } catch {
      return false;
    }
    quantos++;
  }
  return quantos > 0;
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

/** Tira da mídia as atualizações do Writer OS e a pasta, se não sobrar nada nela. `false` = a pasta ficou. */
export function tirarDaMidia(raiz: string): boolean {
  const base = join(raiz, PASTA_NA_MIDIA);
  if (!ehPastaComum(base)) return true;
  tirarOutras(base, '');
  try {
    rmdirSync(base);
    return true;
  } catch {
    return false;
  }
}

/**
 * Leva a última versão estável do Writer OS para a mídia (a imagem inteira e o pacote só do app: quem recebe escolhe).
 * Confere tudo antes de dar por pronto; a pasta só ganha o nome da tag no fim, e as versões de antes saem depois.
 */
export async function levarWriterOS(o: LevarParaAMidia): Promise<{ versao: string; pasta: string; jaEstava: boolean }> {
  const [l] = await lancamentos(o.buscar, { prefixo: WRITER_OS.prefixo, canal: 'estavel', ...(o.api ? { api: o.api } : {}) });
  if (!l) throw new ErroBaixar('sem-rede', 'nenhum lançamento');
  const base = join(o.raiz, PASTA_NA_MIDIA);
  const pasta = join(base, l.tag);
  const obra = join(base, `${l.tag}.parte`);
  const jaEstava = ehPastaComum(base) && ehPastaComum(pasta);
  if (o.rapido && jaEstava && completaNaMidia(l, pasta)) {
    tirarOutras(base, l.tag);
    return { versao: l.versao, pasta, jaEstava };
  }
  o.aoComecar?.(l.versao);
  const parar = () => {
    if (o.sinal?.aborted) throw new ErroBaixar('cancelado');
  };
  const destino = jaEstava ? pasta : obra;
  // a mídia pode ter vindo de qualquer lugar: um link no caminho levaria a gravação para outra pasta deste computador
  for (const p of [base, destino]) {
    mkdirSync(p, { recursive: true });
    if (!ehPastaComum(p)) throw new ErroManifesto('formato', `${p} não é uma pasta comum`);
  }
  const gravar = (nome: string, texto: string) => {
    apagar(join(destino, nome));
    writeFileSync(join(destino, nome), texto, { flag: 'wx' });
    descerAoDisco(join(destino, nome));
  };
  await o.guarda.doLancamento(l, o.buscar);
  // os avisos de chave nova vão sempre: quem está sem internet também precisa aprender a chave
  for (const a of l.arquivos) if (RE_NOME_AVISO.test(a.nome.replace(/\.minisig$/, ''))) gravar(a.nome, await baixarTexto(o.buscar, a.url, { maximo: 65536 }));
  // primeiro os dois manifestos conferidos: daí se sabe o tamanho de tudo
  const manifestos: { nome: string; texto: string; lacre: string; m: Manifesto }[] = [];
  for (const tipo of ['atualizacao', 'app'] as const) {
    const nome = tipo === 'app' ? nomeDoManifestoApp(WRITER_OS.app, l.versao) : nomeDoManifesto(WRITER_OS.app, l.versao);
    const man = arquivoDe(l, nome);
    const sig = arquivoDe(l, `${nome}.minisig`);
    if (!man || !sig) continue;
    const texto = await baixarTexto(o.buscar, man.url, { maximo: 65536 });
    const lacre = await baixarTexto(o.buscar, sig.url, { maximo: 4096 });
    manifestos.push({ nome, texto, lacre, m: conferirManifesto(texto, lacre, { chaves: o.guarda.chaves(), app: WRITER_OS.app, nome: WRITER_OS.nome, versao: l.versao, tipo }) });
  }
  if (!manifestos.length) throw new ErroManifesto('formato', 'o lançamento não traz atualização');
  const arquivos = manifestos.flatMap((x) => x.m.arquivos);
  // uma mídia pequena não tem lugar para duas versões: a de antes sai primeiro
  const livre = () => {
    const f = statfsSync(o.raiz);
    return f.bavail * f.bsize;
  };
  const falta = arquivos.reduce((n, a) => n + Math.max(0, a.tamanho - (tamanhoDe(join(destino, a.nome)) ?? tamanhoDe(join(destino, `${a.nome}.parte`)) ?? 0)), 0);
  if (falta > livre()) tirarOutras(base, l.tag);
  if (falta > livre()) throw new ErroBaixar('sem-espaco', `faltam ${falta - livre()} bytes`);
  const tudo = arquivos.reduce((n, a) => n + a.tamanho, 0);
  let prontos = 0;
  for (const a of arquivos) {
    parar();
    const url = arquivoDe(l, a.nome)?.url;
    if (!url) throw new ErroManifesto('formato', `falta ${a.nome} no Release`);
    const f = join(destino, a.nome);
    if (tamanhoDe(f) !== a.tamanho || (await sha256DoArquivo(f)) !== a.sha256) {
      apagar(f);
      if (tamanhoDe(`${f}.parte`) === null) apagar(`${f}.parte`);
      await baixarArquivo(o.buscar, url, f, { tamanho: a.tamanho, gravarACada: 16 << 20, sinal: o.sinal, aoBaixar: (feito) => o.aoAndar?.(a.nome, prontos + feito, tudo) });
      if ((await sha256DoArquivo(f)) !== a.sha256) {
        rmSync(f, { force: true });
        throw new ErroManifesto('lacre', a.nome);
      }
    }
    prontos += a.tamanho;
  }
  for (const x of manifestos) {
    gravar(x.nome, x.texto);
    gravar(`${x.nome}.minisig`, x.lacre);
  }
  parar();
  if (!jaEstava) {
    descerAoDisco(destino, true);
    renameSync(obra, pasta);
  }
  descerAoDisco(base, true);
  tirarOutras(base, l.tag);
  apagar(obra);
  return { versao: l.versao, pasta, jaEstava };
}
