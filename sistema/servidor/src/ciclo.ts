// SPDX-License-Identifier: AGPL-3.0-or-later

/**
 * O ciclo de vida dos documentos (`docs/protocolo/ciclo/` §8; o mesmo do `ponte/src/Ciclo.php`): o que o servidor faz com o fim,
 * a volta e o ciente que os aparelhos assinam. Ele não abre nada: lê o cabeçalho, a parte em claro e a assinatura.
 *
 * - Guarda os fins e as voltas em qualquer ordem e calcula o que vale (`doc_fins.estado`).
 * - Com um fim valendo, só entra o que o retrato dele já conhecia. O resto é recusado com `fim` e o id dele.
 * - 48 h depois de recebido, o fim fica definitivo e o conteúdo sai, menos os órfãos: o que alguém escreveu sem que quem
 *   apagou visse espera o ciente do aparelho que o escreveu.
 * - A lápide (o fim e os cientes) sai quando todo aparelho ativo de quem pode escrever respondeu.
 */
import { docDoEspaco, ehDoCiclo, lerEnvelope, provaDe, type ClaroDoCiclo, type Envelope, type Limite, type RetratoComProva, type TipoDoCiclo, type Visto } from '@ekfrase/sincronia';
import { acessoDe, escreveNoEspaco, podeEscrever, type Acesso } from './acesso.ts';
import type { Banco, Linha } from './banco.ts';
import type { Corpo } from './http.ts';

const HORAS_NA_LIXEIRA = 48;
/** De quanto em quanto tempo a faxina olha de novo a lápide que ainda espera alguém. */
const REVER_HORAS = 6;
/** Quantos fins, voltas e cientes um espaço guarda (as linhas ficam depois que o envelope sai). */
const POR_ESPACO = 100_000;
/** Com a cota cheia ainda dá para apagar: o pedido que só leva envelopes do ciclo passa dela até isto. */
export const FOLGA_DO_CICLO = 2 * 1024 * 1024;
/** O fim de um espaço inteiro limpa tantos documentos por vez. */
const DOCS_POR_VEZ = 100;
/** Quantos passos da faxina cabem num pedido, e em quantos outros espaços. */
const PASSOS = 20;
const OUTROS_ESPACOS = 3;

/** O `doc_fins.estado`. */
const NA_LIXEIRA = 0;
const DESFEITO = 1;
const DEFINITIVO = 2;
const LIMPO = 3;
const SAIU = 4;

/** O `tipo` em `doc_envelopes`; a volta e o ciente também estão em `doc_respostas`. */
const FIM = 5;
const VOLTA = 6;
const CIENTE = 7;

const AGORA = `datetime('now')`;
const daqui = (horas: number): string => `datetime('now', '+${horas} hours')`;

export type EnvelopeDoCiclo = Envelope & { readonly tipo: TipoDoCiclo; readonly claro: ClaroDoCiclo };
export const doCiclo = (e: Envelope): e is EnvelopeDoCiclo => ehDoCiclo(e.tipo) && e.claro !== null;

/** O fim que a volta e o ciente citam. */
const citado = (e: EnvelopeDoCiclo): string => (e.claro.tipo === 'fim' ? '' : e.claro.fim);

type Fim = Extract<ClaroDoCiclo, { tipo: 'fim' }>;
export interface Recusado {
  readonly motivo: string;
  readonly fim?: string;
}

/** O ciclo de um espaço, durante um pedido. O que grava roda dentro da transação de quem chama. */
export class Ciclo {
  /** O documento reservado (`_espaco.<nome>`), cujo fim vale para todos os documentos do espaço. */
  readonly reservado: string;
  private readonly b: Banco;
  private readonly e: number;
  private readonly registrar: (erro: unknown) => void;
  /** Um fim nunca muda: lido uma vez por pedido. */
  private readonly fins = new Map<string, Fim>();

  constructor(b: Banco, espaco: { readonly id: number; readonly nome: string }, registrar: (erro: unknown) => void) {
    this.b = b;
    this.e = espaco.id;
    this.reservado = docDoEspaco(espaco.nome);
    this.registrar = registrar;
  }

  /** Os documentos que a dona apagou pelo `docs/apagar`: ainda guardados (48 h), mas para os aparelhos já não existem. */
  escondidos(): ReadonlySet<string> {
    return new Set(this.b.linhas(`SELECT doc FROM doc_fins WHERE espaco_id = ? AND aparelho = '' AND estado IN (0, 2)`, this.e).map((l) => String(l['doc'])));
  }

