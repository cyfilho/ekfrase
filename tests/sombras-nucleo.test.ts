// SPDX-License-Identifier: MPL-2.0

/**
 * O Livro das Sombras no núcleo Yjs (`apps/biblioteca/src/grimorio/sombras-nucleo.ts`):
 * - salvar e remover feitiços do Grimório Ekfrase (favorito + anotação pessoal);
 * - criar e editar rituais próprios como documentos Yjs (`sombra`);
 * - exclusão pela lixeira de 48 h (`CicloDoEspaco` + `IndiceDoCiclo`, Regra 11) e restauração;
 * - uso offline sem conta e cópia segura para a conta Ekfrase ao entrar (`copiarPara`): as duas notas do mesmo feitiço ficam, e a
 *   cópia do aparelho só sai com tudo gravado na conta;
 * - dois aparelhos mudando o mesmo ritual sem se falar (só vai ao documento o campo que mudou).
 */
import { apresentarAparelho, chaveDeCaixa, novaPessoa, novoAparelho } from '../packages/identidade/src/index.ts';
import { ArmazemMemoria, PorteiroSimples, type GuardaDeTextos } from '../packages/sincronia/src/index.ts';
import { ligacaoNaMemoria, resumoDoArmazem, soAPessoa, TransportePar } from '../packages/transporte/src/index.ts';
import { afterEach, describe, expect, it } from 'vitest';
import { chaveCaderno } from '../apps/biblioteca/src/grimorio/dados.ts';
import { criarFeiticoVazio, type FeiticoPessoal, type FeiticoSalvo } from '../apps/biblioteca/src/grimorio/sombras.ts';
import { juntarNotas, levarSombrasParaAConta, ligarSombrasSemConta, SombrasNoNucleo, type DependenciasDasSombras } from '../apps/biblioteca/src/grimorio/sombras-nucleo.ts';

async function abrirSombras(agora?: () => number): Promise<SombrasNoNucleo> {
  const pessoa = novaPessoa();
  const g1 = chaveDeCaixa(pessoa.kit.semente, 1).segredo;
  const ap = novoAparelho().identidade;
  const cert = apresentarAparelho(pessoa.identidade, ap, 'PC');
  const porteiro = new PorteiroSimples();
  porteiro.apresentar(cert);
  porteiro.definirPapel(pessoa.identidade.endereco, 'dono');

  return SombrasNoNucleo.ligar({
    pessoa: pessoa.identidade.endereco,
    identidade: ap,
    geracoes: () => new Map([[1, g1]]),
    armazem: new ArmazemMemoria(),
    porteiro,
    canal: null,
    caminhos: () => [],
    lider: () => null,
    ...(agora ? { agora } : {}),
  });
}

function itemSalvo(slug: string, id: string, nota: string, favorito: boolean): FeiticoSalvo {
  return {
    chave: chaveCaderno(slug, id),
    obraSlug: slug,
    obraTitulo: slug,
    feiticoId: id,
    feiticoTitulo: id,
    favorito,
    nota,
    atualizadoEm: '2026-12-28T12:00:00.000Z',
  };
}

