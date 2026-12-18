// SPDX-License-Identifier: MPL-2.0

/**
 * A JANELA DO NOTAS NO CASTELO (X7-4; `docs/notas/PLANO.md` §3 e §10.5): sentar num banco, numa carteira ou na mesa de
 * leitura abre, por cima do jogo, a `TelaDasNotas` do pacote com o mesmo caderno do app `ekfrase.com/notas/` e do Writer
 * (`@ekfrase/notas/navegador`), já com uma nota nova (a que sair vazia some ao levantar, P2); a tecla N abre a mesma janela
 * em pé, na lista. Com a conta, as notas da pessoa (e as de sem conta deste navegador vão para ela); sem conta (ou sem as
 * chaves abertas aqui), as notas só deste aparelho, com o aviso. O "virou ideia" leva ao Writer.
 *
 * Carrega sob demanda (`import()` em `main.tsx`): o Yjs e o CodeMirror ficam fora do pacote do castelo. Teclado: a janela
 * prende o foco (Tab circula), Esc fecha (e levanta), menos com uma janela de dentro ou um menu aberto, que o mesmo Esc
 * fecha. No celular, a folha de baixo; no PC, à direita: a casca diz ao jogo quanto ela cobre (`aoMedir`).
 */
import { ChavesNesteAparelho, IconeFechar, chaves, noApp, type T } from '@ekfrase/interface';
import { levarParaAConta, ligarDaConta, ligarSemConta, temNotasSemConta, type NotasLigadas } from '@ekfrase/notas/navegador';
import { TelaDasNotas, esperarAsNotas, type Vista } from '@ekfrase/notas/tela';
import { useEffect, useRef, useState } from 'preact/hooks';
import './janela-notas.css';

export interface PropsDaJanela {
  readonly t: T;
  readonly idioma: string;
  /** A conta de agora (o id), ou null. */
  readonly conta: string | null;
  /** Sentada (o X diz "Levantar") ou em pé, pela tecla N ("Fechar"). */
  readonly sentado: boolean;
  /** A cada número novo (maior que 0), uma nota nova: sentar. */
  readonly nova: number;
  readonly fechar: () => void;
  /** Quanto da tela do jogo a janela cobre (px de tela): a câmera põe a pessoa no resto. */
  readonly aoMedir: (m: { direita: number; embaixo: number }) => void;
}

/** A ideia que uma nota virou mora no Writer (o "virar ideia" só existe lá). */
const linkDaIdeia = (ideia: string): string => `${noApp('writer', 'ideias')}?ideia=${encodeURIComponent(ideia)}`;

/** Um caderno por vez: o de antes fecha antes do próximo abrir (a trava de líder é por pessoa). */
let fila: Promise<unknown> = Promise.resolve();

const FOCAVEIS = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [contenteditable="true"], [tabindex]:not([tabindex="-1"])';

