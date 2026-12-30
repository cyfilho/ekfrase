// SPDX-License-Identifier: MPL-2.0

/**
 * O Notas no núcleo, no navegador (`@ekfrase/notas/navegador`; X7-2, levado ao pacote na X7-3 para o app `ekfrase.com/notas/`
 * e o Writer usarem o mesmo; `docs/notas/PLANO.md` §10.2): as `Dependencias` do `NotasNoNucleo` são as comuns
 * a todo app (`@ekfrase/interface/nucleo-no-navegador.ts`), com e sem conta.
 *
 * - **Com a conta** (as chaves abertas aqui): o IndexedDB da pessoa, o porteiro com os aparelhos da conta (que pergunta
 *   de novo à ponte ao ver um aparelho desconhecido), as abas e a `TransportePonte`, **só se a ponte diz `grava`** (o
 *   interruptor `docs_para_todos`) ou se este navegador já gravou antes. Sem isso, as notas ficam só no aparelho, com o
 *   aviso; quando o interruptor ligar, vão à nuvem sozinhas (a mesma pessoa, os mesmos documentos).
 * - **Sem conta:** uma identidade SÓ DESTE APARELHO (uma pessoa e um aparelho sorteados aqui, guardados no
 *   `localStorage`), sem caminho nenhum para fora. Ao entrar na conta, `levarParaAConta` copia as notas daqui para o
 *   caderno da conta (`copiarPara`, os mesmos ids) e apaga a cópia daqui.
 *
 * **Na casca do computador e no Writer OS** (X7-3), o app passa as `OpcoesDoNavegador`: os documentos no SQLite cifrado da
 * casca (`abrirArmazem`/`apagarArmazem`, pelo `ArmazemPelaPonte`) e a identidade sem conta no cofre (`guarda`), no lugar do
 * IndexedDB e do `localStorage`.
 */
import { chaves } from '@ekfrase/interface';
import { chavesDaConta, contaGrava, lembrarQueGrava, ligarNucleoNoNavegador, semConta } from '@ekfrase/interface/nucleo-no-navegador.ts';
import { paraATroca, type AppDaTroca } from '@ekfrase/interface/troca-por-midia.ts';
import { NotasNoNucleo } from '@ekfrase/notas';
import type { Armazem, GuardaDeTextos } from '@ekfrase/sincronia';

/** Onde as notas moram agora: na nuvem (e aqui), só neste aparelho (com conta, sem o `grava`), sem conta. */
export type Onde = 'nuvem' | 'aparelho' | 'sem-conta';

export interface NotasLigadas {
  readonly notas: NotasNoNucleo;
  readonly onde: Onde;
  /**
   * FB-0070: os envelopes que chegaram e este aparelho recusou, por motivo (só com a conta). `sem-chave` e `decifrar` = faltam
   * aqui chaves mais novas: o que os outros aparelhos escreveram não abre (o app avisa e pede a senha).
   */
  readonly recusados?: () => Readonly<Record<string, number>>;
  /** O caderno inteiro, para a sincronia por uma mídia (só com a conta). */
  readonly troca?: AppDaTroca;
  /** Avisa quando uma recusa nova chega (a tela olha os `recusados` de novo). */
  readonly aoRecusar?: (f: () => void) => () => void;
}

/** Os motivos de recusa que dizem "faltam chaves neste aparelho" (FB-0070). */
export const RECUSAS_DE_CHAVE: readonly string[] = ['sem-chave', 'decifrar'];

/**
 * Os detalhes técnicos do Notas para o balão de feedback (FB-0070; nada de texto, chave nem e-mail): onde as notas moram,
 * as chaves neste aparelho, a geração da conta e a daqui, as recusas por motivo, a rede e quantas notas o caderno tem.
 */
export function diagnosticoDasNotas(l: NotasLigadas | null): string {
  const e = chaves.estadoDasChaves();
  const aqui = [...chaves.geracoesDesteAparelho().keys()];
  const rede = l?.notas.estadoDaRede() ?? null;
  const recusas = Object.entries(l?.recusados?.() ?? {})
    .map(([m, n]) => `${m}=${n}`)
    .join(' ');
  return [
    `notas: onde=${l?.onde ?? 'desligado'} chaves=${chaves.chavesAqui()}`,
    `geracao: conta=${e?.geracao ?? '?'} aqui=${aqui.length ? Math.max(...aqui) : 0} sessao-no-aparelho=${e?.aparelho ? (e.aparelho === chaves.aparelhoParaDocumentos()?.identidade.endereco ? 'sim' : 'outro') : 'nao'}`,
    `recusados: ${recusas || 'nenhum'}`,
    `rede: lider=${rede ? (rede.lider ? 'sim' : 'nao') : '?'} caminhos=${rede ? rede.caminhos.map((c) => `${c.id}:${c.capacidade.disponivel ? 'ligado' : c.capacidade.porque}`).join(',') || 'nenhum' : '?'} avisos=${rede?.avisos.length ?? 0}`,
    `caderno: notas=${l ? l.notas.notas().length : '?'} lixeira=${l ? l.notas.quantasNaLixeira() : '?'} conflitos=${l ? l.notas.ciclo.perguntas().length : '?'}`,
  ].join('\n');
}

