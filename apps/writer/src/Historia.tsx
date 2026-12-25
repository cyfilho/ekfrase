// SPDX-License-Identifier: MPL-2.0

/**
 * A HISTÓRIA (PLANO §2.1 item 2 e §15.6): a árvore capítulos → cenas, o status e as palavras de cada cena, a
 * meta, a ficha numa gaveta, Compartilhar e quem está em cada cena (sem vazar capítulos fechados).
 *
 * Teclado (§2.4): cada linha da árvore recebe foco. ↑ ↓ andam entre as linhas; Alt+↑ ↓ movem a cena
 * ou o capítulo (quando tem escrita); Alt+→ / Alt+← movem dentro/fora de capítulo; Enter abre a cena;
 * Ctrl+Enter cria uma cena logo abaixo; F2 renomeia; Delete apaga. Em modo leitura/comentário, a árvore
 * continua 100% navegável por teclado para ler cenas sem alterar a estrutura.
 */
import { noApp } from '@ekfrase/interface';
import { partesHlc, porOrdem, type Arvore, type Capitulo, type Cena, type Historia as THistoria, type Totais } from '@ekfrase/writer-nucleo';
import type { CapituloFechadoComLinha } from '@ekfrase/writer-nucleo/nucleo';
import type { TargetedKeyboardEvent } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { Capa, capaDe, proximaCapa } from './Capa.tsx';
import { Compartilhar, corDoIndice, erroDeCompartilhar, erroDeSair, nomeNaPresenca, papelTexto } from './Compartilhar.tsx';
import { comOCapitulo, quemTinhaOsDeAgora, type CapituloDoEscopo } from './escopos.ts';
import { GavetaAlteracoes } from './Alteracoes.tsx';
import { GavetaConversa } from './Conversa.tsx';
import { ApagarHistoria, LixeiraDaHistoria } from './Lixeira.tsx';
import { SeletorStatus } from './SeletorStatus.tsx';
import { teclaDe, useComandos } from './comandos.ts';
import { pulsar, useMembros, useNaoLidas, usePresencaHistoria, useSessao, useVivo } from './estado.ts';
import { IconeAlca, IconeAlteracoes, IconeAviso, IconeComentario, IconeConversa, IconeMais, IconeNotas, IconePena } from './icones.tsx';
import { comenta, cuida, escreveTexto, vePlanejamento } from './papeis.ts';
import { useHistoriaDeAgora } from './pedidos.ts';
import { ir } from './rotas.ts';
import { diaEHora, listaDeNomes, palavras, t, textoDoErro, tr } from './textos.ts';
import { Camada, Campo, MenuAcoes, avisar, confirmar } from './ui.tsx';

interface Dados {
  arvore: Arvore;
  totais: Totais;
  /** Os capítulos fechados que esta pessoa não abre, mas que o autor deixou à vista (B7): só o lugar. */
  fechados: readonly CapituloFechadoComLinha[];
}

type NaArvore = { capitulo: Capitulo; cenas: readonly Cena[] } | { fechado: CapituloFechadoComLinha };

/** Os capítulos e as linhas "Capítulo fechado" na ordem da história (a mesma regra do `porOrdem` do núcleo). */
function comOsFechados(capitulos: Arvore['capitulos'], fechados: readonly CapituloFechadoComLinha[]): NaArvore[] {
  if (fechados.length === 0) return [...capitulos];
  const de = (x: NaArvore) => ('fechado' in x ? x.fechado : x.capitulo);
  return [...capitulos, ...fechados.map((fechado) => ({ fechado }))].sort((x, y) => porOrdem(de(x), de(y)));
}

type Item = { tipo: 'cena'; cena: Cena } | { tipo: 'capitulo'; capitulo: Capitulo };
type Arrastando = { tipo: 'cena' | 'capitulo'; id: string } | null;

const falhou = (e: unknown) => avisar(textoDoErro((e as { codigo?: string }).codigo), 'erro');

