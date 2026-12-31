// SPDX-License-Identifier: AGPL-3.0-or-later

/**
 * Os documentos (`docs/…`), com as mesmas respostas da ponte (`docs/protocolo/transporte/` §5). O servidor guarda e devolve
 * envelopes cifrados: um espaço tem um contador, que anda a cada envelope aceito, e cada aparelho pergunta o que veio depois do
 * número que ele já tem. A rota inteira roda sem outro pedido no meio, e por isso as gravações de uma conta vão uma por vez.
 */
import { createHash, randomBytes } from 'node:crypto';
import { doBase64url } from '@ekfrase/identidade';
import { ehDocDoEspaco, ehDoCiclo, ENVELOPE_MAXIMO, lerEnvelope, type Envelope, type TipoDeEnvelope } from '@ekfrase/sincronia';
import { acharEspaco, comenta, podeVer, type Espaco } from './acesso.ts';
import { DE_BRASILIA, type Banco } from './banco.ts';
import { Ciclo, doCiclo, FOLGA_DO_CICLO, finsDosEspacos, juntarPedacos } from './ciclo.ts';
import { COTA_DO_ESPACO, cotaCheia, ESPACOS_POR_CONTA, exigirCotaDaConta, exigirTransito, faxina, MB, usar } from './cotas.ts';
import { Guarda } from './guardar.ts';
import { Recusa, type Corpo } from './http.ts';
import { exigirConta, type PedidoDosDocs } from './pedido.ts';

const ENVELOPES_POR_PEDIDO = 200;
const BYTES_POR_PEDIDO = 4 * MB;
const PAGINA_ENVELOPES = 500;
const PAGINA_BYTES = 4 * MB;
/** O maior envelope do `docs/enviar`, e o maior pedaço do `docs/base`. */
const PEDACO = MB;
const PARTES_MAXIMO = 64;
const PRESENCA_SEGUNDOS = 30;
const PRESENCA_BYTES = 16 * 1024;
/** Os documentos abertos ao mesmo tempo num aparelho, e os avisos que uma resposta leva. */
const PRESENCA_DOCS = 10;
const PRESENCA_LISTA = 500;
const FRONTEIRA_DOCS = 200;
const FRONTEIRA_SEQS = 20_000;
/** Com mais envelopes que isto e um buraco no meio, a fronteira não lista os números, e o aparelho manda tudo de novo. */
const SEQS_LISTADAS = 2000;
/** As marcas de apagado, por espaço, para documentos que o servidor nunca guardou. As dos que ele guardava ficam sempre. */
const MARCAS_POR_ESPACO = 100_000;
const DEFINITIVOS_POR_PAGINA = 1000;

/** Os intervalos de um pedido de poda. */
const INTERVALOS_DA_PODA = 1000;

/**
 * A base de agora de um aparelho que ainda é de uma conta membro, sem revogação nem "tirar". A que já podou vale também depois que
 * a conta saiu do espaço ou foi excluída: as mudanças que ela cobre, que ficariam aqui, só existem nela.
 */
const BASE_VIVA = `b.atual = 1 AND (EXISTS (SELECT 1 FROM id_aparelhos a JOIN doc_membros m ON m.conta_id = a.conta_id AND m.espaco_id = b.espaco_id
  WHERE a.endereco = b.aparelho AND a.revogado_em IS NULL AND a.tirado_em IS NULL)
  OR (b.podou > 0 AND NOT EXISTS (SELECT 1 FROM id_aparelhos a WHERE a.endereco = b.aparelho AND (a.revogado_em IS NOT NULL OR a.tirado_em IS NOT NULL))))`;

// ---------- o que veio no pedido ----------

const paraB64 = (b: Uint8Array): string => Buffer.from(b.buffer, b.byteOffset, b.byteLength).toString('base64url');
const textoMaximo = (bytes: number): number => Math.floor((bytes * 4 + 2) / 3);

/** Os bytes de um texto base64url, só na escrita canônica. */
function deB64(v: unknown, maximo: number): Uint8Array | null {
  if (typeof v !== 'string' || v === '' || v.length > textoMaximo(maximo)) return null;
  const b = Buffer.from(v, 'base64url');
  return b.toString('base64url') === v ? new Uint8Array(b.buffer, b.byteOffset, b.byteLength) : null;
}

const docValido = (d: string): boolean => /^[A-Za-z0-9._-]{1,128}$/.test(d);
const inteiro = (v: unknown, min: number, max: number): v is number => typeof v === 'number' && Number.isInteger(v) && v >= min && v <= max;
const id32 = (v: unknown): v is string => typeof v === 'string' && doBase64url(v)?.length === 32;

