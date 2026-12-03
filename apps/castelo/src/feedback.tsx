// SPDX-License-Identifier: MPL-2.0

/**
 * Feedback recebido (`ekfrase.com/equipe`, a 1ª aba da área da equipe; `/feedback` também): só a equipe do Ekfrase vê. Como o admin/feedback.php
 * do Persis: abas por situação, cada item com app, tela, aparelho, quem mandou e os prints; muda a
 * situação, apaga, e exporta os marcados num .zip (feedbacks.md + prints/) para entregar ao Claude.
 * Q1 (FB-0045/0046): "Marcar todos" vira "Desmarcar todos"; com marcados, Abrir, Análise, Arquivar e Excluir;
 * o dono edita o texto do que mandou; resolvido se reabre com um comentário, e tudo fica no histórico.
 */
import { ponte, useConta, type T } from '@ekfrase/interface';
import { useEffect, useState } from 'preact/hooks';
import { AbasEquipe } from './equipe';

interface Item {
  id: number;
  numero: string;
  app: string;
  tipo: 'erro' | 'ideia';
  situacao: Situacao;
  mensagem: string;
  pagina: string | null;
  aparelho: string | null;
  instalado: boolean;
  tela: string | null;
  autor: string | null;
  contato: string | null;
  criado_em: string;
  imagens: { papel: string; url: string }[];
  /** Quem entrou é quem mandou este feedback: pode editar o texto. */
  meu: boolean;
  historico: Historico[];
}
interface Historico {
  tipo: 'situacao' | 'edicao';
  de: Situacao | null;
  para: Situacao | null;
  texto_anterior: string | null;
  comentario: string | null;
  origem: 'equipe' | 'claude';
  autor: string | null;
  criado_em: string;
}
type Situacao = 'novo' | 'analise' | 'resolvido' | 'arquivado';
const SITUACOES: readonly Situacao[] = ['novo', 'analise', 'resolvido', 'arquivado'];

