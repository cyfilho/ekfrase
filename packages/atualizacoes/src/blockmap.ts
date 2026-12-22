// SPDX-License-Identifier: MPL-2.0

/**
 * O MAPA DE BLOCOS (`.blockmap` v2 do `electron-builder`) e o DOWNLOAD SÓ DA DIFERENÇA (X12-6; docs/ARQUITETURA.md §11.4,
 * docs/ATUALIZACOES.md §5). Node puro, sem programas de fora (nem `zsync`), igual no Windows (`Ekfrase-Setup.exe`) e no
 * Linux (`Ekfrase.AppImage`).
 *
 * Como funciona:
 * - O arquivo é partido pelos mesmos cortes de conteúdo do `go-rabin` que o `electron-builder` 26 usa (polinômio
 *   `0xbfe6b8a5bf378d83` em GF(2), janela de 64 B, blocos de 8 KiB a 32 KiB, média 16 KiB): inserir ou tirar bytes no
 *   começo do instalador ou do AppImage não estraga os blocos seguintes (o corte volta a bater logo adiante).
 * - Cada bloco leva 18 bytes de BLAKE2b em base64 (24 caracteres), dentro de um JSON comprimido com gzip.
 * - Antes de ler o `.blockmap`, quem chama confere o tamanho e o SHA-256 dele contra o manifesto `.atualizacao.json`
 *   assinado com o lacre minisign da Ekfrase; a descompressão tem teto (`MAX_BLOCKMAP_JSON`) contra bomba gzip.
 * - Os blocos que já existem na cópia local (o `installer.exe` que o NSIS guarda ou o `$APPIMAGE` aberto) são lidos do
 *   disco e conferidos de novo pelo BLAKE2b; só os blocos novos vêm da rede por HTTP `Range` (`206 Partial Content`),
 *   juntando intervalos vizinhos. No fim, o arquivo inteiro reconstruído tem de bater o tamanho e o SHA-256 do manifesto.
 */
import { createHash } from 'node:crypto';
import { createReadStream, rmSync } from 'node:fs';
import { open, rename, stat, writeFile } from 'node:fs/promises';
import { gunzipSync, gzipSync } from 'node:zlib';
import { blake2b } from '@noble/hashes/blake2.js';
import { AGENTE, ErroBaixar, esperar, type Buscar } from './baixar.ts';

// Constantes do go-rabin (compatíveis bit a bit com app-builder-lib/out/targets/blockmap/blockmap.js)
const RABIN_POLY = 0xbfe6b8a5bf378d83n;
const RABIN_JANELA = 64;
export const BLOCO_MIN = 8192;
export const BLOCO_MED = 16384;
export const BLOCO_MAX = 32768;
const MASCARA = BLOCO_MED - 1; // 0x3fff

/** Teto do JSON descomprimido do `.blockmap` (16 MiB cobrem > 600.000 blocos, ~10 GB de instalador). */
export const MAX_BLOCKMAP_JSON = 16 * 1024 * 1024;
const MAX_BLOCOS = 250_000;
const CHECKSUM_B64 = /^[A-Za-z0-9+/]{24}$/;

const PUSH_HI = new Int32Array(256);
const PUSH_LO = new Int32Array(256);
const POP_HI = new Int32Array(256);
const POP_LO = new Int32Array(256);

(function iniciarTabelasRabin(): void {
  const bit63 = 1n << 63n;
  const mask64 = (1n << 64n) - 1n;
  for (let i = 0; i < 256; i++) {
    let r = BigInt(i);
    for (let k = 0; k < 63; k++) {
      r <<= 1n;
      if (r & bit63) r ^= RABIN_POLY;
    }
    const push = ((BigInt(i) << 63n) ^ r) & mask64;
    PUSH_HI[i] = Number((push >> 32n) & 0xffffffffn) | 0;
    PUSH_LO[i] = Number(push & 0xffffffffn) | 0;
    let pop = r;
    for (let k = 63; k < 63 * 8; k++) {
      pop <<= 1n;
      if (pop & bit63) pop ^= RABIN_POLY;
    }
    POP_HI[i] = Number((pop >> 32n) & 0xffffffffn) | 0;
    POP_LO[i] = Number(pop & 0xffffffffn) | 0;
  }
})();

