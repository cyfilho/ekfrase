// SPDX-License-Identifier: MPL-2.0

/**
 * OS NOMES do Motor (especificação `docs/protocolo/motor/` §1): quem fala (`app:writer`, `plugin:ekfrase.falas`,
 * `nucleo:documentos`), as ações (`writer.ideias.criar`: a primeira parte é o dono) e a versão do protocolo.
 */

/** A versão do protocolo do Motor. Ele atende a atual e a anterior (um ano de convivência, ARQUITETURA §8.1). */
export const API_ATUAL = 1;
export const apiAceita = (v: unknown): boolean => Number.isInteger(v) && (v as number) >= 1 && (v as number) <= API_ATUAL && (v as number) >= API_ATUAL - 1;

/** Os serviços do núcleo (versão 0 do `07` mais `rede` e `conhecimento`). Nenhum app pode ter um destes nomes. */
export const SERVICOS_DO_NUCLEO = ['conta', 'documentos', 'arquivos', 'pedidos', 'eventos', 'plugins', 'atualizacao', 'idiomas', 'tema', 'rede', 'conhecimento'] as const;
export type ServicoDoNucleo = (typeof SERVICOS_DO_NUCLEO)[number];
export const ehServicoDoNucleo = (s: string): s is ServicoDoNucleo => (SERVICOS_DO_NUCLEO as readonly string[]).includes(s);

/** Os serviços do núcleo em que a ação diz o tipo de dado (`dados.tipo`) e a permissão leva o tipo: `documentos.ler:mundo`. */
export const SERVICOS_COM_TIPO: readonly ServicoDoNucleo[] = ['documentos', 'arquivos'];

const PARTE = '[a-z][a-z0-9-]{0,31}';
/** O id de um app: minúsculas, números e hífen; 2 a 32. */
export const ID_APP = /^[a-z][a-z0-9-]{1,31}$/;
/** O id de um plugin: `<grupo>.<nome>` (ex.: `ekfrase.falas-do-zelador`). */
export const ID_PLUGIN = /^[a-z][a-z0-9-]{1,31}\.[a-z][a-z0-9-]{1,31}$/;
/** Uma ação ou um evento: 2 a 4 partes; a primeira é o dono (um app ou um serviço do núcleo). */
export const ACAO = new RegExp(`^${PARTE}(\\.${PARTE}){1,3}$`);
/** Um tipo de dado (`historia`, `nota`, `mundo`). */
export const TIPO = /^[a-z][a-z0-9-]{0,31}$/;
/** Um domínio de rede (`rede:exemplo.org`): sem porta, sem caminho, sem curinga. */
export const DOMINIO = /^(?=.{1,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/;
/** Uma versão: `1.2.3`. */
export const VERSAO = /^(0|[1-9]\d{0,3})\.(0|[1-9]\d{0,4})\.(0|[1-9]\d{0,5})$/;

export type Quem = `app:${string}` | `plugin:${string}` | `nucleo:${string}`;

export function lerQuem(q: unknown): { tipo: 'app' | 'plugin' | 'nucleo'; id: string } | null {
  if (typeof q !== 'string') return null;
  const i = q.indexOf(':');
  const tipo = q.slice(0, i);
  const id = q.slice(i + 1);
  if (tipo === 'app' && ID_APP.test(id) && !ehServicoDoNucleo(id)) return { tipo, id };
  if (tipo === 'plugin' && ID_PLUGIN.test(id)) return { tipo, id };
  if (tipo === 'nucleo' && ehServicoDoNucleo(id)) return { tipo, id };
  return null;
}

/** O dono de uma ação: a primeira parte (`writer` em `writer.ideias.criar`). */
export const donoDaAcao = (acao: string): string => acao.slice(0, acao.indexOf('.'));
