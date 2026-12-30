// SPDX-License-Identifier: MPL-2.0

/**
 * Editor de feitiços e rituais do Livro das Sombras, com formatação automática em tempo real.
 */
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { t } from '../textos.ts';
import {
  agruparPorSecao,
  formatarMaterialPartes,
  formatarNotasLinhas,
  formatarPassoSegmentos,
  formatarTimer,
  lerEncantamento,
  lerMateriais,
  lerPassos,
  lerRitualColado,
} from './formatadorRitual.ts';
import type { FeiticoPessoal } from './sombras.ts';

const MOMENTOS_SUGERIDOS = [
  'Lua Nova',
  'Lua Crescente',
  'Lua Cheia',
  'Lua Minguante',
  'Ao amanhecer (Aurora)',
  'Ao meio-dia',
  'Ao crepúsculo',
  'À meia-noite',
  'Qualquer momento',
];

function dividirLista(texto: string): string[] {
  return texto
    .split(/[,;\n]+/)
    .map((s) => s.trim())
    .filter(Boolean);
}

export function EditorSombras({
  inicial,
  ehNovo,
  categoriasSugeridas,
  aoSalvar,
  aoConcluir,
  aoCancelar,
}: {
  inicial: FeiticoPessoal;
  ehNovo: boolean;
  categoriasSugeridas: readonly string[];
  aoSalvar: (atualizado: FeiticoPessoal, base?: FeiticoPessoal) => void;
  aoConcluir: (salvo: FeiticoPessoal) => void;
  aoCancelar: () => void;
}) {
  const [titulo, setTitulo] = useState(inicial.titulo);
  const [tituloOriginal, setTituloOriginal] = useState(inicial.tituloOriginal);
  const [categoria, setCategoria] = useState(inicial.categoria);
  const [momentoRitual, setMomentoRitual] = useState(inicial.momentoRitual);
  const [fonte, setFonte] = useState(inicial.fonte);
  const [entidadesTxt, setEntidadesTxt] = useState(inicial.entidades.join(', '));
  const [tagsTxt, setTagsTxt] = useState(inicial.tags.join(', '));
  const [materiaisTexto, setMateriaisTexto] = useState(inicial.materiaisTexto);
  const [passosTexto, setPassosTexto] = useState(inicial.passosTexto);
  const [encantamentoTexto, setEncantamentoTexto] = useState(inicial.encantamentoTexto);
  const [notasPessoais, setNotasPessoais] = useState(inicial.notasPessoais);

  const [erro, setErro] = useState<string | null>(null);
  const [estadoAuto, setEstadoAuto] = useState<'idle' | 'salvando' | 'salvo'>('idle');
  const [mostrarColar, setMostrarColar] = useState(false);
  const [textoColar, setTextoColar] = useState('');

  const montadoRef = useRef(false);
  const timerAutoRef = useRef<number | null>(null);

  const entidades = useMemo(() => dividirLista(entidadesTxt), [entidadesTxt]);
  const tags = useMemo(() => dividirLista(tagsTxt), [tagsTxt]);
  const materiaisParsed = useMemo(() => lerMateriais(materiaisTexto), [materiaisTexto]);
  const gruposMateriais = useMemo(() => agruparPorSecao(materiaisParsed), [materiaisParsed]);
  const passosParsed = useMemo(() => lerPassos(passosTexto), [passosTexto]);
  const gruposPassos = useMemo(() => agruparPorSecao(passosParsed), [passosParsed]);
  const encantamentoParsed = useMemo(() => lerEncantamento(encantamentoTexto), [encantamentoTexto]);
  const notasParsed = useMemo(() => formatarNotasLinhas(notasPessoais), [notasPessoais]);

  const montarRegistro = (): FeiticoPessoal => ({
    ...inicial,
    titulo: titulo.trim(),
    tituloOriginal: tituloOriginal.trim(),
    categoria: categoria.trim(),
    momentoRitual: momentoRitual.trim(),
    fonte: fonte.trim(),
    entidades,
    tags,
    materiaisTexto,
    passosTexto,
    encantamentoTexto,
    notasPessoais,
    atualizadoEm: new Date().toISOString(),
  });

  // o que esta tela mostrou ou salvou por último: o que não mudou desde então pode ter mudado em outro aparelho, e não se grava
  const baseRef = useRef<FeiticoPessoal | null>(null);
  baseRef.current ??= montarRegistro();
  const salvar = (registro: FeiticoPessoal) => {
    aoSalvar(registro, ehNovo ? undefined : (baseRef.current ?? undefined));
    baseRef.current = registro;
  };

  useEffect(() => {
    if (ehNovo) return;
    if (!montadoRef.current) {
      montadoRef.current = true;
      return;
    }
    if (!titulo.trim()) return;
    setEstadoAuto('salvando');
    if (timerAutoRef.current !== null) window.clearTimeout(timerAutoRef.current);
    timerAutoRef.current = window.setTimeout(() => {
      salvar(montarRegistro());
      setEstadoAuto('salvo');
    }, 550);
    return () => {
      if (timerAutoRef.current !== null) window.clearTimeout(timerAutoRef.current);
    };
  }, [titulo, tituloOriginal, categoria, momentoRitual, fonte, entidadesTxt, tagsTxt, materiaisTexto, passosTexto, encantamentoTexto, notasPessoais]);

  const aoSubmeter = (e: Event) => {
    e.preventDefault();
    if (!titulo.trim()) {
      setErro(t('grimorio.sombras.editor.erro_titulo'));
      return;
    }
    setErro(null);
    if (timerAutoRef.current !== null) window.clearTimeout(timerAutoRef.current);
    const registro = montarRegistro();
    salvar(registro);
    aoConcluir(registro);
  };

  const aplicarColar = () => {
    if (!textoColar.trim()) return;
    const r = lerRitualColado(textoColar);
    if (r.titulo && !titulo.trim()) setTitulo(r.titulo);
    if (r.momentoRitual && !momentoRitual.trim()) setMomentoRitual(r.momentoRitual);
    if (r.materiaisTexto) setMateriaisTexto((v) => (v.trim() ? `${v.trim()}\n${r.materiaisTexto}` : r.materiaisTexto));
    if (r.passosTexto) setPassosTexto((v) => (v.trim() ? `${v.trim()}\n${r.passosTexto}` : r.passosTexto));
    if (r.encantamentoTexto) setEncantamentoTexto((v) => (v.trim() ? `${v.trim()}\n\n${r.encantamentoTexto}` : r.encantamentoTexto));
    if (r.notasPessoais) setNotasPessoais((v) => (v.trim() ? `${v.trim()}\n${r.notasPessoais}` : r.notasPessoais));
    setTextoColar('');
    setMostrarColar(false);
  };

  let contadorPasso = 0;

  return (
    <article class="grim-editor-wrap">
      <div class="grim-leitor-barra">
        <button type="button" class="botao pequeno" onClick={aoCancelar}>
          {t('grimorio.sombras.voltar')}
        </button>
        <div class="grim-leitor-controles">
          <button type="button" class="botao pequeno" aria-expanded={mostrarColar} onClick={() => setMostrarColar((v) => !v)}>
            {t('grimorio.sombras.editor.colar_btn')}
          </button>
        </div>
      </div>

      <header class="painel grim-bloco">
        <h1>{ehNovo ? t('grimorio.sombras.editor.novo_titulo') : t('grimorio.sombras.editor.editar_titulo')}</h1>
        <p class="dica">{t('grimorio.sombras.editor.subtitulo')}</p>
        {inicial.origemGrimorio && (
          <p class="grim-origem-aviso">
            {t('grimorio.sombras.origem_adaptado', {
              obra: inicial.origemGrimorio.obraTitulo,
              id: inicial.origemGrimorio.feiticoId,
            })}
          </p>
        )}
      </header>

      {mostrarColar && (
        <section class="painel grim-bloco grim-colar-caixa">
          <h2>{t('grimorio.sombras.colar.titulo')}</h2>
          <p class="dica">{t('grimorio.sombras.colar.descricao')}</p>
          <textarea rows={9} value={textoColar} placeholder={t('grimorio.sombras.colar.placeholder')} onInput={(e) => setTextoColar(e.currentTarget.value)} />
          <div class="acoes">
            <button type="button" class="botao principal pequeno" disabled={!textoColar.trim()} onClick={aplicarColar}>
              {t('grimorio.sombras.colar.aplicar')}
            </button>
            <button type="button" class="botao pequeno" onClick={() => setMostrarColar(false)}>
              {t('grimorio.sombras.editor.cancelar')}
            </button>
          </div>
        </section>
      )}

      <form class="grim-editor-form" onSubmit={aoSubmeter} noValidate>
        <section class="painel grim-bloco">
          <h2>{t('grimorio.sombras.editor.identificacao')}</h2>
          <div class="grim-editor-grid-2">
            <label>
              <span>{t('grimorio.sombras.editor.campo_titulo')}</span>
              <input
                type="text"
                required
                maxLength={160}
                value={titulo}
                placeholder={t('grimorio.sombras.editor.campo_titulo_ex')}
                onInput={(e) => {
                  setTitulo(e.currentTarget.value);
                  if (erro) setErro(null);
                }}
              />
            </label>
            <label>
              <span>{t('grimorio.sombras.editor.campo_subtitulo')}</span>
              <input type="text" maxLength={180} value={tituloOriginal} placeholder={t('grimorio.sombras.editor.campo_subtitulo_ex')} onInput={(e) => setTituloOriginal(e.currentTarget.value)} />
            </label>
          </div>

          <div class="grim-editor-grid-3">
            <label>
              <span>{t('grimorio.feitico.categoria')}</span>
              <input type="text" list="grim-cats-lista" maxLength={80} value={categoria} placeholder={t('grimorio.sombras.editor.campo_cat_ex')} onInput={(e) => setCategoria(e.currentTarget.value)} />
              <datalist id="grim-cats-lista">
                {categoriasSugeridas.map((c) => (
                  <option key={c} value={c} />
                ))}
              </datalist>
            </label>

            <label>
              <span>{t('grimorio.feitico.momento')}</span>
              <input type="text" list="grim-momentos-lista" maxLength={120} value={momentoRitual} placeholder={t('grimorio.sombras.editor.campo_momento_ex')} onInput={(e) => setMomentoRitual(e.currentTarget.value)} />
              <datalist id="grim-momentos-lista">
                {MOMENTOS_SUGERIDOS.map((m) => (
                  <option key={m} value={m} />
                ))}
              </datalist>
            </label>

            <label>
              <span>{t('grimorio.feitico.fonte')}</span>
              <input type="text" maxLength={240} value={fonte} placeholder={t('grimorio.sombras.editor.campo_fonte_ex')} onInput={(e) => setFonte(e.currentTarget.value)} />
            </label>
          </div>

          <div class="grim-editor-grid-2">
            <label>
              <span>{t('grimorio.feitico.entidades')}</span>
              <input type="text" maxLength={240} value={entidadesTxt} placeholder={t('grimorio.sombras.editor.campo_entidades_ex')} onInput={(e) => setEntidadesTxt(e.currentTarget.value)} />
            </label>
            <label>
              <span>{t('grimorio.feitico.tags')}</span>
              <input type="text" maxLength={240} value={tagsTxt} placeholder={t('grimorio.sombras.editor.campo_tags_ex')} onInput={(e) => setTagsTxt(e.currentTarget.value)} />
            </label>
          </div>
        </section>

        <section class="painel grim-bloco">
          <div class="grim-editor-secao-topo">
            <h2>{t('grimorio.feitico.materiais')}</h2>
            <span class="dica">{t('grimorio.sombras.editor.materiais_dica')}</span>
          </div>
          <div class="grim-editor-par">
            <textarea rows={8} value={materiaisTexto} placeholder={t('grimorio.sombras.editor.materiais_ex')} onInput={(e) => setMateriaisTexto(e.currentTarget.value)} />
            <div class="grim-previa" aria-live="polite">
              <div class="grim-previa-rotulo">{t('grimorio.sombras.editor.previa')}</div>
              {materiaisParsed.length === 0 ? (
                <p class="dica">{t('grimorio.sombras.editor.previa_materiais_vazia')}</p>
              ) : (
                gruposMateriais.map((g, gi) => (
                  <div key={gi} class="grim-previa-grupo">
                    {g.secao && <h3 class="grim-ritual-secao">{g.secao}</h3>}
                    <ul class="grim-ritual-materiais">
                      {g.itens.map((it, ii) => {
                        const p = formatarMaterialPartes(it, true);
                        return (
                          <li key={ii} class={it.opcional ? 'opcional' : undefined}>
                            {p.medida && (
                              <span class="grim-medida">
                                {p.medida} {p.preposicao}
                              </span>
                            )}
                            <strong>{p.nome}</strong>
                            {p.nota && <em class="grim-mat-nota"> ({p.nota})</em>}
                          </li>
                        );
                      })}
                    </ul>
                  </div>
                ))
              )}
            </div>
          </div>
        </section>

        <section class="painel grim-bloco">
          <div class="grim-editor-secao-topo">
            <h2>{t('grimorio.sombras.editor.passos_titulo')}</h2>
            <span class="dica">{t('grimorio.sombras.editor.passos_dica')}</span>
          </div>
          <div class="grim-editor-par">
            <textarea rows={9} value={passosTexto} placeholder={t('grimorio.sombras.editor.passos_ex')} onInput={(e) => setPassosTexto(e.currentTarget.value)} />
            <div class="grim-previa" aria-live="polite">
              <div class="grim-previa-rotulo">{t('grimorio.sombras.editor.previa')}</div>
              {passosParsed.length === 0 ? (
                <p class="dica">{t('grimorio.sombras.editor.previa_passos_vazia')}</p>
              ) : (
                gruposPassos.map((g, gi) => {
                  const inicio = contadorPasso + 1;
                  contadorPasso += g.itens.length;
                  return (
                    <div key={gi} class="grim-previa-grupo">
                      {g.secao && <h3 class="grim-ritual-secao">{g.secao}</h3>}
                      <ol class="grim-ritual-passos" start={inicio}>
                        {g.itens.map((passo, pi) => {
                          const segs = formatarPassoSegmentos(passo.texto, materiaisParsed, entidades);
                          return (
                            <li key={pi}>
                              <span>
                                {segs.map((s, si) => (s.negrito ? <strong key={si}>{s.texto}</strong> : <span key={si}>{s.texto}</span>))}
                              </span>
                              {passo.timerSeg && <span class="grim-timer-badge">⏱ {formatarTimer(passo.timerSeg)}</span>}
                            </li>
                          );
                        })}
                      </ol>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </section>

        <section class="painel grim-bloco">
          <div class="grim-editor-secao-topo">
            <h2>{t('grimorio.feitico.encantamento')}</h2>
            <span class="dica">{t('grimorio.sombras.editor.enc_dica')}</span>
          </div>
          <div class="grim-editor-par">
            <textarea rows={7} value={encantamentoTexto} placeholder={t('grimorio.sombras.editor.enc_ex')} onInput={(e) => setEncantamentoTexto(e.currentTarget.value)} />
            <div class="grim-previa" aria-live="polite">
              <div class="grim-previa-rotulo">{t('grimorio.sombras.editor.previa')}</div>
              {encantamentoParsed.versos.length === 0 ? (
                <p class="dica">{t('grimorio.sombras.editor.previa_enc_vazia')}</p>
              ) : encantamentoParsed.bilingue ? (
                <div class="grim-previa-versos-bi">
                  {encantamentoParsed.versos.map((v, vi) => (
                    <div key={vi} class={v.stanza_start && vi > 0 ? 'grim-previa-verso nova-estrofe' : 'grim-previa-verso'}>
                      <div>
                        <strong class="grim-verso-orig">{v.original}</strong>
                        {v.transliteracao && <div class="grim-translit">{v.transliteracao}</div>}
                        {v.ipa && <code class="grim-ipa">{v.ipa}</code>}
                      </div>
                      <div class="dica">{v.traducao_pt}</div>
                    </div>
                  ))}
                </div>
              ) : (
                <ol class="grim-versos-lista">
                  {encantamentoParsed.versos.map((v, vi) => (
                    <li key={vi} class={v.stanza_start && vi > 0 ? 'nova-estrofe' : undefined}>
                      <p class="grim-verso-orig">{v.original}</p>
                    </li>
                  ))}
                </ol>
              )}
            </div>
          </div>
        </section>

        <section class="painel grim-bloco">
          <div class="grim-editor-secao-topo">
            <h2>{t('grimorio.sombras.editor.notas_titulo')}</h2>
            <span class="dica">{t('grimorio.sombras.editor.notas_dica')}</span>
          </div>
          <div class="grim-editor-par">
            <textarea rows={5} value={notasPessoais} placeholder={t('grimorio.sombras.editor.notas_ex')} onInput={(e) => setNotasPessoais(e.currentTarget.value)} />
            <div class="grim-previa" aria-live="polite">
              <div class="grim-previa-rotulo">{t('grimorio.sombras.editor.previa')}</div>
              {notasParsed.length === 0 ? (
                <p class="dica">{t('grimorio.sombras.editor.previa_notas_vazia')}</p>
              ) : (
                <div class="grim-notas-formatadas">
                  {notasParsed.map((n, ni) => (
                    <p key={ni}>
                      {n.rotulo ? (
                        <>
                          <strong>{n.rotulo}:</strong> {n.texto}
                        </>
                      ) : (
                        n.texto
                      )}
                    </p>
                  ))}
                </div>
              )}
            </div>
          </div>
        </section>

        {erro && <p class="erro">{erro}</p>}

        <div class="acoes grim-editor-acoes">
          <button type="submit" class="botao principal">
            {ehNovo ? t('grimorio.sombras.editor.guardar') : t('grimorio.sombras.editor.pronto')}
          </button>
          <button type="button" class="botao" onClick={aoCancelar}>
            {t('grimorio.sombras.editor.cancelar')}
          </button>
          {!ehNovo && estadoAuto !== 'idle' && (
            <span class="dica" role="status">
              {estadoAuto === 'salvando' ? t('grimorio.sombras.editor.salvando') : t('grimorio.sombras.editor.salvo_auto')}
            </span>
          )}
        </div>
      </form>
    </article>
  );
}
