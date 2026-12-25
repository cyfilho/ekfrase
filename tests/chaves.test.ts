// SPDX-License-Identifier: MPL-2.0

/**
 * O AVISO DE CHAVE NOVA (docs/protocolo/chaves/README.md; docs/ATUALIZACOES.md §7). Só chaves de TESTE, sorteadas de
 * sementes fixas (a chave da Ekfrase nunca assina nada aqui).
 *
 * 1. Os casos congelados (`docs/protocolo/chaves/casos.json`, gerados de novo com EKFRASE_GERAR_CASOS=1): a regra em
 *    TypeScript (`packages/atualizacoes/src/aviso.ts`) e, onde houver bash, jq e minisign (o CI do público), a de bash do
 *    Writer OS (`ekfrase-chaves.sh`) dão o mesmo resultado em cada um.
 * 2. A cadeia de fábrica: a gênese, os avisos de `packages/atualizacoes/cadeia/` e o `src/cadeia.ts` gerado batem.
 * 3. A `GuardaDeChaves` (guardar, conferir de novo, o conflito) e a troca de chave de ponta a ponta no `Atualizador` (o
 *    Writer no computador e o Gravador) e no Writer OS (`atualizacoes-os.ts`), contra um "GitHub" local.
 */
import {
  assinarMinisign,
  Atualizador,
  AVISOS_DE_FABRICA,
  CHAVE_EKFRASE,
  chavesCom,
  comentarioDoAviso,
  confiancaDeFabrica,
  ErroAviso,
  GENESE,
  GuardaDeChaves,
  juntarCadeia,
  lerChavePublica,
  lerConfianca,
  lerPastaDeAvisos,
  montarAviso,
  nomeDoAviso,
  sha256DoTexto,
  textoDaChave,
  type AvisoAssinado,
  type ChaveSecreta,
  type Confianca,
  type Papel,
} from '@ekfrase/atualizacoes';
import { spawn, spawnSync } from 'node:child_process';
import { createHash, createPrivateKey, createPublicKey, randomBytes, sign } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { SistemaSimulado, type ErroAplicar, type PassoAtualizar } from '../sistema/writer-os/casca/src/motor/sistema.ts';
import { AtualizacoesOS } from '../sistema/writer-os/casca/src/writer/atualizacoes-os.ts';

const RAIZ = resolve(__dirname, '..');
const ARQUIVO = join(RAIZ, 'docs/protocolo/chaves/casos.json');
const CADEIA = join(RAIZ, 'packages/atualizacoes/cadeia');
const BIBLIOTECA = join(RAIZ, 'sistema/writer-os/imagem/raiz/usr/lib/ekfrase/ekfrase-chaves.sh');

// ---------- as chaves de teste (sementes fixas: os mesmos bytes a cada vez) ----------

interface ChaveDeTeste {
  id: string;
  chave: string;
  pub: string;
  assinar(texto: string, comentario: string): string;
}

function chaveDeTeste(nome: string): ChaveDeTeste {
  const semente = createHash('sha256').update(`ekfrase-chaves-teste:${nome}`).digest();
  const idBytes = createHash('sha256').update(`ekfrase-chaves-teste-id:${nome}`).digest().subarray(0, 8);
  const privada = createPrivateKey({ key: Buffer.concat([Buffer.from('302e020100300506032b657004220420', 'hex'), semente]), format: 'der', type: 'pkcs8' });
  const publica = Buffer.from(createPublicKey(privada).export({ format: 'jwk' }).x!, 'base64url');
  const id = Buffer.from(idBytes).reverse().toString('hex').toUpperCase();
  const secreta: ChaveSecreta = { idBytes: Buffer.from(idBytes), id, assinar: (d) => sign(null, d, privada) };
  const chave = Buffer.concat([Buffer.from('Ed', 'latin1'), idBytes, publica]).toString('base64');
  return { id, chave, pub: textoDaChave({ id, chave }), assinar: (texto, comentario) => assinarMinisign(secreta, Buffer.from(texto, 'utf8'), comentario) };
}

const K = { A: chaveDeTeste('A'), B: chaveDeTeste('B'), C: chaveDeTeste('C'), D: chaveDeTeste('D'), R: chaveDeTeste('R'), X: chaveDeTeste('X') };
type Nome = keyof typeof K;

