// SPDX-License-Identifier: MPL-2.0

/**
 * Modal de pré-visualização mágica para impressão estilizada e exportação direta em PDF (.pdf)
 * de um ou mais feitiços (do Grimório Ekfrase e/ou do Livro das Sombras).
 */
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { t } from '../textos.ts';
import { baixarArquivo } from './dados.ts';
import {
  cssImpressaoMagica,
  gerarPdfMagico,
  imprimirDocumentoMagico,
  montarCorpoImpressaoHtml,
  resolverItensImpressao,
  slugNomePdf,
  type FeiticoParaImprimir,
  type OpcoesImpressao,
  type SelecaoImpressao,
} from './impressao.ts';
import { IconeArcano } from './Ornamentos.tsx';
import type { LivroSombras } from './sombras.ts';

export function ModalImpressao({
  selecao,
  livro,
  iniciarPdfDireto = false,
  aoFechar,
}: {
  selecao: readonly SelecaoImpressao[];
  livro: LivroSombras;
  iniciarPdfDireto?: boolean;
  aoFechar: () => void;
}) {
  const [itens, setItens] = useState<FeiticoParaImprimir[] | null>(null);
  const [estilo, setEstilo] = useState<'pergaminho' | 'classico'>('pergaminho');
  const [modoEnc, setModoEnc] = useState<'bilingue_afi' | 'bilingue' | 'traducao' | 'original_afi'>('bilingue_afi');
  const [incluirCapa, setIncluirCapa] = useState(() => selecao.length > 1);
  const [quebraPorFeitico, setQuebraPorFeitico] = useState(() => selecao.length > 1);
  const [incluirNotasCriticas, setIncluirNotasCriticas] = useState(true);
  const [incluirNotasPessoais, setIncluirNotasPessoais] = useState(true);
  const [tituloColecao, setTituloColecao] = useState(() => {
    if (selecao.length === 1) {
      const s = selecao[0]!;
      return s.tipo === 'grimorio' ? s.feiticoTitulo : s.titulo;
    }
    const soSombras = selecao.every((s) => s.tipo === 'proprio');
    return soSombras ? t('grimorio.aba.sombras') : t('grimorio.nome');
  });

  const [gerandoPdf, setGerandoPdf] = useState(false);
  const [progressoPdf, setProgressoPdf] = useState<string | null>(null);
  const [erroPdf, setErroPdf] = useState<string | null>(null);
  const autoPdfDisparado = useRef(false);

  useEffect(() => {
    let ativo = true;
    setItens(null);
    void resolverItensImpressao(selecao, livro).then((lista) => {
      if (ativo) setItens(lista);
    });
    return () => {
      ativo = false;
    };
  }, [selecao, livro]);

  useEffect(() => {
    const aoTecla = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !gerandoPdf) aoFechar();
    };
    window.addEventListener('keydown', aoTecla);
    return () => window.removeEventListener('keydown', aoTecla);
  }, [aoFechar, gerandoPdf]);

  const temBilingue = useMemo(() => Boolean(itens?.some((it) => it.bilingue)), [itens]);
  const temNotasCriticas = useMemo(() => Boolean(itens?.some((it) => it.notasCriticas.length > 0)), [itens]);
  const temNotasPessoais = useMemo(() => Boolean(itens?.some((it) => it.notasPessoais.trim().length > 0)), [itens]);

  const opcoes: OpcoesImpressao = useMemo(
    () => ({
      estilo,
      modoEncantamento: modoEnc,
      incluirCapa,
      quebraPorFeitico,
      incluirNotasCriticas,
      incluirNotasPessoais,
      tituloColecao: tituloColecao.trim() || t('grimorio.nome'),
    }),
    [estilo, modoEnc, incluirCapa, quebraPorFeitico, incluirNotasCriticas, incluirNotasPessoais, tituloColecao],
  );

  const htmlPrevia = useMemo(() => {
    if (!itens) return '';
    return `<style>${cssImpressaoMagica(opcoes)}</style>${montarCorpoImpressaoHtml(itens, opcoes)}`;
  }, [itens, opcoes]);

  const exportarPdf = async (lista: readonly FeiticoParaImprimir[], op: OpcoesImpressao) => {
    setGerandoPdf(true);
    setErroPdf(null);
    setProgressoPdf(t('grimorio.imprimir.gerando_pdf_inicio'));
    try {
      const bytes = await gerarPdfMagico(lista, op, (atual, total) => {
        setProgressoPdf(t('grimorio.imprimir.gerando_pdf', { atual, total }));
      });
      baixarArquivo(slugNomePdf(op.tituloColecao), bytes, 'application/pdf');
      setProgressoPdf(t('grimorio.imprimir.pdf_pronto'));
    } catch {
      setErroPdf(t('grimorio.imprimir.pdf_erro'));
      setProgressoPdf(null);
    } finally {
      setGerandoPdf(false);
    }
  };

  useEffect(() => {
    if (iniciarPdfDireto && itens && itens.length > 0 && !autoPdfDisparado.current) {
      autoPdfDisparado.current = true;
      void exportarPdf(itens, opcoes);
    }
  }, [iniciarPdfDireto, itens, opcoes]);

  return (
    <div
      class="grim-modal-fundo"
      role="dialog"
      aria-modal="true"
      aria-label={t('grimorio.imprimir.modal_titulo')}
      onClick={(e) => {
        if (e.target === e.currentTarget && !gerandoPdf) aoFechar();
      }}
    >
      <div class="grim-modal-imprimir">
        <header class="grim-modal-topo">
          <div>
            <h2>{t('grimorio.imprimir.modal_titulo')}</h2>
            <p class="dica">{t('grimorio.imprimir.selecionados_resumo', { count: selecao.length })}</p>
          </div>
          <div class="grim-modal-acoes">
            <button type="button" class="botao principal pequeno" disabled={!itens || itens.length === 0 || gerandoPdf} onClick={() => itens && imprimirDocumentoMagico(itens, opcoes)}>
              <IconeArcano tipo="imprimir" tamanho={15} /> {t('grimorio.imprimir.acao_imprimir')}
            </button>
            <button type="button" class="botao pequeno" disabled={!itens || itens.length === 0 || gerandoPdf} onClick={() => itens && void exportarPdf(itens, opcoes)}>
              <IconeArcano tipo="pdf" tamanho={15} /> {gerandoPdf ? (progressoPdf ?? t('grimorio.imprimir.gerando_pdf_inicio')) : t('grimorio.imprimir.acao_pdf')}
            </button>
            <button type="button" class="botao pequeno" disabled={gerandoPdf} onClick={aoFechar} aria-label={t('grimorio.imprimir.fechar')}>
              ✕
            </button>
          </div>
        </header>

        <section class="grim-modal-opcoes">
          <div class="grim-modal-opcoes-linha">
            <label>
              <span>{t('grimorio.imprimir.estilo')}</span>
              <select
                value={estilo}
                onChange={(e) => {
                  const v = e.currentTarget.value;
                  if (v === 'pergaminho' || v === 'classico') setEstilo(v);
                }}
              >
                <option value="pergaminho">{t('grimorio.imprimir.estilo.pergaminho')}</option>
                <option value="classico">{t('grimorio.imprimir.estilo.classico')}</option>
              </select>
            </label>

            {temBilingue && (
              <label>
                <span>{t('grimorio.imprimir.encantamento')}</span>
                <select
                  value={modoEnc}
                  onChange={(e) => {
                    const v = e.currentTarget.value;
                    if (v === 'bilingue_afi' || v === 'bilingue' || v === 'traducao' || v === 'original_afi') setModoEnc(v);
                  }}
                >
                  <option value="bilingue_afi">{t('grimorio.imprimir.enc.bilingue_afi')}</option>
                  <option value="bilingue">{t('grimorio.imprimir.enc.bilingue')}</option>
                  <option value="traducao">{t('grimorio.imprimir.enc.traducao')}</option>
                  <option value="original_afi">{t('grimorio.imprimir.enc.original_afi')}</option>
                </select>
              </label>
            )}

            <label>
              <span>{t('grimorio.imprimir.titulo_doc')}</span>
              <input type="text" maxLength={120} value={tituloColecao} onInput={(e) => setTituloColecao(e.currentTarget.value)} />
            </label>
          </div>

          <div class="grim-modal-checks">
            <label class="marcar">
              <input type="checkbox" checked={incluirCapa} onChange={(e) => setIncluirCapa(e.currentTarget.checked)} />
              <span>{t('grimorio.imprimir.capa')}</span>
            </label>
            {selecao.length > 1 && (
              <label class="marcar">
                <input type="checkbox" checked={quebraPorFeitico} onChange={(e) => setQuebraPorFeitico(e.currentTarget.checked)} />
                <span>{t('grimorio.imprimir.quebra')}</span>
              </label>
            )}
            {temNotasCriticas && (
              <label class="marcar">
                <input type="checkbox" checked={incluirNotasCriticas} onChange={(e) => setIncluirNotasCriticas(e.currentTarget.checked)} />
                <span>{t('grimorio.imprimir.notas_criticas')}</span>
              </label>
            )}
            {temNotasPessoais && (
              <label class="marcar">
                <input type="checkbox" checked={incluirNotasPessoais} onChange={(e) => setIncluirNotasPessoais(e.currentTarget.checked)} />
                <span>{t('grimorio.imprimir.notas_pessoais')}</span>
              </label>
            )}
          </div>

          {progressoPdf && !gerandoPdf && <p class="aviso-ok">{progressoPdf}</p>}
          {erroPdf && <p class="erro">{erroPdf}</p>}
        </section>

        <div class="grim-modal-folha-wrap">
          {itens === null ? (
            <p class="carregando">{t('nucleo.carregando')}</p>
          ) : itens.length === 0 ? (
            <p class="erro">{t('grimorio.nada')}</p>
          ) : (
            <div class="grim-modal-folha" dangerouslySetInnerHTML={{ __html: htmlPrevia }} />
          )}
        </div>
      </div>
    </div>
  );
}
