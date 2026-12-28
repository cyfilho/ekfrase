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
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  BibliotecaNoMotor,
  NOME_PASTA_BIBLIOTECA,
  caminhoAcervoSeguro,
  caminhoLegivelSeguro,
  resolverPastaBiblioteca,
  type LivroCatalogoMotor,
} from '../sistema/motor/src/biblioteca-dados.ts';

const sha = (b: Uint8Array) => createHash('sha256').update(b).digest('hex');
const utf8 = (s: string) => new TextEncoder().encode(s);

function montarLivro(id: string, titulo: string, conteudoMd: string, conteudoTxt: string): { livro: LivroCatalogoMotor; arquivos: Record<string, Uint8Array> } {
  const mdBytes = utf8(conteudoMd);
  const txtBytes = utf8(conteudoTxt);
  const jsonBytes = utf8(JSON.stringify({ sumario: ['Capítulo 1'] }));
  const capBytes = utf8(JSON.stringify({ titulo: 'Capítulo 1', html: `<p>${conteudoTxt}</p>` }));

  const arquivos: Record<string, Uint8Array> = {
    [`${id}/${id}.md`]: mdBytes,
    [`${id}/${id}.txt`]: txtBytes,
    [`${id}/livro.json`]: jsonBytes,
    [`${id}/01.json`]: capBytes,
  };

  const pacoteOffline = [
    { caminho: `${id}/${id}.md`, bytes: mdBytes.length, sha256: sha(mdBytes), salvarComo: `${titulo}.md` },
    { caminho: `${id}/${id}.txt`, bytes: txtBytes.length, sha256: sha(txtBytes), salvarComo: `${titulo}.txt` },
    { caminho: `${id}/livro.json`, bytes: jsonBytes.length, sha256: sha(jsonBytes) },
    { caminho: `${id}/01.json`, bytes: capBytes.length, sha256: sha(capBytes) },
  ];

  const versaoHash = sha(utf8(pacoteOffline.map((a) => `${a.caminho}:${a.sha256}`).join('\n')));

  const livro: LivroCatalogoMotor = {
    id,
    titulo,
    arquivos: { md: `${id}/${id}.md`, txt: `${id}/${id}.txt` },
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

    const motor = new BibliotecaNoMotor({
      arquivoConfig: join(base, 'userData', 'motor', 'biblioteca.json'),
      catalogoEmbutido: () => embutido,
      buscarNaNuvem: async (rel) => nuvem[rel] ?? null,
    });

    return { base, nuvem, motor, l1, l2 };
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
  });
});
