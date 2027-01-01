// SPDX-License-Identifier: MPL-2.0

/**
 * O PRELOAD dos apps no Motor (X12-2, X12-3 e X12-4). A página roda isolada (`contextIsolation`, `sandbox`).
 *
 * - Em todo app, um aviso só, sem nada para a página: quando ela desenha alguma coisa (o `#app` com conteúdo, ou outro
 *   elemento visível no `body`), o preload diz ao processo principal que abriu (`motor:abriu`). É por ele que a vigia
 *   confirma uma versão nova; a que não desenha volta à anterior (X12-4).
 * - Em todo app (M1), `window.ekfraseMidia`: os arquivos da sincronia numa mídia USB (`ponte-dos-textos.ts` da casca).
 * - No castelo (`app://castelo/`), a casa do Motor, também `window.ekfraseMotor`: a lista dos apps, abrir um app
 *   instalado, instalar um da pasta de pacotes, as atualizações (o estado, procurar, atualizar um app, o modo) e o aviso
 *   de que algo mudou. O processo principal confere de novo quem pede (`doCastelo` no `main.ts`): esta conferência aqui só
 *   evita pôr a ponte onde ela não serve.
 * - Em todo app (D2), `window.ekfraseDesktop`: as versões (do Desktop e do app, que o processo principal passa nos
 *   argumentos da janela), pedir as atualizações (o menu do Desktop; a janela do castelo vem com o painel) e receber um
 *   `.ekfr` entregue a este app. Com a janela já aberta, a entrega chega como um aviso, e o preload leva a página a
 *   `/<app>/app/abrir/<chave>` sem recarregar (o `popstate` que os roteadores dos apps ouvem). Desde a X13-5, também o
 *   `abrirFio`: o ao vivo com o servidor do Desktop, que o processo principal abre e leva sem ler (`fio.ts`).
 * - A troca por uma mídia com todos os apps (M1d; `troca-de-todos.ts`): só o castelo pede (`ekfraseMotor.trocarTodos`), e cada app
 *   atende o pedido que é para ele e conta como foi (`ekfraseDesktop.aoPedirTroca`, `contarTroca`).
 * - No Writer (`app://writer/`, X12-5), `window.ekfraseCasca`: a mesma `PonteCasca` da casca de antes (a pasta, a senha,
 *   os textos cifrados, o espelho), com `motor: true`. Os canais são conferidos de novo no `writer.ts` (`daPagina`).
 */
import { contextBridge, ipcRenderer } from 'electron';
import { montarPonte, segurarArrastar, type Transporte } from '../../writer-os/casca/src/writer/ponte-comum.ts';
import { montarPonteDosTextos } from '../../writer-os/casca/src/motor/ponte-dos-textos.ts';
import { CANAIS, CANAIS_BIBLIOTECA, CHAVE_DA_ENTREGA, ehDoCastelo } from './castelo.ts';

const NAO_CONTA = new Set(['SCRIPT', 'NOSCRIPT', 'TEMPLATE', 'STYLE', 'LINK', 'META']);
/** A página já desenhou alguma coisa? */
function desenhou(): boolean {
  const b = document.body;
  return !!b && [...b.children].some((e) => !NAO_CONTA.has(e.tagName) && (e.id !== 'app' || e.childElementCount > 0));
}
addEventListener(
  'DOMContentLoaded',
  () => {
    const avisar = () => ipcRenderer.send(CANAIS.abriu);
    if (desenhou()) return avisar();
    const obs = new MutationObserver(() => {
      if (!desenhou()) return;
      obs.disconnect();
      avisar();
    });
    obs.observe(document.documentElement, { childList: true, subtree: true });
  },
  { once: true },
);

/** Um argumento `--<nome>=<valor>` da janela (o processo principal põe; vazio se não veio). */
const argumento = (nome: string): string => (process.argv.find((a) => a.startsWith(`--${nome}=`)) ?? '').slice(nome.length + 3);

/** Os fios do ao vivo desta página (X13-5). O número é sorteado: um aviso atrasado da página de antes não acha dono aqui. */
const fios = new Map<number, (tipo: unknown, a: unknown, b: unknown) => void>();

