// SPDX-License-Identifier: MPL-2.0

import { LINKS, site } from '@ekfrase/interface';

type T = (chave: string, params?: Record<string, string | number>) => string;

/** Quantos itens cada bloco da página "Para onde vamos" tem (o teste confere os idiomas). */
export const FUNDACAO = 5;
export const PILARES = 5;
export const FASES = 6;
export const LIMITES = 5;

/** Todas as chaves dos diagramas ilustrativos (o teste confere em pt-BR e en). */
export const CHAVES_DIAG = [
  'diag.rede.titulo',
  'diag.rede.legenda',
  'diag.rede.aria',
  'diag.rede.comum.t',
  'diag.rede.comum.centro',
  'diag.rede.comum.nota',
  'diag.rede.ekfrase.t',
  'diag.rede.ekfrase.pc',
  'diag.rede.ekfrase.cel',
  'diag.rede.ekfrase.escola',
  'diag.rede.ekfrase.comunidade',
  'diag.rede.ekfrase.nota',
  'diag.caminhos.titulo',
  'diag.caminhos.legenda',
  'diag.caminhos.aria',
  'diag.caminhos.origem',
  'diag.caminhos.local',
  'diag.caminhos.local.sub',
  'diag.caminhos.pendrive',
  'diag.caminhos.pendrive.sub',
  'diag.caminhos.internet',
  'diag.caminhos.internet.sub',
  'diag.caminhos.radio',
  'diag.caminhos.radio.sub',
  'diag.pagina.titulo',
  'diag.pagina.legenda',
  'diag.pagina.aria',
  'diag.pagina.origem.t',
  'diag.pagina.origem.sub',
  'diag.pagina.horario',
  'diag.pagina.ponte.t',
  'diag.pagina.ponte.sub',
  'diag.pagina.visita.t',
  'diag.pagina.visita.sub',
  'diag.pagina.controle',
] as const;

const lista = (n: number): number[] => Array.from({ length: n }, (_, i) => i + 1);

function Cadeado({ x, y }: { x: number; y: number }) {
  return (
    <g transform={`translate(${x}, ${y})`}>
      <path d="M-5 -2v-3a5 5 0 0 1 10 0v3" fill="none" stroke="var(--frio)" stroke-width="2" stroke-linecap="round" />
      <rect x="-7" y="-2" width="14" height="10" rx="2" fill="var(--frio)" />
      <circle cx="0" cy="3" r="1.5" fill="var(--papel)" />
    </g>
  );
}

/** Diagrama 1: comparação visual entre internet centralizada e Rede Ékfrase (P2P). */
function DiagramaRede({ t }: { t: T }) {
  return (
    <figure class="futuro-diagrama" role="group" aria-label={t('castelo.futuro.diag.rede.aria')}>
      <h3 class="futuro-diag-titulo">{t('castelo.futuro.diag.rede.titulo')}</h3>
      <div class="futuro-diag-grade">
        <div class="futuro-diag-cartao">
          <h4>{t('castelo.futuro.diag.rede.comum.t')}</h4>
          <svg viewBox="0 0 280 156" class="futuro-diag-svg" aria-hidden="true">
            <line x1="40" y1="30" x2="140" y2="78" stroke="var(--erro)" stroke-width="2" stroke-dasharray="4 3" />
            <line x1="240" y1="30" x2="140" y2="78" stroke="var(--erro)" stroke-width="2" stroke-dasharray="4 3" />
            <line x1="40" y1="126" x2="140" y2="78" stroke="var(--erro)" stroke-width="2" stroke-dasharray="4 3" />
            <line x1="240" y1="126" x2="140" y2="78" stroke="var(--erro)" stroke-width="2" stroke-dasharray="4 3" />
            {[
              [40, 30],
              [240, 30],
              [40, 126],
              [240, 126],
            ].map(([cx, cy], i) => (
              <circle key={i} cx={cx} cy={cy} r="13" fill="var(--papel-forte)" stroke="var(--borda)" stroke-width="2" />
            ))}
            <rect x="64" y="54" width="152" height="48" rx="6" fill="var(--erro-fundo)" stroke="var(--erro)" stroke-width="2" />
            <text x="140" y="82" text-anchor="middle" fill="var(--tinta)" font-size="12" font-weight="700">
              {t('castelo.futuro.diag.rede.comum.centro')}
            </text>
          </svg>
          <p class="futuro-diag-nota">{t('castelo.futuro.diag.rede.comum.nota')}</p>
        </div>

        <div class="futuro-diag-cartao destaque">
          <h4>{t('castelo.futuro.diag.rede.ekfrase.t')}</h4>
          <svg viewBox="0 0 280 156" class="futuro-diag-svg" aria-hidden="true">
            <line x1="64" y1="30" x2="216" y2="30" stroke="var(--frio)" stroke-width="2" />
            <line x1="64" y1="126" x2="216" y2="126" stroke="var(--frio)" stroke-width="2" />
            <line x1="64" y1="30" x2="64" y2="126" stroke="var(--frio)" stroke-width="2" />
            <line x1="216" y1="30" x2="216" y2="126" stroke="var(--frio)" stroke-width="2" />
            <line x1="64" y1="30" x2="216" y2="126" stroke="var(--frio)" stroke-width="1.8" stroke-dasharray="5 3" />
            <line x1="216" y1="30" x2="64" y2="126" stroke="var(--frio)" stroke-width="1.8" stroke-dasharray="5 3" />

            <rect x="16" y="14" width="96" height="32" rx="6" fill="var(--frio-claro)" stroke="var(--borda)" stroke-width="2" />
            <text x="64" y="34" text-anchor="middle" fill="var(--tinta)" font-size="12" font-weight="700">
              {t('castelo.futuro.diag.rede.ekfrase.pc')}
            </text>

            <rect x="168" y="14" width="96" height="32" rx="6" fill="var(--frio-claro)" stroke="var(--borda)" stroke-width="2" />
            <text x="216" y="34" text-anchor="middle" fill="var(--tinta)" font-size="12" font-weight="700">
              {t('castelo.futuro.diag.rede.ekfrase.cel')}
            </text>

            <rect x="16" y="110" width="96" height="32" rx="6" fill="var(--frio-claro)" stroke="var(--borda)" stroke-width="2" />
            <text x="64" y="130" text-anchor="middle" fill="var(--tinta)" font-size="12" font-weight="700">
              {t('castelo.futuro.diag.rede.ekfrase.escola')}
            </text>

            <rect x="168" y="110" width="96" height="32" rx="6" fill="var(--frio-claro)" stroke="var(--borda)" stroke-width="2" />
            <text x="216" y="130" text-anchor="middle" fill="var(--tinta)" font-size="12" font-weight="700">
              {t('castelo.futuro.diag.rede.ekfrase.comunidade')}
            </text>

            <circle cx="140" cy="78" r="16" fill="var(--papel)" stroke="var(--frio)" stroke-width="2" />
            <Cadeado x={140} y={78} />
          </svg>
          <p class="futuro-diag-nota">{t('castelo.futuro.diag.rede.ekfrase.nota')}</p>
        </div>
      </div>
      <figcaption>{t('castelo.futuro.diag.rede.legenda')}</figcaption>
    </figure>
  );
}

