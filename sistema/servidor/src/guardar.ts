// SPDX-License-Identifier: AGPL-3.0-or-later

/**
 * O que decide se um envelope entra, e o que o grava (o mesmo do `Docs` da ponte). O servidor não tem a chave de documento nenhum:
 * confere a forma, o aparelho (de uma conta membro, não revogado nem tirado, da pessoa de agora), a assinatura e o papel.
 */
import { createPublicKey, verify, type KeyObject } from 'node:crypto';
import { doBase64url } from '@ekfrase/identidade';
import { CONTEXTO_ENVELOPE, ehDocDoEspaco, TIPOS, type Envelope, type TipoDeEnvelope } from '@ekfrase/sincronia';
import { acessoDe, podeEscrever, podeVer, type Acesso, type Espaco } from './acesso.ts';
import type { Banco } from './banco.ts';
import { doCiclo, FOLGA_DO_CICLO, type Ciclo } from './ciclo.ts';
import { COTA_DO_ESPACO } from './cotas.ts';
import type { Corpo } from './http.ts';

/** O maior salto do `seq` de um aparelho num documento, além do maior que o servidor já tem. */
const SALTO_DO_SEQ = 1 << 24;
const DOCS_POR_ESPACO = 5000;

type Aparelho = { readonly erro: 'desconhecido' | 'revogado' } | (Acesso & { readonly erro?: never; readonly publica: KeyObject });

const recusado = (motivo: string, mais: Corpo = {}): Corpo => ({ r: 'recusado', motivo, ...mais });

/** O começo de uma chave pública Ed25519 no formato que o `node:crypto` lê (SPKI). */
const SPKI = Buffer.from('302a300506032b6570032100', 'hex');
const CONTEXTO = Buffer.from(`ekfrase/${CONTEXTO_ENVELOPE}\0`);

/**
 * A assinatura do envelope (`docs/protocolo/envelopes/`), pelo OpenSSL do Node: um envio leva até 200, e a do `@ekfrase/identidade`,
 * feita em JavaScript, pararia o servidor inteiro por mais de meio segundo. Quem recebe confere de novo com a dele.
 */
const assinou = (e: Envelope, publica: KeyObject): boolean => verify(null, Buffer.concat([CONTEXTO, e.assinado]), publica, e.assinatura);

/** As gravações de um pedido num espaço. Tudo aqui roda dentro da transação de quem chama. */
export class Guarda {
  private readonly b: Banco;
  private readonly esp: Espaco;
  private readonly ciclo: Ciclo;
  private readonly aparelhos = new Map<string, Aparelho>();

  constructor(b: Banco, esp: Espaco, ciclo: Ciclo) {
    this.b = b;
    this.esp = esp;
    this.ciclo = ciclo;
  }

  /** O aparelho que fez o envelope, visto pelo espaço. */
  private aparelho(endereco: string): Aparelho {
    const lido = this.aparelhos.get(endereco);
    if (lido) return lido;
    const l = this.b.linha(
      `SELECT a.certificado, a.revogado_em IS NOT NULL OR a.tirado_em IS NOT NULL AS saiu, m.papel, m.escopos, e.lista_v, e.escopos_fechados
         FROM id_aparelhos a JOIN doc_membros m ON m.conta_id = a.conta_id AND m.espaco_id = ?
         JOIN doc_espacos e ON e.id = m.espaco_id JOIN id_pessoas p ON p.conta_id = a.conta_id AND p.endereco = a.pessoa
        WHERE a.endereco = ?`,
      this.esp.id,
      endereco,
    );
    let a: Aparelho = { erro: 'desconhecido' };
    if (l?.['saiu'] === 1) a = { erro: 'revogado' };
    else if (l) {
      // o certificado foi conferido quando o aparelho se apresentou
      const publica = doBase64url(String((JSON.parse(String(l['certificado'])) as { aparelho: { assinar: string } }).aparelho.assinar));
      if (publica?.length === 32) a = { ...acessoDe(l), publica: createPublicKey({ key: Buffer.concat([SPKI, publica]), format: 'der', type: 'spki' }) };
    }
    this.aparelhos.set(endereco, a);
    return a;
  }

