// SPDX-License-Identifier: MPL-2.0

/**
 * Motor de formatação automática para feitiços e rituais do Livro das Sombras,
 * inspirado no editor de receitas do Persis:
 *  - Escrever materiais/ervas "como se fala" (seções com ":", frações, unidades, notas, opcional)
 *  - Escrever passos com seções (":") e numeração contínua
 *  - Negrito automático nos passos para materiais, entidades invocadas, tempos/repetições e **manual**
 *  - Detecção automática de timers (minutos/horas/segundos)
 *  - Colar texto inteiro de um ritual/feitiço e estruturar automaticamente
 *  - Encantamentos com estrofes (linha em branco) e formato bilíngue/AFI opcional ("Original | Tradução | /AFI/")
 *  - Notas estruturadas ("Rótulo: texto")
 */
import type { Verso } from './dados.ts';

export interface MaterialRitual {
  readonly secao: string | null;
  readonly quantidade: number | null;
  readonly unidade: string | null;
  readonly nome: string;
  readonly nota: string | null;
  readonly opcional: boolean;
}

export interface PassoRitual {
  readonly secao: string | null;
  readonly texto: string;
  readonly timerSeg: number | null;
}

export interface SegmentoTexto {
  readonly texto: string;
  readonly negrito: boolean;
}

export interface LinhaNotaFormatada {
  readonly rotulo: string | null;
  readonly texto: string;
}

export interface RitualColado {
  readonly titulo: string;
  readonly momentoRitual: string;
  readonly materiaisTexto: string;
  readonly passosTexto: string;
  readonly encantamentoTexto: string;
  readonly notasPessoais: string;
}

// ------------------------------------------------------------------ utilitários de texto

const MAPA_ACENTOS: Record<string, string> = {
  á: 'a', à: 'a', â: 'a', ã: 'a', ä: 'a',
  é: 'e', ê: 'e', è: 'e', ë: 'e',
  í: 'i', î: 'i', ï: 'i', ì: 'i',
  ó: 'o', ô: 'o', õ: 'o', ö: 'o', ò: 'o',
  ú: 'u', û: 'u', ü: 'u', ù: 'u',
  ç: 'c', ñ: 'n',
};

/** Remove acentos mantendo exatamente 1 caractere por caractere (preserva índices). */
export function semAcento(texto: string): string {
  let out = '';
  const baixo = texto.toLowerCase();
  for (let i = 0; i < baixo.length; i++) {
    const ch = baixo[i]!;
    out += MAPA_ACENTOS[ch] ?? ch;
  }
  return out;
}

function secaoNome(s: string): string {
  const t = s.trim();
  if (!t) return '';
  return t.charAt(0).toUpperCase() + t.slice(1);
}