function numero(v: string | null, padrao: number, min: number, max: number): number {
  if (v === null) return padrao;
  const n = Number(v);
  if (!/^\d{1,18}$/.test(v) || n < min || n > max) throw new Recusa('dados');
  return n;
}

/** A conta da sessão. O dia em que o aparelho apareceu fica anotado, com uma gravação por dia. */
function contaDosDocs(p: PedidoDosDocs): number {
  const conta = exigirConta(p);
  if (p.s.aparelho !== null) {
    p.b.executar(`UPDATE id_aparelhos SET visto_em = datetime('now') WHERE conta_id = ? AND endereco = ? AND visto_em < date('now')`, conta, p.s.aparelho);
  }
  return conta;
}

// ---------- o espaço ----------

/** O nome do espaço de uma pessoa: b64u(SHA-256("ekfrase-espaco" ‖ endereço ‖ sal)). Sem o sal certo, `null`. */
function nomeDaPessoa(endereco: string, sal: unknown): string | null {
  const s = typeof sal === 'string' ? doBase64url(sal) : null;
  if (s?.length !== 16) return null;
  return createHash('sha256').update('ekfrase-espaco').update(Buffer.from(endereco, 'hex')).update(s).digest('base64url');
}

function exigirEspaco(b: Banco, nome: unknown, conta: number): Espaco {
  const esp = acharEspaco(b, nome, conta);
  if (!esp) throw new Recusa('espaco', 404);
  return esp;
}

/** O espaço, que nasce no primeiro envio. O nome tem de ser o da pessoa da conta com aquele sal: ninguém ocupa o de outra. */
function espacoOuNovo(b: Banco, corpo: Corpo, conta: number): Espaco {
  const nome = corpo['espaco'];
  const achado = acharEspaco(b, nome, conta);
  if (achado) return achado;
  const pessoa = b.valor('SELECT endereco FROM id_pessoas WHERE conta_id = ?', conta);
  if (pessoa === null) throw new Recusa('antiga', 409);
  if (nomeDaPessoa(String(pessoa), corpo['sal']) !== nome) throw new Recusa('espaco-alheio', 403);
  if (b.linha('SELECT 1 FROM doc_espacos WHERE nome = ?', nome as string) === null) {
    // os que acabaram (só a casca, com a marca) não contam
    const quantos = b.valor(
      `SELECT COUNT(*) FROM doc_espacos e WHERE e.dono_conta = ? AND NOT EXISTS (SELECT 1 FROM doc_apagados a WHERE a.espaco_id = e.id AND a.doc = '_espaco.' || e.nome)`,
      conta,
    );
    if (Number(quantos) >= ESPACOS_POR_CONTA) throw new Recusa('espacos', 413, { maximo: ESPACOS_POR_CONTA });
    b.transacao(() => {
      const id = b.valor('INSERT INTO doc_espacos (nome, dono_conta) VALUES (?, ?) RETURNING id', nome as string, conta);
      b.executar(`INSERT INTO doc_membros (espaco_id, conta_id, papel) VALUES (?, ?, 'dono')`, id, conta);
    });
  }
  return exigirEspaco(b, nome, conta);
}

/** O ciclo do espaço, com o que já venceu resolvido. */
function cicloDe(p: PedidoDosDocs, esp: Espaco): Ciclo {
  const ciclo = new Ciclo(p.b, esp, p.registrar);
  ciclo.vencer();
  return ciclo;
}

/** Quem está com o fio ao vivo aberto fica sabendo depois da resposta, com tudo já gravado. */
function avisarQueMudou(p: PedidoDosDocs, esp: Espaco, docs: readonly string[]): void {
  if (docs.length > 0) p.depois(() => p.avisar.mudou(esp.nome, new Set(docs)));
}

const contadorDe = (b: Banco, esp: Espaco): number => Number(b.valor('SELECT seq FROM doc_espacos WHERE id = ?', esp.id));
const bytesDe = (b: Banco, esp: Espaco): number => Number(b.valor('SELECT bytes FROM doc_espacos WHERE id = ?', esp.id));

/** As bases que valem, na ordem do servidor. `onde` é texto deste arquivo, com `b.`. */
function basesVivas(b: Banco, esp: Espaco, escondidos: ReadonlySet<string>, onde: string, ...valores: (string | number)[]) {
  return b
    .linhas(`SELECT b.doc, b.id, b.aparelho, b.aseq AS seq, b.tamanho, b.partes FROM doc_bases b WHERE b.espaco_id = ? AND ${onde} AND ${BASE_VIVA} ORDER BY b.seq`, esp.id, ...valores)
    .filter((l) => !escondidos.has(String(l['doc'])) && podeVer(esp, String(l['doc'])));
}

