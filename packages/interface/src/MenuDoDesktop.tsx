// SPDX-License-Identifier: MPL-2.0

/**
 * O MENU DO EKFRASE DESKTOP (D2, 20/12/2026; FB-0071): dentro do Motor, todo app ganha no topo a engrenagem do Desktop,
 * como o menu do Writer OS, no lugar do rodapé e dos links do site. Duas partes:
 *   - **Sobre**: o que o rodapé dizia (a família Ekfrase, a licença, quem fez, o código no GitHub, escrito por extenso:
 *     o Motor não abre links do site) e as versões do Desktop e do app;
 *   - **Atualizações**: no castelo, o painel dos modos e das versões (o castelo registra o painel por
 *     `definirAtualizacoesDoDesktop`); nos outros apps, a ponte do Desktop traz a janela do castelo com o painel aberto;
 *   - **Apps** (D2b): instalar, abrir, atualizar e desinstalar cada app, como no Creative Cloud (o castelo registra a lista
 *     por `definirAppsDoDesktop`; nos outros apps, do mesmo jeito que as Atualizações).
 *   - **Servidor** (D5): o servidor de todos os apps do Desktop, em qualquer app.
 * Fora do Motor não aparece.
 */
import { AvisoBeta } from './Beta.tsx';
import { useEffect, useState } from 'preact/hooks';
import type { VNode } from 'preact';
import { IconeEngrenagem } from './icones.tsx';
import { Janela } from './Janela.tsx';
import { LINKS } from './config.ts';
import { EscolhaDoServidor } from './ServidorDoDesktop.tsx';
import { noMotor, ponteDoDesktop } from './motor.ts';
import type { T } from './tipos.ts';

export type ParteDoDesktop = 'menu' | 'sobre' | 'atualizacoes' | 'apps' | 'servidor';

let painelDeAtualizacoes: (() => VNode) | null = null;
let painelDosApps: (() => VNode) | null = null;
const ouvintes = new Set<(p: ParteDoDesktop) => void>();
/** Pedido antes de o topo existir (o castelo que abre já com as atualizações): o menu abre nela ao aparecer. */
let pedida: ParteDoDesktop | null = null;

/** O castelo dá o painel das atualizações (só ele fala com o gerenciador do Motor). */
export function definirAtualizacoesDoDesktop(f: (() => VNode) | null): void {
  painelDeAtualizacoes = f;
}

/** O castelo dá a lista dos apps (D2b; só ele instala e desinstala). */
export function definirAppsDoDesktop(f: (() => VNode) | null): void {
  painelDosApps = f;
}

/** Abre o menu do Desktop numa parte (o castelo, quando outro app pede as atualizações). */
export function abrirMenuDoDesktop(parte: ParteDoDesktop = 'menu'): void {
  if (ouvintes.size === 0) pedida = parte;
  for (const f of ouvintes) f(parte);
}

/** A engrenagem do topo e o menu. Só no Motor. */
export function MenuDoDesktop({ t }: { t: T }) {
  const [parte, setParte] = useState<ParteDoDesktop | null>(null);
  const [aviso, setAviso] = useState(false);
  useEffect(() => {
    // um menu só por página: o último topo desenhado é quem abre
    const f = (p: ParteDoDesktop) => setParte(p);
    ouvintes.add(f);
    if (pedida) {
      setParte(pedida);
      pedida = null;
    }
    return () => void ouvintes.delete(f);
  }, []);
  useEffect(() => {
    const d = ponteDoDesktop();
    if (!d?.haAtualizacao) return;
    let ativo = true;
    const ler = () =>
      void d
        .haAtualizacao!()
        .then((v) => ativo && setAviso(v === true))
        .catch(() => undefined);
    ler();
    const parar = d.aoMudarAtualizacao?.(ler);
    return () => {
      ativo = false;
      parar?.();
    };
  }, []);
  if (!noMotor()) return null;
  const rotulo = t(aviso ? 'nucleo.desktop.menu_aviso' : 'nucleo.desktop.menu');
  const atualizacoes = () => {
    if (painelDeAtualizacoes) return setParte('atualizacoes');
    setParte(null);
    void ponteDoDesktop()?.atualizacoes();
  };
  const apps = () => {
    if (painelDosApps) return setParte('apps');
    setParte(null);
    void ponteDoDesktop()?.apps?.();
  };
  const titulo = parte === 'sobre' ? t('nucleo.desktop.sobre.titulo') : parte === 'atualizacoes' ? t('nucleo.desktop.atualizacoes') : parte === 'apps' ? t('nucleo.desktop.apps') : parte === 'servidor' ? t('nucleo.desktop.servidor') : t('nucleo.desktop.nome');
  return (
    <>
      <button type="button" class="ekf-icone" title={rotulo} aria-label={rotulo} aria-haspopup="dialog" data-teste="menu-desktop" onClick={() => setParte('menu')}>
        <IconeEngrenagem />
        {aviso && <span class="ekf-bolinha-desktop" data-teste="bolinha-atualizacao" aria-hidden="true" />}
      </button>
      {parte && (
        <Janela key={parte} titulo={titulo} t={t} fechar={() => setParte(null)}>
          {parte === 'menu' && (
            <div class="ekf-menu-desktop">
              <button type="button" class="ekf-botao" data-teste="desktop-apps" onClick={apps}>
                {t('nucleo.desktop.apps')}
              </button>
              <button type="button" class="ekf-botao" data-teste="desktop-sobre" onClick={() => setParte('sobre')}>
                {t('nucleo.desktop.sobre.titulo')}
              </button>
              <button type="button" class="ekf-botao" data-teste="desktop-atualizacoes" onClick={atualizacoes}>
                {t('nucleo.desktop.atualizacoes')}
                {aviso && <span class="ekf-bolinha-desktop" aria-hidden="true" />}
              </button>
              {ponteDoDesktop()?.servidor && (
                <button type="button" class="ekf-botao" data-teste="desktop-servidor-abrir" onClick={() => setParte('servidor')}>
                  {t('nucleo.desktop.servidor')}
                </button>
              )}
            </div>
          )}
          {parte === 'sobre' && <SobreODesktop t={t} />}
          {parte === 'servidor' && (
            <>
              <p>{t('nucleo.desktop.servidor.texto')}</p>
              <EscolhaDoServidor t={t} />
            </>
          )}
          {parte === 'atualizacoes' && painelDeAtualizacoes?.()}
          {parte === 'apps' && painelDosApps?.()}
          {parte !== 'menu' && (
            <p>
              <button type="button" class="ekf-link" onClick={() => setParte('menu')}>
                {t('nucleo.desktop.voltar')}
              </button>
            </p>
          )}
        </Janela>
      )}
    </>
  );
}

function SobreODesktop({ t }: { t: T }) {
  const d = ponteDoDesktop();
  return (
    <div class="ekf-sobre-desktop" data-teste="sobre-desktop">
      <p>
        <strong>{t('nucleo.desktop.nome')}</strong> {d?.versao ?? ''}
        {d?.app && d.versaoDoApp ? ` · ${d.app.charAt(0).toUpperCase()}${d.app.slice(1)} ${d.versaoDoApp}` : ''}
      </p>
      <p>{t('nucleo.desktop.sobre.o_que')}</p>
      <p>{t('nucleo.desktop.sobre.codigo', { endereco: LINKS.codigo.replace(/^https:\/\//, '') })}</p>
      <p>{t('nucleo.desktop.sobre.quem')}</p>
      <AvisoBeta t={t} />
    </div>
  );
}
