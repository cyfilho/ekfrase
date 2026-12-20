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
import { PAGINAS_DO_SITE } from '@ekfrase/interface';
import { useEffect, useRef, useState } from 'preact/hooks';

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
  aoMudar(f: () => void): () => void;
}

const ID = /^[a-z][a-z0-9-]{1,31}$/;
const VERSAO = /^\d{1,4}\.\d{1,5}\.\d{1,6}$/;

/** A ponte do Motor, se o castelo está rodando nele; no site, `null`. */
export function ponteDoMotor(): PonteDoMotor | null {
  const p = (globalThis as { ekfraseMotor?: Partial<PonteDoMotor> }).ekfraseMotor;
  return p && typeof p.apps === 'function' && typeof p.abrir === 'function' && typeof p.instalar === 'function' && typeof p.aoMudar === 'function' ? (p as PonteDoMotor) : null;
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

// ---------- o estado (um só, para a casca inteira) ----------

let ponte: PonteDoMotor | null = null;
let lista: ListaDoMotor = { instalados: [], oferecidos: [] };
/** O balcão aberto: o app pedido e a tela onde abrir depois de instalar. */
let balcao: { id: string; caminho: string } | null = null;
const ouvintes = new Set<() => void>();
const mudou = () => {
  for (const f of ouvintes) f();
};

async function lerDoMotor(): Promise<void> {
  if (!ponte) return;
  try {
    lista = lerLista(await ponte.apps());
  } catch {
    lista = { instalados: [], oferecidos: [] };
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
  useEffect(() => {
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
