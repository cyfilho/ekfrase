// SPDX-License-Identifier: MPL-2.0

/**
 * A BIBLIOTECA NO MOTOR DESKTOP (camada Electron): liga `BibliotecaNoMotor` (puro/testável)
 * à janela da Biblioteca (`app://biblioteca/`), com:
 *
 * - Sessão de rede dedicada (`ekfrase-acervo-biblioteca`) travada EXCLUSIVAMENTE à origem do
 *   servidor escolhido no Desktop e a caminhos `/biblioteca/acervo/*`, sem cookies (`credentials: 'omit'`)
 *   e sem redirecionamentos (`redirect: 'error'`).
 * - Conferência estrita do remetente (`daBiblioteca`): só a janela da Biblioteca, quadro principal,
 *   em `app://biblioteca/`, pode chamar estes canais IPC.
 * - Diálogo nativo para escolher o local onde criar a pasta «Biblioteca Ekfrase» (arquivos sem criptografia).
 */
import { dialog, ipcMain, session, shell, type BrowserWindow, type IpcMainInvokeEvent } from 'electron';
import { join } from 'node:path';
import { comPrazo, lerBytes } from '@ekfrase/transporte/prazo';
import { anotar, ehDoApp } from '../../writer-os/casca/src/motor/janela.ts';
import { origemDe } from '../../writer-os/casca/src/motor/rede.ts';
import {
  BIBLIOTECA,
  BibliotecaNoMotor,
  CANAIS_BIBLIOTECA,
  caminhoAcervoSeguro,
  sanitizarSelecao,
  type AndamentoDownloadDesktop,
  type ModoAtualizacaoLivro,
} from './biblioteca-dados.ts';
import { ESQUEMA } from './enderecos.ts';
import type { ServidorDoDesktop } from './servidor.ts';

export { BIBLIOTECA, CANAIS_BIBLIOTECA };

export interface OpcoesLigarBiblioteca {
  readonly userData: string;
  readonly documentos: string;
  readonly servidor: ServidorDoDesktop;
  readonly pastaInstalada: () => string | null;
  readonly janela: () => BrowserWindow | null;
  readonly env: (nome: string) => string | undefined;
}

export interface BibliotecaDesktopLigada {
  readonly nucleo: BibliotecaNoMotor;
  servirAcervo(caminhoRelativo: string): Promise<{ corpo: Uint8Array; tipo: string } | null>;
  mudarServidor(): Promise<void>;
}

