// SPDX-License-Identifier: MPL-2.0

/**
 * ESCREVER (o coração, PLANO §2.1 item 3 e §15.3): uma folha só, em tela cheia. O topo se esconde quando a
 * pessoa começa a digitar e volta com Esc, com o Tab de trás para a frente, levando o mouse para
 * cima ou, no toque, tocando no alto da tela (e sozinho, quando a pessoa para de digitar). O rodapé
 * discreto (palavras da cena e do dia, meta, nuvem, relógio) some enquanto se digita.
 *
 * **No núcleo (X8-2 / X9-3):** a folha liga direto ao texto da cena no Yjs (`abrirCena`, `yCollab(texto, null)`),
 * adiciona o plugin próprio `cursoresRemotos` sobre `doc.presenca` (R2e B4: classes `--cursor-0..5`, nome da lista
 * assinada), aplica `EditorState.readOnly.of(true)` acessível por teclado quando sem permissão de escrita e guarda
 * `doc.aoRecusarLocal` recarregando a cena do armazém.
 *
 * **A cena rica (W3, `docs/writer/PLANO.md` §16.4):** a folha abre o editor pelo formato da cena (`formatoDaCena`): a rica no
 * editor rico (`folha-rica.ts`, carregado sob demanda: a folha de antes não leva o ProseMirror), com o painel Aa (`AaDaFolha.tsx`),
 * o menu de seleção e a paleta pelas ações da folha; a de antes no CodeMirror de sempre (as duas convivem até as cenas de uma
 * história estarem convertidas). Na rica, o rascunho de emergência guarda o Markdown do documento (que volta pelo `mudarTexto`,
 * que entende o rico); o Markdown só é feito quando precisa (a página sumindo), não a cada tecla.
 *
 * **A folha rica a dois (W4, §16.4):** na cena rica, o comentador, o leitor e quem saiu andam pelo texto e selecionam com o
 * teclado (o só leitura navegável do editor comum), os cursores dos coautores e os destaques dos fios abertos aparecem
 * (`folha-rica-junto.ts`, com a mesma presença e as mesmas classes da folha de antes) e Comentar e Sugerir (o menu da seleção,
 * Alt+C, Alt+S, a paleta) mandam ao núcleo as posições do ProseMirror e o trecho visível.
 */
import { AcoesTopo, noApp } from '@ekfrase/interface';
import { Y, type Documento } from '@ekfrase/sincronia';
import { contarPalavras, type Cena } from '@ekfrase/writer-nucleo';
import { textoDe, type FioDeComentario } from '@ekfrase/writer-nucleo/nucleo';
import type { EditorView } from '@codemirror/view';
import type { No } from '@ekfrase/rico';
import { AaDaFolha } from './AaDaFolha.tsx';
import { useEffect, useRef, useState } from 'preact/hooks';
import { NivelDeBateria } from './bateria.tsx';
import { useComandos } from './comandos.ts';
import { GavetaComentarios, type NovoFioInicial } from './Comentarios.tsx';
import { corDoIndice, nomeNaPresenca, papelTexto } from './Compartilhar.tsx';
import { GavetaConversa } from './Conversa.tsx';
import { AvisoDeConflitos } from './Lixeira.tsx';
import { Nuvem } from './Nuvem.tsx';
import { SeletorStatus } from './SeletorStatus.tsx';
import { noOS } from './computador/casca.ts';
import { BotaoSistema, RelogioOS } from './computador/SistemaOS.tsx';
import { cursoresDosOutros } from './cursores.ts';
import { alternar, alternarTitulo, criarEditor, type DestaqueDeComentario, type Editor, type PresencaDaFolha } from './editor.ts';
import type { AcaoDaFolha, EstadoDaFolha, FolhaRica } from './folha-rica.ts';
import { pulsar, useMembros, useNaoLidas, usePresencaHistoria, useSessao, useVivo } from './estado.ts';
import { IconeAa, IconeComentario, IconeConversa, IconeEngrenagem, IconeLampada, IconeLupa, IconeNotas, IconeRelogio, IconeTelaCheia, IconeVoltar } from './icones.tsx';
import { comenta, escreveTexto } from './papeis.ts';
import { pedir, useHistoriaDeAgora } from './pedidos.ts';
import { mudarPrefs, usePrefs } from './prefs.ts';
import { esquecerRascunho, guardarRascunho, resumo } from './rascunho.ts';
import { ir } from './rotas.ts';
import { alternarTelaCheia, podeTelaCheia, useTelaCheia } from './tela-cheia.ts';
import { t, textoDoErro, tr } from './textos.ts';
import { Camada, Campo, ESPERA_GRAVAR, avisar, useCamadaAberta } from './ui.tsx';

type Gravacao = 'salvo' | 'gravando' | 'erro';

/** O módulo da folha rica, carregado só quando a cena é rica. */
type ModuloRico = typeof import('./folha-rica.ts');

/** O texto da folha: o Markdown (a folha de antes) ou o documento da folha rica (o Markdown sai dele só quando precisa). */
type TextoDaFolha = string | No;

export function Escrever({ id }: { id: string }) {
  const s = useSessao();
  const p = usePrefs();
  const cena = useVivo((x) => x.escrita.cena(id), [id]);
  const dia = useVivo((x) => x.escrita.escritaDoDia(), []);
  useHistoriaDeAgora(cena?.historia);

  if (cena === null) {
    return (
      <main class="conteudo">
        <AvisoDeConflitos />
        <p class="aviso-caixa">{t('writer.cena.nao-existe')}</p>
        <a class="botao" href={noApp('writer')}>
          {t('writer.estante.ir')}
        </a>
      </main>
    );
  }
  if (cena === undefined) return <main class="folha-fundo" aria-busy="true" />;
  return (
    <Folha
      key={id}
      cena={cena}
      palavrasDoDia={dia?.palavras ?? 0}
      metaDoDia={dia?.meta ?? 0}
      maquina={p.maquina}
      foco={p.foco}
      semMenus={p.semMenus}
      letra={p.letra}
      cursores={p.cursores}
      soMemoria={s.soMemoria}
    />
  );
}

interface FolhaProps {
  cena: Cena;
  palavrasDoDia: number;
  metaDoDia: number;
  maquina: boolean;
  foco: boolean;
  semMenus: boolean;
  letra: number;
  cursores: boolean;
  soMemoria: boolean;
}