export function escaparHtml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function escaparRegex(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

// ------------------------------------------------------------------ quantidades e unidades

const FRACOES_TEXTO: readonly [number, string][] = [
  [0, ''],
  [1 / 8, '1/8'],
  [1 / 4, '1/4'],
  [1 / 3, '1/3'],
  [1 / 2, '1/2'],
  [2 / 3, '2/3'],
  [3 / 4, '3/4'],
  [1, ''],
];

const FRACOES_UNICODE: readonly [number, string][] = [
  [0, ''],
  [1 / 8, '⅛'],
  [1 / 4, '¼'],
  [1 / 3, '⅓'],
  [1 / 2, '½'],
  [2 / 3, '⅔'],
  [3 / 4, '¾'],
  [1, ''],
];

const UNIDADES_PESO_VOL = new Set(['g', 'kg', 'ml', 'l', 'mg', 'cm', 'm']);

const NOMES_UNIDADES: Record<string, readonly [string, string]> = {
  xic: ['xícara', 'xícaras'],
  cs: ['colher de sopa', 'colheres de sopa'],
  cc: ['colher de chá', 'colheres de chá'],
  cafe: ['colher de café', 'colheres de café'],
  gota: ['gota', 'gotas'],
  pitada: ['pitada', 'pitadas'],
  punhado: ['punhado', 'punhados'],
  ramo: ['ramo', 'ramos'],
  folha: ['folha', 'folhas'],
  'maço': ['maço', 'maços'],
  dente: ['dente', 'dentes'],
  copo: ['copo', 'copos'],
  frasco: ['frasco', 'frascos'],
  pote: ['pote', 'potes'],
  vareta: ['vareta', 'varetas'],
  'pedaço': ['pedaço', 'pedaços'],
  fatia: ['fatia', 'fatias'],
  lata: ['lata', 'latas'],
  pct: ['pacote', 'pacotes'],
  cx: ['caixa', 'caixas'],
  metro: ['metro', 'metros'],
  l: ['L', 'L'],
};

const NORMALIZAR_UNIDADE: Record<string, string> = {
  'colheres de sopa': 'cs',
  'colher de sopa': 'cs',
  'c. sopa': 'cs',
  'colheres de chá': 'cc',
  'colher de chá': 'cc',
  'colheres de cha': 'cc',
  'colher de cha': 'cc',
  'c. chá': 'cc',
  'c. cha': 'cc',
  'colheres de café': 'cafe',
  'colher de café': 'cafe',
  'colheres de cafe': 'cafe',
  'colher de cafe': 'cafe',
  'c. café': 'cafe',
  'xícaras (chá)': 'xic',
  'xícara (chá)': 'xic',
  'xícaras': 'xic',
  'xícara': 'xic',
  xicaras: 'xic',
  xicara: 'xic',
  'xíc.': 'xic',
  'xic.': 'xic',
  gramas: 'g',
  grama: 'g',
  gr: 'g',
  g: 'g',
  miligramas: 'mg',
  miligrama: 'mg',
  mg: 'mg',
  quilos: 'kg',
  quilo: 'kg',
  kg: 'kg',
  mililitros: 'ml',
  mililitro: 'ml',
  ml: 'ml',
  litros: 'l',
  litro: 'l',
  l: 'l',
  unidades: 'un',
  unidade: 'un',
  un: 'un',
  gotas: 'gota',
  gota: 'gota',
  pitadas: 'pitada',
  pitada: 'pitada',
  punhados: 'punhado',
  punhado: 'punhado',
  ramos: 'ramo',
  ramo: 'ramo',
  folhas: 'folha',
  folha: 'folha',
  'maços': 'maço',
  'maço': 'maço',
  macos: 'maço',
  maco: 'maço',
  dentes: 'dente',
  dente: 'dente',
  copos: 'copo',
  copo: 'copo',
  frascos: 'frasco',
  frasco: 'frasco',
  potes: 'pote',
  pote: 'pote',
  varetas: 'vareta',
  vareta: 'vareta',
  'pedaços': 'pedaço',
  'pedaço': 'pedaço',
  pedacos: 'pedaço',
  pedaco: 'pedaço',
  fatias: 'fatia',
  fatia: 'fatia',
  latas: 'lata',
  lata: 'lata',
  pacotes: 'pct',
  pacote: 'pct',
  caixas: 'cx',
  caixa: 'cx',
  metros: 'metro',
  metro: 'metro',
  cm: 'cm',
};

const CANDIDATOS_UNIDADE = Object.keys(NORMALIZAR_UNIDADE).sort((a, b) => b.length - a.length);

export function formatarQtd(q: number | null, unidade: string | null, unicode = true): string {
  if (q === null || Number.isNaN(q)) return '';
  const u = unidade ?? '';
  if (!UNIDADES_PESO_VOL.has(u)) {
    let inteiro = Math.floor(q + 1e-9);
    const resto = q - inteiro;
    const tabela = unicode ? FRACOES_UNICODE : FRACOES_TEXTO;
    for (const [val, frac] of tabela) {
      if (Math.abs(resto - val) < 0.04) {
        if (val === 1) inteiro += 1;
        return `${inteiro > 0 ? String(inteiro) : ''}${frac ? `${inteiro > 0 ? ' ' : ''}${frac}` : ''}` || '0';
      }
    }
  }
  const arred = q >= 100 ? Math.round(q) : Math.round(q * (q >= 10 ? 10 : 100)) / (q >= 10 ? 10 : 100);
  return arred.toLocaleString('pt-BR', { maximumFractionDigits: 2 });
}

export function formatarUnidade(u: string | null, q: number): string {
  if (!u || u === 'un') return '';
  const par = NOMES_UNIDADES[u];
  if (par) return par[q > 1.001 ? 1 : 0];
  return u;
}

export function formatarMaterialPartes(m: MaterialRitual, unicodeFracao = true): {
  readonly medida: string;
  readonly preposicao: string;
  readonly nome: string;
  readonly nota: string;
} {
  let medida = '';
  let preposicao = '';
  if (m.quantidade !== null) {
    const q = formatarQtd(m.quantidade, m.unidade, unicodeFracao);
    const u = formatarUnidade(m.unidade, m.quantidade);
    medida = u ? `${q} ${u}` : q;
    if (u && !UNIDADES_PESO_VOL.has(m.unidade ?? '')) {
      preposicao = 'de ';
    } else if (u && (m.unidade === 'g' || m.unidade === 'kg' || m.unidade === 'ml' || m.unidade === 'l' || m.unidade === 'mg')) {
      preposicao = 'de ';
    }
  }
  let nota = m.nota ?? '';
  if (m.opcional && !/opcional/i.test(nota)) {
    nota = nota ? `${nota}, opcional` : 'opcional';
  }
  return { medida, preposicao, nome: m.nome, nota };
}

export function formatarFracaoHtml(texto: string): string {
  return escaparHtml(texto).replace(/(\d+)\/(\d+)/g, '<sup>$1</sup>&frasl;<sub>$2</sub>');
}

// ------------------------------------------------------------------ leitura de materiais ("como se fala")

const SUBSTITUIR_FRACOES: Record<string, string> = {
  '½': ' 1/2',
  '¼': ' 1/4',
  '¾': ' 3/4',
  '⅓': ' 1/3',
  '⅔': ' 2/3',
  '⅛': ' 1/8',
};

export function lerMaterial(linha: string): Omit<MaterialRitual, 'secao'> | null {
  let l = linha.replace(/^[\s\-–•*·▪◦✓☐□❖✦✧]+/u, '').replace(/\s+/g, ' ').trim();
  if (!l) return null;
  l = l.replace(/[½¼¾⅓⅔⅛]/g, (m) => SUBSTITUIR_FRACOES[m] ?? m).trim();

  let quant: number | null = null;
  let m: RegExpExecArray | null;
  if ((m = /^(\d+)\s+(\d+)\/(\d+)\s*/.exec(l)) && Number(m[3]) > 0) {
    quant = Number(m[1]) + Number(m[2]) / Number(m[3]);
    l = l.slice(m[0].length);
  } else if ((m = /^(\d+)\/(\d+)\s*/.exec(l)) && Number(m[2]) > 0) {
    quant = Number(m[1]) / Number(m[2]);
    l = l.slice(m[0].length);
  } else if ((m = /^(\d+(?:[.,]\d+)?)(?:\s*(?:a|-|–)\s*\d+(?:[.,]\d+)?)?\s*/u.exec(l))) {
    quant = Number(m[1]!.replace(',', '.'));
    l = l.slice(m[0].length);
  } else if ((m = /^(uma?|meia|meio)\s+/iu.exec(l))) {
    const w = m[1]!.toLowerCase();
    quant = w === 'meia' || w === 'meio' ? 0.5 : 1;
    l = l.slice(m[0].length);
  }

  // "colher (sopa)", "xícara (chá)"
  l = l.replace(/^(colher(?:es)?)\s*\(\s*(?:de\s+)?(sopa|chá|cha|café|cafe)\s*\)/iu, '$1 de $2');
  l = l.replace(/^(x[íi]caras?)\s*(?:\(\s*(?:de\s+)?ch[áa]\s*\)|de\s+ch[áa](?=\s+de\s))/iu, '$1');

  let unidade: string | null = null;
  if (quant !== null) {
    for (const cand of CANDIDATOS_UNIDADE) {
      const rx = new RegExp(`^${escaparRegex(cand)}(?=[\\s.,(]|$)\\s*(?:\\(chá\\)\\s*)?(?:de\\s+|d[ae]s?\\s+)?`, 'iu');
      const hit = rx.exec(l);
      if (hit) {
        unidade = NORMALIZAR_UNIDADE[cand.toLowerCase()] ?? cand;
        l = l.slice(hit[0].length);
        break;
      }
    }
    if (unidade === null) {
      l = l.replace(/^de\s+/iu, '');
    }
  }

  let nota: string | null = null;
  if ((m = /\s*\(([^)]*)\)\s*$/u.exec(l))) {
    nota = m[1]!.trim();
    l = l.slice(0, l.length - m[0].length);
  } else if ((m = /,\s*([^,]+)$/u.exec(l)) && l.length > 12) {
    nota = m[1]!.trim();
    l = l.slice(0, l.length - m[0].length);
  }

  // Estado/preparo ritual ou culinário vai para a nota em itálico
  const rxEstado =
    /\s+((?:bem\s+)?(?:picad|ralad|fatiad|cortad|descascad|amassad|derretid|peneirad|batid|desfiad|lavad|espremid|triturad|mo[íi]d|pilad|macerad|consagrad|benzid|purificad|defumad|aces)[oa]s?\b.*|em temperatura ambiente.*|em p[óo]\b.*|em cubos.*|em rodelas.*|em tiras.*)$/iu;
  if ((m = rxEstado.exec(l)) && l.length > m[0].length + 1) {
    nota = `${m[1]!.trim()}${nota ? `, ${nota}` : ''}`;
    l = l.slice(0, l.length - m[0].length);
  }

  const opcional = /\b(opcional)\b/iu.test(`${nota ?? ''} ${l}`);
  const aGosto = /\b(a gosto|quanto baste|q\.b\.)\b/iu.test(`${l} ${nota ?? ''}`);
  const nome = l.replace(/\s*\b(a gosto|quanto baste|q\.b\.)\b\s*/giu, ' ').replace(/^[\s,.-]+|[\s,.-]+$/g, '').trim();
  if (!nome) return null;

  return {
    quantidade: aGosto ? null : quant !== null ? Math.round(quant * 1000) / 1000 : null,
    unidade: unidade ?? (quant !== null && !aGosto ? 'un' : null),
    nome: nome.slice(0, 140),
    nota: aGosto ? `a gosto${nota ? `, ${nota}` : ''}` : nota,
    opcional,
  };
}

