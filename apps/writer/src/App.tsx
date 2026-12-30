// SPDX-License-Identifier: MPL-2.0

/**
 * A CASCA do Ekfrase Writer: a conta, a sessão (onde os textos moram), as telas e o teclado.
 *
 * Quem não entrou vê a tela inicial do app (DEC-P046, `EntradaApp`) com uma forma a mais: "Escrever
 * sem conta". Escolhida, ela fica lembrada neste aparelho (`prefs.semConta`) e o app abre direto no
 * armazém `local`. Entrar depois (botão da conta no topo) troca para o armazém da conta e oferece
 * levar para lá o que foi escrito sem conta (`adotar`). Sair volta ao armazém local (se a pessoa já
 * tinha escolhido escrever sem conta) ou à tela inicial.
 *
 * Teclado: os atalhos de todos os comandos passam por aqui (`comandos.ts`); com uma janela ou gaveta
 * aberta, quem manda é ela.
 */
import { AcoesTopo, EntradaApp, RodapeEkfrase, computadorDoEkfrase, chaves, definirAmbienteFechado, entradaDoApp, jogo, noApp, voltarAoModoDoApp } from '@ekfrase/interface';
import { entrouPorMidia } from '@ekfrase/interface/por-midia.ts';
import { oferecerApp, sempreAberto } from '@ekfrase/interface/troca-por-midia.ts';
import { DONO_LOCAL } from '@ekfrase/writer-nucleo';
import { useCallback, useEffect, useRef, useState } from 'preact/hooks';
import { Ajustes } from './Ajustes.tsx';
import { Abrir, Arquivos } from './Arquivos.tsx';
import { EntrarComConvite, TelaConvite } from './Compartilhar.tsx';
import { AvisoDeConflitos } from './Lixeira.tsx';
import { useContaDoWriter } from './conta.ts';
import { comandosDeAgora, emCampo, teclaDe, useComandos } from './comandos.ts';
import { registrarDiagnostico } from './diagnostico.ts';
import { Estante, novaHistoria } from './Estante.tsx';
import { ProvedorDeSessao, abrirSessao, fecharSessao, levarLocais, perguntaDoSair, prepararNoNucleoPorTras, proximaEsperaPorTras, recuperarDeRevogado, textosLocais, trocarSessao, useSessao, type Sessao } from './estado.ts';
import { Historia } from './Historia.tsx';
import { Historico } from './Historico.tsx';
import { IconeEngrenagem, IconeLampada, IconeLupa, IconePena, IconeSanduiche, IconeTeclado } from './icones.tsx';
import { IdeiaRapida, Ideias } from './Ideias.tsx';
import logo from './img/logo-writer.png';
import { Nuvem } from './Nuvem.tsx';
import { Atalhos, Paleta } from './Paleta.tsx';
import { aoPedido, definirRecuperarNuvem, definirTentarAgora, esperarTentativaEmCurso, marcarTentativaEmCurso, pedir, pedirNotaNova, recuperandoNuvem, tentarNuvemAgora, type Pedido } from './pedidos.ts';
import { Personagens } from './Personagens.tsx';
import { mudarPrefs, usePrefs } from './prefs.ts';
import { ir, lerRota, useRota, type Rota } from './rotas.ts';
import { t, tr, textoDoErro } from './textos.ts';
import { Avisos, Camada, Confirmacoes, avisar, camadaAberta, confirmar, focarTela } from './ui.tsx';
import { docsDaCasca, naCasca, noOS } from './computador/casca.ts';
import { AlertaDeBateria } from './bateria.tsx';
import { PendriveOS } from './computador/PendriveOS.tsx';
import { AvisoDeAtualizacao } from './computador/Atualizacoes.tsx';
import { BotaoSistema, EntrarOS, LuzesDoTeclado, MenuSistema, PortaoOS, RelogioOS, SistemaForaDoApp, useAvisoDeBrilho } from './computador/SistemaOS.tsx';
import { BaixarOS } from './computador/BaixarOS.tsx';
import { IrParaOComputador, PortaoDaCasca } from './computador/Telas.tsx';
import { Hall, passeioDoComputador } from './Hall.tsx';
import { AvisoDoNovoEkfrase } from './computador/NovoEkfrase.tsx';
import { trocaDoWriter, writerQueEspera } from './nucleo.ts';
import { carregarNotas, fecharNotasSeAbertas } from './sob-demanda.ts';

// No Writer OS nada leva para fora do app (PLANO §6.5): as peças comuns (rodapé, marca, menu da conta) tiram os links do site
definirAmbienteFechado(noOS);
// o CSS do Writer OS (o espaço do relógio no pé das telas)
if (noOS) document.documentElement.classList.add('no-os');