const genese = (k: ChaveDeTeste, papeis: Papel[] = ['lancamentos', 'avisos']): Confianca => ({ n: 0, ultimo: null, chaves: [{ id: k.id, chave: k.chave, papeis }] });

interface OpcoesAviso {
  n: number;
  anterior: string | null;
  nova: Nome;
  papeis: unknown[];
  por: Nome;
  aposentar?: string[];
  motivo?: string;
  /** Campos trocados ou a mais (o formato errado). */
  trocar?: Record<string, unknown>;
  /** O comentário de confiança (padrão: o do `n`). */
  comentario?: string;
  /** O número no nome do arquivo (padrão: o `n`). */
  arquivo?: number;
  /** Mexe no texto DEPOIS de assinar. */
  depois?: (t: string) => string;
  /** O texto inteiro, no lugar do JSON (assinado do mesmo jeito). */
  texto?: string;
}

function aviso(o: OpcoesAviso): AvisoAssinado {
  const nova = K[o.nova];
  const obj = {
    ekfrase: 'aviso-de-chave',
    v: 1,
    n: o.n,
    anterior: o.anterior,
    data: '2027-03-01',
    motivo: o.motivo ?? 'rotina',
    texto: 'Aviso de TESTE (chaves sorteadas de sementes fixas).',
    nova: { id: nova.id, chave: nova.chave, papeis: o.papeis },
    aposentar: o.aposentar ?? [],
    ...o.trocar,
  };
  const texto = o.texto ?? `${JSON.stringify(obj, null, 2)}\n`;
  const minisig = K[o.por].assinar(texto, o.comentario ?? comentarioDoAviso(o.n));
  return { n: o.arquivo ?? o.n, texto: o.depois ? o.depois(texto) : texto, minisig };
}

// ---------- os casos ----------

interface Caso {
  nome: string;
  genese: Confianca;
  /** As pastas, em ordem de preferência; `minisig: null` = o arquivo sem a assinatura ao lado. */
  pastas: { n: number; texto: string; minisig: string | null }[][];
  resultado: { estado: Confianca } | { erro: string; n: number };
}

interface Casos {
  sobre: string;
  chaves: Record<string, { id: string; chave: string }>;
  casos: Caso[];
}

const so = (p: Caso['pastas']): AvisoAssinado[][] => p.map((x) => x.filter((a): a is AvisoAssinado => a.minisig !== null));

function rodar(g: Confianca, pastas: Caso['pastas']): Caso['resultado'] {
  try {
    return { estado: juntarCadeia(lerConfianca(g), so(pastas)).confianca };
  } catch (e) {
    if (e instanceof ErroAviso) return { erro: e.motivo, n: e.n };
    throw e;
  }
}

