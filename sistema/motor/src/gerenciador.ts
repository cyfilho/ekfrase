// SPDX-License-Identifier: MPL-2.0

/**
 * O GERENCIADOR DOS APPS do Motor desktop (X12-2; docs/ARQUITETURA.md §11.8; especificação docs/protocolo/motor/README.md
 * §10 e §11). Sem Electron: só o Node, para os testes rodarem no Vitest.
 *
 * - Instala de uma PASTA (`Ekfrase/pacotes/`: o `catalogo-apps.json`, o `.minisig` e os `<id>-<versão>.ekfr`). Nada vai ao
 *   disco antes de tudo conferir: o lacre do catálogo (a chave da Ekfrase), o tamanho e o SHA-256 do pacote, cada arquivo
 *   dele e o manifesto contra o item do catálogo.
 * - Grava tudo ou nada: os arquivos vão para uma pasta `.parcial-*` e só então ela vira `apps/<id>/<versão>/` (um `rename`);
 *   o registro (`instalados.json`) muda depois, também por `rename`. Se faltar luz no meio, sobra no máximo uma pasta que o
 *   próximo `abrir()` apaga.
 * - Guarda a versão anterior de cada app (a volta atrás da X12-4) e apaga as mais velhas.
 * - Guarda o último catálogo aceito: um catálogo mais velho que ele não volta (ninguém traz de volta uma versão retirada).
 */
