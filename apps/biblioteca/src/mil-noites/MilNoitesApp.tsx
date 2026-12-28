// SPDX-License-Identifier: MPL-2.0

/**
 * Aplicativo subordinado (livro-app) de As Mil e Uma Noites dentro da Biblioteca do Ekfrase
 * (`/biblioteca/app/mil-e-uma-noites[/<aba>]`).
 *
 * Mantém a faixa de progresso explícita para deixar claro que é uma obra monumental em andamento,
 * além de integrar o botão de inventário da Biblioteca mãe.
 */
import { identificar, lerEkfr, podeAbrir } from '@ekfrase/arquivo';
import { acervo, irPara, noApp, type Livro } from '@ekfrase/interface';
import { useEffect, useMemo, useState } from 'preact/hooks';
import { BotaoInventario } from '../App.tsx';
import { t, tr } from '../textos.ts';
import {
  CAMADAS,
  FORMATOS_DOWNLOAD,
  SERIES_DOWNLOAD,
  carregarCatalogoMn,
  gravarPrefMn,
  lerPrefMn,
  limparPacoteLocal,
  salvarPacoteLocal,
  validarPacoteMn,
  type Camada,
  type CatalogoMn,
  type MapaDownloadsMn,
  type PreferenciasLeituraMn,
  type ResumoContoMn,
  type SerieDownload,
} from './dados.ts';
import { DivisoriaNoites, SeloCrescente } from './Ornamentos.tsx';

export type AbaMn = 'salao' | 'noites' | 'arvore' | 'atlas' | 'diwan' | 'tomos' | 'atualizar';

const ABAS: readonly AbaMn[] = ['salao', 'noites', 'arvore', 'atlas', 'diwan', 'tomos', 'atualizar'];

