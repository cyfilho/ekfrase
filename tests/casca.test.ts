// SPDX-License-Identifier: MPL-2.0
/**
 * A casca do computador sem o Electron (sistema/writer-os/casca): o banco cifrado, o cofre (senha
 * obrigatória, DEC-P063), os dados do Writer (pasta → senha → espelho), o espelho `.md` e as teclas
 * que nunca chegam ao Chromium. A janela, a rede e as travas de navegação rodam no Electron e são
 * conferidas por `npm run teclado` (tests/casca.spec.ts).
 */
import { DONO_LOCAL, Escrita, marcaDoComputador, nomeConfere, nomeDoDisco, servirArmazem, tipoDaParte } from '@ekfrase/writer-nucleo';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { abrirBanco, ErroDoBanco, modoDoBanco, senhaAbre } from '../sistema/writer-os/casca/src/motor/banco.ts';
import { Cofre } from '../sistema/writer-os/casca/src/motor/cofre.ts';
import { caminhoSeguro, EspelhoDePasta, LISTA } from '../sistema/writer-os/casca/src/motor/espelho.ts';
import { lerMarcador, pastaDoApp } from '../sistema/writer-os/casca/src/motor/pastas.ts';
import { destinoDaApi } from '../sistema/writer-os/casca/src/motor/destino.ts';
import { cookiesParaGuardar, cookiesParaOrigem, FilaDosCookies, filtrarCookiesPersistentes, mesclarCookiesDoCofre } from '../sistema/writer-os/casca/src/motor/cookies.ts';
import { discosUSB, escolherLuz, estadoDoCabo, lerConsulta, lerLinhaInstalar, SistemaSimulado } from '../sistema/writer-os/casca/src/motor/sistema.ts';
import { teclaProibida } from '../sistema/writer-os/casca/src/motor/teclas.ts';
import { caminhoDoPedido } from '../sistema/writer-os/casca/src/motor/servir.ts';
import { lerEfi } from '../sistema/writer-os/casca/src/writer/agente-teste.ts';
import { arquivoDosDocs, DadosDoWriter, NOME_DA_PASTA } from '../sistema/writer-os/casca/src/writer/dados.ts';
import { arquivoDoDono } from '../sistema/writer-os/casca/src/writer/armazem-sqlite.ts';
import { arquivosDoEspelho } from '../sistema/writer-os/casca/src/writer/espelho-md.ts';
import { ArmazemPonte } from '@ekfrase/writer-nucleo';
import { EscritaNoNucleo, lerNucleo, LocalNaMemoria, migrar, type FonteDoLeitor } from '@ekfrase/writer-nucleo/nucleo';
import { apresentarAparelho, chaveDeCaixa, identidadeDaSemente, novoAparelho, publicasParaJson } from '@ekfrase/identidade';
import { NotasNoNucleo } from '@ekfrase/notas';
import { ArmazemPelaPonte, PorteiroSimples, type MetodoDocs } from '@ekfrase/sincronia';
import { ARQUIVO_DO_SELO, dadosSimulados, passoDaTecla, WriterOS } from '../sistema/writer-os/casca/src/writer/os.ts';
import type { Pagina } from '../sistema/writer-os/casca/src/writer/pagina.ts';
import { abrirSelado, novoPar, publicaDaPrivada, selar } from '../sistema/writer-os/casca/src/motor/selo.ts';
import { abrirNaMesma, deixarPassar, lerConectividade, siteDe } from '../sistema/writer-os/casca/src/motor/portal-regras.ts';
import { COM_ARQUIVO_OVPN, filtrarOvpn, filtrarWireguard, nomeDaVpn, PROIBIDAS_OVPN, PROIBIDAS_WIREGUARD, qualLigarSozinha, tipoDaVpn } from '../sistema/writer-os/casca/src/motor/vpn-regras.ts';
import { lerRespostaVpn, lerVpnsNmcli, nomesVpnPlugin } from '../sistema/writer-os/casca/src/motor/sistema.ts';
import {
  codigoValido,
  erroDoOpenconnect,
  hostDoServidor,
  IMPRESSAO_SIMULADA,
  IMPRESSAO_VPN,
  lerAutenticacao,
  limparServidor,
  nomeDaVpnEmpresa,
  protocoloValido,
  SERVIDOR_VPN,
  servidorValido,
} from '../sistema/writer-os/casca/src/motor/vpn-regras.ts';
import { totp } from '../sistema/writer-os/casca/src/writer/agente-teste.ts';

const pastas: string[] = [];
const temp = (): string => {
  const p = mkdtempSync(join(tmpdir(), 'ekfrase-casca-teste-'));
  pastas.push(p);
  return p;
};
afterEach(() => {
  for (const p of pastas.splice(0)) rmSync(p, { recursive: true, force: true });
});

function todos(pasta: string): string[] {
  if (!existsSync(pasta)) return [];
  return readdirSync(pasta).flatMap((n) => {
    const c = join(pasta, n);
    return statSync(c).isDirectory() ? todos(c) : [c];
  });
}

describe('RA-6/B2: o caminho do pedido na janela (motor/servir.ts)', () => {
  it('decodifica o caminho e devolve null (404) para o % malformado, sem lançar', () => {
    expect(caminhoDoPedido('/writer/a%20b.js')).toBe('/writer/a b.js');
    expect(caminhoDoPedido('/writer/app/ideias')).toBe('/writer/app/ideias');
    expect(caminhoDoPedido('/writer/%E0%A4%A')).toBeNull();
    expect(caminhoDoPedido('/writer/%')).toBeNull();
    expect(caminhoDoPedido('/writer/%zz')).toBeNull();
  });
});

describe('rede: para onde vai o pedido da página (motor/rede.ts)', () => {
  // a página pede app://writer/api/v1/…; a janela entrega o que vem depois de /api/
  it('a versão não entra duas vezes (o login do computador dava "rota" em 14/11)', () => {
    expect(destinoDaApi('v1/conta/eu', 'https://ekfrase.com/api/v1/')).toBe('https://ekfrase.com/api/v1/conta/eu');
    expect(destinoDaApi('/v1/conta/entrar', 'https://ekfrase.com/api/v1/')).toBe('https://ekfrase.com/api/v1/conta/entrar');
    expect(destinoDaApi('v1/escrita/lote', 'https://outro.exemplo/ekfrase/api/v1')).toBe('https://outro.exemplo/ekfrase/api/v1/escrita/lote');
  });
  it('sem a versão no caminho, segue igual', () => {
    expect(destinoDaApi('conta/eu', 'https://ekfrase.com/api/v1/')).toBe('https://ekfrase.com/api/v1/conta/eu');
  });
  it('preserva a query string das rotas docs/* e chaves/*', () => {
    expect(destinoDaApi('v1/docs/fronteira?espaco=abc&depois=d1', 'https://ekfrase.com/api/v1/')).toBe('https://ekfrase.com/api/v1/docs/fronteira?espaco=abc&depois=d1');
    expect(destinoDaApi('v1/docs/mudancas?espaco=abc&desde=0', 'https://ekfrase.com/api/v1/')).toBe('https://ekfrase.com/api/v1/docs/mudancas?espaco=abc&desde=0');
    expect(destinoDaApi('v1/chaves/caixa?para=1234', 'https://ekfrase.com/api/v1/')).toBe('https://ekfrase.com/api/v1/chaves/caixa?para=1234');
  });
});

// o SQLite cifrado deriva a chave a cada abertura (lento de propósito): no runner do público passava de 5 s (15/11/2026)
describe('banco cifrado (motor/banco.ts)', { timeout: 60_000 }, () => {
  it('WAL + synchronous=FULL; com a senha errada não abre; o texto não fica legível no arquivo', () => {
    const f = join(temp(), 'b.db');
    const db = abrirBanco(f, 'senha certa');
    expect(modoDoBanco(db)).toEqual({ journal: 'wal', synchronous: 2 });
    db.exec("CREATE TABLE t (x TEXT); INSERT INTO t VALUES ('segredo do capítulo um')");
    db.close();
    expect(() => abrirBanco(f, 'senha errada', { deveExistir: true })).toThrow(ErroDoBanco);
    expect(senhaAbre(f, 'senha errada')).toBe(false);
    expect(senhaAbre(f, 'senha certa')).toBe(true);
    for (const a of todos(join(f, '..'))) expect(readFileSync(a).includes(Buffer.from('segredo do capítulo'))).toBe(false);
    // a tentativa errada não estragou nada
    const de = abrirBanco(f, 'senha certa', { deveExistir: true });
    expect(de.prepare('SELECT x FROM t').get()).toEqual({ x: 'segredo do capítulo um' });
    de.close();
  });

  it('sem senha não existe', () => {
    expect(() => abrirBanco(join(temp(), 'b.db'), '')).toThrow(/sem-senha/);
  });
});

describe('cofre (senha obrigatória, rascunho de emergência)', { timeout: 60_000 }, () => {
  it('cria com senha mínima, abre só com a certa e guarda o rascunho cifrado', () => {
    const pasta = temp();
    const c = new Cofre(pasta);
    expect(() => c.criar('123')).toThrow(ErroDoBanco);
    c.criar('senha boa');
    expect(c.porRascunho('writer.rascunho.x', 'texto que ia se perder')).toBe(true);
    c.fechar();
    expect(c.rascunhos()).toEqual({});
    const d = new Cofre(pasta);
    expect(() => d.abrir('outra senha')).toThrow(ErroDoBanco);
    d.abrir('senha boa');
    expect(d.rascunhos()).toEqual({ 'writer.rascunho.x': 'texto que ia se perder' });
    d.fechar();
    for (const a of todos(pasta)) expect(readFileSync(a).includes(Buffer.from('ia se perder'))).toBe(false);
  });
});

describe('dados do Writer: pasta → senha → espelho', { timeout: 60_000 }, () => {
  const novo = (base: string) =>
    new DadosDoWriter({
      lembrado: join(base, 'perfil', 'casca.json'),
      sugerida: join(base, 'Documentos'),
      servidor: () => ({ base: 'https://ekfrase.com/api/v1/', padrao: true }),
      atrasoDoEspelho: 0,
    });

  it('o caminho inteiro, e a segunda vez lembra a pasta e pede a senha', async () => {
    const base = temp();
    const d = novo(base);
    expect(d.estado()).toMatchObject({ pasta: null, aberta: false, espelho: 'perguntar' });
    expect(d.estado().sugerida).toBe(join(base, 'Documentos', NOME_DA_PASTA));
    expect(await d.usarPasta(d.estado().sugerida)).toMatchObject({ ok: true });
    expect(d.estado()).toMatchObject({ temSenha: false });
    expect(await d.criarSenha('curta')).toEqual({ ok: false, erro: 'senha-curta' });
    expect(await d.criarSenha('senha dos testes')).toMatchObject({ ok: true, estado: { aberta: true, espelho: 'perguntar' } });
    await d.responderEspelho('sempre');
    expect(lerMarcador(d.pastaDoApp!)?.espelho).toBe('sempre');

    // escreve pela ponte (como a página faz)
    const alca = await d.abrirArmazem(DONO_LOCAL);
    const r = await d.chamar(alca, 'aparelho', []);
    expect(r.ok).toBe(true);
    await d.trancar();

    // uma escrita de verdade, direto no armazém do processo principal
    const d2 = novo(base);
    expect(d2.estado()).toMatchObject({ pasta: d.pastaDoApp, temSenha: true, aberta: false });
    expect(await d2.abrir('errada')).toEqual({ ok: false, erro: 'senha' });
    expect(await d2.abrir('senha dos testes')).toMatchObject({ ok: true, estado: { aberta: true, espelho: 'sempre' } });
    await d2.trancar();
  });

  it('o espelho .md fica em dia, não é ligado sem pedir e não vaza para fora da pasta', async () => {
    const base = temp();
    const d = novo(base);
    await d.usarPasta(join(base, 'Documentos'));
    await d.criarSenha('senha dos testes');
    await d.responderEspelho('nao');
    const alca = await d.abrirArmazem(DONO_LOCAL);
    // a Escrita usa o mesmo armazém que a página usa pela ponte
    const armazem = (d as unknown as { abertos: Map<string, { armazem: Parameters<typeof servirArmazem>[0] }> }).abertos.get(DONO_LOCAL)!.armazem;
    const e = new Escrita(armazem);
    const h = await e.criarHistoria({ titulo: 'A travessia' });
    const cena = await e.criarCena(h.id);
    await e.gravarTexto(cena.id, 'O barco saiu de madrugada.');
    await d.descarregar();
    expect(todos(d.pastaDoApp!).some((f) => f.endsWith('.md'))).toBe(false);

    await d.responderEspelho('sim');
    await d.descarregar();
    const mds = todos(join(d.pastaDoApp!, 'espelho')).filter((f) => f.endsWith('.md'));
    expect(mds.some((f) => readFileSync(f, 'utf8').includes('O barco saiu de madrugada.'))).toBe(true);
    expect(d.estado().espelhoEmDia).toBe(true);
    expect(todos(base).filter((f) => f.endsWith('.md')).every((f) => f.startsWith(d.pastaDoApp!))).toBe(true);
    d.fecharAlca(alca);
    await d.trancar();
  });

  it('M1d: aberto só para sincronizar, a pergunta do espelho continua sendo da pessoa; a marca da pasta diz se algum texto mudou', async () => {
    const base = temp();
    const d = novo(base);
    expect(await d.marcaDosTextos()).toBe('');
    await d.usarPasta(join(base, 'Documentos'));
    await d.criarSenha('senha dos testes');
    const armazem = async () => {
      const alca = await d.abrirArmazem(DONO_LOCAL);
      return { alca, e: new Escrita((d as unknown as { abertos: Map<string, { armazem: Parameters<typeof servirArmazem>[0] }> }).abertos.get(DONO_LOCAL)!.armazem) };
    };
    const { alca, e } = await armazem();
    await e.criarHistoria({ titulo: 'A travessia' });
    d.fecharAlca(alca);
    await d.trancar();
    const antes = await d.marcaDosTextos();
    expect(antes).toMatch(/\.db \d+ \d+/);
    expect(antes).not.toMatch(/cofre|travessia/);
    expect(await d.marcaDosTextos()).toBe(antes);

    // o Motor abre com a senha, sem janela, e responde "não" por esta vez
    expect(await d.abrir('senha dos testes')).toMatchObject({ ok: true, estado: { espelho: 'perguntar' } });
    await d.responderEspelho('nao');
    d.perguntarDoEspelho();
    expect(d.estado().espelho).toBe('perguntar');
    const outra = await armazem();
    await outra.e.criarHistoria({ titulo: 'A volta' });
    d.fecharAlca(outra.alca);
    await d.trancar();
    expect(await d.marcaDosTextos()).not.toBe(antes);

    // quem já escolheu "sempre" não é perguntado de novo
    await d.abrir('senha dos testes');
    await d.responderEspelho('sempre');
    d.perguntarDoEspelho();
    expect(d.estado().espelho).toBe('sempre');
    await d.trancar();
  });

  it('FB-0064: "Esqueci a senha" apaga os textos cifrados, guarda a cópia .md à parte e volta a criar a senha', async () => {
    const base = temp();
    const d = novo(base);
    await d.usarPasta(join(base, 'Documentos'));
    await d.criarSenha('senha esquecida');
    await d.responderEspelho('sempre');
    const alca = await d.abrirArmazem(DONO_LOCAL);
    const armazem = (d as unknown as { abertos: Map<string, { armazem: Parameters<typeof servirArmazem>[0] }> }).abertos.get(DONO_LOCAL)!.armazem;
    const e = new Escrita(armazem);
    const h = await e.criarHistoria({ titulo: 'O farol' });
    await e.gravarTexto((await e.criarCena(h.id)).id, 'A luz girava sobre o mar.');
    await d.descarregar();
    d.fecharAlca(alca);
    const pasta = d.pastaDoApp!;
    mkdirSync(join(pasta, 'feedbacks'), { recursive: true });
    writeFileSync(join(pasta, 'feedbacks', 'feedback-1.json'), 'selado com a chave antiga');

    // com os textos abertos, não apaga (quem está dentro sabe a senha)
    expect(await d.esquecerSenha()).toEqual({ ok: false, erro: 'nao-abre' });
    expect(existsSync(join(pasta, 'dados', 'cofre.db'))).toBe(true);
    await d.trancar();

    const r = await d.esquecerSenha();
    expect(r).toMatchObject({ ok: true, estado: { temSenha: false, aberta: false, pasta } });
    expect(existsSync(join(pasta, 'dados'))).toBe(false);
    expect(existsSync(join(pasta, 'feedbacks'))).toBe(false);
    // a cópia em Markdown (não cifrada) fica, com outro nome: o espelho novo não escreve por cima
    expect(existsSync(join(pasta, 'espelho'))).toBe(false);
    const antes = readdirSync(pasta).filter((n) => n.startsWith('espelho-antes-'));
    expect(antes).toHaveLength(1);
    expect(todos(join(pasta, antes[0]!)).some((f) => f.endsWith('.md') && readFileSync(f, 'utf8').includes('A luz girava sobre o mar.'))).toBe(true);
    expect(lerMarcador(pasta)?.espelho).toBeNull();

    // começa de novo com outra senha; a antiga não abre nada
    expect(await d.abrir('senha esquecida')).toMatchObject({ ok: false });
    expect(await d.criarSenha('senha nova aqui')).toMatchObject({ ok: true, estado: { aberta: true, espelho: 'perguntar' } });
    await d.abrirArmazem(DONO_LOCAL);
    const e2 = new Escrita((d as unknown as { abertos: Map<string, { armazem: Parameters<typeof servirArmazem>[0] }> }).abertos.get(DONO_LOCAL)!.armazem);
    expect(await e2.historias()).toEqual([]);
    await d.trancar();
  });

  it('uma pasta que não dá para gravar é recusada', async () => {
    const base = temp();
    const arquivo = join(base, 'nao-e-pasta');
    writeFileSync(arquivo, 'x');
    expect(await novo(base).usarPasta(join(arquivo, 'dentro'))).toEqual({ ok: false, erro: 'pasta' });
  });

  it('a pasta escolhida vira a pasta do app (ou já é ela)', () => {
    expect(pastaDoApp(join('x', 'Documentos'), NOME_DA_PASTA)).toBe(join('x', 'Documentos', NOME_DA_PASTA));
    expect(pastaDoApp(join('x', NOME_DA_PASTA), NOME_DA_PASTA)).toBe(join('x', NOME_DA_PASTA));
  });
});

