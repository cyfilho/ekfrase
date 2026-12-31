// SPDX-License-Identifier: MPL-2.0

/**
 * O AO VIVO DOS APPS NO DESKTOP (X13-5; `sistema/motor/src/fio.ts`), sem Electron: o processo principal leva os bytes entre a página e
 * o servidor do Desktop sem ler. Aqui, as regras de quem abre, quantos e o que passa; e o fio inteiro, contra um Servidor Ekfrase.
 */
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { novoAparelho } from '@ekfrase/identidade';
import { CODIGOS_DO_FIO, FioCifrado, MENSAGEM_DO_NOISE, type FimDoFio, type Soquete } from '@ekfrase/transporte';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { enderecoDoFio, FiosDosApps, type AvisoDoFio, type QualFio } from '../sistema/motor/src/fio.ts';
import { criarServidor } from '../sistema/servidor/src/index.ts';

const BASE = 'https://escola.exemplo/ekfrase/api/v1/';

/** Um soquete de mentira, com o que chegou nele e os avisos na mão do teste. */
class SoqueteDeTeste implements Soquete {
  readonly mandados: Uint8Array[] = [];
  readonly fechadoCom: number[] = [];
  parados = 0;
  abriu = () => undefined as void;
  chegou = (_b: Uint8Array) => undefined as void;
  fechou = (_c: number) => undefined as void;
  readonly endereco: string;
  constructor(endereco: string) {
    this.endereco = endereco;
  }
  mandar(b: Uint8Array) {
    this.mandados.push(b);
  }
  esperando() {
    return this.parados;
  }
  aoAbrir(f: () => void) {
    this.abriu = f;
  }
  aoChegar(f: (b: Uint8Array) => void) {
    this.chegou = f;
  }
  aoFechar(f: (c: number) => void) {
    this.fechou = f;
  }
  fechar(c: number) {
    this.fechadoCom.push(c);
  }
}

function casa(base: (app: string, qual: QualFio) => string | null = () => BASE) {
  const soquetes: SoqueteDeTeste[] = [];
  const avisos: AvisoDoFio[] = [];
  const fios = new FiosDosApps({
    base,
    abrir: (e) => {
      const s = new SoqueteDeTeste(e);
      soquetes.push(s);
      return s;
    },
  });
  const pedir = (n: unknown, acao: unknown, dado?: unknown, app = 'notas') => fios.pedido(app, (a) => void avisos.push(a), n, acao, dado);
  return { fios, soquetes, avisos, pedir };
}

afterEach(() => void vi.useRealTimers());

