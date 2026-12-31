// SPDX-License-Identifier: MPL-2.0

/**
 * LEVAR PARA A CONTA o que está neste aparelho sem conta (W-LEVAR, 31/12/2026). História por história, e nunca tudo ou nada:
 * - cada uma só sai daqui depois de lida de volta na conta, viva e com o mesmo texto. Na dúvida, fica;
 * - a que a pessoa apagou na conta não é oferecida de novo nem entra na que foi apagada: quem decide é ela, com `apagarDaqui` ou
 *   `trazerDeVolta`;
 * - a que não baixou, ou não coube, não segura as outras;
 * - as cópias que outra conta deixou aqui ficam fora (`origem.ts`), e as vazias nem aparecem.
 * O caminho de volta (sair da conta e deixar a cópia aqui) é o `levarParaAConta` do `migracao.ts`.
 */
import type { Armazem } from '../armazem.ts';
import { ehHlc, partesHlc } from '../hlc.ts';
import { bemFormado, iguais, padroes, versoesDe, type Colecao, type Registro, type VersaoCena } from '../modelo.ts';
import { contarPalavras } from '../palavras.ts';
import { idDeterministico } from '../uuid.ts';
import type { EscritaNoNucleo, Lido } from './escrita-nucleo.ts';
import { comTipo, marcaDoTexto, textoNormalizado } from './itens.ts';
import { lerLote } from './migracao.ts';
import { naoVaoPara, type Origens } from './origem.ts';

/** Um texto deste aparelho que pode ir para a conta: uma história com tudo o que é dela, ou uma ideia solta. */
export interface TextoDaqui {
  readonly id: string;
  readonly tipo: 'historia' | 'ideia';
  readonly titulo: string;
  readonly palavras: number;
  /** Uma cópia que o próprio Writer fez quando a pessoa saiu da conta (e não algo escrito sem conta). */
  readonly copia: boolean;
  /**
   * `levar`: a conta não tem, ou tem diferente. `igual`: a conta já tem tudo. `apagada`: a pessoa a apagou na conta. `parte`: a conta a
   * tem, mas a pessoa apagou lá uma parte do que está aqui.
   */
  readonly situacao: 'levar' | 'igual' | 'apagada' | 'parte';
}

export type ComoFoi =
  /** Está na conta, conferida, e saiu daqui. */
  | 'levado'
  /** A pessoa a apagou na conta (inteira, ou uma parte): espera a decisão dela. */
  | 'apagada'
  | 'parte'
  /** A história da conta não chegou inteira a este aparelho: não dá para juntar agora. */
  | 'nao-baixou'
  /** Não deu para juntar com a da conta, ou lendo de volta faltou algo: a cópia fica. */
  | 'nao-coube';

export interface ResultadoDeLevar {
  /** `false`: nem a estante da conta baixou, e nada foi mexido. */
  readonly feito: boolean;
  readonly textos: ReadonlyArray<{ readonly texto: TextoDaqui; readonly como: ComoFoi }>;
}

export interface OpcoesDeLevar {
  /** Os textos de sem conta (o formato de antes ou o núcleo). */
  readonly de: Armazem | EscritaNoNucleo;
  /** A conta, no núcleo. */
  readonly para: EscritaNoNucleo;
  /** O dono do armazém da conta (o nome dela em `origem.ts`). */
  readonly conta: string;
  readonly origens: Origens;
}

/** Tudo o que anda junto: a história e o que é dela, ou uma ideia. */
interface Grupo {
  readonly id: string;
  readonly tipo: 'historia' | 'ideia';
  readonly registros: Registro[];
  readonly versoes: VersaoCena[];
}

const texto = (r: Registro, campo: string): string => {
  const v = (r.dados as Record<string, unknown>)[campo];
  return typeof v === 'string' ? v : '';
};
/** A marca de um texto pelo Markdown normalizado (a cena de antes e a rica com o mesmo texto dão a mesma). */
const marca = (t: string): string => marcaDoTexto(textoNormalizado(t, true));
const donaDe = (r: Registro): string | null => texto(r, 'historia') || null;

