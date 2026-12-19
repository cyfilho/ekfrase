// SPDX-License-Identifier: MPL-2.0

/**
 * A FOLHA RICA A DOIS (W4, `docs/writer/PLANO.md` §16.4): os cursores de quem está na mesma cena e os destaques dos
 * comentários e das sugestões, como plugins do ProseMirror. Só carrega com a folha rica (o `folha-rica.ts` importa daqui).
 *
 * - **Os cursores** seguem o desenho seguro da folha de antes (§15.3, R2e B4; o `cursoresRemotos` do `editor.ts`), não o
 *   `yCursorPlugin` do `y-prosemirror` (que põe a cor vinda da rede em `style`): a presença publica
 *   `{ formato: 2, anchor, head }`, posições relativas no `Y.XmlFragment` `rico`; o desenho usa só as classes
 *   `cm-cursor-0..5`/`cm-selecao-0..5` (as mesmas da folha de antes, o CSS é um só), o nome sai da lista assinada
 *   (`cursoresDosOutros`) e vai por `textContent`; a etiqueta aparece por 3 s quando o cursor anda, e ao focar ou tocar. Um
 *   cursor sem `formato: 2` (a folha de antes, um app antigo) é ignorado.
 * - **Os destaques** são as âncoras dos fios abertos (`Y.RelativePosition` no `rico`, as do `ancorarTrecho` do núcleo),
 *   resolvidas com uma medida só do fragmento (`medirPosicoes`) para todos os fios; a âncora que o Enter ou o Backspace
 *   fecharam acha o trecho ali perto (`acharTrechoPerto`, a mesma regra do `resolverAncora`). Clicar num trecho destacado
 *   abre o fio.
 *
 * As posições são medidas de novo quando o texto chega de fora (o `y-prosemirror`, ou o documento relido no só leitura);
 * enquanto a pessoa escreve aqui, os enfeites só acompanham pelo mapeamento do ProseMirror (sem varrer a cena a cada tecla).
 */
import { acharTrechoPerto, limparMarkdown, medirPosicoes, type PosicoesDoRico } from '@ekfrase/rico';
import { veioDeFora } from '@ekfrase/rico/tela';
import { doBase64url } from '@ekfrase/identidade';
import { Y, type Documento } from '@ekfrase/sincronia';
import { Plugin, PluginKey, type EditorState, type Transaction } from 'prosemirror-state';
import { Decoration, DecorationSet, type EditorView } from 'prosemirror-view';
import type { CursorRemoto, DestaqueDeComentario, PresencaDaFolha } from './editor.ts';

/** O texto chegou de fora (o Yjs, ou o documento relido): as posições se medem de novo. */
const deFora = (tr: Transaction): boolean => veioDeFora(tr);

/** `[de, ate]` dentro do documento, em ordem. */
function dentro(state: EditorState, a: number, b: number): readonly [number, number] {
  const fim = state.doc.content.size;
  const de = Math.max(0, Math.min(fim, Math.min(a, b)));
  return [de, Math.max(de, Math.min(fim, Math.max(a, b)))];
}

// ---------- os cursores dos coautores ----------

/** A etiqueta com o nome aparece por este tempo depois que o cursor anda. */
const ETIQUETA_MS = 3000;
/** O cursor desta pessoa vai à rede no máximo a cada… */
const ENVIO_MS = 200;
/** …e de novo a cada 15 s com a folha focada (a presença vence sem notícia). */
const BATIDA_MS = 15_000;

interface EstadoDosCursores {
  readonly ligado: boolean;
  readonly enfeites: DecorationSet;
}

type MetaDosCursores = { readonly ligado?: boolean; readonly enfeites?: DecorationSet };

const chaveDosCursores = new PluginKey<EstadoDosCursores>('folha-cursores');

