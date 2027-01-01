// SPDX-License-Identifier: MPL-2.0

/**
 * O leitor da Biblioteca (o EPUB já preparado por scripts/biblioteca.ts: um capítulo por vez).
 *
 * - Para todo mundo: sumário, capítulo anterior/próximo (botões ou ← →), tamanho da letra, tema do
 *   leitor (claro, sépia, noturno; fica neste aparelho) e o MODO FOCO TOTAL (tela cheia, só o texto;
 *   Esc sai).
 * - Com o livro no INVENTÁRIO (conta Ekfrase): destacar trechos (4 cores), anotar, a lista das
 *   anotações com exportação (.md e .txt) e guardar onde parou (capítulo e quanto já foi), na nuvem.
 *   Sem o livro no inventário, a seleção mostra o convite para pôr o livro lá.
 */
import { Janela, RodapeEkfrase, acervo, chaves, irPara, noApp, ouvirDesde, ponte, useConta } from '@ekfrase/interface';
import { temaEfetivo } from '@ekfrase/nucleo';
import type { ComponentChildren } from 'preact';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks';
import { BotaoInventario, useCatalogo } from './App.tsx';
import { CORES, baixar, exportar, marcar, selecaoEm, type Anotacao, type Cor, type DadosLivro } from './anotacoes.ts';
import { fonteDesktop } from './fonte-acervo.ts';
import { lerItemDaPonte, semNucleo, UmaAbertura, type LeituraNoNucleo, type SemNucleo } from './leitura.ts';
import {
  CAMADAS,
  FORMATOS_DOWNLOAD,
  SERIES_DOWNLOAD,
  carregarContoMn,
  gravarPrefMn,
  lerPrefMn,
  renderizarContoComparado,
  renderizarContoPuro,
  type Camada,
  type ContoMn,
  type PreferenciasLeituraMn,
  type SerieDownload,
} from './mil-noites/dados.ts';
import { ligarLeituraNoNavegador, migrarNoNavegador } from './nucleo.ts';
import { t } from './textos.ts';

type Tema = 'claro' | 'sepia' | 'noturno';
interface Preferencias {
  tema: Tema;
  tamanho: number;
}
const CHAVE_PREF = 'biblioteca.leitor';
const CHAVE_INV = 'ekfrase.biblioteca.inv.';
const TEMAS: readonly Tema[] = ['claro', 'sepia', 'noturno'];

function lerInvLocal(contaId: number, livroId: string): boolean {
  try {
    return localStorage.getItem(`${CHAVE_INV}${contaId}.${livroId}`) === '1';
  } catch {
    return false;
  }
}

function gravarInvLocal(contaId: number, livroId: string, tem: boolean): void {
  try {
    const k = `${CHAVE_INV}${contaId}.${livroId}`;
    if (tem) localStorage.setItem(k, '1');
    else localStorage.removeItem(k);
  } catch {
    // sem armazenamento
  }
}

function lerPref(): Preferencias {
  try {
    const p = JSON.parse(localStorage.getItem(CHAVE_PREF) ?? 'null') as Partial<Preferencias> | null;
    return {
      tema: p?.tema && TEMAS.includes(p.tema) ? p.tema : temaEfetivo() === 'escuro' ? 'noturno' : 'claro',
      tamanho: typeof p?.tamanho === 'number' ? Math.min(170, Math.max(80, p.tamanho)) : 105,
    };
  } catch {
    return { tema: 'claro', tamanho: 105 };
  }
}

const pad = (n: number) => String(n).padStart(2, '0');
const NADA_SEM_NUCLEO: SemNucleo = { dados: null, soLer: false, gravar: () => false };
const ir = (tela: string) => irPara(noApp('biblioteca', tela));

interface Capitulo {
  n: number;
  titulo: string;
  html: string;
}
type Selecao = NonNullable<ReturnType<typeof selecaoEm>>;