export function MilNoitesApp({
  sub,
  livroBiblioteca,
  noInventario,
}: {
  sub: string | undefined;
  livroBiblioteca: Livro | null;
  noInventario: boolean;
}) {
  const aba: AbaMn = (ABAS as readonly string[]).includes(sub ?? '') ? (sub as AbaMn) : 'salao';
  const [catalogo, setCatalogo] = useState<CatalogoMn | null>(null);
  const [origemLocal, setOrigemLocal] = useState(false);
  const [carregando, setCarregando] = useState(true);
  const [pref, setPref] = useState<PreferenciasLeituraMn>(lerPrefMn);

  const recarregar = () => {
    setCarregando(true);
    void carregarCatalogoMn().then((res) => {
      setCatalogo(res.catalogo);
      setOrigemLocal(res.origemLocal);
      setCarregando(false);
    });
  };

  useEffect(() => {
    recarregar();
  }, []);

  const trocarCamadaPadrao = (camada: Camada) => {
    const nova: PreferenciasLeituraMn = { ...pref, modo: 'puro', camada };
    setPref(nova);
    gravarPrefMn(nova);
  };

  const abrirLeitor = (bookId: string, modo: 'puro' | 'comparar') => {
    const nova: PreferenciasLeituraMn = modo === 'comparar' ? { ...pref, modo: 'comparar' } : { ...pref, modo: 'puro' };
    setPref(nova);
    gravarPrefMn(nova);
    irPara(noApp('biblioteca', `ler/${bookId}/1`));
  };

  const stats = catalogo?.estatisticas;
  const percentualNoites = stats
    ? Math.max(0.1, Math.round((stats.noites_disponiveis / Math.max(1, stats.total_noites)) * 1000) / 10)
    : 0;
  const pctStr = stats
    ? percentualNoites.toLocaleString(tr.idioma() === 'en' ? 'en-US' : 'pt-BR', { maximumFractionDigits: 1 })
    : '0';

  return (
    <div class="mn-app">
      <nav class="mn-migalha" aria-label={t('mil-noites.voltar_biblioteca')}>
        <a href={noApp('biblioteca')}>← {t('mil-noites.voltar_biblioteca')}</a>
        <span aria-hidden="true">›</span>
        <span class="mn-migalha-selo">{t('mil-noites.colecao_especial')}</span>
        <strong>{t('mil-noites.nome')}</strong>
      </nav>

      <header class="mn-hero">
        <SeloCrescente tamanho={58} />
        <h1>{t('mil-noites.nome')}</h1>
        <p class="mn-titulo-ar" dir="rtl" lang="ar">
          {t('mil-noites.titulo_arabe')}
        </p>
        <p class="lema">{t('mil-noites.subtitulo')}</p>

        {livroBiblioteca && (
          <div class="mn-acoes">
            <BotaoInventario livro={livroBiblioteca} tem={noInventario} />
          </div>
        )}

        {stats && (
          <>
            <section class="mn-progresso-faixa" aria-label={t('mil-noites.progresso.selo')}>
              <div class="mn-progresso-topo">
                <span class="mn-progresso-selo">✦ {t('mil-noites.progresso.selo')}</span>
                <span class="mn-progresso-texto">
                  {t('mil-noites.progresso.resumo', {
                    noites: String(stats.noites_disponiveis),
                    total: String(stats.total_noites),
                    percentual: pctStr,
                    lotes: String(stats.lotes_concluidos),
                    total_lotes: String(stats.total_lotes),
                  })}
                </span>
              </div>
              <div
                class="mn-progresso-barra"
                role="progressbar"
                aria-valuenow={stats.noites_disponiveis}
                aria-valuemin={0}
                aria-valuemax={stats.total_noites}
                aria-label={t('mil-noites.progresso.selo')}
              >
                <div style={{ width: `${Math.min(100, Math.max(3, percentualNoites))}%` }} />
              </div>
              <small class="mn-progresso-nota">{t('mil-noites.progresso.nota')}</small>
            </section>

            <div class="mn-stats">
              <div class="mn-stat">
                <strong>{stats.contos_disponiveis}</strong>
                <small>{t('mil-noites.stats.contos')}</small>
              </div>
              <div class="mn-stat">
                <strong>
                  {stats.noites_disponiveis} / {stats.total_noites}
                </strong>
                <small>{t('mil-noites.stats.noites')}</small>
              </div>
              <div class="mn-stat">
                <strong>{stats.poemas}</strong>
                <small>{t('mil-noites.stats.poemas')}</small>
              </div>
              <div class="mn-stat">
                <strong>{stats.notas}</strong>
                <small>{t('mil-noites.stats.notas')}</small>
              </div>
            </div>
          </>
        )}
      </header>

      <nav class="mn-abas" aria-label={t('mil-noites.nome')}>
        {ABAS.map((a) => (
          <a
            key={a}
            class="mn-aba"
            aria-current={aba === a ? 'page' : undefined}
            href={a === 'salao' ? noApp('biblioteca', 'mil-e-uma-noites') : noApp('biblioteca', `mil-e-uma-noites/${a}`)}
          >
            {t(`mil-noites.aba.${a}`)}
          </a>
        ))}
      </nav>

      <DivisoriaNoites />

      {carregando ? (
        <p class="carregando">{t('nucleo.carregando')}</p>
      ) : !catalogo ? (
        <section class="mn-painel">
          <p class="erro">{t('biblioteca.nao_achado')}</p>
        </section>
      ) : aba === 'salao' ? (
        <Salao catalogo={catalogo} pref={pref} trocarCamada={trocarCamadaPadrao} abrirLeitor={abrirLeitor} />
      ) : aba === 'noites' ? (
        <CalendarioNoites catalogo={catalogo} abrirLeitor={abrirLeitor} />
      ) : aba === 'arvore' ? (
        <ArvoreContos catalogo={catalogo} abrirLeitor={abrirLeitor} />
      ) : aba === 'atlas' ? (
        <AtlasNoites catalogo={catalogo} camadaPadrao={pref.camada} abrirLeitor={abrirLeitor} />
      ) : aba === 'diwan' ? (
        <DiwanPoemas catalogo={catalogo} abrirLeitor={abrirLeitor} />
      ) : aba === 'tomos' ? (
        <EstanteTomos catalogo={catalogo} camadaPadrao={pref.camada} />
      ) : (
        <AtualizarAcervo origemLocal={origemLocal} aoAtualizar={recarregar} />
      )}
    </div>
  );
}

