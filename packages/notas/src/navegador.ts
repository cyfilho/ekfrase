// SPDX-License-Identifier: MPL-2.0

/**
 * O Notas no núcleo, no navegador (`@ekfrase/notas/navegador`; X7-2, levado ao pacote na X7-3 para o app `ekfrase.com/notas/`
 * e o Writer usarem o mesmo; `docs/notas/PLANO.md` §10.2): monta as `Dependencias` do `NotasNoNucleo` com o que é do
 * navegador, como o Maker (`apps/maker/src/nucleo-navegador.ts`).
 *
 * - **Com a conta** (as chaves abertas aqui): o IndexedDB da pessoa, o porteiro com os aparelhos da conta (que pergunta
 *   de novo à ponte ao ver um aparelho desconhecido), as abas e a `TransportePonte`, **só se a ponte diz `grava`** (o
 *   interruptor `docs_para_todos`) ou se este navegador já gravou antes. Sem isso, as notas ficam só no aparelho, com o
 *   aviso; quando o interruptor ligar, vão à nuvem sozinhas (a mesma pessoa, os mesmos documentos).
 * - **Sem conta:** uma identidade SÓ DESTE APARELHO (uma pessoa e um aparelho sorteados aqui, guardados no
 *   `localStorage`), sem caminho nenhum para fora. Ao entrar na conta, `levarParaAConta` copia as notas daqui para o
 *   caderno da conta (`copiarPara`, os mesmos ids) e apaga a cópia daqui.
 *
 * **Na casca do computador e no Writer OS** (X7-3), o app passa as `OpcoesDoNavegador`: os documentos no SQLite cifrado da
 * casca (`abrirArmazem`/`apagarArmazem`, pelo `ArmazemPelaPonte`) e a identidade sem conta no cofre (`guarda`), no lugar do
 * IndexedDB e do `localStorage`.
 */
import { apresentarAparelho, chaveDeCaixa, conferirCertificado, identidadeDaSemente, novaSementeDeAparelho } from '@ekfrase/identidade';
import { chaves, ponte } from '@ekfrase/interface';
import { NotasNoNucleo } from '@ekfrase/notas';
import { ArmazemIndexedDB, canalDoNavegador, Lider, nomeDasAbas, PorteiroSimples, type Armazem, type Porteiro } from '@ekfrase/sincronia';
import { nuvemDoEspaco, TransportePonte, type Lembranca, type PedirAPonte } from '@ekfrase/transporte';
import { bytesToHex, hexToBytes, randomBytes } from '@noble/hashes/utils.js';

/** Onde as notas moram agora: na nuvem (e aqui), só neste aparelho (com conta, sem o `grava`), sem conta. */
export type Onde = 'nuvem' | 'aparelho' | 'sem-conta';

export interface NotasLigadas {
  readonly notas: NotasNoNucleo;
  readonly onde: Onde;
  /**
   * FB-0070: os envelopes que chegaram e este aparelho recusou, por motivo (só com a conta). `sem-chave` e `decifrar` = faltam
   * aqui chaves mais novas: o que os outros aparelhos escreveram não abre (o app avisa e pede a senha).
   */
  readonly recusados?: () => Readonly<Record<string, number>>;
  /** Avisa quando uma recusa nova chega (a tela olha os `recusados` de novo). */
  readonly aoRecusar?: (f: () => void) => () => void;
}

/** Os motivos de recusa que dizem "faltam chaves neste aparelho" (FB-0070). */
export const RECUSAS_DE_CHAVE: readonly string[] = ['sem-chave', 'decifrar'];

/**
 * Os detalhes técnicos do Notas para o balão de feedback (FB-0070; nada de texto, chave nem e-mail): onde as notas moram,
 * as chaves neste aparelho, a geração da conta e a daqui, as recusas por motivo, a rede e quantas notas o caderno tem.
 */
export function diagnosticoDasNotas(l: NotasLigadas | null): string {
  const e = chaves.estadoDasChaves();
  const aqui = [...chaves.geracoesDesteAparelho().keys()];
  const rede = l?.notas.estadoDaRede() ?? null;
  const recusas = Object.entries(l?.recusados?.() ?? {})
    .map(([m, n]) => `${m}=${n}`)
    .join(' ');
  return [
    `notas: onde=${l?.onde ?? 'desligado'} chaves=${chaves.chavesAqui()}`,
    `geracao: conta=${e?.geracao ?? '?'} aqui=${aqui.length ? Math.max(...aqui) : 0} sessao-no-aparelho=${e?.aparelho ? (e.aparelho === chaves.aparelhoParaDocumentos()?.identidade.endereco ? 'sim' : 'outro') : 'nao'}`,
    `recusados: ${recusas || 'nenhum'}`,
    `rede: lider=${rede ? (rede.lider ? 'sim' : 'nao') : '?'} caminhos=${rede ? rede.caminhos.map((c) => `${c.id}:${c.capacidade.disponivel ? 'ligado' : c.capacidade.porque}`).join(',') || 'nenhum' : '?'} avisos=${rede?.avisos.length ?? 0}`,
    `caderno: notas=${l ? l.notas.notas().length : '?'} lixeira=${l ? l.notas.quantasNaLixeira() : '?'} conflitos=${l ? l.notas.ciclo.perguntas().length : '?'}`,
  ].join('\n');
}

