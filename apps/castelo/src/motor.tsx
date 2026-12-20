// SPDX-License-Identifier: MPL-2.0

/**
 * O CASTELO NO MOTOR desktop (X12-3; docs/ARQUITETURA.md §11.2 e §11.8). No site, nada daqui liga: sem
 * `window.ekfraseMotor` (que só o preload do Motor põe, e só na janela do castelo), `ponteDoMotor()` é `null` e o castelo
 * segue igual.
 *
 * No Motor, o castelo é a casa: os links para um app (`/<app>/…`) não navegam (a janela travada não deixa). Eles vão ao
 * Motor: o app instalado abre na janela dele (a entrada do app, `/<app>/`, vira o próprio app, `/<app>/app`: no
 * computador não há o que escolher), e o que não está instalado mostra o balcão "Instalar" (o pacote na pasta: o botão
 * instala; só no catálogo ou em nenhum: o texto diz por quê).
 */
import { PAGINAS_DO_SITE, abrirMenuDoDesktop } from '@ekfrase/interface';
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';

/** Um app que a pasta de pacotes ou o catálogo oferece e que ainda não está instalado. */
export interface AppOferecido {
  readonly id: string;
  readonly versao: string;
  /** O pacote está na pasta: dá para instalar agora. */
  readonly naPasta: boolean;
}

/** O que o Motor diz ao castelo: os apps instalados (o id e a versão de cada manifesto) e o que dá para instalar. */
export interface ListaDoMotor {
  readonly instalados: ReadonlyArray<{ readonly id: string; readonly versao: string }>;
  readonly oferecidos: readonly AppOferecido[];
}

export type MotivoDaRecusa = 'conferencia' | 'sem-pacote' | 'nada-novo' | 'disco' | 'id';

/** A ponte que o preload do Motor põe na janela do castelo (`sistema/motor/src/preload.ts`). */
export interface PonteDoMotor {
  apps(): Promise<unknown>;
  abrir(id: string, caminho?: string): Promise<unknown>;
  instalar(id: string): Promise<unknown>;
  atualizacoes(): Promise<unknown>;
  procurar(): Promise<unknown>;
  atualizar(id: string): Promise<unknown>;
  usarModo(m: string): Promise<unknown>;
  aoMudar(f: () => void): () => void;
  /** D2: o diálogo do sistema para abrir um `.ekfr` e a entrega ao app dono (`ResultadoDoArquivo` do Motor). */
  abrirArquivo?(): Promise<unknown>;
  /** D2: outro app pediu as atualizações pelo menu do Desktop. */
  aoMostrarAtualizacoes?(f: () => void): () => void;
  /** D2c: o que aconteceu com o `.ekfr` do duplo clique que não abriu (uma vez), e o aviso de que há um. */
  recadoDoArquivo?(): Promise<unknown>;
  aoRecado?(f: () => void): () => void;
}

export type ModoDoMotor = 'automaticas' | 'perguntar' | 'manual';
export const MODOS: readonly ModoDoMotor[] = ['automaticas', 'perguntar', 'manual'];

/** O estado das atualizações dos apps no Motor (X12-4; `sistema/motor/src/atualizacoes.ts`). */
export interface EstadoDasAtualizacoes {
  readonly modo: ModoDoMotor;
  readonly procurando: boolean;
  readonly ultimaBusca: number | null;
  readonly disponiveis: ReadonlyArray<{ readonly id: string; readonly de: string; readonly para: string }>;
  readonly erro: 'sem-rede' | 'catalogo' | null;
  readonly voltas: ReadonlyArray<{ readonly id: string; readonly falhou: string; readonly versao: string }>;
}

const ID = /^[a-z][a-z0-9-]{1,31}$/;
const VERSAO = /^\d{1,4}\.\d{1,5}\.\d{1,6}$/;

