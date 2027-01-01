// SPDX-License-Identifier: MPL-2.0

/**
 * Aplicativo subordinado (livro-app) do Grimório Ekfrase dentro da Biblioteca do Ekfrase
 * (`/biblioteca/app/grimorio[/...]`).
 *
 * - Aparece como um livro na estante da Biblioteca e abre dentro da própria casca da Biblioteca.
 * - Coleção 100% concluída (63 obras históricas, 10 volumes A5): sem faixa de progresso.
 * - Aba de download direto dos 10 volumes consolidados em EPUB, PDF, DOCX, TXT e MD.
 * - Livro das Sombras ligado à conta Ekfrase via núcleo Yjs (`SombrasNoNucleo` + `CicloDoEspaco`),
 *   com suporte offline completo (com e sem conta), lixeira de 48 h (`Lixeira`) e resolução de conflitos (`FaixaDeConflitos`).
 */
import { ACEITA } from '@ekfrase/arquivo';
import { acervo, chaves, FaixaDeConflitos, irPara, Janela, Lixeira, noApp, ouvirDesde, useConta, type Livro } from '@ekfrase/interface';
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { BotaoInventario } from '../App.tsx';
import { t, tr } from '../textos.ts';
import { CapaGrimorio } from './CapaGrimorio.tsx';
import {
  ACERVO_BASE,
  aoMudarAcervo,
  baixarArquivo,
  carregarCatalogo,
  carregarObra,
  carregarVolumes,
  chaveCaderno,
  gerarMarkdownObra,
  importarAtualizacaoAcervo,
  restaurarAcervoEmbutido,
  type EstadoAcervo,
  type ModoMarkdown,
  type ObraCompleta,
  type VolumeGrimorio,
} from './dados.ts';
import { EditorSombras } from './EditorSombras.tsx';
import { lerRitualColado, limparReferenciasFase } from './formatadorRitual.ts';
import { chaveSelecao, type SelecaoImpressao } from './impressao.ts';
import { LeitorFeitico } from './LeitorFeitico.tsx';
import { LeitorSombras } from './LeitorSombras.tsx';
import { ModalImpressao } from './ModalImpressao.tsx';
import { DivisoriaArcana, EmblemaTripliceLua, IconeArcano } from './Ornamentos.tsx';
import { FEITICOS_POR_PAGINA, Paginacao } from './Paginacao.tsx';
import {
  criarFeiticoVazio,
  duplicarDoGrimorio,
  duplicarProprio,
  exportarLivroSombrasEkfr,
  lerLivroSombrasEkfr,
  type FeiticoPessoal,
  type FeiticoSalvo,
  type LivroSombras,
} from './sombras.ts';
import { ligarSombrasNoNavegador, type OndeSombras, type SombrasNoNucleo } from './sombras-nucleo.ts';

type SubRota =
  | { readonly tipo: 'hall' }
  | { readonly tipo: 'obra'; readonly slug: string }
  | { readonly tipo: 'lexico'; readonly slug: string }
  | { readonly tipo: 'feitico'; readonly slug: string; readonly id: string }
  | { readonly tipo: 'sombras-ver'; readonly id: string }
  | { readonly tipo: 'sombras-editar'; readonly id: string }
  | { readonly tipo: 'sombras-novo' };

type AbaHall = 'obras' | 'volumes' | 'enciclopedia' | 'sombras' | 'atualizar';

function subRotaDe(partes: readonly string[]): SubRota {
  if (partes[0] === 'obra' && partes[1]) return { tipo: 'obra', slug: partes[1] };
  if (partes[0] === 'lexico' && partes[1]) return { tipo: 'lexico', slug: partes[1] };
  if (partes[0] === 'feitico' && partes[1] && partes[2]) return { tipo: 'feitico', slug: partes[1], id: decodeURIComponent(partes[2]) };
  if (partes[0] === 'sombras' && partes[1]) return { tipo: 'sombras-ver', id: decodeURIComponent(partes[1]) };
  if (partes[0] === 'sombras-editar' && partes[1]) return { tipo: 'sombras-editar', id: decodeURIComponent(partes[1]) };
  if (partes[0] === 'sombras-novo') return { tipo: 'sombras-novo' };
  return { tipo: 'hall' };
}

function useAcervo(): EstadoAcervo | null {
  const [estado, setEstado] = useState<EstadoAcervo | null>(null);
  useEffect(() => {
    let ativo = true;
    const recarregar = () => {
      void carregarCatalogo()
        .then((e) => {
          if (ativo) setEstado(e);
        })
        .catch(() => undefined);
    };
    recarregar();
    const parar = aoMudarAcervo(recarregar);
    return () => {
      ativo = false;
      parar();
    };
  }, []);
  return estado;
}

function formatarDataCurta(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString(tr.idioma() === 'en' ? 'en-US' : 'pt-BR', {
    year: 'numeric',
    month: 'short',
    day: '2-digit',
  });
}

function formatarNumero(n: number): string {
  return n.toLocaleString(tr.idioma() === 'en' ? 'en-US' : 'pt-BR');
}

const VAZIO: LivroSombras = { salvos: {}, proprios: [] };