export type MotivoBlockmap = 'formato' | 'nao-compensa' | 'sem-206' | 'base-mudou' | 'integridade';

export class ErroBlockmap extends Error {
  readonly motivo: MotivoBlockmap;
  constructor(motivo: MotivoBlockmap, detalhe = '') {
    super(detalhe ? `${motivo}: ${detalhe}` : motivo);
    this.motivo = motivo;
  }
}

export interface BlocoDoMapa {
  readonly offset: number;
  readonly tamanho: number;
  readonly checksum: string;
}

export interface BlocoLocal {
  readonly offset: number;
  readonly tamanho: number;
}

export const checksumDoBloco = (bytes: Uint8Array): string => Buffer.from(blake2b(bytes, { dkLen: 18 })).toString('base64');

/**
 * Passa um arquivo pelo cortador Rabin padrão (`8/16/32 KiB`), com ~32 KiB de memória, chamando `aoBloco` a cada bloco.
 * Devolve o tamanho total e o SHA-256 hex do arquivo lido.
 */
export async function partirArquivoRabin(
  caminho: string,
  aoBloco: (offset: number, tamanho: number, checksum: string) => void,
): Promise<{ tamanho: number; sha256: string }> {
  const hash = createHash('sha256');
  const buf = Buffer.allocUnsafe(BLOCO_MAX);
  const janela = new Uint8Array(RABIN_JANELA);
  const pular = BLOCO_MIN - RABIN_JANELA;
  let n = 0;
  let hi = 0;
  let lo = 0;
  let wpos = 0;
  let offsetBloco = 0;
  let total = 0;

  const emitir = (): void => {
    aoBloco(offsetBloco, n, checksumDoBloco(buf.subarray(0, n)));
    offsetBloco += n;
    n = 0;
    hi = 0;
    lo = 0;
    janela.fill(0);
    wpos = 0;
  };

  await new Promise<void>((ok, erro) => {
    const rs = createReadStream(caminho, { highWaterMark: 256 * 1024 });
    rs.on('data', (pedaco: Buffer | string) => {
      const c = Buffer.isBuffer(pedaco) ? pedaco : Buffer.from(pedaco);
      hash.update(c);
      total += c.length;
      for (let i = 0; i < c.length; i++) {
        const b = c[i]!;
        buf[n++] = b;
        if (n <= pular) continue;
        if (n <= BLOCO_MIN) {
          janela[wpos] = b;
          wpos = (wpos + 1) % RABIN_JANELA;
          const topo = (hi >>> 23) & 0xff;
          const nhi = ((hi << 8) | (lo >>> 24)) & 0x7fffffff;
          const nlo = ((lo << 8) | b) & 0xffffffff;
          hi = (nhi ^ PUSH_HI[topo]!) | 0;
          lo = (nlo ^ PUSH_LO[topo]!) | 0;
          if (n === BLOCO_MIN && (lo & MASCARA) === MASCARA) emitir();
          continue;
        }
        const velho = janela[wpos]!;
        janela[wpos] = b;
        wpos = (wpos + 1) % RABIN_JANELA;
        hi = (hi ^ POP_HI[velho]!) | 0;
        lo = (lo ^ POP_LO[velho]!) | 0;
        const topo = (hi >>> 23) & 0xff;
        const nhi = ((hi << 8) | (lo >>> 24)) & 0x7fffffff;
        const nlo = ((lo << 8) | b) & 0xffffffff;
        hi = (nhi ^ PUSH_HI[topo]!) | 0;
        lo = (nlo ^ PUSH_LO[topo]!) | 0;
        if ((lo & MASCARA) === MASCARA || n >= BLOCO_MAX) emitir();
      }
    });
    rs.on('end', () => {
      if (n > 0) emitir();
      ok();
    });
    rs.on('error', erro);
  });

  return { tamanho: total, sha256: hash.digest('hex') };
}