describe('Livro das Sombras no núcleo Yjs', () => {
  it('salva feitiços do Grimório, cria rituais próprios, envia à lixeira de 48 h e restaura', async () => {
    let relogio = 1_700_000_000_000;
    const s = await abrirSombras(() => relogio);

    // 1. Feitiço salvo do Grimório
    const salvo = itemSalvo('pgm', 'PGM-IV-1', 'Usar incenso de olíbano', true);
    s.salvarFeiticoDoGrimorio(salvo);
    let snap = s.ler();
    expect(Object.keys(snap.salvos)).toHaveLength(1);
    expect(snap.salvos[salvo.chave]).toMatchObject({ obraSlug: 'pgm', feiticoId: 'PGM-IV-1', favorito: true, nota: 'Usar incenso de olíbano' });

    // 2. Ritual próprio (documento Yjs `sombra` + CicloDoEspaco)
    const base = criarFeiticoVazio();
    const r: FeiticoPessoal = {
      ...base,
      titulo: 'Invocação da Lua Nova',
      materiaisTexto: '1 vela branca\nÁgua limpa',
      passosTexto: 'Acender a vela ao pôr do sol.',
    };
    const gravado = await s.salvarProprio(r);

    snap = s.ler();
    expect(snap.proprios).toHaveLength(1);
    expect(snap.proprios[0]?.titulo).toBe('Invocação da Lua Nova');
    expect(s.ciclo.lixeira()).toHaveLength(0);

    // 3. Apagar vai para a lixeira de 48 h do CicloDoEspaco (nunca some de imediato)
    relogio += 1000;
    await s.apagarProprio(gravado.id);
    expect(s.ler().proprios).toHaveLength(0);
    expect(s.ciclo.lixeira()).toHaveLength(1);
    expect(s.ciclo.lixeira()[0]?.doc).toBe(gravado.id);

    // 4. Restaurar da lixeira traz o ritual de volta intacto
    relogio += 1000;
    await s.restaurarProprio(gravado.id);
    expect(s.ciclo.lixeira()).toHaveLength(0);
    expect(s.ler().proprios).toHaveLength(1);
    expect(s.ler().proprios[0]?.materiaisTexto).toContain('vela branca');

    await s.fechar();
  });

  it('leva rituais escritos offline sem conta para a conta Ekfrase ao entrar', async () => {
    const offline = await abrirSombras();
    const conta = await abrirSombras();

    const salvo = itemSalvo('aradia', 'AR-01', 'Nota offline', false);
    offline.salvarFeiticoDoGrimorio(salvo);
    const ritual: FeiticoPessoal = {
      ...criarFeiticoVazio(),
      titulo: 'Ritual Offline',
      passosTexto: 'Meditar em silêncio.',
    };
    await offline.salvarProprio(ritual);

    await offline.copiarPara(conta);

    const snapConta = conta.ler();
    expect(Object.keys(snapConta.salvos)).toHaveLength(1);
    expect(snapConta.salvos[salvo.chave]?.nota).toBe('Nota offline');
    expect(snapConta.proprios).toHaveLength(1);
    expect(snapConta.proprios[0]?.titulo).toBe('Ritual Offline');

    await offline.fechar();
    await conta.fechar();
  });
});

const abertas: SombrasNoNucleo[] = [];
afterEach(async () => {
  for (const s of abertas.splice(0)) await s.fechar().catch(() => undefined);
});

const esperar = (ms = 120) => new Promise<void>((r) => setTimeout(r, ms));

/** Uma pessoa com dois aparelhos e um fio entre eles (`cortar` = sem internet). */
function doisAparelhos() {
  const pessoa = novaPessoa();
  const g1 = chaveDeCaixa(pessoa.kit.semente, 1).segredo;
  const ap = [novoAparelho().identidade, novoAparelho().identidade] as const;
  const porteiro = new PorteiroSimples();
  for (const [i, a] of ap.entries()) porteiro.apresentar(apresentarAparelho(pessoa.identidade, a, `aparelho ${i}`));
  const eu = pessoa.identidade.endereco;
  porteiro.definirPapel(eu, 'dono');
  const fio = ligacaoNaMemoria({ quem: { a: { aparelho: ap[0].endereco, pessoa: eu }, b: { aparelho: ap[1].endereco, pessoa: eu } } });
  const armazens = [new ArmazemMemoria(), new ArmazemMemoria()] as const;
  const abrir = async (qual: 0 | 1, mais: Partial<DependenciasDasSombras> = {}) => {
    const s = await SombrasNoNucleo.ligar({
      pessoa: eu,
      identidade: ap[qual],
      geracoes: () => new Map([[1, g1]]),
      armazem: armazens[qual],
      porteiro,
      canal: null,
      caminhos: () => [new TransportePar({ nome: 'par', canal: qual === 0 ? fio.a : fio.b, ehMembro: soAPessoa(eu), intervaloDoTenho: 0 })],
      lider: () => null,
      ...mais,
    });
    abertas.push(s);
    return s;
  };
  return { abrir, fio, armazens, porteiro, eu };
}

/** O que ficou sem conta neste aparelho, com um armazém em que se pode estragar um documento. */
function semContaDeTeste() {
  const textos = new Map<string, string>();
  const guarda: GuardaDeTextos = { ler: (k) => textos.get(k) ?? null, gravar: (k, v) => void (v === null ? textos.delete(k) : textos.set(k, v)) };
  const estragados = new Set<string>();
  const memoria = new ArmazemMemoria();
  const armazem = new Proxy(memoria, {
    get(alvo, k) {
      if (k === 'pedacos') return (doc: string) => (estragados.has(doc) ? Promise.reject(new Error('disco')) : alvo.pedacos(doc));
      const v: unknown = Reflect.get(alvo, k, alvo);
      return typeof v === 'function' ? (v as (...a: unknown[]) => unknown).bind(alvo) : v;
    },
  });
  let apagado = 0;
  return {
    o: { guarda, abrirArmazem: async () => armazem, apagarArmazem: async () => void apagado++ },
    estragados,
    apagado: () => apagado,
  };
}

