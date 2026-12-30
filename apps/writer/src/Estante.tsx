// SPDX-License-Identifier: MPL-2.0

/**
 * A ESTANTE (PLANO §2.1 item 1 e §15.6): as histórias (capa por código, título, selo de compartilhamento,
 * palavras só dos capítulos visíveis, última edição), filtro (Todas / Minhas / Compartilhadas),
 * "Nova história" e "Entrar com convite"; as ideias soltas num painel ao lado; os avisos das cópias de conflito e das cenas que ficaram
 * de um capítulo fechado (X13-6).
 */
import { abrirPorMidia, noApp } from '@ekfrase/interface';
import { entrouPorMidia } from '@ekfrase/interface/por-midia.ts';
import { partesHlc, type Cena, type Historia, type Ideia } from '@ekfrase/writer-nucleo';
import type { CopiaDeCapitulo, ResumoCompartilhamento } from '@ekfrase/writer-nucleo/nucleo';
import type { TargetedKeyboardEvent } from 'preact';
import { useState } from 'preact/hooks';
import { Capa } from './Capa.tsx';
import { erroDeSair, papelTexto } from './Compartilhar.tsx';
import { useComandos } from './comandos.ts';
import { noOS } from './computador/casca.ts';
import { pulsar, useSessao, useVivo } from './estado.ts';
import { IconeAviso, IconeLampada, IconeLixeira, IconeMais } from './icones.tsx';
import { LixeiraDaEstante } from './Lixeira.tsx';
import { pedir, recuperarNuvemAgora, useFaltaramNaRecuperacao, useRecuperando } from './pedidos.ts';
import { ir } from './rotas.ts';
import { diaEHora, haQuanto, palavras, t, textoDaRecuperacao, textoDoErro } from './textos.ts';
import { BarraDaRecuperacao, ChavesDaNuvem, ConfirmacaoDaRecuperacao } from './Nuvem.tsx';
import { MenuAcoes, avisar, confirmar } from './ui.tsx';

interface DadosEstante {
  historias: Historia[];
  palavras: Record<string, number>;
  /** Quando cada história (ou uma cena dela) mudou pela última vez (ms). */
  ultima: Record<string, number>;
  compartilhamento: Record<string, ResumoCompartilhamento>;
  ideias: Ideia[];
  conflitos: Cena[];
  /** As histórias que guardam o que não subiu num capítulo que se fechou, até a pessoa dizer que viu. */
  copias: CopiaDeCapitulo[];
}

type FiltroEstante = 'todas' | 'minhas' | 'compartilhadas';

async function carregar(s: ReturnType<typeof useSessao>): Promise<DadosEstante> {
  const historias = await s.escrita.historias();
  const { porHistoria } = await s.escrita.palavrasPorHistoria();
  const ultima = await s.escrita.ultimasEdicoes();
  const compartilhamento = s.nucleo ? s.nucleo.resumoCompartilhamento() : {};
  for (const h of historias) ultima[h.id] = Math.max(ultima[h.id] ?? 0, partesHlc(h.versao).tempo);
  historias.sort((a, b) => (ultima[b.id] ?? 0) - (ultima[a.id] ?? 0));
  return {
    historias,
    palavras: porHistoria,
    ultima,
    compartilhamento,
    ideias: await s.escrita.ideias({ historia: null }),
    conflitos: await s.escrita.copiasDeConflito(),
    copias: s.nucleo ? await s.nucleo.copiasDeCapitulo() : [],
  };
}

export async function novaHistoria(s: ReturnType<typeof useSessao>): Promise<void> {
  try {
    const h = await s.escrita.criarHistoria({ titulo: t('writer.historia.nova') });
    ir({ tela: 'historia', id: h.id });
  } catch (e) {
    avisar(textoDoErro((e as { codigo?: string }).codigo), 'erro');
  }
}

