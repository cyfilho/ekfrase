// SPDX-License-Identifier: MPL-2.0

/**
 * O Notas no núcleo (X7-1): o texto, as tabelas, e dois aparelhos da mesma pessoa com o caderno e as notas num espaço
 * só, por uma "nuvem" na memória que guarda os envelopes por espaço e apaga um documento (como `docs/apagar` com `doc`).
 */
import { apresentarAparelho, chaveDeCaixa, identidadeDaSemente, novoAparelho, novoKit, revogarAparelho, type Identidade } from '@ekfrase/identidade';
import { ArmazemMemoria, lerEnvelope, Memoria, PorteiroSimples } from '@ekfrase/sincronia';
import { Avisos, ligado, RESUMO_VAZIO, SEM_LIMITE, type Chegada, type Fonte, type Transporte } from '@ekfrase/transporte';
import { gravarEkfr } from '@ekfrase/arquivo/ekfr';
import { strToU8 } from 'fflate';
import { describe, expect, it } from 'vitest';
import {
  acharTabelas,
  casa,
  comCelula,
  comColuna,
  comLinha,
  DIAS_NA_LIXEIRA,
  escreverTabela,
  lerNotasDoEkfr,
  lerTabela,
  mudarTexto,
  notasParaEkfr,
  NotasNoNucleo,
  novaTabela,
  previaDe,
  semColuna,
  semLinha,
  textoDe,
  tituloDe,
  trocarTabela,
} from '../src/index.ts';

class Nuvem {
  readonly espacos = new Map<string, Uint8Array[]>();
  readonly ligacoes = new Set<LigacaoDaNuvem>();
  readonly apagados = new Set<string>();
  guardar(espaco: string, envs: readonly Uint8Array[], de: LigacaoDaNuvem): void {
    const lista = this.espacos.get(espaco) ?? [];
    const novos = envs.filter((b) => !this.apagados.has(lerEnvelope(b)?.doc ?? '') && !lista.some((x) => x.length === b.length && x.every((v, i) => v === b[i])));
    lista.push(...novos);
    this.espacos.set(espaco, lista);
    if (novos.length) for (const l of this.ligacoes) if (l !== de && l.abertos.has(espaco)) l.avisos.chegou({ de: 'nuvem', espaco, envelopes: novos });
  }
  apagarDoc(espaco: string, doc: string): boolean {
    this.apagados.add(doc);
    this.espacos.set(espaco, (this.espacos.get(espaco) ?? []).filter((b) => lerEnvelope(b)?.doc !== doc));
    return true;
  }
  docs(): Set<string> {
    return new Set([...this.espacos.values()].flat().map((b) => lerEnvelope(b)?.doc ?? ''));
  }
}

class LigacaoDaNuvem implements Transporte {
  readonly id = 'ponte';
  readonly limite = SEM_LIMITE;
  readonly avisos = new Avisos(ligado);
  readonly abertos = new Set<string>();
  readonly #nuvem: Nuvem;
  constructor(nuvem: Nuvem) {
    this.#nuvem = nuvem;
    nuvem.ligacoes.add(this);
  }
  capacidade() {
    return this.avisos.capacidade;
  }
  aoMudar(f: Parameters<Transporte['aoMudar']>[0]) {
    return this.avisos.aoMudar(f);
  }
  aoReceber(f: (c: Chegada) => void) {
    return this.avisos.aoReceber(f);
  }
  async abrir(espaco: string, fonte: Fonte): Promise<void> {
    this.abertos.add(espaco);
    const la = this.#nuvem.espacos.get(espaco) ?? [];
    if (la.length) this.avisos.chegou({ de: 'nuvem', espaco, envelopes: la });
    this.#nuvem.guardar(espaco, await fonte.faltaNoOutro(espaco, RESUMO_VAZIO, SEM_LIMITE), this);
    await dormir(5);
  }
  async enviar(espaco: string, envs: readonly Uint8Array[]): Promise<void> {
    this.#nuvem.guardar(espaco, envs, this);
  }
  presenca(): void {}
  async fechar(): Promise<void> {
    this.abertos.clear();
    this.#nuvem.ligacoes.delete(this);
    this.avisos.limpar();
  }
}