  // ---------- o que entra ----------

  /** O documento (ou o espaço inteiro) tem a marca de apagado? */
  private marcado(doc: string): boolean {
    return this.b.linha('SELECT 1 FROM doc_apagados WHERE espaco_id = ? AND doc IN (?, ?) LIMIT 1', this.e, doc, this.reservado) !== null;
  }

  /**
   * A atualização, a base ou a presença de um documento que acabou: `null` = entra. Senão, a recusa: `fim` com o id, ou
   * `apagado` quando não há um fim assinado para mostrar.
   */
  acabou(env: Envelope): Recusado | null {
    const fins = this.b
      .linhas(`SELECT id FROM doc_fins WHERE espaco_id = ? AND doc IN (?, ?) AND aparelho <> '' AND estado IN (0, 2, 3) ORDER BY recebido_em, id`, this.e, env.doc, this.reservado)
      .map((l) => String(l['id']));
    const marcado = this.marcado(env.doc);
    const ultimo = fins.at(-1);
    if (ultimo === undefined) return marcado ? { motivo: 'apagado' } : null;
    if (env.tipo !== 'presenca' && !marcado) {
      // o que é de antes do fim e só chegou depois dele: sem isso, restaurar traria um documento com buracos
      for (const f of fins) {
        const v = this.vistos(f, env.doc)[env.aparelho];
        if (v && (env.seq < v.seq || (env.seq === v.seq && provaDe(env.id) === v.prova))) return null;
      }
    }
    return { motivo: 'fim', fim: ultimo };
  }

  /** O envelope do ciclo já passou por aqui (mesmo que tenha saído com a lápide)? A resposta `repetido`, ou `null`. */
  conhecido(env: EnvelopeDoCiclo): Corpo | null {
    const estado = this.b.valor('SELECT estado FROM doc_fins WHERE espaco_id = ? AND id = ?', this.e, env.id);
    // o ciente que chega depois de a lápide sair: ninguém mais o espera, e guardá-lo deixaria um resto para sempre
    const semLapide = env.tipo === 'ciente' && this.lapideSaiu(env);
    if (estado === null && !semLapide && this.b.linha('SELECT 1 FROM doc_respostas WHERE espaco_id = ? AND id = ?', this.e, env.id) === null) return null;
    const seq = Number(this.b.valor('SELECT seq FROM doc_envelopes WHERE espaco_id = ? AND id = ?', this.e, env.id) ?? 0);
    return { r: 'repetido', id: env.id, seq, ...(estado !== null && Number(estado) >= DEFINITIVO ? { definitivo: true } : {}) };
  }

  /** A lápide do fim que este ciente ou esta volta cita já saiu? */
  private lapideSaiu(env: EnvelopeDoCiclo): boolean {
    return this.b.linha(`SELECT 1 FROM doc_fins WHERE espaco_id = ? AND id = ? AND doc = ? AND estado = ${SAIU}`, this.e, citado(env), env.doc) !== null;
  }

  /** O motivo para um envelope novo do ciclo não entrar; `null` = cabe. */
  naoCabe(env: EnvelopeDoCiclo): string | null {
    if (env.tipo === 'volta') {
      const estado = this.b.valor('SELECT estado FROM doc_fins WHERE espaco_id = ? AND id = ? AND doc = ?', this.e, citado(env), env.doc);
      if ((estado !== null && Number(estado) >= DEFINITIVO) || this.marcado(env.doc)) return 'definitivo';
    }
    const linhas = this.b.valor('SELECT (SELECT COUNT(*) FROM doc_fins WHERE espaco_id = ?) + (SELECT COUNT(*) FROM doc_respostas WHERE espaco_id = ?)', this.e, this.e);
    return Number(linhas) >= POR_ESPACO ? 'cota' : null;
  }

