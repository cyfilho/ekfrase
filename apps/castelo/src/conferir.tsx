// SPDX-License-Identifier: MPL-2.0

import { useState } from 'preact/hooks';
import { LINKS } from '@ekfrase/interface';
import { conferirEsteSite, type Conferencia } from './conferencia';

type T = (chave: string, params?: Record<string, string | number>) => string;

/**
 * A página "Conferir este site" (`/conferir`, XP): explica como confiar no ekfrase.com e confere, no próprio
 * navegador, cada arquivo contra o manifesto assinado (`conferir.ts`). Diz também o limite disso (a página vem do
 * próprio site) e aponta as conferências que não dependem dele: o `npm run conferir-site` e o CI do público.
 */
export function ConferirSite({ t, idioma }: { t: T; idioma: string }) {
  const [livros, setLivros] = useState(false);
  const [andando, setAndando] = useState<{ feitos: number; total: number } | null>(null);
  const [resultado, setResultado] = useState<Conferencia | null>(null);
  const repositorio = LINKS.codigo;

  const conferir = async () => {
    setResultado(null);
    setAndando({ feitos: 0, total: 0 });
    const r = await conferirEsteSite(livros, (feitos, total) => setAndando({ feitos, total }));
    setAndando(null);
    setResultado(r);
  };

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

      <section aria-live="polite">
        <h2>{t('castelo.conferir.agora.t')}</h2>
        <label class="conferir-livros">
          <input type="checkbox" checked={livros} disabled={andando !== null} onChange={(e) => setLivros((e.target as HTMLInputElement).checked)} />{' '}
          {t('castelo.conferir.livros')}
        </label>
        <p>
          <button type="button" class="botao principal" disabled={andando !== null} onClick={() => void conferir()}>
            {t('castelo.conferir.botao')}
          </button>
        </p>
        {andando && andando.total > 0 && (
          <p>
            <progress max={andando.total} value={andando.feitos} /> {t('castelo.conferir.andando', { feitos: andando.feitos, total: andando.total })}
          </p>
        )}
        {resultado?.estado === 'erro' && <p class="erro">{t('castelo.conferir.erro', { erro: resultado.erro })}</p>}
        {resultado?.estado === 'assinatura' && <p class="erro">{t('castelo.conferir.assinatura.falhou')}</p>}
        {resultado?.estado === 'pronto' && (
          <>
            <p>{t('castelo.conferir.assinatura.ok', { id: resultado.id })}</p>
            <p>
              {t('castelo.conferir.publicado', {
                data: new Date(resultado.manifesto.data).toLocaleString(idioma),
                fonte: resultado.manifesto.fonte.slice(0, 12),
              })}
            </p>
            {resultado.diferentes.length === 0 && resultado.falharam.length === 0 ? (
              <p class="sucesso">{t('castelo.conferir.ok', { n: resultado.conferidos, pulados: resultado.pulados })}</p>
            ) : (
              <>
                <p class="erro">{t('castelo.conferir.problema')}</p>
                {resultado.diferentes.length > 0 && (
                  <>
                    <p>{t('castelo.conferir.diferentes')}</p>
                    <ul>
                      {resultado.diferentes.map((k) => (
                        <li key={k}>
                          <code>{k}</code>
                        </li>
                      ))}
                    </ul>
                  </>
                )}
                {resultado.falharam.length > 0 && (
                  <>
                    <p>{t('castelo.conferir.falharam')}</p>
                    <ul>
                      {resultado.falharam.map((k) => (
                        <li key={k}>
                          <code>{k}</code>
                        </li>
                      ))}
                    </ul>
                  </>
                )}
              </>
            )}
          </>
        )}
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
        <p>{t('castelo.conferir.comando')}</p>
        <pre>
          <code>{'git clone ' + repositorio + '\ncd ekfrase\nnpm ci\nnpm run conferir-site'}</code>
        </pre>
        <p>{t('castelo.conferir.baixado')}</p>
      </section>

      <p>
        <a href="/">{t('castelo.legal.voltar')}</a>
      </p>
    </main>
  );
}