/**
 * No computador, a pasta, a senha e o espelho vêm antes de tudo (`PortaoDaCasca`); no pendrive (Writer
 * OS), também o idioma, o teclado, o fuso, onde guardar e o Wi-Fi (`PortaoOS`); no site, nada muda.
 */
export function App() {
  if (noOS) {
    // a data e a hora em TODAS as telas do Writer OS, do primeiro uso à folha (pedido do Alcy em 18/11)
    return (
      <>
        <PortaoOS>
          <AppDoWriter />
        </PortaoOS>
        <RelogioOS />
        <AlertaDeBateria />
        <AvisoDeAtualizacao />
        <LuzesDoTeclado />
        {/* a tela dos pendrives fica por cima de tudo: o importar dos Arquivos e o da VPN, que abre do menu do sistema
            (também na tela inicial e no hall, onde as camadas do app não existem) */}
        <PendriveOS />
      </>
    );
  }
  return (
    <>
      <PortaoDaCasca>
        <AppDoWriter />
      </PortaoDaCasca>
      {/* no computador (U2): o mesmo aviso discreto das atualizações (fora da casca, nada aparece) */}
      <AvisoDeAtualizacao />
      {/* X12-5: o Writer de antes manda baixar o novo Ekfrase (no Motor e no Writer OS, nada aparece) */}
      <AvisoDoNovoEkfrase />
      <AlertaDeBateria />
    </>
  );
}

