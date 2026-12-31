// SPDX-License-Identifier: MPL-2.0

/**
 * A tela "REDE E APARELHOS" (X4, `docs/ARQUITETURA.md` §7.3): por onde os documentos andam entre os aparelhos da pessoa,
 * cada caminho ligado ou não, e o porquê. Por enquanto só o estado: nenhum botão que não funciona.
 *
 * Quando o app tem um `Sincronizador` ligado, ele passa o `estado` (o de verdade, ao vivo). Sem ele, a tela confere
 * sozinha o que existe: o canal entre as abas, a internet, a conta e se o servidor conhece as rotas `docs/*` (e tem o
 * sodium). O pendrive é sempre "só quando você pede".
 *
 * No Ekfrase Desktop, também o servidor da rede (X13-8): a linha dele na lista e, embaixo, pôr ou tirar (`ServidorDaRede.tsx`).
 *
 * Os AVISOS (X4c-3, R2e M7, A4 e M4) vêm do `estado`: o aparelho que assinou duas histórias, a base que não bate e o
 * certificado em conflito. Para os aparelhos da própria pessoa (`aparelhos`, endereço → nome), menos este e menos no
 * certificado (o aparelho continua de quem era), aparece
 * "Tirar este aparelho": o app passa `aoTirar` (tirar pede a senha, na seção "Seus aparelhos").
 */
import type { AvisoDaRede, EstadoDaRede, PorqueDoTransporte, SituacaoDaLigacao } from '@ekfrase/transporte';
import { REDE } from '@ekfrase/transporte/caminhos';
import type { FunctionComponent } from 'preact';
import { useEffect, useState } from 'preact/hooks';
import { SecaoDaMidia } from './abrir-por-midia.tsx';
import { ponteDoDesktop } from './motor.ts';
import { aoMudarConta, contaAtual, noServidorEkfrase, pedir } from './ponte.ts';
import type { PropsDoServidorDaRede } from './ServidorDaRede.tsx';
import type { T } from './tipos.ts';

interface Caminho {
  readonly id: string;
  readonly disponivel: boolean;
  readonly porque: PorqueDoTransporte;
}

/** Os caminhos que a tela conhece (os outros, quando existirem, entram com o nome deles). */
const NOMES: Readonly<Record<string, string>> = { aparelho: 'aparelho', ponte: 'ponte', servidor: 'servidor', [REDE]: REDE, pacote: 'pacote' };

/** O porquê do servidor da rede tem texto próprio onde o da nuvem falaria de outra coisa. */
const DA_REDE: ReadonlySet<PorqueDoTransporte> = new Set(['ao-vivo', 'sem-ligacao', 'aparelho-recusado', 'servidor-mudou']);
export const chaveDoPorque = (id: string, porque: PorqueDoTransporte): string => `nucleo.rede.${id === REDE && DA_REDE.has(porque) ? 'porque_rede' : 'porque'}.${porque}`;

const DA_SITUACAO: Readonly<Record<SituacaoDaLigacao, PorqueDoTransporte>> = { aberta: 'ao-vivo', fechada: 'sem-ligacao', recusada: 'aparelho-recusado', 'servidor-mudou': 'servidor-mudou' };
/** A linha do servidor da rede, pela ligação desta página; vem depois da nuvem. */
function comARede(caminhos: Caminho[], s: SituacaoDaLigacao | null): Caminho[] {
  if (s === null || caminhos.some((c) => c.id === REDE)) return caminhos;
  const i = caminhos.findIndex((c) => c.id === 'pacote');
  const linha: Caminho = { id: REDE, disponivel: s === 'aberta', porque: DA_SITUACAO[s] };
  return i < 0 ? [...caminhos, linha] : [...caminhos.slice(0, i), linha, ...caminhos.slice(i)];
}

