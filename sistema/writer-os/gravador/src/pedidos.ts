// SPDX-License-Identifier: MPL-2.0

/**
 * OS PEDIDOS DA PÁGINA DO GRAVADOR (M3, 30/12/2026): a mesma parte do processo principal para o Gravador avulso (`main.ts`) e
 * para o Ekfrase Desktop (`sistema/motor/src/gravador.ts`). Quem chama dá a janela, a chave, a pasta e o executável; as regras
 * moram aqui: a janela nunca grava, só o processo elevado (`elevar.ts`), e ele confere tudo de novo.
 */
import { app, dialog, ipcMain, net, type BrowserWindow, type IpcMainInvokeEvent } from 'electron';
import { execFile } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import type { GuardaDeChaves } from '@ekfrase/atualizacoes';
import { gravarElevado } from './elevar.ts';
import { ambienteSimulado } from './nucleo/ambientes.ts';
import { computadorSimulado, criarAtalhoReiniciar, ErroComputador, GB, infoDoComputador, pngParaIco, recusaDoPreparar, TAMANHOS_GB, type InfoComputador, type Removido, type TarefaComputador } from './nucleo/computador.ts';
import { listarDiscos, resumoDoConteudo, type Disco } from './nucleo/discos.ts';
import { apagarDownload, ErroOrigem, imagemDaOferta, imagemDoArquivo, procurarImagem, type Buscar, type Canal, type Etapa, type ImagemPronta, type Lancamento, type Oferta } from './nucleo/origem.ts';
import { nomeNormalizado, SEGUNDOS_PARA_REINICIAR, type DiscoNaTela, type FaseTela, type InfoLancamento, type PedidoGravar, type Progresso, type ResultadoAtalho, type ResultadoGravar, type ResultadoPreparar, type ResultadoReiniciar, type ResultadoRemover } from './ponte.ts';

const rodar = promisify(execFile);

export interface OpcoesDosPedidos {
  /** A janela do Gravador agora: só ela é atendida. */
  janela: () => BrowserWindow | null;
  /** As variáveis `EKFRASE_GRAVADOR_*`, que só valem fora do pacote. */
  amb: (nome: string) => string | undefined;
  /** A versão que a página mostra (e que vai no feedback). */
  versao: string;
  canal: Canal;
  api: string;
  guarda: GuardaDeChaves;
  /** Só nos testes: uma chave de lançamentos a mais. */
  chave?: string | undefined;
  /** Onde a imagem fica enquanto se grava. */
  cache: string;
  /** A pasta com o `trabalhador.cjs` e o `icone-192.png`. */
  dist: string;
  /** As raízes das mídias USB ligadas, onde a imagem pode estar (docs/ATUALIZACOES.md §9). */
  midias: () => Promise<string[]>;
  /** Dá para começar uma tarefa agora? (O Desktop pode estar fechando para se atualizar.) */
  livre?: () => boolean;
}

export interface PedidosDoGravador {
  /** Há uma gravação (ou outra tarefa) em andamento: a janela não fecha, e o programa não se atualiza nem reinicia. */
  ocupado: () => boolean;
  /** Só atende a página do Gravador (a janela dele, em `app://gravador/`). */
  tratar: <A extends unknown[], R>(f: (...a: A) => Promise<R>) => (e: IpcMainInvokeEvent, ...a: A) => Promise<R>;
  buscar: Buscar;
  /** A janela nova: enquanto grava, ela não fecha. */
  ligarJanela: (j: BrowserWindow) => void;
}