export function Leitor({ id, capitulo }: { id: string; capitulo: number | null }) {
  const ehMn = id.startsWith('mn-');
  const livros = useCatalogo();
  const livro = livros?.find((l) => l.id === id) ?? (ehMn ? livros?.find((l) => l.id === 'as-mil-e-uma-noites') : undefined);
  const { conta, carregando } = useConta();
  const [sumario, setSumario] = useState<string[] | null>(null);
  const [cap, setCap] = useState<Capitulo | null>(null);
  const [contoMn, setContoMn] = useState<ContoMn | null>(null);
  const [prefMn, setPrefMn] = useState<PreferenciasLeituraMn>(lerPrefMn);
  const [baixarAberto, setBaixarAberto] = useState(false);
  const [serieBaixar, setSerieBaixar] = useState<SerieDownload>('semantica');
  const [erro, setErro] = useState(false);
  /** Dados do livro no inventário; null = fora do inventário (ou sem conta). */
  const [dados, setDados] = useState<DadosLivro | null>(null);
  const [pronto, setPronto] = useState(false);
  const [pref, setPref] = useState(lerPref);
  const [foco, setFoco] = useState(false);
  const [painel, setPainel] = useState<null | 'sumario' | 'notas'>(null);
  const [sel, setSel] = useState<Selecao | null>(null);
  const [editando, setEditando] = useState<Anotacao | null>(null);
  const [aviso, setAviso] = useState(true);
  const texto = useRef<HTMLDivElement>(null);
  const barra = useRef<HTMLDivElement>(null);
  const raiz = useRef<HTMLDivElement>(null);
  const restaurar = useRef<number | null>(null);
  const dadosRef = useRef<DadosLivro | null>(null);
  const leituraRef = useRef<LeituraNoNucleo | null>(null);
  /** Sem o núcleo (o cofre trancado): o que o caminho de antes pode gravar na ponte (com a marca, nada: RA-5/M1). */
  const semNucleoRef = useRef<SemNucleo>(NADA_SEM_NUCLEO);
  const [soLer, setSoLer] = useState(false);
  const timer = useRef(0);
  const [chavesDaqui, setChavesDaqui] = useState(chaves.marcaDasChavesDaqui);
  const total = sumario?.length ?? livro?.capitulos ?? 0;

  useEffect(() => ouvirDesde(chavesDaqui, chaves.marcaDasChavesDaqui, chaves.aoMudarChaves, () => setChavesDaqui(chaves.marcaDasChavesDaqui())), []);

  useEffect(() => {
    try {
      localStorage.setItem(CHAVE_PREF, JSON.stringify(pref));
    } catch {
      // sem armazenamento: vale até fechar
    }
  }, [pref]);

  useEffect(() => {
    setErro(false);
    setContoMn(null);
    if (ehMn) {
      void carregarContoMn(id.slice(3)).then((c) => {
        if (!c) setErro(true);
        else {
          setContoMn(c);
          setSumario([c.titulo_pt]);
        }
      });
      return;
    }
    void fetch(`${acervo.ACERVO}${id}/livro.json`)
      .then((r) => (r.ok ? (r.json() as Promise<{ sumario: string[] }>) : Promise.reject()))
      .then((l) => setSumario(l.sumario))
      .catch(() => setErro(true));
  }, [id, ehMn]);

  // está no inventário? (e, se está, liga o documento `leitura` cifrado no núcleo com migração silenciosa)
  useEffect(() => {
    if (carregando) return;
    let ativo = true;
    let desligarMudanca: (() => void) | null = null;
    let ligada: LeituraNoNucleo | null = null;
    // o `ler()` do começo e o do `aoMudarInventario` podem correr juntos: uma abertura só (RA-5/B3)
    const abertura = new UmaAbertura<LeituraNoNucleo>();

    const fecharLigada = () => {
      desligarMudanca?.();
      desligarMudanca = null;
      if (leituraRef.current === ligada) leituraRef.current = null;
      ligada = null;
      abertura.fechar();
    };

    const ler = async () => {
      semNucleoRef.current = NADA_SEM_NUCLEO;
      setSoLer(false);
      if (!conta) {
        fecharLigada();
        dadosRef.current = null;
        setDados(null);
        setPronto(true);
        return;
      }
      // Contos de As Mil e Uma Noites pertencem ao livro-mãe `as-mil-e-uma-noites` no inventário (além de terem `_` no
      // `book_id`, que a rota `inventario/item` da ponte não usa); cada conto mantém seu próprio documento Yjs `leitura`.
      const invId = ehMn ? 'as-mil-e-uma-noites' : id;
      const r = await ponte.dadosDoItem<unknown>('livros', invId);
      if (!ativo) return;
      if (r.ok) gravarInvLocal(conta.id, invId, true);
      else if (r.erro === 'fora' || r.erro === 'login') gravarInvLocal(conta.id, invId, false);

      const noInventario = r.ok || (r.erro === 'rede' && lerInvLocal(conta.id, invId));
      if (!noInventario) {
        fecharLigada();
        dadosRef.current = null;
        setDados(null);
        setPronto(true);
        return;
      }

      // `undefined` = a ponte não respondeu (sem internet) ou é conto de livro-app (sem migração da ponte): o núcleo não
      // marca "migrado" sem migrar (RA-5/S3); com a marca da migração no item, nada migra (RA-5/S2); o `adicionado_em` diz
      // se o livro saiu e voltou (RA-5/M3)
      const item = !ehMn && r.ok ? lerItemDaPonte(r.item.dados, r.item.adicionado_em) : undefined;
      const desdeConto = ehMn && r.ok ? r.item.adicionado_em : undefined;
      const aberta = ligada ?? (await abertura.abrir(async () => (await ligarLeituraNoNavegador(id, async () => item))?.leitura ?? null));
      // fechado enquanto abria (saiu do livro, ou o livro saiu do inventário): a abertura já fechou o que abriu
      if (!ativo || aberta === undefined) return;
      if (aberta && !ligada) {
        ligada = aberta;
        if (desdeConto) ligada.conferirDesde(desdeConto);
        leituraRef.current = ligada;
        const inicial = ligada.ler();
        dadosRef.current = inicial;
        setDados(inicial);
        desligarMudanca = ligada.aoMudar((novo) => {
          if (!ativo) return;
          const antes = dadosRef.current;
          dadosRef.current = novo;
          // só refaz o DOM do capítulo quando as anotações mudam (rolar não apaga seleção)
          if (!antes || JSON.stringify(antes.anotacoes) !== JSON.stringify(novo.anotacoes)) setDados(novo);
        });
        setPronto(true);
        return;
      } else if (aberta && ligada) {
        // aberto sem internet e a ponte agora respondeu: migra o que ficou para trás (RA-5/S3); ou a outra abertura que
        // correu junto já abriu: esta só confere com o item que viu
        if (item !== undefined && !item.marca && !ligada.jaMigrado()) await migrarNoNavegador(ligada, item);
        if (!ativo) return;
        if (item !== undefined) ligada.conferirDesde(item.adicionadoEm);
        else if (desdeConto) ligada.conferirDesde(desdeConto);
        const atual = ligada.ler();
        dadosRef.current = atual;
        setDados(atual);
        setPronto(true);
        return;
      }

      // fallback se as chaves ainda estiverem trancadas: com a marca da migração na ponte, só leitura (RA-5/M1)
      const sem = semNucleo(item, (d) => {
        if (!ehMn) void ponte.gravarDadosDoItem('livros', id, d);
      });
      semNucleoRef.current = sem;
      setSoLer(sem.soLer);
      setAviso(true);
      dadosRef.current = sem.dados;
      setDados(sem.dados);
      setPronto(true);
    };

    void ler();
    const pararInv = ponte.aoMudarInventario(() => void ler());
    return () => {
      ativo = false;
      pararInv();
      clearTimeout(timer.current);
      if (leituraRef.current && dadosRef.current) {
        leituraRef.current.definirPosicao(dadosRef.current.capitulo, dadosRef.current.fracao);
        void leituraRef.current.descarregar();
      }
      fecharLigada();
    };
  }, [conta?.id, carregando, id, chavesDaqui]);

  // sem capítulo no endereço: volta de onde parou (ou o primeiro)
  useEffect(() => {
    if (!pronto || capitulo !== null) return;
    // o ref tem o que já foi lido nesta visita (o estado só muda com as anotações)
    const d = dadosRef.current;
    if (d && d.fracao > 0) restaurar.current = d.fracao;
    irPara(noApp('biblioteca', `ler/${id}/${d?.capitulo ?? 1}`), { substituir: true });
  }, [pronto, capitulo]);

  useEffect(() => {
    if (capitulo === null) return;
    if (ehMn) {
      if (!contoMn) return;
      const rotulos: Record<Camada, string> = {
        semantica: t('mil-noites.camada.semantica'),
        poetica: t('mil-noites.camada.poetica'),
        arabe: t('mil-noites.camada.arabe'),
      };
      const html =
        prefMn.modo === 'comparar'
          ? renderizarContoComparado(contoMn, prefMn.esquerda, prefMn.direita, rotulos)
          : renderizarContoPuro(contoMn, prefMn.camada);
      setCap({ n: 1, titulo: contoMn.titulo_pt, html });
      setSel(null);
      return;
    }
    setCap(null);
    setSel(null);
    void fetch(`${acervo.ACERVO}${id}/${pad(capitulo)}.json`)
      .then((r) => (r.ok ? (r.json() as Promise<{ titulo: string; html: string }>) : Promise.reject()))
      .then((c) => setCap({ n: capitulo, ...c }))
      .catch(() => setErro(true));
  }, [id, capitulo, ehMn, contoMn, prefMn]);

  const atualizarPrefMn = (nova: PreferenciasLeituraMn) => {
    setPrefMn(nova);
    gravarPrefMn(nova);
  };

  /** Grava a posição no núcleo (ou na ponte se o cofre ainda estiver trancado e ninguém migrou) pouco depois da última mudança. */
  const gravarPosicao = (d: DadosLivro, ja = false) => {
    clearTimeout(timer.current);
    const f = () => {
      const l = leituraRef.current;
      if (l) {
        l.definirPosicao(d.capitulo, d.fracao);
        if (ja) void l.descarregar();
      } else {
        semNucleoRef.current.gravar(d);
      }
    };
    if (ja) f();
    else timer.current = window.setTimeout(f, 1500);
  };

  const notasDoCap = useMemo(() => dados?.anotacoes.filter((a) => a.capitulo === capitulo) ?? [], [dados, capitulo]);

  // o capítulo na tela, com os destaques; depois, volta para onde parou
  useLayoutEffect(() => {
    const el = texto.current;
    if (!el || !cap) return;
    el.innerHTML = cap.html;
    marcar(el, notasDoCap);
    if (restaurar.current !== null) {
      const f = restaurar.current;
      restaurar.current = null;
      requestAnimationFrame(() => scrollTo(0, f * (document.documentElement.scrollHeight - innerHeight)));
    }
  }, [cap, notasDoCap]);

  // a barra de progresso e onde parou
  useEffect(() => {
    if (!cap) return;
    let pedido = 0;
    const rolou = () => {
      cancelAnimationFrame(pedido);
      pedido = requestAnimationFrame(() => {
        const max = document.documentElement.scrollHeight - innerHeight;
        const f = max > 0 ? Math.min(1, scrollY / max) : 1;
        if (barra.current) barra.current.style.width = `${Math.round(f * 100)}%`;
        const d = dadosRef.current;
        if (d && (d.capitulo !== cap.n || Math.abs(d.fracao - f) > 0.01)) {
          dadosRef.current = { ...d, capitulo: cap.n, fracao: f };
          gravarPosicao(dadosRef.current);
        }
      });
    };
    rolou();
    addEventListener('scroll', rolou, { passive: true });
    const sair = () => dadosRef.current && gravarPosicao(dadosRef.current, true);
    // a posição que espera (RA-5/B2) vai também com a aba escondida (no celular, o `pagehide` pode não vir)
    const esconder = () => document.visibilityState === 'hidden' && sair();
    addEventListener('pagehide', sair);
    document.addEventListener('visibilitychange', esconder);
    return () => {
      removeEventListener('scroll', rolou);
      removeEventListener('pagehide', sair);
      document.removeEventListener('visibilitychange', esconder);
      cancelAnimationFrame(pedido);
    };
  }, [cap, dados !== null]);

  // a seleção de um trecho
  useEffect(() => {
    let espera = 0;
    const ver = () => {
      clearTimeout(espera);
      espera = window.setTimeout(() => setSel(texto.current ? selecaoEm(texto.current) : null), 180);
    };
    document.addEventListener('selectionchange', ver);
    return () => document.removeEventListener('selectionchange', ver);
  }, []);

  // foco total: tela cheia; Esc (ou sair da tela cheia) volta
  useEffect(() => {
    if (!foco) return;
    void raiz.current?.requestFullscreen?.().catch(() => undefined);
    const saiu = () => !document.fullscreenElement && setFoco(false);
    document.addEventListener('fullscreenchange', saiu);
    return () => {
      document.removeEventListener('fullscreenchange', saiu);
      if (document.fullscreenElement) void document.exitFullscreen().catch(() => undefined);
    };
  }, [foco]);

  // teclado: ← → trocam de capítulo; Esc sai do foco e fecha os painéis
  useEffect(() => {
    const tecla = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement | null)?.closest?.('input, textarea, select, [contenteditable]')) return;
      if (e.key === 'Escape') {
        setFoco(false);
        setPainel(null);
      } else if (e.key === 'ArrowRight' && capitulo !== null && capitulo < total && !e.altKey) ir(`ler/${id}/${capitulo + 1}`);
      else if (e.key === 'ArrowLeft' && capitulo !== null && capitulo > 1 && !e.altKey) ir(`ler/${id}/${capitulo - 1}`);
    };
    addEventListener('keydown', tecla);
    return () => removeEventListener('keydown', tecla);
  }, [capitulo, total]);

  const criar = (cor: Cor): Anotacao | null => {
    if (!dados || !sel || capitulo === null || soLer) return null;
    const a: Anotacao = {
      id: crypto.randomUUID(),
      capitulo,
      inicio: sel.inicio,
      fim: sel.fim,
      texto: sel.texto.slice(0, 1000),
      nota: '',
      cor,
      criada: new Date().toISOString(),
    };
    const atual = dadosRef.current ?? dados;
    const novo = { ...atual, anotacoes: [...atual.anotacoes, a] };
    dadosRef.current = novo;
    setDados(novo);
    if (leituraRef.current) leituraRef.current.salvarAnotacao(a);
    else gravarPosicao(novo, true);
    getSelection()?.removeAllRanges();
    setSel(null);
    return a;
  };

  /** Cliques no texto: as notas de rodapé (âncoras) e os destaques. */
  const clicou = (e: MouseEvent) => {
    const alvo = e.target as HTMLElement;
    const a = alvo.closest?.('a[href^="#"]');
    if (a) {
      e.preventDefault();
      const destino = texto.current?.querySelector(`[id="${CSS.escape(a.getAttribute('href')!.slice(1))}"]`);
      destino?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      return;
    }
    const m = alvo.closest?.('mark[data-anotacao]') as HTMLElement | null;
    if (m && dados && !soLer) setEditando(dados.anotacoes.find((x) => x.id === m.dataset['anotacao']) ?? null);
  };

  if (erro) {
    const noDesktop = fonteDesktop() !== null;
    const destinoFicha = ehMn ? 'livro/as-mil-e-uma-noites' : `livro/${id}`;
    return (
      <main class="conteudo pilha">
        <p class="erro">{t(noDesktop ? 'biblioteca.desktop.pedir_baixar' : 'biblioteca.nao_achado')}</p>
        <div class="acoes">
          {noDesktop && (
            <a class="botao principal" href={noApp('biblioteca', destinoFicha)}>
              {t('biblioteca.desktop.baixar_e_ler')}
            </a>
          )}
          <a class="botao" href={noApp('biblioteca')}>
            {t('biblioteca.voltar')}
          </a>
        </div>
      </main>
    );
  }

  const titulo = ehMn ? (contoMn?.titulo_pt ?? t('mil-noites.nome')) : (livro?.titulo ?? '');
  const linkVoltar = ehMn ? noApp('biblioteca', 'mil-e-uma-noites') : noApp('biblioteca', `livro/${id}`);
  const rotuloVoltar = ehMn ? t('mil-noites.leitor.voltar_hub') : t('biblioteca.leitor.voltar');
  const temDownloadsMn = Boolean(ehMn && contoMn?.downloads && Object.keys(contoMn.downloads).length > 0);
  return (
    <div ref={raiz} class={`leitor tema-${pref.tema}${foco ? ' foco' : ''}`} style={{ '--tamanho': `${pref.tamanho}%` }}>
      {!foco && (
        <header class="leitor-topo">
          <a class="botao pequeno" href={linkVoltar} title={rotuloVoltar} aria-label={rotuloVoltar}>
            ←
          </a>
          <div class="leitor-titulo">
            <strong>{titulo}</strong>
            <small>{ehMn ? (contoMn?.transliteracao_titulo ?? t('mil-noites.nome')) : (cap?.titulo ?? '')}</small>
          </div>
          <div class="leitor-botoes">
            {!ehMn && (
              <button type="button" class="botao pequeno" aria-pressed={painel === 'sumario'} onClick={() => setPainel(painel === 'sumario' ? null : 'sumario')}>
                {t('biblioteca.sumario')}
              </button>
            )}
            <button type="button" class="botao pequeno" aria-pressed={painel === 'notas'} onClick={() => setPainel(painel === 'notas' ? null : 'notas')}>
              {t('biblioteca.anotacoes')}
              {dados && dados.anotacoes.length > 0 && <small> {dados.anotacoes.length}</small>}
            </button>
            {temDownloadsMn && (
              <button type="button" class="botao pequeno" aria-pressed={baixarAberto} onClick={() => setBaixarAberto((v) => !v)}>
                {t('mil-noites.baixar.leitor')}
              </button>
            )}
            <button type="button" class="botao pequeno" title={t('biblioteca.leitor.menor')} aria-label={t('biblioteca.leitor.menor')} onClick={() => setPref({ ...pref, tamanho: Math.max(80, pref.tamanho - 10) })}>
              A−
            </button>
            <button type="button" class="botao pequeno" title={t('biblioteca.leitor.maior')} aria-label={t('biblioteca.leitor.maior')} onClick={() => setPref({ ...pref, tamanho: Math.min(170, pref.tamanho + 10) })}>
              A+
            </button>
            <button
              type="button"
              class="botao pequeno"
              title={t('biblioteca.leitor.tema', { tema: t(`biblioteca.leitor.tema.${TEMAS[(TEMAS.indexOf(pref.tema) + 1) % TEMAS.length]}`) })}
              onClick={() => setPref({ ...pref, tema: TEMAS[(TEMAS.indexOf(pref.tema) + 1) % TEMAS.length]! })}
            >
              {t(`biblioteca.leitor.tema.${pref.tema}`)}
            </button>
            <button type="button" class="botao pequeno principal" onClick={() => setFoco(true)}>
              {t('biblioteca.leitor.foco')}
            </button>
          </div>
          <div class="leitor-progresso" aria-hidden="true">
            <div ref={barra} />
          </div>
        </header>
      )}
      {!foco && ehMn && contoMn && (
        <div class="leitor-mn-barra">
          <div class="leitor-mn-grupo" role="group" aria-label={t('mil-noites.modo.puro')}>
            <button type="button" class="botao pequeno" aria-pressed={prefMn.modo === 'puro'} onClick={() => atualizarPrefMn({ ...prefMn, modo: 'puro' })}>
              {t('mil-noites.modo.puro')}
            </button>
            <button type="button" class="botao pequeno" aria-pressed={prefMn.modo === 'comparar'} onClick={() => atualizarPrefMn({ ...prefMn, modo: 'comparar' })}>
              {t('mil-noites.modo.comparar')}
            </button>
          </div>
          {prefMn.modo === 'puro' ? (
            <div class="leitor-mn-grupo" role="group" aria-label={t('mil-noites.camada.rotulo')}>
              {CAMADAS.map((c) => (
                <button key={c} type="button" class="botao pequeno" aria-pressed={prefMn.camada === c} onClick={() => atualizarPrefMn({ ...prefMn, camada: c })}>
                  {t(`mil-noites.camada.${c}`)}
                </button>
              ))}
            </div>
          ) : (
            <div class="leitor-mn-grupo">
              <label class="leitor-mn-sel">
                <span>{t('mil-noites.modo.esquerda')}</span>
                <select value={prefMn.esquerda} onChange={(e) => atualizarPrefMn({ ...prefMn, esquerda: e.currentTarget.value as Camada })}>
                  {CAMADAS.map((c) => (
                    <option key={c} value={c}>
                      {t(`mil-noites.camada.${c}`)}
                    </option>
                  ))}
                </select>
              </label>
              <label class="leitor-mn-sel">
                <span>{t('mil-noites.modo.direita')}</span>
                <select value={prefMn.direita} onChange={(e) => atualizarPrefMn({ ...prefMn, direita: e.currentTarget.value as Camada })}>
                  {CAMADAS.map((c) => (
                    <option key={c} value={c}>
                      {t(`mil-noites.camada.${c}`)}
                    </option>
                  ))}
                </select>
              </label>
            </div>
          )}
        </div>
      )}
      {!foco && baixarAberto && temDownloadsMn && contoMn?.downloads && (
        <div class="leitor-baixar-gaveta">
          <div class="leitor-mn-grupo" role="group" aria-label={t('mil-noites.baixar.serie')}>
            {SERIES_DOWNLOAD.filter((s) => contoMn.downloads?.[s]).map((s) => (
              <button key={s} type="button" class="botao pequeno" aria-pressed={serieBaixar === s} onClick={() => setSerieBaixar(s)}>
                {t(s === 'semantica' ? 'mil-noites.tomos.serie_semantica' : 'mil-noites.tomos.serie_poetica')}
              </button>
            ))}
          </div>
          <div class="leitor-mn-grupo">
            {FORMATOS_DOWNLOAD.filter((f) => contoMn.downloads?.[serieBaixar]?.[f]).map((f) => (
              <a key={f} class="botao pequeno" href={`${acervo.ACERVO}${contoMn.downloads![serieBaixar]![f]!}`} download={`${contoMn.slug}-${serieBaixar}.${f}`}>
                {t(`biblioteca.formato.${f}`)}
              </a>
            ))}
          </div>
        </div>
      )}
      {foco && (
        <button type="button" class="leitor-sair-foco" onClick={() => setFoco(false)}>
          {t('biblioteca.leitor.sair_foco')}
        </button>
      )}

      {!foco && pronto && soLer && aviso && (
        <div class="leitor-aviso" role="status">
          <p>{t('biblioteca.leitor.cofre')}</p>
          <button type="button" class="botao pequeno" onClick={() => setAviso(false)}>
            {t('biblioteca.fechar')}
          </button>
        </div>
      )}

      {!foco && pronto && !dados && aviso && (
        <div class="leitor-aviso">
          <p>{t(conta ? 'biblioteca.leitor.sem_guardar' : 'biblioteca.leitor.sem_conta')}</p>
          {livro && <BotaoInventario livro={livro} tem={false} />}
          <button type="button" class="botao pequeno" onClick={() => setAviso(false)}>
            {t('biblioteca.fechar')}
          </button>
        </div>
      )}

      <main class={`leitor-pagina${ehMn && prefMn.modo === 'comparar' ? ' comparar' : ''}`}>
        {!cap && <p class="carregando">{t('nucleo.carregando')}</p>}
        <div ref={texto} class="leitor-texto" lang={ehMn && prefMn.modo === 'puro' && prefMn.camada === 'arabe' ? 'ar' : (livro?.idioma ?? 'pt-BR')} onClick={clicou} />
        {cap && (
          <nav class="leitor-navegar" aria-label={t('biblioteca.leitor.navegar')}>
            {cap.n > 1 ? (
              <a class="botao" href={noApp('biblioteca', `ler/${id}/${cap.n - 1}`)}>
                {t('biblioteca.leitor.anterior')}
              </a>
            ) : (
              <span />
            )}
            <small>{t('biblioteca.leitor.de', { n: cap.n, total })}</small>
            {cap.n < total ? (
              <a class="botao principal" href={noApp('biblioteca', `ler/${id}/${cap.n + 1}`)}>
                {t('biblioteca.leitor.proximo')}
              </a>
            ) : (
              <a class="botao" href={linkVoltar}>
                {ehMn ? t('mil-noites.leitor.voltar_hub') : t('biblioteca.leitor.fim')}
              </a>
            )}
          </nav>
        )}
      </main>

      {sel && !editando && (
        <div class="leitor-selecao" style={{ top: `${Math.max(8, sel.caixa.top - 58)}px`, left: `${Math.min(Math.max(8, sel.caixa.left + sel.caixa.width / 2 - 150), innerWidth - 308)}px` }} onMouseDown={(e) => e.preventDefault()}>
          {dados && !soLer ? (
            <>
              {CORES.map((c) => (
                <button key={c} type="button" class={`cor cor-${c}`} title={t(`biblioteca.cor.${c}`)} aria-label={t('biblioteca.destacar', { cor: t(`biblioteca.cor.${c}`) })} onClick={() => criar(c)} />
              ))}
              <button
                type="button"
                class="botao pequeno principal"
                onClick={() => {
                  const a = criar('amarelo');
                  if (a) setEditando(a);
                }}
              >
                {t('biblioteca.anotar')}
              </button>
            </>
          ) : (
            <p>{t(soLer ? 'biblioteca.leitor.anotar_cofre' : 'biblioteca.leitor.anotar_pede')}</p>
          )}
        </div>
      )}

      {painel && !foco && (
        <aside class="leitor-painel" aria-label={t(painel === 'sumario' ? 'biblioteca.sumario' : 'biblioteca.anotacoes')}>
          <header>
            <h2>{t(painel === 'sumario' ? 'biblioteca.sumario' : 'biblioteca.anotacoes')}</h2>
            <button type="button" class="botao pequeno" onClick={() => setPainel(null)}>
              {t('biblioteca.fechar')}
            </button>
          </header>
          {painel === 'sumario' ? (
            <ol class="leitor-sumario">
              {(sumario ?? []).map((s, i) => (
                <li key={i} aria-current={i + 1 === capitulo ? 'page' : undefined}>
                  <a href={noApp('biblioteca', `ler/${id}/${i + 1}`)} onClick={() => setPainel(null)}>
                    {s}
                  </a>
                </li>
              ))}
            </ol>
          ) : (
            <Notas
              dados={dados}
              livro={livro ? { titulo: livro.titulo, autor: livro.autor } : { titulo, autor: '' }}
              sumario={sumario ?? []}
              id={id}
              irPara={(a) => {
                setPainel(null);
                if (a.capitulo !== capitulo) ir(`ler/${id}/${a.capitulo}`);
                setTimeout(() => texto.current?.querySelector(`mark[data-anotacao="${a.id}"]`)?.scrollIntoView({ block: 'center' }), 300);
              }}
              editar={setEditando}
              semInventario={livro ? <BotaoInventario livro={livro} tem={false} /> : null}
            />
          )}
        </aside>
      )}

      {editando && dados && !soLer && (
        <EditarNota
          a={editando}
          fechar={() => setEditando(null)}
          salvar={(novo) => {
            const atual = dadosRef.current ?? dados;
            const proximo = { ...atual, anotacoes: atual.anotacoes.map((x) => (x.id === novo.id ? novo : x)) };
            dadosRef.current = proximo;
            setDados(proximo);
            if (leituraRef.current) leituraRef.current.salvarAnotacao(novo);
            else gravarPosicao(proximo, true);
            setEditando(null);
          }}
          apagar={() => {
            const atual = dadosRef.current ?? dados;
            const proximo = { ...atual, anotacoes: atual.anotacoes.filter((x) => x.id !== editando.id) };
            dadosRef.current = proximo;
            setDados(proximo);
            if (leituraRef.current) leituraRef.current.apagarAnotacao(editando.id);
            else gravarPosicao(proximo, true);
            setEditando(null);
          }}
        />
      )}

      {!foco && <RodapeEkfrase t={t} />}
    </div>
  );
}

