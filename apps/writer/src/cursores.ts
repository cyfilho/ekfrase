// SPDX-License-Identifier: MPL-2.0

/**
 * Os cursores de quem está na mesma cena (R2e B4, RA-4/B1), sem a folha: o nome e a cor saem SÓ da lista assinada de
 * membros (`identidade`). O nome que o aparelho do outro anuncia na presença (`tela.nome`) não entra: sem nome na lista,
 * `semNome` (o "Alguém" dos crachás e das Alterações, ou "Comentador", entre comentadores e leitores). Fica fora do `Escrever.tsx` para o teste não carregar o CodeMirror.
 */
import type { CursorRemoto } from './editor.ts';

/** O que a presença de outro aparelho traz (o `Presente` do `@ekfrase/sincronia`, sem a `tela`). */
export interface PresencaDeOutro {
  readonly cliente: number;
  readonly aparelho: string;
  readonly estado: Readonly<Record<string, unknown>>;
}

export interface Identidade {
  readonly pessoa: string;
  readonly nome: string;
}

export function cursoresDosOutros(
  outros: readonly PresencaDeOutro[],
  identidade: (aparelho: string) => Identidade | null,
  semNome: string | ((pessoa: string) => string),
  cor: (pessoa: string) => number,
): CursorRemoto[] {
  const lista: CursorRemoto[] = [];
  for (const p of outros) {
    const ident = identidade(p.aparelho);
    if (!ident) continue;
    const cur = p.estado['cursor'];
    if (!cur || typeof cur !== 'object') continue;
    const c = cur as { formato?: unknown; anchor?: unknown; head?: unknown };
    if (!c.anchor || !c.head) continue;
    lista.push({
      id: `${ident.pessoa}:${p.cliente}`,
      nome: (ident.nome || (typeof semNome === 'string' ? semNome : semNome(ident.pessoa))).slice(0, 60),
      corIndice: cor(ident.pessoa),
      // W4: a folha rica marca o cursor com `formato: 2` (posições no `rico`); sem a marca, é a folha de antes
      formato: c.formato === 2 ? 2 : 1,
      anchor: c.anchor,
      head: c.head,
    });
  }
  return lista;
}
