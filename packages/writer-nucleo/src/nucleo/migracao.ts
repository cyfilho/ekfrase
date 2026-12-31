// SPDX-License-Identifier: MPL-2.0

/**
 * A PASSAGEM AO NÚCLEO (X8-1; `docs/writer/PLANO.md` §14.6). Com conta, a ponte é o ÁRBITRO: só um aparelho migra (o
 * primeiro que volta à internet), e os outros põem por cima o que tinham e não subiu. Sem conta, o aparelho migra sozinho.
 *
 * - `migrar`: os passos 1 a 7 do §14.6 (subir e baixar a fila de hoje; `comecar` na ponte; baixar o que chegou no meio;
 *   montar os documentos na tentativa; conferir lendo de volta; subir tudo e ver que a nuvem tem; `feita`). Cair no meio
 *   não estraga nada: a tentativa só vale com a marca `feita`, e o que ela deixou é apagado (`desfazerMontagem`).
 * - `porCima`: a regra 4 (o `mesclar` de hoje sobre o núcleo), uma vez por aparelho.
 * - `levarParaAConta`: os textos de "sem conta" vão para a conta que já está no núcleo (as duas portas: o formato de antes
 *   e o núcleo de sem conta).
 * - `conferir`: a regra 1 (cada registro, campo a campo, cada texto e cada versão antiga, iguais lendo de volta).
 *
 * O árbitro (`Arbitro`) é uma interface: na X8-2 é a ponte (`escrita/migracao`); nos testes, um falso na memória.
 */
import { registroBemFormado, type Armazem, type Despejo } from '../armazem.ts';
import { bemFormado, iguais, padroes, versoesDe, type Colecao, type Registro, type VersaoCena, type VersoesDeCampo } from '../modelo.ts';
import { ehHlc, partesHlc } from '../hlc.ts';
import type { Sincronizador } from '../sincronizador.ts';
import type { EscritaNoNucleo, ResultadoDeAplicar } from './escrita-nucleo.ts';
import { comTipo } from './itens.ts';
import { levarMetaEDias, type LocalDoAparelho } from './local.ts';
import { semOQueFica, topoDosRegistros } from './origem.ts';

const MINUTO = 60_000;

/** Esperas crescentes para tentar abrir/passar no núcleo por trás (30 s, 2 min, 5 min, depois 15 min). */
export const ESPERAS_POR_TRAS = [30_000, 2 * MINUTO, 5 * MINUTO, 15 * MINUTO] as const;

export function proximaEsperaPorTras(tentativa: number): number {
  const i = Math.min(Math.max(0, tentativa), ESPERAS_POR_TRAS.length - 1);
  return ESPERAS_POR_TRAS[i]!;
}

/** O que a ponte diz da conta (`GET escrita/migracao`). */
export type EstadoNaPonte =
  | { readonly estado: 'antigo' }
  | { readonly estado: 'migrando'; readonly tentativa: number; readonly aparelho: string; readonly prazo: number }
  | { readonly estado: 'nucleo'; readonly tentativa: number; readonly feita: number };

/** A resposta do `comecar`: a tentativa e o prazo, ou por que não. */
export type Comeco =
  | { readonly ok: true; readonly tentativa: number; readonly prazo: number }
  | { readonly ok: false; readonly erro: 'ocupado' | 'feita' | 'rede'; readonly tentativa?: number };

/** O árbitro da migração (a ponte, `escrita/migracao`). Nada lança: sem rede, `null`/`false`/`rede`. */
export interface Arbitro {
  ver(): Promise<EstadoNaPonte | null>;
  /** Marca a conta "migrando" para este aparelho (`aparelho`: o endereço dele). */
  comecar(aparelho: string): Promise<Comeco>;
  /** Mais 10 minutos de prazo. `false`: a tentativa não é mais esta (venceu) ou sem rede. */
  renovar(tentativa: number): Promise<boolean>;
  /** A conta passa ao núcleo com esta tentativa. `false`: venceu, ou sem rede. */
  feita(tentativa: number): Promise<boolean>;
  /** Este aparelho desiste (a conta volta ao formato de antes). */
  desistir(tentativa: number): Promise<void>;
}

/** O Writer de hoje, no aparelho que migra. */
export interface PassosV1 {
  readonly armazem: Armazem;
  /** Passo 1: sobe a fila e baixa o que falta. `true` = a fila subiu (os recusados ficam e vão na migração). */
  sincronizar(): Promise<boolean>;
  /** Passo 3: só baixa (a ponte já responde `migrando` ao enviar). `true` = baixou tudo. */
  puxar(): Promise<boolean>;
}