const ritualDe = (titulo: string, passosTexto: string): FeiticoPessoal => ({ ...criarFeiticoVazio(), titulo, passosTexto });

describe('levar à conta o que se escreveu sem conta', () => {
  it('a conta já tem nota do mesmo feitiço: ficam as duas, e de novo não duplica', async () => {
    const offline = await abrirSombras();
    const conta = await abrirSombras();
    abertas.push(offline, conta);
    offline.salvarFeiticoDoGrimorio(itemSalvo('aradia', 'AR-01', 'nota do trem', true));
    conta.salvarFeiticoDoGrimorio(itemSalvo('aradia', 'AR-01', 'nota da conta', false));

    expect(await offline.copiarPara(conta)).toEqual({ copiados: 1, completo: true });
    await offline.copiarPara(conta);
    const junto = conta.ler().salvos[chaveCaderno('aradia', 'AR-01')];
    expect(junto).toMatchObject({ nota: 'nota da conta\n\nnota do trem', favorito: true });

    expect(juntarNotas('', 'b')).toBe('b');
    expect(juntarNotas('a', ' ')).toBe('a');
    expect(juntarNotas('a e b', 'b')).toBe('a e b');
    expect(juntarNotas('b', 'a e b')).toBe('a e b');
  });

  it('importar um arquivo também junta as notas', async () => {
    const conta = await abrirSombras();
    abertas.push(conta);
    const doArquivo = itemSalvo('aradia', 'AR-01', 'nota do arquivo', false);
    conta.salvarFeiticoDoGrimorio(itemSalvo('aradia', 'AR-01', 'nota da conta', true));
    await conta.mesclarLivro({ salvos: { [doArquivo.chave]: doArquivo }, proprios: [] });
    expect(conta.ler().salvos[doArquivo.chave]).toMatchObject({ nota: 'nota da conta\n\nnota do arquivo', favorito: true });
  });

  it('um ritual que não abre fica no aparelho, sem chegar vazio à conta; o resto vai uma vez só', async () => {
    const sc = semContaDeTeste();
    const conta = await abrirSombras();
    abertas.push(conta);
    const daqui = (await ligarSombrasSemConta(sc.o)).sombras;
    daqui.salvarFeiticoDoGrimorio(itemSalvo('aradia', 'AR-01', 'nota do trem', false));
    const bom = await daqui.salvarProprio(ritualDe('Bom', 'um passo'));
    const ruim = await daqui.salvarProprio(ritualDe('Ruim', 'outro passo'));
    await daqui.fechar();

    sc.estragados.add(ruim.id);
    await levarSombrasParaAConta(conta, sc.o);
    expect(sc.apagado()).toBe(0);
    expect(conta.ler().proprios.map((p) => p.titulo)).toEqual(['Bom']);

    // na conta a pessoa apaga a nota e muda o ritual; sem conta, muda o mesmo ritual de outro jeito
    conta.removerSalvo(chaveCaderno('aradia', 'AR-01'));
    await conta.salvarProprio({ ...bom, passosTexto: 'mudado na conta' });
    const deNovo = (await ligarSombrasSemConta(sc.o)).sombras;
    await deNovo.salvarProprio({ ...bom, passosTexto: 'mudado sem conta' });
    await deNovo.fechar();

    sc.estragados.clear();
    await levarSombrasParaAConta(conta, sc.o);
    expect(sc.apagado()).toBe(1);
    expect(conta.ler().salvos).toEqual({});
    expect(conta.ler().proprios.map((p) => `${p.titulo}: ${p.passosTexto}`).sort()).toEqual(['Bom: mudado na conta', 'Bom: mudado sem conta', 'Ruim: outro passo']);
  });

  it('numa conta em que não se escreve, nada vai e nada se apaga', async () => {
    const sc = semContaDeTeste();
    const m = doisAparelhos();
    const conta = await m.abrir(0);
    const daqui = (await ligarSombrasSemConta(sc.o)).sombras;
    daqui.salvarFeiticoDoGrimorio(itemSalvo('aradia', 'AR-01', 'nota do trem', false));
    await daqui.fechar();
    m.porteiro.definirPapel(m.eu, 'leitor');
    expect(await levarSombrasParaAConta(conta, sc.o)).toBe(0);
    expect(sc.apagado()).toBe(0);
  });

  it('num aparelho novo, espera o que a conta tem na nuvem descer antes de juntar', async () => {
    const sc = semContaDeTeste();
    const m = doisAparelhos();
    const antigo = await m.abrir(0);
    antigo.salvarFeiticoDoGrimorio(itemSalvo('aradia', 'AR-01', 'nota da conta', false));
    await antigo.descarregar();
    m.fio.cortar();
    const daNuvem = async () => resumoDoArmazem(m.armazens[0], (await m.armazens[0].documentos()).map((d) => d.id));
    const novo = await m.abrir(1, { nuvem: daNuvem, esperaDaNuvem: 700 });
    const daqui = (await ligarSombrasSemConta(sc.o)).sombras;
    daqui.salvarFeiticoDoGrimorio(itemSalvo('aradia', 'AR-01', 'nota do trem', false));
    await daqui.fechar();

    expect(await levarSombrasParaAConta(novo, sc.o)).toBe(0);
    expect(sc.apagado()).toBe(0);
    expect(novo.ler().salvos).toEqual({});

    m.fio.religar();
    await esperar();
    expect(await levarSombrasParaAConta(novo, sc.o)).toBe(1);
    expect(sc.apagado()).toBe(1);
    await esperar();
    for (const s of [antigo, novo]) expect(s.ler().salvos[chaveCaderno('aradia', 'AR-01')]?.nota).toBe('nota da conta\n\nnota do trem');
  });
});

