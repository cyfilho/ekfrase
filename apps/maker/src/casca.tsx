// SPDX-License-Identifier: MPL-2.0

/**
 * A casca do Maker na família Ekfrase (Preact; o editor continua em TypeScript puro, em main.ts):
 *
 * - idioma: o do Ekfrase manda (o mesmo em todo o site); o tradutor do Maker acompanha;
 * - o topo com os botões-ícone de todo app (passeio, idioma, tema, feedback, conta) e o rodapé;
 * - a ENTRADA: quem não entrou vê a tela inicial do app (computador, online, arquivos), que é o hall
 *   do modo normal. Quem entrou e chegou por link direto aparece no modo da última vez (modo jogo =
 *   as salas da torre do Maker no castelo; DEC-P048). O online exige a conta Ekfrase;
 * - a NUVEM: tudo se salva sozinho, como no Canva (FB-0001): cada mudança vai para o RASCUNHO deste
 *   navegador na hora e para a nuvem alguns segundos depois ("Salvar"/Ctrl+S manda já). "Meus mundos"
 *   lista, abre e apaga. Exportar e Importar continuam com o arquivo .ekfr;
 * - ao abrir (FB-0002): o mundo da última vez (o rascunho, se tinha mudança que a nuvem não tem; senão
 *   o último salvo na nuvem). Mundo novo só na primeira vez ou em "Gerar novo mundo".
 */
import '@fontsource/cormorant-garamond/latin-600.css';
import '@fontsource/cormorant-garamond/latin-600-italic.css';
import '@fontsource/cormorant-garamond/latin-700.css';
import '@fontsource/cinzel/latin-700.css';
import '@fontsource/atkinson-hyperlegible-next/latin-400.css';
import '@fontsource/atkinson-hyperlegible-next/latin-700.css';
import '@ekfrase/nucleo/estilo/tokens.css';
import './tema.css';
import { aplicarTema, criarTradutor, iniciarIdioma, montarCatalogo, temaAtual } from '@ekfrase/nucleo';
import { AcoesTopo, ApagarEspaco, ChavesNesteAparelho, EntradaApp, FaixaDeConflitos, Janela, Lixeira, RedeEAparelhos, RodapeEkfrase, chaves, computadorDoEkfrase, jogo, entradaPedida, ligarSincroniaPorMidia, limparEntradaPedida, noApp, pluginsInstalados, ponte, site, telaNoApp, type Documento } from '@ekfrase/interface';
import { oferecerApp } from '@ekfrase/interface/troca-por-midia.ts';
import { DocStore, loadFile, missingPlugins } from '@ekfrase/maker-doc';
import type { Documento as DocDoNucleo, Papel } from '@ekfrase/sincronia';
import type { EstadoDaRede } from '@ekfrase/transporte';
import { ehDaNuvem, REDE } from '@ekfrase/transporte/caminhos';
import { render } from 'preact';
import { useEffect, useMemo, useState } from 'preact/hooks';
import logoMaker from './img/logo-maker.png';
import { correioDoMaker } from './correio';
import { cursoresDoMapa, nomeAnunciado } from './cursores';
import { blankWorld } from './document';
import { formatNumber, getLocale, isLocale, onLocaleChange, setLocale, t } from './i18n';
import { migrar } from './migracao';
import { DIAS_DO_CONVITE, ErroDoMaker, type MakerNoNucleo, type MembrosDoMundo, type MundoNoIndice } from './nucleo';
import { lembrarUltimoMundo, ligarNoNavegador, marcarRascunhoMigrado, rascunhoMigrado, ultimoMundo, type NucleoNoNavegador } from './nucleo-navegador';
import { gravarRascunho, lerRascunho } from './rascunho';

export const tr = criarTradutor(montarCatalogo(import.meta.glob('../../../locales/*/*.json', { eager: true, import: 'default' })));
const tn = tr.t;

/** O que a casca precisa do editor. */
export interface Editor {
  nome(): string;
  /** O arquivo .ekfr do mundo aberto (com a miniatura), sem baixar. */
  bytes(): Promise<Uint8Array>;
  /** O mesmo, sem a miniatura (rápido: para o rascunho a cada mudança). */
  bytesRapido(): Uint8Array;
  /** Abre um mundo; `avisar` mostra "Aberto: …". */
  abrir(bytes: Uint8Array, avisar?: boolean): void;
  marcarSalvo(): void;
  marcarSujo(): void;
  sujo(): boolean;
  aviso(texto: string): void;
  erro(e: unknown): void;
  /** A linha da nuvem no painel ("Salvando…", "Salvo na nuvem às…"). */
  estadoNuvem(texto: string): void;
  /** O mundo da última vez já está aberto: o editor pode atender os pedidos do endereço. */
  pronto(): void;
  /** Um mundo em branco no editor (o caminho de antes, sem o núcleo). */
  novo(vazio?: boolean): void;
  /** O nome de um mundo novo ("Sem título"). */
  nomeNovo(): string;
  /** Passa a usar um mundo do núcleo (X6); `avisar` mostra "Aberto: …". */
  usar(store: DocStore, avisar?: boolean): void;
  /** X6b: o mundo aberto é só para ler (o leitor, quem foi tirado): as ferramentas somem. */
  somenteLeitura(sim: boolean): void;
  /** X6b: a presença no mundo aberto (os cursores); `null` = nenhuma. */
  presenca(p: PresencaDoMapa | null): void;
}

/** O cursor de outra pessoa no mapa (o que o editor desenha). */
export interface CursorDeOutro {
  readonly x: number;
  readonly y: number;
  readonly nome: string;
  /** A cor que passou pela regra `paraATela` (`#rrggbb`); `null` = a cor padrão. */
  readonly cor: string | null;
}

/** A presença no mundo aberto, para o editor: o próprio cursor vai (no espaço do mundo), os dos outros chegam. */
export interface PresencaDoMapa {
  definir(cursor: { readonly x: number; readonly y: number } | null): void;
  outros(): CursorDeOutro[];
  aoMudar(f: () => void): () => void;
}

