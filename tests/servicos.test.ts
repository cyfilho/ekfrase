// SPDX-License-Identifier: MPL-2.0
/**
 * O que o servidor oferece (X13-4): a lista `servicos` do `conta/eu`, que o app usa para esconder o que falta (`oferece`). Sem a
 * lista é a ponte, que oferece tudo. As rotas de verdade contra a lista: `servidor.test.ts`.
 */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { SERVICOS } from '../sistema/servidor/src/servicos.ts';

const guardado = new Map<string, string>();
let resposta: Record<string, unknown> | null;
const pedidos: string[] = [];

/** Uma página nova: o módulo de novo, com o mesmo armazém. */
async function pagina() {
  vi.resetModules();
  return import('../packages/interface/src/ponte.ts');
}

beforeEach(() => {
  guardado.clear();
  pedidos.length = 0;
  resposta = { ok: true, conta: null, csrf: 'c', servicos: SERVICOS };
  vi.stubGlobal('localStorage', { getItem: (k: string) => guardado.get(k) ?? null, setItem: (k: string, v: string) => void guardado.set(k, v), removeItem: (k: string) => void guardado.delete(k) });
  vi.stubGlobal('addEventListener', () => undefined);
  vi.stubGlobal('fetch', async (rota: string) => {
    pedidos.push(rota);
    if (!resposta) throw new Error('sem rede');
    const r = rota.endsWith('conta/eu') ? resposta : { ok: false, erro: 'rota' };
    return { status: 200, json: async () => r };
  });
});
afterEach(() => vi.unstubAllGlobals());

it('o Servidor Ekfrase diz a lista, e o app avisa quem mostra os botões', async () => {
  const p = await pagina();
  expect(p.oferece('feedback')).toBe(true);
  const mudou = vi.fn();
  p.aoMudarServicos(mudou);
  await p.eu();
  expect(mudou).toHaveBeenCalledTimes(1);
  for (const r of ['conta/eu', 'docs/membros', 'escrita/migracao', 'inventario/item', 'avatar']) expect(p.oferece(r), r).toBe(true);
  for (const r of ['feedback', 'feedback/limite', 'documentos', 'escrita/mudancas', 'escrita', 'equipe', 'visita', 'docsx']) expect(p.oferece(r), r).toBe(false);
  await p.eu(true);
  expect(mudou).toHaveBeenCalledTimes(1);
});

it('sem internet vale a lista da última vez; a ponte, que não diz nada, oferece tudo de novo', async () => {
  await (await pagina()).eu();
  resposta = null;
  const semRede = await pagina();
  expect(semRede.oferece('feedback')).toBe(false);
  await semRede.eu();
  expect(semRede.oferece('feedback')).toBe(false);
  resposta = { ok: true, conta: null };
  const naPonte = await pagina();
  await naPonte.eu();
  expect(naPonte.oferece('feedback')).toBe(true);
  expect(guardado.size).toBe(0);
});

it('lixo no lugar da lista não derruba o app', async () => {
  resposta = { ok: true, conta: null, servicos: ['conta', 7, null, '../x', 'A'] };
  const p = await pagina();
  await p.eu();
  expect([p.oferece('conta/eu'), p.oferece('feedback')]).toEqual([true, false]);
  resposta = { ok: true, conta: null, servicos: 'tudo' };
  await p.eu(true);
  expect(p.oferece('feedback')).toBe(true);
  guardado.set('ekfrase.servicos', '{estragado');
  expect((await pagina()).oferece('feedback')).toBe(true);
});

it('o feedback guardado sem internet fica guardado num servidor que não o recebe', async () => {
  vi.useFakeTimers();
  try {
    const apagar = vi.fn(async () => undefined);
    const fila = { guardar: async () => true, listar: async () => [{ id: 'a', campos: { mensagem: 'oi' }, arquivos: [] }], apagar };
    const p = await pagina();
    // antes de o servidor dizer a lista, o pedido sai e volta `rota`: não apaga
    p.usarFilaDeFeedback(fila);
    await vi.waitFor(() => expect(pedidos.some((r) => r.endsWith('/feedback'))).toBe(true));
    await p.eu();
    pedidos.length = 0;
    expect(await p.enviarGuardados()).toBe(0);
    expect(pedidos).toEqual([]);
    expect(apagar).not.toHaveBeenCalled();
  } finally {
    vi.useRealTimers();
  }
});

it('o fio ao vivo só com um Servidor Ekfrase que diz que o tem (X13-5)', async () => {
  const p = await pagina();
  expect([p.noServidorEkfrase(), p.temOFio()]).toEqual([false, false]);
  await p.eu();
  expect([p.noServidorEkfrase(), p.temOFio()]).toEqual([true, true]);
  // o de antes da X13-5: é um Servidor Ekfrase, sem o fio
  resposta = { ok: true, conta: null, servicos: SERVICOS.filter((s) => s !== 'fio') };
  await p.eu(true);
  expect([p.noServidorEkfrase(), p.temOFio()]).toEqual([true, false]);
  resposta = { ok: true, conta: null };
  await p.eu(true);
  expect([p.noServidorEkfrase(), p.temOFio()]).toEqual([false, false]);
});
