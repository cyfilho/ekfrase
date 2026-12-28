// SPDX-License-Identifier: MPL-2.0

/**
 * A Biblioteca do Ekfrase (DEC-P049). O hall é o próprio app: quem chega vê o acervo, sem conta.
 *
 * `/biblioteca/` a entrada (as formas de usar) · `/biblioteca/app` o acervo (busca, estantes pelas classes da CDD,
 * gêneros; com conta, os livros do inventário) · `/biblioteca/app/livro/<id>` a ficha (ler, pôr no inventário,
 * baixar em EPUB/PDF/DOCX/TXT/MD, sumário) · `/biblioteca/app/ler/<id>[/<capítulo>]` o leitor (Leitor.tsx) ·
 * `/biblioteca/app/mil-e-uma-noites[/<aba>]` e `/biblioteca/app/grimorio[/...]` os livros-app interativos dentro da
 * Biblioteca. Padrão dos endereços: docs/ENDERECOS.md.
 *
 * No Ekfrase Desktop (`fonteDesktop()`), o pacote chega sem nenhum livro baixado (só o catálogo leve). A pessoa pode
 * baixar um livro ou todos de uma vez; na primeira vez escolhe onde criar a pasta «Biblioteca Ekfrase» (arquivos sem
 * criptografia), e quando há atualização na nuvem escolhe quais livros atualizar e se substitui ou mantém a versão
 * antiga junto.
 *
 * Ler não pede conta; anotar e guardar onde parou pedem o livro no INVENTÁRIO (conta Ekfrase).
 */
import { AcoesTopo, EntradaApp, computadorDoEkfrase, FormConta, Janela, RodapeEkfrase, acervo, aoMudarEndereco, entradaPedida, irPara, jogo, limparEntradaPedida, noApp, ponte, telaNoApp, useConta, type Livro } from '@ekfrase/interface';
import { useCallback, useEffect, useMemo, useRef, useState } from 'preact/hooks';
import {
  fonteDesktop,
  formatarTamanho,
  type AndamentoDownloadDesktop,
  type EstadoBibliotecaDesktop,
  type FonteDeAcervo,
  type ModoAtualizacaoLivro,
} from './fonte-acervo.ts';
import { GrimorioApp } from './grimorio/GrimorioApp.tsx';
import logo from './img/logo-biblioteca.png';
import { Leitor } from './Leitor.tsx';
import { MilNoitesApp } from './mil-noites/MilNoitesApp.tsx';
import { t, tr } from './textos.ts';

type Rota =
  | { tipo: 'acervo' }
  | { tipo: 'livro'; id: string }
  | { tipo: 'ler'; id: string; capitulo: number | null }
  | { tipo: 'mil-noites'; sub: string | undefined }
  | { tipo: 'grimorio'; partes: string[] };

function rotaDoEndereco(): Rota {
  const segmentos = telaNoApp('biblioteca') ?? [];
  const h = segmentos.join('/');
  const mn = /^mil-e-uma-noites(?:\/([a-z0-9-]+))?$/.exec(h);
  if (mn) return { tipo: 'mil-noites', sub: mn[1] };
  if (segmentos[0] === 'grimorio') return { tipo: 'grimorio', partes: segmentos.slice(1) };
  const livro = /^livro\/([a-z0-9-]+)$/.exec(h);
  if (livro) return { tipo: 'livro', id: livro[1]! };
  const ler = /^ler\/([a-z0-9-]+)(?:\/(\d+))?$/.exec(h);
  if (ler) return { tipo: 'ler', id: ler[1]!, capitulo: ler[2] ? Number(ler[2]) : null };
  return { tipo: 'acervo' };
}

function useRota(): Rota {
  const [r, setR] = useState(rotaDoEndereco());
  useEffect(() => {
    const mudou = () => {
      setR(rotaDoEndereco());
      scrollTo(0, 0);
    };
    return aoMudarEndereco(mudou);
  }, []);
  return r;
}

export const nomeGenero = (g: string) => {
  const k = `biblioteca.genero.${g}`;
  const v = t(k);
  return v === k ? g : v;
};

/** O nome de um código da CDD (classe ou subdivisão: `biblioteca.cdd.<código>`). */
export const nomeCdd = (c: string) => t(`biblioteca.cdd.${c}`);

/** O caminho dentro do app Biblioteca para abrir um livro-app ou o leitor de um livro comum. */
export function caminhoAbrirLivro(livro: Livro): string {
  if (livro.colecao === 'mil-e-uma-noites') return 'mil-e-uma-noites';
  if (livro.colecao === 'grimorio') return 'grimorio';
  return `ler/${livro.id}`;
}