const dormir = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function ate(f: () => boolean | Promise<boolean>, ms = 4000): Promise<void> {
  const fim = Date.now() + ms;
  while (!(await f())) {
    if (Date.now() > fim) throw new Error('não aconteceu a tempo');
    await dormir(10);
  }
}

/** Uma pessoa com dois aparelhos (A e B), as gerações e a nuvem; `relogio` muda a hora dos dois. */
function cena() {
  const kit = novoKit('pt');
  const pessoa = identidadeDaSemente(kit.semente);
  const geracoes = new Map([[1, chaveDeCaixa(kit.semente, 1).segredo]]);
  const nuvem = new Nuvem();
  const relogio = { agora: Date.now() };
  const a = novoAparelho().identidade;
  const b = novoAparelho().identidade;
  const certificados = [apresentarAparelho(pessoa, a, 'A'), apresentarAparelho(pessoa, b, 'B')];
  const aparelho = (id: Identidade) => {
    const porteiro = new PorteiroSimples();
    for (const c of certificados) porteiro.apresentar(c);
    porteiro.definirPapel(pessoa.endereco, 'dono');
    const armazem = new ArmazemMemoria(new Memoria());
    return {
      armazem,
      ligar: () =>
        NotasNoNucleo.ligar({
          pessoa: pessoa.endereco,
          identidade: id,
          geracoes: () => geracoes,
          armazem,
          porteiro,
          canal: null,
          caminhos: () => [new LigacaoDaNuvem(nuvem)],
          lider: () => null,
          apagarDoc: async (e, d) => nuvem.apagarDoc(e, d),
          agora: () => relogio.agora,
          fecharTrancaEm: 0,
        }),
    };
  };
  return { nuvem, relogio, a: aparelho(a), b: aparelho(b) };
}

describe('X7-1: o texto da nota', () => {
  it('o título é a primeira linha com algo, sem a marcação; a prévia, o resto', () => {
    expect(tituloDe('\n\n# Compras da semana\n- [ ] pão\n- [x] **leite**\n')).toBe('Compras da semana');
    expect(previaDe('# Compras da semana\n- [ ] pão\n- [x] **leite**\n')).toBe('pão leite');
    expect(tituloDe('   ')).toBe('');
    expect(tituloDe('| Nome | Idade |\n|---|---|\n| Ana | 30 |')).toBe('Nome Idade');
    expect(previaDe('| Nome | Idade |\n|---|---|\n| Ana | 30 |')).toBe('Ana 30');
  });

  it('a busca ignora acentos e maiúsculas, e toda palavra tem de aparecer', () => {
    expect(casa('acao CORACAO', 'Uma ação do Coração')).toBe(true);
    expect(casa('ação', 'acao')).toBe(true);
    expect(casa('pão queijo', 'só pão')).toBe(false);
    expect(casa('', 'qualquer')).toBe(true);
  });
});

describe('X7-1: as tabelas (P4)', () => {
  it('lê e escreve a tabela do Markdown, com o alinhamento e a barra escapada', () => {
    const t = lerTabela(['| Nome | Valor |', '|:----|----:|', '| a \\| b | 3 |', '| só um |'])!;
    expect(t.cabecalho).toEqual(['Nome', 'Valor']);
    expect(t.alinhamento).toEqual(['esquerda', 'direita']);
    expect(t.linhas).toEqual([
      ['a | b', '3'],
      ['só um', ''],
    ]);
    const md = escreverTabela(t);
    expect(md.split('\n')[1]).toBe('| :----- | ----: |');
    expect(lerTabela(md.split('\n'))).toEqual(t);
    expect(lerTabela(['| a | b |', '| c | d |'])).toBeNull();
  });

  it('acha as tabelas no texto e troca uma pela nova sem mexer no resto', () => {
    const texto = 'Antes\n\n| a | b |\n|---|---|\n| 1 | 2 |\n\nDepois';
    const [achada] = acharTabelas(texto);
    expect(texto.slice(achada!.de, achada!.ate)).toBe('| a | b |\n|---|---|\n| 1 | 2 |');
    let t = comCelula(achada!.tabela, 0, 1, 'dois\nlinhas');
    t = comLinha(t);
    t = comColuna(t, 1);
    const novo = trocarTabela(texto, achada!, t);
    expect(novo.startsWith('Antes\n\n| a ')).toBe(true);
    expect(novo.endsWith('\n\nDepois')).toBe(true);
    const relida = acharTabelas(novo)[0]!.tabela;
    expect(relida.cabecalho).toEqual(['a', '', 'b']);
    expect(relida.linhas).toEqual([
      ['1', '', 'dois linhas'],
      ['', '', ''],
    ]);
    expect(semColuna(semLinha(relida, 0), 1).linhas).toEqual([['', '']]);
    expect(novaTabela(3, 1).linhas).toEqual([['', '', '']]);
  });
});