/**
 * Gera um arquivo `.blockmap` v2 (gzip) idêntico ao do `electron-builder` 26. Usado no Linux para o `Ekfrase.AppImage`
 * (onde o `electron-builder` só embute o mapa no fim do binário) e nos testes.
 */
export async function gerarBlockmap(entrada: string, saida: string): Promise<{ tamanho: number; blocos: number; sha256: string }> {
  const checksums: string[] = [];
  const sizes: number[] = [];
  const { tamanho, sha256 } = await partirArquivoRabin(entrada, (_off, tam, cs) => {
    sizes.push(tam);
    checksums.push(cs);
  });
  const json = JSON.stringify({ version: '2', files: [{ name: 'file', offset: 0, checksums, sizes }] });
  const gz = gzipSync(Buffer.from(json), { level: 9 });
  await writeFile(saida, gz);
  return { tamanho, blocos: sizes.length, sha256 };
}

/**
 * Lê e valida um `.blockmap` v2 comprimido com gzip, exigindo que a soma dos blocos bata exatamente `tamanhoEsperado`
 * (o tamanho do binário no manifesto assinado).
 */
export function lerBlockmap(gzBytes: Uint8Array, tamanhoEsperado: number): BlocoDoMapa[] {
  if (!Number.isSafeInteger(tamanhoEsperado) || tamanhoEsperado <= 0) throw new ErroBlockmap('formato', 'tamanho esperado');
  let texto: string;
  try {
    texto = gunzipSync(gzBytes, { maxOutputLength: MAX_BLOCKMAP_JSON }).toString('utf8');
  } catch {
    throw new ErroBlockmap('formato', 'gzip');
  }
  let doc: unknown;
  try {
    doc = JSON.parse(texto);
  } catch {
    throw new ErroBlockmap('formato', 'json');
  }
  const d = doc as { version?: unknown; files?: unknown };
  if (!d || typeof d !== 'object' || d.version !== '2' || !Array.isArray(d.files) || d.files.length !== 1) {
    throw new ErroBlockmap('formato', 'cabecalho');
  }
  const f = d.files[0] as { offset?: unknown; sizes?: unknown; checksums?: unknown };
  if (!f || typeof f !== 'object' || f.offset !== 0 || !Array.isArray(f.sizes) || !Array.isArray(f.checksums)) {
    throw new ErroBlockmap('formato', 'arquivo');
  }
  const n = f.sizes.length;
  if (n === 0 || n > MAX_BLOCOS || f.checksums.length !== n) throw new ErroBlockmap('formato', 'contagem');
  const blocos: BlocoDoMapa[] = [];
  let offset = 0;
  for (let i = 0; i < n; i++) {
    const tam = f.sizes[i];
    const cs = f.checksums[i];
    if (typeof tam !== 'number' || !Number.isSafeInteger(tam) || tam <= 0 || tam > 4 * 1024 * 1024) {
      throw new ErroBlockmap('formato', 'bloco-tamanho');
    }
    if (typeof cs !== 'string' || !CHECKSUM_B64.test(cs)) throw new ErroBlockmap('formato', 'bloco-checksum');
    blocos.push({ offset, tamanho: tam, checksum: cs });
    offset += tam;
  }
  if (offset !== tamanhoEsperado) throw new ErroBlockmap('formato', `soma ${offset} != ${tamanhoEsperado}`);
  return blocos;
}

/** Indexa os blocos Rabin de uma cópia local (o instalador anterior ou o `$APPIMAGE`) em ~32 KiB de memória. */
export async function indexarBlocosLocais(caminho: string): Promise<Map<string, BlocoLocal>> {
  const info = await stat(caminho);
  if (!info.isFile() || info.size <= 0) throw new ErroBlockmap('base-mudou', 'sem arquivo base');
  const mapa = new Map<string, BlocoLocal>();
  await partirArquivoRabin(caminho, (offset, tamanho, cs) => {
    if (!mapa.has(cs)) mapa.set(cs, { offset, tamanho });
  });
  return mapa;
}