  /** O envelope do ciclo acabou de entrar em `doc_envelopes` com o `seq` do servidor: acerta o que vale. */
  entrou(env: EnvelopeDoCiclo, seq: number): void {
    const { b, e } = this;
    if (env.tipo === 'fim') {
      const desfeito = b.linha(`SELECT 1 FROM doc_respostas WHERE espaco_id = ? AND fim = ? AND doc = ? AND tipo = ${VOLTA} LIMIT 1`, e, env.id, env.doc) !== null;
      // o documento que já não está mais aqui (as 48 h de outro fim, ou do docs/apagar, passaram) não volta à lixeira
      const tarde =
        !desfeito && this.marcado(env.doc) && b.linha(`SELECT 1 FROM doc_fins WHERE espaco_id = ? AND doc = ? AND aparelho = '' AND estado = ${NA_LIXEIRA} LIMIT 1`, e, env.doc) === null;
      const vez = desfeito ? 'NULL' : tarde ? AGORA : daqui(HORAS_NA_LIXEIRA);
      b.executar(
        `INSERT INTO doc_fins (espaco_id, id, doc, aparelho, estado, vez_em, dito_seq) VALUES (?, ?, ?, ?, ?, ${vez}, ?)`,
        e,
        env.id,
        env.doc,
        env.aparelho,
        desfeito ? DESFEITO : tarde ? DEFINITIVO : NA_LIXEIRA,
        tarde ? seq : null,
      );
      if (!desfeito) this.tirarPresenca(env.doc);
      return;
    }
    const fim = citado(env);
    const volta = env.tipo === 'volta';
    b.executar('INSERT INTO doc_respostas (espaco_id, id, doc, tipo, fim, aparelho) VALUES (?, ?, ?, ?, ?, ?)', e, env.id, env.doc, volta ? VOLTA : CIENTE, fim, env.aparelho);
    if (volta) b.executar(`UPDATE doc_fins SET estado = ${DESFEITO}, vez_em = NULL WHERE espaco_id = ? AND id = ? AND doc = ? AND estado = ${NA_LIXEIRA}`, e, fim, env.doc);
    // o ciente pode ser o último que faltava: o órfão e a lápide saem já
    else b.executar(`UPDATE doc_fins SET vez_em = ${AGORA} WHERE espaco_id = ? AND id = ? AND doc = ? AND estado = ${LIMPO}`, e, fim, env.doc);
  }

  /**
   * O fim feito pelo servidor (o `docs/apagar`, sem assinatura). O retrato dele é tudo o que há do documento nesta hora. Nada mais
   * entra nele depois (`apagado`), então não é preciso guardá-lo.
   */
  fimDoServidor(doc: string, id: string): void {
    if (this.b.linha(`SELECT 1 FROM doc_fins WHERE espaco_id = ? AND doc = ? AND aparelho = '' AND estado IN (0, 2) LIMIT 1`, this.e, doc) !== null) return;
    this.b.executar(`INSERT INTO doc_fins (espaco_id, id, doc, aparelho, estado, vez_em) VALUES (?, ?, ?, '', ${NA_LIXEIRA}, ${daqui(HORAS_NA_LIXEIRA)})`, this.e, id, doc);
  }

  /** O aparelho, com o acesso de AGORA, pode mandar este envelope do ciclo (§3)? */
  pode(env: EnvelopeDoCiclo, a: Acesso): boolean {
    const doEspaco = env.doc === this.reservado;
    const escreve = doEspaco ? escreveNoEspaco(a) : podeEscrever(a, env.doc);
    if (env.tipo !== 'ciente') {
      if (env.claro.tipo === 'fim' && env.claro.documentos && this.citaDeFora([...env.claro.documentos.keys()])) return false;
      // na lista v: 1 (o Maker) o documento é o espaço todo: um editor não o encerra. O comentador não apaga nem os comentários
      return doEspaco || a.listaV === 1 ? a.papel === 'dono' : escreve && a.papel !== 'comentador';
    }
    if (escreve || this.lapideSaiu(env)) return true;
    // quem já não escreve ainda diz que tratou o que era dele (quem foi coautor e hoje só lê)
    const seu = doEspaco
      ? this.b.linha('SELECT 1 FROM doc_envelopes WHERE espaco_id = ?1 AND aparelho = ?2 UNION SELECT 1 FROM doc_bases WHERE espaco_id = ?1 AND aparelho = ?2 LIMIT 1', this.e, env.aparelho)
      : this.b.linha(
          'SELECT 1 FROM doc_envelopes WHERE espaco_id = ?1 AND doc = ?2 AND aparelho = ?3 UNION SELECT 1 FROM doc_bases WHERE espaco_id = ?1 AND doc = ?2 AND aparelho = ?3 LIMIT 1',
          this.e,
          env.doc,
          env.aparelho,
        );
    if (seu !== null) return true;
    // o conteúdo já pode ter saído: o retrato do fim diz de quem ele era
    const f = this.fimGuardado(citado(env));
    return f !== null && (f.documentos ? [...f.documentos.values()] : [f.retrato]).some((r) => Object.hasOwn(r, env.aparelho));
  }