/** Quantos envelopes não abriram aqui por falta de chave. */
export function semChave(l: NotasLigadas | null): number {
  const r = l?.recusados?.() ?? {};
  return RECUSAS_DE_CHAVE.reduce((n, m) => n + (r[m] ?? 0), 0);
}

/** Onde guardar um texto pequeno (a identidade sem conta): o `localStorage`, ou o cofre da casca. */
export interface Guarda {
  ler(chave: string): string | null;
  gravar(chave: string, valor: string | null): void;
}

/** O que muda fora do navegador comum (a casca do computador e o Writer OS). Sem nada, o IndexedDB e o `localStorage`. */
export interface OpcoesDoNavegador {
  /** Abre o armazém dos documentos de uma pessoa. */
  readonly abrirArmazem?: (pessoa: string) => Promise<Armazem>;
  /** Apaga o armazém de uma pessoa (as notas sem conta, depois de levadas à conta). */
  readonly apagarArmazem?: (pessoa: string) => Promise<void>;
  /** Onde fica a identidade sem conta. */
  readonly guarda?: Guarda;
}

const GRAVOU = 'ekfrase.notas.grava.';
const LOCAL = 'ekfrase.notas.local';
const CURSOR = 'ekfrase.docs.cursor.';

function ler(chave: string): string | null {
  try {
    return localStorage.getItem(chave);
  } catch {
    return null;
  }
}

function gravar(chave: string, valor: string | null): void {
  try {
    if (valor === null) localStorage.removeItem(chave);
    else localStorage.setItem(chave, valor);
  } catch {
    // barrado: segue sem lembrar
  }
}

const guardaDoNavegador: Guarda = { ler, gravar };
const abrirIDB = (pessoa: string): Promise<Armazem> => ArmazemIndexedDB.abrir(pessoa);
const apagarIDB = (pessoa: string): Promise<void> => ArmazemIndexedDB.apagarBanco(pessoa);

const lembranca: Lembranca = { ler: (c) => ler(CURSOR + c), gravar: (c, v) => gravar(CURSOR + c, v) };

function enderecoDoCertificado(c: unknown): string {
  const x = conferirCertificado(c);
  return x.ok ? x.aparelho : '';
}