/** Os passos do Writer de hoje pelo `Sincronizador` dele. */
export function passosDoV1(armazem: Armazem, sinc: Sincronizador): PassosV1 {
  return {
    armazem,
    sincronizar: async () => {
      const e = await sinc.sincronizar();
      return e.pendentes === 0 && (e.situacao === 'em-dia' || e.erro === 'recusado');
    },
    puxar: async () => (await sinc.puxarAgora()) === null,
  };
}

export type MotivoSemRede = 'nuvem-sem-resposta' | 'estante-nao-chegou' | 'aparelho-revogado' | 'sem-tentativa' | 'cancelado';

export type ResultadoDaMigracao =
  /** Este aparelho migrou com a tentativa `tentativa`. */
  | { readonly resultado: 'migrou'; readonly tentativa: number }
  /** A conta já estava no núcleo (outro aparelho migrou): falta só o "por cima" deste. */
  | { readonly resultado: 'ja-migrou'; readonly tentativa: number }
  /** Outro aparelho está migrando agora: tentar de novo depois. */
  | { readonly resultado: 'ocupado' }
  /** Sem rede (ou a fila de hoje não subiu): tentar de novo depois. */
  | { readonly resultado: 'sem-rede'; readonly motivo?: MotivoSemRede }
  /** Lendo de volta, algo não ficou igual: nada passou; o Writer continua como hoje. */
  | { readonly resultado: 'conferencia'; readonly diferencas: readonly string[] }
  /** Caiu no meio (o prazo, a nuvem, a ponte): nada passou; tentar de novo depois. */
  | { readonly resultado: 'caiu'; readonly motivo: string };

export interface OpcoesDaMigracao {
  readonly escrita: EscritaNoNucleo;
  readonly v1: PassosV1;
  /** `null` = sem conta (migra sozinho, sem nuvem). */
  readonly arbitro: Arbitro | null;
  readonly local: LocalDoAparelho;
  readonly agora?: () => number;
  /** De quanto em quanto tempo renovar o prazo (2 min; 0 = não renovar). */
  readonly renovarACada?: number;
  /** Desiste sozinho se passar isto sem conseguir renovar (8 min). */
  readonly desistirDepois?: number;
  /** Quanto esperar a nuvem ter tudo no passo 6 (60 s por espaço). */
  readonly esperaDaNuvem?: number;
  /** Chamado ao começar cada passo (1 a 7): o andamento na tela; nos testes, onde cair. */
  readonly aoPasso?: (passo: number) => void | Promise<void>;
  /** A conta já passou noutro aparelho e a estante ainda não está aqui: começou a baixá-la (a tela mostra). */
  readonly aoBaixar?: () => void;
  /** Interrompe esperas e tentativas (Cancelar na tela). */
  readonly sinal?: AbortSignal;
  /** Fração monotônica de 0 a 1 durante a passagem ou espera pela estante. */
  readonly aoAndamento?: (fracao: number) => void;
}

class Caiu extends Error {
  readonly motivo: string;
  constructor(motivo: string) {
    super(motivo);
    this.motivo = motivo;
  }
}

/**
 * Passa os dados do Writer de hoje ao núcleo (§14.6). Nunca lança: o resultado diz o que houve. Depois de `migrou` ou
 * `ja-migrou`, chamar `porCima` (no `migrou` ele já é chamado aqui, para o que este aparelho escreveu no meio).
 */
