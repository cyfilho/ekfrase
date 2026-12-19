// SPDX-License-Identifier: MPL-2.0

/**
 * O WRITER NO NÚCLEO, NO NAVEGADOR (X8-2; `docs/writer/PLANO.md` §14.5 e §14.6): monta as `DependenciasDoWriter` da
 * `EscritaNoNucleo` com o que é do navegador, como o `navegador.ts` do Notas.
 *
 * - **Com a conta** (as chaves abertas aqui, ou as lembradas sem rede): o IndexedDB da pessoa (`ekfrase-docs:<pessoa>`, o
 *   mesmo do Notas e do Maker), o porteiro com os aparelhos da conta, as abas, a `TransportePonte`, a nuvem pela
 *   `docs/fronteira` e o apagar pela `docs/apagar`.
 * - **Sem conta:** uma identidade SÓ DESTE APARELHO, própria do Writer (`ekfrase.writer.local`): a do Notas sai quando as
 *   notas vão para a conta e levaria junto os textos.
 * - **O cantinho do aparelho** (`LocalDoAparelho`: a meta do dia e a escrita de cada dia) no `localStorage`, por dono.
 * - **O árbitro da passagem** pela ponte (`escrita/migracao`; `docs/writer/protocolo/servidor/README.md`).
 *
 * **A PORTA (§14.5):** com conta, o núcleo só abre quando a ponte diz `grava` (o interruptor `docs_para_todos`, ou a
 * equipe) ou quando este navegador já passou antes (`ekfrase.writer.nucleo.<pessoa>`: daí em diante, nunca volta). Sem
 * conta, quando a `escrita/servidor` diz `nucleo: true` (visto uma vez, fica lembrado). Fora disso, o Writer de hoje.
 *
 * **Na casca do computador e no Writer OS (X8-3, §14.8):** os documentos vão ao SQLite cifrado da pasta (o `docs-<pessoa>.db`,
 * pelo `ArmazemPelaPonte`, como as notas) e o que aqui fica no `localStorage` (as marcas da passagem, a identidade sem conta,
 * o cantinho, os cursores) vai ao cofre da pasta (`usarNaCasca`): tudo é da PASTA, cifrado com a senha dela, e não do
 * computador (duas pastas no mesmo computador, ou a mesma pasta num pendrive levado a outro, não se misturam).
 */
import { apresentarAparelho, chaveDeCaixa, conferirCertificado, conferirRevogacao, identidadeDaSemente, novaSementeDeAparelho } from '@ekfrase/identidade';
import { chaves, noApp, ponte, telaNoApp } from '@ekfrase/interface';
import { ArmazemIndexedDB, canalDoNavegador, Lider, nomeDasAbas, PorteiroSimples, type Armazem as ArmazemDeDocs, type Porteiro } from '@ekfrase/sincronia';
import { lembrancaNaMemoria, RESUMO_VAZIO, resumoDoServidor, TransportePonte, type Espaco, type Lembranca, type PedirAPonte, type Resumo } from '@ekfrase/transporte';
import type { EscritaDia } from '@ekfrase/writer-nucleo';
import {
  EscritaNoNucleo,
  lerListaDaPonte,
  type Arbitro,
  type Comeco,
  type ConviteDaPonte,
  type EstadoNaPonte,
  type Guardado,
  type LocalDoAparelho,
  type PonteDosMembros,
} from '@ekfrase/writer-nucleo/nucleo';
import { bytesToHex, hexToBytes, randomBytes } from '@noble/hashes/utils.js';
import { ricoLigado } from './rico-ligado.ts';
import { t } from './textos.ts';

const NUCLEO = 'ekfrase.writer.nucleo.';
const SEM_CONTA = 'sem-conta';
const LOCAL = 'ekfrase.writer.local';
const CANTINHO = 'ekfrase.writer.cantinho.';
const CURSOR = 'ekfrase.docs.cursor.';

/** Onde guardar os textos pequenos do Writer no núcleo: o `localStorage`, ou o cofre da pasta na casca. */
export interface Guarda {
  ler(chave: string): string | null;
  gravar(chave: string, valor: string | null): void;
}

/** De onde vem o armazém dos documentos de uma pessoa (e como apagá-lo): o IndexedDB, ou o SQLite da pasta na casca. */
export interface ArmazensDeDocs {
  abrir(pessoa: string): Promise<ArmazemDeDocs>;
  apagar(pessoa: string): Promise<void>;
}

