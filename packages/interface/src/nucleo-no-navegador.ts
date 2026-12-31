// SPDX-License-Identifier: MPL-2.0

/**
 * O NÚCLEO LIGADO NO NAVEGADOR (AP-7; era uma cópia em cada um dos cinco apps): as dependências que todo app com documentos
 * do `@ekfrase/sincronia` recebe, montadas com o que é do navegador. O app importa por
 * `@ekfrase/interface/nucleo-no-navegador.ts`, espalha as `dependencias` nas dele e acrescenta o que é só seu.
 *
 * - **Com a conta** (`chavesDaConta` + `ligarNucleoNoNavegador`): o armazém da pessoa (o IndexedDB; na casca, o SQLite da pasta),
 *   o porteiro com os aparelhos da conta, que pergunta de novo à ponte ao ver um desconhecido, o canal e as travas entre as
 *   abas e, só se a conta grava documentos (`contaGrava`), a `TransportePonte` e a nuvem.
 * - **Sem conta** (`semConta`): uma pessoa e um aparelho sorteados aqui, sem caminho nenhum para fora.
 * - **A lista de membros** de um espaço compartilhado pela ponte (`membrosPelaPonte`).
 */
import { apresentarAparelho, chaveDeCaixa, conferirCertificado, conferirRevogacao, identidadeDaSemente, novaSementeDeAparelho, type ChavesPublicasJson, type Identidade } from '@ekfrase/identidade';
import {
  ArmazemIndexedDB,
  canalDoNavegador,
  lerListaDaPonte,
  linhasDaPonte,
  Lider,
  nomeDasAbas,
  PorteiroSimples,
  type Armazem,
  type CanalDeAbas,
  type ConflitoDeAparelho,
  type ConviteDaPonte,
  type GuardaDeTextos,
  type PonteDosMembros,
  type Porteiro,
} from '@ekfrase/sincronia';
import { nuvemDoEspaco, TransportePonte, type Lembranca, type PedirAPonte, type ProgressoDaPonte, type ResumoDaNuvem, type Transporte } from '@ekfrase/transporte';
import { bytesToHex, hexToBytes, randomBytes } from '@noble/hashes/utils.js';
import * as chaves from './chaves.ts';
import { ligacaoAoVivo } from './fio-no-navegador.ts';
import { lerLembrado } from './lembrado-da-midia.ts';
import { abrirSemInternet } from './por-midia.ts';
import * as ponte from './ponte.ts';
import { aprenderPelaRede, caminhoDaRede, levarAparelhos } from './servidor-da-rede.ts';

const pedir = ponte.pedir as PedirAPonte;

/** O `localStorage` como guarda de textos; barrado, segue sem lembrar. */
export const guardaDoNavegador: GuardaDeTextos = {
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
      // barrado ou cheio: segue sem lembrar
    }
  },
};

/** Onde o cursor de cada espaço na ponte fica guardado (o mesmo para todas as abas). */
export const CURSOR = 'ekfrase.docs.cursor.';

/** O cursor de cada espaço numa guarda de textos. */
export const lembrancaEm = (g: GuardaDeTextos, prefixo: string = CURSOR): Lembranca => ({ ler: (c) => g.ler(prefixo + c), gravar: (c, v) => g.gravar(prefixo + c, v) });

// ---------- com a conta ----------

/** Este aparelho com as chaves da conta abertas. */
export interface ChavesAbertas {
  readonly ap: chaves.AparelhoParaDocumentos;
  /** As chaves públicas da pessoa (para a lista de membros); `null` se a conta não as disse. */
  readonly publicas: ChavesPublicasJson | null;
}

/** As chaves da conta abertas neste aparelho, ou `null` (sem conta, trancadas, ou o aparelho ainda não é dela). */
export async function chavesDaConta(): Promise<ChavesAbertas | null> {
  // quem entrou por uma mídia abre as chaves daqui, sem o servidor (M1)
  const r = await chaves.verChaves();
  if (!r.ok && !abrirSemInternet() && !abrirComALembrada(r.erro)) return null;
  return chavesDeAgora();
}

