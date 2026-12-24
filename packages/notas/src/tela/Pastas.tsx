// SPDX-License-Identifier: MPL-2.0

/**
 * A COLUNA DAS PASTAS (N4, FB-0072), como no Notas do iCloud: "Todas as notas", cada pasta com a contagem, "Sem pasta"
 * (quando há pastas e notas fora delas), a lixeira e "Nova pasta". No menu de cada pasta: renomear, a cor e tirar (as notas
 * ficam). Uma nota arrastada da lista cai na pasta.
 *
 * Pelo teclado: um Tab entra na coluna, as setas (e Home e End) andam, Enter abre, F2 renomeia. No campo do nome, Enter ou
 * sair dele grava e Esc desiste.
 */
import { Menu } from '@ekfrase/interface/Menu.tsx';
import type { T } from '@ekfrase/interface/tipos.ts';
import type { ComponentChildren } from 'preact';
import { useLayoutEffect, useRef, useState } from 'preact/hooks';
import { CORES, type NotasNoNucleo, type Pasta } from '../caderno.ts';
import { IconeArquivo, IconeColuna, IconeLixeira, IconeMais, IconeNotaNova, IconePasta, IconeSomar } from './icones.tsx';

/** O id da nota arrastada da lista (só o Notas entende: soltar em outro lugar não faz nada). */
export const TIPO_ARRASTADO = 'application/x-ekfrase-nota';

interface Props {
  readonly t: T;
  readonly notas: NotasNoNucleo;
  /** O que está aberto: o id de uma pasta, `todas`, `sem` ou `lixeira`. */
  readonly atual: string;
  readonly abrir: (qual: string) => void;
  readonly novaNota: () => void;
  /** Recolhe esta coluna (o botão só aparece onde há três colunas). */
  readonly recolher: () => void;
  /** Pergunta e tira a pasta. */
  readonly tirar: (p: Pasta) => void;
  readonly recado: (texto: string) => void;
}

/** O nome de uma pasta sendo escrito. `pronto(null)` = desistiu; `sair` = foi por sair do campo (o foco já está em outro lugar). */
function CampoDoNome({ rotulo, nome, pronto }: { rotulo: string; nome: string; pronto: (nome: string | null, sair: boolean) => void }) {
  const campo = useRef<HTMLInputElement>(null);
  const acabou = useRef(false);
  // antes de a tela aparecer: quem digita logo depois não perde a primeira letra
  useLayoutEffect(() => {
    campo.current?.focus();
    campo.current?.select();
  }, []);
  const acabar = (valor: string | null, sair: boolean) => {
    if (acabou.current) return;
    acabou.current = true;
    pronto(valor?.trim() ? valor : null, sair);
  };
  return (
    <span class="nt-pasta-campo">
      <IconePasta />
      <input
        ref={campo}
        defaultValue={nome}
        maxLength={100}
        aria-label={rotulo}
        data-teste="pasta-nome"
        onBlur={(e) => acabar((e.currentTarget as HTMLInputElement).value, true)}
        onKeyDown={(e) => {
          // o Enter que só fecha a composição (acentos, teclados asiáticos) não grava
          if (e.isComposing) return;
          if (e.key === 'Enter' || e.key === 'Escape') {
            e.preventDefault();
            e.stopPropagation();
            acabar(e.key === 'Enter' ? (e.currentTarget as HTMLInputElement).value : null, false);
          }
        }}
      />
    </span>
  );
}