export function Historia({ id }: { id: string }) {
  const s = useSessao();
  const dados = useVivo(
    async (x): Promise<Dados> => ({
      arvore: await x.escrita.arvore(id),
      totais: await x.escrita.totais(id),
      fechados: x.nucleo ? await x.nucleo.capitulosFechadosComLinha(id).catch(() => []) : [],
    }),
    [id],
  );
  const membros = useMembros(id);
  const presenca = usePresencaHistoria(id);
  useHistoriaDeAgora(id);

  const [ficha, setFicha] = useState(false);
  const [compartilhar, setCompartilhar] = useState(false);
  const [conversa, setConversa] = useState(false);
  const [alteracoes, setAlteracoes] = useState(false);
  const [lixeira, setLixeira] = useState(false);
  const [apagando, setApagando] = useState(false);
  const [comentariosPorCena, setComentariosPorCena] = useState<Record<string, number>>({});
  const [renomear, setRenomear] = useState<Item | null>(null);
  const focarDepois = useRef<string | null>(null);
  /** Depois de apagar pelo teclado: a linha nesta posição (ou a última, ou o título) recebe o foco. */
  const focarPosicao = useRef<number | null>(null);
  const arvoreRef = useRef<HTMLDivElement>(null);
  const [, setArrastandoEstado] = useState<Arrastando>(null);
  // os eventos de arrastar leem daqui (o estado só chega depois do próximo desenho)
  const arrastandoRef = useRef<Arrastando>(null);
  const setArrastando = (a: Arrastando) => {
    arrastandoRef.current = a;
    setArrastandoEstado(a);
  };
  const [alvo, setAlvo] = useState<string | null>(null);
  const fila = useRef<Promise<unknown>>(Promise.resolve());
  /** Um movimento de cada vez: com a tecla repetida, cada um parte da árvore que o anterior deixou. */
  const emFila = (f: () => Promise<unknown>): Promise<unknown> => (fila.current = fila.current.then(f).catch(falhou));

  // anuncia presença na árvore quando a história é compartilhada (renova a cada 15 s)
  useEffect(() => {
    const n = s.nucleo;
    if (!n || !membros?.compartilhada || membros.fora) return;
    const anunciar = () => void n.anunciarPresenca(id, { onde: 'arvore', cena: null }).catch(() => undefined);
    anunciar();
    const timer = setInterval(anunciar, 15_000);
    return () => {
      clearInterval(timer);
      void n.anunciarPresenca(id, null).catch(() => undefined);
    };
  }, [s.nucleo, id, membros?.compartilhada, membros?.fora]);

  // depois de mover ou criar, o foco fica no item (a árvore foi desenhada de novo)
  // (vale até a pessoa pôr o foco em outro lugar: com a tecla repetida, a linha é desenhada várias vezes)
  useEffect(() => {
    const pos = focarPosicao.current;
    if (pos !== null && dados) {
      focarPosicao.current = null;
      const todas = [...(arvoreRef.current?.querySelectorAll<HTMLElement>('.linha') ?? [])];
      // a linha que ficou no lugar da apagada; sem nenhuma linha, o título da tela (o foco nunca se perde)
      const el = todas[Math.min(pos, todas.length - 1)] ?? document.querySelector<HTMLElement>('#conteudo h1');
      if (el) {
        if (!el.hasAttribute('tabindex')) el.tabIndex = -1;
        el.focus();
      }
      return;
    }
    const quem = focarDepois.current;
    if (!quem || !dados) return;
    const el = arvoreRef.current?.querySelector<HTMLElement>(`[data-item="${quem}"]`);
    if (el && document.activeElement !== el) el.focus();
  }, [dados]);
  useEffect(() => {
    const outro = (e: FocusEvent) => {
      if (focarDepois.current && (e.target as HTMLElement | null)?.dataset?.['item'] !== focarDepois.current) focarDepois.current = null;
    };
    document.addEventListener('focusin', outro);
    return () => document.removeEventListener('focusin', outro);
  }, []);

  const h = dados?.arvore.historia;
  const souDono = membros ? membros.souDono : true;
  const podeCompartilhar = Boolean(s.conta && s.nucleo);
  const podeEscreverTexto = escreveTexto(membros);
  const podeEscreverFicha = cuida(membros);
  const podeCriarCapitulo = podeEscreverFicha;
  const podeVerPlan = vePlanejamento(membros);
  const podeEscreverSoltas = podeEscreverTexto && podeVerPlan;
  const podeComentar = Boolean(s.nucleo && comenta(membros));
  const acessoParcial = Boolean(membros?.acessoParcial);
  const naoLidas = useNaoLidas(id, podeComentar);
  const temLixeira = Boolean(s.nucleo) && podeEscreverTexto;

  // contagem de comentários abertos por cena visível (nunca para leitor nem quando fora)
  useEffect(() => {
    const nuc = s.nucleo;
    if (!nuc || !podeComentar || !dados) {
      setComentariosPorCena({});
      return;
    }
    let vivo = true;
    const cenas = [...dados.arvore.soltas, ...dados.arvore.capitulos.flatMap((c) => c.cenas)];
    const carregar = () => {
      void Promise.all(
        cenas.map(async (c) => {
          const lista = await nuc.comentarios(c.id).catch(() => []);
          return [c.id, lista.filter((f) => f.estado === 'aberto').length] as const;
        }),
      ).then((pares) => {
        if (!vivo) return;
        const mapa: Record<string, number> = {};
        for (const [cid, qtd] of pares) if (qtd > 0) mapa[cid] = qtd;
        setComentariosPorCena(mapa);
      });
    };
    carregar();
    const p1 = s.aoMudar(() => carregar());
    return () => {
      vivo = false;
      p1();
    };
  }, [s, dados, podeComentar]);

  const novoCapitulo = async () => {
    if (!dados || !podeCriarCapitulo) return;
    const nuc = s.nucleo;
    // RA-4/M2: quem tem "os capítulos de agora" (uma lista, sem `*` nem `caps`) não recebe o capítulo novo sozinho; quem cuida escolhe
    const capsAntes = nuc && membros?.cuido && membros?.compartilhada ? await nuc.capitulosComEscopo(id).catch(() => null) : null;
    try {
      const c = await s.escrita.criarCapitulo(id, { titulo: t('writer.capitulo.novo', { n: dados.arvore.capitulos.length + 1 }) });
      focarDepois.current = c.id;
      if (nuc && capsAntes) await oferecerCapituloNovo(nuc, c.id, capsAntes);
    } catch (e) {
      falhou(e);
    }
  };

  const oferecerCapituloNovo = async (nuc: NonNullable<typeof s.nucleo>, capId: string, capsAntes: readonly CapituloDoEscopo[]) => {
    const tag = (await nuc.capitulosComEscopo(id).catch(() => [])).find((c) => c.id === capId)?.tag;
    const m = await nuc.membros(id).catch(() => null);
    if (!tag || !m) return;
    const quem = quemTinhaOsDeAgora(m.membros, capsAntes);
    if (quem.length === 0) return;
    const nomes = listaDeNomes(m.membros.filter((x) => quem.some((q) => q.endereco === x.endereco)).map((x) => x.nome || t('writer.compartilhar.alguem')));
    const voltar = () => arvoreRef.current?.querySelector<HTMLElement>(`[data-item="${capId}"]`)?.focus();
    if (!(await confirmar(t('writer.compartilhar.liberar-novo', { count: quem.length, n: quem.length, nomes }), t('writer.compartilhar.liberar')))) {
      voltar();
      return;
    }
    let deu = 0;
    for (const x of quem) {
      try {
        await nuc.mudarEscopos(id, x.endereco, comOCapitulo(x.escopos ?? ['capa'], tag));
        deu++;
      } catch (e) {
        avisar(erroDeCompartilhar(e), 'erro');
        break;
      }
    }
    if (deu === quem.length) avisar(t('writer.compartilhar.liberado', { count: deu, n: deu }));
    voltar();
  };

  /** Cena nova: logo abaixo de `depoisDe`, no fim de um capítulo, ou no fim da história. */
  const novaCena = async (onde: { depoisDe?: string; capitulo?: string | null } = {}) => {
    if (!dados || !podeEscreverTexto) return;
    const ultimo = dados.arvore.capitulos.at(-1)?.capitulo.id ?? null;
    const capitulo = onde.capitulo !== undefined ? onde.capitulo : ultimo;
    if (capitulo === null && !podeEscreverSoltas) return;
    try {
      const c = await s.escrita.criarCena(id, { titulo: t('writer.cena.nova'), capitulo }, onde.depoisDe ? { depoisDe: onde.depoisDe } : {});
      focarDepois.current = c.id;
    } catch (e) {
      falhou(e);
    }
  };

  const escreverPrimeira = () => {
    if (!dados) return;
    const todas = [...dados.arvore.soltas, ...dados.arvore.capitulos.flatMap((c) => c.cenas)];
    const maisRecente = [...todas].sort((a, b) => (a.versao < b.versao ? 1 : -1))[0];
    if (maisRecente) ir({ tela: 'escrever', id: maisRecente.id });
    else if (podeEscreverTexto) void novaCena().then(() => focarDepois.current && ir({ tela: 'escrever', id: focarDepois.current }));
  };

  const apagarHistoria = async () => {
    if (!h || !souDono) return;
    if (s.nucleo) return setApagando(true);
    if (!(await confirmar(t('writer.historia.apagar-pergunta', { titulo: h.titulo || t('writer.historia.sem-titulo') }), t('writer.apagar'), true))) return;
    await s.escrita.apagarHistoria(id).catch(falhou);
    avisar(t('writer.historia.apagada'));
    ir({ tela: 'estante' });
  };

  const historiaApagada = () => {
    avisar(t('writer.lixeira.foi'));
    pulsar();
    ir({ tela: 'estante' });
  };

  const sairDaHistoria = async () => {
    if (!s.nucleo || souDono) return;
    if (!(await confirmar(t('writer.historia.sair-pergunta'), t('writer.historia.sair'), true))) return;
    try {
      await s.nucleo.sairDaHistoria(id);
      pulsar();
      avisar(t('writer.historia.saiu'));
      ir({ tela: 'estante' });
    } catch (e) {
      avisar(erroDeSair(e), 'erro');
    }
  };

  useComandos(() => [
    ...(podeCriarCapitulo ? [{ id: 'novo-capitulo', rotulo: t('writer.cmd.novo-capitulo'), fazer: () => void novoCapitulo() }] : []),
    ...(podeEscreverTexto ? [{ id: 'nova-cena', rotulo: t('writer.cmd.nova-cena'), atalho: 'Ctrl+Enter', fazer: () => void novaCena() }] : []),
    { id: 'ficha', rotulo: t('writer.cmd.ficha'), fazer: () => setFicha(true) },
    ...(podeCompartilhar ? [{ id: 'compartilhar', rotulo: t('writer.compartilhar.titulo'), fazer: () => setCompartilhar(true) }] : []),
    ...(podeComentar ? [{ id: 'conversa', rotulo: t('writer.cmd.conversa'), fazer: () => setConversa(true) }] : []),
    ...(s.nucleo && membros?.compartilhada ? [{ id: 'alteracoes', rotulo: t('writer.cmd.alteracoes'), fazer: () => setAlteracoes(true) }] : []),
    ...(temLixeira ? [{ id: 'lixeira-historia', rotulo: t('writer.lixeira.da-historia'), fazer: () => setLixeira(true) }] : []),
    { id: 'escrever', rotulo: t(podeEscreverTexto ? 'writer.cmd.escrever' : 'writer.cmd.ler'), fazer: escreverPrimeira },
    ...(podeVerPlan
      ? [
          { id: 'personagens', rotulo: t('writer.cmd.personagens'), fazer: () => ir({ tela: 'personagens', id }) },
          { id: 'ideias-historia', rotulo: t('writer.cmd.ideias-historia'), fazer: () => ir({ tela: 'ideias', id }) },
        ]
      : []),
    { id: 'exportar-historia', rotulo: t('writer.cmd.exportar-historia'), fazer: () => ir({ tela: 'arquivos', id }) },
    souDono
      ? { id: 'apagar-historia', rotulo: t('writer.cmd.apagar-historia'), fazer: () => void apagarHistoria() }
      : { id: 'sair-historia', rotulo: t('writer.historia.sair'), fazer: () => void sairDaHistoria() },
    { id: 'ir-arvore', rotulo: t('writer.cmd.ir-arvore'), fazer: () => arvoreRef.current?.querySelector<HTMLElement>('.linha')?.focus() },
  ]);

  if (dados === null) {
    return (
      <div class="vazio">
        <p>{t('writer.historia.nao-existe')}</p>
        <a class="botao" href={noApp('writer')}>
          {t('writer.estante.ir')}
        </a>
      </div>
    );
  }
  if (!dados || !h) return <p class="carregando">{t('writer.carregando')}</p>;
  const { arvore, totais } = dados;
  // B7: o Editor deixou de existir; o autor decide, em Compartilhar, se a pessoa vira administradora
  const eramEditores = souDono ? (membros?.membros ?? []).filter((x) => x.eraEditor) : [];

  // ---------- mover ----------
  const mover = (item: Item, direcao: 'cima' | 'baixo' | 'dentro' | 'fora') => {
    if (!podeEscreverTexto) return Promise.resolve();
    if (item.tipo === 'capitulo' && !podeCriarCapitulo) return Promise.resolve();
    if (item.tipo === 'cena' && direcao === 'fora' && !podeEscreverSoltas) return Promise.resolve();
    return emFila(async () => {
      if (item.tipo === 'cena') {
        focarDepois.current = item.cena.id;
        await s.escrita.moverCena(item.cena.id, direcao);
      } else if (direcao === 'cima' || direcao === 'baixo') {
        focarDepois.current = item.capitulo.id;
        await s.escrita.moverCapitulo(item.capitulo.id, direcao);
      }
    });
  };

  const apagar = async (item: Item) => {
    if (!podeEscreverTexto) return;
    if (item.tipo === 'capitulo' && !podeCriarCapitulo) return;
    const titulo = item.tipo === 'cena' ? item.cena.titulo || t('writer.cena.sem-titulo') : item.capitulo.titulo;
    const pergunta = item.tipo === 'cena' ? t('writer.cena.apagar-pergunta', { titulo }) : t('writer.capitulo.apagar-pergunta', { titulo });
    const linha = arvoreRef.current?.querySelector<HTMLElement>(`[data-item="${item.tipo === 'cena' ? item.cena.id : item.capitulo.id}"]`) ?? null;
    const pos = linha ? linhas().indexOf(linha) : 0;
    if (!(await confirmar(pergunta, t('writer.apagar'), true))) return;
    try {
      focarDepois.current = null;
      focarPosicao.current = Math.max(0, pos);
      if (item.tipo === 'cena') await s.escrita.apagarCena(item.cena.id);
      else await s.escrita.apagarCapitulo(item.capitulo.id);
      avisar(t(s.nucleo ? 'writer.lixeira.foi' : 'writer.apagado'));
    } catch (e) {
      focarPosicao.current = null;
      falhou(e);
    }
  };

  const linhas = (): HTMLElement[] => [...(arvoreRef.current?.querySelectorAll<HTMLElement>('.linha') ?? [])];

  /** As setas, Home e End entre as linhas da árvore; `true` = a tecla era uma delas. */
  const andarNaArvore = (e: TargetedKeyboardEvent<HTMLElement>): boolean => {
    const k = teclaDe(e);
    const todas = linhas();
    const i = todas.indexOf(e.currentTarget);
    const para =
      k === 'ArrowDown' ? todas[Math.min(todas.length - 1, i + 1)] : k === 'ArrowUp' ? todas[Math.max(0, i - 1)] : k === 'Home' ? todas[0] : k === 'End' ? todas.at(-1) : null;
    if (para === null) return false;
    e.preventDefault();
    e.stopPropagation();
    para?.focus();
    return true;
  };

  /** Na linha "Capítulo fechado" só se anda: não há o que abrir nem o que mudar. */
  const teclaNaLinhaFechada = (e: TargetedKeyboardEvent<HTMLElement>) => void andarNaArvore(e);

  const teclaNaLinha = (item: Item) => (e: TargetedKeyboardEvent<HTMLElement>) => {
    if (e.target !== e.currentTarget || andarNaArvore(e)) return;
    const k = teclaDe(e);
    const todas = linhas();
    const i = todas.indexOf(e.currentTarget);
    const parar = () => {
      e.preventDefault();
      e.stopPropagation();
    };
    if (k === 'Alt+ArrowUp' || k === 'Alt+ArrowDown') {
      parar();
      void mover(item, k === 'Alt+ArrowUp' ? 'cima' : 'baixo');
    } else if (k === 'Alt+ArrowRight') {
      parar();
      if (item.tipo === 'cena') void mover(item, 'dentro');
      else todas[i + 1]?.dataset['tipo'] === 'cena' && todas[i + 1]?.focus();
    } else if (k === 'Alt+ArrowLeft') {
      parar();
      if (item.tipo === 'cena') void mover(item, 'fora');
    } else if (k === 'Enter') {
      parar();
      if (item.tipo === 'cena') ir({ tela: 'escrever', id: item.cena.id });
      else if (podeCriarCapitulo) setRenomear(item);
    } else if (k === 'Ctrl+Enter') {
      if (!podeEscreverTexto) return;
      parar();
      void (item.tipo === 'cena' ? novaCena({ depoisDe: item.cena.id }) : novaCena({ capitulo: item.capitulo.id }));
    } else if (k === 'F2') {
      if (!podeEscreverTexto || (item.tipo === 'capitulo' && !podeCriarCapitulo)) return;
      parar();
      setRenomear(item);
    } else if (k === 'Delete') {
      if (!podeEscreverTexto || (item.tipo === 'capitulo' && !podeCriarCapitulo)) return;
      parar();
      void apagar(item);
    }
  };

  // ---------- arrastar (mouse) ----------
  const arrastar = (tipo: 'cena' | 'capitulo', idItem: string) =>
    !podeEscreverTexto || (tipo === 'capitulo' && !podeCriarCapitulo)
      ? {}
      : {
          draggable: true,
          onDragStart: (e: DragEvent) => {
            e.dataTransfer?.setData('text/plain', idItem);
            if (e.dataTransfer) e.dataTransfer.effectAllowed = 'move';
            setArrastando({ tipo, id: idItem });
          },
          onDragEnd: () => {
            setArrastando(null);
            setAlvo(null);
          },
        };
  /** Soltar em cima de uma cena: a cena arrastada fica antes dela. Em cima de um capítulo: vai para o fim dele. */
  const soltarEm = (destino: { cena?: Cena; capitulo?: string | null }) =>
    !podeEscreverTexto
      ? {}
      : {
          onDragOver: (e: DragEvent) => {
            const a = arrastandoRef.current;
            if (!a) return;
            if (a.tipo === 'capitulo' && destino.cena) return;
            if (a.tipo === 'cena' && destino.capitulo === null && !podeEscreverSoltas) return;
            e.preventDefault();
            e.stopPropagation();
            setAlvo(destino.cena?.id ?? destino.capitulo ?? 'soltas');
          },
          onDragLeave: () => setAlvo(null),
          onDrop: (e: DragEvent) => {
            e.preventDefault();
            e.stopPropagation();
            const a = arrastandoRef.current;
            setArrastando(null);
            setAlvo(null);
            if (!a) return;
            const pronto = (p: () => Promise<unknown>) => void emFila(p);
            if (a.tipo === 'cena') {
              if (destino.cena) {
                if (destino.cena.id !== a.id) pronto(() => s.escrita.moverCenaPara(a.id, { capitulo: destino.cena!.capitulo, antesDe: destino.cena!.id }));
              } else if (destino.capitulo !== null || podeEscreverSoltas) {
                pronto(() => s.escrita.moverCenaPara(a.id, { capitulo: destino.capitulo ?? null }));
              }
            } else if (destino.capitulo && destino.capitulo !== a.id && podeCriarCapitulo) {
              pronto(() => s.escrita.moverCapituloPara(a.id, { antesDe: destino.capitulo! }));
            }
          },
        };

  const linhaCena = (c: Cena) => {
    const item: Item = { tipo: 'cena', cena: c };
    const meta = c.meta_palavras;
    const presentesNaCena = presenca?.porCena[c.id] ?? [];
    return (
      <li key={c.id} class={`no-cena${alvo === c.id ? ' alvo' : ''}`} {...soltarEm({ cena: c })}>
        <div class="linha" tabIndex={0} data-item={c.id} data-tipo="cena" data-teste="linha-cena" onKeyDown={teclaNaLinha(item)} aria-label={t('writer.arvore.cena', { titulo: c.titulo || t('writer.cena.sem-titulo') })}>
          {podeEscreverTexto && (
            <span class="alca" title={t('writer.arvore.arrastar')} {...arrastar('cena', c.id)}>
              <IconeAlca tamanho={14} />
            </span>
          )}
          <a class="linha-titulo" href={noApp('writer', `escrever/${c.id}`)} tabIndex={-1}>
            {c.titulo || t('writer.cena.sem-titulo')}
          </a>
          {presentesNaCena.length > 0 && (
            <span class="presenca-cena" data-teste="presenca-cena">
              {presentesNaCena.map((p) => (
                <span key={p.pessoa} class={`cracha cracha-${corDoIndice(p.pessoa)}`}>
                  {nomeNaPresenca(p, membros)}
                </span>
              ))}
            </span>
          )}
          {(comentariosPorCena[c.id] ?? 0) > 0 && (
            <span class="selo-comentarios" title={t('writer.comentarios.contagem', { count: comentariosPorCena[c.id]!, n: comentariosPorCena[c.id]! })} data-teste="comentarios-cena">
              <IconeComentario tamanho={12} /> {comentariosPorCena[c.id]}
            </span>
          )}
          {c.conflito_de && (
            <span class="selo-conflito" title={t('writer.conflito.dica', { aparelho: c.conflito_aparelho ?? '', quando: c.conflito_em ? diaEHora(c.conflito_em) : '' })}>
              <IconeAviso tamanho={12} /> {t('writer.conflito.selo')}
            </span>
          )}
          <SeletorStatus cena={c} teste="status-cena" desabilitado={!podeEscreverTexto} />
          <span class="linha-palavras">{meta > 0 ? `${tr.numero(c.palavras)} / ${tr.numero(meta)}` : tr.numero(c.palavras)}</span>
          <MenuAcoes
            rotulo={t('writer.mais-acoes')}
            teste="acoes-cena"
            itens={[
              { rotulo: t(podeEscreverTexto ? 'writer.cmd.escrever' : 'writer.cmd.ler'), fazer: () => ir({ tela: 'escrever', id: c.id }) },
              podeEscreverTexto && { rotulo: t('writer.renomear'), fazer: () => setRenomear(item) },
              podeEscreverTexto && { rotulo: t('writer.mover.cima'), fazer: () => void mover(item, 'cima') },
              podeEscreverTexto && { rotulo: t('writer.mover.baixo'), fazer: () => void mover(item, 'baixo') },
              podeEscreverTexto && c.capitulo === null && arvore.capitulos.length > 0 && { rotulo: t('writer.mover.dentro'), fazer: () => void mover(item, 'dentro') },
              podeEscreverSoltas && c.capitulo !== null && { rotulo: t('writer.mover.fora'), fazer: () => void mover(item, 'fora') },
              podeEscreverTexto && { rotulo: t('writer.cmd.nova-cena-abaixo'), fazer: () => void novaCena({ depoisDe: c.id }) },
              { rotulo: t('writer.cmd.historico'), fazer: () => ir({ tela: 'historico', id: c.id }) },
              podeEscreverTexto && c.conflito_de !== null && { rotulo: t('writer.conflito.manter'), fazer: () => void s.escrita.dispensarConflito(c.id).catch(falhou) },
              podeEscreverTexto && { rotulo: t('writer.apagar'), perigo: true, fazer: () => void apagar(item) },
            ]}
          />
        </div>
      </li>
    );
  };

  const pct = totais.meta > 0 ? Math.min(100, Math.round((totais.palavras / totais.meta) * 100)) : 0;
  const temCenas = arvore.soltas.length > 0 || arvore.capitulos.some((c) => c.cenas.length > 0);
  const podeNovaCena = podeEscreverTexto && (arvore.capitulos.length > 0 || podeEscreverSoltas);

  return (
    <div class="tela-historia" data-teste="tela-historia">
      <header class="historia-cabeca">
        <Capa historia={h} largura={64} />
        <div class="historia-nome">
          <h1 data-teste="titulo-historia">{h.titulo || t('writer.historia.sem-titulo')}</h1>
          {h.subtitulo && <p class="lema">{h.subtitulo}</p>}
          {membros && !membros.souDono && (
            <p class="historia-papel" data-teste="historia-papel">
              {membros.fora
                ? t('writer.estante.fora')
                : t('writer.estante.de', { dono: membros.donoNome || t('writer.compartilhar.alguem'), papel: papelTexto(membros.papel) })}
            </p>
          )}
          <p class="historia-numeros">
            {palavras(totais.palavras)}
            {totais.meta > 0 && !acessoParcial && ` · ${t('writer.meta.de', { meta: tr.numero(totais.meta), pct })}`}
            {` · ${t('writer.historia.n-cenas', { count: totais.cenas, n: totais.cenas })} · ${t('writer.historia.n-capitulos', { count: totais.capitulos, n: totais.capitulos })}`}
          </p>
          {totais.meta > 0 && !acessoParcial && (
            <div class="barra-meta" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct} aria-label={t('writer.meta.rotulo')}>
              <span style={{ width: `${pct}%` }} />
            </div>
          )}
        </div>
        <div class="historia-acoes">
          <button type="button" class="botao principal" disabled={!podeEscreverTexto && !temCenas} onClick={escreverPrimeira} data-teste="escrever">
            <IconePena tamanho={16} /> {t(podeEscreverTexto ? 'writer.cmd.escrever' : 'writer.cmd.ler')}
          </button>
          <button type="button" class="botao" onClick={() => setFicha(true)} data-teste="abrir-ficha">
            <IconeNotas tamanho={16} /> {t('writer.ficha.rotulo')}
          </button>
          {podeCompartilhar && (
            <button type="button" class="botao" onClick={() => setCompartilhar(true)} data-teste="abrir-compartilhar">
              {t('writer.compartilhar.titulo')}
            </button>
          )}
          {podeComentar && (
            <button type="button" class="botao botao-com-contador" onClick={() => setConversa(true)} data-teste="abrir-conversa">
              <IconeConversa tamanho={16} /> {t('writer.conversa.botao')}
              {naoLidas > 0 && (
                <span class="contador-badge" data-teste="conversa-nao-lidas">
                  {naoLidas}
                </span>
              )}
            </button>
          )}
          {s.nucleo && membros?.compartilhada && (
            <button type="button" class="botao" onClick={() => setAlteracoes(true)} data-teste="abrir-alteracoes">
              <IconeAlteracoes tamanho={16} /> {t('writer.alteracoes.botao')}
            </button>
          )}
          <MenuAcoes
            rotulo={t('writer.mais-acoes')}
            teste="acoes-historia"
            itens={[
              podeVerPlan && { rotulo: t('writer.cmd.personagens'), fazer: () => ir({ tela: 'personagens', id }) },
              podeVerPlan && { rotulo: t('writer.cmd.ideias-historia'), fazer: () => ir({ tela: 'ideias', id }) },
              { rotulo: t('writer.cmd.exportar-historia'), fazer: () => ir({ tela: 'arquivos', id }) },
              temLixeira && { rotulo: t('writer.lixeira.da-historia'), teste: 'abrir-lixeira-historia', fazer: () => setLixeira(true) },
              souDono
                ? { rotulo: t('writer.cmd.apagar-historia'), perigo: true, fazer: () => void apagarHistoria() }
                : { rotulo: t('writer.historia.sair'), perigo: true, fazer: () => void sairDaHistoria() },
            ]}
          />
        </div>
      </header>

      {membros?.compartilhada && presenca && presenca.pessoas.length > 0 && (
        <div class="presenca-faixa" data-teste="presenca-historia">
          <span class="dica">{t('writer.presenca.online')}</span>
          {presenca.pessoas.map((p) => (
            <span key={p.pessoa} class={`cracha cracha-${corDoIndice(p.pessoa)}`}>
              {nomeNaPresenca(p, membros)}
            </span>
          ))}
        </div>
      )}

      {eramEditores.length > 0 && (
        <div class="aviso-caixa" role="status" data-teste="historia-era-editor">
          <p>{t('writer.historia.era-editor', { count: eramEditores.length, n: eramEditores.length, nomes: listaDeNomes(eramEditores.map((x) => x.nome || t('writer.compartilhar.alguem'))) })}</p>
          <div class="acoes-linha esquerda">
            <button type="button" class="botao pequeno" onClick={() => setCompartilhar(true)} data-teste="era-editor-abrir">
              {t('writer.historia.era-editor-abrir')}
            </button>
          </div>
        </div>
      )}

      <nav class="historia-links" aria-label={t('writer.historia.partes')}>
        {podeVerPlan && <a href={noApp('writer', `personagens/${id}`)}>{t('writer.cmd.personagens')}</a>}
        {podeVerPlan && <a href={noApp('writer', `ideias/${id}`)}>{t('writer.cmd.ideias-historia')}</a>}
        <a href={noApp('writer', `arquivos/${id}`)}>{t('writer.cmd.exportar-historia')}</a>
      </nav>

      {podeEscreverTexto && (
        <div class="arvore-acoes">
          {podeCriarCapitulo && (
            <button type="button" class="botao" onClick={() => void novoCapitulo()} data-teste="novo-capitulo">
              <IconeMais tamanho={14} /> {t('writer.cmd.novo-capitulo')}
            </button>
          )}
          {podeNovaCena && (
            <button type="button" class="botao" onClick={() => void novaCena()} data-teste="nova-cena">
              <IconeMais tamanho={14} /> {t('writer.cmd.nova-cena')}
            </button>
          )}
        </div>
      )}

      <div class="arvore" ref={arvoreRef} data-teste="arvore" role="group" aria-label={t('writer.arvore.rotulo')}>
        <p class="dica arvore-dica">{t(podeEscreverTexto ? 'writer.arvore.dica' : 'writer.arvore.dica-leitura')}</p>
        {/* (a zona das soltas não aparece no meio do arrastar: a árvore não pode pular debaixo do mouse) */}
        {arvore.soltas.length > 0 && (
          <section class={`grupo soltas${alvo === 'soltas' ? ' alvo' : ''}`} {...soltarEm({ capitulo: null })}>
            {arvore.capitulos.length > 0 && <h2 class="grupo-titulo">{t('writer.arvore.soltas')}</h2>}
            <ul>{arvore.soltas.map(linhaCena)}</ul>
          </section>
        )}
        {comOsFechados(arvore.capitulos, dados.fechados).map((no) => {
          if ('fechado' in no) {
            return (
              <section key={no.fechado.id} class="grupo capitulo">
                <div class="linha linha-capitulo linha-fechada" tabIndex={0} data-item={no.fechado.id} data-tipo="fechado" data-teste="linha-capitulo-fechado" onKeyDown={teclaNaLinhaFechada}>
                  <h2 class="linha-titulo">{t('writer.arvore.capitulo-fechado')}</h2>
                </div>
              </section>
            );
          }
          const { capitulo, cenas } = no;
          const item: Item = { tipo: 'capitulo', capitulo };
          const soma = cenas.reduce((n, c) => n + c.palavras, 0);
          return (
            <section key={capitulo.id} class={`grupo capitulo${alvo === capitulo.id ? ' alvo' : ''}`} {...soltarEm({ capitulo: capitulo.id })}>
              <div
                class="linha linha-capitulo"
                tabIndex={0}
                data-item={capitulo.id}
                data-tipo="capitulo"
                data-teste="linha-capitulo"
                onKeyDown={teclaNaLinha(item)}
                aria-label={t('writer.arvore.capitulo', { titulo: capitulo.titulo, n: cenas.length })}
              >
                {podeCriarCapitulo && (
                  <span class="alca" title={t('writer.arvore.arrastar')} {...arrastar('capitulo', capitulo.id)}>
                    <IconeAlca tamanho={14} />
                  </span>
                )}
                <h2 class="linha-titulo">{capitulo.titulo || t('writer.capitulo.sem-titulo')}</h2>
                <span class="linha-palavras">{tr.numero(soma)}</span>
                {podeEscreverTexto && (
                  <MenuAcoes
                    rotulo={t('writer.mais-acoes')}
                    teste="acoes-capitulo"
                    itens={[
                      { rotulo: t('writer.cmd.nova-cena-capitulo'), fazer: () => void novaCena({ capitulo: capitulo.id }) },
                      podeCriarCapitulo && { rotulo: t('writer.renomear'), fazer: () => setRenomear(item) },
                      podeCriarCapitulo && { rotulo: t('writer.mover.cima'), fazer: () => void mover(item, 'cima') },
                      podeCriarCapitulo && { rotulo: t('writer.mover.baixo'), fazer: () => void mover(item, 'baixo') },
                      podeCriarCapitulo && { rotulo: t('writer.apagar'), perigo: true, fazer: () => void apagar(item) },
                    ]}
                  />
                )}
              </div>
              {cenas.length > 0 ? (
                <ul>{cenas.map(linhaCena)}</ul>
              ) : (
                podeEscreverTexto && (
                  <p class="dica grupo-vazio">
                    <button type="button" class="link" onClick={() => void novaCena({ capitulo: capitulo.id })}>
                      {t('writer.cmd.nova-cena-capitulo')}
                    </button>
                  </p>
                )
              )}
            </section>
          );
        })}
        {arvore.soltas.length === 0 && arvore.capitulos.length === 0 && dados.fechados.length === 0 && (
          <div class="vazio" data-teste="arvore-vazia">
            <p>{t('writer.arvore.vazia')}</p>
          </div>
        )}
      </div>

      {ficha && <Ficha historia={h} somenteLeitura={!podeEscreverFicha} fechar={() => setFicha(false)} />}
      {compartilhar && <Compartilhar historiaId={id} fechar={() => setCompartilhar(false)} />}
      {conversa && podeComentar && membros && <GavetaConversa historiaId={id} membros={membros} fechar={() => setConversa(false)} />}
      {alteracoes && membros?.compartilhada && <GavetaAlteracoes historiaId={id} membros={membros} fechar={() => setAlteracoes(false)} />}
      {lixeira && temLixeira && <LixeiraDaHistoria historiaId={id} membros={membros ?? null} fechar={() => setLixeira(false)} />}
      {apagando && <ApagarHistoria id={id} titulo={h.titulo} fechar={() => setApagando(false)} aoApagar={historiaApagada} />}
      {renomear && <Renomear item={renomear} fechar={() => setRenomear(null)} />}
    </div>
  );
}