// ---------- o acervo e o inventário, num lugar só ----------

const ouvintesCatalogo = new Set<() => void>();
function avisarCatalogoMudou(): void {
  acervo.invalidarCatalogo();
  for (const f of ouvintesCatalogo) f();
}

export function useCatalogo(): Livro[] | null {
  const [livros, setLivros] = useState<Livro[] | null>(null);
  useEffect(() => {
    let ativo = true;
    const carregar = () => {
      void acervo.carregarCatalogo().then((l) => {
        if (ativo) setLivros(l);
      });
    };
    carregar();
    ouvintesCatalogo.add(carregar);
    return () => {
      ativo = false;
      ouvintesCatalogo.delete(carregar);
    };
  }, []);
  return livros;
}

/** Os livros do inventário de quem entrou (ids), sempre atuais. Sem conta: null. */
export function useInventario(): Set<string> | null {
  const { conta } = useConta();
  const [ids, setIds] = useState<Set<string> | null>(null);
  useEffect(() => {
    if (!conta) {
      setIds(null);
      return;
    }
    const ler = () =>
      void ponte.listarInventario().then((r) => {
        if (r.ok) setIds(new Set(r.itens.filter((i) => i.secao === 'livros').map((i) => i.item)));
      });
    ler();
    return ponte.aoMudarInventario(ler);
  }, [conta?.id]);
  return ids;
}

// ---------- gerenciador offline no Ekfrase Desktop ----------

interface ControleDesktop {
  readonly fonte: FonteDeAcervo;
  readonly estado: EstadoBibliotecaDesktop | null;
  readonly sincronizando: boolean;
  readonly baixando: boolean;
  readonly andamento: AndamentoDownloadDesktop | null;
  readonly erro: string;
  readonly modalAtualizar: boolean;
  setModalAtualizar: (v: boolean) => void;
  sincronizar: () => Promise<void>;
  trocarPasta: () => Promise<void>;
  baixar: (ids: readonly string[], modo?: ModoAtualizacaoLivro, abrirDepois?: string) => Promise<void>;
  abrirPasta: (id?: string) => Promise<void>;
  baixado: (id: string) => boolean;
}

function useBibliotecaDesktop(): { controle: ControleDesktop | null; pedirPasta: { ids: readonly string[]; abrirDepois?: string } | null; cancelarPasta: () => void; confirmarPasta: () => Promise<void> } {
  const fonte = useMemo(() => fonteDesktop(), []);
  const [estado, setEstado] = useState<EstadoBibliotecaDesktop | null>(null);
  const [sincronizando, setSincronizando] = useState(false);
  const [baixando, setBaixando] = useState(false);
  const [andamento, setAndamento] = useState<AndamentoDownloadDesktop | null>(null);
  const [erro, setErro] = useState('');
  const [modalAtualizar, setModalAtualizar] = useState(false);
  const [pedirPasta, setPedirPasta] = useState<{ ids: readonly string[]; abrirDepois?: string } | null>(null);

  useEffect(() => {
    if (!fonte) return;
    let ativo = true;
    void fonte.estadoLocal().then((e) => {
      if (ativo) setEstado(e);
    });
    const pararAndar = fonte.aoAndar((a) => {
      if (!ativo) return;
      setAndamento(a.fase === 'baixando' ? a : null);
    });
    // consulta a nuvem silenciosamente ao abrir no Desktop para atualizar o catálogo e avisar se há livros atualizados
    setSincronizando(true);
    void fonte
      .sincronizarCatalogo()
      .then((r) => {
        if (!ativo) return;
        if (r.ok && r.estado) {
          setEstado(r.estado);
          avisarCatalogoMudou();
        }
      })
      .finally(() => {
        if (ativo) setSincronizando(false);
      });
    return () => {
      ativo = false;
      pararAndar();
    };
  }, [fonte]);

  const executarDownload = useCallback(
    async (ids: readonly string[], modo?: ModoAtualizacaoLivro, abrirDepois?: string) => {
      if (!fonte || ids.length === 0) return;
      setErro('');
      setBaixando(true);
      try {
        const r = await fonte.baixarLivros(ids, modo);
        if (r.estado) setEstado(r.estado);
        if (r.ok) {
          avisarCatalogoMudou();
          if (abrirDepois) irPara(noApp('biblioteca', abrirDepois));
        } else {
          setErro(t('biblioteca.desktop.erro.download', { detalhe: r.erro ?? '' }));
        }
      } finally {
        setBaixando(false);
        setAndamento(null);
      }
    },
    [fonte],
  );

  const baixar = useCallback(
    async (ids: readonly string[], modo?: ModoAtualizacaoLivro, abrirDepois?: string) => {
      if (!fonte || ids.length === 0) return;
      const atual = estado ?? (await fonte.estadoLocal());
      if (!atual.pasta) {
        setPedirPasta({ ids, ...(abrirDepois ? { abrirDepois } : {}) });
        return;
      }
      await executarDownload(ids, modo, abrirDepois);
    },
    [fonte, estado, executarDownload],
  );

  const confirmarPasta = useCallback(async () => {
    if (!fonte || !pedirPasta) return;
    const pendente = pedirPasta;
    const r = await fonte.escolherPasta();
    if (!r.ok || !r.pasta) return;
    if (r.estado) setEstado(r.estado);
    setPedirPasta(null);
    await executarDownload(pendente.ids, undefined, pendente.abrirDepois);
  }, [fonte, pedirPasta, executarDownload]);

  const sincronizar = useCallback(async () => {
    if (!fonte) return;
    setErro('');
    setSincronizando(true);
    try {
      const r = await fonte.sincronizarCatalogo();
      if (r.ok && r.estado) {
        setEstado(r.estado);
        avisarCatalogoMudou();
      } else {
        setErro(t('biblioteca.desktop.erro.sem_rede'));
      }
    } finally {
      setSincronizando(false);
    }
  }, [fonte]);

  const trocarPasta = useCallback(async () => {
    if (!fonte) return;
    const r = await fonte.escolherPasta();
    if (r.ok && r.estado) {
      setEstado(r.estado);
      avisarCatalogoMudou();
    }
  }, [fonte]);

  const abrirPasta = useCallback(
    async (id?: string) => {
      if (!fonte) return;
      await fonte.abrirPasta(id);
    },
    [fonte],
  );

  const baixadosSet = useMemo(() => new Set((estado?.baixados ?? []).map((b) => b.id)), [estado]);

  const controle: ControleDesktop | null = fonte
    ? {
        fonte,
        estado,
        sincronizando,
        baixando,
        andamento,
        erro,
        modalAtualizar,
        setModalAtualizar,
        sincronizar,
        trocarPasta,
        baixar,
        abrirPasta,
        baixado: (id: string) => baixadosSet.has(id),
      }
    : null;

  return { controle, pedirPasta, cancelarPasta: () => setPedirPasta(null), confirmarPasta };
}