/** A ponte do Motor, se o castelo está rodando nele; no site, `null`. */
export function ponteDoMotor(): PonteDoMotor | null {
  const p = (globalThis as { ekfraseMotor?: Partial<PonteDoMotor> }).ekfraseMotor;
  const funcoes = ['apps', 'abrir', 'instalar', 'atualizacoes', 'procurar', 'atualizar', 'usarModo', 'aoMudar'] as const;
  return p && funcoes.every((f) => typeof p[f] === 'function') ? (p as PonteDoMotor) : null;
}

/** A lista que chegou do Motor, conferida (o que não tem a forma certa fica de fora). */
export function lerLista(x: unknown): ListaDoMotor {
  const o = (x ?? {}) as { instalados?: unknown; oferecidos?: unknown };
  const instalados = (Array.isArray(o.instalados) ? o.instalados : [])
    .filter((m): m is { id: string; versao: string } => !!m && typeof m.id === 'string' && ID.test(m.id) && typeof m.versao === 'string' && VERSAO.test(m.versao))
    .map((m) => ({ id: m.id, versao: m.versao }));
  const oferecidos = (Array.isArray(o.oferecidos) ? o.oferecidos : [])
    .filter((a): a is AppOferecido => !!a && typeof a.id === 'string' && ID.test(a.id) && typeof a.versao === 'string' && VERSAO.test(a.versao) && typeof a.naPasta === 'boolean')
    .map((a) => ({ id: a.id, versao: a.versao, naPasta: a.naPasta }));
  return { instalados, oferecidos };
}

/**
 * O app de um endereço do castelo (`/<app>/…`), entre os `ids` conhecidos, com a tela onde abrir; `null` = não é link de
 * app (uma página do castelo, outro site, um app que o castelo não conhece). A entrada do app (`/<app>/`) vira o app
 * (`/<app>/app`): no computador, as formas de usar não fazem sentido.
 */
export function appDoEndereco(url: string, ids: ReadonlySet<string>, aqui: string): { id: string; caminho: string } | null {
  let u: URL;
  let base: URL;
  try {
    base = new URL(aqui);
    u = new URL(url, base);
  } catch {
    return null;
  }
  if (u.protocol !== base.protocol || u.host !== base.host) return null;
  const partes = u.pathname.split('/').filter(Boolean);
  const id = partes[0];
  if (!id || id === 'castelo' || (PAGINAS_DO_SITE as readonly string[]).includes(id) || !ids.has(id)) return null;
  const caminho = partes.length === 1 ? `/${id}/app` : u.pathname;
  return { id, caminho: caminho + u.search + u.hash };
}

const versao = (v: unknown): v is string => typeof v === 'string' && VERSAO.test(v);
const id = (v: unknown): v is string => typeof v === 'string' && ID.test(v);

/** O estado das atualizações que chegou do Motor, conferido; `null` se não tem a forma certa. */
export function lerEstado(x: unknown): EstadoDasAtualizacoes | null {
  const o = (x ?? null) as Record<string, unknown> | null;
  if (!o || !(MODOS as readonly unknown[]).includes(o['modo'])) return null;
  const disponiveis = (Array.isArray(o['disponiveis']) ? o['disponiveis'] : []).filter((d): d is { id: string; de: string; para: string } => !!d && id(d.id) && versao(d.de) && versao(d.para)).map((d) => ({ id: d.id, de: d.de, para: d.para }));
  const voltas = (Array.isArray(o['voltas']) ? o['voltas'] : []).filter((d): d is { id: string; falhou: string; versao: string } => !!d && id(d.id) && versao(d.falhou) && versao(d.versao)).map((d) => ({ id: d.id, falhou: d.falhou, versao: d.versao }));
  return {
    modo: o['modo'] as ModoDoMotor,
    procurando: o['procurando'] === true,
    ultimaBusca: typeof o['ultimaBusca'] === 'number' && Number.isFinite(o['ultimaBusca']) ? o['ultimaBusca'] : null,
    disponiveis,
    erro: o['erro'] === 'sem-rede' || o['erro'] === 'catalogo' ? o['erro'] : null,
    voltas,
  };
}