/** Diagrama 2: um mesmo envelope criptografado viajando por qualquer transporte disponível. */
function DiagramaCaminhos({ t }: { t: T }) {
  const caminhos = [
    {
      id: 'local',
      icone: (
        <svg viewBox="0 0 28 28" class="futuro-icone" aria-hidden="true">
          <path d="M4 11a14 14 0 0 1 20 0M7.5 15a9 9 0 0 1 13 0M11 19a4.5 4.5 0 0 1 6 0" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" />
          <circle cx="14" cy="23" r="1.8" fill="currentColor" />
        </svg>
      ),
    },
    {
      id: 'pendrive',
      icone: (
        <svg viewBox="0 0 28 28" class="futuro-icone" aria-hidden="true">
          <rect x="9" y="3" width="10" height="6" rx="1" fill="none" stroke="currentColor" stroke-width="2" />
          <rect x="7" y="9" width="14" height="16" rx="2.5" fill="none" stroke="currentColor" stroke-width="2" />
          <circle cx="14" cy="17" r="2" fill="currentColor" />
        </svg>
      ),
    },
    {
      id: 'internet',
      icone: (
        <svg viewBox="0 0 28 28" class="futuro-icone" aria-hidden="true">
          <circle cx="14" cy="14" r="10" fill="none" stroke="currentColor" stroke-width="2" />
          <ellipse cx="14" cy="14" rx="4.5" ry="10" fill="none" stroke="currentColor" stroke-width="1.8" />
          <line x1="4" y1="14" x2="24" y2="14" stroke="currentColor" stroke-width="1.8" />
        </svg>
      ),
    },
    {
      id: 'radio',
      icone: (
        <svg viewBox="0 0 28 28" class="futuro-icone" aria-hidden="true">
          <line x1="14" y1="12" x2="14" y2="25" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" />
          <line x1="9" y1="25" x2="19" y2="25" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" />
          <circle cx="14" cy="10" r="2.2" fill="currentColor" />
          <path d="M8.5 14.5a7.5 7.5 0 0 1 0-9M19.5 5.5a7.5 7.5 0 0 1 0 9M5 17.5a12 12 0 0 1 0-15M23 2.5a12 12 0 0 1 0 15" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" />
        </svg>
      ),
    },
  ] as const;

  return (
    <figure class="futuro-diagrama" role="group" aria-label={t('castelo.futuro.diag.caminhos.aria')}>
      <h3 class="futuro-diag-titulo">{t('castelo.futuro.diag.caminhos.titulo')}</h3>
      <div class="futuro-caminhos-origem">
        <svg viewBox="0 0 24 24" class="futuro-icone" aria-hidden="true">
          <path d="M7 10V7a5 5 0 0 1 10 0v3" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" />
          <rect x="4" y="10" width="16" height="11" rx="2.5" fill="none" stroke="currentColor" stroke-width="2" />
          <circle cx="12" cy="15.5" r="1.5" fill="currentColor" />
        </svg>
        <strong>{t('castelo.futuro.diag.caminhos.origem')}</strong>
      </div>
      <div class="futuro-caminhos">
        {caminhos.map((c) => (
          <div key={c.id} class="futuro-caminho-item">
            {c.icone}
            <strong>{t(`castelo.futuro.diag.caminhos.${c.id}`)}</strong>
            <span>{t(`castelo.futuro.diag.caminhos.${c.id}.sub`)}</span>
          </div>
        ))}
      </div>
      <figcaption>{t('castelo.futuro.diag.caminhos.legenda')}</figcaption>
    </figure>
  );
}

