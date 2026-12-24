// SPDX-License-Identifier: MPL-2.0

/**
 * CONVERSA DOS AUTORES (X9-4; `docs/writer/PLANO.md` §15.5):
 * Mensagens do espaço compartilhado no documento determinístico `c.<docHistoria>`.
 * A marca de última mensagem lida fica só no aparelho (`LocalDoAparelho`), sem gerar envelopes.
 */
import { MAX_TEXTO_MENSAGEM, type MembrosDaHistoria, type MensagemDaConversa } from '@ekfrase/writer-nucleo/nucleo';
import type { TargetedKeyboardEvent } from 'preact';
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { corDoIndice, erroDeCompartilhar, papelTexto } from './Compartilhar.tsx';
import { pulsar, useSessao } from './estado.ts';
import { cuida } from './papeis.ts';
import { diaEHora, t } from './textos.ts';
import { Camada, avisar, confirmar } from './ui.tsx';

export function GavetaConversa({
  historiaId,
  membros,
  fechar,
}: {
  historiaId: string;
  membros: MembrosDaHistoria;
  fechar: () => void;
}) {
  const s = useSessao();
  const n = s.nucleo;
  const [msgs, setMsgs] = useState<MensagemDaConversa[] | null>(null);
  const [texto, setTexto] = useState('');
  const [ocupado, setOcupado] = useState(false);
  const listaRef = useRef<HTMLUListElement>(null);
  const textoRef = useRef<HTMLTextAreaElement>(null);

  const nomesPorPessoa = useMemo(() => {
    const mapa = new Map<string, string>();
    for (const m of membros.membros) mapa.set(m.endereco, m.nome);
    return mapa;
  }, [membros.membros]);

  // outro comentador, para um comentador, vem sem o nome (DEC-P097)
  const nomeDe = (m: MensagemDaConversa): string => (m.comentador ? papelTexto('comentador') : nomesPorPessoa.get(m.autor) || t('writer.compartilhar.alguem'));

  useEffect(() => {
    if (!n) return undefined;
    let vivo = true;
    const carregar = () => {
      void n
        .mensagens(historiaId)
        .then(async (lista) => {
          if (!vivo) return;
          setMsgs(lista);
          await n.marcarConversaLida(historiaId).catch(() => undefined);
          if (vivo) pulsar();
        })
        .catch(() => vivo && setMsgs([]));
    };
    carregar();
    const p1 = s.aoMudar((ev) => {
      if (ev.ids.includes(historiaId)) carregar();
    });
    const p2 = n.aoMudarMembros((id) => id === historiaId && carregar());
    return () => {
      vivo = false;
      p1();
      p2();
    };
  }, [n, s, historiaId]);

  useEffect(() => {
    const el = listaRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [msgs?.length]);

  const enviar = async (e?: Event) => {
    e?.preventDefault();
    if (!n) return;
    const limpo = texto.trim();
    if (!limpo) return;
    setOcupado(true);
    try {
      await n.enviarMensagem(historiaId, limpo);
      setTexto('');
      const atual = await n.mensagens(historiaId);
      setMsgs(atual);
      pulsar();
      queueMicrotask(() => textoRef.current?.focus());
    } catch (er) {
      avisar(erroDeCompartilhar(er), 'erro');
    } finally {
      setOcupado(false);
    }
  };

  const apagar = async (msgId: string) => {
    if (!n) return;
    if (!(await confirmar(t('writer.conversa.apagar-pergunta'), t('writer.apagar'), true))) return;
    setOcupado(true);
    try {
      await n.apagarMensagem(historiaId, msgId);
      setMsgs(await n.mensagens(historiaId));
      pulsar();
      queueMicrotask(() => textoRef.current?.focus());
    } catch (er) {
      avisar(erroDeCompartilhar(er), 'erro');
    } finally {
      setOcupado(false);
    }
  };

  const tecla = (e: TargetedKeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      void enviar();
    }
  };

  return (
    <Camada tipo="gaveta" titulo={t('writer.conversa.titulo')} fechar={fechar} teste="gaveta-conversa">
      <div class="conversa-caixa">
        {msgs === null ? (
          <p class="carregando">{t('writer.carregando')}</p>
        ) : msgs.length === 0 ? (
          <p class="dica" data-teste="conversa-vazia">
            {t('writer.conversa.vazia')}
          </p>
        ) : (
          <ul ref={listaRef} class="conversa-lista" role="log" aria-live="polite" data-teste="conversa-lista">
            {msgs.map((m) => {
              const propria = m.autor === n?.pessoa;
              const podeApagar = propria || cuida(membros);
              return (
                <li key={m.id} class={`conversa-msg${propria ? ' propria' : ''}`} data-teste="conversa-msg">
                  <div class="conversa-topo">
                    {m.confere ? (
                      <span class={`cracha cracha-${corDoIndice(m.autor)}`}>{nomeDe(m)}</span>
                    ) : (
                      <span class="cracha cracha-nao-confere" title={t('writer.comentarios.nao-confere-dica')} data-teste="conversa-nao-confere">
                        {t('writer.comentarios.nao-confere')}
                      </span>
                    )}
                    <span class="fio-meta">{diaEHora(m.criado_em)}</span>
                  </div>
                  <p class="conversa-texto">{m.texto}</p>
                  {podeApagar && (
                    <div class="fio-acoes">
                      <button type="button" class="botao pequeno perigo" disabled={ocupado} onClick={() => void apagar(m.id)} data-teste="conversa-apagar">
                        {t('writer.apagar')}
                      </button>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}

        <form class="conversa-form" onSubmit={(e) => void enviar(e)} data-teste="conversa-form">
          <div class="campo">
            <label for="conversa-campo">{t('writer.conversa.campo')}</label>
            <textarea
              ref={textoRef}
              id="conversa-campo"
              rows={3}
              maxLength={MAX_TEXTO_MENSAGEM}
              placeholder={t('writer.conversa.dica')}
              value={texto}
              onInput={(e) => setTexto(e.currentTarget.value)}
              onKeyDown={tecla}
              data-foco-inicial
              data-teste="conversa-texto"
            />
          </div>
          <div class="acoes-linha esquerda">
            <button type="submit" class="botao principal" disabled={ocupado || !texto.trim()} data-teste="conversa-enviar">
              {t('writer.conversa.enviar')}
            </button>
          </div>
        </form>
      </div>
    </Camada>
  );
}
