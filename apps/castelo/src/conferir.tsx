// SPDX-License-Identifier: MPL-2.0

import { LINKS } from '@ekfrase/interface';

type T = (chave: string, params?: Record<string, string | number>) => string;

/**
 * A página "Conferir este site" (`/conferir`): só o passo a passo de conferir o ekfrase.com pelos repositórios
 * públicos (clonar, `npm ci`, `npm run conferir-site`). Não confere nada dentro do navegador, de propósito (S1,
 * 10/12/2026): uma conferência que vem do próprio site depende do próprio site. A ferramenta que confere é
 * `scripts/conferir-site.ts`; o CI do público (`site.yml`) faz o mesmo todo dia. A seção "O que a conferência não
 * pega" (19/12/2026) diz os limites provados com um proxy adulterado: os arquivos do servidor (`api/`, `.htaccess`),
 * página fora da lista e servidor que entrega uma coisa a quem confere e outra aos demais.
 */
export function ConferirSite({ t }: { t: T }) {
  const repositorio = LINKS.codigo;

  return (
    <main class="portal legal conferir">
      <h1>{t('castelo.conferir.titulo')}</h1>
      <p class="lema">{t('castelo.conferir.intro')}</p>

      <section>
        <h2>{t('castelo.conferir.como.t')}</h2>
        <ul>
          {[1, 2, 3].map((n) => (
            <li key={n}>{t(`castelo.conferir.como.${n}`)}</li>
          ))}
        </ul>
      </section>

      <section>
        <h2>{t('castelo.conferir.passos.t')}</h2>
        <ol>
          <li>{t('castelo.conferir.passo.1')}</li>
          <li>
            {t('castelo.conferir.passo.2')}
            <pre>
              <code>{`git clone ${repositorio}\ncd ekfrase\nnpm ci`}</code>
            </pre>
          </li>
          <li>
            {t('castelo.conferir.passo.3')}
            <pre>
              <code>npm run conferir-site</code>
            </pre>
          </li>
        </ol>
        <h3>{t('castelo.conferir.resultado.t')}</h3>
        <p>{t('castelo.conferir.resultado.p')}</p>
        <p>{t('castelo.conferir.montagem')}</p>
      </section>

      <section>
        <h2>{t('castelo.conferir.nao.t')}</h2>
        <p>{t('castelo.conferir.nao.p')}</p>
        <ul>
          {[1, 2, 3, 4].map((n) => (
            <li key={n}>{t(`castelo.conferir.nao.${n}`)}</li>
          ))}
        </ul>
      </section>

      <section>
        <h2>{t('castelo.conferir.limite.t')}</h2>
        <p>{t('castelo.conferir.limite.p')}</p>
        <ul>
          <li>
            <a href={`${repositorio}/actions/workflows/site.yml`} target="_blank" rel="noopener">
              {t('castelo.conferir.link.ci')}
            </a>
          </li>
          <li>
            <a href={`${repositorio}/tree/publicacoes/publicacoes`} target="_blank" rel="noopener">
              {t('castelo.conferir.link.publicacoes')}
            </a>
          </li>
          <li>
            <a href={repositorio} target="_blank" rel="noopener">
              {t('castelo.conferir.link.codigo')}
            </a>
          </li>
        </ul>
        <p>{t('castelo.conferir.baixado')}</p>
      </section>

      <p>
        <a href="/">{t('castelo.legal.voltar')}</a>
      </p>
    </main>
  );
}