/** A parte de pôr e tirar o servidor da rede: só no Desktop que sabe dele, e só então o que está atrás dela carrega. */
function SecaoDoServidorDaRede(p: PropsDoServidorDaRede) {
  const [Tela, setTela] = useState<FunctionComponent<PropsDoServidorDaRede> | null>(null);
  useEffect(() => {
    if (!ponteDoDesktop()?.servidorDaRede) return;
    let vivo = true;
    void import('./ServidorDaRede.tsx').then((m) => vivo && setTela(() => m.ServidorDaRede));
    return () => {
      vivo = false;
    };
  }, []);
  return Tela ? <Tela {...p} /> : null;
}

/** O que existe neste navegador agora, sem ligar nada. */
export async function conferirRede(): Promise<Caminho[]> {
  const temCanal = typeof (globalThis as { BroadcastChannel?: unknown }).BroadcastChannel === 'function';
  const aparelho: Caminho = { id: 'aparelho', disponivel: temCanal, porque: temCanal ? 'ligado' : 'sem-canal' };
  const pacote: Caminho = { id: 'pacote', disponivel: false, porque: 'pela-tela' };
  const ponte = async (): Promise<Caminho> => {
    const id = noServidorEkfrase() ? 'servidor' : 'ponte';
    const nao = (porque: PorqueDoTransporte): Caminho => ({ id, disponivel: false, porque });
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return nao('sem-internet');
    const conta = contaAtual();
    if (conta.carregando || !conta.conta || conta.semServidor) return nao('sem-conta');
    const saude = await pedir<{ sodium?: boolean }>('GET', 'saude');
    if (!saude.ok) return nao(saude.erro === 'rede' ? 'sem-internet' : 'erro');
    if (saude.sodium === false) return nao('sem-sodium');
    const r = await pedir('GET', 'docs/espacos');
    if (r.ok) return { id, disponivel: true, porque: 'ligado' };
    const porErro: Record<string, PorqueDoTransporte> = { rede: 'sem-internet', login: 'sem-conta', rota: 'servidor-antigo', sem_sodium: 'sem-sodium' };
    return nao(porErro[r.erro] ?? 'erro');
  };
  return [aparelho, await ponte(), pacote];
}