let editor: Editor | null = null;
/** O documento da nuvem que está aberto (salvar de novo troca este). */
let nuvemId: number | null = null;
/** De quem é o rascunho (null = sem servidor, no computador de quem desenvolve). */
let dono: number | null = null;
/** Há nuvem (entrou com a conta Ekfrase). */
let comNuvem = false;
/** Só depois de abrir o mundo da última vez o rascunho passa a ser gravado (senão o mundo vazio do começo o apagaria). */
let ligado = false;
/** Conta as mudanças: a nuvem só fica "salva" se nada mudou enquanto enviava. */
let versao = 0;
let salvando: Promise<void> | null = null;
let tempoRascunho = 0;
let tempoNuvem = 0;
const ESPERA_RASCUNHO = 500;
const ESPERA_NUVEM = 4000;
const ESPERA_ERRO = 30000;
/** X6: o Maker no núcleo (o mundo é um documento do `@ekfrase/sincronia`); `null` = o caminho de antes. */
let nucleo: NucleoNoNavegador | null = null;
/** O núcleo liga uma vez só: ao abrir o editor, ou antes, na entrada, se houver uma mídia para trocar. */
let ligando: Promise<NucleoNoNavegador | null> | null = null;
const ligarNucleo = (): Promise<NucleoNoNavegador | null> =>
  (ligando ??= ligarNoNavegador().then((n) => {
    if (!n) ligando = null;
    return n;
  }));
let tirarOferta: (() => void) | null = null;
/**
 * O Maker se oferece à troca por uma mídia já na entrada, sem abrir nem criar um mundo (M1d): é ali que o Ekfrase Desktop o abre, escondido,
 * para sincronizar todos os apps.
 */
function oferecerOsMundos(): void {
  tirarOferta ??= oferecerApp({
    app: 'maker',
    abrir: async () => {
      const n = await ligarNucleo();
      return n && { troca: n.troca, soltar: async () => undefined };
    },
  });
}
/** O mundo do núcleo aberto agora. */
let mundoAberto: string | null = null;
/** Quantos mundos estão abrindo agora: ninguém troca o da tela no meio. */
let abrindo = 0;
/** Este aparelho está apagando um mundo: o aviso de que ele foi apagado é só para os outros. */
let apagandoAqui = false;
let trocando: Promise<void> | null = null;
let tempoIndice = 0;
const ESPERA_INDICE = 5000;

/** Idioma e tema do Ekfrase, antes de o editor desenhar qualquer coisa. */
export function iniciarIdiomaETema(): void {
  iniciarIdioma(tr);
  aplicarTema(temaAtual());
  const seguir = () => {
    const i = tr.idioma();
    if (isLocale(i) && i !== getLocale()) setLocale(i);
  };
  seguir();
  tr.aoTrocar(seguir);
}

function Topo() {
  const [, setV] = useState(0);
  useEffect(() => tr.aoTrocar(() => setV((n) => n + 1)), []);
  return <AcoesTopo t={tn} tr={tr} app="maker" passeio={jogo.sala('maker')} aoSair={() => location.reload()} />;
}

function Rodape() {
  const [, setV] = useState(0);
  useEffect(() => tr.aoTrocar(() => setV((n) => n + 1)), []);
  return <RodapeEkfrase t={tn} />;
}

function Entrada({ aoEntrar, aoAbrir }: { aoEntrar: () => void; aoAbrir?: () => void }) {
  const [, setV] = useState(0);
  useEffect(() => tr.aoTrocar(() => setV((n) => n + 1)), []);
  return (
    <EntradaApp
      t={tn}
      tr={tr}
      app="maker"
      logo={logoMaker}
      nome={t('app.title')}
      descricao={t('entry.description')}
      podeCriar
      computador={computadorDoEkfrase()}
      arquivos
      aoEntrar={aoEntrar}
      {...(aoAbrir ? { aoAbrir } : {})}
    />
  );
}

/** Só no servidor de desenvolvimento (`npm run maker`): o servidor do Ekfrase (/api) não respondeu? */
async function semServidor(): Promise<boolean> {
  if (!import.meta.env.DEV) return false;
  try {
    const r = await fetch('/api/v1/conta/eu');
    return !r.ok || !(r.headers.get('content-type') ?? '').includes('json');
  } catch {
    return true;
  }
}

/**
 * Liga a casca: topo, rodapé e a entrada. O editor fica coberto pela entrada até a conta responder;
 * sem conta, a entrada fica (ou o passeio leva ao hall da torre).
 */
export async function iniciarCasca(e: Editor): Promise<void> {
  editor = e;
  // o Maker se apresenta no correio dos apps (o manifesto e os plugins deste aparelho)
  try {
    correioDoMaker();
  } catch (x) {
    e.erro(x);
  }
  ligarSincroniaPorMidia(tn);
  render(<Topo />, document.getElementById('acoes-topo')!);
  render(<Rodape />, document.getElementById('rodape')!);
  const capa = document.getElementById('entrada')!;
  const abrirEditor = (conta: number | null, nuvem: boolean) => {
    render(null, capa);
    capa.hidden = true;
    document.body.classList.remove('so-entrada');
    dispatchEvent(new Event('resize'));
    void restaurar(conta, nuvem);
  };
  // no computador de quem desenvolve, sem o servidor do Ekfrase: o editor abre direto (sem conta e sem nuvem)
  if (await semServidor()) {
    abrirEditor(null, false);
    e.aviso(t('local.aviso'));
    return;
  }
  const estado = await ponte.eu();
  // ekfrase.com/maker cai na tela inicial (as formas de usar), com ou sem conta; com conta ela tem o "Abrir o Maker"
  if (!estado.carregando && estado.conta) {
    const id = estado.conta.id;
    oferecerOsMundos();
    if (!entradaPedida()) return abrirEditor(id, true);
    document.body.classList.add('so-entrada');
    render(
      <Entrada
        aoEntrar={() => abrirEditor(id, true)}
        aoAbrir={() => {
          limparEntradaPedida();
          abrirEditor(id, true);
        }}
      />,
      capa,
    );
    return;
  }
  // só a tela inicial: o editor sai de vista (e a página rola só a entrada)
  document.body.classList.add('so-entrada');
  render(
    <Entrada
      aoEntrar={() => {
        const c = ponte.contaAtual();
        abrirEditor(!c.carregando && c.conta ? c.conta.id : null, true);
      }}
    />,
    capa,
  );
}

/**
 * Abre o mundo da última vez (FB-0002): o rascunho, se ele tem mudanças que a nuvem não tem; senão o
 * documento da nuvem a que o rascunho pertence ou, sem ele, o último salvo na nuvem; senão o rascunho.
 * Só a primeira vez (nada em lugar nenhum) fica com o mundo novo.
 */
