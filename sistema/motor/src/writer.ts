// SPDX-License-Identifier: MPL-2.0

/**
 * O WRITER NO MOTOR (X12-5; docs/ARQUITETURA.md §11.8): o primeiro app com processo principal próprio. É a mesma parte do
 * Writer que a casca (`sistema/writer-os/casca/src/writer/`) tinha, usada como está: a pasta dos textos, a senha, o SQLite
 * cifrado, o espelho `.md` (`DadosDoWriter`), os canais da página (`criarCanais`) e a rede para o servidor escolhido
 * (`Rede`, com os cookies da conta no cofre da pasta). O que fica de fora é do Writer OS e da casca sozinha: o sistema,
 * o portal cativo, a VPN e as atualizações do instalador (no Motor, o Writer se atualiza como os outros apps, pelo pacote).
 *
 * - A página do Writer é a do pacote instalado, em `app://writer/writer/`, na sessão `persist:app-writer` do Motor; os
 *   pedidos dela ao `/api/` vêm para cá (`api`) e saem pela sessão da rede, só para a API do servidor escolhido (D5: o
 *   servidor é um só para o Desktop inteiro, `servidor.ts`; trocar aqui troca em todos os apps).
 * - Os canais só aceitam a janela do Writer, o quadro principal, numa página `app://writer/` (`daPagina`).
 * - A pasta: na primeira vez, a da casca (`writer-herdar.ts`); a marca de pasta em uso (`tomarPasta`, nos `DadosDoWriter`)
 *   não deixa a casca e o Motor abrirem a mesma pasta juntos.
 * - Fechar a janela: a página grava o que falta (`casca:fechar` → `casca:pode-fechar`, ou 8 s) e os textos trancam; o
 *   Motor continua (o castelo pode estar aberto) e a janela pode abrir de novo.
 *
 * Variáveis (só fora do instalador): `EKFRASE_MOTOR_WRITER_DOCUMENTOS` (a pasta sugerida), `EKFRASE_MOTOR_WRITER_PASTA`
 * ("Escolher outra pasta…" devolve esta), `EKFRASE_MOTOR_CASCA` (a
 * pasta de usuário da casca de onde herdar, no lugar de `<appData>/Ekfrase Writer`).
 */
import { app, dialog, ipcMain, session, type BrowserWindow, type IpcMainEvent, type IpcMainInvokeEvent } from 'electron';
import type { Mudanca } from '@ekfrase/writer-nucleo';
import { cookiesParaGuardar } from '../../writer-os/casca/src/motor/cookies.ts';
import type { Cofre } from '../../writer-os/casca/src/motor/cofre.ts';
import { anotar, ehDoApp } from '../../writer-os/casca/src/motor/janela.ts';
import { origemDe, Rede } from '../../writer-os/casca/src/motor/rede.ts';
import { chamarCanal, criarCanais } from '../../writer-os/casca/src/writer/canais.ts';
import { DadosDoWriter } from '../../writer-os/casca/src/writer/dados.ts';
import { ESQUEMA } from './enderecos.ts';
import type { RedeDosApps } from './rede-dos-apps.ts';
import { destinoPermitido, respostaDaApi, type ServidorDoDesktop } from './servidor.ts';
import type { WriterNaTroca } from './troca-de-todos.ts';
import { lembradoDoMotor } from './writer-herdar.ts';

export const WRITER = 'writer';
/** O nome do Motor na marca de pasta em uso (a casca diz `Ekfrase Writer`). */
const PROGRAMA = 'Ekfrase';

export interface OpcoesDoWriter {
  userData: string;
  documentos: string;
  /** O binário do SQLite cifrado (`nativo/better_sqlite3.node`). */
  nativo: string;
  /** As variáveis de ambiente que valem (fora do instalador). */
  env: (nome: string) => string | undefined;
  /** A janela do Writer de agora (o Motor tem uma por app). */
  janela: () => BrowserWindow | null;
  /** D5: o servidor do Desktop inteiro, quem confere um endereço novo e quem troca em todos os apps. */
  servidor: ServidorDoDesktop;
  redes: RedeDosApps;
  trocarServidor: (base: string) => Promise<boolean>;
}