export interface IntervaloRemoto {
  /** Posição inicial no arquivo novo (inclusiva). */
  readonly inicio: number;
  /** Posição final no arquivo novo (inclusiva, padrão HTTP `Range: bytes=inicio-fim`). */
  readonly fim: number;
  /** Índice do primeiro bloco do mapa coberto por este intervalo. */
  readonly primeiroBloco: number;
  /** Índice (exclusivo) depois do último bloco coberto por este intervalo. */
  readonly fimBloco: number;
}

export interface PlanoDiferencial {
  readonly tamanhoTotal: number;
  readonly bytesRemotos: number;
  readonly bytesReaproveitados: number;
  readonly intervalos: readonly IntervaloRemoto[];
  /** Vale a pena baixar por intervalos em vez do arquivo inteiro? */
  readonly compensa: boolean;
}

/**
 * Decide quais blocos saem do disco e quais vêm por HTTP `Range`. Junta blocos remotos vizinhos e fecha buracos locais
 * muito pequenos (evitando centenas de pedidos HTTP), até `maxIntervalos` pedidos.
 */
export function planejarDiferenca(
  alvo: readonly BlocoDoMapa[],
  base: ReadonlyMap<string, BlocoLocal>,
  o: { maxIntervalos?: number; gapMinimo?: number; gapMaximo?: number; limiteFracao?: number } = {},
): PlanoDiferencial {
  const maxIntervalos = o.maxIntervalos ?? 64;
  const gapMinimo = o.gapMinimo ?? BLOCO_MED;
  const gapMaximo = o.gapMaximo ?? 256 * 1024;
  const limiteFracao = o.limiteFracao ?? 0.85;
  const ultimo = alvo[alvo.length - 1];
  const tamanhoTotal = ultimo ? ultimo.offset + ultimo.tamanho : 0;

  let brutos: IntervaloRemoto[] = [];
  for (let i = 0; i < alvo.length; i++) {
    const b = alvo[i]!;
    const local = base.get(b.checksum);
    if (local && local.tamanho === b.tamanho) continue;
    const fim = b.offset + b.tamanho - 1;
    const ant = brutos[brutos.length - 1];
    if (ant && b.offset - (ant.fim + 1) <= gapMinimo) {
      brutos[brutos.length - 1] = { inicio: ant.inicio, fim, primeiroBloco: ant.primeiroBloco, fimBloco: i + 1 };
    } else {
      brutos.push({ inicio: b.offset, fim, primeiroBloco: i, fimBloco: i + 1 });
    }
  }

  // Se ainda houver intervalos demais, fecha primeiro os menores vãos locais (até gapMaximo)
  while (brutos.length > maxIntervalos) {
    let melhorIdx = -1;
    let menorGap = Infinity;
    for (let i = 0; i + 1 < brutos.length; i++) {
      const gap = brutos[i + 1]!.inicio - (brutos[i]!.fim + 1);
      if (gap <= gapMaximo && gap < menorGap) {
        menorGap = gap;
        melhorIdx = i;
      }
    }
    if (melhorIdx < 0) break;
    const esq = brutos[melhorIdx]!;
    const dir = brutos[melhorIdx + 1]!;
    brutos.splice(melhorIdx, 2, { inicio: esq.inicio, fim: dir.fim, primeiroBloco: esq.primeiroBloco, fimBloco: dir.fimBloco });
  }

  let bytesRemotos = 0;
  for (const r of brutos) bytesRemotos += r.fim - r.inicio + 1;
  const bytesReaproveitados = tamanhoTotal - bytesRemotos;
  const compensa = tamanhoTotal > 0 && brutos.length <= maxIntervalos && bytesRemotos < tamanhoTotal * limiteFracao;
  return { tamanhoTotal, bytesRemotos, bytesReaproveitados, intervalos: brutos, compensa };
}