/** Os vivos deste aparelho, em grupos. A ideia de uma história que não está mais aqui é uma ideia solta. */
async function gruposDaqui(de: Armazem | EscritaNoNucleo): Promise<Grupo[]> {
  const lote = await lerLote(de);
  const vivos = lote.registros.filter((r) => !r.apagado);
  const historias = new Map<string, Grupo>();
  for (const r of vivos) if (r.colecao === 'historias') historias.set(r.id, { id: r.id, tipo: 'historia', registros: [r], versoes: [] });
  const ideias: Grupo[] = [];
  const cenaDe = new Map<string, Grupo>();
  for (const r of vivos) {
    if (r.colecao === 'historias') continue;
    const h = historias.get(donaDe(r) ?? '');
    if (h) {
      h.registros.push(r);
      if (r.colecao === 'cenas') cenaDe.set(r.id, h);
    } else if (r.colecao === 'ideias') ideias.push({ id: r.id, tipo: 'ideia', registros: [r], versoes: [] });
  }
  for (const v of lote.versoes) cenaDe.get(v.cena)?.versoes.push(v);
  return [...historias.values(), ...ideias];
}

/** Os campos em que a pessoa escreve, por coleção. O título não conta: "História nova" sem mais nada é uma história vazia. */
const ESCRITOS: Readonly<Record<Colecao, readonly string[]>> = {
  historias: ['subtitulo', 'genero', 'formato', 'logline', 'sinopse', 'tema', 'publico', 'ponto_vista', 'tempo_verbal'],
  capitulos: ['resumo'],
  cenas: ['resumo', 'objetivo', 'conflito', 'desfecho', 'texto'],
  ideias: ['titulo', 'texto'],
  personagens: ['nome', 'papel', 'desejo', 'necessidade', 'medo', 'notas'],
};

/** Nada escrito, nem numa versão antiga de uma cena. */
const vazio = (g: Grupo): boolean => !g.versoes.some((v) => v.texto.trim() !== '') && !g.registros.some((r) => ESCRITOS[r.colecao].some((c) => texto(r, c).trim() !== ''));

const palavrasDoGrupo = (g: Grupo): number =>
  g.registros.reduce((n, r) => {
    if (r.colecao !== 'cenas' && g.tipo !== 'ideia') return n;
    const p = (r.dados as Record<string, unknown>)['palavras'];
    return n + (typeof p === 'number' && p > 0 ? p : contarPalavras(texto(r, 'texto')));
  }, 0);

/** Os aparelhos (do relógio) que gravaram os campos deste registro. */
const aparelhosDe = (r: Registro): string[] => [r.versao, ...Object.values(versoesDe(r.dados))].filter((v) => typeof v === 'string' && ehHlc(v)).map((v) => partesHlc(v as string).aparelho);

/** O que falta na conta de um grupo: os registros a juntar, as versões antigas, e o que a pessoa apagou lá. */
interface Falta {
  readonly registros: Set<string>;
  readonly versoes: VersaoCena[];
  readonly apagados: Set<string>;
}

/** O histórico de uma cena guarda até estas. */
const MAX_VERSOES = 50;

interface Contexto extends OpcoesDeLevar {
  readonly daConta: (id: string) => boolean;
  readonly aparelhoDaqui: string | null;
}

async function contexto(o: OpcoesDeLevar): Promise<Contexto> {
  const aparelhoDaqui = 'despejar' in o.de ? null : o.de.eu.slice(0, 8);
  return { ...o, aparelhoDaqui, daConta: (id) => o.origens[id]?.conta === o.conta };
}

/**
 * Compara o grupo com o que a conta tem AGORA neste aparelho. A regra dura é a do texto: um texto da conta mais novo não quer dizer que o
 * daqui esteja nela. Vale se é igual, se está numa cópia de conflito ou no histórico da cena, ou se é o que a conta deixou aqui e ninguém
 * mexeu. Os outros campos seguem a versão, como em toda junção. Os textos se comparam pela marca (o Markdown normalizado): a cena que virou
 * texto rico na conta é a mesma. `emDia`: a história da conta está inteira aqui, e o que falta nela foi mesmo apagado.
 */