export function GrimorioApp({
  partes,
  livroBiblioteca,
  noInventario,
}: {
  partes: readonly string[];
  livroBiblioteca: Livro | null;
  noInventario: boolean;
}) {
  const rota = useMemo(() => subRotaDe(partes), [partes.join('/')]);
  const acervoEstado = useAcervo();
  const [volumes, setVolumes] = useState<readonly VolumeGrimorio[]>([]);
  const { conta, carregando: carregandoConta } = useConta();
  const [chavesDaqui, setChavesDaqui] = useState(chaves.marcaDasChavesDaqui);

  const [sombrasNucleo, setSombrasNucleo] = useState<SombrasNoNucleo | null>(null);
  const [ondeSombras, setOndeSombras] = useState<OndeSombras>('sem-conta');
  const [livro, setLivro] = useState<LivroSombras>(VAZIO);
  const [lixeiraAberta, setLixeiraAberta] = useState(false);

  const [abaHall, setAbaHall] = useState<AbaHall>('obras');
  const [rascunhoNovo, setRascunhoNovo] = useState<FeiticoPessoal | null>(null);

  const [selecao, setSelecao] = useState<SelecaoImpressao[]>([]);
  const [modalImpressao, setModalImpressao] = useState<{
    readonly itens: readonly SelecaoImpressao[];
    readonly pdfDireto: boolean;
  } | null>(null);

  useEffect(() => ouvirDesde(chavesDaqui, chaves.marcaDasChavesDaqui, chaves.aoMudarChaves, () => setChavesDaqui(chaves.marcaDasChavesDaqui())), []);
  useEffect(() => void carregarVolumes().then(setVolumes), []);

  // Liga o Livro das Sombras ao núcleo Yjs (conta Ekfrase quando desbloqueada, ou offline sem conta)
  useEffect(() => {
    if (carregandoConta) return;
    let ativo = true;
    let aberta: SombrasNoNucleo | null = null;
    let pararMudanca: (() => void) | null = null;

    void ligarSombrasNoNavegador().then((res) => {
      if (!ativo) {
        void res.sombras.fechar();
        return;
      }
      aberta = res.sombras;
      setSombrasNucleo(res.sombras);
      setOndeSombras(res.onde);
      setLivro(res.sombras.ler());
      pararMudanca = res.sombras.aoMudar(() => {
        if (ativo && aberta) setLivro(aberta.ler());
      });
    });

    const sair = () => void aberta?.descarregar();
    const esconder = () => document.visibilityState === 'hidden' && sair();
    addEventListener('pagehide', sair);
    document.addEventListener('visibilitychange', esconder);

    return () => {
      ativo = false;
      removeEventListener('pagehide', sair);
      document.removeEventListener('visibilitychange', esconder);
      pararMudanca?.();
      setSombrasNucleo(null);
      if (aberta) void aberta.fechar();
    };
  }, [conta?.id, carregandoConta, chavesDaqui]);

  const chavesSelecionadas = useMemo(() => new Set(selecao.map(chaveSelecao)), [selecao]);

  const alternarSelecao = (item: SelecaoImpressao) => {
    const ch = chaveSelecao(item);
    setSelecao((prev) => (prev.some((x) => chaveSelecao(x) === ch) ? prev.filter((x) => chaveSelecao(x) !== ch) : [...prev, item]));
  };

  const adicionarVariosSelecao = (itens: readonly SelecaoImpressao[]) => {
    setSelecao((prev) => {
      const mapa = new Map<string, SelecaoImpressao>(prev.map((x) => [chaveSelecao(x), x]));
      for (const it of itens) mapa.set(chaveSelecao(it), it);
      return [...mapa.values()];
    });
  };

  const removerVariosSelecao = (chavesRemover: ReadonlySet<string>) => {
    setSelecao((prev) => prev.filter((x) => !chavesRemover.has(chaveSelecao(x))));
  };

  const abrirImpressao = (itens: readonly SelecaoImpressao[], pdfDireto = false) => {
    if (itens.length === 0) return;
    setModalImpressao({ itens, pdfDireto });
  };

  const atualizarItemSalvo = (
    obraSlug: string,
    obraTitulo: string,
    feiticoId: string,
    feiticoTitulo: string,
    favorito: boolean,
    nota: string,
  ) => {
    sombrasNucleo?.salvarFeiticoDoGrimorio({ obraSlug, obraTitulo, feiticoId, feiticoTitulo, favorito, nota });
  };

  const removerSalvo = (chave: string) => {
    sombrasNucleo?.removerSalvo(chave);
  };

  const salvarProprio = (registro: FeiticoPessoal, base?: FeiticoPessoal) => {
    void sombrasNucleo?.salvarProprio(registro, base);
  };

  const excluirProprio = (id: string) => {
    void sombrasNucleo?.apagarProprio(id);
    setSelecao((prev) => prev.filter((x) => !(x.tipo === 'proprio' && x.id === id)));
    setAbaHall('sombras');
    irPara(noApp('biblioteca', 'grimorio'));
  };

  const mesclarImportado = async (importado: LivroSombras) => {
    if (!sombrasNucleo) return;
    await sombrasNucleo.mesclarLivro(importado);
  };

  const iniciarNovoSombras = (base?: FeiticoPessoal) => {
    setRascunhoNovo(base ?? criarFeiticoVazio());
    irPara(noApp('biblioteca', 'grimorio/sombras-novo'));
  };

  const duplicarFeiticoDoGrimorio = (obra: ObraCompleta, feiticoId: string) => {
    const f = obra.feiticos.find((x) => x.id === feiticoId);
    if (!f) return;
    const notaExistente = livro.salvos[chaveCaderno(obra.obra.slug, f.id)]?.nota;
    const copia = duplicarDoGrimorio(obra, f, notaExistente);
    void sombrasNucleo?.salvarProprio(copia).then((salvo) => {
      irPara(noApp('biblioteca', `grimorio/sombras-editar/${encodeURIComponent(salvo.id)}`));
    });
  };

  const duplicarFeiticoProprio = (f: FeiticoPessoal) => {
    const copia = duplicarProprio(f, t('grimorio.sombras.sufixo_variacao'));
    void sombrasNucleo?.salvarProprio(copia).then((salvo) => {
      irPara(noApp('biblioteca', `grimorio/sombras-editar/${encodeURIComponent(salvo.id)}`));
    });
  };

  const categoriasSugeridas = useMemo(() => {
    const nomes = new Set<string>(acervoEstado?.catalogo.categorias.map((c) => c.nome) ?? []);
    for (const p of livro.proprios) if (p.categoria) nomes.add(p.categoria);
    return [...nomes].sort((a, b) => a.localeCompare(b));
  }, [acervoEstado, livro.proprios]);

  const quantosNaLixeira = sombrasNucleo?.quantosNaLixeira() ?? 0;

  return (
    <div class={selecao.length > 0 ? 'grim com-barra-selecao' : 'grim'}>
      <nav class="mn-migalha" aria-label={t('grimorio.voltar_biblioteca')}>
        <a href={noApp('biblioteca')}>← {t('grimorio.voltar_biblioteca')}</a>
        <span aria-hidden="true">›</span>
        <span class="grim-migalha-selo">{t('grimorio.colecao_especial')}</span>
        <strong>{t('grimorio.nome')}</strong>
      </nav>

      {sombrasNucleo && (
        <FaixaDeConflitos
          t={t}
          idioma={tr.idioma()}
          ciclos={[sombrasNucleo.ciclo]}
          indice={sombrasNucleo.indiceDoCiclo}
          eu={sombrasNucleo.pessoa}
        />
      )}

      {acervoEstado === null ? (
        <p class="carregando">{t('nucleo.carregando')}</p>
      ) : rota.tipo === 'hall' ? (
        <Hall
          estado={acervoEstado}
          volumes={volumes}
          livroBiblioteca={livroBiblioteca}
          noInventario={noInventario}
          aba={abaHall}
          aoMudarAba={setAbaHall}
          livro={livro}
          ondeSombras={ondeSombras}
          quantosNaLixeira={quantosNaLixeira}
          aoAbrirLixeira={() => setLixeiraAberta(true)}
          aoMesclarImportado={mesclarImportado}
          aoRemoverSalvo={removerSalvo}
          chavesSelecionadas={chavesSelecionadas}
          aoAlternarSelecao={alternarSelecao}
          aoSelecionarVarios={adicionarVariosSelecao}
          aoRemoverVarios={removerVariosSelecao}
          aoImprimir={abrirImpressao}
          aoNovoSombras={iniciarNovoSombras}
          aoDuplicarProprio={duplicarFeiticoProprio}
          aoDuplicarSalvo={async (salvo) => {
            const doc = await carregarObra(salvo.obraSlug);
            if (doc) duplicarFeiticoDoGrimorio(doc, salvo.feiticoId);
          }}
        />
      ) : rota.tipo === 'obra' ? (
        <FichaObra
          slug={rota.slug}
          chavesSelecionadas={chavesSelecionadas}
          aoAlternarSelecao={alternarSelecao}
          aoSelecionarVarios={adicionarVariosSelecao}
          aoRemoverVarios={removerVariosSelecao}
        />
      ) : rota.tipo === 'lexico' ? (
        <TelaLexico slug={rota.slug} />
      ) : rota.tipo === 'feitico' ? (
        <TelaFeitico
          slug={rota.slug}
          id={rota.id}
          livro={livro}
          chavesSelecionadas={chavesSelecionadas}
          aoSalvar={atualizarItemSalvo}
          aoDuplicarParaSombras={duplicarFeiticoDoGrimorio}
          aoAlternarSelecao={alternarSelecao}
          aoImprimir={abrirImpressao}
        />
      ) : rota.tipo === 'sombras-novo' ? (
        <EditorSombras
          inicial={rascunhoNovo ?? criarFeiticoVazio()}
          ehNovo={true}
          categoriasSugeridas={categoriasSugeridas}
          aoSalvar={salvarProprio}
          aoConcluir={(salvo) => {
            setRascunhoNovo(null);
            irPara(noApp('biblioteca', `grimorio/sombras/${encodeURIComponent(salvo.id)}`));
          }}
          aoCancelar={() => {
            setRascunhoNovo(null);
            setAbaHall('sombras');
            irPara(noApp('biblioteca', 'grimorio'));
          }}
        />
      ) : rota.tipo === 'sombras-editar' ? (
        <TelaSombrasEditar
          id={rota.id}
          livro={livro}
          categoriasSugeridas={categoriasSugeridas}
          aoSalvar={salvarProprio}
          aoVoltarHall={() => {
            setAbaHall('sombras');
            irPara(noApp('biblioteca', 'grimorio'));
          }}
        />
      ) : (
        <TelaSombrasVer
          id={rota.id}
          livro={livro}
          aoVoltar={() => {
            setAbaHall('sombras');
            irPara(noApp('biblioteca', 'grimorio'));
          }}
          aoDuplicar={duplicarFeiticoProprio}
          aoExcluir={excluirProprio}
          aoSalvar={salvarProprio}
          aoImprimir={abrirImpressao}
        />
      )}

      {selecao.length > 0 && (
        <aside class="grim-barra-selecao" aria-label={t('grimorio.imprimir.barra_aria')}>
          <div class="grim-barra-selecao-dentro">
            <span class="grim-barra-selecao-cont">
              <IconeArcano tipo="estrela" tamanho={15} /> {t('grimorio.imprimir.selecionados_resumo', { count: selecao.length })}
            </span>
            <div class="grim-barra-selecao-acoes">
              <button type="button" class="botao principal pequeno" onClick={() => abrirImpressao(selecao, false)}>
                <IconeArcano tipo="imprimir" tamanho={14} /> {t('grimorio.imprimir.acao_imprimir')}
              </button>
              <button type="button" class="botao pequeno" onClick={() => abrirImpressao(selecao, true)}>
                <IconeArcano tipo="pdf" tamanho={14} /> {t('grimorio.imprimir.acao_pdf')}
              </button>
              <button type="button" class="botao pequeno" onClick={() => setSelecao([])}>
                {t('grimorio.imprimir.limpar')}
              </button>
            </div>
          </div>
        </aside>
      )}

      {modalImpressao && (
        <ModalImpressao
          selecao={modalImpressao.itens}
          livro={livro}
          iniciarPdfDireto={modalImpressao.pdfDireto}
          aoFechar={() => setModalImpressao(null)}
        />
      )}

      {lixeiraAberta && sombrasNucleo && (
        <Janela titulo={t('nucleo.ciclo.lixeira.titulo')} t={t} fechar={() => setLixeiraAberta(false)}>
          <Lixeira t={t} idioma={tr.idioma()} ciclos={[sombrasNucleo.ciclo]} indice={sombrasNucleo.indiceDoCiclo} />
        </Janela>
      )}
    </div>
  );
}