export function ligarBiblioteca(o: OpcoesLigarBiblioteca): BibliotecaDesktopLigada {
  const sessaoAcervo = session.fromPartition('ekfrase-acervo-biblioteca');
  sessaoAcervo.setPermissionRequestHandler((_w, _p, responder) => responder(false));
  sessaoAcervo.webRequest.onBeforeRequest((d, responder) => {
    const origemPermitida = origemDe(o.servidor.base);
    let pode = false;
    try {
      const u = new URL(d.url);
      pode = origemPermitida !== null && u.origin === origemPermitida && u.pathname.startsWith('/biblioteca/acervo/');
    } catch {
      pode = false;
    }
    if (!pode) anotar({ tipo: 'rede', alvo: d.url });
    responder({ cancel: !pode });
  });

  const buscarNaNuvem = async (caminhoRelativo: string): Promise<Uint8Array | null> => {
    if (!caminhoAcervoSeguro(caminhoRelativo)) return null;
    const origem = origemDe(o.servidor.base);
    if (!origem) return null;
    const url = `${origem}/biblioteca/acervo/${caminhoRelativo.split('/').map(encodeURIComponent).join('/')}`;
    try {
      return await comPrazo(0, async (signal, andou) => {
        const r = await sessaoAcervo.fetch(url, { method: 'GET', credentials: 'omit', redirect: 'error', cache: 'no-store', signal });
        andou();
        return r.ok ? await lerBytes(r, andou) : null;
      });
    } catch {
      return null;
    }
  };

  const nucleo = new BibliotecaNoMotor({
    arquivoConfig: join(o.userData, 'motor', 'biblioteca.json'),
    catalogoEmbutido: () => {
      const p = o.pastaInstalada();
      return p ? join(p, 'acervo', 'catalogo.json') : null;
    },
    buscarNaNuvem,
  });

  const daBiblioteca = (e: IpcMainInvokeEvent): boolean => {
    const j = o.janela();
    const quadro = e.senderFrame;
    const ok = !!j && !j.isDestroyed() && e.sender === j.webContents && !!quadro && quadro === e.sender.mainFrame && ehDoApp(quadro.url, BIBLIOTECA, ESQUEMA);
    if (!ok) anotar({ tipo: 'ponte', alvo: `biblioteca ${quadro?.url ?? ''}` });
    return ok;
  };

  const enviarAndamento = (a: AndamentoDownloadDesktop): void => {
    const j = o.janela();
    if (j && !j.isDestroyed()) j.webContents.send(CANAIS_BIBLIOTECA.andamento, a);
  };

  ipcMain.handle(CANAIS_BIBLIOTECA.estado, async (e) => {
    if (!daBiblioteca(e)) throw new Error('recusado');
    return nucleo.estadoLocal();
  });

  ipcMain.handle(CANAIS_BIBLIOTECA.sincronizar, async (e) => {
    if (!daBiblioteca(e)) throw new Error('recusado');
    return nucleo.sincronizarCatalogo();
  });

  ipcMain.handle(CANAIS_BIBLIOTECA.escolherPasta, async (e) => {
    if (!daBiblioteca(e)) throw new Error('recusado');
    const testePasta = o.env('EKFRASE_MOTOR_BIBLIOTECA_PASTA');
    if (testePasta) return nucleo.definirPasta(testePasta);
    const j = o.janela();
    if (!j || j.isDestroyed()) return { ok: false, pasta: null };
    const r = await dialog.showOpenDialog(j, {
      defaultPath: o.documentos,
      properties: ['openDirectory', 'createDirectory', 'promptToCreate'],
    });
    if (r.canceled || !r.filePaths[0]) return { ok: false, pasta: null };
    return nucleo.definirPasta(r.filePaths[0]);
  });

  ipcMain.handle(CANAIS_BIBLIOTECA.baixar, async (e, ids: unknown, modo: unknown, selecao: unknown) => {
    if (!daBiblioteca(e)) throw new Error('recusado');
    const lista = Array.isArray(ids) ? ids.filter((x): x is string => typeof x === 'string') : [];
    const modoLimpo: ModoAtualizacaoLivro = modo === 'manter-antiga' ? 'manter-antiga' : 'substituir';
    return nucleo.baixarLivros(lista, modoLimpo, enviarAndamento, sanitizarSelecao(selecao));
  });

  ipcMain.handle(CANAIS_BIBLIOTECA.excluirArquivos, async (e, livroId: unknown, selecao: unknown) => {
    if (!daBiblioteca(e)) throw new Error('recusado');
    if (typeof livroId !== 'string') return { ok: false, excluidos: 0, erro: 'livro-invalido' };
    const limpa = sanitizarSelecao({ [livroId]: selecao })?.[livroId];
    if (!limpa) return { ok: true, excluidos: 0, estado: await nucleo.estadoLocal() };
    return nucleo.excluirArquivos(livroId, limpa);
  });

  ipcMain.handle(CANAIS_BIBLIOTECA.abrirPasta, async (e, livroId: unknown) => {
    if (!daBiblioteca(e)) throw new Error('recusado');
    const alvo = await nucleo.resolverPastaParaAbrir(typeof livroId === 'string' ? livroId : undefined);
    if (!alvo) return false;
    const erro = await shell.openPath(alvo);
    return erro === '';
  });

  ipcMain.handle(CANAIS_BIBLIOTECA.abrirArquivo, async (e, livroId: unknown, formato: unknown) => {
    if (!daBiblioteca(e)) throw new Error('recusado');
    if (typeof livroId !== 'string' || typeof formato !== 'string') return false;
    const alvo = await nucleo.resolverArquivoParaAbrir(livroId, formato);
    if (!alvo) return false;
    const erro = await shell.openPath(alvo);
    return erro === '';
  });

  return {
    nucleo,
    servirAcervo: (caminhoRelativo) => nucleo.servirAcervo(caminhoRelativo),
    mudarServidor: () => nucleo.limparCatalogoNuvem(),
  };
}