/** Quantos envelopes não abriram aqui por falta de chave. */
export function semChave(l: NotasLigadas | null): number {
  const r = l?.recusados?.() ?? {};
  return RECUSAS_DE_CHAVE.reduce((n, m) => n + (r[m] ?? 0), 0);
}

/** Onde guardar um texto pequeno (a identidade sem conta): o `localStorage`, ou o cofre da casca. */
export type Guarda = GuardaDeTextos;

/** O que muda fora do navegador comum (a casca do computador e o Writer OS). Sem nada, o IndexedDB e o `localStorage`. */
export interface OpcoesDoNavegador {
  /** Abre o armazém dos documentos de uma pessoa. */
  readonly abrirArmazem?: (pessoa: string) => Promise<Armazem>;
  /** Apaga o armazém de uma pessoa (as notas sem conta, depois de levadas à conta). */
  readonly apagarArmazem?: (pessoa: string) => Promise<void>;
  /** Onde fica a identidade sem conta. */
  readonly guarda?: Guarda;
}

const GRAVOU = 'ekfrase.notas.grava.';
const LOCAL = 'ekfrase.notas.local';

const daqui = (o: OpcoesDoNavegador) => semConta(LOCAL, o);

/** Liga as notas da conta, ou `null` (sem conta, ou as chaves da conta não estão abertas aqui). Nunca lança. */
export async function ligarDaConta(o: OpcoesDoNavegador = {}): Promise<NotasLigadas | null> {
  try {
    const abertas = await chavesDaConta();
    if (!abertas) return null;
    const { pessoa } = abertas.ap;
    const { grava } = await contaGrava(GRAVOU, pessoa);
    const nav = await ligarNucleoNoNavegador(abertas, { grava, abrirArmazem: o.abrirArmazem });
    const recusados: Record<string, number> = {};
    const aoRecusar = new Set<() => void>();
    const notas = await NotasNoNucleo.ligar({
      ...nav.dependencias,
      rico: true,
      aoRecusar: (m) => {
        recusados[m] = (recusados[m] ?? 0) + 1;
        for (const f of aoRecusar) f();
      },
    });
    nav.aoAprender(() => {
      void notas.porteiroMudou();
      void notas.sincronizarAgora().catch(() => undefined);
    });
    if (grava) lembrarQueGrava(GRAVOU, pessoa);
    return {
      notas,
      onde: grava ? 'nuvem' : 'aparelho',
      troca: paraATroca(notas, nav),
      recusados: () => ({ ...recusados }),
      aoRecusar: (f) => {
        aoRecusar.add(f);
        return () => void aoRecusar.delete(f);
      },
    };
  } catch {
    return null;
  }
}

// ---------- sem conta: uma identidade só deste aparelho ----------

/** Já há notas sem conta neste navegador? */
export const temNotasSemConta = (o: OpcoesDoNavegador = {}): boolean => daqui(o).existe();

async function ligarLocal(o: OpcoesDoNavegador, criar: boolean): Promise<NotasLigadas | null> {
  const d = await daqui(o).dependencias(criar);
  return d ? { notas: await NotasNoNucleo.ligar({ ...d, rico: true }), onde: 'sem-conta' } : null;
}

/** Liga as notas sem conta (cria a identidade deste aparelho na primeira vez). */
export async function ligarSemConta(o: OpcoesDoNavegador = {}): Promise<NotasLigadas> {
  return (await ligarLocal(o, true)) as NotasLigadas;
}

/**
 * Entrou na conta: as notas de sem conta (se houver) vão para o caderno da conta, e a cópia daqui sai (o banco e a
 * identidade). Devolve quantas foram; 0 se não havia nada.
 */
export async function levarParaAConta(conta: NotasNoNucleo, o: OpcoesDoNavegador = {}): Promise<number> {
  const local = await ligarLocal(o, false);
  if (!local) return 0;
  let n: number;
  try {
    n = await local.notas.copiarPara(conta);
    await conta.descarregar();
  } finally {
    await local.notas.fechar();
  }
  // só depois de copiar tudo (se a cópia falhou, as notas daqui ficam para a próxima vez)
  await daqui(o).apagar();
  return n;
}