/**
 * O servidor não respondeu, e já se sabe qual é a conta (no computador, também a da última vez; X13-8): valem as chaves lembradas. Quando ele responder, a
 * página pergunta por elas.
 */
function abrirComALembrada(erro: string): boolean {
  const c = ponte.contaAtual();
  if ((erro !== 'rede' && erro !== 'servidor') || c.carregando || !c.conta || !chaves.usarChavesLembradas(c.conta.id)) return false;
  const parar = ponte.aoMudarConta(() => {
    const agora = ponte.contaAtual();
    if (agora.carregando || agora.erro) return;
    parar();
    if (agora.conta) void chaves.verChaves();
  });
  return true;
}

/** O mesmo, sem perguntar à ponte. */
export function chavesDeAgora(): ChavesAbertas | null {
  const ap = chaves.aparelhoParaDocumentos();
  if (!ap) return null;
  const p = chaves.estadoDasChaves()?.pessoa;
  return { ap, publicas: p ? { assinar: p.assinar, cifrar: p.cifrar } : null };
}

/**
 * Esta conta grava documentos na nuvem? Sim se este navegador já gravou antes (a `marca` do app, `<marca><pessoa>`) ou se a
 * ponte diz (`docs/espacos` → `grava`, o interruptor do site). Quem ligou com sucesso chama o `lembrarQueGrava`.
 */
export async function contaGrava(marca: string, pessoa: string): Promise<{ readonly grava: boolean; readonly antes: boolean }> {
  if (guardaDoNavegador.ler(marca + pessoa) !== null) return { grava: true, antes: true };
  const r = await ponte.pedir<{ grava?: boolean }>('GET', 'docs/espacos');
  // quem entrou por uma mídia (M1) não tem a quem perguntar: vale o que ela trouxe
  const daMidia = r.ok ? null : lerLembrado(pessoa);
  return { grava: r.ok ? r.grava === true : daMidia?.entrou != null && daMidia.dados?.grava === true, antes: false };
}

export const lembrarQueGrava = (marca: string, pessoa: string): void => guardaDoNavegador.gravar(marca + pessoa, String(Date.now()));

/** Um caminho até a nuvem com a sessão da conta deste navegador; num Servidor Ekfrase que tem o fio, ao vivo (X13-5). */
export function caminhoDaPonte(o: {
  /** Este aparelho. */
  readonly identidade: Identidade;
  readonly lembranca: Lembranca;
  readonly daPessoa: (aparelho: string) => boolean;
  readonly aoProgredir?: ((p: ProgressoDaPonte, caminho: TransportePonte) => void) | undefined;
}): TransportePonte {
  const { aoProgredir } = o;
  const aoVivo = ligacaoAoVivo(o.identidade, lembrancaEm(guardaDoNavegador, ''));
  const caminho: TransportePonte = new TransportePonte({
    pedir,
    eu: o.identidade.endereco,
    servidor: ponte.noServidorEkfrase(),
    ...(aoVivo ? { aoVivo } : {}),
    temConta: () => {
      const c = ponte.contaAtual();
      return !c.carregando && c.conta !== null && !c.semServidor;
    },
    online: () => navigator.onLine !== false,
    lembranca: o.lembranca,
    daPessoa: o.daPessoa,
    ...(aoProgredir ? { aoProgredir: (p: ProgressoDaPonte) => aoProgredir(p, caminho) } : {}),
  });
  return caminho;
}

/** O que a nuvem tem de um espaço (`docs/fronteira`). */
export const nuvemPelaPonte = (espaco: { readonly nome: string }): Promise<ResumoDaNuvem | null> => nuvemDoEspaco(pedir, espaco.nome);

/** O porteiro pergunta de novo à ponte pelos aparelhos da conta no máximo a cada 10 s. */
const INTERVALO_DE_APRENDER = 10_000;

