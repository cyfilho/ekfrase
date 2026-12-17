// SPDX-License-Identifier: MPL-2.0

/**
 * O botão "Instalar como app" e a faixa da primeira visita (DEC-P092, `docs/APP-NO-CELULAR.md`). Os dois só aparecem no
 * celular e no tablet, fora do app instalado, e só depois do `ligarAppNoCelular` (o app publicado). Ficam na `AcoesTopo`:
 * na entrada do app, dentro do app aberto e no castelo, sem nada a fazer em cada app.
 * - `convite` (o Chrome, o Edge, o Samsung no Android): o botão chama a janela do próprio navegador;
 * - `apple` (iPhone e iPad): a janela com os 2 toques do Safari (Compartilhar → Adicionar à Tela de Início);
 * - `menu` (o Firefox, ou o Chrome antes do convite chegar): a janela com o caminho pelo menu do navegador.
 * A faixa aparece uma vez por app (`ekfrase.celular.<app>.visto`): "Instalar" ou "Agora não", e não volta.
 */
import { useEffect, useState } from 'preact/hooks';
import { aoMudarInstalar, faixaJaVista, instalar, jeitoDeInstalar, marcarFaixaVista } from './celular.ts';
import { IconeCelular, IconeCompartilhar } from './icones.tsx';
import { Janela } from './Janela.tsx';
import type { T } from './tipos.ts';

/** O jeito de instalar, sempre atual (o contador redesenha também quando só a faixa foi vista). */
function useJeito() {
  const [, setVez] = useState(0);
  useEffect(() => aoMudarInstalar(() => setVez((n) => n + 1)), []);
  return jeitoDeInstalar();
}

/** Os passos, quando o navegador não deixa o botão instalar sozinho. */
function Passos({ t, jeito, fechar }: { t: T; jeito: 'apple' | 'menu'; fechar: () => void }) {
  return (
    <Janela titulo={t('nucleo.celular.titulo')} t={t} fechar={fechar}>
      <p>{t('nucleo.celular.explicacao')}</p>
      {jeito === 'apple' ? (
        <ol class="ekf-celular-passos">
          <li>
            {t('nucleo.celular.apple.1')} <IconeCompartilhar tamanho={16} />
          </li>
          <li>{t('nucleo.celular.apple.2')}</li>
          <li>{t('nucleo.celular.apple.3')}</li>
        </ol>
      ) : (
        <ol class="ekf-celular-passos">
          <li>{t('nucleo.celular.menu.1')}</li>
          <li>{t('nucleo.celular.menu.2')}</li>
        </ol>
      )}
      <button type="button" class="ekf-botao principal" onClick={fechar}>
        {t('nucleo.celular.entendi')}
      </button>
    </Janela>
  );
}

/** Instalar: a janela do navegador ou a dos passos. */
function useInstalar(): [passos: 'apple' | 'menu' | null, comecar: () => void, fecharPassos: () => void] {
  const [passos, setPassos] = useState<'apple' | 'menu' | null>(null);
  const comecar = () => {
    marcarFaixaVista();
    const j = jeitoDeInstalar();
    if (j === 'convite') void instalar();
    else if (j === 'apple' || j === 'menu') setPassos(j);
  };
  return [passos, comecar, () => setPassos(null)];
}

/** O botão-ícone do topo. */
export function BotaoInstalar({ t }: { t: T }) {
  const jeito = useJeito();
  const [passos, comecar, fecharPassos] = useInstalar();
  if (jeito === 'nada' && !passos) return null;
  const rotulo = t('nucleo.celular.instalar');
  return (
    <>
      {jeito !== 'nada' && (
        <button type="button" class="ekf-icone" title={rotulo} aria-label={rotulo} onClick={comecar} data-teste="botao-instalar">
          <IconeCelular />
        </button>
      )}
      {passos && <Passos t={t} jeito={passos} fechar={fecharPassos} />}
    </>
  );
}

/** Só uma faixa por página, mesmo que a `AcoesTopo` apareça duas vezes. */
let faixaNaTela = false;

/** A faixa discreta da primeira visita pelo celular. */
export function FaixaInstalar({ t }: { t: T }) {
  const jeito = useJeito();
  const [minha, setMinha] = useState(false);
  const [fechada, setFechada] = useState(false);
  const [passos, comecar, fecharPassos] = useInstalar();
  useEffect(() => {
    if (faixaNaTela) return;
    faixaNaTela = true;
    setMinha(true);
    return () => {
      faixaNaTela = false;
    };
  }, []);
  if (passos) return <Passos t={t} jeito={passos} fechar={fecharPassos} />;
  if (!minha || fechada || jeito === 'nada' || faixaJaVista()) return null;
  const fechar = () => {
    marcarFaixaVista();
    setFechada(true);
  };
  return (
    <aside class="ekf-faixa-celular" aria-label={t('nucleo.celular.instalar')} data-teste="faixa-instalar">
      <IconeCelular />
      <p>{t('nucleo.celular.faixa')}</p>
      <div class="ekf-faixa-celular-botoes">
        <button type="button" class="ekf-botao" onClick={fechar}>
          {t('nucleo.celular.agora.nao')}
        </button>
        <button type="button" class="ekf-botao principal" onClick={comecar}>
          {t('nucleo.celular.instalar.curto')}
        </button>
      </div>
    </aside>
  );
}
