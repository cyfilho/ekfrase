// SPDX-License-Identifier: MPL-2.0
/**
 * Confere uma pasta do site montado (`publicacao/` ou a cópia do ramo `publicar`):
 * todo `index.html` só pode pedir arquivos (`src`/`href` que começam com "/")
 * que existem na pasta. Se faltar algum, a página fica em branco no ar — foi o
 * que aconteceu em 08/11/2026, quando o rsync pulou o index.html novo (mesmo
 * tamanho do antigo) e a página inicial pedia um JS que já tinha sido apagado.
 *
 *   node scripts/conferir-publicacao.ts <pasta>
 *
 * Sai com erro (e o CI não publica) se faltar arquivo.
 */
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

const pasta = process.argv[2];
if (!pasta) {
  console.error('uso: node scripts/conferir-publicacao.ts <pasta>');
  process.exit(2);
}

function paginas(dir: string): string[] {
  const out: string[] = [];
  for (const n of readdirSync(dir)) {
    if (n === '.git' || n === 'api') continue;
    const f = join(dir, n);
    if (statSync(f).isDirectory()) out.push(...paginas(f));
    else if (n === 'index.html') out.push(f);
  }
  return out;
}

let faltam = 0;
const lista = paginas(pasta);
for (const p of lista) {
  const html = readFileSync(p, 'utf8');
  for (const m of html.matchAll(/\b(?:src|href)="(\/[^"#?]+)"/g)) {
    const caminho = m[1]!;
    if (caminho.endsWith('/')) continue; // links para páginas (/vernakula/), não arquivos
    if (!existsSync(join(pasta, caminho))) {
      console.error(`FALTA ${caminho} (pedido por ${p})`);
      faltam++;
    }
  }
}
// A caixa dos plugins (X5b): sem ela, nenhum plugin de lógica abre.
for (const f of ['motor/caixa.html', 'motor/caixa.js']) {
  if (!existsSync(join(pasta, f))) {
    console.error(`FALTA /${f} (a caixa dos plugins)`);
    faltam++;
  }
}
if (faltam) {
  console.error(`${faltam} arquivo(s) faltando: a página ficaria em branco no ar.`);
  process.exit(1);
}
console.log(`Publicação conferida: ${lista.length} página(s), nenhum arquivo faltando.`);