/** As dependências comuns a todo app do núcleo, como a página as tem. */
export interface DependenciasDoNavegador {
  readonly pessoa: string;
  readonly identidade: Identidade;
  readonly geracoes: () => ReadonlyMap<number, Uint8Array>;
  readonly armazem: Armazem;
  readonly porteiro: Porteiro;
  readonly canal: CanalDeAbas | null;
  readonly caminhos: () => Transporte[];
  readonly lider: (nome: string) => Lider;
  readonly conflitos: () => readonly ConflitoDeAparelho[];
  /** Só com o `grava`: sem ele os documentos ficam no aparelho e não há nuvem por que esperar. */
  readonly nuvem?: (espaco: { readonly nome: string }) => Promise<ResumoDaNuvem | null>;
}

export interface OpcoesDoNucleoNoNavegador {
  /** A conta grava documentos na nuvem? Senão, tudo só neste aparelho. */
  readonly grava: boolean;
  /** Abre o armazém de uma pessoa (o IndexedDB; na casca, o SQLite da pasta). */
  readonly abrirArmazem?: ((pessoa: string) => Promise<Armazem>) | undefined;
  /** O cursor de cada espaço (o `localStorage`, `CURSOR`). */
  readonly lembranca?: Lembranca | undefined;
  /** O andamento de cada caminho até a nuvem. */
  readonly aoProgredir?: ((p: ProgressoDaPonte, caminho: TransportePonte) => void) | undefined;
}

export interface NucleoDoNavegador {
  readonly dependencias: DependenciasDoNavegador;
  /** Os nomes dos aparelhos da conta (endereço → nome); cresce com os que chegam. */
  readonly nomes: Readonly<Record<string, string>>;
  /**
   * O porteiro aprendeu um aparelho ou uma revogação depois de esta página abrir: o app manda conferir (`porteiroMudou`) e trocar
   * de novo, porque o que veio antes foi recusado como `desconhecido`. Se isso aconteceu antes de o app chegar aqui, chama na hora.
   */
  readonly aoAprender: (f: () => void) => void;
  /** Os aparelhos que uma mídia trouxe (M1): passam a valer aqui, e o app é avisado como no `aoAprender`. */
  readonly conhecer: (a: { readonly certificados: readonly unknown[]; readonly revogacoes: readonly unknown[] }) => void;
}