// ---------- a casca ----------

export function App() {
  const rota = useRota();
  const [, setV] = useState(0);
  useEffect(() => tr.aoTrocar(() => setV((n) => n + 1)), []);
  const livros = useCatalogo();
  const inventario = useInventario();
  const desktop = useBibliotecaDesktop();
  // ekfrase.com/biblioteca cai na tela inicial (as formas de usar); a Biblioteca é livre, então "Abrir" serve a todos
  const [entrada, setEntrada] = useState(() => entradaPedida());
  if (entrada && rota.tipo === 'acervo') {
    return (
      <EntradaApp
        t={t}
        tr={tr}
        app="biblioteca"
        logo={logo}
        nome={t('biblioteca.nome')}
        descricao={t('biblioteca.lema')}
        podeCriar={false}
        arquivos={false}
        computador={computadorDoEkfrase()}
        aoEntrar={() => undefined}
        aoAbrir={() => (limparEntradaPedida(), setEntrada(false))}
      />
    );
  }

  if (rota.tipo === 'ler') return <Leitor id={rota.id} capitulo={rota.capitulo} />;

  const livroMn = livros?.find((l) => l.id === 'as-mil-e-uma-noites') ?? null;
  const livroGrim = livros?.find((l) => l.id === 'grimorio-ekfrase') ?? null;

  const precisaBaixarColecao = (livro: Livro | null): boolean => Boolean(desktop.controle && livro && !desktop.controle.baixado(livro.id));

  let miolo;
  if (rota.tipo === 'livro') {
    miolo = <Ficha id={rota.id} desktop={desktop.controle} />;
  } else if (rota.tipo === 'mil-noites') {
    miolo = precisaBaixarColecao(livroMn) && livroMn && desktop.controle ? (
      <TelaBaixarLivroDesktop livro={livroMn} desktop={desktop.controle} destino="mil-e-uma-noites" />
    ) : (
      <MilNoitesApp sub={rota.sub} livroBiblioteca={livroMn} noInventario={Boolean(livroMn && inventario?.has(livroMn.id))} />
    );
  } else if (rota.tipo === 'grimorio') {
    miolo = precisaBaixarColecao(livroGrim) && livroGrim && desktop.controle ? (
      <TelaBaixarLivroDesktop livro={livroGrim} desktop={desktop.controle} destino="grimorio" />
    ) : (
      <GrimorioApp partes={rota.partes} livroBiblioteca={livroGrim} noInventario={Boolean(livroGrim && inventario?.has(livroGrim.id))} />
    );
  } else {
    miolo = <Acervo desktop={desktop.controle} />;
  }

  return (
    <div class="casca">
      <header class="topo">
        <a class="marca" href={noApp('biblioteca')}>
          <img src={logo} width={48} height={48} alt="" />
          <span>{t('biblioteca.nome')}</span>
        </a>
        <AcoesTopo t={t} tr={tr} app="biblioteca" passeio={jogo.sala('biblioteca')} entrar />
      </header>
      <main class="conteudo bib">{miolo}</main>
      <RodapeEkfrase t={t} />

      {desktop.pedirPasta && (
        <Janela titulo={t('biblioteca.desktop.primeira_pasta.titulo')} t={t} fechar={desktop.cancelarPasta}>
          <p>{t('biblioteca.desktop.primeira_pasta.texto')}</p>
          <div class="acoes">
            <button type="button" class="botao principal" onClick={() => void desktop.confirmarPasta()}>
              {t('biblioteca.desktop.primeira_pasta.escolher')}
            </button>
            <button type="button" class="botao" onClick={desktop.cancelarPasta}>
              {t('biblioteca.fechar')}
            </button>
          </div>
        </Janela>
      )}

      {desktop.controle?.modalAtualizar && desktop.controle.estado && desktop.controle.estado.atualizacoes.length > 0 && (
        <JanelaAtualizacoes desktop={desktop.controle} fechar={() => desktop.controle?.setModalAtualizar(false)} />
      )}
    </div>
  );
}