function gerar(): Casos {
  const G = genese(K.A);
  const a1 = aviso({ n: 1, anterior: null, nova: 'R', papeis: ['avisos'], por: 'A' });
  const a2 = aviso({ n: 2, anterior: sha256DoTexto(a1.texto), nova: 'C', papeis: ['lancamentos'], aposentar: [K.A.id], por: 'R' });
  const b1 = aviso({ n: 1, anterior: null, nova: 'B', papeis: ['lancamentos'], por: 'A' });
  // [nome, pastas, o erro esperado (ou null = ok)]: o gerador confere que a regra dá o que se pretendia
  const lista: [string, Caso['pastas'], string | null][] = [
    ['sem avisos: a gênese', [[]], null],
    ['uma chave de lançamentos a mais', [[b1]], null],
    ['a troca de 2027: a de avisos nova, depois a de lançamentos nova e a antiga aposentada', [[a1, a2]], null],
    ['a mesma troca em duas pastas (a de fábrica e a baixada)', [[a1], [a2]], null],
    ['o mesmo aviso em duas pastas', [[a1], [a1, a2]], null],
    ['papéis fora de ordem viram lancamentos, avisos', [[aviso({ n: 1, anterior: null, nova: 'B', papeis: ['avisos', 'lancamentos'], aposentar: [K.A.id], motivo: 'vazou', por: 'A' })]], null],
    ['sem a assinatura ao lado, o aviso não conta', [[{ ...a1, minisig: null }]], null],
    ['assinado por uma chave desconhecida', [[aviso({ n: 1, anterior: null, nova: 'B', papeis: ['lancamentos'], por: 'X' })]], 'lacre'],
    ['uma chave só de lançamentos não assina aviso', [[b1, aviso({ n: 2, anterior: sha256DoTexto(b1.texto), nova: 'D', papeis: ['lancamentos'], por: 'B' })]], 'lacre'],
    ['a chave aposentada não assina mais', [[a1, a2, aviso({ n: 3, anterior: sha256DoTexto(a2.texto), nova: 'X', papeis: ['avisos'], por: 'A' })]], 'lacre'],
    ['o texto mexido depois de assinado', [[{ ...a1, texto: a1.texto.replace('TESTE', 'teste') }]], 'lacre'],
    ['o comentário de outro número', [[aviso({ n: 1, anterior: null, nova: 'R', papeis: ['avisos'], por: 'A', comentario: comentarioDoAviso(2) })]], 'formato'],
    ['o comentário de um manifesto', [[aviso({ n: 1, anterior: null, nova: 'R', papeis: ['avisos'], por: 'A', comentario: 'Ekfrase Writer OS 1.0.0 atualizacao' })]], 'formato'],
    ['um campo a mais', [[aviso({ n: 1, anterior: null, nova: 'R', papeis: ['avisos'], por: 'A', trocar: { extra: true } })]], 'formato'],
    ['o motivo desconhecido', [[aviso({ n: 1, anterior: null, nova: 'R', papeis: ['avisos'], por: 'A', motivo: 'pressa' })]], 'formato'],
    ['o papel desconhecido', [[aviso({ n: 1, anterior: null, nova: 'R', papeis: ['tudo'], por: 'A' })]], 'formato'],
    ['o papel repetido', [[aviso({ n: 1, anterior: null, nova: 'R', papeis: ['avisos', 'avisos'], por: 'A' })]], 'formato'],
    ['a chave nova com o id de outra', [[aviso({ n: 1, anterior: null, nova: 'R', papeis: ['avisos'], por: 'A', trocar: { nova: { id: K.X.id, chave: K.R.chave, papeis: ['avisos'] } } })]], 'formato'],
    ['um id com quebra de linha no fim', [[aviso({ n: 1, anterior: null, nova: 'B', papeis: ['lancamentos'], por: 'A', aposentar: [`${K.X.id}\n`] })]], 'formato'],
    ['a data com quebra de linha no fim', [[aviso({ n: 1, anterior: null, nova: 'B', papeis: ['lancamentos'], por: 'A', trocar: { data: '2027-03-01\n' } })]], 'formato'],
    ['dois objetos JSON no mesmo arquivo', [[aviso({ n: 1, anterior: null, nova: 'B', papeis: ['lancamentos'], por: 'A', texto: `${montarAviso({ n: 1, anterior: null, data: '2027-03-01', motivo: 'rotina', texto: 'x', nova: { id: K.B.id, chave: K.B.chave, papeis: ['lancamentos'] }, aposentar: [] })}{}\n` })]], 'formato'],
    ['o aviso 2 no arquivo do 1', [[aviso({ n: 2, anterior: null, nova: 'B', papeis: ['lancamentos'], por: 'A', arquivo: 1 })]], 'fora-de-ordem'],
    ['o anterior de outra cadeia', [[a1, aviso({ n: 2, anterior: sha256DoTexto('outra'), nova: 'C', papeis: ['lancamentos'], por: 'R' })]], 'conflito'],
    ['o aviso 1 da cadeia sem o anterior', [[a1, aviso({ n: 2, anterior: null, nova: 'C', papeis: ['lancamentos'], por: 'R' })]], 'conflito'],
    ['duas pastas com avisos 1 diferentes', [[a1], [aviso({ n: 1, anterior: null, nova: 'X', papeis: ['avisos'], por: 'A' })]], 'conflito'],
    ['a chave nova já é de confiança', [[aviso({ n: 1, anterior: null, nova: 'A', papeis: ['lancamentos'], por: 'A' })]], 'regra'],
    ['aposenta uma chave que não é de confiança', [[aviso({ n: 1, anterior: null, nova: 'B', papeis: ['lancamentos'], aposentar: [K.X.id], por: 'A' })]], 'regra'],
    ['sem chave de avisos depois', [[aviso({ n: 1, anterior: null, nova: 'B', papeis: ['lancamentos'], aposentar: [K.A.id], por: 'A' })]], 'sem-chave'],
    ['sem chave de lançamentos depois', [[aviso({ n: 1, anterior: null, nova: 'R', papeis: ['avisos'], aposentar: [K.A.id], por: 'A' })]], 'sem-chave'],
    ['grande demais', [[aviso({ n: 1, anterior: null, nova: 'R', papeis: ['avisos'], por: 'A', trocar: { texto: 'a'.repeat(5000) } })]], 'tamanho'],
  ];
  const casos: Caso[] = lista.map(([nome, pastas, espera]) => {
    const resultado = rodar(G, pastas);
    const deu = 'erro' in resultado ? resultado.erro : null;
    if (deu !== espera) throw new Error(`o caso "${nome}" deu ${deu ?? 'ok'}, e o esperado era ${espera ?? 'ok'}`);
    return { nome, genese: G, pastas, resultado };
  });
  // a gênese com os papéis fora de ordem: a confiança os põe em ordem
  casos.push({ nome: 'a gênese com os papéis fora de ordem', genese: genese(K.A, ['avisos', 'lancamentos']), pastas: [[]], resultado: rodar(genese(K.A, ['avisos', 'lancamentos']), [[]]) });
  return {
    sobre: 'Os casos do aviso de chave nova (docs/protocolo/chaves/README.md). Chaves de TESTE, de sementes fixas. Gerado por tests/chaves.test.ts (EKFRASE_GERAR_CASOS=1).',
    chaves: Object.fromEntries(Object.entries(K).map(([n, k]) => [n, { id: k.id, chave: k.chave }])),
    casos,
  };
}

