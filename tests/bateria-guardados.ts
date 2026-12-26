// SPDX-License-Identifier: MPL-2.0
/**
 * A bateria comum do que a conta guarda fora dos documentos (não é um arquivo de teste): o personagem e a foto (`avatar`), o
 * inventário, e a passagem do Writer ao núcleo (`escrita/migracao`), na ponte PHP e no Servidor Ekfrase. O que a passagem faz com o
 * formato antigo do Writer, que só a ponte tem, está no `ponte.test.ts`.
 */
import { crc32, deflateSync } from 'node:zlib';
import { beforeAll, describe, expect, it } from 'vitest';
import { Cliente, entrarComSenha } from './apoio-protocolo.ts';
import type { AlvoDasChaves } from './bateria-chaves.ts';
import type { ApoioDosDocumentos } from './bateria-documentos.ts';

/** Um PNG de verdade, preto. */
function png(largura: number, altura = largura): Buffer {
  const parte = (tipo: string, dados: Buffer) => {
    const corpo = Buffer.concat([Buffer.from(tipo, 'latin1'), dados]);
    const n = Buffer.alloc(4);
    n.writeUInt32BE(dados.length);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(crc32(corpo));
    return Buffer.concat([n, corpo, crc]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(largura, 0);
  ihdr.writeUInt32BE(altura, 4);
  ihdr[8] = 8; // 8 bits por cor
  ihdr[9] = 2; // RGB
  return Buffer.concat([Buffer.from('\x89PNG\r\n\x1a\n', 'latin1'), parte('IHDR', ihdr), parte('IDAT', deflateSync(Buffer.alloc((largura * 3 + 1) * altura))), parte('IEND', Buffer.alloc(0))]);
}
/** Só o cabeçalho, que é o que se lê: um segmento APP0 e o quadro. */
function jpeg(lado: number): Buffer {
  const b = Buffer.from('ffd8ffe000104a46494600010100000100010000ffc0001108000000000301220002110103110100', 'hex');
  b.writeUInt16BE(lado, 25);
  b.writeUInt16BE(lado, 27);
  return b;
}
function webp(lado: number): Buffer {
  const b = Buffer.alloc(40);
  b.write('RIFF', 0, 'latin1');
  b.writeUInt32LE(32, 4);
  b.write('WEBPVP8X', 8, 'latin1');
  b.writeUInt32LE(10, 16);
  b.writeUIntLE(lado - 1, 24, 3);
  b.writeUIntLE(lado - 1, 27, 3);
  return b;
}
const dataUrl = (tipo: string, b: Buffer) => `data:image/${tipo};base64,${b.toString('base64')}`;

export function bateriaDosGuardados(alvo: () => AlvoDasChaves, apoio: ApoioDosDocumentos): void {
  const { sql, novaPessoa, contaDe } = apoio;
  const erroDe = (r: { dados: Record<string, unknown> }) => r.dados['erro'] ?? 'ok';
  let rita: Cliente;
  let beto: Cliente;
  /** Outro aparelho da Rita. */
  let ritaNoOutro: Cliente;
  beforeAll(async () => {
    rita = (await novaPessoa('Rita Guarda', 'rita-guarda@exemplo.local', 'senha da Rita')).c;
    beto = (await novaPessoa('Beto Guarda', 'beto-guarda@exemplo.local', 'senha do Beto')).c;
    ritaNoOutro = new Cliente(alvo().raiz);
    expect(erroDe(await entrarComSenha(ritaNoOutro, 'rita-guarda@exemplo.local', 'senha da Rita'))).toBe('ok');
  }, 60_000);
  const semConta = async () => {
    const c = new Cliente(alvo().raiz);
    await c.pedir('GET', 'conta/eu');
    return c;
  };

  describe('o personagem e a foto', () => {
    it('guarda só os campos conhecidos, com valores válidos; a foto entra e sai', async () => {
      expect((await rita.pedir('GET', 'avatar')).dados).toEqual({ ok: true, avatar: null, foto: null });
      const limpo = { pele: '#eebd94', cabelo: '#5a3520', penteado: 'coque', chapeu: 'bruxo', barba: true };
      const r = await rita.pedir('POST', 'avatar', {
        avatar: { pele: '#EEBD94', cabelo: '#5a3520', penteado: 'coque', chapeu: 'bruxo', barba: 1, capa: 'vermelho', hack: '<script>', traje: 'armadura' },
        foto: dataUrl('png', png(32)),
      });
      expect(r.dados['avatar']).toEqual(limpo);
      expect((await rita.pedir('GET', 'avatar')).dados).toEqual({ ok: true, avatar: limpo, foto: dataUrl('png', png(32)) });
      await rita.pedir('POST', 'avatar', { avatar: { penteado: 'longo' } });
      expect((await rita.pedir('GET', 'avatar')).dados['foto']).not.toBeNull();
      await rita.pedir('POST', 'avatar', { foto: null });
      expect((await rita.pedir('GET', 'avatar')).dados).toEqual({ ok: true, avatar: { penteado: 'longo' }, foto: null });
      expect((await beto.pedir('GET', 'avatar')).dados).toEqual({ ok: true, avatar: null, foto: null });
    });

    it('a foto é PNG, JPEG ou WebP de 16 a 512 pontos e até 300 KB; o resto é recusado', async () => {
      const mandar = async (foto: unknown) => erroDe(await rita.pedir('POST', 'avatar', { foto }));
      for (const [tipo, fazer] of [['png', png], ['jpeg', jpeg], ['webp', webp]] as const) {
        expect([tipo, await mandar(dataUrl(tipo, fazer(16))), await mandar(dataUrl(tipo, fazer(512)))]).toEqual([tipo, 'ok', 'ok']);
        expect([tipo, await mandar(dataUrl(tipo, fazer(15))), await mandar(dataUrl(tipo, fazer(513)))]).toEqual([tipo, 'imagem', 'imagem']);
      }
      const naoServem = [dataUrl('png', jpeg(32)), dataUrl('jpeg', png(32)), dataUrl('png', Buffer.from('não é imagem')), dataUrl('gif', png(32)), dataUrl('svg+xml', Buffer.from('<svg/>')), 'javascript:alert(1)', `${dataUrl('png', png(32))}" onerror="x`, 7, {}];
      for (const foto of naoServem) expect([foto, await mandar(foto)]).toEqual([foto, 'imagem']);
      const grande = await rita.pedir('POST', 'avatar', { foto: dataUrl('png', Buffer.concat([png(32), Buffer.alloc(301 * 1024)])) });
      expect([grande.status, grande.dados['erro']]).toEqual([413, 'grande']);
      // a recusa não mexe na foto que estava
      expect((await rita.pedir('GET', 'avatar')).dados['foto']).toBe(dataUrl('webp', webp(512)));
      expect((await new Cliente(alvo().raiz).pedir('GET', 'avatar')).status).toBe(401);
      expect((await (await semConta()).pedir('POST', 'avatar', { foto: null })).status).toBe(401);
    });
  });

  describe('o inventário', () => {
    const item = { secao: 'livros', item: 'livro-do-teste' };
    const ver = '?secao=livros&item=livro-do-teste';

    it('põe, lista, grava onde parou e as anotações, conta e tira; só a dona vê os dados', async () => {
      expect(erroDe(await rita.pedir('POST', 'inventario/item', { ...item, dados: { capitulo: 1 } }))).toBe('fora');
      for (let i = 0; i < 2; i++) expect((await rita.pedir('POST', 'inventario', item)).dados['ok']).toBe(true); // a segunda não muda nada
      await beto.pedir('POST', 'inventario', item);
      const data = expect.stringMatching(/^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d$/);
      expect((await rita.pedir('GET', 'inventario')).dados['itens']).toEqual([{ ...item, adicionado_em: data, atualizado_em: data }]);
      const dados = { capitulo: 3, fracao: 0.42, anotacoes: [{ id: 'a1', capitulo: 3, inicio: 10, fim: 30, texto: 'Diana', nota: 'ver o cap. 12 / "aspas" é 🙂' }] };
      expect((await rita.pedir('POST', 'inventario/item', { ...item, dados })).dados['ok']).toBe(true);
      expect((await rita.pedir('POST', 'inventario/item', { ...item, dados })).dados['ok']).toBe(true); // os mesmos dados de novo
      expect((await rita.pedir('GET', `inventario/item${ver}`)).dados['item']).toEqual({ ...item, dados, adicionado_em: data, atualizado_em: data });
      expect((await beto.pedir('GET', `inventario/item${ver}`)).dados['item']).toMatchObject({ dados: null });
      // em quantos inventários está: aberta a todos, sem nomes
      expect((await new Cliente(alvo().raiz).pedir('GET', 'inventario/contagem?secao=livros')).dados).toMatchObject({ ok: true, contagem: { 'livro-do-teste': 2 } });
      expect((await rita.pedir('POST', 'inventario/tirar', item)).dados['ok']).toBe(true);
      const depois = await rita.pedir('GET', `inventario/item${ver}`);
      expect([depois.status, depois.dados['erro']]).toEqual([404, 'fora']);
      expect((await rita.pedir('GET', 'inventario/contagem?secao=livros')).dados).toMatchObject({ contagem: { 'livro-do-teste': 1 } });
    });

    it('recusa seção ou item fora do formato, dados que não são objeto, dados grandes e quem não entrou', async () => {
      expect(erroDe(await rita.pedir('POST', 'inventario', { secao: 'armas', item: 'espada' }))).toBe('secao');
      expect(erroDe(await rita.pedir('GET', 'inventario/contagem?secao=armas'))).toBe('secao');
      for (const ruim of ['../segredo', 'Aradia', '', '-a', 'a'.repeat(81), 7]) expect([ruim, erroDe(await rita.pedir('POST', 'inventario', { secao: 'livros', item: ruim }))]).toEqual([ruim, 'item']);
      await rita.pedir('POST', 'inventario', item);
      expect(erroDe(await rita.pedir('POST', 'inventario/item', { ...item, dados: 'texto' }))).toBe('dados');
      const grande = await rita.pedir('POST', 'inventario/item', { ...item, dados: { t: 'a'.repeat(512 * 1024) } });
      expect([grande.status, grande.dados['erro']]).toEqual([413, 'grande']);
      expect((await new Cliente(alvo().raiz).pedir('GET', 'inventario')).status).toBe(401);
      expect((await (await semConta()).pedir('POST', 'inventario', item)).status).toBe(401);
      expect(erroDe(await rita.pedir('POST', 'inventario', item, true))).toBe('csrf');
    });
  });

  describe('a passagem do Writer ao núcleo (escrita/migracao)', () => {
    const A = 'a'.repeat(32);
    const B = 'b'.repeat(32);
    const migrar = async (c: Cliente, corpo: Record<string, unknown>) => (await c.pedir('POST', 'escrita/migracao', corpo)).dados;
    const estado = async (c: Cliente) => (await c.pedir('GET', 'escrita/migracao')).dados;
    const recusa = (erro: string) => ({ ok: false, erro });

    it('um aparelho por vez; a tentativa vencida não volta; desistir libera; a feita fica', async () => {
      expect(await estado(rita)).toEqual({ ok: true, estado: 'antigo' });
      const c = await migrar(rita, { acao: 'comecar', aparelho: A });
      expect(c).toEqual({ ok: true, tentativa: 1, prazo: expect.any(Number) });
      const prazo = c['prazo'] as number;
      expect(prazo).toBeGreaterThan(Date.now() + 9 * 60_000);
      expect(await estado(ritaNoOutro)).toEqual({ ok: true, estado: 'migrando', tentativa: 1, aparelho: A, prazo });
      expect(await ritaNoOutro.pedir('POST', 'escrita/migracao', { acao: 'comecar', aparelho: B })).toMatchObject({ status: 409, dados: { erro: 'ocupado', aparelho: A, prazo } });
      expect(await migrar(ritaNoOutro, { acao: 'renovar', tentativa: 2 })).toEqual(recusa('tentativa'));
      expect((await migrar(rita, { acao: 'renovar', tentativa: 1 }))['prazo'] as number).toBeGreaterThanOrEqual(prazo);
      // a de uma conta não prende a de outra
      expect(await estado(beto)).toEqual({ ok: true, estado: 'antigo' });

      sql(`UPDATE wri_migracao SET prazo = 1 WHERE conta_id = ${contaDe('rita-guarda@exemplo.local')}`);
      expect(await estado(ritaNoOutro)).toEqual({ ok: true, estado: 'antigo' });
      for (const acao of ['renovar', 'feita']) expect(await migrar(rita, { acao, tentativa: 1 })).toEqual(recusa('tentativa'));
      expect(await migrar(ritaNoOutro, { acao: 'comecar', aparelho: B })).toMatchObject({ ok: true, tentativa: 2 });
      expect(await migrar(ritaNoOutro, { acao: 'desistir', tentativa: 2 })).toEqual({ ok: true });
      expect(await migrar(rita, { acao: 'comecar', aparelho: A })).toMatchObject({ tentativa: 3 });
      expect(await migrar(rita, { acao: 'comecar', aparelho: A })).toMatchObject({ tentativa: 4 }); // a página recarregou no meio
      expect(await migrar(rita, { acao: 'desistir', tentativa: 3 })).toEqual({ ok: true }); // uma velha não mexe na de agora
      expect(await estado(rita)).toMatchObject({ estado: 'migrando', tentativa: 4 });

      const feita = await migrar(rita, { acao: 'feita', tentativa: 4 });
      expect(feita).toEqual({ ok: true, feita: expect.any(Number) });
      expect(await migrar(rita, { acao: 'feita', tentativa: 4 })).toEqual(feita); // a resposta se perdeu
      expect(await migrar(rita, { acao: 'desistir', tentativa: 4 })).toEqual({ ok: true });
      expect(await estado(ritaNoOutro)).toEqual({ ok: true, estado: 'nucleo', tentativa: 4, feita: feita['feita'] });
      expect(await migrar(ritaNoOutro, { acao: 'comecar', aparelho: B })).toEqual({ ...recusa('feita'), tentativa: 4 });
    });

    it('o pedido mal formado, sem login e sem o CSRF', async () => {
      for (const corpo of [{ acao: 'comecar', aparelho: 'nao-e-endereco' }, { acao: 'voar' }, {}, { acao: 'feita', tentativa: '1' }, { acao: 'renovar', tentativa: 0 }, { acao: 'desistir' }]) {
        expect([corpo, await migrar(beto, corpo)]).toEqual([corpo, recusa('dados')]);
      }
      expect((await new Cliente(alvo().raiz).pedir('GET', 'escrita/migracao')).status).toBe(401);
      expect(erroDe(await beto.pedir('POST', 'escrita/migracao', { acao: 'comecar', aparelho: A }, true))).toBe('csrf');
    });
  });
}
