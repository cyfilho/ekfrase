// SPDX-License-Identifier: MPL-2.0

/**
 * Leitor interativo de um feitiço/ritual do Livro das Sombras.
 */
import { noApp } from '@ekfrase/interface';
import { useEffect, useMemo, useState } from 'preact/hooks';
import { t } from '../textos.ts';
import {
  agruparPorSecao,
  formatarMaterialPartes,
  formatarNotasLinhas,
  formatarPassoSegmentos,
  formatarRelogio,
  formatarTimer,
  lerEncantamento,
  lerMateriais,
  lerPassos,
} from './formatadorRitual.ts';
import type { FeiticoPessoal } from './sombras.ts';

type ModoLeitura = 'bilingue' | 'original' | 'fonetica' | 'traducao';

interface TimerAtivo {
  readonly passoIdx: number;
  readonly terminaEm: number;
}

function tocarSinoSuave(): void {
  try {
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    [528, 660, 792].forEach((freq, i) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.value = freq;
      gain.gain.setValueAtTime(0.08, ctx.currentTime + i * 0.18);
      gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + i * 0.18 + 0.6);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(ctx.currentTime + i * 0.18);
      osc.stop(ctx.currentTime + i * 0.18 + 0.65);
    });
  } catch {
    // áudio indisponível
  }
}