export function Pastas({ t, notas, atual, abrir, novaNota, recolher, tirar, recado }: Props) {
  const raiz = useRef<HTMLElement>(null);
  /** A pasta que está mudando de nome, ou `nova`. */
  const [editando, setEditando] = useState<string | null>(null);
  const [foco, setFoco] = useState<string | null>(null);
  const [alvo, setAlvo] = useState<string | null>(null);
  /** A linha que recebe o foco no próximo desenho (depois do campo do nome). */
  const focar = useRef<string | null>(null);

  const pastas = notas.pastas();
  const todas = notas.notas();
  const contagem = new Map<string | null, number>();
  for (const n of todas) contagem.set(n.pasta, (contagem.get(n.pasta) ?? 0) + 1);
  const soltas = contagem.get(null) ?? 0;
  const comSoltas = pastas.length > 0 && (soltas > 0 || atual === 'sem');
  const linhas = ['todas', ...pastas.map((p) => p.id), ...(comSoltas ? ['sem'] : []), 'lixeira'];
  /** A linha em que o Tab entra: a do foco, senão a aberta. */
  const entrada = foco && linhas.includes(foco) ? foco : linhas.includes(atual) ? atual : 'todas';

  const irALinha = (id: string) => raiz.current?.querySelector<HTMLElement>(`.nt-pasta[data-linha="${id}"]`)?.focus();

  useLayoutEffect(() => {
    if (!focar.current) return;
    const id = focar.current;
    focar.current = null;
    irALinha(id);
  });

  const tecla = (e: KeyboardEvent) => {
    const el = e.target as HTMLElement;
    if (e.altKey || e.ctrlKey || e.metaKey || el.closest('.ekf-menu-lista')) return;
    const aqui = el.closest('li')?.querySelector<HTMLElement>('.nt-pasta')?.dataset['linha'];
    if (!aqui) return;
    if (e.key === 'F2') {
      if (!pastas.some((p) => p.id === aqui)) return;
      e.preventDefault();
      setEditando(aqui);
      return;
    }
    const i = linhas.indexOf(aqui);
    const para = e.key === 'ArrowDown' ? i + 1 : e.key === 'ArrowUp' ? i - 1 : e.key === 'Home' ? 0 : e.key === 'End' ? linhas.length - 1 : null;
    if (para === null) return;
    e.preventDefault();
    irALinha(linhas[Math.max(0, Math.min(linhas.length - 1, para))]!);
  };

  /** Só as pastas e "Sem pasta" recebem uma nota. */
  const soltar = (id: string, pasta: Pasta | null) => ({
    'data-alvo': alvo === id ? 'sim' : undefined,
    onDragOver: (e: DragEvent) => {
      if (!e.dataTransfer?.types.includes(TIPO_ARRASTADO)) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = 'move';
      if (alvo !== id) setAlvo(id);
    },
    onDragLeave: (e: DragEvent) => {
      if (!(e.currentTarget as HTMLElement).contains(e.relatedTarget as Node | null)) setAlvo((a) => (a === id ? null : a));
    },
    onDrop: (e: DragEvent) => {
      const nota = e.dataTransfer?.getData(TIPO_ARRASTADO);
      setAlvo(null);
      if (!nota) return;
      e.preventDefault();
      if (notas.nota(nota)?.pasta === (pasta?.id ?? null)) return;
      notas.moverNota(nota, pasta?.id ?? null);
      recado(pasta ? t('notas.pasta.moveu', { nome: pasta.nome }) : t('notas.pasta.saiu'));
    },
  });

  const linha = (id: string, nome: string, count: number, icone: ComponentChildren, cor: Pasta['cor'] = null) => (
    <button
      type="button"
      class={`nt-pasta${cor ? ` nt-cor-${cor}` : ''}`}
      data-linha={id}
      data-teste={`pasta-${id}`}
      tabIndex={entrada === id ? 0 : -1}
      aria-current={atual === id ? 'true' : undefined}
      onFocus={() => setFoco(id)}
      onClick={() => abrir(id)}
    >
      {icone}
      <span class="nt-pasta-nome" title={nome}>
        {nome}
      </span>
      <span class="nt-pasta-conta" aria-hidden="true">
        {count}
      </span>
      <span class="nt-escondido">{t('notas.pasta.contagem', { count })}</span>
    </button>
  );

  return (
    <nav ref={raiz} class="nt-pastas" aria-label={t('notas.pastas')} onKeyDown={tecla} data-teste="pastas">
      <div class="nt-pastas-topo">
        <h2>{t('notas.pastas')}</h2>
        <button type="button" class="ekf-icone nt-so-uma" title={t('notas.nova.dica')} aria-label={t('notas.nova')} onClick={novaNota}>
          <IconeNotaNova />
        </button>
        <button type="button" class="ekf-icone nt-recolher-pastas" title={t('notas.pastas.recolher')} aria-label={t('notas.pastas.recolher')} onClick={recolher} data-teste="recolher-pastas">
          <IconeColuna />
        </button>
      </div>
      <ul>
        <li>{linha('todas', t('notas.pasta.todas'), todas.length, <IconeArquivo />)}</li>
        {pastas.map((p) => (
          <li key={p.id} {...soltar(p.id, p)}>
            {editando === p.id ? (
              <CampoDoNome
                rotulo={t('notas.pasta.nome')}
                nome={p.nome}
                pronto={(nome, sair) => {
                  if (nome) notas.renomearPasta(p.id, nome);
                  if (!sair) focar.current = p.id;
                  setEditando(null);
                }}
              />
            ) : (
              <>
                {linha(p.id, p.nome, contagem.get(p.id) ?? 0, <IconePasta />, p.cor)}
                <Menu rotulo={t('notas.pasta.menu', { nome: p.nome })} icone={<IconeMais />}>
                  {(fechar) => (
                    <>
                      <button type="button" role="menuitem" title="F2" aria-keyshortcuts="F2" onClick={() => (fechar(), setEditando(p.id))}>
                        {t('notas.pasta.renomear')}
                      </button>
                      {CORES.map((cor) => (
                        <button key={cor} type="button" role="menuitemradio" aria-checked={p.cor === cor} onClick={() => (irALinha(p.id), fechar(), notas.colorirPasta(p.id, cor))}>
                          <span class={`nt-amostra nt-cor-${cor}`} /> {t(`notas.cor.${cor}`)}
                        </button>
                      ))}
                      <button type="button" role="menuitemradio" aria-checked={p.cor === null} onClick={() => (irALinha(p.id), fechar(), notas.colorirPasta(p.id, null))}>
                        <span class="nt-amostra" /> {t('notas.cor.nenhuma')}
                      </button>
                      <button type="button" role="menuitem" onClick={() => (irALinha(p.id), fechar(), tirar(p))}>
                        {t('notas.pasta.tirar')}
                      </button>
                    </>
                  )}
                </Menu>
              </>
            )}
          </li>
        ))}
        {editando === 'nova' && (
          <li key="nova">
            <CampoDoNome
              rotulo={t('notas.pasta.nome')}
              nome=""
              pronto={(nome, sair) => {
                const id = nome ? notas.criarPasta(nome) : null;
                if (!sair) focar.current = id ?? entrada;
                setEditando(null);
              }}
            />
          </li>
        )}
        {comSoltas && <li {...soltar('sem', null)}>{linha('sem', t('notas.pasta.sem'), soltas, <IconePasta />)}</li>}
        <li>{linha('lixeira', t('notas.lixeira.titulo'), notas.notas({ lixeira: true }).length, <IconeLixeira />)}</li>
      </ul>
      <button type="button" class="nt-pasta-nova" onClick={() => setEditando('nova')} data-teste="pasta-nova">
        <IconeSomar /> {t('notas.pasta.nova')}
      </button>
    </nav>
  );
}
