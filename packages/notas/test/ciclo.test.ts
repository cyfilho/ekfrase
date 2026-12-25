// SPDX-License-Identifier: MPL-2.0

/**
 * AP-4: o Notas na base do ciclo de vida (`docs/protocolo/ciclo/`). O caderno de antes (congelado em `antes/`) passa sem
 * perder nada; os conflitos entre dois aparelhos; e o que a troca de documento não pode perder.
 */
import { readFileSync } from 'node:fs';
import { apresentarAparelho, chaveDeCaixa, doBase64url, identidadeDaSemente } from '@ekfrase/identidade';
import { ArmazemMemoria, Memoria, PorteiroSimples, type InfoDoDocumento, type Registro } from '@ekfrase/sincronia';
import { describe, expect, it } from 'vitest';
import { mudarTexto, NotasNoNucleo, textoDe } from '../src/index.ts';
import { ate, cena, DOIS_DIAS, dormir, LigacaoDaNuvem, Nuvem, temConteudo } from './apoio.ts';

const DIA = 86_400_000;
const RICO = { rico: true } as const;

/** O texto de cada nota viva, em ordem (a trancada pela tranca aberta, ou `trancada`). */
async function textos(n: NotasNoNucleo): Promise<string[]> {
  const saida: string[] = [];
  for (const x of n.notas()) {
    if (x.trancada) {
      saida.push((await n.lerTrancada(x.id).catch(() => null)) ?? 'trancada');
      continue;
    }
    const d = await n.abrirNota(x.id);
    saida.push(textoDe(d));
    await n.fecharNota(d.id);
  }
  return saida.sort();
}

/** Espera as notas terem estes textos (e diz a diferença, se não tiverem). */
async function esperarTextos(n: NotasNoNucleo, esperado: readonly string[]): Promise<void> {
  const certo = [...esperado].sort();
  await ate(async () => JSON.stringify(await textos(n)) === JSON.stringify(certo)).catch(() => undefined);
  expect(await textos(n)).toEqual(certo);
}