/** Liga as notas da conta, ou `null` (sem conta, ou as chaves da conta não estão abertas aqui). Nunca lança. */
export async function ligarDaConta(o: OpcoesDoNavegador = {}): Promise<NotasLigadas | null> {
  try {
    if ((await chaves.verChaves()).ok === false && !chaves.estadoDasChaves()) return null;
    const ap = chaves.aparelhoParaDocumentos();
    if (!ap) return null;
    let grava = ler(GRAVOU + ap.pessoa) !== null;
    if (!grava) {
      const r = await ponte.pedir<{ grava?: boolean }>('GET', 'docs/espacos');
      grava = r.ok && r.grava === true;
    }
    const armazem = await (o.abrirArmazem ?? abrirIDB)(ap.pessoa);
    const simples = new PorteiroSimples();
    simples.apresentar(ap.certificado);
    const conta = await chaves.aparelhosDaConta(ap.pessoa);
    for (const c of conta.certificados) simples.apresentar(c);
    for (const r of conta.revogacoes) simples.revogar(r);
    simples.definirPapel(ap.pessoa, 'dono');
    // o aparelho que a pessoa apresentou depois que esta página abriu: pergunta de novo à ponte (no máximo a cada 10 s)
    let notas: NotasNoNucleo | null = null;
    let ultimaVez = 0;
    const aprender = async () => {
      if (Date.now() - ultimaVez < 10_000) return;
      ultimaVez = Date.now();
      const novo = await chaves.aparelhosDaConta(ap.pessoa);
      let aprendeu = false;
      for (const c of novo.certificados) {
        const antes = simples.aparelho(enderecoDoCertificado(c)).ok;
        if (simples.apresentar(c) && !antes) aprendeu = true;
      }
      for (const r of novo.revogacoes) simples.revogar(r);
      if (aprendeu) {
        notas?.olharAvisos();
        await notas?.sincronizarAgora().catch(() => undefined);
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
    const recusados: Record<string, number> = {};
    const aoRecusar = new Set<() => void>();
    notas = await NotasNoNucleo.ligar({
      pessoa: ap.pessoa,
      identidade: ap.identidade,
      geracoes: () => chaves.geracoesDesteAparelho(),
      armazem,
      porteiro,
      canal: canalDoNavegador(nomeDasAbas(ap.pessoa)),
      caminhos: () =>
        grava
          ? [
              new TransportePonte({
                pedir: ponte.pedir as PedirAPonte,
                eu: ap.identidade.endereco,
                temConta: () => {
                  const c = ponte.contaAtual();
                  return !c.carregando && c.conta !== null;
                },
                online: () => navigator.onLine !== false,
                lembranca,
                daPessoa,
              }),
            ]
          : [],
      lider: (nome) => new Lider(nome),
      conflitos: () => simples.conflitos(),
      rico: true,
      aoRecusar: (m) => {
        recusados[m] = (recusados[m] ?? 0) + 1;
        for (const f of aoRecusar) f();
      },
      ...(grava ? { nuvem: (e: { readonly nome: string }) => nuvemDoEspaco(ponte.pedir as PedirAPonte, e.nome) } : {}),
    });
    if (grava) gravar(GRAVOU + ap.pessoa, String(Date.now()));
    return {
      notas,
      onde: grava ? 'nuvem' : 'aparelho',
      recusados: () => ({ ...recusados }),
      aoRecusar: (f) => {
        aoRecusar.add(f);
        return () => void aoRecusar.delete(f);
      },
    };
  } catch {
    return null;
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

function lerLocal(g: Guarda): Local | null {
  try {
    const o = JSON.parse(g.ler(LOCAL) ?? 'null') as Partial<Local> | null;
    if (o?.v !== 1 || typeof o.pessoa !== 'string' || !/^[0-9a-f]{32}$/.test(o.pessoa)) return null;
    if (typeof o.aparelho !== 'string' || !/^[0-9a-f]{64}$/.test(o.aparelho) || typeof o.criado !== 'number') return null;
    return o as Local;
  } catch {
    return null;
  }
}

/** Já há notas sem conta neste navegador? */
export const temNotasSemConta = (o: OpcoesDoNavegador = {}): boolean => lerLocal(o.guarda ?? guardaDoNavegador) !== null;

async function ligarLocal(l: Local, o: OpcoesDoNavegador): Promise<NotasLigadas> {
  const semente = hexToBytes(l.pessoa);
  const pessoa = identidadeDaSemente(semente);
  const aparelho = identidadeDaSemente(hexToBytes(l.aparelho));
  const geracoes = new Map([[1, chaveDeCaixa(semente, 1).segredo]]);
  const porteiro = new PorteiroSimples();
  porteiro.apresentar(apresentarAparelho(pessoa, aparelho, 'local', l.criado));
  porteiro.definirPapel(pessoa.endereco, 'dono');
  const armazem = await (o.abrirArmazem ?? abrirIDB)(pessoa.endereco);
  const notas = await NotasNoNucleo.ligar({
    pessoa: pessoa.endereco,
    identidade: aparelho,
    geracoes: () => geracoes,
    armazem,
    porteiro,
    canal: canalDoNavegador(nomeDasAbas(pessoa.endereco)),
    caminhos: () => [],
    lider: (nome) => new Lider(nome),
    rico: true,
  });
  return { notas, onde: 'sem-conta' };
}

/** Liga as notas sem conta (cria a identidade deste aparelho na primeira vez). */
export async function ligarSemConta(o: OpcoesDoNavegador = {}): Promise<NotasLigadas> {
  const g = o.guarda ?? guardaDoNavegador;
  let l = lerLocal(g);
  if (!l) {
    l = { v: 1, pessoa: bytesToHex(randomBytes(16)), aparelho: bytesToHex(novaSementeDeAparelho()), criado: Date.now() };
    g.gravar(LOCAL, JSON.stringify(l));
  }
  return ligarLocal(l, o);
}

/**
 * Entrou na conta: as notas de sem conta (se houver) vão para o caderno da conta, e a cópia daqui sai (o banco e a
 * identidade). Devolve quantas foram; 0 se não havia nada.
 */
export async function levarParaAConta(conta: NotasNoNucleo, o: OpcoesDoNavegador = {}): Promise<number> {
  const g = o.guarda ?? guardaDoNavegador;
  const l = lerLocal(g);
  if (!l) return 0;
  const local = await ligarLocal(l, o);
  let n: number;
  try {
    n = await local.notas.copiarPara(conta);
    await conta.descarregar();
  } finally {
    await local.notas.fechar();
  }
  // só depois de copiar tudo (se a cópia falhou, as notas daqui ficam para a próxima vez)
  await (o.apagarArmazem ?? apagarIDB)(local.notas.pessoa).catch(() => undefined);
  g.gravar(LOCAL, null);
  return n;
}
