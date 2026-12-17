// SPDX-License-Identifier: MPL-2.0

/**
 * AS TELAS DO NOTAS (X7-2; `docs/notas/PLANO.md` §2 e §10): a lista à esquerda e a nota à direita, como no Notas do
 * iCloud; no celular, uma de cada vez. Sem endereço próprio: o app (ou, na X7-4, a janela do castelo) diz a `vista` e
 * recebe o `ir`. Todo texto vem do `t` (chaves `notas.*`).
 *
 * - **A lista:** as fixadas primeiro (depois a que mudou por último), as pastas em fichas, a cor de cada nota, a busca
 *   sem acento no texto inteiro, "Nota nova" (Alt+N), e o menu: pastas, a senha das trancadas, exportar e importar,
 *   a lixeira.
 * - **A nota:** o editor rico (`rico.ts`, N2: ProseMirror no Yjs) com a barra (o painel Aa, `Aa.tsx`; as caixinhas; a
 *   tabela, ou o menu dela com o cursor dentro; no celular, logo acima do teclado) e os botões dela: fixar, a cor, a
 *   pasta, trancar e destrancar, exportar (`.ekfr` e `.md`; a trancada só com aviso) e a lixeira. A nota nova que ficou
 *   vazia some ao sair dela (P2). A nota de antes (Markdown) que vira rica ao abrir (§11.4) troca de id: a tela segue a
 *   nova (`migradaPara`), também quando outro aparelho a converte; a `copia` (§11.7b) mostra o aviso.
 * - **A lixeira:** 30 dias; restaurar, apagar de vez e esvaziar (sempre perguntando antes).
 * - **No Writer (X7-3):** o app passa `virarIdeia` (o botão da lâmpada na nota: a nota inteira, ou só o trecho
 *   selecionado, vira uma ideia do Writer; a nota fica, com "virou ideia" e o link, P3), `linkDaIdeia`, `nova` (a cada
 *   número novo, uma nota nova: o Alt+N do Writer, o sentar do castelo na X7-4) e `aoNota` (as ações da nota aberta, para
 *   a paleta do Writer).
 */
import { Janela } from '@ekfrase/interface/Janela.tsx';
import { Menu } from '@ekfrase/interface/Menu.tsx';
import { IconeBaixar, IconeTroca } from '@ekfrase/interface/icones.tsx';
import type { T } from '@ekfrase/interface/tipos.ts';
import type { ComponentChildren } from 'preact';
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { CORES, DIAS_NA_LIXEIRA, type Cor, type NotaNoCaderno, type NotasNoNucleo } from '../caderno.ts';
import type { No } from '../rico/esquema.ts';
import { markdownParaRico, ricoParaMarkdown } from '../rico/markdown.ts';
import type { Documento } from '@ekfrase/sincronia';
import { BotaoIcone, MenuDaTabela, PainelAa } from './Aa.tsx';
import { baixar, importarArquivos } from './arquivos.ts';
import { criarEditorMarkdown, type EditorMarkdown } from './markdown.ts';
import { caixas, criarEditorRico, estadoDe, inserirTabela, markdownDoTrecho, modoDe, type EditorRico, type EstadoDaSelecao, type ModoDoEditor } from './rico.ts';
import { fonteDaNota } from './vinculo.ts';
import {
  IconeAa,
  IconeAlfinete,
  IconeArquivo,
  IconeCadeado,
  IconeCadeadoAberto,
  IconeCaixa,
  IconeCor,
  IconeLampada,
  IconeLixeira,
  IconeMais,
  IconeMarkdown,
  IconeNotaNova,
  IconePasta,
  IconeTabela,
  IconeVoltar,
} from './icones.tsx';
import { horaCurta, nomeDeArquivo, paraIdeia } from './puro.ts';
import { JanelaDaSenha, FormDaSenha, type ModoDaSenha } from './Tranca.tsx';

export type Vista = { readonly tela: 'lista' } | { readonly tela: 'nota'; readonly id: string } | { readonly tela: 'lixeira' };

export interface PropsDasNotas {
  readonly t: T;
  /** O idioma de agora (as datas). */
  readonly idioma: string;
  readonly notas: NotasNoNucleo;
  readonly vista: Vista;
  /** Vai para outra vista; `trocar` = sem deixar a de agora no "voltar" (a nota que trocou de id ao trancar). */
  readonly ir: (v: Vista, trocar?: boolean) => void;
  /** Um aviso do app no alto da lista (só neste aparelho, sem conta). */
  readonly aviso?: ComponentChildren;
  /** A cada número novo (maior que 0), uma nota nova (o Alt+N do Writer, que chega de fora da tela). */
  readonly nova?: number;
  /**
   * "Virar ideia" (P3, X7-3): manda o título e o texto ao dono das ideias (o Writer, pelo Correio) e devolve o id da ideia
   * criada (`null` = não deu). Sem isto, a nota não tem o botão.
   */
  readonly virarIdeia?: (pedido: PedidoDeIdeia) => Promise<string | null>;
  /** O endereço da ideia que a nota virou (o "virou ideia" vira link). */
  readonly linkDaIdeia?: (ideia: string) => string;
  /** As ações da nota aberta (`null` = nenhuma aberta), para o app pôr na paleta. */
  readonly aoNota?: (acoes: AcoesDaNota | null) => void;
  /**
   * Numa janela estreita (X7-4: a janela do castelo): uma coluna sempre, como no celular (a lista ou a nota, com a seta de
   * voltar à lista), e a altura de quem a contém.
   */
  readonly estreita?: boolean;
}

/** O que vai para o dono das ideias. */
export interface PedidoDeIdeia {
  readonly titulo: string;
  readonly texto: string;
  /** A nota de onde veio. */
  readonly deNota: string;
}

