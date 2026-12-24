// SPDX-License-Identifier: MPL-2.0

/**
 * COMPARTILHAR E CONVITES (X9-3, `docs/writer/PLANO.md` §15.6):
 * - `Compartilhar`: membros, papéis, escopos (capítulos escolhidos + planejamento), capítulos fechados,
 *   convites `v: 2` com validade 1/7 dias, cancelar convite e tirar membro.
 * - `EntrarComConvite`: colar o link/código (indispensável no Electron e no Writer OS) e confirmar.
 * - `TelaConvite`: rota `/writer/app/convite` (o fragmento `#` já foi salvo só na `sessionStorage`).
 *
 * Sem importar `@codemirror/*` nem `Escrever.tsx` para manter o pacote inicial leve.
 */
import { noApp } from '@ekfrase/interface';
import type { Papel } from '@ekfrase/sincronia';
import { DIAS_DO_CONVITE, ErroDoNucleo, type CapituloComEscopo, type MembroDaHistoria, type PapelDeConvite, type PreviaDoConvite } from '@ekfrase/writer-nucleo/nucleo';
import { useEffect, useRef, useState } from 'preact/hooks';
import { naCasca, noOS, useEstadoCasca } from './computador/casca.ts';
import { conviteComTudo, perdeSemTudo, temOsDeAgora } from './escopos.ts';
import { pulsar, useMembros, useSessao } from './estado.ts';
import { lerConviteGuardado, limparConviteGuardado } from './nucleo.ts';
import { pedir } from './pedidos.ts';
import { ir } from './rotas.ts';
import { diaEHora, listaDeNomes, t, textoDoErro } from './textos.ts';
import { Camada, avisar, confirmar } from './ui.tsx';

const PAPEIS_CONVITE: readonly PapelDeConvite[] = ['leitor', 'comentador', 'escritor', 'editor'];

// os títulos das seções do Compartilhar, que recebem o foco quando a linha da ação some (RA-4/B4)
const TITULO_MEMBROS = '[data-teste="titulo-membros"]';
const TITULO_CONVITES = '[data-teste="titulo-convites"]';
const TITULO_CONVIDAR = '[data-teste="titulo-convidar"]';

/** Índice de cor 0..5 determinístico pelo endereço da pessoa (para tokens `--cursor-0..5` e crachás). */
export function corDoIndice(pessoa: string): number {
  const n = parseInt(pessoa.slice(0, 2), 16);
  return Number.isFinite(n) ? n % 6 : 0;
}

export function papelTexto(p: Papel | null | undefined): string {
  return t(`writer.compartilhar.papel.${p ?? 'nenhum'}`);
}

export function erroDeCompartilhar(e: unknown): string {
  if (e instanceof ErroDoNucleo) return t(`writer.compartilhar.erro.${e.codigo}`);
  return textoDoErro((e as { codigo?: string } | null | undefined)?.codigo);
}

/** O erro de "Sair da história": sem internet, o porquê (RA-2/M2: o que foi escrito sobe antes, e nada mudou). */
export function erroDeSair(e: unknown): string {
  if (e instanceof ErroDoNucleo && e.codigo === 'sem-rede') return t('writer.historia.sair-sem-rede');
  return erroDeCompartilhar(e);
}

export function origemDoConvite(servidorCasca?: string | null): string {
  if (naCasca) {
    try {
      return new URL(servidorCasca ?? 'https://ekfrase.com').origin;
    } catch {
      return 'https://ekfrase.com';
    }
  }
  return location.origin;
}

function resumoEscopos(escopos: readonly string[] | null, caps: readonly CapituloComEscopo[]): string {
  if (!escopos || escopos.includes('*')) {
    const fechadosLiberados = escopos ? escopos.filter((s) => s.startsWith('cap:')).length : 0;
    if (fechadosLiberados > 0) return t('writer.compartilhar.escopo.todos-e-fechados', { count: fechadosLiberados, n: fechadosLiberados });
    return t('writer.compartilhar.escopo.todos');
  }
  const nCaps = escopos.filter((s) => s.startsWith('cap:')).length;
  const temPlan = escopos.includes('plan');
  const titulos = caps
    .filter((c) => c.tag && escopos.includes(`cap:${c.tag}`))
    .map((c) => c.titulo || t('writer.capitulo.sem-titulo'));
  // RA-4/M2: uma lista com todos os abertos não é "todos": os capítulos novos não entram sozinhos
  const fechadosNaLista = caps.filter((c) => c.fechado && c.tag && escopos.includes(`cap:${c.tag}`)).length;
  const base = temOsDeAgora(escopos, caps)
    ? fechadosNaLista > 0
      ? t('writer.compartilhar.escopo.de-agora-e-fechados', { count: fechadosNaLista, n: fechadosNaLista })
      : t('writer.compartilhar.escopo.de-agora')
    : titulos.length > 0 && titulos.length <= 2
      ? listaDeNomes(titulos)
      : nCaps === 0
        ? t('writer.compartilhar.escopo.so-capa')
        : t('writer.compartilhar.escopo.capitulos', { count: nCaps, n: nCaps });
  return temPlan ? t('writer.compartilhar.escopo.com-plan', { base }) : base;
}