export function lerMateriais(texto: string): MaterialRitual[] {
  const saida: MaterialRitual[] = [];
  let secao: string | null = null;
  for (const linha of texto.split(/\r?\n/)) {
    const t = linha.trim();
    if (!t) continue;
    const mSec =
      /^(?:para\s+(?:a|o|as|os)\s+)?(.{2,50}?):$/iu.exec(t) ??
      /^(?:para\s+(?:a|o|as|os)\s+)(.{2,50})$/iu.exec(t);
    if (mSec && !/^\d/u.test(t)) {
      secao = secaoNome(mSec[1]!);
      continue;
    }
    const item = lerMaterial(t);
    if (item) saida.push({ secao, ...item });
  }
  return saida;
}

// ------------------------------------------------------------------ leitura de passos e timers

/** Extrai o maior tempo em segundos citado em um passo (mínimo 10s, máx 7 dias). */
export function tempoNoTexto(texto: string): number | null {
  const t = texto.toLowerCase();
  let total: number | null = null;
  const rx = /(\d+(?:[.,]\d+)?)\s*(?:a\s*\d+\s*)?(h(?:oras?)?|min(?:utos?)?|s(?:eg(?:undos?)?)?)\b(\s*e\s*meia)?/gu;
  let m: RegExpExecArray | null;
  while ((m = rx.exec(t)) !== null) {
    const v = Number(m[1]!.replace(',', '.'));
    const u = m[2]!;
    const seg = u.startsWith('h')
      ? v * 3600 + (m[3] ? 1800 : 0)
      : u.startsWith('m')
        ? v * 60
        : v;
    total = Math.max(total ?? 0, Math.round(seg));
  }
  if (total === null) {
    const hm = /\b(uma|meia)\s+hora\b/u.exec(t);
    if (hm) total = hm[1] === 'uma' ? 3600 : 1800;
  }
  return total !== null && total >= 10 ? Math.min(total, 7 * 86400) : null;
}

