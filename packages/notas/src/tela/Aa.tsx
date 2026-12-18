// SPDX-License-Identifier: MPL-2.0

/**
 * O PAINEL Aa (N2; `docs/notas/PLANO.md` §11.3, como o do Notas do iPhone): em cima, os estilos do bloco (Título,
 * Cabeçalho, Subtítulo, Corpo, Largura fixa; o do cursor marcado); no meio, negrito, itálico, sublinhado e riscado (ligados
 * quando a seleção já tem); embaixo, as listas (marcadores, traços, numerada) e recuar/avançar o item. E o menu da tabela,
 * que toma o lugar do botão "Tabela" quando o cursor está numa. Os botões não tiram o foco do texto (no celular, o teclado
 * fica aberto); Esc fecha o painel e volta ao texto.
 */
import { Menu } from '@ekfrase/interface/Menu.tsx';
import type { T } from '@ekfrase/interface/tipos.ts';
import type { ComponentChildren } from 'preact';
import type { Command } from 'prosemirror-state';
import { ALINHAMENTOS } from '@ekfrase/rico';
import { IconeAvancar, IconeItalico, IconeMarcadores, IconeNegrito, IconeNumerada, IconeRecuar, IconeRiscado, IconeSublinhado, IconeTabela, IconeTracos } from './icones.tsx';
import { alinhamentoDe, alinhar, avancar, ESTILOS, estilo, lista, marca, recuar, tabela, type EditorRico, type EstadoDaSelecao, type Marca } from './rico.ts';

const ICONE_DA_MARCA: Record<Marca, () => ComponentChildren> = {
  negrito: () => <IconeNegrito />,
  italico: () => <IconeItalico />,
  sublinhado: () => <IconeSublinhado />,
  riscado: () => <IconeRiscado />,
};

/** Um botão que não tira o foco do texto (o mousedown não leva o foco). */
export function BotaoIcone({ rotulo, desligado, motivo, ligado, f, teste, children }: { rotulo: string; desligado?: boolean; motivo?: string; ligado?: boolean; f: () => void; teste?: string; children: ComponentChildren }) {
  return (
    <button
      type="button"
      class="ekf-icone"
      title={desligado && motivo ? `${rotulo} (${motivo})` : rotulo}
      aria-label={desligado && motivo ? `${rotulo} (${motivo})` : rotulo}
      {...(ligado === undefined ? {} : { 'aria-pressed': ligado })}
      disabled={desligado}
      data-teste={teste}
      onMouseDown={(e) => e.preventDefault()}
      onClick={f}
    >
      {children}
    </button>
  );
}

export function PainelAa({ t, editor, sel, fechar }: { t: T; editor: EditorRico; sel: EstadoDaSelecao | null; fechar: () => void }) {
  const rodar = (c: Command) => () => void editor.rodar(c);
  return (
    <div
      class="nt-aa"
      role="group"
      aria-label={t('notas.aa.rotulo')}
      data-teste="painel-aa"
      onKeyDown={(e) => {
        if (e.key !== 'Escape') return;
        e.preventDefault();
        e.stopPropagation();
        fechar();
        editor.view.focus();
      }}
    >
      <div class="nt-aa-estilos">
        {ESTILOS.map((e) => (
          <button key={e} type="button" class={`nt-aa-estilo nt-aa-${e}`} aria-pressed={sel?.estilo === e} data-teste={`aa-${e}`} onMouseDown={(ev) => ev.preventDefault()} onClick={rodar(estilo(e, false))}>
            {t(`notas.aa.${e}`)}
          </button>
        ))}
      </div>
      <div class="nt-aa-linha">
        <span class="nt-aa-grupo">
          {(['negrito', 'italico', 'sublinhado', 'riscado'] as const).map((m) => (
            <BotaoIcone key={m} rotulo={t(`notas.barra.${m}`)} ligado={sel?.marcas.has(m) ?? false} f={rodar(marca(m))} teste={`aa-${m}`}>
              {ICONE_DA_MARCA[m]()}
            </BotaoIcone>
          ))}
        </span>
        <span class="nt-aa-grupo">
          <BotaoIcone rotulo={t('notas.aa.marcadores')} ligado={sel?.lista === 'marcadores'} f={rodar(lista('marcadores'))} teste="aa-marcadores">
            <IconeMarcadores />
          </BotaoIcone>
          <BotaoIcone rotulo={t('notas.aa.tracos')} ligado={sel?.lista === 'tracos'} f={rodar(lista('tracos'))} teste="aa-tracos">
            <IconeTracos />
          </BotaoIcone>
          <BotaoIcone rotulo={t('notas.aa.numerada')} ligado={sel?.lista === 'numerada'} f={rodar(lista('numerada'))} teste="aa-numerada">
            <IconeNumerada />
          </BotaoIcone>
          <BotaoIcone rotulo={t('notas.aa.recuar')} desligado={!sel?.podeRecuar} motivo={t('notas.aa.so-em-lista')} f={rodar(recuar)}>
            <IconeRecuar />
          </BotaoIcone>
          <BotaoIcone rotulo={t('notas.aa.avancar')} desligado={!sel?.podeAvancar} motivo={t('notas.aa.so-em-lista')} f={rodar(avancar)}>
            <IconeAvancar />
          </BotaoIcone>
        </span>
      </div>
    </div>
  );
}

/** O menu da tabela (com o cursor dentro dela). */
export function MenuDaTabela({ t, editor }: { t: T; editor: EditorRico }) {
  const agora = alinhamentoDe(editor.view.state);
  const item = (rotulo: string, c: Command, fechar: () => void) => (
    <button type="button" role="menuitem" onClick={() => (fechar(), editor.rodar(c))}>
      {rotulo}
    </button>
  );
  return (
    <Menu rotulo={t('notas.tabela.menu')} icone={<IconeTabela />}>
      {(fechar) => (
        <>
          {item(t('notas.tabela.linha-nova'), tabela.linhaNova, fechar)}
          {item(t('notas.tabela.coluna-nova'), tabela.colunaNova, fechar)}
          {ALINHAMENTOS.map((a) => (
            <button key={a} type="button" role="menuitemradio" aria-checked={agora === a} onClick={() => (fechar(), editor.rodar(alinhar(agora === a ? null : a)))}>
              {t(`notas.tabela.alinhar.${a}`)}
            </button>
          ))}
          {item(t('notas.tabela.apagar-linha'), tabela.apagarLinha, fechar)}
          {item(t('notas.tabela.apagar-coluna'), tabela.apagarColuna, fechar)}
          {item(t('notas.tabela.apagar'), tabela.apagar, fechar)}
        </>
      )}
    </Menu>
  );
}