/** Um WebSocket até o servidor da conta ou o da rede (`qual`), que o processo principal abre e leva sem ler. */
function abrirFio(o: { aoAbrir: () => void; aoChegar: (b: Uint8Array) => void; aoFechar: (codigo: number) => void }, qual?: unknown): object {
  const n = crypto.getRandomValues(new Uint32Array(1))[0]!;
  let mandados = 0;
  // o que o processo principal já recebeu, e quanto disso ainda não saiu do computador
  let recebidos = 0;
  let parados = 0;
  fios.set(n, (tipo, a, b) => {
    if (tipo === 'abriu') o.aoAbrir();
    else if (tipo === 'chegou') o.aoChegar(a as Uint8Array);
    else if (tipo === 'saindo') {
      recebidos = Number(a);
      parados = Number(b);
    } else if (tipo === 'fechou') {
      fios.delete(n);
      o.aoFechar(Number(a));
    }
  });
  ipcRenderer.send(CANAIS.fio, n, 'abrir', typeof qual === 'string' ? qual : undefined);
  return {
    mandar: (bytes: Uint8Array): void => {
      if (!fios.has(n)) return;
      mandados += bytes.length;
      ipcRenderer.send(CANAIS.fio, n, 'mandar', bytes);
    },
    esperando: (): number => (fios.has(n) ? mandados - recebidos + parados : 0),
    fechar: (codigo: number): void => ipcRenderer.send(CANAIS.fio, n, 'fechar', codigo),
  };
}

if (location.protocol === 'app:') {
  ipcRenderer.on(CANAIS.avisoDoFio, (_e, n: unknown, tipo: unknown, a: unknown, b: unknown) => fios.get(n as number)?.(tipo, a, b));
  contextBridge.exposeInMainWorld(
    'ekfraseDesktop',
    Object.freeze({
      versao: argumento('ekfrase-desktop'),
      app: argumento('ekfrase-app'),
      versaoDoApp: argumento('ekfrase-app-versao'),
      atualizacoes: (): Promise<unknown> => ipcRenderer.invoke(CANAIS.pedirAtualizacoes),
      apps: (): Promise<unknown> => ipcRenderer.invoke(CANAIS.pedirAtualizacoes, 'apps'),
      receber: (chave: unknown): Promise<unknown> => ipcRenderer.invoke(CANAIS.receber, String(chave)),
      // D5: o servidor do Desktop inteiro, e o e-mail para preencher nos outros apps
      servidor: (): Promise<unknown> => ipcRenderer.invoke(CANAIS.servidor),
      conferirServidor: (endereco: unknown): Promise<unknown> => ipcRenderer.invoke(CANAIS.conferirServidor, String(endereco)),
      usarServidor: (base: unknown): Promise<unknown> => ipcRenderer.invoke(CANAIS.usarServidor, base === null ? null : String(base)),
      lembrarEmail: (email: unknown): Promise<unknown> => ipcRenderer.invoke(CANAIS.lembrarEmail, email === null ? null : String(email)),
      abrirFio,
      // X13-8: o servidor da rede, ao lado do da conta
      servidorDaRede: (): Promise<unknown> => ipcRenderer.invoke(CANAIS.servidorDaRede),
      conferirRede: (endereco: unknown): Promise<unknown> => ipcRenderer.invoke(CANAIS.conferirRede, String(endereco)),
      usarRede: (no: unknown): Promise<unknown> => ipcRenderer.invoke(CANAIS.usarRede, no === null ? null : String(no)),
      // M1d: a troca por uma mídia que o castelo pediu para todos os apps
      escondida: ipcRenderer.sendSync(CANAIS.escondida) === true,
      aoPedirTroca: (f: unknown): void => {
        if (typeof f !== 'function') return;
        ipcRenderer.removeAllListeners(CANAIS.pedirTroca);
        ipcRenderer.on(CANAIS.pedirTroca, (_e, p: unknown) => void (f as (p: unknown) => void)(p));
        ipcRenderer.send(CANAIS.ouvindoTroca);
      },
      contarTroca: (r: unknown): void => ipcRenderer.send(CANAIS.contarTroca, r),
      haAtualizacao: (): Promise<unknown> => ipcRenderer.invoke(CANAIS.haAtualizacao),
      aoMudarAtualizacao: (f: unknown): (() => void) => {
        if (typeof f !== 'function') return () => undefined;
        const ouvir = () => void (f as () => void)();
        ipcRenderer.on(CANAIS.avisoAtualizacao, ouvir);
        return () => void ipcRenderer.removeListener(CANAIS.avisoAtualizacao, ouvir);
      },
    }),
  );
  // M1: os textos por uma mídia USB (a pasta dela; a página é que cifra e confere)
  contextBridge.exposeInMainWorld(
    'ekfraseMidia',
    montarPonteDosTextos(
      (canal, ...a) => ipcRenderer.invoke(canal, ...a),
      (canal, f) => void ipcRenderer.on(canal, (_e, ...a: unknown[]) => f(...a)),
    ),
  );
  ipcRenderer.on(CANAIS.entrega, (_e, chave: unknown) => {
    if (typeof chave !== 'string' || !CHAVE_DA_ENTREGA.test(chave)) return;
    const base = location.host === 'castelo' ? '/' : `/${location.host}/`;
    history.pushState(null, '', `${base}app/abrir/${chave}`);
    dispatchEvent(new PopStateEvent('popstate'));
  });
}