async function restaurar(conta: number | null, nuvem: boolean): Promise<void> {
  const e = editor!;
  dono = conta;
  if (nuvem && conta !== null) {
    // X6: com as chaves aqui e a ponte gravando, o mundo passa a ser um documento do núcleo
    nucleo = await ligarNucleo();
    if (nucleo) {
      oferecerOsMundos();
      return restaurarNoNucleo(conta);
    }
    tirarOferta?.();
  }
  // o convite de um mundo compartilhado precisa do núcleo (a conta com chaves aqui)
  if (tirarConviteGuardado()) e.aviso(t('share.error.core'));
  // o Servidor Ekfrase não tem a nuvem antiga (`documentos/*`): sem o núcleo, o mundo espera neste aparelho
  nuvem &&= ponte.oferece('documentos');
  comNuvem = nuvem;
  const r = await lerRascunho(conta);
  const abrir = (bytes: Uint8Array, id: number | null): boolean => {
    try {
      e.abrir(bytes, false);
      nuvemId = id;
      return true;
    } catch {
      return false;
    }
  };
  let aberto = false;
  if (r?.sujo && abrir(r.bytes, r.nuvemId)) {
    e.marcarSujo();
    aberto = true;
  }
  if (!aberto && nuvem) {
    const lista = await ponte.listarDocumentos('maker');
    if (lista.ok && lista.documentos.length) {
      const alvo = lista.documentos.find((d) => d.id === r?.nuvemId) ?? lista.documentos[0]!;
      const bytes = await ponte.abrirDocumento(alvo.id);
      aberto = Boolean(bytes && abrir(bytes, alvo.id));
    }
  }
  if (!aberto && r) abrir(r.bytes, r.nuvemId);
  ligado = true;
  if (e.sujo()) mudou();
  else void guardarRascunho();
  e.pronto();
}

// ---------- X6: o Maker no núcleo ----------

/**
 * O mundo da última vez, no núcleo: primeiro migra o que havia antes (a nuvem `documentos/*` e o rascunho deste
 * navegador; `migracao.ts`), depois abre o mundo do rascunho com mudanças, o último aberto aqui ou o que mudou por último;
 * sem nenhum, um mundo novo.
 */
async function restaurarNoNucleo(conta: number): Promise<void> {
  const e = editor!;
  const n = nucleo!.nucleo;
  const botoes = document.getElementById('doc-nucleo');
  if (botoes) botoes.hidden = false;
  e.estadoNuvem(t('cloud.core.migrating'));
  const r = rascunhoMigrado(n.pessoa) ? null : await lerRascunho(conta);
  const m = await migrar(n, {
    rascunho: r ? { bytes: r.bytes, nuvemId: r.nuvemId, sujo: r.sujo } : null,
    listar: async () => {
      if (!ponte.oferece('documentos')) return [];
      const l = await ponte.listarDocumentos('maker');
      return l.ok ? l.documentos : null;
    },
    abrir: (id) => ponte.abrirDocumento(id),
  }).catch(() => null);
  if (m?.rascunhoFeito) marcarRascunhoMigrado(n.pessoa);
  if (m && m.mundos.length > 0) e.aviso(t('cloud.core.migrated', { count: m.mundos.length }));
  if (m && m.falhas > 0) e.aviso(t('cloud.core.failed', { count: m.falhas }));
  const alvo = [m?.doRascunho ?? null, ultimoMundo(n.pessoa)].find((id) => id && n.mundo(id)) ?? n.mundos()[0]?.id ?? null;
  ligado = true;
  if (!alvo || !(await abrirNoEditor(alvo, false))) await novoNoNucleo(false);
  n.aoMudarRede(() => mostrarEstado());
  n.aoMudarIndice(() => void trocarSeAcabou());
  void trocarSeAcabou();
  render(<AvisoDeConflitos />, document.getElementById('faixa-ciclo')!);
  mostrarEstado();
  // a página voltou a ficar à vista: a lista de membros do mundo aberto de novo (um papel, uma época)
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') void n.atualizarMembros();
  });
  e.pronto();
  await aceitarConviteGuardado();
}

/** A linha da nuvem no painel, no núcleo: salvo aqui e se a nuvem está ligada (ou por que não). */
function mostrarEstado(): void {
  const n = nucleo?.nucleo;
  if (!n || !editor) return;
  const caminhos = n.estadoDaRede()?.caminhos ?? [];
  const c = caminhos.find((x) => ehDaNuvem(x.id))?.capacidade;
  // o servidor da rede, ao lado da nuvem (X13-8)
  const pelaRede = caminhos.find((x) => x.id === REDE)?.capacidade.disponivel === true;
  if (c?.disponivel) return editor.estadoNuvem(t(pelaRede ? 'cloud.core.both' : 'cloud.core.synced'));
  editor.estadoNuvem(t(pelaRede ? 'cloud.core.networkOnly' : 'cloud.core.offline', { why: tn(`nucleo.rede.porque.${c?.porque ?? 'erro'}`) }));
}

/** O mundo pede plugins que não estão instalados aqui (o catálogo; nada roda): avisa uma vez ao abrir. */
function avisarPlugins(store: DocStore): void {
  const instalados = new Set(pluginsInstalados().map((p) => `${p.manifesto.id}@${p.manifesto.versao}`));
  const faltam = missingPlugins(store.snapshot(), instalados);
  if (faltam.length === 0) return;
  const nomes = faltam.map((p) => (p.fromCatalog ? p.key : t('plugin.notChecked', { plugin: p.key }))).join(', ');
  editor?.aviso(t('plugin.missing', { plugins: nomes }));
}

/** Põe um mundo do índice no editor. */
async function porNoEditor(id: string, avisar: boolean): Promise<void> {
  const n = nucleo!.nucleo;
  const doc = await n.abrirMundo(id);
  const store = DocStore.attach(doc.y);
  editor!.usar(store, avisar);
  mundoAberto = id;
  ligarAoEditor(doc);
  lembrarUltimoMundo(n.pessoa, id);
  avisarPlugins(store);
}

/** Abre um mundo do índice no editor. `false` = não deu (ainda não chegou a este aparelho, ou estragado). */
async function abrirNoEditor(id: string, avisar = true): Promise<boolean> {
  const n = nucleo!.nucleo;
  const e = editor!;
  const antes = mundoAberto;
  e.estadoNuvem(t('cloud.core.arriving'));
  abrindo++;
  try {
    await porNoEditor(id, avisar);
    return true;
  } catch (x) {
    if (x instanceof ErroDoMaker && x.codigo === 'nao-chegou') e.aviso(t('cloud.core.notArrived'));
    else e.erro(x);
    // o núcleo fechou o mundo da tela para abrir este: sem abri-lo de novo, o que se mexesse nele não seria guardado
    if (antes && antes !== id && n.mundo(antes)) await porNoEditor(antes, false).catch((y) => e.erro(y));
    return false;
  } finally {
    abrindo--;
    mostrarEstado();
    void trocarSeAcabou();
  }
}

