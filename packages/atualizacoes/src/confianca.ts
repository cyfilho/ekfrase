// SPDX-License-Identifier: MPL-2.0

/**
 * A CONFIANÇA DE UM APARELHO (docs/protocolo/chaves/README.md §5 e §6; docs/ATUALIZACOES.md §7): as chaves em que o app
 * confia para o lacre, que partem da gênese (`chave.ts`) e andam pelos avisos de chave nova (`aviso.ts`). A
 * `GuardaDeChaves` junta os avisos de fábrica (`cadeia.ts`), os de pastas só de leitura (no Writer OS, os que o serviço
 * root guardou na partição de boot), os que ela mesma guardou (`arquivo`) e os que vêm num Release, e guarda os novos.
 * O que foi guardado é conferido de novo a cada vez: um arquivo estragado ou mexido só volta à confiança de fábrica.
 */
import { closeSync, existsSync, lstatSync, mkdirSync, openSync, readdirSync, readFileSync, readSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { chavesCom, juntarCadeia, nomeDoAviso, RE_NOME_AVISO, TAMANHO_MAXIMO_AVISO, type AvisoAssinado, type Cadeia, type Confianca, type Papel } from './aviso.ts';
import { baixarTexto, type Buscar } from './baixar.ts';
import { AVISOS_DE_FABRICA } from './cadeia.ts';
import { GENESE } from './chave.ts';

let fabrica: Confianca | null = null;

/** A confiança com que esta versão dos apps nasce: a gênese e os avisos de fábrica. */
export function confiancaDeFabrica(): Confianca {
  fabrica ??= juntarCadeia(GENESE, [AVISOS_DE_FABRICA]).confianca;
  return structuredClone(fabrica);
}

/** Lê um arquivo até `TAMANHO_MAXIMO_AVISO + 1` bytes (o resto não importa: maior que isso já é recusado). */
function lerPouco(arquivo: string): string {
  const fd = openSync(arquivo, 'r');
  try {
    const b = Buffer.alloc(TAMANHO_MAXIMO_AVISO + 1);
    const n = readSync(fd, b, 0, b.length, 0);
    return b.subarray(0, n).toString('utf8');
  } finally {
    closeSync(fd);
  }
}

/** Os avisos de uma pasta (`ekfrase-chave-NNNN.aviso.json` com o `.minisig` ao lado; links e pastas não contam). */
export function lerPastaDeAvisos(pasta: string): AvisoAssinado[] {
  let nomes: string[];
  try {
    nomes = readdirSync(pasta);
  } catch {
    return [];
  }
  const saida: AvisoAssinado[] = [];
  for (const nome of nomes) {
    const m = RE_NOME_AVISO.exec(nome);
    if (!m) continue;
    const a = join(pasta, nome);
    const s = `${a}.minisig`;
    try {
      if (!lstatSync(a).isFile() || !lstatSync(s).isFile()) continue;
      saida.push({ n: Number(m[1]), texto: lerPouco(a), minisig: lerPouco(s) });
    } catch {
      // sem a assinatura: não conta
    }
  }
  return saida.sort((x, y) => x.n - y.n);
}

/** Grava avisos numa pasta (a casca do Writer OS os põe ao lado da atualização baixada, para o serviço root). */
export function gravarPastaDeAvisos(pasta: string, avisos: readonly AvisoAssinado[]): void {
  mkdirSync(pasta, { recursive: true });
  for (const a of avisos) {
    writeFileSync(join(pasta, nomeDoAviso(a.n)), a.texto);
    writeFileSync(join(pasta, `${nomeDoAviso(a.n)}.minisig`), a.minisig);
  }
}

function lerGuardados(arquivo: string | null): AvisoAssinado[] {
  if (!arquivo || !existsSync(arquivo)) return [];
  try {
    const j = JSON.parse(readFileSync(arquivo, 'utf8')) as { avisos?: unknown };
    if (!Array.isArray(j.avisos)) return [];
    return j.avisos.filter((a): a is AvisoAssinado => !!a && typeof a.n === 'number' && Number.isInteger(a.n) && typeof a.texto === 'string' && typeof a.minisig === 'string');
  } catch {
    return [];
  }
}

export interface OpcoesGuarda {
  /** De onde a cadeia parte (padrão: a gênese da Ekfrase; na imagem de teste do Writer OS, a de teste). */
  genese?: Confianca;
  /** Os avisos que vêm dentro do app (padrão: os de `cadeia.ts`). */
  deFabrica?: readonly AvisoAssinado[];
  /** Pastas só de leitura com avisos (no Writer OS, `/run/live/medium/ekfrase-avisos`, que o serviço root grava). */
  pastas?: readonly string[];
  /** Onde guardar os avisos aprendidos (`null` = só na memória). */
  arquivo?: string | null;
  /** Chaves de lançamentos a mais (o texto do `.pub`; só os testes e o sistema simulado). */
  extras?: readonly string[];
}

export class GuardaDeChaves {
  private readonly genese: Confianca;
  private readonly fabrica: readonly AvisoAssinado[];
  private readonly nFabrica: number;
  private readonly o: OpcoesGuarda;
  /** Os avisos aprendidos nesta abertura (já conferidos; valem mesmo sem `arquivo`). */
  private memoria: AvisoAssinado[] = [];
  private cadeia: Cadeia;

  constructor(o: OpcoesGuarda = {}) {
    this.o = o;
    this.genese = o.genese ?? GENESE;
    this.fabrica = o.deFabrica ?? AVISOS_DE_FABRICA;
    // a cadeia de fábrica é parte do app: se ela não fecha, é defeito de montagem (melhor falhar já)
    const deFabrica = juntarCadeia(this.genese, [this.fabrica]);
    this.nFabrica = deFabrica.confianca.n;
    this.cadeia = deFabrica;
    this.recarregar();
  }

  /** Lê de novo as pastas e o arquivo (o serviço root do Writer OS pode ter guardado avisos novos). */
  recarregar(): void {
    const pastas = (this.o.pastas ?? []).map(lerPastaDeAvisos);
    const guardados = lerGuardados(this.o.arquivo ?? null);
    for (const fontes of [
      [this.fabrica, this.memoria, ...pastas, guardados],
      [this.fabrica, this.memoria, ...pastas],
      [this.fabrica, this.memoria],
      [this.fabrica],
    ]) {
      try {
        this.cadeia = juntarCadeia(this.genese, fontes);
        return;
      } catch {
        // o que foi guardado não fecha a cadeia: fica de fora (a de fábrica sempre fecha)
      }
    }
  }

  /** A confiança de agora. */
  agora(): Confianca {
    return structuredClone(this.cadeia.confianca);
  }

  /** As chaves (o texto do `.pub`) com o papel `papel`; as de lançamentos com as `extras`. */
  chaves(papel: Papel = 'lancamentos'): string[] {
    const c = chavesCom(this.cadeia.confianca, papel);
    return papel === 'lancamentos' ? [...c, ...(this.o.extras ?? [])] : c;
  }

  /** Os avisos da cadeia de agora que não vieram com o app (os que o serviço root do Writer OS precisa receber). */
  alemDaFabrica(): AvisoAssinado[] {
    return this.cadeia.usados.filter((u) => u.aviso.n > this.nFabrica).map((u) => ({ ...u.aviso }));
  }

  /**
   * Junta `novos` à cadeia (tudo ou nada; um erro é `ErroAviso` e a confiança não muda) e guarda o que entrou.
   * Devolve quantos avisos novos passaram a valer.
   */
  adotar(novos: readonly AvisoAssinado[]): number {
    this.recarregar();
    const antes = this.cadeia.confianca.n;
    // a cadeia de agora (a que vale) e os novos: um novo com o número de um que já vale e bytes diferentes é conflito
    const c = juntarCadeia(this.genese, [this.cadeia.usados.map((u) => u.aviso), novos]);
    this.cadeia = c;
    if (c.confianca.n <= antes) return 0;
    this.memoria = this.alemDaFabrica();
    const arquivo = this.o.arquivo;
    if (arquivo) {
      mkdirSync(dirname(arquivo), { recursive: true });
      writeFileSync(`${arquivo}.novo`, `${JSON.stringify({ avisos: this.memoria }, null, 2)}\n`);
      renameSync(`${arquivo}.novo`, arquivo);
    }
    return c.confianca.n - antes;
  }

  /**
   * Os avisos de um Release (`ekfrase-chave-NNNN.aviso.json` + `.minisig`, docs/protocolo/chaves/README.md §6): baixa os
   * de número maior ou igual ao de agora (o igual, para ver se é da mesma cadeia) e os adota. Devolve quantos entraram.
   */
  async doLancamento(l: { arquivos: readonly { nome: string; url: string }[] }, buscar: Buscar, agente?: string): Promise<number> {
    const desde = Math.max(1, this.cadeia.confianca.n);
    const lista: { n: number; url: string; sig: string }[] = [];
    for (const a of l.arquivos) {
      const m = RE_NOME_AVISO.exec(a.nome);
      const sig = m && l.arquivos.find((x) => x.nome === `${a.nome}.minisig`);
      if (m && sig && Number(m[1]) >= desde) lista.push({ n: Number(m[1]), url: a.url, sig: sig.url });
    }
    if (!lista.length) return 0;
    lista.sort((x, y) => x.n - y.n);
    const avisos: AvisoAssinado[] = [];
    for (const x of lista.slice(0, 32)) {
      const o = { maximo: 2 * TAMANHO_MAXIMO_AVISO, ...(agente ? { agente } : {}) };
      avisos.push({ n: x.n, texto: await baixarTexto(buscar, x.url, o), minisig: await baixarTexto(buscar, x.sig, o) });
    }
    return this.adotar(avisos);
  }
}
