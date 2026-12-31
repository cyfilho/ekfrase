// SPDX-License-Identifier: MPL-2.0

/**
 * DOIS RAMOS DA MESMA LISTA (X13-6; `docs/protocolo/membros/README.md` §9). Com um servidor só, ele põe as entradas em ordem. Pelo
 * pendrive, por outro aparelho e por um segundo servidor, duas pessoas que cuidam da lista podem assinar, cada uma, a entrada
 * seguinte à mesma. Todo aparelho e todo servidor escolhem o mesmo ramo sem conversar, olhando só as duas listas:
 *
 * 1. uma é o começo da outra: fica a maior;
 * 2. senão, do ponto em que se separam em diante, a que tem uma entrada do dono; sem nenhuma do dono, a que tem uma de
 *    administrador (uma saída ou um convite aceito, que qualquer membro assina, não vencem quem cuida da lista);
 * 3. empatou: a primeira entrada diferente, pela mesma ordem (dono, administrador, os outros);
 * 4. empatou de novo: o menor id dessa primeira entrada.
 *
 * Quem foi tirado pelo dono não desfaz a saída assinando um ramo a partir de antes dela: o ramo dele não tem a entrada do dono.
 * O que ficou no ramo que perdeu é refeito pelo aparelho que o assinou (`oQueRefazer`), com uma época maior do que as dos dois.
 */
import { conferirCertificado, enderecoDe, publicasDoJson } from '@ekfrase/identidade';
import { ENTRADAS_MAXIMO, idDaEntrada, type EntradaDeMembros, type EstadoDosMembros, type GuardaDoEspaco } from './membros.ts';
import type { Papel } from './porteiro.ts';

/** O ramo que fica (`igual` = as duas são a mesma) e quantas entradas as duas têm em comum. */
export interface RamoEscolhido {
  readonly fica: 'a' | 'b' | 'igual';
  readonly comum: number;
}

/** As ações que qualquer pessoa assina por si; todas as outras são de quem cuida da lista. */
const POR_SI: readonly string[] = ['aceita', 'sair'];

const pessoaDe = (e: EntradaDeMembros): string | null => {
  const p = publicasDoJson((e.certificado as { pessoa?: unknown } | null)?.pessoa);
  return p && enderecoDe(p);
};

/** Escolhe entre duas listas do mesmo espaço, as duas já conferidas (`lerRegistro`). */
export function escolherRamo(a: readonly EntradaDeMembros[], b: readonly EntradaDeMembros[]): RamoEscolhido {
  const menor = Math.min(a.length, b.length, ENTRADAS_MAXIMO);
  let comum = 0;
  while (comum < menor && idDaEntrada(a[comum] as EntradaDeMembros) === idDaEntrada(b[comum] as EntradaDeMembros)) comum++;
  if (comum === a.length || comum === b.length) return { fica: a.length === b.length ? 'igual' : a.length > b.length ? 'a' : 'b', comum };
  const dono = pessoaDe(a[0] as EntradaDeMembros);
  const forca = (e: EntradaDeMembros) => (pessoaDe(e) === dono ? 2 : POR_SI.includes(e.acao) ? 0 : 1);
  const maisForte = (l: readonly EntradaDeMembros[]) => l.slice(comum).reduce((m, e) => Math.max(m, forca(e)), 0);
  const [ea, eb] = [a[comum] as EntradaDeMembros, b[comum] as EntradaDeMembros];
  const vantagem = maisForte(a) - maisForte(b) || forca(ea) - forca(eb) || (idDaEntrada(ea) < idDaEntrada(eb) ? 1 : -1);
  return { fica: vantagem > 0 ? 'a' : 'b', comum };
}

/** Uma entrada das que chegaram de uma vez, quem a assinou e a lista de antes dela. */
export interface PassoDaLista {
  readonly e: EntradaDeMembros;
  readonly autor: string;
  readonly antes: EstadoDosMembros | null;
}

/**
 * Quantas das entradas que chegaram de uma vez valem aqui (membros §9.4). O servidor que recebe a entrada de quem aceita um convite confere
 * a validade pelo relógio dele. Numa lista que chega inteira só há a data que essa pessoa escreveu, e ela pode ter escrito a que quis:
 * se o convite já venceu, alguém tem de responder pela entrada. Respondem a pessoa dona e os administradores de antes dela (num convite de
 * administrador, só a dona), por uma entrada posterior ou por serem quem traz a lista (`traz`). No aparelho, também a pessoa dele
 * (`eu`), pela própria entrada e pelo que assinou em cima. Da primeira sem ninguém em diante, nada vale.
 */
export function quantasValem(passos: readonly PassoDaLista[], agora: number, quem: { readonly eu?: string | undefined; readonly traz?: string | undefined } = {}): number {
  for (const [i, { e, antes }] of passos.entries()) {
    const convite = e.acao === 'aceita' ? antes?.convites.get(e.alvo as number) : undefined;
    if (!convite || agora <= convite.ate) continue;
    const responde = (p: string) => p === antes?.dono.endereco || (convite.papel !== 'admin' && antes?.membros.get(p)?.papel === 'admin');
    if (quem.traz !== undefined && responde(quem.traz)) continue;
    if (!passos.slice(i).some((x, k) => x.autor === quem.eu || (k > 0 && responde(x.autor)))) return i;
  }
  return passos.length;
}