function Notas(p: {
  dados: DadosLivro | null;
  livro: { titulo: string; autor: string };
  sumario: readonly string[];
  id: string;
  irPara: (a: Anotacao) => void;
  editar: (a: Anotacao) => void;
  semInventario: ComponentChildren;
}) {
  if (!p.dados)
    return (
      <div class="pilha">
        <p>{t('biblioteca.leitor.anotar_pede')}</p>
        {p.semInventario}
      </div>
    );
  const lista = [...p.dados.anotacoes].sort((a, b) => a.capitulo - b.capitulo || a.inicio - b.inicio);
  const rotulos = { nota: t('biblioteca.nota'), exportado: t('biblioteca.exportado', { data: new Date().toLocaleDateString() }) };
  return (
    <>
      {lista.length === 0 ? (
        <p class="dica">{t('biblioteca.anotacoes.vazio')}</p>
      ) : (
        <>
          <div class="acoes">
            <button type="button" class="botao pequeno" onClick={() => baixar(exportar('md', p.livro, p.sumario, lista, rotulos), `${p.id}-anotacoes.md`)}>
              {t('biblioteca.exportar.md')}
            </button>
            <button type="button" class="botao pequeno" onClick={() => baixar(exportar('txt', p.livro, p.sumario, lista, rotulos), `${p.id}-anotacoes.txt`)}>
              {t('biblioteca.exportar.txt')}
            </button>
          </div>
          <ul class="leitor-notas">
            {lista.map((a) => (
              <li key={a.id} class={`cor-${a.cor}`}>
                <small>{p.sumario[a.capitulo - 1] ?? a.capitulo}</small>
                <blockquote>{a.texto}</blockquote>
                {a.nota && <p>{a.nota}</p>}
                <div class="acoes">
                  <button type="button" class="botao pequeno" onClick={() => p.irPara(a)}>
                    {t('biblioteca.ir')}
                  </button>
                  <button type="button" class="botao pequeno" onClick={() => p.editar(a)}>
                    {t('biblioteca.editar')}
                  </button>
                </div>
              </li>
            ))}
          </ul>
        </>
      )}
    </>
  );
}

