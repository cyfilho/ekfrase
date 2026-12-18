// SPDX-License-Identifier: MPL-2.0

/**
 * UM TRECHO DO MARKDOWN NO TEXTO RICO (W2, 18/12/2026; `docs/writer/PLANO.md` §16.3). Quando uma cena do Writer passa do
 * Markdown (o `Y.Text`) ao texto rico, cada comentário preso a um trecho precisa da âncora no documento novo. As posições do
 * Markdown (as do `Y.Text`) viram posições do ProseMirror assim:
 *
 * 1. a posição vira (linha, coluna). No Markdown "uma linha, um bloco" do `markdownParaRico`, cada linha é um bloco de texto,
 *    na mesma ordem (fora as que não fazem bloco: o separador `<!-- -->`, a régua, as cercas do trecho fixo e a linha de
 *    baixo do cabeçalho de uma tabela). Cada linha é conferida com o texto do bloco que caiu para ela (o texto visível tem de
 *    sair da linha tirando só os símbolos); a que não confere procura o bloco logo adiante, e a que nem assim acha fica sem
 *    bloco (o trecho nela vai para o passo 3);
 * 2. dentro da linha, os símbolos do começo (`> `, `- `, `1. `, `# `, `- [ ] `) saem, e a coluna anda só nas letras que são do
 *    texto visível (`**`, `<u>`, o endereço do link e as crases não contam);
 * 3. o trecho que caiu tem de ter as mesmas letras do trecho do Markdown (sem os símbolos). Se não tem, o texto visível do
 *    trecho é procurado no documento (o mais perto de onde ele deveria estar); se nem assim, `null`: quem chama deixa o fio
 *    com "Trecho apagado ou alterado" e a citação de antes. Nenhum fio se perde.
 *
 * As tabelas ficam só com o passo 3 (as células não seguem as linhas).
 */
import type { No } from './esquema.ts';
import { lerTabela, LINHAS_MAX } from './tabela.ts';

