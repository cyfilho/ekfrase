// SPDX-License-Identifier: MPL-2.0

import '@fontsource/cormorant-garamond/latin-700.css';
import '@fontsource/cinzel/latin-700.css';
import '@fontsource/atkinson-hyperlegible-next/latin-400.css';
import '@fontsource/atkinson-hyperlegible-next/latin-700.css';
import '@ekfrase/nucleo/estilo/tokens.css';
import '@ekfrase/nucleo/estilo/base.css';
import { aoMudarAparelho, aplicarTema, criarTradutor, iniciarIdioma, montarCatalogo, temaAtual, temaEfetivo } from '@ekfrase/nucleo';
import {
  FormConta,
  FormRedefinir,
  TelaDoCadastro,
  IconeAfastar,
  IconeAproximar,
  IconeBolsa,
  IconeFechar,
  IconeLugar,
  IconePasseio,
  IconeSair,
  LINKS,
  PAGINAS_DO_SITE,
  RodapeEkfrase,
  TopoEkfrase,
  acervo,
  aoMudarEndereco,
  capturarLinks,
  chaves,
  chegouAgora,
  definirAppsDoDesktop,
  definirAtualizacoesDoDesktop,
  gravarPasseio,
  irPara as irAoEndereco,
  jogo as modoJogo,
  ligarAppNoCelular,
  passeioEscolhido,
  ponte,
  site,
  ligarSincroniaPorMidia,
  useConta,
  ouvirDesde,
} from '@ekfrase/interface';
import './castelo.css';
import { render, type ComponentType } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { ACEITA, enderecoDaEntrega, entregar, identificar, quemAbre } from '@ekfrase/arquivo';
import { ConversaBiblioteca, PainelInventario } from './biblioteca';
import { PaginaConta } from './conta';
import { ligarEntrada, type MedidaDaEntrada } from './entrada';
import { PainelContas, PainelEscolas, PainelPedidos } from './equipe';
import { PainelFeedback } from './feedback';
import { SecoesDoInicio } from './inicio';
import { emOrdemDosApps } from './ordem';
import { PAGINAS_LEGAIS, PaginaLegal } from './legal';
import { ParaOndeVamos } from './futuro';
import { ConferirSite } from './conferir';
import { DestaqueDesktop, NoDesktop } from './desktop';
import { Jogo, aoMudarPreferenciaDoJogo, gravarOnde, gravarOndeLocal, gravarZoomLocal, ondeEstava, type Encontro } from './jogo';
import { oferecerApp, sempreAberto } from '@ekfrase/interface/troca-por-midia.ts';
import { lembrarNaSemente, ligarPessoalNoNavegador } from './nucleo-pessoal';
import type { PessoalNoNucleo, PreferenciasPessoais } from './pessoal';
import { AREAS, noPatio } from './central';
import { MapaDoCastelo, type QualMapa } from './mapa';
import { CENAS, TORRES, atualizarBiblioteca, formasDe, hallDe, type Cena, type Objeto, type Ponto } from './mundo';
import { roupaDoAvatar } from './pessoas';
import type { PropsDaJanela } from './janela-notas';
import { AbrirArquivoNoMotor, AppsNoMotor, AtualizacoesNoMotor, BalcaoDoMotor, abrirEndereco, estaInstalado, ligarMotor, noMotor, useListaDoMotor } from './motor';

const tr = criarTradutor(montarCatalogo(import.meta.glob('../../../locales/*/*.json', { eager: true, import: 'default' })));
const t = tr.t;
// instalar no celular (DEC-P092): o ícone "Ekfrase" abre o castelo
ligarAppNoCelular({ app: 'castelo', base: import.meta.env.BASE_URL, producao: import.meta.env.PROD, idioma: () => tr.idioma(), aoTrocarIdioma: (f) => tr.aoTrocar(f) });
const nomeTorre = (id: string) => t(`castelo.lugar.${id}.nome`);
/** O nome de um app da lista do Motor: o da torre, se o castelo o conhece; senão, o `nucleo.app.<id>` (o próprio castelo); senão, o id. */
const nomeDoApp = (id: string) => {
  if (TORRES.some((x) => x.id === id)) return nomeTorre(id);
  const chave = `nucleo.app.${id}`;
  const nome = t(chave);
  return nome === chave ? id : nome;
};
/** O nome de uma cena do castelo central (a faixa do alto). */
const nomeDaCena = (c: Cena): string =>
  c.id === 'castelo' ? t('castelo.cena.castelo') : c.id === 'castelo-retratos' ? t('castelo.cena.retratos') : c.area ? t(`castelo.area.${c.area}.nome`) : '';
/** O rótulo do botão de voltar, pelo lugar para onde ele leva. */
const rotuloVoltar = (para: string): string =>
  para === 'patio' ? 'castelo.voltar' : para === 'castelo' ? 'castelo.voltar_grande_hall' : para.startsWith('castelo-') ? 'castelo.voltar_corredor' : 'castelo.voltar_hall';
/** Quem chega pelo hall pode criar a própria conta? No Vernákula, quem cria é a escola. */
const PODE_CRIAR: Readonly<Record<string, boolean>> = { maker: true, vernakula: false, writer: true, notas: true };

// ---------- endereços ----------

type Rota =
  | { tipo: 'entrada' }
  | { tipo: 'apps' }
  | { tipo: 'passeio'; cena: string }
  | { tipo: 'feedback' }
  | { tipo: 'pedidos' }
  | { tipo: 'escolas' }
  | { tipo: 'painel' }
  | { tipo: 'conta'; inventario: boolean }
  | { tipo: 'redefinir'; codigo: string }
  | { tipo: 'cadastro'; codigo: string }
  | { tipo: 'legal'; pagina: PaginaLegal }
  | { tipo: 'conferir' }
  | { tipo: 'futuro' }
  | { tipo: 'desktop' };

/**
 * O padrão de endereços (DEC-P070, `docs/ENDERECOS.md`; os nomes vêm de `enderecos.ts` de `@ekfrase/interface`):
 * MODO NORMAL, sem `#`: `/` a entrada · `/apps` a lista · `/conta` (Minha conta Ekfrase; `/conta/inventario`) ·
 * `/equipe` (= `/feedback`), `/equipe/pedidos`, `/equipe/escolas` e `/equipe/painel` (a área da equipe) · `/sobre`, `/contato`,
 * `/privacidade` e `/termos` (as páginas do rodapé, `legal.tsx`) · `/conferir` (Conferir este site, `conferir.tsx`, XP) · `/futuro` (Para onde vamos, `futuro.tsx`) · `/desktop` (o Ekfrase Desktop, `desktop.tsx`, X12-5; `/computador` redireciona) · `/redefinir/<código>` (o link do e-mail de senha) ·
 * `/cadastro/<código>` (o link do e-mail de criar conta, confirmar ou trocar o e-mail, de todo app sem tema de e-mail).
 * MODO JOGO, sempre depois do `#`: `/#/patio` os terrenos · `/#/castelo` o Grande Hall · `/#/castelo/<área>` o corredor
 * de uma ala · `/#/castelo/retratos` a Sala dos Retratos · `/#/<app>` o hall do app · `/#/<app>/app` a sala (os apps
 * linkam para cá). A Biblioteca tem hall (`/#/biblioteca`) e o acervo (`/#/biblioteca/app`), os dois sem login.
 * Endereços antigos (`#/torre/<app>[/salas]`, `#/apps`, `#/conta`…) viram os novos sozinhos (`migrarEnderecoAntigo`).
 */