function AppDoWriter() {
  const [, setV] = useState(0);
  const rotaAgora = useRota();
  useEffect(() => tr.aoTrocar(() => setV((n) => n + 1)), []);
  const { carregando, conta, semRede } = useContaDoWriter();
  const p = usePrefs();
  // com conta, chegou por link direto e da última vez passeava pelo castelo: volta às salas da torre (DEC-P048)
  const [voltou, setVoltou] = useState(false);
  useEffect(() => {
    if (carregando || !conta || semRede || voltou) return;
    setVoltou(true);
    if (!naCasca && lerRota().tela === 'inicio') voltarAoModoDoApp('writer');
  }, [carregando, conta]);
  const [sessao, setSessao] = useState<Sessao | null>(null);
  const sessaoRef = useRef<Sessao | null>(null);
  sessaoRef.current = sessao;
  const sessaoProntaRef = useRef<Sessao | null>(null);
  const [temSessaoPronta, setTemSessaoPronta] = useState(false);
  const dono = carregando ? null : conta ? String(conta.id) : p.semConta ? DONO_LOCAL : null;
  // saiu da conta (ou a sessão do servidor acabou) com o Writer aberto: a tela diz que o texto ficou guardado
  const [saiu, setSaiu] = useState(false);
  const donoAntes = useRef<string | null>(null);
  const [andamento, setAndamento] = useState(0);
  const controladorAbertura = useRef<AbortController | null>(null);
  const cancelarAbertura = useCallback(() => {
    registrarDiagnostico({ passo: 'carregando', resultado: 'cancelado-pelo-usuario' });
    controladorAbertura.current?.abort();
  }, []);

  useEffect(() => {
    if (donoAntes.current !== null && donoAntes.current !== DONO_LOCAL && dono !== donoAntes.current && !conta) setSaiu(true);
    if (conta) setSaiu(false);
    if (dono !== null) donoAntes.current = dono;
    if (sessaoProntaRef.current) {
      void fecharSessao(sessaoProntaRef.current);
      sessaoProntaRef.current = null;
      setTemSessaoPronta(false);
    }
    setSessao(null);
    setAndamento(0);
    if (dono === null) return;
    let viva = true;
    let aberta: Sessao | null = null;
    const ctrl = new AbortController();
    controladorAbertura.current = ctrl;
    void abrirSessao(conta, {
      aoAndamento: (f) => viva && setAndamento(f),
      sinal: ctrl.signal,
    }).then((s) => {
      if (!viva) return void fecharSessao(s);
      aberta = s;
      setSessao(s);
    });
    return () => {
      viva = false;
      ctrl.abort();
      if (controladorAbertura.current === ctrl) controladorAbertura.current = null;
      // a folha aberta grava o que falta ANTES de o armazém fechar (ver fecharSessao)
      if (aberta) void fecharSessao(aberta);
      if (sessaoRef.current && sessaoRef.current !== aberta) void fecharSessao(sessaoRef.current);
      if (sessaoProntaRef.current) {
        void fecharSessao(sessaoProntaRef.current);
        sessaoProntaRef.current = null;
      }
      // o caderno das notas é da sessão (a conta): fecha junto, se chegou a abrir
      fecharNotasSeAbertas();
    };
  }, [dono]);

  // a sincronia por uma mídia (M1) leva o Writer e as notas, cada um no arquivo dele
  useEffect(() => {
    if (!sessao?.conta) return;
    const troca = sessao.nucleo ? trocaDoWriter(sessao.nucleo) : null;
    if (!troca && !entrouPorMidia()) return;
    const parar = [oferecerApp(troca ? sempreAberto(troca) : writerQueEspera(sessao.dono, tentarNuvemAgora)), oferecerApp({ app: 'notas', abrir: async () => (await carregarNotas()).notasNaTroca(sessao) })];
    return () => parar.forEach((f) => f());
  }, [sessao]);

  // "Recuperar textos da nuvem" (FB-0058) vale enquanto houver conta, também depois que a sessão já abriu no núcleo: as
  // histórias que a recuperação deixou fora de dia a Estante oferece de novo (RA-3/B3). Com a estante em dia, o aparelho já
  // abre: a sessão que esperava tenta na hora (sem ela, ninguém ouve o pedido).
  const contaRef = useRef(conta);
  contaRef.current = conta;
  useEffect(() => {
    if (dono === null || dono === DONO_LOCAL) return;
    definirRecuperarNuvem(async (aoAndamento) => {
      // RA-6/M3: espera a tentativa por trás que já roda (as duas mexeriam no mesmo armazém); o `pedidos.ts` tenta de novo no fim
      await esperarTentativaEmCurso();
      const c = contaRef.current;
      const r = c ? await recuperarDeRevogado(c, aoAndamento).catch(() => null) : null;
      return r ?? { ok: false, estante: false, faltaram: 0 };
    });
    return () => definirRecuperarNuvem(null);
  }, [dono]);

  // RA-6/S1: a troca pela sessão nova preparada por trás. A antiga fecha (a folha grava), a nova põe por cima o que a antiga
  // escreveu desde a passagem, e só então aparece. Trocou de conta no meio: a nova fecha sem aparecer.
  const donoRef = useRef(dono);
  donoRef.current = dono;
  const trocandoRef = useRef(false);
  const prepararAoSairDaFolha = useRef(false);
  const trocar = useCallback((nova: Sessao) => {
    const antiga = sessaoRef.current;
    const doDono = nova.dono;
    trocandoRef.current = true;
    void trocarSessao(antiga, nova, (s) => {
      trocandoRef.current = false;
      if (donoRef.current !== doDono) return void fecharSessao(s);
      setSessao(s);
    });
  }, []);

  // troca pela sessão nova preparada por trás assim que a pessoa sair da folha de escrever; e a preparação que esperava a
  // pessoa sair da folha começa (RA-6/S1: não preparar enquanto a folha está aberta)
  useEffect(() => {
    if (rotaAgora.tela === 'escrever') return;
    if (prepararAoSairDaFolha.current) {
      prepararAoSairDaFolha.current = false;
      tentarNuvemAgora();
    }
    if (!temSessaoPronta) return;
    const nova = sessaoProntaRef.current;
    sessaoProntaRef.current = null;
    setTemSessaoPronta(false);
    if (nova) trocar(nova);
  }, [temSessaoPronta, rotaAgora.tela]);

  // um único "tentar por trás" com espera crescente (30 s → 2 min → 5 min → 15 min): nunca desmonta a sessão nem volta à tela de carregar
  useEffect(() => {
    if (!sessao || sessao.modo !== 'v1' || !conta || (naCasca && !docsDaCasca)) return;
    if (!sessao.passagemPendente && !sessao.contaNoNucleo && chaves.aparelhoParaDocumentos()) return;
    let vivo = true;
    let tentativa = 0;
    let emCurso = false;
    let relogio: ReturnType<typeof setTimeout> | null = null;
    let ctrl: AbortController | null = null;
    let chavesJaTentou = Boolean(chaves.aparelhoParaDocumentos());

    const agendar = () => {
      if (!vivo || relogio !== null) return;
      const espera = proximaEsperaPorTras(tentativa);
      relogio = setTimeout(() => {
        relogio = null;
        void tentar();
      }, espera);
    };

    const tentar = async () => {
      // RA-6/M3: com a recuperação rodando, pula; ela chama esta de novo quando acaba
      if (!vivo || emCurso || sessaoProntaRef.current || trocandoRef.current || recuperandoNuvem()) return;
      if (relogio !== null) {
        clearTimeout(relogio);
        relogio = null;
      }
      // RA-6/S1: com a folha aberta, a passagem espera a pessoa sair dela (a folha escreve no formato de antes)
      if (lerRota().tela === 'escrever') {
        registrarDiagnostico({ passo: 'porTras', resultado: 'esperando-sair-da-folha' });
        prepararAoSairDaFolha.current = true;
        return;
      }
      emCurso = true;
      const meu = new AbortController();
      ctrl = meu;
      let acabou = (): void => undefined;
      const marca = new Promise<void>((r) => (acabou = r));
      marcarTentativaEmCurso(marca);
      try {
        const r = await prepararNoNucleoPorTras(conta, meu.signal);
        if (!vivo || meu.signal.aborted) {
          if (r.sessao) void fecharSessao(r.sessao);
          return;
        }
        if (r.sessao) {
          if (lerRota().tela !== 'escrever') {
            registrarDiagnostico({ passo: 'trocarPorTras', resultado: 'trocou-na-hora' });
            trocar(r.sessao);
          } else {
            registrarDiagnostico({ passo: 'trocarPorTras', resultado: 'esperando-sair-da-folha' });
            sessaoProntaRef.current = r.sessao;
            setTemSessaoPronta(true);
          }
          return;
        }
        if (r.motivo && sessaoRef.current && sessaoRef.current.motivoEspera !== r.motivo) {
          setSessao((atual) => (atual ? { ...atual, motivoEspera: r.motivo } : atual));
        }
        // RA-6/M1: a conferência achou diferença: sem mudança, a próxima dá o mesmo (e refaria a montagem inteira). O relógio
        // para; voltam a tentar só o que muda alguma coisa: a internet que volta, as chaves, o `migrou` da ponte, "Tentar agora".
        if (r.motivo === 'conferencia') {
          registrarDiagnostico({ passo: 'porTras', resultado: 'parou', motivo: 'conferencia' });
          return;
        }
        tentativa++;
        agendar();
      } finally {
        if (ctrl === meu) ctrl = null;
        emCurso = false;
        marcarTentativaEmCurso(null);
        acabou();
      }
    };

    definirTentarAgora(() => void tentar());
    agendar();
    const voltou = () => void tentar();
    addEventListener('online', voltou);
    const pararChaves = chaves.aoMudarChaves(() => {
      if (!chavesJaTentou && chaves.aparelhoParaDocumentos()) {
        chavesJaTentou = true;
        void tentar();
      }
    });
    const pararSinc = sessao.sinc.aoMudar((e) => {
      if (e.erro === 'migrou') void tentar();
    });
    return () => {
      vivo = false;
      definirTentarAgora(null);
      if (relogio !== null) clearTimeout(relogio);
      ctrl?.abort();
      removeEventListener('online', voltou);
      pararChaves();
      pararSinc();
    };
  }, [sessao]);

  // §14.5: no Sair, se a nuvem ainda não tem tudo, a pessoa escolhe entre esperar e sair assim mesmo
  useEffect(() => {
    perguntaDoSair.faltam = (n) => confirmar(t('writer.sair.faltam', { count: n, n }), t('writer.sair.assim-mesmo'), true);
    return () => {
      perguntaDoSair.faltam = null;
    };
  }, []);

  const avisoDeSaida = saiu && (
    <div class="aviso-saiu" role="status" data-teste="aviso-saiu">
      <p>{t('writer.sessao.saiu')}</p>
      <button type="button" class="botao" onClick={() => setSaiu(false)}>
        {t('writer.fechar')}
      </button>
    </div>
  );

  // a página de download do app do computador abre também sem conta (no computador, não há)
  if (rotaAgora.tela === 'computador' && !naCasca) return <IrParaOComputador />;
  if (rotaAgora.tela === 'os' && !naCasca) return <BaixarOS />;
  if (carregando) {
    return (
      <div class="casca">
        <TopoDoWriter rota={rotaAgora} carregando />
        <main class="conteudo writer tela-cheia-carregando" id="conteudo" aria-busy="true" />
        <RodapeEkfrase t={t} />
        {noOS ? <SistemaForaDoApp /> : <Avisos />}
      </div>
    );
  }
  // o hall: os caminhos para escrever (web, computador, pendrive). Sem onde escrever, é a própria tela inicial.
  if (rotaAgora.tela === 'inicio' && dono !== null) return <Hall />;
  if (dono === null) {
    return (
      <>
        {avisoDeSaida}
        <EntradaApp
          t={t}
          tr={tr}
          app="writer"
          semPasseio={noOS}
          {...(noOS ? { depoisNoTopo: <BotaoSistema /> } : {})}
          {...(naCasca && !noOS ? { aoPasseio: passeioDoComputador } : {})}
          logo={logo}
          nome={t(noOS ? 'writer.os.nome' : 'writer.nome')}
          descricao={t(naCasca ? 'writer.entrada.descricao_pc' : 'writer.entrada.descricao')}
          podeCriar
          arquivos
          computador={naCasca ? null : computadorDoEkfrase()}
          pendrive={naCasca ? null : { titulo: t('writer.entrada.os.titulo'), texto: t('writer.entrada.os.texto'), aoEscolher: () => ir({ tela: 'os' }) }}
          aoEntrar={() => undefined}
          outraForma={{
            icone: <IconePena tamanho={36} />,
            titulo: t('writer.entrada.sem-conta.titulo'),
            texto: t(naCasca ? 'writer.computador.sem-conta.texto' : 'writer.entrada.sem-conta.texto'),
            botao: t('writer.entrada.sem-conta.botao'),
            // "Começar a escrever" leva à estante (e não ao hall do começo)
            aoEscolher: () => {
              mudarPrefs({ semConta: true });
              if (rotaAgora.tela === 'inicio') ir({ tela: 'estante' });
            },
          }}
        />
        {noOS && <SistemaForaDoApp />}
      </>
    );
  }
  if (!sessao) return <Carregando fracao={andamento} aoCancelar={cancelarAbertura} rota={rotaAgora} />;
  return (
    <ProvedorDeSessao value={sessao}>
      {avisoDeSaida}
      <Casca />
    </ProvedorDeSessao>
  );
}