async function oQueFalta(c: Contexto, g: Grupo, emDia: boolean): Promise<Falta> {
  const falta: Falta = { registros: new Set(), versoes: [], apagados: new Set() };
  const la = new Map<string, Lido>();
  if (g.tipo === 'ideia') {
    const i = await c.para.lerIdeia(g.id);
    if (i) la.set(g.id, i);
  } else for (const [id, l] of await c.para.lerTudo({ so: new Set([g.id]) })) la.set(id, l);
  const chegou = emDia || (g.tipo === 'historia' && g.registros.some((r) => r.id !== g.id && la.has(r.id)));
  const copia = c.daConta(g.id) && chegou;
  const intactas = copia && g.tipo === 'historia' && !('despejar' in c.de) ? await c.de.cenasIntactas(g.id) : new Set<string>();
  const copias = new Map<string, Set<string>>();
  for (const l of la.values()) {
    const e = l.entidade as unknown as Record<string, unknown>;
    if (l.colecao === 'cenas' && typeof e['conflito_de'] === 'string' && e['apagado'] !== true) copias.set(e['conflito_de'], (copias.get(e['conflito_de']) ?? new Set()).add(marca(String(e['texto'] ?? ''))));
  }
  // numa cópia que a conta deixou, o que a conta não tem mais foi apagado lá; só o que nasceu aqui é novo
  const nasceuAqui = (r: Registro): boolean => {
    const quem = aparelhosDe(r);
    return c.aparelhoDaqui !== null && quem.length > 0 && quem.every((a) => a === c.aparelhoDaqui);
  };
  for (const r of g.registros) {
    const l = la.get(r.id);
    if (!l) {
      if (copia && !nasceuAqui(r)) falta.apagados.add(r.id);
      else {
        falta.registros.add(r.id);
        if (r.colecao === 'cenas') falta.versoes.push(...g.versoes.filter((v) => v.cena === r.id));
      }
      continue;
    }
    const e = l.entidade as unknown as Record<string, unknown>;
    if (e['apagado'] === true) {
      falta.apagados.add(r.id);
      continue;
    }
    const daqui = versoesDe(r.dados);
    const historico = r.colecao === 'cenas' ? (await c.para.historicoDaCena(r.id).catch(() => [])).map((v) => marca(v.texto)) : [];
    for (const [campo, padrao] of Object.entries(padroes(r.colecao) as unknown as Record<string, unknown>)) {
      const bruto = (r.dados as Record<string, unknown>)[campo];
      if (r.colecao === 'cenas' && campo === 'palavras') continue; // sai do texto
      if (r.colecao === 'cenas' && campo === 'texto') {
        const t = bemFormado(typeof bruto === 'string' ? bruto : '');
        const m = marca(t);
        if (t.trim() !== '' && m !== marca(String(e['texto'] ?? '')) && !intactas.has(r.id) && !copias.get(r.id)?.has(m) && !historico.includes(m)) falta.registros.add(r.id);
        continue;
      }
      const esperado = bruto === undefined ? padrao : comTipo(bemFormado(bruto), padrao);
      const [vLa, vDaqui] = [l.versoes[campo], daqui[campo] ?? r.versao];
      if (!iguais(esperado, e[campo]) && !(vLa && vDaqui && vLa >= vDaqui)) falta.registros.add(r.id);
    }
    if (r.colecao !== 'cenas') continue;
    const vistas = new Set([...historico, ...(copias.get(r.id) ?? []), marca(String(e['texto'] ?? ''))]);
    // o que veio da conta tem as versões dela; cheio, o histórico deixa sair as mais velhas, como sempre
    if (!intactas.has(r.id) && historico.length < MAX_VERSOES) falta.versoes.push(...g.versoes.filter((v) => v.cena === r.id && v.texto.trim() !== '' && !vistas.has(marca(bemFormado(v.texto)))));
  }
  // o que mora num capítulo apagado lá não tem onde entrar
  for (const r of g.registros) if (falta.registros.has(r.id) && falta.apagados.has(texto(r, 'capitulo'))) falta.apagados.add(r.id);
  for (const id of falta.apagados) falta.registros.delete(id);
  return falta;
}

/** Como o grupo está diante da conta. `emDia`: a estante acabou de baixar, e o que falta nela foi mesmo apagado. `null` = não é oferecido. */
async function situacaoDe(c: Contexto, g: Grupo, emDia: boolean): Promise<TextoDaqui['situacao'] | null> {
  if (g.tipo === 'historia') {
    const s = await c.para.situacaoDaHistoria(g.id);
    if (s === 'de-outra') return null;
    if (s === 'apagada') return 'apagada';
    if (s === 'nao-ha') return emDia && c.daConta(g.id) ? 'apagada' : 'levar';
  }
  const f = await oQueFalta(c, g, emDia);
  if (f.registros.size > 0 || f.versoes.length > 0) return 'levar';
  if (f.apagados.size === 0) return 'igual';
  return g.tipo === 'ideia' || f.apagados.has(g.id) ? 'apagada' : 'parte';
}

const comoTexto = (c: Contexto, g: Grupo, situacao: TextoDaqui['situacao']): TextoDaqui => ({
  id: g.id,
  tipo: g.tipo,
  titulo: texto(g.registros[0]!, 'titulo').trim(),
  palavras: palavrasDoGrupo(g),
  copia: c.daConta(g.id),
  situacao,
});