describe('X7-1: o Notas no núcleo', () => {
  it('dois aparelhos: o caderno e a nota chegam pela nuvem, cifrados; o texto vai e volta', async () => {
    const { a, b, nuvem } = cena();
    const na = await a.ligar();
    const doc = await na.criarNota({ texto: '# Lista do mercado\nqueijo e pão' });
    await na.fecharNota(doc.id);
    await na.descarregar();
    const tudo = [...nuvem.espacos.values()].flat();
    expect(nuvem.espacos.size).toBe(1);
    for (const env of tudo) expect(Buffer.from(env).includes(Buffer.from('mercado'))).toBe(false);

    const nb = await b.ligar();
    await ate(() => nb.notas().length === 1);
    expect(nb.notas()[0]).toMatchObject({ id: doc.id, titulo: 'Lista do mercado', previa: 'queijo e pão', trancada: false });
    const db = await nb.abrirNota(doc.id);
    await ate(() => textoDe(db).includes('pão'));
    mudarTexto(db, '# Lista do mercado\nqueijo, pão e café');
    nb.tocar(doc.id);
    const da = await na.abrirNota(doc.id);
    await ate(() => textoDe(da).includes('café') && na.nota(doc.id)!.previa === 'queijo, pão e café');
    await na.fechar();
    await nb.fechar();
  });

  it('as pastas, fixar, a cor, a ordem da lista e a busca no texto inteiro', async () => {
    const { a, relogio } = cena();
    const n = await a.ligar();
    const casa1 = n.criarPasta('Casa')!;
    const trab = n.criarPasta('  Trabalho ')!;
    expect(n.criarPasta('   ')).toBeNull();
    expect(n.pastas().map((p) => p.nome)).toEqual(['Casa', 'Trabalho']);
    const x = await n.criarNota({ texto: 'Reunião\nA pauta tem orçamento', pasta: trab });
    relogio.agora += 1000;
    const y = await n.criarNota({ texto: 'Feira', pasta: casa1 });
    relogio.agora += 1000;
    const z = await n.criarNota({ texto: 'Solta' });
    expect(n.notas().map((m) => m.id)).toEqual([z.id, y.id, x.id]);
    n.fixar(x.id, true);
    n.colorir(x.id, 'verde');
    expect(n.notas()[0]).toMatchObject({ id: x.id, fixada: true, cor: 'verde' });
    expect(n.notas({ pasta: casa1 }).map((m) => m.id)).toEqual([y.id]);
    expect(n.notas({ pasta: null }).map((m) => m.id)).toEqual([z.id]);
    // a palavra longe do começo (fora da prévia) só se acha no texto inteiro
    mudarTexto(x, 'Reunião\n' + 'linha\n'.repeat(60) + 'o orçamento final');
    n.tocar(x.id);
    expect(n.nota(x.id)!.previa.includes('orçamento')).toBe(false);
    expect((await n.buscar('ORCAMENTO final')).map((m) => m.id)).toEqual([x.id]);
    n.apagarPasta(trab);
    expect(n.nota(x.id)!.pasta).toBeNull();
    expect(n.pastas().map((p) => p.nome)).toEqual(['Casa']);
    n.marcarIdeia(z.id, 'ideia-123');
    expect(n.nota(z.id)!.ideia).toBe('ideia-123');
    await n.fechar();
  });

  it('a nota vazia some ao fechar; a lixeira guarda 30 dias e depois a nota sai de vez, daqui, da nuvem e do outro aparelho', async () => {
    const { a, b, nuvem, relogio } = cena();
    const na = await a.ligar();
    const vazia = await na.criarNota();
    expect(await na.descartarSeVazia(vazia.id)).toBe(true);
    expect(na.nota(vazia.id)).toBeNull();
    const doc = await na.criarNota({ texto: 'Para apagar' });
    expect(await na.descartarSeVazia(doc.id)).toBe(false);
    await na.fecharNota(doc.id);
    await na.descarregar();
    const nb = await b.ligar();
    await ate(() => nb.nota(doc.id) !== null);
    await nb.abrirNota(doc.id).then((d) => ate(() => textoDe(d) === 'Para apagar'));
    await nb.fecharNota(doc.id);
    expect((await b.armazem.registros(doc.id)).length).toBeGreaterThan(0);

    na.apagarNota(doc.id);
    expect(na.notas()).toEqual([]);
    expect(na.notas({ lixeira: true }).map((m) => m.id)).toEqual([doc.id]);
    na.restaurarNota(doc.id);
    expect(na.notas().map((m) => m.id)).toEqual([doc.id]);
    na.apagarNota(doc.id);
    relogio.agora += (DIAS_NA_LIXEIRA - 1) * 86_400_000;
    await na.limparLixeira();
    expect(na.nota(doc.id)).not.toBeNull();
    relogio.agora += 2 * 86_400_000;
    await na.limparLixeira();
    expect(na.nota(doc.id)).toBeNull();
    expect(nuvem.docs().has(doc.id)).toBe(false);
    expect((await a.armazem.registros(doc.id)).length).toBe(0);
    await ate(async () => nb.nota(doc.id) === null && (await b.armazem.registros(doc.id)).length === 0);
    await na.fechar();
    await nb.fechar();
  });

  it('a tranca (P5): a nota trancada vira um documento novo; o de antes, com o texto em claro, sai de todo lugar', async () => {
    const { a, b, nuvem } = cena();
    const na = await a.ligar();
    const doc = await na.criarNota({ texto: 'Segredo\nA senha do cofre é 1234' });
    const velho = doc.id;
    await na.fecharNota(velho);
    await expect(na.trancarNota(velho)).rejects.toMatchObject({ codigo: 'sem-tranca' });
    await na.criarSenha('cavalo azul');
    await expect(na.criarSenha('outra')).rejects.toMatchObject({ codigo: 'ja-tem-tranca' });
    const novo = await na.trancarNota(velho);
    expect(novo).not.toBe(velho);
    expect(na.nota(velho)).toBeNull();
    expect(na.nota(novo)).toMatchObject({ titulo: 'Segredo', previa: '', trancada: true });
    await expect(na.abrirNota(novo)).rejects.toMatchObject({ codigo: 'trancada' });
    expect(await na.lerTrancada(novo)).toBe('Segredo\nA senha do cofre é 1234');
    await na.descarregar();
    expect(nuvem.docs().has(velho)).toBe(false);
    expect((await a.armazem.registros(velho)).length).toBe(0);

    // o outro aparelho: a tranca fechada até a senha certa
    const nb = await b.ligar();
    await ate(() => nb.nota(novo) !== null);
    expect(nb.temTranca).toBe(true);
    await expect(nb.lerTrancada(novo)).rejects.toMatchObject({ codigo: 'tranca-fechada' });
    expect(await nb.abrirTranca('cavalo verde')).toBe(false);
    expect(await nb.abrirTranca('cavalo azul')).toBe(true);
    await ate(async () => (await nb.lerTrancada(novo)) !== '');
    expect(await nb.lerTrancada(novo)).toBe('Segredo\nA senha do cofre é 1234');
    await nb.gravarTrancada(novo, 'Segredo novo\n5678');
    await ate(async () => (await na.lerTrancada(novo)) === 'Segredo novo\n5678');
    expect(na.nota(novo)!.titulo).toBe('Segredo novo');

    // trocar a senha não muda as notas; fechar a tranca zera a chave
    expect(await na.trocarSenha('errada', 'nova senha')).toBe(false);
    expect(await na.trocarSenha('cavalo azul', 'nova senha')).toBe(true);
    na.fecharTranca();
    await expect(na.lerTrancada(novo)).rejects.toMatchObject({ codigo: 'tranca-fechada' });
    expect(await na.abrirTranca('cavalo azul')).toBe(false);
    expect(await na.abrirTranca('nova senha')).toBe(true);

    // destrancar de vez: o texto volta a ser um Y.Text num documento novo
    const claro = await na.destrancarNota(novo);
    expect(na.nota(claro)).toMatchObject({ trancada: false, titulo: 'Segredo novo', previa: '5678' });
    expect(textoDe(await na.abrirNota(claro))).toBe('Segredo novo\n5678');
    await ate(() => nb.nota(claro) !== null && nb.nota(novo) === null);
    await na.fechar();
    await nb.fechar();
  }, 30_000);

  it('sem conta: as notas deste aparelho vão para a conta (as trancadas também, com a mesma senha)', async () => {
    const local = cena();
    const conta = cena();
    const nl = await local.a.ligar();
    const p = nl.criarPasta('Ideias')!;
    const d1 = await nl.criarNota({ texto: 'Primeira', pasta: p });
    await nl.criarSenha('sol');
    const d2 = await nl.criarNota({ texto: 'Escondida' });
    const t2 = await nl.trancarNota(d2.id);
    const nc = await conta.a.ligar();
    expect(await nl.copiarPara(nc)).toBe(2);
    expect(await nl.copiarPara(nc)).toBe(0);
    expect(nc.nota(d1.id)).toMatchObject({ titulo: 'Primeira', pasta: p });
    expect(textoDe(await nc.abrirNota(d1.id))).toBe('Primeira');
    expect(await nc.abrirTranca('sol')).toBe(true);
    expect(await nc.lerTrancada(t2)).toBe('Escondida');
    await nl.fechar();
    await nc.fechar();
  }, 20_000);
});