export async function migrar(o: OpcoesDaMigracao): Promise<ResultadoDaMigracao> {
  const w = o.escrita;
  const agora = o.agora ?? Date.now;
  if (o.sinal?.aborted) return { resultado: 'sem-rede', motivo: 'cancelado' };
  if (w.pronta && w.tentativa !== null) {
    o.aoAndamento?.(1);
    return { resultado: 'ja-migrou', tentativa: w.tentativa };
  }
  const passo = async (n: number) => {
    if (o.sinal?.aborted) throw new Caiu('cancelado');
    o.aoAndamento?.(n / 7);
    await o.aoPasso?.(n);
  };

  if (!o.arbitro) return migrarSemConta(o, passo, agora);
  const arbitro = o.arbitro;

  const estado = await arbitro.ver().catch(() => null);
  if (o.sinal?.aborted) return { resultado: 'sem-rede', motivo: 'cancelado' };
  if (!estado) return { resultado: 'sem-rede', motivo: 'nuvem-sem-resposta' };
  if (estado.estado === 'nucleo') return jaMigrou(w, estado.tentativa, o.aoBaixar, o.sinal, o.aoAndamento);
  if (estado.estado === 'migrando' && estado.aparelho !== w.eu) return { resultado: 'ocupado' };

  try {
    await passo(1);
  } catch (e) {
    if (e instanceof Caiu && e.motivo === 'cancelado') return { resultado: 'sem-rede', motivo: 'cancelado' };
    throw e;
  }
  if (!(await o.v1.sincronizar().catch(() => false))) return { resultado: 'sem-rede', motivo: o.sinal?.aborted ? 'cancelado' : 'nuvem-sem-resposta' };

  try {
    await passo(2);
  } catch (e) {
    if (e instanceof Caiu && e.motivo === 'cancelado') return { resultado: 'sem-rede', motivo: 'cancelado' };
    throw e;
  }
  const c = await arbitro.comecar(w.eu).catch((): Comeco => ({ ok: false, erro: 'rede' }));
  if (!c.ok) {
    if (c.erro === 'feita' && c.tentativa !== undefined) return jaMigrou(w, c.tentativa, o.aoBaixar, o.sinal, o.aoAndamento);
    return c.erro === 'ocupado' ? { resultado: 'ocupado' } : { resultado: 'sem-rede', motivo: o.sinal?.aborted ? 'cancelado' : 'nuvem-sem-resposta' };
  }
  const t = c.tentativa;
  let renovada = agora();
  const desistirDepois = o.desistirDepois ?? 8 * MINUTO;
  const cada = o.renovarACada ?? 2 * MINUTO;
  const relogio =
    cada > 0
      ? setInterval(() => {
          void arbitro
            .renovar(t)
            .then((ok) => {
              if (ok) renovada = agora();
            })
            .catch(() => undefined);
        }, cada)
      : null;
  const vivo = () => {
    if (agora() - renovada > desistirDepois) throw new Caiu('prazo');
  };
  let montou = false;
  try {
    await passo(3);
    vivo();
    if (!(await o.v1.puxar().catch(() => false))) throw new Caiu('rede');

    await passo(4);
    vivo();
    await w.comecarMontagem(t);
    montou = true;
    const despejo = await despejoBemFormado(o.v1.armazem);
    await w.aplicarRegistros(despejo.registros, { modo: 'migrar', versoes: despejo.versoes });
    await w.descarregar();

    await passo(5);
    vivo();
    const diferencas = await conferir(w, despejo);
    if (diferencas.length) {
      await desfazer(w, arbitro, t);
      return { resultado: 'conferencia', diferencas };
    }

    await passo(6);
    vivo();
    // RA-6/M2: o Cancelar para também a subida (antes, só depois da espera da nuvem, até 60 s)
    const nuvem = await w.sincronizarTudo({ sentidos: ['subir'], ...(o.esperaDaNuvem !== undefined ? { espera: o.esperaDaNuvem } : {}), ...(o.sinal ? { sinal: o.sinal } : {}) });
    if (o.sinal?.aborted) throw new Caiu('cancelado');
    if (!nuvem.estante || nuvem.historias.length) throw new Caiu('nuvem');

    await passo(7);
    vivo();
    if (!(await arbitro.feita(t).catch(() => false))) throw new Caiu('prazo');
    if (relogio) clearInterval(relogio);
    await w.concluirMontagem(t);
    await levarMetaEDias(o.v1.armazem, o.local);
    // o que este aparelho escreveu no meio (outra aba do Writer de antes) e as versões antigas que faltarem
    await porCima({ escrita: w, v1: o.v1.armazem, local: o.local, ...(o.esperaDaNuvem !== undefined ? { espera: o.esperaDaNuvem } : {}) }).catch(() => undefined);
    return { resultado: 'migrou', tentativa: t };
  } catch (e) {
    if (montou) await desfazer(w, arbitro, t);
    else await arbitro.desistir(t).catch(() => undefined);
    return { resultado: 'caiu', motivo: e instanceof Caiu ? e.motivo : 'erro' };
  } finally {
    if (relogio) clearInterval(relogio);
  }
}

/** Tudo o que o Writer de hoje tem neste aparelho (o registro estragado fica de fora, como no `receber`). */
async function despejoBemFormado(a: Armazem): Promise<Despejo> {
  const d = await a.despejar();
  return { ...d, registros: d.registros.filter(registroBemFormado) };
}

async function desfazer(w: EscritaNoNucleo, arbitro: Arbitro | null, t: number): Promise<void> {
  await arbitro?.desistir(t).catch(() => undefined);
  await w.desfazerMontagem(t).catch(() => undefined);
}

/**
 * A conta já está no núcleo: passa a valer a tentativa da ponte. A estante pode ainda não ter chegado (este aparelho é
 * novo): baixa SÓ ela (as histórias vêm depois, pelo passeio) e tenta de novo até 3 vezes (FB-0049/0052: num aparelho
 * lento, a estante não chegava em 20 s, o Writer abria no formato de antes e a ponte respondia `migrou`).
 */
