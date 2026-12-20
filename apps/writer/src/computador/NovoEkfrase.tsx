// SPDX-License-Identifier: MPL-2.0

/**
 * O AVISO "BAIXE O NOVO EKFRASE" (X12-5, §11.8, a opção 2 do Alcy): só no Writer de antes (a casca, fora do Motor e fora
 * do Writer OS). O Writer agora vem dentro do Motor, que abre a mesma pasta com a mesma senha; a casca segue por um tempo
 * e mostra este aviso a cada abertura. A janela da casca não abre link nenhum (as travas), então o aviso mostra o endereço
 * e copia; "Agora não" esconde até a próxima abertura.
 */
import { ENDERECO_DO_COMPUTADOR } from '@ekfrase/interface';
import { useState } from 'preact/hooks';
import { t } from '../textos.ts';
import { casca, naCasca, noOS } from './casca.ts';

export function AvisoDoNovoEkfrase() {
  const [fechado, setFechado] = useState(false);
  const [copiado, setCopiado] = useState(false);
  if (!naCasca || noOS || casca?.motor || fechado) return null;
  const copiar = () => {
    void navigator.clipboard?.writeText(ENDERECO_DO_COMPUTADOR).then(
      () => setCopiado(true),
      () => setCopiado(false),
    );
  };
  return (
    <aside class="aviso-novo-ekfrase" aria-label={t('writer.novo-ekfrase.titulo')} data-teste="aviso-novo-ekfrase">
      <p>
        <strong>{t('writer.novo-ekfrase.titulo')}</strong>
      </p>
      <p>{t('writer.novo-ekfrase.texto')}</p>
      <p class="endereco-novo-ekfrase" data-teste="aviso-novo-ekfrase-endereco">
        {ENDERECO_DO_COMPUTADOR}
      </p>
      <div class="acoes-linha">
        <button type="button" class="botao pequeno principal" onClick={copiar} data-teste="aviso-novo-ekfrase-copiar">
          {t(copiado ? 'writer.novo-ekfrase.copiado' : 'writer.novo-ekfrase.copiar')}
        </button>
        <button type="button" class="botao pequeno" onClick={() => setFechado(true)} data-teste="aviso-novo-ekfrase-fechar">
          {t('writer.novo-ekfrase.fechar')}
        </button>
      </div>
    </aside>
  );
}
