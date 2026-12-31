// SPDX-License-Identifier: MPL-2.0

/**
 * Os CASOS CONGELADOS da ação `guarda` (X13-7; `docs/protocolo/membros/casos-guarda.json`, README de membros §10): o nó que o dono
 * autoriza a guardar o espaço sem ler. O `packages/sincronia` (o app e o Servidor Ekfrase) e a ponte em PHP dão as mesmas respostas.
 *
 * Com `EKFRASE_GERAR_CASOS=1`, só neste arquivo, os casos são escritos de novo (só quando o formato mudar de propósito: é contrato).
 */
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { apresentarAparelho, bytesCanonicos, EPOCAS_POR_GERACAO, identidadeDaSemente, novaChaveDeDocumento, paraBase64url, publicasParaJson } from '../packages/identidade/src/index.ts';
import {
  cabeNoRegistro,
  codigoDoSegredo,
  entregarParaMim,
  escolherRamo,
  GUARDAS_MAXIMO,
  idDaEntrada,
  lerRegistro,
  montarEntrada,
  montarEntradaComArvore,
  nomeDoEspacoDe,
  oQueRefazer,
  papelNoEspaco,
  PorteiroDoEspaco,
  relerRegistroGuardado,
  type CamposDaEntrada,
  type EntradaDeMembros,
  type EstadoDosMembros,
  type GuardaDoEspaco,
  type Papel,
} from '../packages/sincronia/src/index.ts';

const ARQUIVO = new URL('../docs/protocolo/membros/casos-guarda.json', import.meta.url);
const semente = (n: number, b: number) => new Uint8Array(n).map((_, i) => (b + i) & 0xff);
const g = EPOCAS_POR_GERACAO;
const T = 1_798_700_000_000;
const ate = T + 86_400_000;
const segredo = (i: number) => semente(32, 0xb0 + i);

type Lista = 'v1' | 'v2';
type Acao = EntradaDeMembros['acao'];
const pessoa = (b: number) => identidadeDaSemente(semente(16, b));
const ap = (b: number) => identidadeDaSemente(semente(32, b));
const gente = { ana: pessoa(0x18), bia: pessoa(0x29), caio: pessoa(0x3a) };
const aparelhos = { ana: ap(0x58), bia: ap(0x68), caio: ap(0x78) };
type Nome = keyof typeof gente;
const quem = (n: Nome) => ({ identidade: aparelhos[n], certificado: apresentarAparelho(gente[n], aparelhos[n], `PC de ${n}`, T - 1) });
const pub = (n: Nome) => publicasParaJson(gente[n].publicas);
const sal = paraBase64url(semente(16, 0x98));
const espaco = nomeDoEspacoDe(gente.ana.endereco, sal) as string;
const ponta = (l: readonly EntradaDeMembros[]) => (l.length ? { n: l.length, id: idDaEntrada(l.at(-1)!) } : null);
const montar = (v: 1 | 2, l: readonly EntradaDeMembros[], de: Nome, acao: Acao, c: CamposDaEntrada) =>
  (v === 1 ? montarEntrada : montarEntradaComArvore)(quem(de), espaco, ponta(l), acao as never, c as never, T + l.length * 1000) as EntradaDeMembros;
const [NO, OUTRO] = [ap(0xa1).endereco, ap(0xa2).endereco];
const guarda = (no: string, vale = true): { guarda: GuardaDoEspaco } => ({ guarda: { no, vale } });

function lista(v: 1 | 2): EntradaDeMembros[] {
  const l: EntradaDeMembros[] = [];
  const por = (de: Nome, acao: Acao, c: CamposDaEntrada) => void l.push(montar(v, l, de, acao, c));
  const escopos = v === 2 ? { escopos: ['*'] } : {};
  por('ana', 'dono', { pessoa: pub('ana'), papel: 'dono', sal, epoca: v === 1 ? 0 : g });
  const papel: Papel = v === 1 ? 'editor' : 'admin';
  por('ana', 'convite', { papel, ...escopos, codigo: codigoDoSegredo(segredo(0)), ate });
  por('bia', 'aceita', { pessoa: pub('bia'), papel, ...escopos, alvo: 2, segredo: paraBase64url(segredo(0)) });
  por('ana', 'guarda', guarda(NO)); // 4
  por('ana', 'guarda', guarda(OUTRO)); // 5
  por('ana', 'guarda', guarda(NO, false)); // 6
  por('ana', 'guarda', guarda(NO)); // 7: volta
  // 8 e 9: um convite que a pessoa que guarda não pode usar
  por('ana', 'convite', { papel: 'leitor', ...escopos, codigo: codigoDoSegredo(segredo(1)), ate });
  por('ana', 'guarda', guarda(gente.caio.endereco));
  return l;
}

