// SPDX-License-Identifier: MPL-2.0

/**
 * A TRANCA DAS NOTAS (P5, DEC-P083; `docs/notas/PLANO.md` §10.3): uma senha para todas as notas trancadas.
 *
 * - A senha fecha, num COFRE do `@ekfrase/identidade` (Argon2id + XChaCha20-Poly1305, o mesmo da conta), uma CHAVE
 *   SORTEADA de 32 bytes. O cofre mora no caderno (vai cifrado a todos os aparelhos da pessoa, como o resto). Trocar a
 *   senha só refaz o cofre: as notas não mudam.
 * - Cada nota trancada guarda o texto cifrado com essa chave (`cifrarComChave`), preso ao id da nota e ao contexto
 *   (`ekfrase/notas/trancada/v1`): o cifrado de uma nota não abre no lugar de outra.
 * - A chave aberta fica só na memória de quem chamou; `apagarChave` a zera.
 * - Esquecer a senha perde as trancadas: não há outra porta (nem a Ekfrase abre).
 */
import {
  abrirComSenha,
  apagar,
  chaveDeDocumento,
  cifrarComChave,
  decifrarComChave,
  doBase64url,
  fecharComSenha,
  lerCofre,
  paraBase64url,
  trocarSenha,
  type Cofre,
  type OpcoesDaSenha,
} from '@ekfrase/identidade';
import { randomBytes } from '@noble/hashes/utils.js';

const CONTEXTO = 'ekfrase/notas/trancada/v1';
const associados = (nota: string) => new TextEncoder().encode(`${CONTEXTO}\u0000${nota}`);

/** Uma tranca nova: a chave sorteada e o cofre dela com a senha. Lança `RangeError` com a senha vazia. */
export async function criarTranca(senha: string, opcoes: OpcoesDaSenha = {}): Promise<{ readonly cofre: Cofre; readonly chave: Uint8Array }> {
  const chave = randomBytes(32);
  const { cofre, entrar } = await fecharComSenha(chave, senha, opcoes);
  apagar(entrar);
  return { cofre, chave };
}

/** Abre a tranca com a senha; `null` se a senha for outra (ou o cofre não servir). */
export async function abrirTranca(cofre: unknown, senha: string, opcoes: OpcoesDaSenha = {}): Promise<Uint8Array | null> {
  if (!lerCofre(cofre) || senha.length === 0) return null;
  const r = await abrirComSenha(cofre, senha, opcoes).catch(() => null);
  if (!r || r.segredo.length !== 32) return null;
  apagar(r.entrar);
  return r.segredo;
}

/** O cofre refeito com a senha nova (a chave é a mesma); `null` se a antiga não abrir. */
export async function trocarSenhaDaTranca(cofre: unknown, antiga: string, nova: string, opcoes: OpcoesDaSenha = {}): Promise<Cofre | null> {
  if (!lerCofre(cofre) || antiga.length === 0 || nova.length === 0) return null;
  const r = await trocarSenha(cofre, antiga, nova, opcoes).catch(() => null);
  if (!r) return null;
  apagar(r.entrar);
  return r.cofre;
}

/** O texto da nota `nota` cifrado com a chave da tranca (base64url). */
export function cifrarNota(chave: Uint8Array, nota: string, texto: string): string {
  return paraBase64url(cifrarComChave(chaveDeDocumento(nota, 0, chave), new TextEncoder().encode(texto), associados(nota)));
}

/** O texto de volta; `null` se a chave for outra, o cifrado foi mexido ou é de outra nota. */
export function decifrarNota(chave: Uint8Array, nota: string, cifrado: unknown): string | null {
  if (typeof cifrado !== 'string') return null;
  const bytes = doBase64url(cifrado);
  if (!bytes) return null;
  const claro = decifrarComChave(chaveDeDocumento(nota, 0, chave), bytes, associados(nota));
  if (!claro) return null;
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(claro);
  } catch {
    return null;
  }
}

export { apagar as apagarChave };
