// SPDX-License-Identifier: MPL-2.0

/**
 * AS TELAS DO NOTAS (X7-2; `docs/notas/PLANO.md` §2 e §10): três colunas como no Notas do iCloud (as pastas, a lista, a
 * nota; N4, FB-0072); numa janela média, as pastas dão lugar à lista; no celular, uma de cada vez, e as pastas primeiro. Sem endereço próprio: o app (ou, na X7-4, a janela do castelo) diz a `vista` e
 * recebe o `ir`. Todo texto vem do `t` (chaves `notas.*`).
 *
 * - **As pastas** (`Pastas.tsx`): "Todas as notas", cada pasta com a contagem, a lixeira e "Nova pasta".
 * - **As colunas se recolhem** no computador: a das pastas quando quiser, a da lista com uma nota aberta (fica só a nota). A
 *   escolha é lembrada neste aparelho.
 * - **A lista:** as fixadas primeiro (depois a que mudou por último), a cor de cada nota, a busca sem acento no texto
 *   inteiro, "Nota nova" (Alt+N), e o menu: a senha das trancadas, exportar e importar. A nota se arrasta para uma pasta.
 * - **A nota:** o editor rico (`rico.ts`, N2: ProseMirror no Yjs) com a barra (o painel Aa, `Aa.tsx`; as caixinhas; a
 *   tabela, ou o menu dela com o cursor dentro; no celular, logo acima do teclado) e os botões dela: fixar, a cor, a
 *   pasta, trancar e destrancar, exportar (`.ekfr` e `.md`; a trancada só com aviso) e a lixeira. A nota nova que ficou
 *   vazia some ao sair dela (P2). A nota de antes (Markdown) que vira rica ao abrir (§11.4) troca de id: a tela segue a
 *   nova (`migradaPara`), também quando outro aparelho a converte; a `copia` (§11.7b) mostra o aviso.
 * - **A lixeira e os conflitos** são as telas comuns (`Ciclo.tsx` do `packages/interface`, AP-4): as 48 h, restaurar, apagar
 *   de vez e esvaziar; a faixa no alto quando uma nota apagada espera resposta. Embaixo da lixeira, as notas que já
 *   estavam nela antes (os 30 dias).
 * - **No Writer (X7-3):** o app passa `virarIdeia` (o botão da lâmpada na nota: a nota inteira, ou só o trecho
 *   selecionado, vira uma ideia do Writer; a nota fica, com "virou ideia" e o link, P3), `linkDaIdeia`, `nova` (a cada
 *   número novo, uma nota nova: o Alt+N do Writer, o sentar do castelo na X7-4) e `aoNota` (as ações da nota aberta, para
 *   a paleta do Writer).
 */
import { FaixaDeConflitos, Lixeira as LixeiraDoCiclo } from '@ekfrase/interface/Ciclo.tsx';
import { Janela } from '@ekfrase/interface/Janela.tsx';
import { Menu } from '@ekfrase/interface/Menu.tsx';
import { IconeBaixar, IconeTroca } from '@ekfrase/interface/icones.tsx';
import type { T } from '@ekfrase/interface/tipos.ts';
import type { ComponentChildren } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { CORES, type Cor, type NotaNoCaderno, type NotasNoNucleo } from '../caderno.ts';
import { markdownParaRico, ricoParaMarkdown, type No } from '@ekfrase/rico';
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
  IconeColuna,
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
import { Pastas, TIPO_ARRASTADO } from './Pastas.tsx';
import { escreverRecolhidas, horaCurta, lerRecolhidas, nomeDeArquivo, paraIdeia, type Recolhidas, type Vista } from './puro.ts';
import { JanelaDaSenha, FormDaSenha, type ModoDaSenha } from './Tranca.tsx';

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
   * Numa janela estreita (X7-4: a janela do castelo): uma coluna sempre, como no celular (as pastas, a lista ou a nota, com a
   * seta de voltar), e a altura de quem a contém.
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

/** As colunas recolhidas, lembradas neste aparelho. */
const CHAVE_DAS_COLUNAS = 'ekfrase.notas.recolhidas';

function lerColunas(): Recolhidas {
  try {
    return lerRecolhidas(localStorage.getItem(CHAVE_DAS_COLUNAS));
  } catch {
    return { pastas: false, lista: false };
  }
}

function guardarColunas(r: Recolhidas): void {
  try {
    const s = escreverRecolhidas(r);
    if (s) localStorage.setItem(CHAVE_DAS_COLUNAS, s);
    else localStorage.removeItem(CHAVE_DAS_COLUNAS);
  } catch {
    // sem o armazenamento: vale só nesta tela
  }
}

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