export function formatarTimer(segundos: number): string {
  const s = Math.max(0, Math.round(segundos));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const r = s % 60;
  if (h > 0) return m > 0 ? `${h}h ${m}min` : `${h}h`;
  if (m > 0) return r > 0 ? `${m}min ${r}s` : `${m} min`;
  return `${r} s`;
}

export function formatarRelogio(segundos: number): string {
  const s = Math.max(0, Math.ceil(segundos));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const r = s % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  return h > 0 ? `${h}:${pad(m)}:${pad(r)}` : `${pad(m)}:${pad(r)}`;
}

export function lerPassos(texto: string): PassoRitual[] {
  const saida: PassoRitual[] = [];
  let secao: string | null = null;
  for (const linha of texto.split(/\r?\n/)) {
    const cru = linha.trim();
    if (!cru) continue;
    const mSec = /^(?:para\s+(?:a|o|as|os)\s+)?([^\d:][^:]{1,49}):$/iu.exec(cru);
    if (mSec && !/^\d/u.test(cru)) {
      secao = secaoNome(mSec[1]!);
      continue;
    }
    const limpo = cru
      .replace(/^\s*(?:\d+\s*[.)\-–º°]|passo\s*\d+\s*[:.)\-]?|etapa\s*\d+\s*[:.)\-]?|[-•*❖✦])\s*/iu, '')
      .trim();
    if (limpo) {
      saida.push({
        secao,
        texto: limpo,
        timerSeg: tempoNoTexto(limpo),
      });
    }
  }
  return saida;
}