  /**
   * Os documentos que o fim de um espaço cita têm de ser dele, ou ainda não existir aqui. Os que não estão neste espaço são
   * procurados só nos outros espaços de quem é membro daqui: a resposta não diz nada sobre os de estranhos.
   */
  private citaDeFora(docs: readonly string[]): boolean {
    const faltam = this.b.linhas(
      `SELECT value AS doc FROM json_each(?2) WHERE value NOT IN (SELECT doc FROM doc_apagados WHERE espaco_id = ?1)
         AND NOT EXISTS (SELECT 1 FROM doc_envelopes v WHERE v.espaco_id = ?1 AND v.doc = value) AND NOT EXISTS (SELECT 1 FROM doc_bases b WHERE b.espaco_id = ?1 AND b.doc = value)`,
      this.e,
      JSON.stringify(docs),
    );
    if (faltam.length === 0) return false;
    const achou = this.b.linha(
      `SELECT 1 FROM (SELECT DISTINCT o.espaco_id FROM doc_membros m JOIN doc_membros o ON o.conta_id = m.conta_id AND o.espaco_id <> m.espaco_id WHERE m.espaco_id = ?1) t
        CROSS JOIN json_each(?2) d WHERE EXISTS (SELECT 1 FROM doc_envelopes v WHERE v.espaco_id = t.espaco_id AND v.doc = d.value) LIMIT 1`,
      this.e,
      JSON.stringify(faltam.map((l) => l['doc'])),
    );
    return achou !== null;
  }

  // ---------- o retrato ----------

  /** A parte em claro de um fim guardado; `null` se ele não está (mais) aqui. */
  private fimGuardado(id: string): Fim | null {
    const lido = this.fins.get(id);
    if (lido) return lido;
    const l = this.b.linha('SELECT bytes, partes FROM doc_envelopes WHERE espaco_id = ? AND id = ? AND tipo = 5', this.e, id);
    if (!l) return null;
    const bytes = Number(l['partes']) > 0 ? juntarPedacos(this.b, this.e, id) : (l['bytes'] as Uint8Array);
    const claro = lerEnvelope(new Uint8Array(bytes))?.claro;
    if (claro?.tipo !== 'fim') return null;
    this.fins.set(id, claro);
    return claro;
  }

  /** O que o fim diz ter visto do documento. O do espaço que não cita o documento não viu nada dele. */
  private vistos(id: string, doc: string): RetratoComProva {
    const f = this.fimGuardado(id);
    return (f?.documentos ? f.documentos.get(doc) : f?.retrato) ?? {};
  }

  // ---------- a faxina ----------

  /**
   * O que já venceu no espaço: a lixeira de 48 h vira definitiva, o conteúdo sai (aos poucos, no fim de um espaço inteiro) e a
   * lápide que não espera mais ninguém também. Uma falha aqui não derruba o pedido de ninguém.
   */
  vencer(): void {
    const { b, e } = this;
    if (b.linha(`SELECT 1 FROM doc_fins WHERE espaco_id = ? AND vez_em <= ${AGORA} LIMIT 1`, e) === null) return;
    const dentro = b.emTransacao;
    try {
      b.transacao(() => {
        for (let i = 0; i < PASSOS; i++) {
          const f = b.linha(`SELECT id, doc, aparelho, estado, limpo_ate FROM doc_fins WHERE espaco_id = ? AND vez_em <= ${AGORA} ORDER BY vez_em, id LIMIT 1`, e);
          if (!f) break;
          if (f['estado'] === NA_LIXEIRA) this.tornarDefinitivo(String(f['doc']));
          else if (f['estado'] === DEFINITIVO) this.limpar(f);
          else this.olharLapide(f);
        }
      });
    } catch (erro) {
      // a transação de fora caiu junto: seguir gravaria o resto do pedido pela metade
      if (dentro && !b.emTransacao) throw erro;
      this.registrar(erro);
    }
  }

  /** As 48 h passaram: nenhuma volta desfaz mais. O contador do espaço anda a cada fim avisado. */
  private tornarDefinitivo(doc: string): void {
    const { b, e } = this;
    // o documento é um só: com um fim vencido, os outros que valem para ele vencem junto
    for (const f of b.linhas(`SELECT id, aparelho FROM doc_fins WHERE espaco_id = ? AND doc = ? AND estado = ${NA_LIXEIRA} ORDER BY recebido_em, id`, e, doc)) {
      const dito = f['aparelho'] === '' ? null : b.valor('UPDATE doc_espacos SET seq = seq + 1 WHERE id = ? RETURNING seq', e);
      b.executar(`UPDATE doc_fins SET estado = ${DEFINITIVO}, vez_em = ${AGORA}, dito_seq = ? WHERE espaco_id = ? AND id = ?`, dito, e, f['id']!);
    }
    b.executar('INSERT OR IGNORE INTO doc_apagados (espaco_id, doc) VALUES (?, ?)', e, doc);
    this.tirarPresenca(doc);
  }

