// SPDX-License-Identifier: MPL-2.0

/**
 * Exportar e importar nas telas: o arquivo baixado (`.ekfr` ou `.md`) e os arquivos escolhidos (o `.ekfr` do tipo
 * `notas` pelo `importar` do caderno; o `.md` e o `.txt` viram uma nota cada).
 */
import type { NotasNoNucleo } from '../caderno.ts';
import { TEXTO_MAX } from '../texto.ts';

/** Baixa os bytes (ou o texto) como um arquivo. */
export function baixar(dados: Uint8Array | string, nome: string, tipo: string): void {
  const blob = new Blob([typeof dados === 'string' ? dados : new Uint8Array(dados)], { type: tipo });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = nome;
  a.rel = 'noopener';
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

export interface Importados {
  /** Quantas notas entraram. */
  readonly entraram: number;
  /** Os nomes dos arquivos que não serviram. */
  readonly recusados: readonly string[];
}

/** Traz os arquivos escolhidos: `.ekfr` (as notas dele) e `.md`/`.txt` (uma nota com o texto, na `pasta`). */
export async function importarArquivos(notas: NotasNoNucleo, arquivos: readonly File[], pasta: string | null): Promise<Importados> {
  let entraram = 0;
  const recusados: string[] = [];
  for (const f of arquivos) {
    try {
      const bytes = new Uint8Array(await f.arrayBuffer());
      const ehZip = bytes[0] === 0x50 && bytes[1] === 0x4b;
      if (/\.ekfr$/i.test(f.name) || ehZip) {
        const n = await notas.importar(bytes);
        if (n === null) recusados.push(f.name);
        else entraram += n;
        continue;
      }
      const texto = new TextDecoder('utf-8', { fatal: true }).decode(bytes).replace(/\r\n?/g, '\n');
      if (texto.length > TEXTO_MAX || texto.includes('\u0000')) {
        recusados.push(f.name);
        continue;
      }
      const doc = await notas.criarNota({ texto, pasta });
      await notas.fecharNota(doc.id);
      entraram++;
    } catch {
      recusados.push(f.name);
    }
  }
  return { entraram, recusados };
}
