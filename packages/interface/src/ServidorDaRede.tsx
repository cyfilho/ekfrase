// SPDX-License-Identifier: MPL-2.0

/**
 * O SERVIDOR DA REDE, em "Rede e aparelhos" (X13-8): só no Ekfrase Desktop. A pessoa digita o endereço e o código, ou para de usar o que
 * está lá. Quem confere o endereço é o processo principal, depois de perguntar à pessoa numa janela do sistema. O que está atrás desta tela
 * traz a cifra, e por isso ela só carrega quando há o que mostrar (`Rede.tsx`).
 */
import { useEffect, useState } from 'preact/hooks';
import type { SituacaoDaLigacao } from '@ekfrase/transporte';
import { textoDoErro } from './Conta.tsx';
import { lerRedeDoDesktop, ponteDoDesktop, type RedeDoDesktop } from './motor.ts';
import { aoMudarRede, entrarComCodigo, porServidorDaRede, situacaoDaRede } from './servidor-da-rede.ts';
import type { T } from './tipos.ts';

/** Os erros com texto próprio aqui; `endereco` e os outros da conferência são os do servidor da conta, e o resto é da conta. */
const DAQUI = new Set(['rede', 'antigo', 'da-conta', 'conta_daqui', 'sem-chaves', 'revogado', 'servidor-mudou', 'chaves', 'disco', 'sem-codigo']);
const DA_CONFERENCIA = new Set(['endereco', 'nao-e-ekfrase', 'protocolo', 'recusado']);
function textoDaqui(t: T, r: { readonly erro: string; readonly [k: string]: unknown }): string {
  if (DAQUI.has(r.erro)) return t(`nucleo.rede.servidor.erro.${r.erro}`);
  return DA_CONFERENCIA.has(r.erro) ? t(`nucleo.desktop.servidor.erro.${r.erro}`) : textoDoErro(t, r.erro, r);
}

const hostDe = (base: string): string => {
  try {
    return new URL(base).host;
  } catch {
    return base;
  }
};

export interface PropsDoServidorDaRede {
  readonly t: T;
  /** Como está a ligação desta página com ele, para a lista dos caminhos de quem não tem um `Sincronizador` à mão. */
  readonly aoSaber?: (s: SituacaoDaLigacao | null) => void;
}