if (ehDoCastelo(location.href)) {
  contextBridge.exposeInMainWorld(
    'ekfraseMotor',
    Object.freeze({
      apps: (): Promise<unknown> => ipcRenderer.invoke(CANAIS.apps),
      abrir: (id: unknown, caminho?: unknown): Promise<unknown> => ipcRenderer.invoke(CANAIS.abrir, String(id), typeof caminho === 'string' ? caminho : undefined),
      instalar: (id: unknown): Promise<unknown> => ipcRenderer.invoke(CANAIS.instalar, String(id)),
      // D2b: guardar os dados é o padrão; só um `false` de verdade apaga
      desinstalar: (id: unknown, guardar: unknown): Promise<unknown> => ipcRenderer.invoke(CANAIS.desinstalar, String(id), guardar !== false),
      atualizacoes: (): Promise<unknown> => ipcRenderer.invoke(CANAIS.atualizacoes),
      procurar: (): Promise<unknown> => ipcRenderer.invoke(CANAIS.procurar),
      atualizar: (id: unknown): Promise<unknown> => ipcRenderer.invoke(CANAIS.atualizar, String(id)),
      atualizarPrograma: (): Promise<unknown> => ipcRenderer.invoke(CANAIS.atualizarPrograma),
      reiniciarPrograma: (): Promise<unknown> => ipcRenderer.invoke(CANAIS.reiniciarPrograma),
      usarModo: (m: unknown): Promise<unknown> => ipcRenderer.invoke(CANAIS.modo, String(m)),
      abrirArquivo: (): Promise<unknown> => ipcRenderer.invoke(CANAIS.abrirArquivo),
      recadoDoArquivo: (): Promise<unknown> => ipcRenderer.invoke(CANAIS.recadoDoArquivo),
      aoRecado: (f: unknown): (() => void) => {
        if (typeof f !== 'function') return () => undefined;
        const ouvir = () => void (f as () => void)();
        ipcRenderer.on(CANAIS.haRecado, ouvir);
        return () => void ipcRenderer.removeListener(CANAIS.haRecado, ouvir);
      },
      aoMostrarAtualizacoes: (f: unknown): (() => void) => {
        if (typeof f !== 'function') return () => undefined;
        // a parte que abrir (D2b): `apps` ou, sem nada, as atualizações
        const ouvir = (_e: unknown, parte: unknown) => void (f as (p: string) => void)(parte === 'apps' ? 'apps' : 'atualizacoes');
        ipcRenderer.on(CANAIS.mostrarAtualizacoes, ouvir);
        return () => void ipcRenderer.removeListener(CANAIS.mostrarAtualizacoes, ouvir);
      },
      // D5: a barra de instalar, atualizar e desinstalar
      aoAndar: (f: unknown): (() => void) => {
        if (typeof f !== 'function') return () => undefined;
        const ouvir = (_e: unknown, a: unknown) => void (f as (a: unknown) => void)(a);
        ipcRenderer.on(CANAIS.andamento, ouvir);
        return () => void ipcRenderer.removeListener(CANAIS.andamento, ouvir);
      },
      // as atualizações do Writer OS numa mídia USB
      midias: (reler: unknown): Promise<unknown> => ipcRenderer.invoke(CANAIS.midias, reler === true),
      opcoesDaMidia: (): Promise<unknown> => ipcRenderer.invoke(CANAIS.opcoesDaMidia),
      escolherMidia: (id: unknown, itens: unknown): Promise<unknown> => ipcRenderer.invoke(CANAIS.escolherMidia, String(id), Array.isArray(itens) ? itens.map(String) : undefined),
      largarMidia: (id: unknown): Promise<unknown> => ipcRenderer.invoke(CANAIS.largarMidia, String(id)),
      aoMudarMidias: (f: unknown): (() => void) => {
        if (typeof f !== 'function') return () => undefined;
        const ouvir = (_e: unknown, m: unknown) => void (f as (m: unknown) => void)(m);
        ipcRenderer.on(CANAIS.midiasMudaram, ouvir);
        return () => void ipcRenderer.removeListener(CANAIS.midiasMudaram, ouvir);
      },
      // M1d: sincronizar todos os apps por uma mídia
      trocarTodos: (id: unknown, modo: unknown): Promise<unknown> => ipcRenderer.invoke(CANAIS.trocarTodos, String(id), String(modo)),
      trocarWriter: (id: unknown, senha: unknown): Promise<unknown> => ipcRenderer.invoke(CANAIS.trocarWriter, String(id), String(senha)),
      pararTroca: (id: unknown): Promise<unknown> => ipcRenderer.invoke(CANAIS.pararTroca, String(id)),
      trocaDeTodos: (): Promise<unknown> => ipcRenderer.invoke(CANAIS.trocaDeTodos),
      aoMudarTrocaDeTodos: (f: unknown): (() => void) => {
        if (typeof f !== 'function') return () => undefined;
        const ouvir = (_e: unknown, x: unknown) => void (f as (x: unknown) => void)(x);
        ipcRenderer.on(CANAIS.trocaMudou, ouvir);
        return () => void ipcRenderer.removeListener(CANAIS.trocaMudou, ouvir);
      },
      gravador: (): Promise<unknown> => ipcRenderer.invoke(CANAIS.gravador),
      aoMudar: (f: unknown): (() => void) => {
        if (typeof f !== 'function') return () => undefined;
        const ouvir = () => void (f as () => void)();
        ipcRenderer.on(CANAIS.mudou, ouvir);
        return () => void ipcRenderer.removeListener(CANAIS.mudou, ouvir);
      },
    }),
  );
}