describe('o aviso de chave nova: os casos congelados (docs/protocolo/chaves/casos.json)', () => {
  it('o arquivo existe (ou é gerado com EKFRASE_GERAR_CASOS=1) e o mesmo código dá os mesmos bytes', () => {
    const novo = `${JSON.stringify(gerar(), null, 2)}\n`;
    if (process.env['EKFRASE_GERAR_CASOS'] === '1' || !existsSync(ARQUIVO)) writeFileSync(ARQUIVO, novo);
    expect(readFileSync(ARQUIVO, 'utf8').replace(/\r\n/g, '\n')).toBe(novo);
  });

  const casos = (): Caso[] => (JSON.parse(readFileSync(ARQUIVO, 'utf8')) as Casos).casos;

  it('a regra em TypeScript dá o resultado de cada caso', () => {
    for (const c of casos()) expect([c.nome, rodar(c.genese, c.pastas)]).toEqual([c.nome, c.resultado]);
  });

  // a de bash (o Writer OS): só onde houver bash, jq e minisign (o CI do público os instala)
  const bash = process.platform === 'win32' ? ['C:\\Program Files\\Git\\bin\\bash.exe', 'bash'].find((b) => b === 'bash' || existsSync(b))! : 'bash';
  const tem = spawnSync(bash, ['-c', 'command -v jq && command -v minisign && command -v sha256sum && command -v base64 && command -v od'], { encoding: 'utf8' }).status === 0;
  const barra = (p: string) => p.replace(/\\/g, '/');
  const rodarBash = (args: string[]) =>
    new Promise<{ stdout: string; stderr: string }>((ok, falhou) => {
      const p = spawn(bash, args, { stdio: ['ignore', 'pipe', 'pipe'] });
      let stdout = '';
      let stderr = '';
      p.stdout.setEncoding('utf8').on('data', (x: string) => (stdout += x));
      p.stderr.setEncoding('utf8').on('data', (x: string) => (stderr += x));
      p.on('error', falhou);
      p.on('close', () => ok({ stdout, stderr }));
    });

  it.skipIf(!tem)(
    'a regra em bash do Writer OS (ekfrase-chaves.sh) dá o mesmo resultado em cada caso',
    async () => {
      const trab = mkdtempSync(join(tmpdir(), 'ekfrase-chaves-bash-'));
      try {
        // cada caso abre dezenas de programas, e no Windows abrir um é lento: quatro casos de cada vez
        const conferir = async (c: Caso, i: number) => {
          const dir = join(trab, String(i));
          const pastas = c.pastas.map((p, j) => {
            const d = join(dir, `p${j}`);
            mkdirSync(d, { recursive: true });
            for (const a of p) {
              writeFileSync(join(d, nomeDoAviso(a.n)), a.texto);
              if (a.minisig !== null) writeFileSync(join(d, `${nomeDoAviso(a.n)}.minisig`), a.minisig);
            }
            return barra(d);
          });
          writeFileSync(join(dir, 'genese.json'), JSON.stringify(c.genese));
          const r = await rodarBash(
            ['-c', '. "$1"; shift; cadeia_de_chaves "$@"; r=$?; printf "%s\\n%s\\n%s\\n" "$r" "$CADEIA_ERRO" "$CADEIA_N"', '_', barra(BIBLIOTECA), barra(join(dir, 'genese.json')), barra(join(dir, 'saida.json')), barra(join(dir, 'trab')), ...pastas],
          );
          const [cod, erro, n] = r.stdout.replace(/\r/g, '').trim().split('\n');
          const deu = cod === '0' ? { estado: JSON.parse(readFileSync(join(dir, 'saida.json'), 'utf8')) as Confianca } : { erro, n: Number(n) };
          expect([c.nome, deu], r.stderr).toEqual([c.nome, c.resultado]);
        };
        const todos = casos();
        const fila = todos.entries();
        let feitos = 0;
        const fim = await Promise.allSettled(
          Array.from({ length: 4 }, async () => {
            for (const [i, c] of fila) {
              await conferir(c, i);
              feitos++;
            }
          }),
        );
        for (const x of fim) if (x.status === 'rejected') throw x.reason;
        expect(feitos).toBe(todos.length);
      } finally {
        rmSync(trab, { recursive: true, force: true });
      }
    },
    300_000,
  );
});

