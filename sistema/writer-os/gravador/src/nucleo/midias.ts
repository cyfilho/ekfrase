// SPDX-License-Identifier: MPL-2.0

/**
 * AS MÍDIAS LIGADAS (30/12/2026; docs/ATUALIZACOES.md §9), sem Electron: das partições dos discos USB que o `listarDiscos`
 * vê, as que estão montadas e onde cabe uma pasta. Usam o Desktop, o Writer no computador e o próprio Gravador.
 */
import { readFileSync } from 'node:fs';
import { listarDiscos, type Disco } from './discos.ts';

/** Uma mídia ligada, com a pasta onde ela está montada (que não sai do processo principal). */
export interface MidiaLigada {
  readonly nome: string;
  readonly raiz: string;
}

/** O nome que aparece na tela: o do disco e, entre parênteses, o rótulo e a letra. Vem de fora: sem controles, curto. */
export function nomeDaMidia(disco: string, rotulo: string | null, letra: string | null): string {
  const limpo = (t: string) => t.replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2066-\u2069]/g, '').trim().slice(0, 60);
  const dentro = [rotulo, letra].map((x) => (x ? limpo(x) : '')).filter(Boolean).join(', ');
  return `${limpo(disco) || 'USB'}${dentro ? ` (${dentro})` : ''}`;
}

/** Dos discos USB que o Gravador lista, as partições montadas onde cabe uma pasta: nunca o disco do sistema nem a de ligar. */
export function midiasDosDiscos(discos: readonly Disco[], plataforma: NodeJS.Platform): MidiaLigada[] {
  return discos
    .filter((d) => d.recusa !== 'sistema' && d.recusa !== 'somente-leitura' && !d.somenteLeitura)
    .flatMap((d) =>
      d.particoes.flatMap((p) => {
        const montagem = p.montagens.find((m) => (plataforma === 'win32' ? /^[a-z]:\\?$/i.test(m) : m.startsWith('/')));
        if (!montagem || !p.sistema || p.rotulo === 'EKFR-BOOT' || p.tipoGpt === 'C12A7328-F81F-11D2-BA4B-00A0C93EC93B') return [];
        const letra = plataforma === 'win32' ? montagem.slice(0, 2).toUpperCase() : null;
        return [{ nome: nomeDaMidia(d.nome, p.rotulo, letra), raiz: letra ? `${letra}\\` : montagem }];
      }),
    );
}

/** As mídias ligadas agora. `deMentira` (só nos testes) é um arquivo com a lista `[{ nome, raiz }]`, relido a cada vez. */
export async function midiasLigadas(deMentira?: string): Promise<MidiaLigada[]> {
  if (deMentira) return JSON.parse(readFileSync(deMentira, 'utf8')) as MidiaLigada[];
  return midiasDosDiscos(await listarDiscos({ caminhosProtegidos: [] }), process.platform);
}
