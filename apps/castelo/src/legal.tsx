// SPDX-License-Identifier: MPL-2.0

import { AvisoBeta } from '@ekfrase/interface';
import type { ComponentChild } from 'preact';

/**
 * As quatro páginas do rodapé (FB-0025): Sobre, Contato, Privacidade e Termos de Uso. O texto mora
 * todo em `locales/<idioma>/castelo.json`: `legal.<página>.titulo`, `.intro` e, por seção,
 * `legal.<página>.<n>.t` (título) e `.p` (corpo). No corpo, uma linha em branco separa parágrafos e
 * um bloco cujas linhas começam com "- " vira lista. Endereços de e-mail e https viram links.
 */
export const PAGINAS_LEGAIS = ['sobre', 'contato', 'privacidade', 'termos'] as const;
export type PaginaLegal = (typeof PAGINAS_LEGAIS)[number];

/** Quantas seções cada página tem (o teste confere que cada chave existe nos idiomas). */
export const SECOES: Readonly<Record<PaginaLegal, number>> = { sobre: 6, contato: 6, privacidade: 15, termos: 14 };

type T = (chave: string, params?: Record<string, string | number>) => string;

const LINK = /([\w.+-]+@[\w-]+\.[\w.-]+|https:\/\/[^\s)]+)/g;

function comLinks(texto: string): ComponentChild[] {
  return texto.split(LINK).map((parte, i) => {
    if (i % 2 === 0) return parte;
    return (
      <a key={i} href={parte.includes('@') ? `mailto:${parte}` : parte} {...(parte.startsWith('https') ? { target: '_blank', rel: 'noopener' } : {})}>
        {parte}
      </a>
    );
  });
}

function Corpo({ texto }: { texto: string }) {
  return (
    <>
      {texto.split('\n\n').map((bloco, i) =>
        bloco.startsWith('- ') ? (
          <ul key={i}>
            {bloco.split('\n').map((linha, j) => (
              <li key={j}>{comLinks(linha.replace(/^- /, ''))}</li>
            ))}
          </ul>
        ) : (
          <p key={i}>{comLinks(bloco)}</p>
        ),
      )}
    </>
  );
}

export function PaginaLegal({ t, pagina }: { t: T; pagina: PaginaLegal }) {
  const secoes = Array.from({ length: SECOES[pagina] }, (_, i) => i + 1);
  return (
    <main class="portal legal">
      <h1>{t(`castelo.legal.${pagina}.titulo`)}</h1>
      <p class="lema">{t(`castelo.legal.${pagina}.intro`)}</p>
      {pagina === 'sobre' && <AvisoBeta t={t} />}
      {(pagina === 'privacidade' || pagina === 'termos') && <p class="dica">{t('castelo.legal.atualizado')}</p>}
      {secoes.map((n) => (
        <section key={n}>
          <h2>{t(`castelo.legal.${pagina}.${n}.t`)}</h2>
          <Corpo texto={t(`castelo.legal.${pagina}.${n}.p`)} />
        </section>
      ))}
      <p>
        <a href="/">{t('castelo.legal.voltar')}</a>
      </p>
    </main>
  );
}