export function PainelFeedback({ t }: { t: T }) {
  const { conta, carregando } = useConta();
  const [aba, setAba] = useState<Situacao | ''>('');
  const [itens, setItens] = useState<Item[] | null>(null);
  const [contagem, setContagem] = useState<Record<string, number>>({});
  const [marcados, setMarcados] = useState<Set<number>>(new Set());
  const [erro, setErro] = useState('');
  const [comentarioLote, setComentarioLote] = useState('');
  const [reabrindo, setReabrindo] = useState<{ id: number; para: Situacao; comentario: string } | null>(null);
  const [editando, setEditando] = useState<{ id: number; texto: string } | null>(null);

  const falhou = (codigo: string) =>
    setErro(t(codigo === 'comentario' ? 'castelo.feedback.erro.comentario' : codigo === 'rede' ? 'nucleo.erro.rede' : 'nucleo.erro.servidor'));
  const carregar = async () => {
    const r = await ponte.pedir<{ itens: Item[]; contagem: Record<string, number> }>('GET', `feedback?situacao=${aba}`);
    if (r.ok) {
      setItens(r.itens);
      setContagem(r.contagem);
      // Só fica marcado o que está à vista: o lote nunca age em item que a pessoa não está vendo.
      const aVista = new Set(r.itens.map((i) => i.id));
      setMarcados((antes) => new Set([...antes].filter((id) => aVista.has(id))));
      setErro('');
    } else falhou(r.erro);
  };
  useEffect(() => {
    if (conta?.equipe) void carregar();
  }, [conta?.equipe, aba]);

  if (carregando) return <main class="portal"><p>{t('nucleo.carregando')}</p></main>;
  if (!conta?.equipe) {
    return (
      <main class="portal estreito">
        <section class="painel">
          <h1>{t('nucleo.feedback.recebido')}</h1>
          <p>{t('castelo.feedback.so_equipe')}</p>
        </section>
      </main>
    );
  }

  const mudar = async (id: number, situacao: Situacao, comentario = '') => {
    const r = await ponte.pedir('POST', `feedback/${id}`, { situacao, comentario });
    if (r.ok) {
      setReabrindo(null);
      void carregar();
    } else falhou(r.erro);
  };
  const lote = async (acao: Situacao | 'apagar') => {
    const ids = [...marcados];
    if (acao === 'apagar' && !confirm(t('castelo.feedback.lote.excluir.confirmar', { count: ids.length }))) return;
    const r = await ponte.pedir('POST', 'feedback/lote', { ids, acao, comentario: comentarioLote });
    if (r.ok) {
      setMarcados(new Set());
      setComentarioLote('');
      void carregar();
    } else falhou(r.erro);
  };
  const salvarTexto = async () => {
    if (!editando) return;
    const r = await ponte.pedir('POST', `feedback/${editando.id}/editar`, { mensagem: editando.texto });
    if (r.ok) {
      setEditando(null);
      void carregar();
    } else falhou(r.erro);
  };
  const apagar = async (i: Item) => {
    if (!confirm(t('castelo.feedback.apagar.confirmar', { numero: i.numero }))) return;
    const r = await ponte.pedir('POST', `feedback/${i.id}/apagar`, {});
    if (r.ok) void carregar();
  };
  const alternar = (id: number) => {
    setMarcados((antes) => {
      const n = new Set(antes);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });
  };
  const todosMarcados = !!itens?.length && itens.every((i) => marcados.has(i.id));

  return (
    <main class="portal feedback-painel">
      <h1>{t('castelo.equipe.titulo')}</h1>
      <AbasEquipe t={t} aba="feedback" />
      <h2>{t('nucleo.feedback.recebido')}</h2>
      <nav class="abas" aria-label={t('castelo.feedback.abas')}>
        <button type="button" class="botao pequeno" aria-pressed={aba === ''} onClick={() => setAba('')}>
          {t('castelo.feedback.abertos')}
        </button>
        {SITUACOES.map((s) => (
          <button key={s} type="button" class="botao pequeno" aria-pressed={aba === s} onClick={() => setAba(s)}>
            {t(`castelo.feedback.situacao.${s}`)} ({contagem[s] ?? 0})
          </button>
        ))}
      </nav>
      <p class="acoes">
        <a
          class={marcados.size ? 'botao principal' : 'botao principal desligado'}
          aria-disabled={!marcados.size}
          {...(marcados.size ? { href: `/api/v1/feedback/exportar?ids=${[...marcados].join(',')}` } : {})}
        >
          {t('castelo.feedback.exportar', { count: marcados.size })}
        </a>
        <button
          type="button"
          class="botao"
          onClick={() => setMarcados(todosMarcados ? new Set() : new Set((itens ?? []).map((i) => i.id)))}
        >
          {t(todosMarcados ? 'castelo.feedback.desmarcar_todos' : 'castelo.feedback.marcar_todos')}
        </button>
      </p>
      {marcados.size > 0 && (
        <section class="painel lote" aria-label={t('castelo.feedback.lote.marcados', { count: marcados.size })}>
          <strong>{t('castelo.feedback.lote.marcados', { count: marcados.size })}</strong>
          <div class="acoes">
            <button type="button" class="botao" onClick={() => void lote('novo')}>
              {t('castelo.feedback.lote.abrir')}
            </button>
            <button type="button" class="botao" onClick={() => void lote('analise')}>
              {t('castelo.feedback.lote.analise')}
            </button>
            <button type="button" class="botao" onClick={() => void lote('arquivado')}>
              {t('castelo.feedback.lote.arquivar')}
            </button>
            <button type="button" class="botao" onClick={() => void lote('apagar')}>
              {t('castelo.feedback.lote.excluir')}
            </button>
          </div>
          <label class="campo-lote">
            <span>{t('castelo.feedback.lote.comentario')}</span>
            <textarea rows={2} value={comentarioLote} onInput={(e) => setComentarioLote(e.currentTarget.value)} />
          </label>
        </section>
      )}
      {erro && <p class="erro">{erro}</p>}
      {itens && itens.length === 0 && <p>{t('castelo.feedback.vazio')}</p>}
      <ul class="feedback-lista">
        {(itens ?? []).map((i) => (
          <li key={i.id} class="painel" id={`fb-${i.id}`}>
            <header>
              <label class="marcar">
                <input type="checkbox" checked={marcados.has(i.id)} onChange={() => alternar(i.id)} />
                <strong>{i.numero}</strong>
              </label>
              <span class={`selo ${i.tipo}`}>{t(`nucleo.feedback.tipo.${i.tipo}`)}</span>
              <span class="selo">{i.app}</span>
              <small>{new Date(i.criado_em.replace(' ', 'T')).toLocaleString(document.documentElement.lang)}</small>
            </header>
            {editando?.id === i.id ? (
              <div class="editar-texto">
                <label>
                  <span class="so-leitor">{t('castelo.feedback.editar.rotulo')}</span>
                  <textarea
                    rows={5}
                    value={editando.texto}
                    maxLength={5000}
                    onInput={(e) => setEditando({ id: i.id, texto: e.currentTarget.value })}
                  />
                </label>
                <div class="acoes">
                  <button type="button" class="botao principal pequeno" disabled={!editando.texto.trim()} onClick={() => void salvarTexto()}>
                    {t('castelo.feedback.editar.salvar')}
                  </button>
                  <button type="button" class="botao pequeno" onClick={() => setEditando(null)}>
                    {t('castelo.feedback.editar.cancelar')}
                  </button>
                </div>
              </div>
            ) : (
              <p class="mensagem">{i.mensagem}</p>
            )}
            <dl>
              {i.pagina && (
                <>
                  <dt>{t('castelo.feedback.tela')}</dt>
                  <dd>
                    <code>{i.pagina}</code>
                  </dd>
                </>
              )}
              {(i.aparelho || i.tela) && (
                <>
                  <dt>{t('castelo.feedback.aparelho')}</dt>
                  <dd>
                    {[i.aparelho, i.instalado ? t('castelo.feedback.instalado') : '', i.tela].filter(Boolean).join(' · ')}
                  </dd>
                </>
              )}
              <dt>{t('castelo.feedback.quem')}</dt>
              <dd>{i.autor ?? (i.contato ? `${t('castelo.feedback.anonimo')} · ${i.contato}` : t('castelo.feedback.anonimo'))}</dd>
            </dl>
            {i.imagens.length > 0 && (
              <p class="imagens">
                {i.imagens.map((img, k) => (
                  <a key={k} href={img.url} target="_blank" rel="noopener">
                    <img src={img.url} alt={t(img.papel === 'print' ? 'nucleo.feedback.print.alt' : 'castelo.feedback.anexo')} loading="lazy" />
                  </a>
                ))}
              </p>
            )}
            <div class="acoes">
              <label>
                <span class="so-leitor">{t('castelo.feedback.situacao')}</span>
                <select
                  value={i.situacao}
                  onChange={(e) => {
                    const para = e.currentTarget.value as Situacao;
                    // Reabrir um resolvido pede o comentário: abre o campo em vez de mudar na hora.
                    if (i.situacao === 'resolvido' && (para === 'novo' || para === 'analise')) {
                      setReabrindo({ id: i.id, para, comentario: '' });
                      e.currentTarget.value = i.situacao;
                    } else void mudar(i.id, para);
                  }}
                >
                  {SITUACOES.map((s) => (
                    <option key={s} value={s}>
                      {t(`castelo.feedback.situacao.${s}`)}
                    </option>
                  ))}
                </select>
              </label>
              {i.situacao === 'resolvido' && (
                <button type="button" class="botao pequeno" onClick={() => setReabrindo({ id: i.id, para: 'novo', comentario: '' })}>
                  {t('castelo.feedback.reabrir')}
                </button>
              )}
              {i.meu && editando?.id !== i.id && (
                <button type="button" class="botao pequeno" onClick={() => setEditando({ id: i.id, texto: i.mensagem })}>
                  {t('castelo.feedback.editar')}
                </button>
              )}
              <button type="button" class="botao pequeno" onClick={() => void apagar(i)}>
                {t('castelo.feedback.apagar')}
              </button>
            </div>
            {reabrindo?.id === i.id && (
              <div class="reabrir">
                <label>
                  <span>{t('castelo.feedback.reabrir.comentario')}</span>
                  <textarea
                    rows={3}
                    value={reabrindo.comentario}
                    maxLength={2000}
                    onInput={(e) => setReabrindo({ ...reabrindo, comentario: e.currentTarget.value })}
                  />
                </label>
                <div class="acoes">
                  <button
                    type="button"
                    class="botao principal pequeno"
                    disabled={!reabrindo.comentario.trim()}
                    onClick={() => void mudar(i.id, reabrindo.para, reabrindo.comentario.trim())}
                  >
                    {t('castelo.feedback.reabrir.confirmar')}
                  </button>
                  <button type="button" class="botao pequeno" onClick={() => setReabrindo(null)}>
                    {t('castelo.feedback.reabrir.cancelar')}
                  </button>
                </div>
              </div>
            )}
            {i.historico.length > 0 && (
              <details class="historico">
                <summary>
                  {t('castelo.feedback.historico')} ({i.historico.length})
                </summary>
                <ol>
                  {i.historico.map((h, k) => {
                    const quem = h.autor ?? t(h.origem === 'claude' ? 'castelo.feedback.quem.claude' : 'castelo.feedback.quem.equipe');
                    return (
                      <li key={k}>
                        <small>{new Date(h.criado_em.replace(' ', 'T')).toLocaleString(document.documentElement.lang)}</small>{' '}
                        {h.tipo === 'edicao'
                          ? t('castelo.feedback.historico.edicao', { quem, antes: h.texto_anterior ?? '' })
                          : t('castelo.feedback.historico.situacao', {
                              quem,
                              de: h.de ? t(`castelo.feedback.estado.${h.de}`) : '',
                              para: h.para ? t(`castelo.feedback.estado.${h.para}`) : '',
                            })}
                        {h.comentario && <blockquote>{h.comentario}</blockquote>}
                      </li>
                    );
                  })}
                </ol>
              </details>
            )}
          </li>
        ))}
      </ul>
    </main>
  );
}
