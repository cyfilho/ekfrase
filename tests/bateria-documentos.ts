// SPDX-License-Identifier: MPL-2.0
/**
 * A bateria comum dos documentos (os blocos X4 e AP-2; não é um arquivo de teste): os mesmos pedidos e as mesmas respostas na
 * ponte PHP (`ponte.test.ts`) e no Servidor Ekfrase (`servidor.test.ts`), à mão e pelo caminho "ponte" do app. O que só um deles
 * tem fica no teste dele. O que mexe no banco vai num comando por vez, com o SQL que os dois entendem (`sql-do-servidor.ts`).
 */
import {
  Chaveiro,
  chaveiroDaPessoa,
  apresentarAparelho,
  doBase64url,
  indiceDaPessoa,
  novaChaveDeDocumento,
  novoAparelho,
  paraBase64url,
  provarSessao,
  type Identidade,
} from '@ekfrase/identidade';
import {
  ArmazemMemoria,
  CicloDoEspaco,
  docDoEspaco,
  Documento,
  IndiceDoCiclo,
  lerEnvelope,
  montarEnvelope,
  PorteiroSimples,
  provaDe,
  TIPO_DO_INDICE_DO_CICLO,
  type ClaroDoCiclo,
} from '@ekfrase/sincronia';
import { nomeDoEspaco, novoEspaco as novoEspacoDaPessoa, resumoDoServidor, Sincronizador, TransportePonte } from '@ekfrase/transporte';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { Cliente, entrarComSenha, fazerChaves, type Chaves } from './apoio-protocolo.ts';
import type { AlvoDasChaves } from './bateria-chaves.ts';

type Chave = ReturnType<typeof novaChaveDeDocumento>;
type Env = ReturnType<typeof montarEnvelope>;
type Resultado = { r: string; motivo?: string; id?: string; seq?: number };

/** As duas contas do teste (Ana e Leo) e o que os testes de documentos fazem a toda hora. Chamar dentro de um `describe`. */
export function prepararDocumentos(alvo: () => AlvoDasChaves) {
  const sql = (q: string) => alvo().sql(q);
  /** Os sais dos espaços que os testes criam: o `Cliente` os manda sozinho em `docs/enviar` e `docs/base`, como o app (R2e M1). */
  const sais = new Map<string, string>();
  /** Um espaço novo da Ana (o nome vem da pessoa dela e de um sal). */
  const novoEspaco = () => {
    const e = novoEspacoDaPessoa(ana.k.pessoa.endereco);
    sais.set(e.nome, e.sal);
    return e.nome;
  };
  let docN = 0;
  const novoDoc = () => `019c0000-0000-7000-8000-${String(++docN).padStart(12, '0')}`;
  /** Bytes que não se comprimem (o envelope comprime antes de cifrar). */
  const conteudo = (n = 64) => {
    let x = (docN * 2654435761) >>> 0;
    return new Uint8Array(n).map(() => ((x = (Math.imul(x, 1664525) + 1013904223) >>> 0), x >>> 24));
  };
  /** Um texto que não se comprime. */
  const textoAleatorio = (n: number) => {
    let x = 12345;
    return Array.from({ length: n }, () => ((x = (Math.imul(x, 1664525) + 1013904223) >>> 0), String.fromCharCode(0x4e00 + (x >>> 16) % 20000))).join('');
  };
  /** Um envelope feito à mão (o servidor não abre o conteúdo). */
  function envelope(o: { aparelho: Identidade; doc: string; chave: Chave; seq: number; anterior?: string; tipo?: 'atualizacao' | 'base' | 'presenca'; tamanho?: number }): Env {
    return montarEnvelope({ tipo: o.tipo ?? 'atualizacao', doc: o.doc, epoca: o.chave.epoca, aparelho: o.aparelho.endereco, seq: o.seq, anterior: o.anterior ?? '', chave: o.chave, identidade: o.aparelho, conteudo: conteudo(o.tamanho) });
  }
  /** Uma cadeia de `n` envelopes de um aparelho. */
  function cadeia(aparelho: Identidade, doc: string, chave: Chave, n: number): Env[] {
    const saida: Env[] = [];
    for (let s = 1; s <= n; s++) saida.push(envelope({ aparelho, doc, chave, seq: s, anterior: saida.at(-1)?.id ?? '' }));
    return saida;
  }
  const b64e = (es: readonly { bytes: Uint8Array }[]) => es.map((e) => paraBase64url(e.bytes));
  const resultados = (d: Record<string, unknown>) => d['resultados'] as Resultado[];
  const enviar = (c: Cliente, espaco: string, es: readonly { bytes: Uint8Array }[]) => c.pedir('POST', 'docs/enviar', { espaco, envelopes: b64e(es) });

  /** Uma conta nova, com a sessão e as chaves dela. */
  const novaPessoa = async (nome: string, email: string, senha: string, deFora: Parameters<typeof fazerChaves>[2] = {}): Promise<{ c: Cliente; k: Chaves }> => {
    const c = new Cliente(alvo().raiz);
    await c.pedir('GET', 'conta/eu');
    sql('DELETE FROM tentativas_entrada');
    const k = await fazerChaves(c, senha, deFora);
    expect((await alvo().criarCom(c, { nome, email }, k.chaves)).dados['ok']).toBe(true);
    return { c, k };
  };

  // o `beforeAll` as preenche
  const ana = {} as { c: Cliente; k: Chaves };
  const leo = {} as { c: Cliente; k: Chaves };
  beforeAll(async () => {
    Object.assign(ana, await novaPessoa('Ana X4', 'ana-x4@exemplo.local', 'senha da Ana X4'));
    Object.assign(leo, await novaPessoa('Leo X4', 'leo-x4@exemplo.local', 'senha do Leo X4'));
    Cliente.antes = (rota, corpo) => {
      if ((rota !== 'docs/enviar' && rota !== 'docs/base') || typeof corpo !== 'object' || corpo === null || 'sal' in corpo) return corpo;
      const sal = sais.get(String((corpo as { espaco?: unknown }).espaco));
      return sal ? { ...corpo, sal } : corpo;
    };
  }, 60_000);
  afterAll(() => {
    Cliente.antes = null;
  });

  const contaDe = (email: string) => sql(`SELECT id FROM contas WHERE email = '${email}'`);
  const idDoEspaco = (esp: string) => sql(`SELECT id FROM doc_espacos WHERE nome = '${esp}'`);
  /** O papel do Leo num espaço da Ana, direto no banco (a lista assinada vem com o compartilhar), numa lista `v: 1` ou `v: 2`. */
  const papelDoLeo = (esp: string, papel: string, lista: 1 | 2 = 1) => {
    sql(`UPDATE doc_espacos SET lista_v = ${lista} WHERE nome = '${esp}'`);
    sql(`REPLACE INTO doc_membros (espaco_id, conta_id, papel) VALUES (${idDoEspaco(esp)}, ${contaDe('leo-x4@exemplo.local')}, '${papel}')`);
  };
  /** O relógio da faxina anda: tudo o que esperava uma hora marcada no espaço vence. */
  const passarAsHoras = (esp: string) => void sql(`UPDATE doc_fins SET vez_em = NOW() - INTERVAL 1 MINUTE WHERE espaco_id = ${idDoEspaco(esp)} AND vez_em IS NOT NULL`);
  return { sql, sais, novoEspaco, novoDoc, conteudo, textoAleatorio, envelope, cadeia, b64e, resultados, enviar, novaPessoa, ana, leo, contaDe, papelDoLeo, passarAsHoras };
}
export type ApoioDosDocumentos = ReturnType<typeof prepararDocumentos>;