function gerar() {
  const listas = { v1: lista(1), v2: lista(2) };
  const recusadas: { nome: string; lista: Lista; ate: number; entrada: unknown; erro: string }[] = [];
  for (const nome of ['v1', 'v2'] as const) {
    const v = nome === 'v1' ? 1 : 2;
    const l = listas[nome];
    const r = (caso: string, n: number, entrada: unknown, erro: string) => recusadas.push({ nome: caso, lista: nome, ate: n, entrada, erro });
    const de = (n: number, q: Nome, c: CamposDaEntrada) => montar(v, l.slice(0, n), q, 'guarda', c);
    r('quem não é o dono', 3, de(3, 'bia', guarda(NO)), 'quem');
    r('quem não é da lista', 3, de(3, 'caio', guarda(NO)), 'quem');
    r('quem já guarda', 4, de(4, 'ana', guarda(NO)), 'regra');
    r('tirar quem não guarda', 3, de(3, 'ana', guarda(NO, false)), 'regra');
    r('tirar de novo', 6, de(6, 'ana', guarda(NO, false)), 'regra');
    r('o dono', 3, de(3, 'ana', guarda(gente.ana.endereco)), 'regra');
    r('um membro', 3, de(3, 'ana', guarda(gente.bia.endereco)), 'regra');
    r('quem guarda entra por um convite', 9, montar(v, l, 'caio', 'aceita', { pessoa: pub('caio'), papel: 'leitor', ...(v === 2 ? { escopos: ['*'] } : {}), alvo: 8, segredo: paraBase64url(segredo(1)) }), 'regra');
    const certa = de(3, 'ana', guarda(NO)) as unknown as Record<string, unknown>;
    r('o nó trocado depois de assinado', 3, { ...certa, guarda: { no: OUTRO, vale: true } }, 'assinatura');
    r('sem o campo', 3, (({ guarda: _, ...resto }) => resto)(certa), 'formato');
    r('o campo vazio', 3, { ...certa, guarda: null }, 'formato');
    r('um endereço em maiúsculas', 3, { ...certa, guarda: { no: NO.toUpperCase(), vale: true } }, 'formato');
    r('um endereço curto', 3, { ...certa, guarda: { no: NO.slice(1), vale: true } }, 'formato');
    r('vale que não é sim nem não', 3, { ...certa, guarda: { no: NO, vale: 1 } }, 'formato');
    r('um campo a mais no nó', 3, { ...certa, guarda: { no: NO, vale: true, nome: 'x' } }, 'formato');
    r('com o campo de outra ação', 3, { ...certa, papel: 'leitor' }, 'formato');
    r('com chaves', 3, { ...certa, chaves: [{ para: gente.bia.endereco, ...(v === 2 ? { escopo: 'abertos' } : {}), epoca: v === 2 ? g : 0, geracao: 1, caixa: paraBase64url(semente(80, 0xe7)) }] }, 'formato');
    r('o campo noutra ação', 3, { ...montar(v, l.slice(0, 3), 'ana', 'cancela', { alvo: 2 }), ...guarda(NO) }, 'formato');
    r('com o marco junto', 3, { ...certa, marco: [] }, 'formato');
  }
  const semArvore = (({ arvore: _, ...resto }) => resto)(montar(2, listas.v2.slice(0, 3), 'ana', 'guarda', guarda(NO)) as unknown as Record<string, unknown>);
  recusadas.push({ nome: 'v: 2 sem o campo arvore', lista: 'v2', ate: 3, entrada: semArvore, erro: 'formato' });
  const guardas = (l: readonly EntradaDeMembros[]) =>
    l.map((_, i) => {
      const s = lerRegistro(espaco, l.slice(0, i + 1));
      if (!s.ok || !s.estado) throw new Error(`a lista não confere na ${i + 1}: ${s.ok ? 'vazia' : s.erro}`);
      return [...s.estado.guardas].sort();
    });
  return {
    versao: 1,
    nota: 'As sementes são de teste. `guardas[i]`: quem guarda o espaço depois da entrada i + 1, em ordem (README de membros §10).',
    espaco,
    sal,
    listas: { v1: { registro: listas.v1, ids: listas.v1.map(idDaEntrada), guardas: guardas(listas.v1) }, v2: { registro: listas.v2, ids: listas.v2.map(idDaEntrada), guardas: guardas(listas.v2) } },
    recusadas,
  };
}

