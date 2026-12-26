// SPDX-License-Identifier: MPL-2.0
/**
 * O fio cifrado (X13-5; `docs/protocolo/transporte/README.md` §4.1) entre dois lados na memória: quem abre, quem não passa do
 * aperto de mão e o que acontece quando alguém mexe no caminho. O servidor de verdade é o `servidor-aovivo.test.ts`.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CODIGOS_DO_FIO, escreverRecado, ESPACOS_OUVIDOS, FioCifrado, lerRecado, novoParX25519, type OpcoesDoFio, type OutroLado, type Recado } from '@ekfrase/transporte';
import { soquetesNaMemoria, type SoqueteNaMemoria } from './apoio-fio.ts';

const daqui = (n: number) => new Uint8Array(16).fill(n);
const hex = (b: Uint8Array) => Buffer.from(b).toString('hex');
const esvaziar = () => new Promise<void>((ok) => setTimeout(ok, 0));

const abertos: FioCifrado[] = [];
afterEach(() => {
  for (const f of abertos.splice(0)) f.fechar();
  vi.useRealTimers();
});

const doApp = novoParX25519();
const doServidor = novoParX25519();
const ANA: OutroLado = { aparelho: hex(daqui(7)), pessoa: 'ana' };

interface Lado {
  readonly fio: FioCifrado;
  readonly s: SoqueteNaMemoria;
  readonly chegou: Uint8Array[];
  readonly mudou: boolean[];
}

/** O app começa e o servidor responde, cada um com a sua conferência. */
function ligar(o: { app?: Partial<OpcoesDoFio>; servidor?: Partial<OpcoesDoFio>; antes?: (a: SoqueteNaMemoria, b: SoqueteNaMemoria) => void } = {}): { app: Lado; servidor: Lado } {
  const [a, b] = soquetesNaMemoria();
  o.antes?.(a, b);
  const lado = (s: SoqueteNaMemoria, opcoes: OpcoesDoFio): Lado => {
    const l: Lado = { fio: new FioCifrado(opcoes), s, chegou: [], mudou: [] };
    l.fio.aoChegar((x) => l.chegou.push(x));
    l.fio.aoMudar((x) => l.mudou.push(x));
    abertos.push(l.fio);
    return l;
  };
  const app = lado(a, { soquete: a, comeca: true, chave: doApp, apresentar: daqui(7), conferir: () => ({ aparelho: 'servidor', pessoa: '' }), maximo: 1 << 20, ...o.app });
  const servidor = lado(b, {
    soquete: b,
    comeca: false,
    chave: doServidor,
    conferir: (chave, apresentou) => (hex(chave) === hex(doApp.publica) && hex(apresentou) === ANA.aparelho ? ANA : null),
    maximo: 1 << 20,
    ...o.servidor,
  });
  b.abrir();
  a.abrir();
  return { app, servidor };
}