/** O topo comum do Writer: sempre à vista (na carga e no app); só a folha no modo sem menus o esconde. */
/**
 * O topo do Writer. No celular (FB-0067: "esse menu em cima tá horrível com duas linhas"), uma linha só: a marca, a nuvem e
 * o menu sanduíche, que abre embaixo as abas e os botões (o CSS em `writer.css`, "o topo"; no computador nada muda). O menu
 * fecha ao escolher uma aba ou um botão do Writer, com Esc e com um toque fora do topo.
 */
function TopoDoWriter({ rota, carregando = false }: { rota: Rota; carregando?: boolean }) {
  const bloqueado = (e: Event) => e.preventDefault();
  const [menu, setMenu] = useState(false);
  const topo = useRef<HTMLElement>(null);
  const botaoMenu = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!menu) return;
    const fora = (e: Event) => {
      if (!topo.current?.contains(e.target as Node)) setMenu(false);
    };
    document.addEventListener('pointerdown', fora);
    return () => document.removeEventListener('pointerdown', fora);
  }, [menu]);
  // trocou de tela por fora (a paleta, um atalho): o menu não fica aberto por cima da tela nova
  useEffect(() => setMenu(false), [rota.tela]);
  const fecharEFazer = (f: () => void) => () => {
    setMenu(false);
    f();
  };
  const tecla = (e: KeyboardEvent) => {
    if (!menu || e.key !== 'Escape' || e.defaultPrevented) return;
    // a janela ou o menu de um botão (a conta, o feedback) fecha primeiro, sozinho
    if ((e.target as Element | null)?.closest?.('.ekf-fundo, [role="menu"], [role="dialog"]')) return;
    e.preventDefault();
    setMenu(false);
    botaoMenu.current?.focus();
  };
  const linkDoApp = (tela: 'estante' | 'ideias' | 'notas' | 'arquivos', caminho: string, rotulo: string, teste: string) => (
    <a
      href={caminho}
      aria-current={!carregando && rota.tela === tela ? 'page' : undefined}
      aria-disabled={carregando ? 'true' : undefined}
      tabIndex={carregando ? -1 : undefined}
      onClick={carregando ? bloqueado : undefined}
      data-teste={teste}
    >
      {rotulo}
    </a>
  );
  return (
    <header ref={topo} class={`topo${menu ? ' menu-aberto' : ''}`} onKeyDown={tecla}>
      <a
        class="marca"
        href={noApp('writer')}
        aria-disabled={carregando ? 'true' : undefined}
        tabIndex={carregando ? -1 : undefined}
        onClick={carregando ? bloqueado : undefined}
        data-teste="marca"
      >
        <img src={logo} width={48} height={48} alt="" class="pixel" />
        <span>{t(noOS ? 'writer.os.nome' : 'writer.nome')}</span>
      </a>
      {/* só no celular (o CSS o esconde no computador, fora também da ordem do Tab) */}
      <button
        ref={botaoMenu}
        type="button"
        class="ekf-icone topo-menu"
        title={t('writer.topo.menu')}
        aria-label={t('writer.topo.menu')}
        aria-expanded={menu}
        aria-controls="topo-painel"
        onClick={() => setMenu(!menu)}
        data-teste="topo-menu"
      >
        <IconeSanduiche tamanho={20} />
      </button>
      <nav
        class="topo-nav"
        id="topo-painel"
        aria-label={t('writer.nav.rotulo')}
        onClick={(e) => {
          if ((e.target as Element).closest('a')) setMenu(false);
        }}
      >
        {/* "Início" antes de todas as outras (pedido do Alcy em 18/11) */}
        <a href={entradaDoApp('writer')} data-teste="nav-inicio">
          {t('writer.nav.inicio')}
        </a>
        {linkDoApp('estante', noApp('writer'), t('writer.estante.titulo'), 'nav-estante')}
        {linkDoApp('ideias', noApp('writer', 'ideias'), t('writer.ideias.titulo'), 'nav-ideias')}
        {linkDoApp('notas', noApp('writer', 'notas'), t('writer.notas.titulo'), 'nav-notas')}
        {linkDoApp('arquivos', noApp('writer', 'arquivos'), t('writer.arquivos.curto'), 'nav-arquivos')}
      </nav>
      {!carregando && <Nuvem />}
      <AcoesTopo
        t={t}
        tr={tr}
        app="writer"
        entrar={!noOS}
        semConta={noOS}
        {...(noOS ? {} : { passeio: naCasca ? passeioDoComputador : jogo.sala('writer') })}
        antes={
          carregando ? undefined : (
            <>
              <button type="button" class="ekf-icone" title={t('writer.cmd.ideia')} aria-label={t('writer.cmd.ideia')} onClick={fecharEFazer(() => pedir('ideia'))} data-teste="botao-ideia">
                <IconeLampada />
              </button>
              <button type="button" class="ekf-icone" title={`${t('writer.cmd.paleta')} (Ctrl+K)`} aria-label={t('writer.cmd.paleta')} onClick={fecharEFazer(() => pedir('paleta'))} data-teste="botao-paleta">
                <IconeLupa />
              </button>
              <button type="button" class="ekf-icone" title={`${t('writer.cmd.atalhos')} (F1)`} aria-label={t('writer.cmd.atalhos')} onClick={fecharEFazer(() => pedir('atalhos'))} data-teste="botao-atalhos">
                <IconeTeclado />
              </button>
              {/* no Writer OS os Ajustes moram no menu do sistema (a engrenagem é dele, na ponta direita: `depois`) */}
              {!noOS && (
                <button type="button" class="ekf-icone" title={`${t('writer.cmd.ajustes')} (Ctrl+,)`} aria-label={t('writer.cmd.ajustes')} onClick={fecharEFazer(() => pedir('ajustes'))} data-teste="botao-ajustes">
                  <IconeEngrenagem />
                </button>
              )}
            </>
          )
        }
        {...(noOS ? { depois: <BotaoSistema /> } : {})}
      />
    </header>
  );
}