/** O que a nota aberta sabe fazer por pedido do app. */
export interface AcoesDaNota {
  readonly id: string;
  /** Vira ideia (o trecho selecionado, se houver; senão, a nota inteira). `false` = esta nota não vira (trancada). */
  readonly virarIdeia: (() => void) | null;
}

const EKFR = 'application/vnd.ekfrase.ekfr';
const MD = 'text/markdown;charset=utf-8';

/** As notas que "Nota nova" criou nesta página: se saírem vazias, somem (P2). */
const recemCriadas = new Set<string>();

/** O que as notas que a tela fechou ainda estão fazendo (gravar, tirar a nova vazia). */
const fechando = new Set<Promise<unknown>>();
/**
 * Espera as notas que a tela acabou de fechar (X7-4): quem fecha o caderno logo depois de desmontar a tela (a janela do
 * castelo, ao levantar) chama isto antes do `fechar()`, para a nota gravar e a nova vazia sair.
 */
export async function esperarAsNotas(): Promise<void> {
  await Promise.all([...fechando]);
}

type Filtro = { readonly tipo: 'todas' } | { readonly tipo: 'pasta'; readonly id: string | null };

type Pedido =
  | { readonly tipo: 'pastas' }
  | { readonly tipo: 'senha'; readonly modo: ModoDaSenha; readonly depois?: () => void }
  | { readonly tipo: 'confirmar'; readonly titulo: string; readonly texto: string; readonly botao: string; readonly f: () => void | Promise<void> };

interface Ctx {
  readonly t: T;
  readonly p: PropsDasNotas;
  readonly idioma: string;
  readonly notas: NotasNoNucleo;
  readonly ir: PropsDasNotas['ir'];
  readonly vista: Vista;
  readonly pedir: (p: Pedido) => void;
  readonly recado: (texto: string) => void;
  /** A senha (criar ou abrir) antes de `f`, se a tranca não está aberta. */
  readonly comTranca: (f: () => void) => void;
}

/** Desenha de novo a cada mudança do caderno (daqui, de outra aba, de outro aparelho). */
function useCaderno(notas: NotasNoNucleo): number {
  const [v, setV] = useState(0);
  useEffect(() => notas.aoMudar(() => setV((x) => x + 1)), [notas]);
  return v;
}

export function TelaDasNotas(p: PropsDasNotas) {
  const { t, notas } = p;
  useCaderno(notas);
  const [pedido, setPedido] = useState<Pedido | null>(null);
  const [recado, setRecado] = useState<string | null>(null);
  const [filtro, setFiltro] = useState<Filtro>({ tipo: 'todas' });
  const relogio = useRef<ReturnType<typeof setTimeout> | null>(null);

  const ctx: Ctx = {
    t,
    p,
    idioma: p.idioma,
    notas,
    ir: p.ir,
    vista: p.vista,
    pedir: setPedido,
    recado: (texto) => {
      setRecado(texto);
      if (relogio.current) clearTimeout(relogio.current);
      relogio.current = setTimeout(() => setRecado(null), 6000);
    },
    comTranca: (f) => {
      if (notas.trancaAberta) f();
      else setPedido({ tipo: 'senha', modo: notas.temTranca ? 'abrir' : 'criar', depois: f });
    },
  };

  const pastaDaNova = filtro.tipo === 'pasta' ? filtro.id : null;
  const novaNota = async () => {
    try {
      const d = await notas.criarNota({ pasta: pastaDaNova });
      recemCriadas.add(d.id);
      await notas.fecharNota(d.id);
      p.ir({ tela: 'nota', id: d.id });
    } catch {
      ctx.recado(t('notas.erro.geral'));
    }
  };

  // a nota nova pedida de fora (o Alt+N do Writer); a primeira vez que a tela abre com um número também conta
  const novaVista = useRef(0);
  useEffect(() => {
    if (!p.nova || p.nova === novaVista.current) return;
    novaVista.current = p.nova;
    void novaNota();
  }, [p.nova]);

  // as notas ricas sem título nem prévia (apagados por uma tela de antes da N1): refaz ao abrir e quando o caderno muda
  useEffect(() => {
    let r: ReturnType<typeof setTimeout> | null = null;
    const refazer = () => void notas.refazerTitulos().catch(() => 0);
    refazer();
    const sair = notas.aoMudar(() => {
      if (!r) r = setTimeout(() => ((r = null), refazer()), 1500);
    });
    return () => {
      sair();
      if (r) clearTimeout(r);
    };
  }, [notas]);

  // Alt+N: nota nova (o mesmo atalho do Writer, P7)
  useEffect(() => {
    const tecla = (e: KeyboardEvent) => {
      // o app já cuidou (no Writer, o Alt+N é um comando dele e chega aqui pelo `nova`)
      if (e.defaultPrevented) return;
      if (e.altKey && !e.ctrlKey && !e.metaKey && (e.key === 'n' || e.key === 'N' || e.code === 'KeyN')) {
        e.preventDefault();
        void novaNota();
      }
    };
    addEventListener('keydown', tecla);
    return () => removeEventListener('keydown', tecla);
  });

  return (
    <div class={p.estreita ? 'nt-notas nt-estreita' : 'nt-notas'} data-vista={p.vista.tela}>
      <div class="nt-lado">
        {p.aviso}
        {p.vista.tela === 'lixeira' ? <Lixeira c={ctx} /> : <Lista c={ctx} filtro={filtro} setFiltro={setFiltro} novaNota={novaNota} pastaDaNova={pastaDaNova} />}
      </div>
      <div class="nt-folha">
        {p.vista.tela === 'nota' ? (
          <Nota key={p.vista.id} c={ctx} id={p.vista.id} />
        ) : (
          <div class="nt-vazia">
            <p>{t(notas.notas().length ? 'notas.vazia.escolha' : 'notas.vazia.nenhuma')}</p>
            <button type="button" class="ekf-botao principal" onClick={() => void novaNota()}>
              {t('notas.nova')}
            </button>
          </div>
        )}
      </div>
      {recado && (
        <p class="nt-recado" role="status">
          {recado}
        </p>
      )}
      {pedido?.tipo === 'pastas' && <JanelaDasPastas c={ctx} fechar={() => setPedido(null)} />}
      {pedido?.tipo === 'senha' && <JanelaDaSenha t={t} notas={notas} modo={pedido.modo} fechar={() => setPedido(null)} aoPronto={() => (pedido.depois ? pedido.depois() : ctx.recado(t(`notas.tranca.${pedido.modo}.pronto`)))} />}
      {pedido?.tipo === 'confirmar' && <Confirmar c={ctx} p={pedido} fechar={() => setPedido(null)} />}
    </div>
  );
}