/** Os grupos que esta conta pode levar: sem os vazios, os de outra conta e os que ela já levou. */
async function gruposPara(c: Contexto): Promise<Grupo[]> {
  const deixar = naoVaoPara(c.origens, c.conta);
  return (await gruposDaqui(c.de)).filter((g) => !vazio(g) && !deixar.has(g.id) && !deixar.has(donaDe(g.registros[0]!) ?? ''));
}

/** O que há aqui para a conta, sem usar a rede. O que a conta já tem igual vem com `igual` (a tela não pergunta por ele). */
export async function textosDaqui(o: OpcoesDeLevar): Promise<TextoDaqui[]> {
  const c = await contexto(o);
  const saida: TextoDaqui[] = [];
  for (const g of await gruposPara(c)) {
    const s = await situacaoDe(c, g, false);
    if (s) saida.push(comoTexto(c, g, s));
  }
  return saida;
}

/** Sai deste aparelho o que foi lido em `g`, se ninguém mexeu nele desde então (outra aba pode estar escrevendo sem conta). */
async function tirar(c: Contexto, g: Grupo): Promise<boolean> {
  if ('despejar' in c.de) {
    await c.de.esquecer({ registros: g.registros, versoes: g.versoes, dias: [], config: {} });
    return !(await gruposDaqui(c.de)).some((x) => x.id === g.id);
  }
  const agora = (await gruposDaqui(c.de)).find((x) => x.id === g.id);
  if (agora && marcaDoGrupo(agora) !== marcaDoGrupo(g)) return false;
  await c.de.esquecerDaqui(g.id);
  return true;
}

const marcaDoGrupo = (g: Grupo): string => JSON.stringify([...g.registros].sort((a, b) => (a.id < b.id ? -1 : 1)).map((r) => [r.id, r.versao, r.dados]));

/** Junta o grupo à conta, lê de volta e só então o tira daqui. */
async function levarUm(c: Contexto, g: Grupo, semBaixar: boolean, espera?: number): Promise<ComoFoi> {
  try {
    if (g.tipo === 'historia') {
      const s = await c.para.situacaoDaHistoria(g.id);
      if (s === 'apagada' || (s === 'nao-ha' && c.daConta(g.id) && !semBaixar)) return 'apagada';
      if (s === 'de-outra') return 'nao-coube';
      // uma cena da conta que ainda não chegou pareceria nova aqui
      if (s !== 'nao-ha' && !semBaixar && !(await c.para.baixar(g.id, espera))) return 'nao-baixou';
    }
    const antes = await oQueFalta(c, g, true);
    const inteira = g.tipo === 'ideia' ? antes.apagados.size > 0 : antes.apagados.has(g.id);
    if (inteira) return 'apagada';
    if (antes.registros.size > 0 || antes.versoes.length > 0) {
      if (g.tipo === 'historia' && (await c.para.situacaoDaHistoria(g.id)) === 'junta') return 'nao-coube';
      await c.para.aplicarRegistros(
        g.registros.filter((r) => antes.registros.has(r.id)),
        { modo: 'porCima', versoes: antes.versoes },
      );
      await c.para.descarregar();
    }
    const depois = await oQueFalta(c, g, true);
    if (depois.registros.size > 0 || depois.versoes.length > 0) return 'nao-coube';
    if (g.tipo === 'historia' && !['viva', 'junta'].includes(await c.para.situacaoDaHistoria(g.id))) return 'apagada';
    if (depois.apagados.size > 0) return 'parte';
    return (await tirar(c, g)) ? 'levado' : 'nao-coube';
  } catch {
    return 'nao-coube';
  }
}

/** Leva o que é para levar (ou só `ids`). Antes baixa a estante da conta; `semBaixar`: o aparelho entrou por uma mídia e nada disto esteve numa conta. */
export async function levarDaqui(o: OpcoesDeLevar & { readonly ids?: ReadonlySet<string>; readonly semBaixar?: boolean; readonly espera?: number; readonly aoComecar?: (t: TextoDaqui, i: number, n: number) => void }): Promise<ResultadoDeLevar> {
  if (!o.para.pronta) throw new Error('sem-migracao');
  if (!o.semBaixar && !(await o.para.baixar(null, o.espera))) return { feito: false, textos: [] };
  const c = await contexto(o);
  const saida: Array<{ texto: TextoDaqui; como: ComoFoi }> = [];
  const grupos = (await gruposPara(c)).filter((g) => !o.ids || o.ids.has(g.id));
  for (const [i, g] of grupos.entries()) {
    const s = await situacaoDe(c, g, !o.semBaixar).catch(() => 'levar' as const);
    if (s === null) continue;
    const t = comoTexto(c, g, s);
    if (s === 'apagada') {
      saida.push({ texto: t, como: 'apagada' });
      continue;
    }
    o.aoComecar?.(t, i + 1, grupos.length);
    const como = await levarUm(c, g, o.semBaixar === true, o.espera);
    saida.push({ texto: como === 'apagada' || como === 'parte' ? { ...t, situacao: como } : t, como });
  }
  return { feito: true, textos: saida };
}

