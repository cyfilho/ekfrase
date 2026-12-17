// SPDX-License-Identifier: MPL-2.0

/**
 * O VÍNCULO DO BOTÃO MARKDOWN (N3; `docs/notas/PLANO.md` §11.3 e §11.7d): liga um editor de texto puro (o CodeMirror) a
 * uma nota que guarda outra coisa (o documento rico), sem o navegador (testado em `test/markdown.test.ts`).
 *
 * O cuidado: enquanto a pessoa escreve em Markdown, outro aparelho pode mudar a nota. O editor grava a cada pausa o texto
 * inteiro (lido como Markdown); se gravasse sem olhar, apagaria o que chegou. Então:
 * - o vínculo guarda o **texto de partida** (`base`, o do editor quando estava em dia com a nota) e as **mudanças desta
 *   pessoa ainda não gravadas** (`locais`, um `ChangeSet` do CodeMirror sobre a `base`);
 * - o que **chega de fora** (`chegou`) vira mudanças só onde a nota mudou (`diferencas`, por linhas), passadas por cima do
 *   que esta pessoa escreveu (`map`): o editor as aplica e o cursor fica onde estava; o que esta pessoa escreveu continua
 *   pendente, agora sobre a base nova;
 * - **gravar** só depois de olhar o que chegou (quem grava chama o `chegou` antes, no mesmo passo).
 *
 * A nota normaliza o Markdown (o `+ ` vira `* `, o `\*` aparece onde o asterisco é só um asterisco): o texto do editor
 * fica como a pessoa escreveu. O `visto` é o Markdown da nota da última vez; o que chega é comparado com ele, e a
 * diferença entre ele e a `base` (a normalização) é desfeita antes de ir ao editor, para não reescrever o que a pessoa
 * digitou.
 */
import { ChangeSet, Text } from '@codemirror/state';
import type { Documento } from '@ekfrase/sincronia';
import { ErroDasNotas, mudarRico, mudarTexto } from '../caderno.ts';
import { markdownParaRico, ricoParaMarkdown } from '../rico/markdown.ts';
import { formatoDoY, lerRico } from '../rico/nota.ts';
import { TEXTO_MAX } from '../texto.ts';
import { diferencas } from './puro.ts';

/** De onde vem e para onde vai o Markdown (a nota no núcleo, ou a trancada aberta na memória). */
export interface FonteDoMarkdown {
  /** O Markdown da nota agora. */
  ler(): string;
  /** Grava o texto (Markdown) na nota; pode lançar (grande demais, a nota fechou): nada muda aqui. */
  gravar(texto: string): void;
}

/**
 * A fonte de uma nota no núcleo: a rica (o caderno diz `formato: 2`, mesmo que o conteúdo ainda não tenha chegado) lê e
 * grava o documento rico pelo Markdown; a de antes que ainda não converteu (sem internet), o próprio `Y.Text`.
 */
export function fonteDaNota(doc: Documento, rica: boolean): FonteDoMarkdown {
  const ehRica = () => rica || formatoDoY(doc.y) === 2;
  return {
    ler: () => (ehRica() ? ricoParaMarkdown(lerRico(doc.y)) : doc.y.getText('texto').toString()),
    gravar: (t) => {
      if (t.length > TEXTO_MAX) throw new ErroDasNotas('grande');
      if (ehRica()) mudarRico(doc, markdownParaRico(t));
      else mudarTexto(doc, t);
    },
  };
}

const texto = (s: string) => Text.of(s.split('\n'));
const mudancas = (a: string, b: string) => ChangeSet.of(diferencas(a, b), a.length);

export class VinculoDoMarkdown {
  readonly #fonte: FonteDoMarkdown;
  /** O texto do editor da última vez que estava em dia com a nota. */
  #base: string;
  /** O Markdown da nota da última vez (o que chega é comparado com ele). */
  #visto: string;
  /** O que esta pessoa escreveu depois da `base` e ainda não gravou. */
  #locais: ChangeSet;

  constructor(fonte: FonteDoMarkdown) {
    this.#fonte = fonte;
    this.#visto = fonte.ler();
    this.#base = this.#visto;
    this.#locais = ChangeSet.empty(this.#base.length);
  }

  /** O texto com que o editor começa. */
  get inicial(): string {
    return this.#base;
  }

  /** Há algo escrito aqui que ainda não foi gravado? */
  get pendente(): boolean {
    return !this.#locais.empty;
  }

  /** O editor mudou por esta pessoa (as mudanças contam no texto que o editor tinha). */
  local(m: ChangeSet): void {
    this.#locais = this.#locais.compose(m);
  }

  /**
   * Olha a nota. Se mudou por fora desde a última vez, devolve as mudanças a aplicar no editor agora (sobre o texto que ele
   * tem, com o que esta pessoa escreveu e não gravou); `null` se nada mudou.
   */
  chegou(): ChangeSet | null {
    const novo = this.#fonte.ler();
    if (novo === this.#visto) return null;
    const remoto = mudancas(this.#visto, novo);
    // sobre a base: o que a nota normalizou não volta ao editor
    const sobreBase = this.#base === this.#visto ? remoto : remoto.map(mudancas(this.#base, this.#visto).invert(texto(this.#base)));
    const paraOEditor = sobreBase.map(this.#locais);
    this.#locais = this.#locais.map(sobreBase, true);
    this.#base = sobreBase.apply(texto(this.#base)).toString();
    this.#visto = novo;
    return paraOEditor.empty ? null : paraOEditor;
  }

  /**
   * Grava o `texto` do editor (o que esta pessoa escreveu; quem chama já passou o `chegou` no mesmo passo). Sem nada
   * pendente, não grava. Devolve se gravou; se a fonte lançar, tudo continua pendente.
   */
  gravar(textoDoEditor: string): boolean {
    if (this.#locais.empty) return false;
    this.#fonte.gravar(textoDoEditor);
    this.#base = textoDoEditor;
    this.#locais = ChangeSet.empty(textoDoEditor.length);
    this.#visto = this.#fonte.ler();
    return true;
  }
}