// ---------- o estado (um só, para a casca inteira) ----------

let ponte: PonteDoMotor | null = null;
let lista: ListaDoMotor = { instalados: [], oferecidos: [] };
/** O balcão aberto: o app pedido e a tela onde abrir depois de instalar. */
let balcao: { id: string; caminho: string } | null = null;
const ouvintes = new Set<() => void>();
const mudou = () => {
  for (const f of ouvintes) f();
};

let atualizacoes: EstadoDasAtualizacoes | null = null;

async function lerDoMotor(): Promise<void> {
  if (!ponte) return;
  try {
    lista = lerLista(await ponte.apps());
  } catch {
    lista = { instalados: [], oferecidos: [] };
  }
  try {
    atualizacoes = lerEstado(await ponte.atualizacoes());
  } catch {
    atualizacoes = null;
  }
  mudou();
}

export const estaInstalado = (id: string): boolean => lista.instalados.some((a) => a.id === id);
export const oferecido = (id: string): AppOferecido | undefined => lista.oferecidos.find((a) => a.id === id);

/** Abre um app pelo Motor (o instalado) ou o balcão "Instalar" (o que não está). */
async function abrirNoMotor(alvo: { id: string; caminho: string }): Promise<void> {
  if (!ponte) return;
  if (estaInstalado(alvo.id) && (await ponte.abrir(alvo.id, alvo.caminho).catch(() => false)) === true) return;
  balcao = alvo;
  mudou();
}

/**
 * Liga o castelo ao Motor, se estiver rodando nele (no site, não faz nada e devolve `false`). `ids()`: os apps que o
 * castelo conhece (as torres); os da lista do Motor entram também.
 */
export function ligarMotor(ids: () => Iterable<string>): boolean {
  ponte = ponteDoMotor();
  if (!ponte) return false;
  void lerDoMotor();
  ponte.aoMudar(() => void lerDoMotor());
  // D2: as atualizações ficam no menu do Desktop; outro app as pede (aviso) ou o castelo abre já com elas (`?atualizacoes`)
  ponte.aoMostrarAtualizacoes?.(() => abrirMenuDoDesktop('atualizacoes'));
  if (new URLSearchParams(location.search).has('atualizacoes')) {
    history.replaceState(history.state, '', location.pathname + location.hash);
    abrirMenuDoDesktop('atualizacoes');
  }
  const conhecidos = () => new Set([...ids(), ...lista.instalados.map((a) => a.id), ...lista.oferecidos.map((a) => a.id)]);
  // antes de qualquer outro (fase de captura): um link de app não navega, vai ao Motor
  document.addEventListener(
    'click',
    (e) => {
      if (e.defaultPrevented || e.button !== 0) return;
      const a = (e.target as Element | null)?.closest?.('a[href]') as HTMLAnchorElement | null;
      if (!a || a.hasAttribute('download')) return;
      const alvo = appDoEndereco(a.href, conhecidos(), location.href);
      if (!alvo) return;
      e.preventDefault();
      void abrirNoMotor(alvo);
    },
    true,
  );
  abrirEnderecoNoMotor = (url) => {
    const alvo = appDoEndereco(url, conhecidos(), location.href);
    if (!alvo) return false;
    void abrirNoMotor(alvo);
    return true;
  };
  return true;
}

let abrirEnderecoNoMotor: ((url: string) => boolean) | null = null;

/** Vai a um endereço de app: no Motor, pelo Motor; no site, abre de verdade (o `location.href` de sempre). */
export function abrirEndereco(url: string): void {
  if (abrirEnderecoNoMotor?.(url)) return;
  location.href = url;
}

/** O castelo está rodando no Motor? */
export const noMotor = (): boolean => ponte !== null;

