// SPDX-License-Identifier: AGPL-3.0-or-later

/** Os avisos que a conta recebe por e-mail quando algo dela muda. Sem e-mail neste servidor, não há aviso. */
import { dataEscrita } from './correio.ts';
import { temaDo, temIdioma, type Tema } from './mensagem.ts';
import type { Pedido } from './pedido.ts';

/** O idioma de um e-mail: o que a tela pediu, ou o da conta. */
export const idiomaDoAviso = (pedido: string, daConta: unknown): string => (temIdioma(pedido) ? pedido : typeof daConta === 'string' ? daConta : 'pt-BR');

interface AvisoDaConta {
  /** O começo das chaves em `emails.json`. */
  readonly tipo: string;
  /** O app em que a pessoa estava (a cara do e-mail). */
  readonly app?: string;
  /** O que vem depois do `tipo.` em cada parágrafo. */
  readonly paragrafos: readonly string[];
  readonly p?: Readonly<Record<string, string | number>>;
  /** Para onde o botão leva, a partir do endereço dos apps; sem isto, a página da conta. */
  readonly caminho?: (tema: Tema) => string;
  readonly idioma?: string;
  /** Outro destino: o e-mail novo, ou o de antes. */
  readonly para?: string;
}

/** Manda um aviso à conta depois da resposta, com o nome dela e a hora de agora. Os dados são lidos já: a conta pode mudar. */
export function avisarAConta({ b, correio, depois }: Pedido, conta: number, a: AvisoDaConta): void {
  const c = correio && b.linha('SELECT nome, email, idioma FROM contas WHERE id = ?', conta);
  if (!correio || !c) return;
  const tema = temaDo(a.app ?? 'ekfrase');
  const aviso = {
    para: a.para ?? String(c['email']),
    tema,
    idioma: idiomaDoAviso(a.idioma ?? '', c['idioma']),
    tipo: a.tipo,
    p: { nome: String(c['nome']), quando: dataEscrita(), ...a.p },
    paragrafos: a.paragrafos.map((x) => `${a.tipo}.${x}`),
    link: correio.site + (a.caminho?.(tema) ?? '/conta'),
  };
  depois(() => correio.mandar(aviso));
}
