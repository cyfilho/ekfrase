// SPDX-License-Identifier: MPL-2.0

/**
 * O CICLO DE VIDA DOS DOCUMENTOS DE UM ESPAÇO (AP-1; ARQUITETURA §6.8, `docs/protocolo/ciclo/`): apagar, restaurar, a
 * lixeira de 48 h, trocar um documento por outro e as perguntas do conflito. É a ÚNICA peça que faz isso (regra 11 do
 * CLAUDE.md): nenhum app guarda marca de apagado, prazo de lixeira ou vetor de resgate.
 *
 * O app cria um por espaço e por aba (`CicloDoEspaco.abrir`), passa-o a cada `Documento` (a opção `ciclo`) e ao
 * `Sincronizador` do `packages/transporte`, e mostra três coisas: o que não está vivo some das listas (`acabou`), as
 * perguntas deste aparelho (`perguntas`, `responder`) e o que ainda dá para restaurar (`lixeira`, `restaurar`).
 *
 * DUAS METADES. A que só lê (`atualizar`) roda em toda aba. A que DECIDE (`conferir`: esconder, resgatar, perguntar,
 * dizer que tratou, limpar) roda numa aba só, a líder, chamada pelo `Sincronizador`. Ela pode parar no meio e ser
 * chamada de novo: cada passo só é dado por feito depois de gravado, e a cópia vem sempre antes do ciente. O pior de uma
 * queda no meio é uma cópia a mais, nunca texto a menos.
 */
import { randomBytes } from '@noble/hashes/utils.js';
import { paraBase64url, type Chaveiro, type Identidade } from '@ekfrase/identidade';
import * as Y from 'yjs';
import type { CanalDeAbas } from './abas.ts';
import type { Armazem } from './armazem.ts';
import { decidirFim, piorDecisao, type Decisao, type EstadoLido, type RespostaDaPessoa } from './ciclo.ts';
import { estadoDoCiclo, fimValendo, finsValendo, lerCiclo, retratoDe, SEM_CICLO, type DadosDoCiclo, type FimGuardado, type FimValendo } from './ciclo-do-documento.ts';
import { copiarDocumento, type OpcoesDaCopia } from './copiar.ts';
import { Documento, ErroDeSincronia, type CicloDoDocumento } from './documento.ts';
import { abrirConteudo, docDoEspaco, DOCUMENTOS_NO_FIM, ehDocDoEspaco, ehDoCiclo, ehEnvelopeDoCiclo, lerEnvelope, provaDe, type RespostaDoCiente, type RetratoComProva } from './envelope.ts';
import type { IndiceDoCiclo, NaLixeira, Pergunta, PorqueDoConflito } from './indice-do-ciclo.ts';
import { PAPEIS_QUE_ESCREVEM, podeNoCiclo, type Papel, type Porteiro } from './porteiro.ts';

/** O tipo do documento reservado do espaço (só leva envelopes do ciclo; o Y.Doc dele fica vazio). */
export const TIPO_DO_DOC_DO_ESPACO = 'espaco';

/** O que o app faz quando a base precisa de um lugar para uma cópia. */
export interface GanchosDoCiclo {
  /** Cria (ainda fora das listas) e abre o documento novo que recebe a cópia de `de`. */
  novoDocumento(de: string, porque: 'resgate' | 'manter'): Promise<Documento>;
  /** Um documento foi trocado, e este aparelho tinha nele texto que o sucessor não tem: a cópia vai para o lado dele. */
  aoResgatar(copia: Documento, de: string, sucessor: string): void | Promise<void>;
  /** A pessoa quis manter o que já saiu da nuvem: a cópia entra no lugar de `de`. */
  aoManterNovo(copia: Documento, de: string): void | Promise<void>;
  /**
   * A pessoa quis guardar uma cópia do espaço inteiro (o coautor, ou a dona no "Manter" tarde demais): o app cria um
   * espaço dela e recria nele cada documento que `abrir` der (com o `copiarDocumento` e as ligações entre eles). Só pode
   * terminar quando a cópia estiver gravada.
   */
  aoGuardarCopia(origem: { readonly espaco: string; readonly documentos: readonly string[]; abrir(doc: string): Promise<Y.Doc | null> }): Promise<void>;
  /**
   * Um documento que só acompanha outro (os comentários de uma cena) e nunca é perguntado: apagado, ele some com o outro
   * também no aparelho que escreveu nele depois. O trocado continua sendo resgatado.
   */
  semPergunta?(doc: string): boolean;
  /** O tipo das raízes de um documento, para a cópia (`OpcoesDaCopia.raizes`). */
  raizes?(doc: string): OpcoesDaCopia['raizes'];
  /** Uma conferência falhou num documento (ela tenta de novo na próxima vez). Só para o diagnóstico. */
  aoFalhar?(doc: string, erro: unknown): void;
}

export interface OpcoesDoCiclo {
  readonly espaco: string;
  /** O nome do app, para a lixeira e as perguntas (`notas`, `writer`…). */
  readonly app: string;
  readonly armazem: Armazem;
  /** As chaves deste aparelho. */
  readonly identidade: Identidade;
  /** A pessoa deste aparelho e a dona do espaço (endereços). */
  readonly pessoa: string;
  readonly dona: string;
  readonly porteiro: Porteiro;
  /** As chaves de um documento do espaço, também do reservado (`docDoEspaco(espaco)`); `null` = este aparelho não tem. */
  chaveiroDe(doc: string): Chaveiro | null;
  /**
   * Abre um documento do espaço (ou devolve o que já está aberto), mesmo o que acabou. `null` = não dá. Quem abre, e os
   * ganchos, não esperam por nenhum método deste ciclo: ele faz uma coisa por vez, e está esperando por eles.
   */
  abrir(doc: string): Promise<Documento | null>;
  /** Os documentos do espaço que o app conhece. */
  documentos(): readonly string[] | Promise<readonly string[]>;
  readonly indice: IndiceDoCiclo;
  readonly ganchos: GanchosDoCiclo;
  /** Há uma nuvem que conta as 48 h? (padrão: não; então conta o relógio deste aparelho). */
  readonly temNuvem?: () => boolean;
  readonly canal?: CanalDeAbas | null;
  readonly agora?: () => number;
}

/** O que a nuvem não aceitou deste aparelho por causa do ciclo (o `Sincronizador` passa). */
export interface RecusaDoCiclo {
  readonly doc: string;
  /**
   * - `fim`: o documento acabou, e o que subia passa do retrato;
   * - `definitivo`: a volta chegou depois das 48 h;
   * - `apagado`: uma ponte de antes, que apagava sem um fim assinado.
   */
  readonly motivo: 'fim' | 'definitivo' | 'apagado';
  /** O id do fim que barrou (só no motivo `fim`, e só da ponte que o diz). */
  readonly fim?: string;
  /** Os envelopes recusados. */
  readonly envelopes: readonly Uint8Array[];
}