// ---------- as rotas ----------

/** GET docs/espacos: os espaços da conta, com o fim que vale em cada um. O que já acabou para todos os aparelhos não aparece. */
export function espacos(p: PedidoDosDocs): Corpo {
  const conta = contaDosDocs(p);
  const { fins, sairam } = finsDosEspacos(p.b, conta);
  const lista = p.b
    .linhas(`SELECT id, nome, papel, ${DE_BRASILIA('criado_em')} FROM doc_espacos JOIN doc_membros ON espaco_id = id WHERE conta_id = ? ORDER BY id`, conta)
    .filter((l) => !sairam.has(Number(l['id'])))
    .map((l) => {
      const fim = fins.get(Number(l['id']));
      return { espaco: l['nome'], papel: l['papel'], criado_em: l['criado_em'], ...(fim ? { fim } : {}) };
    });
  return { espacos: lista, grava: true, ciclo: 1 };
}

/**
 * POST docs/apagar {espaco, doc?}: só a dona. Sem `doc`, o espaço inteiro sai já. Com ele, fica a marca: o documento some das
 * respostas, não entra mais, e os bytes saem 48 h depois.
 */
export function apagar(p: PedidoDosDocs): Corpo {
  const { b, corpo } = p;
  const conta = contaDosDocs(p);
  const esp = exigirEspaco(b, corpo['espaco'], conta);
  if (esp.dono !== conta) throw new Recusa('dono', 403);
  if (!Object.hasOwn(corpo, 'doc')) {
    b.executar('DELETE FROM doc_espacos WHERE id = ?', esp.id);
    return {};
  }
  const doc = corpo['doc'];
  // o fim do espaço inteiro é só o assinado
  if (typeof doc !== 'string' || !docValido(doc) || ehDocDoEspaco(doc)) throw new Recusa('dados');
  b.transacao(() => {
    const ciclo = cicloDe(p, esp);
    const tinha =
      b.linha('SELECT 1 FROM doc_envelopes WHERE espaco_id = ?1 AND doc = ?2 AND tipo < 5 UNION ALL SELECT 1 FROM doc_bases WHERE espaco_id = ?1 AND doc = ?2 LIMIT 1', esp.id, doc) !== null;
    b.executar('DELETE FROM doc_presenca WHERE espaco_id = ? AND doc = ?', esp.id, doc);
    // sem o teto, a dona encheria a tabela com nomes inventados
    if (tinha || Number(b.valor('SELECT COUNT(*) FROM doc_apagados WHERE espaco_id = ?', esp.id)) < MARCAS_POR_ESPACO) {
      b.executar('INSERT OR IGNORE INTO doc_apagados (espaco_id, doc) VALUES (?, ?)', esp.id, doc);
    }
    if (tinha) ciclo.fimDoServidor(doc, randomBytes(32).toString('base64url'));
  });
  avisarQueMudou(p, esp, [doc]);
  return {};
}

const TIPOS_DO_ENVIO: readonly TipoDeEnvelope[] = ['atualizacao', 'fim', 'volta', 'ciente'];

/** POST docs/enviar {espaco, sal?, envelopes}: as atualizações e o ciclo. Cada envelope tem a sua resposta, na mesma ordem. */
export function enviar(p: PedidoDosDocs): Corpo {
  const { b, corpo } = p;
  const conta = contaDosDocs(p);
  faxina(b, p.registrar);
  const lista = corpo['envelopes'];
  if (!Array.isArray(lista) || lista.length === 0) throw new Recusa('vazio');
  if (lista.length > ENVELOPES_POR_PEDIDO) throw new Recusa('muitos', 400, { maximo: ENVELOPES_POR_PEDIDO });
  const esp = espacoOuNovo(b, corpo, conta);
  let total = 0;
  const itens = lista.map((b64: unknown): Envelope | string => {
    const bytes = deB64(b64, PEDACO);
    if (!bytes) return typeof b64 === 'string' && b64.length > textoMaximo(PEDACO) ? 'grande' : 'formato';
    total += bytes.length;
    return lerEnvelope(bytes) ?? 'formato';
  });
  if (total > BYTES_POR_PEDIDO) throw new Recusa('grande', 413, { maximo: BYTES_POR_PEDIDO });
  usar(b, conta, total);
  const resposta = b.transacao(() => {
    const ciclo = cicloDe(p, esp);
    // com a cota cheia ainda dá para apagar: o pedido que só leva o ciclo tem uma folga
    const folga = itens.every((e) => typeof e !== 'string' && ehDoCiclo(e.tipo)) ? FOLGA_DO_CICLO : 0;
    if (bytesDe(b, esp) + total > COTA_DO_ESPACO + folga) throw cotaCheia();
    exigirCotaDaConta(b, esp.dono, total - folga);
    const guarda = new Guarda(b, esp, ciclo);
    const resultados = itens.map((e): Corpo => {
      if (typeof e === 'string') return { r: 'recusado', motivo: e };
      // o do ciclo que já passou por aqui é `repetido` mesmo que quem o assinou tenha saído do espaço: é assim que o aparelho
      // que ficou fora aprende que as 48 h passaram
      const conhecido = doCiclo(e) ? ciclo.conhecido(e) : null;
      if (conhecido) return conhecido;
      const motivo = guarda.recusa(e, TIPOS_DO_ENVIO);
      return motivo === null ? guarda.gravar(e, 0, conta) : { r: 'recusado', motivo };
    });
    // o que este pedido já deixou vencido (o último ciente que faltava, o fim que chegou tarde)
    ciclo.vencer();
    return { resultados };
  });
  avisarQueMudou(
    p,
    esp,
    itens.flatMap((e, i) => (typeof e !== 'string' && resposta.resultados[i]!['r'] === 'aceito' ? [e.doc] : [])),
  );
  return resposta;
}

