// SPDX-License-Identifier: MPL-2.0
/**
 * A bateria comum da lista de membros, dos convites e dos capítulos escondidos (os blocos X6b, X9-1 e B7; não é um arquivo de
 * teste): os mesmos pedidos e as mesmas respostas na ponte PHP e no Servidor Ekfrase. Usa as contas do `prepararDocumentos`.
 */
import {
  apresentarAparelho,
  chaveDeCaixa,
  chaveDoDono,
  declararCaixa,
  doBase64url,
  epocaSeguinte,
  identidadeDaSemente,
  novaChaveDeDocumento,
  novaPessoa as pessoaNova,
  novoAparelho,
  paraBase64url,
  publicasParaJson,
  type ParametrosDaSenha,
} from '@ekfrase/identidade';
import {
  chaveDeEscopoDoDono,
  chaveDoDocNoEscopo,
  docNoMarco,
  entregarEpoca,
  entregarEscopo,
  entregarEscopoParaMim,
  entregarParaMim,
  idDaEntrada,
  lerEnvelope,
  lerRegistro,
  LINHAS_NO_MARCO,
  montarEntrada,
  montarEntradaComArvore,
  montarEntradaV2,
  montarEnvelope,
  montarMarco,
  novoSegredoDeConvite,
  provaDe,
  SEQ_NO_MARCO,
  sortearChaveDeEscopo,
  type CamposDaEntrada,
  type ClaroDoCiclo,
  type EntradaDeMembros,
  type Envelope,
  type Papel,
} from '@ekfrase/sincronia';
import { novoEspaco as novoEspacoDaPessoa, TransportePonte } from '@ekfrase/transporte';
import { beforeAll, describe, expect, it } from 'vitest';
import { fazerChaves, type Chaves, type Cliente } from './apoio-protocolo.ts';
import type { ApoioDosDocumentos } from './bateria-documentos.ts';

type Chave = ReturnType<typeof novaChaveDeDocumento>;
const b64 = paraBase64url;

