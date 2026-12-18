// SPDX-License-Identifier: MPL-2.0

/**
 * A NOTA RICA NO YJS (N1; `docs/notas/PLANO.md` §11.2): o texto num `Y.XmlFragment` `rico`, no formato do `y-prosemirror`
 * (o mesmo que o editor da N2 liga), e o `Y.Map` `meta` com `formato: 2`. A nota de formato 1 (a de antes) tem o Markdown
 * num `Y.Text` `texto`. Desde a W1 (18/12/2026; era o `rico/nota.ts` do Notas) vale igual para a cena rica do Writer.
 *
 * - **Ler** (`lerRico`) é feito aqui, sem o `y-prosemirror`: o leitor dele apaga do documento o nó que o esquema não aceita
 *   (num aparelho com o esquema mais velho, apagaria o que um mais novo escreveu, e a mudança iria aos outros). Este só lê,
 *   e o que não serve vira texto (`docDeJson`).
 * - **Gravar** (`gravarRico`) é do `y-prosemirror` (`prosemirrorToYXmlFragment`, que compara e muda só o que difere), dentro
 *   da transação de quem chama (o `Documento.mudar`).
 */
import { Y } from '@ekfrase/sincronia';
import { prosemirrorToYXmlFragment } from 'y-prosemirror';
import { docDeJson, docVazio, type No } from './esquema.ts';

/** O formato da nota rica (o `meta.formato`). */
export const FORMATO_RICO = 2;
/** Até que fundo o leitor desce (o documento de fora que aninha sem fim). */
const FUNDO_MAX = 64;
/** O nome da marca no `Y.XmlText` pode levar um sufixo (`--<hash>`) quando a marca se sobrepõe a si mesma. */
const SUFIXO_DA_MARCA = /--[a-zA-Z0-9+/=]{8}$/;

/** O formato da nota: 2 (rica) ou 1 (o Markdown no `Y.Text`). */
export function formatoDoY(y: Y.Doc): 1 | 2 {
  return y.getMap('meta').get('formato') === FORMATO_RICO ? 2 : 1;
}

function jsonDosFilhos(t: Y.XmlFragment | Y.XmlElement, fundo: number): unknown[] {
  if (fundo > FUNDO_MAX) return [];
  const saida: unknown[] = [];
  for (const c of t.toArray()) {
    if (c instanceof Y.XmlElement) saida.push({ type: c.nodeName, attrs: c.getAttributes(), content: jsonDosFilhos(c, fundo + 1) });
    else if (c instanceof Y.XmlText) {
      for (const d of c.toDelta() as Array<{ insert?: unknown; attributes?: Record<string, unknown> }>) {
        if (typeof d.insert !== 'string' || d.insert === '') continue;
        const marcas = Object.entries(d.attributes ?? {}).map(([k, v]) => ({ type: k.replace(SUFIXO_DA_MARCA, ''), attrs: typeof v === 'object' && v !== null ? v : {} }));
        saida.push({ type: 'text', text: d.insert, ...(marcas.length ? { marks: marcas } : {}) });
      }
    }
  }
  return saida;
}

/** O documento rico da nota (vazio se ainda não chegou nada; o que não serve ao esquema vira texto). */
export function lerRico(y: Y.Doc): No {
  const f = y.getXmlFragment('rico');
  if (f.length === 0) return docVazio();
  return docDeJson({ type: 'doc', content: jsonDosFilhos(f, 0) })!;
}

/**
 * O que está no `rico` serve ao esquema daqui (N2)? Não serve quando uma versão mais nova do Notas escreveu algo que esta não
 * conhece: a tela abre a nota só para ler, porque o leitor do `y-prosemirror` apagaria isso do documento.
 */
export function ricoServe(y: Y.Doc): boolean {
  const f = y.getXmlFragment('rico');
  return f.length === 0 || docDeJson({ type: 'doc', content: jsonDosFilhos(f, 0) }, { estrito: true }) !== null;
}

/** Grava o documento rico na nota (muda só o que difere) e marca o formato 2. Chamar dentro do `Documento.mudar`. */
export function gravarRico(y: Y.Doc, doc: No): void {
  const meta = y.getMap('meta');
  if (meta.get('formato') !== FORMATO_RICO) meta.set('formato', FORMATO_RICO);
  prosemirrorToYXmlFragment(doc, y.getXmlFragment('rico'));
}