import { randomBytes } from 'node:crypto';
import { lstat, mkdir, open, readdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import { dirname, join, resolve, sep } from 'node:path';
import { ErroArquivo, lerEkfr } from '@ekfrase/arquivo';
import {
  conferirCatalogoDosApps,
  conferirPacoteApp,
  conferirPacoteNoCatalogo,
  escolherVersao,
  ID_APP,
  lerManifestoApp,
  PACOTE_TETOS_DO_ZIP,
  VERSAO,
  type AppDoCatalogo,
  type CatalogoDosApps,
  type ChaveMinisign,
  type ManifestoApp,
} from '@ekfrase/motor';

/** Os nomes dos arquivos da pasta de pacotes e do catálogo guardado. */
export const CATALOGO = 'catalogo-apps.json';
export const LACRE = 'catalogo-apps.json.minisig';
const REGISTRO = 'instalados.json';
const PARCIAL = '.parcial-';

export interface AppInstalado {
  readonly id: string;
  readonly versao: string;
  /** A versão de antes, guardada para voltar (X12-4); `null` = não há. */
  readonly anterior: string | null;
  readonly manifesto: ManifestoApp;
  /**
   * A versão de agora chegou por uma atualização e ainda não disse que abriu (X12-4): se não disser em poucos segundos, o
   * Motor volta à anterior (`voltar`).
   */
  readonly pendente: boolean;
  /** As versões que já falharam ao abrir e não se tentam de novo (o `naoTentar` do `escolherVersao`). */
  readonly naoTentar: readonly string[];
}

/** Um app que a pasta ou o catálogo oferece e que ainda não está instalado (o balcão "Instalar" do castelo). */
export interface AppOferecido {
  readonly id: string;
  readonly versao: string;
  /** O arquivo está na pasta de pacotes: dá para instalar agora, sem internet. */
  readonly naPasta: boolean;
  /** O tamanho do pacote, em bytes (o do catálogo; D2b). */
  readonly tamanho: number;
}

export type RecusaDaInstalacao =
  /** o id pedido não é um id de app */
  | 'id'
  /** a pasta não tem o catálogo ou o lacre */
  | 'sem-catalogo'
  /** o catálogo não passou (o motivo do `conferirCatalogoDosApps` vem em `detalhe`) */
  | 'catalogo'
  /** o catálogo não tem versão mais nova deste app que este Motor atenda */
  | 'nada-novo'
  /** o catálogo diz a versão, mas o arquivo `<id>-<versão>.ekfr` não está na pasta */
  | 'sem-arquivo'
  /** o arquivo não é o do catálogo (tamanho ou SHA-256) */
  | 'pacote-mexido'
  /** o arquivo não abre como `.ekfr` ou o pacote não passa no `conferirPacoteApp` (o motivo em `detalhe`) */
  | 'pacote'
  /** o manifesto de dentro não é o do item do catálogo */
  | 'manifesto-diferente'
  /** o disco recusou (cheio, sem permissão): nada ficou pela metade */
  | 'disco';

export type ResultadoDaInstalacao =
  | { readonly ok: true; readonly app: AppInstalado }
  | { readonly ok: false; readonly motivo: RecusaDaInstalacao; readonly detalhe?: string };

interface Registro {
  v: 1;
  apps: Record<string, { versao: string; anterior: string | null; manifesto: unknown; manifestoAnterior?: unknown; pendente?: boolean; naoTentar?: unknown }>;
}

/**
 * As versões que já falharam neste Motor (só as que têm forma de versão; no máximo as 20 últimas). D5: cada uma guarda a
 * versão do Motor em que falhou (`{ versao, motor }`), e outra versão do Motor a tenta de novo, uma vez: o motivo pode ter
 * sido do próprio Motor (a vigia de antes da 0.1.7 derrubava versões boas) ou já ter passado. O registro de antes guardava só
 * a versão, sem o Motor: vale como de um Motor que já passou.
 */
const naoTentarDe = (i: { naoTentar?: unknown }, motor: string): string[] =>
  (Array.isArray(i.naoTentar) ? (i.naoTentar as unknown[]) : [])
    .map((x) => (typeof x === 'string' ? { versao: x, motor: '' } : ((x ?? {}) as { versao?: unknown; motor?: unknown })))
    .filter((x): x is { versao: string; motor: string } => typeof x.versao === 'string' && VERSAO.test(x.versao) && x.motor === motor)
    .map((x) => x.versao)
    .slice(-20);

/** Quem ouve o andamento de instalar e tirar (D5): conferindo o pacote, e os arquivos gravados ou apagados. */
export interface OuvinteDoAndamento {
  conferindo?(): void;
  instalando?(feito: number, total: number): void;
  tirando?(feito: number, total: number): void;
}

const dentro = (raiz: string, caminho: string): boolean => {
  const r = resolve(raiz);
  const c = resolve(caminho);
  return c.startsWith(r + sep);
};

/**
 * Os nomes que o Windows trata como aparelho, e não como arquivo (`CON`, `nul.js`, `COM1.txt`, `CONIN$`…, com ou sem
 * extensão, e também com os algarismos sobrescritos `¹²³`). Gravar um deles não cria arquivo nenhum e pode travar a
 * gravação.
 */
const APARELHO_DO_WINDOWS = /^(con|prn|aux|nul|com[0-9¹²³]|lpt[0-9¹²³]|conin\$|conout\$)(\.|$)/i;

/**
 * A segunda trava antes de gravar (a primeira é o `caminhoLimpo` do pacote, que já recusa tudo isto): cada pedaço do
 * caminho não é vazio, `.` nem `..`, não termina em ponto nem em espaço e não é nome de aparelho do Windows.
 */
export function caminhoGravavel(caminho: string): boolean {
  const pedacos = caminho.split('/');
  return pedacos.length > 0 && pedacos.every((p) => p !== '' && p !== '.' && p !== '..' && !/[. ]$/.test(p) && !/[\\:]/.test(p) && !APARELHO_DO_WINDOWS.test(p));
}

/** Grava um arquivo inteiro e só depois o põe no lugar (`rename`): quem lê nunca vê metade. */
async function gravarInteiro(arquivo: string, dados: Uint8Array | string): Promise<void> {
  const tmp = `${arquivo}.${randomBytes(4).toString('hex')}.tmp`;
  const f = await open(tmp, 'wx');
  try {
    await f.writeFile(dados);
    await f.sync();
  } finally {
    await f.close();
  }
  await rename(tmp, arquivo);
}

export class Gerenciador {
  readonly #raiz: string;
  readonly #chaves: () => readonly ChaveMinisign[];
  readonly #motor: string;
  /** Um pedido por vez (instalar e tirar mexem na mesma pasta). */
  #fila: Promise<unknown> = Promise.resolve();

  /**
   * `raiz`: a pasta do Motor (no Electron, a `userData`); os apps ficam em `<raiz>/apps/<id>/<versão>/`.
   * `chave`: a que assina o catálogo (nos testes, uma de teste), ou as chaves em que o Motor confia agora (X12-5: a da
   * Ekfrase e as que a cadeia dos avisos de chave nova ensinou, docs/ATUALIZACOES.md §7; lidas a cada conferência).
   * `motor`: a versão deste Motor (D5; de quem são as falhas do `naoTentar`).
   */
  constructor(raiz: string, chave: ChaveMinisign | (() => readonly ChaveMinisign[]), motor = '') {
    this.#raiz = resolve(raiz);
    this.#motor = motor;
    this.#chaves = typeof chave === 'function' ? chave : () => [chave];
  }

  /**
   * Confere o catálogo com cada chave em que confia: a que assinou é achada pelo id do lacre (`outra-chave` = tenta a
   * próxima); qualquer outro erro é o do catálogo. Sem chave nenhuma, `outra-chave`.
   */
  #conferir(bytes: Uint8Array, sig: string, jaTenho?: string): ReturnType<typeof conferirCatalogoDosApps> {
    let r: ReturnType<typeof conferirCatalogoDosApps> = { ok: false, motivo: 'outra-chave' };
    for (const chave of this.#chaves()) {
      r = conferirCatalogoDosApps(bytes, sig, chave, jaTenho);
      if (r.ok || r.motivo !== 'outra-chave') return r;
    }
    return r;
  }

  #emFila<T>(f: () => Promise<T>): Promise<T> {
    const p = this.#fila.then(f, f);
    this.#fila = p.catch(() => undefined);
    return p;
  }

  get #apps(): string {
    return join(this.#raiz, 'apps');
  }

  async #lerRegistro(): Promise<Registro> {
    try {
      const x = JSON.parse(await readFile(join(this.#raiz, REGISTRO), 'utf8')) as Registro;
      if (x && x.v === 1 && x.apps && typeof x.apps === 'object') return { v: 1, apps: Object.assign(Object.create(null) as Registro['apps'], x.apps) };
    } catch {
      // sem registro (o primeiro uso) ou estragado: nada instalado
    }
    return { v: 1, apps: Object.create(null) as Registro['apps'] };
  }

  async #gravarRegistro(r: Registro): Promise<void> {
    await mkdir(this.#raiz, { recursive: true });
    await gravarInteiro(join(this.#raiz, REGISTRO), `${JSON.stringify(r, null, 2)}\n`);
  }

  /**
   * Abre o gerenciador: apaga as pastas `.parcial-*` que um desligamento no meio deixou e as versões que o registro não
   * conhece (nem como atual nem como anterior). Rodar uma vez ao ligar o Motor.
   */
  abrir(): Promise<void> {
    return this.#emFila(async () => {
      await mkdir(this.#apps, { recursive: true });
      const r = await this.#lerRegistro();
      for (const id of await readdir(this.#apps)) {
        const pasta = join(this.#apps, id);
        const item = ID_APP.test(id) ? r.apps[id] : undefined;
        if (!item) {
          await rm(pasta, { recursive: true, force: true });
          continue;
        }
        for (const v of await readdir(pasta)) if (v !== item.versao && v !== item.anterior) await rm(join(pasta, v), { recursive: true, force: true });
      }
    });
  }

  /** Os apps instalados, com o manifesto conferido na instalação. */
  async instalados(): Promise<AppInstalado[]> {
    const r = await this.#lerRegistro();
    const lista: AppInstalado[] = [];
    for (const [id, i] of Object.entries(r.apps)) {
      const m = lerManifestoApp(i.manifesto);
      if (!ID_APP.test(id) || !VERSAO.test(i.versao) || !m.ok || m.valor.id !== id) continue;
      const anterior = i.anterior && VERSAO.test(i.anterior) ? i.anterior : null;
      lista.push({ id, versao: i.versao, anterior, manifesto: m.valor, pendente: i.pendente === true && anterior !== null, naoTentar: naoTentarDe(i, this.#motor) });
    }
    return lista.sort((a, b) => a.id.localeCompare(b.id));
  }

  /** A pasta da versão atual de um app (o que o `app://<id>/` serve), ou `null`. */
  async pastaDoApp(id: string): Promise<string | null> {
    if (!ID_APP.test(id)) return null;
    const app = (await this.instalados()).find((a) => a.id === id);
    return app ? join(this.#apps, id, app.versao) : null;
  }

  /** Quanto a versão atual de um app ocupa no disco, em bytes (D2b, a tela dos apps), ou `null` se não está instalado. */
  async tamanhoNoDisco(id: string): Promise<number | null> {
    const pasta = await this.pastaDoApp(id);
    if (!pasta) return null;
    let total = 0;
    const somar = async (dir: string): Promise<void> => {
      for (const e of await readdir(dir, { withFileTypes: true }).catch(() => [])) {
        const c = join(dir, e.name);
        if (e.isDirectory()) await somar(c);
        else if (e.isFile()) total += (await stat(c).catch(() => null))?.size ?? 0;
      }
    };
    await somar(pasta);
    return total;
  }

  /** O catálogo de uma pasta de pacotes, conferido (e mais novo ou igual ao guardado). */
  async catalogoDaPasta(pasta: string): Promise<{ ok: true; catalogo: CatalogoDosApps } | { ok: false; motivo: 'sem-catalogo' | 'catalogo'; detalhe?: string }> {
    let bytes: Uint8Array;
    let sig: string;
    try {
      bytes = new Uint8Array(await readFile(join(pasta, CATALOGO)));
      sig = await readFile(join(pasta, LACRE), 'utf8');
    } catch {
      return { ok: false, motivo: 'sem-catalogo' };
    }
    const guardado = await this.#catalogoGuardado();
    const c = this.#conferir(bytes, sig, guardado?.emitido);
    if (!c.ok) return { ok: false, motivo: 'catalogo', detalhe: c.motivo };
    if (!guardado || c.catalogo.emitido > guardado.emitido) {
      await mkdir(this.#raiz, { recursive: true });
      await gravarInteiro(join(this.#raiz, LACRE), sig);
      await gravarInteiro(join(this.#raiz, CATALOGO), bytes);
    }
    return { ok: true, catalogo: c.catalogo };
  }

  async #catalogoGuardado(): Promise<CatalogoDosApps | null> {
    try {
      const c = this.#conferir(new Uint8Array(await readFile(join(this.#raiz, CATALOGO))), await readFile(join(this.#raiz, LACRE), 'utf8'));
      return c.ok ? c.catalogo : null;
    } catch {
      return null;
    }
  }

  /** O que a pasta oferece: os itens do catálogo cujo arquivo está lá (para a tela e para o balcão "Instalar"). */
  async naPasta(pasta: string): Promise<AppDoCatalogo[]> {
    const c = await this.catalogoDaPasta(pasta);
    if (!c.ok) return [];
    const nomes = new Set(await readdir(pasta).catch(() => [] as string[]));
    return c.catalogo.apps.filter((a) => nomes.has(`${a.id}-${a.versao}.ekfr`));
  }

  /**
   * O que dá para oferecer no balcão "Instalar" do castelo (X12-3): cada app do catálogo (o da pasta, se passar, senão o
   * último aceito) que ainda não está instalado, na versão que este Motor atende, e se o arquivo dele está na pasta (dá para
   * instalar agora). Só o id, a versão e o sim ou não: nenhum caminho do disco.
   */
  oferecidos(pasta: string | null): Promise<AppOferecido[]> {
    return this.#emFila(async () => {
      const daPasta = pasta ? await this.catalogoDaPasta(pasta) : null;
      const catalogo = daPasta?.ok ? daPasta.catalogo : await this.#catalogoGuardado();
      if (!catalogo) return [];
      const instalados = new Set((await this.instalados()).map((a) => a.id));
      const nomes = new Set(pasta && daPasta?.ok ? await readdir(pasta).catch(() => [] as string[]) : []);
      const lista: AppOferecido[] = [];
      for (const id of new Set(catalogo.apps.map((a) => a.id))) {
        if (instalados.has(id)) continue;
        const item = escolherVersao(catalogo, id, null);
        if (item) lista.push({ id, versao: item.versao, naPasta: nomes.has(`${item.id}-${item.versao}.ekfr`), tamanho: item.tamanho });
      }
      return lista.sort((a, b) => a.id.localeCompare(b.id));
    });
  }

  /**
   * Instala (ou atualiza) um app a partir de uma pasta de pacotes: a versão mais nova do catálogo que este Motor atende, mais
   * nova que a instalada e fora de `naoTentar`. Só grava se tudo conferir; grava tudo ou nada.
   */
  instalar(pasta: string, id: string, naoTentar: ReadonlySet<string> = new Set(), ouvinte: OuvinteDoAndamento = {}): Promise<ResultadoDaInstalacao> {
    return this.#emFila(() => this.#instalar(pasta, id, naoTentar, ouvinte));
  }

  async #instalar(pasta: string, id: string, naoTentar: ReadonlySet<string>, ouvinte: OuvinteDoAndamento): Promise<ResultadoDaInstalacao> {
    if (!ID_APP.test(id)) return { ok: false, motivo: 'id' };
    ouvinte.conferindo?.();
    const c = await this.catalogoDaPasta(pasta);
    if (!c.ok) return c;
    const r = await this.#lerRegistro();
    const atual = r.apps[id];
    const falhas = atual ? naoTentarDe(atual, this.#motor) : [];
    const item = escolherVersao(c.catalogo, id, atual?.versao ?? null, new Set([...naoTentar, ...falhas]));
    if (!item) return { ok: false, motivo: 'nada-novo' };
    // o id e a versão já passaram no ID_APP e no VERSAO (o catálogo é estrito): o nome do arquivo não sai da pasta
    const arquivo = join(pasta, `${item.id}-${item.versao}.ekfr`);
    let bytes: Uint8Array;
    try {
      const st = await stat(arquivo);
      if (!st.isFile()) return { ok: false, motivo: 'sem-arquivo' };
      if (st.size !== item.tamanho) return { ok: false, motivo: 'pacote-mexido' };
      bytes = new Uint8Array(await readFile(arquivo));
    } catch {
      return { ok: false, motivo: 'sem-arquivo' };
    }
    if (!conferirPacoteNoCatalogo(c.catalogo, item.id, item.versao, bytes).ok) return { ok: false, motivo: 'pacote-mexido' };
    let aberto: ReturnType<typeof lerEkfr>;
    try {
      aberto = lerEkfr(bytes, PACOTE_TETOS_DO_ZIP);
    } catch (e) {
      return { ok: false, motivo: 'pacote', detalhe: e instanceof ErroArquivo ? e.codigo : 'nao-e-ekfr' };
    }
    const p = conferirPacoteApp(aberto.envelope, aberto.arquivos);
    if (!p.ok) return { ok: false, motivo: 'pacote', detalhe: p.motivo };
    if (!conferirPacoteNoCatalogo(c.catalogo, item.id, item.versao, bytes, p.manifesto).ok) return { ok: false, motivo: 'manifesto-diferente' };
    // antes de criar qualquer pasta: um nome que o disco não grava como arquivo recusa o pacote inteiro
    for (const caminho of p.arquivos.keys()) if (!caminhoGravavel(caminho)) return { ok: false, motivo: 'pacote', detalhe: 'caminho' };

    const pastaDoApp = join(this.#apps, id);
    const destino = join(pastaDoApp, item.versao);
    const parcial = join(pastaDoApp, `${PARCIAL}${item.versao}-${randomBytes(6).toString('hex')}`);
    try {
      await mkdir(parcial, { recursive: true });
      let gravados = 0;
      ouvinte.instalando?.(0, p.arquivos.size);
      for (const [caminho, dados] of p.arquivos) {
        const alvo = join(parcial, ...caminho.split('/'));
        if (!dentro(parcial, alvo)) throw new Error('caminho fora da pasta'); // o caminhoLimpo já garante; segunda trava
        await mkdir(dirname(alvo), { recursive: true });
        await writeFile(alvo, dados, { flag: 'wx' }); // 'wx': nunca por cima (dois nomes que o disco acha iguais)
        ouvinte.instalando?.(++gravados, p.arquivos.size);
      }
      await rm(destino, { recursive: true, force: true }); // uma sobra de antes, que o registro não conhecia
      await rename(parcial, destino);
    } catch {
      await rm(parcial, { recursive: true, force: true });
      return { ok: false, motivo: 'disco' };
    }
    // a versão que chega por cima de outra fica pendente até dizer que abriu (X12-4); a primeira não tem para onde voltar.
    // Por cima de uma que ainda está pendente, a de reserva continua a que já abriu.
    const reserva = atual?.pendente && atual.anterior ? { versao: atual.anterior, manifesto: atual.manifestoAnterior } : atual ? { versao: atual.versao, manifesto: atual.manifesto } : null;
    const anterior = reserva?.versao ?? null;
    r.apps[id] = { versao: item.versao, anterior, manifesto: p.manifesto, ...(reserva ? { manifestoAnterior: reserva.manifesto, pendente: true } : {}), ...(falhas.length ? { naoTentar: this.#comMotor(falhas) } : {}) };
    try {
      await this.#gravarRegistro(r);
    } catch {
      await rm(destino, { recursive: true, force: true });
      return { ok: false, motivo: 'disco' };
    }
    // só depois do registro: as versões que não são a nova nem a anterior saem
    for (const v of await readdir(pastaDoApp)) if (v !== item.versao && v !== anterior) await rm(join(pastaDoApp, v), { recursive: true, force: true });
    return { ok: true, app: { id, versao: item.versao, anterior, manifesto: p.manifesto, pendente: anterior !== null, naoTentar: falhas } };
  }

  #comMotor(versoes: readonly string[]): Array<{ versao: string; motor: string }> {
    return versoes.map((versao) => ({ versao, motor: this.#motor }));
  }

  /**
   * A versão de agora disse que abriu (X12-4): deixa de ser pendente. `false` = não havia nada pendente. `versao` (D5): a que
   * a página carregou; se a pendente já é outra (uma atualização chegou no meio), nada muda.
   */
  confirmar(id: string, versao?: string): Promise<boolean> {
    return this.#emFila(async () => {
      if (!ID_APP.test(id)) return false;
      const r = await this.#lerRegistro();
      const i = r.apps[id];
      if (!i?.pendente || (versao !== undefined && i.versao !== versao)) return false;
      delete i.pendente;
      await this.#gravarRegistro(r);
      return true;
    });
  }

  /**
   * A versão pendente não abriu (X12-4): volta à anterior, guarda a que falhou no `naoTentar` (não se tenta mais
   * neste Motor) e apaga a pasta dela. Devolve a versão que falhou e a de agora, ou `null` (nada pendente, sem anterior para
   * voltar, ou a pendente já não é a `versao` que a página carregou).
   */
  voltar(id: string, versao?: string): Promise<{ falhou: string; versao: string } | null> {
    return this.#emFila(async () => {
      if (!ID_APP.test(id)) return null;
      const r = await this.#lerRegistro();
      const i = r.apps[id];
      if (!i?.pendente || !i.anterior || !VERSAO.test(i.anterior) || (versao !== undefined && i.versao !== versao)) return null;
      const m = lerManifestoApp(i.manifestoAnterior);
      if (!m.ok || m.valor.id !== id || m.valor.versao !== i.anterior) return null;
      if (!(await stat(join(this.#apps, id, i.anterior)).then((s) => s.isDirectory(), () => false))) return null;
      const falhou = i.versao;
      r.apps[id] = { versao: i.anterior, anterior: null, manifesto: i.manifestoAnterior, naoTentar: this.#comMotor([...naoTentarDe(i, this.#motor), falhou]) };
      await this.#gravarRegistro(r);
      await rm(join(this.#apps, id, falhou), { recursive: true, force: true });
      return { falhou, versao: i.anterior };
    });
  }

  /** Apaga os arquivos de uma pasta um a um, contando (D5: a barra). O que não sair fica para o `rm` da pasta inteira. */
  async #apagarContando(pasta: string, contar: (feito: number, total: number) => void): Promise<void> {
    if (!(await lstat(pasta).catch(() => null))?.isDirectory()) return; // a própria pasta é um atalho: o `rm` tira só ele
    const arquivos: string[] = [];
    const juntar = async (dir: string): Promise<void> => {
      for (const e of await readdir(dir, { withFileTypes: true }).catch(() => [])) {
        const c = join(dir, e.name);
        // um atalho de pasta (junção) não é seguido: só o que está mesmo aqui dentro
        if (e.isDirectory()) await juntar(c);
        else arquivos.push(c);
      }
    };
    await juntar(pasta);
    contar(0, arquivos.length);
    let feito = 0;
    for (const a of arquivos) {
      await rm(a, { force: true }).catch(() => undefined);
      contar(++feito, arquivos.length);
    }
  }

  /** Tira um app: primeiro do registro (o Motor deixa de servir), depois a pasta. `false` = não estava instalado. */
  tirar(id: string, ouvinte: OuvinteDoAndamento = {}): Promise<boolean> {
    return this.#emFila(async () => {
      if (!ID_APP.test(id)) return false;
      const r = await this.#lerRegistro();
      if (!r.apps[id]) return false;
      delete r.apps[id];
      await this.#gravarRegistro(r);
      const pasta = join(this.#apps, id);
      if (ouvinte.tirando) await this.#apagarContando(pasta, ouvinte.tirando.bind(ouvinte));
      await rm(pasta, { recursive: true, force: true });
      return true;
    });
  }
}