if (location.protocol === 'app:' && location.host === 'writer' && process.argv.includes('--ekfrase-motor=1')) {
  const transporte: Transporte = {
    pedir: (canal, ...a) => ipcRenderer.invoke(canal, ...a),
    sincrono: (canal, ...a) => ipcRenderer.sendSync(canal, ...a),
    avisar: (canal, ...a) => ipcRenderer.send(canal, ...a),
    ouvir: (canal, f) => void ipcRenderer.on(canal, (_e, ...a: unknown[]) => f(...a)),
  };
  contextBridge.exposeInMainWorld(
    'ekfraseCasca',
    montarPonte(transporte, {
      versao: (process.argv.find((a) => a.startsWith('--ekfrase-versao=')) ?? '').slice('--ekfrase-versao='.length),
      plataforma: process.platform,
      os: false,
      atualizacoes: false,
      motor: true,
    }),
  );
  segurarArrastar();
}

if (location.protocol === 'app:' && location.host === 'biblioteca') {
  contextBridge.exposeInMainWorld(
    'ekfraseBibliotecaDesktop',
    Object.freeze({
      transporte: 'nuvem',
      estadoLocal: (): Promise<unknown> => ipcRenderer.invoke(CANAIS_BIBLIOTECA.estado),
      sincronizarCatalogo: (): Promise<unknown> => ipcRenderer.invoke(CANAIS_BIBLIOTECA.sincronizar),
      escolherPasta: (): Promise<unknown> => ipcRenderer.invoke(CANAIS_BIBLIOTECA.escolherPasta),
      baixarLivros: (ids: unknown, modo?: unknown, selecao?: unknown): Promise<unknown> =>
        ipcRenderer.invoke(
          CANAIS_BIBLIOTECA.baixar,
          Array.isArray(ids) ? ids.map(String) : [],
          modo === 'manter-antiga' ? 'manter-antiga' : 'substituir',
          selecao && typeof selecao === 'object' && !Array.isArray(selecao) ? selecao : undefined,
        ),
      excluirArquivos: (livroId: unknown, selecao: unknown): Promise<unknown> =>
        ipcRenderer.invoke(
          CANAIS_BIBLIOTECA.excluirArquivos,
          typeof livroId === 'string' ? livroId : '',
          selecao && typeof selecao === 'object' && !Array.isArray(selecao) ? selecao : undefined,
        ),
      abrirPasta: (livroId?: unknown): Promise<unknown> =>
        ipcRenderer.invoke(CANAIS_BIBLIOTECA.abrirPasta, typeof livroId === 'string' ? livroId : undefined),
      abrirArquivo: (livroId: unknown, formato: unknown): Promise<unknown> =>
        ipcRenderer.invoke(CANAIS_BIBLIOTECA.abrirArquivo, String(livroId), String(formato)),
      aoAndar: (f: unknown): (() => void) => {
        if (typeof f !== 'function') return () => undefined;
        const ouvir = (_e: unknown, a: unknown) => void (f as (a: unknown) => void)(a);
        ipcRenderer.on(CANAIS_BIBLIOTECA.andamento, ouvir);
        return () => void ipcRenderer.removeListener(CANAIS_BIBLIOTECA.andamento, ouvir);
      },
    }),
  );
}