async function baixarIntervalo(
  buscar: Buscar,
  url: string,
  inicio: number,
  fim: number,
  o: { agente?: string; tentativas?: number; parado?: number; sinal?: AbortSignal; aoPedaco?: (n: number) => void },
): Promise<Buffer> {
  const esperado = fim - inicio + 1;
  const tentativas = o.tentativas ?? 4;
  for (let t = 0; ; t++) {
    if (o.sinal?.aborted) throw new ErroBaixar('cancelado');
    const parar = new AbortController();
    const repassar = () => parar.abort();
    o.sinal?.addEventListener('abort', repassar);
    let silencio = setTimeout(() => parar.abort(), o.parado ?? 45_000);
    const vivo = () => {
      clearTimeout(silencio);
      silencio = setTimeout(() => parar.abort(), o.parado ?? 45_000);
    };
    let enviadosNesta = 0;
    try {
      const r = await buscar(url, {
        headers: { 'user-agent': o.agente ?? AGENTE, range: `bytes=${inicio}-${fim}` },
        signal: parar.signal,
      });
      vivo();
      // Servidor que ignora Range e devolve 200 não serve para download diferencial (volta ao download inteiro)
      if (r.status === 200) throw new ErroBlockmap('sem-206', 'HTTP 200');
      if (r.status !== 206) {
        if (r.status < 500 && r.status !== 429) throw new ErroBaixar('sem-rede', `HTTP ${r.status}`);
        throw new Error(`HTTP ${r.status}`);
      }
      if (!r.body) throw new Error('sem corpo');
      const saida = Buffer.allocUnsafe(esperado);
      let pos = 0;
      for await (const pedaco of r.body as unknown as AsyncIterable<Uint8Array>) {
        if (pos + pedaco.length > esperado) throw new ErroBlockmap('sem-206', 'intervalo maior que o pedido');
        saida.set(pedaco, pos);
        pos += pedaco.length;
        enviadosNesta += pedaco.length;
        o.aoPedaco?.(pedaco.length);
        vivo();
      }
      if (pos !== esperado) throw new Error(`intervalo curto: ${pos} de ${esperado}`);
      return saida;
    } catch (e) {
      // Desfaz o progresso parcial desta tentativa antes de tentar de novo
      if (enviadosNesta > 0) o.aoPedaco?.(-enviadosNesta);
      if (e instanceof ErroBlockmap || e instanceof ErroBaixar) throw e;
      if (o.sinal?.aborted) throw new ErroBaixar('cancelado');
      if (t + 1 >= tentativas) throw new ErroBaixar('sem-rede', (e as Error).message);
      await esperar(Math.min(10_000, 1000 * 2 ** t), o.sinal);
    } finally {
      clearTimeout(silencio);
      o.sinal?.removeEventListener('abort', repassar);
    }
  }
}

export interface OpcoesBaixarBlockmap {
  url: string;
  destino: string;
  tamanho: number;
  sha256: string;
  blockmapGz: Uint8Array;
  baseLocal: string;
  agente?: string;
  sinal?: AbortSignal;
  tentativas?: number;
  parado?: number;
  aoPlano?: (plano: PlanoDiferencial) => void;
  aoBaixar?: (feito: number, total: number) => void;
}

export interface ResultadoDiferencial {
  readonly baixados: number;
  readonly reaproveitados: number;
  readonly total: number;
  readonly intervalos: number;
}

/**
 * Reconstrói `destino` juntando os blocos que já estão em `baseLocal` com só os intervalos que mudaram em `url`.
 * Confere o BLAKE2b de cada bloco (local e remoto) e o SHA-256 final do arquivo inteiro antes de trocar o nome.
 */
