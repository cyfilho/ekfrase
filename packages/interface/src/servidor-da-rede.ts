// SPDX-License-Identifier: MPL-2.0

/**
 * O SERVIDOR DA REDE NOS APPS (X13-8; docs/ARQUITETURA.md §11.9): só no Ekfrase Desktop, que guarda qual é e abre os fios. A conta da
 * pessoa continua a do ekfrase.com. A este servidor, os aparelhos dela se apresentam pela chave (`docs/protocolo/transporte/` §5.13).
 *
 * - **A primeira vez** (`porServidorDaRede`): a pessoa digita o endereço e o código.
 * - **Depois** (`ligarARede`): uma ligação por página, com a chave que o descritor disse. O aparelho que o servidor ainda não conhece se
 *   apresenta sozinho, sem o código. O aparelho novo da conta, ou o que saiu dela, vai também, por qualquer um que saiba dele.
 */
import { paraBase64url } from '@ekfrase/identidade';
import { entrarNaRede, LigacaoAoVivo, TransportePonte, type Lembranca, type SituacaoDaLigacao, type Soquete } from '@ekfrase/transporte';
import { sha256 } from '@noble/hashes/sha2.js';
import { hexToBytes, utf8ToBytes } from '@noble/hashes/utils.js';
import * as chaves from './chaves.ts';
import { fioPeloDesktop } from './fio-no-navegador.ts';
import { aparelhoDo, aparelhoTirado, juntarPor, lerLembrado, mudarLembrado } from './lembrado-da-midia.ts';
import { lerRedeDoDesktop, ponteDoDesktop, type FioPedido, type RedeDoDesktop } from './motor.ts';

const CAIXA = 'ekfrase.rede.caixa.';
const LEVADOS = 'ekfrase.rede.levados.';
/** O que cabe num pedido (o teto do servidor). */
const APARELHOS = 200;

function lerTexto(chave: string): string | null {
  try {
    return localStorage.getItem(chave);
  } catch {
    return null;
  }
}
function gravarTexto(chave: string, valor: string): void {
  try {
    localStorage.setItem(chave, valor);
  } catch {
    // barrado ou cheio: da próxima vez leva de novo
  }
}

type Aparelho = chaves.AparelhoParaDocumentos;

/** O que se mostra ao servidor, pelo que este aparelho sabe agora; `null` = as chaves da conta nunca abriram com internet aqui. */
function oQueMostrar(ap: Aparelho) {
  const caixa = chaves.estadoDasChaves()?.caixa;
  if (caixa) gravarTexto(CAIXA + ap.pessoa, JSON.stringify(caixa));
  const guardada = lerTexto(CAIXA + ap.pessoa);
  if (guardada === null) return null;
  const s = chaves.aparelhosGuardados(ap.pessoa);
  const [de, tirado] = [aparelhoDo(ap.pessoa), aparelhoTirado(ap.pessoa)];
  const revogacoes = new Map(s.revogacoes.map((r) => [tirado(r), r]));
  const outros = s.certificados.filter((c) => de(c) !== null && de(c) !== ap.identidade.endereco);
  const aparelhos = [ap.certificado, ...outros].slice(0, APARELHOS).map((certificado) => ({ certificado, revogacao: revogacoes.get(de(certificado)) ?? null }));
  return { caixa: JSON.parse(guardada) as unknown, aparelhos };
}

/** Apresenta a pessoa e os aparelhos dela. O erro do servidor; `rede` = não deu para falar com ele; `sem-chaves` = nada a mostrar ainda. */
async function apresentar(ap: Aparelho, rede: RedeDoDesktop, qual: FioPedido, codigo?: string): Promise<{ readonly ok: true } | { readonly ok: false; readonly erro: string; readonly [k: string]: unknown }> {
  const abrir = fioPeloDesktop(qual);
  const pedido = oQueMostrar(ap);
  if (!abrir || !pedido) return { ok: false, erro: 'sem-chaves' };
  const r = await entrarNaRede({
    abrir,
    eu: ap.identidade.endereco,
    chave: { segredo: ap.identidade.segredos.cifrar, publica: ap.identidade.publicas.cifrar },
    servidor: hexToBytes(rede.chave),
    pedido: { ...pedido, ...(codigo ? { codigo } : {}) },
  });
  if (!r) return { ok: false, erro: 'rede' };
  if (!r.ok) return r;
  gravarTexto(marca(ap, rede), resumo(pedido));
  return { ok: true };
}

const marca = (ap: Aparelho, rede: RedeDoDesktop): string => `${LEVADOS}${ap.identidade.endereco}.${rede.no}`;
const resumo = (pedido: unknown): string => paraBase64url(sha256(utf8ToBytes(JSON.stringify(pedido))));

/** Põe um servidor da rede no Desktop inteiro. Dando certo, o Desktop recarrega as janelas. O erro, se não deu. */
export async function porServidorDaRede(endereco: string, codigo: string): Promise<{ readonly erro: string; readonly [k: string]: unknown } | null> {
  const p = ponteDoDesktop();
  await chaves.verChaves();
  const ap = chaves.aparelhoParaDocumentos();
  if (!p?.conferirRede || !p.usarRede || !ap) return { erro: 'sem-chaves' };
  await chaves.aparelhosDaConta(ap.pessoa);
  const c = (await p.conferirRede(endereco).catch(() => null)) as { ok: true; rede: RedeDoDesktop } | { ok: false; erro: string } | null;
  if (!c?.ok) return { erro: c?.erro ?? 'rede' };
  const r = await apresentar(ap, c.rede, 'balcao-novo', codigo.trim());
  if (!r.ok) return r;
  return (await p.usarRede(c.rede.no).catch(() => false)) === true ? null : { erro: 'disco' };
}

