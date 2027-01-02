// SPDX-License-Identifier: MPL-2.0

import type { Tradutor } from '@ekfrase/nucleo';
import logoEkfrase from '@ekfrase/nucleo/estilo/img/ekfrase-logo.png';
import type { ComponentChildren } from 'preact';
import { useEffect, useState } from 'preact/hooks';
import { BotaoTema } from './BotaoTema.tsx';
import { BotaoFeedback } from './Feedback.tsx';
import { IconePasseio, IconePessoa } from './icones.tsx';
import { Menu } from './Menu.tsx';
import { abrirPorMidia, sincroniaPorMidia } from './abrir-por-midia.tsx';
import { avisarSeRedefinida } from './Chaves.tsx';
import { FormConta } from './Conta.tsx';
import { Janela } from './Janela.tsx';
import { BotaoInstalar, FaixaInstalar } from './InstalarNoCelular.tsx';
import { SeloBeta } from './Beta.tsx';
import { ambienteFechado } from './ambiente.ts';
import { MenuDoDesktop } from './MenuDoDesktop.tsx';
import { noMotor } from './motor.ts';
import { site } from './enderecos.ts';
import { ouvirDesde } from './ouvir-desde.ts';
import { aoMudarConta, aoMudarPerfil, aoMudarServicos, contaAtual, eu, oferece, podeSair, sair, verPerfil, type Conta } from './ponte.ts';
import { SeletorIdioma } from './SeletorIdioma.tsx';
import type { T } from './tipos.ts';

/** A conta de quem está usando, sempre atual (a mesma em todo o site). `semServidor` = entrou neste aparelho por uma mídia, e no servidor ninguém entrou. */
export function useConta(): { carregando: boolean; conta: Conta | null; semServidor?: true } {
  const [, setV] = useState(0);
  const e = contaAtual();
  useEffect(() => {
    const parar = ouvirDesde(e, contaAtual, aoMudarConta, () => setV((n) => n + 1));
    void eu();
    return parar;
  }, []);
  return e.carregando ? { carregando: true, conta: null } : { carregando: false, conta: e.conta, ...(e.semServidor ? { semServidor: true as const } : {}) };
}

/** O servidor de agora tem esta rota? Muda sozinho quando ele responde (X13-4). */
export function useOferece(rota: string): boolean {
  const [tem, setTem] = useState(() => oferece(rota));
  useEffect(() => {
    const ler = () => setTem(oferece(rota));
    ler(); // a resposta pode ter chegado antes deste efeito
    return aoMudarServicos(ler);
  }, [rota]);
  return tem;
}

/**
 * O passeio deste app: a torre dele no castelo do Ekfrase (DEC-P040). Com uma função no lugar do endereço
 * (o Writer no computador, onde o castelo só existe com o Motor), o botão chama a função em vez de navegar.
 */
export function BotaoPasseio({ t, href }: { t: T; href: string | (() => void) }) {
  const rotulo = t('nucleo.passeio.titulo');
  if (typeof href === 'function') {
    return (
      <button type="button" class="ekf-icone" title={rotulo} aria-label={rotulo} onClick={href} data-teste="botao-passeio">
        <IconePasseio />
      </button>
    );
  }
  return (
    <a class="ekf-icone" href={href} title={rotulo} aria-label={rotulo}>
      <IconePasseio />
    </a>
  );
}

/** A foto de perfil de quem entrou (ou null), sempre atual. */
export function useFoto(): string | null {
  const [foto, setFoto] = useState<string | null>(null);
  useEffect(() => {
    const parar = aoMudarPerfil((p) => setFoto(p?.foto ?? null));
    void verPerfil().then((p) => setFoto(p?.foto ?? null));
    return parar;
  }, []);
  return foto;
}

/**
 * Quem entrou: a foto (ou o ícone), o nome, a conta Ekfrase (personagem, foto, inventário, apps),
 * a área da equipe (feedback, pedidos de escola; só a equipe) e Sair. Sem conta: nada, ou, com `comEntrar`, o botão Entrar
 * (a conta Ekfrase é opcional: passear e baixar não pedem conta, DEC-P050).
 */