describe('a cadeia de fábrica', () => {
  it('a gênese do código é a de packages/atualizacoes/cadeia/genese.json, e a chave do lacre está nela', () => {
    expect(GENESE).toEqual(lerConfianca(JSON.parse(readFileSync(join(CADEIA, 'genese.json'), 'utf8'))));
    expect(lerChavePublica(CHAVE_EKFRASE).id).toBe('2B28FD813F9BFCDC');
  });

  it('os avisos de src/cadeia.ts são os da pasta, a cadeia fecha, e a chave de lançamentos de agora está na confiança', () => {
    expect(AVISOS_DE_FABRICA).toEqual(lerPastaDeAvisos(CADEIA));
    const c = confiancaDeFabrica();
    expect(c.n).toBe(AVISOS_DE_FABRICA.length);
    const lanc = chavesCom(c, 'lancamentos').map((k) => lerChavePublica(k).id);
    expect(lanc).toContain(lerChavePublica(CHAVE_EKFRASE).id);
    // o minisign.pub do Writer OS (o CI confere os Releases com ele) também
    expect(lanc).toContain(lerChavePublica(readFileSync(join(RAIZ, 'sistema/writer-os/imagem/minisign.pub'), 'utf8')).id);
  });

  it('o montarAviso dá um aviso que a regra aceita', () => {
    const texto = montarAviso({ n: 1, anterior: null, data: '2027-03-01', motivo: 'rotina', texto: 'x', nova: { id: K.R.id, chave: K.R.chave, papeis: ['avisos'] }, aposentar: [] });
    const c = juntarCadeia(genese(K.A), [[{ n: 1, texto, minisig: K.A.assinar(texto, comentarioDoAviso(1)) }]]).confianca;
    expect(c.chaves.map((k) => k.id)).toEqual([K.A.id, K.R.id]);
  });
});

// ---------- a guarda e a troca de ponta a ponta ----------