  /** As conferências de um envelope, antes da cadeia; `null` = passou. */
  recusa(e: Envelope | null, tipos: readonly TipoDeEnvelope[]): string | null {
    if (!e) return 'formato';
    if (!tipos.includes(e.tipo)) return 'tipo';
    // o fim de um espaço não vale noutro
    if (ehDocDoEspaco(e.doc) && e.doc !== this.ciclo.reservado) return 'formato';
    if (!doCiclo(e) && this.ciclo.acabou(e)?.motivo === 'apagado') return 'apagado';
    const a = this.aparelho(e.aparelho);
    if (a.erro !== undefined) return a.erro;
    if (!assinou(e, a.publica)) return 'assinatura';
    const pode = doCiclo(e) ? this.ciclo.pode(e, a) : e.tipo === 'presenca' ? podeVer(a, e.doc) : podeEscrever(a, e.doc);
    return pode ? null : 'sem-permissao';
  }

  /** O lugar do envelope na cadeia do aparelho: `repetido`, `bifurcacao` (outro no mesmo lugar, ou um vizinho que não bate) ou `null` = cabe. */
  private cadeia(e: Envelope): 'repetido' | 'bifurcacao' | null {
    const onde = 'espaco_id = ?1 AND doc = ?2 AND aparelho = ?3 AND aseq BETWEEN ?4 - 1 AND ?4 + 1';
    const vizinhos = this.b.linhas(
      `SELECT aseq, id, anterior FROM doc_envelopes WHERE ${onde} UNION ALL SELECT aseq, id, anterior FROM doc_bases WHERE ${onde}`,
      this.esp.id,
      e.doc,
      e.aparelho,
      e.seq,
    );
    const mesmo = vizinhos.find((v) => v['aseq'] === e.seq);
    if (mesmo) return mesmo['id'] === e.id ? 'repetido' : 'bifurcacao';
    // o que o próprio aparelho podou não volta: a base dele o cobre
    if (!doCiclo(e) && e.seq <= this.podou(e)) return 'repetido';
    return vizinhos.some((v) => (Number(v['aseq']) < e.seq ? v['id'] !== e.anterior : v['anterior'] !== e.id)) ? 'bifurcacao' : null;
  }

  /** Até que número o aparelho podou a cadeia dele neste documento (0 = nada). */
  private podou(e: Envelope): number {
    return Number(this.b.valor('SELECT podou FROM doc_bases WHERE espaco_id = ? AND doc = ? AND aparelho = ? AND atual = 1', this.esp.id, e.doc, e.aparelho) ?? 0);
  }

  /** `seq` (o número salta demais) ou `documentos` (documento novo num espaço cheio); `null` = cabe. */
  private alemDaCadeia(e: Envelope): string | null {
    const { b, esp } = this;
    const maior = b.valor(
      `SELECT MAX(aseq) FROM (SELECT MAX(aseq) AS aseq FROM doc_envelopes WHERE espaco_id = ?1 AND doc = ?2 AND aparelho = ?3
         UNION ALL SELECT MAX(aseq) FROM doc_bases WHERE espaco_id = ?1 AND doc = ?2 AND aparelho = ?3)`,
      esp.id,
      e.doc,
      e.aparelho,
    );
    if (e.seq > Number(maior ?? 0) + SALTO_DO_SEQ) return 'seq';
    // o fim do espaço inteiro entra sempre
    if (ehDocDoEspaco(e.doc)) return null;
    const existe = b.linha('SELECT 1 FROM doc_envelopes WHERE espaco_id = ?1 AND doc = ?2 UNION ALL SELECT 1 FROM doc_bases WHERE espaco_id = ?1 AND doc = ?2 LIMIT 1', esp.id, e.doc) !== null;
    return existe || this.quantosDocs() < DOCS_POR_ESPACO ? null : 'documentos';
  }

  /** O documento apagado que ainda espera as 48 h não ocupa lugar. */
  private quantosDocs(): number {
    return Number(
      this.b.valor(
        `SELECT COUNT(*) FROM (SELECT doc FROM doc_envelopes WHERE espaco_id = ?1 UNION SELECT doc FROM doc_bases WHERE espaco_id = ?1) t
          WHERE NOT EXISTS (SELECT 1 FROM doc_apagados a WHERE a.espaco_id = ?1 AND a.doc = t.doc)`,
        this.esp.id,
      ),
    );
  }