export function LeitorSombras({
  feitico,
  aoVoltar,
  aoEditar,
  aoDuplicar,
  aoExcluir,
  aoAtualizarNotas,
  aoImprimir,
}: {
  feitico: FeiticoPessoal;
  aoVoltar: () => void;
  aoEditar: () => void;
  aoDuplicar: () => void;
  aoExcluir: () => void;
  aoAtualizarNotas: (novasNotas: string) => void;
  aoImprimir: (abrirPdfDireto: boolean) => void;
}) {
  const [modo, setModo] = useState<ModoLeitura>('bilingue');
  const [mostrarAfi, setMostrarAfi] = useState(true);
  const [tamanho, setTamanho] = useState(100);
  const [foco, setFoco] = useState(false);
  const [confirmarExclusao, setConfirmarExclusao] = useState(false);

  const [marcasMat, setMarcasMat] = useState<number[]>([]);
  const [marcasPasso, setMarcasPasso] = useState<number[]>([]);
  const [timers, setTimers] = useState<TimerAtivo[]>([]);
  const [agora, setAgora] = useState(() => Date.now());
  const [avisoTimer, setAvisoTimer] = useState<string | null>(null);

  const [novoComentario, setNovoComentario] = useState('');
  const [comentarioSalvo, setComentarioSalvo] = useState(false);

  const materiais = useMemo(() => lerMateriais(feitico.materiaisTexto), [feitico.materiaisTexto]);
  const gruposMat = useMemo(() => agruparPorSecao(materiais), [materiais]);
  const passos = useMemo(() => lerPassos(feitico.passosTexto), [feitico.passosTexto]);
  const gruposPassos = useMemo(() => agruparPorSecao(passos), [passos]);
  const encantamento = useMemo(() => lerEncantamento(feitico.encantamentoTexto), [feitico.encantamentoTexto]);
  const notasFormatadas = useMemo(() => formatarNotasLinhas(feitico.notasPessoais), [feitico.notasPessoais]);

  useEffect(() => {
    setMarcasMat([]);
    setMarcasPasso([]);
    setTimers([]);
    setConfirmarExclusao(false);
  }, [feitico.id]);

  useEffect(() => {
    const aoTecla = (e: KeyboardEvent) => {
      const alvo = e.target as HTMLElement | null;
      if (alvo && (alvo.tagName === 'TEXTAREA' || alvo.tagName === 'INPUT' || alvo.tagName === 'SELECT')) return;
      if (e.key === 'Escape' && foco) setFoco(false);
    };
    window.addEventListener('keydown', aoTecla);
    return () => window.removeEventListener('keydown', aoTecla);
  }, [foco]);

  useEffect(() => {
    if (timers.length === 0) return;
    const id = window.setInterval(() => {
      const now = Date.now();
      setAgora(now);
      setTimers((prev) => {
        const terminados = prev.filter((tm) => tm.terminaEm <= now);
        if (terminados.length > 0) {
          tocarSinoSuave();
          setAvisoTimer(t('grimorio.sombras.timer_fim', { passo: terminados[0]!.passoIdx + 1 }));
        }
        return prev.filter((tm) => tm.terminaEm > now);
      });
    }, 500);
    return () => window.clearInterval(id);
  }, [timers.length]);

  const iniciarTimer = (passoIdx: number, seg: number) => {
    setAvisoTimer(null);
    const terminaEm = Date.now() + seg * 1000;
    setAgora(Date.now());
    setTimers((prev) => [...prev.filter((x) => x.passoIdx !== passoIdx), { passoIdx, terminaEm }]);
  };

  const pararTimer = (passoIdx: number) => setTimers((prev) => prev.filter((x) => x.passoIdx !== passoIdx));
  const alternarMat = (idx: number) => setMarcasMat((prev) => (prev.includes(idx) ? prev.filter((x) => x !== idx) : [...prev, idx]));
  const alternarPasso = (idx: number) => setMarcasPasso((prev) => (prev.includes(idx) ? prev.filter((x) => x !== idx) : [...prev, idx]));

  const adicionarComentario = (e: Event) => {
    e.preventDefault();
    const limpo = novoComentario.trim();
    if (!limpo) return;
    const dataCurta = new Date().toLocaleDateString('pt-BR');
    const linha = /^[^:]{1,42}:\s/.test(limpo) ? limpo : `${dataCurta}: ${limpo}`;
    const prox = feitico.notasPessoais.trim() ? `${feitico.notasPessoais.trim()}\n${linha}` : linha;
    aoAtualizarNotas(prox);
    setNovoComentario('');
    setComentarioSalvo(true);
  };

  let idxMatGlobal = 0;
  let idxPassoGlobal = 0;
  const temMarcas = marcasMat.length > 0 || marcasPasso.length > 0;

  return (
    <article class={foco ? 'grim-leitor foco' : 'grim-leitor'} style={{ '--grim-tam': `${tamanho}%` } as Record<string, string>}>
      {foco ? (
        <button type="button" class="grim-sair-foco" onClick={() => setFoco(false)}>
          {t('grimorio.feitico.sair_foco')}
        </button>
      ) : (
        <nav class="grim-leitor-barra" aria-label={t('grimorio.feitico.modo')}>
          <button type="button" class="botao pequeno" onClick={aoVoltar}>
            {t('grimorio.sombras.voltar')}
          </button>
          <div class="grim-leitor-controles">
            <button type="button" class="botao principal pequeno" onClick={aoEditar}>
              {t('grimorio.sombras.editar')}
            </button>
            <button type="button" class="botao pequeno" onClick={aoDuplicar}>
              {t('grimorio.sombras.duplicar')}
            </button>
            <button type="button" class="botao pequeno" onClick={() => aoImprimir(false)}>
              {t('grimorio.imprimir.botao')}
            </button>
            <button type="button" class="botao pequeno" onClick={() => aoImprimir(true)}>
              {t('grimorio.imprimir.pdf_curto')}
            </button>
            <button type="button" class="botao pequeno" disabled={tamanho <= 85} onClick={() => setTamanho((v) => Math.max(85, v - 10))} title={t('grimorio.feitico.menor')} aria-label={t('grimorio.feitico.menor')}>
              A−
            </button>
            <button type="button" class="botao pequeno" disabled={tamanho >= 145} onClick={() => setTamanho((v) => Math.min(145, v + 10))} title={t('grimorio.feitico.maior')} aria-label={t('grimorio.feitico.maior')}>
              A+
            </button>
            <button type="button" class="botao pequeno" onClick={() => setFoco(true)}>
              {t('grimorio.feitico.foco')}
            </button>
          </div>
        </nav>
      )}

      {avisoTimer && <p class="aviso-ok" role="status">{avisoTimer}</p>}

      <header class="painel grim-feitico-cabeca">
        <div class="grim-feitico-id-linha">
          <span class="grim-badge">{t('grimorio.sombras.selo_pessoal')}</span>
          {feitico.categoria && <span class="grim-cat-tag">{feitico.categoria}</span>}
          {feitico.origemGrimorio && (
            <a class="dica" href={noApp('biblioteca', `grimorio/feitico/${feitico.origemGrimorio.obraSlug}/${encodeURIComponent(feitico.origemGrimorio.feiticoId)}`)}>
              {t('grimorio.sombras.origem_adaptado', {
                obra: feitico.origemGrimorio.obraTitulo,
                id: feitico.origemGrimorio.feiticoId,
              })}
            </a>
          )}
        </div>
        <h1>{feitico.titulo}</h1>
        {feitico.tituloOriginal && <p class="grim-subtitulo-orig">{feitico.tituloOriginal}</p>}

        <dl class="grim-meta-grid">
          {feitico.fonte && (
            <div>
              <dt>{t('grimorio.feitico.fonte')}</dt>
              <dd>{feitico.fonte}</dd>
            </div>
          )}
          {feitico.momentoRitual && (
            <div>
              <dt>{t('grimorio.feitico.momento')}</dt>
              <dd>{feitico.momentoRitual}</dd>
            </div>
          )}
          {feitico.entidades.length > 0 && (
            <div>
              <dt>{t('grimorio.feitico.entidades')}</dt>
              <dd>{feitico.entidades.join(', ')}</dd>
            </div>
          )}
        </dl>

        {feitico.tags.length > 0 && (
          <ul class="etiquetas" aria-label={t('grimorio.feitico.tags')}>
            {feitico.tags.map((tag) => (
              <li key={tag}>{tag}</li>
            ))}
          </ul>
        )}
      </header>

      {materiais.length > 0 && (
        <section class="painel grim-bloco">
          <div class="grim-enc-topo">
            <h2>{t('grimorio.feitico.materiais')}</h2>
            {temMarcas && (
              <button type="button" class="botao pequeno" onClick={() => (setMarcasMat([]), setMarcasPasso([]))}>
                {t('grimorio.sombras.desmarcar')}
              </button>
            )}
          </div>
          {gruposMat.map((g, gi) => (
            <div key={gi} class="grim-ritual-grupo">
              {g.secao && <h3 class="grim-ritual-secao">{g.secao}</h3>}
              <ul class="grim-ritual-materiais interativo">
                {g.itens.map((it) => {
                  const idx = idxMatGlobal++;
                  const marcado = marcasMat.includes(idx);
                  const p = formatarMaterialPartes(it, true);
                  return (
                    <li key={idx} class={`${marcado ? 'marcado' : ''}${it.opcional ? ' opcional' : ''}`}>
                      <label class="grim-check-item">
                        <input type="checkbox" checked={marcado} onChange={() => alternarMat(idx)} />
                        <span>
                          {p.medida && (
                            <span class="grim-medida">
                              {p.medida} {p.preposicao}
                            </span>
                          )}
                          <strong>{p.nome}</strong>
                          {p.nota && <em class="grim-mat-nota"> ({p.nota})</em>}
                        </span>
                      </label>
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}
        </section>
      )}

      {passos.length > 0 && (
        <section class="painel grim-bloco">
          <h2>{t('grimorio.sombras.editor.passos_titulo')}</h2>
          {gruposPassos.map((g, gi) => {
            const inicio = idxPassoGlobal + 1;
            return (
              <div key={gi} class="grim-ritual-grupo">
                {g.secao && <h3 class="grim-ritual-secao">{g.secao}</h3>}
                <ol class="grim-ritual-passos interativo" start={inicio}>
                  {g.itens.map((passo) => {
                    const idx = idxPassoGlobal++;
                    const feito = marcasPasso.includes(idx);
                    const segs = formatarPassoSegmentos(passo.texto, materiais, feitico.entidades);
                    const tmAtivo = timers.find((x) => x.passoIdx === idx);
                    const restante = tmAtivo ? Math.max(0, (tmAtivo.terminaEm - agora) / 1000) : 0;
                    return (
                      <li key={idx} class={feito ? 'feito' : undefined}>
                        <div class="grim-passo-linha">
                          <label class="grim-check-item">
                            <input type="checkbox" checked={feito} onChange={() => alternarPasso(idx)} />
                            <span class="grim-prosa">
                              {segs.map((s, si) => (s.negrito ? <strong key={si}>{s.texto}</strong> : <span key={si}>{s.texto}</span>))}
                            </span>
                          </label>
                          {passo.timerSeg && (
                            <div class="grim-passo-timer">
                              {tmAtivo ? (
                                <button type="button" class="chip pequeno" aria-pressed={true} onClick={() => pararTimer(idx)} title={t('grimorio.sombras.timer_parar')}>
                                  ⏱ {formatarRelogio(restante)} ✕
                                </button>
                              ) : (
                                <button type="button" class="chip pequeno" onClick={() => iniciarTimer(idx, passo.timerSeg!)}>
                                  ⏱ {formatarTimer(passo.timerSeg)}
                                </button>
                              )}
                            </div>
                          )}
                        </div>
                      </li>
                    );
                  })}
                </ol>
              </div>
            );
          })}
        </section>
      )}

      {encantamento.versos.length > 0 && (
        <section class="painel grim-bloco">
          <div class="grim-enc-topo">
            <h2>{t('grimorio.feitico.encantamento')}</h2>
            {encantamento.bilingue && (
              <div class="grim-chips" role="group" aria-label={t('grimorio.feitico.modo')}>
                {(['bilingue', 'original', 'fonetica', 'traducao'] as const).map((m) => (
                  <button key={m} type="button" class="chip pequeno" aria-pressed={modo === m} onClick={() => setModo(m)}>
                    {t(`grimorio.feitico.modo.${m}`)}
                  </button>
                ))}
                {modo === 'bilingue' && (
                  <button type="button" class="chip pequeno" aria-pressed={mostrarAfi} onClick={() => setMostrarAfi((v) => !v)}>
                    {t(mostrarAfi ? 'grimorio.feitico.afi_ocultar' : 'grimorio.feitico.afi_mostrar')}
                  </button>
                )}
              </div>
            )}
          </div>

          {!encantamento.bilingue ? (
            <ol class="grim-versos-lista">
              {encantamento.versos.map((v, idx) => (
                <li key={idx} class={v.stanza_start && idx > 0 ? 'nova-estrofe' : undefined}>
                  <p class="grim-verso-orig">{v.original}</p>
                </li>
              ))}
            </ol>
          ) : modo === 'bilingue' ? (
            <div class="grim-tabela-wrap">
              <table class="grim-tabela-bilingue">
                <thead>
                  <tr>
                    <th scope="col">{t('grimorio.feitico.col_original')}</th>
                    <th scope="col">{t('grimorio.feitico.col_traducao')}</th>
                  </tr>
                </thead>
                <tbody>
                  {encantamento.versos.map((v, idx) => (
                    <tr key={idx} class={v.stanza_start && idx > 0 ? 'nova-estrofe' : undefined}>
                      <td class="col-orig">
                        <span class="grim-num-verso">{v.n ?? idx + 1}.</span> <strong class="grim-verso-orig">{v.original}</strong>
                        {v.transliteracao && <div class="grim-translit">{v.transliteracao}</div>}
                        {mostrarAfi && v.ipa && <code class="grim-ipa">{v.ipa}</code>}
                      </td>
                      <td class="col-trad">{v.traducao_pt}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <ol class="grim-versos-lista">
              {encantamento.versos.map((v, idx) => (
                <li key={idx} class={v.stanza_start && idx > 0 ? 'nova-estrofe' : undefined}>
                  {modo === 'original' && (
                    <>
                      <p class="grim-verso-orig">{v.original}</p>
                      {v.transliteracao && <p class="grim-translit">{v.transliteracao}</p>}
                    </>
                  )}
                  {modo === 'fonetica' && (
                    <>
                      <p class="grim-verso-orig">{v.original}</p>
                      {v.ipa && <code class="grim-ipa">{v.ipa}</code>}
                    </>
                  )}
                  {modo === 'traducao' && <p>{v.traducao_pt}</p>}
                </li>
              ))}
            </ol>
          )}
        </section>
      )}

      {!foco && (
        <section class="painel grim-bloco">
          <h2>{t('grimorio.sombras.editor.notas_titulo')}</h2>
          {notasFormatadas.length > 0 ? (
            <div class="grim-notas-formatadas">
              {notasFormatadas.map((n, i) => (
                <p key={i}>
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
          ) : (
            <p class="dica">{t('grimorio.sombras.sem_comentarios')}</p>
          )}

          <form class="grim-comentario-rapido" onSubmit={adicionarComentario}>
            <label for="grim-coment-rapido" class="so-leitor">
              {t('grimorio.sombras.add_comentario')}
            </label>
            <textarea
              id="grim-coment-rapido"
              rows={2}
              value={novoComentario}
              placeholder={t('grimorio.sombras.add_comentario_ex')}
              onInput={(e) => {
                setNovoComentario(e.currentTarget.value);
                setComentarioSalvo(false);
              }}
            />
            <div class="acoes">
              <button type="submit" class="botao principal pequeno" disabled={!novoComentario.trim()}>
                {t('grimorio.sombras.add_comentario_btn')}
              </button>
              {comentarioSalvo && <span class="dica">{t('grimorio.feitico.anotacao.salva')}</span>}
            </div>
          </form>
        </section>
      )}

      {!foco && (
        <div class="grim-rodape-acoes">
          {!confirmarExclusao ? (
            <button type="button" class="botao pequeno" onClick={() => setConfirmarExclusao(true)}>
              {t('grimorio.sombras.excluir')}
            </button>
          ) : (
            <div class="grim-confirmar-linha">
              <span class="erro">{t('grimorio.sombras.excluir_confirma')}</span>
              <button type="button" class="botao principal pequeno" onClick={aoExcluir}>
                {t('grimorio.sombras.excluir_sim')}
              </button>
              <button type="button" class="botao pequeno" onClick={() => setConfirmarExclusao(false)}>
                {t('grimorio.sombras.editor.cancelar')}
              </button>
            </div>
          )}
        </div>
      )}
    </article>
  );
}