// ---------- capa ----------

export function Capa({ livro, largura }: { livro: Livro; largura: number }) {
  const tela = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const desenhar = () => tela.current && acervo.desenharCapa(tela.current, livro, largura);
    desenhar();
    void document.fonts?.ready.then(desenhar);
  }, [livro.id, largura]);
  return <canvas ref={tela} class="capa" role="img" aria-label={t('biblioteca.capa', { titulo: livro.titulo })} />;
}

// ---------- modais e barras do Ekfrase Desktop ----------

function PainelDesktop({ desktop, livros }: { desktop: ControleDesktop; livros: readonly Livro[] }) {
  const estado = desktop.estado;
  const baixadosCount = estado?.baixados.length ?? 0;
  const restantes = livros.filter((l) => !desktop.baixado(l.id));
  const atualizacoes = estado?.atualizacoes ?? [];

  return (
    <section class="bib-desktop-barra painel" aria-label={t('biblioteca.desktop.barra.titulo')}>
      <div class="bib-desktop-topo">
        <div>
          <h2>{t('biblioteca.desktop.barra.titulo')}</h2>
          <p class="dica">
            {estado?.pasta
              ? t('biblioteca.desktop.barra.com_pasta', { baixados: baixadosCount, total: livros.length, pasta: estado.pasta })
              : t('biblioteca.desktop.barra.sem_pasta')}
          </p>
        </div>
        <div class="acoes">
          <button type="button" class="botao pequeno" disabled={desktop.sincronizando || desktop.baixando} onClick={() => void desktop.sincronizar()}>
            {t(desktop.sincronizando ? 'biblioteca.desktop.sincronizando' : 'biblioteca.desktop.sincronizar')}
          </button>
          {restantes.length > 0 && (
            <button
              type="button"
              class="botao pequeno principal"
              disabled={desktop.baixando}
              onClick={() => void desktop.baixar(restantes.map((l) => l.id))}
            >
              {baixadosCount === 0
                ? t('biblioteca.desktop.baixar_todos', { count: restantes.length })
                : t('biblioteca.desktop.baixar_restantes', { count: restantes.length })}
            </button>
          )}
          {estado?.pasta && (
            <>
              <button type="button" class="botao pequeno" onClick={() => void desktop.abrirPasta()}>
                {t('biblioteca.desktop.abrir_pasta_geral')}
              </button>
              <button type="button" class="botao pequeno" disabled={desktop.baixando} onClick={() => void desktop.trocarPasta()}>
                {t('biblioteca.desktop.trocar_pasta')}
              </button>
            </>
          )}
        </div>
      </div>

      {desktop.baixando && desktop.andamento && (
        <p class="bib-desktop-andamento" role="status">
          <strong>{desktop.andamento.titulo}</strong> · {t('biblioteca.desktop.baixando', { feitos: desktop.andamento.feitos, total: desktop.andamento.total })}
        </p>
      )}

      {atualizacoes.length > 0 && (
        <div class="bib-desktop-atualizacoes" role="status">
          <p>{t('biblioteca.desktop.atualizacoes.aviso', { count: atualizacoes.length })}</p>
          <button type="button" class="botao pequeno principal" disabled={desktop.baixando} onClick={() => desktop.setModalAtualizar(true)}>
            {t('biblioteca.desktop.atualizacoes.abrir', { count: atualizacoes.length })}
          </button>
        </div>
      )}

      {desktop.erro && <p class="erro">{desktop.erro}</p>}
    </section>
  );
}