/**
 * GET docs/mudancas?espaco=&desde=&limite=: o que veio depois do cursor. A página fecha em 500 envelopes ou 4 MiB. As bases e a
 * atualização grande vêm só pelo nome; os bytes delas saem pelo `docs/base`.
 */
export function mudancas(p: PedidoDosDocs): Corpo {
  const { b, busca } = p;
  const esp = exigirEspaco(b, busca.get('espaco'), contaDosDocs(p));
  const desde = numero(busca.get('desde'), 0, 0, Number.MAX_SAFE_INTEGER);
  const limite = numero(busca.get('limite'), PAGINA_ENVELOPES, 1, PAGINA_ENVELOPES);
  const ciclo = cicloDe(p, esp);
  const escondidos = ciclo.escondidos();
  // primeiro sem os bytes: uma página de 500 envelopes de 1 MiB não cabe na memória à toa
  const linhas = b.linhas('SELECT seq, doc, tipo, aparelho, aseq, id, tamanho, partes FROM doc_envelopes WHERE espaco_id = ? AND seq > ? ORDER BY seq LIMIT ?', esp.id, desde, limite + 1);
  let mais = linhas.length > limite;
  let cursor = desde;
  let soma = 0;
  let pagina: typeof linhas = [];
  for (const l of linhas.slice(0, limite)) {
    const peso = Number(l['partes']) > 0 ? 0 : Number(l['tamanho']);
    if (pagina.length > 0 && soma + peso > PAGINA_BYTES) {
      mais = true;
      break;
    }
    cursor = Number(l['seq']);
    const doc = String(l['doc']);
    if ((Number(l['tipo']) < 5 && escondidos.has(doc)) || !podeVer(esp, doc)) continue;
    pagina.push(l);
    soma += peso;
  }
  if (!mais) cursor = Math.max(cursor, contadorDe(b, esp));
  // os fins que ficaram definitivos no trecho; se passam do teto, a página fecha no último deles
  let definitivos = ciclo.definitivos(desde, cursor, DEFINITIVOS_POR_PAGINA + 1);
  if (definitivos.length > DEFINITIVOS_POR_PAGINA) {
    definitivos = definitivos.slice(0, DEFINITIVOS_POR_PAGINA);
    cursor = definitivos.at(-1)!.seq;
    mais = true;
    pagina = pagina.filter((l) => Number(l['seq']) <= cursor);
  }
  return {
    envelopes: pagina.map((l) =>
      Number(l['partes']) > 0
        ? { seq: l['seq'], doc: l['doc'], id: l['id'], aparelho: l['aparelho'], aseq: l['aseq'], tamanho: l['tamanho'], partes: l['partes'] }
        : { seq: l['seq'], b: paraB64(b.valor('SELECT bytes FROM doc_envelopes WHERE espaco_id = ? AND seq = ?', esp.id, l['seq']!) as Uint8Array) },
    ),
    cursor,
    mais,
    bases: basesVivas(b, esp, escondidos, 'b.seq > ? AND b.seq <= ?', desde, cursor),
    definitivos: definitivos.filter((f) => podeVer(esp, f.doc)).map(({ doc, fim }) => ({ doc, fim })),
  };
}

interface NaFronteira {
  readonly aparelho: string;
  readonly ate: number;
  readonly n: number;
  readonly podou?: number;
  readonly seqs?: number[];
}

