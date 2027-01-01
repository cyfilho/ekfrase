// SPDX-License-Identifier: MPL-2.0

/**
 * O APP INTEIRO NUMA MÍDIA (M1; `docs/ARQUITETURA.md` §7.6.1). O `Sincronizador` só conhece os espaços que o app abriu, e o Writer abre um
 * por história, o Maker um por mundo: quem levasse só os abertos deixaria o resto para trás. Aqui o app diz a lista de tudo o que tem.
 *
 * - **Levar** não abre nada: os envelopes saem do armazém como estão.
 * - **Trazer** precisa de cada espaço aberto por um instante, porque é o `Documento` que confere e aplica. O app abre (`comEspaco`), do mesmo
 *   jeito das visitas dele. O índice vem primeiro: é ele que conta de histórias que este aparelho ainda não conhecia. Por isso a lista é
 *   pedida de novo depois de cada rodada, até não aparecer mais nenhuma que o pacote tenha.
 */
import type { Armazem } from '@ekfrase/sincronia';
import { montarPacote, type EspacoNoPacote, type PacoteLido } from './pacote.ts';
import type { Aplicado, Levar, Sincronizador } from './sincronizador.ts';

export interface AppNaMidia {
  /** `writer`, `notas`, `maker`, `biblioteca`. */
  readonly app: string;
  readonly armazem: Armazem;
  /**
   * Todos os espaços que este aparelho conhece agora, os que levam a outros primeiro (o índice, a estante). Os documentos de cada um são os
   * da lista do app e os do ciclo de vida (`documentosDoCiclo` e o reservado): o fim de um documento também anda.
   */
  espacos(): Promise<readonly EspacoNoPacote[]>;
  /** Abre o espaço (ou usa o que já está aberto), espera o `f` e o deixa como estava. `false` = não dá para abrir este agora. */
  comEspaco(espaco: string, f: (s: Sincronizador) => Promise<void>): Promise<boolean>;
  /** Grava o que ainda está só na memória (o que a pessoa acabou de digitar). */
  descarregar?(): Promise<void>;
  /** Quantas coisas que a pessoa reconhece (notas, histórias, mundos) estes documentos são. Sem isto, a tela não diz um número. */
  contar?(docs: readonly DocNaMidia[]): number;
}

/** Um documento que foi numa mídia ou veio dela. */
export interface DocNaMidia {
  readonly espaco: string;
  readonly doc: string;
}

/** O app que tem um sincronizador só, sempre ligado, com todos os espaços dele abertos (o Notas, a Biblioteca). */
export function appDeUmSincronizador(o: { readonly app: string; readonly armazem: Armazem; readonly sinc: () => Sincronizador | null; readonly descarregar: () => Promise<void>; readonly contar?: AppNaMidia['contar'] }): AppNaMidia {
  const espacos = async () => (await o.sinc()?.espacosParaLevar()) ?? [];
  return {
    app: o.app,
    armazem: o.armazem,
    espacos,
    comEspaco: async (espaco, f) => {
      const s = o.sinc();
      if (!s || !(await espacos()).some((e) => e.espaco === espaco)) return false;
      await f(s);
      await o.descarregar();
      return true;
    },
    descarregar: o.descarregar,
    ...(o.contar ? { contar: o.contar } : {}),
  };
}

/** Dois núcleos do mesmo app, no mesmo armazém da pessoa, como um app só: uma mídia leva um arquivo por app. */
export function juntarNumApp(partes: readonly [AppNaMidia, ...AppNaMidia[]]): AppNaMidia {
  return {
    app: partes[0].app,
    armazem: partes[0].armazem,
    espacos: async () => (await Promise.all(partes.map((p) => p.espacos()))).flat(),
    comEspaco: async (espaco, f) => {
      for (const p of partes) if ((await p.espacos()).some((e) => e.espaco === espaco)) return p.comEspaco(espaco, f);
      return false;
    },
    descarregar: async () => {
      for (const p of partes) await p.descarregar?.();
    },
  };
}

/** Uma marca do que o aparelho tem do app: igual = nada mudou desde o último pacote. Não lê o conteúdo de nada. */
export async function marcaDoApp(a: AppNaMidia): Promise<string> {
  await a.descarregar?.();
  const partes: string[] = [];
  for (const e of await a.espacos()) {
    partes.push(e.espaco, String(e.lista?.registro.length ?? 0));
    for (const doc of [...e.docs].sort()) for (const m of await a.armazem.ultimos(doc)) partes.push(`${doc} ${m.aparelho} ${m.seq}`);
  }
  return partes.join('\n');
}

export interface LevarTudo extends Omit<Levar, 'app'> {
  /** Este aparelho sabe os fins definitivos pela nuvem (`Sincronizador.temNuvem`). */
  readonly temNuvem?: boolean;
}

/** O pacote de tudo o que é do app, ou só do que falta aos destinos (`jaTem`). */
export async function levarTudo(a: AppNaMidia, l: LevarTudo): Promise<Uint8Array> {
  await a.descarregar?.();
  return montarPacote({ ...l, app: a.app, armazem: a.armazem, espacos: await a.espacos() });
}

export interface TrouxeTudo extends Omit<Aplicado, 'docs'> {
  /** Os espaços em que entrou alguma coisa: são os que o app manda à nuvem, se tiver uma. */
  readonly mudaram: readonly string[];
  /** Os documentos em que entrou alguma coisa. */
  readonly vieram: readonly DocNaMidia[];
  /** Os que vieram no pacote e não puderam ser abertos aqui (o índice que falaria deles não veio, ou o app não conseguiu). */
  readonly semLugar: readonly string[];
}

/** Aplica um pacote já lido em todos os espaços do app. Um espaço que falha não segura os outros. */
export async function trazerTudo(a: AppNaMidia, pacote: PacoteLido, o: { readonly daPessoa: boolean }): Promise<TrouxeTudo> {
  const faltam = new Set([...pacote.envelopes.map((e) => e.espaco), ...Object.keys(pacote.listas), ...Object.keys(pacote.definitivos ?? {})]);
  const soma = { aceitos: 0, repetidos: 0, recusados: 0 };
  const mudaram: string[] = [];
  const vieram: DocNaMidia[] = [];
  const falharam = new Set<string>();
  for (let achou = true; achou && faltam.size > 0; ) {
    achou = false;
    for (const { espaco } of await a.espacos()) {
      if (!faltam.has(espaco)) continue;
      achou = true;
      faltam.delete(espaco);
      const abriu = await a
        .comEspaco(espaco, async (s) => {
          const r = await s.aplicar(pacote, { espacos: [espaco], daPessoa: o.daPessoa });
          soma.aceitos += r.aceitos;
          soma.repetidos += r.repetidos;
          soma.recusados += r.recusados;
          if (r.aceitos > 0) mudaram.push(espaco);
          for (const doc of r.docs) vieram.push({ espaco, doc });
        })
        .catch(() => false);
      if (!abriu) falharam.add(espaco);
    }
  }
  return { ...soma, mudaram, vieram, semLugar: [...falharam, ...faltam].sort() };
}