function JanelaAtualizacoes({ desktop, fechar }: { desktop: ControleDesktop; fechar: () => void }) {
  const lista = desktop.estado?.atualizacoes ?? [];
  const [selecionados, setSelecionados] = useState<string[]>(() => lista.map((a) => a.id));
  const [modo, setModo] = useState<ModoAtualizacaoLivro>('substituir');

  const todosMarcados = selecionados.length === lista.length && lista.length > 0;
  const alternar = (id: string) => {
    setSelecionados((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]));
  };

  const confirmar = async () => {
    if (selecionados.length === 0) return;
    fechar();
    await desktop.baixar(selecionados, modo);
  };

  return (
    <Janela titulo={t('biblioteca.desktop.atualizacoes.titulo')} t={t} fechar={fechar}>
      <p>{t('biblioteca.desktop.atualizacoes.texto')}</p>
      <div class="acoes">
        <button
          type="button"
          class="botao pequeno"
          onClick={() => setSelecionados(todosMarcados ? [] : lista.map((a) => a.id))}
        >
          {t(todosMarcados ? 'biblioteca.desktop.atualizacoes.desmarcar_todos' : 'biblioteca.desktop.atualizacoes.marcar_todos')}
        </button>
      </div>
      <ul class="bib-desktop-modal-lista">
        {lista.map((a) => (
          <li key={a.id}>
            <label>
              <input type="checkbox" checked={selecionados.includes(a.id)} onChange={() => alternar(a.id)} />
              <span>
                <strong>{a.titulo}</strong> <small>({formatarTamanho(a.tamanhoTotal)})</small>
              </span>
            </label>
          </li>
        ))}
      </ul>
      <fieldset class="bib-desktop-modo">
        <legend>{t('biblioteca.desktop.atualizacoes.modo_rotulo')}</legend>
        <label>
          <input type="radio" name="modo-atualizacao" value="substituir" checked={modo === 'substituir'} onChange={() => setModo('substituir')} />
          <span>{t('biblioteca.desktop.atualizacoes.substituir')}</span>
        </label>
        <label>
          <input type="radio" name="modo-atualizacao" value="manter-antiga" checked={modo === 'manter-antiga'} onChange={() => setModo('manter-antiga')} />
          <span>{t('biblioteca.desktop.atualizacoes.manter')}</span>
        </label>
      </fieldset>
      <div class="acoes">
        <button type="button" class="botao principal" disabled={selecionados.length === 0 || desktop.baixando} onClick={() => void confirmar()}>
          {t('biblioteca.desktop.atualizacoes.confirmar', { count: selecionados.length })}
        </button>
        <button type="button" class="botao" onClick={fechar}>
          {t('biblioteca.fechar')}
        </button>
      </div>
    </Janela>
  );
}

function TelaBaixarLivroDesktop({ livro, desktop, destino }: { livro: Livro; desktop: ControleDesktop; destino: string }) {
  return (
    <section class="bib-ficha painel">
      <a class="voltar" href={noApp('biblioteca')}>
        {t('biblioteca.voltar')}
      </a>
      <div class="bib-ficha-topo">
        <Capa livro={livro} largura={160} />
        <div class="bib-ficha-dados">
          <h1>{livro.titulo}</h1>
          {livro.subtitulo && <p class="subtitulo">{livro.subtitulo}</p>}
          <p>{t('biblioteca.desktop.pedir_baixar')}</p>
          {desktop.baixando && desktop.andamento && (
            <p class="dica" role="status">
              {t('biblioteca.desktop.baixando', { feitos: desktop.andamento.feitos, total: desktop.andamento.total })}
            </p>
          )}
          {desktop.erro && <p class="erro">{desktop.erro}</p>}
          <div class="acoes">
            <button type="button" class="botao principal" disabled={desktop.baixando} onClick={() => void desktop.baixar([livro.id], undefined, destino)}>
              {t('biblioteca.desktop.baixar_e_ler')} ({formatarTamanho(livro.tamanhoTotal)})
            </button>
            <a class="botao" href={noApp('biblioteca')}>
              {t('biblioteca.voltar')}
            </a>
          </div>
        </div>
      </div>
    </section>
  );
}