export function ServidorDaRede({ t, aoSaber }: PropsDoServidorDaRede) {
  const [rede, setRede] = useState<RedeDoDesktop | null | undefined>(undefined);
  const [situacao, setSituacao] = useState(situacaoDaRede());
  const [aberto, setAberto] = useState<'por' | 'tirar' | null>(null);
  const [endereco, setEndereco] = useState('');
  const [codigo, setCodigo] = useState('');
  const [erro, setErro] = useState('');
  const [ocupado, setOcupado] = useState(false);
  useEffect(() => {
    let vivo = true;
    void lerRedeDoDesktop().then((r) => vivo && setRede(r));
    const parar = aoMudarRede(() => setSituacao(situacaoDaRede()));
    return () => {
      vivo = false;
      parar();
    };
  }, []);
  useEffect(() => aoSaber?.(rede ? situacao : null), [rede, situacao]);
  if (rede === undefined) return null;

  const abrir = (qual: typeof aberto): void => {
    setErro('');
    setAberto(qual);
  };
  /** `recarrega`: dando certo, o Desktop recarrega a página, e os botões ficam travados até lá. */
  const fazer = async (o: () => Promise<{ readonly erro: string; readonly [k: string]: unknown } | null>, recarrega: boolean): Promise<void> => {
    if (ocupado) return;
    setErro('');
    setOcupado(true);
    const r = await o().catch(() => ({ erro: 'rede' }));
    if (!r && recarrega) return;
    setOcupado(false);
    if (r) setErro(textoDaqui(t, r));
    else setCodigo('');
  };
  /** Quem este servidor já conhece, por outro computador, não precisa do código. */
  const por = () =>
    void (
      endereco.trim() &&
      fazer(async () => {
        const r = await porServidorDaRede(endereco, codigo);
        return r?.erro === 'codigo_servidor' && !codigo.trim() ? { erro: 'sem-codigo' } : r;
      }, true)
    );
  const entrar = () => void (codigo.trim() && fazer(() => entrarComCodigo(codigo), false));
  const tirar = () => void fazer(async () => ((await ponteDoDesktop()?.usarRede?.(null)) === true ? null : { erro: 'disco' }), true);
  const noEnter = (f: () => void) => (e: KeyboardEvent) => {
    if (e.key !== 'Enter') return;
    e.preventDefault();
    f();
  };
  const campoDoCodigo = (aoEnter: () => void, ajuda: string) => (
    <label class="ekf-campo">
      <span>{t('nucleo.conta.codigo_servidor')}</span>
      <input type="text" autoComplete="off" autoCapitalize="characters" spellcheck={false} maxLength={20} value={codigo} data-teste="rede-codigo" onInput={(e) => setCodigo(e.currentTarget.value)} onKeyDown={noEnter(aoEnter)} />
      <small>{ajuda}</small>
    </label>
  );

  return (
    <div class="ekf-secao" data-ekf-secao="servidor-da-rede">
      <h3>{t('nucleo.rede.servidor.titulo')}</h3>
      {rede ? (
        <p data-teste="rede-agora">
          <strong>{rede.nome ? t('nucleo.rede.servidor.agora', { nome: rede.nome, endereco: hostDe(rede.base) }) : hostDe(rede.base)}</strong>
        </p>
      ) : (
        <p class="ekf-dica">{t('nucleo.rede.servidor.intro')}</p>
      )}
      <p class="ekf-dica">{t('nucleo.rede.servidor.conta')}</p>

      {!rede && aberto === null && (
        <div class="ekf-linha">
          <button type="button" class="ekf-botao" onClick={() => abrir('por')} data-teste="rede-por">
            {t('nucleo.rede.servidor.por')}
          </button>
        </div>
      )}
      {!rede && aberto === 'por' && (
        <>
          <label class="ekf-campo">
            <span>{t('nucleo.desktop.servidor.endereco')}</span>
            <input type="url" inputMode="url" autoComplete="off" maxLength={300} value={endereco} data-teste="rede-endereco" onInput={(e) => setEndereco(e.currentTarget.value)} onKeyDown={noEnter(por)} />
            <small>{t('nucleo.rede.servidor.ajuda')}</small>
          </label>
          {campoDoCodigo(por, t('nucleo.rede.servidor.codigo.ajuda'))}
          <p class="ekf-dica">{t('nucleo.rede.servidor.recarrega')}</p>
          <div class="ekf-linha">
            <button type="button" class="ekf-botao principal" disabled={ocupado || !endereco.trim()} aria-busy={ocupado} onClick={por} data-teste="rede-usar">
              {t('nucleo.desktop.servidor.usar')}
            </button>
            <button type="button" class="ekf-botao" disabled={ocupado} onClick={() => abrir(null)}>
              {t('nucleo.cancelar')}
            </button>
          </div>
        </>
      )}

      {rede && situacao === 'recusada' && (
        <>
          <p class="ekf-dica">{t('nucleo.rede.porque_rede.aparelho-recusado')}</p>
          {campoDoCodigo(entrar, t('nucleo.conta.codigo_servidor.ajuda'))}
          <div class="ekf-linha">
            <button type="button" class="ekf-botao principal" disabled={ocupado || !codigo.trim()} aria-busy={ocupado} onClick={entrar} data-teste="rede-entrar">
              {t('nucleo.rede.servidor.entrar')}
            </button>
          </div>
        </>
      )}
      {rede && aberto === null && (
        <div class="ekf-linha">
          <button type="button" class="ekf-botao" disabled={ocupado} onClick={() => abrir('tirar')} data-teste="rede-tirar">
            {t('nucleo.rede.servidor.tirar')}
          </button>
        </div>
      )}
      {rede && aberto === 'tirar' && (
        <>
          <p>{t('nucleo.rede.servidor.tirar.aviso')}</p>
          <div class="ekf-linha">
            <button type="button" class="ekf-botao" disabled={ocupado} aria-busy={ocupado} onClick={tirar} data-teste="rede-tirar-sim">
              {t('nucleo.rede.servidor.tirar.sim')}
            </button>
            <button type="button" class="ekf-botao" disabled={ocupado} onClick={() => abrir(null)}>
              {t('nucleo.cancelar')}
            </button>
          </div>
        </>
      )}
      {erro && (
        <p class="ekf-erro" role="alert">
          {erro}
        </p>
      )}
    </div>
  );
}
