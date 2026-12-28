// SPDX-License-Identifier: MPL-2.0
/**
 * O PACOTE DE UM APP para o Motor desktop (X12-1, docs/ARQUITETURA.md §11.3 e §11.8; especificação
 * docs/protocolo/motor/README.md §10): o `.ekfr` tipo `app` com o manifesto (`apps/<app>/ekfrase.app.json`), a lista dos
 * arquivos com o SHA-256 e a build web (`apps/<app>/dist`, que o `npm run build` monta).
 *
 *   node scripts/pacote-app.ts <app> [<app>…] [--saida <pasta>] [--catalogo]
 *
 * Grava `<pasta>/<app>-<versão>.ekfr` (padrão: `pacotes/`, fora do Git) e confere o pacote de volta, como o Motor fará ao
 * instalar. Com `--catalogo`, grava também `<pasta>/catalogo-apps.json` (sem o lacre: quem assina é a X12-4, com a chave da
 * Ekfrase, que nunca fica no repositório). Mesma build = mesmos bytes.
 */
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, lstatSync, readdirSync, writeFileSync } from 'node:fs';
import { join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gravarEkfr, lerEkfr } from '../packages/arquivo/src/ekfr.ts';
import { lerManifestoApp } from '../packages/motor/src/manifesto.ts';
import { conferirPacoteApp, entradasDoPacoteApp, envelopeDoPacote, PACOTE_TETOS_DO_ZIP, type AppDoCatalogo } from '../packages/motor/src/pacote-app.ts';

const RAIZ = resolve(fileURLToPath(new URL('..', import.meta.url)));

/** Todos os arquivos de uma pasta, com o caminho relativo em `/`. */
export function lerPasta(pasta: string, filtro?: (rel: string) => boolean): Record<string, Uint8Array> {
  const saida: Record<string, Uint8Array> = {};
  const andar = (dir: string): void => {
    for (const nome of readdirSync(dir).sort()) {
      const caminho = join(dir, nome);
      const st = lstatSync(caminho); // não segue atalhos: só o que está de fato na pasta da build
      if (st.isDirectory()) andar(caminho);
      else if (st.isFile()) {
        const rel = relative(pasta, caminho).split(sep).join('/');
        if (!filtro || filtro(rel)) saida[rel] = new Uint8Array(readFileSync(caminho));
      }
    }
  };
  andar(pasta);
  return saida;
}

/**
 * A Biblioteca no Desktop chega SEM nenhum livro baixado: só o app e o catálogo leve (`acervo/catalogo.json`),
 * que se atualiza na nuvem escolhida; os livros são baixados sob demanda na pasta «Biblioteca Ekfrase».
 */
export function filtroDoPacoteApp(id: string): ((rel: string) => boolean) | undefined {
  if (id !== 'biblioteca') return undefined;
  return (rel) => !rel.startsWith('acervo/') || rel === 'acervo/catalogo.json';
}

/** Monta o pacote de um app a partir do manifesto e da pasta da build; devolve os bytes e o item do catálogo. */
export function montarPacote(manifesto: unknown, build: string): { bytes: Uint8Array; item: AppDoCatalogo } {
  const m = lerManifestoApp(manifesto);
  if (!m.ok) throw new Error(`manifesto recusado: ${m.erro} em ${m.onde}`);
  const bytes = gravarEkfr(envelopeDoPacote(m.valor), entradasDoPacoteApp(m.valor, lerPasta(build, filtroDoPacoteApp(m.valor.id))));
  // confere de volta como o Motor confere ao instalar
  const lido = lerEkfr(bytes, PACOTE_TETOS_DO_ZIP);
  const c = conferirPacoteApp(lido.envelope, lido.arquivos);
  if (!c.ok) throw new Error(`o pacote montado não confere: ${c.motivo}${c.onde ? ` (${c.onde})` : ''}`);
  const sha256 = createHash('sha256').update(bytes).digest('hex');
  return { bytes, item: { id: m.valor.id, versao: m.valor.versao, apiVersion: m.valor.apiVersion, sha256, tamanho: bytes.length } };
}

function principal(args: string[]): void {
  let saida = join(RAIZ, 'pacotes');
  let catalogo = false;
  const apps: string[] = [];
  for (let i = 0; i < args.length; i++) {
    const a = args[i] as string;
    if (a === '--saida') saida = resolve(args[++i] ?? '');
    else if (a === '--catalogo') catalogo = true;
    else apps.push(a);
  }
  if (apps.length === 0) {
    console.error('uso: node scripts/pacote-app.ts <app> [<app>…] [--saida <pasta>] [--catalogo]');
    process.exit(2);
  }
  mkdirSync(saida, { recursive: true });
  const itens: AppDoCatalogo[] = [];
  for (const app of apps) {
    const pasta = join(RAIZ, 'apps', app);
    const build = join(pasta, 'dist');
    if (!existsSync(join(build, 'index.html'))) throw new Error(`apps/${app}/dist não tem index.html: rode o npm run build antes`);
    const manifesto: unknown = JSON.parse(readFileSync(join(pasta, 'ekfrase.app.json'), 'utf8'));
    const { bytes, item } = montarPacote(manifesto, build);
    const arquivo = join(saida, `${item.id}-${item.versao}.ekfr`);
    writeFileSync(arquivo, bytes);
    itens.push(item);
    console.log(`${relative(RAIZ, arquivo)}  ${(item.tamanho / 1024 / 1024).toFixed(1)} MB  ${item.sha256}`);
  }
  if (catalogo) {
    const hoje = new Date().toISOString().slice(0, 10);
    writeFileSync(join(saida, 'catalogo-apps.json'), `${JSON.stringify({ v: 1, emitido: hoje, apps: itens }, null, 2)}\n`);
    console.log(`${relative(RAIZ, join(saida, 'catalogo-apps.json'))} (sem o lacre)`);
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) principal(process.argv.slice(2));