  private tirarPresenca(doc: string): void {
    if (doc === this.reservado) this.b.executar('DELETE FROM doc_presenca WHERE espaco_id = ?', this.e);
    else this.b.executar('DELETE FROM doc_presenca WHERE espaco_id = ? AND doc = ?', this.e, doc);
  }

  /** Há um fim que vale para o documento, na lixeira ou já definitivo? */
  temFimQueVale(doc: string): boolean {
    return this.marcado(doc) || this.b.linha('SELECT 1 FROM doc_fins WHERE espaco_id = ? AND doc IN (?, ?) AND estado IN (0, 2, 3) LIMIT 1', this.e, doc, this.reservado) !== null;
  }

  devolver(bytes: number): void {
    if (bytes > 0) this.b.executar('UPDATE doc_espacos SET bytes = MAX(0, bytes - ?) WHERE id = ?', bytes, this.e);
  }

  /** Tira o conteúdo do que ficou definitivo. */
  private limpar(f: Linha): void {
    const doEspaco = f['doc'] === this.reservado;
    const docs = doEspaco ? this.docsComConteudo(String(f['limpo_ate'])) : [String(f['doc'])];
    for (const d of docs) this.tirarConteudo(d);
    if (doEspaco && docs.length === DOCS_POR_VEZ) this.b.executar('UPDATE doc_fins SET limpo_ate = ? WHERE espaco_id = ? AND id = ?', docs.at(-1)!, this.e, f['id']!);
    else this.b.executar(`UPDATE doc_fins SET estado = ${LIMPO}, vez_em = ${AGORA} WHERE espaco_id = ? AND id = ?`, this.e, f['id']!);
  }

  /** Os documentos do espaço que ainda têm conteúdo aqui, depois de `depois`. */
  private docsComConteudo(depois: string): string[] {
    return this.b
      .linhas(
        `SELECT doc FROM doc_envelopes WHERE espaco_id = ?1 AND doc > ?2 AND tipo < 5 UNION SELECT doc FROM doc_bases WHERE espaco_id = ?1 AND doc > ?2 ORDER BY doc LIMIT ${DOCS_POR_VEZ}`,
        this.e,
        depois,
      )
      .map((l) => String(l['doc']));
  }

  /**
   * Tira os envelopes e as bases de um documento com um fim definitivo, menos os órfãos: o que passa do que os fins provam ter
   * visto, de um aparelho ainda ativo que não mandou o ciente.
   */
  private tirarConteudo(doc: string): void {
    const { b, e } = this;
    const aparelhos = b
      .linhas('SELECT aparelho FROM doc_envelopes WHERE espaco_id = ?1 AND doc = ?2 AND tipo < 5 UNION SELECT aparelho FROM doc_bases WHERE espaco_id = ?1 AND doc = ?2', e, doc)
      .map((l) => String(l['aparelho']));
    if (aparelhos.length === 0) return;
    const fins = b.linhas('SELECT id, aparelho FROM doc_fins WHERE espaco_id = ? AND doc IN (?, ?) AND estado IN (2, 3)', e, doc, this.reservado);
    const doServidor = fins.some((f) => f['aparelho'] === '');
    const ativos = this.ativos();
    const cientes = this.responderam(doc);
    let sai = 0;
    for (const a of aparelhos) {
      let ate = 0xffffffff; // o maior `seq` que existe: sai tudo
      if (!doServidor && ativos.has(a) && !cientes.has(a)) {
        const provados = fins.map((f) => this.vistos(String(f['id']), doc)[a]).filter((v) => v !== undefined && this.provou(doc, a, v));
        ate = Math.max(0, ...provados.map((v) => v!.seq));
        if (ate === 0) continue;
      }
      const deste = 'espaco_id = ?1 AND doc = ?2 AND aparelho = ?3 AND aseq <= ?4';
      const p = [e, doc, a, ate] as const;
      sai += Number(
        b.valor(
          `SELECT (SELECT COALESCE(SUM(tamanho), 0) FROM doc_envelopes WHERE ${deste} AND tipo < 5) + (SELECT COALESCE(SUM(tamanho), 0) FROM doc_bases WHERE ${deste} AND atual = 1)`,
          ...p,
        ),
      );
      b.executar(
        `DELETE FROM doc_base_pedacos WHERE espaco_id = ?1 AND id IN (SELECT id FROM doc_envelopes WHERE ${deste} AND partes > 0 AND tipo < 5 UNION SELECT id FROM doc_bases WHERE ${deste})`,
        ...p,
      );
      b.executar(`DELETE FROM doc_envelopes WHERE ${deste} AND tipo < 5`, ...p);
      b.executar(`DELETE FROM doc_bases WHERE ${deste}`, ...p);
    }
    this.devolver(sai);
  }