function Salao({
  catalogo,
  pref,
  trocarCamada,
  abrirLeitor,
}: {
  catalogo: CatalogoMn;
  pref: PreferenciasLeituraMn;
  trocarCamada: (c: Camada) => void;
  abrirLeitor: (bookId: string, modo: 'puro' | 'comparar') => void;
}) {
  const [termo, setTermo] = useState('');
  const filtrados = useMemo(() => {
    const q = acervo.normalizar(termo);
    if (!q) return catalogo.contos;
    return catalogo.contos.filter((c) => {
      const hay = acervo.normalizar(
        `${c.titulo_pt} ${c.transliteracao_titulo ?? ''} ${c.resumo_pt} ${c.personagens.join(' ')} ${c.lugares.join(' ')} ${c.temas.join(' ')} ${c.noites.join(' ')}`,
      );
      return hay.includes(q);
    });
  }, [catalogo.contos, termo]);

  return (
    <section class="mn-painel">
      <form class="bib-busca" role="search" onSubmit={(e) => e.preventDefault()}>
        <label for="mn-busca" class="so-leitor">
          {t('mil-noites.buscar.rotulo')}
        </label>
        <input
          id="mn-busca"
          type="search"
          value={termo}
          placeholder={t('mil-noites.buscar.placeholder')}
          onInput={(e) => setTermo(e.currentTarget.value)}
        />
      </form>

      <div>
        <p class="dica">{t('mil-noites.camada.rotulo')}</p>
        <div class="bib-chips" role="group" aria-label={t('mil-noites.camada.rotulo')}>
          {CAMADAS.map((c) => (
            <button
              key={c}
              type="button"
              class="chip pequeno"
              aria-pressed={pref.camada === c}
              onClick={() => trocarCamada(c)}
            >
              {t(`mil-noites.camada.${c}`)}
            </button>
          ))}
        </div>
      </div>

      <h2>{t('mil-noites.contos.titulo')}</h2>
      {filtrados.length === 0 ? (
        <p class="dica">{t('mil-noites.contos.vazio')}</p>
      ) : (
        <div class="mn-grade">
          {filtrados.map((c) => (
            <CartaoConto key={c.slug} conto={c} camadaPadrao={pref.camada} abrirLeitor={abrirLeitor} />
          ))}
        </div>
      )}
    </section>
  );
}

function serieInicial(camada: Camada): SerieDownload {
  return camada === 'poetica' ? 'poetica' : 'semantica';
}

function CaixaDownloads({
  downloads,
  camadaPadrao,
  rotulo,
  abertoInicial = false,
}: {
  downloads: MapaDownloadsMn;
  camadaPadrao: Camada;
  rotulo: string;
  abertoInicial?: boolean;
}) {
  const [serie, setSerie] = useState<SerieDownload>(() => serieInicial(camadaPadrao));
  useEffect(() => {
    setSerie(serieInicial(camadaPadrao));
  }, [camadaPadrao]);

  const seriesDisp = SERIES_DOWNLOAD.filter((s) => downloads[s] && Object.keys(downloads[s]!).length > 0);
  if (seriesDisp.length === 0) return null;
  const serieEfetiva = seriesDisp.includes(serie) ? serie : seriesDisp[0]!;
  const arqs = downloads[serieEfetiva] ?? {};

  return (
    <details class="mn-dl-details" open={abertoInicial}>
      <summary>{rotulo}</summary>
      <div class="mn-dl-corpo">
        <div class="mn-dl-series" role="group" aria-label={t('mil-noites.baixar.serie')}>
          {seriesDisp.map((s) => (
            <button
              key={s}
              type="button"
              class="chip pequeno"
              aria-pressed={serieEfetiva === s}
              onClick={() => setSerie(s)}
            >
              {t(`mil-noites.camada.${s}`)}
            </button>
          ))}
        </div>
        <div class="mn-acoes">
          {FORMATOS_DOWNLOAD.filter((ext) => Boolean(arqs[ext])).map((ext) => (
            <a key={ext} class="botao pequeno mn-dl-btn" href={`${acervo.ACERVO}${arqs[ext]}`} download>
              {t(`biblioteca.formato.${ext}`)}
            </a>
          ))}
        </div>
      </div>
    </details>
  );
}