/** Monta as dependências do núcleo com a conta. Lança se o armazém não abre. */
export async function ligarNucleoNoNavegador({ ap }: ChavesAbertas, o: OpcoesDoNucleoNoNavegador): Promise<NucleoDoNavegador> {
  const armazem = await (o.abrirArmazem ?? ((p: string) => ArmazemIndexedDB.abrir(p)))(ap.pessoa);
  const simples = new PorteiroSimples();
  simples.apresentar(ap.certificado);
  const conta = await chaves.aparelhosDaConta(ap.pessoa);
  const nomes: Record<string, string> = { ...conta.nomes };
  for (const c of conta.certificados) simples.apresentar(c);
  for (const r of conta.revogacoes) simples.revogar(r);
  simples.definirPapel(ap.pessoa, 'dono');

  let avisar: (() => void) | null = null;
  let aprendeuCedo = false;
  let ultimaVez = 0;
  const aprender = async (): Promise<void> => {
    if (Date.now() - ultimaVez < INTERVALO_DE_APRENDER) return;
    ultimaVez = Date.now();
    const juntar = (a: chaves.AparelhosDaConta): void => {
      Object.assign(nomes, a.nomes);
      conhecer(a);
    };
    // os dois ao mesmo tempo: sem internet, a nuvem pode demorar a dizer que não responde (X13-8)
    await Promise.all([
      chaves.aparelhosDaConta(ap.pessoa).then(juntar),
      aprenderPelaRede(ap.pessoa).then((novos) => novos && juntar(chaves.aparelhosGuardados(ap.pessoa))),
    ]);
  };
  const conhecer: NucleoDoNavegador['conhecer'] = (a) => {
    for (const c of a.certificados) {
      const x = conferirCertificado(c);
      if (x.ok && x.pessoa === ap.pessoa) nomes[x.aparelho] ??= x.nome;
    }
    if (!aprenderDe(simples, a)) return;
    levarAparelhos();
    if (avisar) avisar();
    else aprendeuCedo = true;
  };
  const porteiro: Porteiro = {
    aparelho: (e) => {
      const r = simples.aparelho(e);
      if (!r.ok && r.erro === 'desconhecido') void aprender().catch(() => undefined);
      return r;
    },
    papel: (p, d) => simples.papel(p, d),
    jaEscreveu: (p) => simples.jaEscreveu(p),
    pessoaDoAparelho: (e) => simples.pessoaDoAparelho(e),
  };
  const daPessoa = (a: string) => {
    const x = porteiro.aparelho(a);
    return x.ok && x.pessoa === ap.pessoa;
  };
  const lembranca = o.lembranca ?? lembrancaEm(guardaDoNavegador);
  // o servidor da rede, ao lado da nuvem (X13-8; só no Desktop)
  const daRede = o.grava ? await caminhoDaRede(ap, lembranca, daPessoa) : null;
  return {
    dependencias: {
      pessoa: ap.pessoa,
      identidade: ap.identidade,
      geracoes: () => chaves.geracoesDesteAparelho(),
      armazem,
      porteiro,
      canal: canalDoNavegador(nomeDasAbas(ap.pessoa)),
      caminhos: () => (o.grava ? [caminhoDaPonte({ identidade: ap.identidade, lembranca, daPessoa, aoProgredir: o.aoProgredir }), ...(daRede ? [daRede()] : [])] : []),
      lider: (nome) => new Lider(nome),
      conflitos: () => simples.conflitos(),
      ...(o.grava ? { nuvem: nuvemPelaPonte } : {}),
    },
    nomes,
    conhecer,
    aoAprender: (f) => {
      avisar = f;
      if (aprendeuCedo) {
        aprendeuCedo = false;
        f();
      }
    },
  };
}

/** Mostra ao porteiro os certificados e as revogações que a ponte deu; diz se algum aparelho passou a valer ou deixou de valer. */
export function aprenderDe(porteiro: PorteiroSimples, conta: { readonly certificados: readonly unknown[]; readonly revogacoes: readonly unknown[] }): boolean {
  let mudou = false;
  for (const c of conta.certificados) {
    const x = conferirCertificado(c);
    const antes = x.ok && porteiro.aparelho(x.aparelho).ok;
    if (porteiro.apresentar(c) && !antes && x.ok && porteiro.aparelho(x.aparelho).ok) mudou = true;
  }
  for (const r of conta.revogacoes) {
    const x = conferirRevogacao(r);
    const antes = x !== null && porteiro.aparelho(x.aparelho).ok;
    if (porteiro.revogar(r) && antes) mudou = true;
  }
  return mudou;
}

// ---------- a lista de membros de um espaço ----------

/** As rotas da lista de membros na ponte (`docs/membros`, `docs/convite`). */
export const membrosPelaPonte: PonteDosMembros = {
  listar: async (espaco) => {
    const r = await ponte.pedir('GET', `docs/membros?espaco=${encodeURIComponent(espaco)}`);
    if (!r.ok) return r.erro === 'espaco' ? 'fora' : null;
    return lerListaDaPonte(r);
  },
  escrever: async (espaco, entrada) => {
    const r = await ponte.pedir('POST', 'docs/membros', { espaco, entrada });
    return r.ok ? { ok: true } : { ok: false, erro: r.erro, linhas: linhasDaPonte(r['linhas']) };
  },
  levar: async (espaco, registro) => {
    const r = await ponte.pedir<{ ficou?: unknown }>('POST', 'docs/membros', { espaco, registro });
    return r.ok && r.ficou === 'nova';
  },
  convite: async (espaco, n, segredo) => {
    const r = await ponte.pedir<Partial<ConviteDaPonte>>('POST', 'docs/convite', { espaco, n, segredo });
    if (!r.ok || !r.ultimo || typeof r.nome !== 'string') return null;
    return { dono: r.dono, convite: r.convite, ultimo: r.ultimo, nome: r.nome, membro: typeof r.membro === 'string' ? r.membro : null };
  },
};

