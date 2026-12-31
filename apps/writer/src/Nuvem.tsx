// SPDX-License-Identifier: MPL-2.0

/**
 * O INDICADOR da nuvem (PLANO §4.4): nuvem cheia = tudo na nuvem; nuvem com a seta = enviando; nuvem
 * apagada = sem internet ou sem conta (salvo só no aparelho); aviso = o servidor recusou; aviso
 * âmbar "RAM" = só na memória (o navegador não deixou gravar: some ao fechar).
 *
 * Nada só no `title` (§2.4: nada que só funcione com hover): com problema, a palavra "Problema"
 * aparece ao lado do ícone; apertar (dedo, mouse ou teclado) mostra o motivo inteiro num aviso e,
 * com conta, sincroniza agora.
 */
import { ChavesNesteAparelho, IconeNuvem, chaveDoPorque, chaves } from '@ekfrase/interface';
import { REDE } from '@ekfrase/transporte/caminhos';
import type { EstadoSinc } from '@ekfrase/writer-nucleo';
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import { noOS } from './computador/casca.ts';
import { useSessao, useSinc } from './estado.ts';
import { IconeAviso, IconeSobe } from './icones.tsx';
import { pedir, recuperarNuvemAgora, tentarNuvemAgora, useAndamentoDaRecuperacao, useRecuperando } from './pedidos.ts';
import { aparelhosRevogados, type AparelhoRevogado } from './nucleo.ts';
import { diaEHora, t, textoDaRecuperacao, textoDoErro, tr } from './textos.ts';
import { avisar } from './ui.tsx';

/** `comRede`: em dia também pelo servidor da rede (X13-8). */
export function textoDaNuvem(e: EstadoSinc, soMemoria: boolean, comRede = false): string {
  if (soMemoria) return t('writer.nuvem.memoria');
  if (comRede && e.situacao === 'em-dia') return t('writer.nuvem.rede.as-duas');
  if (comRede && e.situacao === 'sem-rede') return t('writer.nuvem.rede.so-ela');
  if (e.situacao === 'erro') return t('writer.nuvem.erro', { erro: textoDoErro(e.erro) });
  if (e.situacao === 'enviando' && e.pendentes > 0) return t('writer.nuvem.pendentes', { count: e.pendentes, n: e.pendentes });
  return t(`writer.nuvem.${e.situacao}`);
}

/**
 * FB-0067: a conta está aberta, mas as chaves dela não estão NESTE aparelho (o app instalado no iPhone leva só a sessão do
 * Safari): a nuvem espera para sempre se ninguém pede a senha. Verdadeiro enquanto for assim; as chaves que abrem fazem o
 * `App.tsx` tentar de novo por trás, e a sessão troca sozinha.
 */
export function useSemChavesAqui(): boolean {
  const s = useSessao();
  const calcular = () => s.conta !== null && s.modo === 'v1' && s.motivoEspera === 'sem-chaves' && !chaves.aparelhoParaDocumentos();
  const [sem, setSem] = useState(calcular);
  useEffect(() => {
    setSem(calcular());
    return chaves.aoMudarChaves(() => setSem(calcular()));
  }, [s]);
  return sem;
}

/** O campo da senha que abre as chaves aqui mesmo (o mesmo das Notas), na Estante e no painel da nuvem. */
export function ChavesDaNuvem({ classe = 'aviso-caixa' }: { readonly classe?: string }) {
  if (!useSemChavesAqui()) return null;
  return (
    <div class={classe} role="note" data-teste="nuvem-sem-chaves">
      <ChavesNesteAparelho t={t} idioma={tr.idioma()} />
    </div>
  );
}

/**
 * A pergunta antes de "Recuperar textos da nuvem" (RA-3/B4, o Alcy decidiu em 12/12 que basta o aviso): a recuperação traz
 * também o que cada aparelho revogado escreveu até ser revogado; a pergunta diz quais e desde quando.
 */
