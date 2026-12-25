// SPDX-License-Identifier: MPL-2.0

/**
 * N1: o núcleo rico (`docs/notas/PLANO.md` §11.4 a §11.7), com a opção `rico`: a nota nova nasce rica; a de antes vira
 * rica ao abrir (um documento novo; a de antes sai de todo lugar); dois aparelhos convertendo juntos; o que escreveu sem
 * internet; a tranca no formato novo; o `.ekfr` 1.1.0; levar para a conta. Sem a opção, nada muda (o `notas.test.ts`).
 */
import { gravarEkfr } from '@ekfrase/arquivo/ekfr';
import { lerEnvelope } from '@ekfrase/sincronia';
import { strToU8 } from 'fflate';
import { describe, expect, it } from 'vitest';
import {
  decifrarConteudo,
  esquemaDasNotas as s,
  FORMATO_NOTAS,
  formatoDe,
  lerNotasDoEkfr,
  markdownParaRico,
  mudarRico,
  mudarTexto,
  ricoDe,
  textoDe,
  type NotasNoNucleo,
} from '../src/index.ts';
import { ate, cena, DOIS_DIAS, dormir, temConteudo } from './apoio.ts';

const RICO = { rico: true } as const;
const negrito = (t: string) => s.text(t, [s.marks['negrito']!.create()]);
const docCom = (titulo: string, ...linhas: string[]) =>
  s.node('doc', null, [s.node('titulo', { nivel: 1 }, [s.text(titulo)]), ...linhas.map((l) => s.node('paragrafo', null, l ? [negrito(l)] : []))]);

/** O texto (Markdown) de cada nota viva que não é trancada. */
async function textos(n: NotasNoNucleo): Promise<string[]> {
  const saida: string[] = [];
  for (const x of n.notas()) {
    if (x.trancada) continue;
    const d = await n.abrirNota(x.id);
    saida.push(textoDe(d));
    await n.fecharNota(d.id);
  }
  return saida.sort();
}

/** O aparelho tem o documento (algum envelope dele chegou)? */
const temDoc = async (arm: { registros(d: string): Promise<unknown[]> }, id: string) => (await arm.registros(id)).length > 0;

describe('N1: a nota rica no núcleo', () => {
  it('nasce rica, vai cifrada a outro aparelho, e o Markdown muda só o que difere', async () => {
    const { a, b, nuvem } = cena();
    const na = await a.ligar(RICO);
    const doc = await na.criarNota({ rico: docCom('Lista do mercado', 'queijo e pão') });
    expect(formatoDe(doc)).toBe(2);
    expect(na.nota(doc.id)).toMatchObject({ titulo: 'Lista do mercado', previa: 'queijo e pão', formato: 2 });
    expect(textoDe(doc)).toBe('# Lista do mercado\n**queijo e pão**');
    await na.fecharNota(doc.id);
    await na.descarregar();
    for (const env of [...nuvem.espacos.values()].flat()) expect(Buffer.from(env).includes(Buffer.from('mercado'))).toBe(false);

    // o outro aparelho, mesmo sem a opção, lê a rica e muda pelo Markdown
    const nb = await b.ligar();
    await ate(() => nb.nota(doc.id) !== null);
    const db = await nb.abrirNota(doc.id);
    await ate(() => textoDe(db).includes('pão'));
    expect(formatoDe(db)).toBe(2);
    mudarTexto(db, '# Lista do mercado\n**queijo, pão** e café');
    nb.tocar(db.id);
    expect(nb.nota(db.id)).toMatchObject({ previa: 'queijo, pão e café', formato: 2 });
    const da = await na.abrirNota(doc.id);
    await ate(() => textoDe(da) === '# Lista do mercado\n**queijo, pão** e café');
    expect(ricoDe(da).child(1).child(1).marks).toEqual([]);
    // a busca acha no texto corrido, sem a marcação
    expect((await na.buscar('pao cafe')).map((x) => x.id)).toEqual([doc.id]);
    expect(await na.buscar('**')).toEqual([]);
    // a nota de formato 1 não vira rica pelo mudarRico (a conversão é um documento novo)
    const velha = await nb.criarNota({ texto: 'antiga' });
    expect(() => mudarRico(velha, docCom('x'))).toThrow(/formato/);
    await na.fechar();
    await nb.fechar();
  });

  it('a nota nova vazia some ao fechar; a nova com texto em Markdown nasce rica', async () => {
    const { a } = cena();
    const n = await a.ligar(RICO);
    const vazia = await n.criarNota();
    expect(formatoDe(vazia)).toBe(2);
    expect(textoDe(vazia)).toBe('');
    expect(await n.descartarSeVazia(vazia.id)).toBe(true);
    const md = await n.criarNota({ texto: '# Compras\n- [ ] pão' });
    expect(ricoDe(md).child(1).child(0).type.name).toBe('caixa');
    expect(n.nota(md.id)).toMatchObject({ titulo: 'Compras', previa: 'pão', formato: 2 });
    await n.fechar();
  });
});