// ------------------------------------------------------------------ negrito automático nos passos (como Persis Receita::etapaHtml)

const PALAVRAS_SOLTAS = new Set([
  'de', 'da', 'do', 'das', 'dos', 'e', 'em', 'com', 'a', 'o', 'as', 'os',
  'para', 'sem', 'ou', 'no', 'na', 'nos', 'nas', 'um', 'uma', 'uns', 'umas',
  'ao', 'aos', 'por', 'pelo', 'pela',
]);

export function formatarPassoSegmentos(
  texto: string,
  materiais: readonly MaterialRitual[],
  entidades: readonly string[] = [],
): SegmentoTexto[] {
  // 1) Negrito manual com **assim**
  const chars: string[] = [];
  const negrito: boolean[] = [];
  let dentro = false;
  const partes = texto.split('**');
  for (let k = 0; k < partes.length; k++) {
    const parte = partes[k]!;
    for (let i = 0; i < parte.length; i++) {
      chars.push(parte[i]!);
      negrito.push(dentro);
    }
    if (k < partes.length - 1) dentro = !dentro;
  }

  const limpo = chars.join('');
  const norm = semAcento(limpo);

  const marcar = (de: number, ate: number) => {
    for (let p = de; p < ate && p < negrito.length; p++) negrito[p] = true;
  };

  const acharTodos = (regex: RegExp) => {
    regex.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = regex.exec(norm)) !== null) {
      if (m[0].length === 0) {
        regex.lastIndex++;
        continue;
      }
      marcar(m.index, m.index + m[0].length);
    }
  };

  // 2) Materiais/ervas (nome completo, começos do nome e seções) + entidades invocadas
  const termosSet = new Set<string>();
  for (const item of materiais) {
    if (item.secao) {
      const sec = semAcento(item.secao).trim();
      if (sec.length >= 3 && !PALAVRAS_SOLTAS.has(sec)) termosSet.add(sec);
    }
    const palavras = semAcento(item.nome)
      .trim()
      .split(/\s+/)
      .filter(Boolean);
    if (palavras.length === 0 || PALAVRAS_SOLTAS.has(palavras[0]!)) continue;
    for (let n = palavras.length; n >= 1; n--) {
      const pedaco = palavras.slice(0, n);
      if (PALAVRAS_SOLTAS.has(pedaco[pedaco.length - 1]!)) continue;
      const t = pedaco.join(' ');
      if (t.length >= 3) termosSet.add(t);
    }
  }
  for (const ent of entidades) {
    const e = semAcento(ent).trim();
    if (e.length >= 3 && !PALAVRAS_SOLTAS.has(e)) termosSet.add(e);
  }

  const termos = [...termosSet].sort((a, b) => b.length - a.length);
  for (const termo of termos) {
    const base = termo.length > 4 ? termo.replace(/(es|s)$/, '') : termo;
    const padrao = escaparRegex(base).replace(/\\ /g, '\\s+');
    const rx = new RegExp(`(?<![a-z0-9])${padrao}(?:es|s)?(?![a-z0-9])`, 'g');
    acharTodos(rx);
  }

  // 3) Tempos, durações e repetições rituais ("45min", "1 hora", "3 dias", "7 vezes", "meia hora")
  acharTodos(/(?<![a-z0-9])\d+(?:[.,]\d+)?\s*(?:h(?:oras?)?|min(?:utos?)?|seg(?:undos?)?|s|dias?|noites?|luas?|vezes|x)(?:\s+e\s+meia)?(?![a-z0-9])/g);
  acharTodos(/(?<![a-z0-9])(?:uma|meia)\s+hora(?![a-z0-9])/g);
  acharTodos(/(?<![a-z0-9])lua\s+(?:nova|crescente|cheia|minguante)(?![a-z0-9])/g);

  // 4) Agrupar caracteres consecutivos em segmentos
  const segs: SegmentoTexto[] = [];
  let buf = '';
  let estNeg = negrito[0] ?? false;
  for (let i = 0; i < chars.length; i++) {
    if (negrito[i] !== estNeg) {
      if (buf) segs.push({ texto: buf, negrito: estNeg });
      buf = chars[i]!;
      estNeg = Boolean(negrito[i]);
    } else {
      buf += chars[i]!;
    }
  }
  if (buf) segs.push({ texto: buf, negrito: estNeg });
  return segs;
}

