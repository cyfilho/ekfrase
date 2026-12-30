// SPDX-License-Identifier: MPL-2.0

/**
 * A Biblioteca no Motor Desktop (`sistema/motor/src/biblioteca-dados.ts`):
 * - começa sem nenhum livro baixado, só com o catálogo leve;
 * - cria a pasta «Biblioteca Ekfrase» no local escolhido e salva os arquivos SEM criptografia;
 * - valida SHA-256 e tamanho de cada arquivo baixado e recusa path traversal;
 * - detecta atualizações na nuvem (`versaoHash`) e permite atualizar só os selecionados,
 *   substituindo a versão antiga OU mantendo a antiga junto em `Versões anteriores/`.
 */
import { createHash } from 'node:crypto';
import { existsSync, mkdtempSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { resumirArquivosDoLivro } from '../apps/biblioteca/src/fonte-acervo.ts';
import {
  BibliotecaNoMotor,
  NOME_PASTA_BIBLIOTECA,
  caminhoAcervoSeguro,
  caminhoLegivelSeguro,
  resolverPastaBiblioteca,
  sanitizarSelecao,
  type LivroCatalogoMotor,
} from '../sistema/motor/src/biblioteca-dados.ts';

const sha = (b: Uint8Array) => createHash('sha256').update(b).digest('hex');
const utf8 = (s: string) => new TextEncoder().encode(s);

function montarLivro(id: string, titulo: string, conteudoMd: string, conteudoTxt: string, conteudoDocx = 'DOCX-BIN'): { livro: LivroCatalogoMotor; arquivos: Record<string, Uint8Array> } {
  const mdBytes = utf8(conteudoMd);
  const txtBytes = utf8(conteudoTxt);
  const docxBytes = utf8(conteudoDocx);
  const jsonBytes = utf8(JSON.stringify({ sumario: ['Capítulo 1'] }));
  const capBytes = utf8(JSON.stringify({ titulo: 'Capítulo 1', html: `<p>${conteudoTxt}</p>` }));

  const arquivos: Record<string, Uint8Array> = {
    [`${id}/${id}.md`]: mdBytes,
    [`${id}/${id}.txt`]: txtBytes,
    [`${id}/${id}.docx`]: docxBytes,
    [`${id}/livro.json`]: jsonBytes,
    [`${id}/01.json`]: capBytes,
  };

  const pacoteOffline = [
    { caminho: `${id}/${id}.md`, bytes: mdBytes.length, sha256: sha(mdBytes), salvarComo: `${titulo}.md` },
    { caminho: `${id}/${id}.txt`, bytes: txtBytes.length, sha256: sha(txtBytes), salvarComo: `${titulo}.txt` },
    { caminho: `${id}/${id}.docx`, bytes: docxBytes.length, sha256: sha(docxBytes), salvarComo: `${titulo}.docx` },
    { caminho: `${id}/livro.json`, bytes: jsonBytes.length, sha256: sha(jsonBytes) },
    { caminho: `${id}/01.json`, bytes: capBytes.length, sha256: sha(capBytes) },
  ];

  const versaoHash = sha(utf8(pacoteOffline.map((a) => `${a.caminho}:${a.sha256}`).join('\n')));

  const livro: LivroCatalogoMotor = {
    id,
    titulo,
    arquivos: { docx: `${id}/${id}.docx`, txt: `${id}/${id}.txt`, md: `${id}/${id}.md` },
    versaoHash,
    tamanhoTotal: pacoteOffline.reduce((s, a) => s + a.bytes, 0),
    pacoteOffline,
  };
  return { livro, arquivos };
}

describe('Biblioteca no Motor Desktop (acervo sob demanda)', () => {
  const temps: string[] = [];
  afterEach(() => {
    while (temps.length > 0) rmSync(temps.pop()!, { recursive: true, force: true });
  });

  function criarAmbiente() {
    const base = mkdtempSync(join(tmpdir(), 'ekfrase-motor-bib-'));
    temps.push(base);
    const embutidoDir = join(base, 'pacote', 'acervo');
    mkdirSync(embutidoDir, { recursive: true });
    const embutido = join(embutidoDir, 'catalogo.json');

    const l1 = montarLivro('maior-do-que-parece', 'Maior do que parece', '# Maior\nv1', 'Texto v1');
    const l2 = montarLivro('aradia', 'Aradia', '# Aradia\nv1', 'Bruxas v1');

    const nuvem: Record<string, Uint8Array> = {
      ...l1.arquivos,
      ...l2.arquivos,
      'catalogo.json': utf8(JSON.stringify({ livros: [l1.livro, l2.livro] })),
    };
    writeFileSync(embutido, JSON.stringify({ livros: [l1.livro, l2.livro] }));

    /** Os arquivos "abertos em outro programa": o sistema não deixa tirar. */
    const abertos = new Set<string>();
    const motor = new BibliotecaNoMotor({
      arquivoConfig: join(base, 'userData', 'motor', 'biblioteca.json'),
      catalogoEmbutido: () => embutido,
      buscarNaNuvem: async (rel) => nuvem[rel] ?? null,
      removerArquivo: async (c) => {
        if (abertos.has(basename(c))) throw Object.assign(new Error('EBUSY'), { code: 'EBUSY' });
        rmSync(c, { force: true });
      },
    });

    /** A nuvem publica a edição 2 de `maior-do-que-parece`. */
    const publicarV2 = async () => {
      const v2 = montarLivro('maior-do-que-parece', 'Maior do que parece', '# Maior\nv2', 'Texto v2', 'DOCX-V2');
      Object.assign(nuvem, v2.arquivos);
      nuvem['catalogo.json'] = utf8(JSON.stringify({ livros: [v2.livro, l2.livro] }));
      await motor.sincronizarCatalogo();
    };

    return { base, nuvem, motor, l1, l2, abertos, publicarV2 };
  }

  it('começa sem livros baixados, cria a pasta Biblioteca Ekfrase e salva arquivos sem criptografia', async () => {
    const { base, motor } = criarAmbiente();

    const inicial = await motor.estadoLocal();
    expect(inicial.pasta).toBeNull();
    expect(inicial.baixados).toEqual([]);
    expect(inicial.atualizacoes).toEqual([]);

    // antes de baixar, o livro não existe localmente (404), mas o catalogo.json leve existe
    expect(await motor.servirAcervo('catalogo.json')).not.toBeNull();
    expect(await motor.servirAcervo('aradia/01.json')).toBeNull();

    // sem pasta definida, baixar devolve sem-pasta (para a UI abrir a janela de escolher local)
    const semPasta = await motor.baixarLivros(['aradia']);
    expect(semPasta.ok).toBe(false);
    expect(semPasta.erro).toBe('sem-pasta');

    // escolhe local: cria pasta «Biblioteca Ekfrase»
    const escolha = join(base, 'Documentos');
    const def = await motor.definirPasta(escolha);
    expect(def.ok).toBe(true);
    expect(def.pasta).toBe(join(escolha, NOME_PASTA_BIBLIOTECA));
    expect(existsSync(def.pasta!)).toBe(true);

    // baixa apenas um livro
    const d1 = await motor.baixarLivros(['maior-do-que-parece']);
    expect(d1.ok).toBe(true);
    expect(d1.baixados).toEqual(['maior-do-que-parece']);

    // arquivos legíveis ficam SEM criptografia direto na pasta Biblioteca Ekfrase/<Livro>/
    const mdNoDisco = join(def.pasta!, 'Maior do que parece', 'Maior do que parece.md');
    expect(existsSync(mdNoDisco)).toBe(true);
    expect(readFileSync(mdNoDisco, 'utf8')).toBe('# Maior\nv1');

    // o app consegue servir o capítulo offline e abrir o arquivo direto no sistema
    const cap = await motor.servirAcervo('maior-do-que-parece/01.json');
    expect(cap).not.toBeNull();
    expect(await motor.resolverArquivoParaAbrir('maior-do-que-parece', 'md')).toBe(mdNoDisco);
    expect(await motor.servirAcervo('aradia/01.json')).toBeNull();
  });

  it('detecta atualizações na nuvem e permite substituir OU manter a versão antiga junto', async () => {
    const { base, nuvem, motor } = criarAmbiente();
    const def = await motor.definirPasta(join(base, 'Docs'));
    await motor.baixarLivros(['maior-do-que-parece', 'aradia']);

    // nuvem publica versão 2 de ambos os livros
    const l1v2 = montarLivro('maior-do-que-parece', 'Maior do que parece', '# Maior\nv2', 'Texto v2');
    const l2v2 = montarLivro('aradia', 'Aradia', '# Aradia\nv2', 'Bruxas v2');
    Object.assign(nuvem, l1v2.arquivos, l2v2.arquivos);
    nuvem['catalogo.json'] = utf8(JSON.stringify({ livros: [l1v2.livro, l2v2.livro] }));

    const sinc = await motor.sincronizarCatalogo();
    expect(sinc.ok).toBe(true);
    expect(sinc.estado?.atualizacoes.map((a) => a.id).sort()).toEqual(['aradia', 'maior-do-que-parece']);

    // o catalogo.json servido pela camada offline mantém o formato `{ livros: [...] }` esperado por acervo.ts
    const catServido = await motor.servirAcervo('catalogo.json');
    expect(catServido).not.toBeNull();
    const catJson = JSON.parse(new TextDecoder().decode(catServido!.corpo)) as { livros?: unknown[] };
    expect(Array.isArray(catJson.livros)).toBe(true);
    expect(catJson.livros).toHaveLength(2);

    // 1. Atualiza só `maior-do-que-parece` no modo MANTER A VERSÃO ANTIGA JUNTO
    const u1 = await motor.baixarLivros(['maior-do-que-parece'], 'manter-antiga');
    expect(u1.ok).toBe(true);
    const pastaMaior = join(def.pasta!, 'Maior do que parece');
    expect(readFileSync(join(pastaMaior, 'Maior do que parece.md'), 'utf8')).toBe('# Maior\nv2');
    const pastaAntigas = join(pastaMaior, 'Versões anteriores');
    expect(existsSync(pastaAntigas)).toBe(true);
    const lotesAntigos = readdirSync(pastaAntigas);
    expect(lotesAntigos).toHaveLength(1);
    expect(readFileSync(join(pastaAntigas, lotesAntigos[0]!, 'Maior do que parece.md'), 'utf8')).toBe('# Maior\nv1');

    // `aradia` ainda continua pendente de atualização
    expect((await motor.estadoLocal()).atualizacoes.map((a) => a.id)).toEqual(['aradia']);

    // 2. Atualiza `aradia` no modo SUBSTITUIR
    const u2 = await motor.baixarLivros(['aradia'], 'substituir');
    expect(u2.ok).toBe(true);
    const pastaAradia = join(def.pasta!, 'Aradia');
    expect(readFileSync(join(pastaAradia, 'Aradia.md'), 'utf8')).toBe('# Aradia\nv2');
    expect(existsSync(join(pastaAradia, 'Versões anteriores'))).toBe(false);
    expect((await motor.estadoLocal()).atualizacoes).toEqual([]);
  });

  it('recusa integridade corrompida (SHA-256) e caminhos com path traversal', async () => {
    const { base, nuvem, motor } = criarAmbiente();
    const def = await motor.definirPasta(join(base, 'Docs'));

    // corrompe os bytes retornados pela nuvem sem mudar o catálogo
    nuvem['aradia/aradia.md'] = utf8('adulterado!');
    const r = await motor.baixarLivros(['aradia']);
    expect(r.ok).toBe(false);
    expect(r.erro).toMatch(/tamanho|integridade/);
    expect(existsSync(join(def.pasta!, 'Aradia'))).toBe(false);

    // traversal recusado
    expect(caminhoAcervoSeguro('../segredo')).toBe(false);
    expect(caminhoAcervoSeguro('aradia/../../etc/passwd')).toBe(false);
    expect(caminhoLegivelSeguro('../fora.epub')).toBe(false);
    expect(await motor.servirAcervo('../biblioteca.json')).toBeNull();
    expect(resolverPastaBiblioteca(join(base, NOME_PASTA_BIBLIOTECA))).toBe(join(base, NOME_PASTA_BIBLIOTECA));
    expect(sanitizarSelecao({ '../fora': { leitor: true }, aradia: { leitor: false, formatos: ['md', 'exe'] } })).toEqual({
      aradia: { leitor: false, formatos: ['md'] },
    });
  });

  it('permite escolher apenas os formatos desejados (só MD, tudo menos DOCX, aditivo) e preserva escolha ao atualizar', async () => {
    const { base, nuvem, motor, l1 } = criarAmbiente();
    const def = await motor.definirPasta(join(base, 'Docs'));

    // resumo de pacote agrupa leitor e formatos com tamanhos exatos
    const resumo = resumirArquivosDoLivro(l1.livro);
    expect(resumo.leitor.quantidade).toBe(2);
    expect(resumo.formatos.map((f) => f.formato)).toEqual(['docx', 'txt', 'md']);

    // 1. Baixa APENAS o Markdown de `maior-do-que-parece` (sem leitor, sem DOCX, sem TXT)
    const soMd = await motor.baixarLivros(['maior-do-que-parece'], 'substituir', undefined, {
      'maior-do-que-parece': { leitor: false, formatos: ['md'] },
    });
    expect(soMd.ok).toBe(true);
    const pastaMaior = join(def.pasta!, 'Maior do que parece');
    expect(existsSync(join(pastaMaior, 'Maior do que parece.md'))).toBe(true);
    expect(existsSync(join(pastaMaior, 'Maior do que parece.docx'))).toBe(false);
    expect(existsSync(join(pastaMaior, 'Maior do que parece.txt'))).toBe(false);
    expect(await motor.servirAcervo('maior-do-que-parece/01.json')).toBeNull();

    const est1 = await motor.estadoLocal();
    const reg1 = est1.baixados.find((b) => b.id === 'maior-do-que-parece');
    expect(reg1?.leitorPresente).toBe(false);
    expect(reg1?.formatos).toEqual(['md']);
    expect(reg1?.temAusentes).toBe(false);

    // 2. Download aditivo na mesma edição: adiciona TXT e leitor sem apagar o MD
    const maisTxt = await motor.baixarLivros(['maior-do-que-parece'], 'substituir', undefined, {
      'maior-do-que-parece': { leitor: true, formatos: ['txt'] },
    });
    expect(maisTxt.ok).toBe(true);
    expect(existsSync(join(pastaMaior, 'Maior do que parece.md'))).toBe(true);
    expect(existsSync(join(pastaMaior, 'Maior do que parece.txt'))).toBe(true);
    expect(existsSync(join(pastaMaior, 'Maior do que parece.docx'))).toBe(false);
    expect(await motor.servirAcervo('maior-do-que-parece/01.json')).not.toBeNull();

    const est2 = await motor.estadoLocal();
    const reg2 = est2.baixados.find((b) => b.id === 'maior-do-que-parece');
    expect(reg2?.leitorPresente).toBe(true);
    expect(reg2?.formatos).toEqual(['txt', 'md']);

    // 3. Nuvem publica versão 2: atualizar sem seleção explícita atualiza só o que a pessoa mantinha (leitor + txt + md, sem baixar docx)
    const l1v2 = montarLivro('maior-do-que-parece', 'Maior do que parece', '# Maior\nv2', 'Texto v2', 'DOCX-V2');
    Object.assign(nuvem, l1v2.arquivos);
    nuvem['catalogo.json'] = utf8(JSON.stringify({ livros: [l1v2.livro] }));
    await motor.sincronizarCatalogo();

    const upd = await motor.baixarLivros(['maior-do-que-parece'], 'substituir');
    expect(upd.ok).toBe(true);
    expect(readFileSync(join(pastaMaior, 'Maior do que parece.md'), 'utf8')).toBe('# Maior\nv2');
    expect(existsSync(join(pastaMaior, 'Maior do que parece.docx'))).toBe(false);
    expect((await motor.estadoLocal()).atualizacoes).toEqual([]);
  });

  it('detecta arquivos apagados manualmente na pasta local e permite baixá-los novamente', async () => {
    const { base, motor } = criarAmbiente();
    const def = await motor.definirPasta(join(base, 'Docs'));

    // baixa tudo de `aradia` e só o MD de `maior-do-que-parece`
    await motor.baixarLivros(['aradia']);
    await motor.baixarLivros(['maior-do-que-parece'], 'substituir', undefined, {
      'maior-do-que-parece': { leitor: false, formatos: ['md'] },
    });

    // pessoa vai na pasta e apaga o DOCX de Aradia e apaga a pasta inteira de Maior do que parece
    const docxAradia = join(def.pasta!, 'Aradia', 'Aradia.docx');
    rmSync(docxAradia, { force: true });
    rmSync(join(def.pasta!, 'Maior do que parece'), { recursive: true, force: true });

    const est = await motor.estadoLocal();
    const regAradia = est.baixados.find((b) => b.id === 'aradia');
    expect(regAradia).toBeDefined();
    expect(regAradia?.formatos).toEqual(['txt', 'md']);
    expect(regAradia?.formatosAusentes).toEqual(['docx']);
    expect(regAradia?.temAusentes).toBe(true);
    expect(await motor.resolverArquivoParaAbrir('aradia', 'docx')).toBeNull();

    // `maior-do-que-parece` (que só tinha o MD) deixou de estar em `baixados` e aparece em `ausentesNoDisco`
    expect(est.baixados.find((b) => b.id === 'maior-do-que-parece')).toBeUndefined();
    expect(est.ausentesNoDisco).toEqual([
      { id: 'maior-do-que-parece', titulo: 'Maior do que parece', formatosAusentes: ['md'], leitorAusente: false },
    ]);

    // baixa novamente apenas o DOCX ausente de Aradia e o MD ausente de Maior do que parece
    const rest = await motor.baixarLivros(['aradia', 'maior-do-que-parece'], 'substituir', undefined, {
      aradia: { leitor: false, formatos: ['docx'] },
      'maior-do-que-parece': { leitor: false, formatos: ['md'] },
    });
    expect(rest.ok).toBe(true);
    expect(existsSync(docxAradia)).toBe(true);
    expect(existsSync(join(def.pasta!, 'Maior do que parece', 'Maior do que parece.md'))).toBe(true);

    const estFinal = await motor.estadoLocal();
    expect(estFinal.ausentesNoDisco).toEqual([]);
    expect(estFinal.baixados.find((b) => b.id === 'aradia')?.temAusentes).toBe(false);
    expect(estFinal.baixados.find((b) => b.id === 'aradia')?.formatos).toEqual(['docx', 'txt', 'md']);
    expect(estFinal.baixados.find((b) => b.id === 'maior-do-que-parece')?.formatos).toEqual(['md']);
  });

  it('permite excluir individualmente um formato ou o leitor da pasta local sem marcar como ausente', async () => {
    const { base, motor } = criarAmbiente();
    const def = await motor.definirPasta(join(base, 'Docs'));
    await motor.baixarLivros(['aradia']);

    const docxAradia = join(def.pasta!, 'Aradia', 'Aradia.docx');
    expect(existsSync(docxAradia)).toBe(true);

    // exclui só o DOCX pelo ícone de lixeira
    const ex1 = await motor.excluirArquivos('aradia', { formatos: ['docx'] });
    expect(ex1.ok).toBe(true);
    expect(ex1.excluidos).toBe(1);
    expect(existsSync(docxAradia)).toBe(false);
    expect(ex1.estado?.baixados.find((b) => b.id === 'aradia')?.formatos).toEqual(['txt', 'md']);
    expect(ex1.estado?.baixados.find((b) => b.id === 'aradia')?.formatosAusentes).toEqual([]);
    expect(ex1.estado?.baixados.find((b) => b.id === 'aradia')?.temAusentes).toBe(false);

    // exclui o restante (leitor + txt + md): livro sai de baixados e não fica em ausentesNoDisco
    const ex2 = await motor.excluirArquivos('aradia', { leitor: true, formatos: ['txt', 'md'] });
    expect(ex2.ok).toBe(true);
    expect(ex2.estado?.baixados).toEqual([]);
    expect(ex2.estado?.ausentesNoDisco).toEqual([]);
    expect(existsSync(join(def.pasta!, 'Aradia'))).toBe(false);
    expect(await motor.servirAcervo('aradia/01.json')).toBeNull();
  });

  it('um catálogo hostil não põe um programa na pasta nem o abre no lugar do PDF', async () => {
    const { base, nuvem, motor } = criarAmbiente();
    const def = await motor.definirPasta(join(base, 'Docs'));
    for (const ruim of ['Aradia.exe', 'Aradia.pdf.exe', 'Aradia.lnk', 'Aradia.html', 'Aradia', 'Aradia.pdf ', 'Aradia.pdf.', 'Aradia.exe:x.pdf', 'pdf/.pdf']) {
      expect(caminhoLegivelSeguro(ruim), ruim).toBe(false);
    }
    for (const bom of ['Poética.epub', 'Volumes A5/vol-01/x.PDF', 'a.docx', 'a.txt', 'a.md']) expect(caminhoLegivelSeguro(bom), bom).toBe(true);

    const exe = utf8('MZ');
    const pacote = (salvarComo: string) => [{ caminho: 'aradia/aradia.pdf', bytes: exe.length, sha256: sha(exe), salvarComo }];
    const hostil = (salvarComo: string) => ({ id: 'aradia', titulo: 'Aradia', arquivos: { pdf: 'aradia/aradia.pdf' }, versaoHash: sha(exe), pacoteOffline: pacote(salvarComo) });
    nuvem['aradia/aradia.pdf'] = exe;
    nuvem['catalogo.json'] = utf8(JSON.stringify({ livros: [hostil('Aradia.exe')] }));
    expect(await motor.sincronizarCatalogo()).toMatchObject({ ok: false, erro: 'catalogo' });

    // o formato pedido tem de ser o do arquivo, também quando os dois são de leitura
    nuvem['catalogo.json'] = utf8(JSON.stringify({ livros: [hostil('Aradia.txt')] }));
    expect((await motor.sincronizarCatalogo()).ok).toBe(true);
    expect((await motor.baixarLivros(['aradia'])).ok).toBe(true);
    expect(await motor.resolverArquivoParaAbrir('aradia', 'pdf')).toBeNull();

    // um manifesto da pasta gravado antes do conserto, apontando um .exe
    writeFileSync(join(def.pasta!, 'Aradia', 'Aradia.exe'), exe);
    const manifesto = join(def.pasta!, '.biblioteca-ekfrase.json');
    writeFileSync(manifesto, readFileSync(manifesto, 'utf8').replace('Aradia/Aradia.txt', 'Aradia/Aradia.exe'));
    expect(await motor.resolverArquivoParaAbrir('aradia', 'pdf')).toBeNull();
    expect(await motor.resolverArquivoParaAbrir('aradia', 'txt')).toBeNull();
  });

  it('com edição nova na nuvem, baixar um formato (ou só o leitor) não mexe nos outros', async () => {
    const { base, motor, publicarV2 } = criarAmbiente();
    const def = await motor.definirPasta(join(base, 'Docs'));
    const id = 'maior-do-que-parece';
    const pasta = join(def.pasta!, 'Maior do que parece');
    const ler = (ext: string) => readFileSync(join(pasta, `Maior do que parece.${ext}`), 'utf8');
    await motor.baixarLivros([id], 'substituir', undefined, { [id]: { leitor: false, formatos: ['md', 'txt'] } });
    await publicarV2();

    // só o DOCX: o MD e o TXT de antes ficam, e a atualização deles continua à espera
    expect((await motor.baixarLivros([id], 'substituir', undefined, { [id]: { formatos: ['docx'] } })).ok).toBe(true);
    expect([ler('docx'), ler('md'), ler('txt')]).toEqual(['DOCX-V2', '# Maior\nv1', 'Texto v1']);
    let est = await motor.estadoLocal();
    expect(est.baixados.find((b) => b.id === id)).toMatchObject({ formatos: ['docx', 'txt', 'md'], temAusentes: false });
    expect(est.atualizacoes.map((a) => a.id)).toEqual([id]);

    // só o leitor: o mesmo
    expect((await motor.baixarLivros([id], 'manter-antiga', undefined, { [id]: { leitor: true, formatos: [] } })).ok).toBe(true);
    expect([ler('docx'), ler('md'), ler('txt')]).toEqual(['DOCX-V2', '# Maior\nv1', 'Texto v1']);
    expect(await motor.servirAcervo(`${id}/01.json`)).not.toBeNull();
    expect(await motor.resolverArquivoParaAbrir(id, 'md')).toBe(join(pasta, 'Maior do que parece.md'));

    // excluir o que era da edição de antes deixa o livro em dia
    await motor.excluirArquivos(id, { formatos: ['txt'] });
    expect((await motor.estadoLocal()).atualizacoes).toHaveLength(1);
    // e a atualização leva o que há na pasta
    expect((await motor.baixarLivros([id], 'substituir')).ok).toBe(true);
    expect([ler('docx'), ler('md')]).toEqual(['DOCX-V2', '# Maior\nv2']);
    est = await motor.estadoLocal();
    expect(est.baixados.find((b) => b.id === id)).toMatchObject({ formatos: ['docx', 'md'], leitorPresente: true, temAusentes: false });
    expect(est.atualizacoes).toEqual([]);
  });

  it('com edição nova, o que sobra igual ao da nuvem não fica pedindo atualização', async () => {
    const { base, motor, publicarV2 } = criarAmbiente();
    await motor.definirPasta(join(base, 'Docs'));
    const id = 'maior-do-que-parece';
    await motor.baixarLivros([id], 'substituir', undefined, { [id]: { formatos: ['md'] } });
    await publicarV2();
    await motor.baixarLivros([id], 'substituir', undefined, { [id]: { formatos: ['txt'] } });
    expect((await motor.estadoLocal()).atualizacoes).toHaveLength(1);
    await motor.excluirArquivos(id, { formatos: ['md'] });
    const est = await motor.estadoLocal();
    expect(est.atualizacoes).toEqual([]);
    expect(est.baixados.find((b) => b.id === id)).toMatchObject({ formatos: ['txt'], temAusentes: false });
  });

  it('o arquivo aberto em outro programa não conta como excluído', async () => {
    const { base, motor, abertos } = criarAmbiente();
    const def = await motor.definirPasta(join(base, 'Docs'));
    await motor.baixarLivros(['aradia']);
    abertos.add('Aradia.docx');

    const r = await motor.excluirArquivos('aradia', { formatos: ['docx', 'txt'] });
    expect(r).toMatchObject({ ok: false, erro: 'em-uso', excluidos: 1 });
    expect(existsSync(join(def.pasta!, 'Aradia', 'Aradia.docx'))).toBe(true);
    expect(r.estado?.baixados.find((b) => b.id === 'aradia')).toMatchObject({ formatos: ['docx', 'md'], temAusentes: false });

    // fechado o programa, sai
    abertos.clear();
    expect(await motor.excluirArquivos('aradia', { formatos: ['docx'] })).toMatchObject({ ok: true, excluidos: 1 });
    expect(existsSync(join(def.pasta!, 'Aradia', 'Aradia.docx'))).toBe(false);
  });
});