/**
 * A tela única de abertura (enquanto as chaves ou a estante chegam): mantém o topo à vista, mostra a porcentagem
 * (0–100%) e oferece o Cancelar (também por Esc) para abrir logo os textos deste aparelho e seguir tentando por trás.
 */
function Carregando({ fracao, aoCancelar, rota }: { fracao: number; aoCancelar: () => void; rota: Rota }) {
  const pct = Math.max(0, Math.min(100, Math.round(fracao * 100)));
  const botao = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!camadaAberta()) botao.current?.focus();
  }, []);
  useEffect(() => {
    const tecla = (e: KeyboardEvent) => {
      if (e.defaultPrevented || camadaAberta() || e.key !== 'Escape') return;
      e.preventDefault();
      aoCancelar();
    };
    addEventListener('keydown', tecla);
    return () => removeEventListener('keydown', tecla);
  }, [aoCancelar]);
  return (
    <div class="casca">
      <TopoDoWriter rota={rota} carregando />
      <main class="conteudo writer passando" id="conteudo" aria-busy="true" data-teste="carregando">
        <div class="passando-caixa" role="status" aria-live="polite">
          <h1>{t('writer.carregando.titulo')}</h1>
          <progress max={100} value={pct} aria-label={t('writer.carregando.andamento', { pct })} data-teste="carregando-barra" />
          <p class="carregando-pct" data-teste="carregando-pct">
            {pct}%
          </p>
          <div class="carregando-acoes">
            <button type="button" ref={botao} class="botao" onClick={aoCancelar} data-teste="carregando-cancelar">
              {t('writer.carregando.cancelar')}
            </button>
          </div>
        </div>
      </main>
      <RodapeEkfrase t={t} />
      {noOS ? <SistemaForaDoApp /> : <Avisos />}
    </div>
  );
}