function TelaSombrasVer({
  id,
  livro,
  aoVoltar,
  aoDuplicar,
  aoExcluir,
  aoSalvar,
  aoImprimir,
}: {
  id: string;
  livro: LivroSombras;
  aoVoltar: () => void;
  aoDuplicar: (f: FeiticoPessoal) => void;
  aoExcluir: (id: string) => void;
  aoSalvar: (f: FeiticoPessoal, base?: FeiticoPessoal) => void;
  aoImprimir: (itens: readonly SelecaoImpressao[], pdfDireto: boolean) => void;
}) {
  const feitico = livro.proprios.find((p) => p.id === id);
  if (!feitico) {
    return (
      <section class="pilha">
        <p class="erro">{t('grimorio.feitico.nao_achado')}</p>
        <button type="button" class="botao pequeno" onClick={aoVoltar}>
          {t('grimorio.sombras.voltar')}
        </button>
      </section>
    );
  }
  return (
    <LeitorSombras
      feitico={feitico}
      aoVoltar={aoVoltar}
      aoEditar={() => irPara(noApp('biblioteca', `grimorio/sombras-editar/${encodeURIComponent(feitico.id)}`))}
      aoDuplicar={() => aoDuplicar(feitico)}
      aoExcluir={() => aoExcluir(feitico.id)}
      aoAtualizarNotas={(novasNotas) => aoSalvar({ ...feitico, notasPessoais: novasNotas, atualizadoEm: new Date().toISOString() }, feitico)}
      aoImprimir={(pdfDireto) => aoImprimir([{ tipo: 'proprio', id: feitico.id, titulo: feitico.titulo }], pdfDireto)}
    />
  );
}

function TelaSombrasEditar({
  id,
  livro,
  categoriasSugeridas,
  aoSalvar,
  aoVoltarHall,
}: {
  id: string;
  livro: LivroSombras;
  categoriasSugeridas: readonly string[];
  aoSalvar: (f: FeiticoPessoal, base?: FeiticoPessoal) => void;
  aoVoltarHall: () => void;
}) {
  const feitico = livro.proprios.find((p) => p.id === id);
  if (!feitico) {
    return (
      <section class="pilha">
        <p class="erro">{t('grimorio.feitico.nao_achado')}</p>
        <button type="button" class="botao pequeno" onClick={aoVoltarHall}>
          {t('grimorio.sombras.voltar')}
        </button>
      </section>
    );
  }
  return (
    <EditorSombras
      inicial={feitico}
      ehNovo={false}
      categoriasSugeridas={categoriasSugeridas}
      aoSalvar={aoSalvar}
      aoConcluir={(salvo) => irPara(noApp('biblioteca', `grimorio/sombras/${encodeURIComponent(salvo.id)}`))}
      aoCancelar={() => irPara(noApp('biblioteca', `grimorio/sombras/${encodeURIComponent(feitico.id)}`))}
    />
  );
}

function GavetaCategorias({
  categorias,
  ativa,
  aoEscolher,
}: {
  categorias: readonly { readonly nome: string; readonly total: number }[];
  ativa: string | null;
  aoEscolher: (cat: string | null) => void;
}) {
  const [aberta, setAberta] = useState(false);
  const [filtroCat, setFiltroCat] = useState('');

  const visiveis = useMemo(() => {
    const q = filtroCat.trim().toLowerCase();
    if (!q) return categorias;
    return categorias.filter((c) => c.nome.toLowerCase().includes(q));
  }, [categorias, filtroCat]);

  return (
    <div class="grim-cat-gaveta-wrap">
      <div class="grim-cat-barra">
        <button type="button" class="botao pequeno grim-cat-toggle" aria-expanded={aberta} onClick={() => setAberta((v) => !v)}>
          <IconeArcano tipo="categorias" tamanho={14} />{' '}
          {aberta ? t('grimorio.filtro.categorias_ocultar') : t('grimorio.filtro.categorias_abrir', { count: categorias.length })}
        </button>

        {ativa && (
          <span class="grim-cat-ativa-chip">
            <span>❖ {ativa}</span>
            <button type="button" class="grim-cat-limpar" onClick={() => aoEscolher(null)} aria-label={t('grimorio.filtro.limpar_categoria')} title={t('grimorio.filtro.limpar_categoria')}>
              ✕
            </button>
          </span>
        )}
      </div>

      {aberta && (
        <div class="painel grim-cat-gaveta" role="region" aria-label={t('grimorio.filtro.categorias')}>
          {categorias.length > 12 && (
            <div class="grim-cat-busca">
              <label for="grim-cat-filtro-inp" class="so-leitor">
                {t('grimorio.filtro.categorias_buscar')}
              </label>
              <input id="grim-cat-filtro-inp" type="search" value={filtroCat} placeholder={t('grimorio.filtro.categorias_buscar')} onInput={(e) => setFiltroCat(e.currentTarget.value)} />
            </div>
          )}

          <div class="grim-chips grim-cat-lista" role="group" aria-label={t('grimorio.filtro.categorias')}>
            <button
              type="button"
              class="chip pequeno"
              aria-pressed={ativa === null}
              onClick={() => {
                aoEscolher(null);
                setAberta(false);
              }}
            >
              {t('grimorio.filtro.todas')}
            </button>
            {visiveis.map((c) => (
              <button
                key={c.nome}
                type="button"
                class="chip pequeno"
                aria-pressed={ativa === c.nome}
                onClick={() => {
                  aoEscolher(ativa === c.nome ? null : c.nome);
                  setAberta(false);
                }}
              >
                ❖ {c.nome} <small>{c.total}</small>
              </button>
            ))}
          </div>
          {visiveis.length === 0 && <p class="dica">{t('grimorio.nada')}</p>}
        </div>
      )}
    </div>
  );
}