export function BotaoConta({ t, aoSair, comEntrar }: { t: T; aoSair?: () => void; comEntrar?: boolean }) {
  const { conta, carregando, semServidor } = useConta();
  const foto = useFoto();
  const [entrando, setEntrando] = useState(false);
  // X2c-4: um aparelho da pessoa que ficou sem sessão (a senha foi redefinida pelo e-mail) mostra o aviso
  useEffect(() => {
    if (!carregando && !conta) avisarSeRedefinida(t);
  }, [carregando, conta]);
  const janela = entrando && (
    <Janela titulo={t('nucleo.conta.titulo')} t={t} fechar={() => setEntrando(false)}>
      <p>{t('nucleo.conta.ekfrase.explicacao')}</p>
      <FormConta t={t} app="ekfrase" idioma={document.documentElement.lang || 'pt-BR'} podeCriar={!semServidor} emailInicial={conta?.email ?? ''} aoEntrar={() => setEntrando(false)} />
    </Janela>
  );
  if (!conta) {
    if (!comEntrar || carregando) return null;
    const rotulo = t('nucleo.conta.entrar.ekfrase');
    return (
      <>
        <button type="button" class="ekf-icone" title={rotulo} aria-label={rotulo} onClick={() => setEntrando(true)}>
          <IconePessoa />
        </button>
        {janela}
      </>
    );
  }
  return (
    <>
    <Menu rotulo={t('nucleo.conta.menu', { nome: conta.nome })} icone={foto ? <img class="ekf-foto" src={foto} alt="" width={20} height={20} /> : <IconePessoa />}>
      {(fechar) => (
        <>
          <p class="ekf-menu-cabeca">
            {foto && <img class="ekf-foto grande" src={foto} alt="" width={40} height={40} />}
            <strong>{conta.nome}</strong>
            <small>{conta.email}</small>
          </p>
          {semServidor && (
            <>
              <p class="ekf-dica">{t('nucleo.midia.sem_servidor')}</p>
              <button type="button" role="menuitem" onClick={() => (fechar(), setEntrando(true))}>
                {t('nucleo.midia.sem_servidor.entrar')}
              </button>
            </>
          )}
          {!ambienteFechado() && (
            <>
              <a role="menuitem" href={site.conta}>
                {t('nucleo.conta.ekfrase.link')}
              </a>
              <a role="menuitem" href={site.inventario}>
                {t('nucleo.inventario.titulo')}
              </a>
              {conta.equipe && (
                <a role="menuitem" href={site.equipe}>
                  {t('nucleo.equipe.titulo')}
                </a>
              )}
            </>
          )}
          {sincroniaPorMidia() && (
            <button type="button" role="menuitem" data-teste="menu-midia" onClick={() => (fechar(), abrirPorMidia(t))}>
              {t('nucleo.midia.menu')}
            </button>
          )}
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              fechar();
              if (semServidor && !confirm(t('nucleo.midia.sair.confirmar'))) return;
              // o Writer confere antes se a nuvem tem tudo (X8-2); se a pessoa preferir esperar, fica
              void podeSair().then((ok) => (ok ? sair().then(() => aoSair?.()) : undefined));
            }}
          >
            {t('nucleo.conta.sair')}
          </button>
        </>
      )}
    </Menu>
    {janela}
    </>
  );
}

export interface AcoesTopoProps {
  t: T;
  tr: Tradutor;
  /** O app de onde vem o feedback ("castelo", "maker"…). */
  app: string;
  /** Endereço do passeio deste app (sem = sem botão); uma função = o botão faz isso em vez de navegar. */
  passeio?: string | (() => void);
  /** Botões a mais, antes dos de sempre (o "Lugares" do castelo). */
  antes?: ComponentChildren;
  /** Botões a mais, depois de todos (na ponta direita): a engrenagem do menu do sistema no Writer OS (pedido do Alcy, 18/11). */
  depois?: ComponentChildren;
  aoTrocarIdioma?: (codigo: string) => void;
  aoSair?: () => void;
  /** Sem conta, mostrar o botão Entrar (conta Ekfrase). */
  entrar?: boolean;
  /** Sem o botão da conta (o Writer OS põe a conta no menu do sistema). */
  semConta?: boolean;
}

/**
 * Os botões do topo, iguais em todo app: [antes] passeio · instalar · idioma · tema · feedback · conta [depois]. O "instalar"
 * e a faixa da primeira visita só aparecem no celular, fora do app instalado (DEC-P092, `InstalarNoCelular.tsx`). O feedback só
 * aparece no servidor que o recebe (X13-4: o Servidor Ekfrase não tem).
 */
export function AcoesTopo(p: AcoesTopoProps) {
  const temFeedback = useOferece('feedback');
  return (
    <div class="ekf-acoes">
      {p.antes}
      {p.passeio !== undefined && <BotaoPasseio t={p.t} href={p.passeio} />}
      <BotaoInstalar t={p.t} />
      <SeletorIdioma tr={p.tr} {...(p.aoTrocarIdioma ? { aoTrocar: p.aoTrocarIdioma } : {})} />
      <BotaoTema t={p.t} />
      {temFeedback && <BotaoFeedback t={p.t} app={p.app} />}
      {!p.semConta && <BotaoConta t={p.t} {...(p.aoSair ? { aoSair: p.aoSair } : {})} {...(p.entrar ? { comEntrar: true } : {})} />}
      {p.depois}
      <MenuDoDesktop t={p.t} />
      <FaixaInstalar t={p.t} />
    </div>
  );
}

/** O topo do Ekfrase (a entrada do site, a tela inicial de cada app): a marca e os botões. */
export function TopoEkfrase(p: AcoesTopoProps) {
  return (
    <header class="ekf-topo">
      {ambienteFechado() ? (
        <span class="ekf-marca">
          <img src={logoEkfrase} width={48} height={36} alt="" />
          <span>Ekfrase</span>
          {noMotor() && <span class="ekf-marca-desktop">Desktop</span>}
          <SeloBeta t={p.t} />
        </span>
      ) : (
        <a class="ekf-marca" href="/">
          <img src={logoEkfrase} width={48} height={36} alt="" />
          <span>Ekfrase</span>
          <SeloBeta t={p.t} />
        </a>
      )}
      <AcoesTopo {...p} />
    </header>
  );
}
