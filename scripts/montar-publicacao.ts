// SPDX-License-Identifier: MPL-2.0
/**
 * Monta, em `publicacao/`, exatamente o que vai para o public_html de ekfrase.com:
 *
 *   index.html, assets/            ← apps/castelo/dist (o castelo é a página inicial)
 *   .htaccess, img/                ← publicar/
 *   (o Vernákula saiu do ar em 05/12/2026: /vernakula/ vai para /apps pelo .htaccess)
 *   maker/                         ← apps/maker/dist
 *   biblioteca/                    ← apps/biblioteca/dist (com o acervo: biblioteca/acervo/)
 *   writer/                        ← apps/writer/dist (com o sw.js e o manifest: abre sem internet)
 *   api/index.php, api/.htaccess   ← ponte/publico
 *   api/_ponte/{src,sql,ferramentas,temas-email,LICENSE}  ← ponte (trancado pelo .htaccess)
 *   api/_ponte/locales             ← locales/ (os textos dos e-mails saem dos mesmos arquivos)
 *
 * O GitHub roda isto a cada Merge e grava o resultado no ramo `publicar`, que é o
 * ramo que a Hostinger puxa. Segredos e arquivos enviados NUNCA estão aqui: ficam
 * fora do public_html (ekfrase_segredos.php e ekfrase_arquivos/).
 */
import { cpSync, existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { RAIZ } from './raiz.ts';

const SAIDA = join(RAIZ, 'publicacao');
/** Os apps publicados: cada um na sua subpasta de ekfrase.com. App novo = uma linha aqui e uma no .htaccess. */
// O Vernákula saiu do ar em 05/12/2026 (docs/REDE.md §8): não é publicado, e o .htaccess manda /vernakula/ para /apps.
const APPS = ['maker', 'biblioteca', 'writer', 'notas'] as const;
for (const app of [...APPS, 'castelo']) {
  if (!existsSync(join(RAIZ, 'apps', app, 'dist', 'index.html'))) {
    console.error(`Falta o build de apps/${app}: rode "npm run build" antes.`);
    process.exit(1);
  }
}

rmSync(SAIDA, { recursive: true, force: true });
mkdirSync(SAIDA, { recursive: true });
// Os CLAUDE.md são documentação interna: nunca vão para o site.
const semDocs = (origem: string) => !origem.endsWith('CLAUDE.md');
cpSync(join(RAIZ, 'publicar'), SAIDA, { recursive: true, filter: semDocs });
mkdirSync(join(SAIDA, 'img'), { recursive: true });
for (const img of ['ekfrase-logo.png', 'ekfrase-icone.png']) {
  cpSync(join(RAIZ, 'packages', 'nucleo', 'estilo', 'img', img), join(SAIDA, 'img', img));
}
// A logo de cada app com endereço fixo (sem o código que o Vite põe no nome): os e-mails apontam para ela.
cpSync(join(RAIZ, 'apps', 'vernakula', 'src', 'img', 'logo-vernakula.png'), join(SAIDA, 'img', 'logo-vernakula.png'));
for (const app of APPS) cpSync(join(RAIZ, 'apps', app, 'dist'), join(SAIDA, app), { recursive: true });
// O castelo vai na raiz e substitui a página provisória (publicar/index.html).
cpSync(join(RAIZ, 'apps', 'castelo', 'dist'), SAIDA, { recursive: true });
// A caixa dos plugins (X5b): a página e o script que rodam o código de plugin, com a CSP própria de /motor/ (.htaccess).
cpSync(join(RAIZ, 'packages', 'motor', 'caixa'), join(SAIDA, 'motor'), { recursive: true, filter: semDocs });
cpSync(join(RAIZ, 'ponte', 'publico', 'index.php'), join(SAIDA, 'api', 'index.php'));
cpSync(join(RAIZ, 'ponte', 'publico', '.htaccess'), join(SAIDA, 'api', '.htaccess'));
for (const parte of ['src', 'sql', 'ferramentas', 'temas-email', 'LICENSE']) {
  cpSync(join(RAIZ, 'ponte', parte), join(SAIDA, 'api', '_ponte', parte), { recursive: true, filter: semDocs });
}
cpSync(join(RAIZ, 'locales'), join(SAIDA, 'api', '_ponte', 'locales'), { recursive: true, filter: semDocs });
writeFileSync(
  join(SAIDA, 'LEIA-ME.txt'),
  'Gerado automaticamente a partir do código do github.com/cyfilho/ekfrase (npm run publicar).\n' +
    'Não edite aqui: as mudanças se perdem na próxima publicação.\n' +
    'Para conferir que este site é aquele código: o manifesto.json (assinado) e o npm run conferir-site.\n',
);
console.log(`Publicação montada em ${SAIDA}`);