/** Quando o aviso foi visto, para ler (o dia e a hora). */
function dataDoAviso(idioma: string, ms: number): string {
  if (!ms) return '';
  try {
    return new Intl.DateTimeFormat(idioma, { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(ms));
  } catch {
    return new Date(ms).toLocaleString();
  }
}

export interface OpcoesDaRede {
  readonly t: T;
  readonly classe?: string;
  readonly estado?: EstadoDaRede;
  /** Os aparelhos da própria pessoa (endereço → nome): só eles têm "Tirar este aparelho". */
  readonly aparelhos?: Readonly<Record<string, string>>;
  /** O endereço deste aparelho (ele não se tira por aqui). */
  readonly esteAparelho?: string;
  /** "Tirar este aparelho": o app leva a pessoa a tirar (com a senha, como em "Seus aparelhos"). */
  readonly aoTirar?: (aparelho: string) => void;
  readonly idioma?: string;
}

function Aviso({ t, aviso, nome, eDaPessoa, eEste, aoTirar, idioma }: { t: T; aviso: AvisoDaRede; nome: string | undefined; eDaPessoa: boolean; eEste: boolean; aoTirar: ((aparelho: string) => void) | undefined; idioma: string }) {
  const quem = nome || t('nucleo.rede.aviso.aparelho', { endereco: aviso.aparelho.slice(0, 8) });
  const visto = dataDoAviso(idioma, aviso.quando);
  return (
    <li class="ekf-aparelho ekf-aviso-rede" data-aviso={aviso.tipo} data-aparelho={aviso.aparelho}>
      <span class="ekf-aparelho-nome">
        <strong>{quem}</strong>
        {eEste && <span class="ekf-etiqueta">{t('nucleo.chaves.aparelhos.este')}</span>}
      </span>
      <span class="ekf-alerta">{t(`nucleo.rede.aviso.${aviso.tipo}`)}</span>
      <small>
        {[aviso.docs.length > 0 ? t('nucleo.rede.aviso.docs', { count: aviso.docs.length }) : '', visto ? t('nucleo.rede.aviso.visto', { data: visto }) : '']
          .filter(Boolean)
          .join(' · ')}
      </small>
      <small>{t(aviso.tipo === 'certificado' ? 'nucleo.rede.aviso.dica_certificado' : eEste ? 'nucleo.rede.aviso.dica_este' : eDaPessoa ? 'nucleo.rede.aviso.dica_seu' : 'nucleo.rede.aviso.dica_alheio')}</small>
      {eDaPessoa && !eEste && aoTirar && aviso.tipo !== 'certificado' && (
        <span class="ekf-linha">
          <button type="button" class="ekf-botao" onClick={() => aoTirar(aviso.aparelho)}>
            {t('nucleo.rede.aviso.tirar')}
          </button>
        </span>
      )}
    </li>
  );
}

export function RedeEAparelhos({ t, classe = 'ekf-secao', estado, aparelhos, esteAparelho, aoTirar, idioma }: OpcoesDaRede) {
  const [conferidos, setConferidos] = useState<Caminho[] | null>(null);
  const [rede, setRede] = useState<SituacaoDaLigacao | null>(null);
  useEffect(() => {
    if (estado) return;
    let vivo = true;
    const conferir = () => void conferirRede().then((c) => vivo && setConferidos(c));
    conferir();
    const parar = aoMudarConta(conferir);
    globalThis.addEventListener?.('online', conferir);
    globalThis.addEventListener?.('offline', conferir);
    return () => {
      vivo = false;
      parar();
      globalThis.removeEventListener?.('online', conferir);
      globalThis.removeEventListener?.('offline', conferir);
    };
  }, [estado]);
  const caminhos: Caminho[] | null = estado ? estado.caminhos.map((c) => ({ id: c.id, disponivel: c.capacidade.disponivel, porque: c.capacidade.porque })) : conferidos && comARede(conferidos, rede);
  return (
    <section class={classe} data-ekf-secao="rede">
      <h2>{t('nucleo.rede.titulo')}</h2>
      <div class="ekf-secao">
        <p class="ekf-dica">{t('nucleo.rede.intro')}</p>
        {!caminhos ? (
          <p class="ekf-dica" role="status">
            {t('nucleo.rede.conferindo')}
          </p>
        ) : (
          <ul class="ekf-lista-chaves" aria-live="polite">
            {caminhos
              .filter((c) => NOMES[c.id])
              .map((c) => (
                <li key={c.id} class="ekf-aparelho" data-caminho={c.id} data-ligado={c.disponivel ? 'sim' : 'nao'}>
                  <span class="ekf-aparelho-nome">
                    <strong>{t(`nucleo.rede.caminho.${NOMES[c.id]}`)}</strong>
                    <span class="ekf-etiqueta">{t(c.disponivel ? 'nucleo.rede.ligado' : 'nucleo.rede.desligado')}</span>
                  </span>
                  <small>{t(chaveDoPorque(c.id, c.porque))}</small>
                </li>
              ))}
          </ul>
        )}
        {estado && estado.avisos.length > 0 && (
          <div class="ekf-secao" data-ekf-secao="rede-avisos">
            <h3>{t('nucleo.rede.aviso.titulo')}</h3>
            <p class="ekf-dica">{t('nucleo.rede.aviso.intro')}</p>
            <ul class="ekf-lista-chaves" aria-live="polite">
              {estado.avisos.map((a) => (
                <Aviso
                  key={`${a.tipo}:${a.aparelho}:${a.outra ?? ''}`}
                  t={t}
                  aviso={a}
                  nome={aparelhos?.[a.aparelho]}
                  eDaPessoa={!!aparelhos && Object.hasOwn(aparelhos, a.aparelho)}
                  eEste={a.aparelho === esteAparelho}
                  aoTirar={aoTirar}
                  idioma={idioma || (typeof document !== 'undefined' ? document.documentElement.lang : '') || 'pt-BR'}
                />
              ))}
            </ul>
          </div>
        )}
        <SecaoDoServidorDaRede t={t} aoSaber={setRede} />
        <SecaoDaMidia t={t} {...(idioma ? { idioma } : {})} />
      </div>
    </section>
  );
}