describe('o fio cifrado', () => {
  it.each(['XX', 'IK'] as const)('abre com o %s, e cada lado sabe com quem fala', async (padrao) => {
    const { app, servidor } = ligar(padrao === 'IK' ? { app: { doOutro: doServidor.publica } } : {});
    expect([app.fio.aberto(), app.fio.outro(), app.fio.chaveDoOutro()]).toEqual([false, null, null]);
    await esvaziar();
    expect([app.fio.padrao(), servidor.fio.padrao()]).toEqual([padrao, padrao]);
    expect([app.mudou, servidor.mudou]).toEqual([[true], [true]]);
    expect(servidor.fio.outro()).toEqual(ANA);
    expect(hex(servidor.fio.chaveDoOutro()!)).toBe(hex(doApp.publica));
    expect(hex(app.fio.chaveDoOutro()!)).toBe(hex(doServidor.publica));
    app.fio.mandar(new Uint8Array([1, 2, 3]));
    servidor.fio.mandar(new Uint8Array([4]));
    await esvaziar();
    // a vazia do "estou aqui" não chega a quem usa
    expect([servidor.chegou, app.chegou]).toEqual([[new Uint8Array([1, 2, 3])], [new Uint8Array([4])]]);
  });

  it('quem olha o caminho não vê o aparelho, a chave dele nem o que passa', async () => {
    for (const app of [{}, { doOutro: doServidor.publica }]) {
      const l = ligar({ app });
      await esvaziar();
      l.app.fio.mandar(new TextEncoder().encode('era uma vez um castelo'));
      await esvaziar();
      const tudo = [...l.app.s.passou, ...l.servidor.s.passou].map(hex).join('|');
      for (const segredo of [ANA.aparelho, hex(doApp.publica), hex(doServidor.publica), hex(new TextEncoder().encode('castelo'))]) expect(tudo).not.toContain(segredo);
    }
  });

  it('uma mensagem maior que as do Noise vai em partes e chega inteira, na ordem', async () => {
    const { app, servidor } = ligar();
    await esvaziar();
    const grande = new Uint8Array(200_000).map((_, i) => (i * 31) & 255);
    for (const n of [65_518, 65_519, 200_000]) app.fio.mandar(grande.subarray(0, n));
    app.fio.mandar(new Uint8Array([9]));
    await esvaziar();
    expect(servidor.chegou.map((b) => b.length)).toEqual([65_518, 65_519, 200_000, 1]);
    expect(Buffer.compare(servidor.chegou[2]!, grande)).toBe(0);
    expect(app.s.passou.every((b) => b.length <= 65_535)).toBe(true);
  });

  it('a mensagem que passa do teto fecha o fio antes de se juntar na memória', async () => {
    const { app, servidor } = ligar({ servidor: { maximo: 100_000 } });
    await esvaziar();
    app.fio.mandar(new Uint8Array(100_001));
    await esvaziar();
    expect([servidor.fio.fim(), app.fio.fim(), servidor.chegou]).toEqual(['formato', 'formato', []]);
  });

  it('o aparelho que quem responde não conhece não passa do aperto de mão', async () => {
    const outra = novoParX25519();
    const casos: Partial<OpcoesDoFio>[] = [
      { chave: outra }, // a chave de outro com o endereço da Ana
      { apresentar: daqui(8) }, // a chave certa com outro endereço
      { chave: outra, doOutro: doServidor.publica },
      { apresentar: daqui(8), doOutro: doServidor.publica },
    ];
    for (const app of casos) {
      const l = ligar({ app });
      l.app.fio.mandar(new Uint8Array([1]));
      await esvaziar();
      // (`[false]`: nenhum dos dois lados chegou a se dar por aberto)
      expect([l.servidor.fio.fim(), l.servidor.s.codigo, l.app.fio.fim(), l.servidor.chegou, l.servidor.mudou, l.app.mudou]).toEqual(['desconhecido', CODIGOS_DO_FIO.recusado, 'recusado', [], [false], [false]]);
      expect(l.servidor.fio.outro()).toBeNull();
    }
  });

  it('no XX, quem começa confere o servidor antes de mostrar a própria chave', async () => {
    const { app, servidor } = ligar({ app: { conferir: () => null } });
    await esvaziar();
    expect([app.fio.fim(), app.s.passou.length, servidor.mudou]).toEqual(['desconhecido', 1, [false]]);
  });

  it('com a chave errada do servidor, o IK não abre', async () => {
    const { app, servidor } = ligar({ app: { doOutro: novoParX25519().publica } });
    await esvaziar();
    expect([servidor.fio.fim(), app.fio.fim(), app.mudou]).toEqual(['formato', 'formato', [false]]);
  });

  it('a primeira mensagem do IK mandada de novo por outra pessoa não abre o fio', async () => {
    const { app } = ligar({ app: { doOutro: doServidor.publica } });
    await esvaziar();
    const copia = app.s.passou[0]!;
    const [a, b] = soquetesNaMemoria();
    const conferiu = vi.fn(() => ANA);
    const s = new FioCifrado({ soquete: b, comeca: false, chave: doServidor, conferir: conferiu, maximo: 1000 });
    abertos.push(s);
    const chegou = vi.fn();
    s.aoChegar(chegou);
    a.mandar(copia);
    await esvaziar();
    // o servidor respondeu, mas não dá o fio por aberto: quem repetiu não tem as chaves para seguir
    expect([conferiu.mock.calls.length, b.passou.length, s.aberto(), s.outro()]).toEqual([1, 1, false, null]);
    a.mandar(app.s.passou[1]!); // nem a mensagem seguinte da conversa de verdade serve
    await esvaziar();
    expect([s.aberto(), s.fim(), chegou.mock.calls.length]).toEqual([false, 'formato', 0]);
  });

  it('mexer num byte, repetir ou sumir com uma mensagem derruba o fio', async () => {
    const mexer = (b: Uint8Array) => {
      b[b.length >> 1]! ^= 1;
      return [b];
    };
    // (o que some só se percebe na mensagem seguinte)
    for (const [nome, noCaminho] of [['mexer', mexer], ['repetir', (b: Uint8Array) => [b, b]], ['sumir', () => []]] as const) {
      const { app, servidor } = ligar();
      await esvaziar();
      app.fio.mandar(new Uint8Array([1]));
      app.s.noCaminho = noCaminho;
      app.fio.mandar(new Uint8Array([2]));
      app.s.noCaminho = (b) => [b];
      app.fio.mandar(new Uint8Array([3]));
      await esvaziar();
      expect([nome, servidor.fio.fim(), servidor.chegou.map((b) => b[0])]).toEqual([nome, 'formato', nome === 'repetir' ? [1, 2] : [1]]);
    }
  });

  it('trocar a versão ou o padrão no caminho não abre', async () => {
    for (const [i, v] of [[0, 2], [1, 2], [1, 9]] as const) {
      const { servidor } = ligar({
        antes: (a) => {
          a.noCaminho = (b) => {
            b[i] = v;
            return [b];
          };
        },
      });
      await esvaziar();
      expect([servidor.fio.fim(), servidor.fio.aberto()]).toEqual(['formato', false]);
    }
  });

  it('lixo no lugar do aperto de mão fecha, sem erro solto', async () => {
    for (const lixo of [new Uint8Array(0), new Uint8Array([1]), new Uint8Array([1, 1]), new Uint8Array(1025).fill(1), new Uint8Array(98).fill(2)]) {
      const [a, b] = soquetesNaMemoria();
      const s = new FioCifrado({ soquete: b, comeca: false, chave: doServidor, conferir: () => ANA, maximo: 1000 });
      a.mandar(lixo);
      await esvaziar();
      expect(s.fim()).toBe('formato');
    }
  });

  it('quem não termina o aperto de mão e quem se cala saem; quem está parado diz que está aqui', async () => {
    vi.useFakeTimers();
    const [, b] = soquetesNaMemoria();
    const mudo = new FioCifrado({ soquete: b, comeca: false, chave: doServidor, conferir: () => ANA, maximo: 1000 });
    const { app, servidor } = ligar();
    await vi.advanceTimersByTimeAsync(9_000);
    expect([mudo.fim(), app.fio.aberto()]).toEqual([null, true]);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(mudo.fim()).toBe('demorou');
    await vi.advanceTimersByTimeAsync(600_000);
    expect([app.fio.aberto(), servidor.fio.aberto(), app.chegou, servidor.chegou]).toEqual([true, true, [], []]);
    // o caminho some calado, como quando o computador dorme
    app.s.noCaminho = () => [];
    servidor.s.noCaminho = () => [];
    await vi.advanceTimersByTimeAsync(80_000);
    expect([app.fio.fim(), servidor.fio.fim()]).toEqual(['demorou', 'demorou']);
  });

  it('depois de fechado, nada sai e ninguém é avisado de novo', async () => {
    const { app, servidor } = ligar();
    await esvaziar();
    servidor.fio.fechar('recusado');
    const antes = servidor.s.passou.length;
    servidor.fio.mandar(new Uint8Array([1]));
    servidor.fio.fechar();
    await esvaziar();
    expect([servidor.s.passou.length, servidor.mudou, app.mudou, app.fio.fim()]).toEqual([antes, [true, false], [true, false], 'recusado']);
  });

  it('um erro de quem ouve não derruba o fio', async () => {
    const { app, servidor } = ligar();
    await esvaziar();
    const receber = servidor.s.receber.bind(servidor.s);
    const erros: unknown[] = [];
    servidor.s.receber = (b) => {
      try {
        receber(b);
      } catch (e) {
        erros.push(e);
      }
    };
    const tirar = servidor.fio.aoChegar(() => {
      throw new Error('de quem ouve');
    });
    app.fio.mandar(new Uint8Array([1]));
    await esvaziar();
    tirar();
    app.fio.mandar(new Uint8Array([2]));
    await esvaziar();
    expect([erros.length, servidor.fio.aberto(), servidor.chegou.map((b) => b[0])]).toEqual([1, true, [1, 2]]);
  });
});