function CartaoConto({
  conto,
  camadaPadrao,
  abrirLeitor,
}: {
  conto: ResumoContoMn;
  camadaPadrao: Camada;
  abrirLeitor: (bookId: string, modo: 'puro' | 'comparar') => void;
}) {
  const noitesLabel =
    conto.noites.length === 1 && conto.noites[0] === 0
      ? t('mil-noites.noites.prologo')
      : `${Math.min(...conto.noites)}–${Math.max(...conto.noites)}`;
  return (
    <article class="mn-card">
      <div class="mn-meta">
        <span class="mn-tag">{conto.codigo}</span>
        <span class="mn-tag">{noitesLabel}</span>
        <span class="mn-tag">{t('mil-noites.arvore.nivel', { n: String(conto.nivel_encaixe) })}</span>
      </div>
      <h3>{conto.titulo_pt}</h3>
      <p class="mn-card-ar" dir="rtl" lang="ar">
        {conto.titulo_ar}
      </p>
      <p>{conto.resumo_pt}</p>
      <p class="dica">{t('mil-noites.colacao.fonte', { fonte: conto.fonte_base })}</p>
      <div class="mn-acoes">
        <button type="button" class="botao principal pequeno" onClick={() => abrirLeitor(conto.book_id, 'puro')}>
          {t('mil-noites.ler_conto')}
        </button>
        <button type="button" class="botao pequeno" onClick={() => abrirLeitor(conto.book_id, 'comparar')}>
          {t('mil-noites.ler_comparado')}
        </button>
      </div>
      {conto.downloads && (
        <CaixaDownloads
          downloads={conto.downloads}
          camadaPadrao={camadaPadrao}
          rotulo={t('mil-noites.baixar.conto')}
        />
      )}
    </article>
  );
}

function CalendarioNoites({
  catalogo,
  abrirLeitor,
}: {
  catalogo: CatalogoMn;
  abrirLeitor: (bookId: string, modo: 'puro' | 'comparar') => void;
}) {
  const [tomoSel, setTomoSel] = useState<number>(1);
  const tomo = catalogo.tomos.find((x) => x.numero === tomoSel) ?? catalogo.tomos[0]!;
  const noites = useMemo(() => {
    const arr: number[] = [];
    for (let n = tomo.noite_inicio; n <= tomo.noite_fim; n++) arr.push(n);
    return arr;
  }, [tomo]);

  return (
    <section class="mn-painel">
      <h2>{t('mil-noites.noites.titulo')}</h2>
      <p class="dica">{t('mil-noites.noites.descricao')}</p>
      <div class="bib-chips" role="group" aria-label={t('mil-noites.noites.filtro_tomo')}>
        {catalogo.tomos.map((tm) => (
          <button
            key={tm.numero}
            type="button"
            class="chip pequeno"
            aria-pressed={tomoSel === tm.numero}
            onClick={() => setTomoSel(tm.numero)}
          >
            {tm.romano} · {tm.noites}
          </button>
        ))}
      </div>
      <p>
        <strong>{tomo.titulo}</strong> · {tomo.resumo}
      </p>
      <div class="mn-noites-grid">
        {noites.map((n) => {
          const lista = catalogo.noites_mapa[String(n)];
          const label = n === 0 ? t('mil-noites.noites.prologo') : t('mil-noites.noites.noite', { n: String(n) });
          if (lista && lista.length > 0) {
            return (
              <button
                key={n}
                type="button"
                class="mn-noite-cel ativa"
                title={lista.map((x) => x.titulo_pt).join(' / ')}
                onClick={() => abrirLeitor(lista[0]!.book_id, 'puro')}
              >
                {label}
              </button>
            );
          }
          return (
            <span key={n} class="mn-noite-cel" title={t('mil-noites.noites.em_breve')}>
              {label}
            </span>
          );
        })}
      </div>
    </section>
  );
}

