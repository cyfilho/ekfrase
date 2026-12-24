// SPDX-License-Identifier: MPL-2.0

/**
 * COMENTÁRIOS E SUGESTÕES ANCORADAS (X9-4; `docs/writer/PLANO.md` §15.4):
 * Gaveta de fios ancorados via `Y.RelativePosition`.
 * Nunca importa `editor.ts` nem `Escrever.tsx`.
 */
import type { Documento } from '@ekfrase/sincronia';
import {
  MAX_SUGESTAO,
  MAX_TEXTO_COMENTARIO,
  resolverAncora,
  type FioDeComentario,
  type MembrosDaHistoria,
  type ResultadoAceitarSugestao,
} from '@ekfrase/writer-nucleo/nucleo';
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { corDoIndice, erroDeCompartilhar, papelTexto } from './Compartilhar.tsx';
import { pulsar, useSessao } from './estado.ts';
import { cuida } from './papeis.ts';
import { diaEHora, t } from './textos.ts';
import { Camada, avisar, confirmar } from './ui.tsx';

export interface NovoFioInicial {
  readonly modo: 'comentario' | 'sugestao';
  readonly de: number;
  readonly ate: number;
  readonly trecho: string;
}

export interface GavetaComentariosProps {
  cenaId: string;
  docCena: Documento | null;
  membros: MembrosDaHistoria;
  fios: readonly FioDeComentario[];
  podeEscrever: boolean;
  novoInicial: NovoFioInicial | null;
  limparNovo: () => void;
  fioAtivo: string | null;
  aoSelecionarFio: (id: string | null) => void;
  aoIrParaTrecho: (de: number, ate: number) => void;
  recarregar: () => void;
  fechar: () => void;
}