/** O cursor de outra pessoa (R2e B4: só classes e `textContent`). */
function desenharCursor(nome: string, indice: number, visivel: boolean): HTMLElement {
  const raiz = document.createElement('span');
  raiz.className = `cm-cursor-remoto cm-cursor-${indice}`;
  raiz.setAttribute('data-teste', 'cursor-remoto');
  raiz.tabIndex = -1;
  const barra = document.createElement('span');
  barra.className = 'cm-cursor-barra';
  barra.setAttribute('aria-hidden', 'true');
  const etiqueta = document.createElement('span');
  etiqueta.className = `cm-cursor-etiqueta${visivel ? ' visivel' : ''}`;
  etiqueta.setAttribute('data-teste', 'cursor-etiqueta');
  etiqueta.textContent = nome;
  const mostrar = () => etiqueta.classList.add('visivel');
  raiz.addEventListener('pointerdown', mostrar);
  raiz.addEventListener('focus', mostrar);
  raiz.append(barra, etiqueta);
  return raiz;
}

/** A posição de um cursor que chegou da rede (o JSON de uma posição relativa); `null` se não é do `rico` desta cena. */
function posicaoDoCursor(medida: PosicoesDoRico, raw: unknown): number | null {
  if (!raw || typeof raw !== 'object') return null;
  try {
    return medida.absoluta(Y.createRelativePositionFromJSON(raw));
  } catch {
    return null;
  }
}

export interface ControleDosCursores {
  readonly plugin: Plugin<EstadoDosCursores>;
  /** Liga ou desliga (a escolha da pessoa, `prefs.cursores`): desligado, nem mostra nem publica. */
  ligar(view: EditorView, ligado: boolean): void;
}