describe('as notas no SQLite cifrado da pasta (X7-3: os documentos do núcleo na casca)', { timeout: 60_000 }, () => {
  const novo = (base: string) =>
    new DadosDoWriter({
      lembrado: join(base, 'perfil', 'casca.json'),
      sugerida: join(base, 'Documentos'),
      servidor: () => ({ base: 'https://ekfrase.com/api/v1/', padrao: true }),
      atrasoDoEspelho: 0,
    });
  // a pessoa sem conta, como o `@ekfrase/notas/navegador` faz
  const semente = new Uint8Array(16).fill(7);
  const pessoa = identidadeDaSemente(semente);
  const aparelho = novoAparelho().identidade;
  const geracoes = new Map([[1, chaveDeCaixa(semente, 1).segredo]]);
  /** O caderno sobre o `ArmazemPelaPonte`, com o "structured clone" do IPC no meio. */
  const ligar = async (d: DadosDoWriter) => {
    const alca = await d.abrirDocs(pessoa.endereco);
    const armazem = new ArmazemPelaPonte({ chamar: async (m: MetodoDocs, a: unknown[]) => structuredClone(await d.chamarDocs(alca, m, structuredClone(a))), fechar: () => d.fecharAlcaDocs(alca) });
    const porteiro = new PorteiroSimples();
    porteiro.apresentar(apresentarAparelho(pessoa, aparelho, 'local'));
    porteiro.definirPapel(pessoa.endereco, 'dono');
    return NotasNoNucleo.ligar({ pessoa: pessoa.endereco, identidade: aparelho, geracoes: () => geracoes, armazem, porteiro, canal: null, caminhos: () => [], lider: () => null });
  };

  it('gravam cifradas, voltam com a senha, e trancar solta o banco', async () => {
    const base = temp();
    const d = novo(base);
    await d.usarPasta(d.estado().sugerida);
    await d.criarSenha('senha dos testes');
    const notas = await ligar(d);
    const doc = await notas.criarNota();
    doc.mudar((y) => y.getText('texto').insert(0, 'Lista do mercado secreta\n- [ ] pão'));
    await doc.descarregar();
    notas.tocar(doc.id);
    await notas.fecharNota(doc.id);
    await notas.fechar();
    const arquivo = join(d.pastaDoApp!, 'dados', arquivoDosDocs(pessoa.endereco));
    expect(existsSync(arquivo)).toBe(true);
    await d.trancar();
    // nada em claro no disco (o banco, o WAL)
    for (const f of todos(join(d.pastaDoApp!, 'dados'))) expect(readFileSync(f).includes(Buffer.from('mercado secreta')), f).toBe(false);
    // trancada, a pasta não abre os documentos
    await expect(d.abrirDocs(pessoa.endereco)).rejects.toMatchObject({ codigo: 'sem-senha' });

    // outra vez, com a senha: a nota volta
    const d2 = novo(base);
    expect(await d2.abrir('senha dos testes')).toMatchObject({ ok: true });
    const de2 = await ligar(d2);
    expect(de2.notas().map((n) => n.titulo)).toEqual(['Lista do mercado secreta']);
    const aberta = await de2.abrirNota(doc.id);
    expect(aberta.y.getText('texto').toString()).toContain('- [ ] pão');
    await de2.fecharNota(doc.id);
    await de2.fechar();

    // apagar (as notas sem conta levadas à conta): o arquivo sai, e a alça antiga não serve mais
    const alca = await d2.abrirDocs(pessoa.endereco);
    await d2.apagarDocs(pessoa.endereco);
    expect(existsSync(arquivo)).toBe(false);
    expect(await d2.chamarDocs(alca, 'documentos', [])).toMatchObject({ ok: false, codigo: 'fechado' });
    await d2.trancar();
  });

  it('só um endereço de pessoa vira arquivo, e só os métodos do armazém passam', async () => {
    const base = temp();
    const d = novo(base);
    await d.usarPasta(d.estado().sugerida);
    await d.criarSenha('senha dos testes');
    for (const ruim of ['../../fora', 'ABC', '', 'a'.repeat(31)]) await expect(d.abrirDocs(ruim)).rejects.toThrow();
    const alca = await d.abrirDocs(pessoa.endereco);
    expect(await d.chamarDocs(alca, 'fechar', [])).toMatchObject({ ok: false, codigo: 'metodo' });
    expect(await d.chamarDocs(alca, 'constructor', [])).toMatchObject({ ok: false, codigo: 'metodo' });
    expect(await d.chamarDocs('docs:outra#1', 'documentos', [])).toMatchObject({ ok: false, codigo: 'fechado' });
    expect(await d.chamarDocs(alca, 'documentos', [])).toEqual({ ok: true, valor: [] });
    await d.trancar();
  });
});

describe('espelho de pasta', () => {
  it('grava, apaga o que saiu e nunca toca no que a pessoa pôs lá', () => {
    const pasta = temp();
    const e = new EspelhoDePasta(pasta);
    expect(e.sincronizar({ 'A/cena.md': 'um', 'B/outra.md': 'dois' })).toEqual({ escritos: 2, apagados: 0 });
    writeFileSync(join(pasta, 'minha-nota.txt'), 'da pessoa');
    expect(e.sincronizar({ 'A/cena.md': 'um' })).toEqual({ escritos: 0, apagados: 1 });
    expect(existsSync(join(pasta, 'B'))).toBe(false);
    expect(readFileSync(join(pasta, 'minha-nota.txt'), 'utf8')).toBe('da pessoa');
    expect(existsSync(join(pasta, LISTA))).toBe(true);
  });

  it('caminhos para fora da pasta não passam', () => {
    for (const ruim of ['../fora.md', 'a/../../fora.md', '/etc/x', 'C:/x.md', 'c:\\x.md', '', 'a\0b']) expect(caminhoSeguro(ruim)).toBe(false);
    expect(caminhoSeguro('História/01 - Cena.md')).toBe(true);
    const pasta = temp();
    new EspelhoDePasta(join(pasta, 'dentro')).sincronizar({ '../fora.md': 'x' });
    expect(existsSync(join(pasta, 'fora.md'))).toBe(false);
  });
});

describe('teclas que nunca chegam ao Chromium', () => {
  const tecla = (key: string, m: Partial<{ control: boolean; shift: boolean; alt: boolean; meta: boolean }> = {}) =>
    teclaProibida({ key, control: false, shift: false, alt: false, meta: false, ...m });

  it('as do navegador são barradas', () => {
    expect(tecla('F12')).toBe(true);
    expect(tecla('F5')).toBe(true);
    expect(tecla('I', { control: true, shift: true })).toBe(true);
    expect(tecla('r', { control: true })).toBe(true);
    expect(tecla('o', { control: true })).toBe(true);
    expect(tecla('p', { control: true })).toBe(true);
    expect(tecla('w', { control: true })).toBe(true);
  });

  it('as do Writer passam', () => {
    expect(tecla('k', { control: true })).toBe(false);
    expect(tecla('i', { control: true })).toBe(false);
    expect(tecla('e', { control: true })).toBe(false);
    expect(tecla('b', { control: true })).toBe(false);
    expect(tecla('z', { control: true, shift: true })).toBe(false);
    expect(tecla('Enter', { control: true })).toBe(false);
    expect(tecla(',', { control: true })).toBe(false);
    expect(tecla('F1')).toBe(false);
    expect(tecla('F2')).toBe(false);
    expect(tecla('ArrowUp', { alt: true })).toBe(false);
    expect(tecla('c', { alt: true })).toBe(false);
    expect(tecla('s', { alt: true })).toBe(false);
  });
});

describe('Writer OS: importar e salvar só dentro dos pendrives (os.ts, PLANO §6.5 item 5 e §7)', () => {
  /** Um Writer OS simulado com o 2º pendrive (OUTRO) montado e um arquivo de cada tipo nele. */
  async function comPendrive() {
    const raiz = temp();
    const sistema = new SistemaSimulado(raiz, false);
    const os = new WriterOS(sistema);
    const pendrive = (await os.abrirDisco('/dev/sdb1')) as { ok: true; raiz: string };
    expect(pendrive.ok).toBe(true);
    mkdirSync(join(pendrive.raiz, 'Contos'), { recursive: true });
    writeFileSync(join(pendrive.raiz, 'Contos', 'cena.md'), '# Cena\n\nTexto.');
    writeFileSync(join(pendrive.raiz, 'historia.ekfr'), 'x');
    writeFileSync(join(pendrive.raiz, 'foto.png'), 'png');
    writeFileSync(join(pendrive.raiz, '.escondido.md'), 'oculto');
    return { raiz, os, pendrive: pendrive.raiz };
  }

  it('lista as pastas e só os arquivos que o Writer importa (pastas primeiro, sem ocultos)', async () => {
    const { os, pendrive } = await comPendrive();
    const l = await os.listar(pendrive);
    expect(l.ok).toBe(true);
    if (!l.ok) return;
    expect(l.itens.map((i) => `${i.pasta ? 'pasta' : 'arquivo'}:${i.nome}`)).toEqual(['pasta:Contos', 'arquivo:historia.ekfr']);
  });

  it('lê um arquivo do pendrive e grava um novo sem passar por cima do que existe', async () => {
    const { os, pendrive } = await comPendrive();
    const lido = await os.lerArquivo(join(pendrive, 'Contos', 'cena.md'));
    expect(lido.ok && new TextDecoder().decode(lido.bytes)).toBe('# Cena\n\nTexto.');
    const bytes = new TextEncoder().encode('conteúdo');
    const a = await os.gravarArquivo(join(pendrive, 'Contos'), 'Minha história.md', bytes);
    const b = await os.gravarArquivo(join(pendrive, 'Contos'), 'Minha história.md', bytes);
    expect(a).toEqual({ ok: true, nome: 'Minha história.md' });
    expect(b).toEqual({ ok: true, nome: 'Minha história (2).md' });
    expect(readFileSync(join(pendrive, 'Contos', 'Minha história.md'), 'utf8')).toBe('conteúdo');
  });

  it('o nome do arquivo não escapa da pasta nem fica escondido', async () => {
    const { os, pendrive } = await comPendrive();
    const bytes = new Uint8Array([1]);
    const r = await os.gravarArquivo(pendrive, 'a/b\\c.md', bytes);
    expect(r).toEqual({ ok: true, nome: 'a_b_c.md' });
    expect(existsSync(join(pendrive, 'a_b_c.md'))).toBe(true);
    // "../x" vira ".._x": começa com ponto, então é recusado (nada de arquivo oculto)
    expect(await os.gravarArquivo(pendrive, '../../fora.md', bytes)).toEqual({ ok: false, erro: 'negado' });
    expect(await os.gravarArquivo(pendrive, '.oculto.md', bytes)).toEqual({ ok: false, erro: 'negado' });
    expect(await os.gravarArquivo(pendrive, '', bytes)).toEqual({ ok: false, erro: 'negado' });
  });

  it('nada fora de um pendrive: o sistema, a pasta dos textos, "..", um pendrive ejetado', async () => {
    const { raiz, os, pendrive } = await comPendrive();
    const fora = join(raiz, 'run');
    expect(await os.listar(fora)).toEqual({ ok: false, erro: 'negado' });
    expect(await os.listar(join(pendrive, '..', '..', 'run'))).toEqual({ ok: false, erro: 'negado' });
    expect(await os.listar(raiz)).toEqual({ ok: false, erro: 'negado' });
    expect(await os.lerArquivo(join(raiz, 'run', 'sistema.json'))).toEqual({ ok: false, erro: 'negado' });
    expect(await os.gravarArquivo(fora, 'a.md', new Uint8Array([1]))).toEqual({ ok: false, erro: 'negado' });
    expect(await os.listar('')).toEqual({ ok: false, erro: 'negado' });
    expect(await os.listar(undefined as unknown as string)).toEqual({ ok: false, erro: 'negado' });
    expect(await os.gravarArquivo(pendrive, 'a.md', 'texto' as unknown as Uint8Array)).toEqual({ ok: false, erro: 'grande' });
    // ejetado: o mesmo caminho deixa de valer
    await os.sistema.ejetar('/dev/sdb1');
    expect(await os.listar(pendrive)).toEqual({ ok: false, erro: 'negado' });
  });

  it('um atalho (link) no pendrive que aponta para fora não leva para fora', async () => {
    const { raiz, os, pendrive } = await comPendrive();
    try {
      symlinkSync(join(raiz, 'run'), join(pendrive, 'atalho'), 'dir');
    } catch {
      return; // sem permissão para criar link (Windows sem modo desenvolvedor): o caso é do Linux do CI
    }
    expect(await os.listar(join(pendrive, 'atalho'))).toEqual({ ok: false, erro: 'negado' });
  });
});

