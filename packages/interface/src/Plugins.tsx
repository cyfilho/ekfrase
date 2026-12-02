// SPDX-License-Identifier: MPL-2.0

/**
 * A tela "PLUGINS" de Minha conta (X5b, `docs/ARQUITETURA.md` §8.5 e §8.6): os plugins instalados neste aparelho, o que
 * cada um pode fazer (a internet em vermelho primeiro, os tipos sensíveis marcados), tirar uma permissão e desinstalar.
 * O plugin que não é da Ekfrase diz "de <autor>, não conferido pela Ekfrase".
 *
 * A lista vem do `plugins.ts` (guardada no aparelho). Com o `correio` do app, tirar e desinstalar valem também nele, já.
 * O nome e a descrição vêm escritos no manifesto (um plugin de fora não tem chave nos idiomas); o resto, `motor.*`.
 */
import { descreverPermissoes, type Correio } from '@ekfrase/motor';
import { useEffect, useState } from 'preact/hooks';
import { aoMudarPlugins, desinstalarPlugin, pluginsInstalados, tirarPermissao, type PluginInstalado } from './plugins.ts';
import type { T } from './tipos.ts';

export function PluginsDaConta({ t, classe = 'ekf-secao', correio }: { t: T; classe?: string; correio?: Correio }) {
  const [lista, setLista] = useState<PluginInstalado[]>(() => pluginsInstalados());
  const [aviso, setAviso] = useState('');
  useEffect(() => aoMudarPlugins(() => setLista(pluginsInstalados())), []);
  return (
    <section class={classe} data-ekf-secao="plugins">
      <h2>{t('motor.plugins.titulo')}</h2>
      <div class="ekf-secao">
        <p class="ekf-dica">{t('motor.plugins.intro')}</p>
        {lista.length === 0 ? (
          <p class="ekf-dica" data-plugins="nenhum">
            {t('motor.plugins.nenhum')}
          </p>
        ) : (
          <ul class="ekf-lista-chaves">
            {lista.map((p) => (
              <Plugin key={p.manifesto.id} t={t} plugin={p} correio={correio} aoFazer={setAviso} />
            ))}
          </ul>
        )}
        <p class="ekf-dica" role="status" aria-live="polite">
          {aviso}
        </p>
      </div>
    </section>
  );
}

function Plugin({ t, plugin, correio, aoFazer }: { t: T; plugin: PluginInstalado; correio: Correio | undefined; aoFazer: (aviso: string) => void }) {
  const { manifesto: m, concedidas } = plugin;
  const [confirmando, setConfirmando] = useState(false);
  const daEkfrase = m.autor === 'ekfrase';
  const permissoes = descreverPermissoes(concedidas);
  return (
    <li class="ekf-aparelho ekf-plugin" data-plugin={m.id}>
      <span class="ekf-aparelho-nome">
        <strong>{m.nome}</strong>
        <span class="ekf-etiqueta">{t('motor.plugins.versao', { versao: m.versao })}</span>
      </span>
      {daEkfrase ? (
        <small>{t('motor.plugins.daEkfrase')}</small>
      ) : (
        <p class="ekf-aviso ekf-plugin-de-fora">{t('motor.plugins.deFora', { autor: m.autor })}</p>
      )}
      <p class="ekf-plugin-descricao">{m.descricao}</p>
      <strong class="ekf-plugin-pode">{t('motor.plugins.pode')}</strong>
      {permissoes.length === 0 ? (
        <small>{t('motor.plugins.semPermissao')}</small>
      ) : (
        <ul class="ekf-plugin-permissoes">
          {permissoes.map((d) => {
            const texto = t(d.chave, d.valores);
            return (
              <li key={d.permissao} class="ekf-permissao" data-perigo={d.perigo}>
                <span class="ekf-permissao-texto">
                  {texto}
                  {d.perigo === 'sensivel' && <span class="ekf-etiqueta">{t('motor.plugins.sensivel')}</span>}
                </span>
                <button
                  type="button"
                  class="botao"
                  aria-label={t('motor.plugins.tirarEsta', { permissao: texto })}
                  onClick={() => {
                    tirarPermissao(m.id, d.permissao, correio);
                    aoFazer(t('motor.plugins.tirada', { permissao: texto }));
                  }}
                >
                  {t('motor.plugins.tirar')}
                </button>
              </li>
            );
          })}
        </ul>
      )}
      {!confirmando ? (
        <div class="ekf-linha">
          <button type="button" class="botao" onClick={() => setConfirmando(true)}>
            {t('motor.plugins.desinstalar')}
          </button>
        </div>
      ) : (
        <div class="ekf-secao" role="group" aria-label={t('motor.plugins.desinstalar')}>
          <p class="ekf-aviso">{t('motor.plugins.desinstalarPergunta', { nome: m.nome })}</p>
          <div class="ekf-linha">
            <button
              type="button"
              class="botao principal"
              onClick={() => {
                desinstalarPlugin(m.id, correio);
                aoFazer(t('motor.plugins.desinstalado', { nome: m.nome }));
              }}
            >
              {t('motor.plugins.desinstalarSim')}
            </button>
            <button type="button" class="botao" onClick={() => setConfirmando(false)}>
              {t('motor.plugins.voltar')}
            </button>
          </div>
        </div>
      )}
    </li>
  );
}