  /** Um envelope conferido cabe? A resposta (`repetido` ou a recusa), ou `null` = cabe. */
  private antesDeGravar(e: Envelope): Corpo | null {
    const acabou = doCiclo(e) ? null : this.ciclo.acabou(e);
    if (acabou?.motivo === 'apagado') return { r: 'recusado', ...acabou };
    const conhecido = doCiclo(e) ? this.ciclo.conhecido(e) : null;
    if (conhecido) return conhecido;
    const c = this.cadeia(e);
    if (c === 'bifurcacao') return recusado(c);
    if (c === 'repetido') {
      const seq = this.b.valor('SELECT seq FROM doc_envelopes WHERE espaco_id = ? AND doc = ? AND aparelho = ? AND aseq = ?', this.esp.id, e.doc, e.aparelho, e.seq);
      return { r: 'repetido', id: e.id, ...(seq === null ? {} : { seq }) };
    }
    // o que o servidor já tinha é `repetido` mesmo depois do fim; o que é novo e passa do retrato dele não entra
    if (acabou) return { r: 'recusado', ...acabou };
    const motivo = (doCiclo(e) ? this.ciclo.naoCabe(e) : null) ?? this.alemDaCadeia(e);
    return motivo === null ? null : recusado(motivo);
  }

  private bytesDoEspaco(): number {
    return Number(this.b.valor('SELECT bytes FROM doc_espacos WHERE id = ?', this.esp.id));
  }

  /** Anda o contador do espaço, e a cota com ele. */
  private andar(bytes: number): number {
    return Number(this.b.valor('UPDATE doc_espacos SET seq = seq + 1, bytes = ? WHERE id = ? RETURNING seq', bytes, this.esp.id));
  }

  /**
   * Uma atualização ou um envelope do ciclo. `partes` > 0 = os bytes já estão nos pedaços. Os do ciclo passam da cota até a folga:
   * com ela cheia, a pessoa ainda consegue apagar.
   */
  gravar(e: Envelope, partes: number, conta: number): Corpo {
    const antes = this.antesDeGravar(e);
    if (antes) return antes;
    const bytes = this.bytesDoEspaco() + e.bytes.length;
    if (bytes > COTA_DO_ESPACO + (doCiclo(e) ? FOLGA_DO_CICLO : 0)) return recusado('cota');
    const seq = this.andar(bytes);
    this.b.executar(
      'INSERT INTO doc_envelopes (espaco_id, seq, doc, tipo, aparelho, aseq, id, anterior, tamanho, partes, conta_id, bytes) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
      this.esp.id,
      seq,
      e.doc,
      TIPOS.indexOf(e.tipo) + 1,
      e.aparelho,
      e.seq,
      e.id,
      e.anterior,
      e.bytes.length,
      partes,
      conta,
      partes > 0 ? new Uint8Array(0) : e.bytes,
    );
    if (doCiclo(e)) this.ciclo.entrou(e, seq);
    return { r: 'aceito', id: e.id, seq };
  }

  /** Uma base por documento e por aparelho: a nova tira só a de antes deste aparelho. */
  gravarBase(e: Envelope, partes: number): Corpo {
    const antes = this.antesDeGravar(e);
    if (antes) return antes;
    const { b, esp } = this;
    const daqui = [esp.id, e.doc, e.aparelho] as const;
    const velhas = b.linhas('SELECT id, tamanho FROM doc_bases WHERE espaco_id = ? AND doc = ? AND aparelho = ? AND atual = 1', ...daqui);
    const fica = Math.max(0, this.bytesDoEspaco() - velhas.reduce((s, v) => s + Number(v['tamanho']), 0)) + e.bytes.length;
    if (fica > COTA_DO_ESPACO) return recusado('cota');
    const podou = this.podou(e);
    for (const v of velhas) b.executar('DELETE FROM doc_base_pedacos WHERE espaco_id = ? AND id = ?', esp.id, v['id']!);
    b.executar('UPDATE doc_bases SET atual = 0 WHERE espaco_id = ? AND doc = ? AND aparelho = ?', ...daqui);
    b.executar(
      'INSERT INTO doc_bases (espaco_id, doc, aparelho, aseq, id, anterior, tamanho, partes, podou, seq) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
      ...daqui,
      e.seq,
      e.id,
      e.anterior,
      e.bytes.length,
      partes,
      podou,
      this.andar(fica),
    );
    return { r: 'aceito', id: e.id };
  }
}