// ---------- a lista ----------

function Lista({ c, filtro, setFiltro, novaNota, pastaDaNova }: { c: Ctx; filtro: Filtro; setFiltro: (f: Filtro) => void; novaNota: () => Promise<void>; pastaDaNova: string | null }) {
  const { t, notas } = c;
  const [busca, setBusca] = useState('');
  const [achadas, setAchadas] = useState<NotaNoCaderno[] | null>(null);
  const escolher = useRef<HTMLInputElement>(null);
  const pastas = notas.pastas();
  const lixo = notas.notas({ lixeira: true }).length;
  const todas = notas.notas();

  useEffect(() => {
    const b = busca.trim();
    if (!b) return setAchadas(null);
    let vivo = true;
    const r = setTimeout(() => void notas.buscar(b).then((x) => vivo && setAchadas(x)), 200);
    return () => {
      vivo = false;
      clearTimeout(r);
    };
  }, [busca, todas.length, todas[0]?.mudou]);

  const base = achadas ?? todas;
  const lista = filtro.tipo === 'pasta' ? base.filter((n) => n.pasta === filtro.id) : base;
  const aberta = c.vista.tela === 'nota' ? c.vista.id : null;

  const exportarTodas = async () => {
    try {
      const bytes = await notas.exportar({ titulo: t('notas.nome') });
      baixar(bytes, nomeDeArquivo(t('notas.nome'), 'ekfr', 'notas'), EKFR);
      if (todas.some((n) => n.trancada)) c.recado(t('notas.exportar.sem-trancadas'));
    } catch {
      c.recado(t('notas.erro.geral'));
    }
  };
  const importar = async (e: Event) => {
    const input = e.currentTarget as HTMLInputElement;
    const arquivos = [...(input.files ?? [])];
    input.value = '';
    if (!arquivos.length) return;
    const r = await importarArquivos(notas, arquivos, pastaDaNova);
    c.recado(r.recusados.length ? t('notas.importar.recusados', { count: r.entraram, nomes: r.recusados.join(', ') }) : t('notas.importar.pronto', { count: r.entraram }));
  };

  const ficha = (f: Filtro, rotulo: string) => {
    const ativa = f.tipo === filtro.tipo && (f.tipo === 'todas' || (filtro.tipo === 'pasta' && filtro.id === f.id));
    return (
      <li>
        <button type="button" class="nt-ficha" aria-pressed={ativa} onClick={() => setFiltro(f)}>
          {rotulo}
        </button>
      </li>
    );
  };

  return (
    <section class="nt-lista" aria-label={t('notas.lista.rotulo')}>
      <div class="nt-lista-topo">
        <h1>{t('notas.titulo')}</h1>
        <button type="button" class="ekf-botao principal nt-nova" title={t('notas.nova.dica')} onClick={() => void novaNota()} data-teste="nota-nova">
          <IconeNotaNova />
          <span>{t('notas.nova')}</span>
        </button>
        <Menu rotulo={t('notas.menu')} icone={<IconeMais />}>
          {(fechar) => (
            <>
              <button type="button" role="menuitem" onClick={() => (fechar(), c.pedir({ tipo: 'pastas' }))}>
                <IconePasta /> {t('notas.pastas')}
              </button>
              <button type="button" role="menuitem" onClick={() => (fechar(), c.pedir({ tipo: 'senha', modo: notas.temTranca ? 'trocar' : 'criar' }))}>
                <IconeCadeado /> {t(notas.temTranca ? 'notas.tranca.trocar.titulo' : 'notas.tranca.criar.titulo')}
              </button>
              {notas.trancaAberta && (
                <button type="button" role="menuitem" onClick={() => (fechar(), notas.fecharTranca(), c.recado(t('notas.tranca.fechou')))}>
                  <IconeCadeado /> {t('notas.tranca.fechar')}
                </button>
              )}
              <button type="button" role="menuitem" onClick={() => (fechar(), void exportarTodas())}>
                <IconeBaixar /> {t('notas.exportar.todas')}
              </button>
              <button type="button" role="menuitem" onClick={() => (fechar(), escolher.current?.click())}>
                <IconeTroca /> {t('notas.importar')}
              </button>
              <button type="button" role="menuitem" onClick={() => (fechar(), c.ir({ tela: 'lixeira' }))}>
                <IconeLixeira /> {t('notas.lixeira.abrir', { count: lixo })}
              </button>
            </>
          )}
        </Menu>
        <input ref={escolher} type="file" hidden multiple accept=".ekfr,.md,.markdown,.txt,text/markdown,text/plain" onChange={importar} />
      </div>
      <label class="nt-busca">
        <span class="nt-escondido">{t('notas.busca.rotulo')}</span>
        <input type="search" value={busca} placeholder={t('notas.busca.dica')} onInput={(e) => setBusca((e.currentTarget as HTMLInputElement).value)} />
      </label>
      {pastas.length > 0 && (
        <ul class="nt-fichas" aria-label={t('notas.pastas')}>
          {ficha({ tipo: 'todas' }, t('notas.pasta.todas'))}
          {pastas.map((p) => ficha({ tipo: 'pasta', id: p.id }, p.nome))}
          {ficha({ tipo: 'pasta', id: null }, t('notas.pasta.sem'))}
        </ul>
      )}
      {lista.length === 0 ? (
        <p class="nt-nada">{t(achadas ? 'notas.busca.nada' : 'notas.lista.nada')}</p>
      ) : (
        <ul class="nt-itens">
          {lista.map((n) => (
            <li key={n.id}>
              <a
                href="#"
                class={`nt-item${n.cor ? ` nt-cor-${n.cor}` : ''}`}
                aria-current={aberta === n.id ? 'page' : undefined}
                onClick={(e) => {
                  e.preventDefault();
                  c.ir({ tela: 'nota', id: n.id });
                }}
              >
                <span class="nt-item-titulo">
                  {n.fixada && (
                    <span class="nt-marca" title={t('notas.fixada')}>
                      <IconeAlfinete tamanho={12} />
                    </span>
                  )}
                  {n.trancada && (
                    <span class="nt-marca" title={t('notas.trancada')}>
                      <IconeCadeado tamanho={12} />
                    </span>
                  )}
                  {n.titulo || t('notas.sem-titulo')}
                </span>
                {n.copia && <span class="nt-copia">{t('notas.copia')}</span>}
                <span class="nt-item-linha">
                  <time>{horaCurta(n.mudou, c.idioma)}</time> {n.trancada ? t('notas.trancada') : n.previa}
                </span>
              </a>
            </li>
          ))}
        </ul>
      )}
      {lixo > 0 && (
        <button type="button" class="ekf-link nt-ir-lixeira" onClick={() => c.ir({ tela: 'lixeira' })}>
          {t('notas.lixeira.abrir', { count: lixo })}
        </button>
      )}
    </section>
  );
}