export function cursoresNaFolhaRica(doc: Documento, presenca: PresencaDaFolha, ligadoNoComeco: boolean): ControleDosCursores {
  /** Quando cada cursor mudou de lugar (a etiqueta fica à vista por 3 s). */
  const ultima = new Map<string, { chave: string; ate: number }>();
  /** O próximo vencimento de uma etiqueta (para redesenhar sem ela). */
  let vencimento = 0;

  const montar = (state: EditorState): DecorationSet => {
    const agora = Date.now();
    const outros: CursorRemoto[] = presenca.outros().filter((c) => c.formato === 2);
    if (outros.length === 0) {
      ultima.clear();
      vencimento = 0;
      return DecorationSet.empty;
    }
    const medida = medirPosicoes(doc.y);
    const enfeites: Decoration[] = [];
    const vistos = new Set<string>();
    vencimento = 0;
    for (const c of outros) {
      const a = posicaoDoCursor(medida, c.anchor);
      const h = posicaoDoCursor(medida, c.head);
      if (a === null || h === null) continue;
      const [de, ate] = dentro(state, a, h);
      const cabeca = Math.max(0, Math.min(state.doc.content.size, h));
      vistos.add(c.id);
      const chave = `${a}:${h}`;
      const antes = ultima.get(c.id);
      let fim = antes?.ate ?? 0;
      if (!antes || antes.chave !== chave) {
        fim = agora + ETIQUETA_MS;
        ultima.set(c.id, { chave, ate: fim });
      }
      const visivel = fim > agora;
      if (visivel && (vencimento === 0 || fim < vencimento)) vencimento = fim;
      const indice = Math.max(0, Math.min(5, Math.floor(c.corIndice)));
      if (de < ate) enfeites.push(Decoration.inline(de, ate, { nodeName: 'span', class: `cm-selecao-remota cm-selecao-${indice}`, 'data-teste': 'selecao-remota' }));
      enfeites.push(
        Decoration.widget(cabeca, () => desenharCursor(c.nome, indice, visivel), {
          side: 1,
          key: `cursor:${c.id}:${indice}:${visivel ? 1 : 0}:${c.nome}`,
          ignoreSelection: true,
        }),
      );
    }
    for (const k of ultima.keys()) if (!vistos.has(k)) ultima.delete(k);
    return DecorationSet.create(state.doc, enfeites);
  };

  const plugin = new Plugin<EstadoDosCursores>({
    key: chaveDosCursores,
    state: {
      init: (_c, state) => ({ ligado: ligadoNoComeco, enfeites: ligadoNoComeco ? montar(state) : DecorationSet.empty }),
      apply(tr, v, _antes, depois) {
        const meta = tr.getMeta(chaveDosCursores) as MetaDosCursores | undefined;
        const ligado = meta?.ligado ?? v.ligado;
        if (!ligado) return { ligado, enfeites: DecorationSet.empty };
        if (meta?.enfeites) return { ligado, enfeites: meta.enfeites };
        if (meta?.ligado === true || (tr.docChanged && deFora(tr))) return { ligado, enfeites: montar(depois) };
        return tr.docChanged ? { ligado, enfeites: v.enfeites.map(tr.mapping, tr.doc) } : v;
      },
    },
    props: {
      decorations: (state) => chaveDosCursores.getState(state)?.enfeites ?? null,
    },
    view(view) {
      let vivo = true;
      let ultimoEnvio = 0;
      let envio: ReturnType<typeof setTimeout> | null = null;
      let etiquetas: ReturnType<typeof setTimeout> | null = null;
      let quadro = 0;
      const ligado = () => chaveDosCursores.getState(view.state)?.ligado === true;

      const enviarAgora = () => {
        if (!vivo || !ligado() || !view.hasFocus()) return;
        ultimoEnvio = Date.now();
        const { anchor, head } = view.state.selection;
        const medida = medirPosicoes(doc.y);
        const fim = view.state.doc.content.size;
        presenca.publicar({
          formato: 2,
          anchor: Y.relativePositionToJSON(medida.relativa(Math.min(fim, anchor))),
          head: Y.relativePositionToJSON(medida.relativa(Math.min(fim, head))),
        });
      };
      const agendarEnvio = () => {
        const falta = ENVIO_MS - (Date.now() - ultimoEnvio);
        if (falta <= 0) return enviarAgora();
        if (envio) return;
        envio = setTimeout(() => {
          envio = null;
          enviarAgora();
        }, falta);
      };
      const redesenhar = () => {
        if (quadro || !vivo) return;
        quadro = requestAnimationFrame(() => {
          quadro = 0;
          if (!vivo || !ligado()) return;
          view.dispatch(view.state.tr.setMeta(chaveDosCursores, { enfeites: montar(view.state) }).setMeta('addToHistory', false));
        });
      };
      const agendarEtiquetas = () => {
        if (etiquetas) clearTimeout(etiquetas);
        etiquetas = null;
        const falta = vencimento - Date.now();
        if (vencimento && falta > 0) etiquetas = setTimeout(redesenhar, falta + 30);
      };

      const pararPresenca = presenca.aoMudar(redesenhar);
      const focou = () => agendarEnvio();
      const saiu = () => {
        if (envio) clearTimeout(envio);
        envio = null;
        presenca.publicar(null);
      };
      view.dom.addEventListener('focus', focou);
      view.dom.addEventListener('blur', saiu);
      const batida = setInterval(() => {
        if (view.hasFocus()) enviarAgora();
      }, BATIDA_MS);
      agendarEtiquetas();

      return {
        update(v, antes) {
          const religou = ligado() && chaveDosCursores.getState(antes)?.ligado !== true;
          if (religou || !v.state.selection.eq(antes.selection) || !v.state.doc.eq(antes.doc)) {
            if (v.hasFocus()) agendarEnvio();
          }
          const era = chaveDosCursores.getState(antes)?.enfeites;
          if (era !== chaveDosCursores.getState(v.state)?.enfeites) agendarEtiquetas();
        },
        destroy() {
          vivo = false;
          pararPresenca();
          clearInterval(batida);
          if (envio) clearTimeout(envio);
          if (etiquetas) clearTimeout(etiquetas);
          if (quadro) cancelAnimationFrame(quadro);
          view.dom.removeEventListener('focus', focou);
          view.dom.removeEventListener('blur', saiu);
          presenca.publicar(null);
        },
      };
    },
  });

  return {
    plugin,
    ligar(view, ligado) {
      if (chaveDosCursores.getState(view.state)?.ligado === ligado) return;
      view.dispatch(view.state.tr.setMeta(chaveDosCursores, { ligado }).setMeta('addToHistory', false));
      if (!ligado) presenca.publicar(null);
    },
  };
}

// ---------- os destaques dos comentários e das sugestões ----------

interface EstadoDosDestaques {
  readonly lista: readonly DestaqueDeComentario[];
  readonly ativo: string | null;
  readonly enfeites: DecorationSet;
}

