// SPDX-License-Identifier: MPL-2.0

/**
 * UM ATALHO PARA CADA APP (D4, pedido do Alcy em 23/12/2026), sem Electron: instalar um app pela tela dos apps cria
 * "Ekfrase <nome do app>" no Menu Iniciar (na pasta Ekfrase) e na Área de Trabalho; o atalho abre só aquele app
 * (`--app=<id>`), sem a janela do castelo. Desinstalar o app tira os dois.
 *
 * - No Windows, o `main.ts` grava o `.lnk` pelo `shell.writeShortcutLink` (o `process.execPath`, `--app=<id>`, o `.ico` do
 *   app e o `com.ekfrase.<id>`, o mesmo que a janela do app usa, para a barra de tarefas agrupar cada app à parte).
 * - No Linux (AppImage), um `.desktop` em `~/.local/share/applications` e outro na área de trabalho, com
 *   `Exec="$APPIMAGE" --app=<id>` e o ícone copiado para `~/.local/share/icons` (o AppImage montado muda de lugar a cada vez).
 * - Os atalhos são de cada pessoa (cada perfil tem os seus apps). O registro fica em `<userData>/motor/atalhos.json` (os
 *   caminhos de cada app e a marca de que a 0.1.6 já criou os dos apps de antes). O desinstalador do Ekfrase Desktop
 *   (`build/installer.nsh`) não lê este registro: roda como administrador e apaga só os nomes fixos "Ekfrase <app>".
 *
 * O id vem sempre do Motor (um app instalado, `ID_APP`), nunca de fora; o nome vem dos idiomas. Nada aqui segue um caminho
 * que chegou de uma página.
 */
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { ID_APP } from '@ekfrase/motor';

/** O argumento que abre um app só (`Ekfrase.exe --app=writer`). */
export const ARG_APP = '--app=';

/** O `--app=<id>` dos argumentos (o último que vale), ou null. Só um id de app (`ID_APP`): nada de caminho nem de opção. */
export function appDosArgumentos(argv: readonly unknown[]): string | null {
  let achado: string | null = null;
  for (const a of argv) {
    if (typeof a !== 'string' || !a.startsWith(ARG_APP)) continue;
    const id = a.slice(ARG_APP.length);
    if (ID_APP.test(id)) achado = id;
  }
  return achado;
}

/** O AppUserModelID de um app no Windows (o atalho e a janela usam o mesmo: a barra de tarefas agrupa cada app à parte). */
export const idDoModeloDoApp = (id: string): string => `com.ekfrase.${id}`;

/** "Ekfrase <nome>", sem o que o Windows e o Linux não aceitam num nome de arquivo. */
export function nomeDoAtalho(nome: string): string {
  // eslint-disable-next-line no-control-regex
  const limpo = nome.replace(/[<>:"/\\|?*\u0000-\u001f]/g, '').replace(/\s+/g, ' ').trim().slice(0, 60);
  return `Ekfrase ${limpo || 'app'}`.replace(/[. ]+$/, '');
}

export interface PastasDosAtalhos {
  /** onde fica o atalho do menu: no Windows, `...\Start Menu\Programs` (a pasta Ekfrase vai dentro); no Linux, `~/.local/share/applications` */
  readonly menu: string;
  /** a área de trabalho da pessoa */
  readonly area: string;
  /** só no Linux: onde guardar o ícone de cada app (`~/.local/share/icons/hicolor/256x256/apps`) */
  readonly icones?: string;
}

/** Os dois caminhos do atalho de um app (o do menu e o da área de trabalho). */
export function caminhosDoAtalho(plataforma: string, id: string, nome: string, p: PastasDosAtalhos): { readonly menu: string; readonly area: string } {
  if (plataforma === 'win32') {
    const arquivo = `${nomeDoAtalho(nome)}.lnk`;
    return { menu: join(p.menu, 'Ekfrase', arquivo), area: join(p.area, arquivo) };
  }
  const arquivo = `ekfrase-${id}.desktop`;
  return { menu: join(p.menu, arquivo), area: join(p.area, arquivo) };
}

/**
 * Um argumento do `Exec` de um `.desktop` (a especificação do freedesktop: entre aspas, com `"`, `` ` ``, `$` e `\` escapados,
 * e depois o `\` da própria string dobrado; `%` vira `%%`). null = o caminho tem quebra de linha (o arquivo quebraria).
 */
export function argumentoDoExec(s: string): string | null {
  if (/[\r\n\u0000]/.test(s)) return null;
  const citado = `"${s.replace(/[\\"`$]/g, (c) => `\\${c}`)}"`;
  return citado.replace(/\\/g, '\\\\').replace(/%/g, '%%');
}

/** Um valor de texto de um `.desktop` (o nome, o caminho do ícone): sem quebra de linha. */
function valorDoDesktop(s: string): string | null {
  return /[\r\n\u0000]/.test(s) ? null : s.replace(/\\/g, '\\\\');
}

/** O `.desktop` de um app (Linux). null = algum caminho não cabe num `.desktop` (aí o atalho não se cria). */
export function arquivoDesktop(o: { readonly id: string; readonly nome: string; readonly appimage: string; readonly icone: string | null; readonly comentario: string }): string | null {
  if (!ID_APP.test(o.id)) return null;
  const exec = argumentoDoExec(o.appimage);
  const nome = valorDoDesktop(nomeDoAtalho(o.nome));
  const comentario = valorDoDesktop(o.comentario);
  const icone = o.icone === null ? null : valorDoDesktop(o.icone);
  if (exec === null || nome === null || comentario === null || (o.icone !== null && icone === null)) return null;
  return [
    '[Desktop Entry]',
    'Type=Application',
    'Version=1.0',
    `Name=${nome}`,
    `Comment=${comentario}`,
    `Exec=${exec} ${ARG_APP}${o.id}`,
    ...(icone ? [`Icon=${icone}`] : []),
    'Terminal=false',
    'Categories=Office;',
    `X-Ekfrase-App=${o.id}`,
    '',
  ].join('\n');
}