describe('AP-4: o caderno de antes', () => {
  interface Antes {
    readonly quando: number;
    readonly espaco: string;
    readonly ids: Record<'casa' | 'viva' | 'convertida' | 'rica' | 'aTrancar' | 'trancada' | 'deVez' | 'deVezB' | 'lixo10' | 'lixo29', string>;
    readonly nuvem: readonly string[];
    readonly apagados: readonly string[];
    readonly aparelhoB: ReadonlyArray<{ readonly info: InfoDoDocumento; readonly registros: ReadonlyArray<Omit<Registro, 'bytes'> & { readonly bytes: string }>; readonly pedacos: readonly string[] }>;
  }
  const antes = JSON.parse(readFileSync(new URL('./antes/caderno-de-antes.json', import.meta.url), 'utf8')) as Antes;
  const bytes = (s: string) => doBase64url(s)!;

  function deAntes() {
    const semente = new Uint8Array(16).fill(7);
    const pessoa = identidadeDaSemente(semente);
    const aparelhos = [1, 2, 3].map((n) => identidadeDaSemente(new Uint8Array(32).fill(n)));
    const geracoes = new Map([[1, chaveDeCaixa(semente, 1).segredo]]);
    const nuvem = new Nuvem();
    nuvem.espacos.set(antes.espaco, antes.nuvem.map(bytes));
    for (const x of antes.apagados) nuvem.apagados.add(x);
    const relogio = { agora: antes.quando + 60_000 };
    const ligar = (qual: number, armazem: ArmazemMemoria) => {
      const porteiro = new PorteiroSimples();
      aparelhos.forEach((x, i) => porteiro.apresentar(apresentarAparelho(pessoa, x, 'ABC'[i]!)));
      porteiro.definirPapel(pessoa.endereco, 'dono');
      return NotasNoNucleo.ligar({
        pessoa: pessoa.endereco,
        identidade: aparelhos[qual]!,
        geracoes: () => geracoes,
        armazem,
        porteiro,
        canal: null,
        caminhos: () => [new LigacaoDaNuvem(nuvem)],
        lider: () => null,
        agora: () => relogio.agora,
        fecharTrancaEm: 0,
        ...RICO,
      });
    };
    return { nuvem, relogio, ligar };
  }

  it('num aparelho novo: as notas, as pastas, a trancada e a lixeira de 30 dias seguem como estavam', async () => {
    const { ids } = antes;
    const { ligar, relogio } = deAntes();
    const armazem = new ArmazemMemoria(new Memoria());
    const n = await ligar(2, armazem);
    await ate(() => n.nota(ids.viva) !== null);
    expect(new Set(n.notas().map((x) => x.id))).toEqual(new Set([ids.viva, ids.rica, ids.trancada]));
    expect(n.nota(ids.rica)).toMatchObject({ titulo: 'Compras', pasta: ids.casa, fixada: true, cor: 'azul', copia: false });
    expect(n.migradaPara(ids.convertida)).toBe(ids.rica);
    expect(await n.abrirTranca('cavalo azul')).toBe(true);
    await esperarTextos(n, ['# Compras\n- [ ] pão', 'Diário\nhoje choveu', 'Viva\nfica como está']);

    // P-AP1: as que já estavam na lixeira completam os 30 dias
    expect(n.lixeiraDeAntes().map((x) => [x.nota.id, x.dias])).toEqual([
      [ids.lixo10, 20],
      [ids.lixo29, 1],
    ]);
    expect(n.quantasNaLixeira()).toBe(2);
    await n.restaurarNota(ids.lixo10);
    expect(n.nota(ids.lixo10)).toMatchObject({ titulo: 'Na lixeira há 10 dias', pasta: ids.casa, apagada: null });
    relogio.agora += 2 * DIA;
    await n.limparLixeiraDeAntes();
    expect(n.nota(ids.lixo29)).toBeNull();
    expect(n.quantasNaLixeira()).toBe(0);
    // o conteúdo sai pela base, com as 48 h dela
    relogio.agora += DOIS_DIAS;
    await n.sincronizarAgora();
    await ate(async () => !(await temConteudo(armazem, ids.lixo29)));
    expect(n.nota(ids.lixo10)).not.toBeNull();
    await n.fechar();
  }, 30_000);

  it('o aparelho que estava sem internet: o que só ele escreveu vira cópia, e o resto sai como antes', async () => {
    const { ids } = antes;
    const { ligar } = deAntes();
    const armazem = new ArmazemMemoria(new Memoria());
    for (const d of antes.aparelhoB) {
      await armazem.guardarInfo(d.info);
      for (const r of d.registros) await armazem.gravar({ ...r, bytes: bytes(r.bytes) }, null, 'receber');
      for (const p of d.pedacos) await armazem.guardarPedaco(d.info.id, bytes(p));
    }
    expect(await temConteudo(armazem, ids.convertida)).toBe(true);
    const n = await ligar(1, armazem);
    await ate(() => n.nota(ids.rica) !== null && n.notas().filter((x) => x.copia).length === 2, 8000);
    for (const id of [ids.convertida, ids.aTrancar, ids.deVez, ids.deVezB]) {
      await ate(async () => n.nota(id) === null && (await armazem.registros(id)).length === 0);
    }
    await n.abrirTranca('cavalo azul');
    await esperarTextos(n, ['Apagada de vez, com mais\nna outra ponta\nescrito em B', '# Compras\n- [ ] pão', '# Compras\n- [ ] pão\n- [ ] café', 'Diário\nhoje choveu', 'Viva\nfica como está']);
    // a cópia da convertida fica ao lado da nova
    expect(n.notas().find((x) => x.copia && x.titulo === 'Compras')).toMatchObject({ pasta: ids.casa, cor: 'azul' });
    await dormir(100);
    expect(n.notas().filter((x) => x.copia)).toHaveLength(2);
    await n.fechar();
  }, 30_000);
});

