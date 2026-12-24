// SPDX-License-Identifier: MPL-2.0

/**
 * O SERVIDOR DO EKFRASE DESKTOP (D5): um só para todos os apps, o ekfrase.com até a pessoa escolher outro. Três lugares o
 * mostram, com as mesmas peças: acima do formulário de entrar (`FormConta`), no ⚙ do Desktop (`MenuDoDesktop`) e no erro de
 * rede do entrar e do feedback (`ErroDeRede`: "Não deu para falar com <servidor>", "Tentar de novo", "Trocar o servidor").
 * Quem confere o endereço e troca é o processo principal do Motor; ao trocar, ele recarrega as janelas abertas. No site (e no
 * Desktop de antes da 0.1.7) nada disto aparece.
 */
import { useEffect, useState } from 'preact/hooks';
import { ponteDoDesktop, type ServidorDoDesktop } from './motor.ts';
import type { T } from './tipos.ts';

const hostDe = (base: string): string => {
  try {
    return new URL(base).host;
  } catch {
    return base;
  }
};

/** O servidor de agora, lido uma vez por página (trocar de servidor recarrega a página); `null` = não há (o site). */
let lido: ServidorDoDesktop | null = null;
let pedido: Promise<ServidorDoDesktop | null> | null = null;
export function lerServidorDoDesktop(): Promise<ServidorDoDesktop | null> {
  const p = ponteDoDesktop();
  if (!p?.servidor || !p.conferirServidor || !p.usarServidor) return Promise.resolve(null);
  pedido ??= p.servidor().then(
    (x) => {
      const s = (x ?? {}) as Partial<ServidorDoDesktop>;
      lido = typeof s.servidor === 'string' && typeof s.padrao === 'string' ? { servidor: s.servidor, padrao: s.padrao, email: typeof s.email === 'string' ? s.email : '' } : null;
      return lido;
    },
    () => null,
  );
  return pedido;
}

export function useServidorDoDesktop(): ServidorDoDesktop | null {
  const [s, setS] = useState(lido);
  useEffect(() => {
    let ativo = true;
    void lerServidorDoDesktop().then((x) => ativo && setS(x));
    return () => void (ativo = false);
  }, []);
  return s;
}

/** O computador está sem rede nenhuma? (Um servidor neste mesmo computador não precisa dela.) */
const semInternet = (servidor: string): boolean => navigator.onLine === false && !/^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/.test(hostDe(servidor));

/** O que dizer quando o pedido não chegou ao servidor: sem internet, ou o servidor (pelo nome) não respondeu. */
export const textoSemServidor = (t: T, s: ServidorDoDesktop): string => (semInternet(s.servidor) ? t('nucleo.desktop.servidor.sem_internet') : t('nucleo.desktop.servidor.falhou', { servidor: hostDe(s.servidor) }));

type Conferido = { ok: true; base: string; servidor: { nome: string; aceitaCadastro: boolean } } | { ok: false; erro: string };
const ERROS = ['endereco', 'rede', 'nao-e-ekfrase', 'protocolo', 'recusado'];

/**
 * O servidor de agora e o "Outro servidor…". É uma caixa, não um formulário: ela aparece também dentro do formulário de
 * entrar e do feedback, e um formulário não pode ficar dentro do outro (o Enter no endereço confere, sem enviar o de fora).
 */