export interface WriterNoMotor {
  readonly dados: DadosDoWriter;
  readonly rede: Rede;
  /** Um pedido da página a `app://writer/api/…` (o `caminho` é o que vem depois de `/api/`, com a busca). */
  api(pedido: Request, caminho: string): Promise<Response>;
  /** D5: o servidor do Desktop mudou: os cookies do de antes vão ao cofre, e a rede passa ao novo. */
  mudarServidor(): Promise<void>;
  /** Os argumentos da janela (vão ao `process.argv` do preload). */
  argumentos(versao: string): string[];
  /** A janela nova do Writer: fechar passa pela página e tranca os textos. */
  ligarJanela(janela: BrowserWindow): void;
  /** Tranca os textos (o Motor vai sair). */
  fechar(): Promise<void>;
  /** M1d: a pasta e a senha, para o Desktop sincronizar o Writer sem a janela dele. */
  readonly naTroca: WriterNaTroca;
}

export function ligarWriter(o: OpcoesDoWriter): WriterNoMotor {
  const lembrado = lembradoDoMotor(o.userData);
  const padrao = o.servidor.padrao;
  // a sessão da rede: só na memória (os cookies da conta moram no cofre da pasta, cifrados)
  const sessaoRede = session.fromPartition('ekfrase-rede-writer');
  let dadosRef: DadosDoWriter | null = null;
  let relogioCookies: ReturnType<typeof setTimeout> | null = null;
  const cancelarCookies = (): void => {
    if (relogioCookies !== null) clearTimeout(relogioCookies);
    relogioCookies = null;
  };
  const rede = new Rede({
    sessao: sessaoRede,
    base: o.servidor.base,
    aoBloquear: (url, onde) => anotar({ tipo: onde === 'pagina' ? 'rede-pagina' : 'rede', alvo: url }),
    aoMudarCookie: () => {
      cancelarCookies();
      relogioCookies = setTimeout(() => {
        relogioCookies = null;
        void guardarCookies(dadosRef?.cofreAberto ?? null);
      }, 300);
    },
  });
  const guardarCookies = async (cofre: Cofre | null): Promise<void> => {
    cancelarCookies();
    if (!cofre?.aberto) return;
    const origem = origemDe(rede.servidor);
    if (!origem) return;
    const lista = await rede.exportarCookies().catch(() => null);
    if (!lista) return;
    try {
      const novo = cookiesParaGuardar(cofre.segredo('cookies'), origem, lista);
      if (novo !== null) cofre.porSegredo('cookies', novo);
    } catch {
      // o cofre fechou no meio
    }
  };
  const trocarCookies = async (cofre: Cofre | null): Promise<void> => {
    await rede.trocarCookies(cofre?.aberto ? cofre.segredo('cookies') : null).catch(() => 0);
  };

  const dados = new DadosDoWriter({
    lembrado,
    sugerida: o.env('EKFRASE_MOTOR_WRITER_DOCUMENTOS') ?? o.documentos,
    nativo: o.nativo,
    servidor: () => ({ base: rede.servidor, padrao: rede.servidor === padrao }),
    aoMudar: (alca: string, m: Mudanca) => enviar('armazem:mudou', alca, m),
    programa: PROGRAMA,
    aoAbrirCofre: (cofre) => trocarCookies(cofre),
    antesDeTrancarCofre: (cofre) => guardarCookies(cofre),
    depoisDeTrancarCofre: async () => {
      await rede.limparCookies().catch(() => undefined);
    },
  });
  dadosRef = dados;

  function enviar(canal: string, ...a: unknown[]): void {
    const j = o.janela();
    if (j && !j.isDestroyed()) j.webContents.send(canal, ...a);
  }

  /** A janela que está fechando (`podeFechar` vem da página dela, ou do relógio de 8 s). */
  let fechando: BrowserWindow | null = null;
  // sair do programa com o Writer aberto: o `close` adiado (para a página gravar) cancela a saída; trancados os textos, ela
  // segue (sem isto, o Motor ficava ligado sem janela nenhuma)
  let saindo = false;
  app.on('before-quit', () => {
    saindo = true;
  });
  const fecharDeVez = async (): Promise<void> => {
    const j = fechando;
    fechando = null;
    await dados.trancar().catch(() => undefined);
    if (j && !j.isDestroyed()) j.destroy();
    if (saindo) app.quit();
  };

  /** O servidor que a página pediu (`servidor:usar`): quem troca é o Desktop, em todos os apps, depois. */
  let pedido: string | null = null;
  const canais = criarCanais({
    dados,
    rede: {
      get servidor() {
        return rede.servidor;
      },
      usar: (base) => void (pedido = base),
      conferir: () => Promise.reject(new Error('servidor:conferir')),
    },
    padrao,
    lembrado,
    writerOS: null,
    sistema: null,
    atualizacoes: null,
    reiniciarAtualizacao: null,
    escolherPasta: async () => {
      const teste = o.env('EKFRASE_MOTOR_WRITER_PASTA');
      if (teste) return teste;
      const j = o.janela();
      if (!j) return null;
      const r = await dialog.showOpenDialog(j, { properties: ['openDirectory', 'createDirectory', 'promptToCreate'] });
      return r.canceled ? null : (r.filePaths[0] ?? null);
    },
    depoisDeTrocarServidor: async () => {
      const base = pedido;
      pedido = null;
      if (base) await o.trocarServidor(base);
    },
    podeFechar: () => void (fechando ? fecharDeVez() : undefined),
  });

  // conferir um endereço é igual em todo app (só o que foi conferido pode ser escolhido)
  canais.pedidos['servidor:conferir'] = (endereco: unknown) => o.redes.conferir(typeof endereco === 'string' && endereco.length <= 500 ? endereco : '', WRITER);

  /** O pedido veio da janela do Writer, do quadro principal, numa página `app://writer/`? */
  const daPagina = (e: IpcMainInvokeEvent | IpcMainEvent): boolean => {
    const j = o.janela();
    const quadro = e.senderFrame;
    const ok = !!j && !j.isDestroyed() && e.sender === j.webContents && !!quadro && quadro === e.sender.mainFrame && ehDoApp(quadro.url, WRITER, ESQUEMA);
    if (!ok) anotar({ tipo: 'ponte', alvo: `writer ${quadro?.url ?? ''}` });
    return ok;
  };
  for (const [canal, f] of Object.entries(canais.pedidos))
    ipcMain.handle(canal, async (e, ...a: unknown[]) => {
      if (!daPagina(e)) throw new Error('recusado');
      return chamarCanal(f, a);
    });
  // o rascunho de emergência é SÍNCRONO (a página está fechando)
  for (const [canal, f] of Object.entries(canais.sincronos)) ipcMain.on(canal, (e, ...a: unknown[]) => (e.returnValue = daPagina(e) ? chamarCanal(f, a) : canal === 'rascunho:todos' ? {} : false));
  for (const [canal, f] of Object.entries(canais.avisos)) ipcMain.on(canal, (e, ...a: unknown[]) => void (daPagina(e) && chamarCanal(f, a)));

  return {
    dados,
    rede,
    api: async (p, caminho) => {
      if (destinoPermitido(caminho, rede.servidor)) return respostaDaApi(await rede.levar(p, caminho));
      anotar({ tipo: 'rede', alvo: caminho });
      return Response.error();
    },
    mudarServidor: async () => {
      await guardarCookies(dados.cofreAberto);
      rede.usar(o.servidor.base);
      await trocarCookies(dados.cofreAberto);
    },
    argumentos: (versao) => [`--ekfrase-versao=${versao}`, '--ekfrase-motor=1'],
    ligarJanela(janela) {
      janela.on('close', (e) => {
        if (janela.isDestroyed()) return;
        // a página grava o que falta (a folha aberta); depois os textos trancam e a janela sai (o `destroy` não passa aqui)
        e.preventDefault();
        if (fechando === janela) return;
        fechando = janela;
        janela.webContents.send('casca:fechar');
        setTimeout(() => void (fechando === janela ? fecharDeVez() : undefined), 8000);
      });
    },
    fechar: () => dados.trancar().then(() => undefined),
    naTroca: {
      estado: () => {
        const { pasta, temSenha, sumiu, aberta } = dados.estado();
        if (aberta) return 'aberto';
        if (sumiu) return 'sem-pasta';
        return pasta && temSenha ? 'trancado' : 'sem-uso';
      },
      abrir: async (senha) => {
        const r = await dados.abrir(senha);
        if (!r.ok) return { ok: false, erro: r.erro === 'senha' || r.erro === 'em-uso' || r.erro === 'pasta' ? r.erro : 'nao-abre' };
        // sem janela não há a quem perguntar da cópia em Markdown: nesta vez, ela não se escreve (o "sempre" continua valendo)
        if (r.estado.espelho === 'perguntar') await dados.responderEspelho('nao');
        return { ok: true };
      },
      trancar: () => dados.trancar(),
      marca: () => dados.marcaDosTextos(),
    },
  };
}
