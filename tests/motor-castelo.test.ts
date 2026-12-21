// SPDX-License-Identifier: MPL-2.0

/**
 * O CASTELO NO MOTOR desktop (X12-3): o que o processo principal aceita do castelo (`sistema/motor/src/castelo.ts` e o
 * `caminhoNoApp` do `enderecos.ts`) e o que o castelo faz com a lista (`apps/castelo/src/motor.tsx`). Sem Electron: o
 * roteiro no Electron de verdade é o `npm run motor:roteiro`.
 */
import { describe, expect, it } from 'vitest';
import { appDoEndereco, lerLista, ponteDoMotor } from '../apps/castelo/src/motor';
import { CANAIS, CASA, ehDoCastelo, resultadoParaOCastelo } from '../sistema/motor/src/castelo.ts';
import { caminhoNoApp } from '../sistema/motor/src/enderecos.ts';
import { arquivoDosArgumentos } from '../sistema/motor/src/arquivo-do-sistema.ts';

describe('o Motor: o que o castelo pode pedir', () => {
  it('só o castelo é a casa, e os canais têm nome fixo', () => {
    expect(CASA).toBe('castelo');
    expect(Object.values(CANAIS).every((c) => c.startsWith('motor:'))).toBe(true);
    expect(ehDoCastelo('app://castelo/')).toBe(true);
    expect(ehDoCastelo('app://castelo/apps?x=1#y')).toBe(true);
    for (const fora of ['app://notas/notas/', 'app://castelo.notas/', 'https://castelo/', 'file:///castelo/', 'lixo', '']) expect(ehDoCastelo(fora), fora).toBe(false);
  });

  it('abrir um app: só uma tela dentro do próprio app', () => {
    expect(caminhoNoApp('notas')).toBe('/notas/');
    expect(caminhoNoApp('notas', '')).toBe('/notas/');
    expect(caminhoNoApp('notas', '/notas/app')).toBe('/notas/app');
    expect(caminhoNoApp('writer', '/writer/app/ideias?ideia=a%20b#x')).toBe('/writer/app/ideias?ideia=a%20b#x');
    expect(caminhoNoApp('notas', '/notas')).toBe('/notas');
    for (const ruim of ['//evil/notas/', '/writer/app', '/notas/../writer/', '/notas/..%2f..%2fwriter', 'app://evil/notas/', 'https://ekfrase.com/notas/', 'notas/app', '/notas\\..\\x', '/notas/\u0000', 'x'.repeat(3000), 42, {}, ['/notas/']]) {
      const r = caminhoNoApp('notas', ruim);
      // o `..%2f` fica codificado (não sai do app): o servidor de arquivos devolve 404; o resto é recusado
      if (r !== null) expect(r.startsWith('/notas/'), String(ruim)).toBe(true);
      else expect(r).toBeNull();
    }
    expect(caminhoNoApp('notas', '/notas/../writer/')).toBeNull();
    expect(caminhoNoApp('notas', '//evil/notas/')).toBeNull();
    expect(caminhoNoApp('../x', '/x/')).toBeNull();
  });

  it('o resultado de instalar chega ao castelo sem detalhe nem caminho', () => {
    expect(resultadoParaOCastelo({ ok: true, app: { id: 'notas', versao: '0.1.0', anterior: null, manifesto: {} as never, pendente: false, naoTentar: [] } })).toEqual({ ok: true });
    expect(resultadoParaOCastelo({ ok: false, motivo: 'pacote-mexido' })).toEqual({ ok: false, motivo: 'conferencia' });
    expect(resultadoParaOCastelo({ ok: false, motivo: 'catalogo', detalhe: 'lacre' })).toEqual({ ok: false, motivo: 'conferencia' });
    expect(resultadoParaOCastelo({ ok: false, motivo: 'pacote', detalhe: 'caminho' })).toEqual({ ok: false, motivo: 'conferencia' });
    expect(resultadoParaOCastelo({ ok: false, motivo: 'manifesto-diferente' })).toEqual({ ok: false, motivo: 'conferencia' });
    expect(resultadoParaOCastelo({ ok: false, motivo: 'sem-arquivo' })).toEqual({ ok: false, motivo: 'sem-pacote' });
    expect(resultadoParaOCastelo({ ok: false, motivo: 'sem-catalogo' })).toEqual({ ok: false, motivo: 'sem-pacote' });
    expect(resultadoParaOCastelo({ ok: false, motivo: 'disco' })).toEqual({ ok: false, motivo: 'disco' });
    expect(resultadoParaOCastelo({ ok: false, motivo: 'nada-novo' })).toEqual({ ok: false, motivo: 'nada-novo' });
  });
});