describe('Writer OS: o brilho e o Num Lock (pedidos de 18/11)', () => {
  it('as teclas de brilho do notebook: +10 e -10, só ao apertar', () => {
    expect(passoDaTecla({ type: 'keyDown', key: 'BrightnessUp', code: 'BrightnessUp' })).toBe(10);
    expect(passoDaTecla({ type: 'keyDown', key: 'Unidentified', code: 'BrightnessDown' })).toBe(-10);
    expect(passoDaTecla({ type: 'keyUp', key: 'BrightnessUp', code: 'BrightnessUp' })).toBe(0);
    expect(passoDaTecla({ type: 'keyDown', key: 'a', code: 'KeyA' })).toBe(0);
  });

  it('a luz da tela: a do firmware antes da da plataforma e da "raw" do driver', () => {
    expect(escolherLuz([{ nome: 'intel_backlight', tipo: 'raw' }, { nome: 'acpi_video0', tipo: 'firmware' }])).toBe('acpi_video0');
    expect(escolherLuz([{ nome: 'amdgpu_bl1', tipo: 'raw' }, { nome: 'ideapad', tipo: 'platform' }])).toBe('ideapad');
    expect(escolherLuz([{ nome: 'b', tipo: '' }, { nome: 'a', tipo: 'raw' }])).toBe('a');
    expect(escolherLuz([])).toBeUndefined();
  });

  it('a tecla muda 10% (começa em 50%), e não muda de novo se o firmware já mudou sozinho', async () => {
    const raiz = mkdtempSync(join(tmpdir(), 'ekfrase-brilho-'));
    const sistema = new SistemaSimulado(raiz, false);
    const os = new WriterOS(sistema);
    expect(await sistema.brilho()).toBe(50);
    expect(await os.teclaDeBrilho(10, 1)).toBe(60);
    expect(await os.teclaDeBrilho(-10, 1)).toBe(50);
    // o firmware mudou o brilho logo depois da tecla: só conta o novo
    const mudar = setTimeout(() => void sistema.brilho(-20), 5);
    expect(await os.teclaDeBrilho(10, 60)).toBe(30);
    clearTimeout(mudar);
    // segurar a tecla: um pedido por vez
    const [a, b] = await Promise.all([os.teclaDeBrilho(10, 20), os.teclaDeBrilho(10, 20)]);
    expect([a, b].filter((x) => x !== null)).toEqual([40]);
    rmSync(raiz, { recursive: true, force: true });
  });

  it('a janela apareceu: o aviso que acerta o Num Lock (run/sessao/pronta), com a escolha da pessoa', () => {
    const raiz = mkdtempSync(join(tmpdir(), 'ekfrase-numlock-'));
    const os = new WriterOS(new SistemaSimulado(raiz, false));
    os.sessaoPronta();
    const pronta = () => readFileSync(join(raiz, 'run', 'sessao', 'pronta'), 'utf8');
    expect(pronta()).toMatch(/^\d+ \d+ auto\n$/);
    // a escolha da pessoa vale na hora ("mudou") e fica para as próximas sessões
    expect(os.usarNumLock('desligado').numLock).toBe('desligado');
    expect(pronta()).toMatch(/^\d+ \d+ desligado mudou\n$/);
    os.sessaoPronta();
    expect(pronta()).toMatch(/^\d+ \d+ desligado\n$/);
    expect(os.usarNumLock('qualquer coisa').numLock).toBe('auto');
    rmSync(raiz, { recursive: true, force: true });
  });

  it('as luzes do teclado: ligada se algum teclado a tem acesa; o Num Lock que o sistema ligou é "de fábrica"', () => {
    const raiz = mkdtempSync(join(tmpdir(), 'ekfrase-luzes-'));
    const os = new WriterOS(new SistemaSimulado(raiz, false));
    expect(os.travas()).toEqual({ num: null, caps: null, numDeFabrica: false });
    const acender = (n: string, v: string) => {
      mkdirSync(join(raiz, 'leds', n), { recursive: true });
      writeFileSync(join(raiz, 'leds', n, 'brightness'), v);
    };
    acender('input3-numlock', '0\n');
    acender('input9-numlock', '1\n');
    acender('input3-capslock', '0\n');
    acender('asus-kbd_backlight', '3\n');
    expect(os.travas()).toEqual({ num: true, caps: false, numDeFabrica: false });
    os.sessaoPronta();
    writeFileSync(join(raiz, 'run', 'sessao', 'numlock'), 'ligado\n');
    expect(os.travas().numDeFabrica).toBe(true);
    rmSync(raiz, { recursive: true, force: true });
  });

  it('os discos: o Writer OS de outro disco USB aparece (sem a partição do sistema); o de onde ligou e o interno, não', () => {
    const ssd = (mount: string | null) => ({
      name: 'sdb', path: '/dev/sdb', type: 'disk', tran: 'usb', size: 1, vendor: 'SSD', model: 'Portátil',
      children: [
        { name: 'sdb1', path: '/dev/sdb1', type: 'part', size: 1400, fstype: 'vfat', label: 'EKFR-BOOT', partlabel: 'EKFRASE-BOOT', mountpoint: mount },
        { name: 'sdb2', path: '/dev/sdb2', type: 'part', size: 5000, fstype: 'exfat', label: 'EKFR-DADOS', partlabel: 'EKFRASE-DADOS', mountpoint: null },
      ],
    });
    const interno = { ...ssd('/run/live/medium'), path: '/dev/sda', tran: 'sata' };
    expect(discosUSB([interno, ssd(null)]).map((d) => [d.id, d.rotulo])).toEqual([['/dev/sdb2', 'EKFR-DADOS']]);
    expect(discosUSB([ssd('/run/live/medium')])).toEqual([]);
    expect(discosUSB([interno])).toEqual([]);
  });

  it('o diagnóstico vai para a mídia: os 3 boots mais novos, só os .txt, e as teclas do teste', async () => {
    const raiz = mkdtempSync(join(tmpdir(), 'ekfrase-diagnostico-'));
    const s = new SistemaSimulado(raiz, true);
    writeFileSync(join(s.caminhos.run, 'dados.json'), dadosSimulados(true, 'usb'));
    const os = new WriterOS(s);
    expect(await os.salvarDiagnostico('/dev/sdb1', [])).toEqual({ ok: false, erro: 'sem-diagnostico' });
    expect(await os.salvarDiagnostico('/dev/nada', ['x'])).toEqual({ ok: false, erro: 'falhou' });
    const de = join(s.caminhos.dados, 'Ekfrase Writer', '.diagnostico');
    for (const b of ['2026-12-01_a', '2026-12-02_b', '2026-12-03_c', '2026-12-04_d']) {
      mkdirSync(join(de, b), { recursive: true });
      writeFileSync(join(de, b, 'resumo.txt'), b);
      writeFileSync(join(de, b, 'cofre.db'), 'não vai');
    }
    expect(await os.salvarDiagnostico('/dev/sdb1', ['Numpad4 -> 4\nx'])).toEqual({ ok: true, pasta: 'Ekfrase-Diagnostico' });
    const para = join(raiz, 'media', 'OUTRO', 'Ekfrase-Diagnostico');
    expect(readdirSync(para).sort()).toEqual(['2026-12-02_b', '2026-12-03_c', '2026-12-04_d', 'teste-do-teclado.txt']);
    expect(readdirSync(join(para, '2026-12-04_d'))).toEqual(['resumo.txt']);
    expect(readFileSync(join(para, 'teste-do-teclado.txt'), 'utf8')).toBe('Numpad4 -> 4 x\n');
    // uma mídia com um link no lugar da pasta não leva a gravação para dentro do computador
    const fora = join(raiz, 'fora');
    mkdirSync(fora);
    rmSync(para, { recursive: true, force: true });
    symlinkSync(fora, para, 'junction');
    expect(await os.salvarDiagnostico('/dev/sdb1', ['x'])).toEqual({ ok: false, erro: 'falhou' });
    expect(readdirSync(fora)).toEqual([]);
    rmSync(raiz, { recursive: true, force: true });
  });
});

describe('Writer OS: a internet por cabo (Bloco D)', () => {
  it('lê o estado das placas do nmcli: sem placa, sem cabo, cabo sem endereço e cabo conectado', () => {
    expect(estadoDoCabo([])).toBeNull();
    expect(estadoDoCabo([['enp3s0', 'unavailable']])).toEqual({ conectado: false, plugado: false });
    expect(estadoDoCabo([['enp3s0', 'disconnected']])).toEqual({ conectado: false, plugado: true });
    expect(estadoDoCabo([['enp3s0', 'connecting (getting IP configuration)']])).toEqual({ conectado: false, plugado: true });
    expect(estadoDoCabo([['enp3s0', 'connected']])).toEqual({ conectado: true, plugado: true });
  });

  it('o simulado: sem placa por padrão; com o cabo plugado, "conectar" liga', async () => {
    const raiz = mkdtempSync(join(tmpdir(), 'ekfrase-cabo-'));
    expect(await new SistemaSimulado(raiz, false).cabo()).toBeNull();
    process.env['EKFRASE_CASCA_OS_CABO'] = 'plugado';
    try {
      const s = new SistemaSimulado(raiz, false);
      expect(await s.cabo()).toEqual({ conectado: false, plugado: true });
      expect(await s.conectarCabo()).toEqual({ ok: true });
      expect(await s.cabo()).toEqual({ conectado: true, plugado: true });
      process.env['EKFRASE_CASCA_OS_CABO'] = 'solto';
      expect(await new SistemaSimulado(raiz, false).conectarCabo()).toMatchObject({ ok: false });
    } finally {
      delete process.env['EKFRASE_CASCA_OS_CABO'];
      rmSync(raiz, { recursive: true, force: true });
    }
  });
});
describe('Writer OS: instalar no computador (PLANO §8c, fase 3d)', () => {
  const T = String.fromCharCode(9);
  const N = String.fromCharCode(10);
  const linhas = (...l: string[][]) => l.map((c) => c.join(T)).join(N) + N;

  it('lê o consultar do ekfrase-instalar.sh (discos, partições em ordem, o maior livre) e exige o fim', () => {
    const saida = linhas(
      ['boot', 'usb'],
      ['uefi', 'sim'],
      ['disco', 'nvme0n1', '256060514304', '237296943104', '17179869184', 'gpt', 'nao', 'SAMSUNG MZ'],
      ['parte', 'nvme0n1', '122683392', '236870000000', 'ntfs', 'Basic data partition', 'Windows'],
      ['parte', 'nvme0n1', '1048576', '104857600', 'vfat', 'EFI system partition', 'SYSTEM'],
      ['disco', 'sda', '500107862016', '0', '0', 'dos', 'nao', ''],
      ['fim'],
    );
    const info = lerConsulta(saida);
    expect(info?.uefi).toBe(true);
    expect(info?.discos.map((d) => d.id)).toEqual(['nvme0n1', 'sda']);
    const d = info!.discos[0]!;
    expect(d).toMatchObject({ tamanho: 256060514304, livreInicio: 237296943104, livre: 17179869184, tabela: 'gpt', writer: false, modelo: 'SAMSUNG MZ' });
    expect(d.partes.map((p) => p.rotulo)).toEqual(['SYSTEM', 'Windows']);
    expect(info!.discos[1]!.tabela).toBe('dos');
    // cortada no meio (o serviço caiu): nada
    expect(lerConsulta(saida.replace(`fim${N}`, ''))).toBeNull();
    expect(lerConsulta(linhas(['uefi', 'nao'], ['fim']))).toEqual({ uefi: false, discos: [] });
  });

  it('lê o progresso do instalar: passos, ok, erro (código desconhecido vira falhou)', () => {
    expect(lerLinhaInstalar(['passo', 'copiar', '100', '600'].join(T))).toEqual({ passo: 'copiar', feito: 100, total: 600 });
    expect(lerLinhaInstalar(['passo', 'particoes'].join(T))).toEqual({ passo: 'particoes', feito: 0, total: 0 });
    expect(lerLinhaInstalar('ok')).toEqual({ ok: true });
    expect(lerLinhaInstalar(['erro', 'sem-espaco'].join(T))).toEqual({ ok: false, erro: 'sem-espaco' });
    expect(lerLinhaInstalar(['erro', 'pedido'].join(T))).toEqual({ ok: false, erro: 'falhou' });
    expect(lerLinhaInstalar(['passo', 'rm -rf'].join(T))).toBeNull();
    expect(lerLinhaInstalar('qualquer coisa')).toBeNull();
  });

  const comBoot = (lugar: string) => {
    const raiz = temp();
    const sistema = new SistemaSimulado(raiz, false);
    mkdirSync(sistema.caminhos.dados, { recursive: true });
    writeFileSync(join(sistema.caminhos.run, 'dados.json'), JSON.stringify({ modo: 'pendrive', motivo: '', lugar }));
    return { sistema, os: new WriterOS(sistema) };
  };

  it('o estado diz de onde ligou; "Só pelo pendrive" fica lembrado no sistema.json', () => {
    expect(comBoot('computador').os.estado()).toMatchObject({ boot: 'computador', usoVisto: false, instalado: false });
    expect(comBoot('').os.estado().boot).toBe('outro');
    const { os, sistema } = comBoot('usb');
    expect(os.estado()).toMatchObject({ boot: 'usb', usoVisto: false });
    expect(os.passarUso().usoVisto).toBe(true);
    expect(JSON.parse(readFileSync(join(sistema.caminhos.run, 'sistema.json'), 'utf8')).uso).toBe('pendrive');
    expect(dadosSimulados(true, 'computador')).toContain('"lugar":"computador"');
    expect(dadosSimulados(false, undefined)).toContain('"lugar":"usb"');
  });

  it('instalar: só ligado pelo pendrive, só um nome de disco do kernel; o progresso chega e o estado vira instalado', async () => {
    expect(await comBoot('computador').os.instalar('nvme0n1', true)).toEqual({ ok: false, erro: 'nao-usb' });
    const { os, sistema } = comBoot('usb');
    expect(await os.instalar('nvme0n1; reboot', true)).toEqual({ ok: false, erro: 'disco' });
    expect(await os.instalar('/dev/nvme0n1', true)).toEqual({ ok: false, erro: 'disco' });
    const passos: string[] = [];
    os.ouvirInstalacao((p) => passos.push(p));
    let fim = '';
    os.aoInstalar = (r) => (fim = r);
    const r = await os.instalar('nvme0n1', true);
    expect(r.ok && r.estado.instalado).toBe(true);
    expect(fim).toBe('ok');
    expect(new Set(passos)).toEqual(new Set(['particoes', 'copiar', 'conferir', 'textos', 'entrada']));
    expect(sistema.instalou).toEqual({ disco: 'nvme0n1', levar: true });
    // instalado, não instala de novo
    expect(await os.instalar('nvme0n1', true)).toEqual({ ok: false, erro: 'ja-instalado' });
  });

  it('o agente lê o BootOrder e a entrada "Ekfrase Writer OS" das variáveis do firmware', () => {
    const pasta = temp();
    const G = '8be4df61-93ca-11d2-aa0d-00e098032b8c';
    const atr = Buffer.from([7, 0, 0, 0]);
    const u16 = (...n: number[]) => Buffer.from(new Uint16Array(n).buffer);
    writeFileSync(join(pasta, `BootOrder-${G}`), Buffer.concat([atr, u16(0x0001, 0x0000, 0x0003)]));
    const opcao = (nome: string) => Buffer.concat([atr, Buffer.from([1, 0, 0, 0]), u16(4), Buffer.from(nome + String.fromCharCode(0), 'utf16le'), Buffer.from([0x7f, 0xff, 4, 0])]);
    writeFileSync(join(pasta, `Boot0001-${G}`), opcao('Windows Boot Manager'));
    writeFileSync(join(pasta, `Boot0003-${G}`), opcao('Ekfrase Writer OS'));
    writeFileSync(join(pasta, `Boot0003-00000000-0000-0000-0000-000000000000`), opcao('Ekfrase Writer OS'));
    expect(lerEfi(pasta)).toEqual({ ordem: '0001,0000,0003', writer: ['0003'] });
    expect(lerEfi(join(pasta, 'nao-existe'))).toEqual({ ordem: null, writer: [] });
  });
});