function Hall({
  estado,
  volumes,
  livroBiblioteca,
  noInventario,
  aba,
  aoMudarAba,
  livro,
  ondeSombras,
  quantosNaLixeira,
  aoAbrirLixeira,
  aoMesclarImportado,
  aoRemoverSalvo,
  chavesSelecionadas,
  aoAlternarSelecao,
  aoSelecionarVarios,
  aoRemoverVarios,
  aoImprimir,
  aoNovoSombras,
  aoDuplicarProprio,
  aoDuplicarSalvo,
}: {
  estado: EstadoAcervo;
  volumes: readonly VolumeGrimorio[];
  livroBiblioteca: Livro | null;
  noInventario: boolean;
  aba: AbaHall;
  aoMudarAba: (a: AbaHall) => void;
  livro: LivroSombras;
  ondeSombras: OndeSombras;
  quantosNaLixeira: number;
  aoAbrirLixeira: () => void;
  aoMesclarImportado: (importado: LivroSombras) => Promise<void>;
  aoRemoverSalvo: (chave: string) => void;
  chavesSelecionadas: ReadonlySet<string>;
  aoAlternarSelecao: (s: SelecaoImpressao) => void;
  aoSelecionarVarios: (itens: readonly SelecaoImpressao[]) => void;
  aoRemoverVarios: (chaves: ReadonlySet<string>) => void;
  aoImprimir: (itens: readonly SelecaoImpressao[], pdfDireto: boolean) => void;
  aoNovoSombras: (base?: FeiticoPessoal) => void;
  aoDuplicarProprio: (f: FeiticoPessoal) => void;
  aoDuplicarSalvo: (salvo: FeiticoSalvo) => Promise<void>;
}) {
  const { catalogo, origem } = estado;
  const { progresso } = catalogo;
  const [termo, setTermo] = useState('');
  const [catFiltro, setCatFiltro] = useState<string | null>(null);
  const [obraFiltro, setObraFiltro] = useState<string>('');
  const [tipoFiltro, setTipoFiltro] = useState<'todos' | 'encantamento' | 'procedimento'>('todos');
  const [paginaEnc, setPaginaEnc] = useState(1);

  const listaEncRef = useRef<HTMLElement>(null);
  const termoLimpo = termo.trim().toLowerCase();

  const obrasFiltradas = useMemo(() => {
    return catalogo.obras.filter((o) => {
      if (!termoLimpo) return true;
      return `${o.titulo_pt} ${o.titulo_original} ${o.autor} ${o.idioma_original} ${o.categorias.join(' ')}`
        .toLowerCase()
        .includes(termoLimpo);
    });
  }, [catalogo.obras, termoLimpo]);

  const feiticosFiltrados = useMemo(() => {
    return catalogo.indice_feiticos.filter((f) => {
      if (catFiltro && f.categoria !== catFiltro) return false;
      if (obraFiltro && f.obra_slug !== obraFiltro) return false;
      if (tipoFiltro === 'encantamento' && !f.possui_encantamento) return false;
      if (tipoFiltro === 'procedimento' && f.possui_encantamento) return false;
      if (!termoLimpo) return true;
      return f.busca.includes(termoLimpo);
    });
  }, [catalogo.indice_feiticos, catFiltro, obraFiltro, tipoFiltro, termoLimpo]);

  const totalPaginasEnc = Math.max(1, Math.ceil(feiticosFiltrados.length / FEITICOS_POR_PAGINA));
  const paginaSeguraEnc = Math.min(paginaEnc, totalPaginasEnc);
  const feiticosDaPagina = useMemo(() => {
    const ini = (paginaSeguraEnc - 1) * FEITICOS_POR_PAGINA;
    return feiticosFiltrados.slice(ini, ini + FEITICOS_POR_PAGINA);
  }, [feiticosFiltrados, paginaSeguraEnc]);

  const totalSombras = livro.proprios.length + Object.keys(livro.salvos).length;

  const itensPaginaSelecao = useMemo<SelecaoImpressao[]>(
    () =>
      feiticosDaPagina.map((f) => ({
        tipo: 'grimorio',
        obraSlug: f.obra_slug,
        obraTitulo: f.obra_titulo,
        feiticoId: f.id,
        feiticoTitulo: f.titulo_pt,
      })),
    [feiticosDaPagina],
  );

  const todosPaginaMarcados = itensPaginaSelecao.length > 0 && itensPaginaSelecao.every((it) => chavesSelecionadas.has(chaveSelecao(it)));

  const alternarPaginaEnc = () => {
    if (todosPaginaMarcados) aoRemoverVarios(new Set(itensPaginaSelecao.map(chaveSelecao)));
    else aoSelecionarVarios(itensPaginaSelecao);
  };

  const mudarPaginaEnc = (p: number) => {
    setPaginaEnc(p);
    listaEncRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  return (
    <>
      <section class="grim-hall-topo">
        <EmblemaTripliceLua largura={184} />
        <h1>{t('grimorio.titulo')}</h1>
        <p class="lema">{t('grimorio.lema')}</p>
        {livroBiblioteca && (
          <div class="acoes grim-hall-inv">
            <BotaoInventario livro={livroBiblioteca} tem={noInventario} />
          </div>
        )}
        <form class="grim-busca" role="search" onSubmit={(e) => e.preventDefault()}>
          <label for="grim-busca-global" class="so-leitor">
            {t('grimorio.buscar')}
          </label>
          <div class="grim-busca-oraculo">
            <span class="grim-busca-ico" aria-hidden="true">
              <IconeArcano tipo="busca" tamanho={18} />
            </span>
            <input
              id="grim-busca-global"
              type="search"
              value={termo}
              placeholder={t('grimorio.buscar.exemplo')}
              onInput={(e) => {
                setTermo(e.currentTarget.value);
                setPaginaEnc(1);
              }}
            />
          </div>
        </form>
      </section>

      {/* Coleção 100% finalizada: sem faixa de progresso */}
      <section class="painel grim-cronica" aria-label={t('grimorio.progresso.titulo')}>
        <div class="grim-cronica-cabeca">
          <div>
            <span class="grim-kicker">✦ {t('grimorio.progresso.titulo')}</span>
            <strong class="grim-cronica-resumo">{t('grimorio.progresso.concluido')}</strong>
          </div>
          <span class="grim-origem-tag">
            {t(origem === 'local' ? 'grimorio.progresso.origem.local' : 'grimorio.progresso.origem.embutido')}
          </span>
        </div>

        <ul class="grim-medalhoes">
          <li>
            <strong>{formatarNumero(progresso.obras_concluidas)}</strong>
            <span>{t('grimorio.metrica.obras')}</span>
          </li>
          <li>
            <strong>{formatarNumero(volumes.length || 10)}</strong>
            <span>{t('grimorio.metrica.volumes')}</span>
          </li>
          <li>
            <strong>{formatarNumero(progresso.total_feiticos)}</strong>
            <span>{t('grimorio.metrica.feiticos')}</span>
          </li>
          <li>
            <strong>{formatarNumero(progresso.total_versos)}</strong>
            <span>{t('grimorio.metrica.versos')}</span>
          </li>
          <li>
            <strong>{formatarNumero(progresso.total_notas)}</strong>
            <span>{t('grimorio.metrica.notas')}</span>
          </li>
          <li>
            <strong>{formatarNumero(progresso.total_lexico)}</strong>
            <span>{t('grimorio.metrica.lexico')}</span>
          </li>
        </ul>

        <div class="grim-cronica-rodape">
          <span class="dica">{t('grimorio.progresso.atualizado', { data: formatarDataCurta(catalogo.gerado_em) })}</span>
        </div>
      </section>

      <nav class="grim-abas" aria-label={t('grimorio.aba.navegacao')}>
        {(
          [
            ['obras', t('grimorio.aba.obras'), 'estante'],
            ['volumes', t('grimorio.aba.volumes'), 'pdf'],
            ['enciclopedia', t('grimorio.aba.enciclopedia'), 'grimorio'],
            ['sombras', `${t('grimorio.aba.sombras')} (${totalSombras})`, 'sombras'],
            ['atualizar', t('grimorio.aba.atualizar'), 'pergaminho'],
          ] as const
        ).map(([idAba, rotulo, icone]) => (
          <button key={idAba} type="button" class="chip grim-fita" aria-pressed={aba === idAba} onClick={() => aoMudarAba(idAba)}>
            <IconeArcano tipo={icone} tamanho={15} />
            <span>{rotulo}</span>
          </button>
        ))}
      </nav>

      {aba === 'obras' && (
        <section class="grim-secao">
          <div class="grim-secao-cabeca">
            <h2>{t('grimorio.estante.titulo', { count: obrasFiltradas.length })}</h2>
            <p class="dica">{t('grimorio.estante.subtitulo')}</p>
          </div>

          {obrasFiltradas.length > 0 ? (
            <div class="painel grim-estante-moldura">
              <ul class="grim-obras-grade">
                {obrasFiltradas.map((o) => (
                  <li key={o.slug} class="grim-obra-cartao">
                    <a href={noApp('biblioteca', `grimorio/obra/${o.slug}`)}>
                      <div class="grim-capa-nicho">
                        <CapaGrimorio slug={o.slug} titulo={o.titulo_pt} autor={o.autor} lote={o.lote} largura={134} />
                      </div>
                      <strong>{o.titulo_pt}</strong>
                      <small>{o.autor}</small>
                      <span class="grim-obra-contagem">
                        ❖ {t('grimorio.obra.feiticos', { count: o.total_feiticos })} · {t('grimorio.obra.versos', { count: o.total_versos })}
                      </span>
                    </a>
                  </li>
                ))}
              </ul>
            </div>
          ) : (
            <p class="dica">{t('grimorio.nada')}</p>
          )}
        </section>
      )}

      {aba === 'volumes' && (
        <section class="grim-secao">
          <div class="grim-secao-cabeca">
            <h2>{t('grimorio.volumes.titulo')}</h2>
            <p class="dica">{t('grimorio.volumes.subtitulo')}</p>
          </div>
          <div class="grim-volumes-grade">
            {volumes.map((v) => (
              <article key={v.numero} class="painel grim-volume-card">
                <div class="grim-feitico-linha-topo">
                  <span class="grim-badge">Vol. {v.romano}</span>
                  {v.periodo && <span class="dica">{v.periodo}</span>}
                </div>
                <h3>{v.titulo}</h3>
                {v.subtitulo && <p class="grim-subtitulo-orig">{v.subtitulo}</p>}
                <p>{v.descricao}</p>
                <p class="dica">
                  {t('grimorio.volumes.paginas', {
                    paginas: formatarNumero(v.paginas_a5),
                    obras: String(v.obras_count),
                    feiticos: formatarNumero(v.feiticos_count),
                  })}
                </p>
                <div class="acoes">
                  {acervo.FORMATOS.filter((ext) => Boolean(v.arquivos[ext])).map((ext) => (
                    <a key={ext} class="botao pequeno" href={`${acervo.ACERVO}${v.arquivos[ext]}`} download={`${v.id}.${ext}`}>
                      {t(`biblioteca.formato.${ext}`)}
                    </a>
                  ))}
                </div>
              </article>
            ))}
          </div>
        </section>
      )}

      {aba === 'enciclopedia' && (
        <section class="grim-secao" ref={listaEncRef}>
          <div class="grim-secao-cabeca">
            <h2>{t('grimorio.enciclopedia.titulo')}</h2>
            <p class="dica">{t('grimorio.enciclopedia.subtitulo')}</p>
          </div>

          <div class="painel grim-filtros-caixa">
            <div class="grim-filtros-linha">
              <label>
                <span>{t('grimorio.filtro.obras')}</span>
                <select
                  value={obraFiltro}
                  onChange={(e) => {
                    setObraFiltro(e.currentTarget.value);
                    setPaginaEnc(1);
                  }}
                >
                  <option value="">{t('grimorio.filtro.todas')}</option>
                  {catalogo.obras.map((o) => (
                    <option key={o.slug} value={o.slug}>
                      {o.titulo_pt} ({o.total_feiticos})
                    </option>
                  ))}
                </select>
              </label>

              <label>
                <span>{t('grimorio.filtro.tipo')}</span>
                <select
                  value={tipoFiltro}
                  onChange={(e) => {
                    const val = e.currentTarget.value;
                    if (val === 'todos' || val === 'encantamento' || val === 'procedimento') {
                      setTipoFiltro(val);
                      setPaginaEnc(1);
                    }
                  }}
                >
                  <option value="todos">{t('grimorio.filtro.tipo.todos')}</option>
                  <option value="encantamento">{t('grimorio.filtro.tipo.encantamento')}</option>
                  <option value="procedimento">{t('grimorio.filtro.tipo.procedimento')}</option>
                </select>
              </label>
            </div>

            <GavetaCategorias
              categorias={catalogo.categorias}
              ativa={catFiltro}
              aoEscolher={(c) => {
                setCatFiltro(c);
                setPaginaEnc(1);
              }}
            />
          </div>

          <div class="grim-lista-barra">
            <p class="dica">{t('grimorio.enciclopedia.contagem', { count: feiticosFiltrados.length })}</p>
            {itensPaginaSelecao.length > 0 && (
              <button type="button" class="botao pequeno" onClick={alternarPaginaEnc}>
                {todosPaginaMarcados
                  ? t('grimorio.imprimir.desmarcar_pagina')
                  : t('grimorio.imprimir.selecionar_pagina', { count: itensPaginaSelecao.length })}
              </button>
            )}
          </div>

          {feiticosDaPagina.length > 0 ? (
            <>
              <ul class="grim-feiticos-lista">
                {feiticosDaPagina.map((f) => {
                  const sel: SelecaoImpressao = {
                    tipo: 'grimorio',
                    obraSlug: f.obra_slug,
                    obraTitulo: f.obra_titulo,
                    feiticoId: f.id,
                    feiticoTitulo: f.titulo_pt,
                  };
                  const marcado = chavesSelecionadas.has(chaveSelecao(sel));
                  return (
                    <li key={`${f.obra_slug}:${f.id}`} class={marcado ? 'grim-feitico-item selecionado' : 'grim-feitico-item'}>
                      <label class="grim-feitico-check" title={t('grimorio.imprimir.selecionar_item')}>
                        <input type="checkbox" checked={marcado} aria-label={t('grimorio.imprimir.selecionar_nome', { titulo: f.titulo_pt })} onChange={() => aoAlternarSelecao(sel)} />
                      </label>
                      <a href={noApp('biblioteca', `grimorio/feitico/${f.obra_slug}/${encodeURIComponent(f.id)}`)}>
                        <div class="grim-feitico-linha-topo">
                          <span class="grim-badge">{f.id}</span>
                          <span class="grim-cat-tag">❖ {f.categoria}</span>
                          <span class="dica">{f.obra_titulo}</span>
                        </div>
                        <strong>{f.titulo_pt}</strong>
                        {f.preview_original && <p class="grim-preview-orig">“{f.preview_original}”</p>}
                      </a>
                    </li>
                  );
                })}
              </ul>

              <Paginacao pagina={paginaSeguraEnc} totalItens={feiticosFiltrados.length} porPagina={FEITICOS_POR_PAGINA} aoMudar={mudarPaginaEnc} />
            </>
          ) : (
            <p class="dica">{t('grimorio.nada')}</p>
          )}
        </section>
      )}

      {aba === 'sombras' && (
        <PainelLivroSombras
          livro={livro}
          ondeSombras={ondeSombras}
          quantosNaLixeira={quantosNaLixeira}
          aoAbrirLixeira={aoAbrirLixeira}
          termoGlobal={termoLimpo}
          aoMesclarImportado={aoMesclarImportado}
          aoRemoverSalvo={aoRemoverSalvo}
          chavesSelecionadas={chavesSelecionadas}
          aoAlternarSelecao={aoAlternarSelecao}
          aoImprimir={aoImprimir}
          aoNovo={aoNovoSombras}
          aoDuplicarProprio={aoDuplicarProprio}
          aoDuplicarSalvo={aoDuplicarSalvo}
        />
      )}

      {aba === 'atualizar' && <PainelAtualizacao origem={origem} />}

      <section class="painel grim-sobre">
        <h2>{t('grimorio.sobre.titulo')}</h2>
        <DivisoriaArcana />
        <p>{t('grimorio.sobre.texto')}</p>
      </section>
    </>
  );
}

function PainelLivroSombras({
  livro,
  ondeSombras,
  quantosNaLixeira,
  aoAbrirLixeira,
  termoGlobal,
  aoMesclarImportado,
  aoRemoverSalvo,
  chavesSelecionadas,
  aoAlternarSelecao,
  aoImprimir,
  aoNovo,
  aoDuplicarProprio,
  aoDuplicarSalvo,
}: {
  livro: LivroSombras;
  ondeSombras: OndeSombras;
  quantosNaLixeira: number;
  aoAbrirLixeira: () => void;
  termoGlobal: string;
  aoMesclarImportado: (importado: LivroSombras) => Promise<void>;
  aoRemoverSalvo: (chave: string) => void;
  chavesSelecionadas: ReadonlySet<string>;
  aoAlternarSelecao: (s: SelecaoImpressao) => void;
  aoImprimir: (itens: readonly SelecaoImpressao[], pdfDireto: boolean) => void;
  aoNovo: (base?: FeiticoPessoal) => void;
  aoDuplicarProprio: (f: FeiticoPessoal) => void;
  aoDuplicarSalvo: (salvo: FeiticoSalvo) => Promise<void>;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [msg, setMsg] = useState<{ tipo: 'ok' | 'erro'; texto: string } | null>(null);
  const [mostrarColar, setMostrarColar] = useState(false);
  const [textoColar, setTextoColar] = useState('');
  const [duplicandoChave, setDuplicandoChave] = useState<string | null>(null);
  const [paginaProprios, setPaginaProprios] = useState(1);

  const propriosFiltrados = useMemo(() => {
    const ordenados = [...livro.proprios].sort((a, b) => b.atualizadoEm.localeCompare(a.atualizadoEm));
    if (!termoGlobal) return ordenados;
    return ordenados.filter((p) =>
      `${p.titulo} ${p.tituloOriginal} ${p.categoria} ${p.momentoRitual} ${p.tags.join(' ')} ${p.entidades.join(' ')} ${p.materiaisTexto} ${p.passosTexto} ${p.notasPessoais}`
        .toLowerCase()
        .includes(termoGlobal),
    );
  }, [livro.proprios, termoGlobal]);

  const salvosFiltrados = useMemo(() => {
    const lista = Object.values(livro.salvos).sort((a, b) => b.atualizadoEm.localeCompare(a.atualizadoEm));
    if (!termoGlobal) return lista;
    return lista.filter((s) => `${s.feiticoTitulo} ${s.obraTitulo} ${s.feiticoId} ${s.nota}`.toLowerCase().includes(termoGlobal));
  }, [livro.salvos, termoGlobal]);

  const pagPropriosSegura = Math.min(paginaProprios, Math.max(1, Math.ceil(propriosFiltrados.length / FEITICOS_POR_PAGINA)));
  const propriosPagina = useMemo(() => {
    const ini = (pagPropriosSegura - 1) * FEITICOS_POR_PAGINA;
    return propriosFiltrados.slice(ini, ini + FEITICOS_POR_PAGINA);
  }, [propriosFiltrados, pagPropriosSegura]);

  const exportar = () => {
    const { nome, bytes } = exportarLivroSombrasEkfr(livro);
    baixarArquivo(nome, bytes, 'application/vnd.ekfrase.ekfr+zip');
  };

  const aoEscolherArquivo = async (e: Event) => {
    const inp = e.currentTarget as HTMLInputElement;
    const file = inp.files?.[0];
    inp.value = '';
    if (!file) return;
    const bytes = new Uint8Array(await file.arrayBuffer());
    const res = lerLivroSombrasEkfr(bytes);
    if (res.ok) {
      await aoMesclarImportado(res.livro);
      setMsg({ tipo: 'ok', texto: t('grimorio.sombras.importado', { count: res.salvos + res.proprios }) });
    } else if (res.erro === 'outro-app') {
      setMsg({ tipo: 'erro', texto: t('grimorio.sombras.erro.outro_app', { app: res.app }) });
    } else {
      setMsg({ tipo: 'erro', texto: t('grimorio.sombras.erro', { motivo: t('grimorio.sombras.erro.formato') }) });
    }
  };

  const colarECriar = () => {
    if (!textoColar.trim()) return;
    const r = lerRitualColado(textoColar);
    const base = criarFeiticoVazio();
    setTextoColar('');
    setMostrarColar(false);
    aoNovo({
      ...base,
      titulo: r.titulo,
      momentoRitual: r.momentoRitual,
      materiaisTexto: r.materiaisTexto,
      passosTexto: r.passosTexto,
      encantamentoTexto: r.encantamentoTexto,
      notasPessoais: r.notasPessoais,
    });
  };

  const totalGeral = livro.proprios.length + Object.keys(livro.salvos).length;
  const chaveOnde = ondeSombras === 'nuvem' ? 'grimorio.sombras.sinc.nuvem' : ondeSombras === 'aparelho' ? 'grimorio.sombras.sinc.aparelho' : 'grimorio.sombras.sinc.sem_conta';

  return (
    <section class="grim-secao">
      <div class="painel grim-sombras-capa">
        <div class="grim-sombras-topo">
          <div>
            <span class="grim-kicker">☾ {t('grimorio.sombras.kicker')} ☽</span>
            <h2>{t('grimorio.sombras.titulo')}</h2>
            <p>{t('grimorio.sombras.descricao')}</p>
            <p class="dica">{t(chaveOnde)}</p>
          </div>
          <EmblemaTripliceLua largura={128} />
        </div>

        <div class="acoes">
          <button type="button" class="botao principal" onClick={() => aoNovo()}>
            <IconeArcano tipo="pena" tamanho={15} /> {t('grimorio.sombras.novo_btn')}
          </button>
          <button type="button" class="botao pequeno" aria-expanded={mostrarColar} onClick={() => setMostrarColar((v) => !v)}>
            {t('grimorio.sombras.colar_btn')}
          </button>
          <button type="button" class="botao pequeno" disabled={totalGeral === 0} onClick={exportar}>
            {t('grimorio.sombras.exportar')}
          </button>
          <button type="button" class="botao pequeno" onClick={() => inputRef.current?.click()}>
            {t('grimorio.sombras.importar')}
          </button>
          <button type="button" class="botao pequeno" onClick={aoAbrirLixeira}>
            {t('grimorio.sombras.lixeira_btn', { count: quantosNaLixeira })}
          </button>
          <input ref={inputRef} type="file" accept={ACEITA} hidden onChange={(e) => void aoEscolherArquivo(e)} />
        </div>
        {msg && <p class={msg.tipo === 'ok' ? 'aviso-ok' : 'erro'}>{msg.texto}</p>}
      </div>

      {mostrarColar && (
        <section class="painel grim-bloco grim-colar-caixa">
          <h3>{t('grimorio.sombras.colar.titulo')}</h3>
          <p class="dica">{t('grimorio.sombras.colar.descricao')}</p>
          <textarea rows={9} value={textoColar} placeholder={t('grimorio.sombras.colar.placeholder')} onInput={(e) => setTextoColar(e.currentTarget.value)} />
          <div class="acoes">
            <button type="button" class="botao principal pequeno" disabled={!textoColar.trim()} onClick={colarECriar}>
              {t('grimorio.sombras.colar.abrir_editor')}
            </button>
            <button type="button" class="botao pequeno" onClick={() => setMostrarColar(false)}>
              {t('grimorio.sombras.editor.cancelar')}
            </button>
          </div>
        </section>
      )}

      <section class="painel grim-bloco">
        <h2>{t('grimorio.sombras.proprios_titulo', { count: propriosFiltrados.length })}</h2>
        {propriosPagina.length === 0 ? (
          <p class="dica">{t('grimorio.sombras.proprios_vazio')}</p>
        ) : (
          <>
            <ul class="grim-sombras-lista">
              {propriosPagina.map((p) => {
                const sel: SelecaoImpressao = { tipo: 'proprio', id: p.id, titulo: p.titulo };
                const marcado = chavesSelecionadas.has(chaveSelecao(sel));
                return (
                  <li key={p.id} class={marcado ? 'grim-sombras-item selecionado' : 'grim-sombras-item'}>
                    <div class="grim-sombras-item-corpo">
                      <label class="grim-feitico-check" title={t('grimorio.imprimir.selecionar_item')}>
                        <input type="checkbox" checked={marcado} aria-label={t('grimorio.imprimir.selecionar_nome', { titulo: p.titulo })} onChange={() => aoAlternarSelecao(sel)} />
                      </label>
                      <div class="grim-sombras-info">
                        <div class="grim-feitico-linha-topo">
                          <span class="grim-badge">{t('grimorio.sombras.selo_pessoal')}</span>
                          {p.categoria && <span class="grim-cat-tag">❖ {p.categoria}</span>}
                          {p.momentoRitual && <span class="dica">☾ {p.momentoRitual}</span>}
                        </div>
                        <a class="grim-sombras-titulo" href={noApp('biblioteca', `grimorio/sombras/${encodeURIComponent(p.id)}`)}>
                          {p.titulo}
                        </a>
                        {p.origemGrimorio && (
                          <p class="dica">
                            {t('grimorio.sombras.origem_adaptado', {
                              obra: p.origemGrimorio.obraTitulo,
                              id: p.origemGrimorio.feiticoId,
                            })}
                          </p>
                        )}
                        {p.notasPessoais && (
                          <p class="grim-caderno-nota">{p.notasPessoais.length > 140 ? `${p.notasPessoais.slice(0, 140)}…` : p.notasPessoais}</p>
                        )}
                      </div>
                    </div>

                    <div class="grim-sombras-item-acoes">
                      <a class="botao pequeno" href={noApp('biblioteca', `grimorio/sombras-editar/${encodeURIComponent(p.id)}`)}>
                        {t('grimorio.sombras.editar')}
                      </a>
                      <button type="button" class="botao pequeno" onClick={() => aoDuplicarProprio(p)}>
                        {t('grimorio.sombras.duplicar')}
                      </button>
                      <button type="button" class="botao pequeno" onClick={() => aoImprimir([sel], false)} aria-label={t('grimorio.imprimir.botao')}>
                        <IconeArcano tipo="imprimir" tamanho={13} />
                      </button>
                      <button type="button" class="botao pequeno" onClick={() => aoImprimir([sel], true)} aria-label={t('grimorio.imprimir.pdf_curto')}>
                        <IconeArcano tipo="pdf" tamanho={13} />
                      </button>
                    </div>
                  </li>
                );
              })}
            </ul>
            <Paginacao pagina={pagPropriosSegura} totalItens={propriosFiltrados.length} porPagina={FEITICOS_POR_PAGINA} aoMudar={setPaginaProprios} />
          </>
        )}
      </section>

      <section class="painel grim-bloco">
        <h2>{t('grimorio.sombras.salvos_titulo', { count: salvosFiltrados.length })}</h2>
        {salvosFiltrados.length === 0 ? (
          <p class="dica">{t('grimorio.sombras.vazio')}</p>
        ) : (
          <ul class="grim-sombras-lista">
            {salvosFiltrados.map((it) => {
              const sel: SelecaoImpressao = {
                tipo: 'grimorio',
                obraSlug: it.obraSlug,
                obraTitulo: it.obraTitulo,
                feiticoId: it.feiticoId,
                feiticoTitulo: it.feiticoTitulo,
              };
              const marcado = chavesSelecionadas.has(chaveSelecao(sel));
              return (
                <li key={it.chave} class={marcado ? 'grim-sombras-item selecionado' : 'grim-sombras-item'}>
                  <div class="grim-sombras-item-corpo">
                    <label class="grim-feitico-check" title={t('grimorio.imprimir.selecionar_item')}>
                      <input type="checkbox" checked={marcado} aria-label={t('grimorio.imprimir.selecionar_nome', { titulo: it.feiticoTitulo })} onChange={() => aoAlternarSelecao(sel)} />
                    </label>
                    <div class="grim-sombras-info">
                      <a class="grim-sombras-titulo" href={noApp('biblioteca', `grimorio/feitico/${it.obraSlug}/${encodeURIComponent(it.feiticoId)}`)}>
                        <span class="grim-badge">{it.feiticoId}</span> {it.feiticoTitulo}
                      </a>
                      <p class="dica">{it.obraTitulo}</p>
                      {it.nota && <p class="grim-caderno-nota">{it.nota}</p>}
                    </div>
                  </div>

                  <div class="grim-sombras-item-acoes">
                    <button
                      type="button"
                      class="botao principal pequeno"
                      disabled={duplicandoChave === it.chave}
                      onClick={() => {
                        setDuplicandoChave(it.chave);
                        void aoDuplicarSalvo(it).finally(() => setDuplicandoChave(null));
                      }}
                    >
                      <IconeArcano tipo="pena" tamanho={13} /> {t('grimorio.sombras.duplicar_editar')}
                    </button>
                    <button type="button" class="botao pequeno" onClick={() => aoImprimir([sel], false)} aria-label={t('grimorio.imprimir.botao')}>
                      <IconeArcano tipo="imprimir" tamanho={13} />
                    </button>
                    <button type="button" class="botao pequeno" onClick={() => aoRemoverSalvo(it.chave)}>
                      {t('grimorio.sombras.remover')}
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </section>
  );
}

function PainelAtualizacao({ origem }: { origem: 'embutido' | 'local' }) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [ocupado, setOcupado] = useState(false);
  const [msg, setMsg] = useState<{ tipo: 'ok' | 'erro'; texto: string } | null>(null);

  const aoSelecionar = async (e: Event) => {
    const inp = e.currentTarget as HTMLInputElement;
    const file = inp.files?.[0];
    inp.value = '';
    if (!file) return;
    setOcupado(true);
    setMsg(null);
    const bytes = new Uint8Array(await file.arrayBuffer());
    const res = await importarAtualizacaoAcervo(bytes, file.name);
    setOcupado(false);
    if (res.ok) {
      setMsg({
        tipo: 'ok',
        texto: t('grimorio.atualizar.sucesso', {
          obras: res.obras,
          feiticos: res.feiticos,
          data: formatarDataCurta(res.data),
        }),
      });
    } else {
      setMsg({ tipo: 'erro', texto: t('grimorio.atualizar.erro', { motivo: res.motivo }) });
    }
  };

  const restaurar = async () => {
    setOcupado(true);
    await restaurarAcervoEmbutido();
    setOcupado(false);
    setMsg({ tipo: 'ok', texto: t('grimorio.atualizar.restaurado') });
  };

  return (
    <section class="painel grim-bloco">
      <h2>{t('grimorio.atualizar.titulo')}</h2>
      <p>{t('grimorio.atualizar.descricao')}</p>
      <div class="acoes">
        <button type="button" class="botao principal" disabled={ocupado} onClick={() => inputRef.current?.click()}>
          {ocupado ? t('grimorio.atualizar.lendo') : t('grimorio.atualizar.escolher')}
        </button>
        <a class="botao pequeno" href={`${ACERVO_BASE}grimorio-acervo.ekfr`} download="grimorio-acervo.ekfr">
          {t('grimorio.atualizar.baixar_atual')}
        </a>
        {origem === 'local' && (
          <button type="button" class="botao pequeno" disabled={ocupado} onClick={() => void restaurar()}>
            {t('grimorio.atualizar.restaurar')}
          </button>
        )}
        <input ref={inputRef} type="file" accept=".ekfr,.json,application/json,application/vnd.ekfrase.ekfr+zip" hidden onChange={(e) => void aoSelecionar(e)} />
      </div>
      {msg && <p class={msg.tipo === 'ok' ? 'aviso-ok' : 'erro'}>{msg.texto}</p>}
    </section>
  );
}

function FichaObra({
  slug,
  chavesSelecionadas,
  aoAlternarSelecao,
  aoSelecionarVarios,
  aoRemoverVarios,
}: {
  slug: string;
  chavesSelecionadas: ReadonlySet<string>;
  aoAlternarSelecao: (s: SelecaoImpressao) => void;
  aoSelecionarVarios: (itens: readonly SelecaoImpressao[]) => void;
  aoRemoverVarios: (chaves: ReadonlySet<string>) => void;
}) {
  const [doc, setDoc] = useState<ObraCompleta | null | undefined>(undefined);
  const [busca, setBusca] = useState('');
  const [cat, setCat] = useState<string | null>(null);
  const [pagina, setPagina] = useState(1);
  const listaRef = useRef<HTMLElement>(null);

  useEffect(() => {
    let ativo = true;
    setDoc(undefined);
    setBusca('');
    setCat(null);
    setPagina(1);
    void carregarObra(slug).then((d) => {
      if (ativo) setDoc(d);
    });
    return () => {
      ativo = false;
    };
  }, [slug]);

  const categorias = useMemo(() => {
    if (!doc) return [];
    const mapa = new Map<string, number>();
    for (const f of doc.feiticos) mapa.set(f.categoria_principal, (mapa.get(f.categoria_principal) ?? 0) + 1);
    return [...mapa.entries()].sort((a, b) => b[1] - a[1]).map(([nome, total]) => ({ nome, total }));
  }, [doc]);

  const filtrados = useMemo(() => {
    if (!doc) return [];
    const q = busca.trim().toLowerCase();
    return doc.feiticos.filter((f) => {
      if (cat && f.categoria_principal !== cat) return false;
      if (!q) return true;
      const texto = [
        f.id,
        f.codigo_obra ?? '',
        f.titulo_pt,
        f.titulo_original ?? '',
        f.categoria_principal,
        ...(f.tags_secundarias ?? []),
        ...(f.materiais_e_ervas ?? []),
        ...(f.entidades_invocadas ?? []),
        ...(f.versos ?? []).map((v) => `${v.original} ${v.traducao_pt}`),
      ]
        .join(' ')
        .toLowerCase();
      return texto.includes(q);
    });
  }, [doc, busca, cat]);

  const paginaSegura = Math.min(pagina, Math.max(1, Math.ceil(filtrados.length / FEITICOS_POR_PAGINA)));
  const daPagina = useMemo(() => {
    const ini = (paginaSegura - 1) * FEITICOS_POR_PAGINA;
    return filtrados.slice(ini, ini + FEITICOS_POR_PAGINA);
  }, [filtrados, paginaSegura]);

  if (doc === undefined) return <p class="carregando">{t('nucleo.carregando')}</p>;
  if (doc === null) {
    return (
      <section class="pilha">
        <p class="erro">{t('grimorio.obra.nao_achada')}</p>
        <a href={noApp('biblioteca', 'grimorio')}>{t('grimorio.obra.voltar')}</a>
      </section>
    );
  }

  const { obra, metricas } = doc;
  const baixarMd = (modo: ModoMarkdown) => {
    const md = gerarMarkdownObra(doc, modo);
    baixarArquivo(`${obra.slug}_${modo}.md`, md, 'text/markdown;charset=utf-8');
  };

  const notaLimpa = obra.nota_editorial
    ? limparReferenciasFase(obra.nota_editorial.replace(/\*\*([^*]+)\*\*/g, '$1').replace(/\*([^*]+)\*/g, '$1'))
    : '';

  const selecaoPagina: SelecaoImpressao[] = daPagina.map((f) => ({
    tipo: 'grimorio',
    obraSlug: obra.slug,
    obraTitulo: obra.titulo_pt,
    feiticoId: f.id,
    feiticoTitulo: f.titulo_pt,
  }));
  const todosPaginaMarcados = selecaoPagina.length > 0 && selecaoPagina.every((it) => chavesSelecionadas.has(chaveSelecao(it)));

  const alternarPagina = () => {
    if (todosPaginaMarcados) aoRemoverVarios(new Set(selecaoPagina.map(chaveSelecao)));
    else aoSelecionarVarios(selecaoPagina);
  };

  return (
    <article class="grim-ficha">
      <a class="voltar" href={noApp('biblioteca', 'grimorio')}>
        {t('grimorio.obra.voltar')}
      </a>

      <section class="painel grim-ficha-topo">
        <CapaGrimorio slug={obra.slug} titulo={obra.titulo_pt} autor={obra.autor} lote={obra.lote ?? '3.0'} largura={176} />
        <div class="grim-ficha-dados">
          <h1>{obra.titulo_pt}</h1>
          <p class="grim-subtitulo-orig">{obra.titulo_original}</p>
          <p class="grim-autor">
            {obra.autor}
            {obra.autor_datas ? ` · ${obra.autor_datas}` : ''}
          </p>
          <p class="dica">{t('grimorio.obra.idioma', { idioma: obra.idioma_original })}</p>
          <p class="dica">{t('grimorio.obra.edicao', { edicao: obra.edicao_base })}</p>
          {obra.sistema_fonetico && <p class="dica">{t('grimorio.obra.sistema', { sistema: obra.sistema_fonetico })}</p>}
          {obra.dominio_publico && <p class="dica">{t('grimorio.obra.dominio', { texto: obra.dominio_publico })}</p>}

          <ul class="etiquetas">
            <li>{t('grimorio.obra.feiticos', { count: metricas.total_feiticos })}</li>
            <li>{t('grimorio.obra.versos', { count: metricas.total_versos })}</li>
            <li>{t('grimorio.obra.notas', { count: metricas.total_notas })}</li>
            <li>{t('grimorio.obra.lexico', { count: metricas.total_lexico })}</li>
          </ul>

          <div class="acoes">
            {doc.lexico.length > 0 && (
              <a class="botao principal pequeno" href={noApp('biblioteca', `grimorio/lexico/${obra.slug}`)}>
                {t('grimorio.obra.ver_lexico', { count: doc.lexico.length })}
              </a>
            )}
          </div>

          <h2>{t('grimorio.obra.exportar')}</h2>
          <div class="acoes">
            <button type="button" class="botao pequeno" onClick={() => baixarMd('01_original')}>
              {t('grimorio.obra.exportar.01')}
            </button>
            <button type="button" class="botao pequeno" onClick={() => baixarMd('02_fonetica')}>
              {t('grimorio.obra.exportar.02')}
            </button>
            <button type="button" class="botao pequeno" onClick={() => baixarMd('03_traducao')}>
              {t('grimorio.obra.exportar.03')}
            </button>
            <button type="button" class="botao pequeno" onClick={() => baixarMd('04_bilingue')}>
              {t('grimorio.obra.exportar.04')}
            </button>
          </div>
        </div>
      </section>

      {obra.guia_pronuncia && obra.guia_pronuncia.length > 0 && (
        <details class="painel grim-detalhe-bloco">
          <summary>{t('grimorio.obra.guia')}</summary>
          <ul class="grim-guia-lista">
            {obra.guia_pronuncia.map((g, i) => (
              <li key={i}>{g.replace(/\*\*([^*]+)\*\*/g, '$1').replace(/\*([^*]+)\*/g, '$1')}</li>
            ))}
          </ul>
        </details>
      )}

      {notaLimpa && (
        <details class="painel grim-detalhe-bloco">
          <summary>{t('grimorio.obra.nota_editorial')}</summary>
          <p>{notaLimpa}</p>
        </details>
      )}

      <section class="grim-secao" ref={listaRef}>
        <h2>{t('grimorio.obra.lista_titulo', { count: filtrados.length })}</h2>

        <div class="painel grim-filtros-caixa">
          <form class="grim-busca-obra" role="search" onSubmit={(e) => e.preventDefault()}>
            <label for="grim-busca-obra" class="so-leitor">
              {t('grimorio.obra.buscar_feiticos')}
            </label>
            <div class="grim-busca-oraculo">
              <span class="grim-busca-ico" aria-hidden="true">
                <IconeArcano tipo="busca" tamanho={16} />
              </span>
              <input
                id="grim-busca-obra"
                type="search"
                value={busca}
                placeholder={t('grimorio.obra.buscar_feiticos.exemplo')}
                onInput={(e) => {
                  setBusca(e.currentTarget.value);
                  setPagina(1);
                }}
              />
            </div>
          </form>

          {categorias.length > 1 && (
            <GavetaCategorias
              categorias={categorias}
              ativa={cat}
              aoEscolher={(c) => {
                setCat(c);
                setPagina(1);
              }}
            />
          )}
        </div>

        <div class="grim-lista-barra">
          <span class="dica">{t('grimorio.enciclopedia.contagem', { count: filtrados.length })}</span>
          {selecaoPagina.length > 0 && (
            <button type="button" class="botao pequeno" onClick={alternarPagina}>
              {todosPaginaMarcados
                ? t('grimorio.imprimir.desmarcar_pagina')
                : t('grimorio.imprimir.selecionar_pagina', { count: selecaoPagina.length })}
            </button>
          )}
        </div>

        {daPagina.length > 0 ? (
          <>
            <ul class="grim-feiticos-lista">
              {daPagina.map((f) => {
                const sel: SelecaoImpressao = {
                  tipo: 'grimorio',
                  obraSlug: obra.slug,
                  obraTitulo: obra.titulo_pt,
                  feiticoId: f.id,
                  feiticoTitulo: f.titulo_pt,
                };
                const marcado = chavesSelecionadas.has(chaveSelecao(sel));
                return (
                  <li key={f.id} class={marcado ? 'grim-feitico-item selecionado' : 'grim-feitico-item'}>
                    <label class="grim-feitico-check" title={t('grimorio.imprimir.selecionar_item')}>
                      <input type="checkbox" checked={marcado} aria-label={t('grimorio.imprimir.selecionar_nome', { titulo: f.titulo_pt })} onChange={() => aoAlternarSelecao(sel)} />
                    </label>
                    <a href={noApp('biblioteca', `grimorio/feitico/${obra.slug}/${encodeURIComponent(f.id)}`)}>
                      <div class="grim-feitico-linha-topo">
                        <span class="grim-badge">{f.id}</span>
                        {f.codigo_obra && <span class="dica">{f.codigo_obra}</span>}
                        <span class="grim-cat-tag">❖ {f.categoria_principal}</span>
                      </div>
                      <strong>{f.titulo_pt}</strong>
                      {f.titulo_original && <p class="dica">{f.titulo_original}</p>}
                    </a>
                  </li>
                );
              })}
            </ul>
            <Paginacao
              pagina={paginaSegura}
              totalItens={filtrados.length}
              porPagina={FEITICOS_POR_PAGINA}
              aoMudar={(p) => {
                setPagina(p);
                listaRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
              }}
            />
          </>
        ) : (
          <p class="dica">{t('grimorio.nada')}</p>
        )}
      </section>
    </article>
  );
}

function TelaFeitico({
  slug,
  id,
  livro,
  chavesSelecionadas,
  aoSalvar,
  aoDuplicarParaSombras,
  aoAlternarSelecao,
  aoImprimir,
}: {
  slug: string;
  id: string;
  livro: LivroSombras;
  chavesSelecionadas: ReadonlySet<string>;
  aoSalvar: (obraSlug: string, obraTitulo: string, feiticoId: string, feiticoTitulo: string, favorito: boolean, nota: string) => void;
  aoDuplicarParaSombras: (obra: ObraCompleta, feiticoId: string) => void;
  aoAlternarSelecao: (s: SelecaoImpressao) => void;
  aoImprimir: (itens: readonly SelecaoImpressao[], pdfDireto: boolean) => void;
}) {
  const [doc, setDoc] = useState<ObraCompleta | null | undefined>(undefined);

  useEffect(() => {
    let ativo = true;
    setDoc(undefined);
    void carregarObra(slug).then((d) => {
      if (ativo) setDoc(d);
    });
    return () => {
      ativo = false;
    };
  }, [slug]);

  if (doc === undefined) return <p class="carregando">{t('nucleo.carregando')}</p>;
  if (doc === null) {
    return (
      <section class="pilha">
        <p class="erro">{t('grimorio.obra.nao_achada')}</p>
        <a href={noApp('biblioteca', 'grimorio')}>{t('grimorio.obra.voltar')}</a>
      </section>
    );
  }

  const idx = doc.feiticos.findIndex((f) => f.id === id);
  const feitico = idx >= 0 ? doc.feiticos[idx] : undefined;
  if (!feitico) {
    return (
      <section class="pilha">
        <p class="erro">{t('grimorio.feitico.nao_achado')}</p>
        <a href={noApp('biblioteca', `grimorio/obra/${slug}`)}>{t('grimorio.feitico.voltar_obra', { obra: doc.obra.titulo_pt })}</a>
      </section>
    );
  }

  const anteriorId = idx > 0 ? doc.feiticos[idx - 1]!.id : null;
  const proximoId = idx < doc.feiticos.length - 1 ? doc.feiticos[idx + 1]!.id : null;
  const item = livro.salvos[chaveCaderno(slug, feitico.id)];
  const sel: SelecaoImpressao = {
    tipo: 'grimorio',
    obraSlug: slug,
    obraTitulo: doc.obra.titulo_pt,
    feiticoId: feitico.id,
    feiticoTitulo: feitico.titulo_pt,
  };

  return (
    <LeitorFeitico
      obra={doc}
      feitico={feitico}
      indice={idx}
      total={doc.feiticos.length}
      anteriorId={anteriorId}
      proximoId={proximoId}
      cadernoItem={item}
      selecionadoImpressao={chavesSelecionadas.has(chaveSelecao(sel))}
      aoSalvarCaderno={(fav, nota) => aoSalvar(slug, doc.obra.titulo_pt, feitico.id, feitico.titulo_pt, fav, nota)}
      aoDuplicarParaSombras={() => aoDuplicarParaSombras(doc, feitico.id)}
      aoAlternarSelecao={() => aoAlternarSelecao(sel)}
      aoImprimir={(pdfDireto) => aoImprimir([sel], pdfDireto)}
    />
  );
}

function TelaLexico({ slug }: { slug: string }) {
  const [doc, setDoc] = useState<ObraCompleta | null | undefined>(undefined);
  const [termo, setTermo] = useState('');
  const [pagina, setPagina] = useState(1);

  useEffect(() => {
    let ativo = true;
    setDoc(undefined);
    setPagina(1);
    void carregarObra(slug).then((d) => {
      if (ativo) setDoc(d);
    });
    return () => {
      ativo = false;
    };
  }, [slug]);

  const entradas = useMemo(() => {
    if (!doc) return [];
    const q = termo.trim().toLowerCase();
    if (!q) return doc.lexico;
    return doc.lexico.filter((e) => e.termo.toLowerCase().includes(q) || e.ipa.toLowerCase().includes(q) || e.lingua.toLowerCase().includes(q));
  }, [doc, termo]);

  if (doc === undefined) return <p class="carregando">{t('nucleo.carregando')}</p>;
  if (doc === null) {
    return (
      <section class="pilha">
        <p class="erro">{t('grimorio.obra.nao_achada')}</p>
        <a href={noApp('biblioteca', 'grimorio')}>{t('grimorio.obra.voltar')}</a>
      </section>
    );
  }

  const porPag = 80;
  const pagSegura = Math.min(pagina, Math.max(1, Math.ceil(entradas.length / porPag)));
  const visiveis = entradas.slice((pagSegura - 1) * porPag, pagSegura * porPag);

  return (
    <article class="grim-lexico">
      <a class="voltar" href={noApp('biblioteca', `grimorio/obra/${slug}`)}>
        {t('grimorio.feitico.voltar_obra', { obra: doc.obra.titulo_pt })}
      </a>
      <section class="painel grim-bloco">
        <h1>{t('grimorio.lexico.titulo', { obra: doc.obra.titulo_pt })}</h1>
        <form role="search" onSubmit={(e) => e.preventDefault()}>
          <label for="grim-lex-busca" class="so-leitor">
            {t('grimorio.lexico.buscar')}
          </label>
          <input
            id="grim-lex-busca"
            type="search"
            value={termo}
            placeholder={t('grimorio.lexico.buscar.exemplo')}
            onInput={(e) => {
              setTermo(e.currentTarget.value);
              setPagina(1);
            }}
          />
        </form>
        <p class="dica">{t('grimorio.lexico.contagem', { count: entradas.length })}</p>

        {visiveis.length > 0 ? (
          <>
            <div class="grim-tabela-wrap">
              <table class="grim-tabela-lexico">
                <thead>
                  <tr>
                    <th scope="col">{t('grimorio.lexico.col.termo')}</th>
                    <th scope="col">{t('grimorio.lexico.col.lingua')}</th>
                    <th scope="col">{t('grimorio.lexico.col.ipa')}</th>
                    <th scope="col">{t('grimorio.lexico.col.ocorrencias')}</th>
                  </tr>
                </thead>
                <tbody>
                  {visiveis.map((e, i) => (
                    <tr key={`${e.lingua}:${e.termo}:${i}`}>
                      <td>
                        <strong>{e.termo}</strong>
                      </td>
                      <td>{e.lingua}</td>
                      <td>
                        <code class="grim-ipa">{e.ipa}</code>
                      </td>
                      <td>
                        {e.exemplo_id ? (
                          <a href={noApp('biblioteca', `grimorio/feitico/${slug}/${encodeURIComponent(e.exemplo_id)}`)}>
                            {e.exemplo_id} ({e.ocorrencias})
                          </a>
                        ) : (
                          <span>{e.ocorrencias}</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <Paginacao pagina={pagSegura} totalItens={entradas.length} porPagina={porPag} aoMudar={setPagina} />
          </>
        ) : (
          <p class="dica">{t('grimorio.nada')}</p>
        )}
      </section>
    </article>
  );
}