/** A cópia daqui sai porque a pessoa mandou. A conta não muda. */
export async function apagarDaqui(o: OpcoesDeLevar, id: string): Promise<boolean> {
  const c = await contexto(o);
  const g = (await gruposPara(c)).find((x) => x.id === id);
  return g ? tirar(c, g) : false;
}

/**
 * Volta para a conta como um texto novo (outros ids), com o que está aqui: o que a pessoa apagou lá continua apagado, e nada do que ela tem é
 * mexido. Os ids saem dos de antes: repetir depois de uma queda no meio continua a mesma, em vez de fazer outra.
 */
export async function trazerDeVolta(o: OpcoesDeLevar & { readonly semBaixar?: boolean; readonly espera?: number }, id: string): Promise<{ readonly como: ComoFoi | 'sem-rede'; readonly novo: string | null }> {
  const c = await contexto(o);
  const g = (await gruposPara(c)).find((x) => x.id === id);
  if (!g) return { como: 'nao-coube', novo: null };
  if (!o.semBaixar && !(await c.para.baixar(null, o.espera))) return { como: 'sem-rede', novo: null };
  try {
    for (let n = 1; n <= 50; n++) {
      const novo = comIdsNovos(g, n);
      if (g.tipo === 'historia') {
        const s = await c.para.situacaoDaHistoria(novo.id);
        if (s === 'apagada' || s === 'de-outra' || s === 'junta') continue;
        if (s === 'viva' && !(await c.para.baixar(novo.id, o.espera))) return { como: 'nao-baixou', novo: null };
      } else if ((await c.para.lerIdeia(novo.id))?.entidade.apagado) continue;
      // o que é novo não tem origem: nada nele pode parecer apagado na conta
      const livre: Contexto = { ...c, daConta: () => false };
      await c.para.aplicarRegistros(novo.registros, { modo: 'porCima', versoes: novo.versoes });
      await c.para.descarregar();
      const falta = await oQueFalta(livre, novo, true);
      if (falta.registros.size > 0 || falta.versoes.length > 0 || falta.apagados.size > 0) return { como: 'nao-coube', novo: null };
      return { como: (await tirar(c, g)) ? 'levado' : 'nao-coube', novo: novo.id };
    }
  } catch {
    // a cópia daqui continua inteira
  }
  return { como: 'nao-coube', novo: null };
}

function comIdsNovos(g: Grupo, n: number): Grupo {
  const novos = new Map(g.registros.map((r) => [r.id, idDeterministico(parseInt(r.id.replace(/-/g, '').slice(0, 12), 16), `${r.id}:de-volta:${n}`)]));
  const registros = g.registros.map((r) => {
    const dados: Record<string, unknown> = { ...r.dados };
    for (const campo of ['historia', 'capitulo', 'conflito_de', 'virou_id']) {
      const v = dados[campo];
      if (typeof v === 'string' && novos.has(v)) dados[campo] = novos.get(v);
    }
    // a ideia de uma história que não está mais aqui volta solta
    if (g.tipo === 'ideia') dados['historia'] = null;
    return { ...r, id: novos.get(r.id)!, dados: dados as Registro['dados'] };
  });
  return { id: novos.get(g.id)!, tipo: g.tipo, registros, versoes: g.versoes.map((v) => ({ ...v, id: `${novos.get(v.cena)!}:${v.criado_em}`, cena: novos.get(v.cena)! })) };
}

/** Sobrou aqui algo de outra conta, ou que ainda não foi? (`false` = a cópia de sem conta pode sair inteira, com a meta e os dias.) */
export async function sobrouAlgoAqui(de: Armazem | EscritaNoNucleo): Promise<boolean> {
  if ((await gruposDaqui(de)).length > 0) return true;
  // o que a pessoa apagou sem conta ainda está nas 48 h da lixeira
  return !('despejar' in de) && de.indiceDoCiclo.lixeira().length > 0;
}
