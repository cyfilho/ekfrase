// SPDX-License-Identifier: MPL-2.0

/**
 * AS PERMISSÕES (ARQUITETURA §8.5; especificação §3). Quatro formas:
 * - `writer.ideias.criar`: pedir esta ação ao dono dela;
 * - `documentos.ler:mundo`: um serviço do núcleo que leva o tipo de dado (`documentos`, `arquivos`);
 * - `evento:writer.ideia.criada`: ouvir este evento;
 * - `rede:exemplo.org`: falar com este endereço (vem desligada; no Writer OS, nunca).
 * Os tipos sensíveis (a saúde, as finanças e o diário do Persis) pedem confirmação à parte a cada uso novo.
 */
import { ACAO, DOMINIO, donoDaAcao, ehServicoDoNucleo, SERVICOS_COM_TIPO, TIPO, type ServicoDoNucleo } from './nomes.ts';

export const TIPOS_SENSIVEIS: readonly string[] = ['saude', 'financas', 'diario'];

export type Permissao =
  | { forma: 'acao'; acao: string }
  | { forma: 'tipo'; acao: string; tipo: string }
  | { forma: 'evento'; acao: string }
  | { forma: 'rede'; dominio: string };

export type Perigo = 'comum' | 'sensivel' | 'rede';

/** Lê uma permissão em texto; `null` se não for nenhuma das quatro formas. */
export function lerPermissao(texto: unknown): Permissao | null {
  if (typeof texto !== 'string' || texto.length > 300) return null;
  if (texto.startsWith('rede:')) {
    const dominio = texto.slice(5);
    return DOMINIO.test(dominio) ? { forma: 'rede', dominio } : null;
  }
  if (texto.startsWith('evento:')) {
    const acao = texto.slice(7);
    return ACAO.test(acao) ? { forma: 'evento', acao } : null;
  }
  const [acao, tipo, sobra] = texto.split(':');
  if (sobra !== undefined || !acao || !ACAO.test(acao)) return null;
  const dono = donoDaAcao(acao);
  const comTipo = ehServicoDoNucleo(dono) && SERVICOS_COM_TIPO.includes(dono as ServicoDoNucleo);
  if (comTipo) return tipo !== undefined && TIPO.test(tipo) ? { forma: 'tipo', acao, tipo } : null;
  return tipo === undefined ? { forma: 'acao', acao } : null;
}

export function textoDaPermissao(p: Permissao): string {
  if (p.forma === 'rede') return `rede:${p.dominio}`;
  if (p.forma === 'evento') return `evento:${p.acao}`;
  if (p.forma === 'tipo') return `${p.acao}:${p.tipo}`;
  return p.acao;
}

export function perigoDe(p: Permissao): Perigo {
  if (p.forma === 'rede') return 'rede';
  if (p.forma === 'tipo' && TIPOS_SENSIVEIS.includes(p.tipo)) return 'sensivel';
  return 'comum';
}

/**
 * O "Este plugin poderá: …" (a tela de instalar e a tela "Plugins"). Cada linha diz a chave de texto
 * (`motor.permissao.<forma>`, com `{acao}`, `{tipo}` ou `{dominio}`) e o perigo; a rede vem primeiro (em vermelho).
 */
export function descreverPermissoes(textos: readonly string[]): Array<{ permissao: string; chave: string; valores: Record<string, string>; perigo: Perigo }> {
  const ordem: Record<Perigo, number> = { rede: 0, sensivel: 1, comum: 2 };
  return textos
    .map(lerPermissao)
    .filter((p): p is Permissao => p !== null)
    .map((p) => {
      const valores: Record<string, string> = p.forma === 'rede' ? { dominio: p.dominio } : p.forma === 'tipo' ? { acao: p.acao, tipo: p.tipo } : { acao: p.acao };
      return { permissao: textoDaPermissao(p), chave: `motor.permissao.${p.forma}`, valores, perigo: perigoDe(p) };
    })
    .sort((a, b) => ordem[a.perigo] - ordem[b.perigo]);
}

/** A permissão que um pedido precisa: `documentos.ler` com `{tipo:'mundo'}` precisa de `documentos.ler:mundo`. */
export function permissaoDoPedido(acao: string, dados: unknown): string | null {
  const dono = donoDaAcao(acao);
  if (ehServicoDoNucleo(dono) && SERVICOS_COM_TIPO.includes(dono as ServicoDoNucleo)) {
    const tipo = dados !== null && typeof dados === 'object' ? (dados as { tipo?: unknown }).tipo : undefined;
    return typeof tipo === 'string' && TIPO.test(tipo) ? `${acao}:${tipo}` : null;
  }
  return acao;
}