export function bateriaDosMembros(apoio: ApoioDosDocumentos): void {
  const { sql, sais, novoEspaco, novoDoc, envelope, cadeia, resultados, enviar, ana, leo, novaPessoa } = apoio;
  const quem = (p: { k: Chaves }) => ({ identidade: p.k.aparelho, certificado: p.k.certificado });
  const ultimo = async (c: Cliente, esp: string) => {
    const r = await c.pedir('GET', `docs/membros?espaco=${esp}`);
    const reg = r.dados['registro'] as EntradaDeMembros[];
    const e = reg.at(-1);
    return e ? { n: e.n, id: idDaEntrada(e) } : null;
  };
  const mandar = (c: Cliente, espaco: string, entrada: unknown) => c.pedir('POST', 'docs/membros', { espaco, entrada });
  const erroDe = (r: { dados: Record<string, unknown> }) => r.dados['erro'] ?? 'ok';

  describe('X6b: a lista de membros e o convite por link (docs/membros, docs/convite)', () => {
    let caio: { c: Cliente; k: Chaves };
    beforeAll(async () => {
      caio = await novaPessoa('Caio X6b', 'caio-x6b@exemplo.local', 'senha do Caio X6b');
    }, 60_000);
    it('o dono compartilha, convida por link; quem entra escreve (editor) ou só lê (leitor); quem sai não manda mais', async () => {
      const esp = novoEspaco();
      const sal = sais.get(esp) as string;
      const doc = novoDoc();
      const k0 = novaChaveDeDocumento(doc);
      expect(resultados((await enviar(ana.c, esp, cadeia(ana.k.aparelho, doc, k0, 1))).dados)[0]?.r).toBe('aceito');
      // sem lista ainda: só a Ana; o Leo não vê nada
      expect((await ana.c.pedir('GET', `docs/membros?espaco=${esp}`)).dados).toMatchObject({ ok: true, registro: [], papel: 'dono' });
      expect((await leo.c.pedir('GET', `docs/membros?espaco=${esp}`)).dados).toEqual({ ok: false, erro: 'espaco' });
      const dono = montarEntrada(quem(ana), esp, null, 'dono', { pessoa: publicasParaJson(ana.k.pessoa.publicas), papel: 'dono', sal, epoca: 0 });
      expect((await mandar(ana.c, esp, dono)).dados).toMatchObject({ ok: true, n: 1, id: idDaEntrada(dono) });
      expect(erroDe(await ana.c.pedir('POST', 'docs/membros', { espaco: esp, entrada: dono }, true))).toBe('csrf');
      // o Leo não manda na lista da Ana; a Ana não assina com o aparelho do Leo
      const peloLeo = montarEntrada(quem(leo), esp, await ultimo(ana.c, esp), 'convite', { papel: 'editor', codigo: novoSegredoDeConvite().codigo, ate: Date.now() + 60_000 });
      expect(erroDe(await mandar(leo.c, esp, peloLeo))).toBe('quem');
      expect(erroDe(await mandar(ana.c, esp, peloLeo))).toBe('aparelho');

      // o convite do Leo (editor)
      const c1 = novoSegredoDeConvite();
      const conv = montarEntrada(quem(ana), esp, await ultimo(ana.c, esp), 'convite', { papel: 'editor', codigo: c1.codigo, ate: Date.now() + 60_000 });
      expect((await mandar(ana.c, esp, conv)).dados['ok']).toBe(true);
      expect(erroDe(await mandar(ana.c, esp, conv))).toBe('ordem');
      expect((await leo.c.pedir('POST', 'docs/convite', { espaco: esp, n: conv.n, segredo: b64(new Uint8Array(32)) })).dados).toEqual({ ok: false, erro: 'convite' });
      const visto = await leo.c.pedir('POST', 'docs/convite', { espaco: esp, n: conv.n, segredo: b64(c1.segredo) });
      expect(visto.dados).toMatchObject({ ok: true, ultimo: { n: 2, id: idDaEntrada(conv) }, nome: 'Ana X4', membro: null });
      expect((visto.dados['dono'] as EntradaDeMembros).sal).toBe(sal);
      const leoG1 = chaveDeCaixa(leo.k.semente, 1);
      const aceita = montarEntrada(quem(leo), esp, visto.dados['ultimo'] as { n: number; id: string }, 'aceita', {
        pessoa: publicasParaJson(leo.k.pessoa.publicas),
        papel: 'editor',
        alvo: conv.n,
        segredo: b64(c1.segredo),
        chaves: [entregarParaMim(k0, leo.k.pessoa.endereco, 1, leoG1.publica)],
      });
      expect((await mandar(leo.c, esp, aceita)).dados['ok']).toBe(true);
      expect((await leo.c.pedir('GET', 'docs/espacos')).dados['espacos']).toContainEqual(expect.objectContaining({ espaco: esp, papel: 'editor' }));
      // o link usado não serve a mais ninguém
      expect((await caio.c.pedir('POST', 'docs/convite', { espaco: esp, n: conv.n, segredo: b64(c1.segredo) })).dados['erro']).toBe('convite');
      const deNovo = montarEntrada(quem(caio), esp, await ultimo(ana.c, esp), 'aceita', { pessoa: publicasParaJson(caio.k.pessoa.publicas), papel: 'editor', alvo: conv.n, segredo: b64(c1.segredo) });
      expect(erroDe(await mandar(caio.c, esp, deNovo))).toBe('regra');
      // o Leo escreve no espaço da Ana (o editor)
      const doLeo = cadeia(leo.k.aparelho, doc, k0, 2);
      expect(resultados((await enviar(leo.c, esp, doLeo)).dados).map((x) => x.r)).toEqual(['aceito', 'aceito']);

      // o Caio entra como leitor: lê, não escreve
      const c2 = novoSegredoDeConvite();
      const conv2 = montarEntrada(quem(ana), esp, await ultimo(ana.c, esp), 'convite', { papel: 'leitor', codigo: c2.codigo, ate: Date.now() + 60_000 });
      expect((await mandar(ana.c, esp, conv2)).dados['ok']).toBe(true);
      const v2 = await caio.c.pedir('POST', 'docs/convite', { espaco: esp, n: conv2.n, segredo: b64(c2.segredo) });
      const aceita2 = montarEntrada(quem(caio), esp, v2.dados['ultimo'] as { n: number; id: string }, 'aceita', { pessoa: publicasParaJson(caio.k.pessoa.publicas), papel: 'leitor', alvo: conv2.n, segredo: b64(c2.segredo) });
      expect((await mandar(caio.c, esp, aceita2)).dados['ok']).toBe(true);
      expect(resultados((await enviar(caio.c, esp, cadeia(caio.k.aparelho, doc, k0, 1))).dados)[0]).toEqual({ r: 'recusado', motivo: 'sem-permissao' });
      expect(((await caio.c.pedir('GET', `docs/mudancas?espaco=${esp}`)).dados['envelopes'] as unknown[]).length).toBe(3);
      // a presença do leitor vale
      const pres = envelope({ aparelho: caio.k.aparelho, doc, chave: k0, seq: 0, tipo: 'presenca' });
      expect((await caio.c.pedir('POST', 'docs/presenca', { espaco: esp, envelope: b64(pres.bytes) })).dados['ok']).toBe(true);

      // o que um membro lê: a lista confere no app, os aparelhos e as declarações das três pessoas
      const lista = (await leo.c.pedir('GET', `docs/membros?espaco=${esp}`)).dados;
      const lido = lerRegistro(esp, lista['registro'] as unknown[]);
      expect(lido.ok).toBe(true);
      if (!lido.ok || !lido.estado) throw new Error('lista');
      expect([...lido.estado.membros.keys()].sort()).toEqual([leo.k.pessoa.endereco, caio.k.pessoa.endereco].sort());
      expect(lista['papel']).toBe('editor');
      expect((lista['declaracoes'] as unknown[]).length).toBe(3);
      expect(Object.keys(lista['nomes'] as object).sort()).toEqual([ana.k.pessoa.endereco, leo.k.pessoa.endereco, caio.k.pessoa.endereco].sort());
      const enderecos = (lista['aparelhos'] as { certificado: { aparelho: { assinar: string } } }[]).length;
      expect(enderecos).toBeGreaterThanOrEqual(3);

      // a Ana muda o Leo para leitor e de volta
      const leoPub = publicasParaJson(leo.k.pessoa.publicas);
      expect((await mandar(ana.c, esp, montarEntrada(quem(ana), esp, await ultimo(ana.c, esp), 'papel', { pessoa: leoPub, papel: 'leitor' }))).dados['ok']).toBe(true);
      expect(resultados((await enviar(leo.c, esp, [envelope({ aparelho: leo.k.aparelho, doc, chave: k0, seq: 3, anterior: doLeo[1]!.id })])).dados)[0]?.motivo).toBe('sem-permissao');
      expect((await mandar(ana.c, esp, montarEntrada(quem(ana), esp, await ultimo(ana.c, esp), 'papel', { pessoa: leoPub, papel: 'editor' }))).dados['ok']).toBe(true);

      // a Ana tira o Leo: época nova, entregue só ao Caio; o Leo não lê nem manda mais
      const anaG1 = chaveDeCaixa(ana.k.semente, 1);
      const nova = epocaSeguinte(0, 1) as number;
      const chaveNova = chaveDoDono(anaG1.segredo, doc, nova);
      const sai = montarEntrada(quem(ana), esp, await ultimo(ana.c, esp), 'sai', { pessoa: leoPub, epoca: nova, chaves: [entregarEpoca(chaveNova, declararCaixa(caio.k.semente, 1))!] });
      expect((await mandar(ana.c, esp, sai)).dados['ok']).toBe(true);
      // quem não é mais membro: o espaço não é dele (espaco-alheio, como quem nunca foi), e o envelope do Leo que a Ana
      // levasse (do pendrive) é de um aparelho que o espaço não conhece mais
      expect((await enviar(leo.c, esp, [envelope({ aparelho: leo.k.aparelho, doc, chave: k0, seq: 3, anterior: doLeo[1]!.id })])).dados['erro']).toBe('espaco-alheio');
      expect(resultados((await enviar(ana.c, esp, [envelope({ aparelho: leo.k.aparelho, doc, chave: k0, seq: 3, anterior: doLeo[1]!.id })])).dados)[0]).toEqual({ r: 'recusado', motivo: 'desconhecido' });
      expect((await leo.c.pedir('GET', `docs/membros?espaco=${esp}`)).dados).toEqual({ ok: false, erro: 'espaco' });
      expect((await leo.c.pedir('GET', `docs/mudancas?espaco=${esp}`)).dados['erro']).toBe('espaco');
      // o que o Leo escreveu antes continua lá
      expect(((await ana.c.pedir('GET', `docs/mudancas?espaco=${esp}`)).dados['envelopes'] as unknown[]).length).toBe(3);
      // tirar de novo quem já saiu, ou a época que não cresce
      expect(erroDe(await mandar(ana.c, esp, montarEntrada(quem(ana), esp, await ultimo(ana.c, esp), 'epoca', { epoca: nova })))).toBe('regra');
      expect(lerRegistro(esp, (await ana.c.pedir('GET', `docs/membros?espaco=${esp}`)).dados['registro'] as unknown[])).toMatchObject({ ok: true });
      // apagar o espaço leva a lista junto
      expect((await ana.c.pedir('POST', 'docs/apagar', { espaco: esp })).dados['ok']).toBe(true);
      expect(sql(`SELECT COUNT(*) FROM doc_registro r LEFT JOIN doc_espacos s ON s.id = r.espaco_id WHERE s.id IS NULL`)).toBe('0');
    }, 120_000);

    it('o convite vencido e o cancelado não entram; a entrada mexida não passa', async () => {
      const esp = novoEspaco();
      const sal = sais.get(esp) as string;
      const doc = novoDoc();
      expect(resultados((await enviar(ana.c, esp, cadeia(ana.k.aparelho, doc, novaChaveDeDocumento(doc), 1))).dados)[0]?.r).toBe('aceito');
      expect((await mandar(ana.c, esp, montarEntrada(quem(ana), esp, null, 'dono', { pessoa: publicasParaJson(ana.k.pessoa.publicas), papel: 'dono', sal, epoca: 0 }))).dados['ok']).toBe(true);
      const v = novoSegredoDeConvite();
      const vencido = montarEntrada(quem(ana), esp, await ultimo(ana.c, esp), 'convite', { papel: 'leitor', codigo: v.codigo, ate: Date.now() - 1 });
      expect((await mandar(ana.c, esp, vencido)).dados['ok']).toBe(true);
      expect((await leo.c.pedir('POST', 'docs/convite', { espaco: esp, n: vencido.n, segredo: b64(v.segredo) })).dados['erro']).toBe('convite');
      // o Leo forja um "aceita" com o quando antigo: a ponte olha o relógio dela
      const forjado = montarEntrada(quem(leo), esp, await ultimo(ana.c, esp), 'aceita', { pessoa: publicasParaJson(leo.k.pessoa.publicas), papel: 'leitor', alvo: vencido.n, segredo: b64(v.segredo) }, Date.now() - 10_000);
      expect(erroDe(await mandar(leo.c, esp, forjado))).toBe('regra');
      const c = novoSegredoDeConvite();
      const conv = montarEntrada(quem(ana), esp, await ultimo(ana.c, esp), 'convite', { papel: 'leitor', codigo: c.codigo, ate: Date.now() + 60_000 });
      expect((await mandar(ana.c, esp, conv)).dados['ok']).toBe(true);
      expect((await mandar(ana.c, esp, montarEntrada(quem(ana), esp, await ultimo(ana.c, esp), 'cancela', { alvo: conv.n }))).dados['ok']).toBe(true);
      expect((await leo.c.pedir('POST', 'docs/convite', { espaco: esp, n: conv.n, segredo: b64(c.segredo) })).dados['erro']).toBe('convite');
      const mexida = { ...montarEntrada(quem(ana), esp, await ultimo(ana.c, esp), 'convite', { papel: 'leitor', codigo: c.codigo, ate: Date.now() + 60_000 }), papel: 'editor' };
      expect(erroDe(await mandar(ana.c, esp, mexida))).toBe('assinatura');
      expect(erroDe(await mandar(ana.c, esp, { ...mexida, sal }))).toBe('formato');
      expect((await ana.c.pedir('POST', 'docs/apagar', { espaco: esp })).dados['ok']).toBe(true);
    }, 60_000);

    it('X13-7: a dona diz que nó guarda o espaço; ele não vira membro, e um membro não mexe nisso', async () => {
      const esp = novoEspaco();
      const doc = novoDoc();
      const k0 = novaChaveDeDocumento(doc);
      await enviar(ana.c, esp, cadeia(ana.k.aparelho, doc, k0, 1));
      const escrever = async (p: { c: Cliente; k: Chaves }, acao: EntradaDeMembros['acao'], campos: CamposDaEntrada) =>
        mandar(p.c, esp, montarEntrada(quem(p), esp, await ultimo(ana.c, esp), acao, campos));
      expect(erroDe(await escrever(ana, 'dono', { pessoa: publicasParaJson(ana.k.pessoa.publicas), papel: 'dono', sal: sais.get(esp) as string, epoca: 0 }))).toBe('ok');
      const c = novoSegredoDeConvite();
      expect(erroDe(await escrever(ana, 'convite', { papel: 'editor', codigo: c.codigo, ate: Date.now() + 60_000 }))).toBe('ok');
      expect(erroDe(await escrever(leo, 'aceita', { pessoa: publicasParaJson(leo.k.pessoa.publicas), papel: 'editor', alvo: 2, segredo: b64(c.segredo) }))).toBe('ok');

      const no = '00112233445566778899aabbccddeeff';
      const antes = (await leo.c.pedir('GET', 'docs/espacos')).dados;
      expect(erroDe(await escrever(leo, 'guarda', { guarda: { no, vale: true } }))).toBe('quem');
      expect(erroDe(await escrever(ana, 'guarda', { guarda: { no: leo.k.pessoa.endereco, vale: true } }))).toBe('regra');
      expect(erroDe(await escrever(ana, 'guarda', { guarda: { no: 'aqui', vale: true } }))).toBe('formato');
      expect(erroDe(await escrever(ana, 'guarda', { guarda: { no, vale: true } }))).toBe('ok');
      expect(erroDe(await escrever(ana, 'guarda', { guarda: { no, vale: true } }))).toBe('regra');
      const lista = (await leo.c.pedir('GET', `docs/membros?espaco=${esp}`)).dados;
      const lido = lerRegistro(esp, lista['registro'] as unknown[]);
      if (!lido.ok || !lido.estado) throw new Error('lista');
      expect([...lido.estado.guardas]).toEqual([no]);
      expect([...lido.estado.membros.keys()]).toEqual([leo.k.pessoa.endereco]);
      expect(Object.keys(lista['nomes'] as object)).not.toContain(no);
      expect((await leo.c.pedir('GET', 'docs/espacos')).dados).toEqual(antes);
      expect(erroDe(await escrever(ana, 'guarda', { guarda: { no, vale: false } }))).toBe('ok');
      expect(resultados((await enviar(leo.c, esp, cadeia(leo.k.aparelho, doc, k0, 1))).dados)[0]?.r).toBe('aceito');
    });
  });

  describe('X9-1: membros v2, escopos por capítulo e filtragem', () => {
    let caio: { c: Cliente; k: Chaves };
    let davi: { c: Cliente; k: Chaves };
    beforeAll(async () => {
      caio = await novaPessoa('Caio X9', 'caio-x9@exemplo.local', 'senha do Caio X9');
      davi = await novaPessoa('Davi X9', 'davi-x9@exemplo.local', 'senha do Davi X9');
    }, 60_000);

    it('v2: 4 papéis, escopos, fechar/reabrir capítulo, sair por conta própria, filtragem e validação', async () => {
      const esp = novoEspaco();
      const sal = sais.get(esp) as string;
      const TAG1 = '0011223344556677';
      const TAG2 = '8899aabbccddeeff';
      const hist = novoDoc();
      const plan = `p.${hist}`;
      const conversa = `c.${hist}`;
      const cena1 = `k.${TAG1}.${novoDoc()}`;
      const com1 = `c.${TAG1}.${novoDoc()}`;
      const cena2 = `k.${TAG2}.${novoDoc()}`;
      const com2 = `c.${TAG2}.${novoDoc()}`;

      const anaG1 = chaveDeCaixa(ana.k.semente, 1);
      const e1 = epocaSeguinte(0, 1) as number;
      const kCapa = chaveDeEscopoDoDono(anaG1.segredo, esp, 'capa', e1);
      const kPlan = chaveDeEscopoDoDono(anaG1.segredo, esp, 'plan', e1);
      const kCap1 = chaveDeEscopoDoDono(anaG1.segredo, esp, `cap:${TAG1}`, e1);
      const kCap2 = chaveDeEscopoDoDono(anaG1.segredo, esp, `cap:${TAG2}`, e1);
      const kAb = chaveDeEscopoDoDono(anaG1.segredo, esp, 'abertos', e1);

      const khHist = chaveDoDocNoEscopo(kCapa.chave, hist, e1);
      const khConv = chaveDoDocNoEscopo(kCapa.chave, conversa, e1);
      const khPlan = chaveDoDocNoEscopo(kPlan.chave, plan, e1);
      const khCena1 = chaveDoDocNoEscopo(kCap1.chave, cena1, e1);
      const khCom1 = chaveDoDocNoEscopo(kCap1.chave, com1, e1);
      const khCena2 = chaveDoDocNoEscopo(kCap2.chave, cena2, e1);
      const khCom2 = chaveDoDocNoEscopo(kCap2.chave, com2, e1);

      // Espaço nasce com o primeiro envio da Ana na capa
      expect(resultados((await enviar(ana.c, esp, cadeia(ana.k.aparelho, hist, khHist, 1))).dados)[0]?.r).toBe('aceito');
      // Entrada 1: dono v2 (e1 >= 2^20)
      const donoV2 = montarEntradaV2(quem(ana), esp, null, 'dono', { pessoa: publicasParaJson(ana.k.pessoa.publicas), papel: 'dono', sal, epoca: e1 });
      expect((await mandar(ana.c, esp, donoV2)).dados['ok']).toBe(true);

      // Misturar v1 em lista v2 é recusado
      expect(erroDe(await mandar(ana.c, esp, montarEntrada(quem(ana), esp, await ultimo(ana.c, esp), 'convite', { papel: 'editor', codigo: novoSegredoDeConvite().codigo, ate: Date.now() + 60_000 })))).toBe('regra');

      // Convite 1: Leo como editor ['*']
      const s1 = novoSegredoDeConvite();
      const cv1 = montarEntradaV2(quem(ana), esp, await ultimo(ana.c, esp), 'convite', { papel: 'editor', escopos: ['*'], codigo: s1.codigo, ate: Date.now() + 60_000 });
      expect((await mandar(ana.c, esp, cv1)).dados['ok']).toBe(true);
      const v1 = await leo.c.pedir('POST', 'docs/convite', { espaco: esp, n: cv1.n, segredo: b64(s1.segredo) });
      expect(v1.dados['ok']).toBe(true);
      const leoG1 = chaveDeCaixa(leo.k.semente, 1);
      expect(
        (
          await mandar(
            leo.c,
            esp,
            montarEntradaV2(quem(leo), esp, v1.dados['ultimo'] as { n: number; id: string }, 'aceita', {
              pessoa: publicasParaJson(leo.k.pessoa.publicas),
              papel: 'editor',
              escopos: ['*'],
              alvo: cv1.n,
              segredo: b64(s1.segredo),
              chaves: [entregarEscopoParaMim(kAb, leo.k.pessoa.endereco, 1, leoG1.publica)],
            }),
          )
        ).dados['ok'],
      ).toBe(true);

      // Convite 2: Caio como comentador restrito ['capa', 'cap:TAG1']
      const s2 = novoSegredoDeConvite();
      const cv2 = montarEntradaV2(quem(ana), esp, await ultimo(ana.c, esp), 'convite', { papel: 'comentador', escopos: ['capa', `cap:${TAG1}`], codigo: s2.codigo, ate: Date.now() + 60_000 });
      expect((await mandar(ana.c, esp, cv2)).dados['ok']).toBe(true);
      const caioG1 = chaveDeCaixa(caio.k.semente, 1);
      expect(
        (
          await mandar(
            caio.c,
            esp,
            montarEntradaV2(quem(caio), esp, await ultimo(ana.c, esp), 'aceita', {
              pessoa: publicasParaJson(caio.k.pessoa.publicas),
              papel: 'comentador',
              escopos: ['capa', `cap:${TAG1}`],
              alvo: cv2.n,
              segredo: b64(s2.segredo),
              chaves: [
                entregarEscopoParaMim(kCapa, caio.k.pessoa.endereco, 1, caioG1.publica),
                entregarEscopoParaMim(kCap1, caio.k.pessoa.endereco, 1, caioG1.publica),
              ],
            }),
          )
        ).dados['ok'],
      ).toBe(true);

      // Convite 3: Davi como escritor restrito ['capa', 'cap:TAG1']
      const s3 = novoSegredoDeConvite();
      const cv3 = montarEntradaV2(quem(ana), esp, await ultimo(ana.c, esp), 'convite', { papel: 'escritor', escopos: ['capa', `cap:${TAG1}`], codigo: s3.codigo, ate: Date.now() + 60_000 });
      expect((await mandar(ana.c, esp, cv3)).dados['ok']).toBe(true);
      expect(
        (
          await mandar(
            davi.c,
            esp,
            montarEntradaV2(quem(davi), esp, await ultimo(ana.c, esp), 'aceita', {
              pessoa: publicasParaJson(davi.k.pessoa.publicas),
              papel: 'escritor',
              escopos: ['capa', `cap:${TAG1}`],
              alvo: cv3.n,
              segredo: b64(s3.segredo),
            }),
          )
        ).dados['ok'],
      ).toBe(true);

      // Ana fecha cap:TAG2 (só ela tem acesso agora; Leo com ['*'] não tem 'cap:TAG2' explícito)
      const e2 = epocaSeguinte(e1, 1) as number;
      const kCap2Fechada = chaveDeEscopoDoDono(anaG1.segredo, esp, `cap:${TAG2}`, e2, true);
      const khCena2Fechada = chaveDoDocNoEscopo(kCap2Fechada.chave, cena2, e2);
      const khCom2Fechada = chaveDoDocNoEscopo(kCap2Fechada.chave, com2, e2);
      // Não pode entregar cap:TAG2 fechado a quem só tem '*'
      expect(
        erroDe(
          await mandar(
            ana.c,
            esp,
            montarEntradaV2(quem(ana), esp, await ultimo(ana.c, esp), 'escopo', {
              escopo: `cap:${TAG2}`,
              fechado: true,
              epoca: e2,
              chaves: [entregarEscopo(kCap2Fechada, declararCaixa(leo.k.semente, 1))!],
            }),
          ),
        ),
      ).toBe('regra');
      // Fecha cap:TAG2 (chaves vazias, só a dona lê)
      expect(
        (
          await mandar(
            ana.c,
            esp,
            montarEntradaV2(quem(ana), esp, await ultimo(ana.c, esp), 'escopo', { escopo: `cap:${TAG2}`, fechado: true, epoca: e2, chaves: [] }),
          )
        ).dados['ok'],
      ).toBe(true);
      expect(JSON.parse(sql(`SELECT escopos_fechados FROM doc_espacos WHERE nome = '${esp}'`))).toEqual([`cap:${TAG2}`]);

      // Ana envia atualizações, bases e presença em plan, cena1, cena2, com2
      expect(resultados((await enviar(ana.c, esp, [envelope({ aparelho: ana.k.aparelho, doc: plan, chave: khPlan, seq: 1 })])).dados)[0]?.r).toBe('aceito');
      expect(resultados((await enviar(ana.c, esp, [envelope({ aparelho: ana.k.aparelho, doc: cena1, chave: khCena1, seq: 1 })])).dados)[0]?.r).toBe('aceito');
      const cena2Env1 = envelope({ aparelho: ana.k.aparelho, doc: cena2, chave: khCena2Fechada, seq: 1 });
      expect(resultados((await enviar(ana.c, esp, [cena2Env1])).dados)[0]?.r).toBe('aceito');
      expect(resultados((await enviar(ana.c, esp, [envelope({ aparelho: ana.k.aparelho, doc: com2, chave: khCom2Fechada, seq: 1 })])).dados)[0]?.r).toBe('aceito');
      const cena2B = `k.${TAG2}.${novoDoc()}`;
      const khCena2B = chaveDoDocNoEscopo(kCap2Fechada.chave, cena2B, e2);
      const baseCena2B = envelope({ aparelho: ana.k.aparelho, doc: cena2B, chave: khCena2B, seq: 1, tipo: 'base' });
      expect((await ana.c.pedir('POST', 'docs/base', { espaco: esp, id: baseCena2B.id, parte: 0, partes: 1, b: paraBase64url(baseCena2B.bytes) })).dados).toMatchObject({ completa: true, r: 'aceito' });
      expect((await ana.c.pedir('POST', 'docs/presenca', { espaco: esp, envelope: paraBase64url(envelope({ aparelho: ana.k.aparelho, doc: cena2, chave: khCena2Fechada, seq: 0, tipo: 'presenca' }).bytes) })).dados['ok']).toBe(true);
      expect((await ana.c.pedir('POST', 'docs/presenca', { espaco: esp, envelope: paraBase64url(envelope({ aparelho: ana.k.aparelho, doc: cena1, chave: khCena1, seq: 0, tipo: 'presenca' }).bytes) })).dados['ok']).toBe(true);

      // Filtragem: Caio (['capa', 'cap:TAG1']) não vê plan, cena2, com2, cena2B em nenhuma rota de leitura!
      const mudCaio = (await caio.c.pedir('GET', `docs/mudancas?espaco=${esp}&desde=0`)).dados;
      const docsMudCaio = (mudCaio['envelopes'] as { b: string }[]).map((x) => lerEnvelope(doBase64url(x.b)!)!.doc);
      expect(docsMudCaio.sort()).toEqual([cena1, hist].sort());
      expect(mudCaio['bases']).toEqual([]);
      const cursorAntes = mudCaio['cursor'] as number;
      expect(cursorAntes).toBeGreaterThanOrEqual(5);

      // Quando TODOS os envelopes do trecho são filtrados, o cursor ainda avança até o contador atual (sem laço vazio)
      const cena2Env2 = envelope({ aparelho: ana.k.aparelho, doc: cena2, chave: khCena2Fechada, seq: 2, anterior: cena2Env1.id });
      expect(resultados((await enviar(ana.c, esp, [cena2Env2])).dados)[0]?.r).toBe('aceito');
      const mudCaioSoOculto = (await caio.c.pedir('GET', `docs/mudancas?espaco=${esp}&desde=${cursorAntes}`)).dados;
      expect(mudCaioSoOculto['envelopes']).toEqual([]);
      expect(mudCaioSoOculto['mais']).toBe(false);
      expect(mudCaioSoOculto['cursor'] as number).toBeGreaterThan(cursorAntes);

      const frontCaio = ((await caio.c.pedir('GET', `docs/fronteira?espaco=${esp}`)).dados['docs'] as { doc: string }[]).map((d) => d.doc).sort();
      expect(frontCaio).toEqual([cena1, hist].sort());
      expect((await caio.c.pedir('GET', `docs/base?espaco=${esp}&doc=${cena2B}`)).dados).toEqual({ ok: true, bases: [] });
      expect((await caio.c.pedir('GET', `docs/base?espaco=${esp}&doc=${cena2B}&id=${baseCena2B.id}&parte=0`)).status).toBe(404);
      const presCaio = ((await caio.c.pedir('GET', `docs/presenca?espaco=${esp}`)).dados['presenca'] as { doc: string }[]).map((p) => p.doc);
      expect(presCaio).toEqual([cena1]);

      // Leo (['*']) vê plan, mas NÃO vê o capítulo fechado (cena2, com2, cena2B)
      const frontLeo = ((await leo.c.pedir('GET', `docs/fronteira?espaco=${esp}`)).dados['docs'] as { doc: string }[]).map((d) => d.doc).sort();
      expect(frontLeo).toEqual([cena1, hist, plan].sort());

      // Validações de escrita em docs/enviar e docs/base:
      // 1. Comentador (Caio): aceito em c.<TAG1>.* e c.<hist>, recusado em cena1, hist, plan, e c.<TAG2>.*
      const doCaio = envelope({ aparelho: caio.k.aparelho, doc: com1, chave: khCom1, seq: 1 });
      expect(resultados((await enviar(caio.c, esp, [doCaio])).dados)[0]?.r).toBe('aceito');
      expect(resultados((await enviar(caio.c, esp, [envelope({ aparelho: caio.k.aparelho, doc: conversa, chave: khConv, seq: 1 })])).dados)[0]?.r).toBe('aceito');
      expect(resultados((await enviar(caio.c, esp, [envelope({ aparelho: caio.k.aparelho, doc: cena1, chave: khCena1, seq: 1 })])).dados)[0]).toEqual({ r: 'recusado', motivo: 'sem-permissao' });
      expect(resultados((await enviar(caio.c, esp, [envelope({ aparelho: caio.k.aparelho, doc: hist, chave: khHist, seq: 1 })])).dados)[0]).toEqual({ r: 'recusado', motivo: 'sem-permissao' });
      expect(resultados((await enviar(caio.c, esp, [envelope({ aparelho: caio.k.aparelho, doc: com2, chave: khCom2, seq: 1 })])).dados)[0]).toEqual({ r: 'recusado', motivo: 'sem-permissao' });
      // a base (X13-7) segue a escrita: cada um faz a dele onde escreve
      const mandarBase = async (de: typeof caio, x: ReturnType<typeof envelope>) => (await de.c.pedir('POST', 'docs/base', { espaco: esp, id: x.id, parte: 0, partes: 1, b: paraBase64url(x.bytes) })).dados;
      const baseCaio = envelope({ aparelho: caio.k.aparelho, doc: com1, chave: khCom1, seq: 2, anterior: doCaio.id, tipo: 'base' });
      expect(await mandarBase(caio, baseCaio)).toMatchObject({ completa: true, r: 'aceito' });
      expect(await mandarBase(caio, envelope({ aparelho: caio.k.aparelho, doc: cena1, chave: khCena1, seq: 1, tipo: 'base' }))).toMatchObject({ r: 'recusado', motivo: 'sem-permissao' });

      // 2. Escritor restrito (Davi, ['capa', 'cap:TAG1']): escreve em cena1 e com1, mas NÃO em hist (capa) nem cena2
      const doDavi = envelope({ aparelho: davi.k.aparelho, doc: cena1, chave: khCena1, seq: 1 });
      expect(resultados((await enviar(davi.c, esp, [doDavi])).dados)[0]?.r).toBe('aceito');
      expect(resultados((await enviar(davi.c, esp, [envelope({ aparelho: davi.k.aparelho, doc: hist, chave: khHist, seq: 1 })])).dados)[0]).toEqual({ r: 'recusado', motivo: 'sem-permissao' });
      expect(resultados((await enviar(davi.c, esp, [envelope({ aparelho: davi.k.aparelho, doc: cena2, chave: khCena2, seq: 1 })])).dados)[0]).toEqual({ r: 'recusado', motivo: 'sem-permissao' });
      const baseDavi = envelope({ aparelho: davi.k.aparelho, doc: cena1, chave: khCena1, seq: 2, anterior: doDavi.id, tipo: 'base' });
      expect(await mandarBase(davi, envelope({ aparelho: davi.k.aparelho, doc: hist, chave: khHist, seq: 1, tipo: 'base' }))).toMatchObject({ r: 'recusado', motivo: 'sem-permissao' });
      expect(await mandarBase(davi, envelope({ aparelho: davi.k.aparelho, doc: cena2, chave: khCena2, seq: 1, tipo: 'base' }))).toMatchObject({ r: 'recusado', motivo: 'sem-permissao' });

      // 3. Editor antigo (Leo, ['*']): desde a B7 (ponte 0.24.0), na `v: 2` vale como coautor: escreve na cena, mas não
      // no `historia` nem no capítulo fechado
      const doLeoNaCena = envelope({ aparelho: leo.k.aparelho, doc: cena1, chave: khCena1, seq: 1 });
      expect(resultados((await enviar(leo.c, esp, [doLeoNaCena])).dados)[0]?.r).toBe('aceito');
      expect(resultados((await enviar(leo.c, esp, [envelope({ aparelho: leo.k.aparelho, doc: hist, chave: khHist, seq: 1 })])).dados)[0]).toEqual({ r: 'recusado', motivo: 'sem-permissao' });
      expect(resultados((await enviar(leo.c, esp, [envelope({ aparelho: leo.k.aparelho, doc: cena2, chave: khCena2, seq: 1 })])).dados)[0]).toEqual({ r: 'recusado', motivo: 'sem-permissao' });
      expect(await mandarBase(leo, envelope({ aparelho: leo.k.aparelho, doc: hist, chave: khHist, seq: 1, tipo: 'base' }))).toMatchObject({ r: 'recusado', motivo: 'sem-permissao' });
      expect(await mandarBase(leo, envelope({ aparelho: leo.k.aparelho, doc: cena1, chave: khCena1, seq: 2, anterior: doLeoNaCena.id, tipo: 'base' }))).toMatchObject({ r: 'aceito' });

      // 4. Leitor (Davi temporariamente como leitor): recusado em enviar e base, presença só onde pode ver
      expect(
        (
          await mandar(
            ana.c,
            esp,
            montarEntradaV2(quem(ana), esp, await ultimo(ana.c, esp), 'papel', {
              pessoa: publicasParaJson(davi.k.pessoa.publicas),
              papel: 'leitor',
              escopos: ['capa', `cap:${TAG1}`],
            }),
          )
        ).dados['ok'],
      ).toBe(true);
      expect(resultados((await enviar(davi.c, esp, [envelope({ aparelho: davi.k.aparelho, doc: com1, chave: khCom1, seq: 1 })])).dados)[0]).toEqual({ r: 'recusado', motivo: 'sem-permissao' });
      expect((await davi.c.pedir('POST', 'docs/base', { espaco: esp, id: baseDavi.id, parte: 0, partes: 1, b: paraBase64url(baseDavi.bytes) })).dados['erro']).toBe('sem-permissao');
      expect((await davi.c.pedir('POST', 'docs/presenca', { espaco: esp, envelope: paraBase64url(envelope({ aparelho: davi.k.aparelho, doc: cena1, chave: khCena1, seq: 0, tipo: 'presenca' }).bytes) })).dados['ok']).toBe(true);
      expect((await davi.c.pedir('POST', 'docs/presenca', { espaco: esp, envelope: paraBase64url(envelope({ aparelho: davi.k.aparelho, doc: cena2, chave: khCena2, seq: 0, tipo: 'presenca' }).bytes) })).dados['erro']).toBe('sem-permissao');

      // TransportePonte (Caio): antes da liberação de cap:TAG2 não recebe cena2; após papel + abrir(), baixa cena2 e a base cena2B
      const recebidosCaio: string[] = [];
      const ponteCaio = new TransportePonte({
        pedir: async (m, r, c) => (await caio.c.pedir(m, r, c)).dados as never,
        eu: caio.k.aparelho.endereco,
        temConta: () => true,
        sozinho: 60_000,
      });
      ponteCaio.aoReceber((ch) => {
        for (const b of ch.envelopes) {
          const l = lerEnvelope(b);
          if (l && l.tipo !== 'presenca') recebidosCaio.push(l.doc);
        }
      });
      const fonteCaio = (docs: readonly string[]) => ({
        resumo: async () => ({ v: 1 as const, docs: Object.fromEntries(docs.map((d) => [d, { fronteira: [], lacunas: [], ultimos: [] }])) }),
        documentos: async () => [], faltaNoOutro: async () => [],
        fazerBase: async () => null,
      });
      await ponteCaio.abrir(esp, fonteCaio([hist, cena1, cena2, cena2B]));
      expect(recebidosCaio).not.toContain(cena2);
      expect(recebidosCaio).not.toContain(cena2B);

      // Liberar cap:TAG2 para Caio via `papel` faz aparecer cena2, com2 e cena2B na fronteira, em docs/base e no TransportePonte
      expect(
        (
          await mandar(
            ana.c,
            esp,
            montarEntradaV2(quem(ana), esp, await ultimo(ana.c, esp), 'papel', {
              pessoa: publicasParaJson(caio.k.pessoa.publicas),
              papel: 'comentador',
              escopos: ['capa', `cap:${TAG1}`, `cap:${TAG2}`],
              chaves: [entregarEscopo(kCap2Fechada, declararCaixa(caio.k.semente, 1))!],
            }),
          )
        ).dados['ok'],
      ).toBe(true);
      const frontCaioDepois = ((await caio.c.pedir('GET', `docs/fronteira?espaco=${esp}`)).dados['docs'] as { doc: string }[]).map((d) => d.doc).sort();
      expect(frontCaioDepois).toContain(cena2);
      expect(frontCaioDepois).toContain(cena2B);
      expect(((await caio.c.pedir('GET', `docs/base?espaco=${esp}&doc=${cena2B}`)).dados['bases'] as { id: string }[]).map((b) => b.id)).toEqual([baseCena2B.id]);

      recebidosCaio.length = 0;
      await ponteCaio.abrir(esp, fonteCaio([hist, cena1, cena2, cena2B]));
      expect(recebidosCaio).toContain(cena2);
      expect(recebidosCaio).toContain(cena2B);
      await ponteCaio.fechar();

      // Sair por conta própria (`sair`): Ana (dona) não pode assinar pelo Davi; Davi assina e sai
      expect(erroDe(await mandar(ana.c, esp, montarEntradaV2(quem(ana), esp, await ultimo(ana.c, esp), 'sair', { pessoa: publicasParaJson(davi.k.pessoa.publicas) })))).toBe('quem');
      expect((await davi.c.pedir('POST', 'docs/presenca', { espaco: esp, envelope: paraBase64url(envelope({ aparelho: davi.k.aparelho, doc: cena1, chave: khCena1, seq: 0, tipo: 'presenca' }).bytes) })).dados['ok']).toBe(true);
      expect((await mandar(davi.c, esp, montarEntradaV2(quem(davi), esp, await ultimo(ana.c, esp), 'sair', { pessoa: publicasParaJson(davi.k.pessoa.publicas) }))).dados['ok']).toBe(true);
      expect((await davi.c.pedir('GET', `docs/membros?espaco=${esp}`)).dados).toEqual({ ok: false, erro: 'espaco' });
      expect((await davi.c.pedir('GET', `docs/mudancas?espaco=${esp}`)).dados['erro']).toBe('espaco');

      // Reabrir cap:TAG2 pelo dono limpa escopos_fechados
      const e3 = epocaSeguinte(e2, 1) as number;
      const kCap2Aberto = chaveDeEscopoDoDono(anaG1.segredo, esp, `cap:${TAG2}`, e3, false);
      expect(
        (
          await mandar(
            ana.c,
            esp,
            montarEntradaV2(quem(ana), esp, await ultimo(ana.c, esp), 'escopo', {
              escopo: `cap:${TAG2}`,
              fechado: false,
              epoca: e3,
              chaves: [
                entregarEscopo(kCap2Aberto, declararCaixa(leo.k.semente, 1))!,
                entregarEscopo(kCap2Aberto, declararCaixa(caio.k.semente, 1))!,
              ],
            }),
          )
        ).dados['ok'],
      ).toBe(true);
      expect(sql(`SELECT COALESCE(escopos_fechados, 'NULL') FROM doc_espacos WHERE nome = '${esp}'`)).toBe('NULL');

      expect((await ana.c.pedir('POST', 'docs/apagar', { espaco: esp })).dados['ok']).toBe(true);
    }, 120_000);

    it('RA-1/B2 (0.23.1): num espaço v2, escopos NULL ou estragados viram nada, não acesso total; fechados estragados fecham tudo', async () => {
      const esp = novoEspaco();
      const sal = sais.get(esp) as string;
      const TAG = '0123456789abcdef';
      const hist = novoDoc();
      const plan = `p.${hist}`;
      const cena = `k.${TAG}.${novoDoc()}`;
      const anaG1 = chaveDeCaixa(ana.k.semente, 1);
      const e1 = epocaSeguinte(0, 1) as number;
      const kCapa = chaveDeEscopoDoDono(anaG1.segredo, esp, 'capa', e1);
      const kPlan = chaveDeEscopoDoDono(anaG1.segredo, esp, 'plan', e1);
      const kCap = chaveDeEscopoDoDono(anaG1.segredo, esp, `cap:${TAG}`, e1);

      expect(resultados((await enviar(ana.c, esp, cadeia(ana.k.aparelho, hist, chaveDoDocNoEscopo(kCapa.chave, hist, e1), 1))).dados)[0]?.r).toBe('aceito');
      expect(sql(`SELECT COALESCE(lista_v, 'NULL') FROM doc_espacos WHERE nome = '${esp}'`)).toBe('NULL');
      const donoV2 = montarEntradaV2(quem(ana), esp, null, 'dono', { pessoa: publicasParaJson(ana.k.pessoa.publicas), papel: 'dono', sal, epoca: e1 });
      expect((await mandar(ana.c, esp, donoV2)).dados['ok']).toBe(true);
      // a entrada 1 grava a versão da lista
      expect(sql(`SELECT lista_v FROM doc_espacos WHERE nome = '${esp}'`)).toBe('2');

      // Davi, leitor só da capa
      const s = novoSegredoDeConvite();
      const cv = montarEntradaV2(quem(ana), esp, await ultimo(ana.c, esp), 'convite', { papel: 'leitor', escopos: ['capa'], codigo: s.codigo, ate: Date.now() + 60_000 });
      expect((await mandar(ana.c, esp, cv)).dados['ok']).toBe(true);
      const aceita = montarEntradaV2(quem(davi), esp, await ultimo(ana.c, esp), 'aceita', {
        pessoa: publicasParaJson(davi.k.pessoa.publicas),
        papel: 'leitor',
        escopos: ['capa'],
        alvo: cv.n,
        segredo: b64(s.segredo),
      });
      expect((await mandar(davi.c, esp, aceita)).dados['ok']).toBe(true);
      expect(resultados((await enviar(ana.c, esp, [envelope({ aparelho: ana.k.aparelho, doc: plan, chave: chaveDoDocNoEscopo(kPlan.chave, plan, e1), seq: 1 })])).dados)[0]?.r).toBe('aceito');
      expect(resultados((await enviar(ana.c, esp, [envelope({ aparelho: ana.k.aparelho, doc: cena, chave: chaveDoDocNoEscopo(kCap.chave, cena, e1), seq: 1 })])).dados)[0]?.r).toBe('aceito');

      const contaDavi = sql("SELECT id FROM contas WHERE email = 'davi-x9@exemplo.local'");
      const espId = sql(`SELECT id FROM doc_espacos WHERE nome = '${esp}'`);
      const escoposDoDavi = (valor: string) => sql(`UPDATE doc_membros SET escopos = ${valor} WHERE espaco_id = ${espId} AND conta_id = ${contaDavi}`);
      const fechados = (valor: string) => sql(`UPDATE doc_espacos SET escopos_fechados = ${valor} WHERE id = ${espId}`);
      const oQueDaviVe = async () => {
        const mud = (await davi.c.pedir('GET', `docs/mudancas?espaco=${esp}&desde=0`)).dados;
        const env = ((mud['envelopes'] ?? []) as { b: string }[]).map((x) => lerEnvelope(doBase64url(x.b)!)!.doc);
        const front = ((await davi.c.pedir('GET', `docs/fronteira?espaco=${esp}`)).dados['docs'] as { doc: string }[]).map((d) => d.doc);
        expect(front.sort()).toEqual([...new Set(env)].sort());
        return [...new Set(env)].sort();
      };
      const presencaDoDavi = async (doc: string, chave: Chave) =>
        (await davi.c.pedir('POST', 'docs/presenca', { espaco: esp, envelope: paraBase64url(envelope({ aparelho: davi.k.aparelho, doc, chave, seq: 0, tipo: 'presenca' }).bytes) })).dados;

      expect(await oQueDaviVe()).toEqual([hist]);
      // NULL, JSON estragado, objeto, item que não é texto: nada (antes, NULL e estragado eram o acesso amplo da v1)
      for (const v of ['NULL', "'{estragado'", `'{"a":"*"}'`, `'["*", 1]'`, "''"]) {
        escoposDoDavi(v);
        expect(await oQueDaviVe(), v).toEqual([]);
        expect((await presencaDoDavi(cena, chaveDoDocNoEscopo(kCap.chave, cena, e1)))['ok'], v).toBe(false);
      }
      escoposDoDavi(`'["capa"]'`);
      expect(await oQueDaviVe()).toEqual([hist]);

      // Davi com '*': vê tudo; com os fechados estragados, nenhum capítulo (o 'cap:<tag>' explícito continua)
      escoposDoDavi(`'["*"]'`);
      expect(await oQueDaviVe()).toEqual([hist, plan, cena].sort());
      fechados("'nao e json'");
      expect(await oQueDaviVe()).toEqual([hist, plan].sort());
      escoposDoDavi(`'["capa", "cap:${TAG}"]'`);
      expect(await oQueDaviVe()).toEqual([hist, cena].sort());
      fechados('NULL');

      expect((await ana.c.pedir('POST', 'docs/apagar', { espaco: esp })).dados['ok']).toBe(true);
    }, 120_000);

    it('RA-1/B3 e B4: a tag tem 16 hex e os escopos são só *, capa, plan e cap:<tag> (docs/membros diz "formato")', async () => {
      const esp = novoEspaco();
      const sal = sais.get(esp) as string;
      const hist = novoDoc();
      const e1 = epocaSeguinte(0, 1) as number;
      const kCapa = chaveDeEscopoDoDono(chaveDeCaixa(ana.k.semente, 1).segredo, esp, 'capa', e1);
      expect(resultados((await enviar(ana.c, esp, cadeia(ana.k.aparelho, hist, chaveDoDocNoEscopo(kCapa.chave, hist, e1), 1))).dados)[0]?.r).toBe('aceito');
      expect((await mandar(ana.c, esp, montarEntradaV2(quem(ana), esp, null, 'dono', { pessoa: publicasParaJson(ana.k.pessoa.publicas), papel: 'dono', sal, epoca: e1 }))).dados['ok']).toBe(true);
      const convite = async () =>
        montarEntradaV2(quem(ana), esp, await ultimo(ana.c, esp), 'convite', { papel: 'leitor', escopos: ['capa'], codigo: novoSegredoDeConvite().codigo, ate: Date.now() + 60_000 });
      for (const escopos of [['capa', 'abertos'], ['capa', 'cap:'], ['x*y'], ['capa', 'cap:p'], ['capa', 'cap:AABBCCDDEEFF0011'], ['capa', 'cap:00112233']]) {
        expect([escopos, erroDe(await mandar(ana.c, esp, { ...(await convite()), escopos }))]).toEqual([escopos, 'formato']);
      }
      const fechar = montarEntradaV2(quem(ana), esp, await ultimo(ana.c, esp), 'escopo', { escopo: 'cap:0123456789abcdef', fechado: true, epoca: epocaSeguinte(e1, 1) as number });
      expect(erroDe(await mandar(ana.c, esp, { ...fechar, escopo: 'cap:p' }))).toBe('formato');
      // a certa passa
      expect((await mandar(ana.c, esp, await convite())).dados['ok']).toBe(true);
      expect((await mandar(ana.c, esp, { ...(await convite()), escopos: ['*', 'cap:0123456789abcdef'] })).dados['erro']).toBe('assinatura');
      expect((await ana.c.pedir('POST', 'docs/apagar', { espaco: esp })).dados['ok']).toBe(true);
    }, 120_000);

    it('RA-1/B6 (0.23.3): a fronteira e a presença filtram na consulta; o membro restrito recebe os dele na primeira página', async () => {
      const esp = novoEspaco();
      const sal = sais.get(esp) as string;
      const hist = novoDoc();
      const e1 = epocaSeguinte(0, 1) as number;
      const kCapa = chaveDeEscopoDoDono(chaveDeCaixa(ana.k.semente, 1).segredo, esp, 'capa', e1);
      expect(resultados((await enviar(ana.c, esp, cadeia(ana.k.aparelho, hist, chaveDoDocNoEscopo(kCapa.chave, hist, e1), 1))).dados)[0]?.r).toBe('aceito');
      expect((await mandar(ana.c, esp, montarEntradaV2(quem(ana), esp, null, 'dono', { pessoa: publicasParaJson(ana.k.pessoa.publicas), papel: 'dono', sal, epoca: e1 }))).dados['ok']).toBe(true);
      const s = novoSegredoDeConvite();
      const cv = montarEntradaV2(quem(ana), esp, await ultimo(ana.c, esp), 'convite', { papel: 'leitor', escopos: ['capa'], codigo: s.codigo, ate: Date.now() + 60_000 });
      expect((await mandar(ana.c, esp, cv)).dados['ok']).toBe(true);
      const aceita = montarEntradaV2(quem(davi), esp, await ultimo(ana.c, esp), 'aceita', {
        pessoa: publicasParaJson(davi.k.pessoa.publicas),
        papel: 'leitor',
        escopos: ['capa'],
        alvo: cv.n,
        segredo: b64(s.segredo),
      });
      expect((await mandar(davi.c, esp, aceita)).dados['ok']).toBe(true);

      // antes dos documentos que o Davi vê, 500 de um capítulo fechado (mais que uma página de 200)
      const FECHADA = '0000000000000000';
      const ABERTA = '0123456789abcdef';
      const ap = 'f'.repeat(32);
      const n4 = (i: number) => String(i).padStart(4, '0');
      const espId = sql(`SELECT id FROM doc_espacos WHERE nome = '${esp}'`);
      const inserir = (base: number, prefixo: string, quantos: number) =>
        sql(`INSERT INTO doc_envelopes (espaco_id, seq, doc, aparelho, aseq, id, anterior, tamanho, bytes) SELECT ${espId}, ${base} + s.seq, CONCAT('${prefixo}', LPAD(s.seq, 4, '0')), '${ap}', 1, REPEAT('A', 43), '', 0, x'' FROM seq_1_to_${quantos} s`);
      inserir(100_000, `c.${FECHADA}.i-`, 250);
      inserir(200_000, `k.${FECHADA}.i-`, 250);
      inserir(300_000, `k.${ABERTA}.v-`, 210);
      // e os casos da borda do `escopoDoDoc`: maiúscula, só o prefixo, a tag que não é hex minúsculo
      const soltos = [`K.${ABERTA}.x`, 'c.', `c.${ABERTA.toUpperCase()}.x`, 'c.nota', 'c.p.', 'c.p.x', 'k.xyz', 'p.', `p.${hist}`];
      sql(
        `INSERT INTO doc_envelopes (espaco_id, seq, doc, aparelho, aseq, id, anterior, tamanho, bytes) VALUES ${soltos.map((d, i) => `(${espId}, ${400_000 + i}, '${d}', '${ap}', 1, REPEAT('A', 43), '', 0, x'')`).join(', ')}`
      );
      const fechadas = [`c.${FECHADA}.i-`, `k.${FECHADA}.i-`].flatMap((p) => Array.from({ length: 250 }, (_, i) => p + n4(i + 1)));
      const abertas = Array.from({ length: 210 }, (_, i) => `k.${ABERTA}.v-${n4(i + 1)}`);
      const todos = [hist, ...fechadas, ...abertas, ...soltos].sort();
      sql(`UPDATE doc_espacos SET escopos_fechados = '["cap:${FECHADA}"]' WHERE id = ${espId}`);
      const contaDavi = sql("SELECT id FROM contas WHERE email = 'davi-x9@exemplo.local'");
      const escoposDoDavi = (valor: string) => sql(`UPDATE doc_membros SET escopos = '${valor}' WHERE espaco_id = ${espId} AND conta_id = ${contaDavi}`);

      type Pagina = { docs: { doc: string }[]; mais: boolean; depois: string };
      /** Todas as páginas da fronteira; cada uma, menos a última, com 200 documentos. */
      const fronteira = async (c: Cliente) => {
        const paginas: Pagina[] = [];
        let depois = '';
        for (;;) {
          const p = (await c.pedir('GET', `docs/fronteira?espaco=${esp}${depois ? `&depois=${depois}` : ''}`)).dados as unknown as Pagina;
          paginas.push(p);
          if (!p.mais) break;
          expect(p.docs).toHaveLength(200);
          expect(p.depois).toBe(p.docs[199]?.doc);
          depois = p.depois;
        }
        return { paginas, docs: paginas.flatMap((p) => p.docs.map((d) => d.doc)) };
      };

      // a dona vê tudo
      expect((await fronteira(ana.c)).docs).toEqual(todos);
      // Davi com '*': os dele vêm na primeira página, 200 e "mais", e a segunda fecha
      escoposDoDavi('["*"]');
      const visiveis = [hist, `K.${ABERTA}.x`, 'c.nota', 'c.p.x', ...abertas, `p.${hist}`].sort();
      const d1 = await fronteira(davi.c);
      expect(d1.docs).toEqual(visiveis);
      expect(d1.paginas.map((p) => [p.docs.length, p.mais, p.depois])).toEqual([
        [200, true, `k.${ABERTA}.v-0196`],
        [15, false, `p.${hist}`],
      ]);
      // só a capa
      escoposDoDavi('["capa"]');
      expect((await fronteira(davi.c)).docs).toEqual([hist, `K.${ABERTA}.x`, 'c.nota'].sort());
      // o plano e o capítulo fechado listado por nome (o explícito vale mesmo fechado)
      escoposDoDavi(`["plan", "cap:${FECHADA}"]`);
      expect((await fronteira(davi.c)).docs).toEqual([...fechadas, 'c.p.x', `p.${hist}`].sort());
      // todos os capítulos fechados: só a capa e o plano
      escoposDoDavi('["*"]');
      sql(`UPDATE doc_espacos SET escopos_fechados = '["*"]' WHERE id = ${espId}`);
      expect((await fronteira(davi.c)).docs).toEqual([hist, `K.${ABERTA}.x`, 'c.nota', 'c.p.x', `p.${hist}`].sort());
      // B7: o `caps` dá os capítulos abertos sem o plano; com todos fechados, nenhum
      escoposDoDavi('["capa", "caps"]');
      expect((await fronteira(davi.c)).docs).toEqual([hist, `K.${ABERTA}.x`, 'c.nota'].sort());
      sql(`UPDATE doc_espacos SET escopos_fechados = '["cap:${FECHADA}"]' WHERE id = ${espId}`);
      expect((await fronteira(davi.c)).docs).toEqual([hist, `K.${ABERTA}.x`, 'c.nota', ...abertas].sort());
      escoposDoDavi('["caps"]');
      expect((await fronteira(davi.c)).docs).toEqual(abertas);
      // B7: o administrador vê todo documento de nome válido, também os do capítulo fechado (mesmo com todos fechados)
      sql(`UPDATE doc_membros SET papel = 'admin' WHERE espaco_id = ${espId} AND conta_id = ${contaDavi}`);
      escoposDoDavi('["*"]');
      const doAdmin = [...visiveis, ...fechadas].sort();
      expect((await fronteira(davi.c)).docs).toEqual(doAdmin);
      sql(`UPDATE doc_espacos SET escopos_fechados = '["*"]' WHERE id = ${espId}`);
      expect((await fronteira(davi.c)).docs).toEqual(doAdmin);
      sql(`UPDATE doc_membros SET papel = 'leitor' WHERE espaco_id = ${espId} AND conta_id = ${contaDavi}`);
      sql(`UPDATE doc_espacos SET escopos_fechados = '["cap:${FECHADA}"]' WHERE id = ${espId}`);
      escoposDoDavi('["*"]');

      // a presença: 500 avisos de documentos fechados antes dos que o Davi vê; a dona recebe até 500
      sql(
        `INSERT INTO doc_presenca (espaco_id, doc, aparelho, bytes, expira_em) SELECT ${espId}, doc, '${ap}', x'78', NOW() + INTERVAL 60 SECOND FROM doc_envelopes WHERE espaco_id = ${espId} AND (doc LIKE '_.${FECHADA}.i-%' OR doc IN ('c.nota', 'p.${hist}'))`
      );
      const presenca = async (c: Cliente) => ((await c.pedir('GET', `docs/presenca?espaco=${esp}`)).dados['presenca'] as { doc: string }[]).map((p) => p.doc);
      expect(await presenca(davi.c)).toEqual(['c.nota', `p.${hist}`]);
      expect(await presenca(ana.c)).toEqual([...fechadas, 'c.nota', `p.${hist}`].sort().slice(0, 500));
      escoposDoDavi(`["capa", "cap:${FECHADA}"]`);
      expect(await presenca(davi.c)).toEqual([...fechadas, 'c.nota'].sort().slice(0, 500));

      expect((await ana.c.pedir('POST', 'docs/apagar', { espaco: esp })).dados['ok']).toBe(true);
    }, 120_000);

    it('B7-2 (0.24.0): o administrador cuida da lista, o caps, o coautor fora do historia e os nomes só no servidor', async () => {
      const bia = await novaPessoa('Bia B7', 'bia-b7@exemplo.local', 'senha da Bia B7');
      const esp = novoEspaco();
      const sal = sais.get(esp) as string;
      const TAG1 = '1111111111111111';
      const TAG2 = '2222222222222222';
      const TAG3 = '3333333333333333';
      const hist = novoDoc();
      const plan = `p.${hist}`;
      const cena1 = `k.${TAG1}.${novoDoc()}`;
      const cena2 = `k.${TAG2}.${novoDoc()}`;
      const cena3 = `k.${TAG3}.${novoDoc()}`;
      const g1 = chaveDeCaixa(ana.k.semente, 1);
      const e1 = epocaSeguinte(0, 1) as number;
      const e2 = epocaSeguinte(e1, 1) as number;
      const e3 = epocaSeguinte(e2, 1) as number;
      const doDono = (escopo: string, epoca = e1, fechado = false) => chaveDeEscopoDoDono(g1.segredo, esp, escopo, epoca, fechado, 2);
      const para = (k: ReturnType<typeof doDono>, p: { k: Chaves }) => entregarEscopo(k, declararCaixa(p.k.semente, 1))!;
      const pessoa = (p: { k: Chaves }) => publicasParaJson(p.k.pessoa.publicas);
      const doc = (d: string, epoca = e1) => chaveDoDocNoEscopo(doDono('capa').chave, d, epoca);
      const aceito = async (c: Cliente, entrada: unknown) => expect((await mandar(c, esp, entrada)).dados).toMatchObject({ ok: true });
      const comArvore = async (p: { k: Chaves }, acao: Parameters<typeof montarEntradaComArvore>[3], campos: Parameters<typeof montarEntradaComArvore>[4]) =>
        montarEntradaComArvore(quem(p), esp, await ultimo(ana.c, esp), acao, campos);
      /** O convite assinado por `quem` e o aceite de `p`, com as chaves que `p` recebe ao entrar. */
      const entrar = async (de: { c: Cliente; k: Chaves }, p: { c: Cliente; k: Chaves }, papel: Papel, escopos: string[], chaves: string[]) => {
        const s = novoSegredoDeConvite();
        const cv = await comArvore(de, 'convite', { papel, escopos, codigo: s.codigo, ate: Date.now() + 60_000 });
        await aceito(de.c, cv);
        const g = chaveDeCaixa(p.k.semente, 1);
        await aceito(
          p.c,
          await comArvore(p, 'aceita', {
            pessoa: pessoa(p),
            papel,
            escopos,
            alvo: cv.n,
            segredo: b64(s.segredo),
            chaves: chaves.map((esc) => entregarEscopoParaMim(doDono(esc), p.k.pessoa.endereco, 1, g.publica)),
          }),
        );
      };
      const docsDe = async (c: Cliente) => ((await c.pedir('GET', `docs/fronteira?espaco=${esp}`)).dados['docs'] as { doc: string }[]).map((d) => d.doc).sort();
      const env = (p: { k: Chaves }, d: string, seq = 1, tipo?: 'base') => envelope({ aparelho: p.k.aparelho, doc: d, chave: doc(d), seq, ...(tipo ? { tipo } : {}) });
      const mandarEnv = async (p: { c: Cliente; k: Chaves }, d: string, seq = 1) => resultados((await enviar(p.c, esp, [env(p, d, seq)])).dados)[0];
      const base = async (p: { c: Cliente; k: Chaves }, d: string, seq = 1) => {
        const b = env(p, d, seq, 'base');
        return (await p.c.pedir('POST', 'docs/base', { espaco: esp, id: b.id, parte: 0, partes: 1, b: paraBase64url(b.bytes) })).dados;
      };

      expect(await mandarEnv(ana, hist)).toMatchObject({ r: 'aceito' });
      await aceito(ana.c, montarEntradaComArvore(quem(ana), esp, null, 'dono', { pessoa: pessoa(ana), papel: 'dono', sal, epoca: e1 }));
      // o dono faz o Leo administrador; o administrador convida a Bia (coautora, '*') e o Caio (comentador, capa e caps)
      await entrar(ana, leo, 'admin', ['*'], ['abertos']);
      expect(sql(`SELECT m.papel FROM doc_membros m JOIN doc_espacos e ON e.id = m.espaco_id JOIN contas c ON c.id = m.conta_id WHERE e.nome = '${esp}' AND c.email = 'leo-x4@exemplo.local'`)).toBe('admin');
      await entrar(leo, bia, 'escritor', ['*'], ['abertos']);
      await entrar(leo, caio, 'comentador', ['capa', 'caps'], ['capa', 'caps']);
      await entrar(ana, davi, 'leitor', ['capa', 'caps'], ['capa', 'caps']);

      // o que só o dono faz: outro administrador, e nada tem o dono como alvo
      const sx = novoSegredoDeConvite();
      expect(erroDe(await mandar(leo.c, esp, await comArvore(leo, 'convite', { papel: 'admin', escopos: ['*'], codigo: sx.codigo, ate: Date.now() + 60_000 })))).toBe('quem');
      expect(erroDe(await mandar(leo.c, esp, await comArvore(leo, 'papel', { pessoa: pessoa(ana), papel: 'leitor', escopos: ['capa'] })))).toBe('regra');
      // o editor saiu dos convites da árvore 2; o administrador só com ['*']
      expect(erroDe(await mandar(ana.c, esp, await comArvore(ana, 'convite', { papel: 'editor', escopos: ['*'], codigo: sx.codigo, ate: Date.now() + 60_000 })))).toBe('regra');
      expect(erroDe(await mandar(ana.c, esp, await comArvore(ana, 'convite', { papel: 'admin', escopos: ['capa'], codigo: sx.codigo, ate: Date.now() + 60_000 })))).toBe('regra');
      // quem não cuida da lista nem chega ao `aplicar`
      expect(await mandar(bia.c, esp, await comArvore(bia, 'convite', { papel: 'leitor', escopos: ['capa'], codigo: sx.codigo, ate: Date.now() + 60_000 }))).toMatchObject({ status: 403, dados: { erro: 'quem' } });
      // o administrador muda o papel do Davi e entrega a chave do plano, de uma época que já existe
      await aceito(leo.c, await comArvore(leo, 'papel', { pessoa: pessoa(davi), papel: 'leitor', escopos: ['capa', 'caps', 'plan'], chaves: [para(doDono('plan'), davi)] }));
      // a chave de uma época que ainda não existe (revisão de segurança da B7-1): `regra`
      const futura = sortearChaveDeEscopo(esp, 'abertos', e3);
      expect(erroDe(await mandar(leo.c, esp, await comArvore(leo, 'papel', { pessoa: pessoa(bia), papel: 'escritor', escopos: ['*'], chaves: [para(futura, bia)] })))).toBe('regra');

      // o dono fecha o capítulo 2 e o entrega ao administrador
      await aceito(ana.c, await comArvore(ana, 'escopo', { escopo: `cap:${TAG2}`, fechado: true, epoca: e2, chaves: [para(doDono(`cap:${TAG2}`, e2, true), leo)] }));
      for (const d of [plan, cena1, cena3]) expect(await mandarEnv(ana, d)).toMatchObject({ r: 'aceito' });
      expect(await mandarEnv(ana, cena2)).toMatchObject({ r: 'aceito' });

      // quem vê o quê: o administrador tudo; a coautora sem o fechado; o `caps` os capítulos abertos, também o 3 que veio
      // depois, sem o plano e sem o fechado; o plano do Davi veio pela entrega do administrador
      expect(await docsDe(leo.c)).toEqual([hist, plan, cena1, cena2, cena3].sort());
      expect(await docsDe(bia.c)).toEqual([hist, plan, cena1, cena3].sort());
      expect(await docsDe(caio.c)).toEqual([hist, cena1, cena3].sort());
      expect(await docsDe(davi.c)).toEqual([hist, plan, cena1, cena3].sort());

      // quem escreve e quem faz base (X13-7: quem escreve no documento): a coautora com '*' não, no `historia`; o administrador sim
      expect(await mandarEnv(bia, hist)).toEqual({ r: 'recusado', motivo: 'sem-permissao' });
      expect(await mandarEnv(bia, cena1)).toMatchObject({ r: 'aceito' });
      expect(await base(bia, hist)).toMatchObject({ r: 'recusado', motivo: 'sem-permissao' });
      expect(await mandarEnv(leo, hist)).toMatchObject({ r: 'aceito' });
      expect(await base(leo, cena2)).toMatchObject({ completa: true, r: 'aceito' });
      expect(await mandarEnv(caio, cena3)).toEqual({ r: 'recusado', motivo: 'sem-permissao' });
      expect(await mandarEnv(caio, `c.${TAG3}.${novoDoc()}`)).toMatchObject({ r: 'aceito' });

      // os nomes só no servidor (DEC-P097): comentador e leitor não recebem o nome um do outro; o resto vai inteiro
      const nomes = async (c: Cliente) => {
        const r = (await c.pedir('GET', `docs/membros?espaco=${esp}`)).dados;
        expect((r['registro'] as unknown[]).length).toBe(Number(sql(`SELECT COUNT(*) FROM doc_registro r JOIN doc_espacos e ON e.id = r.espaco_id WHERE e.nome = '${esp}'`)));
        return Object.keys(r['nomes'] as Record<string, string>).sort();
      };
      const todos = [ana, leo, bia, caio, davi].map((p) => p.k.pessoa.endereco).sort();
      const sem = (p: { k: Chaves }) => todos.filter((x) => x !== p.k.pessoa.endereco);
      expect(await nomes(ana.c)).toEqual(todos);
      expect(await nomes(leo.c)).toEqual(todos);
      expect(await nomes(bia.c)).toEqual(todos);
      expect(await nomes(caio.c)).toEqual(sem(davi));
      expect(await nomes(davi.c)).toEqual(sem(caio));
      const rCaio = (await caio.c.pedir('GET', `docs/membros?espaco=${esp}`)).dados;
      expect((rCaio['nomes'] as Record<string, string>)[leo.k.pessoa.endereco]).toBe('Leo X4');
      // os aparelhos de todos continuam indo (o aparelho precisa deles para conferir quem escreve)
      expect(JSON.stringify(rCaio['aparelhos'])).toContain((davi.k.certificado as { assinatura: string }).assinatura);

      // o administrador tira o Davi numa época sorteada: sem a chave do dono, `regra`; com ela, sai
      const ab3 = sortearChaveDeEscopo(esp, 'abertos', e3);
      const cap3 = sortearChaveDeEscopo(esp, `cap:${TAG2}`, e3);
      const semDono = [para(ab3, leo), para(cap3, leo), para(ab3, bia)];
      expect(erroDe(await mandar(leo.c, esp, await comArvore(leo, 'sai', { pessoa: pessoa(davi), epoca: e3, chaves: semDono })))).toBe('regra');
      await aceito(leo.c, await comArvore(leo, 'sai', { pessoa: pessoa(davi), epoca: e3, chaves: [...semDono, para(ab3, ana), para(cap3, ana)] }));
      expect((await davi.c.pedir('GET', `docs/membros?espaco=${esp}`)).dados).toEqual({ ok: false, erro: 'espaco' });
      // depois de sair, o leitor que saiu também fica sem nome para o comentador
      expect(await nomes(caio.c)).toEqual(sem(davi));

      // o administrador sai como qualquer um; apagar a história inteira é só do dono
      expect(await leo.c.pedir('POST', 'docs/apagar', { espaco: esp })).toMatchObject({ status: 403, dados: { erro: 'dono' } });
      // B7-3 (0.24.1): e o convite que ele deixou aberto cai com ele, então não serve para voltar
      const dele = novoSegredoDeConvite();
      const cvDele = await comArvore(leo, 'convite', { papel: 'escritor', escopos: ['*'], codigo: dele.codigo, ate: Date.now() + 60_000 });
      await aceito(leo.c, cvDele);
      const verODele = async () => (await leo.c.pedir('POST', 'docs/convite', { espaco: esp, n: cvDele.n, segredo: b64(dele.segredo) })).dados;
      await aceito(leo.c, await comArvore(leo, 'sair', { pessoa: pessoa(leo) }));
      expect((await leo.c.pedir('GET', `docs/fronteira?espaco=${esp}`)).dados['erro']).toBe('espaco');
      expect(await verODele()).toEqual({ ok: false, erro: 'convite' });
      const voltar = await comArvore(leo, 'aceita', {
        pessoa: pessoa(leo),
        papel: 'escritor',
        escopos: ['*'],
        alvo: cvDele.n,
        segredo: b64(dele.segredo),
        chaves: [entregarEscopoParaMim(ab3, leo.k.pessoa.endereco, 1, chaveDeCaixa(leo.k.semente, 1).publica)],
      });
      expect(erroDe(await mandar(leo.c, esp, voltar))).toBe('regra');
      expect((await ana.c.pedir('POST', 'docs/apagar', { espaco: esp })).dados['ok']).toBe(true);
    }, 180_000);

    it('B7-2b (0.24.2): a conta que troca de pessoa sai dos espaços dos outros, fica com os dela e só volta por convite', async () => {
      const SENHA = 'senha da Eva B7';
      const eva = await novaPessoa('Eva B7', 'eva-b7@exemplo.local', SENHA);
      const contaEva = sql(`SELECT id FROM contas WHERE email = 'eva-b7@exemplo.local'`);
      const esp = novoEspaco();
      const espId = () => sql(`SELECT id FROM doc_espacos WHERE nome = '${esp}'`);
      const hist = novoDoc();
      const chave = novaChaveDeDocumento(hist);
      const pessoa = (p: { k: Chaves }) => publicasParaJson(p.k.pessoa.publicas);
      const e1 = epocaSeguinte(0, 1) as number;
      const deEva = () => sql(`SELECT papel FROM doc_membros WHERE espaco_id = ${espId()} AND conta_id = ${contaEva}`);
      /** A Ana convida, e a pessoa aceita com as chaves `k` (as entregas não contam para a ponte). */
      const entrar = async (p: { c: Cliente; k: Chaves }, papel: Papel, escopos: string[]) => {
        const s = novoSegredoDeConvite();
        const cv = montarEntradaComArvore(quem(ana), esp, await ultimo(ana.c, esp), 'convite', { papel, escopos, codigo: s.codigo, ate: Date.now() + 60_000 });
        expect((await mandar(ana.c, esp, cv)).dados).toMatchObject({ ok: true });
        const ac = montarEntradaComArvore(quem(p), esp, await ultimo(ana.c, esp), 'aceita', { pessoa: pessoa(p), papel, escopos, alvo: cv.n, segredo: b64(s.segredo) });
        expect((await mandar(p.c, esp, ac)).dados).toMatchObject({ ok: true });
      };

      // o espaço da Ana, com a Eva administradora e o Caio leitor; e um espaço da própria Eva
      const doHist = cadeia(ana.k.aparelho, hist, chave, 1);
      expect(resultados((await enviar(ana.c, esp, doHist)).dados)[0]?.r).toBe('aceito');
      const dono = montarEntradaComArvore(quem(ana), esp, null, 'dono', { pessoa: pessoa(ana), papel: 'dono', sal: sais.get(esp) as string, epoca: e1 });
      expect((await mandar(ana.c, esp, dono)).dados).toMatchObject({ ok: true });
      await entrar(eva, 'admin', ['*']);
      await entrar(caio, 'leitor', ['capa']);
      const meu = novoEspacoDaPessoa(eva.k.pessoa.endereco);
      sais.set(meu.nome, meu.sal);
      const meuDoc = novoDoc();
      expect(resultados((await enviar(eva.c, meu.nome, cadeia(eva.k.aparelho, meuDoc, novaChaveDeDocumento(meuDoc), 1))).dados)[0]?.r).toBe('aceito');
      const presente = envelope({ aparelho: eva.k.aparelho, doc: hist, chave, seq: 0, tipo: 'presenca' });
      expect((await eva.c.pedir('POST', 'docs/presenca', { espaco: esp, envelope: paraBase64url(presente.bytes) })).dados['ok']).toBe(true);
      expect((await eva.c.pedir('GET', `docs/mudancas?espaco=${esp}&desde=0`)).dados['ok']).toBe(true);

      // com o cofre trancado (e a espera de 72 h já passada), a conta começa uma pessoa nova
      sql(`UPDATE id_cofres SET trancado = 1 WHERE conta_id = ${contaEva}`);
      const kdf = (((await eva.c.pedir('GET', 'chaves/eu')).dados['chaves']) as { kdf: ParametrosDaSenha }).kdf;
      const nova = await fazerChaves(eva.c, SENHA, { kdf });
      const troca = await eva.c.pedir('POST', 'chaves/pessoa', { entrar: nova.chaves.entrar, chaves: nova.chaves });
      expect(troca.dados['ok']).toBe(true);
      expect(nova.pessoa.endereco).not.toBe(eva.k.pessoa.endereco);
      const evaNova = { c: eva.c, k: nova };

      // nem lê, nem escreve, nem cuida da lista; a presença do aparelho de antes saiu
      expect(deEva()).toBe('');
      for (const rota of ['docs/mudancas', 'docs/fronteira', 'docs/membros', 'docs/presenca']) {
        expect(await evaNova.c.pedir('GET', `${rota}?espaco=${esp}&desde=0`)).toMatchObject({ status: 404, dados: { erro: 'espaco' } });
      }
      expect((await enviar(evaNova.c, esp, cadeia(nova.aparelho, hist, chave, 1))).dados['ok']).toBe(false);
      const convite = montarEntradaComArvore(quem(evaNova), esp, await ultimo(ana.c, esp), 'convite', { papel: 'leitor', escopos: ['capa'], codigo: novoSegredoDeConvite().codigo, ate: Date.now() + 60_000 });
      expect(erroDe(await mandar(evaNova.c, esp, convite))).toBe('quem');
      expect((await ana.c.pedir('GET', `docs/presenca?espaco=${esp}`)).dados['presenca']).toEqual([]);
      // o espaço dela continua dela, e os outros membros da Ana ficam
      expect(((await evaNova.c.pedir('GET', 'docs/espacos')).dados['espacos'] as { espaco: string }[])).toHaveLength(1);
      expect((await evaNova.c.pedir('GET', `docs/fronteira?espaco=${meu.nome}`)).dados['ok']).toBe(true);
      expect((await caio.c.pedir('GET', `docs/fronteira?espaco=${esp}`)).dados['ok']).toBe(true);

      // convidada de novo, a pessoa nova entra; tirar a pessoa de antes pela lista não mexe na nova
      await entrar(evaNova, 'leitor', ['capa']);
      expect(deEva()).toBe('leitor');
      const e2 = epocaSeguinte(e1, 1) as number;
      const sai = montarEntradaComArvore(quem(ana), esp, await ultimo(ana.c, esp), 'sai', { pessoa: pessoa(eva), epoca: e2 });
      expect((await mandar(ana.c, esp, sai)).dados).toMatchObject({ ok: true });
      expect(deEva()).toBe('leitor');

      expect((await ana.c.pedir('POST', 'docs/apagar', { espaco: esp })).dados['ok']).toBe(true);
    }, 180_000);
  });

  describe('X13-6: o marco da saída e a lista que chega inteira (membros §8 e §9)', () => {
    type Pessoa = { c: Cliente; k: Chaves };
    let caio: Pessoa;
    let davi: Pessoa;
    beforeAll(async () => {
      caio = await novaPessoa('Caio X13', 'caio-x13@exemplo.local', 'senha do Caio X13');
      davi = await novaPessoa('Davi X13', 'davi-x13@exemplo.local', 'senha do Davi X13');
    }, 60_000);
    const publicas = (p: Pessoa) => publicasParaJson(p.k.pessoa.publicas);
    const registro = async (c: Cliente, esp: string) => (await c.pedir('GET', `docs/membros?espaco=${esp}`)).dados['registro'] as EntradaDeMembros[];
    const levar = (c: Cliente, esp: string, lista: unknown) => c.pedir('POST', 'docs/membros', { espaco: esp, registro: lista });
    const ponta = (l: readonly EntradaDeMembros[]) => ({ n: l.length, id: idDaEntrada(l.at(-1)!) });
    /** Mais uma entrada numa lista que só existe aqui: o que aconteceu em outro servidor. */
    const mais = (l: readonly EntradaDeMembros[], de: Pessoa, esp: string, v: 1 | 2, acao: EntradaDeMembros['acao'], campos: CamposDaEntrada): EntradaDeMembros[] => [
      ...l,
      (v === 1 ? montarEntrada : montarEntradaComArvore)(quem(de), esp, ponta(l), acao as never, campos as never) as EntradaDeMembros,
    ];
    /** Um espaço da Ana com a lista, já com estas pessoas dentro. */
    async function comLista(v: 1 | 2, dentro: readonly [Pessoa, Papel][]) {
      const esp = novoEspaco();
      const inicio = novoDoc();
      const epoca = v === 1 ? 0 : (epocaSeguinte(0, 1) as number);
      const entrada = (de: Pessoa, u: { n: number; id: string } | null, acao: EntradaDeMembros['acao'], campos: CamposDaEntrada) =>
        (v === 1 ? montarEntrada : montarEntradaComArvore)(quem(de), esp, u, acao as never, campos as never);
      const escopos = v === 1 ? {} : { escopos: ['*'] };
      expect(resultados((await enviar(ana.c, esp, cadeia(ana.k.aparelho, inicio, novaChaveDeDocumento(inicio), 1))).dados)[0]?.r).toBe('aceito');
      expect((await mandar(ana.c, esp, entrada(ana, null, 'dono', { pessoa: publicas(ana), papel: 'dono', sal: sais.get(esp) as string, epoca }))).dados).toMatchObject({ ok: true });
      for (const [p, papel] of dentro) {
        const s = novoSegredoDeConvite();
        const cv = entrada(ana, await ultimo(ana.c, esp), 'convite', { papel, ...escopos, codigo: s.codigo, ate: Date.now() + 60_000 });
        expect((await mandar(ana.c, esp, cv)).dados).toMatchObject({ ok: true });
        const ac = entrada(p, await ultimo(ana.c, esp), 'aceita', { pessoa: publicas(p), papel, ...escopos, alvo: cv.n, segredo: b64(s.segredo) });
        expect((await mandar(p.c, esp, ac)).dados).toMatchObject({ ok: true });
      }
      return esp;
    }
    const fim = (e: Envelope) => ({ doc: e.doc, aparelho: e.aparelho, seq: e.seq, id: e.id });
    const guardados = async (c: Cliente, esp: string, doc: string) =>
      ((await c.pedir('GET', `docs/mudancas?espaco=${esp}&desde=0`)).dados['envelopes'] as { b: string }[])
        .map((x) => lerEnvelope(doBase64url(x.b)!)!)
        .filter((x) => x.doc === doc)
        .map((x) => x.id);
    const bytes = (esp: string) => Number(sql(`SELECT bytes FROM doc_espacos WHERE nome = '${esp}'`));
    const depoisDe = (epoca: number) => epocaSeguinte(epoca, 1) as number;

    it.each([1, 2] as const)('v: %i, a entrada marco: quem assina, o que falta nela, e o que passa dela sai do servidor', async (v) => {
      const esp = await comLista(v, v === 1 ? [[leo, 'editor']] : [[leo, 'escritor'], [caio, 'escritor']]);
      const entrada = async (acao: EntradaDeMembros['acao'], campos: CamposDaEntrada, de: Pessoa = ana) =>
        (v === 1 ? montarEntrada : montarEntradaComArvore)(quem(de), esp, await ultimo(ana.c, esp), acao as never, campos as never);
      const doc = v === 1 ? novoDoc() : `k.0011223344556677.${novoDoc()}`;
      const chave = novaChaveDeDocumento(doc);
      const doLeo = cadeia(leo.k.aparelho, doc, chave, 3);
      const daAna = cadeia(ana.k.aparelho, doc, chave, 2);
      expect(resultados((await enviar(leo.c, esp, doLeo)).dados).map((x) => x.r)).toEqual(['aceito', 'aceito', 'aceito']);
      expect(resultados((await enviar(ana.c, esp, daAna)).dados).map((x) => x.r)).toEqual(['aceito', 'aceito']);
      // ninguém saiu: não há o que marcar
      expect(erroDe(await mandar(ana.c, esp, await entrada('marco', { marco: [] })))).toBe('regra');
      expect((await mandar(ana.c, esp, await entrada('sai', { pessoa: publicas(leo), epoca: depoisDe(v === 1 ? 0 : 2 ** 20) }))).dados).toMatchObject({ ok: true });
      if (v === 2) expect(erroDe(await mandar(caio.c, esp, await entrada('marco', { marco: [] }, caio)))).toBe('quem');

      // o que o servidor tem a mais, com a prova; só de quem saiu
      const certa = montarMarco(esp, [fim(doLeo[2]!)]);
      expect(certa).toEqual([[docNoMarco(esp, doc), leo.k.aparelho.endereco, 3, provaDe(doLeo[2]!.id)]]);
      for (const marco of [[], montarMarco(esp, [fim(doLeo[1]!)])]) {
        expect(await mandar(ana.c, esp, await entrada('marco', { marco }))).toMatchObject({ status: 409, dados: { ok: false, erro: 'atrasado', linhas: certa } });
      }
      // a forma
      for (const marco of [[...certa, ...certa], [[...certa[0]!.slice(0, 2), 0, certa[0]![3]]], [[...certa[0]!.slice(0, 2), SEQ_NO_MARCO + 1, certa[0]![3]]]]) {
        expect(erroDe(await mandar(ana.c, esp, { ...(await entrada('marco', { marco: certa })), marco }))).toBe('formato');
      }
      expect(await guardados(ana.c, esp, doc)).toHaveLength(5);

      // aceito, e o terceiro do Leo não era o que a Ana viu: sai, e a cota volta
      const antes = bytes(esp);
      const outra = [[certa[0]![0], certa[0]![1], 3, '0'.repeat(16)]] as unknown as typeof certa;
      expect((await mandar(ana.c, esp, await entrada('marco', { marco: outra }))).dados).toMatchObject({ ok: true });
      expect(await guardados(ana.c, esp, doc)).toEqual([...doLeo.slice(0, 2), ...daAna].map((e) => e.id));
      expect(bytes(esp)).toBe(antes - doLeo[2]!.bytes.length);
      // assinado, não se assina de novo; e a lista lida pelo app confere
      expect(erroDe(await mandar(ana.c, esp, await entrada('marco', { marco: certa })))).toBe('regra');
      expect(lerRegistro(esp, await registro(ana.c, esp))).toMatchObject({ ok: true });
      expect((await ana.c.pedir('POST', 'docs/apagar', { espaco: esp })).dados['ok']).toBe(true);
    }, 120_000);

    it('quem saiu com um número acima do teto, ou com o marco já cheio, não impede que ele seja assinado', async () => {
      const esp = await comLista(1, [[leo, 'editor']]);
      const [doc, outro] = [novoDoc(), novoDoc()];
      expect(resultados((await enviar(leo.c, esp, cadeia(leo.k.aparelho, doc, novaChaveDeDocumento(doc), 1))).dados)[0]?.r).toBe('aceito');
      const alem = envelope({ aparelho: leo.k.aparelho, doc: outro, chave: novaChaveDeDocumento(outro), seq: 1 });
      expect(resultados((await enviar(leo.c, esp, [alem])).dados)[0]?.r).toBe('aceito');
      sql(`UPDATE doc_envelopes SET aseq = ${SEQ_NO_MARCO + 5} WHERE id = '${alem.id}'`);
      let lista = await registro(ana.c, esp);
      lista = mais(lista, ana, esp, 1, 'sai', { pessoa: publicas(leo), epoca: depoisDe(0) });
      expect((await mandar(ana.c, esp, lista.at(-1))).dados).toMatchObject({ ok: true });
      // 8192 linhas de outros documentos: entra como está, e o que não está nela sai
      const cheio = montarMarco(esp, Array.from({ length: LINHAS_NO_MARCO }, (_, i) => ({ doc: `x${i}`, aparelho: leo.k.aparelho.endereco, seq: 9, id: alem.id })));
      expect(cheio).toHaveLength(LINHAS_NO_MARCO);
      expect((await mandar(ana.c, esp, mais(lista, ana, esp, 1, 'marco', { marco: cheio }).at(-1))).dados).toMatchObject({ ok: true });
      expect([await guardados(ana.c, esp, doc), await guardados(ana.c, esp, outro)]).toEqual([[], []]);
      expect((await ana.c.pedir('POST', 'docs/apagar', { espaco: esp })).dados['ok']).toBe(true);
    }, 120_000);

    it('o servidor que ficou sem internet: a lista chega por um membro, e quem foi tirado no outro não escreve mais ali', async () => {
      const esp = await comLista(1, [[leo, 'editor'], [caio, 'editor']]);
      const doc = novoDoc();
      const k0 = novaChaveDeDocumento(doc);
      const doLeo = cadeia(leo.k.aparelho, doc, k0, 4);
      expect(resultados((await enviar(leo.c, esp, doLeo.slice(0, 2))).dados).map((x) => x.r)).toEqual(['aceito', 'aceito']);
      const deAntes = await registro(ana.c, esp);

      // no outro servidor, a Ana tirou o Leo e assinou o marco; neste, que não sabe, ele continua escrevendo
      const tirado = mais(mais(deAntes, ana, esp, 1, 'sai', { pessoa: publicas(leo), epoca: depoisDe(0) }), ana, esp, 1, 'marco', { marco: montarMarco(esp, [fim(doLeo[1]!)]) });
      const antes = bytes(esp);
      expect(resultados((await enviar(leo.c, esp, [doLeo[2]!])).dados)[0]?.r).toBe('aceito');
      expect(await guardados(caio.c, esp, doc)).toHaveLength(3);

      // quem não é membro aqui não traz lista nenhuma
      expect(await levar(davi.c, esp, tirado)).toMatchObject({ status: 404, dados: { erro: 'espaco' } });
      expect((await caio.c.pedir('POST', 'docs/membros', { espaco: esp, registro: tirado }, true)).dados['erro']).toBe('csrf');
      // o Caio traz: o Leo sai, o que ele escreveu depois do marco também, e a cota volta
      expect((await levar(caio.c, esp, tirado)).dados).toEqual({ ok: true, ficou: 'nova', ...ponta(tirado) });
      expect(await registro(caio.c, esp)).toEqual(tirado);
      expect(await guardados(caio.c, esp, doc)).toEqual(doLeo.slice(0, 2).map((e) => e.id));
      expect(bytes(esp)).toBe(antes);
      expect(await leo.c.pedir('GET', `docs/mudancas?espaco=${esp}`)).toMatchObject({ status: 404, dados: { erro: 'espaco' } });
      expect((await enviar(leo.c, esp, [doLeo[2]!])).dados['ok']).toBe(false);
      // também não entra pelo Caio, na época antiga
      expect(resultados((await enviar(caio.c, esp, doLeo.slice(2))).dados)).toEqual([
        { r: 'recusado', motivo: 'desconhecido' },
        { r: 'recusado', motivo: 'desconhecido' },
      ]);

      // a mesma de novo, a que ficou para trás e a do próprio Leo não mudam nada
      expect(erroDe(await levar(leo.c, esp, deAntes))).toBe('espaco');
      for (const l of [tirado, deAntes, deAntes.slice(0, 1)]) {
        expect((await levar(caio.c, esp, l)).dados).toEqual({ ok: true, ficou: 'guardada', ...ponta(tirado) });
      }
      expect((await ana.c.pedir('POST', 'docs/apagar', { espaco: esp })).dados['ok']).toBe(true);
    }, 120_000);

    it.each([1, 2] as const)('X13-9: v: %i, quem chega de outro servidor volta aos espaços cuja lista já o tinha; quem já saiu dela, não', async (v) => {
      const esp = await comLista(v, [[leo, v === 1 ? 'editor' : 'escritor']]);
      const doc = v === 1 ? novoDoc() : `k.0011223344556677.${novoDoc()}`;
      const doLeo = cadeia(leo.k.aparelho, doc, novaChaveDeDocumento(doc), 1);
      expect(resultados((await enviar(leo.c, esp, doLeo)).dados)[0]?.r).toBe('aceito');
      // no outro servidor, duas pessoas sem conta aqui entraram, e uma delas já saiu
      const deFora = () => {
        const semente = pessoaNova('pt').kit.semente;
        const pessoa = identidadeDaSemente(semente);
        const aparelho = novoAparelho().identidade;
        return { semente, k: { pessoa, aparelho, certificado: apresentarAparelho(pessoa, aparelho, 'Da casa') } };
      };
      const [gil, hana] = [deFora(), deFora()];
      const escopos = v === 1 ? {} : { escopos: ['*'] };
      const papel: Papel = v === 1 ? 'editor' : 'escritor';
      const passo = (l: EntradaDeMembros[], p: { k: Pick<Chaves, 'pessoa' | 'aparelho' | 'certificado'> }, acao: EntradaDeMembros['acao'], campos: CamposDaEntrada) =>
        [...l, (v === 1 ? montarEntrada : montarEntradaComArvore)({ identidade: p.k.aparelho, certificado: p.k.certificado }, esp, ponta(l), acao as never, campos as never) as EntradaDeMembros];
      let lista = await registro(ana.c, esp);
      for (const p of [gil, hana]) {
        const s = novoSegredoDeConvite();
        lista = passo(lista, ana, 'convite', { papel, ...escopos, codigo: s.codigo, ate: Date.now() + 60_000 });
        lista = passo(lista, p, 'aceita', { pessoa: publicasParaJson(p.k.pessoa.publicas), papel, ...escopos, alvo: lista.at(-1)!.n, segredo: b64(s.segredo) });
      }
      lista = passo(lista, ana, 'sai', { pessoa: publicasParaJson(hana.k.pessoa.publicas), epoca: depoisDe(v === 1 ? 0 : 2 ** 20) });
      expect((await levar(ana.c, esp, lista)).dados).toMatchObject({ ok: true, ficou: 'nova' });
      const membros = () => sql(`SELECT COUNT(*) FROM doc_membros m JOIN doc_espacos e ON e.id = m.espaco_id WHERE e.nome = '${esp}'`);
      expect(membros()).toBe('2');

      const chegar = (nome: string, p: ReturnType<typeof deFora>) =>
        novaPessoa(`${nome} v${v}`, `${nome}-x139-${v}@exemplo.local`, `senha de ${nome}`, {
          semente: p.semente,
          aparelho: p.k.aparelho,
          trazida: { caixa: declararCaixa(p.semente, 1), declaracoes: [], aparelhos: [] },
        });
      const { c: cGil } = await chegar('gil', gil);
      expect(membros()).toBe('3');
      expect((await cGil.pedir('GET', `docs/membros?espaco=${esp}`)).dados).toMatchObject({ ok: true, papel });
      expect(await guardados(cGil, esp, doc)).toEqual(doLeo.map((e) => e.id));
      expect(resultados((await enviar(cGil, esp, cadeia(gil.k.aparelho, doc, novaChaveDeDocumento(doc), 1))).dados)[0]?.r).toBe('aceito');
      const { c: cHana } = await chegar('hana', hana);
      expect(membros()).toBe('3');
      expect(await cHana.pedir('GET', `docs/mudancas?espaco=${esp}`)).toMatchObject({ status: 404, dados: { erro: 'espaco' } });
      expect((await ana.c.pedir('POST', 'docs/apagar', { espaco: esp })).dados['ok']).toBe(true);
    }, 120_000);

    it('dois ramos: fica o da dona, seja qual for o que chegou antes; o do administrador que perdeu não volta', async () => {
      const esp = await comLista(2, [[caio, 'admin'], [leo, 'escritor']]);
      const comum = await registro(ana.c, esp);
      // aqui, o Caio (administrador) fechou um capítulo e convidou; no outro servidor, a Ana tirou o Leo
      const kCap = sortearChaveDeEscopo(esp, 'cap:0011223344556677', depoisDe(2 ** 20));
      const fecha = montarEntradaComArvore(quem(caio), esp, ponta(comum), 'escopo', {
        escopo: kCap.escopo,
        fechado: true,
        epoca: kCap.epoca,
        chaves: [entregarEscopo(kCap, declararCaixa(ana.k.semente, 1))!, entregarEscopo(kCap, declararCaixa(caio.k.semente, 1))!],
      });
      expect((await mandar(caio.c, esp, fecha)).dados).toMatchObject({ ok: true });
      const doCaio = mais([...comum, fecha], caio, esp, 2, 'convite', { papel: 'leitor', escopos: ['capa'], codigo: novoSegredoDeConvite().codigo, ate: Date.now() + 60_000 });
      expect((await mandar(caio.c, esp, doCaio.at(-1))).dados).toMatchObject({ ok: true });
      expect(JSON.parse(sql(`SELECT escopos_fechados FROM doc_espacos WHERE nome = '${esp}'`))).toEqual([kCap.escopo]);
      const daAna = mais(comum, ana, esp, 2, 'sai', { pessoa: publicas(leo), epoca: depoisDe(2 ** 20) });

      expect((await levar(ana.c, esp, daAna)).dados).toEqual({ ok: true, ficou: 'nova', ...ponta(daAna) });
      expect(await registro(caio.c, esp)).toEqual(daAna);
      expect(sql(`SELECT COALESCE(escopos_fechados, 'nada') FROM doc_espacos WHERE nome = '${esp}'`)).toBe('nada');
      expect(sql(`SELECT COUNT(*) FROM doc_membros m JOIN doc_espacos s ON s.id = m.espaco_id WHERE s.nome = '${esp}'`)).toBe('2');
      expect(await leo.c.pedir('GET', `docs/fronteira?espaco=${esp}`)).toMatchObject({ status: 404 });
      expect((await levar(caio.c, esp, doCaio)).dados).toEqual({ ok: true, ficou: 'guardada', ...ponta(daAna) });
      expect((await ana.c.pedir('POST', 'docs/apagar', { espaco: esp })).dados['ok']).toBe(true);
    }, 120_000);

    it('a lista que não confere, a de um aparelho revogado e a de outra pessoa dona não entram; e há um limite por hora', async () => {
      const esp = await comLista(2, [[caio, 'admin']]);
      const comum = await registro(ana.c, esp);
      const convite = { papel: 'leitor' as const, escopos: ['capa'], codigo: novoSegredoDeConvite().codigo, ate: Date.now() + 60_000 };
      const doCaio = mais(comum, caio, esp, 2, 'convite', convite);
      sql('DELETE FROM tentativas_entrada');
      for (const l of [[], 'lista', { a: comum[0] }, null]) expect(erroDe(await levar(caio.c, esp, l))).toBe('dados');
      expect(await levar(caio.c, esp, Array.from({ length: 1001 }, () => 1))).toMatchObject({ status: 413, dados: { erro: 'muitas' } });
      expect(erroDe(await levar(caio.c, esp, [1, 2, 3, 4, 5]))).toBe('formato');
      expect(erroDe(await levar(caio.c, esp, [...comum, { ...doCaio.at(-1)!, papel: 'comentador' }]))).toBe('assinatura');
      expect(erroDe(await levar(caio.c, esp, [...comum, { ...doCaio.at(-1)!, resto: 1 }]))).toBe('formato');
      expect(erroDe(await levar(caio.c, esp, [...comum, doCaio.at(-1)!, doCaio.at(-1)!]))).toBe('ordem');
      // o marco sem ninguém fora
      expect(erroDe(await levar(caio.c, esp, mais(comum, caio, esp, 2, 'marco', { marco: [] })))).toBe('regra');
      // uma lista inteira do Caio, em que ele é o dono
      const delRei = [montarEntradaComArvore(quem(caio), esp, null, 'dono', { pessoa: publicas(caio), papel: 'dono', sal: comum[0]!.sal, epoca: comum[0]!.epoca }) as EntradaDeMembros];
      expect((await levar(caio.c, esp, delRei)).dados).toEqual({ ok: true, ficou: 'guardada', ...ponta(comum) });
      expect(await registro(ana.c, esp)).toEqual(comum);
      // o aparelho do Caio foi revogado: o que ele assina e a Ana traz não entra
      const revogado = (quando: string) => sql(`UPDATE id_aparelhos SET revogado_em = ${quando} WHERE endereco = '${caio.k.aparelho.endereco}'`);
      revogado('NOW()');
      expect(await levar(ana.c, esp, doCaio)).toMatchObject({ status: 403, dados: { erro: 'aparelho' } });
      revogado('NULL');
      expect(await registro(ana.c, esp)).toEqual(comum);
      // 30 por hora
      const pedidos = [];
      for (let i = 0; i < 31; i++) pedidos.push(await levar(ana.c, esp, comum.slice(0, 1)));
      expect(pedidos.filter((r) => r.dados['ok']).length).toBe(29);
      expect(pedidos.at(-1)).toMatchObject({ status: 429, dados: { erro: 'bloqueado', minutos: 60 } });
      sql('DELETE FROM tentativas_entrada');
      expect((await levar(ana.c, esp, doCaio)).dados).toMatchObject({ ok: true, ficou: 'nova' });
      expect((await ana.c.pedir('POST', 'docs/apagar', { espaco: esp })).dados['ok']).toBe(true);
    }, 120_000);

    it('o convite vencido: numa lista que chega inteira, só com a dona ou um administrador que responda por quem entrou', async () => {
      const esp = await comLista(2, [[davi, 'admin'], [leo, 'leitor']]);
      const escritor = { papel: 'escritor' as const, escopos: ['*'] };
      const [s1, s2] = [novoSegredoDeConvite(), novoSegredoDeConvite()];
      // os dois vencem na mesma hora, e a data de quem entrou a tempo sai dela: uma máquina lenta não muda o caso
      const vence = Date.now() + 1_500;
      /** Um link de coautor que vence logo; o número da entrada. */
      const doLink = async (codigo: string) => {
        const cv = montarEntradaComArvore(quem(ana), esp, await ultimo(ana.c, esp), 'convite', { ...escritor, codigo, ate: vence });
        expect((await mandar(ana.c, esp, cv)).dados).toMatchObject({ ok: true });
        return cv.n;
      };
      const [n1, n2] = [await doLink(s1.codigo), await doLink(s2.codigo)];
      const comum = await registro(ana.c, esp);
      const aTempo = vence - 1;
      await new Promise((ok) => setTimeout(ok, Math.max(0, vence + 200 - Date.now())));
      const papelDe = (p: Pessoa, e = esp) =>
        sql(`SELECT COALESCE(MAX(m.papel), 'fora') FROM doc_membros m JOIN doc_espacos s ON s.id = m.espaco_id JOIN id_pessoas p ON p.conta_id = m.conta_id WHERE s.nome = '${e}' AND p.endereco = '${p.k.pessoa.endereco}'`);
      /** Entrou pelo link com a data de quando ele ainda valia. */
      const aceitar = (l: readonly EntradaDeMembros[], de: Pessoa, alvo: number, segredo: Uint8Array) => [
        ...l,
        montarEntradaComArvore(quem(de), esp, ponta(l), 'aceita', { pessoa: publicas(de), ...escritor, alvo, segredo: b64(segredo) }, aTempo) as EntradaDeMembros,
      ];
      // pela rota de sempre, o relógio do servidor barra
      expect(erroDe(await mandar(caio.c, esp, aceitar(comum, caio, n1, s1.segredo).at(-1)))).toBe('regra');
      // o Leo só lê, e guardou o link: a lista que ele leva vale até a saída, e ele acaba fora
      const promovido = aceitar(mais(comum, leo, esp, 2, 'sair', { pessoa: publicas(leo) }), leo, n1, s1.segredo);
      expect((await levar(leo.c, esp, promovido)).dados).toEqual({ ok: true, ficou: 'nova', ...ponta(promovido.slice(0, -1)) });
      expect(papelDe(leo)).toBe('fora');

      // o Leo volta, para ler; o Caio entrou a tempo em outro servidor, e só a palavra do Leo não basta
      const s3 = novoSegredoDeConvite();
      const cv = montarEntradaComArvore(quem(ana), esp, await ultimo(ana.c, esp), 'convite', { papel: 'leitor', escopos: ['*'], codigo: s3.codigo, ate: Date.now() + 60_000 });
      expect((await mandar(ana.c, esp, cv)).dados).toMatchObject({ ok: true });
      const ac = montarEntradaComArvore(quem(leo), esp, await ultimo(ana.c, esp), 'aceita', { pessoa: publicas(leo), papel: 'leitor', escopos: ['*'], alvo: cv.n, segredo: b64(s3.segredo) });
      expect((await mandar(leo.c, esp, ac)).dados).toMatchObject({ ok: true });
      const daqui = await registro(ana.c, esp);
      const comCaio = aceitar(daqui, caio, n2, s2.segredo);
      expect(await levar(caio.c, esp, comCaio)).toMatchObject({ status: 404, dados: { erro: 'espaco' } });
      expect((await levar(leo.c, esp, comCaio)).dados).toEqual({ ok: true, ficou: 'guardada', ...ponta(daqui) });
      expect(papelDe(caio)).toBe('fora');
      // com uma entrada do Davi, administrador, em cima, o Leo já a leva
      const doDavi = mais(comCaio, davi, esp, 2, 'convite', { papel: 'leitor', escopos: ['*'], codigo: novoSegredoDeConvite().codigo, ate: Date.now() + 60_000 });
      expect((await levar(leo.c, esp, doDavi)).dados).toEqual({ ok: true, ficou: 'nova', ...ponta(doDavi) });
      expect([papelDe(caio), papelDe(leo)]).toEqual(['escritor', 'leitor']);

      // e a dona responde só por levá-la
      const outro = await comLista(1, [[davi, 'editor']]);
      const s4 = novoSegredoDeConvite();
      const cv4 = montarEntrada(quem(ana), outro, await ultimo(ana.c, outro), 'convite', { papel: 'editor', codigo: s4.codigo, ate: Date.now() + 1_000 });
      expect((await mandar(ana.c, outro, cv4)).dados).toMatchObject({ ok: true });
      const antes = await registro(ana.c, outro);
      const hora = Date.now();
      await new Promise((ok) => setTimeout(ok, 1_200));
      const com = [...antes, montarEntrada(quem(caio), outro, ponta(antes), 'aceita', { pessoa: publicas(caio), papel: 'editor', alvo: cv4.n, segredo: b64(s4.segredo) }, hora) as EntradaDeMembros];
      expect((await levar(davi.c, outro, com)).dados).toEqual({ ok: true, ficou: 'guardada', ...ponta(antes) });
      expect((await levar(ana.c, outro, com)).dados).toEqual({ ok: true, ficou: 'nova', ...ponta(com) });
      expect(papelDe(caio, outro)).toBe('editor');
      for (const e of [esp, outro]) expect((await ana.c.pedir('POST', 'docs/apagar', { espaco: e })).dados['ok']).toBe(true);
    }, 120_000);

    it('o fim e a volta que passam do marco perdem o efeito: o documento volta a valer, ou volta à lixeira', async () => {
      const esp = await comLista(2, [[leo, 'escritor'], [caio, 'escritor']]);
      const cenas = [0, 1].map(() => `k.0011223344556677.${novoDoc()}`);
      const [apagada, restaurada] = cenas as [string, string];
      const chaves = cenas.map((d) => novaChaveDeDocumento(d));
      const daAna = cenas.map((d, i) => cadeia(ana.k.aparelho, d, chaves[i]!, 1)[0]!);
      expect(resultados((await enviar(ana.c, esp, daAna)).dados).map((x) => x.r)).toEqual(['aceito', 'aceito']);
      const doCiclo = (de: Pessoa, i: number, seq: number, anterior: string, claro: ClaroDoCiclo) =>
        montarEnvelope({ tipo: claro.tipo, doc: cenas[i]!, epoca: 0, aparelho: de.k.aparelho.endereco, seq, anterior, chave: chaves[i]!, identidade: de.k.aparelho, conteudo: new Uint8Array(8), claro });
      const viu = (e: Envelope) => ({ [e.aparelho]: { seq: e.seq, prova: provaDe(e.id) } });
      const fimDaAna = doCiclo(ana, 1, 2, daAna[1]!.id, { tipo: 'fim', retrato: viu(daAna[1]!), documentos: null });
      expect(resultados((await enviar(ana.c, esp, [fimDaAna])).dados)[0]?.r).toBe('aceito');
      const comum = await registro(ana.c, esp);

      // o Leo, tirado no outro servidor, apaga uma cena aqui e restaura a que a Ana tinha apagado
      const fimDoLeo = doCiclo(leo, 0, 1, '', { tipo: 'fim', retrato: viu(daAna[0]!), documentos: null });
      const volta = doCiclo(leo, 1, 1, '', { tipo: 'volta', fim: fimDaAna.id });
      expect(resultados((await enviar(leo.c, esp, [fimDoLeo, volta])).dados).map((x) => x.r)).toEqual(['aceito', 'aceito']);
      const estado = (id: string) => sql(`SELECT f.estado FROM doc_fins f JOIN doc_espacos s ON s.id = f.espaco_id WHERE s.nome = '${esp}' AND f.id = '${id}'`);
      expect([estado(fimDoLeo.id), estado(fimDaAna.id)]).toEqual(['0', '1']);
      const segunda = (d: number) => envelope({ aparelho: ana.k.aparelho, doc: cenas[d]!, chave: chaves[d]!, seq: d === 0 ? 2 : 3, anterior: d === 0 ? daAna[0]!.id : fimDaAna.id });
      expect(resultados((await enviar(ana.c, esp, [segunda(0)])).dados)[0]).toMatchObject({ r: 'recusado', motivo: 'fim' });

      const tirado = mais(mais(comum, ana, esp, 2, 'sai', { pessoa: publicas(leo), epoca: depoisDe(2 ** 20) }), ana, esp, 2, 'marco', { marco: [] });
      expect((await levar(caio.c, esp, tirado)).dados).toMatchObject({ ok: true, ficou: 'nova' });
      expect([estado(fimDoLeo.id), estado(fimDaAna.id)]).toEqual(['', '0']);
      expect(sql(`SELECT COUNT(*) FROM doc_respostas r JOIN doc_espacos s ON s.id = r.espaco_id WHERE s.nome = '${esp}'`)).toBe('0');
      expect(await guardados(ana.c, esp, apagada)).toEqual([daAna[0]!.id]);
      expect(await guardados(ana.c, esp, restaurada)).toEqual([daAna[1]!.id, fimDaAna.id]);
      expect(resultados((await enviar(ana.c, esp, [segunda(0), segunda(1)])).dados).map((x) => x.r)).toEqual(['aceito', 'recusado']);
      expect((await ana.c.pedir('POST', 'docs/apagar', { espaco: esp })).dados['ok']).toBe(true);
    }, 120_000);
  });
}