describe('Writer OS: apagar o disco inteiro e a marca do computador (W3f)', () => {
  const comInterno = (interno: string, marca?: string) => {
    const antes = { i: process.env['EKFRASE_CASCA_OS_INTERNO'], m: process.env['EKFRASE_CASCA_OS_MARCA'] };
    process.env['EKFRASE_CASCA_OS_INTERNO'] = interno;
    if (marca === undefined) delete process.env['EKFRASE_CASCA_OS_MARCA'];
    else process.env['EKFRASE_CASCA_OS_MARCA'] = marca;
    const raiz = temp();
    const sistema = new SistemaSimulado(raiz, false);
    if (antes.i === undefined) delete process.env['EKFRASE_CASCA_OS_INTERNO'];
    else process.env['EKFRASE_CASCA_OS_INTERNO'] = antes.i;
    mkdirSync(sistema.caminhos.dados, { recursive: true });
    writeFileSync(join(sistema.caminhos.run, 'dados.json'), JSON.stringify({ modo: 'pendrive', motivo: '', lugar: 'usb' }));
    const os = new WriterOS(sistema);
    // a marca é lida a cada estado(): a variável fica até o fim do teste
    return { sistema, os, fim: () => (antes.m === undefined ? delete process.env['EKFRASE_CASCA_OS_MARCA'] : (process.env['EKFRASE_CASCA_OS_MARCA'] = antes.m)) };
  };

  it('o passo "apagar" e o erro "confirmacao" do serviço', () => {
    expect(lerLinhaInstalar('passo\tapagar')).toEqual({ passo: 'apagar', feito: 0, total: 0 });
    expect(lerLinhaInstalar('erro\tconfirmacao')).toEqual({ ok: false, erro: 'confirmacao' });
  });

  it('a marca pelo sys_vendor do firmware', () => {
    expect(marcaDoComputador('LENOVO')).toBe('lenovo');
    expect(marcaDoComputador('Dell Inc.')).toBe('dell');
    expect(marcaDoComputador('HP')).toBe('hp');
    expect(marcaDoComputador('Hewlett-Packard')).toBe('hp');
    expect(marcaDoComputador('ASUSTeK COMPUTER INC.')).toBe('asus');
    expect(marcaDoComputador('Micro-Star International Co., Ltd.')).toBe('msi');
    expect(marcaDoComputador('SAMSUNG ELECTRONICS CO., LTD.')).toBe('samsung');
    expect(marcaDoComputador('Positivo Tecnologia SA')).toBe('positivo');
    expect(marcaDoComputador('Acer')).toBe('acer');
    expect(marcaDoComputador('QEMU')).toBe('outra');
    expect(marcaDoComputador('')).toBe('outra');
    expect(marcaDoComputador('HPE-ish')).toBe('outra');
  });

  it('o nome digitado (a regra do Gravador) e o que é cada partição', () => {
    const d = { modelo: '  Samsung  SSD 980 ', id: 'nvme0n1' };
    expect(nomeDoDisco(d)).toBe('Samsung  SSD 980');
    expect(nomeConfere(d, 'samsung ssd 980')).toBe(true);
    expect(nomeConfere(d, ' SAMSUNG SSD   980 ')).toBe(true);
    expect(nomeConfere(d, 'samsung')).toBe(false);
    expect(nomeConfere(d, '')).toBe(false);
    expect(nomeConfere({ modelo: '', id: 'vda' }, 'vda')).toBe(true);
    const p = (fs: string, nome = '', rotulo = '', tamanho = 100 * 1024 ** 3) => ({ inicio: 0, tamanho, fs, nome, rotulo });
    expect(tipoDaParte(p('ntfs', 'Basic data partition', 'Windows'))).toBe('windows');
    expect(tipoDaParte(p('BitLocker'))).toBe('windows');
    expect(tipoDaParte(p('', 'Microsoft reserved partition', '', 16 * 1024 ** 2))).toBe('windows');
    expect(tipoDaParte(p('ntfs', 'Basic data partition', 'Recovery', 750 * 1024 ** 2))).toBe('recuperacao');
    expect(tipoDaParte(p('vfat', 'EFI system partition', 'SYSTEM', 100 * 1024 ** 2))).toBe('efi');
    expect(tipoDaParte(p('ext4', '', 'ubuntu'))).toBe('linux');
    expect(tipoDaParte(p('swap'))).toBe('linux');
    expect(tipoDaParte(p('vfat', 'EKFRASE-BOOT', 'EKFR-BOOT'))).toBe('writer');
    expect(tipoDaParte(p('vfat', '', 'FOTOS', 64 * 1024 ** 3))).toBe('outra');
  });

  it('apagar: o nome errado não tranca nada nem chega ao serviço; o certo apaga, e o estado diz "disco todo"', async () => {
    const { os, sistema, fim } = comInterno('linux', 'Dell Inc.');
    try {
      expect(os.estado()).toMatchObject({ marca: 'dell', discoTodo: false });
      expect(await os.instalar('nvme0n1', false, 'outro disco')).toEqual({ ok: false, erro: 'confirmacao' });
      expect(await os.instalar('sda', false, 'SSD Linux Simulado')).toEqual({ ok: false, erro: 'disco' });
      expect(sistema.instalou).toBeNull();
      const passos: string[] = [];
      os.ouvirInstalacao((p) => passos.push(p));
      const r = await os.instalar('nvme0n1', true, 'ssd linux simulado');
      expect(r.ok && r.estado).toMatchObject({ instalado: true, discoTodo: true, marca: 'dell' });
      expect(passos[0]).toBe('apagar');
      expect(sistema.instalou).toEqual({ disco: 'nvme0n1', levar: true, apagar: 238 * 1024 ** 3 });
    } finally {
      fim();
    }
  });

  it('o simulado diz o tamanho do disco ao serviço: outro tamanho é outro disco', async () => {
    const { sistema, fim } = comInterno('vazio');
    try {
      const info = await sistema.consultarInstalacao();
      expect(info?.discos[0]).toMatchObject({ id: 'sda', tabela: 'nenhuma', partes: [] });
      expect(await sistema.instalar('sda', false, () => undefined, 1)).toEqual({ ok: false, erro: 'disco' });
      expect((await sistema.instalar('sda', false, () => undefined, info!.discos[0]!.tamanho)).ok).toBe(true);
    } finally {
      fim();
    }
  });
});

describe('Writer OS: o feedback guardado sem internet fica selado (Bloco F, segurança item 2)', { timeout: 60_000 }, () => {
  const PRINT = 'o print mostra o capitulo secreto';
  const feedback = (n: number) => ({ campos: { texto: `feedback ${n}`, app: 'writer' }, arquivos: [{ campo: 'print', nome: 'tela.png', tipo: 'image/png', bytes: new Uint8Array(Buffer.from(PRINT)) }] });
  const semPagina = { aberta: () => false } as unknown as Pagina;

  async function comPendrive(raiz = temp()) {
    const sistema = new SistemaSimulado(raiz, false);
    mkdirSync(sistema.caminhos.dados, { recursive: true });
    writeFileSync(join(sistema.caminhos.run, 'dados.json'), dadosSimulados(true, 'usb'));
    const os = new WriterOS(sistema);
    const dados = new DadosDoWriter({ lembrado: join(raiz, 'perfil', 'casca.json'), sugerida: join(raiz, 'Documentos'), servidor: () => ({ base: 'https://ekfrase.com/api/v1/', padrao: true }), atrasoDoEspelho: 0 });
    await os.ligar({ dados, pagina: semPagina, sair: async () => undefined, versaoApp: '0' });
    return { raiz, os, dados, feedbacks: join(os.pastaDoPendrive, 'feedbacks') };
  }
  const nada = (pasta: string) => {
    for (const a of todos(pasta)) expect(readFileSync(a).includes(Buffer.from('capitulo secreto')), a).toBe(false);
  };

  it('sem a chave ainda, espera na memória; dada a senha, vai ao disco selado, e trancado não abre', async () => {
    const { raiz, os, dados, feedbacks } = await comPendrive();
    expect(await os.guardarFeedback(feedback(1))).toEqual({ ok: true });
    expect(existsSync(feedbacks)).toBe(false);
    expect((await os.feedbacksGuardados()).map((f) => f.id)).toEqual([expect.stringMatching(/\.memoria$/)]);

    expect((await dados.criarSenha('senha dos testes')).ok).toBe(true);
    await os.depoisDeAbrir();
    expect(readdirSync(feedbacks)).toEqual([expect.stringMatching(/^feedback-.*\.cifrado$/)]);
    expect(existsSync(join(os.pastaDoPendrive, 'dados', ARQUIVO_DO_SELO))).toBe(true);
    const abertos = await os.feedbacksGuardados();
    expect(abertos).toHaveLength(1);
    expect(abertos[0]!.campos['texto']).toBe('feedback 1');
    expect(Buffer.from(abertos[0]!.arquivos[0]!.bytes).toString()).toBe(PRINT);

    // trancado: guarda selado na hora (a pública basta), mas só a senha lê
    await dados.trancar();
    expect(await os.guardarFeedback(feedback(2))).toEqual({ ok: true });
    expect(readdirSync(feedbacks).filter((n) => n.endsWith('.cifrado'))).toHaveLength(2);
    expect(await os.feedbacksGuardados()).toEqual([]);
    nada(raiz);

    // enviado: apagar pelo id de quando estava na memória tira o selado também
    expect((await dados.abrir('senha dos testes')).ok).toBe(true);
    await os.depoisDeAbrir();
    const ids = (await os.feedbacksGuardados()).map((f) => f.id);
    expect(ids).toHaveLength(2);
    await os.apagarFeedback(ids[0]!.replace(/\.cifrado$/, '.memoria'));
    await os.apagarFeedback('../../dados/cofre.db');
    expect(await os.feedbacksGuardados()).toHaveLength(1);
    expect(existsSync(join(os.pastaDoPendrive, 'dados', 'cofre.db'))).toBe(true);
    await dados.trancar();
  });

  it('os .json em claro das versões 0.2.4 a 0.2.6 são selados quando a senha é dada; o selo.pub trocado volta', async () => {
    const { raiz, os, dados, feedbacks } = await comPendrive();
    expect((await dados.criarSenha('senha dos testes')).ok).toBe(true);
    await os.depoisDeAbrir();
    await dados.trancar();
    mkdirSync(feedbacks, { recursive: true });
    const antigo = { campos: { texto: 'antigo' }, arquivos: [{ campo: 'print', nome: 'tela.png', tipo: 'image/png', dados: Buffer.from(PRINT).toString('base64') }] };
    writeFileSync(join(feedbacks, 'feedback-2026-11-25T10-00-00-000Z-abcd.json'), JSON.stringify(antigo));
    // alguém troca a chave pública por outra (para ler os próximos): a senha a refaz
    const pub = join(os.pastaDoPendrive, 'dados', ARQUIVO_DO_SELO);
    const certa = readFileSync(pub, 'utf8');
    writeFileSync(pub, novoPar().publica);
    // trancado, o antigo ainda é lido (era assim) e segue para o envio
    expect((await os.feedbacksGuardados()).map((f) => f.campos['texto'])).toEqual(['antigo']);

    expect((await dados.abrir('senha dos testes')).ok).toBe(true);
    await os.depoisDeAbrir();
    expect(readFileSync(pub, 'utf8')).toBe(certa);
    expect(readdirSync(feedbacks)).toEqual(['feedback-2026-11-25T10-00-00-000Z-abcd.cifrado']);
    expect((await os.feedbacksGuardados()).map((f) => f.campos['texto'])).toEqual(['antigo']);
    await dados.trancar();
    nada(raiz);
  });

  it('o selo: só a privada do par abre; mexido, não abre', () => {
    const par = novoPar();
    const s = selar(par.publica, Buffer.from(PRINT));
    expect(s.includes('capitulo')).toBe(false);
    expect(abrirSelado(par.privada, s)?.toString()).toBe(PRINT);
    expect(abrirSelado(novoPar().privada, s)).toBeNull();
    const j = JSON.parse(s) as { dados: string };
    const b = Buffer.from(j.dados, 'base64');
    b[0] = b[0]! ^ 1;
    expect(abrirSelado(par.privada, JSON.stringify({ ...j, dados: b.toString('base64') }))).toBeNull();
    expect(abrirSelado(par.privada, 'lixo')).toBeNull();
    expect(publicaDaPrivada(par.privada)).toBe(par.publica);
  });

  it('o selo: a etiqueta cortada não abre (só a de 16 bytes; Semgrep gcm-no-tag-length, 19/12/2026)', () => {
    const par = novoPar();
    const j = JSON.parse(selar(par.publica, Buffer.from(PRINT))) as { tag: string };
    const tag = Buffer.from(j.tag, 'base64');
    expect(tag.length).toBe(16);
    // o começo da etiqueta certa: sem o tamanho fixo, o GCM do Node conferia só esses bytes e abria
    for (const n of [4, 8, 12]) {
      expect(abrirSelado(par.privada, JSON.stringify({ ...j, tag: tag.subarray(0, n).toString('base64') }))).toBeNull();
    }
  });
});