export function formatarPassoHtml(
  texto: string,
  materiais: readonly MaterialRitual[],
  entidades: readonly string[] = [],
): string {
  return formatarPassoSegmentos(texto, materiais, entidades)
    .map((s) => {
      const esc = escaparHtml(s.texto).replace(/\n/g, '<br/>');
      return s.negrito ? `<b>${esc}</b>` : esc;
    })
    .join('');
}

// ------------------------------------------------------------------ encantamento (versos, estrofes e bilíngue opcional)

export function lerEncantamento(texto: string): { readonly versos: Verso[]; readonly bilingue: boolean } {
  const versos: Verso[] = [];
  let novaEstrofe = false;
  let bilingue = false;
  let num = 0;

  for (const linha of texto.split(/\r?\n/)) {
    const t = linha.trim();
    if (!t) {
      if (versos.length > 0) novaEstrofe = true;
      continue;
    }
    num++;
    if (t.includes('|')) {
      const partes = t.split('|').map((p) => p.trim());
      const original = partes[0] ?? '';
      const traducao = partes[1] ?? '';
      const ipa = partes[2] ?? '';
      const translit = partes[3] ?? '';
      if (traducao || ipa || translit) bilingue = true;
      versos.push({
        n: num,
        ...(novaEstrofe ? { stanza_start: true } : {}),
        original: original || traducao,
        traducao_pt: traducao || original,
        ...(ipa ? { ipa } : {}),
        ...(translit ? { transliteracao: translit } : {}),
      });
    } else {
      versos.push({
        n: num,
        ...(novaEstrofe ? { stanza_start: true } : {}),
        original: t,
        traducao_pt: t,
      });
    }
    novaEstrofe = false;
  }

  return { versos, bilingue };
}

export function encantamentoEmTexto(versos: readonly Verso[] | undefined, bilingue: boolean): string {
  if (!versos || versos.length === 0) return '';
  const linhas: string[] = [];
  versos.forEach((v, idx) => {
    if (v.stanza_start && idx > 0) linhas.push('');
    const orig = (v.original ?? '').trim();
    const trad = (v.traducao_pt ?? '').trim();
    const ipa = (v.ipa ?? '').trim();
    const translit = (v.transliteracao ?? '').trim();
    if (bilingue && (trad !== orig || ipa || translit)) {
      const cols = [orig, trad];
      if (ipa || translit) cols.push(ipa);
      if (translit) cols.push(translit);
      linhas.push(cols.join(' | '));
    } else {
      linhas.push(orig || trad);
    }
  });
  return linhas.join('\n');
}

// ------------------------------------------------------------------ notas estruturadas ("Rótulo: valor")

export function formatarNotasLinhas(texto: string): LinhaNotaFormatada[] {
  const out: LinhaNotaFormatada[] = [];
  for (const linha of texto.split(/\r?\n/)) {
    const t = linha.trim();
    if (!t) continue;
    const m = /^([^:]{1,42}):\s*(.+)$/u.exec(t);
    if (m) {
      out.push({ rotulo: m[1]!.trim(), texto: m[2]!.trim() });
    } else {
      out.push({ rotulo: null, texto: t });
    }
  }
  return out;
}