/** O que um aparelho tinha assinado num ramo que perdeu e ainda faz sentido na lista que ficou. */
export type ParaRefazer =
  | { readonly acao: 'sai'; readonly pessoa: string }
  | { readonly acao: 'sair' }
  | { readonly acao: 'escopo'; readonly escopo: string; readonly fechado: boolean }
  | { readonly acao: 'papel'; readonly pessoa: string; readonly papel: Papel; readonly escopos: readonly string[] | null }
  | { readonly acao: 'cancela'; readonly alvo: number }
  | { readonly acao: 'guarda'; readonly guarda: GuardaDoEspaco }
  /** Entrou por um convite que as duas listas têm: assina de novo os mesmos campos. */
  | { readonly acao: 'aceita'; readonly entrada: EntradaDeMembros };

/**
 * O que o `aparelho` refaz, em ordem, na lista que ficou (`estado`), do que assinou nas entradas perdidas. O convite feito no ramo
 * que perdeu não volta: o link diz o número da entrada dele. As épocas e os marcos também não estão aqui, porque quem cuida da
 * lista já abre as que faltam (`epocaDosRamos`, `faltaMarco`).
 */
export function oQueRefazer(estado: EstadoDosMembros, perdidas: readonly EntradaDeMembros[], aparelho: string): ParaRefazer[] {
  const refazer = new Map<string, ParaRefazer>();
  const primeira = Math.min(...perdidas.map((e) => e.n));
  for (const e of perdidas) {
    const c = conferirCertificado(e.certificado);
    if (!c.ok || c.aparelho !== aparelho) continue;
    const p = e.pessoa ? publicasDoJson(e.pessoa) : null;
    const pessoa = p ? enderecoDe(p) : '';
    const m = estado.membros.get(pessoa);
    // vale o último pedido sobre a mesma coisa
    const por = (chave: string, x: ParaRefazer | null) => void (refazer.delete(chave), x && refazer.set(chave, x));
    if (e.acao === 'sai') por(`p:${pessoa}`, m ? { acao: 'sai', pessoa } : null);
    else if (e.acao === 'sair') por(`p:${pessoa}`, m ? { acao: 'sair' } : null);
    else if (e.acao === 'papel') {
      const escopos = e.v === 2 ? (e.escopos ?? null) : null;
      const igual = m?.papel === e.papel && JSON.stringify(m?.escopos ?? null) === JSON.stringify(escopos);
      por(`p:${pessoa}`, m && !igual ? { acao: 'papel', pessoa, papel: e.papel as Papel, escopos } : null);
    } else if (e.acao === 'escopo' && e.v === 2) {
      const [escopo, fechado] = [e.escopo as string, e.fechado as boolean];
      por(`c:${escopo}`, estado.fechados.has(escopo) !== fechado ? { acao: 'escopo', escopo, fechado } : null);
    } else if (e.acao === 'guarda' && e.guarda) {
      const { no, vale } = e.guarda;
      const cabe = estado.guardas.has(no) !== vale && !(vale && (no === estado.dono.endereco || estado.membros.has(no)));
      por(`g:${no}`, cabe ? { acao: 'guarda', guarda: { no, vale } } : null);
    } else if (e.acao === 'cancela') {
      const alvo = e.alvo as number;
      const convite = alvo < primeira ? estado.convites.get(alvo) : undefined;
      por(`k:${alvo}`, convite && !convite.usado && !convite.cancelado ? { acao: 'cancela', alvo } : null);
    } else if (e.acao === 'aceita') {
      const alvo = e.alvo as number;
      const convite = alvo < primeira ? estado.convites.get(alvo) : undefined;
      por(`p:${pessoa}`, !m && convite && !convite.usado && !convite.cancelado ? { acao: 'aceita', entrada: e } : null);
    }
  }
  return [...refazer.values()];
}

/**
 * A maior época que o ramo que perdeu abriu (0 = nenhuma). Os dois ramos podem ter dado o mesmo número a chaves que pessoas
 * diferentes receberam: quem cuida da lista abre depois uma época global maior do que esta.
 */
export const epocaDosRamos = (perdidas: readonly EntradaDeMembros[]): number => perdidas.reduce((m, e) => Math.max(m, e.epoca ?? 0, ...e.chaves.map((c) => c.epoca)), 0);

/** A menor época que o ramo que perdeu abriu; `null` = nenhuma. Dela em diante, as chaves guardadas podem ser do outro ramo. */
export function primeiraEpocaDosRamos(perdidas: readonly EntradaDeMembros[]): number | null {
  const abertas = perdidas.flatMap((e) => (e.epoca === null || e.epoca === undefined ? [] : [e.epoca]));
  return abertas.length > 0 ? Math.min(...abertas) : null;
}