describe('Writer OS: a janela do portal cativo (PLANO §7, W4)', () => {
  it('o site de cada endereço: o IP, localhost, ou os dois últimos nomes (três em com.br, co.uk…)', () => {
    expect(siteDe('http://wifi.hotel.com.br/entrar')).toBe('hotel.com.br');
    expect(siteDe('https://login.cafe.co.uk/x')).toBe('cafe.co.uk');
    expect(siteDe('https://portal.rede.net/a?b=1')).toBe('rede.net');
    expect(siteDe('http://192.168.0.1:8080/login')).toBe('192.168.0.1');
    expect(siteDe('http://[fe80::1]/')).toBe('[fe80::1]');
    expect(siteDe('http://localhost:3000/')).toBe('localhost');
    expect(siteDe('http://com.br/')).toBe('com.br');
    for (const fora of ['file:///etc/passwd', 'app://writer/writer/', 'chrome://gpu', 'javascript:alert(1)', 'ftp://x.com/', 'lixo']) expect(siteDe(fora)).toBeNull();
  });

  it('a primeira cadeia ensina os sites do portal; depois, só se navega dentro deles', () => {
    const sites = new Set<string>();
    // o teste do NetworkManager e o redirecionamento do hotel: os dois viram sites do portal
    expect(deixarPassar('http://network-test.debian.org/nm', 'principal', sites, true)).toBe(true);
    expect(deixarPassar('https://wifi.hotel.com.br/entrar', 'principal', sites, true)).toBe(true);
    expect([...sites].sort()).toEqual(['debian.org', 'hotel.com.br']);
    // depois da 1ª página: dentro do portal, sim; fora, não (página e quadro)
    expect(deixarPassar('https://pagar.hotel.com.br/ok', 'principal', sites, false)).toBe(true);
    expect(deixarPassar('https://outro-site.com/', 'principal', sites, false)).toBe(false);
    expect(deixarPassar('https://anuncio.com/q', 'quadro', sites, false)).toBe(false);
    expect(deixarPassar('https://wifi.hotel.com.br/q', 'quadro', sites, false)).toBe(true);
    // recursos (imagem, estilo, script) de outro site passam; esquemas estranhos, nunca
    expect(deixarPassar('https://cdn.exemplo.net/estilo.css', 'outro', sites, false)).toBe(true);
    expect(deixarPassar('data:image/png;base64,AAAA', 'outro', sites, false)).toBe(true);
    expect(deixarPassar('data:text/html,<b>oi</b>', 'principal', sites, false)).toBe(false);
    expect(deixarPassar('file:///dados/x', 'outro', sites, false)).toBe(false);
    expect(deixarPassar('file:///dados/x', 'principal', sites, true)).toBe(false);
    expect(deixarPassar('about:blank', 'quadro', sites, false)).toBe(true);
    expect(deixarPassar('about:blank', 'principal', sites, false)).toBe(false);
    expect(sites.size).toBe(2);
  });

  it('janela nova só se for um site do portal (e abre na mesma)', () => {
    const sites = new Set(['hotel.com.br']);
    expect(abrirNaMesma('https://termos.hotel.com.br/', sites)).toBe(true);
    expect(abrirNaMesma('https://facebook.com/', sites)).toBe(false);
    expect(abrirNaMesma('file:///etc/passwd', sites)).toBe(false);
  });

  it('o que o NetworkManager responde vira internet, portal, sem ou desconhecida', () => {
    expect(lerConectividade(' full \t')).toBe('internet');
    expect(lerConectividade('portal')).toBe('portal');
    expect(lerConectividade('limited')).toBe('sem');
    expect(lerConectividade('none')).toBe('sem');
    expect(lerConectividade('unknown')).toBe('desconhecida');
    expect(lerConectividade('')).toBe('desconhecida');
  });

  it('o simulado: sem rede = sem; com EKFRASE_CASCA_OS_PORTAL, o /nm diz se é portal', async () => {
    const raiz = mkdtempSync(join(tmpdir(), 'ekfrase-portal-'));
    const antes = process.env['EKFRASE_CASCA_OS_PORTAL'];
    const { createServer } = await import('node:http');
    let entrou = false;
    const srv = createServer((q, r) => {
      if (q.url === '/nm' && entrou) r.writeHead(204, { 'X-NetworkManager-Status': 'online' }).end();
      else r.writeHead(302, { location: '/entrar' }).end();
    });
    await new Promise<void>((ok) => srv.listen(0, '127.0.0.1', ok));
    try {
      const porta = (srv.address() as { port: number }).port;
      process.env['EKFRASE_CASCA_OS_PORTAL'] = `http://127.0.0.1:${porta}/`;
      const s = new SistemaSimulado(raiz, false);
      expect(s.enderecoDoTeste()).toBe(`http://127.0.0.1:${porta}/nm`);
      expect(await s.conectividade()).toBe('sem');
      await s.conectar('Biblioteca', null);
      expect(await s.conectividade()).toBe('portal');
      entrou = true;
      expect(await s.conectividade()).toBe('internet');
      delete process.env['EKFRASE_CASCA_OS_PORTAL'];
      const sem = new SistemaSimulado(raiz, false);
      await sem.conectar('Biblioteca', null);
      expect(sem.enderecoDoTeste()).toBeNull();
      expect(await sem.conectividade()).toBe('internet');
    } finally {
      srv.close();
      if (antes === undefined) delete process.env['EKFRASE_CASCA_OS_PORTAL'];
      else process.env['EKFRASE_CASCA_OS_PORTAL'] = antes;
      rmSync(raiz, { recursive: true, force: true });
    }
  });
});

describe('Writer OS: a VPN (PLANO §7, W4 parte 2c)', { timeout: 60_000 }, () => {
  const CHAVE = Buffer.alloc(32, 7).toString('base64');
  const WG = `[Interface]\nPrivateKey = ${CHAVE}\nAddress = 10.0.0.2/32\n\n[Peer]\nPublicKey = ${CHAVE}\nAllowedIPs = 0.0.0.0/0\nEndpoint = vpn.exemplo.org:51820\n`;
  const OVPN = ['client', 'dev tun', 'remote vpn.escola.example 1194', 'remote 203.0.113.7 443 tcp', 'persist-tun', 'user nobody', 'auth-user-pass', '<ca>', '-----BEGIN CERTIFICATE-----', 'up /bin/sh', '-----END CERTIFICATE-----', '</ca>', 'verb 3', ''].join('\n');

  it('o tipo vem da extensão e o nome é limpo, curto (até 15) e sem repetir', () => {
    expect(tipoDaVpn('Casa.CONF')).toBe('wireguard');
    expect(tipoDaVpn('escola.ovpn')).toBe('openvpn');
    expect(tipoDaVpn('notas.txt')).toBeNull();
    expect(nomeDaVpn('Proton São Paulo #12.conf', [])).toBe('Proton-Sao-Paul');
    expect(nomeDaVpn('/media/x/../wg0.conf', [])).toBe('wg0');
    expect(nomeDaVpn('wg0.conf', ['WG0'])).toBe('wg0-2');
    expect(nomeDaVpn('....ovpn', [])).toBe('vpn');
    expect(nomeDaVpn('abcdefghijklmnopq.conf', ['abcdefghijklmno'])).toBe('abcdefghijklm-2');
  });

  it('o .ovpn: certificados embutidos e usuário/senha passam; programa e arquivo do sistema, não', () => {
    // o "up" dentro do bloco <ca> é só texto do certificado
    expect(filtrarOvpn(OVPN)).toEqual({ ok: true, pedeSenha: true, servidores: ['vpn.escola.example', '203.0.113.7'] });
    expect(filtrarOvpn('client\nremote a.example\nca [inline]\n<ca>\nx\n</ca>\n')).toMatchObject({ ok: true, pedeSenha: false });
    expect(filtrarOvpn('client\nremote a.example\nup /bin/sh -c id\n')).toEqual({ ok: false, erro: 'proibida', diretiva: 'up' });
    expect(filtrarOvpn('client\nremote a.example\n  --Script-Security 2\n')).toEqual({ ok: false, erro: 'proibida', diretiva: 'script-security' });
    expect(filtrarOvpn('client\nremote a.example\nmanagement-hold\n')).toMatchObject({ ok: false, erro: 'proibida' });
    expect(filtrarOvpn('client\nremote a.example\nplugin /x.so\n')).toMatchObject({ ok: false, erro: 'proibida' });
    expect(filtrarOvpn('client\nremote a.example\n<script>\nx\n</script>\n')).toEqual({ ok: false, erro: 'proibida', diretiva: '<script>' });
    expect(filtrarOvpn('client\nremote a.example\nca /etc/shadow\n')).toEqual({ ok: false, erro: 'arquivo', diretiva: 'ca' });
    expect(filtrarOvpn('client\nremote a.example\nauth-user-pass /etc/senha\n')).toEqual({ ok: false, erro: 'arquivo', diretiva: 'auth-user-pass' });
    expect(filtrarOvpn('client\nremote a.example\nhttp-proxy p 8080 /etc/passwd\n')).toMatchObject({ ok: false, erro: 'arquivo' });
    expect(filtrarOvpn('client\nremote a.example\nhttp-proxy p 8080 auto\n')).toMatchObject({ ok: true });
    expect(filtrarOvpn('client\n<ca>\nx\n')).toEqual({ ok: false, erro: 'invalido' });
    expect(filtrarOvpn('client\ndev tun\n')).toEqual({ ok: false, erro: 'invalido' });
    expect(filtrarOvpn('client\nremote a\n\0')).toEqual({ ok: false, erro: 'invalido' });
    // <connection> só agrupa diretivas comuns: elas são olhadas do mesmo jeito
    expect(filtrarOvpn('client\n<connection>\nremote a.example\nup /x\n</connection>\n')).toMatchObject({ ok: false, erro: 'proibida' });
  });

  it('o .conf do WireGuard: a chave e o par; PostUp e afins, não', () => {
    expect(filtrarWireguard(WG)).toEqual({ ok: true, pedeSenha: false, servidores: ['vpn.exemplo.org'] });
    expect(filtrarWireguard(WG.replace('Endpoint = vpn.exemplo.org:51820', 'Endpoint = [2001:db8::1]:51820'))).toMatchObject({ servidores: ['2001:db8::1'] });
    expect(filtrarWireguard(`${WG}PostUp = iptables -F\n`)).toEqual({ ok: false, erro: 'proibida', diretiva: 'PostUp' });
    expect(filtrarWireguard(WG.replace(/PublicKey = .*/, 'PublicKey = curta'))).toEqual({ ok: false, erro: 'invalido' });
    expect(filtrarWireguard('[Interface]\nPrivateKey = x\n')).toEqual({ ok: false, erro: 'invalido' });
    expect(filtrarWireguard('isto não é uma VPN')).toEqual({ ok: false, erro: 'invalido' });
  });

  it('o ekfrase-vpn.sh da imagem (que importa como root) recusa pela MESMA lista', () => {
    const sh = readFileSync('sistema/writer-os/imagem/raiz/usr/lib/ekfrase/ekfrase-vpn.sh', 'utf8');
    const lista = (nome: string) => (new RegExp(`^${nome}='([^']*)'$`, 'm').exec(sh)?.[1] ?? '').split('|').sort();
    expect(lista('PROIBIDAS')).toEqual([...PROIBIDAS_OVPN].sort());
    expect(lista('ARQUIVOS')).toEqual([...COM_ARQUIVO_OVPN].sort());
    expect(lista('PROIBIDAS_WG')).toEqual([...PROIBIDAS_WIREGUARD].sort());
    // o nome: o mesmo padrão da casca
    expect(sh).toContain('([A-Za-z0-9_-]{1,15})');
  });

  it('as respostas do sistema: a lista do nmcli e o que o serviço diz', () => {
    const saida = 'Casa:802-11-wireless:activated\ncasa:wireguard:activated\nescola:vpn:\nempresa:vpn:activated\noutra:vpn:\nCabo:802-3-ethernet:activated\n';
    // o TYPE `vpn` é de um plugin: o `vpn.service-type` diz qual (W5a); plugin que a casca não conhece fica de fora
    expect(nomesVpnPlugin(saida)).toEqual(['escola', 'empresa', 'outra']);
    const servicos = new Map([
      ['escola', 'org.freedesktop.NetworkManager.openvpn'],
      ['empresa', 'org.freedesktop.NetworkManager.openconnect'],
      ['outra', 'org.freedesktop.NetworkManager.vpnc'],
    ]);
    expect(lerVpnsNmcli(saida, servicos)).toEqual([
      { nome: 'casa', tipo: 'wireguard', ligada: true },
      { nome: 'escola', tipo: 'openvpn', ligada: false },
      { nome: 'empresa', tipo: 'openconnect', ligada: true },
    ]);
    expect(lerVpnsNmcli(saida)).toEqual([{ nome: 'casa', tipo: 'wireguard', ligada: true }]);
    expect(lerRespostaVpn('erro servidor')).toEqual({ ok: false, erro: 'servidor' });
    expect(lerRespostaVpn('ok')).toEqual({ ok: true });
    expect(lerRespostaVpn('erro proibida')).toEqual({ ok: false, erro: 'proibida' });
    expect(lerRespostaVpn('erro importar')).toEqual({ ok: false, erro: 'invalido' });
    expect(lerRespostaVpn('erro dono')).toEqual({ ok: false, erro: 'negado' });
    expect(lerRespostaVpn(null)).toEqual({ ok: false, erro: 'falhou' });
  });

  it('Portal + VPN: a que liga sozinha só liga com a internet de verdade, uma por vez, e não a desligada à mão', () => {
    const v = (nome: string, o: Partial<{ ligada: boolean; sozinha: boolean; faltaSenha: boolean }> = {}) => ({ nome, ligada: false, sozinha: true, faltaSenha: false, ...o });
    expect(qualLigarSozinha([v('casa')], 'portal', new Set())).toBeNull();
    expect(qualLigarSozinha([v('casa')], 'sem', new Set())).toBeNull();
    expect(qualLigarSozinha([v('casa')], 'internet', new Set())).toBe('casa');
    expect(qualLigarSozinha([v('casa', { sozinha: false }), v('escola')], 'internet', new Set())).toBe('escola');
    expect(qualLigarSozinha([v('casa'), v('escola', { ligada: true })], 'internet', new Set())).toBeNull();
    expect(qualLigarSozinha([v('casa')], 'internet', new Set(['casa']))).toBeNull();
    expect(qualLigarSozinha([v('casa', { faltaSenha: true })], 'internet', new Set())).toBeNull();
  });

  it('importar, ligar com senha, o cofre e a volta no outro boot (simulado)', async () => {
    const raiz = temp();
    const semPagina = { aberta: () => false } as unknown as Pagina;
    const abrir = async () => {
      const sistema = new SistemaSimulado(raiz, false);
      mkdirSync(sistema.caminhos.dados, { recursive: true });
      writeFileSync(join(sistema.caminhos.run, 'dados.json'), dadosSimulados(true, 'usb'));
      const os = new WriterOS(sistema);
      const dados = new DadosDoWriter({ lembrado: join(raiz, 'perfil', 'casca.json'), sugerida: join(raiz, 'Documentos'), servidor: () => ({ base: 'https://ekfrase.com/api/v1/', padrao: true }), atrasoDoEspelho: 0 });
      await os.ligar({ dados, pagina: semPagina, sair: async () => undefined, versaoApp: '0' });
      return { os, dados };
    };
    const bytes = (t: string) => new Uint8Array(Buffer.from(t));
    const um = await abrir();
    expect((await um.dados.criarSenha('senha dos testes')).ok).toBe(true);
    await um.os.depoisDeAbrir();
    expect(await um.os.importarVpn('Casa.conf', bytes(WG))).toEqual({ ok: true, nome: 'Casa' });
    expect(await um.os.importarVpn('escola.ovpn', bytes(OVPN))).toEqual({ ok: true, nome: 'escola' });
    expect(await um.os.importarVpn('ruim.ovpn', bytes('client\nremote a\nup /bin/sh\n'))).toEqual({ ok: false, erro: 'proibida', diretiva: 'up' });
    expect(await um.os.importarVpn('grande.conf', new Uint8Array(70 * 1024))).toEqual({ ok: false, erro: 'grande' });
    expect(await um.os.importarVpn('notas.txt', bytes('x'))).toEqual({ ok: false, erro: 'tipo' });
    expect(await um.os.importarVpn('Casa.conf', bytes(WG))).toEqual({ ok: true, nome: 'Casa-2' });
    await um.os.esquecerVpn('Casa-2');

    expect(await um.os.ligarVpn('Casa')).toEqual({ ok: true, nome: 'Casa' });
    expect(await um.os.ligarVpn('escola')).toEqual({ ok: false, erro: 'senha' });
    expect(await um.os.ligarVpn('escola', 'aluno', 'errada')).toEqual({ ok: false, erro: 'senha' });
    expect(await um.os.ligarVpn('escola', 'aluno', 'vpn123')).toEqual({ ok: true, nome: 'escola' });
    let lista = await um.os.vpns();
    expect(lista.map((v) => [v.nome, v.ligada, v.pedeSenha, v.temSenha, v.usuario])).toEqual([
      ['Casa', false, false, false, null],
      ['escola', true, true, true, 'aluno'],
    ]);
    expect(JSON.stringify(lista)).not.toContain('vpn123');
    expect((await um.os.desligarVpn('escola')).ok).toBe(true);
    await um.os.vpnSozinha('Casa', true);
    // nada da VPN em claro no pendrive (o arquivo, o usuário e a senha vão cifrados no cofre)
    for (const a of todos(raiz)) {
      const c = readFileSync(a);
      expect(c.includes(Buffer.from('vpn.escola.example')) || c.includes(Buffer.from('vpn123')) || c.includes(Buffer.from(CHAVE)), a).toBe(false);
    }
    await um.dados.trancar();

    // o outro boot: o NetworkManager começa vazio; dada a senha, as VPNs voltam do cofre (e a que liga sozinha, com a internet)
    const dois = await abrir();
    expect(await dois.os.vpns()).toEqual([]);
    expect((await dois.dados.abrir('senha dos testes')).ok).toBe(true);
    await dois.os.depoisDeAbrir();
    await dois.os.vpnsVoltaram;
    lista = await dois.os.vpns();
    expect(lista.map((v) => [v.nome, v.temSenha, v.sozinha])).toEqual([
      ['Casa', false, true],
      ['escola', true, false],
    ]);
    // sem rede, nada liga sozinha; com a rede (o simulado: conectado = internet), a "Casa" liga
    expect(await dois.os.vezDaVpn()).toBeNull();
    expect((await dois.os.conectar('Biblioteca', null)).ok).toBe(true);
    expect(await dois.os.vezDaVpn()).toBe('Casa');
    // a senha guardada liga a escola sem perguntar
    expect(await dois.os.ligarVpn('escola')).toEqual({ ok: true, nome: 'escola' });
    await dois.dados.trancar();
  });
});