function migrarEnderecoAntigo(): void {
  const h = location.hash.replace(/^#\/?/, '').replace(/\/+$/, '');
  let novo: string | null = null;
  const torre = /^torre\/([a-z-]+)(\/salas)?$/.exec(h);
  if (torre) novo = torre[2] ? modoJogo.sala(torre[1]!) : modoJogo.hall(torre[1]!);
  else if (location.hash && !h) novo = site.inicio;
  else if (h && (PAGINAS_DO_SITE as readonly string[]).includes(h.split('/')[0]!)) novo = site.pagina(h);
  else if (h && location.pathname !== '/') novo = `/#/${h}`;
  if (novo && novo !== location.pathname + location.hash) history.replaceState(history.state, '', novo + location.search);
}
migrarEnderecoAntigo();

/** O endereço é uma página do castelo (a raiz ou uma página do site)? Os outros links (os apps) abrem de verdade. */
const doCastelo = (u: URL): boolean => {
  const p = u.pathname.replace(/^\/+|\/+$/g, '');
  return !p || (PAGINAS_DO_SITE as readonly string[]).includes(p.split('/')[0]!);
};

function rotaDoEndereco(): Rota {
  const h = location.hash.replace(/^#\/?/, '').replace(/\/+$/, '');
  if (h) {
    // modo jogo
    if (h === 'patio') return { tipo: 'passeio', cena: 'patio' };
    // o castelo central (DEC-P073): o Grande Hall, as áreas e a Sala dos Retratos
    const castelo = /^castelo(?:\/([a-z-]+))?$/.exec(h);
    if (castelo) {
      const id = castelo[1] ? `castelo-${castelo[1]}` : 'castelo';
      return { tipo: 'passeio', cena: CENAS[id] ? id : 'castelo' };
    }
    const torre = /^([a-z-]+)(\/app)?$/.exec(h);
    if (torre) {
      const app = torre[1]!;
      if (torre[2] && CENAS[app]) return { tipo: 'passeio', cena: app };
      if (CENAS[hallDe(app)]) return { tipo: 'passeio', cena: hallDe(app) };
      if (CENAS[app]?.livre) return { tipo: 'passeio', cena: app };
    }
    return { tipo: 'passeio', cena: 'patio' };
  }
  // modo normal
  const c = location.pathname.replace(/^\/+|\/+$/g, '');
  if (c === 'apps') return { tipo: 'apps' };
  const legal = PAGINAS_LEGAIS.find((x) => x === c);
  if (legal) return { tipo: 'legal', pagina: legal };
  if (c === 'conferir') return { tipo: 'conferir' };
  if (c === 'futuro') return { tipo: 'futuro' };
  if (c === 'desktop' || c === 'computador') return { tipo: 'desktop' };
  if (c === 'feedback' || c === 'equipe') return { tipo: 'feedback' };
  if (c === 'equipe/pedidos') return { tipo: 'pedidos' };
  if (c === 'equipe/escolas') return { tipo: 'escolas' };
  if (c === 'equipe/painel') return { tipo: 'painel' };
  if (c === 'conta' || c === 'conta/inventario') return { tipo: 'conta', inventario: c !== 'conta' };
  const red = /^redefinir\/([a-f0-9]{16,128})$/.exec(c);
  if (red) return { tipo: 'redefinir', codigo: red[1]! };
  const cad = /^cadastro\/([a-f0-9]{64})$/.exec(c);
  if (cad) return { tipo: 'cadastro', codigo: cad[1]! };
  return { tipo: 'entrada' };
}

function enderecoDaCena(cena: string): string {
  const c = CENAS[cena];
  if (!c || c.tipo === 'patio') return modoJogo.patio;
  if (c.tipo === 'castelo') return modoJogo.castelo(c.id === 'castelo' ? '' : c.id.replace(/^castelo-/, ''));
  return c.tipo === 'hall' || (c.livre && !CENAS[hallDe(c.app!)]) ? modoJogo.hall(c.app!) : modoJogo.sala(c.app!);
}

/** Onde a pessoa aparece ao trocar de cena pelo endereço (voltar do navegador, botões). */
function chegadaEntre(de: string, para: string): Ponto | null {
  const a = CENAS[de];
  const b = CENAS[para];
  if (!a || !b) return null;
  // sair (salas → hall, hall → pátio, Biblioteca → pátio): na frente da porta de onde saiu
  if (a.saida?.cena === b.id) return a.saida.chegada;
  return null;
}

/**
 * Ligar o modo jogo a partir da página inicial (a entrada ou a lista) leva ao PÁTIO, que é a página
 * inicial do modo jogo (FB-0006). Dentro de um app, o botão do app leva à torre dele.
 */
const ENDERECO_DO_JOGO = modoJogo.patio;

/**
 * Onde a pessoa aparece ao abrir uma cena: no ladrilho onde parou, se for a mesma cena; no pátio,
 * vindo de dentro de uma torre (da última vez), na frente da porta dessa torre.
 */
function chegadaInicial(cena: string): Ponto | null {
  const onde = ondeEstava();
  if (!onde) return null;
  if (onde.cena === cena) return { x: onde.x, y: onde.y };
  // nos terrenos, vindo de dentro do castelo (ou de um app): na frente da porta do castelo ou da construção do app
  const de = CENAS[onde.cena];
  if (cena === 'patio' && de && de.tipo !== 'patio') return noPatio(de.app ?? '')?.acesso ?? null;
  return null;
}

// Quem chega a ekfrase.com (sem endereço) e da última vez estava no modo jogo volta direto para ele (ao pátio).
if (chegouAgora() && !location.hash.replace(/^#\/?/, '') && location.pathname === '/' && passeioEscolhido() === 'sim') history.replaceState(null, '', ENDERECO_DO_JOGO);

// os links do castelo trocam de página sem recarregar (o desenho do castelo não começa de novo)
capturarLinks(doCastelo);
// no Motor desktop (X12-3), os links dos apps vão ao Motor: o instalado abre, o outro mostra o balcão "Instalar" (no site, nada)
// D2: no Motor, as atualizações moram no menu do Desktop (o topo de todo app), e o castelo dá o painel
if (ligarMotor(() => TORRES.map((x) => x.id))) {
  definirAtualizacoesDoDesktop(() => <AtualizacoesNoMotor t={t} nome={nomeDoApp} idioma={tr.idioma()} />);
  // D2b: a lista dos apps no menu do Desktop (instalar, abrir, atualizar, desinstalar)
  definirAppsDoDesktop(() => <AppsNoMotor t={t} nome={nomeDoApp} idioma={tr.idioma()} />);
}

function useRota(): Rota {
  const [r, setR] = useState(rotaDoEndereco());
  useEffect(() => {
    return aoMudarEndereco(() => {
      migrarEnderecoAntigo();
      setR(rotaDoEndereco());
    });
  }, []);
  return r;
}

function useTema(): boolean {
  const [escuro, setEscuro] = useState(temaEfetivo() === 'escuro');
  useEffect(() => {
    const ver = () => setEscuro(temaEfetivo() === 'escuro');
    const obs = new MutationObserver(ver);
    obs.observe(document.documentElement, { attributes: true, attributeFilter: ['data-tema'] });
    const parar = aoMudarAparelho(ver);
    return () => {
      obs.disconnect();
      parar();
    };
  }, []);
  return escuro;
}

// ---------- a casca ----------

function App() {
  const rota = useRota();
  const { conta, carregando } = useConta();
  const [, setVersao] = useState(0);
  const [chavesDaqui, setChavesDaqui] = useState(chaves.marcaDasChavesDaqui);
  const pessoalRef = useRef<PessoalNoNucleo | null>(null);
  const aplicandoRemoto = useRef(false);
  const contaRef = useRef<string | null>(null);
  contaRef.current = !carregando && conta ? String(conta.id) : null;
  /** Este aparelho mudou uma preferência: vai ao `pessoal` e à semente da conta (RA-5/B1; também com o cofre trancado). */
  const mudouAqui = (parcial: Partial<PreferenciasPessoais>) => {
    if (contaRef.current) lembrarNaSemente(contaRef.current, parcial);
    pessoalRef.current?.atualizar(parcial);
  };

  useEffect(() => tr.aoTrocar(() => setVersao((n) => n + 1)), []);
  useEffect(() => ouvirDesde(chavesDaqui, chaves.marcaDasChavesDaqui, chaves.aoMudarChaves, () => setChavesDaqui(chaves.marcaDasChavesDaqui())), []);

  // X10: preferências privadas da pessoa no documento `pessoal` cifrado no núcleo
  useEffect(() => {
    if (carregando || !conta) {
      if (pessoalRef.current) {
        const p = pessoalRef.current;
        pessoalRef.current = null;
        void p.fechar();
      }
      return;
    }
    let ativo = true;
    let ligada: PessoalNoNucleo | null = null;
    const aplicar = (p: PreferenciasPessoais) => {
      aplicandoRemoto.current = true;
      try {
        let mudou = false;
        if (p.tema && p.tema !== temaAtual()) aplicarTema(p.tema);
        if (p.idioma && p.idioma !== tr.idioma()) tr.trocarIdioma(p.idioma);
        if (p.passeio && p.passeio !== passeioEscolhido()) {
          gravarPasseio(p.passeio === 'sim');
          mudou = true;
        }
        if (typeof p.faixa === 'boolean') {
          const antes = lerFaixaLocal();
          if (antes !== p.faixa) gravarFaixaLocal(p.faixa);
        }
        if (typeof p.zoom === 'number') gravarZoomLocal(p.zoom);
        if (p.onde !== undefined) gravarOndeLocal(p.onde);
        if (mudou) setVersao((n) => n + 1);
      } finally {
        aplicandoRemoto.current = false;
      }
    };

    const pararIdioma = tr.aoTrocar(() => {
      if (!aplicandoRemoto.current) mudouAqui({ idioma: tr.idioma() });
    });
    const obsTema = new MutationObserver(() => {
      if (!aplicandoRemoto.current) mudouAqui({ tema: temaAtual() });
    });
    obsTema.observe(document.documentElement, { attributes: true, attributeFilter: ['data-tema'] });
    const pararJogo = aoMudarPreferenciaDoJogo((d) => {
      if (!aplicandoRemoto.current) mudouAqui(d);
    });
    // o `onde` que espera (RA-5/B2) vai ao sair e com a aba escondida (no celular, o `pagehide` pode não vir)
    const aoSairPagina = () => void pessoalRef.current?.descarregar();
    const aoEsconder = () => document.visibilityState === 'hidden' && aoSairPagina();
    addEventListener('pagehide', aoSairPagina);
    document.addEventListener('visibilitychange', aoEsconder);

    let pararPessoal: (() => void) | null = null;
    let pararTroca: (() => void) | null = null;
    void ligarPessoalNoNavegador(String(conta.id)).then((res) => {
      if (!ativo) {
        if (res) void res.pessoal.fechar();
        return;
      }
      if (!res) return;
      ligada = res.pessoal;
      pararTroca = oferecerApp(sempreAberto(res.troca));
      pessoalRef.current = ligada;
      aplicar(ligada.ler());
      pararPessoal = ligada.aoMudar((novo) => {
        if (ativo) aplicar(novo);
      });
    });

    return () => {
      ativo = false;
      pararIdioma();
      obsTema.disconnect();
      pararJogo();
      removeEventListener('pagehide', aoSairPagina);
      document.removeEventListener('visibilitychange', aoEsconder);
      pararPessoal?.();
      pararTroca?.();
      if (pessoalRef.current === ligada) pessoalRef.current = null;
      if (ligada) void ligada.descarregar().then(() => ligada?.fechar());
    };
  }, [conta?.id, carregando, chavesDaqui]);

  const [lista, setLista] = useState(false);
  const [bolsa, setBolsa] = useState(false);
  const passeando = rota.tipo === 'passeio';
  useEffect(() => {
    if (rota.tipo === 'passeio') {
      gravarPasseio(true);
      mudouAqui({ passeio: 'sim' });
    }
    if (rota.tipo === 'apps') {
      gravarPasseio(false);
      mudouAqui({ passeio: 'nao' });
    }
    if (rota.tipo !== 'passeio') {
      setLista(false);
      setBolsa(false);
    }
  }, [rota.tipo]);

  // no hall ou nas salas de um app, desligar o modo jogo leva à tela inicial do próprio app
  const appDaCena = rota.tipo === 'passeio' ? CENAS[rota.cena]?.app : undefined;
  const desligarEm = appDaCena ? (formasDe(appDaCena).inicio ?? `/${appDaCena}/`) : undefined;
  const rotuloModo = appDaCena
    ? t('castelo.passeio.desligar_app', { nome: nomeTorre(appDaCena) })
    : t(passeando ? 'castelo.passeio.desligar' : 'castelo.passeio.ligar');

  // FB-0019: sair do castelo (no pátio) ou voltar (no hall, nas salas, na Biblioteca) fica no topo,
  // à esquerda dos botões-ícone
  const cenaAtual = rota.tipo === 'passeio' ? CENAS[rota.cena] : undefined;
  const sair = cenaAtual
    ? cenaAtual.tipo === 'patio'
      ? { href: site.inicio, rotulo: t('castelo.sair_castelo') }
      : { href: enderecoDaCena(cenaAtual.saida?.cena ?? 'patio'), rotulo: t(rotuloVoltar(cenaAtual.saida?.cena ?? 'patio')) }
    : null;

  const antes = (
    <>
      {sair && (
        <a class="botao pequeno botao-sair" href={sair.href} title={sair.rotulo} aria-label={sair.rotulo}>
          <IconeSair />
          <span>{sair.rotulo}</span>
        </a>
      )}
      {passeando && (
        <>
          <button type="button" class="ekf-icone botao-zoom" title={t('castelo.zoom.mais')} aria-label={t('castelo.zoom.mais')} onClick={() => jogoAberto?.zoom(1)}>
            <IconeAproximar />
          </button>
          <button type="button" class="ekf-icone botao-zoom" title={t('castelo.zoom.menos')} aria-label={t('castelo.zoom.menos')} onClick={() => jogoAberto?.zoom(-1)}>
            <IconeAfastar />
          </button>
        </>
      )}
      {passeando && rota.cena === 'patio' && (
        <button
          type="button"
          class="ekf-icone"
          title={t('castelo.lugares.titulo')}
          aria-label={t('castelo.lugares.titulo')}
          aria-expanded={lista}
          aria-controls="lugares"
          onClick={() => setLista(!lista)}
        >
          <IconeLugar />
        </button>
      )}
      {passeando && (
        <button
          type="button"
          class="ekf-icone"
          title={t('nucleo.inventario.titulo')}
          aria-label={t('nucleo.inventario.titulo')}
          aria-expanded={bolsa}
          onClick={() => (setBolsa(!bolsa), setLista(false))}
        >
          <IconeBolsa />
        </button>
      )}
      <a
        class="ekf-icone"
        href={desligarEm ?? (passeando ? site.apps : ENDERECO_DO_JOGO)}
        aria-pressed={passeando}
        title={rotuloModo}
        aria-label={rotuloModo}
        onClick={() => {
          if (desligarEm) {
            gravarPasseio(false);
            mudouAqui({ passeio: 'nao' });
          }
        }}
      >
        <IconePasseio />
      </a>
    </>
  );

  return (
    <div class={`castelo rota-${rota.tipo}${noMotor() ? ' no-motor' : ''}`}>
      <TopoEkfrase t={t} tr={tr} app="castelo" antes={antes} entrar />
      {rota.tipo === 'entrada' && <Entrada />}
      {rota.tipo === 'apps' && <ListaApps />}
      {rota.tipo === 'passeio' && <Passeio cena={rota.cena} lista={lista} setLista={setLista} aoMudarFaixa={(v) => mudouAqui({ faixa: v })} />}
      {rota.tipo === 'feedback' && <PainelFeedback t={t} />}
      {rota.tipo === 'pedidos' && <PainelPedidos t={t} />}
      {rota.tipo === 'escolas' && <PainelEscolas t={t} />}
      {rota.tipo === 'painel' && <PainelContas t={t} />}
      {rota.tipo === 'conta' && <PaginaConta t={t} idioma={tr.idioma()} inventario={rota.inventario} />}
      {bolsa && passeando && <PainelInventario t={t} idioma={tr.idioma()} fechar={() => setBolsa(false)} />}
      {rota.tipo === 'redefinir' && <Redefinir codigo={rota.codigo} />}
      {rota.tipo === 'cadastro' && (
        <main class="portal estreito">
          <section class="painel">
            <TelaDoCadastro t={t} codigo={rota.codigo} idioma={tr.idioma()} app="ekfrase" />
          </section>
        </main>
      )}
      {rota.tipo === 'legal' && <PaginaLegal t={t} pagina={rota.pagina} />}
      {rota.tipo === 'conferir' && <ConferirSite t={t} />}
      {rota.tipo === 'futuro' && <ParaOndeVamos t={t} />}
      {rota.tipo === 'desktop' && <NoDesktop t={t} />}
      {rota.tipo !== 'passeio' && <RodapeEkfrase t={t} familia={false} completo />}
      <BalcaoDoMotor t={t} nome={(id) => (TORRES.some((x) => x.id === id) ? nomeTorre(id) : id)} idioma={tr.idioma()} />
    </div>
  );
}

// ---------- a entrada (a página inicial) ----------

function Entrada() {
  const escuro = useTema();
  const motor = noMotor();
  const caixa = useRef<HTMLDivElement>(null);
  const tela = useRef<HTMLCanvasElement>(null);
  // o portão animado (PI-1; no Desktop, D3, ocupa a janela inteira com o caminho e a vegetação até embaixo):
  // no servidor de desenvolvimento, `window.__entrada` diz o custo por quadro (para os roteiros de conferência)
  const medir = import.meta.env.DEV ? (m: MedidaDaEntrada) => void ((window as unknown as { __entrada?: MedidaDaEntrada }).__entrada = { ...m }) : undefined;
  useEffect(() => (caixa.current && tela.current ? ligarEntrada(caixa.current, tela.current, escuro, medir, motor) : undefined), [escuro, motor]);
  const escolha = passeioEscolhido();
  const escolhas = (
    <div class="entrada-escolhas">
      <a class={escolha === 'sim' ? 'escolha-nav lembrada' : 'escolha-nav'} href={ENDERECO_DO_JOGO}>
        <IconePasseio tamanho={36} />
        <span>
          <strong>{t('castelo.entrada.passear')}</strong>
          <small>{t('castelo.entrada.passear.texto')}</small>
        </span>
      </a>
      <a class={escolha === 'nao' ? 'escolha-nav lembrada' : 'escolha-nav'} href={site.apps}>
        <IconeLugar tamanho={36} />
        <span>
          <strong>{t('castelo.entrada.lista')}</strong>
          <small>{t('castelo.entrada.lista.texto')}</small>
        </span>
      </a>
    </div>
  );
  // D3: no Ekfrase Desktop (o Motor), o castelo da entrada ocupa a tela inteira e embaixo fica só a caixa de escolha
  if (motor) {
    return (
      <main class="entrada entrada-desktop" data-teste="entrada-desktop">
        <div class="entrada-quadro" ref={caixa}>
          <canvas ref={tela} role="img" aria-label={t('castelo.entrada.arte')} />
        </div>
        <section class="entrada-texto entrada-caixa-desktop">
          <h2>{t('castelo.entrada.como')}</h2>
          {escolhas}
        </section>
      </main>
    );
  }
  return (
    <main class="entrada">
      <div class="entrada-quadro" ref={caixa}>
        <canvas ref={tela} role="img" aria-label={t('castelo.entrada.arte')} />
      </div>
      <section class="entrada-texto">
        <h1>Ekfrase</h1>
        <p class="lema">{t('castelo.entrada.lema')}</p>
        <p>{t('castelo.entrada.texto')}</p>
        <h2>{t('castelo.entrada.como')}</h2>
        {escolhas}
        {escolha && <p class="dica">{t('castelo.entrada.lembrada')}</p>}
      </section>
      <SecoesDoInicio t={t} escuro={escuro} nome={nomeTorre} escolhas={escolhas} idioma={tr.idioma()} />
    </main>
  );
}

// ---------- a lista de apps (sem passeio) ----------

function ListaApps() {
  // no Motor: no lugar dos cartões, a lista dos apps com Instalar, Abrir, Atualizar e Desinstalar (D2b, a mesma do menu do
  // Desktop); o arquivo .ekfr abre pelo diálogo do sistema e o Motor entrega ao app dono (D2)
  useListaDoMotor();
  const motor = noMotor();
  return (
    <main class="portal">
      <h1>{t('castelo.portal.titulo')}</h1>
      <p class="lema">{t('castelo.portal.lema')}</p>
      {!motor && <DestaqueDesktop t={t} />}
      {!motor && <AbrirArquivo />}
      {motor && <AbrirArquivoNoMotor t={t} nome={nomeDoApp} />}
      {motor && <AppsNoMotor t={t} nome={nomeDoApp} idioma={tr.idioma()} />}
      {/* os disponíveis primeiro, depois os que virão, cada grupo em ordem alfabética; a descrição só com o cartão aberto
          (pedido do Alcy, 20/12/2026) */}
      {!motor && <ul class="cartoes">
        {emOrdemDosApps(TORRES, (x) => nomeTorre(x.id), (x) => x.estado === 'aberta', tr.idioma()).map((x) => (
          <li key={x.id} class="painel cartao" style={{ borderTopColor: x.bandeira }}>
            <details class="retratil">
              <summary>
                <h2>{nomeTorre(x.id)}</h2>
              </summary>
              <p>{t(`castelo.lugar.${x.id}.texto`)}</p>
            </details>
            {x.estado === 'aberta' ? (
              <a class="botao principal" href={`/${x.id}/`}>
                {t('castelo.lugares.entrar')}
              </a>
            ) : (
              <p class="obras">{t('castelo.estado.obras')}</p>
            )}
          </li>
        ))}
      </ul>}
    </main>
  );
}

/**
 * O roteador de arquivos do site (o mesmo papel do Motor desktop): lê o envelope do `.ekfr`, acha no
 * registro o app que abre e entrega o arquivo a ele (`/<app>/app/abrir/<chave>`). docs/formato-ekfr.md
 */
function AbrirArquivo() {
  const [erro, setErro] = useState('');
  const abrir = async (f: File) => {
    setErro('');
    const bytes = new Uint8Array(await f.arrayBuffer());
    const id = identificar(bytes);
    if (!id.ok) return setErro(t(`castelo.arquivo.erro.${id.erro}`));
    const q = quemAbre(id.envelope);
    if (!q.app) return setErro(t(`castelo.arquivo.erro.${q.motivo}`, { app: id.envelope.app }));
    location.href = enderecoDaEntrega(q.app.endereco, await entregar(bytes, f.name));
  };
  return (
    <div class="abrir-arquivo">
      <label class="botao">
        {t('castelo.arquivo.abrir')}
        <input
          type="file"
          accept={ACEITA}
          class="so-leitor"
          onChange={(e) => {
            const f = e.currentTarget.files?.[0];
            e.currentTarget.value = '';
            if (f) void abrir(f);
          }}
        />
      </label>
      <small class="dica">{t('castelo.arquivo.dica')}</small>
      {erro && (
        <p class="erro" role="alert">
          {erro}
        </p>
      )}
    </div>
  );
}

// ---------- o passeio ----------

const CHAVE_FAIXA = 'ekfrase.castelo.faixa';
const ouvintesFaixa = new Set<(v: boolean) => void>();

function lerFaixaLocal(): boolean {
  try {
    return localStorage.getItem(CHAVE_FAIXA) !== 'fechada';
  } catch {
    return true;
  }
}

function gravarFaixaLocal(v: boolean): void {
  try {
    if (v) localStorage.removeItem(CHAVE_FAIXA);
    else localStorage.setItem(CHAVE_FAIXA, 'fechada');
  } catch {
    // sem armazenamento: vale até recarregar
  }
  for (const f of ouvintesFaixa) f(v);
}

/** A faixa de ajuda do passeio: quem fechou não a vê mais (neste aparelho e no `pessoal` da conta). */
function useFaixa(aoMudar?: (v: boolean) => void): [boolean, (v: boolean) => void] {
  const [aberta, setAberta] = useState(lerFaixaLocal);
  useEffect(() => {
    ouvintesFaixa.add(setAberta);
    return () => void ouvintesFaixa.delete(setAberta);
  }, []);
  return [
    aberta,
    (v) => {
      setAberta(v);
      gravarFaixaLocal(v);
      aoMudar?.(v);
    },
  ];
}

/** O jogo aberto agora (os botões de zoom do topo, que moram fora do `Passeio`, falam com ele). */
let jogoAberto: Jogo | null = null;

/** A janela do Notas (X7-4) chega só quando a pessoa senta ou aperta N: o Yjs e o CodeMirror ficam fora do pacote do castelo. */
let janelaDasNotas: Promise<ComponentType<PropsDaJanela>> | null = null;
const carregarJanelaDasNotas = () => (janelaDasNotas ??= import('./janela-notas').then((m) => m.JanelaDasNotas));

function Passeio({ cena, lista, setLista, aoMudarFaixa }: { cena: string; lista: boolean; setLista: (v: boolean) => void; aoMudarFaixa?: (v: boolean) => void }) {
  const tela = useRef<HTMLCanvasElement>(null);
  const jogo = useRef<Jogo | null>(null);
  const atual = useRef(cena);
  const [encontro, setEncontro] = useState<Encontro | null>(null);
  const [fala, setFala] = useState(1);
  // o mapa aberto: o dos terrenos (lá fora) ou o do castelo por dentro (no Grande Hall)
  const [mapa, setMapa] = useState<QualMapa | null>(null);
  const { conta, carregando } = useConta();
  const escuro = useTema();
  const c = CENAS[cena]!;
  // X7-4: a janela do Notas (sentada: uma nota nova a cada vez que senta; em pé, pela tecla N: a lista)
  const [notas, setNotas] = useState<{ sentado: boolean; nova: number } | null>(null);
  const [JanelaNotas, setJanelaNotas] = useState<ComponentType<PropsDaJanela> | null>(null);
  const novas = useRef(0);
  const abrirNotas = (sentado: boolean) => {
    void carregarJanelaDasNotas().then(
      (J) => setJanelaNotas(() => J),
      () => setNotas(null),
    );
    if (sentado) setNotas({ sentado: true, nova: ++novas.current });
    else
      setNotas((n) => {
        // já aberta: o N leva o foco para ela
        if (n) document.querySelector<HTMLElement>('.janela-notas')?.focus();
        return n ?? { sentado: false, nova: 0 };
      });
  };
  const fecharNotas = () => {
    setNotas(null);
    jogo.current?.levantar();
  };

  // salas sem login: volta ao hall e já mostra a porta (com o formulário de entrar); a Biblioteca é livre
  useEffect(() => {
    if (c.tipo === 'salas' && !c.livre && !carregando && !conta) {
      const porta = CENAS[hallDe(c.app!)]!.objetos.find((o) => o.papel === 'salas');
      irAoEndereco(modoJogo.hall(c.app!), { substituir: true });
      if (porta) setTimeout(() => setEncontro({ tipo: 'objeto', objeto: porta }), 50);
    }
  }, [cena, carregando, conta]);

  useEffect(() => {
    const j = new Jogo(
      tela.current!,
      temaEfetivo() === 'escuro',
      cena,
      chegadaInicial(cena),
      (e) => {
        // a placa da estrada abre a lista de Lugares direto (FB-0015)
        if (e?.tipo === 'objeto' && e.objeto.papel === 'lugares') {
          setEncontro(null);
          setLista(true);
          return;
        }
        setEncontro(e);
        setFala(1);
      },
      nomeTorre,
      (nova, entrou) => {
        if (!nova) {
          // desceu a estrada: saiu do castelo (da próxima vez, começa na chegada)
          gravarOnde(null);
          irAoEndereco(site.inicio);
          return;
        }
        atual.current = nova;
        // entrou sozinho pela porta do castelo (A2-6b): como o botão Entrar, empilha (o Voltar do navegador sai)
        if (entrou) {
          setEncontro(null);
          irAoEndereco(enderecoDaCena(nova));
        } else irAoEndereco(enderecoDaCena(nova), { substituir: true });
      },
      // as placas: a classe da CDD nas estantes da Biblioteca, o nome do app nas portas do hall dela
      (o) => (o.classe ? `${o.classe} ${t(`biblioteca.cdd.${o.classe}.curto`)}` : o.porta ? t(`castelo.porta.${o.porta}.nome`) : placaDoCastelo(o)),
    );
    j.aoNotas = abrirNotas;
    // levantou (uma seta, um toque fora do banco, trocou de cena): a janela de quem estava sentado fecha (a nota grava)
    j.aoLevantar = () => setNotas((n) => (n?.sentado ? null : n));
    jogo.current = j;
    jogoAberto = j;
    // para conferir a arte (scripts/browser-check.mjs): só no servidor de desenvolvimento
    if (import.meta.env.DEV) (window as unknown as { jogo?: Jogo }).jogo = j;
    return () => {
      j.parar();
      jogo.current = null;
      if (jogoAberto === j) jogoAberto = null;
    };
  }, []);

  useEffect(() => jogo.current?.trocarTema(escuro), [escuro]);

  // FB-0021 e DEC-P058: a Biblioteca só tem as estantes das classes da CDD com livros (o prédio cresce com o acervo)
  useEffect(() => {
    if (cena !== 'biblioteca') return;
    void acervo.carregarCatalogo().then((livros) => {
      if (atualizarBiblioteca(acervo.classesComLivros(livros))) jogo.current?.recarregarCena('biblioteca');
    });
  }, [cena]);

  // o personagem da conta Ekfrase (sem conta, o viajante de sempre)
  useEffect(() => {
    if (!conta) {
      jogo.current?.trocarRoupa(null);
      return;
    }
    const vestir = (p: ponte.Perfil | null) => jogo.current?.trocarRoupa(p?.avatar ? roupaDoAvatar(p.avatar) : null);
    void ponte.verPerfil().then(vestir);
    return ponte.aoMudarPerfil(vestir);
  }, [conta?.id]);

  // o endereço manda na cena (voltar do navegador sai da torre)
  useEffect(() => {
    if (atual.current === cena) return;
    const chegada = chegadaEntre(atual.current, cena);
    atual.current = cena;
    jogo.current?.irParaCena(cena, chegada);
    setEncontro(null);
  }, [cena]);

  const irPara = (nova: string) => {
    setEncontro(null);
    setMapa(null);
    irAoEndereco(enderecoDaCena(nova));
  };

  // conversa aberta: Enter aperta o botão principal (Entrar, Próxima…) e Esc fecha
  useEffect(() => {
    if (!encontro && !lista && !mapa) return;
    const tecla = (ev: KeyboardEvent) => {
      const alvo = ev.target as HTMLElement | null;
      if (ev.key === 'Escape') {
        ev.preventDefault();
        setEncontro(null);
        setLista(false);
        setMapa(null);
        (document.activeElement as HTMLElement | null)?.blur?.();
      } else if (ev.key === 'Enter' && encontro && !alvo?.closest?.('input, select, textarea, button, a, form')) {
        const principal = document.querySelector<HTMLElement>('.dialogo .botao.principal:not([disabled])');
        if (principal) {
          ev.preventDefault();
          principal.click();
        }
      }
    };
    addEventListener('keydown', tecla);
    return () => removeEventListener('keydown', tecla);
  }, [encontro, lista, mapa]);

  const app = c.app;
  const [faixa, setFaixa] = useFaixa(aoMudarFaixa);
  return (
    <main class="palco">
      <canvas ref={tela} class="mapa-castelo" role="img" aria-label={t('castelo.canvas.rotulo')} />
      {/* FB-0019: a faixa de ajuda (no pátio) e o nome do lugar (nas torres) se fecham; sair e voltar ficam no topo */}
      {faixa && (
        <div class={c.tipo === 'patio' ? 'faixa-patio' : 'faixa-torre'} style={c.tipo === 'patio' ? undefined : { borderColor: c.cor }}>
          {c.tipo === 'patio' ? (
            <p class="ajuda">{t('castelo.ajuda')}</p>
          ) : (
            <strong>{c.tipo === 'castelo' ? nomeDaCena(c) : c.livre ? nomeTorre(app!) : t(c.tipo === 'hall' ? 'castelo.hall.titulo' : 'castelo.salas.titulo', { nome: nomeTorre(app!) })}</strong>
          )}
          <button type="button" class="faixa-fechar" title={t('castelo.faixa.fechar')} aria-label={t('castelo.faixa.fechar')} onClick={() => setFaixa(false)}>
            <IconeFechar tamanho={14} />
          </button>
        </div>
      )}

      {encontro && (
        <section class="dialogo painel" role="dialog" aria-live="polite" aria-labelledby="dialogo-titulo">
          {cena === 'biblioteca' && (encontro.tipo === 'guia' || encontro.objeto.papel === 'bibliotecaria' || encontro.objeto.papel === 'estante') ? (
            <ConversaBiblioteca
              t={t}
              idioma={tr.idioma()}
              classe={encontro.tipo === 'objeto' ? encontro.objeto.classe : undefined}
              fechar={() => setEncontro(null)}
            />
          ) : encontro.tipo === 'guia' ? (
            <Guia cena={cena} fala={fala} setFala={setFala} lista={() => setLista(true)} mapa={() => (setEncontro(null), setMapa('dentro'))} fechar={() => setEncontro(null)} />
          ) : (
            <Conversa o={encontro.objeto} cena={cena} logado={Boolean(conta)} entrar={irPara} mapa={() => (setEncontro(null), setMapa(c.tipo === 'patio' ? 'fora' : 'dentro'))} fechar={() => setEncontro(null)} />
          )}
        </section>
      )}

      {mapa && <MapaDoCastelo t={t} nomeApp={nomeTorre} ir={irPara} fechar={() => setMapa(null)} qual={mapa} />}

      {notas && JanelaNotas && (
        <JanelaNotas
          t={t}
          idioma={tr.idioma()}
          conta={conta ? String(conta.id) : null}
          sentado={notas.sentado}
          nova={notas.nova}
          fechar={fecharNotas}
          aoMedir={(m) => jogo.current?.margem(m)}
        />
      )}

      {lista && c.tipo === 'patio' && (
        <nav id="lugares" class="lugares painel" aria-labelledby="lugares-titulo">
          <h2 id="lugares-titulo">{t('castelo.lugares.titulo')}</h2>
          <ul>
            {TORRES.map((x) => (
              <li key={x.id}>
                <span class="faixa" style={{ background: x.bandeira }} aria-hidden="true" />
                <div>
                  <strong>{nomeTorre(x.id)}</strong>
                  <small>{t(`castelo.estado.${x.estado}`)}</small>
                </div>
                <div class="acoes">
                  {x.estado === 'aberta' && (
                    <button type="button" class="botao pequeno principal" onClick={() => (setLista(false), x.cena ? irPara(x.cena) : abrirEndereco(x.endereco!))}>
                      {t('castelo.lugares.entrar')}
                    </button>
                  )}
                  <button
                    type="button"
                    class="botao pequeno"
                    onClick={() => {
                      setLista(false);
                      // nos terrenos: a porta do castelo (os apps de dentro) ou a construção do app
                      const o = noPatio(x.id);
                      if (o?.acesso) jogo.current?.irPara(o.acesso, { tipo: 'objeto', objeto: o });
                    }}
                  >
                    {t('castelo.lugares.levar')}
                  </button>
                </div>
              </li>
            ))}
          </ul>
          <button type="button" class="botao" onClick={() => setLista(false)}>
            {t('castelo.fechar')}
          </button>
        </nav>
      )}
    </main>
  );
}

/** A Guardiã do Portão (pátio), a anfitriã do hall (explica o app) ou o zelador do Grande Hall (explica o castelo e abre o mapa). */
function Guia({ cena, fala, setFala, lista, mapa, fechar }: { cena: string; fala: number; setFala: (n: number) => void; lista: () => void; mapa: () => void; fechar: () => void }) {
  const c = CENAS[cena]!;
  const hall = c.tipo === 'hall';
  // no Grande Hall, o morador (o zelador) explica o castelo
  const morador = c.tipo === 'castelo';
  const base = hall ? `castelo.hall.${c.app}.guia` : morador ? 'castelo.morador' : 'castelo.guia';
  const total = hall ? 2 : 3;
  return (
    <>
      <h2 id="dialogo-titulo">{t(hall ? 'castelo.hall.anfitria' : morador ? 'castelo.morador.nome' : 'castelo.guia.nome')}</h2>
      <p>{t(`${base}.${fala}`)}</p>
      <div class="acoes">
        {fala < total ? (
          <button type="button" class="botao principal" onClick={() => setFala(fala + 1)}>
            {t('castelo.proxima')}
          </button>
        ) : morador ? (
          <button type="button" class="botao principal" onClick={mapa}>
            {t('castelo.mapa.abrir')}
          </button>
        ) : (
          !hall && (
            <button type="button" class="botao principal" onClick={lista}>
              {t('castelo.lugares.titulo')}
            </button>
          )
        )}
        <button type="button" class="botao" onClick={fechar}>
          {t('castelo.fechar')}
        </button>
      </div>
    </>
  );
}

/** A conversa ao usar um objeto: torre, a porta das salas, o balcão, ou um objeto das salas (abre o app). */
function Conversa({ o, cena, logado, entrar, mapa, fechar }: { o: Objeto; cena: string; logado: boolean; entrar: (cena: string) => void; mapa: () => void; fechar: () => void }) {
  const app = CENAS[cena]?.app ?? '';
  const doCastelo = conversaDoCastelo(o, entrar, mapa);
  if (doCastelo) return <Simples {...doCastelo} fechar={fechar} />;
  if (o.tipo === 'torre') {
    return (
      <>
        <h2 id="dialogo-titulo">{nomeTorre(o.id)}</h2>
        <p>{t(`castelo.lugar.${o.id}.texto`)}</p>
        {o.estado === 'obras' && <p class="obras">{t('castelo.obras.texto')}</p>}
        <div class="acoes">
          {o.estado === 'aberta' && o.cena && (
            <button type="button" class="botao principal" onClick={() => entrar(o.cena!)}>
              {t('castelo.entrar')}
            </button>
          )}
          {o.estado === 'aberta' && o.endereco && (
            <a class="botao principal" href={o.endereco}>
              {t('castelo.entrar')}
            </a>
          )}
          <button type="button" class="botao" onClick={fechar}>
            {t('castelo.fechar')}
          </button>
        </div>
      </>
    );
  }
  // no Ekfrase Desktop (D2) o balcão não leva ao site: o app abre (ou se instala) pelo Motor
  if (o.papel === 'baixar' && noMotor()) {
    return (
      <>
        <h2 id="dialogo-titulo">{t('castelo.hall.balcao.nome')}</h2>
        <p>{t('castelo.motor.balcao.texto', { nome: nomeDoApp(app) })}</p>
        <div class="acoes">
          <a class="botao principal" href={`/${app}/`}>
            {t(estaInstalado(app) ? 'castelo.motor.balcao.abrir' : 'castelo.motor.instalar')}
          </a>
          <button type="button" class="botao" onClick={fechar}>
            {t('castelo.fechar')}
          </button>
        </div>
      </>
    );
  }
  if (o.papel === 'baixar') {
    const formas = formasDe(app);
    return (
      <>
        <h2 id="dialogo-titulo">{t('castelo.hall.balcao.nome')}</h2>
        {/* a Biblioteca tem texto próprio: é "a" Biblioteca, livre e sem conta (o comum diz "o {nome}", "com a sua conta") */}
        <p>{app === 'biblioteca' ? t('castelo.hall.balcao.texto_biblioteca') : formas.pendrive ? t('castelo.hall.balcao.texto_pendrive', { nome: nomeTorre(app) }) : t('castelo.hall.balcao.texto', { nome: nomeTorre(app) })}</p>
        {/* FB-0021: todo hall oferece usar na nuvem, baixar o app para o computador e o código no GitHub */}
        <div class="acoes">
          <a class="botao principal" href={`/${app}/`}>
            {t('castelo.hall.balcao.nuvem')}
          </a>
          {formas.computador ? (
            <a class="botao" href={formas.computador}>
              {t('nucleo.entrada.computador.baixar')}
            </a>
          ) : (
            <button type="button" class="botao" disabled>
              {t('nucleo.entrada.computador.breve')}
            </button>
          )}
          {formas.pendrive && (
            <a class="botao" href={formas.pendrive}>
              {t('castelo.hall.balcao.pendrive')}
            </a>
          )}
          {LINKS.codigo && (
            <a class="botao" href={LINKS.codigo} target="_blank" rel="noopener">
              {t('castelo.hall.balcao.codigo')}
            </a>
          )}
          <button type="button" class="botao" onClick={fechar}>
            {t('castelo.fechar')}
          </button>
        </div>
      </>
    );
  }
  // as duas portas do hall da Biblioteca (DEC-P058): o acervo (livre, sem login) e o Ekfrase Books (em obras)
  if (o.porta) {
    const base = `castelo.porta.${o.porta}`;
    const aberta = o.estado !== 'obras' && o.cena;
    return (
      <>
        <h2 id="dialogo-titulo">{t(`${base}.nome`)}</h2>
        <p>{t(`${base}.texto`)}</p>
        {!aberta && <p class="obras">{t('castelo.estado.obras')}</p>}
        <div class="acoes">
          {aberta && (
            <button type="button" class="botao principal" onClick={() => entrar(o.cena!)}>
              {t(`${base}.entrar`)}
            </button>
          )}
          <button type="button" class="botao" onClick={fechar}>
            {t('castelo.fechar')}
          </button>
        </div>
      </>
    );
  }
  if (o.papel === 'salas') {
    return (
      <>
        <h2 id="dialogo-titulo">{t('castelo.hall.porta.nome')}</h2>
        {logado ? (
          <>
            <p>{t('castelo.hall.porta.texto', { nome: nomeTorre(app) })}</p>
            <div class="acoes">
              <button type="button" class="botao principal" onClick={() => entrar(o.cena!)}>
                {t('castelo.hall.porta.entrar')}
              </button>
              <button type="button" class="botao" onClick={fechar}>
                {t('castelo.fechar')}
              </button>
            </div>
          </>
        ) : (
          <>
            <p>{t(PODE_CRIAR[app] ? 'castelo.hall.porta.login' : 'castelo.hall.porta.login_escola', { nome: nomeTorre(app) })}</p>
            <FormConta t={t} app={app} idioma={tr.idioma()} podeCriar={Boolean(PODE_CRIAR[app])} aoEntrar={() => entrar(o.cena!)} />
          </>
        )}
      </>
    );
  }
  const base = `castelo.obj.${cena}.${o.id}`;
  return (
    <>
      <h2 id="dialogo-titulo">{t(`${base}.nome`)}</h2>
      <p>{t(`${base}.texto`)}</p>
      <div class="acoes">
        {o.endereco && (
          <a class="botao principal" href={o.endereco}>
            {t(`${base}.abrir`)}
          </a>
        )}
        <button type="button" class="botao" onClick={fechar}>
          {t('castelo.fechar')}
        </button>
      </div>
    </>
  );
}

// ---------- o castelo central (DEC-P073) ----------

/** A plaqueta com o nome, pregada nas portas e nos retratos do castelo central. */
function placaDoCastelo(o: Objeto): string | null {
  if ((o.papel === 'porta-app' || o.papel === 'retrato') && o.app) return nomeTorre(o.app);
  if (o.papel === 'retratos') return t('castelo.cena.retratos');
  if (o.papel === 'area' && o.tipo === 'porta' && o.area) return t(`castelo.area.${o.area}.nome`);
  return null;
}

interface ConversaSimples {
  titulo: string;
  textos: string[];
  obras?: boolean;
  /** O botão principal: o texto e o que faz. */
  botao?: { rotulo: string; fazer: () => void };
}

/** As conversas dos objetos do castelo central: a porta do castelo, as construções, a ponte, o mapa, as passagens, as portas e os retratos. */
function conversaDoCastelo(o: Objeto, entrar: (cena: string) => void, mapa: () => void): ConversaSimples | null {
  const ir = o.cena ? { rotulo: t('castelo.entrar'), fazer: () => entrar(o.cena!) } : undefined;
  switch (o.papel) {
    case 'castelo':
      return { titulo: t('castelo.porta_castelo.nome'), textos: [t('castelo.porta_castelo.texto')], ...(ir ? { botao: ir } : {}) };
    case 'construcao':
      return { titulo: t(`castelo.construcao.${o.id}.nome`), textos: [t(`castelo.construcao.${o.id}.texto`)], obras: o.estado === 'obras' };
    case 'ponte':
      return { titulo: t('castelo.ponte.nome'), textos: [t('castelo.ponte.texto')] };
    case 'mapa':
      // a placa dos jardins é o mapa dos terrenos; o quadro do patamar, o do castelo por dentro
      return o.tipo === 'placa'
        ? { titulo: t('castelo.mapa.terrenos.nome'), textos: [t('castelo.mapa.terrenos.texto')], botao: { rotulo: t('castelo.mapa.abrir'), fazer: mapa } }
        : { titulo: t('castelo.mapa.nome'), textos: [t('castelo.mapa.texto')], botao: { rotulo: t('castelo.mapa.abrir'), fazer: mapa } };
    case 'area':
      return { titulo: t(`castelo.area.${o.area}.nome`), textos: [t(`castelo.area.${o.area}.texto`)], obras: o.estado === 'obras', ...(ir ? { botao: ir } : {}) };
    case 'placa-area': {
      const a = AREAS.find((x) => x.id === o.area);
      return { titulo: t(`castelo.area.${o.area}.nome`), textos: [t('castelo.placa_area.texto'), ...(a?.apps ?? []).map((x) => `· ${nomeTorre(x)}`)] };
    }
    case 'porta-app':
      if (!o.app) return { titulo: t('castelo.porta_obras.nome'), textos: [t('castelo.porta_obras.texto')] };
      return { titulo: nomeTorre(o.app), textos: [t(`castelo.lugar.${o.app}.texto`)], obras: o.estado === 'obras', ...(ir ? { botao: ir } : {}) };
    case 'retratos':
      return { titulo: t('castelo.cena.retratos'), textos: [t('castelo.retratos.texto')], ...(ir ? { botao: ir } : {}) };
    case 'retrato':
      return o.cena
        ? { titulo: nomeTorre(o.app!), textos: [t('castelo.retrato.texto', { nome: nomeTorre(o.app!) })], botao: { rotulo: t('castelo.retrato.atravessar'), fazer: () => entrar(o.cena!) } }
        : { titulo: nomeTorre(o.app!), textos: [t('castelo.retrato.coberto')] };
    default:
      return null;
  }
}

function Simples({ titulo, textos, obras, botao, fechar }: ConversaSimples & { fechar: () => void }) {
  return (
    <>
      <h2 id="dialogo-titulo">{titulo}</h2>
      {textos.map((x, i) => (
        <p key={i}>{x}</p>
      ))}
      {obras && <p class="obras">{t('castelo.estado.obras')}</p>}
      <div class="acoes">
        {botao && (
          <button type="button" class="botao principal" onClick={botao.fazer}>
            {botao.rotulo}
          </button>
        )}
        <button type="button" class="botao" onClick={fechar}>
          {t('castelo.fechar')}
        </button>
      </div>
    </>
  );
}

// ---------- senha nova (o link do e-mail) ----------

function Redefinir({ codigo }: { codigo: string }) {
  const [pronto, setPronto] = useState(false);
  return (
    <main class="portal estreito">
      <section class="painel">
        <h1>{t('castelo.redefinir.titulo')}</h1>
        {pronto ? (
          <>
            <p class="aviso-ok">{t('castelo.redefinir.pronto')}</p>
            <a class="botao principal" href={site.inicio}>
              {t('castelo.redefinir.voltar')}
            </a>
          </>
        ) : (
          <FormRedefinir t={t} codigo={codigo} idioma={tr.idioma()} aoEntrar={() => setPronto(true)} />
        )}
      </section>
    </main>
  );
}

iniciarIdioma(tr);
aplicarTema(temaAtual());
ligarSincroniaPorMidia(t);
render(<App />, document.getElementById('app')!);