describe('X7-1b: o .ekfr das notas', () => {
  it('exportar e importar: o texto, a pasta pelo nome, fixada, a cor e as horas; a trancada só com a tranca aberta', async () => {
    const { a, b, relogio } = cena();
    const na = await a.ligar();
    const aulas = na.criarPasta('Aulas')!;
    na.criarPasta('Vazia');
    const x = await na.criarNota({ texto: '# Compras\n- [ ] pão\n\n| item | qtd |\n| --- | --: |\n| ovo | 12 |', pasta: aulas });
    await na.fecharNota(x.id);
    na.fixar(x.id, true);
    na.colorir(x.id, 'amarelo');
    const criada = na.nota(x.id)!.criada;
    relogio.agora += 60_000;
    const y = await na.criarNota({ texto: 'Solta' });
    await na.fecharNota(y.id);
    const lixo = await na.criarNota({ texto: 'Na lixeira' });
    await na.fecharNota(lixo.id);
    na.apagarNota(lixo.id);
    await na.criarSenha('cavalo azul');
    const t = await na.criarNota({ texto: 'Segredo\n1234' });
    await na.fecharNota(t.id);
    const trancada = await na.trancarNota(t.id);

    // sem pedir, a trancada fica de fora; a da lixeira também; só a pasta usada vai
    const arquivo = await na.exportar({ titulo: 'Minhas  notas' });
    const lido = lerNotasDoEkfr(arquivo)!;
    expect(lido.pastas).toEqual([{ nome: 'Aulas', ordem: 1 }]);
    expect(lido.notas.map((n) => n.texto)).toEqual(['# Compras\n- [ ] pão\n\n| item | qtd |\n| --- | --: |\n| ovo | 12 |', 'Solta']);
    expect(lido.notas[0]).toMatchObject({ pasta: 'Aulas', fixada: true, cor: 'amarelo', criada });
    expect(Buffer.from(arquivo).includes(Buffer.from('1234'))).toBe(false);
    // com a tranca fechada, pedir a trancada falha; aberta, ela sai em claro
    na.fecharTranca();
    await expect(na.exportar({ ids: [trancada], trancadas: true })).rejects.toMatchObject({ codigo: 'tranca-fechada' });
    expect(await na.abrirTranca('cavalo azul')).toBe(true);
    expect(lerNotasDoEkfr(await na.exportar({ ids: [trancada], trancadas: true }))!.notas.map((n) => n.texto)).toEqual(['Segredo\n1234']);
    // mesmos dados = mesmos bytes
    expect(Buffer.from(await na.exportar({ titulo: 'Minhas  notas' })).equals(Buffer.from(arquivo))).toBe(true);

    // outro caderno (o outro aparelho, já com a pasta "Aulas" chegada) recebe notas novas
    const nb = await b.ligar();
    await ate(() => nb.notas().length === 3 && nb.pastas().some((p) => p.nome === 'Aulas'));
    expect(await nb.importar(arquivo)).toBe(2);
    expect(nb.notas().length).toBe(5);
    expect(nb.pastas().filter((p) => p.nome === 'Aulas')).toHaveLength(1);
    const nova = nb.notas().find((n) => n.titulo === 'Compras' && n.id !== x.id)!;
    expect(nova).toMatchObject({ pasta: nb.pastas().find((p) => p.nome === 'Aulas')!.id, fixada: true, cor: 'amarelo', criada, trancada: false });
    expect(nova.previa).toContain('pão');
    await na.fechar();
    await nb.fechar();
  }, 20_000);

  it('o que vem de fora: outro app ou tipo, maior novo, lixo; a nota e a pasta que não servem ficam de fora', () => {
    expect(lerNotasDoEkfr(new Uint8Array([1, 2, 3]))).toBeNull();
    const com = (env: Partial<{ app: string; tipo: string; formato: string }>, json: string) =>
      gravarEkfr({ app: 'notas', tipo: 'notas', formato: '1.0.0', gravadoPor: 'teste@1', ...env }, { 'notas.json': strToU8(json) });
    expect(lerNotasDoEkfr(com({ app: 'writer', tipo: 'ideias' }, '{"notas":[]}'))).toBeNull();
    expect(lerNotasDoEkfr(com({ formato: '2.0.0' }, '{"notas":[]}'))).toBeNull();
    expect(lerNotasDoEkfr(com({}, 'não é json'))).toBeNull();
    expect(lerNotasDoEkfr(com({}, '{"pastas":[]}'))).toBeNull();
    // um menor mais novo abre; campos que não conhece ficam de fora
    const r = lerNotasDoEkfr(
      com(
        { formato: '1.4.0' },
        JSON.stringify({
          pastas: [{ nome: '  Casa ' }, { nome: '' }, 7, { nome: 'Casa' }],
          notas: [{ texto: 'boa', pasta: 'Nova', cor: 'laranja', fixada: 'sim', criada: 'ontem', extra: 1 }, { texto: 5 }, null, { texto: 'x'.repeat(1_000_001) }],
        }),
      ),
    )!;
    expect(r.pastas).toEqual([
      { nome: 'Casa', ordem: 1 },
      { nome: 'Nova', ordem: 2 },
    ]);
    expect(r.notas).toEqual([{ texto: 'boa', pasta: 'Nova', fixada: false, cor: null, criada: null, mudou: null }]);
    // o que sai daqui volta igual
    const ida = { pastas: [{ nome: 'A', ordem: 3 }], notas: [{ texto: 't', pasta: 'A', fixada: false, cor: 'rosa' as const, criada: 0, mudou: 1000 }] };
    expect(lerNotasDoEkfr(notasParaEkfr(ida))).toEqual(ida);
  });
});