describe('o fio que o processo principal leva', () => {
  it('o endereço sai da API do servidor de agora, cifrado quando ela é', () => {
    expect(enderecoDoFio('https://ekfrase.com/api/v1/')).toBe('wss://ekfrase.com/api/v1/fio');
    expect(enderecoDoFio(BASE)).toBe('wss://escola.exemplo/ekfrase/api/v1/fio');
    expect(enderecoDoFio('http://127.0.0.1:4747/api/v1/')).toBe('ws://127.0.0.1:4747/api/v1/fio');
  });

  it('abre, leva os bytes iguais nos dois sentidos e avisa quando fecha', () => {
    const { fios, soquetes, avisos, pedir } = casa();
    pedir(7, 'abrir');
    const [s] = soquetes as [SoqueteDeTeste];
    expect(s.endereco).toBe(enderecoDoFio(BASE));
    s.abriu();
    pedir(7, 'mandar', new Uint8Array([1, 2, 3]));
    s.chegou(new Uint8Array([4, 5]));
    expect(s.mandados).toEqual([new Uint8Array([1, 2, 3])]);
    s.fechou(4401);
    expect(avisos).toEqual([[7, 'abriu'], [7, 'chegou', new Uint8Array([4, 5])], [7, 'fechou', 4401]]);
    expect(fios.quantos()).toBe(0);
    pedir(7, 'mandar', new Uint8Array([9]));
    expect(s.mandados).toHaveLength(1);
  });

  it('a página não escolhe o endereço, e o que não tem a forma certa é ignorado', () => {
    const { fios, soquetes, avisos, pedir } = casa();
    for (const [n, acao, dado] of [['7', 'abrir'], [1.5, 'abrir'], [NaN, 'abrir'], [null, 'abrir'], [7, 'outra'], [7, 'mandar', new Uint8Array(1)], [7, 'fechar', 1000]] as const) pedir(n, acao, dado);
    expect([soquetes.length, avisos.length]).toEqual([0, 0]);
    for (const dado of ['wss://outro.exemplo/fio', 'outro', null, 1, {}]) pedir(7, 'abrir', dado);
    expect(soquetes).toEqual([]);
    pedir(7, 'abrir');
    pedir(7, 'abrir'); // o mesmo número não abre outro
    expect(soquetes.map((s) => s.endereco)).toEqual([enderecoDoFio(BASE)]);
    pedir(7, 'mandar', 'texto');
    pedir(7, 'mandar', [1, 2]);
    pedir(7, 'mandar', new Uint8Array(MENSAGEM_DO_NOISE + 3));
    expect(soquetes[0]!.mandados).toEqual([]);
    pedir(7, 'mandar', new Uint8Array(MENSAGEM_DO_NOISE + 2));
    expect(soquetes[0]!.mandados).toHaveLength(1);
    fios.fecharTudo();
  });

  it('X13-8: a página diz qual dos fios quer, e cada um vai ao servidor dele (o balcão tem outro endereço)', () => {
    const rede = 'http://192.168.0.10:4747/api/v1/';
    const { soquetes, avisos, pedir } = casa((_app, qual) => (qual === 'conta' ? BASE : qual === 'balcao-novo' ? null : rede));
    (['conta', 'rede', 'balcao', 'balcao-novo'] satisfies QualFio[]).forEach((qual, i) => pedir(i, 'abrir', qual));
    expect(soquetes.map((s) => s.endereco)).toEqual([enderecoDoFio(BASE), 'ws://192.168.0.10:4747/api/v1/fio', 'ws://192.168.0.10:4747/api/v1/rede/entrar']);
    expect(avisos).toEqual([[3, 'fechou', CODIGOS_DO_FIO.normal]]); // nenhum servidor foi conferido
  });

  it('uma mensagem maior que a do Noise fecha o fio, sem chegar à página', () => {
    const { soquetes, avisos, pedir } = casa();
    pedir(1, 'abrir');
    soquetes[0]!.chegou(new Uint8Array(MENSAGEM_DO_NOISE + 3));
    expect(soquetes[0]!.fechadoCom).toEqual([CODIGOS_DO_FIO.formato]);
    expect(avisos).toEqual([]);
  });

  it('sem servidor para o app, ou com seis abertos, não abre; os fios de um app não são os do outro', () => {
    const { fios, soquetes, avisos, pedir } = casa((app) => (app === 'maker' ? null : BASE));
    pedir(1, 'abrir', undefined, 'maker');
    expect([soquetes.length, avisos.splice(0)]).toEqual([0, [[1, 'fechou', CODIGOS_DO_FIO.normal]]]);
    for (let n = 1; n <= 7; n++) pedir(n, 'abrir');
    expect([soquetes.length, avisos.splice(0)]).toEqual([6, [[7, 'fechou', CODIGOS_DO_FIO.normal]]]);
    // o mesmo número noutro app é outro fio, e um app não manda nem fecha no do outro
    pedir(9, 'mandar', new Uint8Array(1), 'writer');
    pedir(1, 'fechar', 1000, 'writer');
    pedir(1, 'abrir', undefined, 'writer');
    expect([soquetes.length, fios.quantos(), soquetes[0]!.mandados.length, soquetes[0]!.fechadoCom.length]).toEqual([7, 7, 0, 0]);
    fios.fecharDoApp('notas');
    expect([fios.quantos(), soquetes.map((s) => s.fechadoCom.length)]).toEqual([1, [1, 1, 1, 1, 1, 1, 0]]);
    fios.fecharTudo();
    expect([fios.quantos(), soquetes[6]!.fechadoCom]).toEqual([0, [CODIGOS_DO_FIO.normal]]);
  });

  it('quem fecha é ouvido na hora, com um código que o WebSocket aceita, e nada mais chega dele', () => {
    const { fios, soquetes, avisos, pedir } = casa();
    for (const [n, dado, codigo] of [[1, 4400, 4400], [2, 1006, 1000], [3, 'x', 1000], [4, 5000, 1000]] as const) {
      pedir(n, 'abrir');
      pedir(n, 'fechar', dado);
      const s = soquetes.at(-1)!;
      expect(s.fechadoCom).toEqual([codigo]);
      s.abriu();
      s.chegou(new Uint8Array(1));
      s.fechou(1006);
      expect(avisos.splice(0)).toEqual([[n, 'fechou', codigo]]);
    }
    expect(fios.quantos()).toBe(0);
  });

  it('conta à página o que ainda não saiu, e para de contar quando saiu tudo ou o fio acabou', async () => {
    vi.useFakeTimers();
    const { fios, soquetes, avisos, pedir } = casa();
    pedir(1, 'abrir');
    const s = soquetes[0]!;
    s.parados = 30;
    pedir(1, 'mandar', new Uint8Array(20));
    pedir(1, 'mandar', new Uint8Array(20));
    await vi.advanceTimersByTimeAsync(500);
    s.parados = 0;
    await vi.advanceTimersByTimeAsync(5000);
    expect(avisos.splice(0)).toEqual([[1, 'saindo', 40, 30], [1, 'saindo', 40, 0]]);
    s.parados = 5;
    pedir(1, 'mandar', new Uint8Array(5));
    fios.fecharDoApp('notas');
    await vi.advanceTimersByTimeAsync(5000);
    expect([avisos, vi.getTimerCount()]).toEqual([[], 0]);
  });

  it('o endereço que não abre fecha o fio, sem derrubar o Desktop', () => {
    const avisos: AvisoDoFio[] = [];
    const fios = new FiosDosApps({
      base: () => BASE,
      abrir: () => {
        throw new SyntaxError('não');
      },
    });
    fios.pedido('notas', (a) => void avisos.push(a), 1, 'abrir');
    expect([avisos, fios.quantos()]).toEqual([[[1, 'fechou', CODIGOS_DO_FIO.normal]], 0]);
  });
});

