// SPDX-License-Identifier: MPL-2.0

/**
 * OS DOWNLOADS DO WRITER OS NO REPOSITÓRIO PÚBLICO. O site não pode perguntar à API do GitHub (a CSP diz
 * `connect-src 'self'`): o Gravador sai do `releases/latest`, que é sempre o Release `writer-os-v*` estável mais novo,
 * porque só o `writer-os.yml` do público cria Release com `--latest` (o `motor.yml` e o `writer-computador.yml` usam
 * `--latest=false`). Em 22/12/2026 o `motor-v0.1.4` virou o "latest" e o link do Gravador deu 404.
 */
import { LINKS } from '@ekfrase/interface';

export const LISTA_DE_RELEASES = `${LINKS.codigo}/releases`;

/** O endereço de um arquivo do Release `writer-os-v*` estável mais novo. */
export const enderecoDoWriterOS = (arquivo: string): string => `${LINKS.codigo}/releases/latest/download/${arquivo}`;
