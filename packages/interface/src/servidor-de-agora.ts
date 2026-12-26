// SPDX-License-Identifier: MPL-2.0

/**
 * COM QUAL SERVIDOR ESTA PÁGINA FALA (X13-5). No site, outro servidor é outro endereço, com o seu próprio armazenamento, e a
 * pergunta não existe (`null`). No Desktop e na casca do Writer a página é a mesma para todos os servidores: as chaves do
 * aparelho guardadas nela são de um deles, e os outros não o conhecem. O `chaves.ts` pergunta aqui antes de assinar um pedido ou
 * de apagar chaves porque um servidor disse que não servem.
 */
import { ponteDoDesktop } from './motor.ts';

export interface ServidorDeAgora {
  /** A base da API (`https://…/api/v1`). */
  readonly base: string;
  /** É o servidor que o programa já traz escolhido (o ekfrase.com)? */
  readonly padrao: boolean;
}

/** Quando o programa não respondeu: não é o padrão nem o de nenhum aparelho. */
const NAO_SEI: ServidorDeAgora = { base: '', padrao: false };

async function pelaPonteDoDesktop(): Promise<ServidorDeAgora | null> {
  const p = ponteDoDesktop();
  if (!p?.servidor) return null;
  const s = (await p.servidor()) as { servidor?: unknown; padrao?: unknown } | null;
  if (typeof s?.servidor !== 'string' || typeof s.padrao !== 'string') return NAO_SEI;
  return { base: s.servidor, padrao: s.servidor === s.padrao };
}

let comoSaber = pelaPonteDoDesktop;
let lido: Promise<ServidorDeAgora | null> | null = null;

/** Quem não é o Desktop diz como saber (a casca do Writer, o teste). */
export function definirServidorDeAgora(f: () => Promise<ServidorDeAgora | null>): void {
  comoSaber = f;
  lido = null;
}

/** Lido uma vez por página: trocar de servidor recarrega a página. `null` = o site. */
export function servidorDeAgora(): Promise<ServidorDeAgora | null> {
  lido ??= comoSaber().catch(() => NAO_SEI);
  return lido;
}