describe('AP-4: apagar com dois aparelhos', () => {
  /** Uma nota nos dois aparelhos; B escreve nela sem internet, e A a apaga sem ver. */
  async function conflito() {
    const { a, b, relogio, nuvem } = cena();
    nuvem.horas = () => relogio.agora;
    const na = await a.ligar();
    const casa = na.criarPasta('Casa')!;
    const doc = await na.criarNota({ texto: 'Nota', pasta: casa });
    await na.fecharNota(doc.id);
    await na.descarregar();
    let nb = await b.ligar();
    await ate(async () => nb.nota(doc.id) !== null && (await temConteudo(b.armazem, doc.id)));
    await nb.fechar();
    nb = await b.ligar({ caminhos: () => [] });
    mudarTexto(await nb.abrirNota(doc.id), 'Nota\nescrito em B');
    await nb.fecharNota(doc.id);
    await nb.fechar();
    await na.apagarNota(doc.id);
    await na.descarregar();
    return { a, b, na, id: doc.id, casa, relogio };
  }

  it('dentro das 48 h: B pergunta, e "Manter" traz a nota de volta nos dois, com o que B escreveu', async () => {
    const { b, na, id, casa } = await conflito();
    const nb = await b.ligar();
    await ate(() => nb.ciclo.perguntas().length === 1);
    expect(nb.nota(id)).toBeNull();
    await nb.ciclo.responder(nb.ciclo.perguntas()[0]!, 'manter');
    await esperarTextos(na, ['Nota\nescrito em B']);
    await esperarTextos(nb, ['Nota\nescrito em B']);
    expect(na.nota(id)).toMatchObject({ pasta: casa, copia: false });
    await na.fechar();
    await nb.fechar();
  }, 30_000);

  it('depois das 48 h: "Manter" faz uma nota nova', async () => {
    const { b, na, id, casa, relogio } = await conflito();
    relogio.agora += DOIS_DIAS;
    await na.sincronizarAgora();
    const nb = await b.ligar();
    await ate(() => nb.ciclo.perguntas().length === 1);
    await nb.ciclo.responder(nb.ciclo.perguntas()[0]!, 'manter');
    await ate(() => nb.notas().length === 1 && na.notas().length === 1);
    expect(nb.notas()[0]).toMatchObject({ titulo: 'Nota', previa: 'escrito em B', copia: false });
    expect(nb.notas()[0]!.id).not.toBe(id);
    // a pasta vem da entrada de antes, que o outro aparelho já pode ter tirado do caderno
    expect([casa, null]).toContain(nb.notas()[0]!.pasta);
    await esperarTextos(na, ['Nota\nescrito em B']);
    await na.fechar();
    await nb.fechar();
  }, 30_000);
});