function ArvoreContos({
  catalogo,
  abrirLeitor,
}: {
  catalogo: CatalogoMn;
  abrirLeitor: (bookId: string, modo: 'puro' | 'comparar') => void;
}) {
  return (
    <section class="mn-painel">
      <h2>{t('mil-noites.arvore.titulo')}</h2>
      <p class="dica">{t('mil-noites.arvore.descricao')}</p>
      {catalogo.contos.map((c) => (
        <div key={c.slug} class={`mn-arvore-no nivel-${Math.min(2, c.nivel_encaixe)}`}>
          <div class="mn-meta">
            <span class="mn-tag">{t('mil-noites.arvore.nivel', { n: String(c.nivel_encaixe) })}</span>
            <span>{t('mil-noites.arvore.narrador', { nome: c.narrador })}</span>
            <span>·</span>
            <span>{t('mil-noites.arvore.ouvinte', { nome: c.ouvinte })}</span>
          </div>
          <strong>{c.titulo_pt}</strong>
          <div class="mn-acoes">
            <button type="button" class="botao principal pequeno" onClick={() => abrirLeitor(c.book_id, 'puro')}>
              {t('mil-noites.ler_conto')}
            </button>
            <button type="button" class="botao pequeno" onClick={() => abrirLeitor(c.book_id, 'comparar')}>
              {t('mil-noites.ler_comparado')}
            </button>
          </div>
        </div>
      ))}
    </section>
  );
}

function AtlasNoites({
  catalogo,
  camadaPadrao,
  abrirLeitor,
}: {
  catalogo: CatalogoMn;
  camadaPadrao: Camada;
  abrirLeitor: (bookId: string, modo: 'puro' | 'comparar') => void;
}) {
  const [slugsSel, setSlugsSel] = useState<string[] | null>(null);
  const contosSel = useMemo(() => {
    if (!slugsSel) return [];
    const set = new Set(slugsSel);
    return catalogo.contos.filter((c) => set.has(c.slug));
  }, [catalogo.contos, slugsSel]);

  return (
    <section class="mn-painel">
      <h2>{t('mil-noites.atlas.titulo')}</h2>
      <h3>{t('mil-noites.atlas.personagens')}</h3>
      <div class="bib-chips">
        {catalogo.atlas.personagens.map((p) => (
          <button key={p.nome} type="button" class="chip pequeno" onClick={() => setSlugsSel(p.contos)}>
            {p.nome} <small>{p.contos.length}</small>
          </button>
        ))}
      </div>
      <h3>{t('mil-noites.atlas.lugares')}</h3>
      <div class="bib-chips">
        {catalogo.atlas.lugares.map((l) => (
          <button key={l.nome} type="button" class="chip pequeno" onClick={() => setSlugsSel(l.contos)}>
            {l.nome} <small>{l.contos.length}</small>
          </button>
        ))}
      </div>
      <h3>{t('mil-noites.atlas.temas')}</h3>
      <div class="bib-chips">
        {catalogo.atlas.temas.map((tm) => (
          <button key={tm.nome} type="button" class="chip pequeno" onClick={() => setSlugsSel(tm.contos)}>
            {tm.nome} <small>{tm.contos.length}</small>
          </button>
        ))}
      </div>
      {contosSel.length > 0 && (
        <div class="mn-grade">
          {contosSel.map((c) => (
            <CartaoConto key={c.slug} conto={c} camadaPadrao={camadaPadrao} abrirLeitor={abrirLeitor} />
          ))}
        </div>
      )}
    </section>
  );
}