interface Registro {
  v: 1;
  /** a 0.1.6 já criou os atalhos dos apps que estavam instalados antes dela (uma vez só) */
  primeiraVez: boolean;
  /** os caminhos criados de cada app */
  atalhos: Record<string, string[]>;
}

/** O que a plataforma faz (o `main.ts` dá o Electron; os testes, de mentira). */
export interface Gravador {
  /** grava o atalho de um app no caminho (o `.lnk` no Windows, o `.desktop` no Linux); false = não deu */
  gravar(caminho: string, id: string, nome: string): Promise<boolean>;
}

/**
 * Os atalhos de uma pessoa (o perfil do Motor). `criar` ao instalar pela tela dos apps (e uma vez, para os apps de antes da
 * 0.1.6); `tirar` ao desinstalar. Um atalho que a pessoa apagou não volta sozinho: só se ela instalar o app de novo.
 */
export class AtalhosDosApps {
  readonly #raiz: string;
  readonly #plataforma: string;
  readonly #pastas: PastasDosAtalhos;
  readonly #gravador: Gravador;
  #reg: Registro = { v: 1, primeiraVez: false, atalhos: {} };
  #fila: Promise<void> = Promise.resolve();

  constructor(o: { raiz: string; plataforma: string; pastas: PastasDosAtalhos; gravador: Gravador }) {
    this.#raiz = o.raiz;
    this.#plataforma = o.plataforma;
    this.#pastas = o.pastas;
    this.#gravador = o.gravador;
  }

  get #arquivo(): string {
    return join(this.#raiz, 'atalhos.json');
  }

  async abrir(): Promise<void> {
    try {
      const x = JSON.parse(await readFile(this.#arquivo, 'utf8')) as Partial<Registro>;
      const atalhos: Record<string, string[]> = {};
      if (x.atalhos && typeof x.atalhos === 'object') {
        for (const [id, l] of Object.entries(x.atalhos)) {
          if (ID_APP.test(id) && Array.isArray(l)) atalhos[id] = l.filter((c): c is string => typeof c === 'string').slice(0, 4);
        }
      }
      this.#reg = { v: 1, primeiraVez: x.primeiraVez === true, atalhos };
    } catch {
      // primeiro uso
    }
  }

  /** Os caminhos que o registro guarda de um app (para os testes e o "Sobre"). */
  deApp(id: string): readonly string[] {
    return [...(this.#reg.atalhos[id] ?? [])];
  }

  /** Uma coisa por vez (instalar e desinstalar podem vir juntos). */
  #naFila<T>(f: () => Promise<T>): Promise<T> {
    const vez = this.#fila.then(f, f);
    this.#fila = vez.then(
      () => undefined,
      () => undefined,
    );
    return vez;
  }

  /** Cria (ou refaz) os dois atalhos de um app. Devolve os caminhos que ficaram. */
  criar(id: string, nome: string): Promise<readonly string[]> {
    return this.#naFila(async () => {
      if (!ID_APP.test(id)) return [];
      const c = caminhosDoAtalho(this.#plataforma, id, nome, this.#pastas);
      const feitos: string[] = [];
      for (const caminho of [c.menu, c.area]) {
        try {
          // a pasta do menu (a "Ekfrase" do Menu Iniciar) nasce aqui; a área de trabalho, se não existe, fica sem atalho
          if (caminho === c.menu) await mkdir(dirname(caminho), { recursive: true });
          else if (!existsSync(dirname(caminho))) continue;
          if (await this.#gravador.gravar(caminho, id, nome)) feitos.push(caminho);
        } catch {
          // a área de trabalho que não existe, sem permissão: fica sem esse atalho
        }
      }
      // os de um nome antigo (o idioma mudou) saem, para não sobrar atalho que ninguém tira
      for (const velho of this.#reg.atalhos[id] ?? []) if (!feitos.includes(velho)) await rm(velho, { force: true }).catch(() => undefined);
      this.#reg.atalhos[id] = feitos;
      await this.#gravar();
      return feitos;
    });
  }

  /** Tira os atalhos de um app (os do registro e os do nome de agora). */
  tirar(id: string, nome: string): Promise<void> {
    return this.#naFila(async () => {
      if (!ID_APP.test(id)) return;
      const c = caminhosDoAtalho(this.#plataforma, id, nome, this.#pastas);
      for (const caminho of new Set([...(this.#reg.atalhos[id] ?? []), c.menu, c.area])) await rm(caminho, { force: true }).catch(() => undefined);
      delete this.#reg.atalhos[id];
      await this.#gravar();
    });
  }

  /**
   * Uma vez só, na primeira vez que a 0.1.6 abre: os atalhos dos apps que já estavam instalados (menos o castelo, que tem o
   * "Ekfrase" do instalador). Depois disso, só ao instalar.
   */
  async primeiraVez(apps: ReadonlyArray<{ readonly id: string; readonly nome: string }>): Promise<boolean> {
    if (this.#reg.primeiraVez) return false;
    for (const a of apps) await this.criar(a.id, a.nome);
    this.#reg.primeiraVez = true;
    await this.#naFila(() => this.#gravar());
    return true;
  }

  async #gravar(): Promise<void> {
    await mkdir(this.#raiz, { recursive: true });
    const tmp = `${this.#arquivo}.tmp`;
    await writeFile(tmp, `${JSON.stringify(this.#reg, null, 2)}\n`);
    await rename(tmp, this.#arquivo);
  }
}