/** A lista do Motor, que se atualiza sozinha (instalou ou tirou um app). */
export function useListaDoMotor(): ListaDoMotor {
  const [, setN] = useState(0);
  useEffect(() => {
    const f = () => setN((n) => n + 1);
    ouvintes.add(f);
    return () => void ouvintes.delete(f);
  }, []);
  return lista;
}

// ---------- o balcão "Instalar" ----------

type T = (chave: string, vars?: Record<string, string | number>) => string;

const ERROS: Readonly<Record<MotivoDaRecusa, string>> = {
  conferencia: 'castelo.motor.erro.conferencia',
  'sem-pacote': 'castelo.motor.erro.sem_pacote',
  disco: 'castelo.motor.erro.disco',
  'nada-novo': 'castelo.motor.erro.outro',
  id: 'castelo.motor.erro.outro',
};

/** O balcão "Instalar" do Motor (no site, nunca aparece). `nome(id)`: o nome do app. */
export function BalcaoDoMotor({ t, nome }: { t: T; nome: (id: string) => string }) {
  useListaDoMotor();
  const [instalando, setInstalando] = useState(false);
  const [erro, setErro] = useState('');
  const caixa = useRef<HTMLElement>(null);
  const alvo = balcao;
  const fechar = () => {
    balcao = null;
    setErro('');
    setInstalando(false);
    mudou();
  };
  // logo depois de desenhar (não no quadro seguinte): o Esc já vale assim que o balcão aparece
  useLayoutEffect(() => {
    if (!alvo) return;
    caixa.current?.querySelector<HTMLElement>('button')?.focus();
    const tecla = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        fechar();
      }
    };
    addEventListener('keydown', tecla, true);
    return () => removeEventListener('keydown', tecla, true);
  }, [alvo?.id]);
  if (!alvo || !ponte) return null;
  const n = nome(alvo.id);
  const o = oferecido(alvo.id);
  const texto = o?.naPasta ? 'castelo.motor.na_pasta' : o ? 'castelo.motor.no_catalogo' : 'castelo.motor.sem_pacote';
  const instalar = async () => {
    if (!ponte || instalando) return;
    setErro('');
    setInstalando(true);
    let r: { ok?: unknown; motivo?: unknown } = {};
    try {
      r = ((await ponte.instalar(alvo.id)) ?? {}) as typeof r;
    } catch {
      r = { ok: false, motivo: 'id' };
    }
    await lerDoMotor();
    if (r.ok === true && (await ponte.abrir(alvo.id, alvo.caminho).catch(() => false)) === true) return fechar();
    setInstalando(false);
    const motivo = (typeof r.motivo === 'string' && r.motivo in ERROS ? r.motivo : 'id') as MotivoDaRecusa;
    setErro(t(r.ok === true ? 'castelo.motor.erro.outro' : ERROS[motivo], { nome: n }));
  };
  return (
    <div class="balcao-motor-fundo" onClick={(e) => e.target === e.currentTarget && fechar()}>
      <section ref={caixa} class="balcao-motor painel" role="dialog" aria-modal="true" aria-labelledby="balcao-motor-titulo" data-teste="balcao-motor">
        <h2 id="balcao-motor-titulo">{n}</h2>
        <p>{t(texto, { nome: n })}</p>
        {erro && (
          <p class="erro" role="alert">
            {erro}
          </p>
        )}
        <div class="acoes">
          {o?.naPasta && (
            <button type="button" class="botao principal" disabled={instalando} onClick={() => void instalar()}>
              {t(instalando ? 'castelo.motor.instalando' : 'castelo.motor.instalar')}
            </button>
          )}
          <button type="button" class="botao" onClick={fechar}>
            {t('castelo.fechar')}
          </button>
        </div>
      </section>
    </div>
  );
}

// ---------- as atualizações (X12-4) ----------

