// SPDX-License-Identifier: MPL-2.0

/**
 * O LEITOR DO NÚCLEO (X8-3; `docs/writer/PLANO.md` §14.8): lê os documentos do Writer como a `EscritaNoNucleo` os mostra, SÓ
 * PARA LER e sem as chaves. Quem usa é o processo principal da casca, para o espelho `.md`: o estado de cada documento fica
 * em claro DENTRO do banco cifrado da pasta (os pedaços do `Armazem` da sincronia), então basta ler os pedaços e juntar.
 *
 * Dá o pedaço da `Escrita` que o espelho usa (`historias`, `completa`, `ideias`), com as mesmas regras da `EscritaNoNucleo`:
 * só a tentativa `feita` vale (as histórias que ela montou e as que nasceram depois); a história pela ficha, ou pelo resumo
 * da estante se a ficha ainda não chegou; o texto de cada cena lido do documento dela; e a mesma ordem. O teste
 * (`tests/writer-x8.test.ts`, bloco "X8-3") confere que o espelho sai igual pelos dois.
 *
 * Cada leitura é uma fotografia: `lerNucleo` lê a estante na hora, e cada documento é lido uma vez por leitor.
 */
import { docDoEspaco, finsValendo, lerCiclo, Y, type Armazem } from '@ekfrase/sincronia';
import { nomeDoEspaco } from '@ekfrase/transporte';
import type { Arvore, HistoriaCompleta } from '../dominio.ts';
import type { Capitulo, Cena, Colecao, Entidade, Historia, Ideia, Personagem } from '../modelo.ts';
import { porOrdem } from '../ordem.ts';
import { docDaCena, ehDocDeCapitulo, ehDocDePlanejamento, ehDocDoEscondido, entidadeDoItem, lugarDoEscondido, textoDoEstado } from './itens.ts';

/**
 * De onde vêm os pedaços de cada documento (o `Armazem` da sincronia tem tudo isto). `info` e `registros` dizem o que foi
 * apagado (o ciclo de vida, AP-5), que fica de fora.
 */
export interface FonteDoLeitor extends Pick<Armazem, 'info' | 'registros'> {
  pedacos(doc: string): Promise<ReadonlyArray<{ readonly bytes: Uint8Array }>>;
  /** Os documentos que há no aparelho: é como se acham os capítulos escondidos (B7). Sem isto, eles ficam de fora. */
  documentos?(): Promise<ReadonlyArray<{ readonly id: string }>>;
}