describe('N1: as notas de antes viram ricas ao abrir (§11.4)', () => {
  it('um documento novo com tudo da de antes; a de antes sai das listas na hora e dos dois aparelhos com as 48 h', async () => {
    const { a, b, relogio } = cena();
    const nb = await b.ligar();
    const pasta = nb.criarPasta('Casa')!;
    const velha = await nb.criarNota({ texto: '# Compras\n- [ ] pão\n- [x] **leite**\n\nfim', pasta });
    await nb.fecharNota(velha.id);
    nb.fixar(velha.id, true);
    nb.colorir(velha.id, 'verde');
    nb.marcarIdeia(velha.id, 'ideia-1');
    const antes = nb.nota(velha.id)!;
    await nb.descarregar();
    relogio.agora += 60_000;

    const na = await a.ligar(RICO);
    await ate(async () => na.nota(velha.id) !== null && (await temDoc(a.armazem, velha.id)));
    const nova = await na.abrirNota(velha.id);
    expect(nova.id).not.toBe(velha.id);
    expect(formatoDe(nova)).toBe(2);
    expect(ricoDe(nova).eq(markdownParaRico('# Compras\n- [ ] pão\n- [x] **leite**\n\nfim'))).toBe(true);
    expect(na.nota(velha.id)).toBeNull();
    expect(na.migradaPara(velha.id)).toBe(nova.id);
    // a pasta, fixada, a cor, as horas e a ideia vão junto (a conversão não muda a hora)
    expect(na.nota(nova.id)).toMatchObject({ titulo: 'Compras', pasta, fixada: true, cor: 'verde', criada: antes.criada, mudou: antes.mudou, ideia: 'ideia-1', formato: 2, copia: false });
    expect(na.quantasNaLixeira()).toBe(0);
    // abrir de novo não converte de novo
    await na.fecharNota(nova.id);
    expect((await na.abrirNota(nova.id)).id).toBe(nova.id);
    await na.fecharNota(nova.id);

    // o outro aparelho deixa de mostrar a de antes e lê a nova (sem a opção também)
    await ate(() => nb.nota(velha.id) === null && nb.nota(nova.id) !== null);
    const lida = await nb.abrirNota(nova.id);
    await ate(() => textoDe(lida) === '# Compras\n- [ ] pão\n- [x] **leite**\n\nfim');
    expect(nb.notas()).toHaveLength(1);
    relogio.agora += DOIS_DIAS;
    await na.sincronizarAgora();
    await nb.sincronizarAgora();
    await ate(async () => !(await temConteudo(a.armazem, velha.id)) && !(await temConteudo(b.armazem, velha.id)));
    expect(na.migradaPara(velha.id)).toBe(nova.id);
    await na.fechar();
    await nb.fechar();
  });

  it('não converte sem ficar em dia com a nuvem, nem a nota cujo texto ainda não chegou', async () => {
    const { a, b, nuvem } = cena();
    const nb = await b.ligar();
    const velha = await nb.criarNota({ texto: 'Tem texto' });
    await nb.fecharNota(velha.id);
    await nb.descarregar();
    await nb.fechar();
    // a nuvem não responde: abre a de antes
    const calada = await a.ligar({ ...RICO, nuvem: async () => null });
    await ate(async () => calada.nota(velha.id) !== null && (await temDoc(a.armazem, velha.id)));
    const d = await calada.abrirNota(velha.id);
    expect(d.id).toBe(velha.id);
    expect(formatoDe(d)).toBe(1);
    await calada.fecharNota(d.id);
    await calada.fechar();
    // o caderno chegou e a nota não (os envelopes dela não estão na nuvem): abre a de antes, vazia, sem converter
    const no = await b.ligar();
    const y = await no.criarNota({ texto: 'Ainda não chegou' });
    await no.fecharNota(y.id);
    await no.descarregar();
    await no.fechar();
    for (const [e, l] of nuvem.espacos) nuvem.espacos.set(e, l.filter((env) => lerEnvelope(env)?.doc !== y.id));
    const na = await a.ligar(RICO);
    await ate(() => na.nota(y.id) !== null);
    const dy = await na.abrirNota(y.id);
    expect(dy.id).toBe(y.id);
    expect(formatoDe(dy)).toBe(1);
    expect(na.nota(y.id)!.formato).toBe(1);
    await na.fechar();
  });

  it('dois aparelhos convertem a mesma nota sem se ver: fica uma, e nada some', async () => {
    for (const escreveEmB of [false, true]) {
      const { a, b, c, nuvem } = cena();
      // a nota de antes, feita num aparelho sem a opção
      const nc = await c.ligar();
      const x = (await nc.criarNota({ texto: '# Plano\nlinha um' })).id;
      await nc.fecharNota(x);
      await nc.descarregar();
      await nc.fechar();
      const na = await a.ligar(RICO);
      const nb = await b.ligar(RICO);
      await ate(async () => (await temDoc(a.armazem, x)) && (await temDoc(b.armazem, x)) && na.nota(x) !== null && nb.nota(x) !== null);

      nuvem.pausar();
      const da = await na.abrirNota(x);
      const db = await nb.abrirNota(x);
      expect(da.id).not.toBe(db.id);
      if (escreveEmB) {
        mudarTexto(db, '# Plano\nlinha um\nde B');
        nb.tocar(db.id);
      }
      await na.fecharNota(da.id);
      await nb.fecharNota(db.id);
      await na.descarregar();
      await nb.descarregar();
      nuvem.soltar();

      const vencedora = () => na.migradaPara(x);
      await ate(() => vencedora() !== null && vencedora() === nb.migradaPara(x), 8000);
      const ganhou = vencedora()!;
      const perdeu = ganhou === da.id ? db.id : da.id;
      if (!escreveEmB || ganhou === db.id) {
        // a perdedora (ninguém escreveu nela) sai dos dois
        await ate(() => na.notas().length === 1 && nb.notas().length === 1 && na.nota(perdeu) === null && nb.nota(perdeu) === null, 8000);
        const esperado = escreveEmB ? '# Plano\nlinha um\nde B' : '# Plano\nlinha um';
        await ate(async () => (await textos(na)).join('|') === esperado && (await textos(nb)).join('|') === esperado, 8000);
      } else {
        // B escreveu na que perdeu: ela fica, como cópia (ou o que só B tinha vira uma cópia)
        await ate(() => na.notas().length === 2 && nb.notas().length === 2 && na.notas().some((n) => n.copia), 8000);
        await ate(async () => (await textos(na)).join('|') === '# Plano\nlinha um|# Plano\nlinha um\nde B', 8000);
      }
      void perdeu;
      await na.fechar();
      await nb.fechar();
    }
  }, 60_000);

  it('o aparelho que escreveu na nota de antes sem internet guarda o que só ele tinha; o que não escreveu, não', async () => {
    const { a, b, c } = cena();
    const nc = await c.ligar();
    const x = (await nc.criarNota({ texto: 'Texto original' })).id;
    await nc.fecharNota(x);
    await nc.descarregar();
    await nc.fechar();
    // B tem a nota e não escreve
    const nb = await b.ligar();
    await ate(async () => temDoc(b.armazem, x));
    await nb.fechar();
    // C escreve sem internet
    const semRede = await c.ligar({ caminhos: () => [] });
    const dc = await semRede.abrirNota(x);
    mudarTexto(dc, 'Texto original\nescrito sem internet');
    semRede.tocar(x);
    await semRede.fecharNota(x);
    await semRede.fechar();
    // A converte
    const na = await a.ligar(RICO);
    await ate(async () => (await temDoc(a.armazem, x)) && na.nota(x) !== null);
    const nova = await na.abrirNota(x);
    expect(textoDe(nova)).toBe('Texto original');
    await na.fecharNota(nova.id);
    await na.descarregar();
    // C volta: a de antes sai, e o que só C tinha fica numa nota nova (cópia)
    const volta = await c.ligar();
    await ate(async () => volta.nota(x) === null && volta.notas().some((n) => n.copia), 8000);
    const copia = volta.notas().find((n) => n.copia)!;
    expect(copia.titulo).toBe('Texto original');
    expect(copia.previa).toBe('escrito sem internet');
    await ate(() => na.notas().length === 2, 8000);
    // B volta: não tinha nada de seu, não guarda cópia
    const nb2 = await b.ligar();
    await ate(() => nb2.nota(x) === null, 8000);
    await dormir(200);
    expect(nb2.notas()).toHaveLength(2);
    expect(na.notas()).toHaveLength(2);
    await na.fechar();
    await volta.fechar();
    await nb2.fechar();
  }, 30_000);
});