async function jaMigrou(w: EscritaNoNucleo, t: number, aoBaixar?: () => void, sinal?: AbortSignal, aoAndamento?: (fracao: number) => void): Promise<ResultadoDaMigracao> {
  if (sinal?.aborted) return { resultado: 'sem-rede', motivo: 'cancelado' };
  if (await w.definirTentativa(t)) {
    aoAndamento?.(1);
    return { resultado: 'ja-migrou', tentativa: t };
  }
  aoBaixar?.();
  let maior = 0;
  const progredir = (f: number) => {
    const limitado = Math.max(0, Math.min(1, f));
    if (limitado > maior) {
      maior = limitado;
      aoAndamento?.(limitado);
    }
  };
  let motivo: Exclude<MotivoSemRede, 'cancelado'> = 'estante-nao-chegou';
  for (let i = 0; i < 3; i++) {
    if (sinal?.aborted) return { resultado: 'sem-rede', motivo: 'cancelado' };
    progredir(i / 3);
    const inicio = Date.now();
    const relogio = setInterval(() => {
      if (!sinal?.aborted) progredir((i + Math.min(0.95, (Date.now() - inicio) / 20_000)) / 3);
    }, 500);
    let res: { readonly estante: boolean; readonly historias: string[] } | null = null;
    try {
      res = await w.sincronizarTudo({ sentidos: ['baixar'], espera: 20_000, soEstante: true, ...(sinal ? { sinal } : {}) }).catch(() => null);
    } finally {
      clearInterval(relogio);
    }
    if (sinal?.aborted) return { resultado: 'sem-rede', motivo: 'cancelado' };
    if (await w.definirTentativa(t)) {
      progredir(1);
      return { resultado: 'ja-migrou', tentativa: t };
    }
    const diag = typeof (w as { diagnostico?: () => { fronteira?: string; recusados?: Record<string, number>; tentativas?: readonly number[] } }).diagnostico === 'function' ? w.diagnostico() : null;
    // só `revogado` (RA-3/M2): um aparelho ainda desconhecido (um aparelho novo da pessoa) não é aparelho revogado
    if (diag?.fronteira === 'ok' && (diag.recusados?.['revogado'] ?? 0) > 0 && (diag.tentativas?.length ?? 0) === 0) {
      progredir(1);
      return { resultado: 'sem-rede', motivo: 'aparelho-revogado' };
    }
    if (res === null || diag?.fronteira === 'sem-resposta') motivo = 'nuvem-sem-resposta';
    else if (!res.estante) motivo = 'estante-nao-chegou';
    else motivo = 'sem-tentativa';
  }
  progredir(1);
  return { resultado: 'sem-rede', motivo };
}

async function migrarSemConta(o: OpcoesDaMigracao, passo: (n: number) => Promise<void>, agora: () => number): Promise<ResultadoDaMigracao> {
  const w = o.escrita;
  const t = agora();
  try {
    await passo(4);
    await w.comecarMontagem(t);
    const despejo = await despejoBemFormado(o.v1.armazem);
    await w.aplicarRegistros(despejo.registros, { modo: 'migrar', versoes: despejo.versoes });
    await w.descarregar();
    await passo(5);
    const diferencas = await conferir(w, despejo);
    if (diferencas.length) {
      await desfazer(w, null, t);
      return { resultado: 'conferencia', diferencas };
    }
    await passo(7);
    await w.concluirMontagem(t);
    await levarMetaEDias(o.v1.armazem, o.local);
    await porCima({ escrita: w, v1: o.v1.armazem, local: o.local }).catch(() => undefined);
    return { resultado: 'migrou', tentativa: t };
  } catch {
    await desfazer(w, null, t);
    return { resultado: 'caiu', motivo: 'erro' };
  }
}

/** O que o "por cima" (e o levar para a conta) fez: `ja` = este aparelho já pôs; `sem-rede` = não deu para baixar tudo antes. */
export type ResultadoDoPorCima = { readonly feito: true; readonly aplicado: ResultadoDeAplicar } | { readonly feito: false; readonly motivo: 'ja' | 'sem-rede' };

/**
 * Antes de pôr por cima, este aparelho precisa ter TUDO o que a nuvem tem (a estante e cada história, com as cenas): uma
 * cena que ainda não chegou pareceria nova e ganharia outro documento de texto.
 */
async function baixarTudo(w: EscritaNoNucleo, espera?: number): Promise<boolean> {
  const r = await w.sincronizarTudo({ sentidos: ['baixar'], ...(espera !== undefined ? { espera } : {}) }).catch(() => null);
  return !!r && r.estante && r.historias.length === 0;
}

/**
 * O que o "por cima" já levou deste aparelho (no `LocalDoAparelho`, por dono): o id de cada registro do formato de antes e
 * a versão com que foi. A segunda passada (RA-6/S1) leva só o que mudou desde então.
 */
const CHAVE_LEVADOS = 'por-cima-levou';