/**
 * O mundo da tela foi apagado (aqui, em outro aparelho ou por quem é dono dele) ou saiu da lista: abre o que mudou por
 * último ou, sem nenhum, um novo. O que esta pessoa tinha feito nele e ninguém viu vira uma pergunta na faixa.
 */
function trocarSeAcabou(avisar = true): Promise<void> {
  const n = nucleo?.nucleo;
  const e = editor;
  if (trocando) return trocando;
  if (!n || !e || abrindo > 0 || apagandoAqui || !mundoAberto || n.mundo(mundoAberto)) return Promise.resolve();
  trocando = (async () => {
    const nome = e.nome();
    mundoAberto = null;
    const outro = n.mundos()[0];
    if (!outro || !(await abrirNoEditor(outro.id, false))) await novoNoNucleo(false);
    if (avisar) e.aviso(t('cloud.core.gone', { name: nome }));
  })()
    .catch((x) => e.erro(x))
    .finally(() => {
      trocando = null;
      void trocarSeAcabou();
    });
  return trocando;
}

/** Um mundo novo no núcleo (em branco ou o retrato de um arquivo). */
async function novoNoNucleo(avisar: boolean, arquivo?: Uint8Array, vazio = false): Promise<void> {
  const n = nucleo!.nucleo;
  const e = editor!;
  const retrato = arquivo ? loadFile(arquivo).store.snapshot() : null; // lança o erro do arquivo antes de criar
  const doc = await n.criarMundo();
  const store = retrato ? DocStore.fromSnapshot(retrato, { doc: doc.y }) : DocStore.create(blankWorld(e.nomeNovo(), vazio), { doc: doc.y });
  e.usar(store, avisar);
  mundoAberto = doc.id;
  ligarAoEditor(doc);
  n.tocar(doc.id, store.getMeta().name);
  lembrarUltimoMundo(n.pessoa, doc.id);
  if (retrato) avisarPlugins(store);
  mostrarEstado();
}

/** "Novo mundo", "Mundo vazio" e "Sortear outro mundo": um documento novo (no núcleo, ele já fica guardado e na lista). */
export async function mundoNovo(vazio = false): Promise<void> {
  if (!editor) return;
  if (nucleo) return novoNoNucleo(false, undefined, vazio);
  esquecerNuvem();
  editor.novo(vazio);
  editor.marcarSujo();
}

/** "Importar…" (e o arquivo entregue por outro app): o mundo do arquivo. Lança `DocError` se o arquivo não abre. */
export async function mundoDoArquivo(bytes: Uint8Array): Promise<void> {
  if (!editor) return;
  if (nucleo) return novoNoNucleo(true, bytes);
  editor.abrir(bytes);
  esquecerNuvem();
  // o mundo importado ainda não está na nuvem: o salvamento automático o leva
  editor.marcarSujo();
}

// ---------- X6b: compartilhar um mundo, o leitor e os cursores ----------

const CONVITE = 'ekfrase.maker.convite';

/**
 * O link do convite (`/maker/app/convite#<o convite>`): o que veio depois do `#` vai só para a sessionStorage (esta aba;
 * nunca ao servidor nem ao histórico) e o endereço volta a `/maker/app`. Sem conta, a entrada pede para entrar e depois
 * o convite continua (`aceitarConviteGuardado`). Chamado antes de qualquer outra coisa da página.
 */
export function guardarConviteDoEndereco(): void {
  if (telaNoApp('maker')?.[0] !== 'convite') return;
  if (location.hash.length > 1) {
    try {
      sessionStorage.setItem(CONVITE, location.hash.slice(1));
    } catch {
      // barrado: o convite se perde (a pessoa abre o link de novo)
    }
  }
  history.replaceState(null, '', noApp('maker') + location.search);
}

function tirarConviteGuardado(): string | null {
  try {
    const c = sessionStorage.getItem(CONVITE);
    sessionStorage.removeItem(CONVITE);
    return c;
  } catch {
    return null;
  }
}

const ERROS_DE_COMPARTILHAR: Readonly<Record<ErroDoMaker['codigo'], string>> = {
  'sem-geracao': 'share.error.keys',
  'nao-existe': 'share.error.noWorld',
  'nao-chegou': 'cloud.core.notArrived',
  'sem-rede': 'share.error.network',
  'so-dono': 'share.error.onlyOwner',
  link: 'share.error.link',
  convite: 'share.error.invite',
  proprio: 'share.error.own',
  recusado: 'share.error.refused',
};
const erroDeCompartilhar = (x: unknown): string => t(x instanceof ErroDoMaker ? ERROS_DE_COMPARTILHAR[x.codigo] : 'share.error.refused');

const PAPEIS: Readonly<Record<Papel, string>> = {
  dono: 'share.role.owner',
  // o administrador só existe na lista `v: 2` (Writer); o mundo do Maker é `v: 1`
  admin: 'share.role.editor',
  editor: 'share.role.editor',
  leitor: 'share.role.reader',
  escritor: 'share.role.editor',
  comentador: 'share.role.reader',
};
const papelTexto = (p: Papel | null): string => t(p ? PAPEIS[p] : 'share.role.none');

/** Entra no mundo do convite guardado (depois de entrar na conta) e o abre. */
async function aceitarConviteGuardado(): Promise<void> {
  const texto = tirarConviteGuardado();
  const n = nucleo?.nucleo;
  const e = editor;
  if (!texto || !n || !e) return;
  e.estadoNuvem(t('share.joining'));
  try {
    const id = await n.aceitarConvite(texto);
    await guardarAntesDeTrocar();
    if (await abrirNoEditor(id, false)) e.aviso(t('share.joined', { owner: n.mundo(id)?.donoNome || t('share.someone') }));
  } catch (x) {
    e.aviso(erroDeCompartilhar(x));
  } finally {
    mostrarEstado();
  }
}

/** A cor do cursor desta pessoa (uma das `--cursor-*` do style.css, pelo endereço dela). */
function corDaPessoa(pessoa: string): string | null {
  const i = parseInt(pessoa.slice(0, 2), 16) % 6;
  const v = getComputedStyle(document.documentElement).getPropertyValue(`--cursor-${i}`).trim();
  return /^#[0-9a-f]{6}$/i.test(v) ? v.toLowerCase() : null;
}

/**
 * A presença do mundo aberto para o editor (a nota do RA-4/B1; decisão do Alcy, 13/12): o cursor e a cor; o nome dos
 * outros pela `cursoresDoMapa` (numa nuvem com conta, o da lista assinada; numa conexão local, só o nome do aparelho).
 */