describe('a VPN de empresa (W5a: openconnect, sem arquivo)', { timeout: 60_000 }, () => {
  it('o servidor: um nome, um IPv4 ou um [IPv6], com porta e grupo; nada que vire opção ou URL', () => {
    for (const s of ['vpn.empresa.com.br', 'vpn.empresa.com:443', 'vpn.empresa.com/grupo', 'vpn.x.com:8443/vendas/sp', '10.0.2.100:4443', '[2001:db8::1]:443', 'VPN-1.Empresa.com'])
      expect(servidorValido(s), s).toBe(true);
    for (const s of ['-vpn.com', 'https://vpn.com', 'vpn .com', 'vpn..com', 'vpn.com:0', 'vpn.com:65536', 'vpn.com:0443', 'vpn.com:', 'vpn.com/a b', 'vpn.com;rm', 'vpñ.com', '', `${'a'.repeat(64)}.com`, `${'a.'.repeat(127)}aa`])
      expect(servidorValido(s), s).toBe(false);
    expect(servidorValido(7)).toBe(false);
    // o que a pessoa colou
    expect(limparServidor('  https://vpn.empresa.com/grupo/ ')).toBe('vpn.empresa.com/grupo');
    expect(hostDoServidor('vpn.empresa.com:443/grupo')).toBe('vpn.empresa.com');
    expect(hostDoServidor('[2001:db8::1]:443')).toBe('2001:db8::1');
    expect(nomeDaVpnEmpresa('vpn.empresa.com:443/grupo', [])).toBe('vpn-empresa-com');
    expect(nomeDaVpnEmpresa('vpn.empresa.com', ['vpn-empresa-com'])).toBe('vpn-empresa-c-2');
    expect(nomeDaVpnEmpresa('10.0.2.100:4443', [])).toBe('10-0-2-100');
    expect(['anyconnect', 'gp', 'fortinet'].every(protocoloValido)).toBe(true);
    expect(protocoloValido('pulse')).toBe(false);
    expect(codigoValido('123456')).toBe(true);
    expect(codigoValido('12 34')).toBe(false);
    expect(IMPRESSAO_VPN.test(IMPRESSAO_SIMULADA)).toBe(true);
  });

  it('o ekfrase-vpn.sh (root, que cria a conexão) aceita o servidor pela MESMA expressão e só os três protocolos', () => {
    const sh = readFileSync('sistema/writer-os/imagem/raiz/usr/lib/ekfrase/ekfrase-vpn.sh', 'utf8');
    expect(/^SERVIDOR='([^']*)'$/m.exec(sh)?.[1]).toBe(SERVIDOR_VPN);
    expect(sh).toContain('^criar\\ openconnect\\ ([A-Za-z0-9_-]{1,15})\\ (anyconnect|gp|fortinet)\\ ');
    // o vpn.data é a lista fechada do PLANO: o servidor, o protocolo e os três segredos "não guardar"
    expect(/vpn\.data "([^"]*)"/.exec(sh)?.[1]).toBe('gateway=$servidor,protocol=$protocolo,cookie-flags=2,gateway-flags=2,gwcert-flags=2');
  });

  it('lerAutenticacao: só as cinco linhas do --authenticate, com as aspas desfeitas', () => {
    const saida = [
      'POST https://vpn.empresa.com/',
      "COOKIE='webvpn=ABC'\\''DEF:x'",
      "HOST='203.0.113.7'",
      "CONNECT_URL='https://vpn.empresa.com:443/grupo'",
      "FINGERPRINT='pin-sha256:EkfraseWriterOSsimuladoAutoassinado01234567='",
      "RESOLVE='vpn.empresa.com:203.0.113.7'",
      "OUTRA='nada'",
      "COOKIE='segunda'",
    ].join('\n');
    expect(lerAutenticacao(saida)).toEqual({
      cookie: "webvpn=ABC'DEF:x",
      gateway: 'https://vpn.empresa.com:443/grupo',
      gwcert: 'pin-sha256:EkfraseWriterOSsimuladoAutoassinado01234567=',
      resolve: 'vpn.empresa.com:203.0.113.7',
    });
    // sem o CONNECT_URL, o HOST; sem o cookie (ou com quebra de linha dentro), nada
    expect(lerAutenticacao("COOKIE='c'\nHOST='h'\nFINGERPRINT='f'")?.gateway).toBe('h');
    expect(lerAutenticacao("HOST='h'\nFINGERPRINT='f'")).toBeNull();
    expect(lerAutenticacao("COOKIE='a\u0001b'\nHOST='h'\nFINGERPRINT='f'")).toBeNull();
    expect(lerAutenticacao('')).toBeNull();
  });

  it('erroDoOpenconnect: certificado (com a impressão), senha, segundo fator, servidor, SSO', () => {
    const pin = 'pin-sha256:EkfraseWriterOSsimuladoAutoassinado01234567=';
    expect(
      erroDoOpenconnect(`Server certificate verify failed: signer not found\nCertificate from VPN server "10.0.2.100" failed verification.\nReason: signer not found\nTo trust this server in future, perhaps add this to your command line:\n    --servercert ${pin}\n`, false),
    ).toEqual({ erro: 'certificado', impressao: pin });
    // as saídas de verdade do openconnect 9 contra o ocserv (o CI da writer-os-v0.2.9-teste.1, 26/11)
    const antes = 'POST https://10.0.2.100:4444/\nConnected to 10.0.2.100:4444\nSSL negotiation with 10.0.2.100\nServer certificate verify failed: signer not found\nXML POST enabled\nPlease enter your username.\nPOST https://10.0.2.100:4444/auth\nPlease enter your password.\nPOST https://10.0.2.100:4444/auth\n';
    const semCodigo = `${antes}Please enter your OTP password.\nPassword:\n***\nUser input required in non-interactive mode\nFailed to complete authentication\n`;
    expect(erroDoOpenconnect(semCodigo, false)).toEqual({ erro: 'segundo-fator' });
    const codigoErrado = `${antes}Please enter your OTP password.\nPassword:\nPOST https://10.0.2.100:4444/auth\nGot HTTP response: HTTP/1.1 401 Authentication failed\nServer '10.0.2.100' requested Basic authentication which is disabled by default\nFailed to complete authentication\n`;
    expect(erroDoOpenconnect(codigoErrado, true)).toEqual({ erro: 'senha' });
    const senhaErrada = `${antes}Login failed.\nPlease enter your password.\nPassword:\n***\nUser input required in non-interactive mode\nFailed to complete authentication\n`;
    expect(erroDoOpenconnect(senhaErrada, false)).toEqual({ erro: 'senha' });
    expect(erroDoOpenconnect('getaddrinfo failed for host "vpn.nao.existe": Name or service not known\nFailed to open HTTPS connection to vpn.nao.existe\n', false)).toEqual({ erro: 'servidor' });
    expect(erroDoOpenconnect('Authentication via SAML is required; use --external-browser\n', false)).toEqual({ erro: 'sso' });
    expect(erroDoOpenconnect('algo que ninguém previu\n', false)).toEqual({ erro: 'falhou' });
  });

  it('o TOTP do agente de teste (o segundo fator do ocserv do CI) é o da RFC 6238', () => {
    expect(totp(Buffer.from('12345678901234567890').toString('hex'), 59_000)).toBe('287082');
    expect(totp(Buffer.from('12345678901234567890').toString('hex'), 1_111_111_109_000)).toBe('081804');
  });

  it('adicionar, o certificado, o segundo fator, o cofre e a volta no outro boot (simulado)', async () => {
    const raiz = temp();
    const semPagina = { aberta: () => false } as unknown as Pagina;
    const abrir = async () => {
      const sistema = new SistemaSimulado(raiz, false);
      mkdirSync(sistema.caminhos.dados, { recursive: true });
      writeFileSync(join(sistema.caminhos.run, 'dados.json'), dadosSimulados(true, 'usb'));
      const os = new WriterOS(sistema);
      const dados = new DadosDoWriter({ lembrado: join(raiz, 'perfil', 'casca.json'), sugerida: join(raiz, 'Documentos'), servidor: () => ({ base: 'https://ekfrase.com/api/v1/', padrao: true }), atrasoDoEspelho: 0 });
      await os.ligar({ dados, pagina: semPagina, sair: async () => undefined, versaoApp: '0' });
      return { os, dados };
    };
    const um = await abrir();
    expect((await um.dados.criarSenha('senha dos testes')).ok).toBe(true);
    await um.os.depoisDeAbrir();
    const nova = (o: Record<string, unknown>) => ({ protocolo: 'anyconnect', servidor: 'vpn.exemplo.local', usuario: 'ana', senha: 'vpn123', ...o });
    // o que a tela manda e não serve
    expect(await um.os.adicionarVpnEmpresa(nova({ protocolo: 'pulse' }))).toEqual({ ok: false, erro: 'invalido' });
    expect(await um.os.adicionarVpnEmpresa(nova({ servidor: '-o x' }))).toEqual({ ok: false, erro: 'servidor' });
    expect(await um.os.adicionarVpnEmpresa(nova({ usuario: 'a,b' }))).toEqual({ ok: false, erro: 'senha' });
    expect(await um.os.adicionarVpnEmpresa(nova({ senha: '' }))).toEqual({ ok: false, erro: 'senha' });
    expect(await um.os.adicionarVpnEmpresa(null)).toEqual({ ok: false, erro: 'invalido' });

    // a VPN de sempre: o https:// colado sai; liga com a senha guardada
    expect(await um.os.adicionarVpnEmpresa(nova({ servidor: 'https://vpn.exemplo.local/' }))).toEqual({ ok: true, nome: 'vpn-exemplo-loc' });
    expect(await um.os.ligarVpn('vpn-exemplo-loc')).toEqual({ ok: true, nome: 'vpn-exemplo-loc' });
    expect(await um.os.ligarVpn('vpn-exemplo-loc', 'ana', 'errada')).toEqual({ ok: false, erro: 'senha' });
    // o certificado que o sistema não conhece: a impressão volta; "Confiar" liga e o pin fica guardado
    expect((await um.os.adicionarVpnEmpresa(nova({ protocolo: 'gp', servidor: 'autoassinado.exemplo.local:8443' }))).ok).toBe(true);
    expect(await um.os.ligarVpn('autoassinado-ex')).toEqual({ ok: false, erro: 'certificado', impressao: IMPRESSAO_SIMULADA });
    expect(await um.os.ligarVpn('autoassinado-ex', null, null, { confiar: 'pin-sha256:qualquer' })).toEqual({ ok: false, erro: 'certificado', impressao: IMPRESSAO_SIMULADA });
    expect(await um.os.ligarVpn('autoassinado-ex', null, null, { confiar: IMPRESSAO_SIMULADA })).toEqual({ ok: true, nome: 'autoassinado-ex' });
    expect(await um.os.ligarVpn('autoassinado-ex')).toEqual({ ok: true, nome: 'autoassinado-ex' });
    // o segundo fator: sem o código, `segundo-fator` (e passa a perguntar sempre); o código errado, `senha`
    expect((await um.os.adicionarVpnEmpresa(nova({ protocolo: 'fortinet', servidor: 'vpn.exemplo.local:10443', usuario: 'dois' }))).ok).toBe(true);
    const dois = (await um.os.vpns()).find((v) => v.usuario === 'dois')?.nome ?? '?';
    expect(await um.os.ligarVpn(dois)).toEqual({ ok: false, erro: 'segundo-fator' });
    expect(await um.os.ligarVpn(dois, null, null, { codigo: '000000' })).toEqual({ ok: false, erro: 'senha' });
    expect(await um.os.ligarVpn(dois, null, null, { codigo: 'com espaço' })).toEqual({ ok: false, erro: 'senha' });
    expect(await um.os.ligarVpn(dois, null, null, { codigo: '123456' })).toEqual({ ok: true, nome: dois });
    // o SSO e o servidor que não responde
    expect((await um.os.adicionarVpnEmpresa(nova({ servidor: 'sso.exemplo.local' }))).ok).toBe(true);
    expect(await um.os.ligarVpn('sso-exemplo-loc')).toEqual({ ok: false, erro: 'sso' });
    expect((await um.os.adicionarVpnEmpresa(nova({ servidor: 'nao.existe' }))).ok).toBe(true);
    expect(await um.os.ligarVpn('nao-existe')).toEqual({ ok: false, erro: 'servidor' });
    await um.os.esquecerVpn('sso-exemplo-loc');
    await um.os.esquecerVpn('nao-existe');

    const lista = await um.os.vpns();
    expect(lista.map((v) => [v.nome, v.tipo, v.protocolo, v.servidor, v.temSenha, v.pedeCodigo])).toEqual([
      ['vpn-exemplo-loc', 'openconnect', 'anyconnect', 'vpn.exemplo.local', true, false],
      ['autoassinado-ex', 'openconnect', 'gp', 'autoassinado.exemplo.local:8443', true, false],
      [dois, 'openconnect', 'fortinet', 'vpn.exemplo.local:10443', true, true],
    ]);
    expect(JSON.stringify(lista)).not.toContain('vpn123');
    // a que pede código não liga sozinha
    await um.os.vpnSozinha(dois, true);
    expect((await um.os.conectar('Biblioteca', null)).ok).toBe(true);
    for (const v of await um.os.vpns()) if (v.ligada) await um.os.desligarVpn(v.nome);
    await um.os.vpnSozinha(dois, true);
    expect(await um.os.vezDaVpn()).toBeNull();
    // nada em claro no pendrive: nem o servidor, nem a senha, nem o código
    for (const a of todos(raiz)) {
      const c = readFileSync(a);
      expect(c.includes(Buffer.from('exemplo.local')) || c.includes(Buffer.from('vpn123')) || c.includes(Buffer.from('123456')), a).toBe(false);
    }
    await um.dados.trancar();

    // o outro boot: as três voltam do cofre (o criar de novo), e o pin guardado liga sem perguntar
    const outro = await abrir();
    expect((await outro.dados.abrir('senha dos testes')).ok).toBe(true);
    await outro.os.depoisDeAbrir();
    await outro.os.vpnsVoltaram;
    expect((await outro.os.vpns()).map((v) => [v.nome, v.tipo, v.pedeCodigo])).toEqual([
      ['vpn-exemplo-loc', 'openconnect', false],
      ['autoassinado-ex', 'openconnect', false],
      [dois, 'openconnect', true],
    ]);
    expect(await outro.os.ligarVpn('autoassinado-ex')).toEqual({ ok: true, nome: 'autoassinado-ex' });
    // o código nunca é guardado: pede de novo
    expect(await outro.os.ligarVpn(dois)).toEqual({ ok: false, erro: 'segundo-fator' });
    await outro.dados.trancar();
  });
});