const ERROS_DE_ATUALIZAR: Readonly<Record<string, string>> = { ...ERROS, 'sem-rede': 'castelo.motor.atualizacoes.sem_rede' };

/**
 * As atualizações dos apps no Motor (na lista `/apps`; no site nunca aparece): os três modos, "Procurar agora", as versões
 * novas com "Atualizar" e as voltas atrás (a versão que não abriu).
 */
export function AtualizacoesNoMotor({ t, nome }: { t: T; nome: (id: string) => string }) {
  useListaDoMotor();
  const [ocupado, setOcupado] = useState<string | null>(null);
  const [erro, setErro] = useState('');
  const [pronto, setPronto] = useState<string | null>(null);
  const e = atualizacoes;
  if (!ponte || !e) return null;
  const p = ponte;
  const procurando = e.procurando || ocupado === 'procurar';
  const procurar = async () => {
    setErro('');
    setOcupado('procurar');
    try {
      await p.procurar();
    } finally {
      setOcupado(null);
      await lerDoMotor();
    }
  };
  const atualizar = async (app: string) => {
    setErro('');
    setPronto(null);
    setOcupado(app);
    let r: { ok?: unknown; motivo?: unknown } = {};
    try {
      r = ((await p.atualizar(app)) ?? {}) as typeof r;
    } catch {
      r = { ok: false, motivo: 'id' };
    }
    setOcupado(null);
    await lerDoMotor();
    if (r.ok === true) return setPronto(app);
    const chave = typeof r.motivo === 'string' && r.motivo in ERROS_DE_ATUALIZAR ? ERROS_DE_ATUALIZAR[r.motivo]! : ERROS.id;
    setErro(t(chave, { nome: nome(app) }));
  };
  return (
    <section class="painel atualizacoes-motor" aria-labelledby="atualizacoes-motor-titulo" data-teste="atualizacoes-motor">
      <h2 id="atualizacoes-motor-titulo">{t('castelo.motor.atualizacoes.titulo')}</h2>
      <fieldset>
        <legend class="so-leitor">{t('castelo.motor.atualizacoes.titulo')}</legend>
        {MODOS.map((m) => (
          <label key={m} class="modo-motor">
            <input type="radio" name="modo-motor" value={m} checked={e.modo === m} onChange={() => void p.usarModo(m).then(() => lerDoMotor())} />
            <span>
              <strong>{t(`castelo.motor.atualizacoes.${m}`)}</strong>
              <small>{t(`castelo.motor.atualizacoes.${m}.texto`)}</small>
            </span>
          </label>
        ))}
      </fieldset>
      <div class="acoes">
        <button type="button" class="botao" disabled={procurando} onClick={() => void procurar()}>
          {t(procurando ? 'castelo.motor.atualizacoes.procurando' : 'castelo.motor.atualizacoes.procurar')}
        </button>
      </div>
      {!procurando && e.erro && (
        <p class="erro" role="alert">
          {t(e.erro === 'catalogo' ? 'castelo.motor.atualizacoes.erro_catalogo' : 'castelo.motor.atualizacoes.sem_rede')}
        </p>
      )}
      {!procurando && !e.erro && e.ultimaBusca !== null && e.disponiveis.length === 0 && <p class="dica">{t('castelo.motor.atualizacoes.em_dia')}</p>}
      {e.disponiveis.length > 0 && (
        <ul class="atualizacoes-lista">
          {e.disponiveis.map((d) => (
            <li key={d.id}>
              <span>{t('castelo.motor.atualizacoes.nova', { nome: nome(d.id), para: d.para, de: d.de })}</span>
              <button type="button" class="botao pequeno principal" disabled={ocupado !== null} onClick={() => void atualizar(d.id)}>
                {t(ocupado === d.id ? 'castelo.motor.instalando' : 'castelo.motor.atualizacoes.atualizar')}
              </button>
            </li>
          ))}
        </ul>
      )}
      {pronto && <p class="aviso-ok">{t('castelo.motor.atualizacoes.vale', { nome: nome(pronto) })}</p>}
      {erro && (
        <p class="erro" role="alert">
          {erro}
        </p>
      )}
      {e.voltas.map((v) => (
        <p key={v.id} class="dica" data-teste="volta-motor">
          {t('castelo.motor.atualizacoes.voltou', { nome: nome(v.id), falhou: v.falhou, versao: v.versao })}
        </p>
      ))}
    </section>
  );
}
/**
 * "Abrir arquivo .ekfr" no modo normal do Ekfrase Desktop (D2): o diálogo do sistema é do processo principal, que lê o
 * envelope, acha no registro o app dono e entrega o arquivo a ele (a janela dele abre ou vem para a frente). Aqui só se
 * mostra o que aconteceu: o app que abriu, ou por que não abriu (e qual app abre).
 */
