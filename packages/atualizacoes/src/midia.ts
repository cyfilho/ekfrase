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
import { createReadStream, lstatSync, mkdirSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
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

const ehPasta = (caminho: string): boolean => {
  try {
    return lstatSync(caminho).isDirectory();
  } catch {
    return false;
  }
};

/** Das raízes de mídia, as que têm a pasta de atualizações. */
export const midiasComAtualizacoes = (raizes: readonly string[]): string[] => raizes.filter((r) => ehPasta(join(r, PASTA_NA_MIDIA)));

/** Responde como o GitHub (a lista dos Releases e os arquivos, com `Range`) a partir das pastas das mídias. */
export function buscarDaMidia(raizes: readonly string[]): Buscar {
  const listar = (): unknown[] => {
    const saida: unknown[] = [];
    raizes.forEach((raiz, i) => {
      const pasta = join(raiz, PASTA_NA_MIDIA);
      let tags: string[];
      try {
        tags = ehPasta(pasta) ? readdirSync(pasta) : [];
      } catch {
        return;
      }
      for (const tag of tags) {
        const versao = TAG.exec(tag)?.[1];
        if (!versao || !ehVersao(versao) || !ehPasta(join(pasta, tag))) continue;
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
  aoAndar?: (nome: string, feito: number, total: number) => void;
}

const WRITER_OS = { prefixo: 'writer-os-v', app: 'ekfrase-writer-os', nome: 'Ekfrase Writer OS' };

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
  const jaEstava = ehPasta(pasta);
  const destino = jaEstava ? pasta : obra;
  // a mídia pode ter vindo de qualquer lugar: um link no caminho levaria a gravação para outra pasta deste computador
  for (const p of [base, destino]) {
    mkdirSync(p, { recursive: true });
    if (!ehPasta(p)) throw new ErroManifesto('formato', `${p} não é uma pasta comum`);
  }
  const gravar = (nome: string, texto: string) => {
    rmSync(join(destino, nome), { recursive: true, force: true });
    writeFileSync(join(destino, nome), texto, { flag: 'wx' });
  };
  await o.guarda.doLancamento(l, o.buscar);
  // os avisos de chave nova vão sempre: quem está sem internet também precisa aprender a chave
  for (const a of l.arquivos) if (RE_NOME_AVISO.test(a.nome.replace(/\.minisig$/, ''))) gravar(a.nome, await baixarTexto(o.buscar, a.url, { maximo: 65536 }));
  let quantos = 0;
  for (const tipo of ['atualizacao', 'app'] as const) {
    const nome = tipo === 'app' ? nomeDoManifestoApp(WRITER_OS.app, l.versao) : nomeDoManifesto(WRITER_OS.app, l.versao);
    const man = arquivoDe(l, nome);
    const sig = arquivoDe(l, `${nome}.minisig`);
    if (!man || !sig) continue;
    const texto = await baixarTexto(o.buscar, man.url, { maximo: 65536 });
    const lacre = await baixarTexto(o.buscar, sig.url, { maximo: 4096 });
    const m: Manifesto = conferirManifesto(texto, lacre, { chaves: o.guarda.chaves(), app: WRITER_OS.app, nome: WRITER_OS.nome, versao: l.versao, tipo });
    for (const a of m.arquivos) {
      const url = arquivoDe(l, a.nome)?.url;
      if (!url) throw new ErroManifesto('formato', `falta ${a.nome} no Release`);
      const f = join(destino, a.nome);
      if (tamanhoDe(f) === a.tamanho && (await sha256DoArquivo(f)) === a.sha256) continue;
      rmSync(f, { recursive: true, force: true });
      if (tamanhoDe(`${f}.parte`) === null) rmSync(`${f}.parte`, { recursive: true, force: true });
      await baixarArquivo(o.buscar, url, f, { tamanho: a.tamanho, gravarACada: 16 << 20, aoBaixar: (feito, total) => o.aoAndar?.(a.nome, feito, total) });
      if ((await sha256DoArquivo(f)) !== a.sha256) {
        rmSync(f, { force: true });
        throw new ErroManifesto('lacre', a.nome);
      }
    }
    gravar(nome, texto);
    gravar(`${nome}.minisig`, lacre);
    quantos++;
  }
  if (!quantos) throw new ErroManifesto('formato', 'o lançamento não traz atualização');
  if (!jaEstava) renameSync(obra, pasta);
  for (const x of readdirSync(base)) if (x !== l.tag && x.startsWith(WRITER_OS.prefixo) && TAG.test(x.replace(/\.parte$/, ''))) rmSync(join(base, x), { recursive: true, force: true });
  return { versao: l.versao, pasta, jaEstava };
}
