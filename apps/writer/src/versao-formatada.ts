// SPDX-License-Identifier: MPL-2.0

/**
 * A VERSÃO FORMATADA (W3, `docs/writer/PLANO.md` §16.4): o histórico mostra uma versão da cena como a folha rica mostra (o
 * negrito é negrito, a citação recuada, a quebra de cena centrada), nos dois formatos: o Markdown da versão vira o documento
 * rico (`markdownParaRico`) e o esquema dele vira os elementos da página (o `toDOM` de cada nó, sem HTML em texto). Carregado
 * sob demanda pelo `Historico.tsx`, para a tela não levar o ProseMirror quando não precisa.
 */
import { esquemaRico, markdownParaRico } from '@ekfrase/rico';
import { DOMSerializer } from 'prosemirror-model';

export function pintarVersao(el: HTMLElement, texto: string): void {
  el.replaceChildren(DOMSerializer.fromSchema(esquemaRico).serializeFragment(markdownParaRico(texto).content));
}