export function GavetaComentarios({
  cenaId,
  docCena,
  membros,
  fios,
  podeEscrever,
  novoInicial,
  limparNovo,
  fioAtivo,
  aoSelecionarFio,
  aoIrParaTrecho,
  recarregar,
  fechar,
}: GavetaComentariosProps) {
  const s = useSessao();
  const n = s.nucleo;
  const [filtro, setFiltro] = useState<'abertos' | 'resolvidos'>('abertos');
  const [modoNovo, setModoNovo] = useState<'comentario' | 'sugestao'>(novoInicial?.modo ?? 'comentario');
  const [textoNovo, setTextoNovo] = useState('');
  const [sugestaoNova, setSugestaoNova] = useState(novoInicial?.trecho ?? '');
  const [respostas, setRespostas] = useState<Record<string, string>>({});
  const [confirmacao, setConfirmacao] = useState<{
    readonly fioId: string;
    readonly r: Extract<ResultadoAceitarSugestao, { ok: false }>;
  } | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const [versaoDoc, setVersaoDoc] = useState(0);
  const filtroAbertosRef = useRef<HTMLButtonElement>(null);
  const filtroResolvidosRef = useRef<HTMLButtonElement>(null);
  const prevNovoRef = useRef<NovoFioInicial | null>(novoInicial);

  const focarFiltro = (alvo: 'abertos' | 'resolvidos' = filtro) =>
    queueMicrotask(() => (alvo === 'abertos' ? filtroAbertosRef.current : filtroResolvidosRef.current)?.focus());

  useEffect(() => {
    if (prevNovoRef.current === novoInicial) return;
    prevNovoRef.current = novoInicial;
    if (novoInicial) {
      setModoNovo(novoInicial.modo);
      setSugestaoNova(novoInicial.trecho);
      setTextoNovo('');
      setFiltro('abertos');
    } else {
      focarFiltro('abertos');
    }
  }, [novoInicial]);

  useEffect(() => {
    if (!docCena) return undefined;
    const aoAtualizar = () => setVersaoDoc((v) => v + 1);
    docCena.y.on('update', aoAtualizar);
    return () => docCena.y.off('update', aoAtualizar);
  }, [docCena]);

  useEffect(() => {
    if (!fioAtivo) return;
    const alvo = fios.find((f) => f.id === fioAtivo);
    if (alvo) setFiltro(alvo.estado === 'aberto' ? 'abertos' : 'resolvidos');
  }, [fioAtivo, fios]);

  const nomesPorPessoa = useMemo(() => {
    const mapa = new Map<string, string>();
    for (const m of membros.membros) mapa.set(m.endereco, m.nome);
    return mapa;
  }, [membros.membros]);

  // outro comentador, para um comentador, vem sem o nome (DEC-P097)
  const nomeDe = (x: { readonly autor: string; readonly comentador?: true }): string =>
    x.comentador ? papelTexto('comentador') : nomesPorPessoa.get(x.autor) || t('writer.compartilhar.alguem');

  const abertos = useMemo(() => fios.filter((f) => f.estado === 'aberto'), [fios]);
  const resolvidos = useMemo(() => fios.filter((f) => f.estado !== 'aberto'), [fios]);
  const visiveis = filtro === 'abertos' ? abertos : resolvidos;

  const fazer = async (fn: () => Promise<void>) => {
    setOcupado(true);
    try {
      await fn();
    } catch (e) {
      avisar(erroDeCompartilhar(e), 'erro');
    } finally {
      setOcupado(false);
    }
  };

  const enviarNovo = async (e: Event) => {
    e.preventDefault();
    if (!n || !novoInicial) return;
    if (modoNovo === 'comentario' && !textoNovo.trim()) return;
    await fazer(async () => {
      const criado = await n.comentar(cenaId, {
        de: novoInicial.de,
        ate: novoInicial.ate,
        texto: textoNovo.trim(),
        ...(modoNovo === 'sugestao' ? { sugestao: sugestaoNova } : {}),
      });
      setTextoNovo('');
      setSugestaoNova('');
      limparNovo();
      aoSelecionarFio(criado.id);
      recarregar();
      pulsar();
      avisar(t(modoNovo === 'sugestao' ? 'writer.comentarios.sugestao-criada' : 'writer.comentarios.criado'));
    });
  };

  const enviarResposta = async (e: Event, fioId: string) => {
    e.preventDefault();
    if (!n) return;
    const texto = (respostas[fioId] ?? '').trim();
    if (!texto) return;
    await fazer(async () => {
      await n.responder(cenaId, fioId, texto);
      setRespostas((prev) => ({ ...prev, [fioId]: '' }));
      recarregar();
      pulsar();
      queueMicrotask(() => document.querySelector<HTMLElement>(`[data-fio="${fioId}"] [data-teste="fio-responder-texto"]`)?.focus());
    });
  };

  const aceitar = async (fioId: string, forcar = false) => {
    if (!n) return;
    await fazer(async () => {
      const r = await n.aceitarSugestao(cenaId, fioId, { forcar });
      if (r.ok) {
        setConfirmacao(null);
        recarregar();
        pulsar();
        avisar(t('writer.comentarios.aceita-aviso'));
        focarFiltro();
        return;
      }
      if (forcar && r.motivo === 'apagado') {
        setConfirmacao(null);
        avisar(t('writer.comentarios.sem-ancora'), 'erro');
        focarFiltro();
        return;
      }
      setConfirmacao({ fioId, r });
    });
  };

  const copiarSugestao = async (texto: string) => {
    try {
      await navigator.clipboard.writeText(texto);
      avisar(t('writer.comentarios.copiado'));
    } catch {
      avisar(t('writer.comentarios.sem-ancora'), 'erro');
    }
  };

  const apagarFio = async (fioId: string) => {
    if (!n) return;
    if (!(await confirmar(t('writer.comentarios.apagar-pergunta'), t('writer.apagar'), true))) return;
    await fazer(async () => {
      await n.apagarComentario(cenaId, fioId);
      if (confirmacao?.fioId === fioId) setConfirmacao(null);
      if (fioAtivo === fioId) aoSelecionarFio(null);
      recarregar();
      pulsar();
      focarFiltro();
    });
  };

  return (
    <Camada tipo="gaveta" titulo={t('writer.comentarios.titulo')} fechar={fechar} teste="gaveta-comentarios">
      <div class="comentarios-gaveta">
        {novoInicial && (
          <form class="comentarios-novo" onSubmit={(e) => void enviarNovo(e)} data-teste="comentario-novo-form">
            <div class="comentarios-abastipo" role="group" aria-label={t('writer.comentarios.titulo')}>
              <button
                type="button"
                class="botao pequeno"
                aria-pressed={modoNovo === 'comentario'}
                onClick={() => setModoNovo('comentario')}
                data-teste="comentario-modo-comentario"
              >
                {t('writer.comentarios.novo-comentario')}
              </button>
              <button
                type="button"
                class="botao pequeno"
                aria-pressed={modoNovo === 'sugestao'}
                onClick={() => setModoNovo('sugestao')}
                data-teste="comentario-modo-sugestao"
              >
                {t('writer.comentarios.nova-sugestao')}
              </button>
            </div>
            <p class="fio-trecho fio-trecho-estatico" title={t('writer.comentarios.trecho')} data-teste="comentario-novo-trecho">
              {novoInicial.trecho ? `“${novoInicial.trecho}”` : t('writer.comentarios.no-cursor')}
            </p>
            {modoNovo === 'sugestao' && (
              <div class="campo">
                <label for="nova-sugestao-texto">{t('writer.comentarios.sugestao-rotulo')}</label>
                <textarea
                  id="nova-sugestao-texto"
                  rows={3}
                  maxLength={MAX_SUGESTAO}
                  value={sugestaoNova}
                  onInput={(e) => setSugestaoNova(e.currentTarget.value)}
                  data-foco-inicial
                  data-teste="comentario-sugestao"
                />
                <small class="dica">{t('writer.comentarios.sugestao-dica')}</small>
              </div>
            )}
            <div class="campo">
              <label for="novo-comentario-texto">
                {t(modoNovo === 'sugestao' ? 'writer.comentarios.justificativa-rotulo' : 'writer.comentarios.texto-rotulo')}
              </label>
              <textarea
                id="novo-comentario-texto"
                rows={3}
                maxLength={MAX_TEXTO_COMENTARIO}
                value={textoNovo}
                onInput={(e) => setTextoNovo(e.currentTarget.value)}
                {...(modoNovo === 'comentario' ? { 'data-foco-inicial': true } : {})}
                data-teste="comentario-texto"
              />
            </div>
            <div class="acoes-linha esquerda">
              <button type="button" class="botao pequeno" disabled={ocupado} onClick={limparNovo} data-teste="comentario-cancelar">
                {t('writer.cancelar')}
              </button>
              <button
                type="submit"
                class="botao pequeno principal"
                disabled={ocupado || (modoNovo === 'comentario' && !textoNovo.trim())}
                data-teste="comentario-enviar"
              >
                {t(modoNovo === 'sugestao' ? 'writer.comentarios.enviar-sugestao' : 'writer.comentarios.enviar')}
              </button>
            </div>
          </form>
        )}

        <div class="comentarios-filtros" role="group" aria-label={t('writer.comentarios.titulo')}>
          <button
            ref={filtroAbertosRef}
            type="button"
            class="botao pequeno"
            aria-pressed={filtro === 'abertos'}
            onClick={() => setFiltro('abertos')}
            data-teste="comentarios-filtro-abertos"
          >
            {t('writer.comentarios.filtro.abertos', { n: abertos.length })}
          </button>
          <button
            ref={filtroResolvidosRef}
            type="button"
            class="botao pequeno"
            aria-pressed={filtro === 'resolvidos'}
            onClick={() => setFiltro('resolvidos')}
            data-teste="comentarios-filtro-resolvidos"
          >
            {t('writer.comentarios.filtro.resolvidos', { n: resolvidos.length })}
          </button>
        </div>

        {visiveis.length === 0 ? (
          <p class="dica" data-teste="comentarios-vazio">
            {t(filtro === 'abertos' ? 'writer.comentarios.vazio-abertos' : 'writer.comentarios.vazio-resolvidos')}
          </p>
        ) : (
          <ul class="comentarios-lista" data-teste="comentarios-lista">
            {visiveis.map((fio) => {
              void versaoDoc;
              const pos = docCena ? resolverAncora(docCena.y, fio) : null;
              const apagado = Boolean(fio.trecho && (!pos || pos.apagado));
              const alterado = Boolean(fio.trecho && pos && !pos.apagado && !pos.igual);
              const ehAutor = n?.pessoa === fio.autor;
              const podeResolver = podeEscrever || ehAutor;
              const podeApagar = ehAutor || cuida(membros);
              const confAtual = confirmacao?.fioId === fio.id ? confirmacao.r : null;

              return (
                <li
                  key={fio.id}
                  class={`fio-card${fioAtivo === fio.id ? ' fio-ativo' : ''}`}
                  data-fio={fio.id}
                  data-tipo={fio.tipo}
                  data-estado={fio.estado}
                  data-teste="fio-comentario"
                >
                  <div class="fio-topo">
                    {fio.confere ? (
                      <span class={`cracha cracha-${corDoIndice(fio.autor)}`}>{nomeDe(fio)}</span>
                    ) : (
                      <span class="cracha cracha-nao-confere" title={t('writer.comentarios.nao-confere-dica')} data-teste="fio-nao-confere">
                        {t('writer.comentarios.nao-confere')}
                      </span>
                    )}
                    <span class="fio-meta">
                      {t(`writer.comentarios.tipo.${fio.tipo}`)} · {t(`writer.comentarios.estado.${fio.estado}`)} · {diaEHora(fio.criado_em)}
                    </span>
                  </div>

                  {apagado && (
                    <p class="aviso-caixa suave" data-teste="fio-aviso-apagado">
                      {t('writer.comentarios.aviso-apagado')}
                    </p>
                  )}

                  {alterado && (
                    <p class="dica" data-teste="fio-aviso-alterado">
                      {t('writer.comentarios.aviso-alterado')}
                    </p>
                  )}

                  {fio.trecho &&
                    (pos && !pos.apagado ? (
                      <button
                        type="button"
                        class="fio-trecho"
                        onClick={() => {
                          aoSelecionarFio(fio.id);
                          aoIrParaTrecho(pos.de, pos.ate);
                        }}
                        title={t('writer.comentarios.ir-trecho')}
                        data-teste="fio-ir-trecho"
                      >
                        “{pos.textoAtual || fio.trecho}”
                      </button>
                    ) : (
                      <p class="fio-trecho fio-trecho-estatico">“{fio.trecho}”</p>
                    ))}

                  {fio.tipo === 'sugestao' && (
                    <div class="fio-diff" data-teste="fio-diff">
                      {fio.trecho && (
                        <div>
                          <small class="dica">{t('writer.comentarios.original')}: </small>
                          <span class="fio-diff-del">{fio.trecho}</span>
                        </div>
                      )}
                      <div>
                        <small class="dica">{t('writer.comentarios.sugerido')}: </small>
                        <span class="fio-diff-ins">{fio.sugestao ? fio.sugestao : t('writer.comentarios.apagar-trecho')}</span>
                      </div>
                    </div>
                  )}

                  {fio.texto && <p class="fio-texto">{fio.texto}</p>}

                  {fio.respostas.length > 0 && (
                    <ul class="fio-respostas">
                      {fio.respostas.map((resp) => (
                        <li key={resp.id} class="fio-resposta" data-teste="fio-resposta">
                          <div class="fio-topo">
                            {resp.confere ? (
                              <span class={`cracha cracha-${corDoIndice(resp.autor)}`}>{nomeDe(resp)}</span>
                            ) : (
                              <span class="cracha cracha-nao-confere" title={t('writer.comentarios.nao-confere-dica')} data-teste="resposta-nao-confere">
                                {t('writer.comentarios.nao-confere')}
                              </span>
                            )}
                            <span class="fio-meta">{diaEHora(resp.criado_em)}</span>
                          </div>
                          <p class="fio-texto">{resp.texto}</p>
                        </li>
                      ))}
                    </ul>
                  )}

                  {confAtual && confAtual.motivo === 'mudou' && (
                    <div class="fio-confirmar" role="region" aria-label={t('writer.comentarios.mudou-titulo')} data-teste="confirmar-sugestao-mudou">
                      <strong>{t('writer.comentarios.mudou-titulo')}</strong>
                      <p class="dica">{t('writer.comentarios.mudou-texto')}</p>
                      <div class="fio-diff">
                        <div>
                          <small class="dica">{t('writer.comentarios.original')}: </small>
                          <span>{confAtual.original}</span>
                        </div>
                        <div>
                          <small class="dica">{t('writer.comentarios.atual')}: </small>
                          <span>{confAtual.atual}</span>
                        </div>
                        <div>
                          <small class="dica">{t('writer.comentarios.sugerido')}: </small>
                          <span class="fio-diff-ins">{confAtual.sugerido || t('writer.comentarios.apagar-trecho')}</span>
                        </div>
                      </div>
                      <div class="fio-acoes">
                        <button type="button" class="botao pequeno" disabled={ocupado} onClick={() => setConfirmacao(null)} data-teste="sugestao-cancelar">
                          {t('writer.cancelar')}
                        </button>
                        <button type="button" class="botao pequeno principal" disabled={ocupado} onClick={() => void aceitar(fio.id, true)} data-teste="sugestao-forcar">
                          {t('writer.comentarios.forcar')}
                        </button>
                      </div>
                    </div>
                  )}

                  {confAtual && confAtual.motivo === 'apagado' && (
                    <div class="fio-confirmar" role="region" aria-label={t('writer.comentarios.apagado-titulo')} data-teste="confirmar-sugestao-apagado">
                      <strong>{t('writer.comentarios.apagado-titulo')}</strong>
                      <p class="dica">{t('writer.comentarios.apagado-texto')}</p>
                      <div class="fio-diff">
                        <div>
                          <small class="dica">{t('writer.comentarios.original')}: </small>
                          <span>{confAtual.original}</span>
                        </div>
                        <div>
                          <small class="dica">{t('writer.comentarios.sugerido')}: </small>
                          <span class="fio-diff-ins">{confAtual.sugerido || t('writer.comentarios.apagar-trecho')}</span>
                        </div>
                      </div>
                      <div class="fio-acoes">
                        <button type="button" class="botao pequeno" disabled={ocupado} onClick={() => setConfirmacao(null)} data-teste="sugestao-cancelar">
                          {t('writer.cancelar')}
                        </button>
                        <button type="button" class="botao pequeno" disabled={ocupado} onClick={() => void copiarSugestao(confAtual.sugerido)} data-teste="sugestao-copiar">
                          {t('writer.comentarios.copiar-sugestao')}
                        </button>
                        <button type="button" class="botao pequeno principal" disabled={ocupado} onClick={() => void aceitar(fio.id, true)} data-teste="sugestao-inserir-ancora">
                          {t('writer.comentarios.inserir-ancora')}
                        </button>
                      </div>
                    </div>
                  )}

                  {fio.estado === 'aberto' && (
                    <form class="fio-responder" onSubmit={(e) => void enviarResposta(e, fio.id)}>
                      <textarea
                        rows={2}
                        maxLength={MAX_TEXTO_COMENTARIO}
                        placeholder={t('writer.comentarios.responder-dica')}
                        aria-label={t('writer.comentarios.responder')}
                        value={respostas[fio.id] ?? ''}
                        onInput={(e) => setRespostas((prev) => ({ ...prev, [fio.id]: e.currentTarget.value }))}
                        data-teste="fio-responder-texto"
                      />
                      <div class="fio-acoes">
                        <button
                          type="submit"
                          class="botao pequeno"
                          disabled={ocupado || !(respostas[fio.id] ?? '').trim()}
                          data-teste="fio-responder-enviar"
                        >
                          {t('writer.comentarios.responder')}
                        </button>
                      </div>
                    </form>
                  )}

                  <div class="fio-acoes">
                    {podeEscrever && fio.tipo === 'sugestao' && fio.estado === 'aberto' && (
                      <button type="button" class="botao pequeno principal" disabled={ocupado} onClick={() => void aceitar(fio.id, false)} data-teste="fio-aceitar">
                        {t('writer.comentarios.aceitar')}
                      </button>
                    )}
                    {podeResolver && fio.tipo === 'sugestao' && fio.estado === 'aberto' && (
                      <button
                        type="button"
                        class="botao pequeno"
                        disabled={ocupado}
                        onClick={() =>
                          void fazer(() =>
                            n!.recusarSugestao(cenaId, fio.id).then(() => {
                              recarregar();
                              pulsar();
                              focarFiltro();
                            }),
                          )
                        }
                        data-teste="fio-recusar"
                      >
                        {t('writer.comentarios.recusar')}
                      </button>
                    )}
                    {podeResolver && fio.estado === 'aberto' && (
                      <button
                        type="button"
                        class="botao pequeno"
                        disabled={ocupado}
                        onClick={() =>
                          void fazer(() =>
                            n!.resolverComentario(cenaId, fio.id, true).then(() => {
                              recarregar();
                              pulsar();
                              focarFiltro();
                            }),
                          )
                        }
                        data-teste="fio-resolver"
                      >
                        {t('writer.comentarios.resolver')}
                      </button>
                    )}
                    {podeResolver && fio.estado !== 'aberto' && (
                      <button
                        type="button"
                        class="botao pequeno"
                        disabled={ocupado}
                        onClick={() =>
                          void fazer(() =>
                            n!.resolverComentario(cenaId, fio.id, false).then(() => {
                              recarregar();
                              pulsar();
                              focarFiltro();
                            }),
                          )
                        }
                        data-teste="fio-reabrir"
                      >
                        {t('writer.comentarios.reabrir')}
                      </button>
                    )}
                    {podeApagar && (
                      <button type="button" class="botao pequeno perigo" disabled={ocupado} onClick={() => void apagarFio(fio.id)} data-teste="fio-apagar">
                        {t('writer.apagar')}
                      </button>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </Camada>
  );
}