function presencaDe(doc: DocDoNucleo, nn: NucleoNoNavegador): PresencaDoMapa {
  const n = nn.nucleo;
  const contaNome = () => {
    const c = ponte.contaAtual();
    return (!c.carregando && c.conta ? c.conta.nome : '').slice(0, 60);
  };
  const cor = corDaPessoa(n.pessoa);
  return {
    definir: (cursor) => {
      const nome = nomeAnunciado(n.modoDosCursores(), contaNome(), nn.nomes[n.eu] ?? '');
      doc.presenca.definir({ ...(nome ? { nome } : {}), ...(cor ? { cor } : {}), cursor: cursor ? { x: cursor.x, y: cursor.y } : null });
    },
    outros: () =>
      cursoresDoMapa(doc.presenca.outros(), {
        modo: n.modoDosCursores(),
        identidade: (aparelho) => n.identidadeDoAparelho(aparelho),
        eu: { pessoa: n.pessoa, nome: contaNome() },
        cor: corDaPessoa,
        textos: { alguem: t('share.someone'), aparelho: t('share.device') },
      }),
    aoMudar: (f) => doc.presenca.aoMudar(f),
  };
}

/** A linha do painel com o dono e o papel ("Mundo de Ana · você é leitor"). */
function mostrarPapel(m: MembrosDoMundo | null): void {
  const el = document.getElementById('doc-papel');
  if (!el) return;
  let texto = '';
  if (m && !m.souDono) texto = m.fora ? t('share.line.removed', { owner: m.membros[0]?.nome || t('share.someone') }) : t('share.line.member', { owner: m.membros[0]?.nome || t('share.someone'), role: papelTexto(m.papel) });
  else if (m?.compartilhado && m.membros.length > 1) texto = t('share.line.shared', { count: m.membros.length - 1 });
  el.textContent = texto;
  el.hidden = texto === '';
}

let pararMundo: Array<() => void> = [];
let reabrindo = false;

/**
 * Liga o mundo aberto ao editor: só leitura para quem não escreve (ou foi tirado), a presença (os cursores) e, se uma
 * mudança local for recusada (o leitor que mexeu no Y.Doc por baixo), o mundo abre de novo do armazém para não divergir.
 */
function ligarAoEditor(doc: DocDoNucleo): void {
  for (const f of pararMundo) f();
  const n = nucleo!.nucleo;
  const e = editor!;
  const ver = () => {
    const m = n.membrosDoAberto();
    // fechado para abrir outro (ou este de novo): a tela fica como está até o que vem
    if (m?.id !== doc.id) return;
    e.somenteLeitura(!doc.podeEscrever || m.fora);
    mostrarPapel(m);
  };
  ver();
  e.presenca(presencaDe(doc, nucleo!));
  pararMundo = [
    n.aoMudarMembros(ver),
    doc.aoRecusarLocal(() => {
      if (reabrindo) return;
      // o mundo acabou: não há o que reabrir
      if (!n.mundo(doc.id)) return void trocarSeAcabou();
      reabrindo = true;
      queueMicrotask(() => {
        void abrirNoEditor(doc.id, false).finally(() => (reabrindo = false));
      });
    }),
  ];
}

/** "Compartilhar": os membros do mundo aberto e os convites (só o dono muda). */
export function abrirCompartilhar(): void {
  const lugar = document.getElementById('janelas')!;
  const fechar = () => render(null, lugar);
  render(<Compartilhar fechar={fechar} />, lugar);
}

function Compartilhar({ fechar }: { fechar: () => void }) {
  const n = nucleo?.nucleo ?? null;
  const [m, setM] = useState<MembrosDoMundo | null>(n?.membrosDoAberto() ?? null);
  const [papel, setPapel] = useState<'editor' | 'leitor'>('editor');
  const [dias, setDias] = useState<(typeof DIAS_DO_CONVITE)[number]>(7);
  const [link, setLink] = useState('');
  const [erro, setErro] = useState('');
  const [ocupado, setOcupado] = useState(false);
  const [, setV] = useState(0);
  useEffect(() => onLocaleChange(() => setV((x) => x + 1)), []);
  useEffect(() => {
    if (!n) return undefined;
    const parar = n.aoMudarMembros(() => setM(n.membrosDoAberto()));
    void n.atualizarMembros();
    return parar;
  }, []);
  if (!n || !m) {
    return (
      <Janela titulo={t('share.title')} t={tn} fechar={fechar}>
        <p>{t('share.error.noWorld')}</p>
      </Janela>
    );
  }
  const fazer = async (f: () => Promise<void>) => {
    setOcupado(true);
    setErro('');
    try {
      await f();
    } catch (x) {
      setErro(erroDeCompartilhar(x));
    } finally {
      setOcupado(false);
      setM(n.membrosDoAberto());
    }
  };
  const convidar = () =>
    fazer(async () => {
      const frag = await n.convidar(papel, dias);
      setLink(`${location.origin}${noApp('maker', 'convite')}#${frag}`);
    });
  const copiar = async () => {
    try {
      await navigator.clipboard.writeText(link);
      editor?.aviso(t('share.copied'));
    } catch {
      // sem a área de transferência: o campo fica para copiar à mão
    }
  };
  const tirar = (x: MembrosDoMundo['membros'][number]) => {
    if (!confirm(t('share.confirmRemove', { name: x.nome || t('share.someone') }))) return;
    void fazer(() => n.tirar(x.endereco));
  };
  return (
    <Janela titulo={t('share.title')} t={tn} fechar={fechar}>
      <div class="compartilhar">
        {m.fora && <p role="status">{t('share.removed')}</p>}
        <h3>{t('share.members')}</h3>
        <ul class="mundos">
          {m.membros.map((x) => (
            <li key={x.endereco}>
              <div>
                <strong>{x.endereco === n.pessoa ? t('share.you', { name: x.nome || t('share.someone') }) : x.nome || t('share.someone')}</strong>
                <small>{papelTexto(x.papel)}</small>
              </div>
              {m.souDono && x.papel !== 'dono' && (
                <div class="ekf-linha">
                  <button type="button" class="ekf-botao" disabled={ocupado} onClick={() => void fazer(() => n.mudarPapel(x.endereco, x.papel === 'editor' ? 'leitor' : 'editor'))}>
                    {x.papel === 'editor' ? t('share.makeReader') : t('share.makeEditor')}
                  </button>
                  <button type="button" class="ekf-botao" disabled={ocupado} onClick={() => tirar(x)}>
                    {t('share.remove')}
                  </button>
                </div>
              )}
            </li>
          ))}
        </ul>
        {m.souDono && (
          <>
            <p class="muted small">{t('share.seenStays')}</p>
            <h3>{t('share.invite')}</h3>
            <label class="field">
              <span>{t('share.role')}</span>
              <select value={papel} onChange={(ev) => setPapel(ev.currentTarget.value === 'leitor' ? 'leitor' : 'editor')}>
                <option value="editor">{t('share.role.editor')}</option>
                <option value="leitor">{t('share.role.reader')}</option>
              </select>
            </label>
            <label class="field">
              <span>{t('share.valid')}</span>
              <select value={String(dias)} onChange={(ev) => setDias(ev.currentTarget.value === '1' ? 1 : 7)}>
                {DIAS_DO_CONVITE.map((d) => (
                  <option key={d} value={String(d)}>
                    {t('share.days', { count: d })}
                  </option>
                ))}
              </select>
            </label>
            <div class="ekf-linha">
              <button type="button" class="ekf-botao principal" disabled={ocupado} onClick={() => void convidar()}>
                {t('share.createLink')}
              </button>
            </div>
            {link && (
              <>
                <input class="link-do-convite" readOnly value={link} aria-label={t('share.link')} onFocus={(ev) => ev.currentTarget.select()} />
                <div class="ekf-linha">
                  <button type="button" class="ekf-botao" onClick={() => void copiar()}>
                    {t('share.copy')}
                  </button>
                </div>
                <p class="muted small">{t('share.linkHint')}</p>
              </>
            )}
            {m.convites.length > 0 && (
              <>
                <h3>{t('share.openInvites')}</h3>
                <ul class="mundos">
                  {m.convites.map((c) => (
                    <li key={c.n}>
                      <div>
                        <strong>{papelTexto(c.papel)}</strong>
                        <small>{t('share.until', { date: new Date(c.ate).toLocaleString(getLocale()) })}</small>
                      </div>
                      <div class="ekf-linha">
                        <button type="button" class="ekf-botao" disabled={ocupado} onClick={() => void fazer(() => n.cancelarConvite(c.n))}>
                          {t('share.cancel')}
                        </button>
                      </div>
                    </li>
                  ))}
                </ul>
              </>
            )}
          </>
        )}
        {!m.souDono && !m.fora && <p class="muted small">{t('share.onlyOwner')}</p>}
        <p class="muted small">{t('share.privacy')}</p>
        {erro && <p role="alert">{erro}</p>}
      </div>
    </Janela>
  );
}