async function lerLevados(local: LocalDoAparelho): Promise<Map<string, string> | null> {
  const v = await local.lerConfig(CHAVE_LEVADOS);
  if (!v || typeof v !== 'object' || Array.isArray(v)) return null;
  const m = new Map<string, string>();
  for (const [id, versao] of Object.entries(v as Record<string, unknown>)) if (typeof versao === 'string') m.set(id, versao);
  return m;
}

/** Guarda o que o "por cima" levou (o `estado.ts` também chama, quando o formato de antes não tinha nada para levar). */
export async function marcarLevados(local: LocalDoAparelho, registros: readonly Pick<Registro, 'id' | 'versao'>[], antes?: ReadonlyMap<string, string> | null): Promise<void> {
  const o: Record<string, string> = Object.fromEntries(antes ?? []);
  for (const r of registros) o[r.id] = r.versao;
  await local.gravarConfig(CHAVE_LEVADOS, o);
}

/**
 * A REGRA 4 (§14.6): põe por cima, no núcleo, o que este aparelho tem do formato de antes e o servidor não (a fila e os
 * recusados), com as versões antigas das cenas e a meta e os dias. Uma vez por aparelho (`porCima` na estante), só depois
 * de baixar tudo.
 *
 * RA-6/S1, a SEGUNDA PASSADA: depois disso, o Writer de antes ainda pode escrever (a folha aberta na sessão antiga enquanto a
 * nova esperava, outra aba). Chamado de novo, o "por cima" leva só os registros que mudaram desde a vez anterior (a versão
 * difere da que foi levada; ou, num aparelho que passou antes deste conserto, os escritos depois da marca), sem pedir a rede:
 * o núcleo já tinha tudo na primeira. `ja` = nada de novo.
 *
 * `porMidia`: o aparelho entrou na conta por uma mídia e o servidor não responde. O que nasceu aqui e nunca subiu (`base` nula) não existe em
 * outro lugar e entra sem baixar nada. Se um só registro já tinha ido ao servidor, tudo espera a internet, como sempre.
 */
export async function porCima(o: { readonly escrita: EscritaNoNucleo; readonly v1: Armazem; readonly local: LocalDoAparelho; readonly espera?: number; readonly porMidia?: boolean }): Promise<ResultadoDoPorCima> {
  const w = o.escrita;
  if (!w.pronta) throw new Error('sem-migracao');
  if (w.pos) {
    const todos = (await o.v1.pendentesComBase()).filter(registroBemFormado);
    const levados = await lerLevados(o.local);
    const desde = w.quandoPorCima();
    const novos = todos.filter((r) => (levados ? levados.get(r.id) !== r.versao : desde !== null && depoisDe(r, desde)));
    if (!novos.length) {
      // o aparelho que passou antes deste conserto ganha aqui a lista do que já foi
      if (!levados) await marcarLevados(o.local, todos);
      return { feito: false, motivo: 'ja' };
    }
    const ids = new Set(novos.filter((r) => r.colecao === 'cenas').map((r) => r.id));
    const versoes = (await todasAsVersoes(o.v1)).filter((v) => ids.has(v.cena));
    const aplicado = await w.aplicarRegistros(novos, { modo: 'porCima', versoes });
    await w.descarregar();
    await marcarLevados(o.local, todos, levados);
    return { feito: true, aplicado };
  }
  const soDaqui = async () => (await o.v1.pendentesComBase()).every((r) => r.base === null);
  if (!(o.porMidia && (await soDaqui())) && !(await baixarTudo(w, o.espera))) return { feito: false, motivo: 'sem-rede' };
  const pendentes = (await o.v1.pendentesComBase()).filter(registroBemFormado);
  const versoes = await todasAsVersoes(o.v1);
  const aplicado = await w.aplicarRegistros(pendentes, { modo: 'porCima', versoes });
  await levarMetaEDias(o.v1, o.local);
  await w.descarregar();
  await marcarLevados(o.local, pendentes);
  w.marcarPorCima();
  return { feito: true, aplicado };
}

/** Algum campo do registro foi gravado depois de `desde` (o relógio do registro nunca fica atrás do relógio do aparelho). */
function depoisDe(r: Registro, desde: number): boolean {
  const vs = [r.versao, ...Object.values(versoesDe(r.dados))];
  return vs.some((v) => typeof v === 'string' && ehHlc(v) && partesHlc(v).tempo >= desde);
}

/** As versões de cena que este aparelho guarda (as de todas as cenas, também as apagadas). */
async function todasAsVersoes(a: Armazem): Promise<VersaoCena[]> {
  const saida: VersaoCena[] = [];
  for (const c of await a.listar('cenas', { apagados: true })) saida.push(...(await a.versoesDaCena(c.id)));
  return saida;
}