const G = genese(K.A);
const a1 = aviso({ n: 1, anterior: null, nova: 'R', papeis: ['avisos'], por: 'A' });
const a2 = aviso({ n: 2, anterior: sha256DoTexto(a1.texto), nova: 'C', papeis: ['lancamentos'], aposentar: [K.A.id], por: 'R' });
const outro1 = aviso({ n: 1, anterior: null, nova: 'X', papeis: ['lancamentos', 'avisos'], aposentar: [K.A.id], motivo: 'vazou', por: 'A' });
const ids = (c: Confianca) => c.chaves.map((k) => `${k.id}:${k.papeis.join('+')}`);

describe('a GuardaDeChaves', () => {
  const pastas: string[] = [];
  const pasta = () => {
    const p = mkdtempSync(join(tmpdir(), 'ekfrase-guarda-'));
    pastas.push(p);
    return p;
  };
  afterAll(() => {
    for (const p of pastas) rmSync(p, { recursive: true, force: true });
  });

  it('adota, guarda, e na próxima abertura confere de novo o que guardou', () => {
    const arquivo = join(pasta(), 'confianca.json');
    const g = new GuardaDeChaves({ genese: G, deFabrica: [], arquivo });
    expect(g.adotar([a1, a2])).toBe(2);
    expect(ids(g.agora())).toEqual([`${K.R.id}:avisos`, `${K.C.id}:lancamentos`]);
    expect(g.chaves()).toEqual([K.C.pub]);
    expect(new GuardaDeChaves({ genese: G, deFabrica: [], arquivo }).agora().n).toBe(2);
    // mexido no arquivo: volta à de fábrica (a gênese), sem quebrar
    const j = JSON.parse(readFileSync(arquivo, 'utf8')) as { avisos: AvisoAssinado[] };
    j.avisos[1]!.texto = j.avisos[1]!.texto.replace('TESTE', 'teste');
    writeFileSync(arquivo, JSON.stringify(j));
    expect(new GuardaDeChaves({ genese: G, deFabrica: [], arquivo }).agora()).toEqual(G);
  });

  it('o que vem com o app não é guardado de novo; alemDaFabrica dá só o resto', () => {
    const arquivo = join(pasta(), 'confianca.json');
    const g = new GuardaDeChaves({ genese: G, deFabrica: [a1], arquivo });
    expect(g.agora().n).toBe(1);
    expect(g.adotar([a1])).toBe(0);
    expect(existsSync(arquivo)).toBe(false);
    expect(g.adotar([a2])).toBe(1);
    expect(g.alemDaFabrica().map((a) => a.n)).toEqual([2]);
    expect((JSON.parse(readFileSync(arquivo, 'utf8')) as { avisos: AvisoAssinado[] }).avisos.map((a) => a.n)).toEqual([2]);
  });

  it('um aviso de outra cadeia é conflito, e a confiança não muda', () => {
    const g = new GuardaDeChaves({ genese: G, deFabrica: [], arquivo: null });
    g.adotar([a1]);
    expect(() => g.adotar([outro1])).toThrow(ErroAviso);
    try {
      g.adotar([outro1]);
    } catch (e) {
      expect((e as ErroAviso).motivo).toBe('conflito');
    }
    expect(g.agora().n).toBe(1);
  });

  it('lê as pastas só de leitura (no Writer OS, as que o serviço root guardou)', () => {
    const p = pasta();
    for (const a of [a1, a2]) {
      writeFileSync(join(p, nomeDoAviso(a.n)), a.texto);
      writeFileSync(join(p, `${nomeDoAviso(a.n)}.minisig`), a.minisig);
    }
    const g = new GuardaDeChaves({ genese: G, deFabrica: [], pastas: [p], arquivo: null });
    expect(g.agora().n).toBe(2);
    expect(g.alemDaFabrica().map((a) => a.n)).toEqual([1, 2]);
  });

  it('a guarda padrão é a de fábrica (a chave da Ekfrase)', () => {
    expect(new GuardaDeChaves().chaves().map((k) => lerChavePublica(k).id)).toContain('2B28FD813F9BFCDC');
  });
});