/** "Rede e aparelhos": por onde o mundo anda entre os aparelhos da pessoa, e os avisos. */
export function abrirRede(): void {
  const lugar = document.getElementById('janelas')!;
  const fechar = () => render(null, lugar);
  render(<RedeDoMaker fechar={fechar} />, lugar);
}

function RedeDoMaker({ fechar }: { fechar: () => void }) {
  const n = nucleo?.nucleo;
  const [estado, setEstado] = useState<EstadoDaRede | null>(n?.estadoDaRede() ?? null);
  useEffect(() => (n ? n.aoMudarRede(setEstado) : undefined), []);
  return (
    <Janela titulo={t('cloud.network')} t={tn} fechar={fechar}>
      <RedeEAparelhos
        t={tn}
        classe=""
        {...(estado ? { estado } : {})}
        aparelhos={nucleo?.nomes ?? {}}
        {...(n ? { esteAparelho: n.eu } : {})}
        aoTirar={() => location.assign(site.conta)}
        idioma={getLocale()}
      />
    </Janela>
  );
}

/** O editor avisa a cada mudança do mundo: rascunho já, nuvem em alguns segundos. */
export function mudou(): void {
  if (!ligado) return;
  versao++;
  if (nucleo) {
    // no núcleo, o documento grava sozinho (em 300 ms) e o sincronizador leva; o índice guarda o nome e a hora
    const v = versao;
    clearTimeout(tempoRascunho);
    tempoRascunho = window.setTimeout(async () => {
      await nucleo?.nucleo.descarregar();
      if (versao === v) editor?.marcarSalvo();
      mostrarEstado();
    }, ESPERA_RASCUNHO);
    clearTimeout(tempoIndice);
    tempoIndice = window.setTimeout(() => mundoAberto && editor && nucleo?.nucleo.tocar(mundoAberto, editor.nome()), ESPERA_INDICE);
    return;
  }
  clearTimeout(tempoRascunho);
  tempoRascunho = window.setTimeout(() => void guardarRascunho(), ESPERA_RASCUNHO);
  if (comNuvem) {
    clearTimeout(tempoNuvem);
    tempoNuvem = window.setTimeout(() => void salvarNaNuvem(true), ESPERA_NUVEM);
  }
}

/** Saindo da página (outra aba, fechar): grava o rascunho e manda para a nuvem já. */
export function guardarJa(): void {
  if (!ligado || !editor) return;
  if (nucleo) {
    void nucleo.nucleo.descarregar();
    clearTimeout(tempoIndice);
    if (mundoAberto && editor.sujo()) nucleo.nucleo.tocar(mundoAberto, editor.nome());
    return;
  }
  clearTimeout(tempoRascunho);
  void guardarRascunho();
  if (comNuvem && editor.sujo()) void salvarNaNuvem(true);
}

/** Há algo que ainda não chegou à nuvem (o navegador pergunta antes de fechar). */
export const temPendencia = (): boolean => Boolean(editor?.sujo() || salvando);

/** O mundo vai para a nuvem sozinho (entrou com a conta; no núcleo, sempre). */
export const temNuvem = (): boolean => comNuvem || nucleo !== null;

/**
 * Antes de trocar o mundo aberto (novo, importar, abrir outro): com a nuvem, manda o atual para lá e
 * espera; só pergunta se não deu (ou se não há nuvem e há mudanças). Devolve se pode trocar. No núcleo, o mundo
 * já está guardado neste aparelho: só grava o que esperava.
 */
export async function guardarAntesDeTrocar(): Promise<boolean> {
  if (nucleo) {
    await nucleo.nucleo.descarregar();
    if (mundoAberto && editor) nucleo.nucleo.tocar(mundoAberto, editor.nome());
    return true;
  }
  if (!editor?.sujo()) return true;
  if (comNuvem) await salvarNaNuvem(true);
  return !editor.sujo() || confirm(t('doc.confirmDiscard'));
}

async function guardarRascunho(): Promise<void> {
  if (!ligado || !editor) return;
  await gravarRascunho(dono, { bytes: editor.bytesRapido(), nuvemId, sujo: editor.sujo(), quando: Date.now() });
}