function Tela({ rota }: { rota: Rota }) {
  switch (rota.tela) {
    case 'historia':
      return <Historia id={rota.id} />;
    case 'historico':
      return <Historico cena={rota.id} />;
    case 'ideias':
      return <Ideias {...(rota.id ? { historia: rota.id } : {})} />;
    case 'personagens':
      return <Personagens historia={rota.id} />;
    case 'arquivos':
      return <Arquivos {...(rota.id ? { historia: rota.id } : {})} />;
    case 'abrir':
      return <Abrir chave={rota.id} />;
    case 'notas':
      return <NotasSobDemanda {...(rota.id ? { id: rota.id } : {})} />;
    case 'convite':
      return <TelaConvite />;
    default:
      return <Estante />;
  }
}

function Casca() {
  const s = useSessao();
  const rota = useRota();
  const [aberta, setAberta] = useState<Pedido | null>(null);

  useEffect(() => aoPedido(setAberta), []);
  useAvisoDeBrilho();
  useEffect(() => {
    scrollTo(0, 0);
    // trocou de tela pelo teclado e o foco ficou na tela velha: vai ao título da nova
    focarTela();
  }, [rota.tela, 'id' in rota ? rota.id : '']);

  // entrou na conta depois de escrever sem ela: oferece levar os textos (uma vez por visita)
  useEffect(() => {
    if (!s.conta) return;
    let vivo = true;
    void textosLocais(s.dono).then((n) => {
      if (!vivo || (!n.historias && !n.ideias)) return;
      try {
        if (sessionStorage.getItem('ekfrase.writer.levar') === s.dono) return;
      } catch {
        // sem sessionStorage: pergunta
      }
      setAberta((a) => a ?? 'levar');
    });
    return () => {
      vivo = false;
    };
  }, [s.dono]);

  useComandos(() => [
    { id: 'paleta', rotulo: t('writer.cmd.paleta'), atalho: 'Ctrl+K', fazer: () => pedir('paleta') },
    { id: 'atalhos', rotulo: t('writer.cmd.atalhos'), atalho: 'F1', fazer: () => pedir('atalhos') },
    { id: 'ajustes', rotulo: t('writer.cmd.ajustes'), atalho: 'Ctrl+,', fazer: () => pedir('ajustes') },
    { id: 'ideia', rotulo: t('writer.cmd.ideia'), atalho: 'Ctrl+I', fazer: () => pedir('ideia') },
    { id: 'estante', rotulo: t('writer.cmd.estante'), fazer: () => ir({ tela: 'estante' }) },
    { id: 'inicio', rotulo: t(naCasca ? 'writer.cmd.inicio_pc' : 'writer.cmd.inicio'), fazer: () => ir({ tela: 'inicio' }) },
    { id: 'nova-historia', rotulo: t('writer.cmd.nova-historia'), fazer: () => void novaHistoria(s) },
    { id: 'banco-ideias', rotulo: t('writer.cmd.banco-ideias'), fazer: () => ir({ tela: 'ideias' }) },
    // as notas (X7-3): Alt+N cria uma nota nova lá dentro (de qualquer tela; com as notas abertas, na hora)
    { id: 'notas', rotulo: t('writer.cmd.notas'), fazer: () => ir({ tela: 'notas' }) },
    { id: 'nota-nova', rotulo: t('writer.cmd.nota-nova'), atalho: 'Alt+N', fazer: () => (pedirNotaNova() ? undefined : ir({ tela: 'notas' })) },
    { id: 'arquivos', rotulo: t('writer.cmd.arquivos'), fazer: () => ir({ tela: 'arquivos' }) },
    ...(s.conta && s.nucleo ? [{ id: 'entrar-convite', rotulo: t('writer.cmd.entrar-convite'), fazer: () => pedir('entrar-convite') }] : []),
    s.conta
      ? { id: 'sincronizar', rotulo: t('writer.cmd.sincronizar'), fazer: () => void s.sinc.sincronizar() }
      : { id: 'entrar', rotulo: t('writer.cmd.entrar'), fazer: () => (noOS ? pedir('conta') : document.querySelector<HTMLElement>(`.ekf-acoes button[aria-label="${t('nucleo.conta.entrar.ekfrase')}"]`)?.click()) },
    ...(s.conta ? [{ id: 'levar', rotulo: t('writer.levar.botao'), fazer: () => pedir('levar') }] : []),
    { id: 'ir-conteudo', rotulo: t('writer.cmd.ir-conteudo'), fazer: () => document.getElementById('conteudo')?.focus() },
    ...(noOS ? [{ id: 'sistema', rotulo: t('writer.os.menu.titulo'), atalho: 'Ctrl+Alt+S', fazer: () => pedir('sistema') }] : []),
  ]);

  // o teclado: o atalho de cada comando (F1 também é "?", fora de um campo)
  useEffect(() => {
    const tecla = (e: KeyboardEvent) => {
      if (e.defaultPrevented || camadaAberta()) return;
      let k = teclaDe(e);
      if (k === '?') {
        if (emCampo(e.target)) return;
        k = 'F1';
      }
      const c = comandosDeAgora().find((x) => x.atalho === k);
      if (!c || (c.foraDeCampo && emCampo(e.target))) return;
      e.preventDefault();
      c.fazer();
    };
    addEventListener('keydown', tecla);
    return () => removeEventListener('keydown', tecla);
  }, []);

  const fechar = () => setAberta(null);
  const camadas = (
    <>
      {aberta === 'paleta' && <Paleta fechar={fechar} />}
      {aberta === 'atalhos' && <Atalhos fechar={fechar} />}
      {aberta === 'ajustes' && <Ajustes fechar={fechar} />}
      {aberta === 'ideia' && <IdeiaRapida fechar={fechar} />}
      {aberta === 'levar' && <Levar fechar={fechar} />}
      {(aberta === 'sistema' || aberta === 'hora') && <MenuSistema fechar={fechar} {...(aberta === 'hora' ? { secaoInicial: 'fuso' as const } : {})} />}
      {aberta === 'conta' && <EntrarOS fechar={fechar} />}
      {aberta === 'entrar-convite' && <EntrarComConvite fechar={fechar} />}
      <Confirmacoes />
      <Avisos />
    </>
  );

  if (rota.tela === 'escrever') {
    return (
      <>
        <FolhaSobDemanda id={rota.id} />
        {camadas}
      </>
    );
  }

  return (
    <div class="casca">
      <a class="pular" href="#conteudo" onClick={(e) => (e.preventDefault(), document.getElementById('conteudo')?.focus())}>
        {t('writer.pular')}
      </a>
      <TopoDoWriter rota={rota} />
      <main class="conteudo writer" id="conteudo" tabIndex={-1}>
        <AvisoDeConflitos />
        <Tela rota={rota} />
      </main>
      <RodapeEkfrase t={t} />
      {camadas}
    </div>
  );
}