export async function baixarComBlockmap(buscar: Buscar, o: OpcoesBaixarBlockmap): Promise<ResultadoDiferencial> {
  const alvo = lerBlockmap(o.blockmapGz, o.tamanho);
  const indice = await indexarBlocosLocais(o.baseLocal);
  const plano = planejarDiferenca(alvo, indice);
  if (!plano.compensa) throw new ErroBlockmap('nao-compensa', `${plano.bytesRemotos}/${plano.tamanhoTotal} em ${plano.intervalos.length} intervalos`);
  o.aoPlano?.(plano);
  o.aoBaixar?.(0, plano.bytesRemotos);

  const tmp = `${o.destino}.dif`;
  rmSync(tmp, { force: true });
  const hashFinal = createHash('sha256');
  let baixados = 0;
  let relatarUltimo = 0;
  const somarProgresso = (delta: number) => {
    baixados = Math.max(0, baixados + delta);
    if (Math.abs(baixados - relatarUltimo) >= 256 * 1024 || baixados === plano.bytesRemotos) {
      relatarUltimo = baixados;
      o.aoBaixar?.(baixados, plano.bytesRemotos);
    }
  };

  const fhBase = await open(o.baseLocal, 'r').catch(() => {
    throw new ErroBlockmap('base-mudou', 'abrir base');
  });
  let fhOut: Awaited<ReturnType<typeof open>> | null = null;
  try {
    fhOut = await open(tmp, 'w');
    let idxIntervalo = 0;
    let i = 0;
    const bufLocal = Buffer.allocUnsafe(BLOCO_MAX);

    const copiarBlocoLocal = async (b: BlocoDoMapa): Promise<void> => {
      const loc = indice.get(b.checksum);
      if (!loc || loc.tamanho !== b.tamanho) throw new ErroBlockmap('base-mudou', 'bloco sumiu');
      const fatia = b.tamanho <= bufLocal.length ? bufLocal.subarray(0, b.tamanho) : Buffer.allocUnsafe(b.tamanho);
      const lido = await fhBase.read(fatia, 0, b.tamanho, loc.offset);
      if (lido.bytesRead !== b.tamanho || checksumDoBloco(fatia) !== b.checksum) {
        throw new ErroBlockmap('base-mudou', 'bloco local alterado');
      }
      hashFinal.update(fatia);
      await fhOut!.write(fatia, 0, b.tamanho);
    };

    while (i < alvo.length) {
      const inter = plano.intervalos[idxIntervalo];
      if (!inter || i < inter.primeiroBloco) {
        await copiarBlocoLocal(alvo[i]!);
        i++;
        continue;
      }
      const dadosRemotos = await baixarIntervalo(buscar, o.url, inter.inicio, inter.fim, {
        ...(o.agente ? { agente: o.agente } : {}),
        ...(o.tentativas ? { tentativas: o.tentativas } : {}),
        ...(o.parado ? { parado: o.parado } : {}),
        ...(o.sinal ? { sinal: o.sinal } : {}),
        aoPedaco: somarProgresso,
      });
      for (let k = inter.primeiroBloco; k < inter.fimBloco; k++) {
        const b = alvo[k]!;
        const rel = b.offset - inter.inicio;
        const fatia = dadosRemotos.subarray(rel, rel + b.tamanho);
        if (fatia.length !== b.tamanho || checksumDoBloco(fatia) !== b.checksum) {
          throw new ErroBlockmap('integridade', `bloco remoto ${k}`);
        }
        hashFinal.update(fatia);
      }
      await fhOut.write(dadosRemotos, 0, dadosRemotos.length);
      i = inter.fimBloco;
      idxIntervalo++;
    }

    await fhOut.datasync();
    await fhOut.close();
    fhOut = null;
  } catch (e) {
    if (fhOut) await fhOut.close().catch(() => undefined);
    rmSync(tmp, { force: true });
    if ((e as NodeJS.ErrnoException).code === 'ENOSPC') throw new ErroBaixar('sem-espaco');
    throw e;
  } finally {
    await fhBase.close().catch(() => undefined);
  }

  if (hashFinal.digest('hex') !== o.sha256) {
    rmSync(tmp, { force: true });
    throw new ErroBlockmap('integridade', 'sha256 final');
  }
  o.aoBaixar?.(plano.bytesRemotos, plano.bytesRemotos);
  await rename(tmp, o.destino);
  return {
    baixados: plano.bytesRemotos,
    reaproveitados: plano.bytesReaproveitados,
    total: plano.tamanhoTotal,
    intervalos: plano.intervalos.length,
  };
}