// ---------- a nuvem ----------

const ERROS_NUVEM: Readonly<Record<string, string>> = {
  rede: 'cloud.error.rede',
  grande: 'cloud.error.grande',
  cota: 'cloud.error.cota',
  tipo: 'cloud.error.tipo',
  login: 'cloud.error.login',
};
const erroNuvem = (codigo: string) => t(ERROS_NUVEM[codigo] ?? 'cloud.error.server');

/** Esquece o documento da nuvem (mundo novo ou importado de arquivo: o próximo Salvar cria outro). */
export function esquecerNuvem(): void {
  nuvemId = null;
}

/**
 * Grava o mundo aberto na nuvem. `auto` = o salvamento automático (sem aviso na tela, só a linha da
 * nuvem no painel; se falhar, tenta de novo daqui a pouco). Sem `auto` = o botão Salvar ou Ctrl+S.
 */
export async function salvarNaNuvem(auto = false): Promise<void> {
  const e = editor;
  if (!e) return;
  if (nucleo) {
    const v = versao;
    await nucleo.nucleo.descarregar();
    if (mundoAberto) nucleo.nucleo.tocar(mundoAberto, e.nome());
    if (versao === v) e.marcarSalvo();
    if (!auto) e.aviso(t('cloud.core.saved'));
    mostrarEstado();
    return;
  }
  if (!ponte.oferece('documentos')) {
    if (!auto && ponte.contaAtual().carregando === false) abrirMeusMundos();
    return;
  }
  if (salvando) {
    await salvando;
    if (auto && !e.sujo()) return;
  }
  clearTimeout(tempoNuvem);
  const v = versao;
  e.estadoNuvem(t('cloud.auto.saving'));
  let deuCerto = false;
  salvando = (async () => {
    let r = await ponte.salvarDocumento('maker', e.nome(), await e.bytes(), nuvemId ?? undefined);
    if (!r.ok && r.erro === 'documento') {
      // apagado em outro aparelho: salva como novo
      nuvemId = null;
      r = await ponte.salvarDocumento('maker', e.nome(), await e.bytes());
    }
    if (!r.ok) {
      e.estadoNuvem(t('cloud.auto.error'));
      if (!auto) e.aviso(erroNuvem(r.erro));
      return;
    }
    deuCerto = true;
    nuvemId = r.documento.id;
    if (versao === v) e.marcarSalvo();
    e.estadoNuvem(t('cloud.auto.saved', { time: new Date().toLocaleTimeString(getLocale(), { hour: '2-digit', minute: '2-digit' }) }));
    if (!auto) e.aviso(t('cloud.saved', { name: r.documento.nome }));
  })();
  try {
    await salvando;
  } finally {
    salvando = null;
  }
  void guardarRascunho();
  // mudou enquanto enviava (ou falhou): manda de novo daqui a pouco
  if (comNuvem && e.sujo()) tempoNuvem = window.setTimeout(() => void salvarNaNuvem(true), deuCerto ? ESPERA_NUVEM : ESPERA_ERRO);
}

/** Meus mundos: a lista da nuvem, para abrir ou apagar. */
export function abrirMeusMundos(): void {
  const lugar = document.getElementById('janelas')!;
  const fechar = () => render(null, lugar);
  render(nucleo ? <MundosDoNucleo fechar={fechar} /> : ponte.oferece('documentos') ? <MeusMundos fechar={fechar} /> : <FaltamAsChaves fechar={fechar} />, lugar);
}

// ---------- AP-6: apagar, a lixeira e os conflitos (as telas são as comuns, `Ciclo.tsx` do `@ekfrase/interface`) ----------

/** Os mundos na lixeira ou com uma pergunta, montados: de novo cada vez que a lixeira da pessoa muda. */
function useCiclosDosMundos(n: MakerNoNucleo) {
  const [vez, setVez] = useState(0);
  useEffect(() => {
    let vivo = true;
    let montando = false;
    let deNovo = false;
    const montar = async () => {
      deNovo = true;
      if (montando) return;
      montando = true;
      while (deNovo && vivo) {
        deNovo = false;
        await n.montarPendentes().catch(() => undefined);
      }
      montando = false;
      if (vivo) setVez((x) => x + 1);
    };
    void montar();
    const parar = n.indiceDoCiclo.aoMudar(() => void montar());
    return () => {
      vivo = false;
      parar();
    };
  }, [n]);
  return useMemo(() => n.ciclosParaAsTelas(), [n, vez]);
}

/** O aviso no alto do editor quando um mundo apagado espera uma resposta desta pessoa. */
function AvisoDeConflitos() {
  const n = nucleo!.nucleo;
  const ciclos = useCiclosDosMundos(n);
  const [, setV] = useState(0);
  useEffect(() => tr.aoTrocar(() => setV((x) => x + 1)), []);
  return <FaixaDeConflitos t={tn} idioma={tr.idioma()} ciclos={ciclos} indice={n.indiceDoCiclo} eu={n.pessoa} nomes={{ pessoas: n.nomesDasPessoas() }} />;
}

/** A lixeira, dentro de "Meus mundos". */
function LixeiraDosMundos({ voltar, fechar }: { voltar: () => void; fechar: () => void }) {
  const n = nucleo!.nucleo;
  const ciclos = useCiclosDosMundos(n);
  return (
    <Janela titulo={tn('nucleo.ciclo.lixeira.titulo')} t={tn} fechar={fechar}>
      <Lixeira t={tn} idioma={tr.idioma()} ciclos={ciclos} indice={n.indiceDoCiclo} />
      <div class="ekf-linha">
        <button type="button" class="ekf-botao" onClick={voltar}>
          {t('cloud.core.back')}
        </button>
      </div>
    </Janela>
  );
}

/** Tira um mundo da lista (o próprio vai para a lixeira) e, se era o da tela, abre outro. */
async function apagarDaqui(f: () => Promise<void>): Promise<void> {
  apagandoAqui = true;
  try {
    await f();
  } finally {
    apagandoAqui = false;
    await trocarSeAcabou(false);
  }
}

/** A pergunta antes de apagar um mundo da própria pessoa. */
function ApagarMundo({ mundo, fechar }: { mundo: MundoNoIndice; fechar: () => void }) {
  const ciclo = useMemo(() => {
    const c = nucleo!.nucleo.paraApagar(mundo.id);
    return { escritores: () => c.escritores(), apagarEspaco: (nome: string) => apagarDaqui(() => c.apagarEspaco(nome)) };
  }, [mundo.id]);
  return <ApagarEspaco t={tn} ciclo={ciclo} app="maker" nome={mundo.nome || t('doc.untitled')} fechar={fechar} />;
}