const guardaDoNavegador: Guarda = {
  ler(chave) {
    try {
      return localStorage.getItem(chave);
    } catch {
      return null;
    }
  },
  gravar(chave, valor) {
    try {
      if (valor === null) localStorage.removeItem(chave);
      else localStorage.setItem(chave, valor);
    } catch {
      // barrado: segue sem lembrar
    }
  },
};

let guarda: Guarda = guardaDoNavegador;
let armazens: ArmazensDeDocs = { abrir: (p) => ArmazemIndexedDB.abrir(p), apagar: (p) => ArmazemIndexedDB.apagarBanco(p) };

/** Na casca: o cofre e o SQLite da pasta no lugar do `localStorage` e do IndexedDB (uma vez, ao carregar). */
export function usarNaCasca(g: Guarda, a: ArmazensDeDocs): void {
  guarda = g;
  armazens = a;
  cursores.clear();
}

const ler = (chave: string): string | null => guarda.ler(chave);
const gravar = (chave: string, valor: string | null): void => guarda.gravar(chave, valor);

// ---------- X9-3: lista de membros na ponte e convite em sessionStorage ----------

/**
 * O texto rico no núcleo (W3, `docs/writer/PLANO.md` §16.9): só com o `ricoLigado` (o `npm run dev` e o build dos testes; no
 * site, na W5). Com ele, a cena nova nasce rica, a de antes é convertida, e a cena rica guarda o aviso para o app antigo no
 * idioma deste aparelho.
 */
const doRico = () => (ricoLigado() ? { rico: true, avisoDaCenaRica: t('writer.rico.aviso') } : {});

const CONVITE_SESSAO = 'ekfrase.writer.convite';

/**
 * O link do convite (`/writer/app/convite#<fragmento>`): guarda o que veio depois do `#` só na `sessionStorage`
 * (esta aba; nunca vai ao servidor nem ao histórico) e limpa o `#` da URL para `/writer/app/convite`.
 */
export function guardarConviteDoEndereco(): void {
  if (telaNoApp('writer')?.[0] !== 'convite') return;
  if (location.hash.length > 1) {
    try {
      sessionStorage.setItem(CONVITE_SESSAO, location.hash.slice(1));
    } catch {
      // barrado: o convite se perde (a pessoa abre o link de novo)
    }
  }
  history.replaceState(null, '', noApp('writer', 'convite') + location.search);
}

export function lerConviteGuardado(): string | null {
  try {
    return sessionStorage.getItem(CONVITE_SESSAO);
  } catch {
    return null;
  }
}

export function guardarConvite(frag: string): void {
  try {
    sessionStorage.setItem(CONVITE_SESSAO, frag);
  } catch {
    // barrado
  }
}

export function limparConviteGuardado(): void {
  try {
    sessionStorage.removeItem(CONVITE_SESSAO);
  } catch {
    // barrado
  }
}

/** A lista de membros de cada história, guardada no navegador ou no cofre da pasta (para abrir sem internet). */
const guardadoDeMembros: Guardado = { ler, gravar };

/** As rotas da lista de membros na ponte (`docs/membros`, `docs/convite`). */
const membrosDaPonte: PonteDosMembros = {
  listar: async (espaco) => {
    const r = await ponte.pedir('GET', `docs/membros?espaco=${encodeURIComponent(espaco)}`);
    if (!r.ok) return r.erro === 'espaco' ? 'fora' : null;
    return lerListaDaPonte(r);
  },
  escrever: async (espaco, entrada) => {
    const r = await ponte.pedir('POST', 'docs/membros', { espaco, entrada });
    return r.ok ? { ok: true } : { ok: false, erro: r.erro };
  },
  convite: async (espaco, n, segredo) => {
    const r = await ponte.pedir<Partial<ConviteDaPonte>>('POST', 'docs/convite', { espaco, n, segredo });
    if (!r.ok || !r.ultimo || typeof r.nome !== 'string') return null;
    return { dono: r.dono, convite: r.convite, ultimo: r.ultimo, nome: r.nome, membro: typeof r.membro === 'string' ? r.membro : null };
  },
};