// ---------- a lixeira ----------

function Lixeira({ c }: { c: Ctx }) {
  const { t, notas } = c;
  const lista = notas.notas({ lixeira: true });
  const dias = (n: NotaNoCaderno) => Math.max(0, Math.ceil(DIAS_NA_LIXEIRA - (Date.now() - (n.apagada ?? 0)) / 86_400_000));
  return (
    <section class="nt-lista" aria-label={t('notas.lixeira.titulo')}>
      <div class="nt-lista-topo">
        <button type="button" class="ekf-icone" title={t('notas.voltar')} aria-label={t('notas.voltar')} onClick={() => c.ir({ tela: 'lista' })}>
          <IconeVoltar />
        </button>
        <h1>{t('notas.lixeira.titulo')}</h1>
        {lista.length > 0 && (
          <button
            type="button"
            class="ekf-botao"
            onClick={() =>
              c.pedir({
                tipo: 'confirmar',
                titulo: t('notas.lixeira.esvaziar'),
                texto: t('notas.lixeira.esvaziar.texto', { count: lista.length }),
                botao: t('notas.lixeira.esvaziar'),
                f: () => notas.esvaziarLixeira(),
              })
            }
          >
            {t('notas.lixeira.esvaziar')}
          </button>
        )}
      </div>
      <p class="nt-dica">{t('notas.lixeira.dica', { dias: DIAS_NA_LIXEIRA })}</p>
      {lista.length === 0 ? (
        <p class="nt-nada">{t('notas.lixeira.nada')}</p>
      ) : (
        <ul class="nt-itens">
          {lista.map((n) => (
            <li key={n.id} class="nt-item nt-item-lixo">
              <span class="nt-item-titulo">{n.titulo || t('notas.sem-titulo')}</span>
              <span class="nt-item-linha">{t('notas.lixeira.restam', { count: dias(n) })}</span>
              <span class="ekf-linha">
                <button type="button" class="ekf-botao" onClick={() => (notas.restaurarNota(n.id), c.recado(t('notas.lixeira.restaurada')))}>
                  {t('notas.lixeira.restaurar')}
                </button>
                <button
                  type="button"
                  class="ekf-botao"
                  onClick={() =>
                    c.pedir({
                      tipo: 'confirmar',
                      titulo: t('notas.lixeira.de-vez'),
                      texto: t('notas.lixeira.de-vez.texto', { titulo: n.titulo || t('notas.sem-titulo') }),
                      botao: t('notas.lixeira.de-vez'),
                      f: () => notas.removerDeVez(n.id),
                    })
                  }
                >
                  {t('notas.lixeira.de-vez')}
                </button>
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

// ---------- a nota ----------

type Estado = 'abrindo' | 'pronta' | 'fechada' | 'sumiu' | 'erro';

/**
 * A altura do teclado do celular em `--nt-teclado` (o `visualViewport`): a barra das ferramentas fica logo acima dele,
 * como no Notas do iPhone (§11.3). Sem teclado (ou no computador), 0.
 */
function useTeclado(): void {
  useEffect(() => {
    const vv = window.visualViewport;
    if (!vv) return;
    const raiz = document.documentElement;
    const medir = () => raiz.style.setProperty('--nt-teclado', `${Math.max(0, Math.round(window.innerHeight - vv.height - vv.offsetTop))}px`);
    medir();
    vv.addEventListener('resize', medir);
    vv.addEventListener('scroll', medir);
    return () => {
      vv.removeEventListener('resize', medir);
      vv.removeEventListener('scroll', medir);
      raiz.style.removeProperty('--nt-teclado');
    };
  }, []);
}

/** Como a nota se edita na tela: o texto formatado (o editor rico) ou o Markdown (N3). */
export type ModoDaTela = 'rico' | 'markdown';
/** A escolha do botão Markdown, lembrada neste aparelho (§11.3). */
export const CHAVE_DO_MODO = 'ekfrase.notas.modo';

function lerModo(): ModoDaTela {
  try {
    return localStorage.getItem(CHAVE_DO_MODO) === 'markdown' ? 'markdown' : 'rico';
  } catch {
    return 'rico';
  }
}

function guardarModo(m: ModoDaTela): void {
  try {
    if (m === 'markdown') localStorage.setItem(CHAVE_DO_MODO, m);
    else localStorage.removeItem(CHAVE_DO_MODO);
  } catch {
    // sem o armazenamento (a aba privada que recusa): vale só nesta tela
  }
}

/** Como o editor montado está ligado (o que a barra e o aviso mostram). */
interface Jeito {
  readonly modo: ModoDoEditor;
  readonly maisNova: boolean;
}

/** A nota foi para outro id (convertida, trancada, destrancada): a nova vazia continua "nova" (some se sair vazia). */
function seguir(c: Ctx, de: string, para: string): void {
  if (recemCriadas.delete(de)) recemCriadas.add(para);
  c.ir({ tela: 'nota', id: para }, true);
}

function Nota({ c, id }: { c: Ctx; id: string }) {
  const { t, notas } = c;
  const n = notas.nota(id);
  const pai = useRef<HTMLDivElement>(null);
  const editor = useRef<EditorRico | null>(null);
  const md = useRef<EditorMarkdown | null>(null);
  const [estado, setEstado] = useState<Estado>('abrindo');
  const [vez, setVez] = useState(0);
  const [sel, setSel] = useState<EstadoDaSelecao | null>(null);
  const [aa, setAa] = useState(false);
  const [jeito, setJeito] = useState<Jeito | null>(null);
  // o botão Markdown (N3): a escolha fica lembrada neste aparelho; trocar só troca o editor (a nota continua aberta)
  const [modo, setModo] = useState<ModoDaTela>(lerModo);
  const modoAgora = useRef(modo);
  modoAgora.current = modo;
  const remontar = useRef<((focar: boolean) => void) | null>(null);
  const trancada = n?.trancada ?? false;
  useTeclado();
  const trocarModo = () => {
    const novo: ModoDaTela = modo === 'markdown' ? 'rico' : 'markdown';
    guardarModo(novo);
    modoAgora.current = novo;
    setModo(novo);
    setAa(false);
    remontar.current?.(true);
  };

  useEffect(() => {
    let vivo = true;
    let abriu = false;
    let pausa: ReturnType<typeof setTimeout> | null = null;
    let vigia: ReturnType<typeof setInterval> | null = null;
    let quadro = 0;
    const aoEstado = () => {
      if (quadro) return;
      quadro = requestAnimationFrame(() => {
        quadro = 0;
        if (vivo && editor.current) setSel(estadoDe(editor.current.view.state));
      });
    };
    const fecharVista = () => {
      // o Markdown grava o que falta ao sair (o que chegou de fora entra antes)
      editor.current?.destruir();
      editor.current = null;
      md.current?.destruir();
      md.current = null;
      if (quadro) cancelAnimationFrame(quadro);
      quadro = 0;
    };
    /** O editor montado: o painel Aa e o aviso; com `focar`, já se escreve nele. */
    const montado = (jeito: Jeito, focar: boolean) => {
      setJeito(jeito);
      setSel(editor.current ? estadoDe(editor.current.view.state) : null);
      if (focar) (editor.current?.view ?? md.current?.view)?.focus();
    };
    const nota = notas.nota(id);
    if (!nota || nota.apagada !== null) {
      setEstado('sumiu');
      return;
    }
    if (nota.trancada) {
      if (!notas.trancaAberta) {
        setEstado('fechada');
        return;
      }
      /** O documento de agora (o que os dois editores mostram) e o que falta gravar (cifrado inteiro, a cada pausa). */
      let atual: No | null = null;
      let pendente: No | null = null;
      const gravarTrancada = async () => {
        if (pendente === null) return;
        const conteudo = pendente;
        pendente = null;
        await notas.gravarTrancadaRica(id, conteudo).catch(() => {
          if (vivo) {
            fecharVista();
            setEstado('fechada');
          }
        });
      };
      const montar = (focar: boolean) => {
        fecharVista();
        if (!vivo || !pai.current || !atual) return;
        if (modoAgora.current === 'markdown') {
          md.current = criarEditorMarkdown({
            pai: pai.current,
            t,
            fonte: {
              ler: () => ricoParaMarkdown(atual!),
              gravar: (texto) => {
                atual = pendente = markdownParaRico(texto);
                void gravarTrancada();
              },
            },
          });
        } else {
          editor.current = criarEditorRico({
            pai: pai.current,
            t,
            inicial: atual,
            aoEstado,
            aoMudar: (daqui) => {
              if (!daqui || !editor.current) return;
              atual = pendente = editor.current.view.state.doc;
              if (pausa) clearTimeout(pausa);
              pausa = setTimeout(() => void gravarTrancada(), 600);
            },
          });
        }
        montado({ modo: 'trancada', maisNova: false }, focar);
      };
      void notas
        .lerTrancadaRica(id)
        .then((inicial) => {
          if (!vivo || !pai.current) return;
          atual = inicial;
          montar(false);
          remontar.current = montar;
          setEstado('pronta');
          // a tranca fechou sozinha (5 min sem usar): a nota some da tela
          vigia = setInterval(() => {
            if (!notas.trancaAberta && vivo) {
              fecharVista();
              setEstado('fechada');
            }
          }, 2000);
        })
        .catch((e: { codigo?: string }) => vivo && setEstado(e?.codigo === 'tranca-fechada' ? 'fechada' : 'erro'));
      return () => {
        vivo = false;
        remontar.current = null;
        if (pausa) clearTimeout(pausa);
        if (vigia) clearInterval(vigia);
        fecharVista();
        void gravarTrancada();
      };
    }
    let doc: Documento | null = null;
    const aoMudar = (daqui: boolean) => {
      if (!daqui) return;
      if (pausa) clearTimeout(pausa);
      pausa = setTimeout(() => notas.tocar(id), 700);
    };
    const montar = (focar: boolean) => {
      fecharVista();
      if (!vivo || !pai.current || !doc) return;
      const d = doc;
      const rica = notas.nota(id)?.formato === 2;
      if (modoAgora.current === 'markdown') {
        const j = modoDe({ doc: d, rica });
        md.current = criarEditorMarkdown({
          pai: pai.current,
          t,
          fonte: fonteDaNota(d, rica),
          ouvir: (f) => {
            d.y.on('update', f);
            return () => d.y.off('update', f);
          },
          somenteLeitura: j.modo === 'leitura',
          aoMudar,
        });
        montado(j, focar);
        return;
      }
      editor.current = criarEditorRico({ pai: pai.current, t, doc: d, rica, aoEstado, aoMudar });
      montado({ modo: editor.current.modo, maisNova: editor.current.maisNova }, focar);
    };
    void notas
      .abrirNota(id)
      .then((aberto) => {
        if (aberto.id !== id) {
          // a nota de antes virou uma nota rica nova (§11.4): a tela segue a nova
          void notas.fecharNota(aberto.id);
          if (vivo) seguir(c, id, aberto.id);
          return;
        }
        if (!vivo || !pai.current) {
          void notas.fecharNota(id);
          return;
        }
        doc = aberto;
        abriu = true;
        // a nota nova (o botão, o Alt+N): já se escreve nela
        montar(recemCriadas.has(id));
        remontar.current = montar;
        setEstado('pronta');
      })
      .catch(() => vivo && setEstado('erro'));
    return () => {
      vivo = false;
      remontar.current = null;
      if (pausa) clearTimeout(pausa);
      fecharVista();
      if (!abriu) return;
      const p = (async () => {
        await notas.fecharNota(id);
        if (recemCriadas.delete(id)) await notas.descartarSeVazia(id);
      })().catch(() => undefined);
      fechando.add(p);
      void p.finally(() => fechando.delete(p));
    };
  }, [id, vez]);

  // as ações desta nota para o app (a paleta do Writer); a função muda a cada desenho, então vai por uma referência
  const acaoDeVirar = useRef<(() => void) | null>(null);
  useEffect(() => {
    const aoNota = c.p.aoNota;
    if (!aoNota) return;
    aoNota({ id, virarIdeia: c.p.virarIdeia && !trancada ? () => acaoDeVirar.current?.() : null });
    return () => aoNota(null);
  }, [id, trancada]);

  // a nota saiu do caderno: se virou outra (convertida aqui ou em outro aparelho, trancada, destrancada), a tela segue a
  // nova; se foi para a lixeira ou saiu de vez, "sumiu"
  useEffect(() => {
    if (n && n.apagada === null) return;
    const para = notas.migradaPara(id);
    if (para) return seguir(c, id, para);
    if (estado !== 'sumiu' && estado !== 'abrindo') setEstado('sumiu');
  });

  const voltar = (
    <button type="button" class="ekf-icone nt-so-celular" title={t('notas.voltar')} aria-label={t('notas.voltar')} onClick={() => c.ir({ tela: 'lista' })}>
      <IconeVoltar />
    </button>
  );

  if (estado === 'sumiu' || !n) {
    return (
      <div class="nt-vazia">
        {voltar}
        <p>{t('notas.nota.sumiu')}</p>
      </div>
    );
  }

  const ed = estado === 'pronta' ? editor.current : null;
  const emMarkdown = estado === 'pronta' && md.current !== null;
  const podeFormatar = ed !== null && ed.modo !== 'leitura';

  const trancar = () =>
    c.comTranca(async () => {
      try {
        gravarAgora();
        const novo = await notas.trancarNota(id);
        recemCriadas.delete(id);
        await notas.fecharNota(novo);
        c.ir({ tela: 'nota', id: novo }, true);
        c.recado(t('notas.tranca.trancou'));
      } catch {
        c.recado(t('notas.erro.geral'));
      }
    });
  const destrancar = () =>
    c.pedir({
      tipo: 'confirmar',
      titulo: t('notas.tranca.destrancar'),
      texto: t('notas.tranca.destrancar.texto'),
      botao: t('notas.tranca.destrancar'),
      f: async () => {
        try {
          const novo = await notas.destrancarNota(id);
          c.ir({ tela: 'nota', id: novo }, true);
        } catch {
          c.recado(t('notas.erro.geral'));
        }
      },
    });
  /** O Markdown da nota aberta: o do editor (no Markdown, como a pessoa escreveu); a trancada que não abriu, o guardado. */
  const textoAgora = async () => (md.current ? md.current.texto() : editor.current ? ricoParaMarkdown(editor.current.view.state.doc) : trancada ? notas.lerTrancada(id) : '');
  const gravarAgora = () => {
    editor.current?.gravar();
    md.current?.gravar();
  };
  const exportar = (formato: 'ekfr' | 'md') => {
    const fazer = async () => {
      try {
        gravarAgora();
        const nome = nomeDeArquivo(n.titulo, formato, t('notas.sem-titulo'));
        if (formato === 'md') baixar(await textoAgora(), nome, MD);
        else baixar(await notas.exportar({ ids: [id], trancadas: trancada, titulo: n.titulo || t('notas.sem-titulo') }), nome, EKFR);
      } catch {
        c.recado(t('notas.erro.geral'));
      }
    };
    if (!trancada) return void fazer();
    c.pedir({ tipo: 'confirmar', titulo: t('notas.exportar.trancada'), texto: t('notas.exportar.trancada.texto'), botao: t('notas.exportar.trancada.botao'), f: () => c.comTranca(() => void fazer()) });
  };
  const virar = c.p.virarIdeia;
  const virarIdeia =
    virar && !trancada
      ? async () => {
          let pedido: ReturnType<typeof paraIdeia>;
          if (md.current) {
            md.current.gravar();
            pedido = paraIdeia(md.current.texto(), md.current.selecionado());
          } else {
            const st = editor.current?.view.state;
            if (!st) return;
            const { empty, from, to } = st.selection;
            pedido = paraIdeia(ricoParaMarkdown(st.doc), empty ? '' : markdownDoTrecho(st.doc.slice(from, to)));
          }
          if (!pedido.titulo && !pedido.texto) return c.recado(t('notas.ideia.vazia'));
          try {
            const ideia = await virar({ ...pedido, deNota: id });
            if (!ideia) return c.recado(t('notas.ideia.erro'));
            notas.marcarIdeia(id, ideia);
            c.recado(t('notas.ideia.virou'));
          } catch {
            c.recado(t('notas.ideia.erro'));
          }
        }
      : null;
  acaoDeVirar.current = virarIdeia ? () => void virarIdeia() : null;
  const paraLixeira = () => {
    notas.apagarNota(id);
    recemCriadas.delete(id);
    c.ir({ tela: 'lista' }, true);
    c.recado(t('notas.lixeira.foi'));
  };

  return (
    <article class={`nt-nota${n.cor ? ` nt-cor-${n.cor}` : ''}`} aria-label={n.titulo || t('notas.sem-titulo')}>
      <div class="nt-barra" role="toolbar" aria-label={t('notas.barra.rotulo')}>
        {voltar}
        {(ed || emMarkdown) && (
          <div class={ed && aa && podeFormatar ? 'nt-ferramentas nt-com-aa' : 'nt-ferramentas'}>
            <span class="nt-barra-grupo">
              {ed && (
                <>
                  <BotaoIcone rotulo={t('notas.barra.aa')} desligado={!podeFormatar} ligado={aa && podeFormatar} f={() => setAa(!aa)} teste="nota-aa">
                    <IconeAa />
                  </BotaoIcone>
                  <BotaoIcone rotulo={t('notas.barra.caixas')} desligado={!podeFormatar} ligado={sel?.caixa ?? false} f={() => void ed.rodar(caixas)} teste="nota-caixas">
                    <IconeCaixa />
                  </BotaoIcone>
                  {podeFormatar && sel?.naTabela ? (
                    <MenuDaTabela t={t} editor={ed} />
                  ) : (
                    <BotaoIcone rotulo={t('notas.barra.tabela')} desligado={!podeFormatar} f={() => void ed.rodar(inserirTabela)} teste="nota-tabela">
                      <IconeTabela />
                    </BotaoIcone>
                  )}
                </>
              )}
              {virarIdeia && (
                <BotaoIcone rotulo={t('notas.ideia.virar')} f={() => void virarIdeia()}>
                  <IconeLampada />
                </BotaoIcone>
              )}
              <BotaoIcone rotulo={t(emMarkdown ? 'notas.barra.formatado' : 'notas.barra.markdown')} f={trocarModo} teste="nota-modo">
                <IconeMarkdown />
              </BotaoIcone>
            </span>
            {ed && aa && podeFormatar && <PainelAa t={t} editor={ed} sel={sel} fechar={() => setAa(false)} />}
          </div>
        )}
        <span class="nt-barra-grupo nt-barra-fim">
          <button type="button" class="ekf-icone" aria-pressed={n.fixada} title={t(n.fixada ? 'notas.desafixar' : 'notas.fixar')} aria-label={t(n.fixada ? 'notas.desafixar' : 'notas.fixar')} onClick={() => notas.fixar(id, !n.fixada)}>
            <IconeAlfinete />
          </button>
          <Menu rotulo={t('notas.cor')} icone={<IconeCor />}>
            {(fechar) => (
              <>
                {CORES.map((cor: Cor) => (
                  <button key={cor} type="button" role="menuitemradio" aria-checked={n.cor === cor} onClick={() => (fechar(), notas.colorir(id, cor))}>
                    <span class={`nt-amostra nt-cor-${cor}`} /> {t(`notas.cor.${cor}`)}
                  </button>
                ))}
                <button type="button" role="menuitemradio" aria-checked={n.cor === null} onClick={() => (fechar(), notas.colorir(id, null))}>
                  <span class="nt-amostra" /> {t('notas.cor.nenhuma')}
                </button>
              </>
            )}
          </Menu>
          <Menu rotulo={t('notas.mover')} icone={<IconePasta />}>
            {(fechar) => (
              <>
                {notas.pastas().map((p) => (
                  <button key={p.id} type="button" role="menuitemradio" aria-checked={n.pasta === p.id} onClick={() => (fechar(), notas.moverNota(id, p.id))}>
                    {p.nome}
                  </button>
                ))}
                <button type="button" role="menuitemradio" aria-checked={n.pasta === null} onClick={() => (fechar(), notas.moverNota(id, null))}>
                  {t('notas.pasta.sem')}
                </button>
                <button type="button" role="menuitem" onClick={() => (fechar(), c.pedir({ tipo: 'pastas' }))}>
                  {t('notas.pastas.editar')}
                </button>
              </>
            )}
          </Menu>
          <Menu rotulo={t('notas.nota.menu')} icone={<IconeMais />}>
            {(fechar) => (
              <>
                {trancada ? (
                  <button type="button" role="menuitem" onClick={() => (fechar(), destrancar())}>
                    <IconeCadeadoAberto /> {t('notas.tranca.destrancar')}
                  </button>
                ) : (
                  <button type="button" role="menuitem" onClick={() => (fechar(), trancar())}>
                    <IconeCadeado /> {t('notas.tranca.trancar')}
                  </button>
                )}
                <button type="button" role="menuitem" onClick={() => (fechar(), exportar('ekfr'))}>
                  <IconeArquivo /> {t('notas.exportar.ekfr')}
                </button>
                <button type="button" role="menuitem" onClick={() => (fechar(), exportar('md'))}>
                  <IconeArquivo /> {t('notas.exportar.md')}
                </button>
                <button type="button" role="menuitem" onClick={() => (fechar(), paraLixeira())}>
                  <IconeLixeira /> {t('notas.lixeira.mandar')}
                </button>
              </>
            )}
          </Menu>
        </span>
      </div>
      <p class="nt-nota-info">
        <time>{horaCurta(n.mudou, c.idioma)}</time>
        {n.pasta && <span>{notas.pastas().find((p) => p.id === n.pasta)?.nome}</span>}
        {trancada && <span>{t('notas.trancada')}</span>}
        {emMarkdown && <span data-teste="nota-em-markdown">{t('notas.nota.em-markdown')}</span>}
        {n.copia && <span class="nt-copia">{t('notas.copia')}</span>}
        {n.ideia &&
          (c.p.linkDaIdeia ? (
            <a href={c.p.linkDaIdeia(n.ideia)} data-teste="nota-virou-ideia">
              {t('notas.nota.virou-ideia')}
            </a>
          ) : (
            <span>{t('notas.nota.virou-ideia')}</span>
          ))}
      </p>
      {n.copia && <p class="nt-nota-aviso">{t('notas.copia.dica')}</p>}
      {estado === 'pronta' && jeito?.maisNova && <p class="nt-nota-aviso">{t('notas.nota.mais-nova')}</p>}
      {estado === 'fechada' && (
        <div class="nt-trancada">
          <p>
            <IconeCadeado tamanho={36} />
          </p>
          <h2>{t('notas.tranca.fechada.titulo')}</h2>
          <FormDaSenha t={t} notas={notas} modo="abrir" aoPronto={() => setVez((x) => x + 1)} />
        </div>
      )}
      {estado === 'erro' && <p class="ekf-erro">{t('notas.erro.abrir')}</p>}
      <div ref={pai} class="nt-editor" hidden={estado !== 'pronta' && estado !== 'abrindo'} />
    </article>
  );
}

// ---------- as janelas ----------

function JanelaDasPastas({ c, fechar }: { c: Ctx; fechar: () => void }) {
  const { t, notas } = c;
  const pastas = notas.pastas();
  const contagem = useMemo(() => {
    const m = new Map<string, number>();
    for (const n of notas.notas()) if (n.pasta) m.set(n.pasta, (m.get(n.pasta) ?? 0) + 1);
    return m;
  }, [pastas.length, notas.notas().length]);
  return (
    <Janela titulo={t('notas.pastas')} t={t} fechar={fechar}>
      <form
        class="ekf-form nt-pasta-nova"
        onSubmit={(e) => {
          e.preventDefault();
          const f = e.currentTarget as HTMLFormElement;
          const campo = f.elements.namedItem('nome') as HTMLInputElement;
          if (notas.criarPasta(campo.value)) campo.value = '';
        }}
      >
        <label class="ekf-campo">
          {t('notas.pasta.nova')}
          <input name="nome" maxLength={100} required />
        </label>
        <div class="ekf-linha">
          <button type="submit" class="ekf-botao principal">
            {t('notas.pasta.criar')}
          </button>
        </div>
      </form>
      {pastas.length === 0 ? (
        <p class="nt-nada">{t('notas.pastas.nada')}</p>
      ) : (
        <ul class="nt-pastas">
          {pastas.map((p) => (
            <li key={p.id}>
              <label class="ekf-campo">
                <span class="nt-escondido">{t('notas.pasta.nome')}</span>
                <input value={p.nome} maxLength={100} onChange={(e) => notas.renomearPasta(p.id, (e.currentTarget as HTMLInputElement).value)} />
              </label>
              <small>{t('notas.pasta.contagem', { count: contagem.get(p.id) ?? 0 })}</small>
              <button
                type="button"
                class="ekf-botao"
                onClick={() =>
                  c.pedir({
                    tipo: 'confirmar',
                    titulo: t('notas.pasta.apagar'),
                    texto: t('notas.pasta.apagar.texto', { nome: p.nome }),
                    botao: t('notas.pasta.apagar'),
                    f: () => notas.apagarPasta(p.id),
                  })
                }
              >
                {t('notas.pasta.apagar')}
              </button>
            </li>
          ))}
        </ul>
      )}
    </Janela>
  );
}

function Confirmar({ c, p, fechar }: { c: Ctx; p: Extract<Pedido, { tipo: 'confirmar' }>; fechar: () => void }) {
  const [ocupado, setOcupado] = useState(false);
  return (
    <Janela titulo={p.titulo} t={c.t} fechar={fechar}>
      <p>{p.texto}</p>
      <div class="ekf-linha">
        <button
          type="button"
          class="ekf-botao principal"
          disabled={ocupado}
          onClick={async () => {
            // fecha antes: o `f` pode abrir outra janela (a senha antes de exportar a trancada)
            setOcupado(true);
            fechar();
            await p.f();
          }}
        >
          {p.botao}
        </button>
        <button type="button" class="ekf-botao" onClick={fechar}>
          {c.t('notas.cancelar')}
        </button>
      </div>
    </Janela>
  );
}