  // ---------- o marco da saída (docs/protocolo/membros/ §8) ----------

  /**
   * Tira da cadeia de um aparelho o que passa do limite dele: os números maiores e, no próprio limite, o envelope que não é o que o
   * marco prova. Com o que sai vai o efeito dele: o fim deixa de valer, e o que a volta tinha desfeito volta à lixeira.
   */
  tirarAlem(doc: string, aparelho: string, l: Limite): boolean {
    const { b, e } = this;
    const deste = 'espaco_id = ?1 AND doc = ?2 AND aparelho = ?3 AND aseq >= ?4';
    const linhas = b
      .linhas(
        `SELECT id, aseq, tipo, tamanho, partes FROM doc_envelopes WHERE ${deste}
         UNION ALL SELECT id, aseq, 0, CASE WHEN atual = 1 THEN tamanho ELSE 0 END, partes FROM doc_bases WHERE ${deste}`,
        e,
        doc,
        aparelho,
        l.seq,
      )
      .filter((x) => Number(x['aseq']) > l.seq || provaDe(String(x['id'])) !== l.prova);
    if (linhas.length === 0) return false;
    for (const x of linhas) {
      const id = String(x['id']);
      if (Number(x['partes']) > 0) b.executar('DELETE FROM doc_base_pedacos WHERE espaco_id = ? AND id = ?', e, id);
      b.executar(`DELETE FROM ${Number(x['tipo']) === 0 ? 'doc_bases' : 'doc_envelopes'} WHERE espaco_id = ? AND doc = ? AND aparelho = ? AND aseq = ?`, e, doc, aparelho, x['aseq']!);
      if (Number(x['tipo']) >= FIM) this.desfazer(doc, id, Number(x['tipo']));
    }
    this.devolver(linhas.reduce((s, x) => s + Number(x['tamanho']), 0));
    return true;
  }

  /** O envelope do ciclo saiu daqui: o que ele valia também sai. O conteúdo que as 48 h já levaram não volta. */
  private desfazer(doc: string, id: string, tipo: number): void {
    const { b, e } = this;
    if (tipo === FIM) {
      const estado = b.valor('DELETE FROM doc_fins WHERE espaco_id = ? AND id = ? RETURNING estado', e, id);
      if (Number(estado) >= DEFINITIVO && b.linha(`SELECT 1 FROM doc_fins WHERE espaco_id = ? AND doc = ? AND estado >= ${DEFINITIVO} LIMIT 1`, e, doc) === null) {
        b.executar('DELETE FROM doc_apagados WHERE espaco_id = ? AND doc = ?', e, doc);
      }
      return;
    }
    const fim = b.valor('SELECT fim FROM doc_respostas WHERE espaco_id = ? AND id = ?', e, id);
    b.executar('DELETE FROM doc_respostas WHERE espaco_id = ? AND id = ?', e, id);
    if (tipo !== VOLTA || fim === null) return;
    b.executar(
      `UPDATE doc_fins SET estado = ${NA_LIXEIRA}, vez_em = ${daqui(HORAS_NA_LIXEIRA)} WHERE espaco_id = ?1 AND id = ?2 AND doc = ?3 AND estado = ${DESFEITO}
         AND NOT EXISTS (SELECT 1 FROM doc_respostas r WHERE r.espaco_id = ?1 AND r.fim = ?2 AND r.doc = ?3 AND r.tipo = ${VOLTA})`,
      e,
      fim,
      doc,
    );
  }