export function Estante() {
  const s = useSessao();
  const dados = useVivo(carregar, []);
  const [aba, setAba] = useState<'historias' | 'ideias'>('historias');
  const [filtro, setFiltro] = useState<FiltroEstante>('todas');
  const [confirmandoRecuperar, setConfirmandoRecuperar] = useState(false);
  const [lixeira, setLixeira] = useState(false);
  const recuperandoNuvem = useRecuperando();
  const faltaram = useFaltaramNaRecuperacao();

  const recuperar = () => {
    void recuperarNuvemAgora().then((r) => {
      avisar(textoDaRecuperacao(r), r.ok ? 'ok' : 'erro');
      if (r.ok || r.faltaram > 0) setConfirmandoRecuperar(false);
    });
  };

  useComandos(() => [
    { id: 'aba-ideias', rotulo: t('writer.cmd.aba-ideias'), fazer: () => setAba('ideias') },
    ...(s.nucleo ? [{ id: 'lixeira', rotulo: t('writer.lixeira.titulo'), fazer: () => setLixeira(true) }] : []),
  ]);

  const abas = (e: TargetedKeyboardEvent<HTMLDivElement>) => {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    e.preventDefault();
    const nova = aba === 'historias' ? 'ideias' : 'historias';
    setAba(nova);
    (e.currentTarget.querySelector(`[data-aba="${nova}"]`) as HTMLElement | null)?.focus();
  };

  const sairDaHistoria = async (id: string) => {
    if (!s.nucleo) return;
    if (!(await confirmar(t('writer.historia.sair-pergunta'), t('writer.historia.sair'), true))) return;
    try {
      await s.nucleo.sairDaHistoria(id);
      pulsar();
      avisar(t('writer.historia.saiu'));
    } catch (e) {
      avisar(erroDeSair(e), 'erro');
    }
  };

  const viuAsCopias = async (copias: readonly CopiaDeCapitulo[]) => {
    for (const c of copias) await s.nucleo?.dispensarCopiaDeCapitulo(c.id);
    // o botão saiu da tela: o foco vai para o que se faz em seguida
    document.querySelector<HTMLElement>('[data-teste="nova-historia"]')?.focus();
  };

  const temDeOutros = dados ? Object.values(dados.compartilhamento).some((x) => !x.souDono) : false;
  const historiasFiltradas = (dados?.historias ?? []).filter((h) => {
    if (!temDeOutros || filtro === 'todas') return true;
    const info = dados?.compartilhamento[h.id];
    if (filtro === 'minhas') return !info || info.souDono;
    return Boolean(info && (!info.souDono || (info.compartilhada && info.membros > 1)));
  });

  const seloDe = (info: ResumoCompartilhamento | undefined): string => {
    if (!info) return '';
    if (!info.souDono) {
      if (info.fora) return t('writer.estante.fora');
      return t('writer.estante.de', { dono: info.donoNome || t('writer.compartilhar.alguem'), papel: papelTexto(info.papel) });
    }
    if (info.compartilhada && info.membros > 1) {
      const outros = info.membros - 1;
      return t('writer.estante.compartilhada', { count: outros, n: outros });
    }
    return '';
  };

  return (
    <div class={`estante aba-${aba}`} data-teste="tela-estante">
      <div class="abas" role="tablist" aria-label={t('writer.estante.titulo')} onKeyDown={abas}>
        <button type="button" role="tab" id="aba-historias" data-aba="historias" aria-selected={aba === 'historias'} aria-controls="painel-historias" tabIndex={aba === 'historias' ? 0 : -1} onClick={() => setAba('historias')} data-teste="aba-historias">
          {t('writer.estante.historias')}
        </button>
        <button type="button" role="tab" id="aba-ideias" data-aba="ideias" aria-selected={aba === 'ideias'} aria-controls="painel-ideias" tabIndex={aba === 'ideias' ? 0 : -1} onClick={() => setAba('ideias')} data-teste="aba-ideias">
          {t('writer.estante.ideias')}
        </button>
      </div>

      <section class="estante-historias" id="painel-historias" aria-labelledby="titulo-estante">
        <header class="cabeca-tela">
          <h1 id="titulo-estante">{t('writer.estante.titulo')}</h1>
          <div class="estante-acoes">
            {s.conta && s.nucleo && (
              <button type="button" class="botao" onClick={() => pedir('entrar-convite')} data-teste="entrar-convite-estante">
                {t('writer.cmd.entrar-convite')}
              </button>
            )}
            {s.nucleo && (
              <button type="button" class="botao" onClick={() => setLixeira(true)} data-teste="abrir-lixeira">
                <IconeLixeira tamanho={14} /> {t('writer.lixeira.titulo')}
              </button>
            )}
            <button type="button" class="botao principal" onClick={() => void novaHistoria(s)} data-teste="nova-historia">
              <IconeMais tamanho={14} /> {t('writer.cmd.nova-historia')}
            </button>
          </div>
        </header>

        {!s.conta && !s.soMemoria && (
          <p class="aviso-caixa suave" data-teste="aviso-sem-conta">
            {t(noOS ? 'writer.estante.sem-conta.os' : 'writer.estante.sem-conta')}
          </p>
        )}
        <ChavesDaNuvem />
        {s.conta && !s.nucleo && entrouPorMidia() && (
          <div class="aviso-caixa suave" role="note" data-teste="aviso-esperando-midia">
            <p>{t('writer.midia.esperando')}</p>
            <div class="aviso-recuperar-acoes">
              <button type="button" class="botao principal" onClick={() => abrirPorMidia(t)}>
                {t('nucleo.midia.menu')}
              </button>
            </div>
          </div>
        )}
        {s.conta && (s.motivoEspera === 'aparelho-revogado' || faltaram > 0) && (
          <div class="aviso-caixa" role="alert" data-teste="aviso-recuperar-nuvem">
            {confirmandoRecuperar ? (
              <ConfirmacaoDaRecuperacao />
            ) : (
              <p>{faltaram > 0 ? textoDaRecuperacao({ ok: false, faltaram }) : t('writer.nuvem.esperando.revogado')}</p>
            )}
            <BarraDaRecuperacao />
            <div class="aviso-recuperar-acoes">
              {faltaram > 0 && !confirmandoRecuperar ? (
                // RA-3/B3: a pessoa já confirmou; tentar de novo só refaz o que faltou
                <button type="button" class="botao principal" disabled={recuperandoNuvem} data-teste="estante-recuperar-de-novo" onClick={recuperar}>
                  {t(recuperandoNuvem ? 'writer.nuvem.recuperando' : 'writer.nuvem.recuperar.de-novo')}
                </button>
              ) : confirmandoRecuperar ? (
                <>
                  <button type="button" class="botao principal" disabled={recuperandoNuvem} data-teste="estante-recuperar-confirmar" onClick={recuperar}>
                    {t(recuperandoNuvem ? 'writer.nuvem.recuperando' : 'writer.nuvem.recuperar')}
                  </button>
                  <button type="button" class="botao" disabled={recuperandoNuvem} onClick={() => setConfirmandoRecuperar(false)}>
                    {t('writer.computador.servidor.cancelar')}
                  </button>
                </>
              ) : (
                <button type="button" class="botao principal" disabled={recuperandoNuvem} data-teste="estante-recuperar" onClick={() => setConfirmandoRecuperar(true)}>
                  {t('writer.nuvem.recuperar')}
                </button>
              )}
            </div>
          </div>
        )}
        {s.soMemoria && (
          <p class="aviso-caixa memoria" role="alert" data-teste="aviso-memoria">
            <IconeAviso tamanho={14} /> {t('writer.estante.memoria')}
          </p>
        )}

        {dados && dados.conflitos.length > 0 && (
          <div class="aviso-caixa conflito" role="alert" data-teste="aviso-conflitos">
            <p>
              <IconeAviso tamanho={14} /> <strong>{t('writer.conflito.titulo', { count: dados.conflitos.length, n: dados.conflitos.length })}</strong>
            </p>
            <p>{t('writer.conflito.explica')}</p>
            <ul>
              {dados.conflitos.map((c) => (
                <li key={c.id}>
                  <a href={noApp('writer', `escrever/${c.id}`)}>{t('writer.conflito.copia', { titulo: c.titulo || t('writer.cena.sem-titulo'), quando: c.conflito_em ? diaEHora(c.conflito_em) : '' })}</a>
                </li>
              ))}
            </ul>
          </div>
        )}

        {dados && dados.copias.length > 0 && (
          <div class="aviso-caixa" role="alert" data-teste="aviso-copias-de-capitulo">
            <p>
              <IconeAviso tamanho={14} /> <strong>{t('writer.copia-capitulo.titulo', { count: dados.copias.length, n: dados.copias.length })}</strong>
            </p>
            <p>{t('writer.copia-capitulo.explica')}</p>
            <ul>
              {dados.copias.map((c) => (
                <li key={c.id}>
                  <a href={noApp('writer', `historia/${c.id}`)}>
                    {t('writer.copia-capitulo.item', { capitulo: c.capitulo || t('writer.capitulo.sem-titulo'), historia: c.historia || t('writer.historia.sem-titulo') })}
                  </a>
                </li>
              ))}
            </ul>
            <button type="button" class="botao" onClick={() => void viuAsCopias(dados.copias)} data-teste="copias-de-capitulo-entendi">
              {t('writer.copia-capitulo.entendi')}
            </button>
          </div>
        )}

        {temDeOutros && (
          <div class="filtros-estante" role="group" aria-label={t('writer.estante.filtro.rotulo')} data-teste="filtro-estante">
            {(['todas', 'minhas', 'compartilhadas'] as const).map((f) => (
              <button key={f} type="button" class="botao pequeno" aria-pressed={filtro === f} onClick={() => setFiltro(f)} data-teste={`filtro-${f}`}>
                {t(`writer.estante.filtro.${f}`)}
              </button>
            ))}
          </div>
        )}

        {dados === undefined && <p class="carregando">{t('writer.carregando')}</p>}
        {dados && dados.historias.length === 0 && (
          <div class="vazio" data-teste="estante-vazia">
            <p>{t('writer.estante.vazia')}</p>
          </div>
        )}
        {dados && dados.historias.length > 0 && (
          <ul class="livros" data-teste="livros">
            {historiasFiltradas.map((h) => {
              const info = dados.compartilhamento[h.id];
              const selo = seloDe(info);
              return (
                <li key={h.id} class="livro-item">
                  <a class="livro" href={noApp('writer', `historia/${h.id}`)} data-teste="livro">
                    <Capa historia={h} largura={72} />
                    <span class="livro-texto">
                      <strong class="livro-titulo">{h.titulo || t('writer.historia.sem-titulo')}</strong>
                      {selo && (
                        <span class="livro-selo" data-teste="livro-selo">
                          {selo}
                        </span>
                      )}
                      {h.logline && <span class="livro-logline">{h.logline}</span>}
                      <span class="livro-numeros">{palavras(dados.palavras[h.id] ?? 0)}</span>
                      <span class="livro-quando">{t('writer.estante.editada', { quando: haQuanto(dados.ultima[h.id] ?? 0) })}</span>
                    </span>
                  </a>
                  {info && !info.souDono && (
                    <div class="livro-acoes">
                      <MenuAcoes
                        rotulo={t('writer.mais-acoes')}
                        teste="acoes-livro"
                        itens={[
                          {
                            rotulo: t('writer.historia.sair'),
                            perigo: true,
                            teste: 'sair-historia',
                            fazer: () => void sairDaHistoria(h.id),
                          },
                        ]}
                      />
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <aside class="estante-ideias" id="painel-ideias" aria-labelledby="titulo-ideias-soltas">
        <header class="cabeca-tela pequena">
          <h2 id="titulo-ideias-soltas">
            <IconeLampada tamanho={16} /> {t('writer.estante.ideias-soltas')}
          </h2>
          <button type="button" class="botao pequeno" onClick={() => pedir('ideia')} data-teste="nova-ideia-estante">
            <IconeMais tamanho={12} /> {t('writer.cmd.ideia')}
          </button>
        </header>
        {dados && dados.ideias.length === 0 && <p class="dica">{t('writer.ideias.nenhuma-solta')}</p>}
        {dados && dados.ideias.length > 0 && (
          <ul class="ideias-curtas" data-teste="ideias-soltas">
            {dados.ideias.slice(0, 12).map((i) => (
              <li key={i.id} class={i.fixada ? 'fixada' : undefined}>
                <span class="selo-tipo">{t(`writer.tipo.${i.tipo}`)}</span>
                <span>{i.titulo || i.texto.split('\n')[0] || t('writer.ideia.sem-titulo')}</span>
              </li>
            ))}
          </ul>
        )}
        <a class="botao" href={noApp('writer', 'ideias')} data-teste="ir-ideias">
          {t('writer.ideias.abrir-banco')}
        </a>
      </aside>
      {lixeira && <LixeiraDaEstante fechar={() => setLixeira(false)} />}
    </div>
  );
}

/** Usado pela paleta: ir direto a uma história. */
export const irParaHistoria = (id: string) => ir({ tela: 'historia', id });
