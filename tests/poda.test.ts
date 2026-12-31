// SPDX-License-Identifier: MPL-2.0

/**
 * A PODA sem servidor (X13-7; `docs/protocolo/envelopes/README.md` §3.1): o que sobra depois que cada aparelho tira da própria cadeia o
 * que a base dele cobre tem de bastar para todo mundo, também para quem ficou meses sem internet. As rotas são da
 * `tests/bateria-documentos.ts`.
 */
import { afterAll, describe, expect, it } from 'vitest';
import { apresentarAparelho, Chaveiro, novaChaveDeDocumento, novaPessoa, novoAparelho, revogarAparelho, type Identidade } from '../packages/identidade/src/index.ts';
import { ArmazemMemoria, Documento, lerEnvelope, podaDe, PorteiroSimples, Y, type Armazem, type Registro } from '../packages/sincronia/src/index.ts';

const ana = novaPessoa().identidade;
const bia = novaPessoa().identidade;
const caio = novaPessoa().identidade;
const AP = { pc: novoAparelho().identidade, cel: novoAparelho().identidade, bia: novoAparelho().identidade, caio: novoAparelho().identidade };
const CERTS = [apresentarAparelho(ana, AP.pc, 'PC'), apresentarAparelho(ana, AP.cel, 'Celular'), apresentarAparelho(bia, AP.bia, 'Bia'), apresentarAparelho(caio, AP.caio, 'Caio')];

function porteiro(): PorteiroSimples {
  const p = new PorteiroSimples();
  for (const c of CERTS) p.apresentar(c);
  p.definirPapel(ana.endereco, 'dono');
  p.definirPapel(bia.endereco, 'escritor');
  p.definirPapel(caio.endereco, 'leitor');
  return p;
}

let numero = 0;
function novoDoc() {
  const id = `019a0000-0000-7000-9000-${String(++numero).padStart(12, '0')}`;
  const chave = novaChaveDeDocumento(id);
  const abertos: Documento[] = [];
  docs.push(abertos);
  return async (identidade: Identidade, armazem: Armazem = new ArmazemMemoria(), p = porteiro()): Promise<Documento> => {
    const chaveiro = new Chaveiro(id);
    chaveiro.guardar(chave);
    const d = await Documento.abrir({ id, tipo: 'nota', armazem, identidade, chaveiro, porteiro: p, agrupar: 60_000 });
    abertos.push(d);
    return d;
  };
}
const docs: Documento[][] = [];
afterAll(async () => {
  for (const d of docs.flat()) await d.fechar().catch(() => undefined);
});

const texto = (d: Documento) => d.y.getText('t').toString();
async function escrever(d: Documento, o: string, onde = Infinity): Promise<void> {
  d.mudar((y) => y.getText('t').insert(Math.min(onde, y.getText('t').length), o));
  await d.descarregar();
}
const recusas = async (d: Documento, envelopes: readonly Uint8Array[]) => (await d.receber(envelopes)).filter((r) => r.r === 'recusado');

/** Um servidor de mentira: guarda tudo, uma base por aparelho, e poda o que cada aparelho pede. */
class Servidor {
  #linhas: Uint8Array[] = [];
  async subir(d: Documento, eu: Identidade, podar = true): Promise<void> {
    const ids = new Set(this.#linhas.map((b) => lerEnvelope(b)!.id));
    const meus = (await d.envelopes()).filter((b) => lerEnvelope(b)!.aparelho === eu.endereco);
    this.#linhas.push(...meus.filter((b) => !ids.has(lerEnvelope(b)!.id)));
    const base = meus.map((b) => lerEnvelope(b)!).filter((e) => e.tipo === 'base').at(-1);
    this.#linhas = this.#linhas.filter((b) => {
      const e = lerEnvelope(b)!;
      return e.aparelho !== eu.endereco || !base || (e.tipo === 'base' ? e.id === base.id : !podar || e.seq > base.seq);
    });
  }
  tudo = () => [...this.#linhas];
}

/** Todas as ordens de uma lista curta. */
const ordens = <T>(l: readonly T[]): T[][] => (l.length < 2 ? [[...l]] : l.flatMap((x, i) => ordens([...l.slice(0, i), ...l.slice(i + 1)]).map((r) => [x, ...r])));