describe('o castelo: no site nada liga; no Motor, os links dos apps vão ao Motor', () => {
  const ids = new Set(['notas', 'writer', 'maker']);
  const aqui = 'app://castelo/apps';

  it('sem a ponte do preload (o site), nada', () => {
    expect(ponteDoMotor()).toBeNull();
    (globalThis as { ekfraseMotor?: unknown }).ekfraseMotor = { apps: 1 };
    expect(ponteDoMotor()).toBeNull();
    delete (globalThis as { ekfraseMotor?: unknown }).ekfraseMotor;
  });

  it('a entrada do app vira o app; a tela fica', () => {
    expect(appDoEndereco('/notas/', ids, aqui)).toEqual({ id: 'notas', caminho: '/notas/app' });
    expect(appDoEndereco('/notas', ids, aqui)).toEqual({ id: 'notas', caminho: '/notas/app' });
    expect(appDoEndereco('/writer/app/ideias?ideia=x', ids, aqui)).toEqual({ id: 'writer', caminho: '/writer/app/ideias?ideia=x' });
    expect(appDoEndereco('app://castelo/maker/computador', ids, aqui)).toEqual({ id: 'maker', caminho: '/maker/computador' });
  });

  it('páginas do castelo, outros sites e apps desconhecidos não são links de app', () => {
    for (const nao of ['/', '/apps', '/conta', '/#/patio', '/sobre', '/castelo/', '/assets/x.png', '/aldeia/', 'https://ekfrase.com/notas/', 'app://notas/notas/', 'https://github.com/cyfilho/ekfrase']) {
      expect(appDoEndereco(nao, ids, aqui), nao).toBeNull();
    }
  });

  it('a lista do Motor é conferida: o que não tem a forma certa fica de fora', () => {
    expect(lerLista(null)).toEqual({ instalados: [], oferecidos: [], apps: [] });
    expect(
      lerLista({
        instalados: [{ id: 'castelo', versao: '0.1.0', nome: 'x', donoDe: [] }, { id: '../x', versao: '0.1.0' }, { id: 'notas' }],
        oferecidos: [{ id: 'notas', versao: '0.2.0', naPasta: true }, { id: 'writer', versao: '1.0.0', naPasta: 'sim' }, 'lixo'],
        // D2b: a tela dos apps
        apps: [
          { id: 'castelo', versao: '0.1.0', tamanho: 1000, oferta: null, casa: true, caminho: 'C:/x' },
          { id: 'notas', versao: null, tamanho: -5, oferta: '0.2.0', casa: 'sim' },
          { id: 'writer', versao: 'nova', tamanho: 1, oferta: null, casa: false },
          { id: '../x', versao: null, tamanho: 1, oferta: '0.1.0', casa: false },
          'lixo',
        ],
      }),
    ).toEqual({
      instalados: [{ id: 'castelo', versao: '0.1.0' }],
      oferecidos: [{ id: 'notas', versao: '0.2.0', naPasta: true }],
      apps: [
        { id: 'castelo', versao: '0.1.0', tamanho: 1000, oferta: null, casa: true },
        { id: 'notas', versao: null, tamanho: null, oferta: '0.2.0', casa: false },
      ],
    });
  });
});

describe('o .ekfr do duplo clique (D2c): o argumento que o sistema passa ao Motor', () => {
  it('acha o caminho absoluto de um arquivo do Ekfrase, o último se houver dois', () => {
    expect(arquivoDosArgumentos(['C:\\Program Files\\Ekfrase\\Ekfrase.exe', 'C:\\Users\\a\\Minha história.ekfr'], 'win32')).toBe('C:\\Users\\a\\Minha história.ekfr');
    expect(arquivoDosArgumentos(['ekfrase', '/home/a/x.EKFR', '/home/a/y.ekfrase'], 'linux')).toBe('/home/a/y.ekfrase');
    // o electron do desenvolvimento: o script antes do arquivo
    expect(arquivoDosArgumentos(['electron', '/motor', '/tmp/a.ekfr'], 'linux')).toBe('/tmp/a.ekfr');
    // uma pasta compartilhada da rede é um arquivo comum
    expect(arquivoDosArgumentos(['e', '\\\\servidor\\pasta\\a.ekfr'], 'win32')).toBe('\\\\servidor\\pasta\\a.ekfr');
  });
  it('recusa opções, caminhos relativos, outras extensões e os caminhos de aparelho do Windows', () => {
    expect(arquivoDosArgumentos(['e'], 'win32')).toBeNull();
    expect(arquivoDosArgumentos(['C:\\a\\Ekfrase.exe'], 'win32')).toBeNull();
    expect(arquivoDosArgumentos(['e', '--abrir=C:\\a.ekfr'], 'win32')).toBeNull();
    expect(arquivoDosArgumentos(['e', 'a.ekfr'], 'win32')).toBeNull();
    expect(arquivoDosArgumentos(['e', 'C:\\a.ekfr.exe'], 'win32')).toBeNull();
    expect(arquivoDosArgumentos(['e', '\\\\.\\PhysicalDrive0\\a.ekfr'], 'win32')).toBeNull();
    expect(arquivoDosArgumentos(['e', '\\\\?\\C:\\a.ekfr'], 'win32')).toBeNull();
    expect(arquivoDosArgumentos(['e', 'C:\\a\0.ekfr'], 'win32')).toBeNull();
    expect(arquivoDosArgumentos(['e', 42, null], 'linux')).toBeNull();
    expect(arquivoDosArgumentos(['e', 'C:\\a.ekfr'], 'linux')).toBeNull();
  });
  it('o castelo tem os canais do recado', () => {
    expect(CANAIS.recadoDoArquivo).toBe('motor:recado-do-arquivo');
    expect(CANAIS.haRecado).toBe('motor:ha-recado');
  });
});