/** O que o espelho `.md` usa da `Escrita` (`sistema/writer-os/casca/src/writer/espelho-md.ts`). */
export interface LeituraDaEscrita {
  historias(): Promise<Historia[]>;
  completa(historia: string): Promise<HistoriaCompleta>;
  ideias(filtro?: { historia?: string | null }): Promise<Ideia[]>;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

interface Entrada {
  readonly id: string;
  readonly m: Y.Map<unknown>;
  readonly doc: string;
  readonly espaco: string;
}

/**
 * Abre a leitura: `estante` é o id do documento da estante (a página o diz: ele sai da chave da pessoa, que o processo
 * principal não tem). `null` = ainda não há tentativa feita (nada a mostrar: quem chama fica com o que já tinha).
 */
export async function lerNucleo(o: { readonly fonte: FonteDoLeitor; readonly estante: string; readonly pessoa: string; readonly dono: string }): Promise<LeituraDaEscrita | null> {
  const docs = new Map<string, Y.Doc>();
  const abrir = async (id: string): Promise<Y.Doc> => {
    const ja = docs.get(id);
    if (ja) return ja;
    const y = new Y.Doc();
    for (const p of await o.fonte.pedacos(id)) Y.applyUpdate(y, p.bytes);
    docs.set(id, y);
    return y;
  };
  const estante = await abrir(o.estante);

  // a tentativa com a marca `feita` (se houvesse duas, a mais nova), como `#tentativaFeita`
  let t: number | null = null;
  for (const [k, m] of estante.getMap<Y.Map<unknown>>('migracao').entries()) {
    const n = Number(k);
    if (m instanceof Y.Map && typeof m.get('feita') === 'number' && Number.isSafeInteger(n) && n > 0 && (t === null || n > t)) t = n;
  }
  if (t === null) return null;
  const mig = estante.getMap<Y.Map<unknown>>('migracao').get(String(t));
  const idDasIdeias = mig instanceof Y.Map && typeof mig.get('ideias') === 'string' && UUID.test(mig.get('ideias') as string) ? (mig.get('ideias') as string) : null;
  const migradas = estante.getMap<Y.Map<Y.Map<unknown>>>('migradas').get(String(t));

  const lerEntrada = (id: string, m: Y.Map<unknown>): Entrada | null => {
    const espaco = m.get('espaco') as { nome?: unknown; sal?: unknown } | undefined;
    const doc = m.get('doc');
    const d = m.get('dono');
    const dono = typeof d === 'string' && /^[0-9a-f]{32}$/.test(d) ? d : o.pessoa;
    if (!espaco || typeof espaco !== 'object' || typeof espaco.nome !== 'string' || typeof espaco.sal !== 'string') return null;
    if (nomeDoEspaco(dono, espaco.sal) !== espaco.nome || typeof doc !== 'string' || !UUID.test(doc)) return null;
    return { id, m, doc, espaco: espaco.nome };
  };
  const fontes = [migradas instanceof Y.Map ? migradas : null, estante.getMap<Y.Map<unknown>>('historias')];
  const entradas = new Map<string, Entrada>();
  for (const fonte of fontes) {
    for (const [id, m] of fonte?.entries() ?? []) {
      if (!(m instanceof Y.Map) || entradas.has(id)) continue;
      const e = lerEntrada(id, m);
      if (e) entradas.set(id, e);
    }
  }

  // Sem as chaves não se lê o motivo do fim, e não precisa: o trocado é sempre um documento de antes, e aqui só se pergunta
  // pelo de agora de cada item.
  const lidos = new Map<string, Promise<boolean>>();
  const acabou = (doc: string): Promise<boolean> => {
    const ja = lidos.get(doc);
    if (ja) return ja;
    const p = lerCiclo(o.fonte, doc, null).then((d) => finsValendo(d).length > 0);
    lidos.set(doc, p);
    return p;
  };
  const historiaAcabou = (e: Entrada): Promise<boolean> => acabou(docDoEspaco(e.espaco));

  const fichaDe = async (e: Entrada): Promise<Y.Map<unknown>> => {
    const ficha = (await abrir(e.doc)).getMap<unknown>('ficha');
    return ficha.size > 0 ? ficha : e.m;
  };
  const historia = async (id: string, comApagadas = false): Promise<Historia> => {
    const e = entradas.get(id);
    if (!e) throw new Error('nao-existe');
    const h = entidadeDoItem('historias', id, await fichaDe(e), o.dono);
    if (!comApagadas && (h.apagado || (await historiaAcabou(e)))) throw new Error('nao-existe');
    return h;
  };
  const abrirSeExiste = async (id: string): Promise<Y.Doc | null> => {
    const ja = docs.get(id);
    if (ja) return ja;
    const peds = await o.fonte.pedacos(id);
    if (peds.length === 0) return null;
    const y = new Y.Doc();
    for (const p of peds) Y.applyUpdate(y, p.bytes);
    docs.set(id, y);
    return y;
  };
  // B7: os capítulos escondidos (`k.<tag>.i`), pela história a que pertencem. Só estão no aparelho de quem tem acesso.
  let lugares: Promise<Map<string, Array<{ capId: string; m: Y.Map<unknown> }>>> | null = null;
  const lugaresPorHistoria = () =>
    (lugares ??= (async () => {
      const saida = new Map<string, Array<{ capId: string; m: Y.Map<unknown> }>>();
      for (const { id } of (await o.fonte.documentos?.()) ?? []) {
        if (!ehDocDoEscondido(id)) continue;
        const y = await abrirSeExiste(id);
        const l = y ? lugarDoEscondido(y, id.slice(2, 18)) : null;
        const doc = l?.m.get('historia');
        if (!l || typeof doc !== 'string') continue;
        saida.set(doc, [...(saida.get(doc) ?? []), { capId: l.capId, m: l.m }]);
      }
      return saida;
    })());
  /** Os capítulos de uma história `formato: 2`: os do esqueleto e os escondidos que estão neste aparelho. */
  const esqueleto = async (e: Entrada, yHist: Y.Doc): Promise<Array<{ capId: string; esq: Y.Map<unknown> }>> => {
    const saida: Array<{ capId: string; esq: Y.Map<unknown> }> = [];
    for (const [capId, esq] of yHist.getMap<Y.Map<unknown>>('capitulos').entries()) if (esq instanceof Y.Map) saida.push({ capId, esq });
    const ja = new Set(saida.map((x) => x.capId));
    for (const { capId, m } of (await lugaresPorHistoria()).get(e.doc) ?? []) {
      if (ja.has(capId)) continue;
      ja.add(capId);
      saida.push({ capId, esq: m });
    }
    return saida;
  };
  const textoDaCena = async (id: string, m: Y.Map<unknown>): Promise<string> => textoDoEstado((await o.fonte.pedacos(docDaCena(id, m))).map((p) => p.bytes)) ?? '';
  const lista = async <C extends 'capitulos' | 'cenas' | 'personagens' | 'ideias'>(colecao: C, idDaHistoria: string): Promise<Entidade<C>[]> => {
    const e = entradas.get(idDaHistoria);
    if (!e) return [];
    const yHist = await abrir(e.doc);
    const v2 = yHist.getMap<unknown>('meta').get('formato') === 2;
    const saida: Entidade<C>[] = [];
    if (!v2) {
      for (const [id, m] of yHist.getMap<Y.Map<unknown>>(colecao).entries()) {
        if (!(m instanceof Y.Map) || m.get('apagado') === true) continue;
        // no `formato: 1`, o documento do capítulo tem o id dele
        if ((colecao === 'cenas' && (await acabou(docDaCena(id, m)))) || (colecao === 'capitulos' && (await acabou(id)))) continue;
        saida.push(entidadeDoItem(colecao as Colecao, id, m, o.dono, colecao === 'cenas' ? await textoDaCena(id, m) : '') as unknown as Entidade<C>);
      }
      return saida;
    }

    const normalizar = <T>(ent: T): T => {
      const r = ent as Record<string, unknown>;
      if (typeof r['historia'] === 'string') r['historia'] = idDaHistoria;
      return ent;
    };

    const planId = yHist.getMap<unknown>('meta').get('planejamento');
    const yPlan = typeof planId === 'string' && ehDocDePlanejamento(planId) ? await abrirSeExiste(planId) : null;

    if (colecao === 'personagens' || colecao === 'ideias') {
      if (!yPlan) return saida;
      for (const [id, m] of yPlan.getMap<Y.Map<unknown>>(colecao).entries()) {
        if (!(m instanceof Y.Map) || m.get('apagado') === true) continue;
        saida.push(normalizar(entidadeDoItem(colecao as Colecao, id, m, o.dono)) as unknown as Entidade<C>);
      }
      return saida;
    }

    if (colecao === 'capitulos') {
      for (const { capId, esq } of await esqueleto(e, yHist)) {
        if (esq.get('apagado') === true) continue;
        const capDocId = esq.get('doc');
        if (typeof capDocId !== 'string' || !ehDocDeCapitulo(capDocId) || (await acabou(capDocId))) continue;
        const yCap = await abrirSeExiste(capDocId);
        if (!yCap) continue;
        const ficha = yCap.getMap<unknown>('ficha');
        if (ficha.size === 0 || ficha.get('apagado') === true) continue;
        const cap = normalizar(entidadeDoItem('capitulos', capId, ficha, o.dono)) as unknown as Record<string, unknown>;
        if (typeof esq.get('ordem') === 'string') cap['ordem'] = esq.get('ordem');
        saida.push(cap as unknown as Entidade<C>);
      }
      return saida;
    }

    // cenas
    if (yPlan) {
      for (const [id, m] of yPlan.getMap<Y.Map<unknown>>('cenas').entries()) {
        if (!(m instanceof Y.Map) || m.get('apagado') === true || (await acabou(docDaCena(id, m)))) continue;
        saida.push(normalizar(entidadeDoItem('cenas', id, m, o.dono, await textoDaCena(id, m))) as unknown as Entidade<C>);
      }
    }
    for (const { esq } of await esqueleto(e, yHist)) {
      if (esq.get('apagado') === true) continue;
      const capDocId = esq.get('doc');
      if (typeof capDocId !== 'string' || !ehDocDeCapitulo(capDocId) || (await acabou(capDocId))) continue;
      const yCap = await abrirSeExiste(capDocId);
      if (!yCap) continue;
      const ficha = yCap.getMap<unknown>('ficha');
      if (ficha.size === 0 || ficha.get('apagado') === true) continue;
      for (const [id, m] of yCap.getMap<Y.Map<unknown>>('cenas').entries()) {
        if (!(m instanceof Y.Map) || m.get('apagado') === true || (await acabou(docDaCena(id, m)))) continue;
        saida.push(normalizar(entidadeDoItem('cenas', id, m, o.dono, await textoDaCena(id, m))) as unknown as Entidade<C>);
      }
    }
    return saida;
  };
  const ideias = async (filtro: { historia?: string | null } = {}): Promise<Ideia[]> => {
    const todas: Ideia[] = [];
    if (idDasIdeias) {
      for (const [id, m] of (await abrir(idDasIdeias)).getMap<Y.Map<unknown>>('ideias').entries()) if (m instanceof Y.Map && m.get('apagado') !== true) todas.push(entidadeDoItem('ideias', id, m, o.dono));
    }
    const hs = typeof filtro.historia === 'string' ? (entradas.has(filtro.historia) ? [filtro.historia] : []) : filtro.historia === null ? [] : [...entradas.keys()];
    for (const h of hs) todas.push(...(await lista('ideias', h)));
    return todas
      .filter((i) => filtro.historia === undefined || i.historia === filtro.historia)
      .sort((a, b) => Number(b.fixada) - Number(a.fixada) || (a.id < b.id ? 1 : -1));
  };
  const arvore = async (id: string): Promise<Arvore> => {
    const h = await historia(id);
    const todas = ((await lista('cenas', id)) as Cena[]).sort(porOrdem);
    const capitulos = ((await lista('capitulos', id)) as Capitulo[]).sort(porOrdem).map((capitulo) => ({ capitulo, cenas: todas.filter((c) => c.capitulo === capitulo.id) }));
    const conhecidos = new Set(capitulos.map((c) => c.capitulo.id));
    return { historia: h, soltas: todas.filter((c) => c.capitulo === null || !conhecidos.has(c.capitulo)), capitulos };
  };
  return {
    async historias() {
      const saida: Historia[] = [];
      for (const e of entradas.values()) if (!(await historiaAcabou(e))) saida.push(entidadeDoItem('historias', e.id, await fichaDe(e), o.dono));
      return saida.filter((h) => !h.apagado).sort((a, b) => (a.id < b.id ? 1 : -1));
    },
    async completa(id) {
      const personagens = ((await lista('personagens', id)) as Personagem[]).sort((a, b) => a.nome.localeCompare(b.nome) || (a.id < b.id ? -1 : 1));
      return { ...(await arvore(id)), personagens, ideias: await ideias({ historia: id }) };
    },
    ideias,
  };
}