export function Compartilhar({ historiaId, fechar }: { historiaId: string; fechar: () => void }) {
  const s = useSessao();
  const n = s.nucleo;
  const m = useMembros(historiaId);
  const estadoCasca = useEstadoCasca();
  const [caps, setCaps] = useState<CapituloComEscopo[]>([]);
  const [editandoMembro, setEditandoMembro] = useState<string | null>(null);
  const [papelConvite, setPapelConvite] = useState<PapelDeConvite>('leitor');
  const [dias, setDias] = useState<(typeof DIAS_DO_CONVITE)[number]>(7);
  const [modoEscopo, setModoEscopo] = useState<'todos' | 'escolhidos'>('todos');
  const [incluirPlan, setIncluirPlan] = useState(false);
  const [capsConvite, setCapsConvite] = useState<Set<string>>(() => new Set());
  const [link, setLink] = useState('');
  const [erro, setErro] = useState('');
  const [ocupado, setOcupado] = useState(false);
  // RA-4/M3: o papel escolhido no <select> (por pessoa) só vale depois do "Salvar papel"; a seta não assina nada
  const [papelEscolhido, setPapelEscolhido] = useState<Record<string, PapelDeConvite>>({});
  // para onde o foco volta quando a ação termina (o botão apertado fica desligado durante ela; RA-4/M3 e B4):
  // seletores dentro da janela, o primeiro que existir
  const [focoDepois, setFocoDepois] = useState<readonly string[] | null>(null);
  const raiz = useRef<HTMLDivElement>(null);

  const carregarCaps = () => {
    if (!n) return;
    void n
      .capitulosComEscopo(historiaId)
      .then(setCaps)
      .catch(() => setCaps([]));
  };

  useEffect(() => {
    carregarCaps();
    if (!n) return undefined;
    const p1 = n.aoMudarMembros((id) => id === historiaId && carregarCaps());
    const p2 = s.aoMudar(() => carregarCaps());
    return () => {
      p1();
      p2();
    };
  }, [n, historiaId]);

  // a escolha que já virou o papel da pessoa (ou que a pessoa nem tem mais) sai da lista de escolhas
  useEffect(() => {
    if (!m) return;
    setPapelEscolhido((prev) => {
      const fica = Object.entries(prev).filter(([end, p]) => m.membros.some((x) => x.endereco === end && x.papel !== p));
      return fica.length === Object.keys(prev).length ? prev : Object.fromEntries(fica);
    });
  }, [m]);

  // devolve o foco depois da ação, se ele se perdeu (no <body>) ou ficou dentro da janela
  useEffect(() => {
    if (ocupado || !focoDepois) return;
    setFocoDepois(null);
    const ativo = document.activeElement;
    if (ativo && ativo !== document.body && !raiz.current?.contains(ativo)) return;
    for (const sel of focoDepois) {
      const alvo = raiz.current?.querySelector<HTMLElement>(sel);
      if (alvo) {
        alvo.focus();
        return;
      }
    }
  }, [ocupado, focoDepois]);

  const mudarPapelConvite = (novo: PapelDeConvite) => {
    setPapelConvite(novo);
    // DEC-P089 #4: editor e escritor recebem planejamento por padrão; comentador e leitor não
    setIncluirPlan(novo === 'editor' || novo === 'escritor');
  };

  if (!n || !s.conta) {
    return (
      <Camada titulo={t('writer.compartilhar.titulo')} fechar={fechar} teste="compartilhar">
        <p class="dica">{t('writer.compartilhar.precisa-conta')}</p>
      </Camada>
    );
  }

  /**
   * `foco`: para onde vai o foco quando a ação termina (seletores dentro da janela, o primeiro que existir); `focoNoErro`, se
   * ela falhar (o padrão é o mesmo). Devolve se deu certo.
   */
  const fazer = async (f: () => Promise<void>, foco?: readonly string[], focoNoErro: readonly string[] | undefined = foco): Promise<boolean> => {
    setOcupado(true);
    setErro('');
    let deu = false;
    try {
      await f();
      deu = true;
    } catch (e) {
      setErro(erroDeCompartilhar(e));
    } finally {
      const alvo = deu ? foco : focoNoErro;
      if (alvo) setFocoDepois(alvo);
      setOcupado(false);
    }
    return deu;
  };

  const doMembro = (endereco: string, teste: string) => `[data-membro="${CSS.escape(endereco)}"] [data-teste="${teste}"]`;
  const doCapitulo = (id: string) => `[data-cap-escopo="${CSS.escape(id)}"] [data-teste="capitulo-fechar"]`;
  const doConvite = (nConvite: number) => `[data-convite="${nConvite}"] [data-teste="convite-cancelar-aberto"]`;

  const salvarPapel = (x: MembroDaHistoria, papel: PapelDeConvite) => fazer(() => n.mudarPapel(historiaId, x.endereco, papel), [doMembro(x.endereco, 'membro-papel')]);

  const toggleCapConvite = (id: string) => {
    setCapsConvite((prev) => {
      const novo = new Set(prev);
      if (novo.has(id)) novo.delete(id);
      else novo.add(id);
      return novo;
    });
  };

  const convidar = () =>
    fazer(async () => {
      const fechadoPorId = new Set(caps.filter((c) => c.fechado).map((c) => c.id));
      const padraoPlan = papelConvite === 'editor' || papelConvite === 'escritor';
      let frag: string;
      if (modoEscopo === 'todos') {
        const fechadosMarcados = caps.filter((c) => c.fechado && capsConvite.has(c.id));
        if (padraoPlan && incluirPlan) {
          const extras = fechadosMarcados.filter((c) => c.tag).map((c) => `cap:${c.tag}`);
          frag = await n.convidar(historiaId, {
            papel: papelConvite,
            dias,
            ...(extras.length > 0 ? { escopos: ['*', ...extras] } : {}),
          });
        } else if (!padraoPlan && !incluirPlan && fechadosMarcados.length === 0) {
          frag = await n.convidar(historiaId, { papel: papelConvite, dias });
        } else {
          const abertosIds = caps.filter((c) => !fechadoPorId.has(c.id)).map((c) => c.id);
          const marcadosIds = fechadosMarcados.map((c) => c.id);
          frag = await n.convidar(historiaId, {
            papel: papelConvite,
            dias,
            capituloIds: [...abertosIds, ...marcadosIds],
            incluirPlan,
          });
        }
      } else {
        frag = await n.convidar(historiaId, {
          papel: papelConvite,
          dias,
          capituloIds: [...capsConvite],
          incluirPlan,
        });
      }
      setLink(`${origemDoConvite(estadoCasca?.servidor)}${noApp('writer', 'convite')}#${frag}`);
    }, ['[data-teste="convite-link"]', '[data-teste="convite-criar"]'], ['[data-teste="convite-criar"]']);

  // RA-4/B3: o código para colar é o fragmento do link (o "Entrar com convite" aceita os dois); não passa pelo navegador
  const codigo = link.slice(link.indexOf('#') + 1);

  const copiar = async (texto: string, aviso: string) => {
    try {
      await navigator.clipboard.writeText(texto);
      avisar(t(aviso));
    } catch {
      // sem permissão na área de transferência: o campo readOnly fica selecionado
    }
  };

  const tirar = async (x: MembroDaHistoria) => {
    const nome = x.nome || t('writer.compartilhar.alguem');
    if (!(await confirmar(t('writer.compartilhar.confirmar-tirar', { nome }), t('writer.compartilhar.tirar'), true))) return;
    // a linha some: o foco vai ao título da lista (B4)
    await fazer(() => n.tirar(historiaId, x.endereco), [TITULO_MEMBROS], [doMembro(x.endereco, 'membro-tirar'), TITULO_MEMBROS]);
  };

  const cancelarConvite = (nConvite: number) => {
    // a linha some (e a seção inteira, se era o último convite): o foco vai ao título que fica (B4)
    const ultimo = (m?.convites.length ?? 0) <= 1;
    return fazer(() => n.cancelarConvite(historiaId, nConvite), ultimo ? [TITULO_CONVIDAR, TITULO_MEMBROS] : [TITULO_CONVITES, TITULO_CONVIDAR], [doConvite(nConvite), TITULO_CONVITES]);
  };

  const alternarFechado = async (c: CapituloComEscopo) => {
    const titulo = c.titulo || t('writer.capitulo.sem-titulo');
    if (!c.fechado && (m?.membros.length ?? 0) > 1) {
      if (!(await confirmar(t('writer.compartilhar.confirmar-fechar', { titulo }), t('writer.compartilhar.fechar-cap'), true))) return;
    }
    await fazer(() => n.fecharCapitulo(historiaId, c.id, !c.fechado), [doCapitulo(c.id)]);
  };

  const sairDaHistoria = async () => {
    if (!(await confirmar(t('writer.historia.sair-pergunta'), t('writer.historia.sair'), true))) return;
    setOcupado(true);
    setErro('');
    try {
      await n.sairDaHistoria(historiaId);
      pulsar();
      fechar();
      avisar(t('writer.historia.saiu'));
      ir({ tela: 'estante' });
    } catch (e) {
      setErro(erroDeSair(e));
      setFocoDepois(['[data-teste="compartilhar-sair"]']);
    } finally {
      setOcupado(false);
    }
  };

  const qtdChavesEstimada = modoEscopo === 'escolhidos' ? capsConvite.size + (incluirPlan ? 1 : 0) + 1 : caps.length + 2;

  return (
    <Camada titulo={t('writer.compartilhar.titulo')} fechar={fechar} teste="compartilhar">
      {!m ? (
        <p class="carregando">{t('writer.carregando')}</p>
      ) : (
        <div class="compartilhar" ref={raiz}>
          {m.fora && (
            <p class="aviso-caixa" role="status" data-teste="compartilhar-fora">
              {t('writer.compartilhar.fora')}
            </p>
          )}

          <h3 tabIndex={-1} data-teste="titulo-membros">
            {t('writer.compartilhar.membros')}
          </h3>
          <ul class="lista-compartilhar" data-teste="compartilhar-membros">
            {m.membros.map((x) => {
              const nome = x.nome || t('writer.compartilhar.alguem');
              const rotulo = x.endereco === n.pessoa ? t('writer.compartilhar.voce', { nome }) : nome;
              const escolhido = papelEscolhido[x.endereco];
              const papelPendente = escolhido !== undefined && escolhido !== x.papel ? escolhido : null;
              return (
                <li key={x.endereco} class="membro-item" data-membro={x.endereco}>
                  <div class="membro-linha">
                    <div class="membro-info">
                      <span class={`cracha cracha-${corDoIndice(x.endereco)}`}>{rotulo}</span>
                      <small class="dica">
                        {papelTexto(x.papel)}
                        {/* quem não cuida da história não recebe o acesso dos outros (B7): só o papel */}
                        {x.papel === 'dono' ? ` · ${t('writer.compartilhar.escopo.todos')}` : x.escopos || m.cuido ? ` · ${resumoEscopos(x.escopos, caps)}` : ''}
                      </small>
                    </div>
                    {m.souDono && x.papel !== 'dono' && (
                      <div class="membro-acoes">
                        <select
                          aria-label={t('writer.compartilhar.papel-de', { nome })}
                          value={papelPendente ?? x.papel}
                          disabled={ocupado}
                          onChange={(e) => {
                            const novo = e.currentTarget.value as PapelDeConvite;
                            setPapelEscolhido((prev) => ({ ...prev, [x.endereco]: novo }));
                          }}
                          data-teste="membro-papel"
                        >
                          {PAPEIS_CONVITE.map((p) => (
                            <option key={p} value={p}>
                              {papelTexto(p)}
                            </option>
                          ))}
                        </select>
                        {papelPendente && (
                          <button
                            type="button"
                            class="botao pequeno principal"
                            disabled={ocupado}
                            aria-label={t('writer.compartilhar.salvar-papel-de', { nome })}
                            onClick={() => void salvarPapel(x, papelPendente)}
                            data-teste="membro-papel-salvar"
                          >
                            {t('writer.compartilhar.salvar-papel')}
                          </button>
                        )}
                        <button
                          type="button"
                          class="botao pequeno"
                          disabled={ocupado}
                          aria-expanded={editandoMembro === x.endereco}
                          onClick={() => setEditandoMembro(editandoMembro === x.endereco ? null : x.endereco)}
                          data-teste="membro-escopos"
                        >
                          {t('writer.compartilhar.acesso')}
                        </button>
                        <button type="button" class="botao pequeno perigo" disabled={ocupado} onClick={() => void tirar(x)} data-teste="membro-tirar">
                          {t('writer.compartilhar.tirar')}
                        </button>
                      </div>
                    )}
                  </div>
                  {m.souDono && editandoMembro === x.endereco && (
                    <EditorDeEscopos
                      membro={x}
                      caps={caps}
                      ocupado={ocupado}
                      salvar={async (novos) => {
                        // deu certo: o editor fecha e o foco volta ao "Acesso" dele; falhou: fica aberto, no Salvar (B4)
                        const acesso = doMembro(x.endereco, 'membro-escopos');
                        if (await fazer(() => n.mudarEscopos(historiaId, x.endereco, novos), [acesso], [doMembro(x.endereco, 'membro-escopos-salvar'), acesso])) {
                          setEditandoMembro(null);
                        }
                      }}
                      cancelar={() => {
                        setEditandoMembro(null);
                        setFocoDepois([doMembro(x.endereco, 'membro-escopos')]);
                      }}
                    />
                  )}
                </li>
              );
            })}
          </ul>

          {m.souDono && caps.length > 0 && (
            <section class="compartilhar-secao" data-teste="compartilhar-capitulos">
              <h3>{t('writer.compartilhar.capitulos-fechados')}</h3>
              <p class="dica">{t('writer.compartilhar.capitulos-fechados-dica')}</p>
              <ul class="lista-compartilhar">
                {caps.map((c) => (
                  <li key={c.id} class="membro-linha" data-cap-escopo={c.id}>
                    <div>
                      <strong>{c.titulo || t('writer.capitulo.sem-titulo')}</strong>
                      <small class="dica"> · {t(c.fechado ? 'writer.compartilhar.cap-fechado' : 'writer.compartilhar.cap-aberto')}</small>
                    </div>
                    <button type="button" class="botao pequeno" disabled={ocupado} onClick={() => void alternarFechado(c)} data-teste="capitulo-fechar">
                      {t(c.fechado ? 'writer.compartilhar.abrir-cap' : 'writer.compartilhar.fechar-cap')}
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          )}

          {m.souDono && (
            <section class="compartilhar-secao" data-teste="compartilhar-convidar">
              <h3 tabIndex={-1} data-teste="titulo-convidar">
                {t('writer.compartilhar.convidar')}
              </h3>
              <div class="campo">
                <label for="convite-papel">{t('writer.compartilhar.papel')}</label>
                <select id="convite-papel" value={papelConvite} onChange={(e) => mudarPapelConvite(e.currentTarget.value as PapelDeConvite)} data-teste="convite-papel">
                  {PAPEIS_CONVITE.map((p) => (
                    <option key={p} value={p}>
                      {papelTexto(p)}
                    </option>
                  ))}
                </select>
                <small class="dica">{t(`writer.compartilhar.papel-dica.${papelConvite}`)}</small>
              </div>
              <div class="campo">
                <label for="convite-dias">{t('writer.compartilhar.validade')}</label>
                <select id="convite-dias" value={String(dias)} onChange={(e) => setDias(e.currentTarget.value === '1' ? 1 : 7)} data-teste="convite-dias">
                  {DIAS_DO_CONVITE.map((d) => (
                    <option key={d} value={String(d)}>
                      {t('writer.compartilhar.dias', { count: d, n: d })}
                    </option>
                  ))}
                </select>
              </div>
              <fieldset class="grupo-escopo">
                <legend>{t('writer.compartilhar.quais-capitulos')}</legend>
                <label class="opcao-linha">
                  <input type="radio" name="convite-escopo" checked={modoEscopo === 'todos'} onChange={() => setModoEscopo('todos')} data-teste="convite-escopo-todos" />
                  <span>{t(conviteComTudo(papelConvite, 'todos', incluirPlan) ? 'writer.compartilhar.escopo.todos' : 'writer.compartilhar.escopo.de-agora')}</span>
                </label>
                <label class="opcao-linha">
                  <input type="radio" name="convite-escopo" checked={modoEscopo === 'escolhidos'} onChange={() => setModoEscopo('escolhidos')} data-teste="convite-escopo-escolhidos" />
                  <span>{t('writer.compartilhar.escopo.escolhidos')}</span>
                </label>
                <label class="opcao-linha">
                  <input type="checkbox" checked={incluirPlan} onChange={(e) => setIncluirPlan(e.currentTarget.checked)} data-teste="convite-plan" />
                  <span>{t('writer.compartilhar.escopo.plan')}</span>
                </label>
                {(modoEscopo === 'escolhidos' || caps.some((c) => c.fechado)) && caps.length > 0 && (
                  <div class="caps-escolha">
                    {caps
                      .filter((c) => modoEscopo === 'escolhidos' || c.fechado)
                      .map((c) => (
                        <label key={c.id} class="opcao-linha">
                          <input type="checkbox" checked={capsConvite.has(c.id)} onChange={() => toggleCapConvite(c.id)} data-teste="convite-cap" />
                          <span>
                            {c.titulo || t('writer.capitulo.sem-titulo')}
                            {c.fechado ? ` (${t('writer.compartilhar.cap-fechado')})` : ''}
                          </span>
                        </label>
                      ))}
                  </div>
                )}
                <AvisoDoEscopo papel={papelConvite} comTudo={conviteComTudo(papelConvite, modoEscopo, incluirPlan)} teste="convite-escopo-aviso" />
              </fieldset>
              {qtdChavesEstimada > 62 && <p class="dica">{t('writer.compartilhar.aviso-muitas-chaves')}</p>}
              <div class="acoes-linha esquerda">
                <button type="button" class="botao principal" disabled={ocupado} onClick={() => void convidar()} data-teste="convite-criar">
                  {t('writer.compartilhar.criar-link')}
                </button>
              </div>
              {link && (
                <div class="convite-gerado">
                  <input class="link-convite" readOnly value={link} aria-label={t('writer.compartilhar.link')} onFocus={(e) => e.currentTarget.select()} data-teste="convite-link" />
                  <div class="acoes-linha esquerda">
                    <button type="button" class="botao" onClick={() => void copiar(link, 'writer.compartilhar.copiado')} data-teste="convite-copiar">
                      {t('writer.compartilhar.copiar')}
                    </button>
                  </div>
                  <p class="dica">{t('writer.compartilhar.link-dica')}</p>
                  <label for="convite-codigo">{t('writer.compartilhar.codigo')}</label>
                  <textarea
                    id="convite-codigo"
                    class="link-convite codigo-convite"
                    readOnly
                    rows={3}
                    value={codigo}
                    spellcheck={false}
                    onFocus={(e) => e.currentTarget.select()}
                    data-teste="convite-codigo"
                  />
                  <div class="acoes-linha esquerda">
                    <button type="button" class="botao" onClick={() => void copiar(codigo, 'writer.compartilhar.codigo-copiado')} data-teste="convite-copiar-codigo">
                      {t('writer.compartilhar.copiar-codigo')}
                    </button>
                  </div>
                  <p class="dica">{t('writer.compartilhar.codigo-dica')}</p>
                  <p class="dica">{t('writer.compartilhar.conferir-quem-entrou')}</p>
                </div>
              )}
            </section>
          )}

          {m.souDono && m.convites.length > 0 && (
            <section class="compartilhar-secao" data-teste="compartilhar-convites">
              <h3 tabIndex={-1} data-teste="titulo-convites">
                {t('writer.compartilhar.convites-abertos')}
              </h3>
              <ul class="lista-compartilhar">
                {m.convites.map((c) => (
                  <li key={c.n} class="membro-linha" data-convite={c.n}>
                    <div>
                      <strong>{papelTexto(c.papel)}</strong>
                      <small class="dica">
                        {' '}
                        · {resumoEscopos(c.escopos, caps)} · {t('writer.compartilhar.ate', { data: diaEHora(c.ate) })}
                      </small>
                    </div>
                    <button
                      type="button"
                      class="botao pequeno"
                      disabled={ocupado}
                      onClick={() => void cancelarConvite(c.n)}
                      data-teste="convite-cancelar-aberto"
                    >
                      {t('writer.cancelar')}
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          )}

          {!m.souDono && (
            <div class="compartilhar-secao">
              {!m.fora && <p class="dica">{t('writer.compartilhar.so-dono')}</p>}
              <div class="acoes-linha esquerda">
                <button type="button" class="botao perigo" disabled={ocupado} onClick={() => void sairDaHistoria()} data-teste="compartilhar-sair">
                  {t('writer.historia.sair')}
                </button>
              </div>
            </div>
          )}

          <p class="dica">{t('writer.compartilhar.privacidade')}</p>
          {erro && (
            <p class="aviso-caixa" role="alert" data-teste="compartilhar-erro">
              {erro}
            </p>
          )}
        </div>
      )}
    </Camada>
  );
}

/**
 * O que o acesso escolhido quer dizer (RA-4/M2): com `*`, também os capítulos novos; com uma lista, só os de agora (o dono libera
 * os novos), e o editor e o escritor deixam de fazer o que dependia da história inteira.
 */
function AvisoDoEscopo({ papel, comTudo, teste }: { papel: string; comTudo: boolean; teste: string }) {
  if (comTudo) return <small class="dica" data-teste={teste}>{t('writer.compartilhar.escopo.todos-dica')}</small>;
  return (
    <small class={perdeSemTudo(papel) ? 'dica aviso-escopo' : 'dica'} data-teste={teste} data-restrito={perdeSemTudo(papel) ? papel : undefined}>
      {perdeSemTudo(papel) ? `${t(`writer.compartilhar.restrito.${papel}`)} ` : ''}
      {t('writer.compartilhar.escopo.de-agora-dica')}
    </small>
  );
}

function EditorDeEscopos({
  membro,
  caps,
  ocupado,
  salvar,
  cancelar,
}: {
  membro: MembroDaHistoria;
  caps: readonly CapituloComEscopo[];
  ocupado: boolean;
  salvar: (escopos: string[]) => Promise<void>;
  cancelar: () => void;
}) {
  const atuais = membro.escopos ?? ['*'];
  const [amplo, setAmplo] = useState(atuais.includes('*'));
  const [plan, setPlan] = useState(atuais.includes('*') || atuais.includes('plan'));
  const [tags, setTags] = useState<Set<string>>(() => new Set(atuais.filter((s) => s.startsWith('cap:'))));

  const toggle = (tag: string) => {
    setTags((prev) => {
      const novo = new Set(prev);
      if (novo.has(tag)) novo.delete(tag);
      else novo.add(tag);
      return novo;
    });
  };

  const confirmarEscopos = () => {
    if (amplo) {
      const fechadosTags = caps.filter((c) => c.fechado && c.tag && tags.has(`cap:${c.tag}`)).map((c) => `cap:${c.tag}`);
      void salvar(['*', ...fechadosTags]);
      return;
    }
    const lista = ['capa', ...(plan ? ['plan'] : []), ...tags];
    void salvar(lista);
  };

  return (
    <div class="editor-escopos" data-teste="editor-escopos">
      <label class="opcao-linha">
        <input type="radio" name={`esc-${membro.endereco}`} checked={amplo} onChange={() => setAmplo(true)} data-teste="membro-escopo-todos" />
        <span>{t('writer.compartilhar.escopo.todos')}</span>
      </label>
      <label class="opcao-linha">
        <input type="radio" name={`esc-${membro.endereco}`} checked={!amplo} onChange={() => setAmplo(false)} data-teste="membro-escopo-escolhidos" />
        <span>{t('writer.compartilhar.escopo.escolhidos')}</span>
      </label>
      {!amplo && (
        <label class="opcao-linha">
          <input type="checkbox" checked={plan} onChange={(e) => setPlan(e.currentTarget.checked)} data-teste="membro-escopo-plan" />
          <span>{t('writer.compartilhar.escopo.plan')}</span>
        </label>
      )}
      {caps
        .filter((c) => c.tag && (!amplo || c.fechado))
        .map((c) => {
          const esc = `cap:${c.tag}`;
          return (
            <label key={c.id} class="opcao-linha">
              <input type="checkbox" checked={tags.has(esc)} onChange={() => toggle(esc)} data-teste="membro-escopo-cap" />
              <span>
                {c.titulo || t('writer.capitulo.sem-titulo')}
                {c.fechado ? ` (${t('writer.compartilhar.cap-fechado')})` : ''}
              </span>
            </label>
          );
        })}
      <AvisoDoEscopo papel={membro.papel} comTudo={amplo} teste="membro-escopo-aviso" />
      <div class="acoes-linha esquerda">
        <button type="button" class="botao pequeno" onClick={cancelar} data-teste="membro-escopos-cancelar">
          {t('writer.cancelar')}
        </button>
        <button type="button" class="botao pequeno principal" disabled={ocupado} onClick={confirmarEscopos} data-teste="membro-escopos-salvar">
          {t('writer.compartilhar.salvar-acesso')}
        </button>
      </div>
    </div>
  );
}

/** Janela "Entrar com convite": para web, Electron e Writer OS (colar o link ou código). */
export function EntrarComConvite({ fechar }: { fechar: () => void }) {
  const s = useSessao();
  const n = s.nucleo;
  const [texto, setTexto] = useState('');
  const [previa, setPrevia] = useState<PreviaDoConvite | null>(null);
  const [erro, setErro] = useState('');
  const [ocupado, setOcupado] = useState(false);

  const conferir = async (e: Event) => {
    e.preventDefault();
    if (!n || !texto.trim()) return;
    setOcupado(true);
    setErro('');
    try {
      setPrevia(await n.verConvite(texto));
    } catch (er) {
      setErro(erroDeCompartilhar(er));
    } finally {
      setOcupado(false);
    }
  };

  const aceitar = async () => {
    if (!n) return;
    setOcupado(true);
    setErro('');
    try {
      const id = await n.aceitarConvite(texto);
      pulsar();
      fechar();
      avisar(t('writer.convite.entrou', { dono: previa?.donoNome || t('writer.compartilhar.alguem') }));
      ir({ tela: 'historia', id });
    } catch (er) {
      setErro(erroDeCompartilhar(er));
      setOcupado(false);
    }
  };

  return (
    <Camada titulo={t('writer.convite.entrar-titulo')} fechar={fechar} teste="entrar-convite">
      {!n || !s.conta ? (
        <p class="dica">{t('writer.convite.precisa-conta')}</p>
      ) : !previa ? (
        <form onSubmit={(e) => void conferir(e)}>
          <div class="campo">
            <label for="convite-campo">{t('writer.convite.campo')}</label>
            <input
              id="convite-campo"
              value={texto}
              onInput={(e) => setTexto(e.currentTarget.value)}
              placeholder={t('writer.convite.campo-dica')}
              data-foco-inicial
              data-teste="convite-campo"
            />
          </div>
          {erro && (
            <p class="aviso-caixa" role="alert" data-teste="convite-erro">
              {erro}
            </p>
          )}
          <div class="acoes-linha">
            <button type="button" class="botao" onClick={fechar}>
              {t('writer.cancelar')}
            </button>
            <button type="submit" class="botao principal" disabled={ocupado || !texto.trim()} aria-busy={ocupado} data-teste="convite-continuar">
              {t('writer.convite.continuar')}
            </button>
          </div>
        </form>
      ) : (
        <div class="convite-confirmacao">
          <p data-teste="convite-resumo">
            {t('writer.convite.confirmar', {
              dono: previa.donoNome || t('writer.compartilhar.alguem'),
              papel: papelTexto(previa.papel),
            })}
          </p>
          <p class="dica">{resumoEscopos(previa.escopos, [])}</p>
          {erro && (
            <p class="aviso-caixa" role="alert" data-teste="convite-erro">
              {erro}
            </p>
          )}
          <div class="acoes-linha">
            <button type="button" class="botao" onClick={() => setPrevia(null)} disabled={ocupado} data-teste="convite-cancelar">
              {t('writer.cancelar')}
            </button>
            <button type="button" class="botao principal" onClick={() => void aceitar()} disabled={ocupado} aria-busy={ocupado} data-foco-inicial data-teste="convite-aceitar">
              {t('writer.convite.aceitar')}
            </button>
          </div>
        </div>
      )}
    </Camada>
  );
}

/** Rota `/writer/app/convite`: confirma antes de assinar o `aceita` do link guardado na `sessionStorage`. */
export function TelaConvite() {
  const s = useSessao();
  const n = s.nucleo;
  const [frag] = useState<string | null>(() => lerConviteGuardado());
  const [previa, setPrevia] = useState<PreviaDoConvite | null>(null);
  const [erro, setErro] = useState('');
  const [ocupado, setOcupado] = useState(false);

  useEffect(() => {
    if (!frag || !n || !s.conta) return;
    let vivo = true;
    setErro('');
    void n
      .verConvite(frag)
      .then((p) => {
        if (vivo) setPrevia(p);
      })
      .catch((er) => {
        if (vivo) setErro(erroDeCompartilhar(er));
      });
    return () => {
      vivo = false;
    };
  }, [frag, n, s.conta]);

  const cancelar = () => {
    limparConviteGuardado();
    ir({ tela: 'estante' });
  };

  const aceitar = async () => {
    if (!n || !frag) return;
    setOcupado(true);
    setErro('');
    try {
      const id = await n.aceitarConvite(frag);
      limparConviteGuardado();
      pulsar();
      avisar(t('writer.convite.entrou', { dono: previa?.donoNome || t('writer.compartilhar.alguem') }));
      ir({ tela: 'historia', id });
    } catch (er) {
      setErro(erroDeCompartilhar(er));
      setOcupado(false);
    }
  };

  return (
    <div class="tela-convite" data-teste="tela-convite">
      <h1>{t('writer.convite.titulo')}</h1>
      {!frag ? (
        <div class="vazio">
          <p>{t('writer.convite.sem-codigo')}</p>
          <div class="acoes-linha">
            <button type="button" class="botao" onClick={() => ir({ tela: 'estante' })}>
              {t('writer.estante.ir')}
            </button>
            {s.conta && n && (
              <button type="button" class="botao principal" onClick={() => pedir('entrar-convite')} data-teste="convite-colar">
                {t('writer.cmd.entrar-convite')}
              </button>
            )}
          </div>
        </div>
      ) : !s.conta || !n ? (
        <div class="aviso-caixa">
          <p>{t('writer.convite.precisa-conta')}</p>
          <div class="acoes-linha esquerda">
            <button
              type="button"
              class="botao principal"
              onClick={() => (noOS ? pedir('conta') : document.querySelector<HTMLElement>(`.ekf-acoes button[aria-label="${t('nucleo.conta.entrar.ekfrase')}"]`)?.click())}
              data-teste="convite-entrar"
            >
              {t('writer.cmd.entrar')}
            </button>
            <button type="button" class="botao" onClick={cancelar}>
              {t('writer.cancelar')}
            </button>
          </div>
        </div>
      ) : erro ? (
        <div class="aviso-caixa" role="alert" data-teste="convite-erro">
          <p>{erro}</p>
          <div class="acoes-linha esquerda">
            <button type="button" class="botao" onClick={cancelar}>
              {t('writer.estante.ir')}
            </button>
          </div>
        </div>
      ) : !previa ? (
        <p class="carregando">{t('writer.carregando')}</p>
      ) : (
        <div class="convite-cartao">
          <p data-teste="convite-resumo">
            {t('writer.convite.confirmar', {
              dono: previa.donoNome || t('writer.compartilhar.alguem'),
              papel: papelTexto(previa.papel),
            })}
          </p>
          <p class="dica">{resumoEscopos(previa.escopos, [])}</p>
          <div class="acoes-linha esquerda">
            <button type="button" class="botao" onClick={cancelar} disabled={ocupado} data-teste="convite-cancelar">
              {t('writer.cancelar')}
            </button>
            <button type="button" class="botao principal" onClick={() => void aceitar()} disabled={ocupado} aria-busy={ocupado} data-teste="convite-aceitar">
              {t('writer.convite.aceitar')}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