/** A meta e os dias de um cantinho para outro (os dias somam: só quando os de cá saem logo depois). */
export async function levarMetaEDiasDaqui(de: LocalDoAparelho | Armazem, para: LocalDoAparelho): Promise<void> {
  if ('despejar' in de) return void (await levarMetaEDias(de, para));
  const meta = await de.lerConfig('meta_dia');
  if (typeof meta === 'number' && meta > 0 && (await para.lerConfig('meta_dia')) === undefined) await para.gravarConfig('meta_dia', meta);
  for (const d of await de.dias()) await para.somarDia(d.data, d.palavras);
}

/** Tudo o que um lugar guarda, como registros do formato de antes. Do núcleo, sem as histórias de outras pessoas. */
export async function lerLote(de: Armazem | EscritaNoNucleo): Promise<{ readonly registros: Registro[]; readonly versoes: VersaoCena[] }> {
  if ('despejar' in de) return despejoBemFormado(de);
  const registros: Registro[] = [];
  const versoes: VersaoCena[] = [];
  if (!de.pronta) return { registros, versoes };
  for (const [id, l] of await de.lerTudo({ soDaPessoa: true })) {
    registros.push(registroDoLido(id, l.colecao, l.entidade as unknown as Record<string, unknown>, l.versoes));
    if (l.colecao === 'cenas') for (const h of await de.historicoDaCena(id)) versoes.push({ ...h, id: `${id}:${h.criado_em}` });
  }
  return { registros, versoes };
}

/**
 * Leva os textos de "sem conta" para a conta, que já está no núcleo (`para.pronta`): o que veio do formato de antes (um
 * `Armazem`) ou do núcleo de sem conta (uma `EscritaNoNucleo`). Tudo entra com os mesmos ids, como no "por cima" (o que a
 * conta já tem é juntado pela versão; nada duplica). As versões das cenas vêm como `antiga`.
 *
 * RA-3/M3: do núcleo, só o que é da pessoa de `de` (`lerTudo({ soDaPessoa })`: ao sair da conta, as histórias
 * compartilhadas por outras pessoas ficam só no armazém da conta); `o.deixar` (histórias e ideias soltas, `origem.ts`)
 * fica fora; e nenhuma história que `para` tem como de outra pessoa é mexida (uma cópia antiga ao conserto não vira dela).
 * `o.aoLevar` recebe as histórias e ideias soltas que foram. `o.semBaixar`: quem chama sabe que nada disto já esteve numa conta (os ids só
 * existem aqui) e que o servidor não responde, porque o aparelho entrou por uma mídia.
 *
 * W-LEVAR: do aparelho para a conta, o app usa o `levarDaqui` (`levar.ts`), que confere cada história antes de tirar a cópia. Este é o da saída
 * da conta (a cópia que fica aqui). A história que a pessoa apagou em sem conta não recebe nada (`sem-permissao`, e a cópia de todas parava
 * ali): se a da conta está viva, a daqui sai antes e volta inteira.
 */
export async function levarParaAConta(
  de: Armazem | EscritaNoNucleo,
  para: EscritaNoNucleo,
  local?: { readonly de: LocalDoAparelho | Armazem; readonly para: LocalDoAparelho },
  espera?: number,
  o?: { readonly deixar?: ReadonlySet<string>; readonly aoLevar?: (topo: readonly string[]) => void | Promise<void>; readonly semBaixar?: boolean },
): Promise<ResultadoDoPorCima> {
  if (!para.pronta) throw new Error('sem-migracao');
  if (!o?.semBaixar && !(await baixarTudo(para, espera))) return { feito: false, motivo: 'sem-rede' };
  let { registros, versoes } = await lerLote(de);
  const deixar = new Set(o?.deixar ?? []);
  for (const t of topoDosRegistros(registros)) if (para.historiaDeOutraPessoa(t)) deixar.add(t);
  registros = semOQueFica(registros, deixar);
  // a apagada na conta não vira cópia; a apagada só em `para` abre lugar para a da conta (se `para` tem nuvem, o fim dela vale, e fica)
  const mortas = new Set<string>();
  for (const r of registros) {
    if (r.colecao !== 'historias') continue;
    if (r.apagado) mortas.add(r.id);
    else if ((await para.situacaoDaHistoria(r.id)) === 'apagada' && !(await para.esquecerDaqui(r.id).then(() => true, () => false))) mortas.add(r.id);
  }
  registros = semOQueFica(registros, mortas);
  const vao = new Set(registros.map((r) => r.id));
  versoes = versoes.filter((v) => vao.has(v.cena));
  const aplicado = await para.aplicarRegistros(registros, { modo: 'porCima', versoes });
  await o?.aoLevar?.(topoDosRegistros(registros));
  if (local) await levarMetaEDiasDaqui(local.de, local.para);
  await para.descarregar();
  return { feito: true, aplicado };
}