type Pedido =
  /** Uma pasta nova para esta nota. */
  | { readonly tipo: 'pasta-nova'; readonly nota: string }
  | { readonly tipo: 'senha'; readonly modo: ModoDaSenha; readonly depois?: () => void }
  | { readonly tipo: 'confirmar'; readonly titulo: string; readonly texto: string; readonly botao: string; readonly f: () => void | Promise<void> };

interface Ctx {
  readonly t: T;
  readonly p: PropsDasNotas;
  readonly idioma: string;
  readonly notas: NotasNoNucleo;
  readonly ir: PropsDasNotas['ir'];
  readonly vista: Vista;
  /** A pasta da lista: um id, `todas` ou `sem` (a última escolhida, também com uma nota aberta). */
  readonly pasta: string;
  /** Recolhe ou mostra uma coluna. */
  readonly recolher: (qual: keyof Recolhidas, sim: boolean) => void;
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
  const relogio = useRef<ReturnType<typeof setTimeout> | null>(null);
  const raiz = useRef<HTMLDivElement>(null);
  const [colunas, setColunas] = useState<Recolhidas>(lerColunas);
  /** O botão que recebe o foco depois de recolher ou mostrar (o que foi usado some com a coluna). */
  const focarBotao = useRef<string | null>(null);
  useEffect(() => {
    const qual = focarBotao.current;
    focarBotao.current = null;
    if (qual) raiz.current?.querySelector<HTMLElement>(qual)?.focus();
  }, [colunas]);
  const recolher = (qual: keyof Recolhidas, sim: boolean) => {
    const novas = { ...colunas, [qual]: sim };
    guardarColunas(novas);
    focarBotao.current = `.nt-${sim ? 'mostrar' : 'recolher'}-${qual}`;
    setColunas(novas);
  };
  const escolhida = useRef('todas');
  if (p.vista.tela === 'lista') escolhida.current = p.vista.pasta ?? 'todas';
  // a pasta que saiu (aqui ou em outro aparelho): todas
  const pasta = escolhida.current === 'sem' || notas.pastas().some((x) => x.id === escolhida.current) ? escolhida.current : 'todas';
  /** Onde só cabe uma das duas: as pastas (o começo) ou a lista. */
  const lado = p.vista.tela === 'lista' && !p.vista.pasta ? 'pastas' : 'lista';

  // a coluna que tinha o foco sumiu (o celular, a janela estreita): ele vai para a que apareceu
  const primeira = useRef(true);
  useEffect(() => {
    if (primeira.current) {
      primeira.current = false;
      return;
    }
    const com = document.activeElement;
    if (p.vista.tela === 'nota' || (com && com !== document.body && com.getClientRects().length > 0)) return;
    raiz.current?.querySelector<HTMLElement>(lado === 'pastas' ? '.nt-pasta[tabindex="0"]' : '.nt-volta-pastas')?.focus();
  }, [p.vista.tela, lado]);

