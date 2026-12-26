// SPDX-License-Identifier: MPL-2.0

/**
 * O QUE PASSOU DO MARCO E JÁ ESTÁ AQUI (X13-6; `docs/protocolo/envelopes/README.md` §2.2). Quem saiu do espaço pode ter mandado um
 * texto a alguém que continua (pelo pendrive, por outro aparelho) antes de a lista chegar. O marco fecha a porta, mas o que quem
 * continua escreveu depois se apoia naquele texto: sem ele, as mudanças de quem continua ficariam presas no Yjs dos outros. Por
 * isso quem continua e escreve no documento ADOTA: um envelope dele leva dentro os envelopes de quem saiu, inteiros e com a
 * assinatura de quem os fez. Quem só lê os descarta, e o texto some dali como não existe para os outros.
 *
 * Quem faz é o `Documento.conferirMarco`; aqui está só o achar, sem abrir o documento.
 */
import type { Armazem, Registro } from './armazem.ts';
import { passaDoLimite } from './marco.ts';
import type { Porteiro } from './porteiro.ts';

/** De quem é um aparelho, também o revogado e o que saiu da conta; `null` = não se sabe. */
export function pessoaDe(porteiro: Porteiro, aparelho: string): string | null {
  const a = porteiro.aparelho(aparelho);
  return a.ok ? a.pessoa : (porteiro.pessoaDoAparelho?.(aparelho) ?? null);
}

/**
 * Os envelopes guardados aqui que passam do marco de quem os fez, por aparelho e `seq`. Vazio também quando este aparelho (`eu`) é
 * de quem saiu: a cópia só para ler de quem saiu fica inteira.
 */
export async function alemDoMarco(armazem: Pick<Armazem, 'aparelhos' | 'registros'>, porteiro: Porteiro, doc: string, eu: string): Promise<Registro[]> {
  const minha = porteiro.aparelho(eu);
  if (!porteiro.limite || !minha.ok || porteiro.papel(minha.pessoa, doc) === null) return [];
  const saida: Registro[] = [];
  for (const a of await armazem.aparelhos(doc)) {
    const pessoa = a === eu ? null : pessoaDe(porteiro, a);
    const limite = pessoa === null || pessoa === minha.pessoa ? null : porteiro.limite(pessoa, a, doc);
    if (!limite) continue;
    for (const r of await armazem.registros(doc, { aparelho: a, depoisDe: Math.max(0, limite.seq - 1) })) if (passaDoLimite(limite, r)) saida.push(r);
  }
  return saida;
}