/**
 * O que há de um documento, por aparelho: o maior número, quantos são e, se falta algum no meio, quais. O que o aparelho podou conta
 * como presente: de 1 a `podou`, o que não está guardado está na base dele.
 */
function aparelhosDoDoc(b: Banco, esp: Espaco, doc: string, escondido: boolean): readonly NaFronteira[] {
  // do que a dona apagou pelo docs/apagar só aparece o ciclo
  const sql = escondido
    ? 'SELECT aparelho, aseq FROM doc_envelopes WHERE espaco_id = ?1 AND doc = ?2 AND tipo >= 5'
    : `SELECT aparelho, aseq FROM doc_envelopes WHERE espaco_id = ?1 AND doc = ?2 UNION ALL SELECT b.aparelho, b.aseq FROM doc_bases b WHERE b.espaco_id = ?1 AND b.doc = ?2 AND ${BASE_VIVA}`;
  const podas = new Map(
    escondido ? [] : b.linhas(`SELECT b.aparelho, b.podou FROM doc_bases b WHERE b.espaco_id = ? AND b.doc = ? AND b.podou > 0 AND ${BASE_VIVA}`, esp.id, doc).map((l) => [String(l['aparelho']), Number(l['podou'])]),
  );
  return b.linhas(`SELECT aparelho, MAX(aseq) AS ate, COUNT(*) AS n FROM (${sql}) GROUP BY aparelho ORDER BY aparelho`, esp.id, doc).map((l) => {
    const aparelho = String(l['aparelho']);
    const ate = Number(l['ate']);
    const podou = podas.get(aparelho) ?? 0;
    const acima = podou === 0 ? Number(l['n']) : Number(b.valor(`SELECT COUNT(*) FROM (${sql}) WHERE aparelho = ?3 AND aseq > ?4`, esp.id, doc, aparelho, podou));
    const item = { aparelho, ate, n: podou + acima, ...(podou > 0 ? { podou } : {}) };
    if (item.n === ate || acima > SEQS_LISTADAS) return item;
    return { ...item, seqs: b.linhas(`SELECT aseq FROM (${sql}) WHERE aparelho = ?3 AND aseq > ?4 ORDER BY aseq`, esp.id, doc, aparelho, podou).map((s) => Number(s['aseq'])) };
  });
}

/** GET docs/fronteira?espaco=&depois=: o que o servidor tem, por documento e aparelho, em páginas. */
export function fronteira(p: PedidoDosDocs): Corpo {
  const { b, busca } = p;
  const esp = exigirEspaco(b, busca.get('espaco'), contaDosDocs(p));
  const depois = busca.get('depois') ?? '';
  if (depois !== '' && !docValido(depois)) throw new Recusa('dados');
  faxina(b, p.registrar, esp.id);
  const ciclo = cicloDe(p, esp);
  const escondidos = ciclo.escondidos();
  const docs: Corpo[] = [];
  let listados = 0;
  let mais = false;
  for (let doc = depois; ; ) {
    const proximo = b.valor(
      `SELECT MIN(doc) FROM (SELECT * FROM (SELECT doc FROM doc_envelopes WHERE espaco_id = ?1 AND doc > ?2 ORDER BY doc LIMIT 1)
         UNION ALL SELECT * FROM (SELECT doc FROM doc_bases WHERE espaco_id = ?1 AND doc > ?2 ORDER BY doc LIMIT 1))`,
      esp.id,
      doc,
    );
    if (proximo === null) break;
    doc = String(proximo);
    if (!podeVer(esp, doc)) continue;
    const aparelhos = aparelhosDoDoc(b, esp, doc, escondidos.has(doc));
    if (aparelhos.length === 0) continue;
    // a página está cheia, e há mais um: ele abre a seguinte
    if (docs.length === FRONTEIRA_DOCS || listados > FRONTEIRA_SEQS) {
      mais = true;
      break;
    }
    listados += aparelhos.reduce((s, a) => s + (a.seqs?.length ?? 0), 0);
    const definitivo = ciclo.definitivosDe(doc);
    const bases = basesVivas(b, esp, escondidos, 'b.doc = ?', doc).map(({ doc: _, ...base }) => base);
    docs.push({ doc, aparelhos, bases, ...(definitivo.length > 0 ? { definitivo } : {}) });
  }
  return {
    docs,
    mais,
    depois: docs.at(-1)?.['doc'] ?? '',
    cursor: contadorDe(b, esp),
    pedaco: PEDACO,
    envelopes_por_pedido: ENVELOPES_POR_PEDIDO,
    bytes_por_pedido: BYTES_POR_PEDIDO,
    ciclo: 1,
    // aceita a base de quem só escreve ou comenta, e o `docs/podar`
    poda: 1,
  };
}