function Folha({ cena, palavrasDoDia, metaDoDia, maquina, foco, semMenus, letra, cursores, soMemoria }: FolhaProps) {
  const s = useSessao();
  const id = cena.id;
  const membros = useMembros(cena.historia);
  const presencaHistoria = usePresencaHistoria(cena.historia);
  const [docPodeEscrever, setDocPodeEscrever] = useState(true);
  const [recarregar, setRecarregar] = useState(0);

  const somenteLeitura = !docPodeEscrever || !escreveTexto(membros);
  const membrosRef = useRef(membros);
  membrosRef.current = membros;
  const somenteLeituraRef = useRef(somenteLeitura);
  somenteLeituraRef.current = somenteLeitura;
  const podeComentar = Boolean(s.nucleo && comenta(membros));
  const naoLidas = useNaoLidas(cena.historia, podeComentar);

  const lugar = useRef<HTMLDivElement>(null);
  const editor = useRef<Editor | null>(null);
  /** A folha rica (W3), quando a cena é rica; o `editor` de antes fica `null`. */
  const rico = useRef<FolhaRica | null>(null);
  const modRico = useRef<ModuloRico | null>(null);
  const [rica, setRica] = useState(false);
  const [estadoRico, setEstadoRico] = useState<EstadoDaFolha | null>(null);
  const [aa, setAa] = useState(false);
  const aaRef = useRef(false);
  aaRef.current = aa;
  /** Se a folha rica abriu só lendo (mudou o papel: monta de novo, no outro modo). */
  const leituraDaMontagem = useRef<boolean | null>(null);
  const comoTexto = (x: TextoDaFolha): string => (typeof x === 'string' ? x : (modRico.current?.markdownDe(x) ?? ''));
  /** No núcleo: o documento do texto da cena, aberto enquanto a folha está na tela. */
  const docAberto = useRef<Documento | null>(null);
  const [docCenaEstado, setDocCenaEstado] = useState<Documento | null>(null);
  const pendente = useRef<TextoDaFolha | null>(null);
  /** O texto que está sendo gravado agora (já saiu de `pendente`, ainda não chegou ao armazém). */
  const emVoo = useRef<TextoDaFolha | null>(null);
  /** O texto que o armazém tem, até onde esta folha sabe (o que ela carregou ou gravou por último). */
  const base = useRef<TextoDaFolha>(cena.texto);
  /** O último toque foi de dedo ou caneta (sem teclado físico, o topo volta sozinho). */
  const toque = useRef(false);
  const espera = useRef<ReturnType<typeof setTimeout> | null>(null);
  const fila = useRef<Promise<void>>(Promise.resolve());
  const [gravacao, setGravacao] = useState<Gravacao>('salvo');
  const [palavras, setPalavras] = useState(cena.palavras);
  const [topo, setTopo] = useState(!semMenus);
  const cheia = useTelaCheia();
  const semMenusRef = useRef(semMenus);
  semMenusRef.current = semMenus;
  const [digitando, setDigitando] = useState(false);
  const [notas, setNotas] = useState(false);
  const [comentariosAberto, setComentariosAberto] = useState(false);
  const [conversaAberta, setConversaAberta] = useState(false);
  const [novoFio, setNovoFio] = useState<NovoFioInicial | null>(null);
  const [fioAtivo, setFioAtivo] = useState<string | null>(null);
  const [fios, setFios] = useState<FioDeComentario[]>([]);
  const [selecao, setSelecao] = useState<{ x: number; y: number } | null>(null);
  const parouDeDigitar = useRef<ReturnType<typeof setTimeout> | null>(null);
  const palavrasNaFolha = useRef(cena.palavras);
  const topoRef = useRef<HTMLElement>(null);
  const [alturaTopo, setAlturaTopo] = useState(56);

  useEffect(() => {
    const el = topoRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => setAlturaTopo(el.offsetHeight));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // atualiza `docPodeEscrever` quando os membros/papéis mudam
  useEffect(() => {
    if (docAberto.current) setDocPodeEscrever(docAberto.current.podeEscrever);
  }, [membros]);

  const carregarFiosSeq = useRef(0);
  const carregarFios = () => {
    const n = s.nucleo;
    const seq = ++carregarFiosSeq.current;
    if (!n || !podeComentar) {
      setFios([]);
      return;
    }
    void n
      .comentarios(id)
      .then((lista) => {
        if (carregarFiosSeq.current === seq) setFios(lista);
      })
      .catch(() => {
        if (carregarFiosSeq.current === seq) setFios([]);
      });
  };

  useEffect(() => {
    if (!podeComentar) {
      carregarFiosSeq.current++;
      setFios([]);
      setComentariosAberto(false);
      setConversaAberta(false);
      setNovoFio(null);
      setFioAtivo(null);
      return;
    }
    carregarFios();
    const n = s.nucleo;
    if (!n) return undefined;
    const p1 = s.aoMudar((ev) => {
      if (ev.ids.includes(id)) carregarFios();
    });
    const p2 = n.aoMudarMembros((hid) => hid === cena.historia && carregarFios());
    return () => {
      carregarFiosSeq.current++;
      p1();
      p2();
    };
  }, [s, id, cena.historia, podeComentar]);

  const destaquesAtuais = (): { lista: DestaqueDeComentario[]; ativo: string | null } => {
    if (!podeComentar) return { lista: [], ativo: null };
    return {
      lista: fios
        .filter((f) => f.estado === 'aberto')
        .map((f) => ({ id: f.id, tipo: f.tipo, de: f.de, ate: f.ate, trecho: f.trecho })),
      ativo: fioAtivo,
    };
  };

  useEffect(() => {
    const d = destaquesAtuais();
    editor.current?.destaques(d.lista, d.ativo);
    rico.current?.destaques(d.lista, d.ativo);
  }, [fios, fioAtivo, podeComentar]);

  // anuncia presença nesta cena quando a história é compartilhada (sem vazar capítulo fechado)
  const membrosAgora = useRef(membros);
  membrosAgora.current = membros;
  useEffect(() => {
    const n = s.nucleo;
    if (!n || !membros?.compartilhada || membros.fora) return;
    const anunciar = () => void n.anunciarPresenca(cena.historia, { onde: 'cena', cena: id }).catch(() => undefined);
    anunciar();
    const timer = setInterval(anunciar, 15_000);
    return () => {
      clearInterval(timer);
      // RA-2/B5: fechar a folha não tira a pessoa da história (a árvore e a folha anunciam no mesmo documento); sair da
      // história é o `soltarHistoria` do núcleo, quando a tela nova não é dela; quem saiu ou foi tirado some de vez
      const m = membrosAgora.current;
      const naArvore = m?.compartilhada && !m.fora ? { onde: 'arvore', cena: null } : null;
      void n.anunciarPresenca(cena.historia, naArvore).catch(() => undefined);
    };
  }, [s.nucleo, cena.historia, id, membros?.compartilhada, membros?.fora]);

  // ---------- gravar ----------
  const gravarAgora = (): Promise<void> => {
    if (espera.current) clearTimeout(espera.current);
    espera.current = null;
    fila.current = fila.current.then(async () => {
      const texto = pendente.current;
      if (texto === null) return;
      pendente.current = null;
      if (somenteLeituraRef.current || (docAberto.current && !docAberto.current.podeEscrever)) {
        esquecerRascunho(id);
        setGravacao('salvo');
        return;
      }
      emVoo.current = texto;
      try {
        // no núcleo o texto já está no documento (cada tecla): aqui só as palavras, e o documento grava o que falta
        const feito = s.nucleo
          ? { outro: false, cena: await s.nucleo.contarPalavrasDaCena(id).then(async (c) => (await docAberto.current?.descarregar(), c)) }
          : await s.escrita.gravarTextoSobre(id, comoTexto(texto), comoTexto(base.current));
        base.current = texto;
        emVoo.current = null;
        if (feito.outro) avisar(t('writer.escrever.outra-aba'));
        if (pendente.current === null) {
          setGravacao('salvo');
          // gravou tudo: o rascunho de emergência (se a aba chegou a se esconder) não serve mais
          esquecerRascunho(id);
        } else setGravacao('gravando');
        pulsar();
      } catch (e) {
        emVoo.current = null;
        // não gravou: o texto continua esperando (vai de novo na próxima pausa, ou para o rascunho)
        pendente.current ??= texto;
        setGravacao('erro');
        avisar(textoDoErro((e as { codigo?: string }).codigo ?? 'servidor'), 'erro');
      }
    });
    return fila.current;
  };
  /** Guarda na hora (síncrono) o que ainda não foi gravado. `false` = havia texto e não coube. */
  const guardarJa = (): boolean => {
    if (somenteLeituraRef.current) return true;
    const texto = pendente.current ?? emVoo.current;
    if (texto === null) return true;
    return guardarRascunho({ dono: s.dono, cena: id, texto: comoTexto(texto), base: resumo(comoTexto(base.current)), quando: Date.now() });
  };
  const guardarJaRef = useRef(guardarJa);
  guardarJaRef.current = guardarJa;
  /** Ao sair da cena: grava o que falta e guarda uma versão no histórico. `doc`: o documento que esta montagem abriu. */
  const sair = async (doc: Documento | null): Promise<void> => {
    await gravarRef.current();
    if (somenteLeituraRef.current && !s.nucleo) return;
    // no núcleo, também solta o documento da cena (a versão de "ao sair" vai junto se houve mudança)
    await (s.nucleo ? s.nucleo.fecharCena(id, doc?.id) : s.escrita.sairDaCena(id)).catch(() => undefined);
  };
  const gravarRef = useRef(gravarAgora);
  gravarRef.current = gravarAgora;

  const novaCena = async () => {
    if (somenteLeituraRef.current) return;
    await gravarRef.current();
    try {
      const nova = await s.escrita.criarCena(cena.historia, { titulo: t('writer.cena.nova'), capitulo: cena.capitulo }, { depoisDe: id });
      ir({ tela: 'escrever', id: nova.id });
    } catch (e) {
      avisar(textoDoErro((e as { codigo?: string }).codigo), 'erro');
    }
  };
  const novaCenaRef = useRef(novaCena);
  novaCenaRef.current = novaCena;

  // ---------- o editor ----------
  useEffect(() => {
    const pai = lugar.current;
    if (!pai) return;
    let vivo = true;
    let desmontar: (() => void) | null = null;
    const nucleo = s.nucleo;
    if (!nucleo) desmontar = montar(pai, null, null);
    else {
      // o documento do texto abre antes do editor (do aparelho; a nuvem chega depois, letra por letra)
      void nucleo.abrirCena(id).then(
        async (doc) => {
          // a cena rica (W3) abre no editor rico, que só carrega aqui
          const formato = vivo ? await nucleo.formatoDaCena(id).catch(() => 1 as const) : 1;
          const mod = vivo && formato === 2 ? await import('./folha-rica.ts') : null;
          if (!vivo) return void nucleo.fecharCena(id, doc.id).catch(() => undefined);
          docAberto.current = doc;
          modRico.current = mod;
          setRica(mod !== null);
          setDocCenaEstado(doc);
          setDocPodeEscrever(doc.podeEscrever);
          desmontar = montar(pai, doc, mod);
        },
        (e: unknown) => {
          if (vivo) avisar(textoDoErro((e as { codigo?: string }).codigo ?? 'servidor'), 'erro');
        },
      );
    }
    return () => {
      vivo = false;
      desmontar?.();
      docAberto.current = null;
      setDocCenaEstado(null);
    };
  }, [id, recarregar]);

  /** Presença na folha sobre `doc.presenca`: resolve nomes e cores sempre pela lista assinada de membros (R2e B4). */
  function presencaDaFolha(doc: Documento): PresencaDaFolha | undefined {
    const n = s.nucleo;
    if (!n) return undefined;
    const meuNome = (s.conta?.nome ?? '').slice(0, 60);
    return {
      publicar: (cursor) => doc.presenca.definir(cursor ? { nome: meuNome, cursor } : null),
      // o nome só da lista assinada; sem ele, "Alguém" ou "Comentador" (nunca o que o aparelho anuncia, RA-4/B1 e B7)
      outros: () => cursoresDosOutros(doc.presenca.outros(), (aparelho) => n.identidadeDoAparelho(cena.historia, aparelho), (pessoa) => nomeNaPresenca({ pessoa, nome: '' }, membrosRef.current), corDoIndice),
      aoMudar: (f) => {
        const p1 = doc.presenca.aoMudar(f);
        const p2 = n.aoMudarMembros((hid) => hid === cena.historia && f());
        return () => {
          p1();
          p2();
        };
      },
    };
  }

  /** A pessoa escreveu: o texto espera a pausa para gravar, o topo some, o rodapé mostra que está gravando. */
  function digitou(texto: TextoDaFolha): boolean {
    if (somenteLeituraRef.current || (docAberto.current && !docAberto.current.podeEscrever)) return false;
    pendente.current = texto;
    setGravacao('gravando');
    setTopo(false);
    setDigitando(true);
    if (parouDeDigitar.current) clearTimeout(parouDeDigitar.current);
    parouDeDigitar.current = setTimeout(() => {
      setDigitando(false);
      // no toque não há Esc nem mouse no alto: o topo volta quando a pessoa para de digitar
      if (toque.current && !semMenusRef.current) setTopo(true);
    }, 1500);
    if (espera.current) clearTimeout(espera.current);
    espera.current = setTimeout(() => void gravarRef.current(), ESPERA_GRAVAR);
    return true;
  }

  /** Monta o editor (no núcleo, ligado ao documento da cena; a rica no editor rico) e o que o acompanha; devolve como desmontar. */
  function montar(pai: HTMLDivElement, doc: Documento | null, mod: ModuloRico | null): () => void {
    const ytexto = doc && !mod ? doc.y.getText('texto') : null;
    // o desfazer do Yjs: só o que esta folha escreveu (o que chega de fora não entra; na rica, é o do `y-prosemirror`)
    const desfazer = ytexto ? new Y.UndoManager(ytexto) : null;
    if (ytexto) base.current = ytexto.toString();
    if (doc && mod) base.current = textoDe(doc);
    // a mistura grande (o texto de outro aparelho chegou sobre o daqui): a versão de antes ficou no histórico
    const pararMistura = doc ? doc.aoMisturar(() => avisar(t('writer.escrever.misturou'))) : () => undefined;
    // guarda contra mudança local recusada (R2e): recarrega a cena do armazém para nunca divergir
    let recarregando = false;
    const pararRecusa = doc
      ? doc.aoRecusarLocal(() => {
          if (recarregando) return;
          recarregando = true;
          setDocPodeEscrever(doc.podeEscrever);
          avisar(t('writer.escrever.somente-leitura'), 'erro');
          queueMicrotask(() => setRecarregar((n) => n + 1));
        })
      : () => undefined;

    // o documento da cena acabou: ela foi convertida, mudou de capítulo ou a história foi compartilhada, e segue noutro documento
    // (a folha abre o novo, e o núcleo leva o que foi escrito aqui); se foi apagada, a tela diz que a cena não existe mais
    const abrirDeNovo = () => {
      if (recarregando) return;
      recarregando = true;
      queueMicrotask(() => setRecarregar((n) => n + 1));
    };
    const pararFim = doc ? doc.aoFim((fim) => fim !== null && abrirDeNovo()) : () => undefined;

    const presenca = doc ? presencaDaFolha(doc) : undefined;
    const abrirFio = (fid: string) => {
      setFioAtivo(fid);
      setNovoFio(null);
      setComentariosAberto(true);
    };
    const leituraInicial = Boolean((doc && !doc.podeEscrever) || somenteLeituraRef.current);
    let ed: Editor | null = null;
    let fr: FolhaRica | null = null;
    let contar: ReturnType<typeof setTimeout> | null = null;
    let paraContar: No | null = null;
    /** Na rica, as palavras numa pausa curta (o texto visível inteiro não é refeito a cada tecla). */
    const contarDepois = (d: No) => {
      paraContar = d;
      if (contar || !mod) return;
      contar = setTimeout(() => {
        contar = null;
        if (!paraContar) return;
        const n = mod.palavrasDe(paraContar);
        palavrasNaFolha.current = n;
        setPalavras(n);
      }, 250);
    };

    if (doc && mod) {
      fr = mod.criarFolhaRica({
        pai,
        doc,
        somenteLeitura: leituraInicial,
        maquina,
        foco,
        rotulo: t('writer.escrever.rotulo', { titulo: cena.titulo || t('writer.cena.sem-titulo') }),
        dica: t('writer.escrever.dica'),
        aoMudar: (d) => {
          if (digitou(d)) contarDepois(d);
        },
        aoChegar: contarDepois,
        aoEstado: () => {
          const f = rico.current;
          if (!f) return;
          const v = f.view;
          const sel = v.state.selection;
          if (sel.empty || !v.hasFocus()) setSelecao(null);
          else {
            try {
              const c = v.coordsAtPos(sel.from);
              const caixa = pai.getBoundingClientRect();
              setSelecao({ x: Math.max(8, Math.min(c.left - caixa.left, Math.max(8, caixa.width - 280))), y: c.top - caixa.top + pai.scrollTop });
            } catch {
              setSelecao(null);
            }
          }
          if (aaRef.current || !sel.empty) setEstadoRico(f.estado());
        },
        aoSair: () => void gravarRef.current(),
        aoIdeia: () => pedir('ideia'),
        aoNovaCena: () => void novaCenaRef.current(),
        ...(presenca ? { presenca } : {}),
        cursores,
        aoAbrirComentario: abrirFio,
      });
      rico.current = fr;
      leituraDaMontagem.current = leituraInicial;
      setEstadoRico(fr.estado());
      const dIniciais = destaquesAtuais();
      fr.destaques(dIniciais.lista, dIniciais.ativo);
      fr.view.focus();
    } else {
    ed = criarEditor({
      pai,
      texto: ytexto ? ytexto.toString() : cena.texto,
      ...(ytexto && desfazer ? { yjs: { texto: ytexto, desfazer } } : {}),
      ...(presenca ? { presenca } : {}),
      somenteLeitura: leituraInicial,
      cursores,
      aoAbrirComentario: abrirFio,
      aoChegar: (texto) => {
        const n = contarPalavras(texto);
        palavrasNaFolha.current = n;
        setPalavras(n);
      },
      rotulo: t('writer.escrever.rotulo', { titulo: cena.titulo || t('writer.cena.sem-titulo') }),
      dica: t('writer.escrever.dica'),
      maquina,
      foco,
      aoMudar: (texto) => {
        if (!digitou(texto)) return;
        const n = contarPalavras(texto);
        palavrasNaFolha.current = n;
        setPalavras(n);
      },
      aoSair: () => void gravarRef.current(),
      aoSelecionar: (v: EditorView) => {
        const r = v.state.selection.main;
        if (r.empty || !v.hasFocus) {
          setSelecao(null);
          return;
        }
        const c = v.coordsAtPos(r.from);
        const caixa = pai.getBoundingClientRect();
        setSelecao(c ? { x: Math.max(8, Math.min(c.left - caixa.left, Math.max(8, caixa.width - 280))), y: c.top - caixa.top + pai.scrollTop } : null);
      },
      aoIdeia: () => pedir('ideia'),
      aoNovaCena: () => void novaCenaRef.current(),
    });
    editor.current = ed;
    const dIniciais = destaquesAtuais();
    ed.destaques(dIniciais.lista, dIniciais.ativo);
    ed.view.focus();
    }
    const sairDaJanela = () => void gravarRef.current();
    // a página vai sumir: o que falta vai para o rascunho na hora (o IndexedDB pode não dar tempo)
    const sumindo = () => {
      guardarJaRef.current();
      void gravarRef.current();
    };
    const escondida = () => {
      if (document.visibilityState === 'hidden') sumindo();
    };
    const fechando = (e: BeforeUnloadEvent) => {
      // só pergunta se o rascunho não coube (texto enorme, armazenamento cheio)
      if (!guardarJaRef.current()) {
        e.preventDefault();
        e.returnValue = true;
      }
      void gravarRef.current();
    };
    addEventListener('blur', sairDaJanela);
    addEventListener('pagehide', sumindo);
    addEventListener('beforeunload', fechando);
    document.addEventListener('visibilitychange', escondida);
    // a sessão vai fechar (saiu da conta, a sessão do servidor acabou): grava antes do armazém fechar
    // a sessão fechando e a folha saindo fazem isso uma vez só
    let saida: Promise<void> | null = null;
    const antesDeFechar = () => (saida ??= sair(doc));
    const ja = () => void guardarJaRef.current();
    s.antesDeFechar.add(antesDeFechar);
    s.guardarJa.add(ja);
    // o texto que vem de fora (a nuvem, outra aba) entra na folha se não há nada por gravar aqui (no núcleo, o
    // `y-codemirror.next` já põe na hora, letra por letra)
    const parar = s.aoMudar((m) => {
      if (m.origem === 'local' || !m.ids.includes(id)) return;
      if (doc) {
        // o fim pode chegar antes de a história dizer qual é o documento novo, ou nem chegar (um app de antes da AP-5)
        void s.nucleo?.documentoDaCena(id).then((atual) => atual !== null && atual !== doc.id && abrirDeNovo(), () => undefined);
        return;
      }
      void s.escrita.cena(id).then(
        (c) => {
          if (pendente.current === null && emVoo.current === null && editor.current) {
            editor.current.trocarTexto(c.texto);
            base.current = c.texto;
            palavrasNaFolha.current = c.palavras;
            setPalavras(c.palavras);
          }
        },
        () => undefined,
      );
    });
    return () => {
      parar();
      s.antesDeFechar.delete(antesDeFechar);
      s.guardarJa.delete(ja);
      removeEventListener('blur', sairDaJanela);
      removeEventListener('pagehide', sumindo);
      removeEventListener('beforeunload', fechando);
      document.removeEventListener('visibilitychange', escondida);
      if (parouDeDigitar.current) clearTimeout(parouDeDigitar.current);
      if (contar) clearTimeout(contar);
      if (!s.fechando) {
        guardarJaRef.current();
        const fim: Promise<void> = antesDeFechar().finally(() => s.emCurso.delete(fim));
        s.emCurso.add(fim);
      }
      ed?.destruir();
      fr?.destruir();
      editor.current = null;
      rico.current = null;
      leituraDaMontagem.current = null;
      desfazer?.destroy();
      pararMistura();
      pararRecusa();
      pararFim();
    };
  }

  useEffect(() => {
    editor.current?.modos({ maquina, foco, somenteLeitura, cursores });
    rico.current?.modos({ maquina, foco });
    rico.current?.cursores(cursores);
  }, [maquina, foco, somenteLeitura, cursores]);
  // o papel mudou: na folha rica, quem escrevia e passa a só ler fica no mesmo editor (W4: o só leitura navegável liga ali,
  // sem fechar e abrir a cena); voltar a escrever numa folha que abriu só lendo monta de novo, no outro modo
  useEffect(() => {
    const fr = rico.current;
    if (!fr || leituraDaMontagem.current === null || leituraDaMontagem.current === somenteLeitura) return;
    if (fr.somenteLeitura(somenteLeitura)) {
      leituraDaMontagem.current = somenteLeitura;
      setSelecao(null);
    } else setRecarregar((n) => n + 1);
  }, [somenteLeitura]);
  const focarTexto = () => (rico.current ? rico.current.view.focus() : editor.current?.view.focus());
  /** Uma ação da folha rica (o Aa, o menu de seleção, a paleta). */
  const fazer = (a: AcaoDaFolha) => {
    // o editor pega o foco ao rodar; pelo teclado, num botão do painel Aa, o foco fica no botão (seguir escolhendo)
    const antes = document.activeElement;
    const noPainel = antes instanceof HTMLElement && antes.closest('[data-teste="painel-aa"]') ? antes : null;
    rico.current?.fazer(a);
    if (rico.current) setEstadoRico(rico.current.estado());
    noPainel?.focus();
  };
  const alternarAa = (pelaTecla: boolean) => {
    if (rico.current) setEstadoRico(rico.current.estado());
    setAa((v) => {
      if (!v) focarAa.current = pelaTecla;
      return !v;
    });
  };
  /** O painel Aa abriu pelo teclado (o botão por Enter, a paleta): o foco vai para ele; pelo toque, fica no texto. */
  const focarAa = useRef(false);
  // ligou ou desligou o "sem menus": o topo e o rodapé somem ou voltam, e a pessoa continua no texto
  const primeira = useRef(true);
  useEffect(() => {
    if (primeira.current) {
      primeira.current = false;
      return;
    }
    setTopo(!semMenus);
    if (semMenus) focarTexto();
  }, [semMenus]);

  // o mouse no alto da tela traz o topo de volta; no toque, tocar no alto da tela
  const alturaRef = useRef(alturaTopo);
  alturaRef.current = alturaTopo;
  useEffect(() => {
    const mover = (e: PointerEvent) => {
      if (e.pointerType !== 'mouse') return;
      // o mouse numa borda (em cima ou embaixo) traz o topo e o rodapé de volta
      if (e.clientY < 48 || e.clientY > innerHeight - 40) return setTopo(true);
      // sem menus: longe das bordas, eles somem de novo (menos se o foco está dentro deles)
      if (semMenusRef.current && e.clientY > alturaRef.current + 24 && e.clientY < innerHeight - 64 && !topoRef.current?.contains(document.activeElement)) setTopo(false);
    };
    const tocar = (e: PointerEvent) => {
      toque.current = e.pointerType !== 'mouse';
      if (toque.current && (e.clientY < Math.max(48, alturaRef.current) || e.clientY > innerHeight - 48)) setTopo(true);
    };
    addEventListener('pointermove', mover);
    addEventListener('pointerdown', tocar, true);
    return () => {
      removeEventListener('pointermove', mover);
      removeEventListener('pointerdown', tocar, true);
    };
  }, []);

  const voltarAoTexto = () => focarTexto();
  /** Comentar e sugerir pela seleção, nas duas folhas (na rica desde a W4). */
  const comentaNaFolha = podeComentar;

  const abrirNovoComentario = (modo: 'comentario' | 'sugestao') => {
    if (!podeComentar) return;
    // a folha rica (W4): as posições do ProseMirror e o texto visível, que o `ancorarTrecho` do núcleo recebe na cena rica
    const fr = rico.current;
    if (fr) {
      const r = fr.selecao();
      if (modo === 'comentario' && r.vazia && fios.length > 0) {
        setNovoFio(null);
        setComentariosAberto(true);
        return;
      }
      setNovoFio({ modo, de: r.de, ate: r.ate, trecho: r.trecho });
      setComentariosAberto(true);
      return;
    }
    const v = editor.current?.view;
    if (!v) return;
    const r = v.state.selection.main;
    if (modo === 'comentario' && r.empty && fios.length > 0) {
      setNovoFio(null);
      setComentariosAberto(true);
      return;
    }
    const trecho = v.state.doc.sliceString(r.from, r.to);
    setNovoFio({ modo, de: r.from, ate: r.to, trecho });
    setComentariosAberto(true);
  };

  useComandos(() => [
    {
      id: 'topo',
      rotulo: t('writer.cmd.topo'),
      atalho: 'Escape',
      fazer: () => setTopo((v) => !v),
    },
    {
      id: 'sem-menus',
      rotulo: semMenus ? t('writer.cmd.sem-menus-desligar') : t('writer.cmd.sem-menus-ligar'),
      atalho: 'Alt+M',
      fazer: () => mudarPrefs({ semMenus: !semMenus }),
    },
    ...(comentaNaFolha
      ? [
          {
            id: 'comentar',
            rotulo: t('writer.cmd.comentar'),
            atalho: 'Alt+C',
            fazer: () => abrirNovoComentario('comentario'),
          },
          {
            id: 'sugerir',
            rotulo: t('writer.cmd.sugerir'),
            atalho: 'Alt+S',
            fazer: () => abrirNovoComentario('sugestao'),
          },
        ]
      : []),
    ...(podeComentar
      ? [
          {
            id: 'comentarios',
            rotulo: t('writer.cmd.comentarios'),
            fazer: () => {
              setNovoFio(null);
              setComentariosAberto(true);
            },
          },
          {
            id: 'conversa',
            rotulo: t('writer.cmd.conversa'),
            fazer: () => setConversaAberta(true),
          },
        ]
      : []),
    ...(membros?.compartilhada
      ? [
          {
            id: 'alternar-cursores',
            rotulo: t(cursores ? 'writer.cmd.cursores-esconder' : 'writer.cmd.cursores-mostrar'),
            fazer: () => mudarPrefs({ cursores: !cursores }),
          },
        ]
      : []),
    ...(!somenteLeitura ? [{ id: 'nova-cena', rotulo: t('writer.cmd.nova-cena-abaixo'), atalho: 'Ctrl+Enter', fazer: () => void novaCena() }] : []),
    { id: 'notas', rotulo: t('writer.cmd.notas'), fazer: () => setNotas(true) },
    { id: 'historico', rotulo: t('writer.cmd.historico'), fazer: () => ir({ tela: 'historico', id }) },
    { id: 'voltar-historia', rotulo: t('writer.cmd.voltar-historia'), fazer: () => ir({ tela: 'historia', id: cena.historia }) },
    { id: 'modo-maquina', rotulo: maquina ? t('writer.cmd.maquina-desligar') : t('writer.cmd.maquina-ligar'), fazer: () => mudarPrefs({ maquina: !maquina }) },
    { id: 'modo-foco', rotulo: foco ? t('writer.cmd.foco-desligar') : t('writer.cmd.foco-ligar'), fazer: () => mudarPrefs({ foco: !foco }) },
    { id: 'voltar-texto', rotulo: t('writer.cmd.voltar-texto'), fazer: voltarAoTexto },
    ...(!somenteLeitura && !rica
      ? [
          { id: 'negrito', rotulo: t('writer.cmd.negrito'), fazer: () => editor.current && alternar(editor.current.view, '**') },
          { id: 'italico', rotulo: t('writer.cmd.italico'), fazer: () => editor.current && alternar(editor.current.view, '*') },
          { id: 'titulo-texto', rotulo: t('writer.cmd.titulo-texto'), fazer: () => editor.current && alternarTitulo(editor.current.view) },
        ]
      : []),
    // a folha rica (W3): as ações do painel Aa também na paleta (sem título: tudo é Corpo, resposta 2 do Alcy)
    ...(!somenteLeitura && rica
      ? [
          { id: 'aa', rotulo: t('writer.cmd.aa'), fazer: () => alternarAa(true) },
          { id: 'negrito', rotulo: t('writer.cmd.negrito'), fazer: () => fazer('negrito') },
          { id: 'italico', rotulo: t('writer.cmd.italico'), fazer: () => fazer('italico') },
          { id: 'sublinhado', rotulo: t('writer.cmd.sublinhado'), fazer: () => fazer('sublinhado') },
          { id: 'riscado', rotulo: t('writer.cmd.riscado'), fazer: () => fazer('riscado') },
          { id: 'corpo', rotulo: t('writer.cmd.corpo'), fazer: () => fazer('corpo') },
          { id: 'citacao', rotulo: t('writer.cmd.citacao'), fazer: () => fazer('citacao') },
          { id: 'quebra-de-cena', rotulo: t('writer.cmd.quebra'), fazer: () => fazer('quebra') },
          { id: 'lista-marcadores', rotulo: t('writer.cmd.lista-marcadores'), fazer: () => fazer('marcadores') },
          { id: 'lista-tracos', rotulo: t('writer.cmd.lista-tracos'), fazer: () => fazer('tracos') },
          { id: 'lista-numerada', rotulo: t('writer.cmd.lista-numerada'), fazer: () => fazer('numerada') },
        ]
      : []),
  ]);

  const metaCena = cena.meta_palavras;
  const agora = useRelogio();
  const temCamada = useCamadaAberta();
  const mostraTopo = topo && !temCamada && !notas && !comentariosAberto && !conversaAberta;
  const presentesNaCena = presencaHistoria?.porCena[id] ?? [];
  const abertosCount = fios.filter((f) => f.estado === 'aberto').length;

  return (
    <div class={`folha-fundo${digitando ? ' digitando' : ''}${semMenus ? ' sem-menus' : ''}${semMenus && mostraTopo ? ' menus-vistos' : ''}${somenteLeitura ? ' somente-leitura' : ''}`} data-teste="tela-escrever" style={{ '--letra-folha': `${letra}px`, '--altura-topo': `${alturaTopo}px` }}>
      <header ref={topoRef} class={`folha-topo${mostraTopo ? '' : ' escondido'}`} onFocusIn={() => setTopo(true)} data-teste="folha-topo">
        <div class="folha-topo-esq">
          <a class="ekf-icone" href={noApp('writer', `historia/${cena.historia}`)} title={t('writer.cmd.voltar-historia')} aria-label={t('writer.cmd.voltar-historia')} data-teste="voltar-historia">
            <IconeVoltar tamanho={16} />
          </a>
          <TituloDaCena cena={cena} somenteLeitura={somenteLeitura} />
          {membros?.compartilhada && presentesNaCena.length > 0 && (
            <div class="folha-presentes" aria-label={t('writer.presenca.na-cena')} data-teste="folha-presentes">
              {presentesNaCena.map((p) => (
                <span key={p.pessoa} class={`cracha cracha-${corDoIndice(p.pessoa)}`}>
                  {nomeNaPresenca(p, membros)}
                </span>
              ))}
            </div>
          )}
        </div>
        <div class="folha-topo-dir">
          {podeComentar && (
            <>
              <button
                type="button"
                class="botao-modo botao-com-contador"
                title={`${t('writer.comentarios.botao')} (Alt+C)`}
                aria-label={t('writer.comentarios.botao')}
                onClick={() => {
                  setNovoFio(null);
                  setComentariosAberto(true);
                }}
                data-teste="folha-comentarios"
              >
                <IconeComentario tamanho={16} />
                {abertosCount > 0 && (
                  <span class="contador-badge" data-teste="comentarios-contador">
                    {abertosCount}
                  </span>
                )}
              </button>
              <button
                type="button"
                class="botao-modo botao-com-contador"
                title={t('writer.conversa.titulo')}
                aria-label={t('writer.conversa.titulo')}
                onClick={() => setConversaAberta(true)}
                data-teste="folha-conversa"
              >
                <IconeConversa tamanho={16} />
                {naoLidas > 0 && (
                  <span class="contador-badge" data-teste="conversa-nao-lidas">
                    {naoLidas}
                  </span>
                )}
              </button>
            </>
          )}
          {rica && !somenteLeitura && (
            <button
              type="button"
              class="ekf-icone"
              aria-pressed={aa}
              title={t('writer.aa.botao')}
              aria-label={t('writer.aa.botao')}
              onMouseDown={(e) => e.preventDefault()}
              onClick={(e) => alternarAa(e.detail === 0)}
              data-teste="folha-aa"
            >
              <IconeAa tamanho={16} />
            </button>
          )}
          <button type="button" class="ekf-icone" title={t('writer.cmd.notas')} aria-label={t('writer.cmd.notas')} onClick={() => setNotas(true)} data-teste="abrir-notas">
            <IconeNotas tamanho={16} />
          </button>
          <a class="ekf-icone" href={noApp('writer', `historico/${id}`)} title={t('writer.cmd.historico')} aria-label={t('writer.cmd.historico')} data-teste="abrir-historico">
            <IconeRelogio tamanho={16} />
          </a>
          <button type="button" class="ekf-icone" title={t('writer.cmd.ideia')} aria-label={t('writer.cmd.ideia')} onClick={() => pedir('ideia')}>
            <IconeLampada tamanho={16} />
          </button>
          <button type="button" class="botao-modo" aria-pressed={maquina} onClick={() => mudarPrefs({ maquina: !maquina })} data-teste="modo-maquina">
            {t('writer.modo.maquina')}
          </button>
          <button type="button" class="botao-modo" aria-pressed={semMenus} onClick={() => mudarPrefs({ semMenus: !semMenus })} title={`${t('writer.cmd.sem-menus-ligar')} (Alt+M)`} data-teste="modo-sem-menus">
            {t('writer.modo.sem-menus')}
          </button>
          {podeTelaCheia() && (
            <button
              type="button"
              class="ekf-icone"
              aria-pressed={cheia}
              title={`${t(cheia ? 'writer.cmd.tela-cheia-sair' : 'writer.cmd.tela-cheia')} (F11)`}
              aria-label={t(cheia ? 'writer.cmd.tela-cheia-sair' : 'writer.cmd.tela-cheia')}
              onClick={() => void alternarTelaCheia().then(focarTexto)}
              data-teste="folha-tela-cheia"
            >
              <IconeTelaCheia cheia={cheia} tamanho={16} />
            </button>
          )}
          <button type="button" class="botao-modo" aria-pressed={foco} onClick={() => mudarPrefs({ foco: !foco })} data-teste="modo-foco">
            {t('writer.modo.foco')}
          </button>
          <button type="button" class="ekf-icone" title={t('writer.cmd.paleta')} aria-label={t('writer.cmd.paleta')} onClick={() => pedir('paleta')}>
            <IconeLupa tamanho={16} />
          </button>
          {/* no Writer OS os Ajustes moram no menu do sistema, e a conta também (a engrenagem é dele) */}
          {!noOS && (
            <button type="button" class="ekf-icone" title={t('writer.cmd.ajustes')} aria-label={t('writer.cmd.ajustes')} onClick={() => pedir('ajustes')}>
              <IconeEngrenagem tamanho={16} />
            </button>
          )}
          <AcoesTopo t={t} tr={tr} app="writer" entrar={!noOS} semConta={noOS} />
          {noOS && <BotaoSistema tamanho={16} />}
        </div>
      </header>

      {somenteLeitura && (
        <div class="faixa-leitura" role="status" data-teste="faixa-leitura">
          {membros?.fora
            ? t('writer.compartilhar.fora')
            : membros?.papel === 'comentador'
              ? t('writer.escrever.modo-comentario')
              : t('writer.escrever.modo-leitura', { papel: papelTexto(membros?.papel ?? 'leitor') })}
        </div>
      )}

      <main class={`folha${rica ? ' rica' : ''}`} ref={lugar} data-teste="folha">
        {selecao && rica && (!somenteLeitura || podeComentar) && (
          <div class="menu-selecao" style={{ left: `${selecao.x}px`, top: `${Math.max(0, selecao.y - 48)}px` }} role="toolbar" aria-label={t('writer.selecao.rotulo')} data-teste="menu-selecao">
            {!somenteLeitura && (
              <>
                <button type="button" aria-pressed={estadoRico?.marcas.has('negrito') ?? false} onMouseDown={(e) => e.preventDefault()} onClick={() => fazer('negrito')} title={t('writer.cmd.negrito')} data-teste="selecao-negrito">
                  <strong>{t('writer.selecao.negrito')}</strong>
                </button>
                <button type="button" aria-pressed={estadoRico?.marcas.has('italico') ?? false} onMouseDown={(e) => e.preventDefault()} onClick={() => fazer('italico')} title={t('writer.cmd.italico')} data-teste="selecao-italico">
                  <em>{t('writer.selecao.italico')}</em>
                </button>
                <button type="button" aria-pressed={estadoRico?.marcas.has('sublinhado') ?? false} onMouseDown={(e) => e.preventDefault()} onClick={() => fazer('sublinhado')} title={t('writer.cmd.sublinhado')} data-teste="selecao-sublinhado">
                  <u>{t('writer.selecao.sublinhado')}</u>
                </button>
              </>
            )}
            {podeComentar && (
              <>
                <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => abrirNovoComentario('comentario')} title={`${t('writer.cmd.comentar')} (Alt+C)`} data-teste="selecao-comentar">
                  {t('writer.selecao.comentar')}
                </button>
                <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => abrirNovoComentario('sugestao')} title={`${t('writer.cmd.sugerir')} (Alt+S)`} data-teste="selecao-sugerir">
                  {t('writer.selecao.sugerir')}
                </button>
              </>
            )}
          </div>
        )}
        {selecao && !rica && (!somenteLeitura || podeComentar) && (
          <div class="menu-selecao" style={{ left: `${selecao.x}px`, top: `${Math.max(0, selecao.y - 48)}px` }} role="toolbar" aria-label={t('writer.selecao.rotulo')} data-teste="menu-selecao">
            {!somenteLeitura && (
              <>
                <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => editor.current && alternar(editor.current.view, '**')} title={t('writer.cmd.negrito')}>
                  <strong>{t('writer.selecao.negrito')}</strong>
                </button>
                <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => editor.current && alternar(editor.current.view, '*')} title={t('writer.cmd.italico')}>
                  <em>{t('writer.selecao.italico')}</em>
                </button>
                <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => editor.current && alternarTitulo(editor.current.view)} title={t('writer.cmd.titulo-texto')}>
                  {t('writer.selecao.titulo')}
                </button>
              </>
            )}
            {podeComentar && (
              <>
                <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => abrirNovoComentario('comentario')} title={`${t('writer.cmd.comentar')} (Alt+C)`} data-teste="selecao-comentar">
                  {t('writer.selecao.comentar')}
                </button>
                <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => abrirNovoComentario('sugestao')} title={`${t('writer.cmd.sugerir')} (Alt+S)`} data-teste="selecao-sugerir">
                  {t('writer.selecao.sugerir')}
                </button>
              </>
            )}
          </div>
        )}
      </main>

      {aa && rica && !somenteLeitura && (
        <AaDaFolha
          estado={estadoRico}
          focar={focarAa.current}
          fazer={fazer}
          fechar={() => {
            setAa(false);
            focarTexto();
          }}
        />
      )}

      <footer class="folha-rodape" onFocusIn={() => setTopo(true)} data-teste="folha-rodape">
        <span data-teste="palavras-cena">
          {t('writer.rodape.cena', { n: tr.numero(palavras) })}
          {metaCena > 0 && ` / ${tr.numero(metaCena)}`}
        </span>
        <span data-teste="palavras-dia">
          {t('writer.rodape.hoje', { n: tr.numero(palavrasDoDia) })}
          {metaDoDia > 0 && ` / ${tr.numero(metaDoDia)}`}
          {metaDoDia > 0 && palavrasDoDia >= metaDoDia && <span class="meta-ok"> {t('writer.rodape.meta-ok')}</span>}
        </span>
        <span class={`gravacao ${gravacao}`} data-teste="gravacao" data-estado={gravacao}>
          {t(`writer.gravacao.${gravacao}`)}
        </span>
        {soMemoria && <span class="selo-memoria">{t('writer.nuvem.selo-memoria')}</span>}
        <Nuvem />
        {/* no Writer OS a data e a hora ficam no canto das outras telas; aqui, no meio do rodapé (RelogioOS) */}
        {noOS ? (
          <RelogioOS embutido />
        ) : (
          <>
            <time class="relogio">{agora}</time>
            <NivelDeBateria />
          </>
        )}
      </footer>

      {notas && <NotasDaCena cena={cena} somenteLeitura={somenteLeitura} fechar={() => setNotas(false)} />}
      {comentariosAberto && podeComentar && membros && (
        <GavetaComentarios
          cenaId={id}
          docCena={docCenaEstado}
          membros={membros}
          fios={fios}
          podeEscrever={!somenteLeitura}
          novoInicial={novoFio}
          limparNovo={() => setNovoFio(null)}
          fioAtivo={fioAtivo}
          aoSelecionarFio={setFioAtivo}
          aoIrParaTrecho={(de, ate) => {
            setComentariosAberto(false);
            setTimeout(() => (rico.current ?? editor.current)?.irPara(de, ate), 0);
          }}
          recarregar={carregarFios}
          fechar={() => setComentariosAberto(false)}
        />
      )}
      {conversaAberta && podeComentar && membros && (
        <GavetaConversa historiaId={cena.historia} membros={membros} fechar={() => setConversaAberta(false)} />
      )}
    </div>
  );
}

