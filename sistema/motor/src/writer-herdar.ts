// SPDX-License-Identifier: MPL-2.0

/**
 * O que o Writer do Motor herda do Writer de antes (a casca, `sistema/writer-os/casca`), sem Electron, para o teste
 * rodar no Vitest (X12-5; a resposta do Alcy de 20/12/2026: cada pessoa instala o Motor de novo, e o Writer do Motor abre
 * a MESMA pasta dos textos que a casca usava).
 *
 * A casca lembra no `casca.json` da pasta de usuário dela (`<appData>/Ekfrase Writer/`) a pasta dos textos e o servidor.
 * Na primeira vez que o Writer abre no Motor (o `casca.json` do Motor ainda não existe), essas duas coisas passam para cá.
 * Os textos não se movem: a pasta é a mesma, com a mesma senha, o mesmo banco cifrado e o mesmo espelho `.md`.
 *
 * O que NÃO passa (de propósito): o que a página da casca guardou no navegador dela (as chaves deste aparelho na conta,
 * o tema, a letra). O Writer do Motor é um aparelho novo na conta: se assinasse como o aparelho da casca, os dois
 * programas partiriam a cadeia dos envelopes desse aparelho em duas. O que é da pasta (a identidade sem conta, as marcas
 * da passagem, os documentos) está no cofre e no banco dela, e vem junto com a pasta.
 */
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { ehPasta, gravarLembrado, lerLembrado, lerMarcador } from '../../writer-os/casca/src/motor/pastas.ts';

/** O nome da pasta de usuário da casca (o `app.setName` dela). */
export const PERFIL_DA_CASCA = 'Ekfrase Writer';
/** O arquivo do que o computador lembra (o mesmo nome na casca e no Motor). */
export const LEMBRADO = 'casca.json';

/** Onde o Motor guarda o que o Writer dele lembra: `<userData>/writer/casca.json`. */
export const lembradoDoMotor = (userData: string): string => join(userData, 'writer', LEMBRADO);
/** Onde a casca guardava: `<appData>/Ekfrase Writer/casca.json`. */
export const lembradoDaCasca = (appData: string): string => join(appData, PERFIL_DA_CASCA, LEMBRADO);

export type Heranca = 'ja-tinha' | 'herdou' | 'nada';

/**
 * Passa a pasta e o servidor da casca para o Writer do Motor, só se o Motor ainda não lembra nada. A pasta só passa se
 * ainda existe e é uma pasta do Writer (tem o marcador `ekfrase.json`); senão, a tela da pasta aparece como num
 * computador novo. O servidor passa sempre (é só um endereço já conferido pela casca).
 */
export function herdarDaCasca(doMotor: string, daCasca: string): Heranca {
  if (existsSync(doMotor)) return 'ja-tinha';
  if (!existsSync(daCasca)) return 'nada';
  const c = lerLembrado(daCasca);
  const pasta = c.pasta && ehPasta(c.pasta) && lerMarcador(c.pasta) ? c.pasta : null;
  if (!pasta && !c.servidor) return 'nada';
  gravarLembrado(doMotor, { pasta, servidor: c.servidor });
  return 'herdou';
}