  /** O envelope guardado naquele `seq` é o que o retrato prova ter visto? Sem ele aqui, não dá para dizer, e não conta. */
  private provou(doc: string, aparelho: string, v: Visto): boolean {
    const id = this.b.valor(
      `SELECT id FROM doc_envelopes WHERE espaco_id = ?1 AND doc = ?2 AND aparelho = ?3 AND aseq = ?4
       UNION SELECT id FROM doc_bases WHERE espaco_id = ?1 AND doc = ?2 AND aparelho = ?3 AND aseq = ?4 LIMIT 1`,
      this.e,
      doc,
      aparelho,
      v.seq,
    );
    return id !== null && provaDe(String(id)) === v.prova;
  }

  /** Os aparelhos ativos dos membros de agora. */
  private ativos(): ReadonlyMap<string, Acesso> {
    const linhas = this.b.linhas(
      `SELECT a.endereco, m.papel, m.escopos, s.lista_v, s.escopos_fechados
         FROM doc_membros m JOIN doc_espacos s ON s.id = m.espaco_id
         JOIN id_aparelhos a ON a.conta_id = m.conta_id JOIN id_pessoas p ON p.conta_id = a.conta_id AND p.endereco = a.pessoa
        WHERE m.espaco_id = ? AND a.revogado_em IS NULL AND a.tirado_em IS NULL`,
      this.e,
    );
    return new Map(linhas.map((l) => [String(l['endereco']), acessoDe(l)]));
  }

  /**
   * Quem já tratou o fim do documento, ou o do espaço: mandou um ciente, ou é quem o fez. Vale o ciente de qualquer um dos fins
   * que não foram desfeitos (o aparelho que já limpou o documento não responde a um segundo). O do espaço só conta depois de
   * definitivo: antes, uma volta ainda o desfaz.
   */
  private responderam(doc: string): ReadonlySet<string> {
    const valem = '((f.doc = ?2 AND f.estado <> 1) OR (f.doc = ?3 AND f.estado IN (2, 3, 4)))';
    const linhas = this.b.linhas(
      `SELECT x.aparelho FROM doc_fins f JOIN doc_respostas x ON x.espaco_id = f.espaco_id AND x.fim = f.id AND x.doc = f.doc AND x.tipo = ${CIENTE} WHERE f.espaco_id = ?1 AND ${valem}
       UNION SELECT f.aparelho FROM doc_fins f WHERE f.espaco_id = ?1 AND f.aparelho <> '' AND ${valem}`,
      this.e,
      doc,
      this.reservado,
    );
    return new Set(linhas.map((l) => String(l['aparelho'])));
  }

  /** A lápide sai quando não resta órfão e todo aparelho ativo de quem pode escrever respondeu (§7). */
  private olharLapide(f: Linha): void {
    const { b, e } = this;
    const doc = String(f['doc']);
    if (f['aparelho'] === '') {
      // o fim do servidor não tem envelope: ninguém o espera
      b.executar(`UPDATE doc_fins SET estado = ${SAIU}, vez_em = NULL WHERE espaco_id = ? AND id = ?`, e, f['id']!);
      return;
    }
    const doEspaco = doc === this.reservado;
    for (const d of doEspaco ? this.docsComConteudo('') : [doc]) this.tirarConteudo(d);
    if (this.esperaAlguem(doc)) {
      b.executar(`UPDATE doc_fins SET vez_em = ${daqui(REVER_HORAS)} WHERE espaco_id = ? AND id = ?`, e, f['id']!);
      return;
    }
    // no fim do espaço, acabou para todos: fica só a casca dele, com a marca e as linhas dos fins
    const onde = doEspaco ? 'espaco_id = ?' : 'espaco_id = ? AND doc = ?';
    const p = doEspaco ? [e] : [e, doc];
    this.devolver(Number(b.valor(`SELECT COALESCE(SUM(tamanho), 0) FROM doc_envelopes WHERE ${onde}`, ...p)));
    for (const l of b.linhas(`SELECT id FROM doc_envelopes WHERE ${onde} AND partes > 0`, ...p)) b.executar('DELETE FROM doc_base_pedacos WHERE espaco_id = ? AND id = ?', e, l['id']!);
    b.executar(`DELETE FROM doc_envelopes WHERE ${onde}`, ...p);
    b.executar(`UPDATE doc_fins SET estado = ${SAIU}, vez_em = NULL WHERE ${onde}`, ...p);
  }