/** O que a tela conta de uma pergunta (as horas são as que cada aparelho anotou, e só informam). */
export interface DetalhesDaPergunta {
  /** Quem apagou; `null` quando uma ponte de antes apagou sem um fim assinado. `pessoa` é `null` se já não se sabe de quem é o aparelho. */
  readonly apagou: { readonly aparelho: string; readonly pessoa: string | null; readonly quando: number } | null;
  /** Só no `porque` `restaurado`: o aparelho que tinha restaurado. */
  readonly restaurou: string | null;
  /** A última vez que este aparelho escreveu ali; `null` se nunca. */
  readonly editado: number | null;
}

/** Um documento do espaço que acabou, como a tela do app o mostra a quem cuida do espaço (não só a quem o apagou). */
export interface AcabadoNoEspaco {
  readonly doc: string;
  readonly estado: 'lixeira' | 'definitivo';
  readonly motivo: 'apagado' | 'trocado';
  readonly sucessor: string | null;
  readonly nome: string;
  /** O fim mais novo dos que valem. */
  readonly fim: string;
  readonly aparelho: string;
  /** De quem é (ou era) o aparelho; `null` se não se sabe. */
  readonly pessoa: string | null;
  readonly quando: number;
  /** Os apagados de uma vez têm o mesmo. */
  readonly lote: string;
}

const VIVO: EstadoLido = { estado: 'vivo', retrato: {}, motivo: null };
const fimSemAssinatura = (doc: string): string => `apagado.${doc}`;

export class CicloDoEspaco implements CicloDoDocumento {
  readonly espaco: string;
  /** O id do documento reservado (`_espaco.<espaço>`). */
  readonly doc: string;
  readonly #o: OpcoesDoCiclo;
  readonly #eu: string;
  readonly #agora: () => number;
  /** O que se leu do ciclo de cada documento do espaço que tem um. */
  readonly #lidos = new Map<string, DadosDoCiclo>();
  /** Os documentos que já se conferiu serem deste espaço (`#soDaqui`). */
  readonly #daqui = new Set<string>();
  readonly #abertos = new Set<Documento>();
  readonly #aoMudar = new Set<() => void>();
  #reservado: Documento | null = null;
  #tirarDoCanal: (() => void) | null = null;
  #vez: Promise<unknown> = Promise.resolve();
  #fechado = false;

  private constructor(o: OpcoesDoCiclo) {
    this.#o = o;
    this.espaco = o.espaco;
    this.doc = docDoEspaco(o.espaco);
    this.#eu = o.identidade.endereco;
    this.#agora = o.agora ?? Date.now;
  }