describe('os recados', () => {
  it('vão e voltam iguais', () => {
    const recados: Recado[] = [
      { tipo: 'pedido', n: 1, metodo: 'GET', rota: 'docs/mudancas?espaco=abc&desde=0' },
      { tipo: 'pedido', n: 2, metodo: 'POST', rota: 'docs/enviar', corpo: { espaco: 'abc', envelopes: ['é'] } },
      { tipo: 'resposta', n: 2, status: 403, corpo: { ok: false, erro: 'papel' } },
      { tipo: 'ouvir', espacos: ['abc', 'd_-'] },
      { tipo: 'mudou', espaco: 'abc' },
      { tipo: 'presenca', espaco: 'abc', b: 'AAAA' },
    ];
    for (const r of recados) expect(lerRecado(escreverRecado(r))).toEqual(r);
  });

  it('o estragado e o de tipo que não se conhece viram `null`', () => {
    const cru = (tipo: number, t: string) => new Uint8Array([tipo, ...new TextEncoder().encode(t)]);
    const ruins = [
      new Uint8Array(0),
      cru(1, ''),
      cru(1, '{'),
      cru(1, '[]'),
      cru(1, 'null'),
      cru(1, '{"n":-1,"metodo":"GET","rota":"x"}'),
      cru(1, '{"n":1,"metodo":"PUT","rota":"x"}'),
      cru(1, '{"n":1,"metodo":"GET"}'),
      cru(2, '{"n":1,"status":200}'),
      cru(2, '{"n":1,"status":200,"corpo":[]}'),
      cru(3, '{"espacos":["a b"]}'),
      cru(3, JSON.stringify({ espacos: Array.from({ length: ESPACOS_OUVIDOS + 1 }, (_, i) => `e${i}`) })),
      cru(4, '{"espaco":""}'),
      cru(5, '{"espaco":"a","b":7}'),
      cru(9, '{"n":1}'),
      new Uint8Array([4, 0xff, 0xfe]),
    ];
    for (const b of ruins) expect(lerRecado(b)).toBeNull();
  });
});