const chaveDosDestaques = new PluginKey<EstadoDosDestaques>('folha-destaques');

/** A âncora em base64url (a do núcleo) como posição relativa. */
function relDe(texto: string): Y.RelativePosition | null {
  const b = doBase64url(texto);
  if (!b) return null;
  try {
    return Y.decodeRelativePosition(b);
  } catch {
    return null;
  }
}

export interface ControleDosDestaques {
  readonly plugin: Plugin<EstadoDosDestaques>;
  /** Os fios abertos e o que está aberto na gaveta (vazio para o leitor). */
  mostrar(view: EditorView, lista: readonly DestaqueDeComentario[], ativo: string | null): void;
}

export function destaquesNaFolhaRica(doc: Documento, aoAbrir?: (id: string) => void): ControleDosDestaques {
  const montar = (state: EditorState, lista: readonly DestaqueDeComentario[], ativo: string | null): DecorationSet => {
    if (lista.length === 0) return DecorationSet.empty;
    const medida = medirPosicoes(doc.y);
    const enfeites: Decoration[] = [];
    for (const d of lista) {
      const ra = relDe(d.de);
      const rb = relDe(d.ate);
      if (!ra || !rb) continue;
      const a = medida.absoluta(ra);
      const b = medida.absoluta(rb);
      const perdida = a === null || b === null;
      let [de, ate] = perdida ? [0, 0] : dentro(state, a, b);
      // o Enter ou o Backspace levaram o trecho a um texto novo: procura ali perto (a mesma regra do `resolverAncora`)
      if (d.trecho && (perdida || de >= ate)) {
        const onde = perdida ? null : de;
        const achado = acharTrechoPerto(state.doc, onde, d.trecho) ?? acharTrechoPerto(state.doc, onde, limparMarkdown(d.trecho));
        if (achado) [de, ate] = achado;
      }
      // o trecho apagado (as duas pontas juntas) não tem o que destacar: a gaveta avisa
      if (de >= ate) continue;
      const base = d.tipo === 'sugestao' ? 'cm-sugestao' : 'cm-comentario';
      enfeites.push(
        // `nodeName`: um elemento só do destaque (sem ele, o ProseMirror junta os atributos com os da seleção de outra
        // pessoa no mesmo trecho, e o `data-fio` e o `data-teste` de um somem)
        Decoration.inline(de, ate, {
          nodeName: 'span',
          class: d.id === ativo ? `${base} cm-comentario-ativo` : base,
          'data-fio': d.id,
          'data-teste': d.tipo === 'sugestao' ? 'destaque-sugestao' : 'destaque-comentario',
        }),
      );
    }
    return DecorationSet.create(state.doc, enfeites);
  };

  const plugin = new Plugin<EstadoDosDestaques>({
    key: chaveDosDestaques,
    state: {
      init: () => ({ lista: [], ativo: null, enfeites: DecorationSet.empty }),
      apply(tr, v, _antes, depois) {
        const meta = tr.getMeta(chaveDosDestaques) as { lista: readonly DestaqueDeComentario[]; ativo: string | null } | undefined;
        if (meta) return { ...meta, enfeites: montar(depois, meta.lista, meta.ativo) };
        if (!tr.docChanged || v.lista.length === 0) return v;
        // o texto de fora (o `y-prosemirror` refaz os blocos que mudaram): as âncoras de novo; o daqui, pelo mapeamento
        return { ...v, enfeites: deFora(tr) ? montar(depois, v.lista, v.ativo) : v.enfeites.map(tr.mapping, tr.doc) };
      },
    },
    props: {
      decorations: (state) => chaveDosDestaques.getState(state)?.enfeites ?? null,
      handleClick(view, _pos, e) {
        if (!aoAbrir || !view.state.selection.empty) return false;
        const id = (e.target as HTMLElement | null)?.closest?.('[data-fio]')?.getAttribute('data-fio');
        if (id) aoAbrir(id);
        return false;
      },
    },
  });

  return {
    plugin,
    mostrar(view, lista, ativo) {
      view.dispatch(view.state.tr.setMeta(chaveDosDestaques, { lista, ativo }).setMeta('addToHistory', false));
    },
  };
}