/** Liga os canais `gravador:*` (uma vez por programa). */
export function ligarPedidos(o: OpcoesDosPedidos): PedidosDoGravador {
  const { amb } = o;
  const SIMULADO = amb('EKFRASE_GRAVADOR_DISCOS');
  /** O computador simulado (`livre`, `writer`, `pouco`, `legado`): só junto com os discos simulados. */
  const PC_SIMULADO = SIMULADO ? amb('EKFRASE_GRAVADOR_COMPUTADOR') : undefined;
  const DESKTOP_SIMULADO = SIMULADO ? amb('EKFRASE_GRAVADOR_DESKTOP') : undefined;
  const CACHE = o.cache;
  const LACRE = { guarda: o.guarda, ...(o.chave ? { chave: o.chave } : {}) };
  const DIST = o.dist;
  /** Só fora do pacote, com EKFRASE_GRAVADOR_LOG=1: os passos no stderr (o roteiro mostra). */
  const registro = (...a: unknown[]) => {
    if (amb('EKFRASE_GRAVADOR_LOG')) console.error('[gravador]', ...a);
  };

  let ultimaLista: Disco[] = [];
  let escolhida: ImagemPronta | null = null;
  let ocupado = false;
  let cancelar: AbortController | null = null;
  const naoDa = () => ocupado || o.livre?.() === false;

  const protegidos = (): string[] =>
    [process.execPath, app.getAppPath(), process.env['PORTABLE_EXECUTABLE_FILE'], process.env['APPIMAGE'], CACHE, tmpdir(), app.getPath('userData'), escolhida?.arquivo].filter((x): x is string => !!x);

  const buscar: Buscar = (url, init) => net.fetch(url, init);
  const enviar = (p: Progresso) => {
    const j = o.janela();
    if (j && !j.isDestroyed()) j.webContents.send('gravador:progresso', p);
  };
  const daPagina = (e: IpcMainInvokeEvent) => {
    const j = o.janela();
    return !!j && !j.isDestroyed() && e.sender === j.webContents && !!e.senderFrame && e.senderFrame === e.sender.mainFrame && e.senderFrame.url.startsWith('app://gravador/');
  };

  const lerDiscos = async (): Promise<Disco[]> => (SIMULADO ? ambienteSimulado(SIMULADO).inventario() : listarDiscos({ caminhosProtegidos: protegidos() }));
  const naTela = (d: Disco): DiscoNaTela => ({ id: d.id, nome: d.nome, tamanho: d.tamanho, tipo: d.tipo, setor: d.setor, recusa: d.recusa, writerOS: d.writerOS, conteudo: resumoDoConteudo(d) });
  const etapa = (e: Etapa) => enviar({ fase: e.etapa === 'baixar' ? 'baixar' : 'conferir-imagem', feito: e.feito, total: e.total, ...(e.etapa === 'baixar' && e.daMidia ? { daMidia: true } : {}) });

  /** O do público vale por 10 minutos (o Desktop fica aberto por dias); as mídias se olham de novo a cada vez. */
  let publico: { l: Lancamento; ate: number } | null = null;
  const acharImagem = async (): Promise<Oferta | null> => {
    const r = await procurarImagem({ rede: buscar, raizes: await o.midias().catch(() => []), api: o.api, canal: o.canal, publico: publico && publico.ate > Date.now() ? publico.l : null });
    if (r?.publico && r.publico !== publico?.l) publico = { l: r.publico, ate: Date.now() + 600_000 };
    return r;
  };

  const tratar = <A extends unknown[], R>(f: (...a: A) => Promise<R>) => (e: IpcMainInvokeEvent, ...a: A): Promise<R> => {
    if (!daPagina(e)) return Promise.reject(new Error('fora da página do Gravador'));
    return f(...a);
  };

  ipcMain.handle('gravador:estado', tratar(async () => ({ versao: o.versao, plataforma: process.platform, simulado: !!SIMULADO })));

  // ---- o disco deste computador (PLANO §8c): preparar para instalar e remover o Writer OS
  const lerComputador = (): Promise<InfoComputador> => (SIMULADO ? Promise.resolve(computadorSimulado(PC_SIMULADO)) : infoDoComputador());
  ipcMain.handle('gravador:computador', tratar(lerComputador));
  const avisoDoTrabalhador = (a: { fase: string; feito?: number | undefined; total?: number | undefined; etapa?: string }) => {
    if (a.fase === 'computador') return enviar({ fase: 'computador', etapa: a.etapa });
    if (a.fase !== 'gravar' && a.fase !== 'verificar') registro('aviso', a.fase);
    enviar({ fase: a.fase as FaseTela, feito: a.feito, total: a.total });
  };

  ipcMain.handle(
    'gravador:remover',
    tratar(async (copiar: boolean): Promise<ResultadoRemover> => {
      if (naoDa()) return { ok: false, erro: 'ocupado' };
      ocupado = true;
      try {
        const info = await lerComputador();
        if (!info.disponivel || !info.disco || !info.windows) return { ok: false, erro: 'nao-windows' };
        if (!info.writer) return { ok: false, erro: 'sem-writer' };
        const dia = new Date().toISOString().slice(0, 10);
        const destino = copiar === true ? join(SIMULADO ? tmpdir() : app.getPath('documents'), `Ekfrase Writer (Writer OS, ${dia})`) : null;
        const computador: TarefaComputador = { tipo: 'remover', disco: info.disco.numero, serial: info.disco.serial, letra: info.windows.letra, copiarPara: destino };
        enviar({ fase: 'permissao' });
        const r = await gravarElevado({
          pedido: { computador, protegidos: protegidos(), ...(SIMULADO ? { simulado: SIMULADO } : {}) },
          executavel: process.execPath,
          trabalhador: join(DIST, 'trabalhador.cjs'),
          aviso: avisoDoTrabalhador,
          semElevar: !!SIMULADO,
        });
        registro('remover', JSON.stringify(r));
        if (!r.ok) return { ok: false, erro: r.erro, detalhe: r.detalhe ?? '' };
        if (!r.computador) return { ok: false, erro: 'falhou' };
        if (!r.computador.ok) return { ok: false, erro: r.computador.erro, detalhe: r.computador.detalhe };
        const feito = JSON.parse(r.computador.resultado) as Removido;
        return { ok: true, copiado: feito.copiado, espaco: feito.espaco };
      } catch (e) {
        return { ok: false, erro: 'falhou', detalhe: String((e as Error)?.message ?? e).slice(0, 300) };
      } finally {
        ocupado = false;
      }
    }),
  );

  // ---- "Reiniciar no Writer OS": o trabalhador elevado deixa o PRÓXIMO ligar para a entrada "Ekfrase Writer OS"
  // (`bcdedit /set {fwbootmgr} bootsequence {guid}`, uma vez só); aqui, sem administrador, vem o `shutdown /r /t 5`
  // (5 s para o Cancelar: `shutdown /a`). Simulado (roteiro): nada reinicia nem cancela de verdade.
  ipcMain.handle(
    'gravador:reiniciar',
    tratar(async (): Promise<ResultadoReiniciar> => {
      if (naoDa()) return { ok: false, erro: 'ocupado' };
      ocupado = true;
      try {
        const info = await lerComputador();
        if (!info.disponivel || !info.windows) return { ok: false, erro: 'nao-windows' };
        if (!info.writer) return { ok: false, erro: 'sem-writer' };
        enviar({ fase: 'permissao' });
        const r = await gravarElevado({
          pedido: { computador: { tipo: 'reiniciar' }, protegidos: protegidos(), ...(SIMULADO ? { simulado: SIMULADO } : {}) },
          executavel: process.execPath,
          trabalhador: join(DIST, 'trabalhador.cjs'),
          aviso: avisoDoTrabalhador,
          semElevar: !!SIMULADO,
        });
        registro('reiniciar', JSON.stringify(r));
        if (!r.ok) return { ok: false, erro: r.erro, detalhe: r.detalhe ?? '' };
        if (!r.computador) return { ok: false, erro: 'falhou' };
        if (!r.computador.ok) return { ok: false, erro: r.computador.erro, detalhe: r.computador.detalhe };
        if (!SIMULADO) await rodar('shutdown.exe', ['/r', '/t', String(SEGUNDOS_PARA_REINICIAR)], { windowsHide: true, timeout: 30_000 });
        return { ok: true, segundos: SEGUNDOS_PARA_REINICIAR };
      } catch (e) {
        return { ok: false, erro: 'falhou', detalhe: String((e as Error)?.message ?? e).slice(0, 300) };
      } finally {
        ocupado = false;
      }
    }),
  );
  ipcMain.handle(
    'gravador:cancelar-reinicio',
    tratar(async (): Promise<{ ok: boolean }> => {
      if (SIMULADO) return { ok: true };
      try {
        await rodar('shutdown.exe', ['/a'], { windowsHide: true, timeout: 30_000 });
        return { ok: true };
      } catch {
        return { ok: false };
      }
    }),
  );

  // ---- Atalho "Reiniciar no Writer OS" na área de trabalho do Windows (FB-0051 c)
  ipcMain.handle(
    'gravador:criar-atalho',
    tratar(async (op: { nome: string; descricao: string }): Promise<ResultadoAtalho> => {
      if (naoDa()) return { ok: false, erro: 'ocupado' };
      ocupado = true;
      try {
        const info = await lerComputador();
        if (!info.disponivel || !info.windows) return { ok: false, erro: 'nao-windows' };
        if (!info.uefi) return { ok: false, erro: 'nao-uefi' };
        if (!info.writer) return { ok: false, erro: 'sem-writer' };
        enviar({ fase: 'permissao' });
        const r = await gravarElevado({
          pedido: { computador: { tipo: 'entrada' }, protegidos: protegidos(), ...(SIMULADO ? { simulado: SIMULADO } : {}) },
          executavel: process.execPath,
          trabalhador: join(DIST, 'trabalhador.cjs'),
          aviso: avisoDoTrabalhador,
          semElevar: !!SIMULADO,
        });
        registro('criar-atalho', JSON.stringify(r));
        if (!r.ok) return { ok: false, erro: r.erro, detalhe: r.detalhe ?? '' };
        if (!r.computador) return { ok: false, erro: 'falhou' };
        if (!r.computador.ok) return { ok: false, erro: r.computador.erro, detalhe: r.computador.detalhe };
        const { guid } = JSON.parse(r.computador.resultado) as { guid?: string };
        if (!guid) return { ok: false, erro: 'sem-entrada' };
        let icone: string | undefined;
        try {
          const pngPath = join(DIST, 'icone-192.png');
          if (existsSync(pngPath)) {
            mkdirSync(CACHE, { recursive: true });
            const icoPath = join(CACHE, 'writer-os.ico');
            writeFileSync(icoPath, pngParaIco(readFileSync(pngPath), 192));
            icone = icoPath;
          }
        } catch {
          // atalho funciona sem o ícone próprio
        }
        const pasta = DESKTOP_SIMULADO ?? (SIMULADO ? join(tmpdir(), 'ekfrase-desktop-sim') : app.getPath('desktop'));
        const criado = await criarAtalhoReiniciar({
          guid,
          pasta,
          nome: String(op?.nome ?? 'Reiniciar no Writer OS'),
          descricao: String(op?.descricao ?? ''),
          ...(icone ? { icone } : {}),
          simulado: !!SIMULADO,
        });
        return { ok: true, caminho: criado.caminho };
      } catch (e) {
        if (e instanceof ErroComputador) return { ok: false, erro: e.codigo, detalhe: e.detalhe };
        return { ok: false, erro: 'atalho', detalhe: String((e as Error)?.message ?? e).slice(0, 300) };
      } finally {
        ocupado = false;
      }
    }),
  );

  ipcMain.handle(
    'gravador:discos',
    tratar(async (): Promise<DiscoNaTela[]> => {
      try {
        ultimaLista = await lerDiscos();
      } catch {
        ultimaLista = [];
      }
      return ultimaLista.map(naTela);
    }),
  );

  ipcMain.handle(
    'gravador:lancamento',
    tratar(async (): Promise<InfoLancamento> => {
      try {
        const r = await acharImagem();
        return r ? { ok: true, versao: r.l.versao, tamanho: r.l.imagem.tamanho, daMidia: r.daMidia } : { ok: false, erro: 'sem-release' };
      } catch {
        return { ok: false, erro: 'sem-rede' };
      }
    }),
  );

  ipcMain.handle(
    'gravador:escolher-imagem',
    tratar(async () => {
      let arquivo = amb('EKFRASE_GRAVADOR_IMAGEM');
      if (!arquivo) {
        const r = await dialog.showOpenDialog(o.janela()!, { properties: ['openFile'], filters: [{ name: 'Writer OS', extensions: ['xz', 'img'] }] });
        if (r.canceled || !r.filePaths[0]) return null;
        arquivo = r.filePaths[0];
      }
      try {
        escolhida = await imagemDoArquivo(arquivo, { aviso: etapa, ...LACRE });
        return { ok: true as const, arquivo: escolhida.arquivo, nome: escolhida.nome, lacre: escolhida.lacre, comentario: escolhida.comentario };
      } catch (e) {
        escolhida = null;
        return { ok: false as const, erro: e instanceof ErroOrigem ? e.codigo : 'imagem-corrompida' };
      }
    }),
  );

  ipcMain.handle(
    'gravador:cancelar',
    tratar(async () => {
      cancelar?.abort();
    }),
  );

  ipcMain.handle(
    'gravador:gravar',
    tratar(async (p: PedidoGravar): Promise<ResultadoGravar> => {
      if (naoDa()) return { ok: false, erro: 'ocupado' };
      ocupado = true;
      registro('gravar', p.modo, p.disco, p.origem);
      cancelar = new AbortController();
      let oferta: Oferta | null = null;
      try {
        const d = ultimaLista.find((x) => x.id === p.disco);
        if (!d) return { ok: false, erro: 'disco-sumiu' };
        if (d.recusa) return { ok: false, erro: 'recusado' };
        if (p.modo === 'atualizar' && !d.writerOS) return { ok: false, erro: 'nao-e-writer-os' };
        if (nomeNormalizado(p.confirmacao) !== nomeNormalizado(d.nome)) return { ok: false, erro: 'confirmacao' };
        let img: ImagemPronta;
        if (p.origem === 'release') {
          oferta = await acharImagem();
          if (!oferta) return { ok: false, erro: 'sem-release' };
          img = await imagemDaOferta(oferta, { pasta: CACHE, aviso: etapa, sinal: cancelar.signal, ...LACRE });
        } else {
          if (!escolhida) return { ok: false, erro: 'sem-imagem' };
          // de novo: o arquivo pode ter mudado desde que foi escolhido
          img = await imagemDoArquivo(escolhida.arquivo, { aviso: etapa, ...LACRE });
          if (img.lacre === 'ausente' && !p.semLacreConfirmado) return { ok: false, erro: 'sem-lacre' };
        }
        registro('imagem pronta', img.arquivo, img.lacre);
        const limiteDados = p.modo === 'criar' && p.limiteGb && p.limiteGb > 0 ? Math.floor(p.limiteGb * 1e9) : null;
        // "Também preparar este computador" (PLANO §8c): no mesmo UAC, depois de gravar; uma recusa não impede gravar
        let computador: TarefaComputador | undefined;
        let preparar: ResultadoPreparar | undefined;
        const gb = p.prepararGb;
        if (typeof gb === 'number' && (TAMANHOS_GB as readonly number[]).includes(gb)) {
          const info = await lerComputador();
          const recusa = recusaDoPreparar(info, gb);
          if (recusa || !info.disco || !info.windows) preparar = { ok: false, erro: recusa ?? 'nao-windows' };
          else computador = { tipo: 'preparar', disco: info.disco.numero, serial: info.disco.serial, letra: info.windows.letra, bytes: gb * GB };
        }
        enviar({ fase: 'permissao' });
        const r = await gravarElevado({
          pedido: { tarefa: { modo: p.modo, disco: d, imagem: { arquivo: img.arquivo, sha256: img.sha256 }, limiteDados }, ...(computador ? { computador } : {}), protegidos: protegidos(), ...(SIMULADO ? { simulado: SIMULADO } : {}) },
          executavel: process.platform === 'linux' ? (process.env['APPIMAGE'] ?? process.execPath) : process.execPath,
          trabalhador: join(DIST, 'trabalhador.cjs'),
          aviso: avisoDoTrabalhador,
          semElevar: !!SIMULADO,
        });
        registro('resultado', JSON.stringify(r));
        if (!r.ok) return { ok: false, erro: r.erro, detalhe: r.detalhe ?? '' };
        if (r.computador?.ok) preparar = { ok: true, livre: Number((JSON.parse(r.computador.resultado) as { livre?: number }).livre ?? 0) };
        else if (r.computador) preparar = { ok: false, erro: r.computador.erro, ...(r.computador.erro === 'nao-encolhe' ? { maximo: Number(r.computador.detalhe) || 0 } : {}) };
        return { ok: true, dados: r.dados, ...(preparar ? { preparar } : {}) };
      } catch (e) {
        registro('erro', e);
        return { ok: false, erro: e instanceof ErroOrigem ? e.codigo : 'escrita', detalhe: String((e as Error)?.stack ?? e).slice(0, 600) };
      } finally {
        // Bloco E: a imagem baixada não fica (dê certo ou errado); só o `.parte` de um download que caiu sobra, para retomar
        for (const l of [oferta?.l, oferta?.publico]) {
          if (!l) continue;
          try {
            apagarDownload(l, CACHE);
          } catch {
            /* o que não saiu fica para a próxima limpeza */
          }
        }
        ocupado = false;
        cancelar = null;
      }
    }),
  );

  ipcMain.handle(
    'gravador:ejetar',
    tratar(async (id: string) => {
      if (SIMULADO) return { ok: true };
      const d = (await lerDiscos()).find((x) => x.id === id);
      if (!d) return { ok: true }; // já saiu
      try {
        if (process.platform === 'win32') {
          const letra = d.particoes.flatMap((p) => p.montagens).find((m) => /^[A-Z]:$/i.test(m));
          if (letra) await rodar('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', `(New-Object -ComObject Shell.Application).Namespace(17).ParseName('${letra}').InvokeVerb('Eject')`], { windowsHide: true, timeout: 30_000 });
        } else {
          const { particaoLinux } = await import('./nucleo/ambientes.ts');
          for (const p of d.particoes) if (p.montagens.length) await rodar('udisksctl', ['unmount', '-b', particaoLinux(d.caminho, p.numero)], { timeout: 30_000 });
          await rodar('udisksctl', ['power-off', '-b', d.caminho], { timeout: 30_000 });
        }
        return { ok: true };
      } catch {
        return { ok: false, erro: 'ejetar' };
      }
    }),
  );

  return {
    ocupado: () => ocupado,
    tratar,
    buscar,
    ligarJanela: (j) => {
      j.on('close', (e) => {
        if (!ocupado) return;
        e.preventDefault();
        j.webContents.send('gravador:tentou-fechar');
      });
    },
  };
}
