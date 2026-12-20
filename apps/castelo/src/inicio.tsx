// SPDX-License-Identifier: MPL-2.0
/**
 * A página inicial que conta tudo (PI-2, 02/12/2026): as seções que aparecem enquanto se rola, debaixo da arte do
 * portão (`entrada.ts`) e do cartão com as escolhas. Textos `castelo.inicio.*`; os prints dos apps e o recorte do castelo
 * ficam em `public/inicio/` (tirados por `conferir/prints-inicio.mjs`), o QR do Pix em `public/apoiar/`.
 *
 * Aparecer ao rolar: cada `.revelar` ganha `.visivel` quando entra na tela (IntersectionObserver, sem script inline:
 * a CSP do site não deixa). Com `prefers-reduced-motion` ou sem o observador, tudo já nasce visível (o CSS também cobre).
 */
import type { ComponentChildren } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { LINKS, jogo, site } from '@ekfrase/interface';
import { DestaqueDesktop } from './desktop';
import { noMotor } from './motor';
import { emOrdemDosApps } from './ordem';

type T = (chave: string, vars?: Record<string, string | number>) => string;

/** Os apps abertos, na ordem da página, e os que estão a caminho. */
const APPS = ['maker', 'writer', 'notas', 'biblioteca'] as const;
// O Vernákula saiu do ar como app usável em 05/12/2026 (docs/REDE.md §8): volta para a lista dos que virão.
const A_CAMINHO = ['vernakula', 'persis', 'books', 'tutti', 'aqy', 'aldeia'] as const;

/** O Pix do Ekfrase (pedido do Alcy, 02/12/2026; conta PJ do Nubank). Um jeito para quem está fora do Brasil vem depois. */
export const PIX = { chave: '19e6b966-3d2a-4aff-a6d4-425c050ddfe9', cnpj: '51.851.955/0001-93' } as const;

const REPOSITORIO = LINKS.codigo;

/** Liga o "aparecer ao rolar" em todo `.revelar` de dentro de `raiz`. */
function useRevelar(raiz: { current: HTMLElement | null }): void {
  useEffect(() => {
    const el = raiz.current;
    if (!el) return;
    const itens = [...el.querySelectorAll<HTMLElement>('.revelar')];
    const parado = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (parado || typeof IntersectionObserver === 'undefined') {
      for (const i of itens) i.classList.add('visivel');
      return;
    }
    const olho = new IntersectionObserver(
      (vistos) => {
        for (const v of vistos) {
          if (!v.isIntersecting) continue;
          v.target.classList.add('visivel');
          olho.unobserve(v.target);
        }
      },
      { rootMargin: '0px 0px -8% 0px', threshold: 0.12 },
    );
    for (const i of itens) olho.observe(i);
    return () => olho.disconnect();
  }, []);
}

function Secao({ id, titulo, children }: { id: string; titulo: string; children: ComponentChildren }) {
  return (
    <section class={`inicio-secao secao-${id}`} aria-labelledby={`inicio-${id}-t`}>
      <h2 id={`inicio-${id}-t`} class="revelar">
        {titulo}
      </h2>
      {children}
    </section>
  );
}

/** Uma lista de pontos com título e texto (`<base>.<n>.t` e `.p`). */
function Pontos({ t, base, n }: { t: T; base: string; n: number }) {
  return (
    <ul class="inicio-pontos">
      {Array.from({ length: n }, (_, i) => (
        <li key={i} class="revelar">
          <strong>{t(`${base}.${i + 1}.t`)}</strong>
          <span>{t(`${base}.${i + 1}.p`)}</span>
        </li>
      ))}
    </ul>
  );
}