// ---------- o acervo (o hall) ----------

function Acervo({ desktop }: { desktop: ControleDesktop | null }) {
  const livros = useCatalogo();
  const inventario = useInventario();
  const [termo, setTermo] = useState('');
  // a estante = uma classe da CDD (DEC-P058): só aparecem as classes que têm livros
  const [classe, setClasse] = useState<string | null>(null);
  const [genero, setGenero] = useState<string | null>(null);
  const daClasse = (l: Livro) => !classe || acervo.classeDe(l.cdd) === classe;

  const achados = useMemo(() => {
    let l = acervo.buscar(livros ?? [], termo, nomeGenero, nomeCdd);
    l = l.filter(daClasse);
    if (genero) l = l.filter((x) => x.generos.includes(genero));
    return l;
  }, [livros, termo, classe, genero]);
  const generos = useMemo(
    () => [...new Set((livros ?? []).filter(daClasse).flatMap((l) => l.generos))].sort((a, b) => nomeGenero(a).localeCompare(nomeGenero(b))),
    [livros, classe],
  );
  const classes = useMemo(() => acervo.classesComLivros(livros ?? []), [livros]);
  const meus = (livros ?? []).filter((l) => inventario?.has(l.id));

  return (
    <>
      <section class="bib-hall">
        <h1>{t('biblioteca.titulo')}</h1>
        <p class="lema">{t('biblioteca.lema')}</p>
        <form class="bib-busca" role="search" onSubmit={(e) => e.preventDefault()}>
          <label for="busca" class="so-leitor">
            {t('biblioteca.buscar')}
          </label>
          <input id="busca" type="search" value={termo} placeholder={t('biblioteca.buscar.exemplo')} onInput={(e) => setTermo(e.currentTarget.value)} />
        </form>
      </section>

      {desktop && livros && <PainelDesktop desktop={desktop} livros={livros} />}

      {meus.length > 0 && (
        <section class="bib-secao">
          <h2>{t('biblioteca.inventario.titulo')}</h2>
          <ul class="bib-livros">
            {meus.map((l) => (
              <CartaoLivro key={l.id} livro={l} desktop={desktop} continuar />
            ))}
          </ul>
        </section>
      )}

      <section class="bib-secao">
        <h2>{t('biblioteca.estantes')}</h2>
        <div class="bib-chips" role="group" aria-label={t('biblioteca.estantes')}>
          <button type="button" class="chip" aria-pressed={classe === null} onClick={() => (setClasse(null), setGenero(null))}>
            {t('biblioteca.todas')}
          </button>
          {classes.map((c) => {
            const n = (livros ?? []).filter((l) => acervo.classeDe(l.cdd) === c).length;
            return (
              <button key={c} type="button" class="chip" aria-pressed={classe === c} onClick={() => (setClasse(classe === c ? null : c), setGenero(null))}>
                <span class="cdd-num">{c}</span> {t(`biblioteca.cdd.${c}`)} <small>{n}</small>
              </button>
            );
          })}
        </div>
        {generos.length > 0 && (
          <div class="bib-chips generos" role="group" aria-label={t('biblioteca.generos')}>
            {generos.map((g) => (
              <button key={g} type="button" class="chip pequeno" aria-pressed={genero === g} onClick={() => setGenero(genero === g ? null : g)}>
                {nomeGenero(g)}
              </button>
            ))}
          </div>
        )}
        {livros === null ? (
          <p class="carregando">{t('nucleo.carregando')}</p>
        ) : achados.length ? (
          <ul class="bib-livros">
            {achados.map((l) => (
              <CartaoLivro key={l.id} livro={l} desktop={desktop} />
            ))}
          </ul>
        ) : (
          <p class="dica">{t(termo ? 'biblioteca.nada' : 'biblioteca.estante_vazia')}</p>
        )}
      </section>

      <section class="bib-sobre painel">
        <h2>{t('biblioteca.sobre.titulo')}</h2>
        <p>{t('biblioteca.sobre.texto')}</p>
        <p>{t('biblioteca.sobre.cdd')}</p>
      </section>
    </>
  );
}