const TIPOS_EM_PEDACOS = ['base', 'atualizacao', 'fim'] as const;
type TipoEmPedacos = (typeof TIPOS_EM_PEDACOS)[number];

/** O documento de um envelope em pedaços já guardado inteiro (os pedaços dele não mudam mais); `null` = ainda não está. */
const guardadoEmPedacos = (b: Banco, espaco: number, id: string) =>
  b.linha('SELECT doc, 2 AS tipo FROM doc_bases WHERE espaco_id = ?1 AND id = ?2 UNION ALL SELECT doc, tipo FROM doc_envelopes WHERE espaco_id = ?1 AND id = ?2 AND partes > 0 LIMIT 1', espaco, id);

/**
 * POST docs/base {espaco, sal?, tipo?, id, parte, partes, b}: um pedaço de uma base, ou de uma atualização ou de um fim grandes
 * demais para o `docs/enviar`. Com o último, o envelope inteiro (o SHA-256 dele é o `id`) passa pelas conferências de sempre.
 */
export function enviarBase(p: PedidoDosDocs): Corpo {
  const { b, corpo } = p;
  const conta = contaDosDocs(p);
  faxina(b, p.registrar);
  const tipo = (corpo['tipo'] ?? 'base') as TipoEmPedacos;
  if (!TIPOS_EM_PEDACOS.includes(tipo)) throw new Recusa('dados');
  const esp = espacoOuNovo(b, corpo, conta);
  // se ele escreve naquele documento (e, no fim, se pode apagar), quem decide é a conferência do envelope inteiro
  if (!comenta(esp)) throw new Recusa('sem-permissao', 403);
  const { id, parte, partes } = corpo;
  if (!id32(id) || !inteiro(partes, 1, PARTES_MAXIMO) || !inteiro(parte, 0, partes - 1)) throw new Recusa('dados');
  const bytes = deB64(corpo['b'], PEDACO);
  if (!bytes) throw new Recusa('dados');
  usar(b, conta, bytes.length);
  const resposta = b.transacao((): Corpo => {
    const ciclo = cicloDe(p, esp);
    const guardado = guardadoEmPedacos(b, esp.id, id);
    if (guardado) {
      // o que ainda espera as 48 h de um docs/apagar já não existe para os aparelhos
      if (Number(guardado['tipo']) < 5 && ciclo.escondidos().has(String(guardado['doc']))) return { completa: true, r: 'recusado', motivo: 'apagado' };
      const tinha = b.valor('SELECT bytes FROM doc_base_pedacos WHERE espaco_id = ? AND id = ? AND parte = ?', esp.id, id, parte);
      return { completa: true, ...(tinha === null || Buffer.compare(tinha as Uint8Array, bytes) === 0 ? { r: 'repetido', id } : { r: 'recusado', motivo: 'formato' }) };
    }
    const folga = tipo === 'fim' ? FOLGA_DO_CICLO : 0;
    exigirTransito(b, conta, esp.id, id, bytes.length);
    exigirCotaDaConta(b, esp.dono, bytes.length - folga);
    if (bytesDe(b, esp) + bytes.length > COTA_DO_ESPACO + folga) return { completa: true, r: 'recusado', motivo: 'cota' };
    b.executar(
      'REPLACE INTO doc_base_pedacos (espaco_id, id, parte, partes, conta_id, tamanho, bytes) VALUES (?, ?, ?, ?, ?, ?, ?)',
      esp.id,
      id,
      parte,
      partes,
      conta,
      bytes.length,
      bytes,
    );
    const chegou = b.linha('SELECT COUNT(*) AS n, SUM(tamanho) AS t FROM doc_base_pedacos WHERE espaco_id = ? AND id = ? AND partes = ?', esp.id, id, partes)!;
    if (Number(chegou['n']) < partes) return { completa: false };
    // o resto de um envio de antes, cortado noutra conta de partes
    b.executar('DELETE FROM doc_base_pedacos WHERE espaco_id = ? AND id = ? AND partes <> ?', esp.id, id, partes);
    const r = Number(chegou['t']) > ENVELOPE_MAXIMO ? { r: 'recusado', motivo: 'formato' } : guardarInteiro(b, esp, ciclo, tipo, id, partes, conta);
    // recusado, ou repetido (a atualização pequena já guardada inteira): os pedaços não ficam
    if (r['r'] !== 'aceito' && !guardadoEmPedacos(b, esp.id, id)) b.executar('DELETE FROM doc_base_pedacos WHERE espaco_id = ? AND id = ?', esp.id, id);
    ciclo.vencer();
    return { completa: true, ...r };
  });
  if (resposta['r'] === 'aceito') avisarQueMudou(p, esp, [String(guardadoEmPedacos(b, esp.id, id)?.['doc'])]);
  return resposta;
}