describe('N1: a tranca no formato novo', () => {
  it('a rica trancada guarda o documento (v2); a trancada de antes vira v2 ao ser lida; destrancar dá uma rica', async () => {
    const { a, b } = cena();
    // a trancada de antes, num aparelho sem a opção
    const nb = await b.ligar();
    await nb.criarSenha('cavalo azul');
    const antiga = await nb.criarNota({ texto: '# Segredo\n**1234**' });
    await nb.fecharNota(antiga.id);
    const tAntiga = await nb.trancarNota(antiga.id);
    await nb.descarregar();

    const na = await a.ligar(RICO);
    await ate(() => na.nota(tAntiga) !== null);
    expect(await na.abrirTranca('cavalo azul')).toBe(true);
    await ate(async () => (await na.lerTrancada(tAntiga)) !== '');
    // ler a rica converte a de antes e grava no formato novo
    const lida = await na.lerTrancadaRica(tAntiga);
    expect(lida.eq(markdownParaRico('# Segredo\n**1234**'))).toBe(true);
    expect(na.nota(tAntiga)).toMatchObject({ formato: 2, titulo: 'Segredo', previa: '' });
    // o aparelho sem a opção continua lendo, pelo Markdown
    await ate(async () => nb.nota(tAntiga)?.formato === 2);
    expect(await nb.lerTrancada(tAntiga)).toBe('# Segredo\n**1234**');

    // trancar uma rica: o cifrado é o documento
    const rica = await na.criarNota({ rico: docCom('Cofre', 'número') });
    await na.fecharNota(rica.id);
    const t = await na.trancarNota(rica.id);
    expect(na.nota(t)).toMatchObject({ trancada: true, formato: 2, titulo: 'Cofre' });
    expect((await na.lerTrancadaRica(t)).eq(docCom('Cofre', 'número'))).toBe(true);
    expect(await na.lerTrancada(t)).toBe('# Cofre\n**número**');
    await na.gravarTrancada(t, '# Cofre\n*outro*');
    expect(await na.lerTrancada(t)).toBe('# Cofre\n*outro*');

    // destrancar: uma rica de novo
    const claro = await na.destrancarNota(t);
    expect(na.nota(claro)).toMatchObject({ trancada: false, formato: 2, titulo: 'Cofre', previa: 'outro' });
    expect(formatoDe(await na.abrirNota(claro))).toBe(2);
    await na.fechar();
    await nb.fechar();
  }, 30_000);

  it('o cifrado v1 e o v2 não se confundem', () => {
    const chave = new Uint8Array(32).fill(7);
    expect(decifrarConteudo(chave, 'nota-a', 'lixo')).toBeNull();
    expect(decifrarConteudo(new Uint8Array(32).fill(8), 'nota-a', 'AAAA')).toBeNull();
  });
});