/**
 * Copia os textos vivos do núcleo (`de`) para um armazém v1 (`destino`), preservando os mesmos ids e o histórico.
 * Usado na casca / Writer OS ao sair da conta (FB-0062) para manter uma cópia local no computador/pendrive. Só o que é
 * da pessoa (RA-3/M3): as histórias compartilhadas por outras pessoas ficam só no armazém da conta. `aoCopiar` recebe as
 * histórias e ideias soltas copiadas (para marcar a origem, `origem.ts`).
 */
export async function copiarNucleoParaV1(
  de: EscritaNoNucleo,
  destino: Armazem,
  local?: LocalDoAparelho,
  aoCopiar?: (topo: readonly string[]) => void | Promise<void>,
): Promise<number> {
  const registros: Registro[] = [];
  const versoes: VersaoCena[] = [];
  for (const [id, l] of await de.lerTudo({ soDaPessoa: true })) {
    if (l.entidade.apagado) continue;
    registros.push(registroDoLido(id, l.colecao, l.entidade as unknown as Record<string, unknown>, l.versoes));
    if (l.colecao === 'cenas') {
      for (const h of await de.historicoDaCena(id)) versoes.push({ ...h, id: `${id}:${h.criado_em}` });
    }
  }
  const dias = local ? await local.dias() : [];
  const meta = local ? await local.lerConfig('meta_dia') : undefined;
  const config: Record<string, unknown> = typeof meta === 'number' && meta > 0 ? { meta_dia: meta } : {};
  await destino.receber({ registros, versoes, dias, config });
  await aoCopiar?.(topoDosRegistros(registros));
  return registros.length;
}

/** Uma entidade lida do núcleo como registro do formato de antes (os campos, `apagado` e as versões de campo). */
function registroDoLido(id: string, colecao: Colecao, e: Record<string, unknown>, versoes: VersoesDeCampo): Registro {
  const dados: Record<string, unknown> = {};
  for (const c of Object.keys(padroes(colecao))) if (e[c] !== undefined) dados[c] = e[c];
  dados['_v'] = { ...versoes };
  return { id, colecao, versao: typeof e['versao'] === 'string' ? (e['versao'] as string) : '', apagado: e['apagado'] === true, dados: dados as Registro['dados'] };
}

const MAX_DIFERENCAS = 20;

/**
 * A REGRA 1 (§14.6, passo 5): lê de volta e compara com os registros, campo a campo: cada entidade (também as apagadas),
 * `apagado`, as versões de campo, cada texto de cena e cada versão antiga. Nada a mais (só as histórias apagadas que a
 * migração cria para quem não tinha história). Devolve as diferenças (vazio = igual).
 */
export async function conferir(w: EscritaNoNucleo, d: Pick<Despejo, 'registros' | 'versoes'>): Promise<string[]> {
  const dif: string[] = [];
  const anotar = (s: string) => {
    if (dif.length < MAX_DIFERENCAS) dif.push(s);
  };
  let tudo: Awaited<ReturnType<EscritaNoNucleo['lerTudo']>>;
  try {
    tudo = await w.lerTudo();
  } catch {
    return ['duplicado'];
  }
  const ids = new Set<string>();
  const cenas = new Set<string>();
  for (const r of d.registros) {
    ids.add(r.id);
    const l = tudo.get(r.id);
    if (!l) {
      anotar(`${r.colecao}/${r.id}: falta`);
      continue;
    }
    if (l.colecao !== r.colecao) {
      anotar(`${r.colecao}/${r.id}: colecao`);
      continue;
    }
    if (r.colecao === 'cenas') cenas.add(r.id);
    const e = l.entidade as unknown as Record<string, unknown>;
    if (e['apagado'] !== r.apagado) anotar(`${r.colecao}/${r.id}: apagado`);
    for (const [c, padrao] of Object.entries(padroes(r.colecao) as unknown as Record<string, unknown>)) {
      const bruto = r.dados[c];
      const esperado = r.colecao === 'cenas' && c === 'texto' ? bemFormado(typeof bruto === 'string' ? bruto : '') : bruto === undefined ? padrao : comTipo(bemFormado(bruto), padrao);
      if (!iguais(esperado, e[c])) anotar(`${r.colecao}/${r.id}: ${c}`);
    }
    for (const [c, v] of Object.entries(versoesDe(r.dados))) if (l.versoes[c] !== v) anotar(`${r.colecao}/${r.id}: _v.${c}`);
  }
  for (const [id, l] of tudo) {
    if (ids.has(id)) continue;
    if (!(l.colecao === 'historias' && l.entidade.apagado)) anotar(`${l.colecao}/${id}: a mais`);
  }
  const porCena = new Map<string, VersaoCena[]>();
  for (const v of d.versoes) if (cenas.has(v.cena)) porCena.set(v.cena, [...(porCena.get(v.cena) ?? []), v]);
  for (const [cena, vs] of porCena) {
    const antigas = await w.versoesAntigasDa(cena);
    for (const v of vs) if (!antigas.some((a) => a.quando === v.criado_em && a.texto === bemFormado(v.texto))) anotar(`versoes/${cena}: ${v.criado_em}`);
  }
  return dif;
}