  private esperaAlguem(doc: string): boolean {
    const { b, e } = this;
    const doEspaco = doc === this.reservado;
    const temConteudo = doEspaco
      ? this.docsComConteudo('').length > 0
      : b.linha('SELECT 1 FROM doc_envelopes WHERE espaco_id = ?1 AND doc = ?2 AND tipo < 5 UNION SELECT 1 FROM doc_bases WHERE espaco_id = ?1 AND doc = ?2 LIMIT 1', e, doc) !== null;
    if (temConteudo) return true;
    // outro fim do mesmo documento que ainda não acabou de limpar
    if (b.linha('SELECT 1 FROM doc_fins WHERE espaco_id = ? AND doc = ? AND estado IN (0, 2) LIMIT 1', e, doc) !== null) return true;
    const responderam = this.responderam(doc);
    return [...this.ativos()].some(([aparelho, a]) => (doEspaco ? escreveNoEspaco(a) : podeEscrever(a, doc)) && !responderam.has(aparelho));
  }

  // ---------- o que os aparelhos leem ----------

  /**
   * Os fins que ficaram definitivos no trecho do contador (docs/mudancas), também os que já saíram: quando todos deram o ciente
   * antes das 48 h, a lápide sai no mesmo pedido, e quem tem o fim guardado só sabe do prazo por aqui.
   */
  definitivos(desde: number, ate: number, maximo: number): { readonly doc: string; readonly fim: string; readonly seq: number }[] {
    return this.b
      .linhas('SELECT doc, id, dito_seq FROM doc_fins WHERE espaco_id = ? AND dito_seq > ? AND dito_seq <= ? AND estado >= 2 ORDER BY dito_seq LIMIT ?', this.e, desde, ate, maximo)
      .map((l) => ({ doc: String(l['doc']), fim: String(l['id']), seq: Number(l['dito_seq']) }));
  }

  /** Os fins definitivos de um documento (docs/fronteira). */
  definitivosDe(doc: string): string[] {
    return this.b.linhas(`SELECT id FROM doc_fins WHERE espaco_id = ? AND doc = ? AND estado IN (2, 3) AND aparelho <> '' ORDER BY recebido_em, id`, this.e, doc).map((l) => String(l['id']));
  }
}

/** Os bytes de um envelope guardado em pedaços, em ordem. */
export function juntarPedacos(b: Banco, espaco: number, id: string): Uint8Array {
  return Buffer.concat(b.linhas('SELECT bytes FROM doc_base_pedacos WHERE espaco_id = ? AND id = ? ORDER BY parte', espaco, id).map((l) => l['bytes'] as Uint8Array));
}

/** A faxina de outros espaços, um pouco a cada gravação. */
export function faxinaDoCiclo(b: Banco, menos: number, registrar: (erro: unknown) => void): void {
  const espacos = b.linhas(
    `SELECT f.espaco_id AS id, s.nome FROM doc_fins f JOIN doc_espacos s ON s.id = f.espaco_id WHERE f.vez_em <= ${AGORA} AND f.espaco_id <> ? GROUP BY f.espaco_id ORDER BY MIN(f.vez_em) LIMIT ${OUTROS_ESPACOS}`,
    menos,
  );
  for (const l of espacos) new Ciclo(b, { id: Number(l['id']), nome: String(l['nome']) }, registrar).vencer();
}

/** Um aparelho da conta saiu, ou a conta vai sair: as lápides que esperavam por ela são olhadas no próximo pedido. */
export function reverDaConta(b: Banco, conta: number): void {
  b.executar(`UPDATE doc_fins SET vez_em = ${AGORA} WHERE estado = ${LIMPO} AND espaco_id IN (SELECT espaco_id FROM doc_membros WHERE conta_id = ?)`, conta);
}

/** O fim que vale no reservado de cada espaço da conta, e os espaços cuja lápide já saiu. */
export function finsDosEspacos(b: Banco, conta: number): { readonly fins: ReadonlyMap<number, Corpo>; readonly sairam: ReadonlySet<number> } {
  const fins = new Map<number, Corpo>();
  const sairam = new Set<number>();
  const linhas = b.linhas(
    `SELECT f.espaco_id, f.id, f.estado FROM doc_membros m JOIN doc_espacos s ON s.id = m.espaco_id
       JOIN doc_fins f ON f.espaco_id = s.id AND f.doc = '_espaco.' || s.nome AND f.estado <> ${DESFEITO}
      WHERE m.conta_id = ? ORDER BY f.recebido_em, f.id`,
    conta,
  );
  for (const l of linhas) {
    const e = Number(l['espaco_id']);
    if (l['estado'] === SAIU) sairam.add(e);
    else fins.set(e, { id: l['id'], definitivo: Number(l['estado']) >= DEFINITIVO });
  }
  for (const e of fins.keys()) sairam.delete(e);
  return { fins, sairam };
}