/** Meus mundos, no núcleo: a lista do índice (a mesma em todos os aparelhos da pessoa), para abrir ou apagar, e a lixeira. */
function MundosDoNucleo({ fechar }: { fechar: () => void }) {
  const n = nucleo!.nucleo;
  const [lista, setLista] = useState<MundoNoIndice[]>(n.mundos());
  const [naLixeira, setNaLixeira] = useState(false);
  const [apagando, setApagando] = useState<MundoNoIndice | null>(null);
  const [, setV] = useState(0);
  useEffect(() => onLocaleChange(() => setV((x) => x + 1)), []);
  useEffect(() => n.aoMudarIndice(() => setLista(n.mundos())), []);
  const abrir = async (w: MundoNoIndice) => {
    if (w.id === mundoAberto) return fechar();
    await guardarAntesDeTrocar();
    if (await abrirNoEditor(w.id)) fechar();
  };
  const apagar = async (w: MundoNoIndice) => {
    if (w.dono === n.pessoa) return setApagando(w);
    if (!confirm(t('share.confirmLeave', { name: w.nome || t('doc.untitled') }))) return;
    await apagarDaqui(() => n.apagarMundo(w.id)).catch((x) => editor?.erro(x));
    setLista(n.mundos());
  };
  if (apagando) return <ApagarMundo key="apagar" mundo={apagando} fechar={() => (setApagando(null), setLista(n.mundos()))} />;
  if (naLixeira) return <LixeiraDosMundos key="lixeira" voltar={() => setNaLixeira(false)} fechar={fechar} />;
  return (
    <Janela key="lista" titulo={t('cloud.title')} t={tn} fechar={fechar}>
      {lista.length === 0 && <p>{t('cloud.core.empty')}</p>}
      {lista.length > 0 && (
        <ul class="mundos">
          {lista.map((w) => (
            <li key={w.id} class={w.id === mundoAberto ? 'aberto' : ''}>
              <div>
                <strong>{w.nome || t('doc.untitled')}</strong>
                {w.dono !== n.pessoa && <small>{t('share.from', { owner: w.donoNome || t('share.someone') })}</small>}
                <small>{w.id === mundoAberto ? t('cloud.core.open') : t('cloud.core.changed', { date: new Date(w.mudou).toLocaleString(getLocale()) })}</small>
              </div>
              <div class="ekf-linha">
                <button type="button" class="ekf-botao principal" onClick={() => void abrir(w)}>
                  {t('cloud.open')}
                </button>
                <button type="button" class="ekf-botao" onClick={() => void apagar(w)}>
                  {w.dono === n.pessoa ? t('cloud.delete') : t('share.leave')}
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}
      <div class="ekf-linha">
        <button type="button" class="ekf-botao" data-lixeira onClick={() => setNaLixeira(true)}>
          {tn('nucleo.ciclo.lixeira.titulo')}
        </button>
      </div>
    </Janela>
  );
}

const tamanho = (b: number) => `${formatNumber(b / 1024 / 1024, { maximumFractionDigits: b < 1024 * 1024 ? 2 : 1 })} MB`;

/**
 * Num servidor sem a nuvem antiga, os mundos só vão e vêm com as chaves da conta neste aparelho: a janela as pede. Abertas, a
 * página recomeça já no núcleo, e o rascunho daqui vira um mundo.
 */
function FaltamAsChaves({ fechar }: { fechar: () => void }) {
  useEffect(
    () =>
      chaves.aoMudarChaves(() => {
        if (chaves.chavesAqui() === 'aberto') void guardarRascunho().then(() => location.reload());
      }),
    [],
  );
  return (
    <Janela titulo={t('cloud.title')} t={tn} fechar={fechar}>
      <ChavesNesteAparelho t={tn} idioma={tr.idioma()} />
    </Janela>
  );
}

function MeusMundos({ fechar }: { fechar: () => void }) {
  const [lista, setLista] = useState<{ documentos: Documento[]; usado: number; cota: number } | null>(null);
  const [erro, setErro] = useState('');
  const [, setV] = useState(0);
  useEffect(() => onLocaleChange(() => setV((n) => n + 1)), []);
  const carregar = async () => {
    const r = await ponte.listarDocumentos('maker');
    if (r.ok) setLista({ documentos: r.documentos, usado: r.usado, cota: r.cota });
    else setErro(erroNuvem(r.erro));
  };
  useEffect(() => void carregar(), []);

  const abrir = async (d: Documento) => {
    if (!(await guardarAntesDeTrocar())) return;
    const bytes = await ponte.abrirDocumento(d.id);
    if (!bytes) return setErro(erroNuvem('rede'));
    try {
      editor?.abrir(bytes);
      nuvemId = d.id;
      void guardarRascunho();
      fechar();
    } catch (e) {
      editor?.erro(e);
    }
  };
  const apagar = async (d: Documento) => {
    if (!confirm(t('cloud.confirmDelete', { name: d.nome }))) return;
    const r = await ponte.apagarDocumento(d.id);
    if (!r.ok) return setErro(erroNuvem(r.erro));
    if (nuvemId === d.id) nuvemId = null;
    void carregar();
  };

  return (
    <Janela titulo={t('cloud.title')} t={tn} fechar={fechar}>
      {!lista && !erro && <p class="ekf-dica">{t('cloud.loading')}</p>}
      {erro && (
        <p class="ekf-erro" role="alert">
          {erro}
        </p>
      )}
      {lista && lista.documentos.length === 0 && <p>{t('cloud.empty')}</p>}
      {lista && lista.documentos.length > 0 && (
        <ul class="mundos">
          {lista.documentos.map((d) => (
            <li key={d.id} class={d.id === nuvemId ? 'aberto' : ''}>
              <div>
                <strong>{d.nome}</strong>
                <small>
                  {t('cloud.updated', { date: new Date(d.atualizado_em.replace(' ', 'T')).toLocaleString(getLocale()) })} · {tamanho(d.tamanho)}
                </small>
              </div>
              <div class="ekf-linha">
                <button type="button" class="ekf-botao principal" onClick={() => void abrir(d)}>
                  {t('cloud.open')}
                </button>
                <button type="button" class="ekf-botao" onClick={() => void apagar(d)}>
                  {t('cloud.delete')}
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}
      {lista && <p class="ekf-dica">{t('cloud.usage', { used: tamanho(lista.usado), quota: tamanho(lista.cota) })}</p>}
    </Janela>
  );
}