function CartaoLivro({ livro, desktop, continuar }: { livro: Livro; desktop: ControleDesktop | null; continuar?: boolean }) {
  const destino = livro.colecao ? caminhoAbrirLivro(livro) : continuar ? `ler/${livro.id}` : `livro/${livro.id}`;
  const estaBaixado = desktop ? desktop.baixado(livro.id) : false;

  return (
    <li class="bib-cartao">
      <a href={noApp('biblioteca', destino)}>
        <Capa livro={livro} largura={120} />
        {livro.colecao && <span class="bib-colecao-selo">{t('biblioteca.colecao.selo')}</span>}
        <strong>{livro.titulo}</strong>
        <small>{livro.autor}</small>
        {continuar && <span class="botao pequeno principal">{t(livro.colecao ? 'biblioteca.colecao.abrir' : 'biblioteca.continuar')}</span>}
      </a>
      {desktop && (
        <div class="bib-cartao-acoes">
          {estaBaixado ? (
            <button type="button" class="botao pequeno" onClick={() => void desktop.abrirPasta(livro.id)}>
              {t('biblioteca.desktop.abrir_pasta_livro')}
            </button>
          ) : (
            <button type="button" class="botao pequeno" disabled={desktop.baixando} onClick={() => void desktop.baixar([livro.id])}>
              {t('biblioteca.desktop.baixar_livro', { tamanho: formatarTamanho(livro.tamanhoTotal) })}
            </button>
          )}
        </div>
      )}
    </li>
  );
}

// ---------- a ficha de um livro ----------

/** Pôr no inventário (pede conta: sem ela, abre o entrar/criar conta e põe logo depois). */
export function BotaoInventario({ livro, tem }: { livro: Livro; tem: boolean }) {
  const { conta } = useConta();
  const [pedindoConta, setPedindoConta] = useState(false);
  const [ocupado, setOcupado] = useState(false);
  const [erro, setErro] = useState('');
  const por = async () => {
    setOcupado(true);
    const r = await ponte.porNoInventario('livros', livro.id);
    setOcupado(false);
    setErro(r.ok ? '' : t('nucleo.erro.servidor'));
  };
  if (tem)
    return (
      <button
        type="button"
        class="botao"
        disabled={ocupado}
        onClick={async () => {
          if (!confirm(t('biblioteca.inventario.tirar.confirmar', { titulo: livro.titulo }))) return;
          setOcupado(true);
          await ponte.tirarDoInventario('livros', livro.id);
          setOcupado(false);
        }}
      >
        {t('biblioteca.inventario.tirar')}
      </button>
    );
  return (
    <>
      <button type="button" class="botao" disabled={ocupado} onClick={() => (conta ? void por() : setPedindoConta(true))}>
        {t('biblioteca.inventario.por')}
      </button>
      {erro && <p class="erro">{erro}</p>}
      {pedindoConta && (
        <Janela titulo={t('biblioteca.inventario.por')} t={t} fechar={() => setPedindoConta(false)}>
          <p>{t('biblioteca.inventario.pede_conta')}</p>
          <FormConta
            t={t}
            app="biblioteca"
            idioma={tr.idioma()}
            podeCriar
            aoEntrar={() => {
              setPedindoConta(false);
              void por();
            }}
          />
        </Janela>
      )}
    </>
  );
}