/** Diagrama 3: exemplo prático de site servido do próprio computador (escola / página pessoal). */
function DiagramaPagina({ t }: { t: T }) {
  return (
    <figure class="futuro-diagrama" role="group" aria-label={t('castelo.futuro.diag.pagina.aria')}>
      <h3 class="futuro-diag-titulo">{t('castelo.futuro.diag.pagina.titulo')}</h3>
      <div class="futuro-fluxo">
        <div class="futuro-fluxo-passo destaque">
          <svg viewBox="0 0 28 28" class="futuro-icone" aria-hidden="true">
            <rect x="3" y="4" width="22" height="15" rx="2" fill="none" stroke="currentColor" stroke-width="2" />
            <line x1="9" y1="23" x2="19" y2="23" stroke="currentColor" stroke-width="2" stroke-linecap="round" />
            <line x1="14" y1="19" x2="14" y2="23" stroke="currentColor" stroke-width="2" />
          </svg>
          <strong>{t('castelo.futuro.diag.pagina.origem.t')}</strong>
          <span>{t('castelo.futuro.diag.pagina.origem.sub')}</span>
          <small class="futuro-etiqueta-caixa">{t('castelo.futuro.diag.pagina.horario')}</small>
        </div>

        <svg viewBox="0 0 28 28" class="futuro-seta" aria-hidden="true">
          <line x1="4" y1="14" x2="22" y2="14" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" />
          <path d="M17 8l6 6-6 6" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" />
        </svg>

        <div class="futuro-fluxo-passo">
          <svg viewBox="0 0 28 28" class="futuro-icone" aria-hidden="true">
            <rect x="5" y="4" width="18" height="7" rx="1.5" fill="none" stroke="currentColor" stroke-width="2" />
            <rect x="5" y="15" width="18" height="7" rx="1.5" fill="none" stroke="currentColor" stroke-width="2" />
            <circle cx="9" cy="7.5" r="1.2" fill="currentColor" />
            <circle cx="9" cy="18.5" r="1.2" fill="currentColor" />
          </svg>
          <strong>{t('castelo.futuro.diag.pagina.ponte.t')}</strong>
          <span>{t('castelo.futuro.diag.pagina.ponte.sub')}</span>
        </div>

        <svg viewBox="0 0 28 28" class="futuro-seta" aria-hidden="true">
          <line x1="4" y1="14" x2="22" y2="14" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" />
          <path d="M17 8l6 6-6 6" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" />
        </svg>

        <div class="futuro-fluxo-passo">
          <svg viewBox="0 0 28 28" class="futuro-icone" aria-hidden="true">
            <circle cx="10" cy="9" r="3.5" fill="none" stroke="currentColor" stroke-width="2" />
            <path d="M4 22c0-3.5 2.7-6 6-6s6 2.5 6 6" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" />
            <circle cx="19" cy="11" r="2.8" fill="none" stroke="currentColor" stroke-width="2" />
            <path d="M17 22c0-2.5 1.8-4.5 4.2-4.5 1.5 0 2.8.8 3.3 2.2" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" />
          </svg>
          <strong>{t('castelo.futuro.diag.pagina.visita.t')}</strong>
          <span>{t('castelo.futuro.diag.pagina.visita.sub')}</span>
        </div>
      </div>
      <p class="futuro-diag-controle">{t('castelo.futuro.diag.pagina.controle')}</p>
      <figcaption>{t('castelo.futuro.diag.pagina.legenda')}</figcaption>
    </figure>
  );
}

/**
 * A página pública "Para onde vamos" (`/futuro`; `docs/REDE.md` §5, §8 e §9): explica em linguagem
 * clara a visão da Rede Ékfrase, com diagramas ilustrativos, o que já está de pé hoje, as etapas e os limites honestos.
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
        <DiagramaRede t={t} />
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
        <DiagramaCaminhos t={t} />
        <ol class="futuro-fases">
          {lista(FASES).map((n) => (
            <li key={n}>
              <small class="futuro-etiqueta">{t(`castelo.futuro.fase.${n}.etiqueta`)}</small>
              <strong>{t(`castelo.futuro.fase.${n}.t`)}</strong>
              <p>{t(`castelo.futuro.fase.${n}.p`)}</p>
            </li>
          ))}
        </ol>
        <DiagramaPagina t={t} />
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