describe('RA-5/S1: depois de revogar um aparelho, o aparelho novo lê tudo', () => {
  /** Três aparelhos da mesma pessoa (R, que vai ser revogado; A, que fica; N, novo), com um porteiro só e a nuvem. */
  function trio() {
    const kit = novoKit('pt');
    const pessoa = identidadeDaSemente(kit.semente);
    const geracoes = new Map([[1, chaveDeCaixa(kit.semente, 1).segredo]]);
    const nuvem = new Nuvem();
    const [r, a, n, n2] = [novoAparelho().identidade, novoAparelho().identidade, novoAparelho().identidade, novoAparelho().identidade];
    const porteiro = new PorteiroSimples();
    for (const [ap, nome] of [[r, 'R'], [a, 'A'], [n, 'N'], [n2, 'N2']] as const) porteiro.apresentar(apresentarAparelho(pessoa, ap, nome));
    porteiro.definirPapel(pessoa.endereco, 'dono');
    const aparelho = (id: Identidade) => {
      const armazem = new ArmazemMemoria(new Memoria());
      return {
        id,
        armazem,
        ligar: (extra: { readonly nuvem?: () => Promise<null>; readonly esperaDaNuvem?: number } = {}) =>
          NotasNoNucleo.ligar({
            pessoa: pessoa.endereco,
            identidade: id,
            geracoes: () => geracoes,
            armazem,
            porteiro,
            canal: null,
            caminhos: () => [new LigacaoDaNuvem(nuvem)],
            lider: () => null,
            apagarDoc: async (e, d) => nuvem.apagarDoc(e, d),
            fecharTrancaEm: 0,
            ...extra,
          }),
      };
    };
    return { pessoa, porteiro, r: aparelho(r), a: aparelho(a), n: aparelho(n), n2: aparelho(n2) };
  }
  const basesDe = async (arm: ArmazemMemoria, doc: string, aparelho: string) => (await arm.registros(doc)).filter((x) => x.tipo === 'base' && x.aparelho === aparelho).length;

  it('R escreve, A muda por cima, R revogado → uma base de A em três aberturas (no caderno e na nota de R), e N lê tudo', async () => {
    const { pessoa, porteiro, r, a, n, n2 } = trio();
    const nr = await r.ligar();
    const deR = (await nr.criarNota({ texto: '# Compras\npão' })).id;
    await nr.descarregar();
    await nr.sincronizarAgora();
    await nr.fechar();

    const na = await a.ligar();
    await ate(() => na.nota(deR) !== null);
    const doc = await na.abrirNota(deR);
    await ate(() => textoDe(doc) === '# Compras\npão');
    mudarTexto(doc, '# Compras\npão\nleite');
    const deA = (await na.criarNota({ texto: '# Outra\nde A' })).id;
    await na.descarregar();
    await na.sincronizarAgora();
    const caderno = na.caderno.id;
    await na.fechar();

    expect(porteiro.revogar(revogarAparelho(pessoa, r.id.endereco))).toBe(true);
    // sem a base, o aparelho novo recusa o que R escreveu, e o que A mudou por cima não se lê (o defeito)
    const nn = await n.ligar();
    await ate(() => nn.nota(deA) !== null);
    expect(nn.nota(deR)).toBeNull();
    await nn.fechar();

    for (let vez = 0; vez < 3; vez++) {
      const x = await a.ligar();
      await x.conferirRevogacoes();
      await x.sincronizarAgora();
      await x.fechar();
    }
    expect(await basesDe(a.armazem, caderno, a.id.endereco)).toBe(1);
    expect(await basesDe(a.armazem, deR, a.id.endereco)).toBe(1);
    // a nota que só A escreveu não precisa de base
    expect(await basesDe(a.armazem, deA, a.id.endereco)).toBe(0);

    const novo = await n2.ligar();
    await ate(() => novo.nota(deR) !== null && novo.nota(deA) !== null);
    expect(novo.nota(deR)?.titulo).toBe('Compras');
    const lida = await novo.abrirNota(deR);
    await ate(() => textoDe(lida) === '# Compras\npão\nleite');
    await novo.fechar();
  });

  it('sem ficar em dia com a nuvem, nenhuma base (fica para a próxima vez)', async () => {
    const { pessoa, porteiro, r, a } = trio();
    const nr = await r.ligar();
    await nr.criarNota({ texto: 'de R' });
    await nr.descarregar();
    await nr.sincronizarAgora();
    await nr.fechar();
    const na = await a.ligar();
    await ate(() => na.notas().length === 1);
    const caderno = na.caderno.id;
    await na.fechar();
    expect(porteiro.revogar(revogarAparelho(pessoa, r.id.endereco))).toBe(true);

    // a nuvem não responde: a base fica para depois
    const calada = await a.ligar({ nuvem: async () => null, esperaDaNuvem: 50 });
    expect(await calada.conferirRevogacoes()).toBe(0);
    await calada.fechar();
    expect(await basesDe(a.armazem, caderno, a.id.endereco)).toBe(0);
  });
});