describe('X8-3: o Writer no núcleo, no SQLite cifrado da pasta', { timeout: 120_000 }, () => {
  const novo = (base: string) =>
    new DadosDoWriter({
      lembrado: join(base, 'perfil', 'casca.json'),
      sugerida: join(base, 'Documentos'),
      servidor: () => ({ base: 'https://ekfrase.com/api/v1/', padrao: true }),
      atrasoDoEspelho: 0,
    });
  // sem conta, como o `apps/writer/src/nucleo.ts` faz (a identidade só deste aparelho)
  const semente = new Uint8Array(16).fill(9);
  const pessoa = identidadeDaSemente(semente);
  const aparelho = novoAparelho().identidade;
  const geracoes = new Map([[1, chaveDeCaixa(semente, 1).segredo]]);
  /** Os dois armazéns pela ponte, com o "structured clone" do IPC no meio, como a página os vê. */
  const docsDe = async (d: DadosDoWriter) => {
    const alca = await d.abrirDocs(pessoa.endereco);
    return new ArmazemPelaPonte({ chamar: async (m: MetodoDocs, a: unknown[]) => structuredClone(await d.chamarDocs(alca, m, structuredClone(a))), fechar: () => d.fecharAlcaDocs(alca) });
  };
  const v1De = async (d: DadosDoWriter) => {
    const alca = await d.abrirArmazem(DONO_LOCAL);
    return new ArmazemPonte(DONO_LOCAL, { chamar: async (m, a) => structuredClone(await d.chamar(alca, m, structuredClone(a))), aoMudar: () => () => undefined, fechar: () => d.fecharAlca(alca) });
  };
  const ligar = async (d: DadosDoWriter, extras: { rico?: boolean; avisoDaCenaRica?: string } = {}) => {
    const porteiro = new PorteiroSimples();
    porteiro.apresentar(apresentarAparelho(pessoa, aparelho, 'local'));
    porteiro.definirPapel(pessoa.endereco, 'dono');
    return EscritaNoNucleo.ligar({ pessoa: pessoa.endereco, identidade: aparelho, geracoes: () => geracoes, armazem: await docsDe(d), porteiro, canal: null, caminhos: () => [], lider: () => null, local: new LocalNaMemoria(), dono: DONO_LOCAL, passeioACada: 0, ...extras });
  };
  /** O que está na pasta do espelho (só os arquivos que o espelho escreve). */
  const naPasta = (pasta: string, nomes: readonly string[]) => Object.fromEntries(nomes.map((n) => [n, existsSync(join(pasta, n)) ? readFileSync(join(pasta, n), 'utf8') : null]));

  it('W-LEVAR: a cópia de sem conta que sai leva o .md dela, e o que a pessoa pôs na pasta fica; desligado, nada é mexido', async () => {
    for (const espelhar of ['sim', 'nao'] as const) {
      const d = novo(temp());
      await d.usarPasta(d.estado().sugerida);
      await d.criarSenha('senha dos testes');
      await d.responderEspelho('sim');
      const w = await ligar(d);
      const v1 = await v1De(d);
      expect(await migrar({ escrita: w, v1: { armazem: v1, sincronizar: async () => true, puxar: async () => true }, arbitro: null, local: new LocalNaMemoria() })).toMatchObject({ resultado: 'migrou' });
      const h = await w.criarHistoria({ titulo: 'Romance' });
      const c = await w.criarCena(h.id, { titulo: 'Um' });
      await w.gravarTexto(c.id, 'um texto que vai sair daqui');
      await w.criarHistoria({ titulo: 'Outra' });
      await w.descarregar();
      await d.espelharDoNucleo(pessoa.endereco, DONO_LOCAL, w.estante.id);
      await d.descarregar();
      const espelho = join(d.pastaDoApp!, 'espelho');
      const daqui = () => todos(espelho).filter((f) => f.endsWith('.md'));
      const comOTexto = () => daqui().filter((f) => readFileSync(f, 'utf8').includes('vai sair daqui')).length;
      expect(comOTexto()).toBeGreaterThan(0);
      writeFileSync(join(espelho, 'meu.md'), 'posto à mão');
      await d.responderEspelho(espelhar);
      const antes = daqui().length;

      // uma história só: o espelho acompanha
      await w.esquecerDaqui(h.id);
      await w.descarregar();
      await d.descarregar();
      expect(comOTexto() > 0).toBe(espelhar === 'nao');
      // e, com o banco inteiro, sai o que o espelho escreveu
      await w.fechar();
      await d.apagarDocs(pessoa.endereco);
      expect(daqui().length).toBe(espelhar === 'nao' ? antes : 1);
      expect(readFileSync(join(espelho, 'meu.md'), 'utf8')).toBe('posto à mão');
      await d.trancar();
    }
  });

  it('passa ao núcleo pela pasta, o espelho passa a ler o núcleo (igual), trancar depois de descarregar guarda tudo, e o banco de antes sai', async () => {
    const base = temp();
    const d = novo(base);
    await d.usarPasta(d.estado().sugerida);
    await d.criarSenha('senha dos testes');
    await d.responderEspelho('sim');
    // o Writer de antes na pasta
    const v1 = await v1De(d);
    const antes = new Escrita(v1);
    const h = await antes.criarHistoria({ titulo: 'O farol' });
    const c = await antes.criarCena(h.id, { titulo: 'O barco' });
    await antes.gravarTexto(c.id, 'Era uma vez 🌊 no formato de antes.');
    await antes.criarIdeia({ titulo: 'Solta', texto: 'uma ideia sem história' });
    await d.descarregar();
    const espelho = join(d.pastaDoApp!, 'espelho');
    const deAntes = await arquivosDoEspelho(antes);
    expect(naPasta(espelho, Object.keys(deAntes))).toEqual(deAntes);

    // a passagem (sem conta), com os documentos no docs-<pessoa>.db da pasta
    const w = await ligar(d);
    expect(await migrar({ escrita: w, v1: { armazem: v1, sincronizar: async () => true, puxar: async () => true }, arbitro: null, local: new LocalNaMemoria() })).toMatchObject({ resultado: 'migrou' });
    await w.descarregar();
    await d.espelharDoNucleo(pessoa.endereco, DONO_LOCAL, w.estante.id);
    // o espelho lido do núcleo sai igual
    await d.descarregar();
    expect(naPasta(espelho, Object.keys(deAntes))).toEqual(deAntes);
    // o que muda no núcleo chega ao espelho; o que mudar no banco de antes, não mais
    await w.gravarTexto(c.id, 'Era uma vez 🌊, agora no núcleo.');
    await w.descarregar();
    await antes.gravarTexto(c.id, 'O formato de antes não manda mais no espelho.');
    await d.descarregar();
    const doNucleo = await arquivosDoEspelho(w);
    expect(naPasta(espelho, Object.keys(doNucleo))).toEqual(doNucleo);
    expect(Object.values(doNucleo).some((t) => t.includes('agora no núcleo'))).toBe(true);

    // trancar logo depois de escrever: a página espera o descarregar() (o antesDeTrancar) e só então tranca
    await w.gravarTexto(c.id, 'A última frase antes de trancar.');
    await w.descarregar();
    await d.trancar();
    await w.fechar().catch(() => undefined);
    // nada em claro no disco
    for (const f of todos(join(d.pastaDoApp!, 'dados'))) expect(readFileSync(f).includes(Buffer.from('última frase')), f).toBe(false);

    // de novo, com a senha: o texto está lá (lido como o processo principal lê, sem as chaves)
    const d2 = novo(base);
    expect(await d2.abrir('senha dos testes')).toMatchObject({ ok: true });
    const alca = await d2.abrirDocs(pessoa.endereco);
    const pedir = async <T,>(metodo: 'pedacos' | 'info' | 'registros', args: unknown[]) => ((await d2.chamarDocs(alca, metodo, args)) as { ok: true; valor: T }).valor;
    const fonte: FonteDoLeitor = {
      pedacos: (doc) => pedir('pedacos', [doc]),
      info: (doc) => pedir('info', [doc]),
      registros: (doc, filtro) => pedir('registros', filtro ? [doc, filtro] : [doc]),
    };
    const lido = await lerNucleo({ fonte, estante: w.estante.id, pessoa: pessoa.endereco, dono: DONO_LOCAL });
    expect((await lido!.completa(h.id)).soltas.map((x) => x.texto)).toEqual(['A última frase antes de trancar.']);

    // a limpeza dos 30 dias: o banco de antes sai (fechado antes, se aberto), os documentos ficam
    const deAntesNoDisco = join(d2.pastaDoApp!, 'dados', arquivoDoDono(DONO_LOCAL));
    await d2.abrirArmazem(DONO_LOCAL);
    expect(existsSync(deAntesNoDisco)).toBe(true);
    await d2.apagarArmazem(DONO_LOCAL);
    expect(existsSync(deAntesNoDisco)).toBe(false);
    expect(existsSync(`${deAntesNoDisco}-wal`)).toBe(false);
    expect(existsSync(join(d2.pastaDoApp!, 'dados', arquivoDosDocs(pessoa.endereco)))).toBe(true);
    // pedidos estranhos não fazem nada
    await d2.espelharDoNucleo('../fora', DONO_LOCAL, w.estante.id);
    await d2.espelharDoNucleo(pessoa.endereco, DONO_LOCAL, 'não é id');
    await d2.trancar();
  });

  it('W5: a casca nova converte a cena de antes na pasta, a cópia .md segue o texto (só a quebra de cena muda) e a cena nova nasce rica', async () => {
    const base = temp();
    const d = novo(base);
    await d.usarPasta(d.estado().sugerida);
    await d.criarSenha('senha dos testes');
    await d.responderEspelho('sim');
    // o Writer de antes na pasta, passado ao núcleo sem o texto rico (como a casca 0.3.19)
    const v1 = await v1De(d);
    const antes = new Escrita(v1);
    const h = await antes.criarHistoria({ titulo: 'O farol' });
    const c = await antes.criarCena(h.id, { titulo: 'O barco', texto: 'Era uma **noite** 🌊.\n***\n— Quem está aí?' });
    const w = await ligar(d);
    expect(await migrar({ escrita: w, v1: { armazem: v1, sincronizar: async () => true, puxar: async () => true }, arbitro: null, local: new LocalNaMemoria() })).toMatchObject({ resultado: 'migrou' });
    expect(await w.formatoDaCena(c.id)).toBe(1);
    await w.descarregar();
    await w.fechar();

    // a casca nova (o rico ligado, W5): a história vira rica, e a cena nova já nasce rica
    const w2 = await ligar(d, { rico: true, avisoDaCenaRica: 'Atualize o app.' });
    expect(await w2.converterCenas(h.id)).toMatchObject({ convertidas: 1, faltam: 0 });
    expect(await w2.formatoDaCena(c.id)).toBe(2);
    const nova = await w2.criarCena(h.id, { titulo: 'A ilha', texto: 'Uma cena *nova*, com <u>sublinhado</u>.' });
    expect(await w2.formatoDaCena(nova.id)).toBe(2);
    await w2.descarregar();
    await d.espelharDoNucleo(pessoa.endereco, DONO_LOCAL, w2.estante.id);
    await d.descarregar();
    // o espelho lido do núcleo (o processo principal, sem as chaves) é o da escrita, e fala Markdown
    const doNucleo = await arquivosDoEspelho(w2);
    expect(naPasta(join(d.pastaDoApp!, 'espelho'), Object.keys(doNucleo))).toEqual(doNucleo);
    const textos = Object.values(doNucleo).join('\n');
    expect(textos).toContain('Era uma **noite** 🌊.\n---\n— Quem está aí?');
    expect(textos).toContain('Uma cena *nova*, com <u>sublinhado</u>.');
    expect(textos).not.toContain('Atualize o app.');
    // nada em claro no disco
    await w2.fechar();
    await d.trancar();
    for (const f of todos(join(d.pastaDoApp!, 'dados'))) expect(readFileSync(f).includes(Buffer.from('Quem está aí')), f).toBe(false);
  });

  it('X9-4: espelho .md em história compartilhada omite comentários/conversa e capítulos fechados ausentes', async () => {
    const base = temp();
    const d = novo(base);
    await d.usarPasta(d.estado().sugerida);
    await d.criarSenha('senha dos testes');
    await d.responderEspelho('sim');

    let w2: EscritaNoNucleo | null = null;
    try {
      const v1 = await v1De(d);
      const mem: { lista: unknown[] } = { lista: [] };
      const cert = apresentarAparelho(pessoa, aparelho, 'dono');
      const porteiro = new PorteiroSimples();
      porteiro.apresentar(cert);
      porteiro.definirPapel(pessoa.endereco, 'dono');
      const ponteMembros = {
        listar: async () => ({ registro: mem.lista, aparelhos: [{ certificado: cert, revogacao: null }], declaracoes: [], nomes: { [pessoa.endereco]: 'Dono' } }),
        escrever: async (_esp: string, entrada: unknown) => {
          mem.lista.push(entrada);
          return { ok: true as const };
        },
        convite: async () => null,
      };
      w2 = await EscritaNoNucleo.ligar({
        pessoa: pessoa.endereco,
        identidade: aparelho,
        geracoes: () => geracoes,
        publicas: publicasParaJson(pessoa.publicas),
        certificado: cert,
        armazem: await docsDe(d),
        porteiro,
        membros: ponteMembros,
        canal: null,
        caminhos: () => [],
        lider: () => null,
        local: new LocalNaMemoria(),
        dono: DONO_LOCAL,
        passeioACada: 0,
      });
      expect(await migrar({ escrita: w2, v1: { armazem: v1, sincronizar: async () => true, puxar: async () => true }, arbitro: null, local: new LocalNaMemoria() })).toMatchObject({ resultado: 'migrou' });
      const h = await w2.criarHistoria({ titulo: 'Crônicas Compartilhadas' });
      const cap1 = await w2.criarCapitulo(h.id, { titulo: 'Capítulo Visível' });
      const cap2 = await w2.criarCapitulo(h.id, { titulo: 'Capítulo Fechado' });
      const c1 = await w2.criarCena(h.id, { titulo: 'Cena Um', capitulo: cap1.id });
      const c2 = await w2.criarCena(h.id, { titulo: 'Cena Dois', capitulo: cap2.id });
      await w2.gravarTexto(c1.id, 'Texto aberto da cena um.');
      await w2.gravarTexto(c2.id, 'Segredo absoluto do capítulo dois.');

      await w2.compartilhar(h.id);
      await w2.fecharCapitulo(h.id, cap2.id, true);
      await w2.comentar(c1.id, { de: 0, ate: 5, texto: 'Comentário privado da revisão', sugestao: 'Trecho' });
      await w2.enviarMensagem(h.id, 'Mensagem secreta da conversa dos autores');
      await w2.descarregar();

      await d.espelharDoNucleo(pessoa.endereco, DONO_LOCAL, w2.estante.id);
      await d.descarregar();
      const espelho = join(d.pastaDoApp!, 'espelho');
      const arquivos = Object.fromEntries(
        todos(espelho)
          .filter((f) => f.endsWith('.md'))
          .map((f) => [f.slice(espelho.length + 1).replace(/\\/g, '/'), readFileSync(f, 'utf8')]),
      );
      const tudo = Object.values(arquivos).join('\n');
      expect(tudo).toContain('Texto aberto da cena um.');
      expect(tudo).toContain('Segredo absoluto do capítulo dois.');
      expect(tudo).not.toContain('Comentário privado da revisão');
      expect(tudo).not.toContain('Mensagem secreta da conversa dos autores');

      // Agora simula o banco local de um colaborador sem as chaves/documentos de Cap 2 (capítulo fechado ausente)
      const armColab = await docsDe(d);
      const tagFechada = (await w2.capitulosComEscopo(h.id)).find((c) => c.id === cap2.id)?.tag;
      expect(tagFechada).toBeTruthy();
      const estanteLeitor = await lerNucleo({
        fonte: {
          pedacos: async (doc) => {
            if (tagFechada && doc.startsWith(`k.${tagFechada}.`)) return [];
            return armColab.pedacos(doc);
          },
          info: (doc) => armColab.info(doc),
          registros: (doc, filtro) => armColab.registros(doc, filtro),
        },
        estante: w2.estante.id,
        pessoa: pessoa.endereco,
        dono: DONO_LOCAL,
      });
      expect(estanteLeitor).not.toBeNull();
      const arqsColab = await arquivosDoEspelho(estanteLeitor!);
      const tudoColab = Object.values(arqsColab).join('\n');
      expect(tudoColab).toContain('Texto aberto da cena um.');
      expect(tudoColab).not.toContain('Capítulo Fechado');
      expect(tudoColab).not.toContain('Segredo absoluto do capítulo dois.');
      expect(tudoColab).not.toContain('Comentário privado da revisão');
      expect(tudoColab).not.toContain('Mensagem secreta da conversa dos autores');
    } finally {
      await w2?.fechar().catch(() => undefined);
      await d.trancar();
    }
  });
});