function DiwanPoemas({
  catalogo,
  abrirLeitor,
}: {
  catalogo: CatalogoMn;
  abrirLeitor: (bookId: string, modo: 'puro' | 'comparar') => void;
}) {
  const [termo, setTermo] = useState('');
  const lista = useMemo(() => {
    const q = acervo.normalizar(termo);
    if (!q) return catalogo.diwan;
    return catalogo.diwan.filter((p) =>
      acervo.normalizar(
        `${p.conto_titulo} ${p.metro_arabe} ${p.rima_arabe} ${p.versos.map((v) => `${v.semantica} ${v.poetica}`).join(' ')}`,
      ).includes(q),
    );
  }, [catalogo.diwan, termo]);

  return (
    <section class="mn-painel">
      <h2>{t('mil-noites.diwan.titulo')}</h2>
      <p class="dica">{t('mil-noites.diwan.descricao')}</p>
      <form class="bib-busca" role="search" onSubmit={(e) => e.preventDefault()}>
        <label for="mn-diwan-busca" class="so-leitor">
          {t('mil-noites.buscar.rotulo')}
        </label>
        <input
          id="mn-diwan-busca"
          type="search"
          value={termo}
          placeholder={t('mil-noites.buscar.placeholder')}
          onInput={(e) => setTermo(e.currentTarget.value)}
        />
      </form>
      {lista.length === 0 ? (
        <p class="dica">{t('mil-noites.diwan.vazio')}</p>
      ) : (
        lista.map((p) => (
          <article key={p.id} class="mn-poema-card">
            <div class="mn-meta">
              <strong>{p.conto_titulo}</strong>
              {p.metro_arabe && <span class="mn-tag">{t('mil-noites.diwan.metro', { metro: p.metro_arabe })}</span>}
              {p.rima_arabe && <span class="mn-tag">{t('mil-noites.diwan.rima', { rima: p.rima_arabe })}</span>}
            </div>
            <div class="mn-poema-cols">
              <div class="mn-poema-col">
                <h4>{t('mil-noites.camada.arabe')}</h4>
                {p.versos.map((v, i) => (
                  <p key={i} class="arabic-text" dir="rtl" lang="ar">
                    {v.ar_sadr} ✦ {v.ar_ajuz}
                  </p>
                ))}
              </div>
              <div class="mn-poema-col">
                <h4>{t('mil-noites.camada.semantica')}</h4>
                {p.versos.map((v, i) => (
                  <p key={i}>{v.semantica}</p>
                ))}
              </div>
              <div class="mn-poema-col">
                <h4>{t('mil-noites.camada.poetica')}</h4>
                {p.versos.map((v, i) => (
                  <p key={i}>{v.poetica}</p>
                ))}
              </div>
            </div>
            <div class="mn-acoes">
              <button type="button" class="botao pequeno" onClick={() => abrirLeitor(p.book_id, 'comparar')}>
                {t('mil-noites.diwan.ir_conto')}
              </button>
            </div>
          </article>
        ))
      )}
    </section>
  );
}