/** O cursor de cada espaço: só grava quando muda (no cofre da casca, cada gravação vai ao disco). */
const cursores = new Map<string, string | null>();
const lembranca: Lembranca = {
  ler: (c) => {
    if (!cursores.has(c)) cursores.set(c, ler(CURSOR + c));
    return cursores.get(c) ?? null;
  },
  gravar: (c, v) => {
    if (cursores.get(c) === v) return;
    cursores.set(c, v);
    gravar(CURSOR + c, v);
  },
};
const pedir = ponte.pedir as PedirAPonte;
const comSinal = <T>(p: Promise<T>, sinal?: AbortSignal): Promise<T | null> => {
  if (!sinal) return p;
  if (sinal.aborted) return Promise.resolve(null);
  return new Promise<T | null>((resolver, recusar) => {
    let fim = false;
    const parar = () => {
      if (fim) return;
      fim = true;
      resolver(null);
    };
    sinal.addEventListener('abort', parar, { once: true });
    p.then(
      (v) => {
        sinal.removeEventListener('abort', parar);
        if (!fim) {
          fim = true;
          resolver(v);
        }
      },
      (err) => {
        sinal.removeEventListener('abort', parar);
        if (!fim) {
          fim = true;
          recusar(err);
        }
      },
    );
  });
};
const dormir = (ms: number, sinal?: AbortSignal) => {
  if (!sinal) return new Promise<void>((r) => setTimeout(r, ms));
  if (sinal.aborted) return Promise.resolve();
  return new Promise<void>((r) => {
    const t = setTimeout(() => {
      sinal.removeEventListener('abort', parar);
      r();
    }, ms);
    const parar = () => {
      clearTimeout(t);
      r();
    };
    sinal.addEventListener('abort', parar, { once: true });
  });
};
const inteiro = (x: unknown): number | null => (typeof x === 'number' && Number.isSafeInteger(x) && x > 0 ? x : null);

// ---------- o cantinho do aparelho ----------

interface Cantinho {
  config: Record<string, unknown>;
  dias: Record<string, number>;
}

/** O `LocalDoAparelho` no `localStorage` (um por dono). Barrado o armazenamento, fica na memória desta página. */
export class LocalNoNavegador implements LocalDoAparelho {
  readonly #chave: string;
  #memoria: Cantinho | null = null;

  constructor(dono: string) {
    this.#chave = CANTINHO + dono;
  }