  const ctx: Ctx = {
    t,
    p,
    idioma: p.idioma,
    notas,
    ir: p.ir,
    vista: p.vista,
    pasta,
    recolher,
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

  const pastaDaNova = pasta === 'todas' || pasta === 'sem' ? null : pasta;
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

  const ciclos = [notas.ciclo];
  const comFaixa = Boolean(p.aviso) || notas.ciclo.perguntas().length > 0;

  return (
    <div ref={raiz} class={`nt-notas${p.estreita ? ' nt-estreita' : ''}${comFaixa ? ' nt-com-aviso' : ''}${colunas.pastas ? ' nt-sem-pastas' : ''}${colunas.lista && p.vista.tela === 'nota' ? ' nt-sem-lista' : ''}`} data-vista={p.vista.tela} data-lado={lado}>
      <div class="nt-faixa">
        {p.aviso}
        <FaixaDeConflitos t={t} idioma={p.idioma} ciclos={ciclos} indice={notas.indiceDoCiclo} eu={notas.pessoa} />
      </div>
      <div class="nt-col-pastas">
        <Pastas
          t={t}
          notas={notas}
          atual={p.vista.tela === 'lixeira' ? 'lixeira' : pasta}
          abrir={(qual) => p.ir(qual === 'lixeira' ? { tela: 'lixeira' } : { tela: 'lista', pasta: qual })}
          novaNota={() => void novaNota()}
          recolher={() => recolher('pastas', true)}
          tirar={(x) =>
            setPedido({
              tipo: 'confirmar',
              titulo: t('notas.pasta.tirar'),
              texto: t('notas.pasta.tirar.texto', { nome: x.nome }),
              botao: t('notas.pasta.tirar'),
              f: () => notas.apagarPasta(x.id),
            })
          }
          recado={ctx.recado}
        />
      </div>
      <div class="nt-lado">
        {p.vista.tela === 'lixeira' ? <Lixeira c={ctx} /> : <Lista c={ctx} novaNota={novaNota} pastaDaNova={pastaDaNova} />}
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
      {pedido?.tipo === 'pasta-nova' && <JanelaDaPastaNova c={ctx} nota={pedido.nota} fechar={() => setPedido(null)} />}
      {pedido?.tipo === 'senha' && <JanelaDaSenha t={t} notas={notas} modo={pedido.modo} fechar={() => setPedido(null)} aoPronto={() => (pedido.depois ? pedido.depois() : ctx.recado(t(`notas.tranca.${pedido.modo}.pronto`)))} />}
      {pedido?.tipo === 'confirmar' && <Confirmar c={ctx} p={pedido} fechar={() => setPedido(null)} />}
    </div>
  );
}

// ---------- a lista ----------

/** O caminho para as pastas quando elas não estão à vista: a seta (uma coluna de cada vez) ou o botão que as mostra (recolhidas). */
function VoltaAsPastas({ c }: { c: Ctx }) {
  return (
    <>
      <button type="button" class="ekf-icone nt-volta-pastas" title={c.t('notas.pastas.voltar')} aria-label={c.t('notas.pastas.voltar')} onClick={() => c.ir({ tela: 'lista' })} data-teste="volta-pastas">
        <IconeVoltar />
      </button>
      <button type="button" class="ekf-icone nt-mostrar-pastas" title={c.t('notas.pastas.mostrar')} aria-label={c.t('notas.pastas.mostrar')} onClick={() => c.recolher('pastas', false)} data-teste="mostrar-pastas">
        <IconePasta />
      </button>
    </>
  );
}

function Lista({ c, novaNota, pastaDaNova }: { c: Ctx; novaNota: () => Promise<void>; pastaDaNova: string | null }) {
  const { t, notas } = c;
  const [busca, setBusca] = useState('');
  const [achadas, setAchadas] = useState<NotaNoCaderno[] | null>(null);
  const escolher = useRef<HTMLInputElement>(null);
  const pastas = new Map(notas.pastas().map((p) => [p.id, p]));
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
  const lista = c.pasta === 'todas' ? base : base.filter((n) => n.pasta === pastaDaNova);
  const titulo = c.pasta === 'todas' ? t('notas.pasta.todas') : c.pasta === 'sem' ? t('notas.pasta.sem') : (pastas.get(c.pasta)?.nome ?? '');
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

  return (
    <section class="nt-lista" aria-label={t('notas.lista.rotulo')}>
      <div class="nt-lista-topo">
        <VoltaAsPastas c={c} />
        <h1 title={titulo}>{titulo}</h1>
        <button type="button" class="ekf-botao principal nt-nova" title={t('notas.nova.dica')} aria-label={t('notas.nova')} onClick={() => void novaNota()} data-teste="nota-nova">
          <IconeNotaNova />
        </button>
        <Menu rotulo={t('notas.menu')} icone={<IconeMais />}>
          {(fechar) => (
            <>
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
            </>
          )}
        </Menu>
        {c.vista.tela === 'nota' && (
          <button type="button" class="ekf-icone nt-recolher-lista" title={t('notas.lista.recolher')} aria-label={t('notas.lista.recolher')} onClick={() => c.recolher('lista', true)} data-teste="recolher-lista">
            <IconeColuna />
          </button>
        )}
        <input ref={escolher} type="file" hidden multiple accept=".ekfr,.md,.markdown,.txt,text/markdown,text/plain" onChange={importar} />
      </div>
      <label class="nt-busca">
        <span class="nt-escondido">{t('notas.busca.rotulo')}</span>
        <input type="search" value={busca} placeholder={t('notas.busca.dica')} onInput={(e) => setBusca((e.currentTarget as HTMLInputElement).value)} />
      </label>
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
                draggable
                onDragStart={(e) => {
                  if (!e.dataTransfer) return;
                  e.dataTransfer.clearData();
                  e.dataTransfer.setData(TIPO_ARRASTADO, n.id);
                  e.dataTransfer.effectAllowed = 'move';
                }}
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
                {c.pasta === 'todas' && n.pasta && pastas.has(n.pasta) && (
                  <span class={`nt-item-pasta${pastas.get(n.pasta)!.cor ? ` nt-cor-${pastas.get(n.pasta)!.cor}` : ''}`}>
                    <IconePasta tamanho={12} /> {pastas.get(n.pasta)!.nome}
                  </span>
                )}
              </a>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

// ---------- a lixeira ----------

function Lixeira({ c }: { c: Ctx }) {
  const { t, notas } = c;
  const deAntes = notas.lixeiraDeAntes();
  return (
    <div class="nt-lista nt-lixeira">
      <div class="nt-lista-topo">
        <VoltaAsPastas c={c} />
      </div>
      <LixeiraDoCiclo t={t} idioma={c.idioma} ciclos={[notas.ciclo]} indice={notas.indiceDoCiclo} classe="nt-lixeira-comum">
        {deAntes.length > 0 && (
          <>
            <p class="ekf-dica">{t('notas.lixeira.antes')}</p>
            <ul class="ekf-lista-chaves" data-teste="lixeira-de-antes">
              {deAntes.map(({ nota: n, dias }) => (
                <li key={n.id} class="ekf-aparelho">
                  <strong>{n.titulo || t('notas.sem-titulo')}</strong>
                  <small>{t('notas.lixeira.restam', { count: dias })}</small>
                  <span class="ekf-linha">
                    <button
                      type="button"
                      class="ekf-botao"
                      onClick={() =>
                        void notas
                          .restaurarNota(n.id)
                          .then(() => c.recado(t('notas.lixeira.restaurada')))
                          .catch(() => c.recado(t('notas.erro.geral')))
                      }
                    >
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
                          f: () => notas.removerDeVez(n.id).catch(() => c.recado(t('notas.erro.geral'))),
                        })
                      }
                    >
                      {t('notas.lixeira.de-vez')}
                    </button>
                  </span>
                </li>
              ))}
            </ul>
          </>
        )}
      </LixeiraDoCiclo>
    </div>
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
  /** Grava já o que falta da trancada (ela espera uma pausa): antes de destrancar e de apagar. */
  const gravarPendente = useRef<(() => Promise<void>) | null>(null);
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
      let gravacao: Promise<void> = Promise.resolve();
      const gravarTrancada = () => {
        if (pendente === null) return gravacao;
        const conteudo = pendente;
        pendente = null;
        gravacao = gravacao
          .then(() => notas.gravarTrancadaRica(id, conteudo))
          .catch(() => {
            if (vivo) {
              fecharVista();
              setEstado('fechada');
            }
          });
        return gravacao;
      };
      gravarPendente.current = gravarTrancada;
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
        gravarPendente.current = null;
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
    <>
      <button type="button" class="ekf-icone nt-so-celular" title={t('notas.voltar')} aria-label={t('notas.voltar')} onClick={() => c.ir({ tela: 'lista', pasta: c.pasta })}>
        <IconeVoltar />
      </button>
      <button type="button" class="ekf-icone nt-mostrar-lista" title={t('notas.lista.mostrar')} aria-label={t('notas.lista.mostrar')} onClick={() => c.recolher('lista', false)} data-teste="mostrar-lista">
        <IconeColuna />
      </button>
    </>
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
          gravarAgora();
          await gravarPendente.current?.();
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
  const paraLixeira = async () => {
    try {
      // o que foi digitado por último vai junto: depois do fim, a nota não muda mais
      gravarAgora();
      await gravarPendente.current?.();
      recemCriadas.delete(id);
      c.ir({ tela: 'lista', pasta: c.pasta }, true);
      await notas.apagarNota(id);
      c.recado(t('notas.lixeira.foi'));
    } catch {
      c.recado(t('notas.erro.geral'));
    }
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
                <button type="button" role="menuitem" onClick={() => (fechar(), c.pedir({ tipo: 'pasta-nova', nota: id }))}>
                  {t('notas.pasta.nova')}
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
                <button type="button" role="menuitem" onClick={() => (fechar(), void paraLixeira())}>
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

/** Uma pasta nova pelo menu da nota: ela nasce e a nota já vai para lá. */
function JanelaDaPastaNova({ c, nota, fechar }: { c: Ctx; nota: string; fechar: () => void }) {
  const { t, notas } = c;
  return (
    <Janela titulo={t('notas.pasta.nova')} t={t} fechar={fechar}>
      <form
        class="ekf-form"
        onSubmit={(e) => {
          e.preventDefault();
          const nome = ((e.currentTarget as HTMLFormElement).elements.namedItem('nome') as HTMLInputElement).value;
          const id = notas.criarPasta(nome);
          if (!id) return;
          notas.moverNota(nota, id);
          fechar();
          c.recado(t('notas.pasta.moveu', { nome: nome.trim() }));
        }}
      >
        <label class="ekf-campo">
          {t('notas.pasta.nome')}
          <input name="nome" maxLength={100} required />
        </label>
        <div class="ekf-linha">
          <button type="submit" class="ekf-botao principal">
            {t('notas.pasta.criar')}
          </button>
        </div>
      </form>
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