export function JanelaDasNotas({ t, idioma, conta, sentado, nova, fechar, aoMedir }: PropsDaJanela) {
  const caixa = useRef<HTMLElement>(null);
  const [ligado, setLigado] = useState<NotasLigadas | null>(null);
  const [falhou, setFalhou] = useState(false);
  const [levadas, setLevadas] = useState(0);
  const [vista, setVista] = useState<Vista>({ tela: 'lista' });
  // as chaves da conta abriram depois (o kit, o cofre trancado): tenta a conta de novo
  const [vezDasChaves, setVezDasChaves] = useState(0);

  // o caderno, como no app do Notas
  useEffect(() => {
    let vivo = true;
    let atual: NotasLigadas | null = null;
    setFalhou(false);
    fila = fila.then(async () => {
      try {
        let l = conta ? await ligarDaConta() : null;
        if (l && temNotasSemConta()) {
          const n = await levarParaAConta(l.notas).catch(() => 0);
          if (n > 0 && vivo) setLevadas(n);
        }
        if (!l) l = await ligarSemConta();
        atual = l;
        if (vivo) setLigado(l);
        else await l.notas.fechar();
      } catch {
        if (vivo) setFalhou(true);
      }
    });
    return () => {
      vivo = false;
      setLigado(null);
      // a nota que a tela fechou grava (e a nova vazia sai) antes de o caderno fechar
      fila = fila.then(() => esperarAsNotas()).then(() => atual?.notas.fechar());
    };
  }, [conta, vezDasChaves]);

  // as chaves deste aparelho mudaram (abriram, chegaram gerações novas, o aparelho saiu): liga o caderno de novo (FB-0066/0070)
  useEffect(() => {
    if (!conta || !ligado) return;
    const geracoes = chaves.geracoesDesteAparelho().size;
    return chaves.aoMudarChaves(() => {
      const ap = chaves.aparelhoParaDocumentos();
      const ligar = ligado.onde === 'sem-conta' ? ap !== null : ap === null || chaves.geracoesDesteAparelho().size !== geracoes;
      if (ligar) setVezDasChaves((n) => n + 1);
    });
  }, [conta, ligado]);

  // grava o que estava esperando ao sair da página
  useEffect(() => {
    if (!ligado) return;
    const sair = () => void ligado.notas.descarregar();
    addEventListener('pagehide', sair);
    return () => removeEventListener('pagehide', sair);
  }, [ligado]);

  // o teclado: o foco preso na janela (Tab circula) e o Esc que fecha
  useEffect(() => {
    const antes = document.activeElement as HTMLElement | null;
    // a nota nova põe o cursor no texto sozinha; senão, o foco vai para a janela
    const primeiro = setTimeout(() => {
      if (!caixa.current?.contains(document.activeElement)) caixa.current?.focus();
    }, 0);
    const tecla = (e: KeyboardEvent) => {
      const sec = caixa.current;
      if (!sec) return;
      if (e.key === 'Escape') {
        // uma janela de dentro (as pastas, a senha, o confirmar) ou um menu aberto: o mesmo Esc fecha só ela
        if (e.defaultPrevented || sec.querySelector('.ekf-fundo, .ekf-menu-lista')) return;
        e.preventDefault();
        fechar();
        return;
      }
      if (e.key !== 'Tab' || !sec.contains(document.activeElement)) return;
      const raiz = sec.querySelector<HTMLElement>('.ekf-fundo') ?? sec;
      const lista = [...raiz.querySelectorAll<HTMLElement>(FOCAVEIS)].filter((el) => el.getClientRects().length > 0);
      if (!lista.length) return;
      const a = document.activeElement;
      if (e.shiftKey && (a === lista[0] || a === sec)) {
        e.preventDefault();
        lista[lista.length - 1]!.focus();
      } else if (!e.shiftKey && a === lista[lista.length - 1]) {
        e.preventDefault();
        lista[0]!.focus();
      }
    };
    addEventListener('keydown', tecla);
    return () => {
      clearTimeout(primeiro);
      removeEventListener('keydown', tecla);
      if (antes && antes !== document.body && document.contains(antes)) antes.focus?.();
    };
  }, []);

  // quanto a janela cobre do jogo: à direita (PC) ou embaixo (celular)
  useEffect(() => {
    const sec = caixa.current;
    if (!sec) return;
    const medir = () => {
      const tela = document.querySelector('.mapa-castelo')?.getBoundingClientRect();
      if (!tela) return;
      const r = sec.getBoundingClientRect();
      const deLado = r.left > tela.left + tela.width * 0.25;
      aoMedir(deLado ? { direita: Math.max(0, tela.right - r.left), embaixo: 0 } : { direita: 0, embaixo: Math.max(0, tela.bottom - r.top) });
    };
    medir();
    const ro = new ResizeObserver(medir);
    ro.observe(sec);
    addEventListener('resize', medir);
    return () => {
      ro.disconnect();
      removeEventListener('resize', medir);
      aoMedir({ direita: 0, embaixo: 0 });
    };
  }, []);

  const onde = ligado?.onde;
  // com a conta e sem as chaves aqui, o aviso diz o que fazer e abre ali mesmo (FB-0066)
  const aviso =
    conta && onde === 'sem-conta' ? (
      <div class="nt-aviso" role="note">
        <ChavesNesteAparelho t={t} />
      </div>
    ) : onde && onde !== 'nuvem' ? (
      <p class="nt-aviso" role="note">
        {t(onde === 'aparelho' ? 'notas.aviso.aparelho' : 'notas.aviso.sem-conta')}
      </p>
    ) : null;
  const rotulo = t(sentado ? 'castelo.notas.levantar' : 'castelo.notas.fechar');

  return (
    <section ref={caixa} class="janela-notas" role="dialog" aria-modal="true" aria-labelledby="janela-notas-titulo" tabIndex={-1} data-teste="janela-notas">
      <header>
        <h2 id="janela-notas-titulo">{t('castelo.notas.titulo')}</h2>
        <button type="button" class="jn-fechar" title={rotulo} aria-label={rotulo} onClick={fechar}>
          <IconeFechar tamanho={14} />
          <span>{rotulo}</span>
        </button>
      </header>
      <div class="jn-corpo">
        {levadas > 0 && (
          <p class="nt-aviso nt-aviso-ok" role="status">
            {t('notas.aviso.levadas', { count: levadas })}
          </p>
        )}
        {ligado ? (
          <TelaDasNotas t={t} idioma={idioma} notas={ligado.notas} vista={vista} ir={(v) => setVista(v)} aviso={aviso} linkDaIdeia={linkDaIdeia} nova={nova} estreita />
        ) : falhou ? (
          <p class="ekf-erro" role="alert">
            {t('notas.erro.ligar')}
          </p>
        ) : (
          <p class="nt-abrindo" role="status">
            {t('notas.abrindo')}
          </p>
        )}
      </div>
    </section>
  );
}