export function EscolhaDoServidor({ t, aberta = false, aoCancelar }: { t: T; aberta?: boolean; aoCancelar?: () => void }) {
  const s = useServidorDoDesktop();
  const [aberto, setAberto] = useState(aberta);
  const [endereco, setEndereco] = useState('');
  const [achado, setAchado] = useState<{ base: string; nome: string; aceitaCadastro: boolean } | null>(null);
  const [erro, setErro] = useState('');
  const [ocupado, setOcupado] = useState(false);
  const p = ponteDoDesktop();
  if (!s || !p?.conferirServidor || !p.usarServidor) return null;
  const conferir = async (): Promise<void> => {
    if (ocupado || !endereco.trim()) return;
    setErro('');
    setAchado(null);
    setOcupado(true);
    const r = (await p.conferirServidor!(endereco).catch(() => ({ ok: false, erro: 'rede' }))) as Conferido;
    setOcupado(false);
    if (r.ok) return setAchado({ base: r.base, nome: r.servidor.nome, aceitaCadastro: r.servidor.aceitaCadastro });
    setErro(t(`nucleo.desktop.servidor.erro.${ERROS.includes(r.erro) ? r.erro : 'rede'}`));
  };
  const usar = async (base: string | null): Promise<void> => {
    setErro('');
    setOcupado(true);
    // deu certo: o Motor recarrega esta página, e o botão fica travado até lá
    if ((await p.usarServidor!(base).catch(() => false)) === true) return;
    setOcupado(false);
    setErro(t('nucleo.desktop.servidor.erro.rede'));
  };
  return (
    <div class="ekf-servidor" data-teste="desktop-servidor">
      {!aberta && (
        <p>
          <strong data-teste="desktop-servidor-nome">{t('nucleo.desktop.servidor.rotulo', { nome: hostDe(s.servidor) })}</strong>
        </p>
      )}
      {!aberto && (
        <div class="ekf-linha">
          <button type="button" class="ekf-botao" disabled={ocupado} onClick={() => setAberto(true)} data-teste="desktop-servidor-outro">
            {t('nucleo.desktop.servidor.outro')}
          </button>
          {s.servidor !== s.padrao && (
            <button type="button" class="ekf-botao" disabled={ocupado} onClick={() => void usar(null)} data-teste="desktop-servidor-padrao">
              {t('nucleo.desktop.servidor.voltar', { nome: hostDe(s.padrao) })}
            </button>
          )}
        </div>
      )}
      {aberto && (
        <>
          <label class="ekf-campo">
            <span>{t('nucleo.desktop.servidor.endereco')}</span>
            <input
              type="url"
              inputMode="url"
              autoComplete="off"
              value={endereco}
              data-teste="desktop-servidor-endereco"
              onInput={(e) => setEndereco(e.currentTarget.value)}
              onKeyDown={(e) => {
                if (e.key !== 'Enter') return;
                e.preventDefault();
                void conferir();
              }}
            />
          </label>
          <div class="ekf-linha">
            <button type="button" class="ekf-botao" disabled={ocupado || !endereco.trim()} aria-busy={ocupado} onClick={() => void conferir()} data-teste="desktop-servidor-conferir">
              {t('nucleo.desktop.servidor.conferir')}
            </button>
            <button
              type="button"
              class="ekf-botao"
              onClick={() => {
                setAberto(false);
                setAchado(null);
                setErro('');
                aoCancelar?.();
              }}
            >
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
      {aberto && achado && (
        <div class="ekf-servidor-achado" role="status">
          <p>{t('nucleo.desktop.servidor.achou', { nome: achado.nome })}</p>
          {!achado.aceitaCadastro && <p class="ekf-dica">{t('nucleo.desktop.servidor.sem_cadastro')}</p>}
          <p class="ekf-dica">{t('nucleo.desktop.servidor.aviso')}</p>
          <button type="button" class="ekf-botao principal" disabled={ocupado} onClick={() => void usar(achado.base)} data-teste="desktop-servidor-usar">
            {t('nucleo.desktop.servidor.usar')}
          </button>
        </div>
      )}
    </div>
  );
}

/** O erro de rede do entrar e do feedback. No site, só o `texto` de sempre. */
export function ErroDeRede({ t, texto, aoTentar }: { t: T; texto: string; aoTentar: () => void }) {
  const s = useServidorDoDesktop();
  const [trocando, setTrocando] = useState(false);
  if (!s)
    return (
      <p class="ekf-erro" role="alert">
        {texto}
      </p>
    );
  return (
    <div class="ekf-erro-rede" data-teste="erro-de-rede">
      <p class="ekf-erro" role="alert">
        {textoSemServidor(t, s)}
      </p>
      <div class="ekf-linha">
        <button type="button" class="ekf-botao" onClick={aoTentar} data-teste="erro-de-rede-tentar">
          {t('nucleo.desktop.servidor.tentar')}
        </button>
        {!trocando && (
          <button type="button" class="ekf-botao" onClick={() => setTrocando(true)} data-teste="erro-de-rede-trocar">
            {t('nucleo.desktop.servidor.trocar')}
          </button>
        )}
      </div>
      {trocando && <EscolhaDoServidor t={t} aberta aoCancelar={() => setTrocando(false)} />}
    </div>
  );
}
