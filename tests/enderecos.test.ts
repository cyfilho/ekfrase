// SPDX-License-Identifier: MPL-2.0
// O padrão de endereços (DEC-P070, docs/ENDERECOS.md): sem # = modo normal; com # = modo jogo.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { PAGINAS_DO_SITE, entradaDoApp, jogo, noApp, paginaDoApp, partesDoEndereco, site, telaNoApp } from '../packages/interface/src/enderecos.ts';
import lugares from '../apps/castelo/src/lugares.json' with { type: 'json' };

describe('o padrão de endereços', () => {
  it('os três pares do modo normal e do modo jogo', () => {
    expect(site.inicio).toBe('/');
    expect(jogo.patio).toBe('/#/patio');
    expect(entradaDoApp('writer')).toBe('/writer/');
    expect(jogo.hall('writer')).toBe('/#/writer');
    expect(noApp('writer')).toBe('/writer/app');
    expect(jogo.sala('writer')).toBe('/#/writer/app');
    expect(noApp('writer', '/ideias/')).toBe('/writer/app/ideias');
    expect(paginaDoApp('writer', 'computador')).toBe('/writer/computador');
  });

  it('lê as partes do caminho de um app', () => {
    expect(partesDoEndereco('writer', '/writer/')).toEqual([]);
    expect(partesDoEndereco('writer', '/writer')).toEqual([]);
    expect(partesDoEndereco('writer', '/writer/app/historia/abc')).toEqual(['app', 'historia', 'abc']);
    expect(partesDoEndereco('writer', '/writerx/app')).toBeNull();
    expect(partesDoEndereco('writer', '/maker/app')).toBeNull();
    expect(telaNoApp('writer', '/writer/app/ideias')).toEqual(['ideias']);
    expect(telaNoApp('writer', '/writer/computador')).toBeNull();
  });

  it('o .htaccess entrega o castelo para as mesmas páginas do site', () => {
    const h = readFileSync(new URL('../publicar/.htaccess', import.meta.url), 'utf8');
    const lista = /RewriteRule \^\(([a-z|]+)\)\(\/\.\*\)\?\$ \/index\.html/.exec(h)?.[1]?.split('|');
    expect(lista?.sort()).toEqual([...PAGINAS_DO_SITE].sort());
  });

  it('nenhum app tem o nome de uma página do site', () => {
    const ids = (lugares as { torres: { id: string }[] }).torres.map((t) => t.id);
    for (const id of ids) expect(PAGINAS_DO_SITE as readonly string[]).not.toContain(id);
  });

  it('nenhum link de app ou do castelo usa o # antigo', () => {
    const textos = JSON.stringify(lugares);
    expect(textos).not.toMatch(/\/[a-z]+\/#\//);
    expect(textos).not.toMatch(/#\/torre\//);
  });
});