describe('cookies persistentes e ciclo de vida do cofre (FB-0056, FB-0059)', { timeout: 60_000 }, () => {
  it('filtrarCookiesPersistentes, mesclarCookiesDoCofre e cookiesParaOrigem filtram cookies de sessão/vencidos e separam origens', () => {
    const agora = 1_800_000_000;
    const filtrados = filtrarCookiesPersistentes(
      [
        { name: 'ekfrase', value: 'sessao-sem-exp', path: '/', secure: true, httpOnly: true },
        { name: 'ekfrase_lembrar', value: 'sel:val', path: '/api', secure: true, httpOnly: true, sameSite: 'lax', expirationDate: agora + 3600 },
        { name: 'vencido', value: 'velho', path: '/', secure: true, httpOnly: true, expirationDate: agora - 10 },
      ],
      agora,
    );
    expect(filtrados).toEqual([
      { name: 'ekfrase_lembrar', value: 'sel:val', path: '/api', secure: true, httpOnly: true, sameSite: 'lax', expirationDate: agora + 3600 },
    ]);

    const json1 = mesclarCookiesDoCofre('{invalido', 'https://ekfrase.com', filtrados, agora);
    const json2 = mesclarCookiesDoCofre(
      json1,
      'https://outro.exemplo',
      [{ name: 'ekfrase_lembrar', value: 'outro:1', path: '/', secure: false, httpOnly: true, expirationDate: agora + 7200 }],
      agora,
    );
    expect(cookiesParaOrigem(json2, 'https://ekfrase.com', agora)).toHaveLength(1);
    expect(cookiesParaOrigem(json2, 'https://outro.exemplo', agora)[0]?.value).toBe('outro:1');

    // ao sair (lista vazia para ekfrase.com), remove apenas a origem e mantém a outra
    const json3 = mesclarCookiesDoCofre(json2, 'https://ekfrase.com', [], agora);
    expect(cookiesParaOrigem(json3, 'https://ekfrase.com', agora)).toEqual([]);
    expect(cookiesParaOrigem(json3, 'https://outro.exemplo', agora)).toHaveLength(1);
  });

  it('RA-3/B1: os avisos do limpar e do restaurar chegam, e quem salva nunca lê a sessão vazia no meio nem regrava o mesmo', async () => {
    const agora = Date.now() / 1000;
    const origem = 'https://ekfrase.com';
    // a sessão de rede como a do Electron: o `changed` chega DEPOIS de o `set`/`clearStorageData` terminar
    type C = { name: string; value: string; path: string; secure: boolean; httpOnly: boolean; expirationDate?: number };
    const guardados = new Map<string, C>();
    const ouvintes: (() => void)[] = [];
    const avisarDepois = () => setTimeout(() => ouvintes.forEach((f) => f()), 5);
    const devagar = () => new Promise((r) => setTimeout(r, 15));
    let avisos = 0;
    ouvintes.push(() => avisos++); // o `cookies.on('changed')` que a `Rede` ouve
    const sessao = {
      cookies: {
        get: async () => [...guardados.values()].reverse(),
        set: async (c: C & { url: string }) => {
          await devagar();
          guardados.set(`${c.name}|${c.path}`, { name: c.name, value: c.value, path: c.path, secure: c.secure, httpOnly: c.httpOnly, expirationDate: c.expirationDate! });
          avisarDepois();
        },
      },
      clearStorageData: async () => {
        await devagar();
        guardados.clear();
        avisarDepois();
      },
    };
    const rede = new FilaDosCookies(sessao, () => origem);
    const noCofre = mesclarCookiesDoCofre(
      null,
      origem,
      [
        { name: 'ekfrase_lembrar', value: 'sel:val', path: '/', secure: true, httpOnly: true, expirationDate: agora + 3600 },
        { name: 'outro', value: 'x', path: '/api', secure: true, httpOnly: true, expirationDate: agora + 3600 },
      ],
      agora,
    );
    guardados.set('velho|/', { name: 'velho', value: 'de-antes', path: '/', secure: true, httpOnly: true, expirationDate: agora + 3600 });

    // abrir o cofre: limpar e restaurar; um salvamento (o aviso de 300 ms) que cai no meio espera a troca inteira
    const troca = rede.trocar(noCofre, agora);
    await new Promise((r) => setTimeout(r, 20)); // a sessão já está vazia, e o restaurar ainda não acabou
    expect(guardados.size).toBe(0);
    const lidoNoMeio = await rede.exportar(agora);
    expect(await troca).toBe(2);
    expect(lidoNoMeio.map((c) => c.name)).toEqual(['ekfrase_lembrar', 'outro']);
    // a lista que voltou do cofre não se regrava (a ordem da sessão é outra, e não conta)
    expect(cookiesParaGuardar(noCofre, origem, lidoNoMeio, agora)).toBeNull();

    // os avisos das mexidas da própria casca chegam depois do `await` (por isso a trava de antes não segurava nada)
    await new Promise((r) => setTimeout(r, 30));
    expect(avisos).toBeGreaterThan(0);

    // o que muda de verdade se grava; sair (a lista vazia) tira só esta origem
    expect(cookiesParaGuardar(noCofre, origem, [{ ...lidoNoMeio[0]!, value: 'sel:novo' }], agora)).not.toBeNull();
    expect(cookiesParaOrigem(cookiesParaGuardar(noCofre, origem, [], agora), origem, agora)).toEqual([]);
    expect(cookiesParaGuardar(null, origem, [], agora)).toBeNull();
  });

  it('DadosDoWriter chama aoAbrirCofre, antesDeTrancarCofre e depoisDeTrancarCofre na ordem exata', async () => {
    const raiz = temp();
    const eventos: string[] = [];
    const dados = new DadosDoWriter({
      lembrado: join(raiz, 'casca.json'),
      sugerida: join(raiz, 'docs'),
      servidor: () => ({ base: 'https://ekfrase.com/api/v1/', padrao: true }),
      aoAbrirCofre: async (c) => {
        eventos.push(`abrir:${c.aberto}:${c.segredo('cookies') ?? 'vazio'}`);
      },
      antesDeTrancarCofre: async (c) => {
        eventos.push(`antes:${c.aberto}`);
        c.porSegredo('cookies', 'salvo-cifrado');
      },
      depoisDeTrancarCofre: async () => {
        eventos.push('depois');
      },
    });
    expect((await dados.usarPasta(join(raiz, 'minha'))).ok).toBe(true);
    expect((await dados.criarSenha('senha forte')).ok).toBe(true);
    await dados.trancar();
    expect((await dados.abrir('senha forte')).ok).toBe(true);
    await dados.trancar();
    expect(eventos).toEqual(['depois', 'abrir:true:vazio', 'antes:true', 'depois', 'abrir:true:salvo-cifrado', 'antes:true', 'depois']);
  });

  it('WriterOS.salvarPagina() não sobrescreve segredo antes de depoisDeAbrir() e depois passa a atualizar', async () => {
    const raiz = temp();
    const sistema = new SistemaSimulado(raiz, false);
    mkdirSync(sistema.caminhos.dados, { recursive: true });
    writeFileSync(join(sistema.caminhos.run, 'dados.json'), dadosSimulados(true, 'usb'));
    let guardado = '{"ekfrase.writer.conta":"nova-vazia"}';
    let restaurado = '';
    const paginaMock = {
      aberta: () => true,
      copiarGuardado: async () => guardado,
      porGuardado: async (v: string) => {
        restaurado = v;
        return false;
      },
      recarregar: () => undefined,
      enviar: () => undefined,
    } as unknown as Pagina;

    const dados = new DadosDoWriter({ lembrado: join(raiz, 'casca.json'), sugerida: join(raiz, 'docs'), servidor: () => ({ base: 'https://ekfrase.com/api/v1/', padrao: true }), atrasoDoEspelho: 0 });
    const os = new WriterOS(sistema);
    await os.ligar({ dados, pagina: paginaMock, sair: async () => undefined, versaoApp: '0' });
    expect((await dados.criarSenha('senha forte')).ok).toBe(true);
    dados.cofreAberto!.porSegredo('pagina', '{"ekfrase.writer.conta":"conta-salva"}');

    // Antes de depoisDeAbrir(), salvarPagina() não deve apagar a página salva do boot anterior
    await os.salvarPagina();
    expect(dados.cofreAberto!.segredo('pagina')).toBe('{"ekfrase.writer.conta":"conta-salva"}');

    await os.depoisDeAbrir();
    expect(restaurado).toBe('{"ekfrase.writer.conta":"conta-salva"}');

    // Depois de depoisDeAbrir(), salvarPagina() atualiza normalmente
    guardado = '{"ekfrase.writer.conta":"atualizada"}';
    await os.salvarPagina();
    expect(dados.cofreAberto!.segredo('pagina')).toBe('{"ekfrase.writer.conta":"atualizada"}');
    await dados.trancar();
  });
});