type Casos = ReturnType<typeof gerar>;
const texto = (x: unknown) => new TextDecoder().decode(bytesCanonicos(x as never));
if (process.env['EKFRASE_GERAR_CASOS'] === '1') writeFileSync(ARQUIVO, `${JSON.stringify(gerar(), null, 2)}\n`);

describe('a ação guarda: os casos congelados', () => {
  const k = JSON.parse(readFileSync(ARQUIVO, 'utf8')) as Casos;
  const estado = (l: Lista, n: number): EstadoDosMembros => {
    const s = lerRegistro(k.espaco, k.listas[l].registro.slice(0, n));
    if (!s.ok || !s.estado) throw new Error(`${l} ${n}`);
    return s.estado;
  };

  it('o mesmo código dá os mesmos bytes', () => {
    expect(texto(k)).toBe(texto(JSON.parse(JSON.stringify(gerar()))));
    for (const l of ['v1', 'v2'] as const) expect(relerRegistroGuardado(k.espaco, k.listas[l].registro)).toEqual(lerRegistro(k.espaco, k.listas[l].registro));
  });

  it('quem guarda depois de cada entrada', () => {
    for (const l of ['v1', 'v2'] as const)
      expect(k.listas[l].guardas.map((x) => x.length)).toEqual([0, 0, 0, 1, 2, 1, 2, 2, 3]);
    expect(k.listas.v1.guardas[5]).toEqual([OUTRO]);
  });

  it('cada entrada recusada dá o erro do arquivo', () => {
    for (const x of k.recusadas) expect([x.nome, x.lista, cabeNoRegistro(estado(x.lista, x.ate), k.espaco, x.entrada)]).toEqual([x.nome, x.lista, { ok: false, erro: x.erro }]);
  });

  const php = existsSync('C:/xampp/php/php.exe') ? 'C:/xampp/php/php.exe' : 'php';
  const temSodium = (() => {
    const r = spawnSync(php, ['-r', "exit(extension_loaded('sodium') ? 0 : 1);"], { encoding: 'utf8' });
    return !r.error && r.status === 0;
  })();
  const src = fileURLToPath(new URL('../ponte/src/', import.meta.url)).replace(/\\/g, '/');
  it.skipIf(!temSodium)('a ponte (PHP) dá as mesmas respostas', () => {
    const codigo = `
      foreach (['Nucleo.php', 'Chaves.php', 'Ciclo.php', 'Marco.php', 'Sincronia.php', 'Membros.php'] as $f) { require '${src}' . $f; }
      use Ekfrase\\Ponte\\Membros;
      $k = json_decode(stream_get_contents(STDIN), true);
      $estados = []; $guardas = [];
      foreach ($k['listas'] as $nome => $l) {
        $s = null;
        foreach ($l['registro'] as $i => $x) {
          $lida = Membros::ler($x);
          $s = is_string($lida) ? $lida : Membros::aplicar($s, $lida, $k['espaco']);
          if (is_string($s)) { exit("$nome na " . ($i + 1) . ": $s"); }
          $estados[$nome][$i + 1] = $s;
          $quem = array_map('strval', array_keys($s['guardas']));
          sort($quem, SORT_STRING);
          $guardas[$nome][] = $quem;
        }
      }
      echo json_encode(['guardas' => $guardas, 'recusadas' => array_map(static function (array $x) use ($estados, $k) {
        $l = Membros::ler($x['entrada']);
        $s = is_string($l) ? $l : Membros::aplicar($estados[$x['lista']][$x['ate']], $l, $k['espaco']);
        return is_string($s) ? $s : 'aceita';
      }, $k['recusadas'])]);`;
    const r = spawnSync(php, ['-r', codigo], { input: JSON.stringify(k), encoding: 'utf8', maxBuffer: 1 << 26 });
    expect(r.stderr).toBe('');
    const s = JSON.parse(r.stdout) as { guardas: unknown; recusadas: string[] };
    expect(s.guardas).toEqual({ v1: k.listas.v1.guardas, v2: k.listas.v2.guardas });
    expect(k.recusadas.map((x, i) => [x.nome, x.lista, s.recusadas[i]])).toEqual(k.recusadas.map((x) => [x.nome, x.lista, x.erro]));
  });
});

