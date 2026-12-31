// SPDX-License-Identifier: MPL-2.0

/**
 * A CONTA LEMBRADA NO COMPUTADOR (X13-8; `packages/interface/src/ponte.ts` e `aparelho.ts`): o app do Desktop abre com a conta da última vez
 * quando o servidor não responde, para seguir em dia pelo servidor da rede. No site isso não existe.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { gravarAparelho, lembrarEstadoDasChaves, manterConta, usarArmazem } from '../packages/interface/src/aparelho.ts';

const PESSOA = 'ab'.repeat(16);
const NUVEM = 'https://ekfrase.com/api/v1';
const ANA = { id: 7, nome: 'Ana', email: 'ana@exemplo.local', papeis: [], organizacoes: [], equipe: false };

/** O que o servidor responde ao `conta/eu`; `null` = ele não responde. */
let resposta: object | null;
/** Uma página que acaba de abrir, com o que o aparelho já guardava. */
async function pagina(base: string | null = NUVEM) {
  vi.resetModules();
  const { usarArmazem: usar } = await import('../packages/interface/src/aparelho.ts');
  usar(guarda);
  const servidor = await import('../packages/interface/src/servidor-de-agora.ts');
  servidor.definirServidorDeAgora(async () => (base === null ? null : { base, padrao: true }));
  return import('../packages/interface/src/ponte.ts');
}
let tudo: Map<string, string>;
const guarda = { getItem: (k: string) => tudo.get(k) ?? null, setItem: (k: string, v: string) => void tudo.set(k, v), removeItem: (k: string) => void tudo.delete(k) };

beforeEach(() => {
  tudo = new Map();
  usarArmazem(guarda);
  gravarAparelho(PESSOA, { v: 1, semente: 'x'.repeat(43), certificado: {}, guardado: null, caixas: { 1: 'x'.repeat(43) } });
  lembrarEstadoDasChaves(7, { pessoa: { endereco: PESSOA }, trancado: false });
  resposta = { ok: true, conta: ANA };
  vi.stubGlobal('fetch', async () => {
    if (!resposta) throw new TypeError('sem rede');
    return Response.json(resposta);
  });
});
afterEach(() => {
  usarArmazem(null);
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('a conta lembrada no computador', () => {
  it('sem o servidor, o app abre com a conta da última vez, e pergunta de novo até ele responder', async () => {
    await (await pagina()).eu();
    resposta = null;
    vi.useFakeTimers();
    const p = await pagina();
    expect(await p.eu()).toMatchObject({ conta: { id: 7, nome: 'Ana', equipe: false }, erro: 'rede' });
    const mudou = vi.fn();
    p.aoMudarConta(mudou);
    await vi.advanceTimersByTimeAsync(31_000);
    expect(mudou).not.toHaveBeenCalled(); // segue sem resposta: as telas não piscam
    resposta = { ok: true, conta: ANA };
    await vi.advanceTimersByTimeAsync(31_000);
    expect(p.contaAtual()).toEqual({ carregando: false, conta: ANA });
    await vi.advanceTimersByTimeAsync(120_000);
    expect(mudou).toHaveBeenCalledTimes(1);
  });

  it('se o servidor diz que ninguém entrou, a conta deixa de ser lembrada', async () => {
    await (await pagina()).eu();
    resposta = { ok: true, conta: null };
    expect(await (await pagina()).eu()).toMatchObject({ conta: null });
    resposta = null;
    expect(await (await pagina()).eu()).toEqual({ carregando: false, conta: null, erro: 'rede' });
  });

  it('só vale no servidor dela, com as chaves aqui, e nunca no site', async () => {
    await (await pagina()).eu();
    resposta = null;
    expect(await (await pagina('https://outro.exemplo/api/v1')).eu()).toMatchObject({ conta: null });
    expect(await (await pagina('')).eu()).toMatchObject({ conta: null });
    expect(await (await pagina(null)).eu()).toMatchObject({ conta: null });
    tudo.delete(`ekfrase.aparelho.${PESSOA}`);
    expect(await (await pagina()).eu()).toMatchObject({ conta: null });
    resposta = { ok: true, conta: ANA };
    tudo.clear();
    await (await pagina(null)).eu();
    expect([...tudo.keys()].filter((k) => k.includes('conta-lembrada'))).toEqual([]);
  });

  it('quem tirou o "manter conectado" não fica lembrado, e a próxima entrada decide de novo', async () => {
    manterConta(false);
    await (await pagina()).eu();
    resposta = null;
    expect(await (await pagina()).eu()).toMatchObject({ conta: null });
    manterConta(true);
    resposta = { ok: true, conta: ANA };
    await (await pagina()).eu();
    resposta = null;
    expect(await (await pagina()).eu()).toMatchObject({ conta: { id: 7 } });
  });

  it('sair apaga a lembrança', async () => {
    const p = await pagina();
    await p.eu();
    await p.sair();
    expect([...tudo.keys()].filter((k) => k.includes('conta-lembrada'))).toEqual([]);
  });
});