export function ConfirmacaoDaRecuperacao({ classe }: { readonly classe?: string }) {
  const [revogados, setRevogados] = useState<readonly AparelhoRevogado[]>([]);
  useEffect(() => {
    let vivo = true;
    void aparelhosRevogados()
      .catch(() => [])
      .then((l) => vivo && setRevogados(l));
    return () => {
      vivo = false;
    };
  }, []);
  return (
    <div class={classe} data-teste="recuperar-confirmacao">
      <p>{t('writer.nuvem.recuperar.confirmar')}</p>
      {revogados.length > 0 && (
        <ul class="recuperar-revogados" data-teste="recuperar-revogados">
          {revogados.map((r) => (
            <li key={r.aparelho}>{t('writer.nuvem.recuperar.revogado', { nome: r.nome || t('writer.nuvem.recuperar.sem-nome'), data: diaEHora(r.quando) })}</li>
          ))}
        </ul>
      )}
      <p>{t('writer.nuvem.recuperar.roubado')}</p>
    </div>
  );
}

/**
 * O andamento de "Recuperar textos da nuvem" (FB-0063): primeiro a estante descendo da nuvem (a barra sem fim: ainda não
 * se sabe quantas histórias há), depois "Recuperando os textos: 2 de 5" com a barra. Some quando a recuperação acaba.
 */
export function BarraDaRecuperacao() {
  const a = useAndamentoDaRecuperacao();
  if (!a) return null;
  const texto = a.total > 0 ? t('writer.nuvem.recuperando.andamento', { feitos: a.feitos, total: a.total }) : t('writer.nuvem.recuperando.estante');
  return (
    <div class="recuperar-andamento" role="status" aria-live="polite" data-teste="recuperar-andamento">
      <span>{texto}</span>
      {a.total > 0 ? <progress max={a.total} value={a.feitos} aria-label={texto} /> : <progress aria-label={texto} />}
    </div>
  );
}

/** Duas frases juntas, sem ponto dobrado ("…enviar.. Apertar"). */
const juntar = (a: string, b: string): string => `${/[.!?…]$/.test(a) ? a : `${a}.`} ${b}`;

function formatarHora(ms: number): string {
  try {
    return new Intl.DateTimeFormat(document.documentElement.lang || 'pt-BR', { hour: '2-digit', minute: '2-digit' }).format(new Date(ms));
  } catch {
    return '';
  }
}

/**
 * RA-6/B6: onde o painel cabe. Preso à direita do botão, ele sairia pela esquerda onde a barra quebra (no celular e em telas
 * médias, conforme o idioma e os botões, o botão fica à esquerda): aí vira `largo` (a largura da tela). E o botão da barra de
 * baixo da folha abriria o painel abaixo da tela: na metade de baixo, `acima`. Medido ao abrir e a cada mudança da janela.
 */
function useLugarDoPainel(aberto: boolean, caixa: { current: HTMLDivElement | null }): string {
  const [lugar, setLugar] = useState('');
  useLayoutEffect(() => {
    if (!aberto) return;
    const medir = () => {
      const c = caixa.current;
      if (!c) return;
      const rem = parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
      const largura = Math.min(20 * rem, window.innerWidth - 1.5 * rem);
      const r = c.getBoundingClientRect();
      const largo = r.right - largura < 0.75 * rem;
      const acima = r.top + r.height / 2 > window.innerHeight / 2;
      setLugar(`${largo ? ' largo' : ''}${acima ? ' acima' : ''}`);
    };
    medir();
    window.addEventListener('resize', medir);
    return () => window.removeEventListener('resize', medir);
  }, [aberto]);
  return lugar;
}