const E_SEPARADOR = /^ {0,3}<!--\s*-->\s*$/;
const CERCA = /^( {0,3})(`{3,}|~{3,})(.*)$/;
const REGUA = /^ {0,3}(?:(?:\*[ \t]*){3,}|(?:-[ \t]*){3,}|(?:_[ \t]*){3,})$/;
/** Um símbolo de bloco no começo da linha: citação, item de lista (com a caixinha) ou título. */
const PREFIXO = /^(?: {0,3}> ?| {0,3}(?:[-*+]|\d{1,9}[.)])(?:[ \t]+\[[ xX]\])?(?:[ \t]+|$)| {0,3}#{1,6}(?:[ \t]+|$))/;

interface Bloco {
  /** A posição (do ProseMirror) da primeira letra do bloco. */
  readonly pos: number;
  readonly texto: string;
}

interface LinhaNoBloco {
  readonly bloco: number;
  /** Onde a linha começa dentro do texto do bloco (só no trecho fixo, que junta várias linhas). */
  readonly base: number;
  /** Quantos caracteres do começo da linha são símbolos de bloco (ou o recuo do trecho fixo). */
  readonly cru: number;
  readonly fixo: boolean;
}

function blocosDe(doc: No): Bloco[] {
  const saida: Bloco[] = [];
  doc.descendants((n, pos) => {
    if (n.isTextblock) {
      saida.push({ pos: pos + 1, texto: n.textContent });
      return false;
    }
    return true;
  });
  return saida;
}

/** Tira os símbolos de bloco do começo da linha (quantos houver: `> - texto`). */
function tirarPrefixos(l: string): { readonly resto: string; readonly cru: number } {
  let cru = 0;
  let resto = l;
  for (let m = PREFIXO.exec(resto); m && m[0].length > 0; m = PREFIXO.exec(resto)) {
    cru += m[0].length;
    resto = resto.slice(m[0].length);
  }
  return { resto, cru };
}

/**
 * Anda pela linha (`cru`) contando só as letras que também estão no texto visível (`visivel`), na ordem: `ate[i]` diz quantas
 * letras do visível ficam antes da coluna `i`. `ok`: o visível inteiro saiu da linha.
 */
function alinhar(cru: string, visivel: string): { readonly ok: boolean; readonly ate: readonly number[] } {
  const ate: number[] = new Array<number>(cru.length + 1);
  let j = 0;
  for (let i = 0; i < cru.length; i++) {
    ate[i] = j;
    if (j < visivel.length && cru[i] === visivel[j]) j++;
  }
  ate[cru.length] = j;
  return { ok: j === visivel.length, ate };
}

/** A linha sem nada que se veja (só símbolos e espaços)? */
const semLetra = (l: string) => limparMarkdown(l).trim() === '';

/** A linha (já sem os símbolos de bloco) é a deste bloco? */
function casa(resto: string, texto: string): boolean {
  if (texto === '') return semLetra(resto);
  return alinhar(resto, texto).ok;
}

/** Qual bloco é de cada linha (`null`: a linha não faz bloco, ou não deu para saber). */
function linhasNosBlocos(linhas: readonly string[], blocos: readonly Bloco[]): (LinhaNoBloco | null)[] {
  const saida: (LinhaNoBloco | null)[] = linhas.map(() => null);
  let j = 0;
  let i = 0;
  while (i < linhas.length) {
    const l = linhas[i]!;
    if (E_SEPARADOR.test(l)) {
      i++;
      continue;
    }
    const { resto, cru } = tirarPrefixos(l);
    const cerca = CERCA.exec(resto);
    if (cerca && !(cerca[2]![0] === '`' && cerca[3]!.includes('`'))) {
      const prefixo = l.slice(0, cru);
      const recuoDaCerca = cerca[1]!.length;
      const abre = cerca[2]!;
      const fim = new RegExp(`^ {0,3}${abre[0] === '`' ? '`' : '~'}{${abre.length},}[ \\t]*$`);
      const bloco = j < blocos.length ? j++ : -1;
      let base = 0;
      i++;
      while (i < linhas.length) {
        const c = linhas[i]!;
        const dentro = prefixo && c.startsWith(prefixo) ? c.slice(prefixo.length) : c.replace(new RegExp(`^ {0,${cru}}`), '');
        if (fim.test(dentro)) break;
        const tirar = Math.min(/^ */.exec(dentro)![0].length, recuoDaCerca);
        const conteudo = dentro.slice(tirar);
        if (bloco >= 0) saida[i] = { bloco, base, cru: c.length - conteudo.length, fixo: true };
        base += conteudo.length + 1;
        i++;
      }
      i++; // a cerca que fecha
      continue;
    }
    if (REGUA.test(l) || (cru > 0 && REGUA.test(resto))) {
      i++;
      continue;
    }
    if (cru === 0 && l.includes('|') && i + 1 < linhas.length) {
      const t = lerTabela(linhas.slice(i, i + 2 + LINHAS_MAX));
      if (t) {
        j += t.cabecalho.length + t.linhas.reduce((n, r) => n + r.length, 0);
        i += 2 + t.linhas.length;
        continue;
      }
    }
    if (j < blocos.length && casa(resto, blocos[j]!.texto)) {
      saida[i] = { bloco: j++, base: 0, cru, fixo: false };
    } else {
      // a linha não confere com o bloco da vez: procura logo adiante (um bloco que o passo de cima não previu)
      for (let k = j + 1; k < Math.min(blocos.length, j + 8); k++) {
        if (blocos[k]!.texto !== '' && casa(resto, blocos[k]!.texto)) {
          saida[i] = { bloco: k, base: 0, cru, fixo: false };
          j = k + 1;
          break;
        }
      }
    }
    i++;
  }
  return saida;
}

/**
 * O texto visível de um pedaço de Markdown, aproximado sem ler os blocos (o pedaço pode começar no meio de um negrito): sem os
 * símbolos de bloco de cada linha, sem `**`, `*`, `_` de ênfase, `~~`, crases e `<u>`, o link pelo texto dele e o escape pela
 * letra. Serve para conferir e procurar um trecho (e para o `trecho` de um comentário tirado do Markdown).
 */
export function limparMarkdown(md: string): string {
  return md
    .split('\n')
    .map((linha) => {
      let l = tirarPrefixos(linha).resto;
      const escapes: string[] = [];
      l = l.replace(/\\([!-/:-@[-`{-~])/g, (_x, c: string) => `${escapes.push(c) - 1}`);
      l = l
        .replace(/!?\[([^\]]*)\]\((?:[^()\\]|\\.)*\)/g, '$1')
        // o pedaço que começa no meio de um link: o endereço sai
        .replace(/\]\((?:[^()\\\s]|\\.)*\)/g, '')
        .replace(/<([A-Za-z][A-Za-z0-9+.-]{1,31}:[^\s<>]*)>/g, '$1')
        .replace(/<\/?u>/g, '')
        .replace(/&#32;/g, ' ')
        .replace(/&#9;/g, '\t')
        .replace(/\*+|~~|`+/g, '')
        .replace(/(^|[^\p{L}\p{N}])_+|_+(?=[^\p{L}\p{N}]|$)/gu, '$1');
      return l.replace(/(\d+)/g, (_x, n: string) => escapes[Number(n)] ?? '');
    })
    .join('\n');
}

/** Só as letras e os números (para conferir dois trechos sem olhar os símbolos nem os espaços). */
const letras = (t: string) => t.replace(/[^\p{L}\p{N}]/gu, '');

/** O `alvo` no documento (os blocos juntos por quebra de linha), o mais perto de `perto`; `null` se não está. */
function procurar(blocos: readonly Bloco[], alvo: string, perto: number | null): { readonly de: number; readonly ate: number } | null {
  if (!alvo) return null;
  const inicios: number[] = [];
  let tudo = '';
  blocos.forEach((b, k) => {
    if (k > 0) tudo += '\n';
    inicios.push(tudo.length);
    tudo += b.texto;
  });
  const posDe = (idx: number): number => {
    let k = 0;
    while (k + 1 < inicios.length && inicios[k + 1]! <= idx) k++;
    return blocos[k]!.pos + Math.min(idx - inicios[k]!, blocos[k]!.texto.length);
  };
  let melhor: { de: number; ate: number } | null = null;
  let distancia = Infinity;
  for (let idx = tudo.indexOf(alvo); idx >= 0; idx = tudo.indexOf(alvo, idx + 1)) {
    const de = posDe(idx);
    const d = perto === null ? 0 : Math.abs(de - perto);
    if (d < distancia) {
      melhor = { de, ate: posDe(idx + alvo.length) };
      distancia = d;
      if (perto === null) break;
    }
  }
  return melhor;
}

/**
 * As posições (do ProseMirror, no `doc` que o `markdownParaRico(markdown)` deu) do trecho `[de, ate]` do `markdown` (posições
 * do `Y.Text`). `null` = não deu para achar o trecho no texto rico (o fio fica com "Trecho apagado ou alterado").
 */
export function recolocarDoMarkdown(markdown: string, de: number, ate: number, doc: No): { readonly de: number; readonly ate: number } | null {
  const a0 = Math.max(0, Math.min(markdown.length, Math.floor(Math.min(de, ate))));
  const b0 = Math.max(a0, Math.min(markdown.length, Math.floor(Math.max(de, ate))));
  const linhas = markdown.split('\n');
  const inicios: number[] = [];
  let n = 0;
  for (const l of linhas) {
    inicios.push(n);
    n += l.length + 1;
  }
  const blocos = blocosDe(doc);
  if (blocos.length === 0) return null;
  const mapa = linhasNosBlocos(linhas, blocos);
  const posDe = (offset: number): number | null => {
    let i = 0;
    while (i + 1 < inicios.length && inicios[i + 1]! <= offset) i++;
    const x = mapa[i];
    if (!x) return null;
    const b = blocos[x.bloco]!;
    const col = offset - inicios[i]!;
    const linha = linhas[i]!;
    if (x.fixo) return b.pos + Math.min(b.texto.length, x.base + Math.max(0, Math.min(col, linha.length) - x.cru));
    const resto = linha.slice(x.cru);
    const c = Math.max(0, Math.min(resto.length, col - x.cru));
    return b.pos + alinhar(resto, b.texto).ate[c]!;
  };
  const esperado = limparMarkdown(markdown.slice(a0, b0));
  const a = posDe(a0);
  const b = posDe(b0);
  if (a !== null && b !== null && b >= a && letras(doc.textBetween(a, b, '\n')) === letras(esperado)) return { de: a, ate: b };
  if (letras(esperado) === '') return a !== null && b !== null && b >= a ? { de: a, ate: b } : null;
  // 3. o texto visível do trecho, procurado no documento (perto de onde a linha caiu, se caiu)
  return procurar(blocos, esperado, a) ?? procurar(blocos, esperado.trim(), a);
}