/** Levar para a conta o que foi escrito neste aparelho sem conta (`adotar`). */
function Levar({ fechar }: { fechar: () => void }) {
  const s = useSessao();
  const [n, setN] = useState<{ historias: number; ideias: number } | null>(null);
  const [levando, setLevando] = useState(false);
  useEffect(() => void textosLocais(s.dono).then(setN), []);
  const lembrar = () => {
    try {
      sessionStorage.setItem('ekfrase.writer.levar', s.dono);
    } catch {
      // sem sessionStorage: pergunta de novo na próxima visita
    }
  };
  const levar = async () => {
    setLevando(true);
    try {
      // no núcleo, antes de levar, este aparelho baixa o que a conta já tem (sem rede, fica para depois)
      if (!(await levarLocais(s))) {
        avisar(t('writer.levar.sem-rede'), 'erro');
        setLevando(false);
        return;
      }
      avisar(t('writer.levar.feito'));
      lembrar();
      fechar();
    } catch (e) {
      avisar(textoDoErro((e as { codigo?: string }).codigo), 'erro');
      setLevando(false);
    }
  };
  return (
    <Camada
      titulo={t('writer.levar.titulo')}
      fechar={() => {
        lembrar();
        fechar();
      }}
      teste="levar"
    >
      <p>{n ? t('writer.levar.texto', { historias: n.historias, ideias: n.ideias, nome: s.conta?.nome ?? '' }) : t('writer.carregando')}</p>
      <div class="acoes-linha">
        <button
          type="button"
          class="botao"
          onClick={() => {
            lembrar();
            fechar();
          }}
          data-teste="levar-nao"
        >
          {t('writer.levar.nao')}
        </button>
        <button type="button" class="botao principal" disabled={!n || levando} aria-busy={levando} onClick={() => void levar()} data-foco-inicial data-teste="levar-sim">
          {t('writer.levar.botao')}
        </button>
      </div>
    </Camada>
  );
}