export function bateriaDosDocumentos(alvo: () => AlvoDasChaves, apoio: ApoioDosDocumentos): void {
  const { sql, novoEspaco, novoDoc, conteudo, textoAleatorio, envelope, cadeia, b64e, resultados, enviar, ana, leo, contaDe, papelDoLeo, passarAsHoras } = apoio;
  const novoCliente = () => new Cliente(alvo().raiz);
  const limparLimites = () => void sql('DELETE FROM tentativas_entrada');
  const contaDaAna = () => contaDe('ana-x4@exemplo.local');
  const escoposDoLeo = (esp: string, escopos: string) =>
    sql(`UPDATE doc_membros SET escopos = ${escopos} WHERE espaco_id = (SELECT id FROM doc_espacos WHERE nome = '${esp}') AND conta_id = ${contaDe('leo-x4@exemplo.local')}`);

  it('sem login: 401; espaço que não existe ou de outra conta: 404 espaco; o pedido errado', async () => {
    const anon = novoCliente();
    await anon.pedir('GET', 'conta/eu');
    expect((await anon.pedir('GET', 'docs/espacos')).status).toBe(401);
    expect((await anon.pedir('POST', 'docs/enviar', { espaco: novoEspaco(), envelopes: ['AA'] })).dados['erro']).toBe('login');
    const esp = novoEspaco();
    expect((await ana.c.pedir('GET', `docs/fronteira?espaco=${esp}`)).dados).toEqual({ ok: false, erro: 'espaco' });
    expect((await ana.c.pedir('GET', `docs/mudancas?espaco=${esp}`)).status).toBe(404);
    expect((await ana.c.pedir('GET', 'docs/mudancas?espaco=curto')).dados['erro']).toBe('dados');
    expect((await ana.c.pedir('POST', 'docs/enviar', { espaco: esp, envelopes: [] })).dados['erro']).toBe('vazio');
    expect((await ana.c.pedir('POST', 'docs/enviar', { espaco: esp, envelopes: new Array(201).fill('AA') })).dados['erro']).toBe('muitos');
    expect((await ana.c.pedir('POST', 'docs/enviar', { espaco: esp, envelopes: ['AA'] }, true)).dados['erro']).toBe('csrf');
    // o espaço nasce no primeiro envio; o da Ana não aparece para o Leo
    const doc = novoDoc();
    const chave = novaChaveDeDocumento(doc);
    expect(resultados((await enviar(ana.c, esp, cadeia(ana.k.aparelho, doc, chave, 1))).dados)[0]?.r).toBe('aceito');
    expect((await leo.c.pedir('GET', `docs/mudancas?espaco=${esp}`)).dados).toEqual({ ok: false, erro: 'espaco' });
    expect((await enviar(leo.c, esp, cadeia(leo.k.aparelho, doc, chave, 1))).dados['erro']).toBe('espaco-alheio');
    expect((await ana.c.pedir('GET', 'docs/espacos')).dados['espacos']).toContainEqual(expect.objectContaining({ espaco: esp, papel: 'dono' }));
  });

  it('docs/apagar (X6): a dona apaga o espaço inteiro; os outros não; docs/espacos diz que grava', async () => {
    expect((await ana.c.pedir('GET', 'docs/espacos')).dados['grava']).toBe(true);
    const esp = novoEspaco();
    const doc = novoDoc();
    const chave = novaChaveDeDocumento(doc);
    expect(resultados((await enviar(ana.c, esp, cadeia(ana.k.aparelho, doc, chave, 2))).dados)[0]?.r).toBe('aceito');
    expect((await ana.c.pedir('POST', 'docs/apagar', { espaco: esp }, true)).dados['erro']).toBe('csrf');
    expect((await leo.c.pedir('POST', 'docs/apagar', { espaco: esp })).dados).toEqual({ ok: false, erro: 'espaco' });
    expect((await ana.c.pedir('POST', 'docs/apagar', { espaco: 'curto' })).dados['erro']).toBe('dados');
    expect((await ana.c.pedir('POST', 'docs/apagar', { espaco: esp })).dados).toEqual({ ok: true });
    expect((await ana.c.pedir('GET', `docs/mudancas?espaco=${esp}`)).dados).toEqual({ ok: false, erro: 'espaco' });
    expect((await ana.c.pedir('GET', 'docs/espacos')).dados['espacos']).not.toContainEqual(expect.objectContaining({ espaco: esp }));
    expect(sql(`SELECT COUNT(*) FROM doc_envelopes e JOIN doc_espacos s ON s.id = e.espaco_id WHERE s.nome = '${esp}'`)).toBe('0');
    // apagado, o mesmo nome nasce de novo no próximo envio (vazio)
    expect(resultados((await enviar(ana.c, esp, cadeia(ana.k.aparelho, doc, chave, 1))).dados)[0]?.r).toBe('aceito');
  });

  it('docs/apagar {espaco, doc} (X7-1b): apaga um documento só, a cota volta e o que chegar depois é recusado (apagado)', async () => {
    const esp = novoEspaco();
    const doc = novoDoc();
    const outro = novoDoc();
    const chave = novaChaveDeDocumento(doc);
    const chave2 = novaChaveDeDocumento(outro);
    const [a1, a2, a3] = cadeia(ana.k.aparelho, doc, chave, 3) as [Env, Env, Env];
    const [o1] = cadeia(ana.k.aparelho, outro, chave2, 1) as [Env];
    expect(resultados((await enviar(ana.c, esp, [a1, a2, o1])).dados).map((x) => x.r)).toEqual(['aceito', 'aceito', 'aceito']);
    const base = envelope({ aparelho: ana.k.aparelho, doc, chave, seq: 3, anterior: a2.id, tipo: 'base' });
    expect((await ana.c.pedir('POST', 'docs/base', { espaco: esp, id: base.id, parte: 0, partes: 1, b: paraBase64url(base.bytes) })).dados).toMatchObject({ completa: true, r: 'aceito' });
    const p = envelope({ aparelho: ana.k.aparelho, doc, chave, seq: 0, tipo: 'presenca' });
    expect((await ana.c.pedir('POST', 'docs/presenca', { espaco: esp, envelope: paraBase64url(p.bytes) })).dados['ok']).toBe(true);
    const bytesDoEspaco = () => Number(sql(`SELECT bytes FROM doc_espacos WHERE nome = '${esp}'`));
    expect(bytesDoEspaco()).toBe(a1.bytes.length + a2.bytes.length + o1.bytes.length + base.bytes.length);

    // só a dona, com CSRF e um nome de documento que vale
    expect((await ana.c.pedir('POST', 'docs/apagar', { espaco: esp, doc }, true)).dados['erro']).toBe('csrf');
    expect((await leo.c.pedir('POST', 'docs/apagar', { espaco: esp, doc })).dados).toEqual({ ok: false, erro: 'espaco' });
    expect((await ana.c.pedir('POST', 'docs/apagar', { espaco: esp, doc: '../x' })).dados['erro']).toBe('dados');
    expect((await ana.c.pedir('POST', 'docs/apagar', { espaco: esp, doc: null })).dados['erro']).toBe('dados');

    expect((await ana.c.pedir('POST', 'docs/apagar', { espaco: esp, doc })).dados).toEqual({ ok: true });
    // AP-2: o documento some das respostas já; os bytes (e a cota) saem 48 h depois
    const doEspaco = (tabela: string, onde: string) => sql(`SELECT COUNT(*) FROM ${tabela} t JOIN doc_espacos s ON s.id = t.espaco_id WHERE s.nome = '${esp}' AND ${onde}`);
    expect(doEspaco('doc_envelopes', `t.doc = '${doc}'`)).toBe('2');
    expect(doEspaco('doc_presenca', `t.doc = '${doc}'`)).toBe('0');
    expect(doEspaco('doc_apagados', `t.doc = '${doc}'`)).toBe('1');
    expect(doEspaco('doc_fins', `t.doc = '${doc}' AND t.aparelho = '' AND t.estado = 0`)).toBe('1');
    expect(bytesDoEspaco()).toBe(a1.bytes.length + a2.bytes.length + o1.bytes.length + base.bytes.length);
    const m = (await ana.c.pedir('GET', `docs/mudancas?espaco=${esp}`)).dados;
    expect((m['envelopes'] as { b: string }[]).map((x) => x.b)).toEqual([paraBase64url(o1.bytes)]);
    expect(((await ana.c.pedir('GET', `docs/fronteira?espaco=${esp}`)).dados['docs'] as { doc: string }[]).map((d) => d.doc)).toEqual([outro]);

    // o aparelho atrasado não traz o documento de volta, por nenhum dos caminhos
    expect(resultados((await enviar(ana.c, esp, [a1, a3, o1])).dados)).toEqual([
      { r: 'recusado', motivo: 'apagado' },
      { r: 'recusado', motivo: 'apagado' },
      { r: 'repetido', id: o1.id, seq: expect.any(Number) },
    ]);
    expect((await ana.c.pedir('POST', 'docs/base', { espaco: esp, id: base.id, parte: 0, partes: 1, b: paraBase64url(base.bytes) })).dados).toMatchObject({ completa: true, r: 'recusado', motivo: 'apagado' });
    // também com o `tipo` errado no pedido: vale o do que está guardado
    expect((await ana.c.pedir('POST', 'docs/base', { espaco: esp, tipo: 'fim', id: base.id, parte: 0, partes: 1, b: paraBase64url(base.bytes) })).dados).toMatchObject({ completa: true, r: 'recusado', motivo: 'apagado' });
    const r = await ana.c.pedir('POST', 'docs/presenca', { espaco: esp, envelope: paraBase64url(p.bytes) });
    expect([r.status, r.dados['erro']]).toEqual([410, 'apagado']);

    // passadas as 48 h, saiu tudo do documento (os envelopes, a base e os pedaços dela); o outro ficou; a cota voltou
    passarAsHoras(esp);
    const depois = (await ana.c.pedir('GET', `docs/mudancas?espaco=${esp}`)).dados;
    // (sem um fim assinado para mostrar, a nuvem não avisa nenhum definitivo)
    expect([(depois['envelopes'] as unknown[]).length, depois['definitivos']]).toEqual([1, []]);
    expect(doEspaco('doc_envelopes', `t.doc = '${doc}'`)).toBe('0');
    expect(doEspaco('doc_bases', `t.doc = '${doc}'`)).toBe('0');
    expect(doEspaco('doc_base_pedacos', `t.id = '${base.id}'`)).toBe('0');
    expect(doEspaco('doc_envelopes', `t.doc = '${outro}'`)).toBe('1');
    expect(bytesDoEspaco()).toBe(o1.bytes.length);
    expect(resultados((await enviar(ana.c, esp, [a1])).dados)).toEqual([{ r: 'recusado', motivo: 'apagado' }]);

    // apagar de novo, ou um documento que o servidor nunca viu: ok, e o nunca visto também fica marcado
    expect((await ana.c.pedir('POST', 'docs/apagar', { espaco: esp, doc })).dados).toEqual({ ok: true });
    const nunca = novoDoc();
    expect((await ana.c.pedir('POST', 'docs/apagar', { espaco: esp, doc: nunca })).dados).toEqual({ ok: true });
    expect(resultados((await enviar(ana.c, esp, cadeia(ana.k.aparelho, nunca, novaChaveDeDocumento(nunca), 1))).dados)[0]).toEqual({ r: 'recusado', motivo: 'apagado' });

    // o espaço inteiro ainda se apaga com {espaco}; as marcas vão junto
    expect((await ana.c.pedir('POST', 'docs/apagar', { espaco: esp })).dados).toEqual({ ok: true });
    expect(sql(`SELECT COUNT(*) FROM doc_apagados a LEFT JOIN doc_espacos s ON s.id = a.espaco_id WHERE s.id IS NULL`)).toBe('0');
  });

  describe('AP-2: apagar, restaurar e as 48 h (docs/protocolo/ciclo/ §8)', () => {
    /** Um envelope do ciclo, assinado de verdade (o cifrado a ponte não abre). */
    const doCiclo = (aparelho: Identidade, chave: Chave, seq: number, anterior: string, claro: ClaroDoCiclo) =>
      montarEnvelope({ tipo: claro.tipo, doc: chave.doc, epoca: chave.epoca, aparelho: aparelho.endereco, seq, anterior, chave, identidade: aparelho, conteudo: conteudo(20), claro });
    /** O retrato de quem viu até estes envelopes (o último de cada aparelho). */
    const viu = (...es: Env[]) => Object.fromEntries(es.map((e) => [e.aparelho, { seq: e.seq, prova: provaDe(e.id) }]));
    const fimDe = (aparelho: Identidade, chave: Chave, seq: number, anterior: string, ...es: Env[]) => doCiclo(aparelho, chave, seq, anterior, { tipo: 'fim', retrato: viu(...es), documentos: null });
    const sobre = (tipo: 'volta' | 'ciente', aparelho: Identidade, chave: Chave, seq: number, anterior: string, fim: string) => doCiclo(aparelho, chave, seq, anterior, { tipo, fim });
    const um = async (c: Cliente, esp: string, e: Env) => resultados((await enviar(c, esp, [e])).dados)[0] as Resultado & { fim?: string; definitivo?: boolean };
    const contar = (esp: string, tabela: string, onde = '1 = 1') => Number(sql(`SELECT COUNT(*) FROM ${tabela} t JOIN doc_espacos s ON s.id = t.espaco_id WHERE s.nome = '${esp}' AND ${onde}`));
    const mudancas = async (c: Cliente, esp: string, desde = 0) =>
      (await c.pedir('GET', `docs/mudancas?espaco=${esp}&desde=${desde}`)).dados as unknown as { envelopes: { seq: number; b: string }[]; cursor: number; definitivos: { doc: string; fim: string }[] };
    const ids = (m: { envelopes: { b: string }[] }) => m.envelopes.map((x) => lerEnvelope(doBase64url(x.b))?.id);
    const bytesDo = (esp: string) => Number(sql(`SELECT bytes FROM doc_espacos WHERE nome = '${esp}'`));
    const papel = papelDoLeo;
    /** O Leo coautor numa lista `v: 2` (uma história), com todos os capítulos: ali quem escreve no capítulo o apaga e restaura. */
    const coautor = (esp: string) => {
      papel(esp, 'escritor', 2);
      escoposDoLeo(esp, `'["*"]'`);
    };
    const novaCena = () => `k.0123456789abcdef.${novoDoc()}`;

    it('na lista v: 1 (o mundo do Maker) o documento é o espaço todo: só a dona o encerra e o restaura', async () => {
      const esp = novoEspaco();
      const doc = novoDoc();
      const chave = novaChaveDeDocumento(doc);
      const [a1] = cadeia(ana.k.aparelho, doc, chave, 1) as [Env];
      await enviar(ana.c, esp, [a1]);
      papel(esp, 'editor');
      const [l1] = cadeia(leo.k.aparelho, doc, chave, 1) as [Env];
      expect(resultados((await enviar(leo.c, esp, [l1])).dados)).toMatchObject([{ r: 'aceito' }]);
      expect(await um(leo.c, esp, fimDe(leo.k.aparelho, chave, 2, l1.id, a1, l1))).toEqual({ r: 'recusado', motivo: 'sem-permissao' });
      const fim = fimDe(ana.k.aparelho, chave, 2, a1.id, a1, l1);
      expect((await um(ana.c, esp, fim)).r).toBe('aceito');
      expect(await um(leo.c, esp, sobre('volta', leo.k.aparelho, chave, 2, l1.id, fim.id))).toEqual({ r: 'recusado', motivo: 'sem-permissao' });
      expect((await um(ana.c, esp, sobre('volta', ana.k.aparelho, chave, 3, fim.id, fim.id))).r).toBe('aceito');
    });

    it('o fim entra; o que passa do retrato é recusado com o id dele, o que já era de antes ainda entra; a volta libera', async () => {
      const esp = novoEspaco();
      const doc = novaCena();
      const chave = novaChaveDeDocumento(doc);
      const [a1, a2] = cadeia(ana.k.aparelho, doc, chave, 2) as [Env, Env];
      await enviar(ana.c, esp, [a1]);
      coautor(esp);
      const [l1, l2, l3] = cadeia(leo.k.aparelho, doc, chave, 3) as [Env, Env, Env];
      await enviar(leo.c, esp, [l1]);
      const p = envelope({ aparelho: leo.k.aparelho, doc, chave, seq: 0, tipo: 'presenca' });
      expect((await leo.c.pedir('POST', 'docs/presenca', { espaco: esp, envelope: paraBase64url(p.bytes) })).dados['ok']).toBe(true);
      // a Ana viu o 2 do Leo por outro caminho (um pendrive), e a nuvem ainda não
      const fim = fimDe(ana.k.aparelho, chave, 3, a2.id, a2, l2);
      expect(await um(ana.c, esp, fim)).toEqual({ r: 'aceito', id: fim.id, seq: 3 });
      expect(contar(esp, 'doc_presenca')).toBe(0);
      const pres = await leo.c.pedir('POST', 'docs/presenca', { espaco: esp, envelope: paraBase64url(p.bytes) });
      expect([pres.status, pres.dados]).toEqual([410, { ok: false, erro: 'fim', fim: fim.id }]);
      // o repetido continua repetido; o 3 não era do retrato; um "2" com outro conteúdo não prova nada
      const falso2 = envelope({ aparelho: leo.k.aparelho, doc, chave, seq: 2, anterior: l1.id });
      expect(resultados((await enviar(leo.c, esp, [l1, falso2, l3, l2])).dados)).toEqual([
        { r: 'repetido', id: l1.id, seq: 2 },
        { r: 'recusado', motivo: 'fim', fim: fim.id },
        { r: 'recusado', motivo: 'fim', fim: fim.id },
        { r: 'aceito', id: l2.id, seq: 4 },
      ]);
      expect(await um(ana.c, esp, a2)).toMatchObject({ r: 'aceito' });
      // a base que passa do retrato também não entra, e os pedaços dela não ficam
      const base = envelope({ aparelho: ana.k.aparelho, doc, chave, seq: 4, anterior: fim.id, tipo: 'base' });
      const subirBase = async () => (await ana.c.pedir('POST', 'docs/base', { espaco: esp, id: base.id, parte: 0, partes: 1, b: paraBase64url(base.bytes) })).dados;
      expect(await subirBase()).toEqual({ ok: true, completa: true, r: 'recusado', motivo: 'fim', fim: fim.id });
      expect(contar(esp, 'doc_base_pedacos')).toBe(0);
      expect(ids(await mudancas(leo.c, esp))).toEqual([a1.id, l1.id, fim.id, l2.id, a2.id]);

      // o Leo restaura: o que tinha sido recusado entra
      const l3v = sobre('volta', leo.k.aparelho, chave, 3, l2.id, fim.id);
      const l4 = envelope({ aparelho: leo.k.aparelho, doc, chave, seq: 4, anterior: l3v.id });
      expect(resultados((await enviar(leo.c, esp, [l3v, l4])).dados).map((x) => x.r)).toEqual(['aceito', 'aceito']);
      expect(await um(leo.c, esp, l3v)).toMatchObject({ r: 'repetido', id: l3v.id });
      expect(await subirBase()).toMatchObject({ r: 'aceito' });
      passarAsHoras(esp);
      expect(ids(await mudancas(ana.c, esp))).toContain(l4.id);
      expect(contar(esp, 'doc_apagados')).toBe(0);
      // a base cobre a cadeia inteira, e o fim e a volta continuam aqui (§8: a faxina das bases nunca os tira)
      expect(contar(esp, 'doc_envelopes', 't.tipo >= 5')).toBe(2);
    });

    it('a volta que chega antes do fim que ela cita: o documento segue vivo', async () => {
      const esp = novoEspaco();
      const doc = novaCena();
      const chave = novaChaveDeDocumento(doc);
      const [a1] = cadeia(ana.k.aparelho, doc, chave, 1) as [Env];
      await enviar(ana.c, esp, [a1]);
      coautor(esp);
      const fim = fimDe(ana.k.aparelho, chave, 2, a1.id, a1);
      const volta = sobre('volta', leo.k.aparelho, chave, 1, '', fim.id);
      expect((await um(leo.c, esp, volta)).r).toBe('aceito');
      expect((await um(ana.c, esp, fim)).r).toBe('aceito');
      passarAsHoras(esp);
      expect((await um(leo.c, esp, envelope({ aparelho: leo.k.aparelho, doc, chave, seq: 2, anterior: volta.id }))).r).toBe('aceito');
      expect(contar(esp, 'doc_fins', 't.estado = 1 AND t.vez_em IS NULL')).toBe(1);
      expect((await mudancas(ana.c, esp)).definitivos).toEqual([]);
    });

    it('depois das 48 h: o conteúdo sai menos o órfão, a volta é "definitivo", e a lápide sai quando todos responderam', async () => {
      const esp = novoEspaco();
      const doc = novoDoc();
      const outro = novoDoc();
      const chave = novaChaveDeDocumento(doc);
      const [a1, a2] = cadeia(ana.k.aparelho, doc, chave, 2) as [Env, Env];
      const [o1] = cadeia(ana.k.aparelho, outro, novaChaveDeDocumento(outro), 1) as [Env];
      await enviar(ana.c, esp, [a1, a2, o1]);
      papel(esp, 'escritor');
      const [l1, l2] = cadeia(leo.k.aparelho, doc, chave, 2) as [Env, Env];
      await enviar(leo.c, esp, [l1, l2]);
      // a Ana apaga sem ter visto o 2 do Leo, que a nuvem já tem
      const fim = fimDe(ana.k.aparelho, chave, 3, a2.id, a2, l1);
      expect((await um(ana.c, esp, fim)).r).toBe('aceito');
      const cheio = bytesDo(esp);
      const antes = (await mudancas(leo.c, esp)).cursor;
      // antes da hora nada sai, e o prazo é de 48 h a partir de quando a nuvem recebeu
      expect(contar(esp, 'doc_envelopes', `t.doc = '${doc}'`)).toBe(5);
      expect(sql(`SELECT COUNT(*) FROM doc_fins WHERE id = '${fim.id}' AND vez_em = recebido_em + INTERVAL 48 HOUR`)).toBe('1');
      passarAsHoras(esp);
      const m = await mudancas(leo.c, esp, antes);
      expect(m).toMatchObject({ envelopes: [], definitivos: [{ doc, fim: fim.id }] });
      expect(m.cursor).toBeGreaterThan(antes);
      expect((await mudancas(leo.c, esp, m.cursor)).definitivos).toEqual([]);
      // ficou o órfão (o 2 do Leo) e o fim; o resto saiu, e a cota voltou
      expect(ids(await mudancas(ana.c, esp))).toEqual([o1.id, l2.id, fim.id]);
      expect(bytesDo(esp)).toBe(cheio - a1.bytes.length - a2.bytes.length - l1.bytes.length);
      const f = (await ana.c.pedir('GET', `docs/fronteira?espaco=${esp}`)).dados as unknown as { ciclo: number; docs: { doc: string; definitivo?: string[] }[] };
      expect(f.ciclo).toBe(1);
      expect(f.docs.find((d) => d.doc === doc)?.definitivo).toEqual([fim.id]);
      expect(f.docs.find((d) => d.doc === outro)).not.toHaveProperty('definitivo');
      // nada volta, nem o que era do retrato; a volta é tarde
      expect(await um(ana.c, esp, a1)).toEqual({ r: 'recusado', motivo: 'fim', fim: fim.id });
      expect(await um(ana.c, esp, sobre('volta', ana.k.aparelho, chave, 4, fim.id, fim.id))).toEqual({ r: 'recusado', motivo: 'definitivo' });
      expect(await um(ana.c, esp, fim)).toMatchObject({ r: 'repetido', id: fim.id, definitivo: true });
      // o ciente do Leo solta o órfão; a Ana é quem apagou, então ninguém mais falta e a lápide sai
      const ciente = sobre('ciente', leo.k.aparelho, chave, 3, l2.id, fim.id);
      expect((await um(leo.c, esp, ciente)).r).toBe('aceito');
      expect(contar(esp, 'doc_envelopes', `t.doc = '${doc}'`)).toBe(0);
      expect(bytesDo(esp)).toBe(o1.bytes.length);
      expect(contar(esp, 'doc_apagados', `t.doc = '${doc}'`)).toBe(1);
      // quem ainda manda o que já saiu não traz a lápide de volta, e o documento não renasce
      expect(resultados((await enviar(ana.c, esp, [fim, a1])).dados)).toEqual([
        { r: 'repetido', id: fim.id, seq: 0, definitivo: true },
        { r: 'recusado', motivo: 'apagado' },
      ]);
      expect(contar(esp, 'doc_envelopes', `t.doc = '${doc}'`)).toBe(0);
    });

    it('um aparelho que falta segura a lápide; tirado da conta, ele não segura mais nem o órfão dele', async () => {
      const esp = novoEspaco();
      const doc = novoDoc();
      const chave = novaChaveDeDocumento(doc);
      const [a1] = cadeia(ana.k.aparelho, doc, chave, 1) as [Env];
      await enviar(ana.c, esp, [a1]);
      papel(esp, 'escritor');
      const [l1] = cadeia(leo.k.aparelho, doc, chave, 1) as [Env];
      await enviar(leo.c, esp, [l1]);
      const fim = fimDe(ana.k.aparelho, chave, 2, a1.id, a1);
      await enviar(ana.c, esp, [fim]);
      passarAsHoras(esp);
      await mudancas(ana.c, esp);
      passarAsHoras(esp);
      expect(ids(await mudancas(ana.c, esp))).toEqual([l1.id, fim.id]);
      const tirar = (q: string) => sql(`UPDATE id_aparelhos SET tirado_em = ${q} WHERE endereco = '${leo.k.aparelho.endereco}'`);
      tirar('NOW()');
      try {
        passarAsHoras(esp);
        expect(ids(await mudancas(ana.c, esp))).toEqual([]);
        expect(contar(esp, 'doc_envelopes')).toBe(0);
      } finally {
        tirar('NULL');
      }
    });

    it('quem pode: o papel de agora; o leitor e o comentador não apagam; quem escreveu e hoje só lê manda o ciente', async () => {
      const esp = novoEspaco();
      const doc = novoDoc();
      const chave = novaChaveDeDocumento(doc);
      const [a1] = cadeia(ana.k.aparelho, doc, chave, 1) as [Env];
      await enviar(ana.c, esp, [a1]);
      const fimDoLeo = fimDe(leo.k.aparelho, chave, 1, '', a1);
      for (const p of ['leitor', 'comentador']) {
        papel(esp, p);
        expect(await um(leo.c, esp, fimDoLeo)).toEqual({ r: 'recusado', motivo: 'sem-permissao' });
      }
      const fim = fimDe(ana.k.aparelho, chave, 2, a1.id, a1);
      await enviar(ana.c, esp, [fim]);
      // quem nunca escreveu ali não tem o que responder
      papel(esp, 'leitor');
      const ciente = sobre('ciente', leo.k.aparelho, chave, 1, '', fim.id);
      expect(await um(leo.c, esp, ciente)).toEqual({ r: 'recusado', motivo: 'sem-permissao' });
      // num outro documento, em que ele escreveu quando era escritor
      const doc2 = novoDoc();
      const chave2 = novaChaveDeDocumento(doc2);
      papel(esp, 'escritor');
      const [l1] = cadeia(leo.k.aparelho, doc2, chave2, 1) as [Env];
      await enviar(leo.c, esp, [l1]);
      const fim2 = fimDe(ana.k.aparelho, chave2, 1, '', l1);
      await enviar(ana.c, esp, [fim2]);
      // o conteúdo sai com ele ainda escritor: a lápide espera por ele
      passarAsHoras(esp);
      await mudancas(ana.c, esp);
      expect(contar(esp, 'doc_envelopes', `t.doc = '${doc2}'`)).toBe(1);
      papel(esp, 'leitor');
      expect(await um(leo.c, esp, sobre('volta', leo.k.aparelho, chave2, 2, l1.id, fim2.id))).toEqual({ r: 'recusado', motivo: 'sem-permissao' });
      // o retrato do fim diz que o texto era dele, e o ciente entra; com ele a lápide sai
      const c2 = sobre('ciente', leo.k.aparelho, chave2, 2, l1.id, fim2.id);
      expect((await um(leo.c, esp, c2)).r).toBe('aceito');
      expect(contar(esp, 'doc_envelopes', `t.doc = '${doc2}'`)).toBe(0);
      // o que chega depois disso é dado por recebido e não fica guardado
      expect((await um(leo.c, esp, sobre('ciente', leo.k.aparelho, chave2, 3, c2.id, fim2.id))).r).toBe('repetido');
      expect(contar(esp, 'doc_envelopes', `t.doc = '${doc2}'`)).toBe(0);
    });

    it('o fim do espaço inteiro: só a dona, só os documentos dele; vale para todos, e o espaço some da lista no fim', async () => {
      const esp = novoEspaco();
      const outroEsp = novoEspaco();
      const reservado = docDoEspaco(esp);
      const chaveR = novaChaveDeDocumento(reservado);
      const [d1, d2, d3, alheio] = [novoDoc(), novoDoc(), novoDoc(), novoDoc()] as [string, string, string, string];
      const c1 = novaChaveDeDocumento(d1);
      const [a1] = cadeia(ana.k.aparelho, d1, c1, 1) as [Env];
      const [b1] = cadeia(ana.k.aparelho, d2, novaChaveDeDocumento(d2), 1) as [Env];
      await enviar(ana.c, esp, [a1, b1]);
      await enviar(ana.c, outroEsp, cadeia(ana.k.aparelho, alheio, novaChaveDeDocumento(alheio), 1));
      papel(esp, 'escritor');
      const doEspaco = (quem: Identidade, seq: number, anterior: string, docs: [string, Env[]][], c = chaveR) =>
        doCiclo(quem, c, seq, anterior, { tipo: 'fim', retrato: null, documentos: new Map([...docs].sort(([x], [y]) => (x < y ? -1 : 1)).map(([d, es]) => [d, viu(...es)])) });
      const certo: [string, Env[]][] = [[d1, [a1]], [d2, [b1]]];
      // o escritor não apaga o espaço; um documento de outro espaço não entra na lista; o reservado de outro espaço não vale aqui
      expect(await um(leo.c, esp, doEspaco(leo.k.aparelho, 1, '', certo))).toEqual({ r: 'recusado', motivo: 'sem-permissao' });
      expect(await um(ana.c, esp, doEspaco(ana.k.aparelho, 1, '', [...certo, [alheio, []]]))).toEqual({ r: 'recusado', motivo: 'sem-permissao' });
      expect(await um(ana.c, esp, doEspaco(ana.k.aparelho, 1, '', certo, novaChaveDeDocumento(docDoEspaco(outroEsp))))).toEqual({ r: 'recusado', motivo: 'formato' });
      expect((await ana.c.pedir('POST', 'docs/apagar', { espaco: esp, doc: reservado })).dados['erro']).toBe('dados');
      // o Leo escreve num documento que a Ana não viu; o citado que a nuvem não conhece pode
      const [l1] = cadeia(leo.k.aparelho, d3, novaChaveDeDocumento(d3), 1) as [Env];
      await enviar(leo.c, esp, [l1]);
      const fim = doEspaco(ana.k.aparelho, 1, '', [...certo, [novoDoc(), []]]);
      expect((await um(ana.c, esp, fim)).r).toBe('aceito');
      const daLista = async (c: Cliente) => ((await c.pedir('GET', 'docs/espacos')).dados['espacos'] as { espaco: string; fim?: unknown }[]).find((x) => x.espaco === esp);
      expect((await daLista(leo.c))?.fim).toEqual({ id: fim.id, definitivo: false });
      expect(await um(ana.c, esp, envelope({ aparelho: ana.k.aparelho, doc: d1, chave: c1, seq: 2, anterior: a1.id }))).toEqual({ r: 'recusado', motivo: 'fim', fim: fim.id });
      const outro = novoDoc();
      expect(await um(leo.c, esp, cadeia(leo.k.aparelho, outro, novaChaveDeDocumento(outro), 1)[0] as Env)).toEqual({ r: 'recusado', motivo: 'fim', fim: fim.id });
      // quem só vê um capítulo também recebe o fim da história
      papel(esp, 'escritor', 2);
      escoposDoLeo(esp, `'["cap:0123456789abcdef"]'`);
      expect(ids(await mudancas(leo.c, esp))).toContain(fim.id);
      papel(esp, 'escritor');
      passarAsHoras(esp);
      expect(await daLista(leo.c)).toMatchObject({ fim: { id: fim.id, definitivo: false } });
      expect((await mudancas(ana.c, esp)).definitivos).toEqual([{ doc: reservado, fim: fim.id }]);
      expect(await daLista(leo.c)).toMatchObject({ fim: { id: fim.id, definitivo: true } });
      expect(ids(await mudancas(ana.c, esp))).toEqual([l1.id, fim.id]);
      // o ciente do Leo no reservado: o órfão sai, a lápide também, e o espaço some da lista de todos
      expect((await um(leo.c, esp, sobre('ciente', leo.k.aparelho, chaveR, 1, '', fim.id))).r).toBe('aceito');
      expect(contar(esp, 'doc_envelopes')).toBe(0);
      expect(bytesDo(esp)).toBe(0);
      expect(await daLista(ana.c)).toBeUndefined();
      expect(await daLista(leo.c)).toBeUndefined();
      expect(await um(ana.c, esp, a1)).toEqual({ r: 'recusado', motivo: 'apagado' });
    });

    it('o fim grande sobe em pedaços (tipo fim) e desce como as atualizações grandes; com a cota cheia ainda dá para apagar', async () => {
      const esp = novoEspaco();
      const doc = novoDoc();
      const chave = novaChaveDeDocumento(doc);
      const [a1, a2] = cadeia(ana.k.aparelho, doc, chave, 2) as [Env, Env];
      await enviar(ana.c, esp, [a1]);
      const fim = fimDe(ana.k.aparelho, chave, 2, a1.id, a1);
      const subir = async (tipo: string) => {
        let r: Record<string, unknown> = {};
        for (let p = 0; p < 2; p++) r = (await ana.c.pedir('POST', 'docs/base', { espaco: esp, tipo, id: fim.id, parte: p, partes: 2, b: paraBase64url(p === 0 ? fim.bytes.subarray(0, 150) : fim.bytes.subarray(150)) })).dados;
        return r;
      };
      expect(await subir('atualizacao')).toMatchObject({ r: 'recusado', motivo: 'tipo' });
      const cota = Number(sql(`SELECT bytes FROM doc_espacos WHERE nome = '${esp}'`));
      sql(`UPDATE doc_espacos SET bytes = 200 * 1024 * 1024 WHERE nome = '${esp}'`);
      try {
        expect((await enviar(ana.c, esp, [a2])).dados['erro']).toBe('cota');
        expect(await subir('fim')).toMatchObject({ completa: true, r: 'aceito', id: fim.id });
      } finally {
        sql(`UPDATE doc_espacos SET bytes = ${cota + fim.bytes.length} WHERE nome = '${esp}'`);
      }
      expect(contar(esp, 'doc_base_pedacos', `t.id = '${fim.id}'`)).toBe(2);
      expect((await mudancas(ana.c, esp)).envelopes[1]).toMatchObject({ doc, id: fim.id, partes: 2 });
      // o retrato dos pedaços vale: o 1 é repetido, e outro aparelho não entra
      expect(await um(ana.c, esp, a1)).toMatchObject({ r: 'repetido' });
      expect((await um(ana.c, esp, sobre('volta', ana.k.aparelho, chave, 3, fim.id, fim.id))).r).toBe('aceito');
      expect((await um(ana.c, esp, envelope({ aparelho: ana.k.aparelho, doc, chave, seq: 5, anterior: a1.id }))).r).toBe('aceito');
    });

    it('o dia em que o aparelho apareceu (visto_em) anda uma vez por dia', async () => {
      const visto = () => sql(`SELECT visto_em FROM id_aparelhos WHERE endereco = '${ana.k.aparelho.endereco}'`);
      sql(`UPDATE id_aparelhos SET visto_em = '2026-01-02 03:04:05' WHERE endereco = '${ana.k.aparelho.endereco}'`);
      await ana.c.pedir('GET', 'docs/espacos');
      expect(visto()).toBe(sql('SELECT NOW()').slice(0, 10) + visto().slice(10));
      sql(`UPDATE id_aparelhos SET visto_em = CONCAT(SUBSTR(NOW(), 1, 10), ' 00:00:01') WHERE endereco = '${ana.k.aparelho.endereco}'`);
      await ana.c.pedir('GET', 'docs/espacos');
      expect(visto().slice(11)).toBe('00:00:01');
    });

    it('de ponta a ponta com o CicloDoEspaco: o conflito e o "Manter", as 48 h da nuvem, e o aparelho que volta depois da lápide', async () => {
      const c2 = novoCliente();
      await entrarComSenha(c2, 'ana-x4@exemplo.local', 'senha da Ana X4');
      const ap2 = novoAparelho().identidade;
      const cert2 = apresentarAparelho(ana.k.pessoa, ap2, 'Tablet da Ana');
      expect((await c2.pedir('POST', 'chaves/aparelhos', { certificado: cert2, prova: provarSessao(ap2, c2.desafio) })).dados['ok']).toBe(true);
      const { nome: esp, sal } = novoEspacoDaPessoa(ana.k.pessoa.endereco);
      const chaves = new Map<string, Chave>();
      const nota = () => {
        const d = novoDoc();
        chaves.set(d, novaChaveDeDocumento(d));
        return d;
      };
      const [n1, n2, n3] = [nota(), nota(), nota()] as [string, string, string];
      chaves.set(docDoEspaco(esp), novaChaveDeDocumento(docDoEspaco(esp)));
      const segredo = crypto.getRandomValues(new Uint8Array(32));
      const montar = async (c: Cliente, identidade: Identidade) => {
        const porteiro = new PorteiroSimples();
        porteiro.apresentar(ana.k.certificado);
        porteiro.apresentar(cert2);
        porteiro.definirPapel(ana.k.pessoa.endereco, 'dono');
        const armazem = new ArmazemMemoria();
        const chaveiroDe = (id: string) => {
          const k = new Chaveiro(id);
          const chave = chaves.get(id);
          if (chave) k.guardar(chave);
          return k;
        };
        const { doc: idDoIndice } = indiceDaPessoa(segredo, 'ciclo');
        const indice = new IndiceDoCiclo(await Documento.abrir({ id: idDoIndice, tipo: TIPO_DO_INDICE_DO_CICLO, armazem, identidade, chaveiro: chaveiroDaPessoa(idDoIndice, new Map([[1, segredo]])), porteiro, agrupar: 5 }));
        const abertos = new Map<string, Promise<Documento>>();
        const rede = { ligada: true };
        let ciclo!: CicloDoEspaco;
        let s: Sincronizador | null = null;
        const abrir = (id: string) => {
          let d = abertos.get(id);
          if (!d) {
            d = Documento.abrir({ id, tipo: 'nota', armazem, identidade, chaveiro: chaveiroDe(id), porteiro, agrupar: 5, ciclo }).then((x) => (s?.vigiar(x), x));
            abertos.set(id, d);
          }
          return d;
        };
        const documentos = async () => [n1, n2, n3];
        const naoDeve = () => Promise.reject(new Error('não era para copiar'));
        ciclo = await CicloDoEspaco.abrir({
          espaco: esp,
          app: 'teste',
          armazem,
          identidade,
          pessoa: ana.k.pessoa.endereco,
          dona: ana.k.pessoa.endereco,
          porteiro,
          chaveiroDe,
          abrir,
          documentos,
          indice,
          ganchos: { novoDocumento: naoDeve, aoResgatar: naoDeve, aoManterNovo: naoDeve, aoGuardarCopia: naoDeve },
          temNuvem: () => s?.temNuvem ?? false,
        });
        const ponte = new TransportePonte({ pedir: async (m, r, corpo) => (await c.pedir(m, r, corpo)).dados as never, eu: identidade.endereco, temConta: () => true, online: () => rede.ligada, acompanhado: 100, sozinho: 200, depoisDoErro: 200 });
        s = new Sincronizador({ armazem, abrir: (id) => (chaves.has(id) ? abrir(id) : Promise.resolve(null)), transportes: [ponte], ciclo: () => ciclo });
        await s.abrirEspaco(esp, documentos, sal);
        const texto = async (id: string) => (await abrir(id)).y.getText('t').toString();
        const escrever = async (id: string, t: string) => {
          const d = await abrir(id);
          d.mudar((y) => y.getText('t').insert(y.getText('t').length, t));
          await d.descarregar();
        };
        /** Os pedaços do documento guardados neste aparelho (nenhum depois de limpar). */
        const guardado = async (id: string) => (await armazem.pedacos(id)).length;
        const fechar = async () => {
          await s?.fechar();
          for (const d of abertos.values()) await (await d).fechar().catch(() => undefined);
          await ciclo.fechar();
          await indice.documento.fechar();
        };
        return { ciclo, ponte, rede, texto, escrever, guardado, fechar, sinc: s };
      };
      const espera = { timeout: 15_000, interval: 100 };
      const um = await montar(ana.c, ana.k.aparelho);
      const dois = await montar(c2, ap2);
      try {
        for (const n of [n1, n2, n3]) await um.escrever(n, 'Começo.');
        await vi.waitFor(async () => expect([await dois.texto(n1), await dois.texto(n2), await dois.texto(n3)]).toEqual(['Começo.', 'Começo.', 'Começo.']), espera);
        expect([um.sinc.temNuvem, dois.sinc.temNuvem]).toEqual([true, true]);

        // o tablet escreve sem internet enquanto o computador apaga: só o tablet pergunta, e "Manter" traz tudo de volta
        dois.rede.ligada = false;
        await dois.escrever(n1, ' Sem internet.');
        await um.ciclo.apagar([{ doc: n1, nome: 'Uma' }]);
        await vi.waitFor(() => expect(contar(esp, 'doc_fins', `t.doc = '${n1}'`)).toBe(1), espera);
        dois.rede.ligada = true;
        await vi.waitFor(() => expect(dois.ciclo.perguntas()).toMatchObject([{ doc: n1, tipo: 'conflito', manter: 'restaurar' }]), espera);
        expect(um.ciclo.perguntas()).toEqual([]);
        await dois.ciclo.responder(dois.ciclo.perguntas()[0]!, 'manter');
        await vi.waitFor(async () => expect([um.ciclo.acabou(n1), await um.texto(n1)]).toEqual([false, 'Começo. Sem internet.']), espera);
        expect(dois.ponte.progresso().naoSubiram).toBe(0);

        // os dois viram o fim: passadas as 48 h da nuvem, o conteúdo sai dos dois aparelhos e dela, com a lápide
        await um.ciclo.apagar([{ doc: n2, nome: 'Duas' }]);
        const cientes = (n: string) => contar(esp, 'doc_respostas', `t.doc = '${n}' AND t.tipo = 7`);
        await vi.waitFor(() => expect(cientes(n2)).toBe(1), espera);
        expect([um.ciclo.estado(n2).estado, dois.ciclo.estado(n2).estado]).toEqual(['lixeira', 'lixeira']);
        expect(await dois.guardado(n2)).toBeGreaterThan(0);

        // e o tablet, que já tinha dito que escondeu a terceira, fica sem internet até a lápide dela sair
        await um.ciclo.apagar([{ doc: n3, nome: 'Três' }]);
        await vi.waitFor(() => expect(cientes(n3)).toBe(1), espera);
        dois.rede.ligada = false;
        passarAsHoras(esp);
        await vi.waitFor(async () => expect([um.ciclo.estado(n2).estado, await um.guardado(n2), um.ciclo.estado(n3).estado]).toEqual(['definitivo', 0, 'definitivo']), espera);
        expect([contar(esp, 'doc_envelopes', `t.doc = '${n2}'`), contar(esp, 'doc_envelopes', `t.doc = '${n3}'`)]).toEqual([0, 0]);
        dois.rede.ligada = true;
        await vi.waitFor(async () => expect([dois.ciclo.estado(n2).estado, dois.ciclo.estado(n3).estado, await dois.guardado(n2), await dois.guardado(n3)]).toEqual(['definitivo', 'definitivo', 0, 0]), espera);
        // a nota restaurada continua inteira nos dois, e nada do que saiu voltou à nuvem
        expect([await um.texto(n1), await dois.texto(n1)]).toEqual(['Começo. Sem internet.', 'Começo. Sem internet.']);
        expect(contar(esp, 'doc_envelopes', `t.doc IN ('${n2}', '${n3}')`)).toBe(0);
        expect([um.ponte.progresso().naoSubiram, dois.ponte.progresso().naoSubiram]).toEqual([0, 0]);
      } finally {
        await um.fechar();
        await dois.fechar();
      }
    }, 90_000);
  });

  it('docs/enviar: aceito com o seq do servidor, repetido, e cada recusa com o motivo', async () => {
    const esp = novoEspaco();
    const doc = novoDoc();
    const chave = novaChaveDeDocumento(doc);
    const [e1, e2, e3] = cadeia(ana.k.aparelho, doc, chave, 3) as [Env, Env, Env];
    expect(resultados((await enviar(ana.c, esp, [e1, e3])).dados)).toEqual([
      { r: 'aceito', id: e1.id, seq: 1 },
      { r: 'aceito', id: e3.id, seq: 2 },
    ]);
    // o repetido diz o seq de antes; o buraco (o 2) entra depois
    expect(resultados((await enviar(ana.c, esp, [e1, e2])).dados)).toEqual([
      { r: 'repetido', id: e1.id, seq: 1 },
      { r: 'aceito', id: e2.id, seq: 3 },
    ]);
    // o mesmo lugar com outro conteúdo e um vizinho que não bate: bifurcação
    const outro2 = envelope({ aparelho: ana.k.aparelho, doc, chave, seq: 2, anterior: e1.id });
    const solto4 = envelope({ aparelho: ana.k.aparelho, doc, chave, seq: 4, anterior: e1.id });
    // um byte do cifrado mexido (a assinatura não fecha), o aparelho que ninguém apresentou, a presença e a base por aqui
    const mexido = e3.bytes.slice();
    mexido[mexido.length - 70]! ^= 1;
    const estranho = envelope({ aparelho: novoAparelho().identidade, doc, chave, seq: 1 });
    const pres = envelope({ aparelho: ana.k.aparelho, doc, chave, seq: 0, tipo: 'presenca' });
    const base = envelope({ aparelho: ana.k.aparelho, doc, chave, seq: 5, anterior: e3.id, tipo: 'base' });
    const lista = [...b64e([outro2, solto4, { bytes: mexido }, estranho, pres, base]), paraBase64url(new Uint8Array([1, 2, 3])), 'nao e base64!'];
    expect(resultados((await ana.c.pedir('POST', 'docs/enviar', { espaco: esp, envelopes: lista })).dados).map((x) => x.motivo)).toEqual([
      'bifurcacao',
      'bifurcacao',
      'assinatura',
      'desconhecido',
      'tipo',
      'tipo',
      'formato',
      'formato',
    ]);
    // maior que o pedaço do servidor: grande
    const pedaco = (await ana.c.pedir('GET', `docs/fronteira?espaco=${esp}`)).dados['pedaco'] as number;
    expect(pedaco).toBeGreaterThanOrEqual(64 * 1024);
    expect(resultados((await ana.c.pedir('POST', 'docs/enviar', { espaco: esp, envelopes: [paraBase64url(new Uint8Array(pedaco + 10))] })).dados)).toEqual([{ r: 'recusado', motivo: 'grande' }]);
  });

  it('o aparelho tirado ou revogado não manda mais; o que ele mandou antes fica', async () => {
    const b = novoCliente();
    await entrarComSenha(b, 'ana-x4@exemplo.local', 'senha da Ana X4');
    const ap = novoAparelho().identidade;
    const certificado = apresentarAparelho(ana.k.pessoa, ap, 'Celular velho da Ana');
    expect((await b.pedir('POST', 'chaves/aparelhos', { certificado, prova: provarSessao(ap, b.desafio) })).dados['ok']).toBe(true);
    const esp = novoEspaco();
    const doc = novoDoc();
    const [a1, a2] = cadeia(ap, doc, novaChaveDeDocumento(doc), 2) as [Env, Env];
    expect(resultados((await enviar(ana.c, esp, [a1])).dados)[0]?.r).toBe('aceito');
    sql(`UPDATE id_aparelhos SET tirado_em = NOW() WHERE endereco = '${ap.endereco}'`);
    expect(resultados((await enviar(ana.c, esp, [a2])).dados)[0]).toEqual({ r: 'recusado', motivo: 'revogado' });
    sql(`UPDATE id_aparelhos SET tirado_em = NULL, revogado_em = NOW() WHERE endereco = '${ap.endereco}'`);
    expect(resultados((await enviar(ana.c, esp, [a2])).dados)[0]).toEqual({ r: 'recusado', motivo: 'revogado' });
    const m = (await ana.c.pedir('GET', `docs/mudancas?espaco=${esp}`)).dados['envelopes'] as { b: string }[];
    expect(m.map((x) => x.b)).toEqual([paraBase64url(a1.bytes)]);
  });

  it('os papéis: o leitor não escreve, mas leva adiante o que outro membro assinou; a presença de qualquer membro', async () => {
    const esp = novoEspaco();
    const doc = novoDoc();
    const chave = novaChaveDeDocumento(doc);
    const [a1, a2] = cadeia(ana.k.aparelho, doc, chave, 2) as [Env, Env];
    expect(resultados((await enviar(ana.c, esp, [a1])).dados)[0]?.r).toBe('aceito');
    // a lista assinada dos membros vem com o compartilhar; aqui o teste põe o Leo como leitor direto no banco
    papelDoLeo(esp, 'leitor');
    const l1 = envelope({ aparelho: leo.k.aparelho, doc, chave, seq: 1 });
    expect(resultados((await enviar(leo.c, esp, [l1, a2])).dados).map((x) => (x.r === 'recusado' ? x.motivo : x.r))).toEqual(['sem-permissao', 'aceito']);
    expect(((await leo.c.pedir('GET', `docs/mudancas?espaco=${esp}`)).dados['envelopes'] as unknown[]).length).toBe(2);
    expect((await leo.c.pedir('POST', 'docs/base', { espaco: esp, id: a1.id, parte: 0, partes: 1, b: paraBase64url(a1.bytes) })).dados['erro']).toBe('sem-permissao');
    const p = envelope({ aparelho: leo.k.aparelho, doc, chave, seq: 0, tipo: 'presenca' });
    expect((await leo.c.pedir('POST', 'docs/presenca', { espaco: esp, envelope: paraBase64url(p.bytes) })).dados).toEqual({ ok: true, vale: 30 });
  });

  it('docs/mudancas: o cursor, a página e o "mais"; docs/fronteira: o que o servidor tem, com os buracos', async () => {
    const esp = novoEspaco();
    const doc = novoDoc();
    const es = cadeia(ana.k.aparelho, doc, novaChaveDeDocumento(doc), 5);
    await enviar(ana.c, esp, [es[0]!, es[1]!, es[3]!, es[4]!]);
    expect((await ana.c.pedir('GET', `docs/mudancas?espaco=${esp}&desde=0&limite=3`)).dados).toMatchObject({ cursor: 3, mais: true });
    const p2 = (await ana.c.pedir('GET', `docs/mudancas?espaco=${esp}&desde=3`)).dados;
    expect(p2).toMatchObject({ cursor: 4, mais: false });
    expect((p2['envelopes'] as { b: string }[]).map((x) => x.b)).toEqual([paraBase64url(es[4]!.bytes)]);
    expect((await ana.c.pedir('GET', `docs/mudancas?espaco=${esp}&desde=4`)).dados).toEqual({ ok: true, envelopes: [], cursor: 4, mais: false, bases: [], definitivos: [] });
    const f = (await ana.c.pedir('GET', `docs/fronteira?espaco=${esp}`)).dados;
    expect(f).toMatchObject({ cursor: 4, envelopes_por_pedido: 200, bytes_por_pedido: 4 * 1024 * 1024 });
    expect(f['docs']).toEqual([{ doc, aparelhos: [{ aparelho: ana.k.aparelho.endereco, ate: 5, n: 4, seqs: [1, 2, 4, 5] }], bases: [] }]);
    expect(resumoDoServidor(f as never).docs[doc]?.lacunas).toEqual([{ aparelho: ana.k.aparelho.endereco, de: 3, ate: 3 }]);
  });

  it('docs/base: em pedaços; conferida no último; a de antes sai; os pedaços voltam iguais', async () => {
    const esp = novoEspaco();
    const doc = novoDoc();
    const chave = novaChaveDeDocumento(doc);
    const [e1] = cadeia(ana.k.aparelho, doc, chave, 1) as [Env];
    await enviar(ana.c, esp, [e1]);
    const base = envelope({ aparelho: ana.k.aparelho, doc, chave, seq: 2, anterior: e1.id, tipo: 'base', tamanho: 3000 });
    const partes = [base.bytes.subarray(0, 1000), base.bytes.subarray(1000, 2000), base.bytes.subarray(2000)];
    const mandar = (p: number, b: Uint8Array) => ana.c.pedir('POST', 'docs/base', { espaco: esp, id: base.id, parte: p, partes: 3, b: paraBase64url(b) });
    expect((await mandar(2, partes[2]!)).dados).toEqual({ ok: true, completa: false });
    expect((await mandar(0, partes[0]!)).dados).toEqual({ ok: true, completa: false });
    expect((await mandar(1, partes[1]!)).dados).toEqual({ ok: true, completa: true, r: 'aceito', id: base.id });
    expect((await ana.c.pedir('GET', `docs/base?espaco=${esp}&doc=${doc}`)).dados).toEqual({ ok: true, bases: [{ id: base.id, aparelho: ana.k.aparelho.endereco, seq: 2, tamanho: base.bytes.length, partes: 3 }] });
    const volta: Uint8Array[] = [];
    for (let p = 0; p < 3; p++) volta.push(doBase64url((await ana.c.pedir('GET', `docs/base?espaco=${esp}&doc=${doc}&id=${base.id}&parte=${p}`)).dados['b'] as string)!);
    expect(Buffer.concat(volta).equals(Buffer.from(base.bytes))).toBe(true);
    expect((await ana.c.pedir('GET', `docs/base?espaco=${esp}&doc=${doc}&id=${base.id}&parte=3`)).dados['erro']).toBe('parte');
    expect((await ana.c.pedir('GET', `docs/base?espaco=${esp}&doc=${doc}&parte=0`)).dados['erro']).toBe('dados');
    // a fronteira conta a base na cadeia e diz qual é a base
    expect(((await ana.c.pedir('GET', `docs/fronteira?espaco=${esp}`)).dados['docs'] as unknown[])[0]).toEqual({
      doc,
      aparelhos: [{ aparelho: ana.k.aparelho.endereco, ate: 2, n: 2 }],
      bases: [expect.objectContaining({ id: base.id, seq: 2 })],
    });
    // uma base nova troca a de antes, e os pedaços da de antes saem
    const e3 = envelope({ aparelho: ana.k.aparelho, doc, chave, seq: 3, anterior: base.id });
    await enviar(ana.c, esp, [e3]);
    const base2 = envelope({ aparelho: ana.k.aparelho, doc, chave, seq: 4, anterior: e3.id, tipo: 'base' });
    expect((await ana.c.pedir('POST', 'docs/base', { espaco: esp, id: base2.id, parte: 0, partes: 1, b: paraBase64url(base2.bytes) })).dados).toMatchObject({ completa: true, r: 'aceito' });
    expect(((await ana.c.pedir('GET', `docs/base?espaco=${esp}&doc=${doc}`)).dados['bases'] as { id: string }[]).map((b) => b.id)).toEqual([base2.id]);
    // a base anda o cursor e aparece em docs/mudancas (os bytes vêm por docs/base)
    const m = (await ana.c.pedir('GET', `docs/mudancas?espaco=${esp}&desde=3`)).dados;
    expect(m).toMatchObject({ envelopes: [], cursor: 4, mais: false, bases: [{ doc, id: base2.id, aparelho: ana.k.aparelho.endereco, seq: 4, partes: 1 }] });
    expect(sql(`SELECT COUNT(*) FROM doc_base_pedacos WHERE id = '${base.id}'`)).toBe('0');
    // o id que não bate com o conteúdo (de uma base que não está guardada); uma atualização no lugar da base; a parte fora das partes
    const outra = envelope({ aparelho: ana.k.aparelho, doc, chave, seq: 5, anterior: base2.id, tipo: 'base' });
    expect((await ana.c.pedir('POST', 'docs/base', { espaco: esp, id: e3.id, parte: 0, partes: 1, b: paraBase64url(outra.bytes) })).dados).toMatchObject({ completa: true, r: 'recusado', motivo: 'formato' });
    const atu = envelope({ aparelho: ana.k.aparelho, doc, chave, seq: 5, anterior: base2.id });
    expect((await ana.c.pedir('POST', 'docs/base', { espaco: esp, id: atu.id, parte: 0, partes: 1, b: paraBase64url(atu.bytes) })).dados).toMatchObject({ r: 'recusado', motivo: 'tipo' });
    expect((await ana.c.pedir('POST', 'docs/base', { espaco: esp, id: atu.id, parte: 1, partes: 1, b: 'AA' })).dados['erro']).toBe('dados');
  });

  it('docs/presenca: vale 30 s; a de outro tipo não entra', async () => {
    const esp = novoEspaco();
    const doc = novoDoc();
    const chave = novaChaveDeDocumento(doc);
    const [e1] = cadeia(ana.k.aparelho, doc, chave, 1) as [Env];
    await enviar(ana.c, esp, [e1]);
    const p = envelope({ aparelho: ana.k.aparelho, doc, chave, seq: 0, tipo: 'presenca' });
    expect((await ana.c.pedir('POST', 'docs/presenca', { espaco: esp, envelope: paraBase64url(p.bytes) })).dados).toEqual({ ok: true, vale: 30 });
    expect((await ana.c.pedir('GET', `docs/presenca?espaco=${esp}`)).dados['presenca']).toEqual([{ doc, aparelho: ana.k.aparelho.endereco, b: paraBase64url(p.bytes) }]);
    expect((await ana.c.pedir('POST', 'docs/presenca', { espaco: esp, envelope: paraBase64url(e1.bytes) })).dados['erro']).toBe('tipo');
    sql('UPDATE doc_presenca SET expira_em = NOW() - INTERVAL 1 SECOND');
    expect((await ana.c.pedir('GET', `docs/presenca?espaco=${esp}`)).dados['presenca']).toEqual([]);
  });

  it('a cota do espaço', async () => {
    const esp = novoEspaco();
    const doc = novoDoc();
    const [e1, e2] = cadeia(ana.k.aparelho, doc, novaChaveDeDocumento(doc), 2) as [Env, Env];
    await enviar(ana.c, esp, [e1]);
    sql(`UPDATE doc_espacos SET bytes = 1000 * 1024 * 1024 WHERE nome = '${esp}'`);
    const r = await enviar(ana.c, esp, [e2]);
    expect(r.status).toBe(413);
    expect(r.dados['erro']).toBe('cota');
    // o espaço cheio de mentira contaria na cota da conta da Ana nos testes de depois
    sql(`UPDATE doc_espacos SET bytes = 0 WHERE nome = '${esp}'`);
  });

  it('A1: os espaços por conta, a cota da conta, o limite por hora e as bases que não terminam', async () => {
    const conta = contaDaAna();
    const doc = novoDoc();
    const chave = novaChaveDeDocumento(doc);
    const um = () => cadeia(ana.k.aparelho, doc, chave, 1);
    /** O primeiro envelope de um documento novo (cada documento tem a sua chave). */
    const outroDoc = () => {
      const d = novoDoc();
      return envelope({ aparelho: ana.k.aparelho, doc: d, chave: novaChaveDeDocumento(d), seq: 1 });
    };
    // 1000 espaços (X8, ponte 0.21.0: cada história do Writer é um espaço): o 1001º não nasce
    sql(`INSERT INTO doc_espacos (nome, dono_conta) SELECT CONCAT('lote-a1-', seq), ${conta} FROM seq_1_to_1000`);
    try {
      const r = await enviar(ana.c, novoEspaco(), um());
      expect(r.status).toBe(413);
      expect(r.dados).toMatchObject({ erro: 'espacos', maximo: 1000 });
    } finally {
      sql("DELETE FROM doc_espacos WHERE nome LIKE 'lote-a1-%'");
    }
    // a cota da conta (500 MB) soma os espaços dela: três de 150 MB e o quarto não cabe
    const esp = novoEspaco();
    expect(resultados((await enviar(ana.c, esp, um())).dados)[0]?.r).toBe('aceito');
    sql(`INSERT INTO doc_espacos (nome, dono_conta, bytes) SELECT CONCAT('lote-a1-', seq), ${conta}, 180 * 1024 * 1024 FROM seq_1_to_3`);
    try {
      const r = await enviar(ana.c, esp, [outroDoc()]);
      expect(r.status).toBe(413);
      expect(r.dados).toMatchObject({ erro: 'cota', de: 'conta', cota_mb: 500 });
    } finally {
      sql("DELETE FROM doc_espacos WHERE nome LIKE 'lote-a1-%'");
    }
    // o que passa de 256 MB numa hora espera
    sql(`REPLACE INTO doc_uso (conta_id, hora, bytes) VALUES (${conta}, CONCAT(SUBSTR(NOW(), 1, 13), ':00:00'), 300 * 1024 * 1024)`);
    try {
      const r = await enviar(ana.c, esp, [outroDoc()]);
      expect(r.status).toBe(429);
      expect(r.dados['erro']).toBe('devagar');
      expect(r.dados['segundos']).toBeGreaterThan(0);
    } finally {
      sql(`DELETE FROM doc_uso WHERE conta_id = ${conta}`);
    }
    // as bases em trânsito: no máximo 2 por conta; a que termina abre lugar; as de mais de um dia saem
    const docB = novoDoc();
    const chaveB = novaChaveDeDocumento(docB);
    const bases = [3000, 3001, 3002].map((t) => envelope({ aparelho: ana.k.aparelho, doc: docB, chave: chaveB, seq: 1, tipo: 'base', tamanho: t }));
    const [b1, b2, b3] = bases as [Env, Env, Env];
    const metade = (x: Env, parte: number) => ana.c.pedir('POST', 'docs/base', { espaco: esp, id: x.id, parte, partes: 2, b: paraBase64url(parte === 0 ? x.bytes.subarray(0, 1500) : x.bytes.subarray(1500)) });
    expect((await metade(b1, 0)).dados).toEqual({ ok: true, completa: false });
    expect((await metade(b2, 0)).dados).toEqual({ ok: true, completa: false });
    const r3 = await metade(b3, 0);
    expect(r3.status).toBe(413);
    expect(r3.dados).toMatchObject({ erro: 'cota', de: 'transito' });
    expect((await metade(b1, 1)).dados).toMatchObject({ completa: true, r: 'aceito' });
    expect((await metade(b3, 0)).dados).toEqual({ ok: true, completa: false });
    sql(`UPDATE doc_base_pedacos SET criado_em = NOW() - INTERVAL 2 DAY WHERE id IN ('${b2.id}', '${b3.id}')`);
    await ana.c.pedir('GET', `docs/fronteira?espaco=${esp}`);
    expect(sql(`SELECT COUNT(*) FROM doc_base_pedacos WHERE id IN ('${b2.id}', '${b3.id}')`)).toBe('0');
    expect(sql(`SELECT COUNT(*) FROM doc_base_pedacos WHERE id = '${b1.id}'`)).toBe('2');
  });

  it('A2: uma base por aparelho; o pedaço de uma base guardada não muda; a base do aparelho tirado sai', async () => {
    const b = novoCliente();
    limparLimites();
    await entrarComSenha(b, 'ana-x4@exemplo.local', 'senha da Ana X4');
    const ap = novoAparelho().identidade;
    expect((await b.pedir('POST', 'chaves/aparelhos', { certificado: apresentarAparelho(ana.k.pessoa, ap, 'Celular da Ana'), prova: provarSessao(ap, b.desafio) })).dados['ok']).toBe(true);
    const esp = novoEspaco();
    const doc = novoDoc();
    const chave = novaChaveDeDocumento(doc);
    const subir = (x: Env, bytes = x.bytes) => ana.c.pedir('POST', 'docs/base', { espaco: esp, id: x.id, parte: 0, partes: 1, b: paraBase64url(bytes) });
    const ids = async () => ((await ana.c.pedir('GET', `docs/base?espaco=${esp}&doc=${doc}`)).dados['bases'] as { id: string }[]).map((x) => x.id);
    // o notebook e o celular, cada um com a sua base: as duas ficam
    const doNote = envelope({ aparelho: ana.k.aparelho, doc, chave, seq: 1, tipo: 'base', tamanho: 2000 });
    const doCelular = envelope({ aparelho: ap, doc, chave, seq: 1, tipo: 'base', tamanho: 2000 });
    expect((await subir(doNote)).dados).toMatchObject({ completa: true, r: 'aceito' });
    expect((await subir(doCelular)).dados).toMatchObject({ completa: true, r: 'aceito' });
    expect(await ids()).toEqual([doNote.id, doCelular.id]);
    // a base nova do notebook tira só a dele; a fronteira não conta mais a que saiu
    const doNote2 = envelope({ aparelho: ana.k.aparelho, doc, chave, seq: 2, anterior: doNote.id, tipo: 'base' });
    expect((await subir(doNote2)).dados).toMatchObject({ completa: true, r: 'aceito' });
    expect(await ids()).toEqual([doCelular.id, doNote2.id]);
    expect(sql(`SELECT COUNT(*) FROM doc_base_pedacos WHERE id = '${doNote.id}'`)).toBe('0');
    const f = ((await ana.c.pedir('GET', `docs/fronteira?espaco=${esp}`)).dados['docs'] as { aparelhos: unknown[]; bases: unknown[] }[])[0]!;
    expect(f.aparelhos).toEqual(expect.arrayContaining([{ aparelho: ana.k.aparelho.endereco, ate: 2, n: 1, seqs: [2] }, { aparelho: ap.endereco, ate: 1, n: 1 }]));
    expect(f.bases).toHaveLength(2);
    // o pedaço trocado de uma base guardada é recusado, o igual é repetido, e ela continua baixando igual
    const outro = envelope({ aparelho: ap, doc, chave, seq: 5, anterior: doCelular.id, tipo: 'base' });
    expect((await subir(doCelular, outro.bytes)).dados).toMatchObject({ completa: true, r: 'recusado', motivo: 'formato' });
    expect((await subir(doCelular)).dados).toMatchObject({ completa: true, r: 'repetido' });
    const volta = (await ana.c.pedir('GET', `docs/base?espaco=${esp}&doc=${doc}&id=${doCelular.id}&parte=0`)).dados['b'];
    expect(volta).toBe(paraBase64url(doCelular.bytes));
    // o celular tirado: a base dele deixa de valer
    sql(`UPDATE id_aparelhos SET tirado_em = NOW() WHERE endereco = '${ap.endereco}'`);
    expect(await ids()).toEqual([doNote2.id]);
    expect((await ana.c.pedir('GET', `docs/base?espaco=${esp}&doc=${doc}&id=${doCelular.id}&parte=0`)).dados['erro']).toBe('parte');
  });

  it('X13-7, docs/podar: saem só as mudanças do próprio aparelho que a base dele cobre; a fronteira as conta como presentes; nada volta', async () => {
    limparLimites();
    const b = novoCliente();
    await entrarComSenha(b, 'ana-x4@exemplo.local', 'senha da Ana X4');
    const ap = novoAparelho().identidade;
    expect((await b.pedir('POST', 'chaves/aparelhos', { certificado: apresentarAparelho(ana.k.pessoa, ap, 'Tablet da Ana'), prova: provarSessao(ap, b.desafio) })).dados['ok']).toBe(true);
    const esp = novoEspaco();
    const doc = novoDoc();
    const chave = novaChaveDeDocumento(doc);
    const eu = ana.k.aparelho;
    const subir = (x: Env, mais: Record<string, unknown> = {}) => ana.c.pedir('POST', 'docs/base', { espaco: esp, id: x.id, parte: 0, partes: 1, b: paraBase64url(x.bytes), ...mais });
    const podar = async (base: string, sai: unknown, c = ana.c, d = doc) => (await c.pedir('POST', 'docs/podar', { espaco: esp, doc: d, base, sai })).dados;
    const guardados = () => sql(`SELECT GROUP_CONCAT(aseq) FROM doc_envelopes WHERE doc = '${doc}' AND aparelho = '${eu.endereco}'`);
    const bytes = () => Number(sql(`SELECT bytes FROM doc_espacos WHERE nome = '${esp}'`));
    const fronteira = async (c = ana.c) => (await c.pedir('GET', `docs/fronteira?espaco=${esp}`)).dados as { docs: { doc: string; aparelhos: { aparelho: string }[]; bases: { id: string }[] }[]; poda: unknown };
    const minha = async () => (await fronteira()).docs.find((d) => d.doc === doc)?.aparelhos.find((a) => a.aparelho === eu.endereco);

    const es = cadeia(eu, doc, chave, 5);
    // a 3 chega em pedaços, como a mudança grande
    expect(resultados((await enviar(ana.c, esp, [es[0]!, es[1]!])).dados).map((x) => x.r)).toEqual(['aceito', 'aceito']);
    expect((await subir(es[2]!, { tipo: 'atualizacao' })).dados).toMatchObject({ r: 'aceito' });
    expect(resultados((await enviar(ana.c, esp, [es[4]!])).dados)[0]?.r).toBe('aceito');
    const doTablet = envelope({ aparelho: ap, doc, chave, seq: 1 });
    expect(resultados((await enviar(ana.c, esp, [doTablet])).dados)[0]?.r).toBe('aceito');
    const base = envelope({ aparelho: eu, doc, chave, seq: 6, anterior: es[4]!.id, tipo: 'base' });
    expect((await subir(base)).dados).toMatchObject({ r: 'aceito' });
    expect((await fronteira()).poda).toBe(1);

    // a 4 não está aqui: um pedido que não diz que a base a cobre é recusado, e nada sai
    expect((await podar(base.id, [[1, 3]]))['erro']).toBe('falta');
    // o pedido errado; a base que não é a de agora; o outro aparelho da mesma pessoa não poda por este
    for (const sai of [[], 'x', [[0, 2]], [[3, 1]], [[1, 6]], [[1, 2], [3, 4]], [[1, 2, 3]], [[1.5, 2]], Array.from({ length: 1001 }, (_, i) => [2 * i + 1, 2 * i + 1])]) expect((await podar(base.id, sai))['erro']).toBe('dados');
    expect((await podar(es[0]!.id, [[1, 5]]))['erro']).toBe('base');
    expect((await podar(base.id, [[1, 5]], b))['erro']).toBe('base');
    expect((await ana.c.pedir('POST', 'docs/podar', { espaco: esp, doc, base: base.id, sai: [[1, 5]] }, true)).dados['erro']).toBe('csrf');
    // quem não é membro recebe a mesma resposta de um espaço que não existe
    expect((await podar(base.id, [[1, 5]], leo.c))['erro']).toBe('espaco');
    expect(guardados()).toBe('1,2,3,5');

    // a 2 fica (o app deixa de fora as adoções e o ciclo): o resto sai, com os pedaços, e a cota volta
    const antes = bytes();
    expect(await podar(base.id, [[1, 1], [3, 5]])).toEqual({ ok: true, podou: 5 });
    expect(guardados()).toBe('2');
    expect(antes - bytes()).toBe(es[0]!.bytes.length + es[2]!.bytes.length + es[4]!.bytes.length);
    expect(sql(`SELECT COUNT(*) FROM doc_base_pedacos WHERE id = '${es[2]!.id}'`)).toBe('0');
    expect(sql(`SELECT COUNT(*) FROM doc_envelopes WHERE id = '${doTablet.id}'`)).toBe('1');
    // a fronteira conta tudo até a base, e a troca do app não vê buraco nenhum
    expect(await minha()).toEqual({ aparelho: eu.endereco, ate: 6, n: 6, podou: 5 });
    expect(resumoDoServidor((await fronteira()) as never).docs[doc]?.lacunas).toEqual([]);
    // quem começa do zero recebe o que ficou e o nome da base
    const m = (await b.pedir('GET', `docs/mudancas?espaco=${esp}&desde=0`)).dados;
    expect((m['envelopes'] as unknown[]).length).toBe(2);
    expect(m['bases']).toEqual([expect.objectContaining({ id: base.id, seq: 6 })]);
    // o aparelho atrasado que manda de novo o que saiu: `repetido`, e não volta a ocupar lugar
    expect(resultados((await enviar(b, esp, [es[0]!, es[3]!])).dados)).toEqual([{ r: 'repetido', id: es[0]!.id }, { r: 'repetido', id: es[3]!.id }]);
    expect(guardados()).toBe('2');
    // o mesmo pedido de novo não muda nada
    expect(await podar(base.id, [[1, 1], [3, 5]])).toEqual({ ok: true, podou: 5 });

    // a cadeia segue; com um buraco depois da base, os números listados são só os de cima
    const e7 = envelope({ aparelho: eu, doc, chave, seq: 7, anterior: base.id });
    const e8 = envelope({ aparelho: eu, doc, chave, seq: 8, anterior: e7.id });
    expect(resultados((await enviar(ana.c, esp, [e8])).dados)[0]?.r).toBe('aceito');
    expect(await minha()).toEqual({ aparelho: eu.endereco, ate: 8, n: 7, podou: 5, seqs: [6, 8] });
    expect(resumoDoServidor((await fronteira()) as never).docs[doc]?.lacunas).toEqual([{ aparelho: eu.endereco, de: 7, ate: 7 }]);
    expect(resultados((await enviar(ana.c, esp, [e7])).dados)[0]?.r).toBe('aceito');
    // a base seguinte herda a poda da anterior, antes de pedir a dela
    const base2 = envelope({ aparelho: eu, doc, chave, seq: 9, anterior: e8.id, tipo: 'base' });
    expect((await subir(base2)).dados).toMatchObject({ r: 'aceito' });
    expect(await minha()).toEqual({ aparelho: eu.endereco, ate: 9, n: 8, podou: 5, seqs: [7, 8, 9] });
    expect(await podar(base2.id, [[1, 1], [3, 8]])).toEqual({ ok: true, podou: 8 });
    expect(await minha()).toEqual({ aparelho: eu.endereco, ate: 9, n: 9, podou: 8 });
    expect(guardados()).toBe('2');

    // na lixeira e depois dela, não: a decisão do ciclo olha os envelopes
    expect((await ana.c.pedir('POST', 'docs/apagar', { espaco: esp, doc })).dados['ok']).toBe(true);
    expect((await podar(base2.id, [[1, 1], [3, 8]]))['erro']).toBe('fim');
  });

  it('X13-7: o escritor poda a dele, e a base que podou segue servida depois que ele sai do espaço; a do aparelho tirado, não', async () => {
    const esp = novoEspaco();
    const doc = novoDoc();
    const chave = novaChaveDeDocumento(doc);
    expect(resultados((await enviar(ana.c, esp, cadeia(ana.k.aparelho, doc, chave, 1))).dados)[0]?.r).toBe('aceito');
    papelDoLeo(esp, 'escritor');
    const es = cadeia(leo.k.aparelho, doc, chave, 3);
    expect(resultados((await enviar(leo.c, esp, es)).dados).map((x) => x.r)).toEqual(['aceito', 'aceito', 'aceito']);
    const base = envelope({ aparelho: leo.k.aparelho, doc, chave, seq: 4, anterior: es[2]!.id, tipo: 'base' });
    expect((await leo.c.pedir('POST', 'docs/base', { espaco: esp, id: base.id, parte: 0, partes: 1, b: paraBase64url(base.bytes) })).dados).toMatchObject({ r: 'aceito' });
    const bases = async () => ((await ana.c.pedir('GET', `docs/base?espaco=${esp}&doc=${doc}`)).dados['bases'] as { id: string }[]).map((x) => x.id);
    const sair = () => sql(`DELETE FROM doc_membros WHERE conta_id = ${contaDe('leo-x4@exemplo.local')} AND espaco_id = (SELECT id FROM doc_espacos WHERE nome = '${esp}')`);
    // antes da poda, a base de quem saiu não faz falta: as mudanças dele estão aqui
    sair();
    expect(await bases()).toEqual([]);
    papelDoLeo(esp, 'escritor');
    expect((await leo.c.pedir('POST', 'docs/podar', { espaco: esp, doc, base: base.id, sai: [[1, 3]] })).dados).toEqual({ ok: true, podou: 3 });
    sair();
    expect(await bases()).toEqual([base.id]);
    expect((await ana.c.pedir('GET', `docs/base?espaco=${esp}&doc=${doc}&id=${base.id}&parte=0`)).dados['b']).toBe(paraBase64url(base.bytes));
    const f = (await ana.c.pedir('GET', `docs/fronteira?espaco=${esp}`)).dados['docs'] as { aparelhos: unknown[] }[];
    expect(f[0]?.aparelhos).toContainEqual({ aparelho: leo.k.aparelho.endereco, ate: 4, n: 4, podou: 3 });
    sql(`UPDATE id_aparelhos SET tirado_em = NOW() WHERE endereco = '${leo.k.aparelho.endereco}'`);
    expect(await bases()).toEqual([]);
    sql(`UPDATE id_aparelhos SET tirado_em = NULL WHERE endereco = '${leo.k.aparelho.endereco}'`);
  });

  it('A3, M6 e B3: o salto do seq, o teto de documentos do espaço e a presença em até 10 documentos', async () => {
    const esp = novoEspaco();
    const doc = novoDoc();
    const chave = novaChaveDeDocumento(doc);
    const [e1] = cadeia(ana.k.aparelho, doc, chave, 1) as [Env];
    expect(resultados((await enviar(ana.c, esp, [e1])).dados)[0]?.r).toBe('aceito');
    const longe = (seq: number) => envelope({ aparelho: ana.k.aparelho, doc, chave, seq, anterior: e1.id });
    expect(resultados((await enviar(ana.c, esp, [longe(4294967295), longe(2 ** 24 + 2), longe(2 ** 24 + 1)])).dados).map((x) => x.motivo ?? x.r)).toEqual(['seq', 'seq', 'aceito']);
    // 5000 documentos no espaço: um documento novo não entra; o que já existe continua
    sql(`INSERT INTO doc_envelopes (espaco_id, seq, doc, aparelho, aseq, id, anterior, tamanho, bytes) SELECT e.id, 1000000 + s.seq, CONCAT('lote-', s.seq), '${'0'.repeat(32)}', 1, '${'A'.repeat(43)}', '', 0, X'' FROM doc_espacos e, seq_1_to_4999 s WHERE e.nome = '${esp}'`);
    const novo = novoDoc();
    expect(resultados((await enviar(ana.c, esp, cadeia(ana.k.aparelho, novo, novaChaveDeDocumento(novo), 1))).dados)[0]).toEqual({ r: 'recusado', motivo: 'documentos' });
    expect(resultados((await enviar(ana.c, esp, [longe(3)])).dados)[0]?.r).toBe('aceito');
    // a presença: 10 documentos por aparelho; o 11º espera
    const avisar = (d: string) => ana.c.pedir('POST', 'docs/presenca', { espaco: esp, envelope: paraBase64url(envelope({ aparelho: ana.k.aparelho, doc: d, chave: d === doc ? chave : novaChaveDeDocumento(d), seq: 0, tipo: 'presenca' }).bytes) });
    for (let i = 0; i < 10; i++) expect((await avisar(novoDoc())).dados['ok']).toBe(true);
    const r = await avisar(novoDoc());
    expect(r.status).toBe(429);
    expect(r.dados).toMatchObject({ erro: 'muitos', maximo: 10 });
    expect((await avisar(doc)).dados['ok']).toBe(false);
  });

  it('M1: o nome do espaço vem da pessoa e do sal; outra conta não o toma antes (espaco-alheio)', async () => {
    const { nome, sal } = novoEspacoDaPessoa(ana.k.pessoa.endereco);
    expect(nome).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(nomeDoEspaco(ana.k.pessoa.endereco, sal)).toBe(nome);
    expect(nomeDoEspaco(leo.k.pessoa.endereco, sal)).not.toBe(nome);
    expect(nomeDoEspaco(ana.k.pessoa.endereco, 'curto')).toBeNull();
    const doc = novoDoc();
    const chave = novaChaveDeDocumento(doc);
    const [e1] = cadeia(ana.k.aparelho, doc, chave, 1) as [Env];
    const [l1] = cadeia(leo.k.aparelho, doc, chave, 1) as [Env];
    const mandar = (c: Cliente, corpo: Record<string, unknown>, e: Env) => c.pedir('POST', 'docs/enviar', { espaco: nome, envelopes: b64e([e]), ...corpo });
    // o Leo viu o nome (no pendrive, no fio) e tenta criá-lo antes: sem o sal, com um sal qualquer ou com o da Ana
    for (const corpo of [{}, { sal: null }, { sal: 'AAAAAAAAAAAAAAAAAAAAAA' }, { sal }]) {
      const r = await mandar(leo.c, corpo, l1);
      expect(r.status).toBe(403);
      expect(r.dados).toEqual({ ok: false, erro: 'espaco-alheio' });
    }
    expect((await leo.c.pedir('POST', 'docs/base', { espaco: nome, sal, id: l1.id, parte: 0, partes: 1, b: paraBase64url(l1.bytes) })).dados['erro']).toBe('espaco-alheio');
    // nem a Ana cria sem o sal certo
    expect((await mandar(ana.c, { sal: paraBase64url(new Uint8Array(16)) }, e1)).dados['erro']).toBe('espaco-alheio');
    expect((await mandar(ana.c, { sal: sal.slice(0, 21) }, e1)).dados['erro']).toBe('espaco-alheio');
    expect(sql(`SELECT COUNT(*) FROM doc_espacos WHERE nome = '${nome}'`)).toBe('0');
    // com o sal certo, nasce; depois disso o sal não é mais pedido (e o Leo continua de fora)
    expect(resultados((await mandar(ana.c, { sal }, e1)).dados)[0]?.r).toBe('aceito');
    expect(resultados((await mandar(ana.c, {}, e1)).dados)[0]?.r).toBe('repetido');
    expect((await mandar(leo.c, { sal }, l1)).dados['erro']).toBe('espaco-alheio');
    expect((await leo.c.pedir('GET', `docs/fronteira?espaco=${nome}`)).dados).toEqual({ ok: false, erro: 'espaco' });
    // a base também faz nascer, com o sal
    const outro = novoEspacoDaPessoa(ana.k.pessoa.endereco);
    const base = envelope({ aparelho: ana.k.aparelho, doc, chave, seq: 1, tipo: 'base' });
    const subir = (corpo: Record<string, unknown>) => ana.c.pedir('POST', 'docs/base', { espaco: outro.nome, id: base.id, parte: 0, partes: 1, b: paraBase64url(base.bytes), ...corpo });
    expect((await subir({})).dados['erro']).toBe('espaco-alheio');
    expect((await subir({ sal: outro.sal })).dados).toMatchObject({ ok: true, completa: true, r: 'aceito' });
  });

  it('M6: a docs/fronteira em páginas por documento (depois=, mais), os números numa consulta só, e o app pede a seguinte', async () => {
    const esp = novoEspaco();
    const doc = novoDoc();
    const chave = novaChaveDeDocumento(doc);
    expect(resultados((await enviar(ana.c, esp, cadeia(ana.k.aparelho, doc, chave, 1))).dados)[0]?.r).toBe('aceito');
    // 449 documentos a mais, cada um com um buraco (o 1 e o 3 de um aparelho; falta o 2)
    const ap = 'f'.repeat(32);
    sql(`INSERT INTO doc_envelopes (espaco_id, seq, doc, aparelho, aseq, id, anterior, tamanho, bytes) SELECT e.id, 1000 + s.seq * 2 + k.seq, CONCAT('m6-', SUBSTR(CONCAT('000', s.seq), -4)), '${ap}', k.seq * 2 - 1, '${'A'.repeat(43)}', '', 0, X'' FROM doc_espacos e, seq_1_to_449 s, seq_1_to_2 k WHERE e.nome = '${esp}'`);
    const pagina = async (depois = '') => (await ana.c.pedir('GET', `docs/fronteira?espaco=${esp}${depois ? `&depois=${depois}` : ''}`)).dados;
    type Pagina = { docs: { doc: string; aparelhos: { aparelho: string; ate: number; n: number; seqs?: number[] }[] }[]; mais: boolean; depois: string };
    const p1 = (await pagina()) as unknown as Pagina;
    // em ordem de bytes: o documento da Ana ("019c…") vem antes dos "m6-…"
    expect(p1.docs).toHaveLength(200);
    expect(p1).toMatchObject({ mais: true, depois: 'm6-0199' });
    expect(p1.docs[0]?.doc).toBe(doc);
    expect(p1.docs[1]).toEqual({ doc: 'm6-0001', aparelhos: [{ aparelho: ap, ate: 3, n: 2, seqs: [1, 3] }], bases: [] });
    const p2 = (await pagina(p1.depois)) as unknown as Pagina;
    expect(p2.docs[0]?.doc).toBe('m6-0200');
    expect(p2).toMatchObject({ mais: true, depois: 'm6-0399' });
    const p3 = (await pagina(p2.depois)) as unknown as Pagina;
    expect(p3.docs.map((d) => d.doc)).toEqual(Array.from({ length: 50 }, (_, i) => `m6-${String(400 + i).padStart(4, '0')}`));
    expect(p3).toMatchObject({ mais: false });
    expect((await pagina(p3.depois)) as unknown as Pagina).toMatchObject({ docs: [], mais: false, depois: '' });
    expect((await ana.c.pedir('GET', `docs/fronteira?espaco=${esp}&depois=${encodeURIComponent('não vale')}`)).dados['erro']).toBe('dados');
    // muitos números listados fecham a página antes: 12 documentos com 2000 números cada (do 2 ao 2001, falta o 1)
    const esp2 = novoEspaco();
    expect(resultados((await enviar(ana.c, esp2, cadeia(ana.k.aparelho, doc, chave, 1))).dados)[0]?.r).toBe('aceito');
    sql(`INSERT INTO doc_envelopes (espaco_id, seq, doc, aparelho, aseq, id, anterior, tamanho, bytes) SELECT e.id, 10000 + s.seq * 3000 + k.seq, CONCAT('m6s-', SUBSTR(CONCAT('0', s.seq), -2)), '${ap}', k.seq + 1, '${'A'.repeat(43)}', '', 0, X'' FROM doc_espacos e, seq_1_to_12 s, seq_1_to_2000 k WHERE e.nome = '${esp2}'`);
    const q1 = (await ana.c.pedir('GET', `docs/fronteira?espaco=${esp2}`)).dados as unknown as Pagina;
    // os números passam de 20 000 no 11º: a página fecha nele
    expect(q1.docs.map((d) => d.doc)).toEqual([doc, ...Array.from({ length: 11 }, (_, i) => `m6s-${String(i + 1).padStart(2, '0')}`)]);
    expect(q1).toMatchObject({ mais: true, depois: 'm6s-11' });
    expect(q1.docs[11]?.aparelhos[0]?.seqs).toEqual(Array.from({ length: 2000 }, (_, i) => i + 2));
    // o caminho "ponte" pede as páginas até o fim e só então vê o que falta lá
    const rotas: string[] = [];
    const ponte = new TransportePonte({
      pedir: async (m, r, corpo) => {
        rotas.push(r);
        return (await ana.c.pedir(m, r, corpo)).dados as never;
      },
      eu: ana.k.aparelho.endereco,
      temConta: () => true,
      acompanhado: 60_000,
      sozinho: 60_000,
    });
    const vistos: string[] = [];
    const fonte = {
      resumo: async () => ({ v: 1 as const, docs: {} }),
      documentos: async () => [],
      faltaNoOutro: async (_e: string, outro: { docs: Record<string, unknown> }) => {
        vistos.push(...Object.keys(outro.docs));
        return [];
      },
      fazerBase: async () => null,
    };
    try {
      await ponte.abrir(esp, fonte as never);
      await vi.waitFor(() => expect(vistos).toHaveLength(450), { timeout: 10_000, interval: 50 });
    } finally {
      await ponte.fechar();
    }
    expect(rotas.filter((r) => r.startsWith('docs/fronteira'))).toEqual([`docs/fronteira?espaco=${esp}`, `docs/fronteira?espaco=${esp}&depois=m6-0199`, `docs/fronteira?espaco=${esp}&depois=m6-0399`]);
  });

  it('o caminho "ponte" de ponta a ponta: dois aparelhos da Ana se encontram pela nuvem, também com a mudança grande', async () => {
    // o segundo aparelho da Ana: outra sessão, apresentado pela pessoa
    const c2 = novoCliente();
    await entrarComSenha(c2, 'ana-x4@exemplo.local', 'senha da Ana X4');
    const ap2 = novoAparelho().identidade;
    const cert2 = apresentarAparelho(ana.k.pessoa, ap2, 'Celular da Ana');
    expect((await c2.pedir('POST', 'chaves/aparelhos', { certificado: cert2, prova: provarSessao(ap2, c2.desafio) })).dados['ok']).toBe(true);
    // o espaço fica fora da lista dos testes: quem manda o sal é o caminho "ponte" (R2e M1)
    const { nome: esp, sal } = novoEspacoDaPessoa(ana.k.pessoa.endereco);
    const doc = novoDoc();
    const chave = novaChaveDeDocumento(doc);
    const montar = async (c: Cliente, identidade: Identidade) => {
      const porteiro = new PorteiroSimples();
      porteiro.apresentar(ana.k.certificado);
      porteiro.apresentar(cert2);
      porteiro.definirPapel(ana.k.pessoa.endereco, 'dono');
      const armazem = new ArmazemMemoria();
      const chaveiro = new Chaveiro(doc);
      chaveiro.guardar(chave);
      const d = await Documento.abrir({ id: doc, tipo: 'nota', armazem, identidade, chaveiro, porteiro, agrupar: 5 });
      const ponte = new TransportePonte({ pedir: async (m, r, corpo) => (await c.pedir(m, r, corpo)).dados as never, eu: identidade.endereco, temConta: () => true, acompanhado: 100, sozinho: 300 });
      const s = new Sincronizador({ armazem, abrir: async (id) => (id === doc ? d : null), transportes: [ponte] });
      s.vigiar(d);
      await s.abrirEspaco(esp, async () => [doc], sal);
      return { d, s, ponte };
    };
    const texto = (d: Documento) => d.y.getText('t').toString();
    const um = await montar(ana.c, ana.k.aparelho);
    um.d.mudar((y) => y.getText('t').insert(0, 'Escrito no notebook. '));
    await um.d.descarregar();
    const dois = await montar(c2, ap2);
    try {
      await vi.waitFor(() => expect(texto(dois.d)).toBe('Escrito no notebook. '), { timeout: 10_000, interval: 100 });
      expect(dois.ponte.capacidade()).toEqual({ disponivel: true, porque: 'ligado' });
      dois.d.mudar((y) => y.getText('t').insert(y.getText('t').length, 'E no celular.'));
      await dois.d.descarregar();
      await vi.waitFor(() => expect(texto(um.d)).toBe('Escrito no notebook. E no celular.'), { timeout: 10_000, interval: 100 });
      // a presença do outro chega pela nuvem
      dois.d.presenca.definir({ cursor: 4 });
      await vi.waitFor(() => expect(um.d.presenca.outros().length).toBe(1), { timeout: 15_000, interval: 100 });
      // uma mudança maior que o pedaço do servidor vai como base, em pedaços, e chega inteira
      const pedaco = (await ana.c.pedir('GET', `docs/fronteira?espaco=${esp}`)).dados['pedaco'] as number;
      const grande = textoAleatorio(pedaco);
      um.d.mudar((y) => y.getText('t').insert(0, grande));
      await um.d.descarregar();
      await vi.waitFor(() => expect(texto(dois.d).length).toBe(grande.length + 'Escrito no notebook. E no celular.'.length), { timeout: 30_000, interval: 200 });
      expect(sql(`SELECT COUNT(*) FROM doc_bases b JOIN doc_espacos e ON e.id = b.espaco_id WHERE e.nome = '${esp}'`)).toBe('1');
    } finally {
      await um.s.fechar();
      await dois.s.fechar();
      await um.d.fechar();
      await dois.d.fechar();
    }
  }, 60_000);

  it('X13-7, de ponta a ponta: o aparelho que ficou meses sem internet e o que chega agora montam tudo depois da poda', { timeout: 90_000 }, async () => {
    const entrar = async (nome: string) => {
      const c = novoCliente();
      await entrarComSenha(c, 'ana-x4@exemplo.local', 'senha da Ana X4');
      const ap = novoAparelho().identidade;
      const cert = apresentarAparelho(ana.k.pessoa, ap, nome);
      expect((await c.pedir('POST', 'chaves/aparelhos', { certificado: cert, prova: provarSessao(ap, c.desafio) })).dados['ok']).toBe(true);
      return { c, ap, cert };
    };
    const velho = await entrar('Notebook velho');
    const novo = await entrar('Aparelho novo');
    const { nome: esp, sal } = novoEspacoDaPessoa(ana.k.pessoa.endereco);
    const doc = novoDoc();
    const chave = novaChaveDeDocumento(doc);
    const vivos: Array<() => Promise<void>> = [];
    const montar = async (c: Cliente, identidade: Identidade) => {
      const porteiro = new PorteiroSimples();
      for (const x of [ana.k.certificado, velho.cert, novo.cert]) porteiro.apresentar(x);
      porteiro.definirPapel(ana.k.pessoa.endereco, 'dono');
      const armazem = new ArmazemMemoria();
      const chaveiro = new Chaveiro(doc);
      chaveiro.guardar(chave);
      const d = await Documento.abrir({ id: doc, tipo: 'nota', armazem, identidade, chaveiro, porteiro, agrupar: 5 });
      let conectado = true;
      const ponte = new TransportePonte({ pedir: async (m, r, corpo) => (await c.pedir(m, r, corpo)).dados as never, eu: identidade.endereco, temConta: () => true, online: () => conectado, acompanhado: 100, sozinho: 200 });
      const s = new Sincronizador({ armazem, abrir: async (id) => (id === doc ? d : null), transportes: [ponte], mudancasPorBase: 10 });
      s.vigiar(d);
      await s.abrirEspaco(esp, async () => [doc], sal);
      vivos.push(async () => {
        await s.fechar();
        await d.fechar();
      });
      return {
        d,
        ponte,
        rede: async (sim: boolean) => {
          conectado = sim;
          ponte.acordar();
          await vi.waitFor(() => expect(ponte.capacidade().disponivel).toBe(sim), { timeout: 10_000, interval: 50 });
        },
      };
    };
    const texto = (d: Documento) => d.y.getText('t').toString();
    const escrever = async (d: Documento, t: string) => {
      d.mudar((y) => y.getText('t').insert(y.getText('t').length, t));
      await d.descarregar();
    };
    const guardadosDe = (aparelho: string) => Number(sql(`SELECT COUNT(*) FROM doc_envelopes v JOIN doc_espacos e ON e.id = v.espaco_id WHERE e.nome = '${esp}' AND v.aparelho = '${aparelho}'`));
    try {
      const a = await montar(ana.c, ana.k.aparelho);
      const v = await montar(velho.c, velho.ap);
      await escrever(a.d, '[a primeira linha]');
      await vi.waitFor(() => expect(texto(v.d)).toBe('[a primeira linha]'), { timeout: 10_000, interval: 100 });
      // o espaço nasceu depois da primeira troca do A: ele só sabe que o servidor poda na seguinte
      await a.rede(false);
      await escrever(a.d, '[a segunda]');
      await a.rede(true);
      await vi.waitFor(() => expect(a.ponte.sabePodar()).toBe(true), { timeout: 5_000, interval: 50 });
      await vi.waitFor(() => expect(texto(v.d)).toContain('[a segunda]'), { timeout: 10_000, interval: 100 });
      // o velho sai do ar e escreve sozinho; a dona escreve muito, e as mudanças dela são podadas mais de uma vez
      await v.rede(false);
      await escrever(v.d, '[escrito sem internet]');
      for (let i = 0; i < 45; i++) await escrever(a.d, `[${i}]`);
      await vi.waitFor(
        () => {
          expect(Number(sql(`SELECT MAX(b.podou) FROM doc_bases b JOIN doc_espacos e ON e.id = b.espaco_id WHERE e.nome = '${esp}'`))).toBeGreaterThan(30);
          expect(guardadosDe(ana.k.aparelho.endereco)).toBeLessThan(20);
        },
        { timeout: 15_000, interval: 200 },
      );
      // quem chega agora só tem a base e o que veio depois dela
      const n = await montar(novo.c, novo.ap);
      await vi.waitFor(() => expect(texto(n.d)).toBe(texto(a.d)), { timeout: 15_000, interval: 100 });
      expect(texto(n.d)).toContain('[44]');
      // o velho volta: recebe tudo, e o que ele escreveu sozinho chega aos dois
      await v.rede(true);
      await vi.waitFor(
        () => {
          for (const x of [a, v, n]) for (const parte of ['[a primeira linha]', '[a segunda]', '[escrito sem internet]', ...Array.from({ length: 45 }, (_, i) => `[${i}]`)]) expect(texto(x.d).split(parte)).toHaveLength(2);
          expect(texto(v.d)).toBe(texto(a.d));
          expect(texto(n.d)).toBe(texto(a.d));
        },
        { timeout: 20_000, interval: 200 },
      );
    } finally {
      for (const f of vivos) await f();
    }
  });

  it('RA-1/M3 (0.23.0): a atualização grande do escritor sobe em pedaços por docs/base (tipo atualizacao), desce sem "b" e sai com o documento', async () => {
    const esp = novoEspaco();
    const doc = novoDoc();
    const chave = novaChaveDeDocumento(doc);
    const [a1] = cadeia(ana.k.aparelho, doc, chave, 1) as [Env];
    expect(resultados((await enviar(ana.c, esp, [a1])).dados)[0]?.r).toBe('aceito');
    // a lista assinada vem com o compartilhar; aqui o teste muda o papel do Leo direto no banco (e diz que a lista é a `v: 1`: sem versão, só o dono passa, RA-1/B2)
    const papel = (p: string) => papelDoLeo(esp, p);
    papel('escritor');
    /** Os pedaços de 1000 bytes de um envelope, como o app manda. */
    const pedacos = (x: Env) => Array.from({ length: Math.ceil(x.bytes.length / 1000) }, (_, i) => x.bytes.subarray(i * 1000, (i + 1) * 1000));
    const subir = async (c: Cliente, x: Env, corpo: Record<string, unknown> = { tipo: 'atualizacao' }) => {
      const ps = pedacos(x);
      let r: Record<string, unknown> = {};
      for (let p = 0; p < ps.length; p++) r = (await c.pedir('POST', 'docs/base', { espaco: esp, id: x.id, parte: p, partes: ps.length, b: paraBase64url(ps[p]!), ...corpo })).dados;
      return r;
    };
    const pecas = (id: string) => sql(`SELECT COUNT(*) FROM doc_base_pedacos WHERE id = '${id}'`);
    const bytesDoEspaco = () => Number(sql(`SELECT bytes FROM doc_espacos WHERE nome = '${esp}'`));
    const g1 = envelope({ aparelho: leo.k.aparelho, doc, chave, seq: 1, tamanho: 3000 });
    expect(pedacos(g1).length).toBeGreaterThan(1);
    // sem tipo é uma base, e o envelope é uma atualização; um tipo que não existe
    expect(await subir(leo.c, g1, {})).toMatchObject({ r: 'recusado', motivo: 'tipo' });
    expect((await subir(leo.c, g1, { tipo: 'presenca' }))['erro']).toBe('dados');
    // com tipo atualizacao: no último pedaço, a conferência de uma atualização; aceita, com o seq do servidor
    expect(await subir(leo.c, g1)).toEqual({ ok: true, completa: true, r: 'aceito', id: g1.id, seq: 2 });
    // guardada em doc_envelopes, com os bytes vazios e as partes; não é base; a cota do espaço conta o tamanho
    expect(sql(`SELECT CONCAT(partes, ' ', LENGTH(bytes), ' ', tamanho) FROM doc_envelopes WHERE id = '${g1.id}'`)).toBe(`${pedacos(g1).length} 0 ${g1.bytes.length}`);
    expect((await ana.c.pedir('GET', `docs/base?espaco=${esp}&doc=${doc}`)).dados).toEqual({ ok: true, bases: [] });
    expect(bytesDoEspaco()).toBe(a1.bytes.length + g1.bytes.length);
    // desce: docs/mudancas a lista sem "b" (o app de antes a pula); os pedaços voltam iguais pelo docs/base
    expect((await ana.c.pedir('GET', `docs/mudancas?espaco=${esp}&desde=1`)).dados).toEqual({
      ok: true,
      envelopes: [{ seq: 2, doc, id: g1.id, aparelho: leo.k.aparelho.endereco, aseq: 1, tamanho: g1.bytes.length, partes: pedacos(g1).length }],
      cursor: 2,
      mais: false,
      bases: [],
      definitivos: [],
    });
    const volta: Uint8Array[] = [];
    for (let p = 0; p < pedacos(g1).length; p++) volta.push(doBase64url((await ana.c.pedir('GET', `docs/base?espaco=${esp}&doc=${doc}&id=${g1.id}&parte=${p}`)).dados['b'] as string)!);
    expect(Buffer.concat(volta).equals(Buffer.from(g1.bytes))).toBe(true);
    expect((await ana.c.pedir('GET', `docs/base?espaco=${esp}&doc=${novoDoc()}&id=${g1.id}&parte=0`)).dados['erro']).toBe('parte');
    // a fronteira a conta na cadeia do aparelho
    const f = ((await ana.c.pedir('GET', `docs/fronteira?espaco=${esp}`)).dados['docs'] as { aparelhos: unknown[]; bases: unknown[] }[])[0]!;
    expect(f.aparelhos).toContainEqual({ aparelho: leo.k.aparelho.endereco, ate: 1, n: 1 });
    expect(f.bases).toEqual([]);
    // mandada de novo: repetida já no primeiro pedaço (o pedaço guardado não muda)
    expect((await leo.c.pedir('POST', 'docs/base', { espaco: esp, tipo: 'atualizacao', id: g1.id, parte: 0, partes: pedacos(g1).length, b: paraBase64url(pedacos(g1)[0]!) })).dados).toEqual({ ok: true, completa: true, r: 'repetido', id: g1.id });
    // a faxina não apaga os pedaços dela, e a guardada não conta nas que estão chegando (no máximo 2 por conta)
    sql(`UPDATE doc_base_pedacos SET criado_em = NOW() - INTERVAL 2 DAY WHERE id = '${g1.id}'`);
    await ana.c.pedir('GET', `docs/fronteira?espaco=${esp}`);
    expect(pecas(g1.id)).toBe(String(pedacos(g1).length));
    const g2 = envelope({ aparelho: leo.k.aparelho, doc, chave, seq: 2, anterior: g1.id, tamanho: 3000 });
    const g3 = envelope({ aparelho: leo.k.aparelho, doc, chave, seq: 3, anterior: g2.id, tamanho: 3000 });
    const primeiro = (x: Env) => leo.c.pedir('POST', 'docs/base', { espaco: esp, tipo: 'atualizacao', id: x.id, parte: 0, partes: pedacos(x).length, b: paraBase64url(pedacos(x)[0]!) });
    expect((await primeiro(g2)).dados).toEqual({ ok: true, completa: false });
    expect((await primeiro(g3)).dados).toEqual({ ok: true, completa: false });
    expect((await subir(leo.c, g2))['r']).toBe('aceito');
    expect((await subir(leo.c, g3))['r']).toBe('aceito');
    // a pequena, guardada inteira pelo docs/enviar, mandada de novo em pedaços: repetida, e os pedaços não ficam
    const p4 = envelope({ aparelho: leo.k.aparelho, doc, chave, seq: 4, anterior: g3.id, tamanho: 1500 });
    expect(resultados((await enviar(leo.c, esp, [p4])).dados)[0]?.r).toBe('aceito');
    expect(await subir(leo.c, p4)).toMatchObject({ completa: true, r: 'repetido', id: p4.id });
    expect(pecas(p4.id)).toBe('0');
    // o tipo tem de ser o do envelope: uma base pedida como atualização é recusada, e os pedaços dela saem
    const base = envelope({ aparelho: leo.k.aparelho, doc, chave, seq: 4, anterior: g3.id, tipo: 'base', tamanho: 1500 });
    expect(await subir(leo.c, base)).toMatchObject({ completa: true, r: 'recusado', motivo: 'tipo' });
    expect(pecas(base.id)).toBe('0');
    // o comentador: só nos documentos de comentários (c.*)
    papel('comentador');
    const g4 = envelope({ aparelho: leo.k.aparelho, doc, chave, seq: 4, anterior: g3.id, tamanho: 3000 });
    expect(await subir(leo.c, g4)).toMatchObject({ completa: true, r: 'recusado', motivo: 'sem-permissao' });
    expect(pecas(g4.id)).toBe('0');
    const docC = `c.${doc}`;
    const gc = envelope({ aparelho: leo.k.aparelho, doc: docC, chave: novaChaveDeDocumento(docC), seq: 1, tamanho: 3000 });
    expect(await subir(leo.c, gc)).toMatchObject({ completa: true, r: 'aceito', id: gc.id });
    // o leitor: sem-permissao já no primeiro pedaço
    papel('leitor');
    expect((await subir(leo.c, g4))['erro']).toBe('sem-permissao');
    // apagar o documento leva, 48 h depois, os pedaços das atualizações grandes dele (as do outro documento ficam) e devolve a cota
    expect((await ana.c.pedir('POST', 'docs/apagar', { espaco: esp, doc })).dados).toEqual({ ok: true });
    passarAsHoras(esp);
    await ana.c.pedir('GET', `docs/fronteira?espaco=${esp}`);
    expect(sql(`SELECT COUNT(*) FROM doc_base_pedacos WHERE id IN ('${g1.id}', '${g2.id}', '${g3.id}')`)).toBe('0');
    expect(pecas(gc.id)).toBe(String(pedacos(gc).length));
    expect(bytesDoEspaco()).toBe(gc.bytes.length);
  });

  it('RA-1/M3 de ponta a ponta: o escritor cola um texto maior que o pedaço, e a dona recebe; nenhuma base; nada fica parado', async () => {
    const { nome: esp, sal } = novoEspacoDaPessoa(ana.k.pessoa.endereco);
    const doc = novoDoc();
    const chave = novaChaveDeDocumento(doc);
    const montar = async (c: Cliente, identidade: Identidade) => {
      const porteiro = new PorteiroSimples();
      porteiro.apresentar(ana.k.certificado);
      porteiro.apresentar(leo.k.certificado);
      porteiro.definirPapel(ana.k.pessoa.endereco, 'dono');
      porteiro.definirPapel(leo.k.pessoa.endereco, 'escritor');
      const armazem = new ArmazemMemoria();
      const chaveiro = new Chaveiro(doc);
      chaveiro.guardar(chave);
      const d = await Documento.abrir({ id: doc, tipo: 'nota', armazem, identidade, chaveiro, porteiro, agrupar: 5 });
      const ponte = new TransportePonte({ pedir: async (m, r, corpo) => (await c.pedir(m, r, corpo)).dados as never, eu: identidade.endereco, temConta: () => true, acompanhado: 100, sozinho: 300 });
      const s = new Sincronizador({ armazem, abrir: async (id) => (id === doc ? d : null), transportes: [ponte] });
      s.vigiar(d);
      await s.abrirEspaco(esp, async () => [doc], sal);
      return { d, s, ponte };
    };
    const texto = (d: Documento) => d.y.getText('t').toString();
    const dona = await montar(ana.c, ana.k.aparelho);
    dona.d.mudar((y) => y.getText('t').insert(0, 'Da dona. '));
    await dona.d.descarregar();
    await vi.waitFor(() => expect(sql(`SELECT COUNT(*) FROM doc_envelopes v JOIN doc_espacos e ON e.id = v.espaco_id WHERE e.nome = '${esp}'`)).toBe('1'), { timeout: 10_000, interval: 100 });
    papelDoLeo(esp, 'escritor');
    const escritor = await montar(leo.c, leo.k.aparelho);
    try {
      await vi.waitFor(() => expect(texto(escritor.d)).toBe('Da dona. '), { timeout: 10_000, interval: 100 });
      expect(escritor.d.podeFazerBase).toBe(false);
      // colar um capítulo inteiro de uma vez: maior que o pedaço do servidor
      const pedaco = (await leo.c.pedir('GET', `docs/fronteira?espaco=${esp}`)).dados['pedaco'] as number;
      const grande = textoAleatorio(pedaco);
      escritor.d.mudar((y) => y.getText('t').insert(y.getText('t').length, grande));
      await escritor.d.descarregar();
      // e uma pequena depois dela, da mesma cadeia: só entra na dona depois da grande
      escritor.d.mudar((y) => y.getText('t').insert(y.getText('t').length, ' Fim.'));
      await escritor.d.descarregar();
      await vi.waitFor(() => expect(texto(dona.d)).toBe(`Da dona. ${grande} Fim.`), { timeout: 30_000, interval: 200 });
      const doLeo = (tabela: string, onde = '') =>
        sql(`SELECT COUNT(*) FROM ${tabela} t JOIN doc_espacos e ON e.id = t.espaco_id WHERE e.nome = '${esp}' AND t.aparelho = '${leo.k.aparelho.endereco}'${onde}`);
      expect(doLeo('doc_envelopes', ' AND t.partes > 0')).toBe('1');
      expect(doLeo('doc_bases')).toBe('0');
      expect(escritor.ponte.progresso().naoSubiram).toBe(0);
    } finally {
      await dona.s.fechar();
      await escritor.s.fechar();
      await dona.d.fechar();
      await escritor.d.fechar();
    }
  }, 60_000);
}