/** A ficha da história (logline, sinopse, gênero, formato, ponto de vista, tempo verbal…), numa gaveta. */
function Ficha({ historia: h, somenteLeitura, fechar }: { historia: THistoria; somenteLeitura: boolean; fechar: () => void }) {
  const s = useSessao();
  type CampoTexto = 'titulo' | 'subtitulo' | 'logline' | 'sinopse' | 'genero' | 'formato' | 'ponto_vista' | 'tempo_verbal' | 'tema' | 'publico';
  const editar = (campo: CampoTexto) => (v: string) => s.escrita.editarHistoria(h.id, { [campo]: campo === 'titulo' ? v.trim() : v });
  const campo = (c: CampoTexto, area = false, foco = false) => (
    <Campo rotulo={t(`writer.ficha.${c}`)} valor={h[c]} tipo={area ? 'area' : 'texto'} gravar={editar(c)} teste={`ficha-${c}`} focoInicial={foco} somenteLeitura={somenteLeitura} />
  );
  const desde = partesHlc(h.versao).tempo;
  return (
    <Camada tipo="gaveta" titulo={t('writer.ficha.rotulo')} fechar={fechar} teste="gaveta-ficha">
      <div class="ficha-capa">
        <Capa historia={h} largura={56} />
        {!somenteLeitura && (
          <button type="button" class="botao pequeno" onClick={() => void s.escrita.editarHistoria(h.id, { capa: { ...proximaCapa(capaDe(h)) } })} data-teste="trocar-capa">
            {t('writer.ficha.trocar-capa')}
          </button>
        )}
      </div>
      {campo('titulo', false, true)}
      {campo('subtitulo')}
      {campo('logline', true)}
      {campo('sinopse', true)}
      {campo('genero')}
      {campo('formato')}
      {campo('ponto_vista')}
      {campo('tempo_verbal')}
      {campo('tema')}
      {campo('publico')}
      <Campo
        rotulo={t('writer.ficha.meta_palavras')}
        valor={h.meta_palavras}
        tipo="numero"
        dica={t('writer.meta.zero')}
        gravar={(v) => s.escrita.editarHistoria(h.id, { meta_palavras: Math.max(0, Math.floor(Number(v) || 0)) })}
        teste="ficha-meta"
        somenteLeitura={somenteLeitura}
      />
      <p class="dica">{t('writer.ficha.editada', { quando: diaEHora(desde) })}</p>
    </Camada>
  );
}