describe('a poda', () => {
  it('com dois aparelhos podados, quem ficou meses fora e quem chega novo montam tudo, em qualquer ordem', async () => {
    const abrir = novoDoc();
    const pc = await abrir(AP.pc);
    const cel = await abrir(AP.cel);
    await escrever(pc, 'a1 ');
    await escrever(cel, 'b1 ');
    await pc.receber(await cel.envelopes());
    await cel.receber(await pc.envelopes());
    const antes = await pc.envelopes();
    // os dois seguem, cada um em cima do outro, e cada base leva o que o outro escreveu
    for (let i = 2; i < 6; i++) {
      await escrever(pc, `a${i} `);
      await cel.receber(await pc.envelopes());
      await escrever(cel, `b${i} `, 3);
      await pc.receber(await cel.envelopes());
    }
    pc.mudar((y) => y.getText('t').delete(0, 2));
    await pc.fazerBase();
    await cel.receber(await pc.envelopes());
    await cel.fazerBase();
    await pc.receber(await cel.envelopes());
    await escrever(pc, 'fim');
    await cel.receber(await pc.envelopes());

    const servidor = new Servidor();
    await servidor.subir(pc, AP.pc);
    await servidor.subir(cel, AP.cel);
    const sobrou = servidor.tudo();
    expect(sobrou.length).toBe(3); // as duas bases e o "fim"
    for (const ordem of ordens(sobrou)) {
      const fora = await abrir(AP.caio);
      await fora.receber(antes);
      expect(texto(fora)).not.toBe(texto(pc));
      expect(await recusas(fora, ordem)).toEqual([]);
      expect(texto(fora)).toBe(texto(pc));
      expect(await fora.lacunas()).toEqual([]);
      const novo = await abrir(AP.caio);
      for (const e of ordem) expect(await recusas(novo, [e])).toEqual([]);
      expect(texto(novo)).toBe(texto(pc));
      expect(await novo.lacunas()).toEqual([]);
    }
  });

  it('o escritor faz a base só do que é dele, e o que ela diz dos outros não vale', async () => {
    const abrir = novoDoc();
    const pc = await abrir(AP.pc);
    await escrever(pc, 'da ana ');
    const b = await abrir(AP.bia);
    await b.receber(await pc.envelopes());
    await escrever(b, 'da bia ');
    b.mudar((y) => y.getText('t').delete(0, 3)); // apaga um pedaço do texto da Ana
    await expect(b.fazerBase()).rejects.toMatchObject({ codigo: 'sem-permissao' });
    const propria = (await b.basePropria(1))!;
    const servidor = new Servidor();
    await servidor.subir(pc, AP.pc);
    await servidor.subir(b, AP.bia);
    expect(servidor.tudo().length).toBe(2);

    const soBia = await abrir(AP.caio);
    expect(await recusas(soBia, [propria.bytes])).toEqual([]);
    expect((await soBia.fronteira()).map((m) => m.aparelho)).toEqual([AP.bia.endereco]);
    for (const ordem of ordens(servidor.tudo())) {
      const novo = await abrir(AP.caio);
      await novo.receber(ordem);
      expect(texto(novo)).toBe('ana da bia ');
    }

    // a mesma Bia, num aparelho que a trata como dona, faz uma base com o texto dos outros: aqui só entra o dela
    const comoDona = porteiro();
    comoDona.definirPapel(bia.endereco, 'dono');
    const b2 = await abrir(AP.bia, new ArmazemMemoria(), comoDona);
    await b2.receber(await pc.envelopes());
    await escrever(b2, 'x');
    const inteira = await b2.fazerBase();
    const outro = await abrir(AP.caio);
    expect(await recusas(outro, [inteira.bytes])).toEqual([]);
    expect(texto(outro)).toBe('');
    await outro.receber(await pc.envelopes());
    expect(texto(outro)).toBe('da ana x');
  });

  it('a base que entrou em parte se completa quando o resto chega, mesmo depois de fechar o documento', async () => {
    const abrir = novoDoc();
    const cel = await abrir(AP.cel);
    await escrever(cel, 'um');
    await escrever(cel, ' dois');
    const [c1, c2] = await cel.envelopes();
    const pc = await abrir(AP.pc);
    await pc.receber([c1!, c2!]);
    await escrever(pc, ' três');
    const base = await pc.fazerBase();
    const armazem = new ArmazemMemoria();
    const a = await abrir(AP.caio, armazem);
    await a.receber([c1!, base.bytes]);
    const cobre = async () => (await armazem.registros(pc.id)).find((r) => r.id === base.id)!.cobre.map((c) => c.aparelho).sort();
    expect(await cobre()).toEqual([AP.pc.endereco]);
    await a.fechar();
    const deNovo = await abrir(AP.caio, armazem);
    await deNovo.receber([c2!]);
    expect(texto(deNovo)).toBe('um dois três');
    expect(await cobre()).toEqual([AP.pc.endereco, AP.cel.endereco].sort());
  });

  it('o que um aparelho revogado escreveu e só existe na base de outro chega a quem já o conhecia', async () => {
    const abrir = novoDoc();
    const cel = await abrir(AP.cel);
    await escrever(cel, 'um');
    const [c1] = await cel.envelopes();
    await escrever(cel, ' dois');
    const pc = await abrir(AP.pc);
    await pc.receber(await cel.envelopes());
    const base = await pc.fazerBase();
    // ainda sem saber da revogação, a base entra em parte; sabendo, o resto entra
    const p = porteiro();
    const fora = await abrir(AP.caio, new ArmazemMemoria(), p);
    await fora.receber([c1!, base.bytes]);
    expect(texto(fora)).toBe('um');
    expect(p.revogar(revogarAparelho(ana, AP.cel.endereco))).toBe(true);
    await fora.conferirRevogacoes();
    expect(texto(fora)).toBe('um dois');
  });

  it('a base própria só nasce quando vale a pena, e a poda pede só o que o aparelho conferiu', async () => {
    const abrir = novoDoc();
    const armazem = new ArmazemMemoria();
    const pc = await abrir(AP.pc, armazem);
    for (let i = 0; i < 4; i++) await escrever(pc, `${i}`);
    expect(await pc.basePropria(5)).toBeNull();
    await escrever(pc, '4');
    const base = (await pc.basePropria(5))!;
    expect(base.seq).toBe(6);
    expect(await pc.basePropria(1)).toBeNull(); // nada novo depois dela
    const meus = await armazem.registros(pc.id, { aparelho: AP.pc.endereco });
    expect(podaDe(meus, AP.pc.endereco)).toEqual({ base: base.id, seq: 6, sai: [[1, 5]] });
    // a adoção (traz um cliente de outro aparelho) fica, e o que não está aqui também
    const adotou = meus.filter((r) => r.seq !== 5).map((r): Registro => (r.seq === 2 ? { ...r, vinculos: [{ ...r.vinculos[0]!, aparelho: AP.bia.endereco }] } : r));
    expect(podaDe(adotou, AP.pc.endereco)?.sai).toEqual([[1, 1], [3, 4]]);
    // a base que não cobre a própria cadeia não poda nada
    expect(podaDe(meus.map((r) => (r.tipo === 'base' ? { ...r, cobre: [] } : r)), AP.pc.endereco)).toBeNull();
    const longa = 'texto comprido. '.repeat(400);
    await escrever(pc, [...longa].map((c) => String.fromCodePoint(c.codePointAt(0)! + Math.floor(Math.random() * 900))).join(''));
    await pc.basePropria(1);
    await escrever(pc, 'x');
    expect(await pc.basePropria(1)).toBeNull(); // uma letra não paga uma base grande
  });

  it('a parte do autor leva o que ele apagou do texto dos outros', async () => {
    const abrir = novoDoc();
    const cel = await abrir(AP.cel);
    await escrever(cel, 'apagar isto');
    const pc = await abrir(AP.pc);
    await pc.receber(await cel.envelopes());
    await escrever(cel, ' e mais');
    await pc.receber(await cel.envelopes());
    pc.mudar((y) => y.getText('t').delete(0, 7));
    const base = await pc.fazerBase();
    const fora = await abrir(AP.caio);
    await fora.receber([(await cel.envelopes())[0]!, base.bytes]);
    expect(texto(fora)).toBe('isto');
    expect(Y.encodeStateVector(fora.y).length).toBeGreaterThan(0);
  });
});