describe('o mesmo ritual em dois aparelhos', () => {
  it('sem internet, cada um muda um campo: ficam os dois', async () => {
    const m = doisAparelhos();
    const [a, b] = [await m.abrir(0), await m.abrir(1)];
    const r = await a.salvarProprio({ ...ritualDe('Lua', 'acender a vela'), notasPessoais: 'de antes' });
    await esperar();
    expect(b.ler().proprios[0]?.passosTexto).toBe('acender a vela');

    m.fio.cortar();
    await a.salvarProprio({ ...r, titulo: 'Lua nova', atualizadoEm: '2027-01-01T10:00:00.000Z' }, r);
    await b.salvarProprio({ ...r, passosTexto: 'acender duas velas', atualizadoEm: '2027-01-01T11:00:00.000Z' }, r);
    await a.descarregar();
    await b.descarregar();
    m.fio.religar();
    await esperar(400);
    for (const s of [a, b]) expect(s.ler().proprios[0]).toMatchObject({ titulo: 'Lua nova', passosTexto: 'acender duas velas', notasPessoais: 'de antes' });
  });

  it('com o editor aberto num, o que o outro mudou não volta atrás', async () => {
    const m = doisAparelhos();
    const [a, b] = [await m.abrir(0), await m.abrir(1)];
    const aberto = await a.salvarProprio(ritualDe('Lua', 'acender a vela'));
    await esperar();
    await b.salvarProprio({ ...aberto, passosTexto: 'acender duas velas' }, aberto);
    await esperar();
    // a tela de A ainda tem os passos de quando abriu
    const salvo = await a.salvarProprio({ ...aberto, titulo: 'Lua nova' }, aberto);
    expect(salvo.passosTexto).toBe('acender duas velas');
    await esperar();
    for (const s of [a, b]) expect(s.ler().proprios[0]).toMatchObject({ titulo: 'Lua nova', passosTexto: 'acender duas velas' });
  });

  it('no mesmo feitiço salvo, um marca o favorito e o outro escreve a nota: ficam os dois', async () => {
    const m = doisAparelhos();
    const [a, b] = [await m.abrir(0), await m.abrir(1)];
    a.salvarFeiticoDoGrimorio(itemSalvo('aradia', 'AR-01', 'de antes', false));
    await a.descarregar();
    await esperar();
    expect(b.ler().salvos[chaveCaderno('aradia', 'AR-01')]?.nota).toBe('de antes');

    m.fio.cortar();
    a.salvarFeiticoDoGrimorio(itemSalvo('aradia', 'AR-01', 'de antes', true));
    b.salvarFeiticoDoGrimorio(itemSalvo('aradia', 'AR-01', 'nota nova', false));
    await a.descarregar();
    await b.descarregar();
    m.fio.religar();
    await esperar(400);
    for (const s of [a, b]) expect(s.ler().salvos[chaveCaderno('aradia', 'AR-01')]).toMatchObject({ favorito: true, nota: 'nota nova' });
  });

  it('salvar sem mudar nada não grava nada', async () => {
    const m = doisAparelhos();
    const a = await m.abrir(0);
    const r = await a.salvarProprio(ritualDe('Lua', 'acender a vela'));
    const antes = (await m.armazens[0].registros(r.id)).length;
    await a.salvarProprio({ ...r, atualizadoEm: '2027-01-01T10:00:00.000Z' }, r);
    expect((await m.armazens[0].registros(r.id)).length).toBe(antes);
    expect(a.ler().proprios[0]?.atualizadoEm).toBe(r.atualizadoEm);
  });
});
