// SPDX-License-Identifier: MPL-2.0

/**
 * A MIGRAÇÃO DOS MUNDOS DE ANTES (X6, parte 1; `docs/ARQUITETURA.md` §12.1 e §12.2): os mundos da nuvem antiga (o
 * `documentos/*` da ponte, o arquivo `.ekfr` inteiro) e o rascunho deste navegador viram mundos do núcleo.
 *
 * - **Um aparelho migra e os outros recebem:** o índice guarda "o documento N da nuvem virou o mundo X" (`migrados`); o
 *   aparelho que chega depois vê isso (o índice chegou da nuvem antes) e não migra de novo.
 * - **O estado é refeito com o cliente deste aparelho** (R2e A4 e M3): o mundo antigo é lido pelo `loadFile` e escrito de
 *   novo, comando a comando, pelo `DocStore.fromSnapshot` dentro do documento do núcleo. O conteúdo fica igual (o teste
 *   compara o retrato), e a base que o aparelho fizer depois diz de que aparelho e sessão é cada cliente.
 * - **Nada é apagado:** a nuvem antiga fica só leitura (o Maker não grava mais lá) e o rascunho fica no navegador.
 * - O rascunho com mudanças que a nuvem não tinha (`sujo`) ganha da cópia da nuvem do mesmo mundo; o rascunho de um mundo
 *   que nunca foi à nuvem vira um mundo também. Ele migra uma vez por aparelho (`rascunhoFeito`).
 */
import { DocStore, loadFile } from '@ekfrase/maker-doc';
import type { MakerNoNucleo } from './nucleo';

export interface RascunhoAntigo {
  readonly bytes: Uint8Array;
  readonly nuvemId: number | null;
  readonly sujo: boolean;
}

export interface FonteAntiga {
  /** O rascunho deste navegador, se ainda não migrou daqui. */
  readonly rascunho: RascunhoAntigo | null;
  /** Os mundos da nuvem antiga (do mais novo ao mais velho); `null` = a nuvem não respondeu (tenta da próxima vez). */
  listar(): Promise<ReadonlyArray<{ readonly id: number }> | null>;
  abrir(id: number): Promise<Uint8Array | null>;
}

export interface Migrou {
  /** Os mundos que este aparelho migrou agora. */
  readonly mundos: readonly string[];
  /** Os que não abriram (o arquivo estragado): ficam na nuvem antiga, sem perder nada. */
  readonly falhas: number;
  /** A nuvem respondeu (senão, a migração dela fica para a próxima vez). */
  readonly nuvem: boolean;
  /** O rascunho deste navegador já foi tratado (migrado ou não precisava). */
  readonly rascunhoFeito: boolean;
  /** O mundo do rascunho com mudanças (o "da última vez" deste navegador), se houve. */
  readonly doRascunho: string | null;
}

/** Escreve um mundo antigo (os bytes do `.ekfr`) num mundo novo do núcleo. Devolve o id, ou `null` se não abriu. */
export async function migrarUm(nucleo: MakerNoNucleo, bytes: Uint8Array, nuvem: number | null): Promise<string | null> {
  let retrato;
  try {
    const antigo = loadFile(bytes).store;
    retrato = antigo.snapshot();
    antigo.destroy();
  } catch {
    return null;
  }
  const doc = await nucleo.criarMundo(nuvem);
  const store = DocStore.fromSnapshot(retrato, { doc: doc.y });
  nucleo.tocar(doc.id, store.getMeta().name);
  store.destroy();
  // o mundo sobe já (os outros aparelhos o veem no índice e precisam achá-lo na nuvem)
  await nucleo.sincronizarAgora();
  return doc.id;
}

export async function migrar(nucleo: MakerNoNucleo, f: FonteAntiga): Promise<Migrou> {
  const mundos: string[] = [];
  let falhas = 0;
  let doRascunho: string | null = null;
  const r = f.rascunho;
  const lista = await f.listar();
  if (lista) {
    // do mais velho ao mais novo: o mais novo fica por último (o "mudou" mais recente)
    for (const d of [...lista].reverse()) {
      if (nucleo.migrado(d.id) !== null) continue;
      const doRascunhoAqui = r?.sujo === true && r.nuvemId === d.id;
      const bytes = doRascunhoAqui ? r.bytes : await f.abrir(d.id);
      const id = bytes ? await migrarUm(nucleo, bytes, d.id) : null;
      if (!id) {
        falhas++;
        continue;
      }
      mundos.push(id);
      if (doRascunhoAqui) doRascunho = id;
    }
  }
  // o rascunho com mudanças que não entrou acima (o mundo nunca foi à nuvem, foi apagado lá, ou outro aparelho já o
  // migrou da cópia da nuvem, que não tem estas mudanças): vira um mundo à parte, para nada se perder
  if (lista && r?.sujo && doRascunho === null) {
    const id = await migrarUm(nucleo, r.bytes, null);
    if (id) {
      mundos.push(id);
      doRascunho = id;
    } else {
      falhas++;
    }
  }
  const rascunhoFeito = lista !== null || !r?.sujo;
  if (nucleo.aberto) await nucleo.fecharMundo();
  return { mundos, falhas, nuvem: lista !== null, rascunhoFeito, doRascunho };
}