describe('quem guarda não lê nem escreve', () => {
  const estadoDe = (l: readonly EntradaDeMembros[]): EstadoDosMembros => {
    const r = lerRegistro(espaco, l);
    if (!r.ok || !r.estado) throw new Error(r.ok ? 'vazia' : r.erro);
    return r.estado;
  };

  it('não é membro, não recebe chave, e entrar nem sair muda época nenhuma', () => {
    const l = lista(2);
    const [antes, com] = [estadoDe(l.slice(0, 3)), estadoDe(l.slice(0, 4))];
    expect([...com.guardas]).toEqual([NO]);
    expect(com.membros.has(NO)).toBe(false);
    expect(papelNoEspaco(com, NO)).toBeNull();
    expect([com.epocas, com.entregas, com.membros]).toEqual([antes.epocas, antes.entregas, antes.membros]);
    // uma entrega para ele é recusada como a de qualquer um de fora
    const chave = novaChaveDeDocumento('abertos');
    const caixa = { ...entregarParaMim({ ...chave, epoca: g }, NO, 1, ap(0xa1).publicas.cifrar), escopo: 'abertos' };
    expect(cabeNoRegistro(com, espaco, montar(2, l.slice(0, 4), 'ana', 'papel', { pessoa: pub('bia'), papel: 'admin', escopos: ['*'], chaves: [caixa] }))).toEqual({ ok: false, erro: 'regra' });
  });

  it('o que ele assina não passa no porteiro', () => {
    const no = ap(0xa1);
    const s = estadoDe(lista(2));
    const p = new PorteiroDoEspaco(s.dono.endereco);
    p.usarLista(s);
    p.apresentar(apresentarAparelho(no, no, 'eu mesmo'));
    expect(p.aparelho(no.endereco).ok).toBe(false);
  });

  it(`até ${GUARDAS_MAXIMO} por espaço`, () => {
    const l = lista(1).slice(0, 1);
    for (let i = 0; i < GUARDAS_MAXIMO; i++) l.push(montar(1, l, 'ana', 'guarda', guarda(String(i).padStart(32, '0'))));
    const cheia = estadoDe(l);
    expect(cheia.guardas.size).toBe(GUARDAS_MAXIMO);
    expect(cabeNoRegistro(cheia, espaco, montar(1, l, 'ana', 'guarda', guarda(NO)))).toEqual({ ok: false, erro: 'regra' });
    expect(cabeNoRegistro(cheia, espaco, montar(1, l, 'ana', 'guarda', guarda('0'.repeat(32), false))).ok).toBe(true);
  });

  it('no ramo que perdeu, o aparelho da dona refaz só o que ainda falta', () => {
    const comum = lista(2).slice(0, 3);
    const perdeu = [...comum];
    for (const c of [guarda(NO), guarda(OUTRO), guarda(OUTRO, false), guarda(gente.caio.endereco)]) perdeu.push(montar(2, perdeu, 'ana', 'guarda', c));
    const ficou = [...comum];
    ficou.push(montar(2, ficou, 'ana', 'convite', { papel: 'leitor', escopos: ['*'], codigo: codigoDoSegredo(segredo(1)), ate }));
    ficou.push(montar(2, ficou, 'caio', 'aceita', { pessoa: pub('caio'), papel: 'leitor', escopos: ['*'], alvo: 4, segredo: paraBase64url(segredo(1)) }));
    expect(escolherRamo(ficou, perdeu).comum).toBe(3);
    // o segundo nó entrou e saiu, e quem virou membro não guarda
    expect(oQueRefazer(estadoDe(ficou), perdeu.slice(3), aparelhos.ana.endereco)).toEqual([{ acao: 'guarda', guarda: { no: NO, vale: true } }]);
    expect(oQueRefazer(estadoDe(ficou), perdeu.slice(3), aparelhos.bia.endereco)).toEqual([]);
  });
});
