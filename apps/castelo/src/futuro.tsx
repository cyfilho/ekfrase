// SPDX-License-Identifier: MPL-2.0

import { LINKS, site } from '@ekfrase/interface';

type T = (chave: string, params?: Record<string, string | number>) => string;

/** Quantos itens cada bloco da página "Para onde vamos" tem (o teste confere os idiomas). */
export const FUNDACAO = 5;
export const PILARES = 5;
export const FASES = 6;
export const LIMITES = 5;

const lista = (n: number): number[] => Array.from({ length: n }, (_, i) => i + 1);

/**
 * A página pública "Para onde vamos" (`/futuro`; `docs/REDE.md` §5, §8 e §9): explica em palavras
 * simples a visão da Rede Ékfrase, o que já está de pé hoje, as próximas fases e os limites honestos.
 */
export function ParaOndeVamos({ t }: { t: T }) {
  const repositorio = LINKS.codigo;
  return (
    <main class="portal legal futuro">
      <h1>{t('castelo.futuro.titulo')}</h1>
      <p class="lema">{t('castelo.futuro.intro')}</p>
      <p class="dica">{t('castelo.futuro.atualizado')}</p>

      <section>
        <h2>{t('castelo.futuro.hoje.t')}</h2>
        <p>{t('castelo.futuro.hoje.p')}</p>
        <ul>
          {lista(FUNDACAO).map((n) => (
            <li key={n}>{t(`castelo.futuro.hoje.${n}`)}</li>
          ))}
        </ul>
      </section>

      <section>
        <h2>{t('castelo.futuro.pilares.t')}</h2>
        <p>{t('castelo.futuro.pilares.p')}</p>
        <ul class="futuro-pilares">
          {lista(PILARES).map((n) => (
            <li key={n}>
              <strong>{t(`castelo.futuro.pilar.${n}.t`)}</strong>
              <span>{t(`castelo.futuro.pilar.${n}.p`)}</span>
            </li>
          ))}
        </ul>
      </section>

      <section>
        <h2>{t('castelo.futuro.fases.t')}</h2>
        <p>{t('castelo.futuro.fases.p')}</p>
        <ol class="futuro-fases">
          {lista(FASES).map((n) => (
            <li key={n}>
              <small class="futuro-etiqueta">{t(`castelo.futuro.fase.${n}.etiqueta`)}</small>
              <strong>{t(`castelo.futuro.fase.${n}.t`)}</strong>
              <p>{t(`castelo.futuro.fase.${n}.p`)}</p>
            </li>
          ))}
        </ol>
        <p class="futuro-paralelo">
          <strong>{t('castelo.futuro.paralelo.t')}</strong> {t('castelo.futuro.paralelo.p')}
        </p>
      </section>

      <section>
        <h2>{t('castelo.futuro.limites.t')}</h2>
        <p>{t('castelo.futuro.limites.p')}</p>
        <ul>
          {lista(LIMITES).map((n) => (
            <li key={n}>{t(`castelo.futuro.limite.${n}`)}</li>
          ))}
        </ul>
      </section>

      <section>
        <h2>{t('castelo.futuro.links.t')}</h2>
        <ul>
          <li>
            <a href={`${repositorio}/blob/main/docs/ARQUITETURA.md`} target="_blank" rel="noopener">
              {t('castelo.futuro.links.arquitetura')}
            </a>
          </li>
          <li>
            <a href={`${repositorio}/blob/main/docs/SERVIDOR.md`} target="_blank" rel="noopener">
              {t('castelo.futuro.links.servidor')}
            </a>
          </li>
          <li>
            <a href={site.pagina('conferir')}>{t('castelo.futuro.links.conferir')}</a>
          </li>
          <li>
            <a href={`${repositorio}/discussions`} target="_blank" rel="noopener">
              {t('castelo.futuro.links.forum')}
            </a>
          </li>
        </ul>
      </section>

      <p>
        <a href={site.inicio}>{t('castelo.legal.voltar')}</a>
      </p>
    </main>
  );
}
