// SPDX-License-Identifier: MPL-2.0

/**
 * O PAINEL Aa DA FOLHA RICA (W3, `docs/writer/PLANO.md` §16.4; resposta 2 do Alcy, 18/12/2026): o Writer já divide em capítulos
 * e cenas, então **sem Título, Cabeçalho e Subtítulo: tudo é Corpo**. Em cima, Corpo, Citação e Quebra de cena; embaixo,
 * negrito, itálico, sublinhado e riscado (ligados quando a seleção já tem) e as três listas, com recuar e avançar o item.
 * Fora: as caixinhas, a tabela e a largura fixa (o esquema aceita quando vêm de fora; só não há botão para criá-los).
 *
 * Aberto pelo toque, os botões não tiram o foco do texto (no celular, o teclado fica aberto); aberto pelo teclado (o botão Aa
 * por Enter, ou a paleta), o foco vai ao primeiro botão. Esc fecha e volta ao texto. Importa da folha rica só os tipos: o
 * painel não carrega o ProseMirror.
 */
import type { ComponentChildren } from 'preact';
import { useEffect, useRef } from 'preact/hooks';
import type { AcaoDaFolha, EstadoDaFolha } from './folha-rica.ts';
import { IconeAvancar, IconeItalico, IconeMarcadores, IconeNegrito, IconeNumerada, IconeRecuar, IconeRiscado, IconeSublinhado, IconeTracos } from './icones.tsx';
import { t } from './textos.ts';

function Botao({ rotulo, ligado, desligado, motivo, f, teste, children }: { rotulo: string; ligado?: boolean; desligado?: boolean; motivo?: string; f: () => void; teste: string; children: ComponentChildren }) {
  const nome = desligado && motivo ? `${rotulo} (${motivo})` : rotulo;
  return (
    <button
      type="button"
      class="ekf-icone"
      title={nome}
      aria-label={nome}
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

const MARCAS = [
  ['negrito', IconeNegrito],
  ['italico', IconeItalico],
  ['sublinhado', IconeSublinhado],
  ['riscado', IconeRiscado],
] as const;

const LISTAS = [
  ['marcadores', IconeMarcadores],
  ['tracos', IconeTracos],
  ['numerada', IconeNumerada],
] as const;

export function AaDaFolha({ estado, focar, fazer, fechar }: { estado: EstadoDaFolha | null; focar: boolean; fazer: (a: AcaoDaFolha) => void; fechar: () => void }) {
  const raiz = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (focar) raiz.current?.querySelector<HTMLButtonElement>('button')?.focus();
  }, []);
  const corpo = estado?.estilo === 'corpo' && !estado.citacao;
  return (
    <div
      ref={raiz}
      class="fl-aa"
      role="group"
      aria-label={t('writer.aa.rotulo')}
      data-teste="painel-aa"
      onKeyDown={(e) => {
        if (e.key !== 'Escape') return;
        e.preventDefault();
        e.stopPropagation();
        fechar();
      }}
    >
      <div class="fl-aa-estilos">
        <button type="button" class="fl-aa-estilo" aria-pressed={corpo} data-teste="aa-corpo" onMouseDown={(e) => e.preventDefault()} onClick={() => fazer('corpo')}>
          {t('writer.aa.corpo')}
        </button>
        <button type="button" class="fl-aa-estilo fl-aa-citacao" aria-pressed={estado?.citacao ?? false} data-teste="aa-citacao" onMouseDown={(e) => e.preventDefault()} onClick={() => fazer('citacao')}>
          {t('writer.aa.citacao')}
        </button>
        <button type="button" class="fl-aa-estilo" data-teste="aa-quebra" onMouseDown={(e) => e.preventDefault()} onClick={() => fazer('quebra')}>
          {t('writer.aa.quebra')}
        </button>
      </div>
      <div class="fl-aa-linha">
        <span class="fl-aa-grupo">
          {MARCAS.map(([m, Icone]) => (
            <Botao key={m} rotulo={t(`writer.cmd.${m}`)} ligado={estado?.marcas.has(m) ?? false} f={() => fazer(m)} teste={`aa-${m}`}>
              <Icone tamanho={18} />
            </Botao>
          ))}
        </span>
        <span class="fl-aa-grupo">
          {LISTAS.map(([l, Icone]) => (
            <Botao key={l} rotulo={t(`writer.cmd.lista-${l}`)} ligado={estado?.lista === l} f={() => fazer(l)} teste={`aa-${l}`}>
              <Icone tamanho={18} />
            </Botao>
          ))}
          <Botao rotulo={t('writer.aa.recuar')} desligado={!estado?.podeRecuar} motivo={t('writer.aa.so-em-lista')} f={() => fazer('recuar')} teste="aa-recuar">
            <IconeRecuar tamanho={18} />
          </Botao>
          <Botao rotulo={t('writer.aa.avancar')} desligado={!estado?.podeAvancar} motivo={t('writer.aa.so-em-lista')} f={() => fazer('avancar')} teste="aa-avancar">
            <IconeAvancar tamanho={18} />
          </Botao>
        </span>
      </div>
    </div>
  );
}