/** As notas (X7-3) carregam só quando abrem (`sob-demanda.ts`). */
type ModuloDasNotas = typeof import('./Notas.tsx');
function NotasSobDemanda({ id }: { id?: string }) {
  const [m, setM] = useState<ModuloDasNotas | null>(null);
  useEffect(() => {
    let vivo = true;
    void carregarNotas().then((x) => vivo && setM(x));
    return () => {
      vivo = false;
    };
  }, []);
  return m ? <m.Notas {...(id ? { id } : {})} /> : <div class="tela-notas" aria-busy="true" data-teste="notas-carregando" />;
}

/**
 * A folha (o CodeMirror) carrega só quando abre (pedido do P3, 18/11): o pacote principal fica sem o editor, que é
 * o pedaço mais pesado; a estante, as ideias e o Writer OS abrem mais leves. A folha põe o foco no texto sozinha.
 */
type ModuloDaFolha = typeof import('./Escrever.tsx');
let folha: Promise<ModuloDaFolha> | null = null;
const carregarFolha = (): Promise<ModuloDaFolha> => (folha ??= import('./Escrever.tsx'));
function FolhaSobDemanda({ id }: { id: string }) {
  const [m, setM] = useState<ModuloDaFolha | null>(null);
  useEffect(() => {
    let vivo = true;
    void carregarFolha().then((x) => vivo && setM(x));
    return () => {
      vivo = false;
    };
  }, []);
  return m ? <m.Escrever id={id} /> : <main class="folha-carregando" aria-busy="true" data-teste="folha-carregando" />;
}