  /** Abre o ciclo do espaço e lê o que já aconteceu nele. Não decide nada: isso é do `conferir`. */
  static async abrir(o: OpcoesDoCiclo): Promise<CicloDoEspaco> {
    const c = new CicloDoEspaco(o);
    const chaveiro = o.chaveiroDe(c.doc);
    if (chaveiro) {
      c.#reservado = await Documento.abrir({
        id: c.doc,
        tipo: TIPO_DO_DOC_DO_ESPACO,
        armazem: o.armazem,
        identidade: o.identidade,
        chaveiro,
        porteiro: o.porteiro,
        canal: o.canal ?? null,
        agora: c.#agora,
      });
      c.#reservado.aoFim(() => void c.#naVez(() => c.#reler([c.doc])).catch(() => undefined));
    }
    c.#tirarDoCanal =
      o.canal?.aoReceber((m) => {
        // outra aba fez (ou recebeu) um envelope do ciclo: ele já está no armazém
        if (ehEnvelopeDoCiclo(m.envelope) && !ehDocDoEspaco(m.doc)) void c.#naVez(async () => (await c.#eDaqui(m.doc)) && c.#reler([m.doc])).catch(() => undefined);
      }) ?? null;
    await c.atualizar();
    return c;
  }

  // --- o que as telas leem -------------------------------------------------------------------------------------------

  /** O documento reservado, aberto (para o `Sincronizador`); `null` se este aparelho não tem a chave dele. */
  get reservado(): Documento | null {
    return this.#reservado;
  }

  /** O estado do espaço inteiro. */
  estadoDoEspaco(): EstadoLido {
    return this.#estadoLido(this.doc);
  }

  /** O estado de um documento, contando o fim do espaço. */
  estado(doc: string): EstadoLido {
    const doEspaco = this.#lidos.get(this.doc);
    if (doEspaco && doc !== this.doc && finsValendo(doEspaco).length > 0) return estadoDoCiclo(doEspaco, { ...this.#relogio(), doc });
    return this.#estadoLido(doc);
  }

  /** O documento saiu da vista (na lixeira, trocado ou acabado)? É o que tira um item das listas do app. */
  /** O estado só do documento, sem contar o fim do espaço inteiro: o que estava vivo numa história apagada segue vivo aqui. */
  estadoProprio(doc: string): EstadoLido {
    return this.#estadoLido(doc);
  }

  acabou(doc: string): boolean {
    return this.estado(doc).estado !== 'vivo';
  }

  /** Os documentos do espaço que têm ciclo (o transporte continua levando os envelopes deles). */
  documentosDoCiclo(): string[] {
    return [...new Set([...(this.#reservado ? [this.doc] : []), ...this.#lidos.keys()])].sort();
  }

  /** As perguntas que ESTE aparelho espera responder neste espaço. */
  perguntas(): Pergunta[] {
    return this.#o.indice.perguntas().filter((p) => p.aparelho === this.#eu && p.espaco === this.espaco);
  }

  /** O que a pessoa apagou neste espaço e ainda dá para restaurar aqui, do mais novo ao mais antigo. */
  lixeira(): NaLixeira[] {
    return this.#o.indice.lixeira().filter((x) => x.espaco === this.espaco && this.#estadoLido(x.doc).estado === 'lixeira');
  }

  /**
   * Tudo o que acabou no espaço, de quem quer que o tenha apagado, menos o que a pessoa já apagou de vez (o próprio espaço
   * não entra). É de onde o app tira a lixeira de quem cuida do espaço e as alterações.
   */
  acabados(): AcabadoNoEspaco[] {
    const naLixeira = new Map(this.#o.indice.lixeira().filter((x) => x.espaco === this.espaco).map((x) => [x.doc, x] as const));
    const saida: AcabadoNoEspaco[] = [];
    for (const [doc, d] of this.#lidos) {
      const f = finsValendo(d).at(-1);
      const e = this.#estadoLido(doc);
      if (doc === this.doc || !f || e.estado === 'vivo' || this.#o.indice.apagouDeVez(f.id)) continue;
      const quando = f.quando ?? f.recebido;
      saida.push({
        doc,
        estado: e.estado,
        motivo: e.motivo ?? 'apagado',
        sucessor: e.sucessor ?? null,
        nome: f.nome,
        fim: f.id,
        aparelho: f.aparelho,
        pessoa: this.#pessoaDe(f.aparelho),
        quando,
        lote: naLixeira.get(doc)?.lote ?? `${f.aparelho}.${quando}`,
      });
    }
    return saida.sort((a, b) => b.quando - a.quando || (a.doc < b.doc ? -1 : 1));
  }

  /** O que contar de uma pergunta: quem apagou, em que aparelho e quando, e quando este aparelho escreveu pela última vez. */
  detalhes(p: Pergunta): Promise<DetalhesDaPergunta> {
    return this.#naVez(async () => {
      await this.#reler([p.doc]);
      const d = this.#lidos.get(p.doc) ?? SEM_CICLO;
      const f = d.fins.find((x) => x.id === p.fim);
      let editado: number | null = null;
      for (const doc of p.doc === this.doc ? await this.#docs() : [p.doc]) {
        const minha = (await this.#o.armazem.registros(doc, { aparelho: this.#eu })).filter((r) => r.tipo === 'atualizacao').at(-1);
        if (minha && minha.recebido > (editado ?? 0)) editado = minha.recebido;
      }
      return {
        apagou: f ? { aparelho: f.aparelho, pessoa: this.#pessoaDe(f.aparelho), quando: f.quando ?? f.recebido } : null,
        restaurou: p.porque === 'restaurado' ? (d.voltas.filter((v) => v.fim === p.fim && v.aparelho !== this.#eu).at(-1)?.aparelho ?? null) : null,
        editado,
      };
    });
  }

  /**
   * As outras pessoas que escreveram no espaço e têm, ou já tiveram, papel de escrever: quem poderá guardar uma cópia se a dona o apagar.
   * É o número do aviso do `apagarEspaco`.
   */
  escritores(): Promise<string[]> {
    return this.#naVez(async () => {
      const saida = new Set<string>();
      for (const doc of await this.#docs()) {
        for (const a of await this.#autores(doc)) {
          const pessoa = this.#pessoaDe(a);
          // quem já saiu do espaço não recebe mais nada dele, nem a pergunta
          if (pessoa !== null && pessoa !== this.#o.pessoa && this.#jaEscreveu(pessoa) && this.#papelNoEspaco(pessoa) !== null) saida.add(pessoa);
        }
      }
      return [...saida].sort();
    });
  }

  /** O estado de algum documento mudou. (As perguntas e a lixeira avisam também pelo índice.) */
  aoMudar(f: () => void): () => void {
    this.#aoMudar.add(f);
    return () => void this.#aoMudar.delete(f);
  }

  /** A pessoa pode apagar ou restaurar este documento (ou o espaço, com `this.doc`)? */
  pode(tipo: 'fim' | 'volta', doc: string): boolean {
    return podeNoCiclo(this.#o.porteiro, this.#o.pessoa, { tipo, doc, temEnvelope: false });
  }

  // --- para o Documento ------------------------------------------------------------------------------------------------

  fimDoEspaco(doc: string): FimValendo | null {
    const d = this.#lidos.get(this.doc);
    return d && doc !== this.doc && finsValendo(d).length > 0 ? fimValendo(d, doc) : null;
  }

  ligar(documento: Documento): () => void {
    this.#abertos.add(documento);
    return () => void this.#abertos.delete(documento);
  }

  // --- o que a pessoa faz ----------------------------------------------------------------------------------------------

  /**
   * Apaga documentos (vão para a lixeira e podem voltar por 48 h). Os de uma chamada só formam um lote e voltam juntos.
   * `junto`: o que só acompanha outro do lote (`NaLixeira.junto`).
   */
  apagar(itens: ReadonlyArray<{ readonly doc: string; readonly nome: string; readonly junto?: boolean }>): Promise<string> {
    return this.#naVez(async () => {
      for (const { doc } of itens) this.#exigir('fim', doc);
      await this.#reler(itens.map((x) => x.doc));
      const lote = paraBase64url(randomBytes(12));
      // a mesma hora em todos: é por ela que os outros aparelhos sabem que foram apagados juntos
      const quando = this.#agora();
      for (const [ordem, { doc, nome, junto }] of itens.entries()) {
        if (this.acabou(doc)) continue;
        const e = await (await this.#abrirDoc(doc)).fazerFim({ motivo: 'apagado', nome, quando });
        await this.#reler([doc]);
        this.#porNaLixeira(doc, nome, e.id, lote, ordem, junto);
      }
      return lote;
    });
  }

  /** Apaga o espaço inteiro (a história, o mundo). Só a pessoa dona. */
  apagarEspaco(nome: string): Promise<void> {
    return this.#naVez(async () => {
      this.#exigir('fim', this.doc);
      const reservado = this.#exigirReservado();
      if (this.acabou(this.doc)) return;
      // o que ainda se digitava entra no retrato: a própria pessoa acabou de apagar, não há o que perguntar a ela
      await Promise.all([...this.#abertos].map((d) => d.descarregar()));
      const documentos = new Map<string, RetratoComProva>();
      for (const doc of (await this.#docs()).slice(0, DOCUMENTOS_NO_FIM)) {
        const retrato = await retratoDe(this.#o.armazem, doc, this.#o.porteiro);
        if (Object.keys(retrato).length > 0) documentos.set(doc, retrato);
      }
      const e = await reservado.fazerFim({ motivo: 'apagado', nome, documentos });
      await this.#reler([this.doc]);
      this.#porNaLixeira(this.doc, nome, e.id, e.id);
    });
  }

  /**
   * Troca um documento por outro que o continua (converter, trancar, mudar de capítulo): o app já criou o `sucessor` com o
   * conteúdo. Não passa pela lixeira da pessoa. O que outro aparelho escreveu no antigo sem ver a troca vira uma cópia ao
   * lado do sucessor, lá (`aoResgatar`).
   */
  trocar(doc: string, sucessor: string, nome: string): Promise<void> {
    return this.#naVez(async () => {
      this.#exigir('fim', doc);
      await (await this.#abrirDoc(doc)).fazerFim({ motivo: 'trocado', sucessor, nome });
      await this.#reler([doc]);
    });
  }

  /** Restaura documentos da lixeira. Lança `definitivo` se as 48 h já passaram. */
  restaurar(docs: readonly string[]): Promise<void> {
    return this.#naVez(async () => {
      for (const doc of docs) {
        this.#exigir('volta', doc);
        if (this.#estadoLido(doc).estado === 'definitivo') throw new ErroDeSincronia('definitivo');
      }
      for (const doc of docs) await this.#voltar(doc);
    });
  }

  /** Restaura tudo o que foi apagado junto. */
  restaurarLote(lote: string): Promise<void> {
    return this.restaurar(
      this.lixeira()
        .filter((x) => x.lote === lote)
        .map((x) => x.doc),
    );
  }

  restaurarEspaco(): Promise<void> {
    return this.restaurar([this.doc]);
  }

  /**
   * "Apagar de vez" o que está na lixeira: a pessoa abre mão de restaurar. O item sai da lixeira em todos os aparelhos dela e
   * não volta a aparecer. Nenhum envelope novo sai daqui: o conteúdo é tirado quando as 48 h passam, como o de qualquer
   * fim. O documento com uma pergunta aberta neste aparelho fica como está, porque há nele texto que quem apagou não viu.
   * Vale também para o que outra pessoa apagou: some da lixeira desta (`acabados`), e quem apagou ainda pode restaurar.
   */
  apagarDeVez(docs: readonly string[]): Promise<void> {
    return this.#naVez(async () => {
      const comPergunta = new Set(this.perguntas().map((p) => p.doc));
      const naLixeira = new Map(this.#o.indice.lixeira().filter((x) => x.espaco === this.espaco).map((x) => [x.doc, x.fim] as const));
      for (const doc of new Set(docs)) {
        if (comPergunta.has(doc)) continue;
        const guardado = naLixeira.get(doc);
        const fins = new Set([...(guardado ? [guardado] : []), ...finsValendo(this.#lidos.get(doc) ?? SEM_CICLO).map((f) => f.id)]);
        if (fins.size > 0) this.#o.indice.apagarDeVez(doc, [...fins], this.#eu, this.#agora());
      }
    });
  }

  /**
   * Responde a uma pergunta deste aparelho: `manter` ou `apagar` num conflito, `copia` ou `deixar` quando a dona apagou
   * o espaço. Se a cópia falhar, a pergunta continua aberta.
   */
  responder(p: Pergunta, resposta: RespostaDaPessoa): Promise<void> {
    return this.#naVez(async () => {
      if (p.aparelho !== this.#eu || p.espaco !== this.espaco) throw new RangeError('a pergunta é de outro aparelho ou de outro espaço');
      if ((p.tipo === 'conflito') !== (resposta === 'manter' || resposta === 'apagar')) throw new RangeError(`"${resposta}" não responde a esta pergunta`);
      await this.#reler([p.doc]);
      const semAssinatura = p.fim === fimSemAssinatura(p.doc);
      const vale = semAssinatura ? this.#lidos.get(p.doc)?.ficha?.recusado === 'perguntar' : this.#estadoLido(p.doc).estado !== 'vivo';
      // alguém desfez o fim enquanto a pergunta estava na tela: não há mais o que responder
      if (!vale) return this.#o.indice.tirarPergunta(p);
      if (resposta === 'manter') {
        if (!semAssinatura && this.#comoManter(p.doc) === 'restaurar') await this.#voltar(p.doc);
        else await this.#manterNovo(p.doc, semAssinatura);
      } else if (resposta === 'copia') {
        await this.#copiarEspaco();
        await this.#darCiente(p.doc, 'copia');
      } else if (semAssinatura) {
        await this.#o.armazem.anotarCiclo(p.doc, { recusado: 'tratado' });
      } else {
        await this.#darCiente(p.doc, 'apagou');
      }
      this.#o.indice.responder({ fim: p.fim, aparelho: p.aparelho, resposta, quando: this.#agora() });
      await this.#reler([p.doc]);
      await this.#tratar(p.doc);
    });
  }

  // --- o que chega de fora (chamado pelo Sincronizador, na aba líder) ----------------------------------------------------

  /** Relê do armazém o ciclo de todos os documentos do espaço (barato: só abre os que têm um). */
  atualizar(): Promise<void> {
    return this.#naVez(async () => this.#reler(await this.#comCiclo()));
  }

  /** Decide o que falta decidir em todo o espaço. Chamar ao ligar, depois do que chega e de tempos em tempos. */
  conferir(): Promise<void> {
    return this.#naVez(() => this.#conferir());
  }

  /**
   * A nuvem disse que um fim é definitivo: as 48 h dela passaram. `false` = o fim ainda não chegou aqui, e nada foi
   * anotado (quem chamou diz de novo depois que ele chegar).
   */
  nuvemDisse(doc: string, fim: string): Promise<boolean> {
    return this.#naVez(async () => {
      if (!(await this.#temFim(doc, fim)) || !(await this.#eDaqui(doc))) return false;
      if ((await this.#o.armazem.info(doc))?.ciclo?.definitivos?.includes(fim)) return true;
      await this.#o.armazem.anotarCiclo(doc, { definitivo: fim });
      await this.#conferir();
      return true;
    });
  }

  /** Este fim está guardado aqui, no próprio documento ou no reservado (o do espaço inteiro)? */
  temFim(doc: string, fim: string): Promise<boolean> {
    return this.#naVez(async () => (await this.#temFim(doc, fim)) || (await this.#temFim(this.doc, fim)));
  }

  /** A nuvem recusou envelopes deste aparelho por causa do ciclo. */
  recusou(r: RecusaDoCiclo): Promise<void> {
    return this.#naVez(async () => {
      if (!(await this.#eDaqui(r.doc))) return;
      const meus = r.envelopes.map((b) => lerEnvelope(b)).filter((e) => e !== null && e.doc === r.doc && e.aparelho === this.#eu);
      if (r.motivo === 'definitivo') {
        for (const e of meus) if (e?.claro?.tipo === 'volta') await this.#o.armazem.anotarCiclo(r.doc, { definitivo: e.claro.fim });
      } else if (r.motivo === 'apagado' && meus.some((e) => e?.tipo === 'atualizacao')) {
        // sem um fim assinado, a palavra do servidor não esconde nem limpa nada: só leva a pergunta à pessoa
        const lido = await lerCiclo(this.#o.armazem, r.doc, null);
        if (lido.fins.length === 0 && !lido.ficha?.recusado) await this.#o.armazem.anotarCiclo(r.doc, { recusado: 'perguntar' });
      }
      await this.#conferir();
    });
  }

  async fechar(): Promise<void> {
    if (this.#fechado) return;
    this.#fechado = true;
    await this.#vez;
    this.#tirarDoCanal?.();
    this.#aoMudar.clear();
    await this.#reservado?.fechar();
  }

  // --- por dentro ------------------------------------------------------------------------------------------------------

  #naVez<T>(f: () => Promise<T>): Promise<T> {
    if (this.#fechado) return Promise.reject(new ErroDeSincronia('fechado'));
    const vez = this.#vez.then(f, f);
    this.#vez = vez.catch(() => undefined);
    return vez;
  }

  #relogio(): { readonly temNuvem: boolean; readonly agora: number } {
    return { temNuvem: this.#o.temNuvem?.() ?? false, agora: this.#agora() };
  }

  /** O estado pelo ciclo do próprio documento (sem o do espaço). */
  #estadoLido(doc: string): EstadoLido {
    const d = this.#lidos.get(doc);
    if (!d) return VIVO;
    const e = estadoDoCiclo(d, this.#relogio());
    return e.estado === 'vivo' && d.ficha?.recusado === 'tratado' ? { estado: 'definitivo', retrato: {}, motivo: 'apagado' } : e;
  }

  async #temFim(doc: string, fim: string): Promise<boolean> {
    return (await lerCiclo(this.#o.armazem, doc, this.#o.chaveiroDe(doc))).fins.some((f) => f.id === fim);
  }

  /** O documento é deste espaço? (O armazém é um só para todos os espaços da pessoa.) */
  async #eDaqui(doc: string): Promise<boolean> {
    if (doc === this.doc || this.#lidos.has(doc)) return true;
    return (await this.#o.documentos()).includes(doc) || (await this.#o.armazem.info(doc))?.ciclo?.espaco === this.espaco;
  }

  /** Os documentos deste espaço cuja ficha tem ciclo. */
  async #comCiclo(): Promise<string[]> {
    const daqui = new Set(await this.#o.documentos());
    return (await this.#o.armazem.documentos())
      .filter((i) => i.ciclo && (i.id === this.doc || (i.ciclo.espaco === undefined ? daqui.has(i.id) : i.ciclo.espaco === this.espaco)))
      .map((i) => i.id);
  }

  /**
   * Todos os documentos do espaço que este aparelho tem, menos o reservado: os que o app lista e os que já se anotaram
   * aqui (`tratados`: depois de limpar, o app pode não os listar mais). A lista que vem no fim não serve: quem o assinou
   * poderia pôr nela documentos de outro espaço desta pessoa.
   */
  async #docs(): Promise<string[]> {
    const tem = new Set((await this.#o.armazem.documentos()).map((i) => i.id));
    const anotados = Object.keys(this.#lidos.get(this.doc)?.ficha?.tratados ?? {});
    const saida: string[] = [];
    for (const d of new Set([...(await this.#o.documentos()), ...this.#lidos.keys(), ...anotados])) if (tem.has(d) && !ehDocDoEspaco(d) && (await this.#soDaqui(d))) saida.push(d);
    return saida.sort();
  }

  /**
   * O texto guardado abre com as chaves deste espaço? O armazém é um só para todos os espaços da pessoa, e outro membro
   * pode ter escrito na lista do app o id de um documento que é de outro espaço dela. Nada se decide, copia nem limpa num
   * documento que tenha algum envelope de fora.
   */
  async #soDaqui(doc: string, deNovo = false): Promise<boolean> {
    if (doc === this.doc || (!deNovo && this.#daqui.has(doc))) return true;
    this.#daqui.delete(doc);
    const chaveiro = this.#o.chaveiroDe(doc);
    if (!chaveiro) return false;
    for (const r of await this.#o.armazem.registros(doc)) {
      // o toco não tem o que abrir, e os do ciclo o `Documento` já abriu com a chave daqui
      if (r.bytes.length === 0 || ehDoCiclo(r.tipo)) continue;
      const e = lerEnvelope(r.bytes);
      const chave = e && chaveiro.daEpoca(e.epoca);
      if (!e || !chave || !abrirConteudo(e, chave)) return false;
    }
    this.#daqui.add(doc);
    return true;
  }

  async #limpar(doc: string): Promise<void> {
    if (await this.#soDaqui(doc, true)) await this.#o.armazem.limparConteudo(doc);
  }

  /**
   * Relê o ciclo dos documentos dados. Se algo mudou, os documentos abertos ficam sabendo antes de isto terminar (quem
   * restaurou já pode escrever), e depois as telas.
   */
  async #reler(docs: readonly string[]): Promise<void> {
    const mudaram = new Set<string>();
    for (const doc of docs) {
      const antes = this.#lidos.get(doc);
      const d = await lerCiclo(this.#o.armazem, doc, this.#o.chaveiroDe(doc));
      if (!d.ficha) continue;
      if (d.ficha.espaco === undefined) await this.#o.armazem.anotarCiclo(doc, { espaco: this.espaco });
      this.#lidos.set(doc, d);
      if (JSON.stringify(resumoDe(antes ?? SEM_CICLO)) === JSON.stringify(resumoDe(d))) continue;
      mudaram.add(doc);
    }
    if (mudaram.size === 0) return;
    // o fim do espaço vale para todos
    const avisar = [...this.#abertos].filter((a) => mudaram.has(this.doc) || mudaram.has(a.id));
    await Promise.all(avisar.map((a) => a.conferirFim().catch(() => undefined)));
    for (const f of this.#aoMudar) f();
  }

  #exigir(tipo: 'fim' | 'volta', doc: string): void {
    if (!this.pode(tipo, doc)) throw new ErroDeSincronia('sem-permissao');
  }

  #exigirReservado(): Documento {
    if (!this.#reservado) throw new ErroDeSincronia('sem-chave');
    return this.#reservado;
  }

  async #abrirDoc(doc: string): Promise<Documento> {
    if (doc === this.doc) return this.#exigirReservado();
    const d = await this.#o.abrir(doc);
    if (!d) throw new ErroDeSincronia('sem-chave');
    return d;
  }

  #porNaLixeira(doc: string, nome: string, fim: string, lote: string, ordem = 0, junto = false): void {
    this.#o.indice.porNaLixeira({ doc, espaco: this.espaco, app: this.#o.app, nome, fim, quando: this.#agora(), lote, ordem, ...(junto ? { junto } : {}) });
  }

  async #voltar(doc: string): Promise<void> {
    const d = await this.#abrirDoc(doc);
    for (const f of finsValendo(this.#lidos.get(doc) ?? SEM_CICLO)) await d.fazerVolta(f.id);
    await this.#reler([doc]);
    await this.#desfazerLimpeza(doc);
    this.#o.indice.tirarDaLixeira(doc);
  }

  /** O documento (ou o espaço) voltou: se o conteúdo já tinha saído daqui, ele volta a ser pedido aos outros. */
  async #desfazerLimpeza(doc: string): Promise<void> {
    // num espaço que acabou, o que estava vivo continua limpo: só a volta do espaço o traz de novo
    if (this.estadoDoEspaco().estado !== 'vivo') return;
    if (doc === this.doc && this.#lidos.get(doc)?.ficha?.limpo) {
      for (const d of await this.#docs()) if (this.#estadoLido(d).estado === 'vivo') await this.#o.armazem.anotarCiclo(d, { limpo: false });
    }
    if (this.#estadoLido(doc).estado !== 'vivo' || !this.#lidos.get(doc)?.ficha?.limpo) return;
    await this.#o.armazem.anotarCiclo(doc, { limpo: false });
    await this.#reler([doc]);
  }

  /** A última MUDANÇA deste aparelho no documento (as bases e os envelopes do ciclo não escrevem nada). */
  async #meu(doc: string): Promise<number> {
    return (await this.#o.armazem.registros(doc, { aparelho: this.#eu })).filter((r) => r.tipo === 'atualizacao').at(-1)?.seq ?? 0;
  }

  /**
   * Até que `seq` DESTE aparelho algum destes fins prova ter visto. A palavra sem a prova certa não conta: ela esconderia
   * calado o texto daqui (e um aparelho que perdeu a própria cadeia pergunta, que é o seguro).
   */
  async #vistoDeMim(doc: string, fins: readonly FimGuardado[]): Promise<number> {
    let visto = 0;
    for (const f of fins) {
      const v = (f.documentos ? f.documentos.get(doc) : f.vistos)?.[this.#eu];
      if (!v || v.seq <= visto) continue;
      const [r] = await this.#o.armazem.registros(doc, { aparelho: this.#eu, depoisDe: v.seq - 1 });
      if (r?.seq === v.seq && provaDe(r.id) === v.prova) visto = v.seq;
    }
    return visto;
  }

  /**
   * Este aparelho já tratou o fim? O próprio fim vale como ciente de quem o fez. Nenhum dos dois conta se depois dele este
   * aparelho escreveu (`meu`) ou tentou restaurar (a volta que a nuvem recusou por chegar tarde).
   */
  #tratou(d: DadosDoCiclo, f: FimGuardado, meu: number): boolean {
    const depoisDe = Math.max(meu, ...d.voltas.filter((v) => v.fim === f.id && v.aparelho === this.#eu).map((v) => v.seq));
    return (f.aparelho === this.#eu && f.seq > depoisDe) || d.cientes.some((c) => c.fim === f.id && c.aparelho === this.#eu && c.seq > depoisDe);
  }

  async #tratouTudo(doc: string, d: DadosDoCiclo): Promise<boolean> {
    const meu = await this.#meu(doc);
    return meu === 0 || finsValendo(d).every((f) => this.#tratou(d, f, meu));
  }

  /**
   * O fim só vale de novo porque a nuvem disse `definitivo`, contra a volta de OUTRO aparelho? Deixa de contar quando esse
   * aparelho diz que já fez o documento novo, ou quando a pessoa já respondeu aqui.
   */
  #desfeito(d: DadosDoCiclo, f: FimGuardado): boolean {
    const cientes = d.cientes.filter((c) => c.fim === f.id);
    if (cientes.some((c) => c.aparelho === this.#eu && (c.resposta === 'novo' || c.resposta === 'apagou'))) return false;
    return d.voltas.some((v) => v.fim === f.id && v.aparelho !== this.#eu && !cientes.some((c) => c.aparelho === v.aparelho && c.resposta === 'novo' && c.seq > v.seq));
  }

  /** Quem fez o fim ainda poderia fazê-lo hoje? (O papel de quando o assinou já foi conferido; a época é ele quem escreve.) */
  #aindaPode(doc: string, f: FimGuardado): boolean {
    const a = this.#o.porteiro.aparelho(f.aparelho);
    return a.ok && podeNoCiclo(this.#o.porteiro, a.pessoa, { tipo: 'fim', doc, temEnvelope: true });
  }

  /** Por que nenhum destes fins basta para o texto sumir calado; `null` = algum deles basta. */
  #duvida(doc: string, d: DadosDoCiclo, fins: readonly FimGuardado[]): 'restaurado' | 'saiu' | null {
    const porques = fins.map((f) => (this.#desfeito(d, f) ? 'restaurado' : this.#aindaPode(doc, f) ? null : 'saiu'));
    return porques.includes(null) ? null : (porques.at(-1) ?? null);
  }

  #comoManter(doc: string): 'restaurar' | 'novo' {
    return this.#estadoLido(doc).estado === 'lixeira' && this.pode('volta', doc) ? 'restaurar' : 'novo';
  }

  /** Manda o ciente de cada fim que vale e ainda não o tem. Quem só lê não precisa dizer nada (§7). */
  async #darCiente(doc: string, resposta: RespostaDoCiente): Promise<void> {
    if (doc === this.doc) {
      // os cientes do espaço não estão na cadeia de cada documento: anota-se até onde ele valeu em cada um
      const tratados: Record<string, number> = {};
      for (const x of await this.#docs()) tratados[x] = await this.#meu(x);
      await this.#o.armazem.anotarCiclo(doc, { tratados });
    }
    const d = this.#lidos.get(doc) ?? SEM_CICLO;
    const temEnvelope = (await this.#o.armazem.ultimo(doc, this.#eu)) !== null;
    if (!podeNoCiclo(this.#o.porteiro, this.#o.pessoa, { tipo: 'ciente', doc, temEnvelope })) return;
    const meu = doc === this.doc ? 0 : await this.#meu(doc);
    const ultimo = (await this.#o.armazem.ultimo(doc, this.#eu))?.seq ?? 0;
    const aberto = await this.#abrirDoc(doc);
    for (const f of finsValendo(d)) {
      // o fim viu mais desta cadeia do que há aqui (o documento já tinha saído deste aparelho): um ciente agora repetiria um
      // número já usado. Espera a cadeia voltar; se ela não volta mais, não há nada aqui para dizer.
      if ((f.vistos[this.#eu]?.seq ?? 0) > ultimo) continue;
      const disse = d.cientes.some((c) => c.fim === f.id && c.aparelho === this.#eu && c.resposta === resposta);
      // o que a pessoa escolheu é dito mesmo por cima de um ciente calado de antes
      if (!this.#tratou(d, f, meu) || (resposta !== 'escondeu' && !disse)) await aberto.fazerCiente(f.id, resposta);
    }
    await this.#reler([doc]);
  }

  /** O que este aparelho tem de um documento, num Y.Doc à parte. */
  async #conteudo(doc: string): Promise<Y.Doc> {
    const y = new Y.Doc();
    for (const p of await this.#o.armazem.pedacos(doc)) Y.applyUpdate(y, p.bytes);
    return y;
  }

  async #copiar(doc: string, porque: 'resgate' | 'manter'): Promise<Documento> {
    const origem = await this.#conteudo(doc);
    try {
      const copia = await this.#o.ganchos.novoDocumento(doc, porque);
      const raizes = this.#o.ganchos.raizes?.(doc);
      await copiarDocumento(origem, copia, raizes ? { raizes } : {});
      return copia;
    } finally {
      origem.destroy();
    }
  }

  async #copiarEspaco(): Promise<void> {
    const documentos: string[] = [];
    // o que já tinha sido apagado antes do espaço não volta numa cópia, a não ser que este aparelho ainda não o tratou
    const membro = this.#papelNoEspaco() !== null;
    for (const d of await this.#docs()) {
      // o que fechou para a pessoa enquanto ela era membro (um capítulo) não reaparece na cópia, a não ser com texto só dela
      const fechado = membro && this.#o.porteiro.papel(this.#o.pessoa, d) === null;
      if (fechado && (await this.#meu(d)) <= (await this.#vistoDeMim(d, finsValendo(this.#lidos.get(this.doc) ?? SEM_CICLO)))) continue;
      const x = this.#lidos.get(d);
      if (!x || this.#estadoLido(d).estado === 'vivo') documentos.push(d);
      else if (!x.ficha?.limpo && !(await this.#tratouTudo(d, x))) documentos.push(d);
    }
    await this.#o.ganchos.aoGuardarCopia({ espaco: this.espaco, documentos, abrir: async (doc) => (documentos.includes(doc) ? this.#conteudo(doc) : null) });
  }

  async #manterNovo(doc: string, semAssinatura: boolean): Promise<void> {
    if (doc === this.doc) await this.#copiarEspaco();
    else await this.#o.ganchos.aoManterNovo(await this.#copiar(doc, 'manter'), doc);
    if (semAssinatura) await this.#o.armazem.anotarCiclo(doc, { recusado: 'tratado' });
    else await this.#darCiente(doc, 'novo');
  }

  /** Uma pergunta só por documento, mesmo com dois fins (dois aparelhos apagaram). */
  #perguntar(doc: string, fim: string, nome: string, d: Decisao, porque: PorqueDoConflito): void {
    for (const p of this.perguntas()) if (p.doc === doc && p.fim !== fim) this.#o.indice.tirarPergunta(p);
    this.#o.indice.porPergunta({
      fim,
      aparelho: this.#eu,
      doc,
      espaco: this.espaco,
      app: this.#o.app,
      nome,
      tipo: d.resultado === 'perguntar-copia' ? 'perguntar-copia' : 'conflito',
      manter: d.resultado === 'perguntar-copia' ? null : (d.manter ?? 'novo'),
      porque: d.resultado === 'perguntar-copia' ? null : porque,
      quando: this.#agora(),
    });
  }

  async #conferir(): Promise<void> {
    await this.#reler(await this.#comCiclo());
    for (const doc of [this.doc, ...[...this.#lidos.keys()].filter((d) => d !== this.doc)]) {
      try {
        await this.#desfazerLimpeza(doc);
        // com o espaço apagado, a resposta é uma só, a dele
        if (doc === this.doc || this.estadoDoEspaco().estado === 'vivo') await this.#tratar(doc);
      } catch (e) {
        this.#o.ganchos.aoFalhar?.(doc, e);
      }
    }
    this.#arrumarIndice();
  }

  /** Um documento que acabou: decide, faz o que não depende da pessoa e, passado o prazo, tira o conteúdo. */
  async #tratar(doc: string): Promise<void> {
    const d = this.#lidos.get(doc);
    if (!d || !(await this.#soDaqui(doc))) return;
    if (d.ficha?.recusado === 'perguntar' && finsValendo(d).length === 0) {
      if (this.#o.ganchos.semPergunta?.(doc)) {
        await this.#o.armazem.anotarCiclo(doc, { recusado: 'tratado' });
        return this.#reler([doc]);
      }
      return this.#perguntar(doc, fimSemAssinatura(doc), '', { resultado: 'conflito', manter: 'novo' }, 'editou');
    }
    if (d.ficha?.limpo || this.#estadoLido(doc).estado === 'vivo') return;
    if (!(await (doc === this.doc ? this.#decidirEspaco(d) : this.#decidirDocumento(doc, d)))) return;
    // a pergunta que já não precisa de resposta (a pessoa respondeu noutro aparelho)
    for (const p of this.perguntas()) if (p.doc === doc) this.#o.indice.tirarPergunta(p);
    if (this.#estadoLido(doc).estado !== 'definitivo') return;
    if (doc === this.doc) for (const x of await this.#docs()) await this.#limpar(x);
    await this.#limpar(doc);
    await this.#reler([doc]);
  }

  /** `true` = o fim está tratado aqui; `false` = falta a pessoa responder. */
  async #decidirDocumento(doc: string, d: DadosDoCiclo): Promise<boolean> {
    const fins = finsValendo(d);
    const meu = await this.#meu(doc);
    if (fins.every((f) => this.#tratou(d, f, meu) && !this.#desfeito(d, f))) return true;
    const e = this.#estadoLido(doc);
    // a volta deste aparelho chegou tarde à nuvem: a pessoa já disse que quer o documento
    if (e.estado === 'definitivo' && fins.some((f) => d.voltas.some((v) => v.fim === f.id && v.aparelho === this.#eu))) {
      await this.#manterNovo(doc, false);
      return true;
    }
    const duvida = this.#duvida(doc, d, fins);
    const decisao = decidirFim({
      eu: this.#eu,
      meu,
      retrato: { ...e.retrato, [this.#eu]: await this.#vistoDeMim(doc, fins) },
      motivo: e.motivo ?? 'apagado',
      espaco: false,
      souDona: this.#o.pessoa === this.#o.dona,
      escreviNoEspaco: false,
      papel: this.#o.porteiro.papel(this.#o.pessoa, doc),
      jaEscreveu: this.#jaEscreveu(this.#o.pessoa),
      resposta: this.#o.indice.respostaPara(fins.map((f) => f.id)),
      estado: e.estado === 'definitivo' ? 'definitivo' : 'lixeira',
      duvida: duvida !== null,
    });
    const calado = decisao.resultado === 'conflito' && this.#o.ganchos.semPergunta?.(doc);
    return this.#aplicar(doc, d, calado ? { resultado: 'esconder' } : decisao, e.sucessor ?? null, duvida);
  }

  async #decidirEspaco(d: DadosDoCiclo): Promise<boolean> {
    const fins = finsValendo(d);
    const e = this.#estadoLido(this.doc);
    const souDona = this.#o.pessoa === this.#o.dona;
    const papel = this.#papelNoEspaco();
    const docs = await this.#docs();
    const jaEscreveu = this.#jaEscreveu(this.#o.pessoa);
    const escreviNoEspaco = !souDona && jaEscreveu && (await this.#escrevi(docs));
    const duvida = this.#duvida(this.doc, d, fins);
    const comum = {
      eu: this.#eu,
      motivo: 'apagado',
      espaco: true,
      souDona,
      escreviNoEspaco,
      papel,
      jaEscreveu,
      resposta: this.#o.indice.respostaPara(fins.map((f) => f.id)),
      estado: e.estado === 'definitivo' ? 'definitivo' : 'lixeira',
      duvida: duvida !== null,
    } as const;
    const decisoes: Decisao[] = [];
    let tratado = fins.every((f) => this.#tratou(d, f, 0) && !(souDona && this.#desfeito(d, f)));
    for (const doc of docs) {
      const meu = await this.#meu(doc);
      const visto = await this.#vistoDeMim(doc, fins);
      const jaTratado = d.ficha?.tratados?.[doc] ?? 0;
      if (meu > Math.max(visto, jaTratado)) tratado = false;
      // quem hoje só lê não manda ciente no reservado: o que diz que ele já respondeu é a anotação deste aparelho
      decisoes.push(decidirFim({ ...comum, meu, retrato: { [this.#eu]: souDona ? visto : Math.max(visto, jaTratado) } }));
    }
    if (tratado) return true;
    if (docs.length === 0) decisoes.push(decidirFim({ ...comum, meu: 0, retrato: {} }));
    if (e.estado === 'definitivo' && fins.some((f) => d.voltas.some((v) => v.fim === f.id && v.aparelho === this.#eu))) {
      await this.#manterNovo(this.doc, false);
      return true;
    }
    return this.#aplicar(this.doc, d, piorDecisao(decisoes), null, duvida);
  }

  async #aplicar(doc: string, d: DadosDoCiclo, decisao: Decisao, sucessor: string | null, duvida: 'restaurado' | 'saiu' | null): Promise<boolean> {
    const fins = finsValendo(d);
    // a pergunta que já está na tela continua a mesma quando chega outro fim
    const fim = fins.find((f) => this.perguntas().some((p) => p.doc === doc && p.fim === f.id)) ?? (fins.at(-1) as FimGuardado);
    if (decisao.resultado === 'conflito' || decisao.resultado === 'perguntar-copia') {
      this.#perguntar(doc, fim.id, fim.nome, decisao.resultado === 'conflito' ? { ...decisao, manter: this.#comoManter(doc) } : decisao, duvida ?? 'editou');
      return false;
    }
    if (decisao.resultado === 'resgatar') {
      await this.#o.ganchos.aoResgatar(await this.#copiar(doc, 'resgate'), doc, sucessor ?? '');
      await this.#darCiente(doc, 'resgatou');
      return true;
    }
    await this.#darCiente(doc, 'escondeu');
    return true;
  }

  #papelNoEspaco(pessoa: string = this.#o.pessoa): Papel | null {
    return this.#o.porteiro.papelNoEspaco?.(pessoa) ?? this.#o.porteiro.papel(pessoa, this.doc);
  }

  #jaEscreveu(pessoa: string): boolean {
    const papel = this.#papelNoEspaco(pessoa);
    return (papel !== null && PAPEIS_QUE_ESCREVEM.has(papel)) || (this.#o.porteiro.jaEscreveu?.(pessoa) ?? false);
  }

  /** De quem é, ou era, um aparelho (também o que já saiu da conta da pessoa). */
  #pessoaDe(aparelho: string): string | null {
    const a = this.#o.porteiro.aparelho(aparelho);
    return a.ok ? a.pessoa : (this.#o.porteiro.pessoaDoAparelho?.(aparelho) ?? null);
  }

  /**
   * Os aparelhos com alguma mudança num documento. O aparelho que entrou depois só recebe a base, sem os envelopes que ela
   * cobre: aí quem diz é o estado, pelos clientes do Yjs que estão nele.
   */
  async #autores(doc: string): Promise<Set<string>> {
    const registros = await this.#o.armazem.registros(doc);
    const saida = new Set(registros.filter((r) => r.tipo === 'atualizacao').map((r) => r.aparelho));
    if (registros.some((r) => r.tipo === 'base')) {
      const y = await this.#conteudo(doc);
      const noEstado = Y.decodeStateVector(Y.encodeStateVector(y));
      y.destroy();
      for (const v of await this.#o.armazem.clientes(doc)) if (noEstado.has(v.cliente)) saida.add(v.aparelho);
    }
    return saida;
  }

  /** Há alguma mudança da pessoa, feita em qualquer aparelho dela, num documento do espaço? */
  async #escrevi(docs: readonly string[]): Promise<boolean> {
    for (const doc of docs) {
      for (const a of await this.#autores(doc)) if (a === this.#eu || this.#pessoaDe(a) === this.#o.pessoa) return true;
    }
    return false;
  }

  /** Fecha as perguntas que perderam o sentido e acerta a lixeira da pessoa com o que os envelopes dizem. */
  #arrumarIndice(): void {
    const { indice } = this.#o;
    const valem = new Set([...this.#lidos.values()].flatMap((d) => finsValendo(d).map((f) => f.id)));
    const espacoVivo = this.estadoDoEspaco().estado === 'vivo';
    for (const p of this.perguntas()) {
      const semAssinatura = p.fim === fimSemAssinatura(p.doc);
      const vale = semAssinatura ? this.#lidos.get(p.doc)?.ficha?.recusado === 'perguntar' : valem.has(p.fim);
      if (!vale || (p.doc !== this.doc && !espacoVivo)) indice.tirarPergunta(p);
    }
    const naLixeira = new Map(indice.lixeira().filter((x) => x.espaco === this.espaco).map((x) => [x.doc, x] as const));
    for (const [doc, x] of naLixeira) {
      // o índice pode chegar antes do fim: só se tira o que este aparelho já viu acabar
      const fim = this.#lidos.get(doc)?.fins.find((f) => f.id === x.fim);
      if (!fim) continue;
      const { estado } = this.#estadoLido(doc);
      // sem nuvem, cada aparelho conta as 48 h dele: só o que apagou diz que passaram (senão um tira e o outro põe de volta)
      if (estado === 'vivo' || (estado === 'definitivo' && (this.#relogio().temNuvem || fim.aparelho === this.#eu))) indice.tirarDaLixeira(doc);
    }
    // a queda entre o fim e o índice: o que este aparelho apagou volta a aparecer na lixeira
    for (const [doc, d] of this.#lidos) {
      const e = this.#estadoLido(doc);
      const meu = finsValendo(d).find((f) => f.aparelho === this.#eu && f.motivo === 'apagado');
      // o que a pessoa apagou de vez não volta à lixeira
      if (meu && e.estado === 'lixeira' && !naLixeira.has(doc) && !indice.apagouDeVez(meu.id)) this.#porNaLixeira(doc, meu.nome, meu.id, meu.id);
    }
  }
}

/** O que, mudando, interessa às telas (os retratos não mudam depois de gravados). */
const resumoDe = (d: DadosDoCiclo): unknown => [finsValendo(d).map((f) => f.id), d.ficha?.definitivos ?? [], d.ficha?.recusado ?? '', d.ficha?.limpo ?? false];