function useRelogio(): string {
  const formatar = () => new Date().toLocaleTimeString(tr.idioma(), { hour: '2-digit', minute: '2-digit' });
  const [agora, setAgora] = useState(formatar);
  useEffect(() => {
    const i = setInterval(() => setAgora(formatar()), 15_000);
    return () => clearInterval(i);
  }, []);
  return agora;
}

function TituloDaCena({ cena, somenteLeitura }: { cena: Cena; somenteLeitura: boolean }) {
  const s = useSessao();
  const [local, setLocal] = useState(cena.titulo);
  const editando = useRef(false);
  useEffect(() => {
    if (!editando.current) setLocal(cena.titulo);
  }, [cena.titulo]);
  const gravar = () => {
    editando.current = false;
    if (somenteLeitura) return;
    const v = local.trim();
    if (v !== cena.titulo) void s.escrita.editarCena(cena.id, { titulo: v });
  };
  return (
    <input
      class="titulo-cena"
      value={local}
      readOnly={somenteLeitura}
      placeholder={t('writer.cena.sem-titulo')}
      aria-label={t('writer.cena.titulo')}
      onInput={(e) => {
        if (somenteLeitura) return;
        editando.current = true;
        setLocal(e.currentTarget.value);
      }}
      onBlur={gravar}
      onKeyDown={(e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          gravar();
          (document.querySelector('.folha [data-teste="editor"]') as HTMLElement | null)?.focus();
        }
      }}
      data-teste="titulo-cena"
    />
  );
}