export function Nuvem() {
  const s = useSessao();
  const e = useSinc();
  const [aberto, setAberto] = useState(false);
  const [confirmarRecuperar, setConfirmarRecuperar] = useState(false);
  const recuperando = useRecuperando();
  const caixa = useRef<HTMLDivElement>(null);
  const botao = useRef<HTMLButtonElement>(null);
  const esperando = !s.soMemoria && s.modo === 'v1' && s.conta !== null && (s.contaNoNucleo || s.passagemPendente);
  const semChaves = useSemChavesAqui();
  const comPainel = esperando || (!s.soMemoria && s.conta !== null);
  const pr = s.sinc.progresso;
  const rede = s.sinc.rede ?? null;
  const lugar = useLugarDoPainel(aberto, caixa);

  useEffect(() => {
    if (!aberto) {
      setConfirmarRecuperar(false);
      return;
    }
    if (!comPainel) {
      setAberto(false);
      return;
    }
    const alvoFoco = esperando
      ? caixa.current?.querySelector<HTMLElement>(semChaves ? '[data-teste="nuvem-sem-chaves"] input, [data-teste="nuvem-sem-chaves"] button' : '[data-teste="nuvem-tentar-agora"]')
      : caixa.current?.querySelector<HTMLElement>('[data-teste="nuvem-sincronizar"]');
    alvoFoco?.focus();
    const fora = (ev: Event) => {
      if (!caixa.current?.contains(ev.target as Node)) setAberto(false);
    };
    const tecla = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') {
        ev.preventDefault();
        ev.stopPropagation();
        setAberto(false);
        botao.current?.focus();
      }
    };
    document.addEventListener('pointerdown', fora);
    addEventListener('keydown', tecla, true);
    return () => {
      document.removeEventListener('pointerdown', fora);
      removeEventListener('keydown', tecla, true);
    };
  }, [aberto, comPainel, esperando]);

  const recebendo = Boolean(pr && pr.recebendo > 0);
  const texto = esperando ? t('writer.nuvem.esperando') : recebendo && e.situacao !== 'erro' ? t('writer.nuvem.recebendo') : textoDaNuvem(e, s.soMemoria, rede === 'ao-vivo');
  const situacao = s.soMemoria ? 'memoria' : esperando ? 'esperando' : e.situacao;
  const problema = situacao === 'erro' || situacao === 'memoria';
  const icone = problema ? <IconeAviso tamanho={16} /> : e.situacao === 'enviando' && !esperando ? <IconeSobe tamanho={16} /> : <IconeNuvem tamanho={20} />;
  const titulo = esperando ? t('writer.nuvem.esperando.curto') : s.conta ? juntar(texto, t('writer.nuvem.agora')) : texto;
  const apertar = () => {
    if (comPainel) {
      setAberto((v) => !v);
      return;
    }
    // FB-0051: sem conta, a nuvem leva a entrar (no Writer OS, o Entrar do sistema; fora dele, o botão da conta do topo)
    if (!s.conta && !s.soMemoria) {
      if (noOS) pedir('conta');
      else document.querySelector<HTMLElement>(`.ekf-acoes button[aria-label="${t('nucleo.conta.entrar.ekfrase')}"]`)?.click();
      return;
    }
    avisar(texto, problema ? 'erro' : 'ok');
  };
  const revogado = s.motivoEspera === 'aparelho-revogado';
  const pendentesEnvio = pr?.pendentes ?? e.pendentes;
  const enviando = (pr?.enviando ?? 0) > 0 || pendentesEnvio > 0;
  const ultima = pr?.ultimaVez ?? e.ultimaVez;

  const recuperar = async () => {
    const r = await recuperarNuvemAgora();
    // faltou alguma história (RA-3/B3): a Estante fica com o "Tentar de novo"
    if (r.ok || r.faltaram > 0) {
      setAberto(false);
      setConfirmarRecuperar(false);
    }
    avisar(textoDaRecuperacao(r), r.ok ? 'ok' : 'erro');
  };

  return (
    <div class="nuvem-caixa" ref={caixa}>
      <button
        ref={botao}
        type="button"
        class={`nuvem ${situacao}`}
        title={titulo}
        aria-label={titulo}
        aria-expanded={comPainel ? aberto : undefined}
        onClick={apertar}
        data-teste="nuvem"
        data-situacao={situacao}
      >
        <span class="nuvem-icone">{icone}</span>
        {problema && (
          <span class="nuvem-texto" aria-hidden="true">
            {t('writer.nuvem.problema')}
          </span>
        )}
        {esperando && (
          <span class="nuvem-texto" aria-hidden="true">
            {t('writer.nuvem.esperando.curto')}
          </span>
        )}
      </button>
      {esperando && aberto && (
        <div class={`nuvem-popover${lugar}`} role="dialog" aria-label={t('writer.nuvem.esperando.curto')} data-teste="nuvem-esperando">
          {semChaves && !revogado ? (
            <ChavesDaNuvem classe="nuvem-chaves" />
          ) : (
            <p>{revogado ? t('writer.nuvem.esperando.revogado') : t('writer.nuvem.esperando')}</p>
          )}
          {revogado && confirmarRecuperar && (
            <ConfirmacaoDaRecuperacao classe="nuvem-alerta" />
          )}
          {revogado && <BarraDaRecuperacao />}
          <div class="acoes-linha">
            <button
              type="button"
              class="botao pequeno"
              onClick={() => {
                setAberto(false);
                botao.current?.focus();
              }}
              data-teste="nuvem-fechar"
            >
              {t('writer.fechar')}
            </button>
            {revogado && !confirmarRecuperar && (
              <button
                type="button"
                class="botao pequeno"
                onClick={() => setConfirmarRecuperar(true)}
                data-teste="nuvem-recuperar"
              >
                {t('writer.nuvem.recuperar')}
              </button>
            )}
            {revogado && confirmarRecuperar && (
              <button
                type="button"
                class="botao pequeno principal"
                disabled={recuperando}
                onClick={() => void recuperar()}
                data-teste="nuvem-recuperar-confirmar"
              >
                {recuperando ? t('writer.nuvem.recuperando') : t('writer.nuvem.recuperar')}
              </button>
            )}
            <button
              type="button"
              class="botao pequeno principal"
              onClick={() => {
                setAberto(false);
                botao.current?.focus();
                avisar(t('writer.nuvem.esperando.curto'));
                tentarNuvemAgora();
              }}
              data-teste="nuvem-tentar-agora"
            >
              {t('writer.nuvem.tentar-agora')}
            </button>
          </div>
        </div>
      )}
      {!esperando && comPainel && aberto && (
        <div class={`nuvem-popover${lugar}`} role="dialog" aria-label={texto} data-teste="nuvem-painel">
          <p>{texto}</p>
          <div class="nuvem-progresso">
            <div class="nuvem-linha">
              <span>{enviando ? t('writer.nuvem.progresso.envio', { count: Math.max(1, pendentesEnvio), n: Math.max(1, pendentesEnvio) }) : t('writer.nuvem.progresso.envio.zero')}</span>
              {enviando && <progress aria-label={t('writer.nuvem.enviando')} />}
            </div>
            <div class="nuvem-linha">
              <span>{recebendo ? t('writer.nuvem.progresso.recebimento') : t('writer.nuvem.progresso.recebimento.ok')}</span>
              {recebendo && <progress aria-label={t('writer.nuvem.recebendo')} />}
            </div>
            {pr && pr.passeando && pr.historiasTotal > 0 && (
              <div class="nuvem-linha">
                <span>{t('writer.nuvem.progresso.historias', { feitas: pr.historiasConcluidas, total: pr.historiasTotal })}</span>
                <progress max={pr.historiasTotal} value={pr.historiasConcluidas} />
              </div>
            )}
            {rede !== null && (
              <div class="nuvem-linha" data-teste="nuvem-rede" data-porque={rede}>
                <span>{rede === 'ao-vivo' ? t('writer.nuvem.rede.em-dia') : t('writer.nuvem.rede.fora', { porque: t(chaveDoPorque(REDE, rede)) })}</span>
              </div>
            )}
            {ultima !== null && <p class="nuvem-ultima">{t('writer.nuvem.progresso.ultima', { quando: formatarHora(ultima) })}</p>}
          </div>
          <div class="acoes-linha">
            <button
              type="button"
              class="botao pequeno"
              onClick={() => {
                setAberto(false);
                botao.current?.focus();
              }}
              data-teste="nuvem-fechar"
            >
              {t('writer.fechar')}
            </button>
            <button
              type="button"
              class="botao pequeno principal"
              onClick={() => {
                void s.sinc.sincronizar();
              }}
              data-teste="nuvem-sincronizar"
            >
              {t('writer.nuvem.sincronizar')}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