export function AbrirArquivoNoMotor({ t, nome }: { t: T; nome: (id: string) => string }) {
  const [recado, setRecado] = useState<{ texto: string; erro: boolean } | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const p = ponte;
  // D2c: o .ekfr do duplo clique que não abriu chega como recado (ao abrir a página e a cada aviso do Motor)
  useEffect(() => {
    if (!p?.recadoDoArquivo) return;
    const pedir = () => void p.recadoDoArquivo!().then((r) => r && mostrar(r as Resultado), () => undefined);
    pedir();
    return p.aoRecado?.(pedir);
  }, [p]);
  if (!p?.abrirArquivo) return null;
  type Resultado = { ok?: unknown; motivo?: unknown; app?: unknown; erro?: unknown };
  const abrir = async () => {
    setOcupado(true);
    setRecado(null);
    const r = (await p.abrirArquivo!().catch(() => null)) as Resultado | null;
    setOcupado(false);
    mostrar(r);
  };
  function mostrar(r: Resultado | null): void {
    if (!r || r.motivo === 'cancelou') return;
    const app = typeof r.app === 'string' && ID.test(r.app) ? r.app : '';
    if (r.ok === true) return setRecado({ texto: t('castelo.motor.arquivo.abriu', { nome: nome(app) }), erro: false });
    if (r.motivo === 'importar') return setRecado({ texto: t('castelo.motor.arquivo.importar', { nome: nome(app) }), erro: false });
    if (r.motivo === 'nao-instalado') return setRecado({ texto: t('castelo.motor.arquivo.nao_instalado', { nome: nome(app) }), erro: true });
    if (r.motivo === 'grande' || r.motivo === 'ilegivel') return setRecado({ texto: t(`castelo.motor.arquivo.${r.motivo}`), erro: true });
    if (r.motivo === 'versao-nova' || r.erro === 'envelope-novo') return setRecado({ texto: t('castelo.motor.arquivo.versao_nova', { nome: app ? nome(app) : 'Ekfrase' }), erro: true });
    if (r.motivo === 'arquivo' && typeof r.erro === 'string' && /^[a-z-]{1,40}$/.test(r.erro)) return setRecado({ texto: t(`castelo.arquivo.erro.${r.erro}`), erro: true });
    if (r.motivo === 'app-desconhecido' || r.motivo === 'tipo-desconhecido') return setRecado({ texto: t(`castelo.arquivo.erro.${r.motivo}`, { app }), erro: true });
    setRecado({ texto: t('castelo.motor.arquivo.ilegivel'), erro: true });
  }
  return (
    <div class="abrir-arquivo">
      <button type="button" class="botao" data-teste="motor-abrir-arquivo" disabled={ocupado} aria-busy={ocupado} onClick={() => void abrir()}>
        {t('castelo.motor.arquivo.botao')}
      </button>
      {recado && (
        <p class={recado.erro ? 'erro' : 'aviso-ok'} role="status">
          {recado.texto}
        </p>
      )}
    </div>
  );
}
