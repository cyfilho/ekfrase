// SPDX-License-Identifier: MPL-2.0

/**
 * Leitor de feitiço bilíngue com transcrição fonética AFI/IPA, notas críticas, modo foco,
 * controle tipográfico, impressão/PDF estilizados e integração ao Livro das Sombras.
 */
import { noApp } from '@ekfrase/interface';
import { useEffect, useState } from 'preact/hooks';
import { t } from '../textos.ts';
import { chaveCaderno, formatarFonte, type CadernoItem, type Feitico, type ObraCompleta } from './dados.ts';
import { limparReferenciasFase } from './formatadorRitual.ts';
import { DivisoriaArcana, IconeArcano } from './Ornamentos.tsx';

type ModoLeitura = 'bilingue' | 'original' | 'fonetica' | 'traducao';

function limparMarkdownInline(texto: string): string {
  return limparReferenciasFase(
    texto.replace(/\[\^[^\]]+\]/g, '').replace(/\*\*([^*]+)\*\*/g, '$1').replace(/\*([^*]+)\*/g, '$1'),
  );
}

export function LeitorFeitico({
  obra,
  feitico,
  indice,
  total,
  anteriorId,
  proximoId,
  cadernoItem,
  selecionadoImpressao,
  aoSalvarCaderno,
  aoDuplicarParaSombras,
  aoAlternarSelecao,
  aoImprimir,
}: {
  obra: ObraCompleta;
  feitico: Feitico;
  indice: number;
  total: number;
  anteriorId: string | null;
  proximoId: string | null;
  cadernoItem: CadernoItem | undefined;
  selecionadoImpressao: boolean;
  aoSalvarCaderno: (favorito: boolean, nota: string) => void;
  aoDuplicarParaSombras: () => void;
  aoAlternarSelecao: () => void;
  aoImprimir: (pdfDireto: boolean) => void;
}) {
  const [modo, setModo] = useState<ModoLeitura>('bilingue');
  const [mostrarAfi, setMostrarAfi] = useState(true);
  const [tamanho, setTamanho] = useState(100);
  const [foco, setFoco] = useState(false);
  const [notaTexto, setNotaTexto] = useState(cadernoItem?.nota ?? '');
  const [notaSalva, setNotaSalva] = useState(false);

  const favorito = Boolean(cadernoItem?.favorito);
  const slug = obra.obra.slug;

  useEffect(() => {
    setNotaTexto(cadernoItem?.nota ?? '');
    setNotaSalva(false);
  }, [slug, feitico.id, cadernoItem?.nota]);

  useEffect(() => {
    const aoTecla = (e: KeyboardEvent) => {
      const alvo = e.target as HTMLElement | null;
      if (alvo && (alvo.tagName === 'TEXTAREA' || alvo.tagName === 'INPUT' || alvo.tagName === 'SELECT')) return;
      if (e.key === 'Escape' && foco) setFoco(false);
    };
    window.addEventListener('keydown', aoTecla);
    return () => window.removeEventListener('keydown', aoTecla);
  }, [foco]);

  const alternarFavorito = () => aoSalvarCaderno(!favorito, notaTexto);

  const salvarNota = (e: Event) => {
    e.preventDefault();
    aoSalvarCaderno(favorito || notaTexto.trim().length > 0, notaTexto.trim());
    setNotaSalva(true);
  };

  const limparNota = () => {
    setNotaTexto('');
    aoSalvarCaderno(favorito, '');
    setNotaSalva(false);
  };

  const versos = feitico.versos ?? [];
  const notas = feitico.notas ?? [];
  const temVersos = Boolean(feitico.possui_encantamento && versos.length > 0);
  const ehPortuguesDireto = feitico.tipo_encantamento === 'portugues_direto';

  return (
    <article
      class={foco ? 'grim-leitor foco' : 'grim-leitor'}
      style={{ '--grim-tam': `${tamanho}%` } as Record<string, string>}
      data-chave={chaveCaderno(slug, feitico.id)}
    >
      {foco ? (
        <button type="button" class="grim-sair-foco" onClick={() => setFoco(false)}>
          {t('grimorio.feitico.sair_foco')}
        </button>
      ) : (
        <nav class="grim-leitor-barra" aria-label={t('grimorio.feitico.modo')}>
          <a class="voltar" href={noApp('biblioteca', `grimorio/obra/${slug}`)}>
            {t('grimorio.feitico.voltar_obra', { obra: obra.obra.titulo_pt })}
          </a>
          <div class="grim-leitor-controles">
            <button type="button" class="botao pequeno" aria-pressed={favorito} onClick={alternarFavorito}>
              <IconeArcano tipo="lua" tamanho={14} /> {t(favorito ? 'grimorio.feitico.favoritado' : 'grimorio.feitico.favoritar')}
            </button>
            <button type="button" class="botao principal pequeno" onClick={aoDuplicarParaSombras}>
              <IconeArcano tipo="pena" tamanho={14} /> {t('grimorio.feitico.duplicar_sombras')}
            </button>
            <button type="button" class="botao pequeno" onClick={() => aoImprimir(false)}>
              <IconeArcano tipo="imprimir" tamanho={14} /> {t('grimorio.imprimir.botao')}
            </button>
            <button type="button" class="botao pequeno" onClick={() => aoImprimir(true)}>
              <IconeArcano tipo="pdf" tamanho={14} /> {t('grimorio.imprimir.pdf_curto')}
            </button>
            <button type="button" class="botao pequeno" aria-pressed={selecionadoImpressao} onClick={aoAlternarSelecao}>
              {t(selecionadoImpressao ? 'grimorio.imprimir.no_lote' : 'grimorio.imprimir.add_lote')}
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

      <header class="painel grim-feitico-cabeca grim-folio">
        <div class="grim-feitico-id-linha">
          <span class="grim-badge">{feitico.id}</span>
          {feitico.codigo_obra && <span class="dica">{feitico.codigo_obra}</span>}
          <span class="grim-cat-tag">{feitico.categoria_principal}</span>
          <span class="dica">{t('grimorio.feitico.posicao', { n: indice + 1, total })}</span>
        </div>
        <h1>{feitico.titulo_pt}</h1>
        {feitico.titulo_original && <p class="grim-subtitulo-orig">{feitico.titulo_original}</p>}
        <DivisoriaArcana />

        <dl class="grim-meta-grid">
          <div>
            <dt>{t('grimorio.feitico.fonte')}</dt>
            <dd>{limparMarkdownInline(formatarFonte(feitico.fonte))}</dd>
          </div>
          <div>
            <dt>{t('grimorio.feitico.categoria')}</dt>
            <dd>{feitico.categoria_principal}</dd>
          </div>
          {feitico.idioma_encantamento && (
            <div>
              <dt>{t('grimorio.feitico.idioma')}</dt>
              <dd>{feitico.idioma_encantamento}</dd>
            </div>
          )}
          {feitico.momento_ritual && (
            <div>
              <dt>{t('grimorio.feitico.momento')}</dt>
              <dd>{feitico.momento_ritual}</dd>
            </div>
          )}
          {feitico.materiais_e_ervas && feitico.materiais_e_ervas.length > 0 && (
            <div>
              <dt>{t('grimorio.feitico.materiais')}</dt>
              <dd>{feitico.materiais_e_ervas.join(', ')}</dd>
            </div>
          )}
          {feitico.entidades_invocadas && feitico.entidades_invocadas.length > 0 && (
            <div>
              <dt>{t('grimorio.feitico.entidades')}</dt>
              <dd>{feitico.entidades_invocadas.join(', ')}</dd>
            </div>
          )}
        </dl>

        {feitico.tags_secundarias && feitico.tags_secundarias.length > 0 && (
          <ul class="etiquetas" aria-label={t('grimorio.feitico.tags')}>
            {feitico.tags_secundarias.map((tag) => (
              <li key={tag}>{tag}</li>
            ))}
          </ul>
        )}
      </header>

      {feitico.instrucao_execucao_pt && (
        <section class="painel grim-bloco">
          <h2>{t('grimorio.feitico.instrucao')}</h2>
          <div class="grim-prosa">
            {feitico.instrucao_execucao_pt.split(/\n\n+/).map((par, i) => (
              <p key={i}>{limparMarkdownInline(par)}</p>
            ))}
          </div>
          {feitico.instrucao_execucao_original && (
            <details class="grim-detalhe">
              <summary>{t('grimorio.feitico.instrucao_orig')}</summary>
              <div class="grim-prosa grim-orig-texto">
                {feitico.instrucao_execucao_original.split(/\n\n+/).map((par, i) => (
                  <p key={i}>{par}</p>
                ))}
              </div>
            </details>
          )}
        </section>
      )}

      <section class="painel grim-bloco">
        <div class="grim-enc-topo">
          <h2>{t('grimorio.feitico.encantamento')}</h2>
          {temVersos && !ehPortuguesDireto && (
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

        {!temVersos ? (
          <p class="dica">{t('grimorio.feitico.sem_encantamento')}</p>
        ) : ehPortuguesDireto ? (
          <ol class="grim-versos-lista">
            {versos.map((v, idx) => (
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
                {versos.map((v, idx) => (
                  <tr key={idx} class={v.stanza_start && idx > 0 ? 'nova-estrofe' : undefined}>
                    <td class="col-orig">
                      <span class="grim-num-verso">{v.n ?? idx + 1}.</span> <strong class="grim-verso-orig">{v.original}</strong>
                      {v.transliteracao && <div class="grim-translit">{v.transliteracao}</div>}
                      {mostrarAfi && v.ipa && <code class="grim-ipa">{v.ipa}</code>}
                    </td>
                    <td class="col-trad">{limparMarkdownInline(v.traducao_pt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <ol class="grim-versos-lista">
            {versos.map((v, idx) => (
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
                {modo === 'traducao' && <p>{limparMarkdownInline(v.traducao_pt)}</p>}
              </li>
            ))}
          </ol>
        )}
      </section>

      {notas.length > 0 && (
        <section class="painel grim-bloco">
          <h2>{t('grimorio.feitico.notas')}</h2>
          <ol class="grim-notas-lista">
            {notas.map((n) => {
              const alerta = (n.tipo ?? '').toLowerCase().includes('segurança') || (n.tipo ?? '').toLowerCase().includes('alerta');
              return (
                <li key={n.id} class={alerta ? 'grim-nota alerta' : 'grim-nota'}>
                  <span class="grim-nota-tipo">{n.tipo ?? 'N.T.'}</span> <span>{limparMarkdownInline(n.texto)}</span>
                </li>
              );
            })}
          </ol>
        </section>
      )}

      {!foco && (
        <section class="painel grim-bloco">
          <h2>{t('grimorio.feitico.anotacao.titulo')}</h2>
          <form onSubmit={salvarNota}>
            <label for="grim-nota-campo" class="so-leitor">
              {t('grimorio.feitico.anotacao.titulo')}
            </label>
            <textarea
              id="grim-nota-campo"
              rows={3}
              value={notaTexto}
              placeholder={t('grimorio.feitico.anotacao.placeholder')}
              onInput={(e) => {
                setNotaTexto(e.currentTarget.value);
                setNotaSalva(false);
              }}
            />
            <div class="acoes">
              <button type="submit" class="botao principal pequeno">
                {t('grimorio.feitico.anotacao.salvar')}
              </button>
              <button type="button" class="botao pequeno" onClick={aoDuplicarParaSombras}>
                <IconeArcano tipo="pena" tamanho={14} /> {t('grimorio.feitico.duplicar_sombras')}
              </button>
              {notaTexto.length > 0 && (
                <button type="button" class="botao pequeno" onClick={limparNota}>
                  {t('grimorio.feitico.anotacao.limpar')}
                </button>
              )}
            </div>
            {notaSalva && <p class="aviso-ok">{t('grimorio.feitico.anotacao.salva')}</p>}
          </form>
        </section>
      )}

      <nav class="grim-navegar" aria-label={t('grimorio.feitico.posicao', { n: indice + 1, total })}>
        {anteriorId ? (
          <a class="botao pequeno" href={noApp('biblioteca', `grimorio/feitico/${slug}/${encodeURIComponent(anteriorId)}`)}>
            {t('grimorio.feitico.anterior')}
          </a>
        ) : (
          <span />
        )}
        <small>{t('grimorio.feitico.posicao', { n: indice + 1, total })}</small>
        {proximoId ? (
          <a class="botao pequeno" href={noApp('biblioteca', `grimorio/feitico/${slug}/${encodeURIComponent(proximoId)}`)}>
            {t('grimorio.feitico.proximo')}
          </a>
        ) : (
          <span />
        )}
      </nav>
    </article>
  );
}