function Renomear({ item, fechar }: { item: Item; fechar: () => void }) {
  const s = useSessao();
  const atual = item.tipo === 'cena' ? item.cena.titulo : item.capitulo.titulo;
  const [nome, setNome] = useState(atual);
  const gravar = async (e: Event) => {
    e.preventDefault();
    const v = nome.trim();
    try {
      if (item.tipo === 'cena') await s.escrita.editarCena(item.cena.id, { titulo: v });
      else await s.escrita.editarCapitulo(item.capitulo.id, { titulo: v });
      fechar();
    } catch (er) {
      falhou(er);
    }
  };
  return (
    <Camada titulo={item.tipo === 'cena' ? t('writer.cena.renomear') : t('writer.capitulo.renomear')} fechar={fechar} teste="renomear">
      <form onSubmit={(e) => void gravar(e)}>
        <label>
          {t('writer.renomear.nome')}
          <input value={nome} onInput={(e) => setNome(e.currentTarget.value)} data-foco-inicial data-teste="renomear-nome" />
        </label>
        <div class="acoes-linha">
          <button type="button" class="botao" onClick={fechar}>
            {t('writer.cancelar')}
          </button>
          <button type="submit" class="botao principal" data-teste="renomear-gravar">
            {t('writer.gravar')}
          </button>
        </div>
      </form>
    </Camada>
  );
}