describe('contra um Servidor Ekfrase', () => {
  const pasta = mkdtempSync(join(tmpdir(), 'ekfrase-motor-fio-'));
  afterEach(() => rmSync(pasta, { recursive: true, force: true }));

  it('o aperto de mão passa pelo processo principal, e o aparelho que o servidor não conhece é recusado', async () => {
    const erros: unknown[] = [];
    const s = criarServidor({ arquivo: join(pasta, 'ekfrase.db'), nome: 'Teste', aoErrar: (e) => erros.push(e) });
    const { endereco, porta } = await s.ligar(0);
    const fios = new FiosDosApps({ base: () => `http://${endereco}:${porta}/api/v1/` });
    const passou: Uint8Array[] = [];
    const doServidor: Uint8Array[] = [];
    try {
      const quem = novoAparelho().identidade;
      let ouvir: { [K in 'abriu' | 'chegou' | 'fechou']: (x: never) => void } = { abriu: () => undefined, chegou: () => undefined, fechou: () => undefined };
      const soquete: Soquete = {
        mandar: (b) => {
          passou.push(b);
          fios.pedido('notas', avisar, 1, 'mandar', b);
        },
        esperando: () => 0,
        aoAbrir: (f) => void (ouvir = { ...ouvir, abriu: f }),
        aoChegar: (f) => void (ouvir = { ...ouvir, chegou: f as (x: never) => void }),
        aoFechar: (f) => void (ouvir = { ...ouvir, fechou: f as (x: never) => void }),
        fechar: (c) => fios.pedido('notas', avisar, 1, 'fechar', c),
      };
      const avisar = ([, tipo, dado]: AvisoDoFio) => {
        if (tipo !== 'saindo') ouvir[tipo](dado as never);
      };
      const fio = new FioCifrado({
        soquete,
        comeca: true,
        chave: { segredo: quem.segredos.cifrar, publica: quem.publicas.cifrar },
        apresentar: new Uint8Array(Buffer.from(quem.endereco, 'hex')),
        conferir: (chave) => {
          doServidor.push(chave);
          return { aparelho: 'servidor', pessoa: '' };
        },
        maximo: 1024,
      });
      const fim = new Promise<FimDoFio>((ok) => fio.aoMudar((aberto) => void (aberto || ok(fio.fim()!))));
      fios.pedido('notas', avisar, 1, 'abrir');
      expect(await fim).toBe('recusado');
      expect(doServidor.map((c) => c.length)).toEqual([32]); // o servidor se apresentou: a conversa foi inteira
      expect([fios.quantos(), s.aoVivo()]).toEqual([0, 0]);
      // o endereço do aparelho não aparece em nada do que o processo principal levou
      expect(passou.length).toBeGreaterThan(1);
      expect(Buffer.concat(passou).includes(Buffer.from(quem.endereco, 'hex'))).toBe(false);
    } finally {
      fios.fecharTudo();
      await s.desligar();
    }
    expect(erros).toEqual([]);
  });
});