/** As notas da cena (como no Persis): resumo, objetivo, conflito e desfecho, o status e a meta. */
function NotasDaCena({ cena, somenteLeitura, fechar }: { cena: Cena; somenteLeitura: boolean; fechar: () => void }) {
  const s = useSessao();
  const editar = (campo: 'resumo' | 'objetivo' | 'conflito' | 'desfecho') => (v: string) => s.escrita.editarCena(cena.id, { [campo]: v });
  return (
    <Camada tipo="gaveta" titulo={t('writer.notas.titulo')} fechar={fechar} teste="gaveta-notas">
      <div class="campo">
        <label>
          {t('writer.cena.status')}
          <SeletorStatus cena={cena} desabilitado={somenteLeitura} />
        </label>
      </div>
      <Campo rotulo={t('writer.notas.resumo')} valor={cena.resumo} tipo="area" gravar={editar('resumo')} focoInicial teste="nota-resumo" somenteLeitura={somenteLeitura} />
      <Campo rotulo={t('writer.notas.objetivo')} valor={cena.objetivo} tipo="area" gravar={editar('objetivo')} teste="nota-objetivo" somenteLeitura={somenteLeitura} />
      <Campo rotulo={t('writer.notas.conflito')} valor={cena.conflito} tipo="area" gravar={editar('conflito')} teste="nota-conflito" somenteLeitura={somenteLeitura} />
      <Campo rotulo={t('writer.notas.desfecho')} valor={cena.desfecho} tipo="area" gravar={editar('desfecho')} teste="nota-desfecho" somenteLeitura={somenteLeitura} />
      <Campo
        rotulo={t('writer.cena.meta')}
        valor={cena.meta_palavras}
        tipo="numero"
        dica={t('writer.meta.zero')}
        gravar={(v) => s.escrita.editarCena(cena.id, { meta_palavras: Math.max(0, Math.floor(Number(v) || 0)) })}
        teste="nota-meta"
        somenteLeitura={somenteLeitura}
      />
    </Camada>
  );
}