describe('AP-4: trocar um documento por outro', () => {
  it('a trancada em que outro aparelho escreveu sem ver o destrancar vira uma cópia trancada, que abre com a mesma senha', async () => {
    const { a, b } = cena();
    const na = await a.ligar(RICO);
    await na.criarSenha('sol');
    const doc = await na.criarNota({ texto: 'Segredo' });
    await na.fecharNota(doc.id);
    const t = await na.trancarNota(doc.id);
    await na.descarregar();
    let nb = await b.ligar(RICO);
    await ate(async () => nb.nota(t) !== null && (await temConteudo(b.armazem, t)));
    await nb.fechar();
    nb = await b.ligar({ ...RICO, caminhos: () => [] });
    await nb.abrirTranca('sol');
    await nb.gravarTrancada(t, 'Segredo\nde B');
    await nb.fechar();
    const claro = await na.destrancarNota(t);
    await na.descarregar();
    nb = await b.ligar(RICO);
    await ate(() => nb.notas().some((x) => x.copia) && nb.nota(claro) !== null, 8000);
    const copia = nb.notas().find((x) => x.copia)!;
    expect(copia).toMatchObject({ trancada: true, titulo: 'Segredo', previa: '' });
    await nb.abrirTranca('sol');
    expect(await nb.lerTrancada(copia.id)).toBe('Segredo\nde B');
    // escrever nela a prende ao id dela
    await nb.gravarTrancada(copia.id, 'Segredo\nde B, de novo');
    await ate(async () => (await na.lerTrancada(copia.id).catch(() => null)) === 'Segredo\nde B, de novo');
    // e ela vai para a conta e destranca como as outras
    const outra = await cena().a.ligar(RICO);
    await nb.copiarPara(outra);
    await outra.abrirTranca('sol');
    expect(await outra.lerTrancada(copia.id)).toBe('Segredo\nde B, de novo');
    expect(textoDe(await nb.abrirNota(await nb.destrancarNota(copia.id)))).toBe('Segredo\nde B, de novo');
    await na.fechar();
    await nb.fechar();
    await outra.fechar();
  }, 40_000);

  it('dois aparelhos trancam a mesma nota sem se ver: ficam as duas, e uma diz que é cópia', async () => {
    const { a, b, nuvem } = cena();
    const na = await a.ligar(RICO);
    await na.criarSenha('sol');
    const doc = await na.criarNota({ texto: 'Diário' });
    await na.fecharNota(doc.id);
    await na.descarregar();
    const nb = await b.ligar(RICO);
    await ate(async () => nb.nota(doc.id) !== null && nb.temTranca && (await temConteudo(b.armazem, doc.id)));
    await nb.abrirTranca('sol');
    nuvem.pausar();
    const [ta, tb] = [await na.trancarNota(doc.id), await nb.trancarNota(doc.id)];
    await na.descarregar();
    await nb.descarregar();
    nuvem.soltar();
    await ate(() => [na, nb].every((n) => n.notas().length === 2 && n.notas().filter((x) => x.copia).length === 1), 8000);
    expect(na.migradaPara(doc.id)).toBe(nb.migradaPara(doc.id));
    for (const n of [na, nb]) {
      expect(new Set(n.notas().map((x) => x.id))).toEqual(new Set([ta, tb]));
      await esperarTextos(n, ['Diário', 'Diário']);
    }
    // sossega: nada fica avisando sem parar
    let avisos = 0;
    na.aoMudar(() => avisos++);
    await dormir(600);
    expect(avisos).toBeLessThan(5);
    await na.fechar();
    await nb.fechar();
  }, 40_000);

  /** O armazém que faz `f` com o envelope do fim, em vez de gravá-lo. Devolve o "volta ao normal". */
  function semFim(arm: ArmazemMemoria, f: () => Promise<never>): () => void {
    const { gravar } = arm;
    arm.gravar = (r, ...resto) => (r.tipo === 'fim' ? f() : gravar.call(arm, r, ...resto));
    return () => void (arm.gravar = gravar);
  }

  it('a conversão que não consegue gravar o fim: a nota abre como era, e não fica uma segunda', async () => {
    const { a } = cena();
    const antes = await a.ligar();
    const id = (await antes.criarNota({ texto: 'Um\ndois' })).id;
    await antes.fecharNota(id);
    await antes.fechar();
    const n = await a.ligar(RICO);
    const normal = semFim(a.armazem, () => Promise.reject(new Error('sem espaço')));
    expect((await n.abrirNota(id)).id).toBe(id);
    expect(n.notas().map((x) => x.id)).toEqual([id]);
    await n.fecharNota(id);
    normal();
    const nova = await n.abrirNota(id);
    expect(nova.id).not.toBe(id);
    expect(await textos(n)).toEqual(['Um\ndois']);
    await n.fechar();
  }, 30_000);

  it('o app fechou no meio da conversão (a nova no caderno, a de antes sem o fim): a próxima vez acaba a troca', async () => {
    const { a } = cena();
    const antes = await a.ligar();
    const id = (await antes.criarNota({ texto: 'Um\ndois' })).id;
    await antes.fecharNota(id);
    await antes.fechar();
    // este aparelho para exatamente no fim, e nunca mais volta
    const parado = await a.ligar({ ...RICO, caminhos: () => [] });
    const normal = semFim(a.armazem, () => new Promise<never>(() => undefined));
    void parado.abrirNota(id);
    await ate(() => parado.notas().length === 2);
    await parado.caderno.descarregar();
    normal();
    const n = await a.ligar(RICO);
    await ate(() => n.notas().length === 1);
    expect(n.nota(id)).toBeNull();
    expect(n.migradaPara(id)).toBe(n.notas()[0]!.id);
    expect(await textos(n)).toEqual(['Um\ndois']);
    await n.fechar();
  }, 30_000);
});