function CopiarChave({ t }: { t: T }) {
  const [copiada, setCopiada] = useState(false);
  const copiar = async () => {
    try {
      await navigator.clipboard.writeText(PIX.chave);
      setCopiada(true);
      setTimeout(() => setCopiada(false), 2500);
    } catch {
      /* sem a área de transferência: a chave está à vista para copiar à mão */
    }
  };
  return (
    <button type="button" class="botao" onClick={copiar} aria-live="polite">
      {copiada ? t('castelo.inicio.apoiar.copiada') : t('castelo.inicio.apoiar.copiar')}
    </button>
  );
}

export function SecoesDoInicio({ t, escuro, nome, escolhas, idioma }: { t: T; escuro: boolean; nome: (id: string) => string; escolhas: ComponentChildren; idioma: string }) {
  // os apps em ordem alfabética, os abertos e depois os que virão (pedido do Alcy, 20/12/2026)
  const nomeACaminho = (id: string) => (id === 'books' ? t(`castelo.inicio.nome.${id}`) : nome(id));
  const abertos = emOrdemDosApps(APPS, nome, undefined, idioma);
  const aCaminho = emOrdemDosApps(A_CAMINHO, nomeACaminho, undefined, idioma);
  const raiz = useRef<HTMLDivElement>(null);
  useRevelar(raiz);
  const tema = escuro ? 'escuro' : 'claro';
  return (
    <div class="inicio" ref={raiz}>
      {!noMotor() && <DestaqueDesktop t={t} />}
      <Secao id="missao" titulo={t('castelo.inicio.missao.t')}>
        <p class="inicio-intro revelar">{t('castelo.inicio.missao.p')}</p>
        <Pontos t={t} base="castelo.inicio.missao" n={3} />
        <p class="inicio-links revelar">
          <a href={site.pagina('futuro')}>{t('castelo.inicio.missao.futuro')}</a>
        </p>
      </Secao>

      <Secao id="ia" titulo={t('castelo.inicio.ia.t')}>
        <p class="inicio-intro revelar">{t('castelo.inicio.ia.p')}</p>
        <p class="inicio-intro revelar">{t('castelo.inicio.ia.p2')}</p>
        <p class="inicio-links revelar">
          <a href={REPOSITORIO} target="_blank" rel="noopener">
            {t('castelo.conferir.link.codigo')}
          </a>
          <a href={`${REPOSITORIO}/tree/main/docs/revisao`} target="_blank" rel="noopener">
            {t('castelo.inicio.seguranca.revisoes')}
          </a>
        </p>
      </Secao>

      <Secao id="apps" titulo={t('castelo.inicio.apps.t')}>
        <p class="inicio-intro revelar">{t('castelo.inicio.apps.p')}</p>
        <ul class="inicio-apps">
          {abertos.map((id) => (
            <li key={id} class="inicio-app revelar">
              {/* retrátil: fechado, só o nome e o botão; aberto, o print e a descrição */}
              <details class="retratil">
                <summary>
                  <h3>{nome(id)}</h3>
                </summary>
                <div class="inicio-app-corpo">
                  <img
                    src={`/inicio/${id}-${tema}.webp`}
                    alt={t('castelo.inicio.apps.print', { app: nome(id) })}
                    width={720}
                    height={450}
                    loading="lazy"
                    decoding="async"
                  />
                  <p>{t(`castelo.inicio.apps.${id}`)}</p>
                </div>
              </details>
              <a class="botao principal" href={`/${id}/`}>
                {t('castelo.inicio.apps.abrir')}
              </a>
            </li>
          ))}
        </ul>
        <h3 class="inicio-subtitulo revelar">{t('castelo.inicio.caminho.t')}</h3>
        <ul class="inicio-caminho">
          {aCaminho.map((id) => (
            <li key={id} class="revelar">
              <details class="retratil">
                <summary>
                  <strong>{nomeACaminho(id)}</strong>
                </summary>
                <span>{t(`castelo.inicio.caminho.${id}`)}</span>
              </details>
            </li>
          ))}
        </ul>
      </Secao>

      <Secao id="seguranca" titulo={t('castelo.inicio.seguranca.t')}>
        <p class="inicio-intro revelar">{t('castelo.inicio.seguranca.p')}</p>
        <ul class="inicio-lista">
          {[1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((n) => (
            <li key={n} class="revelar">
              {t(`castelo.inicio.seguranca.${n}`)}
            </li>
          ))}
        </ul>
        <h3 class="inicio-subtitulo revelar">{t('castelo.inicio.caminho.t')}</h3>
        <ul class="inicio-lista a-caminho">
          {[1].map((n) => (
            <li key={n} class="revelar">
              {t(`castelo.inicio.seguranca.caminho.${n}`)}
            </li>
          ))}
        </ul>
        <p class="inicio-links revelar">
          <a href={`${REPOSITORIO}/tree/main/docs/revisao`} target="_blank" rel="noopener">
            {t('castelo.inicio.seguranca.revisoes')}
          </a>
          <a href={site.pagina('conferir')}>{t('castelo.inicio.seguranca.conferir')}</a>
          <a href={site.pagina('privacidade')}>{t('castelo.inicio.seguranca.privacidade')}</a>
        </p>
      </Secao>

      <Secao id="jeito" titulo={t('castelo.inicio.jeito.t')}>
        <Pontos t={t} base="castelo.inicio.jeito" n={5} />
      </Secao>

      <Secao id="castelo" titulo={t('castelo.inicio.castelo.t')}>
        <div class="inicio-castelo revelar">
          <img src={`/inicio/castelo-${tema}.webp`} alt={t('castelo.inicio.castelo.arte')} width={720} height={450} loading="lazy" decoding="async" />
          <div>
            <p>{t('castelo.inicio.castelo.p')}</p>
            <a class="botao principal" href={jogo.patio}>
              {t('castelo.inicio.castelo.entrar')}
            </a>
          </div>
        </div>
      </Secao>

      <Secao id="parte" titulo={t('castelo.inicio.parte.t')}>
        <ul class="inicio-pontos">
          {[
            [1, REPOSITORIO],
            [2, `${REPOSITORIO}/blob/main/docs/DESENVOLVER.md`],
            [3, `${REPOSITORIO}/blob/main/CONTRIBUTING.md`],
            [4, ''],
            [5, `${REPOSITORIO}/discussions`],
          ].map(([n, link]) => (
            <li key={n} class="revelar">
              <strong>
                {link ? (
                  <a href={link as string} target="_blank" rel="noopener">
                    {t(`castelo.inicio.parte.${n}.t`)}
                  </a>
                ) : (
                  t(`castelo.inicio.parte.${n}.t`)
                )}
              </strong>
              <span>{t(`castelo.inicio.parte.${n}.p`)}</span>
            </li>
          ))}
        </ul>
      </Secao>

      <Secao id="apoiar" titulo={t('castelo.inicio.apoiar.t')}>
        <p class="inicio-intro revelar">{t('castelo.inicio.apoiar.p')}</p>
        <div class="inicio-pix revelar">
          <img src="/apoiar/pix.png" alt={t('castelo.inicio.apoiar.qr')} width={290} height={290} loading="lazy" decoding="async" />
          <div>
            <p>{t('castelo.inicio.apoiar.pix')}</p>
            <p class="inicio-chave">
              <small>{t('castelo.inicio.apoiar.chave')}</small>
              <code>{PIX.chave}</code>
              <small>{t('castelo.inicio.apoiar.para', { cnpj: PIX.cnpj })}</small>
            </p>
            <CopiarChave t={t} />
            <p class="dica">{t('castelo.inicio.apoiar.fora')}</p>
          </div>
        </div>
      </Secao>

      <section class="inicio-secao inicio-fecho revelar" aria-labelledby="inicio-fecho-t">
        <h2 id="inicio-fecho-t">{t('castelo.inicio.fecho.t')}</h2>
        {escolhas}
      </section>
    </div>
  );
}