function EstanteTomos({ catalogo, camadaPadrao }: { catalogo: CatalogoMn; camadaPadrao: Camada }) {
  const series: ReadonlyArray<{ chave: SerieDownload; rotulo: string }> = [
    { chave: 'semantica', rotulo: t('mil-noites.tomos.serie_semantica') },
    { chave: 'poetica', rotulo: t('mil-noites.tomos.serie_poetica') },
  ];
  const contosPorSlug = useMemo(() => {
    const mapa = new Map<string, ResumoContoMn>();
    for (const c of catalogo.contos) mapa.set(c.slug, c);
    return mapa;
  }, [catalogo.contos]);

  return (
    <section class="mn-painel">
      <h2>{t('mil-noites.tomos.titulo')}</h2>
      <p class="dica">{t('mil-noites.tomos.descricao')}</p>
      <div class="mn-grade">
        {catalogo.tomos.map((tm) => {
          const temDl = Boolean(tm.completo) && Object.keys(tm.downloads).length > 0;
          const contosTomo = tm.contos_disponiveis
            .map((s) => contosPorSlug.get(s))
            .filter((x): x is ResumoContoMn => Boolean(x && x.downloads));
          return (
            <article key={tm.numero} class="mn-card">
              <div class="mn-meta">
                <span class="mn-tag">{t('mil-noites.tomo.rotulo', { romano: tm.romano })}</span>
                <span class="mn-tag">{tm.noites}</span>
                {typeof tm.lotes_totais === 'number' && tm.lotes_totais > 0 && (
                  <span class="mn-tag">
                    {t('mil-noites.tomo.lotes', {
                      concluidos: String(tm.lotes_concluidos ?? 0),
                      totais: String(tm.lotes_totais),
                    })}
                  </span>
                )}
              </div>
              <h3>{tm.titulo}</h3>
              <p>{tm.resumo}</p>
              {temDl ? (
                <div>
                  <p class="dica">
                    <strong>{t('mil-noites.tomos.downloads')}</strong>
                  </p>
                  {series.map((s) => {
                    const arqs = tm.downloads[s.chave];
                    if (!arqs) return null;
                    return (
                      <div key={s.chave} class="mn-serie-bloco">
                        <small>{s.rotulo}</small>
                        <div class="mn-acoes">
                          {FORMATOS_DOWNLOAD.filter((ext) => Boolean(arqs[ext])).map((ext) => (
                            <a key={ext} class="botao pequeno mn-dl-btn" href={`${acervo.ACERVO}${arqs[ext]}`} download>
                              {t(`biblioteca.formato.${ext}`)}
                            </a>
                          ))}
                        </div>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <p class="dica">
                  {typeof tm.lotes_totais === 'number' && tm.lotes_totais > 0
                    ? t('mil-noites.tomos.em_producao_progresso', {
                        concluidos: String(tm.lotes_concluidos ?? 0),
                        totais: String(tm.lotes_totais),
                      })
                    : t('mil-noites.tomos.em_producao')}
                </p>
              )}
              {contosTomo.length > 0 && (
                <details class="mn-dl-details">
                  <summary>{t('mil-noites.tomos.contos_do_tomo', { n: String(contosTomo.length) })}</summary>
                  <div class="mn-tomo-contos-dl">
                    {contosTomo.map((c) => (
                      <div key={c.slug} class="mn-tomo-conto-item">
                        <strong>
                          {c.codigo} · {c.titulo_pt}
                        </strong>
                        {c.downloads && (
                          <CaixaDownloads
                            downloads={c.downloads}
                            camadaPadrao={camadaPadrao}
                            rotulo={t('mil-noites.baixar.leitor')}
                            abertoInicial
                          />
                        )}
                      </div>
                    ))}
                  </div>
                </details>
              )}
            </article>
          );
        })}
      </div>
    </section>
  );
}

function AtualizarAcervo({ origemLocal, aoAtualizar }: { origemLocal: boolean; aoAtualizar: () => void }) {
  const [msg, setMsg] = useState('');
  const [erro, setErro] = useState('');

  const importar = async (file: File) => {
    setMsg('');
    setErro('');
    try {
      const bytes = new Uint8Array(await file.arrayBuffer());
      let jsonBruto: unknown;
      if (file.name.toLowerCase().endsWith('.json')) {
        jsonBruto = JSON.parse(new TextDecoder().decode(bytes));
      } else {
        const id = identificar(bytes);
        if (!id.ok) {
          setErro(t('mil-noites.atualizar.erro', { motivo: id.erro }));
          return;
        }
        const v = podeAbrir('biblioteca', id.envelope);
        if (!v.abre || id.envelope.tipo !== 'colecao-mil-noites') {
          setErro(t('mil-noites.atualizar.erro', { motivo: v.abre ? id.envelope.tipo : v.motivo }));
          return;
        }
        const arq = lerEkfr(bytes);
        const payload = arq.arquivos['acervo.json'];
        if (!payload) {
          setErro(t('mil-noites.atualizar.erro', { motivo: 'acervo.json' }));
          return;
        }
        jsonBruto = JSON.parse(new TextDecoder().decode(payload));
      }
      const pacote = validarPacoteMn(jsonBruto);
      if (!pacote) {
        setErro(t('mil-noites.atualizar.erro', { motivo: 'schema' }));
        return;
      }
      await salvarPacoteLocal(pacote);
      const st = pacote.catalogo.estatisticas;
      setMsg(
        t('mil-noites.atualizar.sucesso', {
          contos: String(st.contos_disponiveis),
          poemas: String(st.poemas),
          notas: String(st.notas),
        }),
      );
      aoAtualizar();
    } catch (e) {
      setErro(t('mil-noites.atualizar.erro', { motivo: e instanceof Error ? e.message : 'erro' }));
    }
  };

  return (
    <section class="mn-painel">
      <h2>{t('mil-noites.atualizar.titulo')}</h2>
      <p>{t('mil-noites.atualizar.descricao')}</p>
      <p class="dica">{t(origemLocal ? 'mil-noites.atualizar.origem_local' : 'mil-noites.atualizar.origem_embutido')}</p>
      <div class="mn-acoes">
        <label class="botao principal">
          {t('mil-noites.atualizar.escolher')}
          <input
            type="file"
            accept=".ekfr,.json"
            hidden
            onChange={(e) => {
              const f = e.currentTarget.files?.[0];
              e.currentTarget.value = '';
              if (f) void importar(f);
            }}
          />
        </label>
        {origemLocal && (
          <button
            type="button"
            class="botao"
            onClick={() => {
              void limparPacoteLocal().then(() => {
                setMsg('');
                aoAtualizar();
              });
            }}
          >
            {t('mil-noites.atualizar.restaurar')}
          </button>
        )}
      </div>
      {msg && <p>{msg}</p>}
      {erro && <p class="erro">{erro}</p>}
    </section>
  );
}