function EditarNota({ a, fechar, salvar, apagar }: { a: Anotacao; fechar: () => void; salvar: (a: Anotacao) => void; apagar: () => void }) {
  const [nota, setNota] = useState(a.nota);
  const [cor, setCor] = useState<Cor>(a.cor);
  return (
    <Janela titulo={t('biblioteca.anotacao')} t={t} fechar={fechar}>
      <blockquote class={`leitor-citacao cor-${cor}`}>{a.texto}</blockquote>
      <label for="nota">{t('biblioteca.nota')}</label>
      <textarea id="nota" rows={5} maxLength={4000} value={nota} onInput={(e) => setNota(e.currentTarget.value)} />
      <div class="leitor-cores" role="group" aria-label={t('biblioteca.cor')}>
        {CORES.map((c) => (
          <button key={c} type="button" class={`cor cor-${c}`} aria-pressed={cor === c} title={t(`biblioteca.cor.${c}`)} aria-label={t(`biblioteca.cor.${c}`)} onClick={() => setCor(c)} />
        ))}
      </div>
      <div class="acoes">
        <button type="button" class="botao principal" onClick={() => salvar({ ...a, nota: nota.trim(), cor })}>
          {t('biblioteca.salvar')}
        </button>
        <button type="button" class="botao" onClick={apagar}>
          {t('biblioteca.apagar')}
        </button>
      </div>
    </Janela>
  );
}
