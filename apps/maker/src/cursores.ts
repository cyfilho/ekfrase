// SPDX-License-Identifier: MPL-2.0

/**
 * Os cursores de quem está no mesmo mundo (a nota do RA-4/B1; decisão do Alcy, 13/12/2026), sem o navegador:
 * - **numa nuvem com conta** (o mundo anda pela ponte), o nome sai SÓ da lista assinada de membros (`identidade`): o nome
 *   que o aparelho do outro anuncia na presença (`tela.nome`) não entra. Sem nome na lista, o da própria conta para os
 *   aparelhos da pessoa, senão `textos.alguem`; o aparelho que o porteiro não conhece não desenha cursor. A cor vem da pessoa;
 * - **numa conexão local, sem nuvem**, não há conta para conferir: só o nome do aparelho, o que ele anuncia (ou
 *   `textos.aparelho`), nunca como nome de pessoa.
 * Fica fora da `casca.tsx` para o teste não carregar a tela.
 */

/** Por onde o mundo aberto anda: a ponte com a conta, ou só caminhos locais. */
export type ModoDosCursores = 'nuvem' | 'local';

/** O que a presença de outro aparelho traz (o `Presente` do `@ekfrase/sincronia`). */
export interface PresencaNoMapa {
  readonly aparelho: string;
  readonly estado: Readonly<Record<string, unknown>>;
  /** O nome e a cor que passaram pela regra da tela (`paraATela`). */
  readonly tela: { readonly nome: string | null; readonly cor: string | null };
}

export interface CursorNoMapa {
  readonly x: number;
  readonly y: number;
  readonly nome: string;
  readonly cor: string | null;
}

export interface ComoNomear {
  readonly modo: ModoDosCursores;
  /** Quem é o aparelho pela lista (e o porteiro da conta): a pessoa e o nome dela na lista (`''` = a lista não tem). */
  readonly identidade: (aparelho: string) => { readonly pessoa: string; readonly nome: string } | null;
  /** A pessoa deste aparelho e o nome da conta dela (os outros aparelhos dela, num mundo só seu). */
  readonly eu: { readonly pessoa: string; readonly nome: string };
  readonly cor: (pessoa: string) => string | null;
  readonly textos: { readonly alguem: string; readonly aparelho: string };
}

const ehPonto = (c: unknown): c is { x: number; y: number } =>
  typeof c === 'object' && c !== null && Number.isFinite((c as { x: unknown }).x) && Number.isFinite((c as { y: unknown }).y);

export function cursoresDoMapa(outros: readonly PresencaNoMapa[], como: ComoNomear): CursorNoMapa[] {
  const lista: CursorNoMapa[] = [];
  for (const p of outros) {
    const cur = p.estado['cursor'];
    if (!ehPonto(cur)) continue;
    if (como.modo === 'local') {
      lista.push({ x: cur.x, y: cur.y, nome: (p.tela.nome || como.textos.aparelho).slice(0, 60), cor: p.tela.cor });
      continue;
    }
    const ident = como.identidade(p.aparelho);
    if (!ident) continue;
    const nome = ident.nome || (ident.pessoa === como.eu.pessoa ? como.eu.nome : '') || como.textos.alguem;
    lista.push({ x: cur.x, y: cur.y, nome: nome.slice(0, 60), cor: como.cor(ident.pessoa) });
  }
  return lista;
}

/** O nome que este aparelho anuncia: o da conta na nuvem (os Maker de antes o mostram), o do aparelho sem nuvem. */
export function nomeAnunciado(modo: ModoDosCursores, conta: string, aparelho: string): string {
  return (modo === 'nuvem' ? conta : aparelho).slice(0, 60);
}