// ---------- sem conta: uma identidade só deste aparelho ----------

/** A identidade sem conta, como fica guardada. */
interface IdentidadeDaqui {
  readonly v: 1;
  /** A semente da pessoa daqui (16 bytes, hex). */
  readonly pessoa: string;
  /** A semente do aparelho (32 bytes, hex). */
  readonly aparelho: string;
  readonly criado: number;
}

function lerIdentidadeDaqui(g: GuardaDeTextos, chave: string): IdentidadeDaqui | null {
  try {
    const o = JSON.parse(g.ler(chave) ?? 'null') as Partial<IdentidadeDaqui> | null;
    if (o?.v !== 1 || typeof o.pessoa !== 'string' || !/^[0-9a-f]{32}$/.test(o.pessoa)) return null;
    if (typeof o.aparelho !== 'string' || !/^[0-9a-f]{64}$/.test(o.aparelho) || typeof o.criado !== 'number') return null;
    return o as IdentidadeDaqui;
  } catch {
    return null;
  }
}

export interface OpcoesSemConta {
  readonly guarda?: GuardaDeTextos | undefined;
  readonly abrirArmazem?: ((pessoa: string) => Promise<Armazem>) | undefined;
  readonly apagarArmazem?: ((pessoa: string) => Promise<void>) | undefined;
}

/**
 * O núcleo sem conta de um app: uma pessoa e um aparelho sorteados aqui e guardados na `chave` (cada app a sua: a de um sai
 * quando os textos dele vão para a conta).
 */
export function semConta(chave: string, o: OpcoesSemConta = {}) {
  const g = o.guarda ?? guardaDoNavegador;
  return {
    /** Já há uma identidade sem conta neste aparelho? */
    existe: (): boolean => lerIdentidadeDaqui(g, chave) !== null,
    /** As dependências dela; sem identidade, cria (`criar`) ou devolve `null`. */
    async dependencias(criar: boolean): Promise<Omit<DependenciasDoNavegador, 'conflitos' | 'nuvem'> | null> {
      let l = lerIdentidadeDaqui(g, chave);
      if (!l) {
        if (!criar) return null;
        l = { v: 1, pessoa: bytesToHex(randomBytes(16)), aparelho: bytesToHex(novaSementeDeAparelho()), criado: Date.now() };
        g.gravar(chave, JSON.stringify(l));
      }
      const semente = hexToBytes(l.pessoa);
      const pessoa = identidadeDaSemente(semente);
      const aparelho = identidadeDaSemente(hexToBytes(l.aparelho));
      const geracoes = new Map([[1, chaveDeCaixa(semente, 1).segredo]]);
      const porteiro = new PorteiroSimples();
      porteiro.apresentar(apresentarAparelho(pessoa, aparelho, 'local', l.criado));
      porteiro.definirPapel(pessoa.endereco, 'dono');
      return {
        pessoa: pessoa.endereco,
        identidade: aparelho,
        geracoes: () => geracoes,
        armazem: await (o.abrirArmazem ?? ((p: string) => ArmazemIndexedDB.abrir(p)))(pessoa.endereco),
        porteiro,
        canal: canalDoNavegador(nomeDasAbas(pessoa.endereco)),
        caminhos: () => [],
        lider: (nome) => new Lider(nome),
      };
    },
    /** Apaga o armazém e a identidade daqui. Só depois de tudo estar na conta: não volta. */
    async apagar(): Promise<void> {
      const l = lerIdentidadeDaqui(g, chave);
      if (l) await (o.apagarArmazem ?? ((p: string) => ArmazemIndexedDB.apagarBanco(p)))(identidadeDaSemente(hexToBytes(l.pessoa)).endereco).catch(() => undefined);
      g.gravar(chave, null);
    },
  };
}