/** Os intervalos `[de, até]` de um pedido, em ordem, sem se tocar e todos abaixo de `teto`; senão, `null`. */
function intervalos(v: unknown, teto: number): readonly (readonly [number, number])[] | null {
  if (!Array.isArray(v) || v.length === 0 || v.length > INTERVALOS_DA_PODA) return null;
  let livre = 1;
  for (const x of v as unknown[]) {
    if (!Array.isArray(x) || x.length !== 2 || !inteiro(x[0], livre, teto - 1) || !inteiro(x[1], x[0], teto - 1)) return null;
    livre = x[1] + 2;
  }
  return v as [number, number][];
}

/**
 * POST docs/podar {espaco, doc, base, sai}: o aparelho desta sessão pede para apagar as mudanças DELE que a base de agora dele cobre
 * (`docs/protocolo/envelopes/` §3.1). O servidor não abre a base: ela leva tudo o que o próprio aparelho escreveu antes dela, e só ele
 * responde por isso. O que o pedido não cita tem de estar guardado aqui (`falta`): depois da poda, todo número até a base ou está na
 * base ou está aqui.
 */
export function podar(p: PedidoDosDocs): Corpo {
  const { b, corpo } = p;
  const conta = contaDosDocs(p);
  const esp = exigirEspaco(b, corpo['espaco'], conta);
  const { doc, base: id, sai: pedidos } = corpo;
  if (typeof doc !== 'string' || !docValido(doc) || ehDocDoEspaco(doc) || !id32(id)) throw new Recusa('dados');
  const { aparelho } = p.s;
  if (aparelho === null || b.linha('SELECT 1 FROM id_aparelhos WHERE conta_id = ? AND endereco = ? AND revogado_em IS NULL AND tirado_em IS NULL', conta, aparelho) === null) {
    throw new Recusa('aparelho', 403);
  }
  return b.transacao((): Corpo => {
    const ciclo = cicloDe(p, esp);
    if (ciclo.temFimQueVale(doc)) throw new Recusa('fim', 409);
    const daqui = [esp.id, doc, aparelho] as const;
    const base = b.linha('SELECT aseq, podou FROM doc_bases WHERE espaco_id = ? AND doc = ? AND aparelho = ? AND id = ? AND atual = 1', ...daqui, id);
    if (!base) throw new Recusa('base', 409);
    const seq = Number(base['aseq']);
    const sai = intervalos(pedidos, seq);
    if (!sai) throw new Recusa('dados');
    const deste = 'espaco_id = ? AND doc = ? AND aparelho = ? AND aseq BETWEEN ? AND ?';
    let livre = 1;
    for (const [de, ate] of [...sai, [seq, seq] as const]) {
      if (de > livre && Number(b.valor(`SELECT COUNT(*) FROM doc_envelopes WHERE ${deste}`, ...daqui, livre, de - 1)) !== de - livre) throw new Recusa('falta', 409);
      livre = ate + 1;
    }
    let bytes = 0;
    for (const [de, ate] of sai) {
      const onde = [...daqui, de, ate] as const;
      bytes += Number(b.valor(`SELECT COALESCE(SUM(tamanho), 0) FROM doc_envelopes WHERE ${deste} AND tipo < 5`, ...onde));
      b.executar(`DELETE FROM doc_base_pedacos WHERE espaco_id = ? AND id IN (SELECT id FROM doc_envelopes WHERE ${deste} AND tipo < 5 AND partes > 0)`, esp.id, ...onde);
      b.executar(`DELETE FROM doc_envelopes WHERE ${deste} AND tipo < 5`, ...onde);
    }
    ciclo.devolver(bytes);
    b.executar('UPDATE doc_bases SET podou = ? WHERE espaco_id = ? AND doc = ? AND aparelho = ? AND aseq = ?', seq - 1, ...daqui, seq);
    return { podou: seq - 1 };
  });
}

/** Todos os pedaços chegaram: o envelope é conferido e entra. */
function guardarInteiro(b: Banco, esp: Espaco, ciclo: Ciclo, tipo: TipoEmPedacos, id: string, partes: number, conta: number): Corpo {
  const inteiro = juntarPedacos(b, esp.id, id);
  if (createHash('sha256').update(inteiro).digest('base64url') !== id) return { r: 'recusado', motivo: 'formato' };
  const e = lerEnvelope(inteiro);
  const guarda = new Guarda(b, esp, ciclo);
  const motivo = guarda.recusa(e, [tipo]);
  if (motivo !== null) return { r: 'recusado', motivo };
  return tipo === 'base' ? guarda.gravarBase(e!, partes) : guarda.gravar(e!, partes, conta);
}