/**
 * A CONFERÊNCIA DE ANTES DE LIMPAR (§14.9): 30 dias depois de este aparelho passar ao núcleo, o formato de antes (os
 * registros, as `versoes_cena`, a fila) só sai daqui se nada dele deixou de estar no núcleo. É a regra 1 de novo, mas com o
 * núcleo andando: valem o mesmo valor, ou o núcleo com o campo numa versão igual ou mais nova (alguém mexeu depois, em
 * qualquer aparelho), ou, no texto de uma cena, uma cópia de conflito com o texto daqui (o "por cima"). As versões antigas de
 * uma cena valem enquanto o histórico dela no núcleo não encheu (cheio, as mais velhas saem por regra, como saíam antes).
 * Só depois do "por cima" deste aparelho (`w.pos`; senão, `por-cima`): antes dele, a fila daqui (o que não subiu) ainda não
 * está no núcleo, e um texto do núcleo mais novo não quer dizer que o daqui esteja lá.
 * Vazio = pode limpar; senão, as diferenças (no máximo 20) e nada sai.
 */
export async function conferirParaLimpar(w: EscritaNoNucleo, d: Pick<Despejo, 'registros' | 'versoes'>, maximoDeVersoes = 50): Promise<string[]> {
  if (!w.pos) return ['por-cima'];
  const dif: string[] = [];
  const anotar = (s: string) => {
    if (dif.length < MAX_DIFERENCAS) dif.push(s);
  };
  let tudo: Awaited<ReturnType<EscritaNoNucleo['lerTudo']>>;
  try {
    tudo = await w.lerTudo();
  } catch {
    return ['duplicado'];
  }
  const novaOuIgual = (nucleo: string | undefined, antes: string | undefined) => !!nucleo && !!antes && nucleo >= antes;
  const copias = new Map<string, string[]>();
  for (const [, l] of tudo) {
    const e = l.entidade as unknown as Record<string, unknown>;
    if (l.colecao === 'cenas' && typeof e['conflito_de'] === 'string') copias.set(e['conflito_de'], [...(copias.get(e['conflito_de']) ?? []), String(e['texto'] ?? '')]);
  }
  const cenas = new Set<string>();
  for (const r of d.registros) {
    const l = tudo.get(r.id);
    // já estava apagado antes, e as 48 h da lixeira o tiraram do núcleo
    if (!l && r.apagado) continue;
    if (!l || l.colecao !== r.colecao) {
      anotar(`${r.colecao}/${r.id}: falta`);
      continue;
    }
    if (r.colecao === 'cenas') cenas.add(r.id);
    const e = l.entidade as unknown as Record<string, unknown>;
    const vAntes = versoesDe(r.dados);
    if (e['apagado'] !== r.apagado && !novaOuIgual(l.entidade.versao, r.versao)) anotar(`${r.colecao}/${r.id}: apagado`);
    for (const [c, padrao] of Object.entries(padroes(r.colecao) as unknown as Record<string, unknown>)) {
      const bruto = r.dados[c];
      const texto = r.colecao === 'cenas' && c === 'texto';
      const esperado = texto ? bemFormado(typeof bruto === 'string' ? bruto : '') : bruto === undefined ? padrao : comTipo(bemFormado(bruto), padrao);
      if (iguais(esperado, e[c]) || novaOuIgual(l.versoes[c], vAntes[c] ?? r.versao)) continue;
      if (texto && (copias.get(r.id) ?? []).includes(esperado as string)) continue;
      anotar(`${r.colecao}/${r.id}: ${c}`);
    }
  }
  const porCena = new Map<string, VersaoCena[]>();
  for (const v of d.versoes) if (cenas.has(v.cena)) porCena.set(v.cena, [...(porCena.get(v.cena) ?? []), v]);
  for (const [cena, vs] of porCena) {
    if ((await w.historicoDaCena(cena).catch(() => [])).length >= maximoDeVersoes) continue;
    const antigas = await w.versoesAntigasDa(cena);
    for (const v of vs) if (!antigas.some((a) => a.quando === v.criado_em && a.texto === bemFormado(v.texto))) anotar(`versoes/${cena}: ${v.criado_em}`);
  }
  return dif;
}