function Ficha({ id, desktop }: { id: string; desktop: ControleDesktop | null }) {
  const livros = useCatalogo();
  const inventario = useInventario();
  const [sumario, setSumario] = useState<string[] | null>(null);
  const [leitores, setLeitores] = useState<number | null>(null);
  const l = livros?.find((x) => x.id === id);
  const estaBaixado = desktop ? desktop.baixado(id) : true;

  useEffect(() => {
    if (l?.colecao) {
      setSumario([]);
    } else if (!desktop || estaBaixado) {
      void fetch(`${acervo.ACERVO}${id}/livro.json`)
        .then((r) => (r.ok ? (r.json() as Promise<{ sumario: string[] }>) : { sumario: [] }))
        .then((dado) => setSumario(dado.sumario))
        .catch(() => setSumario([]));
    } else {
      setSumario([]);
    }
    void ponte.contagemInventario('livros').then((r) => r.ok && setLeitores(r.contagem[id] ?? 0));
  }, [id, l?.colecao, desktop !== null, estaBaixado]);

  if (livros === null) return <p class="carregando">{t('nucleo.carregando')}</p>;
  if (!l)
    return (
      <section class="pilha">
        <p class="erro">{t('biblioteca.nao_achado')}</p>
        <a href={noApp('biblioteca')}>{t('biblioteca.voltar')}</a>
      </section>
    );
  const tem = Boolean(inventario?.has(l.id));
  const destinoAbrir = caminhoAbrirLivro(l);
  const formatosDisponiveis = acervo.FORMATOS.filter((f) => l.arquivos[f]);

  return (
    <article class="bib-ficha">
      <a class="voltar" href={noApp('biblioteca')}>
        {t('biblioteca.voltar')}
      </a>
      <div class="bib-ficha-topo">
        <Capa livro={l} largura={180} />
        <div class="bib-ficha-dados">
          <h1>{l.titulo}</h1>
          {l.subtitulo && <p class="subtitulo">{l.subtitulo}</p>}
          <p class="autor">
            {l.autor}
            {l.ano ? ` (${l.ano < 0 ? t('biblioteca.ano.ac', { ano: String(-l.ano) }) : l.ano})` : ''}
          </p>
          {l.traducao && <p class="dica">{t('biblioteca.traducao', { nome: l.traducao })}</p>}
          <ul class="etiquetas">
            <li class="cdd">
              {t('biblioteca.cdd', { numero: l.cdd })} · {nomeCdd(acervo.classeDe(l.cdd))}
            </li>
            {l.generos.map((g) => (
              <li key={g}>{nomeGenero(g)}</li>
            ))}
          </ul>
          <p class="dica">
            {t('biblioteca.cdd.caminho', {
              caminho: acervo
                .caminhoCdd(l.cdd)
                .map((c) => `${c} ${nomeCdd(c)}`)
                .join(' › '),
            })}
          </p>
          <p>{l.descricao}</p>
          <p class="dica">
            {t('biblioteca.tamanho', { capitulos: l.capitulos, paginas: Math.max(1, Math.round(l.palavras / 250)) })}
            {leitores !== null && leitores > 0 && ` · ${t('biblioteca.leitores', { count: leitores })}`}
          </p>
          <div class="acoes">
            {desktop && !estaBaixado ? (
              <>
                <button type="button" class="botao principal" disabled={desktop.baixando} onClick={() => void desktop.baixar([l.id], undefined, destinoAbrir)}>
                  {t('biblioteca.desktop.baixar_e_ler')} ({formatarTamanho(l.tamanhoTotal)})
                </button>
                <button type="button" class="botao" disabled={desktop.baixando} onClick={() => void desktop.baixar([l.id])}>
                  {t('biblioteca.desktop.baixar_livro', { tamanho: formatarTamanho(l.tamanhoTotal) })}
                </button>
              </>
            ) : (
              <a class="botao principal" href={noApp('biblioteca', destinoAbrir)}>
                {l.colecao ? t('biblioteca.colecao.abrir') : t(tem ? 'biblioteca.continuar' : 'biblioteca.ler')}
              </a>
            )}
            <BotaoInventario livro={l} tem={tem} />
            {desktop && estaBaixado && (
              <button type="button" class="botao" onClick={() => void desktop.abrirPasta(l.id)}>
                {t('biblioteca.desktop.abrir_pasta_livro')}
              </button>
            )}
          </div>
          {desktop && estaBaixado && <p class="bib-baixado-selo">{t('biblioteca.desktop.baixado')}</p>}
          {desktop && !estaBaixado && <p class="dica">{t('biblioteca.desktop.pedir_baixar')}</p>}
          {!tem && <p class="dica">{t('biblioteca.inventario.por_que')}</p>}
          {formatosDisponiveis.length > 0 && (
            <>
              <h2>{t('biblioteca.baixar')}</h2>
              <div class="acoes bib-baixar">
                {desktop ? (
                  estaBaixado ? (
                    formatosDisponiveis.map((f) => (
                      <button key={f} type="button" class="botao pequeno" onClick={() => void desktop.fonte.abrirArquivo(l.id, f)}>
                        {t('biblioteca.desktop.abrir_arquivo', { formato: t(`biblioteca.formato.${f}`) })}
                      </button>
                    ))
                  ) : (
                    <button type="button" class="botao pequeno" disabled={desktop.baixando} onClick={() => void desktop.baixar([l.id])}>
                      {t('biblioteca.desktop.baixar_livro', { tamanho: formatarTamanho(l.tamanhoTotal) })}
                    </button>
                  )
                ) : (
                  formatosDisponiveis.map((f) => (
                    <a key={f} class="botao pequeno" href={`${acervo.ACERVO}${l.arquivos[f]}`} download={`${l.titulo}.${f}`}>
                      {t(`biblioteca.formato.${f}`)}
                    </a>
                  ))
                )}
              </div>
            </>
          )}
          <p class="dica">{t('biblioteca.licenca', { licenca: l.licenca, editora: l.editora ?? 'Ekfrase', ano: l.ano_traducao != null ? String(l.ano_traducao) : '' })}</p>
        </div>
      </div>
      {sumario && sumario.length > 0 && (
        <section class="bib-sumario">
          <h2>{t('biblioteca.sumario')}</h2>
          <ol>
            {sumario.map((s, i) => (
              <li key={i}>
                <a href={noApp('biblioteca', `ler/${l.id}/${i + 1}`)}>{s}</a>
              </li>
            ))}
          </ol>
        </section>
      )}
    </article>
  );
}