/** GET docs/base?espaco=&doc=: as bases do documento; com `&id=&parte=`, um pedaço de uma delas ou de uma atualização grande. */
export function base(p: PedidoDosDocs): Corpo {
  const { b, busca } = p;
  const esp = exigirEspaco(b, busca.get('espaco'), contaDosDocs(p));
  const doc = busca.get('doc');
  if (doc === null || !docValido(doc)) throw new Recusa('dados');
  const pedida = busca.get('parte');
  const escondidos = new Ciclo(b, esp, p.registrar).escondidos();
  const bases = basesVivas(b, esp, escondidos, 'b.doc = ?', doc);
  if (pedida === null) return { bases: bases.map(({ doc: _, ...l }) => l) };
  if (!podeVer(esp, doc)) throw new Recusa('parte', 404);
  const parte = numero(pedida, 0, 0, PARTES_MAXIMO - 1);
  const id = busca.get('id');
  if (!id32(id)) throw new Recusa('dados');
  const vale =
    bases.some((l) => l['id'] === id) ||
    b.linha(`SELECT 1 FROM doc_envelopes WHERE espaco_id = ? AND id = ? AND doc = ? AND partes > 0${escondidos.has(doc) ? ' AND tipo >= 5' : ''}`, esp.id, id, doc) !== null;
  const bytes = vale ? b.valor('SELECT bytes FROM doc_base_pedacos WHERE espaco_id = ? AND id = ? AND parte = ?', esp.id, id, parte) : null;
  if (bytes === null) throw new Recusa('parte', 404);
  return { b: paraB64(bytes as Uint8Array) };
}

/** POST docs/presenca {espaco, envelope}: "este aparelho está com este documento aberto", que vale 30 s. */
export function avisarPresenca(p: PedidoDosDocs): Corpo {
  const { b, corpo } = p;
  const esp = exigirEspaco(b, corpo['espaco'], contaDosDocs(p));
  const bytes = deB64(corpo['envelope'], PRESENCA_BYTES);
  const e = bytes && lerEnvelope(bytes);
  if (!e) throw new Recusa('formato');
  const resposta = b.transacaoPassageira(() => {
    const ciclo = new Ciclo(b, esp, p.registrar);
    const motivo = new Guarda(b, esp, ciclo).recusa(e, ['presenca']);
    if (motivo !== null) throw new Recusa(motivo, motivo === 'formato' || motivo === 'tipo' ? 400 : motivo === 'apagado' ? 410 : 403);
    const acabou = ciclo.acabou(e);
    if (acabou) throw new Recusa(acabou.motivo, 410, acabou.fim === undefined ? {} : { fim: acabou.fim });
    b.executar(`DELETE FROM doc_presenca WHERE espaco_id = ? AND expira_em < datetime('now')`, esp.id);
    const outros = b.valor('SELECT COUNT(*) FROM doc_presenca WHERE espaco_id = ? AND aparelho = ? AND doc <> ?', esp.id, e.aparelho, e.doc);
    if (Number(outros) >= PRESENCA_DOCS) throw new Recusa('muitos', 429, { maximo: PRESENCA_DOCS });
    b.executar(
      `REPLACE INTO doc_presenca (espaco_id, doc, aparelho, expira_em, bytes) VALUES (?, ?, ?, datetime('now', '+${PRESENCA_SEGUNDOS} seconds'), ?)`,
      esp.id,
      e.doc,
      e.aparelho,
      bytes,
    );
    return { vale: PRESENCA_SEGUNDOS };
  });
  p.depois(() => p.avisar.presenca(esp.nome, e.doc, e.aparelho, bytes));
  return resposta;
}

/** GET docs/presenca?espaco=: os avisos que ainda valem. */
export function presenca(p: PedidoDosDocs): Corpo {
  const { b, busca } = p;
  const esp = exigirEspaco(b, busca.get('espaco'), contaDosDocs(p));
  const lista = b
    .linhas(`SELECT doc, aparelho FROM doc_presenca WHERE espaco_id = ? AND expira_em >= datetime('now') ORDER BY doc, aparelho`, esp.id)
    .filter((l) => podeVer(esp, String(l['doc'])))
    .slice(0, PRESENCA_LISTA);
  return {
    presenca: lista.map((l) => ({
      doc: l['doc'],
      aparelho: l['aparelho'],
      b: paraB64(b.valor('SELECT bytes FROM doc_presenca WHERE espaco_id = ? AND doc = ? AND aparelho = ?', esp.id, l['doc']!, l['aparelho']!) as Uint8Array),
    })),
  };
}
