// SPDX-License-Identifier: MPL-2.0

/**
 * ALTERAÇÕES DA HISTÓRIA (X9-4; `docs/writer/PLANO.md` §15.5):
 * Registro assinado das mudanças conhecidas por este aparelho, agrupadas por janelas de 30 minutos
 * sem vazar capítulos fechados.
 */
import type { AlteracaoDaHistoria, MembrosDaHistoria } from '@ekfrase/writer-nucleo/nucleo';
import { useEffect, useMemo, useState } from 'preact/hooks';
import { corDoIndice, papelTexto } from './Compartilhar.tsx';
import { useSessao } from './estado.ts';
import { ir } from './rotas.ts';
import { diaEHora, t } from './textos.ts';
import { Camada } from './ui.tsx';

function formatarBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function GavetaAlteracoes({
  historiaId,
  membros,
  fechar,
}: {
  historiaId: string;
  membros: MembrosDaHistoria | null;
  fechar: () => void;
}) {
  const s = useSessao();
  const n = s.nucleo;
  const [itens, setItens] = useState<AlteracaoDaHistoria[] | null>(null);

  const nomesPorPessoa = useMemo(() => {
    const mapa = new Map<string, string>();
    for (const m of membros?.membros ?? []) mapa.set(m.endereco, m.nome);
    return mapa;
  }, [membros?.membros]);

  useEffect(() => {
    if (!n) return undefined;
    let vivo = true;
    const carregar = () => {
      void n
        .alteracoes(historiaId)
        .then((lista) => vivo && setItens(lista))
        .catch(() => vivo && setItens([]));
    };
    carregar();
    const p1 = s.aoMudar(() => carregar());
    const p2 = n.aoMudarMembros((id) => id === historiaId && carregar());
    return () => {
      vivo = false;
      p1();
      p2();
    };
  }, [n, s, historiaId]);

  const descricaoDe = (a: AlteracaoDaHistoria): string => {
    if (a.tipo === 'membros') {
      const conhecida = new Set(['dono', 'convite', 'cancela', 'aceita', 'papel', 'escopo', 'sai', 'sair', 'epoca']);
      const acao = a.acao && conhecida.has(a.acao) ? a.acao : 'outro';
      return t(`writer.alteracoes.acao.${acao}`);
    }
    // o ciclo da base: alguém apagou ou restaurou
    if ((a.acao === 'apagar' || a.acao === 'restaurar') && (a.tipo === 'capitulo' || a.tipo === 'cena')) {
      return t(`writer.alteracoes.${a.acao}.${a.tipo}`, { titulo: a.titulo || t(`writer.${a.tipo}.sem-titulo`) });
    }
    if (a.tipo === 'capitulo') return t('writer.alteracoes.tipo.capitulo', { titulo: a.titulo || t('writer.capitulo.sem-titulo') });
    if (a.tipo === 'cena') return t('writer.alteracoes.tipo.cena', { titulo: a.titulo || t('writer.cena.sem-titulo') });
    if (a.tipo === 'comentarios') return t('writer.alteracoes.tipo.comentarios', { titulo: a.titulo || t('writer.cena.sem-titulo') });
    return t(`writer.alteracoes.tipo.${a.tipo}`);
  };

  return (
    <Camada tipo="gaveta" titulo={t('writer.alteracoes.titulo')} fechar={fechar} teste="gaveta-alteracoes">
      <div class="alteracoes-caixa">
        <p class="dica">{t('writer.alteracoes.nota')}</p>
        {itens === null ? (
          <p class="carregando">{t('writer.carregando')}</p>
        ) : itens.length === 0 ? (
          <p class="dica" data-teste="alteracoes-vazio">
            {t('writer.alteracoes.vazio')}
          </p>
        ) : (
          <ul class="alteracoes-lista" data-teste="alteracoes-lista">
            {itens.map((a) => {
              const nome = a.desconhecido
                ? t('writer.alteracoes.desconhecido')
                : a.comentador
                  ? papelTexto('comentador')
                  : a.nome || nomesPorPessoa.get(a.pessoa) || t('writer.compartilhar.alguem');
              const mesmoMomento = Math.abs(a.fim - a.inicio) < 60_000;
              return (
                <li key={a.id} class="alteracao-item" data-tipo={a.tipo} data-teste="alteracao-item">
                  <div class="alteracao-topo">
                    <span class={`cracha cracha-${corDoIndice(a.pessoa)}`}>{nome}</span>
                    <span class="fio-meta">{mesmoMomento ? diaEHora(a.fim) : `${diaEHora(a.inicio)} – ${diaEHora(a.fim)}`}</span>
                  </div>
                  <strong>{descricaoDe(a)}</strong>
                  <div class="alteracao-rodape">
                    {a.tipo !== 'membros' && a.acao !== 'apagar' && a.acao !== 'restaurar' && (
                      <span>{t('writer.alteracoes.volume', { count: a.envelopes, n: a.envelopes, tamanho: formatarBytes(a.bytes) })}</span>
                    )}
                    {(a.tipo === 'cena' || a.tipo === 'comentarios') && a.itemId && (
                      <button
                        type="button"
                        class="botao pequeno"
                        onClick={() => {
                          fechar();
                          ir({ tela: 'escrever', id: a.itemId! });
                        }}
                        data-teste="alteracao-abrir-cena"
                      >
                        {t('writer.alteracoes.abrir-cena')}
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