  #ler(): Cantinho {
    if (this.#memoria) return this.#memoria;
    try {
      const j = JSON.parse(ler(this.#chave) ?? 'null') as Partial<Cantinho> | null;
      const config = j?.config && typeof j.config === 'object' ? j.config : {};
      const dias: Record<string, number> = {};
      for (const [d, p] of Object.entries(j?.dias && typeof j.dias === 'object' ? j.dias : {})) if (/^\d{4}-\d{2}-\d{2}$/.test(d) && typeof p === 'number' && Number.isFinite(p)) dias[d] = p;
      return { config, dias };
    } catch {
      return { config: {}, dias: {} };
    }
  }

  #gravar(c: Cantinho): void {
    const texto = JSON.stringify(c);
    gravar(this.#chave, texto);
    // barrado o armazenamento, fica na memória desta página
    this.#memoria = ler(this.#chave) === texto ? null : c;
  }

  async lerConfig(chave: string): Promise<unknown> {
    const v = this.#ler().config[chave];
    return v === undefined ? undefined : structuredClone(v);
  }

  async gravarConfig(chave: string, valor: unknown): Promise<void> {
    const c = this.#ler();
    c.config[chave] = structuredClone(valor);
    this.#gravar(c);
  }

  async lerDia(data: string): Promise<EscritaDia | null> {
    const p = this.#ler().dias[data];
    return p === undefined ? null : { data, palavras: p };
  }

  async somarDia(data: string, palavras: number): Promise<void> {
    if (palavras === 0) return;
    const c = this.#ler();
    c.dias[data] = (c.dias[data] ?? 0) + palavras;
    this.#gravar(c);
  }

  async dias(): Promise<EscritaDia[]> {
    return Object.entries(this.#ler().dias)
      .map(([data, palavras]) => ({ data, palavras }))
      .sort((a, b) => (a.data < b.data ? -1 : 1));
  }

  /** Apaga o cantinho (sem conta, depois de levar os textos para a conta). */
  apagar(): void {
    gravar(this.#chave, null);
    this.#memoria = null;
  }
}

// ---------- o árbitro da passagem (a ponte) ----------

/** O `Arbitro` da migração pela ponte (`escrita/migracao`). Nada lança: sem rede, `null`/`false`/`rede`. */
export function arbitroDaPonte(p: PedirAPonte = pedir): Arbitro {
  const enviar = (corpo: Record<string, unknown>) => p('POST', 'escrita/migracao', corpo).catch(() => ({ ok: false as const, erro: 'rede' }));
  const ver = async (): Promise<EstadoNaPonte | null> => {
    const r = await p('GET', 'escrita/migracao').catch(() => null);
    if (!r?.ok) return null;
    const t = inteiro(r['tentativa']);
    if (r['estado'] === 'antigo') return { estado: 'antigo' };
    if (r['estado'] === 'migrando' && t && typeof r['aparelho'] === 'string') return { estado: 'migrando', tentativa: t, aparelho: r['aparelho'], prazo: inteiro(r['prazo']) ?? 0 };
    if (r['estado'] === 'nucleo' && t) return { estado: 'nucleo', tentativa: t, feita: inteiro(r['feita']) ?? 0 };
    return null;
  };
  return {
    ver,
    async comecar(aparelho: string): Promise<Comeco> {
      const r = await enviar({ acao: 'comecar', aparelho });
      if (r.ok) {
        const t = inteiro(r['tentativa']);
        return t ? { ok: true, tentativa: t, prazo: inteiro(r['prazo']) ?? 0 } : { ok: false, erro: 'rede' };
      }
      if (r.erro === 'ocupado') return { ok: false, erro: 'ocupado' };
      if (r.erro === 'feita') {
        const t = inteiro((r as Record<string, unknown>)['tentativa']);
        return t ? { ok: false, erro: 'feita', tentativa: t } : { ok: false, erro: 'feita' };
      }
      // `fechado` (o interruptor desligou no meio), `login`, a rede: tenta de novo depois
      return { ok: false, erro: 'rede' };
    },
    renovar: async (t: number) => (await enviar({ acao: 'renovar', tentativa: t })).ok,
    /**
     * A resposta do `feita` pode se perder depois de a ponte gravar: antes de dizer "não", pergunta à ponte como ficou
     * (dizer "não" a uma passagem feita apagaria da nuvem os documentos que valem).
     */
    async feita(t: number): Promise<boolean> {
      for (let vez = 0; vez < 4; vez++) {
        const r = await enviar({ acao: 'feita', tentativa: t });
        if (r.ok) return true;
        const v = await ver();
        if (v?.estado === 'nucleo' && v.tentativa === t) return true;
        // a ponte respondeu e disse que não (venceu, outra tentativa): é "não" mesmo
        if (r.erro !== 'rede' && v !== null) return false;
        await dormir(1500 * (vez + 1));
      }
      return false;
    },
    async desistir(t: number): Promise<void> {
      await enviar({ acao: 'desistir', tentativa: t });
    },
  };
}

// ---------- a nuvem (o que a ponte tem de um espaço) ----------

type Fronteira = Parameters<typeof resumoDoServidor>[0];

/**
 * O que a nuvem tem de um espaço (`docs/fronteira`, em páginas). O espaço que ainda não existe lá = vazio (nasce no
 * primeiro envio); sem resposta = `null`.
 */
export async function nuvemDaPonte(espaco: Espaco, p: PedirAPonte = pedir): Promise<Resumo | null> {
  const q = encodeURIComponent(espaco.nome);
  const docs: Array<Fronteira['docs'][number]> = [];
  let depois = '';
  for (let pagina = 0; pagina < 1000; pagina++) {
    const r = await p('GET', `docs/fronteira?espaco=${q}${depois ? `&depois=${encodeURIComponent(depois)}` : ''}`).catch(() => null);
    if (!r) return null;
    if (!r.ok) return r.erro === 'espaco' ? RESUMO_VAZIO : null;
    if (Array.isArray(r['docs'])) docs.push(...(r['docs'] as Array<Fronteira['docs'][number]>));
    const proximo = typeof r['depois'] === 'string' ? r['depois'] : '';
    if (r['mais'] !== true || !proximo || proximo <= depois) break;
    depois = proximo;
  }
  return resumoDoServidor({ docs, pedaco: 0, envelopes_por_pedido: 0, bytes_por_pedido: 0 });
}

// ---------- com a conta ----------

const enderecoDoCertificado = (c: unknown): string => {
  const x = conferirCertificado(c);
  return x.ok ? x.aparelho : '';
};

/** Este navegador já passou ao núcleo com esta pessoa (ou sem conta)? Daí em diante, nunca volta ao formato de antes. */
export const jaPassou = (pessoa: string): boolean => ler(NUCLEO + pessoa) !== null;
/** Marca a passagem (só a primeira vez: a data é a de quando ESTE aparelho passou, para a limpeza dos 30 dias, §14.9). */
export const marcarQuePassou = (pessoa: string): void => {
  if (!jaPassou(pessoa)) gravar(NUCLEO + pessoa, String(Date.now()));
};
/** Quando este aparelho passou ao núcleo com esta pessoa (`null` = sem conta; `null` também se não passou). */
export const quandoPassou = (pessoa: string | null): number | null => {
  const n = Number(ler(NUCLEO + (pessoa ?? SEM_CONTA)));
  return Number.isSafeInteger(n) && n > 0 ? n : null;
};

const LIMPO = 'ekfrase.writer.limpo.';
/** O formato de antes deste dono já saiu deste aparelho (§14.9). */
export const formatoDeAntesLimpo = (dono: string): boolean => ler(LIMPO + dono) !== null;
export const marcarFormatoDeAntesLimpo = (dono: string): void => gravar(LIMPO + dono, String(Date.now()));

/**
 * Abre as chaves para os documentos: as da ponte, ou as lembradas deste aparelho quando não há rede (§14.5). Logo depois
 * de entrar, a conta aparece antes de este aparelho estar ligado: espera o `aparelhoPronto` (até 20 s).
 */
async function aparelhoDaConta(conta: number, sinal?: AbortSignal): Promise<chaves.AparelhoParaDocumentos | null> {
  if (sinal?.aborted) return null;
  await Promise.race([chaves.aparelhoPronto(), dormir(20_000, sinal)]);
  if (sinal?.aborted) return null;
  const r = await comSinal(chaves.verChaves(), sinal).catch(() => null);
  if (sinal?.aborted) return null;
  if (!r?.ok && !chaves.estadoDasChaves()) chaves.usarChavesLembradas(conta);
  return chaves.aparelhoParaDocumentos();
}

export interface PortaDaConta {
  readonly pessoa: string;
  /** Este navegador já tinha passado (a ponte nem foi perguntada). */
  readonly passou: boolean;
}

/**
 * A porta, com conta: `null` = fica o Writer de hoje (as chaves não estão abertas aqui, ou a conta não grava documentos e
 * este navegador nunca passou). Nunca lança.
 */
export async function portaDaConta(conta: number, sinal?: AbortSignal): Promise<PortaDaConta | null> {
  try {
    const ap = await aparelhoDaConta(conta, sinal);
    if (!ap || sinal?.aborted) return null;
    if (jaPassou(ap.pessoa)) return { pessoa: ap.pessoa, passou: true };
    const r = await comSinal(pedir('GET', 'docs/espacos'), sinal).catch(() => null);
    if (sinal?.aborted) return null;
    return r?.ok && r['grava'] === true ? { pessoa: ap.pessoa, passou: false } : null;
  } catch {
    return null;
  }
}

/** Liga o Writer da conta no núcleo (depois de a porta abrir). Lança se não der (as chaves, o armazém). */
export async function ligarDaConta(dono: string, local: LocalDoAparelho): Promise<EscritaNoNucleo> {
  const ap = chaves.aparelhoParaDocumentos();
  const publicas = chaves.estadoDasChaves()?.pessoa;
  if (!ap) throw new Error('sem-chaves');
  const armazem: ArmazemDeDocs = await armazens.abrir(ap.pessoa);
  const simples = new PorteiroSimples();
  simples.apresentar(ap.certificado);
  const conta = await chaves.aparelhosDaConta(ap.pessoa);
  for (const c of conta.certificados) simples.apresentar(c);
  for (const r of conta.revogacoes) simples.revogar(r);
  simples.definirPapel(ap.pessoa, 'dono');
  // o aparelho que a pessoa apresentou depois que esta página abriu: pergunta de novo à ponte (no máximo a cada 10 s)
  let w: EscritaNoNucleo | null = null;
  let ultimaVez = 0;
  const aprender = async () => {
    if (Date.now() - ultimaVez < 10_000) return;
    ultimaVez = Date.now();
    const novo = await chaves.aparelhosDaConta(ap.pessoa);
    let aprendeu = false;
    let revogou = false;
    for (const c of novo.certificados) {
      const antes = simples.aparelho(enderecoDoCertificado(c)).ok;
      if (simples.apresentar(c) && !antes) aprendeu = true;
    }
    for (const r of novo.revogacoes) {
      const rv = conferirRevogacao(r);
      const antes = rv ? simples.aparelho(rv.aparelho).ok : false;
      if (simples.revogar(r) && antes) revogou = true;
    }
    if (aprendeu || revogou) {
      w?.olharAvisos();
      if (revogou) void w?.conferirRevogacoes();
      void w?.passear();
    }
  };
  const porteiro: Porteiro = {
    aparelho: (e) => {
      const r = simples.aparelho(e);
      if (!r.ok && r.erro === 'desconhecido') void aprender();
      return r;
    },
    papel: (p, d) => simples.papel(p, d),
  };
  const daPessoa = (a: string) => {
    const x = porteiro.aparelho(a);
    return x.ok && x.pessoa === ap.pessoa;
  };
  w = await EscritaNoNucleo.ligar({
    pessoa: ap.pessoa,
    identidade: ap.identidade,
    geracoes: () => chaves.geracoesDesteAparelho(),
    armazem,
    porteiro,
    canal: canalDoNavegador(nomeDasAbas(ap.pessoa)),
    // uma ponte por história: cada uma avisa o próprio progresso, e o Writer soma (RA-1/M3)
    caminhos: () => {
      const caminho: TransportePonte = new TransportePonte({
        pedir,
        eu: ap.identidade.endereco,
        temConta: () => {
          const c = ponte.contaAtual();
          return !c.carregando && c.conta !== null;
        },
        online: () => navigator.onLine !== false,
        lembranca,
        daPessoa,
        aoProgredir: (p) => w?.registrarProgressoTransporte(p, caminho),
      });
      return [caminho];
    },
    lider: (nome) => new Lider(nome),
    nuvem: (e) => nuvemDaPonte(e),
    apagarEspaco: ponte.apagarEspacoDoNucleo,
    apagarDoc: ponte.apagarDocDoNucleo,
    local,
    dono,
    conflitos: () => simples.conflitos(),
    ...(publicas ? { publicas: { assinar: publicas.assinar, cifrar: publicas.cifrar } } : {}),
    certificado: ap.certificado,
    membros: membrosDaPonte,
    guardado: guardadoDeMembros,
    ...doRico(),
  });
  return w;
}

/** Um aparelho revogado da pessoa: o nome e quando foi revogado (RA-3/B4). */
export interface AparelhoRevogado {
  readonly aparelho: string;
  readonly nome: string;
  readonly quando: number;
}

/**
 * Os aparelhos revogados da pessoa, do mais antigo ao mais novo (RA-3/B4): é o que a recuperação traz de volta, até a data
 * da revogação, e o que a confirmação mostra. Só a revogação válida, assinada pela própria pessoa; o nome é o do
 * certificado (assinado), ou o da ponte se o certificado não veio. Duas revogações do mesmo aparelho: vale a primeira.
 */
export function revogadosDaPessoa(
  pessoa: string,
  conta: { readonly certificados: readonly unknown[]; readonly revogacoes: readonly unknown[]; readonly nomes?: Readonly<Record<string, string>> },
): AparelhoRevogado[] {
  const nomes = new Map<string, string>();
  for (const c of conta.certificados) {
    const x = conferirCertificado(c);
    if (x.ok && x.pessoa === pessoa) nomes.set(x.aparelho, x.nome);
  }
  const saida = new Map<string, AparelhoRevogado>();
  for (const r of conta.revogacoes) {
    const rv = conferirRevogacao(r);
    if (!rv || rv.pessoa !== pessoa) continue;
    const antes = saida.get(rv.aparelho);
    if (antes && antes.quando <= rv.quando) continue;
    saida.set(rv.aparelho, { aparelho: rv.aparelho, nome: nomes.get(rv.aparelho) ?? conta.nomes?.[rv.aparelho] ?? '', quando: rv.quando });
  }
  return [...saida.values()].sort((a, b) => a.quando - b.quando);
}

/** Os aparelhos revogados da conta deste aparelho, para a confirmação de "Recuperar textos da nuvem" (RA-3/B4). */
export async function aparelhosRevogados(): Promise<AparelhoRevogado[]> {
  const ap = chaves.aparelhoParaDocumentos();
  if (!ap) return [];
  const conta = await chaves.aparelhosDaConta(ap.pessoa).catch(() => null);
  return conta ? revogadosDaPessoa(ap.pessoa, conta) : [];
}

/**
 * O que a recuperação conseguiu (RA-3/B3): `ok` só com a estante e todas as histórias da pessoa em dia com a nuvem;
 * `faltaram` = as histórias que não ficaram (a tela diz quantas e oferece tentar de novo).
 */
export interface ResultadoDaRecuperacao {
  readonly ok: boolean;
  readonly estante: boolean;
  readonly faltaram: number;
}

const NAO_RECUPEROU: ResultadoDaRecuperacao = { ok: false, estante: false, faltaram: 0 };

/**
 * Onde a recuperação está (FB-0063): `total` 0 = ainda baixando a estante da nuvem (não se sabe quantas histórias há);
 * depois, a estante conta 1 e cada história da pessoa conta 1 (`feitos` de `total`).
 */
export interface AndamentoDaRecuperacao {
  readonly feitos: number;
  readonly total: number;
}

/**
 * Recuperação explícita pelo dono (FB-0058): quando toda a estante na nuvem veio só de aparelhos já revogados,
 * baixa os envelopes históricos ainda assinados e cifrados pela própria pessoa (sem relaxar assinatura nem chave),
 * marca os aparelhos revogados como sem cobertura e grava bases novas assinadas por este aparelho ativo.
 */
export async function recuperarContaDeRevogado(dono: string, local: LocalDoAparelho, aoAndamento?: (a: AndamentoDaRecuperacao) => void): Promise<ResultadoDaRecuperacao> {
  aoAndamento?.({ feitos: 0, total: 0 });
  const ap = chaves.aparelhoParaDocumentos();
  if (!ap) return NAO_RECUPEROU;
  const estado = await arbitroDaPonte().ver().catch(() => null);
  if (estado?.estado !== 'nucleo') return NAO_RECUPEROU;
  const publicas = chaves.estadoDasChaves()?.pessoa;
  const conta = await chaves.aparelhosDaConta(ap.pessoa);
  const armazem: ArmazemDeDocs = await armazens.abrir(ap.pessoa);
  const simplesRec = new PorteiroSimples();
  simplesRec.apresentar(ap.certificado);
  for (const c of conta.certificados) {
    const conf = conferirCertificado(c);
    if (conf.ok && conf.pessoa === ap.pessoa) simplesRec.apresentar(c);
  }
  simplesRec.definirPapel(ap.pessoa, 'dono');
  const daPessoa = (a: string) => {
    const x = simplesRec.aparelho(a);
    return x.ok && x.pessoa === ap.pessoa;
  };
  const mem = lembrancaNaMemoria();
  const w = await EscritaNoNucleo.ligar({
    pessoa: ap.pessoa,
    identidade: ap.identidade,
    geracoes: () => chaves.geracoesDesteAparelho(),
    armazem,
    porteiro: simplesRec,
    canal: null,
    caminhos: () => [
      new TransportePonte({
        pedir,
        eu: ap.identidade.endereco,
        temConta: () => {
          const c = ponte.contaAtual();
          return !c.carregando && c.conta !== null;
        },
        online: () => navigator.onLine !== false,
        lembranca: mem,
        daPessoa,
      }),
    ],
    lider: () => null,
    nuvem: (e) => nuvemDaPonte(e),
    apagarEspaco: ponte.apagarEspacoDoNucleo,
    apagarDoc: ponte.apagarDocDoNucleo,
    local,
    dono,
    ...(publicas ? { publicas: { assinar: publicas.assinar, cifrar: publicas.cifrar } } : {}),
    certificado: ap.certificado,
    membros: membrosDaPonte,
    guardado: guardadoDeMembros,
  });
  try {
    await w.sincronizarTudo({ sentidos: ['baixar'], espera: 20_000, soEstante: true });
    if (!(await w.definirTentativa(estado.tentativa))) return NAO_RECUPEROU;
    for (const r of conta.revogacoes) {
      const rv = conferirRevogacao(r);
      if (rv && rv.pessoa === ap.pessoa) await armazem.tirarCobertura(rv.aparelho, 'revogado');
    }
    const r = await w.reassinarTudoParaAparelhoAtual(aoAndamento ? { aoAndamento: (feitos, total) => aoAndamento({ feitos, total }) } : {});
    // a estante em dia é o que deixa este aparelho abrir; as histórias que faltaram a tela oferece de novo
    if (r.estante) marcarQuePassou(ap.pessoa);
    return { ok: r.estante && r.historias.length === 0, estante: r.estante, faltaram: r.historias.length };
  } finally {
    await w.fechar().catch(() => undefined);
  }
}

// ---------- sem conta: uma identidade só deste aparelho ----------

interface Local {
  readonly v: 1;
  /** A semente da pessoa daqui (16 bytes, hex). */
  readonly pessoa: string;
  /** A semente do aparelho (32 bytes, hex). */
  readonly aparelho: string;
  readonly criado: number;
}

function lerLocal(): Local | null {
  try {
    const o = JSON.parse(ler(LOCAL) ?? 'null') as Partial<Local> | null;
    if (o?.v !== 1 || typeof o.pessoa !== 'string' || !/^[0-9a-f]{32}$/.test(o.pessoa)) return null;
    if (typeof o.aparelho !== 'string' || !/^[0-9a-f]{64}$/.test(o.aparelho) || typeof o.criado !== 'number') return null;
    return o as Local;
  } catch {
    return null;
  }
}

/**
 * A porta, sem conta: este navegador já passou, ou a ponte diz que o núcleo está aberto a todos (`escrita/servidor`
 * → `nucleo: true`; fica lembrado). Nunca lança.
 */
export async function portaSemConta(sinal?: AbortSignal): Promise<boolean> {
  if (sinal?.aborted) return false;
  if (jaPassou(SEM_CONTA)) return true;
  const r = await comSinal(pedir('GET', 'escrita/servidor'), sinal).catch(() => null);
  if (sinal?.aborted) return false;
  return !!r?.ok && r['nucleo'] === true;
}

export const marcarQuePassouSemConta = (): void => marcarQuePassou(SEM_CONTA);
export const passouSemConta = (): boolean => jaPassou(SEM_CONTA) && lerLocal() !== null;

/** Liga o Writer sem conta no núcleo (cria a identidade deste aparelho na primeira vez). */
export async function ligarSemConta(dono: string, local: LocalDoAparelho): Promise<EscritaNoNucleo> {
  let l = lerLocal();
  if (!l) {
    l = { v: 1, pessoa: bytesToHex(randomBytes(16)), aparelho: bytesToHex(novaSementeDeAparelho()), criado: Date.now() };
    gravar(LOCAL, JSON.stringify(l));
  }
  const semente = hexToBytes(l.pessoa);
  const pessoa = identidadeDaSemente(semente);
  const aparelho = identidadeDaSemente(hexToBytes(l.aparelho));
  const geracoes = new Map([[1, chaveDeCaixa(semente, 1).segredo]]);
  const porteiro = new PorteiroSimples();
  porteiro.apresentar(apresentarAparelho(pessoa, aparelho, 'local', l.criado));
  porteiro.definirPapel(pessoa.endereco, 'dono');
  return EscritaNoNucleo.ligar({
    pessoa: pessoa.endereco,
    identidade: aparelho,
    geracoes: () => geracoes,
    armazem: await armazens.abrir(pessoa.endereco),
    porteiro,
    canal: canalDoNavegador(nomeDasAbas(pessoa.endereco)),
    caminhos: () => [],
    lider: (nome) => new Lider(nome),
    local,
    dono,
    ...doRico(),
  });
}

/** Depois de levar os textos de sem conta para a conta: a cópia daqui sai (o banco, a identidade, a marca). */
export async function apagarSemConta(): Promise<void> {
  const l = lerLocal();
  if (l) await armazens.apagar(identidadeDaSemente(hexToBytes(l.pessoa)).endereco).catch(() => undefined);
  gravar(LOCAL, null);
  gravar(NUCLEO + SEM_CONTA, null);
}