describe('N1: o .ekfr 1.1.0 e levar para a conta', () => {
  it('a rica leva o rico e o texto; lê nos dois sentidos; o rico estragado vale o texto', async () => {
    const { a, b } = cena();
    const na = await a.ligar(RICO);
    const x = await na.criarNota({ rico: docCom('Compras', 'pão') });
    await na.fecharNota(x.id);
    const arquivo = await na.exportar();
    const lido = lerNotasDoEkfr(arquivo)!;
    expect(FORMATO_NOTAS).toBe('1.2.0');
    expect(lido.notas[0]!.texto).toBe('# Compras\n**pão**');
    expect(lido.notas[0]!.rico).toEqual(docCom('Compras', 'pão').toJSON());
    // num caderno rico, entra rica; num sem a opção, pelo Markdown
    const outro = await b.ligar(RICO);
    expect(await outro.importar(arquivo)).toBe(1);
    const entrou = outro.notas().find((n) => n.id !== x.id && n.titulo === 'Compras')!;
    expect(entrou.formato).toBe(2);
    expect(ricoDe(await outro.abrirNota(entrou.id)).eq(docCom('Compras', 'pão'))).toBe(true);
    await outro.fechar();
    const semRico = await cena().a.ligar();
    expect(await semRico.importar(arquivo)).toBe(1);
    const md = semRico.notas()[0]!;
    expect(md.formato).toBe(1);
    expect(textoDe(await semRico.abrirNota(md.id))).toBe('# Compras\n**pão**');
    await semRico.fechar();
    // o rico que não serve fica de fora; o texto vale
    const com = (json: string) => gravarEkfr({ app: 'notas', tipo: 'notas', formato: '1.1.0', gravadoPor: 'teste@1' }, { 'notas.json': strToU8(json) });
    const r = lerNotasDoEkfr(com(JSON.stringify({ notas: [{ texto: 'vale', rico: { type: 'doc', content: [{ type: 'titulo', attrs: { nivel: 9 } }] } }, { rico: docCom('Só rico').toJSON() }] })))!;
    expect(r.notas).toEqual([
      { texto: 'vale', pasta: null, fixada: false, cor: null, criada: null, mudou: null },
      { texto: '# Só rico', rico: docCom('Só rico').toJSON(), pasta: null, fixada: false, cor: null, criada: null, mudou: null },
    ]);
    await na.fechar();
  }, 20_000);

  it('sem conta → a conta: a rica vai rica', async () => {
    const local = cena();
    const conta = cena();
    const nl = await local.a.ligar(RICO);
    const d = await nl.criarNota({ rico: docCom('Primeira', 'x') });
    await nl.fecharNota(d.id);
    const nc = await conta.a.ligar();
    expect(await nl.copiarPara(nc)).toBe(1);
    expect(nc.nota(d.id)).toMatchObject({ titulo: 'Primeira', formato: 2 });
    expect(ricoDe(await nc.abrirNota(d.id)).eq(docCom('Primeira', 'x'))).toBe(true);
    await nl.fechar();
    await nc.fechar();
  });
});

describe('N2: a tela de antes da N1 apagou o título e a prévia da nota rica', () => {
  it('o refazerTitulos os refaz do texto rico; a nota vazia de verdade fica como está', async () => {
    const { a } = cena();
    const na = await a.ligar(RICO);
    const cheia = await na.criarNota({ rico: docCom('Receita', 'farinha e ovos') });
    const vazia = await na.criarNota();
    await na.fecharNota(cheia.id);
    await na.fecharNota(vazia.id);
    // o que a tela de antes faz ao fechar a nota rica que ela vê vazia
    na.caderno.mudar((y) => {
      const m = y.getMap('notas').get(cheia.id) as { set(k: string, v: unknown): void };
      m.set('titulo', '');
      m.set('previa', '');
    });
    expect(na.nota(cheia.id)).toMatchObject({ titulo: '', previa: '' });
    expect(await na.refazerTitulos()).toBe(1);
    expect(na.nota(cheia.id)).toMatchObject({ titulo: 'Receita', previa: 'farinha e ovos', formato: 2 });
    expect(na.nota(vazia.id)).toMatchObject({ titulo: '', previa: '' });
    expect(await na.refazerTitulos()).toBe(0);
    await na.fechar();
  });
});