describe('a troca de chave de ponta a ponta ("GitHub" local)', () => {
  let servidor: Server;
  let base = '';
  let lancamentosOferecidos: { tag: string; arquivos: Map<string, Buffer> }[] = [];
  const pastas: string[] = [];

  beforeAll(async () => {
    servidor = createServer((q, r) => {
      if (q.url === '/repos/cyfilho/ekfrase/releases?per_page=50') {
        r.setHeader('content-type', 'application/json');
        r.end(
          JSON.stringify(
            lancamentosOferecidos.map((l) => ({
              tag_name: l.tag,
              prerelease: false,
              assets: [...l.arquivos].map(([n, b]) => ({ name: n, browser_download_url: `${base}/d/${l.tag}/${n}`, size: b.length })),
            })),
          ),
        );
        return;
      }
      const m = /^\/d\/([^/]+)\/(.+)$/.exec(q.url ?? '');
      const b = m && lancamentosOferecidos.find((l) => l.tag === m[1])?.arquivos.get(m[2]!);
      if (!b) {
        r.statusCode = 404;
        r.end();
        return;
      }
      r.writeHead(200, { 'content-length': b.length });
      r.end(b);
    });
    await new Promise<void>((ok) => servidor.listen(0, '127.0.0.1', ok));
    const ad = servidor.address();
    base = `http://127.0.0.1:${typeof ad === 'object' && ad ? ad.port : 0}`;
  });
  afterAll(() => {
    servidor.close();
    for (const p of pastas) rmSync(p, { recursive: true, force: true });
  });

  const sha = (b: Buffer) => createHash('sha256').update(b).digest('hex');

  /** Um Release com o manifesto assinado por `por` e os `avisos` ao lado. */
  function lancamento(o: { tag: string; app: string; nome: string; versao: string; papeis: Record<string, string>; por: ChaveDeTeste; avisos: AvisoAssinado[] }) {
    const arquivos = new Map<string, Buffer>();
    const lista = Object.entries(o.papeis).map(([papel, nome]) => {
      const b = randomBytes(30_000);
      arquivos.set(nome, b);
      return { papel, nome, tamanho: b.length, sha256: sha(b) };
    });
    const texto = JSON.stringify({ app: o.app, versao: o.versao, canal: 'estavel', arquivos: lista });
    arquivos.set(`${o.app}-${o.versao}.atualizacao.json`, Buffer.from(texto));
    arquivos.set(`${o.app}-${o.versao}.atualizacao.json.minisig`, Buffer.from(o.por.assinar(texto, `${o.nome} ${o.versao} atualizacao`)));
    for (const a of o.avisos) {
      arquivos.set(nomeDoAviso(a.n), Buffer.from(a.texto));
      arquivos.set(`${nomeDoAviso(a.n)}.minisig`, Buffer.from(a.minisig));
    }
    return { tag: o.tag, arquivos };
  }

  function atualizador(guarda: GuardaDeChaves) {
    const raiz = mkdtempSync(join(tmpdir(), 'ekfrase-troca-'));
    pastas.push(raiz);
    const preparadas: string[] = [];
    const at = new Atualizador({
      app: 'ekfrase-writer',
      nome: 'Ekfrase Writer',
      prefixo: 'writer-v',
      versao: '0.2.0',
      canal: 'estavel',
      papel: 'windows',
      pasta: join(raiz, 'atualizacao'),
      modo: () => 'automaticas',
      gravarModo: () => undefined,
      preparar: async (_a, v) => void preparadas.push(v),
      buscar: (u, i) => fetch(u, i),
      api: base,
      guarda,
      atrasoInicial: 3_600_000,
    });
    return { at, preparadas, raiz };
  }
  const pc = (versao: string, por: ChaveDeTeste, avisos: AvisoAssinado[]) =>
    lancamento({ tag: `writer-v${versao}`, app: 'ekfrase-writer', nome: 'Ekfrase Writer', versao, papeis: { windows: 'Ekfrase-Writer-Setup.exe' }, por, avisos });

  it('o Writer no computador: sem o aviso, a chave nova é recusada; com ele, aceita e guarda; a aposentada não volta', async () => {
    const arquivo = join(mkdtempSync(join(tmpdir(), 'ekfrase-troca-guarda-')), 'confianca.json');
    pastas.push(join(arquivo, '..'));
    // o manifesto da 0.2.1 é da chave C, que nenhum aviso anuncia ainda
    lancamentosOferecidos = [pc('0.2.1', K.C, [])];
    let x = atualizador(new GuardaDeChaves({ genese: G, deFabrica: [], arquivo }));
    expect(await x.at.procurar()).toMatchObject({ situacao: 'erro', erro: 'lacre' });
    expect(existsSync(arquivo)).toBe(false);
    // com os avisos (A anuncia R; R anuncia C e aposenta A) no Release
    lancamentosOferecidos = [pc('0.2.1', K.C, [a1, a2])];
    x = atualizador(new GuardaDeChaves({ genese: G, deFabrica: [], arquivo }));
    expect(await x.at.procurar()).toMatchObject({ situacao: 'pronta', nova: '0.2.1', erro: null });
    expect(x.preparadas).toEqual(['0.2.1']);
    expect(new GuardaDeChaves({ genese: G, deFabrica: [], arquivo }).agora().n).toBe(2);
    // uma 0.2.2 assinada pela A (aposentada), sem aviso nenhum: recusada, mesmo com o app ainda da 0.2.0
    lancamentosOferecidos = [pc('0.2.2', K.A, [])];
    x = atualizador(new GuardaDeChaves({ genese: G, deFabrica: [], arquivo }));
    expect(await x.at.procurar()).toMatchObject({ situacao: 'erro', erro: 'lacre' });
    // e um aviso de outra cadeia (quem roubou a A anuncia a dele) também
    lancamentosOferecidos = [pc('0.2.2', K.X, [outro1])];
    x = atualizador(new GuardaDeChaves({ genese: G, deFabrica: [], arquivo }));
    expect(await x.at.procurar()).toMatchObject({ situacao: 'erro', erro: 'lacre' });
    expect(new GuardaDeChaves({ genese: G, deFabrica: [], arquivo }).agora().n).toBe(2);
  });

  it('o Writer OS: a casca aprende a cadeia e deixa os avisos ao lado da atualização, para o serviço root', async () => {
    const raiz = mkdtempSync(join(tmpdir(), 'ekfrase-troca-os-'));
    pastas.push(raiz);
    class Captura extends SistemaSimulado {
      vistos: string[] = [];
      override async aplicarAtualizacao(v: string, f: (p: PassoAtualizar, feito: number, total: number) => void): Promise<{ ok: true } | { ok: false; erro: ErroAplicar }> {
        this.vistos = readdirSync(join(this.caminhos.dados, 'Ekfrase Writer', '.atualizacao', v)).sort();
        return super.aplicarAtualizacao(v, f);
      }
    }
    const sistema = new Captura(raiz, false);
    const versao = '9.0.0';
    lancamentosOferecidos = [
      lancamento({
        tag: `writer-os-v${versao}`,
        app: 'ekfrase-writer-os',
        nome: 'Ekfrase Writer OS',
        versao,
        papeis: { squashfs: `ekfrase-writer-os-${versao}.squashfs`, vmlinuz: `ekfrase-writer-os-${versao}.vmlinuz`, initrd: `ekfrase-writer-os-${versao}.initrd`, 'grub.cfg': `ekfrase-writer-os-${versao}.grub.cfg` },
        por: K.C,
        avisos: [a1, a2],
      }),
    ];
    const at = new AtualizacoesOS({
      sistema,
      pasta: () => join(sistema.caminhos.dados, 'Ekfrase Writer', '.atualizacao'),
      modo: () => 'automaticas',
      gravarModo: () => undefined,
      buscar: (u, i) => fetch(u, i),
      api: base,
      guarda: new GuardaDeChaves({ genese: G, deFabrica: [], arquivo: null }),
      atrasoInicial: 3_600_000,
    });
    const linhas: string[] = [];
    at.aoRelatar = (l) => linhas.push(l);
    await at.iniciar();
    expect(await at.procurar()).toMatchObject({ situacao: 'pronta', nova: versao });
    at.parar();
    expect(linhas).toContain('atualizacao chaves 2');
    expect(sistema.vistos).toEqual(expect.arrayContaining([nomeDoAviso(1), `${nomeDoAviso(1)}.minisig`, nomeDoAviso(2), `${nomeDoAviso(2)}.minisig`]));
  });
});
