// SPDX-License-Identifier: MPL-2.0

/**
 * O GRAVADOR DO WRITER OS dentro do Ekfrase Desktop (M3, 30/12/2026): a página, o preload e o processo que grava são os do
 * Gravador avulso (`sistema/writer-os/gravador`), montados em `dist/gravador/`. Aqui fica só a janela dele: `app://gravador/`,
 * numa sessão à parte, travada, sem rede e sem nenhuma ponte dos apps.
 *
 * As regras são as dele: esta janela nunca grava. Quem grava é outro processo, com a permissão de administrador, e ele
 * confere de novo o disco e o SHA-256. A parte de o Gravador se atualizar não existe aqui: quem se atualiza é o Desktop.
 */
import { app, ipcMain, nativeImage, session, type BrowserWindow } from 'electron';
import { join } from 'node:path';
import type { GuardaDeChaves } from '@ekfrase/atualizacoes';
import { anotar, criarJanela, servirApp, travarPermissoes } from '../../writer-os/casca/src/motor/janela.ts';
import { API_GITHUB, pastaCache } from '../../writer-os/gravador/src/nucleo/origem.ts';
import { ligarPedidos } from '../../writer-os/gravador/src/pedidos.ts';
import { pedidoDaPagina } from './enderecos.ts';

const HOST = 'gravador';

export interface OpcoesDoGravador {
  /** `dist/gravador/` */
  dist: string;
  api?: string | undefined;
  guarda: GuardaDeChaves;
  /** As raízes das mídias USB ligadas. */
  midias: () => Promise<string[]>;
  /** `false` enquanto o Desktop fecha para se atualizar: nenhuma gravação começa. */
  livre: () => boolean;
  /** As variáveis dos testes, que só valem fora do instalador. */
  env: (nome: string) => string | undefined;
  /** No roteiro, sem discos simulados, o Gravador não abre: ele nunca olha os discos de verdade. */
  teste: boolean;
  devTools: boolean;
}

export interface GravadorNoMotor {
  /** Abre a janela, ou a traz para a frente. */
  abrir(): boolean;
  janela(): BrowserWindow | null;
  /** Se está gravando, mostra a janela com o aviso de que ela não pode fechar agora, e diz que sim. */
  segura(): boolean;
}

export function ligarGravador(o: OpcoesDoGravador): GravadorNoMotor {
  let janela: BrowserWindow | null = null;
  let servindo = false;
  const viva = () => (janela && !janela.isDestroyed() ? janela : null);
  const pedidos = ligarPedidos({
    janela: viva,
    amb: o.env,
    versao: app.getVersion(),
    canal: 'estavel',
    api: o.api ?? API_GITHUB,
    guarda: o.guarda,
    // uma pasta à parte: o Gravador avulso pode estar aberto ao mesmo tempo
    cache: o.env('EKFRASE_GRAVADOR_CACHE') ?? join(pastaCache(), 'desktop'),
    dist: o.dist,
    midias: o.midias,
    livre: o.livre,
  });
  for (const c of ['estado', 'procurar', 'instalar', 'modo']) ipcMain.handle(`gravador:at-${c}`, pedidos.tratar(async () => null));

  const mostrar = (j: BrowserWindow) => {
    if (j.isMinimized()) j.restore();
    j.focus();
  };
  return {
    janela: viva,
    abrir() {
      const ja = viva();
      if (ja) {
        mostrar(ja);
        return true;
      }
      if (!o.livre() || (o.teste && !o.env('EKFRASE_GRAVADOR_DISCOS'))) return false;
      const sessao = session.fromPartition(HOST);
      if (!servindo) {
        travarPermissoes(sessao);
        sessao.webRequest.onBeforeRequest((d, responder) => {
          const pode = pedidoDaPagina(d.url, HOST, o.devTools);
          if (!pode) anotar({ tipo: 'rede-pagina', alvo: d.url });
          responder({ cancel: !pode });
        });
        servirApp({ sessao, host: HOST, pasta: join(o.dist, 'pagina') });
        servindo = true;
      }
      const j = criarJanela({ sessao, host: HOST, preload: join(o.dist, 'preload.cjs'), titulo: 'Gravador Writer OS', largura: 520, altura: 620, devTools: o.devTools });
      j.setIcon(nativeImage.createFromPath(join(o.dist, 'icone-192.png')));
      pedidos.ligarJanela(j);
      j.on('closed', () => {
        if (janela === j) janela = null;
      });
      janela = j;
      return true;
    },
    segura() {
      const j = viva();
      if (!j || !pedidos.ocupado()) return false;
      mostrar(j);
      j.webContents.send('gravador:tentou-fechar');
      return true;
    },
  };
}