// ------------------------------------------------------------------ colar ritual inteiro (estilo Persis Receita::lerTexto)

export function lerRitualColado(texto: string): RitualColado {
  const linhas = texto.trim().split(/\r?\n/);
  let titulo = '';
  let momentoRitual = '';
  let parte: 'inicio' | 'mat' | 'passos' | 'enc' | 'notas' = 'inicio';
  const mat: string[] = [];
  const passos: string[] = [];
  const enc: string[] = [];
  const notas: string[] = [];

  for (const l of linhas) {
    const t = l.trim();
    if (!t) {
      if (parte === 'enc' && enc.length > 0 && enc[enc.length - 1] !== '') enc.push('');
      continue;
    }
    const baixo = semAcento(t).replace(/[:\s]+$/, '');
    if (/^(materiais|ingredientes|ervas|instrumentos|itens|voce vai precisar|elementos)\b/.test(baixo)) {
      parte = 'mat';
      continue;
    }
    if (/^(modo de (preparo|fazer|execucao)|preparo|como fazer|instrucoes|passos|ritual|execucao|procedimento)\b/.test(baixo)) {
      parte = 'passos';
      continue;
    }
    if (/^(encantamento|oracao|formula|palavras|conjuracao|invocacao|reza|versos)\b/.test(baixo)) {
      parte = 'enc';
      continue;
    }
    if (/^(notas?|observacoes?|comentarios?|diario)\b/.test(baixo)) {
      parte = 'notas';
      continue;
    }
    const mMom = /^(?:momento(?:\s+ritual)?|lua|fase\s+lunar|horario|melhor\s+momento)\s*:\s*(.+)$/iu.exec(t);
    if (mMom) {
      momentoRitual = mMom[1]!.trim();
      continue;
    }
    if (parte === 'inicio' && !titulo) {
      titulo = t;
      continue;
    }
    if (parte === 'mat') mat.push(t);
    else if (parte === 'passos') passos.push(t);
    else if (parte === 'enc') enc.push(t);
    else notas.push(t);
  }

  if (mat.length === 0 && passos.length === 0 && enc.length === 0 && notas.length > 0) {
    for (const t of notas) {
      if (/^[\d½¼¾⅓⅔⅛\-•*]/.test(t)) mat.push(t);
      else passos.push(t);
    }
    notas.length = 0;
  }

  return {
    titulo: (titulo || 'Novo ritual').slice(0, 160),
    momentoRitual,
    materiaisTexto: mat.join('\n'),
    passosTexto: passos.join('\n'),
    encantamentoTexto: enc.join('\n').trim(),
    notasPessoais: notas.join('\n'),
  };
}

// ------------------------------------------------------------------ agrupamento por seção (materiais e passos)

export interface GrupoSecao<T> {
  readonly secao: string | null;
  readonly itens: readonly T[];
}

export function agruparPorSecao<T extends { readonly secao: string | null }>(lista: readonly T[]): GrupoSecao<T>[] {
  const saida: { secao: string | null; itens: T[] }[] = [];
  for (const item of lista) {
    const ultimo = saida[saida.length - 1];
    if (!ultimo || ultimo.secao !== item.secao) {
      saida.push({ secao: item.secao, itens: [item] });
    } else {
      ultimo.itens.push(item);
    }
  }
  return saida;
}

// ------------------------------------------------------------------ limpeza de referências a fases internas do projeto

export function limparReferenciasFase(texto: string): string {
  return texto
    .replace(/\s*\([^)]*\b(?:fase\s*\d+|lote\s*\d+(?:\.\d+[a-z]?)?|triagem|piloto)\b[^)]*\)/giu, '')
    .replace(/\bconforme\s+a\s+(?:triagem|regra\s+anti-duplicação)\s+da\s+Fase\s*\d+\b[^.;]*[.;]?/giu, '')
    .replace(/\bObra-piloto\s+de\s+referência\s+do\s+/giu, 'Obra de referência do ')
    .replace(/\b(?:no|do|da|na)\s+Lote\s+\d+(?:\.\d+[a-z]?)?\b/giu, '')
    .replace(/\s{2,}/g, ' ')
    .replace(/\s+([.,;:])/g, '$1')
    .trim();
}