/** O servidor da rede já está no Desktop, mas não conhece a pessoa desta conta: entrar com o código. */
export async function entrarComCodigo(codigo: string): Promise<{ readonly erro: string; readonly [k: string]: unknown } | null> {
  const [rede, ap] = [await lerRedeDoDesktop(), chaves.aparelhoParaDocumentos()];
  if (!rede || !ap) return { erro: 'sem-chaves' };
  const r = await apresentar(ap, rede, 'balcao', codigo.trim());
  if (!r.ok) return r;
  ligada?.ligacao.acordar();
  return null;
}

// ---------- a ligação desta página ----------

let ligada: { readonly eu: string; readonly rede: RedeDoDesktop; readonly ligacao: LigacaoAoVivo; readonly levar: () => void } | null = null;
const ouvintes = new Set<() => void>();
const avisar = (): void => void [...ouvintes].forEach((f) => f());

/** Como está a ligação desta página com o servidor da rede; `null` = esta página não tem uma. */
export const situacaoDaRede = (): SituacaoDaLigacao | null => ligada?.ligacao.situacao() ?? null;
export function aoMudarRede(f: () => void): () => void {
  ouvintes.add(f);
  return () => void ouvintes.delete(f);
}

/** Os aparelhos da conta mudaram: o servidor da rede fica sabendo (é assim que ele tira o aparelho revogado). */
export const levarAparelhos = (): void => ligada?.levar();

/**
 * Os aparelhos da pessoa que o servidor da rede conhece e este ainda não: com a nuvem fora do ar, é assim que um computador aceita o que outro,
 * novo na conta, escreveu. Ficam guardados com os que vieram por uma mídia, e só entram os que a própria pessoa assinou. `true` = há algum novo.
 */
export async function aprenderPelaRede(pessoa: string): Promise<boolean> {
  const r = await ligada?.ligacao.pedir('GET', 'docs/aparelhos');
  if (!r?.ok || !Array.isArray(r.aparelhos)) return false;
  const [de, tirado, sei] = [aparelhoDo(pessoa), aparelhoTirado(pessoa), chaves.aparelhosGuardados(pessoa)];
  const vindos = (r.aparelhos as unknown[]).slice(0, APARELHOS).map((a) => (a ?? {}) as { certificado?: unknown; revogacao?: unknown });
  const faltam = (quem: (x: unknown) => string | null, daqui: readonly unknown[], deLa: readonly unknown[]): unknown[] => {
    const tenho = new Set(daqui.map(quem));
    return deLa.filter((x) => quem(x) !== null && !tenho.has(quem(x)));
  };
  const certificados = faltam(de, sei.certificados, vindos.map((a) => a.certificado));
  const revogacoes = faltam(tirado, sei.revogacoes, vindos.map((a) => a.revogacao));
  if (certificados.length === 0 && revogacoes.length === 0) return false;
  const l = lerLembrado(pessoa);
  mudarLembrado(pessoa, () => ({ certificados: juntarPor(de, l.certificados, certificados), revogacoes: juntarPor(tirado, l.revogacoes, revogacoes) }));
  return true;
}

function ligar(ap: Aparelho, rede: RedeDoDesktop, abrir: () => Soquete): NonNullable<typeof ligada> {
  let levando = false;
  const levar = (): void => {
    const pedido = oQueMostrar(ap);
    if (levando || !ligacao.aberta() || !pedido || lerTexto(marca(ap, rede)) === resumo(pedido)) return;
    levando = true;
    void apresentar(ap, rede, 'balcao').finally(() => (levando = false));
  };
  const ligacao = new LigacaoAoVivo({
    abrir,
    eu: ap.identidade.endereco,
    chave: { segredo: ap.identidade.segredos.cifrar, publica: ap.identidade.publicas.cifrar },
    servidor: hexToBytes(rede.chave),
    lembranca: { ler: () => null, gravar: () => undefined },
    apresentar: async () => (await apresentar(ap, rede, 'balcao')).ok,
  });
  const nada = (): void => undefined;
  ligacao.usar({
    mudou: nada,
    presenca: nada,
    lista: nada,
    aoMudar: () => {
      levar();
      avisar();
    },
  });
  // (a internet não importa aqui: a rede da casa pode estar de pé sem ela)
  const acordar = (): void => void (document.visibilityState !== 'hidden' && ligacao.acordar());
  addEventListener('online', acordar);
  document.addEventListener('visibilitychange', acordar);
  return { eu: ap.identidade.endereco, rede, ligacao, levar };
}

/** O caminho `rede` deste aparelho, se o Desktop tem um servidor da rede. Cada espaço que o app liga pede o seu. */
export async function caminhoDaRede(ap: Aparelho, lembranca: Lembranca, daPessoa: (aparelho: string) => boolean): Promise<(() => TransportePonte) | null> {
  const rede = await lerRedeDoDesktop();
  const abrir = rede && fioPeloDesktop('rede');
  if (!rede || !abrir) return null;
  // sair da conta e entrar com outra recarrega a página no Desktop; por garantia, a ligação é sempre a deste aparelho
  if (ligada?.eu !== ap.identidade.endereco) {
    ligada = ligar(ap, rede, abrir);
    avisar();
  }
  const { ligacao } = ligada;
  return () =>
    new TransportePonte({
      pedir: () => Promise.resolve({ ok: false, erro: 'rede' }),
      eu: ap.identidade.endereco,
      temConta: () => true,
      aoVivo: ligacao,
      rede: rede.no,
      lembranca,
      daPessoa,
    });
}
